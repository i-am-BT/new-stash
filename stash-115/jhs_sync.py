#!/usr/bin/env python3
"""Maintain a complete local JHS status mirror, then apply only increments."""

from __future__ import annotations

import argparse
import json
import logging
import os
import signal
import sqlite3
import sys
import threading
import time
from typing import Any, Iterable

from common.stash_client import StashClient
import jhs_bridge as bridge
import stash115_config


LOG = logging.getLogger("stash-jhs-sync")


def chunks(values: list[str], size: int = 500) -> Iterable[list[str]]:
    for offset in range(0, len(values), size):
        yield values[offset:offset + size]


def record_key(record: dict[str, Any]) -> str:
    return str(record.get("carNum") or "") + "\n" + str(record.get("url") or "")


class JhsSync:
    def __init__(self, args: argparse.Namespace, config=None, client=None) -> None:
        self.args = args
        self._explicit_config = config
        self._explicit_client = client
        self.config: dict[str, Any] = {}
        self.stash_db: str = ""
        self.client: Any = None
        self.refresh_runtime_config()
        self.state = sqlite3.connect(args.state_db, timeout=30)
        self.state.execute("PRAGMA journal_mode=WAL")
        self.state.executescript("""
          CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS remote_status(
            record_key TEXT PRIMARY KEY,status TEXT NOT NULL
          );
        """)
        self.state.commit()
        self.snapshot = None

    def refresh_runtime_config(self) -> None:
        cfg = stash115_config.get_config()
        self.config = self._explicit_config if self._explicit_config is not None else bridge.load_config(cfg)
        self.stash_db = str(self.config.get("stash_db") or "")
        if self._explicit_client is not None:
            self.client = self._explicit_client
        else:
            self.client = StashClient(
                self.args.stash_endpoint or cfg["stash"]["graphql_url"],
                self.args.api_key_file or None,
                api_key=cfg["stash"].get("api_key", ""),
            )

    def _sqlite_available(self) -> bool:
        return bool(self.stash_db and os.path.isfile(self.stash_db) and os.path.getsize(self.stash_db) > 0)

    def _connect_stash_ro(self) -> sqlite3.Connection:
        return sqlite3.connect(
            "file:" + os.path.abspath(self.stash_db) + "?mode=ro",
            uri=True,
            timeout=30,
        )

    def meta(self, key: str, default: str = "") -> str:
        row = self.state.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
        return str(row[0]) if row else default

    def remote_status(self) -> int:
        token = bridge._login(self.config)
        response, _ = bridge._request(
            self.config, "GET", "/api/sync/status",
            headers={"Authorization": "Bearer " + token},
        )
        if response.status_code != 200:
            raise RuntimeError(f"JHS status HTTP {response.status_code}")
        payload = response.json()
        return int(payload.get("lastModified") or payload.get("serverTimestamp") or 0)

    def scene_cursor(self) -> tuple[str, int]:
        row = self.state.execute(
            "SELECT value FROM meta WHERE key='scene_updated_cursor'"
        ).fetchone()
        if not row:
            return "", 0
        value = json.loads(row[0])
        return str(value[0]), int(value[1])

    def current_scene_cursor(self) -> tuple[str, int]:
        if self._sqlite_available():
            db = self._connect_stash_ro()
            try:
                row = db.execute(
                    "SELECT updated_at,id FROM scenes ORDER BY updated_at DESC,id DESC LIMIT 1"
                ).fetchone()
                return (str(row[0]), int(row[1])) if row else ("", 0)
            finally:
                db.close()

        data = self.client.request(
            """query {
              findScenes(filter: {page: 1, per_page: 25, sort: "updated_at", direction: DESC}) {
                scenes { id updated_at }
              }
            }"""
        )
        scenes = (data.get("findScenes") or {}).get("scenes") or []
        if not scenes:
            return ("", 0)
        best = max(scenes, key=lambda s: (str(s.get("updated_at") or ""), int(s["id"])))
        return (str(best.get("updated_at") or ""), int(best["id"]))

    def changed_scene_ids(self, cursor: tuple[str, int]) -> tuple[set[str], tuple[str, int]]:
        updated_at, scene_id = cursor
        if self._sqlite_available():
            db = self._connect_stash_ro()
            try:
                rows = db.execute(
                    """SELECT id,updated_at FROM scenes
                    WHERE updated_at>? OR (updated_at=? AND id>?)
                    ORDER BY updated_at,id LIMIT 10000""",
                    (updated_at, updated_at, scene_id),
                ).fetchall()
                if not rows:
                    return set(), cursor
                return {str(row[0]) for row in rows}, (str(rows[-1][1]), int(rows[-1][0]))
            finally:
                db.close()

        matched: list[tuple[str, int]] = []
        page = 1
        per_page = 250
        while len(matched) < 10000:
            data = self.client.request(
                """query($page: Int!, $per_page: Int!) {
                  findScenes(filter: {page: $page, per_page: $per_page, sort: "updated_at", direction: DESC}) {
                    count
                    scenes { id updated_at }
                  }
                }""",
                {"page": page, "per_page": per_page},
            )
            block = data.get("findScenes") or {}
            scenes = block.get("scenes") or []
            if not scenes:
                break
            stop_paging = False
            for row in scenes:
                row_ts = str(row.get("updated_at") or "")
                row_id = int(row["id"])
                if row_ts > updated_at or (row_ts == updated_at and row_id > scene_id):
                    matched.append((row_ts, row_id))
                elif updated_at and row_ts < updated_at:
                    stop_paging = True
            if stop_paging or page * per_page >= int(block.get("count") or 0):
                break
            page += 1

        if not matched:
            return set(), cursor
        matched.sort()
        trimmed = matched[:10000]
        return {str(item[1]) for item in trimmed}, trimmed[-1]

    def candidate_scenes(self, records: list[dict[str, Any]]) -> set[str]:
        codes = {key for record in records for key in bridge._record_keys(record)[0]}
        urls = {key for record in records for key in bridge._record_keys(record)[1]}
        if not codes and not urls:
            return set()
        if self._sqlite_available():
            db = self._connect_stash_ro()
            try:
                db.create_function("JHS_CODE", 1, bridge.compact_code)
                db.create_function("JHS_URL", 1, bridge.normalize_url)
                db.execute("CREATE TEMP TABLE sync_codes(key TEXT PRIMARY KEY)")
                db.execute("CREATE TEMP TABLE sync_urls(key TEXT PRIMARY KEY)")
                db.executemany("INSERT OR IGNORE INTO sync_codes VALUES(?)", [(key,) for key in codes])
                db.executemany("INSERT OR IGNORE INTO sync_urls VALUES(?)", [(key,) for key in urls])
                rows = db.execute("""
                  SELECT s.id FROM scenes s JOIN sync_codes c ON JHS_CODE(s.code)=c.key
                  UNION
                  SELECT u.scene_id FROM scene_urls u JOIN sync_urls r ON JHS_URL(u.url)=r.key
                  UNION
                  SELECT sid.scene_id FROM scene_stash_ids sid JOIN sync_urls r ON JHS_URL(
                    CASE lower(rtrim(sid.endpoint,'/'))
                      WHEN 'https://javdb.com' THEN 'https://javdb.com/'||ltrim(sid.stash_id,'/')
                      WHEN 'http://javdb.com' THEN 'https://javdb.com/'||ltrim(sid.stash_id,'/')
                      WHEN 'https://123av.com' THEN 'https://123av.com/cn/v/'||ltrim(sid.stash_id,'/')
                      WHEN 'http://123av.com' THEN 'https://123av.com/cn/v/'||ltrim(sid.stash_id,'/')
                      ELSE sid.stash_id END)=r.key
                """).fetchall()
                return {str(row[0]) for row in rows}
            finally:
                db.close()

        matched_ids: set[str] = set()
        page = 1
        per_page = 250
        while True:
            data = self.client.request(
                """query($page: Int!, $per_page: Int!) {
                  findScenes(filter: {page: $page, per_page: $per_page}) {
                    count
                    scenes {
                      id code urls
                      stash_ids { endpoint stash_id }
                    }
                  }
                }""",
                {"page": page, "per_page": per_page},
            )
            block = data.get("findScenes") or {}
            scenes = block.get("scenes") or []
            if not scenes:
                break
            for scene in scenes:
                sid = str(scene["id"])
                c_key = bridge.compact_code(str(scene.get("code") or ""))
                if c_key and c_key in codes:
                    matched_ids.add(sid)
                    continue
                hit = False
                for raw_u in scene.get("urls") or []:
                    u_key = bridge.normalize_url(str(raw_u or ""))
                    if u_key and u_key in urls:
                        hit = True
                        break
                if hit:
                    matched_ids.add(sid)
                    continue
                for entry in scene.get("stash_ids") or []:
                    endpoint = str((entry or {}).get("endpoint") or "").rstrip("/").lower()
                    val = str((entry or {}).get("stash_id") or "")
                    if endpoint in {"https://javdb.com", "http://javdb.com"}:
                        expanded = "https://javdb.com/" + val.lstrip("/")
                    elif endpoint in {"https://123av.com", "http://123av.com"}:
                        expanded = "https://123av.com/cn/v/" + val.lstrip("/")
                    else:
                        expanded = val
                    u_key = bridge.normalize_url(expanded)
                    if u_key and u_key in urls:
                        matched_ids.add(sid)
                        break
            if page * per_page >= int(block.get("count") or 0):
                break
            page += 1
        return matched_ids

    def ensure_tag_ids(self) -> dict[str, str]:
        output = {}
        for status, label in self.config["status_labels"].items():
            data = self.client.request(
                "query($q:String!){findTags(filter:{q:$q,per_page:100}){tags{id name}}}",
                {"q": label},
            )
            exact = [row for row in data["findTags"]["tags"] if row.get("name") == label]
            if len(exact) > 1:
                raise RuntimeError("ambiguous Stash status tag: " + label)
            if exact:
                output[status] = str(exact[0]["id"])
            else:
                created = self.client.request(
                    "mutation($input:TagCreateInput!){tagCreate(input:$input){id}}",
                    {"input": {"name": label, "description": "由 Stash 与 JHS 同步记录看板共用"}},
                )
                output[status] = str(created["tagCreate"]["id"])
        return output

    def apply_changes(self, changes: dict[str, str]) -> None:
        if not changes:
            return
        tag_ids = self.ensure_tag_ids()
        managed_ids = list(tag_ids.values())
        total = len(changes)
        completed = 0
        for ids in chunks(sorted(changes, key=int)):
            self.client.request(
                "mutation($input:BulkSceneUpdateInput!){bulkSceneUpdate(input:$input){id}}",
                {"input": {"ids": ids, "tag_ids": {"mode": "REMOVE", "ids": managed_ids}}},
            )
            for status in self.config["status_labels"]:
                status_ids = [scene_id for scene_id in ids if changes[scene_id] == status]
                if status_ids:
                    self.client.request(
                        "mutation($input:BulkSceneUpdateInput!){bulkSceneUpdate(input:$input){id}}",
                        {"input": {"ids": status_ids, "tag_ids": {"mode": "ADD", "ids": [tag_ids[status]]}}},
                    )
            completed += len(ids)
            LOG.info("apply_progress processed=%d total=%d", completed, total)

    def sync_once(self, force: bool = False) -> dict[str, int]:
        self.refresh_runtime_config()
        if not self.config.get("enabled"):
            LOG.info("jhs_sync skipped: JHS integration is disabled or unconfigured")
            return {
                "remote_records": 0, "changed_remote": 0, "candidates": 0,
                "updated": 0, "ambiguous": 0, "removed_remote": 0, "resolved_ambiguous": 0,
            }
        server_ts = self.remote_status()
        previous_ts = int(self.meta("last_remote_ts", "0"))
        if force or self.snapshot is None or server_ts != previous_ts:
            self.snapshot = bridge.fetch_snapshot(self.config, force=True)
        records = {
            record_key(record): record
            for record in self.snapshot["records"]
            if str(record.get("status") or "") in self.config["status_labels"]
        }
        old_statuses = dict(self.state.execute("SELECT record_key,status FROM remote_status"))
        current_statuses = {key: str(record["status"]) for key, record in records.items()}
        changed_keys = {
            key for key, status in current_statuses.items()
            if force or old_statuses.get(key) != status
        }
        initial = not self.meta("scene_updated_cursor")
        cursor = self.current_scene_cursor() if initial else self.scene_cursor()
        new_scene_ids, next_cursor = (set(), cursor) if initial else self.changed_scene_ids(cursor)
        changed_records = [records[key] for key in changed_keys]
        candidates = self.candidate_scenes(changed_records) | new_scene_ids
        LOG.info(
            "match_start remote=%d changed=%d new_scenes=%d candidates=%d",
            len(records), len(changed_keys), len(new_scene_ids), len(candidates),
        )
        changes = {}
        ambiguous = 0
        resolved_ambiguous = 0
        for ids in chunks(sorted(candidates, key=int)):
            scenes = bridge.read_scene_identities(ids, self.stash_db)
            for scene_id, scene in scenes.items():
                matched = bridge.match_record(scene, self.snapshot)
                matched_candidates = []
                if not matched:
                    matched_candidates = bridge._candidate_records(scene, self.snapshot)
                    candidate_statuses = {
                        str(record.get("status") or "") for record in matched_candidates
                    }
                    if len(matched_candidates) > 1 and len(candidate_statuses) == 1:
                        matched = matched_candidates[0]
                        resolved_ambiguous += 1
                    elif matched_candidates:
                        ambiguous += 1
                if not matched:
                    continue
                if record_key(matched) not in changed_keys and scene_id not in new_scene_ids:
                    continue
                status = str(matched.get("status") or "")
                wanted = {self.config["status_labels"][status]}
                if set(scene.get("tags") or []) != wanted:
                    changes[scene_id] = status
        if changes:
            self.apply_changes(changes)
        with self.state:
            self.state.execute("DELETE FROM remote_status")
            self.state.executemany(
                "INSERT INTO remote_status VALUES(?,?)", current_statuses.items()
            )
            self.state.execute(
                "INSERT OR REPLACE INTO meta VALUES('last_remote_ts',?)", (str(server_ts),)
            )
            self.state.execute(
                "INSERT OR REPLACE INTO meta VALUES('scene_updated_cursor',?)",
                (json.dumps(next_cursor, separators=(",", ":")),),
            )
        stats = {
            "remote_records": len(records), "changed_remote": len(changed_keys),
            "candidates": len(candidates), "updated": len(changes),
            "ambiguous": ambiguous, "removed_remote": len(set(old_statuses) - set(records)),
            "resolved_ambiguous": resolved_ambiguous,
        }
        LOG.info("sync_complete %s", json.dumps(stats, sort_keys=True))
        return stats


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state-db", default=stash115_config.get_config()["paths"]["external_dbs"]["jhs_sync_db"])
    parser.add_argument("--stash-endpoint", default="")
    parser.add_argument("--api-key-file", default="")
    parser.add_argument("--poll-seconds", type=int, default=60)
    parser.add_argument("--daemon", action="store_true")
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    os.makedirs(os.path.dirname(args.state_db), mode=0o700, exist_ok=True)
    worker = JhsSync(args)
    stop = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    while not stop.is_set():
        try:
            worker.sync_once(force=args.force)
            args.force = False
        except Exception as exc:
            LOG.error("sync_failed %s: %s", type(exc).__name__, exc)
        if not args.daemon:
            break
        stop.wait(max(15, args.poll_seconds))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
