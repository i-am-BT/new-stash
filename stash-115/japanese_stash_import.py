#!/usr/bin/env python3
"""Import bounded 123av metadata into Stash and confirm Sukebei transfers."""

from __future__ import annotations

import base64
import json
import os
import re
import sqlite3
import sys
import threading
import time
from typing import Any, Callable, Optional

import requests

from japanese_scene_titles import format_scene_title

import cd2_client
from common import stash_client as western_stash_import
import stash115_config


AV123_ENDPOINT = "https://123av.com"
def _default_db() -> str:
    return stash115_config.get_config()["paths"]["external_dbs"]["japanese_db"]

def _default_to_folder() -> str:
    return stash115_config.derive_paths(stash115_config.get_config())["cd2_offline_target"]

DEFAULT_DB = ""
DEFAULT_TO_FOLDER = ""
CATEGORY_TAGS = {"censored": "有码", "uncensored": "无码", "FC2": "FC2", "anime": "动漫"}
SOURCE_TAG = "123av"
SCHEMA = """
CREATE TABLE IF NOT EXISTS scenes (
  provider TEXT NOT NULL,
  id TEXT NOT NULL,
  category TEXT NOT NULL,
  url TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  release_date TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  cover_url TEXT NOT NULL DEFAULT '',
  studio_json TEXT NOT NULL DEFAULT '{}',
  performers_json TEXT NOT NULL DEFAULT '[]',
  series_json TEXT NOT NULL DEFAULT '{}',
  tags_json TEXT NOT NULL DEFAULT '[]',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  scene_id TEXT NOT NULL DEFAULT '',
  import_status TEXT NOT NULL DEFAULT 'pending',
  last_error TEXT NOT NULL DEFAULT '',
  first_seen REAL NOT NULL,
  updated_at REAL NOT NULL,
  PRIMARY KEY(provider,id)
);
CREATE INDEX IF NOT EXISTS idx_japanese_category ON scenes(category);
CREATE INDEX IF NOT EXISTS idx_japanese_code ON scenes(code);
CREATE TABLE IF NOT EXISTS crawl_state (
  category TEXT PRIMARY KEY,
  next_page INTEGER NOT NULL DEFAULT 1,
  complete INTEGER NOT NULL DEFAULT 0,
  max_page INTEGER NOT NULL DEFAULT 0,
  updated_at REAL NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS transfers (
  provider TEXT NOT NULL,
  id TEXT NOT NULL,
  to_folder TEXT NOT NULL,
  outcome TEXT NOT NULL,
  selected_hash TEXT NOT NULL DEFAULT '',
  detail_json TEXT NOT NULL DEFAULT '{}',
  updated_at REAL NOT NULL,
  PRIMARY KEY(provider,id,to_folder)
);
"""


def connect(path: str = "") -> sqlite3.Connection:
    path = path or _default_db()
    if path != ":memory:":
        os.makedirs(os.path.dirname(path), mode=0o700, exist_ok=True)
    db = sqlite3.connect(path, timeout=30)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA journal_mode=WAL")
    db.execute("PRAGMA foreign_keys=ON")
    db.executescript(SCHEMA)
    crawl_columns = {row["name"] for row in db.execute("PRAGMA table_info(crawl_state)")}
    if "max_page" not in crawl_columns:
        db.execute("ALTER TABLE crawl_state ADD COLUMN max_page INTEGER NOT NULL DEFAULT 0")
    db.commit()
    if path != ":memory:":
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass
    return db


def normalize_record(record: dict[str, Any]) -> dict[str, Any]:
    source_id = str(record.get("id") or "").strip()
    url = str(record.get("url") or "").strip()
    category = str(record.get("category") or "").strip()
    if not source_id or not re.fullmatch(r"[A-Za-z0-9._-]+", source_id):
        raise ValueError("invalid 123av source id")
    if not re.match(r"^https?://(?:www\.)?123av\.com/", url, re.I):
        raise ValueError("invalid 123av detail URL")
    if category not in CATEGORY_TAGS:
        raise ValueError("unsupported Japanese category")
    if not str(record.get("code") or record.get("title") or "").strip():
        raise ValueError("123av record needs a code or title")
    return {
        "provider": "123av", "id": source_id, "category": category, "url": url,
        "code": str(record.get("code") or "").strip(),
        "title": str(record.get("title") or "").strip(),
        "release_date": str(record.get("release_date") or "").strip(),
        "details": str(record.get("details") or "").strip(),
        "cover_url": str(record.get("cover_url") or "").strip(),
        "studio": record.get("studio") or {},
        "performers": record.get("performers") or [],
        "series": record.get("series") or {},
        "tags": record.get("tags") or [],
        "metadata": dict(record),
    }


