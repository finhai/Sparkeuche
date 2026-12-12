"""Penny-Angebotsquelle über safe_get (inkl. Vorschaubild- und Einheits-Extraktion)."""

from __future__ import annotations

import json
import re
from typing import Any

from services.net_safety import safe_get

_JSONLD_RE = re.compile(r'<script[^>]+type="application/ld\+json"[^>]*>(.*?)</script>', re.DOTALL | re.IGNORECASE)


def _extract_jsonld_image(raw_image: Any) -> str:
    if isinstance(raw_image, str) and raw_image.strip().startswith(("http://", "https://")):
        return raw_image.strip()
    if isinstance(raw_image, list) and raw_image:
        return _extract_jsonld_image(raw_image[0])
    if isinstance(raw_image, dict):
        url = str(raw_image.get("url") or raw_image.get("contentUrl") or "").strip()
        if url.startswith(("http://", "https://")):
            return url
    return ""


def fetch() -> list[dict[str, Any]]:
    try:
        status, _, body, _ = safe_get("https://www.penny.de/angebote", timeout=8.0, allow_private=False)
        if status != 200:
            return []
    except Exception:
        return []
    html_text = body.decode("utf-8", errors="replace")
    offers: list[dict[str, Any]] = []
    for match in _JSONLD_RE.finditer(html_text):
        try:
            block = json.loads(match.group(1))
        except ValueError:
            continue
        items = block if isinstance(block, list) else [block]
        for entry in items:
            if not isinstance(entry, dict) or entry.get("@type") != "Product":
                continue
            name = str(entry.get("name") or "").strip()
            offer_obj = entry.get("offers") if isinstance(entry.get("offers"), dict) else {}
            try:
                price = float(str(offer_obj.get("price") or "0").replace(",", "."))
            except ValueError:
                continue
            if name and price > 0:
                desc = str(entry.get("description") or "").strip()
                unit = desc[:48] if desc and len(desc) <= 48 else ""
                offers.append(
                    {
                        "store": "Penny",
                        "product": name,
                        "price": round(price, 2),
                        "unit": unit,
                        "valid_until": str(offer_obj.get("priceValidUntil") or "")[:10],
                        "offer_category": str(entry.get("category") or "").strip(),
                        "image_url": _extract_jsonld_image(entry.get("image")),
                    }
                )
    return offers
