"""Strikt monatsisoliertes Budget-Repository, Bons, Rezepthistorie und Ausschlussregeln."""

from __future__ import annotations

import calendar
import json
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from config import DEFAULT_BUDGET_LIMITS
from db.connection import get_connection


def month_bounds(year_month: str) -> tuple[str, str, int]:
    year_s, month_s = year_month.split("-", 1)
    year, month = int(year_s), int(month_s)
    days_in_month = calendar.monthrange(year, month)[1]
    return f"{year:04d}-{month:02d}-01", f"{year:04d}-{month:02d}-{days_in_month:02d}", days_in_month


def get_budget_limits(*, user_id: int = 1, db_path: str | Path | None = None) -> dict[str, float]:
    limits = dict(DEFAULT_BUDGET_LIMITS)
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT category, monthly_limit FROM budget_limits WHERE user_id = ?",
            (int(user_id),),
        ).fetchall()
    for row in rows:
        limits[row["category"]] = round(float(row["monthly_limit"]), 2)
    return limits


def set_budget_limit(category: str, monthly_limit: float, *, user_id: int = 1, db_path: str | Path | None = None) -> None:
    with get_connection(db_path) as conn:
        conn.execute(
            """
            INSERT INTO budget_limits (user_id, category, monthly_limit)
            VALUES (?, ?, ?)
            ON CONFLICT(user_id, category) DO UPDATE SET monthly_limit = excluded.monthly_limit
            """,
            (int(user_id), category, round(max(0.0, float(monthly_limit)), 2)),
        )


def add_expense(
    amount_eur: float,
    budget_category: str,
    *,
    user_id: int = 1,
    source: str = "Manuell",
    note: str = "",
    spent_at: str | None = None,
    db_path: str | Path | None = None,
) -> int:
    day_str = (spent_at or date.today().isoformat())[:10]
    with get_connection(db_path) as conn:
        cur = conn.execute(
            "INSERT INTO expenses (user_id, source, amount_eur, budget_category, note, spent_at) VALUES (?, ?, ?, ?, ?, ?)",
            (int(user_id), source.strip(), round(max(0.0, float(amount_eur)), 2), budget_category, note.strip(), day_str),
        )
        return int(cur.lastrowid)


def delete_expense(expense_id: int, *, user_id: int = 1, db_path: str | Path | None = None) -> None:
    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM expenses WHERE id = ? AND user_id = ?", (int(expense_id), int(user_id)))


def list_expenses_for_month(year_month: str, *, user_id: int = 1, db_path: str | Path | None = None) -> list[dict[str, Any]]:
    start, end, _ = month_bounds(year_month)
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM expenses WHERE user_id = ? AND spent_at >= ? AND spent_at <= ? ORDER BY spent_at DESC, id DESC",
            (int(user_id), start, end),
        ).fetchall()
    return [dict(r) for r in rows]


def calculate_budget_pacing(
    month_limit: float,
    month_spent: float,
    *,
    today: date | None = None,
    year_month: str | None = None,
) -> dict[str, float | int]:
    """Berechnet strikt monatsisoliertes Budget-Pacing ohne stillen Übertrag."""
    ref = today or date.today()
    ym = year_month or f"{ref.year:04d}-{ref.month:02d}"
    year_s, month_s = ym.split("-", 1)
    year, month = int(year_s), int(month_s)
    days_in_month = calendar.monthrange(year, month)[1]

    if (year, month) < (ref.year, ref.month):
        days_remaining = 0
    elif (year, month) > (ref.year, ref.month):
        days_remaining = days_in_month
    else:
        days_remaining = max(1, days_in_month - ref.day + 1)

    limit_val = round(max(0.0, float(month_limit)), 2)
    spent_val = round(max(0.0, float(month_spent)), 2)
    remaining_val = round(limit_val - spent_val, 2)
    weeks_remaining = round(days_remaining / 7.0, 2) if days_remaining > 0 else 0.0
    weekly_target = round(max(0.0, remaining_val) / max(1.0, days_remaining / 7.0), 2) if days_remaining > 0 else 0.0

    return {
        "month_limit": limit_val,
        "monthly_limit": limit_val,
        "month_spent": spent_val,
        "month_remaining": remaining_val,
        "days_in_month": days_in_month,
        "days_remaining": days_remaining,
        "weeks_remaining": weeks_remaining,
        "weekly_target": weekly_target,
    }


