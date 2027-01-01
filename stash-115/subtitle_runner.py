"""Built-in AI Subtitle Runner & Connectivity Tester for stash-115.

Allows open-source users to configure any OpenAI-compatible ASR (/v1/audio/transcriptions)
and LLM (/v1/chat/completions) URL + API Key directly from the Web UI without needing
a local GPU or host-side scripts, while remaining 100% compatible with self-hosted
all-in-one GPU workers (mode="worker") or external host-side schedulers (enabled=False).
"""

from __future__ import annotations

import datetime
import ipaddress
import os
import re
import shutil
import sqlite3
import subprocess
import tempfile
import threading
import time
import urllib.parse
from pathlib import Path
from typing import Any, Callable

import requests

import stash115_config

JA_HALLUCINATION_RE = re.compile(
    r"^(ご視聴ありがとうございました|チャンネル登録.*|お疲れ様でした|最後までご視聴.*|字幕制作.*|サブタイトル.*|ありがとうございまし.*|見てくれてありがとう.*|おやすみなさい|ん+)[。！!．.\s]*$"
)
EN_HALLUCINATION_RE = re.compile(
    r"^(thank you for watching|thanks for watching|please subscribe|subscribe to.*|subtitles by.*|captions by.*|amara\.org.*|www\..*|you|bye\.?|\[music\]|\(music\)|♪+)[.!?\s]*$",
    re.IGNORECASE,
)

MAX_ASR_CHUNK_BYTES = 22 * 1024 * 1024  # Safe ceiling under 25MB OpenAI/Groq limit
CHUNK_DURATION_SEC = 1080  # 18 min per chunk (~6.5 MB at 48 kbps)
_FFMPEG_PROTOCOL_WHITELIST = "http,https,tls,tcp,crypto,data,httpproxy"

_ACTIVE_LOCK = threading.Lock()
_ACTIVE_SCENE_ID: str = ""


def get_active_scene_id() -> str:
    with _ACTIVE_LOCK:
        return _ACTIVE_SCENE_ID


def _set_active_scene_id(sid: str) -> None:
    global _ACTIVE_SCENE_ID
    with _ACTIVE_LOCK:
        _ACTIVE_SCENE_ID = str(sid or "")


def _fmt_vtt_ts(sec: float) -> str:
    sec = max(0.0, float(sec))
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = sec % 60
    return f"{h:02d}:{m:02d}:{s:06.3f}"


def _clean_text(t: str) -> str:
    return re.sub(r"\s+", " ", (t or "").strip())


def _is_hallucination(lang: str, text: str) -> bool:
    t = _clean_text(text)
    if not t:
        return True
    if lang == "ja" and JA_HALLUCINATION_RE.match(t):
        return True
    if lang == "en" and EN_HALLUCINATION_RE.match(t):
        return True
    return False


def _requests_proxies(proxy_url: str) -> dict[str, str] | None:
    p = (proxy_url or "").strip()
    if not p:
        return None
    return {"http": p, "https": p}


def _effective_proxy(cfg: dict[str, Any]) -> str:
    ai = cfg.get("ai_subtitle") or {}
    p = str(ai.get("audio_proxy") or "").strip()
    if p:
        return p
    return str((cfg.get("network") or {}).get("proxy_url") or "").strip()


def _sanitize_error_text(msg: Any, cfg: dict[str, Any] | None = None) -> str:
    """Erase API keys, Bearer tokens, and proxy credentials before logging or returning."""
    text = str(msg or "")
    if not text:
        return ""
    text = re.sub(r"(?i)(Bearer\s+)\S+", r"\1***", text)
    text = re.sub(r"([a-zA-Z][a-zA-Z0-9+.-]*://)([^/\s@]+)@", r"\1***@", text)
    if isinstance(cfg, dict):
        ai = cfg.get("ai_subtitle") or {}
        for k in ("asr_api_key", "llm_api_key", "worker_token"):
            sec = str(ai.get(k) or "").strip()
            if len(sec) >= 6:
                text = text.replace(sec, "***")
    return text


def _url_origin(raw_url: str) -> tuple[str, str, int] | None:
    u = stash115_config.sanitize_http_url(raw_url or "")
    if not u:
        return None
    try:
        sp = urllib.parse.urlsplit(u)
        scheme = sp.scheme.lower()
        host = (sp.hostname or "").lower()
        if not host:
            return None
        port = sp.port or (443 if scheme == "https" else 80)
        return (scheme, host, port)
    except ValueError:
        return None


def _check_safe_endpoint_url(raw_url: str) -> str | None:
    """Allow localhost/LAN/public URLs, while blocking cloud IMDS (169.254/16, fe80::) & 0.0.0.0."""
    u = stash115_config.sanitize_http_url(raw_url or "")
    if not u:
        return "URL 格式无效（必须以 http:// 或 https:// 开头）"
    try:
        sp = urllib.parse.urlsplit(u)
        host = (sp.hostname or "").strip().lower()
    except ValueError:
        return "URL 解析失败"
    if not host:
        return "URL 缺少主机名"
    if host in {"0.0.0.0", "::", "169.254.169.254", "metadata.google.internal", "metadata.goog"}:
        return f"禁止访问受限元数据/未指定地址 ({host})"
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_unspecified or ip.is_link_local:
            return f"禁止访问链路本地或未指定地址 ({host})"
        mapped = getattr(ip, "ipv4_mapped", None)
        if mapped and (mapped.is_unspecified or mapped.is_link_local):
            return f"禁止访问链路本地或未指定地址 ({host})"
    except ValueError:
        pass
    return None


