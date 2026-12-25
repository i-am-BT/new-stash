#!/usr/bin/env python3
"""Persistent local magnet index and non-blocking background lookup queue."""

from __future__ import annotations

import json
import os
import re
import sqlite3
import threading
import time
import unicodedata
from typing import Any, Iterable, Optional

import stash115_config


SCHEMA = """
CREATE TABLE IF NOT EXISTS magnet_index (
  code TEXT NOT NULL,
  core_code TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,
  info_hash TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  magnet TEXT NOT NULL DEFAULT '',
  size TEXT NOT NULL DEFAULT '',
  published_at TEXT NOT NULL DEFAULT '',
  candidate_json TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  updated_at REAL NOT NULL,
  last_checked_at REAL NOT NULL,
  PRIMARY KEY(code, source, info_hash)
);
CREATE INDEX IF NOT EXISTS magnet_index_core_idx ON magnet_index(core_code, code);
CREATE TABLE IF NOT EXISTS magnet_requests (
  code TEXT PRIMARY KEY,
  core_code TEXT NOT NULL DEFAULT '',
  record_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL,
  source_results_json TEXT NOT NULL DEFAULT '[]',
  error TEXT NOT NULL DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 0,
  priority INTEGER NOT NULL DEFAULT 100,
  created_at REAL NOT NULL,
  updated_at REAL NOT NULL,
  last_checked_at REAL NOT NULL DEFAULT 0,
  next_attempt_at REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS magnet_requests_claim_idx
  ON magnet_requests(status, priority, next_attempt_at, created_at);
CREATE TABLE IF NOT EXISTS magnet_prefetch_state (
  id TEXT PRIMARY KEY,
  last_rowid INTEGER NOT NULL DEFAULT 0,
  updated_at REAL NOT NULL
);
"""


def fc2_number(value: str) -> str:
    match = re.search(
        r"(?<![A-Z0-9])FC2[\s_-]*(?:PPV[\s_-]*)?(\d{1,9})(?!\d)",
        unicodedata.normalize("NFKC", str(value or "")),
        re.I,
    )
    return match.group(1) if match else ""


def normalize_code(value: str) -> str:
    code = unicodedata.normalize("NFKC", str(value or "")).strip().upper()
    number = fc2_number(code)
    if number:
        return "FC2-PPV-" + number
    return re.sub(r"[\s]+", "-", code)


def code_core(value: str) -> str:
    match = re.search(
        r"(?<![A-Z0-9])(\d{4,8}[-_]\d{2,8})(?![A-Z0-9])",
        normalize_code(value),
    )
    return match.group(1) if match else ""


def info_hash(value: Any) -> str:
    match = re.search(
        r"(?:urn:btih:)?([a-fA-F0-9]{40}|[A-Z2-7a-z2-7]{32})(?:[&#]|$)",
        str(value or ""),
    )
    return match.group(1).lower() if match else ""


def candidate_hash(candidate: dict[str, Any]) -> str:
    return info_hash(candidate.get("info_hash")) or info_hash(candidate.get("magnet"))


def same_code(left: str, right: str) -> bool:
    left_code = normalize_code(left)
    right_code = normalize_code(right)
    if not left_code or not right_code:
        return False
    if left_code == right_code:
        return True
    left_core = code_core(left_code)
    return bool(left_core and left_core == code_core(right_code))


