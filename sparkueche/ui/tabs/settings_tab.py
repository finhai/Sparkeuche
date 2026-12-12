"""Tab 7: Präferenzen, Küchenausstattung, Ausschlussregeln, Konto/Admin, Modelle und Systemstatus."""

from __future__ import annotations

import shutil
import subprocess
from typing import Any

import streamlit as st

from config import (
    AVAILABLE_MODELS,
    CUISINE_OPTIONS,
    DIET_OPTIONS,
    get_default_recipe_model,
    get_default_vision_model,
)
from db.auth_repo import change_own_password, create_user, list_users, reset_password, set_user_active
from db.budget_repo import add_excluded_item, delete_excluded_item, list_excluded_items
from db.preferences_repo import (
    get_equipment_map,
    get_pref,
    load_user_preferences,
    save_user_preferences,
    set_equipment_item,
    set_pref,
)
from schemas import UserPreferences
from services.local_llm import fetch_ollama_health
from ui.auth_view import get_session_token


def _render_account_section(current_user: dict[str, Any]) -> None:
    user_id = int(current_user["id"])
    st.markdown("#### Konto & Sicherheit")
    role_text = "Administrator" if current_user.get("role") == "admin" else "Haushaltsmitglied"
    st.caption(f"Angemeldet als **{current_user.get('display_name')}** (`@{current_user.get('username')}`) · Rolle: {role_text}")

    with st.expander("Passwort ändern"):
        with st.form("change_own_pw_form", clear_on_submit=True):
            cur_pw = st.text_input("Aktuelles Passwort", type="password", autocomplete="current-password")
            new_pw1 = st.text_input("Neues Passwort (mind. 10 Zeichen)", type="password", autocomplete="new-password")
            new_pw2 = st.text_input("Neues Passwort wiederholen", type="password", autocomplete="new-password")
            if st.form_submit_button("Passwort aktualisieren", type="primary"):
                if new_pw1 != new_pw2:
                    st.error("Die neuen Passwörter stimmen nicht überein.")
                else:
                    try:
                        change_own_password(user_id, cur_pw, new_pw1, keep_token=get_session_token())
                        st.success("Passwort geändert. Andere aktive Sitzungen wurden abgemeldet.")
                    except ValueError as exc:
                        st.error(str(exc))

    if current_user.get("role") != "admin":
        return

    st.markdown("#### Haushaltskonten verwalten")
    st.caption("Jedes Konto hat einen eigenen Vorrat, eigene Scans, eigene Einkaufsliste und ein eigenes Budget. Wochenangebote werden geteilt.")
    with st.form("admin_create_user_form", clear_on_submit=True):
        c1, c2, c3, c4 = st.columns([1.4, 1.5, 1.7, 1.0])
        new_username = c1.text_input("Benutzername", placeholder="z. B. anna", autocomplete="off")
        new_display = c2.text_input("Anzeigename", placeholder="z. B. Anna", autocomplete="off")
        new_pw = c3.text_input("Startpasswort (≥ 10 Zeichen)", type="password", autocomplete="new-password")
        new_role = c4.selectbox("Rolle", ["member", "admin"])
        if st.form_submit_button("Konto anlegen", type="primary"):
            try:
                created = create_user(user_id, new_username, new_pw, display_name=new_display, role=new_role)
                st.success(f"Konto @{created['username']} angelegt.")
                st.rerun()
            except (ValueError, PermissionError) as exc:
                st.error(str(exc))

    for account in list_users(user_id):
        aid = int(account["id"])
        status_label = "aktiv" if account["is_active"] else "deaktiviert"
        u_info, u_toggle, u_reset = st.columns([3.4, 1.3, 1.3], vertical_alignment="center")
        u_info.write(f"• **{account['display_name']}** (`@{account['username']}`) · {account['role']} · {status_label}")
        if aid != user_id:
            btn_label = "Deaktivieren" if account["is_active"] else "Aktivieren"
            if u_toggle.button(btn_label, key=f"toggle_user_{aid}", use_container_width=True):
                try:
                    set_user_active(user_id, aid, not account["is_active"])
                    st.rerun()
                except (ValueError, PermissionError) as exc:
                    st.error(str(exc))
            if u_reset.button("Passwort zurücksetzen", key=f"open_reset_{aid}", use_container_width=True):
                cur = st.session_state.get("_admin_reset_uid")
                st.session_state["_admin_reset_uid"] = None if cur == aid else aid
                st.rerun()
        if st.session_state.get("_admin_reset_uid") == aid:
            with st.form(f"reset_pw_form_{aid}", clear_on_submit=True):
                rp1 = st.text_input(
                    f"Neues Passwort für @{account['username']} (≥ 10 Zeichen)",
                    type="password",
                    autocomplete="new-password",
                )
                if st.form_submit_button("Passwort setzen"):
                    try:
                        reset_password(user_id, aid, rp1)
                        st.session_state["_admin_reset_uid"] = None
                        st.success(f"Passwort für @{account['username']} zurückgesetzt.")
                        st.rerun()
                    except (ValueError, PermissionError) as exc:
                        st.error(str(exc))


