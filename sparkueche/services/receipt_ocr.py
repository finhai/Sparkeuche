"""Deterministische deutsche Kassenbon-/eBon-Analyse sowie lokale Non-LLM-OCR-Pipeline.

Reduziert die Vision-LLM-Last auf ein Minimum:
1. Digitale eBons/Textbelege werden zu 100 % regelbasiert und ohne KI geparst.
2. Vorbereitete Kassenbon-Bilder durchlaufen zuerst lokale OCR-Engines
   (optional lokaler PaddleOCR-/RapidOCR-HTTP-Dienst über SPARKUECHE_LOCAL_OCR_URL,
   in-process rapidocr_onnxruntime oder lokales Tesseract-CLI mit Sprachpaket 'deu').
3. Erst bei niedriger OCR-Konfidenz fällt LocalKitchenClient auf Ollama-Vision zurück.
"""

from __future__ import annotations

import base64
import ipaddress
import logging
import os
import re
import shutil
import socket
import subprocess
from typing import Any
from urllib.parse import urlparse

from db.inventory_repo import sanitize_amount_label
from services.ingredient_icons import sanitize_product_name
from services.offers.base import _build_boundary_regex, infer_inventory_category
from services.receipt_enhance import (
    sanitize_excluded_note,
    sanitize_receipt_store,
)

logger = logging.getLogger("services.receipt_ocr")

_ABBREVIATION_RULES: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\bG\s*&\s*G\b", re.IGNORECASE), "GUT&GÜNSTIG"),
    (re.compile(r"\bK-?CL\.?\b", re.IGNORECASE), "K-Classic"),
    (re.compile(r"\bRBW\b", re.IGNORECASE), "REWE Beste Wahl"),
    (re.compile(r"\bALNAT\.?\b", re.IGNORECASE), "Alnatura"),
    (re.compile(r"\bTOM\.?\s*PASS\.?\b|\bPASS\.?\s*TOM\.?\b", re.IGNORECASE), "Passierte Tomaten"),
    (re.compile(r"\bTOM\.?\s*MARK\b", re.IGNORECASE), "Tomatenmark"),
    (re.compile(r"\bCH\.?\s*TOM(?:AT)?\.?\b|\bRISPENTOM\.?\b", re.IGNORECASE), "Tomaten"),
    (re.compile(r"\bHAFERDR\.?\b|\bHAFER\s*DR\.?\b", re.IGNORECASE), "Haferdrink"),
    (re.compile(r"\bSOJADR\.?\b", re.IGNORECASE), "Sojadrink"),
    (re.compile(r"\bMANDELDR\.?\b", re.IGNORECASE), "Mandeldrink"),
    (re.compile(r"\bH-?MILCH\b", re.IGNORECASE), "H-Milch"),
    (re.compile(r"\bFRISCHM\.?\b", re.IGNORECASE), "Frischmilch"),
    (re.compile(r"\bJOGH\.?\b|\bNAT\.?\s*JOGH\.?\b", re.IGNORECASE), "Joghurt"),
    (re.compile(r"\bMOZZAR\.?\b|\bMOZZ\.?\b", re.IGNORECASE), "Mozzarella"),
    (re.compile(r"\bCR[EÈ]ME\s*FR\.?\b", re.IGNORECASE), "Crème fraîche"),
    (re.compile(r"\bSCHLAGS\.?\b", re.IGNORECASE), "Schlagsahne"),
    (re.compile(r"\bFRISCHK\.?\b", re.IGNORECASE), "Frischkäse"),
    (re.compile(r"\bGOUDA\s*J\.?\b", re.IGNORECASE), "Gouda jung"),
    (re.compile(r"\bEMMENT\.?\b", re.IGNORECASE), "Emmentaler"),
    (re.compile(r"\bPARMES\.?\b", re.IGNORECASE), "Parmesan"),
    (re.compile(r"\bRÄUCH\.?\s*LACHS\b|\bRAUCHL\.?\b", re.IGNORECASE), "Räucherlachs"),
    (re.compile(r"\bHÄHN\.?\s*BR(?:UST)?\.?\b", re.IGNORECASE), "Hähnchenbrustfilet"),
    (re.compile(r"\bSCHWEINEFIL\.?\b", re.IGNORECASE), "Schweinefilet"),
    (re.compile(r"\bRINDERH\.?\b|\bRIND\.?\s*HACK\.?\b", re.IGNORECASE), "Rinderhackfleisch"),
    (re.compile(r"\bGEM\.?\s*HACK\.?\b", re.IGNORECASE), "Gemischtes Hackfleisch"),
    (re.compile(r"\bSPAGH\.?\b", re.IGNORECASE), "Spaghetti"),
    (re.compile(r"\bPENNE\s*RIG\.?\b", re.IGNORECASE), "Penne Rigate"),
    (re.compile(r"\bBASMAT(?:I)?\.?\s*R\.?\b", re.IGNORECASE), "Basmatireis"),
    (re.compile(r"\bJASMINR\.?\b", re.IGNORECASE), "Jasminreis"),
    (re.compile(r"\bSONNENBL\.?\s*[ÖO]L\b", re.IGNORECASE), "Sonnenblumenöl"),
    (re.compile(r"\bOLIVEN[ÖO]L\b", re.IGNORECASE), "Olivenöl"),
    (re.compile(r"\bRAPS[ÖO]L\b", re.IGNORECASE), "Rapsöl"),
    (re.compile(r"\bKART\.?\b", re.IGNORECASE), "Kartoffeln"),
    (re.compile(r"\bZWIEB\.?\b", re.IGNORECASE), "Zwiebeln"),
    (re.compile(r"\bKNOBL\.?\b", re.IGNORECASE), "Knoblauch"),
    (re.compile(r"\bSALATG\.?\b|\bGURKE\s*SCHL\.?\b", re.IGNORECASE), "Salatgurke"),
    (re.compile(r"\bPAPRIKA\s*M\.?\b", re.IGNORECASE), "Paprika Mix"),
    (re.compile(r"\bKAROTT\.?\b|\bMÖHR\.?\b", re.IGNORECASE), "Karotten"),
    (re.compile(r"\bCHAMP\.?\b", re.IGNORECASE), "Champignons"),
    (re.compile(r"\bBROKK\.?\b", re.IGNORECASE), "Brokkoli"),
    (re.compile(r"\bAVOC\.?\b", re.IGNORECASE), "Avocado"),
    (re.compile(r"\bBANAN\.?\b", re.IGNORECASE), "Bananen"),
    (re.compile(r"\bÄPF\.?\b|\bAPFEL\s*TAF\.?\b", re.IGNORECASE), "Äpfel"),
    (re.compile(r"\bZITR\.?\b", re.IGNORECASE), "Zitronen"),
    (re.compile(r"\bVOLLK\.?\s*BROT\b", re.IGNORECASE), "Vollkornbrot"),
    (re.compile(r"\bTOASTBR\.?\b", re.IGNORECASE), "Toastbrot"),
    (re.compile(r"\bHAFERFL\.?\b", re.IGNORECASE), "Haferflocken"),
    (re.compile(r"\bKOKOSM\.?\b", re.IGNORECASE), "Kokosmilch"),
    (re.compile(r"\bKIDNEYB\.?\b", re.IGNORECASE), "Kidneybohnen"),
    (re.compile(r"\bKICHERERBS\.?\b", re.IGNORECASE), "Kichererbsen"),
    (re.compile(r"\bERDNUSSM\.?\b", re.IGNORECASE), "Erdnussmus"),
    (re.compile(r"\bSCHOKOL\.?\b|\bSCHOK\.?\b", re.IGNORECASE), "Schokolade"),
    (re.compile(r"\bMINERALW\.?\b", re.IGNORECASE), "Mineralwasser"),
    (re.compile(r"\bAPFELSCH\.?\b", re.IGNORECASE), "Apfelschorle"),
    (re.compile(r"\bORANGENS\.?\b", re.IGNORECASE), "Orangensaft"),
    (re.compile(r"\bTOIL\.?\s*PAP\.?\b", re.IGNORECASE), "Toilettenpapier"),
    (re.compile(r"\bKÜCHENR\.?\b", re.IGNORECASE), "Küchenrolle"),
    (re.compile(r"\bSPÜLM\.?\b", re.IGNORECASE), "Spülmittel"),
    (re.compile(r"\bGESCHIRRT\.?\b", re.IGNORECASE), "Geschirrspültabs"),
    (re.compile(r"\bRONANASALAT\b", re.IGNORECASE), "Romanasalat"),
    (re.compile(r"\bROMANASALAT\b", re.IGNORECASE), "Romanasalat"),
    (re.compile(r"\bKAFFED?RINK\b", re.IGNORECASE), "Kaffeedrink"),
    (re.compile(r"\bCAPUC\.?\b", re.IGNORECASE), "Cappuccino"),
    (re.compile(r"\bGR[I1][EF8][S5]{1,2}P\.?\s*M\.?(?=\s|$)", re.IGNORECASE), "Grießpudding mit"),
    (re.compile(r"\bGR[I1][EF8][S5]{1,2}P\.?(?=\s|$)", re.IGNORECASE), "Grießpudding"),
    (re.compile(r"\bGR[I1][EF8][S5]{1,2}PUDDING\b", re.IGNORECASE), "Grießpudding"),
    (re.compile(r"\bG?L[UÜ]E?HW[UÜ]E?RMCHEN\b", re.IGNORECASE), "Glühwürmchen"),
    (re.compile(r"\b(?!weizenmehl\b)[WNMH]E[IT1]ZE[NM]MEHL\b", re.IGNORECASE), "WEIZENMEHL"),
    (re.compile(r"\b(WEIZENMEHL|ROGGENMEHL|DINKELMEHL)\s+[1TI](405|55[0O]|630|050|150|370)\b", re.IGNORECASE), r"\1 T\2"),
    (re.compile(r"\b(WEIZENMEHL|ROGGENMEHL|DINKELMEHL)\s+T55O\b", re.IGNORECASE), r"\1 T550"),
    (re.compile(r"\b([A-ZÄÖÜa-zäöüß]{4,})\s+(?:BI|B10|B1O|BI0)$", re.IGNORECASE), r"\1 BIO"),
)

_PAYMENT_SLIP_RE = re.compile(
    r"(kunden?[-\s]*beleg|kunde[-\s]*billeg|zahlungsbeleg|ec[-\s]*cash|gi?ro\s*card|"
    r"kontaktlos|contactless|(?:debit\s+)?(?:m|n|rn)?aster\s*card|stercard|zahlung\s+erfolgt|autorisierung|vu[-\s]*n(?:umme)?r\.?|terminal[-\s]*id|a\.?i\.?d\.?\s*:)",
    re.IGNORECASE,
)

