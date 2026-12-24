#!/usr/bin/env python3
"""Resolve public Western scene playback sources without bypassing site controls."""

from __future__ import annotations

import concurrent.futures
import html
import re
import unicodedata
from difflib import SequenceMatcher
from typing import Any, Optional
from urllib.parse import urljoin, urlsplit

import requests


PROVIDERS = {
    "pornmz": {
        "label": "PornMz", "base": "https://pornmz.com",
        "frame_hosts": ("pornmz.com",), "media_hosts": ("video.twimg.com",),
    },
    "fxpornhd": {
        "label": "FXPornHD", "base": "https://fxpornhd.com",
        "frame_hosts": ("watchstreamus.com",), "media_hosts": (),
    },
    "eporner": {
        "label": "Eporner", "base": "https://www.eporner.com",
        "frame_hosts": ("eporner.com",), "media_hosts": (),
    },
}

PRIMARY_PROVIDERS = ("pornmz", "fxpornhd")
FALLBACK_PROVIDERS = ("eporner",)


class ProviderError(RuntimeError):
    pass


def normalize_title(value: Any) -> str:
    text = unicodedata.normalize("NFKD", html.unescape(str(value or ""))).encode("ascii", "ignore").decode()
    text = text.lower().replace("&", " and ")
    text = re.sub(r"\[[^]]+\]", " ", text)
    return " ".join(re.findall(r"[a-z0-9]+", text))


def compact_text(value: Any) -> str:
    return normalize_title(value).replace(" ", "")


def title_queries(title: str) -> list[str]:
    tokens = normalize_title(title).split()
    values = [str(title or "").strip(), " ".join(tokens)]
    if len(tokens) > 7:
        values.extend((" ".join(tokens[:7]), " ".join(tokens[-7:])))
    if len(tokens) > 10:
        values.append(" ".join(tokens[2:9]))
    return [value for value in dict.fromkeys(values) if value]


def candidate_score(scene: dict[str, Any], candidate_title: str, candidate_url: str = "") -> Optional[dict[str, Any]]:
    target = normalize_title(scene.get("title"))
    found = normalize_title(candidate_title)
    if not target or not found:
        return None
    target_tokens = set(target.split())
    found_tokens = set(found.split())
    recall = len(target_tokens & found_tokens) / len(target_tokens)
    ratio = SequenceMatcher(None, target, found).ratio()
    performers = [normalize_title(value) for value in (scene.get("performers") or []) if normalize_title(value)]
    performer_hits = [value for value in performers if value in found]
    studio_name = (scene.get("studio") or {}).get("name") if isinstance(scene.get("studio"), dict) else scene.get("studio")
    studio = compact_text(studio_name)
    studio_tokens = sorted((token for token in normalize_title(studio_name).split() if len(token) >= 5), key=len, reverse=True)
    candidate_compact = compact_text(found) + compact_text(candidate_url)
    studio_hit = bool(studio and ((len(studio) >= 3 and studio in candidate_compact) or any(token in candidate_compact for token in studio_tokens)))
    strong_title = recall >= 0.95 and ratio >= 0.9 and len(target_tokens) >= 5
    if recall < 0.8 or (not performer_hits and not studio_hit and not strong_title):
        return None
    if len(target_tokens) <= 3 and not performer_hits and not studio_hit:
        return None
    if ratio < 0.5 and target not in found:
        return None
    score = recall * 0.5 + ratio * 0.22 + (0.12 if target in found else 0)
    score += min(len(performer_hits), 2) * 0.06 + (0.08 if studio_hit else 0)
    return {
        "score": round(score, 4), "recall": round(recall, 4), "ratio": round(ratio, 4),
        "performer_hits": performer_hits, "studio_hit": studio_hit,
    }


def _session(proxy: str = "") -> requests.Session:
    session = requests.Session()
    if proxy:
        session.proxies.update({"http": proxy, "https": proxy})
    session.headers.update({
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.8",
    })
    return session


def _get(session: requests.Session, url: str, timeout: int, **kwargs: Any) -> requests.Response:
    try:
        response = session.get(url, timeout=timeout, **kwargs)
    except requests.RequestException as exc:
        raise ProviderError(type(exc).__name__ + ": " + str(exc)) from exc
    if response.status_code >= 400:
        raise ProviderError("HTTP %s" % response.status_code)
    if len(response.content) > 5 * 1024 * 1024:
        raise ProviderError("response is too large")
    return response


