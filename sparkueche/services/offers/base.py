"""Gemeinsame Typen, Markt-Normalisierung und wortgrenzen-sichere 6-Kategorien-Klassifikation für Angebote."""

from __future__ import annotations

import re
from dataclasses import dataclass


def _normalize_classify_text(text: str) -> str:
    s = (text or "").replace("\u00ad", "")  # Soft hyphens (z. B. "Lamm\u00ad-Medaillons")
    s = re.sub(r"[\u00a0\u2007\u202f]", " ", s)
    s = re.sub(r"[\u2010-\u2015\u2212]", "-", s)
    return re.sub(r"\s+", " ", s).strip()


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


PET_SUPPLIES_KEYWORDS: tuple[str, ...] = (
    "katzenfutter",
    "katzennahrung",
    "katzennassfutter",
    "katzen nassfutter",
    "katzentrockenfutter",
    "katzentrockennahrung",
    "katzenstreu",
    "katzensnack",
    "katzensnacks",
    "katzenleckerli",
    "hundefutter",
    "hundenahrung",
    "hundenassfutter",
    "hunde nassfutter",
    "hundetrockenfutter",
    "hundetrockennahrung",
    "hundesnack",
    "hundesnacks",
    "hundekotbeutel",
    "hundehalsband",
    "hundeleine",
    "hundebett",
    "hundespielzeug",
    "katzenspielzeug",
    "tiernahrung",
    "tierfutter",
    "vogelfutter",
    "meisenknödel",
    "nagerfutter",
    "alleinfuttermittel",
    "ergänzungsfuttermittel",
    "kratzbaum",
    "kaustangen",
    "kauknochen",
    "knuspertaschen",
    "schleckerli",
    "leckerli",
    "leckerlies",
    "sheba",
    "whiskas",
    "purina",
    "purina one",
    "purina felix",
    "felix katze~",
    "felix katzennassfutter",
    "felix so gut wie es aussieht",
    "felix doppelt lecker",
    "felix in gelee",
    "felix in soße",
    "felix knackits",
    "felix crispies",
    "felix soup",
    "felix sensations",
    "cachet",
    "romeo",
    "dokas",
    "saftige brocken",
    "multifit",
    "dreamies",
    "pedigree",
    "vitakraft",
    "gourmet gold",
    "gourmet perle",
    "winston katze",
    "winston katzen",
    "winston hund",
    "max & mila",
    "max & mila's world",
    "kitekat",
    "cesar",
    "frolic",
    "chappi",
    "brekkies",
    "animonda",
    "perfect fit",
    "dein bestes",
    "royal canin",
    "josera",
    "bozita",
    "miamor",
    "schmusy",
)

CULINARY_HERB_KEYWORDS: tuple[str, ...] = (
    "petersilie",
    "schnittlauch",
    "basilikum",
    "koriander",
    "dill",
    "minze",
    "pfefferminze",
    "rosmarin",
    "thymian",
    "oregano",
    "salbei",
    "majoran",
    "bärlauch",
    "estragon",
    "kerbel",
    "liebstöckel",
    "zitronenmelisse",
    "kresse",
    "gartenkresse",
    "brunnenkresse",
    "küchenkräuter",
    "kräutertopf",
    "kräuterbund",
    "lorbeerblätter",
    "lorbeer",
    "suppengrün",
    "bio kräuter",
    "frische kräuter",
    "italienische kräuter",
    "festtagskräuter",
    "gewürzkräuter",
    "kräutermischung",
    "kräuter-trio",
)

GARDEN_SUBSTRATE_GUARD_KEYWORDS: tuple[str, ...] = (
    "saatgut",
    "samenset",
    "blumenkasten",
    "blumenerde",
    "pflanzerde",
    "kräutererde",
    "anzuchterde",
    "dünger",
    "flüssigdünger",
)

ORNAMENTAL_PLANT_KEYWORDS: tuple[str, ...] = (
    "weihnachtsstern",
    "princettia",
    "weihnachtskaktus",
    "schmetterlingsorchidee",
    "orchidee",
    "phalaenopsis",
    "christrose",
    "amaryllis",
    "hyazinthe",
    "hyazinthen",
    "flamingoblume",
    "anthurie",
    "alpenveilchen",
    "cyclamen",
    "kalanchoe",
    "picea",
    "picea-bäumchen",
    "zuckerhutfichte",
    "nordmanntanne",
    "topftanne",
    "weihnachtsbaum",
    "christbaum",
    "adventskranz",
    "türkranz",
    "blumenstrauß",
    "rosenstrauß",
    "tulpenstrauß",
    "schnittblumen",
    "blumenzwiebeln",
    "blumenerde",
    "pflanzerde",
    "blumentopf",
    "pflanztopf",
    "blumenkasten",
    "zimmerpflanze",
    "topfpflanze",
    "grünpflanze",
    "pflanze",
    "pflanzen",
    "sukkulente",
    "kakteen",
    "kaktus",
    "rasensamen",
    "rasendünger",
    "gartendünger",
    "dünger",
    "gießkanne",
    "gartenschlauch",
    "gartenschere",
)

SNACK_KEYWORDS: tuple[str, ...] = (
    "chips",
    "~chips",
    "kartoffelchips",
    "kesselchips",
    "tortilla chips",
    "nachos",
    "flips",
    "erdnussflips",
    "salzstangen",
    "salzbrezeln",
    "salzgebäck",
    "knabber",
    "knabbermix",
    "popcorn",
    "cracker",
    "cheez-it",
    "nic nac",
    "nic nac's",
    "pretzel",
    "schokolade",
    "~schokolade",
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
    "~pudding",
    "grand dessert",
    "mousse au chocolat",
    "mousse",
    "crème brûlée",
    "creme brulee",
    "tiramisu",
    "panna cotta",
    "cannoli",
    "milchreis",
    "grießbrei",
    "nutella",
    "nuss-nougat-creme",
    "nuss-nougat",
    "haselnusscreme",
    "schokocreme",
    "schokoaufstrich",
    "pralinen",
    "pralinés",
    "praline",
    "mon chéri",
    "mon cheri",
    "küsschen",
    "ferrero",
    "duplo",
    "kinder bueno",
    "kinder pingui",
    "kinder riegel",
    "kinder schokolade",
    "kinder country",
    "milchschnitte",
    "maxi king",
    "hanuta",
    "knoppers",
    "toffifee",
    "merci",
    "lindor",
    "ritter sport",
    "milka",
    "mixed minis",
    "protein powder",
    "proteinpulver",
    "protein duo",
    "keks",
    "kekse",
    "~kekse",
    "cookies",
    "~cookies",
    "waffeln",
    "waffelröllchen",
    "spekulatius",
    "lebkuchen",
    "dominosteine",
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
    "eis am stiel",
    "stieleis",
    "magnum",
    "cornetto",
    "speiseeis",
    "eiscreme",
    "~eiscreme",
    "joghurteis",
    "joghurt eis",
    "fruchteis",
    "milcheis",
    "wassereis",
    "softeis",
    "sorbet",
)

