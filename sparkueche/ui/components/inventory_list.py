"""Vorratsliste: Mini-Fotos, Ohne Fotos, Tabelle, Inline-Editor, Rest-Presets und sichtbare Foto-Prüfung."""

from __future__ import annotations

import base64
import html
from pathlib import Path

import pandas as pd
import streamlit as st

import config
from config import FILL_LEVEL_TAGS, INVENTORY_CATEGORIES, URGENCY_STATUSES
from db.budget_repo import list_receipts_for_month
from db.inventory_repo import (
    apply_inventory_cleanup,
    consume_one_unit,
    deduct_numeric_amount,
    delete_inventory_item,
    format_expiry_badge,
    list_inventory,
    mark_item_opened,
    normalize_amount_with_fill_tag,
    preview_inventory_cleanup,
    update_inventory_item,
)
from db.preferences_repo import get_pref, set_pref
from services.ingredient_icons import (
    find_items_needing_photo_audit,
    load_photo_meta,
    save_photo_meta,
)
from services.net_safety import is_confined_data_image_path
from services.product_images import (
    download_and_cache_product_image,
    save_uploaded_product_icon,
    search_product_photo_candidates,
    user_image_dir,
)

SORT_OPTIONS: tuple[str, ...] = (
    "Dringlichkeit",
    "MHD aufsteigend",
    "MHD absteigend",
    "Name A → Z",
    "Name Z → A",
    "Kategorie",
    "Neueste zuerst",
    "Menge absteigend",
)

_MIME_BY_SUFFIX: dict[str, str] = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
}


def _inline_thumb_data_uri(abs_path: Path, *, max_bytes: int = 512 * 1024) -> str:
    mime = _MIME_BY_SUFFIX.get(abs_path.suffix.lower())
    if not mime or not abs_path.is_file():
        return ""
    try:
        if abs_path.stat().st_size > max_bytes:
            return ""
        encoded = base64.b64encode(abs_path.read_bytes()).decode("ascii")
        return f"data:{mime};base64,{encoded}"
    except OSError:
        return ""


def _render_photo_audit_panel(items: list[dict], *, user_id: int) -> None:
    meta_dir = user_image_dir(user_id)
    meta = load_photo_meta(icon_dir=meta_dir)
    flagged = find_items_needing_photo_audit(items, meta)
    if not flagged:
        return
    st.markdown(f"#### Foto-Prüfung ({len(flagged)} offen)")
    st.caption("Fehlende oder unbestätigte Markenartikel werden direkt angezeigt — inklusive Marken- & Verpackungsprüfung.")
    target = flagged[0]
    c_info, c_ok, c_skip = st.columns([3.5, 1.5, 1], vertical_alignment="center")
    with c_info:
        st.markdown(f"**{target['name']}** · {target.get('amount') or 'ohne Menge'}")
    with c_ok:
        if st.button("Aktuelles Foto passt", key=f"verify_ok_{target['id']}", use_container_width=True):
            meta[target["name"].strip().lower()] = {"verified": True, "path": target.get("image_url", "")}
            save_photo_meta(meta, icon_dir=meta_dir)
            st.rerun()
    with c_skip:
        query_key = f"audit_q_{target['id']}"
        if st.button("Kandidaten laden", key=f"audit_go_{target['id']}", use_container_width=True):
            q = st.session_state.get(query_key, target["name"])
            st.session_state[f"audit_res_{target['id']}"] = search_product_photo_candidates(q, limit=4)

    st.text_input("Suchbegriff verfeinern", value=target["name"], key=f"audit_q_{target['id']}")
    upload = st.file_uploader(
        "Oder eigenes Produktfoto hochladen (weißer Rand wird entfernt)",
        type=["png", "jpg", "webp"],
        key=f"audit_up_{target['id']}",
    )
    if upload is not None:
        rel_path = save_uploaded_product_icon(target["name"], upload.getvalue(), user_id=user_id)
        update_inventory_item(int(target["id"]), {"image_url": rel_path}, user_id=user_id)
        meta[target["name"].strip().lower()] = {"verified": True, "path": rel_path}
        save_photo_meta(meta, icon_dir=meta_dir)
        st.rerun()

    candidates = st.session_state.get(f"audit_res_{target['id']}") or []
    if candidates:
        cols = st.columns(4)
        for idx, cand in enumerate(candidates[:4]):
            with cols[idx]:
                st.image(cand["image_url"], width=64)
                st.caption(f"{cand['title'][:36]} · Score {cand['score']:.2f}")
                if cand.get("reasons"):
                    st.caption(" / ".join(cand["reasons"]))
                if st.button("Übernehmen", key=f"pick_{target['id']}_{idx}", use_container_width=True):
                    cached = download_and_cache_product_image(target["name"], cand["image_url"], user_id=user_id)
                    if cached:
                        update_inventory_item(int(target["id"]), {"image_url": cached}, user_id=user_id)
                        meta[target["name"].strip().lower()] = {"verified": True, "path": cached}
                        save_photo_meta(meta, icon_dir=meta_dir)
                        st.rerun()
    st.divider()


