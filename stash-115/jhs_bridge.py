#!/usr/bin/env python3
"""Bridge Stash scene status to the JHS sync API via unified stash115_config."""

from __future__ import annotations

import hashlib
import re
import threading
import time
from datetime import datetime
from typing import Any
from urllib.parse import urlsplit

import ijson
import requests
from requests.adapters import HTTPAdapter

from common.stash_client import read_scene_identities as _read_identities
import stash115_config
from uncensored_identity import query_variants, uncensored_key


DEFAULT_STATUS_LABELS = {
    "hasDown": "已在库中",
    "hasWatch": "已观看",
    "filter": "质量差",
    "favorite": "收藏",
    "hasFail": "下载失败",
}
LOCAL_STATUS_PRIORITY = ("filter", "hasWatch", "hasDown", "favorite", "hasFail")

_snapshot_lock = threading.RLock()
_snapshot_cache: dict[str, Any] | None = None
_snapshot_at = 0.0
_token_lock = threading.Lock()
_token_cache: dict[tuple[tuple[str, ...], str, str], tuple[str, float]] = {}


def current_status_labels(cfg: dict[str, Any] | None = None) -> dict[str, str]:
    cfg = cfg or stash115_config.get_config()
    return stash115_config.jhs_status_labels(cfg)


def load_config(override_cfg: dict[str, Any] | None = None) -> dict[str, Any]:
    cfg = override_cfg or stash115_config.get_config()
    jhs_cfg = cfg["jhs"]
    primary = str(jhs_cfg.get("primary_url") or "").strip().rstrip("/")
    fallback = str(jhs_cfg.get("fallback_url") or "").strip().rstrip("/")
    bases: list[str] = []
    for base in (primary, fallback):
        if base and base not in bases:
            bases.append(base)
    password = str(jhs_cfg.get("password") or "")
    enabled = bool(jhs_cfg.get("enabled")) and bool(password) and bool(bases)
    return {
        "bases": bases,
        "user": str(jhs_cfg.get("username") or "admin"),
        "password": password,
        "enabled": enabled,
        "stash_db": str(cfg["stash"].get("sqlite_ro_path") or ""),
        "timeout": max(2.0, float(jhs_cfg.get("timeout") or 8.0)),
        "cache_ttl": max(5.0, float(jhs_cfg.get("cache_ttl") or 60.0)),
        "proxy": str(cfg["network"].get("proxy_url") or "").strip(),
        "tls_hostname": str(jhs_cfg.get("tls_hostname") or "").strip(),
        "status_labels": current_status_labels(cfg),
        "shadow_readonly": bool(cfg["workers"].get("shadow_readonly", False)),
    }


def normalize_status(value: str, cfg: dict[str, Any] | None = None) -> str:
    labels = current_status_labels(cfg)
    aliases = {
        **{k: k for k in labels},
        "已下载": "hasDown",
        "已在库中": "hasDown",
        labels["hasDown"]: "hasDown",
        "已观看": "hasWatch",
        "屏蔽": "filter",
        "质量差": "filter",
        "收藏": "favorite",
        "下载失败": "hasFail",
    }
    text = str(value or "").strip()
    return aliases.get(text, text if text in labels or text == "" else "")


def compact_code(value: str) -> str:
    text = str(value or "").strip()
    if not text:
        return ""
    fc2 = re.search(r"FC2(?:[-_ ]*PPV)?[-_ ]*(\d{5,10})(?!\d)", text, re.I)
    if fc2:
        return "FC2:" + fc2.group(1)
    uncensored = uncensored_key(text)
    if uncensored:
        return uncensored
    return re.sub(r"[^A-Z0-9]", "", text.upper())


def javdb_vid(value: str) -> str:
    text = str(value or "").strip()
    match = re.search(r"(?:^|javdb\.com)(/v/[A-Za-z0-9]+)(?:[/?#]|$)", text, re.I)
    return "/v/" + match.group(1).split("/v/", 1)[1].lower() if match else ""


