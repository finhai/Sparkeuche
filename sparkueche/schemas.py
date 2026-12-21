"""Pydantic-v2-Schemas mit defensiven Validatoren sowie unveränderliche Dataclasses."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from config import (
    DEFAULT_LOCATION_HINT,
    DEFAULT_OLLAMA_BASE_URL,
    DEFAULT_RECIPE_MODEL,
    DEFAULT_SEARXNG_URL,
    DEFAULT_VISION_MODEL,
    DIET_OPTIONS,
    INVENTORY_CATEGORIES,
    URGENCY_STATUSES,
    ensure_ollama_prefix,
)
from services.offers.base import infer_inventory_category, repair_inventory_category

_PRICE_RE = re.compile(r"-?\d+(?:[.,]\d+)?")


def parse_german_float(value: Any, default: float = 0.0) -> float:
    """Parst deutsche oder englische Preis-/Mengenangaben wie '1,99 €' sicher."""
    if value is None or isinstance(value, bool):
        return default
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace("\xa0", " ").replace("€", "").replace("EUR", "")
    # Tausenderpunkt bei Mustern wie 1.250,50 entfernen
    if "," in text and "." in text and text.rfind(",") > text.rfind("."):
        text = text.replace(".", "")
    match = _PRICE_RE.search(text)
    if not match:
        return default
    try:
        return float(match.group(0).replace(",", "."))
    except ValueError:
        return default


def coerce_str(value: Any, default: str = "") -> str:
    if value is None:
        return default
    return str(value).strip()


def normalize_urgency_status(value: Any) -> str:
    raw = coerce_str(value).lower()
    if raw in {s.lower() for s in URGENCY_STATUSES}:
        for s in URGENCY_STATUSES:
            if s.lower() == raw:
                return s
    if any(tok in raw for tok in ("krit", "dring", "heute", "morgen", "rot", "urgent", "sofort")):
        return URGENCY_STATUSES[0]
    if any(tok in raw for tok in ("bald", "woche", "gelb", "soon", "offen", "angebrochen")):
        return URGENCY_STATUSES[1]
    return URGENCY_STATUSES[2]


_INV_FRESH_CAT_RE = re.compile(r"(?:^|[^a-zäöüß0-9])(?:gemüse|gemuese|obst|salat|frisch|kräuter|kraeuter)(?=$|[^a-zäöüß0-9])", re.IGNORECASE)
_INV_CHILLED_CAT_RE = re.compile(
    r"(?:^|[^a-zäöüß0-9])(?:kühl\w*|kuehl\w*|milch|vollmilch|frischmilch|käse|kaese|joghurt|quark|skyr|schmand|fleisch|wurst|tofu|ei|eier|freilandeier|butter|margarine|lachs|fisch)(?=$|[^a-zäöüß0-9])",
    re.IGNORECASE,
)
_INV_ASIA_CAT_RE = re.compile(
    r"(?:^|[^a-zäöüß0-9])(?:asia|spezial|sojasauce|sojasoße|kokosmilch|currypaste|ramen|udon|miso|wasabi|kimchi|gochujang|sriracha|teriyaki)(?=$|[^a-zäöüß0-9])",
    re.IGNORECASE,
)
_INV_FROZEN_CAT_RE = re.compile(
    r"(?:^|[^a-zäöüß0-9])(?:tiefkühl\w*|tiefkuehl\w*|tiefgefroren\w*|tk|eiscreme|speiseeis|joghurteis|joghurt\s*eis|fruchteis|milcheis|frozen)(?=$|[^a-zäöüß0-9])",
    re.IGNORECASE,
)
_INV_SNACK_CAT_RE = re.compile(
    r"(?:^|[^a-zäöüß0-9])(?:snacks?|süß\w*|suess\w*|chips|schoko\w*|keks\w*|gummi\w*|riegel|nutella|nuss-nougat\w*|pudding|dessert)(?=$|[^a-zäöüß0-9])",
    re.IGNORECASE,
)
_INV_DRINK_CAT_RE = re.compile(
    r"(?:^|[^a-zäöüß0-9])(?:getränk\w*|getraenk\w*|mineralwasser|wasser|apfelsaft|orangensaft|saft|schorle|cola|limo|limonade|bier|wein|rotwein|weißwein|prosecco|tee|kaffee|espresso|cappuccino)(?=$|[^a-zäöüß0-9])",
    re.IGNORECASE,
)
_INV_BAKERY_CAT_RE = re.compile(
    r"(?:^|[^a-zäöüß0-9])(?:brot|vollkornbrot|brötchen|broetchen|backwaren|toast|semmel|brezel|baguette|croissant|kuchen|tortilla|wrap\w*)(?=$|[^a-zäöüß0-9])",
    re.IGNORECASE,
)
_INV_HOUSEHOLD_CAT_RE = re.compile(
    r"(?:^|[^a-zäöüß0-9])(?:haushalt\s*&\s*drogerie|waschmittel|weichspüler|allzweckreiniger|reiniger|putzmittel|drogerie|pflege|shampoo|duschgel|seife|handseife|toilettenpapier|klopapier|küchenrolle|zahnpasta|deodorant|deo|hygiene)(?=$|[^a-zäöüß0-9])",
    re.IGNORECASE,
)
_INV_NONFOOD_CAT_RE = re.compile(
    r"(?:^|[^a-zäöüß0-9])(?:küche\s*&\s*non-food|kueche\s*&\s*non-food|bratpfanne|kochtopf|topfset|non-food|nonfood|werkzeug|technik|batterie\w*|garten|blumenerde|textil\w*|katzenfutter|hundefutter|backpapier|alufolie)(?=$|[^a-zäöüß0-9])",
    re.IGNORECASE,
)


def normalize_inventory_category(value: Any) -> str:
    raw = coerce_str(value).lower()
    for cat in INVENTORY_CATEGORIES:
        if cat.lower() == raw:
            return cat
    if _INV_HOUSEHOLD_CAT_RE.search(raw):
        return "Haushalt & Drogerie"
    if _INV_NONFOOD_CAT_RE.search(raw):
        return "Küche & Non-Food"
    if _INV_FROZEN_CAT_RE.search(raw):
        return "Tiefkühl"
    if _INV_ASIA_CAT_RE.search(raw):
        return "Asia / Spezial"
    if _INV_DRINK_CAT_RE.search(raw):
        return "Getränke"
    if _INV_SNACK_CAT_RE.search(raw):
        return "Snacks & Süßes"
    if _INV_CHILLED_CAT_RE.search(raw):
        return "Kühlung (Milch/Fleisch/Tofu)"
    if _INV_BAKERY_CAT_RE.search(raw):
        return "Backwaren & Sonstiges"
    if _INV_FRESH_CAT_RE.search(raw):
        return "Frisch & Gemüse"
    inferred_cat, _, _ = infer_inventory_category(raw)
    return inferred_cat


OfferCategoryLiteral = Literal[
    "Kochen",
    "Snacks & Getränke",
    "Haushalt & Reinigung",
    "Drogerie & Pflege",
    "Küche & Wohnen",
    "Technik, Freizeit & Sonstiges",
]

_OFFER_CAT_HH_RE = re.compile(
    r"(?:^|[^a-zäöüß0-9])(?:haushalt|reinig\w*|waschmittel|spülmittel|spuelmittel|putzmittel|toilettenpapier|küchenrolle)(?=$|[^a-zäöüß0-9])",
    re.IGNORECASE,
)
_OFFER_CAT_DRUG_RE = re.compile(
    r"(?:^|[^a-zäöüß0-9])(?:drogerie|pflege|kosmetik|shampoo|duschgel|hygiene|zahnpasta|deodorant)(?=$|[^a-zäöüß0-9])",
    re.IGNORECASE,
)
_OFFER_CAT_KITCHEN_RE = re.compile(
    r"(?:^|[^a-zäöüß0-9])(?:küche|kueche|wohnen|bratpfanne|kochtopf|geschirr|haushaltswaren|küchenhelfer|textil\w*)(?=$|[^a-zäöüß0-9])",
    re.IGNORECASE,
)
_OFFER_CAT_TECH_RE = re.compile(
    r"(?:^|[^a-zäöüß0-9])(?:technik|freizeit|garten|werkzeug|non-food|nonfood|tierbedarf|kleidung|batterie\w*)(?=$|[^a-zäöüß0-9])",
    re.IGNORECASE,
)
_OFFER_CAT_SNACK_RE = re.compile(
    r"(?:^|[^a-zäöüß0-9])(?:snacks?|süß\w*|suess\w*|getränk\w*|getraenk\w*|drinks?|chips|schoko\w*|limo|limonade|cola|bier|wein|prosecco)(?=$|[^a-zäöüß0-9])",
    re.IGNORECASE,
)


def normalize_offer_category(value: Any) -> OfferCategoryLiteral:
    raw = coerce_str(value).lower()
    if raw == "kochen":
        return "Kochen"
    if _OFFER_CAT_HH_RE.search(raw):
        return "Haushalt & Reinigung"
    if _OFFER_CAT_DRUG_RE.search(raw):
        return "Drogerie & Pflege"
    if _OFFER_CAT_KITCHEN_RE.search(raw):
        return "Küche & Wohnen"
    if _OFFER_CAT_TECH_RE.search(raw):
        return "Technik, Freizeit & Sonstiges"
    if _OFFER_CAT_SNACK_RE.search(raw):
        return "Snacks & Getränke"
    return "Kochen"


def normalize_ingredient_match_status(
    value: Any,
) -> Literal["vorrat", "ersetzt", "fehlt", "optional_weggelassen"]:
    raw = coerce_str(value).lower().replace("-", "_").replace(" ", "_")
    if raw in ("vorrat", "vorhanden", "da", "pantry", "home", "in_stock"):
        return "vorrat"
    if raw in ("ersetzt", "ersatz", "alternative", "replaced", "swapped"):
        return "ersetzt"
    if raw in ("optional_weggelassen", "optional", "weggelassen", "omitted", "skip"):
        return "optional_weggelassen"
    return "fehlt"


class ExtractedOffer(BaseModel):
    store: str = ""
    product: str = ""
    price: float = 0.0
    unit: str = ""
    base_price: str = ""
    valid_until: str = ""
    offer_category: OfferCategoryLiteral = "Kochen"
    image_url: str = ""

    @field_validator("store", "product", "unit", "base_price", "valid_until", "image_url", mode="before")
    @classmethod
    def _clean_text(cls, value: Any) -> str:
        return coerce_str(value)

    @field_validator("price", mode="before")
    @classmethod
    def _clean_price(cls, value: Any) -> float:
        parsed = parse_german_float(value, default=0.0)
        return round(max(0.0, parsed), 2)

    @field_validator("offer_category", mode="before")
    @classmethod
    def _clean_offer_cat(cls, value: Any) -> OfferCategoryLiteral:
        return normalize_offer_category(value)


class OfferList(BaseModel):
    offers: list[ExtractedOffer] = Field(default_factory=list)

    @field_validator("offers", mode="before")
    @classmethod
    def _clean_offers(cls, value: Any) -> list[Any]:
        return value if isinstance(value, list) else []


class ScannedFoodItem(BaseModel):
    name: str = ""
    quantity: float = 1.0
    amount: str = ""
    category: str = "Trocken & Konserven"
    status: str = URGENCY_STATUSES[2]
    shelf_life_days: int = 14
    price_eur: float = 0.0
    budget_category: str = "🍳 Kochen & Grundnahrungsmittel"
    is_opened: bool = False
    bbox: list[int] | None = None
    image_url: str = ""

    @field_validator("name", "amount", "budget_category", "image_url", mode="before")
    @classmethod
    def _clean_str(cls, value: Any) -> str:
        return coerce_str(value)

    @field_validator("quantity", mode="before")
    @classmethod
    def _clean_qty(cls, value: Any) -> float:
        qty = parse_german_float(value, default=1.0)
        return max(0.1, round(qty, 2))

    @field_validator("price_eur", mode="before")
    @classmethod
    def _clean_price(cls, value: Any) -> float:
        return round(max(0.0, parse_german_float(value, default=0.0)), 2)

    @field_validator("shelf_life_days", mode="before")
    @classmethod
    def _clean_days(cls, value: Any) -> int:
        days = int(round(parse_german_float(value, default=14.0)))
        return max(1, min(days, 1825))

    @field_validator("category", mode="before")
    @classmethod
    def _clean_cat(cls, value: Any) -> str:
        return normalize_inventory_category(value)

    @field_validator("status", mode="before")
    @classmethod
    def _clean_status(cls, value: Any) -> str:
        return normalize_urgency_status(value)

    @field_validator("is_opened", mode="before")
    @classmethod
    def _clean_opened(cls, value: Any) -> bool:
        if isinstance(value, bool):
            return value
        return coerce_str(value).lower() in ("true", "1", "ja", "yes", "offen", "angebrochen")

    @field_validator("bbox", mode="before")
    @classmethod
    def _clean_bbox(cls, value: Any) -> list[int] | None:
        if not isinstance(value, (list, tuple)) or len(value) != 4:
            return None
        coords = [max(0, min(1000, int(round(parse_german_float(c, default=0.0))))) for c in value]
        if coords[2] <= coords[0] or coords[3] <= coords[1]:
            return None
        return coords

    @model_validator(mode="after")
    def _sanitize_fields(self) -> ScannedFoodItem:
        from db.inventory_repo import sanitize_amount_label
        from services.ingredient_icons import sanitize_product_name

        clean_name = sanitize_product_name(self.name) or self.name
        self.name = clean_name
        self.amount = sanitize_amount_label(self.amount, fallback_name=clean_name) or self.amount
        self.category = repair_inventory_category(clean_name, self.category)
        return self


class ReceiptScanResult(BaseModel):
    store: str = ""
    source_label: str = ""
    receipt_date: str = ""
    is_payment_slip_only: bool = False
    items: list[ScannedFoodItem] = Field(default_factory=list)
    cooking_total_eur: float = 0.0
    snacks_total_eur: float = 0.0
    other_food_total_eur: float = 0.0
    excluded_note: str = ""
    raw_ocr_text: str = ""
    printed_total_eur: float = 0.0
    parsed_items_total_eur: float = 0.0
    reconciled_total_eur: float = 0.0
    checksum_diff_eur: float = 0.0
    checksum_status: str = "unknown"
    ocr_engine: str = ""
    rotation_applied: int = 0

    @model_validator(mode="before")
    @classmethod
    def _detect_raw_payment_slip(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        raw_items = data.get("items")
        has_items = isinstance(raw_items, list) and len(raw_items) > 0
        raw_header = f"{data.get('store') or ''} {data.get('source_label') or ''}".lower()
        if not has_items and any(
            tok in raw_header
            for tok in ("kunde-billeg", "kunden-beleg", "kundenbeleg", "ec-beleg", "zahlungsbeleg", "kartenzahlung", "girocard")
        ):
            data = dict(data)
            data["is_payment_slip_only"] = True
        return data

    @field_validator("store", "source_label", "excluded_note", mode="before")
    @classmethod
    def _clean_str(cls, value: Any) -> str:
        return coerce_str(value)

    @field_validator("is_payment_slip_only", mode="before")
    @classmethod
    def _clean_slip_flag(cls, value: Any) -> bool:
        if isinstance(value, bool):
            return value
        return coerce_str(value).lower() in ("true", "1", "ja", "yes")

    @field_validator("cooking_total_eur", "snacks_total_eur", "other_food_total_eur", mode="before")
    @classmethod
    def _clean_total(cls, value: Any) -> float:
        return round(max(0.0, parse_german_float(value, default=0.0)), 2)

    @field_validator("items", mode="before")
    @classmethod
    def _clean_items(cls, value: Any) -> list[Any]:
        return value if isinstance(value, list) else []

    @model_validator(mode="after")
    def _sanitize_store_note_and_totals(self) -> ReceiptScanResult:
        from services.receipt_enhance import sanitize_excluded_note, sanitize_receipt_store

        clean_store = sanitize_receipt_store(self.store, self.source_label, items=self.items)
        self.store = clean_store
        self.source_label = clean_store
        self.excluded_note = sanitize_excluded_note(self.excluded_note)

        if self.items:
            c_sum = 0.0
            s_sum = 0.0
            o_sum = 0.0
            for it in self.items:
                p = round(max(0.0, float(it.price_eur or 0.0)), 2)
                if p <= 0.0:
                    continue
                bcat = (it.budget_category or "").lower()
                inv_cat = (it.category or "").lower()
                if "snack" in bcat or "getränk" in bcat or "snack" in inv_cat or "getränk" in inv_cat:
                    s_sum += p
                elif "auswärts" in bcat or "sonstig" in bcat or "bäcker" in bcat:
                    o_sum += p
                else:
                    c_sum += p
            items_total = round(c_sum + s_sum + o_sum, 2)
            reported_total = round(self.cooking_total_eur + self.snacks_total_eur + self.other_food_total_eur, 2)
            if items_total > 0.0 and (
                reported_total <= 0.0 or abs(reported_total - items_total) > max(1.0, items_total * 0.15)
            ):
                self.cooking_total_eur = round(c_sum, 2)
                self.snacks_total_eur = round(s_sum, 2)
                self.other_food_total_eur = round(o_sum, 2)
        return self


class ProductScanResult(BaseModel):
    items: list[ScannedFoodItem] = Field(default_factory=list)
    notes: str = ""

    @field_validator("notes", mode="before")
    @classmethod
    def _clean_notes(cls, value: Any) -> str:
        return coerce_str(value)

    @field_validator("items", mode="before")
    @classmethod
    def _clean_items(cls, value: Any) -> list[Any]:
        return value if isinstance(value, list) else []


class RecipeIngredientMatch(BaseModel):
    name: str = ""
    amount: str = ""
    status: Literal["vorrat", "ersetzt", "fehlt", "optional_weggelassen"] = "vorrat"
    pantry_item_name: str = ""
    note: str = ""

    @field_validator("name", "amount", "pantry_item_name", "note", mode="before")
    @classmethod
    def _clean_str(cls, value: Any) -> str:
        return coerce_str(value)

    @field_validator("status", mode="before")
    @classmethod
    def _clean_status(cls, value: Any) -> Literal["vorrat", "ersetzt", "fehlt", "optional_weggelassen"]:
        return normalize_ingredient_match_status(value)


class StructuredRecipeCard(BaseModel):
    title: str = ""
    prep_time: str = "20 Min."
    servings: int = 2
    estimated_extra_cost_eur: float = 0.0
    summary: str = ""
    ingredients: list[RecipeIngredientMatch] = Field(default_factory=list)
    steps: list[str] = Field(default_factory=list)
    used_ingredients: list[str] = Field(default_factory=list)
    missing_ingredients: list[str] = Field(default_factory=list)
    equipment_notes: str = ""
    source_url: str = ""
    source_title: str = ""

    @field_validator("title", "prep_time", "summary", "equipment_notes", "source_url", "source_title", mode="before")
    @classmethod
    def _clean_str(cls, value: Any) -> str:
        return coerce_str(value)

    @field_validator("servings", mode="before")
    @classmethod
    def _clean_servings(cls, value: Any) -> int:
        return max(1, min(12, int(round(parse_german_float(value, default=2.0)))))

    @field_validator("estimated_extra_cost_eur", mode="before")
    @classmethod
    def _clean_cost(cls, value: Any) -> float:
        return round(max(0.0, parse_german_float(value, default=0.0)), 2)

    @field_validator("steps", "used_ingredients", "missing_ingredients", mode="before")
    @classmethod
    def _clean_str_list(cls, value: Any) -> list[str]:
        if not isinstance(value, list):
            return []
        return [coerce_str(v) for v in value if coerce_str(v)]

    @field_validator("ingredients", mode="before")
    @classmethod
    def _clean_ingredients(cls, value: Any) -> list[Any]:
        return value if isinstance(value, list) else []


class StructuredRecipeList(BaseModel):
    recipes: list[StructuredRecipeCard] = Field(default_factory=list)
    two_meal_combo: list[str] = Field(default_factory=list)
    combo_explanation: str = ""

    @field_validator("recipes", mode="before")
    @classmethod
    def _clean_recipes(cls, value: Any) -> list[Any]:
        return value if isinstance(value, list) else []

    @field_validator("two_meal_combo", mode="before")
    @classmethod
    def _clean_combo(cls, value: Any) -> list[str]:
        if not isinstance(value, list):
            return []
        return [coerce_str(v) for v in value if coerce_str(v)]

    @field_validator("combo_explanation", mode="before")
    @classmethod
    def _clean_explanation(cls, value: Any) -> str:
        return coerce_str(value)


class StructuredMealDay(BaseModel):
    day: str = ""
    date_iso: str = ""
    meal_title: str = ""
    prep_time: str = "25 Min."
    servings: int = 2
    estimated_cost_eur: float = 0.0
    store_hint: str = ""
    used_from_pantry: list[str] = Field(default_factory=list)
    buy_items: list[str] = Field(default_factory=list)
    notes: str = ""

    @field_validator("day", "date_iso", "meal_title", "prep_time", "store_hint", "notes", mode="before")
    @classmethod
    def _clean_str(cls, value: Any) -> str:
        return coerce_str(value)

    @field_validator("servings", mode="before")
    @classmethod
    def _clean_servings(cls, value: Any) -> int:
        return max(1, min(12, int(round(parse_german_float(value, default=2.0)))))

    @field_validator("estimated_cost_eur", mode="before")
    @classmethod
    def _clean_cost(cls, value: Any) -> float:
        return round(max(0.0, parse_german_float(value, default=0.0)), 2)

    @field_validator("used_from_pantry", "buy_items", mode="before")
    @classmethod
    def _clean_list(cls, value: Any) -> list[str]:
        if not isinstance(value, list):
            return []
        return [coerce_str(v) for v in value if coerce_str(v)]


class StructuredMealPlan(BaseModel):
    week_summary: str = ""
    detour_recommendation: str = ""
    estimated_total_eur: float = 0.0
    days: list[StructuredMealDay] = Field(default_factory=list)
    shopping_items: list[dict[str, Any]] = Field(default_factory=list)

    @field_validator("week_summary", "detour_recommendation", mode="before")
    @classmethod
    def _clean_str(cls, value: Any) -> str:
        return coerce_str(value)

    @field_validator("estimated_total_eur", mode="before")
    @classmethod
    def _clean_total(cls, value: Any) -> float:
        return round(max(0.0, parse_german_float(value, default=0.0)), 2)

    @field_validator("days", "shopping_items", mode="before")
    @classmethod
    def _clean_list(cls, value: Any) -> list[Any]:
        return value if isinstance(value, list) else []


_RECEIPT_TOKENS = ("receipt", "kassenbon", "kassenzettel", "bon", "quittung", "rechnung", "beleg")
_FLYER_TOKENS = ("flyer", "prospekt", "werbung", "angebot", "handzettel", "katalog", "sale", "rabatt", "plakat")


def normalize_scan_type(value: Any) -> Literal["receipt", "product", "flyer"]:
    """Normalisiert deutsch- oder englischsprachige Scan-Typen auf receipt, flyer oder product."""
    raw = coerce_str(value).lower()
    if raw in ("receipt", "product", "flyer"):
        return raw  # type: ignore[return-value]
    if any(tok in raw for tok in _RECEIPT_TOKENS):
        return "receipt"
    if any(tok in raw for tok in _FLYER_TOKENS):
        return "flyer"
    return "product"


class ScanClassification(BaseModel):
    scan_type: Literal["receipt", "product", "flyer"] = "product"
    detected_store: str = ""
    confidence: float = 0.0
    reason: str = ""

    @field_validator("scan_type", mode="before")
    @classmethod
    def _clean_scan_type(cls, value: Any) -> str:
        return normalize_scan_type(value)

    @field_validator("detected_store", "reason", mode="before")
    @classmethod
    def _clean_text(cls, value: Any) -> str:
        return coerce_str(value)[:80]

    @field_validator("confidence", mode="before")
    @classmethod
    def _clean_confidence(cls, value: Any) -> float:
        val = parse_german_float(value, default=0.0)
        return round(min(1.0, max(0.0, val)), 2)


class ApplianceSpecModel(BaseModel):
    key: str = ""
    label: str = ""
    value: str = ""
    unit: str = ""
    estimated: bool = False

    @field_validator("key", "label", "value", "unit", mode="before")
    @classmethod
    def _clean_text(cls, value: Any) -> str:
        return coerce_str(value)[:80]

    @field_validator("estimated", mode="before")
    @classmethod
    def _clean_estimated(cls, value: Any) -> bool:
        if isinstance(value, bool):
            return value
        return coerce_str(value).lower() in ("true", "1", "ja", "yes", "estimated", "geschätzt")


class ApplianceQuestionModel(BaseModel):
    key: str = ""
    label: str = ""
    unit: str = ""
    options: list[str] = Field(default_factory=list)
    estimated_value: str = ""
    help_text: str = ""

    @field_validator("key", "label", "unit", "estimated_value", "help_text", mode="before")
    @classmethod
    def _clean_text(cls, value: Any) -> str:
        return coerce_str(value)[:120]

    @field_validator("options", mode="before")
    @classmethod
    def _clean_options(cls, value: Any) -> list[str]:
        if not isinstance(value, list):
            return []
        return [coerce_str(v)[:60] for v in value if coerce_str(v)][:8]


class ApplianceIdentification(BaseModel):
    name: str = ""
    category: str = "Gerät"
    equipment_key: str = ""
    confidence: float = 0.0
    needs_followup: bool = False
    summary: str = ""
    specs: list[ApplianceSpecModel] = Field(default_factory=list)
    questions: list[ApplianceQuestionModel] = Field(default_factory=list)

    @field_validator("name", "category", "equipment_key", mode="before")
    @classmethod
    def _clean_short(cls, value: Any) -> str:
        return coerce_str(value)[:80]

    @field_validator("summary", mode="before")
    @classmethod
    def _clean_summary(cls, value: Any) -> str:
        return coerce_str(value)[:220]

    @field_validator("confidence", mode="before")
    @classmethod
    def _clean_conf(cls, value: Any) -> float:
        val = parse_german_float(value, default=0.0)
        return round(min(1.0, max(0.0, val)), 2)

    @field_validator("needs_followup", mode="before")
    @classmethod
    def _clean_followup(cls, value: Any) -> bool:
        if isinstance(value, bool):
            return value
        return coerce_str(value).lower() in ("true", "1", "ja", "yes")

    @field_validator("specs", "questions", mode="before")
    @classmethod
    def _clean_lists(cls, value: Any) -> list[Any]:
        return value if isinstance(value, list) else []


@dataclass(frozen=True)
class AppSettings:
    """Ausschließlich lokale Verbindungs- und Modelleinstellungen (ohne externe API-Schlüssel)."""

    ollama_base_url: str = DEFAULT_OLLAMA_BASE_URL
    recipe_model: str = DEFAULT_RECIPE_MODEL
    vision_model: str = DEFAULT_VISION_MODEL
    searxng_url: str = DEFAULT_SEARXNG_URL
    local_only: bool = True
    num_ctx: int = 8192
    keep_alive: str = "5m"

    def __post_init__(self) -> None:
        object.__setattr__(self, "recipe_model", ensure_ollama_prefix(self.recipe_model))
        object.__setattr__(self, "vision_model", ensure_ollama_prefix(self.vision_model))


@dataclass(frozen=True)
class UserPreferences:
    diet: str = DIET_OPTIONS[0]
    cuisines: tuple[str, ...] = ("Schnelle Feierabendküche (< 25 Min)", "One-Pot / Pfannengerichte")
    dislikes: str = ""
    servings: int = 2
    location_hint: str = DEFAULT_LOCATION_HINT
    include_snacks_in_offers: bool = False
    max_prep_minutes: int = 35
    extra_notes: str = ""


@dataclass(frozen=True)
class GroundedRecipeResult:
    title: str
    url: str
    snippet: str = ""
    engine: str = ""
    matched_terms: tuple[str, ...] = field(default_factory=tuple)
    is_direct: bool = False
    domain: str = ""
    verified_schema: bool = False
