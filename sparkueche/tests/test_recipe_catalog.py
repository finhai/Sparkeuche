"""Tests für den lokalen Offline-Rezeptkatalog (`recipes_catalog.db`), Deduplizierung & Importer."""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from db import recipe_catalog_repo  # noqa: E402
from scripts import import_recipe_catalog  # noqa: E402


def test_dedup_clusters_same_dish_picks_higher_quality_and_keeps_vegan_variant(tmp_path: Path) -> None:
    db_path = tmp_path / "recipes_catalog.db"
    raw = [
        {
            "title": "Omas schnelle Bratkartoffeln mit Spiegelei",
            "ingredients": ["etwas Kartoffeln", "Zwiebel", "Ei"],
            "steps": ["Alles kurz anbraten."],
            "language": "de",
        },
        {
            "title": "Klassische Bratkartoffeln mit Spiegelei",
            "source_url": "https://www.chefkoch.de/rezepte/123456/Bratkartoffeln-mit-Spiegelei.html",
            "ingredients": ["450 g Kartoffeln", "1 Stk. Zwiebeln", "2 Stk. Eier", "2 EL Speiseöl"],
            "steps": [
                "Kartoffelscheiben gründlich trocken tupfen, damit sie kross braten.",
                "Pfanne vorheizen und Kartoffeln einlagig 5 Minuten ungestört goldbraun anbraten.",
                "Erst danach Zwiebeln zugeben und glasig anschwitzen.",
                "Mit Salz abschmecken und Spiegeleier sanft stocken lassen.",
            ],
            "total_minutes": 25,
            "rating": 4.8,
            "rating_count": 120,
            "language": "de",
        },
        {
            "title": "Vegane Bratkartoffeln mit Tofu",
            "ingredients": ["450 g Kartoffeln", "1 Stk. Zwiebeln", "200 g Räuchertofu"],
            "steps": [
                "Kartoffeln und Tofu trocken tupfen und goldbraun anbraten.",
                "Zwiebeln zugeben und 3 Minuten mitschwenken.",
            ],
            "total_minutes": 25,
            "language": "de",
            "diet_tags": ["Vegan"],
        },
    ]

    result = recipe_catalog_repo.upsert_recipes_bulk(raw, source_name="test", db_path=db_path)
    assert result["imported"] == 3
    assert result["clusterCount"] == 2  # Classic + vegan stay separate!

    search_canonical = recipe_catalog_repo.search_catalog(
        query="Bratkartoffeln", only_canonical=True, db_path=db_path
    )
    assert len(search_canonical["items"]) == 2

    classic = next(item for item in search_canonical["items"] if "vegan" not in item["variantTags"])
    assert classic["title"] == "Klassische Bratkartoffeln mit Spiegelei"
    assert classic["variantCount"] == 1
    assert "anbraten" in classic["techniqueTags"]
    assert "trockentupfen" in classic["techniqueTags"]

    bundle = recipe_catalog_repo.get_recipe_with_variants(classic["id"], db_path=db_path)
    assert bundle is not None
    assert len(bundle["variants"]) == 2


def test_pantry_overlap_ranking_and_fake_search_url_blocked(tmp_path: Path) -> None:
    db_path = tmp_path / "recipes_catalog.db"
    raw = [
        {
            "title": "Spinat Kichererbsen Pfanne",
            "source_url": "https://www.chefkoch.de/rs/s0/spinat+kichererbsen/Rezepte.html",
            "ingredients": ["100 g Babyspinat", "240 g Kichererbsen", "2 Zehen Knoblauch"],
            "steps": ["Knoblauch anschwitzen, Kichererbsen kurz anrösten, Spinat unterheben."],
            "total_minutes": 15,
        },
        {
            "title": "Lachsfilet mit Brokkoli",
            "source_url": "https://www.eatsmarter.de/rezepte/lachsfilet-brokkoli",
            "ingredients": ["300 g Lachsfilet", "300 g Brokkoli", "1 Stk. Zitrone"],
            "steps": ["Lachs trocken tupfen und auf der Haut kross anbraten, Brokkoli dünsten."],
            "total_minutes": 20,
        },
    ]
    recipe_catalog_repo.upsert_recipes_bulk(raw, source_name="test", db_path=db_path)

    res = recipe_catalog_repo.search_catalog(
        pantry_items=["Babyspinat", "Kichererbsen", "Knoblauch"],
        only_canonical=True,
        db_path=db_path,
    )
    assert res["items"][0]["title"] == "Spinat Kichererbsen Pfanne"
    assert res["items"][0]["sourceUrl"] == ""  # Search URL stripped automatically!
    assert res["items"][0]["pantryMatchCount"] == 3
    assert res["items"][0]["missingCoreCount"] == 0
    assert res["items"][1]["sourceUrl"] == "https://www.eatsmarter.de/rezepte/lachsfilet-brokkoli"


def test_cli_importer_kaggle_de_and_stats(tmp_path: Path) -> None:
    dump_file = tmp_path / "recipes.json"
    db_path = tmp_path / "recipes_catalog.db"
    dump_file.write_text(
        json.dumps(
            [
                {
                    "Name": "Spaghetti Aglio e Olio",
                    "Url": "https://www.chefkoch.de/rezepte/99999/Spaghetti-Aglio-e-Olio.html",
                    "Ingredients": ["250 g Spaghetti", "3 Zehen Knoblauch", "4 EL Olivenöl"],
                    "Instructions": "Spaghetti al dente kochen.\nKnoblauch in Olivenöl sanft anschwitzen.\nPasta mit etwas Kochwasser emulgieren.",
                }
            ]
        ),
        encoding="utf-8",
    )

    rc = import_recipe_catalog.main(
        ["--format", "kaggle_de", "--file", str(dump_file), "--db", str(db_path)]
    )
    assert rc == 0

    stats = recipe_catalog_repo.get_catalog_stats(db_path)
    assert stats["totalRecipes"] == 1
    assert stats["canonicalCount"] == 1
    assert stats["sources"]["kaggle_chefkoch"] == 1
    assert stats["sizeBytes"] > 0
