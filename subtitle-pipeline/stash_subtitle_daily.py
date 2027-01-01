#!/usr/bin/env python3
"""
Daily AI Subtitle Pipeline for new-stash.
- Pulls audio strictly from online HLS streams (PornMz audio-only track / MissAV lowest bitrate)
  via an optional dedicated AUDIO_PROXY (zero CloudDrive2/115 video streaming).
- Sends mono 16kHz MP3 to a local GPU Whisper + LLM worker (subtitle-pipeline/worker/server.py).
- Saves WebVTT (<scene_id>.zh.vtt) for Stash inline playback, tags the scene in Stash,
  and optionally writes a matching UTF-8 .srt next to the movie file via zero-traversal local index lookup.
"""

import concurrent.futures
import json
import os
import re
import sqlite3
import subprocess
import sys
import time
import urllib.parse
from pathlib import Path

import requests

REPO_ROOT = Path(__file__).resolve().parents[1]
DAILY_AUTO_LIMIT = int(os.environ.get("SUBTITLE_DAILY_AUTO_LIMIT", "20"))
STASH_ENV_PATH = Path(os.environ.get("STASH_ENV_PATH", str(REPO_ROOT / ".env")))
STASH_DB_PATH = os.environ.get("STASH_DB_PATH", str(REPO_ROOT / "metadata/stash-go.sqlite"))
STASH_GATEWAY_URL = os.environ.get("STASH_GATEWAY_URL", "http://127.0.0.1:9999").rstrip("/")
SUBTITLE_DIR = Path(os.environ.get("SUBTITLE_DIR", str(REPO_ROOT / "data/stash-115/subtitles")))
TMP_DIR = SUBTITLE_DIR / "_tmp"
JOBS_DB_PATH = SUBTITLE_DIR / "jobs.sqlite3"
AUDIO_PROXY = os.environ.get("AUDIO_PROXY", "").strip()
AI_WORKER_URL = os.environ.get("AI_WORKER_URL", "http://127.0.0.1:13315").rstrip("/")
IN_LIBRARY_TAG_ID = int(os.environ.get("IN_LIBRARY_TAG_ID", "0"))
SUBTITLE_TAG_ID = os.environ.get("SUBTITLE_TAG_ID", "").strip()
MAX_WORKERS = int(os.environ.get("HLS_DOWNLOAD_WORKERS", "8"))
POLL_IDLE_SEC = int(os.environ.get("SUBTITLE_POLL_IDLE_SEC", "5"))

# Optional zero-traversal .srt sync to cloud/local movie folder
LIBRARY_INDEX_DB = os.environ.get("LIBRARY_INDEX_DB", str(REPO_ROOT / "data/ext-db/stash-library/index.sqlite3"))
STASH115_QUEUE_DB = os.environ.get("STASH115_QUEUE_DB", str(REPO_ROOT / "data/stash-115/queue.sqlite3"))
STRM_PREFIX = os.environ.get("STRM_PREFIX", "").strip()
CLOUD_MOUNT_ROOT = os.environ.get("CLOUD_MOUNT_ROOT", "").strip()
MOVIE_SUBDIR = os.environ.get("MOVIE_SUBDIR", "").strip()
FFMPEG_DOCKER_CONTAINER = os.environ.get("FFMPEG_DOCKER_CONTAINER", "stash-115").strip()
FFMPEG_CONTAINER_STATE_DIR = os.environ.get("FFMPEG_CONTAINER_STATE_DIR", "/app/state").rstrip("/")
STASH_115_CODE_DIR = os.environ.get("STASH_115_CODE_DIR", str(REPO_ROOT / "stash-115"))
VIDEO_EXTS = {".mp4", ".mkv", ".avi", ".wmv", ".mov", ".m4v", ".ts", ".webm"}


def log(msg: str):
    ts = time.strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{ts}] {msg}", flush=True)


def load_api_key() -> str:
    env_key = os.environ.get("STASH_API_KEY", "").strip()
    if env_key:
        return env_key
    if STASH_ENV_PATH.is_file():
        for line in STASH_ENV_PATH.read_text(encoding="utf-8", errors="ignore").splitlines():
            if line.startswith("STASH_API_KEY="):
                return line.split("=", 1)[1].strip().strip("\"'")
    return ""


