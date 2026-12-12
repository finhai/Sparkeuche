"""Einstellungen, UI-Präferenzen und Küchenausstattungs-Repository."""

from __future__ import annotations

import json
from pathlib import Path

from config import DEFAULT_EQUIPMENT, DEFAULT_LOCATION_HINT, DIET_OPTIONS
from db.connection import get_connection
from schemas import UserPreferences


def get_pref(key: str, default: str = "", *, user_id: int = 1, db_path: str | Path | None = None) -> str:
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT value FROM user_preferences WHERE user_id = ? AND key = ?",
            (int(user_id), key),
        ).fetchone()
    return str(row["value"]) if row else default


def set_pref(key: str, value: str, *, user_id: int = 1, db_path: str | Path | None = None) -> None:
    with get_connection(db_path) as conn:
        conn.execute(
            """
            INSERT INTO user_preferences (user_id, key, value)
            VALUES (?, ?, ?)
            ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value
            """,
            (int(user_id), key, str(value)),
        )


def get_equipment_map(*, user_id: int = 1, db_path: str | Path | None = None) -> dict[str, bool]:
    result = dict(DEFAULT_EQUIPMENT)
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT name, available FROM equipment WHERE user_id = ?",
            (int(user_id),),
        ).fetchall()
    for row in rows:
        result[row["name"]] = bool(row["available"])
    return result


def set_equipment_item(name: str, available: bool, *, user_id: int = 1, db_path: str | Path | None = None) -> None:
    with get_connection(db_path) as conn:
        conn.execute(
            """
            INSERT INTO equipment (user_id, name, available)
            VALUES (?, ?, ?)
            ON CONFLICT(user_id, name) DO UPDATE SET available = excluded.available
            """,
            (int(user_id), name, 1 if available else 0),
        )


def load_user_preferences(*, user_id: int = 1, db_path: str | Path | None = None) -> UserPreferences:
    raw_cuisines = get_pref("cuisines", "[]", user_id=user_id, db_path=db_path)
    try:
        parsed_cuisines = tuple(str(c) for c in json.loads(raw_cuisines) if c)
    except ValueError:
        parsed_cuisines = ()
    if not parsed_cuisines:
        parsed_cuisines = ("Schnelle Feierabendküche (< 25 Min)", "One-Pot / Pfannengerichte")
    return UserPreferences(
        diet=get_pref("diet", DIET_OPTIONS[0], user_id=user_id, db_path=db_path),
        cuisines=parsed_cuisines,
        dislikes=get_pref("dislikes", "", user_id=user_id, db_path=db_path),
        servings=max(1, int(get_pref("servings", "1", user_id=user_id, db_path=db_path) or "1")),
        location_hint=get_pref("location_hint", DEFAULT_LOCATION_HINT, user_id=user_id, db_path=db_path),
        include_snacks_in_offers=get_pref("include_snacks_in_offers", "0", user_id=user_id, db_path=db_path) == "1",
        max_prep_minutes=max(10, int(get_pref("max_prep_minutes", "35", user_id=user_id, db_path=db_path) or "35")),
        extra_notes=get_pref("extra_notes", "", user_id=user_id, db_path=db_path),
    )


def save_user_preferences(prefs: UserPreferences, *, user_id: int = 1, db_path: str | Path | None = None) -> None:
    set_pref("diet", prefs.diet, user_id=user_id, db_path=db_path)
    set_pref("cuisines", json.dumps(list(prefs.cuisines), ensure_ascii=False), user_id=user_id, db_path=db_path)
    set_pref("dislikes", prefs.dislikes, user_id=user_id, db_path=db_path)
    set_pref("servings", str(prefs.servings), user_id=user_id, db_path=db_path)
    set_pref("location_hint", prefs.location_hint, user_id=user_id, db_path=db_path)
    set_pref("include_snacks_in_offers", "1" if prefs.include_snacks_in_offers else "0", user_id=user_id, db_path=db_path)
    set_pref("max_prep_minutes", str(prefs.max_prep_minutes), user_id=user_id, db_path=db_path)
    set_pref("extra_notes", prefs.extra_notes, user_id=user_id, db_path=db_path)
