"""Gesammelte Einkaufslisten-Aktionen, Auto-Replan bei Tab-Wechsel und globales Dark-Bordeaux-CSS."""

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


def inject_compact_ui_css() -> None:
    """Injiziert kontrastreiches, ruhiges Dark-Bordeaux-CSS mit sauberen Unicode-Expandern."""
    import streamlit as st

    st.markdown(
        """
        <style>
        [data-testid="stHeader"] {
            height: 2.9rem;
            background: rgba(18, 15, 20, 0.92);
            backdrop-filter: blur(6px);
        }
        [data-testid="stMainBlockContainer"],
        .block-container {
            max-width: 1320px;
            padding-top: 4.1rem !important;
            padding-bottom: 2.5rem;
        }
        [data-stale="true"], .element-container, .stMarkdown {
            transition: none !important;
            animation: none !important;
            opacity: 1 !important;
        }
        [data-testid="stCaptionContainer"], small {
            opacity: 0.90 !important;
            color: var(--text-color, #F5EFF3) !important;
        }
        .stButton > button {
            min-height: 2.05rem;
            border: 1px solid rgba(201, 75, 130, 0.32);
            border-radius: 0.5rem;
        }
        details summary svg {
            display: none !important;
        }
        details summary [data-testid="stIconMaterial"] {
            display: none !important;
        }
        details > summary::before {
            content: "▸ ";
            color: #de6b9c;
            font-weight: 700;
        }
        details[open] > summary::before {
            content: "▾ ";
        }
        .sk-thumb {
            width: 38px;
            height: 38px;
            object-fit: contain;
            padding: 2px;
            border-radius: 8px;
            background: rgba(245, 239, 243, 0.06);
            border: 1px solid rgba(201, 75, 130, 0.24);
            flex-shrink: 0;
        }
        .sk-row {
            display: flex;
            align-items: center;
            gap: 0.65rem;
            padding: 0.35rem 0;
            color: var(--text-color, #F5EFF3);
        }
        .sk-queue-bar {
            background: rgba(109, 33, 79, 0.26);
            border: 1px solid rgba(201, 75, 130, 0.42);
            border-radius: 0.6rem;
            padding: 0.5rem 0.85rem;
            margin: 0.35rem 0 0.85rem 0;
            font-size: 0.88rem;
            color: var(--text-color, #F5EFF3);
        }
        @media (max-width: 820px) {
            .block-container {
                padding-left: 0.65rem;
                padding-right: 0.65rem;
            }
            .sk-row {
                flex-wrap: wrap;
            }
        }
        </style>
        """,
        unsafe_allow_html=True,
    )
