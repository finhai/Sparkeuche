"""Tab 1: Schnelle manuelle Vorratserfassung + Vorratsliste."""

from __future__ import annotations

import streamlit as st

from config import INVENTORY_CATEGORIES, URGENCY_STATUSES
from db.inventory_repo import add_inventory_item
from ui.components.inventory_list import render_inventory_list


def render(*, user_id: int = 1) -> None:
    with st.form("quick_add_inventory", clear_on_submit=True):
        c1, c2, c3, c4, c5, c6 = st.columns([2.6, 0.9, 1.3, 1.8, 1.6, 1.1])
        name = c1.text_input("Produkt", placeholder="z. B. San Fabio Tomatenmark")
        qty = c2.number_input("Anzahl", min_value=0.1, value=1.0, step=0.5)
        amount = c3.text_input("Menge", placeholder="200 g")
        category = c4.selectbox("Kategorie", INVENTORY_CATEGORIES)
        status = c5.selectbox("Status", URGENCY_STATUSES, index=2)
        days = c6.number_input("Tage", min_value=1, max_value=730, value=14)
        submitted = st.form_submit_button("Zum Vorrat hinzufügen", type="primary")
        if submitted:
            if not name.strip():
                st.warning("Bitte einen Produktnamen eingeben.")
            else:
                add_inventory_item(
                    name,
                    user_id=user_id,
                    quantity=qty,
                    amount=amount,
                    category=category,
                    status=status,
                    shelf_life_days=int(days),
                )
                st.rerun()
    render_inventory_list(user_id=user_id)
