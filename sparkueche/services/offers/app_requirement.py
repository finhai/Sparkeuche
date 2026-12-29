"""Erkennung von App- und Kundenkarten-gebundenen Aktionspreisen im deutschen LEH."""

from __future__ import annotations

import re
from typing import Any

_KNOWN_LOYALTY_PROGRAMS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\blidl\s*plus\b", re.IGNORECASE), "Lidl Plus"),
    (re.compile(r"\bkaufland\s*card(?:\s*xtra)?\b", re.IGNORECASE), "Kaufland Card"),
    (re.compile(r"\brewe\s*(?:bonus|app)\b", re.IGNORECASE), "REWE App"),
    (re.compile(r"\bpenny[\s-]*app\b", re.IGNORECASE), "Penny App"),
    (re.compile(r"\bnetto[\s-]*app\b", re.IGNORECASE), "Netto App"),
    (re.compile(r"\bedeka[\s-]*app\b|\bgenuss\+(?!\w)|\bgenuss\s*plus\b", re.IGNORECASE), "Edeka App"),
    (re.compile(r"\baldi[\s-]*app\b", re.IGNORECASE), "Aldi App"),
    (re.compile(r"\brossmann[\s-]*app\b", re.IGNORECASE), "Rossmann App"),
    (re.compile(r"\bdm[\s-]*app\b", re.IGNORECASE), "dm App"),
    (re.compile(r"\bmüller[\s-]*app\b|\bmueller[\s-]*app\b", re.IGNORECASE), "Müller App"),
    (re.compile(r"\bnorma[\s-]*app\b", re.IGNORECASE), "Norma App"),
    (re.compile(r"\bhit[\s-]*app\b", re.IGNORECASE), "HIT App"),
    (re.compile(r"\bpayback\b", re.IGNORECASE), "Payback"),
    (re.compile(r"\bdeutschland\s*card\b", re.IGNORECASE), "DeutschlandCard"),
)

_GENERIC_APP_REQUIREMENT_RE = re.compile(
    r"\b(?:nur\s+(?:mit|in\s+der|über\s+die|per)\s+(?:[a-zäöüß-]+\s+)?app"
    r"|app[\s-]*(?:preis|rabatt|coupon|exklusiv|vorteil|aktion|deal)"
    r"|mit\s+(?:der|deiner)\s+app"
    r"|coupon\s+(?:in\s+der\s+app\s+)?aktivier(?:en|t)"
    r"|in\s+der\s+app\s+aktivier(?:en|t)"
    r"|kassenbon[\s-]*coupon"
    r"|nur\s+mit\s+(?:kunden|treue)karte"
    r"|kundenkarten[\s-]*preis"
    r"|mit\s+(?:kunden|treue)karte)\b",
    re.IGNORECASE,
)

_GENERIC_APP_NOISE_RE = re.compile(
    r"\b(?:auch\s+ohne\s+(?:die\s+)?app"
    r"|ohne\s+app\s+zum\s+gleichen\s+preis"
    r"|nicht\s+nur\s+in\s+der\s+app"
    r"|app\s+(?:jetzt\s+)?(?:kostenlos\s+)?herunterladen"
    r"|mehr\s+infos\s+in\s+der\s+app)\b",
    re.IGNORECASE,
)

_DUAL_PRICE_RE = re.compile(
    r"(?:ohne\s+(?:app|lidl\s*plus|kaufland\s*card(?:\s*xtra)?|rewe\s*(?:app|bonus)"
    r"|penny[\s-]*app|netto[\s-]*app|edeka[\s-]*app|genuss\+|rossmann[\s-]*app|dm[\s-]*app"
    r"|payback|deutschland\s*card|coupon|kundenkarte|karte)"
    r"|normalpreis\s+ohne\s+app|regulär\s+ohne\s+app|statt\s+ohne\s+app)"
    r"[^0-9]{0,20}(\d{1,3}(?:[.,]\d{2}))\s*(?:€|eur)?",
    re.IGNORECASE,
)

_STORE_DEFAULT_APP_LABELS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\blidl\b", re.IGNORECASE), "Lidl Plus"),
    (re.compile(r"\bkaufland\b", re.IGNORECASE), "Kaufland Card"),
    (re.compile(r"\brewe\b", re.IGNORECASE), "REWE App"),
    (re.compile(r"\bpenny\b", re.IGNORECASE), "Penny App"),
    (re.compile(r"\bnetto\b", re.IGNORECASE), "Netto App"),
    (re.compile(r"\bedeka\b", re.IGNORECASE), "Edeka App"),
    (re.compile(r"\baldi\b", re.IGNORECASE), "Aldi App"),
    (re.compile(r"\brossmann\b", re.IGNORECASE), "Rossmann App"),
    (re.compile(r"\bdm\b", re.IGNORECASE), "dm App"),
    (re.compile(r"\bmüller\b|\bmueller\b", re.IGNORECASE), "Müller App"),
    (re.compile(r"\bhit\b", re.IGNORECASE), "HIT App"),
)


def _parse_german_price(raw: str) -> float | None:
    try:
        val = float(raw.replace(",", "."))
    except ValueError:
        return None
    if 0 < val < 5000:
        return round(val, 2)
    return None


def _infer_store_app_label(store: str) -> str:
    clean = (store or "").strip()
    if not clean:
        return "App-Preis"
    for pat, label in _STORE_DEFAULT_APP_LABELS:
        if pat.search(clean):
            return label
    return "App-Preis"


def detect_offer_app_requirement(
    *,
    store: str = "",
    product: str = "",
    note: str = "",
    sale_label: str = "",
    description: str = "",
    conditions: str = "",
    tags: list[str] | None = None,
) -> dict[str, Any] | None:
    """Erkennt App-/Kundenkarten-Pflicht (z. B. Lidl Plus, Kaufland Card) sowie optionalen Preis ohne App."""
    parts = [
        sale_label or "",
        note or "",
        conditions or "",
        description or "",
        *(tags or []),
        product or "",
    ]
    joined = re.sub(r"\s+", " ", " · ".join(p for p in parts if p).replace("\u00a0", " ").replace("\u202f", " ")).strip()
    if not joined:
        return None

    non_app_price: float | None = None
    m = _DUAL_PRICE_RE.search(joined)
    if m:
        non_app_price = _parse_german_price(m.group(1))

    if non_app_price is None and _GENERIC_APP_NOISE_RE.search(joined):
        return None

    for pat, label in _KNOWN_LOYALTY_PROGRAMS:
        if pat.search(joined):
            result: dict[str, Any] = {"requires_app": True, "app_program": label}
            if non_app_price is not None:
                result["non_app_price"] = non_app_price
            return result

    if _GENERIC_APP_REQUIREMENT_RE.search(joined) or non_app_price is not None:
        result = {"requires_app": True, "app_program": _infer_store_app_label(store)}
        if non_app_price is not None:
            result["non_app_price"] = non_app_price
        return result

    return None
