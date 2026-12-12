"""Penny-Angebotsquelle über safe_get mit JSON-LD- & HTML-Produktbild-Extraktion."""

from __future__ import annotations

import html
import re
from typing import Any
from urllib.parse import urljoin

from services.net_safety import safe_get
from services.offers.sources.custom_web import extract_jsonld_offers

_IMG_TAG_RE = re.compile(r"<img\b([^>]+)>", re.IGNORECASE | re.DOTALL)
_ATTR_RE = re.compile(r"""([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')""")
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
    return {t for t in re.findall(r"[a-zäöüß0-9]{3,}", (text or "").lower()) if t not in ("penny", "aktion", "preis", "angebot")}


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


def fetch() -> list[dict[str, Any]]:
    try:
        status, _, body, final_url = safe_get(
            "https://www.penny.de/angebote",
            timeout=10.0,
            allow_private=False,
            max_bytes=4 * 1024 * 1024,
        )
        if status != 200 or not body:
            return []
    except Exception:
        return []
    html_text = body.decode("utf-8", errors="replace")
    offers = extract_jsonld_offers(html_text, "Penny", base_url=final_url)
    return _attach_missing_html_images(offers, html_text, base_url=final_url)
