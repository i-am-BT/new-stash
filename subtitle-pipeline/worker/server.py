#!/usr/bin/env python3
"""
Local GPU AI Subtitle Worker for new-stash.
- Runs faster-whisper (e.g. large-v3-turbo int8 on CUDA) for ASR and immediately unloads VRAM.
- Translates cues via an OpenAI-compatible local LLM endpoint (single-slot serialized queue).
"""

import gc
import hmac
import json
import os
import re
import subprocess
import tempfile
import threading
import time
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import av
import numpy as np
from faster_whisper import WhisperModel

MODEL_DIR = os.environ.get("WHISPER_MODEL_DIR", "./models/faster-whisper-large-v3-turbo")
WHISPER_DEVICE = os.environ.get("WHISPER_DEVICE", "cuda")
WHISPER_COMPUTE_TYPE = os.environ.get("WHISPER_COMPUTE_TYPE", "int8")
LLM_URL = os.environ.get("LLM_URL", "http://127.0.0.1:11434/v1/chat/completions")
LLM_MODEL = os.environ.get("LLM_MODEL", "local-model")
LLM_API_KEY = os.environ.get("LLM_API_KEY", "").strip()
LLM_DISABLE_THINKING = os.environ.get("LLM_DISABLE_THINKING", "false").strip().lower() in {"1", "true", "yes", "on"}
SCHEDULER_STATUS_URL = os.environ.get("SCHEDULER_STATUS_URL", "").strip()
REQUIRED_TEXT_MODEL = os.environ.get("REQUIRED_TEXT_MODEL", "").strip()
LISTEN_HOST = os.environ.get("LISTEN_HOST", "0.0.0.0")
LISTEN_PORT = int(os.environ.get("LISTEN_PORT", "13315"))
WORKER_API_TOKEN = os.environ.get("WORKER_API_TOKEN", "").strip()

JOB_LOCK = threading.Lock()
STATE_LOCK = threading.Lock()
STATE = {
    "busy": False,
    "current_job": None,
    "jobs_completed": 0,
    "last_finished_at": None,
}

JA_HALLUCINATION_RE = re.compile(
    r"^(ご視聴ありがとうございました|チャンネル登録.*|お疲れ様でした|最後までご視聴.*|字幕制作.*|サブタイトル.*|ありがとうございまし.*|見てくれてありがとう.*|おやすみなさい|ん+)[。！!．.\s]*$"
)
EN_HALLUCINATION_RE = re.compile(
    r"^(thank you for watching|thanks for watching|please subscribe|subscribe to.*|subtitles by.*|captions by.*|amara\.org.*|www\..*|you|bye\.?|\[music\]|\(music\)|♪+)[.!?\s]*$",
    re.IGNORECASE,
)


def gpu_stats():
    try:
        out = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=memory.used,memory.total", "--format=csv,noheader,nounits"],
            text=True,
            timeout=5,
        ).strip()
        used, total = [int(x.strip()) for x in out.splitlines()[0].split(",")[:2]]
        return used, total
    except Exception:
        return 0, 0


def wait_for_scheduler_if_configured(max_wait_sec=300):
    if not SCHEDULER_STATUS_URL:
        return
    deadline = time.time() + max_wait_sec
    while True:
        with urllib.request.urlopen(SCHEDULER_STATUS_URL, timeout=5) as resp:
            st = json.loads(resp.read().decode("utf-8"))
        if REQUIRED_TEXT_MODEL and st.get("text_model") != REQUIRED_TEXT_MODEL:
            raise RuntimeError(f"active text_model is {st.get('text_model')!r}, expected {REQUIRED_TEXT_MODEL!r}")
        if st.get("current", "text") == "text" and not st.get("switching_model"):
            return
        if time.time() >= deadline:
            raise RuntimeError("timed out waiting for text mode")
        time.sleep(5)


def decode_mono_16k(path: str) -> np.ndarray:
    resampler = av.audio.resampler.AudioResampler(format="s16", layout="mono", rate=16000)
    chunks = []
    with av.open(path, mode="r") as container:
        if not [s for s in container.streams if s.type == "audio"]:
            raise RuntimeError("no audio stream in input")
        for frame in container.decode(audio=0):
            for out_f in resampler.resample(frame):
                chunks.append(out_f.to_ndarray().reshape(-1))
        for out_f in resampler.resample(None):
            chunks.append(out_f.to_ndarray().reshape(-1))
    pcm = np.concatenate(chunks) if chunks else np.zeros(0, dtype=np.int16)
    return pcm.astype(np.float32) / 32768.0


