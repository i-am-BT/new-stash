#!/usr/bin/env python3
"""
stash-gallery-source — Native Stash virtual gallery catalog + online viewer + on-demand CBZ downloader.
Sources: Everia Club (Asia/Japan/China/Korea/Cosplay) + PornPics (Western studios & models).
Pure Python 3.9+ stdlib, zero external dependencies.
"""

import base64
import collections
import concurrent.futures
import fcntl
import hashlib
import hmac
import html
import ipaddress
import json
import os
import re
import secrets
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import catalog_db

SCRIPT_DIR = Path(__file__).resolve().parent
BIND_HOST = os.environ.get("GALLERY_BIND_HOST", "127.0.0.1")
BIND_PORT = int(os.environ.get("GALLERY_BIND_PORT", "13318"))
STASH_URL = os.environ.get("STASH_URL", "http://127.0.0.1:9999").rstrip("/")
STASH_ENV_FILE = os.environ.get("STASH_ENV_FILE", "").strip()
GALLERY_HOST_ROOT = Path(os.environ.get("GALLERY_HOST_ROOT", "./data/galleries"))
GALLERY_STASH_ROOT = os.environ.get("GALLERY_STASH_ROOT", "/data/galleries").rstrip("/")
GALLERY_STORAGE_LABEL = os.environ.get("GALLERY_STORAGE_LABEL", "本地图库目录").strip() or "本地图库目录"
STATE_DIR = Path(os.environ.get("GALLERY_STATE_DIR", "./data/stash-gallery"))
COVERS_DIR = STATE_DIR / "covers"
CATALOG_FILE = STATE_DIR / "catalog.json"
IMPORTED_FILE = STATE_DIR / "imported.json"
SECRET_FILE = STATE_DIR / "hmac.secret"
INDEX_LOCK_FILE = STATE_DIR / "index.lock"

PRIMARY_PROXY = (os.environ.get("GALLERY_PRIMARY_PROXY") or os.environ.get("OUTBOUND_PROXY") or "").strip()
FALLBACK_PROXY = (os.environ.get("GALLERY_FALLBACK_PROXY") or "").strip()
ALLOW_ANON_STASH = os.environ.get("GALLERY_ALLOW_ANON_STASH", "false").strip().lower() in ("1", "true", "yes")
SCENE_SYNC_ENABLED = os.environ.get("GALLERY_SCENE_SYNC_ENABLED", "false").strip().lower() in ("1", "true", "yes")
STASH_WORKERS_CONTAINER = os.environ.get("STASH_WORKERS_CONTAINER", "stash-workers").strip() or "stash-workers"
MAX_REMOTE_BYTES = 25 * 1024 * 1024
MAX_REDIRECTS = 3
ITEM_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

EVERIA_CATS = [
    {"id": "all", "label": "全部最新"},
    {"id": "2", "label": "日本写真"},
    {"id": "42", "label": "国产套图"},
    {"id": "11", "label": "韩国写真"},
    {"id": "7", "label": "Cosplay"},
    {"id": "1984", "label": "泰国"},
]
EVERIA_CAT_MAP = {c["id"]: c["label"] for c in EVERIA_CATS}

PORNPICS_CATS = [
    {"id": "popular", "label": "热门精选"},
    {"id": "recent", "label": "最新发布"},
    {"id": "vixen", "label": "Vixen"},
    {"id": "metart", "label": "MetArt"},
    {"id": "blacked", "label": "Blacked"},
    {"id": "tushy", "label": "Tushy"},
    {"id": "brazzers", "label": "Brazzers"},
    {"id": "playboy", "label": "Playboy"},
    {"id": "nubiles", "label": "Nubiles"},
    {"id": "japanese", "label": "日系大尺度"},
]

STATE_DIR.mkdir(parents=True, exist_ok=True)
COVERS_DIR.mkdir(parents=True, exist_ok=True)
(GALLERY_HOST_ROOT / "everia").mkdir(parents=True, exist_ok=True)
(GALLERY_HOST_ROOT / "pornpics").mkdir(parents=True, exist_ok=True)


def load_stash_api_key():
    key = os.environ.get("STASH_API_KEY", "").strip()
    if key:
        return key
    if os.path.isfile(STASH_ENV_FILE):
        with open(STASH_ENV_FILE, encoding="utf-8", errors="ignore") as f:
            for line in f:
                s = line.strip()
                if s and not s.startswith("#") and s.startswith("STASH_API_KEY="):
                    return s.split("=", 1)[1].strip().strip("\"'")
    return ""


STASH_API_KEY = load_stash_api_key()


def load_or_create_secret():
    if SECRET_FILE.is_file():
        val = SECRET_FILE.read_bytes().strip()
        if len(val) >= 16:
            return val
    val = secrets.token_hex(32).encode("ascii")
    fd = os.open(str(SECRET_FILE), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, val)
    finally:
        os.close(fd)
    return val


HMAC_SECRET = load_or_create_secret()

_cache_lock = threading.Lock()
_list_cache = collections.OrderedDict()
_detail_cache = collections.OrderedDict()
_LIST_CACHE_MAX = 200
_DETAIL_CACHE_MAX = 300
_JOBS_MAX = 100
_img_cache = collections.OrderedDict()
_IMG_CACHE_MAX_ITEMS = 120
_IMG_CACHE_MAX_BYTES = 48 * 1024 * 1024
_img_cache_bytes = 0
_auth_cache = {}
_performers_cache = {"ts": 0.0, "items": []}
_boards_cache = {"ts": 0.0, "boards": []}
_tag_cache = {}
_studio_cache = {}

_state_lock = threading.Lock()
_jobs = collections.OrderedDict()
_sync_state = {"running": False, "stage": "", "added": 0, "skipped": 0, "total": 0, "last_sync": ""}
_scene_sync_state = {
    "running": False,
    "stage": "",
    "added": 0,
    "jp_created": 0,
    "western_added": 0,
    "last_sync": "",
    "error": "",
}

catalog_db.init_db()


def validate_item_id(item_id):
    s = str(item_id or "").strip()
    if not ITEM_ID_RE.fullmatch(s):
        raise ValueError("Invalid gallery item id")
    return s


def b64u_enc(s):
    return base64.urlsafe_b64encode(s.encode("utf-8")).decode("ascii").rstrip("=")


def b64u_dec(s):
    pad = "=" * (-len(s) % 4)
    return base64.urlsafe_b64decode((s + pad).encode("ascii")).decode("utf-8")


def sign_img_url(url, referer=""):
    msg = (url + "\n" + referer).encode("utf-8")
    sig = hmac.new(HMAC_SECRET, msg, hashlib.sha256).hexdigest()[:32]
    qs = urllib.parse.urlencode({"u": b64u_enc(url), "r": b64u_enc(referer), "s": sig})
    return "/stash-gallery-api/api/img?" + qs


def verify_img_sig(url, referer, sig):
    if not sig:
        return False
    msg = (url + "\n" + referer).encode("utf-8")
    expected32 = hmac.new(HMAC_SECRET, msg, hashlib.sha256).hexdigest()[:32]
    return hmac.compare_digest(expected32, sig)


def _is_public_ip_obj(ip):
    if getattr(ip, "ipv4_mapped", None) is not None:
        ip = ip.ipv4_mapped
    return (
        ip.is_global
        and not ip.is_private
        and not ip.is_loopback
        and not ip.is_link_local
        and not ip.is_reserved
        and not ip.is_multicast
        and not ip.is_unspecified
    )


TRUSTED_PUBLIC_SUFFIXES = (
    "everia.club",
    "pornpics.com",
    "wp.com",
    "wordpress.com",
    "blogger.com",
    "blogspot.com",
    "googleusercontent.com",
    "ggpht.com",
    "imgur.com",
)


def _is_trusted_public_host(host):
    for suf in TRUSTED_PUBLIC_SUFFIXES:
        if host == suf or host.endswith("." + suf):
            return True
    return False


