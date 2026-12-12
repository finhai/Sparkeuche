"""Kompakter Handy-Modus (?view=mobile) für LAN-PWA: Rückkamera-Scan, Einkauf & Koch-Modus."""

from __future__ import annotations

import json

import streamlit as st

from config import get_configured_stores, get_default_vision_model
from db.budget_repo import list_planned_recipes, log_cooked_recipe
from db.inbox_repo import enqueue_scan
from db.inventory_repo import apply_recipe_pantry_updates
from db.offers_repo import list_shopping_list, set_shopping_item_checked
from db.preferences_repo import get_pref
from services.local_llm import LocalKitchenClient
from ui.components.back_camera import render_back_camera_uploader


def render_mobile_view(*, user_id: int = 1, user_label: str = "Lokal") -> None:
    section = st.segmented_control(
        "Mobil-Bereich",
        options=["📷 Scannen", "🛒 Einkauf", "🍳 Kochen"],
        default="📷 Scannen",
        label_visibility="collapsed",
    )

    if section == "📷 Scannen":
        scan_kind = st.radio("Scan-Typ", ["Kassenbon", "Produktfotos", "Prospekt"], horizontal=True)
        store = st.selectbox("Markt", get_configured_stores()) if scan_kind == "Prospekt" else ""
        files = render_back_camera_uploader(key=f"mob_scan_{scan_kind}")
        if files and st.button("Lokal analysieren & in Inbox legen", type="primary", use_container_width=True):
            raw_images = [f.getvalue() for f in files]
            client = LocalKitchenClient(
                vision_model=get_pref("vision_model", get_default_vision_model(), user_id=user_id),
                user_label=user_label,
            )
            with st.spinner("Wird über lokale Ollama-Warteschlange ausgewertet …"):
                if scan_kind == "Kassenbon":
                    res = client.scan_receipt(raw_images)
                    enqueue_scan(
                        "receipt",
                        res.source_label or res.store or "Mobiler Kassenbon",
                        res.model_dump(),
                        user_id=user_id,
                        cooking_total_eur=res.cooking_total_eur,
                        snacks_total_eur=res.snacks_total_eur,
                        other_food_total_eur=res.other_food_total_eur,
                        excluded_note=res.excluded_note,
                    )
                elif scan_kind == "Produktfotos":
                    res = client.scan_products(raw_images)
                    enqueue_scan("product", "Mobiles Produktfoto", res.model_dump(), user_id=user_id)
                else:
                    res = client.scan_flyer(raw_images, store=store)
                    enqueue_scan("flyer", f"Prospekt {store}", res.model_dump(), user_id=user_id)
            st.success("In der Scan-Inbox gespeichert.")

    elif section == "🛒 Einkauf":
        items = list_shopping_list(user_id=user_id)
        if not items:
            st.info("Deine Einkaufsliste ist leer.")
            return
        grouped: dict[str, list[dict]] = {}
        for it in items:
            grouped.setdefault(it["store"] or "Beliebig", []).append(it)
        for store_name, rows in grouped.items():
            st.markdown(f"**{store_name}**")
            for row in rows:
                checked = st.checkbox(row["item"], value=bool(row["checked"]), key=f"mob_shop_{row['id']}")
                if checked != bool(row["checked"]):
                    set_shopping_item_checked(int(row["id"]), checked, user_id=user_id)
                    st.rerun()

    else:
        planned = list_planned_recipes(user_id=user_id)
        if not planned:
            st.info("Noch kein Rezept geplant. Wähle in der Desktop-Ansicht ein Rezept aus.")
            return
        active = planned[0]
        st.markdown(f"#### {active['title']}")
        st.caption(f"{active.get('prep_time', '')} · {active.get('servings', 2)} Portionen")
        steps = json.loads(active.get("steps_json") or "[]")
        for idx, step in enumerate(steps, start=1):
            st.checkbox(f"{idx}. {step}", key=f"mob_step_{active['id']}_{idx}")
        if st.button("Als gekocht markieren", type="primary", use_container_width=True):
            used = [u.strip() for u in (active.get("used_ingredients") or "").split(",") if u.strip()]
            apply_recipe_pantry_updates(used, user_id=user_id)
            log_cooked_recipe({"title": active["title"], "used_ingredients": used, "steps": steps}, user_id=user_id)
            st.success("Abgehakt und im Vorrat berücksichtigt.")
