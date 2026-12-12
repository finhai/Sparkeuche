"""Zentrale Konfiguration und Domänen-Konstanten für SparKüche (100 % lokal)."""

from __future__ import annotations

import json
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
ICON_DIR = DATA_DIR / "ingredient_icons"
PRODUCT_IMAGE_DIR = DATA_DIR / "product_images"
OFFER_IMAGE_DIR = DATA_DIR / "offer_images"
DB_PATH = BASE_DIR / "spar_kueche.db"

DEFAULT_OLLAMA_BASE_URL = "http://127.0.0.1:11434"
DEFAULT_SEARXNG_URL = "http://127.0.0.1:8080"

DEFAULT_RECIPE_MODEL = "ollama/sparkueche-koch"
DEFAULT_VISION_MODEL = "ollama/sparkueche-scanner"
OPTIONAL_EMBED_MODEL = "ollama/nomic-embed-text"

AVAILABLE_MODELS: tuple[str, ...] = (
    "ollama/sparkueche-koch",
    "ollama/sparkueche-scanner",
    "ollama/qwen3:8b",
    "ollama/qwen3-vl:4b-instruct",
    "ollama/qwen3:4b",
)

MODEL_DESCRIPTIONS: dict[str, str] = {
    "ollama/sparkueche-koch": "SparKüche Koch (Rezepte, Wochenplan & JSON-Bereinigung)",
    "ollama/sparkueche-scanner": "SparKüche Scanner (Kassenbons, Produktfotos & Prospekte)",
    "ollama/qwen3:8b": "Qwen3 8B Basis (Planung & Rückfragen)",
    "ollama/qwen3-vl:4b-instruct": "Qwen3-VL 4B Basis (Vision-Fallback)",
    "ollama/qwen3:4b": "Qwen3 4B Kompakt (RAM-schonend)",
}

DEFAULT_POSTAL_CODE = "85635"
DEFAULT_CITY = "Höhenkirchen-Siegertsbrunn"
DEFAULT_NEARBY_AREAS = "Brunnthal, Ottobrunn"
DEFAULT_RADIUS_KM = 10
DEFAULT_REWE_MARKET_ID = "840153"
DEFAULT_LOCATION_HINT = "85635 Höhenkirchen-Siegertsbrunn / Brunnthal (Aldi Süd)"

STORE_CATALOG: tuple[str, ...] = (
    "Penny",
    "Aldi Süd",
    "Aldi Nord",
    "Rewe",
    "Edeka",
    "Lidl",
    "Kaufland",
    "Netto Marken-Discount",
    "Norma",
    "Hit",
    "Alnatura",
    "dm",
    "Rossmann",
    "Müller",
)
DEFAULT_STORES: tuple[str, ...] = (
    "Penny",
    "Aldi Süd",
    "Rewe",
    "Edeka",
    "Lidl",
    "Kaufland",
    "dm",
)
DEFAULT_LAN_SUBNET = "192.168.2.0/24"

OFFER_CATEGORIES: tuple[str, ...] = (
    "Kochen",
    "Snacks & Getränke",
    "Haushalt & Reinigung",
    "Drogerie & Pflege",
    "Küche & Wohnen",
    "Technik, Freizeit & Sonstiges",
)

URGENCY_STATUSES: tuple[str, ...] = (
    "🔴 Kritisch (1-2 Tage)",
    "🟡 Bald (diese Woche)",
    "🟢 Vorrat (haltbar)",
)

INVENTORY_CATEGORIES: tuple[str, ...] = (
    "Frisch & Gemüse",
    "Kühlung (Milch/Fleisch/Tofu)",
    "Asia / Spezial",
    "Trocken & Konserven",
    "Snacks & Süßes",
    "Getränke",
    "Tiefkühl",
    "Backwaren & Sonstiges",
    "Haushalt & Drogerie",
    "Küche & Non-Food",
)

