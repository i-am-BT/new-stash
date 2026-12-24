#!/usr/bin/env python3
"""Run the bounded 123av importer until every enabled category is complete."""

from __future__ import annotations

import argparse
import fcntl
import json
import os
import subprocess
import sys
import time
from typing import Any
import stash115_config


CATEGORIES = ("censored", "uncensored", "FC2")
def _default_db() -> str:
    return stash115_config.get_config()["paths"]["external_dbs"]["japanese_db"]

DEFAULT_DB = ""


def read_status(python: str, importer: str, db: str) -> dict[str, Any]:
    result = subprocess.run(
        [python, importer, "--status", "--db", db],
        check=True, capture_output=True, text=True, timeout=60,
    )
    return json.loads(result.stdout)


def pending_categories(report: dict[str, Any]) -> list[str]:
    checkpoints = report.get("checkpoints") or {}
    return [
        category for category in CATEGORIES
        if not bool((checkpoints.get(category) or {}).get("complete", False))
    ]


def compact_report(report: dict[str, Any]) -> dict[str, Any]:
    categories = {}
    for category, rows in (report.get("categories") or {}).items():
        categories[category] = [
            {
                key: value for key, value in row.items()
                if key in {"page", "next_page", "source_count", "result", "error"}
            }
            for row in rows
        ]
    return {"apply": report.get("apply"), "failed": report.get("failed"), "categories": categories}


def run_import(command: list[str]) -> tuple[subprocess.CompletedProcess, dict[str, Any]]:
    result = subprocess.run(command, capture_output=True, text=True)
    try:
        report = json.loads(result.stdout)
        compact = compact_report(report)
    except (json.JSONDecodeError, TypeError):
        compact = {"stdout": result.stdout[-4000:], "stderr": result.stderr[-4000:]}
    return result, compact


def acquire_lock(db: str):
    os.makedirs(os.path.dirname(os.path.abspath(db)), mode=0o700, exist_ok=True)
    lock_path = os.path.join(os.path.dirname(os.path.abspath(db)), "full-crawl.lock")
    handle = open(lock_path, "a+", encoding="ascii")
    try:
        fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        handle.close()
        raise RuntimeError("another Japanese full-crawl runner is active")
    handle.seek(0)
    handle.truncate()
    handle.write(str(os.getpid()))
    handle.flush()
    return handle


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", default=_default_db())
    parser.add_argument("--python", default=sys.executable)
    parser.add_argument("--importer", default=os.path.join(os.path.dirname(__file__), "japanese_stash_import.py"))
    parser.add_argument("--pages-per-pass", type=int, default=1)
    parser.add_argument("--interval", type=float, default=3.0)
    parser.add_argument("--pause", type=float, default=5.0)
    parser.add_argument("--retry-delay", type=float, default=60.0)
    parser.add_argument("--recent-pages", type=int, default=2)
    parser.add_argument("--recent-interval", type=float, default=900.0)
    parser.add_argument("--once", action="store_true", help="run one bounded pass, then exit")
    args = parser.parse_args()
    if not 1 <= args.pages_per_pass <= 20 or not 1 <= args.recent_pages <= 5:
        parser.error("--pages-per-pass must be 1-20")
    if min(args.interval, args.pause, args.retry_delay, args.recent_interval) < 0:
        parser.error("interval and delays must be non-negative")

    lock_handle = acquire_lock(args.db)
    failures = 0
    next_recent = 0.0
    try:
        while True:
            if time.monotonic() >= next_recent:
                recent_command = [
                    args.python, args.importer, "--db", args.db, "--apply",
                    "--page", "1", "--pages", str(args.recent_pages), "--limit", "100",
                    "--interval", str(args.interval), "--no-checkpoint",
                ]
                for category in CATEGORIES:
                    recent_command.extend(("--category", category))
                started = time.time()
                recent_result, recent_compact = run_import(recent_command)
                print(json.dumps({
                    "event": "recent_pass", "categories": list(CATEGORIES),
                    "returncode": recent_result.returncode,
                    "elapsed_seconds": round(time.time() - started, 1),
                    "report": recent_compact,
                }, ensure_ascii=False), flush=True)
                next_recent = time.monotonic() + args.recent_interval
            before = read_status(args.python, args.importer, args.db)
            pending = pending_categories(before)
            if not pending:
                print(json.dumps({"event": "backfill_complete", "status": before}, ensure_ascii=False), flush=True)
                if args.once:
                    return 0
                time.sleep(min(60.0, max(1.0, next_recent - time.monotonic())))
                continue
            command = [
                args.python, args.importer, "--db", args.db, "--apply",
                "--pages", str(args.pages_per_pass), "--limit", "100",
                "--interval", str(args.interval),
            ]
            for category in pending:
                command.extend(("--category", category))
            started = time.time()
            result, compact = run_import(command)
            after = read_status(args.python, args.importer, args.db)
            print(json.dumps({
                "event": "pass", "categories": pending, "returncode": result.returncode,
                "elapsed_seconds": round(time.time() - started, 1),
                "report": compact, "status": after,
            }, ensure_ascii=False), flush=True)
            if args.once:
                return result.returncode
            if result.returncode:
                failures += 1
                delay = min(args.retry_delay * (2 ** min(failures - 1, 3)), 300.0)
            else:
                failures = 0
                delay = args.pause
            print(json.dumps({"event": "sleep", "seconds": delay}, ensure_ascii=False), flush=True)
            time.sleep(delay)
    finally:
        lock_handle.close()


if __name__ == "__main__":
    raise SystemExit(main())
