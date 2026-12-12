"""Fallback-Angebotssuche über lokales SearXNG + lokales Ollama (Food & Non-Food)."""

from __future__ import annotations

import json
from collections.abc import Callable
from typing import Any
from urllib.parse import urlencode

from config import DEFAULT_LOCATION_HINT, get_searxng_url
from services.net_safety import safe_http_get_json


def _run_searxng_query(query: str, *, limit: int = 10) -> list[dict[str, str]]:
    url = f"{get_searxng_url()}/search?{urlencode({'q': query, 'format': 'json', 'language': 'de-DE'})}"
    payload = safe_http_get_json(url, timeout=6.0, allow_private=True)
    if not isinstance(payload, dict):
        return []
    hits: list[dict[str, str]] = []
    for raw in (payload.get("results") or [])[:limit]:
        if not isinstance(raw, dict):
            continue
        hits.append(
            {
                "url": str(raw.get("url") or "").strip(),
                "title": str(raw.get("title") or "").strip(),
                "content": str(raw.get("content") or "").strip(),
                "thumbnail": str(raw.get("thumbnail") or raw.get("img_src") or "").strip(),
            }
        )
    return hits


def fetch(
    store: str,
    *,
    location_hint: str = "",
    postal_code: str = "",
    city: str = "",
    search_query: str = "",
    progress_cb: Callable[..., Any] | None = None,
    cancel_check: Callable[[], bool] | None = None,
) -> list[dict[str, Any]]:
    region = " ".join(part for part in (postal_code.strip(), city.strip()) if part) or (
        location_hint or DEFAULT_LOCATION_HINT
    ).split("/")[0].strip()
    primary = (
        f"{search_query.strip()} {region}".strip()
        if search_query.strip()
        else f"{store} aktuelle Angebote Prospekt diese Woche {region}".strip()
    )
    snippets = _run_searxng_query(primary, limit=12)
    if len(snippets) < 6:
        secondary = f"{store} Angebote Sale Rabatt Aktion".strip()
        seen_urls = {s["url"] for s in snippets if s.get("url")}
        for hit in _run_searxng_query(secondary, limit=10):
            if hit["url"] and hit["url"] in seen_urls:
                continue
            seen_urls.add(hit["url"])
            snippets.append(hit)
            if len(snippets) >= 16:
                break
    if not snippets:
        return []
    from services.local_llm import ollama_chat_json

    clean_snippets = [
        {"title": s["title"], "content": s["content"], "thumbnail": s["thumbnail"]}
        for s in snippets[:10]
    ]
    try:
        parsed = ollama_chat_json(
            [
                {
                    "role": "system",
                    "content": (
                        f"Extrahiere alle eindeutigen Wochenangebote mit Preis für {store} — sowohl "
                        "Lebensmittel/Getränke als auch Haushalts-, Drogerie-, Küchen-, Technik- oder "
                        "Freizeitangebote. Antworte strikt als JSON {'offers': [{'store', 'product', "
                        "'price', 'original_price', 'unit', 'valid_until', 'offer_category', 'image_url'}]}."
                    ),
                },
                {"role": "user", "content": json.dumps(clean_snippets, ensure_ascii=False)},
            ],
            task_label="Angebots-Bereinigung",
            retries=0,
            cooldown_s=2.5,
            progress_cb=progress_cb,
            cancel_check=cancel_check,
        )
        items = parsed.get("offers") if isinstance(parsed, dict) else []
        out: list[dict[str, Any]] = []
        for it in items:
            if not isinstance(it, dict) or not it.get("product"):
                continue
            try:
                price = round(float(it.get("price") or 0), 2)
            except (TypeError, ValueError):
                continue
            if price <= 0:
                continue
            entry = dict(it)
            entry["store"] = store
            entry["price"] = price
            out.append(entry)
        return out
    except Exception:
        return []
