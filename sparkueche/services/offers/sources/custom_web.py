"""Strukturierte JSON-LD- und öffentliche Prospektseiten-Extraktion für beliebige Märkte."""

from __future__ import annotations

import html
import json
import re
from collections.abc import Callable
from typing import Any
from urllib.parse import urljoin

from services.net_safety import BROWSER_USER_AGENT, safe_get

_JSONLD_RE = re.compile(
    r"""<script[^>]+type=["']application/ld\+json["'][^>]*>(.*?)</script>""",
    re.DOTALL | re.IGNORECASE,
)
_SCRIPT_STYLE_RE = re.compile(
    r"<(?:script|style|noscript|svg|head)[^>]*>.*?</(?:script|style|noscript|svg|head)>",
    re.DOTALL | re.IGNORECASE,
)
_TAG_RE = re.compile(r"<[^>]+>")
_PRICE_RE = re.compile(r"\d+(?:[.,]\d{1,2})?")


def _parse_price(value: Any) -> float:
    if value is None or isinstance(value, bool):
        return 0.0
    if isinstance(value, (int, float)):
        return round(max(0.0, float(value)), 2)
    text = str(value).strip().replace("\xa0", " ").replace("€", "").replace("EUR", "")
    if "," in text and "." in text and text.rfind(",") > text.rfind("."):
        text = text.replace(".", "")
    match = _PRICE_RE.search(text)
    if not match:
        return 0.0
    try:
        return round(max(0.0, float(match.group(0).replace(",", "."))), 2)
    except ValueError:
        return 0.0


def _extract_image(raw_image: Any, base_url: str = "") -> str:
    if isinstance(raw_image, str):
        val = raw_image.strip()
        if base_url and val.startswith("/"):
            val = urljoin(base_url, val)
        if val.startswith(("http://", "https://")):
            return val
        return ""
    if isinstance(raw_image, list) and raw_image:
        for entry in raw_image:
            found = _extract_image(entry, base_url=base_url)
            if found:
                return found
        return ""
    if isinstance(raw_image, dict):
        for key in ("url", "contentUrl", "thumbnailUrl"):
            found = _extract_image(raw_image.get(key), base_url=base_url)
            if found:
                return found
    return ""


def _type_names(node: dict[str, Any]) -> set[str]:
    raw_type = node.get("@type")
    if isinstance(raw_type, str):
        return {raw_type.rsplit("/", 1)[-1].strip().lower()}
    if isinstance(raw_type, list):
        return {str(t).rsplit("/", 1)[-1].strip().lower() for t in raw_type if t}
    return set()


def _extract_offer_prices(offer_obj: dict[str, Any]) -> tuple[float, float | None, str, str, str]:
    price = _parse_price(offer_obj.get("price") or offer_obj.get("lowPrice"))
    original_price = _parse_price(offer_obj.get("highPrice"))
    base_price = ""
    specs = offer_obj.get("priceSpecification")
    spec_list = specs if isinstance(specs, list) else ([specs] if isinstance(specs, dict) else [])
    for spec in spec_list:
        if not isinstance(spec, dict):
            continue
        spec_price = _parse_price(spec.get("price"))
        price_type = str(spec.get("priceType") or "").lower()
        if "strikethrough" in price_type or "listprice" in price_type:
            if spec_price > 0:
                original_price = max(original_price, spec_price)
        elif "unitpricespecification" in _type_names(spec) and spec.get("referenceQuantity"):
            ref = spec.get("referenceQuantity")
            if isinstance(ref, dict) and spec_price > 0:
                ref_val = ref.get("value") or ""
                ref_unit = ref.get("unitText") or ref.get("unitCode") or ""
                if ref_val and ref_unit:
                    base_price = f"{spec_price:.2f} € / {ref_val} {ref_unit}".replace(".", ",")
        elif price <= 0 and spec_price > 0:
            price = spec_price
    orig_out = original_price if (original_price > price and price > 0) else None
    valid_from = str(offer_obj.get("validFrom") or "")[:10]
    valid_until = str(offer_obj.get("priceValidUntil") or offer_obj.get("validThrough") or "")[:10]
    return price, orig_out, base_price, valid_from, valid_until


