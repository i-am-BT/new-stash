#!/usr/bin/env python3
"""Generalized CloudDrive2 gRPC client with hot-reloading channel & token auth.

Supports:
  - auth_mode="api_token" (recommended)
  - auth_mode="password" (calls gRPC GetToken and auto-renews JWT)
  - auth_mode="sqlite_legacy" (read-only fallback for legacy co-located migration)
  - Root directory discovery via GetSubFiles("/") + GetAllCloudApis
"""

from __future__ import annotations

import base64
from contextlib import contextmanager
import hashlib
import os
import re
import sqlite3
import threading
import time
from typing import Any, Callable
from urllib.parse import parse_qsl, unquote, urlparse

import grpc
from google.protobuf import empty_pb2

import stash115_config
from . import clouddrive_pb2 as pb2
from . import clouddrive_pb2_grpc as pb2g


_STUB_LOCK = threading.Lock()
_OFFLINE_QUERY_LOCK = threading.Lock()
_HASH_LOCKS_GUARD = threading.Lock()
_HASH_LOCKS: dict[str, threading.Lock] = {}
_CHANNEL: grpc.Channel | None = None
_STUB: pb2g.CloudDriveFileSrvStub | None = None
_ACTIVE_GRPC_ADDR: str = ""

_TOKEN_CACHE_LOCK = threading.Lock()
_PASSWORD_TOKEN_CACHE: dict[tuple[str, str, str], tuple[str, float]] = {}

_HEX_HASH_RE = re.compile(r"^[0-9a-fA-F]{40}$")
_BASE32_HASH_RE = re.compile(r"^[A-Z2-7]{32}$", re.I)

CD2_TRANSFER_TIMEOUT = 30
CD2_OFFLINE_CHECK_DELAY = 30
CD2_OFFLINE_CANCEL_RETRIES = 3
CD2_HIGH_PROGRESS_THRESHOLD = 75.0
CD2_HIGH_PROGRESS_EXTRA_WAIT = 45.0


def _current_cd2_cfg(override: dict[str, Any] | None = None) -> dict[str, Any]:
    if override is not None:
        return override
    return stash115_config.get_config()["cd2"]


def _assert_writable() -> None:
    cfg = stash115_config.get_config()
    if cfg.get("workers", {}).get("shadow_readonly"):
        raise RuntimeError("影子只读模式已启用，已拦截对 CloudDrive2 的写操作")
    if not cfg.get("cd2", {}).get("enabled", True):
        raise RuntimeError("CloudDrive2 模块已在设置中禁用")


def get_stub(grpc_addr: str | None = None) -> pb2g.CloudDriveFileSrvStub:
    """Reuse gRPC channel/stub and auto-rebuild when grpc_addr changes on hot reload."""
    global _CHANNEL, _STUB, _ACTIVE_GRPC_ADDR
    target_addr = (grpc_addr or _current_cd2_cfg().get("grpc_addr") or "host.docker.internal:19798").strip()
    with _STUB_LOCK:
        if _STUB is not None and _ACTIVE_GRPC_ADDR != target_addr:
            old_channel = _CHANNEL
            _CHANNEL, _STUB, _ACTIVE_GRPC_ADDR = None, None, ""
            if old_channel is not None:
                try:
                    old_channel.close()
                except Exception:
                    pass
        if _STUB is None:
            _CHANNEL = grpc.insecure_channel(target_addr)
            _STUB = pb2g.CloudDriveFileSrvStub(_CHANNEL)
            _ACTIVE_GRPC_ADDR = target_addr
        return _STUB


def close_stub() -> None:
    """Explicitly close the cached gRPC channel."""
    global _CHANNEL, _STUB, _ACTIVE_GRPC_ADDR
    with _STUB_LOCK:
        channel, _CHANNEL, _STUB, _ACTIVE_GRPC_ADDR = _CHANNEL, None, None, ""
        if channel is not None:
            try:
                channel.close()
            except Exception:
                pass


