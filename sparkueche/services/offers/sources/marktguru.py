"""Öffentlicher Marktguru-Angebotsabruf mit Paginierung, erweiterten Markt-Aliasen & Streichpreisen."""

from __future__ import annotations

import os
import re
from typing import Any
from urllib.parse import urlencode

from services.net_safety import safe_http_get_json

_PLZ_RE = re.compile(r"^\d{5}$")
_PAGE_SIZE = 60

_STORE_ALIASES: dict[str, tuple[str, ...]] = {
    "aldi süd": ("aldi süd", "aldi sued"),
    "aldi nord": ("aldi nord",),
    "aldi": ("aldi",),
    "penny": ("penny",),
    "rewe": ("rewe", "rewe center", "rewe city"),
    "edeka": ("edeka", "e center", "e-center", "nah & gut", "nah und gut"),
    "marktkauf": ("marktkauf",),
    "lidl": ("lidl",),
    "kaufland": ("kaufland",),
    "netto marken-discount": ("netto marken-discount", "netto marken discount"),
    "netto": ("netto marken-discount", "netto"),
    "netto (scottie)": ("netto mit dem scottie", "netto scottie", "netto aps"),
    "norma": ("norma",),
    "globus": ("globus", "globus markthalle"),
    "famila": ("famila",),
    "tegut": ("tegut",),
    "combi": ("combi",),
    "hit": ("hit", "hit markt", "hit verbrauchermarkt"),
    "v-markt": ("v-markt", "v markt"),
    "simmel": ("simmel",),
    "aez": ("aez",),
    "go asia": ("go asia", "goasia", "go-asia"),
    "vinh-loi": ("vinh-loi", "vinh loi"),
    "heng long": ("heng long",),
    "tains": ("tains",),
    "mix markt": ("mix markt", "mix-markt", "mixmarkt"),
    "alnatura": ("alnatura",),
    "denn's biomarkt": ("denn's", "denns", "denn’s biomarkt"),
    "bio company": ("bio company", "biocompany"),
    "vollcorner": ("vollcorner",),
    "basic": ("basic bio", "basic"),
    "dm": ("dm", "dm-drogerie", "dm drogerie"),
    "rossmann": ("rossmann",),
    "müller": ("müller", "mueller"),
    "budni": ("budni", "budnikowsky"),
    "action": ("action",),
    "thomas philipps": ("thomas philipps",),
    "tedi": ("tedi",),
    "woolworth": ("woolworth",),
    "metro": ("metro",),
    "selgros": ("selgros",),
    "picnic": ("picnic",),
    "knuspr": ("knuspr",),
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
        return (
            a_low == "hit"
            or a_low.startswith("hit ")
            or "hit markt" in a_low
            or "hit verbrauchermarkt" in a_low
        )
    if s_low == "netto marken-discount":
        return "netto" in a_low and "scottie" not in a_low and "aps" not in a_low
    if s_low == "netto (scottie)":
        return "scottie" in a_low or "netto aps" in a_low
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
    raw_unit_str = raw.get("unit") if isinstance(raw.get("unit"), str) else ""
    unit_short = str(unit_obj.get("shortName") or raw_unit_str or "").strip()
    if isinstance(ref_price, (int, float)) and ref_price > 0 and unit_short:
        return f"{float(ref_price):.2f} € / {unit_short}".replace(".", ",")
    return str(raw.get("pricePerUnit") or "").strip()


def _extract_original_price(raw: dict[str, Any], price: float) -> float | None:
    for key in ("oldPrice", "originalPrice", "regularPrice", "strikePrice"):
        val = raw.get(key)
        if isinstance(val, (int, float)) and float(val) > price:
            return round(float(val), 2)
    return None


def _extract_sale_label(raw: dict[str, Any]) -> str:
    discount = raw.get("discount")
    if isinstance(discount, (int, float)) and discount > 0:
        pct = int(round(discount * 100)) if 0 < discount < 1 else int(round(discount))
        if 1 <= pct <= 95:
            return f"-{pct} %"
    label = str(raw.get("badge") or raw.get("promotionLabel") or "").strip()
    return label[:60]


def fetch_with_meta(
    store: str,
    *,
    zip_code: str = "85635",
    search_query: str = "",
    max_offers: int | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    plz = (zip_code or "").strip()
    if not _PLZ_RE.fullmatch(plz):
        plz = "85635"
    env_cap = int(os.getenv("SPARKUECHE_MAX_OFFERS_PER_STORE") or "600")
    cap = max(_PAGE_SIZE, min(1500, int(max_offers) if max_offers is not None else env_cap))
    query = (search_query or store).strip()

    extra_headers: dict[str, str] = {}
    client_key = (os.getenv("MARKTGURU_CLIENT_KEY") or "").strip()
    api_key = (os.getenv("MARKTGURU_API_KEY") or "").strip()
    if client_key and api_key:
        extra_headers["x-clientkey"] = client_key
        extra_headers["x-apikey"] = api_key

    out: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    pages_fetched = 0
    truncated = False
    offset = 0
    max_pages = max(1, (cap + _PAGE_SIZE - 1) // _PAGE_SIZE)

    while pages_fetched < max_pages and len(out) < cap:
        params = urlencode(
            {
                "q": query,
                "as": "web",
                "limit": _PAGE_SIZE,
                "offset": offset,
                "zipCode": plz,
            }
        )
        data = safe_http_get_json(
            f"https://api.marktguru.de/api/v1/offers/search?{params}",
            headers=extra_headers or None,
            timeout=9.0,
            allow_private=False,
        )
        if not isinstance(data, dict):
            break
        raw_results = data.get("results") or []
        if not isinstance(raw_results, list) or not raw_results:
            break
        pages_fetched += 1
        new_in_page = 0

        for raw in raw_results:
            if not isinstance(raw, dict):
                continue
            oid = str(raw.get("id") or "").strip()
            if oid and oid in seen_ids:
                continue
            if oid:
                seen_ids.add(oid)
            new_in_page += 1
            adv_list = raw.get("advertisers") or []
            adv_name = (
                str(adv_list[0].get("name") or "") if (adv_list and isinstance(adv_list[0], dict)) else ""
            )
            if adv_name and not _advertiser_matches(store, adv_name):
                continue
            brand_obj = raw.get("brand")
            prod_obj = raw.get("product")
            brand = str(brand_obj.get("name") or "").strip() if isinstance(brand_obj, dict) else ""
            prod_name = str(prod_obj.get("name") or "").strip() if isinstance(prod_obj, dict) else ""
            desc = str(raw.get("description") or "").strip()
            base_title = prod_name or desc
            product = (
                f"{brand} {base_title}"
                if (brand and base_title and brand.lower() not in base_title.lower())
                else base_title
            )
            try:
                price = float(raw.get("price") or 0.0)
            except (TypeError, ValueError):
                continue
            if not product or price <= 0:
                continue
            qty = raw.get("quantity")
            unit_raw = raw.get("unit")
            unit_short = (
                unit_raw.strip()
                if isinstance(unit_raw, str)
                else str((unit_raw or {}).get("shortName") or "").strip()
            )
            if isinstance(qty, (int, float)) and qty > 0 and unit_short:
                qty_str = str(int(qty)) if float(qty).is_integer() else str(qty).replace(".", ",")
                unit = f"{qty_str} {unit_short}"
            else:
                unit = unit_short or str(raw.get("volume") or "").strip()
            categories = raw.get("categories") or []
            raw_cat = (
                str(categories[0].get("name") or "")
                if (categories and isinstance(categories[0], dict))
                else ""
            )
            valid_dates = raw.get("validityDates") or []
            first_date = valid_dates[0] if (valid_dates and isinstance(valid_dates[0], dict)) else {}
            valid_from = str(first_date.get("from") or "")[:10]
            valid_until = str(first_date.get("to") or "")[:10]
            entry: dict[str, Any] = {
                "store": store,
                "product": product.strip(),
                "price": round(price, 2),
                "unit": unit,
                "base_price": _extract_base_price(raw),
                "valid_from": valid_from,
                "valid_until": valid_until,
                "sale_label": _extract_sale_label(raw),
                "offer_category": raw_cat,
                "image_url": _extract_image_url(raw),
            }
            orig_price = _extract_original_price(raw, round(price, 2))
            if orig_price is not None:
                entry["original_price"] = orig_price
            out.append(entry)
            if len(out) >= cap:
                truncated = True
                break

        offset += len(raw_results)
        total_results = data.get("totalResults")
        if isinstance(total_results, int) and offset >= total_results:
            break
        if len(raw_results) < _PAGE_SIZE or new_in_page == 0:
            break
        if pages_fetched >= 2 and not out:
            break

    if pages_fetched >= max_pages and len(out) >= cap:
        truncated = True

    return out, {"pages_fetched": pages_fetched, "truncated": truncated}


def fetch(store: str, *, zip_code: str = "85635", limit: int | None = None) -> list[dict[str, Any]]:
    items, _ = fetch_with_meta(store, zip_code=zip_code, max_offers=limit)
    return items