def _sort_items(items: list[dict], sort_by: str) -> list[dict]:
    rank = {status: idx for idx, status in enumerate(URGENCY_STATUSES)}
    if sort_by == "Dringlichkeit":
        return sorted(items, key=lambda r: (rank.get(r["status"], 9), r["expires_at"] or "9999-12-31", r["name"].lower()))
    if sort_by == "MHD aufsteigend":
        return sorted(items, key=lambda r: (r["expires_at"] or "9999-12-31", r["name"].lower()))
    if sort_by == "MHD absteigend":
        return sorted(items, key=lambda r: (r["expires_at"] or "0000-00-00", r["name"].lower()), reverse=True)
    if sort_by == "Name A → Z":
        return sorted(items, key=lambda r: r["name"].lower())
    if sort_by == "Name Z → A":
        return sorted(items, key=lambda r: r["name"].lower(), reverse=True)
    if sort_by == "Kategorie":
        return sorted(items, key=lambda r: (r["category"].lower(), r["name"].lower()))
    if sort_by == "Menge absteigend":
        return sorted(items, key=lambda r: float(r["quantity"]), reverse=True)
    return sorted(items, key=lambda r: int(r["id"]), reverse=True)


def render_inventory_list(*, user_id: int = 1) -> None:
    items = list_inventory(user_id=user_id)
    _render_photo_audit_panel(items, user_id=user_id)

    cleanup = preview_inventory_cleanup(user_id=user_id)
    if cleanup["normalized_count"] or cleanup["merge_remove_count"]:
        c_msg, c_btn = st.columns([4, 1.5], vertical_alignment="center")
        with c_msg:
            st.info(
                f"Aufräumvorschlag: {cleanup['normalized_count']} Mengenangaben normalisieren, "
                f"{cleanup['merge_remove_count']} exakte Duplikate zusammenführen."
            )
        with c_btn:
            if st.button("Jetzt bereinigen", use_container_width=True):
                res = apply_inventory_cleanup(user_id=user_id)
                st.success(f"{res['normalized']} normalisiert, {res['merged']} zusammengeführt.")
                st.rerun()

    saved_view = get_pref("inventory_view", "🖼️ Mini-Fotos", user_id=user_id)
    view_opts = ["🖼️ Mini-Fotos", "📋 Ohne Fotos", "📊 Tabelle"]
    f1, f2, f3, f4 = st.columns([2.2, 1.6, 1.6, 1.6])
    with f1:
        search = st.text_input("Suche", placeholder="z. B. Tomatenmark, Hafermilch …", label_visibility="collapsed")
    with f2:
        status_filter = st.selectbox("Dringlichkeit", ["Alle", *URGENCY_STATUSES], label_visibility="collapsed")
    with f3:
        cat_filter = st.selectbox("Kategorie", ["Alle", *INVENTORY_CATEGORIES], label_visibility="collapsed")
    with f4:
        sort_by = st.selectbox("Sortierung", SORT_OPTIONS, label_visibility="collapsed")

    view = st.segmented_control(
        "Darstellung",
        view_opts,
        default=saved_view if saved_view in view_opts else view_opts[0],
        label_visibility="collapsed",
    )
    if view and view != saved_view:
        set_pref("inventory_view", view, user_id=user_id)

    filtered = [
        it
        for it in items
        if (not search or search.lower() in it["name"].lower() or search.lower() in it["category"].lower())
        and (status_filter == "Alle" or it["status"] == status_filter)
        and (cat_filter == "Alle" or it["category"] == cat_filter)
    ]
    filtered = _sort_items(filtered, sort_by)

    if not filtered:
        st.info("Keine Vorratsartikel für diese Filter gefunden.")
        return

    if view == "📊 Tabelle":
        df = pd.DataFrame(filtered)[["id", "name", "quantity", "amount", "category", "status", "expires_at"]]
        edited = st.data_editor(df, num_rows="dynamic", disabled=["id"], use_container_width=True, key="inv_table_editor")
        if st.button("Tabellenänderungen speichern", type="primary"):
            orig_map = {int(r["id"]): r for r in filtered}
            kept_ids: set[int] = set()
            for _, row in edited.iterrows():
                if pd.isna(row.get("id")):
                    continue
                iid = int(row["id"])
                kept_ids.add(iid)
                orig = orig_map.get(iid)
                if not orig:
                    continue
                patch = {
                    col: row[col]
                    for col in ("name", "quantity", "amount", "category", "status", "expires_at")
                    if str(row[col]) != str(orig[col])
                }
                if patch:
                    update_inventory_item(iid, patch, user_id=user_id)
            for gone_id in set(orig_map) - kept_ids:
                delete_inventory_item(gone_id, user_id=user_id)
            st.success("Änderungen gespeichert.")
            st.rerun()
        return

    show_photos = view != "📋 Ohne Fotos"
    for item in filtered:
        iid = int(item["id"])
        col_main, col_minus, col_open, col_edit, col_del = st.columns([5.6, 0.7, 0.7, 0.7, 0.7], vertical_alignment="center")
        with col_main:
            safe_name = html.escape(item["name"], quote=True)
            safe_meta = html.escape(
                " · ".join(
                    p
                    for p in (
                        f"{item['quantity']:g} × {item['amount']}" if item["amount"] else f"{item['quantity']:g} Stk.",
                        item["category"],
                        format_expiry_badge(item.get("expires_at") or ""),
                    )
                    if p
                ),
                quote=True,
            )
            thumb_html = ""
            raw_img = (item.get("image_url") or "").strip()
            if show_photos and raw_img and is_confined_data_image_path(raw_img, user_id=user_id):
                abs_path = (config.BASE_DIR / raw_img) if not Path(raw_img).is_absolute() else Path(raw_img)
                data_uri = _inline_thumb_data_uri(abs_path)
                if data_uri:
                    thumb_html = f"<img class='sk-thumb' src='{data_uri}' alt='' />"
            st.html(
                f"<div class='sk-row'>{thumb_html}<div><div><strong>{safe_name}</strong></div>"
                f"<div style='font-size:0.84rem;opacity:0.86'>{safe_meta}</div></div></div>"
            )
        with col_minus:
            if st.button("➖", key=f"minus_{iid}", help="1 Einheit verbrauchen"):
                consume_one_unit(iid, user_id=user_id)
                st.rerun()
        with col_open:
            if st.button("🔓", key=f"open_{iid}", help="Als geöffnet markieren"):
                mark_item_opened(iid, user_id=user_id)
                st.rerun()
        with col_edit:
            if st.button("✏️", key=f"edit_btn_{iid}", help="Bearbeiten / Restmenge"):
                cur = st.session_state.get("_edit_inv_id")
                st.session_state["_edit_inv_id"] = None if cur == iid else iid
                st.rerun()
        with col_del:
            if st.button("🗑️", key=f"del_{iid}", help="Löschen"):
                delete_inventory_item(iid, user_id=user_id)
                st.rerun()

        if st.session_state.get("_edit_inv_id") == iid:
            with st.container(border=True):
                p1, p2, p3, p4, p5 = st.columns(5)
                if p1.button("−50 g", key=f"d50_{iid}", use_container_width=True):
                    update_inventory_item(iid, {"amount": deduct_numeric_amount(item["amount"], 50, "g")}, user_id=user_id)
                    st.rerun()
                if p2.button("−100 g", key=f"d100_{iid}", use_container_width=True):
                    update_inventory_item(iid, {"amount": deduct_numeric_amount(item["amount"], 100, "g")}, user_id=user_id)
                    st.rerun()
                if p3.button("−250 g", key=f"d250_{iid}", use_container_width=True):
                    update_inventory_item(iid, {"amount": deduct_numeric_amount(item["amount"], 250, "g")}, user_id=user_id)
                    st.rerun()
                if p4.button("½ voll", key=f"half_{iid}", use_container_width=True):
                    update_inventory_item(iid, {"amount": normalize_amount_with_fill_tag(item["amount"], "½ voll")}, user_id=user_id)
                    st.rerun()
                if p5.button("¼ voll", key=f"qtr_{iid}", use_container_width=True):
                    update_inventory_item(iid, {"amount": normalize_amount_with_fill_tag(item["amount"], "¼ voll")}, user_id=user_id)
                    st.rerun()
                new_amt = st.text_input("Menge / Füllstand", value=item["amount"], key=f"ea_{iid}")
                new_fill = st.selectbox("Füllstand setzen", ["(beibehalten)", *FILL_LEVEL_TAGS], key=f"ef_{iid}")
                new_exp = st.text_input("Haltbar bis (YYYY-MM-DD)", value=item["expires_at"], key=f"ee_{iid}")
                if st.button("Speichern", key=f"es_{iid}", type="primary"):
                    amt_val = new_amt if new_fill == "(beibehalten)" else normalize_amount_with_fill_tag(new_amt, new_fill)
                    update_inventory_item(iid, {"amount": amt_val, "expires_at": new_exp}, user_id=user_id)
                    st.session_state["_edit_inv_id"] = None
                    st.rerun()

    if cleanup["duplicate_groups"]:
        with st.expander("Doppelte Produktnamen mit aktuellen Kassenbons abgleichen"):
            receipts = list_receipts_for_month(user_id=user_id, limit=10)
            for grp in cleanup["duplicate_groups"]:
                name = grp[0]["name"]
                hits = [
                    r["source_label"]
                    for r in receipts
                    if any(name.lower() in str(x.get("name", "")).lower() for x in r.get("items") or [])
                ]
                st.write(f"• **{name}** ({len(grp)} Einträge) — Bons: {', '.join(hits) or 'kein Treffer'}")
