"""Deterministisches, lokales Vorlieben-Lernmodul pro Benutzerkonto (0 LLM-Tokens)."""

from __future__ import annotations

import json
import re
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

from db import budget_repo, preferences_repo
from db.connection import get_connection

VALID_SIGNAL_TYPES: frozenset[str] = frozenset(
    {
        "dish_cooked",
        "dish_planned",
        "dish_liked",
        "dish_swapped",
        "cuisine_used",
        "ingredient_snoozed",
        "store_shopped",
    }
)

VALID_RESPONSE_ACTIONS: frozenset[str] = frozenset({"accept", "snooze", "dismiss"})
_MAX_PENDING_VISIBLE = 2
_SNOOZE_DAYS = 14
_CONTROL_RE = re.compile(r"[\x00-\x1f\x7f]")
_SPACE_RE = re.compile(r"\s+")
_MINUTES_RE = re.compile(r"(\d{1,3})")


def _clean_label(value: str, max_len: int = 80) -> str:
    cleaned = _CONTROL_RE.sub("", str(value or "")).strip()
    return _SPACE_RE.sub(" ", cleaned)[:max_len]


def _norm_key(value: str) -> str:
    return _clean_label(value, 80).casefold()


def parse_prep_minutes(raw: str | int | float | None) -> int | None:
    if isinstance(raw, (int, float)) and not isinstance(raw, bool):
        val = int(round(raw))
        return val if 5 <= val <= 300 else None
    match = _MINUTES_RE.search(str(raw or ""))
    if not match:
        return None
    val = int(match.group(1))
    return val if 5 <= val <= 300 else None


def _load_json_list(key: str, *, user_id: int, db_path: str | Path | None = None) -> list[str]:
    raw = preferences_repo.get_pref(key, "[]", user_id=user_id, db_path=db_path)
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            return [str(v).strip() for v in parsed if str(v).strip()]
    except ValueError:
        pass
    return []


def _upsert_suggestion(
    conn: Any,
    *,
    user_id: int,
    suggestion_key: str,
    kind: str,
    target_value: str,
    title: str,
    reason: str,
    today_iso: str,
) -> None:
    existing = conn.execute(
        "SELECT id, status, snooze_until FROM preference_suggestions "
        "WHERE user_id = ? AND suggestion_key = ? LIMIT 1",
        (user_id, suggestion_key),
    ).fetchone()
    now_iso = datetime.now(UTC).isoformat(timespec="seconds")
    if existing:
        st = str(existing["status"] or "")
        if st in ("accepted", "dismissed"):
            return
        if st == "snoozed" and str(existing["snooze_until"] or "") >= today_iso:
            return
        conn.execute(
            "UPDATE preference_suggestions "
            "SET status = 'pending', snooze_until = '', title = ?, reason = ?, "
            "target_value = ?, updated_at = ? "
            "WHERE id = ? AND user_id = ?",
            (title[:160], reason[:200], target_value[:80], now_iso, int(existing["id"]), user_id),
        )
        return
    conn.execute(
        """
        INSERT INTO preference_suggestions (
            user_id, suggestion_key, kind, target_value, title, reason,
            status, snooze_until, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, 'pending', '', ?, ?)
        """,
        (user_id, suggestion_key[:120], kind, target_value[:80], title[:160], reason[:200], now_iso, now_iso),
    )


def _count_signals(conn: Any, user_id: int, signal_types: tuple[str, ...], target_key: str) -> int:
    placeholders = ", ".join("?" for _ in signal_types)
    row = conn.execute(
        f"SELECT COUNT(*) AS cnt FROM preference_signals "
        f"WHERE user_id = ? AND signal_type IN ({placeholders}) AND target_key = ?",
        (user_id, *signal_types, target_key),
    ).fetchone()
    return int(row["cnt"]) if row else 0


def list_pending_suggestions(
    *,
    user_id: int = 1,
    limit: int = _MAX_PENDING_VISIBLE,
    today: date | None = None,
    db_path: str | Path | None = None,
) -> list[dict[str, Any]]:
    uid = int(user_id)
    if preferences_repo.get_pref("adaptive_prompts_enabled", "1", user_id=uid, db_path=db_path) == "0":
        return []
    today_iso = (today or date.today()).isoformat()
    cap = max(1, min(10, int(limit)))
    with get_connection(db_path) as conn:
        rows = conn.execute(
            """
            SELECT id, suggestion_key, kind, target_value, title, reason, created_at
            FROM preference_suggestions
            WHERE user_id = ?
              AND (status = 'pending' OR (status = 'snoozed' AND snooze_until != '' AND snooze_until < ?))
            ORDER BY updated_at DESC, id DESC
            LIMIT ?
            """,
            (uid, today_iso, cap),
        ).fetchall()
    return [
        {
            "id": str(r["id"]),
            "key": str(r["suggestion_key"]),
            "kind": str(r["kind"]),
            "targetValue": str(r["target_value"]),
            "title": str(r["title"]),
            "reason": str(r["reason"]),
            "createdAt": str(r["created_at"]),
        }
        for r in rows
    ]