def today_str() -> str:
    return time.strftime("%Y-%m-%d")


def now_str() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")


def jobs_conn() -> sqlite3.Connection:
    SUBTITLE_DIR.mkdir(parents=True, exist_ok=True)
    TMP_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(JOBS_DB_PATH), timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=15000")
    conn.execute(
        """CREATE TABLE IF NOT EXISTS subtitle_jobs (
            scene_id TEXT PRIMARY KEY,
            category TEXT NOT NULL DEFAULT "western",
            priority INTEGER NOT NULL DEFAULT 10,
            status TEXT NOT NULL DEFAULT "queued",
            phase TEXT NOT NULL DEFAULT "",
            source TEXT NOT NULL DEFAULT "",
            cues INTEGER NOT NULL DEFAULT 0,
            error TEXT NOT NULL DEFAULT "",
            manual INTEGER NOT NULL DEFAULT 0,
            day_completed TEXT NOT NULL DEFAULT "",
            created_at TEXT NOT NULL DEFAULT "",
            updated_at TEXT NOT NULL DEFAULT "",
            finished_at TEXT NOT NULL DEFAULT "",
            srt_115_path TEXT NOT NULL DEFAULT ""
        )"""
    )
    cols = {r[1] for r in conn.execute("PRAGMA table_info(subtitle_jobs)").fetchall()}
    if "srt_115_path" not in cols:
        conn.execute("ALTER TABLE subtitle_jobs ADD COLUMN srt_115_path TEXT NOT NULL DEFAULT \"\"")
    conn.commit()
    return conn


def update_job(scene_id: str, **fields):
    fields["updated_at"] = now_str()
    cols = ", ".join(f"{k}=?" for k in fields)
    vals = list(fields.values()) + [str(scene_id)]
    conn = jobs_conn()
    try:
        conn.execute(f"UPDATE subtitle_jobs SET {cols} WHERE scene_id=?", vals)
        conn.commit()
    finally:
        conn.close()


def recover_stale_jobs():
    conn = jobs_conn()
    try:
        cur = conn.execute(
            "UPDATE subtitle_jobs SET status=\"queued\", phase=\"服务重启后恢复排队\", updated_at=? WHERE status IN (\"extracting\", \"translating\")",
            (now_str(),),
        )
        if cur.rowcount:
            log(f"Recovered {cur.rowcount} interrupted job(s) to queued")
        conn.commit()
    finally:
        conn.close()


def get_scene_meta(scene_id: str) -> dict:
    try:
        conn = sqlite3.connect(f"file:{STASH_DB_PATH}?mode=ro", uri=True, timeout=10.0)
        conn.row_factory = sqlite3.Row
        row = conn.execute(
            """SELECT s.id, s.title, s.code, COALESCE(st.name, "") AS studio_name
               FROM scenes s
               LEFT JOIN studios st ON st.id = s.studio_id
               WHERE s.id=?""",
            (int(scene_id),),
        ).fetchone()
        w_rows = conn.execute(
            "SELECT stash_id FROM scene_stash_ids WHERE scene_id=? AND lower(endpoint) LIKE \"%stashdb%\"",
            (int(scene_id),),
        ).fetchall()
        conn.close()
        if row:
            return {
                "id": str(row["id"]),
                "title": row["title"] or "",
                "code": row["code"] or "",
                "studio": row["studio_name"] or "",
                "stashdb_ids": [r["stash_id"] for r in w_rows],
                "is_western": bool(w_rows),
            }
    except Exception as e:
        log(f"get_scene_meta({scene_id}) warn: {e}")
    return {"id": str(scene_id), "title": "", "code": "", "studio": "", "stashdb_ids": [], "is_western": False}


