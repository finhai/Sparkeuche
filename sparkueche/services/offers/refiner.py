"""Deterministische Deduplizierung und gebatchte lokale LLM-Bereinigung für Wochenangebote."""

from __future__ import annotations

import json
import os
from collections.abc import Callable
from typing import Any

from services.offers.app_requirement import detect_offer_app_requirement
from services.offers.base import classify_offer_category, is_non_food_category

_ALLOWED_CAT_LIST = (
    "'Kochen', 'Snacks & Getränke', 'Haushalt & Reinigung', "
    "'Drogerie & Pflege', 'Küche & Wohnen' oder 'Technik, Freizeit & Sonstiges'"
)


def _image_url_quality_score(url: str) -> int:
    u = (url or "").strip()
    if not u:
        return 0
    if u.startswith("data/"):
        return 100
    low = u.lower()
    if "img.hit.de/" in low:
        return 96
    if "mg2de.b-cdn.net" in low:
        return 92 if "/large." in low else 85
    if "content-media.bonial.biz" in low:
        if low.endswith(("/main.jpg", "/main.png", "/main.webp")):
            return 32
        return 78
    if any(tok in low for tok in ("cloudfront.net", "rewe", "penny", "dm-static.com")):
        return 74
    return 65 if low.startswith(("http://", "https://")) else 0


def _derive_offer_category(product: str, raw_category: str = "", unit: str = "") -> str:
    """Bestimmt zuverlässig eine der 6 Angebotskategorien (Food & Non-Food)."""
    return classify_offer_category(product, raw_category, unit)


def _is_ambiguous_offer(item: dict[str, Any]) -> bool:
    name = str(item.get("product") or "").strip()
    if not name or len(name) < 4:
        return True
    if not item.get("unit") or name.isupper() or any(ch in name for ch in ("*", "§", "###")):
        return True
    return False