_HEADER_SKIP_RE = re.compile(
    r"^(?:kasse\b|kassierer|bediener|filiale\b|markt\s*\d|tel\.?|telefon|fax|www\.|http|"
    r"steuernr|ust[-\s]*id|uid\b|datum\b|uhrzeit\b|bon[-\s]*nr|beleg[-\s]*nr|"
    r"trace[-\s]*nr|vu[-\s]*nr|pos[-\s]*info|as[-\s]*zeit|as[-\s]*proc|capt\.?-\s*ref|"
    r"tse\b|signatur|seriennr|transaktion|vielen\s+dank|danke\s+für|öffnungszeiten|mo[-\s]*sa|"
    r"gmbh|ohg|kg\b|ag\b|str\.|straße|platz\b|plz\b|eur\b|bezahlung\b|approved\b|zahlung\s+erfolgt|\d{5}\s+[a-zäöüß])",
    re.IGNORECASE,
)

_TOTAL_LINE_RE = re.compile(
    r"\b(?:summe|su[mn]{1,2}e|gesamtbetrag|gesamt|zu\s+zahlen|endbetrag|rechnungsbetrag|total|"
    r"bar\s+eur|ec[-\s]*zahlung|kartenzahlung|betrag\s+eur)(?:eur|\b)",
    re.IGNORECASE,
)

_CORRUPTED_TOTAL_NAME_RE = re.compile(
    r"^(?:se|su|sum|summ|summe|sme|sume|er|ur|ir|eu|ejr|flr|eur|br|bra|brt|bru|betr|ges|gesa|bar|net|mw|mwst|ust|st|steu|[abce]\s*=)\s*(?:\d\s*)?(?:er|eur)?$",
    re.IGNORECASE,
)

_FOOTER_STOP_RE = re.compile(
    r"\b(?:su[mn]{1,2}e|gesamtbetrag|zu\s+zahlen|endbetrag|rechnungsbetrag|bar\s+eur|betrag\s+eur|"
    r"geg\.?\s*(?:bar|mastercard|visa|karte|ec|girocard|debit|kredit|credit|maestro|apple|google|pay)|"
    r"kunden?[-\s]*beleg|kunde[-\s]*billeg|zahlungsbeleg|ec[-\s]*beleg|ec[-\s]*zahlung|kartenzahlung|"
    r"bezahlung\b|zahlung\s+erfolgt|approved\b|debit\s+mastercard|contactless|steuer\s*%|"
    r"tse[-\s]*(?:signatur|nr|transaktion)|tr(?:ace)?[-\s]*nr)\b|(?:m|n|rn)?aster\s*card|stercard|gi?ro\s*card",
    re.IGNORECASE,
)


def _is_tax_breakdown_line(line: str) -> bool:
    s = (line or "").strip()
    if not s:
        return False
    if re.search(r"(?:^|\s)(?:[abceABCE8]|[abceABCE]\s*=)\s*(?:7|19|0|5|16)(?:[.,]0)?\s*%(?=\s|$|\d)", s):
        return True
    if re.search(r"\b(?:7|19)(?:[.,]0)?\s*%(?=\s|$|\d)", s):
        if len(re.findall(r"\d{1,4}[.,]\d{1,2}", s)) >= 1 or re.search(
            r"\b(?:mwst|ust|steuer|netto|brutto|bra|gesamt|we\b|b\s*=|a\s*=)\b", s, re.IGNORECASE
        ):
            return True
    return False


_TAX_OR_CHANGE_RE = re.compile(
    r"\b(?:zwischensumme|mwst|ust\b|steuer|netto|brutto|rückgeld|wechselgeld|"
    r"geg\.?\s*(?:bar|mastercard|visa|karte|ec|girocard|debit|kredit|credit|maestro|apple|google|pay)|gegeben|"
    r"mastercard|visa\b|debit\s+card|debit\s+mastercard|contactless|zahlung\s+erfolgt|approved\b|"
    r"trace[-\s]*nr|vu[-\s]*nr|pos[-\s]*info|as[-\s]*zeit|as[-\s]*proc|capt\.?-\s*ref|b\s*=\s*\d|"
    r"eur\s*=\s*|punkte|payback|deutschlandcard|edeka\s*genuss|bonus|rabattaktion)\b|"
    r"(?:m|n|rn)?aster\s*card|stercard|gi?ro\s*card|maestro",
    re.IGNORECASE,
)

_EXCLUDED_DEPOSIT_OR_FEE_RE = re.compile(
    r"\b(?:pfand|leergut|einwegpfand|mehrwegpfand|pfandrückgabe|pfandbon|tragetasche|"
    r"papiertüte|papiertasche|einkaufstasche|beutel|kühlbox|rabatt|sofortrabatt|coupon|"
    r"gutschein|preisnachlass|storno|preiskorrektur|mitarbeiter[-\s]*rabatt)\b",
    re.IGNORECASE,
)

_NON_FOOD_EXCLUDE_RE = _build_boundary_regex(
    (
        "toilettenpapier",
        "klopapier",
        "küchenrolle",
        "küchentücher",
        "zewa",
        "taschentücher",
        "spülmittel",
        "handspülmittel",
        "spülmaschinentabs",
        "geschirrspültabs",
        "spültabs",
        "klarspüler",
        "waschmittel",
        "vollwaschmittel",
        "colorwaschmittel",
        "weichspüler",
        "allzweckreiniger",
        "badreiniger",
        "wc-reiniger",
        "glasreiniger",
        "entkalker",
        "scheuermilch",
        "duschgel",
        "duschbad",
        "shampoo",
        "haarspülung",
        "handseife",
        "flüssigseife",
        "zahnpasta",
        "zahncreme",
        "zahnbürste",
        "mundspülung",
        "deo",
        "deodorant",
        "bodylotion",
        "handcreme",
        "sonnencreme",
        "rasierer",
        "rasierklingen",
        "windeln",
        "feuchttücher",
        "wattepads",
        "tampons",
        "binden",
        "müllbeutel",
        "gefrierbeutel",
        "backpapier",
        "alufolie",
        "frischhaltefolie",
        "duftkerze",
        "teelichter",
        "kerze",
        "batterien",
        "batterie",
        "glühbirne",
        "led-lampe",
        "bratpfanne",
        "kochtopf",
        "katzenfutter",
        "hundefutter",
        "katzenstreu",
        "blumenerde",
        "zeitschrift",
        "magazin",
        "tabak",
        "zigarette",
        "zigaretten",
        "briefmarke",
        "telefonkarte",
    )
)

_FROZEN_RE = _build_boundary_regex(
    (
        "tiefkühl",
        "tiefkühlkost",
        "tiefgekühlt",
        "tk",
        "tk-pizza",
        "tiefkühlpizza",
        "steinofenpizza",
        "pizza",
        "pommes",
        "pommes frites",
        "kroketten",
        "beeren-mix tk",
        "spinat tk",
        "rahmspinat",
        "erbsen tk",
        "pfannengemüse",
        "tk-gemüse",
        "gemüsepfanne",
        "asiapfanne",
        "fischstäbchen",
        "gyoza",
        "dumplings",
        "frühlingsrollen",
        "joghurt eis",
        "joghurt-eis",
        "joghurteis",
        "fruchteis",
        "milcheis",
        "wassereis",
        "stieleis",
        "eis am stiel",
        "speiseeis",
        "eiscreme",
        "frozen yogurt",
        "sorbet",
    )
)
_FROZEN_NON_PIZZA_GUARD_RE = _build_boundary_regex(
    ("pizzateig", "pizzasauce", "pizzasoße", "pizzatomaten", "pizzakäse", "pizzagewürz")
)

_ASIA_RE = _build_boundary_regex(
    (
        "sojasauce",
        "sojasoße",
        "tamari",
        "teriyaki",
        "hoisin",
        "austernsauce",
        "austernsoße",
        "fischsauce",
        "fischsoße",
        "nam pla",
        "sriracha",
        "sweet chili",
        "chilisauce",
        "sambal",
        "sesamöl",
        "chiliöl",
        "lao gan ma",
        "laoganma",
        "kokosmilch",
        "kokosnussmilch",
        "kokosnuss-milch",
        "kokoscreme",
        "currypaste",
        "thai-curry",
        "massaman",
        "panang",
        "kimchi",
        "miso",
        "misopaste",
        "nori",
        "seetang",
        "udon",
        "ramen",
        "ramyun",
        "buldak",
        "soba",
        "reisnudeln",
        "glasnudeln",
        "mie-nudeln",
        "gochujang",
        "wasabi",
        "reisessig",
        "mirin",
        "pak choi",
        "bok choy",
        "shiitake",
        "panko",
        "edamame",
    )
)

_DRINKS_RE = _build_boundary_regex(
    (
        "cola",
        "coca-cola",
        "pepsi",
        "fanta",
        "sprite",
        "spezi",
        "limo",
        "limonade",
        "eistee",
        "energy drink",
        "red bull",
        "orangensaft",
        "apfelsaft",
        "multivitaminsaft",
        "traubensaft",
        "kirschsaft",
        "ananassaft",
        "fruchtsaft",
        "direktsaft",
        "nektar",
        "saft",
        "apfelschorle",
        "schorle",
        "mineralwasser",
        "sprudel",
        "tafelwasser",
        "bier",
        "pils",
        "weizenbier",
        "weißbier",
        "helles",
        "radler",
        "malzbier",
        "wein",
        "rotwein",
        "weißwein",
        "roséwein",
        "glühwein",
        "sekt",
        "prosecco",
        "champagner",
        "kaffee",
        "kaffeebohnen",
        "filterkaffee",
        "espresso",
        "cappuccino",
        "kaffeedrink",
        "kaffedrink",
        "tee",
        "grüntee",
        "kräutertee",
        "schwarztee",
        "matcha",
        "trinkkakao",
        "kaba",
        "smoothie",
    )
)

_NON_BEVERAGE_COOKING_GUARD_RE = _build_boundary_regex(
    (
        "zitronensaft",
        "limettensaft",
        "tomatensaft",
        "weißweinessig",
        "rotweinessig",
        "weinessig",
        "reiswein",
        "kochwein",
        "mirin",
        "weintrauben",
        "bierwurst",
        "bierschinken",
        "bierhefe",
        "backkakao",
        "kakaopulver",
    )
)

_SNACKS_RE = _build_boundary_regex(
    (
        "chips",
        "kartoffelchips",
        "tortilla chips",
        "nachos",
        "flips",
        "erdnussflips",
        "salzstangen",
        "popcorn",
        "cracker",
        "schokolade",
        "vollmilchschokolade",
        "zartbitterschokolade",
        "schoko",
        "praline",
        "pralinen",
        "kekse",
        "keks",
        "cookies",
        "gummibärchen",
        "fruchtgummi",
        "glühwürmchen",
        "gluehwuermchen",
        "haribo",
        "bonbon",
        "bonbons",
        "riegel",
        "müsliriegel",
        "nutella",
        "nuss-nougat-creme",
        "nuss-nougat",
        "schokocreme",
        "haselnusscreme",
        "grand dessert",
        "mousse au chocolat",
        "schokopudding",
        "pudding",
        "milchreis",
        "grießbrei",
        "studentenfutter",
    )
)

