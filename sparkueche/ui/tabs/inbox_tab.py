"""Tab 2: Upload für Kassenbon-, Produktfoto- & Prospekt-Scan sowie Staging-Inbox."""

from __future__ import annotations

import streamlit as st

from config import get_configured_stores, get_default_vision_model
from db.inbox_repo import enqueue_scan
from db.preferences_repo import get_pref
from services.local_llm import LocalKitchenClient
from ui.components.back_camera import render_back_camera_uploader
from ui.components.scan_inbox import render_scan_inbox


def render(*, user_id: int = 1, user_label: str = "Lokal") -> None:
    st.markdown("#### Neuen Scan lokal auswerten")
    scan_type = st.segmented_control("Scan-Art", ["Kassenbon", "Produktfoto", "Prospekt"], default="Kassenbon")
    store = st.selectbox("Markt", get_configured_stores()) if scan_type == "Prospekt" else ""
    files = render_back_camera_uploader(key=f"desk_scan_{scan_type}")
    if files and st.button("Scan starten (lokales Ollama)", type="primary"):
        client = LocalKitchenClient(
            vision_model=get_pref("vision_model", get_default_vision_model(), user_id=user_id),
            user_label=user_label,
        )
        raw = [f.getvalue() for f in files]
        with st.spinner("Lokales Vision-Modell arbeitet …"):
            if scan_type == "Kassenbon":
                res = client.scan_receipt(raw)
                enqueue_scan(
                    "receipt",
                    res.source_label or res.store or "Kassenbon",
                    res.model_dump(),
                    user_id=user_id,
                    cooking_total_eur=res.cooking_total_eur,
                    snacks_total_eur=res.snacks_total_eur,
                    other_food_total_eur=res.other_food_total_eur,
                    excluded_note=res.excluded_note,
                )
            elif scan_type == "Produktfoto":
                res = client.scan_products(raw)
                enqueue_scan("product", "Produktfoto", res.model_dump(), user_id=user_id)
            else:
                res = client.scan_flyer(raw, store=store)
                enqueue_scan("flyer", f"Prospekt {store}", res.model_dump(), user_id=user_id)
        st.success("Scan in die Inbox übernommen.")
        st.rerun()

    st.divider()
    st.markdown("#### Scan-Inbox")
    render_scan_inbox(user_id=user_id)
