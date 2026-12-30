#!/usr/bin/env python3
"""Resolve MissAV playback without executing page JavaScript.

MissAV requires a Cloudflare-cleared browser for its search/detail pages.  The
resolved Surrit HLS media is played directly by the client browser; media bytes
are never relayed through the Stash host.
"""

from __future__ import annotations

import ast
import html as html_module
import re
import unicodedata
from dataclasses import dataclass
from html.parser import HTMLParser
from typing import Any
from urllib.parse import quote, urljoin, urlsplit

import requests
import stash115_config


MISSAV_ORIGIN = "https://missav.live"
DEFAULT_FLARESOLVERR_URL = ""
USER_AGENT_FALLBACK = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36"
)
SUFFIX_RE = re.compile(r"(?<![A-Za-z0-9])(\d{6,8}[-_]\d{2,4})$", re.I)
PACKER_RE = re.compile(
    r"eval\(function\(p,a,c,k,e,d\)\{.*?\}\("
    r"'((?:\\.|[^'\\])*)',(\d+),(\d+),'((?:\\.|[^'\\])*)'"
    r"\.split\('\|'\),0,\{\}\)\)",
    re.S,
)
ASSIGNMENT_RE = re.compile(
    r"(?:\b(?:const|let|var)\s+)?\b(source|source842|source1280)\s*=\s*"
    r"(['\"])(https://[^'\"]+)\2",
    re.I,
)


class MissavPlaybackError(RuntimeError):
    pass


@dataclass(frozen=True)
class SearchResult:
    page_url: str
    dvd_id: str


@dataclass(frozen=True)
class Playback:
    code: str
    dvd_id: str
    page_url: str
    title: str
    poster_url: str
    master_url: str


class _PageParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.anchors: list[SearchResult] = []
        self.meta: dict[str, str] = {}

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = {key.lower(): value or "" for key, value in attrs}
        if tag.lower() == "a":
            href = values.get("href", "")
            dvd_id = html_module.unescape(values.get("alt", "")).strip()
            if href and dvd_id:
                self.anchors.append(SearchResult(href, dvd_id))
        elif tag.lower() == "meta":
            key = values.get("property") or values.get("name")
            if key and key.startswith("og:"):
                self.meta[key] = html_module.unescape(values.get("content", "")).strip()


def _compact_code(value: Any) -> str:
    text = unicodedata.normalize("NFKC", str(value or "")).casefold()
    return re.sub(r"[^a-z0-9]+", "", text)


def search_terms(code: Any) -> list[str]:
    """Return bounded MissAV search terms, preferring a date/series suffix."""
    text = re.sub(r"\s+", " ", str(code or "")).strip()
    if not text:
        return []
    terms: list[str] = []
    match = SUFFIX_RE.search(text)
    if match and _compact_code(match.group(1)) != _compact_code(text):
        terms.append(match.group(1))
    if text.casefold() not in {value.casefold() for value in terms}:
        terms.append(text)
    return terms[:2]


def search_url(term: str) -> str:
    return MISSAV_ORIGIN + "/search/" + quote(str(term or ""), safe="")


def _result_url(value: str) -> str:
    parsed = urlsplit(str(value or "").strip())
    if (
        parsed.scheme != "https" or parsed.hostname != "missav.live"
        or parsed.username or parsed.password
    ):
        return ""
    if not re.fullmatch(r"/(?:dm\d+/)?[A-Za-z0-9._-]+/?", parsed.path):
        return ""
    return MISSAV_ORIGIN + parsed.path.rstrip("/")


def parse_search_results(html: str) -> list[SearchResult]:
    parser = _PageParser()
    parser.feed(html or "")
    results: list[SearchResult] = []
    seen: set[tuple[str, str]] = set()
    for row in parser.anchors:
        page_url = _result_url(row.page_url)
        dvd_id = re.sub(r"\s+", " ", row.dvd_id).strip()
        key = (page_url, dvd_id.casefold())
        if page_url and dvd_id and key not in seen:
            seen.add(key)
            results.append(SearchResult(page_url, dvd_id))
    return results


def select_search_result(code: str, results: list[SearchResult]) -> SearchResult:
    """Select an exact code/suffix match and reject unrelated fuzzy cards."""
    full = _compact_code(code)
    suffix_match = SUFFIX_RE.search(str(code or ""))
    suffix = _compact_code(suffix_match.group(1)) if suffix_match else ""
    ranked: list[tuple[int, int, SearchResult]] = []
    for index, result in enumerate(results):
        candidate = _compact_code(result.dvd_id)
        if not candidate:
            continue
        score = 0
        if full and candidate == full:
            score = 1000
        elif suffix and candidate.endswith(suffix):
            # A vendor-prefixed release is a stronger identity match than a
            # bare date-series card while both still refer to the same code.
            score = 850 if candidate != suffix else 700
        if score:
            ranked.append((score, -index, result))
    if not ranked:
        raise MissavPlaybackError("MissAV 没有与番号精确匹配的影片")
    ranked.sort(reverse=True)
    return ranked[0][2]


