"""Öffentlicher Marktguru-Angebotsabruf mit Web-Keys, automatischer Key-Erneuerung, Paginierung & Streichpreisen."""

from __future__ import annotations

import logging
import os
import re
import threading
import time
from typing import Any
from urllib.parse import urlencode, urljoin

from services.net_safety import BROWSER_USER_AGENT, safe_get, safe_http_get_json_status
from services.offers.app_requirement import detect_offer_app_requirement

logger = logging.getLogger(__name__)

_PLZ_RE = re.compile(r"^\d{5}$")
_PAGE_SIZE = 60
_ADVERTISERS_TTL_S = 30 * 60

# Öffentliche Marktguru-Web-Client-Schlüssel (über MARKTGURU_CLIENT_KEY / MARKTGURU_API_KEY überschreibbar).
_DEFAULT_CLIENT_KEY = "WU/RH+PMGDi+gkZer3WbMelt6zcYHSTytNB7VpTia90="
_DEFAULT_API_KEY = "8Kk+pmbf7TgJ9nVj2cXeA7P5zBGv8iuutVVMRfOfvNE="
_KEY_LOCK = threading.Lock()
_CACHED_WEB_KEYS: tuple[str, str] | None = None
_ADVERTISERS_CACHE: dict[str, tuple[float, list[dict[str, str]]]] = {}

_CLIENT_KEY_RE = re.compile(
    r"""["']?(?:clientKey|x-clientkey)["']?\s*[:=]\s*["']([A-Za-z0-9+/=_-]{16,96})["']""",
    re.IGNORECASE,
)
_API_KEY_RE = re.compile(
    r"""["']?(?:apiKey|x-apikey)["']?\s*[:=]\s*["']([A-Za-z0-9+/=_-]{16,96})["']""",
    re.IGNORECASE,
)
_SCRIPT_SRC_RE = re.compile(r"""<script[^>]+src=["']([^"']+\.js(?:\?[^"']*)?)["']""", re.IGNORECASE)

_SEARCH_QUERY_FALLBACKS: dict[str, str] = {
    "aldi süd": "Aldi",
    "aldi nord": "Aldi",
    "netto marken-discount": "Netto",
    "netto (scottie)": "Netto",
    "denn's biomarkt": "Denns",
    "dm": "dm drogerie",
    "hit": "Hit Markt",
}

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


def _extract_keys_from_text(text: str) -> tuple[str, str] | None:
    if not text:
        return None
    ck = _CLIENT_KEY_RE.search(text)
    ak = _API_KEY_RE.search(text)
    if ck and ak:
        return ck.group(1).strip(), ak.group(1).strip()
    return None


def _get_marktguru_keys() -> tuple[str, str]:
    env_client = (os.getenv("MARKTGURU_CLIENT_KEY") or "").strip()
    env_api = (os.getenv("MARKTGURU_API_KEY") or "").strip()
    if env_client and env_api:
        return env_client, env_api
    with _KEY_LOCK:
        if _CACHED_WEB_KEYS is not None:
            return _CACHED_WEB_KEYS
    return _DEFAULT_CLIENT_KEY, _DEFAULT_API_KEY


def _refresh_marktguru_web_keys() -> tuple[str, str] | None:
    """Liest aktuelle clientKey/apiKey-Werte dynamisch von www.marktguru.de falls nötig."""
    global _CACHED_WEB_KEYS

    headers = {
        "User-Agent": BROWSER_USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "de-DE,de;q=0.9",
    }
    try:
        status, _, body, final_url = safe_get(
            "https://www.marktguru.de/",
            headers=headers,
            timeout=8.0,
            allow_private=False,
            max_bytes=2 * 1024 * 1024,
        )
    except Exception:
        return None
    if status != 200 or not body:
        return None
    html_text = body.decode("utf-8", errors="replace")
    found = _extract_keys_from_text(html_text)
    if found:
        with _KEY_LOCK:
            _CACHED_WEB_KEYS = found
        return found

    script_urls: list[str] = []
    for match in _SCRIPT_SRC_RE.finditer(html_text):
        src = match.group(1).strip()
        if not src:
            continue
        resolved = urljoin(final_url or "https://www.marktguru.de/", src)
        if resolved.startswith("https://") and resolved not in script_urls:
            script_urls.append(resolved)
    script_urls.sort(
        key=lambda u: 0 if any(tok in u.lower() for tok in ("main", "app", "index", "config", "bundle")) else 1
    )
    for script_url in script_urls[:4]:
        try:
            s_status, _, s_body, _ = safe_get(
                script_url,
                headers={"User-Agent": BROWSER_USER_AGENT, "Accept": "*/*"},
                timeout=8.0,
                allow_private=False,
                max_bytes=4 * 1024 * 1024,
            )
        except Exception:
            continue
        if s_status != 200 or not s_body:
            continue
        found = _extract_keys_from_text(s_body.decode("utf-8", errors="replace"))
        if found:
            with _KEY_LOCK:
                _CACHED_WEB_KEYS = found
            return found
    return None