def _read_sqlite_legacy_token(db_path: str) -> str:
    db_path = (db_path or "").strip()
    if not db_path or not os.path.exists(db_path):
        raise RuntimeError(f"CD2 legacy SQLite 数据库不存在或未挂载: {db_path}")
    uri = f"file:{db_path}?mode=ro"
    conn = sqlite3.connect(uri, uri=True, timeout=5)
    try:
        row = conn.execute(
            "SELECT token FROM admin_tokens ORDER BY expires_at DESC LIMIT 1"
        ).fetchone()
    finally:
        conn.close()
    if not row or not row[0]:
        raise RuntimeError("CD2 admin_tokens 表为空，请改用 API Token 或账号密码模式")
    return str(row[0]).strip()


def _fetch_password_token(
    stub: pb2g.CloudDriveFileSrvStub,
    grpc_addr: str,
    username: str,
    password: str,
    timeout: int = 10,
    force_refresh: bool = False,
) -> str:
    if not username or not password:
        raise RuntimeError("CD2 账号密码模式需要填写用户名与密码")
    cache_key = (
        grpc_addr,
        username,
        hashlib.sha256(password.encode("utf-8")).hexdigest(),
    )
    now = time.time()
    if not force_refresh:
        with _TOKEN_CACHE_LOCK:
            cached = _PASSWORD_TOKEN_CACHE.get(cache_key)
            if cached and cached[1] > now:
                return cached[0]

    req = pb2.GetTokenRequest(userName=username, password=password)
    res = stub.GetToken(req, timeout=timeout)
    if not res.success or not res.token:
        raise RuntimeError(f"CD2 GetToken 登录失败: {res.errorMessage or 'unknown error'}")
    exp_seconds = 0.0
    if res.HasField("expiration") and res.expiration.seconds > 0:
        exp_seconds = float(res.expiration.seconds)
    if exp_seconds <= now:
        exp_seconds = now + 3600.0
    with _TOKEN_CACHE_LOCK:
        _PASSWORD_TOKEN_CACHE[cache_key] = (res.token, max(now + 30.0, exp_seconds - 60.0))
    return str(res.token)


def get_bearer_token(
    cd2_cfg: dict[str, Any] | None = None,
    stub: pb2g.CloudDriveFileSrvStub | None = None,
    timeout: int = 10,
    force_refresh: bool = False,
) -> str:
    """Acquire bearer token according to configured auth_mode."""
    cfg = _current_cd2_cfg(cd2_cfg)
    mode = str(cfg.get("auth_mode") or "api_token").strip()
    addr = str(cfg.get("grpc_addr") or "host.docker.internal:19798").strip()

    if mode == "api_token":
        token = str(cfg.get("api_token") or "").strip()
        if not token:
            raise RuntimeError("CD2 API Token 未配置，请在系统设置中填写 API Token 或切换认证方式")
        return token
    if mode == "password":
        active_stub = stub or get_stub(addr)
        return _fetch_password_token(
            active_stub,
            addr,
            str(cfg.get("username") or "").strip(),
            str(cfg.get("password") or ""),
            timeout=timeout,
            force_refresh=force_refresh,
        )
    if mode == "sqlite_legacy":
        return _read_sqlite_legacy_token(str(cfg.get("sqlite_db_path") or ""))
    raise RuntimeError(f"不支持的 CD2 认证方式: {mode}")


def get_admin_token() -> str:
    """Backward-compatible alias returning the active CD2 bearer token."""
    return get_bearer_token()


def clear_password_token_cache() -> None:
    """Clear cached JWT tokens acquired via password-mode GetToken."""
    with _TOKEN_CACHE_LOCK:
        _PASSWORD_TOKEN_CACHE.clear()


def _is_unauthenticated_rpc_error(exc: BaseException) -> bool:
    code_fn = getattr(exc, "code", None)
    if callable(code_fn):
        try:
            return code_fn() == grpc.StatusCode.UNAUTHENTICATED
        except Exception:
            return False
    return False


