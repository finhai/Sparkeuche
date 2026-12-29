"""Angebote-, Wochenplan- und Einkaufslisten-Repository."""

from __future__ import annotations

import json
import re
from datetime import date
from pathlib import Path
from typing import Any

from db.connection import get_connection

NON_BUYABLE_ITEMS: frozenset[str] = frozenset(
    {"wasser", "leitungswasser", "kaltes wasser", "warmes wasser", "heißes wasser", "kochwasser", "eiswürfel"}
)


def current_week_key(today: date | None = None) -> str:
    ref = today or date.today()
    iso_year, iso_week, _ = ref.isocalendar()
    return f"{iso_year}-W{iso_week:02d}"


def normalize_base_item(label: str) -> str:
    cleaned = re.sub(r"\b\d+(?:[.,]\d+)?\s*(?:kg|g|ml|l|stk\.?|stück|el|tl|pack(?:ung)?|dose[n]?|glas|gläser|tube[n]?|bund)\b", "", label or "", flags=re.IGNORECASE)
    cleaned = re.sub(r"\([^)]*\)", "", cleaned)
    cleaned = re.sub(r"[^a-zA-ZäöüÄÖÜß\s-]", " ", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip().lower()


def list_offers(
    *,
    store: str | None = None,
    week_key: str | None = None,
    category: str | None = None,
    limit: int | None = None,
    db_path: str | Path | None = None,
) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []
    if store and store != "Alle":
        clauses.append("store = ?")
        params.append(store)
    if week_key:
        clauses.append("week_key = ?")
        params.append(week_key)
    if category and category != "Alle":
        clauses.append("offer_category = ?")
        params.append(category)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    limit_sql = ""
    if limit is not None and int(limit) > 0:
        limit_sql = " LIMIT ?"
        params.append(int(limit))
    with get_connection(db_path) as conn:
        rows = conn.execute(f"SELECT * FROM offers {where} ORDER BY store ASC, price ASC{limit_sql}", params).fetchall()
    return [dict(r) for r in rows]


def latest_offer_week_key(*, db_path: str | Path | None = None) -> str:
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT week_key FROM offers WHERE week_key != '' ORDER BY week_key DESC, id DESC LIMIT 1"
        ).fetchone()
    return str(row["week_key"]) if row and row["week_key"] else current_week_key()


def prune_old_offer_weeks(*, keep_weeks: int = 2, db_path: str | Path | None = None) -> int:
    keep = max(1, int(keep_weeks))
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT DISTINCT week_key FROM offers WHERE week_key != '' ORDER BY week_key DESC LIMIT ?",
            (keep,),
        ).fetchall()
        kept_keys = [str(r["week_key"]) for r in rows if r["week_key"]]
        if not kept_keys:
            return 0
        placeholders = ", ".join("?" for _ in kept_keys)
        cur = conn.execute(
            f"DELETE FROM offers WHERE week_key != '' AND week_key NOT IN ({placeholders})",
            kept_keys,
        )
        return int(cur.rowcount or 0)


