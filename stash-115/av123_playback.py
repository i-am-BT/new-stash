#!/usr/bin/env python3
"""Resolve 123av embed URLs; media is always loaded by the client browser."""

from __future__ import annotations

import json
import re
from html.parser import HTMLParser
from typing import Any, Optional
from urllib.parse import urlsplit


class PlayerAttributes(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.expressions: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, Optional[str]]]) -> None:
        for key, value in attrs:
            if key.lower() == "x-data" and value and value.startswith("player(JSON.parse("):
                self.expressions.append(value)


def safe_embed_url(raw: Any) -> str:
    value = str(raw or "").strip()
    parsed = urlsplit(value)
    if (
        parsed.scheme.lower() != "https" or not parsed.hostname
        or parsed.username or parsed.password
        or not re.fullmatch(r"/e/[A-Za-z0-9_-]+", parsed.path)
    ):
        return ""
    return value


def parse_episodes(html: str) -> list[dict[str, Any]]:
    parser = PlayerAttributes()
    parser.feed(html)
    for expression in parser.expressions:
        match = re.match(r"player\(JSON\.parse\('((?:\\.|[^'\\])*)'\)", expression, re.S)
        if not match:
            continue
        try:
            decoded = json.loads('"' + match.group(1) + '"')
            rows = json.loads(decoded)
        except (json.JSONDecodeError, TypeError):
            continue
        if not isinstance(rows, list):
            continue
        episodes = []
        for index, row in enumerate(rows[:50], 1):
            if not isinstance(row, dict):
                continue
            url = safe_embed_url(row.get("url"))
            if not url:
                continue
            number = row.get("number") if isinstance(row.get("number"), int) else index
            episodes.append({"number": number, "name": str(row.get("name") or number), "url": url})
        if episodes:
            return episodes
    raise ValueError("123av detail has no valid playback embed")


def load_episodes(url: str, client: Any = None) -> list[dict[str, Any]]:
    if not re.fullmatch(r"https://123av\.com/cn/v/[A-Za-z0-9._-]+", str(url or ""), re.I):
        raise ValueError("invalid 123av detail URL")
    owns_client = client is None
    if owns_client:
        from jav123av_metadata import Av123Client
        client = Av123Client()
    try:
        return parse_episodes(client.get(url))
    finally:
        if owns_client:
            client.close()
