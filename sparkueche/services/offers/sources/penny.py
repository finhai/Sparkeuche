"""Penny-Angebotsquelle über safe_get mit JSON-LD-, __NEXT_DATA__- & HTML-Produktbild-Extraktion."""

from __future__ import annotations

import html
import json
import logging
import re
from typing import Any
from urllib.parse import urljoin

from services.net_safety import BROWSER_USER_AGENT, safe_get
from services.offers.sources.custom_web import _parse_price, extract_jsonld_offers

logger = logging.getLogger(__name__)

_IMG_TAG_RE = re.compile(r"<img\b([^>]+)>", re.IGNORECASE | re.DOTALL)
_ATTR_RE = re.compile(r"""([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')""")
_JSON_SCRIPT_RE = re.compile(
    r"""<script[^>]+(?:id=["']__NEXT_DATA__["']|type=["']application/json["'])[^>]*>(.*?)</script>""",
    re.IGNORECASE | re.DOTALL,
)
_DATA_OFFER_RE = re.compile(r"""data-(?:offer|product)=["'](\{.*?\})["']""", re.IGNORECASE | re.DOTALL)
_SKIP_IMG_TOKENS = ("logo", "icon", "badge", "sprite", "placeholder", "pixel", "avatar", ".svg", "data:image")


def _extract_attrs(tag_body: str) -> dict[str, str]:
    attrs: dict[str, str] = {}
    for m in _ATTR_RE.finditer(tag_body or ""):
        key = m.group(1).strip().lower()
        val = html.unescape((m.group(2) if m.group(2) is not None else m.group(3) or "").strip())
        if val and key not in attrs:
            attrs[key] = val
    return attrs


def _pick_img_url(attrs: dict[str, str], base_url: str) -> str:
    candidates: list[str] = []
    for key in ("data-src", "data-lazy-src", "data-original", "src", "data-srcset", "srcset"):
        raw = attrs.get(key, "").strip()
        if not raw:
            continue
        if "srcset" in key:
            first_part = raw.split(",")[0].strip().split()[0]
            candidates.append(first_part)
        else:
            candidates.append(raw)
    for raw_url in candidates:
        low = raw_url.lower()
        if any(bad in low for bad in _SKIP_IMG_TOKENS):
            continue
        resolved = urljoin(base_url, raw_url) if base_url else raw_url
        if resolved.startswith(("http://", "https://")):
            return resolved
    return ""


def _tokenize(text: str) -> set[str]:
    return {
        t
        for t in re.findall(r"[a-zäöüß0-9]{3,}", (text or "").lower())
        if t not in ("penny", "aktion", "preis", "angebot")
    }


def extract_html_offer_images(html_text: str, *, base_url: str = "") -> list[tuple[set[str], str]]:
    """Extrahiert (Titel-Tokens, Bild-URL)-Paare aus <img>-Tags einer Penny-Angebotsseite."""
    pairs: list[tuple[set[str], str]] = []
    seen_urls: set[str] = set()
    for m in _IMG_TAG_RE.finditer(html_text or ""):
        attrs = _extract_attrs(m.group(1))
        alt = attrs.get("alt") or attrs.get("title") or attrs.get("aria-label") or ""
        tokens = _tokenize(alt)
        if not tokens:
            continue
        img_url = _pick_img_url(attrs, base_url)
        if not img_url or img_url in seen_urls:
            continue
        seen_urls.add(img_url)
        pairs.append((tokens, img_url))
    return pairs


def _attach_missing_html_images(
    offers: list[dict[str, Any]],
    html_text: str,
    *,
    base_url: str = "",
) -> list[dict[str, Any]]:
    if not offers:
        return offers
    missing = [o for o in offers if not str(o.get("image_url") or "").strip()]
    if not missing:
        return offers
    img_pairs = extract_html_offer_images(html_text, base_url=base_url)
    if not img_pairs:
        return offers
    for offer in missing:
        q_tokens = _tokenize(str(offer.get("product") or ""))
        if not q_tokens:
            continue
        best_url = ""
        best_score = 0.0
        for img_tokens, img_url in img_pairs:
            overlap = len(q_tokens & img_tokens) / max(1, len(q_tokens))
            if overlap >= 0.6 and overlap > best_score:
                best_score = overlap
                best_url = img_url
        if best_url:
            offer["image_url"] = best_url
    return offers


