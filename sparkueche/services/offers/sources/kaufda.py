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
from urllib.parse import quote

from services.net_safety import BROWSER_USER_AGENT, safe_get, safe_http_get_json_status
from services.offers.app_requirement import detect_offer_app_requirement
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
_RING_OFFSET_CACHE: dict[str, tuple[float, int, list[dict[str, Any]]]] = {}

_NEARBY_RING_OFFSETS: tuple[tuple[float, float], ...] = (
    (0.0, -0.03),
    (0.0, 0.03),
    (0.035, 0.0),
    (-0.035, 0.0),
    (0.045, -0.045),
    (0.045, 0.045),
    (-0.045, -0.045),
    (-0.045, 0.045),
)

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


def _fetch_kaufda_brochures_at_point(
    lat: float,
    lng: float,
    *,
    max_pages: int = 2,
) -> list[dict[str, Any]]:
    brochures: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for page in range(max_pages):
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
                    "lat": lat,
                    "lng": lng,
                }
            )
        if len(items) < 100:
            break
    return brochures


def _get_kaufda_brochures_near(zip_code: str, coords: tuple[float, float]) -> list[dict[str, Any]]:
    now = time.time()
    with _CACHE_LOCK:
        cached = _BROCHURES_CACHE.get(zip_code)
        if cached and cached[0] > now:
            return cached[1]

    lat, lng = coords
    brochures = _fetch_kaufda_brochures_at_point(lat, lng, max_pages=2)
    if brochures:
        with _CACHE_LOCK:
            _BROCHURES_CACHE[zip_code] = (now + _BROCHURE_TTL_S, brochures)
    return brochures


def _get_kaufda_brochures_in_nearby_ring(
    zip_code: str,
    coords: tuple[float, float],
    store: str,
    search_query: str = "",
) -> list[dict[str, Any]]:
    """Sucht in benachbarten Umkreis-Koordinaten (~2–5 km), falls das PLZ-Zentrum keinen Treffer liefert."""
    now = time.time()
    with _CACHE_LOCK:
        ring_entry = _RING_OFFSET_CACHE.get(zip_code)
        if ring_entry and ring_entry[0] > now:
            next_idx = ring_entry[1]
            ring_brochures = list(ring_entry[2])
        else:
            next_idx = 0
            ring_brochures = []

    matched = [
        b
        for b in ring_brochures
        if kaufda_publisher_matches_store(store, b["publisher_name"], search_query)
    ]
    if matched or next_idx >= len(_NEARBY_RING_OFFSETS):
        return matched

    seen_ids = {b["id"] for b in ring_brochures}
    base_lat, base_lng = coords
    while next_idx < len(_NEARBY_RING_OFFSETS):
        d_lat, d_lng = _NEARBY_RING_OFFSETS[next_idx]
        next_idx += 1
        point_items = _fetch_kaufda_brochures_at_point(base_lat + d_lat, base_lng + d_lng, max_pages=1)
        if not point_items and not ring_brochures and next_idx == 1:
            break
        for b in point_items:
            if b["id"] not in seen_ids:
                seen_ids.add(b["id"])
                ring_brochures.append(b)
        matched = [
            b
            for b in ring_brochures
            if kaufda_publisher_matches_store(store, b["publisher_name"], search_query)
        ]
        if matched:
            break

    with _CACHE_LOCK:
        _RING_OFFSET_CACHE[zip_code] = (now + _BROCHURE_TTL_S, next_idx, ring_brochures)
    return matched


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
        props = nd.get("props") if isinstance(nd, dict) else None
        page_props = props.get("pageProps") if isinstance(props, dict) else None
        pi = page_props.get("pageInformation") if isinstance(page_props, dict) else None
        if not isinstance(pi, dict):
            continue
        pub_obj = pi.get("publisher") if isinstance(pi.get("publisher"), dict) else {}
        pub_name = str(pub_obj.get("name") or "").strip()
        if not pub_name or not kaufda_publisher_matches_store(store, pub_name, search_query):
            continue
        brochures_obj = pi.get("brochures") if isinstance(pi.get("brochures"), dict) else {}
        viewer = brochures_obj.get("viewer")
        others = brochures_obj.get("others")
        candidates = (
            list(viewer) if isinstance(viewer, list) and viewer else (list(others) if isinstance(others, list) else [])
        )
        out: list[dict[str, Any]] = []
        for entry in candidates:
            if not isinstance(entry, dict):
                continue
            cid = str(entry.get("contentId") or entry.get("id") or "").strip()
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
    raw = str(deal.get("priceByBaseUnit") or "").strip().strip("()")
    if raw:
        return raw[:80]
    by_unit = deal.get("byUnit")
    if isinstance(by_unit, dict):
        unit = str(by_unit.get("unit") or "").strip()
        val = by_unit.get("price") or by_unit.get("min")
        if isinstance(val, (int, float)) and val > 0 and unit:
            return f"{float(val):.2f} €/{unit}".replace(".", ",")
    return ""


