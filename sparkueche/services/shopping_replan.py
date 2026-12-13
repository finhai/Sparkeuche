"""Gesammelte Einkaufslisten-Aktionen für den Server-Endpunkt."""

from __future__ import annotations

from typing import Any

from db.budget_repo import add_excluded_item
from db.inventory_repo import add_inventory_item
from db.offers_repo import delete_shopping_item

PENDING_ACTIONS_KEY = "sparkueche_pending_shopping_actions"
REPLAN_NEEDED_KEY = "sparkueche_shopping_replan_needed"


def apply_queued_shopping_actions(actions: dict[int, dict[str, Any]], *, user_id: int = 1) -> dict[str, int]:
    """Wendet vorgemerkte Einkaufslisten-Änderungen (remove, have, exclude) gesammelt an."""
    stats = {"removed": 0, "moved_to_pantry": 0, "excluded": 0}
    for item_id, spec in actions.items():
        action = str(spec.get("action") or "keep")
        label = str(spec.get("item") or "").strip()
        if action == "keep":
            continue
        if action == "remove":
            delete_shopping_item(item_id, user_id=user_id)
            stats["removed"] += 1
        elif action == "have":
            if label:
                add_inventory_item(label, user_id=user_id, quantity=1.0, category=str(spec.get("category") or "Trocken & Konserven"))
            delete_shopping_item(item_id, user_id=user_id)
            stats["moved_to_pantry"] += 1
        elif action == "exclude":
            if label:
                add_excluded_item(label, user_id=user_id, mode="never")
            delete_shopping_item(item_id, user_id=user_id)
            stats["excluded"] += 1
    return stats