def save_offers(
    offers: list[dict[str, Any]],
    *,
    week_key: str | None = None,
    replace_store: str | None = None,
    prune_weeks: bool = True,
    db_path: str | Path | None = None,
) -> int:
    wk = week_key or current_week_key()
    inserted = 0
    with get_connection(db_path) as conn:
        if replace_store:
            conn.execute("DELETE FROM offers WHERE store = ? AND week_key = ?", (replace_store, wk))
        seen: set[tuple[str, str, float, str]] = set()
        for raw in offers:
            store = str(raw.get("store") or replace_store or "Unbekannt").strip()
            product = str(raw.get("product") or "").strip()
            unit = str(raw.get("unit") or "").strip()
            try:
                price = round(max(0.0, float(raw.get("price") or 0.0)), 2)
            except (TypeError, ValueError):
                continue
            if not product:
                continue
            dedup_key = (store.lower(), product.lower(), price, unit.lower())
            if dedup_key in seen:
                continue
            seen.add(dedup_key)
            raw_orig = raw.get("original_price")
            orig_price: float | None = None
            if raw_orig is not None and raw_orig != "":
                try:
                    parsed_orig = round(float(raw_orig), 2)
                    if parsed_orig > 0:
                        orig_price = parsed_orig
                except (TypeError, ValueError):
                    orig_price = None
            raw_tags = raw.get("tags_json")
            if isinstance(raw.get("tags"), list):
                tags_json = json.dumps(
                    [str(t).strip()[:40] for t in raw["tags"][:20] if str(t).strip()],
                    ensure_ascii=False,
                )
            elif isinstance(raw_tags, str) and raw_tags.strip():
                tags_json = raw_tags.strip()
            else:
                tags_json = "[]"
            req_app = 1 if raw.get("requires_app") else 0
            app_prog = str(raw.get("app_program") or "").strip()[:48]
            non_app_price: float | None = None
            raw_non_app = raw.get("non_app_price")
            if raw_non_app not in (None, ""):
                try:
                    parsed_na = round(float(raw_non_app), 2)
                    if parsed_na > price:
                        non_app_price = parsed_na
                except (TypeError, ValueError):
                    non_app_price = None
            conn.execute(
                """
                INSERT INTO offers (
                    store, product, price, original_price, unit, base_price,
                    valid_from, valid_until, sale_label, note, tags_json,
                    offer_category, image_url, week_key,
                    requires_app, app_program, non_app_price, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))
                """,
                (
                    store,
                    product,
                    price,
                    orig_price,
                    str(raw.get("unit") or "").strip(),
                    str(raw.get("base_price") or "").strip(),
                    str(raw.get("valid_from") or "").strip()[:32],
                    str(raw.get("valid_until") or "").strip()[:32],
                    str(raw.get("sale_label") or "").strip()[:60],
                    str(raw.get("note") or "").strip()[:300],
                    tags_json,
                    str(raw.get("offer_category") or "Kochen").strip(),
                    str(raw.get("image_url") or "").strip(),
                    wk,
                    req_app,
                    app_prog,
                    non_app_price,
                ),
            )
            inserted += 1
    if replace_store and prune_weeks:
        prune_old_offer_weeks(keep_weeks=2, db_path=db_path)
    return inserted


def get_offer_by_id(offer_id: int, *, db_path: str | Path | None = None) -> dict[str, Any] | None:
    with get_connection(db_path) as conn:
        row = conn.execute("SELECT * FROM offers WHERE id = ?", (int(offer_id),)).fetchone()
    return dict(row) if row else None


def delete_offer(offer_id: int, *, db_path: str | Path | None = None) -> None:
    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM offers WHERE id = ?", (int(offer_id),))


def update_offer_image(offer_id: int, image_url: str, *, db_path: str | Path | None = None) -> None:
    with get_connection(db_path) as conn:
        conn.execute("UPDATE offers SET image_url = ? WHERE id = ?", ((image_url or "").strip(), int(offer_id)))


def clear_offers(*, store: str | None = None, db_path: str | Path | None = None) -> None:
    with get_connection(db_path) as conn:
        if store and store != "Alle":
            conn.execute("DELETE FROM offers WHERE store = ?", (store,))
        else:
            conn.execute("DELETE FROM offers")


def save_meal_plan(plan_text: str, structured: dict[str, Any], *, user_id: int = 1, db_path: str | Path | None = None) -> int:
    with get_connection(db_path) as conn:
        cur = conn.execute(
            "INSERT INTO meal_plans (user_id, plan_text, structured_json, created_at) VALUES (?, ?, ?, datetime('now', 'localtime'))",
            (int(user_id), plan_text, json.dumps(structured, ensure_ascii=False)),
        )
        return int(cur.lastrowid)


def get_latest_meal_plan(*, user_id: int = 1, db_path: str | Path | None = None) -> dict[str, Any] | None:
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT * FROM meal_plans WHERE user_id = ? ORDER BY id DESC LIMIT 1",
            (int(user_id),),
        ).fetchone()
    if not row:
        return None
    data = dict(row)
    try:
        data["structured"] = json.loads(data.get("structured_json") or "{}")
    except ValueError:
        data["structured"] = {}
    return data


def list_shopping_list(*, user_id: int = 1, db_path: str | Path | None = None) -> list[dict[str, Any]]:
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM shopping_list WHERE user_id = ? ORDER BY checked ASC, store ASC, item ASC",
            (int(user_id),),
        ).fetchall()
    return [dict(r) for r in rows]


