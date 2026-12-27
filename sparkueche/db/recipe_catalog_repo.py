"""Offline-Rezeptkatalog (eigene SQLite-WAL-DB mit FTS5) für große, unabhängige Rezeptsammlungen.

Bewusst getrennt von spar_kueche.db:
- Hält tägliche WAL-Backups der Nutzerdaten (Vorrat, Bons, Konten) klein und schnell.
- Liegt unter data/ und bleibt bei rsync-Deploys (migrate_to_local_server.sh) automatisch erhalten.
- Dedupliziert Dubletten über Titel-Normalisierung + Kernzutaten-Jaccard-Überlappung (>= 0.75),
  erhält echte Varianten (z. B. vegan, Ofen, Low-Carb, Suppe) und wählt pro Cluster genau 1
  kanonischen Gewinner (`is_canonical = 1`) nach Qualitäts-Score (0–100).
"""

from __future__ import annotations

import hashlib
import json
import re
import sqlite3
from collections import defaultdict
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import config

_WS_RE = re.compile(r"\s+")
_PUNCT_RE = re.compile(r"[^a-z0-9äöüß\s]+")
_NON_ALNUM_RE = re.compile(r"[^a-z0-9äöüß]+")
_LEADING_STEP_NUM_RE = re.compile(r"^\s*(?:schritt\s*)?\d+\s*[.):\-–]\s*", re.IGNORECASE)

_BLOCKED_HOSTS: tuple[str, ...] = (
    "pinterest.",
    "youtube.com",
    "youtu.be",
    "tiktok.com",
    "instagram.com",
    "facebook.com",
    "amazon.",
    "idealo.",
    "ebay.",
    "wikipedia.org",
)
_LISTING_PATH_MARKERS: tuple[str, ...] = (
    "/rs/s",
    "/search",
    "/suche",
    "/suchergebnis",
    "/kategorie",
    "/categories",
    "/category/",
    "/rezeptsammlung",
    "/sammlung/",
    "/thema/",
    "/themen/",
    "/tag/",
    "/tags/",
    "/zutat/",
    "/zutaten/",
    "/collection/",
    "/collections/",
    "/magazin/",
    "/ratgeber/",
)
_SEARCH_QUERY_KEYS: frozenset[str] = frozenset({"s", "q", "query", "search", "keyword", "term", "suchbegriff"})
_DIRECT_RECIPE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"(?:^|\.)chefkoch\.de/rezepte/\d+/", re.IGNORECASE),
    re.compile(r"(?:^|\.)eatsmarter\.de/rezepte/[a-z0-9äöüß-]+", re.IGNORECASE),
    re.compile(r"(?:^|\.)essen-und-trinken\.de/rezepte/\d+", re.IGNORECASE),
    re.compile(r"(?:^|\.)lecker\.de/[a-z0-9äöüß-]+-\d+\.html", re.IGNORECASE),
    re.compile(r"(?:^|\.)rewe\.de/rezepte/[a-z0-9äöüß-]+/?$", re.IGNORECASE),
    re.compile(r"(?:^|\.)kochbar\.de/rezept/\d+/", re.IGNORECASE),
    re.compile(r"(?:^|\.)zuckerjagdwurst\.com/(?:de|en)/rezepte/[a-z0-9-]+", re.IGNORECASE),
    re.compile(r"(?:^|\.)biancazapatka\.com/(?:de|en)/[a-z0-9-]+/?$", re.IGNORECASE),
    re.compile(r"(?:^|\.)gaumenfreundin\.de/[a-z0-9-]+/?$", re.IGNORECASE),
    re.compile(r"(?:^|\.)emmikochteinfach\.de/[a-z0-9-]+/?$", re.IGNORECASE),
    re.compile(r"(?:^|\.)eat-this\.org/[a-z0-9-]+/?$", re.IGNORECASE),
    re.compile(r"(?:^|\.)justonecookbook\.com/[a-z0-9-]+/?$", re.IGNORECASE),
    re.compile(r"(?:^|\.)gutekueche\.(?:de|at)/[a-z0-9-]+-rezept-\d+", re.IGNORECASE),
    re.compile(r"(?:^|\.)kuechengoetter\.de/rezepte/[a-z0-9-]+-\d+", re.IGNORECASE),
    re.compile(r"(?:^|\.)de\.wikibooks\.org/wiki/Kochbuch/", re.IGNORECASE),
    re.compile(r"(?:^|\.)en\.wikibooks\.org/wiki/Cookbook:", re.IGNORECASE),
    re.compile(r"(?:^|\.)einfachbacken\.de/rezepte/[a-z0-9äöüß-]+", re.IGNORECASE),
    re.compile(r"(?:^|\.)einfachkochen\.de/rezepte/[a-z0-9äöüß-]+", re.IGNORECASE),
    re.compile(r"(?:^|\.)backenmachtgluecklich\.de/rezepte/[a-z0-9äöüß-]+", re.IGNORECASE),
    re.compile(r"(?:^|\.)sallys-blog\.de/rezepte/[a-z0-9äöüß-]+", re.IGNORECASE),
    re.compile(r"(?:^|\.)(?:www\.)?(?:oetker|dr-oetker)\.de/rezepte/r/[a-z0-9äöüß-]+", re.IGNORECASE),
    re.compile(r"(?:^|\.)eatbetter\.de/rezepte/[a-z0-9äöüß-]+", re.IGNORECASE),
    re.compile(r"(?:^|\.)bettybossi\.ch/(?:de|fr)/rezept/[a-z0-9äöüß-]+", re.IGNORECASE),
    re.compile(r"(?:^|\.)kochkarussell\.com/[a-z0-9äöüß-]+/?$", re.IGNORECASE),
    re.compile(r"(?:^|\.)malteskitchen\.de/[a-z0-9äöüß-]+/?$", re.IGNORECASE),
    re.compile(r"(?:^|\.)marcelpaa\.com/rezepte/[a-z0-9äöüß-]+", re.IGNORECASE),
    re.compile(r"(?:^|\.)hefe-und-mehr\.de/\d{4}/\d{2}/[a-z0-9äöüß-]+", re.IGNORECASE),
    re.compile(r"(?:^|\.)ploetzblog\.de/rezepte/[a-z0-9äöüß-]+", re.IGNORECASE),
)


def extract_domain(url: str) -> str:
    parsed = urlparse((url or "").strip())
    host = (parsed.hostname or "").lower()
    return host[4:] if host.startswith("www.") else host


def _looks_like_direct_recipe_url(url: str) -> bool:
    cleaned = (url or "").strip()
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https"):
        return False
    host = (parsed.hostname or "").lower()
    if not host or any(bad in host for bad in _BLOCKED_HOSTS):
        return False
    path = (parsed.path or "/").lower().rstrip("/")
    if not path or path in ("/rezepte", "/rezept", "/recipes", "/recipe", "/de/rezepte", "/en/recipes"):
        return False
    if any(marker in f"{path}/" for marker in _LISTING_PATH_MARKERS):
        return False
    if {k.lower() for k in parse_qs(parsed.query).keys()} & _SEARCH_QUERY_KEYS:
        return False
    target = f"{host}{parsed.path}"
    if any(pat.search(target) for pat in _DIRECT_RECIPE_PATTERNS):
        return True
    segments = [seg for seg in (parsed.path or "").split("/") if seg]
    if segments and ("rezept" in path or "recipe" in path):
        last = segments[-1].lower()
        return len(last) >= 6 and last not in ("rezepte", "rezept", "recipes", "recipe", "index.html")
    return False


_UNIT_TOKENS = (
    r"kg|g|mg|l|ml|dl|cl|el|tl|esslöffel|teelöffel|prise|prisen|bund|bünde|"
    r"zehe|zehen|stück|stk\.?|st\.?|packung|pck\.?|pkg\.?|päckchen|becher|dose|dosen|"
    r"glas|gläser|tasse|tassen|scheibe|scheiben|zweig|zweige|stiel|stiele|knolle|knollen|"
    r"kopf|köpfe|rolle|rollen|messerspitze|msp\.?|handvoll|tropfen|spritzer|flasche|fl\.?|"
    r"würfel|tbsp\.?|tsp\.?|cup|cups|oz|lb|clove|cloves|pinch|can|cans|slice|slices"
)
_INGREDIENT_PARSE_RE = re.compile(
    rf"^(?P<qty>(?:\d+(?:[.,/]\d+)?(?:\s*[-–]\s*\d+(?:[.,/]\d+)?)?|[¼½¾⅓⅔⅛])\s*(?:(?P<unit>{_UNIT_TOKENS})\b\.?)?)\s+(?P<name>.+)$",
    re.IGNORECASE,
)

# Typische Füllwörter in deutschen/englischen Rezepttiteln, die nichts über das Grundgericht aussagen.
_TITLE_FILLER_WORDS: frozenset[str] = frozenset(
    {
        "omas",
        "oma",
        "opas",
        "mamas",
        "beste",
        "bestes",
        "bester",
        "besten",
        "super",
        "mega",
        "ultra",
        "sehr",
        "total",
        "echt",
        "echte",
        "echter",
        "echtes",
        "richtig",
        "richtige",
        "original",
        "klassische",
        "klassischer",
        "klassisches",
        "klassisch",
        "schnelle",
        "schneller",
        "schnelles",
        "schnell",
        "einfache",
        "einfacher",
        "einfaches",
        "einfach",
        "leckere",
        "leckerer",
        "leckeres",
        "lecker",
        "herzhafte",
        "herzhafter",
        "herzhaftes",
        "cremige",
        "cremiger",
        "cremiges",
        "knusprige",
        "knuspriger",
        "knuspriges",
        "saftige",
        "saftiger",
        "saftiges",
        "würzige",
        "würziger",
        "würziges",
        "hausgemachte",
        "hausgemachter",
        "hausgemachtes",
        "rezept",
        "grundrezept",
        "mit",
        "und",
        "in",
        "auf",
        "an",
        "aus",
        "der",
        "die",
        "das",
        "den",
        "dem",
        "von",
        "für",
        "zum",
        "zur",
        "nach",
        "art",
        "the",
        "a",
        "easy",
        "best",
        "simple",
        "quick",
        "classic",
        "homemade",
        "with",
        "and",
        "recipe",
    }
)

