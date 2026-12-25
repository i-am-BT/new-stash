#!/usr/bin/env python3
"""Internalized Stash GraphQL client with optional read-only SQLite fast path."""

from __future__ import annotations

import json
import os
import re
import sqlite3
import time
import unicodedata
import urllib.error
import urllib.request
from typing import Any, Iterable, Optional

import stash115_config


TRANSIENT_ERROR_RE = re.compile(
    r"timed out|timeout|temporar|networkErrors|HTTP (?:429|500|502|503|504)",
    re.IGNORECASE,
)


def normalize(value: Optional[str]) -> str:
    text = unicodedata.normalize("NFKD", value or "").casefold().replace("&", " and ")
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return "".join(ch for ch in text if ch.isalnum())


class StashClient:
    """Direct GraphQL client (bypasses outbound proxy for internal Stash access)."""

    def __init__(
        self,
        endpoint: Optional[str] = None,
        api_key_or_file: Optional[str] = None,
        *,
        api_key: Optional[str] = None,
        cookie: str = "",
    ) -> None:
        cfg = stash115_config.get_config()
        self.endpoint = (endpoint or cfg["stash"]["graphql_url"]).strip()
        self.cookie = cookie.strip()
        resolved_key = (api_key or "").strip()
        if not resolved_key and api_key_or_file:
            candidate = api_key_or_file.strip()
            if os.path.isfile(candidate):
                with open(candidate, "r", encoding="utf-8") as handle:
                    resolved_key = handle.read().strip()
            else:
                resolved_key = candidate
        if not resolved_key and not self.cookie:
            resolved_key = str(cfg["stash"].get("api_key") or "").strip()
        self.api_key = resolved_key
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    @classmethod
    def from_config(
        cls,
        cfg: Optional[dict[str, Any]] = None,
        cookie: str = "",
        api_key: str = "",
    ) -> "StashClient":
        cfg = cfg or stash115_config.get_config()
        return cls(
            endpoint=cfg["stash"]["graphql_url"],
            api_key=(api_key or cfg["stash"].get("api_key", "")),
            cookie=cookie,
        )

    def request(
        self, query: str, variables: Optional[dict[str, Any]] = None, timeout: int = 90
    ) -> dict[str, Any]:
        body = json.dumps({"query": query, "variables": variables or {}}).encode("utf-8")
        headers: dict[str, str] = {
            "Content-Type": "application/json",
            "User-Agent": "stash-115/2.0",
        }
        if self.cookie:
            headers["Cookie"] = self.cookie
        elif self.api_key:
            headers["ApiKey"] = self.api_key

        last_error: Optional[BaseException] = None
        for attempt in range(3):
            req = urllib.request.Request(self.endpoint, data=body, headers=headers)
            try:
                with self.opener.open(req, timeout=timeout) as response:
                    result = json.load(response)
                if result.get("errors"):
                    messages = [str(err.get("message", err)) for err in result["errors"]]
                    message = "; ".join(messages)[:1000]
                    if TRANSIENT_ERROR_RE.search(message) and attempt < 2:
                        last_error = RuntimeError(message)
                        time.sleep(2 ** attempt)
                        continue
                    raise RuntimeError(message)
                return result["data"]
            except urllib.error.HTTPError as error:
                response_body = error.read().decode("utf-8", errors="replace")[:2000]
                try:
                    parsed = json.loads(response_body)
                    messages = [str(item.get("message", item)) for item in parsed.get("errors", [])]
                    response_body = "; ".join(messages) or response_body
                except (json.JSONDecodeError, AttributeError):
                    pass
                if error.code in (429, 500, 502, 503, 504) and attempt < 2:
                    last_error = RuntimeError(f"Stash HTTP {error.code}: {response_body}")
                    time.sleep(2 ** attempt)
                    continue
                raise RuntimeError(f"Stash HTTP {error.code}: {response_body}") from error
            except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
                last_error = error
                if attempt < 2:
                    time.sleep(2 ** attempt)
        raise RuntimeError(f"Stash transport failed: {last_error}")


