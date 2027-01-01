#!/usr/bin/env python3
"""Unified 3-tier configuration center for containerized stash-115.

Precedence:
  1. UI-persisted settings.json (${STASH_115_STATE_DIR}/settings.json, mode 0600)
  2. Environment variables (.env / container environment)
  3. Host-agnostic container standard defaults (zero LAN IPs, zero UIDs, zero /opt paths)

Hot reload:
  Checks settings.json st_mtime_ns at most once per second (and immediately on save).
"""

from __future__ import annotations

import base64
import copy
import hashlib
import json
import os
import posixpath
import re
import tempfile
import threading
import time
from typing import Any
from urllib.parse import urlsplit

try:
    from cryptography.fernet import Fernet, InvalidToken
except ImportError:  # pragma: no cover
    Fernet = None  # type: ignore
    InvalidToken = Exception  # type: ignore


MASK_PLACEHOLDER = "******"
CLEAR_SENTINEL = "__CLEAR__"
ENC_PREFIX = "enc:v1:"

SECRET_FIELDS: tuple[tuple[str, str], ...] = (
    ("cd2", "api_token"),
    ("cd2", "password"),
    ("stash", "api_key"),
    ("jhs", "password"),
    ("sources", "firecrawl_api_key"),
    ("ai_subtitle", "asr_api_key"),
    ("ai_subtitle", "llm_api_key"),
    ("ai_subtitle", "worker_token"),
)
POSTPROCESS_CMD_KEYS: tuple[str, ...] = (
    "cleanup_cmd",
    "normalize_cmd",
    "pipeline_cmd",
)

_UID_PAREN_RE = re.compile(r"((?:^|/|\b)(?:115open|115)\()([^)\r\n]+)(\))")
_HTTP_URL_RE = re.compile(r"^https?://\S+$", re.IGNORECASE)


def sanitize_http_url(value: Any) -> str:
    """Allow only well-formed http:// or https:// external URLs."""
    text = str(value or "").strip()
    if not text or not _HTTP_URL_RE.match(text):
        return ""
    try:
        parsed = urlsplit(text)
    except ValueError:
        return ""
    if parsed.scheme.lower() not in {"http", "https"} or not parsed.netloc:
        return ""
    return text


def redact_sensitive_text(value: Any) -> str:
    """Redact cloud account IDs in paths like /115open(<UID>) for logs/summaries."""
    text = str(value or "")
    if not text:
        return ""
    return _UID_PAREN_RE.sub(r"\1***\3", text)


def _env_bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() not in {"0", "false", "no", "off"}


def _env_int(name: str, default: int, minimum: int | None = None) -> int:
    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        val = default
    else:
        try:
            val = int(raw.strip())
        except ValueError:
            val = default
    return max(minimum, val) if minimum is not None else val


def _env_float(name: str, default: float, minimum: float | None = None) -> float:
    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        val = default
    else:
        try:
            val = float(raw.strip())
        except ValueError:
            val = default
    return max(minimum, val) if minimum is not None else val


def _env_list(name: str, default: list[str]) -> list[str]:
    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return list(default)
    return [item.strip() for item in raw.split(",") if item.strip()]


def state_dir() -> str:
    return os.environ.get("STASH_115_STATE_DIR", "/app/state").rstrip("/") or "/app/state"


def settings_file_path() -> str:
    explicit = os.environ.get("STASH_115_SETTINGS_FILE", "").strip()
    if explicit:
        return explicit
    return os.path.join(state_dir(), "settings.json")


def queue_db_path() -> str:
    explicit = os.environ.get("STASH_115_DB", "").strip()
    if explicit:
        return explicit
    return os.path.join(state_dir(), "queue.sqlite3")


def is_forced_shadow_mode() -> bool:
    return _env_bool("STASH_115_SHADOW_MODE", False)


def is_ui_cmd_edit_allowed() -> bool:
    return _env_bool("STASH_115_ALLOW_UI_CMD_EDIT", False)


def _fernet_cipher() -> Any:
    master_key = os.environ.get("STASH_115_MASTER_KEY", "").strip()
    if not master_key or Fernet is None:
        return None
    try:
        if len(master_key) == 44:
            return Fernet(master_key.encode("ascii"))
    except Exception:
        pass
    digest = hashlib.sha256(master_key.encode("utf-8")).digest()
    derived = base64.urlsafe_b64encode(digest)
    return Fernet(derived)


def _encrypt_secret(plain: str) -> str:
    if not plain:
        return ""
    cipher = _fernet_cipher()
    if cipher is None:
        return plain
    token = cipher.encrypt(plain.encode("utf-8")).decode("ascii")
    return ENC_PREFIX + token


def _try_decrypt_secret(stored: Any) -> tuple[str, bool]:
    """Return (plaintext, decrypt_ok). decrypt_ok=False means enc:v1: could not be decrypted."""
    if not isinstance(stored, str) or not stored:
        return "", True
    if not stored.startswith(ENC_PREFIX):
        return stored, True
    cipher = _fernet_cipher()
    if cipher is None:
        return "", False
    token = stored[len(ENC_PREFIX):].encode("ascii")
    try:
        return cipher.decrypt(token).decode("utf-8"), True
    except (InvalidToken, ValueError):
        return "", False


def _decrypt_secret(stored: Any) -> str:
    return _try_decrypt_secret(stored)[0]


def _read_secret_file(path: str) -> str:
    path = (path or "").strip()
    if not path or not os.path.isfile(path):
        return ""
    try:
        with open(path, "r", encoding="utf-8") as handle:
            return handle.read().strip()
    except OSError:
        return ""


def _read_dotenv_key(path: str, *keys: str) -> str:
    path = (path or "").strip()
    if not path or not os.path.isfile(path):
        return ""
    try:
        with open(path, "r", encoding="utf-8") as handle:
            values: dict[str, str] = {}
            for line in handle:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, _, v = line.partition("=")
                values[k.strip()] = v.strip().strip('"').strip("'")
            for k in keys:
                if values.get(k):
                    return values[k]
    except OSError:
        pass
    return ""