def apply_origin_pinning(
    persisted_cfg: dict[str, Any],
    merged_cfg: dict[str, Any],
    raw_payload: dict[str, Any] | None,
) -> dict[str, bool]:
    """Prevent unsaved URL/proxy edits from leaking persisted API keys to a different origin (P0-1).

    Returns dict of booleans indicating whether saved key was withheld for asr/llm/worker.
    """
    withheld = {"asr": False, "llm": False, "worker": False}
    raw_ai = {}
    if isinstance(raw_payload, dict):
        if isinstance(raw_payload.get("ai_subtitle"), dict):
            raw_ai = raw_payload["ai_subtitle"]
        elif isinstance(raw_payload.get("settings"), dict) and isinstance(raw_payload["settings"].get("ai_subtitle"), dict):
            raw_ai = raw_payload["settings"]["ai_subtitle"]

    p_ai = persisted_cfg.get("ai_subtitle") or {}
    m_ai = merged_cfg.get("ai_subtitle") or {}
    p_proxy = _effective_proxy(persisted_cfg)
    m_proxy = _effective_proxy(merged_cfg)
    proxy_changed = p_proxy != m_proxy

    for kind, url_key, secret_key in (
        ("asr", "asr_url", "asr_api_key"),
        ("llm", "llm_url", "llm_api_key"),
        ("worker", "worker_url", "worker_token"),
    ):
        raw_secret = raw_ai.get(secret_key)
        explicit_new_key = (
            (isinstance(raw_secret, str) and raw_secret.strip() not in {"", stash115_config.MASK_PLACEHOLDER})
            or (
                isinstance(raw_secret, dict)
                and not raw_secret.get("clear")
                and str(raw_secret.get("value") or "").strip() not in {"", stash115_config.MASK_PLACEHOLDER}
            )
        )
        if explicit_new_key:
            continue
        persisted_secret = str(p_ai.get(secret_key) or "").strip()
        if not persisted_secret:
            continue
        p_orig = _url_origin(str(p_ai.get(url_key) or ""))
        m_orig = _url_origin(str(m_ai.get(url_key) or ""))
        origin_changed = (p_orig != m_orig)
        plaintext_proxy_hijack = bool(m_orig and m_orig[0] == "http" and proxy_changed)
        if origin_changed or plaintext_proxy_hijack:
            m_ai[secret_key] = ""
            withheld[kind] = True

    return withheld


def in_auto_window(start_h: int, end_h: int) -> bool:
    h = datetime.datetime.now().hour
    if start_h == end_h:
        return True
    if start_h < end_h:
        return start_h <= h < end_h
    return h >= start_h or h < end_h


def cycle_day(start_h: int, end_h: int) -> str:
    now = datetime.datetime.now()
    if start_h > end_h and now.hour < end_h:
        return (now - datetime.timedelta(days=1)).strftime("%Y-%m-%d")
    return now.strftime("%Y-%m-%d")


def _now_str() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")


def _hour_value(ai: dict[str, Any], key: str, default: int) -> int:
    val = ai.get(key)
    if val is None or val == "":
        return default
    try:
        return max(0, min(23, int(val)))
    except (TypeError, ValueError):
        return default


def _build_prompt(lang: str, batch_items: list[tuple[int, str]], prev_context: list[str], title: str) -> str:
    src_lang = "英文" if lang == "en" else "日文"
    ctx_block = ""
    if prev_context:
        ctx_block = "【前文参考（仅用于保持人称与语境连贯，不要重新输出）】\n" + "\n".join(prev_context[-3:]) + "\n\n"
    lines = "\n".join(f"[{idx}] {text}" for idx, text in batch_items)
    title_text = title or "未知"
    return (
        f"你是专业的成人影视中文字幕译者。请把下面按编号排列的{src_lang}对白逐条翻译为自然、口语化、忠实原意的简体中文字幕。\n"
        f"影片标题参考：{title_text}\n"
        "严格遵守：\n"
        "1. 必须保留每一行的 [编号] 前缀，输入有多少条就输出多少条，不得合并、遗漏或新增编号。\n"
        "2. 每条译文保持单行、简洁自然，适合字幕阅读，不加任何解释或多余符号。\n"
        "3. 语气词/拟声词贴合成人场景自然翻译；无意义重复乱码可适度精简。\n\n"
        f"{ctx_block}"
        f"【待翻译对白】\n{lines}"
    )


def _strip_thinking_tags(text: str) -> str:
    cleaned = re.sub(r"<think>.*?</think>", "", text or "", flags=re.S)
    cleaned = re.sub(r"<think>[\s\S]*$", "", cleaned)
    return cleaned.strip()


def _call_llm_batch(
    llm_url: str,
    llm_model: str,
    llm_api_key: str,
    disable_thinking: bool,
    lang: str,
    batch_items: list[tuple[int, str]],
    prev_context: list[str],
    title: str,
    proxies: dict[str, str] | None,
    cfg: dict[str, Any] | None = None,
) -> dict[int, str]:
    prompt = _build_prompt(lang, batch_items, prev_context, title)
    payload: dict[str, Any] = {
        "model": llm_model,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0.3,
        "max_tokens": 4096,
    }
    if disable_thinking:
        payload["chat_template_kwargs"] = {"enable_thinking": False}
    headers = {"Content-Type": "application/json"}
    if llm_api_key:
        headers["Authorization"] = f"Bearer {llm_api_key}"

    last_err = None
    for _ in range(2):
        try:
            r = requests.post(llm_url, json=payload, headers=headers, proxies=proxies, timeout=180)
            if r.status_code != 200:
                snippet = _sanitize_error_text((r.text or "")[:240], cfg)
                raise RuntimeError(f"LLM HTTP {r.status_code}: {snippet}")
            data = r.json()
            content = ((data.get("choices") or [{}])[0].get("message") or {}).get("content") or ""
            content = _strip_thinking_tags(content)
            parsed: dict[int, str] = {}
            for line in content.splitlines():
                m = re.match(r"^\s*\[(\d+)\]\s*(.+?)\s*$", line)
                if m:
                    parsed[int(m.group(1))] = m.group(2).strip()
            if len(parsed) >= max(1, int(len(batch_items) * 0.6)):
                return parsed
            last_err = RuntimeError(f"LLM output parsed only {len(parsed)}/{len(batch_items)} cues")
        except Exception as e:
            last_err = e
            time.sleep(1.5)
    raise RuntimeError(_sanitize_error_text(f"LLM batch failed: {last_err}", cfg))