def normalize_url(value: str) -> str:
    text = str(value or "").strip()
    if not text:
        return ""
    try:
        parsed = urlsplit(text)
    except ValueError:
        return ""
    host = (parsed.hostname or "").lower()
    path = re.sub(r"/(?:cn|ja|en)(?=/)", "", parsed.path or "/", flags=re.I)
    path = re.sub(r"/+", "/", path).rstrip("/") or "/"
    if not host:
        return ""
    if host in {"javdb.com", "www.javdb.com"}:
        vid = javdb_vid(path)
        return "javdb:" + vid if vid else ""
    if host in {"123av.com", "www.123av.com"}:
        return "123av:" + path.lower()
    return host + ":" + path.lower()


def _record_keys(record: dict) -> tuple[set[str], set[str]]:
    code = compact_code(str(record.get("carNum") or ""))
    url = normalize_url(str(record.get("url") or ""))
    return ({code} if code else set()), ({url} if url else set())


def build_snapshot(cars: list[dict]) -> dict[str, Any]:
    records = [dict(item) for item in (cars or []) if isinstance(item, dict)]
    code_index: dict[str, set[int]] = {}
    url_index: dict[str, set[int]] = {}
    for index, record in enumerate(records):
        codes, urls = _record_keys(record)
        for key in codes:
            code_index.setdefault(key, set()).add(index)
        for key in urls:
            url_index.setdefault(key, set()).add(index)
    return {
        "records": records,
        "code": code_index,
        "url": url_index,
        "fetched_at": time.time(),
    }


def _source_url_conflict(scene: dict, record: dict) -> bool:
    record_url = normalize_url(str(record.get("url") or ""))
    if not record_url.startswith(("123av:", "javdb:")):
        return False
    source = record_url.split(":", 1)[0] + ":"
    for value in list(scene.get("urls") or []) + list(scene.get("stash_ids") or []):
        scene_url = normalize_url(str(value or ""))
        if scene_url.startswith(source) and scene_url != record_url:
            return True
    return False


def _candidate_records(scene: dict, snapshot: dict[str, Any]) -> list[dict]:
    code_indexes: set[int] = set()
    url_indexes: set[int] = set()
    code = compact_code(str(scene.get("code") or ""))
    if code:
        code_indexes.update(snapshot["code"].get(code, set()))
    for value in list(scene.get("urls") or []) + list(scene.get("stash_ids") or []):
        url = normalize_url(str(value or ""))
        if url:
            url_indexes.update(snapshot["url"].get(url, set()))
            vid = javdb_vid(str(value or ""))
            if vid:
                url_indexes.update(snapshot["url"].get("javdb:" + vid, set()))
    records = snapshot["records"]
    output = []
    for index in sorted(code_indexes | url_indexes):
        record = records[index]
        if index in url_indexes or not _source_url_conflict(scene, record):
            output.append(record)
    return output


def match_record(scene: dict, snapshot: dict[str, Any]) -> dict | None:
    candidates = _candidate_records(scene, snapshot)
    if not candidates:
        return None
    unique = {}
    for record in candidates:
        unique[str(record.get("carNum") or "") + "\n" + str(record.get("url") or "")] = record
    return next(iter(unique.values())) if len(unique) == 1 else None


def local_status(scene: dict, labels: dict[str, str] | None = None) -> str:
    labels = labels or current_status_labels()
    tags = set(str(value) for value in (scene.get("tags") or []))
    for status in LOCAL_STATUS_PRIORITY:
        if labels[status] in tags:
            return status
    return ""


def read_scene_identities(scene_ids, db_path: str = "", cookie: str = "") -> dict[str, dict[str, Any]]:
    labels = current_status_labels()
    return _read_identities(scene_ids, labels.values(), db_path=db_path, cookie=cookie)


class _HostnameAssertingAdapter(HTTPAdapter):
    def __init__(self, expected_hostname: str, **kwargs) -> None:
        self.expected_hostname = expected_hostname
        super().__init__(**kwargs)

    def init_poolmanager(self, connections, maxsize, block=False, **pool_kwargs):
        pool_kwargs["assert_hostname"] = self.expected_hostname
        return super().init_poolmanager(connections, maxsize, block, **pool_kwargs)