def _allowed_url(value: str, base: str, hosts: tuple[str, ...], suffix: str = "") -> str:
    url = html.unescape(html.unescape(str(value or ""))).replace("\\/", "/").strip()
    parsed = urlsplit(urljoin(base.rstrip("/") + "/", url))
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or not any(host == item or host.endswith("." + item) for item in hosts):
        return ""
    if suffix and not parsed.path.lower().endswith(suffix):
        return ""
    return parsed.geturl()


def extract_iframe_urls(content: str, base: str, hosts: tuple[str, ...]) -> list[str]:
    values = re.findall(r"<iframe\b[^>]*\bsrc=[\"']([^\"']+)", str(content or ""), re.I)
    return list(dict.fromkeys(url for value in values if (url := _allowed_url(value, base, hosts))))


def extract_hls_url(content: str, base: str, hosts: tuple[str, ...]) -> str:
    patterns = (
        r"<source\b[^>]*\bsrc=[\"']([^\"']+\.m3u8[^\"']*)",
        r"<video\b[^>]*\bsrc=[\"']([^\"']+\.m3u8[^\"']*)",
        r"[\"']([^\"']+\.m3u8[^\"']*)",
    )
    for pattern in patterns:
        for value in re.findall(pattern, str(content or ""), re.I):
            url = _allowed_url(value, base, hosts, ".m3u8")
            if url:
                return url
    return ""


def _frame_embeddable(session: requests.Session, url: str, timeout: int) -> bool:
    try:
        response = session.head(url, timeout=timeout, allow_redirects=True)
    except requests.RequestException:
        return False
    if response.status_code >= 400:
        return False
    x_frame = response.headers.get("X-Frame-Options", "").lower()
    csp = response.headers.get("Content-Security-Policy", "").lower()
    if "deny" in x_frame or "sameorigin" in x_frame:
        return False
    match = re.search(r"frame-ancestors\s+([^;]+)", csp)
    return not (match and ("'none'" in match.group(1) or "'self'" in match.group(1)))


def _hls_playable(session: requests.Session, url: str, timeout: int) -> bool:
    try:
        response = session.head(url, timeout=timeout, allow_redirects=True)
    except requests.RequestException:
        return False
    if response.status_code >= 400:
        return False
    host = (urlsplit(response.url).hostname or "").lower()
    if host == "video.twimg.com" or host.endswith(".video.twimg.com"):
        return True
    return response.headers.get("Access-Control-Allow-Origin", "") == "*"


def _search_provider(session: requests.Session, key: str, scene: dict[str, Any], timeout: int) -> list[dict[str, Any]]:
    provider = PROVIDERS[key]
    best = []
    for query in title_queries(str(scene.get("title") or "")):
        response = _get(
            session, provider["base"] + "/wp-json/wp/v2/search",
            timeout, params={"search": query, "per_page": 20},
        )
        try:
            candidates = response.json()
        except ValueError as exc:
            raise ProviderError("invalid search response") from exc
        if not isinstance(candidates, list):
            raise ProviderError("unexpected search response")
        for candidate in candidates:
            if not isinstance(candidate, dict) or not candidate.get("id"):
                continue
            url = _allowed_url(candidate.get("url", ""), provider["base"], (urlsplit(provider["base"]).hostname or "",))
            if not url:
                continue
            score = candidate_score(scene, candidate.get("title", ""), url)
            if score:
                best.append({"candidate": candidate, "url": url, "match": score})
        if best:
            break
    best.sort(key=lambda item: item["match"]["score"], reverse=True)
    return best


def _search_eporner(session: requests.Session, scene: dict[str, Any], timeout: int) -> list[dict[str, Any]]:
    provider = PROVIDERS["eporner"]
    best = []
    for query in title_queries(str(scene.get("title") or "")):
        response = _get(
            session, provider["base"] + "/api/v2/video/search/", timeout,
            params={
                "query": query, "per_page": 10, "page": 1,
                "thumbsize": "big", "order": "top-weekly", "gay": 0, "lq": 1,
            },
        )
        try:
            payload = response.json()
        except ValueError as exc:
            raise ProviderError("invalid search response") from exc
        candidates = payload.get("videos") if isinstance(payload, dict) else None
        if not isinstance(candidates, list):
            raise ProviderError("unexpected search response")
        for candidate in candidates:
            if not isinstance(candidate, dict):
                continue
            length = candidate.get("length_sec")
            if isinstance(length, (int, float)) and length < 120:
                continue
            video_id = str(candidate.get("id") or "")
            embed = _allowed_url(candidate.get("embed", ""), provider["base"], provider["frame_hosts"])
            if not embed and re.fullmatch(r"[A-Za-z0-9]+", video_id):
                embed = provider["base"] + "/embed/" + video_id + "/"
            page_url = _allowed_url(candidate.get("url", ""), provider["base"], provider["frame_hosts"])
            if not embed:
                continue
            score = candidate_score(scene, candidate.get("title", ""), page_url or embed)
            if score:
                best.append({"candidate": candidate, "url": embed, "page_url": page_url, "match": score})
        if best:
            break
    best.sort(key=lambda item: item["match"]["score"], reverse=True)
    return best


