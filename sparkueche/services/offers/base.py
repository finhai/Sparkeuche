"""Gemeinsame Typen, Markt-Normalisierung und 6-Kategorien-Klassifikation für Angebote (Food & Non-Food)."""

from __future__ import annotations

from dataclasses import dataclass

SNACK_KEYWORDS: tuple[str, ...] = (
    "chips",
    "flips",
    "schokolade",
    "pralinen",
    "keks",
    "kekse",
    "cookies",
    "gummibärchen",
    "haribo",
    "fruchtgummi",
    "riegel",
    "knabber",
    "salzstangen",
    "nachos",
    "popcorn",
    "cola",
    "fanta",
    "sprite",
    "limo",
    "limonade",
    "energy drink",
    "red bull",
    "eistee",
    "bier",
    "pils",
    "weißbier",
    "radler",
    "wein",
    "prosecco",
    "sekt",
    "vodka",
    "gin",
    "likör",
    "eis am stiel",
)

HOUSEHOLD_KEYWORDS: tuple[str, ...] = (
    "waschmittel",
    "weichspüler",
    "vollwaschmittel",
    "colorwaschmittel",
    "spülmaschinentabs",
    "geschirrspültabs",
    "spülmittel",
    "klarspüler",
    "allzweckreiniger",
    "badreiniger",
    "wc-reiniger",
    "glasreiniger",
    "entkalker",
    "scheuermilch",
    "toilettenpapier",
    "klopapier",
    "küchenrolle",
    "küchentücher",
    "taschentücher",
    "müllbeutel",
    "gefrierbeutel",
    "alufolie",
    "frischhaltefolie",
    "backpapier",
    "schwamm",
    "mikrofasertuch",
    "wischmopp",
    "besen",
    "wäscheständer",
    "pfandflasche",
)

DRUGSTORE_KEYWORDS: tuple[str, ...] = (
    "shampoo",
    "spülung",
    "haarkur",
    "duschgel",
    "duschbad",
    "seife",
    "handseife",
    "flüssigseife",
    "zahnpasta",
    "zahnbürste",
    "mundspülung",
    "zahnseide",
    "deo",
    "deodorant",
    "bodylotion",
    "handcreme",
    "gesichtscreme",
    "sonnencreme",
    "lippenpflege",
    "rasierer",
    "rasierklingen",
    "rasierschaum",
    "windeln",
    "feuchttücher",
    "tampons",
    "binden",
    "wattestäbchen",
    "wattepads",
    "pflaster",
    "parfüm",
    "makeup",
    "mascara",
)

KITCHEN_HOME_KEYWORDS: tuple[str, ...] = (
    "bratpfanne",
    "pfanne",
    "kochtopf",
    "topfset",
    "auflaufform",
    "backform",
    "schneidebrett",
    "kochmesser",
    "messerblock",
    "vorratsdose",
    "frischhaltedose",
    "trinkflasche",
    "thermoskanne",
    "tasse",
    "becher",
    "teller",
    "schüssel",
    "besteck",
    "wasserkocher",
    "toaster",
    "mixer",
    "stabmixer",
    "heißluftfritteuse",
    "airfryer",
    "kaffeemaschine",
    "bettwäsche",
    "spannbettlaken",
    "handtuch",
    "duschtuch",
    "kissen",
    "decke",
    "kerze",
    "duftkerze",
    "aufbewahrungsbox",
)

TECH_LEISURE_KEYWORDS: tuple[str, ...] = (
    "batterien",
    "akku",
    "powerbank",
    "ladekabel",
    "usb-c",
    "ladegerät",
    "steckdosenleiste",
    "glühbirne",
    "led-lampe",
    "kopfhörer",
    "akku-schrauber",
    "werkzeug",
    "bohrer",
    "klebeband",
    "katzenfutter",
    "katzenstreu",
    "hundefutter",
    "tiernahrung",
    "leckerli",
    "blumenerde",
    "pflanze",
    "blumentopf",
    "dünger",
    "gießkanne",
    "socken",
    "t-shirt",
    "pullover",
    "jacke",
    "leggings",
    "hausschuhe",
    "fahrrad",
    "fitnessmatte",
    "spielzeug",
    "rucksack",
)

NON_FOOD_KEYWORDS: tuple[str, ...] = (
    *HOUSEHOLD_KEYWORDS,
    *DRUGSTORE_KEYWORDS,
    *KITCHEN_HOME_KEYWORDS,
    *TECH_LEISURE_KEYWORDS,
)


