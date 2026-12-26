"""Multi-Quellen-Importer für den lokalen Offline-Rezeptkatalog (`data/recipes_catalog.db`).

Unterstützte Formate:
  - kaggle_de:    Kaggle "German Recipes Dataset" (recipes.json, Chefkoch-Crawl)
  - recipenlg:    RecipeNLG CSV (title, ingredients, directions, link, NER)
  - foodcom:      Food.com RAW_recipes.csv (name, minutes, nutrition, tags, steps, ingredients)
  - themealdb:    TheMealDB JSON ({meals: [...]} oder Liste)
  - schema_org:   Generisches Schema.org Recipe JSON, JSONL oder .gz
  - openrecipes:  Open-Recipes JSONL / .json.gz (z. B. jakevdp/open-recipe-data)
  - wikibooks_de: Wikibooks DE Kochbuch XML oder XML.BZ2 Dump
  - wikibooks_en: Wikibooks EN Cookbook XML oder XML.BZ2 Dump

Beispiele (auf dem Server aus ~/Sparkueche):
  .venv/bin/python3 scripts/import_recipe_catalog.py --format kaggle_de --file ~/downloads/recipes.json
  .venv/bin/python3 scripts/import_recipe_catalog.py --format wikibooks_de --file ~/downloads/dewikibooks-latest-pages-articles.xml.bz2
  .venv/bin/python3 scripts/import_recipe_catalog.py --format wikibooks_en --file ~/downloads/enwikibooks-latest-pages-articles.xml.bz2
  .venv/bin/python3 scripts/import_recipe_catalog.py --format openrecipes --file ~/downloads/recipeitems.json.gz
  .venv/bin/python3 scripts/import_recipe_catalog.py --format foodcom --file ~/downloads/RAW_recipes.csv --limit 5000
  .venv/bin/python3 scripts/import_recipe_catalog.py --stats
"""

from __future__ import annotations

import argparse
import ast
import bz2
import csv
import gzip
import html
import json
import re
import sys
import xml.etree.ElementTree as ET
from collections.abc import Iterator
from pathlib import Path
from typing import Any

# Stelle sicher, dass `sparkueche/` im Suchpfad liegt, egal von wo das Skript aufgerufen wird.
_ROOT = Path(__file__).resolve().parent.parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from db.recipe_catalog_repo import (  # noqa: E402
    get_catalog_stats,
    recompute_clusters,
    upsert_recipes_bulk,
)

_ISO_DUR_RE = re.compile(
    r"^P(?:(?P<days>\d+)D)?(?:T(?:(?P<hours>\d+)H)?(?:(?P<minutes>\d+)M)?(?:(?P<seconds>\d+)S)?)?$",
    re.IGNORECASE,
)


def parse_iso_duration_minutes(raw: Any) -> int:
    if raw is None:
        return 0
    if isinstance(raw, (int, float)):
        return max(0, min(1440, int(raw)))
    text = str(raw).strip()
    m = _ISO_DUR_RE.match(text)
    if not m:
        return 0
    total = (
        int(m.group("days") or 0) * 1440
        + int(m.group("hours") or 0) * 60
        + int(m.group("minutes") or 0)
        + (1 if int(m.group("seconds") or 0) >= 30 else 0)
    )
    return max(0, min(1440, total))


def _parse_python_or_json_list(raw: Any) -> list[str]:
    if isinstance(raw, list):
        return [str(x).strip() for x in raw if str(x).strip()]
    text = str(raw or "").strip()
    if not text:
        return []
    for parser in (json.loads, ast.literal_eval):
        try:
            parsed = parser(text)
            if isinstance(parsed, list):
                return [str(x).strip() for x in parsed if str(x).strip()]
        except Exception:
            continue
    return [line.strip() for line in text.splitlines() if line.strip()]


def iter_kaggle_de(file_path: Path) -> Iterator[dict[str, Any]]:
    data = json.loads(file_path.read_text(encoding="utf-8", errors="replace"))
    rows = data if isinstance(data, list) else data.get("recipes", [])
    for row in rows:
        if not isinstance(row, dict):
            continue
        yield {
            "source_name": "kaggle_chefkoch",
            "language": "de",
            "title": row.get("Name") or row.get("name") or row.get("title") or "",
            "source_url": row.get("Url") or row.get("url") or "",
            "ingredients": _parse_python_or_json_list(row.get("Ingredients") or row.get("ingredients")),
            "steps": row.get("Instructions") or row.get("instructions") or [],
            "prep_minutes": int(row.get("prep_minutes") or 0),
            "servings": int(row.get("servings") or 2),
        }


