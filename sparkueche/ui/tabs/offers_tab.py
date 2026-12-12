"""Tab 4: Wochenangebote abrufen, filtern und auf die Einkaufsliste setzen."""

from __future__ import annotations

import streamlit as st

from config import get_configured_stores
from db.offers_repo import add_shopping_item, clear_offers, current_week_key, delete_offer, list_offers
from db.preferences_repo import load_user_preferences
from services.offers.engine import fetch_weekly_offers


def render(*, user_id: int = 1) -> None:
    stores = list(get_configured_stores())
    prefs = load_user_preferences(user_id=user_id)
    c_fetch, c_store, c_cat, c_clear = st.columns([2, 1.5, 1.5, 1.2], vertical_alignment="bottom")
    with c_store:
        store_filter = st.selectbox("Markt", ["Alle", *stores])
    with c_cat:
        cat_filter = st.selectbox("Kategorie", ["Alle", "Kochen", "Snacks & Getränke"])
    with c_fetch:
        if st.button(f"Angebote laden ({current_week_key()})", type="primary", use_container_width=True):
            target = stores if store_filter == "Alle" else [store_filter]
            with st.spinner("Lade lokale Wochenangebote …"):
                res = fetch_weekly_offers(target, include_snacks=prefs.include_snacks_in_offers, location_hint=prefs.location_hint)
            st.success(f"{res['total']} Angebote gespeichert.")
            st.rerun()
    with c_clear:
        if st.button("Leeren", use_container_width=True):
            clear_offers(store=None if store_filter == "Alle" else store_filter)
            st.rerun()

    offers = list_offers(store=store_filter, category=cat_filter)
    if not offers:
        st.info("Noch keine Angebote gespeichert.")
        return
    for offer in offers:
        oid = int(offer["id"])
        col_txt, col_add, col_del = st.columns([5.5, 1.5, 0.7], vertical_alignment="center")
        unit_text = f"({offer['unit']})" if offer.get("unit") else ""
        col_txt.markdown(
            f"**{offer['product']}** · {offer['store']} · **{float(offer['price']):.2f} €** "
            f"{unit_text} · {offer.get('offer_category', 'Kochen')}"
        )
        if col_add.button("Auf Liste", key=f"offer_add_{oid}", use_container_width=True):
            add_shopping_item(
                offer["product"],
                user_id=user_id,
                store=offer["store"],
                offer_store=offer["store"],
                offer_product=offer["product"],
                offer_price=float(offer["price"]),
            )
            st.toast(f"{offer['product']} hinzugefügt.")
        if col_del.button("🗑️", key=f"offer_del_{oid}"):
            delete_offer(oid)
            st.rerun()
