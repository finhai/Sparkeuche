"""Einstiegspunkt der selbst gehosteten Streamlit-Anwendung SparKüche (127.0.0.1:8502)."""

from __future__ import annotations

import html

import streamlit as st

from db.connection import init_db
from db.inbox_repo import count_inbox
from services.bg_jobs import list_active_jobs
from services.llm_queue import get_llm_queue_status
from services.shopping_replan import (
    PENDING_ACTIONS_KEY,
    REPLAN_NEEDED_KEY,
    apply_queued_shopping_actions,
    inject_compact_ui_css,
)
from ui.auth_view import clear_client_session, require_authenticated_user
from ui.mobile_view import render_mobile_view
from ui.sidebar import render_sidebar
from ui.tabs import (
    budget_tab,
    cooking_tab,
    inbox_tab,
    inventory_tab,
    offers_tab,
    planner_tab,
    settings_tab,
)

st.set_page_config(
    page_title="SparKüche — Lokale Küche & Budget",
    page_icon="🥘",
    layout="wide",
    initial_sidebar_state="collapsed",
)

init_db()
inject_compact_ui_css()

TAB_KEYS = ("vorrat", "inbox", "kochen", "angebote", "wochenplan", "budget", "einstellungen")


@st.fragment(run_every=3)
def render_live_queue_banner() -> None:
    status = get_llm_queue_status()
    active_jobs = list_active_jobs()
    if not status["busy"] and not status["waiting_count"] and not active_jobs:
        return
    parts: list[str] = []
    active = status.get("active")
    if active:
        label = html.escape(str(active["task_label"]), quote=True)
        model = html.escape(str(active["model_name"]), quote=True)
        parts.append(
            f"<strong>Lokal aktiv:</strong> {label} ({model}) · {active['elapsed_s']:.0f} s / ca. {active['remaining_s']:.0f} s verbleibend"
        )
    if status["waiting_count"]:
        parts.append(
            f"Warteschlange: {status['waiting_count']}/{status['max_queue']} · ca. {status['total_estimated_wait_s']:.0f} s bis Start"
        )
    for job in active_jobs[:2]:
        parts.append(f"{html.escape(job['label'], quote=True)}: {html.escape(job['message'], quote=True)}")
    st.html(f"<div class='sk-queue-bar'>{' &nbsp;·&nbsp; '.join(parts)}</div>")


def main() -> None:
    current_user = require_authenticated_user()
    if current_user is None:
        return
    user_id = int(current_user["id"])
    user_label = str(current_user["username"])

    query_view = str(st.query_params.get("view", "desktop")).lower()
    is_mobile = query_view == "mobile"

    head_left, head_mid, head_sync, head_out = st.columns([3.5, 3, 1.0, 1.1], vertical_alignment="center")
    with head_left:
        st.markdown("### SparKüche")
    with head_mid:
        mode = st.segmented_control(
            "Ansicht",
            options=["🖥️ PC-Ansicht", "📱 Handy-Modus"],
            default="📱 Handy-Modus" if is_mobile else "🖥️ PC-Ansicht",
            label_visibility="collapsed",
        )
        if mode == "📱 Handy-Modus" and not is_mobile:
            st.query_params["view"] = "mobile"
            st.rerun()
        elif mode == "🖥️ PC-Ansicht" and is_mobile:
            st.query_params["view"] = "desktop"
            st.rerun()
    with head_sync:
        if st.button("🔄 Sync", use_container_width=True):
            st.rerun()
    with head_out:
        if st.button("Abmelden", use_container_width=True, help=f"Angemeldet als {current_user['display_name']}"):
            clear_client_session()
            st.rerun()

    if is_mobile:
        render_live_queue_banner()
        render_mobile_view(user_id=user_id, user_label=user_label)
        return

    render_sidebar(current_user)

    inbox_count = count_inbox(user_id=user_id)
    inbox_label = f"📥 2. Inbox & Scan ({inbox_count})" if inbox_count else "📥 2. Inbox & Scan"
    labels = {
        "vorrat": "🧊 1. Vorrat",
        "inbox": inbox_label,
        "kochen": "🍳 3. Kochen & Historie",
        "angebote": "🏷️ 4. Angebote",
        "wochenplan": "📅 5. Wochenplan",
        "budget": "💶 6. Budget & Bons",
        "einstellungen": "⚙️ 7. Einstellungen",
    }

    current_tab = str(st.query_params.get("tab", "vorrat")).lower()
    if current_tab not in TAB_KEYS:
        current_tab = "vorrat"

    selected_label = st.segmented_control(
        "Navigation",
        options=[labels[k] for k in TAB_KEYS],
        default=labels[current_tab],
        label_visibility="collapsed",
        key="main_nav_control",
    )
    selected_tab = next((k for k, v in labels.items() if v == selected_label), current_tab)

    prev_tab = st.session_state.get("_prev_tab", selected_tab)
    if prev_tab == "wochenplan" and selected_tab != "wochenplan":
        pending = st.session_state.get(PENDING_ACTIONS_KEY) or {}
        if any(spec.get("action") != "keep" for spec in pending.values()):
            apply_queued_shopping_actions(pending, user_id=user_id)
            st.session_state[PENDING_ACTIONS_KEY] = {}
            st.session_state[REPLAN_NEEDED_KEY] = True
    st.session_state["_prev_tab"] = selected_tab

    if selected_tab != current_tab:
        st.query_params["tab"] = selected_tab

    render_live_queue_banner()

    if selected_tab == "vorrat":
        inventory_tab.render(user_id=user_id)
    elif selected_tab == "inbox":
        inbox_tab.render(user_id=user_id, user_label=user_label)
    elif selected_tab == "kochen":
        cooking_tab.render(user_id=user_id, user_label=user_label)
    elif selected_tab == "angebote":
        offers_tab.render(user_id=user_id)
    elif selected_tab == "wochenplan":
        planner_tab.render(user_id=user_id, user_label=user_label)
    elif selected_tab == "budget":
        budget_tab.render(user_id=user_id)
    elif selected_tab == "einstellungen":
        settings_tab.render(current_user=current_user)


if __name__ == "__main__":
    main()
