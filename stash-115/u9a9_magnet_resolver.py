#!/usr/bin/env python3
"""Resolve exact Japanese codes through the U9A9 search result table."""

from __future__ import annotations

import os
import re
import threading
import time
from typing import Any, Optional
from urllib.parse import urljoin

import requests
import stash115_config

from jav123av_metadata import document
from sukebei_magnet_resolver import exact_match, info_hash, search_aliases, size_mb


def current_base_url() -> str:
    return stash115_config.get_config()["sources"]["u9a9_base_url"]

BASE_URL = "https://u9a9.com/"
CATEGORIES = {"censored", "uncensored", "FC2"}


def decimal_size_mb(value: str) -> int:
    match = re.search(r"([\d.]+)\s*(TiB|GiB|MiB|KiB|TB|GB|MB|KB|B)", value or "", re.I)
    if not match:
        return 0
    number = float(match.group(1))
    factor = {
        "tib": 1024 ** 2, "gib": 1024, "mib": 1, "kib": 1 / 1024, "b": 1 / 1048576,
        "tb": 1024 ** 2, "gb": 1024, "mb": 1, "kb": 1 / 1024,
    }
    return int(number * factor[match.group(2).lower()])


def candidate(
    title: str,
    url: str,
    magnet: str,
    size: str = "",
    published: str = "",
    torrent: str = "",
) -> dict[str, Any]:
    hash_value = info_hash(magnet)
    title = title or hash_value
    safe_url = stash115_config.sanitize_http_url(url)
    safe_torrent = stash115_config.sanitize_http_url(torrent)
    resolution = 0
    match = re.search(r"(?<!\d)(2160|1080|720|480)p?(?!\d)", title, re.I)
    if match:
        resolution = int(match.group(1))
    return {
        "source": "u9a9",
        "name": title,
        "url": safe_url,
        "magnet": magnet,
        "torrent": safe_torrent,
        "info_hash": hash_value,
        "size": size,
        "size_mb": size_mb(size) or decimal_size_mb(size),
        "published": published,
        "category": "Video",
        "meta": "U9A9",
        "res": resolution,
        "files": 0,
        "sub": bool(re.search(r"中字|中文字幕|字幕|汉化|漢化|\bCHS\b|\bCHT\b", title, re.I)),
    }


def parse_search(text: str, base_url: str = BASE_URL) -> list[dict[str, Any]]:
    """Parse U9A9 result rows.  Magnet links are present on the search page."""
    root = document(text)
    result = []
    for row in root.find_all("tr", "default"):
        detail = None
        magnet = ""
        torrent = ""
        for anchor in row.find_all("a"):
            href = anchor.attrs.get("href", "")
            if href.startswith("magnet:"):
                magnet = href
            elif href.endswith(".torrent") and not torrent:
                torrent = href
            elif "/view/" in href and not detail:
                detail = anchor
        if detail is None or not magnet or not info_hash(magnet):
            continue
        cells = row.find_all("td")
        title = detail.attrs.get("title") or detail.text()
        result.append(candidate(
            title=title.strip(),
            url=urljoin(base_url, detail.attrs.get("href", "")),
            magnet=magnet,
            size=cells[3].text() if len(cells) > 3 else "",
            published=cells[4].text() if len(cells) > 4 else "",
            torrent=urljoin(base_url, torrent) if torrent else "",
        ))
    return result