# Grundzutaten, die beim Dubletten-Fingerprinting ignoriert werden (fast jedes Gericht hat sie).
_STAPLE_IGNORE_WORDS: frozenset[str] = frozenset(
    {
        "salz",
        "pfeffer",
        "wasser",
        "öl",
        "olivenöl",
        "rapsöl",
        "sonnenblumenöl",
        "speiseöl",
        "pflanzenöl",
        "butter",
        "zucker",
        "meersalz",
        "pfeffer schwarz",
        "salt",
        "pepper",
        "water",
        "oil",
        "olive oil",
        "vegetable oil",
        "sugar",
        "kräuter",
        "gewürze",
        "etwas",
        "nach geschmack",
    }
)

_VAGUE_AMOUNT_MARKERS: tuple[str, ...] = (
    "etwas",
    "nach gefühl",
    "nach geschmack",
    "nach bedarf",
    "n. b.",
    "n.b.",
    "beliebig",
    "some ",
    "to taste",
    "as needed",
)

# Varianten-Tags, die bewusst als eigene Cluster-Untergruppe erhalten bleiben.
_VARIANT_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("vegan", re.compile(r"\bvegan\w*\b", re.IGNORECASE)),
    ("vegetarisch", re.compile(r"\b(?:vegetarisch\w*|veggie|vegetarian)\b", re.IGNORECASE)),
    ("low-carb", re.compile(r"\b(?:low[\s-]?carb|keto)\b", re.IGNORECASE)),
    ("glutenfrei", re.compile(r"\b(?:glutenfrei\w*|gluten[\s-]?free)\b", re.IGNORECASE)),
    ("ofen", re.compile(r"\b(?:ofen\w*|auflauf|überbacken|gratin|blech|baked|roasted)\b", re.IGNORECASE)),
    ("suppe", re.compile(r"\b(?:suppe|eintopf|soup|stew)\b", re.IGNORECASE)),
    ("salat", re.compile(r"\b(?:salat|salad)\b", re.IGNORECASE)),
    ("curry", re.compile(r"\bcurry\b", re.IGNORECASE)),
    ("pasta", re.compile(r"\b(?:pasta|nudeln|spaghetti|penne|tagliatelle|fusilli|macaroni)\b", re.IGNORECASE)),
    ("one-pot", re.compile(r"\b(?:one[\s-]?pot|pfannengericht)\b", re.IGNORECASE)),
)

_TECHNIQUE_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("anbraten", re.compile(r"\b(?:anbraten|scharf\s+braten|goldbraun|röstarom\w*|sear|brown)\b", re.IGNORECASE)),
    ("ablöschen", re.compile(r"\b(?:ablöschen|bratensatz|deglaz\w*)\b", re.IGNORECASE)),
    ("emulgieren", re.compile(r"\b(?:emulgi\w*|nudelwasser|stärkehaltig\w*|kochwasser)\b", re.IGNORECASE)),
    ("trockentupfen", re.compile(r"\b(?:trocken\s*tupfen|abtupfen|pat\s+dry)\b", re.IGNORECASE)),
    ("schmoren", re.compile(r"\b(?:schmoren|köcheln|simmer|braise)\b", re.IGNORECASE)),
    ("anschwitzen", re.compile(r"\b(?:anschwitzen|glasig|saut[eé]|sweat)\b", re.IGNORECASE)),
    ("ofen", re.compile(r"\b(?:vorheizen|umluft|ober-?\s*/?\s*unterhitze|°\s*c|°\s*f|grad)\b", re.IGNORECASE)),
    ("ruhen", re.compile(r"\b(?:ruhen\s+lassen|ziehen\s+lassen|ausdampfen|rest)\b", re.IGNORECASE)),
    ("einlagig", re.compile(r"\b(?:einlagig|nicht\s+überladen|ungestört|single\s+layer)\b", re.IGNORECASE)),
    ("abschmecken", re.compile(r"\b(?:abschmecken|zitronensaft|säure|season\s+to\s+taste)\b", re.IGNORECASE)),
)

_MULTI_DAY_RE = re.compile(
    r"\b(?:über\s+nacht|24\s*stunden|48\s*stunden|vorteig|sauerteig|kalt\s+gehen|overnight|marinat\w*\s+(?:über|24))\b",
    re.IGNORECASE,
)

# Feste Hauptkategorien trennen Back-, Brot- und Dessert-Rezepte sauber vom Abendessen-Planer.
VALID_RECIPE_CATEGORIES: frozenset[str] = frozenset(
    {"cooking", "baking", "bread", "dessert", "breakfast", "drink"}
)

_CATEGORY_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "bread",
        re.compile(
            r"(?:bauernbrot|vollkornbrot|weißbrot|graubrot|mischbrot|toastbrot|knäckebrot|dinkelbrot|roggenbrot|fladenbrot|bananenbrot|hefebrot|"
            r"\bbrot\b|brötchen|baguette|ciabatta|focaccia|sauerteig\w*|vorteig|brezel\w*|laugengebäck|laugenecken|stuten|"
            r"pizzateig|hefeteig\s+grundrezept|sourdough|\bloaf\b|flatbread|\bnaan\b|\bpita\b|brioche|\bbuns?\b|\bbagels?\b|\brolls?\b)",
            re.IGNORECASE,
        ),
    ),
    (
        "baking",
        re.compile(
            r"(?:kuchen|torte(?:n|s)?\b|törtchen|muffin\w*|cupcake\w*|brownie\w*|blondie\w*|keks\w*|plätzchen|cookies?|"
            r"(?<!s)tarte(?:n|s|lette\w*)?\b|\btart\b|quiche\s+süß|\bpie\b|strudel|hefezopf|\bzopf\b|zimtschneck\w*|\bschnecken\b|croissant\w*|gebäck|"
            r"biskuit|mürbeteig|rührteig|brandteig|blätterteig|streusel\w*|\bscones?\b|shortbread|biscuits?|"
            r"\bcakes?\b|pastry|pastries|\bbaking\b|baked\s+goods|backmischung|lebkuchen|stollen|gugelhupf|"
            r"waffelteig|macaron\w*|meringue|baiser|donut\w*|berliner|krapfen|\bbacken\b)",
            re.IGNORECASE,
        ),
    ),
    (
        "dessert",
        re.compile(
            r"(?:dessert\w*|nachtisch|pudding|mousse|tiramisu|eiscreme|speiseeis|sorbet|parfait|panna\s+cotta|"
            r"creme\s+br[uû]l[eé]e|\bcr[eè]me\b|kompott|crumble|pralin\w*|konfekt|trüffel|süßspeise|grießbrei|milchreis|"
            r"rote\s+grütze|kaiserschmarrn|apfelmus|\bfudge\b|\btrifle\b|custard|gelato|ice\s+cream|cheesecake)",
            re.IGNORECASE,
        ),
    ),
    (
        "breakfast",
        re.compile(
            r"(?:frühstück\w*|porridge|müsli|granola|overnight\s+oats|pancake\w*|pfannkuchen|cr[eê]pe\w*|waffel\w*|"
            r"\bwaffles?\b|rührei|omelett\w*|french\s+toast|smoothie\s+bowl|chia[\s-]?pudding|\bbreakfast\b|\bbrunch\b|\boatmeal\b)",
            re.IGNORECASE,
        ),
    ),
    (
        "drink",
        re.compile(
            r"(?:smoothie\w*|milkshake\w*|milchshake\w*|cocktail\w*|mocktail\w*|limonade\w*|eistee\w*|iced\s+tea|punsch\b|glühwein|"
            r"bowle\b|\blassi\b|\bsaft\b|\bdrink\b|\bbeverage\b|\bgetränk\w*\b|schorle\b|\bespresso\b|\bcappuccino\b|\blatte\b|\bmatcha\b|\bchai\b|\bkakao\b)",
            re.IGNORECASE,
        ),
    ),
)

_BAKING_TITLE_EXCLUDES_RE = re.compile(
    r"(?:zwiebelkuchen|flammkuchen|kartoffelkuchen|gemüsekuchen|lauchkuchen|spinatkuchen|"
    r"fleischkäse|leberkäse|fischbrötchen|hamburgerbrötchen\s+mit\s+patty|brotzeit|brotsalat|brotsuppe|knoblauchbrot|"
    r"schinken[- ]?käse[- ]?toast|käse[- ]?toast)",
    re.IGNORECASE,
)

_SAVORY_BAKED_RE = re.compile(
    r"(?:herzhaft\w*|pikant\w*|käse[- ]?muffin|gemüse[- ]?muffin|zucchini[- ]?käse|spinat[- ]?feta|kräuterbrot|knoblauchbrötchen)",
    re.IGNORECASE,
)

_BAKING_INGREDIENT_HINTS: frozenset[str] = frozenset(
    {"backpulver", "hefe", "trockenhefe", "vanillezucker", "vanillinzucker", "baking powder", "baking soda", "yeast", "puderzucker"}
)

CATEGORY_CLASSIFIER_VERSION = "4"
DIET_CLASSIFIER_VERSION = "1"

