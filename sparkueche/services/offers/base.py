"""Gemeinsame Typen, Markt-Normalisierung und wortgrenzen-sichere 6-Kategorien-Klassifikation für Angebote."""

from __future__ import annotations

from dataclasses import dataclass
import re


def _build_boundary_regex(specs: tuple[str, ...]) -> re.Pattern[str]:
    parts: list[str] = []
    for raw in specs:
        s = raw.strip()
        if not s:
            continue
        left_open = s.startswith("~")
        right_open = s.endswith("~")
        core = s.strip("~")
        escaped = re.escape(core).replace(r"\ ", r"[\s-]+")
        prefix = r"[a-zäöüß0-9-]*" if left_open else ""
        suffix = r"[a-zäöüß0-9-]*" if right_open else ""
        parts.append(f"{prefix}{escaped}{suffix}")
    return re.compile(
        rf"(?:^|[^a-zäöüß0-9])(?:{'|'.join(parts)})(?=$|[^a-zäöüß0-9])",
        re.IGNORECASE,
    )


SNACK_KEYWORDS: tuple[str, ...] = (
    "chips",
    "kartoffelchips",
    "tortilla chips",
    "nachos",
    "flips",
    "erdnussflips",
    "salzstangen",
    "knabber",
    "popcorn",
    "cracker",
    "schokolade",
    "vollmilchschokolade",
    "zartbitterschokolade",
    "schoko",
    "schokoriegel",
    "schokokissen",
    "zimtkissen",
    "schokobons",
    "schokopudding",
    "vanillepudding",
    "pudding",
    "grand dessert",
    "mousse au chocolat",
    "milchreis",
    "grießbrei",
    "nutella",
    "nuss-nougat-creme",
    "nuss-nougat",
    "haselnusscreme",
    "schokocreme",
    "pralinen",
    "praline",
    "keks",
    "kekse",
    "cookies",
    "waffeln",
    "waffelröllchen",
    "gummibärchen",
    "fruchtgummi",
    "haribo",
    "katjes",
    "lakritz",
    "bonbon",
    "bonbons",
    "kaugummi",
    "riegel",
    "müsliriegel",
    "proteinriegel",
    "marshmallow",
    "studentenfutter",
    "knabbermix",
    "eis am stiel",
    "stieleis",
    "magnum",
    "cornetto",
    "speiseeis",
    "eiscreme",
    "joghurteis",
    "joghurt eis",
    "fruchteis",
    "milcheis",
    "sorbet",
)

DRINK_KEYWORDS: tuple[str, ...] = (
    "cola",
    "coca-cola",
    "pepsi",
    "fanta",
    "sprite",
    "mezzo mix",
    "spezi",
    "limo",
    "limonade",
    "bitter lemon",
    "tonic water",
    "ginger ale",
    "eistee",
    "ice tea",
    "energy drink",
    "red bull",
    "monster energy",
    "orangensaft",
    "apfelsaft",
    "multivitaminsaft",
    "traubensaft",
    "kirschsaft",
    "ananassaft",
    "grapefruitsaft",
    "fruchtsaft",
    "direktsaft",
    "nektar",
    "saft",
    "apfelschorle",
    "schorle",
    "mineralwasser",
    "tafelwasser",
    "heilwasser",
    "sprudel",
    "bier",
    "pils",
    "weizenbier",
    "weißbier",
    "helles",
    "export",
    "kölsch",
    "altbier",
    "radler",
    "malzbier",
    "craft beer",
    "wein",
    "rotwein",
    "weißwein",
    "roséwein",
    "rosewein",
    "glühwein",
    "landwein",
    "riesling",
    "chardonnay",
    "merlot",
    "spätburgunder",
    "primitivo",
    "grauburgunder",
    "prosecco",
    "sekt",
    "champagner",
    "cava",
    "aperol",
    "gin",
    "vodka",
    "whisky",
    "rum",
    "likör",
    "kaffee",
    "kaffeebohnen",
    "filterkaffee",
    "kaffeepads",
    "kaffeekapseln",
    "espresso",
    "cappuccino",
    "latte macchiato",
    "eiskaffee",
    "kräutertee",
    "grüntee",
    "schwarztee",
    "früchtetee",
    "kamillentee",
    "pfefferminztee",
    "teebeutel",
    "matcha",
    "chai",
    "tee",
    "trinkkakao",
    "kaba",
    "nesquik",
    "smoothie",
    "trinkjoghurt",
    "sirup",
)

