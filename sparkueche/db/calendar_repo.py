"""SQLite-Repository für Küchenkalender, vorgekochte Komponenten, Gerätedetails und iCal-Tokens."""

from __future__ import annotations

import hashlib
import hmac
import json
import re
import secrets
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from db.connection import get_connection

_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_CLOCK_RE = re.compile(r"^([01]?\d|2[0-3]):[0-5]\d$")
_TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{24,80}$")


def _safe_http_url(raw: Any) -> str:
    cleaned = str(raw or "").strip()
    if not cleaned:
        return ""
    parsed = urlparse(cleaned)
    if parsed.scheme in ("http", "https") and parsed.netloc:
        return cleaned
    return ""


def _sanitize_meal_slots(raw_slots: Any) -> list[dict[str, Any]]:
    if not isinstance(raw_slots, list):
        return []
    out: list[dict[str, Any]] = []
    for slot in raw_slots[:12]:
        if not isinstance(slot, dict):
            continue
        cleaned = dict(slot)
        if "sourceUrl" in cleaned:
            safe_url = _safe_http_url(cleaned.get("sourceUrl"))
            if safe_url:
                cleaned["sourceUrl"] = safe_url
            else:
                cleaned.pop("sourceUrl", None)
        out.append(cleaned)
    return out

VALID_DAY_MODES = (
    "normal",
    "batch",
    "quick_reheat",
    "guests",
    "shopping",
    "away",
    "eating_out",
    "empty_fridge",
)
VALID_SERVINGS_MODES = ("cook_fresh_for_n", "use_prepped_for_n")
VALID_COMPONENT_KINDS = ("sauce", "soup", "curry", "protein", "base", "meal", "other")
VALID_COMPONENT_STORAGES = ("fridge", "freezer", "pantry")


def is_valid_iso_date(value: str) -> bool:
    return bool(_ISO_DATE_RE.match((value or "").strip()))


def _clean_clock(value: str) -> str:
    raw = (value or "").strip()
    if not _CLOCK_RE.match(raw):
        return ""
    hh, mm = raw.split(":")
    return f"{int(hh):02d}:{mm}"


def _hash_feed_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


# ---------------------------------------------------------------------------
# Calendar Day Overrides
# ---------------------------------------------------------------------------


VALID_SCHEDULE_TYPES = ("workday", "homeoffice", "flexible_focus", "shift_busy", "free")


def _row_str(row: Any, key: str, default: str = "") -> str:
    try:
        return str(row[key] if row[key] is not None else default)
    except (KeyError, IndexError, TypeError):
        return default


def _sanitize_disabled_slots(raw: Any) -> list[str]:
    if not isinstance(raw, list):
        return []
    out: list[str] = []
    seen: set[str] = set()
    for item in raw[:24]:
        clean = str(item or "").strip()[:64]
        if clean and clean not in seen:
            seen.add(clean)
            out.append(clean)
    return out


def _serialize_day_row(row: Any) -> dict[str, Any]:
    out: dict[str, Any] = {
        "dateIso": str(row["date_iso"]),
        "dayMode": str(row["day_mode"] or "normal"),
        "servings": max(1, int(row["servings"] or 1)),
        "servingsMode": str(row["servings_mode"] or "cook_fresh_for_n"),
        "skipStorageConsumption": bool(row["skip_storage_consumption"]),
        "plannedTitle": str(row["planned_title"] or ""),
        "componentId": str(row["component_id"] or "") or None,
        "freshBase": str(row["fresh_base"] or ""),
        "cookTime": str(row["cook_time"] or ""),
        "hasShopping": bool(row["has_shopping"]),
        "shoppingStore": str(row["shopping_store"] or ""),
        "shoppingTime": str(row["shopping_time"] or ""),
        "needsThawReminder": bool(row["needs_thaw_reminder"]),
        "note": str(row["note"] or ""),
    }
    day_sched = _row_str(row, "day_schedule_type").strip()
    if day_sched in VALID_SCHEDULE_TYPES:
        out["dayScheduleType"] = day_sched
    raw_disabled = _row_str(row, "disabled_slots_json").strip()
    if raw_disabled != "":
        try:
            parsed_disabled = json.loads(raw_disabled)
            if isinstance(parsed_disabled, list):
                out["disabledSlotIds"] = _sanitize_disabled_slots(parsed_disabled)
        except ValueError:
            pass
    raw_slots = _row_str(row, "meal_slots_json").strip()
    if raw_slots:
        try:
            parsed_slots = json.loads(raw_slots)
            if isinstance(parsed_slots, list) and parsed_slots:
                cleaned_slots = _sanitize_meal_slots(parsed_slots)
                if cleaned_slots:
                    out["mealSlots"] = cleaned_slots
        except ValueError:
            pass
    return out