def _call_with_auth_retry(
    rpc_fn: Callable[[list[tuple[str, str]]], Any],
    token: str | None = None,
    cd2_cfg: dict[str, Any] | None = None,
    token_timeout: int = 10,
) -> Any:
    """Execute an authenticated CD2 RPC; on password-mode UNAUTHENTICATED, refresh JWT once and retry."""
    cfg = _current_cd2_cfg(cd2_cfg)
    active_token = token or get_bearer_token(cfg, timeout=token_timeout)
    metadata = [("authorization", f"Bearer {active_token}")]
    try:
        return rpc_fn(metadata)
    except grpc.RpcError as exc:
        mode = str(cfg.get("auth_mode") or "api_token").strip()
        if mode != "password" or not _is_unauthenticated_rpc_error(exc):
            raise
        clear_password_token_cache()
        refreshed_token = get_bearer_token(cfg, timeout=token_timeout, force_refresh=True)
        retry_metadata = [("authorization", f"Bearer {refreshed_token}")]
        return rpc_fn(retry_metadata)


def test_connection_and_list_roots(
    cd2_cfg: dict[str, Any] | None = None,
    offline_drop_rel: str = "",
    timeout: int = 8,
) -> dict[str, Any]:
    """Verify CD2 gRPC connectivity, token validity, and enumerate '/' cloud roots."""
    cfg = _current_cd2_cfg(cd2_cfg)
    addr = str(cfg.get("grpc_addr") or "").strip()
    if not addr:
        return {"ok": False, "error": "CD2 gRPC 地址不能为空"}

    started = time.monotonic()
    channel = grpc.insecure_channel(addr)
    stub = pb2g.CloudDriveFileSrvStub(channel)
    try:
        sys_info = stub.GetSystemInfo(empty_pb2.Empty(), timeout=timeout)
        system_summary = {
            "is_login": bool(sys_info.IsLogin),
            "system_ready": bool(sys_info.SystemReady),
            "has_error": bool(getattr(sys_info, "hasError", False)),
            "system_message": str(getattr(sys_info, "SystemMessage", "") or ""),
        }
        token = get_bearer_token(cfg, stub=stub, timeout=timeout, force_refresh=True)
        metadata = [("authorization", f"Bearer {token}")]

        roots: list[dict[str, Any]] = []
        seen_paths: set[str] = set()
        for reply in stub.GetSubFiles(
            pb2.ListSubFileRequest(path="/", forceRefresh=False),
            metadata=metadata,
            timeout=timeout,
        ):
            for entry in reply.subFiles:
                full_path = str(entry.fullPathName or "").strip()
                if not full_path and entry.name:
                    full_path = "/" + str(entry.name).lstrip("/")
                full_path = full_path.rstrip("/")
                if not full_path or full_path == "/" or full_path in seen_paths:
                    continue
                seen_paths.add(full_path)
                is_dir = int(entry.fileType) == int(pb2.CloudDriveFile.Directory)
                if not is_dir:
                    continue
                raw_name = str(entry.name or full_path.lstrip("/"))
                roots.append({
                    "name": stash115_config.redact_sensitive_text(raw_name),
                    "path": full_path,
                    "masked_path": stash115_config.redact_sensitive_text(full_path),
                })

        cloud_apis: list[dict[str, Any]] = []
        try:
            api_res = stub.GetAllCloudApis(empty_pb2.Empty(), metadata=metadata, timeout=timeout)
            for api in api_res.apis:
                api_path = str(getattr(api, "path", "") or "").rstrip("/")
                cloud_apis.append({
                    "provider": str(api.name or ""),
                    "masked_path": stash115_config.redact_sensitive_text(api_path),
                    "is_locked": bool(api.isLocked),
                    "read_only": bool(getattr(api, "readOnly", False)),
                })
                if api_path and api_path not in seen_paths:
                    seen_paths.add(api_path)
                    roots.append({
                        "name": api_path.lstrip("/"),
                        "path": api_path,
                        "masked_path": stash115_config.redact_sensitive_text(api_path),
                    })
        except Exception:
            pass

        selected_root = str(cfg.get("cloud_root") or "").strip().rstrip("/")
        root_check = None
        if selected_root:
            # Strict anti-risk rule: verify against depth-1 top-level "/" mount list ONLY;
            # NEVER issue FindFileByPath or GetSubFiles inside a 115 cloud mount.
            matched_top = any(r["path"] == selected_root for r in roots)
            root_check = {
                "exists": matched_top,
                "masked_path": stash115_config.redact_sensitive_text(selected_root),
                "note": "仅在 CD2 顶层虚拟根 '/' 单层核对，未扫描 115 内部目录",
            }

        return {
            "ok": True,
            "grpc_addr": addr,
            "auth_mode": cfg.get("auth_mode", "api_token"),
            "latency_ms": round((time.monotonic() - started) * 1000, 1),
            "scan_depth": 1,
            "system": system_summary,
            "roots": roots,
            "cloud_apis": cloud_apis,
            "root_check": root_check,
        }
    except grpc.RpcError as exc:
        detail = exc.details() if hasattr(exc, "details") else str(exc)
        return {
            "ok": False,
            "grpc_addr": addr,
            "auth_mode": cfg.get("auth_mode", "api_token"),
            "latency_ms": round((time.monotonic() - started) * 1000, 1),
            "error": f"gRPC {exc.code().name}: {stash115_config.redact_sensitive_text(detail)}",
        }
    except Exception as exc:
        return {
            "ok": False,
            "grpc_addr": addr,
            "auth_mode": cfg.get("auth_mode", "api_token"),
            "latency_ms": round((time.monotonic() - started) * 1000, 1),
            "error": f"{type(exc).__name__}: {stash115_config.redact_sensitive_text(exc)}",
        }
    finally:
        channel.close()