def store_records(db: sqlite3.Connection, records: list[dict[str, Any]]) -> int:
    columns = (
        "provider", "id", "category", "url", "code", "title", "release_date", "details",
        "cover_url", "studio_json", "performers_json", "series_json", "tags_json", "metadata_json",
    )
    now = time.time()
    with db:
        for raw in records:
            item = normalize_record(raw)
            previous = db.execute(
                "SELECT category,url FROM scenes WHERE provider='123av' AND id=?", (item["id"],)
            ).fetchone()
            if previous and (previous["category"] != item["category"] or previous["url"] != item["url"]):
                raise ValueError("conflicting category or URL for 123av id " + item["id"])
            values = {
                **{key: item[key] for key in columns[:9]},
                "studio_json": json.dumps(item["studio"], ensure_ascii=False),
                "performers_json": json.dumps(item["performers"], ensure_ascii=False),
                "series_json": json.dumps(item["series"], ensure_ascii=False),
                "tags_json": json.dumps(item["tags"], ensure_ascii=False),
                "metadata_json": json.dumps(item["metadata"], ensure_ascii=False),
            }
            assignments = ",".join(f"{key}=excluded.{key}" for key in columns if key not in ("provider", "id"))
            db.execute(
                f"INSERT INTO scenes({','.join(columns)},first_seen,updated_at) "
                f"VALUES({','.join('?' for _ in columns)},?,?) ON CONFLICT(provider,id) DO UPDATE SET "
                f"{assignments},updated_at=excluded.updated_at",
                (*[values[key] for key in columns], now, now),
            )
    return len(records)


def download_image(url: str, timeout: int = 30, max_bytes: int = 15 * 1024 * 1024) -> str:
    if not re.match(r"^https?://", url or "", re.I):
        raise ValueError("invalid cover URL")
    session = requests.Session()
    session.trust_env = False
    proxy = stash115_config.get_config()["network"]["proxy_url"]
    if proxy:
        session.proxies = {"http": proxy, "https": proxy}
    try:
        response = session.get(url, timeout=timeout, stream=True, headers={"User-Agent": "stash-japanese-import/1.0"})
        response.raise_for_status()
        chunks = []
        size = 0
        for chunk in response.iter_content(65536):
            size += len(chunk)
            if size > max_bytes:
                raise ValueError("cover is too large")
            chunks.append(chunk)
        content = b"".join(chunks)
    finally:
        session.close()
    if content.startswith(b"\xff\xd8\xff"):
        mime = "image/jpeg"
    elif content.startswith(b"\x89PNG\r\n\x1a\n"):
        mime = "image/png"
    elif content.startswith(b"RIFF") and content[8:12] == b"WEBP":
        mime = "image/webp"
    else:
        raise ValueError("cover response is not a supported image")
    return f"data:{mime};base64,{base64.b64encode(content).decode('ascii')}"


