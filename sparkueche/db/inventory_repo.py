"""Vorrats-Repository: CRUD, Füllstands-/Einheiten-Normalisierung, Abzüge und Frische-Logik."""

from __future__ import annotations

import json
import re
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from config import FILL_LEVEL_TAGS, URGENCY_STATUSES
from db.connection import get_connection
from services.ingredient_icons import (
    detect_container_kind,
    is_non_food_lighting_or_hardware,
    sanitize_product_name,
)
from services.offers.base import repair_inventory_category

_FILL_TAG_PATTERN = re.compile(
    r"(?:\s*[·,|(/\-]\s*|\s+|^)(?:voll|¾\s*voll|3/4\s*voll|½\s*voll|1/2\s*voll|¼\s*voll|1/4\s*voll|kleiner\s*rest|angebrochen|offen)(?:\s*\))?",
    re.IGNORECASE,
)
_NUMERIC_UNIT_RE = re.compile(r"(?P<val>\d+(?:[.,]\d+)?)\s*(?P<unit>kg|g|ml|l|stk\.?|stück|scheiben?|becher|dosen?|tuben?|gläser|glas|pack(?:ung)?)\b", re.IGNORECASE)
_PACK_FROM_NAME_RE = re.compile(
    r"\b(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|stk\.?|st\.?|stück|pack|beutel|dose|glas|flasche|tube|becher)\b",
    re.IGNORECASE,
)
_BARE_DECIMAL_RE = re.compile(r"^(?:\d+\s*[x×*]\s*)?\d{1,4}[.,]\d{1,3}(?:\s*[AB12*]{1,2})?$", re.IGNORECASE)
_DAIRY_MEAT_CATEGORY_FIX_RE = re.compile(
    r"\b(?:mozzarella|käse|gouda|bacon|schinken|speck|milch|joghurt|quark)\b",
    re.IGNORECASE,
)
_WHITESPACE_RE = re.compile(r"\s+")


def normalize_name_key(name: str) -> str:
    return _WHITESPACE_RE.sub(" ", (name or "").strip()).lower()


def extract_fill_tag(amount: str) -> str:
    low = (amount or "").lower()
    if "kleiner rest" in low:
        return "kleiner Rest"
    if "¼" in low or "1/4" in low:
        return "¼ voll"
    if "½" in low or "1/2" in low:
        return "½ voll"
    if "¾" in low or "3/4" in low:
        return "¾ voll"
    if re.search(r"\bvoll\b", low):
        return "voll"
    return ""


def strip_fill_tags(amount: str) -> str:
    cleaned = _FILL_TAG_PATTERN.sub(" ", amount or "")
    cleaned = re.sub(r"\(\s*\)", "", cleaned)
    cleaned = re.sub(r"^[·,|/\-\s]+|[·,|/\-\s]+$", "", cleaned)
    return _WHITESPACE_RE.sub(" ", cleaned).strip()


def extract_pack_amount_from_name(name: str) -> str:
    m = _PACK_FROM_NAME_RE.search(name or "")
    if not m:
        return ""
    unit_raw = m.group(2).lower().rstrip(".")
    unit = "Stk." if unit_raw in ("st", "stk", "stück") else unit_raw
    return f"{m.group(1)} {unit}"


def sanitize_amount_label(amount: str, fallback_name: str = "") -> str:
    existing_tag = extract_fill_tag(amount or "")
    base = strip_fill_tags(amount or "")
    base = re.sub(r"(?:€|eur|euro)\s*[x×*]?", " ", base, flags=re.IGNORECASE)
    base = _WHITESPACE_RE.sub(" ", base).strip(" ·,|/-")
    base = re.sub(r"(\d)\s*(G|KG|ML|L)\b", lambda m: f"{m.group(1)} {m.group(2).lower()}", base)
    base = re.sub(r"(\d)(g|kg|ml|l)\b", r"\1 \2", base)
    if _BARE_DECIMAL_RE.fullmatch(base) or re.fullmatch(r"\d{1,5}(?:\s*[AB12*]{1,2})?", base, flags=re.IGNORECASE):
        base = extract_pack_amount_from_name(fallback_name) or ("" if existing_tag else "1 Stk.")
    if base and existing_tag:
        return f"{base} ({existing_tag})"
    return base or existing_tag