def normalize_info_hash(value: Any) -> str:
    value = unquote(str(value or "")).strip()
    if _HEX_HASH_RE.fullmatch(value):
        return value.lower()
    if _BASE32_HASH_RE.fullmatch(value):
        try:
            return base64.b32decode(value.upper()).hex()
        except (ValueError, TypeError):
            return ""
    return ""


def extract_info_hash(magnet_url: Any) -> str:
    try:
        parsed = urlparse(str(magnet_url or ""))
        if parsed.scheme.lower() != "magnet":
            return ""
        for key, value in parse_qsl(parsed.query, keep_blank_values=True):
            if key.lower() != "xt":
                continue
            prefix, sep, raw_hash = value.rpartition(":")
            if sep and prefix.lower() == "urn:btih":
                normalized = normalize_info_hash(raw_hash)
                if normalized:
                    return normalized
    except (TypeError, ValueError):
        pass
    return ""


@contextmanager
def offline_hash_lock(info_hash: str):
    normalized = normalize_info_hash(info_hash)
    if not normalized:
        raise ValueError("infoHash 无效，无法加锁")
    with _HASH_LOCKS_GUARD:
        lock = _HASH_LOCKS.setdefault(normalized, threading.Lock())
    lock.acquire()
    try:
        yield
    finally:
        lock.release()


def resolve_cloud_account(to_folder: str, token: str | None = None, timeout: int = 15) -> tuple[str, str]:
    if not to_folder:
        raise RuntimeError("未配置 CD2 云端离线目标目录 (cloud_root / offline_drop_rel)")
    res = _call_with_auth_retry(
        lambda md: get_stub().GetAllCloudApis(empty_pb2.Empty(), metadata=md, timeout=timeout),
        token=token,
    )
    matches = []
    for api in res.apis:
        root = (api.path or "").rstrip("/")
        if root and (to_folder == root or to_folder.startswith(root + "/")):
            matches.append((len(root), api.name, api.userName, root))
    if not matches:
        masked = stash115_config.redact_sensitive_text(to_folder)
        raise RuntimeError(f"无法解析转存目录所属 CD2 网盘账号: {masked}")
    _, cloud_name, account_id, root = max(matches)
    if not cloud_name or not account_id:
        masked_root = stash115_config.redact_sensitive_text(root)
        raise RuntimeError(f"CD2 网盘账号信息不完整: {masked_root}")
    return cloud_name, account_id


