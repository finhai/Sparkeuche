"""384x384 RGBA-Produktbild-Aufbereitung, Marken- & Verpackungs-Scoring und photo_meta.json-Verwaltung."""

from __future__ import annotations

import io
import json
import re
from collections import deque
from pathlib import Path
from typing import Any

import config
from services.offers.base import (
    _PET_SUPPLIES_RE,
    _classify_non_food_offer_category,
)

_ICON_DIR = config.ICON_DIR
PHOTO_META_FILENAME = "photo_meta.json"
PROTECTED_ICON_KEYS: frozenset[str] = frozenset({"tomato_paste"})

KNOWN_BRANDS: tuple[str, ...] = (
    "san fabio",
    "develey",
    "kania",
    "alnatura",
    "mutti",
    "heinz",
    "oro di parma",
    "oro",
    "thomy",
    "s&b",
    "kikkoman",
    "barilla",
    "de cecco",
    "knorr",
    "maggi",
    "ja!",
    "rewe beste wahl",
    "gut & günstig",
    "gut&günstig",
    "milsani",
    "weihenstephan",
    "kerrygold",
    "exquisa",
    "philadelphia",
    "ramazzotti",
    "flying goose",
    "lee kum kee",
    "dr. oetker",
    "dr oetker",
    "oetker",
    "rama",
    "oatly",
    "alpro",
    "bonduelle",
    "d'aucy",
    "hengstenberg",
    "kühne",
    "bautz'ner",
    "löwensenf",
    "meggle",
    "landliebe",
    "müller",
    "g&g",
    "k-classic",
    "milbona",
    "combino",
    "freshona",
    "chef select",
    "italiamo",
    "vitasia",
    "bamboo garden",
    "yum yum",
    "nongshim",
    "samyang",
    "buldak",
    "lao gan ma",
    "kewpie",
    "cock brand",
    "aroy-d",
    "chaokoh",
    "golden turtle",
    "healthy boy",
    "mae ploy",
    "bibigo",
    "hikari",
    "marukome",
    "nissin",
    "indomie",
    "ajinomoto",
    "balea",
    "denkmit",
    "isana",
    "domol",
    "frosch",
    "persil",
    "ariel",
    "somat",
    "finish",
    "tempo",
    "zewa",
    "dm bio",
    "rewe bio",
    "enerbio",
    "bio bio",
    "food for future",
    "vemondo",
    "my vay",
    "take it veggie",
    "iglo",
    "frosta",
    "gustavo gusto",
    "wagner",
    "rügenwalder",
    "simply v",
    "berief",
    "andechser",
    "bärenmarke",
    "ehrmann",
    "galbani",
    "hochland",
    "bresso",
    "mirácoli",
    "bertolli",
    "mazola",
    "hela",
    "werder",
    "seeberger",
    "kölln",
    "seitenbacher",
    "funny-frisch",
    "lorenz",
    "ritter sport",
    "milka",
    "lindt",
    "katjes",
    "paulaner",
    "fritz-kola",
    "hohes c",
    "lavazza",
    "jacobs",
    "dallmayr",
    "tchibo",
    "sanella",
    "wiltmann",
    "best moments",
    "namdong",
    "rama",
    "becel",
    "lätta",
    "almette",
    "miracel whip",
    "popp",
    "homann",
    "nadler",
    "appel",
    "birkel",
    "zabler",
    "ferrero",
    "kinder",
    "haribo",
    "storck",
    "bahlsen",
    "coppenrath & wiese",
    "henkell",
    "rotkäppchen",
    "krombacher",
    "bitburger",
    "beck's",
    "erdinger",
    "franziskaner",
)

_PRIVATE_LABEL_PREFIXES: tuple[str, ...] = (
    "rewe beste wahl",
    "rewe feine welt",
    "rewe bio",
    "gut & günstig",
    "gut&günstig",
    "gut und günstig",
    "g&g",
    "best moments",
    "san fabio",
    "mike mitchell's",
    "take it veggie",
    "food for future",
    "naturgut",
    "k-classic",
    "k-bio",
    "milsani",
    "milbona",
    "combino",
    "freshona",
    "chef select",
    "italiamo",
    "vitasia",
    "namdong",
    "penny",
    "edeka",
    "rewe",
    "aldi",
    "lidl",
    "kaufland",
    "ja!",
)

_ABSTRACT_OR_WATERMARK_URL_TOKENS: tuple[str, ...] = (
    "shutterstock",
    "istockphoto",
    "alamy",
    "gettyimages",
    "dreamstime",
    "123rf",
    "depositphotos",
    "vecteezy",
    "freepik",
    "pngtree",
    "pngwing",
    "clipart",
    "vector",
    "cartoon",
    "illustration",
    "placeholder",
    "favicon",
    ".svg",
)


def strip_store_line_prefix(text: str) -> str:
    """Entfernt Handelsmarken-Präfixe (z. B. 'Best Moments', 'Penny', 'Ja!') für präzisere Bildsuchen."""
    cleaned = re.sub(r"\s+", " ", (text or "").strip())
    low = re.sub(r"\s*&\s*", " & ", cleaned.lower())
    for prefix in sorted(_PRIVATE_LABEL_PREFIXES, key=len, reverse=True):
        if low.startswith(prefix + " "):
            normalized_clean = re.sub(r"\s*&\s*", " & ", cleaned)
            rest = normalized_clean[len(prefix) :].strip(" -–·:")
            if len(rest) >= 3:
                return rest
    return cleaned


def is_likely_stock_or_abstract_image_url(url: str, title: str = "") -> bool:
    """Filtert Stock-Wasserzeichen, Cliparts, Vektorgrafiken und abstrakte Platzhalter-Bilder aus."""
    low = f"{url or ''} {title or ''}".lower()
    return any(tok in low for tok in _ABSTRACT_OR_WATERMARK_URL_TOKENS)

