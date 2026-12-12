"""Scan-Staging-Inbox-Repository für Kassenbons, Produktfotos und Prospekte."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from db.connection import get_connection


def enqueue_scan(
    scan_type: str,
    source_label: str,
    payload: dict[str, Any],
    *,
    user_id: int = 1,
    cooking_total_eur: float = 0.0,
    snacks_total_eur: float = 0.0,
    other_food_total_eur: float = 0.0,
    excluded_note: str = "",
    db_path: str | Path | None = None,
) -> int:
    with get_connection(db_path) as conn:
        cur = conn.execute(
            """
            INSERT INTO scan_inbox (user_id, scan_type, source_label, payload_json, cooking_total_eur, snacks_total_eur, other_food_total_eur, excluded_note, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))
            """,
            (
                int(user_id),
                scan_type,
                source_label.strip(),
                json.dumps(payload, ensure_ascii=False),
                round(max(0.0, float(cooking_total_eur)), 2),
                round(max(0.0, float(snacks_total_eur)), 2),
                round(max(0.0, float(other_food_total_eur)), 2),
                excluded_note.strip(),
            ),
        )
        return int(cur.lastrowid)


def list_inbox(*, user_id: int = 1, db_path: str | Path | None = None) -> list[dict[str, Any]]:
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM scan_inbox WHERE user_id = ? ORDER BY created_at DESC, id DESC",
            (int(user_id),),
        ).fetchall()
    result: list[dict[str, Any]] = []
    for row in rows:
        entry = dict(row)
        try:
            entry["payload"] = json.loads(entry.get("payload_json") or "{}")
        except ValueError:
            entry["payload"] = {}
        result.append(entry)
    return result


def count_inbox(*, user_id: int = 1, db_path: str | Path | None = None) -> int:
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM scan_inbox WHERE user_id = ?",
            (int(user_id),),
        ).fetchone()
    return int(row["cnt"]) if row else 0


def delete_inbox_entry(entry_id: int, *, user_id: int = 1, db_path: str | Path | None = None) -> None:
    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM scan_inbox WHERE id = ? AND user_id = ?", (int(entry_id), int(user_id)))