_PANTRY_DRY_RE = _build_boundary_regex(
    (
        "passata",
        "passierte tomaten",
        "dosentomaten",
        "geschälte tomaten",
        "gehackte tomaten",
        "stückige tomaten",
        "pizzatomaten",
        "polpa",
        "tomatenmark",
        "tomatensauce",
        "tomatensoße",
        "nudelsauce",
        "pizzasauce",
        "bolognese",
        "sugo",
        "pesto",
        "ketchup",
        "senf",
        "mayonnaise",
        "mayo",
        "remoulade",
        "essig",
        "balsamico",
        "apfelessig",
        "olivenöl",
        "rapsöl",
        "sonnenblumenöl",
        "pflanzenöl",
        "bratöl",
        "knoblauchöl",
        "speiseöl",
        "paprikapulver",
        "knoblauchpulver",
        "zwiebelpulver",
        "chilipulver",
        "currypulver",
        "backkakao",
        "backpulver",
        "gewürz",
        "gewürze",
        "salz",
        "pfeffer",
        "brühe",
        "gemüsebrühe",
        "spaghetti",
        "penne",
        "fusilli",
        "rigatoni",
        "pasta",
        "nudeln",
        "reis",
        "basmatireis",
        "jasminreis",
        "mehl",
        "haferflocken",
        "müsli",
        "cornflakes",
        "paniermehl",
        "semmelbrösel",
        "zucker",
        "linsen",
        "kichererbsen",
        "kidneybohnen",
        "bohnen",
        "gewürzgurken",
        "oliven",
        "apfelmus",
        "tomatensuppe",
        "honig",
        "marmelade",
        "konfitüre",
        "erdnussbutter",
        "erdnussmus",
        "mandelmus",
        "tahini",
        "mandeln",
        "walnüsse",
        "zitronensaft",
        "limettensaft",
    )
)

_CHILLED_RE = _build_boundary_regex(
    (
        "milch",
        "vollmilch",
        "frischmilch",
        "h-milch",
        "buttermilch",
        "kefir",
        "hafermilch",
        "haferdrink",
        "sojamilch",
        "sojadrink",
        "mandelmilch",
        "mandeldrink",
        "joghurt",
        "yoghurt",
        "quark",
        "skyr",
        "sahne",
        "schlagsahne",
        "crème fraîche",
        "creme fraiche",
        "schmand",
        "butter",
        "margarine",
        "käse",
        "gouda",
        "mozzarella",
        "frischkäse",
        "hüttenkäse",
        "mascarpone",
        "ricotta",
        "parmesan",
        "emmentaler",
        "feta",
        "cheddar",
        "tofu",
        "räuchertofu",
        "fleisch",
        "hähnchen",
        "hähnchenbrustfilet",
        "hühnchen",
        "pute",
        "rind",
        "rinderhackfleisch",
        "gemischtes hackfleisch",
        "hackfleisch",
        "schwein",
        "schweinefilet",
        "wurst",
        "bierwurst",
        "schinken",
        "bierschinken",
        "speck",
        "bacon",
        "salami",
        "lachs",
        "räucherlachs",
        "fisch",
        "garnele",
        "garnelen",
        "ei",
        "eier",
        "freilandeier",
        "pizzateig",
        "blätterteig",
    )
)

_OTHER_BAKERY_RE = _build_boundary_regex(
    (
        "brot",
        "vollkornbrot",
        "mischbrot",
        "toast",
        "toastbrot",
        "brötchen",
        "semmel",
        "semmeln",
        "croissant",
        "laugenstange",
        "brezel",
        "berliner",
        "kuchen",
        "zitronenkuchen",
        "teilchen",
        "baguette",
        "ciabatta",
        "fladenbrot",
        "tortilla",
        "wrap",
        "wraps",
        "bäcker",
    )
)

_FRESH_RE = _build_boundary_regex(
    (
        "tomate",
        "tomaten",
        "cherrytomaten",
        "rispentomaten",
        "gurke",
        "salatgurke",
        "salat",
        "eisbergsalat",
        "romanasalat",
        "ronanasalat",
        "kopfsalat",
        "feldsalat",
        "römersalat",
        "lollosalat",
        "bataviasalat",
        "eichblattsalat",
        "pflücksalat",
        "paprika",
        "karotte",
        "karotten",
        "möhre",
        "möhren",
        "zwiebel",
        "zwiebeln",
        "frühlingszwiebeln",
        "knoblauch",
        "kartoffel",
        "kartoffeln",
        "süßkartoffel",
        "brokkoli",
        "blumenkohl",
        "zucchini",
        "aubergine",
        "pilz",
        "pilze",
        "champignon",
        "champignons",
        "apfel",
        "äpfel",
        "birne",
        "birnen",
        "banane",
        "bananen",
        "zitrone",
        "zitronen",
        "limette",
        "limone",
        "limonen",
        "orange",
        "orangen",
        "traube",
        "weintrauben",
        "beere",
        "beeren",
        "erdbeere",
        "erdbeeren",
        "blaubeeren",
        "himbeeren",
        "avocado",
        "ingwer",
        "petersilie",
        "basilikum",
        "schnittlauch",
        "koriander",
        "rucola",
        "spinat",
        "babyspinat",
        "lauch",
        "porree",
    )
)


def _parse_de_float(raw: str) -> float:
    cleaned = raw.replace(" ", "").replace(",", ".")
    try:
        return round(float(cleaned), 2)
    except ValueError:
        return 0.0


def expand_receipt_abbreviations(raw_name: str) -> str:
    name = re.sub(r"\s+[AB12*]$", "", raw_name, flags=re.IGNORECASE)
    name = re.sub(r"\s{2,}", " ", name)
    name = re.sub(r"^[•·\-_*]+\s*", "", name).strip()
    for pattern, repl in _ABBREVIATION_RULES:
        name = pattern.sub(repl, name)
    normalized = re.sub(r"\s{2,}", " ", name).strip()
    return sanitize_product_name(normalized) or normalized


def _extract_pack_amount(name: str) -> str:
    m = re.search(
        r"\b(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|stk\.?|st\.?|stück|pack|beutel|dose|glas)\b|\b(2|3|4|5|6|8|10|12|15|16|18|20|24|30|40|50|60|100)er\b",
        name,
        re.IGNORECASE,
    )
    if not m:
        return "1 Stk."
    if m.group(3):
        return f"{m.group(3)}er"
    unit_raw = m.group(2).lower().rstrip(".")
    if unit_raw in ("st", "stk", "stück"):
        unit = "Stk."
    elif unit_raw in ("kg", "g", "ml", "l"):
        unit = unit_raw
    else:
        unit = unit_raw
    return f"{m.group(1)} {unit}"


def _classify_item(name: str) -> tuple[str, int, str]:
    """Liefert (inventory_category, shelf_life_days, budget_category)."""
    text = sanitize_product_name(name) or name
    inv_cat, days, confident = infer_inventory_category(text)
    if not confident and _NON_FOOD_EXCLUDE_RE.search(text):
        inv_cat, days = "Haushalt & Drogerie", 365
    if inv_cat in ("Haushalt & Drogerie", "Küche & Non-Food"):
        return (inv_cat, days, "🏠 Haushalt & Drogerie")
    if inv_cat in ("Getränke", "Snacks & Süßes"):
        return (inv_cat, days, "🥨 Snacks, Süßes & Getränke")
    if inv_cat == "Backwaren & Sonstiges":
        return (inv_cat, days, "🍽️ Auswärts / Bäcker / Sonstiges")
    return (inv_cat, days, "🍳 Kochen & Grundnahrungsmittel")


def _parse_qty_multiplier_line(line: str) -> dict[str, Any] | None:
    count_m = re.match(
        r"^\s*(\d{1,3})\s*(?:stk\.?|st\.?|x|\*)\s*(?:x|\*)?\s*(\d{1,4}[.,]\d{2})\b",
        line,
        re.IGNORECASE,
    )
    if count_m:
        qty = int(count_m.group(1))
        unit_price = _parse_de_float(count_m.group(2))
        if 1 <= qty <= 99:
            return {
                "quantity": float(qty),
                "amount_hint": "",
                "expected_total_eur": round(qty * unit_price, 2),
            }
    weight_m = re.match(
        r"^\s*(\d{1,3}[.,]\d{2,3})\s*(kg|g)\s*[x*]\s*(\d{1,4}[.,]\d{2})",
        line,
        re.IGNORECASE,
    )
    if weight_m:
        weight_val = _parse_de_float(weight_m.group(1))
        unit = weight_m.group(2).lower()
        unit_price = _parse_de_float(weight_m.group(3))
        kg_factor = weight_val / 1000.0 if unit == "g" else weight_val
        return {
            "quantity": 1.0,
            "amount_hint": f"{weight_m.group(1)} {unit}",
            "expected_total_eur": round(kg_factor * unit_price, 2),
        }
    return None


def _extract_trailing_price_line(line: str) -> dict[str, Any] | None:
    stripped = re.sub(r"[\s|_~;:'\"`·\]\)]+$", "", line or "").strip()
    without_curr = re.sub(r"\s*(?:€|eur|euro)\s*$", "", stripped, flags=re.IGNORECASE)
    had_currency = without_curr != stripped
    without_tax = re.sub(
        r"(?:[\s|_]+[AB1248*#]{1,2}|(?<=\d)[AB12*]{1,2})\s*$",
        "",
        without_curr,
        flags=re.IGNORECASE,
    )
    had_letter_tax = bool(
        re.search(r"(?:[\s|_]+|(?<=\d))[AB*]{1,2}\s*$", without_curr, flags=re.IGNORECASE)
    )
    had_tax_or_currency = had_currency or (without_tax != without_curr)
    cleaned = re.sub(r"\s*(?:€|eur|euro)\s*$", "", without_tax, flags=re.IGNORECASE).strip()

    item_text = ""
    price_eur = 0.0
    m = re.match(r"^(.+?)\s+(-?\d{1,4}\s*[.,]\s*\d{2})\s*$", cleaned)
    if m:
        item_text = m.group(1).strip()
        price_eur = _parse_de_float(m.group(2))
    elif had_tax_or_currency:
        m_short = re.match(r"^(.+?)\s+(-?\d{1,4}\s*[.,]\s*\d)\s*$", cleaned)
        if m_short:
            item_text = m_short.group(1).strip()
            price_eur = _parse_de_float(m_short.group(2))
        elif had_currency or had_letter_tax:
            m_cents = re.match(r"^(.+?)\s+(\d{3,4})\s*$", cleaned)
            if m_cents:
                implied = round(int(m_cents.group(2)) / 100.0, 2)
                if 0.10 <= implied <= 49.99:
                    item_text = m_cents.group(1).strip()
                    price_eur = implied
    if len(item_text) < 2:
        return None
    inline_qty: float | None = None
    lead_qty = re.match(r"^(\d{1,2})\s*[x*]\s+(.+)$", item_text, re.IGNORECASE)
    if lead_qty:
        inline_qty = float(int(lead_qty.group(1)))
        item_text = lead_qty.group(2).strip()
    inline_unit_tail = re.search(r"\s+\d{1,4}[.,]\d{2}\s*(?:€|eur|euro)\s*[x×*]\s*(\d{1,2})?\s*$", item_text, re.IGNORECASE)
    if inline_unit_tail:
        if inline_qty is None and inline_unit_tail.group(1):
            parsed_q = int(inline_unit_tail.group(1))
            if 1 <= parsed_q <= 99:
                inline_qty = float(parsed_q)
        item_text = item_text[: inline_unit_tail.start()].strip()
    item_text = sanitize_product_name(item_text) or item_text
    if len(item_text) < 2:
        return None
    return {"item_text": item_text, "price_eur": price_eur, "inline_qty": inline_qty}


