#!/usr/bin/env python3
"""Backfill Japanese names and avatars for 123av performers in Stash."""

from __future__ import annotations

import argparse
import json
import os
import re
import sqlite3
import sys
import time
from typing import Any, Optional

from common import stash_client as western_stash_import
import stash115_config
from jav123av_metadata import Av123Client


DEFAULT_STASH_DB = ""
DEFAULT_STATE_DB = ""
SCHEMA = """
CREATE TABLE IF NOT EXISTS items (
  performer_id INTEGER PRIMARY KEY,
  original_name TEXT NOT NULL,
  source_url TEXT NOT NULL,
  japanese_name TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  error TEXT NOT NULL DEFAULT '',
  updated_at REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_performer_enrich_source ON items(source_url);
"""


def meaningful_name(value: Any) -> str:
    name = str(value or "").strip()
    return name if re.search(r"[A-Za-z0-9\u3040-\u30ff\u3400-\u9fff]", name) else ""


def japanese_name(value: Any) -> str:
    name = meaningful_name(value)
    return name if re.search(r"[\u3040-\u30ff\u3400-\u9fff]", name) else ""


def _existing_state_ids(state_path: str) -> set[str]:
    if not state_path or not os.path.isfile(state_path):
        return set()
    db = sqlite3.connect("file:" + os.path.abspath(state_path) + "?mode=ro", uri=True, timeout=30)
    try:
        return {str(row[0]) for row in db.execute("SELECT performer_id FROM items")}
    except sqlite3.Error:
        return set()
    finally:
        db.close()


def _load_targets_graphql(
    stash_client: Any,
    state_path: str = "",
    include_existing: bool = False,
) -> list[dict[str, Any]]:
    existing_ids = set() if include_existing else _existing_state_ids(state_path)
    jp_tag_ids: list[str] = []
    for tag_name in ("有码", "无码", "FC2"):
        data = stash_client.request(
            "query($q: String!) { findTags(filter: {q: $q, per_page: 100}) { tags { id name } } }",
            {"q": tag_name},
        )
        for row in (data.get("findTags") or {}).get("tags") or []:
            if str(row.get("name") or "") == tag_name:
                jp_tag_ids.append(str(row["id"]))
    if not jp_tag_ids:
        return []

    targets_map: dict[tuple[int, str], dict[str, Any]] = {}
    page = 1
    per_page = 250
    while True:
        data = stash_client.request(
            """query($page: Int!, $per_page: Int!, $tag_ids: [ID!]) {
              findPerformers(
                filter: {page: $page, per_page: $per_page, sort: "id", direction: ASC},
                performer_filter: {
                  url: {value: "https://123av.com/cn/actresses/", modifier: INCLUDES},
                  scenes_filter: {tags: {value: $tag_ids, modifier: INCLUDES}}
                }
              ) {
                count
                performers { id name urls }
              }
            }""",
            {"page": page, "per_page": per_page, "tag_ids": jp_tag_ids},
        )
        block = data.get("findPerformers") or {}
        performers = block.get("performers") or []
        if not performers:
            break
        for perf in performers:
            pid = str(perf["id"])
            if pid in existing_ids:
                continue
            for url in perf.get("urls") or []:
                url_str = str(url or "")
                if url_str.startswith("https://123av.com/cn/actresses/"):
                    targets_map[(int(pid), url_str)] = {
                        "id": pid,
                        "name": str(perf.get("name") or ""),
                        "url": url_str,
                    }
        if page * per_page >= int(block.get("count") or 0):
            break
        page += 1
    return [targets_map[k] for k in sorted(targets_map)]


