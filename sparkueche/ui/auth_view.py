"""Anmelde- und Ersteinrichtungs-Ansicht für lokale SparKüche-Haushaltskonten."""

from __future__ import annotations

from typing import Any

import streamlit as st

from db.auth_repo import (
    authenticate_user,
    create_initial_admin,
    create_session,
    get_user_by_session_token,
    has_any_users,
    revoke_session,
)

SESSION_TOKEN_KEY = "_sparkueche_session_token"
_TRANSIENT_KEYS_PREFIXES = ("_rescue_", "_verify_", "_edit_inv_", "audit_", "shop_act_")
_TRANSIENT_EXACT_KEYS = (
    "sparkueche_pending_shopping_actions",
    "sparkueche_shopping_replan_needed",
    "_prev_tab",
)


def clear_client_session() -> None:
    """Löscht Sitzungs-Token und nutzerbezogene Zwischenstände aus st.session_state."""
    token = str(st.session_state.pop(SESSION_TOKEN_KEY, "") or "")
    if token:
        revoke_session(token)
    for key in list(st.session_state.keys()):
        if key in _TRANSIENT_EXACT_KEYS or key.startswith(_TRANSIENT_KEYS_PREFIXES):
            st.session_state.pop(key, None)


def get_session_token() -> str:
    return str(st.session_state.get(SESSION_TOKEN_KEY) or "")


def _complete_sign_in(user_id: int) -> None:
    """Erstellt die Sitzung und wechselt den Query-Parameter, damit Passwortmanager den Login erkennen."""
    st.session_state[SESSION_TOKEN_KEY] = create_session(user_id)
    st.query_params.pop("auth", None)
    st.query_params["tab"] = "vorrat"
    st.rerun()


def require_authenticated_user() -> dict[str, Any] | None:
    """Prüft die aktive Sitzung (nur in session_state, niemals in URL-Parametern)."""
    token = get_session_token()
    if token:
        user = get_user_by_session_token(token)
        if user is not None:
            if "auth" in st.query_params:
                st.query_params.pop("auth", None)
            return user
        clear_client_session()

    first_run = not has_any_users()
    target_auth = "setup" if first_run else "login"
    if st.query_params.get("auth") != target_auth:
        st.query_params["auth"] = target_auth

    _, center, _ = st.columns([1.2, 2.0, 1.2])
    with center:
        st.markdown("## SparKüche")
        st.caption("100 % lokal · Eigene Vorräte, Scans, Wochenpläne und Budgets pro Konto.")

        if first_run:
            with st.container(border=True):
                st.markdown("#### Ersteinrichtung: Admin-Konto anlegen")
                st.caption(
                    "Das erste Konto erhält Admin-Rechte und übernimmt eventuell migrierte Bestandsdaten. "
                    "Danach ist die öffentliche Registrierung automatisch geschlossen."
                )
                with st.form("initial_admin_setup"):
                    display_name = st.text_input(
                        "Anzeigename (optional)",
                        placeholder="z. B. Max",
                        autocomplete="name",
                    )
                    username = st.text_input(
                        "Benutzername",
                        placeholder="z. B. faule",
                        autocomplete="username",
                    )
                    pw1 = st.text_input(
                        "Passwort (mind. 10 Zeichen)",
                        type="password",
                        autocomplete="new-password",
                    )
                    pw2 = st.text_input(
                        "Passwort wiederholen",
                        type="password",
                        autocomplete="new-password",
                    )
                    submitted = st.form_submit_button("Admin-Konto erstellen", type="primary", use_container_width=True)
                    if submitted:
                        if pw1 != pw2:
                            st.error("Die beiden Passwörter stimmen nicht überein.")
                        else:
                            try:
                                user = create_initial_admin(username, pw1, display_name=display_name)
                                _complete_sign_in(int(user["id"]))
                            except ValueError as exc:
                                st.error(str(exc))
            st.caption("Hinweis für Passwortmanager (z. B. NordPass): Falls kein Speicher-Dialog erscheint, bitte einmalig für sparkueche.local hinterlegen.")
            return None

        with st.container(border=True):
            st.markdown("#### Anmelden")
            with st.form("local_login_form"):
                username = st.text_input("Benutzername", autocomplete="username")
                password = st.text_input("Passwort", type="password", autocomplete="current-password")
                submitted = st.form_submit_button("Anmelden", type="primary", use_container_width=True)
                if submitted:
                    user, err = authenticate_user(username, password)
                    if user is None:
                        st.error(err)
                    else:
                        _complete_sign_in(int(user["id"]))
            st.caption("Weitere Haushaltskonten legt der Admin unter „7. Einstellungen“ an.")
    return None