class StashImporter:
    def __init__(
        self,
        client: Any,
        db: sqlite3.Connection,
        cover_loader: Optional[Callable[[str], str]] = download_image,
    ) -> None:
        self.client = client
        self.db = db
        self.cover_loader = cover_loader
        self.entity_cache: dict[tuple[str, str], str] = {}
        self.entity_lock = threading.RLock()

    def find_scene(self, source_id: str) -> str:
        data = self.client.request(
            """query($id: String!) {
              findScenes(scene_filter: {stash_id_endpoint: {
                endpoint: "https://123av.com", stash_id: $id, modifier: EQUALS
              }}, filter: {per_page: 5}) { scenes { id } }
            }""",
            {"id": source_id},
        )
        scenes = data["findScenes"]["scenes"]
        if len(scenes) > 1:
            raise RuntimeError("duplicate Stash scenes for 123av id " + source_id)
        return str(scenes[0]["id"]) if scenes else ""

    def ensure_entity(self, kind: str, raw: Any, studio_id: str = "") -> str:
        value = {"name": raw} if isinstance(raw, str) else dict(raw or {})
        name = str(value.get("name") or "").strip()
        if not name:
            return ""
        normalized = western_stash_import.normalize(name)
        source_url = str(value.get("url") or "").strip()
        cache_name = normalized + ":" + studio_id if kind == "group" else normalized
        if kind == "performer" and source_url:
            cache_name += ":" + source_url
        key = (kind, cache_name)
        with self.entity_lock:
            if key in self.entity_cache:
                return self.entity_cache[key]
            if kind == "performer" and source_url:
                # Romanised names vary between 123av pages.  The actress URL is
                # the stable source identity and must be checked before name,
                # otherwise every alias can create another performer with the
                # same source URL and the later Japanese rename collides.
                data = self.client.request(
                    """query($url: String!) {
                      findPerformers(filter: {per_page: 100}, performer_filter: {
                        url: {value: $url, modifier: EQUALS}
                      }) { performers { id name urls } }
                    }""",
                    {"url": source_url},
                )
                url_matches = [
                    row for row in data["findPerformers"]["performers"]
                    if source_url in (row.get("urls") or [])
                ]
                if url_matches:
                    # Older duplicate rows may still be awaiting the one-off
                    # verified-source merge.  Reuse the oldest matching row so
                    # an alias never creates yet another duplicate meanwhile.
                    entity_id = str(min(url_matches, key=lambda row: int(row["id"]))["id"])
                    self.entity_cache[key] = entity_id
                    return entity_id
            if kind == "group" and value.get("url"):
                # 123av series URLs are stable, while translated/quoted series
                # names can collide with unrelated local aliases.  Reuse the
                # exact source URL first; if a one-off historical duplicate
                # exists, choose the oldest row instead of failing the import.
                source_url = str(value["url"]).strip()
                data = self.client.request(
                    """query($url: String!) {
                      findGroups(filter: {per_page: 100}, group_filter: {
                        url: {value: $url, modifier: EQUALS}
                      }) { groups { id name urls } }
                    }""",
                    {"url": source_url},
                )
                url_matches = [
                    row for row in data["findGroups"]["groups"]
                    if source_url in (row.get("urls") or [])
                ]
                if url_matches:
                    entity_id = str(min(url_matches, key=lambda row: int(row["id"]))["id"])
                    self.entity_cache[key] = entity_id
                    return entity_id
            find_query, rows_key, create_mutation = {
                "studio": ("findStudios", "studios", "studioCreate"),
                "performer": ("findPerformers", "performers", "performerCreate"),
                "tag": ("findTags", "tags", "tagCreate"),
                "group": ("findGroups", "groups", "groupCreate"),
            }[kind]
            filter_key = {
                "studio": "studio_filter",
                "performer": "performer_filter",
                "tag": "tag_filter",
                "group": "group_filter",
            }[kind]
            extra = "studio { id }" if kind == "group" else ("aliases" if kind == "tag" else "")
            data = self.client.request(
                f"query($q: String!) {{ {find_query}(filter: {{q: $q, per_page: 100}}) "
                f"{{ {rows_key} {{ id name {extra} }} }} }}",
                {"q": name},
            )
            exact = [
                row for row in data[find_query][rows_key]
                if western_stash_import.normalize(row.get("name")) == normalized
            ]
            if not exact and kind == "tag":
                # Stash rejects creating a name that is already another tag's
                # alias.  Its q search includes aliases, so reuse an exact
                # alias match instead of failing or guessing a similar tag.
                exact = [
                    row for row in data[find_query][rows_key]
                    if any(
                        western_stash_import.normalize(alias) == normalized
                        for alias in (row.get("aliases") or [])
                    )
                ]
            if not exact:
                # A q search can omit exact matches for punctuation-only or
                # single-character names.  Ask Stash for an exact name before
                # attempting a create, which would otherwise collide with the
                # entity that the broad search failed to return.
                data = self.client.request(
                    f"query($q: String!) {{ {find_query}(filter: {{per_page: 100}}, "
                    f"{filter_key}: {{name: {{value: $q, modifier: EQUALS}}}}) "
                    f"{{ {rows_key} {{ id name {extra} }} }} }}",
                    {"q": name},
                )
                exact = [
                    row for row in data[find_query][rows_key]
                    if western_stash_import.normalize(row.get("name")) == normalized
                ]
            if kind == "group" and studio_id and len(exact) > 1:
                exact = [row for row in exact if (row.get("studio") or {}).get("id") == studio_id]
            if kind == "tag" and len(exact) > 1:
                # Normalization ignores decorative punctuation.  Prefer the
                # single literal source-name match when the alternatives differ
                # only by decoration, not by letters or case.
                undecorated = lambda value: "".join(char for char in value if char.isalnum())
                literal = [row for row in exact if str(row.get("name") or "").strip() == name]
                if len(literal) == 1 and all(
                    undecorated(str(row.get("name") or "")) == undecorated(name) for row in exact
                ):
                    exact = literal
            source_identity_is_new = (
                kind == "performer" and bool(value.get("url")) and len(exact) > 1
            )
            if len(exact) > 1 and not source_identity_is_new:
                raise RuntimeError(f"ambiguous local {kind}: {name}")
            create_name = name
            if source_identity_is_new:
                exact = []
                source_slug = source_url.rstrip("/").rsplit("/", 1)[-1]
                create_name = f"{name} (123AV {source_slug})"
            if exact:
                entity_id = str(exact[0]["id"])
            else:
                create_input: dict[str, Any] = {"name": create_name}
                if value.get("url") and kind != "tag":
                    create_input["urls"] = [value["url"]]
                if kind == "group":
                    create_input["studio_id"] = studio_id or None
                data = self.client.request(
                    f"mutation($input: {kind.title()}CreateInput!) "
                    f"{{ {create_mutation}(input: $input) {{ id }} }}",
                    {"input": create_input},
                )
                entity_id = str(data[create_mutation]["id"])
            self.entity_cache[key] = entity_id
            return entity_id

    def import_record(self, raw: dict[str, Any]) -> str:
        record = normalize_record(raw)
        existing = self.find_scene(record["id"])
        if existing:
            self.mark_import(record["id"], "existing", scene_id=existing)
            return existing
        category_tag = self.ensure_entity("tag", CATEGORY_TAGS[record["category"]])
        source_tag = self.ensure_entity("tag", SOURCE_TAG)
        studio_id = self.ensure_entity("studio", record["studio"])
        performer_ids = [self.ensure_entity("performer", row) for row in record["performers"]]
        tag_ids = [category_tag, source_tag] + [self.ensure_entity("tag", row) for row in record["tags"]]
        group_id = self.ensure_entity("group", record["series"], studio_id)
        scene_input: dict[str, Any] = {
            "title": format_scene_title(record["title"] or record["code"], record["code"]),
            "code": record["code"], "date": record["release_date"] or None,
            "details": record["details"], "urls": [record["url"]],
            "studio_id": studio_id or None,
            "performer_ids": [value for value in performer_ids if value],
            "tag_ids": list(dict.fromkeys(value for value in tag_ids if value)),
            "groups": [{"group_id": group_id}] if group_id else [],
            "stash_ids": [{"endpoint": AV123_ENDPOINT, "stash_id": record["id"]}],
        }
        if self.cover_loader and record["cover_url"]:
            try:
                scene_input["cover_image"] = self.cover_loader(record["cover_url"])
            except Exception:
                # A missing cover must not discard otherwise valid metadata.
                pass
        data = self.client.request(
            "mutation($input: SceneCreateInput!) { sceneCreate(input: $input) { id } }",
            {"input": scene_input},
        )
        scene_id = str(data["sceneCreate"]["id"])
        self.mark_import(record["id"], "ready", scene_id=scene_id)
        return scene_id

    def mark_import(self, source_id: str, status: str, scene_id: str = "", error: str = "") -> None:
        with self.db:
            self.db.execute(
                "UPDATE scenes SET import_status=?,scene_id=?,last_error=?,updated_at=? WHERE provider='123av' AND id=?",
                (status, scene_id, error[:1000], time.time(), source_id),
            )