def render(*, current_user: dict[str, Any] | None = None) -> None:
    user = current_user or {"id": 1, "username": "lokal", "display_name": "Lokal", "role": "member"}
    user_id = int(user["id"])

    prefs = load_user_preferences(user_id=user_id)
    with st.form("prefs_form"):
        diet = st.selectbox("Ernährungsform", DIET_OPTIONS, index=DIET_OPTIONS.index(prefs.diet) if prefs.diet in DIET_OPTIONS else 0)
        cuisines = st.multiselect("Küchenstile", CUISINE_OPTIONS, default=list(prefs.cuisines))
        servings = st.number_input("Standard-Portionen", min_value=1, max_value=12, value=prefs.servings)
        max_prep = st.number_input("Max. Zubereitungszeit (Min.)", min_value=10, max_value=180, value=prefs.max_prep_minutes)
        location_hint = st.text_input("Region / Supermarkt-Hinweis", value=prefs.location_hint)
        dislikes = st.text_input("Abneigungen / Allergien", value=prefs.dislikes)
        include_snacks = st.checkbox("Snacks & Getränke bei Angeboten einbeziehen", value=prefs.include_snacks_in_offers)
        if st.form_submit_button("Präferenzen speichern", type="primary"):
            save_user_preferences(
                UserPreferences(
                    diet=diet,
                    cuisines=tuple(cuisines) or prefs.cuisines,
                    dislikes=dislikes,
                    servings=int(servings),
                    location_hint=location_hint,
                    include_snacks_in_offers=include_snacks,
                    max_prep_minutes=int(max_prep),
                ),
                user_id=user_id,
            )
            st.success("Gespeichert.")

    st.divider()
    st.markdown("#### Küchenausstattung")
    st.caption("Ist 'Küchenwaage' deaktiviert, geben Rezepte Mengen in EL/Tassen/Stück an.")
    eq_map = get_equipment_map(user_id=user_id)
    cols = st.columns(4)
    for idx, (name, available) in enumerate(eq_map.items()):
        next_val = cols[idx % 4].checkbox(name, value=available, key=f"eq_{name}")
        if next_val != available:
            set_equipment_item(name, next_val, user_id=user_id)

    st.divider()
    st.markdown("#### Ausschlussregeln")
    with st.form("add_excl", clear_on_submit=True):
        c1, c2, c3, c4 = st.columns([2.5, 1.5, 1.5, 1])
        term = c1.text_input("Zutat / Gericht", placeholder="z. B. Koriander")
        mode = c2.selectbox("Modus", ["never", "snooze", "max_per_week"])
        until = c3.text_input("Pausiert bis / Max.", placeholder="2026-12-31 oder 1")
        if c4.form_submit_button("Regel anlegen", use_container_width=True) and term.strip():
            add_excluded_item(
                term,
                user_id=user_id,
                mode=mode,
                snooze_until=until if mode == "snooze" else "",
                max_per_week=int(until) if mode == "max_per_week" and until.isdigit() else 0,
            )
            st.rerun()
    for rule in list_excluded_items(user_id=user_id):
        r1, r2 = st.columns([5, 0.8])
        r1.write(f"• **{rule['item_name']}** ({rule['mode']})")
        if r2.button("🗑️", key=f"del_rule_{rule['id']}"):
            delete_excluded_item(int(rule["id"]), user_id=user_id)
            st.rerun()

    st.divider()
    _render_account_section(user)

    st.divider()
    st.markdown("#### Lokale Modelle & Systemstatus")
    cur_r = get_pref("recipe_model", get_default_recipe_model(), user_id=user_id)
    cur_v = get_pref("vision_model", get_default_vision_model(), user_id=user_id)
    m1, m2 = st.columns(2)
    nr = m1.selectbox("Rezeptmodell", AVAILABLE_MODELS, index=AVAILABLE_MODELS.index(cur_r) if cur_r in AVAILABLE_MODELS else 0)
    nv = m2.selectbox("Vision-Modell", AVAILABLE_MODELS, index=AVAILABLE_MODELS.index(cur_v) if cur_v in AVAILABLE_MODELS else 1)
    if nr != cur_r:
        set_pref("recipe_model", nr, user_id=user_id)
    if nv != cur_v:
        set_pref("vision_model", nv, user_id=user_id)

    health = fetch_ollama_health()
    disk = shutil.disk_usage("/")
    st.write(f"Ollama ({health['url']}): **{'erreichbar' if health['reachable'] else 'offline'}**")
    st.caption(f"Installierte Modelle: {', '.join(health.get('models') or []) or 'keine gemeldet'}")
    st.caption(f"Aktiv geladen (/api/ps): {', '.join(health.get('running') or []) or 'keins'}")
    st.caption(f"Freier RAM: {health.get('ram_available_mb')} MB · Speicher frei: {disk.free / (1024**3):.1f} GB")
    if shutil.which("nvidia-smi"):
        proc = subprocess.run(
            ["nvidia-smi", "--query-gpu=name,memory.used,memory.total", "--format=csv,noheader"],
            capture_output=True,
            text=True,
            timeout=3,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            st.caption(f"GPU: {proc.stdout.strip()}")
