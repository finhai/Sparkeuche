"""Seitenleiste mit angemeldetem Konto, schneller Modellwahl und lokalem Ollama-Status."""

from __future__ import annotations

from typing import Any

import streamlit as st

from config import AVAILABLE_MODELS, get_default_recipe_model, get_default_vision_model
from db.preferences_repo import get_pref, load_user_preferences, set_pref
from services.llm_queue import get_available_ram_mb
from services.local_llm import fetch_ollama_health
from ui.auth_view import clear_client_session


def render_sidebar(current_user: dict[str, Any]) -> None:
    user_id = int(current_user["id"])
    with st.sidebar:
        role_label = "Admin" if current_user.get("role") == "admin" else "Mitglied"
        st.markdown(f"#### {current_user.get('display_name') or current_user.get('username')}")
        st.caption(f"@{current_user.get('username')} · {role_label}")
        if st.button("Abmelden", key="sidebar_logout", use_container_width=True):
            clear_client_session()
            st.rerun()

        st.divider()
        st.markdown("#### Lokale Modelle")
        cur_recipe = get_pref("recipe_model", get_default_recipe_model(), user_id=user_id)
        cur_vision = get_pref("vision_model", get_default_vision_model(), user_id=user_id)

        recipe_idx = AVAILABLE_MODELS.index(cur_recipe) if cur_recipe in AVAILABLE_MODELS else 0
        vision_idx = AVAILABLE_MODELS.index(cur_vision) if cur_vision in AVAILABLE_MODELS else 1

        next_recipe = st.selectbox("Rezept- & Planungsmodell", AVAILABLE_MODELS, index=recipe_idx)
        next_vision = st.selectbox("Vision- & Scanner-Modell", AVAILABLE_MODELS, index=vision_idx)
        if next_recipe != cur_recipe:
            set_pref("recipe_model", next_recipe, user_id=user_id)
        if next_vision != cur_vision:
            set_pref("vision_model", next_vision, user_id=user_id)

        st.divider()
        prefs = load_user_preferences(user_id=user_id)
        st.caption(f"Ernährung: {prefs.diet}")
        st.caption(f"Portionen: {prefs.servings} · Max. {prefs.max_prep_minutes} Min.")
        st.caption(f"Region: {prefs.location_hint}")

        st.divider()
        ram = get_available_ram_mb()
        if st.button("Ollama-Status prüfen", use_container_width=True):
            st.session_state["_sidebar_ollama_health"] = fetch_ollama_health()
        health = st.session_state.get("_sidebar_ollama_health")
        if health:
            if health.get("reachable"):
                st.success(f"Ollama erreichbar ({len(health.get('models') or [])} Modelle)")
            else:
                st.warning("Ollama aktuell nicht erreichbar")
        if ram is not None:
            st.caption(f"Freier RAM: {ram:.0f} MB")