def _resolve_pornmz(session: requests.Session, scene: dict[str, Any], match: dict[str, Any], timeout: int) -> Optional[dict[str, Any]]:
    provider = PROVIDERS["pornmz"]
    page = _get(session, match["url"], timeout)
    frames = extract_iframe_urls(page.text, provider["base"], provider["frame_hosts"])
    for frame in frames:
        player = _get(session, frame, timeout)
        media = extract_hls_url(player.text, frame, provider["media_hosts"])
        if media and _hls_playable(session, media, timeout):
            return {
                "key": "pornmz", "label": "PornMz", "kind": "hls", "url": media,
                "page_url": match["url"], "matched_title": html.unescape(str(match["candidate"].get("title") or "")),
            }
    return None


def _resolve_fxpornhd(session: requests.Session, scene: dict[str, Any], match: dict[str, Any], timeout: int) -> Optional[dict[str, Any]]:
    provider = PROVIDERS["fxpornhd"]
    page = _get(session, match["url"], timeout)
    for frame in extract_iframe_urls(page.text, provider["base"], provider["frame_hosts"]):
        if _frame_embeddable(session, frame, timeout):
            return {
                "key": "fxpornhd", "label": "FXPornHD", "kind": "iframe", "url": frame,
                "page_url": match["url"], "matched_title": html.unescape(str(match["candidate"].get("title") or "")),
            }
    return None


def _resolve_eporner(session: requests.Session, scene: dict[str, Any], match: dict[str, Any], timeout: int) -> Optional[dict[str, Any]]:
    if _frame_embeddable(session, match["url"], timeout):
        return {
            "key": "eporner", "label": "Eporner", "kind": "iframe", "url": match["url"],
            "page_url": match.get("page_url") or match["url"],
            "matched_title": html.unescape(str(match["candidate"].get("title") or "")),
        }
    return None


SEARCHERS = {"eporner": _search_eporner}
RESOLVERS = {"pornmz": _resolve_pornmz, "fxpornhd": _resolve_fxpornhd, "eporner": _resolve_eporner}


def _resolve_provider(key: str, scene: dict[str, Any], proxy: str, timeout: int) -> tuple[str, Optional[dict[str, Any]], str]:
    session = _session(proxy)
    try:
        searcher = SEARCHERS.get(key)
        matches = searcher(session, scene, timeout) if searcher else _search_provider(session, key, scene, timeout)
        for match in matches:
            source = RESOLVERS[key](session, scene, match, timeout)
            if source:
                return key, source, ""
        return key, None, "no playable match" if matches else "no match"
    except Exception as exc:
        return key, None, (type(exc).__name__ + ": " + str(exc))[:300]


def _resolve_group(keys: tuple[str, ...], scene: dict[str, Any], proxy: str, timeout: int) -> tuple[list[dict[str, Any]], list[dict[str, str]]]:
    sources = []
    errors = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, len(keys))) as pool:
        futures = [pool.submit(_resolve_provider, key, scene, proxy, timeout) for key in keys]
        for future in concurrent.futures.as_completed(futures):
            key, source, error = future.result()
            if source:
                sources.append(source)
            elif error:
                errors.append({"provider": key, "error": error})
    return sources, errors


def resolve(scene: dict[str, Any], proxy: str = "", timeout: int = 15) -> dict[str, Any]:
    if not normalize_title(scene.get("title")):
        return {"sources": [], "errors": [{"provider": "all", "error": "scene has no title"}]}
    sources, errors = _resolve_group(PRIMARY_PROVIDERS, scene, proxy, timeout)
    if not sources:
        fallback_sources, fallback_errors = _resolve_group(FALLBACK_PROVIDERS, scene, proxy, timeout)
        sources.extend(fallback_sources)
        errors.extend(fallback_errors)
    order = {key: index for index, key in enumerate(PROVIDERS)}
    sources.sort(key=lambda source: order.get(source["key"], 99))
    return {"sources": sources, "errors": errors}
