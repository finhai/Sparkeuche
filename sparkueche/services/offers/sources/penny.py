"""Penny-Angebotsquelle über safe_get mit rekursiver JSON-LD-Extraktion."""

from __future__ import annotations

from typing import Any

from services.net_safety import safe_get
from services.offers.sources.custom_web import extract_jsonld_offers


def fetch() -> list[dict[str, Any]]:
    try:
        status, _, body, final_url = safe_get(
            "https://www.penny.de/angebote",
            timeout=10.0,
            allow_private=False,
            max_bytes=4 * 1024 * 1024,
        )
        if status != 200 or not body:
            return []
    except Exception:
        return []
    html_text = body.decode("utf-8", errors="replace")
    return extract_jsonld_offers(html_text, "Penny", base_url=final_url)
