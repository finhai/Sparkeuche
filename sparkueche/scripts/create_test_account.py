"""Legt ein isoliertes Budget-Testkonto (€0 Spar-Simulation) in der lokalen SQLite-DB an."""

from __future__ import annotations

import argparse
import calendar
import getpass
import json
import os
import secrets
import sys
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any


def _ensure_root_on_path() -> None:
    root = Path(__file__).resolve().parent.parent
    if str(root) not in sys.path:
        sys.path.insert(0, str(root))


def _generate_strong_password() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789"
    groups = ["".join(secrets.choice(alphabet) for _ in range(4)) for _ in range(3)]
    return f"Spar-{groups[0]}-{groups[1]}-{groups[2]}"


def _shift_month_iso(today: date, months_back: int, desired_day: int) -> str:
    year = today.year
    month = today.month - months_back
    while month <= 0:
        month += 12
        year -= 1
    max_day = calendar.monthrange(year, month)[1]
    capped_max = min(today.day, max_day) if months_back == 0 else max_day
    final_day = max(1, min(desired_day, capped_max))
    return date(year, month, final_day).isoformat()


def _build_seed_inventory(today: date) -> list[dict[str, Any]]:
    return [
        # --- Kühlung: Milch, Milchprodukte, Aufschnitt, Eier & Protein ---
        {
            "name": "Vollmilch 3,5 %",
            "quantity": 1,
            "amount": "1 l (¾ voll)",
            "category": "Kühlung (Milch/Fleisch/Tofu)",
            "shelf_life_days": 7,
            "expires_at": (today + timedelta(days=3)).isoformat(),
            "storage_location": "Kühlschrank",
            "store": "Aldi Süd",
            "price_eur": 1.09,
            "tags": ["Basisvorrat"],
        },
        {
            "name": "Hafermilch Barista",
            "quantity": 2,
            "amount": "1 l",
            "category": "Kühlung (Milch/Fleisch/Tofu)",
            "shelf_life_days": 120,
            "expires_at": (today + timedelta(days=90)).isoformat(),
            "storage_location": "Vorratsschrank",
            "store": "Lidl",
            "price_eur": 1.29,
            "tags": ["Basisvorrat", "Vegan"],
        },
        {
            "name": "Deutsche Markenbutter",
            "quantity": 1,
            "amount": "250 g (½ voll)",
            "category": "Kühlung (Milch/Fleisch/Tofu)",
            "shelf_life_days": 28,
            "expires_at": (today + timedelta(days=12)).isoformat(),
            "storage_location": "Kühlschrank",
            "store": "Rewe",
            "price_eur": 2.19,
            "tags": ["Basisvorrat"],
        },
        {
            "name": "Naturjoghurt 3,5 %",
            "quantity": 1,
            "amount": "500 g (½ voll)",
            "category": "Kühlung (Milch/Fleisch/Tofu)",
            "shelf_life_days": 14,
            "expires_at": (today + timedelta(days=1)).isoformat(),
            "storage_location": "Kühlschrank",
            "store": "Lidl",
            "price_eur": 0.89,
            "tags": ["Basisvorrat"],
        },
        {
            "name": "Exquisa Frischkäse Natur",
            "quantity": 1,
            "amount": "200 g (½ voll)",
            "category": "Kühlung (Milch/Fleisch/Tofu)",
            "shelf_life_days": 14,
            "expires_at": (today + timedelta(days=2)).isoformat(),
            "storage_location": "Kühlschrank",
            "store": "Penny",
            "price_eur": 1.39,
        },
        {
            "name": "Speisequark Magerstufe",
            "quantity": 1,
            "amount": "250 g",
            "category": "Kühlung (Milch/Fleisch/Tofu)",
            "shelf_life_days": 12,
            "expires_at": (today + timedelta(days=5)).isoformat(),
            "storage_location": "Kühlschrank",
            "store": "Aldi Süd",
            "price_eur": 0.69,
        },
        {
            "name": "Schmand",
            "quantity": 1,
            "amount": "200 g",
            "category": "Kühlung (Milch/Fleisch/Tofu)",
            "shelf_life_days": 14,
            "expires_at": (today + timedelta(days=8)).isoformat(),
            "storage_location": "Kühlschrank",
            "store": "Rewe",
            "price_eur": 0.79,
        },
        {
            "name": "Gouda jung (Scheiben)",
            "quantity": 1,
            "amount": "8 Scheiben",
            "category": "Kühlung (Milch/Fleisch/Tofu)",
            "shelf_life_days": 18,
            "expires_at": (today + timedelta(days=7)).isoformat(),
            "storage_location": "Kühlschrank",
            "store": "Aldi Süd",
            "price_eur": 1.79,
            "tags": ["Basisvorrat"],
        },
        {
            "name": "Hähnchenbrustfilet",
            "quantity": 1,
            "amount": "400 g",
            "category": "Kühlung (Milch/Fleisch/Tofu)",
            "shelf_life_days": 4,
            "expires_at": (today + timedelta(days=2)).isoformat(),
            "storage_location": "Kühlschrank",
            "store": "Lidl",
            "price_eur": 3.49,
            "tags": ["Spar-Rettung"],
        },
        {
            "name": "Räuchertofu",
            "quantity": 1,
            "amount": "200 g",
            "category": "Kühlung (Milch/Fleisch/Tofu)",
            "shelf_life_days": 18,
            "expires_at": (today + timedelta(days=6)).isoformat(),
            "storage_location": "Kühlschrank",
            "store": "Aldi Süd",
            "price_eur": 1.49,
            "tags": ["Vegan", "Budget-Protein"],
        },
        {
            "name": "Freilandeier (Gr. M)",
            "quantity": 6,
            "amount": "6 Stk.",
            "category": "Kühlung (Milch/Fleisch/Tofu)",
            "shelf_life_days": 21,
            "expires_at": (today + timedelta(days=5)).isoformat(),
            "storage_location": "Kühlschrank",
            "store": "Lidl",
            "price_eur": 1.99,
            "notes": "Ideal zum Testen einzelner Entnahmen (−1 Ei) & Undo/Redo.",
            "stock_json": json.dumps(
                {
                    "packSize": 10,
                    "packUnit": "stk",
                    "sealedCount": 0,
                    "openUnits": [
                        {
                            "id": "test-open-eier",
                            "remainingAmount": 6,
                            "unit": "stk",
                            "fillPercent": 60,
                            "openedAt": (today - timedelta(days=3)).isoformat(),
                            "expiresAt": (today + timedelta(days=5)).isoformat(),
                        }
                    ],
                },
                ensure_ascii=False,
            ),
        },
        # --- Frisch, Gemüse, Obst & Kräuter ---
        {
            "name": "Babyspinat",
            "quantity": 1,
            "amount": "125 g (¾ voll)",
            "category": "Frisch & Gemüse",
            "shelf_life_days": 4,
            "expires_at": (today + timedelta(days=1)).isoformat(),
            "storage_location": "Kühlschrank",
            "store": "Aldi Süd",
            "price_eur": 1.19,
            "tags": ["Spar-Rettung"],
        },
        {
            "name": "Eisbergsalat",
            "quantity": 1,
            "amount": "1 Kopf",
            "category": "Frisch & Gemüse",
            "shelf_life_days": 7,
            "expires_at": (today + timedelta(days=4)).isoformat(),
            "storage_location": "Obst & Gemüse",
            "store": "Lidl",
            "price_eur": 1.29,
        },
        {
            "name": "Frischer Schnittlauch",
            "quantity": 1,
            "amount": "1 Bund",
            "category": "Frisch & Gemüse",
            "shelf_life_days": 5,
            "expires_at": (today + timedelta(days=3)).isoformat(),
            "storage_location": "Kühlschrank",
            "store": "Rewe",
            "price_eur": 0.99,
        },
        {
            "name": "Champignons braun",
            "quantity": 1,
            "amount": "400 g",
            "category": "Frisch & Gemüse",
            "shelf_life_days": 6,
            "expires_at": (today + timedelta(days=4)).isoformat(),
            "storage_location": "Kühlschrank",
            "store": "Lidl",
            "price_eur": 1.49,
        },
        {
            "name": "Strauchtomaten",
            "quantity": 1,
            "amount": "500 g",
            "category": "Frisch & Gemüse",
            "shelf_life_days": 7,
            "expires_at": (today + timedelta(days=4)).isoformat(),
            "storage_location": "Obst & Gemüse",
            "store": "Penny",
            "price_eur": 1.49,
        },
        {
            "name": "Salatgurke",
            "quantity": 1,
            "amount": "1 Stk.",
            "category": "Frisch & Gemüse",
            "shelf_life_days": 7,
            "expires_at": (today + timedelta(days=5)).isoformat(),
            "storage_location": "Obst & Gemüse",
            "store": "Aldi Süd",
            "price_eur": 0.79,
        },
        {
            "name": "Möhren",
            "quantity": 1,
            "amount": "1 kg",
            "category": "Frisch & Gemüse",
            "shelf_life_days": 21,
            "expires_at": (today + timedelta(days=14)).isoformat(),
            "storage_location": "Obst & Gemüse",
            "store": "Penny",
            "price_eur": 0.99,
        },
        {
            "name": "Äpfel Elstar",
            "quantity": 1,
            "amount": "1 kg",
            "category": "Frisch & Gemüse",
            "shelf_life_days": 28,
            "expires_at": (today + timedelta(days=21)).isoformat(),
            "storage_location": "Obst & Gemüse",
            "store": "Lidl",
            "price_eur": 1.99,
            "tags": ["Basisvorrat"],
        },
        {
            "name": "Bananen",
            "quantity": 5,
            "amount": "1 Stk.",
            "category": "Frisch & Gemüse",
            "shelf_life_days": 6,
            "expires_at": (today + timedelta(days=4)).isoformat(),
            "storage_location": "Obst & Gemüse",
            "store": "Aldi Süd",
            "price_eur": 1.29,
        },
        {
            "name": "Zitronen",
            "quantity": 2,
            "amount": "1 Stk.",
            "category": "Frisch & Gemüse",
            "shelf_life_days": 21,
            "expires_at": (today + timedelta(days=16)).isoformat(),
            "storage_location": "Obst & Gemüse",
            "store": "Penny",
            "price_eur": 0.69,
        },
        {
            "name": "Speisekartoffeln festkochend",
            "quantity": 1,
            "amount": "2,5 kg",
            "category": "Frisch & Gemüse",
            "shelf_life_days": 30,
            "expires_at": (today + timedelta(days=24)).isoformat(),
            "storage_location": "Keller / Abstellraum",
            "store": "Penny",
            "price_eur": 1.79,
            "tags": ["Basisvorrat"],
        },
        {
            "name": "Zwiebeln gelb",
            "quantity": 1,
            "amount": "1 kg",
            "category": "Frisch & Gemüse",
            "shelf_life_days": 35,
            "expires_at": (today + timedelta(days=30)).isoformat(),
            "storage_location": "Keller / Abstellraum",
            "store": "Lidl",
            "price_eur": 1.19,
            "tags": ["Basisvorrat"],
        },
        {
            "name": "Knoblauch",
            "quantity": 2,
            "amount": "1 Knolle",
            "category": "Frisch & Gemüse",
            "shelf_life_days": 45,
            "expires_at": (today + timedelta(days=40)).isoformat(),
            "storage_location": "Keller / Abstellraum",
            "store": "Aldi Süd",
            "price_eur": 0.89,
            "tags": ["Basisvorrat"],
        },
        # --- Backwaren ---
        {
            "name": "Toastbrot Vollkorn",
            "quantity": 1,
            "amount": "500 g (½ voll)",
            "category": "Backwaren & Sonstiges",
            "shelf_life_days": 7,
            "expires_at": (today + timedelta(days=2)).isoformat(),
            "storage_location": "Vorratsschrank",
            "store": "Aldi Süd",
            "price_eur": 0.99,
        },
        {
            "name": "Bauernbrot / Mischbrot",
            "quantity": 1,
            "amount": "500 g (½ voll)",
            "category": "Backwaren & Sonstiges",
            "shelf_life_days": 5,
            "expires_at": (today + timedelta(days=3)).isoformat(),
            "storage_location": "Vorratsschrank",
            "store": "Edeka",
            "price_eur": 2.49,
        },
        # --- Trockenvorrat, Konserven, Backen, Kaffee & Brotaufstrich ---
        {
            "name": "Haferflocken zart",
            "quantity": 1,
            "amount": "500 g (¾ voll)",
            "category": "Trocken & Konserven",
            "shelf_life_days": 240,
            "expires_at": (today + timedelta(days=180)).isoformat(),
            "storage_location": "Vorratsschrank",
            "store": "Lidl",
            "price_eur": 0.79,
            "tags": ["Basisvorrat"],
        },
        {
            "name": "Spaghetti",
            "quantity": 2,
            "amount": "500 g",
            "category": "Trocken & Konserven",
            "shelf_life_days": 540,
            "expires_at": (today + timedelta(days=340)).isoformat(),
            "storage_location": "Vorratsschrank",
            "store": "Aldi Süd",
            "price_eur": 0.79,
            "tags": ["Basisvorrat"],
        },
        {
            "name": "Penne Rigate",
            "quantity": 1,
            "amount": "500 g",
            "category": "Trocken & Konserven",
            "shelf_life_days": 540,
            "expires_at": (today + timedelta(days=320)).isoformat(),
            "storage_location": "Vorratsschrank",
            "store": "Lidl",
            "price_eur": 0.79,
        },
        {
            "name": "Jasminreis",
            "quantity": 1,
            "amount": "1 kg",
            "category": "Trocken & Konserven",
            "shelf_life_days": 365,
            "expires_at": (today + timedelta(days=300)).isoformat(),
            "storage_location": "Vorratsschrank",
            "store": "Lidl",
            "price_eur": 1.69,
            "tags": ["Basisvorrat"],
        },
        {
            "name": "Weizenmehl Type 405",
            "quantity": 1,
            "amount": "1 kg",
            "category": "Trocken & Konserven",
            "shelf_life_days": 365,
            "expires_at": (today + timedelta(days=240)).isoformat(),
            "storage_location": "Vorratsschrank",
            "store": "Penny",
            "price_eur": 0.69,
            "tags": ["Basisvorrat"],
        },
        {
            "name": "Zucker fein",
            "quantity": 1,
            "amount": "1 kg",
            "category": "Trocken & Konserven",
            "shelf_life_days": 720,
            "expires_at": (today + timedelta(days=500)).isoformat(),
            "storage_location": "Vorratsschrank",
            "store": "Aldi Süd",
            "price_eur": 0.99,
            "tags": ["Basisvorrat"],
        },
        {
            "name": "Rote Linsen",
            "quantity": 1,
            "amount": "500 g",
            "category": "Trocken & Konserven",
            "shelf_life_days": 365,
            "expires_at": (today + timedelta(days=260)).isoformat(),
            "storage_location": "Vorratsschrank",
            "store": "Aldi Süd",
            "price_eur": 1.49,
            "tags": ["Vegan", "Budget-Protein"],
        },
        {
            "name": "Kichererbsen (Dose)",
            "quantity": 2,
            "amount": "400 g",
            "category": "Trocken & Konserven",
            "shelf_life_days": 720,
            "expires_at": (today + timedelta(days=420)).isoformat(),
            "storage_location": "Vorratsschrank",
            "store": "Penny",
            "price_eur": 0.69,
            "tags": ["Vegan", "Vorratspack"],
        },
        {
            "name": "Passierte Tomaten",
            "quantity": 3,
            "amount": "500 g",
            "category": "Trocken & Konserven",
            "shelf_life_days": 540,
            "expires_at": (today + timedelta(days=380)).isoformat(),
            "storage_location": "Vorratsschrank",
            "store": "Penny",
            "price_eur": 0.65,
            "tags": ["Basisvorrat"],
        },
        {
            "name": "Tomatenmark",
            "quantity": 1,
            "amount": "200 g (½ voll)",
            "category": "Trocken & Konserven",
            "shelf_life_days": 240,
            "expires_at": (today + timedelta(days=45)).isoformat(),
            "storage_location": "Kühlschrank",
            "store": "Aldi Süd",
            "price_eur": 0.89,
        },
        {
            "name": "Haltbare Schlagsahne",
            "quantity": 2,
            "amount": "200 ml",
            "category": "Trocken & Konserven",
            "shelf_life_days": 120,
            "expires_at": (today + timedelta(days=80)).isoformat(),
            "storage_location": "Vorratsschrank",
            "store": "Aldi Süd",
            "price_eur": 0.89,
        },
        {
            "name": "Erdbeermarmelade",
            "quantity": 1,
            "amount": "340 g (½ voll)",
            "category": "Trocken & Konserven",
            "shelf_life_days": 240,
            "expires_at": (today + timedelta(days=150)).isoformat(),
            "storage_location": "Kühlschrank",
            "store": "Rewe",
            "price_eur": 1.69,
        },
        {
            "name": "Filterkaffee",
            "quantity": 1,
            "amount": "500 g (¾ voll)",
            "category": "Trocken & Konserven",
            "shelf_life_days": 240,
            "expires_at": (today + timedelta(days=150)).isoformat(),
            "storage_location": "Vorratsschrank",
            "store": "Aldi Süd",
            "price_eur": 5.49,
            "tags": ["Basisvorrat"],
        },
        # --- Öle, Würzmittel & Gewürze ---
        {
            "name": "Rapsöl",
            "quantity": 1,
            "amount": "1 l (¾ voll)",
            "category": "Trocken & Konserven",
            "shelf_life_days": 365,
            "expires_at": (today + timedelta(days=220)).isoformat(),
            "storage_location": "Vorratsschrank",
            "store": "Lidl",
            "price_eur": 1.59,
            "tags": ["Basisvorrat"],
        },
        {
            "name": "Olivenöl nativ extra",
            "quantity": 1,
            "amount": "500 ml (½ voll)",
            "category": "Trocken & Konserven",
            "shelf_life_days": 365,
            "expires_at": (today + timedelta(days=200)).isoformat(),
            "storage_location": "Vorratsschrank",
            "store": "Edeka",
            "price_eur": 5.99,
            "tags": ["Basisvorrat"],
        },
        {
            "name": "Kikkoman Sojasauce",
            "quantity": 1,
            "amount": "250 ml (½ voll)",
            "category": "Asia / Spezial",
            "shelf_life_days": 365,
            "expires_at": (today + timedelta(days=240)).isoformat(),
            "storage_location": "Kühlschrank",
            "store": "Rewe",
            "price_eur": 3.49,
            "tags": ["Asiatisch"],
        },
        {
            "name": "Bautz'ner Senf mittelscharf",
            "quantity": 1,
            "amount": "200 ml (½ voll)",
            "category": "Trocken & Konserven",
            "shelf_life_days": 270,
            "expires_at": (today + timedelta(days=150)).isoformat(),
            "storage_location": "Kühlschrank",
            "store": "Penny",
            "price_eur": 0.89,
            "tags": ["Basisvorrat"],
        },
        {
            "name": "Hela Gewürzketchup",
            "quantity": 1,
            "amount": "800 ml (¾ voll)",
            "category": "Trocken & Konserven",
            "shelf_life_days": 270,
            "expires_at": (today + timedelta(days=180)).isoformat(),
            "storage_location": "Kühlschrank",
            "store": "Rewe",
            "price_eur": 3.29,
        },
        {
            "name": "Gemüsebrühe gekörnt",
            "quantity": 1,
            "amount": "140 g (¾ voll)",
            "category": "Trocken & Konserven",
            "shelf_life_days": 365,
            "expires_at": (today + timedelta(days=260)).isoformat(),
            "storage_location": "Gewürzregal",
            "store": "Aldi Süd",
            "price_eur": 0.99,
            "tags": ["Basisvorrat"],
        },
        {
            "name": "Paprikapulver edelsüß",
            "quantity": 1,
            "amount": "75 g (½ voll)",
            "category": "Trocken & Konserven",
            "shelf_life_days": 365,
            "expires_at": (today + timedelta(days=240)).isoformat(),
            "storage_location": "Gewürzregal",
            "store": "Penny",
            "price_eur": 0.99,
        },
        # --- Getränke ---
        {
            "name": "Apfelsaft naturtrüb",
            "quantity": 1,
            "amount": "1 l",
            "category": "Getränke",
            "shelf_life_days": 180,
            "expires_at": (today + timedelta(days=110)).isoformat(),
            "storage_location": "Vorratsschrank",
            "store": "Aldi Süd",
            "price_eur": 1.39,
        },
        {
            "name": "Mineralwasser Classic",
            "quantity": 6,
            "amount": "1,5 l",
            "category": "Getränke",
            "shelf_life_days": 365,
            "expires_at": (today + timedelta(days=240)).isoformat(),
            "storage_location": "Keller / Abstellraum",
            "store": "Lidl",
            "price_eur": 0.29,
            "tags": ["Vorratspack"],
        },
        # --- Tiefkühl ---
        {
            "name": "TK-Brokkoli",
            "quantity": 1,
            "amount": "750 g",
            "category": "Tiefkühl",
            "shelf_life_days": 300,
            "expires_at": (today + timedelta(days=200)).isoformat(),
            "storage_location": "Gefrierfach",
            "store": "Aldi Süd",
            "price_eur": 1.49,
        },
        {
            "name": "TK-Erbsen",
            "quantity": 1,
            "amount": "450 g (¾ voll)",
            "category": "Tiefkühl",
            "shelf_life_days": 270,
            "expires_at": (today + timedelta(days=180)).isoformat(),
            "storage_location": "Gefrierfach",
            "store": "Lidl",
            "price_eur": 0.99,
        },
        {
            "name": "TK-8-Kräuter",
            "quantity": 1,
            "amount": "50 g (¾ voll)",
            "category": "Tiefkühl",
            "shelf_life_days": 240,
            "expires_at": (today + timedelta(days=150)).isoformat(),
            "storage_location": "Gefrierfach",
            "store": "Penny",
            "price_eur": 0.79,
        },
        {
            "name": "TK-Aufbackbrötchen",
            "quantity": 6,
            "amount": "1 Stk.",
            "category": "Tiefkühl",
            "shelf_life_days": 180,
            "expires_at": (today + timedelta(days=120)).isoformat(),
            "storage_location": "Gefrierfach",
            "store": "Lidl",
            "price_eur": 0.99,
        },
        # --- Haushalt & Drogerie (Open Products Facts & Non-Food-Einheiten) ---
        {
            "name": "Küchenrolle",
            "quantity": 4,
            "amount": "1 Rolle",
            "category": "Haushalt & Drogerie",
            "shelf_life_days": 1825,
            "expires_at": (today + timedelta(days=900)).isoformat(),
            "storage_location": "Keller / Abstellraum",
            "store": "dm",
            "price_eur": 2.45,
            "tags": ["Basisvorrat"],
        },
        {
            "name": "Toilettenpapier 3-lagig",
            "quantity": 8,
            "amount": "1 Rolle",
            "category": "Haushalt & Drogerie",
            "shelf_life_days": 1825,
            "expires_at": (today + timedelta(days=900)).isoformat(),
            "storage_location": "Keller / Abstellraum",
            "store": "dm",
            "price_eur": 3.95,
            "tags": ["Basisvorrat"],
        },
        {
            "name": "Spülmaschinentabs",
            "quantity": 40,
            "amount": "1 Tab",
            "category": "Haushalt & Drogerie",
            "shelf_life_days": 1095,
            "expires_at": (today + timedelta(days=700)).isoformat(),
            "storage_location": "Vorratsschrank",
            "store": "dm",
            "price_eur": 4.45,
        },
        {
            "name": "Spülmittel Classic",
            "quantity": 1,
            "amount": "500 ml (½ voll)",
            "category": "Haushalt & Drogerie",
            "shelf_life_days": 1095,
            "expires_at": (today + timedelta(days=700)).isoformat(),
            "storage_location": "Vorratsschrank",
            "store": "dm",
            "price_eur": 0.95,
        },
        {
            "name": "Vollwaschmittel flüssig",
            "quantity": 1,
            "amount": "1,1 l (¾ voll)",
            "category": "Haushalt & Drogerie",
            "shelf_life_days": 1095,
            "expires_at": (today + timedelta(days=700)).isoformat(),
            "storage_location": "Keller / Abstellraum",
            "store": "dm",
            "price_eur": 3.95,
        },
    ]


