#!/usr/bin/env python3
"""Stash-authenticated, persistent magnet/M3U8 queue & unified settings service.

Preview jobs only resolve magnets or HLS streams. Actual CD2 submission requires
a second authenticated POST with {"confirm": true} after preview finishes.
"""

from __future__ import annotations

import concurrent.futures
import hashlib
import io
import itertools
import datetime
import json
import os
import queue
import re
import shlex
import socket
import sqlite3
import subprocess
import threading
import time
import unicodedata
import uuid
import zipfile
from typing import Any
from urllib.parse import quote, urlsplit

import requests
from flask import Flask, Response, jsonify, request, send_file

import av123_playback as av123_playback_mod
import cd2_client
from common import stash_client as stash_client_mod
from common import western_resolver
import japanese_stash_import as japanese_mod
import jhs_bridge as jhs_bridge_mod
import m3u8_stream as m3u8_stream_mod
import magnet_index as magnet_index_mod
import missav_playback as missav_playback_mod
import stash115_config
import subtitle_runner
import stash_library_marker
import sukebei_magnet_resolver as sukebei_mod
import u9a9_magnet_resolver as u9a9_mod
import western_playback as western_playback_mod


SCHEMA = """
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT '115',
  operation TEXT NOT NULL DEFAULT 'preview',
  filter_json TEXT NOT NULL DEFAULT '{}',
  phase TEXT NOT NULL DEFAULT 'queued',
  collected INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  processed INTEGER NOT NULL DEFAULT 0,
  error TEXT NOT NULL DEFAULT '',
  created_at REAL NOT NULL,
  updated_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  scene_id TEXT NOT NULL,
  stash_id TEXT NOT NULL DEFAULT '',
  canonical_id TEXT NOT NULL DEFAULT '',
  duplicate_of_scene_id TEXT NOT NULL DEFAULT '',
  vid TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  message TEXT NOT NULL DEFAULT '',
  candidates_json TEXT NOT NULL DEFAULT '[]',
  selected_hash TEXT NOT NULL DEFAULT '',
  stream_url TEXT NOT NULL DEFAULT '',
  stream_page TEXT NOT NULL DEFAULT '',
  output_path TEXT NOT NULL DEFAULT '',
  progress_json TEXT NOT NULL DEFAULT '{}',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  log TEXT NOT NULL DEFAULT '',
  updated_at REAL NOT NULL,
  UNIQUE(job_id, scene_id)
);
CREATE TABLE IF NOT EXISTS av123_playback (
  scene_id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  episodes_json TEXT NOT NULL,
  updated_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS western_playback (
  scene_id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  sources_json TEXT NOT NULL DEFAULT '[]',
  errors_json TEXT NOT NULL DEFAULT '[]',
  updated_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS postprocess_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL UNIQUE REFERENCES items(id) ON DELETE CASCADE,
  scene_id TEXT NOT NULL DEFAULT '',
  processing_kind TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  selected_name TEXT NOT NULL DEFAULT '',
  folder_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'waiting',
  phase TEXT NOT NULL DEFAULT 'queued',
  error TEXT NOT NULL DEFAULT '',
  log TEXT NOT NULL DEFAULT '',
  created_at REAL NOT NULL,
  updated_at REAL NOT NULL,
  last_notice_at REAL NOT NULL DEFAULT 0,
  eligible_at REAL NOT NULL DEFAULT 0,
  started_at REAL NOT NULL DEFAULT 0,
  finished_at REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS postprocess_jobs_status_idx
  ON postprocess_jobs(status, created_at);
CREATE TABLE IF NOT EXISTS settings_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  changed_keys_json TEXT NOT NULL,
  remote_addr TEXT NOT NULL DEFAULT '',
  created_at REAL NOT NULL
);
"""

JHS_LOCAL_STATUS_PRIORITY = ("filter", "hasWatch", "hasDown", "favorite", "hasFail")
TRANSFER_SKIP_MARKED_KINDS = frozenset({"filter", "selection", "performer", "studio", "tag", "group"})

PLAYBACK_CACHE_SECONDS = max(60, int(os.environ.get("AV123_PLAYBACK_CACHE_SECONDS", "86400")))
MISSAV_CACHE_SECONDS = max(300, int(os.environ.get("MISSAV_PLAYBACK_CACHE_SECONDS", "21600")))
WESTERN_PLAYBACK_CACHE_SECONDS = max(300, int(os.environ.get("WESTERN_PLAYBACK_CACHE_SECONDS", "604800")))
WESTERN_MISS_CACHE_SECONDS = max(300, int(os.environ.get("WESTERN_PLAYBACK_MISS_CACHE_SECONDS", "21600")))
WESTERN_ERROR_CACHE_SECONDS = max(60, int(os.environ.get("WESTERN_PLAYBACK_ERROR_CACHE_SECONDS", "120")))
WESTERN_PLAYBACK_TIMEOUT = max(5, int(os.environ.get("WESTERN_PLAYBACK_TIMEOUT", "12")))
POSTPROCESS_NOTICE_SECONDS = max(30, int(os.environ.get("STASH_115_POSTPROCESS_NOTICE_SECONDS", "300")))

app = Flask(__name__)
db_lock = threading.RLock()
PREVIEW_YIELD_SLICE = 20
ITEM_INSERT_CHUNK_SIZE = 200
scene_work_queue: queue.PriorityQueue[tuple[int, int, str]] = queue.PriorityQueue()
batch_work_queue: queue.PriorityQueue[tuple[int, int, str]] = queue.PriorityQueue()
m3u8_queue: queue.PriorityQueue[tuple[int, int, str]] = queue.PriorityQueue()
enqueue_seq = itertools.count(1)
queue_state_lock = threading.Lock()
queued_job_ids: set[str] = set()
in_flight_job_ids: set[str] = set()
pending_requeue_job_ids: set[str] = set()
apply_lock = threading.Lock()
apply_wait_lock = threading.Lock()
scene_apply_waiting = 0
batch_apply_resume_event = threading.Event()
batch_apply_resume_event.set()
auth_cache: dict[str, float] = {}
auth_lock = threading.Lock()
playback_lock = threading.RLock()
missav_lock = threading.RLock()
missav_playback_cache: dict[str, tuple[float, str, object]] = {}
western_lock = threading.RLock()
jhs_tag_lock = threading.RLock()
shortcut_tag_lock = threading.RLock()
shortcut_tag_cache: tuple[float, tuple[str, str], dict[str, str]] | None = None
SHORTCUT_TAG_NAMES: tuple[str, ...] = ("有码", "无码", "FC2", "收藏")
magnet_index_store: magnet_index_mod.MagnetIndex | None = None
magnet_wakeup = threading.Event()


def current_db_path() -> str:
    return stash115_config.queue_db_path()


def is_db_readonly_mode() -> bool:
    return os.environ.get("STASH_115_DB_READONLY", "").strip().lower() in {"1", "true", "yes"}


def db_connect(readonly: bool = False) -> sqlite3.Connection:
    path = current_db_path()
    if readonly or is_db_readonly_mode():
        uri = "file:" + os.path.abspath(path) + "?mode=ro"
        conn = sqlite3.connect(uri, uri=True, timeout=30)
        conn.row_factory = sqlite3.Row
        return conn
    os.makedirs(os.path.dirname(os.path.abspath(path)), mode=0o700, exist_ok=True)
    conn = sqlite3.connect(path, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def db_init() -> None:
    if is_db_readonly_mode():
        return
    path = current_db_path()
    with db_lock, db_connect() as conn:
        conn.executescript(SCHEMA)
        columns = {row["name"] for row in conn.execute("PRAGMA table_info(items)")}
        for col, ddl in (
            ("stash_id", "TEXT NOT NULL DEFAULT ''"),
            ("metadata_json", "TEXT NOT NULL DEFAULT '{}'"),
            ("selected_hash", "TEXT NOT NULL DEFAULT ''"),
            ("canonical_id", "TEXT NOT NULL DEFAULT ''"),
            ("duplicate_of_scene_id", "TEXT NOT NULL DEFAULT ''"),
            ("stream_url", "TEXT NOT NULL DEFAULT ''"),
            ("stream_page", "TEXT NOT NULL DEFAULT ''"),
            ("output_path", "TEXT NOT NULL DEFAULT ''"),
            ("progress_json", "TEXT NOT NULL DEFAULT '{}'"),
        ):
            if col not in columns:
                conn.execute(f"ALTER TABLE items ADD COLUMN {col} {ddl}")
        job_columns = {row["name"] for row in conn.execute("PRAGMA table_info(jobs)")}
        if "filter_json" not in job_columns:
            conn.execute("ALTER TABLE jobs ADD COLUMN filter_json TEXT NOT NULL DEFAULT '{}'")
        if "mode" not in job_columns:
            conn.execute("ALTER TABLE jobs ADD COLUMN mode TEXT NOT NULL DEFAULT '115'")
        pp_columns = {row["name"] for row in conn.execute("PRAGMA table_info(postprocess_jobs)")}
        if "eligible_at" not in pp_columns:
            conn.execute("ALTER TABLE postprocess_jobs ADD COLUMN eligible_at REAL NOT NULL DEFAULT 0")
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def stash_query(query: str, variables: dict[str, Any] | None = None, cookie: str = "", api_key: str = "") -> dict[str, Any]:
    cfg = stash115_config.get_config()
    endpoint = cfg["stash"]["graphql_url"]
    headers = {"Content-Type": "application/json"}
    if cookie:
        headers["Cookie"] = cookie
    else:
        effective_key = (api_key or cfg["stash"].get("api_key") or "").strip()
        if effective_key:
            headers["ApiKey"] = effective_key
    session = requests.Session()
    session.trust_env = False
    try:
        response = session.post(
            endpoint,
            json={"query": query, "variables": variables or {}},
            headers=headers,
            timeout=60,
        )
    finally:
        session.close()
    if response.status_code != 200:
        raise RuntimeError("Stash HTTP " + str(response.status_code))
    payload = response.json()
    if payload.get("errors"):
        raise RuntimeError("; ".join(str(x.get("message", x)) for x in payload["errors"])[:1000])
    return payload["data"]


def current_jhs_labels(cfg: dict[str, Any] | None = None) -> dict[str, str]:
    return stash115_config.jhs_status_labels(cfg or stash115_config.get_config())


def transfer_marked_labels(cfg: dict[str, Any] | None = None) -> set[str]:
    cfg = cfg or stash115_config.get_config()
    return set(current_jhs_labels(cfg).values())


def transfer_marked_scene_ids(scene_ids) -> set[str]:
    cfg = stash115_config.get_config()
    return stash_client_mod.query_marked_scene_ids(scene_ids, transfer_marked_labels(cfg), cfg=cfg)


def exact_tag_id(name: str) -> str:
    data = stash_query(
        "query($q:String!){findTags(filter:{q:$q,per_page:100}){tags{id name}}}",
        {"q": name},
    )
    exact = [
        row
        for row in (data.get("findTags") or {}).get("tags", [])
        if (row.get("name") or "").casefold() == name.casefold()
    ]
    if len(exact) > 1:
        raise RuntimeError("Stash 状态标签重名，拒绝猜测: " + name)
    if exact:
        return str(exact[0]["id"])
    created = stash_query(
        "mutation($input:TagCreateInput!){tagCreate(input:$input){id}}",
        {"input": {"name": name, "description": "由 Stash 与 JHS 同步记录看板共用"}},
    )
    return str(created["tagCreate"]["id"])


def managed_status_tag_ids() -> dict[str, str]:
    labels = current_jhs_labels()
    with jhs_tag_lock:
        return {status: exact_tag_id(label) for status, label in labels.items()}


def local_jhs_status(scene_id: str) -> str:
    labels = current_jhs_labels()
    data = stash_query("query($id:ID!){findScene(id:$id){tags{id name}}}", {"id": str(scene_id)})
    scene = data.get("findScene") or {}
    names = {str(tag.get("name") or "") for tag in scene.get("tags", [])}
    for status in JHS_LOCAL_STATUS_PRIORITY:
        if labels[status] in names:
            return status
    return ""


def set_jhs_scene_tag(scene_id: str, status: str) -> None:
    labels = current_jhs_labels()
    if status not in labels and status != "":
        raise ValueError("unsupported status")
    tag_ids = managed_status_tag_ids()
    data = stash_query("query($id:ID!){findScene(id:$id){tags{id name}}}", {"id": str(scene_id)})
    scene = data.get("findScene") or {}
    if not scene:
        raise ValueError("scene not found")
    managed_names = set(labels.values())
    keep = [
        str(tag["id"])
        for tag in scene.get("tags", [])
        if str(tag.get("name") or "") not in managed_names
    ]
    wanted = keep + ([tag_ids[status]] if status else [])
    current = {str(tag["id"]) for tag in scene.get("tags", [])}
    if current == set(wanted):
        return
    stash_query(
        "mutation($input:BulkSceneUpdateInput!){bulkSceneUpdate(input:$input){id}}",
        {"input": {"ids": [str(scene_id)], "tag_ids": {"mode": "SET", "ids": wanted}}},
    )


def valid_stash_auth(cookie: str, api_key_hdr: str) -> bool:
    cookie = (cookie or "").strip()
    api_key_hdr = (api_key_hdr or "").strip()
    if not cookie and not api_key_hdr:
        return False
    cfg = stash115_config.get_config()
    fingerprint = hashlib.sha256(
        (cfg["stash"]["graphql_url"] + "|" + cookie + "|" + api_key_hdr).encode("utf-8")
    ).hexdigest()
    now = time.monotonic()
    with auth_lock:
        if auth_cache.get(fingerprint, 0) > now:
            return True

    valid = False
    # Fast check if ApiKey matches configured stash.api_key and Stash confirms version
    try:
        if cookie:
            data = stash_query("query { version { version } }", cookie=cookie)
        else:
            data = stash_query("query { version { version } }", api_key=api_key_hdr)
        valid = bool((data.get("version") or {}).get("version"))
    except Exception:
        valid = False

    if valid:
        with auth_lock:
            auth_cache[fingerprint] = now + 60
    return valid


@app.after_request
def cors(response):
    origin = request.headers.get("Origin", "").rstrip("/")
    if origin and stash115_config.is_origin_allowed(origin, request.headers):
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Access-Control-Allow-Credentials"] = "true"
        response.headers["Vary"] = "Origin"
    return response


@app.before_request
def authenticate():
    if request.method == "OPTIONS":
        response = jsonify({"ok": True})
        response.headers["Access-Control-Allow-Methods"] = "GET,HEAD,POST,PUT,OPTIONS"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type,ApiKey"
        response.headers["Access-Control-Max-Age"] = "600"
        return response
    if request.path == "/api/health":
        return None

    cfg = stash115_config.get_config()
    origin = request.headers.get("Origin", "").rstrip("/")
    api_key_hdr = request.headers.get("ApiKey", "").strip()
    cookie = request.headers.get("Cookie", "")

    if origin and not stash115_config.is_origin_allowed(origin, request.headers, cfg):
        return jsonify({"ok": False, "error": "origin denied"}), 403
    if request.method not in {"GET", "HEAD"} and not origin and not api_key_hdr:
        return jsonify({"ok": False, "error": "origin denied"}), 403

    if not valid_stash_auth(cookie, api_key_hdr):
        return jsonify({"ok": False, "error": "stash login required"}), 401
    return None


@app.get("/api/health")
def health():
    cfg = stash115_config.get_config()
    return jsonify({
        "ok": True,
        "shadow_readonly": bool(cfg["workers"]["shadow_readonly"]),
    })


# ==================== Unified Settings & Self-Test APIs ====================


def resolve_shortcut_tags(cfg: dict[str, Any], cookie: str = "", api_key: str = "") -> dict[str, str]:
    """Dynamically resolve real Tag IDs for top shortcut categories without hardcoded IDs."""
    global shortcut_tag_cache
    sqlite_path = str(cfg["stash"].get("sqlite_ro_path") or "").strip()
    gql_url = str(cfg["stash"].get("graphql_url") or "").strip()
    cache_key = (sqlite_path, gql_url)
    now = time.monotonic()
    with shortcut_tag_lock:
        if shortcut_tag_cache is not None:
            expires_at, cached_key, cached_map = shortcut_tag_cache
            if cached_key == cache_key and expires_at > now:
                return dict(cached_map)

    resolved: dict[str, str] = {name: "" for name in SHORTCUT_TAG_NAMES}
    casefold_targets = {name.casefold(): name for name in SHORTCUT_TAG_NAMES}

    if sqlite_path and os.path.isfile(sqlite_path) and os.path.getsize(sqlite_path) > 0:
        try:
            placeholders = ",".join("?" for _ in casefold_targets)
            with sqlite3.connect(
                "file:" + os.path.abspath(sqlite_path) + "?mode=ro", uri=True, timeout=10
            ) as sdb:
                rows = sdb.execute(
                    f"SELECT id, name FROM tags WHERE lower(name) IN ({placeholders}) ORDER BY id",
                    tuple(casefold_targets.keys()),
                ).fetchall()
            for tag_id, raw_name in rows:
                canonical = casefold_targets.get(str(raw_name or "").casefold())
                if canonical and not resolved[canonical]:
                    resolved[canonical] = str(tag_id)
        except sqlite3.Error:
            pass

    missing = [name for name, tid in resolved.items() if not tid]
    if missing:
        for name in missing:
            try:
                data = stash_query(
                    "query($q:String!){findTags(filter:{q:$q,per_page:100}){tags{id name}}}",
                    {"q": name},
                    cookie=cookie,
                    api_key=api_key,
                )
                exact = [
                    row
                    for row in (data.get("findTags") or {}).get("tags", [])
                    if str(row.get("name") or "").casefold() == name.casefold()
                ]
                if exact:
                    resolved[name] = str(exact[0]["id"])
            except Exception:
                pass

    ttl = 60.0 if any(resolved.values()) else 10.0
    with shortcut_tag_lock:
        shortcut_tag_cache = (now + ttl, cache_key, dict(resolved))
    return resolved


@app.get("/api/ui-bootstrap")
def ui_bootstrap():
    cfg = stash115_config.get_config()
    payload = stash115_config.get_ui_bootstrap()
    payload["shortcut_tags"] = resolve_shortcut_tags(
        cfg,
        cookie=request.headers.get("Cookie", ""),
        api_key=request.headers.get("ApiKey", "").strip(),
    )
    return jsonify(payload)


@app.get("/api/settings")
def get_settings():
    return jsonify({"ok": True, **stash115_config.get_masked_settings()})


@app.put("/api/settings")
def put_settings():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"ok": False, "error": "invalid JSON payload"}), 400
    try:
        masked, changed_keys = stash115_config.save_settings(payload)
    except ValueError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 400
    except Exception as exc:
        return jsonify({"ok": False, "error": f"{type(exc).__name__}: {exc}"}), 500

    if changed_keys and not is_db_readonly_mode():
        try:
            with db_lock, db_connect() as conn:
                conn.execute(
                    "INSERT INTO settings_audit(changed_keys_json,remote_addr,created_at) VALUES(?,?,?)",
                    (
                        json.dumps(changed_keys, ensure_ascii=False),
                        str(request.remote_addr or ""),
                        time.time(),
                    ),
                )
        except sqlite3.Error:
            pass

    return jsonify({"ok": True, "changed_keys": changed_keys, **masked})


@app.post("/api/settings/test-cd2")
def test_cd2():
    payload = request.get_json(silent=True) or {}
    cfg = stash115_config.merge_unsaved_for_test(payload if isinstance(payload, dict) else None)
    result = cd2_client.test_connection_and_list_roots(
        cfg["cd2"],
        offline_drop_rel=cfg["paths"]["offline_drop_rel"],
    )
    return jsonify(result)


def _check_dir(path: str, check_write: bool = False) -> dict[str, Any]:
    """Single-point stat/access check ONLY.

    STRICT ANTI-RISK RULE: Never call listdir/scandir/walk/rglob here, so testing
    115 FUSE paths never enumerates directories or triggers 115 rate-limit controls.
    """
    path = (path or "").strip()
    if not path:
        return {"path": "", "exists": False, "is_dir": False, "readable": False, "writable": False}
    exists = os.path.exists(path)
    is_dir = os.path.isdir(path)
    readable = bool(is_dir and os.access(path, os.R_OK | os.X_OK))
    writable = bool(is_dir and os.access(path, os.W_OK | os.X_OK)) if check_write else False
    return {
        "path": path,
        "exists": exists,
        "is_dir": is_dir,
        "readable": readable,
        "writable": writable,
        "probe_mode": "stat_only_no_readdir",
    }


@app.post("/api/settings/test-paths")
def test_paths():
    payload = request.get_json(silent=True) or {}
    cfg = stash115_config.merge_unsaved_for_test(payload if isinstance(payload, dict) else None)
    derived = stash115_config.derive_paths(cfg)

    fuse_check = _check_dir(derived["local_fuse_root"], check_write=False)
    drop_check = _check_dir(derived["local_drop_dir"], check_write=True)
    m3u8_dir = derived["m3u8_output_dir"]
    m3u8_check = _check_dir(m3u8_dir, check_write=True)
    if not m3u8_check["exists"]:
        parent = os.path.dirname(os.path.abspath(m3u8_dir))
        m3u8_check["parent_writable"] = bool(os.path.isdir(parent) and os.access(parent, os.W_OK | os.X_OK))

    sqlite_path = cfg["stash"]["sqlite_ro_path"]
    sqlite_check: dict[str, Any] = {
        "path": sqlite_path,
        "exists": bool(sqlite_path and os.path.isfile(sqlite_path)),
        "readable": False,
        "mode": "graphql_fallback",
    }
    if sqlite_check["exists"] and os.path.getsize(sqlite_path) > 0:
        try:
            with sqlite3.connect("file:" + os.path.abspath(sqlite_path) + "?mode=ro", uri=True, timeout=5) as sdb:
                scenes_count = sdb.execute("SELECT count(*) FROM scenes").fetchone()[0]
            sqlite_check["readable"] = True
            sqlite_check["mode"] = "sqlite_ro"
            sqlite_check["scene_count"] = int(scenes_count)
        except sqlite3.Error as exc:
            sqlite_check["error"] = str(exc)[:200]

    ext_checks = {}
    for key, db_p in (cfg["paths"].get("external_dbs") or {}).items():
        ext_checks[key] = {
            "path": db_p,
            "exists": bool(db_p and os.path.isfile(db_p)),
            "readable": bool(db_p and os.path.isfile(db_p) and os.access(db_p, os.R_OK)),
            "optional": True,
        }

    m3u8_ok = bool(m3u8_check["writable"] or m3u8_check.get("parent_writable"))
    pp_ok = (not cfg["postprocess"]["enabled"]) or bool(drop_check["readable"])
    return jsonify({
        "ok": bool(m3u8_ok and pp_ok),
        "derived": {
            **derived,
            "cd2_offline_target": derived["cd2_offline_target_masked"],
        },
        "checks": {
            "cd2_fuse_mount_root": fuse_check,
            "local_drop_dir": drop_check,
            "m3u8_output_dir": m3u8_check,
            "stash_sqlite_ro": sqlite_check,
            "external_dbs": ext_checks,
        },
    })


