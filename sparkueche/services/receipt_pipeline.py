"""Deterministische, LLM-freie Kassenbon-OCR- und Auswertungs-Pipeline.

Unterstützt automatisch jede installierte lokale OCR-Engine in Qualitätsreihenfolge:
1. PaddleOCR (optional, höchste Genauigkeit bei Thermopapier & Schräglage)
2. RapidOCR (ONNX, robust & schnell auf CPU)
3. Tesseract CLI (`deu` TSV, klassischer Fallback)

Alle Kandidaten (Engine × Vorverarbeitung × Ausrichtung) werden ausschließlich
deterministisch anhand von mathematischem Summenabgleich (Positionen + Pfand +
Rabatte vs. gedruckte Gesamtsumme), OCR-Konfidenz und sauberer Artikelstruktur
bewertet. Kein Vision-LLM, kein Text-LLM-Repair.
"""

from __future__ import annotations

import csv
import difflib
import io
import logging
import os
import re
import shutil
import statistics
import subprocess
import tempfile
import threading
import time
from dataclasses import dataclass, field
from datetime import date
from typing import Any

logger = logging.getLogger("sparkueche.receipt_pipeline")

_ENGINE_LOCK = threading.Lock()
_CACHED_ENGINES: dict[str, Any] = {}
_ENGINE_PROBED: set[str] = set()

_MAX_WIDTH = 2000
_MAX_HEIGHT = 5400
_MAX_SAFE_PIXELS = 25_000_000
MAX_RECEIPT_IMAGES = 8
_DEFAULT_SCAN_BUDGET_SEC = 55.0


@dataclass(frozen=True)
class OcrBox:
    x0: float
    y0: float
    x1: float
    y1: float
    text: str
    conf: float = 0.0

    @property
    def xc(self) -> float:
        return (self.x0 + self.x1) * 0.5

    @property
    def yc(self) -> float:
        return (self.y0 + self.y1) * 0.5

    @property
    def height(self) -> float:
        return max(1.0, self.y1 - self.y0)

    @property
    def width(self) -> float:
        return max(1.0, self.x1 - self.x0)


@dataclass
class ParsedReceiptLine:
    name: str
    quantity: float = 1.0
    amount: str = ""
    category: str = "Trocken & Konserven"
    shelf_life_days: int = 14
    price_eur: float = 0.0
    budget_category: str = "🍳 Kochen & Grundnahrungsmittel"
    is_opened: bool = False
    raw_line: str = ""


@dataclass
class ReceiptPipelineOutput:
    store: str = ""
    source_label: str = ""
    receipt_date: str = ""
    is_payment_slip_only: bool = False
    items: list[dict[str, Any]] = field(default_factory=list)
    cooking_total_eur: float = 0.0
    snacks_total_eur: float = 0.0
    other_food_total_eur: float = 0.0
    excluded_note: str = ""
    raw_ocr_text: str = ""
    printed_total_eur: float = 0.0
    parsed_items_total_eur: float = 0.0
    reconciled_total_eur: float = 0.0
    checksum_diff_eur: float = 0.0
    checksum_status: str = "unknown"  # matched | mismatch | unknown
    ocr_engine: str = "none"
    rotation_applied: int = 0
    pfand_total_eur: float = 0.0
    discount_total_eur: float = 0.0
    bag_total_eur: float = 0.0

    def to_receipt_payload(self) -> dict[str, Any]:
        return {
            "store": self.store,
            "source_label": self.source_label or self.store,
            "receipt_date": self.receipt_date,
            "is_payment_slip_only": self.is_payment_slip_only,
            "items": self.items,
            "cooking_total_eur": round(self.cooking_total_eur, 2),
            "snacks_total_eur": round(self.snacks_total_eur, 2),
            "other_food_total_eur": round(self.other_food_total_eur, 2),
            "excluded_note": self.excluded_note,
            "raw_ocr_text": self.raw_ocr_text,
            "printed_total_eur": round(self.printed_total_eur, 2),
            "parsed_items_total_eur": round(self.parsed_items_total_eur, 2),
            "reconciled_total_eur": round(self.reconciled_total_eur, 2),
            "checksum_diff_eur": round(self.checksum_diff_eur, 2),
            "checksum_status": self.checksum_status,
            "ocr_engine": self.ocr_engine,
            "rotation_applied": self.rotation_applied,
        }


# ---------------------------------------------------------------------------
# Regex-Konstanten für deutsche Kassenbons
# ---------------------------------------------------------------------------