def _extract_fused_trailing_multiplier(line: str) -> dict[str, Any] | None:
    """Erkennt eine Artikelzeile, an die OCR die Multiplikator-Zeile des Vorartikels angehängt hat (z. B. 'NEIZENMEHL T550 2 x 0,49')."""
    m = re.match(
        r"^(.+?)\s+(\d{1,2})\s*(?:stk\.?|st\.?|stück)?\s*[x×*]\s*(\d{1,4}[.,]\d{2})\s*(?:€|eur|euro)?\s*$",
        line or "",
        re.IGNORECASE,
    )
    if not m:
        return None
    item_text = sanitize_product_name(m.group(1).strip()) or m.group(1).strip()
    qty = int(m.group(2))
    unit_price = _parse_de_float(m.group(3))
    if len(item_text) < 2 or not (2 <= qty <= 99) or unit_price <= 0:
        return None
    return {
        "item_text": item_text,
        "quantity": float(qty),
        "unit_price": unit_price,
        "expected_total_eur": round(qty * unit_price, 2),
    }


def reconcile_shifted_receipt_multipliers(items: list[Any], raw_ocr_text: str = "") -> list[Any]:
    """Korrigiert verschobene Multiplikator-Zeilen in LLM-/OCR-Ausgaben.

    Beispiel: 'Grießpudding mit Zimt' (1× 0,98 €) gefolgt von '2 Stk x 0,49' und
    'WEIZENMEHL T550' (fälschlich als 2× 0,49 € eingelesen). Wenn der Rohtext belegt,
    dass der Multiplikator hinter dem Vorartikel steht (oder der Einzelpreis exakt q * curr = prev ergibt
    und der Vorartikel quantity==1 hat), wird quantity sauber auf den Vorartikel verschoben.
    """
    if len(items) < 2:
        return items
    raw_lines = [
        re.sub(r"\s+", " ", ln).strip()
        for ln in (raw_ocr_text or "").replace("\r", "\n").split("\n")
        if ln.strip()
    ]

    def _get(obj: Any, key: str, default: Any = None) -> Any:
        return obj.get(key, default) if isinstance(obj, dict) else getattr(obj, key, default)

    def _set(obj: Any, key: str, value: Any) -> None:
        if isinstance(obj, dict):
            obj[key] = value
        else:
            setattr(obj, key, value)

    def _find_line_index(name: str, start: int = 0) -> int:
        tokens = [
            t.lower()
            for t in re.split(r"[^a-zA-ZäöüßÄÖÜ0-9]+", name or "")
            if len(t) >= 4
        ]
        if not tokens:
            return -1
        for i in range(start, len(raw_lines)):
            low = raw_lines[i].lower()
            exp_low = expand_receipt_abbreviations(raw_lines[i]).lower()
            if any(t[:5] in low or t[:5] in exp_low for t in tokens):
                return i
        return -1

    def _find_mult_index(qty: int, unit_price: float, start: int = 0) -> int:
        pat = re.compile(rf"\b{qty}\s*(?:stk\.?|st\.?|stück)?\s*[x×*]\s*(\d{{1,4}}[.,]\d{{2}})\b", re.IGNORECASE)
        for i in range(start, len(raw_lines)):
            for m in pat.finditer(raw_lines[i]):
                if abs(_parse_de_float(m.group(1)) - unit_price) <= 0.02:
                    return i
        return -1

    for idx in range(1, len(items)):
        prev = items[idx - 1]
        curr = items[idx]
        prev_qty = float(_get(prev, "quantity", 1.0) or 1.0)
        curr_qty = float(_get(curr, "quantity", 1.0) or 1.0)
        prev_price = float(_get(prev, "price_eur", 0.0) or 0.0)
        curr_price = float(_get(curr, "price_eur", 0.0) or 0.0)

        if abs(prev_qty - 1.0) > 0.01 or curr_qty < 2.0 or abs(curr_qty - round(curr_qty)) > 0.01:
            continue
        q = int(round(curr_qty))
        if prev_price <= 0 or curr_price <= 0 or abs(prev_price - (q * curr_price)) > 0.04:
            continue

        # Beweis im Rohtext suchen: steht "q x curr_price" vor oder auf der Zeile von curr (und nicht dahinter)?
        should_shift = False
        prev_i = -1
        curr_i = -1
        if raw_lines:
            prev_i = _find_line_index(str(_get(prev, "name", "")))
            curr_i = _find_line_index(str(_get(curr, "name", "")), max(0, prev_i + 1)) if prev_i >= 0 else -1
            mult_i = _find_mult_index(q, curr_price, max(0, prev_i))
            if mult_i >= 0 and (curr_i < 0 or mult_i <= curr_i):
                should_shift = True
            elif mult_i >= 0 and prev_i >= 0 and mult_i == prev_i + 1:
                should_shift = True
        if should_shift:
            _set(prev, "quantity", float(q))
            _set(curr, "quantity", 1.0)
            # Wenn curr auf seiner eigenen Rohtextzeile einen anderen echten Preis trägt (z. B. 1,19 €), wiederherstellen
            if raw_lines and curr_i >= 0:
                tr = _extract_trailing_price_line(raw_lines[curr_i])
                if tr and tr["price_eur"] > 0 and abs(float(tr["price_eur"]) - curr_price) > 0.05:
                    _set(curr, "price_eur", round(float(tr["price_eur"]), 2))
    return items


_IMPOSSIBLE_ONSET_RE = re.compile(
    r"^(?:fc|fn|fp|fq|ft|fz|gb|gd|gf|gj|gk|gm|gp|gq|gt|gv|gz|hb|hc|hd|hf|hg|hj|hk|hl|hm|hn|hp|hq|hr|hs|ht|hv|hw|hz|"
    r"jb|jc|jd|jf|jg|jh|jk|jl|jm|jn|jp|jq|jr|js|jt|jv|jw|jx|jy|jz|kb|kc|kd|kf|kg|kh|kj|km|kp|kq|ks|kt|kv|kw|kz|"
    r"lb|lc|ld|lf|lg|lk|lm|ln|lp|lq|lr|ls|lt|lv|lz|mb|md|mf|mg|mh|mj|mk|ml|mn|mp|mq|mr|ms|mt|mv|mz|"
    r"nb|nc|nd|nf|ng|nh|nj|nk|nl|nm|np|nq|nr|ns|nt|nv|nz|pb|pc|pd|pg|pj|pk|pm|pn|pq|pt|pv|pw|pz|"
    r"qb|qc|qd|qe|qf|qg|qh|qi|qj|qk|ql|qm|qn|qo|qp|qr|qs|qt|qv|qw|qx|qy|qz|rb|rc|rd|rf|rg|rj|rk|rl|rm|rn|rp|rq|rs|rt|rv|rz|"
    r"tb|tc|td|tf|tg|tj|tk|tl|tm|tn|tp|tq|tv|tz|vb|vc|vd|vf|vg|vh|vj|vk|vl|vm|vn|vp|vq|vr|vs|vt|vw|vz|"
    r"xb|xc|xd|xf|xg|xh|xj|xk|xl|xm|xn|xp|xq|xr|xs|xt|xv|xw|xz|zb|zc|zd|zf|zg|zh|zj|zk|zl|zm|zn|zp|zq|zr|zs|zt|zv|zx)",
    re.IGNORECASE,
)
_GARBLED_CLUSTER_RE = re.compile(
    r"(?:ehnl|ihnl|uhnl|yhnl|eeori|fcy|q[bcdfghjklmnpqrstvwxz]|j[bcdfghjklmnpqrstvwxz]|x[qzx]|[bcdfghjklmnpqrstvwxzß]{5,}|(.)\1\1)",
    re.IGNORECASE,
)
_KNOWN_DIGIT_WORDS_RE = re.compile(r"^(?:\d+(?:er|fach|g|kg|ml|l|%)?|3d|h2o|7up)$", re.IGNORECASE)


_KNOWN_REAL_SHORT_FOOD_RE = re.compile(r"^(?:ei|öl|tee|eis|mus|ses|rum|gin|jam)$", re.IGNORECASE)
_ALLOWED_SHORT_LABEL_TOKEN_RE = re.compile(
    r"^(?:in|im|an|am|zu|of|de|la|le|el|du|et|mit|und|von|aus|für|per|bio|ei|öl|dr|st|nr|pf|ok|kg|mg|ml|cl|dl|gr|xl|xs|tk|bbq|m|l|s|g)$",
    re.IGNORECASE,
)