def refine_offers(
    raw_offers: list[dict[str, Any]],
    *,
    user_id: int = 1,
    include_snacks: bool = False,
    include_non_food: bool = True,
    use_llm: bool = False,
    progress_cb: Callable[..., Any] | None = None,
    cancel_check: Callable[[], bool] | None = None,
) -> list[dict[str, Any]]:
    max_refine = int(os.getenv("SPARKUECHE_MAX_REFINE_ITEMS") or "24")
    deduped: list[dict[str, Any]] = []
    seen_idx: dict[tuple[str, str, float, str], int] = {}

    for raw in raw_offers:
        product = str(raw.get("product") or "").strip()
        unit = str(raw.get("unit") or "").strip()
        if not product:
            continue
        store = str(raw.get("store") or "Unbekannt").strip()
        price = round(max(0.0, float(raw.get("price") or 0.0)), 2)
        key = (store.lower(), product.lower(), price, unit.lower())
        existing_pos = seen_idx.get(key)
        if existing_pos is not None:
            existing = deduped[existing_pos]
            cand_img = str(raw.get("image_url") or "").strip()[:1000]
            if _image_url_quality_score(cand_img) > _image_url_quality_score(str(existing.get("image_url") or "")):
                existing["image_url"] = cand_img
            for field, max_len in (
                ("base_price", 120),
                ("valid_from", 32),
                ("valid_until", 32),
                ("sale_label", 60),
                ("note", 300),
            ):
                if not existing.get(field):
                    cand_val = str(raw.get(field) or "").strip()[:max_len]
                    if cand_val:
                        existing[field] = cand_val
            if "original_price" not in existing and raw.get("original_price") not in (None, ""):
                try:
                    parsed_orig = round(float(raw["original_price"]), 2)
                    if parsed_orig > price:
                        existing["original_price"] = parsed_orig
                except (TypeError, ValueError):
                    pass
            continue
        seen_idx[key] = len(deduped)
        category = _derive_offer_category(product, str(raw.get("offer_category") or ""), unit)
        if not include_non_food and is_non_food_category(category):
            continue
        entry: dict[str, Any] = {
            "store": store,
            "product": product,
            "price": price,
            "unit": unit,
            "base_price": str(raw.get("base_price") or "").strip(),
            "valid_from": str(raw.get("valid_from") or "").strip()[:32],
            "valid_until": str(raw.get("valid_until") or "").strip()[:32],
            "sale_label": str(raw.get("sale_label") or "").strip()[:60],
            "note": str(raw.get("note") or "").strip()[:300],
            "offer_category": category,
            "image_url": str(raw.get("image_url") or "").strip(),
        }
        raw_orig = raw.get("original_price")
        if raw_orig is not None and raw_orig != "":
            try:
                parsed_orig = round(float(raw_orig), 2)
                if parsed_orig > price:
                    entry["original_price"] = parsed_orig
            except (TypeError, ValueError):
                pass
        if isinstance(raw.get("tags"), list):
            entry["tags"] = [str(t).strip()[:40] for t in raw["tags"][:20] if str(t).strip()]
        elif isinstance(raw.get("tags_json"), str) and raw["tags_json"].strip():
            entry["tags_json"] = raw["tags_json"].strip()
        if raw.get("requires_app"):
            entry["requires_app"] = True
            if raw.get("app_program"):
                entry["app_program"] = str(raw["app_program"]).strip()[:48]
            if raw.get("non_app_price") not in (None, ""):
                try:
                    na = round(float(raw["non_app_price"]), 2)
                    if na > price:
                        entry["non_app_price"] = na
                except (TypeError, ValueError):
                    pass
        else:
            app_req = detect_offer_app_requirement(
                store=store,
                product=product,
                note=entry["note"],
                sale_label=entry["sale_label"],
                tags=entry.get("tags") if isinstance(entry.get("tags"), list) else None,
            )
            if app_req:
                entry["requires_app"] = True
                entry["app_program"] = str(app_req["app_program"])[:48]
                na = app_req.get("non_app_price")
                if isinstance(na, (int, float)) and float(na) > price:
                    entry["non_app_price"] = round(float(na), 2)
        deduped.append(entry)

    # Übertrage höherwertige Produktfotos über leicht abweichende Einheiten hinweg (z. B. '' vs '500 g')
    best_by_product: dict[tuple[str, str, float], tuple[int, str]] = {}
    for it in deduped:
        p_key = (str(it["store"]).lower(), str(it["product"]).lower(), float(it["price"]))
        img = str(it.get("image_url") or "").strip()
        sc = _image_url_quality_score(img)
        cur = best_by_product.get(p_key)
        if cur is None or sc > cur[0]:
            best_by_product[p_key] = (sc, img)
    for it in deduped:
        p_key = (str(it["store"]).lower(), str(it["product"]).lower(), float(it["price"]))
        best_sc, best_img = best_by_product.get(p_key, (0, ""))
        if best_img and best_sc > _image_url_quality_score(str(it.get("image_url") or "")):
            it["image_url"] = best_img

    ambiguous_indices = [idx for idx, it in enumerate(deduped) if _is_ambiguous_offer(it)][:max_refine]
    if use_llm and ambiguous_indices:
        from config import (
            get_default_recipe_model,
            get_server_llm_profile,
        )
        from services.llm_queue import resolve_dual_llm_route
        from services.local_llm import ollama_chat_json

        server_llm = get_server_llm_profile()
        dual_enabled = bool(server_llm.get("dualLlmEnabled"))
        ram_model = str(server_llm.get("ramModel") or "ollama/qwen3:4b")
        ram_min_free_mb = int(server_llm.get("ramMinFreeMb") or 6144)

        route = resolve_dual_llm_route(
            "refine",
            dual_enabled=dual_enabled,
            ram_model=ram_model,
            ram_min_free_mb=ram_min_free_mb,
            vram_model=get_default_recipe_model(),
        )

        batch_size = 10
        for offset in range(0, len(ambiguous_indices), batch_size):
            batch_idxs = ambiguous_indices[offset : offset + batch_size]
            batch_payload = [
                {"idx": i, "product": deduped[i]["product"], "unit": deduped[i]["unit"], "price": deduped[i]["price"]}
                for i in batch_idxs
            ]
            messages = [
                {
                    "role": "system",
                    "content": (
                        "Bereinige deutsche Supermarkt- und Drogerie-Angebote (Lebensmittel & Non-Food). "
                        f"Behalte idx bei, korrigiere Produktnamen/Einheiten und setze offer_category auf {_ALLOWED_CAT_LIST}. "
                        "Antworte als JSON-Liste unter {'items': [...]}."
                    ),
                },
                {"role": "user", "content": json.dumps(batch_payload, ensure_ascii=False)},
            ]
            try:
                resp = ollama_chat_json(
                    messages,
                    model=route["model"],
                    lane=route["lane"],
                    num_gpu=route["num_gpu"],
                    min_ram_mb=route["min_ram_mb"],
                    task_label="Angebots-Bereinigung",
                    progress_cb=progress_cb,
                    cancel_check=cancel_check,
                )
                updates = resp.get("items") if isinstance(resp, dict) else resp
                if isinstance(updates, list):
                    for upd in updates:
                        if not isinstance(upd, dict) or "idx" not in upd:
                            continue
                        idx = int(upd["idx"])
                        if idx not in batch_idxs:
                            continue
                        orig = deduped[idx]
                        clean_prod = str(upd.get("product") or orig["product"]).strip() or orig["product"]
                        clean_unit = str(upd.get("unit") or orig["unit"]).strip()
                        orig["product"] = clean_prod
                        orig["unit"] = clean_unit
                        orig["offer_category"] = _derive_offer_category(
                            clean_prod, str(upd.get("offer_category") or ""), clean_unit
                        )
            except Exception:
                continue

    if not include_snacks:
        deduped = [it for it in deduped if it["offer_category"] != "Snacks & Getränke"]
    if not include_non_food:
        deduped = [it for it in deduped if not is_non_food_category(it["offer_category"])]
    return deduped
