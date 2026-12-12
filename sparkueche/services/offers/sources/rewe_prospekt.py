"""REWE-Prospekt-Angebotsquelle — standardmäßig alle Kategorien ohne stilles Abschneiden."""

from __future__ import annotations

import os
from typing import Any

from config import DEFAULT_REWE_MARKET_ID
from services.location import sanitize_rewe_market_id
from services.net_safety import safe_http_get_json


def fetch(*, market_id: str = DEFAULT_REWE_MARKET_ID) -> list[dict[str, Any]]:
    safe_market_id = sanitize_rewe_market_id(market_id) or DEFAULT_REWE_MARKET_ID
    raw_cap = int(os.getenv("SPARKUECHE_MAX_FLYER_PAGES") or "0")
    url = f"https://mobile-clients-api.rewe.de/api/stationary-offers/{safe_market_id}"
    data = safe_http_get_json(url, timeout=10.0, allow_private=False, max_bytes=8 * 1024 * 1024)
    if not isinstance(data, dict):
        return []
    valid_until = str(data.get("untilDate") or "")[:10]
    valid_from = str(data.get("fromDate") or "")[:10]
    categories = data.get("categories") or []
    if raw_cap > 0:
        categories = categories[:raw_cap]
    results: list[dict[str, Any]] = []
    for cat in categories:
        if not isinstance(cat, dict):
            continue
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
            base_price = str(price_data.get("basePrice") or raw.get("basePrice") or "").strip()
            orig_price: float | None = None
            raw_reg = price_data.get("regularPriceCents") or price_data.get("strikePrice")
            if isinstance(raw_reg, (int, float)) and raw_reg > 0:
                cand = round(float(raw_reg) / 100.0, 2) if raw_reg > 50 else round(float(raw_reg), 2)
                if cand > price:
                    orig_price = cand
            images = raw.get("images")
            img_url = (
                str(images[0]).strip()
                if isinstance(images, list) and images and isinstance(images[0], str)
                else ""
            )
            entry: dict[str, Any] = {
                "store": "Rewe",
                "product": title,
                "price": price,
                "unit": subtitle,
                "base_price": base_price,
                "valid_from": valid_from,
                "valid_until": valid_until,
                "sale_label": str(price_data.get("discount") or "").strip()[:60],
                "offer_category": cat_title,
                "image_url": img_url,
            }
            if orig_price is not None:
                entry["original_price"] = orig_price
            results.append(entry)
    return results