def is_safe_public_url(url):
    try:
        p = urllib.parse.urlparse(url or "")
    except Exception:
        return False
    if p.scheme not in ("http", "https") or not p.hostname:
        return False
    host = p.hostname.lower().rstrip(".")
    if (
        host in ("localhost", "host.docker.internal", "metadata.google.internal")
        or host.endswith(".local")
        or host.endswith(".internal")
        or host.endswith(".localhost")
    ):
        return False
    if _is_trusted_public_host(host):
        return True
    try:
        ip = ipaddress.ip_address(host)
        return _is_public_ip_obj(ip)
    except ValueError:
        pass
    try:
        infos = socket.getaddrinfo(host, p.port or (443 if p.scheme == "https" else 80), type=socket.SOCK_STREAM)
    except OSError:
        return False
    if not infos:
        return False
    for info in infos:
        addr = info[4][0]
        try:
            ip = ipaddress.ip_address(addr.split("%", 1)[0])
        except ValueError:
            return False
        if not _is_public_ip_obj(ip):
            return False
    return True


class SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        hops = getattr(req, "_safe_hops", 0) + 1
        if hops > MAX_REDIRECTS:
            raise urllib.error.HTTPError(req.full_url, code, "Too many redirects", headers, fp)
        resolved = urllib.parse.urljoin(req.full_url, newurl)
        if not is_safe_public_url(resolved):
            raise urllib.error.HTTPError(req.full_url, 403, "Blocked unsafe redirect target", headers, fp)
        nreq = super().redirect_request(req, fp, code, msg, headers, resolved)
        if nreq is not None:
            nreq._safe_hops = hops
        return nreq


def fetch_remote(url, referer="", extra_headers=None, timeout=15):
    if not is_safe_public_url(url):
        raise ValueError("Unsafe URL blocked")
    headers = {"User-Agent": UA}
    if referer:
        headers["Referer"] = referer
    if extra_headers:
        headers.update(extra_headers)
    proxies = [p for p in (PRIMARY_PROXY, FALLBACK_PROXY) if p] or [None]
    last_err = None
    for proxy in proxies:
        try:
            ph = urllib.request.ProxyHandler({"http": proxy, "https": proxy}) if proxy else urllib.request.ProxyHandler({})
            opener = urllib.request.build_opener(ph, SafeRedirectHandler())
            req = urllib.request.Request(url, headers=headers)
            with opener.open(req, timeout=timeout) as resp:
                data = resp.read(MAX_REMOTE_BYTES + 1)
                if len(data) > MAX_REMOTE_BYTES:
                    raise ValueError("Remote response exceeds maximum size limit")
                return resp.status, resp.headers.get("Content-Type", ""), data
        except Exception as e:
            last_err = e
    raise last_err if last_err else RuntimeError("fetch failed")


def stash_gql(query, variables=None, timeout=20):
    payload = {"query": query}
    if variables is not None:
        payload["variables"] = variables
    hdr = {"Content-Type": "application/json"}
    if STASH_API_KEY:
        hdr["ApiKey"] = STASH_API_KEY
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    req = urllib.request.Request(
        STASH_URL + "/graphql",
        data=json.dumps(payload).encode("utf-8"),
        headers=hdr,
        method="POST",
    )
    with opener.open(req, timeout=timeout) as r:
        data = json.loads(r.read().decode("utf-8"))
    if data.get("errors"):
        raise RuntimeError(str(data["errors"]))
    return data.get("data") or {}


def has_valid_api_key(handler):
    api_key = (handler.headers.get("ApiKey") or handler.headers.get("X-Internal-ApiKey") or "").strip()
    return bool(STASH_API_KEY and api_key and hmac.compare_digest(api_key, STASH_API_KEY))


def verify_request_auth(handler):
    if has_valid_api_key(handler):
        return True
    cookie = (handler.headers.get("Cookie") or "").strip()
    if not cookie and not ALLOW_ANON_STASH:
        return False
    cookie_key = "anon" if not cookie else hashlib.sha256(cookie.encode("utf-8")).hexdigest()
    now = time.time()
    with _cache_lock:
        cached = _auth_cache.get(cookie_key)
        if cached and now - cached[0] < 60:
            return cached[1]
    ok = False
    try:
        hdr = {"Content-Type": "application/json"}
        if cookie:
            hdr["Cookie"] = cookie
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        req = urllib.request.Request(
            STASH_URL + "/graphql",
            data=json.dumps({"query": "{ version { version } }"}).encode("utf-8"),
            headers=hdr,
            method="POST",
        )
        with opener.open(req, timeout=5) as r:
            body = json.loads(r.read().decode("utf-8"))
            ok = bool((body.get("data") or {}).get("version"))
    except Exception:
        ok = False
    if ok:
        with _cache_lock:
            _auth_cache[cookie_key] = (now, True)
            if len(_auth_cache) > 256:
                _auth_cache.clear()
    return ok


def verify_same_origin_post(handler):
    if has_valid_api_key(handler):
        return True
    ct = (handler.headers.get("Content-Type") or "").split(";", 1)[0].strip().lower()
    if ct != "application/json":
        return False
    origin = (handler.headers.get("Origin") or "").strip()
    if not origin:
        return False
    try:
        op = urllib.parse.urlparse(origin)
        orig_host = (op.netloc or "").lower()
    except Exception:
        return False
    req_host = (handler.headers.get("X-Forwarded-Host") or handler.headers.get("Host") or "").split(",", 1)[0].strip().lower()
    if not orig_host or not req_host or orig_host != req_host:
        return False
    return True


def _cache_put_bounded(od, key, val, max_items):
    od[key] = val
    od.move_to_end(key)
    while len(od) > max_items:
        od.popitem(last=False)


def strip_tags(s):
    return html.unescape(re.sub(r"<[^>]+>", "", s or "")).strip()


def extract_everia_images(rendered_html):
    urls = []
    seen = set()
    for m in re.finditer(r"<img\b[^>]*>", rendered_html or "", re.I):
        tag = m.group(0)
        cand = None
        for attr in ("data-src", "data-lazy-src", "data-original", "src"):
            am = re.search(attr + r"""\s*=\s*["']([^"']+)["']""", tag, re.I)
            if am:
                u = html.unescape(am.group(1)).strip()
                if u.startswith("http") and not u.startswith("data:"):
                    cand = u
                    break
        if cand and re.search(r"\.(?:jpg|jpeg|png|webp)(?:\?|$)", cand, re.I):
            low = cand.lower()
            if any(skip in low for skip in ("gravatar.com", "emoji", "1x1", "logo", "banner")):
                continue
            if cand not in seen:
                seen.add(cand)
                urls.append(cand)
    return urls


def everia_list(category="all", query="", page=1, per_page=24):
    cache_key = ("everia", category, query.strip().lower(), page, per_page)
    now = time.time()
    with _cache_lock:
        hit = _list_cache.get(cache_key)
        if hit and now - hit[0] < 180:
            return attach_catalog_flags(hit[1])

    params = {"per_page": per_page, "page": max(1, page)}
    if category and category != "all" and category.isdigit():
        params["categories"] = category
    if query.strip():
        params["search"] = query.strip()
    url = "https://everia.club/wp-json/wp/v2/posts?" + urllib.parse.urlencode(params)
    try:
        _, _, body = fetch_remote(url, referer="https://everia.club/")
        posts = json.loads(body.decode("utf-8", "ignore"))
    except urllib.error.HTTPError as e:
        if e.code == 400:
            posts = []
        else:
            raise

    items = []
    for p in posts if isinstance(posts, list) else []:
        pid = str(p.get("id", ""))
        title = strip_tags((p.get("title") or {}).get("rendered", ""))
        link = p.get("link") or ("https://everia.club/?p=" + pid)
        date = (p.get("date") or "")[:10]
        imgs = extract_everia_images((p.get("content") or {}).get("rendered", ""))
        if not imgs:
            continue
        cat_ids = [str(c) for c in (p.get("categories") or [])]
        cat_labels = [EVERIA_CAT_MAP[c] for c in cat_ids if c in EVERIA_CAT_MAP]
        items.append({
            "source": "everia",
            "id": pid,
            "key": "everia:" + pid,
            "title": title,
            "date": date,
            "url": link,
            "raw_cover": imgs[0],
            "referer": "https://everia.club/",
            "cover": sign_img_url(imgs[0], referer="https://everia.club/"),
            "count": len(imgs),
            "badge": cat_labels[0] if cat_labels else "亚洲写真",
            "categories": cat_labels,
            "tags": ["在线写真", "Everia"] + cat_labels,
        })
        with _cache_lock:
            _cache_put_bounded(_detail_cache, "everia:" + pid, (now, {
                "source": "everia",
                "id": pid,
                "key": "everia:" + pid,
                "title": title,
                "date": date,
                "url": link,
                "referer": "https://everia.club/",
                "performers": [],
                "studio": "",
                "tags": ["Everia"] + cat_labels,
                "raw_images": imgs,
            }), _DETAIL_CACHE_MAX)

    res = {"source": "everia", "page": page, "has_more": len(items) >= max(1, per_page - 4), "items": items}
    with _cache_lock:
        _cache_put_bounded(_list_cache, cache_key, (now, res), _LIST_CACHE_MAX)
    return attach_catalog_flags(res)


