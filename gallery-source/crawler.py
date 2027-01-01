#!/usr/bin/env python3
"""
stash-gallery-crawler — Resumable continuous background full-catalog indexer for Stash /galleries.
Round-robins across Everia Club (Asia/JP/CN/KR/Cosplay) & PornPics (Western studios/models).
Zero disk cover bloat (stores direct CDN cover URLs; /gallery/*/cover serves HTTP 302 client-direct).
Supports optional HTTP/HTTPS proxy via GALLERY_PRIMARY_PROXY / OUTBOUND_PROXY, or direct connection when unset.
"""

import json
import os
import re
import signal
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import catalog_db
import server as svc

STOP_FLAG = False


def handle_sig(signum, frame):
    global STOP_FLAG
    STOP_FLAG = True
    print(f"[crawler] Received signal {signum}, stopping gracefully...", flush=True)


signal.signal(signal.SIGTERM, handle_sig)
signal.signal(signal.SIGINT, handle_sig)

# Round-robin streams: Everia full categories (per_page=50) + PornPics popular/brands (limit=20, up to 250 pages each)
STREAMS = [
    {"key": "everia:2", "source": "everia", "category": "2", "label": "Everia·日本写真", "max_pages": 400},
    {"key": "everia:42", "source": "everia", "category": "42", "label": "Everia·国产套图", "max_pages": 250},
    {"key": "everia:11", "source": "everia", "category": "11", "label": "Everia·韩国写真", "max_pages": 200},
    {"key": "everia:7", "source": "everia", "category": "7", "label": "Everia·Cosplay", "max_pages": 150},
    {"key": "everia:1984", "source": "everia", "category": "1984", "label": "Everia·泰国", "max_pages": 40},
    {"key": "pornpics:popular", "source": "pornpics", "category": "popular", "label": "PornPics·热门精选", "max_pages": 250},
    {"key": "pornpics:recent", "source": "pornpics", "category": "recent", "label": "PornPics·最新发布", "max_pages": 250},
    {"key": "pornpics:vixen", "source": "pornpics", "category": "vixen", "label": "PornPics·Vixen", "max_pages": 200},
    {"key": "pornpics:metart", "source": "pornpics", "category": "metart", "label": "PornPics·MetArt", "max_pages": 200},
    {"key": "pornpics:blacked", "source": "pornpics", "category": "blacked", "label": "PornPics·Blacked", "max_pages": 200},
    {"key": "pornpics:tushy", "source": "pornpics", "category": "tushy", "label": "PornPics·Tushy", "max_pages": 200},
    {"key": "pornpics:brazzers", "source": "pornpics", "category": "brazzers", "label": "PornPics·Brazzers", "max_pages": 200},
    {"key": "pornpics:playboy", "source": "pornpics", "category": "playboy", "label": "PornPics·Playboy", "max_pages": 150},
    {"key": "pornpics:nubiles", "source": "pornpics", "category": "nubiles", "label": "PornPics·Nubiles", "max_pages": 150},
    {"key": "pornpics:japanese", "source": "pornpics", "category": "japanese", "label": "PornPics·日系大尺度", "max_pages": 200},
]

FRESH_INTERVAL_SECONDS = 6 * 3600
PAUSE_FILE = catalog_db.STATE_DIR / "crawler.paused"


def wait_if_paused():
    while not STOP_FLAG and PAUSE_FILE.is_file():
        time.sleep(2)


