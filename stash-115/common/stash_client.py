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
    def from_config(cls, cfg: Optional[dict[str, Any]] = None, cookie: str = "") -> "StashClient":
        cfg = cfg or stash115_config.get_config()
        return cls(
            endpoint=cfg["stash"]["graphql_url"],
            api_key=cfg["stash"].get("api_key", ""),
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