def _js_string(value: str) -> str:
    try:
        decoded = ast.literal_eval("'" + value + "'")
    except (SyntaxError, ValueError) as exc:
        raise MissavPlaybackError("MissAV 播放脚本字符串无效") from exc
    if not isinstance(decoded, str):
        raise MissavPlaybackError("MissAV 播放脚本字符串无效")
    return decoded


def _base36(value: int) -> str:
    alphabet = "0123456789abcdefghijklmnopqrstuvwxyz"
    output = ""
    while True:
        output = alphabet[value % 36] + output
        value //= 36
        if value == 0:
            return output


def _unpack(payload: str, base: int, count: int, words: str) -> str:
    if base < 2 or base > 36 or count < 1 or count > 1000:
        raise MissavPlaybackError("MissAV 播放脚本编码参数无效")
    text = _js_string(payload)
    dictionary = [_js_string(word) for word in words.split("|")]
    for index in range(count - 1, -1, -1):
        if index >= len(dictionary) or not dictionary[index]:
            continue
        token = _base36(index)
        text = re.sub(r"\b" + re.escape(token) + r"\b", dictionary[index], text)
    return text


def safe_master_url(value: str) -> str:
    parsed = urlsplit(str(value or "").strip())
    if (
        parsed.scheme != "https" or parsed.hostname != "c.surrit.com"
        or parsed.username or parsed.password or not parsed.path.endswith(".m3u8")
    ):
        return ""
    if not re.fullmatch(r"/[A-Za-z0-9-]+/(?:playlist|[^/]+/video)\.m3u8", parsed.path):
        return ""
    return parsed.geturl()


def extract_streams(html: str) -> dict[str, str]:
    """Decode MissAV's deterministic packer and return validated stream names."""
    for match in PACKER_RE.finditer(html or ""):
        try:
            decoded = _unpack(match.group(1), int(match.group(2)), int(match.group(3)), match.group(4))
        except MissavPlaybackError:
            continue
        values: dict[str, str] = {}
        for assignment in ASSIGNMENT_RE.finditer(decoded):
            stream_url = safe_master_url(assignment.group(3))
            if stream_url:
                values[assignment.group(1).casefold()] = stream_url
        if values:
            return values
    raise MissavPlaybackError("MissAV 详情页没有可识别的 HLS 播放地址")


def parse_meta(html: str) -> dict[str, str]:
    parser = _PageParser()
    parser.feed(html or "")
    return parser.meta


def parse_qualities(manifest: str, master_url: str) -> tuple[dict[str, Any], ...]:
    lines = [line.strip() for line in str(manifest or "").splitlines()]
    qualities: list[dict[str, Any]] = []
    for index, line in enumerate(lines):
        if not line.startswith("#EXT-X-STREAM-INF:"):
            continue
        attrs = line.split(":", 1)[1]
        resolution = re.search(r"(?:^|,)RESOLUTION=(\d+)x(\d+)(?:,|$)", attrs, re.I)
        bitrate = re.search(r"(?:^|,)BANDWIDTH=(\d+)(?:,|$)", attrs, re.I)
        uri = ""
        for candidate in lines[index + 1:]:
            if candidate and not candidate.startswith("#"):
                uri = urljoin(master_url, candidate)
                break
        if not uri or not safe_master_url(uri):
            continue
        qualities.append({
            "width": int(resolution.group(1)) if resolution else 0,
            "height": int(resolution.group(2)) if resolution else 0,
            "bitrate": int(bitrate.group(1)) if bitrate else 0,
            "url": uri,
        })
    return tuple(qualities)


def _resolve_flare_url(url: str) -> str:
    resolved = (url or stash115_config.get_config()["network"]["flaresolverr_url"] or "").strip()
    if not resolved:
        raise MissavPlaybackError("未配置 FlareSolverr 地址，请在系统设置中配置 FlareSolverr URL")
    return resolved


def _resolve_proxy_url() -> str:
    try:
        return str((stash115_config.get_config().get("network") or {}).get("proxy_url") or "").strip()
    except Exception:
        return ""