# Tierische Zutatenmuster für verlässliche Vegetarisch-/Vegan-Erkennung aus Zutatenlisten.
_PLANT_SUBSTITUTE_PREFIX_RE = re.compile(
    r"\b(?:vegan\w*|vegetarisch\w*|veggi\w*|pflanzlich\w*|plant[\s-]?based|meatless|faux|"
    r"soja|tofu|seitan|tempeh|hafer|mandel|kokos|reis|lupin\w*|erbsen|kichererbsen|jackfruit|cashew|walnuss|sonnenblumen|dinkel|walnüsse)\b",
    re.IGNORECASE,
)
_PLANT_SAFE_TERM_RE = re.compile(
    r"\b(?:kokosmilch|kokosnussmilch|kokossahne|kokoscreme|kokosjoghurt|kokosöl|kokosfett|kokosbutter|"
    r"hafermilch|haferdrink|hafersahne|hafercuisine|hafer[\s-]?cuisine|"
    r"sojamilch|sojadrink|sojasahne|sojacuisine|soja[\s-]?cuisine|sojajoghurt|sojasauce|sojasoße|sojagranulat|sojahack|sojaschnitzel|"
    r"mandelmilch|mandeldrink|mandelsahne|mandelsplitter|mandelmus|"
    r"reismilch|reisdrink|cashewmilch|cashewsahne|dinkeldrink|erbsenmilch|"
    r"erdnussbutter|erdnussmus|kakaobutter|sheabutter|mandelbutter|haselnussbutter|apfelbutter|"
    r"margarine|fruchtfleisch|gemüsebrühe|gemüsefond|pilzbrühe|kräuterbrühe|vegetable\s+broth|vegetable\s+stock|"
    r"tofu|räuchertofu|seidentofu|naturtofu|seitan|tempeh|jackfruit|"
    r"coconut\s+milk|coconut\s+cream|oat\s+milk|soy\s+milk|almond\s+milk|rice\s+milk|peanut\s+butter|cocoa\s+butter|almond\s+butter|"
    r"vegan\w*\s+(?:butter|käse|sahne|milch|joghurt|frischkäse|quark|schmand|hack\w*|schnitzel|wurst|würstchen|speck|schinken|burger|fisch|hähnchen|gyros|döner|mayo\w*|ei)|"
    r"veggi\w*\s+(?:hack\w*|schnitzel|wurst|würstchen|speck|schinken|burger|fisch|hähnchen|gyros)|"
    r"vegetarisch\w*\s+(?:hack\w*|schnitzel|wurst|würstchen|speck|schinken|burger|fisch|hähnchen|gyros)|"
    r"hefeflocken|nutritional\s+yeast|kürbisfleisch|tomatenfleisch|melonenfleisch|paprikafleisch|avocadofleisch|orangenfleisch|muskatnuss)\b",
    re.IGNORECASE,
)
_MEAT_FISH_INGREDIENT_RE = re.compile(
    r"\b(?:fleisch|rind\w*|kalb\w*|schwein\w*|lamm\w*|hammel|ziegenfleisch|pferdefleisch|kaninchen|hase|reh\w*|hirsch\w*|wildschwein|wild\b|"
    r"hackfleisch|rinderhack|schweinehack|gemischtes\s+hack|tatar|mett\w*|filetsteak|rumpsteak|entrec[ôo]te|ribeye|steak|schnitzel|kotelett|gulasch|"
    r"braten|roulade\w*|geschnetzeltes|suppenfleisch|beinfleisch|tafelspitz|ochsenschwanz|markknochen|rinderfond|rinderbrühe|kalbsfond|kalbsbrühe|"
    r"schmalz|schweineschmalz|gänseschmalz|butterschmalz|speck|bauchspeck|pancetta|guanciale|bacon|schinken|kochschinken|rohschinken|parmaschinken|serrano|prosciutto|kasseler|eisbein|"
    r"wurst|würstchen|bratwurst|bockwurst|currywurst|wiener|frankfurter|mettwurst|salami|chorizo|sucuk|mortadella|leberwurst|blutwurst|weißwurst|fleischwurst|lyoner|leberkäse|fleischkäse|cabano\w*|bündnerfleisch|"
    r"leber|niere|herz|zunge|magen|kutteln|gelatine|aspik|schwarte|"
    r"hähnchen\w*|huhn|hühner\w*|geflügel|pute\w*|truthahn|ente\w*|gans|gänse\w*|wachtel|fasan|maishähnchen|brathähnchen|chicken|turkey|duck|goose|poultry|"
    r"beef|veal|pork|lamb|mutton|venison|rabbit|ham|pastrami|pepperoni|sausage\w*|hot\s+dog|mince|ground\s+beef|ground\s+pork|ground\s+turkey|beef\s+broth|beef\s+stock|chicken\s+broth|chicken\s+stock|bone\s+broth|lard|tallow|suet|gelatin|"
    r"fisch\w*|lachs\w*|forelle|thunfisch|kabeljau|dorsch|seelachs|pollack|zander|hecht|barsch|dorade|scholle|pangasius|tilapia|wels|hering|matjes|sardine\w*|sardelle\w*|anchovi\w*|makrele|heilbutt|karpfen|aal|saibling|rotbarsch|wolfsbarsch|schwertfisch|thunfischfilet|fischsauce|fischsoße|fischfond|worcestershiresauce|austernsoße|austernsauce|"
    r"garnele\w*|shrimp\w*|scampi|krebs\w*|krabbe\w*|hummer|languste|muschel\w*|miesmuschel\w*|vongole|jakobsmuschel\w*|auster\w*|tintenfisch|calamari|oktopus|pulpo|sepia|surimi|kaviar|fischstäbchen|"
    r"fish|salmon|trout|tuna|cod|haddock|halibut|mackerel|herring|sardine\w*|anchov\w*|sea\s+bass|snapper|prawns?|lobsters?|crabs?|mussels?|clams?|oysters?|scallops?|squid|octopus|seafood|fish\s+sauce|oyster\s+sauce)\b",
    re.IGNORECASE,
)
_DAIRY_EGG_HONEY_RE = re.compile(
    r"\b(?:milch|vollmilch|fettarme\s+milch|buttermilch|kondensmilch|milchpulver|molke|kefir|"
    r"sahne|schlagsahne|kochsahne|sauerrahm|schmand|cr[eè]me\s+fra[iî]che|cr[eè]me\s+l[eé]g[eè]re|mascarpone|ricotta|joghurt|naturjoghurt|skyr|quark|speisequark|frischkäse|doppelrahmfrischkäse|"
    r"butter|kräuterbutter|ghee|butterschmalz|"
    r"käse|parmesan|parmigiano|pecorino|grana\s+padano|mozzarella|burrata|feta|schafskäse|ziegenkäse|camembert|brie|gouda|emmetaler|emmentaler|bergkäse|gruy[eè]re|cheddar|edamer|tilsiter|raclette|fondue|gorgonzola|roquefort|blausschimmelkäse|halloumi|paneer|hüttenkäse|körniger\s+frischkäse|schmelzkäse|reibekäse|streukäse|cheesecake|"
    r"ei|eier|eigelb|eiweiß|eiklar|vollei|hühnerei\w*|wachtelei\w*|spiegelei|rührei|mayonnaise|aioli|remoulade|hollandaise|"
    r"honig|bienenwachs|propolis|"
    r"milk|cream|heavy\s+cream|sour\s+cream|whipping\s+cream|half\s+and\s+half|yogurt|yoghurt|buttermilk|whey|cheese|parmesan|mozzarella|feta|cheddar|ricotta|mascarpone|cream\s+cheese|cottage\s+cheese|eggs?|egg\s+yolks?|egg\s+whites?|mayo|mayonnaise|honey)\b",
    re.IGNORECASE,
)
_EXPLICIT_NON_VEG_TITLE_RE = re.compile(
    r"\b(?:lachs\w*|thunfisch|forelle|kabeljau|seelachs|garnele\w*|shrimp\w*|scampi|muschel\w*|fisch\w*|hering|sardelle\w*|"
    r"hähnchen\w*|hühner\w*|huhn|pute\w*|ente\w*|gans|schwein\w*|rind\w*|kalb\w*|lamm\w*|hackfleisch|bolognese|speck|bacon|schinken|salami|wurst|würstchen|bratwurst|currywurst|kasseler|schnitzel|gulasch|steak|roulade\w*|leberkäse|fleischkäse|fleisch)\b",
    re.IGNORECASE,
)
_EXPLICIT_VEGAN_TITLE_RE = re.compile(r"\bvegan\w*\b", re.IGNORECASE)
_EXPLICIT_VEGETARIAN_TITLE_RE = re.compile(r"\b(?:vegetarisch\w*|veggie|vegetarian)\b", re.IGNORECASE)

_CATALOG_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS recipes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_name TEXT NOT NULL DEFAULT 'seed',
    source_url TEXT NOT NULL DEFAULT '',
    source_domain TEXT NOT NULL DEFAULT '',
    language TEXT NOT NULL DEFAULT 'de',
    content_hash TEXT NOT NULL UNIQUE,
    cluster_key TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    normalized_title TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    short_instructions TEXT NOT NULL DEFAULT '',
    ingredients_json TEXT NOT NULL DEFAULT '[]',
    core_ingredients_json TEXT NOT NULL DEFAULT '[]',
    steps_json TEXT NOT NULL DEFAULT '[]',
    variant_tags_json TEXT NOT NULL DEFAULT '[]',
    technique_tags_json TEXT NOT NULL DEFAULT '[]',
    meal_types_json TEXT NOT NULL DEFAULT '[]',
    diet_tags_json TEXT NOT NULL DEFAULT '[]',
    allergens_json TEXT NOT NULL DEFAULT '[]',
    equipment_json TEXT NOT NULL DEFAULT '[]',
    season_tags_json TEXT NOT NULL DEFAULT '[]',
    nutrition_json TEXT NOT NULL DEFAULT '{}',
    cuisine TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'cooking',
    difficulty TEXT NOT NULL DEFAULT 'einfach',
    prep_minutes INTEGER NOT NULL DEFAULT 0,
    cook_minutes INTEGER NOT NULL DEFAULT 0,
    total_minutes INTEGER NOT NULL DEFAULT 0,
    servings INTEGER NOT NULL DEFAULT 2,
    estimated_cost_tier TEXT NOT NULL DEFAULT 'normal',
    rating REAL NOT NULL DEFAULT 0.0,
    rating_count INTEGER NOT NULL DEFAULT 0,
    requires_multi_day_prep INTEGER NOT NULL DEFAULT 0,
    prep_lead_days INTEGER NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    quality_score REAL NOT NULL DEFAULT 0.0,
    is_canonical INTEGER NOT NULL DEFAULT 1,
    imported_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

CREATE INDEX IF NOT EXISTS idx_recipes_cluster_key ON recipes(cluster_key);
CREATE INDEX IF NOT EXISTS idx_recipes_canonical_score ON recipes(is_canonical, quality_score DESC);
CREATE INDEX IF NOT EXISTS idx_recipes_source ON recipes(source_name);
CREATE INDEX IF NOT EXISTS idx_recipes_total_minutes ON recipes(total_minutes);
CREATE INDEX IF NOT EXISTS idx_recipes_language ON recipes(language);

CREATE TABLE IF NOT EXISTS recipe_ingredients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recipe_id INTEGER NOT NULL,
    normalized_name TEXT NOT NULL,
    raw_name TEXT NOT NULL DEFAULT '',
    amount TEXT NOT NULL DEFAULT '',
    unit TEXT NOT NULL DEFAULT '',
    is_staple INTEGER NOT NULL DEFAULT 0,
    is_optional INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_rec_ing_norm ON recipe_ingredients(normalized_name, recipe_id);
CREATE INDEX IF NOT EXISTS idx_rec_ing_recipe ON recipe_ingredients(recipe_id);

