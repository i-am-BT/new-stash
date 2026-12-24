#!/usr/bin/env python3
"""Bounded 123av list/detail metadata parsing with FC2-safe classification."""

from __future__ import annotations

import os
import re
import threading
import time
from html.parser import HTMLParser
from typing import Any, Optional
from urllib.parse import urljoin

import requests
import stash115_config


BASE_URL = "https://123av.com"
CATEGORY_PATHS = {
    "censored": "/cn/censored",
    "uncensored": "/cn/uncensored",
    "FC2": "/cn/makers/fc2",
}
VOID_TAGS = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}


class Node:
    def __init__(self, tag: str, attrs: Optional[dict[str, str]] = None, parent: Any = None) -> None:
        self.tag = tag
        self.attrs = attrs or {}
        self.parent = parent
        self.children: list[Any] = []

    def text(self) -> str:
        parts = []

        def walk(node):
            if isinstance(node, str):
                parts.append(node)
            elif node.tag not in {"script", "style"}:
                for child in node.children:
                    walk(child)

        walk(self)
        return re.sub(r"\s+", " ", " ".join(parts)).strip()

    def find_all(self, tag: str = "", class_name: str = "") -> list[Any]:
        found = []

        def walk(node):
            if isinstance(node, str):
                return
            if (not tag or node.tag == tag) and (not class_name or class_name in node.attrs.get("class", "").split()):
                found.append(node)
            for child in node.children:
                walk(child)

        walk(self)
        return found

    def first(self, tag: str = "", class_name: str = "") -> Any:
        rows = self.find_all(tag, class_name)
        return rows[0] if rows else None


class Tree(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.root = Node("document")
        self.current = self.root

    def handle_starttag(self, tag: str, attrs: list[tuple[str, Optional[str]]]) -> None:
        node = Node(tag.lower(), {key: value or "" for key, value in attrs}, self.current)
        self.current.children.append(node)
        if tag.lower() not in VOID_TAGS:
            self.current = node

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, Optional[str]]]) -> None:
        self.handle_starttag(tag, attrs)
        if tag.lower() not in VOID_TAGS:
            self.current = self.current.parent

    def handle_endtag(self, tag: str) -> None:
        node = self.current
        while node is not self.root:
            if node.tag == tag.lower():
                self.current = node.parent
                return
            node = node.parent

    def handle_data(self, data: str) -> None:
        self.current.children.append(data)


def document(html: str) -> Node:
    parser = Tree()
    parser.feed(html)
    parser.close()
    return parser.root


def absolute(url: str) -> str:
    return urljoin(BASE_URL, url or "")


def source_id(url: str) -> str:
    match = re.search(r"/cn/v/([A-Za-z0-9._-]+)(?:[?#/]|$)", url or "")
    return match.group(1) if match else ""


def split_card_title(raw: str, fallback: str) -> tuple[str, str]:
    parts = re.split(r"\s+[—–]\s+", raw or "", maxsplit=1)
    if len(parts) == 2 and parts[0].strip():
        return parts[0].strip(), parts[1].strip()
    return (raw.strip() or fallback), (raw.strip() or fallback)


def parse_list(html: str, category: str, page: int = 1) -> dict[str, Any]:
    if category not in CATEGORY_PATHS:
        raise ValueError("123av has no verified dedicated source for category " + category)
    root = document(html)
    records = []
    seen = set()
    for card in root.find_all("div", "card"):
        cover = card.first("a", "card__cover")
        href = cover.attrs.get("href", "") if cover else ""
        source = source_id(href)
        if not source or source in seen:
            continue
        seen.add(source)
        title_node = card.first("h3", "card__title")
        code, title = split_card_title(title_node.text() if title_node else "", source)
        image = card.first("img", "card__img")
        cover_url = (image.attrs.get("src", "") if image else "").replace("/s360/", "/s500/")
        record_category = "FC2" if source.lower().startswith("fc2-") else category
        records.append({
            "provider": "123av", "id": source, "url": absolute(href),
            "category": record_category, "code": code, "title": title,
            "release_date": "", "details": "", "cover_url": cover_url,
            "studio": {}, "performers": [], "series": {}, "tags": [],
        })
    pager = root.first("span", "pager__total")
    match = re.search(r"(\d+)", pager.text() if pager else "")
    max_page = int(match.group(1)) if match else page
    return {"records": records, "page": page, "max_page": max_page, "complete": page >= max_page}


def chips(row: Any, path_part: str) -> list[dict[str, str]]:
    if not row:
        return []
    result = []
    for link in row.find_all("a"):
        href = link.attrs.get("href", "")
        name = link.text()
        if path_part in href and name:
            result.append({"name": name, "url": absolute(href)})
    return result