def normalize_amount_with_fill_tag(
    amount: str,
    new_fill_tag: str | None = None,
    *,
    fallback_name: str = "",
) -> str:
    """Normalisiert Mengenangaben und verhindert doppelte Füllstands-Tags sowie durchgerutschte Bon-Preise."""
    existing_tag = extract_fill_tag(amount)
    base = strip_fill_tags(amount)
    base = re.sub(r"(?:€|eur|euro)\s*[x×*]?", " ", base, flags=re.IGNORECASE)
    base = _WHITESPACE_RE.sub(" ", base).strip(" ·,|/-")
    tag = existing_tag if new_fill_tag is None else new_fill_tag.strip()
    if tag and tag not in FILL_LEVEL_TAGS:
        tag = extract_fill_tag(tag) or tag
    # Einheitliche Kleinschreibung für Basiseinheiten
    base = re.sub(r"(\d)\s*(G|KG|ML|L)\b", lambda m: f"{m.group(1)} {m.group(2).lower()}", base)
    base = re.sub(r"(\d)(g|kg|ml|l)\b", r"\1 \2", base)
    if _BARE_DECIMAL_RE.fullmatch(base) or re.fullmatch(r"\d{1,5}(?:\s*[AB12*]{1,2})?", base, flags=re.IGNORECASE):
        base = extract_pack_amount_from_name(fallback_name) or ("" if tag else "1 Stk.")
    if base and tag:
        return f"{base} ({tag})"
    return base or tag


def deduct_numeric_amount(amount: str, delta: float, unit: str) -> str:
    """Zieht eine Menge (g/ml/kg/l) sauber von einer Mengenangabe ab."""
    fill = extract_fill_tag(amount)
    base = strip_fill_tags(amount)
    match = _NUMERIC_UNIT_RE.search(base)
    if not match:
        return normalize_amount_with_fill_tag(amount)
    cur_val = float(match.group("val").replace(",", "."))
    cur_unit = match.group("unit").lower()
    req_unit = unit.lower()

    if cur_unit == "kg" and req_unit == "g":
        cur_val *= 1000.0
        cur_unit = "g"
    elif cur_unit == "l" and req_unit == "ml":
        cur_val *= 1000.0
        cur_unit = "ml"
    elif cur_unit != req_unit:
        return normalize_amount_with_fill_tag(amount)

    remaining = max(0.0, cur_val - delta)
    if remaining == 0:
        return "kleiner Rest"
    if cur_unit == "g" and remaining >= 1000 and remaining % 100 == 0:
        formatted = f"{remaining / 1000:g} kg".replace(".", ",")
    elif cur_unit == "ml" and remaining >= 1000 and remaining % 100 == 0:
        formatted = f"{remaining / 1000:g} l".replace(".", ",")
    else:
        formatted = f"{int(round(remaining))} {cur_unit}" if remaining >= 10 else f"{remaining:g} {cur_unit}".replace(".", ",")
    return normalize_amount_with_fill_tag(formatted, fill)


def compute_expires_at(shelf_life_days: int, *, today: date | None = None) -> str:
    ref = today or date.today()
    days = max(0, int(shelf_life_days))
    return (ref + timedelta(days=days)).isoformat()


def status_from_expiry(expires_at: str, *, today: date | None = None) -> str | None:
    if not expires_at:
        return None
    try:
        exp = date.fromisoformat(expires_at[:10])
    except ValueError:
        return None
    diff = (exp - (today or date.today())).days
    if diff <= 2:
        return URGENCY_STATUSES[0]
    if diff <= 7:
        return URGENCY_STATUSES[1]
    return URGENCY_STATUSES[2]


def format_expiry_badge(expires_at: str, *, today: date | None = None) -> str:
    if not expires_at:
        return ""
    try:
        exp = date.fromisoformat(expires_at[:10])
    except ValueError:
        return expires_at
    diff = (exp - (today or date.today())).days
    if diff < 0:
        return f"🔥 abgelaufen ({abs(diff)} T.)"
    if diff == 0:
        return "🔥 heute"
    if diff == 1:
        return "🔥 morgen"
    if diff <= 5:
        return f"⏳ noch {diff} Tage"
    if diff <= 14:
        return f"📅 noch {diff} Tage"
    return f"📅 {exp.isoformat()} ({diff} T.)"


_PERISHABLE_SAUCE_OR_DIP_RE = re.compile(
    r"(?:^|[\s(/\-])(?:bolognese|tomatensauce|tomatensoße|nudelsauce|nudelsoße|pastasauce|pastasoße|"
    r"rahmsauce|rahmsoße|sahnesauce|sahnesoße|käsesauce|käsesoße|bratensauce|bratensoße|passata|"
    r"tzatziki|zaziki|hummus|guacamole|kräuterbutter|fleischsalat)\b",
    re.IGNORECASE,
)