def standard_defaults() -> dict[str, Any]:
    """Tier 3: Host-agnostic container standard defaults."""
    return {
        "cd2": {
            "enabled": True,
            "grpc_addr": "host.docker.internal:19798",
            "auth_mode": "api_token",
            "api_token": "",
            "username": "",
            "password": "",
            "sqlite_db_path": "/cd2-config/clouddrive_data.sqlite",
            "cloud_root": "",
        },
        "paths": {
            "cd2_fuse_mount_root": "/cd2-mount/115",
            "offline_drop_rel": "已去除垃圾文件待刮削/未处理",
            "scrape_dirs": {
                "source_rel": "已去除垃圾文件待刮削/源文件夹",
                "ads_rel": "已去除垃圾文件待刮削/已去广告",
                "output_rel": "已去除垃圾文件待刮削/输出文件夹",
                "quarantine_rel": "已去除垃圾文件待刮削/重复旧版待删除",
            },
            "stash_media_mappings": [],
            "m3u8_output_dir": "/downloads/m3u8",
            "m3u8_display_label": "M3U8 下载目录",
            "external_dbs": {
                "japanese_db": "/app/ext-db/stash-japanese/index.sqlite3",
                "performer_enrich_db": "/app/ext-db/stash-japanese/performer-enrich.sqlite3",
                "stashbox_db": "/app/ext-db/stashbox-western-index/index.sqlite3",
                "canonical_db": "/app/ext-db/stashbox-western-index/canonical.sqlite3",
                "javdb_western_db": "/app/ext-db/javdb-western/index.sqlite3",
                "library_index_db": "/app/ext-db/stash-library/index.sqlite3",
                "library_pending_db": "/app/ext-db/stash-library/pending.sqlite3",
                "jhs_sync_db": "/app/ext-db/stash-jhs-sync/state.sqlite3",
            },
        },
        "stash": {
            "graphql_url": "http://stash:9999/graphql",
            "api_key": "",
            "sqlite_ro_path": "/stash-metadata/stash-go.sqlite",
            "trust_same_origin_proxy": True,
            "extra_allowed_origins": [],
        },
        "network": {
            "proxy_url": "",
            "flaresolverr_url": "",
            "enable_western_playback": True,
            "enable_missav": True,
            "enable_m3u8": True,
            "m3u8_download_timeout": 21600,
        },
        "sources": {
            "japanese_sources": ["sukebei", "u9a9"],
            "u9a9_base_url": "https://u9a9.com/",
            "magnet_worker_enabled": True,
            "prefetch_enabled": False,
            "prefetch_batch": 1000,
            "prefetch_low_watermark": 2000,
            "prefetch_interval": 5,
            "firecrawl_api_key": "",
        },
        "postprocess": {
            "enabled": False,
            "driver": "none",
            "poll_seconds": 15,
            "delay_seconds": 600,
            "wait_seconds": 604800,
            "timeout_seconds": 3600,
            "cleanup_cmd": "",
            "normalize_cmd": "",
            "pipeline_cmd": "",
            "webhook_url": "",
        },
        "library_marker": {
            "enabled": True,
            "tag_name": "已在库中",
        },
        "jhs": {
            "enabled": False,
            "primary_url": "",
            "fallback_url": "",
            "tls_hostname": "",
            "username": "admin",
            "password": "",
            "timeout": 8.0,
            "cache_ttl": 60.0,
        },
        "workers": {
            "filter_confirm_threshold": 500,
            "max_filter_batch_size": 2000,
            "shadow_readonly": False,
            "jhs_sync_enabled": False,
            "library_marker_enabled": False,
            "japanese_crawl_enabled": False,
            "performer_enrich_enabled": False,
        },
        "ai_subtitle": {
            "enabled": False,
            "mode": "api",
            "asr_url": "",
            "asr_api_key": "",
            "asr_model": "whisper-large-v3-turbo",
            "llm_url": "",
            "llm_api_key": "",
            "llm_model": "",
            "llm_disable_thinking": False,
            "worker_url": "",
            "worker_token": "",
            "audio_proxy": "",
            "daily_auto_limit": 0,
            "auto_start_hour": 22,
            "auto_end_hour": 8,
            "subtitle_tag_id": "",
        },
    }