def list_calendar_days(
    *,
    user_id: int = 1,
    date_from: str = "",
    date_to: str = "",
    db_path: str | Path | None = None,
) -> list[dict[str, Any]]:
    clauses = ["user_id = ?"]
    params: list[Any] = [int(user_id)]
    if is_valid_iso_date(date_from):
        clauses.append("date_iso >= ?")
        params.append(date_from.strip())
    if is_valid_iso_date(date_to):
        clauses.append("date_iso <= ?")
        params.append(date_to.strip())
    sql = f"SELECT * FROM calendar_days WHERE {' AND '.join(clauses)} ORDER BY date_iso ASC LIMIT 120"
    with get_connection(db_path) as conn:
        rows = conn.execute(sql, tuple(params)).fetchall()
    return [_serialize_day_row(r) for r in rows]


def upsert_calendar_day(
    date_iso: str,
    payload: dict[str, Any],
    *,
    user_id: int = 1,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    clean_date = date_iso.strip()
    if not is_valid_iso_date(clean_date):
        raise ValueError("Ungültiges Datum (erwartet YYYY-MM-DD).")
    day_mode = str(payload.get("dayMode") or "normal").strip()
    if day_mode not in VALID_DAY_MODES:
        day_mode = "normal"
    servings_mode = str(payload.get("servingsMode") or "cook_fresh_for_n").strip()
    if servings_mode not in VALID_SERVINGS_MODES:
        servings_mode = "cook_fresh_for_n"
    servings = max(1, min(12, int(payload.get("servings") or 1)))
    skip_storage = 1 if (payload.get("skipStorageConsumption") or day_mode in ("away", "eating_out")) else 0
    comp_id = str(payload.get("componentId") or "").strip()[:64]
    has_shop = 1 if (payload.get("hasShopping") or day_mode == "shopping") else 0
    thaw = 1 if payload.get("needsThawReminder", True) else 0
    raw_sched = str(payload.get("dayScheduleType") or "").strip()
    day_sched = raw_sched if raw_sched in VALID_SCHEDULE_TYPES else ""
    raw_disabled = payload.get("disabledSlotIds")
    disabled_json = (
        json.dumps(_sanitize_disabled_slots(raw_disabled), ensure_ascii=False)
        if raw_disabled is not None
        else ""
    )
    raw_meal_slots = payload.get("mealSlots")
    meal_slots_clean = _sanitize_meal_slots(raw_meal_slots)
    meal_slots_json = json.dumps(meal_slots_clean, ensure_ascii=False) if meal_slots_clean else ""
    if len(meal_slots_json.encode("utf-8")) > 65536:
        meal_slots_json = ""

    with get_connection(db_path) as conn:
        conn.execute(
            """
            INSERT INTO calendar_days (
                user_id, date_iso, day_mode, servings, servings_mode,
                skip_storage_consumption, planned_title, component_id, fresh_base,
                cook_time, has_shopping, shopping_store, shopping_time,
                needs_thaw_reminder, note, day_schedule_type, disabled_slots_json,
                meal_slots_json, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))
            ON CONFLICT(user_id, date_iso) DO UPDATE SET
                day_mode = excluded.day_mode,
                servings = excluded.servings,
                servings_mode = excluded.servings_mode,
                skip_storage_consumption = excluded.skip_storage_consumption,
                planned_title = excluded.planned_title,
                component_id = excluded.component_id,
                fresh_base = excluded.fresh_base,
                cook_time = excluded.cook_time,
                has_shopping = excluded.has_shopping,
                shopping_store = excluded.shopping_store,
                shopping_time = excluded.shopping_time,
                needs_thaw_reminder = excluded.needs_thaw_reminder,
                note = excluded.note,
                day_schedule_type = excluded.day_schedule_type,
                disabled_slots_json = excluded.disabled_slots_json,
                meal_slots_json = excluded.meal_slots_json,
                updated_at = datetime('now', 'localtime')
            """,
            (
                int(user_id),
                clean_date,
                day_mode,
                servings,
                servings_mode,
                skip_storage,
                str(payload.get("plannedTitle") or "").strip()[:140],
                comp_id,
                str(payload.get("freshBase") or "").strip()[:100],
                _clean_clock(str(payload.get("cookTime") or "")),
                has_shop,
                str(payload.get("shoppingStore") or "").strip()[:60],
                _clean_clock(str(payload.get("shoppingTime") or "")),
                thaw,
                str(payload.get("note") or "").strip()[:300],
                day_sched,
                disabled_json,
                meal_slots_json,
            ),
        )
        row = conn.execute(
            "SELECT * FROM calendar_days WHERE user_id = ? AND date_iso = ?",
            (int(user_id), clean_date),
        ).fetchone()
    return _serialize_day_row(row)


def delete_calendar_day(date_iso: str, *, user_id: int = 1, db_path: str | Path | None = None) -> bool:
    if not is_valid_iso_date(date_iso):
        return False
    with get_connection(db_path) as conn:
        cur = conn.execute(
            "DELETE FROM calendar_days WHERE user_id = ? AND date_iso = ?",
            (int(user_id), date_iso.strip()),
        )
    return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Cooked Batch Components (Sauces, Curries, Soups, Meal-Prep Boxes)
# ---------------------------------------------------------------------------


def _serialize_component_row(row: Any) -> dict[str, Any]:
    try:
        bases = [str(b).strip()[:60] for b in json.loads(row["suggested_bases_json"] or "[]") if str(b).strip()]
    except ValueError:
        bases = []
    return {
        "id": str(row["id"]),
        "name": str(row["name"]),
        "kind": str(row["kind"] or "sauce"),
        "portionsTotal": max(1, int(row["portions_total"] or 1)),
        "portionsRemaining": max(0, int(row["portions_remaining"] or 0)),
        "volumePerPortionMl": max(50, int(row["volume_per_portion_ml"] or 200)),
        "containerId": str(row["container_id"] or "") or None,
        "containerVolumeMl": max(100, int(row["container_volume_ml"] or 500)),
        "containerCount": max(0, int(row["container_count"] or 1)),
        "storage": str(row["storage"] or "fridge"),
        "cookedAt": str(row["cooked_at"] or ""),
        "expiresAt": str(row["expires_at"] or ""),
        "suggestedBases": bases[:10],
        "notes": str(row["notes"] or ""),
    }


def list_cooked_components(*, user_id: int = 1, db_path: str | Path | None = None) -> list[dict[str, Any]]:
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM cooked_components WHERE user_id = ? AND portions_remaining > 0 ORDER BY expires_at ASC, id DESC LIMIT 100",
            (int(user_id),),
        ).fetchall()
    return [_serialize_component_row(r) for r in rows]