CREATE VIRTUAL TABLE IF NOT EXISTS recipes_fts USING fts5(
    title,
    summary,
    core_ingredients_text,
    cuisine,
    variant_tags_text,
    source_domain,
    content='',
    tokenize='unicode61'
);

CREATE TABLE IF NOT EXISTS import_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_name TEXT NOT NULL,
    file_path TEXT NOT NULL DEFAULT '',
    imported_count INTEGER NOT NULL DEFAULT 0,
    duplicate_skipped_count INTEGER NOT NULL DEFAULT 0,
    cluster_count INTEGER NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    imported_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

CREATE TABLE IF NOT EXISTS catalog_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""


def _resolve_db_path(db_path: str | Path | None = None) -> Path:
    return Path(db_path).expanduser().resolve() if db_path else config.RECIPE_CATALOG_DB_PATH.resolve()


@contextmanager
def get_catalog_connection(db_path: str | Path | None = None) -> Iterator[sqlite3.Connection]:
    path = _resolve_db_path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=20.0)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA synchronous=NORMAL")
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _migrate_recipe_catalog_schema(conn: sqlite3.Connection) -> None:
    """Ergänzt neue Spalten auf bestehenden Datenbanken verlustfrei und reklassifiziert bei Regel-Updates."""
    conn.execute(
        "CREATE TABLE IF NOT EXISTS catalog_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)"
    )
    cols = {str(r["name"]) for r in conn.execute("PRAGMA table_info(recipes)").fetchall()}
    added_category = False
    if "category" not in cols:
        conn.execute("ALTER TABLE recipes ADD COLUMN category TEXT NOT NULL DEFAULT 'cooking'")
        added_category = True

    meta_row = conn.execute(
        "SELECT value FROM catalog_meta WHERE key = 'category_classifier_version'"
    ).fetchone()
    current_version = str(meta_row["value"]) if meta_row else ""

    if added_category or current_version != CATEGORY_CLASSIFIER_VERSION:
        rows = conn.execute(
            "SELECT id, title, source_url, core_ingredients_json, meal_types_json, variant_tags_json, category FROM recipes"
        ).fetchall()
        updates: list[tuple[str, int]] = []
        for r in rows:
            try:
                core_ings = json.loads(r["core_ingredients_json"] or "[]")
            except json.JSONDecodeError:
                core_ings = []
            try:
                meal_types = json.loads(r["meal_types_json"] or "[]")
            except json.JSONDecodeError:
                meal_types = []
            try:
                variant_tags = json.loads(r["variant_tags_json"] or "[]")
            except json.JSONDecodeError:
                variant_tags = []
            existing_cat = str(r["category"] or "")
            cat = classify_recipe_category(
                str(r["title"] or ""),
                source_url=str(r["source_url"] or ""),
                core_ingredients=core_ings,
                tags=meal_types + variant_tags,
                explicit_category="",
            )
            if cat != existing_cat:
                updates.append((cat, int(r["id"])))
        if updates:
            conn.executemany("UPDATE recipes SET category = ? WHERE id = ?", updates)
        conn.execute(
            "INSERT OR REPLACE INTO catalog_meta (key, value) VALUES ('category_classifier_version', ?)",
            (CATEGORY_CLASSIFIER_VERSION,),
        )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_recipes_category ON recipes(category)")

    diet_meta_row = conn.execute(
        "SELECT value FROM catalog_meta WHERE key = 'diet_classifier_version'"
    ).fetchone()
    current_diet_version = str(diet_meta_row["value"]) if diet_meta_row else ""
    if current_diet_version != DIET_CLASSIFIER_VERSION:
        diet_rows = conn.execute(
            "SELECT id, title, ingredients_json, diet_tags_json, variant_tags_json FROM recipes"
        ).fetchall()
        diet_updates: list[tuple[str, str, int]] = []
        for r in diet_rows:
            try:
                ings = json.loads(r["ingredients_json"] or "[]")
            except json.JSONDecodeError:
                ings = []
            try:
                existing_diet = json.loads(r["diet_tags_json"] or "[]")
            except json.JSONDecodeError:
                existing_diet = []
            try:
                existing_variant = json.loads(r["variant_tags_json"] or "[]")
            except json.JSONDecodeError:
                existing_variant = []
            inferred_diet = infer_diet_tags(
                str(r["title"] or ""),
                ings if isinstance(ings, list) else [],
                existing_diet if isinstance(existing_diet, list) else [],
            )
            new_variant = list(existing_variant) if isinstance(existing_variant, list) else []
            if any(t.lower() == "vegan" for t in inferred_diet):
                if "vegan" not in new_variant:
                    new_variant.append("vegan")
                if "vegetarisch" in new_variant:
                    new_variant.remove("vegetarisch")
            elif any(t.lower().startswith("vegetar") for t in inferred_diet):
                if "vegetarisch" not in new_variant and "vegan" not in new_variant:
                    new_variant.append("vegetarisch")
            new_variant_sorted = sorted(set(str(v) for v in new_variant if str(v).strip()))
            new_diet_json = json.dumps(inferred_diet, ensure_ascii=False)
            new_variant_json = json.dumps(new_variant_sorted, ensure_ascii=False)
            if new_diet_json != (r["diet_tags_json"] or "[]") or new_variant_json != (r["variant_tags_json"] or "[]"):
                diet_updates.append((new_diet_json, new_variant_json, int(r["id"])))
        if diet_updates:
            conn.executemany(
                "UPDATE recipes SET diet_tags_json = ?, variant_tags_json = ? WHERE id = ?",
                diet_updates,
            )
        conn.execute(
            "INSERT OR REPLACE INTO catalog_meta (key, value) VALUES ('diet_classifier_version', ?)",
            (DIET_CLASSIFIER_VERSION,),
        )


def init_recipe_catalog_db(db_path: str | Path | None = None) -> Path:
    path = _resolve_db_path(db_path)
    with get_catalog_connection(path) as conn:
        conn.executescript(_CATALOG_SCHEMA_SQL)
        _migrate_recipe_catalog_schema(conn)
    return path


def normalize_dish_title(title: str) -> str:
    """Normalisiert Rezepttitel für Dubletten-Erkennung (ohne Füllwörter/Satzzeichen)."""
    low = _PUNCT_RE.sub(" ", str(title or "").strip().lower())
    tokens = [t for t in _WS_RE.split(low) if t and t not in _TITLE_FILLER_WORDS]
    return " ".join(tokens) if tokens else _WS_RE.sub(" ", low).strip()


def normalize_ingredient_name(raw_name: str) -> str:
    """Normalisiert einen Zutatennamen auf seinen Kernbegriff."""
    text = str(raw_name or "").strip().lower()
    # Klammerhinweise wie (Dose), (optional), (geschält) entfernen
    text = re.sub(r"\([^)]*\)", " ", text)
    # Typische Vorbereitungszusätze kappen
    text = re.sub(r",.*$", "", text)
    text = re.sub(
        r"\b(?:frisch\w*|getrocknet\w*|tiefgekühlt\w*|tk|bio|fein\w*|grob\w*|klein\w*|groß\w*|mittelgroß\w*|reif\w*|gewürfelt\w*|geschnitten\w*|gerieben\w*|gehackt\w*|geschält\w*|optional|evtl\.?|nach\s+bedarf|dose|dosen|glas|becher|packung)\b",
        " ",
        text,
    )
    text = _NON_ALNUM_RE.sub(" ", text)
    return _WS_RE.sub(" ", text).strip()


def parse_ingredient_line(raw: Any) -> dict[str, Any]:
    """Zerlegt eine Zutat (String oder Dict) in eine strukturierte Form."""
    if isinstance(raw, dict):
        name = str(raw.get("name") or raw.get("ingredient") or "").strip()
        amount = str(raw.get("amount") or raw.get("quantity") or "").strip()
        unit = str(raw.get("unit") or "").strip()
        optional = bool(raw.get("optional") or str(raw.get("status") or "").startswith("optional"))
        raw_text = f"{amount} {unit} {name}".strip() if (amount or unit) else name
    else:
        raw_text = str(raw or "").strip()
        optional = bool(re.search(r"\b(?:optional|evtl\.?|nach\s+belieben|nach\s+wunsch)\b", raw_text, re.IGNORECASE))
        m = _INGREDIENT_PARSE_RE.match(raw_text)
        if m:
            amount = m.group("qty").strip()
            unit = (m.group("unit") or "").strip().rstrip(".")
            name = m.group("name").strip()
        else:
            amount = ""
            unit = ""
            name = raw_text

    norm = normalize_ingredient_name(name)
    is_staple = norm in _STAPLE_IGNORE_WORDS or any(norm == s for s in _STAPLE_IGNORE_WORDS)
    return {
        "name": name or raw_text,
        "normalizedName": norm,
        "amount": amount,
        "unit": unit,
        "raw": raw_text,
        "optional": optional,
        "isStaple": is_staple,
    }