@dataclass
class RawOffer:
    store: str
    product: str
    price: float
    unit: str = ""
    base_price: str = ""
    valid_until: str = ""
    offer_category: str = ""
    image_url: str = ""
    ambiguous: bool = False


def normalize_store_name(name: str, *, default_aldi: str = "Aldi Süd") -> str:
    low = (name or "").strip().lower()
    if "aldi" in low:
        if "nord" in low:
            return "Aldi Nord"
        if "süd" in low or "sued" in low:
            return "Aldi Süd"
        return default_aldi if default_aldi in ("Aldi Süd", "Aldi Nord", "Aldi") else "Aldi Süd"
    if "penny" in low:
        return "Penny"
    if "rewe" in low:
        return "Rewe"
    if "edeka" in low:
        return "Edeka"
    if "lidl" in low:
        return "Lidl"
    if "kaufland" in low:
        return "Kaufland"
    if "netto" in low:
        return "Netto Marken-Discount"
    if "norma" in low:
        return "Norma"
    if "alnatura" in low:
        return "Alnatura"
    if "rossmann" in low:
        return "Rossmann"
    if "müller" in low or "mueller" in low:
        return "Müller"
    if low == "dm" or "dm-drogerie" in low or "dm drogerie" in low:
        return "dm"
    if low == "hit" or low.startswith("hit ") or "hit markt" in low or "hit verbrauchermarkt" in low:
        return "Hit"
    return (name or "Unbekannt").strip() or "Unbekannt"


def store_matches(offer_store: str, filter_store: str) -> bool:
    """Vergleicht Marktnamen fehlertolerant (z. B. historisches 'Aldi' passt zu 'Aldi Süd'/'Aldi Nord')."""
    a = (offer_store or "").strip().lower()
    b = (filter_store or "").strip().lower()
    if not b or b == "alle":
        return True
    if a == b:
        return True
    if (a == "aldi" and b in ("aldi süd", "aldi sued", "aldi nord")) or (
        b == "aldi" and a in ("aldi süd", "aldi sued", "aldi nord")
    ):
        return True
    if "netto" in a and "netto" in b:
        return True
    if (a == "dm" or "dm-drogerie" in a) and (b == "dm" or "dm-drogerie" in b):
        return True
    if a.replace("ü", "ue") == b.replace("ü", "ue"):
        return True
    return False


def is_non_food_offer(text: str) -> bool:
    low = (text or "").lower()
    return any(kw in low for kw in NON_FOOD_KEYWORDS)


def is_snack_or_drink_offer(text: str) -> bool:
    low = (text or "").lower()
    return any(kw in low for kw in SNACK_KEYWORDS)


def classify_offer_category(product: str, raw_category: str = "", unit: str = "") -> str:
    """Klassifiziert ein Angebot deterministisch in eine der 6 SparKüche-Kategorien."""
    cleaned = (raw_category or "").strip().lower()
    combined = f"{product} {unit}".lower()

    if cleaned in ("haushalt & reinigung", "haushalt", "reinigung", "putzmittel", "waschen"):
        return "Haushalt & Reinigung"
    if cleaned in ("drogerie & pflege", "drogerie", "pflege", "kosmetik", "hygiene"):
        return "Drogerie & Pflege"
    if cleaned in ("küche & wohnen", "kueche & wohnen", "wohnen", "haushaltswaren", "küchenhelfer"):
        return "Küche & Wohnen"
    if cleaned in ("technik, freizeit & sonstiges", "technik", "freizeit", "garten", "werkzeug", "tierbedarf", "kleidung", "non-food"):
        return "Technik, Freizeit & Sonstiges"

    if any(kw in combined for kw in HOUSEHOLD_KEYWORDS):
        return "Haushalt & Reinigung"
    if any(kw in combined for kw in DRUGSTORE_KEYWORDS):
        return "Drogerie & Pflege"
    if any(kw in combined for kw in KITCHEN_HOME_KEYWORDS):
        return "Küche & Wohnen"
    if any(kw in combined for kw in TECH_LEISURE_KEYWORDS):
        return "Technik, Freizeit & Sonstiges"

    if cleaned in ("snacks & getränke", "snacks & getraenke", "snacks", "getränke", "getraenke"):
        return "Snacks & Getränke"
    if is_snack_or_drink_offer(combined):
        return "Snacks & Getränke"
    return "Kochen"


def is_non_food_category(category: str) -> bool:
    return (category or "").strip() in (
        "Haushalt & Reinigung",
        "Drogerie & Pflege",
        "Küche & Wohnen",
        "Technik, Freizeit & Sonstiges",
    )