FOOD_PLANT_MILK_KEYWORDS: tuple[str, ...] = (
    "hafermilch",
    "haferdrink",
    "sojamilch",
    "sojadrink",
    "mandelmilch",
    "mandeldrink",
    "kokosdrink",
    "reisdrink",
    "erbsendrink",
    "cashewdrink",
    "vollmilch",
    "frischmilch",
    "h-milch",
    "weidemilch",
    "alpenmilch",
    "buttermilch",
    "fruchtbuttermilch",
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
    "lipton",
    "near water",
    "energy drink",
    "red bull",
    "monster energy",
    "orangensaft",
    "apfelsaft",
    "multivitaminsaft",
    "multi-vitamin",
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
    "~bier",
    "pils",
    "pilsener",
    "weizenbier",
    "weißbier",
    "helles",
    "export",
    "kölsch",
    "altbier",
    "radler",
    "malzbier",
    "malzgetränk",
    "karamalz",
    "vitamalz",
    "craft beer",
    "mexican beer",
    "premium lager",
    "krombacher",
    "bitburger",
    "warsteiner",
    "veltins",
    "jever",
    "paulaner",
    "erdinger",
    "franziskaner",
    "augustiner",
    "könig ludwig",
    "carlsberg",
    "wein",
    "rotwein",
    "weißwein",
    "roséwein",
    "rosewein",
    "glühwein",
    "landwein",
    "qualitätswein",
    "weinfreunde",
    "riesling",
    "chardonnay",
    "merlot",
    "spätburgunder",
    "grauburgunder",
    "grauer burgunder",
    "weißburgunder",
    "weißer burgunder",
    "weisser burgunder",
    "dornfelder",
    "trollinger",
    "primitivo",
    "lugana",
    "sauvignon blanc",
    "pinot grigio",
    "prosecco",
    "sekt",
    "secco",
    "champagner",
    "cava",
    "crémant",
    "cremant",
    "aperol",
    "aperitif",
    "aperitivo",
    "lillet",
    "ramazzotti",
    "amaro",
    "grappa",
    "cognac",
    "gin",
    "vodka",
    "wodka",
    "whisky",
    "whiskey",
    "rum",
    "havana club",
    "likör",
    "~likör",
    "eierlikör",
    "vodkalikör",
    "baileys",
    "jägermeister",
    "kaffee",
    "~kaffee",
    "kaffeebohnen",
    "bohnenkaffee",
    "filterkaffee",
    "kaffeepads",
    "kaffeekapseln",
    "coffee balls",
    "coffeeb",
    "espresso",
    "cappuccino",
    "latte macchiato",
    "eiskaffee",
    "jacobs krönung",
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
    "frischer kakao",
    "kaba",
    "nesquik",
    "smoothie",
    "trinkjoghurt",
    "actimel",
    "sirup",
)

NON_BEVERAGE_COOKING_GUARD_KEYWORDS: tuple[str, ...] = (
    "zitronensaft",
    "limettensaft",
    "tomatensaft",
    "weißweinessig",
    "rotweinessig",
    "weinessig",
    "rotweinsauce",
    "rotweinsoße",
    "weißweinsauce",
    "weißweinsoße",
    "rotweinjus",
    "weißweinjus",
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
    "saftschinken",
    "backkakao",
    "kakaopulver",
    "kokoswasser",
    "rosenwasser",
    "mineralwasserbad",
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
    "waschkapseln",
    "waschcaps",
    "~megaperls",
    "megaperls",
    "weichspüler",
    "~weichspüler",
    "wäscheduft",
    "wäscheparfüm",
    "~wäscheparfüm",
    "fleckensalz",
    "fleckenentferner",
    "wäschebleiche",
    "farbfangtücher",
    "schmutzfangtücher",
    "fangtücher",
    "gallseife",
    "spülmaschinentabs",
    "spülmaschinencaps",
    "geschirrspültabs",
    "geschirrspülcaps",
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
    "wc frisch",
    "wc-frisch",
    "duftspüler",
    "~duftspüler",
    "kraft-aktiv-duftspüler",
    "glasreiniger",
    "bodenreiniger",
    "holzreiniger",
    "hygienereiniger",
    "backofenreiniger",
    "edelstahlreiniger",
    "kühlschrankreiniger",
    "~reiniger",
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
    "geruchsabsorber",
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
    "putzschwamm",
    "topfschwamm",
    "schwamm",
    "schwämme",
    "mikrofasertuch",
    "mikrofasertücher",
    "reinigungstücher",
    "bodenwischtücher",
    "wischtuch",
    "wischtücher",
    "putzlappen",
    "wischmopp",
    "staubmagnet",
    "swiffer",
    "besen",
    "kehrblech",
    "wäscheständer",
    "wäscheklammern",
    "staubsaugerbeutel",
    "raumerfrischer",
    "lufterfrischer",
    "~lufterfrischer",
    "raumduft",
    "raumspray",
    "duftstecker",
    "duftspray",
    "febreze",
    "airwick",
    "air wick",
    "glade",
    "persil",
    "ariel",
    "domol",
    "denkmit",
    "sagrotan",
    "meister proper",
    "cillit bang",
    "bref",
    "finish",
    "somat",
    "pril",
    "frosch",
    "lenor",
    "vernel",
    "kuschelweich",
    "softlan",
    "perwoll",
    "spee",
    "weißer riese",
    "coral",
    "tandil",
    "formil",
    "calgon",
    "dr. beckmann",
    "pfandflasche",
)