def _sqlite_ro_available(sqlite_path: str) -> bool:
    path = (sqlite_path or "").strip()
    return bool(path and os.path.isfile(path) and os.path.getsize(path) > 0)


_UNARY_FILTER_MODIFIERS = frozenset({"IS_NULL", "NOT_NULL"})
_IGNORED_FIND_KEYS = frozenset({"sort", "sortby", "sortdir", "direction", "page", "per_page"})


def is_effective_scene_filter(criterion: Any) -> bool:
    """Recursively check if a Stash SceneFilterType structure contains any real filter condition."""
    if criterion is None:
        return False
    if isinstance(criterion, bool):
        return True
    if isinstance(criterion, (int, float)):
        return True
    if isinstance(criterion, str):
        return bool(criterion.strip())
    if isinstance(criterion, (list, tuple, set)):
        return any(is_effective_scene_filter(item) for item in criterion)
    if isinstance(criterion, dict):
        if not criterion:
            return False
        if "modifier" in criterion and set(criterion.keys()) <= {
            "modifier", "value", "value2", "excludes", "depth"
        }:
            mod = str(criterion.get("modifier") or "").strip().upper()
            if mod in _UNARY_FILTER_MODIFIERS:
                return True
            for vk in ("value", "value2", "excludes"):
                if is_effective_scene_filter(criterion.get(vk)):
                    return True
            return False
        for key, val in criterion.items():
            key_str = str(key).strip()
            if key_str.lower() in _IGNORED_FIND_KEYS:
                continue
            if is_effective_scene_filter(val):
                return True
        return False
    return False


def _extract_single_tag_filter_id(scene_filter_dict: dict[str, Any]) -> str:
    """If scene_filter is purely a single exact INCLUDES tag filter without depth/excludes, return tag_id."""
    active_keys = [
        k for k, v in (scene_filter_dict or {}).items()
        if str(k).strip().lower() not in _IGNORED_FIND_KEYS and is_effective_scene_filter(v)
    ]
    if active_keys != ["tags"]:
        return ""
    tag_crit = scene_filter_dict.get("tags")
    if not isinstance(tag_crit, dict):
        return ""
    if str(tag_crit.get("modifier") or "").strip().upper() != "INCLUDES":
        return ""
    if tag_crit.get("excludes") or tag_crit.get("depth") not in (None, 0, "0"):
        return ""
    values = tag_crit.get("value")
    if isinstance(values, list) and len(values) == 1 and re.fullmatch(r"\d+", str(values[0])):
        return str(values[0])
    return ""