def import_batch(
    records: list[dict[str, Any]],
    client: Any = None,
    db: Optional[sqlite3.Connection] = None,
    apply: bool = False,
    cover_loader: Optional[Callable[[str], str]] = download_image,
) -> dict[str, Any]:
    """Normalize a bounded batch; only apply=True writes SQLite or Stash."""
    normalized = [dict(normalize_record(record), metadata=record) for record in records]
    source_records = [dict(record["metadata"]) for record in normalized]
    if not apply:
        return {"apply": False, "would_import": len(source_records), "errors": []}
    if client is None or db is None:
        raise ValueError("apply requires a Stash client and SQLite connection")
    store_records(db, source_records)
    stash = StashImporter(client, db, cover_loader=cover_loader)
    counts = {"created": 0, "existing": 0, "failed": 0}
    errors = []
    for record in source_records:
        source_id = str(record["id"])
        try:
            before = db.execute(
                "SELECT import_status FROM scenes WHERE provider='123av' AND id=?", (source_id,)
            ).fetchone()
            stash.import_record(record)
            after = db.execute(
                "SELECT import_status FROM scenes WHERE provider='123av' AND id=?", (source_id,)
            ).fetchone()
            status = after["import_status"] if after else "ready"
            if status == "existing" or (before and before["import_status"] in {"ready", "existing"}):
                counts["existing"] += 1
            else:
                counts["created"] += 1
        except Exception as exc:
            counts["failed"] += 1
            message = (type(exc).__name__ + ": " + str(exc))[:1000]
            stash.mark_import(source_id, "failed", error=message)
            errors.append({"id": source_id, "error": message})
    return {"apply": True, **counts, "errors": errors}