def iter_recipenlg(file_path: Path) -> Iterator[dict[str, Any]]:
    with file_path.open("r", encoding="utf-8", errors="replace", newline="") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            raw_link = str(row.get("link") or "").strip()
            if raw_link and not raw_link.startswith(("http://", "https://")):
                raw_link = f"https://{raw_link}"
            yield {
                "source_name": "recipenlg",
                "language": "en",
                "title": row.get("title") or "",
                "source_url": raw_link,
                "ingredients": _parse_python_or_json_list(row.get("ingredients")),
                "steps": _parse_python_or_json_list(row.get("directions")),
            }


def iter_foodcom(file_path: Path) -> Iterator[dict[str, Any]]:
    with file_path.open("r", encoding="utf-8", errors="replace", newline="") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            minutes = 0
            try:
                minutes = max(0, min(1440, int(float(row.get("minutes") or 0))))
            except ValueError:
                minutes = 0
            nutrition: dict[str, Any] = {}
            nut_raw = _parse_python_or_json_list(row.get("nutrition"))
            if len(nut_raw) >= 5:
                try:
                    nutrition = {
                        "kcal": round(float(nut_raw[0])),
                        "fatPct": round(float(nut_raw[1])),
                        "sugarPct": round(float(nut_raw[2])),
                        "proteinPct": round(float(nut_raw[4])),
                    }
                except ValueError:
                    nutrition = {}
            yield {
                "source_name": "foodcom",
                "language": "en",
                "title": row.get("name") or "",
                "summary": row.get("description") or "",
                "ingredients": _parse_python_or_json_list(row.get("ingredients")),
                "steps": _parse_python_or_json_list(row.get("steps")),
                "tags": _parse_python_or_json_list(row.get("tags")),
                "total_minutes": minutes,
                "nutrition": nutrition,
            }


def iter_themealdb(file_path: Path) -> Iterator[dict[str, Any]]:
    data = json.loads(file_path.read_text(encoding="utf-8", errors="replace"))
    meals = data.get("meals", []) if isinstance(data, dict) else (data if isinstance(data, list) else [])
    for meal in meals:
        if not isinstance(meal, dict):
            continue
        ings: list[str] = []
        for idx in range(1, 21):
            ing = str(meal.get(f"strIngredient{idx}") or "").strip()
            meas = str(meal.get(f"strMeasure{idx}") or "").strip()
            if ing:
                ings.append(f"{meas} {ing}".strip())
        tags = [t.strip() for t in str(meal.get("strTags") or "").split(",") if t.strip()]
        cat = str(meal.get("strCategory") or "").strip()
        if cat:
            tags.append(cat)
        yield {
            "source_name": "themealdb",
            "language": "en",
            "title": meal.get("strMeal") or "",
            "source_url": meal.get("strSource") or "",
            "cuisine": meal.get("strArea") or "",
            "tags": tags,
            "ingredients": ings,
            "steps": meal.get("strInstructions") or "",
        }


def _open_text_auto(file_path: Path) -> Any:
    suffix = file_path.suffix.lower()
    if suffix == ".bz2":
        return bz2.open(file_path, "rt", encoding="utf-8", errors="replace")
    if suffix == ".gz":
        return gzip.open(file_path, "rt", encoding="utf-8", errors="replace")
    return file_path.open("r", encoding="utf-8", errors="replace")


def iter_schema_org(file_path: Path) -> Iterator[dict[str, Any]]:
    name_low = file_path.name.lower()
    is_jsonl = name_low.endswith((".jsonl", ".jsonl.gz"))
    with _open_text_auto(file_path) as fh:
        if is_jsonl:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                try:
                    obj = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if isinstance(obj, dict):
                    yield _map_schema_org_obj(obj)
            return
        data = json.load(fh)
    rows = data if isinstance(data, list) else [data]
    for obj in rows:
        if isinstance(obj, dict):
            yield _map_schema_org_obj(obj)