def rank(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    unique = {}
    for row in rows:
        key = row.get("info_hash") or row.get("magnet")
        if key and key not in unique:
            unique[key] = row
    return sorted(
        unique.values(),
        key=lambda row: (row.get("res", 0), row.get("size_mb", 0), row.get("published", "")),
        reverse=True,
    )


class U9A9Client:
    def __init__(self, proxy: Optional[str] = None, timeout: int = 45, interval: float = 1.5) -> None:
        cfg = stash115_config.get_config()
        self.proxy = cfg["network"]["proxy_url"] if proxy is None else proxy
        self.base_url = cfg["sources"]["u9a9_base_url"]
        self.timeout = timeout
        self.interval = max(0.2, interval)
        self.session = requests.Session()
        self.session.trust_env = False
        if self.proxy:
            self.session.proxies = {"http": self.proxy, "https": self.proxy}
        self.session.headers.update({"User-Agent": "stash-japanese-index/1.0"})
        self.lock = threading.Lock()
        self.next_request = 0.0
        self.cache: dict[str, tuple[float, list[dict[str, Any]]]] = {}

    def close(self) -> None:
        self.session.close()

    def _wait(self) -> None:
        with self.lock:
            now = time.monotonic()
            delay = max(0.0, self.next_request - now)
            self.next_request = max(now, self.next_request) + self.interval
        if delay:
            time.sleep(delay)

    def get(self, alias: str) -> requests.Response:
        last_error: Optional[Exception] = None
        for attempt in range(3):
            self._wait()
            try:
                response = self.session.get(
                    self.base_url, params={"type": "2", "search": alias},
                    timeout=(10, self.timeout),
                )
                if response.status_code >= 500:
                    raise requests.HTTPError(
                        f"{response.status_code} Server Error", response=response
                    )
                response.raise_for_status()
                return response
            except (requests.Timeout, requests.ConnectionError) as exc:
                last_error = exc
            except requests.HTTPError as exc:
                if exc.response is None or exc.response.status_code < 500:
                    raise
                last_error = exc
            if attempt < 2:
                time.sleep(2 * (attempt + 1))
        assert last_error is not None
        raise last_error

    def search(self, alias: str) -> list[dict[str, Any]]:
        now = time.monotonic()
        cached = self.cache.get(alias)
        if cached and cached[0] > now:
            return cached[1]
        response = self.get(alias)
        rows = parse_search(response.text, self.base_url)
        self.cache[alias] = (now + 900, rows)
        return rows


_default_client = None
_default_key = None
_default_lock = threading.Lock()


def default_client() -> U9A9Client:
    global _default_client, _default_key
    cfg = stash115_config.get_config()
    key = (cfg["network"]["proxy_url"], cfg["sources"]["u9a9_base_url"])
    with _default_lock:
        if _default_client is None or _default_key != key:
            if _default_client is not None:
                try:
                    _default_client.close()
                except Exception:
                    pass
            _default_client = U9A9Client(proxy=key[0])
            _default_key = key
        return _default_client


def resolve(record: dict[str, Any], client: Optional[U9A9Client] = None) -> dict[str, Any]:
    if str(record.get("category") or "") not in CATEGORIES:
        raise ValueError("U9A9 Japanese resolver requires censored, uncensored, or FC2")
    aliases = search_aliases(record)
    if not aliases:
        raise ValueError("U9A9 resolver requires a searchable code")
    client = client or default_client()
    source_results = []
    errors = []
    for alias in aliases:
        try:
            rows = client.search(alias)
        except Exception as exc:
            errors.append(alias + ": " + str(exc))
            source_results.append({
                "source": "u9a9", "query": alias, "status": "error",
                "message": str(exc)[:500], "raw_count": 0, "matched_count": 0,
            })
            continue
        matched = [row for row in rows if exact_match(row.get("name", ""), record)]
        ranked = rank(matched)
        source_results.append({
            "source": "u9a9", "query": alias,
            "status": "hit" if ranked else "empty",
            "raw_count": len(rows), "matched_count": len(matched),
        })
        if ranked:
            return {
                **record, "source": "u9a9", "candidates": ranked,
                "source_results": source_results, "detail_status": "ready", "detail_error": "",
            }
    return {
        **record, "source": "u9a9", "candidates": [], "source_results": source_results,
        "detail_status": "source_error" if errors and not any(
            row["status"] != "error" for row in source_results
        ) else "no_magnet",
        "detail_error": "; ".join(errors)[:1500],
    }
