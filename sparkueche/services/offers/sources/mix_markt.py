"""Mix Markt Direkt-Angebotsquelle über sichere HTML-Karten-Extraktion."""

from __future__ import annotations

import logging
from typing import Any

from services.net_safety import BROWSER_USER_AGENT, safe_get
from services.offers.base import store_matches
from services.offers.sources.custom_web import extract_html_card_offers

logger = logging.getLogger(__name__)

_MIX_MARKT_OFFERS_URL = "https://www.mixmarkt.eu/de/germany/angebote/"


def supports_store(store: str) -> bool:
    return store_matches(store, "Mix Markt")


def fetch_with_meta(store: str = "Mix Markt") -> tuple[list[dict[str, Any]], str]:
    if not supports_store(store):
        return [], ""
    headers = {
        "User-Agent": BROWSER_USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "de-DE,de;q=0.9",
    }
    try:
        status, _, body, final_url = safe_get(
            _MIX_MARKT_OFFERS_URL,
            headers=headers,
            timeout=10.0,
            allow_private=False,
            max_bytes=4 * 1024 * 1024,
        )
    except Exception as exc:
        logger.warning("[mix_markt] Abruf fehlgeschlagen: %s", exc)
        return [], f"Mix Markt direkt: {type(exc).__name__}"
    if status != 200 or not body:
        return [], f"Mix Markt direkt: HTTP {status}"

    html_text = body.decode("utf-8", errors="replace")
    offers = extract_html_card_offers(
        html_text,
        store,
        base_url=final_url or _MIX_MARKT_OFFERS_URL,
        cap=250,
    )
    if not offers:
        return [], "Mix Markt direkt: Keine Angebotskacheln auf der Seite gefunden."
    return offers, ""


def fetch(store: str = "Mix Markt") -> list[dict[str, Any]]:
    items, _ = fetch_with_meta(store)
    return items