def iter_openrecipes(file_path: Path) -> Iterator[dict[str, Any]]:
    """Liest Open-Recipes JSONL(.gz)-Dumps (z. B. jakevdp/open-recipe-data)."""
    with _open_text_auto(file_path) as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
            except json.JSONDecodeError:
                continue
            if not isinstance(obj, dict):
                continue
            raw_ings = obj.get("ingredients") or obj.get("recipeIngredient") or []
            if isinstance(raw_ings, str):
                ingredients = [ln.strip() for ln in raw_ings.splitlines() if ln.strip()]
            else:
                ingredients = _parse_python_or_json_list(raw_ings)
            steps = obj.get("recipeInstructions") or obj.get("instructions") or obj.get("steps") or []
            # Nur Einträge mit echten Zubereitungsschritten übernehmen
            if not steps:
                continue
            mapped = _map_schema_org_obj(
                {
                    **obj,
                    "recipeIngredient": ingredients,
                    "recipeInstructions": steps,
                    "sourceName": obj.get("sourceName") or obj.get("source") or "open_recipe_data",
                    "inLanguage": obj.get("inLanguage") or obj.get("language") or "en",
                }
            )
            yield mapped


def _flatten_schema_steps(raw_steps: Any) -> list[str]:
    if isinstance(raw_steps, str):
        cleaned = html.unescape(re.sub(r"<[^>]+>", " ", raw_steps)).strip()
        return [s.strip() for s in re.split(r"\n+|(?<=[.!?])\s+(?=[A-ZÄÖÜ])", cleaned) if len(s.strip()) >= 8]
    if not isinstance(raw_steps, list):
        return []
    out: list[str] = []
    for item in raw_steps:
        if isinstance(item, str):
            txt = html.unescape(re.sub(r"<[^>]+>", " ", item)).strip()
            if txt:
                out.append(txt)
        elif isinstance(item, dict):
            item_type = str(item.get("@type") or "").lower()
            if "howtosection" in item_type and isinstance(item.get("itemListElement"), list):
                out.extend(_flatten_schema_steps(item["itemListElement"]))
                continue
            txt = str(item.get("text") or item.get("name") or "").strip()
            txt = html.unescape(re.sub(r"<[^>]+>", " ", txt)).strip()
            if txt:
                out.append(txt)
    return out


def _as_tag_list(raw: Any) -> list[str]:
    if isinstance(raw, list):
        return [str(x).strip() for x in raw if str(x).strip()]
    if isinstance(raw, str):
        return [part.strip() for part in re.split(r"[,;|]", raw) if part.strip()]
    return []