def estimate_scene_count(
    kind: str,
    entity_id: str,
    filter_spec: Optional[dict[str, Any]] = None,
    marked_labels: Iterable[str] = (),
    cfg: Optional[dict[str, Any]] = None,
    cookie: str = "",
    api_key: str = "",
) -> dict[str, Any]:
    """Lightweight read-only scene count & unmarked estimate (SQLite RO first, GraphQL per_page:1 fallback)."""
    cfg = cfg or stash115_config.get_config()
    sqlite_path = str(cfg["stash"].get("sqlite_ro_path") or "").strip()
    label_list = sorted({str(lbl).strip() for lbl in marked_labels if str(lbl).strip()})

    search_q = ""
    scene_filter_dict: dict[str, Any] = {}
    if kind == "filter":
        spec = filter_spec if isinstance(filter_spec, dict) else {}
        search_q = str(spec.get("q") or "")
        raw_sf = spec.get("scene_filter")
        scene_filter_dict = raw_sf if isinstance(raw_sf, dict) else {}
    elif kind in {"performer", "studio", "tag", "group"}:
        field_map = {
            "performer": "performers",
            "studio": "studios",
            "tag": "tags",
            "group": "groups",
        }
        scene_filter_dict = {field_map[kind]: {"value": [str(entity_id)], "modifier": "INCLUDES"}}

    is_empty = bool(
        kind == "filter"
        and not search_q.strip()
        and not is_effective_scene_filter(scene_filter_dict)
    )

    if _sqlite_ro_available(sqlite_path):
        try:
            stash_uri = "file:" + os.path.abspath(sqlite_path) + "?mode=ro"
            with sqlite3.connect(stash_uri, uri=True, timeout=5) as stash_db:
                lbl_marks = ",".join("?" for _ in label_list)
                not_marked_sql = (
                    f"NOT EXISTS (SELECT 1 FROM scenes_tags st JOIN tags t ON t.id=st.tag_id "
                    f"WHERE st.scene_id={{scene_col}} AND t.name IN ({lbl_marks}))"
                    if label_list
                    else ""
                )
                if kind == "scene" and re.fullmatch(r"\d+", str(entity_id)):
                    matched = int(
                        stash_db.execute("SELECT count(*) FROM scenes WHERE id=?", (int(entity_id),)).fetchone()[0]
                    )
                    if matched and label_list:
                        unmarked = int(
                            stash_db.execute(
                                f"SELECT count(*) FROM scenes s WHERE s.id=? AND {not_marked_sql.format(scene_col='s.id')}",
                                [int(entity_id), *label_list],
                            ).fetchone()[0]
                        )
                    else:
                        unmarked = matched
                    return {
                        "is_empty_filter": False,
                        "matched_total": matched,
                        "unmarked_estimate": max(0, unmarked),
                        "count_source": "sqlite_ro",
                    }

                if is_empty:
                    matched = int(stash_db.execute("SELECT count(*) FROM scenes").fetchone()[0])
                    if label_list:
                        marked = int(
                            stash_db.execute(
                                "SELECT count(DISTINCT st.scene_id) FROM scenes_tags st "
                                f"JOIN tags t ON t.id=st.tag_id WHERE t.name IN ({lbl_marks})",
                                label_list,
                            ).fetchone()[0]
                        )
                    else:
                        marked = 0
                    return {
                        "is_empty_filter": True,
                        "matched_total": matched,
                        "unmarked_estimate": max(0, matched - marked),
                        "count_source": "sqlite_ro",
                    }

                if kind == "performer" and re.fullmatch(r"\d+", str(entity_id)):
                    pid = int(entity_id)
                    matched = int(
                        stash_db.execute(
                            "SELECT count(DISTINCT scene_id) FROM performers_scenes WHERE performer_id=?",
                            (pid,),
                        ).fetchone()[0]
                    )
                    if label_list:
                        unmarked = int(
                            stash_db.execute(
                                "SELECT count(DISTINCT ps.scene_id) FROM performers_scenes ps "
                                f"WHERE ps.performer_id=? AND {not_marked_sql.format(scene_col='ps.scene_id')}",
                                [pid, *label_list],
                            ).fetchone()[0]
                        )
                    else:
                        unmarked = matched
                    return {
                        "is_empty_filter": False,
                        "matched_total": matched,
                        "unmarked_estimate": max(0, unmarked),
                        "count_source": "sqlite_ro",
                    }

                if kind == "studio" and re.fullmatch(r"\d+", str(entity_id)):
                    sid = int(entity_id)
                    matched = int(
                        stash_db.execute("SELECT count(*) FROM scenes WHERE studio_id=?", (sid,)).fetchone()[0]
                    )
                    if label_list:
                        unmarked = int(
                            stash_db.execute(
                                "SELECT count(*) FROM scenes s "
                                f"WHERE s.studio_id=? AND {not_marked_sql.format(scene_col='s.id')}",
                                [sid, *label_list],
                            ).fetchone()[0]
                        )
                    else:
                        unmarked = matched
                    return {
                        "is_empty_filter": False,
                        "matched_total": matched,
                        "unmarked_estimate": max(0, unmarked),
                        "count_source": "sqlite_ro",
                    }

                if kind == "group" and re.fullmatch(r"\d+", str(entity_id)):
                    gid = int(entity_id)
                    matched = int(
                        stash_db.execute(
                            "SELECT count(DISTINCT scene_id) FROM groups_scenes WHERE group_id=?",
                            (gid,),
                        ).fetchone()[0]
                    )
                    if label_list:
                        unmarked = int(
                            stash_db.execute(
                                "SELECT count(DISTINCT gs.scene_id) FROM groups_scenes gs "
                                f"WHERE gs.group_id=? AND {not_marked_sql.format(scene_col='gs.scene_id')}",
                                [gid, *label_list],
                            ).fetchone()[0]
                        )
                    else:
                        unmarked = matched
                    return {
                        "is_empty_filter": False,
                        "matched_total": matched,
                        "unmarked_estimate": max(0, unmarked),
                        "count_source": "sqlite_ro",
                    }

                single_tag_id = (
                    str(entity_id)
                    if kind == "tag" and re.fullmatch(r"\d+", str(entity_id))
                    else (_extract_single_tag_filter_id(scene_filter_dict) if kind == "filter" and not search_q.strip() else "")
                )
                if single_tag_id:
                    tid = int(single_tag_id)
                    matched = int(
                        stash_db.execute(
                            "SELECT count(DISTINCT scene_id) FROM scenes_tags WHERE tag_id=?",
                            (tid,),
                        ).fetchone()[0]
                    )
                    if label_list:
                        unmarked = int(
                            stash_db.execute(
                                "SELECT count(DISTINCT sc.scene_id) FROM scenes_tags sc "
                                f"WHERE sc.tag_id=? AND {not_marked_sql.format(scene_col='sc.scene_id')}",
                                [tid, *label_list],
                            ).fetchone()[0]
                        )
                    else:
                        unmarked = matched
                    return {
                        "is_empty_filter": False,
                        "matched_total": matched,
                        "unmarked_estimate": max(0, unmarked),
                        "count_source": "sqlite_ro",
                    }
        except sqlite3.Error:
            pass

    # GraphQL count-only path (never requests scenes list!)
    client = StashClient.from_config(cfg, cookie=cookie, api_key=api_key)
    if kind == "scene":
        data = client.request("query($id: ID!) { findScene(id: $id) { id } }", {"id": str(entity_id)}, timeout=15)
        matched = 1 if (data.get("findScene") or {}).get("id") else 0
    elif is_empty:
        data = client.request("query { findScenes(filter: {page: 1, per_page: 1}) { count } }", timeout=30)
        matched = int(((data.get("findScenes") or {}).get("count")) or 0)
    else:
        data = client.request(
            """query($filter: SceneFilterType, $q: String) {
              findScenes(filter: {page: 1, per_page: 1, q: $q}, scene_filter: $filter) { count }
            }""",
            {"filter": scene_filter_dict, "q": search_q},
            timeout=30,
        )
        matched = int(((data.get("findScenes") or {}).get("count")) or 0)
    return {
        "is_empty_filter": is_empty,
        "matched_total": max(0, matched),
        "unmarked_estimate": max(0, matched),
        "count_source": "graphql",
    }