def everia_detail(item_id):
    safe_id = validate_item_id(item_id)
    key = "everia:" + safe_id
    now = time.time()
    with _cache_lock:
        hit = _detail_cache.get(key)
        if hit and now - hit[0] < 1800:
            return format_detail_response(hit[1])

    url = "https://everia.club/wp-json/wp/v2/posts/" + urllib.parse.quote(safe_id)
    _, _, body = fetch_remote(url, referer="https://everia.club/")
    p = json.loads(body.decode("utf-8", "ignore"))
    pid = validate_item_id(p.get("id", safe_id))
    title = strip_tags((p.get("title") or {}).get("rendered", ""))
    link = p.get("link") or ("https://everia.club/?p=" + pid)
    date = (p.get("date") or "")[:10]
    imgs = extract_everia_images((p.get("content") or {}).get("rendered", ""))
    cat_ids = [str(c) for c in (p.get("categories") or [])]
    cat_labels = [EVERIA_CAT_MAP[c] for c in cat_ids if c in EVERIA_CAT_MAP]
    detail = {
        "source": "everia",
        "id": pid,
        "key": key,
        "title": title,
        "date": date,
        "url": link,
        "referer": "https://everia.club/",
        "performers": [],
        "studio": "",
        "tags": ["Everia"] + cat_labels,
        "raw_images": imgs,
    }
    with _cache_lock:
        _cache_put_bounded(_detail_cache, key, (now, detail), _DETAIL_CACHE_MAX)
    return format_detail_response(detail)


def pornpics_slug_id(g_url):
    m = re.search(r"-(\d+)/?$", g_url or "")
    if m:
        return m.group(1)
    return hashlib.sha1((g_url or "").encode("utf-8")).hexdigest()[:12]


def pornpics_parse_html_items(page_html, badge_label):
    items = []
    seen = set()
    pattern = re.compile(
        r"""<li[^>]*class=["'][^"']*thumbwook[^"']*["'][^>]*>.*?"""
        r"""href=["'](https://www\.pornpics\.com/galleries/[^"']+)["'].*?"""
        r"""data-src=["'](https://cdni\.pornpics\.com/[^"']+)["']""",
        re.S | re.I,
    )
    for m in pattern.finditer(page_html or ""):
        g_url, t_url = m.group(1), m.group(2)
        gid = pornpics_slug_id(g_url)
        if gid in seen:
            continue
        seen.add(gid)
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
            "cover": sign_img_url(t_url, referer="https://www.pornpics.com/"),
            "count": 0,
            "badge": badge_label,
            "categories": [badge_label],
            "tags": ["在线写真", "PornPics", badge_label],
        })
    return items


def pornpics_list(category="popular", query="", page=1, limit=24):
    q = query.strip()
    cache_key = ("pornpics", category, q.lower(), page, limit)
    now = time.time()
    with _cache_lock:
        hit = _list_cache.get(cache_key)
        if hit and now - hit[0] < 180:
            return attach_catalog_flags(hit[1])

    offset = max(0, (max(1, page) - 1) * limit)
    use_search = bool(q) or category not in ("popular", "recent")
    search_term = q if q else category
    badge_label = q if q else next((c["label"] for c in PORNPICS_CATS if c["id"] == category), "欧美写真")

    items = []
    if use_search:
        url = "https://www.pornpics.com/search/srch.php?" + urllib.parse.urlencode({
            "q": search_term,
            "lang": "en",
            "limit": limit,
            "offset": offset,
        })
        _, _, body = fetch_remote(
            url,
            referer="https://www.pornpics.com/",
            extra_headers={"X-Requested-With": "XMLHttpRequest", "Accept": "application/json"},
        )
        rows = json.loads(body.decode("utf-8", "ignore"))
        for row in rows if isinstance(rows, list) else []:
            g_url = row.get("g_url") or ""
            t_url = row.get("t_url") or ""
            if not g_url or not t_url:
                continue
            gid = pornpics_slug_id(g_url)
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
                "cover": sign_img_url(t_url, referer="https://www.pornpics.com/"),
                "count": 0,
                "badge": badge_label,
                "categories": [badge_label],
                "tags": ["在线写真", "PornPics", badge_label],
            })
    else:
        url = "https://www.pornpics.com/%s/?limit=%d&offset=%d" % (category, limit, offset)
        _, ct, body = fetch_remote(
            url,
            referer="https://www.pornpics.com/",
            extra_headers={"X-Requested-With": "XMLHttpRequest"},
        )
        txt = body.decode("utf-8", "ignore")
        if "json" in ct.lower() or txt.lstrip().startswith("["):
            rows = json.loads(txt)
            for row in rows if isinstance(rows, list) else []:
                g_url = row.get("g_url") or ""
                t_url = row.get("t_url") or ""
                if not g_url or not t_url:
                    continue
                gid = pornpics_slug_id(g_url)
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
                    "cover": sign_img_url(t_url, referer="https://www.pornpics.com/"),
                    "count": 0,
                    "badge": badge_label,
                    "categories": [badge_label],
                    "tags": ["在线写真", "PornPics", badge_label],
                })
        else:
            items = pornpics_parse_html_items(txt, badge_label)[:limit]

    res = {"source": "pornpics", "page": page, "has_more": len(items) >= max(1, limit - 8), "items": items}
    with _cache_lock:
        _cache_put_bounded(_list_cache, cache_key, (now, res), _LIST_CACHE_MAX)
    return attach_catalog_flags(res)


def pornpics_detail(item_id, g_url):
    safe_id = validate_item_id(item_id)
    key = "pornpics:" + safe_id
    now = time.time()
    with _cache_lock:
        hit = _detail_cache.get(key)
        if hit and now - hit[0] < 1800:
            return format_detail_response(hit[1])

    if not g_url or not g_url.startswith("https://www.pornpics.com/galleries/"):
        raise ValueError("Invalid PornPics gallery url")
    _, _, body = fetch_remote(g_url, referer="https://www.pornpics.com/")
    page_html = body.decode("utf-8", "ignore")

    h1 = re.search(r"<h1[^>]*>(.*?)</h1>", page_html, re.S | re.I)
    title = strip_tags(h1.group(1)) if h1 else safe_id

    imgs = []
    seen = set()
    for u in re.findall(r"""https://cdni\.pornpics\.com/1280/[^"'<> ]+\.(?:jpg|jpeg|png|webp)""", page_html, re.I):
        if u not in seen:
            seen.add(u)
            imgs.append(u)

    def pretty_slugs(pattern):
        out = []
        s2 = set()
        for sl in re.findall(pattern, page_html, re.I):
            name = urllib.parse.unquote(sl).replace("-", " ").strip().title()
            if name and name.lower() not in s2:
                s2.add(name.lower())
                out.append(name)
        return out

    models = pretty_slugs(r"""href=["'](?:https://www\.pornpics\.com)?/pornstars/([^/"']+)/["']""")
    channels = pretty_slugs(r"""href=["'](?:https://www\.pornpics\.com)?/channels/([^/"']+)/["']""")
    tags = ["PornPics"] + channels[:2] + pretty_slugs(r"""href=["'](?:https://www\.pornpics\.com)?/tags/([^/"']+)/["']""")[:5]
    uniq_tags = []
    seen_t = set()
    for t in tags:
        if t.lower() not in seen_t:
            seen_t.add(t.lower())
            uniq_tags.append(t)

    detail = {
        "source": "pornpics",
        "id": safe_id,
        "key": key,
        "title": title,
        "date": "",
        "url": g_url,
        "referer": g_url,
        "performers": models[:8],
        "studio": channels[0] if channels else "",
        "tags": uniq_tags,
        "raw_images": imgs,
    }
    with _cache_lock:
        _cache_put_bounded(_detail_cache, key, (now, detail), _DETAIL_CACHE_MAX)
    return format_detail_response(detail)