def _clear_user_data(conn: Any, user_id: int) -> None:
    tables = (
        "inventory",
        "scan_inbox",
        "receipts",
        "expenses",
        "shopping_list",
        "excluded_items",
        "planned_recipes",
        "cooked_recipes",
        "meal_plans",
        "calendar_days",
        "cooked_components",
    )
    for table in tables:
        conn.execute(f"DELETE FROM {table} WHERE user_id = ?", (int(user_id),))


def _resolve_password(args: argparse.Namespace) -> tuple[str, bool]:
    _ensure_root_on_path()
    from db import auth_repo

    if args.prompt:
        max_attempts = 3
        last_error: ValueError | None = None
        for attempt in range(1, max_attempts + 1):
            pw = getpass.getpass("Passwort für das Testkonto (mind. 10 Zeichen): ")
            try:
                auth_repo.validate_password(pw)
                return pw, False
            except ValueError as exc:
                last_error = exc
                remaining = max_attempts - attempt
                if remaining > 0:
                    print(f"Ungültiges Passwort: {exc} Bitte erneut versuchen ({remaining} übrig).", file=sys.stderr)
        raise last_error or ValueError("Passwort erfüllt die Anforderungen nicht.")
    if args.password:
        return auth_repo.validate_password(str(args.password)), False
    env_pw = (os.getenv("SPARKUECHE_TEST_PASSWORD") or "").strip()
    if env_pw:
        return auth_repo.validate_password(env_pw), False
    return _generate_strong_password(), True