def load_targets(
    path: str,
    state_path: str = "",
    include_existing: bool = False,
    stash_client: Any = None,
) -> list[dict[str, Any]]:
    """Load new performers during daemon passes via SQLite RO or GraphQL fallback."""
    clean_path = (path or "").strip()
    if clean_path and os.path.isfile(clean_path) and os.path.getsize(clean_path) > 0:
        db = sqlite3.connect("file:" + os.path.abspath(clean_path) + "?mode=ro", uri=True, timeout=30)
        try:
            has_state = bool(state_path and os.path.isfile(state_path) and not include_existing)
            if has_state:
                db.execute(
                    "ATTACH DATABASE ? AS performer_state",
                    ("file:" + os.path.abspath(state_path) + "?mode=ro",),
                )
            only_new = (
                "AND NOT EXISTS (SELECT 1 FROM performer_state.items i WHERE i.performer_id=p.id)"
                if has_state else ""
            )
            rows = db.execute(
                f"""
                SELECT DISTINCT p.id,p.name,u.url
                FROM performers p
                JOIN performer_urls u ON u.performer_id=p.id
                JOIN performers_scenes ps ON ps.performer_id=p.id
                JOIN scenes_tags st ON st.scene_id=ps.scene_id
                JOIN tags t ON t.id=st.tag_id
                WHERE t.name IN ('有码','无码','FC2')
                  AND u.url LIKE 'https://123av.com/cn/actresses/%'
                  {only_new}
                ORDER BY p.id
                """
            ).fetchall()
            return [{"id": str(row[0]), "name": row[1], "url": row[2]} for row in rows]
        finally:
            db.close()

    client = stash_client or western_stash_import.StashClient.from_config()
    return _load_targets_graphql(client, state_path=state_path, include_existing=include_existing)


