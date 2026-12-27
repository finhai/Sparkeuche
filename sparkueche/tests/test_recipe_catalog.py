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
    assert stats["categories"]["cooking"] == 1
    assert stats["sizeBytes"] > 0


def test_legacy_db_migration_and_baking_category_filter(tmp_path: Path) -> None:
    import sqlite3

    db_path = tmp_path / "legacy_recipes_catalog.db"
    # Simuliere die bestehende Server-DB vor dem `category`-Update
    conn = sqlite3.connect(str(db_path))
    conn.execute(
        """
        CREATE TABLE recipes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            source_name TEXT NOT NULL DEFAULT 'wikibooks_de',
            source_url TEXT NOT NULL DEFAULT '',
            source_domain TEXT NOT NULL DEFAULT '',
            language TEXT NOT NULL DEFAULT 'de',
            content_hash TEXT NOT NULL UNIQUE,
            cluster_key TEXT NOT NULL DEFAULT '',
            title TEXT NOT NULL,
            normalized_title TEXT NOT NULL DEFAULT '',
            summary TEXT NOT NULL DEFAULT '',
            short_instructions TEXT NOT NULL DEFAULT '',
            ingredients_json TEXT NOT NULL DEFAULT '[]',
            core_ingredients_json TEXT NOT NULL DEFAULT '[]',
            steps_json TEXT NOT NULL DEFAULT '[]',
            variant_tags_json TEXT NOT NULL DEFAULT '[]',
            technique_tags_json TEXT NOT NULL DEFAULT '[]',
            meal_types_json TEXT NOT NULL DEFAULT '[]',
            diet_tags_json TEXT NOT NULL DEFAULT '[]',
            allergens_json TEXT NOT NULL DEFAULT '[]',
            equipment_json TEXT NOT NULL DEFAULT '[]',
            season_tags_json TEXT NOT NULL DEFAULT '[]',
            nutrition_json TEXT NOT NULL DEFAULT '{}',
            cuisine TEXT NOT NULL DEFAULT '',
            difficulty TEXT NOT NULL DEFAULT 'einfach',
            prep_minutes INTEGER NOT NULL DEFAULT 0,
            cook_minutes INTEGER NOT NULL DEFAULT 0,
            total_minutes INTEGER NOT NULL DEFAULT 0,
            servings INTEGER NOT NULL DEFAULT 2,
            estimated_cost_tier TEXT NOT NULL DEFAULT 'normal',
            rating REAL NOT NULL DEFAULT 0.0,
            rating_count INTEGER NOT NULL DEFAULT 0,
            requires_multi_day_prep INTEGER NOT NULL DEFAULT 0,
            prep_lead_days INTEGER NOT NULL DEFAULT 0,
            notes TEXT NOT NULL DEFAULT '',
            quality_score REAL NOT NULL DEFAULT 0.0,
            is_canonical INTEGER NOT NULL DEFAULT 1,
            imported_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
        )
        """
    )
    conn.execute(
        """
        INSERT INTO recipes (content_hash, title, cluster_key, source_url, core_ingredients_json)
        VALUES (?, ?, ?, ?, ?)
        """,
        ("abc123", "Omas Apfelkuchen mit Streuseln", "apfelkuchen-streuseln", "https://de.wikibooks.org/wiki/Kochbuch/Apfelkuchen", '["äpfel","mehl","butter","zucker"]'),
    )
    conn.commit()
    conn.close()

    # Migration ergänzt Spalte & klassifiziert Bestand ohne Datenverlust
    recipe_catalog_repo.init_recipe_catalog_db(db_path)
    recipe_catalog_repo.upsert_recipes_bulk(
        [
            {
                "title": "Sauerteigbrot aus Dinkelmehl",
                "ingredients": ["500 g Dinkelmehl", "100 g Sauerteig", "350 ml Wasser", "10 g Salz"],
                "steps": ["Teig falten und über Nacht kalt gehen lassen.", "Im heißen Topf 45 Minuten backen."],
            },
            {
                "title": "Herzhafter Zwiebelkuchen",
                "ingredients": ["500 g Zwiebeln", "200 g Schmand", "200 g Mehl"],
                "steps": ["Zwiebeln glasig anschwitzen und auf dem Teig bei 190 °C backen."],
            },
            {
                "title": "Klassisches Tiramisu",
                "ingredients": ["250 g Mascarpone", "200 g Löffelbiskuits", "100 ml Espresso"],
                "steps": ["Mascarpone cremig rühren, schichten und kühl stellen."],
            },
            {
                "title": "Overnight Oats mit Beeren",
                "ingredients": ["60 g Haferflocken", "150 ml Hafermilch", "80 g Beeren"],
                "steps": ["Alles verrühren und über Nacht kalt stellen."],
            },
        ],
        source_name="test_multi",
        db_path=db_path,
    )

    stats = recipe_catalog_repo.get_catalog_stats(db_path)
    assert stats["totalRecipes"] == 5
    assert stats["categories"]["baking"] == 1
    assert stats["categories"]["bread"] == 1
    assert stats["categories"]["cooking"] == 1  # Zwiebelkuchen stays cooking!
    assert stats["categories"]["dessert"] == 1
    assert stats["categories"]["breakfast"] == 1

    baking_only = recipe_catalog_repo.search_catalog(category="baking", db_path=db_path)
    assert [i["title"] for i in baking_only["items"]] == ["Omas Apfelkuchen mit Streuseln"]


