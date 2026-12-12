"""Gemeinsame Übernahme-Logik für geprüfte Einträge aus der Scan-Inbox."""

from __future__ import annotations

import streamlit as st

from db.budget_repo import add_expense, archive_receipt
from db.inbox_repo import delete_inbox_entry, list_inbox
from db.inventory_repo import add_inventory_item
from db.offers_repo import save_offers


def render_scan_inbox(*, user_id: int = 1) -> None:
    entries = list_inbox(user_id=user_id)
    if not entries:
        st.info("Keine offenen Scans in der Inbox.")
        return
    for entry in entries:
        eid = int(entry["id"])
        payload = entry.get("payload") or {}
        with st.container(border=True):
            st.markdown(f"**{entry['source_label'] or entry['scan_type']}** · Typ: {entry['scan_type']} · {entry['created_at']}")
            if entry["excluded_note"]:
                st.caption(f"Ausgeschlossen (Pfand/Non-Food): {entry['excluded_note']}")
            if entry["scan_type"] == "flyer":
                offers = payload.get("offers") or []
                st.write(f"{len(offers)} erkannte Angebote")
            else:
                items = payload.get("items") or []
                st.write(f"{len(items)} erkannte Lebensmittel")
                for it in items[:12]:
                    st.caption(f"• {it.get('name')} ({it.get('quantity', 1)} × {it.get('amount', '')})")
            c_ok, c_del = st.columns(2)
            with c_ok:
                if st.button("Übernehmen", key=f"commit_inbox_{eid}", type="primary", use_container_width=True):
                    if entry["scan_type"] == "flyer":
                        save_offers(payload.get("offers") or [])
                    else:
                        items = payload.get("items") or []
                        for it in items:
                            if it.get("name"):
                                add_inventory_item(
                                    it["name"],
                                    user_id=user_id,
                                    quantity=float(it.get("quantity") or 1.0),
                                    amount=str(it.get("amount") or ""),
                                    category=str(it.get("category") or "Trocken & Konserven"),
                                    shelf_life_days=int(it.get("shelf_life_days") or 14),
                                )
                        if entry["scan_type"] == "receipt":
                            archive_receipt(
                                entry["source_label"] or "Kassenbon",
                                items,
                                user_id=user_id,
                                cooking_total_eur=float(entry["cooking_total_eur"] or 0.0),
                                snacks_total_eur=float(entry["snacks_total_eur"] or 0.0),
                                other_food_total_eur=float(entry["other_food_total_eur"] or 0.0),
                                excluded_note=entry["excluded_note"] or "",
                            )
                            if entry["cooking_total_eur"]:
                                add_expense(
                                    entry["cooking_total_eur"],
                                    "🍳 Kochen & Grundnahrungsmittel",
                                    user_id=user_id,
                                    source=entry["source_label"],
                                )
                            if entry["snacks_total_eur"]:
                                add_expense(
                                    entry["snacks_total_eur"],
                                    "🍿 Snacks, Süßes & Getränke",
                                    user_id=user_id,
                                    source=entry["source_label"],
                                )
                            if entry["other_food_total_eur"]:
                                add_expense(
                                    entry["other_food_total_eur"],
                                    "🥡 Auswärts / Bäcker / Sonstiges",
                                    user_id=user_id,
                                    source=entry["source_label"],
                                )
                    delete_inbox_entry(eid, user_id=user_id)
                    st.rerun()
            with c_del:
                if st.button("Verwerfen", key=f"drop_inbox_{eid}", use_container_width=True):
                    delete_inbox_entry(eid, user_id=user_id)
                    st.rerun()