def _extract_product_unit(prod: dict[str, Any], sales_deal: dict[str, Any]) -> str:
    raw_desc_obj = prod.get("description")
    if isinstance(raw_desc_obj, list):
        parts = [
            html.unescape(str(b.get("paragraph") or "")).strip()
            for b in raw_desc_obj
            if isinstance(b, dict) and b.get("paragraph")
        ]
        raw_desc = " ".join(parts)
    else:
        raw_desc = html.unescape(str(raw_desc_obj or sales_deal.get("description") or ""))
    raw_desc = re.sub(r"\s+", " ", raw_desc).strip()
    if not raw_desc:
        return ""
    if len(raw_desc) <= 60:
        return raw_desc
    unit_match = re.search(
        r"(\d+(?:[.,]\d+)?\s*(?:x\s*\d+(?:[.,]\d+)?\s*)?"
        r"(?:kg|g|mg|l|ml|cl|stück|st\.|beutel|pack|pckg\.?|rollen|tabs|dose|flasche|glas))\b",
        raw_desc,
        re.IGNORECASE,
    )
    return unit_match.group(1).strip()[:60] if unit_match else raw_desc[:60]


def _parse_kaufda_offer_node(
    node: dict[str, Any],
    store: str,
    default_valid_from: str = "",
    default_valid_until: str = "",
) -> list[dict[str, Any]]:
    content = node.get("content") if isinstance(node.get("content"), dict) else node
    if not isinstance(content, dict):
        return []

    raw_products = content.get("products")
    raw_deals = content.get("deals")
    products = [p for p in raw_products if isinstance(p, dict)] if isinstance(raw_products, list) else []
    deals = [d for d in raw_deals if isinstance(d, dict)] if isinstance(raw_deals, list) else []
    if not products or not deals:
        return []

    sales_deals = [d for d in deals if str(d.get("type") or "").upper() == "SALES_PRICE"]
    regular_deals = [d for d in deals if str(d.get("type") or "").upper() == "REGULAR_PRICE"]
    fallback_deal = sales_deals[0] if sales_deals else deals[0]
    fallback_reg = regular_deals[0] if regular_deals else None

    pubs = content.get("publicationProfiles") if isinstance(content.get("publicationProfiles"), list) else []
    first_pub = pubs[0] if pubs and isinstance(pubs[0], dict) else {}
    validity = first_pub.get("validity") if isinstance(first_pub.get("validity"), dict) else {}
    valid_from = str(validity.get("startDate") or validity.get("start") or default_valid_from or "")[:10]
    valid_until = str(validity.get("endDate") or validity.get("end") or default_valid_until or "")[:10]

    disc_obj = content.get("discountLabel") if isinstance(content.get("discountLabel"), dict) else None
    shared_discount_pct = 0
    if disc_obj and "PERCENTAGE" in str(disc_obj.get("type") or "").upper():
        try:
            shared_discount_pct = max(0, int(float(disc_obj.get("value") or 0)))
        except (TypeError, ValueError):
            shared_discount_pct = 0

    shared_img = ""
    raw_shared_img = content.get("image")
    if isinstance(raw_shared_img, str) and raw_shared_img.strip().startswith(("http://", "https://")):
        shared_img = raw_shared_img.strip()
    if not shared_img and isinstance(content.get("images"), list):
        for img in content["images"]:
            if isinstance(img, dict):
                cand = str(img.get("url") or "").strip()
                if cand.startswith(("http://", "https://")):
                    shared_img = cand
                    break

    out: list[dict[str, Any]] = []
    for idx, prod in enumerate(products):
        raw_name = html.unescape(str(prod.get("name") or "")).strip()
        raw_name = re.sub(r"\s+", " ", raw_name).strip()
        if len(raw_name) < 2:
            continue
        brand = html.unescape(str(prod.get("brandName") or "")).strip()
        if brand and brand.lower() not in raw_name.lower():
            product_title = f"{brand} {raw_name}"
        else:
            product_title = raw_name
        product_title = re.sub(r"\s+", " ", product_title).strip()[:140]

        raw_name_low = raw_name.lower()
        matched_sales = next(
            (d for d in sales_deals if raw_name_low in str(d.get("description") or "").lower()),
            sales_deals[idx] if idx < len(sales_deals) else fallback_deal,
        )
        raw_price = matched_sales.get("min") if matched_sales.get("min") is not None else matched_sales.get("max")
        price = _parse_price(raw_price)
        if price <= 0 or price > 5000:
            continue

        matched_reg = next(
            (d for d in regular_deals if raw_name_low in str(d.get("description") or "").lower()),
            regular_deals[idx] if idx < len(regular_deals) else fallback_reg,
        )
        orig_price: float | None = None
        if isinstance(matched_reg, dict):
            raw_reg = matched_reg.get("min") if matched_reg.get("min") is not None else matched_reg.get("max")
            cand_reg = _parse_price(raw_reg)
            if cand_reg > price:
                orig_price = cand_reg

        unit = _extract_product_unit(prod, matched_sales)
        base_price = _format_base_price_from_deals(matched_sales)

        prod_imgs = prod.get("images") if isinstance(prod.get("images"), list) else []
        prod_img_url = ""
        for p_img in prod_imgs:
            if isinstance(p_img, dict):
                cand = str(p_img.get("url") or "").strip()
                if cand.startswith(("http://", "https://")):
                    prod_img_url = cand
                    break
        img_url = prod_img_url or shared_img

        cat_paths = prod.get("categoryPaths") if isinstance(prod.get("categoryPaths"), list) else None
        if cat_paths is None and isinstance(prod.get("categories"), list):
            cat_paths = prod["categories"]
        raw_cat = " > ".join(
            str(c.get("name") or "").strip()
            for c in (cat_paths or [])
            if isinstance(c, dict) and c.get("name")
        ).strip()

        disc_pct = (
            int(round((1.0 - (price / orig_price)) * 100))
            if (orig_price is not None and orig_price > price)
            else shared_discount_pct
        )
        sale_label = f"-{disc_pct}%" if disc_pct >= 5 else ""
        if not sale_label and isinstance(content.get("discountLabel"), str):
            sale_label = str(content.get("discountLabel") or "").strip()[:60]

        extra_cond = " · ".join(
            re.sub(r"\s+", " ", html.unescape(str(v))).strip()
            for v in (
                matched_sales.get("description"),
                matched_sales.get("conditions"),
                matched_sales.get("note"),
                matched_sales.get("label"),
                content.get("conditions"),
                content.get("note"),
                content.get("footnote"),
                prod.get("note"),
                content.get("discountLabel") if isinstance(content.get("discountLabel"), str) else "",
            )
            if isinstance(v, str) and v.strip()
        )
        app_req = detect_offer_app_requirement(
            store=store,
            product=product_title,
            sale_label=sale_label,
            description=unit,
            conditions=extra_cond,
        )
        entry: dict[str, Any] = {
            "store": store,
            "product": product_title,
            "price": price,
            "unit": unit[:60],
            "base_price": base_price,
            "valid_from": valid_from,
            "valid_until": valid_until,
            "sale_label": sale_label,
            "offer_category": raw_cat[:240],
            "image_url": img_url,
        }
        if app_req:
            entry["requires_app"] = True
            entry["app_program"] = app_req["app_program"]
            if extra_cond:
                entry["note"] = extra_cond[:160]
            if app_req.get("non_app_price") and float(app_req["non_app_price"]) > price:
                entry["non_app_price"] = float(app_req["non_app_price"])
        if orig_price is not None:
            entry["original_price"] = orig_price
        out.append(entry)

    return out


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

        # KaufDA content-viewer-be returns {"contents": [{"offers": [...]}]}
        raw_pages = data.get("contents")
        if not isinstance(raw_pages, list):
            raw_pages = data.get("pages")
        if not isinstance(raw_pages, list) or not raw_pages:
            break
        pages_fetched += 1

        pubs = data.get("publicationProfiles") if isinstance(data.get("publicationProfiles"), list) else []
        first_pub = pubs[0] if pubs and isinstance(pubs[0], dict) else {}
        validity = first_pub.get("validity") if isinstance(first_pub.get("validity"), dict) else {}
        default_valid_from = str(validity.get("startDate") or validity.get("start") or "")[:10]
        default_valid_until = str(validity.get("endDate") or validity.get("end") or "")[:10]

        for pg in raw_pages:
            if len(out) >= max_offers:
                break
            if not isinstance(pg, dict):
                continue
            page_offers = pg.get("offers")
            if isinstance(page_offers, list):
                for raw_offer in page_offers:
                    if len(out) >= max_offers:
                        break
                    if not isinstance(raw_offer, dict):
                        continue
                    for rec in _parse_kaufda_offer_node(
                        raw_offer,
                        store,
                        default_valid_from=default_valid_from,
                        default_valid_until=default_valid_until,
                    ):
                        out.append(rec)
                        if len(out) >= max_offers:
                            break
            else:
                # Legacy fallback if "contents" contains nested "content" items directly
                nested = pg.get("contents")
                if isinstance(nested, list):
                    for item in nested:
                        if len(out) >= max_offers:
                            break
                        if isinstance(item, dict):
                            for rec in _parse_kaufda_offer_node(
                                item,
                                store,
                                default_valid_from=default_valid_from,
                                default_valid_until=default_valid_until,
                            ):
                                out.append(rec)
                                if len(out) >= max_offers:
                                    break
        if len(raw_pages) < 40:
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
    try:
        env_cap = int(os.getenv("SPARKUECHE_MAX_OFFERS_PER_STORE") or "900")
    except ValueError:
        env_cap = 900
    cap = max(40, min(1500, int(max_offers) if max_offers is not None else env_cap))

    pages_fetched = 0
    try:
        coords = _geocode_zip_to_coords(plz)
        near_brochures = _get_kaufda_brochures_near(plz, coords)
        matching = [
            b
            for b in near_brochures
            if kaufda_publisher_matches_store(store, b["publisher_name"], search_query)
        ]
        if not matching:
            matching = _get_kaufda_brochures_in_nearby_ring(plz, coords, store, search_query)
        if not matching:
            matching = _get_fallback_brochures_from_store_page(store, search_query)

        if not matching:
            return [], {"pages_fetched": 0, "truncated": False, "error": ""}

        collected: list[dict[str, Any]] = []
        for brochure in matching[:3]:
            if len(collected) >= cap:
                break
            b_coords = (
                float(brochure.get("lat", coords[0])),
                float(brochure.get("lng", coords[1])),
            )
            offers, pages = _extract_offers_from_brochure_pages(
                brochure["id"],
                store,
                b_coords,
                cap - len(collected),
            )
            pages_fetched += pages
            collected.extend(offers)

        return collected, {
            "pages_fetched": pages_fetched,
            "truncated": len(collected) >= cap,
            "error": "",
        }
    except Exception as exc:
        logger.warning("[kaufda] Abruf für %s fehlgeschlagen: %s", store, exc)
        return [], {
            "pages_fetched": pages_fetched,
            "truncated": False,
            "error": f"KaufDA: {type(exc).__name__}",
        }


def fetch(store: str, *, zip_code: str = "85635", limit: int | None = None) -> list[dict[str, Any]]:
    items, _ = fetch_with_meta(store, zip_code=zip_code, max_offers=limit)
    return items
