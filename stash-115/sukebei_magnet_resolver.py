#!/usr/bin/env python3
"""Resolve exact Japanese codes through Sukebei RSS with HTML fallback."""

from __future__ import annotations

import os
import re
import threading
import time
import xml.etree.ElementTree as ET
from typing import Any, Optional
from urllib.parse import quote

import requests
import stash115_config

from jav123av_metadata import document


BASE_URL = "https://sukebei.nyaa.si/"
CATEGORIES = {"censored", "uncensored", "FC2"}


def size_mb(value: str) -> int:
    match = re.search(r"([\d.]+)\s*(TiB|GiB|MiB|KiB|B)", value or "", re.I)
    if not match:
        return 0
    number = float(match.group(1))
    factor = {"tib": 1024 ** 2, "gib": 1024, "mib": 1, "kib": 1 / 1024, "b": 1 / 1048576}
    return int(number * factor[match.group(2).lower()])


def integer(value: Any) -> int:
    try:
        return int(str(value or "0").replace(",", "").strip())
    except (TypeError, ValueError):
        return 0


def info_hash(value: str) -> str:
    text = value or ""
    match = re.search(r"(?:urn:btih:)?([A-Fa-f0-9]{40}|[A-Z2-7a-z2-7]{32})(?:&|$)", text)
    return match.group(1).lower() if match else ""


def magnet_for(hash_value: str, title: str) -> str:
    normalized = info_hash(hash_value)
    if not normalized:
        return ""
    return "magnet:?xt=urn:btih:" + normalized + "&dn=" + quote(title or normalized)


def fc2_number(value: str) -> str:
    match = re.search(r"(?<![A-Z0-9])FC2[\s_-]*(?:PPV[\s_-]*)?(\d{1,9})(?!\d)", value or "", re.I)
    return match.group(1) if match else ""


def code_core(code: str) -> str:
    match = re.search(r"(?<![A-Za-z0-9])(\d{4,8}[-_]\d{2,8})(?![A-Za-z0-9])", code or "")
    return match.group(1) if match else ""


def search_aliases(record: dict[str, Any]) -> list[str]:
    code = str(record.get("code") or "").strip()
    if not code:
        return []
    if str(record.get("category") or "") == "FC2" or fc2_number(code):
        number = fc2_number(code)
        if not number:
            return []
        aliases = ["FC2-PPV-" + number, "FC2-" + number]
        if len(number) >= 5:
            aliases.append(number)
        return aliases
    core = code_core(code)
    aliases = [core, code] if core and core != code else [code]
    return aliases


def exact_match(title: str, record: dict[str, Any]) -> bool:
    code = str(record.get("code") or "").strip()
    if not code:
        return False
    expected_fc2 = fc2_number(code) if str(record.get("category") or "") == "FC2" or fc2_number(code) else ""
    if expected_fc2:
        return fc2_number(title) == expected_fc2
    core = code_core(code)
    needle = core or code
    if core:
        # Date-code suffixes identify different makers; never normalize _ to -.
        pattern = re.escape(needle)
    else:
        parts = re.split(r"[-_\s]+", needle)
        pattern = r"[-_\s]?".join(re.escape(part) for part in parts if part)
    return bool(re.search(r"(?<![A-Za-z0-9])" + pattern + r"(?![A-Za-z0-9])", title or "", re.I))


def candidate(
    title: str,
    url: str,
    hash_value: str = "",
    magnet: str = "",
    size: str = "",
    seeders: Any = 0,
    leechers: Any = 0,
    downloads: Any = 0,
    published: str = "",
    category_name: str = "",
) -> dict[str, Any]:
    hash_value = info_hash(hash_value or magnet)
    magnet = magnet if info_hash(magnet) else magnet_for(hash_value, title)
    title = title or hash_value
    safe_url = stash115_config.sanitize_http_url(url)
    resolution = 0
    match = re.search(r"(?<!\d)(2160|1080|720|480)p?(?!\d)", title, re.I)
    if match:
        resolution = int(match.group(1))
    return {
        "source": "sukebei", "name": title, "url": safe_url, "magnet": magnet,
        "info_hash": hash_value, "size": size, "size_mb": size_mb(size),
        "seeders": integer(seeders), "leechers": integer(leechers),
        "downloads": integer(downloads), "published": published,
        "category": category_name, "meta": f"做种 {integer(seeders)}",
        "res": resolution, "files": 0,
        "sub": bool(re.search(r"中字|中文字幕|字幕|汉化|漢化|\bCHS\b|\bCHT\b", title, re.I)),
    }


def parse_rss(text: str) -> list[dict[str, Any]]:
    root = ET.fromstring(text)
    if root.tag.lower() != "rss":
        raise ValueError("Sukebei response is not RSS")
    result = []
    for item in root.findall("./channel/item"):
        def field(name: str) -> str:
            for child in item:
                if child.tag.split("}")[-1] == name:
                    return (child.text or "").strip()
            return ""

        title = field("title")
        url = (
            stash115_config.sanitize_http_url(field("guid"))
            or stash115_config.sanitize_http_url(field("link"))
        )
        row = candidate(
            title, url, hash_value=field("infoHash"), size=field("size"),
            seeders=field("seeders"), leechers=field("leechers"),
            downloads=field("downloads"), published=field("pubDate"),
            category_name=field("category"),
        )
        if row["info_hash"] and row["url"]:
            result.append(row)
    return result


