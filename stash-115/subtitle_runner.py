"""Built-in AI Subtitle Runner & Connectivity Tester for stash-115.

Allows open-source users to drop in any OpenAI-compatible ASR (/v1/audio/transcriptions)
and LLM (/v1/chat/completions) URL + API Key directly from the Web UI without needing
a local GPU or host-side scripts, while also remaining 100% compatible with self-hosted
all-in-one GPU workers (mode="worker") or external host-side schedulers (enabled=False).
"""

from __future__ import annotations

import datetime
import os
import re
import sqlite3
import subprocess
import tempfile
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


def _in_auto_window(start_h: int, end_h: int) -> bool:
    h = datetime.datetime.now().hour
    if start_h == end_h:
        return True
    if start_h < end_h:
        return start_h <= h < end_h
    return h >= start_h or h < end_h


def _cycle_day(start_h: int, end_h: int) -> str:
    now = datetime.datetime.now()
    if start_h > end_h and now.hour < end_h:
        return (now - datetime.timedelta(days=1)).strftime("%Y-%m-%d")
    return now.strftime("%Y-%m-%d")


def _now_str() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")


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
) -> dict[int, str]:
    prompt = _build_prompt(lang, batch_items, prev_context, title)
    payload: dict[str, Any] = {
        "model": llm_model,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0.3,
        "max_tokens": 2048,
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
                snippet = (r.text or "")[:240]
                raise RuntimeError(f"LLM HTTP {r.status_code}: {snippet}")
            data = r.json()
            content = ((data.get("choices") or [{}])[0].get("message") or {}).get("content") or ""
            content = content.strip()
            content = re.sub(r"<think>.*?</think>", "", content, flags=re.S).strip()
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
    raise RuntimeError(f"LLM batch failed: {last_err}")


def _split_mp3_if_needed(mp3_path: Path) -> list[tuple[Path, float]]:
    """Split audio >22MB into 18-minute chunks so OpenAI/Groq 25MB limit is never hit."""
    if mp3_path.stat().st_size <= MAX_ASR_CHUNK_BYTES:
        return [(mp3_path, 0.0)]
    out_dir = mp3_path.parent / f"{mp3_path.stem}_chunks"
    out_dir.mkdir(parents=True, exist_ok=True)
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
) -> list[dict[str, Any]]:
    headers = {}
    if asr_api_key:
        headers["Authorization"] = f"Bearer {asr_api_key}"

    chunks = _split_mp3_if_needed(mp3_path)
    all_cues: list[dict[str, Any]] = []
    try:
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
                snippet = (r.text or "")[:260]
                raise RuntimeError(f"ASR HTTP {r.status_code}: {snippet}")
            body = r.json()
            segs = body.get("segments") or []
            if not segs and body.get("text"):
                segs = [{"start": 0.0, "end": 10.0, "text": body["text"]}]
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
    finally:
        if len(chunks) > 1:
            chunk_dir = chunks[0][0].parent
            for ch_path, _ in chunks:
                ch_path.unlink(missing_ok=True)
            try:
                chunk_dir.rmdir()
            except OSError:
                pass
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
) -> str:
    if not cues:
        return "WEBVTT\n\n"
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
        )
        for idx, orig in batch:
            zh = res.get(idx) or orig
            translated[idx] = zh
            prev_ctx.append(zh)

    lines = ["WEBVTT", ""]
    for i, c in enumerate(cues, 1):
        zh = translated.get(i) or c["text"]
        lines.append(f"{_fmt_vtt_ts(c['start'])} --> {_fmt_vtt_ts(c['end'])}")
        lines.append(zh)
        lines.append("")
    return "\n".join(lines)


