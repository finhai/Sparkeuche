"""Fallback-Angebotssuche über lokales SearXNG (127.0.0.1:8080) + lokales Ollama (Food & Non-Food)."""

from __future__ import annotations

import json
from collections.abc import Callable
from typing import Any
from urllib.parse import urlencode

from config import DEFAULT_LOCATION_HINT, get_searxng_url
from services.net_safety import safe_http_get_json


def fetch(
    store: str,
    *,
    location_hint: str = "",
    postal_code: str = "",
    city: str = "",
    progress_cb: Callable[..., Any] | None = None,
    cancel_check: Callable[[], bool] | None = None,
) -> list[dict[str, Any]]:
    region = " ".join(part for part in (postal_code.strip(), city.strip()) if part) or (
        location_hint or DEFAULT_LOCATION_HINT
    ).split("/")[0].strip()
    query = f"{store} aktuelle Angebote Prospekt diese Woche {region}".strip()
    url = f"{get_searxng_url()}/search?{urlencode({'q': query, 'format': 'json', 'language': 'de-DE'})}"
    payload = safe_http_get_json(url, timeout=6.0, allow_private=True)
    if not isinstance(payload, dict):
        return []
    snippets = [
        {
            "title": r.get("title", ""),
            "content": r.get("content", ""),
            "thumbnail": str(r.get("thumbnail") or r.get("img_src") or "").strip(),
        }
        for r in (payload.get("results") or [])[:8]
    ]
    if not snippets:
        return []
    from services.local_llm import ollama_chat_json

    try:
        parsed = ollama_chat_json(
            [
                {
                    "role": "system",
                    "content": (
                        f"Extrahiere eindeutige Wochenangebote mit Preis für {store} — sowohl Lebensmittel/Getränke "
                        "als auch attraktive Haushalts-, Drogerie-, Küchen-, Technik- oder Freizeitangebote. "
                        "Antworte als JSON {'offers': [{'store', 'product', 'price', 'unit', 'offer_category', 'image_url'}]}."
                    ),
                },
                {"role": "user", "content": json.dumps(snippets, ensure_ascii=False)},
            ],
            task_label="Angebots-Bereinigung",
            progress_cb=progress_cb,
            cancel_check=cancel_check,
        )
        items = parsed.get("offers") if isinstance(parsed, dict) else []
        return [it for it in items if isinstance(it, dict) and it.get("product") and float(it.get("price") or 0) > 0]
    except Exception:
        return []