class MagnetIndex:
    def __init__(
        self,
        db_path: str,
        negative_ttl: int = 21600,
        error_ttl: int = 300,
    ) -> None:
        self.db_path = db_path
        self.negative_ttl = max(60, int(negative_ttl))
        self.error_ttl = max(30, int(error_ttl))
        self.lock = threading.RLock()

    def connect(self) -> sqlite3.Connection:
        os.makedirs(os.path.dirname(self.db_path), mode=0o700, exist_ok=True)
        conn = sqlite3.connect(self.db_path, timeout=30)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA foreign_keys=ON")
        return conn

    def init(self) -> None:
        with self.lock, self.connect() as conn:
            columns = {
                row["name"] for row in conn.execute("PRAGMA table_info(magnet_requests)")
            }
            if columns and "priority" not in columns:
                conn.execute(
                    "ALTER TABLE magnet_requests ADD COLUMN priority INTEGER NOT NULL DEFAULT 100"
                )
            index_columns = {row["name"] for row in conn.execute("PRAGMA table_info(magnet_index)")}
            if index_columns and "position" not in index_columns:
                conn.execute("ALTER TABLE magnet_index ADD COLUMN position INTEGER NOT NULL DEFAULT 0")
            conn.executescript(SCHEMA)
            conn.execute(
                "UPDATE magnet_requests SET status='queued',updated_at=? WHERE status='resolving'",
                (time.time(),),
            )

    def _request(self, conn: sqlite3.Connection, code: str) -> Optional[sqlite3.Row]:
        row = conn.execute("SELECT * FROM magnet_requests WHERE code=?", (code,)).fetchone()
        if row is not None:
            return row
        core = code_core(code)
        if not core:
            return None
        return conn.execute(
            "SELECT * FROM magnet_requests WHERE core_code=? ORDER BY updated_at DESC LIMIT 1",
            (core,),
        ).fetchone()

    def _candidates(self, conn: sqlite3.Connection, code: str) -> list[dict[str, Any]]:
        row = self._request(conn, code)
        indexed_code = str(row["code"]) if row is not None else code
        rows = conn.execute(
            "SELECT candidate_json FROM magnet_index WHERE code=? ORDER BY position,source,info_hash",
            (indexed_code,),
        ).fetchall()
        if not rows:
            core = code_core(indexed_code)
            if core:
                rows = conn.execute(
                    "SELECT candidate_json FROM magnet_index WHERE core_code=? "
                    "ORDER BY code,position,source,info_hash",
                    (core,),
                ).fetchall()
        candidates = []
        seen = set()
        for row in rows:
            candidate = json.loads(row["candidate_json"])
            key = candidate_hash(candidate)
            if not key or key in seen:
                continue
            seen.add(key)
            if "url" in candidate:
                candidate["url"] = stash115_config.sanitize_http_url(candidate.get("url"))
            candidates.append(candidate)
        return candidates

    def enqueue(
        self,
        record: dict[str, Any],
        force: bool = False,
        priority: int = 0,
        skip_ready: bool = False,
    ) -> bool:
        code = normalize_code(record.get("code"))
        if not code:
            return False
        now = time.time()
        core = code_core(code)
        serialized = json.dumps(record, ensure_ascii=False)
        with self.lock, self.connect() as conn:
            existing = self._request(conn, code)
            if existing is None:
                conn.execute(
                    "INSERT INTO magnet_requests "
                    "(code,core_code,record_json,status,priority,created_at,updated_at) "
                    "VALUES(?,?,?,'queued',?,?,?)",
                    (code, core, serialized, int(priority), now, now),
                )
                return True
            if skip_ready and existing["status"] == "ready" and not force:
                return False
            if existing["status"] in {"queued", "resolving"} and not force:
                if int(priority) < int(existing["priority"]):
                    conn.execute(
                        "UPDATE magnet_requests SET priority=?,record_json=?,updated_at=? WHERE code=?",
                        (int(priority), serialized, now, existing["code"]),
                    )
                return False
            if not force and existing["next_attempt_at"] > now:
                return False
            conn.execute(
                "UPDATE magnet_requests SET record_json=?,status='queued',priority=?,error='',"
                "updated_at=?,next_attempt_at=0 WHERE code=?",
                (serialized, int(priority), now, existing["code"]),
            )
            return True

    def lookup(self, record: dict[str, Any], priority: int = 0) -> dict[str, Any]:
        code = normalize_code(record.get("code"))
        if not code:
            return {
                **record, "source": "none", "candidates": [], "source_results": [],
                "detail_status": "no_magnet", "detail_error": "missing code",
            }
        with self.lock, self.connect() as conn:
            state = self._request(conn, code)
            candidates = self._candidates(conn, code)
            source_results = json.loads(state["source_results_json"] or "[]") if state else []
            if candidates:
                sources = []
                for candidate in candidates:
                    source = str(candidate.get("source") or "unknown")
                    if source not in sources:
                        sources.append(source)
                return {
                    **record, "source": "+".join(sources), "candidates": candidates,
                    "source_results": source_results,
                    "detail_status": "ready", "detail_error": "", "index_status": "hit",
                }
            now = time.time()
            if state and state["status"] in {"queued", "resolving"}:
                status = "index_pending"
            elif state and state["status"] in {"no_magnet", "source_error"} and state["next_attempt_at"] > now:
                status = state["status"]
            else:
                status = "index_pending"
        if status == "index_pending":
            self.enqueue(record, priority=int(priority))
        error = str(state["error"] or "") if state else ""
        return {
            **record, "source": "none", "candidates": [], "source_results": source_results,
            "detail_status": status,
            "detail_error": error if status == "source_error" else "",
            "index_status": "miss" if status == "index_pending" else "negative",
        }

    def claim(self) -> Optional[dict[str, Any]]:
        now = time.time()
        with self.lock, self.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute(
                "SELECT * FROM magnet_requests WHERE status='queued' AND next_attempt_at<=? "
                "ORDER BY priority,created_at LIMIT 1",
                (now,),
            ).fetchone()
            if row is None:
                return None
            conn.execute(
                "UPDATE magnet_requests SET status='resolving',attempts=attempts+1,updated_at=? "
                "WHERE code=?",
                (now, row["code"]),
            )
            result = dict(row)
            result["record"] = json.loads(row["record_json"] or "{}")
            result["attempts"] = int(row["attempts"]) + 1
            return result

    def complete(self, code: str, result: dict[str, Any]) -> None:
        code = normalize_code(code)
        candidates = result.get("candidates") or []
        now = time.time()
        status = "ready" if candidates else str(result.get("detail_status") or "no_magnet")
        if status not in {"ready", "no_magnet", "source_error"}:
            status = "source_error"
        error = str(result.get("detail_error") or "")[:1500]
        next_attempt = 0 if status == "ready" else now + (
            self.negative_ttl if status == "no_magnet" else self.error_ttl
        )
        source_results = json.dumps(result.get("source_results") or [], ensure_ascii=False)
        with self.lock, self.connect() as conn:
            state = self._request(conn, code)
            indexed_code = str(state["code"]) if state else code
            core = code_core(indexed_code)
            record = json.loads(state["record_json"] or "{}") if state else dict(result)
            conn.execute("DELETE FROM magnet_index WHERE code=?", (indexed_code,))
            seen = set()
            saved = []
            for position, original in enumerate(candidates):
                candidate = dict(original)
                key = candidate_hash(candidate)
                if not key:
                    continue
                source = str(candidate.get("source") or "sukebei").lower()
                unique = (source, key)
                if unique in seen:
                    continue
                seen.add(unique)
                candidate["source"] = source
                candidate["info_hash"] = key
                if "url" in candidate:
                    candidate["url"] = stash115_config.sanitize_http_url(candidate.get("url"))
                saved.append(candidate)
                conn.execute(
                    "INSERT OR REPLACE INTO magnet_index "
                    "(code,core_code,source,info_hash,name,magnet,size,published_at,"
                    "candidate_json,position,updated_at,last_checked_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                    (
                        indexed_code, core, source, key, str(candidate.get("name") or ""),
                        str(candidate.get("magnet") or ""), str(candidate.get("size") or ""),
                        str(candidate.get("published") or candidate.get("published_at") or ""),
                        json.dumps(candidate, ensure_ascii=False), position, now, now,
                    ),
                )
            if not saved:
                status = status if status != "ready" else "no_magnet"
                if status == "no_magnet":
                    next_attempt = now + self.negative_ttl
            conn.execute(
                "INSERT INTO magnet_requests "
                "(code,core_code,record_json,status,source_results_json,error,created_at,updated_at,"
                "last_checked_at,next_attempt_at) VALUES(?,?,?,?,?,?,?,?,?,?) "
                "ON CONFLICT(code) DO UPDATE SET status=excluded.status,"
                "source_results_json=excluded.source_results_json,error=excluded.error,"
                "updated_at=excluded.updated_at,last_checked_at=excluded.last_checked_at,"
                "next_attempt_at=excluded.next_attempt_at",
                (
                    indexed_code, core, json.dumps(record, ensure_ascii=False), status,
                    source_results, error, now, now, now, next_attempt,
                ),
            )
            pending = conn.execute(
                "SELECT id,code FROM items WHERE status='index_pending'"
            ).fetchall()
            for item in pending:
                if not same_code(item["code"], indexed_code):
                    continue
                item_status = "ready" if saved else "failed"
                if saved:
                    sources = []
                    for candidate in saved:
                        if candidate["source"] not in sources:
                            sources.append(candidate["source"])
                    message = "来源=" + "+".join(sources)
                elif status == "source_error":
                    message = ("source_error " + error).strip()
                else:
                    message = "no_magnet 后台抓取未找到磁链"
                conn.execute(
                    "UPDATE items SET status=?,message=?,candidates_json=?,updated_at=? WHERE id=? "
                    "AND status='index_pending'",
                    (
                        item_status, message[:1000],
                        json.dumps(saved, ensure_ascii=False), now, item["id"],
                    ),
                )

    def fail(self, code: str, error: str) -> None:
        self.complete(code, {
            "code": code, "candidates": [], "source_results": [],
            "detail_status": "source_error", "detail_error": error,
        })

    def retry(self, code: str, priority: int = 0) -> bool:
        normalized = normalize_code(code)
        with self.lock, self.connect() as conn:
            state = self._request(conn, normalized)
            if state is None:
                return False
            next_prio = (
                min(int(priority), int(state["priority"]))
                if state["status"] in {"queued", "resolving"}
                else int(priority)
            )
            conn.execute(
                "UPDATE magnet_requests SET status='queued',priority=?,error='',"
                "next_attempt_at=0,updated_at=? WHERE code=?",
                (next_prio, time.time(), state["code"]),
            )
            return True

    def prefetch(self, records: Iterable[dict[str, Any]], priority: int = 100) -> int:
        count = 0
        for record in records:
            if self.enqueue(record, priority=priority, skip_ready=True):
                count += 1
        return count

    def queued_count(self) -> int:
        with self.lock, self.connect() as conn:
            return conn.execute(
                "SELECT count(*) FROM magnet_requests WHERE status IN ('queued','resolving')"
            ).fetchone()[0]

    def migrate_items(self) -> dict[str, int]:
        migrated_items = 0
        migrated_candidates = 0
        codes = set()
        with self.lock, self.connect() as conn:
            rows = conn.execute(
                "SELECT id,code,title,metadata_json,candidates_json,updated_at FROM items "
                "WHERE candidates_json NOT IN ('','[]')"
            ).fetchall()
            for item in rows:
                try:
                    candidates = json.loads(item["candidates_json"] or "[]")
                    metadata = json.loads(item["metadata_json"] or "{}")
                except (TypeError, ValueError):
                    continue
                code = normalize_code(item["code"] or metadata.get("code"))
                if not code:
                    continue
                core = code_core(code)
                saved = []
                for position, original in enumerate(candidates):
                    candidate = dict(original)
                    key = candidate_hash(candidate)
                    if not key:
                        continue
                    source = str(candidate.get("source") or "sukebei").lower()
                    candidate["source"] = source
                    candidate["info_hash"] = key
                    cursor = conn.execute(
                        "INSERT OR IGNORE INTO magnet_index "
                        "(code,core_code,source,info_hash,name,magnet,size,published_at,"
                        "candidate_json,position,updated_at,last_checked_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                        (
                            code, core, source, key, str(candidate.get("name") or ""),
                            str(candidate.get("magnet") or ""), str(candidate.get("size") or ""),
                            str(candidate.get("published") or candidate.get("published_at") or ""),
                            json.dumps(candidate, ensure_ascii=False), position,
                            item["updated_at"] or time.time(), item["updated_at"] or time.time(),
                        ),
                    )
                    migrated_candidates += max(0, cursor.rowcount)
                    saved.append(candidate)
                if not saved:
                    continue
                migrated_items += 1
                codes.add(code)
                record = dict(metadata)
                record.update({"code": item["code"] or metadata.get("code"), "title": item["title"]})
                conn.execute(
                    "INSERT OR IGNORE INTO magnet_requests "
                    "(code,core_code,record_json,status,created_at,updated_at,last_checked_at) "
                    "VALUES(?,?,?,'ready',?,?,?)",
                    (
                        code, core, json.dumps(record, ensure_ascii=False),
                        item["updated_at"] or time.time(), item["updated_at"] or time.time(),
                        item["updated_at"] or time.time(),
                    ),
                )
        return {
            "items": migrated_items,
            "candidates": migrated_candidates,
            "codes": len(codes),
        }