def test_openrecipes_enwikibooks_jsonld_and_sitemap(tmp_path: Path) -> None:
    import gzip

    from scripts import fetch_recipe_sources

    # 1) openrecipes (.json.gz) überspringt Einträge ohne Schritte
    gz_path = tmp_path / "recipeitems.json.gz"
    lines = [
        json.dumps({"name": "Ohne Schritte", "ingredients": "1 egg\n1 cup flour"}),
        json.dumps(
            {
                "name": "Classic Chocolate Chip Cookies",
                "ingredients": "200 g flour\n100 g butter\n1 tsp baking powder\n100 g chocolate chips",
                "recipeInstructions": "Mix butter and dough.\nBake at 180 C for 12 minutes.",
                "url": "https://www.einfachbacken.de/rezepte/chocolate-chip-cookies",
            }
        ),
    ]
    with gzip.open(gz_path, "wt", encoding="utf-8") as fh:
        fh.write("\n".join(lines))
    parsed_or = list(import_recipe_catalog.iter_openrecipes(gz_path))
    assert len(parsed_or) == 1
    assert parsed_or[0]["title"] == "Classic Chocolate Chip Cookies"

    # 2) Wikibooks EN Cookbook parser
    en_rec = import_recipe_catalog._parse_wikibooks_en_page(
        "Cookbook:Apple Pie",
        "== Ingredients ==\n* 6 apples\n* 2 cups flour\n== Procedure ==\nSlice apples and bake in crust for 45 minutes.\n[[Category:Baking]]",
    )
    assert en_rec is not None
    assert en_rec["source_name"] == "wikibooks_en"
    assert en_rec["language"] == "en"
    assert "Baking" in en_rec["tags"]

    # 3) Schema.org JSON-LD @graph + HowToSection + HTML entity unescape
    sample_html = """
    <html><head>
    <script type="application/ld+json">
    {"@context":"https://schema.org","@graph":[{"@type":"WebPage","name":"x"},{"@type":"Recipe","name":"Zitronenkuchen &amp; Guss","recipeCategory":"Backen","recipeIngredient":["250 g Mehl","1 Pck. Backpulver","200 g Zucker"],"recipeInstructions":[{"@type":"HowToSection","name":"Teig","itemListElement":[{"@type":"HowToStep","text":"Ofen auf 180 &deg;C vorheizen."},{"@type":"HowToStep","text":"Teig glatt rühren und 45 Minuten backen."}]}],"totalTime":"PT1H"}]}
    </script></head></html>
    """
    extracted = import_recipe_catalog.extract_json_ld_recipes_from_html(
        sample_html,
        page_url="https://www.einfachbacken.de/rezepte/zitronenkuchen",
        source_name="einfachbacken_de",
    )
    assert len(extracted) == 1
    assert extracted[0]["title"] == "Zitronenkuchen & Guss"
    assert extracted[0]["total_minutes"] == 60
    assert len(extracted[0]["steps"]) == 2

    # 4) Sitemap-Index & URL-Parsing
    idx_xml = b'<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>https://example.org/recipes.xml</loc></sitemap></sitemapindex>'
    subs, pages = fetch_recipe_sources.parse_sitemap_xml(idx_xml)
    assert subs == ["https://example.org/recipes.xml"]
    assert pages == []

    url_xml = b'<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://www.einfachbacken.de/rezepte/apfelkuchen</loc></url></urlset>'
    subs2, pages2 = fetch_recipe_sources.parse_sitemap_xml(url_xml)
    assert subs2 == []
    assert pages2 == ["https://www.einfachbacken.de/rezepte/apfelkuchen"]


