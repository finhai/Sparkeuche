"""Tab 5: 7-Tage- & Einzeltag-Wochenplan, Brunnthal-Umweg-Hinweis und Einkaufsliste."""

from __future__ import annotations

from datetime import date

import streamlit as st

from config import get_default_recipe_model
from db.budget_repo import (
    calculate_budget_pacing,
    get_budget_limits,
    list_excluded_items,
    list_expenses_for_month,
)
from db.inventory_repo import list_inventory
from db.offers_repo import (
    add_shopping_item,
    get_latest_meal_plan,
    list_offers,
    list_shopping_list,
    save_meal_plan,
    set_shopping_item_checked,
)
from db.preferences_repo import get_equipment_map, get_pref, load_user_preferences
from services.local_llm import LocalKitchenClient
from services.prompts import build_meal_plan_prompt
from services.shopping_replan import (
    PENDING_ACTIONS_KEY,
    REPLAN_NEEDED_KEY,
    apply_queued_shopping_actions,
)


def render(*, user_id: int = 1, user_label: str = "Lokal") -> None:
    if st.session_state.pop(REPLAN_NEEDED_KEY, False):
        st.info("Vorgemerkte Einkaufslisten-Änderungen wurden beim Tab-Wechsel gespeichert. Plane betroffene Tage bei Bedarf neu.")

    ym = date.today().strftime("%Y-%m")
    limits = get_budget_limits(user_id=user_id)
    cooking_limit = limits.get("🍳 Kochen & Grundnahrungsmittel", 220.0)
    spent = sum(
        float(e["amount_eur"])
        for e in list_expenses_for_month(ym, user_id=user_id)
        if e["budget_category"] == "🍳 Kochen & Grundnahrungsmittel"
    )
    pacing = calculate_budget_pacing(cooking_limit, spent, year_month=ym)

    c_gen, _ = st.columns([2, 2])
    with c_gen:
        if st.button("7-Tage-Wochenplan erzeugen", type="primary", use_container_width=True):
            client = LocalKitchenClient(
                recipe_model=get_pref("recipe_model", get_default_recipe_model(), user_id=user_id),
                user_label=user_label,
            )
            current_inv = list_inventory(user_id=user_id)
            prompt = build_meal_plan_prompt(
                current_inv,
                list_offers(),
                pacing,
                load_user_preferences(user_id=user_id),
                get_equipment_map(user_id=user_id),
                list_excluded_items(user_id=user_id),
            )
            with st.spinner("Erstelle lokalen 7-Tage-Plan …"):
                plan = client.generate_meal_plan(prompt)
            save_meal_plan(plan.week_summary, plan.model_dump(), user_id=user_id)
            pantry_names = {it["name"].lower() for it in current_inv}
            for si in plan.shopping_items:
                add_shopping_item(
                    str(si.get("item") or ""),
                    user_id=user_id,
                    store=str(si.get("store") or "Beliebig"),
                    pantry_names=pantry_names,
                )
            st.rerun()

    latest = get_latest_meal_plan(user_id=user_id)
    if latest:
        structured = latest.get("structured") or {}
        if structured.get("detour_recommendation"):
            st.info(f"Umweg-Hinweis: {structured['detour_recommendation']}")
        for day in structured.get("days") or []:
            with st.container(border=True):
                st.markdown(
                    f"**{day.get('day')}** — {day.get('meal_title')} · {day.get('prep_time', '')} · ca. {float(day.get('estimated_cost_eur') or 0):.2f} €"
                )

    st.divider()
    st.markdown("#### Einkaufsliste")
    pending = st.session_state.setdefault(PENDING_ACTIONS_KEY, {})
    with st.form("add_shop_form", clear_on_submit=True):
        s1, s2, s3 = st.columns([3, 1.5, 1])
        new_item = s1.text_input("Artikel", placeholder="z. B. Hafermilch", label_visibility="collapsed")
        new_store = s2.selectbox("Markt", ["Beliebig", "Penny", "Aldi", "Rewe", "Edeka"], label_visibility="collapsed")
        if s3.form_submit_button("Hinzufügen", use_container_width=True) and new_item.strip():
            add_shopping_item(new_item, user_id=user_id, store=new_store)
            st.rerun()

    items = list_shopping_list(user_id=user_id)
    for it in items:
        iid = int(it["id"])
        col_chk, col_act = st.columns([4, 2], vertical_alignment="center")
        checked = col_chk.checkbox(f"{it['item']} ({it['store']})", value=bool(it["checked"]), key=f"shop_chk_{iid}")
        if checked != bool(it["checked"]):
            set_shopping_item_checked(iid, checked, user_id=user_id)
            st.rerun()
        choice = col_act.selectbox(
            "Aktion",
            ["keep", "have", "remove", "exclude"],
            index=0,
            key=f"shop_act_{iid}",
            label_visibility="collapsed",
        )
        pending[iid] = {"action": choice, "item": it["item"], "category": it["category"]}

    if any(spec.get("action") != "keep" for spec in pending.values()):
        if st.button("Ausgewählte Änderungen anwenden", type="primary"):
            apply_queued_shopping_actions(pending, user_id=user_id)
            st.session_state[PENDING_ACTIONS_KEY] = {}
            st.rerun()