def env_defaults() -> dict[str, Any]:
    """Tier 2: Overlay environment variables onto standard defaults."""
    cfg = standard_defaults()

    # 1. CD2
    cfg["cd2"]["enabled"] = _env_bool("CD2_ENABLED", cfg["cd2"]["enabled"])
    if os.environ.get("CD2_GRPC_ADDR", "").strip():
        cfg["cd2"]["grpc_addr"] = os.environ["CD2_GRPC_ADDR"].strip()
    if os.environ.get("CD2_AUTH_MODE", "").strip() in {"api_token", "password", "sqlite_legacy"}:
        cfg["cd2"]["auth_mode"] = os.environ["CD2_AUTH_MODE"].strip()
    if os.environ.get("CD2_API_TOKEN", "").strip():
        cfg["cd2"]["api_token"] = os.environ["CD2_API_TOKEN"].strip()
    if os.environ.get("CD2_USERNAME", "").strip():
        cfg["cd2"]["username"] = os.environ["CD2_USERNAME"].strip()
    if os.environ.get("CD2_PASSWORD", "").strip():
        cfg["cd2"]["password"] = os.environ["CD2_PASSWORD"].strip()
    if os.environ.get("CD2_SQLITE_DB_PATH", "").strip():
        cfg["cd2"]["sqlite_db_path"] = os.environ["CD2_SQLITE_DB_PATH"].strip()
    if os.environ.get("CD2_CLOUD_ROOT", "").strip():
        cfg["cd2"]["cloud_root"] = "/" + os.environ["CD2_CLOUD_ROOT"].strip().strip("/")
    elif os.environ.get("JAVDB_WESTERN_TO_FOLDER", "").strip():
        # Legacy env compatibility: split "/115open(...)/rel/path" into cloud_root + offline_drop_rel
        raw_to = os.environ["JAVDB_WESTERN_TO_FOLDER"].strip().strip("/")
        parts = raw_to.split("/", 1)
        if parts and parts[0]:
            cfg["cd2"]["cloud_root"] = "/" + parts[0]
            if len(parts) == 2 and parts[1]:
                cfg["paths"]["offline_drop_rel"] = parts[1]

    # 2. Paths
    if os.environ.get("CD2_FUSE_MOUNT_ROOT", "").strip():
        cfg["paths"]["cd2_fuse_mount_root"] = os.environ["CD2_FUSE_MOUNT_ROOT"].strip().rstrip("/")
    if os.environ.get("OFFLINE_DROP_REL", "").strip():
        cfg["paths"]["offline_drop_rel"] = os.environ["OFFLINE_DROP_REL"].strip().strip("/")
    for env_k, rel_k in (
        ("SCRAPE_SOURCE_REL", "source_rel"),
        ("SCRAPE_ADS_REL", "ads_rel"),
        ("SCRAPE_OUTPUT_REL", "output_rel"),
        ("SCRAPE_QUARANTINE_REL", "quarantine_rel"),
    ):
        if os.environ.get(env_k, "").strip():
            cfg["paths"]["scrape_dirs"][rel_k] = os.environ[env_k].strip().strip("/")
    if os.environ.get("M3U8_OUTPUT_ROOT", "").strip():
        cfg["paths"]["m3u8_output_dir"] = os.environ["M3U8_OUTPUT_ROOT"].strip().rstrip("/")
    if os.environ.get("M3U8_DISPLAY_LABEL", "").strip():
        cfg["paths"]["m3u8_display_label"] = os.environ["M3U8_DISPLAY_LABEL"].strip()

    ext_env_map = {
        "STASH_JAPANESE_DB": "japanese_db",
        "STASH_PERFORMER_ENRICH_DB": "performer_enrich_db",
        "STASHBOX_WESTERN_DB": "stashbox_db",
        "STASHBOX_CANONICAL_DB": "canonical_db",
        "JAVDB_WESTERN_DB": "javdb_western_db",
        "STASH_LIBRARY_INDEX": "library_index_db",
        "STASH_LIBRARY_STATE": "library_pending_db",
        "STASH_JHS_SYNC_DB": "jhs_sync_db",
    }
    for env_k, db_k in ext_env_map.items():
        if os.environ.get(env_k, "").strip():
            cfg["paths"]["external_dbs"][db_k] = os.environ[env_k].strip()

    # 3. Stash
    if os.environ.get("STASH_GRAPHQL_URL", "").strip():
        cfg["stash"]["graphql_url"] = os.environ["STASH_GRAPHQL_URL"].strip()
    elif os.environ.get("STASH_INTERNAL_ORIGIN", "").strip():
        cfg["stash"]["graphql_url"] = os.environ["STASH_INTERNAL_ORIGIN"].strip().rstrip("/") + "/graphql"
    elif os.environ.get("STASH_ORIGIN", "").strip():
        cfg["stash"]["graphql_url"] = os.environ["STASH_ORIGIN"].strip().rstrip("/") + "/graphql"

    stash_key = os.environ.get("STASH_API_KEY", "").strip()
    if not stash_key and os.environ.get("STASH_API_KEY_FILE", "").strip():
        stash_key = _read_secret_file(os.environ["STASH_API_KEY_FILE"])
    if stash_key:
        cfg["stash"]["api_key"] = stash_key

    if os.environ.get("STASH_SQLITE_RO_PATH", "").strip():
        cfg["stash"]["sqlite_ro_path"] = os.environ["STASH_SQLITE_RO_PATH"].strip()
    cfg["stash"]["trust_same_origin_proxy"] = _env_bool(
        "STASH_TRUST_SAME_ORIGIN_PROXY", cfg["stash"]["trust_same_origin_proxy"]
    )
    extra_origins = _env_list("STASH_ALLOWED_ORIGINS", [])
    if os.environ.get("STASH_ORIGIN", "").strip():
        origin_val = os.environ["STASH_ORIGIN"].strip().rstrip("/")
        if origin_val not in extra_origins:
            extra_origins.insert(0, origin_val)
    if extra_origins:
        cfg["stash"]["extra_allowed_origins"] = [o.rstrip("/") for o in extra_origins if o.strip()]

    # 4. Network & Sources
    proxy = (
        os.environ.get("OUTBOUND_PROXY", "").strip()
        or os.environ.get("M3U8_PROXY", "").strip()
        or os.environ.get("JAPANESE_PROXY", "").strip()
    )
    if proxy:
        cfg["network"]["proxy_url"] = proxy
    if os.environ.get("FLARESOLVERR_URL", "").strip():
        cfg["network"]["flaresolverr_url"] = os.environ["FLARESOLVERR_URL"].strip()
    cfg["network"]["enable_western_playback"] = _env_bool(
        "ENABLE_WESTERN_PLAYBACK", cfg["network"]["enable_western_playback"]
    )
    cfg["network"]["enable_missav"] = _env_bool("ENABLE_MISSAV", cfg["network"]["enable_missav"])
    cfg["network"]["enable_m3u8"] = _env_bool("ENABLE_M3U8", cfg["network"]["enable_m3u8"])
    cfg["network"]["m3u8_download_timeout"] = _env_int(
        "M3U8_DOWNLOAD_TIMEOUT", cfg["network"]["m3u8_download_timeout"], 300
    )

    raw_sources = [
        s.lower() for s in _env_list("STASH_115_JAPANESE_SOURCES", cfg["sources"]["japanese_sources"])
        if s.lower() in {"sukebei", "u9a9"}
    ]
    if raw_sources:
        cfg["sources"]["japanese_sources"] = raw_sources
    if os.environ.get("U9A9_BASE_URL", "").strip():
        cfg["sources"]["u9a9_base_url"] = os.environ["U9A9_BASE_URL"].strip().rstrip("/") + "/"
    cfg["sources"]["magnet_worker_enabled"] = _env_bool(
        "STASH_115_MAGNET_WORKER_ENABLED", cfg["sources"]["magnet_worker_enabled"]
    )
    cfg["sources"]["prefetch_enabled"] = _env_bool(
        "STASH_115_MAGNET_PREFETCH_ENABLED", cfg["sources"]["prefetch_enabled"]
    )
    cfg["sources"]["prefetch_batch"] = _env_int(
        "STASH_115_MAGNET_PREFETCH_BATCH", cfg["sources"]["prefetch_batch"], 1
    )
    cfg["sources"]["prefetch_low_watermark"] = _env_int(
        "STASH_115_MAGNET_PREFETCH_LOW_WATERMARK",
        max(cfg["sources"]["prefetch_batch"], cfg["sources"]["prefetch_low_watermark"]),
        cfg["sources"]["prefetch_batch"],
    )
    cfg["sources"]["prefetch_interval"] = _env_int(
        "STASH_115_MAGNET_PREFETCH_INTERVAL", cfg["sources"]["prefetch_interval"], 5
    )
    if os.environ.get("FIRECRAWL_API_KEY", "").strip():
        cfg["sources"]["firecrawl_api_key"] = os.environ["FIRECRAWL_API_KEY"].strip()

    # 5. Postprocess & Library Marker
    cfg["postprocess"]["enabled"] = _env_bool(
        "STASH_115_POSTPROCESS_ENABLED", cfg["postprocess"]["enabled"]
    )
    if os.environ.get("STASH_115_POSTPROCESS_DRIVER", "").strip() in {"none", "command_hook", "webhook"}:
        cfg["postprocess"]["driver"] = os.environ["STASH_115_POSTPROCESS_DRIVER"].strip()
    elif cfg["postprocess"]["enabled"] and cfg["postprocess"]["driver"] == "none":
        cfg["postprocess"]["driver"] = "command_hook"
    cfg["postprocess"]["poll_seconds"] = _env_int("STASH_115_POSTPROCESS_POLL_SECONDS", 15, 5)
    cfg["postprocess"]["delay_seconds"] = _env_int("STASH_115_POSTPROCESS_DELAY_SECONDS", 600, 0)
    cfg["postprocess"]["wait_seconds"] = _env_int("STASH_115_POSTPROCESS_WAIT_SECONDS", 604800, 3600)
    cfg["postprocess"]["timeout_seconds"] = _env_int("STASH_115_PIPELINE_TIMEOUT", 3600, 60)
    if os.environ.get("STASH_115_CLEANUP_CMD", "").strip():
        cfg["postprocess"]["cleanup_cmd"] = os.environ["STASH_115_CLEANUP_CMD"].strip()
    elif os.environ.get("STASH_115_CLEANUP_SCRIPT", "").strip():
        cfg["postprocess"]["cleanup_cmd"] = f"bash {os.environ['STASH_115_CLEANUP_SCRIPT'].strip()} {{mode}} -- {{drop_path}}"
    if os.environ.get("STASH_115_NORMALIZE_CMD", "").strip():
        cfg["postprocess"]["normalize_cmd"] = os.environ["STASH_115_NORMALIZE_CMD"].strip()
    elif os.environ.get("STASH_115_NORMALIZE_SCRIPT", "").strip():
        cfg["postprocess"]["normalize_cmd"] = f"python3 {os.environ['STASH_115_NORMALIZE_SCRIPT'].strip()} --apply --only={{folder_name}}"
    if os.environ.get("STASH_115_PIPELINE_CMD", "").strip():
        cfg["postprocess"]["pipeline_cmd"] = os.environ["STASH_115_PIPELINE_CMD"].strip()
    elif os.environ.get("STASH_115_PIPELINE_SCRIPT", "").strip():
        cfg["postprocess"]["pipeline_cmd"] = f"bash {os.environ['STASH_115_PIPELINE_SCRIPT'].strip()} --once {{extra_flags}} --only={{folder_name}}"
    if os.environ.get("STASH_115_POSTPROCESS_WEBHOOK_URL", "").strip():
        cfg["postprocess"]["webhook_url"] = os.environ["STASH_115_POSTPROCESS_WEBHOOK_URL"].strip()

    cfg["library_marker"]["enabled"] = _env_bool(
        "STASH_LIBRARY_MARKER_ENABLED", cfg["library_marker"]["enabled"]
    )
    if os.environ.get("STASH_LIBRARY_TAG_NAME", "").strip():
        cfg["library_marker"]["tag_name"] = os.environ["STASH_LIBRARY_TAG_NAME"].strip()

    # 6. JHS & Workers
    if os.environ.get("JHS_PRIMARY_URL", "").strip():
        cfg["jhs"]["primary_url"] = os.environ["JHS_PRIMARY_URL"].strip().rstrip("/")
    if os.environ.get("JHS_FALLBACK_URL", "").strip():
        cfg["jhs"]["fallback_url"] = os.environ["JHS_FALLBACK_URL"].strip().rstrip("/")
    if os.environ.get("JHS_TLS_HOSTNAME", "").strip():
        cfg["jhs"]["tls_hostname"] = os.environ["JHS_TLS_HOSTNAME"].strip()
    if os.environ.get("JHS_USER", "").strip():
        cfg["jhs"]["username"] = os.environ["JHS_USER"].strip()
    jhs_pass = os.environ.get("JHS_PASSWORD", "").strip()
    if not jhs_pass and os.environ.get("JHS_CONFIG_FILE", "").strip():
        jhs_pass = _read_dotenv_key(os.environ["JHS_CONFIG_FILE"], "JHS_ADMIN_PASS", "JHS_PASSWORD")
    if jhs_pass:
        cfg["jhs"]["password"] = jhs_pass
    cfg["jhs"]["timeout"] = _env_float("JHS_TIMEOUT", 8.0, 2.0)
    cfg["jhs"]["cache_ttl"] = _env_float("JHS_CACHE_TTL", 60.0, 5.0)
    if os.environ.get("JHS_ENABLED") is not None:
        cfg["jhs"]["enabled"] = _env_bool("JHS_ENABLED", False)
    else:
        cfg["jhs"]["enabled"] = bool(cfg["jhs"]["password"] and (cfg["jhs"]["primary_url"] or cfg["jhs"]["fallback_url"]))

    cfg["workers"]["filter_confirm_threshold"] = min(
        10000, _env_int("STASH_115_FILTER_CONFIRM_THRESHOLD", cfg["workers"]["filter_confirm_threshold"], 10)
    )
    cfg["workers"]["max_filter_batch_size"] = min(
        20000, _env_int("STASH_115_MAX_FILTER_BATCH_SIZE", cfg["workers"]["max_filter_batch_size"], 50)
    )
    cfg["workers"]["shadow_readonly"] = is_forced_shadow_mode() or _env_bool("WORKER_SHADOW_READONLY", False)
    cfg["workers"]["jhs_sync_enabled"] = _env_bool("WORKER_JHS_SYNC_ENABLED", False)
    cfg["workers"]["library_marker_enabled"] = _env_bool("WORKER_LIBRARY_MARKER_ENABLED", False)
    cfg["workers"]["japanese_crawl_enabled"] = _env_bool("WORKER_JAPANESE_CRAWL_ENABLED", False)
    cfg["workers"]["performer_enrich_enabled"] = _env_bool("WORKER_PERFORMER_ENRICH_ENABLED", False)

    # 7. AI Subtitle
    cfg["ai_subtitle"]["enabled"] = _env_bool("AI_SUBTITLE_ENABLED", cfg["ai_subtitle"]["enabled"])
    if os.environ.get("AI_SUBTITLE_MODE", "").strip().lower() in {"api", "worker"}:
        cfg["ai_subtitle"]["mode"] = os.environ["AI_SUBTITLE_MODE"].strip().lower()
    for env_k, cfg_k in (
        ("AI_SUBTITLE_ASR_URL", "asr_url"),
        ("AI_SUBTITLE_ASR_API_KEY", "asr_api_key"),
        ("AI_SUBTITLE_ASR_MODEL", "asr_model"),
        ("AI_SUBTITLE_LLM_URL", "llm_url"),
        ("AI_SUBTITLE_LLM_API_KEY", "llm_api_key"),
        ("AI_SUBTITLE_LLM_MODEL", "llm_model"),
        ("AI_SUBTITLE_WORKER_URL", "worker_url"),
        ("AI_SUBTITLE_WORKER_TOKEN", "worker_token"),
        ("AI_SUBTITLE_AUDIO_PROXY", "audio_proxy"),
        ("AI_SUBTITLE_TAG_ID", "subtitle_tag_id"),
    ):
        val_env = os.environ.get(env_k, "").strip()
        if val_env:
            cfg["ai_subtitle"][cfg_k] = val_env
    cfg["ai_subtitle"]["llm_disable_thinking"] = _env_bool(
        "AI_SUBTITLE_LLM_DISABLE_THINKING", cfg["ai_subtitle"]["llm_disable_thinking"]
    )
    cfg["ai_subtitle"]["daily_auto_limit"] = _env_int("AI_SUBTITLE_DAILY_AUTO_LIMIT", cfg["ai_subtitle"]["daily_auto_limit"], 0)
    cfg["ai_subtitle"]["auto_start_hour"] = _env_int("AI_SUBTITLE_AUTO_START_HOUR", cfg["ai_subtitle"]["auto_start_hour"], 0)
    cfg["ai_subtitle"]["auto_end_hour"] = _env_int("AI_SUBTITLE_AUTO_END_HOUR", cfg["ai_subtitle"]["auto_end_hour"], 0)

    return cfg