def seed_test_account(
    *,
    username: str,
    display_name: str,
    password: str,
    reset_existing: bool,
    seed_offers: bool,
    dry_run: bool,
    db_path: Path | None = None,
) -> dict[str, Any]:
    _ensure_root_on_path()
    from db import (
        auth_repo,
        budget_repo,
        calendar_repo,
        inbox_repo,
        inventory_repo,
        offers_repo,
        preferences_repo,
    )
    from db.connection import get_connection, init_db, seed_user_defaults

    clean_user = auth_repo.normalize_username(username)
    clean_name = (display_name or "Budget-Testkonto").strip()[:60] or "Budget-Testkonto"
    today = date.today()
    resolved_db = init_db(db_path)

    with get_connection(resolved_db) as conn:
        existing = conn.execute(
            "SELECT id, role, username FROM users WHERE username = ?",
            (clean_user,),
        ).fetchone()

    if existing and str(existing["role"]) == "admin":
        raise ValueError(
            f"Das Konto '{clean_user}' ist ein Admin-Konto. Aus Sicherheitsgründen wird es niemals überschrieben."
        )
    if existing and not reset_existing:
        raise ValueError(
            f"Das Testkonto '{clean_user}' existiert bereits (ID {existing['id']}). Nutze --reset zum Neu-Befüllen."
        )

    if dry_run:
        return {
            "dry_run": True,
            "db_path": str(resolved_db),
            "username": clean_user,
            "existing_user_id": int(existing["id"]) if existing else None,
            "inventory_count": len(_build_seed_inventory(today)),
        }

    pw_hash = auth_repo.hash_password(password)
    now_utc = datetime.now(UTC).replace(microsecond=0).isoformat()

    with get_connection(resolved_db) as conn:
        if existing:
            user_id = int(existing["id"])
            _clear_user_data(conn, user_id)
            conn.execute(
                """
                UPDATE users
                SET display_name = ?, password_hash = ?, role = 'member', is_active = 1,
                    must_change_password = 0, profile_completed = 1, failed_attempts = 0, locked_until = ''
                WHERE id = ?
                """,
                (clean_name, pw_hash, user_id),
            )
            conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
        else:
            cur = conn.execute(
                """
                INSERT INTO users (
                    username, display_name, password_hash, role, is_active,
                    must_change_password, profile_completed, created_at
                )
                VALUES (?, ?, ?, 'member', 1, 0, 1, ?)
                """,
                (clean_user, clean_name, pw_hash, now_utc),
            )
            user_id = int(cur.lastrowid)
            seed_user_defaults(user_id, conn)

    # Budget limits (tight single-household budget: €160 core cooking)
    limits = {
        "🍳 Kochen & Grundnahrungsmittel": 160.0,
        "🍿 Snacks, Süßes & Getränke": 20.0,
        "🥡 Auswärts / Bäcker / Sonstiges": 15.0,
        "🧴 Haushalt, Drogerie & Non-Food": 25.0,
    }
    for cat, val in limits.items():
        budget_repo.set_budget_limit(cat, val, user_id=user_id, db_path=resolved_db)

    # Inventory (realistic German household pantry across all unit families)
    items = _build_seed_inventory(today)
    for item in items:
        inventory_repo.add_inventory_item(
            item["name"],
            user_id=user_id,
            quantity=item["quantity"],
            amount=item["amount"],
            category=item["category"],
            shelf_life_days=item["shelf_life_days"],
            expires_at=item["expires_at"],
            stock_json=item.get("stock_json", ""),
            storage_location=item["storage_location"],
            store=item["store"],
            price_eur=item["price_eur"],
            tags_json=json.dumps(item.get("tags", []), ensure_ascii=False),
            notes=item.get("notes", ""),
            db_path=resolved_db,
        )

    # Expenses (strictly current + previous month comparison, <= today)
    expenses = [
        ("Aldi Süd", 24.35, "🍳 Kochen & Grundnahrungsmittel", "Basisvorräte", _shift_month_iso(today, 0, 2)),
        ("Penny", 19.80, "🍳 Kochen & Grundnahrungsmittel", "Kartoffeln, Tomaten & Möhren", _shift_month_iso(today, 0, 6)),
        ("Lidl", 18.45, "🍳 Kochen & Grundnahrungsmittel", "Eier, Joghurt & Angebote", _shift_month_iso(today, 0, 12)),
        ("Aldi Süd", 12.20, "🍳 Kochen & Grundnahrungsmittel", "Frische-Nachkauf", _shift_month_iso(today, 0, 18)),
        ("Lidl", 6.40, "🍿 Snacks, Süßes & Getränke", "Apfelsaft & Haferkekse", _shift_month_iso(today, 0, 9)),
        ("Bäcker", 4.50, "🥡 Auswärts / Bäcker / Sonstiges", "Kaffee & Brezel unterwegs", _shift_month_iso(today, 0, 14)),
        ("dm", 7.85, "🧴 Haushalt, Drogerie & Non-Food", "Spülmittel & Küchenrolle", _shift_month_iso(today, 0, 11)),
        ("Aldi Süd", 82.40, "🍳 Kochen & Grundnahrungsmittel", "Vormonat Wocheneinkäufe", _shift_month_iso(today, 1, 8)),
        ("Penny", 59.90, "🍳 Kochen & Grundnahrungsmittel", "Vormonat Vorrat & Frische", _shift_month_iso(today, 1, 21)),
    ]
    for source, amount, cat, note, spent_at in expenses:
        budget_repo.add_expense(
            amount,
            cat,
            user_id=user_id,
            source=source,
            note=note,
            spent_at=spent_at,
            db_path=resolved_db,
        )

    # Archived receipts
    budget_repo.archive_receipt(
        "Aldi Süd · Vorratseinkauf",
        [
            {"name": "Spaghetti", "quantity": 2, "amount": "500 g", "price_eur": 1.58},
            {"name": "Rote Linsen", "quantity": 1, "amount": "500 g", "price_eur": 1.49},
            {"name": "Räuchertofu", "quantity": 1, "amount": "200 g", "price_eur": 1.49},
        ],
        user_id=user_id,
        cooking_total_eur=24.35,
        excluded_note="Pfand 0,25 € ausgeschlossen",
        scanned_at=_shift_month_iso(today, 0, 2),
        db_path=resolved_db,
    )

    # Staged scan inbox entries (includes deliberate uncertain/mismatch rows to test "Menge prüfen")
    inbox_repo.enqueue_scan(
        "receipt",
        f"Lidl Test-Bon · {today.strftime('%d.%m.')}",
        {
            "items": [
                {"name": "Hafermilch Bio", "quantity": 2, "amount": "1 l", "category": "Kühlung (Milch/Fleisch/Tofu)", "shelf_life_days": 60, "price_eur": 1.98},
                {"name": "Kidneybohnen (Dose)", "quantity": 2, "amount": "400 g", "category": "Trocken & Konserven", "shelf_life_days": 540, "price_eur": 1.38},
                {"name": "Paprika rot", "quantity": 1, "amount": "500 g", "category": "Frisch & Gemüse", "shelf_life_days": 7, "price_eur": 1.49},
                {"name": "Knoblauch", "quantity": 1, "amount": "1 Stk.", "category": "Frisch & Gemüse", "shelf_life_days": 30, "price_eur": 0.89},
                {"name": "Salatgurke", "quantity": 1, "amount": "", "category": "Frisch & Gemüse", "shelf_life_days": 7, "price_eur": 0.79},
                {"name": "Salzstangen", "quantity": 1, "amount": "250 g", "category": "Snacks & Süßes", "shelf_life_days": 180, "price_eur": 1.29},
            ]
        },
        user_id=user_id,
        cooking_total_eur=6.53,
        snacks_total_eur=1.29,
        excluded_note="Pfand 0,50 € ausgeschlossen · Knoblauch (1 Stk.) & Salatgurke (leer) zum Prüfen",
        db_path=resolved_db,
    )

    # Excluded & staple rules + savings log
    budget_repo.add_excluded_item("Koriander", user_id=user_id, mode="never", db_path=resolved_db)
    budget_repo.add_excluded_item("Süßigkeiten", user_id=user_id, mode="max_per_week", max_per_week=1, db_path=resolved_db)

    savings_log = [
        {"id": "test-sav-1", "dateIso": _shift_month_iso(today, 0, 3), "kind": "offer_discount", "amountEur": 5.40, "label": "Eigenmarken & Wochenrabatte", "store": "Aldi Süd"},
        {"id": "test-sav-2", "dateIso": _shift_month_iso(today, 0, 8), "kind": "rescued_food", "amountEur": 4.90, "label": "Offenes Gemüse verwertet"},
        {"id": "test-sav-3", "dateIso": _shift_month_iso(today, 0, 13), "kind": "home_cooked", "amountEur": 9.80, "label": "Linsencurry vorgekocht statt Lieferdienst"},
        {"id": "test-sav-4", "dateIso": _shift_month_iso(today, 0, 18), "kind": "basket_swap", "amountEur": 3.80, "label": "Günstigeren Discounter gewählt", "store": "Penny"},
    ]
    staple_rules = [
        {"id": "test-st-1", "name": "Freilandeier", "minQuantity": 4, "defaultAmount": "10 Stk.", "category": "Kühlung (Milch/Fleisch/Tofu)", "preferredStore": "Lidl", "enabled": True},
        {"id": "test-st-2", "name": "Vollmilch", "minQuantity": 1, "defaultAmount": "1 l", "category": "Kühlung (Milch/Fleisch/Tofu)", "preferredStore": "Aldi Süd", "enabled": True},
        {"id": "test-st-3", "name": "Haferflocken", "minQuantity": 1, "defaultAmount": "500 g", "category": "Trocken & Konserven", "preferredStore": "Lidl", "enabled": True},
        {"id": "test-st-4", "name": "Spaghetti", "minQuantity": 1, "defaultAmount": "500 g", "category": "Trocken & Konserven", "preferredStore": "Aldi Süd", "enabled": True},
        {"id": "test-st-5", "name": "Passierte Tomaten", "minQuantity": 2, "defaultAmount": "500 g", "category": "Trocken & Konserven", "preferredStore": "Penny", "enabled": True},
        {"id": "test-st-6", "name": "Knoblauch", "minQuantity": 1, "defaultAmount": "1 Knolle", "category": "Frisch & Gemüse", "preferredStore": "Aldi Süd", "enabled": True},
        {"id": "test-st-7", "name": "Küchenrolle", "minQuantity": 2, "defaultAmount": "1 Rolle", "category": "Haushalt & Drogerie", "preferredStore": "dm", "enabled": True},
    ]
    preferences_repo.set_pref("savings_log_json", json.dumps(savings_log, ensure_ascii=False), user_id=user_id, db_path=resolved_db)
    preferences_repo.set_pref("staple_rules_json", json.dumps(staple_rules, ensure_ascii=False), user_id=user_id, db_path=resolved_db)
    preferences_repo.set_pref("onboarding_completed", "1", user_id=user_id, db_path=resolved_db)

    # Shopping list items (2 pre-checked Wochenplan items to verify lock-edit protection)
    shopping_items = [
        ("Kokosmilch 400 ml", "Penny", "Trocken & Konserven", "Penny", 1.29, "Wochenplan · Rote-Linsen-Kokos-Curry", True),
        ("Passierte Tomaten 500 g", "Penny", "Trocken & Konserven", "Penny", 0.55, "Wochenplan · Kichererbsen-Tomaten-Eintopf", True),
        ("Haferflocken zart 500 g", "Lidl", "Trocken & Konserven", "Lidl", 0.59, "Wochenplan · Joghurt-Bowl", False),
        ("Brokkoli frisch 500 g", "Lidl", "Frisch & Gemüse", "Lidl", 0.89, "Wochenplan · Räuchertofu-Gemüsepfanne", False),
        ("Speisequark 250 g", "Aldi Süd", "Kühlung (Milch/Fleisch/Tofu)", "", 0.0, "Wochenplan · Hafer-Bratlinge", False),
        ("Kidneybohnen 400 g", "Aldi Süd", "Trocken & Konserven", "", 0.0, "Wochenplan · Bohnen-Reis-Burrito-Bowl", False),
    ]
    for item_label, store, cat, off_store, off_price, note, checked in shopping_items:
        item_id = offers_repo.add_shopping_item(
            item_label,
            user_id=user_id,
            store=store,
            category=cat,
            offer_store=off_store,
            offer_price=off_price,
            note=note,
            db_path=resolved_db,
        )
        if checked and item_id is not None:
            offers_repo.set_shopping_item_checked(item_id, True, user_id=user_id, db_path=resolved_db)

    # Active/started 7-day meal plan (offsets -1..5) synced to calendar_days
    weekday_names = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"]
    plan_specs = [
        (
            -1,
            "Cremige Spinat-Frischkäse-Spaghetti mit Zitrone",
            "18 Min.",
            0.0,
            "Vorrat",
            ["Babyspinat", "Frischkäse Natur", "Spaghetti"],
            [],
            ["Spaghetti in Salzwasser al dente kochen.", "Babyspinat mit Frischkäse und etwas Nudelwasser cremig verrühren.", "Mit Zitronensaft und Pfeffer abschmecken."],
            "Warmes Zimt-Hafer-Porridge mit Joghurt",
            0.0,
            ["Haferflocken zart", "Naturjoghurt 3,5 %", "Vollmilch 3,5 %"],
            [],
            ["Haferflocken in Milch 5 Minuten sanft köcheln.", "Vom Herd nehmen und mit Zimt abschmecken.", "Mit einem Löffel Naturjoghurt warm servieren."],
        ),
        (
            0,
            "Rote-Linsen-Kokos-Curry mit Jasminreis",
            "25 Min.",
            1.29,
            "Penny",
            ["Rote Linsen", "Möhren", "Jasminreis"],
            ["Kokosmilch (400 ml)"],
            ["Jasminreis waschen und nach Packungsangabe garen.", "Möhren würfeln, mit roten Linsen und Currypulver kurz anschwitzen.", "Mit Kokosmilch und Wasser 15 Minuten cremig köcheln und zum Reis servieren."],
            "Vollkorn-Toast mit Rührei & Schnittlauch",
            0.0,
            ["Toastbrot Vollkorn", "Freilandeier (Gr. M)"],
            [],
            ["Zwei Eier mit etwas Salz und Pfeffer verquirlen.", "Vollkorn-Toast goldbraun rösten.", "Eier bei mittlerer Hitze locker stocken lassen, auf dem Toast anrichten und mit Schnittlauch bestreuen."],
        ),
        (
            1,
            "Knusprige Räuchertofu-Gemüsepfanne (Asiatisch)",
            "20 Min.",
            1.19,
            "Lidl",
            ["Räuchertofu", "TK-Brokkoli"],
            ["Sojasauce (Flasche)"],
            ["Räuchertofu würfeln und in etwas Öl rundherum knusprig anbraten.", "TK-Brokkoli zugeben und 6 Minuten bei mittlerer Hitze mitbraten.", "Mit Sojasauce und Knoblauch würzen und heiß servieren."],
            "Joghurt-Bowl mit Haferflocken & Apfel",
            0.45,
            ["Naturjoghurt 3,5 %", "Haferflocken zart"],
            ["Äpfel (1 Stk.)"],
            ["Naturjoghurt in eine Schale geben.", "Apfel waschen, entkernen und in kleine Stücke schneiden.", "Mit Haferflocken und Apfelstücken toppen und direkt genießen."],
        ),
        (
            2,
            "Deftige Bauerkartoffel-Champignon-Pfanne mit Spiegelei",
            "26 Min.",
            0.0,
            "Vorrat",
            ["Speisekartoffeln festkochend", "Champignons braun", "Freilandeier (Gr. M)"],
            [],
            ["Kartoffeln in dünne Scheiben schneiden und 12 Minuten goldbraun braten.", "Champignons in Scheiben zugeben und kräftig mitbraten.", "Zwei Spiegeleier darüber braten und mit Salz und Pfeffer servieren."],
            "Herzhafte Hafer-Bratlinge mit Kräuterquark",
            0.69,
            ["Haferflocken zart", "Freilandeier (Gr. M)"],
            ["Speisequark (250 g)"],
            ["Haferflocken mit Ei, etwas warmem Wasser und Gewürzen quellen lassen.", "Kleine Bratlinge formen und beidseitig 3 Minuten goldbraun braten.", "Mit Kräuterquark anrichten."],
        ),
        (
            3,
            "Orientalischer Kichererbsen-Tomaten-Eintopf (Harissa-Art)",
            "22 Min.",
            0.65,
            "Penny",
            ["Kichererbsen (Dose)", "Passierte Tomaten"],
            ["Fladenbrot / Baguette"],
            ["Kichererbsen abspülen und mit passierten Tomaten aufkochen.", "Mit Kreuzkümmel, Paprika und etwas Knoblauch 15 Minuten einköcheln.", "Mit warmem Fladenbrot servieren."],
            "Bananen-Pancakes (3 Zutaten)",
            0.35,
            ["Haferflocken zart", "Freilandeier (Gr. M)"],
            ["Banane (1 Stk.)"],
            ["Banane mit einer Gabel fein zerdrücken.", "Mit Ei und Haferflocken zu einem glatten Teig rühren.", "Kleine Pancakes in der Pfanne je 2 Minuten pro Seite goldbraun ausbacken."],
        ),
        (
            4,
            "Mexikanische Bohnen-Reis-Burrito-Bowl",
            "20 Min.",
            1.58,
            "Aldi Süd",
            ["Jasminreis", "TK-Erbsen"],
            ["Kidneybohnen (Dose)", "Mais (Dose)"],
            ["Jasminreis gar kochen.", "Kidneybohnen, Mais und TK-Erbsen in einer Pfanne kurz erhitzen und würzen.", "Alles zusammen als Bowl anrichten."],
            "Arme Ritter (Toast mit Ei & Zimt)",
            0.0,
            ["Toastbrot Vollkorn", "Freilandeier (Gr. M)", "Vollmilch 3,5 %"],
            [],
            ["Ei mit Milch und Zimt in einem flachen Teller verquirlen.", "Toastscheiben kurz darin wenden.", "In der Pfanne beidseitig goldbraun braten und warm servieren."],
        ),
        (
            5,
            "Flammkuchen-Toast & Mediterraner Ofen-Gemüseteller",
            "24 Min.",
            1.49,
            "Lidl",
            ["Speisekartoffeln festkochend", "Möhren", "Toastbrot Vollkorn"],
            ["Paprika rot (1 Stk.)"],
            ["Kartoffeln, Möhren und Paprika würfeln und im Ofen bei 200 °C 20 Minuten rösten.", "Toastscheiben mit Frischkäse bestreichen und 6 Minuten mitbacken.", "Zusammen heiß servieren."],
            "Gemüse-Rührei mit Kräutern",
            0.0,
            ["Freilandeier (Gr. M)", "Strauchtomaten"],
            [],
            ["Tomaten fein würfeln und kurz in der Pfanne anwärmen.", "Verquirlte Eier darübergießen und locker stocken lassen.", "Mit frischen Kräutern und Pfeffer abschmecken."],
        ),
    ]
    plan_days: list[dict[str, Any]] = []
    for idx, (
        offset,
        title,
        prep,
        cost,
        store_hint,
        used,
        buy_items,
        d_steps,
        b_title,
        b_cost,
        b_used,
        b_buy,
        b_steps,
    ) in enumerate(plan_specs):
        d = today + timedelta(days=offset)
        d_iso = d.isoformat()
        is_past = offset < 0
        b_details = [
            {"name": name, "amount": "", "status": "vorrat", "alreadyInWeekShopping": False}
            for name in b_used
        ] + [
            {"name": name, "amount": "", "status": "fehlt", "alreadyInWeekShopping": True}
            for name in b_buy
        ]
        d_details = [
            {"name": name, "amount": "", "status": "vorrat", "alreadyInWeekShopping": False}
            for name in used
        ] + [
            {"name": name, "amount": "", "status": "fehlt", "alreadyInWeekShopping": True}
            for name in buy_items
        ]
        slots: list[dict[str, Any]] = [
            {
                "id": f"test-slot-b-{idx}",
                "slotId": "breakfast",
                "slotType": "breakfast",
                "label": "Frühstück",
                "iconKey": "egg",
                "time": "08:00",
                "title": b_title,
                "prepTime": "10 Min.",
                "servings": 1,
                "estimatedCostEur": b_cost,
                "storeHint": "Lidl" if b_cost > 0 else "Vorrat",
                "usedFromPantry": b_used,
                "buyItems": b_buy,
                "ingredientDetails": b_details,
                "whyGoodForSlot": "Schneller, günstiger Start — nutzt vorhandenen Vorrat.",
                "steps": b_steps,
                **({"consumptionStatus": "eaten"} if is_past else {}),
            },
            {
                "id": f"test-slot-d-{idx}",
                "slotId": "dinner",
                "slotType": "dinner",
                "label": "Abendessen",
                "iconKey": "pan",
                "time": "18:30",
                "title": title,
                "prepTime": prep,
                "servings": 1,
                "estimatedCostEur": cost,
                "storeHint": store_hint,
                "usedFromPantry": used,
                "buyItems": buy_items,
                "ingredientDetails": d_details,
                "whyGoodForSlot": "Abwechslungsreiches Hauptgericht mit Fokus auf vorhandenen Vorrat.",
                "steps": d_steps,
                **({"consumptionStatus": "eaten"} if is_past else {}),
            },
        ]
        day_obj: dict[str, Any] = {
            "day": weekday_names[d.weekday()],
            "dateIso": d_iso,
            "mealTitle": title,
            "prepTime": prep,
            "servings": 1,
            "estimatedCostEur": round(cost + b_cost, 2),
            "storeHint": store_hint,
            "usedFromPantry": used,
            "buyItems": buy_items,
            "planStatus": "active",
            "planCycleId": "test-active-cycle",
            "note": "Bereits gestern gegessen (gesperrt)." if is_past else ("Heute eingeplant — bestätigter aktiver Wochenplan." if offset == 0 else ""),
            "slots": slots,
        }
        plan_days.append(day_obj)
        calendar_repo.upsert_calendar_day(
            d_iso,
            {
                "dateIso": d_iso,
                "dayMode": "batch" if idx == 1 else ("quick_reheat" if idx == 2 else "normal"),
                "servings": 2 if idx == 1 else 1,
                "servingsMode": "use_prepped_for_n" if idx == 2 else "cook_fresh_for_n",
                "skipStorageConsumption": False,
                "plannedTitle": title,
                "cookTime": "12:30" if idx == 2 else "18:30",
                "hasShopping": idx == 1,
                "shoppingStore": "Penny" if idx == 1 else "",
                "shoppingTime": "16:30" if idx == 1 else "17:00",
                "needsThawReminder": idx == 2,
                "note": day_obj["note"],
                "mealSlots": slots,
            },
            user_id=user_id,
            db_path=resolved_db,
        )

    plan_total = round(sum(float(d["estimatedCostEur"]) for d in plan_days), 2)
    week_key = (today - timedelta(days=today.weekday())).isoformat()
    structured_plan = {
        "weekKey": week_key,
        "weekSummary": "Testkonto Sparwoche (aktiv gestartet): 7 Tage inkl. gestern (gegessen), heute & 5 kommenden Tagen.",
        "detourRecommendation": "Alle Tage aktiv bestätigt — ab +6 Tagen kann der nächste Block angehängt werden.",
        "estimatedTotalEur": plan_total,
        "planDaysCount": 7,
        "planBudgetEur": 25.0,
        "reviewStatus": "confirmed",
        "confirmedAt": (today - timedelta(days=1)).isoformat(),
        "days": plan_days,
    }
    offers_repo.save_meal_plan(
        structured_plan["weekSummary"],
        structured_plan,
        user_id=user_id,
        db_path=resolved_db,
    )

    # Optionally seed sample offers ONLY if explicitly requested or DB has none
    existing_offers = offers_repo.list_offers(db_path=resolved_db)
    offers_seeded = 0
    if seed_offers or not existing_offers:
        valid_until = (today + timedelta(days=5)).isoformat()
        offers_seeded = offers_repo.save_offers(
            [
                {"store": "Penny", "product": "Passierte Tomaten Tetra", "price": 0.55, "original_price": 0.85, "unit": "500 g", "base_price": "1,10 €/kg", "valid_until": valid_until, "offer_category": "Kochen"},
                {"store": "Penny", "product": "Speisekartoffeln festkochend", "price": 1.49, "original_price": 2.29, "unit": "2,5 kg", "base_price": "0,60 €/kg", "valid_until": valid_until, "offer_category": "Kochen"},
                {"store": "Aldi Süd", "product": "Bio Natur-Tofu", "price": 1.69, "original_price": 2.19, "unit": "400 g", "base_price": "4,23 €/kg", "valid_until": valid_until, "offer_category": "Kochen"},
                {"store": "Lidl", "product": "Brokkoli frisch", "price": 0.89, "original_price": 1.49, "unit": "500 g", "base_price": "1,78 €/kg", "valid_until": valid_until, "offer_category": "Kochen"},
                {"store": "Lidl", "product": "Haferflocken zart", "price": 0.59, "original_price": 0.79, "unit": "500 g", "base_price": "1,18 €/kg", "valid_until": valid_until, "offer_category": "Kochen"},
            ],
            db_path=resolved_db,
        )

    return {
        "dry_run": False,
        "db_path": str(resolved_db),
        "user_id": user_id,
        "username": clean_user,
        "display_name": clean_name,
        "inventory_count": len(items),
        "expenses_count": len(expenses),
        "offers_seeded": offers_seeded,
    }