def parse_html(text: str) -> list[dict[str, Any]]:
    root = document(text)
    result = []
    for row in root.find_all("tr"):
        link = None
        for anchor in row.find_all("a"):
            if anchor.attrs.get("href", "").startswith("/view/"):
                link = anchor
                break
        if not link:
            continue
        title = link.attrs.get("title") or link.text()
        cells = row.find_all("td")
        magnet = ""
        for anchor in row.find_all("a"):
            href = anchor.attrs.get("href", "")
            if href.startswith("magnet:"):
                magnet = href
                break
        item = candidate(
            title, BASE_URL.rstrip("/") + link.attrs["href"], magnet=magnet,
            size=cells[3].text() if len(cells) > 3 else "",
            published=cells[4].text() if len(cells) > 4 else "",
            seeders=cells[5].text() if len(cells) > 5 else 0,
            leechers=cells[6].text() if len(cells) > 6 else 0,
            downloads=cells[7].text() if len(cells) > 7 else 0,
        )
        if title:
            result.append(item)
    return result


def parse_detail_magnet(text: str) -> str:
    root = document(text)
    for anchor in root.find_all("a"):
        href = anchor.attrs.get("href", "")
        if info_hash(href):
            return href
    return ""


class SukebeiClient:
    def __init__(self, proxy: Optional[str] = None, timeout: int = 40, interval: float = 3.0) -> None:
        self.proxy = stash115_config.get_config()["network"]["proxy_url"] if proxy is None else proxy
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

    def get(self, url: str, params: Optional[dict[str, str]] = None) -> requests.Response:
        self._wait()
        response = self.session.get(url, params=params, timeout=self.timeout)
        response.raise_for_status()
        return response

    def search(self, alias: str) -> list[dict[str, Any]]:
        now = time.monotonic()
        cached = self.cache.get(alias)
        if cached and cached[0] > now:
            return cached[1]
        errors = []
        try:
            response = self.get(BASE_URL, params={"page": "rss", "q": alias, "c": "0_0", "f": "0"})
            rows = parse_rss(response.text)
            self.cache[alias] = (now + 900, rows)
            return rows
        except (requests.RequestException, ET.ParseError, ValueError) as exc:
            errors.append("RSS: " + str(exc))
        try:
            response = self.get(BASE_URL, params={"f": "0", "c": "0_0", "q": alias})
            rows = parse_html(response.text)
            self.cache[alias] = (now + 900, rows)
            return rows
        except (requests.RequestException, ValueError) as exc:
            errors.append("HTML: " + str(exc))
        raise RuntimeError("; ".join(errors)[:1000])

    def hydrate(self, row: dict[str, Any]) -> dict[str, Any]:
        if info_hash(row.get("magnet", "")):
            return row
        detail_url = stash115_config.sanitize_http_url(row.get("url"))
        if not detail_url:
            raise ValueError("Sukebei detail URL must use HTTP(S)")
        response = self.get(detail_url)
        magnet = parse_detail_magnet(response.text)
        if not magnet:
            raise ValueError("Sukebei detail has no magnet")
        row["magnet"] = magnet
        row["info_hash"] = info_hash(magnet)
        return row


_default_client = None
_default_proxy = None
_default_lock = threading.Lock()


def default_client() -> SukebeiClient:
    global _default_client, _default_proxy
    proxy = stash115_config.get_config()["network"]["proxy_url"]
    with _default_lock:
        if _default_client is None or _default_proxy != proxy:
            if _default_client is not None:
                try:
                    _default_client.close()
                except Exception:
                    pass
            _default_client = SukebeiClient(proxy=proxy)
            _default_proxy = proxy
        return _default_client


def rank(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    unique = {}
    for row in rows:
        key = row.get("info_hash") or row.get("magnet")
        if key and key not in unique:
            unique[key] = row
    return sorted(
        unique.values(),
        key=lambda row: (row.get("seeders", 0), row.get("res", 0), row.get("downloads", 0), row.get("size_mb", 0)),
        reverse=True,
    )


def resolve(record: dict[str, Any], client: Optional[SukebeiClient] = None) -> dict[str, Any]:
    if str(record.get("category") or "") not in CATEGORIES:
        raise ValueError("Sukebei Japanese resolver requires censored, uncensored, or FC2")
    aliases = search_aliases(record)
    if not aliases:
        raise ValueError("Sukebei resolver requires a searchable code")
    client = client or default_client()
    results = []
    errors = []
    for alias in aliases:
        try:
            rows = client.search(alias)
        except Exception as exc:
            errors.append(alias + ": " + str(exc))
            results.append({"query": alias, "status": "error", "message": str(exc)[:500], "raw_count": 0})
            continue
        matched = [row for row in rows if exact_match(row.get("name", ""), record)]
        hydrated = []
        for row in matched[:20]:
            try:
                hydrated.append(client.hydrate(row))
            except Exception as exc:
                errors.append(row.get("url", alias) + ": " + str(exc))
        ranked = rank(hydrated)
        results.append({
            "query": alias, "status": "hit" if ranked else "empty",
            "raw_count": len(rows), "matched_count": len(matched),
        })
        if ranked:
            return {
                **record, "source": "sukebei", "candidates": ranked,
                "source_results": results, "detail_status": "ready", "detail_error": "",
            }
    return {
        **record, "source": "sukebei", "candidates": [], "source_results": results,
        "detail_status": "source_error" if errors and not any(row["status"] != "error" for row in results) else "no_magnet",
        "detail_error": "; ".join(errors)[:1500],
    }
