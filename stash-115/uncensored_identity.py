#!/usr/bin/env python3
"""Shared, conservative identities for dated uncensored video codes."""

from __future__ import annotations

import re


MAKER_ALIASES = {
    "1PON": "1PONDO", "1PONDO": "1PONDO", "IPON": "1PONDO",
    "CARIB": "CARIBBEANCOM", "CARIBBEAN": "CARIBBEANCOM", "CARIBBEANCOM": "CARIBBEANCOM",
    "PACO": "PACOPACOMAMA", "PACOPACOMAMA": "PACOPACOMAMA",
    "10MU": "10MUSUME", "10MUSUME": "10MUSUME",
}


def compact(value: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", (value or "").upper())


def path_maker(path: str) -> str:
    for part in path.split("/"):
        key = compact(part)
        if key in MAKER_ALIASES:
            return MAKER_ALIASES[key]
    return ""


def uncensored_key(value: str, maker: str = "") -> str:
    text = (value or "").strip().upper()
    match = re.match(r"^([A-Z0-9]+)[- _]?(\d{6})([-_]\d{2,3})(?!\d)", text)
    if match and compact(match.group(1)) in MAKER_ALIASES:
        resolved = MAKER_ALIASES[compact(match.group(1))]
        return "UNC:" + resolved + ":" + match.group(2) + match.group(3)
    match = re.match(r"^(\d{6})([-_]\d{2,3})(?!\d)", text)
    if match:
        suffix_maker = {"_100": "PACOPACOMAMA", "_001": "1PONDO", "-001": "CARIBBEANCOM"}.get(match.group(2))
        resolved = maker or suffix_maker
        if resolved:
            return "UNC:" + resolved + ":" + match.group(1) + match.group(2)
    return ""


def query_variants(value: str) -> set[str]:
    raw = (value or "").strip()
    if not raw:
        return set()
    variants = {raw}
    key = uncensored_key(raw)
    if not key:
        return variants
    _, resolved, tail = key.split(":", 2)
    for alias, maker in MAKER_ALIASES.items():
        if maker == resolved:
            variants.add(alias + "-" + tail)
    if uncensored_key(tail) == key:
        variants.add(tail)
    return variants