DRUGSTORE_KEYWORDS: tuple[str, ...] = (
    "shampoo",
    "~shampoo",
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
    "ansatzset",
    "keratin color",
    "duschgel",
    "~duschgel",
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
    "bodyspray",
    "body spray",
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
    "glow serum",
    "peptide glow serum",
    "hyaluron",
    "retinol",
    "lippenpflege",
    "lippenbalsam",
    "labello",
    "zahnpasta",
    "zahncreme",
    "zahnbürste",
    "aufsteckbürsten",
    "mundspülung",
    "listerine",
    "elmex",
    "aronal",
    "meridol",
    "sensodyne",
    "oral-b",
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
    "actigel",
    "multi-gyn",
    "nagelpilz~",
    "fußpilz~",
    "fusspilz~",
    "kontaktlinsenlösung",
    "pflaster",
    "wundpflaster",
    "händedesinfektion",
    "desinfektionsgel",
    "parfüm",
    "eau de toilette",
    "eau de parfum",
    "duftset",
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
    "nahrungsergänzung",
    "balea",
    "alverde",
    "isana",
    "schaebens",
    "ebelin",
    "nø cosmetics",
    "head & shoulders",
    "pantene",
    "gliss kur",
    "elvital",
    "syoss",
    "schauma",
    "nivea",
    "axe bodyspray",
    "kneipp",
    "tetesept",
    "sebamed",
    "garnier",
    "cien",
    "taft",
    "schwarzkopf",
    "bebe",
    "tangle teezer",
    "invisibobble",
    "cremedusche",
    "duschschaum",
    "haarschneider",
    "bartschneider",
    "g.bellini",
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
    "hackmesser",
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
    "frischebox",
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
    "mixbecher",
    "messbecher",
    "zahnputzbecher",
    "trinkglas",
    "trinkgläser",
    "weinglas",
    "weingläser",
    "bierglas",
    "biergläser",
    "wasserglas",
    "wassergläser",
    "kaffeeglas",
    "kaffeegläser",
    "sektglas",
    "sektgläser",
    "longdrinkgläser",
    "gläserset",
    "suppenteller",
    "essteller",
    "speiseteller",
    "frühstücksteller",
    "kuchenteller",
    "tellerset",
    "geschirrset",
    "essgeschirr",
    "tafelservice",
    "kaffeeservice",
    "salatschüssel",
    "rührschüssel",
    "müslischüssel",
    "schüsselset",
    "dipschale",
    "dipschalen",
    "müslischale",
    "salatschale",
    "servierschale",
    "besteck",
    "besteckset",
    "kaffeekanne",
    "tee-ei",
    "eiswürfelform",
    "wasserfilter",
    "filterkartusche",
    "filterkartuschen",
    "brita",
    "maxtra",
    "sodastream",
    "co2-zylinder",
    "tauschzylinder",
    "wärmflasche",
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
    "multizerkleinerer",
    "zerkleinerer",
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
    "duftkerzen",
    "stumpenkerze",
    "stumpenkerzen",
    "stabkerze",
    "stabkerzen",
    "kerze",
    "kerzen",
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
    "~joghurt",
    "yoghurt",
    "almighurt",
    "activia",
    "froop",
    "schmand",
    "quark",
    "magerquark",
    "speisequark",
    "skyr",
    "kefir",
    "buttermilch",
    "fruchtbuttermilch",
    "schlagsahne",
    "sahne",
    "crème fraîche",
    "creme fraiche",
    "creme vega",
    "creme cuisine",
    "kochcreme",
    "saure sahne",
    "mascarpone",
    "ricotta",
    "mozzarella",
    "frischkäse",
    "frischkäsezubereitung",
    "philadelphia",
    "exquisa",
    "buko",
    "miree",
    "bressot",
    "almette",
    "burrata",
    "hüttenkäse",
    "butter",
    "~butter",
    "kerrygold",
    "margarine",
    "käse",
    "~käse",
    "gouda",
    "edamer",
    "emmentaler",
    "parmesan",
    "parmigiano",
    "comté",
    "comte",
    "manchego",
    "ziegenrolle",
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
    "kokosdrink",
    "reisdrink",
    "erbsendrink",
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
    "rubin licht",
    "dauerbrenner",
    "grablicht",
    "taschenlampe",
    "kopfhörer",
    "in-ear",
    "bluetooth-lautsprecher",
    "bt-lautsprecher",
    "lautsprecher",
    "lautspecher",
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
    "bohrlochfülle",
    "wasserwaage",
    "maßband",
    "zollstock",
    "klebeband",
    "panzertape",
    "malerkrepp",
    "sekundenkleber",
    "heißklebepistole",
    "farbrolle",
    "waschbeckenstöpsel",
    "abflussstöpsel",
    "motoröl",
    "liqui moly",
    "scheibenfrostschutz",
    "frostschutzmittel",
    "scheibenwischer",
    "warnweste",
    "feuerwerk",
    "~feuerwerk",
    "feuerwerksbatterie",
    "feuerwerksortiment",
    "verbund-feuerwerk",
    "leuchtfeuerwerk",
    "tischfeuerwerk",
    "~raketen",
    "raketensortiment",
    "raketen-set",
    "kanonenschläge",
    "china böller",
    "china-böller",
    "böller",
    "knicklicht",
    "knicklichter",
    "wunderkerzen",
    "feuerzeug",
    "feuerzeuge",
    "stabfeuerzeug",
    "megalighter",
    "feuerlöscher",
    "pulverfeuerlöscher",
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
    "creolen",
    "ohrringe",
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
    "plüschtier",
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
    "eshop card",
    "e-shop card",
    "geschenkkarte",
    "gutscheinkarte",
    "guthabenkarte",
    "prepaid smart",
    "allnet flat",
    "sockenwolle",
    "strickwolle",
    "fortissima",
    "wolle",
    "haarklammer",
)

NON_FOOD_KEYWORDS: tuple[str, ...] = (
    *PET_SUPPLIES_KEYWORDS,
    *ORNAMENTAL_PLANT_KEYWORDS,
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
    "hollandaise",
    "~sauce",
    "~soße",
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
    "petersilie",
    "schnittlauch",
    "basilikum",
    "koriander",
    "dill",
    "rosmarin",
    "thymian",
    "oregano",
    "salbei",
    "apfel",
    "äpfel",
    "tafeläpfel",
    "birne",
    "birnen",
    "tafelbirnen",
    "banane",
    "bananen",
    "zitrone",
    "limette",
    "limone",
    "limonen",
    "orange",
    "orangen",
    "riesenorangen",
    "avocado",
    "erdbeeren",
    "blaubeeren",
    "weintrauben",
    "trauben",
    "fleisch",
    "~fleisch",
    "hackfleisch",
    "rinderhack",
    "schwein",
    "schweinefilet",
    "schweineschnitzel",
    "schweinenacken",
    "schnitzel",
    "rinder-rouladen",
    "~rouladen",
    "~braten",
    "lamm-medaillons",
    "lamm-hüfte",
    "hähnchen",
    "hähnchenbrust",
    "pute",
    "wurst",
    "~wurst",
    "schinken",
    "~schinken",
    "speck",
    "bacon",
    "salami",
    "lachs",
    "~lachs",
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
    "mayonnaise",
    "salatcreme",
    "essig",
    "balsamico",
    "salz",
    "pfeffer",
    "gewürz",
)

