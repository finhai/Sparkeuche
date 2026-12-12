"""KaufDA / Bonial Angebotsquelle mit PLZ-Geocoding & Prospektseiten-Parsing."""

from __future__ import annotations

import html
import json
import logging
import os
import re
import threading
import time
from typing import Any
from urllib.parse import quote, urljoin

from services.net_safety import BROWSER_USER_AGENT, safe_get, safe_http_get_json_status
from services.offers.base import store_matches
from services.offers.sources.custom_web import _parse_price

logger = logging.getLogger(__name__)

_KAUFDA_CONSUMER = "web-content-viewer-fe"
_GEO_TTL_S = 24 * 60 * 60
_BROCHURE_TTL_S = 20 * 60
_PLZ_RE = re.compile(r"^\d{5}$")
_NEXT_DATA_RE = re.compile(
    r"""<script[^>]+id=["']__NEXT_DATA__["'][^>]*>(.*?)</script>""",
    re.DOTALL | re.IGNORECASE,
)

_CACHE_LOCK = threading.Lock()
_GEO_CACHE: dict[str, tuple[float, tuple[float, float]]] = {}
_BROCHURES_CACHE: dict[str, tuple[float, list[dict[str, Any]]]] = {}

_PLZ_DIGIT_FALLBACK: dict[str, tuple[float, float]] = {
    "0": (51.0504, 13.7373),
    "1": (52.5200, 13.4050),
    "2": (53.5511, 9.9937),
    "3": (52.3759, 9.7320),
    "4": (51.2277, 6.7735),
    "5": (50.9375, 6.9603),
    "6": (50.1109, 8.6821),
    "7": (48.7758, 9.1829),
    "8": (48.1351, 11.5820),
    "9": (49.4521, 11.0767),
}

_STORE_TO_KAUFDA_SLUGS: dict[str, tuple[str, ...]] = {
    "rewe": ("REWE",),
    "aldi süd": ("Aldi-Sued",),
    "aldi nord": ("Aldi-Nord",),
    "aldi": ("Aldi-Sued", "Aldi-Nord"),
    "edeka": ("Edeka",),
    "penny": ("Penny",),
    "lidl": ("Lidl",),
    "kaufland": ("Kaufland",),
    "netto marken-discount": ("Netto-Marken-Discount",),
    "netto": ("Netto-Marken-Discount",),
    "netto (scottie)": ("Netto",),
    "norma": ("Norma",),
    "hit": ("HIT-Markt", "HIT"),
    "globus": ("Globus",),
    "tegut": ("tegut",),
    "v-markt": ("V-Markt",),
    "marktkauf": ("Marktkauf",),
    "simmel": ("Simmel",),
    "famila": ("Famila-Nordost", "Famila-Nordwest"),
    "combi": ("Combi",),
    "alnatura": ("Alnatura",),
    "denn's biomarkt": ("Denns-Biomarkt",),
    "bio company": ("Bio-Company",),
    "dm": ("dm-drogerie-markt",),
    "rossmann": ("Rossmann",),
    "müller": ("Mueller",),
    "budni": ("Budni",),
    "action": ("Action",),
    "mix markt": ("Mix-Markt",),
}


def _kaufda_headers() -> dict[str, str]:
    return {
        "User-Agent": BROWSER_USER_AGENT,
        "Accept": "application/json",
        "Bonial-Api-Consumer": _KAUFDA_CONSUMER,
    }


def _geocode_zip_to_coords(zip_code: str) -> tuple[float, float]:
    clean_zip = (zip_code or "").strip()
    if not _PLZ_RE.fullmatch(clean_zip):
        clean_zip = "85635"
    now = time.time()
    with _CACHE_LOCK:
        cached = _GEO_CACHE.get(clean_zip)
        if cached and cached[0] > now:
            return cached[1]

    url = f"https://photon.komoot.io/api/?q={quote(clean_zip + ' Deutschland')}&limit=1"
    try:
        data, http_status, _ = safe_http_get_json_status(
            url,
            headers={"User-Agent": "SparKueche/1.0", "Accept": "application/json"},
            timeout=4.5,
            allow_private=False,
        )
        if 200 <= http_status < 300 and isinstance(data, dict):
            features = data.get("features") or []
            if isinstance(features, list) and features and isinstance(features[0], dict):
                geom = features[0].get("geometry") or {}
                coords = geom.get("coordinates") if isinstance(geom, dict) else None
                if isinstance(coords, list) and len(coords) >= 2:
                    lng, lat = float(coords[0]), float(coords[1])
                    if 46.0 <= lat <= 56.0 and 5.0 <= lng <= 16.0:
                        point = (lat, lng)
                        with _CACHE_LOCK:
                            _GEO_CACHE[clean_zip] = (now + _GEO_TTL_S, point)
                        return point
    except Exception:
        pass

    fallback = _PLZ_DIGIT_FALLBACK.get(clean_zip[0], _PLZ_DIGIT_FALLBACK["8"])
    with _CACHE_LOCK:
        _GEO_CACHE[clean_zip] = (now + 3600.0, fallback)
    return fallback