def record_signal(
    signal_type: str,
    target_label: str,
    *,
    user_id: int = 1,
    numeric_value: float | None = None,
    cuisine: str = "",
    prep_minutes: int | None = None,
    today: date | None = None,
    db_path: str | Path | None = None,
) -> list[dict[str, Any]]:
    stype = (signal_type or "").strip()
    if stype not in VALID_SIGNAL_TYPES:
        raise ValueError("Unbekannter Signaltyp.")
    label = _clean_label(target_label, 80)
    tkey = _norm_key(label)
    if len(tkey) < 2:
        return list_pending_suggestions(user_id=user_id, today=today, db_path=db_path)

    uid = int(user_id)
    today_ref = today or date.today()
    today_iso = today_ref.isoformat()
    num = float(numeric_value) if numeric_value is not None else None
    if prep_minutes is not None and num is None and stype in ("dish_cooked", "dish_planned"):
        num = float(prep_minutes)

    clean_cuisine = _clean_label(cuisine, 60)
    with get_connection(db_path) as conn:
        conn.execute(
            """
            INSERT INTO preference_signals (user_id, signal_type, target_key, target_label, numeric_value, created_at)
            VALUES (?, ?, ?, ?, ?, datetime('now', 'utc'))
            """,
            (uid, stype, tkey, label, num),
        )
        if clean_cuisine and len(clean_cuisine) >= 2 and stype in ("dish_cooked", "dish_planned"):
            conn.execute(
                """
                INSERT INTO preference_signals (user_id, signal_type, target_key, target_label, numeric_value, created_at)
                VALUES (?, 'cuisine_used', ?, ?, NULL, datetime('now', 'utc'))
                """,
                (uid, _norm_key(clean_cuisine), clean_cuisine),
            )

        # Keep table compact per user (latest 400 signals)
        conn.execute(
            """
            DELETE FROM preference_signals
            WHERE user_id = ?
              AND id NOT IN (
                  SELECT id FROM preference_signals WHERE user_id = ? ORDER BY id DESC LIMIT 400
              )
            """,
            (uid, uid),
        )

        # Deterministic suggestion evaluation
        preferred_low = {p.casefold() for p in _load_json_list("preferred_foods", user_id=uid, db_path=db_path)}
        cuisines_low = {c.casefold() for c in _load_json_list("cuisines", user_id=uid, db_path=db_path)}
        stores_low = {s.casefold() for s in _load_json_list("selected_stores", user_id=uid, db_path=db_path)}
        dislikes_text = preferences_repo.get_pref("dislikes", "", user_id=uid, db_path=db_path).casefold()
        never_exclusions = {
            str(r.get("item_name") or "").strip().casefold()
            for r in budget_repo.list_excluded_items(user_id=uid, db_path=db_path)
            if str(r.get("mode") or "never") == "never"
        }

        if stype in ("dish_cooked", "dish_liked") and tkey not in preferred_low:
            cooked_n = _count_signals(conn, uid, ("dish_cooked",), tkey)
            if stype == "dish_liked" or cooked_n >= 2:
                reason = (
                    "Du hast dieses Gericht als Favorit markiert."
                    if stype == "dish_liked"
                    else f"Bereits {cooked_n}× gekocht."
                )
                _upsert_suggestion(
                    conn,
                    user_id=uid,
                    suggestion_key=f"add_preferred_food:{tkey}",
                    kind="add_preferred_food",
                    target_value=label,
                    title=f"Soll ich „{label}“ als bevorzugtes Gericht merken?",
                    reason=reason,
                    today_iso=today_iso,
                )

        if stype == "cuisine_used" or (clean_cuisine and stype in ("dish_cooked", "dish_planned")):
            c_label = label if stype == "cuisine_used" else clean_cuisine
            c_key = _norm_key(c_label)
            if c_key and c_key not in cuisines_low:
                cnt = _count_signals(conn, uid, ("cuisine_used",), c_key)
                if cnt >= 3:
                    _upsert_suggestion(
                        conn,
                        user_id=uid,
                        suggestion_key=f"add_cuisine:{c_key}",
                        kind="add_cuisine",
                        target_value=c_label,
                        title=f"Du kochst oft {c_label} — als bevorzugte Küche speichern?",
                        reason=f"{cnt}× geplant oder gekocht.",
                        today_iso=today_iso,
                    )

        if stype == "ingredient_snoozed" and tkey not in never_exclusions:
            cnt = _count_signals(conn, uid, ("ingredient_snoozed",), tkey)
            if cnt >= 2:
                _upsert_suggestion(
                    conn,
                    user_id=uid,
                    suggestion_key=f"promote_exclusion:{tkey}",
                    kind="promote_exclusion",
                    target_value=label,
                    title=f"Du hast „{label}“ mehrfach pausiert — dauerhaft ausschließen?",
                    reason=f"{cnt}× vorübergehend aus dem Plan genommen.",
                    today_iso=today_iso,
                )

        if stype == "dish_swapped" and tkey not in dislikes_text:
            cnt = _count_signals(conn, uid, ("dish_swapped",), tkey)
            if cnt >= 2:
                _upsert_suggestion(
                    conn,
                    user_id=uid,
                    suggestion_key=f"add_dislike:{tkey}",
                    kind="add_dislike",
                    target_value=label,
                    title=f"„{label}“ wurde mehrfach getauscht — bei ‚Mag ich nicht‘ vormerken?",
                    reason=f"{cnt}× im Wochenplan übersprungen.",
                    today_iso=today_iso,
                )

        if stype == "store_shopped" and stores_low and tkey not in stores_low and tkey not in ("beliebig", "alle"):
            cnt = _count_signals(conn, uid, ("store_shopped",), tkey)
            if cnt >= 2:
                _upsert_suggestion(
                    conn,
                    user_id=uid,
                    suggestion_key=f"add_store:{tkey}",
                    kind="add_store",
                    target_value=label,
                    title=f"Du nutzt oft {label} — als festen Markt aktivieren?",
                    reason=f"{cnt}× beim Einkaufen oder bei Angeboten gewählt.",
                    today_iso=today_iso,
                )

        if stype == "dish_cooked" and num is not None and 5 <= num <= 240:
            rows = conn.execute(
                """
                SELECT numeric_value FROM preference_signals
                WHERE user_id = ? AND signal_type = 'dish_cooked' AND numeric_value IS NOT NULL
                ORDER BY id DESC LIMIT 4
                """,
                (uid,),
            ).fetchall()
            vals = [float(r["numeric_value"]) for r in rows]
            if len(vals) >= 3:
                avg_min = int(round(sum(vals) / len(vals)))
                suggested_limit = max(15, min(60, ((avg_min + 4) // 5) * 5))
                current_limit = preferences_repo.load_user_preferences(
                    user_id=uid, db_path=db_path
                ).max_prep_minutes
                if current_limit - suggested_limit >= 10:
                    _upsert_suggestion(
                        conn,
                        user_id=uid,
                        suggestion_key=f"adjust_prep_time:{suggested_limit}",
                        kind="adjust_prep_time",
                        target_value=str(suggested_limit),
                        title=f"Alltags-Zeitlimit auf {suggested_limit} Min. anpassen?",
                        reason=f"Deine letzten {len(vals)} Gerichte lagen im Schnitt bei ca. {avg_min} Min.",
                        today_iso=today_iso,
                    )

    return list_pending_suggestions(user_id=uid, today=today_ref, db_path=db_path)


def _apply_accepted_suggestion(
    kind: str,
    target_value: str,
    *,
    user_id: int,
    db_path: str | Path | None = None,
) -> str:
    clean = _clean_label(target_value, 80)
    if not clean:
        return ""
    if kind == "add_preferred_food":
        items = _load_json_list("preferred_foods", user_id=user_id, db_path=db_path)
        if clean.casefold() not in {x.casefold() for x in items}:
            items.append(clean[:48])
            preferences_repo.set_pref(
                "preferred_foods",
                json.dumps(items[:60], ensure_ascii=False),
                user_id=user_id,
                db_path=db_path,
            )
        return f"„{clean}“ als bevorzugtes Gericht gespeichert."
    if kind == "add_cuisine":
        prefs = preferences_repo.load_user_preferences(user_id=user_id, db_path=db_path)
        items = list(prefs.cuisines)
        if clean.casefold() not in {x.casefold() for x in items}:
            items.append(clean[:48])
            preferences_repo.set_pref(
                "cuisines",
                json.dumps(items[:40], ensure_ascii=False),
                user_id=user_id,
                db_path=db_path,
            )
        return f"„{clean}“ zu deinen Küchen ergänzt."
    if kind == "promote_exclusion":
        existing = budget_repo.list_excluded_items(user_id=user_id, db_path=db_path)
        for row in existing:
            if str(row.get("item_name") or "").strip().casefold() == clean.casefold():
                budget_repo.delete_excluded_item(int(row["id"]), user_id=user_id, db_path=db_path)
        budget_repo.add_excluded_item(clean, user_id=user_id, mode="never", db_path=db_path)
        return f"„{clean}“ dauerhaft ausgeschlossen."
    if kind == "add_dislike":
        cur = preferences_repo.get_pref("dislikes", "", user_id=user_id, db_path=db_path).strip()
        parts = [p.strip() for p in cur.split(",") if p.strip()]
        if clean.casefold() not in {p.casefold() for p in parts}:
            parts.append(clean[:48])
            preferences_repo.set_pref("dislikes", ", ".join(parts)[:300], user_id=user_id, db_path=db_path)
        return f"„{clean}“ bei ‚Mag ich nicht‘ ergänzt."
    if kind == "add_store":
        stores = _load_json_list("selected_stores", user_id=user_id, db_path=db_path)
        if clean.casefold() not in {s.casefold() for s in stores}:
            stores.append(clean[:48])
            preferences_repo.set_pref(
                "selected_stores",
                json.dumps(stores[:60], ensure_ascii=False),
                user_id=user_id,
                db_path=db_path,
            )
        return f"{clean} als festen Markt aktiviert."
    if kind == "adjust_prep_time":
        minutes = parse_prep_minutes(clean)
        if minutes is not None:
            clamped = max(10, min(240, minutes))
            preferences_repo.set_pref("max_prep_minutes", str(clamped), user_id=user_id, db_path=db_path)
            return f"Alltags-Zeitlimit auf {clamped} Min. aktualisiert."
    return ""


def respond_to_suggestion(
    suggestion_id: int,
    action: str,
    *,
    user_id: int = 1,
    today: date | None = None,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    clean_action = (action or "").strip()
    if clean_action not in VALID_RESPONSE_ACTIONS:
        raise ValueError("Ungültige Aktion.")
    uid = int(user_id)
    sid = int(suggestion_id)
    today_ref = today or date.today()
    now_iso = datetime.now(UTC).isoformat(timespec="seconds")

    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT id, kind, target_value FROM preference_suggestions WHERE id = ? AND user_id = ? LIMIT 1",
            (sid, uid),
        ).fetchone()
        if not row:
            raise KeyError("Vorschlag nicht gefunden.")
        kind = str(row["kind"])
        target_value = str(row["target_value"])
        if clean_action == "accept":
            conn.execute(
                "UPDATE preference_suggestions SET status = 'accepted', snooze_until = '', updated_at = ? "
                "WHERE id = ? AND user_id = ?",
                (now_iso, sid, uid),
            )
        elif clean_action == "snooze":
            until = (today_ref + timedelta(days=_SNOOZE_DAYS)).isoformat()
            conn.execute(
                "UPDATE preference_suggestions SET status = 'snoozed', snooze_until = ?, updated_at = ? "
                "WHERE id = ? AND user_id = ?",
                (until, now_iso, sid, uid),
            )
        else:
            conn.execute(
                "UPDATE preference_suggestions SET status = 'dismissed', snooze_until = '', updated_at = ? "
                "WHERE id = ? AND user_id = ?",
                (now_iso, sid, uid),
            )

    applied_note = ""
    if clean_action == "accept":
        applied_note = _apply_accepted_suggestion(kind, target_value, user_id=uid, db_path=db_path)
    return {
        "ok": True,
        "message": applied_note,
        "suggestions": list_pending_suggestions(user_id=uid, today=today_ref, db_path=db_path),
    }


def reset_taste_memory(*, user_id: int = 1, db_path: str | Path | None = None) -> None:
    uid = int(user_id)
    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM preference_signals WHERE user_id = ?", (uid,))
        conn.execute("DELETE FROM preference_suggestions WHERE user_id = ?", (uid,))