_PET_SUPPLIES_RE = _build_boundary_regex(PET_SUPPLIES_KEYWORDS)
_CULINARY_HERB_RE = _build_boundary_regex(CULINARY_HERB_KEYWORDS)
_GARDEN_SUBSTRATE_GUARD_RE = _build_boundary_regex(GARDEN_SUBSTRATE_GUARD_KEYWORDS)
_ORNAMENTAL_PLANTS_RE = _build_boundary_regex(ORNAMENTAL_PLANT_KEYWORDS)
_KAKTUSFEIGE_GUARD_RE = _build_boundary_regex(("kaktusfeige", "kaktusfeigen"))

_HOUSEHOLD_RE = _build_boundary_regex(HOUSEHOLD_KEYWORDS)
_DRUGSTORE_RE = _build_boundary_regex(DRUGSTORE_KEYWORDS)
_KITCHEN_HOME_RE = _build_boundary_regex(KITCHEN_HOME_KEYWORDS)
_TECH_LEISURE_RE = _build_boundary_regex(TECH_LEISURE_KEYWORDS)
_SNACK_RE = _build_boundary_regex(SNACK_KEYWORDS)
_FOOD_PLANT_MILK_RE = _build_boundary_regex(FOOD_PLANT_MILK_KEYWORDS)
_DRINK_RE = _build_boundary_regex(DRINK_KEYWORDS)
_NON_BEVERAGE_COOKING_GUARD_RE = _build_boundary_regex(NON_BEVERAGE_COOKING_GUARD_KEYWORDS)
_FOOD_DAIRY_GUARD_RE = _build_boundary_regex(FOOD_DAIRY_GUARD_KEYWORDS)
_COOKING_STAPLE_RE = _build_boundary_regex(COOKING_STAPLE_GUARD_KEYWORDS)

_COMPOUND_ICE_CREAM_RE = re.compile(
    r"(?:^|[^a-zäöüß0-9])(?:[a-zäöüß]+-eis|eis-(?!salat|bein|würfel)[a-zäöüß]+)(?=$|[^a-zäöüß0-9])",
    re.IGNORECASE,
)

_BARE_PAN_WORD_RE = re.compile(r"(?:^|[^a-zäöüß0-9])pfanne(?:n)?(?=$|[^a-zäöüß0-9])", re.IGNORECASE)
_PAN_COOKWARE_HINT_RE = re.compile(
    r"(?:^|[^a-zäöüß0-9])(?:aluguss|edelstahl|gusseisen|induktion|antihaft|beschichtet|glasdeckel|stiel|cm|ø|tefal|wmf|fissler|zwilling|silit|berndes|schulte-ufer)(?=$|[^a-zäöüß0-9])",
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
        "schupfnudelpfanne",
        "spätzlepfanne",
        "paellapfanne",
    )
)

_BARE_TEEKANNE_WORD_RE = re.compile(r"(?:^|[^a-zäöüß0-9])teekanne(?=$|[^a-zäöüß0-9])", re.IGNORECASE)
_TEEKANNE_HARDWARE_HINT_RE = re.compile(
    r"(?:^|[^a-zäöüß0-9])(?:edelstahl|gusseisen|porzellan|keramik|borosilikat|glas|stövchen|siebeinsatz|teezubereiter|crofton|ambiano|silvercrest|wmf|kela|cm|ø)(?=$|[^a-zäöüß0-9])",
    re.IGNORECASE,
)
_TEEKANNE_TEA_HINT_RE = re.compile(
    r"(?:^|[^a-zäöüß0-9])(?:tee|teebeutel|aufguss|kräuter|früchte|kamille|pfefferminz|fenchel|salbei|grüntee|schwarztee|rooibos|chai|ingwer|harmonie|fix|beutel)(?=$|[^a-zäöüß0-9])",
    re.IGNORECASE,
)

