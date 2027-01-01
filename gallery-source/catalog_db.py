#!/usr/bin/env python3
"""Shared SQLite WAL catalog & resumable crawler cursor store for stash-gallery-source."""

import json
import os
import sqlite3
import time
from pathlib import Path

STATE_DIR = Path(os.environ.get("GALLERY_STATE_DIR", "./data/stash-gallery"))
DB_PATH = STATE_DIR / "catalog.sqlite3"
LEGACY_CATALOG_FILE = STATE_DIR / "catalog.json"
LEGACY_IMPORTED_FILE = STATE_DIR / "imported.json"


def get_conn():
    conn = sqlite3.connect(str(DB_PATH), timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout=15000;")
    return conn


def init_db():
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    conn = get_conn()
    try:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS galleries (
                source_key TEXT PRIMARY KEY,
                source TEXT NOT NULL,
                remote_id TEXT NOT NULL,
                title TEXT NOT NULL DEFAULT '',
                date TEXT NOT NULL DEFAULT '',
                url TEXT NOT NULL DEFAULT '',
                raw_cover TEXT NOT NULL DEFAULT '',
                referer TEXT NOT NULL DEFAULT '',
                badge TEXT NOT NULL DEFAULT '',
                image_count INTEGER NOT NULL DEFAULT 0,
                stash_gallery_id TEXT,
                downloaded INTEGER NOT NULL DEFAULT 0,
                cbz_path TEXT NOT NULL DEFAULT '',
                cover_file TEXT NOT NULL DEFAULT '',
                cover_ct TEXT NOT NULL DEFAULT '',
                indexed_at TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL DEFAULT ''
            );
            CREATE UNIQUE INDEX IF NOT EXISTS idx_galleries_stash_gid
                ON galleries(stash_gallery_id) WHERE stash_gallery_id IS NOT NULL AND stash_gallery_id != '';
            CREATE INDEX IF NOT EXISTS idx_galleries_source
                ON galleries(source, downloaded);

            CREATE TABLE IF NOT EXISTS crawl_cursors (
                cursor_key TEXT PRIMARY KEY,
                source TEXT NOT NULL,
                category TEXT NOT NULL,
                label TEXT NOT NULL DEFAULT '',
                next_page INTEGER NOT NULL DEFAULT 1,
                total_pages INTEGER NOT NULL DEFAULT 0,
                added_count INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'pending',
                last_error TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL DEFAULT ''
            );
            """
        )
        # One-time migration from legacy catalog.json / imported.json
        cur = conn.execute("SELECT COUNT(*) FROM galleries").fetchone()[0]
        if cur == 0:
            merged = {}
            for fp, is_imp in ((LEGACY_CATALOG_FILE, False), (LEGACY_IMPORTED_FILE, True)):
                if fp.is_file():
                    try:
                        data = json.loads(fp.read_text(encoding="utf-8"))
                        for k, rec in data.items():
                            base = merged.get(k) or {}
                            base.update(rec)
                            if is_imp:
                                base["downloaded"] = True
                            merged[k] = base
                    except Exception:
                        pass
            now = time.strftime("%Y-%m-%d %H:%M:%S")
            for k, rec in merged.items():
                gid = str(rec.get("stash_gallery_id")) if rec.get("stash_gallery_id") else None
                conn.execute(
                    """
                    INSERT OR IGNORE INTO galleries (
                        source_key, source, remote_id, title, date, url, raw_cover, referer,
                        badge, image_count, stash_gallery_id, downloaded, cbz_path,
                        cover_file, cover_ct, indexed_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        k,
                        rec.get("source") or k.split(":", 1)[0],
                        str(rec.get("id") or k.split(":", 1)[-1]),
                        rec.get("title") or "",
                        rec.get("date") or "",
                        rec.get("url") or "",
                        rec.get("raw_cover") or "",
                        rec.get("referer") or "",
                        rec.get("badge") or "",
                        int(rec.get("image_count") or 0),
                        gid,
                        1 if rec.get("downloaded") else 0,
                        rec.get("cbz_path") or "",
                        rec.get("cover_file") or "",
                        rec.get("cover_ct") or "",
                        rec.get("indexed_at") or rec.get("imported_at") or now,
                        now,
                    ),
                )
        conn.commit()
    finally:
        conn.close()


def row_to_dict(row):
    if row is None:
        return None
    d = dict(row)
    d["key"] = d["source_key"]
    d["id"] = d["remote_id"]
    d["downloaded"] = bool(d["downloaded"])
    return d


def get_by_key(source_key):
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM galleries WHERE source_key = ?", (source_key,)).fetchone()
        return row_to_dict(row)
    finally:
        conn.close()


def get_by_gid(gid):
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM galleries WHERE stash_gallery_id = ?", (str(gid),)).fetchone()
        return row_to_dict(row)
    finally:
        conn.close()


def get_many_by_keys(keys):
    if not keys:
        return {}
    key_list = list(keys)
    out = {}
    conn = get_conn()
    try:
        for i in range(0, len(key_list), 500):
            chunk = key_list[i:i + 500]
            placeholders = ",".join("?" for _ in chunk)
            rows = conn.execute(
                "SELECT * FROM galleries WHERE source_key IN (%s)" % placeholders,
                chunk,
            ).fetchall()
            for r in rows:
                out[r["source_key"]] = row_to_dict(r)
        return out
    finally:
        conn.close()