def _split_mp3_into_dir(mp3_path: Path, out_dir: Path) -> list[tuple[Path, float]]:
    """Split audio >22MB into 18-minute chunks inside a TemporaryDirectory."""
    if mp3_path.stat().st_size <= MAX_ASR_CHUNK_BYTES:
        return [(mp3_path, 0.0)]
    pattern = str(out_dir / "chunk_%03d.mp3")
    cmd = [
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
        "-i", str(mp3_path),
        "-f", "segment", "-segment_time", str(CHUNK_DURATION_SEC),
        "-c", "copy",
        pattern,
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    if proc.returncode != 0:
        err = (proc.stderr or "")[:240]
        raise RuntimeError(f"ffmpeg split failed: {err}")
    chunks = sorted(out_dir.glob("chunk_*.mp3"))
    if not chunks:
        raise RuntimeError("ffmpeg split produced no chunks")
    result: list[tuple[Path, float]] = []
    offset = 0.0
    for ch in chunks:
        result.append((ch, offset))
        dur_proc = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(ch)],
            capture_output=True, text=True, timeout=30,
        )
        try:
            offset += float((dur_proc.stdout or "").strip())
        except ValueError:
            offset += float(CHUNK_DURATION_SEC)
    return result


def _transcribe_via_asr_api(
    asr_url: str,
    asr_model: str,
    asr_api_key: str,
    lang: str,
    mp3_path: Path,
    proxies: dict[str, str] | None,
    cfg: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    headers = {}
    if asr_api_key:
        headers["Authorization"] = f"Bearer {asr_api_key}"

    all_cues: list[dict[str, Any]] = []
    with tempfile.TemporaryDirectory(dir=str(mp3_path.parent), prefix=f"{mp3_path.stem}_chunks_") as tmp_dir:
        chunks = _split_mp3_into_dir(mp3_path, Path(tmp_dir))
        for ch_path, offset_sec in chunks:
            data = {
                "model": asr_model or "whisper-large-v3-turbo",
                "response_format": "verbose_json",
                "timestamp_granularities[]": "segment",
            }
            if lang in {"en", "ja"}:
                data["language"] = lang
            with ch_path.open("rb") as f:
                files = {"file": (ch_path.name, f, "audio/mpeg")}
                r = requests.post(asr_url, headers=headers, data=data, files=files, proxies=proxies, timeout=600)
            if r.status_code != 200:
                snippet = _sanitize_error_text((r.text or "")[:260], cfg)
                raise RuntimeError(f"ASR HTTP {r.status_code}: {snippet}")
            body = r.json()
            segs = body.get("segments")
            if not isinstance(segs, list) or not segs:
                if body.get("text"):
                    raise RuntimeError(
                        "该 ASR 模型未返回 verbose_json 时间轴 segments，请改用支持分段时间戳的 Whisper 模型（如 whisper-large-v3-turbo / whisper-1）"
                    )
                continue
            for s in segs:
                txt = _clean_text(str(s.get("text") or ""))
                if _is_hallucination(lang, txt):
                    continue
                st = float(s.get("start") or 0.0) + offset_sec
                ed = float(s.get("end") or (st + 2.0)) + offset_sec
                if all_cues and all_cues[-1]["text"] == txt and (st - all_cues[-1]["end"]) < 1.5:
                    all_cues[-1]["end"] = max(all_cues[-1]["end"], ed)
                    continue
                all_cues.append({"start": st, "end": max(ed, st + 0.5), "text": txt})
    return all_cues


def _translate_cues_to_vtt(
    cues: list[dict[str, Any]],
    lang: str,
    title: str,
    llm_url: str,
    llm_model: str,
    llm_api_key: str,
    disable_thinking: bool,
    proxies: dict[str, str] | None,
    cfg: dict[str, Any] | None = None,
) -> str:
    if not cues:
        return ""
    batch_size = 25
    translated: dict[int, str] = {}
    prev_ctx: list[str] = []
    for start in range(0, len(cues), batch_size):
        batch = [(i + 1, cues[i]["text"]) for i in range(start, min(start + batch_size, len(cues)))]
        res = _call_llm_batch(
            llm_url=llm_url,
            llm_model=llm_model,
            llm_api_key=llm_api_key,
            disable_thinking=disable_thinking,
            lang=lang,
            batch_items=batch,
            prev_context=prev_ctx,
            title=title,
            proxies=proxies,
            cfg=cfg,
        )
        for idx, orig in batch:
            zh = res.get(idx) or orig
            translated[idx] = zh
            prev_ctx.append(zh)

    lines = ["WEBVTT", ""]
    for i, c in enumerate(cues, 1):
        zh = (translated.get(i) or c["text"]).replace("-->", "->")
        lines.append(f"{_fmt_vtt_ts(c['start'])} --> {_fmt_vtt_ts(c['end'])}")
        lines.append(zh)
        lines.append("")
    return "\n".join(lines)


def _pick_hls_media_playlist(master_url: str, req_headers: dict[str, str], proxies: dict[str, str] | None) -> str:
    """Prefer standalone audio-only track or lowest-bandwidth variant to avoid pulling 1080p video."""
    try:
        r = requests.get(master_url, headers=req_headers, proxies=proxies, timeout=20)
        if r.status_code != 200:
            return master_url
        text = r.text or ""
        if "#EXT-X-STREAM-INF" not in text and "#EXT-X-MEDIA" not in text:
            return master_url

        # 1. Prefer dedicated audio-only HLS rendition
        for line in text.splitlines():
            line = line.strip()
            if line.startswith("#EXT-X-MEDIA:") and "TYPE=AUDIO" in line:
                m = re.search(r'URI="([^"]+)"', line)
                if m:
                    return urllib.parse.urljoin(master_url, m.group(1))

        # 2. Otherwise pick lowest bandwidth video+audio stream
        variants: list[tuple[int, str]] = []
        lines = [ln.strip() for ln in text.splitlines()]
        for i, ln in enumerate(lines):
            if ln.startswith("#EXT-X-STREAM-INF:"):
                bw_m = re.search(r"BANDWIDTH=(\d+)", ln)
                bw = int(bw_m.group(1)) if bw_m else 10**9
                for j in range(i + 1, min(i + 4, len(lines))):
                    if lines[j] and not lines[j].startswith("#"):
                        variants.append((bw, urllib.parse.urljoin(master_url, lines[j])))
                        break
        if variants:
            variants.sort(key=lambda x: x[0])
            return variants[0][1]
    except Exception:
        pass
    return master_url


def _extract_hls_to_mp3(hls_url: str, req_headers: dict[str, str], proxy_url: str, out_mp3: Path) -> Path:
    safe_hls = stash115_config.sanitize_http_url(hls_url or "")
    if not safe_hls:
        raise RuntimeError("invalid HLS playback URL")
    proxies = _requests_proxies(proxy_url)
    clean_hdrs: dict[str, str] = {}
    for k, v in (req_headers or {}).items():
        ck = re.sub(r"[\r\n]+", "", str(k or "")).strip()
        cv = re.sub(r"[\r\n]+", "", str(v or "")).strip()
        if ck and cv:
            clean_hdrs[ck] = cv

    media_url = _pick_hls_media_playlist(safe_hls, clean_hdrs, proxies)
    safe_media = stash115_config.sanitize_http_url(media_url) or safe_hls

    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-protocol_whitelist", _FFMPEG_PROTOCOL_WHITELIST]
    if proxy_url:
        cmd += ["-http_proxy", proxy_url]
    if clean_hdrs:
        hdr_blob = "\r\n".join(f"{k}: {v}" for k, v in clean_hdrs.items()) + "\r\n"
        cmd += ["-headers", hdr_blob]
    cmd += [
        "-i", safe_media,
        "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k",
        str(out_mp3),
    ]
    env = os.environ.copy()
    if proxy_url:
        env["http_proxy"] = proxy_url
        env["https_proxy"] = proxy_url
    proc = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=600)
    if proc.returncode != 0 or not out_mp3.is_file() or out_mp3.stat().st_size < 4096:
        out_mp3.unlink(missing_ok=True)
        err = _sanitize_error_text((proc.stderr or "")[:260])
        raise RuntimeError(f"ffmpeg extract failed (rc={proc.returncode}): {err}")
    return out_mp3