_UMBRELLA_RAW_CATEGORY_SEGMENTS = frozenset(
    {
        "lebensmittel und getränke",
        "lebensmittel & getränke",
        "lebensmittel und getraenke",
        "lebensmittel & getraenke",
        "lebensmittel",
        "nahrungsmittel",
        "essen & trinken",
        "essen und trinken",
        "produkte",
        "marken",
        "marken lebensmittel",
        "marken bio",
        "sortiment",
        "aktionen",
        "angebote",
        "highlight",
        "highlights",
        "xmas",
        "weihnachten",
        "silvester",
        "ostern",
        "veganes",
        "vegetarisches",
        "bio",
        "saison",
    }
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


def _is_cookware_teapot(text: str) -> bool:
    if not _BARE_TEEKANNE_WORD_RE.search(text):
        return False
    if _TEEKANNE_TEA_HINT_RE.search(text):
        return False
    return bool(_TEEKANNE_HARDWARE_HINT_RE.search(text))


def _is_kitchen_home_nonfood(text: str) -> bool:
    norm = _normalize_classify_text(text)
    return bool(_KITCHEN_HOME_RE.search(norm) or _is_cookware_pan(norm) or _is_cookware_teapot(norm))


def _is_ornamental_plant(text: str) -> bool:
    norm = _normalize_classify_text(text)
    if not _ORNAMENTAL_PLANTS_RE.search(norm):
        return False
    if _KAKTUSFEIGE_GUARD_RE.search(norm):
        return False
    if _CULINARY_HERB_RE.search(norm) and not _GARDEN_SUBSTRATE_GUARD_RE.search(norm):
        return False
    return True


def _is_culinary_herb_food(text: str) -> bool:
    norm = _normalize_classify_text(text)
    if not _CULINARY_HERB_RE.search(norm):
        return False
    if _GARDEN_SUBSTRATE_GUARD_RE.search(norm):
        return False
    if _DRUGSTORE_RE.search(norm) or _HOUSEHOLD_RE.search(norm):
        return False
    if _DRINK_RE.search(norm) and not _NON_BEVERAGE_COOKING_GUARD_RE.search(norm):
        return False
    return True


def is_non_food_offer(text: str) -> bool:
    s = _normalize_classify_text(text)
    if not s:
        return False
    return bool(
        _PET_SUPPLIES_RE.search(s)
        or _HOUSEHOLD_RE.search(s)
        or _KITCHEN_CONSUMABLES_RE.search(s)
        or _DRUGSTORE_RE.search(s)
        or _is_kitchen_home_nonfood(s)
        or _is_ornamental_plant(s)
        or _TECH_LEISURE_RE.search(s)
    )


def _is_snack_or_dessert(text: str) -> bool:
    return bool(_SNACK_RE.search(text) or _COMPOUND_ICE_CREAM_RE.search(text))


def is_snack_or_drink_offer(text: str) -> bool:
    s = _normalize_classify_text(text)
    if not s or is_non_food_offer(s):
        return False
    if _is_snack_or_dessert(s):
        return True
    return bool(_DRINK_RE.search(s) and not _NON_BEVERAGE_COOKING_GUARD_RE.search(s) and not _FOOD_PLANT_MILK_RE.search(s))


def _classify_raw_category_segment(
    seg: str,
    *,
    has_cooking_food_signal: bool,
    is_culinary_herb: bool,
) -> str | None:
    low = seg.strip().lower()
    if not low or low in _UMBRELLA_RAW_CATEGORY_SEGMENTS:
        return None

    if re.search(
        r"\b(?:katzenfutter|hundefutter|hundezubehör|katzenzubehör|tierbedarf|tiernahrung|tierfutter|haustier|alleinfuttermittel)\b",
        low,
        re.IGNORECASE,
    ):
        return "Technik, Freizeit & Sonstiges"

    if re.search(
        r"\b(?:waschmittel|putzmittel|reinigung|reinigen|spülmittel|lufterfrischer|müllbeutel|müllentsorgung|toilettenpapier|küchenrolle|servietten|haushalt\s*&\s*reinigung|sanitär)\b",
        low,
        re.IGNORECASE,
    ) or (low == "haushalt" and not has_cooking_food_signal):
        return "Haushalt & Reinigung"

    if re.search(
        r"\b(?:drogerie|kosmetik|körperpflege|hygiene|duschgel|haarpflege|gesichtspflege|zahngesundheit|damenhygiene|deo|haarentfernung|rasierer|lippenstifte|damen\s+düfte|herren\s+düfte|duftsets|nahrungsergänzung|erkältungsmittel|nagelpflegeartikel|schmuck|drogerie\s*&\s*pflege)\b",
        low,
        re.IGNORECASE,
    ):
        return "Drogerie & Pflege"

    if not has_cooking_food_signal and re.search(
        r"\b(?:küche\s*&\s*wohnen|kueche\s*&\s*wohnen|essgeschirr|aufbewahrungsbehälter|filtersysteme|küchengeräte|haushaltswaren|küchenhelfer|kochgeschirr|geschirr|wohnen|möbel|heimtextilien|dekoration|kerzen|weihnachtsdeko)\b",
        low,
        re.IGNORECASE,
    ):
        return "Küche & Wohnen"

    if re.search(
        r"\b(?:technik|elektronik|gesundheitselektronik|freizeit|werkzeug|baumarkt|farben|auto|brennstoffe|feuerwerk|lampen|leuchten|arbeitsbekleidung|bekleidung|mode|pullover|schuhe|socken|unterwäsche|sport|spiele|spielwaren|plüschtiere|bausteine|non-food|nonfood)\b",
        low,
        re.IGNORECASE,
    ):
        return "Technik, Freizeit & Sonstiges"

    if re.search(r"\b(?:garten|gartenpflanzen|gartenbepflanzung|zimmerpflanzen|pflanzen)\b", low, re.IGNORECASE):
        if is_culinary_herb or has_cooking_food_signal:
            return None
        return "Technik, Freizeit & Sonstiges"

    if re.search(
        r"\b(?:snacks\s*&\s*getränke|snacks\s*&\s*getraenke|snacks|knabbereien|salzgebäck|chips|süßwaren|süßigkeiten|schokoladen|schokolade|schokoaufstrich|kekse|fruchtgummi|kaffee|tee|softdrinks|wasser|bier|wein|rotweine|weissweine|weißweine|roséweine|sekt|champagner|cava|liköre|wodka|cocktails|spirituosen|alkohol|eis|speiseeis|desserts|getränke|getraenke)\b",
        low,
        re.IGNORECASE,
    ):
        return None if has_cooking_food_signal else "Snacks & Getränke"

    if re.search(
        r"\b(?:käse|hartkäse|weichkäse|schnittkäse|joghurt|milch|butter|eier|wurst|würste|schinken|salami|fleisch|rindfleisch|schweinefleisch|geflügel|wildfleisch|hackfleisch|mariniertes\s+fleisch|tiefkühlfleisch|tiefkühlgerichte|frischfisch|räucherfisch|meeresfrüchte|fischkonserven|gemüsekonserven|obst|gemüse|beeren|melonen|zitrusfrüchte|exotische\s+früchte|trockenobst|paprika|tomaten|salate\s+und\s+blattgemüse|wurzelgemüse|zwiebeln\s+und\s+knoblauch|nudeln|eier-teigwaren|teigwaren|reis|mehl|backzubehör|fonds|soßen|hollandaise|pesto|dips|salatdressing|essig\s+und\s+balsamico|öle\s+und\s+fette|gewürzmischungen|salz|honig|marmeladen|herzhafte\s+aufstriche|brot|antipasti|babynahrung|instantgerichte|kartoffelgerichte|nüsse)\b",
        low,
        re.IGNORECASE,
    ):
        return "Kochen"

    return None


def _classify_raw_offer_category_hint(
    raw_category: str,
    *,
    has_cooking_food_signal: bool,
    is_culinary_herb: bool,
) -> str | None:
    cleaned = _normalize_classify_text(raw_category)
    if not cleaned:
        return None
    segments = [s.strip() for s in re.split(r"\s*(?:>|\||/|;|,)\s*", cleaned) if s.strip()]
    for seg in reversed(segments):
        match = _classify_raw_category_segment(
            seg,
            has_cooking_food_signal=has_cooking_food_signal,
            is_culinary_herb=is_culinary_herb,
        )
        if match:
            return match
    return _classify_raw_category_segment(
        cleaned,
        has_cooking_food_signal=has_cooking_food_signal,
        is_culinary_herb=is_culinary_herb,
    )


def classify_offer_category(product: str, raw_category: str = "", unit: str = "") -> str:
    """Klassifiziert ein Angebot deterministisch und produktnamen-basiert in die 6 SparKüche-Kategorien."""
    product_text = _normalize_classify_text(product)
    unit_text = _normalize_classify_text(unit)
    combined = f"{product_text} {unit_text}".strip()

    # 1. Produkt-/Einheiten-Non-Food zuerst (Tierfutter -> Haushalt -> Drogerie -> Küche -> Zierpflanzen/Technik)
    if _PET_SUPPLIES_RE.search(combined):
        return "Technik, Freizeit & Sonstiges"
    if _HOUSEHOLD_RE.search(combined) or _KITCHEN_CONSUMABLES_RE.search(combined):
        return "Haushalt & Reinigung"
    if _DRUGSTORE_RE.search(combined):
        return "Drogerie & Pflege"
    if _is_kitchen_home_nonfood(combined):
        return "Küche & Wohnen"
    if _is_ornamental_plant(combined) or _TECH_LEISURE_RE.search(combined):
        return "Technik, Freizeit & Sonstiges"

    is_culinary_herb = _is_culinary_herb_food(combined)
    is_plant_milk = bool(_FOOD_PLANT_MILK_RE.search(combined))
    is_non_bev_cooking = bool(_NON_BEVERAGE_COOKING_GUARD_RE.search(combined))

    # 2. Eindeutige Tiernahrung/Feuerwerk-Blattkategorie aus Feed prüfen
    if raw_category and re.search(
        r"\b(?:katzenfutter|hundefutter|tiernahrung|tierbedarf|alleinfuttermittel|feuerwerk)\b",
        raw_category,
        re.IGNORECASE,
    ):
        raw_nf = _classify_raw_offer_category_hint(
            raw_category,
            has_cooking_food_signal=False,
            is_culinary_herb=is_culinary_herb,
        )
        if raw_nf == "Technik, Freizeit & Sonstiges":
            return raw_nf

    # 3. Klare Snacks, Desserts, Eis & Getränke (nach Non-Food, Pflanzenmilch & Koch-Guards)
    if _is_snack_or_dessert(combined):
        return "Snacks & Getränke"
    if _DRINK_RE.search(combined) and not is_non_bev_cooking and not is_plant_milk:
        return "Snacks & Getränke"

    # 4. Erkannte Koch- & Frische-Lebensmittel durch laute Prospekt-Tags nicht umbiegen lassen
    has_food_signal = bool(
        is_culinary_herb
        or _FOOD_DAIRY_GUARD_RE.search(combined)
        or _COOKING_STAPLE_RE.search(combined)
        or is_non_bev_cooking
    )
    if has_food_signal:
        return "Kochen"

    # 5. Hierarchische Prospekt-Kategorie nur als Fallback für unklare Produktnamen nutzen
    from_raw = _classify_raw_offer_category_hint(
        raw_category,
        has_cooking_food_signal=False,
        is_culinary_herb=is_culinary_herb,
    )
    if from_raw:
        return from_raw

    return "Kochen"


def is_non_food_category(category: str) -> bool:
    return (category or "").strip() in (
        "Haushalt & Reinigung",
        "Drogerie & Pflege",
        "Küche & Wohnen",
        "Technik, Freizeit & Sonstiges",
    )


KITCHEN_CONSUMABLE_KEYWORDS: tuple[str, ...] = (
    "gefrierbeutel",
    "zip-beutel",
    "alufolie",
    "frischhaltefolie",
    "backpapier",
    "butterbrotpapier",
    "kaffeefilter",
    "filtertüten",
    "teefilter",
    "einweghandschuhe",
    "haushaltshandschuhe",
    "spießchen",
    "schaschlikspieße",
    "zahnstocher",
    "eiswürfelbeutel",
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
        "frites",
        "kroketten",
        "beeren-mix tk",
        "beerenmix tk",
        "spinat tk",
        "rahmspinat",
        "erbsen tk",
        "pfannengemüse",
        "tk-gemüse",
        "naturgemüse",
        "königsgemüse",
        "rahm-königsgemüse",
        "gemüsepfanne",
        "asiapfanne",
        "fischstäbchen",
        "backfisch",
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
        "softeis",
        "speiseeis",
        "eiscreme",
        "~eiscreme",
        "frozen yogurt",
        "sorbet",
        "magnum",
        "cornetto",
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
        "nuoc mam",
        "sriracha",
        "sweet chili",
        "chilisauce",
        "chilisoße",
        "sambal",
        "sambal oelek",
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
        "laksa",
        "kimchi",
        "miso",
        "misopaste",
        "nori",
        "seetang",
        "wakame",
        "kombu",
        "udon",
        "ramen",
        "ramyun",
        "buldak",
        "soba",
        "reisnudeln",
        "glasnudeln",
        "mie-nudeln",
        "mienudeln",
        "reispapier",
        "sushireis",
        "gochujang",
        "ssamjang",
        "doenjang",
        "wasabi",
        "reisessig",
        "mirin",
        "shaoxing",
        "pak choi",
        "bok choy",
        "shiitake",
        "enoki",
        "panko",
        "furikake",
        "togarashi",
        "dashi",
        "edamame",
        "tempeh",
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
        "nudelsoße",
        "pizzasauce",
        "pizzasoße",
        "bolognese",
        "sugo",
        "arrabbiata",
        "marinara",
        "hollandaise",
        "feigen-senfsauce",
        "rotweinsauce",
        "~sauce",
        "~soße",
        "soße",
        "pesto",
        "basilikumpesto",
        "ketchup",
        "senf",
        "mayonnaise",
        "mayo",
        "remoulade",
        "salatcreme",
        "miracel whip",
        "aioli",
        "dressing",
        "essig",
        "~essig",
        "balsamico",
        "apfelessig",
        "weißweinessig",
        "rotweinessig",
        "weinessig",
        "kräuteressig",
        "oliva da cucina",
        "olivenöl",
        "rapsöl",
        "sonnenblumenöl",
        "pflanzenöl",
        "bratöl",
        "leinöl",
        "kokosöl",
        "walnussöl",
        "kürbiskernöl",
        "knoblauchöl",
        "kräuteröl",
        "trüffelöl",
        "speiseöl",
        "butterschmalz",
        "ghee",
        "paprikapulver",
        "knoblauchpulver",
        "zwiebelpulver",
        "chilipulver",
        "currypulver",
        "backkakao",
        "kakaopulver",
        "backpulver",
        "vanillezucker",
        "trockenhefe",
        "gelierzucker",
        "chiliflocken",
        "gewürz",
        "gewürze",
        "pizzagewürz",
        "gerebelt",
        "salz",
        "alpensalz",
        "meersalz",
        "kräutersalz",
        "pfeffer",
        "oregano",
        "kurkuma",
        "kreuzkümmel",
        "zimt",
        "brühe",
        "gemüsebrühe",
        "hühnerbrühe",
        "rinderbrühe",
        "~fond",
        "rinder fond",
        "gemüse fond",
        "spaghetti",
        "penne",
        "fusilli",
        "rigatoni",
        "farfalle",
        "tagliatelle",
        "linguine",
        "lasagne",
        "pasta",
        "nudeln",
        "eiernudeln",
        "knödel",
        "~knödel",
        "kloßteig",
        "klößchen",
        "backmischung",
        "backmischungen",
        "overnight oats",
        "reis",
        "basmatireis",
        "basmati",
        "jasminreis",
        "risottoreis",
        "mehl",
        "weizenmehl",
        "dinkelmehl",
        "speisestärke",
        "haferflocken",
        "müsli",
        "porridge",
        "cornflakes",
        "granola",
        "couscous",
        "bulgur",
        "quinoa",
        "polenta",
        "grieß",
        "paniermehl",
        "semmelbrösel",
        "zucker",
        "puderzucker",
        "linsen",
        "kichererbsen",
        "kidneybohnen",
        "bohnen",
        "zuckermais",
        "gewürzgurken",
        "essiggurken",
        "oliven",
        "apfelmus",
        "tomatensuppe",
        "suppe",
        "eintopf",
        "honig",
        "blütenhonig",
        "ahornsirup",
        "agavendicksaft",
        "marmelade",
        "konfitüre",
        "erdnussbutter",
        "erdnussmus",
        "mandelmus",
        "tahini",
        "mandeln",
        "walnüsse",
        "haselnüsse",
        "cashews",
        "pinienkerne",
        "zitronensaft",
        "limettensaft",
        "tomatensaft",
        "thunfisch",
        "kochwein",
    )
)