def _product_to_offers(node: dict[str, Any], store_name: str, base_url: str) -> list[dict[str, Any]]:
    name = html.unescape(str(node.get("name") or "").strip())
    if not name:
        return []
    brand_raw = node.get("brand")
    brand = ""
    if isinstance(brand_raw, str):
        brand = html.unescape(brand_raw.strip())
    elif isinstance(brand_raw, dict):
        brand = html.unescape(str(brand_raw.get("name") or "").strip())
    if brand and brand.lower() not in name.lower():
        full_name = f"{brand} {name}"
    else:
        full_name = name

    raw_offers = node.get("offers")
    offer_objs: list[dict[str, Any]] = []
    if isinstance(raw_offers, dict):
        if isinstance(raw_offers.get("offers"), list):
            offer_objs.extend(o for o in raw_offers["offers"] if isinstance(o, dict))
        else:
            offer_objs.append(raw_offers)
    elif isinstance(raw_offers, list):
        offer_objs.extend(o for o in raw_offers if isinstance(o, dict))
    elif "price" in node:
        offer_objs.append(node)

    desc = html.unescape(str(node.get("description") or "").strip())
    weight = node.get("weight")
    unit = ""
    if isinstance(weight, dict):
        w_val = str(weight.get("value") or "").strip()
        w_unit = str(weight.get("unitText") or weight.get("unitCode") or "").strip()
        unit = f"{w_val} {w_unit}".strip()
    elif desc and len(desc) <= 56:
        unit = desc

    category = html.unescape(str(node.get("category") or "").strip())
    image_url = _extract_image(node.get("image"), base_url=base_url)

    out: list[dict[str, Any]] = []
    for offer_obj in offer_objs:
        price, orig_price, base_price, valid_from, valid_until = _extract_offer_prices(offer_obj)
        if price <= 0:
            continue
        entry: dict[str, Any] = {
            "store": store_name,
            "product": full_name[:140],
            "price": price,
            "unit": unit[:60],
            "base_price": base_price,
            "valid_from": valid_from,
            "valid_until": valid_until,
            "offer_category": category,
            "image_url": _extract_image(offer_obj.get("image"), base_url=base_url) or image_url,
        }
        if orig_price is not None:
            entry["original_price"] = orig_price
        out.append(entry)
    return out


def _walk_jsonld(node: Any, store_name: str, base_url: str, out: list[dict[str, Any]], depth: int = 0) -> None:
    if depth > 10 or len(out) >= 1200:
        return
    if isinstance(node, list):
        for entry in node:
            _walk_jsonld(entry, store_name, base_url, out, depth + 1)
        return
    if not isinstance(node, dict):
        return
    types = _type_names(node)
    if "product" in types or "individualproduct" in types:
        out.extend(_product_to_offers(node, store_name, base_url))
        return
    if "offer" in types:
        item_offered = node.get("itemOffered")
        if isinstance(item_offered, dict):
            merged = dict(item_offered)
            merged["offers"] = node
            out.extend(_product_to_offers(merged, store_name, base_url))
            return
        if node.get("name") and node.get("price"):
            out.extend(_product_to_offers(node, store_name, base_url))
            return
    for key in ("@graph", "itemListElement", "hasOfferCatalog", "mainEntity", "item", "offers", "about"):
        child = node.get(key)
        if child is not None:
            _walk_jsonld(child, store_name, base_url, out, depth + 1)


def extract_jsonld_offers(html_text: str, store_name: str, *, base_url: str = "") -> list[dict[str, Any]]:
    """Extrahiert alle JSON-LD-Produktangebote (inkl. @graph, ItemList & OfferCatalog) aus HTML."""
    offers: list[dict[str, Any]] = []
    for match in _JSONLD_RE.finditer(html_text or ""):
        raw_block = match.group(1).strip()
        if not raw_block:
            continue
        try:
            parsed = json.loads(raw_block)
        except ValueError:
            continue
        _walk_jsonld(parsed, store_name, base_url, offers)
    return offers