_EUR_AMOUNT_RE = r"(-?\d{1,4}[.,]\d{2})"
_TRAILING_PRICE_RE = re.compile(
    rf"^(?P<name>.+?)\s+(?P<sign>[-−–])?\s*(?P<price>{_EUR_AMOUNT_RE})\s*(?:€|EUR)?\s*(?P<tax>[ABCDE12\*]|MW|A\s*19|B\s*7)?\s*$",
    re.IGNORECASE,
)
_STANDALONE_PRICE_RE = re.compile(
    rf"^\s*(?P<sign>[-−–])?\s*(?P<price>{_EUR_AMOUNT_RE})\s*(?:€|EUR)?\s*(?P<tax>[ABCDE12\*])?\s*$",
    re.IGNORECASE,
)
_MULTIPLIER_LINE_RE = re.compile(
    r"^\s*(?P<qty>\d+(?:[.,]\d{1,3})?)\s*(?P<unit>kg|g|l|ml|stk\.?|st\.?|pack\.?)?\s*[xX×*]\s*(?P<unit_price>\d{1,4}[.,]\d{2})\s*(?:€|EUR)?(?:\s*/\s*(?:kg|g|l|100\s*g|stk\.?))?(?:\s+(?P<line_total>\d{1,4}[.,]\d{2}))?\s*(?:[ABCDE12\*])?\s*$",
    re.IGNORECASE,
)
_WEIGHT_INLINE_RE = re.compile(
    r"\b(?P<val>\d+(?:[.,]\d{1,3})?)\s*(?P<unit>kg|g|ml|l|cl|stk\.?)\b",
    re.IGNORECASE,
)
_TOTAL_LINE_RE = re.compile(
    r"(?:\b(?:zu\s+zahlen|gesamt\s*betrag|gesamt\s*eur|summe\s*eur|endbetrag|rechnungssumme|total\s*eur|zahlen\s*eur|kartenbetrag|betrag\s+eur|total|summe|gesamt)\b)",
    re.IGNORECASE,
)
_SUBTOTAL_IGNORE_RE = re.compile(
    r"(?:\bzwischensumme\b|\bsubtotal\b|\bsteuer\b|\bnetto\b|\bbrutto\b|\bmw\s*st\b|\bust\b|\bmwst\b)",
    re.IGNORECASE,
)
_FOOTER_STOP_RE = re.compile(
    r"(?:\b(?:zu\s+zahlen|summe|gesamtbetrag|gesamt\s*eur|endbetrag|betrag\s+(?:eur|tur|eup|fvr)|bar\s+eur|bargeld|gegeben|geg\.?\s*(?:bar|ec|karte|mastercard|visa|debit)|"
    r"rückgeld|rueckgeld|wechselgeld|ec[-\s]*cash|ec[-\s]*beleg|girocard|mastercard|maestro|visa\b|debit\s+card|kontaktlos|contactless|"
    r"zahlungsbeleg|kundenbeleg|kassenzettel[-\s]*nr|tse[-\s]*(?:signatur|transaktion|nr|start|ende|zeit|seriennr)|"
    r"seriennummer|prüfwert|pruefwert|signaturzähler|signaturzaehler|mwst|ust[-\s]*id|uid[-\s]*nr|steuernr|"
    r"payback|deutschlandcard|lidl\s*plus\s*rabatt|bonus\s*punkte|punkte\s*konto|vielen\s+dank\s+für|auf\s+wiedersehen|"
    r"artikelanzahl|posten\s*:|anzahl\s+artikel|steuer\s*satz|brutto\s+netto|netto\s+mwst)\b)",
    re.IGNORECASE,
)
_PAYMENT_SLIP_ONLY_RE = re.compile(
    r"(?:girocard|mastercard|maestro|visa\b|ec[-\s]*beleg|kundenbeleg|zahlung\s+erfolgt|approved|terminal[-\s]*id|vu[-\s]*nr|trace[-\s]*nr|pan\b|aid\b)",
    re.IGNORECASE,
)
_TAX_OR_NOISE_RE = re.compile(
    r"(?:\b(?:7|19)(?:[.,]0)?\s*%\s*(?:mw\s*st|ust|steuer)?\b|\b(?:mwst|ust|steuer\s*satz|brutto|netto|bra\b|eur\b|rückgeld|rueckgeld|wechselgeld|"
    r"gesamt\s*betrag|gesamt|summe|zwischensumme|endbetrag|zu\s+zahlen|rechnungssumme|kartenbetrag|betrag|barzahlung|total|"
    r"gegeben|geg\.|bar\s+eur|kartenzahlung|girocard|mastercard|visa|maestro|debit|payback|punkte|iban|bic|"
    r"kasse\s*\d+|kassierer|bediener|bon[-\s]*nr|beleg[-\s]*nr|filiale|tel\.|telefon|öffnungszeiten|"
    r"strasse|straße|str\.\s*\d|www\.|http://|https://|@|ust[-\s]*id|uid[-\s]*nr|tse[-\s]|"
    r"einzelpreis|gesamtpreis|menge\s+artikel|artikel\s+preis|nr\.?\s+artikel|artikel\s+eur|posten|transaktion|genehmigung|autorisierung|"
    r"kunden[-\s]*nr|karte\s+\d+|datum\s+\d{2}\.|uhrzeit\s+\d{2}:|summe\s+mwst|summe\s+steuer|rabatt\s*info)\b)",
    re.IGNORECASE,
)
_POSTAL_CITY_LINE_RE = re.compile(
    r"(?:,\s*(?:[A-Z]{1,2}[-\s])?\d{5}\s+[A-Za-zÄÖÜäöüß\-]{3,}|^\s*(?:[A-Z]{1,2}[-\s])?\d{5}\s+[A-Za-zÄÖÜäöüß\-]{3,}\s*$)",
)
# Entfernt führende 4–6-stellige Artikelnummern inkl. gelegentlich verdoppelter OCR-Ziffer
# vor dem Namen (z. B. "39575 5Nasi Reis" -> "Nasi Reis", "58673 3TK Takoyaki" -> "TK Takoyaki"),
# lässt aber echte Mengenangaben wie "39575 1kg Reis" -> "1kg Reis" unangetastet.
_LEADING_SKU_RE = re.compile(
    r"^\d{4,6}\s+(?:\d(?=[A-ZÄÖÜ][a-zäöüß]|[A-Z]{2}\b))?(?=[A-Za-zÄÖÜäöüß])"
)
_CJK_RE = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+")
_PFAND_RE = re.compile(r"\b(?:einweg\s*pfand|mehrweg\s*pfand|pfand(?:betrag|artikel|glas|flasche|dose|kasten)?|leergut|dpg[-\s]*pfand)\b", re.IGNORECASE)
_DISCOUNT_RE = re.compile(r"\b(?:rabatt|nachlass|coupon|preisvorteil|aktionsrabatt|app[-\s]*rabatt|treue[-\s]*rabatt|gutschein|abzug|sofortrabatt|mengenrabatt|ersparnis|lidl\s*plus\s*rabatt)\b", re.IGNORECASE)
_BAG_RE = re.compile(r"\b(?:tragetasche|papiertragetasche|tüte|tuete|einkaufstüte|einkaufstasche|papiertüte|kühltasche|henkeltüte|knotenbeutel)\b", re.IGNORECASE)
_DATE_DMY_RE = re.compile(r"\b(\d{2})[./-](\d{2})[./-](\d{4}|\d{2})\b")
_DATE_ISO_RE = re.compile(r"\b(20\d{2})-(\d{2})-(\d{2})\b")
_HEADER_SKIP_RE = re.compile(
    r"^\s*(?:kassenbon|kassenzettel|beleg|rechnung|quittung|gmbh|ag\b|kg\b|ohg\b|ug\b|co\.\s*kg|markt\s*\d+|filiale\s*\d+|tel\.?:|fax\.?:)\s*",
    re.IGNORECASE,
)
_SNACK_KW_RE = re.compile(
    r"\b(?:schoko|chip|gummi|keks|bonbon|riegel|haribo|milka|lindt|ferrero|kinder|nutella|snickers|twix|mars|"
    r"cola|fanta|sprite|limo|eistee|energy|red\s*bull|monster|bier|wein|sekt|prosecco|saft|schorle|wasser|"
    r"mineralwasser|apfelschorle|eiscreme|speiseeis|pudding|mousse|salzstange|erdnuss|cashew|mandel|popcorn|"
    r"cracker|waffel|praline|kuchen|torte|donut|croissant|muffin|kaffee|espresso|cappuccino)\b",
    re.IGNORECASE,
)
_OTHER_FOOD_KW_RE = re.compile(r"\b(?:to\s*go|belegt|bäcker|baecker|brötchen\s+frisch|snackbox|sandwich|wrap\s+frisch)\b", re.IGNORECASE)
_HOUSEHOLD_NONFOOD_KW_RE = re.compile(
    r"\b(?:waschmittel|weichspüler|allzweckreiniger|reiniger|spülmittel|spültabs|geschirrspül|toilettenpapier|klopapier|"
    r"küchenrolle|haushaltstücher|taschentücher|shampoo|duschgel|seife|handseife|zahnpasta|zahnbürste|deodorant|"
    r"deo\b|creme|lotion|müllbeutel|gefrierbeutel|backpapier|alufolie|frischhaltefolie|schwamm|lappen|"
    r"katzenfutter|hundefutter|batterie|kerze|blume|pflanze|topf|pfanne|teller|glas\s+set|socken|shirt)\b",
    re.IGNORECASE,
)
_FRESH_KW_RE = re.compile(
    r"\b(?:apfel|äpfel|birne|banane|orange|mandarine|zitrone|limette|traube|erdbeer|himbeer|blaubeer|heidelbeer|"
    r"kiwi|mango|ananas|melone|avocado|tomate|kirschtomate|gurke|paprika|karotte|möhre|zwiebel|knoblauch|"
    r"kartoffel|brokkoli|blumenkohl|zucchini|aubergine|spinat|salat|rucola|champignon|pilz|lauch|porree|"
    r"sellerie|kohlrabi|radieschen|ingwer|petersilie|schnittlauch|basilikum|koriander|kohl|fenchel|spargel|kürbis)\b",
    re.IGNORECASE,
)
_CHILLED_KW_RE = re.compile(
    r"\b(?:milch|vollmilch|frischmilch|hafermilch|haferdrink|mandeldrink|sojadrink|butter|margarine|käse|gouda|"
    r"emmental|cheddar|mozzarella|parmesan|feta|frischkäse|quark|skyr|joghurt|schmand|sahne|crème\s*fraîche|"
    r"ei\b|eier|freiland|fleisch|hähnchen|pute|schwein|rind|hackfleisch|wurst|schinken|salami|speck|lachs|"
    r"forelle|fisch|garnelen|tofu|tempeh|hefe|blätterteig|pizzateig|gnocchi|spätzle|schupfnudel)\b",
    re.IGNORECASE,
)
_FROZEN_KW_RE = re.compile(r"\b(?:tiefkühl|tk\s+|tk-|eiscreme|speiseeis|fischstäbchen|pommes|pizza\s+tk|rahmspinat|erbsen\s+tk|beeren\s+tk)\b", re.IGNORECASE)
_BAKERY_KW_RE = re.compile(r"\b(?:brot|brötchen|toast|semmel|brezel|baguette|laugen|ciabatta|croissant|tortilla|wrap|pita|fladenbrot|kuchen)\b", re.IGNORECASE)
_DRINK_KW_RE = re.compile(r"\b(?:wasser|mineralwasser|saft|apfelsaft|orangensaft|schorle|cola|limo|limonade|fanta|sprite|eistee|bier|wein|prosecco|sekt|tee|kaffee|espresso|energy)\b", re.IGNORECASE)
_ASIA_KW_RE = re.compile(r"\b(?:sojasauce|sojasoße|kokosmilch|currypaste|ramen|udon|miso|wasabi|kimchi|gochujang|sriracha|teriyaki|reisnudel|reisessig|sesamöl)\b", re.IGNORECASE)


def _parse_money(raw: str) -> float:
    text = (raw or "").strip().replace("\xa0", " ").replace("€", "").replace("EUR", "").replace("−", "-").replace("–", "-")
    text = text.replace(" ", "")
    if not text:
        return 0.0
    if "," in text and "." in text:
        if text.rfind(",") > text.rfind("."):
            text = text.replace(".", "").replace(",", ".")
        else:
            text = text.replace(",", "")
    else:
        text = text.replace(",", ".")
    try:
        return round(float(text), 2)
    except ValueError:
        return 0.0


