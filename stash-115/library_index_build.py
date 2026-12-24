#!/usr/bin/env python3
"""Build strict StashDB/Japanese identities from a live STRM path listing."""

from __future__ import annotations

import argparse
import collections
import datetime as dt
import json
import os
import re
import sqlite3
import sys
from typing import Any, Iterable

try:
    import strm_stashdb_coverage as coverage  # optional external tool
except ImportError:
    coverage = None  # type: ignore
import stash115_config
from uncensored_identity import MAKER_ALIASES, compact, path_maker, uncensored_key


SCHEMA = """
CREATE TABLE japanese_codes (
  code_key TEXT NOT NULL, category TEXT NOT NULL, path TEXT NOT NULL,
  PRIMARY KEY(code_key,path)
);
CREATE INDEX japanese_codes_key ON japanese_codes(code_key);
CREATE TABLE western_ids (
  stashdb_id TEXT NOT NULL, status TEXT NOT NULL, path TEXT NOT NULL,
  PRIMARY KEY(stashdb_id,path)
);
CREATE INDEX western_ids_key ON western_ids(stashdb_id);
CREATE TABLE metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
"""


def code_key(value: str, path: str = "") -> str:
    name = re.sub(r"\.(?:strm|mp4|mkv|avi)$", "", (value or "").strip(), flags=re.I)
    fc2 = re.search(r"FC2(?:[-_ ]*PPV)?[-_ ]*(\d{5,8})(?!\d)", name, re.I)
    if fc2:
        return "FC2:" + fc2.group(1)
    maker = path_maker(path)
    unc = uncensored_key(name, maker)
    if unc:
        return unc
    name = re.sub(r"[-_ ]cd\d+$", "", name, flags=re.I)
    match = re.match(r"^\s*([A-Z0-9]{2,12})[-_ ]([0-9]{2,6})(?!\d)", name.upper())
    if match and re.search(r"[A-Z]", match.group(1)):
        return "JAV:" + compact(match.group(1)) + match.group(2)
    return ""


def path_code_key(path: str) -> str:
    parts = path.rstrip("/").split("/")
    candidates = [parts[-1], parts[-2] if len(parts) > 1 else ""]
    for candidate in candidates:
        key = code_key(candidate, path)
        if key:
            return key
    return ""


def readonly(path: str) -> sqlite3.Connection:
    db = sqlite3.connect("file:" + os.path.abspath(path) + "?mode=ro", uri=True)
    db.row_factory = sqlite3.Row
    return db


def western_matches(paths: Iterable[str], stash_db: str, javdb_db: str) -> tuple[list[tuple[str, str, str]], dict[str, int]]:
    if coverage is None or not os.path.isfile(stash_db) or not os.path.isfile(javdb_db):
        return [], {"skipped_missing_coverage_or_db": 1}
    entries = []
    for path in paths:
        identity, parse_source = coverage.path_identity(path)
        if identity:
            entries.append({"path": path, "brand": identity[0], "release_date": identity[1],
                            "multipart": bool(coverage.PART_RE.search(path.rsplit("/", 1)[-1])),
                            "parse_source": parse_source})
    with readonly(stash_db) as stash, readonly(javdb_db) as javdb:
        stash_rows = stash.execute("SELECT id,title,display_code,studio_name,release_date FROM scenes WHERE deleted=0").fetchall()
        javdb_rows = javdb.execute("SELECT code,title FROM videos WHERE code!='' AND title!=''").fetchall()
    report = coverage.compare(entries, stash_rows, javdb_rows)
    output = []
    counts = collections.Counter()
    for row in report["details"]:
        status = row["status"]
        candidates = row.get("candidates") or []
        reference = {coverage.compact(title) for title in row.get("reference_titles") or []}
        selected = []
        if status == "title_verified":
            selected = [c for c in candidates if coverage.compact(c["title"]) in reference]
        elif status == "title_alias_verified":
            aliases = set().union(*(coverage.title_variants(title, row["brand"]) for title in row.get("reference_titles") or []))
            selected = [c for c in candidates if coverage.title_variants(c["title"], row["brand"]) & aliases]
        elif status == "date_title_verified":
            selected = [c for c in candidates if coverage.compact(c["title"]) in reference]
        elif status == "identity_only_no_reference_title" and len(candidates) == 1:
            selected = candidates
        if not selected:
            counts["review_" + status] += 1
            continue
        for candidate in selected:
            for path in row["paths"]:
                output.append((candidate["id"], status, path))
            counts["accepted_" + status] += 1
    return output, dict(counts)


def build(
    paths: Iterable[str],
    output: str,
    stash_db: str,
    javdb_db: str,
    library_prefix: str = "",
) -> dict[str, Any]:
    japanese = []
    western_paths = []
    path_count = 0
    clean_prefix = (library_prefix or "").replace("\\", "/").strip().strip("/")
    seg_prefix = f"/{clean_prefix}/" if clean_prefix else "/"
    japanese_categories = ("亚洲", "FC2", "有码")
    for raw in paths:
        path = raw.strip()
        if not path or not path.lower().endswith(".strm"):
            continue
        path_count += 1
        norm_path = "/" + path.replace("\\", "/").lstrip("/")
        if f"{seg_prefix}欧美/" in norm_path:
            western_paths.append(path)
        elif any(f"{seg_prefix}{category}/" in norm_path for category in japanese_categories):
            category = next(category for category in japanese_categories if f"{seg_prefix}{category}/" in norm_path)
            key = path_code_key(path)
            if key:
                japanese.append((key, category, path))
    western, western_counts = western_matches(western_paths, stash_db, javdb_db)
    temporary = output + ".tmp"
    if os.path.exists(temporary):
        os.unlink(temporary)
    db = sqlite3.connect(temporary)
    try:
        db.executescript(SCHEMA)
        db.executemany("INSERT OR IGNORE INTO japanese_codes VALUES(?,?,?)", japanese)
        db.executemany("INSERT OR IGNORE INTO western_ids VALUES(?,?,?)", western)
        db.executemany("INSERT OR REPLACE INTO metadata VALUES(?,?)", [
            ("generated_at", dt.datetime.now(dt.timezone.utc).isoformat()),
            ("source_strm_files", str(path_count)),
        ])
        db.commit()
    finally:
        db.close()
    os.chmod(temporary, 0o600)
    os.replace(temporary, output)
    return {
        "source_strm_files": path_count,
        "japanese_paths": len(japanese), "japanese_unique_codes": len({row[0] for row in japanese}),
        "western_verified_paths": len(western), "western_unique_stashdb_ids": len({row[0] for row in western}),
        "western_review": western_counts,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("paths", help="UTF-8 text file containing one absolute STRM path per line")
    parser.add_argument("--output", default=stash115_config.get_config()["paths"]["external_dbs"]["library_index_db"])
    parser.add_argument("--stash-db", default=stash115_config.get_config()["paths"]["external_dbs"]["stashbox_db"])
    parser.add_argument("--javdb-db", default=stash115_config.get_config()["paths"]["external_dbs"]["javdb_western_db"])
    parser.add_argument(
        "--library-prefix",
        default=os.environ.get("STRM_LIBRARY_PREFIX", ""),
        help="Optional top-level directory prefix before category segments (/欧美/, /亚洲/, /FC2/, /有码/); defaults to STRM_LIBRARY_PREFIX or empty",
    )
    args = parser.parse_args()
    os.makedirs(os.path.dirname(args.output), mode=0o700, exist_ok=True)
    with open(args.paths, encoding="utf-8") as handle:
        report = build(handle, args.output, args.stash_db, args.javdb_db, library_prefix=args.library_prefix)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