def is_likely_garbled_ocr_name(raw_name: str) -> bool:
    """Erkennt verstümmelte OCR-/Vision-Produktnamen (z. B. FCYANASALAT BIO, K-FEEORINK Caplic, JEHNLERMCHEN, ER, 'ee TR a CH En astercard E')."""
    name = (raw_name or "").strip()
    if (
        _is_tax_breakdown_line(name)
        or _CORRUPTED_TOTAL_NAME_RE.match(name)
        or _PAYMENT_SLIP_RE.search(name)
        or _TAX_OR_CHANGE_RE.search(name)
    ):
        return True
    if re.search(r"\b(?:7|19)(?:[.,]0)?\s*%\s*\d", name):
        return True
    letters_only = re.sub(r"[^a-zA-ZäöüßÄÖÜ]", "", name)
    if len(letters_only) < 2:
        return True
    if len(letters_only) <= 2 and not _KNOWN_REAL_SHORT_FOOD_RE.fullmatch(name):
        return True

    tokens = [t for t in re.split(r"[\s/]+", name) if t]
    garbled_tokens = 0
    content_tokens = 0
    short_noise_tokens = 0

    for raw_tok in tokens:
        tok = re.sub(r"^[^a-zA-ZäöüßÄÖÜ0-9]+|[^a-zA-ZäöüßÄÖÜ0-9]+$", "", raw_tok)
        if not tok or re.fullmatch(r"\d+(?:[.,]\d+)?%?", tok) or _KNOWN_DIGIT_WORDS_RE.fullmatch(tok):
            continue
        content_tokens += 1

        if re.search(r"[a-zA-ZäöüßÄÖÜ]\d+[a-zA-ZäöüßÄÖÜ]|\d+[a-zA-ZäöüßÄÖÜ]{3,}|[a-zA-ZäöüßÄÖÜ]{2,}\.\d+", tok):
            garbled_tokens += 1
            continue

        if re.fullmatch(r"[a-zA-Z]-[a-zA-Z]{5,}", tok) and not re.fullmatch(
            r"(?:h-milch|k-classic|e-center|u-brot|t-shirt)", tok, re.IGNORECASE
        ):
            if _GARBLED_CLUSTER_RE.search(tok[2:]) or _IMPOSSIBLE_ONSET_RE.search(tok[2:]):
                garbled_tokens += 1
                continue

        if re.search(r"[a-zäöüß]{2,}-[a-z]$", tok, re.IGNORECASE):
            garbled_tokens += 1
            continue

        alpha_source = (
            tok[2:]
            if re.fullmatch(r"(?:h-milch|k-classic|e-center|u-brot|t-shirt)", tok, re.IGNORECASE)
            else tok
        )
        alpha_tok = re.sub(r"[^a-zA-ZäöüßÄÖÜ]", "", alpha_source)
        if (
            len(alpha_tok) >= 4
            and not re.search(r"[aeiouyäöü]", alpha_tok, re.IGNORECASE)
            and not re.fullmatch(r"(?:gmbh|mwst|inkl|exkl|brt)", alpha_tok, re.IGNORECASE)
        ):
            garbled_tokens += 1
            continue

        simplified = re.sub(r"tsch|sch|chs|ck|tz|ph|th|qu", "x", alpha_tok.lower())
        has_bad_cluster = bool(
            _IMPOSSIBLE_ONSET_RE.search(alpha_tok)
            or _GARBLED_CLUSTER_RE.search(alpha_tok)
            or re.search(r"[bcdfghjklmnpqrstvwxzß]{4,}", simplified)
        )
        if has_bad_cluster:
            if _IMPOSSIBLE_ONSET_RE.search(alpha_tok) or _GARBLED_CLUSTER_RE.search(alpha_tok):
                garbled_tokens += 1
                continue
            if not re.search(r"[nrldmftgkbp][flbrplkrgrtrdrzwnvhs]", simplified):
                garbled_tokens += 1
                continue

        if re.fullmatch(r"[a-zA-ZäöüßÄÖÜ]{1,2}", tok) and not _ALLOWED_SHORT_LABEL_TOKEN_RE.fullmatch(tok):
            short_noise_tokens += 1

    if content_tokens >= 3 and short_noise_tokens >= 3 and (short_noise_tokens / content_tokens) >= 0.5:
        return True
    return content_tokens == 0 or garbled_tokens > 0


def is_suspicious_receipt_price(
    price_eur: float,
    all_prices: list[float],
    printed_total_eur: float | None = None,
) -> bool:
    if price_eur <= 0 or price_eur > 250:
        return True
    is_round_int = price_eur >= 15 and abs(price_eur - round(price_eur)) < 0.001
    if is_round_int and len(all_prices) >= 2:
        sorted_p = sorted(all_prices)
        median = sorted_p[len(sorted_p) // 2]
        if 0 < median < 6 and price_eur >= 20:
            return True
    if printed_total_eur is not None and printed_total_eur > 0 and price_eur > printed_total_eur + 0.05:
        return True
    return False


_KNOWN_CHAIN_CHECK_RE = re.compile(
    r"\b(?:edeka|rewe|aldi|lidl|penny|kaufland|netto\s*(?:marken[-\s]*discount|city|markt)|dm|rossmann|müller|mueller|hit|norma|globus|tegut|famila|denn'?s|alnatura|go[\s_-]*asia|mix[\s_-]*markt|marktkauf|e\s*[-\s]?center)\b",
    re.IGNORECASE,
)


def extract_receipt_date_iso(raw_text: str) -> str | None:
    text = raw_text or ""
    m = re.search(r"datum\s*:?\s*(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(20\d{2})", text, re.IGNORECASE)
    if not m:
        m = re.search(r"\b(\d{1,2})\.(\d{1,2})\.(20\d{2})\b", text)
    if not m:
        return None
    day, month, year = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if not (2020 <= year <= 2035 and 1 <= month <= 12 and 1 <= day <= 31):
        return None
    return f"{year:04d}-{month:02d}-{day:02d}"


def _pick_clean_merchant_line(lines: list[str]) -> str:
    for raw in lines[:6]:
        line = re.sub(r"\s+", " ", raw).strip()
        line = re.sub(r"^[|!\\/[\](){}*·•\-:,;]\s*", "", line)
        line = re.sub(r"\s*[/\\|*_.,:;]+$", "", line)
        line = re.sub(r"^[a-zA-Z]\s+(?=[A-ZÄÖÜ][a-zäöüß]{2,})", "", line).strip()
        if not (3 <= len(line) <= 48):
            continue
        if re.fullmatch(r"[\d\s.,:/-]+", line):
            continue
        if (
            _HEADER_SKIP_RE.search(line)
            or _TOTAL_LINE_RE.search(line)
            or _TAX_OR_CHANGE_RE.search(line)
            or _PAYMENT_SLIP_RE.search(line)
            or _is_tax_breakdown_line(line)
        ):
            continue
        if re.search(r"\b(?:str\.?|straße|strasse|allee|gasse|weg|platz|ring)\s*\d", line, re.IGNORECASE):
            continue
        if re.search(r"\b(?:uid|ust[-\s]*id|steuernr|de\d{9}|\d{5}\s+[a-zäöüß])", line, re.IGNORECASE):
            continue
        if re.search(r"\b\d{1,3}[.,]\d{2}\s*(?:€|eur|[ab])?\s*$", line, re.IGNORECASE):
            continue
        if is_likely_garbled_ocr_name(line):
            continue
        return line
    return ""


def parse_german_receipt_text(
    raw_text: str,
    *,
    hint_store: str = "",
    engine: str = "deterministic_text",
) -> dict[str, Any]:
    """Parst deutschen Kassenbon- oder eBon-Rohtext deterministisch zu einem ReceiptScanResult-Dict."""
    lines = [
        re.sub(r"\s+", " ", raw).strip()
        for raw in (raw_text or "").replace("\r", "\n").split("\n")
    ]
    lines = [line for line in lines if line]

    header_slice = " ".join(lines[:8])
    full_joined = " ".join(lines)
    receipt_date_iso = extract_receipt_date_iso(raw_text)
    if _KNOWN_CHAIN_CHECK_RE.search(header_slice):
        detected_store = sanitize_receipt_store(header_slice, hint_store=hint_store)
    elif _KNOWN_CHAIN_CHECK_RE.search(full_joined):
        detected_store = sanitize_receipt_store(full_joined, hint_store=hint_store)
    else:
        clean_merchant = _pick_clean_merchant_line(lines)
        detected_store = sanitize_receipt_store(clean_merchant, hint_store=hint_store)

    strict_payment_slip_re = re.compile(
        r"(kunden?[-\s]*beleg|zahlungsbeleg|ec[-\s]*cash|girocard|autorisierung|vu[-\s]*n(?:umme)?r\.?|terminal[-\s]*id|a\.?i\.?d\.?\s*:)",
        re.IGNORECASE,
    )
    printed_total: float | None = None
    payment_slip_signals = 0
    for line in lines:
        if strict_payment_slip_re.search(line):
            payment_slip_signals += 1
        if _TOTAL_LINE_RE.search(line):
            all_matches = re.findall(r"(\d{1,4}\s*[.,]\s*\d{1,2})", line)
            if all_matches:
                val = _parse_de_float(all_matches[-1])
                if val > 0 and (
                    printed_total is None
                    or re.search(r"\b(?:summe|zu\s+zahlen|gesamtbetrag)", line, re.IGNORECASE)
                ):
                    printed_total = val

    items: list[dict[str, Any]] = []
    excluded_reasons: list[str] = []
    seen_reasons: set[str] = set()
    pending_qty: dict[str, Any] | None = None
    pending_name = ""
    in_footer_section = False

    for line in lines:
        if len(line) < 2:
            continue
        is_subtotal = bool(re.search(r"\bzwischensumme\b", line, re.IGNORECASE))
        if not is_subtotal and len(items) >= 1 and _FOOTER_STOP_RE.search(line):
            in_footer_section = True
            pending_qty = None
            pending_name = ""
            continue
        if in_footer_section:
            continue
        if (
            _TOTAL_LINE_RE.search(line)
            or _TAX_OR_CHANGE_RE.search(line)
            or _PAYMENT_SLIP_RE.search(line)
            or _is_tax_breakdown_line(line)
        ):
            if printed_total is None and (
                _PAYMENT_SLIP_RE.search(line)
                or re.search(r"(?:m|n|rn)?aster\s*card|stercard|gi?ro\s*card", line, re.IGNORECASE)
            ):
                pay_nums = re.findall(r"(\d{1,4}\s*[.,]\s*\d{2})", line)
                if pay_nums:
                    val = _parse_de_float(pay_nums[-1])
                    if 0 < val <= 500:
                        printed_total = val
            pending_qty = None
            pending_name = ""
            continue

        qty_spec = _parse_qty_multiplier_line(line)
        if qty_spec is not None:
            prev = items[-1] if items else None
            matches_prev = (
                prev is not None
                and abs(float(prev["quantity"]) - 1.0) <= 0.01
                and qty_spec.get("expected_total_eur") is not None
                and abs(float(prev["price_eur"]) - float(qty_spec["expected_total_eur"])) <= 0.04
            )
            if prev is not None and matches_prev:
                prev["quantity"] = qty_spec["quantity"]
                if qty_spec["amount_hint"] and prev["amount"] == "1 Stk.":
                    prev["amount"] = qty_spec["amount_hint"]
            else:
                pending_qty = qty_spec
            continue

        fused_mult = _extract_fused_trailing_multiplier(line)
        if fused_mult is not None:
            prev = items[-1] if items else None
            matches_prev = (
                prev is not None
                and abs(float(prev["quantity"]) - 1.0) <= 0.01
                and abs(float(prev["price_eur"]) - float(fused_mult["expected_total_eur"])) <= 0.04
            )
            if prev is not None and matches_prev:
                prev["quantity"] = fused_mult["quantity"]
                pending_name = fused_mult["item_text"]
                pending_qty = None
                continue

        trailing = _extract_trailing_price_line(line)
        if trailing is None and pending_name:
            standalone_price_only = re.fullmatch(
                r"-?\d{1,4}\s*[.,]\s*\d{1,2}(?:\s*(?:€|eur|euro|[AB1248*#]{1,2}))?\s*|"
                r"\d{3,4}\s*(?:€|eur|euro|[AB*]{1,2})\s*",
                line,
                flags=re.IGNORECASE,
            )
            if standalone_price_only:
                trailing = _extract_trailing_price_line(f"{pending_name} {line}")
        if trailing is None:
            if (
                not _HEADER_SKIP_RE.search(line)
                and not re.fullmatch(r"[-=*_.]{3,}", line)
                and 3 <= len(line) <= 48
            ):
                pending_name = line
            continue

        raw_name = trailing["item_text"]
        if re.match(r"^\d+(?:[.,]\d+)?\s*(?:kg|g|stk\.?|st\.?)?\s*[x*]", raw_name, re.IGNORECASE) and pending_name:
            inner_qty = _parse_qty_multiplier_line(raw_name)
            if inner_qty is not None:
                pending_qty = inner_qty
            raw_name = pending_name
        pending_name = ""

        price_eur = float(trailing["price_eur"])
        if abs(price_eur) > 500 or price_eur == 0:
            pending_qty = None
            continue

        if price_eur < 0 or _EXCLUDED_DEPOSIT_OR_FEE_RE.search(raw_name):
            reason = ""
            if re.search(r"pfand|leergut", raw_name, re.IGNORECASE):
                reason = "Pfand/Leergut"
            elif re.search(r"tasche|tüte|beutel", raw_name, re.IGNORECASE):
                reason = "Tragetaschen"
            elif price_eur < 0 or re.search(r"rabatt|coupon|nachlass|storno", raw_name, re.IGNORECASE):
                reason = "Rabatt/Storno"
            if reason and reason not in seen_reasons:
                seen_reasons.add(reason)
                excluded_reasons.append(reason)
            pending_qty = None
            continue

        if _HEADER_SKIP_RE.search(raw_name) or re.fullmatch(r"[-=*_.]{2,}", raw_name) or re.fullmatch(r"\d{4,}", raw_name):
            pending_qty = None
            continue

        if _CORRUPTED_TOTAL_NAME_RE.match(raw_name.strip()):
            if printed_total is None and price_eur > 0:
                printed_total = price_eur
            pending_qty = None
            continue

        expanded = expand_receipt_abbreviations(raw_name)
        if len(expanded) < 2 or re.fullmatch(r"\d+[.,]?\d*", expanded) or _CORRUPTED_TOTAL_NAME_RE.match(expanded.strip()):
            pending_qty = None
            continue
        expanded_letters = re.sub(r"[^a-zA-ZäöüßÄÖÜ]", "", expanded)
        if len(expanded_letters) == 2 and not _KNOWN_REAL_SHORT_FOOD_RE.fullmatch(expanded.strip()):
            if printed_total is None and price_eur > 0 and re.fullmatch(r"(?:er|ur|ir|eu|br|se|su|ar|tr|mw|st)", expanded_letters, re.IGNORECASE):
                printed_total = price_eur
            pending_qty = None
            continue

        if _NON_FOOD_EXCLUDE_RE.search(expanded):
            if "Non-Food/Drogerie" not in seen_reasons:
                seen_reasons.add("Non-Food/Drogerie")
                excluded_reasons.append("Non-Food/Drogerie")
            pending_qty = None
            continue

        amount = _extract_pack_amount(expanded)
        inv_cat, shelf_days, budget_cat = _classify_item(expanded)
        quantity = (
            trailing["inline_qty"]
            if trailing["inline_qty"] is not None
            else (pending_qty["quantity"] if pending_qty else 1.0)
        )
        effective_amount = (pending_qty["amount_hint"] if pending_qty and pending_qty["amount_hint"] else amount)
        effective_amount = sanitize_amount_label(effective_amount, fallback_name=expanded) or "1 Stk."
        pending_qty = None

        items.append(
            {
                "name": expanded,
                "quantity": quantity,
                "amount": effective_amount,
                "category": inv_cat,
                "shelf_life_days": shelf_days,
                "price_eur": price_eur,
                "budget_category": budget_cat,
            }
        )

    final_store = sanitize_receipt_store(detected_store, hint_store=hint_store, items=items)

    cooking_total = 0.0
    snacks_total = 0.0
    other_total = 0.0
    for it in items:
        cat = it["category"]
        p = float(it["price_eur"])
        if cat in ("Snacks & Süßes", "Getränke"):
            snacks_total += p
        elif cat == "Backwaren & Sonstiges":
            other_total += p
        else:
            cooking_total += p

    cooking_total = round(cooking_total, 2)
    snacks_total = round(snacks_total, 2)
    other_total = round(other_total, 2)
    parsed_sum = round(cooking_total + snacks_total + other_total, 2)

    has_receipt_tax_table = bool(
        re.search(
            r"\b(?:mwst|ust\b|ust[-\s]*id|uid[-\s]*nr\.?|steuernr|mehrwertsteuer|zwischensumme|brutto|netto|tse[-\s]*(?:transaktion|signatur|serien)|pfand)\b",
            full_joined,
            re.IGNORECASE,
        )
    )
    has_tse_signature = bool(re.search(r"[A-Za-z0-9+/]{24,}", full_joined))
    standalone_price_lines = sum(1 for ln in lines if _RECEIPT_PRICE_LINE_RE.search(ln))
    is_payment_slip = (
        len(items) == 0
        and payment_slip_signals >= 1
        and len(raw_text or "") <= 850
        and len(lines) <= 22
        and not has_receipt_tax_table
        and not has_tse_signature
        and standalone_price_lines < 2
        and len(excluded_reasons) == 0
    )

    candidate_content_lines = sum(
        1
        for ln in lines
        if len(ln) >= 3
        and not _TOTAL_LINE_RE.search(ln)
        and not _TAX_OR_CHANGE_RE.search(ln)
        and not _PAYMENT_SLIP_RE.search(ln)
        and not _HEADER_SKIP_RE.search(ln)
        and not re.fullmatch(r"[-=*_.]{3,}", ln)
    )

    all_item_prices = [float(it["price_eur"]) for it in items]
    garbled_count = sum(1 for it in items if is_likely_garbled_ocr_name(str(it.get("name") or "")))
    suspicious_price_count = sum(
        1 for it in items if is_suspicious_receipt_price(float(it.get("price_eur") or 0.0), all_item_prices, printed_total)
    )
    quality_compromised = (len(items) > 0 and (garbled_count / len(items)) >= 0.34) or suspicious_price_count > 0

    confidence = "low"
    if quality_compromised:
        confidence = "low"
    elif len(items) >= 2:
        sparse_against_body = len(items) <= 2 and candidate_content_lines >= 8
        reasonably_dense = len(items) >= 3 or candidate_content_lines <= len(items) * 2 + 3
        if sparse_against_body:
            confidence = "low"
        elif printed_total is not None and printed_total > 0:
            diff = abs(printed_total - parsed_sum)
            if diff <= max(0.10, printed_total * 0.03) and garbled_count == 0:
                confidence = "high"
            elif diff <= max(1.00, printed_total * 0.15) and garbled_count == 0:
                confidence = "medium"
            else:
                confidence = "low"
        elif len(items) >= 3 and reasonably_dense and garbled_count == 0:
            confidence = "high"
        else:
            confidence = "medium"
    elif len(items) == 1:
        if printed_total is not None and printed_total > 0 and abs(printed_total - parsed_sum) > max(0.10, printed_total * 0.05):
            confidence = "low"
        else:
            confidence = "low" if candidate_content_lines >= 6 else "medium"

    excluded_note_raw = f"Herausgerechnet: {', '.join(excluded_reasons)}" if excluded_reasons else ""
    excluded_note = sanitize_excluded_note(excluded_note_raw)

    return {
        "store": "" if is_payment_slip and not final_store else (final_store or "Unbekannter Markt"),
        "source_label": final_store or "Unbekannter Markt",
        "is_payment_slip_only": is_payment_slip,
        "items": items,
        "cooking_total_eur": cooking_total,
        "snacks_total_eur": snacks_total,
        "other_food_total_eur": other_total,
        "printed_total_eur": printed_total,
        "parsed_items_total_eur": parsed_sum,
        "excluded_note": excluded_note,
        "confidence": confidence,
        "engine": engine,
        **({"receipt_date_iso": receipt_date_iso} if receipt_date_iso else {}),
    }


def _is_local_or_lan_ocr_url(url: str) -> bool:
    """Erlaubt für SPARKUECHE_LOCAL_OCR_URL ausschließlich Loopback oder privates LAN (kein Cloud-Versand)."""
    parsed = urlparse((url or "").strip())
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return False
    host = parsed.hostname.strip().lower()
    if host in ("localhost", "127.0.0.1", "::1") or host.endswith(".local"):
        return True
    try:
        ip_obj = ipaddress.ip_address(host)
        return ip_obj.is_loopback or ip_obj.is_private
    except ValueError:
        pass
    try:
        infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80), type=socket.SOCK_STREAM)
    except OSError:
        return False
    for info in infos:
        addr = info[4][0].split("%", 1)[0]
        try:
            ip_obj = ipaddress.ip_address(addr)
            if ip_obj.is_loopback or ip_obj.is_private:
                return True
        except ValueError:
            continue
    return False