def _extract_hls_to_mp3(hls_url: str, req_headers: dict[str, str], proxy_url: str, out_mp3: Path) -> Path:
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y"]
    if proxy_url:
        cmd += ["-http_proxy", proxy_url]
    hdr_lines = []
    for k, v in (req_headers or {}).items():
        if k and v:
            hdr_lines.append(f"{k}: {v}")
    if hdr_lines:
        cmd += ["-headers", "\r\n".join(hdr_lines) + "\r\n"]
    cmd += [
        "-i", hls_url,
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
        err = (proc.stderr or "")[:260]
        raise RuntimeError(f"ffmpeg extract failed (rc={proc.returncode}): {err}")
    return out_mp3


def _normalize_api_endpoint(raw_url: str, kind: str) -> str:
    """Allow either full endpoint URL or base URL (e.g. https://api.deepseek.com/v1)."""
    u = stash115_config.sanitize_http_url(raw_url or "").rstrip("/")
    if not u:
        return ""
    low = u.lower()
    if kind == "asr":
        if low.endswith("/audio/transcriptions"):
            return u
        if low.endswith("/v1") or "/v1/" in low:
            return u.rstrip("/") + "/audio/transcriptions"
        return u + "/v1/audio/transcriptions"
    if kind == "llm":
        if low.endswith("/chat/completions") or low.endswith("/completions"):
            return u
        if low.endswith("/v1") or "/v1/" in low:
            return u.rstrip("/") + "/chat/completions"
        return u + "/v1/chat/completions"
    return u


def _derive_models_urls(raw_url: str) -> list[str]:
    u = stash115_config.sanitize_http_url(raw_url or "").rstrip("/")
    if not u:
        return []
    stripped = re.sub(r"/(?:audio/transcriptions|chat/completions|completions|models)/?$", "", u, flags=re.IGNORECASE).rstrip("/")
    candidates = []
    if re.search(r"/v\d+(?:alpha\d*|beta\d*)?$", stripped, re.IGNORECASE):
        candidates.append(stripped + "/models")
    else:
        candidates.append(stripped + "/v1/models")
        candidates.append(stripped + "/models")
    # Also support native Ollama /api/tags fallback
    root_match = re.match(r"^(https?://[^/]+)", stripped, re.IGNORECASE)
    if root_match:
        candidates.append(root_match.group(1) + "/api/tags")
    out = []
    for c in candidates:
        if c not in out:
            out.append(c)
    return out


def fetch_ai_subtitle_models(cfg: dict[str, Any], target: str) -> dict[str, Any]:
    """Fetch available model IDs from an OpenAI-compatible (or Ollama) endpoint."""
    tgt = str(target or "llm").strip().lower()
    if tgt not in {"asr", "llm"}:
        return {"ok": False, "error": "invalid target (expected asr or llm)", "models": []}
    ai = cfg.get("ai_subtitle") or {}
    raw_url = str(ai.get("asr_url" if tgt == "asr" else "llm_url") or "").strip()
    api_key = str(ai.get("asr_api_key" if tgt == "asr" else "llm_api_key") or "").strip()
    urls = _derive_models_urls(raw_url)
    if not urls:
        label = "ASR" if tgt == "asr" else "LLM"
        return {"ok": False, "error": f"请先填写有效的 {label} 接口 URL（需以 http:// 或 https:// 开头）", "models": []}

    proxies = _requests_proxies(_effective_proxy(cfg))
    headers = {"Accept": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    last_err = "无法获取模型列表"
    raw_ids: list[str] = []
    used_url = ""
    for mu in urls:
        try:
            r = requests.get(mu, headers=headers, proxies=proxies, timeout=15)
            if r.status_code in {401, 403}:
                return {"ok": False, "error": f"接口鉴权失败 (HTTP {r.status_code})，请检查 API Key", "models": []}
            if r.status_code != 200:
                snip = (r.text or "").strip()[:120]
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
            last_err = f"请求失败：{e}"[:200]

    if not raw_ids:
        return {"ok": False, "error": last_err, "models": []}

    # Deduplicate and smart-rank (ASR audio models first for asr; chat models first for llm)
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


def test_ai_subtitle_connection(cfg: dict[str, Any]) -> dict[str, Any]:
    """Verify configured AI subtitle endpoints (API mode or Worker mode) safely."""
    ai = cfg.get("ai_subtitle") or {}
    mode = str(ai.get("mode") or "api").strip().lower()
    proxies = _requests_proxies(_effective_proxy(cfg))
    checks: dict[str, Any] = {}

    if mode == "worker":
        worker_url = stash115_config.sanitize_http_url(ai.get("worker_url") or "").rstrip("/")
        if not worker_url:
            return {"ok": False, "mode": "worker", "error": "请先填写自建一体化 Worker URL（例如 http://192.168.1.50:13315）", "checks": checks}
        t0 = time.monotonic()
        try:
            r = requests.get(f"{worker_url}/health", proxies=proxies, timeout=10)
            ms = int((time.monotonic() - t0) * 1000)
            ok = r.status_code == 200
            detail = ""
            try:
                j = r.json()
                busy = j.get("busy")
                completed = j.get("jobs_completed", 0)
                detail = f"busy={busy} completed={completed}"
            except Exception:
                detail = (r.text or "")[:120]
            checks["worker"] = {"ok": ok, "status": r.status_code, "latency_ms": ms, "detail": detail}
            return {
                "ok": ok,
                "mode": "worker",
                "summary": f"一体化 Worker 连通正常 ({ms}ms · {detail})" if ok else f"Worker 返回 HTTP {r.status_code}",
                "checks": checks,
            }
        except Exception as e:
            checks["worker"] = {"ok": False, "error": str(e)[:220]}
            return {"ok": False, "mode": "worker", "error": f"Worker 无法连接：{e}", "checks": checks}

    asr_url = _normalize_api_endpoint(ai.get("asr_url") or "", "asr")
    asr_key = str(ai.get("asr_api_key") or "").strip()
    asr_model = str(ai.get("asr_model") or "whisper-large-v3-turbo").strip()
    llm_url = _normalize_api_endpoint(ai.get("llm_url") or "", "llm")
    llm_key = str(ai.get("llm_api_key") or "").strip()
    llm_model = str(ai.get("llm_model") or "").strip()
    disable_thinking = bool(ai.get("llm_disable_thinking", False))

    if not asr_url and not llm_url:
        return {"ok": False, "mode": "api", "error": "请至少填写 ASR 语音接口 URL 或 LLM 翻译接口 URL", "checks": checks}

    # 1. ASR probe
    if asr_url:
        t0 = time.monotonic()
        headers = {"Authorization": f"Bearer {asr_key}"} if asr_key else {}
        try:
            models_url = re.sub(r"/audio/transcriptions/?$", "/models", asr_url)
            if models_url != asr_url:
                r = requests.get(models_url, headers=headers, proxies=proxies, timeout=12)
                ms = int((time.monotonic() - t0) * 1000)
                if r.status_code == 200:
                    checks["asr"] = {"ok": True, "status": 200, "latency_ms": ms, "detail": f"鉴权通过（模型：{asr_model}）"}
                elif r.status_code in {401, 403}:
                    checks["asr"] = {"ok": False, "status": r.status_code, "latency_ms": ms, "error": f"ASR API Key 认证失败 (HTTP {r.status_code})"}
                else:
                    r2 = requests.post(asr_url, headers=headers, data={"model": asr_model}, proxies=proxies, timeout=12)
                    ms2 = int((time.monotonic() - t0) * 1000)
                    if r2.status_code in {400, 415, 422}:
                        checks["asr"] = {"ok": True, "status": r2.status_code, "latency_ms": ms2, "detail": f"接口可达且鉴权通过 (HTTP {r2.status_code})"}
                    elif r2.status_code in {401, 403}:
                        checks["asr"] = {"ok": False, "status": r2.status_code, "latency_ms": ms2, "error": f"ASR API Key 认证失败 (HTTP {r2.status_code})"}
                    else:
                        snippet = (r2.text or "")[:140]
                        checks["asr"] = {"ok": False, "status": r2.status_code, "latency_ms": ms2, "error": f"ASR HTTP {r2.status_code}: {snippet}"}
            else:
                r2 = requests.post(asr_url, headers=headers, data={"model": asr_model}, proxies=proxies, timeout=12)
                ms2 = int((time.monotonic() - t0) * 1000)
                if r2.status_code in {200, 400, 415, 422}:
                    checks["asr"] = {"ok": True, "status": r2.status_code, "latency_ms": ms2, "detail": f"接口可达 (HTTP {r2.status_code})"}
                else:
                    snippet = (r2.text or "")[:140]
                    checks["asr"] = {"ok": False, "status": r2.status_code, "latency_ms": ms2, "error": f"ASR HTTP {r2.status_code}: {snippet}"}
        except Exception as e:
            checks["asr"] = {"ok": False, "error": f"ASR 无法连接：{e}"[:220]}
    else:
        checks["asr"] = {"ok": False, "error": "未填写 ASR 接口 URL"}

    # 2. LLM probe
    if llm_url:
        if not llm_model:
            checks["llm"] = {"ok": False, "error": "未填写 LLM 模型名（如 deepseek-chat / gpt-4o-mini / qwen2.5:14b）"}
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
                r = requests.post(llm_url, headers=headers, json=body, proxies=proxies, timeout=20)
                ms = int((time.monotonic() - t0) * 1000)
                if r.status_code == 200:
                    reply = ""
                    try:
                        reply = (((r.json().get("choices") or [{}])[0].get("message") or {}).get("content") or "").strip()[:30]
                    except Exception:
                        pass
                    reply_lbl = reply or "OK"
                    checks["llm"] = {"ok": True, "status": 200, "latency_ms": ms, "detail": f"模型 {llm_model} 响应正常 ({ms}ms · {reply_lbl})"}
                else:
                    snippet = (r.text or "")[:180]
                    checks["llm"] = {"ok": False, "status": r.status_code, "latency_ms": ms, "error": f"LLM HTTP {r.status_code}: {snippet}"}
            except Exception as e:
                checks["llm"] = {"ok": False, "error": f"LLM 无法连接：{e}"[:220]}
    else:
        checks["llm"] = {"ok": False, "error": "未填写 LLM 接口 URL"}

    all_ok = all(v.get("ok") for v in checks.values())
    parts = []
    for label, key in (("ASR", "asr"), ("LLM", "llm")):
        c = checks.get(key) or {}
        if c.get("ok"):
            detail_msg = c.get("detail", "正常")
            parts.append(f"{label} ✅ {detail_msg}")
        else:
            err_msg = c.get("error", "失败")
            parts.append(f"{label} ❌ {err_msg}")
    return {"ok": all_ok, "mode": "api", "summary": " ｜ ".join(parts), "checks": checks}


def start_builtin_subtitle_loop(
    *,
    jobs_conn_fn: Callable[[], sqlite3.Connection],
    subtitle_dir_fn: Callable[[], str],
    resolve_playback_fn: Callable[[str, str], tuple[str | None, str, dict[str, str]]],
    tag_scene_fn: Callable[[str, str], None],
    scene_title_fn: Callable[[str], str],
    logger: Any,
) -> None:
    """Daemon loop inside stash-115; stays completely idle while ai_subtitle.enabled is False."""
    logger.info("builtin AI subtitle worker thread started (active only when ai_subtitle.enabled=true)")
    while True:
        try:
            cfg = stash115_config.get_config()
            ai = cfg.get("ai_subtitle") or {}
            if not ai.get("enabled") or (cfg.get("workers") or {}).get("shadow_readonly"):
                time.sleep(8)
                continue

            mode = str(ai.get("mode") or "api").strip().lower()
            if mode == "worker" and not str(ai.get("worker_url") or "").strip():
                time.sleep(10)
                continue
            if mode == "api" and (not str(ai.get("asr_url") or "").strip() or not str(ai.get("llm_url") or "").strip() or not str(ai.get("llm_model") or "").strip()):
                time.sleep(10)
                continue

            job = None
            conn = jobs_conn_fn()
            try:
                row = conn.execute(
                    "SELECT * FROM subtitle_jobs WHERE status='queued' AND manual=1 ORDER BY priority DESC, updated_at ASC LIMIT 1"
                ).fetchone()
                if row:
                    job = dict(row)
                else:
                    daily_limit = int(ai.get("daily_auto_limit") or 0)
                    start_h = int(ai.get("auto_start_hour") or 22)
                    end_h = int(ai.get("auto_end_hour") or 8)
                    if daily_limit > 0 and _in_auto_window(start_h, end_h):
                        done_today = conn.execute(
                            "SELECT COUNT(*) AS cnt FROM subtitle_jobs WHERE status='done' AND manual=0 AND day_completed=?",
                            (_cycle_day(start_h, end_h),),
                        ).fetchone()["cnt"]
                        if int(done_today or 0) < daily_limit:
                            row = conn.execute(
                                "SELECT * FROM subtitle_jobs WHERE status='queued' AND manual=0 ORDER BY priority DESC, updated_at ASC LIMIT 1"
                            ).fetchone()
                            if row:
                                job = dict(row)
            finally:
                conn.close()

            if not job:
                time.sleep(5)
                continue

            sid = str(job["scene_id"])
            cat = str(job.get("category") or "western")
            lang = "en" if cat == "western" else "ja"
            title = scene_title_fn(sid) or sid
            sub_dir = Path(subtitle_dir_fn())
            sub_dir.mkdir(parents=True, exist_ok=True)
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
                    qs = urllib.parse.urlencode({"lang": lang, "scene_id": sid, "title": title[:120]})
                    with tmp_mp3.open("rb") as f:
                        resp = requests.post(
                            f"{worker_url}/transcribe-and-translate?{qs}",
                            data=f,
                            headers={"Content-Type": "application/octet-stream"},
                            proxies=proxies,
                            timeout=1800,
                        )
                    payload = resp.json()
                    if resp.status_code != 200 or not payload.get("ok"):
                        raise RuntimeError(payload.get("error") or f"worker HTTP {resp.status_code}")
                    vtt_text = str(payload.get("vtt") or "")
                    cue_cnt = int(payload.get("cues") or 0)
                else:
                    _upd(status="translating", phase="API 语音识别中 (ASR)…")
                    cues = _transcribe_via_asr_api(
                        asr_url=_normalize_api_endpoint(ai.get("asr_url") or "", "asr"),
                        asr_model=str(ai.get("asr_model") or "whisper-large-v3-turbo").strip(),
                        asr_api_key=str(ai.get("asr_api_key") or "").strip(),
                        lang=lang,
                        mp3_path=tmp_mp3,
                        proxies=proxies,
                    )
                    _upd(phase=f"API 翻译字幕中 ({len(cues)} 句)…")
                    vtt_text = _translate_cues_to_vtt(
                        cues=cues,
                        lang=lang,
                        title=title,
                        llm_url=_normalize_api_endpoint(ai.get("llm_url") or "", "llm"),
                        llm_model=str(ai.get("llm_model") or "").strip(),
                        llm_api_key=str(ai.get("llm_api_key") or "").strip(),
                        disable_thinking=bool(ai.get("llm_disable_thinking", False)),
                        proxies=proxies,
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
                        logger.warning("builtin subtitle tag scene=%s warn: %s", sid, te)

                start_h = int(ai.get("auto_start_hour") or 22)
                end_h = int(ai.get("auto_end_hour") or 8)
                _upd(
                    status="done",
                    phase="中文字幕已就绪",
                    cues=cue_cnt,
                    error="",
                    day_completed=_cycle_day(start_h, end_h),
                    finished_at=_now_str(),
                )
                logger.info("builtin AI subtitle done scene=%s mode=%s cues=%s", sid, mode, cue_cnt)
            except Exception as exc:
                err_txt = f"{type(exc).__name__}: {exc}"[:360]
                logger.warning("builtin AI subtitle failed scene=%s: %s", sid, err_txt)
                _upd(status="failed", phase="翻译失败", error=err_txt, finished_at=_now_str())
            finally:
                if tmp_mp3 is not None:
                    tmp_mp3.unlink(missing_ok=True)
        except Exception as loop_err:
            logger.warning("builtin AI subtitle loop error: %s", loop_err)
            time.sleep(10)