def _walk_embedded_offer_nodes(
    node: Any,
    store_name: str,
    base_url: str,
    out: list[dict[str, Any]],
    *,
    depth: int = 0,
    category_hint: str = "",
) -> None:
    if depth > 12 or len(out) >= 600:
        return
    if isinstance(node, list):
        for entry in node:
            _walk_embedded_offer_nodes(
                entry, store_name, base_url, out, depth=depth + 1, category_hint=category_hint
            )
        return
    if not isinstance(node, dict):
        return

    next_cat = str(node.get("categoryName") or node.get("category") or category_hint or "").strip()
    title = str(
        node.get("title") or node.get("headline") or node.get("productName") or node.get("name") or ""
    ).strip()
    price_val = 0.0
    orig_val: float | None = None
    base_price = str(node.get("basePrice") or node.get("pricePerUnit") or "").strip()

    price_obj = node.get("priceData") if isinstance(node.get("priceData"), dict) else None
    if price_obj is not None:
        raw_cents = price_obj.get("price") or price_obj.get("offerPrice")
        if isinstance(raw_cents, (int, float)) and raw_cents > 25:
            price_val = round(float(raw_cents) / 100.0, 2)
        else:
            price_val = _parse_price(raw_cents)
        raw_reg = price_obj.get("regularPriceCents") or price_obj.get("strikePrice") or price_obj.get("oldPrice")
        if isinstance(raw_reg, (int, float)) and raw_reg > 50:
            cand = round(float(raw_reg) / 100.0, 2)
        else:
            cand = _parse_price(raw_reg)
        if cand > price_val > 0:
            orig_val = cand
        if not base_price:
            base_price = str(price_obj.get("basePrice") or "").strip()
    else:
        for pk in ("offerPrice", "promoPrice", "price", "currentPrice"):
            cand_p = _parse_price(node.get(pk))
            if cand_p > 0:
                price_val = cand_p
                break
        if price_val > 0:
            for ok in ("oldPrice", "strikePrice", "originalPrice", "regularPrice"):
                cand_o = _parse_price(node.get(ok))
                if cand_o > price_val:
                    orig_val = cand_o
                    break

    if title and price_val > 0 and (
        "price" in node
        or "offerPrice" in node
        or "priceData" in node
        or "promoPrice" in node
    ):
        img_url = ""
        raw_imgs = node.get("images") or node.get("image") or node.get("imageUrl")
        if isinstance(raw_imgs, str):
            raw_clean = raw_imgs.strip()
            if raw_clean:
                resolved = urljoin(base_url, raw_clean) if base_url else raw_clean
                if resolved.startswith(("http://", "https://")):
                    img_url = resolved
        elif isinstance(raw_imgs, list) and raw_imgs:
            first = raw_imgs[0]
            raw_clean = (first.get("url", "") if isinstance(first, dict) else str(first or "")).strip()
            if raw_clean:
                resolved = urljoin(base_url, raw_clean) if base_url else raw_clean
                if resolved.startswith(("http://", "https://")):
                    img_url = resolved
        elif isinstance(raw_imgs, dict):
            raw_clean = str(raw_imgs.get("url") or raw_imgs.get("src") or "").strip()
            if raw_clean:
                resolved = urljoin(base_url, raw_clean) if base_url else raw_clean
                if resolved.startswith(("http://", "https://")):
                    img_url = resolved

        unit = str(node.get("subtitle") or node.get("unit") or node.get("quantity") or "").strip()[:60]
        entry: dict[str, Any] = {
            "store": store_name,
            "product": html.unescape(title)[:140],
            "price": price_val,
            "unit": html.unescape(unit),
            "base_price": base_price[:120],
            "valid_from": str(node.get("validFrom") or node.get("fromDate") or "")[:10],
            "valid_until": str(node.get("validUntil") or node.get("untilDate") or "")[:10],
            "offer_category": next_cat[:80],
            "image_url": img_url,
        }
        if orig_val is not None:
            entry["original_price"] = orig_val
        out.append(entry)
        return

    for val in node.values():
        if isinstance(val, (dict, list)):
            _walk_embedded_offer_nodes(
                val, store_name, base_url, out, depth=depth + 1, category_hint=next_cat
            )


def extract_embedded_json_offers(
    html_text: str,
    store_name: str,
    *,
    base_url: str = "",
) -> list[dict[str, Any]]:
    """Extrahiert eingebettete Angebotsdaten aus __NEXT_DATA__, application/json oder data-offer."""
    offers: list[dict[str, Any]] = []
    for match in _JSON_SCRIPT_RE.finditer(html_text or ""):
        raw = match.group(1).strip()
        if not raw:
            continue
        try:
            parsed = json.loads(raw)
        except ValueError:
            continue
        _walk_embedded_offer_nodes(parsed, store_name, base_url, offers)

    for match in _DATA_OFFER_RE.finditer(html_text or ""):
        raw_attr = html.unescape(match.group(1).strip())
        if not raw_attr:
            continue
        try:
            parsed = json.loads(raw_attr)
        except ValueError:
            continue
        _walk_embedded_offer_nodes(parsed, store_name, base_url, offers)
    return offers


def fetch_with_meta() -> tuple[list[dict[str, Any]], str]:
    headers = {
        "User-Agent": BROWSER_USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "de-DE,de;q=0.9,en;q=0.8",
        "Referer": "https://www.penny.de/",
    }
    try:
        status, _, body, final_url = safe_get(
            "https://www.penny.de/angebote",
            headers=headers,
            timeout=10.0,
            allow_private=False,
            max_bytes=4 * 1024 * 1024,
        )
    except Exception as exc:
        logger.warning("[penny] Abruf fehlgeschlagen: %s", exc)
        return [], f"Penny direkt: {type(exc).__name__}"
    if status != 200 or not body:
        logger.warning("[penny] HTTP %d von penny.de/angebote", status)
        return [], f"Penny direkt: HTTP {status}"

    html_text = body.decode("utf-8", errors="replace")
    offers = extract_jsonld_offers(html_text, "Penny", base_url=final_url)
    if not offers:
        offers = extract_embedded_json_offers(html_text, "Penny", base_url=final_url)
    return _attach_missing_html_images(offers, html_text, base_url=final_url), ""


def fetch() -> list[dict[str, Any]]:
    items, _ = fetch_with_meta()
    return items