def main(argv: list[str] | None = None) -> int:
    _ensure_root_on_path()
    from db.connection import load_dotenv_file

    parser = argparse.ArgumentParser(
        description="Erstellt ein isoliertes Budget-Testkonto (€0 Spar-Simulation) ohne echte Haushaltsdaten anzutasten."
    )
    parser.add_argument("--username", default="testkonto", help="Benutzername des Testkontos (Standard: testkonto).")
    parser.add_argument("--display-name", default="Budget-Testkonto", help="Anzeigename des Testkontos.")
    parser.add_argument("--password", default="", help="Optionales eigenes Passwort (mind. 10 Zeichen).")
    parser.add_argument("--prompt", action="store_true", help="Passwort sicher interaktiv abfragen.")
    parser.add_argument("--reset", action="store_true", help="Existierendes Testkonto leeren und frisch befüllen (niemals Admin-Konten).")
    parser.add_argument("--seed-offers", action="store_true", help="Beispiel-Wochenangebote auch dann anlegen, wenn bereits Angebote existieren.")
    parser.add_argument("--dry-run", action="store_true", help="Nur Vorschau anzeigen, nichts ändern.")
    parser.add_argument("--db-path", default="", help="Optionaler Pfad zu einer SQLite-Datei.")
    args = parser.parse_args(argv)

    load_dotenv_file()
    try:
        password, generated = ("", False) if args.dry_run else _resolve_password(args)
        db_path = Path(args.db_path) if args.db_path else None

        result = seed_test_account(
            username=args.username,
            display_name=args.display_name,
            password=password,
            reset_existing=args.reset,
            seed_offers=args.seed_offers,
            dry_run=args.dry_run,
            db_path=db_path,
        )
    except ValueError as exc:
        print(f"FEHLER: {exc} (Datenbank wurde nicht verändert.)", file=sys.stderr)
        return 2
    except (EOFError, KeyboardInterrupt):
        print("\nAbgebrochen. Datenbank wurde nicht verändert.", file=sys.stderr)
        return 130

    if result["dry_run"]:
        print(f"[Dry-Run] DB: {result['db_path']} | Benutzer: {result['username']} | Vorrat: {result['inventory_count']} Artikel")
        return 0

    print("=== SparKüche Budget-Testkonto bereit ===")
    print(f"Datenbank    : {result['db_path']}")
    print(f"Benutzername : {result['username']} (ID {result['user_id']}, Rolle: member)")
    print(f"Befüllt      : {result['inventory_count']} Vorräte, {result['expenses_count']} Ausgaben, 1 Test-Bon in Inbox")
    if result["offers_seeded"]:
        print(f"Angebote     : {result['offers_seeded']} Beispiel-Deals hinzugefügt")
    if generated:
        print(f"Passwort     : {password}  (nur einmalig angezeigt — sicher notieren)")
    else:
        print("Passwort     : wie angegeben gesetzt")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