def _classify_item_meta(name: str) -> tuple[str, str, int]:
    """Liefert (inventory_category, budget_category, shelf_life_days)."""
    low = name.lower()
    if _HOUSEHOLD_NONFOOD_KW_RE.search(low):
        return ("Haushalt & Drogerie", "🧴 Haushalt, Drogerie & Non-Food", 365)
    if _FROZEN_KW_RE.search(low):
        budget = "🍿 Snacks, Süßes & Getränke" if "eis" in low else "🍳 Kochen & Grundnahrungsmittel"
        return ("Tiefkühl", budget, 180)
    if any(k in low for k in ("sojasauce", "soja sauce", "essig", "olivenöl", "rapsöl", "sonnenblumenöl", "sesamöl", "sriracha", "tabasco", "worcester", "maggi", "fischsauce", "austernsauce")):
        cat = "Asia / Spezial" if _ASIA_KW_RE.search(low) else "Trocken & Konserven"
        return (cat, "🍳 Kochen & Grundnahrungsmittel", 365)
    if any(k in low for k in ("senf", "ketchup", "gewürzketchup", "bbq", "tomatenmark")):
        return ("Trocken & Konserven", "🍳 Kochen & Grundnahrungsmittel", 240)
    if any(k in low for k in ("mayo", "mayonnaise", "remoulade")):
        return ("Trocken & Konserven", "🍳 Kochen & Grundnahrungsmittel", 90)
    if _ASIA_KW_RE.search(low):
        return ("Asia / Spezial", "🍳 Kochen & Grundnahrungsmittel", 240)
    if _DRINK_KW_RE.search(low):
        return ("Getränke", "🍿 Snacks, Süßes & Getränke", 180)
    if _SNACK_KW_RE.search(low):
        return ("Snacks & Süßes", "🍿 Snacks, Süßes & Getränke", 120)
    if _OTHER_FOOD_KW_RE.search(low):
        return ("Backwaren & Sonstiges", "🥡 Auswärts / Bäcker / Sonstiges", 2)
    if _BAKERY_KW_RE.search(low):
        return ("Backwaren & Sonstiges", "🍳 Kochen & Grundnahrungsmittel", 7)
    if _CHILLED_KW_RE.search(low):
        if any(k in low for k in ("hack", "fisch", "lachs", "hähnchen", "pute", "fleisch", "rinder", "schweine")):
            days = 3
        elif any(k in low for k in ("hafermilch", "haferdrink", "mandelmilch", "sojamilch", "h-milch")):
            days = 120
        elif "vollmilch" in low or "frischmilch" in low or "milch" in low:
            days = 10
        elif "ei" in low or "eier" in low or "butter" in low or "hartkäse" in low or "parmesan" in low:
            days = 28
        else:
            days = 21
        return ("Kühlung (Milch/Fleisch/Tofu)", "🍳 Kochen & Grundnahrungsmittel", days)
    if "knoblauch" in low:
        return ("Frisch & Gemüse", "🍳 Kochen & Grundnahrungsmittel", 45)
    if any(k in low for k in ("zwiebel", "schalotte")):
        return ("Frisch & Gemüse", "🍳 Kochen & Grundnahrungsmittel", 35)
    if "kartoffel" in low:
        return ("Frisch & Gemüse", "🍳 Kochen & Grundnahrungsmittel", 30)
    if any(k in low for k in ("ingwer", "apfel", "äpfel", "rotkohl", "weißkohl", "spitzkohl", "kürbis")):
        return ("Frisch & Gemüse", "🍳 Kochen & Grundnahrungsmittel", 28)
    if any(k in low for k in ("karotte", "möhre", "zitrone", "limette", "orange")):
        return ("Frisch & Gemüse", "🍳 Kochen & Grundnahrungsmittel", 21)
    if _FRESH_KW_RE.search(low):
        if any(k in low for k in ("spinat", "rucola", "erdbeer", "himbeer", "heidelbeer", "brombeer")):
            days = 4
        elif any(k in low for k in ("salat", "kräuter", "schnittlauch", "petersilie", "basilikum", "koriander", "pilz", "champignon", "banane")):
            days = 6
        else:
            days = 9
        return ("Frisch & Gemüse", "🍳 Kochen & Grundnahrungsmittel", days)
    return ("Trocken & Konserven", "🍳 Kochen & Grundnahrungsmittel", 240)


def _clean_item_name(raw: str) -> str:
    text = re.sub(r"\s+", " ", (raw or "").strip())
    text = re.sub(r"^(?:[\*•·\-–|¦/\\\[\]()]+|\d{1,2}[.)]\s+)+", "", text)
    # Führende 4–6-stellige Artikelnummern (z. B. "39575 Nasi Reis") sauber entfernen
    text = _LEADING_SKU_RE.sub("", text)
    text = re.sub(r"\s+(?:[ABCDE12]\s*\*?|\*+)$", "", text)
    text = re.sub(r"\b\d{8,14}\b", "", text)  # EAN entfernen
    # Zweisprachige Bons: CJK-Blöcke nur entfernen, wenn ein klarer lateinischer Produktname übrig bleibt
    if _CJK_RE.search(text):
        without_cjk = _CJK_RE.sub(" ", text)
        without_cjk = re.sub(r"\s+", " ", without_cjk).strip(" :-_.,;|¦/\\()")
        if len(re.findall(r"[A-Za-zÄÖÜäöüß]", without_cjk)) >= 3:
            text = without_cjk
    text = re.sub(r"\s{2,}", " ", text).strip(" :-_.,;|¦/\\")
    text = re.sub(r"\s+", " ", text).strip()
    return text[:80]


def _looks_like_valid_item_name(name: str) -> bool:
    if len(name) < 2:
        return False
    has_cjk = bool(_CJK_RE.search(name))
    latin_only_text = _CJK_RE.sub("", name)
    letters = re.findall(r"[A-Za-zÄÖÜäöüß]", latin_only_text)
    if len(letters) < (3 if has_cjk else 2):
        return False
    compact = re.sub(r"\s+", "", latin_only_text)
    if compact and (len(letters) / len(compact)) < 0.45:
        return False
    if _TAX_OR_NOISE_RE.search(name):
        return False
    if _HEADER_SKIP_RE.match(name) and len(name.split()) <= 3:
        return False
    # Reine Einzelbuchstaben-Trümmer wie "A A B 7" ablehnen
    toks = [t for t in name.split() if t]
    if len(toks) >= 2 and all(len(re.sub(r"[^A-Za-zÄÖÜäöüß0-9]", "", t)) <= 1 for t in toks):
        return False
    if re.fullmatch(r"(?:eur|tur|summe|gesamt|total|bar|mwst|ust|steuer|netto|brutto|pfand|rabatt|posten|anzahl|nr|artikel|betrag)", name.strip(), re.IGNORECASE):
        return False
    return True


def _extract_iso_date(lines: list[str]) -> str:
    today_year = date.today().year
    for line in lines[:25] + lines[-15:]:
        m_iso = _DATE_ISO_RE.search(line)
        if m_iso:
            try:
                y, mo, d = int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3))
                if 2018 <= y <= today_year + 1:
                    return date(y, mo, d).isoformat()
            except ValueError:
                pass
        m_dmy = _DATE_DMY_RE.search(line)
        if m_dmy:
            try:
                d, mo, y_raw = int(m_dmy.group(1)), int(m_dmy.group(2)), int(m_dmy.group(3))
                y = y_raw if y_raw >= 100 else (2000 + y_raw)
                if 2018 <= y <= today_year + 1:
                    return date(y, mo, d).isoformat()
            except ValueError:
                pass
    return ""


def _extract_printed_total(lines: list[str]) -> float:
    best_strong = 0.0
    best_fallback = 0.0
    for line in lines:
        clean = line.strip()
        if not clean or _SUBTOTAL_IGNORE_RE.search(clean):
            continue
        if not _TOTAL_LINE_RE.search(clean):
            continue
        amounts = re.findall(_EUR_AMOUNT_RE, clean)
        if not amounts:
            continue
        val = abs(_parse_money(amounts[-1]))
        if not (0.05 <= val <= 1500.0):
            continue
        if re.search(r"zu\s+zahlen|gesamt\s*betrag|endbetrag|summe\s+eur|total\s+eur|rechnungssumme|kartenbetrag", clean, re.IGNORECASE):
            best_strong = val
        else:
            best_fallback = val
    return best_strong or best_fallback


def _extract_store_name(lines: list[str], *, hint_store: str = "", items: list[dict[str, Any]] | None = None) -> str:
    """Erkennt ausschließlich bekannte deutsche Märkte oder Eigenmarken — kein OCR-Kopf-Kauderwelsch wie 'Shkolain Luni'."""
    from services.receipt_enhance import _CANONICAL_STORES, infer_store_from_items, sanitize_receipt_store

    if hint_store:
        sanitized_hint = sanitize_receipt_store(hint_store)
        if sanitized_hint:
            return sanitized_hint
    for line in lines[:12]:
        for pattern, canonical in _CANONICAL_STORES:
            if pattern.search(line):
                return canonical
    header_joined = "\n".join(lines[:12])
    if header_joined:
        for pattern, canonical in _CANONICAL_STORES:
            if pattern.search(header_joined):
                return canonical
    if items:
        return infer_store_from_items(items)
    return ""


def _infer_amount_label(name: str, quantity: float, unit_hint: str = "") -> str:
    m = _WEIGHT_INLINE_RE.search(name)
    if m:
        raw_val = m.group("val")
        try:
            num_val = float(raw_val.replace(",", "."))
        except ValueError:
            num_val = 0.0
        if num_val > 0:
            val = raw_val.replace(".", ",")
            unit = m.group("unit").lower().rstrip(".")
            if unit == "stk":
                return f"{val} Stk."
            return f"{val} {unit}"
    u = unit_hint.lower().rstrip(".")
    if u in ("kg", "g", "ml", "l"):
        q_str = f"{quantity:g}".replace(".", ",")
        return f"{q_str} {u}"
    if quantity != 1.0 and abs(quantity - round(quantity)) < 1e-3:
        return f"{int(round(quantity))} Stk."
    return "1 Stk."