CONTAINER_KEYWORDS: dict[str, tuple[str, ...]] = {
    "tube": ("tube", "tuben", "squeeze", "quetschtube"),
    "can": ("dose", "dosen", "tin", "can", "canned", "konserve", "konserven", "blechdose", "ringpull"),
    "jar": ("glas", "gläser", "glaeser", "jar", "schraubglas", "einmachglas", "weithalsglas"),
    "bottle": ("flasche", "flaschen", "bottle", "spender", "pumpflasche", "kanister"),
    "carton": ("tetrapak", "tetra pak", "karton", "milchkarton", "getränkekarton", "getraenkekarton", "schachtel", "box"),
    "cup": ("becher", "cup", "tub", "schale", "wanne", "tray"),
    "bag": ("packung", "pack", "beutel", "netz", "tüte", "tuete", "bag", "pouch", "sack", "standbeutel", "nachfüllpack"),
    "block": ("block", "stück", "stueck", "tafel", "laib", "vakuum", "riegel"),
    "frozen": ("tiefkühl", "tiefkuehl", "tk", "tiefgefroren", "frozen"),
    "fresh": ("frisch", "bund", "knolle", "lose", "rispe", "kopf", "frischware"),
}

CONTAINER_LABELS_DE: dict[str, str] = {
    "tube": "Tube",
    "can": "Dose",
    "jar": "Glas",
    "bottle": "Flasche",
    "carton": "Karton",
    "cup": "Becher",
    "bag": "Beutel",
    "block": "Stück/Block",
    "frozen": "Tiefkühl",
    "fresh": "Frisch",
}

_CONTAINER_SEARCH_HINTS: dict[str, str] = {
    "tube": "Tube",
    "can": "Dose",
    "jar": "Glas",
    "bottle": "Flasche",
    "carton": "Tetra Pak",
    "cup": "Becher",
    "bag": "Beutel",
    "block": "",
    "frozen": "Tiefkühl",
    "fresh": "frisch",
}


def container_search_hint(kind: str) -> str:
    """Liefert ein kompaktes deutsches Suchwort für die erkannte Verpackungsart."""
    return _CONTAINER_SEARCH_HINTS.get((kind or "").strip().lower(), "")


_LIQUID_TOMATO_CONFLICTS: tuple[str, ...] = (
    "passata",
    "passiert",
    "dosentomaten",
    "geschält",
    "geschaelt",
    "tomato puree",
    "tomato purée",
    "polpa",
    "stückige tomaten",
    "gehackte tomaten",
    "chopped tomatoes",
    "crushed tomatoes",
    "pizzatomaten",
)

_GRAM_RE = re.compile(r"(\d+(?:[.,]\d+)?)\s*(g|ml|kg|l)\b", re.IGNORECASE)

