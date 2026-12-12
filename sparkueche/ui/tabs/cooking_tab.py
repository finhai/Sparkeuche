"""Tab 3: Reste-Retter, aktiver Koch-Modus, geplante & gekochte Rezepte."""

from __future__ import annotations

import json

import streamlit as st

from db.budget_repo import (
    delete_planned_recipe,
    list_cooked_recipes,
    list_planned_recipes,
    log_cooked_recipe,
    save_planned_recipe,
)
from db.inventory_repo import apply_recipe_pantry_updates
from ui.components.quick_rescue import render_quick_rescue


def render(*, user_id: int = 1, user_label: str = "Lokal") -> None:
    render_quick_rescue(user_id=user_id, user_label=user_label)
    st.divider()
    c_plan, c_hist = st.columns(2)
    with c_plan:
        st.markdown("#### Geplante Rezepte")
        planned = list_planned_recipes(user_id=user_id)
        if not planned:
            st.caption("Noch keine geplanten Rezepte.")
        for rec in planned:
            with st.container(border=True):
                st.markdown(f"**{rec['title']}** · {rec.get('cook_date', '')}")
                steps = json.loads(rec.get("steps_json") or "[]")
                with st.expander("Koch-Modus öffnen"):
                    for idx, step in enumerate(steps, start=1):
                        st.checkbox(f"{idx}. {step}", key=f"cook_step_{rec['id']}_{idx}")
                b1, b2 = st.columns(2)
                if b1.button("Gekocht & abziehen", key=f"done_{rec['id']}", type="primary"):
                    used = [u.strip() for u in (rec.get("used_ingredients") or "").split(",") if u.strip()]
                    touched = apply_recipe_pantry_updates(used, user_id=user_id)
                    log_cooked_recipe({"title": rec["title"], "used_ingredients": used, "steps": steps}, user_id=user_id)
                    delete_planned_recipe(int(rec["id"]), user_id=user_id)
                    st.success(f"Gespeichert. Im Vorrat angepasst: {', '.join(touched) or 'keine Treffer'}.")
                    st.rerun()
                if b2.button("Entfernen", key=f"rm_plan_{rec['id']}"):
                    delete_planned_recipe(int(rec["id"]), user_id=user_id)
                    st.rerun()

    with c_hist:
        st.markdown("#### Gekochte Historie")
        cooked = list_cooked_recipes(user_id=user_id)
        if not cooked:
            st.caption("Noch keine gekochten Einträge.")
        for rec in cooked:
            with st.container(border=True):
                st.markdown(f"**{rec['title']}** · {str(rec.get('cooked_at') or '')[:10]}")
                if st.button("Nochmal einplanen", key=f"requeue_{rec['id']}"):
                    orig = json.loads(rec.get("original_recipe_json") or "{}") or {"title": rec["title"]}
                    save_planned_recipe(orig, user_id=user_id)
                    st.rerun()
