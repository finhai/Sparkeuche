"""Öffentlicher Marktguru-Angebotsabruf über net_safety (inkl. PLZ, 14 Handelsketten & Vorschaubildern)."""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlencode

from services.net_safety import safe_http_get_json

_PLZ_RE = re.compile(r"^\d{5}$")

_STORE_ALIASES: dict[str, tuple[str, ...]] = {
    "aldi süd": ("aldi süd", "aldi sued"),
    "aldi nord": ("aldi nord",),
    "aldi": ("aldi",),
    "penny": ("penny",),
    "rewe": ("rewe",),
    "edeka": ("edeka", "marktkauf"),
    "lidl": ("lidl",),
    "kaufland": ("kaufland",),
    "netto marken-discount": ("netto marken-discount", "netto"),
    "netto": ("netto",),
    "norma": ("norma",),
    "hit": ("hit", "hit markt", "hit verbrauchermarkt"),
    "alnatura": ("alnatura",),
    "dm": ("dm", "dm-drogerie", "dm drogerie"),
    "rossmann": ("rossmann",),
    "müller": ("müller", "mueller"),
}


def _advertiser_matches(store: str, advertiser_name: str) -> bool:
    s_low = (store or "").strip().lower()
    a_low = (advertiser_name or "").strip().lower()
    if not a_low:
        return False
    aliases = _STORE_ALIASES.get(s_low, (s_low,))
    if s_low == "dm":
        return a_low == "dm" or "dm-drogerie" in a_low or "dm drogerie" in a_low
    if s_low == "hit":
        return a_low == "hit" or a_low.startswith("hit ") or "hit markt" in a_low or "hit verbrauchermarkt" in a_low
    if s_low == "aldi süd":
        return "aldi" in a_low and "nord" not in a_low
    if s_low == "aldi nord":
        return "aldi" in a_low and "süd" not in a_low and "sued" not in a_low
    return any(alias in a_low for alias in aliases)


def _extract_image_url(raw: dict[str, Any]) -> str:
    images = raw.get("images")
    if isinstance(images, list) and images:
        first = images[0]
        if isinstance(first, str) and first.startswith(("http://", "https://")):
            return first.strip()
        if isinstance(first, dict):
            for key in ("medium", "url", "small", "large"):
                val = str(first.get(key) or "").strip()
                if val.startswith(("http://", "https://")):
                    return val
    offer_id = raw.get("id")
    if offer_id is not None and str(offer_id).strip().isdigit():
        return f"https://mg2de.b-cdn.net/api/v1/offers/{str(offer_id).strip()}/images/default/0/medium.webp"
    return ""


def _extract_base_price(raw: dict[str, Any]) -> str:
    ref_price = raw.get("referencePrice")
    unit_obj = raw.get("unit") if isinstance(raw.get("unit"), dict) else {}
    unit_short = str(unit_obj.get("shortName") or (raw.get("unit") if isinstance(raw.get("unit"), str) else "") or "").strip()
    if isinstance(ref_price, (int, float)) and ref_price > 0 and unit_short:
        return f"{float(ref_price):.2f} € / {unit_short}".replace(".", ",")
    return str(raw.get("pricePerUnit") or "").strip()


def fetch(store: str, *, zip_code: str = "85635", limit: int = 45) -> list[dict[str, Any]]:
    plz = (zip_code or "").strip()
    if not _PLZ_RE.fullmatch(plz):
        plz = "85635"
    import os

    params = urlencode({"q": store, "as": "web", "limit": max(10, min(60, int(limit))), "zipCode": plz})
    extra_headers: dict[str, str] = {}
    client_key = (os.getenv("MARKTGURU_CLIENT_KEY") or "").strip()
    api_key = (os.getenv("MARKTGURU_API_KEY") or "").strip()
    if client_key and api_key:
        extra_headers["x-clientkey"] = client_key
        extra_headers["x-apikey"] = api_key
    data = safe_http_get_json(
        f"https://api.marktguru.de/api/v1/offers/search?{params}",
        headers=extra_headers or None,
        timeout=8.0,
        allow_private=False,
    )
    if not isinstance(data, dict):
        return []
    out: list[dict[str, Any]] = []
    for raw in data.get("results") or []:
        if not isinstance(raw, dict):
            continue
        adv_list = raw.get("advertisers") or []
        adv_name = str(adv_list[0].get("name") or "") if (adv_list and isinstance(adv_list[0], dict)) else ""
        if adv_name and not _advertiser_matches(store, adv_name):
            continue
        brand = str(((raw.get("brand") or {}).get("name")) if isinstance(raw.get("brand"), dict) else "").strip()
        prod_name = str(((raw.get("product") or {}).get("name")) if isinstance(raw.get("product"), dict) else "").strip()
        desc = str(raw.get("description") or "").strip()
        base_title = prod_name or desc
        if brand and base_title and brand.lower() not in base_title.lower():
            product = f"{brand} {base_title}"
        else:
            product = base_title
        try:
            price = float(raw.get("price") or 0.0)
        except (TypeError, ValueError):
            continue
        if not product or price <= 0:
            continue
        qty = raw.get("quantity")
        unit_raw = raw.get("unit")
        unit_short = unit_raw.strip() if isinstance(unit_raw, str) else str((unit_raw or {}).get("shortName") or "").strip()
        if isinstance(qty, (int, float)) and qty > 0 and unit_short:
            qty_str = str(int(qty)) if float(qty).is_integer() else str(qty).replace(".", ",")
            unit = f"{qty_str} {unit_short}"
        else:
            unit = unit_short or str(raw.get("volume") or "").strip()
        categories = raw.get("categories") or []
        raw_cat = str(categories[0].get("name") or "") if (categories and isinstance(categories[0], dict)) else ""
        valid_dates = raw.get("validityDates") or []
        valid_until = str(valid_dates[0].get("to") or "")[:10] if (valid_dates and isinstance(valid_dates[0], dict)) else ""
        out.append(
            {
                "store": store,
                "product": product.strip(),
                "price": round(price, 2),
                "unit": unit,
                "base_price": _extract_base_price(raw),
                "valid_until": valid_until,
                "offer_category": raw_cat,
                "image_url": _extract_image_url(raw),
            }
        )
    return out