# Zusammengesetzte Begriffe strikt VOR einfachen Basiszutaten prüfen!
_COMPOUND_ICON_RULES: tuple[tuple[tuple[str, ...], str], ...] = (
    (("gesichtsreiniger", "hautreiniger", "porenreiniger", "reinigungsschaum", "reinigungsmilch"), "drugstore"),
    (("waschmittel", "vollwaschmittel", "colorwaschmittel", "weichspüler", "spülmaschinentabs", "geschirrspültabs", "geschirrspülmittel", "spülmittel", "allzweckreiniger", "badreiniger", "wc-reiniger", "glasreiniger", "hygienereiniger", "duftspüler", "entkalker", "scheuermilch", "toilettenpapier", "klopapier", "küchenrolle", "taschentücher", "müllbeutel", "gefrierbeutel", "alufolie", "backpapier", "putzschwamm", "mikrofasertuch"), "household"),
    (("shampoo", "haarspülung", "duschgel", "duschbad", "duschcreme", "handseife", "cremeseife", "creme-seife", "flüssigseife", "seife", "zahnpasta", "zahncreme", "zahnbürste", "mundspülung", "deodorant", "bodylotion", "handcreme", "gesichtscreme", "pflegecreme", "babysanft", "sonnencreme", "sonnenmilch", "rasierer", "windeln", "feuchttücher", "wattepads", "parfüm"), "drugstore"),
    (("bratpfanne", "schmorpfanne", "grillpfanne", "wokpfanne", "kochtopf", "topfset", "auflaufform", "backform", "schneidebrett", "kochmesser", "vorratsdose", "frischhaltedose", "thermoskanne", "trinkflasche", "trinkbecher", "kaffeebecher", "thermobecher", "kaffeetasse", "teetasse", "suppenteller", "essteller", "salatschüssel", "wasserkocher", "toaster", "stabmixer", "handmixer", "standmixer", "kaffeemaschine", "teelicht", "tischgrill", "elektrogrill", "gasgrill", "holzkohlegrill", "kugelgrill"), "kitchenware"),
    (("batterien", "batterie", "akku", "powerbank", "ladekabel", "usb-c", "ladegerät", "steckdosenleiste", "glühbirne", "leuchtmittel", "led-lampe", "led-birne", "kopfhörer", "werkzeug", "akkuschrauber", "bohrer", "klebeband", "sägemehl", "holzmehl"), "electronics"),
    (("katzenfutter", "katzennahrung", "katzennassfutter", "katzenstreu", "hundefutter", "hundenahrung", "hundenassfutter", "tiernahrung", "alleinfuttermittel", "leckerli", "kaustangen", "knabberstangen", "knuspertaschen", "katzenmilch", "katzengras", "sheba", "whiskas", "purina", "vitakraft", "winston", "max's world", "maxs world", "mila's world", "milas world", "gourmet gold", "gourmet perle", "gourmet mon petit", "felix so gut wie es aussieht", "felix doppelt lecker", "cachet", "romeo", "dokas", "dreamies", "cesar", "pedigree", "frolic", "kitekat", "animonda", "dein bestes", "catsan", "biokat's", "biokats"), "pet"),
    (("bettwäsche", "spannbettlaken", "handtuch", "duschtuch", "kopfkissen", "dekokissen", "wohndecke", "fleecedecke", "socken", "t-shirt", "pullover", "jacke", "leggings", "hausschuhe"), "textile"),
    (("blumenerde", "pflanzerde", "zimmerpflanze", "topfpflanze", "blumentopf", "weihnachtsstern", "weihnachtskaktus", "orchidee", "christrose", "gartendünger", "rasendünger", "gießkanne", "hornmehl", "knochenmehl", "blutmehl", "urgesteinsmehl", "steinmehl"), "garden"),
    (("tomatenmark (dose)", "tomatenmark dose", "dose tomatenmark"), "tomato_can"),
    (("tomatenmark", "tomato paste", "dreifach konzentriert", "3-fach konzentriert"), "tomato_paste"),
    (("dosentomaten", "gehackte tomaten", "stückige tomaten", "geschälte tomaten", "polpa", "pizzatomaten"), "tomato_can"),
    (("tomatensauce", "tomatensoße", "nudelsauce", "bolognese", "sugo", "passata", "passierte tomaten", "marinara", "arrabbiata"), "sauce_pot"),
    (("chiliöl", "chilioel", "knoblauchöl", "knoblauchoel", "kräuteröl", "kraeuteroel", "sesamöl", "olivenöl", "rapsöl", "sonnenblumenöl", "pflanzenöl", "speiseöl", "bratöl", "pflanzencreme", "pflanzen creme", "pflanzen-creme", "bratcreme"), "oil"),
    (("paprikapulver", "knoblauchpulver", "zwiebelpulver", "chilipulver", "chiliflocken", "currypulver", "kurkuma", "kreuzkümmel", "cumin", "oregano", "basilikum getrocknet", "gewürz", "salz", "pfeffer", "brühe"), "salt"),
    (("joghurt eis", "joghurteis", "fruchteis", "milcheis", "speiseeis", "eiscreme", "frozen yogurt", "tiefkühl", "tiefkuehl", "tk-", "tk-pizza", "pizza", "fischstäbchen", "schlemmerfilet", "pfannengemüse", "spinat tk", "rahmspinat", "fries", "frites", "pommes", "wedges", "kartoffelwedges", "kroketten", "rösti", "kartoffelpuffer", "kaisergemüse"), "frozen"),
    (("frischkäse", "frischkaese", "hüttenkäse", "huettenkaese", "ricotta", "mascarpone", "schmand", "crème fraîche", "creme fraiche", "quark", "sahne", "sprühsahne", "joghurt", "skyr", "cremefine", "kochcreme", "hafersahne", "sojasahne", "kokossahne", "reissahne", "mandelsahne", "pflanzensahne", "kondensmilch", "kaffeesahne"), "cream_dairy"),
    (("kartoffelmehl", "kartoffelstärke", "speisestärke", "maisstärke", "weizenstärke", "reismehl", "maismehl", "mandelmehl", "kokosmehl", "kichererbsenmehl", "buchweizenmehl", "sojamehl", "roggenmehl", "dinkelmehl", "weizenmehl", "vollkornmehl", "pizzamehl", "saucenbinder", "soßenbinder", "mehl", "haferflocken", "zucker", "backpulver", "trockenhefe", "frischhefe", "natron", "hefe", "grieß", "müsli"), "flour"),
    (("nutella", "nuss-nougat", "schokocreme", "haselnusscreme", "erdnussbutter", "erdnussmus", "mandelmus", "cashewmus", "tahini", "nüsse", "nuesse", "mandeln", "walnüsse", "erdnüsse", "cashews"), "nuts"),
    (("sojasauce", "sojasoße", "teriyaki", "fischsauce", "austernsauce", "hoisin", "worcester", "essig", "reisessig", "mirin", "balsamico", "sriracha"), "sauce_bottle"),
    (("wasabi", "senf", "mayonnaise", "mayo", "remoulade", "knoblauchpaste", "ingwerpaste", "currypaste", "miso", "gochujang", "doenjang", "sambal"), "tube_condiment"),
    (("ketchup", "bbq sauce", "sweet chili"), "bottle"),
    (("nudeln", "pasta", "spaghetti", "penne", "fusilli", "rigatoni", "ramen", "ramyun", "udon", "soba", "reisnudeln", "glasnudeln", "mie-nudeln"), "pasta"),
    (("reis", "basmati", "jasminreis", "sushireis", "risotto"), "rice"),
    (("kartoffelchips", "chips", "flips", "schokolade", "pralinen", "keks", "cookie", "riegel", "protein bar", "protein-bar", "waffle bar", "proteinriegel", "protein pudding", "knabbermix", "quetschie", "quetschies", "quetschbeutel", "freche freunde", "gummibärchen", "haribo", "nussmix", "popcorn", "nachos", "cracker", "reiscracker", "reiswaffeln", "pringles", "tuc", "grand dessert", "mousse au chocolat"), "snack"),
    (("cola", "fanta", "sprite", "limonade", "orangensaft", "apfelsaft", "schorle", "mineralwasser", "radler", "prosecco", "eistee"), "drink"),
    (("kartoffel", "süßkartoffel", "gnocchi"), "potato"),
    (("tomate", "cherrytomate", "rispentomate"), "tomato"),
    (("zwiebel", "schalotte", "frühlingszwiebel", "lauch", "porree"), "onion"),
    (("knoblauch", "ingwer"), "garlic"),
    (("paprika", "chili", "peperoni"), "pepper"),
    (("karotte", "möhre", "moehre"), "carrot"),
    (("gurke", "zucchini"), "cucumber"),
    (("brokkoli", "blumenkohl", "röschen", "gemüsemix", "gemüsetrio", "spinat", "salat", "rucola", "kohl", "pak choi", "bok choy", "kimchi", "nori", "edamame", "petersilie", "schnittlauch", "basilikum", "koriander", "dill", "rosmarin", "thymian"), "greens"),
    (("pilz", "champignon", "shiitake"), "mushroom"),
    (("apfel", "birne", "banane", "avocado", "zitrone", "limette", "limone", "orange", "mandarine", "weintraube", "traube", "erdbeer", "blaubeer", "himbeer", "beeren", "mango"), "fruit"),
    (("milch", "hafermilch", "haferdrink", "sojamilch", "kokosmilch", "kokosnuss-milch", "kokosnussmilch", "mandelmilch"), "milk"),
    (("käse", "kaese", "gouda", "mozzarella", "mözzarelli", "mozzarelli", "parmesan", "cheddar", "feta", "emmental", "camembert"), "cheese"),
    (("butter", "margarine", "butterschmalz", "pflanzenfett", "kokosfett", "frittierfett", "speisefett", "palmin", "biskin", "alsan", "rama", "becel", "sanella", "lätta"), "butter"),
    (("ei", "eier", "freilandeier", "bio-eier"), "egg"),
    (("tofu", "tempeh", "seitan"), "tofu"),
    (("hähnchen", "haehnchen", "pute", "hackfleisch", "rind", "schwein", "wurst", "schinken", "speck", "bacon", "salami", "steak"), "meat"),
    (("lachs", "thunfisch", "fisch", "garnele", "forelle", "hering"), "fish"),
    (("brot", "toast", "brötchen", "semmel", "baguette", "wrap", "tortilla", "croissant", "brezel"), "bread"),
    (("linse", "kichererbse", "bohne", "kidney", "mais", "erbse"), "legumes"),
    (("kaffee", "espresso", "cappuccino", "kaffeebohnen", "filterkaffee", "matcha", "kräutertee", "grüntee", "schwarztee", "kamillentee", "früchtetee", "pfefferminztee", "tee", "teebeutel"), "coffee"),
)