def extract_core_ingredients(structured_ingredients: list[dict[str, Any]]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for ing in structured_ingredients:
        norm = str(ing.get("normalizedName") or "").strip()
        if not norm or ing.get("isStaple") or ing.get("optional"):
            continue
        if norm not in seen:
            seen.add(norm)
            out.append(norm)
    return sorted(out)


def _strip_plant_safe_terms(text: str) -> str:
    return _PLANT_SAFE_TERM_RE.sub(" ", str(text or ""))


def infer_diet_tags(
    title: str,
    structured_ingredients: list[dict[str, Any]] | None = None,
    explicit_diet_tags: list[str] | None = None,
) -> list[str]:
    """Leitet Vegetarisch/Vegan aus Zutaten & Titel ab und bewahrt explizite Hersteller-/Quell-Tags."""
    base_tags = [str(t).strip() for t in (explicit_diet_tags or []) if str(t).strip()]
    low_set = {t.lower() for t in base_tags}
    title_str = str(title or "").strip()

    has_explicit_vegan = any("vegan" in t for t in low_set) or bool(_EXPLICIT_VEGAN_TITLE_RE.search(title_str))
    has_explicit_veg = any(t.startswith("vegetar") or t == "veggie" or t == "vegetarian" for t in low_set) or bool(
        _EXPLICIT_VEGETARIAN_TITLE_RE.search(title_str)
    )

    if has_explicit_vegan:
        if not any("vegan" in t for t in low_set):
            base_tags.append("Vegan")
        if not any(t.startswith("vegetar") for t in low_set):
            base_tags.append("Vegetarisch")
        return base_tags

    if has_explicit_veg:
        if not any(t.startswith("vegetar") for t in low_set):
            base_tags.append("Vegetarisch")
        return base_tags

    # Titel-Guard: wenn explizit Fleisch/Fisch im Titel steht, nie fälschlich als vegetarisch einstufen
    # (außer bei pflanzlichen Varianten wie oben schon abgefangen).
    stripped_title = _strip_plant_safe_terms(title_str)
    if _EXPLICIT_NON_VEG_TITLE_RE.search(stripped_title) and not _PLANT_SUBSTITUTE_PREFIX_RE.search(title_str):
        return base_tags

    ings = structured_ingredients or []
    if not ings:
        return base_tags

    has_meat_or_fish = False
    has_dairy_egg_honey = False
    checked_count = 0

    for ing in ings:
        if isinstance(ing, dict):
            raw_text = " ".join(
                str(ing.get(k) or "") for k in ("name", "normalizedName", "raw")
            ).strip()
        else:
            raw_text = str(ing or "").strip()
        if not raw_text:
            continue
        checked_count += 1
        cleaned = _strip_plant_safe_terms(raw_text)
        # Nur echte zusammengesetzte Ersatz-Bezeichnungen wie "Veggie-Hack" oder "Soja-Sahne" entfernen,
        # nicht aber gemischte Zeilen wie "Tofu und Hähnchen" oder "Sojasauce oder Fischsauce".
        cleaned = re.sub(
            r"\b(?:vegan\w*|vegetarisch\w*|veggi\w*|pflanzlich\w*|plant[\s-]?based|meatless|soja|tofu|seitan|tempeh|hafer|mandel|kokos|lupin\w*|erbsen|jackfruit|cashew)[\s-]+(?:hack\w*|schnitzel|wurst|würstchen|speck|schinken|burger|fisch|hähnchen|gyros|döner|käse|sahne|milch|joghurt|butter|frischkäse|creme|cuisine|drink)\b",
            " ",
            cleaned,
            flags=re.IGNORECASE,
        )
        if _MEAT_FISH_INGREDIENT_RE.search(cleaned):
            has_meat_or_fish = True
            break
        if _DAIRY_EGG_HONEY_RE.search(cleaned):
            has_dairy_egg_honey = True

    if checked_count == 0 or has_meat_or_fish:
        return base_tags

    if not any(t.startswith("vegetar") for t in low_set):
        base_tags.append("Vegetarisch")
    if not has_dairy_egg_honey and not _DAIRY_EGG_HONEY_RE.search(stripped_title):
        if not any("vegan" in t for t in low_set):
            base_tags.append("Vegan")
    return base_tags


def extract_variant_tags(title: str, diet_tags: list[str] | None = None, tags: list[str] | None = None) -> list[str]:
    blob = " ".join([str(title or "")] + [str(t) for t in (diet_tags or [])] + [str(t) for t in (tags or [])])
    found = [tag for tag, pat in _VARIANT_PATTERNS if pat.search(blob)]
    # Wenn vegan gesetzt ist, vegetarisch nicht doppelt als eigenes Unterscheidungsmerkmal führen
    if "vegan" in found and "vegetarisch" in found:
        found.remove("vegetarisch")
    return sorted(found)


def detect_techniques(steps: list[str]) -> list[str]:
    blob = " ".join(str(s or "") for s in steps)
    return sorted(tag for tag, pat in _TECHNIQUE_PATTERNS if pat.search(blob))


def classify_recipe_category(
    title: str,
    *,
    source_url: str = "",
    core_ingredients: list[str] | None = None,
    tags: list[str] | None = None,
    explicit_category: str = "",
) -> str:
    """Klassifiziert ein Rezept in cooking/baking/bread/dessert/breakfast/drink."""
    exp = str(explicit_category or "").strip().lower()
    title_str = str(title or "").strip()
    tag_blob = " ".join(str(t or "") for t in (tags or []))
    url_low = str(source_url or "").lower()

    # Herzhafte Ausnahmen wie Zwiebelkuchen/Flammkuchen bleiben Kochen (nie Süßspeise/Dessert).
    if _BAKING_TITLE_EXCLUDES_RE.search(title_str):
        return "cooking"

    # Herzhafte Muffins/Backwaren (z. B. Zucchini-Käse-Muffins) gehören zu Backen, nie zu Dessert.
    if _SAVORY_BAKED_RE.search(title_str):
        if re.search(r"(?:brot|brötchen|baguette|ciabatta|focaccia)", title_str, re.IGNORECASE):
            return "bread"
        if re.search(r"(?:muffin|tarte|quiche|gebäck|scone|stange|blätterteig|schnecke)", title_str, re.IGNORECASE):
            return "baking"
        return "cooking"

    title_and_tags = f"{title_str} {tag_blob}"
    for cat, pat in _CATEGORY_PATTERNS:
        if pat.search(title_str):
            return cat

    if exp in VALID_RECIPE_CATEGORIES and exp != "cooking":
        return exp

    if any(host in url_low for host in ("marcelpaa.com", "hefe-und-mehr.de", "ploetzblog.de")):
        return "bread"
    if any(host in url_low for host in ("einfachbacken.de", "backenmachtgluecklich.de")):
        return "baking"

    for cat, pat in _CATEGORY_PATTERNS:
        if pat.search(title_and_tags):
            return cat

    ing_set = {str(i).lower() for i in (core_ingredients or [])}
    if ing_set & _BAKING_INGREDIENT_HINTS and any(
        w in ing_set for w in ("mehl", "weizenmehl", "dinkelmehl", "roggenmehl", "flour", "all purpose flour")
    ):
        if any(w in title_str.lower() for w in ("brot", "brötchen", "bread", "bun", "teig", "dough", "pizza")):
            return "bread"
        return "baking"
    return "cooking"


def clean_steps(raw_steps: Any) -> list[str]:
    items: list[str] = []
    if isinstance(raw_steps, list):
        for s in raw_steps:
            if isinstance(s, dict):
                txt = str(s.get("text") or s.get("name") or "").strip()
            else:
                txt = str(s or "").strip()
            txt = _LEADING_STEP_NUM_RE.sub("", txt).strip()
            if txt:
                items.append(txt)
    elif isinstance(raw_steps, str):
        # Nach Zeilenumbruch oder doppeltem Punkt/Absatz trennen
        chunks = re.split(r"\n+|(?<=[.!?])\s+(?=[A-ZÄÖÜ])", raw_steps.strip())
        for chunk in chunks:
            txt = _LEADING_STEP_NUM_RE.sub("", chunk).strip()
            if len(txt) >= 8:
                items.append(txt)
    return items


def build_short_instructions(steps: list[str], *, max_chars: int = 240) -> str:
    """Erstellt eine kompakte 1-2-Satz-Kurzbeschreibung für Area-2-Wochenplankarten."""
    if not steps:
        return ""
    joined = " ".join(s.rstrip(".") + "." for s in steps[:2])
    if len(joined) <= max_chars:
        return joined
    return joined[: max_chars - 1].rsplit(" ", 1)[0].rstrip(",;:") + "…"


def build_cluster_key(title: str, variant_tags: list[str], category: str = "cooking") -> str:
    norm_title = normalize_dish_title(title)
    key_tokens = norm_title.split()[:4]
    base = "-".join(sorted(key_tokens)) if key_tokens else "unbenannt"
    # Nur ernährungs-/formprägende Varianten trennen Cluster (z. B. vegan vs klassisch, Suppe vs Pfanne, Backen vs Kochen)
    sig_variants = [v for v in variant_tags if v in ("vegan", "vegetarisch", "low-carb", "glutenfrei", "suppe", "salat", "ofen")]
    if category and category != "cooking":
        sig_variants.append(category)
    return f"{base}::{'+'.join(sorted(set(sig_variants)))}" if sig_variants else base


def compute_content_hash(title: str, core_ingredients: list[str], source_url: str, steps: list[str]) -> str:
    clean_url = (source_url or "").strip().lower()
    if clean_url and _looks_like_direct_recipe_url(clean_url):
        basis = f"url:{clean_url}"
    else:
        step_prefix = " ".join(steps[:2])[:180].lower()
        basis = f"dish:{normalize_dish_title(title)}|ing:{','.join(sorted(core_ingredients))}|st:{step_prefix}"
    return hashlib.sha256(basis.encode("utf-8")).hexdigest()[:32]


def score_recipe_quality(
    *,
    structured_ingredients: list[dict[str, Any]],
    steps: list[str],
    technique_tags: list[str],
    source_url: str,
    total_minutes: int,
    rating: float,
    rating_count: int,
    language: str,
) -> float:
    """Berechnet einen deterministischen Qualitäts-Score (0–100) zur Gewinner-Wahl im Cluster."""
    score = 0.0
    # 1. Strukturierte Mengenangaben (bis 30 P.)
    non_empty = [i for i in structured_ingredients if i.get("normalizedName")]
    if non_empty:
        quantified = sum(
            1
            for i in non_empty
            if i.get("amount")
            and not any(m in str(i.get("raw") or "").lower() for m in _VAGUE_AMOUNT_MARKERS)
        )
        score += 30.0 * (quantified / len(non_empty))

    # 2. Zubereitungs- & Technik-Tiefe (bis 35 P.)
    step_count = len(steps)
    total_chars = sum(len(s) for s in steps)
    if step_count >= 4 and total_chars >= 260:
        score += 20.0
    elif step_count >= 3 and total_chars >= 140:
        score += 14.0
    elif step_count >= 2:
        score += 8.0
    elif step_count == 1 and total_chars >= 60:
        score += 4.0
    score += min(15.0, len(technique_tags) * 3.0)

    # 3. Vollständige Metadaten & echte Einzelrezept-Quelle (bis 20 P.)
    if source_url and _looks_like_direct_recipe_url(source_url):
        score += 8.0
    if 0 < total_minutes <= 240:
        score += 5.0
    if language == "de":
        score += 7.0

    # 4. Community-Bewertung falls vorhanden (bis 15 P.)
    if rating > 0:
        confidence = min(1.0, (rating_count or 10) / 50.0)
        score += min(15.0, (rating / 5.0) * 15.0 * (0.4 + 0.6 * confidence))

    return round(min(100.0, max(0.0, score)), 2)


def _jaccard(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    inter = len(a & b)
    if inter == 0:
        return 0.0
    return inter / len(a | b)


def _safe_direct_url(raw_url: str | None) -> str:
    cleaned = str(raw_url or "").strip()
    if not cleaned:
        return ""
    return cleaned if _looks_like_direct_recipe_url(cleaned) else ""


def _estimate_cost_tier(core_ingredients: list[str], diet_tags: list[str]) -> str:
    blob = " ".join(core_ingredients + [t.lower() for t in diet_tags])
    if any(w in blob for w in ("lachs", "rinderfilet", "steak", "garnelen", "shrimp", "lamm", "safran", "trüffel", "parmesan")):
        return "gehoben"
    if any(w in blob for w in ("kartoffel", "linsen", "nudeln", "spaghetti", "reis", "hafer", "kichererbsen", "bohnen", "budget", "sparsam")):
        return "budget"
    return "normal"


def normalize_recipe_record(raw: dict[str, Any], *, default_source: str = "manual") -> dict[str, Any] | None:
    """Validiert und normalisiert einen Roh-Rezeptdatensatz für den SQLite-Katalog."""
    title = _WS_RE.sub(" ", str(raw.get("title") or "").strip())
    if len(title) < 3:
        return None
    structured_ings = [parse_ingredient_line(x) for x in (raw.get("ingredients") or [])]
    structured_ings = [x for x in structured_ings if x.get("name")]
    steps = clean_steps(raw.get("steps") or raw.get("instructions") or [])
    if not structured_ings or not steps:
        return None

    source_url = _safe_direct_url(raw.get("source_url") or raw.get("sourceUrl"))
    source_domain = extract_domain(source_url) if source_url else ""
    language = str(raw.get("language") or "de").strip().lower()[:5] or "de"
    core_ings = extract_core_ingredients(structured_ings)
    raw_diet_tags = [str(x).strip() for x in (raw.get("diet_tags") or raw.get("dietTags") or []) if str(x).strip()]
    diet_tags = infer_diet_tags(title, structured_ings, raw_diet_tags)
    extra_tags = [str(x).strip() for x in (raw.get("tags") or []) if str(x).strip()]
    variant_tags = extract_variant_tags(title, diet_tags=diet_tags, tags=extra_tags)
    technique_tags = detect_techniques(steps)

    prep_min = max(0, int(raw.get("prep_minutes") or raw.get("prepMinutes") or 0))
    cook_min = max(0, int(raw.get("cook_minutes") or raw.get("cookMinutes") or 0))
    total_min = max(0, int(raw.get("total_minutes") or raw.get("totalMinutes") or (prep_min + cook_min)))
    servings = max(1, min(24, int(raw.get("servings") or 2)))
    rating = max(0.0, min(5.0, float(raw.get("rating") or 0.0)))
    rating_count = max(0, int(raw.get("rating_count") or raw.get("ratingCount") or 0))

    summary = _WS_RE.sub(" ", str(raw.get("summary") or "").strip())
    if not summary:
        summary = build_short_instructions(steps, max_chars=180)
    short_instructions = build_short_instructions(steps)

    meal_types = [str(x).strip().lower() for x in (raw.get("meal_types") or raw.get("mealTypes") or []) if str(x).strip()]
    category = classify_recipe_category(
        title,
        source_url=source_url,
        core_ingredients=core_ings,
        tags=extra_tags + meal_types + diet_tags,
        explicit_category=str(raw.get("category") or ""),
    )

    cluster_key = build_cluster_key(title, variant_tags, category)
    content_hash = compute_content_hash(title, core_ings, source_url, steps)
    quality = score_recipe_quality(
        structured_ingredients=structured_ings,
        steps=steps,
        technique_tags=technique_tags,
        source_url=source_url,
        total_minutes=total_min,
        rating=rating,
        rating_count=rating_count,
        language=language,
    )

    full_text_blob = f"{title} {summary} {' '.join(steps)}"
    multi_day = 1 if (raw.get("requires_multi_day_prep") or _MULTI_DAY_RE.search(full_text_blob)) else 0
    prep_lead_days = max(0, int(raw.get("prep_lead_days") or (1 if multi_day else 0)))

    return {
        "source_name": str(raw.get("source_name") or raw.get("sourceName") or default_source).strip().lower()[:64],
        "source_url": source_url,
        "source_domain": source_domain,
        "language": language,
        "content_hash": content_hash,
        "cluster_key": cluster_key,
        "title": title[:200],
        "normalized_title": normalize_dish_title(title),
        "summary": summary[:400],
        "short_instructions": short_instructions[:300],
        "ingredients": structured_ings,
        "core_ingredients": core_ings,
        "steps": steps,
        "variant_tags": variant_tags,
        "technique_tags": technique_tags,
        "meal_types": meal_types,
        "diet_tags": diet_tags,
        "allergens": [str(x).strip().lower() for x in (raw.get("allergens") or []) if str(x).strip()],
        "equipment": [str(x).strip() for x in (raw.get("equipment") or raw.get("requiredEquipment") or []) if str(x).strip()],
        "season_tags": [str(x).strip().lower() for x in (raw.get("season_tags") or []) if str(x).strip()],
        "nutrition": raw.get("nutrition") if isinstance(raw.get("nutrition"), dict) else {},
        "cuisine": str(raw.get("cuisine") or "").strip()[:80],
        "category": category,
        "difficulty": str(raw.get("difficulty") or "einfach").strip()[:32],
        "prep_minutes": prep_min,
        "cook_minutes": cook_min,
        "total_minutes": total_min,
        "servings": servings,
        "estimated_cost_tier": str(raw.get("estimated_cost_tier") or _estimate_cost_tier(core_ings, diet_tags)),
        "rating": rating,
        "rating_count": rating_count,
        "requires_multi_day_prep": multi_day,
        "prep_lead_days": prep_lead_days,
        "notes": str(raw.get("notes") or "").strip()[:600],
        "quality_score": quality,
    }


def _sync_fts_row(conn: sqlite3.Connection, recipe_id: int, rec: dict[str, Any]) -> None:
    conn.execute("DELETE FROM recipes_fts WHERE rowid = ?", (recipe_id,))
    conn.execute(
        """
        INSERT INTO recipes_fts (rowid, title, summary, core_ingredients_text, cuisine, variant_tags_text, source_domain)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            recipe_id,
            rec["title"],
            rec["summary"],
            " ".join(rec["core_ingredients"]),
            rec["cuisine"],
            " ".join(rec["variant_tags"]),
            rec["source_domain"],
        ),
    )


def upsert_recipes_bulk(
    raw_recipes: Iterable[dict[str, Any]],
    *,
    source_name: str = "manual",
    file_path: str = "",
    db_path: str | Path | None = None,
    recompute_clusters: bool = True,
    notes: str = "",
) -> dict[str, Any]:
    """Importiert beliebig viele normalisierte Rezepte idempotent in recipes_catalog.db."""
    init_recipe_catalog_db(db_path)
    now = datetime.now(UTC).isoformat()
    imported = 0
    skipped = 0

    with get_catalog_connection(db_path) as conn:
        for raw in raw_recipes:
            rec = normalize_recipe_record(raw, default_source=source_name)
            if rec is None:
                skipped += 1
                continue
            existing = conn.execute(
                "SELECT id, quality_score FROM recipes WHERE content_hash = ?",
                (rec["content_hash"],),
            ).fetchone()
            if existing:
                # Nur überschreiben, wenn die neue Version einen höheren Qualitäts-Score liefert
                if rec["quality_score"] <= float(existing["quality_score"]):
                    skipped += 1
                    continue
                recipe_id = int(existing["id"])
                conn.execute(
                    """
                    UPDATE recipes SET
                        source_name = ?, source_url = ?, source_domain = ?, language = ?,
                        cluster_key = ?, title = ?, normalized_title = ?, summary = ?,
                        short_instructions = ?, ingredients_json = ?, core_ingredients_json = ?,
                        steps_json = ?, variant_tags_json = ?, technique_tags_json = ?,
                        meal_types_json = ?, diet_tags_json = ?, allergens_json = ?,
                        equipment_json = ?, season_tags_json = ?, nutrition_json = ?,
                        cuisine = ?, category = ?, difficulty = ?, prep_minutes = ?, cook_minutes = ?,
                        total_minutes = ?, servings = ?, estimated_cost_tier = ?,
                        rating = ?, rating_count = ?, requires_multi_day_prep = ?,
                        prep_lead_days = ?, notes = ?, quality_score = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        rec["source_name"], rec["source_url"], rec["source_domain"], rec["language"],
                        rec["cluster_key"], rec["title"], rec["normalized_title"], rec["summary"],
                        rec["short_instructions"], json.dumps(rec["ingredients"], ensure_ascii=False),
                        json.dumps(rec["core_ingredients"], ensure_ascii=False),
                        json.dumps(rec["steps"], ensure_ascii=False),
                        json.dumps(rec["variant_tags"], ensure_ascii=False),
                        json.dumps(rec["technique_tags"], ensure_ascii=False),
                        json.dumps(rec["meal_types"], ensure_ascii=False),
                        json.dumps(rec["diet_tags"], ensure_ascii=False),
                        json.dumps(rec["allergens"], ensure_ascii=False),
                        json.dumps(rec["equipment"], ensure_ascii=False),
                        json.dumps(rec["season_tags"], ensure_ascii=False),
                        json.dumps(rec["nutrition"], ensure_ascii=False),
                        rec["cuisine"], rec["category"], rec["difficulty"], rec["prep_minutes"], rec["cook_minutes"],
                        rec["total_minutes"], rec["servings"], rec["estimated_cost_tier"],
                        rec["rating"], rec["rating_count"], rec["requires_multi_day_prep"],
                        rec["prep_lead_days"], rec["notes"], rec["quality_score"], now, recipe_id,
                    ),
                )
                conn.execute("DELETE FROM recipe_ingredients WHERE recipe_id = ?", (recipe_id,))
            else:
                cur = conn.execute(
                    """
                    INSERT INTO recipes (
                        source_name, source_url, source_domain, language, content_hash,
                        cluster_key, title, normalized_title, summary, short_instructions,
                        ingredients_json, core_ingredients_json, steps_json, variant_tags_json,
                        technique_tags_json, meal_types_json, diet_tags_json, allergens_json,
                        equipment_json, season_tags_json, nutrition_json, cuisine, category, difficulty,
                        prep_minutes, cook_minutes, total_minutes, servings, estimated_cost_tier,
                        rating, rating_count, requires_multi_day_prep, prep_lead_days, notes,
                        quality_score, imported_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        rec["source_name"], rec["source_url"], rec["source_domain"], rec["language"],
                        rec["content_hash"], rec["cluster_key"], rec["title"], rec["normalized_title"],
                        rec["summary"], rec["short_instructions"],
                        json.dumps(rec["ingredients"], ensure_ascii=False),
                        json.dumps(rec["core_ingredients"], ensure_ascii=False),
                        json.dumps(rec["steps"], ensure_ascii=False),
                        json.dumps(rec["variant_tags"], ensure_ascii=False),
                        json.dumps(rec["technique_tags"], ensure_ascii=False),
                        json.dumps(rec["meal_types"], ensure_ascii=False),
                        json.dumps(rec["diet_tags"], ensure_ascii=False),
                        json.dumps(rec["allergens"], ensure_ascii=False),
                        json.dumps(rec["equipment"], ensure_ascii=False),
                        json.dumps(rec["season_tags"], ensure_ascii=False),
                        json.dumps(rec["nutrition"], ensure_ascii=False),
                        rec["cuisine"], rec["category"], rec["difficulty"], rec["prep_minutes"], rec["cook_minutes"],
                        rec["total_minutes"], rec["servings"], rec["estimated_cost_tier"],
                        rec["rating"], rec["rating_count"], rec["requires_multi_day_prep"],
                        rec["prep_lead_days"], rec["notes"], rec["quality_score"], now, now,
                    ),
                )
                recipe_id = int(cur.lastrowid)

            conn.executemany(
                """
                INSERT INTO recipe_ingredients (recipe_id, normalized_name, raw_name, amount, unit, is_staple, is_optional)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        recipe_id,
                        str(i.get("normalizedName") or ""),
                        str(i.get("name") or ""),
                        str(i.get("amount") or ""),
                        str(i.get("unit") or ""),
                        1 if i.get("isStaple") else 0,
                        1 if i.get("optional") else 0,
                    )
                    for i in rec["ingredients"]
                    if i.get("normalizedName")
                ],
            )
            _sync_fts_row(conn, recipe_id, rec)
            imported += 1

        cluster_count = 0
        if recompute_clusters:
            cluster_count = recompute_clusters_in_conn(conn)
        else:
            cluster_count = int(conn.execute("SELECT COUNT(DISTINCT cluster_key) FROM recipes").fetchone()[0])

        conn.execute(
            """
            INSERT INTO import_runs (source_name, file_path, imported_count, duplicate_skipped_count, cluster_count, notes, imported_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (source_name, file_path[:300], imported, skipped, cluster_count, notes[:300], now),
        )

    return {
        "imported": imported,
        "skipped": skipped,
        "clusterCount": cluster_count,
        "dbPath": str(_resolve_db_path(db_path)),
    }


def recompute_clusters_in_conn(conn: sqlite3.Connection, *, jaccard_threshold: float = 0.75) -> int:
    """Clustert Dubletten (gleicher Titel-Key oder Kernzutaten-Jaccard >= 0.75) & wählt 1 Gewinner."""
    rows = conn.execute(
        "SELECT id, cluster_key, variant_tags_json, core_ingredients_json, quality_score FROM recipes ORDER BY quality_score DESC, id ASC"
    ).fetchall()
    if not rows:
        return 0

    # Schritt 1: Gruppiere nach Ernährungs-/Form-Variante und mergen bei >= 0.75 Kernzutaten-Overlap
    # Index auf einzelne Kernzutaten sorgt dafür, dass auch große Bestände schnell bleiben.
    clusters: list[dict[str, Any]] = []
    ing_index: dict[tuple[str, str], list[int]] = defaultdict(list)
    by_exact_key: dict[str, int] = {}

    updates: list[tuple[str, int, int]] = []  # (cluster_key, is_canonical, id)
    for r in rows:
        rid = int(r["id"])
        raw_key = str(r["cluster_key"] or "")
        sig_suffix = raw_key.split("::", 1)[1] if "::" in raw_key else ""
        try:
            core_set = set(json.loads(r["core_ingredients_json"] or "[]"))
        except json.JSONDecodeError:
            core_set = set()

        matched_cidx: int | None = None
        if raw_key and raw_key in by_exact_key:
            matched_cidx = by_exact_key[raw_key]
        elif len(core_set) >= 2:
            # Nur Cluster derselben Varianten-Signatur prüfen, die mindestens 2 Kernzutaten teilen
            cand_hits: dict[int, int] = defaultdict(int)
            for ing in core_set:
                for cidx in ing_index.get((sig_suffix, ing), ()):
                    cand_hits[cidx] += 1
            for cidx, shared in cand_hits.items():
                if shared < 2:
                    continue
                if _jaccard(core_set, clusters[cidx]["core_set"]) >= jaccard_threshold:
                    matched_cidx = cidx
                    break

        if matched_cidx is None:
            cidx = len(clusters)
            assigned_key = raw_key or f"recipe-{rid}"
            clusters.append({"key": assigned_key, "core_set": set(core_set), "winner_id": rid})
            by_exact_key[assigned_key] = cidx
            for ing in core_set:
                ing_index[(sig_suffix, ing)].append(cidx)
            updates.append((assigned_key, 1, rid))
        else:
            assigned_key = clusters[matched_cidx]["key"]
            updates.append((assigned_key, 0, rid))

    conn.executemany(
        "UPDATE recipes SET cluster_key = ?, is_canonical = ? WHERE id = ?",
        updates,
    )
    return len(clusters)


def recompute_clusters(db_path: str | Path | None = None, *, jaccard_threshold: float = 0.75) -> int:
    init_recipe_catalog_db(db_path)
    with get_catalog_connection(db_path) as conn:
        return recompute_clusters_in_conn(conn, jaccard_threshold=jaccard_threshold)


def _deserialize_recipe(row: sqlite3.Row, *, include_steps: bool = True, variant_count: int = 0) -> dict[str, Any]:
    def _load(col: str, fallback: Any) -> Any:
        try:
            return json.loads(row[col]) if row[col] else fallback
        except (TypeError, json.JSONDecodeError):
            return fallback

    data: dict[str, Any] = {
        "id": int(row["id"]),
        "sourceName": str(row["source_name"]),
        "sourceUrl": str(row["source_url"]),
        "sourceDomain": str(row["source_domain"]),
        "language": str(row["language"]),
        "clusterKey": str(row["cluster_key"]),
        "title": str(row["title"]),
        "summary": str(row["summary"]),
        "shortInstructions": str(row["short_instructions"]),
        "ingredients": _load("ingredients_json", []),
        "coreIngredients": _load("core_ingredients_json", []),
        "variantTags": _load("variant_tags_json", []),
        "techniqueTags": _load("technique_tags_json", []),
        "mealTypes": _load("meal_types_json", []),
        "dietTags": _load("diet_tags_json", []),
        "allergens": _load("allergens_json", []),
        "equipment": _load("equipment_json", []),
        "seasonTags": _load("season_tags_json", []),
        "nutrition": _load("nutrition_json", {}),
        "cuisine": str(row["cuisine"]),
        "category": str(row["category"]) if "category" in row.keys() and row["category"] else "cooking",
        "difficulty": str(row["difficulty"]),
        "prepMinutes": int(row["prep_minutes"]),
        "cookMinutes": int(row["cook_minutes"]),
        "totalMinutes": int(row["total_minutes"]),
        "servings": int(row["servings"]),
        "estimatedCostTier": str(row["estimated_cost_tier"]),
        "rating": float(row["rating"]),
        "ratingCount": int(row["rating_count"]),
        "requiresMultiDayPrep": bool(row["requires_multi_day_prep"]),
        "prepLeadDays": int(row["prep_lead_days"]),
        "qualityScore": float(row["quality_score"]),
        "isCanonical": bool(row["is_canonical"]),
        "variantCount": max(0, int(variant_count)),
    }
    if include_steps:
        data["steps"] = _load("steps_json", [])
        data["notes"] = str(row["notes"] or "")
    return data


def _build_fts_query(raw_query: str) -> str:
    tokens = [t for t in _WS_RE.split(_NON_ALNUM_RE.sub(" ", str(raw_query or "").lower())) if len(t) >= 2]
    if not tokens:
        return ""
    return " AND ".join(f'"{t}"*' for t in tokens[:8])


_ALLOWED_SORT_KEYS: frozenset[str] = frozenset({"relevance", "title", "time", "ingredients", "quality"})


def _build_catalog_order_by(sort_key: str, sort_dir: str, *, has_fts: bool) -> str:
    safe_key = sort_key if sort_key in _ALLOWED_SORT_KEYS else "relevance"
    direction = "ASC" if sort_dir == "asc" else "DESC"
    if safe_key == "title":
        return f"LOWER(r.title) {direction}, r.id ASC"
    if safe_key == "time":
        return f"CASE WHEN r.total_minutes > 0 THEN 0 ELSE 1 END ASC, r.total_minutes {direction}, r.quality_score DESC, r.id ASC"
    if safe_key == "ingredients":
        return (
            "COALESCE(json_array_length(CASE WHEN json_valid(r.core_ingredients_json) "
            f"THEN r.core_ingredients_json ELSE '[]' END), 0) {direction}, r.quality_score DESC, r.id ASC"
        )
    if safe_key == "quality":
        return f"r.quality_score {direction}, r.id ASC"
    if has_fts:
        return "bm25(recipes_fts), r.quality_score DESC, r.id ASC"
    return f"r.quality_score {direction}, r.id ASC"


def search_catalog(
    *,
    query: str = "",
    ingredient: str = "",
    pantry_items: list[str] | None = None,
    max_minutes: int | None = None,
    diet: str = "",
    category: str = "",
    only_canonical: bool = True,
    sort: str = "relevance",
    sort_dir: str = "desc",
    limit: int = 20,
    offset: int = 0,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    """Durchsucht den lokalen Rezeptkatalog per FTS5 + Zutaten-/Sortierfilter + Vorrats-Überlappung."""
    path = _resolve_db_path(db_path)
    if not path.is_file():
        return {"items": [], "total": 0, "dbExists": False}

    init_recipe_catalog_db(path)
    safe_limit = max(1, min(100, int(limit)))
    safe_offset = max(0, int(offset))
    safe_sort = str(sort or "relevance").strip().lower()
    if safe_sort not in _ALLOWED_SORT_KEYS:
        safe_sort = "relevance"
    safe_dir = "asc" if str(sort_dir or "").strip().lower() == "asc" else "desc"
    if safe_sort == "title" and str(sort_dir or "").strip().lower() not in ("asc", "desc"):
        safe_dir = "asc"
    fts_expr = _build_fts_query(query)
    pantry_norms = {normalize_ingredient_name(p) for p in (pantry_items or []) if normalize_ingredient_name(p)}

    where: list[str] = []
    params: list[Any] = []
    if only_canonical:
        where.append("r.is_canonical = 1")
    if max_minutes is not None and max_minutes > 0:
        where.append("(r.total_minutes = 0 OR r.total_minutes <= ?)")
        params.append(int(max_minutes))
    diet_clean = str(diet or "").strip().lower()
    if diet_clean:
        if diet_clean.startswith("vegetar"):
            # Vegan ist eine Teilmenge von Vegetarisch (verhindert 0-Treffer bei fehlendem Doppel-Tag).
            where.append(
                "(LOWER(r.diet_tags_json) LIKE ? OR LOWER(r.diet_tags_json) LIKE ? "
                "OR LOWER(r.variant_tags_json) LIKE ? OR LOWER(r.variant_tags_json) LIKE ? "
                "OR LOWER(r.title) LIKE ? OR LOWER(r.title) LIKE ?)"
            )
            params.extend(["%vegetar%", "%vegan%", "%vegetar%", "%vegan%", "%vegetar%", "%vegan%"])
        elif diet_clean.startswith("vegan"):
            where.append(
                "(LOWER(r.diet_tags_json) LIKE ? OR LOWER(r.variant_tags_json) LIKE ? OR LOWER(r.title) LIKE ?)"
            )
            params.extend(["%vegan%", "%vegan%", "%vegan%"])
        else:
            where.append("(LOWER(r.diet_tags_json) LIKE ? OR LOWER(r.variant_tags_json) LIKE ?)")
            dpat = f"%{diet_clean}%"
            params.extend([dpat, dpat])

    cat_parts = [c.strip().lower() for c in str(category or "").split(",") if c.strip().lower() in VALID_RECIPE_CATEGORIES]
    if cat_parts:
        # Deduplizieren bei Erhalt der Reihenfolge
        unique_cats = list(dict.fromkeys(cat_parts))
        if len(unique_cats) == 1:
            where.append("r.category = ?")
            params.append(unique_cats[0])
        else:
            placeholders = ",".join("?" for _ in unique_cats)
            where.append(f"r.category IN ({placeholders})")
            params.extend(unique_cats)

    ing_clean = str(ingredient or "").strip().lower()
    if ing_clean:
        ing_norm = normalize_ingredient_name(ing_clean)
        ing_pat = f"%{ing_clean}%"
        if ing_norm and ing_norm != ing_clean:
            norm_pat = f"%{ing_norm}%"
            where.append(
                "(LOWER(r.ingredients_json) LIKE ? OR LOWER(r.core_ingredients_json) LIKE ? "
                "OR LOWER(r.ingredients_json) LIKE ? OR LOWER(r.core_ingredients_json) LIKE ?)"
            )
            params.extend([ing_pat, ing_pat, norm_pat, norm_pat])
        else:
            where.append("(LOWER(r.ingredients_json) LIKE ? OR LOWER(r.core_ingredients_json) LIKE ?)")
            params.extend([ing_pat, ing_pat])

    order_sql = _build_catalog_order_by(safe_sort, safe_dir, has_fts=bool(fts_expr))
    use_pantry_rerank = bool(pantry_norms) and safe_sort == "relevance" and safe_offset == 0

    with get_catalog_connection(path) as conn:
        if fts_expr:
            where_sql = f"AND {' AND '.join(where)}" if where else ""
            rows = conn.execute(
                f"""
                SELECT r.*
                FROM recipes_fts f
                JOIN recipes r ON r.id = f.rowid
                WHERE recipes_fts MATCH ? {where_sql}
                ORDER BY {order_sql}
                LIMIT ? OFFSET ?
                """,
                [fts_expr, *params, safe_limit * 3 if use_pantry_rerank else safe_limit, safe_offset],
            ).fetchall()
            total = int(
                conn.execute(
                    f"""
                    SELECT COUNT(*)
                    FROM recipes_fts f
                    JOIN recipes r ON r.id = f.rowid
                    WHERE recipes_fts MATCH ? {where_sql}
                    """,
                    [fts_expr, *params],
                ).fetchone()[0]
            )
        else:
            where_sql = f"WHERE {' AND '.join(where)}" if where else ""
            rows = conn.execute(
                f"""
                SELECT r.*
                FROM recipes r
                {where_sql}
                ORDER BY {order_sql}
                LIMIT ? OFFSET ?
                """,
                [*params, safe_limit * 3 if use_pantry_rerank else safe_limit, safe_offset],
            ).fetchall()
            total = int(conn.execute(f"SELECT COUNT(*) FROM recipes r {where_sql}", params).fetchone()[0])

        if not rows:
            return {"items": [], "total": total, "dbExists": True}

        cluster_keys = list({str(r["cluster_key"]) for r in rows if r["cluster_key"]})
        variant_counts: dict[str, int] = {}
        if cluster_keys:
            placeholders = ",".join("?" for _ in cluster_keys)
            for crow in conn.execute(
                f"SELECT cluster_key, COUNT(*) AS cnt FROM recipes WHERE cluster_key IN ({placeholders}) GROUP BY cluster_key",
                cluster_keys,
            ).fetchall():
                variant_counts[str(crow["cluster_key"])] = max(0, int(crow["cnt"]) - 1)

        items: list[dict[str, Any]] = []
        for r in rows:
            item = _deserialize_recipe(
                r,
                include_steps=True,
                variant_count=variant_counts.get(str(r["cluster_key"]), 0),
            )
            if pantry_norms:
                core = set(item["coreIngredients"])
                matched = sorted(core & pantry_norms)
                missing = sorted(core - pantry_norms)
                item["pantryMatchCount"] = len(matched)
                item["missingCoreCount"] = len(missing)
                item["matchedPantry"] = matched
                item["missingCore"] = missing
            items.append(item)

        if use_pantry_rerank:
            items.sort(
                key=lambda x: (
                    -int(x.get("pantryMatchCount", 0)),
                    int(x.get("missingCoreCount", 99)),
                    -float(x.get("qualityScore", 0)),
                )
            )
        items = items[:safe_limit]

    return {"items": items, "total": total, "dbExists": True}


def get_recipe_with_variants(recipe_id: int, *, db_path: str | Path | None = None) -> dict[str, Any] | None:
    """Gibt das gewählte Rezept samt allen Varianten desselben Dish-Clusters zurück."""
    path = _resolve_db_path(db_path)
    if not path.is_file():
        return None
    init_recipe_catalog_db(path)
    with get_catalog_connection(path) as conn:
        row = conn.execute("SELECT * FROM recipes WHERE id = ?", (int(recipe_id),)).fetchone()
        if not row:
            return None
        ckey = str(row["cluster_key"])
        vrows = conn.execute(
            "SELECT * FROM recipes WHERE cluster_key = ? ORDER BY is_canonical DESC, quality_score DESC, id ASC",
            (ckey,),
        ).fetchall()
    canonical = _deserialize_recipe(row, include_steps=True, variant_count=max(0, len(vrows) - 1))
    variants = [_deserialize_recipe(v, include_steps=True, variant_count=max(0, len(vrows) - 1)) for v in vrows]
    return {"recipe": canonical, "variants": variants, "clusterKey": ckey}


def get_existing_source_urls(db_path: str | Path | None = None) -> set[str]:
    """Liefert alle bereits importierten Rezept-URLs (kleingeschrieben) für schnelles Resuming."""
    path = _resolve_db_path(db_path)
    if not path.is_file():
        return set()
    init_recipe_catalog_db(path)
    with get_catalog_connection(path) as conn:
        rows = conn.execute("SELECT source_url FROM recipes WHERE source_url != ''").fetchall()
    return {str(r["source_url"]).strip().lower().rstrip("/") for r in rows if r["source_url"]}


def get_catalog_stats(db_path: str | Path | None = None) -> dict[str, Any]:
    path = _resolve_db_path(db_path)
    if not path.is_file():
        return {
            "dbExists": False,
            "dbPath": str(path),
            "sizeBytes": 0,
            "totalRecipes": 0,
            "canonicalCount": 0,
            "variantCount": 0,
            "sources": {},
            "categories": {},
            "languages": {},
            "recentImports": [],
        }
    init_recipe_catalog_db(path)
    with get_catalog_connection(path) as conn:
        total = int(conn.execute("SELECT COUNT(*) FROM recipes").fetchone()[0])
        canonical = int(conn.execute("SELECT COUNT(*) FROM recipes WHERE is_canonical = 1").fetchone()[0])
        sources = {
            str(r["source_name"]): int(r["cnt"])
            for r in conn.execute(
                "SELECT source_name, COUNT(*) AS cnt FROM recipes GROUP BY source_name ORDER BY cnt DESC"
            ).fetchall()
        }
        categories = {
            str(r["category"]): int(r["cnt"])
            for r in conn.execute(
                "SELECT category, COUNT(*) AS cnt FROM recipes GROUP BY category ORDER BY cnt DESC"
            ).fetchall()
        }
        languages = {
            str(r["language"]): int(r["cnt"])
            for r in conn.execute(
                "SELECT language, COUNT(*) AS cnt FROM recipes GROUP BY language ORDER BY cnt DESC"
            ).fetchall()
        }
        recent_imports = [
            dict(r)
            for r in conn.execute(
                "SELECT source_name, file_path, imported_count, duplicate_skipped_count, cluster_count, notes, imported_at FROM import_runs ORDER BY id DESC LIMIT 10"
            ).fetchall()
        ]
    return {
        "dbExists": True,
        "dbPath": str(path),
        "sizeBytes": path.stat().st_size,
        "totalRecipes": total,
        "canonicalCount": canonical,
        "variantCount": max(0, total - canonical),
        "sources": sources,
        "categories": categories,
        "languages": languages,
        "recentImports": recent_imports,
    }