def parse_detail(html: str, url: str, category_hint: str = "") -> dict[str, Any]:
    source = source_id(url)
    if not source:
        raise ValueError("invalid 123av detail URL")
    root = document(html)
    rows = {}
    for row in root.find_all("div", "watch__info-row"):
        label = row.first("dt")
        value = row.first("dd")
        if label and value:
            rows[label.text()] = value
    code = rows["代码"].text() if "代码" in rows else source
    maker = chips(rows.get("制作商"), "/makers/")
    type_text = rows["类型"].text() if "类型" in rows else ""
    if code.upper().startswith("FC2-") or any("/makers/fc2" in item["url"] for item in maker):
        category = "FC2"
        evidence = "fc2_code_or_maker"
    elif "无码" in type_text or category_hint == "uncensored":
        category = "uncensored"
        evidence = "detail_type"
    elif "有码" in type_text or category_hint == "censored":
        category = "censored"
        evidence = "detail_type"
    else:
        raise ValueError("123av detail lacks reliable category evidence")
    heading = root.first("h1", "watch__title") or root.first("h1")
    _, title = split_card_title(heading.text() if heading else "", code)
    release = rows["发布日期"].text() if "发布日期" in rows else ""
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", release):
        release = ""
    performers = chips(rows.get("演员"), "/actresses/")
    series = chips(rows.get("系列"), "/series/")
    genres = chips(rows.get("类别"), "/genres/")
    cover_url = ""
    player = root.first("div", "player")
    if player:
        match = re.search(r"background-image\s*:\s*url\(['\"]?([^)'\"]+)", player.attrs.get("style", ""), re.I)
        cover_url = absolute(match.group(1)) if match else ""
    return {
        "provider": "123av", "id": source, "url": absolute(url), "category": category,
        "category_evidence": evidence, "code": code, "title": title or code,
        "release_date": release, "details": "", "cover_url": cover_url,
        "studio": maker[0] if maker else {}, "performers": performers,
        "series": series[0] if series else {}, "tags": genres,
    }


def japanese_actress_url(url: str) -> str:
    match = re.fullmatch(
        r"https://123av\.com/(?:cn|ja)/actresses/([A-Za-z0-9._-]+)/?", str(url or ""), re.I,
    )
    if not match:
        raise ValueError("invalid 123av actress URL")
    return BASE_URL + "/ja/actresses/" + match.group(1)


def parse_actress(html: str, url: str) -> dict[str, str]:
    root = document(html)
    heading = root.first("h1", "ahero__name")
    name = heading.text().strip() if heading else ""
    avatar = root.first("span", "ahero__avatar")
    style = avatar.attrs.get("style", "") if avatar else ""
    match = re.search(r"background-image\s*:\s*url\(['\"]?([^)'\"]+)", style, re.I)
    image_url = absolute(match.group(1)) if match else ""
    if image_url and not re.fullmatch(
        r"https://icdn\.123av\.me/images/actresses/[A-Za-z0-9._-]+(?:\?[A-Za-z0-9._=-]+)?",
        image_url, re.I,
    ):
        image_url = ""
    return {"name": name, "url": japanese_actress_url(url), "image_url": image_url}


class Av123Client:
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

    def close(self) -> None:
        self.session.close()

    def _wait(self) -> None:
        with self.lock:
            now = time.monotonic()
            delay = max(0.0, self.next_request - now)
            self.next_request = max(now, self.next_request) + self.interval
        if delay:
            time.sleep(delay)

    def get(self, url: str) -> str:
        if not url.startswith(BASE_URL + "/"):
            raise ValueError("refusing non-123av URL")
        self._wait()
        response = self.session.get(url, timeout=self.timeout)
        response.raise_for_status()
        if "text/html" not in response.headers.get("content-type", "text/html"):
            raise ValueError("123av response is not HTML")
        if re.search(r"<title[^>]*>\s*404\s", response.text, re.I):
            raise ValueError("123av detail not found")
        return response.text

    def list_category(self, category: str, page: int = 1) -> dict[str, Any]:
        if page < 1 or page > 5000:
            raise ValueError("page must be between 1 and 5000")
        path = CATEGORY_PATHS.get(category)
        if not path:
            raise ValueError("123av has no verified dedicated source for category " + category)
        return parse_list(self.get(BASE_URL + path + ("?page=" + str(page) if page > 1 else "")), category, page)

    def detail(self, record: dict[str, Any]) -> dict[str, Any]:
        result = parse_detail(self.get(record["url"]), record["url"], record.get("category", ""))
        if not result["cover_url"]:
            result["cover_url"] = record.get("cover_url", "")
        return result

    def actress(self, url: str) -> dict[str, str]:
        target = japanese_actress_url(url)
        return parse_actress(self.get(target), target)

    def scrape(self, category: str, page: int = 1, limit: int = 1) -> dict[str, Any]:
        if limit < 1 or limit > 100:
            raise ValueError("limit must be between 1 and 100")
        listing = self.list_category(category, page)
        records = [self.detail(record) for record in listing["records"][:limit]]
        return {**listing, "records": records, "detail_limit": limit}