def _call_local_http_ocr(prepared_images: list[bytes]) -> str:
    ocr_url = (os.getenv("SPARKUECHE_LOCAL_OCR_URL") or os.getenv("RECEIPT_OCR_URL") or "").strip()
    if not ocr_url or not _is_local_or_lan_ocr_url(ocr_url):
        return ""
    try:
        import httpx

        texts: list[str] = []
        with httpx.Client(timeout=18.0, follow_redirects=False) as client:
            for idx, blob in enumerate(prepared_images[:6]):
                resp = client.post(
                    ocr_url,
                    json={
                        "imageBase64": base64.b64encode(blob).decode("ascii"),
                        "mimeType": "image/jpeg",
                        "language": "de",
                        "partIndex": idx,
                    },
                )
                if 200 <= resp.status_code < 300:
                    payload = resp.json()
                    txt = str(payload.get("text") or payload.get("rawText") or "").strip()
                    if txt:
                        texts.append(txt)
        return "\n".join(texts).strip()
    except Exception as exc:
        logger.debug("Lokaler HTTP-OCR-Dienst nicht erreichbar: %s", exc)
        return ""


_RAPIDOCR_LOCK = None
_RAPIDOCR_ENGINE = None


def _get_rapidocr_engine() -> Any:
    global _RAPIDOCR_LOCK, _RAPIDOCR_ENGINE
    import threading

    if _RAPIDOCR_LOCK is None:
        _RAPIDOCR_LOCK = threading.Lock()
    with _RAPIDOCR_LOCK:
        if _RAPIDOCR_ENGINE is None:
            try:
                from rapidocr import RapidOCR  # type: ignore[import-not-found]
            except ImportError:
                from rapidocr_onnxruntime import RapidOCR  # type: ignore[import-not-found]

            _RAPIDOCR_ENGINE = RapidOCR()
        return _RAPIDOCR_ENGINE


def _extract_rapidocr_boxes(raw_out: Any) -> list[tuple[Any, str]]:
    if raw_out is None:
        return []
    boxes = getattr(raw_out, "boxes", None)
    txts = getattr(raw_out, "txts", None)
    if boxes is not None and txts is not None:
        return [(b, str(t or "").strip()) for b, t in zip(boxes, txts, strict=False)]
    entries = raw_out[0] if isinstance(raw_out, tuple) else raw_out
    if not entries:
        return []
    out: list[tuple[Any, str]] = []
    for entry in entries:
        if isinstance(entry, (list, tuple)) and len(entry) >= 2:
            out.append((entry[0], str(entry[1] or "").strip()))
    return out


