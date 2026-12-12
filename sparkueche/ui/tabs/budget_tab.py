"""Tab 6: Strikt monatsisoliertes Budget, Limits, Ausgaben und Kassenbon-Archiv."""

from __future__ import annotations

import re
from datetime import date

import streamlit as st

from config import BUDGET_CATEGORIES
from db.budget_repo import (
    add_expense,
    calculate_budget_pacing,
    delete_expense,
    get_budget_limits,
    list_expenses_for_month,
    list_receipts_for_month,
    set_budget_limit,
)

_YM_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def render(*, user_id: int = 1) -> None:
    today = date.today()
    raw_month = st.text_input("Monat (YYYY-MM, strikt isoliert ohne Übertrag)", value=today.strftime("%Y-%m")).strip()
    if not _YM_RE.match(raw_month):
        st.warning("Bitte Monat im Format JJJJ-MM eingeben (z. B. 2026-12).")
        return
    month_str = raw_month

    limits = get_budget_limits(user_id=user_id)
    expenses = list_expenses_for_month(month_str, user_id=user_id)

    cols = st.columns(len(BUDGET_CATEGORIES))
    for idx, cat in enumerate(BUDGET_CATEGORIES):
        spent = sum(float(e["amount_eur"]) for e in expenses if e["budget_category"] == cat)
        pacing = calculate_budget_pacing(limits.get(cat, 0.0), spent, year_month=month_str)
        with cols[idx]:
            st.metric(cat, f"{pacing['month_spent']:.2f} € / {pacing['month_limit']:.2f} €", delta=f"{pacing['month_remaining']:.2f} € frei")
            st.caption(f"Noch {pacing['days_remaining']} Tage · Wochenziel: {pacing['weekly_target']:.2f} €")

    with st.expander("Monatslimits anpassen"):
        for cat in BUDGET_CATEGORIES:
            val = st.number_input(cat, min_value=0.0, value=float(limits.get(cat, 0.0)), step=10.0, key=f"lim_{cat}")
            if val != limits.get(cat, 0.0):
                set_budget_limit(cat, val, user_id=user_id)

    with st.form("add_expense_form", clear_on_submit=True):
        e1, e2, e3, e4 = st.columns([1.2, 2.2, 1.8, 1])
        amount = e1.number_input("Betrag (€)", min_value=0.01, value=10.0, step=1.0)
        cat = e2.selectbox("Kategorie", BUDGET_CATEGORIES)
        source = e3.text_input("Quelle / Notiz", placeholder="z. B. Penny")
        if e4.form_submit_button("Buchen", type="primary", use_container_width=True):
            add_expense(
                amount,
                cat,
                user_id=user_id,
                source=source or "Manuell",
                spent_at=f"{month_str}-{min(today.day, 28):02d}",
            )
            st.rerun()

    st.markdown("#### Ausgaben im Monat")
    for exp in expenses:
        c_info, c_del = st.columns([5.5, 0.8], vertical_alignment="center")
        c_info.write(f"{exp['spent_at']} · **{float(exp['amount_eur']):.2f} €** · {exp['budget_category']} · {exp['source']}")
        if c_del.button("🗑️", key=f"del_exp_{exp['id']}"):
            delete_expense(int(exp["id"]), user_id=user_id)
            st.rerun()

    st.markdown("#### Archivierte Kassenbons")
    for rec in list_receipts_for_month(month_str, user_id=user_id):
        with st.expander(f"{rec['scanned_at']} · {rec['source_label']} ({float(rec['cooking_total_eur']):.2f} € Kochen)"):
            for it in rec.get("items") or []:
                st.caption(f"• {it.get('name')} — {float(it.get('price_eur') or 0):.2f} €")
            if rec.get("excluded_note"):
                st.caption(f"Ausgeschlossen: {rec['excluded_note']}")