_CONDIMENT_COMPOUND_RE = re.compile(
    r"(?:[a-zäöüß-]*)(?:sojasauce|sojasoße|teriyaki(?:sauce|soße)?|ketchup|senf|mayo|mayonnaise|remoulade|"
    r"sriracha|tabasco|worcester(?:shire)?(?:sauce|soße)?|fischsauce|fischsoße|austern(?:sauce|soße)|"
    r"oyster[\s-]*sauce|hoisin(?:sauce|soße)?|sweet[\s-]*chili(?:sauce|soße)?|chilisauce|chilisoße|"
    r"bbq[\s-]*(?:sauce|soße)|barbecue[\s-]*(?:sauce|soße)|knoblauch(?:sauce|soße)|currysauce|currysoße|"
    r"grillsauce|grillsoße|steaksauce|steaksoße|würzsauce|würzsoße|salatdressing|dressing|vinaigrette|"
    r"balsamico|essig|maggi|flüssigwürze|speisewürze|würzpaste|brühpaste|sambal|harissa|gochujang|"
    r"miso(?:paste)?|currypaste|sardellenpaste|olivenpaste|tapenade|pesto|aioli|chutney|salsa|relish|"
    r"kapern|wasabi|meerrettich|olivenöl|rapsöl|sonnenblumenöl|sesamöl|chiliöl|kokosöl|erdnussöl|leinöl|"
    r"trüffelöl|bratöl|speiseöl|kräuteröl|knoblauchöl|honig|ahornsirup|agavendicksaft|marmelade|konfitüre|"
    r"erdnussbutter|erdnussmus|mandelmus|tahini|tahina|nutella|paprikapulver|kurkuma|zimt|currypulver|"
    r"kreuzkümmel|cumin|chiliflocken|cayenne|muskat|knoblauchpulver|zwiebelpulver|gemüsebrühe|"
    r"hühnerbrühe|rinderbrühe|brühwürfel|brühe|gemüsefond|soßenbinder|saucenbinder|speisestärke|"
    r"maisstärke|backpulver|natron|vanille(?:extrakt|zucker)?|gewürz(?:mischung|salz|pulver)?|hefeextrakt|"
    r"pfeffer(?:körner)?|meersalz|salz|zitronensaft|limettensaft)\b",
    re.IGNORECASE,
)

_DRY_SHELF_STABLE_BOX_RE = re.compile(
    r"(?:[a-zäöüß-]*)(?:spaghetti|penne|fusilli|rigatoni|tagliatelle|farfalle|makkaroni|lasagneplatten|"
    r"tortiglioni|orecchiette|orzo|kritharaki|pasta|nudeln?|nudelbox(?:en)?|nudelschachtel(?:n)?|"
    r"ramen(?:[-\s]?box)?|udon|soba|glasnudeln?|reisnudeln?|mie[-\s]?nudeln?|eiernudeln?|bandnudeln?|"
    r"fadennudeln?|suppennudeln?|bratnudeln?|wok[-\s]?nudeln?|yum\s*yum|buldak|nongshim|basmati(?:reis)?|"
    r"jasminreis|risottoreis|sushireis|vollkornreis|naturreis|langkornreis|wildreis|reis|linsen|"
    r"kichererbsen|trockenbohnen|couscous|bulgur|quinoa|polenta|grieß|haferflocken|porridge|müsli|"
    r"cornflakes|granola|weizenmehl|dinkelmehl|roggenmehl|kartoffelmehl|mandelmehl|kokosmehl|mehl|"
    r"speisestärke|maisstärke|paniermehl|panko|puderzucker|zucker|backpulver|natron|trockenhefe|"
    r"vanillezucker|kakao(?:pulver)?|kaffee(?:bohnen|pulver)?|espresso|kräutertee|grüntee|schwarztee|"
    r"matcha|tee|nüsse|mandeln|cashews|walnüsse|erdnüsse|sonnenblumenkerne|kürbiskerne|kerne|sesam|"
    r"chiasamen|leinsamen|kartoffelchips|chips|cracker|knäckebrot|zwieback|grissini|croutons|reiswaffeln|"
    r"schokolade)\b",
    re.IGNORECASE,
)

_PERISHABLE_WET_OR_FRESH_RE = re.compile(
    r"(?:^|[\s(/\-])(?:frisch(?:e[rsn]?)?|kühlregal|gekühlt|spätzle|schupfnudeln|tortellini|tortelloni|"
    r"ravioli|maultaschen|gnocchi|milchreis\s*(?:becher|frisch|fertig|sahne|apfel|zimt)|joghurt|pudding|"
    r"becher|salat|fertiggericht|dose|dosen|konserve|kokosmilch|passata|dosentomaten|"
    r"tomatenmark\s*\(?\s*dose|in\s+sauce|in\s+soße|zubereitet|gekocht)\b",
    re.IGNORECASE,
)

_FRESH_HERB_ONLY_RE = re.compile(
    r"\b(?:basilikum|koriander|petersilie|schnittlauch|dill|minze|rosmarin|thymian|oregano)\b",
    re.IGNORECASE,
)


def _extract_stock_dict(stock: dict[str, Any] | str | None) -> dict[str, Any]:
    if isinstance(stock, dict):
        return stock
    if isinstance(stock, str) and stock.strip():
        try:
            parsed = json.loads(stock)
            if isinstance(parsed, dict):
                return parsed
        except ValueError:
            pass
    return {}


