"""Orchestriert den vollständigen Angebots-Abruf über alle Standard- & eigenen Märkte inkl. Bericht."""

from __future__ import annotations

import contextvars
import gc
import json
import logging
import os
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import UTC, datetime
from typing import Any

from config import DEFAULT_POSTAL_CODE, DEFAULT_REWE_MARKET_ID
from db.offers_repo import current_week_key, prune_old_offer_weeks, save_offers
from services.llm_queue import emit_progress
from services.net_safety import http_client_session
from services.offers.refiner import refine_offers
from services.offers.registry import get_store_priority
from services.offers.sources import (
    custom_web,
    hit,
    kaufda,
    marktguru,
    mix_markt,
    penny,
    rewe_prospekt,
    searxng_llm,
)
from services.product_images import cache_offer_image, resolve_missing_offer_image, trim_process_heap

logger = logging.getLogger(__name__)


def _default_image_cache_cap() -> int:
    try:
        raw = int(os.getenv("SPARKUECHE_MAX_CACHED_IMAGES") or "800")
    except ValueError:
        raw = 800
    return max(0, min(2000, raw))


def fetch_weekly_offers(
    stores: list[str] | None = None,
    *,
    user_id: int = 1,
    include_snacks: bool = True,
    include_non_food: bool = True,
    store_all_categories: bool = True,
    location_hint: str = "",
    postal_code: str = DEFAULT_POSTAL_CODE,
    city: str = "",
    rewe_market_id: str = DEFAULT_REWE_MARKET_ID,
    custom_store_configs: dict[str, dict[str, str]] | None = None,
    use_llm_refiner: bool = False,
    cache_images: bool = True,
    max_cached_images: int | None = None,
    bulk_mode: bool | None = None,
    progress_cb: Callable[..., Any] | None = None,
    cancel_check: Callable[[], bool] | None = None,
) -> dict[str, Any]:
    target_stores = [s.strip() for s in (stores or []) if str(s).strip()] or list(get_store_priority())
    # Case-insensitive dedup while preserving order
    dedup_stores: list[str] = []
    seen_stores: set[str] = set()
    for name in target_stores:
        key = name.casefold()
        if key not in seen_stores:
            seen_stores.add(key)
            dedup_stores.append(name)

    effective_bulk = bool(bulk_mode)
    should_cache_images = bool(cache_images) and (not effective_bulk or max_cached_images is not None)
    image_cap = (
        _default_image_cache_cap()
        if max_cached_images is None
        else max(0, min(2000, int(max_cached_images)))
    )
    per_store_image_cap = (
        max(12, image_cap // max(1, min(len(dedup_stores), 16)))
        if (effective_bulk or len(dedup_stores) > 1)
        else image_cap
    )
    explicit_max_offers = (os.getenv("SPARKUECHE_MAX_OFFERS_PER_STORE") or "").strip()
    bulk_offer_cap = None if explicit_max_offers else (450 if effective_bulk else 900)

    custom_map = custom_store_configs or {}
    wk = current_week_key()
    summary: dict[str, Any] = {
        "week_key": wk,
        "fetchedAt": datetime.now(UTC).isoformat(timespec="seconds"),
        "counts": {},
        "total": 0,
        "cached_images": 0,
        "errors": [],
        "storeReports": [],
    }
    cached_total = 0
    total_stores = len(dedup_stores)
    logger.info(
        "[offers] Abruf gestartet: %d Markt/Märkte (bulk=%s, images=%s, llm=%s)",
        total_stores,
        effective_bulk,
        should_cache_images,
        bool(use_llm_refiner and not effective_bulk),
    )

    with http_client_session(timeout=10.0, max_connections=16, max_keepalive_connections=8):
        for idx, store in enumerate(dedup_stores, start=1):
            if cancel_check and cancel_check():
                summary["errors"].append("Abruf vorzeitig abgebrochen.")
                break
            logger.info("[offers] (%d/%d) Lade %s …", idx, total_stores, store)
            emit_progress(
                progress_cb,
                f"Lade Angebote ({idx}/{total_stores}): {store} …",
                phase="offers",
            )
            cfg = custom_map.get(store.casefold()) or {}
            flyer_url = str(cfg.get("flyer_url") or "").strip()
            search_query = str(cfg.get("search_query") or "").strip()
            collected: list[dict[str, Any]] = []
            refined: list[dict[str, Any]] = []
            sources_used: list[str] = []
            source_errors: list[str] = []
            pages_fetched = 0
            truncated = False
            notes: list[str] = []
            store_images = 0

            try:
                if flyer_url:
                    try:
                        web_items, web_note = custom_web.fetch_custom_url(
                            store,
                            flyer_url,
                            use_llm_fallback=use_llm_refiner and not effective_bulk,
                            progress_cb=progress_cb,
                            cancel_check=cancel_check,
                        )
                        if web_items:
                            collected.extend(web_items)
                            sources_used.append("Eigene URL")
                        elif web_note:
                            if any(tok in web_note for tok in ("HTTP", "erreichbar", "geprüft")):
                                source_errors.append(web_note)
                            else:
                                notes.append(web_note)
                    except Exception as src_exc:
                        logger.warning("[offers] Eigene URL für %s fehlgeschlagen: %s", store, src_exc)
                        source_errors.append(f"Eigene URL: {type(src_exc).__name__}")

                try:
                    mg_items, mg_meta = marktguru.fetch_with_meta(
                        store,
                        zip_code=postal_code,
                        search_query=search_query,
                        max_offers=bulk_offer_cap,
                    )
                    pages_fetched += int(mg_meta.get("pages_fetched") or 0)
                    truncated = bool(mg_meta.get("truncated"))
                    if mg_items:
                        collected.extend(mg_items)
                        sources_used.append("Marktguru")
                    elif mg_meta.get("error"):
                        source_errors.append(str(mg_meta["error"]))
                except Exception as src_exc:
                    logger.warning("[offers] Marktguru für %s fehlgeschlagen: %s", store, src_exc)
                    source_errors.append(f"Marktguru: {type(src_exc).__name__}")

                low_store = store.lower()
                if low_store == "penny":
                    try:
                        penny_items, penny_err = penny.fetch_with_meta()
                        if penny_items:
                            collected.extend(penny_items)
                            sources_used.append("Penny direkt")
                        elif penny_err:
                            source_errors.append(penny_err)
                    except Exception as src_exc:
                        logger.warning("[offers] Penny direkt fehlgeschlagen: %s", src_exc)
                        source_errors.append(f"Penny direkt: {type(src_exc).__name__}")
                elif low_store == "rewe":
                    try:
                        rewe_items, rewe_err = rewe_prospekt.fetch_with_meta(market_id=rewe_market_id)
                        if rewe_items:
                            collected.extend(rewe_items)
                            sources_used.append("REWE direkt")
                        elif rewe_err:
                            source_errors.append(rewe_err)
                    except Exception as src_exc:
                        logger.warning("[offers] REWE direkt fehlgeschlagen: %s", src_exc)
                        source_errors.append(f"REWE direkt: {type(src_exc).__name__}")
                elif hit.supports_store(store):
                    try:
                        hit_items, hit_meta = hit.fetch_with_meta(
                            store,
                            zip_code=postal_code,
                            max_offers=bulk_offer_cap,
                        )
                        pages_fetched += int(hit_meta.get("pages_fetched") or 0)
                        truncated = truncated or bool(hit_meta.get("truncated"))
                        if hit_items:
                            collected.extend(hit_items)
                            sources_used.append("HIT direkt")
                        elif hit_meta.get("error"):
                            source_errors.append(str(hit_meta["error"]))
                    except Exception as src_exc:
                        logger.warning("[offers] HIT direkt für %s fehlgeschlagen: %s", store, src_exc)
                        source_errors.append(f"HIT direkt: {type(src_exc).__name__}")
                elif mix_markt.supports_store(store):
                    try:
                        mix_items, mix_err = mix_markt.fetch_with_meta(store)
                        if mix_items:
                            collected.extend(mix_items)
                            sources_used.append("Mix Markt direkt")
                        elif mix_err:
                            notes.append(mix_err)
                    except Exception as src_exc:
                        logger.warning("[offers] Mix Markt direkt fehlgeschlagen: %s", src_exc)
                        notes.append(f"Mix Markt direkt: {type(src_exc).__name__}")

                if len(collected) < (bulk_offer_cap or 900):
                    try:
                        kd_items, kd_meta = kaufda.fetch_with_meta(
                            store,
                            zip_code=postal_code,
                            search_query=search_query,
                            max_offers=bulk_offer_cap,
                        )
                        pages_fetched += int(kd_meta.get("pages_fetched") or 0)
                        truncated = truncated or bool(kd_meta.get("truncated"))
                        if kd_items:
                            collected.extend(kd_items)
                            sources_used.append("KaufDA / Bonial")
                        elif kd_meta.get("error"):
                            source_errors.append(str(kd_meta["error"]))
                    except Exception as src_exc:
                        logger.warning("[offers] KaufDA für %s fehlgeschlagen: %s", store, src_exc)
                        source_errors.append(f"KaufDA: {type(src_exc).__name__}")

                # Im Katalog-/Massenabruf strikt ohne Ollama/SearXNG-LLM laufen (GPU/RAM/PSU-Schutz)
                allow_searxng_llm = (not effective_bulk) and bool(use_llm_refiner)
                if allow_searxng_llm and (not collected or (search_query and len(collected) < 3)):
                    try:
                        sx_items = searxng_llm.fetch(
                            store,
                            location_hint=location_hint,
                            postal_code=postal_code,
                            city=city,
                            search_query=search_query,
                            progress_cb=progress_cb,
                            cancel_check=cancel_check,
                        )
                        if sx_items:
                            collected.extend(sx_items)
                            sources_used.append("Lokale Suche")
                    except Exception as src_exc:
                        logger.warning("[offers] Lokale Suche für %s fehlgeschlagen: %s", store, src_exc)

                raw_count = len(collected)
                refined = refine_offers(
                    collected,
                    user_id=int(user_id),
                    include_snacks=True if store_all_categories else include_snacks,
                    include_non_food=True if store_all_categories else include_non_food,
                    use_llm=bool(use_llm_refiner) and (not effective_bulk),
                    progress_cb=progress_cb,
                    cancel_check=cancel_check,
                )
                collected.clear()

                dedup_errors = list(dict.fromkeys(e for e in source_errors if e))
                if not refined and dedup_errors:
                    if idx == total_stores:
                        prune_old_offer_weeks(keep_weeks=2)
                    err_summary = "; ".join(dedup_errors)[:200]
                    logger.warning(
                        "[offers] (%d/%d) %s: Abruf-Fehler (%s) — vorherige Angebote bleiben erhalten.",
                        idx,
                        total_stores,
                        store,
                        err_summary,
                    )
                    summary["counts"][store] = 0
                    summary["errors"].append(f"{store}: {err_summary}")
                    summary["storeReports"].append(
                        {
                            "store": store,
                            "rawCount": raw_count,
                            "savedCount": 0,
                            "sourcesUsed": sources_used,
                            "pagesFetched": pages_fetched,
                            "imagesCached": 0,
                            "truncated": truncated,
                            "status": "blocked" if any("blockiert" in e for e in dedup_errors) else "unreachable",
                            "error": f"{err_summary} (vorherige Angebote bleiben erhalten).",
                            "note": " ".join(notes).strip(),
                        }
                    )
                    continue

                if should_cache_images:
                    allow_missing_lookup = (not effective_bulk) and total_stores <= 3
                    store_budget = max(0, min(image_cap - cached_total, per_store_image_cap))
                    direct_targets: list[tuple[dict[str, Any], str]] = []
                    missing_entries: list[dict[str, Any]] = []
                    for entry in refined:
                        raw_url = str(entry.get("image_url") or "").strip()
                        if raw_url.startswith(("http://", "https://")):
                            if len(direct_targets) < store_budget:
                                direct_targets.append((entry, raw_url))
                        elif allow_missing_lookup and not raw_url and len(missing_entries) < 24:
                            missing_entries.append(entry)

                    if direct_targets and not (cancel_check and cancel_check()):
                        worker_count = min(6, len(direct_targets))
                        with ThreadPoolExecutor(max_workers=worker_count) as pool:
                            futures = {
                                pool.submit(
                                    contextvars.copy_context().run,
                                    cache_offer_image,
                                    f"{store} {entry['product']}",
                                    raw_url,
                                ): entry
                                for entry, raw_url in direct_targets
                            }
                            for fut in as_completed(futures):
                                if cancel_check and cancel_check():
                                    break
                                entry = futures[fut]
                                try:
                                    local_path = fut.result()
                                    if local_path:
                                        entry["image_url"] = local_path
                                        cached_total += 1
                                        store_images += 1
                                except Exception as img_exc:
                                    logger.debug(
                                        "[offers] Bild-Cache für %s/%s übersprungen: %s",
                                        store,
                                        entry.get("product"),
                                        img_exc,
                                    )

                    for entry in missing_entries:
                        if cancel_check and cancel_check():
                            break
                        if cached_total >= image_cap or store_images >= per_store_image_cap:
                            break
                        try:
                            resolved_path = resolve_missing_offer_image(
                                str(entry.get("product") or ""),
                                store=store,
                                allow_searxng=True,
                            )
                            if resolved_path:
                                entry["image_url"] = resolved_path
                                cached_total += 1
                                store_images += 1
                        except Exception as img_exc:
                            logger.debug(
                                "[offers] Bild-Suche für %s/%s übersprungen: %s",
                                store,
                                entry.get("product"),
                                img_exc,
                            )
                saved = save_offers(
                    refined,
                    week_key=wk,
                    replace_store=store,
                    prune_weeks=(idx == total_stores),
                )
                summary["counts"][store] = saved
                summary["total"] += saved
                logger.info(
                    "[offers] (%d/%d) %s: %d Angebote gespeichert (roh=%d, quellen=%s)",
                    idx,
                    total_stores,
                    store,
                    saved,
                    raw_count,
                    ",".join(sources_used) or "-",
                )
                if saved > 0 and dedup_errors:
                    custom_errs = [e for e in dedup_errors if e.startswith("Eigene URL")]
                    if custom_errs:
                        notes.append("; ".join(custom_errs)[:160])
                    else:
                        logger.debug("[offers] %s: Nebenquellen-Hinweise ignoriert (%s)", store, "; ".join(dedup_errors))
                is_go_asia = store.strip().lower().replace(" ", "").replace("-", "") == "goasia"
                if saved == 0 and is_go_asia and not notes:
                    notes.append(
                        "Go Asia blockiert Direktabrufe per Cloudflare — Angebote bitte per Prospekt-/Bon-Scan oder manuell pflegen."
                    )
                if saved == 0 and not notes:
                    notes.append("Keine aktuellen Treffer — ggf. Prospekt-URL hinterlegen.")
                if truncated:
                    notes.append("Tageslimit erreicht (SPARKUECHE_MAX_OFFERS_PER_STORE erhöhbar).")
                if effective_bulk and not should_cache_images and saved > 0:
                    notes.append("Schnell-Abruf ohne Bild-Download (über ‚Bilder laden‘ nachholbar).")
                note_text = " ".join(notes).strip()
                rep_status = (
                    "ok"
                    if saved > 0
                    else (
                        "blocked"
                        if (is_go_asia or "blockiert" in note_text.lower())
                        else "no_offers"
                    )
                )
                summary["storeReports"].append(
                    {
                        "store": store,
                        "rawCount": raw_count,
                        "savedCount": saved,
                        "sourcesUsed": sources_used,
                        "pagesFetched": pages_fetched,
                        "imagesCached": store_images,
                        "truncated": truncated,
                        "status": rep_status,
                        "error": "",
                        "note": note_text,
                    }
                )
            except Exception as exc:
                err_detail = f"{type(exc).__name__}: {str(exc)[:120]}" if str(exc) else type(exc).__name__
                logger.exception("Angebotsabruf für %s fehlgeschlagen: %s", store, exc)
                summary["errors"].append(f"{store}: {err_detail}")
                summary["counts"][store] = 0
                summary["storeReports"].append(
                    {
                        "store": store,
                        "rawCount": len(collected),
                        "savedCount": 0,
                        "sourcesUsed": sources_used,
                        "pagesFetched": pages_fetched,
                        "imagesCached": 0,
                        "truncated": False,
                        "status": "unreachable",
                        "error": f"Abruf fehlgeschlagen ({err_detail}) (vorherige Angebote bleiben erhalten).",
                        "note": "",
                    }
                )
            finally:
                collected.clear()
                refined.clear()
                if idx % 5 == 0 or idx == total_stores:
                    gc.collect()
                    trim_process_heap()
                if total_stores > 1 and idx < total_stores and not (cancel_check and cancel_check()):
                    time.sleep(0.15)
    gc.collect()
    trim_process_heap()
    summary["cached_images"] = cached_total
    logger.info(
        "[offers] Abruf beendet: %d Angebote über %d Märkte (%d Fehler)",
        summary["total"],
        total_stores,
        len(summary["errors"]),
    )
    return summary


if __name__ == "__main__":
    from db.connection import init_db
    from db.preferences_repo import get_pref, load_user_preferences
    from db.stores_repo import get_custom_store_config_map, save_last_offer_fetch_report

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
        store_all_categories=True,
        location_hint=prefs.location_hint,
        postal_code=get_pref("postal_code", DEFAULT_POSTAL_CODE, user_id=1),
        city=get_pref("city", "", user_id=1),
        rewe_market_id=get_pref("rewe_market_id", DEFAULT_REWE_MARKET_ID, user_id=1),
        custom_store_configs=get_custom_store_config_map(),
    )
    save_last_offer_fetch_report(result, user_id=1)
    print(
        f"Wochenangebote {result['week_key']}: {result['total']} gespeichert, "
        f"{result['cached_images']} Bilder zwischengespeichert ({result['counts']})"
    )
