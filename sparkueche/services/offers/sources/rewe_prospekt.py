"""REWE-Prospekt-Angebotsquelle mit validierter Markt-ID und konfigurierbarem Seitenlimit."""

from __future__ import annotations

import os
from typing import Any

from config import DEFAULT_REWE_MARKET_ID
from services.location import sanitize_rewe_market_id
from services.net_safety import safe_http_get_json


def fetch(*, market_id: str = DEFAULT_REWE_MARKET_ID) -> list[dict[str, Any]]:
    safe_market_id = sanitize_rewe_market_id(market_id) or DEFAULT_REWE_MARKET_ID
    max_pages = max(1, int(os.getenv("SPARKUECHE_MAX_FLYER_PAGES") or "12"))
    url = f"https://mobile-clients-api.rewe.de/api/stationary-offers/{safe_market_id}"
    data = safe_http_get_json(url, timeout=8.0, allow_private=False)
    if not isinstance(data, dict):
        return []
    valid_until = str(data.get("untilDate") or "")[:10]
    results: list[dict[str, Any]] = []
    for cat in (data.get("categories") or [])[:max_pages]:
        cat_title = str(cat.get("title") or "").strip()
        for raw in cat.get("offers") or []:
            if not isinstance(raw, dict):
                continue
            title = str(raw.get("title") or "").strip()
            price_data = raw.get("priceData") if isinstance(raw.get("priceData"), dict) else {}
            cents = price_data.get("price")
            price = round(float(cents) / 100.0, 2) if isinstance(cents, (int, float)) else 0.0
            if not title or price <= 0:
                continue
            subtitle = str(raw.get("subtitle") or "").strip()
            base_price = str(price_data.get("regularPrice") or raw.get("basePrice") or "").strip()
            images = raw.get("images")
            img_url = str(images[0]).strip() if isinstance(images, list) and images and isinstance(images[0], str) else ""
            results.append(
                {
                    "store": "Rewe",
                    "product": title,
                    "price": price,
                    "unit": subtitle,
                    "base_price": base_price,
                    "valid_until": valid_until,
                    "offer_category": cat_title,
                    "image_url": img_url,
                }
            )
    return results