def _build_api_headers(client_key: str, api_key: str) -> dict[str, str]:
    return {
        "User-Agent": BROWSER_USER_AGENT,
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "de-DE,de;q=0.9,en;q=0.8",
        "Origin": "https://www.marktguru.de",
        "Referer": "https://www.marktguru.de/",
        "x-clientkey": client_key,
        "x-apikey": api_key,
    }


def _advertiser_matches(store: str, advertiser_name: str, search_query: str = "") -> bool:
    s_low = (store or "").strip().lower()
    a_low = (advertiser_name or "").strip().lower()
    q_low = (search_query or "").strip().lower()
    if not a_low:
        return False
    if q_low and len(q_low) >= 2 and q_low in a_low:
        return True
    if not s_low:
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
    if s_low == "edeka":
        if "foodservice" in a_low:
            return False
        return a_low == "edeka" or a_low.startswith("edeka ") or "e center" in a_low or "e-center" in a_low
    if s_low == "rewe":
        if "reisen" in a_low:
            return False
        return a_low == "rewe" or a_low.startswith("rewe ")
    if s_low == "globus":
        if "baumarkt" in a_low:
            return False
        return a_low == "globus" or a_low.startswith("globus ")
    return any(alias in a_low for alias in aliases)


def _extract_image_url(raw: dict[str, Any]) -> str:
    images = raw.get("images")
    if isinstance(images, dict):
        cnt = images.get("count")
        if isinstance(cnt, (int, float)) and int(cnt) <= 0:
            return ""
    elif isinstance(images, list) and images:
        first = images[0]
        if isinstance(first, str) and first.startswith(("http://", "https://")):
            return first.strip()
        if isinstance(first, dict):
            for key in ("large", "medium", "url", "small"):
                val = str(first.get(key) or "").strip()
                if val.startswith(("http://", "https://")):
                    return val
    offer_id = raw.get("id")
    if offer_id is not None and str(offer_id).strip().isdigit():
        return f"https://mg2de.b-cdn.net/api/v1/offers/{str(offer_id).strip()}/images/default/0/large.webp"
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


def _fetch_marktguru_json_with_refresh(
    url: str,
    store: str,
    *,
    allow_key_refresh: bool,
) -> tuple[dict[str, Any] | None, int, str]:
    client_key, api_key = _get_marktguru_keys()
    req_headers = _build_api_headers(client_key, api_key)
    data, http_status, err_msg = safe_http_get_json_status(
        url,
        headers=req_headers,
        timeout=9.0,
        allow_private=False,
    )
    if http_status in (401, 403) and allow_key_refresh:
        logger.warning(
            "[marktguru] HTTP %d für %s — versuche Key-Aktualisierung über www.marktguru.de …",
            http_status,
            store,
        )
        refreshed = _refresh_marktguru_web_keys()
        if refreshed:
            req_headers = _build_api_headers(refreshed[0], refreshed[1])
            data, http_status, err_msg = safe_http_get_json_status(
                url,
                headers=req_headers,
                timeout=9.0,
                allow_private=False,
            )
    return data if isinstance(data, dict) else None, http_status, err_msg