def kaufda_publisher_matches_store(
    store: str,
    publisher_name: str,
    search_query: str = "",
) -> bool:
    s_low = (store or "").strip().lower()
    p_low = (publisher_name or "").strip().lower()
    q_low = (search_query or "").strip().lower()
    if not p_low:
        return False
    if q_low and len(q_low) >= 2 and q_low in p_low:
        return True
    if not s_low:
        return False
    if store_matches(publisher_name, store):
        return True
    if s_low == "dm" and "dm-drogerie" in p_low:
        return True
    if s_low == "denn's biomarkt" and ("denns" in p_low or "denn's" in p_low):
        return True
    if s_low == "müller" and p_low in ("müller", "mueller"):
        return True
    if s_low == "netto (scottie)" and "scottie" in p_low:
        return True
    if s_low == "netto marken-discount" and "netto" in p_low and "scottie" not in p_low:
        return True
    return p_low == s_low or p_low.startswith(f"{s_low} ")


def _get_kaufda_brochures_near(zip_code: str, coords: tuple[float, float]) -> list[dict[str, Any]]:
    now = time.time()
    with _CACHE_LOCK:
        cached = _BROCHURES_CACHE.get(zip_code)
        if cached and cached[0] > now:
            return cached[1]

    brochures: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    lat, lng = coords
    for page in range(2):
        url = (
            f"https://content-viewer-be.kaufda.de/v1/brochures/byLocation"
            f"?lat={lat:.4f}&lng={lng:.4f}&size=100&page={page}"
        )
        data, http_status, _ = safe_http_get_json_status(
            url,
            headers=_kaufda_headers(),
            timeout=8.0,
            allow_private=False,
        )
        if not (200 <= http_status < 300) or not isinstance(data, dict):
            break
        items = data.get("contents") or []
        if not isinstance(items, list):
            break
        for entry in items:
            content = entry.get("content") if isinstance(entry, dict) else None
            if not isinstance(content, dict):
                continue
            bid = str(content.get("id") or content.get("contentId") or "").strip()
            pub = content.get("publisher") if isinstance(content.get("publisher"), dict) else {}
            pub_name = str(pub.get("name") or "").strip()
            if not bid or not pub_name or bid in seen_ids:
                continue
            seen_ids.add(bid)
            page_count = content.get("pageCount")
            brochures.append(
                {
                    "id": bid,
                    "publisher_name": pub_name,
                    "title": str(content.get("title") or "").strip(),
                    "page_count": int(page_count) if isinstance(page_count, (int, float)) else 40,
                }
            )
        if len(items) < 100:
            break

    if brochures:
        with _CACHE_LOCK:
            _BROCHURES_CACHE[zip_code] = (now + _BROCHURE_TTL_S, brochures)
    return brochures