_INV_CHILLED_RE = _build_boundary_regex(
    (
        "milch",
        "vollmilch",
        "frischmilch",
        "h-milch",
        "weidemilch",
        "alpenmilch",
        "buttermilch",
        "fruchtbuttermilch",
        "kefir",
        "hafermilch",
        "haferdrink",
        "sojamilch",
        "sojadrink",
        "mandelmilch",
        "mandeldrink",
        "kokosdrink",
        "reisdrink",
        "erbsendrink",
        "joghurt",
        "~joghurt",
        "yoghurt",
        "naturjoghurt",
        "sahnejoghurt",
        "almighurt",
        "activia",
        "froop",
        "quark",
        "magerquark",
        "speisequark",
        "skyr",
        "sahne",
        "schlagsahne",
        "kochcreme",
        "creme cuisine",
        "creme vega",
        "crème fraîche",
        "creme fraiche",
        "schmand",
        "saure sahne",
        "butter",
        "~butter",
        "süßrahmbutter",
        "kräuterbutter",
        "trüffelbutter",
        "kerrygold",
        "margarine",
        "streichfett",
        "griebenschmalz",
        "gänseschmalz",
        "schmalz",
        "frischkäse",
        "frischkäsezubereitung",
        "philadelphia",
        "exquisa",
        "buko",
        "miree",
        "bressot",
        "almette",
        "burrata",
        "hüttenkäse",
        "mascarpone",
        "ricotta",
        "käse",
        "~käse",
        "gouda",
        "edamer",
        "emmentaler",
        "mozzarella",
        "parmesan",
        "parmigiano",
        "grana padano",
        "pecorino",
        "comté",
        "comte",
        "manchego",
        "ziegenrolle",
        "feta",
        "hirtenkäse",
        "cheddar",
        "camembert",
        "brie",
        "halloumi",
        "bergkäse",
        "raclette",
        "reibekäse",
        "pizzakäse",
        "ofenkäse",
        "tofu",
        "räuchertofu",
        "seidentofu",
        "hummus",
        "tzatziki",
        "guacamole",
        "kartoffelsalat",
        "nudelsalat",
        "eiersalat",
        "krautsalat",
        "meistersalat",
        "brotaufstrich",
        "kloßteig",
        "gnocchi",
        "fleisch",
        "~fleisch",
        "hackfleisch",
        "rinderhackfleisch",
        "rinderhack",
        "gemischtes hackfleisch",
        "schwein",
        "schweinefilet",
        "schweineschnitzel",
        "schweinenacken",
        "schnitzel",
        "kotelett",
        "gulasch",
        "rindersteak",
        "rumpsteak",
        "roastbeef",
        "rinder-roastbeef",
        "rinder-rouladen",
        "~rouladen",
        "~braten",
        "lachsbraten",
        "entrecôte",
        "rindfleisch",
        "schweinefleisch",
        "kalbfleisch",
        "kalbs-leber",
        "lammfleisch",
        "lamm-hüfte",
        "lamm-medaillons",
        "lammhaxe",
        "kasseler-nackenscheiben",
        "kasseler-lachsscheiben",
        "minutensteaks",
        "ministeaks",
        "hähnchensteaks",
        "pollo fino",
        "cevapcici",
        "geschnetzeltes",
        "kaninchen",
        "ente",
        "entenbrust",
        "entenschenkel",
        "gans",
        "hafermast~",
        "~gänse",
        "gänsekeulen",
        "gänsebrust",
        "hähnchen",
        "hähnchenbrustfilet",
        "hähnchenbrust",
        "hühnchen",
        "pute",
        "putenbrust",
        "putenschnitzel",
        "puten-innenfilet",
        "innenfilet",
        "wurst",
        "~wurst",
        "bratwurst",
        "bockwurst",
        "würstchen",
        "würstel",
        "frankfurter",
        "bierwurst",
        "lyoner",
        "mortadella",
        "schinken",
        "~schinken",
        "prosciutto",
        "kochschinken",
        "lachsschinken",
        "bierschinken",
        "speck",
        "bacon",
        "salami",
        "~salami",
        "lachs",
        "~lachs",
        "räucherlachs",
        "lachsfilet",
        "forelle",
        "kabeljau",
        "seelachs",
        "hering",
        "heringsfilets",
        "matjes",
        "fisch",
        "garnele",
        "garnelen",
        "prawns",
        "shrimps",
        "octopusarme",
        "ei",
        "eier",
        "freilandeier",
        "bio-eier",
        "pizzateig",
        "blätterteig",
    )
)