def add_shopping_item(
    item: str,
    *,
    user_id: int = 1,
    store: str = "Beliebig",
    category: str = "Trocken & Konserven",
    offer_store: str = "",
    offer_product: str = "",
    offer_price: float = 0.0,
    image_url: str = "",
    priority: str = "",
    note: str = "",
    planned_buy_date: str = "",
    planned_buy_label: str = "",
    pantry_names: set[str] | None = None,
    db_path: str | Path | None = None,
) -> int | None:
    clean = re.sub(r"\s+", " ", (item or "").strip())
    base = normalize_base_item(clean)
    if not clean or not base or base in NON_BUYABLE_ITEMS:
        return None
    if pantry_names and any(base == p or base in p for p in pantry_names):
        return None
    clean_priority = priority if priority in ("hoch", "normal", "niedrig") else ""
    clean_note = (note or "").strip()[:240]
    raw_buy_date = (planned_buy_date or "").strip()[:10]
    clean_buy_date = raw_buy_date if re.fullmatch(r"\d{4}-\d{2}-\d{2}", raw_buy_date) else ""
    clean_buy_label = (planned_buy_label or "").strip()[:48]
    uid = int(user_id)
    with get_connection(db_path) as conn:
        existing = conn.execute(
            "SELECT id, planned_buy_date, planned_buy_label, offer_product FROM shopping_list WHERE user_id = ? AND lower(base_item) = ? AND checked = 0 LIMIT 1",
            (uid, base),
        ).fetchone()
        if existing:
            eid = int(existing["id"])
            updates: list[str] = []
            params: list[object] = []
            if clean_buy_date and clean_buy_date != str(existing["planned_buy_date"] or ""):
                updates.append("planned_buy_date = ?")
                params.append(clean_buy_date)
            if clean_buy_label and clean_buy_label != str(existing["planned_buy_label"] or ""):
                updates.append("planned_buy_label = ?")
                params.append(clean_buy_label)
            if offer_product and not str(existing["offer_product"] or "").strip():
                updates.append("offer_product = ?")
                params.append(offer_product.strip()[:120])
            if updates:
                params.extend([eid, uid])
                conn.execute(
                    f"UPDATE shopping_list SET {', '.join(updates)} WHERE id = ? AND user_id = ?",
                    params,
                )
            return eid
        cur = conn.execute(
            """
            INSERT INTO shopping_list (
                user_id, item, base_item, store, category, offer_store,
                offer_product, offer_price, image_url, priority, note,
                planned_buy_date, planned_buy_label, checked, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, datetime('now', 'localtime'))
            """,
            (
                uid,
                clean,
                base,
                store or "Beliebig",
                category,
                offer_store,
                offer_product,
                round(max(0.0, float(offer_price)), 2),
                image_url,
                clean_priority,
                clean_note,
                clean_buy_date,
                clean_buy_label,
            ),
        )
        return int(cur.lastrowid)


def set_shopping_item_checked(item_id: int, checked: bool, *, user_id: int = 1, db_path: str | Path | None = None) -> None:
    with get_connection(db_path) as conn:
        conn.execute(
            "UPDATE shopping_list SET checked = ? WHERE id = ? AND user_id = ?",
            (1 if checked else 0, int(item_id), int(user_id)),
        )


def update_shopping_item_offer(
    item_id: int,
    *,
    user_id: int = 1,
    store: str,
    offer_store: str,
    offer_product: str = "",
    offer_price: float = 0.0,
    image_url: str | None = None,
    db_path: str | Path | None = None,
) -> None:
    with get_connection(db_path) as conn:
        if image_url is not None:
            conn.execute(
                """
                UPDATE shopping_list
                SET store = ?, offer_store = ?, offer_product = ?, offer_price = ?, image_url = ?
                WHERE id = ? AND user_id = ?
                """,
                (
                    store.strip() or "Beliebig",
                    offer_store.strip(),
                    offer_product.strip(),
                    round(max(0.0, float(offer_price)), 2),
                    image_url.strip(),
                    int(item_id),
                    int(user_id),
                ),
            )
        else:
            conn.execute(
                """
                UPDATE shopping_list
                SET store = ?, offer_store = ?, offer_product = ?, offer_price = ?
                WHERE id = ? AND user_id = ?
                """,
                (
                    store.strip() or "Beliebig",
                    offer_store.strip(),
                    offer_product.strip(),
                    round(max(0.0, float(offer_price)), 2),
                    int(item_id),
                    int(user_id),
                ),
            )


def delete_shopping_item(item_id: int, *, user_id: int = 1, db_path: str | Path | None = None) -> None:
    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM shopping_list WHERE id = ? AND user_id = ?", (int(item_id), int(user_id)))


def clear_shopping_list(*, user_id: int = 1, checked_only: bool = False, db_path: str | Path | None = None) -> None:
    uid = int(user_id)
    with get_connection(db_path) as conn:
        if checked_only:
            conn.execute("DELETE FROM shopping_list WHERE user_id = ? AND checked = 1", (uid,))
        else:
            conn.execute("DELETE FROM shopping_list WHERE user_id = ?", (uid,))