def _request(config: dict[str, Any], method: str, path: str, **kwargs):
    if not config.get("bases"):
        raise RuntimeError("JHS URL 未配置")
    error = None
    for base in config["bases"]:
        session = requests.Session()
        keep_open = False
        session.trust_env = False
        if config.get("proxy"):
            session.proxies = {"http": str(config["proxy"]), "https": str(config["proxy"])}
        if config.get("tls_hostname"):
            session.mount("https://", _HostnameAssertingAdapter(str(config["tls_hostname"])))
        try:
            response = session.request(method, str(base) + path, timeout=config["timeout"], **kwargs)
            if response.status_code < 500:
                if kwargs.get("stream"):
                    keep_open = True
                    response._jhs_session = session
                return response, str(base)
            error = RuntimeError(f"JHS HTTP {response.status_code}")
        except Exception as exc:
            error = exc
        finally:
            if not keep_open:
                session.close()
    raise RuntimeError(f"JHS unavailable: {error!r}")


def _login(config: dict[str, Any], force: bool = False) -> str:
    password = str(config["password"])
    key = (
        tuple(str(v) for v in config["bases"]),
        str(config["user"]),
        hashlib.sha256(password.encode("utf-8")).hexdigest(),
    )
    now = time.time()
    if not force:
        with _token_lock:
            cached = _token_cache.get(key)
            if cached and cached[1] > now:
                return cached[0]
    response, _ = _request(
        config,
        "POST",
        "/api/login",
        json={"username": config["user"], "password": password},
    )
    if response.status_code != 200:
        raise RuntimeError(f"JHS login HTTP {response.status_code}")
    payload = response.json()
    token = payload.get("token")
    if not token:
        raise RuntimeError("JHS login response has no token")
    expires_at = float(payload.get("expiresAt") or 0) / 1000.0
    if expires_at <= now:
        expires_at = now + 3600
    with _token_lock:
        _token_cache[key] = (str(token), max(now + 30, expires_at - 60))
    return str(token)


def test_connectivity(override_full_cfg: dict[str, Any] | None = None) -> dict[str, Any]:
    config = load_config(override_full_cfg)
    if not config["bases"]:
        return {"configured": False, "ok": True, "skipped": True, "message": "未配置 JHS 地址（已跳过）"}
    if not config["password"]:
        return {"configured": False, "ok": False, "error": "已填 JHS 地址但未配置 JHS 密码"}
    started = time.monotonic()
    try:
        token = _login(config, force=True)
        resp, base = _request(
            config, "GET", "/api/sync/status", headers={"Authorization": "Bearer " + token}
        )
        if resp.status_code != 200:
            return {
                "configured": True,
                "ok": False,
                "latency_ms": round((time.monotonic() - started) * 1000, 1),
                "error": f"JHS status HTTP {resp.status_code}",
            }
        return {
            "configured": True,
            "ok": True,
            "active_endpoint": base,
            "latency_ms": round((time.monotonic() - started) * 1000, 1),
        }
    except Exception as exc:
        return {
            "configured": True,
            "ok": False,
            "latency_ms": round((time.monotonic() - started) * 1000, 1),
            "error": f"{type(exc).__name__}: {exc}",
        }


def fetch_snapshot(config: dict[str, Any] | None = None, force: bool = False) -> dict[str, Any]:
    global _snapshot_cache, _snapshot_at
    config = config or load_config()
    if not config["enabled"]:
        raise RuntimeError("JHS 协同未启用或未配置凭据")
    with _snapshot_lock:
        if not force and _snapshot_cache and time.time() - _snapshot_at < config["cache_ttl"]:
            return _snapshot_cache
        token = _login(config)
        response, _ = _request(
            config, "GET", "/api/dashboard/data", headers={"Authorization": "Bearer " + token}
        )
        if response.status_code != 200:
            raise RuntimeError(f"JHS dashboard HTTP {response.status_code}")
        _snapshot_cache = build_snapshot(response.json().get("cars", []))
        _snapshot_at = time.time()
        return _snapshot_cache


def _fetch_target_snapshot_legacy(
    wanted_codes: set[str], wanted_urls: set[str], config: dict[str, Any]
) -> dict[str, Any]:
    token = _login(config)
    response, _ = _request(
        config, "GET", "/api/dashboard/data", stream=True, headers={"Authorization": "Bearer " + token}
    )
    try:
        if response.status_code != 200:
            raise RuntimeError(f"JHS dashboard HTTP {response.status_code}")
        records = []
        for record in ijson.items(response.raw, "cars.item"):
            if not isinstance(record, dict):
                continue
            codes, urls = _record_keys(record)
            if codes & wanted_codes or urls & wanted_urls:
                records.append(record)
        return build_snapshot(records)
    finally:
        response.close()
        session = getattr(response, "_jhs_session", None)
        if session is not None:
            session.close()