def upsert_gallery(rec):
    now = time.strftime("%Y-%m-%d %H:%M:%S")
    gid = str(rec["stash_gallery_id"]) if rec.get("stash_gallery_id") else None
    conn = get_conn()
    try:
        if gid:
            # Clear any stale row pointing to the same stash_gallery_id
            conn.execute(
                "UPDATE galleries SET stash_gallery_id = NULL WHERE stash_gallery_id = ? AND source_key != ?",
                (gid, rec["key"]),
            )
        conn.execute(
            """
            INSERT INTO galleries (
                source_key, source, remote_id, title, date, url, raw_cover, referer,
                badge, image_count, stash_gallery_id, downloaded, cbz_path,
                cover_file, cover_ct, indexed_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(source_key) DO UPDATE SET
                title=excluded.title,
                date=CASE WHEN excluded.date != '' THEN excluded.date ELSE galleries.date END,
                url=CASE WHEN excluded.url != '' THEN excluded.url ELSE galleries.url END,
                raw_cover=CASE WHEN excluded.raw_cover != '' THEN excluded.raw_cover ELSE galleries.raw_cover END,
                referer=CASE WHEN excluded.referer != '' THEN excluded.referer ELSE galleries.referer END,
                badge=CASE WHEN excluded.badge != '' THEN excluded.badge ELSE galleries.badge END,
                image_count=CASE WHEN excluded.image_count > 0 THEN excluded.image_count ELSE galleries.image_count END,
                stash_gallery_id=COALESCE(excluded.stash_gallery_id, galleries.stash_gallery_id),
                downloaded=excluded.downloaded,
                cbz_path=CASE WHEN excluded.cbz_path != '' THEN excluded.cbz_path ELSE galleries.cbz_path END,
                cover_file=excluded.cover_file,
                cover_ct=excluded.cover_ct,
                updated_at=excluded.updated_at
            """,
            (
                rec["key"],
                rec["source"],
                str(rec["id"]),
                rec.get("title") or "",
                rec.get("date") or "",
                rec.get("url") or "",
                rec.get("raw_cover") or "",
                rec.get("referer") or "",
                rec.get("badge") or "",
                int(rec.get("image_count") or 0),
                gid,
                1 if rec.get("downloaded") else 0,
                rec.get("cbz_path") or "",
                rec.get("cover_file") or "",
                rec.get("cover_ct") or "",
                rec.get("indexed_at") or now,
                now,
            ),
        )
        conn.commit()
    finally:
        conn.close()


def get_stats():
    conn = get_conn()
    try:
        total = conn.execute("SELECT COUNT(*) FROM galleries WHERE stash_gallery_id IS NOT NULL AND stash_gallery_id != ''").fetchone()[0]
        downloaded = conn.execute("SELECT COUNT(*) FROM galleries WHERE downloaded = 1").fetchone()[0]
        by_src = {}
        for r in conn.execute("SELECT source, COUNT(*) AS c FROM galleries WHERE stash_gallery_id IS NOT NULL AND stash_gallery_id != '' GROUP BY source"):
            by_src[r["source"]] = r["c"]
        cursors = [dict(r) for r in conn.execute("SELECT * FROM crawl_cursors ORDER BY source, cursor_key").fetchall()]
        return {
            "indexed_count": total,
            "downloaded_count": downloaded,
            "by_source": by_src,
            "cursors": cursors,
        }
    finally:
        conn.close()


def get_cursor(cursor_key):
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM crawl_cursors WHERE cursor_key = ?", (cursor_key,)).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def upsert_cursor(cursor_key, source, category, label, next_page, total_pages, added_delta, status, last_error=""):
    now = time.strftime("%Y-%m-%d %H:%M:%S")
    conn = get_conn()
    try:
        conn.execute(
            """
            INSERT INTO crawl_cursors (cursor_key, source, category, label, next_page, total_pages, added_count, status, last_error, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(cursor_key) DO UPDATE SET
                label=excluded.label,
                next_page=excluded.next_page,
                total_pages=CASE WHEN excluded.total_pages > 0 THEN excluded.total_pages ELSE crawl_cursors.total_pages END,
                added_count=crawl_cursors.added_count + ?,
                status=excluded.status,
                last_error=excluded.last_error,
                updated_at=excluded.updated_at
            """,
            (cursor_key, source, category, label, next_page, total_pages, max(0, added_delta), status, last_error, now, max(0, added_delta)),
        )
        conn.commit()
    finally:
        conn.close()


def bump_cursor_fresh(cursor_key, added_delta):
    if added_delta <= 0:
        return
    now = time.strftime("%Y-%m-%d %H:%M:%S")
    conn = get_conn()
    try:
        conn.execute(
            "UPDATE crawl_cursors SET added_count = added_count + ?, updated_at = ? WHERE cursor_key = ?",
            (int(added_delta), now, cursor_key),
        )
        conn.commit()
    finally:
        conn.close()