def _get_marktguru_advertisers(
    plz: str,
    store: str,
    *,
    allow_key_refresh: bool,
) -> tuple[list[dict[str, str]], str]:
    now = time.time()
    with _KEY_LOCK:
        cached = _ADVERTISERS_CACHE.get(plz)
        if cached and cached[0] > now:
            return cached[1], ""

    advertisers: list[dict[str, str]] = []
    seen_ids: set[str] = set()
    last_error = ""
    tried_refresh = False
    for offset in range(0, 500, 100):
        params = urlencode(
            {
                "as": "web",
                "zipCode": plz,
                "limit": 100,
                "offset": offset,
            }
        )
        url = f"https://api.marktguru.de/api/v1/advertisers?{params}"
        data, _, err_msg = _fetch_marktguru_json_with_refresh(
            url,
            store,
            allow_key_refresh=allow_key_refresh and not tried_refresh,
        )
        tried_refresh = True
        if not isinstance(data, dict):
            if err_msg:
                last_error = f"Marktguru: {err_msg}"
            break
        results = data.get("results") or []
        if not isinstance(results, list):
            break
        for raw in results:
            if not isinstance(raw, dict) or raw.get("type") != "retailer":
                continue
            aid = str(raw.get("id") or "").strip()
            nested = raw.get("data") if isinstance(raw.get("data"), dict) else {}
            aname = str(nested.get("name") or "").strip()
            if not aid or not aname or aid in seen_ids:
                continue
            seen_ids.add(aid)
            advertisers.append({"id": aid, "name": aname})
        if len(results) < 100:
            break

    if advertisers:
        with _KEY_LOCK:
            _ADVERTISERS_CACHE[plz] = (now + _ADVERTISERS_TTL_S, advertisers)
    return advertisers, last_error


def _normalize_marktguru_item(
    raw: dict[str, Any],
    store: str,
    *,
    check_advertiser: bool,
    search_query: str = "",
) -> dict[str, Any] | None:
    if check_advertiser:
        adv_list = raw.get("advertisers") or []
        adv_name = (
            str(adv_list[0].get("name") or "") if (adv_list and isinstance(adv_list[0], dict)) else ""
        )
        if adv_name and not _advertiser_matches(store, adv_name, search_query):
            return None
    brand_obj = raw.get("brand")
    prod_obj = raw.get("product")
    raw_brand = str(brand_obj.get("name") or "").strip() if isinstance(brand_obj, dict) else ""
    brand = (
        ""
        if re.fullmatch(
            r"(?:thisisnobrand\d*|nobrand\d*|no\s*brand|ohne\s*marke|keine\s*marke|unbekannt)",
            raw_brand,
            re.IGNORECASE,
        )
        else raw_brand
    )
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
        return None
    if not product or price <= 0:
        return None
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
    cat_names = [
        str(c.get("name") or "").strip()
        for c in categories
        if isinstance(c, dict) and str(c.get("name") or "").strip()
    ]
    if desc and re.search(r"\b(?:alleinfuttermittel|ergänzungsfuttermittel)\b", desc, re.IGNORECASE):
        cat_names.append("Alleinfuttermittel")
    raw_cat = " > ".join(cat_names)
    valid_dates = raw.get("validityDates") or []
    first_date = valid_dates[0] if (valid_dates and isinstance(valid_dates[0], dict)) else {}
    valid_from = str(first_date.get("from") or "")[:10]
    valid_until = str(first_date.get("to") or "")[:10]
    sale_label = _extract_sale_label(raw)
    extra_cond = " · ".join(
        re.sub(r"\s+", " ", str(v)).strip()
        for v in (
            desc,
            raw.get("badge"),
            raw.get("promotionLabel"),
            raw.get("conditions"),
            raw.get("disclaimer"),
            raw.get("footnote"),
            raw.get("priceInfo"),
            raw.get("note"),
            raw.get("loyaltyProgram"),
        )
        if isinstance(v, str) and v.strip()
    )
    app_req = detect_offer_app_requirement(
        store=store,
        product=product.strip(),
        sale_label=sale_label,
        description=desc,
        conditions=extra_cond,
    )
    entry: dict[str, Any] = {
        "store": store,
        "product": product.strip(),
        "price": round(price, 2),
        "unit": unit,
        "base_price": _extract_base_price(raw),
        "valid_from": valid_from,
        "valid_until": valid_until,
        "sale_label": sale_label,
        "offer_category": raw_cat,
        "image_url": _extract_image_url(raw),
    }
    if app_req:
        entry["requires_app"] = True
        entry["app_program"] = app_req["app_program"]
        if extra_cond:
            entry["note"] = extra_cond[:160]
        if app_req.get("non_app_price") and float(app_req["non_app_price"]) > round(price, 2):
            entry["non_app_price"] = float(app_req["non_app_price"])
    orig_price = _extract_original_price(raw, round(price, 2))
    if orig_price is not None:
        entry["original_price"] = orig_price
    return entry