NON_BEVERAGE_COOKING_GUARD_KEYWORDS: tuple[str, ...] = (
    "zitronensaft",
    "limettensaft",
    "tomatensaft",
    "weißweinessig",
    "rotweinessig",
    "weinessig",
    "reiswein",
    "kochwein",
    "mirin",
    "shaoxing",
    "weintrauben",
    "weinblätter",
    "bierwurst",
    "bierschinken",
    "bierhefe",
    "biergulasch",
    "biersoße",
    "backkakao",
    "kakaopulver",
    "kokoswasser",
    "rosenwasser",
    "kaffeepulver",
    "ahornsirup",
    "agavendicksaft",
    "reissirup",
    "zuckerrübensirup",
)

HOUSEHOLD_KEYWORDS: tuple[str, ...] = (
    "waschmittel",
    "vollwaschmittel",
    "colorwaschmittel",
    "feinwaschmittel",
    "wollwaschmittel",
    "sportwaschmittel",
    "~waschmittel",
    "weichspüler",
    "wäscheduft",
    "fleckensalz",
    "fleckenentferner",
    "wäschebleiche",
    "gallseife",
    "spülmaschinentabs",
    "geschirrspültabs",
    "spültabs",
    "spülmaschinenpulver",
    "spülmaschinengel",
    "spülmaschinensalz",
    "maschinenpfleger",
    "spülmittel",
    "handspülmittel",
    "klarspüler",
    "allzweckreiniger",
    "badreiniger",
    "wc-reiniger",
    "wc reiniger",
    "wc-stein",
    "wc-gel",
    "glasreiniger",
    "bodenreiniger",
    "holzreiniger",
    "hygienereiniger",
    "backofenreiniger",
    "edelstahlreiniger",
    "kühlschrankreiniger",
    "fettlöser",
    "putzmittel",
    "entkalker",
    "scheuermilch",
    "rohrreiniger",
    "abflussreiniger",
    "schimmelentferner",
    "möbelpolitur",
    "desinfektionsmittel",
    "desinfektionsspray",
    "toilettenpapier",
    "klopapier",
    "küchenrolle",
    "küchentücher",
    "zewa",
    "taschentücher",
    "servietten",
    "müllbeutel",
    "mülltüten",
    "biomüllbeutel",
    "gefrierbeutel",
    "zip-beutel",
    "alufolie",
    "frischhaltefolie",
    "backpapier",
    "butterbrotpapier",
    "kaffeefilter",
    "filtertüten",
    "teefilter",
    "putzschwamm",
    "topfschwamm",
    "schwamm",
    "schwämme",
    "mikrofasertuch",
    "mikrofasertücher",
    "wischtuch",
    "wischtücher",
    "putzlappen",
    "wischmopp",
    "besen",
    "kehrblech",
    "wäscheständer",
    "wäscheklammern",
    "staubsaugerbeutel",
    "raumerfrischer",
    "duftspray",
    "pfandflasche",
)