def list_offline_task_page(
    to_folder: str,
    cloud_name: str,
    cloud_account_id: str,
    token: str | None = None,
    timeout: int = 20,
    page: int = 1,
):
    req = pb2.OfflineFileListAllRequest(
        cloudName=cloud_name,
        cloudAccountId=cloud_account_id,
        page=page,
        path=to_folder,
    )
    res = _call_with_auth_retry(
        lambda md: get_stub().ListAllOfflineFiles(req, metadata=md, timeout=timeout),
        token=token,
    )
    return list(res.offlineFiles), res


def find_offline_task(tasks, info_hash: str, min_add_time: float | None = None):
    target = normalize_info_hash(info_hash)
    if not target:
        return None
    matches = []
    for task in tasks:
        if normalize_info_hash(task.infoHash) != target:
            continue
        if min_add_time is not None and task.add_time < min_add_time:
            continue
        matches.append(task)
    return max(matches, key=lambda t: t.add_time) if matches else None


def get_recent_offline_task(
    info_hash: str,
    to_folder: str,
    cloud_name: str,
    cloud_account_id: str,
    min_add_time: float,
    token: str | None = None,
    timeout: int = 20,
    max_pages: int = 3,
):
    with _OFFLINE_QUERY_LOCK:
        pages_read = 0
        for page in range(1, max_pages + 1):
            tasks, result = list_offline_task_page(
                to_folder, cloud_name, cloud_account_id, token=token, timeout=timeout, page=page
            )
            pages_read += 1
            task = find_offline_task(tasks, info_hash, min_add_time=min_add_time)
            if task is not None:
                return task, pages_read, True
            add_times = [t.add_time for t in tasks if t.add_time]
            if not tasks or page >= result.pageCount or not add_times or min(add_times) < min_add_time:
                return None, pages_read, True
        return None, pages_read, False


def remove_offline(
    info_hash: str,
    to_folder: str,
    cloud_name: str,
    cloud_account_id: str,
    token: str | None = None,
    timeout: int = 15,
    delete_files: bool = False,
) -> tuple[bool, str]:
    _assert_writable()
    normalized = normalize_info_hash(info_hash)
    if not normalized:
        return False, "infoHash 无效，拒绝取消"
    req = pb2.RemoveOfflineFilesRequest(
        cloudName=cloud_name,
        cloudAccountId=cloud_account_id,
        deleteFiles=bool(delete_files),
        infoHashes=[normalized],
        path=to_folder,
    )
    res = _call_with_auth_retry(
        lambda md: get_stub().RemoveOfflineFiles(req, metadata=md, timeout=timeout),
        token=token,
    )
    if res.success:
        return True, "已取消离线任务" + ("并删除文件" if delete_files else "")
    return False, f"取消被拒: {res.errorMessage}"


def remove_offline_by_hash(
    info_hash: str,
    to_folder: str | None = None,
    delete_files: bool = False,
    token: str | None = None,
    timeout: int = 20,
) -> dict[str, Any]:
    _assert_writable()
    normalized = normalize_info_hash(info_hash) or extract_info_hash(info_hash)
    if not normalized:
        return {"ok": False, "removed": False, "message": "无法解析 infoHash"}
    cfg = stash115_config.get_config()
    derived = stash115_config.derive_paths(cfg)
    to_folder = to_folder or derived["cd2_offline_target"]
    token = token or get_bearer_token()
    cloud_name, cloud_account_id = resolve_cloud_account(to_folder, token=token)
    list_path = f"/{cloud_name}({cloud_account_id})" if cloud_account_id else to_folder
    ok, msg = remove_offline(
        normalized, list_path, cloud_name, cloud_account_id,
        token=token, timeout=timeout, delete_files=delete_files,
    )
    return {"ok": ok, "removed": ok, "message": msg, "info_hash": normalized}