def _deep_merge(base: dict[str, Any], override: dict[str, Any]) -> dict[str, Any]:
    out = copy.deepcopy(base)
    for k, v in (override or {}).items():
        if k not in out:
            continue
        if isinstance(out[k], dict) and isinstance(v, dict):
            out[k] = _deep_merge(out[k], v)
        else:
            out[k] = copy.deepcopy(v)
    return out


def _normalize_config(cfg: dict[str, Any]) -> dict[str, Any]:
    """Coerce and sanitize loaded configuration values."""
    cfg["cd2"]["enabled"] = bool(cfg["cd2"].get("enabled", True))
    cfg["cd2"]["grpc_addr"] = str(cfg["cd2"].get("grpc_addr") or "host.docker.internal:19798").strip()
    if cfg["cd2"].get("auth_mode") not in {"api_token", "password", "sqlite_legacy"}:
        cfg["cd2"]["auth_mode"] = "api_token"
    cloud_root = str(cfg["cd2"].get("cloud_root") or "").strip()
    if cloud_root:
        cloud_root = "/" + cloud_root.strip("/")
    cfg["cd2"]["cloud_root"] = cloud_root

    fuse_root = str(cfg["paths"].get("cd2_fuse_mount_root") or "/cd2-mount/115").strip().rstrip("/")
    cfg["paths"]["cd2_fuse_mount_root"] = fuse_root or "/cd2-mount/115"
    drop_rel = str(cfg["paths"].get("offline_drop_rel") or "").strip().strip("/")
    cfg["paths"]["offline_drop_rel"] = drop_rel or "已去除垃圾文件待刮削/未处理"

    scrape_dirs = cfg["paths"].get("scrape_dirs")
    if not isinstance(scrape_dirs, dict):
        scrape_dirs = {}
    defaults_scrape = standard_defaults()["paths"]["scrape_dirs"]
    for key, def_val in defaults_scrape.items():
        val = str(scrape_dirs.get(key) or def_val).strip().strip("/")
        scrape_dirs[key] = val or def_val
    cfg["paths"]["scrape_dirs"] = scrape_dirs

    mappings = cfg["paths"].get("stash_media_mappings")
    if not isinstance(mappings, list):
        mappings = []
    clean_mappings = []
    for item in mappings[:50]:
        if isinstance(item, dict):
            src = str(item.get("host_or_fuse_prefix") or "").strip()
            dst = str(item.get("stash_container_prefix") or "").strip()
            if src and dst:
                clean_mappings.append({"host_or_fuse_prefix": src, "stash_container_prefix": dst})
    cfg["paths"]["stash_media_mappings"] = clean_mappings

    cfg["paths"]["m3u8_output_dir"] = (
        str(cfg["paths"].get("m3u8_output_dir") or "/downloads/m3u8").strip().rstrip("/")
        or "/downloads/m3u8"
    )
    cfg["paths"]["m3u8_display_label"] = (
        str(cfg["paths"].get("m3u8_display_label") or "M3U8 下载目录").strip()
        or "M3U8 下载目录"
    )

    cfg["stash"]["graphql_url"] = (
        str(cfg["stash"].get("graphql_url") or "http://stash:9999/graphql").strip()
    )
    cfg["stash"]["sqlite_ro_path"] = str(cfg["stash"].get("sqlite_ro_path") or "").strip()
    cfg["stash"]["trust_same_origin_proxy"] = bool(cfg["stash"].get("trust_same_origin_proxy", True))
    extra_origins = cfg["stash"].get("extra_allowed_origins")
    if isinstance(extra_origins, str):
        extra_origins = [x.strip() for x in extra_origins.split(",") if x.strip()]
    elif not isinstance(extra_origins, list):
        extra_origins = []
    cfg["stash"]["extra_allowed_origins"] = [
        str(x).strip().rstrip("/") for x in extra_origins if str(x).strip()
    ]

    cfg["network"]["proxy_url"] = str(cfg["network"].get("proxy_url") or "").strip()
    cfg["network"]["flaresolverr_url"] = str(cfg["network"].get("flaresolverr_url") or "").strip()
    cfg["network"]["enable_western_playback"] = bool(cfg["network"].get("enable_western_playback", True))
    cfg["network"]["enable_missav"] = bool(cfg["network"].get("enable_missav", True))
    cfg["network"]["enable_m3u8"] = bool(cfg["network"].get("enable_m3u8", True))
    cfg["network"]["m3u8_download_timeout"] = max(
        300, int(cfg["network"].get("m3u8_download_timeout") or 21600)
    )

    raw_jsrc = cfg["sources"].get("japanese_sources")
    if isinstance(raw_jsrc, str):
        raw_jsrc = [s.strip() for s in raw_jsrc.split(",") if s.strip()]
    elif not isinstance(raw_jsrc, list):
        raw_jsrc = ["sukebei", "u9a9"]
    clean_jsrc = [str(s).strip().lower() for s in raw_jsrc if str(s).strip().lower() in {"sukebei", "u9a9"}]
    cfg["sources"]["japanese_sources"] = clean_jsrc or ["sukebei", "u9a9"]
    u9a9_url = str(cfg["sources"].get("u9a9_base_url") or "https://u9a9.com/").strip()
    cfg["sources"]["u9a9_base_url"] = u9a9_url.rstrip("/") + "/"
    cfg["sources"]["magnet_worker_enabled"] = bool(cfg["sources"].get("magnet_worker_enabled", True))
    cfg["sources"]["prefetch_enabled"] = bool(cfg["sources"].get("prefetch_enabled", False))
    cfg["sources"]["prefetch_batch"] = max(1, int(cfg["sources"].get("prefetch_batch") or 1000))
    cfg["sources"]["prefetch_low_watermark"] = max(
        cfg["sources"]["prefetch_batch"],
        int(cfg["sources"].get("prefetch_low_watermark") or 2000),
    )
    cfg["sources"]["prefetch_interval"] = max(5, int(cfg["sources"].get("prefetch_interval") or 5))

    cfg["postprocess"]["enabled"] = bool(cfg["postprocess"].get("enabled", False))
    if cfg["postprocess"].get("driver") not in {"none", "command_hook", "webhook"}:
        cfg["postprocess"]["driver"] = "command_hook" if cfg["postprocess"]["enabled"] else "none"
    cfg["postprocess"]["poll_seconds"] = max(5, int(cfg["postprocess"].get("poll_seconds") or 15))
    cfg["postprocess"]["delay_seconds"] = max(0, int(cfg["postprocess"].get("delay_seconds") or 600))
    cfg["postprocess"]["wait_seconds"] = max(3600, int(cfg["postprocess"].get("wait_seconds") or 604800))
    cfg["postprocess"]["timeout_seconds"] = max(60, int(cfg["postprocess"].get("timeout_seconds") or 3600))

    cfg["library_marker"]["enabled"] = bool(cfg["library_marker"].get("enabled", True))
    cfg["library_marker"]["tag_name"] = (
        str(cfg["library_marker"].get("tag_name") or "已在库中").strip() or "已在库中"
    )

    cfg["jhs"]["enabled"] = bool(cfg["jhs"].get("enabled", False))
    cfg["jhs"]["primary_url"] = str(cfg["jhs"].get("primary_url") or "").strip().rstrip("/")
    cfg["jhs"]["fallback_url"] = str(cfg["jhs"].get("fallback_url") or "").strip().rstrip("/")
    cfg["jhs"]["tls_hostname"] = str(cfg["jhs"].get("tls_hostname") or "").strip()
    cfg["jhs"]["username"] = str(cfg["jhs"].get("username") or "admin").strip() or "admin"
    cfg["jhs"]["timeout"] = max(2.0, float(cfg["jhs"].get("timeout") or 8.0))
    cfg["jhs"]["cache_ttl"] = max(5.0, float(cfg["jhs"].get("cache_ttl") or 60.0))

    try:
        raw_confirm_threshold = int(cfg["workers"].get("filter_confirm_threshold") or 500)
    except (TypeError, ValueError):
        raw_confirm_threshold = 500
    cfg["workers"]["filter_confirm_threshold"] = min(10000, max(10, raw_confirm_threshold))

    try:
        raw_max_batch_size = int(cfg["workers"].get("max_filter_batch_size") or 2000)
    except (TypeError, ValueError):
        raw_max_batch_size = 2000
    cfg["workers"]["max_filter_batch_size"] = min(20000, max(50, raw_max_batch_size))

    if is_forced_shadow_mode():
        cfg["workers"]["shadow_readonly"] = True
    else:
        cfg["workers"]["shadow_readonly"] = bool(cfg["workers"].get("shadow_readonly", False))
    for wk in (
        "jhs_sync_enabled",
        "library_marker_enabled",
        "japanese_crawl_enabled",
        "performer_enrich_enabled",
    ):
        cfg["workers"][wk] = bool(cfg["workers"].get(wk, False))

    ai = cfg.setdefault("ai_subtitle", {})
    ai["enabled"] = bool(ai.get("enabled", False))
    ai_mode = str(ai.get("mode") or "api").strip().lower()
    ai["mode"] = ai_mode if ai_mode in {"api", "worker"} else "api"
    ai["asr_url"] = sanitize_http_url(ai.get("asr_url") or "")
    ai["asr_model"] = str(ai.get("asr_model") or "whisper-large-v3-turbo").strip() or "whisper-large-v3-turbo"
    ai["llm_url"] = sanitize_http_url(ai.get("llm_url") or "")
    ai["llm_model"] = str(ai.get("llm_model") or "").strip()
    ai["llm_disable_thinking"] = bool(ai.get("llm_disable_thinking", False))
    ai["worker_url"] = sanitize_http_url(ai.get("worker_url") or "").rstrip("/")
    raw_ap = str(ai.get("audio_proxy") or "").strip()
    if raw_ap and re.match(r"^(?:https?|socks5h?)://\S+$", raw_ap, re.IGNORECASE) and not re.search(r"[\r\n\t\s]", raw_ap):
        ai["audio_proxy"] = raw_ap
    else:
        ai["audio_proxy"] = ""
    ai["worker_token"] = str(ai.get("worker_token") or "").strip()
    try:
        ai["daily_auto_limit"] = max(0, min(200, int(ai.get("daily_auto_limit") or 0)))
    except (TypeError, ValueError):
        ai["daily_auto_limit"] = 0
    try:
        ai["auto_start_hour"] = max(0, min(23, int(ai.get("auto_start_hour") if ai.get("auto_start_hour") is not None else 22)))
    except (TypeError, ValueError):
        ai["auto_start_hour"] = 22
    try:
        ai["auto_end_hour"] = max(0, min(23, int(ai.get("auto_end_hour") if ai.get("auto_end_hour") is not None else 8)))
    except (TypeError, ValueError):
        ai["auto_end_hour"] = 8
    tag_raw = str(ai.get("subtitle_tag_id") or "").strip()
    ai["subtitle_tag_id"] = tag_raw if tag_raw.isdigit() else ""

    return cfg