DRUGSTORE_KEYWORDS: tuple[str, ...] = (
    "shampoo",
    "trockenshampoo",
    "haarspülung",
    "conditioner",
    "haarkur",
    "haarmaske",
    "haargel",
    "haarwachs",
    "haarspray",
    "haarschaum",
    "haaröl",
    "bartöl",
    "haarfarbe",
    "haartönung",
    "coloration",
    "duschgel",
    "duschbad",
    "duschcreme",
    "duschöl",
    "badesalz",
    "schaumbad",
    "badezusatz",
    "badeöl",
    "handseife",
    "flüssigseife",
    "stückseife",
    "cremeseife",
    "seife",
    "deo",
    "deodorant",
    "deo-roller",
    "deo-roll-on",
    "deo-spray",
    "antitranspirant",
    "bodylotion",
    "körperlotion",
    "körpermilch",
    "bodymilk",
    "handcreme",
    "fußcreme",
    "gesichtscreme",
    "tagescreme",
    "nachtcreme",
    "augencreme",
    "feuchtigkeitscreme",
    "körpercreme",
    "bodycreme",
    "sonnencreme",
    "sonnenmilch",
    "sonnenspray",
    "after sun",
    "hautcreme",
    "pflegecreme",
    "wundschutzcreme",
    "babycreme",
    "nivea creme",
    "körperöl",
    "massageöl",
    "babyöl",
    "teebaumöl",
    "reinigungsmilch",
    "abschminkmilch",
    "gesichtswasser",
    "mizellenwasser",
    "waschgel",
    "gesichtspeeling",
    "gesichtsmaske",
    "lippenpflege",
    "lippenbalsam",
    "labello",
    "zahnpasta",
    "zahncreme",
    "zahnbürste",
    "aufsteckbürsten",
    "mundspülung",
    "zahnseide",
    "interdentalbürsten",
    "haftcreme",
    "rasierer",
    "rasierklingen",
    "rasierschaum",
    "rasiergel",
    "rasiercreme",
    "aftershave",
    "epilierer",
    "windeln",
    "pampers",
    "feuchttücher",
    "kosmetiktücher",
    "abschminktücher",
    "wattepads",
    "wattestäbchen",
    "tampons",
    "binden",
    "damenbinden",
    "slipeinlagen",
    "kondome",
    "gleitgel",
    "kontaktlinsenlösung",
    "pflaster",
    "wundpflaster",
    "händedesinfektion",
    "desinfektionsgel",
    "parfüm",
    "eau de toilette",
    "eau de parfum",
    "makeup",
    "make-up",
    "foundation",
    "concealer",
    "mascara",
    "wimperntusche",
    "eyeliner",
    "kajal",
    "lidschatten",
    "lippenstift",
    "lipgloss",
    "nagellack",
    "nagellackentferner",
    "nagelfeile",
    "pinzette",
    "nasenspray",
    "hustensaft",
    "halspastillen",
    "vitamintabletten",
    "brausetabletten",
    "balea",
    "alverde",
    "head & shoulders",
    "pantene",
    "gliss kur",
    "elvital",
    "syoss",
    "schauma",
    "nivea",
)

KITCHEN_HOME_KEYWORDS: tuple[str, ...] = (
    "bratpfanne",
    "schmorpfanne",
    "grillpfanne",
    "wokpfanne",
    "servierpfanne",
    "crêpepfanne",
    "crepepfanne",
    "pfannenset",
    "pfannenwender",
    "kochtopf",
    "schnellkochtopf",
    "suppentopf",
    "stieltopf",
    "topfset",
    "bräter",
    "auflaufform",
    "springform",
    "kuchenform",
    "muffinform",
    "backform",
    "backblech",
    "schneidebrett",
    "küchenmesser",
    "kochmesser",
    "brotmesser",
    "messerblock",
    "messerset",
    "küchenschere",
    "sparschäler",
    "käsereibe",
    "knoblauchpresse",
    "schneebesen",
    "schöpfkelle",
    "kochlöffel",
    "teigschaber",
    "nudelsieb",
    "küchensieb",
    "salatschleuder",
    "vorratsdose",
    "vorratsdosen",
    "frischhaltedose",
    "frischhaltedosen",
    "brotdose",
    "lunchbox",
    "trinkflasche",
    "thermoskanne",
    "isolierkanne",
    "kaffeetasse",
    "teetasse",
    "espressotasse",
    "tassen-set",
    "tassenset",
    "trinkbecher",
    "kaffeebecher",
    "thermobecher",
    "isolierbecher",
    "isolier-trinkbecher",
    "messbecher",
    "zahnputzbecher",
    "trinkglas",
    "weinglas",
    "bierglas",
    "wasserglas",
    "gläserset",
    "suppenteller",
    "essteller",
    "speiseteller",
    "frühstücksteller",
    "kuchenteller",
    "tellerset",
    "geschirrset",
    "salatschüssel",
    "rührschüssel",
    "müslischüssel",
    "schüsselset",
    "besteck",
    "besteckset",
    "teekanne",
    "kaffeekanne",
    "tee-ei",
    "eiswürfelform",
    "wasserkocher",
    "toaster",
    "sandwichtoaster",
    "kontaktgrill",
    "waffeleisen",
    "reiskocher",
    "eierkocher",
    "stabmixer",
    "handmixer",
    "standmixer",
    "hochleistungsmixer",
    "smoothie-maker",
    "küchenmaschine",
    "airfryer",
    "heißluftfritteuse",
    "fritteuse",
    "kaffeemaschine",
    "kaffeevollautomat",
    "siebträgermaschine",
    "kapselmaschine",
    "milchaufschäumer",
    "kaffeemühle",
    "mikrowelle",
    "vakuumierer",
    "küchenwaage",
    "bettwäsche",
    "spannbettlaken",
    "bettdecke",
    "kopfkissen",
    "kissenbezug",
    "dekokissen",
    "sofakissen",
    "zierkissen",
    "sitzkissen",
    "nackenkissen",
    "wohndecke",
    "fleecedecke",
    "kuscheldecke",
    "tagesdecke",
    "wolldecke",
    "gewichtsdecke",
    "handtuch",
    "handtücher",
    "duschtuch",
    "badetuch",
    "gästehandtuch",
    "geschirrtuch",
    "badematte",
    "fußmatte",
    "teppich",
    "vorhang",
    "gardine",
    "duftkerze",
    "stumpenkerze",
    "teelicht",
    "teelichter",
    "kerzenhalter",
    "tischdecke",
    "platzset",
    "bilderrahmen",
    "aufbewahrungsbox",
    "aufbewahrungskorb",
    "kleiderbügel",
)

