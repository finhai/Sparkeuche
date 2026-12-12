"""Reste-Retter Rezeptgenerator mit SearXNG-Quellprüfung und Koch-Rückfragen."""

from __future__ import annotations

import streamlit as st

from config import get_default_recipe_model
from db.budget_repo import list_excluded_items, save_planned_recipe
from db.inventory_repo import list_inventory
from db.preferences_repo import get_equipment_map, get_pref, load_user_preferences
from services.local_llm import LocalKitchenClient
from services.prompts import build_rescue_prompt
from services.recipe_verifier import search_grounded_recipes


def render_quick_rescue(*, user_id: int = 1, user_label: str = "Lokal") -> None:
    st.markdown("#### Reste-Retter")
    wish = st.text_input("Optionaler Wunsch", placeholder="z. B. warmes Pfannengericht unter 20 Minuten")
    if st.button("Rezepte aus meinem Vorrat vorschlagen", type="primary"):
        inventory = list_inventory(user_id=user_id)
        if not inventory:
            st.warning("Füge zuerst Artikel in deinen Vorrat ein.")
            return
        prefs = load_user_preferences(user_id=user_id)
        equipment = get_equipment_map(user_id=user_id)
        excluded = list_excluded_items(user_id=user_id)
        prompt = build_rescue_prompt(inventory, prefs, equipment, excluded, wish=wish)
        client = LocalKitchenClient(
            recipe_model=get_pref("recipe_model", get_default_recipe_model(), user_id=user_id),
            user_label=user_label,
        )
        with st.spinner("Generiere lokale Reste-Retter-Rezepte …"):
            res = client.generate_rescue_recipes(prompt)
        st.session_state["_rescue_result"] = res.model_dump()

    result = st.session_state.get("_rescue_result")
    if not result:
        return
    if result.get("two_meal_combo"):
        st.info(f"2-Gerichte-Kombi: {' + '.join(result['two_meal_combo'])} — {result.get('combo_explanation', '')}")
    for idx, recipe in enumerate(result.get("recipes") or []):
        with st.container(border=True):
            st.markdown(f"**{recipe['title']}** · {recipe.get('prep_time', '')} · {recipe.get('servings', 2)} Portionen")
            if recipe.get("summary"):
                st.caption(recipe["summary"])
            c1, c2 = st.columns(2)
            with c1:
                if st.button("Einplanen", key=f"plan_rescue_{idx}"):
                    save_planned_recipe(recipe, user_id=user_id)
                    st.success("Als geplantes Rezept gespeichert.")
            with c2:
                if st.button("Online abgleichen (SearXNG)", key=f"verify_rescue_{idx}"):
                    hits = search_grounded_recipes(recipe["title"])
                    st.session_state[f"_verify_{idx}"] = [h.__dict__ for h in hits]
            for hit in st.session_state.get(f"_verify_{idx}") or []:
                st.markdown(f"- [{hit['title']}]({hit['url']})")
            q = st.text_input("Rückfrage zu diesem Rezept", key=f"rq_{idx}")
            if q and st.button("Fragen", key=f"rq_btn_{idx}"):
                client = LocalKitchenClient(
                    recipe_model=get_pref("recipe_model", get_default_recipe_model(), user_id=user_id),
                    user_label=user_label,
                )
                ans = client.ask_cooking_followup(str(recipe), q)
                st.write(ans)
