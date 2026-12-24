#!/usr/bin/env python3
"""Append 123AV codes to Japanese Stash scene titles."""

from __future__ import annotations

import argparse
import json
import os
import re
import sqlite3
import time
from typing import Any
import stash115_config


DEFAULT_DB = ""
JAPANESE_TAGS = ("有码", "无码", "FC2")


def format_scene_title(title: Any, code: Any) -> str:
    base = re.sub(r"\s+", " ", str(title or "")).strip()
    code = str(code or "").strip()
    if not code:
        return base
    suffix = re.compile(
        rf"(?:\s*[\(\[（【]\s*{re.escape(code)}\s*[\)\]）】]|[\s_-]+{re.escape(code)})\s*$",
        re.I,
    )
    base = suffix.sub("", base).strip()
    if not base or base.casefold() == code.casefold():
        return code
    return f"{base} [{code}]"


def candidate_rows(db: sqlite3.Connection) -> list[sqlite3.Row]:
    placeholders = ",".join("?" for _ in JAPANESE_TAGS)
    return list(db.execute(
        f"""
        SELECT DISTINCT s.id,s.title,s.code
        FROM scenes s
        JOIN scenes_tags st ON st.scene_id=s.id
        JOIN tags t ON t.id=st.tag_id
        WHERE t.name IN ({placeholders}) AND trim(coalesce(s.code,''))<>''
        ORDER BY s.id
        """,
        JAPANESE_TAGS,
    ))


def update_report(db: sqlite3.Connection, apply: bool = False, backup: str = "") -> dict[str, Any]:
    rows = candidate_rows(db)
    changes = []
    for row in rows:
        title = format_scene_title(row["title"], row["code"])
        if title != row["title"]:
            changes.append((title, row["id"], row["title"], row["code"]))
    report: dict[str, Any] = {
        "apply": apply, "japanese_scenes": len(rows), "changed": len(changes), "unchanged": len(rows) - len(changes),
    }
    if not apply:
        report["samples"] = [
            {"id": scene_id, "old": old, "new": new, "code": code}
            for new, scene_id, old, code in changes[:10]
        ]
        return report
    if backup:
        os.makedirs(os.path.dirname(os.path.abspath(backup)), mode=0o700, exist_ok=True)
        payload = {
            "created_at": time.time(),
            "rows": [
                {"id": scene_id, "old_title": old, "code": code}
                for _, scene_id, old, code in changes
            ],
        }
        with open(backup, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False)
        os.chmod(backup, 0o600)
    with db:
        db.executemany("UPDATE scenes SET title=? WHERE id=?", [(new, scene_id) for new, scene_id, _, _ in changes])
    remaining = sum(
        1 for row in candidate_rows(db)
        if format_scene_title(row["title"], row["code"]) != row["title"]
    )
    report["remaining"] = remaining
    report["backup"] = backup
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", default=stash115_config.get_config()["stash"]["sqlite_ro_path"])
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--backup", default="")
    args = parser.parse_args()
    mode = "rw" if args.apply else "ro"
    db = sqlite3.connect("file:" + os.path.abspath(args.db) + "?mode=" + mode, uri=True, timeout=60)
    db.row_factory = sqlite3.Row
    try:
        print(json.dumps(update_report(db, args.apply, args.backup), ensure_ascii=False, indent=2))
    finally:
        db.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