def fetch_everia_page(category, page, per_page=50):
    params = {"per_page": per_page, "page": page, "categories": category}
    url = "https://everia.club/wp-json/wp/v2/posts?" + urllib.parse.urlencode(params)
    headers = {"User-Agent": svc.UA, "Referer": "https://everia.club/"}
    if not svc.is_safe_public_url(url):
        raise ValueError("Unsafe URL blocked")
    proxies = [p for p in (svc.PRIMARY_PROXY, svc.FALLBACK_PROXY) if p] or [None]
    last_err = None
    for proxy in proxies:
        try:
            ph = urllib.request.ProxyHandler({"http": proxy, "https": proxy}) if proxy else urllib.request.ProxyHandler({})
            opener = urllib.request.build_opener(ph, svc.SafeRedirectHandler())
            req = urllib.request.Request(url, headers=headers)
            with opener.open(req, timeout=20) as resp:
                total_pages = int(resp.headers.get("X-WP-TotalPages") or "0")
                posts = json.loads(resp.read(svc.MAX_REMOTE_BYTES + 1).decode("utf-8", "ignore"))
                items = []
                for p in posts if isinstance(posts, list) else []:
                    pid = str(p.get("id", ""))
                    title = svc.strip_tags((p.get("title") or {}).get("rendered", ""))
                    link = p.get("link") or ("https://everia.club/?p=" + pid)
                    date = (p.get("date") or "")[:10]
                    imgs = svc.extract_everia_images((p.get("content") or {}).get("rendered", ""))
                    if not imgs:
                        continue
                    cat_ids = [str(c) for c in (p.get("categories") or [])]
                    cat_labels = [svc.EVERIA_CAT_MAP[c] for c in cat_ids if c in svc.EVERIA_CAT_MAP]
                    items.append({
                        "source": "everia",
                        "id": pid,
                        "key": "everia:" + pid,
                        "title": title,
                        "date": date,
                        "url": link,
                        "raw_cover": imgs[0],
                        "referer": "https://everia.club/",
                        "count": len(imgs),
                        "badge": cat_labels[0] if cat_labels else "亚洲写真",
                        "tags": ["在线写真", "Everia"] + cat_labels,
                    })
                return items, total_pages
        except urllib.error.HTTPError as e:
            if e.code == 400:
                return [], page - 1
            last_err = e
        except Exception as e:
            last_err = e
    raise last_err if last_err else RuntimeError("everia fetch failed")


def fetch_pornpics_page(category, page, limit=20):
    offset = max(0, (page - 1) * limit)
    badge_label = next((c["label"] for c in svc.PORNPICS_CATS if c["id"] == category), category)
    use_search = category not in ("popular", "recent")
    items = []
    if use_search:
        url = "https://www.pornpics.com/search/srch.php?" + urllib.parse.urlencode({
            "q": category,
            "lang": "en",
            "limit": limit,
            "offset": offset,
        })
        _, _, body = svc.fetch_remote(
            url,
            referer="https://www.pornpics.com/",
            extra_headers={"X-Requested-With": "XMLHttpRequest", "Accept": "application/json"},
            timeout=20,
        )
        rows = json.loads(body.decode("utf-8", "ignore"))
        for row in rows if isinstance(rows, list) else []:
            g_url = row.get("g_url") or ""
            t_url = row.get("t_url") or ""
            if not g_url or not t_url:
                continue
            gid = svc.pornpics_slug_id(g_url)
            title = (row.get("desc") or "").strip()
            if not title:
                slug = g_url.rstrip("/").rsplit("/", 1)[-1]
                title = re.sub(r"-\d+$", "", slug).replace("-", " ").strip().title()
            items.append({
                "source": "pornpics",
                "id": gid,
                "key": "pornpics:" + gid,
                "title": title,
                "date": "",
                "url": g_url,
                "raw_cover": t_url,
                "referer": "https://www.pornpics.com/",
                "count": 0,
                "badge": badge_label,
                "tags": ["在线写真", "PornPics", badge_label],
            })
    else:
        url = "https://www.pornpics.com/%s/?limit=%d&offset=%d" % (category, limit, offset)
        _, ct, body = svc.fetch_remote(
            url,
            referer="https://www.pornpics.com/",
            extra_headers={"X-Requested-With": "XMLHttpRequest"},
            timeout=20,
        )
        txt = body.decode("utf-8", "ignore")
        if "json" in ct.lower() or txt.lstrip().startswith("["):
            rows = json.loads(txt)
            for row in rows if isinstance(rows, list) else []:
                g_url = row.get("g_url") or ""
                t_url = row.get("t_url") or ""
                if not g_url or not t_url:
                    continue
                gid = svc.pornpics_slug_id(g_url)
                title = (row.get("desc") or "").strip()
                if not title:
                    slug = g_url.rstrip("/").rsplit("/", 1)[-1]
                    title = re.sub(r"-\d+$", "", slug).replace("-", " ").strip().title()
                items.append({
                    "source": "pornpics",
                    "id": gid,
                    "key": "pornpics:" + gid,
                    "title": title,
                    "date": "",
                    "url": g_url,
                    "raw_cover": t_url,
                    "referer": "https://www.pornpics.com/",
                    "count": 0,
                    "badge": badge_label,
                    "tags": ["在线写真", "PornPics", badge_label],
                })
        else:
            items = svc.pornpics_parse_html_items(txt, badge_label)[:limit]
    return items, 0