def fmt_ts(sec: float) -> str:
    ms = max(0, int(round(sec * 1000)))
    h, rem = divmod(ms, 3600000)
    m, rem = divmod(rem, 60000)
    s, ms = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}.{ms:03d}"


def build_prompt(lang: str, batch_items, prev_context, title: str):
    lines_text = "\n".join(f"{it['idx']}: {it['src']}" for it in batch_items)
    ctx_block = ""
    if prev_context:
        ctx_block = "【前文参考（仅作语境，不要输出）】\n" + "\n".join(prev_context[-2:]) + "\n\n"
    title_hint = f"影片参考标题：{title}\n" if title else ""
    if lang == "ja":
        return (
            "你是专业影视字幕翻译。请将下面带编号的日语对话逐条翻译为自然、口语化、忠实原意的简体中文字幕。\n"
            f"{title_hint}"
            "要求：\n"
            "1. 严格保留原有编号，只输出 JSON 对象，格式为 {\"编号\": \"中文译文\", ...}，不要输出任何额外解释或代码块标记。\n"
            "2. 译文简洁自然，适合字幕阅读，如实传达原意与语气，不要审查或擅自删改。\n"
            "3. 这是语音识别(ASR)结果，若出现明显同音误识，请结合前后文自然纠错后再译。\n\n"
            f"{ctx_block}【待翻译日语台词】\n{lines_text}"
        )
    return (
        "你是专业影视字幕翻译。请将下面带编号的英语对话逐条翻译为自然、地道、口语化且忠实原意的简体中文字幕。\n"
        f"{title_hint}"
        "要求：\n"
        "1. 严格保留原有编号，只输出 JSON 对象，格式为 {\"编号\": \"中文译文\", ...}，不要输出任何额外解释或代码块标记。\n"
        "2. 译文简洁流畅，适合中文字幕阅读，如实传达原意、俚语与语气，不要审查或擅自淡化删改。\n"
        "3. 这是语音识别(ASR)结果，若出现明显同音/口音误识或断句偏差，请结合前后文自然纠错后再译。\n\n"
        f"{ctx_block}【待翻译英语台词】\n{lines_text}"
    )


def call_llm(lang: str, batch_items, prev_context, title: str):
    prompt = build_prompt(lang, batch_items, prev_context, title)
    payload = {
        "model": LLM_MODEL,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0.3,
        "max_tokens": 2048,
    }
    if LLM_DISABLE_THINKING:
        payload["chat_template_kwargs"] = {"enable_thinking": False}
    raw_body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if LLM_API_KEY:
        headers["Authorization"] = f"Bearer {LLM_API_KEY}"
    for _ in range(2):
        try:
            req = urllib.request.Request(LLM_URL, data=raw_body, headers=headers)
            with urllib.request.urlopen(req, timeout=180) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            content = (data["choices"][0]["message"].get("content") or "").strip()
            m = re.search(r"\{[\s\S]*\}", content)
            if m:
                parsed = json.loads(m.group(0))
                if isinstance(parsed, dict) and parsed:
                    return parsed
        except Exception:
            time.sleep(2)
    return {}