class Enricher:
    def __init__(self, source: Any, stash: Any, state: sqlite3.Connection) -> None:
        self.source = source
        self.stash = stash
        self.state = state

    def register(self, targets: list[dict[str, Any]]) -> None:
        with self.state:
            for item in targets:
                self.state.execute(
                    """INSERT INTO items(performer_id,original_name,source_url,updated_at)
                    VALUES(?,?,?,?) ON CONFLICT(performer_id) DO UPDATE SET
                      original_name=excluded.original_name,source_url=excluded.source_url""",
                    (int(item["id"]), item["name"], item["url"], time.time()),
                )

    def pending(self, only_id: int = 0, limit: int = 0) -> list[sqlite3.Row]:
        sql = "SELECT * FROM items WHERE status IN ('pending','error')"
        params: list[Any] = []
        if only_id:
            sql += " AND performer_id=?"
            params.append(only_id)
        sql += " ORDER BY performer_id"
        if limit:
            sql += " LIMIT ?"
            params.append(limit)
        return list(self.state.execute(sql, params))

    def save(self, performer_id: int, status: str, metadata: dict[str, Any], error: str = "") -> None:
        with self.state:
            self.state.execute(
                """UPDATE items SET japanese_name=?,image_url=?,status=?,error=?,updated_at=?
                WHERE performer_id=?""",
                (
                    metadata.get("name") or "", metadata.get("image_url") or "", status,
                    error[:1200], time.time(), performer_id,
                ),
            )

    def merge_exact_name_conflict(
        self, row: sqlite3.Row, resolved: str, image_url: str,
    ) -> str:
        source_url = str(row["source_url"] or "")
        if not source_url.startswith("https://123av.com/cn/actresses/"):
            return ""
        data = self.stash.request(
            """query($q: String!) {
              findPerformers(filter: {per_page: 100}, performer_filter: {
                name: {value: $q, modifier: EQUALS}
              }) { performers { id name urls } }
            }""",
            {"q": resolved},
        )
        matches = [
            candidate for candidate in data["findPerformers"]["performers"]
            if str(candidate["id"]) != str(row["performer_id"])
            and any(str(url).startswith("https://123av.com/") for url in candidate.get("urls") or [])
        ]
        if len(matches) != 1:
            return ""
        destination = matches[0]
        destination_id = str(destination["id"])
        urls = list(dict.fromkeys([*(destination.get("urls") or []), source_url]))
        update: dict[str, Any] = {"id": destination_id, "urls": urls}
        if image_url:
            update["image"] = image_url
        self.stash.request(
            "mutation($input:PerformerUpdateInput!){performerUpdate(input:$input){id name urls image_path}}",
            {"input": update},
        )
        self.stash.request(
            """mutation($source: [ID!]!, $destination: ID!) {
              performerMerge(input: {source: $source, destination: $destination}) { id }
            }""",
            {"source": [str(row["performer_id"])], "destination": destination_id},
        )
        return destination_id

    def update_stash(self, row: sqlite3.Row, metadata: dict[str, Any]) -> str:
        original = str(row["original_name"] or "")
        resolved = japanese_name(metadata.get("name"))
        image_url = str(metadata.get("image_url") or "")
        values: dict[str, Any] = {"id": str(row["performer_id"])}
        if resolved and resolved != original:
            values["name"] = resolved
        if image_url:
            values["image"] = image_url
        if len(values) == 1:
            return "source_missing"
        try:
            self.stash.request(
                "mutation($input:PerformerUpdateInput!){performerUpdate(input:$input){id name image_path}}",
                {"input": values},
            )
            return "done"
        except Exception as exc:
            name_conflict = re.search(r"performer with name '([^']+)' already exists", str(exc))
            if (
                name_conflict and "name" in values
                and western_stash_import.normalize(name_conflict.group(1))
                == western_stash_import.normalize(resolved)
                and self.merge_exact_name_conflict(row, resolved, image_url)
            ):
                return "merged"
            if "name" not in values or not image_url:
                raise
            # A duplicate Japanese name must not prevent a verified avatar update.
            self.stash.request(
                "mutation($input:PerformerUpdateInput!){performerUpdate(input:$input){id image_path}}",
                {"input": {"id": str(row["performer_id"]), "image": image_url}},
            )
            return "name_conflict"

    def merge_verified_duplicates(self) -> dict[str, int]:
        """Merge rows whose 123av actress URL proves the same identity."""
        # A destination may already have been enriched as done; grouping only
        # failed rows would hide the exact same verified source URL.
        rows = list(self.state.execute("SELECT * FROM items ORDER BY performer_id"))
        groups: dict[str, list[sqlite3.Row]] = {}
        for row in rows:
            groups.setdefault(str(row["source_url"]), []).append(row)
        counts = {"groups": 0, "merged": 0, "skipped": 0}
        for source_url, group in groups.items():
            if len(group) < 2:
                counts["skipped"] += 1
                continue
            data = self.stash.request(
                """query($url: String!) {
                  findPerformers(filter: {per_page: 100}, performer_filter: {
                    url: {value: $url, modifier: EQUALS}
                  }) { performers { id name urls } }
                }""",
                {"url": source_url},
            )
            matches = [
                row for row in data["findPerformers"]["performers"]
                if source_url in (row.get("urls") or [])
            ]
            state_ids = {int(row["performer_id"]) for row in group}
            match_ids = {int(row["id"]) for row in matches}
            if len(matches) < 2 or not state_ids <= match_ids:
                counts["skipped"] += 1
                continue
            destination = str(min(matches, key=lambda row: int(row["id"]))["id"])
            sources = [str(row["id"]) for row in matches if str(row["id"]) != destination]
            self.stash.request(
                """mutation($source: [ID!]!, $destination: ID!) {
                  performerMerge(input: {source: $source, destination: $destination}) { id }
                }""",
                {"source": sources, "destination": destination},
            )
            destination_name = str(next(row["name"] for row in matches if str(row["id"]) == destination))
            with self.state:
                for row in group:
                    if str(row["performer_id"]) == destination:
                        if row["status"] not in ("done", "merged"):
                            self.state.execute(
                                "UPDATE items SET status='pending',error='',updated_at=? WHERE performer_id=?",
                                (time.time(), row["performer_id"]),
                            )
                    else:
                        self.state.execute(
                            """UPDATE items SET japanese_name=CASE WHEN ?<>'' THEN ? ELSE japanese_name END,
                                status='merged',error='',updated_at=? WHERE performer_id=?""",
                            (destination_name, destination_name, time.time(), row["performer_id"]),
                        )
                        counts["merged"] += 1
            counts["groups"] += 1
        return counts

    def process(self, row: sqlite3.Row) -> str:
        try:
            metadata = self.source.actress(row["source_url"])
            status = self.update_stash(row, metadata)
            error = "Japanese source name is duplicated or unavailable" if status == "name_conflict" else ""
        except Exception as exc:
            metadata = {}
            status = "error"
            error = f"{type(exc).__name__}: {exc}"
        self.save(int(row["performer_id"]), status, metadata, error)
        return status

    def run_pass(self, only_id: int = 0, limit: int = 0) -> dict[str, int]:
        counts: dict[str, int] = {}
        rows = self.pending(only_id=only_id, limit=limit)
        for index, row in enumerate(rows, 1):
            status = self.process(row)
            counts[status] = counts.get(status, 0) + 1
            if index % 25 == 0 or index == len(rows):
                print(json.dumps({"event": "progress", "processed": index, "pending": len(rows), "counts": counts}, ensure_ascii=False), flush=True)
        return counts