def _get_fallback_brochures_from_store_page(
    store: str,
    search_query: str = "",
) -> list[dict[str, Any]]:
    s_low = (store or "").strip().lower()
    slugs = list(_STORE_TO_KAUFDA_SLUGS.get(s_low, ()))
    if not slugs:
        raw_slug = (search_query or store or "").strip()
        for src, dst in (
            ("ä", "ae"),
            ("Ä", "ae"),
            ("ö", "oe"),
            ("Ö", "oe"),
            ("ü", "ue"),
            ("Ü", "ue"),
            ("ß", "ss"),
        ):
            raw_slug = raw_slug.replace(src, dst)
        clean_slug = re.sub(r"[^a-zA-Z0-9]+", "-", raw_slug).strip("-")
        if len(clean_slug) >= 2:
            slugs.append(clean_slug)

    for slug in slugs:
        try:
            http_status, _, body, _ = safe_get(
                f"https://www.kaufda.de/Geschaefte/{quote(slug)}",
                headers={
                    "User-Agent": BROWSER_USER_AGENT,
                    "Accept": "text/html,application/xhtml+xml",
                    "Accept-Language": "de-DE,de;q=0.9",
                },
                timeout=7.5,
                allow_private=False,
                max_bytes=4 * 1024 * 1024,
            )
        except Exception:
            continue
        if http_status != 200 or not body:
            continue
        html_text = body.decode("utf-8", errors="replace")
        match = _NEXT_DATA_RE.search(html_text)
        if not match:
            continue
        try:
            nd = json.loads(match.group(1))
        except ValueError:
            continue
        pi = (
            (nd.get("props") or {})
            .get("pageProps", {})
            .get("pageInformation", {})
        )
        if not isinstance(pi, dict):
            continue
        pub_name = str((pi.get("publisher") or {}).get("name") or "").strip()
        if not pub_name or not kaufda_publisher_matches_store(store, pub_name, search_query):
            continue
        viewer = (pi.get("brochures") or {}).get("viewer") or []
        out: list[dict[str, Any]] = []
        for entry in viewer if isinstance(viewer, list) else []:
            if not isinstance(entry, dict):
                continue
            cid = str(entry.get("contentId") or "").strip()
            if not cid:
                continue
            out.append(
                {
                    "id": cid,
                    "publisher_name": pub_name,
                    "title": str(entry.get("title") or "").strip(),
                    "page_count": 48,
                }
            )
        if out:
            return out
    return []


def _format_base_price_from_deals(deal: dict[str, Any]) -> str:
    raw = str(deal.get("priceByBaseUnit") or "").strip()
    if raw:
        return raw[:80]
    by_unit = deal.get("byUnit")
    if isinstance(by_unit, dict):
        unit = str(by_unit.get("unit") or "").strip()
        val = by_unit.get("price") or by_unit.get("min")
        if isinstance(val, (int, float)) and val > 0 and unit:
            return f"{float(val):.2f} €/{unit}".replace(".", ",")
    return ""


def _build_offer_from_content(
    store: str,
    content: dict[str, Any],
    default_valid_from: str,
    default_valid_until: str,
) -> dict[str, Any] | None:
    deals = content.get("deals") if isinstance(content.get("deals"), list) else []
    products = content.get("products") if isinstance(content.get("products"), list) else []

    sales_deal = next(
        (d for d in deals if isinstance(d, dict) and d.get("type") == "SALES_PRICE"),
        next((d for d in deals if isinstance(d, dict)), None),
    )
    reg_deal = next(
        (d for d in deals if isinstance(d, dict) and d.get("type") == "REGULAR_PRICE"),
        None,
    )
    if not sales_deal:
        return None

    price = _parse_price(sales_deal.get("min")) or _parse_price(sales_deal.get("max"))
    if price <= 0:
        return None

    raw_orig = (
        (_parse_price(reg_deal.get("min")) or _parse_price(reg_deal.get("max")))
        if reg_deal
        else 0.0
    )
    orig_price = raw_orig if raw_orig > price else None

    first_prod = next((p for p in products if isinstance(p, dict)), None)
    raw_name = str(
        (first_prod or {}).get("name")
        or content.get("title")
        or (first_prod or {}).get("brandName")
        or ""
    ).strip()
    brand = str((first_prod or {}).get("brandName") or "").strip()
    if brand and raw_name and brand.lower() not in raw_name.lower():
        product_title = html.unescape(f"{brand} {raw_name}")
    else:
        product_title = html.unescape(raw_name)
    product_title = re.sub(r"\s+", " ", product_title).strip()[:140]
    if not product_title:
        return None

    raw_desc = html.unescape(
        str((first_prod or {}).get("description") or sales_deal.get("description") or "")
    )
    raw_desc = re.sub(r"\s+", " ", raw_desc).strip()
    unit_match = re.search(
        r"(\d+(?:[.,]\d+)?\s*(?:x\s*\d+(?:[.,]\d+)?\s*)?(?:kg|g|mg|l|ml|cl|stück|st\.|beutel|pack|rollen|tabs|dose|flasche|glas))\b",
        raw_desc,
        re.IGNORECASE,
    )
    unit = unit_match.group(1).strip() if unit_match else (raw_desc[:50] if len(raw_desc) <= 45 else "")
    base_price = _format_base_price_from_deals(sales_deal)

    images = content.get("images") if isinstance(content.get("images"), list) else []
    img_url = ""
    for img in images:
        if isinstance(img, dict) and isinstance(img.get("url"), str) and img["url"].startswith(("http://", "https://")):
            img_url = img["url"].strip()
            break
    if not img_url:
        content_url = str(content.get("url") or "").strip()
        if content_url.startswith(("http://", "https://")):
            img_url = urljoin("https://content-viewer-be.kaufda.de/", content_url)

    cats = (
        (first_prod or {}).get("categories")
        if isinstance((first_prod or {}).get("categories"), list)
        else []
    )
    raw_cat = str((cats[0] or {}).get("name") or "") if cats and isinstance(cats[0], dict) else ""

    sale_label = str(content.get("discountLabel") or "").strip()[:60]
    entry: dict[str, Any] = {
        "store": store,
        "product": product_title,
        "price": price,
        "unit": unit[:60],
        "base_price": base_price,
        "valid_from": default_valid_from,
        "valid_until": default_valid_until,
        "sale_label": sale_label,
        "offer_category": raw_cat[:80],
        "image_url": img_url,
    }
    if orig_price is not None:
        entry["original_price"] = orig_price
    return entry


