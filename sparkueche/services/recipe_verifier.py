"""Rezept-Verifizierung über die lokale SearXNG-Metasuche (127.0.0.1:8080)."""

from __future__ import annotations

import logging
from urllib.parse import urlencode

from config import get_searxng_url
from schemas import GroundedRecipeResult
from services.net_safety import safe_http_get_json

logger = logging.getLogger(__name__)


def search_grounded_recipes(title: str, *, limit: int = 3) -> list[GroundedRecipeResult]:
    query = f"{title.strip()} Rezept deutsch"
    if not title.strip():
        return []
    url = f"{get_searxng_url()}/search?{urlencode({'q': query, 'format': 'json', 'language': 'de-DE'})}"
    payload = safe_http_get_json(url, timeout=6.0, allow_private=True)
    if not isinstance(payload, dict):
        logger.info("Lokales SearXNG nicht erreichbar — Rezeptprüfung übersprungen.")
        return []

    terms = tuple(tok.lower() for tok in title.split() if len(tok) > 2)
    results: list[GroundedRecipeResult] = []
    for raw in (payload.get("results") or [])[: limit * 2]:
        r_title = str(raw.get("title") or "").strip()
        r_url = str(raw.get("url") or "").strip()
        if not r_title or not r_url.startswith(("http://", "https://")):
            continue
        matched = tuple(t for t in terms if t in r_title.lower())
        results.append(
            GroundedRecipeResult(
                title=r_title,
                url=r_url,
                snippet=str(raw.get("content") or "").strip()[:180],
                engine=str(raw.get("engine") or ""),
                matched_terms=matched,
            )
        )
        if len(results) >= limit:
            break
    return results
