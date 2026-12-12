"""Datensparsame lokale Standort-Hilfen (deutsche PLZ, Aldi-Region, optionale Markt-Suche)."""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlencode

from config import DEFAULT_CITY, DEFAULT_NEARBY_AREAS, DEFAULT_POSTAL_CODE
from services.net_safety import safe_http_get_json

_PLZ_RE = re.compile(r"^\d{5}$")
_MARKET_ID_RE = re.compile(r"^\d{4,10}$")

# 2-stellige PLZ-Präfixe mit überwiegendem Aldi-Süd-Einzugsgebiet (Stand Deutschland, nutzerseitig überschreibbar).
_ALDI_SUED_PREFIXES: frozenset[str] = frozenset(
    {
        "40",
        "41",
        "42",
        "45",
        "47",
        "50",
        "51",
        "52",
        "53",
        "54",
        "55",
        "56",
        "60",
        "61",
        "63",
        "64",
        "65",
        "66",
        "67",
        "68",
        "69",
        "70",
        "71",
        "72",
        "73",
        "74",
        "75",
        "76",
        "77",
        "78",
        "79",
        "80",
        "81",
        "82",
        "83",
        "84",
        "85",
        "86",
        "87",
        "88",
        "89",
        "90",
        "91",
        "92",
        "93",
        "94",
        "95",
        "96",
        "97",
    }
)


def is_valid_postal_code(postal_code: str) -> bool:
    return bool(_PLZ_RE.fullmatch((postal_code or "").strip()))


def sanitize_rewe_market_id(raw: str) -> str:
    cleaned = (raw or "").strip()
    return cleaned if _MARKET_ID_RE.fullmatch(cleaned) else ""


def detect_aldi_region(postal_code: str) -> str:
    cleaned = (postal_code or "").strip()
    if len(cleaned) >= 2 and cleaned[:2].isdigit():
        return "Aldi Süd" if cleaned[:2] in _ALDI_SUED_PREFIXES else "Aldi Nord"
    return "Aldi Süd"


def format_location_hint(
    postal_code: str = DEFAULT_POSTAL_CODE,
    city: str = DEFAULT_CITY,
    nearby_areas: str = DEFAULT_NEARBY_AREAS,
    aldi_region: str = "",
) -> str:
    plz = (postal_code or "").strip()
    place = (city or "").strip()
    nearby = (nearby_areas or "").strip()
    region = aldi_region.strip() if aldi_region.strip() in ("Aldi Süd", "Aldi Nord") else detect_aldi_region(plz)
    head = " ".join(part for part in (plz, place) if part).strip() or DEFAULT_CITY
    if nearby:
        head = f"{head} / {nearby}"
    return f"{head} ({region})"


def lookup_postal_code(postal_code: str) -> dict[str, Any]:
    """Ermittelt Ort, Bundesland, Aldi-Region und (best-effort) nahe REWE-Märkte zu einer deutschen PLZ."""
    plz = (postal_code or "").strip()
    if not is_valid_postal_code(plz):
        raise ValueError("Bitte eine gültige 5-stellige deutsche Postleitzahl eingeben.")

    aldi_region = detect_aldi_region(plz)
    city = ""
    state = ""

    nom_params = urlencode({"postalcode": plz, "countrycodes": "de", "format": "jsonv2", "addressdetails": 1, "limit": 1})
    nom_data = safe_http_get_json(
        f"https://nominatim.openstreetmap.org/search?{nom_params}",
        headers={"Accept-Language": "de"},
        timeout=6.0,
        allow_private=False,
    )
    if isinstance(nom_data, list) and nom_data and isinstance(nom_data[0], dict):
        addr = nom_data[0].get("address") if isinstance(nom_data[0].get("address"), dict) else {}
        city = str(
            addr.get("city")
            or addr.get("town")
            or addr.get("village")
            or addr.get("municipality")
            or addr.get("suburb")
            or ""
        ).strip()
        state = str(addr.get("state") or "").strip()

    rewe_markets: list[dict[str, str]] = []
    rewe_params = urlencode({"searchTerm": plz})
    rewe_data = safe_http_get_json(
        f"https://mobile-clients-api.rewe.de/api/markets/search?{rewe_params}",
        timeout=6.0,
        allow_private=False,
    )
    raw_markets = []
    if isinstance(rewe_data, dict):
        raw_markets = rewe_data.get("items") or rewe_data.get("markets") or []
    elif isinstance(rewe_data, list):
        raw_markets = rewe_data
    for entry in raw_markets[:6]:
        if not isinstance(entry, dict):
            continue
        mid = sanitize_rewe_market_id(str(entry.get("id") or entry.get("wwIdent") or ""))
        if not mid:
            continue
        addr_obj = entry.get("address") if isinstance(entry.get("address"), dict) else {}
        street = str(addr_obj.get("street") or entry.get("street") or "").strip()
        m_city = str(addr_obj.get("city") or entry.get("city") or city).strip()
        m_zip = str(addr_obj.get("postalCode") or entry.get("postalCode") or plz).strip()
        name = str(entry.get("name") or entry.get("companyName") or "REWE Markt").strip()
        rewe_markets.append(
            {
                "marketId": mid,
                "name": name,
                "street": street,
                "postalCode": m_zip,
                "city": m_city,
            }
        )

    return {
        "postalCode": plz,
        "city": city,
        "state": state,
        "aldiRegion": aldi_region,
        "reweMarkets": rewe_markets,
    }