def offline_status_text(task) -> str:
    names = {
        pb2.OFFLINE_INIT: "等待中",
        pb2.OFFLINE_DOWNLOADING: "下载中",
        pb2.OFFLINE_FINISHED: "已完成",
        pb2.OFFLINE_ERROR: "下载失败",
        pb2.OFFLINE_UNKNOWN: "未知状态",
    }
    text = names.get(task.status, f"未知状态({task.status})")
    if task.status in (pb2.OFFLINE_INIT, pb2.OFFLINE_DOWNLOADING):
        text += f" {task.percendDone:.1f}%"
    return text


def offline_is_finished(task) -> bool:
    return task.status == pb2.OFFLINE_FINISHED


def offline_is_error(task) -> bool:
    return task.status == pb2.OFFLINE_ERROR


def add_offline(urls: str, to_folder: str | None = None, token: str | None = None, timeout: int = 30) -> tuple[bool, str]:
    _assert_writable()
    if not to_folder:
        to_folder = stash115_config.derive_paths(stash115_config.get_config())["cd2_offline_target"]
    if not to_folder:
        raise RuntimeError("未配置 CD2 云端离线目标目录")
    req = pb2.AddOfflineFileRequest(
        urls=urls,
        toFolder=to_folder,
        checkFolderAfterSecs=0,
    )
    res = _call_with_auth_retry(
        lambda md: get_stub().AddOfflineFiles(req, metadata=md, timeout=timeout),
        token=token,
    )
    if res.success:
        return True, "已提交转存"
    return False, f"被拒: {res.errorMessage}"


def _file_tier(files: int) -> int:
    return 1 if files in (-1, 0, 1, 2) else 0


def _magnet_rank_key(magnet: dict[str, Any]):
    return (
        int(magnet.get("res") or -1),
        _file_tier(int(magnet.get("files") if magnet.get("files") is not None else -1)),
        float(magnet.get("size_mb") or -1),
        1 if magnet.get("sub") else 0,
        1 if int(magnet.get("files") or -1) == 1 else 0,
    )


def describe_magnet(magnet: dict[str, Any]) -> str:
    res_map = {2160: "4K", 1440: "2K", 1080: "1080P", 720: "720P", 480: "480P", 360: "360P"}
    res = int(magnet.get("res") or -1)
    size_mb = float(magnet.get("size_mb") if magnet.get("size_mb") is not None else -1)
    files = int(magnet.get("files") if magnet.get("files") is not None else -1)
    desc = [res_map.get(res, "未知清晰度")]
    if size_mb >= 0:
        desc.append(f"{size_mb / 1024:.1f}GB" if size_mb >= 1024 else f"{size_mb:.0f}MB")
    desc.append("中字" if magnet.get("sub") else "无中字")
    desc.append(f"{files}个文件" if files > 0 else "文件数未知")
    return " ".join(desc)


def rank_magnets(magnets: list[dict[str, Any]]) -> list[dict[str, Any]]:
    ranked = sorted(magnets, key=_magnet_rank_key, reverse=True)
    seen: set[tuple[str, str]] = set()
    unique: list[dict[str, Any]] = []
    for magnet in ranked:
        info_hash = extract_info_hash(magnet.get("magnet", ""))
        identity = ("hash", info_hash) if info_hash else ("url", str(magnet.get("magnet") or ""))
        if identity in seen:
            continue
        seen.add(identity)
        unique.append(magnet)
    return unique


def _default_log(msg: str) -> None:
    print(stash115_config.redact_sensitive_text(msg), flush=True)