def crawl_page(db: sqlite3.Connection, category: str) -> int:
    if category not in CATEGORY_TAGS:
        raise ValueError("unsupported Japanese category")
    row = db.execute("SELECT next_page FROM crawl_state WHERE category=?", (category,)).fetchone()
    return int(row["next_page"]) if row else 1


def save_crawl_page(
    db: sqlite3.Connection, category: str, next_page: int, complete: bool = False,
    error: str = "", max_page: int = 0,
) -> None:
    if category not in CATEGORY_TAGS or next_page < 1 or max_page < 0:
        raise ValueError("invalid crawl state")
    with db:
        db.execute(
            """INSERT INTO crawl_state(category,next_page,complete,max_page,updated_at,last_error)
            VALUES(?,?,?,?,?,?)
            ON CONFLICT(category) DO UPDATE SET next_page=excluded.next_page,complete=excluded.complete,
              max_page=CASE WHEN excluded.max_page>0 THEN excluded.max_page ELSE crawl_state.max_page END,
              updated_at=excluded.updated_at,last_error=excluded.last_error""",
            (category, next_page, int(complete), max_page, time.time(), error[:1000]),
        )


def page_checkpoint(page: int, source_complete: bool) -> tuple[int, bool]:
    """Advance the backfill cursor even when individual records need review."""
    return (page if source_complete else page + 1, bool(source_complete))


def transfer_record(
    record: dict[str, Any],
    to_folder: str = "",
    apply: bool = False,
    db_path: str = "",
    actor: Any = None,
    no_retry: bool = False,
) -> dict[str, Any]:
    """Transfer saved Japanese candidates after explicit confirmation."""
    if record.get("provider") != "123av" or not record.get("id"):
        raise ValueError("123av provider and source id are required")
    if not record.get("candidates"):
        raise ValueError("saved preview candidates are required")
    if not apply:
        return {"outcome": "dry_run", "attempts": [], "selected": None, "reason": "未提交 115"}
    to_folder = to_folder or _default_to_folder()
    if not to_folder:
        raise RuntimeError("未配置 CD2 云端离线目标目录")
    db_path = db_path or _default_db()
    cd2 = actor.cd2_transfer if actor is not None else cd2_client
    transfer_fn = actor.transfer_video_candidates if actor is not None else cd2_client.transfer_video_candidates
    token = cd2.get_bearer_token() if hasattr(cd2, "get_bearer_token") else cd2.get_admin_token()
    cloud_name, cloud_account_id = cd2.resolve_cloud_account(to_folder, token=token)

    has_db = bool(db_path and (db_path == ":memory:" or os.path.exists(os.path.dirname(os.path.abspath(db_path)))))
    db = connect(db_path) if has_db and (db_path == ":memory:" or os.access(os.path.dirname(os.path.abspath(db_path)), os.W_OK)) else None
    try:
        if db is not None:
            previous = db.execute(
                "SELECT outcome FROM transfers WHERE provider='123av' AND id=? AND to_folder=?",
                (record["id"], to_folder),
            ).fetchone()
            if previous and previous[0] == "success":
                return {
                    "outcome": "success", "attempts": [], "selected": None,
                    "reason": "本地转存记录已为 success，拒绝重复提交", "deduplicated": True,
                }
        outcome = transfer_fn(
            record, to_folder, token, cloud_name, cloud_account_id,
            no_retry=no_retry,
        )
        selected_hash = cd2.extract_info_hash((outcome.get("selected") or {}).get("magnet"))
        if db is not None:
            with db:
                db.execute(
                """INSERT INTO transfers(provider,id,to_folder,outcome,selected_hash,detail_json,updated_at)
                VALUES('123av',?,?,?,?,?,?)
                ON CONFLICT(provider,id,to_folder) DO UPDATE SET outcome=excluded.outcome,
                  selected_hash=excluded.selected_hash,detail_json=excluded.detail_json,updated_at=excluded.updated_at""",
                (
                    record["id"], to_folder, outcome["outcome"], selected_hash,
                    json.dumps(outcome, ensure_ascii=False), time.time(),
                ),
            )
        return outcome
    finally:
        if db is not None:
            db.close()


