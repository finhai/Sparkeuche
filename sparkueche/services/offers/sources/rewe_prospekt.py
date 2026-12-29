"""REWE-Prospekt-Angebotsquelle — App-API + Web-Fallback + Fehlerstatus."""

from __future__ import annotations

import logging
import os
from typing import Any

from config import DEFAULT_REWE_MARKET_ID
from services.location import sanitize_rewe_market_id
from services.net_safety import BROWSER_USER_AGENT, safe_get, safe_http_get_json_status
from services.offers.app_requirement import detect_offer_app_requirement
from services.offers.sources.custom_web import extract_jsonld_offers
from services.offers.sources.penny import extract_embedded_json_offers

logger = logging.getLogger(__name__)


def _parse_stationary_api_payload(data: dict[str, Any], *, raw_cap: int) -> list[dict[str, Any]]:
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
            sale_label = str(price_data.get("discount") or "").strip()[:60]
            raw_tags = [str(t).strip() for t in (raw.get("tags") or []) if isinstance(t, str) and t.strip()]
            extra_cond = " · ".join(
                str(v).strip()
                for v in (
                    sale_label,
                    price_data.get("label"),
                    price_data.get("loyaltyText"),
                    raw.get("note"),
                    raw.get("loyaltyBonus"),
                    *raw_tags,
                )
                if v and str(v).strip()
            )
            app_req = detect_offer_app_requirement(
                store="Rewe",
                product=title,
                sale_label=sale_label,
                conditions=extra_cond,
            )
            entry: dict[str, Any] = {
                "store": "Rewe",
                "product": title,
                "price": price,
                "unit": subtitle,
                "base_price": base_price,
                "valid_from": valid_from,
                "valid_until": valid_until,
                "sale_label": sale_label,
                "offer_category": cat_title,
                "image_url": img_url,
            }
            if app_req:
                entry["requires_app"] = True
                entry["app_program"] = app_req["app_program"]
                if app_req.get("non_app_price") and float(app_req["non_app_price"]) > price:
                    entry["non_app_price"] = float(app_req["non_app_price"])
            if orig_price is not None:
                entry["original_price"] = orig_price
            results.append(entry)
    return results


def fetch_with_meta(*, market_id: str = DEFAULT_REWE_MARKET_ID) -> tuple[list[dict[str, Any]], str]:
    safe_market_id = sanitize_rewe_market_id(market_id) or DEFAULT_REWE_MARKET_ID
    raw_cap = int(os.getenv("SPARKUECHE_MAX_FLYER_PAGES") or "0")

    api_headers = {
        "User-Agent": BROWSER_USER_AGENT,
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "de-DE,de;q=0.9",
    }
    api_url = f"https://mobile-clients-api.rewe.de/api/stationary-offers/{safe_market_id}"
    data, api_status, api_err = safe_http_get_json_status(
        api_url,
        headers=api_headers,
        timeout=8.0,
        allow_private=False,
        max_bytes=8 * 1024 * 1024,
    )
    if isinstance(data, dict):
        parsed = _parse_stationary_api_payload(data, raw_cap=raw_cap)
        if parsed:
            return parsed, ""

    web_headers = {
        "User-Agent": BROWSER_USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "de-DE,de;q=0.9",
        "Referer": "https://www.rewe.de/",
    }
    try:
        web_status, _, web_body, final_url = safe_get(
            "https://www.rewe.de/angebote/",
            headers=web_headers,
            timeout=9.0,
            allow_private=False,
            max_bytes=4 * 1024 * 1024,
        )
        if web_status == 200 and web_body:
            html_text = web_body.decode("utf-8", errors="replace")
            web_offers = extract_jsonld_offers(html_text, "Rewe", base_url=final_url)
            if not web_offers:
                web_offers = extract_embedded_json_offers(html_text, "Rewe", base_url=final_url)
            if web_offers:
                return web_offers, ""
        elif web_status != 200 and api_err:
            logger.warning("[rewe] App-API (%s) & Web (%d) nicht nutzbar.", api_err, web_status)
    except Exception as exc:
        logger.debug("[rewe] Web-Fallback fehlgeschlagen: %s", exc)

    reason = f"REWE direkt: {api_err}" if api_err else (f"REWE direkt: HTTP {api_status}" if api_status else "")
    return [], reason


def fetch(*, market_id: str = DEFAULT_REWE_MARKET_ID) -> list[dict[str, Any]]:
    items, _ = fetch_with_meta(market_id=market_id)
    return items