def split_cross_month_week_budget(start_date: date, current_daily: float, next_daily: float) -> dict[str, Any]:
    """Teilt ein 7-Tage-Wochenbudget sauber auf, wenn die Woche über eine Monatsgrenze läuft."""
    counts: dict[str, int] = {}
    for offset in range(7):
        day = start_date + timedelta(days=offset)
        ym = f"{day.year:04d}-{day.month:02d}"
        counts[ym] = counts.get(ym, 0) + 1
    first_ym = f"{start_date.year:04d}-{start_date.month:02d}"
    first_days = counts.get(first_ym, 7)
    next_days = 7 - first_days
    return {
        "crosses_month": next_days > 0,
        "days_by_month": counts,
        "estimated_week_budget": round(first_days * current_daily + next_days * next_daily, 2),
    }


def archive_receipt(
    source_label: str,
    items: list[dict[str, Any]],
    *,
    user_id: int = 1,
    cooking_total_eur: float = 0.0,
    snacks_total_eur: float = 0.0,
    other_food_total_eur: float = 0.0,
    excluded_note: str = "",
    scanned_at: str | None = None,
    db_path: str | Path | None = None,
) -> int:
    day_str = (scanned_at or date.today().isoformat())[:10]
    with get_connection(db_path) as conn:
        cur = conn.execute(
            """
            INSERT INTO receipts (user_id, source_label, items_json, cooking_total_eur, snacks_total_eur, other_food_total_eur, excluded_note, scanned_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                int(user_id),
                source_label.strip(),
                json.dumps(items, ensure_ascii=False),
                round(max(0.0, float(cooking_total_eur)), 2),
                round(max(0.0, float(snacks_total_eur)), 2),
                round(max(0.0, float(other_food_total_eur)), 2),
                excluded_note.strip(),
                day_str,
            ),
        )
        return int(cur.lastrowid)


def list_receipts_for_month(
    year_month: str | None = None,
    *,
    user_id: int = 1,
    limit: int = 40,
    db_path: str | Path | None = None,
) -> list[dict[str, Any]]:
    uid = int(user_id)
    with get_connection(db_path) as conn:
        if year_month:
            start, end, _ = month_bounds(year_month)
            rows = conn.execute(
                "SELECT * FROM receipts WHERE user_id = ? AND scanned_at >= ? AND scanned_at <= ? ORDER BY scanned_at DESC, id DESC LIMIT ?",
                (uid, start, end, int(limit)),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM receipts WHERE user_id = ? ORDER BY scanned_at DESC, id DESC LIMIT ?",
                (uid, int(limit)),
            ).fetchall()
    result: list[dict[str, Any]] = []
    for row in rows:
        item = dict(row)
        try:
            item["items"] = json.loads(item.get("items_json") or "[]")
        except ValueError:
            item["items"] = []
        result.append(item)
    return result


def delete_receipt(receipt_id: int, *, user_id: int = 1, db_path: str | Path | None = None) -> None:
    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM receipts WHERE id = ? AND user_id = ?", (int(receipt_id), int(user_id)))


def purge_old_receipts(cutoff_iso: str, *, user_id: int = 1, db_path: str | Path | None = None) -> int:
    cutoff = (cutoff_iso or "").strip()[:10]
    if not cutoff:
        return 0
    with get_connection(db_path) as conn:
        cur = conn.execute(
            "DELETE FROM receipts WHERE user_id = ? AND scanned_at < ?",
            (int(user_id), cutoff),
        )
        return max(0, int(cur.rowcount or 0))


def save_planned_recipe(
    recipe: dict[str, Any],
    *,
    user_id: int = 1,
    cook_date: str = "",
    priority: str = "normal",
    db_path: str | Path | None = None,
) -> int:
    with get_connection(db_path) as conn:
        cur = conn.execute(
            """
            INSERT INTO planned_recipes
            (user_id, title, source_url, cook_date, priority, prep_time, servings, used_ingredients, missing_ingredients, notes, ingredients_json, steps_json, equipment_notes, original_recipe_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))
            """,
            (
                int(user_id),
                str(recipe.get("title") or "").strip(),
                str(recipe.get("source_url") or "").strip(),
                cook_date or date.today().isoformat(),
                priority,
                str(recipe.get("prep_time") or ""),
                int(recipe.get("servings") or 2),
                ", ".join(recipe.get("used_ingredients") or []),
                ", ".join(recipe.get("missing_ingredients") or []),
                str(recipe.get("notes") or recipe.get("summary") or ""),
                json.dumps(recipe.get("ingredients") or [], ensure_ascii=False),
                json.dumps(recipe.get("steps") or [], ensure_ascii=False),
                str(recipe.get("equipment_notes") or ""),
                json.dumps(recipe, ensure_ascii=False),
            ),
        )
        return int(cur.lastrowid)


def list_planned_recipes(*, user_id: int = 1, db_path: str | Path | None = None) -> list[dict[str, Any]]:
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM planned_recipes WHERE user_id = ? ORDER BY cook_date ASC, id DESC",
            (int(user_id),),
        ).fetchall()
    return [dict(r) for r in rows]


def delete_planned_recipe(recipe_id: int, *, user_id: int = 1, db_path: str | Path | None = None) -> None:
    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM planned_recipes WHERE id = ? AND user_id = ?", (int(recipe_id), int(user_id)))


def log_cooked_recipe(
    recipe: dict[str, Any],
    *,
    user_id: int = 1,
    notes: str = "",
    db_path: str | Path | None = None,
) -> int:
    with get_connection(db_path) as conn:
        cur = conn.execute(
            """
            INSERT INTO cooked_recipes
            (user_id, title, source_url, used_ingredients_json, notes, prep_time, servings, ingredients_json, steps_json, equipment_notes, original_recipe_json, cooked_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))
            """,
            (
                int(user_id),
                str(recipe.get("title") or "").strip(),
                str(recipe.get("source_url") or "").strip(),
                json.dumps(recipe.get("used_ingredients") or [], ensure_ascii=False),
                notes.strip() or str(recipe.get("notes") or ""),
                str(recipe.get("prep_time") or ""),
                int(recipe.get("servings") or 2),
                json.dumps(recipe.get("ingredients") or [], ensure_ascii=False),
                json.dumps(recipe.get("steps") or [], ensure_ascii=False),
                str(recipe.get("equipment_notes") or ""),
                json.dumps(recipe, ensure_ascii=False),
            ),
        )
        return int(cur.lastrowid)


def list_cooked_recipes(*, user_id: int = 1, limit: int = 50, db_path: str | Path | None = None) -> list[dict[str, Any]]:
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM cooked_recipes WHERE user_id = ? ORDER BY cooked_at DESC, id DESC LIMIT ?",
            (int(user_id), int(limit)),
        ).fetchall()
    return [dict(r) for r in rows]


def clear_cooked_recipes(*, user_id: int = 1, db_path: str | Path | None = None) -> int:
    with get_connection(db_path) as conn:
        cur = conn.execute("DELETE FROM cooked_recipes WHERE user_id = ?", (int(user_id),))
        return max(0, int(cur.rowcount or 0))


def list_excluded_items(*, user_id: int = 1, db_path: str | Path | None = None) -> list[dict[str, Any]]:
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM excluded_items WHERE user_id = ? ORDER BY item_name ASC",
            (int(user_id),),
        ).fetchall()
    return [dict(r) for r in rows]


def add_excluded_item(
    item_name: str,
    *,
    user_id: int = 1,
    mode: str = "never",
    snooze_until: str = "",
    max_per_week: int = 0,
    db_path: str | Path | None = None,
) -> int:
    clean = item_name.strip()
    if not clean:
        raise ValueError("Begriff darf nicht leer sein.")
    with get_connection(db_path) as conn:
        cur = conn.execute(
            "INSERT INTO excluded_items (user_id, item_name, mode, snooze_until, max_per_week, created_at) VALUES (?, ?, ?, ?, ?, datetime('now', 'localtime'))",
            (int(user_id), clean, mode, snooze_until.strip(), max(0, int(max_per_week))),
        )
        return int(cur.lastrowid)


def delete_excluded_item(rule_id: int, *, user_id: int = 1, db_path: str | Path | None = None) -> None:
    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM excluded_items WHERE id = ? AND user_id = ?", (int(rule_id), int(user_id)))


def reset_user_history_keep_inventory(
    user_id: int,
    *,
    clear_offers: bool = False,
    clear_taste: bool = True,
    db_path: str | Path | None = None,
) -> dict[str, int]:
    """Setzt Kochhistorie, Pläne, Kalender, Einkaufsliste, Inbox, Bons & Ausgaben zurück, behält aber Vorrat, Katalog & Profil."""
    uid = int(user_id)
    user_tables = [
        "cooked_recipes",
        "planned_recipes",
        "meal_plans",
        "calendar_days",
        "cooked_components",
        "shopping_list",
        "scan_inbox",
        "receipts",
        "expenses",
    ]
    if clear_taste:
        user_tables.extend(["preference_signals", "preference_suggestions"])

    pref_keys = ["savings_log_json", "checked_cook_steps", "meal_plan_chat_json"]
    if clear_taste:
        pref_keys.append("taste_dismissed_keys")
    if clear_offers:
        pref_keys.append("last_offer_fetch_report")

    deleted_counts: dict[str, int] = {}
    with get_connection(db_path) as conn:
        for table in user_tables:
            cur = conn.execute(f"DELETE FROM {table} WHERE user_id = ?", (uid,))
            deleted_counts[table] = max(0, int(cur.rowcount or 0))
        placeholders = ", ".join("?" for _ in pref_keys)
        cur_pref = conn.execute(
            f"DELETE FROM user_preferences WHERE user_id = ? AND key IN ({placeholders})",
            (uid, *pref_keys),
        )
        deleted_counts["user_preferences_history"] = max(0, int(cur_pref.rowcount or 0))
        if clear_offers:
            cur_off = conn.execute("DELETE FROM offers")
            deleted_counts["offers"] = max(0, int(cur_off.rowcount or 0))
        inv_row = conn.execute("SELECT COUNT(*) AS cnt FROM inventory WHERE user_id = ?", (uid,)).fetchone()
        deleted_counts["inventory_preserved"] = int(inv_row["cnt"]) if inv_row else 0
    return deleted_counts


def reset_all_users_history_keep_inventory(
    *,
    clear_offers: bool = False,
    clear_taste: bool = True,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    """Setzt Verläufe, Pläne, Listen, Inbox, Bons & Ausgaben für alle Konten zurück, behält aber alle Vorräte & Kataloge."""
    with get_connection(db_path) as conn:
        user_rows = conn.execute("SELECT id FROM users ORDER BY id ASC").fetchall()
    user_ids = [int(r["id"]) for r in user_rows] or [1]
    totals: dict[str, int] = {}
    for index, uid in enumerate(user_ids):
        counts = reset_user_history_keep_inventory(
            uid,
            clear_offers=clear_offers and index == 0,
            clear_taste=clear_taste,
            db_path=db_path,
        )
        for key, val in counts.items():
            totals[key] = totals.get(key, 0) + int(val)
    return {
        "userIds": user_ids,
        "usersReset": len(user_ids),
        "counts": totals,
    }


def _normalize_custom_recipe_fields(recipe: dict[str, Any]) -> dict[str, Any]:
    title = str(recipe.get("title") or "").strip()[:120]
    if not title:
        raise ValueError("Bitte einen Rezepttitel eingeben.")
    prep_minutes = max(1, min(1440, int(recipe.get("prepMinutes") or recipe.get("prep_minutes") or 25)))
    prep_time = str(recipe.get("prepTime") or recipe.get("prep_time") or f"{prep_minutes} Min.").strip()[:40]
    servings = max(1, min(32, int(recipe.get("servings") or 2)))
    cuisine = str(recipe.get("cuisine") or "Eigene Küche").strip()[:48] or "Eigene Küche"
    difficulty = str(recipe.get("difficulty") or "einfach").strip().lower()
    if difficulty not in ("einfach", "mittel", "anspruchsvoll"):
        difficulty = "einfach"
    spice_level = str(recipe.get("spiceLevel") or recipe.get("spice_level") or "mild").strip().lower()
    if spice_level not in ("mild", "mittel", "scharf", "sehr scharf"):
        spice_level = "mild"
    ingredients_raw = recipe.get("ingredients") if isinstance(recipe.get("ingredients"), list) else []
    ingredients = []
    for ing in ingredients_raw[:80]:
        if isinstance(ing, dict):
            name = str(ing.get("name") or "").strip()[:120]
            if not name:
                continue
            amount = str(ing.get("amount") or "").strip()[:48]
            ingredients.append(
                {
                    "name": name,
                    "amount": amount,
                    "amountNoScale": str(ing.get("amountNoScale") or amount).strip()[:48],
                    "status": "vorrat",
                }
            )
        elif isinstance(ing, str) and ing.strip():
            ingredients.append({"name": ing.strip()[:120], "amount": "", "amountNoScale": "", "status": "vorrat"})
    steps_raw = recipe.get("steps") if isinstance(recipe.get("steps"), list) else []
    steps = [str(s).strip()[:800] for s in steps_raw[:50] if str(s).strip()]
    diet_tags = [str(t).strip()[:36] for t in (recipe.get("dietTags") or recipe.get("diet_tags") or [])[:20] if str(t).strip()]
    tags = [str(t).strip()[:36] for t in (recipe.get("tags") or [])[:20] if str(t).strip()]
    meal_types = [str(t).strip()[:32] for t in (recipe.get("mealTypes") or recipe.get("meal_types") or [])[:12] if str(t).strip()]
    req_eq = [str(e).strip()[:48] for e in (recipe.get("requiredEquipment") or recipe.get("required_equipment") or [])[:20] if str(e).strip()]
    summary = str(recipe.get("summary") or "").strip()[:500]
    equipment_notes = str(recipe.get("equipmentNotes") or recipe.get("equipment_notes") or "").strip()[:300]
    source_title = str(recipe.get("sourceTitle") or recipe.get("source_title") or "").strip()[:100]
    source_url = str(recipe.get("sourceUrl") or recipe.get("source_url") or "").strip()[:500]
    image_url = str(recipe.get("imageUrl") or recipe.get("image_url") or "").strip()[:500]
    notes = str(recipe.get("notes") or "").strip()[:1000]
    is_direct = 1 if (recipe.get("isDirectSource") or recipe.get("is_direct_source")) and source_url else 0
    return {
        "title": title,
        "prep_time": prep_time,
        "prep_minutes": prep_minutes,
        "servings": servings,
        "cuisine": cuisine,
        "difficulty": difficulty,
        "spice_level": spice_level,
        "diet_tags_json": json.dumps(diet_tags, ensure_ascii=False),
        "tags_json": json.dumps(tags, ensure_ascii=False),
        "meal_types_json": json.dumps(meal_types, ensure_ascii=False),
        "required_equipment_json": json.dumps(req_eq, ensure_ascii=False),
        "summary": summary,
        "ingredients_json": json.dumps(ingredients, ensure_ascii=False),
        "steps_json": json.dumps(steps, ensure_ascii=False),
        "equipment_notes": equipment_notes,
        "source_title": source_title,
        "source_url": source_url,
        "is_direct_source": is_direct,
        "image_url": image_url,
        "notes": notes,
    }


def list_custom_recipes(*, user_id: int = 1, db_path: str | Path | None = None) -> list[dict[str, Any]]:
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM custom_recipes WHERE user_id = ? ORDER BY updated_at DESC, id DESC",
            (int(user_id),),
        ).fetchall()
    return [dict(r) for r in rows]


def get_custom_recipe(recipe_id: int, *, user_id: int = 1, db_path: str | Path | None = None) -> dict[str, Any] | None:
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT * FROM custom_recipes WHERE id = ? AND user_id = ?",
            (int(recipe_id), int(user_id)),
        ).fetchone()
    return dict(row) if row else None


def create_custom_recipe(
    recipe: dict[str, Any],
    *,
    user_id: int = 1,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    fields = _normalize_custom_recipe_fields(recipe)
    with get_connection(db_path) as conn:
        cur = conn.execute(
            """
            INSERT INTO custom_recipes (
                user_id, title, prep_time, prep_minutes, servings, cuisine, difficulty, spice_level,
                diet_tags_json, tags_json, meal_types_json, required_equipment_json,
                summary, ingredients_json, steps_json, equipment_notes,
                source_title, source_url, is_direct_source, image_url, notes,
                created_at, updated_at
            ) VALUES (
                ?, ?, ?, ?, ?, ?, ?, ?,
                ?, ?, ?, ?,
                ?, ?, ?, ?,
                ?, ?, ?, ?, ?,
                datetime('now', 'localtime'), datetime('now', 'localtime')
            )
            """,
            (
                int(user_id),
                fields["title"],
                fields["prep_time"],
                fields["prep_minutes"],
                fields["servings"],
                fields["cuisine"],
                fields["difficulty"],
                fields["spice_level"],
                fields["diet_tags_json"],
                fields["tags_json"],
                fields["meal_types_json"],
                fields["required_equipment_json"],
                fields["summary"],
                fields["ingredients_json"],
                fields["steps_json"],
                fields["equipment_notes"],
                fields["source_title"],
                fields["source_url"],
                fields["is_direct_source"],
                fields["image_url"],
                fields["notes"],
            ),
        )
        new_id = int(cur.lastrowid)
        row = conn.execute(
            "SELECT * FROM custom_recipes WHERE id = ? AND user_id = ?",
            (new_id, int(user_id)),
        ).fetchone()
    return dict(row) if row else {"id": new_id, **fields}


def update_custom_recipe(
    recipe_id: int,
    recipe: dict[str, Any],
    *,
    user_id: int = 1,
    db_path: str | Path | None = None,
) -> dict[str, Any] | None:
    fields = _normalize_custom_recipe_fields(recipe)
    with get_connection(db_path) as conn:
        cur = conn.execute(
            """
            UPDATE custom_recipes SET
                title = ?, prep_time = ?, prep_minutes = ?, servings = ?, cuisine = ?,
                difficulty = ?, spice_level = ?, diet_tags_json = ?, tags_json = ?,
                meal_types_json = ?, required_equipment_json = ?, summary = ?,
                ingredients_json = ?, steps_json = ?, equipment_notes = ?,
                source_title = ?, source_url = ?, is_direct_source = ?, image_url = ?, notes = ?,
                updated_at = datetime('now', 'localtime')
            WHERE id = ? AND user_id = ?
            """,
            (
                fields["title"],
                fields["prep_time"],
                fields["prep_minutes"],
                fields["servings"],
                fields["cuisine"],
                fields["difficulty"],
                fields["spice_level"],
                fields["diet_tags_json"],
                fields["tags_json"],
                fields["meal_types_json"],
                fields["required_equipment_json"],
                fields["summary"],
                fields["ingredients_json"],
                fields["steps_json"],
                fields["equipment_notes"],
                fields["source_title"],
                fields["source_url"],
                fields["is_direct_source"],
                fields["image_url"],
                fields["notes"],
                int(recipe_id),
                int(user_id),
            ),
        )
        if not cur.rowcount:
            return None
        row = conn.execute(
            "SELECT * FROM custom_recipes WHERE id = ? AND user_id = ?",
            (int(recipe_id), int(user_id)),
        ).fetchone()
    return dict(row) if row else None


def delete_custom_recipe(
    recipe_id: int,
    *,
    user_id: int = 1,
    db_path: str | Path | None = None,
) -> bool:
    with get_connection(db_path) as conn:
        cur = conn.execute(
            "DELETE FROM custom_recipes WHERE id = ? AND user_id = ?",
            (int(recipe_id), int(user_id)),
        )
        return bool(cur.rowcount)