def is_small_dose_condiment(
    name: str,
    *,
    storage_location: str = "",
) -> bool:
    low = (name or "").lower()
    if not low.strip():
        return False
    if _PERISHABLE_SAUCE_OR_DIP_RE.search(low):
        return False
    if re.search(r"\btomatenmark\b", low) and not re.search(r"\bdose\b", low):
        return True
    if _CONDIMENT_COMPOUND_RE.search(low):
        return True
    if re.search(r"\böl\b", low) and not re.search(
        r"\b(?:fisch|sardinen|thunfisch|oliven|tomaten|schafskäse|feta)\s+in\s+öl\b",
        low,
    ):
        return True
    if (storage_location or "").strip() == "Gewürzregal":
        return True
    return False


def is_dry_shelf_stable_food_item(
    name: str,
    *,
    category: str = "",
    storage_location: str = "",
    amount: str = "",
    stock: dict[str, Any] | str | None = None,
    notes: str = "",
) -> bool:
    stock_dict = _extract_stock_dict(stock)
    if stock_dict.get("isLeftover") or stock_dict.get("is_leftover"):
        return False
    text = f"{name or ''} {amount or ''} {notes or ''}".lower()
    if not text.strip():
        return False
    if _PERISHABLE_WET_OR_FRESH_RE.search(text):
        return False
    cat = (category or "").strip()
    if cat == "Kühlung (Milch/Fleisch/Tofu)" and not re.search(
        r"(?:nudelbox|spaghetti|penne|fusilli|pasta|reis|mehl|haferflocken|müsli|trocken)",
        text,
        re.IGNORECASE,
    ):
        return False
    if cat == "Frisch & Gemüse" and not re.search(
        r"(?:nudelbox|spaghetti|penne|fusilli|pasta|trocken|karton|box)",
        text,
        re.IGNORECASE,
    ):
        return False
    if (
        re.search(r"\berbsen\b", text, re.IGNORECASE)
        and not re.search(r"\btrocken", text, re.IGNORECASE)
        and (cat == "Tiefkühl" or (storage_location or "").strip() == "Gefrierfach")
    ):
        return False
    if _DRY_SHELF_STABLE_BOX_RE.search(text):
        return True
    if (
        re.search(r"\berbsen\b", text, re.IGNORECASE)
        and cat == "Trocken & Konserven"
        and not re.search(r"\bdose\b", text, re.IGNORECASE)
    ):
        return True
    pkg = detect_container_kind(name or "", apply_defaults=False)
    if (
        cat in ("Trocken & Konserven", "Asia / Spezial", "Snacks & Süßes")
        and pkg in ("carton", "bag")
        and not re.search(r"\b(?:brot|toast|brötchen|wrap|milch|drink|tomaten|sauce|soße|pesto)\b", text, re.IGNORECASE)
    ):
        return True
    return False


def is_shelf_stable_non_critical_item(
    name: str,
    *,
    category: str = "",
    storage_location: str = "",
    amount: str = "",
    stock: dict[str, Any] | str | None = None,
    notes: str = "",
) -> bool:
    cat = (category or "").strip()
    if cat in ("Haushalt & Drogerie", "Küche & Non-Food"):
        return True
    stock_dict = _extract_stock_dict(stock)
    if stock_dict.get("isLeftover") or stock_dict.get("is_leftover"):
        return False
    if is_dry_shelf_stable_food_item(
        name,
        category=cat,
        storage_location=storage_location,
        amount=amount,
        stock=stock_dict,
        notes=notes,
    ):
        return True
    text = f"{name or ''} {notes or ''}".lower()
    dried_herb = bool(re.search(r"\b(?:getrocknet|gerebelt|gemahlen|pulver|gewürz|glas|streuer)\b", text))
    if _FRESH_HERB_ONLY_RE.search(text) and not dried_herb and (
        cat == "Frisch & Gemüse" or (storage_location or "").strip() == "Kühlschrank"
    ):
        return False
    if is_small_dose_condiment(name, storage_location=storage_location):
        return True
    if cat in ("Frisch & Gemüse", "Kühlung (Milch/Fleisch/Tofu)"):
        return False
    if (
        cat == "Asia / Spezial"
        and re.search(r"(?:sauce|soße|paste|öl|oil|essig|tube|flasche|glas|pulver|gewürz)", text)
        and not _PERISHABLE_WET_OR_FRESH_RE.search(text)
    ):
        return True
    return False