def create_cooked_component(
    payload: dict[str, Any],
    *,
    user_id: int = 1,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    name = str(payload.get("name") or "").strip()[:120]
    if not name:
        raise ValueError("Name der Komponente darf nicht leer sein.")
    kind = str(payload.get("kind") or "sauce").strip()
    if kind not in VALID_COMPONENT_KINDS:
        kind = "other"
    storage = str(payload.get("storage") or "fridge").strip()
    if storage not in VALID_COMPONENT_STORAGES:
        storage = "fridge"
    p_total = max(1, min(40, int(payload.get("portionsTotal") or 1)))
    p_rem = max(0, min(p_total, int(payload.get("portionsRemaining", p_total))))
    vol_per = max(50, min(3000, int(payload.get("volumePerPortionMl") or 200)))
    box_vol = max(100, min(10000, int(payload.get("containerVolumeMl") or 500)))
    box_count = max(0, min(50, int(payload.get("containerCount") or 1)))
    cooked_at = str(payload.get("cookedAt") or "").strip()
    expires_at = str(payload.get("expiresAt") or "").strip()
    raw_bases = payload.get("suggestedBases") if isinstance(payload.get("suggestedBases"), list) else []
    bases = [str(b).strip()[:60] for b in raw_bases if str(b).strip()][:10]

    with get_connection(db_path) as conn:
        cur = conn.execute(
            """
            INSERT INTO cooked_components (
                user_id, name, kind, portions_total, portions_remaining,
                volume_per_portion_ml, container_id, container_volume_ml, container_count,
                storage, cooked_at, expires_at, suggested_bases_json, notes, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))
            """,
            (
                int(user_id),
                name,
                kind,
                p_total,
                p_rem,
                vol_per,
                str(payload.get("containerId") or "").strip()[:48],
                box_vol,
                box_count,
                storage,
                cooked_at if is_valid_iso_date(cooked_at) else "",
                expires_at if is_valid_iso_date(expires_at) else "",
                json.dumps(bases, ensure_ascii=False),
                str(payload.get("notes") or "").strip()[:260],
            ),
        )
        new_id = int(cur.lastrowid)
        row = conn.execute(
            "SELECT * FROM cooked_components WHERE id = ? AND user_id = ?",
            (new_id, int(user_id)),
        ).fetchone()
    return _serialize_component_row(row)


def update_cooked_component(
    component_id: int,
    patch: dict[str, Any],
    *,
    user_id: int = 1,
    db_path: str | Path | None = None,
) -> dict[str, Any] | None:
    with get_connection(db_path) as conn:
        existing = conn.execute(
            "SELECT * FROM cooked_components WHERE id = ? AND user_id = ?",
            (int(component_id), int(user_id)),
        ).fetchone()
        if not existing:
            return None
        cur_data = _serialize_component_row(existing)
        p_rem = (
            max(0, min(40, int(patch["portionsRemaining"])))
            if "portionsRemaining" in patch and patch["portionsRemaining"] is not None
            else cur_data["portionsRemaining"]
        )
        box_count = (
            max(0, min(50, int(patch["containerCount"])))
            if "containerCount" in patch and patch["containerCount"] is not None
            else cur_data["containerCount"]
        )
        storage = str(patch.get("storage") or cur_data["storage"]).strip()
        if storage not in VALID_COMPONENT_STORAGES:
            storage = cur_data["storage"]
        expires_raw = str(patch.get("expiresAt") if patch.get("expiresAt") is not None else cur_data["expiresAt"]).strip()
        expires_at = expires_raw if (not expires_raw or is_valid_iso_date(expires_raw)) else cur_data["expiresAt"]
        notes = str(patch.get("notes") if patch.get("notes") is not None else cur_data["notes"]).strip()[:260]
        if p_rem <= 0:
            conn.execute(
                "DELETE FROM cooked_components WHERE id = ? AND user_id = ?",
                (int(component_id), int(user_id)),
            )
            return None
        conn.execute(
            """
            UPDATE cooked_components
            SET portions_remaining = ?, container_count = ?, storage = ?, expires_at = ?, notes = ?
            WHERE id = ? AND user_id = ?
            """,
            (p_rem, box_count, storage, expires_at, notes, int(component_id), int(user_id)),
        )
        row = conn.execute(
            "SELECT * FROM cooked_components WHERE id = ? AND user_id = ?",
            (int(component_id), int(user_id)),
        ).fetchone()
    return _serialize_component_row(row) if row else None


def delete_cooked_component(component_id: int, *, user_id: int = 1, db_path: str | Path | None = None) -> bool:
    with get_connection(db_path) as conn:
        cur = conn.execute(
            "DELETE FROM cooked_components WHERE id = ? AND user_id = ?",
            (int(component_id), int(user_id)),
        )
    return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Kitchen Appliance Profiles
# ---------------------------------------------------------------------------


def _clean_specs(raw_specs: Any) -> list[dict[str, Any]]:
    if not isinstance(raw_specs, list):
        return []
    cleaned: list[dict[str, Any]] = []
    for entry in raw_specs[:16]:
        if not isinstance(entry, dict):
            continue
        label = str(entry.get("label") or "").strip()[:60]
        value = str(entry.get("value") or "").strip()[:80]
        key = re.sub(r"[^a-zA-Z0-9_-]", "", str(entry.get("key") or label))[:40] or f"spec_{len(cleaned)}"
        if label and value:
            cleaned.append(
                {
                    "key": key,
                    "label": label,
                    "value": value,
                    "estimated": bool(entry.get("estimated", False)),
                }
            )
    return cleaned


def _serialize_appliance_row(row: Any) -> dict[str, Any]:
    try:
        specs = _clean_specs(json.loads(row["specs_json"] or "[]"))
    except ValueError:
        specs = []
    return {
        "id": str(row["id"]),
        "name": str(row["name"]),
        "category": str(row["category"] or "Küchengerät"),
        "brand": str(row["brand"] or ""),
        "equipmentKey": str(row["equipment_key"] or ""),
        "confirmed": bool(row["confirmed"]),
        "confidence": float(row["confidence"] or 0.0),
        "specs": specs,
        "notes": str(row["notes"] or ""),
        "addedAt": str(row["added_at"] or "")[:10],
    }


def list_appliances(*, user_id: int = 1, db_path: str | Path | None = None) -> list[dict[str, Any]]:
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM appliances WHERE user_id = ? ORDER BY id DESC LIMIT 80",
            (int(user_id),),
        ).fetchall()
    return [_serialize_appliance_row(r) for r in rows]