FOOD_DAIRY_GUARD_KEYWORDS: tuple[str, ...] = (
    "joghurt",
    "yoghurt",
    "almighurt",
    "froop",
    "schmand",
    "quark",
    "magerquark",
    "speisequark",
    "skyr",
    "kefir",
    "buttermilch",
    "schlagsahne",
    "sahne",
    "crème fraîche",
    "creme fraiche",
    "saure sahne",
    "mascarpone",
    "ricotta",
    "mozzarella",
    "frischkäse",
    "hüttenkäse",
    "butter",
    "margarine",
    "käse",
    "gouda",
    "edamer",
    "emmentaler",
    "parmesan",
    "feta",
    "hirtenkäse",
    "vollmilch",
    "frischmilch",
    "h-milch",
    "hafermilch",
    "haferdrink",
    "sojamilch",
    "sojadrink",
    "mandelmilch",
    "mandeldrink",
)

TECH_LEISURE_KEYWORDS: tuple[str, ...] = (
    "batterien",
    "batterie",
    "knopfzelle",
    "akku",
    "akkus",
    "powerbank",
    "ladekabel",
    "datenkabel",
    "usb-c",
    "usb-kabel",
    "ladegerät",
    "netzteil",
    "steckdosenleiste",
    "verlängerungskabel",
    "glühbirne",
    "energiesparlampe",
    "sparbirne",
    "leuchtmittel",
    "halogenlampe",
    "led-lampe",
    "led-birne",
    "led-leuchte",
    "led-spot",
    "led-streifen",
    "led-licht",
    "müller-licht",
    "muellerlicht",
    "taschenlampe",
    "kopfhörer",
    "in-ear",
    "bluetooth-lautsprecher",
    "lautsprecher",
    "funkwecker",
    "wetterstation",
    "fernseher",
    "tastatur",
    "mauspad",
    "speicherkarte",
    "usb-stick",
    "akkuschrauber",
    "akku-schrauber",
    "schraubendreher",
    "schraubenschlüssel",
    "werkzeugkoffer",
    "werkzeug",
    "bohrerset",
    "bohrer",
    "wasserwaage",
    "maßband",
    "zollstock",
    "klebeband",
    "panzertape",
    "malerkrepp",
    "sekundenkleber",
    "heißklebepistole",
    "motoröl",
    "scheibenfrostschutz",
    "frostschutzmittel",
    "scheibenwischer",
    "warnweste",
    "katzenfutter",
    "katzenstreu",
    "katzensnack",
    "hundefutter",
    "hundesnack",
    "hundekotbeutel",
    "tiernahrung",
    "tierfutter",
    "vogelfutter",
    "meisenknödel",
    "nagerfutter",
    "kratzbaum",
    "hundeleine",
    "blumenerde",
    "pflanzerde",
    "blumentopf",
    "pflanztopf",
    "blumenkasten",
    "zimmerpflanze",
    "topfpflanze",
    "pflanze",
    "pflanzen",
    "orchidee",
    "blumenstrauß",
    "schnittblumen",
    "blumenzwiebeln",
    "rasensamen",
    "rasendünger",
    "gartendünger",
    "dünger",
    "gießkanne",
    "gartenschlauch",
    "gartenschere",
    "holzkohle",
    "grillkohle",
    "grillbriketts",
    "grillanzünder",
    "socken",
    "strümpfe",
    "t-shirt",
    "poloshirt",
    "pullover",
    "hoodie",
    "sweatshirt",
    "regenjacke",
    "winterjacke",
    "jacke",
    "jeans",
    "jogginghose",
    "leggings",
    "unterwäsche",
    "boxershorts",
    "pyjama",
    "schlafanzug",
    "bademantel",
    "sneaker",
    "hausschuhe",
    "wanderschuhe",
    "schuhe",
    "rucksack",
    "reisetasche",
    "regenschirm",
    "fahrradhelm",
    "fahrradschloss",
    "fahrrad",
    "fitnessmatte",
    "yogamatte",
    "hantel",
    "spielzeug",
    "brettspiel",
    "puzzle",
    "malbuch",
    "buntstifte",
    "filzstifte",
    "kugelschreiber",
    "kopierpapier",
    "druckerpapier",
    "schreibwaren",
    "zeitschrift",
    "magazin",
    "tabak",
    "zigarette",
    "zigaretten",
    "briefmarke",
    "telefonkarte",
)