def _normalize_api_endpoint(raw_url: str, kind: str) -> str:
    """Allow full endpoint URL or base URL (supporting /v1, /v3, /v4, /v1beta/openai, query strings)."""
    u = stash115_config.sanitize_http_url(raw_url or "")
    if not u:
        return ""
    sp = urllib.parse.urlsplit(u)
    path = sp.path.rstrip("/")
    suffix = "/audio/transcriptions" if kind == "asr" else "/chat/completions"
    if path.lower().endswith(suffix):
        return urllib.parse.urlunsplit((sp.scheme, sp.netloc, path, sp.query, ""))
    # Strip trailing /models, /completions, /chat/completions, /audio/transcriptions
    base_path = re.sub(
        r"/(?:audio/transcriptions|chat/completions|completions|models)$",
        "",
        path,
        flags=re.IGNORECASE,
    ).rstrip("/")
    if re.search(r"/v\d+(?:alpha\d*|beta\d*)?(?:/openai)?$", base_path, re.IGNORECASE):
        new_path = base_path + suffix
    else:
        new_path = (base_path + "/v1" + suffix) if base_path else ("/v1" + suffix)
    return urllib.parse.urlunsplit((sp.scheme, sp.netloc, new_path, sp.query, ""))


def _derive_models_urls(raw_url: str) -> list[str]:
    u = stash115_config.sanitize_http_url(raw_url or "")
    if not u:
        return []
    sp = urllib.parse.urlsplit(u)
    base_path = re.sub(
        r"/(?:audio/transcriptions|chat/completions|completions|models)$",
        "",
        sp.path.rstrip("/"),
        flags=re.IGNORECASE,
    ).rstrip("/")
    candidates = []
    if re.search(r"/v\d+(?:alpha\d*|beta\d*)?(?:/openai)?$", base_path, re.IGNORECASE):
        candidates.append(urllib.parse.urlunsplit((sp.scheme, sp.netloc, base_path + "/models", sp.query, "")))
    else:
        candidates.append(urllib.parse.urlunsplit((sp.scheme, sp.netloc, base_path + "/v1/models", sp.query, "")))
        candidates.append(urllib.parse.urlunsplit((sp.scheme, sp.netloc, base_path + "/models", sp.query, "")))
    # Native Ollama /api/tags fallback
    candidates.append(urllib.parse.urlunsplit((sp.scheme, sp.netloc, "/api/tags", "", "")))
    out: list[str] = []
    for c in candidates:
        if c not in out:
            out.append(c)
    return out