def derive_paths(cfg: dict[str, Any]) -> dict[str, str]:
    """Single source of truth for CD2 cloud destination and local FUSE directories."""
    cloud_root = str(cfg["cd2"].get("cloud_root") or "").strip().rstrip("/")
    fuse_root = str(cfg["paths"].get("cd2_fuse_mount_root") or "/cd2-mount/115").strip().rstrip("/")
    drop_rel = str(cfg["paths"].get("offline_drop_rel") or "").strip().strip("/")
    scrape = cfg["paths"].get("scrape_dirs") or {}

    cd2_offline_target = posixpath.join(cloud_root, drop_rel) if cloud_root and drop_rel else (cloud_root or "")
    local_drop_dir = posixpath.join(fuse_root, drop_rel) if drop_rel else fuse_root
    local_source_dir = posixpath.join(fuse_root, str(scrape.get("source_rel") or "已去除垃圾文件待刮削/源文件夹").strip("/"))
    local_ads_dir = posixpath.join(fuse_root, str(scrape.get("ads_rel") or "已去除垃圾文件待刮削/已去广告").strip("/"))
    local_output_dir = posixpath.join(fuse_root, str(scrape.get("output_rel") or "已去除垃圾文件待刮削/输出文件夹").strip("/"))
    local_quarantine_dir = posixpath.join(fuse_root, str(scrape.get("quarantine_rel") or "已去除垃圾文件待刮削/重复旧版待删除").strip("/"))

    return {
        "cd2_offline_target": cd2_offline_target,
        "cd2_offline_target_masked": redact_sensitive_text(cd2_offline_target),
        "local_fuse_root": fuse_root,
        "local_drop_dir": local_drop_dir,
        "local_source_dir": local_source_dir,
        "local_ads_dir": local_ads_dir,
        "local_output_dir": local_output_dir,
        "local_quarantine_dir": local_quarantine_dir,
        "m3u8_output_dir": cfg["paths"]["m3u8_output_dir"],
    }