def query_marked_scene_ids(
    scene_ids: Iterable[Any],
    labels: Iterable[str],
    cfg: Optional[dict[str, Any]] = None,
    cookie: str = "",
) -> set[str]:
    """Return scene IDs carrying any of `labels` via SQLite RO fast path or GraphQL fallback."""
    ids = sorted({str(v) for v in scene_ids if re.fullmatch(r"\d+", str(v))}, key=int)
    label_list = sorted({str(l) for l in labels if str(l).strip()})
    if not ids or not label_list:
        return set()

    cfg = cfg or stash115_config.get_config()
    sqlite_path = str(cfg["stash"].get("sqlite_ro_path") or "").strip()
    if _sqlite_ro_available(sqlite_path):
        try:
            marked: set[str] = set()
            stash_uri = "file:" + os.path.abspath(sqlite_path) + "?mode=ro"
            with sqlite3.connect(stash_uri, uri=True, timeout=30) as stash_db:
                for offset in range(0, len(ids), 500):
                    batch = ids[offset:offset + 500]
                    id_marks = ",".join("?" for _ in batch)
                    lbl_marks = ",".join("?" for _ in label_list)
                    rows = stash_db.execute(
                        "SELECT DISTINCT st.scene_id FROM scenes_tags st "
                        "JOIN tags t ON t.id=st.tag_id "
                        f"WHERE st.scene_id IN ({id_marks}) AND t.name IN ({lbl_marks})",
                        batch + label_list,
                    )
                    marked.update(str(row[0]) for row in rows)
            return marked
        except sqlite3.Error:
            pass

    # Graceful GraphQL fallback when stash-go.sqlite is not mounted (e.g. remote Stash)
    client = StashClient.from_config(cfg, cookie=cookie)
    label_set = set(label_list)
    marked_gql: set[str] = set()
    for offset in range(0, len(ids), 200):
        batch_ints = [int(x) for x in ids[offset:offset + 200]]
        data = client.request(
            """query($ids: [Int!]) {
              findScenes(scene_ids: $ids, filter: {per_page: 250}) {
                scenes { id tags { name } }
              }
            }""",
            {"ids": batch_ints},
        )
        for scene in (data.get("findScenes") or {}).get("scenes") or []:
            tag_names = {str((t or {}).get("name") or "") for t in (scene.get("tags") or [])}
            if tag_names & label_set:
                marked_gql.add(str(scene["id"]))
    return marked_gql