def attach_catalog_flags(res):
    keys = [it["key"] for it in res["items"]]
    cat_snap = catalog_db.get_many_by_keys(keys)
    with _state_lock:
        active = {j["key"]: j for j in _jobs.values() if j["status"] in ("queued", "running")}
    items_out = []
    for it in res["items"]:
        c = {k: v for k, v in it.items() if k != "referer"}
        c["proxy_cover"] = c.get("cover", "")
        rec = cat_snap.get(c["key"])
        c["indexed"] = bool(rec and rec.get("stash_gallery_id"))
        c["imported"] = bool(rec and rec.get("downloaded"))
        c["stash_gallery_id"] = rec.get("stash_gallery_id") if rec else None
        if c["key"] in active:
            c["importing_job_id"] = active[c["key"]]["job_id"]
        items_out.append(c)
    return {"source": res["source"], "page": res["page"], "has_more": res["has_more"], "items": items_out}


def format_detail_response(detail):
    ref = detail.get("referer") or detail.get("url") or ""
    rec = catalog_db.get_by_key(detail["key"])
    with _state_lock:
        active = next((j for j in _jobs.values() if j["key"] == detail["key"] and j["status"] in ("queued", "running")), None)
    raw_imgs = list(detail["raw_images"])
    return {
        "source": detail["source"],
        "id": detail["id"],
        "key": detail["key"],
        "title": detail["title"],
        "date": detail["date"],
        "url": detail["url"],
        "performers": detail["performers"],
        "studio": detail["studio"],
        "tags": detail["tags"],
        "count": len(raw_imgs),
        "raw_images": raw_imgs,
        "images": [sign_img_url(u, referer=ref) for u in raw_imgs],
        "indexed": bool(rec and rec.get("stash_gallery_id")),
        "imported": bool(rec and rec.get("downloaded")),
        "stash_gallery_id": rec.get("stash_gallery_id") if rec else None,
        "importing_job_id": active["job_id"] if active else None,
    }


def sanitize_filename(name, max_len=80):
    s = re.sub(r'[\\/:*?"<>|\r\n\t]+', " ", name or "").strip()
    s = re.sub(r"\s+", " ", s).strip(" .")
    return s[:max_len] or "gallery"


def get_cached_stash_performers():
    now = time.time()
    with _cache_lock:
        if now - _performers_cache["ts"] < 600 and _performers_cache["items"]:
            return list(_performers_cache["items"])
        fallback = list(_performers_cache["items"])
    try:
        data = stash_gql(
            "{ findPerformers(filter: { per_page: 5000 }) { performers { id name alias_list } } }",
            timeout=25,
        )
        items = (data.get("findPerformers") or {}).get("performers") or []
        with _cache_lock:
            _performers_cache["ts"] = now
            _performers_cache["items"] = items
        return list(items)
    except Exception:
        return fallback


def match_stash_performers(explicit_names, title):
    matched_ids = []
    seen = set()
    for name in explicit_names or []:
        if not name or len(name) < 2:
            continue
        try:
            d = stash_gql(
                "query($q: String!) { findPerformers(performer_filter: { name: { value: $q, modifier: EQUALS } }, filter: { per_page: 5 }) { performers { id name } } }",
                {"q": name},
            )
            for p in (d.get("findPerformers") or {}).get("performers") or []:
                if p["id"] not in seen:
                    seen.add(p["id"])
                    matched_ids.append(p["id"])
        except Exception:
            pass
    t_low = (title or "").lower()
    if t_low:
        for p in get_cached_stash_performers():
            pid = p["id"]
            if pid in seen:
                continue
            candidates = [p.get("name") or ""] + list(p.get("alias_list") or [])
            for c in candidates:
                c_clean = (c or "").strip()
                if not c_clean:
                    continue
                is_ascii = all(ord(ch) < 128 for ch in c_clean)
                if is_ascii:
                    if len(c_clean) >= 6 and " " in c_clean and c_clean.lower() in t_low:
                        seen.add(pid)
                        matched_ids.append(pid)
                        break
                else:
                    if len(c_clean) >= 3 and c_clean in title:
                        seen.add(pid)
                        matched_ids.append(pid)
                        break
    return matched_ids[:12]


def ensure_stash_tags(tag_names):
    tag_ids = []
    seen = set()
    for name in tag_names or []:
        tname = (name or "").strip()
        if not tname or tname.lower() in seen:
            continue
        seen.add(tname.lower())
        low = tname.lower()
        with _cache_lock:
            cached_present = low in _tag_cache
            cached_val = _tag_cache.get(low)
        if cached_present:
            if cached_val:
                tag_ids.append(cached_val)
            continue
        try:
            d = stash_gql(
                "query($q: String!) { findTags(tag_filter: { name: { value: $q, modifier: EQUALS } }, filter: { per_page: 5 }) { tags { id name } } }",
                {"q": tname},
            )
            found = (d.get("findTags") or {}).get("tags") or []
            if not found:
                d2 = stash_gql(
                    "query($q: String!) { findTags(tag_filter: { aliases: { value: $q, modifier: EQUALS } }, filter: { per_page: 5 }) { tags { id name } } }",
                    {"q": tname},
                )
                found = (d2.get("findTags") or {}).get("tags") or []
            if found:
                with _cache_lock:
                    _tag_cache[low] = found[0]["id"]
                tag_ids.append(found[0]["id"])
            else:
                try:
                    cd = stash_gql(
                        "mutation($name: String!) { tagCreate(input: { name: $name }) { id } }",
                        {"name": tname},
                    )
                    tid = (cd.get("tagCreate") or {}).get("id")
                    if tid:
                        with _cache_lock:
                            _tag_cache[low] = tid
                        tag_ids.append(tid)
                except Exception as ce:
                    if "alias" in str(ce).lower():
                        with _cache_lock:
                            _tag_cache[low] = None
        except Exception:
            pass
    return tag_ids


def find_stash_studio(studio_name):
    if not studio_name:
        return None
    low = studio_name.lower()
    now = time.time()
    with _cache_lock:
        hit = _studio_cache.get(low)
        if hit and (hit[1] is not None or now - hit[0] < 300):
            return hit[1]
    try:
        d = stash_gql(
            "query($q: String!) { findStudios(studio_filter: { name: { value: $q, modifier: EQUALS } }, filter: { per_page: 3 }) { studios { id name } } }",
            {"q": studio_name},
        )
        studios = (d.get("findStudios") or {}).get("studios") or []
        val = studios[0]["id"] if studios else None
        with _cache_lock:
            _studio_cache[low] = (now, val)
        return val
    except Exception:
        return None


