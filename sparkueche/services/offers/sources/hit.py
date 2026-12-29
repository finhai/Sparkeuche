"""HIT Markt Direkt-Angebotsquelle über PLZ-Filialsuche & eingebettete Angebotsdaten."""

from __future__ import annotations

import html
import json
import logging
import math
import os
import re
import threading
import time
from typing import Any
from urllib.parse import urljoin

from services.net_safety import BROWSER_USER_AGENT, safe_get
from services.offers.base import store_matches
from services.offers.sources.custom_web import _parse_price
from services.offers.app_requirement import detect_offer_app_requirement
from services.offers.sources.kaufda import _geocode_zip_to_coords

logger = logging.getLogger(__name__)

_HIT_MAERKTE_URL = "https://www.hit.de/maerkte"
_STORES_TTL_S = 12 * 60 * 60
_PLZ_RE = re.compile(r"^\d{5}$")
_DATA_STORES_RE = re.compile(r'data-stores="([^"]+)"', re.IGNORECASE)
_CARD_RE = re.compile(
    r'<a\b[^>]+href=["\'](https://www\.hit\.de/angebot/\d+[^"\']*)["\'][^>]*>(.*?)</a>',
    re.DOTALL | re.IGNORECASE,
)
_DATA_LEAFLET_RE = re.compile(r'data-leaflet="([^"]+)"', re.IGNORECASE)
_IMG_SRC_RE = re.compile(r'<img\b[^>]+src=["\']([^"\']+)["\']', re.IGNORECASE)
_BASE_PRICE_RE = re.compile(
    r"\(\s*(\d+(?:[.,]\d+)?\s*(?:kg|g|l|ml|wl|stk\.?|stück))\s*=\s*(\d+(?:[.,]\d+)?)\s*(?:€|eur)?\s*\)",
    re.IGNORECASE,
)
_UNIT_LINE_RE = re.compile(
    r"\b\d+(?:[.,]\d+)?\s*(?:x\s*\d+(?:[.,]\d+)?\s*)?"
    r"(?:kg|g|mg|l|ml|cl|stk\.?|stück|pack(?:ung)?|beutel|dose|flasche|glas|becher|schale|netz|bund|kasten|kiste|rollen|tabs|wl)\b",
    re.IGNORECASE,
)

_HIT_LOCK = threading.Lock()
_STORES_CACHE: tuple[float, list[dict[str, Any]]] | None = None


def supports_store(store: str) -> bool:
    return store_matches(store, "Hit")


def _headers() -> dict[str, str]:
    return {
        "User-Agent": BROWSER_USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "de-DE,de;q=0.9,en;q=0.8",
        "Referer": "https://www.hit.de/",
    }


def _load_hit_stores() -> tuple[list[dict[str, Any]], str]:
    global _STORES_CACHE
    now = time.time()
    with _HIT_LOCK:
        if _STORES_CACHE is not None and _STORES_CACHE[0] > now:
            return _STORES_CACHE[1], ""

    try:
        status, _, body, _ = safe_get(
            _HIT_MAERKTE_URL,
            headers=_headers(),
            timeout=10.0,
            allow_private=False,
            max_bytes=6 * 1024 * 1024,
        )
    except Exception as exc:
        return [], f"HIT direkt: {type(exc).__name__}"

    if status != 200 or not body:
        return [], f"HIT direkt: HTTP {status}"

    html_text = body.decode("utf-8", errors="replace")
    match = _DATA_STORES_RE.search(html_text)
    if not match:
        return [], "HIT direkt: Filialverzeichnis nicht gefunden."

    try:
        raw_stores = json.loads(html.unescape(match.group(1)))
    except ValueError:
        return [], "HIT direkt: Ungültiges Filial-JSON."

    if not isinstance(raw_stores, list):
        return [], "HIT direkt: Unerwartetes Filialformat."

    stores: list[dict[str, Any]] = []
    for raw in raw_stores:
        if not isinstance(raw, dict):
            continue
        url = str(raw.get("url") or "").strip()
        if not url.startswith("https://www.hit.de/"):
            continue
        loc = raw.get("location") if isinstance(raw.get("location"), dict) else {}
        try:
            lat = float(loc.get("latitude"))
            lng = float(loc.get("longitude"))
        except (TypeError, ValueError):
            continue
        stores.append(
            {
                "url": url.rstrip("/"),
                "name": str(raw.get("name") or "").strip(),
                "zip": str(raw.get("zip") or "").strip(),
                "city": str(raw.get("city") or "").strip(),
                "lat": lat,
                "lng": lng,
            }
        )

    if stores:
        with _HIT_LOCK:
            _STORES_CACHE = (now + _STORES_TTL_S, stores)
    return stores, "" if stores else "HIT direkt: Keine Filialen gefunden."