def _javdb_vid(value: str) -> str:
    match = re.search(r"(?:^|javdb\.com)(/v/[A-Za-z0-9]+)(?:[/?#]|$)", str(value or "").strip(), re.I)
    return "/v/" + match.group(1).split("/v/", 1)[1].lower() if match else ""


def read_scene_identities(
    scene_ids: Iterable[Any],
    status_label_values: Iterable[str],
    db_path: str = "",
    cfg: Optional[dict[str, Any]] = None,
    cookie: str = "",
) -> dict[str, dict[str, Any]]:
    """Read scene codes, urls, stash_ids, performers, and status tags via SQLite RO or GraphQL."""
    ids = sorted({str(int(v)) for v in scene_ids if str(v).isdigit()}, key=int)
    if not ids:
        return {}
    cfg = cfg or stash115_config.get_config()
    sqlite_path = (db_path or cfg["stash"].get("sqlite_ro_path") or "").strip()
    label_values = list(dict.fromkeys(str(v) for v in status_label_values if str(v)))

    if _sqlite_ro_available(sqlite_path):
        try:
            return _read_scene_identities_sqlite(ids, label_values, sqlite_path)
        except sqlite3.Error:
            pass

    return _read_scene_identities_graphql(ids, set(label_values), cfg, cookie=cookie)


def _finalize_source_urls(output: dict[str, dict[str, Any]]) -> dict[str, dict[str, Any]]:
    for scene in output.values():
        for value in scene["urls"]:
            if _javdb_vid(value):
                scene["source_url"] = value
                break
        if not scene["source_url"] and scene["urls"]:
            scene["source_url"] = scene["urls"][0]
    return output