def suggest_shelf_life_after_open(
    name: str,
    *,
    category: str = "",
    storage_location: str = "",
) -> int:
    low = (name or "").lower()
    detected_pkg = detect_container_kind(name or "", apply_defaults=True)
    loc = (storage_location or "").strip()
    cat = (category or "").strip()

    if loc == "Gefrierfach" or detected_pkg == "frozen" or cat == "Tiefkühl":
        return 90
    if "knoblauch" in low and not re.search(r"(?:pulver|salz|öl|paste|sauce|soße|dip)", low):
        return 14
    if re.search(r"(?:zwiebeln?|schalotten?)", low) and not re.search(r"(?:frühlingszwiebel|lauchzwiebel|silberzwiebel|pulver|röstzwiebel)", low):
        return 14
    if re.search(r"(?:kartoffeln?|speisekartoffeln?|süßkartoffeln?|drillinge)", low) and not re.search(r"(?:chips|salat|püree|brei|pommes)", low):
        return 14
    if re.search(r"frischmilch|vollmilch|weidemilch|buttermilch|\bmilch\b", low) and not re.search(r"(?:hafer|soja|mandel|reis|kokos|h-milch)", low):
        return 5
    if re.search(r"haferdrink|hafermilch|sojamilch|mandelmilch|h-milch", low):
        return 7
    if re.search(r"sahne|schmand|kokosmilch", low):
        return 4 if detected_pkg == "can" else 5
    if re.search(r"tofu|tempeh|seitan", low):
        return 5
    if re.search(r"hackfleisch|hähnchen|pute|fisch|lachs|thunfisch", low):
        return 3 if detected_pkg == "can" else 2
    if re.search(r"frischkäse|quark|joghurt|skyr|ricotta|mascarpone|crème fraîche|hüttenkäse", low):
        return 7
    if re.search(r"parmesan|grana padano|pecorino|bergkäse|hartkäse|butter|margarine", low):
        return 21
    if re.search(r"gouda|cheddar|emmental(?:er)?|schnittkäse|feta|mozzarella", low):
        return 10
    if re.search(r"(?:passata|passierte tomaten|dosentomaten|tomatensauce|tomatensoße|nudelsauce|nudelsoße|bolognese)", low):
        return 6 if detected_pkg == "jar" else 5
    if "pesto" in low:
        return 21 if detected_pkg == "jar" else 10
    if "tomatenmark" in low:
        return 5 if (detected_pkg == "can" or re.search(r"\bdose\b", low)) else 45
    if re.search(
        r"(?:sojasauce|sojasoße|teriyaki|essig|balsamico|öl\b|olivenöl|rapsöl|sonnenblumenöl|"
        r"sesamöl|chiliöl|kokosöl|sriracha|tabasco|worcester|maggi|flüssigwürze|zitronensaft|limettensaft)",
        low,
    ):
        return 240
    if re.search(r"(?:senf|ketchup|gewürzketchup|bbq|grillsauce)", low):
        return 180 if detected_pkg == "tube" else 150
    if re.search(r"(?:mayo|mayonnaise|remoulade|aioli)", low):
        return 90 if detected_pkg == "tube" else 75
    if re.search(
        r"(?:erdnussbutter|erdnussmus|mandelmus|tahini|honig|marmelade|konfitüre|misopaste|gochujang|"
        r"currypaste|würzpaste|sambal|harissa|hoisin|austernsoße|austernsauce|fischsauce|fischsoße|"
        r"sweet[\s-]*chili|chilisauce|chilisoße|chutney|essiggurken|gewürzgurken|oliven|silberzwiebeln|preiselbeeren|apfelmus)",
        low,
    ):
        return 150
    if is_small_dose_condiment(name, storage_location=loc):
        return 150
    if not _PERISHABLE_WET_OR_FRESH_RE.search(low) and _DRY_SHELF_STABLE_BOX_RE.search(low) and detected_pkg != "can":
        return 240
    if re.search(r"brot|toast|brötchen|wrap", low):
        return 5
    if detected_pkg == "tube":
        return 90
    if detected_pkg == "can":
        return 4
    if detected_pkg == "carton":
        if cat in ("Kühlung (Milch/Fleisch/Tofu)", "Frisch & Gemüse"):
            return 5
        if cat == "Getränke":
            return 7
        return 180
    if detected_pkg == "bag":
        if cat in ("Frisch & Gemüse", "Backwaren & Sonstiges"):
            return 6
        return 180
    if detected_pkg == "jar":
        return 120 if cat in ("Trocken & Konserven", "Asia / Spezial") else 14
    if detected_pkg == "bottle":
        return 7 if cat in ("Kühlung (Milch/Fleisch/Tofu)", "Getränke") else 180
    if cat in ("Trocken & Konserven", "Snacks & Süßes", "Asia / Spezial"):
        return 150
    return 6


def refresh_freshness_statuses(*, db_path: str | Path | None = None, today: date | None = None) -> int:
    updated = 0
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT id, name, amount, category, storage_location, stock_json, notes, status, expires_at FROM inventory WHERE expires_at != ''"
        ).fetchall()
        for row in rows:
            if is_shelf_stable_non_critical_item(
                str(row["name"] or ""),
                category=str(row["category"] or ""),
                storage_location=str(row["storage_location"] or ""),
                amount=str(row["amount"] or ""),
                stock=row["stock_json"],
                notes=str(row["notes"] or ""),
            ):
                next_status: str | None = URGENCY_STATUSES[2]
            else:
                next_status = status_from_expiry(row["expires_at"], today=today)
            if next_status and next_status != row["status"]:
                conn.execute("UPDATE inventory SET status = ? WHERE id = ?", (next_status, row["id"]))
                updated += 1
    return updated