def _query_marktguru_advertiser_pages(
    store: str,
    *,
    advertiser_id: str,
    plz: str,
    cap: int,
    allow_key_refresh: bool,
) -> tuple[list[dict[str, Any]], int, bool, str]:
    out: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    pages_fetched = 0
    truncated = False
    offset = 0
    max_pages = max(1, (cap + _PAGE_SIZE - 1) // _PAGE_SIZE)
    last_error = ""
    tried_refresh = False

    while pages_fetched < max_pages and len(out) < cap:
        params = urlencode(
            {
                "as": "web",
                "zipCode": plz,
                "advertiserId": advertiser_id,
                "limit": _PAGE_SIZE,
                "offset": offset,
            }
        )
        url = f"https://api.marktguru.de/api/v1/offers?{params}"
        data, _, err_msg = _fetch_marktguru_json_with_refresh(
            url,
            store,
            allow_key_refresh=allow_key_refresh and not tried_refresh,
        )
        tried_refresh = True
        if not isinstance(data, dict):
            if err_msg:
                last_error = f"Marktguru: {err_msg}"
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
            entry = _normalize_marktguru_item(raw, store, check_advertiser=False)
            if entry is None:
                continue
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

    if pages_fetched >= max_pages and len(out) >= cap:
        truncated = True
    return out, pages_fetched, truncated, last_error


def _query_marktguru_pages(
    store: str,
    *,
    query: str,
    plz: str,
    cap: int,
    allow_key_refresh: bool,
    search_query: str = "",
) -> tuple[list[dict[str, Any]], int, bool, str]:
    out: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    pages_fetched = 0
    truncated = False
    offset = 0
    max_pages = max(1, (cap + _PAGE_SIZE - 1) // _PAGE_SIZE)
    last_error = ""
    tried_refresh = False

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
        url = f"https://api.marktguru.de/api/v1/offers/search?{params}"
        data, _, err_msg = _fetch_marktguru_json_with_refresh(
            url,
            store,
            allow_key_refresh=allow_key_refresh and not tried_refresh,
        )
        tried_refresh = True
        if not isinstance(data, dict):
            if err_msg:
                last_error = f"Marktguru: {err_msg}"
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
            entry = _normalize_marktguru_item(
                raw,
                store,
                check_advertiser=True,
                search_query=search_query,
            )
            if entry is None:
                continue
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
    return out, pages_fetched, truncated, last_error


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
    cap = max(_PAGE_SIZE, min(1500, int(max_offers) if max_offers is not None else env_cap))
    query = (search_query or store).strip()

    out: list[dict[str, Any]] = []
    pages_fetched = 0
    truncated = False
    last_error = ""

    advertisers, adv_err = _get_marktguru_advertisers(plz, store, allow_key_refresh=True)
    if adv_err:
        last_error = adv_err
    if advertisers:
        s_low = store.strip().lower()
        matching_advs = [a for a in advertisers if _advertiser_matches(store, a["name"], search_query)]
        matching_advs.sort(
            key=lambda a: (0 if a["name"].strip().lower() == s_low else 1, len(a["name"]))
        )
        for adv in matching_advs[:2]:
            adv_out, adv_pages, adv_trunc, adv_offer_err = _query_marktguru_advertiser_pages(
                store,
                advertiser_id=adv["id"],
                plz=plz,
                cap=cap,
                allow_key_refresh=True,
            )
            pages_fetched += adv_pages
            truncated = truncated or adv_trunc
            if adv_offer_err:
                last_error = adv_offer_err
            if adv_out:
                out = adv_out
                break

    if not out and not last_error:
        s_out, s_pages, s_trunc, s_err = _query_marktguru_pages(
            store,
            query=query,
            plz=plz,
            cap=cap,
            allow_key_refresh=not advertisers,
            search_query=search_query,
        )
        pages_fetched += s_pages
        truncated = truncated or s_trunc
        if s_out:
            out = s_out
        if s_err:
            last_error = s_err

    if not out and not last_error and not search_query:
        fallback_q = _SEARCH_QUERY_FALLBACKS.get(store.strip().lower(), "")
        if fallback_q and fallback_q.lower() != query.lower():
            fb_out, fb_pages, fb_trunc, fb_err = _query_marktguru_pages(
                store,
                query=fallback_q,
                plz=plz,
                cap=cap,
                allow_key_refresh=False,
            )
            pages_fetched += fb_pages
            truncated = truncated or fb_trunc
            if fb_out:
                out = fb_out
            if fb_err:
                last_error = fb_err

    return out, {
        "pages_fetched": pages_fetched,
        "truncated": truncated,
        "error": last_error if not out else "",
    }


def fetch(store: str, *, zip_code: str = "85635", limit: int | None = None) -> list[dict[str, Any]]:
    items, _ = fetch_with_meta(store, zip_code=zip_code, max_offers=limit)
    return items