_GENERIC_STOPWORDS: frozenset[str] = frozenset(
    {
        "und",
        "mit",
        "aus",
        "für",
        "fuer",
        "der",
        "die",
        "das",
        "ein",
        "eine",
        "bio",
        "classic",
        "klassik",
        "original",
        "fein",
        "feine",
        "extra",
        "konzentriert",
        "fach",
        "fix",
        "fettreduziert",
        "light",
        "kernig",
        "kernige",
        "zart",
        "zarte",
        "dr",
    }
)


_UPPERCASE_KEEP_TOKENS: frozenset[str] = frozenset(
    {
        "GUT",
        "REWE",
        "EDEKA",
        "ALDI",
        "LIDL",
        "PENNY",
        "NORMA",
        "DM",
        "BIO",
        "XXL",
        "UHT",
        "BBQ",
        "LED",
        "USB",
        "TK",
        "JA",
    }
)

_PRODUCT_OCR_TYPO_RULES: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\bm[öo]zzarell[ie]s?\b", re.IGNORECASE), "Mozzarella"),
    (re.compile(r"\bmozzar\.?\b|\bmozz\.?\b", re.IGNORECASE), "Mozzarella"),
    (re.compile(r"\btom\.?\s*mark\b", re.IGNORECASE), "Tomatenmark"),
    (re.compile(r"\bjogh\.?\b|\bnat\.?\s*jogh\.?\b", re.IGNORECASE), "Joghurt"),
    (re.compile(r"\bschin\.?k\.?\b", re.IGNORECASE), "Schinken"),
    (re.compile(r"\bhaferfl\.?\b", re.IGNORECASE), "Haferflocken"),
    (re.compile(r"\bknobl\.?\b", re.IGNORECASE), "Knoblauch"),
    (re.compile(r"\bzwieb\.?\b", re.IGNORECASE), "Zwiebeln"),
)

_LIGHTING_HARDWARE_RE = re.compile(
    r"(?:m[üu]ller[-\s]?licht|gl[üu]hbirne|energiesparlampe|sparbirne|leuchtmittel|halogenlampe|"
    r"led[-\s]?(?:lampe|birne|leuchte|spot|r[öo]hre|panel|band|strip|licht)|filament[-\s]?led|"
    r"\be27\b|\be14\b|\bgu10\b|\bgu5\.?3\b|\blumen\b|\bkelvin\b|\bdimmbar\b|\blichtfarbe\b|"
    r"\bwarmwei[ßs]\b|\bkaltwei[ßs]\b|\btageslichtwei[ßs]\b|\bosram\b|\bpaulmann\b|\bledvance\b|"
    r"\bphilips\s+hue\b|\bbatterie(?:n)?\b|\bakku\b|\bpowerbank\b|\bladekabel\b|\busb-?c\b|"
    r"\bladeger[äa]t\b|\bsteckdosenleiste\b|\bwerkzeug\b|\bbohrer\b)",
    re.IGNORECASE,
)

_LIGHTING_BIRNE_CONTEXT_RE = re.compile(
    r"(?:\bbirne\b.*\b(?:led|watt|lumen|volt|lampe|licht|e27|e14|gu10|dimmbar|fassung|sockel)\b|"
    r"\b(?:led|watt|lumen|volt|lampe|licht|e27|e14|gu10|dimmbar|fassung|sockel)\b.*\bbirne\b|"
    r"\b\d+(?:[.,]\d+)?\s*w\b.*\b(?:led|birne|lampe|licht|e27|e14|gu10)\b)",
    re.IGNORECASE,
)

_DRUGSTORE_PET_NONFOOD_RE = re.compile(
    r"\b(?:katzenfutter|katzennahrung|katzennassfutter|katzenstreu|hundefutter|hundenahrung|hundesnack|tiernahrung|alleinfuttermittel|"
    r"shampoo|duschgel|waschmittel|weichsp[üu]ler|sp[üu]lmaschinentabs|geschirrsp[üu]ltabs|wc[-\s]?reiniger|"
    r"rohrreiniger|entkalker|scheuermilch|deodorant|deo[-\s]?roll|zahnpasta|zahncreme|"
    r"windeln|tampons|damenbinden|monatsbinden|hygienebinden|always\s+ultra|rasierklingen|haarfarbe)\b",
    re.IGNORECASE,
)


def is_non_food_lighting_or_hardware(text: str) -> bool:
    s = (text or "").strip()
    if not s:
        return False
    return bool(_LIGHTING_HARDWARE_RE.search(s) or _LIGHTING_BIRNE_CONTEXT_RE.search(s))