def test_classify_category_avoids_substring_false_positives() -> None:
    cases = [
        ("Klassische Bratkartoffeln mit Spiegelei", "cooking"),
        ("Käseplatte mit Trauben", "cooking"),
        ("Saftiges Ofengemüse", "cooking"),
        ("Gestartete Tomatensuppe", "cooking"),
        ("Buddha Bowl mit Tofu", "cooking"),
        ("Zwiebelkuchen", "cooking"),
        ("Herzhafte Zucchini-Käse-Muffins", "baking"),
        ("Veganer Ölkuchen", "baking"),
        ("Veganer Schokoladenkuchen", "baking"),
        ("Apfeltarte", "baking"),
        ("Apfeltorte", "baking"),
        ("Klassisches Tiramisu", "dessert"),
        ("Mango Lassi", "drink"),
        ("Matcha Latte", "drink"),
        ("Erdbeerbowle", "drink"),
        ("Apfelschorle", "drink"),
    ]
    for title, expected in cases:
        assert recipe_catalog_repo.classify_recipe_category(title) == expected, title


def test_infer_diet_tags_and_legacy_backfill_pagination(tmp_path: Path) -> None:
    import sqlite3

    # 1) Direkte Regelprüfung (inkl. pflanzlicher Begriffe & Fleisch-/Fisch-Abgrenzung)
    vegan_cases = [
        ("Spaghetti Napoli", ["400 g Spaghetti", "400 g passierte Tomaten", "1 Zwiebel", "2 EL Olivenöl"]),
        ("Gemüsecurry mit Kokosmilch", ["400 ml Kokosmilch", "200 g Brokkoli", "1 EL Currypaste", "200 ml Gemüsebrühe"]),
        ("Räuchertofu-Pfanne", ["200 g Räuchertofu", "2 EL Sojasauce", "1 Paprika", "1 EL Margarine"]),
        ("Erdnuss-Nudeln", ["200 g Nudeln", "3 EL Erdnussbutter", "100 ml Hafermilch"]),
    ]
    for title, ings in vegan_cases:
        parsed = [recipe_catalog_repo.parse_ingredient_line(x) for x in ings]
        tags = recipe_catalog_repo.infer_diet_tags(title, parsed)
        assert "Vegetarisch" in tags and "Vegan" in tags, (title, tags)

    veg_only_cases = [
        ("Käsespätzle", ["400 g Spätzle", "150 g Bergkäse", "1 Zwiebel", "20 g Butter"]),
        ("Rührei mit Schnittlauch", ["3 Eier", "2 EL Milch", "1 Bund Schnittlauch"]),
        ("Kartoffelsalat klassisch", ["500 g Kartoffeln", "100 g Mayonnaise", "1 Zwiebel"]),
    ]
    for title, ings in veg_only_cases:
        parsed = [recipe_catalog_repo.parse_ingredient_line(x) for x in ings]
        tags = recipe_catalog_repo.infer_diet_tags(title, parsed)
        assert "Vegetarisch" in tags and "Vegan" not in tags, (title, tags)

    non_veg_cases = [
        ("Spargel-Kartoffel-Gemüse mit Lamm", ["500 g Spargel", "400 g Kartoffeln", "300 g Lammfilet"]),
        ("Bratkartoffeln mit Speck", ["400 g Kartoffeln", "100 g Speck", "1 Zwiebel"]),
        ("Lachsfilet mit Brokkoli", ["300 g Lachsfilet", "300 g Brokkoli"]),
        ("Hähnchen-Curry", ["300 g Hähnchenbrust", "400 ml Kokosmilch"]),
        ("Tofu und Hähnchen", ["200 g Tofu", "200 g Hähnchen"]),
        ("Asia-Pfanne", ["200 g Nudeln", "2 EL Sojasauce oder Fischsauce"]),
        ("Thunfischsalat", ["1 Dose Thunfisch", "1 Salatkopf"]),
    ]
    for title, ings in non_veg_cases:
        parsed = [recipe_catalog_repo.parse_ingredient_line(x) for x in ings]
        tags = recipe_catalog_repo.infer_diet_tags(title, parsed)
        assert "Vegetarisch" not in tags and "Vegan" not in tags, (title, tags)

    # 2) Legacy-DB ohne diet_tags_json wird beim Init automatisch nachgetaggt & paginiert sauber
    db_path = tmp_path / "legacy_diet_catalog.db"
    recipe_catalog_repo.init_recipe_catalog_db(db_path)
    with sqlite3.connect(str(db_path)) as conn:
        for i in range(6):
            conn.execute(
                """
                INSERT INTO recipes (content_hash, title, cluster_key, category, ingredients_json, core_ingredients_json, steps_json, diet_tags_json, variant_tags_json, is_canonical)
                VALUES (?, ?, ?, 'cooking', ?, ?, '["Kochen"]', '[]', '[]', 1)
                """,
                (
                    f"veg-{i}",
                    f"Tomatennudeln Variante {i}",
                    f"tomatennudeln-{i}",
                    json.dumps([{"name": "Spaghetti", "normalizedName": "spaghetti", "raw": "200 g Spaghetti"}, {"name": "Tomaten", "normalizedName": "tomaten", "raw": "300 g Tomaten"}]),
                    json.dumps(["spaghetti", "tomaten"]),
                ),
            )
        conn.execute(
            """
            INSERT INTO recipes (content_hash, title, cluster_key, category, ingredients_json, core_ingredients_json, steps_json, diet_tags_json, variant_tags_json, is_canonical)
            VALUES ('meat-1', 'Rindergulasch', 'rindergulasch', 'cooking', ?, '["rindfleisch"]', '["Schmoren"]', '[]', '[]', 1)
            """,
            (json.dumps([{"name": "Rindfleisch", "normalizedName": "rindfleisch", "raw": "500 g Rindfleisch"}]),),
        )
        # Erzwinge erneute Migration
        conn.execute("DELETE FROM catalog_meta WHERE key = 'diet_classifier_version'")
        conn.commit()

    recipe_catalog_repo.init_recipe_catalog_db(db_path)
    page1 = recipe_catalog_repo.search_catalog(diet="vegetarisch", limit=4, offset=0, db_path=db_path)
    page2 = recipe_catalog_repo.search_catalog(diet="vegetarisch", limit=4, offset=4, db_path=db_path)
    assert page1["total"] == 6
    assert len(page1["items"]) == 4
    assert len(page2["items"]) == 2
    assert all("Rindergulasch" != item["title"] for item in page1["items"] + page2["items"])


