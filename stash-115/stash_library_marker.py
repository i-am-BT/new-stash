#!/usr/bin/env python3
"""Mark Stash scenes present in the STRM library and flush transfer successes."""

from __future__ import annotations

import argparse
import json
import os
import sqlite3
import threading
import time
from typing import Any, Iterable

from common.stash_client import StashClient
import jhs_bridge
import library_index_build as identities
import stash115_config


STATE_SCHEMA = """
CREATE TABLE IF NOT EXISTS pending_scenes (
  scene_id TEXT PRIMARY KEY, reason TEXT NOT NULL, created_at REAL NOT NULL
);
"""
state_lock = threading.RLock()


def current_tag_name() -> str:
    return stash115_config.get_config()["library_marker"]["tag_name"]


def default_index_path() -> str:
    return stash115_config.get_config()["paths"]["external_dbs"]["library_index_db"]


def default_state_path() -> str:
    return stash115_config.get_config()["paths"]["external_dbs"]["library_pending_db"]


def default_stash_db_path() -> str:
    return stash115_config.get_config()["stash"]["sqlite_ro_path"]


def readonly(path: str) -> sqlite3.Connection:
    db = sqlite3.connect("file:" + os.path.abspath(path) + "?mode=ro", uri=True)
    db.row_factory = sqlite3.Row
    return db


def state_connect(path: str = "") -> sqlite3.Connection:
    path = path or default_state_path()
    os.makedirs(os.path.dirname(os.path.abspath(path)), mode=0o700, exist_ok=True)
    db = sqlite3.connect(path, timeout=30)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA journal_mode=WAL")
    db.executescript(STATE_SCHEMA)
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
    return db


def queue_scenes(scene_ids: Iterable[str], reason: str, db_path: str = "") -> int:
    cfg = stash115_config.get_config()
    if cfg["workers"]["shadow_readonly"] or not cfg["library_marker"]["enabled"]:
        return 0
    values = [(str(scene_id), reason, time.time()) for scene_id in scene_ids if str(scene_id).isdigit()]
    if not values:
        return 0
    with state_lock, state_connect(db_path) as db:
        before = db.total_changes
        db.executemany("INSERT OR IGNORE INTO pending_scenes VALUES(?,?,?)", values)
        return db.total_changes - before


def ensure_tag(client: Any, tag_name: str = "") -> str:
    tag_name = tag_name or current_tag_name()
    data = client.request(
        "query($q:String!){findTags(filter:{q:$q,per_page:100}){tags{id name aliases}}}",
        {"q": tag_name},
    )
    exact = [
        row
        for row in data["findTags"]["tags"]
        if (row.get("name") or "").casefold() == tag_name.casefold()
        or any((alias or "").casefold() == tag_name.casefold() for alias in row.get("aliases") or [])
    ]
    if len(exact) > 1:
        raise RuntimeError("ambiguous library tag")
    if exact:
        return str(exact[0]["id"])
    data = client.request(
        "mutation($input:TagCreateInput!){tagCreate(input:$input){id}}",
        {"input": {"name": tag_name, "description": "已确认存在于当前 STRM/115 影视库"}},
    )
    return str(data["tagCreate"]["id"])


def sync_jhs_has_down(scene_ids: Iterable[str]) -> dict[str, Any]:
    values = [str(scene_id) for scene_id in scene_ids if str(scene_id).isdigit()]
    if not values:
        return {"pushed": 0, "skipped": True}
    return jhs_bridge.push_scene_statuses(values, "hasDown")


def flush_pending(client: Any, db_path: str = "", limit: int = 1000) -> int:
    cfg = stash115_config.get_config()
    if cfg["workers"]["shadow_readonly"] or not cfg["library_marker"]["enabled"]:
        return 0
    with state_lock, state_connect(db_path) as db:
        rows = db.execute("SELECT scene_id FROM pending_scenes ORDER BY created_at LIMIT ?", (limit,)).fetchall()
        if not rows:
            return 0
        tag_id = ensure_tag(client, cfg["library_marker"]["tag_name"])
        completed = 0
        for offset in range(0, len(rows), 100):
            ids = [row["scene_id"] for row in rows[offset:offset + 100]]
            client.request(
                "mutation($input:BulkSceneUpdateInput!){bulkSceneUpdate(input:$input){id}}",
                {"input": {"ids": ids, "tag_ids": {"mode": "ADD", "ids": [tag_id]}}},
            )
            sync_jhs_has_down(ids)
            db.executemany("DELETE FROM pending_scenes WHERE scene_id=?", [(v,) for v in ids])
            completed += len(ids)
        return completed