def is_non_food_drugstore_or_pet(text: str) -> bool:
    s = (text or "").strip()
    if not s:
        return False
    return bool(_DRUGSTORE_PET_NONFOOD_RE.search(s))


def sanitize_product_name(raw_name: str) -> str:
    """Bereinigt Kassenbon-, OCR- und Barcode-Artefakte in Produktnamen."""
    out = re.sub(r"\s+", " ", (raw_name or "").replace("\xa0", " ")).strip()
    out = re.sub(r"^[•·\-_*]+\s*", "", out).strip()
    if not out:
        return ""

    out = re.sub(r"\s*=?\s*-?\d{1,4}(?:[.,]\d{2})\s*(?:€|eur|euro)\s*(?:[x×*]\s*\d{0,3})?\s*$", "", out, flags=re.IGNORECASE)
    out = re.sub(r"\s+-?\d{1,4}(?:[.,]\d{2})\s*(?:€|eur|euro)\b(?:\s*[x×*]\s*\d{0,3})?", " ", out, flags=re.IGNORECASE)
    out = re.sub(r"\s+(?:€|eur|euro)\s*(?:[x×*]\s*\d{0,3})?\s*$", "", out, flags=re.IGNORECASE)
    out = re.sub(r"(?<=\d)\s+[x×*]\s*$", "", out, flags=re.IGNORECASE)
    out = re.sub(r"\s+[x×*]\s*$", "", out, flags=re.IGNORECASE)
    out = re.sub(r"^\s*\d{1,2}\s+[x×*]\s+(?=[A-ZÄÖÜa-zäöüß])", "", out, flags=re.IGNORECASE)
    out = re.sub(r"\s+", " ", out).strip()

    for pattern, repl in _PRODUCT_OCR_TYPO_RULES:
        out = pattern.sub(repl, out)

    out = re.sub(r"\s+-\s*([A-Za-zÄÖÜäöüß]{3,})", r", \1", out)
    out = re.sub(r"\b(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b", lambda m: f"{m.group(1)} {m.group(2).lower()}", out, flags=re.IGNORECASE)

    def _dedup_word(m: re.Match[str]) -> str:
        word = m.group(1)
        if word == word.upper() and len(word) >= 4 and word not in _UPPERCASE_KEEP_TOKENS:
            return f"{word[0].upper()}{word[1:].lower()}"
        return word

    out = re.sub(r"\b([A-Za-zÄÖÜäöüß]{3,})\s+\1\b", _dedup_word, out, flags=re.IGNORECASE)

    def _format_tail_caps(m: re.Match[str]) -> str:
        tail = m.group(1)
        if tail in _UPPERCASE_KEEP_TOKENS:
            return f" {tail}"
        return f" {tail[0]}{tail[1:].lower()}"

    out = re.sub(r"\s+([A-ZÄÖÜ]{4,})$", _format_tail_caps, out)
    return re.sub(r"\s+", " ", out).strip(" ,·;:-")


def resolve_ingredient_icon_key(name: str) -> str:
    """Ordnet deutsche Produktnamen mit Komposita-Priorität einem Icon-Key zu."""
    clean = sanitize_product_name(name)
    low = clean.lower()
    if not low:
        return "pantry_generic"
    if "tomatenmark" in low and any(tok in low for tok in ("dose", "tin", "konserve")):
        return "tomato_can"
    non_food_category = _classify_non_food_offer_category(clean)
    if non_food_category == "Technik, Freizeit & Sonstiges":
        if _PET_SUPPLIES_RE.search(clean):
            return "pet"
        if re.search(
            r"(?:bettwäsche|handtuch|duschtuch|kopfkissen|dekokissen|wohndecke|fleecedecke|socken|t-shirt|jacke|pullover|jeans|pyjama|schuhe|hausschuhe|leggings)",
            low,
            re.IGNORECASE,
        ):
            return "textile"
        if re.search(
            r"(?:blumenerde|pflanzerde|blumentopf|zimmerpflanze|topfpflanze|weihnachtsstern|weihnachtskaktus|orchidee|christrose|gartendünger|rasendünger|gießkanne|hornmehl|knochenmehl|blutmehl|urgesteinsmehl|steinmehl|pflanze)",
            low,
            re.IGNORECASE,
        ):
            return "garden"
        return "electronics"
    if non_food_category == "Haushalt & Reinigung":
        return "household"
    if non_food_category == "Drogerie & Pflege":
        return "drugstore"
    if non_food_category == "Küche & Wohnen":
        if re.search(
            r"(?:bettwäsche|handtuch|duschtuch|kopfkissen|dekokissen|wohndecke|fleecedecke)",
            low,
            re.IGNORECASE,
        ):
            return "textile"
        return "kitchenware"
    for keywords, icon_key in _COMPOUND_ICON_RULES:
        for kw in keywords:
            if len(kw) <= 3:
                if re.search(rf"(?:^|[^a-zäöüß0-9]){re.escape(kw)}(?=$|[^a-zäöüß0-9])", low):
                    return icon_key
            elif kw in low:
                return icon_key
    return "pantry_generic"


_BRAND_CANONICAL_ALIASES: dict[str, str] = {
    "dr oetker": "dr. oetker",
    "oetker": "dr. oetker",
    "gut&günstig": "gut & günstig",
    "gut und günstig": "gut & günstig",
    "g&g": "gut & günstig",
}


def detect_known_brands(text: str) -> set[str]:
    cleaned = re.sub(r"\bm[üu]ller[-\s]?licht\b", " muellerlicht ", (text or "").lower())
    low = re.sub(r"\s*&\s*", " & ", re.sub(r"\bdr\.\s*", "dr ", f" {cleaned} "))
    found: set[str] = set()
    for brand in sorted(KNOWN_BRANDS, key=len, reverse=True):
        brand_norm = re.sub(r"\s*&\s*", " & ", re.sub(r"\bdr\.\s*", "dr ", brand))
        if re.search(rf"(?<![a-zäöüß0-9]){re.escape(brand_norm)}(?![a-zäöüß0-9])", low):
            canonical = _BRAND_CANONICAL_ALIASES.get(brand, brand)
            if not any(canonical != existing and canonical in existing for existing in found):
                found.add(canonical)
    return found


