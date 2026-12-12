"""Repository für benutzerdefinierte Märkte/Prospekt-URLs und den letzten Abrufbericht."""

from __future__ import annotations

import ipaddress
import json
import re
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from db.connection import get_connection
from db.preferences_repo import get_pref, set_pref
from services.net_safety import validate_public_http_url

_REPORT_PREF_KEY = "last_offer_fetch_report"
_CONTROL_RE = re.compile(r"[\x00-\x1f\x7f]")


def _clean_text(value: str, max_len: int) -> str:
    cleaned = _CONTROL_RE.sub("", str(value or "")).strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned[:max_len]


def _validate_flyer_url(raw_url: str, *, resolve_dns: bool = True) -> str:
    cleaned = _clean_text(raw_url, 400)
    if not cleaned:
        return ""
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https"):
        raise ValueError("Die Prospekt-URL muss mit http:// oder https:// beginnen.")
    if parsed.username is not None or parsed.password is not None:
        raise ValueError("URLs mit Zugangsdaten sind nicht zulässig.")
    host = (parsed.hostname or "").strip().lower()
    if not host or host == "localhost" or host.endswith((".local", ".localhost", ".internal")):
        raise ValueError("Lokale oder interne Adressen sind nicht zulässig.")
    try:
        literal = ipaddress.ip_address(host)
    except ValueError:
        literal = None
    if literal is not None and (
        literal.is_private
        or literal.is_loopback
        or literal.is_link_local
        or literal.is_multicast
        or literal.is_reserved
        or literal.is_unspecified
    ):
        raise ValueError("Private oder reservierte IP-Adressen sind nicht zulässig.")
    if resolve_dns:
        return validate_public_http_url(cleaned, allow_private=False)
    if "." not in host:
        raise ValueError("Bitte eine gültige öffentliche Domain angeben.")
    return cleaned


def _serialize_row(row: Any) -> dict[str, Any]:
    return {
        "id": int(row["id"]),
        "name": str(row["name"] or ""),
        "flyerUrl": str(row["flyer_url"] or ""),
        "searchQuery": str(row["search_query"] or ""),
        "enabled": bool(row["enabled"]),
        "createdAt": str(row["created_at"] or ""),
    }


def list_custom_stores(*, db_path: str | Path | None = None) -> list[dict[str, Any]]:
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT id, name, flyer_url, search_query, enabled, created_at "
            "FROM custom_stores ORDER BY name COLLATE NOCASE ASC"
        ).fetchall()
    return [_serialize_row(r) for r in rows]


def get_custom_store_config_map(*, db_path: str | Path | None = None) -> dict[str, dict[str, str]]:
    out: dict[str, dict[str, str]] = {}
    for item in list_custom_stores(db_path=db_path):
        if not item.get("enabled"):
            continue
        key = item["name"].strip().casefold()
        if not key:
            continue
        out[key] = {
            "name": item["name"],
            "flyer_url": item["flyerUrl"],
            "search_query": item["searchQuery"],
        }
    return out