def _read_scene_identities_sqlite(
    ids: list[str], label_values: list[str], sqlite_path: str
) -> dict[str, dict[str, Any]]:
    db = sqlite3.connect("file:" + os.path.abspath(sqlite_path) + "?mode=ro", uri=True, timeout=30)
    db.row_factory = sqlite3.Row
    output: dict[str, dict[str, Any]] = {}
    try:
        for offset in range(0, len(ids), 500):
            batch = ids[offset:offset + 500]
            marks = ",".join("?" for _ in batch)
            for row in db.execute(f"SELECT id,code,title,date FROM scenes WHERE id IN ({marks})", batch):
                output[str(row["id"])] = {
                    "id": str(row["id"]),
                    "code": row["code"] or "",
                    "title": row["title"] or "",
                    "date": row["date"] or "",
                    "urls": [],
                    "stash_ids": [],
                    "performers": [],
                    "tags": [],
                    "source_url": "",
                }
            for row in db.execute(
                f"SELECT scene_id,url FROM scene_urls WHERE scene_id IN ({marks}) ORDER BY scene_id,position",
                batch,
            ):
                scene = output.get(str(row["scene_id"]))
                if scene is not None:
                    scene["urls"].append(row["url"] or "")
            for row in db.execute(
                f"SELECT scene_id,endpoint,stash_id FROM scene_stash_ids WHERE scene_id IN ({marks})",
                batch,
            ):
                scene = output.get(str(row["scene_id"]))
                if scene is None:
                    continue
                val = row["stash_id"] or ""
                scene["stash_ids"].append(val)
                endpoint = (row["endpoint"] or "").rstrip("/").lower()
                if endpoint in {"https://javdb.com", "http://javdb.com"}:
                    scene["urls"].append("https://javdb.com/" + val.lstrip("/"))
                elif endpoint in {"https://123av.com", "http://123av.com"}:
                    scene["urls"].append("https://123av.com/cn/v/" + val.lstrip("/"))
            for row in db.execute(
                f"""SELECT sp.scene_id,p.name FROM performers_scenes sp
                    JOIN performers p ON p.id=sp.performer_id
                    WHERE sp.scene_id IN ({marks}) ORDER BY sp.scene_id,p.name""",
                batch,
            ):
                scene = output.get(str(row["scene_id"]))
                if scene is not None and row["name"]:
                    scene["performers"].append(row["name"])
            if label_values:
                placeholders = ",".join("?" for _ in label_values)
                for row in db.execute(
                    f"""SELECT st.scene_id,t.name FROM scenes_tags st
                        JOIN tags t ON t.id=st.tag_id
                        WHERE st.scene_id IN ({marks}) AND t.name IN ({placeholders})""",
                    batch + label_values,
                ):
                    scene = output.get(str(row["scene_id"]))
                    if scene is not None and row["name"] not in scene["tags"]:
                        scene["tags"].append(row["name"])
    finally:
        db.close()
    return _finalize_source_urls(output)


def _read_scene_identities_graphql(
    ids: list[str], label_set: set[str], cfg: dict[str, Any], cookie: str = ""
) -> dict[str, dict[str, Any]]:
    client = StashClient.from_config(cfg, cookie=cookie)
    output: dict[str, dict[str, Any]] = {}
    for offset in range(0, len(ids), 200):
        batch_ints = [int(x) for x in ids[offset:offset + 200]]
        data = client.request(
            """query($ids: [Int!]) {
              findScenes(scene_ids: $ids, filter: {per_page: 250}) {
                scenes {
                  id code title date urls
                  performers { name }
                  tags { name }
                  stash_ids { endpoint stash_id }
                }
              }
            }""",
            {"ids": batch_ints},
        )
        for row in (data.get("findScenes") or {}).get("scenes") or []:
            sid = str(row["id"])
            urls = [str(u) for u in (row.get("urls") or []) if u]
            stash_ids = []
            for entry in row.get("stash_ids") or []:
                val = str((entry or {}).get("stash_id") or "")
                endpoint = str((entry or {}).get("endpoint") or "").rstrip("/").lower()
                if val:
                    stash_ids.append(val)
                    if endpoint in {"https://javdb.com", "http://javdb.com"}:
                        urls.append("https://javdb.com/" + val.lstrip("/"))
                    elif endpoint in {"https://123av.com", "http://123av.com"}:
                        urls.append("https://123av.com/cn/v/" + val.lstrip("/"))
            tags = [
                str(t.get("name"))
                for t in (row.get("tags") or [])
                if t.get("name") and (not label_set or str(t.get("name")) in label_set)
            ]
            output[sid] = {
                "id": sid,
                "code": str(row.get("code") or ""),
                "title": str(row.get("title") or ""),
                "date": str(row.get("date") or ""),
                "urls": urls,
                "stash_ids": stash_ids,
                "performers": [str(p.get("name")) for p in (row.get("performers") or []) if p.get("name")],
                "tags": tags,
                "source_url": "",
            }
    return _finalize_source_urls(output)