_DEFAULT_CONTAINER_RULES: tuple[tuple[tuple[str, ...], str], ...] = (
    (("tomatenmark", "tomato paste", "wasabi", "zahnpasta", "knoblauchpaste", "ingwerpaste"), "tube"),
    (("senf", "remoulade"), "tube"),
    (("kokosmilch", "kokosnuss-milch", "kokosnussmilch", "kokosnuss milch", "thunfisch", "dosentomaten", "gehackte tomaten", "stückige tomaten", "geschälte tomaten", "polpa", "pizzatomaten", "zuckermais", "kidney"), "can"),
    (("tiefkühl", "tiefkuehl", "tk-", "pizza", "fischstäbchen", "schlemmerfilet", "fries", "frites", "pommes", "wedges", "kroketten", "rösti", "kartoffelpuffer", "kaisergemüse", "speiseeis", "eiscreme", "joghurt eis", "joghurteis", "fruchteis", "milcheis", "gyoza", "dumpling", "edamame"), "frozen"),
    (("passata", "passierte tomaten", "sojasauce", "sojasoße", "teriyaki", "fischsauce", "austernsauce", "essig", "reisessig", "mirin", "balsamico", "sriracha", "ketchup", "olivenöl", "rapsöl", "sonnenblumenöl", "sesamöl", "bratöl", "pflanzencreme", "pflanzen creme", "pflanzen-creme", "bratcreme", "cola", "fanta", "sprite", "limo", "saft", "wasser", "sprudel", "bier", "wein", "duschgel", "shampoo", "spülung", "spülmittel", "geschirrspülmittel", "waschmittel", "weichspüler", "allzweckreiniger", "badreiniger", "wc-reiniger", "glasreiniger", "hygienereiniger", "duftspüler", "handseife", "flüssigseife", "cremeseife", "frosch"), "bottle"),
    (("tomatensauce", "tomatensoße", "nudelsauce", "bolognese", "sugo", "marinara", "arrabbiata", "erdnussbutter", "erdnussmus", "mandelmus", "tahini", "pesto", "honig", "marmelade", "konfitüre", "chiliöl", "chilioel", "currypaste", "kimchi", "paprikapulver", "gewürz"), "jar"),
    (("hafermilch", "haferdrink", "sojamilch", "mandelmilch", "milch", "eier", "freilandeier", "bio-eier", "spaghetti"), "carton"),
    (("frischkäse", "frischkaese", "hüttenkäse", "huettenkaese", "ricotta", "mascarpone", "schmand", "crème fraîche", "creme fraiche", "quark", "joghurt", "skyr", "sahne", "sprühsahne", "cremefine", "kochcreme", "hafersahne", "sojasahne", "kokossahne", "reissahne", "mandelsahne", "pflanzensahne", "miso", "gochujang"), "cup"),
    (("butter", "margarine", "pflanzenfett", "kokosfett", "frittierfett", "speisefett", "palmin", "biskin", "alsan", "rama", "becel", "sanella", "lätta", "tofu", "tempeh", "käse", "kaese", "gouda", "parmesan", "mozzarella", "mözzarelli", "mozzarelli", "cheddar", "feta", "brot", "schokolade", "bacon", "speck"), "block"),
    (("reis", "basmati", "jasminreis", "sushireis", "linse", "mehl", "kartoffelmehl", "kartoffelstärke", "maisstärke", "haferflocken", "zucker", "müsli", "penne", "fusilli", "rigatoni", "ramen", "ramyun", "udon", "reisnudeln", "glasnudeln", "panko", "nori", "wrap", "tortilla", "kartoffel", "zwiebel", "chips", "nachos", "knabbermix", "nussmix", "studentenfutter", "kaffee", "kaffeebohnen", "spülmaschinentabs", "geschirrspültabs"), "bag"),
    (("spinat", "brokkoli", "paprika", "karotte", "möhre", "moehre", "knoblauch", "ingwer", "frühlingszwiebel", "pak choi", "bok choy", "spargel", "gurke", "zucchini", "champignon", "pilz", "cherrytomate", "rispentomate", "tomate", "avocado", "apfel", "banane", "zitrone", "limette", "lachs"), "fresh"),
)


def detect_container_kind(text: str, *, apply_defaults: bool = False) -> str:
    low = re.sub(r"kokosnuss[-\s]?milch", "kokosmilch", (text or "").lower())
    for kind, keywords in CONTAINER_KEYWORDS.items():
        if any(re.search(rf"(?<![a-zäöüß]){re.escape(kw)}(?![a-zäöüß])", low) for kw in keywords):
            return kind
    if apply_defaults:
        for keywords, kind in _DEFAULT_CONTAINER_RULES:
            if any(kw in low for kw in keywords):
                return kind
    return ""


def _parse_weight_grams(text: str) -> float | None:
    match = _GRAM_RE.search(text or "")
    if not match:
        return None
    val = float(match.group(1).replace(",", "."))
    unit = match.group(2).lower()
    if unit in ("kg", "l"):
        return val * 1000.0
    return val


def _meaningful_tokens(text: str) -> set[str]:
    norm = re.sub(r"kokosnuss[-\s]?milch", "kokosmilch", (text or "").lower())
    norm = re.sub(r"\bflüssig(?:e|es|er|en)?\b", "flüssig", norm)
    tokens = re.findall(r"[a-zäöüß]{2,}", norm)
    return {t for t in tokens if t not in _GENERIC_STOPWORDS}