def create_appliance(
    payload: dict[str, Any],
    *,
    user_id: int = 1,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    name = str(payload.get("name") or "").strip()[:100]
    if not name:
        raise ValueError("Gerätename darf nicht leer sein.")
    specs = _clean_specs(payload.get("specs"))
    specs_json = json.dumps(specs, ensure_ascii=False)
    if len(specs_json.encode("utf-8")) > 4096:
        raise ValueError("Gerätedetails sind zu umfangreich.")
    eq_key = str(payload.get("equipmentKey") or "").strip()[:80]
    confidence = max(0.0, min(1.0, float(payload.get("confidence") or 1.0)))

    with get_connection(db_path) as conn:
        cur = conn.execute(
            """
            INSERT INTO appliances (
                user_id, name, category, brand, equipment_key,
                confirmed, confidence, specs_json, notes, added_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))
            """,
            (
                int(user_id),
                name,
                str(payload.get("category") or "Küchengerät").strip()[:60],
                str(payload.get("brand") or "").strip()[:60],
                eq_key,
                1 if payload.get("confirmed", True) else 0,
                round(confidence, 2),
                specs_json,
                str(payload.get("notes") or "").strip()[:260],
            ),
        )
        new_id = int(cur.lastrowid)
        row = conn.execute(
            "SELECT * FROM appliances WHERE id = ? AND user_id = ?",
            (new_id, int(user_id)),
        ).fetchone()
    return _serialize_appliance_row(row)


def delete_appliance(appliance_id: int, *, user_id: int = 1, db_path: str | Path | None = None) -> bool:
    with get_connection(db_path) as conn:
        cur = conn.execute(
            "DELETE FROM appliances WHERE id = ? AND user_id = ?",
            (int(appliance_id), int(user_id)),
        )
    return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Per-User Private Read-Only iCalendar Feed Tokens
# ---------------------------------------------------------------------------


def get_or_create_feed_token(*, user_id: int = 1, db_path: str | Path | None = None) -> str:
    uid = int(user_id)
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT feed_token FROM calendar_feed_tokens WHERE user_id = ?",
            (uid,),
        ).fetchone()
        if row and str(row["feed_token"]):
            return str(row["feed_token"])
        token = secrets.token_urlsafe(24)
        conn.execute(
            """
            INSERT INTO calendar_feed_tokens (user_id, token_hash, feed_token, updated_at)
            VALUES (?, ?, ?, datetime('now', 'utc'))
            ON CONFLICT(user_id) DO UPDATE SET
                token_hash = excluded.token_hash,
                feed_token = excluded.feed_token,
                updated_at = datetime('now', 'utc')
            """,
            (uid, _hash_feed_token(token), token),
        )
    return token


def rotate_feed_token(*, user_id: int = 1, db_path: str | Path | None = None) -> str:
    uid = int(user_id)
    token = secrets.token_urlsafe(24)
    with get_connection(db_path) as conn:
        conn.execute(
            """
            INSERT INTO calendar_feed_tokens (user_id, token_hash, feed_token, updated_at)
            VALUES (?, ?, ?, datetime('now', 'utc'))
            ON CONFLICT(user_id) DO UPDATE SET
                token_hash = excluded.token_hash,
                feed_token = excluded.feed_token,
                updated_at = datetime('now', 'utc')
            """,
            (uid, _hash_feed_token(token), token),
        )
    return token


def resolve_user_id_by_feed_token(raw_token: str, *, db_path: str | Path | None = None) -> int | None:
    candidate = (raw_token or "").strip()
    if not _TOKEN_RE.match(candidate):
        return None
    digest = _hash_feed_token(candidate)
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT user_id, token_hash FROM calendar_feed_tokens WHERE token_hash = ?",
            (digest,),
        ).fetchone()
    if not row:
        return None
    if not hmac.compare_digest(str(row["token_hash"]), digest):
        return None
    return int(row["user_id"])