def _select_nearest_hit_store(
    stores: list[dict[str, Any]],
    zip_code: str,
) -> dict[str, Any] | None:
    if not stores:
        return None
    clean_zip = (zip_code or "").strip()
    for st in stores:
        if st.get("zip") == clean_zip:
            return st
    ref_lat, ref_lng = _geocode_zip_to_coords(clean_zip)
    cos_lat = math.cos(math.radians(ref_lat))
    return min(
        stores,
        key=lambda st: math.hypot(float(st["lat"]) - ref_lat, (float(st["lng"]) - ref_lng) * cos_lat),
    )


def _format_hit_base_price(ref_unit_raw: str, eur_raw: str) -> str:
    ref = re.sub(r"\s+", "", ref_unit_raw or "")
    eur = _parse_price(eur_raw)
    if not ref or eur <= 0:
        return ""
    price_str = f"{eur:.2f}".replace(".", ",")
    if ref.startswith("1") and len(ref) > 1 and not ref[1].isdigit():
        return f"{price_str} €/{ref[1:]}"
    return f"{price_str} € / {ref}"


def _split_hit_text(raw_text: str) -> tuple[str, str, str]:
    unit = ""
    base_price = ""
    note_parts: list[str] = []
    lines = [re.sub(r"\s+", " ", ln).strip() for ln in (raw_text or "").splitlines()]
    for line in lines:
        if not line:
            continue
        bp_match = _BASE_PRICE_RE.search(line)
        if bp_match:
            if not base_price:
                base_price = _format_hit_base_price(bp_match.group(1), bp_match.group(2))
            remainder = (line[: bp_match.start()] + " " + line[bp_match.end() :]).strip()
            if not remainder:
                continue
            line = remainder
        if not unit and _UNIT_LINE_RE.search(line):
            unit = line[:60]
        elif not unit and len(line) <= 28 and any(ch.isdigit() for ch in line):
            unit = line[:60]
        else:
            note_parts.append(line)
    return unit, base_price[:80], " · ".join(note_parts)[:240]


def parse_hit_angebote_html(
    html_text: str,
    *,
    store: str = "Hit",
    base_url: str = "https://www.hit.de/angebote",
    max_offers: int = 900,
) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for match in _CARD_RE.finditer(html_text or ""):
        if len(out) >= max_offers:
            break
        block = match.group(2)
        dl_match = _DATA_LEAFLET_RE.search(block)
        if not dl_match:
            continue
        try:
            payload = json.loads(html.unescape(dl_match.group(1)))
        except ValueError:
            continue
        if not isinstance(payload, dict):
            continue

        lid = str(payload.get("id") or "").strip()
        if lid and lid in seen_ids:
            continue
        if lid:
            seen_ids.add(lid)

        raw_headline = str(payload.get("headline") or "").strip()
        product = re.sub(r"\s+", " ", html.unescape(raw_headline.replace("\n", " "))).strip()[:140]
        if len(product) < 2:
            continue

        price = _parse_price(payload.get("price"))
        price_tag = payload.get("priceTag") if isinstance(payload.get("priceTag"), dict) else {}
        if price <= 0 and price_tag:
            euro = str(price_tag.get("priceEuro") or "").strip()
            cent = str(price_tag.get("priceCent") or "").strip()
            if euro.isdigit() and cent.isdigit():
                price = _parse_price(f"{euro}.{cent}")
        if price <= 0 or price > 5000:
            continue

        orig_price: float | None = None
        if payload.get("stringBeforePriceIsStrikethrough") and payload.get("stringBeforePrice"):
            cand = _parse_price(str(payload.get("stringBeforePrice")))
            if cand > price:
                orig_price = cand
        if orig_price is None and price_tag.get("priceStrikeThroughText"):
            cand = _parse_price(str(price_tag["priceStrikeThroughText"]))
            if cand > price:
                orig_price = cand
        if orig_price is None:
            for cand_txt in (
                str(price_tag.get("badgeBelowText") or ""),
                str(payload.get("stringBelowPrice") or ""),
            ):
                if "preis" in cand_txt.lower() or "uvp" in cand_txt.lower() or "vorwoche" in cand_txt.lower():
                    cand = _parse_price(cand_txt)
                    if cand > price:
                        orig_price = cand
                        break

        unit, base_price, text_note = _split_hit_text(str(payload.get("text") or payload.get("overview") or ""))
        cat_obj = payload.get("category") if isinstance(payload.get("category"), dict) else {}
        raw_cat = str(cat_obj.get("name") or "").strip()[:80]

        img_url = ""
        img_match = _IMG_SRC_RE.search(block)
        if img_match:
            cand_img = urljoin(base_url, html.unescape(img_match.group(1).strip()))
            if cand_img.startswith(("http://", "https://")):
                img_url = cand_img

        sale_label = ""
        if orig_price is not None and orig_price > price:
            pct = int(round((1.0 - (price / orig_price)) * 100))
            if 1 <= pct <= 95:
                sale_label = f"-{pct}%"
        if not sale_label:
            badge = str(payload.get("badgeText") or price_tag.get("badgeText") or "").strip()
            if badge and badge.upper() not in ("AKTION!", "AKTION"):
                sale_label = badge[:60]

        extra_cond = " · ".join(
            str(v).strip()
            for v in (
                price_tag.get("badgeText"),
                price_tag.get("badgeBelowText"),
                payload.get("badgeText"),
                payload.get("stringBeforePrice"),
                payload.get("stringBelowPrice"),
                text_note,
            )
            if v and str(v).strip()
        )
        app_req = detect_offer_app_requirement(
            store=store,
            product=product,
            sale_label=sale_label,
            note=text_note,
            conditions=extra_cond,
        )
        entry: dict[str, Any] = {
            "store": store,
            "product": product,
            "price": price,
            "unit": unit,
            "base_price": base_price,
            "valid_from": str(payload.get("validFrom") or "")[:10],
            "valid_until": str(payload.get("validTo") or "")[:10],
            "sale_label": sale_label,
            "note": text_note,
            "offer_category": raw_cat,
            "image_url": img_url,
        }
        if app_req:
            entry["requires_app"] = True
            entry["app_program"] = app_req["app_program"]
            if app_req.get("non_app_price") and float(app_req["non_app_price"]) > price:
                entry["non_app_price"] = float(app_req["non_app_price"])
        if orig_price is not None:
            entry["original_price"] = orig_price
        out.append(entry)

    return out