def reconstruct_rows_from_boxes(boxes: list[OcrBox]) -> list[str]:
    """Ordnet OCR-Boxen geometrisch mit leichter Schräglagen-Kompensation in Zeilen."""
    clean_boxes = [b for b in boxes if (b.text or "").strip()]
    if not clean_boxes:
        return []

    heights = [b.height for b in clean_boxes if b.height >= 4]
    median_h = statistics.median(heights) if heights else 18.0
    row_tol = max(7.0, median_h * 0.58)

    # Leichte Zeilensteigung (deskew slope) anhand links/rechts Box-Paaren schätzen
    slope = 0.0
    slopes: list[float] = []
    sorted_by_y = sorted(clean_boxes, key=lambda b: b.yc)
    for i, b1 in enumerate(sorted_by_y):
        for b2 in sorted_by_y[i + 1 : i + 12]:
            dy = b2.yc - b1.yc
            dx = b2.xc - b1.xc
            if abs(dy) <= median_h * 1.4 and abs(dx) >= median_h * 3:
                slopes.append(dy / dx)
    if len(slopes) >= 3:
        est = statistics.median(slopes)
        if abs(est) <= 0.14:
            slope = est

    def adj_y(b: OcrBox) -> float:
        return b.yc - slope * b.xc

    ordered = sorted(clean_boxes, key=lambda b: (adj_y(b), b.x0))
    rows: list[list[OcrBox]] = []
    row_centers: list[float] = []
    for box in ordered:
        by = adj_y(box)
        best_idx = -1
        best_dist = row_tol
        for idx in range(len(rows) - 1, max(-1, len(rows) - 5), -1):
            dist = abs(by - row_centers[idx])
            if dist <= best_dist:
                best_dist = dist
                best_idx = idx
        if best_idx >= 0:
            rows[best_idx].append(box)
            row_centers[best_idx] = sum(adj_y(x) for x in rows[best_idx]) / len(rows[best_idx])
        else:
            rows.append([box])
            row_centers.append(by)

    out_lines: list[str] = []
    for row in rows:
        row.sort(key=lambda b: b.x0)
        parts: list[str] = []
        prev_x1: float | None = None
        for b in row:
            tok = re.sub(r"\s+", " ", b.text.strip())
            if not tok:
                continue
            if prev_x1 is not None and (b.x0 - prev_x1) >= max(16.0, median_h * 1.35):
                parts.append("   ")
            elif parts:
                parts.append(" ")
            parts.append(tok)
            prev_x1 = max(prev_x1 or b.x1, b.x1)
        line = "".join(parts).strip()
        if line:
            out_lines.append(line)
    return out_lines


def parse_receipt_text_deterministic(
    raw_text: str,
    *,
    hint_store: str = "",
    engine: str = "deterministic_text",
    rotation_applied: int = 0,
) -> ReceiptPipelineOutput:
    """Einziger deterministischer Parser für deutsche Kassenbons & PDF-eBons."""
    lines = [re.sub(r"\s+", " ", ln.strip()) for ln in (raw_text or "").splitlines() if ln.strip()]
    out = ReceiptPipelineOutput(
        raw_ocr_text="\n".join(lines),
        ocr_engine=engine,
        rotation_applied=rotation_applied,
    )
    if not lines:
        return out

    printed_total = _extract_printed_total(lines)
    receipt_date = _extract_iso_date(lines)
    out.printed_total_eur = printed_total
    out.receipt_date = receipt_date

    parsed_items: list[ParsedReceiptLine] = []
    pending_name: str | None = None
    pfand_total = 0.0
    discount_total = 0.0
    bag_total = 0.0
    non_food_total = 0.0
    cooking_total = 0.0
    snacks_total = 0.0
    other_food_total = 0.0
    in_footer = False

    def _record_line(
        name: str,
        price: float,
        *,
        qty: float = 1.0,
        unit_hint: str = "",
        raw_line: str = "",
        amount_override: str = "",
    ) -> None:
        nonlocal pfand_total, discount_total, bag_total, non_food_total, cooking_total, snacks_total, other_food_total
        cleaned = _clean_item_name(name)
        if not cleaned:
            return

        if _PFAND_RE.search(cleaned):
            pfand_total += price
            return
        if _DISCOUNT_RE.search(cleaned) or price < 0:
            discount_total += price if price < 0 else -abs(price)
            return
        if _BAG_RE.search(cleaned):
            bag_total += abs(price)
            return
        if not _looks_like_valid_item_name(cleaned):
            return
        if price <= 0.0 or price > 399.0:
            return

        inv_cat, bud_cat, shelf_days = _classify_item_meta(cleaned)
        amount_lbl = amount_override or _infer_amount_label(cleaned, qty, unit_hint)
        parsed_items.append(
            ParsedReceiptLine(
                name=cleaned,
                quantity=max(0.1, round(qty, 2)),
                amount=amount_lbl,
                category=inv_cat,
                shelf_life_days=shelf_days,
                price_eur=round(price, 2),
                budget_category=bud_cat,
                raw_line=raw_line,
            )
        )
        if bud_cat.startswith("🍿"):
            snacks_total += price
        elif bud_cat.startswith("🥡"):
            other_food_total += price
        elif bud_cat.startswith("🧴"):
            non_food_total += price
            other_food_total += 0.0
        else:
            cooking_total += price

    for line in lines:
        if in_footer:
            continue

        # Multiplikator-Zeile (z. B. "2 x 0,49" oder "0,450 kg x 2,99")
        mult = _MULTIPLIER_LINE_RE.match(line)
        if mult:
            qty_val = _parse_money(mult.group("qty"))
            unit_hint = (mult.group("unit") or "").lower().rstrip(".")
            unit_price = _parse_money(mult.group("unit_price"))
            line_total_raw = mult.group("line_total")
            line_total = _parse_money(line_total_raw) if line_total_raw else round(qty_val * unit_price, 2)
            if pending_name:
                is_weight_unit = unit_hint in ("kg", "g", "ml", "l")
                # Wenn bereits ein Artikel mit exakt demselben Gesamtpreis direkt davor steht und
                # die Zwischenzeile nur eine umbrochene Unterzeile war (z. B. "2 X 0,84 EUR" nach 1,68 A),
                # darf kein zweiter Artikel angelegt werden.
                prev_matches_total = (
                    not is_weight_unit
                    and parsed_items
                    and abs(parsed_items[-1].price_eur - line_total) <= 0.02
                    and parsed_items[-1].quantity == 1.0
                    and (
                        pending_name[:1].islower()
                        or pending_name.startswith(("-", "0g", "1g", "2g", "5g", "Og"))
                        or bool(re.match(r"^[0OoIl]?\d{0,2}\s*(?:g|kg|ml|l)\b", pending_name))
                        or (
                            bool(_CJK_RE.search(pending_name))
                            and len(re.findall(r"[A-Za-zÄÖÜäöüß]", _CJK_RE.sub("", pending_name))) < 4
                        )
                    )
                )
                if prev_matches_total:
                    prev = parsed_items[-1]
                    prev.quantity = round(qty_val, 2)
                    if prev.amount == "1 Stk.":
                        prev.amount = f"{int(round(qty_val))} Stk." if abs(qty_val - round(qty_val)) < 1e-3 else f"{qty_val:g}".replace(".", ",") + " Stk."
                    pending_name = None
                    continue
                inv_qty = 1.0 if is_weight_unit else qty_val
                amt_override = f"{qty_val:g}".replace(".", ",") + f" {unit_hint}" if is_weight_unit else ""
                _record_line(pending_name, line_total, qty=inv_qty, unit_hint=unit_hint, raw_line=line, amount_override=amt_override)
                pending_name = None
            elif parsed_items:
                prev = parsed_items[-1]
                prev_price = prev.price_eur
                if unit_hint in ("kg", "g", "ml", "l"):
                    prev.amount = f"{qty_val:g}".replace(".", ",") + f" {unit_hint}"
                elif qty_val >= 1.0:
                    prev.quantity = round(qty_val, 2)
                    if prev.amount == "1 Stk.":
                        prev.amount = f"{int(round(qty_val))} Stk." if abs(qty_val - round(qty_val)) < 1e-3 else f"{qty_val:g}".replace(".", ",") + " Stk."
                if prev_price <= 0 and line_total > 0:
                    prev.price_eur = round(line_total, 2)
            continue

        # Footer-Stopp nach mindestens einem potenziellen Kopfblock
        if _FOOTER_STOP_RE.search(line) and (parsed_items or _TOTAL_LINE_RE.search(line)):
            if re.search(r"pfand", line, re.IGNORECASE):
                pass
            else:
                in_footer = True
                pending_name = None
                continue

        # Standalone-Preis gehört zur vorherigen Artikelzeile ohne Preis
        standalone = _STANDALONE_PRICE_RE.match(line)
        if standalone and pending_name:
            sign = -1.0 if standalone.group("sign") else 1.0
            val = sign * abs(_parse_money(standalone.group("price")))
            _record_line(pending_name, val, raw_line=f"{pending_name} {line}")
            pending_name = None
            continue

        # Normale Zeile "Artikelname   1,99 B" (inkl. führender 4–6-stelliger Artikelnummer)
        m = _TRAILING_PRICE_RE.match(line)
        if m:
            raw_name = m.group("name").strip()
            sign = -1.0 if m.group("sign") else 1.0
            val = sign * abs(_parse_money(m.group("price")))
            # Inline-Multiplikator wie "2x Joghurt 1,50"
            qty_val = 1.0
            unit_hint = ""
            inline_mult = re.match(r"^(?P<q>\d+(?:[.,]\d{1,2})?)\s*[xX×]\s+(?P<rest>.+)$", raw_name)
            if inline_mult:
                qty_val = _parse_money(inline_mult.group("q"))
                raw_name = inline_mult.group("rest").strip()
            sku_stripped_name = _LEADING_SKU_RE.sub("", raw_name).strip()
            if _TAX_OR_NOISE_RE.search(sku_stripped_name):
                pending_name = None
                continue
            # Umgebrochene Preiszeile wie "g 出前一丁包装面   0.84 A" mit vorherigem Namen verbinden
            latin_letters = re.findall(r"[A-Za-zÄÖÜäöüß]", _CJK_RE.sub("", sku_stripped_name))
            if pending_name and len(latin_letters) < 3:
                raw_name = f"{pending_name} {sku_stripped_name}".strip()
            _record_line(raw_name, val, qty=qty_val, unit_hint=unit_hint, raw_line=line)
            pending_name = None
            continue

        # Adresszeile ohne Preis (z. B. "Bahnhofplatz 1, 80335 München") nicht als Artikel merken
        if _POSTAL_CITY_LINE_RE.search(line):
            pending_name = None
            continue

        # Artikelname ohne Preis auf derselben Zeile -> für nächste Preis-/Multiplikatorzeile merken
        cleaned_candidate = _clean_item_name(line)
        if _looks_like_valid_item_name(cleaned_candidate) and not _HEADER_SKIP_RE.match(cleaned_candidate):
            pending_name = cleaned_candidate
        else:
            pending_name = None

    # Sicherheitsnetz: falls eine fehl-erkannte Summenzeile (z. B. "Betrag TUR 48,84") als
    # letzter Artikel durchgerutscht ist, wieder entfernen.
    if printed_total > 0 and len(parsed_items) >= 2:
        raw_items_sum = round(sum(p.price_eur for p in parsed_items), 2)
        last = parsed_items[-1]
        without_last = round(raw_items_sum - last.price_eur + pfand_total + bag_total + discount_total, 2)
        if abs(last.price_eur - printed_total) <= 0.01 and abs(without_last - printed_total) <= 0.15:
            parsed_items.pop()

    items_dicts = [
        {
            "name": p.name,
            "quantity": p.quantity,
            "amount": p.amount,
            "category": p.category,
            "shelf_life_days": p.shelf_life_days,
            "price_eur": p.price_eur,
            "budget_category": p.budget_category,
            "is_opened": False,
        }
        for p in parsed_items
    ]
    out.items = items_dicts
    out.store = _extract_store_name(lines, hint_store=hint_store, items=items_dicts)
    out.source_label = out.store or "Unbekannter Markt"
    out.cooking_total_eur = round(cooking_total, 2)
    out.snacks_total_eur = round(snacks_total, 2)
    out.other_food_total_eur = round(other_food_total, 2)
    out.pfand_total_eur = round(pfand_total, 2)
    out.discount_total_eur = round(discount_total, 2)
    out.bag_total_eur = round(bag_total, 2)

    items_sum = round(sum(p.price_eur for p in parsed_items), 2)
    reconciled_sum = round(items_sum + pfand_total + bag_total + discount_total, 2)
    out.parsed_items_total_eur = items_sum
    out.reconciled_total_eur = reconciled_sum

    if printed_total > 0:
        diff = round(reconciled_sum - printed_total, 2)
        out.checksum_diff_eur = diff
        out.checksum_status = "matched" if abs(diff) <= 0.05 else "mismatch"
    else:
        out.checksum_diff_eur = 0.0
        out.checksum_status = "unknown"

    notes: list[str] = []
    if pfand_total > 0:
        notes.append(f"Pfand: {pfand_total:.2f} €".replace(".", ","))
    if bag_total > 0:
        notes.append(f"Taschen: {bag_total:.2f} €".replace(".", ","))
    if discount_total < 0:
        notes.append(f"Rabatte: {discount_total:.2f} €".replace(".", ","))
    if non_food_total > 0:
        notes.append(f"Drogerie/Non-Food: {non_food_total:.2f} €".replace(".", ","))
    out.excluded_note = " · ".join(notes)

    if not items_dicts and printed_total <= 0:
        joined = "\n".join(lines)
        if _PAYMENT_SLIP_ONLY_RE.search(joined) and len(lines) <= 45:
            out.is_payment_slip_only = True

    return out