def pick_next_job():
    conn = jobs_conn()
    try:
        row = conn.execute(
            "SELECT * FROM subtitle_jobs WHERE status=\"queued\" ORDER BY manual DESC, priority DESC, updated_at ASC LIMIT 1"
        ).fetchone()
        if row:
            return dict(row)

        done_today = conn.execute(
            "SELECT COUNT(*) AS cnt FROM subtitle_jobs WHERE status=\"done\" AND manual=0 AND day_completed=?",
            (today_str(),),
        ).fetchone()["cnt"]
        if done_today >= DAILY_AUTO_LIMIT:
            return None

        existing = {
            r["scene_id"]
            for r in conn.execute(
                "SELECT scene_id FROM subtitle_jobs WHERE status IN (\"done\",\"no_source\",\"queued\",\"extracting\",\"translating\") OR (status=\"failed\" AND updated_at >= ?)",
                (time.strftime("%Y-%m-%dT00:00:00"),),
            ).fetchall()
        }
    finally:
        conn.close()

    for p in SUBTITLE_DIR.glob("*.zh.vtt"):
        sid = p.name.split(".", 1)[0]
        if sid.isdigit():
            existing.add(sid)

    sconn = sqlite3.connect(f"file:{STASH_DB_PATH}?mode=ro", uri=True, timeout=15.0)
    try:
        chosen_id = None
        chosen_cat = None
        tag_join = "JOIN scenes_tags st ON st.scene_id = s.id AND st.tag_id = ?" if IN_LIBRARY_TAG_ID > 0 else ""
        params = (IN_LIBRARY_TAG_ID,) if IN_LIBRARY_TAG_ID > 0 else ()

        cur = sconn.execute(
            f"""SELECT DISTINCT s.id
                FROM scenes s
                {tag_join}
                JOIN scene_stash_ids ssi ON ssi.scene_id = s.id AND lower(ssi.endpoint) LIKE "%stashdb%"
                ORDER BY s.id DESC
                LIMIT 3000""",
            params,
        )
        for (sid_int,) in cur:
            sid = str(sid_int)
            if sid not in existing:
                chosen_id = sid
                chosen_cat = "western"
                break

        if not chosen_id:
            cur = sconn.execute(
                f"""SELECT DISTINCT s.id
                    FROM scenes s
                    {tag_join}
                    WHERE NOT EXISTS (
                        SELECT 1 FROM scene_stash_ids ssi
                        WHERE ssi.scene_id = s.id AND lower(ssi.endpoint) LIKE "%stashdb%"
                    )
                    ORDER BY s.id DESC
                    LIMIT 3000""",
                params,
            )
            for (sid_int,) in cur:
                sid = str(sid_int)
                if sid not in existing:
                    chosen_id = sid
                    chosen_cat = "japanese"
                    break
    finally:
        sconn.close()

    if not chosen_id:
        return None

    now = now_str()
    conn = jobs_conn()
    try:
        conn.execute(
            """INSERT OR REPLACE INTO subtitle_jobs
                (scene_id, category, priority, status, phase, source, cues, error, manual, day_completed, created_at, updated_at, finished_at, srt_115_path)
               VALUES (?, ?, 10, "queued", "每日自动排队中", "", 0, "", 0, "", ?, ?, "", "")""",
            (chosen_id, chosen_cat, now, now),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM subtitle_jobs WHERE scene_id=?", (chosen_id,)).fetchone()
        return dict(row)
    finally:
        conn.close()


def resolve_online_hls(scene_id: str, category: str, api_key: str):
    headers = {"ApiKey": api_key} if api_key else {}
    ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"
    if category == "western":
        r = requests.get(
            f"{STASH_GATEWAY_URL}/stash-115-api/api/scenes/{scene_id}/western-playback",
            headers=headers,
            timeout=90,
        )
        if r.status_code != 200:
            return None, "", {}
        data = r.json()
        if not data.get("ok"):
            return None, "", {}
        for src in (data.get("playback") or {}).get("sources") or []:
            if src.get("kind") == "hls" and src.get("url"):
                return src["url"], src.get("key") or "pornmz", {"User-Agent": ua}
        return None, "", {}

    r = requests.get(
        f"{STASH_GATEWAY_URL}/stash-115-api/api/scenes/{scene_id}/missav-playback",
        headers=headers,
        timeout=120,
    )
    if r.status_code != 200:
        return None, "", {}
    data = r.json()
    if not data.get("ok"):
        return None, "", {}
    url = (data.get("playback") or {}).get("manifest_url") or ""
    if not url:
        return None, "", {}
    return url, "missav", {"User-Agent": ua, "Referer": "https://missav.ws/", "Origin": "https://missav.ws"}


def pick_media_playlist(master_url: str, master_text: str) -> str:
    lines = [ln.strip() for ln in master_text.splitlines() if ln.strip()]
    audio_tracks = []
    for ln in lines:
        if ln.startswith("#EXT-X-MEDIA:") and "TYPE=AUDIO" in ln:
            m_uri = re.search(r"URI=\"([^\"]+)\"", ln)
            if m_uri:
                uri = urllib.parse.urljoin(master_url, m_uri.group(1))
                score = 0 if ("64000" in ln or "64000" in uri) else (1 if ("128000" in ln or "128000" in uri) else 2)
                audio_tracks.append((score, uri))
    if audio_tracks:
        audio_tracks.sort(key=lambda x: x[0])
        return audio_tracks[0][1]

    variants = []
    for i, ln in enumerate(lines):
        if ln.startswith("#EXT-X-STREAM-INF:"):
            m_bw = re.search(r"BANDWIDTH=(\d+)", ln)
            bw = int(m_bw.group(1)) if m_bw else 999999999
            for j in range(i + 1, len(lines)):
                if not lines[j].startswith("#"):
                    variants.append((bw, urllib.parse.urljoin(master_url, lines[j])))
                    break
    if variants:
        variants.sort(key=lambda x: x[0])
        return variants[0][1]
    return master_url


def run_ffmpeg_transcode(src_host: Path, dst_host: Path, extra_args=None):
    if FFMPEG_DOCKER_CONTAINER:
        src_ctr = f"{FFMPEG_CONTAINER_STATE_DIR}/subtitles/_tmp/{src_host.name}" if src_host else ""
        dst_ctr = f"{FFMPEG_CONTAINER_STATE_DIR}/subtitles/_tmp/{dst_host.name}"
        cmd = ["docker", "exec"]
        if AUDIO_PROXY:
            cmd += ["-e", f"http_proxy={AUDIO_PROXY}", "-e", f"https_proxy={AUDIO_PROXY}"]
        cmd += [FFMPEG_DOCKER_CONTAINER, "ffmpeg", "-hide_banner", "-loglevel", "error", "-y"]
        if extra_args:
            cmd += extra_args
        if src_ctr:
            cmd += ["-i", src_ctr]
        cmd += ["-vn", "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", "64k", dst_ctr]
    else:
        cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y"]
        if extra_args:
            cmd += extra_args
        if src_host:
            cmd += ["-i", str(src_host)]
        cmd += ["-vn", "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", "64k", str(dst_host)]
    subprocess.run(cmd, check=True, timeout=1800)


def download_hls_to_mp3(scene_id: str, master_url: str, req_headers: dict) -> Path:
    proxies = {"http": AUDIO_PROXY, "https": AUDIO_PROXY} if AUDIO_PROXY else {}
    sess = requests.Session()
    if proxies:
        sess.proxies.update(proxies)
    sess.headers.update(req_headers)

    r = sess.get(master_url, timeout=30)
    r.raise_for_status()
    media_url = pick_media_playlist(master_url, r.text)
    if media_url != master_url:
        r2 = sess.get(media_url, timeout=30)
        r2.raise_for_status()
        playlist_text = r2.text
        base_url = media_url
    else:
        playlist_text = r.text
        base_url = master_url

    mp3_host = TMP_DIR / f"{scene_id}.mp3"
    if "#EXT-X-KEY:" in playlist_text and "METHOD=NONE" not in playlist_text:
        hdr_arg = "".join(f"{k}: {v}\r\n" for k, v in req_headers.items())
        run_ffmpeg_transcode(None, mp3_host, extra_args=["-headers", hdr_arg, "-i", base_url])
        return mp3_host

    init_url = None
    seg_urls = []
    for ln in playlist_text.splitlines():
        s = ln.strip()
        if not s:
            continue
        if s.startswith("#EXT-X-MAP:"):
            m = re.search(r"URI=\"([^\"]+)\"", s)
            if m:
                init_url = urllib.parse.urljoin(base_url, m.group(1))
        elif not s.startswith("#"):
            seg_urls.append(urllib.parse.urljoin(base_url, s))

    if not seg_urls:
        raise RuntimeError("empty HLS media playlist")

    all_urls = ([init_url] if init_url else []) + seg_urls
    total = len(all_urls)
    results = [None] * total
    done_cnt = 0
    last_pct = -1

    def fetch_one(idx_url):
        idx, u = idx_url
        local_sess = requests.Session()
        if proxies:
            local_sess.proxies.update(proxies)
        local_sess.headers.update(req_headers)
        last_e = None
        for attempt in range(3):
            try:
                resp = local_sess.get(u, timeout=30)
                resp.raise_for_status()
                return idx, resp.content
            except Exception as e:
                last_e = e
                time.sleep(1.0 + attempt)
        raise RuntimeError(f"segment {idx} failed: {last_e}")

    with concurrent.futures.ThreadPoolExecutor(max_workers=MAX_WORKERS) as ex:
        futs = [ex.submit(fetch_one, (i, u)) for i, u in enumerate(all_urls)]
        for fut in concurrent.futures.as_completed(futs):
            idx, data = fut.result()
            results[idx] = data
            done_cnt += 1
            pct = int(done_cnt * 100 / total)
            if pct >= last_pct + 20 or done_cnt == total:
                last_pct = pct
                update_job(scene_id, phase=f"抽取音频中 ({pct}%)…")

    ext = ".m4s" if init_url else ".ts"
    raw_host = TMP_DIR / f"{scene_id}{ext}"
    try:
        with raw_host.open("wb") as f:
            for chunk in results:
                f.write(chunk)
        run_ffmpeg_transcode(raw_host, mp3_host)
    finally:
        raw_host.unlink(missing_ok=True)
    return mp3_host


def tag_scene_subtitle(scene_id: str, api_key: str):
    if not SUBTITLE_TAG_ID:
        return
    q = {
        "query": "mutation($input: BulkSceneUpdateInput!) { bulkSceneUpdate(input: $input) { id } }",
        "variables": {
            "input": {
                "ids": [str(scene_id)],
                "tag_ids": {"ids": [SUBTITLE_TAG_ID], "mode": "ADD"},
            }
        },
    }
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["ApiKey"] = api_key
    r = requests.post(f"{STASH_GATEWAY_URL}/graphql", headers=headers, json=q, timeout=20)
    r.raise_for_status()


def vtt_to_srt(vtt_text: str) -> str:
    blocks = re.split(r"\r?\n\r?\n+", vtt_text.strip())
    out = []
    idx = 0
    ts_re = re.compile(r"^(\d{2}:\d{2}:\d{2})\.(\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2})\.(\d{3})")
    for blk in blocks:
        lines = [ln.strip() for ln in blk.splitlines() if ln.strip()]
        if not lines or lines[0].upper().startswith("WEBVTT"):
            continue
        m = ts_re.match(lines[0])
        if m:
            ts_line = f"{m.group(1)},{m.group(2)} --> {m.group(3)},{m.group(4)}"
            text_lines = lines[1:]
        elif len(lines) >= 2 and ts_re.match(lines[1]):
            m2 = ts_re.match(lines[1])
            ts_line = f"{m2.group(1)},{m2.group(2)} --> {m2.group(3)},{m2.group(4)}"
            text_lines = lines[2:]
        else:
            continue
        if not text_lines:
            continue
        idx += 1
        out.append(f"{idx}\n{ts_line}\n" + "\n".join(text_lines))
    return "\n\n".join(out) + ("\n" if out else "")


def _strm_path_to_cloud_dir(strm_path: str) -> str:
    if not CLOUD_MOUNT_ROOT:
        return ""
    s = (strm_path or "").strip()
    if STRM_PREFIX and s.startswith(STRM_PREFIX):
        rel = s[len(STRM_PREFIX):].lstrip("/")
        full = os.path.join(CLOUD_MOUNT_ROOT, rel)
        return os.path.dirname(full) if full.lower().endswith(".strm") else full
    if s.startswith(CLOUD_MOUNT_ROOT):
        return os.path.dirname(s) if os.path.splitext(s)[1].lower() in (VIDEO_EXTS | {".strm"}) else s
    return ""


def _jp_code_key(value: str) -> str:
    try:
        if STASH_115_CODE_DIR and STASH_115_CODE_DIR not in sys.path:
            sys.path.insert(0, STASH_115_CODE_DIR)
        import library_index_build as lib_idx
        return lib_idx.code_key(value or "")
    except Exception:
        return ""


def resolve_cloud_folder(scene_id: str, meta: dict) -> str:
    if not CLOUD_MOUNT_ROOT:
        return ""
    candidates = []

    if LIBRARY_INDEX_DB and os.path.isfile(LIBRARY_INDEX_DB):
        try:
            ic = sqlite3.connect(f"file:{LIBRARY_INDEX_DB}?mode=ro", uri=True, timeout=10.0)
            for stid in meta.get("stashdb_ids") or []:
                for (p_str,) in ic.execute("SELECT path FROM western_ids WHERE stashdb_id=?", (stid,)).fetchall():
                    d = _strm_path_to_cloud_dir(p_str)
                    if d:
                        candidates.append(d)
            ck = _jp_code_key(meta.get("code") or meta.get("title") or "")
            if ck:
                for (p_str,) in ic.execute("SELECT path FROM japanese_codes WHERE code_key=?", (ck,)).fetchall():
                    d = _strm_path_to_cloud_dir(p_str)
                    if d:
                        candidates.append(d)
            ic.close()
        except Exception as e:
            log(f"resolve_cloud_folder index warn({scene_id}): {e}")

    if STASH115_QUEUE_DB and os.path.isfile(STASH115_QUEUE_DB):
        try:
            qc = sqlite3.connect(f"file:{STASH115_QUEUE_DB}?mode=ro", uri=True, timeout=10.0)
            movie_base = os.path.join(CLOUD_MOUNT_ROOT, MOVIE_SUBDIR) if MOVIE_SUBDIR else CLOUD_MOUNT_ROOT
            for (log_txt,) in qc.execute(
                "SELECT log FROM postprocess_jobs WHERE scene_id=? ORDER BY id DESC LIMIT 3",
                (str(scene_id),),
            ).fetchall():
                if not log_txt:
                    continue
                for m in re.finditer(r"已分类:\s*([^\n\\\"]+)", log_txt):
                    rel = m.group(1).strip().strip("/")
                    if rel:
                        candidates.append(os.path.join(movie_base, rel))
            qc.close()
        except Exception as e:
            log(f"resolve_cloud_folder queue warn({scene_id}): {e}")

    seen = set()
    for d in candidates:
        if not d or d in seen:
            continue
        seen.add(d)
        if os.path.isdir(d):
            return d
    return ""


def upload_srt_to_cloud(scene_id: str, vtt_text: str, meta: dict) -> str:
    folder = resolve_cloud_folder(scene_id, meta)
    if not folder:
        return ""
    srt_text = vtt_to_srt(vtt_text)
    if not srt_text.strip():
        return ""
    best_video = None
    best_size = -1
    for entry in os.listdir(folder):
        if os.path.splitext(entry)[1].lower() in VIDEO_EXTS:
            try:
                sz = os.path.getsize(os.path.join(folder, entry))
            except OSError:
                sz = 0
            if sz > best_size:
                best_size = sz
                best_video = entry
    stem = os.path.splitext(best_video)[0] if best_video else (os.path.basename(folder.rstrip("/")) or f"scene_{scene_id}")
    srt_path = os.path.join(folder, f"{stem}.srt")
    with open(srt_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(srt_text)
    log(f"Uploaded SRT for scene={scene_id} -> {srt_path}")
    return srt_path


def process_job(job: dict, api_key: str):
    sid = str(job["scene_id"])
    cat = job.get("category") or "western"
    meta = get_scene_meta(sid)
    title = meta.get("title") or meta.get("code") or sid
    lang = "en" if cat == "western" else "ja"
    log(f"Start scene={sid} cat={cat} manual={job.get('manual')} title={title[:60]}")

    mp3_path = None
    try:
        update_job(sid, status="extracting", phase="解析在线播放源…", error="")
        hls_url, source_key, req_headers = resolve_online_hls(sid, cat, api_key)
        if not hls_url:
            update_job(sid, status="no_source", phase="暂无可用在线直连源", source="", error="no_hls_source", finished_at=now_str())
            return

        update_job(sid, source=source_key, phase=f"抽取音频中 ({source_key})…")
        mp3_path = download_hls_to_mp3(sid, hls_url, req_headers)

        update_job(sid, status="translating", phase="AI 语音识别与翻译中…")
        qs = urllib.parse.urlencode({"lang": lang, "scene_id": sid, "title": title[:120]})
        with mp3_path.open("rb") as f:
            resp = requests.post(
                f"{AI_WORKER_URL}/transcribe-and-translate?{qs}",
                data=f,
                headers={"Content-Type": "application/octet-stream"},
                timeout=1800,
            )
        payload = resp.json()
        if resp.status_code != 200 or not payload.get("ok"):
            raise RuntimeError(payload.get("error") or f"worker HTTP {resp.status_code}")

        vtt_text = payload["vtt"]
        vtt_tmp = SUBTITLE_DIR / f"{sid}.zh.vtt.tmp"
        vtt_final = SUBTITLE_DIR / f"{sid}.zh.vtt"
        vtt_tmp.write_text(vtt_text, encoding="utf-8")
        os.replace(vtt_tmp, vtt_final)

        srt_path = ""
        if CLOUD_MOUNT_ROOT:
            try:
                update_job(sid, phase="同步字幕到媒体目录…")
                srt_path = upload_srt_to_cloud(sid, vtt_text, meta)
            except Exception as ue:
                log(f"Cloud SRT upload scene={sid} warn: {ue}")

        try:
            tag_scene_subtitle(sid, api_key)
        except Exception as te:
            log(f"Tag scene={sid} warn: {te}")

        cues = int(payload.get("cues") or 0)
        update_job(
            sid,
            status="done",
            phase="中文字幕已就绪（已同步网盘）" if srt_path else "中文字幕已就绪",
            cues=cues,
            error="",
            day_completed=today_str(),
            finished_at=now_str(),
            srt_115_path=srt_path,
        )
    except Exception as e:
        err_str = f"{type(e).__name__}: {e}"[:400]
        log(f"Failed scene={sid}: {err_str}")
        update_job(sid, status="failed", phase="翻译失败", error=err_str, finished_at=now_str())
    finally:
        if mp3_path is not None:
            mp3_path.unlink(missing_ok=True)


def backfill_cloud_srt():
    conn = jobs_conn()
    rows = conn.execute(
        "SELECT scene_id FROM subtitle_jobs WHERE status=\"done\" AND (srt_115_path IS NULL OR srt_115_path=\"\")"
    ).fetchall()
    conn.close()
    for r in rows:
        sid = str(r["scene_id"])
        vtt_file = SUBTITLE_DIR / f"{sid}.zh.vtt"
        if not vtt_file.is_file():
            continue
        meta = get_scene_meta(sid)
        srt_path = upload_srt_to_cloud(sid, vtt_file.read_text(encoding="utf-8"), meta)
        if srt_path:
            update_job(sid, srt_115_path=srt_path, phase="中文字幕已就绪（已同步网盘）")


def main():
    if "--backfill-cloud" in sys.argv:
        backfill_cloud_srt()
        return
    api_key = load_api_key()
    recover_stale_jobs()
    log(f"stash-subtitle-daily started (limit={DAILY_AUTO_LIMIT}/day, worker={AI_WORKER_URL})")
    while True:
        try:
            job = pick_next_job()
            if not job:
                time.sleep(POLL_IDLE_SEC)
                continue
            process_job(job, api_key)
            time.sleep(2)
        except KeyboardInterrupt:
            break
        except Exception as e:
            log(f"Loop error: {e}")
            time.sleep(10)


if __name__ == "__main__":
    main()