@app.post("/api/settings/ai-subtitle-models")
def fetch_ai_subtitle_models_route():
    payload = request.get_json(silent=True) or {}
    target = str(payload.get("target") or "llm").strip().lower() if isinstance(payload, dict) else "llm"
    persisted = stash115_config.get_config()
    cfg = stash115_config.merge_unsaved_for_test(payload if isinstance(payload, dict) else None)
    withheld = subtitle_runner.apply_origin_pinning(persisted, cfg, payload if isinstance(payload, dict) else None)
    return jsonify(subtitle_runner.fetch_ai_subtitle_models(cfg, target, withheld_keys=withheld))


@app.post("/api/settings/test-ai-subtitle")
def test_ai_subtitle():
    payload = request.get_json(silent=True) or {}
    persisted = stash115_config.get_config()
    cfg = stash115_config.merge_unsaved_for_test(payload if isinstance(payload, dict) else None)
    withheld = subtitle_runner.apply_origin_pinning(persisted, cfg, payload if isinstance(payload, dict) else None)
    return jsonify(subtitle_runner.test_ai_subtitle_connection(cfg, withheld_keys=withheld))


@app.post("/api/settings/test-network")
def test_network():
    payload = request.get_json(silent=True) or {}
    cfg = stash115_config.merge_unsaved_for_test(payload if isinstance(payload, dict) else None)
    checks: dict[str, Any] = {}

    # 1. Stash GraphQL
    t0 = time.monotonic()
    try:
        client = stash_client_mod.StashClient(
            endpoint=cfg["stash"]["graphql_url"],
            api_key=cfg["stash"].get("api_key") or request.headers.get("ApiKey", ""),
            cookie="" if cfg["stash"].get("api_key") else request.headers.get("Cookie", ""),
        )
        vdata = client.request("query { version { version } }", timeout=10)
        ver = str((vdata.get("version") or {}).get("version") or "")
        checks["stash_graphql"] = {
            "ok": bool(ver),
            "url": cfg["stash"]["graphql_url"],
            "version": ver,
            "latency_ms": round((time.monotonic() - t0) * 1000, 1),
        }
    except Exception as exc:
        checks["stash_graphql"] = {
            "ok": False,
            "url": cfg["stash"]["graphql_url"],
            "latency_ms": round((time.monotonic() - t0) * 1000, 1),
            "error": f"{type(exc).__name__}: {exc}",
        }

    # 2. Outbound Proxy
    proxy_url = cfg["network"]["proxy_url"]
    if not proxy_url:
        checks["outbound_proxy"] = {"configured": False, "ok": True, "skipped": True, "message": "未配置代理（直连模式）"}
    else:
        t0 = time.monotonic()
        try:
            parsed = urlsplit(proxy_url)
            if not parsed.hostname or not parsed.port:
                raise ValueError("代理地址需包含协议、主机与端口，如 http://host:7890")
            with socket.create_connection((parsed.hostname, parsed.port), timeout=5):
                pass
            checks["outbound_proxy"] = {
                "configured": True,
                "ok": True,
                "proxy_url": proxy_url,
                "latency_ms": round((time.monotonic() - t0) * 1000, 1),
            }
        except Exception as exc:
            checks["outbound_proxy"] = {
                "configured": True,
                "ok": False,
                "proxy_url": proxy_url,
                "latency_ms": round((time.monotonic() - t0) * 1000, 1),
                "error": f"{type(exc).__name__}: {exc}",
            }

    # 3. FlareSolverr
    flare_url = cfg["network"]["flaresolverr_url"]
    if not flare_url:
        checks["flaresolverr"] = {"configured": False, "ok": True, "skipped": True, "message": "未配置 FlareSolverr（MissAV 解析已跳过）"}
    else:
        t0 = time.monotonic()
        try:
            parsed = urlsplit(flare_url)
            root_url = f"{parsed.scheme}://{parsed.netloc}/"
            sess = requests.Session()
            sess.trust_env = False
            try:
                resp = sess.get(root_url, timeout=6)
                info = resp.json() if "json" in resp.headers.get("content-type", "").lower() else {}
            finally:
                sess.close()
            checks["flaresolverr"] = {
                "configured": True,
                "ok": resp.status_code < 500,
                "url": flare_url,
                "version": str(info.get("version") or ""),
                "latency_ms": round((time.monotonic() - t0) * 1000, 1),
            }
        except Exception as exc:
            checks["flaresolverr"] = {
                "configured": True,
                "ok": False,
                "url": flare_url,
                "latency_ms": round((time.monotonic() - t0) * 1000, 1),
                "error": f"{type(exc).__name__}: {exc}",
            }

    # 4. JHS
    if cfg["jhs"]["enabled"] or cfg["jhs"]["primary_url"] or cfg["jhs"]["fallback_url"]:
        checks["jhs"] = jhs_bridge_mod.test_connectivity(cfg)
    else:
        checks["jhs"] = {"configured": False, "ok": True, "skipped": True, "message": "未启用 JHS 协同"}

    overall_ok = all(bool(item.get("ok")) for item in checks.values())
    return jsonify({"ok": overall_ok, "checks": checks})


# ==================== Core Magnet / Playback / Queue Logic ====================


def javdb_url(urls):
    for value in urls or []:
        match = re.fullmatch(
            r"https?://(?:www\.)?javdb\.com(/v/[A-Za-z0-9]+)/?", str(value).strip(), re.I
        )
        if match:
            return "https://javdb.com" + match.group(1)
    return ""


def magnet_hash(value):
    match = re.search(r"(?:urn:btih:)?([a-fA-F0-9]{40})(?:[&#]|$)", str(value or ""))
    return match.group(1).lower() if match else ""


def candidate_hash(candidate):
    return magnet_hash((candidate or {}).get("info_hash")) or magnet_hash((candidate or {}).get("magnet"))