def list_inventory(*, user_id: int = 1, db_path: str | Path | None = None) -> list[dict[str, Any]]:
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM inventory WHERE user_id = ? ORDER BY id DESC",
            (int(user_id),),
        ).fetchall()
    return [dict(r) for r in rows]


def add_inventory_item(
    name: str,
    *,
    user_id: int = 1,
    quantity: float = 1.0,
    amount: str = "",
    category: str = "Trocken & Konserven",
    status: str | None = None,
    shelf_life_days: int = 14,
    expires_at: str = "",
    image_url: str = "",
    stock_json: str = "",
    storage_location: str = "",
    store: str = "",
    price_eur: float | None = None,
    tags_json: str = "[]",
    notes: str = "",
    barcode: str = "",
    added_at: str = "",
    db_path: str | Path | None = None,
) -> int:
    clean_name = sanitize_product_name(name) or _WHITESPACE_RE.sub(" ", name.strip())
    if not clean_name:
        raise ValueError("Produktname darf nicht leer sein.")
    clean_stock = (stock_json or "").strip()
    clean_amount = (
        (amount or "").strip()[:160]
        if clean_stock
        else normalize_amount_with_fill_tag(amount, fallback_name=clean_name)
    )
    exp = expires_at.strip() or compute_expires_at(shelf_life_days)
    if is_shelf_stable_non_critical_item(
        clean_name,
        category=category,
        storage_location=storage_location,
        amount=clean_amount,
        stock=clean_stock,
        notes=notes,
    ):
        derived_status = URGENCY_STATUSES[2]
    else:
        derived_status = status or status_from_expiry(exp) or URGENCY_STATUSES[2]
    clean_price = round(max(0.0, float(price_eur)), 2) if price_eur is not None else None
    raw_digits = re.sub(r"[^0-9]", "", str(barcode or "").strip())
    clean_barcode = raw_digits if 8 <= len(raw_digits) <= 14 else ""
    clean_added_at = (added_at or "").strip()[:19]
    with get_connection(db_path) as conn:
        if clean_added_at:
            cur = conn.execute(
                """
                INSERT INTO inventory (
                    user_id, name, quantity, amount, category, status, shelf_life_days, expires_at,
                    image_url, stock_json, storage_location, store, price_eur, tags_json, notes, barcode, added_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    int(user_id),
                    clean_name,
                    round(max(0.01, float(quantity)), 2),
                    clean_amount,
                    category,
                    derived_status,
                    int(shelf_life_days),
                    exp,
                    image_url.strip(),
                    clean_stock,
                    (storage_location or "").strip()[:48],
                    (store or "").strip()[:60],
                    clean_price,
                    (tags_json or "[]").strip() or "[]",
                    (notes or "").strip()[:500],
                    clean_barcode,
                    clean_added_at,
                ),
            )
        else:
            cur = conn.execute(
                """
                INSERT INTO inventory (
                    user_id, name, quantity, amount, category, status, shelf_life_days, expires_at,
                    image_url, stock_json, storage_location, store, price_eur, tags_json, notes, barcode, added_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))
                """,
                (
                    int(user_id),
                    clean_name,
                    round(max(0.01, float(quantity)), 2),
                    clean_amount,
                    category,
                    derived_status,
                    int(shelf_life_days),
                    exp,
                    image_url.strip(),
                    clean_stock,
                    (storage_location or "").strip()[:48],
                    (store or "").strip()[:60],
                    clean_price,
                    (tags_json or "[]").strip() or "[]",
                    (notes or "").strip()[:500],
                    clean_barcode,
                ),
            )
        return int(cur.lastrowid)


def update_inventory_item(
    item_id: int,
    fields: dict[str, Any],
    *,
    user_id: int = 1,
    db_path: str | Path | None = None,
) -> None:
    allowed = {
        "name",
        "quantity",
        "amount",
        "category",
        "status",
        "shelf_life_days",
        "expires_at",
        "image_url",
        "stock_json",
        "storage_location",
        "store",
        "price_eur",
        "tags_json",
        "notes",
        "barcode",
    }
    has_structured_stock = bool(str(fields.get("stock_json") or "").strip())
    updates: dict[str, Any] = {}
    for key, val in fields.items():
        if key not in allowed:
            continue
        if key == "amount":
            updates[key] = (
                str(val or "").strip()[:160]
                if has_structured_stock
                else normalize_amount_with_fill_tag(str(val or ""), fallback_name=str(fields.get("name") or ""))
            )
        elif key == "name":
            raw_n = str(val or "").strip()
            updates[key] = sanitize_product_name(raw_n) or _WHITESPACE_RE.sub(" ", raw_n)
        elif key == "quantity":
            updates[key] = round(max(0.01, float(val)), 2)
        elif key == "price_eur":
            updates[key] = round(max(0.0, float(val)), 2) if val is not None else None
        elif key == "storage_location":
            updates[key] = str(val or "").strip()[:48]
        elif key == "store":
            updates[key] = str(val or "").strip()[:60]
        elif key == "notes":
            updates[key] = str(val or "").strip()[:500]
        elif key == "stock_json":
            updates[key] = str(val or "").strip()
        elif key == "tags_json":
            updates[key] = str(val or "[]").strip() or "[]"
        elif key == "barcode":
            raw_digits = re.sub(r"[^0-9]", "", str(val or "").strip())
            updates[key] = raw_digits if 8 <= len(raw_digits) <= 14 else ""
        else:
            updates[key] = val
    if not updates:
        return
    clauses = ", ".join(f"{col} = ?" for col in updates)
    params = [*updates.values(), int(item_id), int(user_id)]
    with get_connection(db_path) as conn:
        conn.execute(f"UPDATE inventory SET {clauses} WHERE id = ? AND user_id = ?", params)


def delete_inventory_item(item_id: int, *, user_id: int = 1, db_path: str | Path | None = None) -> None:
    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM inventory WHERE id = ? AND user_id = ?", (int(item_id), int(user_id)))


def consume_one_unit(item_id: int, *, user_id: int = 1, db_path: str | Path | None = None) -> bool:
    """Verringert quantity um 1; löscht den Eintrag, wenn <= 0."""
    uid = int(user_id)
    iid = int(item_id)
    with get_connection(db_path) as conn:
        row = conn.execute("SELECT quantity FROM inventory WHERE id = ? AND user_id = ?", (iid, uid)).fetchone()
        if not row:
            return False
        next_qty = round(float(row["quantity"]) - 1.0, 2)
        if next_qty <= 0:
            conn.execute("DELETE FROM inventory WHERE id = ? AND user_id = ?", (iid, uid))
        else:
            conn.execute("UPDATE inventory SET quantity = ? WHERE id = ? AND user_id = ?", (next_qty, iid, uid))
    return True


def mark_item_opened(
    item_id: int,
    *,
    user_id: int = 1,
    open_shelf_life_days: int | None = None,
    db_path: str | Path | None = None,
) -> None:
    uid = int(user_id)
    iid = int(item_id)
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT name, amount, category, storage_location, stock_json, notes, expires_at FROM inventory WHERE id = ? AND user_id = ?",
            (iid, uid),
        ).fetchone()
        if not row:
            return
        cur_tag = extract_fill_tag(row["amount"])
        next_amount = normalize_amount_with_fill_tag(row["amount"], cur_tag if cur_tag and cur_tag != "voll" else "¾ voll")
        effective_open_days = (
            max(1, int(open_shelf_life_days))
            if open_shelf_life_days is not None
            else suggest_shelf_life_after_open(
                str(row["name"] or ""),
                category=str(row["category"] or ""),
                storage_location=str(row["storage_location"] or ""),
            )
        )
        short_exp = compute_expires_at(effective_open_days)
        cur_exp = str(row["expires_at"] or "").strip() or short_exp
        non_critical = is_shelf_stable_non_critical_item(
            str(row["name"] or ""),
            category=str(row["category"] or ""),
            storage_location=str(row["storage_location"] or ""),
            amount=next_amount,
            stock=row["stock_json"],
            notes=str(row["notes"] or ""),
        )
        if non_critical:
            next_exp = max(cur_exp, short_exp) if cur_exp < compute_expires_at(14) else min(cur_exp, short_exp)
            next_status = URGENCY_STATUSES[2]
        else:
            next_exp = min(cur_exp, short_exp)
            next_status = status_from_expiry(next_exp) or URGENCY_STATUSES[1]
        conn.execute(
            "UPDATE inventory SET amount = ?, expires_at = ?, status = ? WHERE id = ? AND user_id = ?",
            (next_amount, next_exp, next_status, iid, uid),
        )


_FROZEN_ICE_CREAM_RE = re.compile(
    r"\b(?:joghurt\s*eis|joghurteis|fruchteis|milcheis|speiseeis|eiscreme)\b",
    re.IGNORECASE,
)
_RECEIPT_PRICE_NOISE_RE = re.compile(
    r"(?:€|\beur\b|\beuro\b|\d{1,4}[.,]\d{2}\s*[x×*])",
    re.IGNORECASE,
)


def preview_inventory_cleanup(*, user_id: int = 1, db_path: str | Path | None = None) -> dict[str, Any]:
    items = list_inventory(user_id=user_id, db_path=db_path)
    normalized_changes: list[tuple[int, str, str]] = []
    name_changes: list[tuple[int, str, str, str, str]] = []
    groups: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for item in items:
        orig_name = str(item.get("name") or "")
        clean_name = sanitize_product_name(orig_name) or _WHITESPACE_RE.sub(" ", orig_name.strip())
        norm_amt = normalize_amount_with_fill_tag(str(item.get("amount") or ""), fallback_name=clean_name)
        orig_cat = str(item.get("category") or "")
        next_cat = repair_inventory_category(clean_name, orig_cat)
        if clean_name != orig_name or next_cat != orig_cat:
            name_changes.append((int(item["id"]), orig_name, clean_name, orig_cat, next_cat))
        if norm_amt != item["amount"]:
            normalized_changes.append((int(item["id"]), str(item["amount"]), norm_amt))
        key = (normalize_name_key(clean_name), norm_amt.lower())
        groups.setdefault(key, []).append(item)
    duplicate_groups = [grp for grp in groups.values() if len(grp) > 1]
    return {
        "normalized_count": len(normalized_changes) + len(name_changes),
        "normalized_changes": normalized_changes,
        "name_changes": name_changes,
        "duplicate_groups": duplicate_groups,
        "merge_remove_count": sum(len(grp) - 1 for grp in duplicate_groups),
    }


def repair_corrupted_inventory_items(*, user_id: int = 1, db_path: str | Path | None = None) -> int:
    """Repariert verrauschte Kassenbon-/Barcode-Namen, durchgerutschte Preis-Mengen und falsche dm/Licht-Fotos."""
    uid = int(user_id)
    items = list_inventory(user_id=uid, db_path=db_path)
    repaired = 0
    with get_connection(db_path) as conn:
        for item in items:
            orig_name = str(item.get("name") or "")
            clean_name = sanitize_product_name(orig_name) or _WHITESPACE_RE.sub(" ", orig_name.strip())
            orig_amt = str(item.get("amount") or "")
            clean_amt = (
                orig_amt
                if str(item.get("stock_json") or "").strip()
                else normalize_amount_with_fill_tag(orig_amt, fallback_name=clean_name)
            )
            orig_cat = str(item.get("category") or "")
            next_cat = repair_inventory_category(clean_name, orig_cat)
            raw_img = str(item.get("image_url") or "").strip()
            name_changed = clean_name != orig_name
            had_receipt_noise = bool(_RECEIPT_PRICE_NOISE_RE.search(orig_name))
            is_dm_url = "dm-static.com" in raw_img.lower()
            clear_img = bool(raw_img) and (
                (name_changed and (had_receipt_noise or not raw_img.startswith("data/user_")))
                or (is_dm_url and not is_non_food_lighting_or_hardware(clean_name))
                or (not is_non_food_lighting_or_hardware(clean_name) and is_non_food_lighting_or_hardware(raw_img))
            )
            next_img = "" if clear_img else raw_img
            if name_changed or clean_amt != orig_amt or next_cat != orig_cat or next_img != raw_img:
                conn.execute(
                    "UPDATE inventory SET name = ?, amount = ?, category = ?, image_url = ? WHERE id = ? AND user_id = ?",
                    (clean_name, clean_amt, next_cat, next_img, int(item["id"]), uid),
                )
                repaired += 1
    return repaired


def apply_inventory_cleanup(*, user_id: int = 1, db_path: str | Path | None = None) -> dict[str, int]:
    uid = int(user_id)
    repaired = repair_corrupted_inventory_items(user_id=uid, db_path=db_path)
    plan = preview_inventory_cleanup(user_id=uid, db_path=db_path)
    with get_connection(db_path) as conn:
        for item_id, _, norm_amt in plan["normalized_changes"]:
            conn.execute("UPDATE inventory SET amount = ? WHERE id = ? AND user_id = ?", (norm_amt, int(item_id), uid))
        merged = 0
        for grp in plan["duplicate_groups"]:
            ordered = sorted(grp, key=lambda r: (r["expires_at"] or "9999-12-31", r["id"]))
            keeper = ordered[0]
            total_qty = round(sum(float(r["quantity"]) for r in ordered), 2)
            image_url = next((r["image_url"] for r in ordered if r["image_url"]), "")
            conn.execute(
                "UPDATE inventory SET quantity = ?, image_url = ? WHERE id = ? AND user_id = ?",
                (total_qty, image_url, int(keeper["id"]), uid),
            )
            for dup in ordered[1:]:
                conn.execute("DELETE FROM inventory WHERE id = ? AND user_id = ?", (int(dup["id"]), uid))
                merged += 1
    return {"normalized": len(plan["normalized_changes"]) + repaired, "merged": merged}


def apply_recipe_pantry_updates(
    used_names: list[str],
    *,
    user_id: int = 1,
    db_path: str | Path | None = None,
) -> list[str]:
    """Zieht verbrauchte Rezeptzutaten behutsam (1 Einheit) aus dem Vorrat ab."""
    touched: list[str] = []
    if not used_names:
        return touched
    items = list_inventory(user_id=user_id, db_path=db_path)
    for raw_used in used_names:
        needle = normalize_name_key(raw_used)
        if len(needle) < 2:
            continue
        match = next(
            (it for it in items if needle in normalize_name_key(it["name"]) or normalize_name_key(it["name"]) in needle),
            None,
        )
        if not match:
            continue
        consume_one_unit(int(match["id"]), user_id=user_id, db_path=db_path)
        touched.append(match["name"])
    return touched