def _map_schema_org_obj(obj: dict[str, Any], *, default_source: str = "schema_org", page_url: str = "") -> dict[str, Any]:
    raw_steps = obj.get("recipeInstructions") or obj.get("steps") or []
    steps = _flatten_schema_steps(raw_steps)
    prep_m = parse_iso_duration_minutes(obj.get("prepTime")) or int(obj.get("prepMinutes") or 0)
    cook_m = parse_iso_duration_minutes(obj.get("cookTime")) or int(obj.get("cookMinutes") or 0)
    total_m = parse_iso_duration_minutes(obj.get("totalTime")) or (prep_m + cook_m)
    agg = obj.get("aggregateRating") if isinstance(obj.get("aggregateRating"), dict) else {}
    try:
        rating = float(agg.get("ratingValue") or obj.get("rating") or 0.0)
    except (TypeError, ValueError):
        rating = 0.0
    try:
        rating_cnt = int(float(agg.get("ratingCount") or agg.get("reviewCount") or obj.get("ratingCount") or 0))
    except (TypeError, ValueError):
        rating_cnt = 0
    cuisine_raw = obj.get("recipeCuisine") or obj.get("cuisine") or ""
    cuisine = cuisine_raw[0] if isinstance(cuisine_raw, list) and cuisine_raw else str(cuisine_raw)
    yield_raw = obj.get("recipeYield") or obj.get("servings") or 2
    if isinstance(yield_raw, list):
        yield_raw = yield_raw[0] if yield_raw else 2
    servings = 2
    m_srv = re.search(r"(\d+)", str(yield_raw))
    if m_srv:
        servings = max(1, min(24, int(m_srv.group(1))))

    raw_ings = obj.get("recipeIngredient") or obj.get("ingredients") or []
    if isinstance(raw_ings, str):
        ingredients = [html.unescape(ln.strip()) for ln in raw_ings.splitlines() if ln.strip()]
    else:
        ingredients = [html.unescape(str(x).strip()) for x in raw_ings if str(x).strip()]

    tags = (
        _as_tag_list(obj.get("tags"))
        + _as_tag_list(obj.get("recipeCategory"))
        + _as_tag_list(obj.get("keywords"))
    )
    diet_tags = _as_tag_list(obj.get("dietTags")) + [
        str(x).rsplit("/", 1)[-1] for x in _as_tag_list(obj.get("suitableForDiet"))
    ]
    raw_url = str(obj.get("url") or obj.get("sourceUrl") or page_url or "").strip()
    if raw_url.startswith("#") or not raw_url.startswith(("http://", "https://")):
        raw_url = page_url

    title = html.unescape(str(obj.get("name") or obj.get("title") or "").strip())
    summary = html.unescape(re.sub(r"<[^>]+>", " ", str(obj.get("description") or obj.get("summary") or "")).strip())
    return {
        "source_name": str(obj.get("sourceName") or default_source),
        "language": str(obj.get("inLanguage") or obj.get("language") or "de")[:2].lower(),
        "title": title,
        "summary": summary,
        "source_url": raw_url,
        "cuisine": html.unescape(cuisine),
        "ingredients": ingredients,
        "steps": steps,
        "tags": tags,
        "prep_minutes": prep_m,
        "cook_minutes": cook_m,
        "total_minutes": total_m,
        "servings": servings,
        "rating": rating,
        "rating_count": rating_cnt,
        "diet_tags": diet_tags,
        "meal_types": _as_tag_list(obj.get("mealTypes")) + _as_tag_list(obj.get("recipeCategory")),
        "equipment": _as_tag_list(obj.get("requiredEquipment")),
    }


_LD_JSON_RE = re.compile(
    r"""<script[^>]+type=["']application/ld\+json["'][^>]*>(.*?)</script>""",
    re.DOTALL | re.IGNORECASE,
)


def _is_recipe_ld_type(node: dict[str, Any]) -> bool:
    t = node.get("@type")
    if isinstance(t, str):
        return t.strip().lower() == "recipe"
    if isinstance(t, list):
        return any(str(x).strip().lower() == "recipe" for x in t)
    return False


def _find_recipe_nodes(payload: Any) -> list[dict[str, Any]]:
    found: list[dict[str, Any]] = []
    if isinstance(payload, list):
        for item in payload:
            found.extend(_find_recipe_nodes(item))
    elif isinstance(payload, dict):
        if _is_recipe_ld_type(payload):
            found.append(payload)
        if "@graph" in payload:
            found.extend(_find_recipe_nodes(payload["@graph"]))
        if "mainEntity" in payload and isinstance(payload["mainEntity"], (dict, list)):
            found.extend(_find_recipe_nodes(payload["mainEntity"]))
    return found


def extract_json_ld_recipes_from_html(
    html_text: str,
    *,
    page_url: str,
    source_name: str,
    language: str = "de",
) -> list[dict[str, Any]]:
    """Extrahiert alle Schema.org Recipe JSON-LD-Objekte aus einer HTML-Seite."""
    recipes: list[dict[str, Any]] = []
    for match in _LD_JSON_RE.finditer(html_text or ""):
        blob = html.unescape(match.group(1)).strip()
        if not blob:
            continue
        try:
            payload = json.loads(blob)
        except json.JSONDecodeError:
            continue
        for node in _find_recipe_nodes(payload):
            mapped = _map_schema_org_obj(node, default_source=source_name, page_url=page_url)
            if not node.get("inLanguage"):
                mapped["language"] = language
            if mapped["title"] and mapped["ingredients"] and mapped["steps"]:
                recipes.append(mapped)
    return recipes