def candidate_selection_key(candidate):
    explicit = str((candidate or {}).get("selection_key") or "").strip().lower()
    if explicit and re.fullmatch(r"[a-f0-9]{32,64}", explicit):
        return explicit
    magnet = candidate_hash(candidate)
    if magnet:
        return magnet
    identity = json.dumps(
        {
            "source": str((candidate or {}).get("source") or ""),
            "url": str((candidate or {}).get("url") or ""),
            "stream": str((candidate or {}).get("stream") or ""),
        },
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(identity.encode("utf-8")).hexdigest()[:32]


def preferred_candidate(candidates):
    for candidate in candidates:
        if re.match(r"^\s*\+{3,}", str((candidate or {}).get("name") or "")):
            return candidate
    return candidates[0] if candidates else None


def candidates_for_item(item):
    candidates = json.loads(item["candidates_json"] or "[]")
    selected_hash = str(item["selected_hash"] or "").lower() if "selected_hash" in item.keys() else ""
    if selected_hash:
        selected = [c for c in candidates if candidate_selection_key(c) == selected_hash]
        if not selected:
            raise ValueError("已选择的来源不在当前候选中，拒绝自动改用其他来源")
        return selected[:1]
    if not candidates:
        raise ValueError("没有可处理的候选来源")
    return [preferred_candidate(candidates)]


def resolve_japanese_magnets(source_record):
    cfg = stash115_config.get_config()
    active_sources = cfg["sources"]["japanese_sources"]
    resolvers = {"sukebei": sukebei_mod, "u9a9": u9a9_mod}

    def resolve_source(source):
        resolver = resolvers.get(source)
        if resolver is None:
            return source, None, None
        try:
            return source, resolver.resolve(source_record), None
        except Exception as exc:
            return source, None, exc

    sources = [s for s in active_sources if s in resolvers]
    if not sources:
        outcomes = []
    elif len(sources) == 1:
        outcomes = [resolve_source(sources[0])]
    else:
        with concurrent.futures.ThreadPoolExecutor(
            max_workers=len(sources), thread_name_prefix="magnet-source"
        ) as executor:
            outcomes = list(executor.map(resolve_source, sources))

    candidates = []
    seen = set()
    source_results = []
    source_hits = []
    errors = []
    for source, result, exception in outcomes:
        if result is None and exception is None:
            continue
        if exception is None:
            rows = result.get("candidates") or []
            status = str(result.get("detail_status") or ("ready" if rows else "no_magnet"))
            source_results.append({
                "source": source,
                "status": status,
                "raw_count": len(rows),
                "source_results": result.get("source_results") or [],
            })
            if status == "source_error":
                errors.append(source + ": " + str(result.get("detail_error") or "source error"))
            if rows:
                source_hits.append(source)
            for row in rows:
                key = magnet_hash(row.get("info_hash")) or magnet_hash(row.get("magnet"))
                if not key:
                    key = source + ":" + str(row.get("url") or "") + ":" + str(row.get("name") or "")
                if key in seen:
                    continue
                seen.add(key)
                if isinstance(row, dict) and "url" in row:
                    row = {**row, "url": stash115_config.sanitize_http_url(row.get("url"))}
                candidates.append(row)
        else:
            message = type(exception).__name__ + ": " + str(exception)
            errors.append(source + ": " + message)
            source_results.append({"source": source, "status": "source_error", "error": message[:1000]})
    resolved = dict(source_record)
    resolved.update({
        "source": "+".join(source_hits) if source_hits else "none",
        "candidates": candidates,
        "source_results": source_results,
        "detail_status": "ready" if candidates else ("source_error" if errors else "no_magnet"),
        "detail_error": "; ".join(errors)[:1500],
    })
    return resolved


def lookup_japanese_magnets(source_record, priority: int = 0):
    assert magnet_index_store is not None
    result = magnet_index_store.lookup(source_record, priority=int(priority))
    if result.get("detail_status") == "index_pending":
        magnet_wakeup.set()
    return result


def prefetch_japanese_magnets():
    cfg = stash115_config.get_config()
    if cfg["workers"]["shadow_readonly"] or is_db_readonly_mode():
        return 0
    scfg = cfg["sources"]
    if not scfg["prefetch_enabled"] or magnet_index_store is None:
        return 0
    if magnet_index_store.queued_count() >= scfg["prefetch_low_watermark"]:
        return 0
    japanese_db = cfg["paths"]["external_dbs"]["japanese_db"]
    if not japanese_db or not os.path.isfile(japanese_db):
        return 0
    with db_lock, db_connect() as conn:
        state = conn.execute(
            "SELECT last_rowid FROM magnet_prefetch_state WHERE id='japanese-scenes'"
        ).fetchone()
        last_rowid = int(state[0]) if state else 0
    japanese = sqlite3.connect("file:" + os.path.abspath(japanese_db) + "?mode=ro", uri=True)
    japanese.row_factory = sqlite3.Row
    try:
        rows = japanese.execute(
            "SELECT rowid,provider,id,category,url,code,title FROM scenes "
            "WHERE rowid>? AND code<>'' AND category IN ('censored','uncensored','FC2') "
            "ORDER BY rowid LIMIT ?",
            (last_rowid, scfg["prefetch_batch"] * 5),
        ).fetchall()
    finally:
        japanese.close()
    accepted = 0
    for row in rows:
        last_rowid = int(row["rowid"])
        record = {
            "provider": row["provider"],
            "id": row["id"],
            "category": row["category"],
            "url": row["url"],
            "code": row["code"],
            "title": row["title"],
        }
        if magnet_index_store.enqueue(record, priority=100, skip_ready=True):
            accepted += 1
        if accepted >= scfg["prefetch_batch"]:
            break
    if rows:
        with db_lock, db_connect() as conn:
            conn.execute(
                "INSERT INTO magnet_prefetch_state(id,last_rowid,updated_at) VALUES('japanese-scenes',?,?) "
                "ON CONFLICT(id) DO UPDATE SET last_rowid=excluded.last_rowid,updated_at=excluded.updated_at",
                (last_rowid, time.time()),
            )
    return accepted


def magnet_worker():
    last_prefetch = 0.0
    while True:
        try:
            cfg = stash115_config.get_config()
            if (
                cfg["workers"]["shadow_readonly"]
                or is_db_readonly_mode()
                or not cfg["sources"]["magnet_worker_enabled"]
                or magnet_index_store is None
            ):
                magnet_wakeup.wait(3)
                magnet_wakeup.clear()
                continue
            now = time.monotonic()
            if now - last_prefetch >= cfg["sources"]["prefetch_interval"]:
                prefetch_japanese_magnets()
                last_prefetch = now
            claimed = magnet_index_store.claim()
            if claimed is None:
                magnet_wakeup.wait(1)
                magnet_wakeup.clear()
                continue
            try:
                result = resolve_japanese_magnets(claimed["record"])
                magnet_index_store.complete(claimed["code"], result)
            except Exception as exc:
                app.logger.exception("magnet resolution failed: %s", claimed["code"])
                magnet_index_store.fail(claimed["code"], (type(exc).__name__ + ": " + str(exc))[:1000])
        except Exception:
            app.logger.exception("magnet worker cycle failed")
            magnet_wakeup.wait(5)
            magnet_wakeup.clear()


def scene_playback_identity(scene_id):
    data = stash_query(
        "query($id: ID!) { findScene(id: $id) { id code title urls stash_ids { endpoint stash_id } } }",
        {"id": str(scene_id)},
    )
    scene = data.get("findScene")
    if not scene:
        raise ValueError("Stash scene not found")
    return scene


def missav_playback_for_scene(scene_id, force=False):
    if not re.fullmatch(r"\d+", str(scene_id)):
        raise ValueError("invalid Stash scene id")
    cfg = stash115_config.get_config()
    if not cfg["network"]["enable_missav"]:
        raise ValueError("MissAV 在线播放已在设置中禁用")
    flare_url = cfg["network"]["flaresolverr_url"]
    now = time.monotonic()
    with missav_lock:
        cached = missav_playback_cache.get(str(scene_id))
        if cached and not force and now - cached[0] < MISSAV_CACHE_SECONDS:
            return cached[2]
        scene = scene_playback_identity(scene_id)
        code = str(scene.get("code") or "").strip()
        if not code:
            raise ValueError("影片没有可用于 MissAV 搜索的番号")
        playback = missav_playback_mod.resolve(code, flare_url)
        missav_playback_cache[str(scene_id)] = (now, code, playback)
        return playback


def is_western_scene(scene):
    return any(
        "stashdb.org" in str((value or {}).get("endpoint") or "").lower()
        for value in scene.get("stash_ids") or []
    )


def western_playback_for_scene(scene_id, force=False):
    if not re.fullmatch(r"\d+", str(scene_id)):
        raise ValueError("invalid Stash scene id")
    cfg = stash115_config.get_config()
    if not cfg["network"]["enable_western_playback"]:
        raise ValueError("欧美在线播放已在设置中禁用")
    scene_id = str(scene_id)
    now = time.time()
    with western_lock:
        with db_lock, db_connect(readonly=True) as conn:
            cached = conn.execute(
                "SELECT status,title,code,sources_json,errors_json,updated_at "
                "FROM western_playback WHERE scene_id=?",
                (scene_id,),
            ).fetchone()
    if cached and not force:
        ttl = {
            "ready": WESTERN_PLAYBACK_CACHE_SECONDS,
            "no_match": WESTERN_MISS_CACHE_SECONDS,
        }.get(cached["status"], WESTERN_ERROR_CACHE_SECONDS)
        if now - float(cached["updated_at"]) < ttl:
            return {
                "scene_id": scene_id,
                "status": cached["status"],
                "scene_title": cached["title"],
                "scene_code": cached["code"],
                "sources": json.loads(cached["sources_json"] or "[]"),
                "errors": json.loads(cached["errors_json"] or "[]"),
                "cached": True,
            }

    data = stash_query(
        "query($id: ID!) { findScene(id: $id) { id title code "
        "studio { name } performers { name } stash_ids { endpoint stash_id } } }",
        {"id": scene_id},
    )
    scene = data.get("findScene")
    if not scene:
        raise ValueError("Stash scene not found")
    if not is_western_scene(scene):
        raise ValueError("scene is not a StashDB Western scene")
    title = str(scene.get("title") or "").strip()
    if not title:
        raise ValueError("影片没有可用于搜索的标题")
    record = {
        "title": title,
        "performers": [
            str((value or {}).get("name") or "")
            for value in scene.get("performers") or []
            if isinstance(value, dict)
        ],
        "studio": {"name": str((scene.get("studio") or {}).get("name") or "")},
    }
    try:
        result = western_playback_mod.resolve(
            record, proxy=cfg["network"]["proxy_url"], timeout=WESTERN_PLAYBACK_TIMEOUT
        )
    except Exception as exc:
        result = {
            "sources": [],
            "errors": [{"provider": "resolver", "error": (type(exc).__name__ + ": " + str(exc))[:300]}],
        }
    sources = []
    for source in result.get("sources") or []:
        if not isinstance(source, dict) or source.get("kind") not in {"hls", "iframe"}:
            continue
        url = str(source.get("url") or "")
        if not url.startswith("https://"):
            continue
        sources.append({
            "key": str(source.get("key") or ""),
            "label": str(source.get("label") or source.get("key") or ""),
            "kind": str(source["kind"]),
            "url": url,
            "page_url": str(source.get("page_url") or ""),
            "matched_title": str(source.get("matched_title") or ""),
        })
    errors = [
        {"provider": str(value.get("provider") or ""), "error": str(value.get("error") or "")[:300]}
        for value in result.get("errors") or []
        if isinstance(value, dict) and value.get("error")
    ]
    miss_errors = {"no match", "no playable match"}
    only_misses = not errors or all(
        str(value.get("error") or "").strip().lower() in miss_errors for value in errors
    )
    status = "ready" if sources else ("no_match" if only_misses else "error")
    if not is_db_readonly_mode() and not cfg["workers"]["shadow_readonly"]:
        with western_lock, db_lock, db_connect() as conn:
            conn.execute(
                "INSERT INTO western_playback(scene_id,status,title,code,sources_json,errors_json,updated_at) "
                "VALUES(?,?,?,?,?,?,?) ON CONFLICT(scene_id) DO UPDATE SET status=excluded.status,"
                "title=excluded.title,code=excluded.code,sources_json=excluded.sources_json,"
                "errors_json=excluded.errors_json,updated_at=excluded.updated_at",
                (
                    scene_id,
                    status,
                    title,
                    str(scene.get("code") or ""),
                    json.dumps(sources, ensure_ascii=False),
                    json.dumps(errors, ensure_ascii=False),
                    now,
                ),
            )
    return {
        "scene_id": scene_id,
        "status": status,
        "scene_title": title,
        "scene_code": str(scene.get("code") or ""),
        "sources": sources,
        "errors": errors,
        "cached": False,
    }


def queue_library_mark(scene_id):
    cfg = stash115_config.get_config()
    if cfg["workers"]["shadow_readonly"] or not cfg["library_marker"]["enabled"]:
        return
    try:
        queued = stash_library_marker.queue_scenes([str(scene_id)], "transfer_success")
        if queued:
            stash_library_marker.flush_pending(stash_library_marker.stash_client())
    except Exception:
        app.logger.exception("115 succeeded but library-mark queue failed for scene %s", scene_id)


def japanese_category(scene):
    names = {str((tag or {}).get("name") or "") for tag in scene.get("tags") or []}
    for category, tag in (("FC2", "FC2"), ("anime", "动漫"), ("uncensored", "无码"), ("censored", "有码")):
        if tag in names:
            return category
    return ""


def _item_text(item, key: str) -> str:
    try:
        value = item[key]
    except (KeyError, IndexError, TypeError):
        value = None
    return str(value or "")


def postprocess_kind(item):
    metadata = {}
    try:
        metadata = json.loads(_item_text(item, "metadata_json") or "{}")
    except (TypeError, ValueError):
        metadata = {}
    if not isinstance(metadata, dict):
        metadata = {}
    code = _item_text(item, "code")
    title = _item_text(item, "title")
    vid = _item_text(item, "vid")
    url = _item_text(item, "url")
    stash_id = _item_text(item, "stash_id").strip()
    searchable = " ".join((code, title, vid, url))
    category = japanese_category(metadata)
    if category == "FC2" or re.search(r"(?<![A-Z0-9])FC2(?![A-Z0-9])", searchable, re.I):
        return "fc2"
    if category in {"anime", "uncensored", "censored"}:
        return "japanese"
    url_lower = url.lower()
    vid_lower = vid.lower()
    if (
        url_lower.startswith("stashbox://stashdb/")
        or vid_lower.startswith(("stashbox:", "stashdb:"))
        or bool(stash_id)
        or is_western_scene(metadata)
        or (
            "javdb.com/v/" in url_lower
            and not av123_scene_id(metadata)
            and not av123_url(metadata.get("urls"))
            and not vid_lower.startswith("123av:")
        )
    ):
        return "western"
    return "japanese"


def postprocess_selected_name(item, outcome):
    selected = (outcome or {}).get("selected") if isinstance(outcome, dict) else None
    if isinstance(selected, dict) and str(selected.get("name") or "").strip():
        return str(selected["name"]).strip()
    try:
        candidates = candidates_for_item(item)
    except ValueError:
        return ""
    return str((candidates[0] if candidates else {}).get("name") or "").strip()


def enqueue_postprocess(item, outcome=None):
    cfg = stash115_config.get_config()
    pp_cfg = cfg["postprocess"]
    if not pp_cfg["enabled"] or pp_cfg["driver"] == "none" or cfg["workers"]["shadow_readonly"]:
        return None
    kind = postprocess_kind(item)
    now = time.time()
    delay_seconds = pp_cfg["delay_seconds"]
    eligible_at = now + delay_seconds
    message = {
        "fc2": f"已转存；{delay_seconds // 60} 分钟质量检查期后执行 FC2 去广告、刮削并入库",
        "western": f"已转存；{delay_seconds // 60} 分钟质量检查期后执行欧美去广告、改名和分类刮削",
        "japanese": f"已转存；{delay_seconds // 60} 分钟质量检查期后执行去广告和刮削",
    }[kind]
    with db_lock, db_connect() as conn:
        conn.execute(
            """INSERT OR IGNORE INTO postprocess_jobs(
                 item_id,scene_id,processing_kind,code,title,selected_name,status,phase,
                 created_at,updated_at,last_notice_at,eligible_at
               ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                int(item["id"]),
                str(item["scene_id"] or ""),
                kind,
                str(item["code"] or ""),
                str(item["title"] or ""),
                postprocess_selected_name(item, outcome),
                "waiting",
                "quality_cooldown",
                now,
                now,
                0,
                eligible_at,
            ),
        )
        conn.execute(
            "UPDATE items SET message=CASE WHEN instr(message, ?) > 0 THEN message ELSE message || ? END,"
            "updated_at=? WHERE id=?",
            (message, "；" + message, now, int(item["id"])),
        )
        row = conn.execute("SELECT id FROM postprocess_jobs WHERE item_id=?", (int(item["id"]),)).fetchone()
    return row[0] if row else None


def _match_compact(value):
    text = unicodedata.normalize("NFKC", str(value or "")).lower()
    return re.sub(r"[^a-z0-9]+", "", text)


def postprocess_folder_score(folder_name, job):
    folder = _match_compact(folder_name)
    if not folder:
        return 0
    aliases = [job.get("code"), job.get("vid"), job.get("selected_name")]
    best = 0
    for value in aliases:
        alias = _match_compact(value)
        if not alias:
            continue
        if folder == alias:
            best = max(best, 120)
        elif len(alias) >= 8 and (alias in folder or folder in alias):
            best = max(best, 100)
        elif len(alias) >= 16 and (alias[:16] in folder or folder[:16] in alias):
            best = max(best, 85)
        for number in re.findall(r"\d{6,}", alias):
            if number in folder:
                best = max(best, 95)
    selected = _match_compact(job.get("selected_name"))
    if len(selected) >= 20 and selected in folder:
        best = max(best, 90)
    return best


def postprocess_drop_dirs(drop_root: str):
    try:
        with os.scandir(drop_root) as entries:
            return sorted(
                entry.name
                for entry in entries
                if not entry.name.startswith(".")
                and entry.name != "国产整理失败"
                and entry.is_dir(follow_symlinks=False)
            )
    except FileNotFoundError:
        app.logger.warning("postprocess drop root is unavailable: %s", drop_root)
        return []
    except OSError:
        app.logger.exception("cannot read postprocess drop root: %s", drop_root)
        return []


def append_postprocess_log(job_id, text):
    text = str(text or "")
    if not text:
        return
    with db_lock, db_connect() as conn:
        row = conn.execute("SELECT log FROM postprocess_jobs WHERE id=?", (job_id,)).fetchone()
        if not row:
            return
        combined = ((row["log"] or "") + text).strip()
        if len(combined) > 50000:
            combined = combined[-50000:]
        conn.execute(
            "UPDATE postprocess_jobs SET log=?,updated_at=? WHERE id=?", (combined, time.time(), job_id)
        )


def mark_postprocess(job_id, **fields):
    fields["updated_at"] = time.time()
    assignments = ",".join(key + "=?" for key in fields)
    with db_lock, db_connect() as conn:
        conn.execute("UPDATE postprocess_jobs SET " + assignments + " WHERE id=?", (*fields.values(), job_id))


def _render_cmd_template(template: str, variables: dict[str, str]) -> list[str]:
    tokens = shlex.split(template)
    argv: list[str] = []
    for token in tokens:
        rendered = token
        for k, v in variables.items():
            rendered = rendered.replace("{" + k + "}", str(v))
        if rendered:
            argv.append(rendered)
    return argv


def run_postprocess_command(job_id, command: list[str], timeout: int):
    append_postprocess_log(job_id, "\n$ " + " ".join(command) + "\n")
    try:
        completed = subprocess.run(command, capture_output=True, text=True, timeout=timeout)
        output = (completed.stdout + "\n" + completed.stderr).strip()
        append_postprocess_log(job_id, output[-20000:] + "\n[rc=%d]\n" % completed.returncode)
        return completed.returncode == 0, completed.returncode, output
    except subprocess.TimeoutExpired as exc:
        output = ((exc.stdout or "") + "\n" + (exc.stderr or "")).strip() if isinstance(exc.stdout, str) else ""
        append_postprocess_log(job_id, output[-20000:] + "\n[timeout=%ss]\n" % timeout)
        return False, 124, output
    except OSError as exc:
        append_postprocess_log(job_id, "\n" + repr(exc) + "\n")
        return False, 127, repr(exc)


def finish_postprocess_failure(job_id, message, log_text=""):
    append_postprocess_log(job_id, "\n" + str(log_text or message) + "\n")
    mark_postprocess(
        job_id, status="failed", phase="failed", error=str(message)[:1500], finished_at=time.time()
    )


def defer_postprocess_for_pipeline(job_id, output):
    mark_postprocess(job_id, status="waiting", phase="waiting_pipeline", error="")
    append_postprocess_log(
        job_id, "\npipeline 正在运行，已保留任务并在下一轮继续。\n" + str(output or "")[-2000:] + "\n"
    )


def finish_postprocess_success(job_id, message):
    now = time.time()
    with db_lock, db_connect() as conn:
        job = conn.execute("SELECT item_id FROM postprocess_jobs WHERE id=?", (job_id,)).fetchone()
        if not job:
            return
        marker = "自动后处理已完成"
        conn.execute(
            "UPDATE items SET message=CASE WHEN instr(message,?)>0 THEN message ELSE message || ? END,"
            "updated_at=? WHERE id=?",
            (marker, "；" + message, now, job["item_id"]),
        )
        conn.execute(
            "UPDATE postprocess_jobs SET status='completed',phase='completed',error='',updated_at=?,"
            "finished_at=? WHERE id=?",
            (now, now, job_id),
        )


def pipeline_lock_busy(output):
    return "pipeline 已有实例正在运行" in str(output or "") or "pipeline 正在运行" in str(output or "")


def pipeline_reports_output(output):
    text = str(output or "")
    markers = (
        "✅ 已移到输出目录:",
        "✅ 已移到输出目录 (无maker)",
        "✅ 已移到 FC2/刮削完成:",
        "✅ 已分类:",
    )
    return any(marker in text for marker in markers)


def execute_postprocess_job(job: dict[str, Any], cfg: dict[str, Any]) -> bool:
    pp_cfg = cfg["postprocess"]
    derived = stash115_config.derive_paths(cfg)
    driver = pp_cfg["driver"]
    name = job["folder_name"]
    drop_path = os.path.join(derived["local_drop_dir"], name)
    source_path = os.path.join(derived["local_source_dir"], name)
    ads_path = os.path.join(derived["local_ads_dir"], name)
    output_path = os.path.join(derived["local_output_dir"], name)
    timeout = pp_cfg["timeout_seconds"]

    if driver == "webhook":
        webhook_url = str(pp_cfg.get("webhook_url") or "").strip()
        if not webhook_url:
            finish_postprocess_failure(job["id"], "后处理驱动为 webhook 但未配置 webhook_url")
            return False
        mark_postprocess(job["id"], phase="webhook")
        webhook_token = os.environ.get("STASH_115_POSTPROCESS_WEBHOOK_TOKEN", "").strip()
        headers: dict[str, str] = {}
        if webhook_token:
            headers["Authorization"] = f"Bearer {webhook_token}"
        webhook_timeout = max(int(timeout or 0), 600)
        sess = requests.Session()
        sess.trust_env = False
        try:
            resp = sess.post(
                webhook_url,
                headers=headers,
                json={
                    "job_id": job["id"],
                    "scene_id": job["scene_id"],
                    "processing_kind": job["processing_kind"],
                    "code": job["code"],
                    "title": job["title"],
                    "folder_name": name,
                    "drop_path": drop_path,
                    "source_path": source_path,
                    "ads_path": ads_path,
                    "output_path": output_path,
                },
                timeout=webhook_timeout,
            )
            append_postprocess_log(job["id"], f"\nPOST {webhook_url} -> HTTP {resp.status_code}\n{resp.text[:12000]}\n")
            if resp.status_code in {409, 423} or (resp.status_code >= 300 and pipeline_lock_busy(resp.text)):
                defer_postprocess_for_pipeline(job["id"], resp.text)
                return False
            if resp.status_code >= 300:
                finish_postprocess_failure(job["id"], f"Webhook 返回 HTTP {resp.status_code}", resp.text)
                return False
            finish_postprocess_success(job["id"], "自动后处理已完成（Webhook 回调成功）")
            return True
        except Exception as exc:
            finish_postprocess_failure(job["id"], f"Webhook 请求失败: {exc}")
            return False
        finally:
            sess.close()

    if driver != "command_hook":
        mark_postprocess(job["id"], status="manual_only", phase="left_for_manual", finished_at=time.time())
        return False

    kind = job["processing_kind"]
    cleanup_tpl = str(pp_cfg.get("cleanup_cmd") or "").strip()
    normalize_tpl = str(pp_cfg.get("normalize_cmd") or "").strip()
    pipeline_tpl = str(pp_cfg.get("pipeline_cmd") or "").strip()
    if not cleanup_tpl and not pipeline_tpl:
        finish_postprocess_failure(job["id"], "command_hook 驱动未配置 cleanup_cmd / pipeline_cmd 命令模板")
        return False

    mode_flag = "--to-ads" if kind == "western" else "--to-source"
    extra_flag = "--classify-euro" if kind == "western" else ("--classify-fc2" if kind == "fc2" else "")
    tpl_vars = {
        "folder_name": name,
        "drop_path": drop_path,
        "source_path": source_path,
        "ads_path": ads_path,
        "output_path": output_path,
        "mode": mode_flag,
        "extra_flags": extra_flag,
    }

    if os.path.isdir(drop_path) and cleanup_tpl:
        mark_postprocess(job["id"], phase="cleaning_ads")
        ok, rc, out = run_postprocess_command(job["id"], _render_cmd_template(cleanup_tpl, tpl_vars), timeout)
        if not ok:
            finish_postprocess_failure(job["id"], f"去广告命令失败 rc={rc}", out)
            return False

    if kind == "western" and os.path.isdir(ads_path) and normalize_tpl:
        mark_postprocess(job["id"], phase="normalizing")
        ok, rc, out = run_postprocess_command(job["id"], _render_cmd_template(normalize_tpl, tpl_vars), timeout)
        if not ok:
            finish_postprocess_failure(job["id"], f"命名规范化命令失败 rc={rc}", out)
            return False

    if pipeline_tpl:
        if cleanup_tpl and not os.path.isdir(source_path):
            finish_postprocess_failure(job["id"], "去广告/改名后未进入源文件夹: " + name)
            return False
        mark_postprocess(job["id"], phase=f"scraping_{kind}")
        ok, rc, out = run_postprocess_command(job["id"], _render_cmd_template(pipeline_tpl, tpl_vars), timeout)
        if not ok:
            if pipeline_lock_busy(out):
                defer_postprocess_for_pipeline(job["id"], out)
                return False
            finish_postprocess_failure(job["id"], f"刮削流水线失败 rc={rc}", out)
            return False
        if "✅" in out and not pipeline_reports_output(out):
            finish_postprocess_failure(job["id"], "流水线返回 0 但未确认影片进入输出目录", out)
            return False

    finish_postprocess_success(job["id"], "自动后处理已完成")
    return True


def claim_postprocess_jobs(dirs, derived: dict[str, str], now=None):
    now = time.time() if now is None else float(now)
    with db_lock, db_connect() as conn:
        rows = [
            dict(row)
            for row in conn.execute(
                "SELECT * FROM postprocess_jobs WHERE status='waiting' AND eligible_at<=? ORDER BY created_at,id",
                (now,),
            )
        ]
        if not rows:
            return []
        claimed = {
            row[0]
            for row in conn.execute(
                "SELECT folder_name FROM postprocess_jobs WHERE folder_name!='' AND status!='waiting'"
            )
        }
    available = [name for name in (dirs or []) if name not in claimed]
    choices = []
    for job in rows:
        existing_name = str(job.get("folder_name") or "")
        if existing_name and (
            os.path.isdir(os.path.join(derived["local_drop_dir"], existing_name))
            or os.path.isdir(os.path.join(derived["local_ads_dir"], existing_name))
            or os.path.isdir(os.path.join(derived["local_source_dir"], existing_name))
        ):
            choices.append((job, existing_name, 1000))
            continue
        scored = sorted(
            ((postprocess_folder_score(name, job), name) for name in available),
            reverse=True,
        )
        if not scored or scored[0][0] < 80:
            continue
        score, name = scored[0]
        available.remove(name)
        choices.append((job, name, score))
    claimed_jobs = []
    for job, name, score in choices:
        now = time.time()
        with db_lock, db_connect() as conn:
            changed = conn.execute(
                "UPDATE postprocess_jobs SET folder_name=?,status='processing',phase='claimed',"
                "error='',started_at=?,updated_at=? WHERE id=? AND status='waiting'",
                (name, now, now, job["id"]),
            ).rowcount
            if changed:
                current = dict(conn.execute("SELECT * FROM postprocess_jobs WHERE id=?", (job["id"],)).fetchone())
                current["match_score"] = score
                claimed_jobs.append(current)
    return claimed_jobs


def postprocess_cycle(cfg: dict[str, Any]):
    pp_cfg = cfg["postprocess"]
    if not pp_cfg["enabled"] or pp_cfg["driver"] == "none" or cfg["workers"]["shadow_readonly"] or is_db_readonly_mode():
        return
    derived = stash115_config.derive_paths(cfg)
    now = time.time()
    with db_lock, db_connect() as conn:
        conn.execute(
            "UPDATE postprocess_jobs SET phase='quality_cooldown',updated_at=? "
            "WHERE status='waiting' AND eligible_at>? AND phase!='quality_cooldown'",
            (now, now),
        )
        waiting = conn.execute(
            "SELECT count(*) FROM postprocess_jobs WHERE status='waiting' AND eligible_at<=?",
            (now,),
        ).fetchone()[0]
    if not waiting:
        return
    with db_lock, db_connect() as conn:
        expired = conn.execute(
            "SELECT id FROM postprocess_jobs WHERE status='waiting' AND created_at<?",
            (now - pp_cfg["wait_seconds"],),
        ).fetchall()
    for row in expired:
        finish_postprocess_failure(row[0], "等待 115 下载目录超过允许时间，未提交重试")

    claimed = claim_postprocess_jobs(postprocess_drop_dirs(derived["local_drop_dir"]), derived, now=now)
    for job in claimed:
        try:
            append_postprocess_log(
                job["id"], "匹配到未处理目录: %s (score=%s)\n" % (job["folder_name"], job["match_score"])
            )
            execute_postprocess_job(job, cfg)
        except Exception as exc:
            finish_postprocess_failure(job["id"], type(exc).__name__ + ": " + str(exc))

    with db_lock, db_connect() as conn:
        conn.execute(
            "UPDATE postprocess_jobs SET phase='waiting_download',updated_at=? "
            "WHERE status='waiting' AND phase!='waiting_download' AND updated_at<?",
            (now, now - POSTPROCESS_NOTICE_SECONDS),
        )


def postprocess_worker():
    while True:
        cfg = stash115_config.get_config()
        try:
            postprocess_cycle(cfg)
        except Exception:
            app.logger.exception("postprocess cycle failed")
        time.sleep(cfg["postprocess"]["poll_seconds"])


def av123_scene_id(scene):
    for value in scene.get("stash_ids") or []:
        endpoint = str((value or {}).get("endpoint") or "").rstrip("/").lower()
        source_id = str((value or {}).get("stash_id") or "").strip()
        if endpoint in {"https://123av.com", "http://123av.com"} and source_id:
            return source_id
    return ""


def av123_url(urls):
    for value in urls or []:
        text = str(value or "").strip()
        if re.match(r"^https?://(?:www\.)?123av\.com/", text, re.I):
            return text
    return ""


def resolve_av123_playback(scene_id):
    if not re.fullmatch(r"\d+", str(scene_id)):
        raise ValueError("invalid Stash scene id")
    data = stash_query(
        "query($id: ID!) { findScene(id: $id) { id code title urls stash_ids { endpoint stash_id } } }",
        {"id": str(scene_id)},
    )
    scene = data.get("findScene")
    if not scene:
        raise ValueError("Stash scene not found")
    source_id = av123_scene_id(scene)
    source_url = av123_url(scene.get("urls"))
    if not source_id and source_url:
        source_id = source_url.rstrip("/").rsplit("/", 1)[-1]
    if not source_id or not re.fullmatch(r"[A-Za-z0-9._-]+", source_id):
        raise ValueError("scene has no 123av source")
    source_url = source_url or "https://123av.com/cn/v/" + source_id
    cfg = stash115_config.get_config()
    with playback_lock:
        with db_lock, db_connect(readonly=True) as conn:
            cached = conn.execute(
                "SELECT source_id,episodes_json,updated_at FROM av123_playback WHERE scene_id=?",
                (str(scene_id),),
            ).fetchone()
        if cached and cached["source_id"] == source_id and time.time() - cached["updated_at"] < PLAYBACK_CACHE_SECONDS:
            return {
                "scene_id": str(scene_id),
                "source_id": source_id,
                "source_url": source_url,
                "scene_code": str(scene.get("code") or ""),
                "scene_title": str(scene.get("title") or ""),
                "episodes": json.loads(cached["episodes_json"]),
                "cached": True,
                "client_direct": True,
            }
        episodes = av123_playback_mod.load_episodes(source_url)
        if not is_db_readonly_mode() and not cfg["workers"]["shadow_readonly"]:
            with db_lock, db_connect() as conn:
                conn.execute(
                    "INSERT INTO av123_playback(scene_id,source_id,episodes_json,updated_at) VALUES(?,?,?,?) "
                    "ON CONFLICT(scene_id) DO UPDATE SET source_id=excluded.source_id,"
                    "episodes_json=excluded.episodes_json,updated_at=excluded.updated_at",
                    (str(scene_id), source_id, json.dumps(episodes, ensure_ascii=False), time.time()),
                )
    return {
        "scene_id": str(scene_id),
        "source_id": source_id,
        "source_url": source_url,
        "scene_code": str(scene.get("code") or ""),
        "scene_title": str(scene.get("title") or ""),
        "episodes": episodes,
        "cached": False,
        "client_direct": True,
    }


def av123_fallback_sources(source, query):
    cfg = stash115_config.get_config()
    if not cfg["network"]["enable_missav"] or not cfg["network"]["flaresolverr_url"]:
        return []
    terms = str(query or "").strip()
    sources = []
    if terms:
        try:
            preferred = missav_playback_mod.search_terms(terms)[0]
        except (IndexError, ValueError):
            preferred = terms
        sources.append({
            "key": "missav",
            "label": "MissAV",
            "kind": "hls",
            "url": "https://missav.live/search/" + quote(preferred, safe=""),
        })
    return sources


def scene_filter(kind, entity_id):
    field = {"performer": "performers", "studio": "studios", "tag": "tags", "group": "groups"}.get(kind)
    if not field:
        raise ValueError("unsupported category")
    return {field: {"value": [entity_id], "modifier": "INCLUDES"}}


_FILTER_FIELD_LABELS: dict[str, str] = {
    "tags": "标签",
    "tag_count": "标签数",
    "performers": "演员",
    "performer_tags": "演员标签",
    "performer_count": "演员数",
    "performer_favorite": "收藏演员",
    "performer_age": "演员年龄",
    "studios": "厂商",
    "groups": "系列",
    "movies": "系列",
    "galleries": "图集",
    "url": "网址",
    "code": "番号",
    "title": "标题",
    "details": "简介",
    "director": "导演",
    "resolution": "分辨率",
    "date": "日期",
    "created_at": "入库时间",
    "updated_at": "更新时间",
    "rating100": "评分",
    "organized": "已整理",
    "stash_id_endpoint": "StashID",
    "duration": "时长",
    "file_count": "文件数",
    "has_markers": "标记",
    "is_missing": "缺失项",
    "video_codec": "编码",
    "orientation": "画幅",
    "o_counter": "计数",
    "play_count": "播放数",
}


def _is_effective_scene_filter(criterion: Any) -> bool:
    return stash_client_mod.is_effective_scene_filter(criterion)


def _collect_filter_field_labels(criterion: Any) -> list[str]:
    if not isinstance(criterion, dict) or not criterion:
        return []
    labels: list[str] = []
    for key, val in criterion.items():
        k_str = str(key).strip()
        if k_str.lower() in {"sort", "sortby", "sortdir", "direction", "page", "per_page"}:
            continue
        k_upper = k_str.upper()
        if k_upper in {"AND", "OR", "NOT"}:
            if isinstance(val, list):
                for sub in val:
                    labels.extend(_collect_filter_field_labels(sub))
            elif isinstance(val, dict):
                labels.extend(_collect_filter_field_labels(val))
            continue
        if not _is_effective_scene_filter(val):
            continue
        if k_str == "url" and isinstance(val, dict) and "javdb.com/v/" in str(val.get("value") or "").lower():
            labels.append("欧美")
        else:
            labels.append(_FILTER_FIELD_LABELS.get(k_str, k_str))
    return labels


def _summarize_scene_filter(filter_spec: dict[str, Any] | None, *, empty_label: str) -> str:
    spec = filter_spec if isinstance(filter_spec, dict) else {}
    q = str(spec.get("q") or "").strip()
    sf = spec.get("scene_filter") if isinstance(spec.get("scene_filter"), dict) else {}
    cond_labels = _collect_filter_field_labels(sf)
    has_filter = bool(cond_labels) or _is_effective_scene_filter(sf)
    if not q and not has_filter:
        return empty_label
    parts: list[str] = []
    if q:
        q_short = q if len(q) <= 24 else (q[:22] + "…")
        parts.append(f"关键词“{q_short}”")
    if cond_labels:
        n = len(cond_labels)
        uniq = list(dict.fromkeys(cond_labels))
        head = "/".join(uniq[:2])
        if len(uniq) > 2:
            parts.append(f"{head}等 {n} 项条件")
        else:
            parts.append(f"{head} · {n} 项条件" if n > 1 else f"{head}筛选")
    elif has_filter:
        parts.append("自定义筛选")
    return " · ".join(parts)


def summarize_job_filter(kind: str, raw_filter_json: str, total: int = 0) -> str:
    if kind == "selection":
        count = 0
        try:
            parsed = json.loads(raw_filter_json or "{}")
            if isinstance(parsed, dict) and isinstance(parsed.get("scene_ids"), list):
                count = len(parsed["scene_ids"])
        except (TypeError, ValueError):
            count = 0
        count = count or max(0, int(total or 0))
        return f"勾选 {count} 部" if count > 0 else "勾选影片"
    if kind == "filter":
        try:
            parsed = json.loads(raw_filter_json or "{}")
        except (TypeError, ValueError):
            parsed = {}
        return _summarize_scene_filter(parsed if isinstance(parsed, dict) else {}, empty_label="全库空筛选")
    return ""


def estimate_batch_scenes(
    kind: str,
    entity_id: str,
    filter_spec: dict[str, Any] | None = None,
    cfg: dict[str, Any] | None = None,
    cookie: str = "",
    api_key: str = "",
) -> dict[str, Any]:
    cfg = cfg or stash115_config.get_config()
    confirm_threshold = int(cfg["workers"]["filter_confirm_threshold"])
    max_batch_size = int(cfg["workers"]["max_filter_batch_size"])

    if kind == "selection":
        scene_ids = (filter_spec or {}).get("scene_ids") if isinstance(filter_spec, dict) else []
        matched = len(scene_ids) if isinstance(scene_ids, list) else 0
        marked = stash_client_mod.query_marked_scene_ids(
            scene_ids or [], transfer_marked_labels(cfg), cfg=cfg, cookie=cookie
        ) if scene_ids else set()
        est = {
            "is_empty_filter": False,
            "matched_total": matched,
            "unmarked_estimate": max(0, matched - len(marked)),
            "count_source": "selection",
        }
    else:
        est = stash_client_mod.estimate_scene_count(
            kind=kind,
            entity_id=entity_id,
            filter_spec=filter_spec,
            marked_labels=transfer_marked_labels(cfg),
            cfg=cfg,
            cookie=cookie,
            api_key=api_key,
        )

    matched_total = int(est["matched_total"])
    unmarked_estimate = int(est["unmarked_estimate"])
    is_empty_filter = bool(est["is_empty_filter"])
    kind_labels = {
        "performer": "演员",
        "studio": "厂商",
        "tag": "标签",
        "group": "系列",
        "scene": "单部影片",
    }
    if kind == "filter":
        filter_summary = _summarize_scene_filter(
            filter_spec, empty_label="未设置搜索词或筛选条件（全库）"
        )
    elif kind == "selection":
        filter_summary = f"勾选 {matched_total} 部"
    else:
        filter_summary = f"{kind_labels.get(kind, kind)} #{entity_id}"

    return {
        "kind": kind,
        "entity_id": entity_id,
        "is_empty_filter": is_empty_filter,
        "filter_summary": filter_summary,
        "matched_total": matched_total,
        "unmarked_estimate": unmarked_estimate,
        "count_source": str(est["count_source"]),
        "confirm_threshold": confirm_threshold,
        "max_batch_size": max_batch_size,
        "requires_empty_confirm": bool(kind == "filter" and is_empty_filter),
        "requires_large_confirm": bool(matched_total > confirm_threshold),
        "exceeds_hard_limit": bool(matched_total > max_batch_size),
    }


def collect_scenes(kind, entity_id, filter_spec=None, *, max_scenes: int | None = None, should_abort=None):
    if kind == "scene":
        data = stash_query(
            """query($id: ID!) { findScene(id: $id) {
              id title code urls date studio { id name } tags { id name } stash_ids { endpoint stash_id }
            } }""",
            {"id": entity_id},
        )
        scene = data.get("findScene")
        if not scene:
            raise RuntimeError("Stash scene not found")
        return [scene], 1
    if kind == "selection":
        scene_ids = (filter_spec or {}).get("scene_ids")
        if not isinstance(scene_ids, list) or not scene_ids or len(scene_ids) > 1000:
            raise ValueError("invalid selected scene ids")
        if any(not re.fullmatch(r"[1-9]\d{0,19}", str(value)) for value in scene_ids):
            raise ValueError("invalid selected scene id")
        scene_ids = sorted({str(value) for value in scene_ids}, key=int)
        scenes = []
        for scene_id in scene_ids:
            if should_abort and should_abort():
                return scenes, len(scenes)
            found, _ = collect_scenes("scene", str(scene_id))
            scenes.extend(found)
        return scenes, len(scenes)
    criterion = filter_spec if kind == "filter" else scene_filter(kind, entity_id)
    if not isinstance(criterion, dict):
        raise ValueError("invalid scene filter")
    search_query = ""
    if kind == "filter":
        search_query = str((filter_spec or {}).get("q") or "")
        criterion = (filter_spec or {}).get("scene_filter") or {}
        if not isinstance(criterion, dict):
            raise ValueError("invalid scene filter")
    result = []
    page = 1
    count = 0
    while True:
        if should_abort and should_abort():
            break
        data = stash_query(
            """query($page: Int!, $filter: SceneFilterType, $q: String) {
              findScenes(filter: {page: $page, per_page: 100, q: $q}, scene_filter: $filter) {
                count scenes {
                  id title code urls date studio { id name } tags { id name } stash_ids { endpoint stash_id }
                }
              }
            }""",
            {"page": page, "filter": criterion, "q": search_query},
        )
        found = data["findScenes"]
        count = int(found["count"])
        if max_scenes is not None and count > max_scenes:
            raise RuntimeError(f"匹配影片数 ({count}) 超过单批安全上限 ({max_scenes})，已中止收集")
        result.extend(found["scenes"])
        if max_scenes is not None and len(result) >= max_scenes:
            result = result[:max_scenes]
            break
        if len(result) >= count or not found["scenes"]:
            break
        if should_abort and should_abort():
            break
        page += 1
    return result, count


def job_snapshot(job_id):
    with db_lock, db_connect(readonly=True) as conn:
        job = conn.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()
        if not job:
            return None
        counts = {
            row["status"]: row["n"]
            for row in conn.execute("SELECT status,count(*) n FROM items WHERE job_id=? GROUP BY status", (job_id,))
        }
        items = [
            dict(row)
            for row in conn.execute(
                "SELECT id,scene_id,stash_id,canonical_id,duplicate_of_scene_id,vid,url,code,title,status,"
                "message,candidates_json,selected_hash,stream_url,stream_page,output_path,progress_json,log,updated_at "
                "FROM items WHERE job_id=? ORDER BY id LIMIT 1000",
                (job_id,),
            )
        ]
        postprocess = {
            row["item_id"]: dict(row)
            for row in conn.execute(
                "SELECT postprocess_jobs.item_id,postprocess_jobs.id AS postprocess_id,"
                "postprocess_jobs.processing_kind,postprocess_jobs.folder_name,postprocess_jobs.status,"
                "postprocess_jobs.phase,postprocess_jobs.error,postprocess_jobs.updated_at "
                "FROM postprocess_jobs JOIN items ON items.id=postprocess_jobs.item_id "
                "WHERE items.job_id=? ORDER BY postprocess_jobs.id",
                (job_id,),
            )
        }
    for item in items:
        item["candidates"] = json.loads(item.pop("candidates_json") or "[]")
        for candidate in item["candidates"]:
            if isinstance(candidate, dict) and "url" in candidate:
                candidate["url"] = stash115_config.sanitize_http_url(candidate.get("url"))
            candidate["info_hash"] = candidate_hash(candidate)
            candidate["selection_key"] = candidate_selection_key(candidate)
        try:
            item["progress"] = json.loads(item.pop("progress_json") or "{}")
        except (TypeError, ValueError):
            item["progress"] = {}
        item["postprocess"] = postprocess.get(item["id"])
    result = dict(job)
    result["counts"] = counts
    result["items"] = items
    return result


def update_job(job_id, **fields):
    if not fields:
        return
    fields["updated_at"] = time.time()
    assignments = ",".join(key + "=?" for key in fields)
    with db_lock, db_connect() as conn:
        conn.execute("UPDATE jobs SET " + assignments + " WHERE id=?", (*fields.values(), job_id))


def _selection_count_from_row(row) -> int:
    total = int(row["total"] or 0) if "total" in row.keys() else 0
    if total > 0:
        return total
    raw_filter = row["filter_json"] if "filter_json" in row.keys() else "{}"
    try:
        parsed = json.loads(raw_filter or "{}")
        if isinstance(parsed, dict) and isinstance(parsed.get("scene_ids"), list):
            return len(parsed["scene_ids"])
    except (TypeError, ValueError):
        pass
    return 0


def _job_queue_and_priority(row) -> tuple[queue.PriorityQueue[tuple[int, int, str]], int]:
    mode = str(row["mode"] or "115")
    kind = str(row["kind"] or "")
    operation = str(row["operation"] or "preview")
    if mode == "m3u8":
        if operation == "apply":
            return m3u8_queue, 0
        if kind == "scene":
            return m3u8_queue, 1
        return m3u8_queue, 2
    if kind == "scene":
        return scene_work_queue, (0 if operation == "apply" else 1)
    if operation == "apply":
        return batch_work_queue, 0
    if kind == "selection":
        sel_size = _selection_count_from_row(row)
        if 0 < sel_size <= 50:
            return batch_work_queue, 1
        return batch_work_queue, 2
    if kind in {"performer", "studio", "tag", "group"}:
        return batch_work_queue, 2
    return batch_work_queue, 3


def _job_magnet_priority(job: dict[str, Any]) -> int:
    kind = str(job.get("kind") or "")
    if kind == "scene":
        return -20
    if kind == "selection":
        sel_size = int(job.get("total") or 0)
        if sel_size <= 0:
            try:
                parsed = json.loads(job.get("filter_json") or "{}")
                if isinstance(parsed, dict) and isinstance(parsed.get("scene_ids"), list):
                    sel_size = len(parsed["scene_ids"])
            except (TypeError, ValueError):
                sel_size = 0
        if 0 < sel_size <= 50:
            return -5
    return 10


def _batch_queue_has_higher_priority(current_priority: int) -> bool:
    with batch_work_queue.mutex:
        if not batch_work_queue.queue:
            return False
        top_priority = batch_work_queue.queue[0][0]
        return top_priority < current_priority


def _scene_queue_has_pending_apply() -> bool:
    with scene_work_queue.mutex:
        return any(entry[0] == 0 for entry in scene_work_queue.queue)


def _refresh_batch_apply_gate() -> None:
    with apply_wait_lock:
        if scene_apply_waiting > 0 or _scene_queue_has_pending_apply():
            batch_apply_resume_event.clear()
        else:
            batch_apply_resume_event.set()


def enqueue_job(job_id: str) -> bool:
    with db_lock, db_connect(readonly=True) as conn:
        row = conn.execute(
            "SELECT id,kind,mode,operation,phase,total,filter_json FROM jobs WHERE id=?",
            (job_id,),
        ).fetchone()
    if not row or row["phase"] != "queued":
        return False
    target_queue, priority = _job_queue_and_priority(row)
    with queue_state_lock:
        if job_id in queued_job_ids:
            return False
        if job_id in in_flight_job_ids:
            pending_requeue_job_ids.add(job_id)
            return True
        queued_job_ids.add(job_id)
        seq = next(enqueue_seq)
    target_queue.put((priority, seq, job_id))
    if target_queue is scene_work_queue and priority == 0:
        _refresh_batch_apply_gate()
    return True


def update_active_job(job_id, **fields):
    fields["updated_at"] = time.time()
    assignments = ",".join(key + "=?" for key in fields)
    with db_lock, db_connect() as conn:
        conn.execute(
            "UPDATE jobs SET " + assignments + " WHERE id=? AND phase NOT IN ('paused','cancelled')",
            (*fields.values(), job_id),
        )


def update_item(item_id, **fields):
    fields["updated_at"] = time.time()
    assignments = ",".join(key + "=?" for key in fields)
    with db_lock, db_connect() as conn:
        conn.execute("UPDATE items SET " + assignments + " WHERE id=?", (*fields.values(), item_id))


def current_phase(job_id):
    with db_lock, db_connect(readonly=True) as conn:
        row = conn.execute("SELECT phase FROM jobs WHERE id=?", (job_id,)).fetchone()
    return row[0] if row else ""


def refresh_preview_progress(job_id):
    with db_lock, db_connect() as conn:
        conn.execute(
            "UPDATE jobs SET processed=(SELECT count(*) FROM items WHERE job_id=? "
            "AND status IN ('ready','success','failed','skipped','cancelled','index_pending')),updated_at=? WHERE id=?",
            (job_id, time.time(), job_id),
        )


def finish_job(job_id, phase, operation):
    with db_lock, db_connect() as conn:
        conn.execute(
            "UPDATE jobs SET phase=?,operation=?,updated_at=? WHERE id=? AND phase NOT IN ('paused','cancelled')",
            (phase, operation, time.time(), job_id),
        )


def deduplicate_job_items(job_id, canonical_path=None):
    cfg = stash115_config.get_config()
    canonical_path = canonical_path or cfg["paths"]["external_dbs"]["canonical_db"]
    with db_lock, db_connect() as conn:
        items = [
            dict(row)
            for row in conn.execute(
                "SELECT id,scene_id,stash_id FROM items WHERE job_id=? AND status='pending' AND stash_id!='' ORDER BY id",
                (job_id,),
            )
        ]
    if not items:
        return 0
    groups: dict[str, list[dict[str, Any]]] = {}
    primary_ids: dict[str, str] = {}
    try:
        if not canonical_path or not os.path.exists(canonical_path):
            raise OSError("canonical database is not built")
        canonical = sqlite3.connect("file:" + os.path.abspath(canonical_path) + "?mode=ro", uri=True)
        for item in items:
            row = canonical.execute(
                "SELECT canonical_id FROM canonical_members WHERE provider='StashDB' AND id=?",
                (item["stash_id"],),
            ).fetchone()
            canonical_id = row[0] if row else "stashdb:" + item["stash_id"]
            groups.setdefault(canonical_id, []).append(item)
            if canonical_id not in primary_ids:
                primary = canonical.execute(
                    "SELECT primary_id FROM canonical_films WHERE canonical_id=?", (canonical_id,)
                ).fetchone()
                primary_ids[canonical_id] = primary[0] if primary else ""
        canonical.close()
    except (sqlite3.Error, OSError):
        groups = {}
        for item in items:
            groups.setdefault("stashdb:" + item["stash_id"], []).append(item)
        primary_ids = {}

    duplicate_count = 0
    for canonical_id, group in groups.items():
        primary_id = primary_ids.get(canonical_id) or ""
        representative = next((item for item in group if item["stash_id"] == primary_id), group[0])
        with db_lock, db_connect() as conn:
            for item in group:
                if item["id"] == representative["id"]:
                    conn.execute("UPDATE items SET canonical_id=? WHERE id=?", (canonical_id, item["id"]))
                    continue
                conn.execute(
                    """UPDATE items SET canonical_id=?,duplicate_of_scene_id=?,status='skipped',
                        message=? WHERE id=? AND status='pending'""",
                    (
                        canonical_id,
                        representative["scene_id"],
                        "同一影片版本，已并入 Stash 场景 " + representative["scene_id"],
                        item["id"],
                    ),
                )
                duplicate_count += 1
    return duplicate_count


def m3u8_source(scene):
    source_id = av123_scene_id(scene)
    source_url = av123_url(scene.get("urls"))
    if not source_id and source_url:
        match = re.search(r"/cn/v/([A-Za-z0-9._-]+)(?:[?#/]|$)", source_url, re.I)
        source_id = match.group(1) if match else ""
    if not source_id or not re.fullmatch(r"[A-Za-z0-9._-]+", source_id):
        return "", ""
    return source_id, "https://123av.com/cn/v/" + source_id


def preview_m3u8_job(job_id):
    if current_phase(job_id) in {"paused", "cancelled"}:
        return
    with db_lock, db_connect() as conn:
        conn.execute(
            "UPDATE items SET status='pending',message='等待继续解析 M3U8',updated_at=? "
            "WHERE job_id=? AND status='previewing'",
            (time.time(), job_id),
        )
    job = job_snapshot(job_id)
    if not job:
        return
    refresh_preview_progress(job_id)
    update_active_job(job_id, phase="collecting", error="")
    if not job["collected"]:
        cfg = stash115_config.get_config()
        max_cap = (
            int(cfg["workers"]["max_filter_batch_size"])
            if job["kind"] in {"filter", "performer", "studio", "tag", "group"}
            else None
        )
        abort_fn = lambda: current_phase(job_id) in {"paused", "cancelled"}
        if job["kind"] in {"filter", "selection"}:
            scenes, total = collect_scenes(
                job["kind"],
                job["entity_id"],
                json.loads(job["filter_json"] or "{}"),
                max_scenes=max_cap,
                should_abort=abort_fn,
            )
        else:
            scenes, total = collect_scenes(
                job["kind"],
                job["entity_id"],
                max_scenes=max_cap,
                should_abort=abort_fn,
            )
        if abort_fn():
            return
        for offset in range(0, len(scenes), ITEM_INSERT_CHUNK_SIZE):
            if abort_fn():
                return
            chunk = scenes[offset:offset + ITEM_INSERT_CHUNK_SIZE]
            now = time.time()
            with db_lock, db_connect() as conn:
                for scene in chunk:
                    source_id, source_url = m3u8_source(scene)
                    conn.execute(
                        """INSERT OR IGNORE INTO items
                        (job_id,scene_id,stash_id,vid,url,code,title,status,message,metadata_json,updated_at)
                        VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
                        (
                            job_id,
                            scene["id"],
                            "",
                            "123av:" + source_id if source_id else "",
                            source_url,
                            scene.get("code") or "",
                            scene.get("title") or "",
                            "pending" if source_id else "skipped",
                            "" if source_id else "没有可用的 123av 播放来源",
                            json.dumps(scene, ensure_ascii=False),
                            now,
                        ),
                    )
        if abort_fn():
            return
        with db_lock, db_connect() as conn:
            conn.execute(
                "UPDATE jobs SET collected=1,total=?,updated_at=? WHERE id=? AND phase NOT IN ('paused','cancelled')",
                (total, time.time(), job_id),
            )
        refresh_preview_progress(job_id)
    if current_phase(job_id) in {"paused", "cancelled"}:
        return
    update_active_job(job_id, phase="preview")
    while True:
        if current_phase(job_id) in {"paused", "cancelled"}:
            return
        with db_lock, db_connect() as conn:
            item = conn.execute(
                "SELECT * FROM items WHERE job_id=? AND status='pending' ORDER BY id LIMIT 1", (job_id,)
            ).fetchone()
        if not item:
            break
        update_item(item["id"], status="previewing", message="正在解析 123av M3U8")
        try:
            proxy_url = stash115_config.get_config()["network"]["proxy_url"]
            playback = resolve_av123_playback(item["scene_id"])
            candidates = []
            errors = []
            for episode in playback.get("episodes") or []:
                embed_url = str(episode.get("url") or "")
                if not embed_url:
                    continue
                try:
                    resolved = m3u8_stream_mod.resolve_stream(embed_url, proxy=proxy_url)
                    candidates.append({
                        "source": "123av",
                        "name": str(episode.get("name") or episode.get("number") or "视频"),
                        "episode": int(episode.get("number") or len(candidates) + 1),
                        "url": embed_url,
                        "stream": resolved["stream_url"],
                    })
                except Exception as exc:
                    errors.append(f"第{episode.get('number') or len(errors) + 1}集: {type(exc).__name__}: {exc}")
            if not candidates:
                raise RuntimeError("; ".join(errors)[:1000] or "123av 没有可下载的 M3U8")
            message = f"123av M3U8 已解析 {len(candidates)} 个视频流"
            if errors:
                message += "；部分失败: " + "; ".join(errors)[:600]
            update_item(
                item["id"],
                status="ready",
                message=message,
                candidates_json=json.dumps(candidates, ensure_ascii=False),
                selected_hash=candidate_selection_key(candidates[0]),
                stream_url=candidates[0]["stream"],
                stream_page=candidates[0]["url"],
                url=playback.get("source_url") or item["url"],
            )
        except Exception as exc:
            update_item(item["id"], status="failed", message=(type(exc).__name__ + ": " + str(exc))[:1000])
        refresh_preview_progress(job_id)
    finish_job(job_id, phase="ready", operation="preview")


def apply_m3u8_job(job_id):
    cfg = stash115_config.get_config()
    if cfg["workers"]["shadow_readonly"]:
        update_active_job(job_id, phase="failed", error="影子只读模式下已拦截 M3U8 下载")
        return
    if current_phase(job_id) in {"paused", "cancelled"}:
        return
    m3u8_root = cfg["paths"]["m3u8_output_dir"]
    m3u8_label = cfg["paths"]["m3u8_display_label"]
    proxy_url = cfg["network"]["proxy_url"]
    timeout_sec = cfg["network"]["m3u8_download_timeout"]

    with db_lock, db_connect() as conn:
        already_processed = conn.execute(
            "SELECT count(*) FROM items WHERE job_id=? AND status IN ('success','failed','skipped','cancelled')",
            (job_id,),
        ).fetchone()[0]
    update_active_job(job_id, phase="running", processed=already_processed, error="")
    with db_lock, db_connect() as conn:
        ids = [row[0] for row in conn.execute("SELECT id FROM items WHERE job_id=? AND status='ready' ORDER BY id", (job_id,))]
    os.makedirs(m3u8_root, mode=0o755, exist_ok=True)
    for item_id in ids:
        if current_phase(job_id) in {"paused", "cancelled"}:
            return
        with db_lock, db_connect() as conn:
            item = conn.execute("SELECT * FROM items WHERE id=?", (item_id,)).fetchone()
        if not item or item["status"] != "ready":
            continue
        update_item(item_id, status="transferring", message="正在抓取 M3U8 并保存为 MP4；不触发刮削")
        try:
            candidates = json.loads(item["candidates_json"] or "[]")
            if not isinstance(candidates, list) or not candidates:
                raise RuntimeError("没有已解析的 M3U8 视频流")
            selected = candidates_for_item(item)
            candidate = selected[0]
            destination = m3u8_stream_mod.output_path(
                m3u8_root, item["code"], item["title"], item["scene_id"], episode=1, episode_count=1
            )

            def report_progress(snapshot):
                progress = {
                    "downloaded_bytes": int((snapshot or {}).get("downloaded_bytes") or 0),
                    "elapsed_seconds": float((snapshot or {}).get("elapsed_seconds") or 0),
                    "candidate_name": str(candidate.get("name") or candidate.get("episode") or "视频"),
                    "candidate_count": len(candidates),
                    "updated_at": time.time(),
                }
                update_item(item_id, progress_json=json.dumps(progress, ensure_ascii=False))

            result = m3u8_stream_mod.download_stream(
                candidate["stream"],
                destination,
                candidate.get("url") or item["stream_page"],
                proxy=proxy_url,
                timeout=timeout_sec,
                progress_callback=report_progress,
            )
            outputs = [result["path"]]
            total_bytes = int(result.get("bytes") or 0)
            update_item(
                item_id,
                status="success",
                message=f"已保存选中的 M3U8 视频到 {m3u8_label}",
                output_path="\n".join(outputs),
                progress_json=json.dumps(
                    {
                        "downloaded_bytes": total_bytes,
                        "elapsed_seconds": float(result.get("elapsed_seconds") or 0),
                        "candidate_name": str(candidate.get("name") or candidate.get("episode") or "视频"),
                        "candidate_count": len(candidates),
                        "updated_at": time.time(),
                    },
                    ensure_ascii=False,
                ),
                log=json.dumps(
                    {"outputs": outputs, "bytes": total_bytes, "selection_key": candidate_selection_key(candidate)},
                    ensure_ascii=False,
                )[-12000:],
            )
        except Exception as exc:
            update_item(item_id, status="failed", message=(type(exc).__name__ + ": " + str(exc))[:1000])
        with db_lock, db_connect() as conn:
            conn.execute("UPDATE jobs SET processed=processed+1,updated_at=? WHERE id=?", (time.time(), job_id))
    finish_job(job_id, phase="completed", operation="apply")


def preview_job(job_id):
    if current_phase(job_id) in {"paused", "cancelled"}:
        return
    with db_lock, db_connect() as conn:
        conn.execute(
            "UPDATE items SET status='pending',message='等待继续解析',updated_at=? "
            "WHERE job_id=? AND status='previewing'",
            (time.time(), job_id),
        )
    job = job_snapshot(job_id)
    if not job:
        return
    refresh_preview_progress(job_id)
    update_active_job(job_id, phase="collecting", error="")
    if not job["collected"]:
        cfg = stash115_config.get_config()
        max_cap = (
            int(cfg["workers"]["max_filter_batch_size"])
            if job["kind"] in {"filter", "performer", "studio", "tag", "group"}
            else None
        )
        abort_fn = lambda: current_phase(job_id) in {"paused", "cancelled"}
        if job["kind"] in {"filter", "selection"}:
            scenes, total = collect_scenes(
                job["kind"],
                job["entity_id"],
                json.loads(job["filter_json"] or "{}"),
                max_scenes=max_cap,
                should_abort=abort_fn,
            )
        else:
            scenes, total = collect_scenes(
                job["kind"],
                job["entity_id"],
                max_scenes=max_cap,
                should_abort=abort_fn,
            )
        if abort_fn():
            return
        if job["kind"] in TRANSFER_SKIP_MARKED_KINDS:
            marked = transfer_marked_scene_ids(scene["id"] for scene in scenes)
            if marked:
                scenes = [scene for scene in scenes if str(scene["id"]) not in marked]
                total = len(scenes)
        for offset in range(0, len(scenes), ITEM_INSERT_CHUNK_SIZE):
            if abort_fn():
                return
            chunk = scenes[offset:offset + ITEM_INSERT_CHUNK_SIZE]
            now = time.time()
            with db_lock, db_connect() as conn:
                for scene in chunk:
                    old_javdb_url = javdb_url(scene.get("urls"))
                    stash_id = western_resolver.scene_stashdb_id(scene)
                    source_123av = av123_scene_id(scene)
                    source_123av_url = av123_url(scene.get("urls"))
                    url = (
                        "stashbox://stashdb/" + stash_id
                        if stash_id
                        else source_123av_url
                        if source_123av
                        else old_javdb_url
                    )
                    vid = (
                        "stashdb:" + stash_id
                        if stash_id
                        else "123av:" + source_123av
                        if source_123av
                        else (url.lower() if url else "")
                    )
                    conn.execute(
                        """INSERT OR IGNORE INTO items
                        (job_id,scene_id,stash_id,vid,url,code,title,status,message,metadata_json,updated_at)
                        VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
                        (
                            job_id,
                            scene["id"],
                            stash_id,
                            vid,
                            url,
                            scene.get("code") or "",
                            scene.get("title") or "",
                            "pending" if url else "skipped",
                            "" if url else "无 JavDB 链接或 StashDB ID",
                            json.dumps(scene, ensure_ascii=False),
                            now,
                        ),
                    )
        if abort_fn():
            return
        with db_lock, db_connect() as conn:
            conn.execute(
                "UPDATE jobs SET collected=1,total=?,updated_at=? WHERE id=? AND phase NOT IN ('paused','cancelled')",
                (total, time.time(), job_id),
            )
        deduplicate_job_items(job_id)
        refresh_preview_progress(job_id)
    if current_phase(job_id) in {"paused", "cancelled"}:
        return
    job = job_snapshot(job_id) or job
    _, my_queue_priority = _job_queue_and_priority(job)
    magnet_priority = _job_magnet_priority(job)
    processed_in_slice = 0
    update_active_job(job_id, phase="preview")
    while True:
        if current_phase(job_id) in {"paused", "cancelled"}:
            return
        with db_lock, db_connect() as conn:
            item = conn.execute(
                "SELECT * FROM items WHERE job_id=? AND status='pending' ORDER BY id LIMIT 1", (job_id,)
            ).fetchone()
        if not item:
            break
        update_item(item["id"], status="previewing", message="正在解析磁链")
        try:
            cfg = stash115_config.get_config()
            stashbox_db = cfg["paths"]["external_dbs"]["stashbox_db"]
            metadata = json.loads(item["metadata_json"] or "{}")
            old_javdb_url = javdb_url(metadata.get("urls"))
            if not old_javdb_url and str(item["url"]).startswith("http"):
                old_javdb_url = javdb_url([item["url"]])
            record = None
            if item["stash_id"]:
                try:
                    record = western_resolver.resolve_stashbox(item["stash_id"], stashbox_db)
                    if not record.get("candidates") and old_javdb_url:
                        record = None
                except Exception:
                    if not old_javdb_url and not av123_scene_id(metadata):
                        raise
            if record is None:
                source_123av = av123_scene_id(metadata)
                if not source_123av and str(item["vid"]).startswith("123av:"):
                    source_123av = str(item["vid"])[6:]
                if source_123av:
                    source_record = dict(metadata)
                    source_record.update({
                        "provider": "123av",
                        "id": source_123av,
                        "url": item["url"],
                        "code": item["code"],
                        "title": item["title"],
                        "category": japanese_category(metadata),
                    })
                    record = lookup_japanese_magnets(source_record, priority=magnet_priority)
                    record.update({
                        "provider": "123av",
                        "id": source_123av,
                        "vid": item["vid"],
                        "url": item["url"],
                    })
                else:
                    if not old_javdb_url:
                        raise RuntimeError("没有可用的 StashDB、123av 或 JavDB 解析路径")
                    record = western_resolver.resolve_javdb_western_readonly(
                        old_javdb_url, cfg["paths"]["external_dbs"]["javdb_western_db"]
                    )
            candidates = record.get("candidates") or []
            if record.get("detail_status") == "index_pending":
                status = "index_pending"
                message = "本地索引未收录，已登记后台补全"
            else:
                status = "ready" if candidates else "failed"
                message = (
                    "来源=" + str(record.get("source"))
                    if candidates
                    else (str(record.get("detail_status")) + " " + str(record.get("detail_error") or ""))
                )
            update_item(
                item["id"],
                status=status,
                message=message.strip(),
                code=record.get("code") or item["code"],
                title=record.get("title") or item["title"],
                url=record.get("url") or item["url"],
                vid=(record.get("vid") or item["vid"]),
                candidates_json=json.dumps(candidates, ensure_ascii=False),
            )
        except Exception as exc:
            update_item(item["id"], status="failed", message=(type(exc).__name__ + ": " + str(exc))[:1000])
        refresh_preview_progress(job_id)
        processed_in_slice += 1
        if job["kind"] != "scene" and processed_in_slice >= max(1, int(PREVIEW_YIELD_SLICE)):
            processed_in_slice = 0
            if _batch_queue_has_higher_priority(my_queue_priority):
                with db_lock, db_connect(readonly=True) as conn:
                    more_pending = conn.execute(
                        "SELECT 1 FROM items WHERE job_id=? AND status='pending' LIMIT 1",
                        (job_id,),
                    ).fetchone()
                if more_pending is not None:
                    update_active_job(job_id, phase="queued")
                    if current_phase(job_id) == "queued":
                        enqueue_job(job_id)
                    return
    finish_job(job_id, phase="ready", operation="preview")


def transfer_stashbox_item(item, to_folder: str, stashbox_db: str):
    metadata = json.loads(item["metadata_json"] or "{}")
    record = dict(metadata)
    record.update({
        "provider": "StashDB",
        "id": item["stash_id"],
        "vid": item["vid"] or "stashdb:" + item["stash_id"],
        "url": item["url"],
        "code": item["code"],
        "title": item["title"],
        "publish": metadata.get("date") or "",
        "candidates": candidates_for_item(item),
    })
    return western_resolver.transfer_western_record(
        record, to_folder=to_folder, apply=True, db_path=stashbox_db, no_retry=True
    )


def transfer_123av_item(item, to_folder: str, japanese_db: str):
    metadata = json.loads(item["metadata_json"] or "{}")
    source_id = av123_scene_id(metadata)
    if not source_id and str(item["vid"]).startswith("123av:"):
        source_id = str(item["vid"])[6:]
    if not source_id:
        raise ValueError("123av source id is missing")
    record = dict(metadata)
    record.update({
        "provider": "123av",
        "id": source_id,
        "vid": item["vid"],
        "url": item["url"],
        "code": item["code"],
        "title": item["title"],
        "publish": metadata.get("date") or "",
        "category": japanese_category(metadata),
        "candidates": candidates_for_item(item),
    })
    return japanese_mod.transfer_record(
        record, to_folder=to_folder, apply=True, db_path=japanese_db, no_retry=True
    )


def transfer_javdb_item(item, to_folder: str, javdb_db: str):
    metadata = json.loads(item["metadata_json"] or "{}")
    record = dict(metadata)
    record.update({
        "provider": "JavDB",
        "id": item["vid"] or item["url"],
        "vid": item["vid"],
        "url": item["url"],
        "code": item["code"],
        "title": item["title"],
        "candidates": candidates_for_item(item),
    })
    return western_resolver.transfer_western_record(
        record, to_folder=to_folder, apply=True, db_path=javdb_db, no_retry=True
    )


def apply_job(job_id):
    cfg = stash115_config.get_config()
    if cfg["workers"]["shadow_readonly"]:
        update_active_job(job_id, phase="failed", error="影子只读模式下已拦截 115 转存提交")
        return
    if not cfg["cd2"]["enabled"]:
        update_active_job(job_id, phase="failed", error="CloudDrive2 模块已在系统设置中禁用")
        return
    to_folder = stash115_config.derive_paths(cfg)["cd2_offline_target"]
    if not to_folder:
        update_active_job(job_id, phase="failed", error="未配置 CD2 云盘根目录 (cloud_root)，请先在系统设置中探测选择")
        return

    if current_phase(job_id) in {"paused", "cancelled"}:
        return
    job = job_snapshot(job_id)
    if not job:
        return
    with db_lock, db_connect() as conn:
        ready_rows = conn.execute(
            "SELECT id,scene_id FROM items WHERE job_id=? AND status='ready' ORDER BY id", (job_id,)
        ).fetchall()
    marked = set()
    if job["kind"] in TRANSFER_SKIP_MARKED_KINDS and ready_rows:
        marked = transfer_marked_scene_ids(row["scene_id"] for row in ready_rows)
    with db_lock, db_connect() as conn:
        now = time.time()
        for row in ready_rows:
            if str(row["scene_id"]) in marked:
                conn.execute(
                    "UPDATE items SET status='skipped',message='已有状态标记，已自动跳过',updated_at=? WHERE id=?",
                    (now, row["id"]),
                )
        already_processed = conn.execute(
            "SELECT count(*) FROM items WHERE job_id=? AND status IN ('success','failed','skipped','cancelled')",
            (job_id,),
        ).fetchone()[0]
    update_active_job(job_id, phase="running", processed=already_processed, error="")
    ids = [row["id"] for row in ready_rows if str(row["scene_id"]) not in marked]
    ext_dbs = cfg["paths"]["external_dbs"]
    is_scene_job = job["kind"] == "scene"

    global scene_apply_waiting
    if is_scene_job and ids:
        with apply_wait_lock:
            scene_apply_waiting += 1
            batch_apply_resume_event.clear()

    try:
        for item_id in ids:
            if current_phase(job_id) in {"paused", "cancelled"}:
                return
            if not is_scene_job:
                while not batch_apply_resume_event.wait(timeout=0.5):
                    if current_phase(job_id) in {"paused", "cancelled"}:
                        return
                if current_phase(job_id) in {"paused", "cancelled"}:
                    return
            with apply_lock:
                if current_phase(job_id) in {"paused", "cancelled"}:
                    return
                with db_lock, db_connect() as conn:
                    item = conn.execute("SELECT * FROM items WHERE id=?", (item_id,)).fetchone()
                    if not item or item["status"] != "ready":
                        continue
                    dup_job = conn.execute(
                        "SELECT items.job_id FROM items JOIN jobs ON jobs.id=items.job_id "
                        "WHERE items.scene_id=? AND items.status='success' AND items.job_id<>? AND jobs.mode='115' "
                        "LIMIT 1",
                        (str(item["scene_id"]), job_id),
                    ).fetchone()
                if dup_job is not None:
                    update_item(
                        item_id,
                        status="skipped",
                        message="其他队列已完成转存，自动跳过防重",
                    )
                    with db_lock, db_connect() as conn:
                        conn.execute(
                            "UPDATE jobs SET processed=processed+1,updated_at=? WHERE id=?",
                            (time.time(), job_id),
                        )
                    continue
                update_item(item_id, status="transferring", message="正在单次提交 115；不等待、不重试")
                outcome = None
                try:
                    if str(item["url"]).startswith("stashbox://stashdb/"):
                        outcome = transfer_stashbox_item(item, to_folder, ext_dbs["stashbox_db"])
                    elif str(item["vid"]).startswith("123av:"):
                        outcome = transfer_123av_item(item, to_folder, ext_dbs["japanese_db"])
                    else:
                        outcome = transfer_javdb_item(item, to_folder, ext_dbs["javdb_western_db"])
                    success = outcome.get("outcome") == "success"
                    reason = stash115_config.redact_sensitive_text(outcome.get("reason") or "")
                    safe_log = stash115_config.redact_sensitive_text(json.dumps(outcome, ensure_ascii=False))[-12000:]
                    update_item(
                        item_id,
                        status="success" if success else "failed",
                        message="已提交 115（单次提交，未等待核验）"
                        if success
                        else "转存结果=" + str(outcome.get("outcome")) + " " + reason,
                        log=safe_log,
                    )
                    if success:
                        try:
                            enqueue_postprocess(item, outcome)
                        except Exception:
                            app.logger.exception("postprocess enqueue failed after successful transfer: %s", item["scene_id"])
                            update_item(
                                item_id,
                                message="已提交 115（单次提交，未等待核验）；自动后处理排队失败，请查看服务日志",
                            )
                        queue_library_mark(item["scene_id"])
                except Exception as exc:
                    err_text = stash115_config.redact_sensitive_text(f"{type(exc).__name__}: {exc}")[:1000]
                    update_item(item_id, status="failed", message=err_text)
                with db_lock, db_connect() as conn:
                    conn.execute("UPDATE jobs SET processed=processed+1,updated_at=? WHERE id=?", (time.time(), job_id))
    finally:
        if is_scene_job and ids:
            with apply_wait_lock:
                scene_apply_waiting = max(0, scene_apply_waiting - 1)
            _refresh_batch_apply_gate()
    finish_job(job_id, phase="completed", operation="apply")


def _consume_priority_queue(
    work_q: queue.PriorityQueue[tuple[int, int, str]],
    *,
    expected_mode: str,
    scene_only: bool | None = None,
) -> None:
    global scene_apply_waiting
    while True:
        _prio, _seq, job_id = work_q.get()
        acquired = False
        should_requeue = False
        held_scene_apply = bool(scene_only is True and _prio == 0)
        if held_scene_apply:
            with apply_wait_lock:
                scene_apply_waiting += 1
                batch_apply_resume_event.clear()
        try:
            with queue_state_lock:
                queued_job_ids.discard(job_id)
                if job_id in in_flight_job_ids:
                    pending_requeue_job_ids.add(job_id)
                    continue
                in_flight_job_ids.add(job_id)
                acquired = True
            job = job_snapshot(job_id)
            if not job or job["phase"] != "queued":
                continue
            job_mode = str(job.get("mode") or "115")
            if job_mode != expected_mode:
                continue
            if scene_only is True and job["kind"] != "scene":
                continue
            if scene_only is False and job["kind"] == "scene":
                continue
            if expected_mode == "m3u8":
                if job["operation"] == "apply":
                    apply_m3u8_job(job_id)
                else:
                    preview_m3u8_job(job_id)
            else:
                if job["operation"] == "apply":
                    apply_job(job_id)
                else:
                    preview_job(job_id)
        except Exception as exc:
            update_active_job(job_id, phase="failed", error=(type(exc).__name__ + ": " + str(exc))[:1000])
        finally:
            if acquired:
                with queue_state_lock:
                    in_flight_job_ids.discard(job_id)
                    if job_id in pending_requeue_job_ids:
                        pending_requeue_job_ids.discard(job_id)
                        should_requeue = True
            if held_scene_apply:
                with apply_wait_lock:
                    scene_apply_waiting = max(0, scene_apply_waiting - 1)
                _refresh_batch_apply_gate()
            work_q.task_done()
            if should_requeue and current_phase(job_id) == "queued":
                enqueue_job(job_id)


def scene_worker():
    _consume_priority_queue(scene_work_queue, expected_mode="115", scene_only=True)


def worker():
    _consume_priority_queue(batch_work_queue, expected_mode="115", scene_only=False)


def m3u8_worker():
    _consume_priority_queue(m3u8_queue, expected_mode="m3u8", scene_only=None)


def tasks_snapshot():
    active_phases = {"collecting", "preview", "applying", "running", "downloading"}
    with db_lock, db_connect(readonly=True) as conn:
        jobs = [
            dict(row)
            for row in conn.execute(
                """SELECT id,kind,entity_id,mode,operation,filter_json,phase,total,processed,error,
                          created_at,updated_at
                   FROM jobs
                   ORDER BY
                     CASE
                       WHEN phase IN ('running','applying','downloading') THEN 0
                       WHEN phase IN ('collecting','preview') THEN 1
                       WHEN phase = 'queued' THEN 2
                       WHEN phase = 'ready' THEN 3
                       WHEN phase = 'paused' THEN 4
                       ELSE 5
                     END ASC,
                     CASE WHEN phase = 'queued' AND operation = 'apply' THEN 0
                          WHEN phase = 'queued' AND kind = 'scene' THEN 1
                          ELSE 2 END ASC,
                     CASE WHEN phase IN ('running','applying','downloading','collecting','preview','queued')
                          THEN created_at END ASC,
                     created_at DESC,
                     id DESC
                   LIMIT 50"""
            )
        ]
        counts: dict[str, dict[str, int]] = {}
        if jobs:
            placeholders = ",".join("?" for _ in jobs)
            rows = conn.execute(
                "SELECT job_id,status,count(*) AS count FROM items WHERE job_id IN ("
                + placeholders
                + ") GROUP BY job_id,status",
                [job["id"] for job in jobs],
            )
            for row in rows:
                counts.setdefault(row["job_id"], {})[row["status"]] = row["count"]
        for job in jobs:
            raw_filter_json = str(job.pop("filter_json", "{}") or "{}")
            job["counts"] = counts.get(job["id"], {})
            job["filter_summary"] = summarize_job_filter(
                str(job.get("kind") or ""), raw_filter_json, total=int(job.get("total") or 0)
            )
            job["fast_lane"] = bool(job.get("kind") == "scene")

        postprocess = [
            dict(row)
            for row in conn.execute(
                """SELECT id,item_id,scene_id,processing_kind,code,title,selected_name,status,phase,
                          error,created_at,updated_at,started_at,finished_at,eligible_at
                   FROM postprocess_jobs
                   ORDER BY
                     CASE status
                       WHEN 'processing' THEN 0
                       WHEN 'waiting' THEN 1
                       WHEN 'failed' THEN 2
                       ELSE 3
                     END ASC,
                     created_at DESC,
                     id DESC
                   LIMIT 50"""
            )
        ]
        request_counts = {
            row["status"]: row["count"]
            for row in conn.execute("SELECT status,count(*) AS count FROM magnet_requests GROUP BY status")
        }
        source_counts = {
            row["source"]: row["count"]
            for row in conn.execute("SELECT source,count(*) AS count FROM magnet_index GROUP BY source")
        }
        indexed_codes = conn.execute("SELECT count(DISTINCT code) FROM magnet_index").fetchone()[0]
        prefetch = conn.execute(
            "SELECT last_rowid,updated_at FROM magnet_prefetch_state WHERE id='japanese-scenes'"
        ).fetchone()
        current = conn.execute(
            "SELECT code,attempts,updated_at FROM magnet_requests WHERE status='resolving' "
            "ORDER BY updated_at DESC LIMIT 1"
        ).fetchone()
        recent_errors = [
            dict(row)
            for row in conn.execute(
                "SELECT code,error,updated_at FROM magnet_requests WHERE status='source_error' "
                "AND error!='' ORDER BY updated_at DESC LIMIT 5"
            )
        ]

    total_codes = 0
    total_error = ""
    japanese_db = stash115_config.get_config()["paths"]["external_dbs"]["japanese_db"]
    if japanese_db and os.path.isfile(japanese_db):
        try:
            japanese = sqlite3.connect("file:" + os.path.abspath(japanese_db) + "?mode=ro", uri=True, timeout=5)
            try:
                total_codes = japanese.execute("SELECT count(*) FROM scenes").fetchone()[0]
            finally:
                japanese.close()
        except (OSError, sqlite3.Error) as exc:
            total_error = (type(exc).__name__ + ": " + str(exc))[:300]

    completed_codes = sum(request_counts.get(s, 0) for s in ("ready", "no_magnet", "source_error"))
    magnet = {
        "total_codes": total_codes,
        "completed_codes": completed_codes,
        "cursor_codes": int(prefetch["last_rowid"]) if prefetch else 0,
        "prefetch_updated_at": float(prefetch["updated_at"]) if prefetch else 0,
        "progress": round(completed_codes * 100 / total_codes, 2) if total_codes else 0,
        "queued": request_counts.get("queued", 0),
        "running": request_counts.get("resolving", 0),
        "ready": request_counts.get("ready", 0),
        "no_magnet": request_counts.get("no_magnet", 0),
        "failed": request_counts.get("source_error", 0),
        "indexed_codes": indexed_codes,
        "magnets": sum(source_counts.values()),
        "sources": source_counts,
        "current": dict(current) if current else None,
        "recent_errors": recent_errors,
        "total_error": total_error,
    }
    summary = {
        "active_jobs": sum(job["phase"] in active_phases for job in jobs),
        "queued_jobs": sum(job["phase"] == "queued" for job in jobs),
        "waiting_jobs": sum(job["phase"] in {"ready", "paused"} for job in jobs),
        "failed_jobs": sum(job["phase"] == "failed" for job in jobs),
        "active_postprocess": sum(job["status"] == "processing" for job in postprocess),
        "waiting_postprocess": sum(job["status"] == "waiting" for job in postprocess),
        "failed_postprocess": sum(job["status"] == "failed" for job in postprocess),
    }
    return {
        "ok": True,
        "generated_at": time.time(),
        "summary": summary,
        "magnet": magnet,
        "jobs": jobs,
        "postprocess": postprocess,
    }


@app.get("/api/tasks")
def list_tasks():
    return jsonify(tasks_snapshot())


@app.get("/api/scenes/<scene_id>/av123-playback")
def av123_playback(scene_id):
    try:
        result = resolve_av123_playback(scene_id)
    except ValueError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 404
    except Exception as exc:
        return jsonify({"ok": False, "error": (type(exc).__name__ + ": " + str(exc))[:500]}), 502
    return jsonify({"ok": True, "playback": result})


@app.get("/api/scenes/<scene_id>/missav-playback")
def missav_playback(scene_id):
    try:
        playback = missav_playback_for_scene(scene_id)
    except ValueError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 404
    except Exception as exc:
        return jsonify({"ok": False, "error": (type(exc).__name__ + ": " + str(exc))[:500]}), 502
    return jsonify({
        "ok": True,
        "playback": {
            "code": playback.code,
            "dvd_id": playback.dvd_id,
            "page_url": playback.page_url,
            "title": playback.title,
            "poster_url": playback.poster_url,
            "manifest_url": playback.master_url,
            "client_direct": True,
        },
    })


@app.get("/api/scenes/<scene_id>/western-playback")
def western_playback(scene_id):
    try:
        playback = western_playback_for_scene(scene_id, force=request.args.get("refresh") == "1")
    except ValueError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 404
    except Exception as exc:
        return jsonify({"ok": False, "error": (type(exc).__name__ + ": " + str(exc))[:500]}), 502
    return jsonify({"ok": True, "playback": playback})


def _build_missav_extension_for_request(base_zip_path: str) -> io.BytesIO | None:
    """Dynamically inject caller scheme/hostname into clean extension bundle when valid."""
    xfp = str(request.headers.get("X-Forwarded-Proto") or "").split(",", 1)[0].strip().lower()
    scheme = xfp if xfp in {"http", "https"} else (request.scheme.lower() if request.scheme.lower() in {"http", "https"} else "http")
    raw_host = (
        str(request.headers.get("X-Forwarded-Host") or "").split(",", 1)[0].strip()
        or str(request.headers.get("Host") or "").strip()
    )
    if not raw_host:
        return None
    try:
        hostname = (urlsplit(f"{scheme}://{raw_host}").hostname or "").strip().lower()
    except ValueError:
        return None
    if not hostname or not re.fullmatch(r"[a-z0-9.-]+", hostname):
        return None

    buf = io.BytesIO()
    with zipfile.ZipFile(base_zip_path, "r") as src_zf, zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as dst_zf:
        for info in src_zf.infolist():
            raw_bytes = src_zf.read(info.filename)
            if info.filename == "manifest.json":
                manifest = json.loads(raw_bytes.decode("utf-8"))
                perms = list(manifest.get("host_permissions") or [])
                origin_pattern = f"{scheme}://{hostname}/*"
                if origin_pattern not in perms:
                    perms.append(origin_pattern)
                manifest["host_permissions"] = perms
                raw_bytes = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
            elif info.filename == "rules.json":
                rules = json.loads(raw_bytes.decode("utf-8"))
                for rule in rules:
                    cond = rule.get("condition")
                    if isinstance(cond, dict):
                        cond["initiatorDomains"] = [hostname]
                raw_bytes = (json.dumps(rules, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
            zi = zipfile.ZipInfo(filename=info.filename, date_time=(2026, 1, 1, 0, 0, 0))
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.create_system = 3
            zi.external_attr = 0o100644 << 16
            zi.extra = b""
            zi.comment = b""
            dst_zf.writestr(zi, raw_bytes)
    buf.seek(0)
    return buf


@app.get("/av123/missav-direct-extension.zip")
def missav_direct_extension():
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "stash-missav-direct-extension.zip")
    if not os.path.isfile(path):
        return jsonify({"ok": False, "error": "client direct extension is not installed"}), 404
    dynamic_buf = _build_missav_extension_for_request(path)
    if dynamic_buf is not None:
        resp = send_file(
            dynamic_buf,
            mimetype="application/zip",
            as_attachment=True,
            download_name="stash-missav-direct-extension.zip",
            max_age=0,
        )
        resp.headers["Cache-Control"] = "no-store"
        return resp
    return send_file(path, mimetype="application/zip", as_attachment=True, conditional=True, max_age=3600)


@app.get("/av123/hls.min.js")
def hls_player_library():
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "hls.min.js")
    if not os.path.isfile(path):
        return jsonify({"ok": False, "error": "hls.js is not installed"}), 404
    return send_file(path, mimetype="application/javascript", conditional=True, max_age=86400)


def _subtitle_dir():
    return os.path.join(os.environ.get("STASH_115_STATE_DIR", "/app/state"), "subtitles")


def _subtitle_vtt_path(scene_id):
    sid = str(scene_id or "").strip()
    if not re.fullmatch(r"\d+", sid):
        return ""
    path = os.path.join(_subtitle_dir(), f"{sid}.zh.vtt")
    return path if os.path.isfile(path) else ""


@app.get("/api/scenes/<scene_id>/subtitles/zh.vtt")
def scene_subtitle_zh(scene_id):
    path = _subtitle_vtt_path(scene_id)
    if not path:
        return jsonify({"ok": False, "error": "subtitle not found"}), 404
    return send_file(path, mimetype="text/vtt", conditional=True, max_age=60)


def _subtitle_jobs_db_path():
    d = _subtitle_dir()
    os.makedirs(d, exist_ok=True)
    return os.path.join(d, "jobs.sqlite3")


def _subtitle_jobs_conn():
    import sqlite3 as _sqlite3
    conn = _sqlite3.connect(_subtitle_jobs_db_path(), timeout=15.0)
    conn.row_factory = _sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=15000")
    conn.execute(
        """CREATE TABLE IF NOT EXISTS subtitle_jobs (
            scene_id TEXT PRIMARY KEY,
            category TEXT NOT NULL DEFAULT 'western',
            priority INTEGER NOT NULL DEFAULT 10,
            status TEXT NOT NULL DEFAULT 'queued',
            phase TEXT NOT NULL DEFAULT '',
            source TEXT NOT NULL DEFAULT '',
            cues INTEGER NOT NULL DEFAULT 0,
            error TEXT NOT NULL DEFAULT '',
            manual INTEGER NOT NULL DEFAULT 0,
            day_completed TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL DEFAULT '',
            updated_at TEXT NOT NULL DEFAULT '',
            finished_at TEXT NOT NULL DEFAULT '',
            srt_115_path TEXT NOT NULL DEFAULT ''
        )"""
    )
    conn.commit()
    return conn


def _detect_scene_subtitle_category(scene_id):
    import sqlite3 as _sqlite3
    ro_path = os.environ.get("STASH_SQLITE_RO_PATH", "/stash-metadata/stash-go.sqlite")
    if os.path.isfile(ro_path):
        try:
            conn = _sqlite3.connect(f"file:{ro_path}?mode=ro", uri=True, timeout=5.0)
            row = conn.execute(
                "SELECT 1 FROM scene_stash_ids WHERE scene_id=? AND lower(endpoint) LIKE '%stashdb%' LIMIT 1",
                (int(scene_id),),
            ).fetchone()
            conn.close()
            if row:
                return "western"
        except Exception:
            pass
    return "japanese"


def _subtitle_today_str():
    return time.strftime("%Y-%m-%d")


def _subtitle_now_str():
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")


def _subtitle_daily_limit():
    ai = (stash115_config.get_config().get("ai_subtitle") or {})
    if ai.get("enabled"):
        try:
            return max(0, int(ai.get("daily_auto_limit") or 0))
        except (TypeError, ValueError):
            return 0
    try:
        return max(1, int(os.environ.get("SUBTITLE_DAILY_AUTO_LIMIT", "20")))
    except ValueError:
        return 20


def _build_subtitle_status(scene_id):
    sid = str(scene_id or "").strip()
    has_sub = bool(_subtitle_vtt_path(sid))
    job_dict = None
    queue_pos = 0
    daily_done = 0
    try:
        conn = _subtitle_jobs_conn()
        try:
            row = conn.execute("SELECT * FROM subtitle_jobs WHERE scene_id=?", (sid,)).fetchone()
            if row:
                job_dict = dict(row)
                if job_dict.get("status") == "queued":
                    pos_row = conn.execute(
                        "SELECT COUNT(*) AS cnt FROM subtitle_jobs WHERE status='queued' AND (priority > ? OR (priority = ? AND updated_at <= ?))",
                        (job_dict["priority"], job_dict["priority"], job_dict["updated_at"]),
                    ).fetchone()
                    queue_pos = int(pos_row["cnt"]) if pos_row else 1
            done_row = conn.execute(
                "SELECT COUNT(*) AS cnt FROM subtitle_jobs WHERE status='done' AND manual=0 AND day_completed=?",
                (_subtitle_today_str(),),
            ).fetchone()
            daily_done = int(done_row["cnt"]) if done_row else 0
        finally:
            conn.close()
    except Exception:
        pass
    return {
        "ok": True,
        "scene_id": sid,
        "has_subtitle": has_sub,
        "subtitle_url": f"/stash-115-api/api/scenes/{sid}/subtitles/zh.vtt" if has_sub else "",
        "job": job_dict,
        "queue_pos": queue_pos,
        "daily_done": daily_done,
        "daily_limit": _subtitle_daily_limit(),
    }


@app.get("/api/scenes/<scene_id>/subtitle-status")
def scene_subtitle_status(scene_id):
    sid = str(scene_id or "").strip()
    if not re.fullmatch(r"\d+", sid):
        return jsonify({"ok": False, "error": "invalid scene_id"}), 400
    return jsonify(_build_subtitle_status(sid))


@app.post("/api/scenes/<scene_id>/subtitle-translate")
def scene_subtitle_translate(scene_id):
    sid = str(scene_id or "").strip()
    if not re.fullmatch(r"\d+", sid):
        return jsonify({"ok": False, "error": "invalid scene_id"}), 400
    body = request.get_json(silent=True) or {}
    force = bool(body.get("force"))
    hint_cat = str(body.get("category") or "").strip().lower()
    if hint_cat not in ("western", "japanese"):
        hint_cat = _detect_scene_subtitle_category(sid)
    if _subtitle_vtt_path(sid) and not force:
        payload = _build_subtitle_status(sid)
        payload["already_done"] = True
        return jsonify(payload)
    now = _subtitle_now_str()
    conn = _subtitle_jobs_conn()
    try:
        row = conn.execute("SELECT status, updated_at FROM subtitle_jobs WHERE scene_id=?", (sid,)).fetchone()
        is_actively_running = False
        if row and row["status"] in ("extracting", "translating"):
            ai_enabled = bool((stash115_config.get_config().get("ai_subtitle") or {}).get("enabled"))
            if ai_enabled:
                is_actively_running = (subtitle_runner.get_active_scene_id() == sid)
            else:
                # External host worker: treat as stale if forced or untouched > 45 min
                is_actively_running = not force
                try:
                    upd_dt = datetime.datetime.fromisoformat(str(row["updated_at"] or ""))
                    now_dt = datetime.datetime.now(upd_dt.tzinfo)
                    if (now_dt - upd_dt).total_seconds() > 2700:
                        is_actively_running = False
                except Exception:
                    pass
        if is_actively_running:
            conn.execute(
                "UPDATE subtitle_jobs SET priority=100, manual=1, updated_at=? WHERE scene_id=?",
                (now, sid),
            )
        else:
            conn.execute(
                """INSERT INTO subtitle_jobs
                    (scene_id, category, priority, status, phase, source, cues, error, manual, day_completed, created_at, updated_at, finished_at, srt_115_path)
                VALUES (?, ?, 100, 'queued', '已插队，等待开始', '', 0, '', 1, '', ?, ?, '', '')
                ON CONFLICT(scene_id) DO UPDATE SET
                    category=excluded.category,
                    priority=100,
                    status='queued',
                    phase='已插队，等待开始',
                    error='',
                    manual=1,
                    updated_at=excluded.updated_at""",
                (sid, hint_cat, now, now),
            )
        conn.commit()
    finally:
        conn.close()
    return jsonify(_build_subtitle_status(sid))


@app.get("/av123/player/<scene_id>")
def av123_player(scene_id):
    western = request.args.get("western") == "1"
    if western:
        try:
            playback = western_playback_for_scene(scene_id)
        except ValueError as exc:
            return jsonify({"ok": False, "error": str(exc)}), 404
        except Exception as exc:
            return jsonify({"ok": False, "error": (type(exc).__name__ + ": " + str(exc))[:500]}), 502
        available_sources = [
            {
                "key": str(source.get("key") or ""),
                "label": str(source.get("label") or source.get("key") or ""),
                "kind": str(source.get("kind") or ""),
                "url": str(source.get("url") or ""),
                "page_url": str(source.get("page_url") or ""),
            }
            for source in playback.get("sources") or []
        ]
        result = {
            "scene_id": str(scene_id),
            "source_url": available_sources[0]["page_url"] if available_sources else "",
            "episodes": [],
            "scene_code": playback.get("scene_code") or "",
            "scene_title": playback.get("scene_title") or "",
            "client_direct": True,
        }
        note_text = "欧美来源 PornMz / FXPornHD 由浏览器直连；FXPornHD 为第三方嵌入播放器，可能含站点广告。"
        empty_message = json.dumps("没有找到可播放的欧美来源", ensure_ascii=False)
    else:
        try:
            result = resolve_av123_playback(scene_id)
        except ValueError as exc:
            try:
                scene = scene_playback_identity(scene_id)
            except ValueError:
                return jsonify({"ok": False, "error": str(exc)}), 404
            result = {
                "scene_id": str(scene_id),
                "source_url": "",
                "episodes": [],
                "scene_code": str(scene.get("code") or ""),
                "scene_title": str(scene.get("title") or ""),
                "client_direct": False,
            }
        except Exception as exc:
            return jsonify({"ok": False, "error": (type(exc).__name__ + ": " + str(exc))[:500]}), 502
        available_sources = []
        if result.get("source_url") and result.get("episodes"):
            available_sources.append({"key": "123av", "label": "123av", "url": result["source_url"], "kind": "iframe"})
        available_sources.extend(
            av123_fallback_sources(
                result.get("source_id"),
                result.get("scene_code") or result.get("scene_title") or result.get("source_id"),
            )
        )
        note_text = "123av 与 MissAV 均由浏览器直连，仍在当前详情页播层内播放。"
        empty_message = json.dumps("没有可用的播放来源", ensure_ascii=False)

    subtitle_url = f"../../api/scenes/{scene_id}/subtitles/zh.vtt" if _subtitle_vtt_path(scene_id) else ""
    subtitle_url_json = json.dumps(subtitle_url)
    episodes_json = (
        json.dumps(result["episodes"], ensure_ascii=False)
        .replace("&", "\\u0026")
        .replace("<", "\\u003c")
        .replace(">", "\\u003e")
    )
    source_json = json.dumps(result.get("source_url") or "").replace("<", "\\u003c")
    sources_json = (
        json.dumps(available_sources, ensure_ascii=False)
        .replace("&", "\\u0026")
        .replace("<", "\\u003c")
        .replace(">", "\\u003e")
    )
    scene_id_json = json.dumps(str(scene_id))
    initial_source_json = json.dumps(available_sources[0]["key"] if available_sources else "")
    embedded = request.args.get("embed") == "1"
    embedded_css = ".brand-title,#note{display:none}" if embedded else ""
    page = """<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>在线播放</title>
<style>html,body{width:100%;height:100%;margin:0;overflow:hidden;overscroll-behavior:none}body{display:flex;flex-direction:column;background:#090b10;color:#f1f5f9;font:13.5px/1.45 Inter,-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei UI",system-ui,sans-serif}header.cinema-bar{flex:0 0 auto;display:flex;align-items:center;gap:10px;padding:7px 12px;border-bottom:1px solid rgba(255,255,255,.09);background:rgba(17,20,29,.92);backdrop-filter:blur(18px);overflow-x:auto;scrollbar-width:none}header.cinema-bar::-webkit-scrollbar{display:none}.brand-title{flex:0 0 auto;font-size:13.5px;font-weight:750;letter-spacing:.02em;margin-right:2px}#sources,#episodes{flex:0 0 auto;display:inline-flex;align-items:center;gap:5px}#sources{padding:2.5px;border:1px solid rgba(255,255,255,.1);border-radius:999px;background:rgba(0,0,0,.32)}#episodes:empty,#sources:empty{display:none}a,button{flex:0 0 auto;color:#cbd5e1;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);border-radius:999px;padding:5px 12px;font-size:12.5px;font-weight:650;text-decoration:none;cursor:pointer;white-space:nowrap;transition:background-color .15s ease,border-color .15s ease,color .15s ease}a:hover,button:hover{color:#fff;background:rgba(255,255,255,.11);border-color:rgba(255,255,255,.22)}#sources button{border:0;background:transparent;padding:4px 12px}button.active,#sources button.active{border-color:rgba(135,148,250,.55);background:linear-gradient(180deg,#6975e0,#4e5ac0);color:#fff;box-shadow:0 2px 10px rgba(94,106,210,.35)}#source{margin-left:auto;border-color:rgba(135,148,250,.36);background:rgba(94,106,210,.16);color:#e0e7ff}#source:hover{border-color:rgba(135,148,250,.65);background:rgba(94,106,210,.28);color:#fff}#source[href=""]{display:none}#host{flex:1 1 auto;width:100%;min-height:0;overflow:hidden;background:#000;color:#d9e1e8}iframe,video{display:block;width:100%;height:100%;border:0;overflow:hidden;background:#000}video::cue{color:#fff;background:transparent;background-color:transparent;font-size:1.12em;font-weight:600;line-height:1.45;text-shadow:-1px -1px 2px rgba(0,0,0,.95),1px -1px 2px rgba(0,0,0,.95),-1px 1px 2px rgba(0,0,0,.95),1px 1px 3px rgba(0,0,0,.98),0 0 6px rgba(0,0,0,.85)}#sub-toggle{display:none}#sub-toggle.visible{display:inline-flex}.player-status{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;width:100%;height:100%;padding:24px;text-align:center;box-sizing:border-box;background:radial-gradient(circle at center,#121622 0%,#06080c 100%)}.spinner{width:34px;height:34px;border-radius:50%;border:2.5px solid rgba(255,255,255,.14);border-top-color:#818cf8;animation:s115spin .75s linear infinite}@keyframes s115spin{to{transform:rotate(360deg)}}.ext-card{max-width:460px;padding:20px 22px;border:1px solid rgba(135,148,250,.35);border-radius:16px;background:rgba(20,25,36,.86);backdrop-filter:blur(20px);box-shadow:0 20px 50px rgba(0,0,0,.65);display:flex;flex-direction:column;align-items:center;gap:12px}.ext-card strong{font-size:15px;color:#f8fafc}.ext-card p{margin:0;color:#cbd5e1;font-size:12.5px;line-height:1.6}.ext-btn{background:linear-gradient(180deg,#6975e0,#4e5ac0);border-color:rgba(135,148,250,.6);color:#fff;padding:7px 16px;box-shadow:0 6px 18px rgba(94,106,210,.35)}#note{flex:0 0 auto;padding:6px 12px;border-top:1px solid rgba(255,255,255,.07);background:#0c0f16;color:#94a3b8;font-size:12px}@media (max-width:600px){header.cinema-bar{flex-wrap:wrap;gap:6px 8px;padding:6px 10px;overflow-x:hidden}#sources{order:1}#sources button{padding:4px 11px;font-size:12px;line-height:1.35}#source{order:2;margin-left:auto;padding:4px 10px;font-size:12px;line-height:1.35}#episodes{order:3;flex:1 1 100%;min-width:0;max-width:100%;overflow-x:auto;scrollbar-width:none;padding-bottom:2px;mask-image:linear-gradient(90deg,#000 90%,transparent);-webkit-mask-image:linear-gradient(90deg,#000 90%,transparent)}#episodes::-webkit-scrollbar{display:none}#episodes button{padding:4px 10px;font-size:12px;line-height:1.35}}__EMBEDDED_CSS__</style></head><body>
<header class="cinema-bar"><strong class="brand-title">在线播放</strong><div id="sources"></div><div id="episodes"></div><button id="sub-toggle" type="button">中文字幕：开</button><a id="source" target="_blank" rel="noopener noreferrer">打开源站 ↗</a></header>
<div id="host"></div><div id="note">__NOTE__</div>
<script src="../hls.min.js"></script><script>const sceneId=__SCENE_ID__;const episodes=__EPISODES__;const sources=__SOURCES__;const host=document.querySelector('#host');const sourceLink=document.querySelector('#source');const sourceList=document.querySelector('#sources');const episodeList=document.querySelector('#episodes');const subtitleUrl=__SUBTITLE_URL__;const subToggle=document.querySelector('#sub-toggle');let subEnabled=true;let currentSource='';let currentEpisode=0;let hlsPlayer=null;
function frameFor(url){host.replaceChildren();const frame=document.createElement('iframe');frame.src=url;frame.allow='autoplay; fullscreen; encrypted-media; picture-in-picture';frame.allowFullscreen=true;frame.referrerPolicy='origin-when-cross-origin';frame.setAttribute('scrolling','no');host.appendChild(frame)}
function stopPlayback(){if(hlsPlayer){hlsPlayer.destroy();hlsPlayer=null}host.querySelectorAll('video').forEach(video=>{video.pause();video.removeAttribute('src');video.load()});host.replaceChildren()}
function showMessage(text,loading=false){host.replaceChildren();const box=document.createElement('div');box.className='player-status';if(loading){const ring=document.createElement('div');ring.className='spinner';ring.setAttribute('aria-hidden','true');box.appendChild(ring)}const msg=document.createElement('div');msg.textContent=text;box.appendChild(msg);host.appendChild(box)}
function missavFailure(error){host.replaceChildren();const box=document.createElement('div');box.className='player-status';const card=document.createElement('div');card.className='ext-card';const title=document.createElement('strong');title.textContent='MissAV 客户端直连受阻';const message=document.createElement('p');message.textContent='浏览器直连 HLS 流失败（'+String(error&&error.message||error&&error.details||error||'network error')+'）。请从当前访问地址下载并加载客户端直连扩展后刷新重试。';const link=document.createElement('a');link.className='ext-btn';link.href='../missav-direct-extension.zip';link.textContent='下载客户端直连扩展 (.zip)';card.append(title,message,link);box.appendChild(card);host.appendChild(box)}
function syncSubButton(){if(!subToggle)return;if(!subtitleUrl){subToggle.classList.remove('visible');return}subToggle.classList.add('visible');subToggle.classList.toggle('active',subEnabled);subToggle.textContent=subEnabled?'中文字幕：开':'中文字幕：关'}
function applySubtitles(video){if(!video||!subtitleUrl)return;const track=document.createElement('track');track.kind='subtitles';track.label='中文 (AI)';track.srclang='zh';track.src=subtitleUrl;track.default=subEnabled;video.appendChild(track);const syncTrack=()=>{if(video.textTracks&&video.textTracks.length){for(let i=0;i<video.textTracks.length;i++){video.textTracks[i].mode=subEnabled?'showing':'hidden'}}};video.addEventListener('loadedmetadata',syncTrack);setTimeout(syncTrack,80);syncSubButton()}
if(subToggle){subToggle.onclick=()=>{subEnabled=!subEnabled;syncSubButton();host.querySelectorAll('video').forEach(v=>{if(v.textTracks){for(let i=0;i<v.textTracks.length;i++){v.textTracks[i].mode=subEnabled?'showing':'hidden'}}})};syncSubButton()}
function playVideo(video){video.play().catch(()=>{})}
async function hlsFor(source){showMessage('正在加载 '+String(source.label||'HLS')+' 播放流…',true);const video=document.createElement('video');video.controls=true;video.playsInline=true;video.preload='metadata';video.setAttribute('playsinline','');applySubtitles(video);const fail=error=>showMessage(String(source.label||'HLS')+' 播放失败：'+String(error&&error.message||error||'network error'));const mountAndPlay=()=>{if(video.parentElement!==host)host.replaceChildren(video);playVideo(video)};const viaHlsJs=()=>{if(!window.Hls||!window.Hls.isSupported()){fail('当前浏览器不支持 HLS 播放，请升级浏览器');return}hlsPlayer=new window.Hls({enableWorker:false,lowLatencyMode:false});hlsPlayer.loadSource(source.url);hlsPlayer.attachMedia(video);hlsPlayer.on(window.Hls.Events.MANIFEST_PARSED,mountAndPlay);hlsPlayer.on(window.Hls.Events.ERROR,(event,data)=>{if(data&&data.fatal)fail(data)})};if(video.canPlayType('application/vnd.apple.mpegurl')){let fellBack=false;const fallback=()=>{if(fellBack)return;fellBack=true;video.removeAttribute('src');video.load();viaHlsJs()};video.src=source.url;video.addEventListener('loadedmetadata',mountAndPlay,{once:true});video.addEventListener('error',fallback,{once:true});return}viaHlsJs()}
async function missavFor(source){showMessage('正在匹配 MissAV 番号与 HLS 流…',true);const response=await fetch('../../api/scenes/'+encodeURIComponent(sceneId)+'/missav-playback',{credentials:'same-origin'});const payload=await response.json().catch(()=>({}));if(!response.ok||!payload.ok)throw new Error(payload.error||('MissAV 请求失败 HTTP '+response.status));const playback=payload.playback||{};if(playback.page_url)sourceLink.href=playback.page_url;const video=document.createElement('video');video.controls=true;video.playsInline=true;video.preload='metadata';video.setAttribute('playsinline','');applySubtitles(video);const mountAndPlay=()=>{if(video.parentElement!==host)host.replaceChildren(video);playVideo(video)};const viaHlsJs=()=>{if(!window.Hls||!window.Hls.isSupported()){missavFailure('当前浏览器不支持 HLS 播放');return}hlsPlayer=new window.Hls({enableWorker:false,lowLatencyMode:false});hlsPlayer.loadSource(playback.manifest_url);hlsPlayer.attachMedia(video);hlsPlayer.on(window.Hls.Events.MANIFEST_PARSED,mountAndPlay);hlsPlayer.on(window.Hls.Events.ERROR,(event,data)=>{if(data&&data.fatal)missavFailure(data)})};if(window.Hls&&window.Hls.isSupported()){viaHlsJs();return}if(video.canPlayType('application/vnd.apple.mpegurl')){video.src=playback.manifest_url;video.addEventListener('loadedmetadata',mountAndPlay,{once:true});video.addEventListener('error',()=>missavFailure('native HLS'),{once:true});return}missavFailure('当前浏览器不支持 HLS 播放')}
function renderEpisodes(){episodeList.replaceChildren();if(currentSource!=='123av')return;episodes.forEach((episode,index)=>{const button=document.createElement('button');button.classList.toggle('active',index===currentEpisode);button.textContent=episodes.length>1?'线路 '+(episode.name||index+1):'↻ 重载线路';button.onclick=()=>{currentEpisode=index;renderEpisodes();frameFor(episodes[index].url)};episodeList.appendChild(button)})}
async function selectSource(key){const chosen=sources.find(item=>item.key===key)||sources[0];if(!chosen)return;stopPlayback();currentSource=chosen.key;sourceLink.href=chosen.page_url||chosen.url||'';sourceList.querySelectorAll('button').forEach(button=>button.classList.toggle('active',button.dataset.source===chosen.key));if(currentSource==='123av'){renderEpisodes();frameFor(episodes[currentEpisode].url);return}if(chosen.kind==='iframe'){episodeList.replaceChildren();frameFor(chosen.url);return}episodeList.replaceChildren();try{if(currentSource==='missav')await missavFor(chosen);else await hlsFor(chosen)}catch(error){showMessage(String(chosen.label||'在线播放')+' 不可用：'+String(error.message||error))}}
sources.forEach(source=>{const button=document.createElement('button');button.dataset.source=source.key;button.textContent=source.label;button.onclick=()=>selectSource(source.key);sourceList.appendChild(button)});sourceLink.href=__SOURCE__;if(sources.length)selectSource(__INITIAL_SOURCE__);else showMessage(__EMPTY__);</script></body></html>"""
    page = page.replace("__EPISODES__", episodes_json).replace("__SOURCE__", source_json)
    page = page.replace("__SOURCES__", sources_json)
    page = page.replace("__SCENE_ID__", scene_id_json).replace("__INITIAL_SOURCE__", initial_source_json).replace("__SUBTITLE_URL__", subtitle_url_json)
    page = page.replace("__EMBEDDED_CSS__", embedded_css)
    page = page.replace("__NOTE__", note_text).replace("__EMPTY__", empty_message)
    return Response(
        page,
        headers={
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "Content-Security-Policy": "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; frame-src https:; media-src 'self' blob: https://c.surrit.com https://video.twimg.com https://*.twimg.com; connect-src 'self' https://c.surrit.com https://video.twimg.com https://*.twimg.com; base-uri 'none'",
        },
    )


@app.get("/api/canonical-status")
def canonical_status():
    return jsonify({"ok": True, "canonical": western_resolver.canonical_status()})


@app.get("/api/jhs/markers")
def jhs_markers():
    values = [value.strip() for value in request.args.get("ids", "").split(",") if value.strip()]
    if not values or len(values) > 200 or any(not re.fullmatch(r"\d+", value) for value in values):
        return jsonify({"ok": False, "error": "ids must contain 1-200 Stash scene IDs"}), 400
    try:
        cookie = request.headers.get("Cookie", "")
        result = jhs_bridge_mod.markers_for_scene_ids(values, cookie=cookie)
        return jsonify({"ok": True, **result})
    except Exception as exc:
        return jsonify({"ok": False, "error": (type(exc).__name__ + ": " + str(exc))[:500]}), 502


@app.get("/api/jhs/scenes/<scene_id>")
def jhs_scene(scene_id):
    if not re.fullmatch(r"\d+", str(scene_id)):
        return jsonify({"ok": False, "error": "invalid scene id"}), 400
    try:
        cookie = request.headers.get("Cookie", "")
        result = jhs_bridge_mod.markers_for_scene_ids([str(scene_id)], cookie=cookie)
        marker = (result.get("markers") or {}).get(str(scene_id), {})
        return jsonify({
            "ok": True,
            "scene_id": str(scene_id),
            **marker,
            "degraded": result.get("degraded", ""),
            "record_count": result.get("record_count", 0),
        })
    except Exception as exc:
        return jsonify({"ok": False, "error": (type(exc).__name__ + ": " + str(exc))[:500]}), 502


@app.post("/api/jhs/scenes/<scene_id>/status")
def jhs_scene_status(scene_id):
    if not re.fullmatch(r"\d+", str(scene_id)):
        return jsonify({"ok": False, "error": "invalid scene id"}), 400
    cfg = stash115_config.get_config()
    if cfg["workers"]["shadow_readonly"]:
        return jsonify({"ok": False, "error": "影子只读模式下禁止修改状态标签"}), 409
    labels = current_jhs_labels(cfg)
    payload = request.get_json(silent=True) or {}
    requested = str(payload.get("status") or "")
    status = jhs_bridge_mod.normalize_status(requested, cfg)
    if status not in labels and status != "":
        return jsonify({"ok": False, "error": "unsupported status"}), 400
    previous = ""
    try:
        previous = local_jhs_status(scene_id)
        set_jhs_scene_tag(scene_id, status)
        result = jhs_bridge_mod.push_scene_statuses([str(scene_id)], status)
        if result.get("missing") or result.get("ambiguous"):
            raise RuntimeError("该影片没有可可靠唯一匹配的番号或 JHS 链接，已撤销状态变更")
        return jsonify({
            "ok": True,
            "scene_id": str(scene_id),
            "status": status,
            "label": labels.get(status, ""),
            "jhs": result,
        })
    except Exception as exc:
        try:
            set_jhs_scene_tag(scene_id, previous)
        except Exception:
            app.logger.exception("failed to roll back Stash JHS status tag for scene %s", scene_id)
        return jsonify({"ok": False, "error": (type(exc).__name__ + ": " + str(exc))[:500]}), 502


def _parse_batch_request(payload: dict[str, Any]) -> tuple[dict[str, Any] | None, tuple[Any, int] | None]:
    kind = str(payload.get("kind") or "").strip()
    entity_id = str(payload.get("id") or "").strip()
    mode = str(payload.get("mode") or "115").strip()
    if mode not in {"115", "m3u8"}:
        return None, (jsonify({"ok": False, "error": "invalid output mode"}), 400)
    filter_json = "{}"
    normalized_filter: dict[str, Any] | None = None
    if kind == "selection":
        filter_spec = payload.get("filter")
        raw_ids = filter_spec.get("scene_ids") if isinstance(filter_spec, dict) else None
        if not isinstance(raw_ids, list) or not 1 <= len(raw_ids) <= 1000:
            return None, (jsonify({"ok": False, "error": "selected scene ids must contain 1-1000 items"}), 400)
        if any(not re.fullmatch(r"[1-9]\d{0,19}", str(value)) for value in raw_ids):
            return None, (jsonify({"ok": False, "error": "invalid selected scene id"}), 400)
        scene_ids = sorted({str(value) for value in raw_ids}, key=int)
        normalized_filter = {"scene_ids": scene_ids}
        filter_json = json.dumps(normalized_filter, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        entity_id = hashlib.sha256(filter_json.encode("utf-8")).hexdigest()[:32]
    elif kind == "filter":
        filter_spec = payload.get("filter")
        if not isinstance(filter_spec, dict) or not isinstance(filter_spec.get("scene_filter"), dict):
            return None, (jsonify({"ok": False, "error": "invalid scene filter"}), 400)
        if not isinstance(filter_spec.get("q", ""), str) or len(filter_spec.get("q", "")) > 500:
            return None, (jsonify({"ok": False, "error": "invalid search query"}), 400)
        normalized_filter = {
            "scene_filter": filter_spec["scene_filter"],
            "q": filter_spec.get("q", ""),
        }
        filter_json = json.dumps(normalized_filter, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        if len(filter_json.encode("utf-8")) > 65536:
            return None, (jsonify({"ok": False, "error": "scene filter is too large"}), 400)
        entity_id = hashlib.sha256(filter_json.encode("utf-8")).hexdigest()[:32]
    elif kind not in ("scene", "performer", "studio", "tag", "group") or not re.fullmatch(r"\d+", entity_id):
        return None, (jsonify({"ok": False, "error": "invalid category or id"}), 400)

    return {
        "kind": kind,
        "entity_id": entity_id,
        "mode": mode,
        "filter_json": filter_json,
        "filter_spec": normalized_filter,
    }, None


def _find_active_job_id(kind: str, entity_id: str, mode: str) -> str:
    with db_lock, db_connect(readonly=True) as conn:
        active = conn.execute(
            "SELECT id FROM jobs WHERE kind=? AND entity_id=? AND mode=? "
            "AND phase IN ('queued','collecting','preview','ready','running','applying','downloading','paused') "
            "ORDER BY created_at DESC LIMIT 1",
            (kind, entity_id, mode),
        ).fetchone()
    return str(active[0]) if active else ""


@app.post("/api/batches/estimate")
def estimate_batch():
    cfg = stash115_config.get_config()
    payload = request.get_json(silent=True) or {}
    parsed, err_resp = _parse_batch_request(payload)
    if err_resp is not None:
        return err_resp
    assert parsed is not None
    try:
        est = estimate_batch_scenes(
            kind=parsed["kind"],
            entity_id=parsed["entity_id"],
            filter_spec=parsed["filter_spec"],
            cfg=cfg,
            cookie=request.headers.get("Cookie", ""),
            api_key=request.headers.get("ApiKey", "").strip(),
        )
    except Exception as exc:
        return jsonify({"ok": False, "error": (type(exc).__name__ + ": " + str(exc))[:500]}), 502
    existing_job_id = ""
    try:
        if os.path.isfile(current_db_path()):
            existing_job_id = _find_active_job_id(parsed["kind"], parsed["entity_id"], parsed["mode"])
    except sqlite3.Error:
        existing_job_id = ""
    return jsonify({
        "ok": True,
        **est,
        "existing_job_id": existing_job_id,
    })


@app.post("/api/batches")
def create_batch():
    if is_db_readonly_mode():
        return jsonify({"ok": False, "error": "数据库处于只读模式，无法创建任务"}), 409
    cfg = stash115_config.get_config()
    payload = request.get_json(silent=True) or {}
    parsed, err_resp = _parse_batch_request(payload)
    if err_resp is not None:
        return err_resp
    assert parsed is not None
    kind = parsed["kind"]
    entity_id = parsed["entity_id"]
    mode = parsed["mode"]
    filter_json = parsed["filter_json"]
    if mode == "m3u8" and not cfg["network"]["enable_m3u8"]:
        return jsonify({"ok": False, "error": "M3U8 抓取已在系统设置中禁用"}), 409

    existing_id = _find_active_job_id(kind, entity_id, mode)
    if existing_id:
        return jsonify({"ok": True, "job_id": existing_id, "existing": True, "job": job_snapshot(existing_id)})

    if kind in {"filter", "performer", "studio", "tag", "group"}:
        try:
            est = estimate_batch_scenes(
                kind=kind,
                entity_id=entity_id,
                filter_spec=parsed["filter_spec"],
                cfg=cfg,
                cookie=request.headers.get("Cookie", ""),
                api_key=request.headers.get("ApiKey", "").strip(),
            )
        except Exception as exc:
            return jsonify({"ok": False, "error": f"预估匹配数量失败：{type(exc).__name__}: {exc}"[:500]}), 502

        matched_total = int(est["matched_total"])
        confirm_threshold = int(est["confirm_threshold"])
        max_batch_size = int(est["max_batch_size"])
        if matched_total == 0:
            return jsonify({
                "ok": False,
                "code": "EMPTY_RESULT",
                "error": "当前条件下匹配影片数为 0 部，无需创建任务",
                **est,
            }), 409
        if kind == "filter" and est["is_empty_filter"] and payload.get("allow_empty_filter") is not True:
            return jsonify({
                "ok": False,
                "code": "EMPTY_FILTER_BLOCKED",
                "error": (
                    f"已拦截空筛选全库批量任务（当前未设置搜索词或筛选条件，全库共 {matched_total} 部，"
                    f"单批安全上限 {max_batch_size} 部）。请先添加搜索词或标签筛选条件后再操作。"
                ),
                **est,
            }), 409
        if matched_total > max_batch_size:
            return jsonify({
                "ok": False,
                "code": "BATCH_LIMIT_EXCEEDED",
                "error": (
                    f"预计匹配 {matched_total} 部影片，超过单批安全上限 {max_batch_size} 部，已拒绝入库。"
                    "请缩小筛选范围，或在「系统设置 -> 全局演练与防误操作安全锁」中调整单批上限。"
                ),
                **est,
            }), 409
        if matched_total > confirm_threshold and payload.get("confirm_large") is not True:
            return jsonify({
                "ok": False,
                "code": "LARGE_BATCH_CONFIRM_REQUIRED",
                "error": (
                    f"预计匹配 {matched_total} 部影片（超过二次确认阈值 {confirm_threshold} 部），"
                    "请在确认弹窗中勾选二次确认后再创建任务。"
                ),
                **est,
            }), 409

    now = time.time()
    with db_lock, db_connect() as conn:
        active = conn.execute(
            "SELECT id FROM jobs WHERE kind=? AND entity_id=? AND mode=? "
            "AND phase IN ('queued','collecting','preview','ready','running','applying','downloading','paused') "
            "ORDER BY created_at DESC LIMIT 1",
            (kind, entity_id, mode),
        ).fetchone()
        if active:
            return jsonify({"ok": True, "job_id": active[0], "existing": True, "job": job_snapshot(active[0])})
        job_id = uuid.uuid4().hex
        conn.execute(
            "INSERT INTO jobs(id,kind,entity_id,mode,filter_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
            (job_id, kind, entity_id, mode, filter_json, now, now),
        )
    enqueue_job(job_id)
    return jsonify({"ok": True, "job_id": job_id, "job": job_snapshot(job_id)})


@app.get("/api/batches/<job_id>")
def get_batch(job_id):
    if not re.fullmatch(r"[a-f0-9]{32}", job_id):
        return jsonify({"ok": False, "error": "invalid job"}), 400
    job = job_snapshot(job_id)
    return jsonify({"ok": True, "job": job}) if job else (jsonify({"ok": False, "error": "not found"}), 404)


@app.post("/api/batches/<job_id>/apply")
def apply_batch(job_id):
    cfg = stash115_config.get_config()
    if cfg["workers"]["shadow_readonly"] or is_db_readonly_mode():
        return jsonify({"ok": False, "error": "当前处于影子灰度只读模式，已禁用实际离线转存与下载提交"}), 409
    payload = request.get_json(silent=True) or {}
    if payload.get("confirm") is not True:
        return jsonify({"ok": False, "error": "explicit confirmation required"}), 400
    job = job_snapshot(job_id)
    if not job or job.get("phase") != "ready":
        return jsonify({"ok": False, "error": "preview is not ready"}), 409
    if job.get("mode") != "m3u8":
        if not cfg["cd2"]["enabled"]:
            return jsonify({"ok": False, "error": "CloudDrive2 模块已在系统设置中禁用"}), 409
        if not stash115_config.derive_paths(cfg)["cd2_offline_target"]:
            return jsonify({"ok": False, "error": "未配置 CD2 云盘根目录，请先在系统设置中完成配置"}), 409
    if not (job.get("counts", {}).get("ready", 0)):
        error = "no resolved m3u8 streams" if job.get("mode") == "m3u8" else "no magnet candidates"
        return jsonify({"ok": False, "error": error}), 409
    if job.get("counts", {}).get("index_pending", 0):
        return jsonify({"ok": False, "error": "magnet index backfill is still running"}), 409
    selections = payload.get("selections", {})
    if selections is None:
        selections = {}
    if not isinstance(selections, dict):
        return jsonify({"ok": False, "error": "selections must be an object"}), 400
    with db_lock, db_connect() as conn:
        rows = conn.execute(
            "SELECT id,scene_id,candidates_json FROM items WHERE job_id=? AND status='ready' ORDER BY id",
            (job_id,),
        ).fetchall()
        updates = []
        for row in rows:
            candidates = json.loads(row["candidates_json"] or "[]")
            requested = str(selections.get(str(row["id"]), "")).strip().lower()
            available = {
                candidate_selection_key(candidate): candidate
                for candidate in candidates
                if candidate_selection_key(candidate)
            }
            if requested:
                if requested not in available:
                    return jsonify({"ok": False, "error": f"场景 {row['scene_id']} 选择的来源不在候选中"}), 400
                selected_hash = requested
            else:
                preferred = preferred_candidate(candidates)
                selected_hash = candidate_selection_key(preferred) if preferred else ""
            if selected_hash:
                updates.append((selected_hash, time.time(), row["id"]))
        conn.executemany("UPDATE items SET selected_hash=?,updated_at=? WHERE id=?", updates)
    update_job(job_id, operation="apply", phase="queued", processed=0)
    enqueue_job(job_id)
    return jsonify({"ok": True, "job_id": job_id, "mode": job.get("mode")})


def control_batch(job_id, action):
    if is_db_readonly_mode():
        return jsonify({"ok": False, "error": "数据库只读模式下无法修改任务"}), 409
    job = job_snapshot(job_id)
    if not job:
        return jsonify({"ok": False, "error": "not found"}), 404
    phase = job["phase"]
    if action == "pause":
        if phase not in {"queued", "collecting", "preview", "running"}:
            return jsonify({"ok": False, "error": "current phase cannot pause"}), 409
        update_job(job_id, phase="paused", error="已暂停；当前正在处理的项目会先完成核验")
    elif action == "resume":
        if phase != "paused":
            return jsonify({"ok": False, "error": "current phase cannot resume"}), 409
        update_job(job_id, phase="queued", error="")
        enqueue_job(job_id)
    elif action == "cancel":
        if phase in {"completed", "cancelled"}:
            return jsonify({"ok": False, "error": "current phase cannot cancel"}), 409
        with db_lock, db_connect() as conn:
            conn.execute(
                "UPDATE jobs SET phase='cancelled',error=?,updated_at=? WHERE id=?",
                ("用户取消；未开始的项目不会提交", time.time(), job_id),
            )
            conn.execute(
                "UPDATE items SET status='cancelled',message='任务取消，未处理',updated_at=? "
                "WHERE job_id=? AND status IN ('pending','previewing')",
                (time.time(), job_id),
            )
            if job["operation"] == "apply":
                conn.execute(
                    "UPDATE items SET status='cancelled',message='任务取消，未提交',updated_at=? "
                    "WHERE job_id=? AND status='ready'",
                    (time.time(), job_id),
                )
    else:
        return jsonify({"ok": False, "error": "invalid action"}), 400
    return jsonify({"ok": True, "job_id": job_id, "job": job_snapshot(job_id)})


@app.post("/api/batches/<job_id>/pause")
def pause_batch(job_id):
    return control_batch(job_id, "pause")


@app.post("/api/batches/<job_id>/resume")
def resume_batch(job_id):
    return control_batch(job_id, "resume")


@app.post("/api/batches/<job_id>/cancel")
def cancel_batch(job_id):
    return control_batch(job_id, "cancel")


@app.post("/api/batches/<job_id>/delete")
def delete_batch(job_id):
    if not re.fullmatch(r"[a-f0-9]{32}", str(job_id)):
        return jsonify({"ok": False, "error": "invalid job"}), 400
    if is_db_readonly_mode():
        return jsonify({"ok": False, "error": "数据库只读模式下无法删除任务"}), 409
    with queue_state_lock:
        if job_id in in_flight_job_ids:
            return jsonify({
                "ok": False,
                "code": "JOB_IN_FLIGHT",
                "error": "该任务仍在后台线程收尾中，请稍后再移除",
            }), 409
    with db_lock, db_connect() as conn:
        row = conn.execute("SELECT id,phase FROM jobs WHERE id=?", (job_id,)).fetchone()
        if not row:
            return jsonify({"ok": False, "error": "not found"}), 404
        if row["phase"] not in {"cancelled", "failed", "completed"}:
            return jsonify({
                "ok": False,
                "code": "JOB_ACTIVE",
                "error": "仅允许删除已取消、失败或已完成的结束任务，请先取消当前任务",
            }), 409
        active_items = conn.execute(
            "SELECT count(*) FROM items WHERE job_id=? AND status IN ('previewing','transferring')",
            (job_id,),
        ).fetchone()[0]
        if active_items > 0:
            return jsonify({
                "ok": False,
                "code": "ITEM_ACTIVE",
                "error": "任务尚有正在解析或转存中的条目，暂不可删除",
            }), 409
        active_pp = conn.execute(
            "SELECT count(*) FROM postprocess_jobs JOIN items ON items.id=postprocess_jobs.item_id "
            "WHERE items.job_id=? AND postprocess_jobs.status IN ('waiting','processing')",
            (job_id,),
        ).fetchone()[0]
        if active_pp > 0:
            return jsonify({
                "ok": False,
                "code": "ACTIVE_POSTPROCESS",
                "error": f"该任务尚有 {active_pp} 项待执行或执行中的自动后处理任务，暂不可删除以免级联中断后处理",
            }), 409
        conn.execute("DELETE FROM jobs WHERE id=?", (job_id,))
    with queue_state_lock:
        queued_job_ids.discard(job_id)
        pending_requeue_job_ids.discard(job_id)
    return jsonify({"ok": True, "deleted": True, "job_id": job_id})


@app.post("/api/batches/cleanup")
def cleanup_batches():
    if is_db_readonly_mode():
        return jsonify({"ok": False, "error": "数据库只读模式下无法清理任务"}), 409
    payload = request.get_json(silent=True) or {}
    raw_phases = payload.get("phases")
    allowed_phases = {"cancelled", "failed", "completed"}
    if raw_phases is None:
        phases = ["cancelled", "failed"]
    elif not isinstance(raw_phases, list) or any(str(p) not in allowed_phases for p in raw_phases):
        return jsonify({"ok": False, "error": "phases must be a subset of ['cancelled','failed','completed']"}), 400
    else:
        phases = list(dict.fromkeys(str(p) for p in raw_phases))
    if not phases:
        return jsonify({"ok": True, "deleted_count": 0, "deleted_job_ids": [], "skipped_active_postprocess": 0})

    with queue_state_lock:
        busy_ids = set(in_flight_job_ids)

    deleted_ids: list[str] = []
    skipped_active_postprocess = 0
    with db_lock, db_connect() as conn:
        marks = ",".join("?" for _ in phases)
        candidates = [
            str(r["id"])
            for r in conn.execute(
                f"SELECT id FROM jobs WHERE phase IN ({marks}) ORDER BY created_at ASC",
                phases,
            ).fetchall()
        ]
        for jid in candidates:
            if jid in busy_ids:
                continue
            active_items = conn.execute(
                "SELECT count(*) FROM items WHERE job_id=? AND status IN ('previewing','transferring')",
                (jid,),
            ).fetchone()[0]
            if active_items > 0:
                continue
            active_pp = conn.execute(
                "SELECT count(*) FROM postprocess_jobs JOIN items ON items.id=postprocess_jobs.item_id "
                "WHERE items.job_id=? AND postprocess_jobs.status IN ('waiting','processing')",
                (jid,),
            ).fetchone()[0]
            if active_pp > 0:
                skipped_active_postprocess += 1
                continue
            deleted_ids.append(jid)

        for offset in range(0, len(deleted_ids), 200):
            chunk = deleted_ids[offset:offset + 200]
            c_marks = ",".join("?" for _ in chunk)
            conn.execute(f"DELETE FROM jobs WHERE id IN ({c_marks})", chunk)

    if deleted_ids:
        with queue_state_lock:
            for jid in deleted_ids:
                queued_job_ids.discard(jid)
                pending_requeue_job_ids.discard(jid)

    return jsonify({
        "ok": True,
        "deleted_count": len(deleted_ids),
        "deleted_job_ids": deleted_ids,
        "skipped_active_postprocess": skipped_active_postprocess,
    })


@app.post("/api/batches/<job_id>/retry")
def retry_batch(job_id):
    cfg = stash115_config.get_config()
    if is_db_readonly_mode():
        return jsonify({"ok": False, "error": "数据库只读模式下无法重试任务"}), 409
    payload = request.get_json(silent=True) or {}
    job = job_snapshot(job_id)
    if not job:
        return jsonify({"ok": False, "error": "not found"}), 404
    if job["phase"] not in {"ready", "completed", "failed"}:
        return jsonify({"ok": False, "error": "current phase cannot retry"}), 409
    operation = job["operation"]
    if operation == "apply" and cfg["workers"]["shadow_readonly"]:
        return jsonify({"ok": False, "error": "影子只读模式下禁止重试转存提交"}), 409
    if operation == "apply" and not job.get("counts", {}).get("failed", 0):
        return jsonify({"ok": False, "error": "no failed items"}), 409
    if operation == "preview" and job["phase"] != "failed" and not job.get("counts", {}).get("failed", 0):
        return jsonify({"ok": False, "error": "no failed items"}), 409
    if operation == "apply" and payload.get("confirm") is not True:
        return jsonify({"ok": False, "error": "explicit confirmation required"}), 400
    retry_codes = []
    with db_lock, db_connect() as conn:
        if operation == "apply":
            conn.execute(
                "UPDATE items SET status='ready',message='等待重试',updated_at=? WHERE job_id=? AND status='failed'",
                (time.time(), job_id),
            )
            conn.execute(
                "UPDATE jobs SET phase='queued',processed=0,error='',updated_at=? WHERE id=?",
                (time.time(), job_id),
            )
        else:
            retry_codes = [
                row["code"]
                for row in conn.execute(
                    "SELECT code FROM items WHERE job_id=? AND status='failed' AND vid LIKE '123av:%'",
                    (job_id,),
                )
            ]
            conn.execute(
                "UPDATE items SET status='pending',message='等待重试',candidates_json='[]',updated_at=? "
                "WHERE job_id=? AND status='failed'",
                (time.time(), job_id),
            )
            conn.execute(
                "UPDATE jobs SET phase='queued',error='',processed=(SELECT count(*) FROM items "
                "WHERE job_id=? AND status IN ('ready','success','skipped','cancelled')),updated_at=? WHERE id=?",
                (job_id, time.time(), job_id),
            )
    if magnet_index_store is not None:
        retry_prio = -20 if job["kind"] == "scene" else 0
        for code in retry_codes:
            magnet_index_store.retry(code, priority=retry_prio)
    if retry_codes:
        magnet_wakeup.set()
    enqueue_job(job_id)
    return jsonify({"ok": True, "job_id": job_id, "job": job_snapshot(job_id)})


def recover_jobs():
    cfg = stash115_config.get_config()
    if cfg["workers"]["shadow_readonly"] or is_db_readonly_mode():
        return
    with db_lock, db_connect() as conn:
        conn.execute(
            "UPDATE jobs SET phase='failed',error='服务重启，实际转存已中断；请核对 115 后重新确认' "
            "WHERE operation='apply' AND (phase IN ('queued','running') OR EXISTS "
            "(SELECT 1 FROM items WHERE items.job_id=jobs.id AND items.status='transferring'))"
        )
        rows = conn.execute(
            "SELECT id FROM jobs WHERE operation='preview' AND phase IN ('queued','collecting','preview') ORDER BY created_at"
        ).fetchall()
        conn.execute(
            "UPDATE jobs SET phase='queued' WHERE operation='preview' AND phase IN ('collecting','preview')"
        )
        conn.execute("UPDATE items SET status='pending' WHERE status='pending' OR status='previewing'")
        conn.execute(
            "UPDATE postprocess_jobs SET status='waiting',phase='recovered_after_restart',updated_at=? "
            "WHERE status='processing'",
            (time.time(),),
        )
    for row in rows:
        enqueue_job(row[0])


def _builtin_resolve_playback(scene_id: str, category: str):
    """Resolve playable HLS stream directly in-process (zero HTTP loopback, zero Cookie/ApiKey 401)."""
    ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/134.0.0.0 Safari/537.36"
    if category == "western":
        try:
            pb = western_playback_for_scene(scene_id)
        except Exception as e:
            app.logger.warning("builtin western playback resolve scene=%s warn: %s", scene_id, e)
            return None, "", {}
        for src in (pb.get("sources") or []):
            if not isinstance(src, dict):
                continue
            if str(src.get("kind") or "").lower() == "hls" and src.get("url"):
                hdrs = {"User-Agent": ua}
                ref = str(src.get("page_url") or src.get("referer") or "").strip()
                if ref:
                    hdrs["Referer"] = ref
                return str(src["url"]), str(src.get("key") or "western"), hdrs
        return None, "", {}

    # Japanese: try MissAV (MissavPlayback dataclass or dict), fallback to 123av HLS via m3u8_stream_mod
    try:
        pb = missav_playback_for_scene(scene_id)
        m_url = str(
            getattr(pb, "master_url", None)
            or (pb.get("manifest_url") if isinstance(pb, dict) else "")
            or ""
        ).strip()
        if m_url:
            page_url = str(
                getattr(pb, "page_url", None)
                or (pb.get("page_url") if isinstance(pb, dict) else "")
                or ""
            ).strip()
            hdrs = {"User-Agent": ua}
            if page_url:
                sp = urllib.parse.urlsplit(page_url)
                if sp.scheme and sp.netloc:
                    origin = f"{sp.scheme}://{sp.netloc}"
                    hdrs["Origin"] = origin
                    hdrs["Referer"] = origin + "/"
            return m_url, "missav", hdrs
    except Exception as e:
        app.logger.debug("builtin missav playback resolve scene=%s skipped: %s", scene_id, e)

    try:
        pb123 = resolve_av123_playback(scene_id)
        proxy_url = subtitle_runner._effective_proxy(stash115_config.get_config())
        for ep in (pb123.get("episodes") or []):
            if not isinstance(ep, dict):
                continue
            ep_url = str(ep.get("url") or "").strip()
            if not ep_url:
                continue
            if ".m3u8" in ep_url.lower():
                ref = str(pb123.get("source_url") or "").strip()
                hdrs = {"User-Agent": ua}
                if ref:
                    hdrs["Referer"] = ref
                return ep_url, "123av", hdrs
            try:
                resolved = m3u8_stream_mod.resolve_stream(ep_url, proxy=proxy_url or None, timeout=35)
                s_url = str((resolved or {}).get("stream_url") or "").strip()
                if s_url:
                    return s_url, "123av", {
                        "User-Agent": ua,
                        "Referer": str((resolved or {}).get("embed_url") or ep_url),
                    }
            except Exception as inner_e:
                app.logger.debug("builtin 123av episode stream resolve warn: %s", inner_e)
    except Exception as e:
        app.logger.debug("builtin 123av playback resolve scene=%s skipped: %s", scene_id, e)

    return None, "", {}


def _builtin_pick_auto_scene(existing_ids: set[str]):
    """Zero-scan auto scene picker for built-in daily subtitle schedule (SQLite RO -> GraphQL fallback)."""
    cfg = stash115_config.get_config()
    sqlite_ro = str((cfg.get("stash") or {}).get("sqlite_ro_path") or "").strip()
    if sqlite_ro and os.path.isfile(sqlite_ro):
        try:
            sc = sqlite3.connect(f"file:{sqlite_ro}?mode=ro", uri=True, timeout=10.0)
            try:
                # Tier 1: Western (stashdb) newest first
                cur = sc.execute(
                    """SELECT DISTINCT s.id FROM scenes s
                       JOIN scene_stash_ids ssi ON ssi.scene_id = s.id AND lower(ssi.endpoint) LIKE '%stashdb%'
                       ORDER BY COALESCE(NULLIF(s.date, ''), '0000-00-00') DESC, s.id DESC LIMIT 2000"""
                )
                for (sid_int,) in cur:
                    sid = str(sid_int)
                    if sid not in existing_ids:
                        return sid, "western"
                # Tier 2: Non-stashdb (Japanese) newest first
                cur = sc.execute(
                    """SELECT DISTINCT s.id FROM scenes s
                       WHERE NOT EXISTS (SELECT 1 FROM scene_stash_ids ssi WHERE ssi.scene_id = s.id AND lower(ssi.endpoint) LIKE '%stashdb%')
                       ORDER BY COALESCE(NULLIF(s.date, ''), '0000-00-00') DESC, s.id DESC LIMIT 2000"""
                )
                for (sid_int,) in cur:
                    sid = str(sid_int)
                    if sid not in existing_ids:
                        return sid, "japanese"
            finally:
                sc.close()
        except Exception as e:
            app.logger.debug("builtin auto scene picker sqlite fallback: %s", e)

    # GraphQL fallback: prefer Western (stashdb) first, then Japanese fallback
    try:
        data = stash_query(
            """query { findScenes(filter: { per_page: 250, sort: "date", direction: DESC }) {
                   scenes { id stash_ids { endpoint } }
               } }"""
        )
        jp_fallback = None
        for sc in ((data.get("findScenes") or {}).get("scenes") or []):
            sid = str(sc.get("id") or "")
            if not sid or sid in existing_ids:
                continue
            is_w = any("stashdb" in str(x.get("endpoint") or "").lower() for x in (sc.get("stash_ids") or []))
            if is_w:
                return sid, "western"
            if jp_fallback is None:
                jp_fallback = (sid, "japanese")
        if jp_fallback is not None:
            return jp_fallback
    except Exception as e:
        app.logger.debug("builtin auto scene picker graphql warn: %s", e)
    return None


def _builtin_tag_scene(scene_id: str, tag_id: str):
    data = stash_query("query($id: ID!) { findScene(id: $id) { tags { id } } }", {"id": str(scene_id)})
    existing = [str(t["id"]) for t in ((data.get("findScene") or {}).get("tags") or []) if t.get("id")]
    if str(tag_id) not in existing:
        existing.append(str(tag_id))
        stash_query("mutation($input: SceneUpdateInput!) { sceneUpdate(input: $input) { id } }", {"input": {"id": str(scene_id), "tag_ids": existing}})


def _builtin_scene_title(scene_id: str) -> str:
    try:
        data = stash_query("query($id: ID!) { findScene(id: $id) { title code } }", {"id": str(scene_id)})
        sc = data.get("findScene") or {}
        return str(sc.get("title") or sc.get("code") or scene_id)
    except Exception:
        return str(scene_id)


def _run_builtin_ai_subtitle_worker():
    subtitle_runner.start_builtin_subtitle_loop(
        jobs_conn_fn=_subtitle_jobs_conn,
        subtitle_dir_fn=_subtitle_dir,
        resolve_playback_fn=_builtin_resolve_playback,
        tag_scene_fn=_builtin_tag_scene,
        scene_title_fn=_builtin_scene_title,
        pick_auto_scene_fn=_builtin_pick_auto_scene,
        logger=app.logger,
    )


def bootstrap_runtime():
    global magnet_index_store
    db_init()
    cfg = stash115_config.get_config()
    if not is_db_readonly_mode():
        magnet_index_store = magnet_index_mod.MagnetIndex(current_db_path())
        magnet_index_store.init()
        if not cfg["workers"]["shadow_readonly"]:
            app.logger.info("magnet index migration: %s", magnet_index_store.migrate_items())
    recover_jobs()
    threading.Thread(target=worker, daemon=True, name="stash-115-worker").start()
    threading.Thread(target=scene_worker, daemon=True, name="stash-115-scene-worker").start()
    threading.Thread(target=m3u8_worker, daemon=True, name="stash-m3u8-worker").start()
    threading.Thread(target=postprocess_worker, daemon=True, name="stash-115-postprocess-worker").start()
    threading.Thread(target=magnet_worker, daemon=True, name="stash-magnet-index-worker").start()
    threading.Thread(
        target=_run_builtin_ai_subtitle_worker,
        daemon=True,
        name="stash-ai-subtitle-worker",
    ).start()


bootstrap_runtime()


if __name__ == "__main__":
    bind_host = os.environ.get("STASH_115_BIND_HOST", "0.0.0.0").strip() or "0.0.0.0"
    bind_port = int(os.environ.get("STASH_115_BIND_PORT", "13313"))
    app.run(host=bind_host, port=bind_port, threaded=True)