def upsert_custom_store(
    name: str,
    *,
    flyer_url: str = "",
    search_query: str = "",
    enabled: bool = True,
    resolve_dns: bool = True,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    clean_name = _clean_text(name, 60)
    if len(clean_name) < 2:
        raise ValueError("Bitte einen gültigen Marktnamen (mind. 2 Zeichen) angeben.")
    clean_url = _validate_flyer_url(flyer_url, resolve_dns=resolve_dns)
    clean_query = _clean_text(search_query, 120)
    enabled_int = 1 if enabled else 0
    with get_connection(db_path) as conn:
        existing = conn.execute(
            "SELECT id FROM custom_stores WHERE name = ? COLLATE NOCASE LIMIT 1",
            (clean_name,),
        ).fetchone()
        if existing:
            store_id = int(existing["id"])
            conn.execute(
                "UPDATE custom_stores SET name = ?, flyer_url = ?, search_query = ?, enabled = ? "
                "WHERE id = ?",
                (clean_name, clean_url, clean_query, enabled_int, store_id),
            )
        else:
            cur = conn.execute(
                "INSERT INTO custom_stores (name, flyer_url, search_query, enabled, created_at) VALUES (?, ?, ?, ?, datetime('now', 'localtime'))",
                (clean_name, clean_url, clean_query, enabled_int),
            )
            store_id = int(cur.lastrowid)
        row = conn.execute(
            "SELECT id, name, flyer_url, search_query, enabled, created_at "
            "FROM custom_stores WHERE id = ?",
            (store_id,),
        ).fetchone()
    return _serialize_row(row)


def delete_custom_store(store_id: int, *, db_path: str | Path | None = None) -> str | None:
    sid = int(store_id)
    with get_connection(db_path) as conn:
        row = conn.execute("SELECT name FROM custom_stores WHERE id = ?", (sid,)).fetchone()
        if not row:
            return None
        name = str(row["name"])
        conn.execute("DELETE FROM custom_stores WHERE id = ?", (sid,))
    return name


def save_last_offer_fetch_report(
    report: dict[str, Any],
    *,
    user_id: int = 1,
    db_path: str | Path | None = None,
) -> None:
    payload = json.dumps(report, ensure_ascii=False)
    if len(payload) > 32000:
        compact = dict(report)
        reports = compact.get("storeReports")
        if isinstance(reports, list):
            compact["storeReports"] = [
                {
                    "store": r.get("store", ""),
                    "rawCount": r.get("rawCount", 0),
                    "savedCount": r.get("savedCount", 0),
                    "sourcesUsed": r.get("sourcesUsed", []),
                    "pagesFetched": r.get("pagesFetched", 0),
                    "imagesCached": r.get("imagesCached", 0),
                    "truncated": bool(r.get("truncated", False)),
                    "status": r.get("status", ""),
                    "error": str(r.get("error") or "")[:80],
                    "note": str(r.get("note") or "")[:80],
                }
                for r in reports[:60]
                if isinstance(r, dict)
            ]
        payload = json.dumps(compact, ensure_ascii=False)
        if len(payload) > 32000 and isinstance(compact.get("storeReports"), list):
            compact["storeReports"] = [
                r for r in compact["storeReports"] if r.get("savedCount", 0) > 0 or r.get("error")
            ][:30]
            payload = json.dumps(compact, ensure_ascii=False)
    set_pref(_REPORT_PREF_KEY, payload[:64000], user_id=int(user_id), db_path=db_path)


def load_last_offer_fetch_report(
    *,
    user_id: int = 1,
    db_path: str | Path | None = None,
) -> dict[str, Any] | None:
    raw = get_pref(_REPORT_PREF_KEY, "", user_id=int(user_id), db_path=db_path)
    if not raw:
        return None
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else None
    except ValueError:
        return None


def merge_offer_fetch_reports(existing: dict[str, Any] | None, incoming: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(existing, dict) or not existing:
        return dict(incoming)
    counts: dict[str, int] = {}
    for k, v in (existing.get("counts") or {}).items():
        counts[str(k)] = int(v or 0)
    for k, v in (incoming.get("counts") or {}).items():
        counts[str(k)] = int(v or 0)

    by_store: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    for src in (existing.get("storeReports") or [], incoming.get("storeReports") or []):
        if not isinstance(src, list):
            continue
        for rep in src:
            if not isinstance(rep, dict):
                continue
            name = str(rep.get("store") or "").strip()
            if not name:
                continue
            key = name.casefold()
            if key not in by_store:
                order.append(key)
            by_store[key] = dict(rep)

    merged_reports = [by_store[k] for k in order]
    errors = list(existing.get("errors") or [])
    for err in incoming.get("errors") or []:
        if err not in errors:
            errors.append(err)

    return {
        "week_key": str(incoming.get("week_key") or existing.get("week_key") or ""),
        "fetchedAt": str(incoming.get("fetchedAt") or existing.get("fetchedAt") or ""),
        "counts": counts,
        "total": sum(counts.values()),
        "cached_images": int(existing.get("cached_images") or 0) + int(incoming.get("cached_images") or 0),
        "errors": errors[:80],
        "storeReports": merged_reports,
    }
