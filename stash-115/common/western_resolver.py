#!/usr/bin/env python3
"""Internalized Western StashDB / Canonical / JavDB resolver without cross-dir sys.path.insert.

Gracefully degrades when optional external SQLite databases (/app/ext-db/stashbox-western-index,
/app/ext-db/javdb-western) are not mounted in a fresh environment.
"""

from __future__ import annotations

from html import unescape
import json
import os
import re
import sqlite3
import threading
import time
from typing import Any, Optional
from urllib.parse import parse_qs, quote_plus, unquote, urlsplit

import requests

import cd2_client
import stash115_config


STASHDB_ENDPOINT = "https://stashdb.org/graphql"
USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0 Safari/537.36"
)
_request_lock = threading.Lock()
_last_request = 0.0


def scene_stashdb_id(scene: dict[str, Any]) -> str:
    for value in scene.get("stash_ids") or []:
        endpoint = str((value or {}).get("endpoint") or "").rstrip("/").lower()
        stash_id = str((value or {}).get("stash_id") or "").strip()
        if endpoint == STASHDB_ENDPOINT and stash_id:
            return stash_id
    return ""


def canonical_status(canonical_path: str = "") -> dict[str, Any]:
    cfg = stash115_config.get_config()
    path = (canonical_path or cfg["paths"]["external_dbs"].get("canonical_db") or "").strip()
    if not path or not os.path.isfile(path):
        return {
            "available": False,
            "canonical_films": 0,
            "canonical_members": 0,
            "primary_records": 0,
            "version_records": 0,
            "review_groups": 0,
            "raw_records": 0,
            "source_full_complete": False,
            "source_next_page": 0,
            "built_at": "",
        }
    db = sqlite3.connect("file:" + os.path.abspath(path) + "?mode=ro", uri=True, timeout=5)
    try:
        metadata = dict(db.execute("SELECT name,value FROM build_metadata"))
        return {
            "available": True,
            "canonical_films": db.execute("SELECT count(*) FROM canonical_films").fetchone()[0],
            "canonical_members": db.execute("SELECT count(*) FROM canonical_members").fetchone()[0],
            "primary_records": db.execute("SELECT count(*) FROM canonical_members WHERE role='primary'").fetchone()[0],
            "version_records": db.execute("SELECT count(*) FROM canonical_members WHERE role='version'").fetchone()[0],
            "review_groups": db.execute("SELECT count(*) FROM dedup_review").fetchone()[0],
            "raw_records": int(metadata.get("raw_records") or 0),
            "source_full_complete": metadata.get("source_full_complete") == "True",
            "source_next_page": int(metadata.get("source_next_page") or 0),
            "built_at": metadata.get("built_at") or "",
        }
    except sqlite3.Error as exc:
        return {"available": False, "error": str(exc)[:300], "canonical_films": 0}
    finally:
        db.close()


def lookup_stashbox_record(db_path: str, scene_id: str, provider: str = "StashDB") -> Optional[dict[str, Any]]:
    if not db_path or not os.path.isfile(db_path):
        return None
    db = sqlite3.connect("file:" + os.path.abspath(db_path) + "?mode=ro", uri=True, timeout=10)
    db.row_factory = sqlite3.Row
    try:
        row = db.execute("SELECT * FROM scenes WHERE provider=? AND id=?", (provider, scene_id)).fetchone()
    finally:
        db.close()
    if not row:
        return None
    item = dict(row)
    for key in ("performers_json", "tags_json", "urls_json", "images_json", "compat_codes_json"):
        item[key[:-5]] = json.loads(item.pop(key) or "[]")
    item.update(
        vid=f"stashbox:{provider}:{scene_id}",
        url=f"stashbox://{provider.lower()}/{scene_id}",
        code=item["display_code"],
        publish=item["release_date"],
        actress=", ".join(p["name"] for p in item["performers"] if isinstance(p, dict) and p.get("name")),
        candidates=[],
    )
    return item