def fetch_target_snapshot(scene_ids, config: dict[str, Any] | None = None) -> dict[str, Any]:
    config = config or load_config()
    if not config["enabled"]:
        raise RuntimeError("JHS 协同未启用或未配置凭据")
    scenes = read_scene_identities(scene_ids, str(config["stash_db"]))
    wanted_codes: set[str] = set()
    wanted_urls: set[str] = set()
    raw_codes: set[str] = set()
    raw_urls: set[str] = set()
    for scene in scenes.values():
        raw_code = str(scene.get("code") or "").strip()
        if raw_code:
            raw_codes.add(raw_code)
        code = compact_code(raw_code)
        if code:
            wanted_codes.add(code)
        raw_codes.update(query_variants(raw_code))
        for value in list(scene.get("urls") or []) + list(scene.get("stash_ids") or []):
            raw_url = str(value or "").strip()
            if raw_url:
                raw_urls.add(raw_url)
            url = normalize_url(raw_url)
            if url:
                wanted_urls.add(url)
            vid = javdb_vid(raw_url)
            if vid:
                wanted_urls.add("javdb:" + vid)
    if not wanted_codes and not wanted_urls:
        return build_snapshot([])
    token = _login(config)
    response, _ = _request(
        config,
        "POST",
        "/api/sync/cars/query",
        json={"codes": sorted(raw_codes), "urls": sorted(raw_urls)},
        headers={"Authorization": "Bearer " + token},
    )
    if response.status_code == 404:
        response.close()
        return _fetch_target_snapshot_legacy(wanted_codes, wanted_urls, config)
    if response.status_code != 200:
        response.close()
        raise RuntimeError(f"JHS car query HTTP {response.status_code}")
    try:
        payload = response.json()
    finally:
        response.close()
    records = []
    for record in payload.get("cars") or []:
        if not isinstance(record, dict):
            continue
        codes, urls = _record_keys(record)
        if codes & wanted_codes or urls & wanted_urls:
            records.append(record)
    return build_snapshot(records)


def invalidate_snapshot() -> None:
    global _snapshot_cache, _snapshot_at
    with _snapshot_lock:
        _snapshot_cache = None
        _snapshot_at = 0.0


def _now_text() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _new_record(scene: dict, status: str, now: str) -> dict | None:
    car_num = str(scene.get("code") or "").strip()
    if not car_num:
        return None
    return {
        "carNum": car_num,
        "status": status,
        "names": " ".join(scene.get("performers") or []),
        "remark": "Stash 状态同步",
        "publishTime": scene.get("date") or "",
        "createDate": now,
        "updateDate": now,
        "url": scene.get("source_url") or (scene.get("urls") or [""])[0],
    }


def status_plan(scene_ids, status: str, config=None, snapshot=None) -> dict[str, Any]:
    config = config or load_config()
    labels = config["status_labels"]
    status = normalize_status(status)
    if status not in labels:
        raise ValueError("unsupported status")
    snapshot = snapshot or fetch_snapshot(config)
    scenes = read_scene_identities(scene_ids, str(config["stash_db"]))
    output, missing, unchanged, ambiguous = [], [], [], []
    now = _now_text()
    for scene_id in scene_ids:
        scene = scenes.get(str(scene_id))
        if not scene:
            missing.append(str(scene_id))
            continue
        candidates = _candidate_records(scene, snapshot)
        current = match_record(scene, snapshot)
        if not current and candidates:
            candidate_statuses = {str(r.get("status") or "") for r in candidates}
            if candidate_statuses == {status}:
                unchanged.append(str(scene_id))
            else:
                ambiguous.append(str(scene_id))
            continue
        if current:
            record = dict(current)
            if str(record.get("status") or "") == status:
                unchanged.append(str(scene_id))
                continue
            record["status"] = status
            record["updateDate"] = now
        else:
            record = _new_record(scene, status, now)
        if record and record.get("carNum"):
            output.append(record)
        else:
            missing.append(str(scene_id))
    unique = {str(r["carNum"]): r for r in output}
    return {
        "records": list(unique.values()),
        "missing": missing,
        "unchanged": unchanged,
        "ambiguous": ambiguous,
        "status": status,
    }