NON_FOOD_KEYWORDS: tuple[str, ...] = (
    *HOUSEHOLD_KEYWORDS,
    *DRUGSTORE_KEYWORDS,
    *KITCHEN_HOME_KEYWORDS,
    *TECH_LEISURE_KEYWORDS,
)

COOKING_STAPLE_GUARD_KEYWORDS: tuple[str, ...] = (
    "tomate",
    "tomaten",
    "cherrytomaten",
    "rispentomaten",
    "passata",
    "passierte tomaten",
    "dosentomaten",
    "tomatenmark",
    "tomatensauce",
    "tomatensoße",
    "pesto",
    "gurke",
    "salat",
    "paprika",
    "karotte",
    "karotten",
    "möhre",
    "möhren",
    "zwiebel",
    "zwiebeln",
    "knoblauch",
    "kartoffel",
    "kartoffeln",
    "brokkoli",
    "blumenkohl",
    "spinat",
    "zucchini",
    "aubergine",
    "champignon",
    "champignons",
    "pilze",
    "apfel",
    "äpfel",
    "birne",
    "banane",
    "bananen",
    "zitrone",
    "limette",
    "limone",
    "limonen",
    "orange",
    "avocado",
    "erdbeeren",
    "blaubeeren",
    "weintrauben",
    "trauben",
    "fleisch",
    "hackfleisch",
    "rinderhack",
    "schwein",
    "schweinefilet",
    "schweineschnitzel",
    "schweinenacken",
    "schnitzel",
    "hähnchen",
    "hähnchenbrust",
    "pute",
    "wurst",
    "schinken",
    "speck",
    "bacon",
    "salami",
    "lachs",
    "fisch",
    "thunfisch",
    "garnele",
    "garnelen",
    "tofu",
    "eier",
    "freilandeier",
    "ei",
    "reis",
    "basmatireis",
    "jasminreis",
    "spaghetti",
    "penne",
    "nudeln",
    "pasta",
    "mehl",
    "haferflocken",
    "müsli",
    "linsen",
    "kichererbsen",
    "bohnen",
    "olivenöl",
    "rapsöl",
    "sonnenblumenöl",
    "pflanzenöl",
    "sesamöl",
    "speiseöl",
    "sojasauce",
    "kokosmilch",
    "sriracha",
    "kimchi",
    "miso",
    "brot",
    "brötchen",
    "toast",
    "pfannengemüse",
    "gemüsepfanne",
    "asiapfanne",
    "honig",
    "marmelade",
    "erdnussbutter",
    "senf",
    "ketchup",
    "essig",
    "balsamico",
    "salz",
    "pfeffer",
    "gewürz",
)