def index_virtual_item(item, download_cover=False):
    """Create a metadata-only virtual gallery card directly inside Stash /galleries (0 disk cover bloat via 302)."""
    key = item["key"]
    raw_cover = item.get("raw_cover") or ""
    ref = item.get("referer") or item.get("url") or ""
    if not raw_cover or not is_safe_public_url(raw_cover):
        return False

    STATE_DIR.mkdir(parents=True, exist_ok=True)
    with open(INDEX_LOCK_FILE, "a+", encoding="utf-8") as lock_fh:
        fcntl.flock(lock_fh.fileno(), fcntl.LOCK_EX)
        try:
            existing = catalog_db.get_by_key(key)
            if existing and existing.get("stash_gallery_id"):
                if not existing.get("raw_cover") and raw_cover:
                    existing["raw_cover"] = raw_cover
                    existing["referer"] = ref
                    catalog_db.upsert_gallery(existing)
                return False

            cover_bytes = None
            cover_ct = ""
            if download_cover:
                try:
                    _, ct, b = fetch_remote(raw_cover, referer=ref, timeout=15)
                    if len(b) > 1024:
                        cover_bytes = b
                        cover_ct = ct if (ct and "image" in ct.lower()) else "image/jpeg"
                except Exception:
                    pass

            tags = list(item.get("tags") or [])
            if "在线写真" not in tags:
                tags.insert(0, "在线写真")
            tag_ids = ensure_stash_tags(tags)
            perf_ids = match_stash_performers([], item.get("title") or "")
            studio_id = None
            if item["source"] == "pornpics":
                badge = item.get("badge") or ""
                if badge not in ("热门精选", "最新发布", "日系大尺度"):
                    studio_id = find_stash_studio(badge)

            cnt_text = ("约 %d 张" % item["count"]) if item.get("count") else "高清套图"
            details = "🌐 在线写真（未下载 · 点进详情可免下载浏览或按需下载）\n来源：%s | %s" % (
                "Everia" if item["source"] == "everia" else "PornPics",
                cnt_text,
            )
            g_input = {
                "title": item["title"],
                "urls": [item["url"]] if item.get("url") else [],
                "details": details,
                "tag_ids": tag_ids,
                "performer_ids": perf_ids,
            }
            if item.get("date") and re.match(r"^\d{4}-\d{2}-\d{2}$", item["date"]):
                g_input["date"] = item["date"]
            if studio_id:
                g_input["studio_id"] = studio_id

            created = stash_gql(
                "mutation($input: GalleryCreateInput!) { galleryCreate(input: $input) { id title } }",
                {"input": g_input},
            ).get("galleryCreate")
            if not created or not created.get("id"):
                return False

            gid = str(created["id"])
            cover_file_str = ""
            if cover_bytes:
                ext = ".webp" if "webp" in cover_ct.lower() else (".png" if "png" in cover_ct.lower() else ".jpg")
                cf = COVERS_DIR / ("%s%s" % (gid, ext))
                cf.write_bytes(cover_bytes)
                cover_file_str = str(cf)

            rec = {
                "key": key,
                "source": item["source"],
                "id": str(item["id"]),
                "title": item["title"],
                "date": item.get("date") or "",
                "url": item["url"],
                "raw_cover": raw_cover,
                "referer": ref,
                "badge": item.get("badge") or "",
                "image_count": item.get("count") or 0,
                "stash_gallery_id": gid,
                "downloaded": False,
                "cover_file": cover_file_str,
                "cover_ct": cover_ct,
                "indexed_at": time.strftime("%Y-%m-%d %H:%M:%S"),
            }
            catalog_db.upsert_gallery(rec)
            return True
        finally:
            fcntl.flock(lock_fh.fileno(), fcntl.LOCK_UN)


def run_catalog_sync(pages_per_cat=1):
    try:
        candidates = []
        seen_keys = set()
        for cat_id in ("2", "42", "11", "7"):
            for pg in range(1, pages_per_cat + 1):
                try:
                    r = everia_list(category=cat_id, page=pg, per_page=24)
                    for it in r["items"]:
                        if it["key"] not in seen_keys:
                            seen_keys.add(it["key"])
                            candidates.append(it)
                except Exception:
                    pass
        for cat_id in ("popular", "vixen", "metart", "blacked", "tushy"):
            for pg in range(1, pages_per_cat + 1):
                try:
                    r = pornpics_list(category=cat_id, page=pg, limit=20)
                    for it in r["items"]:
                        if it["key"] not in seen_keys:
                            seen_keys.add(it["key"])
                            candidates.append(it)
                except Exception:
                    pass

        with _state_lock:
            _sync_state["total"] = len(candidates)
            _sync_state["stage"] = "准备索引 %d 套在线写真到 Stash 图库..." % len(candidates)

        existing_map = catalog_db.get_many_by_keys([it["key"] for it in candidates])
        to_index = []
        skipped = 0
        for it in candidates:
            old = existing_map.get(it["key"])
            if old and old.get("stash_gallery_id"):
                skipped += 1
                continue
            if it.get("raw_cover"):
                to_index.append(it)

        with _state_lock:
            _sync_state["skipped"] = skipped
            _sync_state["stage"] = "正在写入 %d 套新写真元数据（跳过已存在 %d 套）..." % (len(to_index), skipped)

        added = 0
        for it in to_index:
            try:
                if index_virtual_item(it, download_cover=False):
                    added += 1
                    with _state_lock:
                        _sync_state["added"] = added
                        _sync_state["stage"] = "已同步 %d / %d 套新写真到 Stash 图库..." % (added, len(to_index))
            except Exception:
                pass

        with _state_lock:
            _sync_state.update(
                running=False,
                added=added,
                skipped=skipped,
                stage="同步完成：新增 %d 套，跳过已存在 %d 套" % (added, skipped),
                last_sync=time.strftime("%Y-%m-%d %H:%M:%S"),
            )
    except Exception as e:
        with _state_lock:
            _sync_state.update(running=False, stage="同步出错：" + str(e))


def run_scenes_sync():
    errors = []
    western_added = 0
    jp_created = 0
    try:
        # 1. Trigger Western recent index + import (StashDB -> SQLite -> Stash)
        ts_start = int(time.time())
        try:
            r1 = subprocess.run(
                ["systemctl", "restart", "stashbox-western-index.service"],
                check=False,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
                text=True,
                timeout=30,
            )
            if r1.returncode != 0:
                errors.append("欧美索引服务重启失败: " + (r1.stderr or "").strip()[:120])
            else:
                time.sleep(7)
                with _state_lock:
                    _scene_sync_state["stage"] = "正在同步欧美新短片入库（JavDB + StashDB）..."
                r2 = subprocess.run(
                    ["systemctl", "restart", "stash-western-import.service"],
                    check=False,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.PIPE,
                    text=True,
                    timeout=30,
                )
                if r2.returncode != 0:
                    errors.append("欧美入库服务重启失败: " + (r2.stderr or "").strip()[:120])
                else:
                    for _ in range(10):
                        time.sleep(1.5)
                        jr = subprocess.run(
                            [
                                "journalctl",
                                "-u",
                                "stash-western-import.service",
                                "--since",
                                "@%d" % ts_start,
                                "--no-pager",
                            ],
                            check=False,
                            capture_output=True,
                            text=True,
                            timeout=10,
                        )
                        matches = re.findall(r"recent_complete\s+stats=(\{[^\n]+\})", jr.stdout or "")
                        if matches:
                            try:
                                st_obj = json.loads(matches[-1])
                                western_added = int(st_obj.get("matched") or 0) + int(st_obj.get("base") or 0)
                            except Exception:
                                pass
                            break
        except Exception as e:
            errors.append("欧美同步异常: " + str(e))

        # 2. Trigger Japanese page-1 recent sync (censored / uncensored / FC2, no-checkpoint)
        with _state_lock:
            _scene_sync_state.update(
                western_added=western_added,
                added=western_added,
                stage="正在同步日系最新短片（有码 / 无码 / FC2）...",
            )
        try:
            jp_cmd = [
                "docker",
                "exec",
                STASH_WORKERS_CONTAINER,
                "python3",
                "/app/japanese_stash_import.py",
                "--apply",
                "--page",
                "1",
                "--pages",
                "1",
                "--limit",
                "30",
                "--interval",
                "0.5",
                "--no-checkpoint",
                "--category",
                "censored",
                "--category",
                "uncensored",
                "--category",
                "FC2",
            ]
            res = subprocess.run(
                jp_cmd,
                check=False,
                capture_output=True,
                text=True,
                timeout=180,
            )
            out = (res.stdout or "").strip()
            brace_idx = out.find("{")
            if brace_idx >= 0:
                report = json.loads(out[brace_idx:])
                cats = report.get("categories") or {}
                for rows in cats.values():
                    for row in rows if isinstance(rows, list) else []:
                        r_obj = row.get("result") or {}
                        jp_created += int(r_obj.get("created") or 0)
            elif res.returncode != 0:
                err_tail = ((res.stderr or "") + " " + out).strip()[-180:]
                errors.append("日系同步返回 %d: %s" % (res.returncode, err_tail))
        except Exception as e:
            errors.append("日系同步异常: " + str(e))

        total_added = western_added + jp_created
        err_str = "；".join(errors)
        stage = "同步完成：新增 %d 部（欧美 +%d · 日系 +%d）" % (total_added, western_added, jp_created)
        if err_str:
            stage += "（部分提示：" + err_str + "）"
        with _state_lock:
            _scene_sync_state.update(
                running=False,
                added=total_added,
                jp_created=jp_created,
                western_added=western_added,
                stage=stage,
                last_sync=time.strftime("%Y-%m-%d %H:%M:%S"),
                error=err_str,
            )
    except Exception as e:
        with _state_lock:
            _scene_sync_state.update(
                running=False,
                stage="同步出错：" + str(e),
                error=str(e),
                last_sync=time.strftime("%Y-%m-%d %H:%M:%S"),
            )