BUDGET_CATEGORIES: tuple[str, ...] = (
    "🍳 Kochen & Grundnahrungsmittel",
    "🍿 Snacks, Süßes & Getränke",
    "🥡 Auswärts / Bäcker / Sonstiges",
    "🧴 Haushalt, Drogerie & Non-Food",
)

DEFAULT_BUDGET_LIMITS: dict[str, float] = {
    "🍳 Kochen & Grundnahrungsmittel": 220.0,
    "🍿 Snacks, Süßes & Getränke": 40.0,
    "🥡 Auswärts / Bäcker / Sonstiges": 40.0,
    "🧴 Haushalt, Drogerie & Non-Food": 50.0,
}

DEFAULT_EQUIPMENT: dict[str, bool] = {
    "Herd/Kochplatten": True,
    "Großer Kochtopf": True,
    "Bratpfanne": True,
    "Scharfes Messer & Schneidebrett": True,
    "Wasserkocher": True,
    "Sieb/Nudelsieb": True,
    "Backofen": False,
    "Mikrowelle": False,
    "Küchenwaage": False,
    "Messbecher": False,
    "Sparschäler/Reibe": False,
    "Pürierstab/Standmixer": False,
    "Wok": False,
    "Reiskocher": False,
    "Heißluftfritteuse (Airfryer)": False,
    "Auflaufform": False,
}

DIET_OPTIONS: tuple[str, ...] = (
    "Alles (ausgewogen & günstig)",
    "Vegetarisch",
    "Vegan",
    "High-Protein / Sport",
)

CUISINE_OPTIONS: tuple[str, ...] = (
    "Deutsch / Hausmannskost",
    "Asiatisch",
    "Mediterran / Italienisch",
    "Schnelle Feierabendküche (< 25 Min)",
    "One-Pot / Pfannengerichte",
    "Meal-Prep geeignet",
)

FILL_LEVEL_TAGS: tuple[str, ...] = (
    "voll",
    "¾ voll",
    "½ voll",
    "¼ voll",
    "kleiner Rest",
)


def get_ollama_base_url() -> str:
    return (os.getenv("OLLAMA_BASE_URL") or DEFAULT_OLLAMA_BASE_URL).strip().rstrip("/")


def get_searxng_url() -> str:
    return (os.getenv("SEARXNG_URL") or DEFAULT_SEARXNG_URL).strip().rstrip("/")


def get_default_recipe_model() -> str:
    raw = os.getenv("SPARKUECHE_RECIPE_MODEL") or os.getenv("OLLAMA_RECIPE_MODEL") or DEFAULT_RECIPE_MODEL
    return ensure_ollama_prefix(raw)


def get_default_vision_model() -> str:
    raw = os.getenv("SPARKUECHE_VISION_MODEL") or os.getenv("OLLAMA_VISION_MODEL") or DEFAULT_VISION_MODEL
    return ensure_ollama_prefix(raw)


def ensure_ollama_prefix(model_name: str) -> str:
    cleaned = (model_name or "").strip()
    if not cleaned:
        return DEFAULT_RECIPE_MODEL
    if not cleaned.startswith("ollama/"):
        cleaned = f"ollama/{cleaned}"
    return cleaned


def strip_ollama_prefix(model_name: str) -> str:
    cleaned = (model_name or "").strip()
    return cleaned[len("ollama/") :] if cleaned.startswith("ollama/") else cleaned


def get_configured_stores() -> tuple[str, ...]:
    raw_path = (os.getenv("SPARKUECHE_STORES_JSON") or "data/custom_stores.json").strip()
    path = Path(raw_path)
    if not path.is_absolute():
        path = BASE_DIR / path
    if path.exists():
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(payload, list):
                names = [str(item.get("name") if isinstance(item, dict) else item).strip() for item in payload]
                cleaned = tuple(n for n in names if n)
                if cleaned:
                    return cleaned
        except (OSError, ValueError, TypeError):
            pass
    return DEFAULT_STORES