def fetch_with_meta(
    store: str = "Hit",
    *,
    zip_code: str = "85635",
    max_offers: int | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    if not supports_store(store):
        return [], {"pages_fetched": 0, "truncated": False, "error": ""}

    plz = (zip_code or "").strip()
    if not _PLZ_RE.fullmatch(plz):
        plz = "85635"
    try:
        env_cap = int(os.getenv("SPARKUECHE_MAX_OFFERS_PER_STORE") or "900")
    except ValueError:
        env_cap = 900
    cap = max(40, min(1500, int(max_offers) if max_offers is not None else env_cap))

    stores, store_err = _load_hit_stores()
    if store_err and not stores:
        return [], {"pages_fetched": 0, "truncated": False, "error": store_err}

    nearest = _select_nearest_hit_store(stores, plz)
    if not nearest:
        return [], {"pages_fetched": 0, "truncated": False, "error": "HIT direkt: Keine passende Filiale gefunden."}

    target_url = f"{nearest['url']}/angebote"
    try:
        status, _, body, final_url = safe_get(
            target_url,
            headers=_headers(),
            timeout=15.0,
            allow_private=False,
            max_bytes=12 * 1024 * 1024,
        )
    except Exception as exc:
        logger.warning("[hit] Abruf für %s (%s) fehlgeschlagen: %s", store, target_url, exc)
        return [], {"pages_fetched": 0, "truncated": False, "error": f"HIT direkt: {type(exc).__name__}"}

    if status != 200 or not body:
        return [], {"pages_fetched": 0, "truncated": False, "error": f"HIT direkt: HTTP {status}"}

    html_text = body.decode("utf-8", errors="replace")
    offers = parse_hit_angebote_html(
        html_text,
        store=store,
        base_url=final_url or target_url,
        max_offers=cap,
    )
    if not offers:
        return [], {
            "pages_fetched": 1,
            "truncated": False,
            "error": "HIT direkt: Keine aktuellen Angebotskarten gefunden.",
        }

    return offers, {
        "pages_fetched": 1,
        "truncated": len(offers) >= cap,
        "error": "",
    }


def fetch(store: str = "Hit", *, zip_code: str = "85635", limit: int | None = None) -> list[dict[str, Any]]:
    items, _ = fetch_with_meta(store, zip_code=zip_code, max_offers=limit)
    return items