def _strip_wiki_markup(text: str) -> str:
    text = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]+)\]\]", r"\1", text)
    text = re.sub(r"'{2,}", "", text)
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _parse_wikibooks_page(title: str, wikitext: str) -> dict[str, Any] | None:
    if not title.startswith("Kochbuch/") or ":" in title:
        return None
    recipe_title = title.split("/", 1)[1].strip()
    if not recipe_title or recipe_title.lower().startswith(("kategorie", "zutaten", "begriffe", "grundlage")):
        return None

    ing_match = re.search(
        r"==+\s*Zutaten[^=]*==+\s*(.*?)(?=\n==+\s*[A-ZÄÖÜ]|\Z)",
        wikitext,
        re.DOTALL | re.IGNORECASE,
    )
    step_match = re.search(
        r"==+\s*Zubereitung[^=]*==+\s*(.*?)(?=\n==+\s*[A-ZÄÖÜ]|\Z)",
        wikitext,
        re.DOTALL | re.IGNORECASE,
    )
    if not ing_match or not step_match:
        return None

    ingredients = [
        _strip_wiki_markup(line.lstrip("*#:; ").strip())
        for line in ing_match.group(1).splitlines()
        if line.strip().startswith(("*", "#"))
    ]
    ingredients = [i for i in ingredients if len(i) >= 2]

    steps = [
        _strip_wiki_markup(line.lstrip("*#:; ").strip())
        for line in step_match.group(1).splitlines()
        if line.strip() and not line.strip().startswith(("[[Kategorie:", "{{"))
    ]
    steps = [s for s in steps if len(s) >= 10]
    if not ingredients or not steps:
        return None

    wiki_slug = recipe_title.replace(" ", "_")
    return {
        "source_name": "wikibooks_de",
        "language": "de",
        "title": recipe_title,
        "source_url": f"https://de.wikibooks.org/wiki/Kochbuch/{wiki_slug}",
        "ingredients": ingredients,
        "steps": steps,
    }


def iter_wikibooks_de(file_path: Path) -> Iterator[dict[str, Any]]:
    opener = bz2.open if file_path.suffix.lower() == ".bz2" else open
    with opener(file_path, "rt", encoding="utf-8", errors="replace") as fh:
        for _event, elem in ET.iterparse(fh, events=("end",)):
            if not elem.tag.endswith("page"):
                continue
            title_el = next((c for c in elem if c.tag.endswith("title")), None)
            rev_el = next((c for c in elem if c.tag.endswith("revision")), None)
            text_el = next((c for c in rev_el if c.tag.endswith("text")), None) if rev_el is not None else None
            if title_el is not None and text_el is not None and title_el.text and text_el.text:
                parsed = _parse_wikibooks_page(title_el.text.strip(), text_el.text)
                if parsed:
                    yield parsed
            elem.clear()


def _parse_wikibooks_en_page(title: str, wikitext: str) -> dict[str, Any] | None:
    if not title.startswith("Cookbook:"):
        return None
    recipe_title = title.split(":", 1)[1].strip()
    if not recipe_title or "/" in recipe_title:
        return None
    low = recipe_title.lower()
    if low.startswith(("category", "table of contents", "ingredients", "glossary", "template", "equipment", "list of")):
        return None

    ing_match = re.search(
        r"==+\s*Ingredients[^=]*==+\s*(.*?)(?=\n==+\s*[A-Z]|\Z)",
        wikitext,
        re.DOTALL | re.IGNORECASE,
    )
    step_match = re.search(
        r"==+\s*(?:Procedure|Directions|Method|Preparation|Instructions)[^=]*==+\s*(.*?)(?=\n==+\s*[A-Z]|\Z)",
        wikitext,
        re.DOTALL | re.IGNORECASE,
    )
    if not ing_match or not step_match:
        return None

    ingredients = [
        _strip_wiki_markup(line.lstrip("*#:; ").strip())
        for line in ing_match.group(1).splitlines()
        if line.strip().startswith(("*", "#"))
    ]
    ingredients = [i for i in ingredients if len(i) >= 2]

    steps = [
        _strip_wiki_markup(line.lstrip("*#:; ").strip())
        for line in step_match.group(1).splitlines()
        if line.strip() and not line.strip().startswith(("[[Category:", "{{", "|", "|}"))
    ]
    steps = [s for s in steps if len(s) >= 10]
    if not ingredients or not steps:
        return None

    categories = re.findall(r"\[\[Category:([^|\]]+)", wikitext, re.IGNORECASE)
    tags = [c.strip() for c in categories if c.strip()][:12]
    wiki_slug = recipe_title.replace(" ", "_")
    return {
        "source_name": "wikibooks_en",
        "language": "en",
        "title": recipe_title,
        "source_url": f"https://en.wikibooks.org/wiki/Cookbook:{wiki_slug}",
        "ingredients": ingredients,
        "steps": steps,
        "tags": tags,
    }