def run_import_job(job_id, source, item_id, g_url, replace_gid=None):
    def upd(**kw):
        with _state_lock:
            if job_id in _jobs:
                _jobs[job_id].update(kw)
                _jobs[job_id]["updated_at"] = time.time()

    tmp_path = None
    try:
        safe_id = validate_item_id(item_id)
        key = source + ":" + safe_id
        old_rec = catalog_db.get_by_key(key)
        # Strictly verify replace_gid belongs to an undownloaded virtual card for this exact key
        verified_replace_gid = None
        if old_rec and not old_rec.get("downloaded") and old_rec.get("stash_gallery_id"):
            rec_gid = str(old_rec["stash_gallery_id"])
            if not replace_gid or str(replace_gid) == rec_gid:
                verified_replace_gid = rec_gid

        upd(status="running", stage="解析套图原图列表中...")
        if source == "everia":
            everia_detail(safe_id)
        elif source == "pornpics":
            pornpics_detail(safe_id, g_url)
        else:
            raise ValueError("Unknown source: " + str(source))

        with _cache_lock:
            detail = dict(_detail_cache[key][1])

        raw_imgs = detail["raw_images"]
        if not raw_imgs:
            raise RuntimeError("未解析到可下载图片")

        total = len(raw_imgs)
        ref = detail.get("referer") or detail.get("url") or ""
        upd(total=total, done=0, stage="正在下载原图 0/%d..." % total)

        downloaded = [None] * total
        done_cnt = [0]
        done_lock = threading.Lock()

        def dl_one(idx, url):
            for attempt in range(3):
                try:
                    _, ct, data = fetch_remote(url, referer=ref, timeout=25)
                    if len(data) < 1024:
                        raise RuntimeError("image too small")
                    ext = ".jpg"
                    low_u = url.lower().split("?")[0]
                    if low_u.endswith(".webp") or "webp" in ct.lower():
                        ext = ".webp"
                    elif low_u.endswith(".png") or "png" in ct.lower():
                        ext = ".png"
                    elif low_u.endswith(".jpeg"):
                        ext = ".jpg"
                    return (ext, data)
                except Exception:
                    if attempt < 2:
                        time.sleep(0.6 * (attempt + 1))
            return None

        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
            futs = {ex.submit(dl_one, i, u): i for i, u in enumerate(raw_imgs)}
            for fut in concurrent.futures.as_completed(futs):
                i = futs[fut]
                downloaded[i] = fut.result()
                with done_lock:
                    done_cnt[0] += 1
                    c = done_cnt[0]
                upd(done=c, stage="正在下载原图 %d/%d..." % (c, total))

        valid = [x for x in downloaded if x is not None]
        min_required = max(1, int(total * 0.9 + 0.999))
        if len(valid) < min_required:
            raise RuntimeError("原图下载不完整（成功 %d/%d 张），已取消打包，请稍后重试" % (len(valid), total))

        upd(stage="正在打包 CBZ（%d 张）至%s..." % (len(valid), GALLERY_STORAGE_LABEL))
        safe_title = sanitize_filename(detail["title"], max_len=72)
        cbz_name = "%s-%s.cbz" % (safe_id, safe_title)
        target_dir = (GALLERY_HOST_ROOT / source).resolve()
        target_dir.mkdir(parents=True, exist_ok=True)
        target_path = (target_dir / cbz_name).resolve()
        tmp_path = (target_dir / (cbz_name + ".tmp")).resolve()
        if target_dir not in target_path.parents or target_dir not in tmp_path.parents:
            raise ValueError("Resolved CBZ path escapes gallery root")

        with zipfile.ZipFile(tmp_path, "w", compression=zipfile.ZIP_STORED) as zf:
            for idx, (ext, data) in enumerate(valid, 1):
                zf.writestr("%04d%s" % (idx, ext), data)
        os.chmod(tmp_path, 0o644)
        os.replace(tmp_path, target_path)
        tmp_path = None

        upd(stage="正在触发 Stash 扫描入库...")
        scan_path = "%s/%s" % (GALLERY_STASH_ROOT, source)
        stash_gql(
            "mutation($paths: [String!]) { metadataScan(input: { paths: $paths, scanGenerateCovers: true, scanGenerateImagePreviews: false }) }",
            {"paths": [scan_path]},
        )

        gallery_id = None
        exact_suffix = "/" + cbz_name
        for _ in range(40):
            time.sleep(1.5)
            d = stash_gql(
                "query($p: String!) { findGalleries(gallery_filter: { path: { value: $p, modifier: INCLUDES } }, filter: { per_page: 5 }) { galleries { id title files { path } } } }",
                {"p": exact_suffix},
            )
            gals = (d.get("findGalleries") or {}).get("galleries") or []
            for g in gals:
                if any((f.get("path") or "").endswith(exact_suffix) for f in (g.get("files") or [])):
                    gallery_id = str(g["id"])
                    break
            if gallery_id:
                break

        if not gallery_id:
            raise RuntimeError("等待 Stash 扫描入库超时（60s），CBZ 已写入目录但保留了原在线卡片，请稍后重试")

        upd(stage="正在写入元数据、打「已在库中」标签并关联演员...")
        tags_full = list(detail.get("tags") or []) + ["已在库中"]
        old_badge = (old_rec or {}).get("badge") or ""
        if old_badge and old_badge not in ("热门精选", "最新发布") and old_badge not in tags_full:
            tags_full.append(old_badge)
        tag_ids = ensure_stash_tags(tags_full)
        perf_ids = match_stash_performers(detail.get("performers") or [], detail["title"])
        studio_id = find_stash_studio(detail.get("studio") or "")
        g_input = {
            "id": gallery_id,
            "title": detail["title"],
            "urls": [detail["url"]] if detail.get("url") else [],
            "details": "✅ 已下载至%s | 来源：%s | 共 %d 张原图" % (GALLERY_STORAGE_LABEL, source, len(valid)),
            "tag_ids": tag_ids,
            "performer_ids": perf_ids,
        }
        if detail.get("date") and re.match(r"^\d{4}-\d{2}-\d{2}$", detail["date"]):
            g_input["date"] = detail["date"]
        if studio_id:
            g_input["studio_id"] = studio_id
        stash_gql(
            "mutation($input: GalleryUpdateInput!) { galleryUpdate(input: $input) { id title } }",
            {"input": g_input},
        )

        if verified_replace_gid and verified_replace_gid != gallery_id:
            try:
                stash_gql(
                    "mutation($id: ID!) { galleryDestroy(input: { ids: [$id] }) }",
                    {"id": verified_replace_gid},
                )
            except Exception:
                pass

        old_cover = (old_rec or {}).get("cover_file")
        if old_cover and os.path.isfile(old_cover):
            try:
                os.unlink(old_cover)
            except Exception:
                pass
        rec = {
            "key": key,
            "source": source,
            "id": safe_id,
            "title": detail["title"],
            "date": detail.get("date") or "",
            "url": detail["url"],
            "raw_cover": raw_imgs[0] if raw_imgs else "",
            "referer": ref,
            "badge": old_badge,
            "cbz_path": str(target_path),
            "image_count": len(valid),
            "stash_gallery_id": gallery_id,
            "downloaded": True,
            "cover_file": "",
            "cover_ct": "",
            "indexed_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        }
        catalog_db.upsert_gallery(rec)

        upd(
            status="done",
            stage="下载入库完成（共 %d 张）" % len(valid),
            stash_gallery_id=gallery_id,
            image_count=len(valid),
        )
    except Exception as e:
        if tmp_path and tmp_path.is_file():
            try:
                tmp_path.unlink()
            except Exception:
                pass
        upd(status="failed", stage="入库失败：" + str(e), error=str(e))


class GalleryHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        pass

    def send_json(self, code, obj):
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def handle_stash_cover(self, gid):
        rec = catalog_db.get_by_gid(gid)
        if rec and not rec.get("downloaded"):
            # Preferred: 302 client-direct redirect to CDN cover (0 disk bloat, 0 server bandwidth!)
            if rec.get("raw_cover") and is_safe_public_url(rec["raw_cover"]):
                self.send_response(302)
                self.send_header("Location", rec["raw_cover"])
                self.send_header("Cache-Control", "private, max-age=86400")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            # Legacy fallback: serve cached cover file if present
            if rec.get("cover_file") and os.path.isfile(rec["cover_file"]):
                data = Path(rec["cover_file"]).read_bytes()
                ct = rec.get("cover_ct") or "image/jpeg"
                self.send_response(200)
                self.send_header("Content-Type", ct)
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "private, max-age=86400")
                self.end_headers()
                self.wfile.write(data)
                return

        # Hand off native Stash gallery cover directly to Nginx internal location (zero Python buffering, subnet-agnostic)
        qs_part = ("?" + self.path.split("?", 1)[1]) if "?" in self.path else ""
        accel_path = "/_internal_stash/gallery/%s/cover%s" % (str(gid), qs_part)
        self.send_response(200)
        self.send_header("X-Accel-Redirect", accel_path)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path == "/api/health":
            self.send_json(200, {"ok": True, "service": "stash-gallery-source"})
            return

        if path == "/static/gallery-ui.js":
            js_path = SCRIPT_DIR / "gallery-ui.js"
            if not js_path.is_file():
                self.send_error(404, "not found")
                return
            raw = js_path.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "application/javascript; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            self.wfile.write(raw)
            return

        m_cov = re.match(r"^/api/stash-cover/(\d+)$", path)
        if m_cov:
            if not verify_request_auth(self):
                self.send_error(401, "Unauthorized")
                return
            self.handle_stash_cover(m_cov.group(1))
            return

        if not verify_request_auth(self):
            self.send_json(401, {"error": "Unauthorized"})
            return

        try:
            if path == "/api/sources":
                stats = catalog_db.get_stats()
                with _state_lock:
                    sync_snap = dict(_sync_state)
                now = time.time()
                with _cache_lock:
                    cached_boards = list(_boards_cache["boards"]) if (now - _boards_cache["ts"] < 30 and _boards_cache["boards"]) else None
                if cached_boards is not None:
                    boards = cached_boards
                else:
                    board_defs = [
                        {"group": "main", "label": "全部", "tag": None},
                        {"group": "main", "label": "日本写真", "tag": "日本写真"},
                        {"group": "main", "label": "国产套图", "tag": "国产套图"},
                        {"group": "main", "label": "韩国写真", "tag": "韩国写真"},
                        {"group": "main", "label": "Cosplay", "tag": "Cosplay"},
                        {"group": "main", "label": "欧美厂牌", "tag": "PornPics"},
                        {"group": "sub", "label": "Vixen", "tag": "Vixen"},
                        {"group": "sub", "label": "MetArt", "tag": "MetArt"},
                        {"group": "sub", "label": "Blacked", "tag": "Blacked"},
                        {"group": "sub", "label": "Tushy", "tag": "Tushy"},
                        {"group": "sub", "label": "Brazzers", "tag": "Brazzers"},
                        {"group": "sub", "label": "已在库中", "tag": "已在库中"},
                    ]
                    boards = []
                    for bd in board_defs:
                        if not bd["tag"]:
                            boards.append({"group": bd["group"], "label": bd["label"], "tag_id": None, "tag_name": None, "count": stats["indexed_count"]})
                            continue
                        try:
                            d = stash_gql(
                                "query($q: String!) { findTags(tag_filter: { name: { value: $q, modifier: EQUALS } }) { tags { id name gallery_count } } }",
                                {"q": bd["tag"]},
                            )
                            tlist = (d.get("findTags") or {}).get("tags") or []
                            if tlist:
                                t0 = tlist[0]
                                if bd["group"] == "main" or bd["tag"] == "已在库中" or (t0.get("gallery_count") or 0) > 0:
                                    boards.append({
                                        "group": bd["group"],
                                        "label": bd["label"],
                                        "tag_id": str(t0["id"]),
                                        "tag_name": t0["name"],
                                        "count": t0.get("gallery_count") or 0,
                                    })
                        except Exception:
                            pass
                    with _cache_lock:
                        _boards_cache["ts"] = now
                        _boards_cache["boards"] = list(boards)
                self.send_json(200, {
                    "indexed_count": stats["indexed_count"],
                    "downloaded_count": stats["downloaded_count"],
                    "by_source": stats["by_source"],
                    "sync": sync_snap,
                    "scene_sync_enabled": SCENE_SYNC_ENABLED,
                    "storage_label": GALLERY_STORAGE_LABEL,
                    "boards": boards,
                    "sources": [
                        {"id": "everia", "name": "Everia 亚洲写真", "desc": "日系 / 国产 / 韩国 / Cosplay", "categories": EVERIA_CATS},
                        {"id": "pornpics", "name": "PornPics 欧美厂牌", "desc": "MetArt / Vixen / Blacked / 女优（1280p）", "categories": PORNPICS_CATS},
                    ],
                })
                return

            if path == "/api/crawler/status":
                st = catalog_db.get_stats()
                pause_file = STATE_DIR / "crawler.paused"
                st["paused"] = pause_file.is_file()
                with _state_lock:
                    st["jobs"] = sorted(_jobs.values(), key=lambda x: x.get("created_at", 0), reverse=True)[:15]
                self.send_json(200, st)
                return

            if path == "/api/sync/status":
                with _state_lock:
                    self.send_json(200, dict(_sync_state))
                return

            if path == "/api/scenes/sync/status":
                with _state_lock:
                    self.send_json(200, dict(_scene_sync_state))
                return

            if path.startswith("/api/gallery-meta/"):
                gid = path.split("/api/gallery-meta/", 1)[1].strip("/")
                rec = catalog_db.get_by_gid(gid)
                if not rec:
                    try:
                        d = stash_gql("query($id: ID!) { findGallery(id: $id) { id title urls image_count files { path } } }", {"id": gid})
                        g = d.get("findGallery")
                        if g and not g.get("files"):
                            for u in g.get("urls") or []:
                                if "pornpics.com/galleries/" in u:
                                    rec = {"source": "pornpics", "id": pornpics_slug_id(u), "url": u, "downloaded": False, "stash_gallery_id": gid}
                                    break
                                if "everia.club" in u:
                                    m_p = re.search(r"[?&]p=(\d+)", u)
                                    if m_p:
                                        rec = {"source": "everia", "id": m_p.group(1), "url": u, "downloaded": False, "stash_gallery_id": gid}
                                        break
                    except Exception:
                        pass
                if not rec:
                    self.send_json(200, {"managed": False})
                    return
                if rec.get("downloaded"):
                    self.send_json(200, {"managed": True, "downloaded": True, "source": rec["source"], "id": rec["id"], "url": rec.get("url", ""), "stash_gallery_id": gid})
                    return
                if rec["source"] == "everia":
                    det = everia_detail(rec["id"])
                else:
                    det = pornpics_detail(rec["id"], rec["url"])
                det["managed"] = True
                det["downloaded"] = False
                det["stash_gallery_id"] = gid
                self.send_json(200, det)
                return

            if path == "/api/list":
                src = (qs.get("source") or ["everia"])[0]
                cat = (qs.get("category") or ["all" if src == "everia" else "popular"])[0]
                q = (qs.get("q") or [""])[0]
                page = int((qs.get("page") or ["1"])[0] or "1")
                if src == "everia":
                    data = everia_list(cat, q, page)
                elif src == "pornpics":
                    data = pornpics_list(cat, q, page)
                else:
                    self.send_json(400, {"error": "unknown source"})
                    return
                self.send_json(200, data)
                return

            if path == "/api/detail":
                src = (qs.get("source") or [""])[0]
                raw_id = (qs.get("id") or [""])[0]
                g_url = (qs.get("url") or [""])[0]
                try:
                    item_id = validate_item_id(raw_id)
                except ValueError:
                    self.send_json(400, {"error": "invalid id"})
                    return
                if src == "everia":
                    data = everia_detail(item_id)
                elif src == "pornpics":
                    data = pornpics_detail(item_id, g_url)
                else:
                    self.send_json(400, {"error": "unknown source"})
                    return
                self.send_json(200, data)
                return

            if path == "/api/img":
                u_b64 = (qs.get("u") or [""])[0]
                r_b64 = (qs.get("r") or [""])[0]
                sig = (qs.get("s") or [""])[0]
                if not u_b64 or not sig:
                    self.send_error(400, "missing params")
                    return
                try:
                    url = b64u_dec(u_b64)
                    ref = b64u_dec(r_b64) if r_b64 else ""
                except Exception:
                    self.send_error(400, "invalid base64 params")
                    return
                if not verify_img_sig(url, ref, sig) or not is_safe_public_url(url):
                    self.send_error(403, "invalid signature")
                    return
                global _img_cache_bytes
                with _cache_lock:
                    cached = _img_cache.get(url)
                    if cached:
                        _img_cache.move_to_end(url)
                        ct, data = cached
                    else:
                        ct, data = None, None
                if data is None:
                    _, ct, data = fetch_remote(url, referer=ref, timeout=18)
                    if not ct or "image" not in ct.lower():
                        ct = "image/jpeg"
                    if len(data) <= 4 * 1024 * 1024:
                        with _cache_lock:
                            _img_cache[url] = (ct, data)
                            _img_cache_bytes += len(data)
                            while len(_img_cache) > _IMG_CACHE_MAX_ITEMS or _img_cache_bytes > _IMG_CACHE_MAX_BYTES:
                                _, (_, old_b) = _img_cache.popitem(last=False)
                                _img_cache_bytes -= len(old_b)
                self.send_response(200)
                self.send_header("Content-Type", ct)
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "private, max-age=86400")
                self.end_headers()
                self.wfile.write(data)
                return

            if path == "/api/jobs":
                with _state_lock:
                    jobs = sorted(_jobs.values(), key=lambda x: x.get("created_at", 0), reverse=True)[:30]
                self.send_json(200, {"jobs": jobs})
                return

            if path.startswith("/api/jobs/"):
                jid = path.split("/api/jobs/", 1)[1]
                with _state_lock:
                    j = _jobs.get(jid)
                if not j:
                    self.send_json(404, {"error": "job not found"})
                else:
                    self.send_json(200, j)
                return

            self.send_json(404, {"error": "not found"})
        except Exception as e:
            self.send_json(502, {"error": str(e)})

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if not verify_request_auth(self):
            self.send_json(401, {"error": "Unauthorized"})
            return
        if not verify_same_origin_post(self):
            self.send_json(403, {"error": "Cross-origin or non-JSON POST blocked"})
            return

        try:
            length = int(self.headers.get("Content-Length") or "0")
            raw = self.rfile.read(min(length, 256 * 1024)) if length > 0 else b"{}"
            body = json.loads(raw.decode("utf-8") or "{}")

            if parsed.path == "/api/crawler/control":
                action = str(body.get("action") or "").strip().lower()
                pause_file = STATE_DIR / "crawler.paused"
                if action == "pause":
                    pause_file.write_text(time.strftime("%Y-%m-%d %H:%M:%S"), encoding="utf-8")
                elif action == "resume":
                    if pause_file.is_file():
                        pause_file.unlink()
                else:
                    self.send_json(400, {"error": "action must be pause or resume"})
                    return
                self.send_json(200, {"ok": True, "paused": pause_file.is_file()})
                return

            if parsed.path == "/api/sync":
                pages = max(1, min(3, int(body.get("pages") or 1)))
                start_now = False
                with _state_lock:
                    if not _sync_state["running"]:
                        _sync_state.update(
                            running=True,
                            stage="正在拉取 Everia 与 PornPics 最新套图目录...",
                            added=0,
                            skipped=0,
                            total=0,
                        )
                        start_now = True
                    snap = dict(_sync_state)
                if start_now:
                    t = threading.Thread(target=run_catalog_sync, args=(pages,), daemon=True)
                    t.start()
                self.send_json(202, snap)
                return

            if parsed.path == "/api/scenes/sync":
                if not SCENE_SYNC_ENABLED:
                    self.send_json(403, {"error": "Scene sync is disabled on this deployment"})
                    return
                start_now = False
                with _state_lock:
                    if not _scene_sync_state["running"]:
                        _scene_sync_state.update(
                            running=True,
                            stage="正在拉取欧美最新短片（StashDB）...",
                            added=0,
                            jp_created=0,
                            western_added=0,
                            error="",
                        )
                        start_now = True
                    snap = dict(_scene_sync_state)
                if start_now:
                    t = threading.Thread(target=run_scenes_sync, daemon=True)
                    t.start()
                self.send_json(202, snap)
                return

            if parsed.path == "/api/import":
                src = str(body.get("source") or "").strip()
                raw_id = str(body.get("id") or "").strip()
                g_url = str(body.get("url") or "").strip()
                replace_gid = str(body.get("stash_gallery_id") or "").strip() or None
                if src not in ("everia", "pornpics") or not raw_id:
                    self.send_json(400, {"error": "source and id required"})
                    return
                try:
                    item_id = validate_item_id(raw_id)
                except ValueError:
                    self.send_json(400, {"error": "invalid item id format"})
                    return
                key = src + ":" + item_id
                with _state_lock:
                    for j in _jobs.values():
                        if j["key"] == key and j["status"] in ("queued", "running"):
                            self.send_json(200, j)
                            return
                    jid = uuid.uuid4().hex[:12]
                    job = {
                        "job_id": jid,
                        "key": key,
                        "source": src,
                        "id": item_id,
                        "status": "queued",
                        "stage": "排队准备中...",
                        "done": 0,
                        "total": 0,
                        "stash_gallery_id": None,
                        "created_at": time.time(),
                        "updated_at": time.time(),
                    }
                    _cache_put_bounded(_jobs, jid, job, _JOBS_MAX)
                t = threading.Thread(target=run_import_job, args=(jid, src, item_id, g_url, replace_gid), daemon=True)
                t.start()
                self.send_json(202, job)
                return

            self.send_json(404, {"error": "not found"})
        except Exception as e:
            self.send_json(500, {"error": str(e)})


if __name__ == "__main__":
    srv = ThreadingHTTPServer((BIND_HOST, BIND_PORT), GalleryHandler)
    print(f"stash-gallery-source listening on http://{BIND_HOST}:{BIND_PORT}", flush=True)
    srv.serve_forever()