_HOUSEHOLD_RE = _build_boundary_regex(HOUSEHOLD_KEYWORDS)
_DRUGSTORE_RE = _build_boundary_regex(DRUGSTORE_KEYWORDS)
_KITCHEN_HOME_RE = _build_boundary_regex(KITCHEN_HOME_KEYWORDS)
_TECH_LEISURE_RE = _build_boundary_regex(TECH_LEISURE_KEYWORDS)
_SNACK_RE = _build_boundary_regex(SNACK_KEYWORDS)
_DRINK_RE = _build_boundary_regex(DRINK_KEYWORDS)
_NON_BEVERAGE_COOKING_GUARD_RE = _build_boundary_regex(NON_BEVERAGE_COOKING_GUARD_KEYWORDS)
_FOOD_DAIRY_GUARD_RE = _build_boundary_regex(FOOD_DAIRY_GUARD_KEYWORDS)
_COOKING_STAPLE_RE = _build_boundary_regex(COOKING_STAPLE_GUARD_KEYWORDS)

_BARE_PAN_WORD_RE = re.compile(r"(?:^|[^a-zäöüß0-9])pfanne(?:n)?(?=$|[^a-zäöüß0-9])", re.IGNORECASE)
_PAN_COOKWARE_HINT_RE = re.compile(
    r"(?:^|[^a-zäöüß0-9])(?:aluguss|edelstahl|gusseisen|induktion|antihaft|beschichtet|glasdeckel|stiel|cm|ø|tefal|wmf|fissler|zwilling|silit|berndes)(?=$|[^a-zäöüß0-9])",
    re.IGNORECASE,
)
_PAN_FOOD_DISH_RE = _build_boundary_regex(
    (
        "pfannengemüse",
        "gemüsepfanne",
        "asiapfanne",
        "asia-pfanne",
        "reispfanne",
        "nudelpfanne",
        "hähnchenpfanne",
        "gyrospfanne",
        "gyros-pfanne",
        "bauernpfanne",
        "kartoffelpfanne",
        "fischpfanne",
        "pilzpfanne",
        "pfannenschnitzel",
        "pfannengyros",
    )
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


def _is_cookware_pan(text: str) -> bool:
    if not _BARE_PAN_WORD_RE.search(text):
        return False
    if _PAN_FOOD_DISH_RE.search(text):
        return False
    if _PAN_COOKWARE_HINT_RE.search(text):
        return True
    return not bool(re.search(r"\b\d+\s*(?:g|kg)\b", text, re.IGNORECASE))


def _is_kitchen_home_nonfood(text: str) -> bool:
    return bool(_KITCHEN_HOME_RE.search(text) or _is_cookware_pan(text))


def is_non_food_offer(text: str) -> bool:
    s = (text or "").strip()
    if not s:
        return False
    return bool(
        _HOUSEHOLD_RE.search(s)
        or _DRUGSTORE_RE.search(s)
        or _is_kitchen_home_nonfood(s)
        or _TECH_LEISURE_RE.search(s)
    )


def is_snack_or_drink_offer(text: str) -> bool:
    s = (text or "").strip()
    if not s or is_non_food_offer(s):
        return False
    if _SNACK_RE.search(s):
        return True
    return bool(_DRINK_RE.search(s) and not _NON_BEVERAGE_COOKING_GUARD_RE.search(s))


def classify_offer_category(product: str, raw_category: str = "", unit: str = "") -> str:
    """Klassifiziert ein Angebot deterministisch und produktnamen-basiert in die 6 SparKüche-Kategorien."""
    product_text = (product or "").strip()
    combined = f"{product_text} {unit or ''}".strip()

    # 1. Produkt-/Einheiten-Non-Food zuerst (inkl. Schutz vor Bier-Shampoo, Scheuermilch, Teelicht)
    if _HOUSEHOLD_RE.search(combined):
        return "Haushalt & Reinigung"
    if _DRUGSTORE_RE.search(combined):
        return "Drogerie & Pflege"
    if _is_kitchen_home_nonfood(combined):
        return "Küche & Wohnen"
    if _TECH_LEISURE_RE.search(combined):
        return "Technik, Freizeit & Sonstiges"

    # 2. Klare Snacks, Desserts & Getränke (nach Non-Food und Koch-Guards)
    is_non_bev_cooking = bool(_NON_BEVERAGE_COOKING_GUARD_RE.search(combined))
    if _SNACK_RE.search(combined):
        return "Snacks & Getränke"
    if _DRINK_RE.search(combined) and not is_non_bev_cooking:
        return "Snacks & Getränke"

    # 3. Erkannte Koch- & Frische-Lebensmittel durch laute Prospekt-Tags nicht umbiegen lassen
    has_food_signal = bool(
        _FOOD_DAIRY_GUARD_RE.search(combined)
        or _COOKING_STAPLE_RE.search(combined)
        or is_non_bev_cooking
    )
    if has_food_signal:
        return "Kochen"

    # 4. Prospekt-Kategorie nur als Fallback für unklare Produktnamen nutzen
    cleaned = (raw_category or "").strip().lower()
    if cleaned:
        if re.search(r"\b(?:waschmittel|putzmittel|reinigung|haushalt\s*&\s*reinigung)\b", cleaned) or cleaned == "haushalt":
            return "Haushalt & Reinigung"
        if re.search(r"\b(?:drogerie|kosmetik|körperpflege|hygiene|drogerie\s*&\s*pflege)\b", cleaned):
            return "Drogerie & Pflege"
        if re.search(
            r"\b(?:küche\s*&\s*wohnen|kueche\s*&\s*wohnen|haushaltswaren|küchenhelfer|kochgeschirr|geschirr|wohnen|möbel|heimtextilien|dekoration)\b",
            cleaned,
        ):
            return "Küche & Wohnen"
        if re.search(
            r"\b(?:technik|elektronik|freizeit|garten|werkzeug|baumarkt|tierbedarf|bekleidung|mode|sport|spielwaren|non-food|nonfood)\b",
            cleaned,
        ):
            return "Technik, Freizeit & Sonstiges"
        if re.search(
            r"\b(?:snacks\s*&\s*getränke|snacks\s*&\s*getraenke|snacks|süßwaren|süßigkeiten|getränke|getraenke|alkohol|spirituosen)\b",
            cleaned,
        ):
            return "Snacks & Getränke"

    return "Kochen"


def is_non_food_category(category: str) -> bool:
    return (category or "").strip() in (
        "Haushalt & Reinigung",
        "Drogerie & Pflege",
        "Küche & Wohnen",
        "Technik, Freizeit & Sonstiges",
    )


KITCHEN_CONSUMABLE_KEYWORDS: tuple[str, ...] = (
    "müllbeutel",
    "mülltüten",
    "biomüllbeutel",
    "gefrierbeutel",
    "zip-beutel",
    "alufolie",
    "frischhaltefolie",
    "backpapier",
    "butterbrotpapier",
    "kaffeefilter",
    "filtertüten",
    "teefilter",
)

_KITCHEN_CONSUMABLES_RE = _build_boundary_regex(KITCHEN_CONSUMABLE_KEYWORDS)

_INV_FROZEN_RE = _build_boundary_regex(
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
        "beerenmix tk",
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
        "magnum",
        "ben & jerry",
        "häagen-dazs",
    )
)
_INV_FROZEN_NON_PIZZA_GUARD_RE = _build_boundary_regex(
    ("pizzateig", "pizzasauce", "pizzasoße", "pizzatomaten", "pizzakäse", "pizzagewürz")
)

