"""Optionale Ablauf-Benachrichtigungen für ein selbst gehostetes ntfy-Ziel."""

from __future__ import annotations

import os
from datetime import date
from pathlib import Path

from db.inventory_repo import is_shelf_stable_non_critical_item, list_inventory
from services.net_safety import validate_public_http_url


def build_expiry_digest(
    *,
    user_id: int = 1,
    days_ahead: int = 2,
    today: date | None = None,
    db_path: str | Path | None = None,
) -> dict[str, list[str] | str]:
    ref = today or date.today()
    urgent: list[str] = []
    soon: list[str] = []
    for item in list_inventory(user_id=user_id, db_path=db_path):
        if is_shelf_stable_non_critical_item(
            str(item.get("name") or ""),
            category=str(item.get("category") or ""),
            storage_location=str(item.get("storage_location") or ""),
            amount=str(item.get("amount") or ""),
            stock=item.get("stock_json"),
            notes=str(item.get("notes") or ""),
        ):
            continue
        raw_exp = (item.get("expires_at") or "")[:10]
        if not raw_exp:
            continue
        try:
            exp = date.fromisoformat(raw_exp)
        except ValueError:
            continue
        diff = (exp - ref).days
        qty_text = item["amount"] or f"{item['quantity']:g}x"
        label = f"{item['name']} ({qty_text})"
        if diff <= 1:
            when = "heute" if diff == 0 else ("morgen" if diff == 1 else f"vor {abs(diff)} T.")
            urgent.append(f"• {label} — {when}")
        elif diff <= max(2, days_ahead):
            soon.append(f"• {label} — in {diff} Tagen")

    sections: list[str] = []
    if urgent:
        sections.append("Dringend aufbrauchen:\n" + "\n".join(urgent))
    if soon:
        sections.append("Bald fällig:\n" + "\n".join(soon))
    return {"urgent": urgent, "soon": soon, "message": "\n\n".join(sections)}


def send_expiry_notification(*, user_id: int = 1, days_ahead: int = 2, allow_private: bool = True) -> bool:
    target_url = (os.getenv("SPARKUECHE_NTFY_URL") or "").strip()
    if not target_url:
        return False
    digest = build_expiry_digest(user_id=user_id, days_ahead=days_ahead)
    message = str(digest["message"])
    if not message:
        return False
    validate_public_http_url(target_url, allow_private=allow_private)
    import httpx

    resp = httpx.post(
        target_url,
        content=message.encode("utf-8"),
        headers={"Title": "SparKüche · Haltbarkeit", "Priority": "default"},
        timeout=8.0,
    )
    return 200 <= resp.status_code < 300


if __name__ == "__main__":
    from db.connection import init_db

    init_db()
    send_expiry_notification()
