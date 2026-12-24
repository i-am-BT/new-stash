"""Shared internalized clients and resolvers for stash-115 (zero external path coupling)."""

from .stash_client import (
    StashClient,
    normalize,
    query_marked_scene_ids,
    read_scene_identities,
)

__all__ = [
    "StashClient",
    "normalize",
    "query_marked_scene_ids",
    "read_scene_identities",
]