def _html_to_compact_text(html_text: str, max_chars: int = 9000) -> str:
    cleaned = _SCRIPT_STYLE_RE.sub(" ", html_text)
    cleaned = _TAG_RE.sub(" | ", cleaned)
    cleaned = html.unescape(cleaned)
    cleaned = re.sub(r"(?:\s*\|\s*){2,}", " | ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:max_chars]


_TEXT_HOLDER_SPLIT_RE = re.compile(r"""class=["'][^"']*text_holder[^"']*["']""", re.IGNORECASE)
_CARD_BLOCK_RE = re.compile(
    r"""<(?:article|li|div)[^>]+class=["'][^"']*(?:product|offer|angebot|deal|artikel|tile|card)[^"']*["'][^>]*>([\s\S]{30,1800}?)</(?:article|li|div)>""",
    re.IGNORECASE,
)
_CARD_TITLE_RE = re.compile(
    r"""<(?:h[1-5]|strong|a|div)[^>]+(?:class=["'][^"']*(?:title|name|head|product|label)[^"']*["'])?[^>]*>([^<]{3,120})</""",
    re.IGNORECASE,
)
_H_TITLE_RE = re.compile(r"""<h[1-5][^>]*>([\s\S]*?)</h[1-5]>""", re.IGNORECASE)
_EURO_PRICE_RE = re.compile(r"""(\d{1,4}[.,]\d{2})\s*(?:€|EUR)""", re.IGNORECASE)
_CARD_IMG_RE = re.compile(r"""<img[^>]+src=["']([^"']+)["']""", re.IGNORECASE)
_MIX_HEAD_RE = re.compile(r"""class=["'][^"']*\bhead\b[^"']*["'][^>]*>([\s\S]*?)</div>""", re.IGNORECASE)
_MIX_PRICE_RE = re.compile(
    r"""class=["'](?:[^"']*\s)?price(?:\s[^"']*)?["'][^>]*>([\s\S]*?)</div>""",
    re.IGNORECASE,
)
_MIX_OLD_PRICE_RE = re.compile(
    r"""class=["'](?:[^"']*\s)?price-old(?:\s[^"']*)?["'][^>]*>([\s\S]*?)</div>""",
    re.IGNORECASE,
)
_MIX_NOTE_RE = re.compile(r"""class=["'][^"']*\bnote\b[^"']*["'][^>]*>([\s\S]*?)</div>""", re.IGNORECASE)
_UNIT_IN_NOTE_RE = re.compile(
    r"""^(.*?)(?:\s*\(([^)]+)\))?\s*$""",
)


def extract_html_card_offers(
    html_text: str,
    store_name: str,
    *,
    base_url: str = "",
    cap: int = 250,
) -> list[dict[str, Any]]:
    """Extrahiert Angebotskacheln (inkl. Mix-Markt-TYPO3 & generische Produktkacheln) ohne LLM."""
    out: list[dict[str, Any]] = []
    mix_chunks = _TEXT_HOLDER_SPLIT_RE.split(html_text or "")
    if len(mix_chunks) > 1:
        for i in range(1, len(mix_chunks)):
            if len(out) >= cap:
                break
            prev_chunk = mix_chunks[i - 1][-800:]
            chunk = mix_chunks[i][:1400]
            head_m = _MIX_HEAD_RE.search(chunk)
            price_m = _MIX_PRICE_RE.search(chunk)
            if not head_m or not price_m:
                continue
            title = re.sub(r"\s+", " ", html.unescape(_TAG_RE.sub(" ", head_m.group(1)))).strip()
            price = _parse_price(_TAG_RE.sub(" ", price_m.group(1)))
            if not title or price <= 0:
                continue
            old_m = _MIX_OLD_PRICE_RE.search(chunk)
            orig_price = _parse_price(_TAG_RE.sub(" ", old_m.group(1))) if old_m else 0.0
            note_m = _MIX_NOTE_RE.search(chunk)
            note_clean = (
                re.sub(r"\s+", " ", html.unescape(_TAG_RE.sub(" ", note_m.group(1)))).strip()
                if note_m
                else ""
            )
            unit = note_clean[:40]
            base_price = ""
            if note_clean:
                u_m = _UNIT_IN_NOTE_RE.match(note_clean)
                if u_m:
                    unit = (u_m.group(1) or "").strip()[:40]
                    base_price = (u_m.group(2) or "").strip()[:60]
            img_m = _CARD_IMG_RE.search(prev_chunk)
            img_url = _extract_image(img_m.group(1), base_url=base_url) if img_m else ""
            entry: dict[str, Any] = {
                "store": store_name,
                "product": title[:140],
                "price": price,
                "unit": unit,
                "base_price": base_price,
                "valid_from": "",
                "valid_until": "",
                "offer_category": "",
                "image_url": img_url,
            }
            if orig_price > price:
                entry["original_price"] = orig_price
            out.append(entry)
        if out:
            return out

    seen_keys: set[str] = set()
    for match in _CARD_BLOCK_RE.finditer(html_text or ""):
        if len(out) >= cap:
            break
        block = match.group(1)
        if re.search(r"versandkosten|mindestbestellwert|warenkorb|newsletter|cookie", block, re.IGNORECASE):
            continue
        title_m = _H_TITLE_RE.search(block) or _CARD_TITLE_RE.search(block)
        if not title_m:
            continue
        title = re.sub(r"\s+", " ", html.unescape(_TAG_RE.sub(" ", title_m.group(1)))).strip()
        if len(title) < 3 or len(title) > 120 or "€" in title:
            continue
        plain_block = _TAG_RE.sub(" ", block)
        prices = [_parse_price(pm.group(1)) for pm in _EURO_PRICE_RE.finditer(plain_block)]
        prices = [p for p in prices if 0.05 <= p <= 500.0]
        if not prices:
            continue
        price = min(prices)
        orig_price = max(prices) if len(prices) > 1 and max(prices) > price else None
        key = f"{title.lower()}::{price:.2f}"
        if key in seen_keys:
            continue
        seen_keys.add(key)
        img_m = _CARD_IMG_RE.search(block)
        img_url = _extract_image(img_m.group(1), base_url=base_url) if img_m else ""
        entry = {
            "store": store_name,
            "product": title[:140],
            "price": price,
            "unit": "",
            "base_price": "",
            "valid_from": "",
            "valid_until": "",
            "offer_category": "",
            "image_url": img_url,
        }
        if orig_price is not None:
            entry["original_price"] = orig_price
        out.append(entry)
    return out


def fetch_custom_url(
    store: str,
    flyer_url: str,
    *,
    use_llm_fallback: bool = False,
    progress_cb: Callable[..., Any] | None = None,
    cancel_check: Callable[[], bool] | None = None,
) -> tuple[list[dict[str, Any]], str]:
    """Lädt eine benutzerdefinierte öffentliche Angebotsseite sicher und extrahiert Angebote."""
    url = (flyer_url or "").strip()
    if not url:
        return [], ""
    try:
        status, _, body, final_url = safe_get(
            url,
            headers={
                "User-Agent": BROWSER_USER_AGENT,
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "de-DE,de;q=0.9",
            },
            timeout=10.0,
            allow_private=False,
            max_bytes=4 * 1024 * 1024,
            max_redirects=4,
        )
    except ValueError:
        return [], "Prospekt-URL konnte nicht sicher geprüft werden."
    except Exception:
        return [], "Prospektseite derzeit nicht erreichbar."
    if status in (401, 403, 429):
        return [], f"Website blockiert automatische Abrufe (HTTP {status}) — Angebote bitte per Scan oder manuell pflegen."
    if not (200 <= status < 300) or not body:
        return [], f"Prospektseite lieferte HTTP {status}."

    html_text = body.decode("utf-8", errors="replace")
    offers = extract_jsonld_offers(html_text, store, base_url=final_url)
    if not offers:
        offers = extract_html_card_offers(html_text, store, base_url=final_url)
    if offers or not use_llm_fallback:
        return offers, ""

    compact = _html_to_compact_text(html_text, max_chars=9000)
    if len(compact) < 120 or not any(sym in compact for sym in ("€", "EUR", ",99", ",49", ",79", ",29")):
        return [], "Keine strukturierten Preisdaten auf der Seite gefunden."

    from services.local_llm import ollama_chat_json

    collected: list[dict[str, Any]] = []
    chunk_size = 3000
    for offset in range(0, len(compact), chunk_size):
        if cancel_check and cancel_check():
            break
        chunk = compact[offset : offset + chunk_size]
        try:
            parsed = ollama_chat_json(
                [
                    {
                        "role": "system",
                        "content": (
                            f"Extrahiere ALLE sichtbaren Produktangebote mit Preis für '{store}' "
                            "(Lebensmittel, Snacks, Getränke & Non-Food). Erfinde keine Preise. "
                            "Antworte strikt als JSON {'offers': [{'store', 'product', 'price', "
                            "'original_price', 'unit', 'valid_until', 'offer_category'}]}."
                        ),
                    },
                    {"role": "user", "content": chunk},
                ],
                task_label="Angebots-Bereinigung",
                progress_cb=progress_cb,
                cancel_check=cancel_check,
            )
            items = parsed.get("offers") if isinstance(parsed, dict) else []
            for it in items:
                if not isinstance(it, dict):
                    continue
                price = _parse_price(it.get("price"))
                prod = str(it.get("product") or "").strip()
                if prod and price > 0:
                    entry: dict[str, Any] = {
                        "store": store,
                        "product": prod[:140],
                        "price": price,
                        "unit": str(it.get("unit") or "").strip()[:60],
                        "valid_until": str(it.get("valid_until") or "")[:10],
                        "offer_category": str(it.get("offer_category") or "").strip(),
                        "image_url": "",
                    }
                    orig = _parse_price(it.get("original_price"))
                    if orig > price:
                        entry["original_price"] = orig
                    collected.append(entry)
        except Exception:
            break
    return collected, ""