def _extract_offers_from_brochure_pages(
    brochure_id: str,
    store: str,
    coords: tuple[float, float],
    max_offers: int,
) -> tuple[list[dict[str, Any]], int]:
    out: list[dict[str, Any]] = []
    pages_fetched = 0
    lat, lng = coords

    for page_start in (0, 40):
        if len(out) >= max_offers:
            break
        page_end = page_start + 39
        url = (
            f"https://content-viewer-be.kaufda.de/v1/brochures/{quote(brochure_id)}/pages"
            f"?lat={lat:.4f}&lng={lng:.4f}&pageStart={page_start}&pageEnd={page_end}"
        )
        data, http_status, _ = safe_http_get_json_status(
            url,
            headers=_kaufda_headers(),
            timeout=9.0,
            allow_private=False,
        )
        if not (200 <= http_status < 300) or not isinstance(data, dict):
            break
        pages = data.get("pages")
        if not isinstance(pages, list) or not pages:
            break
        pages_fetched += 1

        pubs = data.get("publicationProfiles") if isinstance(data.get("publicationProfiles"), list) else []
        validity = (pubs[0] or {}).get("validity") if pubs and isinstance(pubs[0], dict) else {}
        if not isinstance(validity, dict):
            validity = {}
        valid_from = str(validity.get("start") or "")[:10]
        valid_until = str(validity.get("end") or "")[:10]

        for page in pages:
            if len(out) >= max_offers:
                break
            contents = page.get("contents") if isinstance(page, dict) else None
            if not isinstance(contents, list):
                continue
            for item in contents:
                if len(out) >= max_offers:
                    break
                if isinstance(item, dict) and isinstance(item.get("content"), dict):
                    rec = _build_offer_from_content(
                        store,
                        item["content"],
                        valid_from,
                        valid_until,
                    )
                    if rec:
                        out.append(rec)
        if len(pages) < 40:
            break

    return out, pages_fetched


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
    env_cap = int(os.getenv("SPARKUECHE_MAX_OFFERS_PER_STORE") or "900")
    cap = max(40, min(1500, int(max_offers) if max_offers is not None else env_cap))

    coords = _geocode_zip_to_coords(plz)
    near_brochures = _get_kaufda_brochures_near(plz, coords)
    matching = [
        b
        for b in near_brochures
        if kaufda_publisher_matches_store(store, b["publisher_name"], search_query)
    ]
    if not matching:
        matching = _get_fallback_brochures_from_store_page(store, search_query)

    if not matching:
        return [], {"pages_fetched": 0, "truncated": False, "error": ""}

    collected: list[dict[str, Any]] = []
    pages_fetched = 0
    for brochure in matching[:3]:
        if len(collected) >= cap:
            break
        offers, pages = _extract_offers_from_brochure_pages(
            brochure["id"],
            store,
            coords,
            cap - len(collected),
        )
        pages_fetched += pages
        collected.extend(offers)

    return collected, {
        "pages_fetched": pages_fetched,
        "truncated": len(collected) >= cap,
        "error": "",
    }


def fetch(store: str, *, zip_code: str = "85635", limit: int | None = None) -> list[dict[str, Any]]:
    items, _ = fetch_with_meta(store, zip_code=zip_code, max_offers=limit)
    return items