def run_job(audio_path: str, lang: str, scene_id: str, title: str):
    t0 = time.time()
    wait_for_scheduler_if_configured()
    used, _ = gpu_stats()
    peak_gpu = used

    audio_arr = decode_mono_16k(audio_path)
    duration_sec = len(audio_arr) / 16000.0
    if duration_sec < 1.0:
        raise RuntimeError(f"audio too short: {duration_sec:.2f}s")

    t_asr0 = time.time()
    model = WhisperModel(MODEL_DIR, device=WHISPER_DEVICE, compute_type=WHISPER_COMPUTE_TYPE)
    try:
        segments, _ = model.transcribe(
            audio_arr,
            language=lang,
            beam_size=5,
            vad_filter=False,
            condition_on_previous_text=False,
            no_speech_threshold=0.6,
            compression_ratio_threshold=2.2,
        )
        hallu_re = JA_HALLUCINATION_RE if lang == "ja" else EN_HALLUCINATION_RE
        items = []
        prev_txt = ""
        repeat_run = 0
        for seg in segments:
            txt = re.sub(r"\s+", " ", seg.text).strip()
            if not txt or hallu_re.match(txt):
                continue
            if txt.lower() == prev_txt.lower():
                repeat_run += 1
                if repeat_run >= 3:
                    continue
            else:
                prev_txt = txt
                repeat_run = 0
            items.append({"idx": len(items) + 1, "start": float(seg.start), "end": float(seg.end), "src": txt})
            if len(items) % 40 == 0:
                u, _ = gpu_stats()
                peak_gpu = max(peak_gpu, u)
    finally:
        del model
        gc.collect()
    t_asr = time.time() - t_asr0

    if not items:
        raise RuntimeError("no_speech_detected")

    t_tr0 = time.time()
    prev_ctx = []
    for i in range(0, len(items), 25):
        batch = items[i:i + 25]
        parsed = call_llm(lang, batch, prev_ctx, title)
        for it in batch:
            zh = parsed.get(str(it["idx"])) or parsed.get(it["idx"]) or ""
            it["zh"] = str(zh).strip() or it["src"]
        prev_ctx = [f"{it['src']} => {it['zh']}" for it in batch[-2:]]
    t_tr = time.time() - t_tr0

    vtt_lines = ["WEBVTT", ""]
    for it in items:
        vtt_lines.append(f"{fmt_ts(it['start'])} --> {fmt_ts(it['end'])}")
        vtt_lines.append(it["zh"])
        vtt_lines.append("")

    return {
        "ok": True,
        "scene_id": scene_id,
        "lang": lang,
        "duration_sec": round(duration_sec, 1),
        "asr_sec": round(t_asr, 2),
        "translate_sec": round(t_tr, 2),
        "total_sec": round(time.time() - t0, 2),
        "cues": len(items),
        "gpu_peak_mib": peak_gpu,
        "vtt": "\n".join(vtt_lines),
    }


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _send_json(self, code: int, obj: dict):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _check_worker_auth(self) -> bool:
        if not WORKER_API_TOKEN:
            return True
        auth = (self.headers.get("Authorization") or "").strip()
        expected = f"Bearer {WORKER_API_TOKEN}"
        if hmac.compare_digest(auth.encode("utf-8"), expected.encode("utf-8")):
            return True
        self._send_json(401, {"ok": False, "error": "unauthorized (invalid WORKER_API_TOKEN)"})
        return False

    def do_GET(self):
        if urllib.parse.urlsplit(self.path).path == "/health":
            used, total = gpu_stats()
            with STATE_LOCK:
                st = dict(STATE)
            self._send_json(200, {"ok": True, **st, "gpu_used_mib": used, "gpu_total_mib": total})
            return
        self._send_json(404, {"ok": False, "error": "not_found"})

    def do_POST(self):
        if not self._check_worker_auth():
            return
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path != "/transcribe-and-translate":
            self._send_json(404, {"ok": False, "error": "not_found"})
            return
        qs = urllib.parse.parse_qs(parsed.query)
        lang = (qs.get("lang", ["en"])[0] or "en").lower()
        if lang not in ("en", "ja"):
            lang = "en"
        scene_id = qs.get("scene_id", [""])[0]
        title = qs.get("title", [""])[0]
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0 or length > 500 * 1024 * 1024:
            self._send_json(400, {"ok": False, "error": "invalid Content-Length"})
            return

        tmp_fd, tmp_path = tempfile.mkstemp(prefix="sub_", suffix=".audio")
        try:
            remaining = length
            with os.fdopen(tmp_fd, "wb") as f:
                while remaining > 0:
                    chunk = self.rfile.read(min(remaining, 1024 * 1024))
                    if not chunk:
                        break
                    f.write(chunk)
                    remaining -= len(chunk)
            with JOB_LOCK:
                with STATE_LOCK:
                    STATE["busy"] = True
                    STATE["current_job"] = {"scene_id": scene_id, "lang": lang}
                try:
                    res = run_job(tmp_path, lang, scene_id, title)
                    with STATE_LOCK:
                        STATE["jobs_completed"] += 1
                        STATE["last_finished_at"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
                    self._send_json(200, res)
                except Exception as e:
                    self._send_json(500, {"ok": False, "error": str(e)})
                finally:
                    with STATE_LOCK:
                        STATE["busy"] = False
                        STATE["current_job"] = None
        finally:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


def main():
    srv = ThreadingHTTPServer((LISTEN_HOST, LISTEN_PORT), Handler)
    print(f"stash-subtitle-worker listening on {LISTEN_HOST}:{LISTEN_PORT}", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