def score_product_photo_candidate(
    query: str,
    candidate_title: str,
    *,
    candidate_brands: str = "",
    candidate_packaging: str = "",
    candidate_quantity: str = "",
    source: str = "openfoodfacts",
    candidate_url: str = "",
) -> dict[str, Any]:
    """Bewertet einen Produktfoto-Kandidaten marken-, produkt- und nicht-lebensmittelsensitiv (0.0–1.0)."""
    cleaned_query = sanitize_product_name(query) or (query or "").strip()
    q_low = cleaned_query.lower()
    cand_full = " ".join(p for p in (candidate_brands, candidate_title, candidate_packaging, candidate_quantity) if p).strip()
    cand_low = cand_full.lower()

    reasons: list[str] = []
    brand_conflict = False
    container_conflict = False

    q_tokens = _meaningful_tokens(cleaned_query)
    c_tokens = _meaningful_tokens(cand_full)
    overlap = (len(q_tokens & c_tokens) / max(1, len(q_tokens))) if q_tokens else 0.0
    score = 0.25 + 0.55 * overlap

    q_brands = detect_known_brands(cleaned_query)
    c_brands = detect_known_brands(f"{candidate_brands} {candidate_title}")

    q_brand_tokens = {tok for br in q_brands for tok in _meaningful_tokens(br)}
    q_product_tokens = {tok for tok in q_tokens if tok not in q_brand_tokens}
    product_matches = [
        tok
        for tok in q_product_tokens
        if tok in c_tokens or (len(tok) >= 4 and any(tok in ct or ct in tok for ct in c_tokens))
    ]
    zero_product_overlap = bool(q_product_tokens) and len(product_matches) == 0

    q_is_hardware = is_non_food_lighting_or_hardware(cleaned_query)
    c_is_hardware = is_non_food_lighting_or_hardware(f"{candidate_brands} {candidate_title} {candidate_url}")
    q_is_drugstore_pet = is_non_food_drugstore_or_pet(cleaned_query)
    c_is_drugstore_pet = is_non_food_drugstore_or_pet(f"{candidate_brands} {candidate_title}")
    non_food_mismatch = (not q_is_hardware and c_is_hardware) or (
        not q_is_hardware and not q_is_drugstore_pet and c_is_drugstore_pet
    )

    if non_food_mismatch:
        score = min(score, 0.04 if c_is_hardware else 0.08)
        brand_conflict = True
        container_conflict = True
        reasons.append(
            "Nicht-Lebensmittel (Beleuchtung/Technik)"
            if c_is_hardware
            else "Nicht-Lebensmittel (Drogerie/Tierbedarf)"
        )
    elif zero_product_overlap:
        score = min(score, 0.22)
        brand_conflict = True
        reasons.append("Produktbegriff stimmt nicht überein")

    if not non_food_mismatch and q_brands:
        if q_brands & c_brands:
            if not zero_product_overlap:
                score += 0.22
        elif c_brands:
            score -= 0.65
            brand_conflict = True
            reasons.append(f"Markenkonflikt ({', '.join(sorted(c_brands))} statt {', '.join(sorted(q_brands))})")
        else:
            score -= 0.30
            brand_conflict = True
            reasons.append(f"Marke fehlt ({', '.join(sorted(q_brands))})")

    explicit_expected = detect_container_kind(cleaned_query, apply_defaults=False)
    expected_container = explicit_expected or detect_container_kind(cleaned_query, apply_defaults=True)
    actual_container = detect_container_kind(f"{candidate_title} {candidate_packaging}")
    is_coconut_milk = any(tok in q_low for tok in ("kokosmilch", "kokosnuss-milch", "kokosnussmilch"))
    coconut_can_carton_ok = (
        is_coconut_milk
        and not explicit_expected
        and ((expected_container == "can" and actual_container == "carton") or (expected_container == "carton" and actual_container == "can"))
    )
    is_sliced_or_cheese = bool(re.search(r"\b(?:scheiben|käse|kaese|gouda|cheddar|emmental|edamer|tilsiter|butterkäse)\b", q_low))
    cheese_pack_ok = (
        is_sliced_or_cheese
        and not explicit_expected
        and expected_container == "block"
        and actual_container in ("bag", "cup", "fresh")
    )
    is_loose_produce = bool(re.search(r"\b(?:kartoffel|speisekartoffel|zwiebel|schalotte|knoblauch|apfel|äpfel|birne|zitrone|limette|orange|mandarine|möhre|karotte|tomate|gurke|avocado|banane|salat|spinat|brokkoli|champignon|pilz)\b", q_low))
    produce_bag_fresh_ok = (
        is_loose_produce
        and not explicit_expected
        and ((expected_container == "bag" and actual_container == "fresh") or (expected_container == "fresh" and actual_container == "bag"))
    )
    is_ingredient_photo_source = source in ("wikipedia", "commons", "themealdb")
    if not non_food_mismatch and expected_container and not is_ingredient_photo_source:
        if actual_container == expected_container:
            score += 0.16
        elif actual_container and actual_container != expected_container and not (coconut_can_carton_ok or cheese_pack_ok or produce_bag_fresh_ok):
            score -= 0.55
            container_conflict = True
            actual_lbl = CONTAINER_LABELS_DE.get(actual_container, actual_container)
            expected_lbl = CONTAINER_LABELS_DE.get(expected_container, expected_container)
            reasons.append(f"Verpackungskonflikt ({actual_lbl} statt {expected_lbl})")

    if not non_food_mismatch and "tomatenmark" in q_low and expected_container == "tube":
        if any(bad in cand_low for bad in _LIQUID_TOMATO_CONFLICTS):
            score -= 0.60
            container_conflict = True
            reasons.append("Flüssig-/Dosentomaten-Mismatch")
        grams = _parse_weight_grams(f"{candidate_title} {candidate_quantity}")
        if grams is not None and grams >= 350:
            score -= 0.45
            container_conflict = True
            reasons.append(f"Packungsgröße ({grams:.0f} g) zu groß für Tube")

    clamped = round(max(0.0, min(1.0, score)), 3)
    auto_verify = (
        not non_food_mismatch
        and not zero_product_overlap
        and source != "searxng"
        and clamped >= 0.78
        and not brand_conflict
        and not container_conflict
    )
    return {
        "score": clamped,
        "brand_conflict": brand_conflict,
        "container_conflict": container_conflict,
        "non_food_mismatch": non_food_mismatch,
        "auto_verify": auto_verify,
        "expected_container": expected_container,
        "actual_container": actual_container,
        "reasons": reasons,
    }