_INV_ASIA_RE = _build_boundary_regex(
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

_INV_PANTRY_DRY_RE = _build_boundary_regex(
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
        "weißweinessig",
        "rotweinessig",
        "weinessig",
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
        "kakaopulver",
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
        "thunfisch",
    )
)

_INV_CHILLED_RE = _build_boundary_regex(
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
        "almighurt",
        "froop",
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
        "hähnchenbrust",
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

_INV_BAKERY_RE = _build_boundary_regex(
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

_INV_FRESH_RE = _build_boundary_regex(
    (
        "tomate",
        "tomaten",
        "cherrytomaten",
        "rispentomaten",
        "gurke",
        "salatgurke",
        "salat",
        "eisbergsalat",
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

_VALID_INVENTORY_CATS: tuple[str, ...] = (
    "Frisch & Gemüse",
    "Kühlung (Milch/Fleisch/Tofu)",
    "Trocken & Konserven",
    "Asia / Spezial",
    "Tiefkühl",
    "Snacks & Süßes",
    "Getränke",
    "Haushalt & Drogerie",
    "Küche & Non-Food",
    "Backwaren & Sonstiges",
)


def infer_inventory_category(name: str, offer_category: str = "") -> tuple[str, int, bool]:
    """Ordnet einen Artikel mit Konfidenz-Flag in eine der 10 Vorratskategorien ein."""
    text = (name or "").strip()
    if _KITCHEN_CONSUMABLES_RE.search(text) or _is_kitchen_home_nonfood(text) or _TECH_LEISURE_RE.search(text):
        return ("Küche & Non-Food", 365, True)
    if _DRUGSTORE_RE.search(text) or _HOUSEHOLD_RE.search(text):
        return ("Haushalt & Drogerie", 365, True)
    if _INV_FROZEN_RE.search(text) and not _INV_FROZEN_NON_PIZZA_GUARD_RE.search(text):
        return ("Tiefkühl", 120, True)
    if _INV_ASIA_RE.search(text):
        return ("Asia / Spezial", 180, True)
    is_non_bev = bool(_NON_BEVERAGE_COOKING_GUARD_RE.search(text))
    if _DRINK_RE.search(text) and not is_non_bev:
        return ("Getränke", 90, True)
    if _SNACK_RE.search(text):
        return ("Snacks & Süßes", 60, True)
    if _INV_PANTRY_DRY_RE.search(text):
        return ("Trocken & Konserven", 180, True)
    if _INV_CHILLED_RE.search(text):
        return ("Kühlung (Milch/Fleisch/Tofu)", 8, True)
    if _INV_BAKERY_RE.search(text):
        return ("Backwaren & Sonstiges", 5, True)
    if _INV_FRESH_RE.search(text):
        return ("Frisch & Gemüse", 6, True)

    if offer_category in ("Drogerie & Pflege", "Haushalt & Reinigung"):
        return ("Haushalt & Drogerie", 365, False)
    if offer_category in ("Küche & Wohnen", "Technik, Freizeit & Sonstiges"):
        return ("Küche & Non-Food", 365, False)
    if offer_category == "Snacks & Getränke":
        return ("Snacks & Süßes", 60, False)
    return ("Trocken & Konserven", 180, False)


def is_non_food_inventory_category(category: str) -> bool:
    return (category or "").strip() in ("Haushalt & Drogerie", "Küche & Non-Food")


def repair_inventory_category(name: str, current_category: str) -> str:
    """Heilt klare Kategorie-Fehlzuordnungen (z. B. Trockenware in Kühlung, Speiseeis in Snacks, Non-Food in Food)."""
    inferred_cat, _, confident = infer_inventory_category(name)
    cur = (current_category or "").strip()
    if cur not in _VALID_INVENTORY_CATS:
        return inferred_cat
    if not confident or cur == inferred_cat:
        return cur

    is_food_vs_nonfood = is_non_food_inventory_category(cur) != is_non_food_inventory_category(inferred_cat)
    is_nonfood_bucket = is_non_food_inventory_category(cur) and is_non_food_inventory_category(inferred_cat)
    is_ice_cream = inferred_cat == "Tiefkühl" and bool(
        re.search(
            r"\b(?:joghurt\s*eis|joghurt-eis|joghurteis|fruchteis|milcheis|speiseeis|eiscreme|stieleis|eis\s+am\s+stiel|frozen\s+yogurt)\b",
            name or "",
            re.IGNORECASE,
        )
    )
    is_fresh_bleed = cur == "Frisch & Gemüse"
    is_dry_bleed = inferred_cat == "Trocken & Konserven" and cur in ("Kühlung (Milch/Fleisch/Tofu)", "Tiefkühl")
    is_asia_bleed = inferred_cat == "Asia / Spezial" and cur in (
        "Kühlung (Milch/Fleisch/Tofu)",
        "Frisch & Gemüse",
        "Snacks & Süßes",
    )
    is_drink_bleed = inferred_cat == "Getränke" and cur in (
        "Snacks & Süßes",
        "Trocken & Konserven",
        "Frisch & Gemüse",
        "Kühlung (Milch/Fleisch/Tofu)",
    )
    is_snack_bleed = inferred_cat == "Snacks & Süßes" and cur in (
        "Kühlung (Milch/Fleisch/Tofu)",
        "Frisch & Gemüse",
    )

    if any((is_food_vs_nonfood, is_nonfood_bucket, is_ice_cream, is_fresh_bleed, is_dry_bleed, is_asia_bleed, is_drink_bleed, is_snack_bleed)):
        return inferred_cat
    return cur