def connect_state(path: str) -> sqlite3.Connection:
    os.makedirs(os.path.dirname(os.path.abspath(path)), mode=0o700, exist_ok=True)
    db = sqlite3.connect(path, timeout=30)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA journal_mode=WAL")
    db.executescript(SCHEMA)
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
    return db


def status(state: sqlite3.Connection) -> dict[str, Any]:
    return {
        "counts": dict(state.execute("SELECT status,COUNT(*) FROM items GROUP BY status").fetchall()),
        "total": state.execute("SELECT COUNT(*) FROM items").fetchone()[0],
        "last_error": [
            dict(row) for row in state.execute(
                "SELECT performer_id,original_name,error FROM items WHERE status='error' ORDER BY updated_at DESC LIMIT 10"
            )
        ],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stash-db", default="")
    parser.add_argument("--state-db", default="")
    parser.add_argument("--stash-endpoint", default="")
    parser.add_argument("--api-key-file", default="")
    parser.add_argument("--proxy", default=None)
    parser.add_argument("--interval", type=float, default=3.0)
    parser.add_argument("--poll-seconds", type=float, default=300.0)
    parser.add_argument("--only-id", type=int, default=0)
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--daemon", action="store_true")
    parser.add_argument("--status", action="store_true")
    parser.add_argument("--merge-duplicates", action="store_true")
    parser.add_argument("--refresh-targets", action="store_true", help="also refresh existing target metadata")
    args = parser.parse_args()
    if args.interval < 0.2 or args.poll_seconds < 1 or args.limit < 0:
        parser.error("interval must be >= 0.2 and poll/limit values positive")
    init_cfg = stash115_config.get_config()
    active_state_path = args.state_db or init_cfg["paths"]["external_dbs"]["performer_enrich_db"]
    state = connect_state(active_state_path)
    if args.merge_duplicates:
        stash = western_stash_import.StashClient(
            args.stash_endpoint or init_cfg["stash"]["graphql_url"],
            args.api_key_file or None,
            api_key=init_cfg["stash"].get("api_key", ""),
        )
        enricher = Enricher(None, stash, state)
        print(json.dumps({"event": "merge_complete", **enricher.merge_verified_duplicates()}, ensure_ascii=False), flush=True)
        state.close()
        return 0
    if args.status:
        print(json.dumps(status(state), ensure_ascii=False, indent=2))
        state.close()
        return 0
    initial_proxy = init_cfg["network"]["proxy_url"] if args.proxy is None else args.proxy
    source = Av123Client(proxy=initial_proxy, interval=args.interval)
    stash = western_stash_import.StashClient(
        args.stash_endpoint or init_cfg["stash"]["graphql_url"],
        args.api_key_file or None,
        api_key=init_cfg["stash"].get("api_key", ""),
    )
    enricher = Enricher(source, stash, state)
    try:
        while True:
            cfg = stash115_config.get_config()
            desired_state_path = args.state_db or cfg["paths"]["external_dbs"]["performer_enrich_db"]
            if desired_state_path != active_state_path:
                state.close()
                active_state_path = desired_state_path
                state = connect_state(active_state_path)
                enricher.state = state

            desired_proxy = cfg["network"]["proxy_url"] if args.proxy is None else args.proxy
            if source.proxy != desired_proxy:
                source.close()
                source = Av123Client(proxy=desired_proxy, interval=args.interval)
                enricher.source = source

            enricher.stash = western_stash_import.StashClient(
                args.stash_endpoint or cfg["stash"]["graphql_url"],
                args.api_key_file or None,
                api_key=cfg["stash"].get("api_key", ""),
            )
            effective_stash_db = args.stash_db or cfg["stash"]["sqlite_ro_path"]
            targets = load_targets(
                effective_stash_db,
                active_state_path,
                args.refresh_targets,
                stash_client=enricher.stash,
            )
            enricher.register(targets)
            counts = enricher.run_pass(only_id=args.only_id, limit=args.limit)
            print(json.dumps({
                "event": "pass_complete", "new_targets": len(targets),
                "target_mode": "full" if args.refresh_targets else "incremental",
                "counts": counts, "status": status(state),
            }, ensure_ascii=False), flush=True)
            if not args.daemon or args.only_id or args.limit:
                return 1 if counts.get("error") else 0
            time.sleep(args.poll_seconds)
    finally:
        source.close()
        state.close()


if __name__ == "__main__":
    raise SystemExit(main())