def _flare_session_command(flaresolverr_url: str, command: str, timeout: int,
                           session_id: str = "") -> str:
    flaresolverr_url = _resolve_flare_url(flaresolverr_url)
    body = {"cmd": command}
    if session_id:
        body["session"] = session_id
    if command == "sessions.create":
        proxy_url = _resolve_proxy_url()
        if proxy_url:
            body["proxy"] = {"url": proxy_url}
    try:
        response = requests.post(flaresolverr_url, json=body, timeout=timeout + 20)
        payload = response.json()
    except (requests.RequestException, ValueError) as exc:
        raise MissavPlaybackError("FlareSolverr 会话操作失败: " + str(exc)) from exc
    if payload.get("status") != "ok":
        raise MissavPlaybackError(
            "FlareSolverr 会话操作失败: " + str(payload.get("message") or payload.get("status"))[:500]
        )
    return str(payload.get("session") or session_id)


def _flare_get(page_url: str, flaresolverr_url: str, timeout: int,
               session_id: str = "") -> tuple[str, list[tuple[str, str]], str]:
    flaresolverr_url = _resolve_flare_url(flaresolverr_url)
    body = {"cmd": "request.get", "url": page_url, "maxTimeout": max(10, timeout) * 1000}
    if session_id:
        body["session"] = session_id
    else:
        proxy_url = _resolve_proxy_url()
        if proxy_url:
            body["proxy"] = {"url": proxy_url}
    try:
        response = requests.post(
            flaresolverr_url,
            json=body,
            timeout=timeout + 20,
        )
    except requests.RequestException as exc:
        raise MissavPlaybackError("FlareSolverr 请求失败: " + str(exc)) from exc
    try:
        payload = response.json()
    except ValueError as exc:
        raise MissavPlaybackError("FlareSolverr 返回格式无效") from exc
    solution = payload.get("solution") if isinstance(payload, dict) else None
    status = payload.get("status") if isinstance(payload, dict) else ""
    if status != "ok" or not isinstance(solution, dict) or int(solution.get("status") or 0) != 200:
        message = payload.get("message") if isinstance(payload, dict) else ""
        raise MissavPlaybackError("MissAV 页面获取失败: " + str(message or status or "unknown")[:500])
    page_html = solution.get("response")
    if not isinstance(page_html, str) or not page_html.strip():
        raise MissavPlaybackError("MissAV 页面内容为空")
    cookies = []
    for cookie in solution.get("cookies") or []:
        if not isinstance(cookie, dict) or not cookie.get("name"):
            continue
        cookies.append((str(cookie["name"]), str(cookie.get("value") or "")))
    user_agent = str(solution.get("userAgent") or USER_AGENT_FALLBACK)
    return page_html, cookies, user_agent


def _flare_get_with_retry(page_url: str, flaresolverr_url: str, timeout: int,
                          session_id: str) -> tuple[str, list[tuple[str, str]], str]:
    for attempt in range(2):
        try:
            return _flare_get(page_url, flaresolverr_url, timeout, session_id)
        except MissavPlaybackError:
            if attempt:
                raise
    raise MissavPlaybackError("MissAV 页面获取失败")


def resolve(code: str, flaresolverr_url: str = "", timeout: int = 60) -> Playback:
    """Resolve a MissAV code without fetching any media from the Stash host."""
    terms = search_terms(code)
    if not terms:
        raise MissavPlaybackError("影片没有可用于 MissAV 搜索的番号")
    flaresolverr_url = flaresolverr_url or DEFAULT_FLARESOLVERR_URL
    session_id = _flare_session_command(flaresolverr_url, "sessions.create", timeout)
    selected: SearchResult | None = None
    try:
        for term in terms:
            page_html, _, _ = _flare_get_with_retry(
                search_url(term), flaresolverr_url, timeout, session_id,
            )
            try:
                selected = select_search_result(str(code), parse_search_results(page_html))
                break
            except MissavPlaybackError:
                continue
        if selected is None:
            raise MissavPlaybackError("MissAV 没有与番号精确匹配的影片")

        detail_html, _, _ = _flare_get_with_retry(
            selected.page_url, flaresolverr_url, timeout, session_id,
        )
        streams = extract_streams(detail_html)
        master_url = streams.get("source") or streams.get("source1280") or streams.get("source842")
        if not master_url:
            raise MissavPlaybackError("MissAV 详情页没有 HLS 主播放列表")
        meta = parse_meta(detail_html)
        poster_url = str(meta.get("og:image") or "")
        if poster_url and urlsplit(poster_url).hostname != "d.surrit.com":
            poster_url = ""
        playback = Playback(
            code=str(code), dvd_id=selected.dvd_id, page_url=selected.page_url,
            title=str(meta.get("og:title") or selected.dvd_id), poster_url=poster_url,
            master_url=master_url,
        )
    finally:
        try:
            _flare_session_command(flaresolverr_url, "sessions.destroy", timeout, session_id)
        except MissavPlaybackError:
            pass
    return playback