def jhs_status_labels(cfg: dict[str, Any]) -> dict[str, str]:
    tag_name = str(cfg.get("library_marker", {}).get("tag_name") or "已在库中").strip() or "已在库中"
    return {
        "hasDown": tag_name,
        "hasWatch": "已观看",
        "filter": "质量差",
        "favorite": "收藏",
        "hasFail": "下载失败",
    }


class ConfigCenter:
    """Thread-safe hot-reloading configuration store."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._cached_config: dict[str, Any] | None = None
        self._last_stat_check: float = 0.0
        self._loaded_mtime_ns: int = -1
        self._version_counter: int = 0

    @staticmethod
    def _read_raw_persisted_file(path: str) -> dict[str, Any]:
        if not os.path.isfile(path):
            return {}
        try:
            with open(path, "r", encoding="utf-8") as handle:
                raw = json.load(handle)
            return raw if isinstance(raw, dict) else {}
        except (OSError, ValueError):
            return {}

    def _read_persisted_file(self, path: str) -> dict[str, Any]:
        raw = self._read_raw_persisted_file(path)
        if not raw:
            return {}
        decrypted = copy.deepcopy(raw)
        for sec, key in SECRET_FIELDS:
            if isinstance(decrypted.get(sec), dict) and key in decrypted[sec]:
                plain, dec_ok = _try_decrypt_secret(decrypted[sec][key])
                if dec_ok:
                    decrypted[sec][key] = plain
                else:
                    # Master key missing/mismatched: drop undecryptable override from
                    # in-memory merge so env fallback still works and raw ciphertext stays safe on disk.
                    decrypted[sec].pop(key, None)
        return decrypted

    def get_config(self, force_reload: bool = False) -> dict[str, Any]:
        now = time.monotonic()
        with self._lock:
            if (
                not force_reload
                and self._cached_config is not None
                and (now - self._last_stat_check) < 1.0
            ):
                return copy.deepcopy(self._cached_config)

            self._last_stat_check = now
            path = settings_file_path()
            try:
                mtime_ns = os.stat(path).st_mtime_ns
            except OSError:
                mtime_ns = 0

            if (
                not force_reload
                and self._cached_config is not None
                and mtime_ns == self._loaded_mtime_ns
            ):
                return copy.deepcopy(self._cached_config)

            tier2 = env_defaults()
            tier1 = self._read_persisted_file(path) if mtime_ns else {}
            merged = _normalize_config(_deep_merge(tier2, tier1))
            self._cached_config = merged
            self._loaded_mtime_ns = mtime_ns
            self._version_counter += 1
            return copy.deepcopy(merged)

    def get_masked_settings(self) -> dict[str, Any]:
        cfg = self.get_config()
        masked = copy.deepcopy(cfg)
        for sec, key in SECRET_FIELDS:
            secret_val = str((cfg.get(sec) or {}).get(key) or "")
            masked.setdefault(sec, {})[key] = {
                "configured": bool(secret_val),
                "masked": MASK_PLACEHOLDER if secret_val else "",
            }
        path = settings_file_path()
        exists = os.path.isfile(path)
        updated_at = os.path.getmtime(path) if exists else 0.0
        allow_cmd_edit = is_ui_cmd_edit_allowed()
        return {
            "allow_ui_cmd_edit": allow_cmd_edit,
            "settings": masked,
            "derived": derive_paths(cfg),
            "meta": {
                "settings_file_exists": exists,
                "updated_at": updated_at,
                "encryption_enabled": bool(os.environ.get("STASH_115_MASTER_KEY", "").strip() and Fernet is not None),
                "forced_shadow_mode": is_forced_shadow_mode(),
                "shadow_readonly": bool(cfg["workers"]["shadow_readonly"]),
                "allow_ui_cmd_edit": allow_cmd_edit,
            },
        }

    def get_ui_bootstrap(self) -> dict[str, Any]:
        cfg = self.get_config()
        derived = derive_paths(cfg)
        allow_cmd_edit = is_ui_cmd_edit_allowed()
        return {
            "ok": True,
            "allow_ui_cmd_edit": allow_cmd_edit,
            "features": {
                "cd2_enabled": bool(cfg["cd2"]["enabled"]),
                "jhs_enabled": bool(cfg["jhs"]["enabled"]),
                "postprocess_enabled": bool(cfg["postprocess"]["enabled"]),
                "library_marker_enabled": bool(cfg["library_marker"]["enabled"]),
                "western_playback_enabled": bool(cfg["network"]["enable_western_playback"]),
                "missav_enabled": bool(cfg["network"]["enable_missav"] and cfg["network"]["flaresolverr_url"]),
                "m3u8_enabled": bool(cfg["network"]["enable_m3u8"]),
                "shadow_readonly": bool(cfg["workers"]["shadow_readonly"]),
                "allow_ui_cmd_edit": allow_cmd_edit,
            },
            "labels": {
                "library_tag_name": cfg["library_marker"]["tag_name"],
                "m3u8_display_label": cfg["paths"]["m3u8_display_label"],
                "jhs_status_labels": jhs_status_labels(cfg),
            },
            "paths_summary": {
                "cloud_root_configured": bool(cfg["cd2"]["cloud_root"]),
                "offline_drop_rel": cfg["paths"]["offline_drop_rel"],
                "cd2_offline_target_masked": derived["cd2_offline_target_masked"],
                "local_drop_dir": derived["local_drop_dir"],
                "m3u8_output_dir": derived["m3u8_output_dir"],
            },
            "batch_limits": {
                "filter_confirm_threshold": int(cfg["workers"]["filter_confirm_threshold"]),
                "max_filter_batch_size": int(cfg["workers"]["max_filter_batch_size"]),
                "max_selection_size": 1000,
            },
        }

    def merge_unsaved_for_test(self, partial: dict[str, Any] | None) -> dict[str, Any]:
        """Merge unsaved UI form values over current effective config for test-* endpoints."""
        current = self.get_config()
        if not isinstance(partial, dict):
            return current
        payload = partial.get("settings") if isinstance(partial.get("settings"), dict) else partial
        cleaned = copy.deepcopy(payload)
        # Preserve effective secrets when form sends empty or masked placeholder
        for sec, key in SECRET_FIELDS:
            if not isinstance(cleaned.get(sec), dict) or key not in cleaned[sec]:
                continue
            incoming_val = cleaned[sec][key]
            resolved = self._resolve_secret_input(incoming_val, current[sec][key])
            cleaned[sec][key] = resolved
        if not is_ui_cmd_edit_allowed() and isinstance(cleaned.get("postprocess"), dict):
            for cmd_key in POSTPROCESS_CMD_KEYS:
                cleaned["postprocess"].pop(cmd_key, None)
        return _normalize_config(_deep_merge(current, cleaned))

    @staticmethod
    def _resolve_secret_input(incoming_val: Any, existing_val: str) -> str:
        if incoming_val is None:
            return existing_val
        if isinstance(incoming_val, dict):
            if incoming_val.get("clear") is True:
                return ""
            candidate = str(incoming_val.get("value") or "").strip()
            if not candidate or candidate == MASK_PLACEHOLDER:
                return existing_val
            return candidate
        if isinstance(incoming_val, str):
            stripped = incoming_val.strip()
            if stripped == CLEAR_SENTINEL:
                return ""
            if not stripped or stripped == MASK_PLACEHOLDER:
                return existing_val
            return stripped
        return existing_val

    def save_settings(self, incoming: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
        """Atomically persist settings.json with mode 0600 and preserve masked secrets."""
        if not isinstance(incoming, dict):
            raise ValueError("settings payload must be a JSON object")
        payload = incoming.get("settings") if isinstance(incoming.get("settings"), dict) else incoming

        with self._lock:
            path = settings_file_path()
            parent = os.path.dirname(os.path.abspath(path))
            os.makedirs(parent, mode=0o700, exist_ok=True)

            raw_disk = self._read_raw_persisted_file(path)
            persisted = self._read_persisted_file(path)
            template = standard_defaults()
            changed_keys: list[str] = []
            secret_actions: dict[tuple[str, str], str] = {}
            allow_cmd_edit = is_ui_cmd_edit_allowed()

            for section, sec_defaults in template.items():
                if section not in payload or not isinstance(payload[section], dict):
                    continue
                in_sec = payload[section]
                out_sec = persisted.setdefault(section, {})
                for key, def_val in sec_defaults.items():
                    if key not in in_sec:
                        continue
                    if section == "postprocess" and key in POSTPROCESS_CMD_KEYS and not allow_cmd_edit:
                        # Locked by default unless STASH_115_ALLOW_UI_CMD_EDIT=true:
                        # ignore incoming command template modifications and keep .env or disk values.
                        continue
                    is_secret = (section, key) in SECRET_FIELDS
                    in_val = in_sec[key]
                    if is_secret:
                        # Decide whether user explicitly cleared, changed, or left masked
                        if isinstance(in_val, dict) and in_val.get("clear") is True:
                            out_sec[key] = ""
                            secret_actions[(section, key)] = "cleared"
                            changed_keys.append(f"{section}.{key}(cleared)")
                        elif isinstance(in_val, str) and in_val.strip() == CLEAR_SENTINEL:
                            out_sec[key] = ""
                            secret_actions[(section, key)] = "cleared"
                            changed_keys.append(f"{section}.{key}(cleared)")
                        else:
                            raw_candidate = (
                                str(in_val.get("value") or "").strip()
                                if isinstance(in_val, dict)
                                else (in_val.strip() if isinstance(in_val, str) else "")
                            )
                            if raw_candidate and raw_candidate != MASK_PLACEHOLDER:
                                out_sec[key] = raw_candidate
                                secret_actions[(section, key)] = "updated"
                                changed_keys.append(f"{section}.{key}(updated)")
                            # Otherwise leave out_sec[key] untouched (preserving persisted or env secret)
                    elif isinstance(def_val, dict) and isinstance(in_val, dict):
                        sub = out_sec.setdefault(key, {})
                        for sub_k in def_val:
                            if sub_k in in_val and sub.get(sub_k) != in_val[sub_k]:
                                sub[sub_k] = in_val[sub_k]
                                changed_keys.append(f"{section}.{key}.{sub_k}")
                    else:
                        if out_sec.get(key) != in_val:
                            out_sec[key] = in_val
                            changed_keys.append(f"{section}.{key}")

            # Validate merged result before writing to disk
            candidate_merged = _normalize_config(_deep_merge(env_defaults(), persisted))

            # Encrypt secrets for disk persistence; NEVER overwrite existing enc:v1: ciphertext
            # with "" when STASH_115_MASTER_KEY is missing or mismatched unless explicitly cleared/updated.
            to_disk = copy.deepcopy(persisted)
            for sec, key in SECRET_FIELDS:
                action = secret_actions.get((sec, key), "unchanged")
                raw_stored = (raw_disk.get(sec) or {}).get(key) if isinstance(raw_disk.get(sec), dict) else None
                if action == "cleared":
                    to_disk.setdefault(sec, {})[key] = ""
                elif action == "updated":
                    plain_val = str((to_disk.get(sec) or {}).get(key) or "")
                    to_disk.setdefault(sec, {})[key] = _encrypt_secret(plain_val) if plain_val else ""
                else:
                    if isinstance(raw_stored, str) and raw_stored.startswith(ENC_PREFIX):
                        to_disk.setdefault(sec, {})[key] = raw_stored
                    elif isinstance(to_disk.get(sec), dict) and key in to_disk[sec] and to_disk[sec][key]:
                        to_disk[sec][key] = _encrypt_secret(str(to_disk[sec][key]))

            fd, tmp_path = tempfile.mkstemp(prefix=".settings-", suffix=".tmp", dir=parent)
            try:
                os.fchmod(fd, 0o600)
                with os.fdopen(fd, "w", encoding="utf-8") as handle:
                    json.dump(to_disk, handle, ensure_ascii=False, indent=2, sort_keys=True)
                    handle.write("\n")
                    handle.flush()
                    os.fsync(handle.fileno())
                os.replace(tmp_path, path)
                os.chmod(path, 0o600)
                tmp_path = ""
            finally:
                if tmp_path and os.path.exists(tmp_path):
                    try:
                        os.unlink(tmp_path)
                    except OSError:
                        pass

            # Immediate reload so current process sees changes with 0 latency
            self._cached_config = candidate_merged
            try:
                self._loaded_mtime_ns = os.stat(path).st_mtime_ns
            except OSError:
                self._loaded_mtime_ns = 0
            self._last_stat_check = time.monotonic()
            self._version_counter += 1

        return self.get_masked_settings(), changed_keys


_CENTER = ConfigCenter()


def get_config(force_reload: bool = False) -> dict[str, Any]:
    return _CENTER.get_config(force_reload=force_reload)


def get_masked_settings() -> dict[str, Any]:
    return _CENTER.get_masked_settings()


def get_ui_bootstrap() -> dict[str, Any]:
    return _CENTER.get_ui_bootstrap()


def save_settings(incoming: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    return _CENTER.save_settings(incoming)


def merge_unsaved_for_test(partial: dict[str, Any] | None) -> dict[str, Any]:
    return _CENTER.merge_unsaved_for_test(partial)


def is_origin_allowed(origin: str, headers: Any, cfg: dict[str, Any] | None = None) -> bool:
    """Validate browser Origin against extra_allowed_origins and optional same-origin proxy Host."""
    origin = (origin or "").strip().rstrip("/")
    if not origin:
        return False
    cfg = cfg or get_config()
    allowed = {o.rstrip("/").lower() for o in (cfg["stash"].get("extra_allowed_origins") or []) if o}
    if origin.lower() in allowed:
        return True
    if not cfg["stash"].get("trust_same_origin_proxy", True):
        return False
    try:
        parsed = urlsplit(origin)
    except ValueError:
        return False
    origin_scheme = parsed.scheme.lower()
    if origin_scheme not in {"http", "https"} or not parsed.netloc:
        return False
    xfp = str(headers.get("X-Forwarded-Proto") or "").split(",", 1)[0].strip().lower()
    if xfp == "https" and origin_scheme != "https":
        return False
    origin_netloc = parsed.netloc.lower()
    origin_host_only = (parsed.hostname or "").lower()
    origin_default_port = (parsed.port is None) or (
        (parsed.scheme.lower() == "http" and parsed.port == 80)
        or (parsed.scheme.lower() == "https" and parsed.port == 443)
    )

    candidate_hosts: list[str] = []
    xfh = str(headers.get("X-Forwarded-Host") or "").split(",", 1)[0].strip().lower()
    if xfh:
        candidate_hosts.append(xfh)
    host_hdr = str(headers.get("Host") or "").strip().lower()
    if host_hdr and host_hdr not in candidate_hosts:
        candidate_hosts.append(host_hdr)

    for req_host in candidate_hosts:
        if req_host == origin_netloc:
            return True
        req_host_only = req_host.split(":", 1)[0]
        req_has_port = ":" in req_host and not req_host.endswith((":80", ":443"))
        if origin_default_port and not req_has_port and req_host_only == origin_host_only:
            return True
    return False
