"""Orchestriert den wöchentlichen Angebots-Abruf über alle konfigurierten Quellen inkl. lokalem Bild-Cache."""

from __future__ import annotations

import json
import logging
from collections.abc import Callable
from typing import Any

from config import DEFAULT_POSTAL_CODE, DEFAULT_REWE_MARKET_ID
from db.offers_repo import current_week_key, save_offers
from services.llm_queue import emit_progress
from services.offers.refiner import refine_offers
from services.offers.registry import get_store_priority
from services.offers.sources import marktguru, penny, rewe_prospekt, searxng_llm
from services.product_images import cache_offer_image

logger = logging.getLogger(__name__)


def fetch_weekly_offers(
    stores: list[str] | None = None,
    *,
    include_snacks: bool = False,
    include_non_food: bool = True,
    location_hint: str = "",
    postal_code: str = DEFAULT_POSTAL_CODE,
    city: str = "",
    rewe_market_id: str = DEFAULT_REWE_MARKET_ID,
    use_llm_refiner: bool = True,
    cache_images: bool = True,
    max_cached_images: int = 40,
    progress_cb: Callable[..., Any] | None = None,
    cancel_check: Callable[[], bool] | None = None,
) -> dict[str, Any]:
    target_stores = [s.strip() for s in (stores or []) if str(s).strip()] or list(get_store_priority())
    wk = current_week_key()
    summary: dict[str, Any] = {"week_key": wk, "counts": {}, "total": 0, "cached_images": 0, "errors": []}
    cached_count = 0

    for store in target_stores:
        emit_progress(progress_cb, f"Lade Angebote für {store} …", phase="offers")
        collected: list[dict[str, Any]] = []
        try:
            collected.extend(marktguru.fetch(store, zip_code=postal_code))
            low_store = store.lower()
            if low_store == "penny":
                collected.extend(penny.fetch())
            elif low_store == "rewe":
                collected.extend(rewe_prospekt.fetch(market_id=rewe_market_id))
            if not collected:
                collected.extend(
                    searxng_llm.fetch(
                        store,
                        location_hint=location_hint,
                        postal_code=postal_code,
                        city=city,
                        progress_cb=progress_cb,
                        cancel_check=cancel_check,
                    )
                )
            refined = refine_offers(
                collected,
                include_snacks=include_snacks,
                include_non_food=include_non_food,
                use_llm=use_llm_refiner,
                progress_cb=progress_cb,
                cancel_check=cancel_check,
            )
            if cache_images:
                for entry in refined:
                    if cached_count >= max_cached_images:
                        break
                    raw_url = str(entry.get("image_url") or "").strip()
                    if raw_url.startswith(("http://", "https://")):
                        local_path = cache_offer_image(f"{store} {entry['product']}", raw_url)
                        if local_path:
                            entry["image_url"] = local_path
                            cached_count += 1
            saved = save_offers(refined, week_key=wk, replace_store=store)
            summary["counts"][store] = saved
            summary["total"] += saved
        except Exception as exc:
            logger.warning("Angebotsabruf für %s fehlgeschlagen: %s", store, exc)
            summary["errors"].append(f"{store}: {exc}")
            summary["counts"][store] = 0
    summary["cached_images"] = cached_count
    return summary


if __name__ == "__main__":
    from db.connection import init_db
    from db.preferences_repo import get_pref, load_user_preferences

    init_db()
    prefs = load_user_preferences(user_id=1)
    raw_stores = get_pref("selected_stores", "", user_id=1)
    saved_stores: list[str] | None = None
    if raw_stores:
        try:
            parsed = json.loads(raw_stores)
            if isinstance(parsed, list):
                saved_stores = [str(s).strip() for s in parsed if str(s).strip()]
        except ValueError:
            saved_stores = None
    result = fetch_weekly_offers(
        stores=saved_stores,
        include_snacks=prefs.include_snacks_in_offers,
        include_non_food=get_pref("include_non_food_in_offers", "1", user_id=1) != "0",
        location_hint=prefs.location_hint,
        postal_code=get_pref("postal_code", DEFAULT_POSTAL_CODE, user_id=1),
        city=get_pref("city", "", user_id=1),
        rewe_market_id=get_pref("rewe_market_id", DEFAULT_REWE_MARKET_ID, user_id=1),
    )
    print(
        f"Wochenangebote {result['week_key']}: {result['total']} gespeichert, "
        f"{result['cached_images']} Bilder zwischengespeichert ({result['counts']})"
    )