def _reconstruct_rows_from_word_boxes(words: list[tuple[float, float, float, float, str]]) -> str:
    """Gruppiert OCR-Wortboxen (x0, y0, x1, y1, text) mit leichter Schräglagen-Kompensation in lesbare Bon-Zeilen."""
    if not words:
        return ""
    heights = sorted(max(4.0, y1 - y0) for _, y0, _, y1, _ in words)
    median_h = heights[len(heights) // 2] if heights else 20.0
    row_tol = max(10.0, median_h * 0.62)

    # Schätze kleine Dokument-Neigung aus Nachbar-Wortboxen auf gleicher Höhe,
    # damit bei leicht schief fotografierten Bons Artikelname (links) und Preis (rechts)
    # zuverlässig auf derselben Zeile landen.
    slopes: list[float] = []
    if len(words) >= 6:
        sample = sorted(words, key=lambda w: w[0])
        xs_mid = [(w[0] + w[2]) / 2.0 for w in sample]
        x_span = max(xs_mid) - min(xs_mid) if xs_mid else 0.0
        if x_span > median_h * 4.0:
            for i in range(len(sample)):
                a = sample[i]
                ax, ay = (a[0] + a[2]) / 2.0, (a[1] + a[3]) / 2.0
                for j in range(i + 1, min(len(sample), i + 10)):
                    b = sample[j]
                    bx, by = (b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0
                    dx = bx - ax
                    dy = by - ay
                    if dx > median_h * 3.0 and abs(dy) <= dx * 0.14:
                        slopes.append(dy / dx)
                        if len(slopes) >= 40:
                            break
                if len(slopes) >= 40:
                    break
    slope = 0.0
    if len(slopes) >= 4:
        slopes.sort()
        med = slopes[len(slopes) // 2]
        if 0.008 <= abs(med) <= 0.12:
            slope = med
    x_ref = sum((w[0] + w[2]) / 2.0 for w in words) / len(words)

    def _y_adj(tok: tuple[float, float, float, float, str]) -> float:
        x_mid = (tok[0] + tok[2]) / 2.0
        y_mid = (tok[1] + tok[3]) / 2.0
        return y_mid - slope * (x_mid - x_ref)

    sorted_words = sorted(words, key=lambda item: (_y_adj(item), item[0]))
    rows: list[list[Any]] = []  # [anchor_y_adj, list[tuple]]
    for tok in sorted_words:
        ya = _y_adj(tok)
        best_row = None
        best_dist = float("inf")
        for candidate in rows[-6:]:
            dist = abs(candidate[0] - ya)
            if dist <= row_tol and dist < best_dist:
                best_dist = dist
                best_row = candidate
        if best_row is None:
            rows.append([ya, [tok]])
        else:
            best_row[1].append(tok)
            best_row[0] = sum(_y_adj(t) for t in best_row[1]) / len(best_row[1])

    rows.sort(key=lambda r: r[0])
    out_lines: list[str] = []
    for _, row_tokens in rows:
        row_tokens.sort(key=lambda t: t[0])
        joined = " ".join(t[4] for t in row_tokens if t[4]).strip()
        if joined:
            out_lines.append(re.sub(r"\s{2,}", " ", joined))
    return "\n".join(out_lines).strip()


def _parse_tesseract_tsv_lines(tsv_text: str) -> str:
    words: list[tuple[float, float, float, float, str]] = []
    for idx, line in enumerate((tsv_text or "").splitlines()):
        if idx == 0 or not line:
            continue
        cols = line.split("\t")
        if len(cols) < 12 or cols[0] != "5":
            continue
        try:
            x0 = float(cols[6])
            y0 = float(cols[7])
            w = float(cols[8])
            h = float(cols[9])
            conf = float(cols[10])
        except ValueError:
            continue
        txt = "\t".join(cols[11:]).strip()
        if not txt or conf < 15.0:
            continue
        words.append((x0, y0, x0 + max(1.0, w), y0 + max(1.0, h), txt))
    return _reconstruct_rows_from_word_boxes(words)


def _run_rapidocr_inprocess(prepared_images: list[bytes]) -> str:
    if _RAPIDOCR_ENGINE is None:
        try:
            from services.llm_queue import get_available_ram_mb, get_cgroup_available_ram_mb

            cg_free = get_cgroup_available_ram_mb()
            sys_free = get_available_ram_mb()
            if (cg_free is not None and cg_free < 900.0) or (sys_free is not None and sys_free < 1400.0):
                logger.info(
                    "Überspringe In-Process RapidOCR zum Speicherschutz (sys=%.0f MB, cgroup=%s MB)",
                    sys_free or -1,
                    f"{cg_free:.0f}" if cg_free is not None else "n/a",
                )
                return ""
        except Exception:
            pass
    try:
        engine = _get_rapidocr_engine()
    except ImportError:
        return ""
    except Exception as exc:
        logger.debug("RapidOCR-Initialisierung fehlgeschlagen: %s", exc)
        return ""
    try:
        parts: list[str] = []
        for blob in prepared_images[:6]:
            if not blob:
                continue
            raw_out = engine(blob)
            entries = _extract_rapidocr_boxes(raw_out)
            if entries:
                boxes_norm: list[tuple[float, float, float, float, str]] = []
                for box, text in entries:
                    if not text or box is None or len(box) == 0:
                        continue
                    ys = [float(pt[1]) for pt in box]
                    xs = [float(pt[0]) for pt in box]
                    boxes_norm.append((min(xs), min(ys), max(xs), max(ys), text))
                stitched = _reconstruct_rows_from_word_boxes(boxes_norm)
                if stitched:
                    parts.append(stitched)
        return "\n".join(parts).strip()
    except Exception as exc:
        logger.debug("RapidOCR-InProcess fehlgeschlagen: %s", exc)
        return ""


def _score_tesseract_receipt_candidate(raw_text: str) -> int:
    parsed = parse_german_receipt_text(raw_text, engine="tesseract_deu")
    items = parsed.get("items") or []
    score = len(items) * 100
    garbled_count = sum(1 for it in items if is_likely_garbled_ocr_name(str(it.get("name") or "")))
    score -= garbled_count * 95
    if parsed.get("is_payment_slip_only"):
        score += 60
    printed = parsed.get("printed_total_eur")
    parsed_sum = float(parsed.get("parsed_items_total_eur") or 0.0)
    if printed and printed > 0:
        score += 35
        diff = abs(parsed_sum - float(printed))
        if diff <= 0.05 and len(items) >= 1:
            score += 180
        elif diff <= 0.50 and len(items) >= 1:
            score += 90
        elif diff > max(1.0, float(printed) * 0.15):
            score -= 80
    if parsed.get("receipt_date_iso"):
        score += 20
    if parsed.get("confidence") == "high" and len(items) >= 4:
        score += 45
    elif parsed.get("confidence") == "medium":
        score += 20
    score += min(20, len(raw_text.strip()) // 20)
    return score


def _run_tesseract_pass(
    tess_bin: str,
    blob: bytes,
    langs: tuple[str, ...],
    psms: tuple[str, ...],
    best_out: str,
    best_score: int,
) -> tuple[str, int]:
    for lang in langs:
        if lang == "eng" and best_score >= 100:
            break
        for psm in psms:
            for fmt in ("tsv", "txt"):
                try:
                    cmd = [
                        tess_bin,
                        "stdin",
                        "stdout",
                        "-l",
                        lang,
                        "--psm",
                        psm,
                        "--dpi",
                        "300",
                        "-c",
                        "preserve_interword_spaces=1",
                    ]
                    if fmt == "tsv":
                        cmd.append("tsv")
                    proc = subprocess.run(
                        cmd,
                        input=blob,
                        capture_output=True,
                        timeout=18,
                        check=False,
                    )
                    if proc.returncode == 0:
                        raw_stdout = proc.stdout.decode("utf-8", errors="replace").strip()
                        out = _parse_tesseract_tsv_lines(raw_stdout) if fmt == "tsv" else raw_stdout
                        if len(out) >= 16:
                            score = _score_tesseract_receipt_candidate(out)
                            if score > best_score:
                                best_score = score
                                best_out = out
                            if score >= 445:
                                return best_out, best_score
                    elif proc.stderr:
                        logger.debug(
                            "Tesseract CLI (%s psm=%s fmt=%s) rc=%s: %s",
                            lang,
                            psm,
                            fmt,
                            proc.returncode,
                            proc.stderr.decode("utf-8", errors="replace")[:160],
                        )
                except Exception as exc:
                    logger.debug("Tesseract CLI Fehler (%s psm=%s fmt=%s): %s", lang, psm, fmt, exc)
                    continue
    return best_out, best_score


def _rotate_image_for_ocr(blob: bytes, degrees_ccw: int) -> bytes | None:
    try:
        import io

        from PIL import Image

        with Image.open(io.BytesIO(blob)) as img:
            if degrees_ccw == 90:
                rot = img.transpose(Image.Transpose.ROTATE_90)
            elif degrees_ccw == 270:
                rot = img.transpose(Image.Transpose.ROTATE_270)
            else:
                rot = img.transpose(Image.Transpose.ROTATE_180)
            try:
                if rot.mode != "RGB":
                    rgb = rot.convert("RGB")
                    rot.close()
                    rot = rgb
                buf = io.BytesIO()
                rot.save(buf, format="JPEG", quality=86)
                return buf.getvalue()
            finally:
                rot.close()
    except Exception:
        return None


def _run_local_tesseract_cli(prepared_images: list[bytes]) -> str:
    tess_bin = shutil.which("tesseract")
    if not tess_bin:
        logger.warning("Tesseract-Binary nicht im PATH gefunden — lokales OCR-CLI übersprungen.")
        return ""
    texts: list[str] = []
    top_score = -1
    for blob in prepared_images[:6]:
        if not blob:
            continue
        best_out, best_score = _run_tesseract_pass(tess_bin, blob, ("deu", "eng"), ("4", "6", "3"), "", -1)
        if best_score < 380:
            for angle in (90, 270, 180):
                rotated_blob = _rotate_image_for_ocr(blob, angle)
                if not rotated_blob:
                    continue
                best_out, best_score = _run_tesseract_pass(
                    tess_bin, rotated_blob, ("deu",), ("4", "6"), best_out, best_score
                )
                if best_score >= 520:
                    break
        if best_score > top_score:
            top_score = best_score
        if best_out:
            texts.append(best_out)
    joined = "\n".join(texts).strip()
    logger.info(
        "Lokaler Tesseract-CLI-Lauf abgeschlossen (%d Zeichen aus %d Bild(ern), best_score=%d)",
        len(joined),
        len(prepared_images[:6]),
        top_score,
    )
    return joined


def extract_text_via_local_ocr(prepared_images: list[bytes]) -> tuple[str, str]:
    """Versucht nacheinander lokale, LLM-freie OCR-Quellen (HTTP, RapidOCR, Tesseract TSV) und wählt das beste Ergebnis."""
    if not prepared_images:
        return "", ""

    http_text = _call_local_http_ocr(prepared_images)
    if http_text:
        return http_text, "local_http_ocr"

    candidates: list[tuple[str, str, int]] = []
    rapid_text = _run_rapidocr_inprocess(prepared_images)
    if rapid_text:
        rapid_score = _score_tesseract_receipt_candidate(rapid_text)
        candidates.append((rapid_text, "rapidocr_onnx", rapid_score))
        # Nur früh abbrechen, wenn die erkannte Artikelsumme auch wirklich zur gedruckten Gesamtsumme passt
        rapid_parsed = parse_german_receipt_text(rapid_text, engine="rapidocr_onnx")
        rapid_printed = rapid_parsed.get("printed_total_eur")
        rapid_sum = float(rapid_parsed.get("parsed_items_total_eur") or 0.0)
        total_reconciles = (
            rapid_printed is not None
            and float(rapid_printed) > 0
            and abs(rapid_sum - float(rapid_printed)) <= 0.15
            and len(rapid_parsed.get("items") or []) >= 2
        )
        if total_reconciles and rapid_score >= 340:
            return rapid_text, "rapidocr_onnx"

    tess_text = _run_local_tesseract_cli(prepared_images)
    if tess_text:
        tess_score = _score_tesseract_receipt_candidate(tess_text)
        candidates.append((tess_text, "tesseract_deu", tess_score))

    if candidates:
        best_text, best_engine, _ = max(candidates, key=lambda c: c[2])
        return best_text, best_engine

    return "", ""


_RECEIPT_CUE_STORE_RE = re.compile(
    r"\b(?:edeka|rewe|aldi(?:\s*s[uü]d|\s*nord)?|lidl|penny|kaufland|netto(?:\s*marken[-\s]*discount)?|"
    r"norma|marktkauf|tegut|globus|alnatura|go[\s_-]?asia|rossmann|dm[-\s]*drogerie|g\s*&\s*g|gut\s*&\s*g[uü]nstig|k-?classic|milbona|san\s+fabio)\b",
    re.IGNORECASE,
)
_RECEIPT_META_CUE_RE = re.compile(
    r"\b(?:summe|gesamtbetrag|zu\s+zahlen|endbetrag|zwischensumme|mwst|ust[-\s]*id|uid[-\s]*nr|kasse\s*\d|"
    r"beleg[-\s]*nr|bon[-\s]*nr|tse|brutto|r[uü]ckgeld|wechselgeld|geg\.?\s*bar|girocard|kartenzahlung|"
    r"ec[-\s]*beleg|kunden[-\s]*beleg|pfand|leergut|tragetasche)\b",
    re.IGNORECASE,
)
_RECEIPT_PRICE_LINE_RE = re.compile(r"(?:^|\s)-?\d{1,3}[.,]\d{2}(?:\s*(?:€|eur|[ab12*]{1,2}))?\s*$", re.IGNORECASE)


def has_receipt_text_cues(raw_text: str) -> bool:
    """Erkennt Kassenbon-typische Textmerkmale auch bei schwach lesbarer Preisschrift."""
    lines = [re.sub(r"\s+", " ", line).strip() for line in (raw_text or "").replace("\r", "\n").split("\n")]
    lines = [line for line in lines if line]
    if not lines:
        return False
    joined = "\n".join(lines)
    if _PAYMENT_SLIP_RE.search(joined) or _TOTAL_LINE_RE.search(joined) or _TAX_OR_CHANGE_RE.search(joined):
        return True
    price_lines = sum(1 for line in lines if _RECEIPT_PRICE_LINE_RE.search(line))
    meta_cues = sum(1 for line in lines if _RECEIPT_META_CUE_RE.search(line))
    if price_lines >= 2 or meta_cues >= 2:
        return True
    if _RECEIPT_CUE_STORE_RE.search(joined) and (price_lines >= 1 or meta_cues >= 1 or len(lines) >= 4):
        return True
    if _EXCLUDED_DEPOSIT_OR_FEE_RE.search(joined) and (price_lines >= 1 or len(lines) >= 3):
        return True
    return False


def run_ocr_receipt_with_cues(
    prepared_images: list[bytes], *, hint_store: str = ""
) -> tuple[dict[str, Any] | None, dict[str, Any] | None, str, bool]:
    """Führt lokale OCR aus und liefert (sicher, partiell, Rohtext, Kassenbon_Hinweise)."""
    raw_text, ocr_engine = extract_text_via_local_ocr(prepared_images)
    if not raw_text:
        return None, None, "", False
    cued = has_receipt_text_cues(raw_text)
    parsed = parse_german_receipt_text(raw_text, hint_store=hint_store, engine=ocr_engine)
    if not parsed["items"] and len(raw_text) >= 80:
        sample_lines = [
            ln.strip()[:72]
            for ln in raw_text.splitlines()
            if ln.strip() and any(ch.isdigit() for ch in ln)
        ][:8]
        logger.info(
            "OCR %s ergab 0 Artikel (%d Zeichen, slip=%s, total=%s). Beispielzeilen: %s",
            ocr_engine or "local",
            len(raw_text),
            parsed["is_payment_slip_only"],
            parsed.get("printed_total_eur"),
            " | ".join(sample_lines),
        )
    if parsed["is_payment_slip_only"] and len(raw_text) <= 850:
        # Nur dann als sicherer EC-Beleg abbrechen, wenn eindeutige Kartenbeleg-Signale ohne Steuer-/Preis-Chaos vorliegen
        slip_hits = len(_PAYMENT_SLIP_RE.findall(raw_text))
        price_lines = sum(1 for ln in raw_text.splitlines() if _RECEIPT_PRICE_LINE_RE.search(ln.strip()))
        if slip_hits >= 2 and price_lines <= 1 and not re.search(r"\b(?:brutto|uid|tse)\b", raw_text, re.IGNORECASE):
            return parsed, parsed, raw_text, True
        return None, parsed, raw_text, True
    items_list = parsed.get("items") or []
    printed_tot = parsed.get("printed_total_eur")
    parsed_sum = float(parsed.get("parsed_items_total_eur") or 0.0)
    has_garbled = any(is_likely_garbled_ocr_name(str(it.get("name") or "")) for it in items_list)
    total_reconciled = (
        printed_tot is None
        or float(printed_tot) <= 0.0
        or abs(parsed_sum - float(printed_tot)) <= 0.05
    )
    if (
        items_list
        and not has_garbled
        and total_reconciled
        and (
            parsed["confidence"] == "high"
            or (parsed["confidence"] == "medium" and printed_tot is None and len(items_list) >= 3)
        )
    ):
        return parsed, parsed, raw_text, True
    if items_list or printed_tot is not None:
        return None, parsed, raw_text, True
    return None, None, raw_text, cued


def run_ocr_receipt_with_fallback(
    prepared_images: list[bytes], *, hint_store: str = ""
) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    """Führt lokale OCR aus und liefert (sicheres_Ergebnis, partielles_Fallback_Ergebnis)."""
    confident, partial, _, _ = run_ocr_receipt_with_cues(prepared_images, hint_store=hint_store)
    return confident, partial


def try_ocr_receipt_result(prepared_images: list[bytes], *, hint_store: str = "") -> dict[str, Any] | None:
    """Versucht Kassenbon-Auswertung komplett über Non-LLM-OCR + deterministischen Parser.

    Gibt nur dann ein vollständiges ReceiptScanResult-Dict zurück, wenn eine sichere
    Konfidenz ('high' oder 'medium') vorliegt oder ein reiner EC-Beleg erkannt wurde.
    Bei geringer Konfidenz wird None zurückgegeben, damit Ollama-Vision übernehmen kann.
    """
    confident, _ = run_ocr_receipt_with_fallback(prepared_images, hint_store=hint_store)
    return confident


def _decode_pdf_literal_strings(stream_text: str) -> list[str]:
    """Minimaler Stdlib-Fallback zur Textextraktion aus einfachen PDF-Streams ohne pypdf."""
    tokens: list[str] = []
    for block in re.finditer(r"BT(.*?)ET", stream_text, flags=re.DOTALL):
        body = block.group(1)
        row_parts: list[str] = []
        for match in re.finditer(r"\(((?:\\.|[^\\()])*)\)", body):
            raw_tok = match.group(1)
            unescaped = (
                raw_tok.replace(r"\(", "(")
                .replace(r"\)", ")")
                .replace(r"\\", "\\")
                .replace(r"\n", " ")
                .replace(r"\r", " ")
                .replace(r"\t", " ")
            )
            if unescaped:
                row_parts.append(unescaped)
        if row_parts:
            line = " ".join(part.strip() for part in row_parts if part.strip())
            if line:
                tokens.append(line)
    return tokens


def extract_text_from_pdf_bytes(pdf_bytes: bytes, *, max_pages: int = 8) -> str:
    """Extrahiert Textzeilen deterministisch aus einem digitalen eBon-PDF (REWE, Edeka, Lidl, Kaufland)."""
    import io
    import zlib

    if not pdf_bytes or b"%PDF-" not in pdf_bytes[:128]:
        raise ValueError("Die hochgeladene Datei ist keine gültige PDF-Datei.")

    limit_pages = max(1, min(20, int(max_pages)))
    pypdf_error: Exception | None = None
    try:
        from pypdf import PdfReader  # type: ignore[import-not-found]

        reader = PdfReader(io.BytesIO(pdf_bytes))
        pages_text: list[str] = []
        for page in reader.pages[:limit_pages]:
            txt = (page.extract_text() or "").strip()
            if txt:
                pages_text.append(txt)
        joined = "\n".join(pages_text).strip()
        if joined:
            return joined
        return ""
    except ImportError:
        pass
    except Exception as exc:
        logger.warning("pypdf-Extraktion fehlgeschlagen, nutze Stream-Fallback: %s", exc)
        pypdf_error = exc

    # Reiner Stdlib-Fallback falls pypdf fehlt oder auf Minimal-/eBon-PDFs ohne gültige xref-Tabelle scheitert
    max_stream_bytes = 8 * 1024 * 1024
    extracted_lines: list[str] = []
    for match in re.finditer(rb"stream\r?\n(.*?)\r?\n?endstream", pdf_bytes, flags=re.DOTALL):
        raw_stream = match.group(1)
        if len(raw_stream) > max_stream_bytes:
            continue
        decoded_text = ""
        try:
            decomp = zlib.decompressobj()
            decoded_bytes = decomp.decompress(raw_stream, max_stream_bytes)
            decoded_text = decoded_bytes.decode("latin-1", errors="ignore")
        except zlib.error:
            decoded_text = raw_stream.decode("latin-1", errors="ignore")
        if "BT" in decoded_text and "ET" in decoded_text:
            extracted_lines.extend(_decode_pdf_literal_strings(decoded_text))
    fallback_text = "\n".join(extracted_lines).strip()
    if fallback_text:
        return fallback_text
    if pypdf_error is not None:
        raise ValueError(f"PDF konnte nicht gelesen werden: {pypdf_error}") from pypdf_error
    return ""