def _clean(value: Any) -> str:
    text = unescape(str(value or ""))
    text = re.sub(r"<[^>]*>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _compact(value: Any) -> str:
    return "".join(re.findall(r"[a-z0-9]+", unquote(str(value or "")).lower()))


def _parse_resolution(value: Any) -> int:
    text = str(value or "").lower()
    if re.search(r"(?:^|[^a-z0-9])4k(?:[^a-z0-9]|$)", text):
        return 2160
    if re.search(r"(?:^|[^a-z0-9])2k(?:[^a-z0-9]|$)", text):
        return 1440
    match = re.search(r"(?<!\d)(2160|1440|1080|720|576|480|360)\s*p(?![a-z])", text)
    return int(match.group(1)) if match else -1


def _parse_size(*values: Any) -> float:
    text = _clean(" ".join(str(v or "") for v in values))
    match = re.search(
        r"(?<![\d.])(\d+(?:[.,]\d+)?)\s*(TiB|TB|GiB|GB|MiB|MB|KiB|KB)(?![a-z])",
        text,
        re.I,
    )
    if not match:
        return -1.0
    number = float(match.group(1).replace(",", "."))
    unit = match.group(2).lower()
    if unit in ("tib", "tb"):
        return number * 1024 * 1024
    if unit in ("gib", "gb"):
        return number * 1024
    if unit in ("kib", "kb"):
        return number / 1024
    return number


def _parse_file_count(value: Any) -> int:
    match = re.search(r"(?<!\d)(\d+)\s*(?:files?|개\s*파일|个文件)(?![a-z])", str(value or ""), re.I)
    return int(match.group(1)) if match else -1


def _magnet_name(magnet: str) -> str:
    try:
        query = parse_qs(urlsplit(magnet).query)
        name = (query.get("dn") or [""])[0]
    except Exception:
        name = ""
    return re.sub(r"^\[(?:bitsearch\.to|btdig\.com)\]\s*", "", unquote(name), flags=re.I).strip()


def _build_candidate(magnet: str, name: str, meta: str, source: str) -> dict[str, Any]:
    name = _clean(name) or _magnet_name(magnet)
    meta = _clean(meta)
    files = _parse_file_count(meta)
    if files < 0 and re.search(r"\.(?:mp4|mkv|avi|mov|wmv|m4v|mpg|mpeg|ts)\b", name, re.I):
        files = 1
    return {
        "magnet": unescape(magnet).strip(),
        "name": name,
        "meta": meta,
        "res": _parse_resolution(name + " " + meta),
        "size_mb": _parse_size(meta, name),
        "files": files,
        "sub": bool(re.search(r"中字|中文字幕|字幕|chinese|chs|cht", name, re.I)),
        "source": source,
    }


def _date_identity(code: str) -> Optional[dict[str, str]]:
    match = re.search(
        r"(?P<brand>[A-Za-z][A-Za-z0-9]*)[._\-\s]+"
        r"(?P<yy>\d{4}|\d{2})[._\-\s]+(?P<mm>\d{1,2})[._\-\s]+(?P<dd>\d{1,2})(?!\d)",
        str(code or ""),
    )
    if not match:
        return None
    yy = match.group("yy")
    yyyy = yy if len(yy) == 4 else ("19" if int(yy) >= 70 else "20") + yy
    return {
        "brand": match.group("brand").lower(),
        "yyyy": yyyy,
        "yy": yyyy[2:],
        "mm": match.group("mm").zfill(2),
        "dd": match.group("dd").zfill(2),
    }


def _title_matches(name: str, title: str, code: str = "") -> bool:
    title = re.sub(r"\s*[-|]\s*JavDB.*$", "", str(title or ""), flags=re.I)
    if code:
        title = re.sub(re.escape(str(code)), "", title, flags=re.I)
    title_compact = _compact(title)
    if not title_compact:
        return True
    if title_compact in _compact(name):
        return True
    stop = {"a", "an", "and", "as", "at", "by", "for", "from", "in", "of", "on", "or", "the", "to", "with", "xxx"}
    tokens = [t for t in re.findall(r"[a-z0-9]+", title.lower()) if t not in stop]
    if not tokens:
        return True
    name_tokens = set(re.findall(r"[a-z0-9]+", unquote(str(name or "")).lower()))
    return all(t in name_tokens for t in tokens)


def candidate_matches(candidate: dict[str, Any], record: dict[str, Any]) -> bool:
    name = (candidate.get("name") or "") + " " + (candidate.get("meta") or "")
    bare_name = candidate.get("name") or ""
    code = str(record.get("code") or "").strip()
    compat_codes = [str(v).strip() for v in record.get("compat_codes") or [] if str(v).strip()]
    identity_codes = list(dict.fromkeys(compat_codes + ([code] if code else [])))
    if re.search(r"siterip|complete\s+collection|mega\s*pack|\bcollection\b", bare_name, re.I):
        return False
    has_video = bool(re.search(r"\.(?:mp4|mkv|avi|mov|wmv|m4v|mpg|mpeg|ts)\b", name, re.I))
    has_images = bool(
        re.search(r"image.?set|picture.?set|photo.?set|\.jpe?g\b|\.png\b|\bimages\b|\bpictures\b|\bphotos\b", name, re.I)
    )
    if has_images and not has_video:
        return False
    name_compact = _compact(bare_name)
    identities = [d for d in (_date_identity(v) for v in identity_codes) if d]
    if identities:
        matched = False
        for date in identities:
            accepted_dates = (
                date["yyyy"] + date["mm"] + date["dd"],
                date["yy"] + date["mm"] + date["dd"],
                date["dd"] + date["mm"] + date["yyyy"],
                date["dd"] + date["mm"] + date["yy"],
            )
            if date["brand"] in name_compact and any(v in name_compact for v in accepted_dates):
                matched = True
                break
        if not matched:
            return False
    elif code and _compact(code) not in name_compact:
        return False
    return _title_matches(bare_name, str(record.get("title") or ""), code)


def _build_queries(record: dict[str, Any]) -> list[str]:
    code = str(record.get("code") or "").strip()
    title = str(record.get("title") or "").strip()
    compat_codes = [str(v).strip() for v in record.get("compat_codes") or [] if str(v).strip()]
    queries: list[str] = []
    if compat_codes:
        queries.extend(compat_codes)
    elif code:
        queries.append(code)
        date = _date_identity(code)
        if date:
            queries.append(f"{date['brand']} {date['yy']} {date['mm']} {date['dd']}")
    release_date = str(record.get("release_date") or record.get("publish") or "").strip()
    studio = str(record.get("studio_name") or "").strip()
    if title and studio and release_date:
        queries.append(f"{studio} {title} {release_date}")
    elif title and not queries:
        queries.append(title)
    return list(dict.fromkeys(q for q in queries if q))


def _wait_for_request() -> None:
    global _last_request
    with _request_lock:
        delay = 1.5 - (time.monotonic() - _last_request)
        if delay > 0:
            time.sleep(delay)
        _last_request = time.monotonic()


def _parse_source_html(page_html: str, source: str) -> list[dict[str, Any]]:
    classes = {
        "bitsearch": ("torrent-result-card",),
        "btdig": ("one_result", "search-result", "torrent-result"),
    }.get(source, ())
    cards: list[str] = []
    for cls in classes:
        pattern = re.compile(
            r"<div\b[^>]*class=[\"'][^\"']*\b" + re.escape(cls) + r"\b[^\"']*[\"'][^>]*>",
            re.I,
        )
        parts = pattern.split(page_html or "")[1:]
        if parts:
            cards = parts
            break
    if not cards:
        cards = [page_html or ""]

    name_patterns = (
        r"<h3\b[^>]*>(.*?)</h3>",
        r"<a\b(?=[^>]*class=[\"'][^\"']*torrent_name)[^>]*>(.*?)</a>",
        r"<a\b(?=[^>]*class=[\"'][^\"']*torrent-name)[^>]*>(.*?)</a>",
        r"<h2\b[^>]*>(.*?)</h2>",
    )
    candidates = []
    seen = set()
    for card in cards:
        for raw_magnet in re.findall(r"href=[\"'](magnet:[^\"']+)", card, re.I):
            magnet = unescape(raw_magnet).strip()
            info_hash = cd2_client.extract_info_hash(magnet)
            if not info_hash or info_hash in seen:
                continue
            seen.add(info_hash)
            title = ""
            for pat in name_patterns:
                m = re.search(pat, card, re.S | re.I)
                if m and _clean(m.group(1)):
                    title = _clean(m.group(1))
                    break
            candidates.append(_build_candidate(magnet, title or _magnet_name(magnet), card, source))
    return candidates


def _fetch_html(url: str, cfg: dict[str, Any]) -> str:
    proxy = str(cfg["network"].get("proxy_url") or "").strip()
    session = requests.Session()
    session.trust_env = False
    if proxy:
        session.proxies.update({"http": proxy, "https": proxy})
    direct_error: Optional[Exception] = None
    try:
        _wait_for_request()
        resp = session.get(
            url,
            headers={"User-Agent": USER_AGENT, "Accept-Language": "en-US,en;q=0.9"},
            timeout=30,
        )
        if resp.status_code != 200:
            raise RuntimeError(f"HTTP {resp.status_code}")
        if re.search(r"cf-chl|g-recaptcha|h-captcha|just a moment", resp.text[:20000], re.I):
            raise RuntimeError("anti-bot challenge")
        return resp.text
    except Exception as exc:
        direct_error = exc
    finally:
        session.close()

    firecrawl_key = str(cfg["sources"].get("firecrawl_api_key") or "").strip()
    if not firecrawl_key:
        raise RuntimeError(f"{direct_error}")
    _wait_for_request()
    fc_resp = requests.post(
        "https://api.firecrawl.dev/v2/scrape",
        headers={"Authorization": "Bearer " + firecrawl_key, "Content-Type": "application/json"},
        json={"url": url, "formats": ["html"], "onlyMainContent": False},
        timeout=60,
    )
    if fc_resp.status_code != 200:
        raise RuntimeError(f"{direct_error}; Firecrawl HTTP {fc_resp.status_code}")
    payload = fc_resp.json()
    html = (payload.get("data") or payload).get("html") or ""
    if not html:
        raise RuntimeError(f"{direct_error}; Firecrawl empty HTML")
    return html


def _fetch_web_source(source: str, record: dict[str, Any], cfg: dict[str, Any]) -> dict[str, Any]:
    queries = _build_queries(record)
    if not queries:
        return {"source": source, "status": "skipped", "candidates": [], "message": "missing code/title"}
    base = "https://bitsearch.eu/search?q=" if source == "bitsearch" else "https://btdig.com/search?q="
    errors = []
    attempted = []
    raw_count = 0
    for q in queries:
        attempted.append(q)
        try:
            html = _fetch_html(base + quote_plus(q), cfg)
            raw = _parse_source_html(html, source)
            raw_count += len(raw)
            matched = [item for item in raw if candidate_matches(item, record)]
            if matched:
                return {
                    "source": source,
                    "status": "hit",
                    "candidates": matched,
                    "queries": attempted,
                    "raw_count": raw_count,
                }
        except Exception as exc:
            errors.append(str(exc))
    return {
        "source": source,
        "status": "error" if errors else "empty",
        "candidates": [],
        "queries": attempted,
        "raw_count": raw_count,
        "message": " | ".join(errors)[:1000],
    }


def resolve_stashbox(scene_id: str, db_path: str = "") -> dict[str, Any]:
    cfg = stash115_config.get_config()
    path = (db_path or cfg["paths"]["external_dbs"].get("stashbox_db") or "").strip()
    record = lookup_stashbox_record(path, scene_id)
    if not record:
        raise LookupError("StashDB 本地索引未挂载或尚未收录该记录: " + scene_id)
    if record.get("deleted"):
        raise LookupError("StashDB 上游记录已删除: " + scene_id)
    if not record.get("compat_codes") and not record.get("title"):
        raise ValueError("StashDB 记录缺少检索所需标题或兼容番号: " + scene_id)

    source_results = []
    for src in ("bitsearch", "btdig"):
        res = _fetch_web_source(src, record, cfg)
        source_results.append(res)
        if res.get("status") == "hit":
            candidates = cd2_client.rank_magnets(res.get("candidates") or [])
            if candidates:
                resolved = dict(record)
                resolved.update({
                    "candidates": candidates,
                    "source": src,
                    "source_results": source_results,
                    "detail_status": "ready",
                    "detail_error": "",
                })
                return resolved

    errors = [item for item in source_results if item.get("status") == "error"]
    resolved = dict(record)
    resolved.update({
        "candidates": [],
        "source": "none",
        "source_results": source_results,
        "detail_status": "source_error" if errors else "no_magnet",
        "detail_error": "; ".join(
            f"{item.get('source')}: {item.get('message') or 'request failed'}" for item in errors
        )[:1500],
    })
    return resolved


def resolve_javdb_western_readonly(javdb_url: str, db_path: str = "") -> dict[str, Any]:
    """Read-only lookup from optional javdb-western SQLite index + web fallback."""
    cfg = stash115_config.get_config()
    path = (db_path or cfg["paths"]["external_dbs"].get("javdb_western_db") or "").strip()
    match = re.search(r"(/v/[A-Za-z0-9]+)", str(javdb_url or ""), re.I)
    if not match:
        raise ValueError("invalid JavDB URL")
    vid = match.group(1).lower()
    record: dict[str, Any] = {"vid": vid, "url": "https://javdb.com" + match.group(1), "code": "", "title": ""}
    cached_magnets: list[dict[str, Any]] = []

    if path and os.path.isfile(path):
        db = sqlite3.connect("file:" + os.path.abspath(path) + "?mode=ro", uri=True, timeout=5)
        db.row_factory = sqlite3.Row
        try:
            vrow = db.execute("SELECT * FROM videos WHERE vid=?", (vid,)).fetchone()
            if vrow:
                record.update({
                    "code": vrow["code"] or "",
                    "title": vrow["title"] or "",
                    "publish": vrow["publish"] or "",
                    "actress": vrow["actress"] or "",
                })
                mrows = db.execute(
                    "SELECT * FROM magnets WHERE vid=? ORDER BY position", (vid,)
                ).fetchall()
                for m in mrows:
                    cached_magnets.append({
                        "magnet": m["magnet"],
                        "name": m["name"],
                        "meta": m["meta"],
                        "res": m["res"],
                        "size_mb": m["size_mb"],
                        "files": m["files"],
                        "sub": bool(m["sub"]),
                        "source": m["source"] if "source" in m.keys() else "javdb",
                    })
        except sqlite3.Error:
            pass
        finally:
            db.close()

    if cached_magnets:
        ranked = cd2_client.rank_magnets(cached_magnets)
        record.update({
            "candidates": ranked,
            "source": "javdb_index",
            "detail_status": "ready",
            "detail_error": "",
        })
        return record

    if record.get("code") or record.get("title"):
        for src in ("bitsearch", "btdig"):
            res = _fetch_web_source(src, record, cfg)
            if res.get("status") == "hit":
                ranked = cd2_client.rank_magnets(res.get("candidates") or [])
                if ranked:
                    record.update({
                        "candidates": ranked,
                        "source": src,
                        "detail_status": "ready",
                        "detail_error": "",
                    })
                    return record

    record.update({
        "candidates": [],
        "source": "none",
        "detail_status": "no_magnet",
        "detail_error": "本地 JavDB 索引未挂载或未收录磁链",
    })
    return record


def transfer_western_record(
    record: dict[str, Any],
    to_folder: str = "",
    apply: bool = False,
    db_path: str = "",
    no_retry: bool = False,
) -> dict[str, Any]:
    if not record.get("candidates"):
        raise ValueError("saved preview candidates are required")
    if not apply:
        return {"outcome": "dry_run", "attempts": [], "selected": None, "reason": "未提交 115"}
    cfg = stash115_config.get_config()
    to_folder = to_folder or stash115_config.derive_paths(cfg)["cd2_offline_target"]
    if not to_folder:
        raise RuntimeError("未配置 CD2 云端离线目标目录")

    token = cd2_client.get_bearer_token()
    cloud_name, cloud_account_id = cd2_client.resolve_cloud_account(to_folder, token=token)

    # Record deduplication in stashbox index if writable, otherwise proceed safely
    path = (db_path or cfg["paths"]["external_dbs"].get("stashbox_db") or "").strip()
    provider = str(record.get("provider") or "StashDB")
    rec_id = str(record.get("id") or record.get("vid") or "")
    if path and os.path.isfile(path) and rec_id:
        try:
            ro_db = sqlite3.connect("file:" + os.path.abspath(path) + "?mode=ro", uri=True, timeout=5)
            try:
                prev = ro_db.execute(
                    "SELECT outcome FROM transfers WHERE provider=? AND id=? AND to_folder=?",
                    (provider, rec_id, to_folder),
                ).fetchone()
                if prev and prev[0] == "success":
                    return {
                        "outcome": "success",
                        "attempts": [],
                        "selected": None,
                        "reason": "本地转存记录已为 success，拒绝重复提交",
                        "deduplicated": True,
                    }
            finally:
                ro_db.close()
        except sqlite3.Error:
            pass

    outcome = cd2_client.transfer_video_candidates(
        record, to_folder, token, cloud_name, cloud_account_id, no_retry=no_retry
    )
    if path and os.path.isfile(path) and os.access(path, os.W_OK) and rec_id:
        try:
            selected_hash = cd2_client.extract_info_hash((outcome.get("selected") or {}).get("magnet"))
            rw_db = sqlite3.connect(path, timeout=15)
            with rw_db:
                rw_db.execute(
                    """INSERT INTO transfers(provider,id,to_folder,outcome,selected_hash,detail_json,updated_at)
                    VALUES(?,?,?,?,?,?,?)
                    ON CONFLICT(provider,id,to_folder) DO UPDATE SET outcome=excluded.outcome,
                      selected_hash=excluded.selected_hash,detail_json=excluded.detail_json,
                      updated_at=excluded.updated_at""",
                    (provider, rec_id, to_folder, outcome["outcome"], selected_hash,
                     json.dumps(outcome, ensure_ascii=False), time.time()),
                )
            rw_db.close()
        except sqlite3.Error:
            pass
    return outcome