def iter_wikibooks_en(file_path: Path) -> Iterator[dict[str, Any]]:
    opener = bz2.open if file_path.suffix.lower() == ".bz2" else open
    with opener(file_path, "rt", encoding="utf-8", errors="replace") as fh:
        for _event, elem in ET.iterparse(fh, events=("end",)):
            if not elem.tag.endswith("page"):
                continue
            title_el = next((c for c in elem if c.tag.endswith("title")), None)
            rev_el = next((c for c in elem if c.tag.endswith("revision")), None)
            text_el = next((c for c in rev_el if c.tag.endswith("text")), None) if rev_el is not None else None
            if title_el is not None and text_el is not None and title_el.text and text_el.text:
                parsed = _parse_wikibooks_en_page(title_el.text.strip(), text_el.text)
                if parsed:
                    yield parsed
            elem.clear()


_PARSERS = {
    "kaggle_de": iter_kaggle_de,
    "recipenlg": iter_recipenlg,
    "foodcom": iter_foodcom,
    "themealdb": iter_themealdb,
    "schema_org": iter_schema_org,
    "openrecipes": iter_openrecipes,
    "wikibooks_de": iter_wikibooks_de,
    "wikibooks_en": iter_wikibooks_en,
}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Importiert offene Rezept-Datenbanken in data/recipes_catalog.db.")
    parser.add_argument("--format", choices=sorted(_PARSERS.keys()), help="Quellformat des Rezept-Dumps.")
    parser.add_argument("--file", type=Path, help="Pfad zur JSON-/CSV-/JSONL-/XML(.bz2)-Datei.")
    parser.add_argument("--db", type=Path, default=None, help="Optionaler Zielpfad (Standard: data/recipes_catalog.db).")
    parser.add_argument("--limit", type=int, default=0, help="Maximale Anzahl zu lesender Einträge (0 = alle).")
    parser.add_argument("--dry-run", action="store_true", help="Nur zählen & Stichprobe ausgeben, nichts speichern.")
    parser.add_argument("--rebuild-clusters", action="store_true", help="Dubletten-Cluster & kanonische Gewinner neu berechnen.")
    parser.add_argument("--stats", action="store_true", help="Aktuelle Katalog-Statistik ausgeben.")
    args = parser.parse_args(argv)

    if args.stats:
        print(json.dumps(get_catalog_stats(args.db), indent=2, ensure_ascii=False))
        return 0

    if args.rebuild_clusters and not args.file:
        clusters = recompute_clusters(args.db)
        print(json.dumps({"rebuiltClusters": clusters}, indent=2, ensure_ascii=False))
        return 0

    if not args.format or not args.file:
        parser.error("Bitte --format und --file angeben (oder --stats / --rebuild-clusters nutzen).")
    if not args.file.is_file():
        parser.error(f"Datei nicht gefunden: {args.file}")

    def _limited_iter() -> Iterator[dict[str, Any]]:
        count = 0
        for rec in _PARSERS[args.format](args.file):
            yield rec
            count += 1
            if args.limit > 0 and count >= args.limit:
                break

    if args.dry_run:
        items = list(_limited_iter())
        sample_titles = [str(r.get("title") or "") for r in items[:5]]
        print(json.dumps({"dryRun": True, "parsed": len(items), "sampleTitles": sample_titles}, indent=2, ensure_ascii=False))
        return 0

    result = upsert_recipes_bulk(
        _limited_iter(),
        source_name=args.format,
        file_path=str(args.file),
        db_path=args.db,
        recompute_clusters=True,
    )
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