# ---------------------------------------------------------------------------
# Nicht-destruktive Bildvorverarbeitung (OpenCV optional, Pillow-Fallback)
# ---------------------------------------------------------------------------


def _load_pil_rgb(image_bytes: bytes, *, rotation: int = 0) -> Any:
    from PIL import Image, ImageOps

    Image.MAX_IMAGE_PIXELS = _MAX_SAFE_PIXELS
    with Image.open(io.BytesIO(image_bytes)) as raw:
        img = ImageOps.exif_transpose(raw)
        if img.mode not in ("RGB", "L"):
            img = img.convert("RGB")
        else:
            img = img.copy()
    rot = rotation % 360
    if rot in (90, 180, 270):
        # Pillow rotate() dreht gegen den Uhrzeigersinn; wir drehen im Uhrzeigersinn.
        img = img.rotate(-rot, expand=True)
    w, h = img.size
    scale = min(1.0, _MAX_WIDTH / max(1, w), _MAX_HEIGHT / max(1, h))
    if scale < 0.99:
        new_size = (max(1, int(round(w * scale))), max(1, int(round(h * scale))))
        img = img.resize(new_size, Image.Resampling.LANCZOS)
    return img.convert("RGB")


def _enhance_with_cv2(pil_rgb: Any) -> Any | None:
    """Erstellt eine schattenbereinigte, leicht entzerrte CLAHE-Graustufenvariante via OpenCV."""
    try:
        import cv2
        import numpy as np
    except ImportError:
        return None

    arr = np.array(pil_rgb)
    gray = cv2.cvtColor(arr, cv2.COLOR_RGB2GRAY)

    # Automatisches Deskew (±12°) anhand erkannter Textkonturen
    try:
        blur = cv2.GaussianBlur(gray, (5, 5), 0)
        thresh = cv2.adaptiveThreshold(blur, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 31, 15)
        coords = np.column_stack(np.where(thresh > 0))
        if coords.size >= 400:
            sample = coords[:: max(1, len(coords) // 8000)]
            angle = cv2.minAreaRect(sample[:, ::-1].astype(np.float32))[-1]
            if angle < -45:
                angle = 90 + angle
            elif angle > 45:
                angle = angle - 90
            if 0.6 <= abs(angle) <= 12.0:
                h, w = gray.shape[:2]
                m = cv2.getRotationMatrix2D((w * 0.5, h * 0.5), angle, 1.0)
                gray = cv2.warpAffine(gray, m, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    except Exception:
        pass

    # Schatten-/Knick-Normalisierung ohne hartes Schwarz-Weiß-Binarisieren
    k = max(31, (min(gray.shape[:2]) // 18) | 1)
    bg = cv2.GaussianBlur(gray, (k, k), 0)
    flat = cv2.divide(gray, bg, scale=255)
    clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
    enhanced = clahe.apply(flat)
    return cv2.cvtColor(enhanced, cv2.COLOR_GRAY2RGB)


def _enhance_with_pillow(pil_rgb: Any) -> Any:
    """Schnelle, C-beschleunigte Kontrast- & Schärfe-Optimierung ohne Python-Pixelschleife."""
    from PIL import ImageFilter, ImageOps

    gray = pil_rgb.convert("L")
    gray = ImageOps.autocontrast(gray, cutoff=(1, 2))
    gray = gray.filter(ImageFilter.UnsharpMask(radius=1.1, percent=115, threshold=4))
    return gray.convert("RGB")


def prepare_deterministic_variants(image_bytes: bytes, *, rotation: int = 0) -> list[tuple[str, Any]]:
    """Liefert (variant_name, PIL.Image RGB) – natürlich zuerst, dann sanft kontrastverstärkt."""
    natural = _load_pil_rgb(image_bytes, rotation=rotation)
    variants: list[tuple[str, Any]] = [("natural", natural)]
    cv_arr = _enhance_with_cv2(natural)
    if cv_arr is not None:
        from PIL import Image

        variants.append(("cv2_clahe", Image.fromarray(cv_arr)))
    else:
        variants.append(("pil_flat", _enhance_with_pillow(natural)))
    return variants


# ---------------------------------------------------------------------------
# Deterministische lokale OCR-Engines (PaddleOCR -> RapidOCR -> Tesseract CLI)
# ---------------------------------------------------------------------------


def _get_paddleocr() -> Any | None:
    with _ENGINE_LOCK:
        if "paddle" in _ENGINE_PROBED:
            return _CACHED_ENGINES.get("paddle")
        _ENGINE_PROBED.add("paddle")
        if os.environ.get("SPARKUECHE_DISABLE_PADDLEOCR") == "1":
            return None
        try:
            from paddleocr import PaddleOCR

            engine = PaddleOCR(use_angle_cls=True, lang="german", show_log=False)
            _CACHED_ENGINES["paddle"] = engine
            logger.info("PaddleOCR geladen (deterministischer Server-OCR-Pfad).")
            return engine
        except Exception:
            return None


def _get_rapidocr() -> Any | None:
    with _ENGINE_LOCK:
        if "rapid" in _ENGINE_PROBED:
            return _CACHED_ENGINES.get("rapid")
        _ENGINE_PROBED.add("rapid")
        if os.environ.get("SPARKUECHE_DISABLE_RAPIDOCR") == "1":
            return None
        try:
            from rapidocr import RapidOCR

            engine = RapidOCR()
            _CACHED_ENGINES["rapid"] = engine
            logger.info("RapidOCR (modern `rapidocr`) geladen.")
            return engine
        except Exception:
            pass
        try:
            from rapidocr_onnxruntime import RapidOCR

            engine = RapidOCR()
            _CACHED_ENGINES["rapid"] = engine
            logger.info("RapidOCR (`rapidocr_onnxruntime`) geladen.")
            return engine
        except Exception:
            return None


def _has_tesseract() -> bool:
    return shutil.which("tesseract") is not None


def _run_paddleocr_boxes(engine: Any, pil_img: Any) -> list[OcrBox]:
    import numpy as np

    arr = np.array(pil_img)
    res = engine.ocr(arr, cls=True)
    boxes: list[OcrBox] = []
    for page in res or []:
        if not page:
            continue
        for entry in page:
            try:
                pts, (txt, conf) = entry[0], entry[1]
                xs = [float(p[0]) for p in pts]
                ys = [float(p[1]) for p in pts]
                if str(txt).strip():
                    boxes.append(OcrBox(min(xs), min(ys), max(xs), max(ys), str(txt).strip(), float(conf or 0.0)))
            except Exception:
                continue
    return boxes


def _parse_rapidocr_result(result: Any) -> list[OcrBox]:
    boxes: list[OcrBox] = []
    if result is None:
        return boxes
    # Modern `rapidocr` v2/v3 gibt RapidOCROutput mit .boxes / .txts / .scores zurück
    if hasattr(result, "boxes") and hasattr(result, "txts"):
        r_boxes = getattr(result, "boxes", None)
        r_txts = getattr(result, "txts", None) or ()
        r_scores = getattr(result, "scores", None)
        if r_boxes is None:
            return boxes
        scores_seq = r_scores if r_scores is not None else [1.0] * len(r_txts)
        for pts, txt, conf in zip(r_boxes, r_txts, scores_seq, strict=False):
            try:
                s_txt = str(txt).strip()
                if not s_txt:
                    continue
                xs = [float(p[0]) for p in pts]
                ys = [float(p[1]) for p in pts]
                boxes.append(OcrBox(min(xs), min(ys), max(xs), max(ys), s_txt, float(conf or 0.0)))
            except Exception:
                continue
        return boxes
    # Legacy `rapidocr_onnxruntime` gibt (raw_list, elapse) zurück
    raw = result[0] if isinstance(result, tuple) and len(result) >= 1 else result
    for entry in raw or []:
        try:
            pts, txt, conf = entry[0], entry[1], entry[2]
            s_txt = str(txt).strip()
            if not s_txt:
                continue
            xs = [float(p[0]) for p in pts]
            ys = [float(p[1]) for p in pts]
            boxes.append(OcrBox(min(xs), min(ys), max(xs), max(ys), s_txt, float(conf or 0.0)))
        except Exception:
            continue
    return boxes


def _run_rapidocr_boxes(engine: Any, pil_img: Any) -> list[OcrBox]:
    import numpy as np

    arr = np.array(pil_img)
    return _parse_rapidocr_result(engine(arr))


def _parse_tesseract_tsv(tsv_text: str) -> list[OcrBox]:
    boxes: list[OcrBox] = []
    reader = csv.DictReader(io.StringIO(tsv_text or ""), delimiter="\t")
    for row in reader:
        try:
            txt = (row.get("text") or "").strip()
            if not txt:
                continue
            conf = float(row.get("conf") or -1.0)
            if conf < 15.0:
                continue
            left = float(row.get("left") or 0.0)
            top = float(row.get("top") or 0.0)
            w = float(row.get("width") or 0.0)
            h = float(row.get("height") or 0.0)
            boxes.append(OcrBox(left, top, left + w, top + h, txt, max(0.0, min(1.0, conf / 100.0))))
        except Exception:
            continue
    return boxes


def _run_tesseract_boxes(pil_img: Any, *, psm: int = 4) -> list[OcrBox]:
    tbin = shutil.which("tesseract")
    if not tbin:
        return []
    tmp_path = ""
    try:
        with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tf:
            tmp_path = tf.name
            pil_img.save(tf, format="PNG")
        proc = subprocess.run(
            [tbin, tmp_path, "stdout", "-l", "deu", "--oem", "1", "--psm", str(psm), "tsv"],
            capture_output=True,
            text=True,
            timeout=25,
            check=False,
        )
        if proc.returncode != 0:
            # Fallback auf eng falls deu-Sprachpaket fehlt
            proc = subprocess.run(
                [tbin, tmp_path, "stdout", "--oem", "1", "--psm", str(psm), "tsv"],
                capture_output=True,
                text=True,
                timeout=25,
                check=False,
            )
        return _parse_tesseract_tsv(proc.stdout)
    except Exception:
        return []
    finally:
        if tmp_path:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


def score_receipt_candidate(parsed: ReceiptPipelineOutput, avg_conf: float = 0.0) -> float:
    """Deterministische Bewertung eines OCR-Kandidaten (Summenabgleich dominiert!)."""
    score = 0.0
    if parsed.checksum_status == "matched":
        score += 120.0
    elif parsed.checksum_status == "mismatch" and parsed.printed_total_eur > 0:
        abs_diff = abs(parsed.checksum_diff_eur)
        if abs_diff <= 0.50:
            score += 65.0
        elif abs_diff <= 2.00:
            score += 35.0
        elif abs_diff <= 5.00:
            score += 15.0
        else:
            score += 2.0
    score += min(45.0, len(parsed.items) * 5.5)
    if parsed.store:
        score += 14.0
    if parsed.receipt_date:
        score += 8.0
    if parsed.printed_total_eur > 0:
        score += 16.0
    score += max(0.0, min(1.0, avg_conf)) * 18.0
    if parsed.is_payment_slip_only:
        score -= 40.0
    return round(score, 2)


def available_ocr_engines() -> list[str]:
    names: list[str] = []
    if _get_paddleocr() is not None:
        names.append("paddleocr")
    if _get_rapidocr() is not None:
        names.append("rapidocr")
    if _has_tesseract():
        names.append("tesseract")
    return names


def _is_strong_candidate(parsed: ReceiptPipelineOutput, avg_conf: float) -> bool:
    """Früher Abbruch sobald ein Abschnitt sicher & sauber gelesen wurde."""
    if parsed.checksum_status == "matched":
        return True
    if len(parsed.items) >= 3 and avg_conf >= 0.68:
        return True
    if len(parsed.items) >= 4:
        return True
    return False


def _evaluate_image_bytes(
    image_bytes: bytes,
    *,
    hint_store: str = "",
    rotation: int = 0,
    paddle: Any | None = None,
    rapid: Any | None = None,
    has_tess: bool = False,
    deadline: float | None = None,
    fast_mode: bool = False,
) -> tuple[float, ReceiptPipelineOutput]:
    """Führt zuerst genau die stärkste verfügbare Engine auf der natürlichen Variante aus.

    Nur wenn der erste Durchlauf schwach ist (< 3 Artikel und kein Summen-Match),
    werden kontrastverstärkte Variante bzw. weitere Engines/PSM-Modi geprüft.
    """
    best_score = -999.0
    best_out = ReceiptPipelineOutput(ocr_engine="none", rotation_applied=rotation)

    def _time_left() -> float:
        if deadline is None:
            return 999.0
        return deadline - time.monotonic()

    natural = _load_pil_rgb(image_bytes, rotation=rotation)
    primary_engine = "paddle" if paddle is not None else ("rapid" if rapid is not None else ("tess" if has_tess else "none"))

    def _score_run(label: str, boxes: list[OcrBox]) -> tuple[float, ReceiptPipelineOutput, float]:
        if not boxes:
            return -999.0, ReceiptPipelineOutput(ocr_engine=label, rotation_applied=rotation), 0.0
        rows = reconstruct_rows_from_boxes(boxes)
        if not rows:
            return -999.0, ReceiptPipelineOutput(ocr_engine=label, rotation_applied=rotation), 0.0
        avg_conf = sum(b.conf for b in boxes) / max(1, len(boxes))
        parsed = parse_receipt_text_deterministic(
            "\n".join(rows),
            hint_store=hint_store,
            engine=label,
            rotation_applied=rotation,
        )
        return score_receipt_candidate(parsed, avg_conf=avg_conf), parsed, avg_conf

    def _try_engine_on_image(engine_key: str, variant_name: str, img: Any) -> bool:
        nonlocal best_score, best_out
        if _time_left() <= 1.0:
            return True
        runs: list[tuple[str, list[OcrBox]]] = []
        if engine_key == "paddle" and paddle is not None:
            try:
                runs.append((f"paddleocr:{variant_name}", _run_paddleocr_boxes(paddle, img)))
            except Exception as exc:
                logger.warning("PaddleOCR fehlgeschlagen (%s): %s", variant_name, exc)
        elif engine_key == "rapid" and rapid is not None:
            try:
                runs.append((f"rapidocr:{variant_name}", _run_rapidocr_boxes(rapid, img)))
            except Exception as exc:
                logger.warning("RapidOCR fehlgeschlagen (%s): %s", variant_name, exc)
        elif engine_key == "tess" and has_tess:
            psms = (4,) if fast_mode else (4, 6)
            for psm in psms:
                if _time_left() <= 1.5:
                    break
                boxes = _run_tesseract_boxes(img, psm=psm)
                if boxes:
                    sc, parsed, avg_conf = _score_run(f"tesseract_psm{psm}:{variant_name}", boxes)
                    if sc > best_score:
                        best_score = sc
                        best_out = parsed
                    if _is_strong_candidate(parsed, avg_conf):
                        return True
            return False

        for label, boxes in runs:
            sc, parsed, avg_conf = _score_run(label, boxes)
            if sc > best_score:
                best_score = sc
                best_out = parsed
            if _is_strong_candidate(parsed, avg_conf):
                return True
        return False

    # 1. Schnellpfad: stärkste Engine auf natürlichem Bild
    if primary_engine != "none":
        if _try_engine_on_image(primary_engine, "natural", natural):
            return best_score, best_out

    # Im schnellen Rotations-Probe-Modus hier stoppen, um falsche Winkel sofort auszuschließen
    if fast_mode or _time_left() <= 2.5:
        return best_score, best_out

    # 2. Kontrastverstärkte Variante nur bei schwachem Erstlauf
    enhanced_img = None
    cv_arr = _enhance_with_cv2(natural)
    if cv_arr is not None:
        from PIL import Image

        enhanced_name, enhanced_img = "cv2_clahe", Image.fromarray(cv_arr)
    else:
        enhanced_name, enhanced_img = "pil_flat", _enhance_with_pillow(natural)

    if primary_engine != "none":
        if _try_engine_on_image(primary_engine, enhanced_name, enhanced_img):
            return best_score, best_out

    # 3. Sekundäre Engine nur als Fallback, wenn bisher kaum Artikel gefunden wurden
    if len(best_out.items) < 2 and best_out.checksum_status != "matched" and _time_left() > 4.0:
        for fallback_key in ("rapid", "tess"):
            if fallback_key == primary_engine:
                continue
            if fallback_key == "rapid" and rapid is None:
                continue
            if fallback_key == "tess" and not has_tess:
                continue
            if _try_engine_on_image(fallback_key, "natural", natural):
                return best_score, best_out

    return best_score, best_out


def split_tall_image_into_tiles(pil_img: Any, *, max_tiles: int = 5, overlap_ratio: float = 0.24) -> list[Any]:
    """Teilt sehr lange Kassenbons (h/w > 2.2) in überlappende Abschnitte auf, damit OCR-Zeichen groß genug bleiben."""
    from PIL import Image

    w, h = pil_img.size
    if w <= 0 or h <= 0 or (h / w) <= 2.2:
        return [pil_img]

    tile_h = max(900, min(1600, int(round(w * 1.45))))
    step = max(400, int(round(tile_h * (1.0 - overlap_ratio))))
    tiles: list[Any] = []
    y = 0
    while y < h and len(tiles) < max_tiles:
        bottom = min(h, y + tile_h)
        if len(tiles) == max_tiles - 1:
            bottom = h
        crop = pil_img.crop((0, y, w, bottom))
        cw, ch = crop.size
        if cw < 900:
            scale = min(1.8, 1000.0 / max(1, cw))
            crop = crop.resize((int(round(cw * scale)), int(round(ch * scale))), Image.Resampling.LANCZOS)
        tiles.append(crop)
        if bottom >= h:
            break
        y += step
    return tiles


def _norm_item_name(item: dict[str, Any]) -> str:
    return re.sub(r"[^a-z0-9äöüß]+", "", str(item.get("name") or "").lower())


def _norm_item_key(item: dict[str, Any]) -> tuple[str, float]:
    return (
        _norm_item_name(item),
        round(float(item.get("price_eur") or 0.0), 2),
    )


def _items_fuzzy_match(a: dict[str, Any], b: dict[str, Any]) -> bool:
    """Erkennt denselben Artikel an einer Foto-Nahtstelle trotz kleiner OCR-Abweichung.

    Kurze Namen (< 10 Zeichen ohne Sonderzeichen) müssen exakt übereinstimmen,
    damit unterschiedliche Produkte zum selben Preis (z. B. „Artikel 0A“ vs. „Artikel 1A“)
    niemals fälschlich zusammengelegt werden.
    """
    pa = round(float(a.get("price_eur") or 0.0), 2)
    pb = round(float(b.get("price_eur") or 0.0), 2)
    if abs(pa - pb) > 0.005:
        return False
    na = _norm_item_name(a)
    nb = _norm_item_name(b)
    if not na or not nb:
        return False
    if na == nb:
        return True
    if min(len(na), len(nb)) < 10:
        return False
    return difflib.SequenceMatcher(None, na, nb).ratio() >= 0.84


def _is_better_item_name(candidate: str, current: str) -> bool:
    """Bevorzugt längere, sauberere Artikelnamen ohne führende OCR-Ziffernfragmente."""
    cand_bad = int(bool(re.match(r"^\d{3,}\b", candidate.strip())))
    curr_bad = int(bool(re.match(r"^\d{3,}\b", current.strip())))
    if cand_bad != curr_bad:
        return cand_bad < curr_bad
    return len(candidate) > len(current)


def _find_seam_overlap(
    merged_items: list[dict[str, Any]],
    sec_items: list[dict[str, Any]],
) -> tuple[int, list[tuple[int, int]]]:
    """Ermittelt, wie viele führende Zeilen von ``sec_items`` eine Überlappung mit dem Ende von ``merged_items`` sind.

    1) Exakter/Fuzzy-Präfix-Abgleich (höchste Priorität).
    2) Anker-Abgleich: erlaubt 1–3 zerschnittene/fehlerhaft gelesene Randzeilen oben im Folgefoto
       (z. B. „Ins n H 00 g 0,84“ vor zwei exakt passenden Folgezeilen „Joghurt Eis“ + „Kyoto Ramen“).
    """
    n_m = len(merged_items)
    n_s = len(sec_items)
    if n_m == 0 or n_s == 0:
        return 0, []

    max_k = min(10, n_m, n_s)
    for k in range(max_k, 0, -1):
        tail_start = n_m - k
        if all(_items_fuzzy_match(merged_items[tail_start + j], sec_items[j]) for j in range(k)):
            return k, [(tail_start + j, j) for j in range(k)]

    # Anker-Abgleich mit max. 3 Randzeilen Toleranz am Anfang des neuen Fotos
    best: tuple[tuple[int, int, int], int, list[tuple[int, int]]] | None = None
    min_m = max(0, n_m - 10)
    max_s_start = min(3, n_s - 1)
    for s_start in range(1, max_s_start + 1):
        for m_start in range(min_m, n_m):
            run_len = 0
            while (
                m_start + run_len < n_m
                and s_start + run_len < n_s
                and _items_fuzzy_match(merged_items[m_start + run_len], sec_items[s_start + run_len])
            ):
                run_len += 1
            if run_len == 0:
                continue
            trailing_gap = n_m - (m_start + run_len)
            if trailing_gap > 1:
                continue
            # Bei nur 1 Ankerzeile sehr streng bleiben: langer Name + passender Preis in der Randzeile davor
            if run_len == 1:
                if s_start != 1 or m_start == 0:
                    continue
                if len(_norm_item_name(merged_items[m_start])) < 12:
                    continue
                prev_price = round(float(merged_items[m_start - 1].get("price_eur") or 0.0), 2)
                lead_price = round(float(sec_items[0].get("price_eur") or 0.0), 2)
                if abs(prev_price - lead_price) > 0.005:
                    continue
            else:
                # Bei >= 2 aufeinanderfolgenden Treffern prüfen, ob die Randzeile(n) davor preisgleich
                # oder deutlich verstümmelt sind (Edge-Crop-Fragment).
                prefix_ok = True
                for off in range(1, s_start + 1):
                    s_idx = s_start - off
                    m_idx = m_start - off
                    lead_item = sec_items[s_idx]
                    lead_price = round(float(lead_item.get("price_eur") or 0.0), 2)
                    lead_name = _norm_item_name(lead_item)
                    if m_idx >= 0:
                        m_price = round(float(merged_items[m_idx].get("price_eur") or 0.0), 2)
                        if abs(lead_price - m_price) <= 0.005:
                            continue
                    if len(lead_name) <= 8:
                        continue
                    prefix_ok = False
                    break
                if not prefix_ok:
                    continue

            drop_count = s_start + run_len
            pairs = [(m_start + j, s_start + j) for j in range(run_len)]
            score = (run_len, -trailing_gap, -s_start)
            if best is None or score > best[0]:
                best = (score, drop_count, pairs)

    if best is not None:
        return best[1], best[2]
    return 0, []


def merge_receipt_sections(sections: list[ReceiptPipelineOutput]) -> ReceiptPipelineOutput:
    """Führt überlappende Fotos/Kacheln eines langen Bons zusammen und entfernt echte Grenz-Überlappungen (auch fuzzy & mit Anker)."""
    if not sections:
        return ReceiptPipelineOutput(ocr_engine="none")
    if len(sections) == 1:
        return sections[0]

    merged_items: list[dict[str, Any]] = []
    store = ""
    receipt_date = ""
    printed_total = 0.0
    pfand_total = 0.0
    bag_total = 0.0
    discount_total = 0.0
    raw_chunks: list[str] = []
    engines: list[str] = []

    for idx, sec in enumerate(sections):
        if sec.store and not store:
            store = sec.store
        if sec.receipt_date and not receipt_date:
            receipt_date = sec.receipt_date
        if sec.printed_total_eur > printed_total:
            printed_total = sec.printed_total_eur
        pfand_total += sec.pfand_total_eur
        bag_total += sec.bag_total_eur
        discount_total += sec.discount_total_eur
        if sec.raw_ocr_text:
            raw_chunks.append(f"--- Abschnitt {idx + 1} ({sec.ocr_engine}) ---\n{sec.raw_ocr_text}")
        if sec.ocr_engine and sec.ocr_engine not in engines:
            engines.append(sec.ocr_engine)

        sec_items = list(sec.items or [])
        overlap_len, pairs = _find_seam_overlap(merged_items, sec_items)
        for m_idx, s_idx in pairs:
            prev_name = str(merged_items[m_idx].get("name") or "")
            next_name = str(sec_items[s_idx].get("name") or "")
            if _is_better_item_name(next_name, prev_name):
                merged_items[m_idx]["name"] = next_name
                merged_items[m_idx]["amount"] = sec_items[s_idx].get("amount", merged_items[m_idx].get("amount"))
                merged_items[m_idx]["category"] = sec_items[s_idx].get("category", merged_items[m_idx].get("category"))
        merged_items.extend(sec_items[overlap_len:])

    # Sicherheitsnetz auch nach dem Zusammenführen: keine doppelte Gesamtsumme als letzter Artikel
    if printed_total > 0 and len(merged_items) >= 2:
        raw_sum = round(sum(float(i["price_eur"]) for i in merged_items), 2)
        last_price = round(float(merged_items[-1]["price_eur"]), 2)
        without_last = round(raw_sum - last_price + pfand_total + bag_total + discount_total, 2)
        if abs(last_price - printed_total) <= 0.01 and abs(without_last - printed_total) <= 0.15:
            merged_items.pop()

    cooking = round(sum(float(i["price_eur"]) for i in merged_items if str(i.get("budget_category", "")).startswith("🍳")), 2)
    snacks = round(sum(float(i["price_eur"]) for i in merged_items if str(i.get("budget_category", "")).startswith("🍿")), 2)
    other = round(sum(float(i["price_eur"]) for i in merged_items if str(i.get("budget_category", "")).startswith("🥡")), 2)
    items_sum = round(sum(float(i["price_eur"]) for i in merged_items), 2)
    reconciled = round(items_sum + pfand_total + bag_total + discount_total, 2)
    if printed_total > 0:
        diff = round(reconciled - printed_total, 2)
        status = "matched" if abs(diff) <= 0.05 else "mismatch"
    else:
        diff = 0.0
        status = "unknown"

    notes: list[str] = []
    if pfand_total > 0:
        notes.append(f"Pfand: {pfand_total:.2f} €".replace(".", ","))
    if bag_total > 0:
        notes.append(f"Taschen: {bag_total:.2f} €".replace(".", ","))
    if discount_total < 0:
        notes.append(f"Rabatte: {discount_total:.2f} €".replace(".", ","))

    return ReceiptPipelineOutput(
        store=store,
        source_label=store or "Unbekannter Markt",
        receipt_date=receipt_date,
        is_payment_slip_only=all(s.is_payment_slip_only for s in sections) and not merged_items,
        items=merged_items,
        cooking_total_eur=cooking,
        snacks_total_eur=snacks,
        other_food_total_eur=other,
        excluded_note=" · ".join(notes),
        raw_ocr_text="\n\n".join(raw_chunks),
        printed_total_eur=round(printed_total, 2),
        parsed_items_total_eur=items_sum,
        reconciled_total_eur=reconciled,
        checksum_diff_eur=diff,
        checksum_status=status,
        ocr_engine="+".join(engines) if engines else "none",
        rotation_applied=sections[0].rotation_applied,
        pfand_total_eur=round(pfand_total, 2),
        bag_total_eur=round(bag_total, 2),
        discount_total_eur=round(discount_total, 2),
    )


def _pil_to_png_bytes(pil_img: Any) -> bytes:
    buf = io.BytesIO()
    pil_img.save(buf, format="PNG")
    return buf.getvalue()


def scan_receipt_images_deterministic(
    raw_images: list[bytes],
    *,
    hint_store: str = "",
    base_rotation: int = 0,
    max_budget_sec: float = _DEFAULT_SCAN_BUDGET_SEC,
) -> ReceiptPipelineOutput:
    """Liest 1–8 Kassenbon-Fotos (oder gekachelte lange Bons) schnell & deterministisch ohne LLM aus.

    Merkt sich die erkannte Drehung (z. B. 90°/270° bei quer fotografierten Bon-Streifen)
    über alle Abschnitte desselben Bons und bricht zusätzliche Fallback-Durchläufe ab,
    sobald das Zeitbudget erreicht ist (verhindert Gateway-Timeouts).
    """
    if not raw_images:
        return ReceiptPipelineOutput(ocr_engine="none")

    paddle = _get_paddleocr()
    rapid = _get_rapidocr()
    has_tess = _has_tesseract()
    if paddle is None and rapid is None and not has_tess:
        raise RuntimeError(
            "Auf dem Server ist aktuell keine lokale OCR-Engine installiert "
            "(PaddleOCR, RapidOCR oder Tesseract). Bitte `pip install -r sparkueche/requirements-ocr.txt` "
            "oder `apt install tesseract-ocr tesseract-ocr-deu` ausführen."
        )

    deadline = time.monotonic() + max(10.0, float(max_budget_sec))
    learned_rotation = base_rotation % 360
    has_learned_rotation = False
    all_sections: list[ReceiptPipelineOutput] = []

    for raw_blob in raw_images[:MAX_RECEIPT_IMAGES]:
        if time.monotonic() >= deadline:
            logger.warning("Bon-OCR Zeitbudget erreicht nach %d Abschnitt(en).", len(all_sections))
            break

        # Sehr lange Einzelbilder automatisch in überlappende Streifen kacheln
        tiled_blobs: list[bytes] = [raw_blob]
        try:
            loaded = _load_pil_rgb(raw_blob, rotation=learned_rotation if has_learned_rotation else base_rotation)
            tiles = split_tall_image_into_tiles(loaded)
            if len(tiles) > 1:
                tiled_blobs = [_pil_to_png_bytes(t) for t in tiles]
        except Exception:
            tiled_blobs = [raw_blob]

        start_rot = 0 if len(tiled_blobs) > 1 else (learned_rotation if has_learned_rotation else base_rotation)
        for blob in tiled_blobs:
            if time.monotonic() >= deadline:
                break
            best_score, best_out = _evaluate_image_bytes(
                blob,
                hint_store=hint_store,
                rotation=start_rot,
                paddle=paddle,
                rapid=rapid,
                has_tess=has_tess,
                deadline=deadline,
            )
            # Wenn ein Abschnitt bei der Start-Drehung kaum Artikel zeigt, andere Winkel im Fast-Modus testen
            if (
                len(tiled_blobs) == 1
                and best_out.checksum_status != "matched"
                and len(best_out.items) < 2
                and (deadline - time.monotonic()) > 6.0
            ):
                for alt_rot in (90, 270, 180):
                    test_rot = (base_rotation + alt_rot) % 360
                    if test_rot == start_rot:
                        continue
                    if (deadline - time.monotonic()) <= 3.0:
                        break
                    alt_score, alt_out = _evaluate_image_bytes(
                        blob,
                        hint_store=hint_store,
                        rotation=test_rot,
                        paddle=paddle,
                        rapid=rapid,
                        has_tess=has_tess,
                        deadline=deadline,
                        fast_mode=True,
                    )
                    if alt_score > best_score + 6.0:
                        best_score = alt_score
                        best_out = alt_out
                        learned_rotation = test_rot
                        has_learned_rotation = True
                        if best_out.checksum_status == "matched" or len(best_out.items) >= 3:
                            break
            elif len(best_out.items) >= 2 and not has_learned_rotation and len(tiled_blobs) == 1:
                learned_rotation = start_rot
                has_learned_rotation = True

            all_sections.append(best_out)

    merged = merge_receipt_sections(all_sections)
    if len(all_sections) > 1:
        part_note = f"{len(all_sections)} Abschnitte zusammengeführt"
        merged.excluded_note = f"{part_note} · {merged.excluded_note}" if merged.excluded_note else part_note
    return merged