def strip_white_outer_background(image_bytes: bytes, *, threshold: int = 232, size: int = 384) -> bytes:
    """Entfernt opake, nahezu weiße/hellgraue Außenränder per Flood-Fill (inkl. weicher 1-px-Kante) und liefert ein 384x384 RGBA PNG."""
    from PIL import Image, ImageOps

    with Image.open(io.BytesIO(image_bytes)) as raw:
        img = ImageOps.exif_transpose(raw).convert("RGBA")
        w, h = img.size
        pixels = img.load()
        visited = bytearray(w * h)
        queue: deque[tuple[int, int]] = deque()
        min_ch_floor = max(200, threshold - 8)

        def _is_near_white(px: tuple[int, int, int, int]) -> bool:
            if px[3] <= 20:
                return False
            hi = max(px[0], px[1], px[2])
            lo = min(px[0], px[1], px[2])
            return hi >= threshold and lo >= min_ch_floor and (hi - lo) <= 16

        for x in range(w):
            for y in (0, h - 1):
                if _is_near_white(pixels[x, y]):
                    idx = y * w + x
                    if not visited[idx]:
                        visited[idx] = 1
                        queue.append((x, y))
        for y in range(h):
            for x in (0, w - 1):
                if _is_near_white(pixels[x, y]):
                    idx = y * w + x
                    if not visited[idx]:
                        visited[idx] = 1
                        queue.append((x, y))

        while queue:
            cx, cy = queue.popleft()
            pixels[cx, cy] = (255, 255, 255, 0)
            for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                if 0 <= nx < w and 0 <= ny < h:
                    idx = ny * w + nx
                    if not visited[idx] and _is_near_white(pixels[nx, ny]):
                        visited[idx] = 1
                        queue.append((nx, ny))

        # 1-px weiche Anti-Aliasing-Kante gegen weiße Halos auf dunklen Themes
        for cy in range(h):
            row_off = cy * w
            for cx in range(w):
                if visited[row_off + cx]:
                    continue
                px = pixels[cx, cy]
                if px[3] <= 20:
                    continue
                hi = max(px[0], px[1], px[2])
                lo = min(px[0], px[1], px[2])
                if hi >= 205 and (hi - lo) <= 24:
                    touches_bg = False
                    for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                        if 0 <= nx < w and 0 <= ny < h and visited[ny * w + nx]:
                            touches_bg = True
                            break
                    if touches_bg:
                        # Neutralen hellen Rand pixelweise abschwächen, damit dunkler Hintergrund weich durchscheint
                        fade = max(0.0, min(1.0, (240 - hi) / 35.0))
                        pixels[cx, cy] = (px[0], px[1], px[2], int(px[3] * fade))

        bbox = img.getbbox()
        if bbox:
            img = img.crop(bbox)
        img.thumbnail((size - 8, size - 8), Image.Resampling.LANCZOS)
        canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        ox = (size - img.width) // 2
        oy = (size - img.height) // 2
        canvas.paste(img, (ox, oy), img)
        out = io.BytesIO()
        canvas.save(out, format="PNG", optimize=True)
        return out.getvalue()


def ensure_builtin_tomato_paste_icon(icon_dir: Path | None = None) -> Path:
    """Schützt tomato_paste mit einem lokalen Tuben-Icon (128x128 RGBA)."""
    from PIL import Image, ImageDraw

    target_dir = icon_dir or _ICON_DIR
    target_dir.mkdir(parents=True, exist_ok=True)
    target = target_dir / "tomato_paste_v5.png"
    img = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.rectangle([42, 16, 86, 28], fill=(214, 210, 216, 255), outline=(120, 110, 126, 255), width=2)
    draw.polygon([(44, 28), (84, 28), (74, 96), (54, 96)], fill=(198, 52, 52, 255), outline=(125, 26, 26, 255))
    draw.rectangle([49, 48, 79, 70], fill=(246, 236, 224, 255))
    draw.ellipse([58, 52, 70, 65], fill=(208, 46, 46, 255))
    draw.rectangle([57, 96, 71, 109], fill=(238, 232, 236, 255), outline=(145, 134, 148, 255), width=2)
    img.save(target, format="PNG")
    return target


def load_photo_meta(icon_dir: Path | None = None) -> dict[str, dict[str, Any]]:
    target_dir = icon_dir or _ICON_DIR
    meta_path = target_dir / PHOTO_META_FILENAME
    if not meta_path.exists():
        return {}
    try:
        raw = json.loads(meta_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    if not isinstance(raw, dict):
        return {}
    resolved: dict[str, dict[str, Any]] = {}
    for key, entry in raw.items():
        if not isinstance(entry, dict):
            continue
        clean = dict(entry)
        raw_path = str(clean.get("path") or "").strip()
        if raw_path:
            clean["path"] = str(target_dir / Path(raw_path).name)
        resolved[key] = clean
    return resolved


def save_photo_meta(meta: dict[str, dict[str, Any]], icon_dir: Path | None = None) -> None:
    target_dir = icon_dir or _ICON_DIR
    target_dir.mkdir(parents=True, exist_ok=True)
    meta_path = target_dir / PHOTO_META_FILENAME
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")


def find_items_needing_photo_audit(inventory: list[dict[str, Any]], meta: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    """Liefert Einträge ohne Foto oder mit unbestätigtem Markenprodukt für das sichtbare Prüfpanel."""
    flagged: list[dict[str, Any]] = []
    for item in inventory:
        key = item["name"].strip().lower()
        info = meta.get(key) or {}
        if info.get("verified"):
            continue
        has_image = bool((item.get("image_url") or "").strip())
        has_brand = bool(detect_known_brands(item["name"]))
        if not has_image or has_brand:
            flagged.append(item)
    return flagged