def fetch_ai_subtitle_models(
    cfg: dict[str, Any],
    target: str,
    *,
    withheld_keys: dict[str, bool] | None = None,
) -> dict[str, Any]:
    """Fetch available model IDs from an OpenAI-compatible (or Ollama) endpoint."""
    tgt = str(target or "llm").strip().lower()
    if tgt not in {"asr", "llm"}:
        return {"ok": False, "error": "invalid target (expected asr or llm)", "models": []}
    ai = cfg.get("ai_subtitle") or {}
    raw_url = str(ai.get("asr_url" if tgt == "asr" else "llm_url") or "").strip()
    api_key = str(ai.get("asr_api_key" if tgt == "asr" else "llm_api_key") or "").strip()
    err_url = _check_safe_endpoint_url(raw_url)
    if err_url:
        label = "ASR" if tgt == "asr" else "LLM"
        return {"ok": False, "error": f"{label} {err_url}", "models": []}

    urls = _derive_models_urls(raw_url)
    proxies = _requests_proxies(_effective_proxy(cfg))
    headers = {"Accept": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    last_err = "无法获取模型列表"
    raw_ids: list[str] = []
    used_url = ""
    key_withheld = bool((withheld_keys or {}).get(tgt))
    for mu in urls:
        try:
            r = requests.get(mu, headers=headers, proxies=proxies, timeout=15, allow_redirects=False)
            if 300 <= r.status_code < 400:
                last_err = f"接口返回重定向 (HTTP {r.status_code})，请直接填写最终 HTTPS/HTTP 接口地址"
                continue
            if r.status_code in {401, 403}:
                if key_withheld:
                    return {
                        "ok": False,
                        "error": f"接口域名/端口已变更，为保护原密钥安全未自动携带旧 API Key（HTTP {r.status_code}），请输入新站点的 API Key 后重试",
                        "models": [],
                    }
                return {"ok": False, "error": f"接口鉴权失败 (HTTP {r.status_code})，请检查 API Key", "models": []}
            if r.status_code != 200:
                snip = _sanitize_error_text((r.text or "").strip()[:120], cfg)
                last_err = f"HTTP {r.status_code}: {snip}"
                continue
            body = r.json()
            ids: list[str] = []
            if isinstance(body, dict) and isinstance(body.get("data"), list):
                for item in body["data"]:
                    if isinstance(item, dict) and item.get("id"):
                        ids.append(str(item["id"]).strip())
                    elif isinstance(item, str) and item.strip():
                        ids.append(item.strip())
            elif isinstance(body, dict) and isinstance(body.get("models"), list):
                for item in body["models"]:
                    if isinstance(item, dict):
                        mid = item.get("id") or item.get("name") or item.get("model")
                        if mid:
                            ids.append(str(mid).strip())
                    elif isinstance(item, str) and item.strip():
                        ids.append(item.strip())
            elif isinstance(body, list):
                for item in body:
                    if isinstance(item, dict) and (item.get("id") or item.get("name")):
                        ids.append(str(item.get("id") or item.get("name")).strip())
                    elif isinstance(item, str) and item.strip():
                        ids.append(item.strip())
            if ids:
                raw_ids = ids
                used_url = mu
                break
            last_err = "站点返回了空的模型列表"
        except Exception as e:
            last_err = _sanitize_error_text(f"请求失败：{e}", cfg)[:200]

    if not raw_ids:
        return {"ok": False, "error": last_err, "models": []}

    uniq = sorted(set(x for x in raw_ids if x), key=lambda s: s.lower())
    asr_kw = ("whisper", "transcrib", "sensevoice", "paraformer", "funasr", "asr", "stt", "audio")
    non_llm_kw = ("whisper", "transcrib", "tts", "embedding", "embed", "rerank", "dall-e", "flux", "imagen", "moderation", "audio")
    if tgt == "asr":
        preferred = [m for m in uniq if any(k in m.lower() for k in asr_kw)]
        others = [m for m in uniq if m not in set(preferred)]
        ranked = preferred + others
        matched_count = len(preferred)
    else:
        preferred = [m for m in uniq if not any(k in m.lower() for k in non_llm_kw)]
        others = [m for m in uniq if m not in set(preferred)]
        ranked = preferred + others
        matched_count = len(preferred)

    return {
        "ok": True,
        "target": tgt,
        "models": ranked[:300],
        "total": len(uniq),
        "preferred_count": matched_count,
        "models_url": used_url,
    }


def test_ai_subtitle_connection(
    cfg: dict[str, Any],
    *,
    withheld_keys: dict[str, bool] | None = None,
) -> dict[str, Any]:
    """Verify configured AI subtitle endpoints (API mode or Worker mode) safely."""
    ai = cfg.get("ai_subtitle") or {}
    mode = str(ai.get("mode") or "api").strip().lower()
    proxies = _requests_proxies(_effective_proxy(cfg))
    checks: dict[str, Any] = {}
    wk_map = withheld_keys or {}

    if mode == "worker":
        raw_worker = str(ai.get("worker_url") or "").strip().rstrip("/")
        err_w = _check_safe_endpoint_url(raw_worker)
        if err_w:
            return {"ok": False, "mode": "worker", "error": f"Worker {err_w}", "checks": checks}
        worker_token = str(ai.get("worker_token") or "").strip()
        w_headers = {"Authorization": f"Bearer {worker_token}"} if worker_token else {}
        t0 = time.monotonic()
        try:
            r = requests.get(f"{raw_worker}/health", headers=w_headers, proxies=proxies, timeout=10, allow_redirects=False)
            ms = int((time.monotonic() - t0) * 1000)
            ok = r.status_code == 200
            detail = ""
            try:
                j = r.json()
                detail = f"busy={j.get('busy')} completed={j.get('jobs_completed', 0)}"
            except Exception:
                detail = _sanitize_error_text((r.text or "")[:120], cfg)
            checks["worker"] = {"ok": ok, "status": r.status_code, "latency_ms": ms, "detail": detail}
            if r.status_code in {401, 403}:
                err_w_auth = (
                    f"Worker 地址已变更，为保护原令牌安全未自动携带旧令牌 (HTTP {r.status_code})，请输入新令牌"
                    if wk_map.get("worker")
                    else f"Worker 访问令牌认证失败 (HTTP {r.status_code})，请检查 WORKER_API_TOKEN"
                )
                checks["worker"]["error"] = err_w_auth
                return {"ok": False, "mode": "worker", "error": err_w_auth, "summary": err_w_auth, "checks": checks}
            return {
                "ok": ok,
                "mode": "worker",
                "summary": f"一体化 Worker 连通正常 ({ms}ms · {detail})" if ok else f"Worker 返回 HTTP {r.status_code}",
                "checks": checks,
            }
        except Exception as e:
            err_txt = _sanitize_error_text(str(e), cfg)[:220]
            checks["worker"] = {"ok": False, "error": err_txt}
            return {"ok": False, "mode": "worker", "error": f"Worker 无法连接：{err_txt}", "checks": checks}

    raw_asr = str(ai.get("asr_url") or "").strip()
    raw_llm = str(ai.get("llm_url") or "").strip()
    if not raw_asr and not raw_llm:
        return {"ok": False, "mode": "api", "error": "请至少填写 ASR 语音接口 URL 或 LLM 翻译接口 URL", "checks": checks}

    asr_url = _normalize_api_endpoint(raw_asr, "asr") if raw_asr else ""
    asr_key = str(ai.get("asr_api_key") or "").strip()
    asr_model = str(ai.get("asr_model") or "whisper-large-v3-turbo").strip()
    llm_url = _normalize_api_endpoint(raw_llm, "llm") if raw_llm else ""
    llm_key = str(ai.get("llm_api_key") or "").strip()
    llm_model = str(ai.get("llm_model") or "").strip()
    disable_thinking = bool(ai.get("llm_disable_thinking", False))

    # 1. ASR probe
    if raw_asr:
        err_a = _check_safe_endpoint_url(asr_url)
        if err_a:
            checks["asr"] = {"ok": False, "error": err_a}
        else:
            t0 = time.monotonic()
            headers = {"Authorization": f"Bearer {asr_key}"} if asr_key else {}
            try:
                models_url = _derive_models_urls(raw_asr)[0]
                r = requests.get(models_url, headers=headers, proxies=proxies, timeout=12, allow_redirects=False)
                ms = int((time.monotonic() - t0) * 1000)
                if r.status_code == 200:
                    checks["asr"] = {"ok": True, "status": 200, "latency_ms": ms, "detail": f"鉴权通过（模型：{asr_model}）"}
                elif r.status_code in {401, 403}:
                    hint = "（域名已变更未自动带旧 Key，请输入新 Key）" if wk_map.get("asr") else ""
                    checks["asr"] = {"ok": False, "status": r.status_code, "latency_ms": ms, "error": f"ASR 认证失败 HTTP {r.status_code}{hint}"}
                else:
                    r2 = requests.post(asr_url, headers=headers, data={"model": asr_model}, proxies=proxies, timeout=12, allow_redirects=False)
                    ms2 = int((time.monotonic() - t0) * 1000)
                    if r2.status_code in {200, 400, 415, 422}:
                        checks["asr"] = {"ok": True, "status": r2.status_code, "latency_ms": ms2, "detail": f"接口可达且鉴权通过 (HTTP {r2.status_code})"}
                    elif r2.status_code in {401, 403}:
                        hint = "（域名已变更未自动带旧 Key，请输入新 Key）" if wk_map.get("asr") else ""
                        checks["asr"] = {"ok": False, "status": r2.status_code, "latency_ms": ms2, "error": f"ASR 认证失败 HTTP {r2.status_code}{hint}"}
                    else:
                        snippet = _sanitize_error_text((r2.text or "")[:140], cfg)
                        checks["asr"] = {"ok": False, "status": r2.status_code, "latency_ms": ms2, "error": f"ASR HTTP {r2.status_code}: {snippet}"}
            except Exception as e:
                checks["asr"] = {"ok": False, "error": _sanitize_error_text(f"ASR 无法连接：{e}", cfg)[:220]}
    else:
        checks["asr"] = {"ok": False, "error": "未填写 ASR 接口 URL"}

    # 2. LLM probe
    if raw_llm:
        err_l = _check_safe_endpoint_url(llm_url)
        if err_l:
            checks["llm"] = {"ok": False, "error": err_l}
        elif not llm_model:
            checks["llm"] = {"ok": False, "error": "未填写 LLM 模型名（可点击「获取模型」选择）"}
        else:
            t0 = time.monotonic()
            headers = {"Content-Type": "application/json"}
            if llm_key:
                headers["Authorization"] = f"Bearer {llm_key}"
            body: dict[str, Any] = {
                "model": llm_model,
                "messages": [{"role": "user", "content": "Reply OK"}],
                "max_tokens": 8,
                "temperature": 0,
            }
            if disable_thinking:
                body["chat_template_kwargs"] = {"enable_thinking": False}
            try:
                r = requests.post(llm_url, headers=headers, json=body, proxies=proxies, timeout=20, allow_redirects=False)
                ms = int((time.monotonic() - t0) * 1000)
                if r.status_code == 200:
                    reply = ""
                    try:
                        reply = (((r.json().get("choices") or [{}])[0].get("message") or {}).get("content") or "").strip()[:30]
                    except Exception:
                        pass
                    checks["llm"] = {"ok": True, "status": 200, "latency_ms": ms, "detail": f"模型 {llm_model} 响应正常 ({ms}ms · {reply or 'OK'})"}
                elif r.status_code in {401, 403} and wk_map.get("llm"):
                    checks["llm"] = {"ok": False, "status": r.status_code, "latency_ms": ms, "error": f"LLM 域名已变更未自动带旧 Key (HTTP {r.status_code})，请输入新 Key"}
                else:
                    snippet = _sanitize_error_text((r.text or "")[:180], cfg)
                    checks["llm"] = {"ok": False, "status": r.status_code, "latency_ms": ms, "error": f"LLM HTTP {r.status_code}: {snippet}"}
            except Exception as e:
                checks["llm"] = {"ok": False, "error": _sanitize_error_text(f"LLM 无法连接：{e}", cfg)[:220]}
    else:
        checks["llm"] = {"ok": False, "error": "未填写 LLM 接口 URL"}

    all_ok = all(v.get("ok") for v in checks.values())
    parts = []
    for label, key in (("ASR", "asr"), ("LLM", "llm")):
        c = checks.get(key) or {}
        if c.get("ok"):
            parts.append(f"{label} ✅ {c.get('detail', '正常')}")
        else:
            parts.append(f"{label} ❌ {c.get('error', '失败')}")
    return {"ok": all_ok, "mode": "api", "summary": " ｜ ".join(parts), "checks": checks}


def _recover_interrupted_jobs(jobs_conn_fn: Callable[[], sqlite3.Connection], sub_dir: Path, logger: Any) -> None:
    """Reset stale extracting/translating rows after container restart and clean orphan temp audio."""
    try:
        conn = jobs_conn_fn()
        try:
            cur = conn.execute(
                "UPDATE subtitle_jobs SET status='queued', phase='服务重启后恢复排队', updated_at=? WHERE status IN ('extracting', 'translating')",
                (_now_str(),),
            )
            conn.commit()
            if cur.rowcount:
                logger.info("builtin AI subtitle recovered %s interrupted job(s)", cur.rowcount)
        finally:
            conn.close()
    except Exception as e:
        logger.warning("builtin AI subtitle recovery warn: %s", e)

    if sub_dir.is_dir():
        for p in sub_dir.glob("sub_*.mp3"):
            try:
                p.unlink(missing_ok=True)
            except OSError:
                pass
        for d in sub_dir.glob("sub_*_chunks*"):
            if d.is_dir():
                shutil.rmtree(d, ignore_errors=True)


def start_builtin_subtitle_loop(
    *,
    jobs_conn_fn: Callable[[], sqlite3.Connection],
    subtitle_dir_fn: Callable[[], str],
    resolve_playback_fn: Callable[[str, str], tuple[str | None, str, dict[str, str]]],
    tag_scene_fn: Callable[[str, str], None],
    scene_title_fn: Callable[[str], str],
    pick_auto_scene_fn: Callable[[set[str]], tuple[str, str] | None] | None,
    logger: Any,
) -> None:
    """Daemon loop inside stash-115; stays completely idle while ai_subtitle.enabled is False."""
    logger.info("builtin AI subtitle worker thread started (active only when ai_subtitle.enabled=true)")
    recovered_once = False
    while True:
        try:
            cfg = stash115_config.get_config()
            ai = cfg.get("ai_subtitle") or {}
            if not ai.get("enabled") or (cfg.get("workers") or {}).get("shadow_readonly"):
                recovered_once = False
                time.sleep(8)
                continue

            sub_dir = Path(subtitle_dir_fn())
            sub_dir.mkdir(parents=True, exist_ok=True)
            if not recovered_once:
                _recover_interrupted_jobs(jobs_conn_fn, sub_dir, logger)
                recovered_once = True

            mode = str(ai.get("mode") or "api").strip().lower()
            if mode == "worker" and not str(ai.get("worker_url") or "").strip():
                time.sleep(10)
                continue
            if mode == "api" and (not str(ai.get("asr_url") or "").strip() or not str(ai.get("llm_url") or "").strip() or not str(ai.get("llm_model") or "").strip()):
                time.sleep(10)
                continue

            start_h = _hour_value(ai, "auto_start_hour", 22)
            end_h = _hour_value(ai, "auto_end_hour", 8)
            daily_limit = int(ai.get("daily_auto_limit") or 0)
            c_day = cycle_day(start_h, end_h)

            job = None
            need_auto_pick = False
            existing_ids: set[str] = set()
            conn = jobs_conn_fn()
            try:
                row = conn.execute(
                    "SELECT * FROM subtitle_jobs WHERE status='queued' AND manual=1 ORDER BY priority DESC, updated_at ASC LIMIT 1"
                ).fetchone()
                if row:
                    job = dict(row)
                elif daily_limit > 0 and in_auto_window(start_h, end_h):
                    done_today = conn.execute(
                        "SELECT COUNT(*) AS cnt FROM subtitle_jobs WHERE status='done' AND manual=0 AND day_completed=?",
                        (c_day,),
                    ).fetchone()["cnt"]
                    if int(done_today or 0) < daily_limit:
                        row = conn.execute(
                            "SELECT * FROM subtitle_jobs WHERE status='queued' AND manual=0 ORDER BY priority DESC, updated_at ASC LIMIT 1"
                        ).fetchone()
                        if row:
                            job = dict(row)
                        elif pick_auto_scene_fn is not None:
                            need_auto_pick = True
                            today_iso = time.strftime("%Y-%m-%dT00:00:00")
                            existing_ids = {
                                str(r["scene_id"])
                                for r in conn.execute(
                                    "SELECT scene_id FROM subtitle_jobs WHERE status IN ('done','no_source','no_speech','queued','extracting','translating') OR (status='failed' AND updated_at >= ?)",
                                    (today_iso,),
                                ).fetchall()
                            }
            finally:
                conn.close()

            if not job and need_auto_pick and pick_auto_scene_fn is not None:
                for vtt in sub_dir.glob("*.zh.vtt"):
                    sid_p = vtt.name.split(".", 1)[0]
                    if sid_p.isdigit():
                        existing_ids.add(sid_p)
                picked = pick_auto_scene_fn(existing_ids)
                if picked:
                    p_sid, p_cat = picked
                    now = _now_str()
                    c_ins = jobs_conn_fn()
                    try:
                        c_ins.execute(
                            """INSERT OR REPLACE INTO subtitle_jobs
                                (scene_id, category, priority, status, phase, source, cues, error, manual, day_completed, created_at, updated_at, finished_at, srt_115_path)
                               VALUES (?, ?, 10, 'queued', '自动排期排队中', '', 0, '', 0, '', ?, ?, '', '')""",
                            (str(p_sid), str(p_cat), now, now),
                        )
                        c_ins.commit()
                        r_new = c_ins.execute("SELECT * FROM subtitle_jobs WHERE scene_id=?", (str(p_sid),)).fetchone()
                        if r_new:
                            job = dict(r_new)
                    finally:
                        c_ins.close()

            if not job:
                time.sleep(5)
                continue

            sid = str(job["scene_id"])
            cat = str(job.get("category") or "western")
            lang = "en" if cat == "western" else "ja"
            title = scene_title_fn(sid) or sid
            proxy_url = _effective_proxy(cfg)
            proxies = _requests_proxies(proxy_url)

            def _upd(**fields: Any) -> None:
                fields["updated_at"] = _now_str()
                c = jobs_conn_fn()
                try:
                    sets = ", ".join(f"{k}=?" for k in fields)
                    c.execute(f"UPDATE subtitle_jobs SET {sets} WHERE scene_id=?", list(fields.values()) + [sid])
                    c.commit()
                finally:
                    c.close()

            tmp_mp3 = None
            _set_active_scene_id(sid)
            try:
                _upd(status="extracting", phase="解析在线播放源…", error="")
                hls_url, source_key, req_headers = resolve_playback_fn(sid, cat)
                if not hls_url:
                    _upd(status="no_source", phase="暂无可用在线播放源", source="", error="no_hls_source", finished_at=_now_str())
                    continue

                _upd(source=source_key, phase=f"抽取音频中 ({source_key})…")
                fd, tmp_name = tempfile.mkstemp(prefix=f"sub_{sid}_", suffix=".mp3", dir=str(sub_dir))
                os.close(fd)
                tmp_mp3 = Path(tmp_name)
                _extract_hls_to_mp3(hls_url, req_headers, proxy_url, tmp_mp3)

                if mode == "worker":
                    _upd(status="translating", phase="一体化 Worker 识别翻译中…")
                    worker_url = str(ai.get("worker_url") or "").strip().rstrip("/")
                    err_w = _check_safe_endpoint_url(worker_url)
                    if err_w:
                        raise RuntimeError(f"Worker {err_w}")
                    worker_token = str(ai.get("worker_token") or "").strip()
                    w_headers = {"Content-Type": "application/octet-stream"}
                    if worker_token:
                        w_headers["Authorization"] = f"Bearer {worker_token}"
                    qs = urllib.parse.urlencode({"lang": lang, "scene_id": sid, "title": title[:120]})
                    with tmp_mp3.open("rb") as f:
                        resp = requests.post(
                            f"{worker_url}/transcribe-and-translate?{qs}",
                            data=f,
                            headers=w_headers,
                            proxies=proxies,
                            timeout=1800,
                        )
                    payload = resp.json()
                    if resp.status_code != 200 or not payload.get("ok"):
                        raise RuntimeError(payload.get("error") or f"worker HTTP {resp.status_code}")
                    vtt_text = str(payload.get("vtt") or "")
                    cue_cnt = int(payload.get("cues") or 0)
                    if cue_cnt <= 0 or not vtt_text.strip():
                        _upd(status="no_speech", phase="未检测到有效对白", cues=0, error="no_speech_detected", finished_at=_now_str())
                        continue
                else:
                    asr_url = _normalize_api_endpoint(ai.get("asr_url") or "", "asr")
                    llm_url = _normalize_api_endpoint(ai.get("llm_url") or "", "llm")
                    for lbl, u_chk in (("ASR", asr_url), ("LLM", llm_url)):
                        e_u = _check_safe_endpoint_url(u_chk)
                        if e_u:
                            raise RuntimeError(f"{lbl} {e_u}")

                    _upd(status="translating", phase="API 语音识别中 (ASR)…")
                    cues = _transcribe_via_asr_api(
                        asr_url=asr_url,
                        asr_model=str(ai.get("asr_model") or "whisper-large-v3-turbo").strip(),
                        asr_api_key=str(ai.get("asr_api_key") or "").strip(),
                        lang=lang,
                        mp3_path=tmp_mp3,
                        proxies=proxies,
                        cfg=cfg,
                    )
                    if not cues:
                        _upd(status="no_speech", phase="未检测到有效对白", cues=0, error="no_speech_detected", finished_at=_now_str())
                        continue
                    _upd(phase=f"API 翻译字幕中 ({len(cues)} 句)…")
                    vtt_text = _translate_cues_to_vtt(
                        cues=cues,
                        lang=lang,
                        title=title,
                        llm_url=llm_url,
                        llm_model=str(ai.get("llm_model") or "").strip(),
                        llm_api_key=str(ai.get("llm_api_key") or "").strip(),
                        disable_thinking=bool(ai.get("llm_disable_thinking", False)),
                        proxies=proxies,
                        cfg=cfg,
                    )
                    cue_cnt = len(cues)

                vtt_tmp = sub_dir / f"{sid}.zh.vtt.tmp"
                vtt_final = sub_dir / f"{sid}.zh.vtt"
                vtt_tmp.write_text(vtt_text, encoding="utf-8")
                os.replace(vtt_tmp, vtt_final)

                tag_id = str(ai.get("subtitle_tag_id") or "").strip()
                if tag_id:
                    try:
                        tag_scene_fn(sid, tag_id)
                    except Exception as te:
                        logger.warning("builtin subtitle tag scene=%s warn: %s", sid, _sanitize_error_text(te, cfg))

                _upd(
                    status="done",
                    phase="中文字幕已就绪",
                    cues=cue_cnt,
                    error="",
                    day_completed=cycle_day(start_h, end_h),
                    finished_at=_now_str(),
                )
                logger.info("builtin AI subtitle done scene=%s mode=%s cues=%s", sid, mode, cue_cnt)
            except Exception as exc:
                err_txt = _sanitize_error_text(f"{type(exc).__name__}: {exc}", cfg)[:360]
                logger.warning("builtin AI subtitle failed scene=%s: %s", sid, err_txt)
                _upd(status="failed", phase="翻译失败", error=err_txt, finished_at=_now_str())
            finally:
                _set_active_scene_id("")
                if tmp_mp3 is not None:
                    tmp_mp3.unlink(missing_ok=True)
        except Exception as loop_err:
            logger.warning("builtin AI subtitle loop error: %s", _sanitize_error_text(loop_err))
            time.sleep(10)