_INV_BAKERY_RE = _build_boundary_regex(
    (
        "brot",
        "vollkornbrot",
        "mischbrot",
        "graubrot",
        "bauernbrot",
        "roggenbrot",
        "dinkelbrot",
        "knäckebrot",
        "wasa",
        "toast",
        "toastbrot",
        "sandwichtoast",
        "brötchen",
        "aufbackbrötchen",
        "semmel",
        "semmeln",
        "croissant",
        "laugenstange",
        "laugenbrötchen",
        "brezel",
        "berliner",
        "krapfen",
        "kuchen",
        "zitronenkuchen",
        "marmorkuchen",
        "teilchen",
        "baguette",
        "ciabatta",
        "fladenbrot",
        "naan",
        "pita",
        "tortilla",
        "wrap",
        "wraps",
        "dürüm",
        "burger buns",
        "bäcker",
    )
)

_INV_FRESH_RE = _build_boundary_regex(
    (
        "tomate",
        "tomaten",
        "cherrytomaten",
        "rispentomaten",
        "strauchtomaten",
        "gurke",
        "gurken",
        "salatgurke",
        "minigurke",
        "salat",
        "salatmischung",
        "kopfsalat",
        "eisbergsalat",
        "feldsalat",
        "romana",
        "endivie",
        "chicorée",
        "radicchio",
        "paprika",
        "spitzpaprika",
        "chili",
        "peperoni",
        "jalapeño",
        "karotte",
        "karotten",
        "möhre",
        "möhren",
        "zwiebel",
        "zwiebeln",
        "speisezwiebeln",
        "frühlingszwiebeln",
        "lauchzwiebeln",
        "schalotte",
        "schalotten",
        "knoblauch",
        "kartoffel",
        "kartoffeln",
        "speisekartoffeln",
        "süßkartoffel",
        "süßkartoffeln",
        "brokkoli",
        "broccoli",
        "blumenkohl",
        "rosenkohl",
        "weißkohl",
        "weisskohl",
        "rotkohl",
        "wirsing",
        "spitzkohl",
        "kohlrabi",
        "zucchini",
        "aubergine",
        "fenchel",
        "sellerie",
        "spargel",
        "radieschen",
        "rettich",
        "rote bete",
        "kürbis",
        "hokkaido",
        "pilz",
        "pilze",
        "champignon",
        "champignons",
        "pfifferling",
        "apfel",
        "äpfel",
        "tafeläpfel",
        "birne",
        "birnen",
        "tafelbirnen",
        "banane",
        "bananen",
        "zitrone",
        "zitronen",
        "limette",
        "limetten",
        "limone",
        "limonen",
        "orange",
        "orangen",
        "riesenorangen",
        "mandarine",
        "mandarinen",
        "clementine",
        "grapefruit",
        "traube",
        "trauben",
        "weintrauben",
        "beere",
        "beeren",
        "erdbeere",
        "erdbeeren",
        "blaubeeren",
        "heidelbeeren",
        "himbeeren",
        "brombeeren",
        "kirsche",
        "kirschen",
        "pflaume",
        "pflaumen",
        "zwetschge",
        "pfirsich",
        "nektarine",
        "aprikose",
        "mango",
        "ananas",
        "kiwi",
        "litschi",
        "passionsfrucht",
        "passionsfrüchte",
        "maracuja",
        "kaktusfeige",
        "kaktusfeigen",
        "melone",
        "melonen-mix",
        "wassermelone",
        "honigmelone",
        "avocado",
        "granatapfel",
        "feige",
        "ingwer",
        "zitronengras",
        "petersilie",
        "basilikum",
        "schnittlauch",
        "koriander",
        "dill",
        "minze",
        "rosmarin",
        "thymian",
        "salbei",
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
    text = _normalize_classify_text(name)
    if _PET_SUPPLIES_RE.search(text):
        return ("Küche & Non-Food", 365, True)
    if _DRUGSTORE_RE.search(text) or _HOUSEHOLD_RE.search(text):
        return ("Haushalt & Drogerie", 365, True)
    if (
        _KITCHEN_CONSUMABLES_RE.search(text)
        or _is_kitchen_home_nonfood(text)
        or _is_ornamental_plant(text)
        or _TECH_LEISURE_RE.search(text)
    ):
        return ("Küche & Non-Food", 365, True)
    if (_INV_FROZEN_RE.search(text) or _COMPOUND_ICE_CREAM_RE.search(text)) and not _INV_FROZEN_NON_PIZZA_GUARD_RE.search(text):
        return ("Tiefkühl", 120, True)
    if _INV_ASIA_RE.search(text):
        return ("Asia / Spezial", 180, True)
    is_non_bev = bool(_NON_BEVERAGE_COOKING_GUARD_RE.search(text))
    is_plant_milk = bool(_FOOD_PLANT_MILK_RE.search(text))
    if _DRINK_RE.search(text) and not is_non_bev and not is_plant_milk:
        return ("Getränke", 90, True)
    if _SNACK_RE.search(text):
        return ("Snacks & Süßes", 60, True)
    if _INV_PANTRY_DRY_RE.search(text):
        return ("Trocken & Konserven", 180, True)
    if _INV_CHILLED_RE.search(text):
        return ("Kühlung (Milch/Fleisch/Tofu)", 8, True)
    if _INV_BAKERY_RE.search(text):
        return ("Backwaren & Sonstiges", 5, True)
    if _INV_FRESH_RE.search(text) or _is_culinary_herb_food(text):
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
        or _COMPOUND_ICE_CREAM_RE.search(_normalize_classify_text(name))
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

    if any(
        (
            is_food_vs_nonfood,
            is_nonfood_bucket,
            is_ice_cream,
            is_fresh_bleed,
            is_dry_bleed,
            is_asia_bleed,
            is_drink_bleed,
            is_snack_bleed,
        )
    ):
        return inferred_cat
    return cur
