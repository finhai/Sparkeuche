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
    "kaffeetasse",
    "teetasse",
    "trinkbecher",
    "kaffeebecher",
    "thermobecher",
    "messbecher",
    "zahnputzbecher",
    "suppenteller",
    "essteller",
    "speiseteller",
    "frühstücksteller",
    "salatschüssel",
    "rührschüssel",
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

FOOD_DAIRY_GUARD_KEYWORDS: tuple[str, ...] = (
    "joghurt",
    "yoghurt",
    "almighurt",
    "froop",
    "schmand",
    "quark",
    "skyr",
    "kefir",
    "buttermilch",
    "schlagsahne",
    "crème fraîche",
    "creme fraiche",
    "mascarpone",
    "ricotta",
    "mozzarella",
    "frischkäse",
    "hüttenkäse",
    "pudding",
    "grand dessert",
    "mousse au chocolat",
    "milchreis",
    "grießbrei",
    "schokopudding",
    "vanillepudding",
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


def _fold_store_key(name: str) -> str:
    folded = (name or "").strip().lower()
    for src, dst in (("ä", "ae"), ("ö", "oe"), ("ü", "ue"), ("ß", "ss")):
        folded = folded.replace(src, dst)
    return "".join(ch for ch in folded if ch.isalnum())


def normalize_store_name(name: str, *, default_aldi: str = "Aldi Süd") -> str:
    low = (name or "").strip().lower()
    key = _fold_store_key(low)
    if "aldi" in key:
        if "nord" in key:
            return "Aldi Nord"
        if "sued" in key:
            return "Aldi Süd"
        return default_aldi if default_aldi in ("Aldi Süd", "Aldi Nord", "Aldi") else "Aldi Süd"
    if "goasia" in key:
        return "Go Asia"
    if "vinhloi" in key:
        return "Vinh-Loi"
    if "henglong" in key:
        return "Heng Long"
    if "tains" in key:
        return "Tains"
    if "mixmarkt" in key:
        return "Mix Markt"
    if "denns" in key:
        return "Denn's Biomarkt"
    if "biocompany" in key:
        return "Bio Company"
    if "vollcorner" in key:
        return "VollCorner"
    if "penny" in key:
        return "Penny"
    if "rewe" in key:
        return "Rewe"
    if "edeka" in key:
        return "Edeka"
    if "lidl" in key:
        return "Lidl"
    if "kaufland" in key:
        return "Kaufland"
    if "netto" in key:
        if "scottie" in key or "schwarz" in key:
            return "Netto (Scottie)"
        return "Netto Marken-Discount"
    if "norma" in key:
        return "Norma"
    if "globus" in key:
        return "Globus"
    if "marktkauf" in key:
        return "Marktkauf"
    if "famila" in key:
        return "Famila"
    if "tegut" in key:
        return "Tegut"
    if "combi" in key:
        return "Combi"
    if "alnatura" in key:
        return "Alnatura"
    if "rossmann" in key:
        return "Rossmann"
    if "budni" in key:
        return "Budni"
    if "mueller" in key:
        return "Müller"
    if key == "dm" or "dmdrogerie" in key:
        return "dm"
    if key == "hit" or low.startswith("hit ") or "hitmarkt" in key or "hitverbrauchermarkt" in key:
        return "Hit"
    return (name or "Unbekannt").strip() or "Unbekannt"


def store_matches(offer_store: str, filter_store: str) -> bool:
    """Vergleicht Marktnamen fehlertolerant (inkl. Go Asia, Bio-Märkte, Netto-Varianten und Aldi-Regionen)."""
    a_raw = (offer_store or "").strip().lower()
    b_raw = (filter_store or "").strip().lower()
    if not b_raw or b_raw == "alle":
        return True
    a = _fold_store_key(a_raw)
    b = _fold_store_key(b_raw)
    if a == b:
        return True
    if (a == "aldi" and b in ("aldisued", "aldinord")) or (b == "aldi" and a in ("aldisued", "aldinord")):
        return True
    if "netto" in a and "netto" in b:
        a_scottie = "scottie" in a or "schwarz" in a
        b_scottie = "scottie" in b or "schwarz" in b
        if a == "netto" or b == "netto":
            return True
        return a_scottie == b_scottie
    return _fold_store_key(normalize_store_name(a_raw)) == _fold_store_key(normalize_store_name(b_raw))


def is_non_food_offer(text: str) -> bool:
    low = (text or "").lower()
    return any(kw in low for kw in NON_FOOD_KEYWORDS)


def is_snack_or_drink_offer(text: str) -> bool:
    low = (text or "").lower()
    return any(kw in low for kw in SNACK_KEYWORDS)


def classify_offer_category(product: str, raw_category: str = "", unit: str = "") -> str:
    """Klassifiziert ein Angebot deterministisch in eine der 6 SparKüche-Kategorien."""
    cleaned = (raw_category or "").strip().lower()
    product_low = (product or "").lower()
    combined = f"{product} {unit}".lower()
    is_guarded_dairy_or_food = any(kw in product_low for kw in FOOD_DAIRY_GUARD_KEYWORDS) and not any(
        kw in product_low for kw in (*HOUSEHOLD_KEYWORDS, *DRUGSTORE_KEYWORDS, *TECH_LEISURE_KEYWORDS)
    )

    if cleaned in ("haushalt & reinigung", "haushalt", "reinigung", "putzmittel", "waschen"):
        return "Haushalt & Reinigung"
    if cleaned in ("drogerie & pflege", "drogerie", "pflege", "kosmetik", "hygiene"):
        return "Drogerie & Pflege"
    if not is_guarded_dairy_or_food and cleaned in (
        "küche & wohnen",
        "kueche & wohnen",
        "wohnen",
        "haushaltswaren",
        "küchenhelfer",
    ):
        return "Küche & Wohnen"
    if cleaned in ("technik, freizeit & sonstiges", "technik", "freizeit", "garten", "werkzeug", "tierbedarf", "kleidung", "non-food"):
        return "Technik, Freizeit & Sonstiges"

    if any(kw in combined for kw in HOUSEHOLD_KEYWORDS):
        return "Haushalt & Reinigung"
    if any(kw in combined for kw in DRUGSTORE_KEYWORDS):
        return "Drogerie & Pflege"
    if not is_guarded_dairy_or_food and any(kw in combined for kw in KITCHEN_HOME_KEYWORDS):
        return "Küche & Wohnen"
    if any(kw in combined for kw in TECH_LEISURE_KEYWORDS):
        return "Technik, Freizeit & Sonstiges"

    if cleaned in ("snacks & getränke", "snacks & getraenke", "snacks", "getränke", "getraenke"):
        return "Snacks & Getränke"
    if any(kw in product_low for kw in ("grand dessert", "mousse au chocolat", "pudding", "milchreis")):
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