def transfer_video_candidates(
    record: dict[str, Any],
    to_folder: str,
    token: str,
    cloud_name: str,
    cloud_account_id: str,
    check_delay: float | None = None,
    sleep_fn: Callable[[float], None] = time.sleep,
    log_fn: Callable[[str], None] = _default_log,
    no_retry: bool = False,
) -> dict[str, Any]:
    """Submit magnet candidates to CD2 (single-shot when no_retry=True)."""
    _assert_writable()
    delay = CD2_OFFLINE_CHECK_DELAY if check_delay is None else max(0.0, float(check_delay))
    title = str(record.get("title") or record.get("code") or "")
    candidates = list(record.get("candidates") or [])
    attempts: list[dict[str, Any]] = []

    for index, candidate in enumerate(candidates, 1):
        info_hash = extract_info_hash(candidate.get("magnet", ""))
        if not info_hash:
            attempts.append({
                "index": index,
                "desc": describe_magnet(candidate),
                "hash": "",
                "cancelled": False,
                "reason": "磁力缺少有效 BTIH，已跳过",
            })
            if no_retry:
                break
            continue

        with offline_hash_lock(info_hash):
            desc = describe_magnet(candidate)
            attempt_info: dict[str, Any] = {
                "index": index,
                "desc": desc,
                "hash": info_hash,
                "cancelled": False,
                "reason": "",
            }
            submit_started_at = time.time()
            submit_uncertain = False
            try:
                accepted, submit_message = add_offline(
                    candidate["magnet"], to_folder=to_folder, token=token, timeout=CD2_TRANSFER_TIMEOUT
                )
            except Exception as exc:
                accepted = False
                submit_uncertain = True
                submit_message = repr(exc)

            if no_retry:
                if accepted:
                    attempt_info["reason"] = f"{submit_message}；单次提交模式：未等待、未查询、未取消、未重试"
                    attempt_info["submitted_only"] = True
                    attempts.append(attempt_info)
                    log_fn(f"[INFO] [{title}][候选 {index}/{len(candidates)}] 已提交 115 (hash {info_hash[:10]}...)")
                    return {
                        "outcome": "success",
                        "attempts": attempts,
                        "selected": candidate,
                        "selected_index": index,
                        "reason": attempt_info["reason"],
                    }
                attempt_info["reason"] = f"{submit_message}；单次提交模式：不重试、不退避、不切换候选"
                attempts.append(attempt_info)
                return {
                    "outcome": "uncertain" if submit_uncertain else "failed",
                    "attempts": attempts,
                    "selected": None,
                    "reason": attempt_info["reason"],
                }

            if not accepted and not submit_uncertain:
                attempt_info["reason"] = f"提交失败: {submit_message}"
                attempts.append(attempt_info)
                continue

            if delay > 0:
                sleep_fn(delay)
            try:
                task, pages_read, _ = get_recent_offline_task(
                    info_hash, to_folder, cloud_name, cloud_account_id,
                    min_add_time=submit_started_at - 10, token=token,
                )
            except Exception as exc:
                attempt_info["reason"] = f"状态查询不确定: {exc!r}"
                attempts.append(attempt_info)
                return {"outcome": "uncertain", "attempts": attempts, "selected": None, "reason": attempt_info["reason"]}

            if task is None:
                attempt_info["reason"] = f"查询 {pages_read} 页仍未找到本轮任务"
                attempts.append(attempt_info)
                return {"outcome": "uncertain", "attempts": attempts, "selected": None, "reason": attempt_info["reason"]}

            if offline_is_finished(task):
                attempt_info["reason"] = f"已完成({task.percendDone:.1f}%，查询 {pages_read} 页)"
                attempts.append(attempt_info)
                return {
                    "outcome": "success",
                    "attempts": attempts,
                    "selected": candidate,
                    "selected_index": index,
                    "reason": attempt_info["reason"],
                }

            observed = offline_status_text(task)
            cancelled, cancel_msg = remove_offline(
                info_hash, to_folder, cloud_name, cloud_account_id, token=token
            )
            attempt_info["reason"] = f"{observed}; {cancel_msg}"
            attempt_info["cancelled"] = cancelled
            attempts.append(attempt_info)
            if not cancelled:
                return {"outcome": "uncertain", "attempts": attempts, "selected": None, "reason": attempt_info["reason"]}

    reason = attempts[-1]["reason"] if attempts else "没有可用候选"
    return {
        "outcome": "failed" if no_retry else "exhausted",
        "attempts": attempts,
        "selected": None,
        "reason": reason,
    }