def status(db: sqlite3.Connection) -> dict[str, Any]:
    categories = {
        row["category"]: row["count"]
        for row in db.execute("SELECT category,count(*) count FROM scenes GROUP BY category")
    }
    imports = {
        row["import_status"]: row["count"]
        for row in db.execute("SELECT import_status,count(*) count FROM scenes GROUP BY import_status")
    }
    checkpoints = {
        row["category"]: {
            "next_page": row["next_page"], "complete": bool(row["complete"]),
            "max_page": row["max_page"],
            "last_error": row["last_error"], "updated_at": row["updated_at"],
        }
        for row in db.execute("SELECT * FROM crawl_state")
    }
    return {"categories": categories, "imports": imports, "checkpoints": checkpoints}


def main() -> int:
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--category", action="append", choices=list(("censored", "uncensored", "FC2")))
    parser.add_argument("--page", type=int, default=0, help="start page; default resumes SQLite checkpoint")
    parser.add_argument("--pages", type=int, default=1, help="bounded pages per category, 1-20")
    parser.add_argument("--limit", type=int, default=1, help="details per page, 1-100")
    parser.add_argument("--apply", action="store_true", help="write SQLite and Stash; default is dry-run")
    parser.add_argument(
        "--no-checkpoint", action="store_true",
        help="import without changing historical crawl checkpoints (recent refresh)",
    )
    parser.add_argument("--no-cover", action="store_true")
    parser.add_argument("--status", action="store_true")
    parser.add_argument("--db", default=_default_db())
    parser.add_argument("--stash-endpoint", default="")
    parser.add_argument("--api-key-file", default="")
    parser.add_argument("--proxy", default=None)
    parser.add_argument("--interval", type=float, default=3.0)
    args = parser.parse_args()
    if not 1 <= args.pages <= 20 or not 1 <= args.limit <= 100 or args.page < 0:
        parser.error("--pages must be 1-20, --limit 1-100, and --page non-negative")
    db = connect(args.db if args.apply or args.status else ":memory:")
    if args.status:
        print(json.dumps(status(db), ensure_ascii=False, indent=2))
        db.close()
        return 0
    from jav123av_metadata import Av123Client

    source = Av123Client(proxy=args.proxy, interval=args.interval)
    stash_client = western_stash_import.StashClient(args.stash_endpoint or None, args.api_key_file or None) if args.apply else None
    categories = args.category or ["censored", "uncensored", "FC2"]
    report: dict[str, Any] = {"apply": args.apply, "categories": {}, "failed": 0}
    try:
        for category in categories:
            start = args.page or (crawl_page(db, category) if args.apply else 1)
            category_results = []
            for page in range(start, start + args.pages):
                try:
                    scraped = source.scrape(category, page=page, limit=args.limit)
                    outcome = import_batch(
                        scraped["records"], client=stash_client, db=db, apply=args.apply,
                        cover_loader=None if args.no_cover else download_image,
                    )
                    errors = outcome.get("errors") or []
                    failed = len(errors)
                    report["failed"] += failed
                    next_page, crawl_complete = page_checkpoint(page, bool(scraped["complete"]))
                    if args.apply and not args.no_checkpoint:
                        save_crawl_page(
                            db, category, next_page, complete=crawl_complete,
                            error="; ".join(item["error"] for item in errors),
                            max_page=scraped["max_page"],
                        )
                    category_results.append({
                        "page": page, "next_page": next_page, "source_count": len(scraped["records"]),
                        "codes": [row.get("code") for row in scraped["records"]],
                        "classified": {row["category"] for row in scraped["records"]},
                        "result": outcome,
                    })
                    if scraped["complete"] or failed:
                        break
                except Exception as exc:
                    message = (type(exc).__name__ + ": " + str(exc))[:1000]
                    report["failed"] += 1
                    if args.apply:
                        save_crawl_page(db, category, page, error=message)
                    category_results.append({"page": page, "error": message})
                    break
            for item in category_results:
                if "classified" in item:
                    item["classified"] = sorted(item["classified"])
            report["categories"][category] = category_results
    finally:
        source.close()
        db.close()
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 1 if report["failed"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