def clear_scene_statuses(scene_ids, config=None) -> dict[str, Any]:
    config = config or load_config()
    if config.get("shadow_readonly"):
        raise RuntimeError("影子只读模式下禁止推送 JHS 状态变更")
    if not config["enabled"]:
        return {"deleted": 0, "skipped": True, "missing": [], "unchanged": list(map(str, scene_ids)), "ambiguous": []}
    requested = [str(v) for v in scene_ids]
    snapshot = fetch_target_snapshot(requested, config)
    scenes = read_scene_identities(requested, str(config["stash_db"]))
    deleted, missing, unchanged, ambiguous = {}, [], [], []
    for scene_id in requested:
        scene = scenes.get(scene_id)
        if not scene:
            missing.append(scene_id)
            continue
        current = match_record(scene, snapshot)
        if current and str(current.get("carNum") or ""):
            deleted[str(current["carNum"])] = int(time.time() * 1000)
        elif _candidate_records(scene, snapshot):
            ambiguous.append(scene_id)
        else:
            unchanged.append(scene_id)
    result = {
        "deleted": 0, "status": "", "label": "", "missing": missing,
        "unchanged": unchanged, "ambiguous": ambiguous,
    }
    if missing or ambiguous or not deleted:
        return result
    token = _login(config)
    response, base = _request(
        config,
        "POST",
        "/api/sync/push",
        json={"data": {"car_deleted": deleted}, "clientTimestamp": int(time.time() * 1000), "mode": "merge"},
        headers={"Authorization": "Bearer " + token},
    )
    if response.status_code != 200:
        raise RuntimeError(f"JHS delete HTTP {response.status_code}")
    invalidate_snapshot()
    result.update({"deleted": len(deleted), "base": base})
    return result


def push_scene_statuses(scene_ids, status: str, config=None) -> dict[str, Any]:
    config = config or load_config()
    if config.get("shadow_readonly"):
        raise RuntimeError("影子只读模式下禁止推送 JHS 状态变更")
    labels = config["status_labels"]
    status = normalize_status(status)
    if status not in labels and status != "":
        raise ValueError("unsupported status")
    if not config["enabled"]:
        return {
            "pushed": 0,
            "skipped": True,
            "status": status,
            "label": labels.get(status, ""),
            "missing": [],
            "unchanged": [str(v) for v in scene_ids],
            "ambiguous": [],
        }
    if status == "":
        return clear_scene_statuses(scene_ids, config)
    requested = [str(v) for v in scene_ids]
    snapshot = fetch_target_snapshot(requested, config)
    plan = status_plan(requested, status, config, snapshot)
    records = plan["records"]
    if not records:
        return {
            "pushed": 0,
            "matched": len(requested) - len(plan["missing"]),
            "status": status,
            "missing": plan["missing"],
            "unchanged": plan["unchanged"],
            "ambiguous": plan["ambiguous"],
        }
    token = _login(config)
    response, base = _request(
        config,
        "POST",
        "/api/sync/push",
        json={"data": {"car_list": records}, "clientTimestamp": int(time.time() * 1000), "mode": "merge"},
        headers={"Authorization": "Bearer " + token},
    )
    if response.status_code != 200:
        raise RuntimeError(f"JHS push HTTP {response.status_code}")
    invalidate_snapshot()
    return {
        "pushed": len(records),
        "status": status,
        "label": labels[status],
        "base": base,
        "missing": plan["missing"],
        "unchanged": plan["unchanged"],
        "ambiguous": plan["ambiguous"],
    }


def markers_for_scene_ids(scene_ids, config=None, cookie: str = "") -> dict[str, Any]:
    config = config or load_config()
    labels = config["status_labels"]
    scenes = _read_identities(scene_ids, labels.values(), db_path=str(config["stash_db"]), cookie=cookie)
    markers = {}
    for scene_id, scene in scenes.items():
        status = local_status(scene, labels)
        if status in labels:
            markers[scene_id] = {
                "status": status,
                "label": labels[status],
                "source": "stash",
            }
    return {
        "markers": markers,
        "degraded": "",
        "record_count": 0,
        "checked_ids": sorted(scenes, key=int),
    }


STATUS_LABELS = DEFAULT_STATUS_LABELS