def index_page_items(items):
    if not items:
        return 0
    existing = catalog_db.get_many_by_keys([it["key"] for it in items])
    added = 0
    for it in items:
        if STOP_FLAG:
            break
        old = existing.get(it["key"])
        if old and old.get("stash_gallery_id"):
            # Backfill raw_cover onto legacy entries that didn't store raw_cover yet
            if not old.get("raw_cover") and it.get("raw_cover"):
                old["raw_cover"] = it["raw_cover"]
                old["referer"] = it.get("referer") or ""
                catalog_db.upsert_gallery(old)
            continue
        try:
            if svc.index_virtual_item(it, download_cover=False):
                added += 1
                time.sleep(0.25)
        except Exception as e:
            print(f"[crawler] index error {it['key']}: {e}", flush=True)
            time.sleep(0.5)
    return added


def crawl_stream_one_page(st, force_page=None):
    cur = catalog_db.get_cursor(st["key"])
    if force_page is not None:
        page = force_page
    else:
        if cur and cur["status"] == "done":
            return False, 0
        page = cur["next_page"] if cur else 1
        if page > st["max_pages"]:
            catalog_db.upsert_cursor(st["key"], st["source"], st["category"], st["label"], page, cur["total_pages"] if cur else st["max_pages"], 0, "done", "")
            return False, 0

    try:
        if st["source"] == "everia":
            items, total_pages = fetch_everia_page(st["category"], page, per_page=50)
        else:
            items, total_pages = fetch_pornpics_page(st["category"], page, limit=20)
    except Exception as e:
        err = str(e)[:200]
        print(f"[crawler] fetch failed {st['key']} p={page}: {err}", flush=True)
        if force_page is None:
            catalog_db.upsert_cursor(st["key"], st["source"], st["category"], st["label"], page, cur["total_pages"] if cur else 0, 0, "error", err)
        time.sleep(4)
        return True, 0

    added = index_page_items(items)
    if force_page is not None:
        if added > 0:
            catalog_db.bump_cursor_fresh(st["key"], added)
            print(f"[crawler] fresh {st['label']} p=1 -> +{added}", flush=True)
        return True, added

    exhausted = (not items) or (total_pages > 0 and page >= total_pages) or (page >= st["max_pages"])
    next_p = page if exhausted else page + 1
    status = "done" if exhausted else "running"
    catalog_db.upsert_cursor(st["key"], st["source"], st["category"], st["label"], next_p, total_pages or st["max_pages"], added, status, "")
    print(f"[crawler] {st['label']} p={page}/{total_pages or st['max_pages']} items={len(items)} +{added} status={status}", flush=True)
    return not exhausted, added


def main():
    catalog_db.init_db()
    print("[crawler] Starting continuous resumable gallery catalog crawler...", flush=True)
    last_fresh_ts = time.time()

    while not STOP_FLAG:
        any_work = False
        for st in STREAMS:
            if STOP_FLAG:
                break
            wait_if_paused()
            if STOP_FLAG:
                break
            more, _ = crawl_stream_one_page(st)
            if more:
                any_work = True
                time.sleep(1.2)

            # Periodic fresh page-1 sweep every 6 hours even during long backfill
            if time.time() - last_fresh_ts >= FRESH_INTERVAL_SECONDS:
                print("[crawler] Running 6h incremental fresh sweep (page 1 of all streams)...", flush=True)
                for fst in STREAMS:
                    if STOP_FLAG:
                        break
                    wait_if_paused()
                    if STOP_FLAG:
                        break
                    crawl_stream_one_page(fst, force_page=1)
                    time.sleep(1.0)
                last_fresh_ts = time.time()

        if not any_work and not STOP_FLAG:
            # All streams finished backfill -> sleep until next 6h incremental sweep
            wait_s = max(60, int(FRESH_INTERVAL_SECONDS - (time.time() - last_fresh_ts)))
            print(f"[crawler] Full backfill complete! Sleeping {wait_s}s until next fresh sweep...", flush=True)
            for _ in range(wait_s):
                if STOP_FLAG:
                    break
                wait_if_paused()
                time.sleep(1)
            if not STOP_FLAG:
                for fst in STREAMS:
                    if STOP_FLAG:
                        break
                    wait_if_paused()
                    if STOP_FLAG:
                        break
                    crawl_stream_one_page(fst, force_page=1)
                    time.sleep(1.0)
                last_fresh_ts = time.time()


if __name__ == "__main__":
    main()
