"""Smoke-Tests für Konfiguration, Pydantic-v2-Validatoren und idempotente SQLite-Initialisierung."""

from __future__ import annotations

from pathlib import Path

import config
from db.connection import get_connection, init_db
from schemas import ExtractedOffer, RecipeIngredientMatch, ScannedFoodItem


def test_core_config_defaults() -> None:
    assert len(config.URGENCY_STATUSES) == 3
    assert "Penny" in config.DEFAULT_STORES
    assert config.DEFAULT_BUDGET_LIMITS["🍳 Kochen & Grundnahrungsmittel"] == 220.0


def test_schema_validators_handle_commas_and_synonyms() -> None:
    offer = ExtractedOffer(store="Penny", product="Tomaten", price="1,99 €", offer_category="snacks")
    assert offer.price == 1.99
    assert offer.offer_category == "Snacks & Getränke"

    item = ScannedFoodItem(name="Milch", quantity="2", price_eur="1,15 €", category="kühlung", status="heute", bbox=[10, 20, 400, 300])
    assert item.price_eur == 1.15
    assert item.status == config.URGENCY_STATUSES[0]
    assert item.category == "Kühlung (Milch/Fleisch/Tofu)"
    assert item.bbox == [10, 20, 400, 300]

    ing = RecipeIngredientMatch(name="Salz", status="vorhanden")
    assert ing.status == "vorrat"


def test_init_db_temp_and_idempotent(tmp_path: Path) -> None:
    db_file = tmp_path / "test_sparkueche.db"
    init_db(db_file)
    init_db(db_file)
    with get_connection(db_file) as conn:
        tables = {row["name"] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
    expected = {
        "inventory",
        "offers",
        "meal_plans",
        "equipment",
        "expenses",
        "budget_limits",
        "user_preferences",
        "scan_inbox",
        "cooked_recipes",
        "planned_recipes",
        "receipts",
        "shopping_list",
        "excluded_items",
    }
    assert expected.issubset(tables)
