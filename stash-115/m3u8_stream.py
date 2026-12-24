#!/usr/bin/env python3
"""Resolve 123av HLS endpoints and download them as local MP4 backup files."""

from __future__ import annotations

import ipaddress
import os
import shutil
import re
import subprocess
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Optional
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import requests


USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/152 Safari/537.36"


def _https_url(value: Any) -> str:
    text = str(value or "").strip()
    parsed = urlsplit(text)
    if parsed.scheme.lower() != "https" or not parsed.hostname:
        raise ValueError("m3u8 URL must use HTTPS")
    if parsed.username or parsed.password:
        raise ValueError("m3u8 URL must not contain credentials")
    host = parsed.hostname.casefold().rstrip(".")
    if host in {"localhost", "localhost.localdomain"} or host.endswith((".local", ".internal")):
        raise ValueError("m3u8 URL must not target a local host")
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        address = None
    if address and (address.is_private or address.is_loopback or address.is_link_local or address.is_reserved):
        raise ValueError("m3u8 URL must not target a private address")
    return text


def embed_identity(embed_url: Any) -> tuple[str, str, list[tuple[str, str]]]:
    parsed = urlsplit(_https_url(embed_url))
    match = re.fullmatch(r"/e/([A-Za-z0-9_-]+)", parsed.path)
    if not match:
        raise ValueError("invalid 123av embed URL")
    return f"{parsed.scheme}://{parsed.netloc}", match.group(1), parse_qsl(parsed.query, keep_blank_values=True)


def stream_endpoint(embed_url: Any) -> str:
    origin, source_id, query = embed_identity(embed_url)
    params = [(key, value) for key, value in query if key != "id"]
    params.append(("id", source_id))
    return origin + "/stream?" + urlencode(params)


def _media_url(value: Any) -> str:
    text = _https_url(value)
    if urlsplit(text).path.casefold().endswith(".m3u8") is False:
        raise ValueError("resolved media is not an HLS playlist")
    return text


def resolve_stream(embed_url: str, proxy: Optional[str] = None, timeout: int = 35,
                   session: Optional[requests.Session] = None) -> dict[str, str]:
    """Return the media playlist advertised by a 123av embed player."""
    owns_session = session is None
    if owns_session:
        session = requests.Session()
        session.trust_env = False
        if proxy:
            session.proxies = {"http": proxy, "https": proxy}
    try:
        response = session.get(
            stream_endpoint(embed_url),
            headers={"User-Agent": USER_AGENT, "Referer": str(embed_url)},
            timeout=max(5, min(int(timeout), 120)),
        )
        response.raise_for_status()
        payload = response.json()
        media = payload.get("media") if isinstance(payload, dict) else None
        if payload.get("status") != "ok" or not isinstance(media, dict):
            raise RuntimeError("123av stream endpoint returned no media")
        stream = _media_url(media.get("stream"))
        preview = str(media.get("vtt") or "").strip()
        if preview:
            preview = _https_url(preview)
        return {"embed_url": str(embed_url), "stream_url": stream, "preview_url": preview}
    finally:
        if owns_session:
            session.close()


def output_path(root: str, code: str, title: str, scene_id: str,
                episode: int = 1, episode_count: int = 1) -> Path:
    """Build a bounded filename that stays directly below the configured root."""
    root_path = Path(root).resolve()
    lead = str(code or "").strip() or f"scene-{scene_id}"
    subject = str(title or "").strip()
    name = lead + ((" - " + subject) if subject and subject.casefold() != lead.casefold() else "")
    name = re.sub(r"[\x00-\x1f<>:\"/\\|?*]+", " ", name)
    name = re.sub(r"\s+", " ", name).strip(" .")
    name = name[:150].rstrip(" .") or f"scene-{scene_id}"
    if episode_count > 1:
        name += f" - {max(1, int(episode)):02d}"
    name += f" [scene-{scene_id}].mp4"
    target = (root_path / name).resolve()
    if target.parent != root_path:
        raise ValueError("unsafe m3u8 output path")
    return target


def download_stream(stream_url: str, destination: Path, embed_url: str,
                    proxy: Optional[str] = None, timeout: int = 21600,
                    progress_callback: Optional[Any] = None,
                    progress_interval: float = 1.0) -> dict[str, Any]:
    """Download an HLS playlist to MP4 without transcoding and atomically publish it."""
    stream_url = _media_url(stream_url)
    destination = Path(destination).resolve()
    destination.parent.mkdir(parents=True, exist_ok=True, mode=0o755)
    if destination.exists() and destination.stat().st_size > 0:
        return {
            "path": str(destination), "bytes": destination.stat().st_size,
            "reused": True, "elapsed_seconds": 0.0,
        }
    part = destination.with_name(f".{destination.name}.{uuid.uuid4().hex}.part.mp4")
    origin, _, _ = embed_identity(embed_url)
    referer = str(embed_url).replace("\r", "").replace("\n", "")
    headers = f"Referer: {referer}\r\nOrigin: {origin}\r\n"
    command = [
        os.environ.get("M3U8_FFMPEG") or shutil.which("ffmpeg") or "ffmpeg",
        "-nostdin", "-hide_banner", "-loglevel", "warning", "-nostats",
        "-user_agent", USER_AGENT,
        "-headers", headers,
        "-protocol_whitelist", "file,http,https,httpproxy,tcp,tls,crypto",
        "-allowed_segment_extensions", "ALL",
        "-extension_picky", "0",
        "-i", stream_url,
        "-map", "0:v:0?", "-map", "0:a:0?",
        "-c", "copy", "-movflags", "+faststart",
        "-f", "mp4", "-y", str(part),
    ]
    env = os.environ.copy()
    if proxy:
        for key in ("http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY"):
            env[key] = proxy
    started_at = time.monotonic()
    stop_progress = threading.Event()

    def report_progress() -> None:
        if not callable(progress_callback):
            return
        try:
            progress_callback({
                "downloaded_bytes": part.stat().st_size if part.exists() else 0,
                "elapsed_seconds": round(time.monotonic() - started_at, 1),
            })
        except Exception:
            # A display/DB progress failure must never abort a valid download.
            pass

    def progress_loop() -> None:
        report_progress()
        while not stop_progress.wait(max(0.25, float(progress_interval))):
            report_progress()

    progress_thread = threading.Thread(
        target=progress_loop, daemon=True, name="m3u8-download-progress",
    )
    progress_thread.start()
    try:
        completed = subprocess.run(
            command, capture_output=True, text=True, env=env,
            timeout=max(60, int(timeout)),
        )
        log = (completed.stdout + "\n" + completed.stderr).strip()[-12000:]
        if completed.returncode != 0 or not part.exists() or part.stat().st_size <= 0:
            raise RuntimeError(f"ffmpeg HLS download failed rc={completed.returncode}: {log[-1500:]}")
        os.replace(part, destination)
        return {
            "path": str(destination), "bytes": destination.stat().st_size,
            "reused": False, "elapsed_seconds": round(time.monotonic() - started_at, 1),
        }
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(f"ffmpeg HLS download timed out after {timeout}s") from exc
    finally:
        stop_progress.set()
        progress_thread.join(timeout=2)
        if part.exists():
            try:
                part.unlink()
            except OSError:
                pass
