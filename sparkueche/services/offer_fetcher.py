"""Fassade für den Wochenangebots-Abruf (wird aus local_llm.py lazy importiert)."""

from __future__ import annotations

from typing import Any

from services.offers.base import is_non_food_offer, is_snack_or_drink_offer, normalize_store_name
from services.offers.engine import fetch_weekly_offers


def fetch_and_refine_offers(stores: list[str] | None = None, *, include_snacks: bool = False, **kwargs: Any) -> dict[str, Any]:
    return fetch_weekly_offers(stores=stores, include_snacks=include_snacks, **kwargs)


__all__ = ["fetch_and_refine_offers", "is_non_food_offer", "is_snack_or_drink_offer", "normalize_store_name"]