def matching_scenes(stash_db_path: str = "", index_path: str = "") -> dict[str, list[str]]:
    stash_db_path = stash_db_path or default_stash_db_path()
    index_path = index_path or default_index_path()
    if not stash_db_path or not os.path.isfile(stash_db_path) or not index_path or not os.path.isfile(index_path):
        return {}
    tag_name = current_tag_name()
    matches: dict[str, set[str]] = {}
    with readonly(stash_db_path) as stash:
        stash.create_function("CODE_KEY", 1, identities.code_key)
        stash.execute(
            "ATTACH DATABASE ? AS library_index",
            ("file:" + os.path.abspath(index_path) + "?mode=ro",),
        )
        untagged = """
          NOT EXISTS (
            SELECT 1 FROM scenes_tags st JOIN tags t ON t.id=st.tag_id
            WHERE st.scene_id=s.id AND t.name=?
          )
        """
        queries = (
            ("western_strm_verified", f"""
              SELECT s.id FROM scenes s
              WHERE {untagged} AND EXISTS (
                SELECT 1 FROM scene_stash_ids sid
                JOIN library_index.western_ids w ON w.stashdb_id=sid.stash_id
                WHERE sid.scene_id=s.id
                  AND rtrim(lower(sid.endpoint),'/')='https://stashdb.org/graphql'
              )
            """),
            ("japanese_strm_code", f"""
              SELECT s.id FROM scenes s
              WHERE {untagged} AND (
                CODE_KEY(COALESCE(s.code,'')) IN (
                  SELECT code_key FROM library_index.japanese_codes
                ) OR EXISTS (
                  SELECT 1 FROM scene_stash_ids sid
                  WHERE sid.scene_id=s.id
                    AND rtrim(lower(sid.endpoint),'/')='https://123av.com'
                    AND CODE_KEY(COALESCE(sid.stash_id,'')) IN (
                      SELECT code_key FROM library_index.japanese_codes
                    )
                )
              )
            """),
        )
        for reason, query in queries:
            for row in stash.execute(query, (tag_name,)):
                matches.setdefault(str(row["id"]), set()).add(reason)
    return {scene_id: sorted(reasons) for scene_id, reasons in matches.items()}


def stash_client() -> StashClient:
    return StashClient.from_config()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--loop", action="store_true")
    parser.add_argument("--index", default="")
    parser.add_argument("--state", default="")
    parser.add_argument("--stash-db", default="")
    parser.add_argument("--scan-interval", type=float, default=600)
    parser.add_argument("--flush-interval", type=float, default=60)
    args = parser.parse_args()
    if args.loop and not args.apply:
        parser.error("--loop requires --apply")
    last_scan = 0.0
    while True:
        try:
            now = time.monotonic()
            client = stash_client() if args.apply else None
            matches = (
                matching_scenes(args.stash_db, args.index)
                if now - last_scan >= args.scan_interval
                else {}
            )
            if now - last_scan >= args.scan_interval:
                last_scan = now
            if args.apply:
                queued = 0
                groups: dict[str, list[str]] = {}
                for scene_id, reasons in matches.items():
                    groups.setdefault("+".join(reasons), []).append(scene_id)
                for reason, scene_ids in groups.items():
                    queued += queue_scenes(scene_ids, reason, args.state)
                marked = flush_pending(client, args.state)
                with state_connect(args.state) as db:
                    pending = db.execute("SELECT count(*) FROM pending_scenes").fetchone()[0]
                print(
                    json.dumps(
                        {"matched": len(matches), "queued": queued, "marked": marked, "pending": pending},
                        ensure_ascii=False,
                    ),
                    flush=True,
                )
            else:
                reason_counts: dict[str, int] = {}
                for reasons in matches.values():
                    for reason in reasons:
                        reason_counts[reason] = reason_counts.get(reason, 0) + 1
                print(
                    json.dumps(
                        {
                            "apply": False,
                            "would_mark": len(matches),
                            "reasons": reason_counts,
                            "scene_id_examples": sorted(matches, key=int)[:50],
                        },
                        ensure_ascii=False,
                    )
                )
            if not args.loop:
                return 0
        except Exception as exc:
            print(json.dumps({"error": type(exc).__name__ + ": " + str(exc)}, ensure_ascii=False), flush=True)
            if not args.loop:
                return 1
        time.sleep(args.flush_interval)


if __name__ == "__main__":
    raise SystemExit(main())
