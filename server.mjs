// server.ts
import "dotenv/config";
import express from "express";
import fs from "fs";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";

// src/lib/categories.ts
function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function normalizeClassifyText(text) {
  return (text || "").replace(/\u00ad/g, "").replace(/[\u00a0\u2007\u202f]/g, " ").replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\s+/g, " ").trim();
}
function buildBoundaryRegex(specs) {
  const parts = specs.map((raw) => raw.trim()).filter(Boolean).map((spec) => {
    const leftOpen = spec.startsWith("~");
    const rightOpen = spec.endsWith("~");
    const core = spec.replace(/^~+|~+$/g, "");
    const escaped = escapeRegex(core).replace(/\\ /g, "[\\s-]+");
    const prefix = leftOpen ? "[a-z\xE4\xF6\xFC\xDF0-9-]*" : "";
    const suffix = rightOpen ? "[a-z\xE4\xF6\xFC\xDF0-9-]*" : "";
    return `${prefix}${escaped}${suffix}`;
  });
  return new RegExp(`(?:^|[^a-z\xE4\xF6\xFC\xDF0-9])(?:${parts.join("|")})(?=$|[^a-z\xE4\xF6\xFC\xDF0-9])`, "i");
}
var PET_SUPPLIES_RE = buildBoundaryRegex([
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
  "meisenkn\xF6del",
  "nagerfutter",
  "alleinfuttermittel",
  "erg\xE4nzungsfuttermittel",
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
  "felix in so\xDFe",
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
  "winston",
  "max & mila",
  "max & mila's world",
  "max's world",
  "maxs world",
  "mila's world",
  "milas world",
  "gourmet mon petit",
  "gourmet nature's creations",
  "gourmet revelations",
  "gourmet a la carte",
  "catsan",
  "biokat's",
  "biokats",
  "thomas katzenstreu",
  "fit+fun",
  "fit + fun",
  "premiere katzenstreu",
  "knabberstangen",
  "katzenmilch",
  "katzengras",
  "nagerstreu",
  "kleintierstreu",
  "vogelsand",
  "hundebiscuit",
  "hundekuchen",
  "welpenfutter",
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
  "schmusy"
]);
var CULINARY_HERB_RE = buildBoundaryRegex([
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
  "b\xE4rlauch",
  "estragon",
  "kerbel",
  "liebst\xF6ckel",
  "zitronenmelisse",
  "kresse",
  "gartenkresse",
  "brunnenkresse",
  "k\xFCchenkr\xE4uter",
  "kr\xE4utertopf",
  "kr\xE4uterbund",
  "lorbeerbl\xE4tter",
  "lorbeer",
  "suppengr\xFCn",
  "bio kr\xE4uter",
  "frische kr\xE4uter",
  "italienische kr\xE4uter",
  "festtagskr\xE4uter",
  "gew\xFCrzkr\xE4uter",
  "kr\xE4utermischung",
  "kr\xE4uter-trio"
]);
var GARDEN_SUBSTRATE_GUARD_RE = buildBoundaryRegex([
  "saatgut",
  "samenset",
  "blumenkasten",
  "blumenerde",
  "pflanzerde",
  "kr\xE4utererde",
  "anzuchterde",
  "d\xFCnger",
  "fl\xFCssigd\xFCnger",
  "hornmehl",
  "knochenmehl",
  "blutmehl",
  "urgesteinsmehl",
  "steinmehl"
]);
var ORNAMENTAL_FLOWER_SPECIFIC_RE = buildBoundaryRegex([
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
  "picea-b\xE4umchen",
  "zuckerhutfichte",
  "nordmanntanne",
  "topftanne",
  "weihnachtsbaum",
  "christbaum",
  "adventskranz",
  "t\xFCrkranz",
  "blumenstrau\xDF",
  "rosenstrau\xDF",
  "tulpenstrau\xDF",
  "schnittblumen",
  "blumenzwiebeln",
  "blumenerde",
  "pflanzerde",
  "blumentopf",
  "pflanztopf",
  "blumenkasten",
  "zimmerpflanze",
  "topfpflanze",
  "gr\xFCnpflanze",
  "sukkulente",
  "kakteen",
  "kaktus",
  "rasensamen",
  "rasend\xFCnger",
  "gartend\xFCnger",
  "d\xFCnger",
  "gie\xDFkanne",
  "gartenschlauch",
  "gartenschere",
  "hornmehl",
  "knochenmehl",
  "blutmehl",
  "urgesteinsmehl",
  "steinmehl"
]);
var ORNAMENTAL_PLANTS_RE = buildBoundaryRegex([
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
  "picea-b\xE4umchen",
  "zuckerhutfichte",
  "nordmanntanne",
  "topftanne",
  "weihnachtsbaum",
  "christbaum",
  "adventskranz",
  "t\xFCrkranz",
  "blumenstrau\xDF",
  "rosenstrau\xDF",
  "tulpenstrau\xDF",
  "schnittblumen",
  "blumenzwiebeln",
  "blumenerde",
  "pflanzerde",
  "blumentopf",
  "pflanztopf",
  "blumenkasten",
  "zimmerpflanze",
  "topfpflanze",
  "gr\xFCnpflanze",
  "pflanze",
  "pflanzen",
  "sukkulente",
  "kakteen",
  "kaktus",
  "rasensamen",
  "rasend\xFCnger",
  "gartend\xFCnger",
  "d\xFCnger",
  "gie\xDFkanne",
  "gartenschlauch",
  "gartenschere",
  "hornmehl",
  "knochenmehl",
  "blutmehl",
  "urgesteinsmehl",
  "steinmehl"
]);
var KAKTUSFEIGE_GUARD_RE = buildBoundaryRegex(["kaktusfeige", "kaktusfeigen"]);
var HOUSEHOLD_CLEANING_RE = buildBoundaryRegex([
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
  "weichsp\xFCler",
  "~weichsp\xFCler",
  "w\xE4scheduft",
  "w\xE4scheparf\xFCm",
  "~w\xE4scheparf\xFCm",
  "fleckensalz",
  "fleckenentferner",
  "~fleckenentferner",
  "fleckenspray",
  "fleckenb\xFCrste",
  "flecken-b\xFCrste",
  "w\xE4schebleiche",
  "farbfangt\xFCcher",
  "schmutzfangt\xFCcher",
  "fangt\xFCcher",
  "gallseife",
  "sp\xFClmaschinentabs",
  "sp\xFClmaschinencaps",
  "geschirrsp\xFCltabs",
  "geschirrsp\xFClcaps",
  "sp\xFClmaschinen-tabs",
  "geschirrsp\xFCl-tabs",
  "powerballs",
  "sp\xFCltabs",
  "sp\xFClmaschinenpulver",
  "sp\xFClmaschinengel",
  "sp\xFClmaschinensalz",
  "maschinenpfleger",
  "~sp\xFClmittel",
  "sp\xFClbalsam",
  "klarsp\xFCler",
  "allzweckreiniger",
  "badreiniger",
  "wc-reiniger",
  "wc reiniger",
  "wc-stein",
  "wc-gel",
  "wc frisch",
  "wc-frisch",
  "wc-einh\xE4nger",
  "klostein",
  "duftsp\xFCler",
  "~duftsp\xFCler",
  "duftstempel",
  "wc-duftstempel",
  "kraft-aktiv-duftsp\xFCler",
  "glasreiniger",
  "bodenreiniger",
  "holzreiniger",
  "hygienereiniger",
  "backofenreiniger",
  "edelstahlreiniger",
  "k\xFChlschrankreiniger",
  "~reiniger",
  "fettl\xF6ser",
  "putzmittel",
  "entkalker",
  "~entkalker",
  "scheuermilch",
  "rohrreiniger",
  "abflussreiniger",
  "schimmelentferner",
  "m\xF6belpolitur",
  "desinfektionsmittel",
  "desinfektionsspray",
  "geruchsabsorber",
  "toilettenpapier",
  "klopapier",
  "k\xFCchenrolle",
  "k\xFCchent\xFCcher",
  "zewa",
  "tempo",
  "softis",
  "regina",
  "kokett",
  "alouette",
  "taschent\xFCcher",
  "servietten",
  "m\xFCllbeutel",
  "m\xFCllt\xFCten",
  "biom\xFCllbeutel",
  "putzschwamm",
  "topfschwamm",
  "schwamm",
  "schw\xE4mme",
  "mikrofasertuch",
  "mikrofasert\xFCcher",
  "reinigungst\xFCcher",
  "bodenwischt\xFCcher",
  "wischtuch",
  "wischt\xFCcher",
  "putzlappen",
  "wischmopp",
  "staubmagnet",
  "swiffer",
  "besen",
  "kehrblech",
  "w\xE4schest\xE4nder",
  "w\xE4scheklammern",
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
  "fairy",
  "viss",
  "ajax",
  "der general",
  "domestos",
  "swirl",
  "vanish",
  "sil 1-f\xFCr-alles",
  "sil flecken",
  "frosch",
  "lenor",
  "vernel",
  "kuschelweich",
  "softlan",
  "perwoll",
  "spee",
  "wei\xDFer riese",
  "coral",
  "tandil",
  "formil",
  "calgon",
  "dr. beckmann"
]);
var HOUSEHOLD_EXPLICIT_PRODUCT_RE = buildBoundaryRegex([
  "waschmittel",
  "~waschmittel",
  "waschkapseln",
  "waschcaps",
  "~megaperls",
  "weichsp\xFCler",
  "~weichsp\xFCler",
  "w\xE4scheduft",
  "~w\xE4scheparf\xFCm",
  "w\xE4scheparf\xFCm",
  "fleckensalz",
  "~fleckenentferner",
  "fleckenspray",
  "fleckenb\xFCrste",
  "flecken-b\xFCrste",
  "w\xE4schebleiche",
  "farbfangt\xFCcher",
  "schmutzfangt\xFCcher",
  "gallseife",
  "sp\xFClmaschinentabs",
  "sp\xFClmaschinencaps",
  "geschirrsp\xFCltabs",
  "geschirrsp\xFClcaps",
  "sp\xFClmaschinen-tabs",
  "geschirrsp\xFCl-tabs",
  "powerballs",
  "sp\xFCltabs",
  "sp\xFClmaschinenpulver",
  "sp\xFClmaschinengel",
  "sp\xFClmaschinensalz",
  "maschinenpfleger",
  "~sp\xFClmittel",
  "sp\xFClbalsam",
  "klarsp\xFCler",
  "~reiniger",
  "wc-stein",
  "wc-gel",
  "wc frisch",
  "wc-frisch",
  "wc-einh\xE4nger",
  "klostein",
  "~duftsp\xFCler",
  "duftstempel",
  "wc-duftstempel",
  "fettl\xF6ser",
  "putzmittel",
  "~entkalker",
  "scheuermilch",
  "schimmelentferner",
  "m\xF6belpolitur",
  "desinfektionsmittel",
  "desinfektionsspray",
  "toilettenpapier",
  "klopapier",
  "k\xFCchenrolle",
  "k\xFCchent\xFCcher",
  "taschent\xFCcher",
  "servietten",
  "m\xFCllbeutel",
  "m\xFCllt\xFCten",
  "biom\xFCllbeutel",
  "putzschwamm",
  "topfschwamm",
  "mikrofasertuch",
  "mikrofasert\xFCcher",
  "reinigungst\xFCcher",
  "bodenwischt\xFCcher",
  "raumerfrischer",
  "~lufterfrischer",
  "raumduft",
  "raumspray"
]);
var KITCHEN_CONSUMABLES_RE = buildBoundaryRegex([
  "backpapier",
  "butterbrotpapier",
  "alufolie",
  "frischhaltefolie",
  "gefrierbeutel",
  "zip-beutel",
  "kaffeefilter",
  "filtert\xFCten",
  "teefilter",
  "einweghandschuhe",
  "haushaltshandschuhe",
  "spie\xDFchen",
  "schaschlikspie\xDFe",
  "zahnstocher",
  "eisw\xFCrfelbeutel"
]);
var DRUGSTORE_CARE_RE = buildBoundaryRegex([
  "shampoo",
  "~shampoo",
  "trockenshampoo",
  "haarsp\xFClung",
  "conditioner",
  "haarkur",
  "haarmaske",
  "haargel",
  "haarwachs",
  "haarspray",
  "haarschaum",
  "haar\xF6l",
  "bart\xF6l",
  "haarfarbe",
  "haart\xF6nung",
  "coloration",
  "ansatzset",
  "keratin color",
  "duschgel",
  "~duschgel",
  "duschbad",
  "duschcreme",
  "dusch\xF6l",
  "badesalz",
  "schaumbad",
  "badezusatz",
  "bade\xF6l",
  "handseife",
  "fl\xFCssigseife",
  "st\xFCckseife",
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
  "k\xF6rperlotion",
  "k\xF6rpermilch",
  "bodymilk",
  "handcreme",
  "fu\xDFcreme",
  "fu\xDFbalsam",
  "gesichtscreme",
  "tagescreme",
  "nachtcreme",
  "augencreme",
  "feuchtigkeitscreme",
  "k\xF6rpercreme",
  "bodycreme",
  "bodybutter",
  "k\xF6rperbutter",
  "sonnencreme",
  "sonnenmilch",
  "sonnenspray",
  "after sun",
  "hautcreme",
  "pflegecreme",
  "wundschutzcreme",
  "babycreme",
  "babysanft",
  "babybad",
  "babywaschgel",
  "pfleget\xFCcher",
  "stilleinlagen",
  "nivea creme",
  "k\xF6rper\xF6l",
  "massage\xF6l",
  "baby\xF6l",
  "teebaum\xF6l",
  "reinigungsmilch",
  "abschminkmilch",
  "gesichtswasser",
  "mizellenwasser",
  "gesichtsreiniger",
  "hautreiniger",
  "porenreiniger",
  "reinigungsschaum",
  "waschlotion",
  "intimwaschlotion",
  "waschgel",
  "gesichtspeeling",
  "peeling",
  "gesichtsmaske",
  "tuchmaske",
  "feuchtigkeitsmaske",
  "augenpads",
  "glow serum",
  "peptide glow serum",
  "hyaluron",
  "retinol",
  "lippenpflege",
  "lippenbalsam",
  "labello",
  "zahnpasta",
  "zahncreme",
  "zahnb\xFCrste",
  "aufsteckb\xFCrsten",
  "mundsp\xFClung",
  "listerine",
  "elmex",
  "aronal",
  "meridol",
  "sensodyne",
  "oral-b",
  "zahnseide",
  "interdentalb\xFCrsten",
  "haftcreme",
  "rasierer",
  "rasierklinge",
  "rasierklingen",
  "rasierschaum",
  "rasiergel",
  "rasiercreme",
  "aftershave",
  "epilierer",
  "windeln",
  "pampers",
  "feuchtt\xFCcher",
  "kosmetikt\xFCcher",
  "abschminkt\xFCcher",
  "wattepads",
  "wattest\xE4bchen",
  "tampons",
  "damenbinden",
  "monatsbinden",
  "hygienebinden",
  "hygiene-binden",
  "slipeinlagen",
  "always ultra",
  "always discreet",
  "always binden",
  "camelia",
  "jessa",
  "facelle",
  "carefree",
  "kondome",
  "gleitgel",
  "actigel",
  "multi-gyn",
  "nagelpilz~",
  "fu\xDFpilz~",
  "fusspilz~",
  "kontaktlinsenl\xF6sung",
  "pflaster",
  "wundpflaster",
  "h\xE4ndedesinfektion",
  "desinfektionsgel",
  "parf\xFCm",
  "parfum",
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
  "nahrungserg\xE4nzung",
  "balea",
  "alverde",
  "isana",
  "schaebens",
  "ebelin",
  "n\xF8 cosmetics",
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
  "cremebad",
  "duschschaum",
  "k\xF6rperspray",
  "haarschneider",
  "bartschneider",
  "g.bellini"
]);
var KITCHEN_HOME_RE = buildBoundaryRegex([
  "bratpfanne",
  "schmorpfanne",
  "grillpfanne",
  "wokpfanne",
  "servierpfanne",
  "cr\xEApepfanne",
  "crepepfanne",
  "pfannenset",
  "pfannenwender",
  "kochtopf",
  "schnellkochtopf",
  "suppentopf",
  "stieltopf",
  "topfset",
  "br\xE4ter",
  "auflaufform",
  "springform",
  "kuchenform",
  "muffinform",
  "backform",
  "backblech",
  "schneidebrett",
  "k\xFCchenmesser",
  "kochmesser",
  "brotmesser",
  "hackmesser",
  "messerblock",
  "messerset",
  "k\xFCchenschere",
  "sparsch\xE4ler",
  "k\xE4sereibe",
  "knoblauchpresse",
  "schneebesen",
  "sch\xF6pfkelle",
  "kochl\xF6ffel",
  "teigschaber",
  "nudelsieb",
  "k\xFCchensieb",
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
  "trinkgl\xE4ser",
  "weinglas",
  "weingl\xE4ser",
  "bierglas",
  "biergl\xE4ser",
  "wasserglas",
  "wassergl\xE4ser",
  "kaffeeglas",
  "kaffeegl\xE4ser",
  "sektglas",
  "sektgl\xE4ser",
  "longdrinkgl\xE4ser",
  "gl\xE4serset",
  "suppenteller",
  "essteller",
  "speiseteller",
  "fr\xFChst\xFCcksteller",
  "kuchenteller",
  "tellerset",
  "geschirrset",
  "essgeschirr",
  "tafelservice",
  "kaffeeservice",
  "salatsch\xFCssel",
  "r\xFChrsch\xFCssel",
  "m\xFCslisch\xFCssel",
  "sch\xFCsselset",
  "dipschale",
  "dipschalen",
  "m\xFCslischale",
  "salatschale",
  "servierschale",
  "besteck",
  "besteckset",
  "kaffeekanne",
  "tee-ei",
  "eisw\xFCrfelform",
  "wasserfilter",
  "filterkartusche",
  "filterkartuschen",
  "brita",
  "maxtra",
  "co2-zylinder",
  "tauschzylinder",
  "w\xE4rmflasche",
  "wasserkocher",
  "stabmixer",
  "handmixer",
  "standmixer",
  "hochleistungsmixer",
  "multizerkleinerer",
  "zerkleinerer",
  "smoothie-maker",
  "k\xFCchenmaschine",
  "kaffeemaschine",
  "kaffeevollautomat",
  "siebtr\xE4germaschine",
  "kapselmaschine",
  "milchaufsch\xE4umer",
  "kaffeem\xFChle",
  "vakuumierer",
  "k\xFCchenwaage",
  "tischgrill",
  "elektrogrill",
  "gasgrill",
  "holzkohlegrill",
  "kugelgrill",
  "raclette-grill",
  "raclette grill",
  "bettw\xE4sche",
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
  "handt\xFCcher",
  "duschtuch",
  "badetuch",
  "g\xE4stehandtuch",
  "geschirrtuch",
  "badematte",
  "fu\xDFmatte",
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
  "kleiderb\xFCgel"
]);
var APPLIANCE_PREP_WORD_RE = buildBoundaryRegex([
  "airfryer",
  "air-fryer",
  "hei\xDFluftfritteuse",
  "fritteuse",
  "mikrowelle",
  "mikrowellen",
  "toaster",
  "sandwichtoaster",
  "sandwichmaker",
  "kontaktgrill",
  "waffeleisen",
  "reiskocher",
  "eierkocher"
]);
var APPLIANCE_HARDWARE_HINT_RE = buildBoundaryRegex([
  "watt",
  "fassungsverm\xF6gen",
  "korb",
  "korbvolumen",
  "timer",
  "display",
  "temperatur",
  "antihaft",
  "edelstahl",
  "geh\xE4use",
  "k\xFCchenger\xE4t",
  "elektroger\xE4t",
  "haushaltsger\xE4t",
  "leistungsstufen",
  "ninja",
  "philips",
  "tefal",
  "silvercrest",
  "ambiano",
  "severin",
  "russell hobbs",
  "cosori",
  "clatronic",
  "mediashop",
  "kitchenaid",
  "bosch",
  "kenwood",
  "braun",
  "krups",
  "wmf",
  "emerio",
  "tristar",
  "princess",
  "medion",
  "klarstein",
  "gourmetmaxx",
  "unold",
  "rommelsbacher",
  "delonghi"
]);
var APPLIANCE_WATT_SPEC_RE = /\b\d{2,4}\s*w(?:att)?\b/i;
var BARE_SODASTREAM_RE = /(?:^|[^a-zäöüß0-9])sodastream(?=$|[^a-zäöüß0-9])/i;
var SODASTREAM_DRINK_HINT_RE = buildBoundaryRegex([
  "sirup",
  "geschmack",
  "konzentrat",
  "pepsi",
  "mirinda",
  "7up",
  "cola",
  "orange",
  "zitrone",
  "limette",
  "holunder"
]);
var BARE_PAN_WORD_RE = /(?:^|[^a-zäöüß0-9])pfanne(?:n)?(?=$|[^a-zäöüß0-9])/i;
var PAN_COOKWARE_HINT_RE = /(?:^|[^a-zäöüß0-9])(?:aluguss|edelstahl|gusseisen|induktion|antihaft|beschichtet|glasdeckel|stiel|cm|ø|tefal|wmf|fissler|zwilling|silit|berndes|schulte-ufer)(?=$|[^a-zäöüß0-9])/i;
var PAN_FOOD_DISH_RE = buildBoundaryRegex([
  "pfannengem\xFCse",
  "gem\xFCsepfanne",
  "asiapfanne",
  "asia-pfanne",
  "reispfanne",
  "nudelpfanne",
  "h\xE4hnchenpfanne",
  "gyrospfanne",
  "gyros-pfanne",
  "bauernpfanne",
  "kartoffelpfanne",
  "fischpfanne",
  "pilzpfanne",
  "pfannenschnitzel",
  "pfannengyros",
  "schupfnudelpfanne",
  "sp\xE4tzlepfanne",
  "paellapfanne"
]);
var BARE_TEEKANNE_WORD_RE = /(?:^|[^a-zäöüß0-9])teekanne(?=$|[^a-zäöüß0-9])/i;
var TEEKANNE_HARDWARE_HINT_RE = /(?:^|[^a-zäöüß0-9])(?:edelstahl|gusseisen|porzellan|keramik|borosilikat|glas|stövchen|siebeinsatz|teezubereiter|crofton|ambiano|silvercrest|wmf|kela|cm|ø)(?=$|[^a-zäöüß0-9])/i;
var TEEKANNE_TEA_HINT_RE = /(?:^|[^a-zäöüß0-9])(?:tee|teebeutel|aufguss|kräuter|früchte|kamille|pfefferminz|fenchel|salbei|grüntee|schwarztee|rooibos|chai|ingwer|harmonie|fix|beutel)(?=$|[^a-zäöüß0-9])/i;
function isCookwarePan(text) {
  if (!BARE_PAN_WORD_RE.test(text)) return false;
  if (PAN_FOOD_DISH_RE.test(text)) return false;
  if (PAN_COOKWARE_HINT_RE.test(text)) return true;
  return !/\b\d+\s*(?:g|kg)\b/i.test(text);
}
function isCookwareTeapot(text) {
  if (!BARE_TEEKANNE_WORD_RE.test(text)) return false;
  if (TEEKANNE_TEA_HINT_RE.test(text)) return false;
  if (TEEKANNE_HARDWARE_HINT_RE.test(text)) return true;
  return false;
}
function isKitchenApplianceHardware(text) {
  if (!APPLIANCE_PREP_WORD_RE.test(text)) return false;
  if (APPLIANCE_HARDWARE_HINT_RE.test(text) || APPLIANCE_WATT_SPEC_RE.test(text)) return true;
  if (hasAnyRecognizedFoodSignal(text) || /\b\d+(?:[.,]\d+)?\s*(?:g|kg|ml)\b/i.test(text)) {
    return false;
  }
  return true;
}
function isSodaStreamHardware(text) {
  if (!BARE_SODASTREAM_RE.test(text)) return false;
  return !SODASTREAM_DRINK_HINT_RE.test(text);
}
function isKitchenHomeNonFoodText(text) {
  const norm = normalizeClassifyText(text);
  return KITCHEN_HOME_RE.test(norm) || isCookwarePan(norm) || isCookwareTeapot(norm) || isKitchenApplianceHardware(norm) || isSodaStreamHardware(norm);
}
var TECH_LEISURE_RE = buildBoundaryRegex([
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
  "ladeger\xE4t",
  "netzteil",
  "steckdosenleiste",
  "verl\xE4ngerungskabel",
  "gl\xFChbirne",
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
  "m\xFCller-licht",
  "muellerlicht",
  "rubin licht",
  "dauerbrenner",
  "grablicht",
  "taschenlampe",
  "kopfh\xF6rer",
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
  "schraubenschl\xFCssel",
  "werkzeugkoffer",
  "werkzeug",
  "bohrerset",
  "bohrer",
  "bohrlochf\xFClle",
  "wasserwaage",
  "ma\xDFband",
  "zollstock",
  "klebeband",
  "panzertape",
  "malerkrepp",
  "sekundenkleber",
  "hei\xDFklebepistole",
  "farbrolle",
  "waschbeckenst\xF6psel",
  "abflussst\xF6psel",
  "motor\xF6l",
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
  "kanonenschl\xE4ge",
  "china b\xF6ller",
  "china-b\xF6ller",
  "b\xF6ller",
  "knicklicht",
  "knicklichter",
  "wunderkerzen",
  "feuerzeug",
  "feuerzeuge",
  "stabfeuerzeug",
  "megalighter",
  "feuerl\xF6scher",
  "pulverfeuerl\xF6scher",
  "holzkohle",
  "grillkohle",
  "grillbriketts",
  "grillanz\xFCnder",
  "socken",
  "str\xFCmpfe",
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
  "unterw\xE4sche",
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
  "pl\xFCschtier",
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
  "s\xE4gemehl",
  "holzmehl"
]);
var FOOD_PLANT_MILK_RE = buildBoundaryRegex([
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
  "fruchtbuttermilch"
]);
var OFFER_DRINK_RE = buildBoundaryRegex([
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
  "wei\xDFbier",
  "helles",
  "export",
  "k\xF6lsch",
  "altbier",
  "radler",
  "malzbier",
  "malzgetr\xE4nk",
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
  "k\xF6nig ludwig",
  "carlsberg",
  "wein",
  "rotwein",
  "wei\xDFwein",
  "ros\xE9wein",
  "rosewein",
  "gl\xFChwein",
  "landwein",
  "qualit\xE4tswein",
  "weinfreunde",
  "riesling",
  "chardonnay",
  "merlot",
  "sp\xE4tburgunder",
  "grauburgunder",
  "grauer burgunder",
  "wei\xDFburgunder",
  "wei\xDFer burgunder",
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
  "cr\xE9mant",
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
  "lik\xF6r",
  "~lik\xF6r",
  "eierlik\xF6r",
  "vodkalik\xF6r",
  "baileys",
  "j\xE4germeister",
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
  "kaffeedrink",
  "kaffedrink",
  "latte macchiato",
  "eiskaffee",
  "jacobs kr\xF6nung",
  "kr\xE4utertee",
  "gr\xFCntee",
  "schwarztee",
  "fr\xFCchtetee",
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
  "sirup"
]);
var NON_BEVERAGE_COOKING_GUARD_RE = buildBoundaryRegex([
  "zitronensaft",
  "limettensaft",
  "tomatensaft",
  "wei\xDFweinessig",
  "rotweinessig",
  "weinessig",
  "rotweinsauce",
  "rotweinso\xDFe",
  "wei\xDFweinsauce",
  "wei\xDFweinso\xDFe",
  "rotweinjus",
  "wei\xDFweinjus",
  "reiswein",
  "kochwein",
  "mirin",
  "shaoxing",
  "weintrauben",
  "weinbl\xE4tter",
  "bierwurst",
  "bierschinken",
  "bierhefe",
  "biergulasch",
  "bierso\xDFe",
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
  "zuckerr\xFCbensirup",
  "backaroma",
  "rumaroma",
  "rum-aroma",
  "buttervanille",
  "zitronenaroma",
  "mandelaroma",
  "gl\xFChweingew\xFCrz",
  "weingelee",
  "pizzateig",
  "brotbackmischung",
  "traubenkern\xF6l",
  "schokoraspel",
  "raspelschokolade",
  "kuvert\xFCre",
  "schokotropfen"
]);
var BAKERY_OR_FLOUR_DRINK_GUARD_RE = buildBoundaryRegex([
  "mehl",
  "weizenmehl",
  "dinkelmehl",
  "roggenmehl",
  "vollkornmehl",
  "brot",
  "bauernbrot",
  "mischbrot",
  "br\xF6tchen",
  "semmel",
  "semmeln",
  "toast",
  "backmischung"
]);
var AMBIGUOUS_BEER_WORD_RE = /(?:^|[^a-zäöüß0-9])(?:helles|export)(?=$|[^a-zäöüß0-9])/i;
var EXPLICIT_BEER_CONTEXT_RE = /(?:^|[^a-zäöüß0-9])(?:bier|pils|lager|brauerei|bräu|kiste|20\s*[x×]\s*0[.,]5|0[.,]5\s*l|0[.,]33\s*l|alkoholfrei)(?=$|[^a-zäöüß0-9])/i;
function isBeverageOfferText(text) {
  if (!OFFER_DRINK_RE.test(text)) return false;
  if (AMBIGUOUS_BEER_WORD_RE.test(text) && !EXPLICIT_BEER_CONTEXT_RE.test(text) && BAKERY_OR_FLOUR_DRINK_GUARD_RE.test(text)) {
    const withoutAmbiguous = text.replace(/\b(?:helles|export)\b/gi, " ");
    return OFFER_DRINK_RE.test(withoutAmbiguous);
  }
  return true;
}
var COMPOUND_ICE_CREAM_RE = /(?:^|[^a-zäöüß0-9])(?:[a-zäöüß]+-eis|eis-(?!salat|bein|würfel)[a-zäöüß]+)(?=$|[^a-zäöüß0-9])/i;
var OFFER_SNACK_RE = buildBoundaryRegex([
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
  "salzgeb\xE4ck",
  "knabber",
  "knabbermix",
  "~knabbermix",
  "knabber-mix",
  "nussmix",
  "nuss-mix",
  "nuss-frucht-mix",
  "knabberbox",
  "knabberspa\xDF",
  "snackmix",
  "snack-mix",
  "partymix",
  "party-mix",
  "popcorn",
  "cracker",
  "reiscracker",
  "reiswaffeln",
  "maiswaffeln",
  "cheez-it",
  "tuc",
  "pringles",
  "funny-frisch",
  "chio",
  "lorenz",
  "crunchips",
  "erdnusslocken",
  "zwiebelringe",
  "nic nac",
  "nic nac's",
  "nicnacs",
  "pretzel",
  "kokoschips",
  "bananenchips",
  "apfelchips",
  "schokolade",
  "~schokolade",
  "vollmilchschokolade",
  "zartbitterschokolade",
  "schoko",
  "schokoriegel",
  "schoko-riegel",
  "schokokissen",
  "zimtkissen",
  "schokobons",
  "schokopudding",
  "vanillepudding",
  "pudding",
  "~pudding",
  "protein pudding",
  "high protein pudding",
  "protein mousse",
  "grand dessert",
  "mousse au chocolat",
  "mousse",
  "cr\xE8me br\xFBl\xE9e",
  "creme brulee",
  "tiramisu",
  "panna cotta",
  "cannoli",
  "milchreis",
  "grie\xDFbrei",
  "nutella",
  "nuss-nougat-creme",
  "nuss-nougat",
  "haselnusscreme",
  "schokocreme",
  "schokoaufstrich",
  "pralinen",
  "pralin\xE9s",
  "praline",
  "mon ch\xE9ri",
  "mon cheri",
  "k\xFCsschen",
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
  "protein bar",
  "protein bars",
  "protein-bar",
  "waffle bar",
  "protein waffle",
  "waffle",
  "waffles",
  "waffel",
  "snack bar",
  "energy bar",
  "oat bar",
  "nut bar",
  "cereal bar",
  "granola bar",
  "designer bar",
  "protein crisp",
  "protein shake",
  "protein drink",
  "proteinriegel",
  "protein-riegel",
  "eiwei\xDFriegel",
  "energieriegel",
  "haferriegel",
  "nussriegel",
  "fruchtriegel",
  "knusperriegel",
  "maxinutrition",
  "maxi nutrition",
  "more nutrition",
  "barebells",
  "esn designer",
  "esn protein",
  "corny",
  "powerbar",
  "clif bar",
  "quetschie",
  "quetschies",
  "quetschbeutel",
  "fruchtmus",
  "obstmus",
  "freche freunde",
  "erdb\xE4r",
  "hirsekringel",
  "maiskringel",
  "maisstangen",
  "babykeks",
  "babykekse",
  "kinderkeks",
  "keks",
  "kekse",
  "~kekse",
  "cookies",
  "~cookies",
  "waffeln",
  "waffelr\xF6llchen",
  "spekulatius",
  "lebkuchen",
  "dominosteine",
  "gummib\xE4rchen",
  "fruchtgummi",
  "haribo",
  "katjes",
  "lakritz",
  "bonbon",
  "bonbons",
  "kaugummi",
  "riegel",
  "m\xFCsliriegel",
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
  "sorbet"
]);
var EXPLICIT_CONFECTIONERY_OR_DESSERT_RE = buildBoundaryRegex([
  "speiseeis",
  "eiscreme",
  "~eiscreme",
  "joghurteis",
  "joghurt eis",
  "joghurt-eis",
  "frozen yogurt",
  "fruchteis",
  "milcheis",
  "wassereis",
  "softeis",
  "stieleis",
  "eis am stiel",
  "sorbet",
  "magnum",
  "cornetto",
  "ben & jerry",
  "h\xE4agen-dazs",
  "grand dessert",
  "pudding",
  "~pudding",
  "schokopudding",
  "vanillepudding",
  "protein pudding",
  "high protein pudding",
  "protein mousse",
  "mousse au chocolat",
  "mousse",
  "cr\xE8me br\xFBl\xE9e",
  "creme brulee",
  "tiramisu",
  "panna cotta",
  "cannoli",
  "milchreis",
  "grie\xDFbrei",
  "trinkjoghurt",
  "actimel",
  "m\xFCllermilch",
  "schokomilch",
  "smoothie",
  "kinder pingui",
  "kinder riegel",
  "kinder bueno",
  "kinder schokolade",
  "kinder country",
  "milchschnitte",
  "maxi king",
  "duplo",
  "hanuta",
  "knoppers",
  "toffifee",
  "merci",
  "lindor",
  "ritter sport",
  "milka",
  "ferrero",
  "mon ch\xE9ri",
  "mon cheri",
  "k\xFCsschen",
  "pralinen",
  "pralin\xE9s",
  "praline",
  "haribo",
  "katjes",
  "gummib\xE4rchen",
  "fruchtgummi",
  "gl\xFChw\xFCrmchen",
  "gluehwuermchen",
  "schokobons",
  "schokoriegel",
  "schoko-riegel",
  "proteinriegel",
  "protein-riegel",
  "eiwei\xDFriegel",
  "energieriegel",
  "haferriegel",
  "nussriegel",
  "fruchtriegel",
  "knusperriegel",
  "m\xFCsliriegel",
  "protein bar",
  "protein bars",
  "protein-bar",
  "snack bar",
  "energy bar",
  "oat bar",
  "nut bar",
  "cereal bar",
  "granola bar",
  "designer bar",
  "protein shake",
  "protein drink",
  "nutella",
  "nuss-nougat-creme",
  "nuss-nougat",
  "haselnusscreme",
  "schokocreme",
  "schokoaufstrich",
  "schokokissen",
  "zimtkissen",
  "butterkeks",
  "leibniz",
  "prinzenrolle",
  "oreo",
  "pick up",
  "spekulatius",
  "lebkuchen",
  "dominosteine",
  "schokolade",
  "~schokolade",
  "vollmilchschokolade",
  "zartbitterschokolade"
]);
var BAKING_PANTRY_GUARD_RE = buildBoundaryRegex([
  "kuvert\xFCre",
  "backkakao",
  "kakaopulver",
  "kakaobutter",
  "schokotropfen",
  "schokoraspel",
  "raspelschokolade",
  "tortenguss",
  "gelierzucker",
  "vanillezucker",
  "vanilleextrakt",
  "backpulver",
  "natron",
  "backnatron",
  "backaroma",
  "rumaroma",
  "rum-aroma",
  "buttervanille",
  "zitronenaroma",
  "mandelaroma",
  "backmischung",
  "brotbackmischung"
]);
function isSnackOrDessertText(text) {
  return OFFER_SNACK_RE.test(text) || COMPOUND_ICE_CREAM_RE.test(text);
}
var FOOD_DAIRY_GUARD_RE = buildBoundaryRegex([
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
  "spr\xFChsahne",
  "sahne",
  "cr\xE8me fra\xEEche",
  "creme fraiche",
  "creme vega",
  "creme cuisine",
  "kochcreme",
  "pflanzencreme",
  "pflanzen creme",
  "pflanzen-creme",
  "cremefine",
  "rama cremefine",
  "bratcreme",
  "schlagcreme",
  "hafersahne",
  "sojasahne",
  "kokossahne",
  "reissahne",
  "mandelsahne",
  "pflanzensahne",
  "kondensmilch",
  "kaffeesahne",
  "saure sahne",
  "mascarpone",
  "ricotta",
  "mozzarella",
  "frischk\xE4se",
  "frischk\xE4sezubereitung",
  "philadelphia",
  "exquisa",
  "buko",
  "miree",
  "bressot",
  "almette",
  "burrata",
  "h\xFCttenk\xE4se",
  "butter",
  "~butter",
  "kerrygold",
  "margarine",
  "pflanzenmargarine",
  "pflanzenfett",
  "kokosfett",
  "frittierfett",
  "speisefett",
  "rama",
  "becel",
  "sanella",
  "l\xE4tta",
  "alsan",
  "palmin",
  "biskin",
  "k\xE4se",
  "~k\xE4se",
  "gouda",
  "edamer",
  "emmentaler",
  "parmesan",
  "parmigiano",
  "comt\xE9",
  "comte",
  "manchego",
  "ziegenrolle",
  "feta",
  "hirtenk\xE4se",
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
  "erbsendrink"
]);
var INVENTORY_FROZEN_RE = buildBoundaryRegex([
  "tiefk\xFChl",
  "tiefk\xFChlkost",
  "tiefgek\xFChlt",
  "tk",
  "tk-pizza",
  "tiefk\xFChlpizza",
  "steinofenpizza",
  "speiseeis",
  "eiscreme",
  "~eiscreme",
  "joghurt eis",
  "joghurt-eis",
  "joghurteis",
  "fruchteis",
  "milcheis",
  "wassereis",
  "stieleis",
  "eis am stiel",
  "softeis",
  "frozen yogurt",
  "magnum",
  "ben & jerry",
  "h\xE4agen-dazs",
  "sorbet",
  "fischst\xE4bchen",
  "backfisch",
  "schlemmerfilet",
  "pommes",
  "pommes frites",
  "frites",
  "fries",
  "french fries",
  "curly fries",
  "sweet potato fries",
  "steakhouse fries",
  "crinkle fries",
  "s\xFC\xDFkartoffel-pommes",
  "airfryer frites",
  "airfryer pommes",
  "backofen-pommes",
  "backofen pommes",
  "kroketten",
  "wedges",
  "kartoffelwedges",
  "potato wedges",
  "country potatoes",
  "kartoffelecken",
  "kartoffelspalten",
  "r\xF6sti",
  "kartoffelr\xF6sti",
  "kartoffelpuffer",
  "reibekuchen",
  "hash browns",
  "herzoginkartoffeln",
  "beeren-mix tk",
  "beerenmix tk",
  "spinat tk",
  "rahmspinat",
  "erbsen tk",
  "pfannengem\xFCse",
  "tk-gem\xFCse",
  "naturgem\xFCse",
  "k\xF6nigsgem\xFCse",
  "rahm-k\xF6nigsgem\xFCse",
  "kaisergem\xFCse",
  "leipziger allerlei",
  "rahm-gem\xFCse",
  "rahmgem\xFCse",
  "gem\xFCsepfanne",
  "asiapfanne",
  "gyoza",
  "dumplings",
  "fr\xFChlingsrollen",
  "pizza"
]);
var FROZEN_NON_PIZZA_GUARD_RE = buildBoundaryRegex([
  "pizzateig",
  "pizzasauce",
  "pizzaso\xDFe",
  "pizzatomaten",
  "pizzak\xE4se",
  "pizzagew\xFCrz"
]);
var INVENTORY_ASIA_RE = buildBoundaryRegex([
  "sojasauce",
  "sojaso\xDFe",
  "tamari",
  "teriyaki",
  "hoisin",
  "austernsauce",
  "austernso\xDFe",
  "fischsauce",
  "fischso\xDFe",
  "nam pla",
  "nuoc mam",
  "sriracha",
  "sweet chili",
  "chilisauce",
  "chiliso\xDFe",
  "sambal",
  "sambal oelek",
  "sesam\xF6l",
  "chili\xF6l",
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
  "gochujang",
  "ssamjang",
  "doenjang",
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
  "tempeh"
]);
var INVENTORY_PANTRY_DRY_RE = buildBoundaryRegex([
  "passata",
  "passierte tomaten",
  "dosentomaten",
  "gesch\xE4lte tomaten",
  "gehackte tomaten",
  "st\xFCckige tomaten",
  "pizzatomaten",
  "polpa",
  "tomatenmark",
  "tomatensauce",
  "tomatenso\xDFe",
  "nudelsauce",
  "nudelso\xDFe",
  "pizzasauce",
  "pizzaso\xDFe",
  "bolognese",
  "sugo",
  "arrabbiata",
  "marinara",
  "hollandaise",
  "feigen-senfsauce",
  "rotweinsauce",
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
  "bbq-sauce",
  "barbecue sauce",
  "grillsauce",
  "salatdressing",
  "dressing",
  "~sauce",
  "~so\xDFe",
  "so\xDFe",
  "essig",
  "~essig",
  "balsamico",
  "apfelessig",
  "wei\xDFweinessig",
  "rotweinessig",
  "weinessig",
  "kr\xE4uteressig",
  "oliva da cucina",
  "oliven\xF6l",
  "raps\xF6l",
  "sonnenblumen\xF6l",
  "pflanzen\xF6l",
  "brat\xF6l",
  "lein\xF6l",
  "kokos\xF6l",
  "walnuss\xF6l",
  "k\xFCrbiskern\xF6l",
  "knoblauch\xF6l",
  "kr\xE4uter\xF6l",
  "tr\xFCffel\xF6l",
  "speise\xF6l",
  "butterschmalz",
  "ghee",
  "pflanzenfett",
  "kokosfett",
  "frittierfett",
  "speisefett",
  "palmin",
  "biskin",
  "paprikapulver",
  "knoblauchpulver",
  "zwiebelpulver",
  "chilipulver",
  "currypulver",
  "kakaopulver",
  "backkakao",
  "backpulver",
  "vanillezucker",
  "vanilleextrakt",
  "trockenhefe",
  "frischhefe",
  "hefe",
  "natron",
  "backnatron",
  "gelierzucker",
  "tortenguss",
  "gelatine",
  "agar-agar",
  "saucenbinder",
  "so\xDFenbinder",
  "chiliflocken",
  "gew\xFCrz",
  "gew\xFCrze",
  "pizzagew\xFCrz",
  "gerebelt",
  "salz",
  "alpensalz",
  "meersalz",
  "kr\xE4utersalz",
  "pfeffer",
  "oregano",
  "kurkuma",
  "kreuzk\xFCmmel",
  "cumin",
  "zimt",
  "muskat",
  "lorbeer",
  "lorbeerbl\xE4tter",
  "br\xFChe",
  "gem\xFCsebr\xFChe",
  "h\xFChnerbr\xFChe",
  "rinderbr\xFChe",
  "~fond",
  "rinder fond",
  "gem\xFCse fond",
  "suppenw\xFCrze",
  "spaghetti",
  "penne",
  "fusilli",
  "rigatoni",
  "farfalle",
  "tagliatelle",
  "linguine",
  "makkaroni",
  "maccheroni",
  "lasagneplatten",
  "lasagne",
  "pasta",
  "nudeln",
  "eiernudeln",
  "kn\xF6del",
  "~kn\xF6del",
  "klo\xDFteig",
  "kl\xF6\xDFchen",
  "backmischung",
  "backmischungen",
  "overnight oats",
  "reis",
  "basmatireis",
  "basmati",
  "jasminreis",
  "risottoreis",
  "vollkornreis",
  "parboiled reis",
  "mehl",
  "weizenmehl",
  "dinkelmehl",
  "vollkornmehl",
  "roggenmehl",
  "kartoffelmehl",
  "hafermehl",
  "reismehl",
  "maismehl",
  "mandelmehl",
  "kokosmehl",
  "kichererbsenmehl",
  "buchweizenmehl",
  "lupinenmehl",
  "sojamehl",
  "pizzamehl",
  "sp\xE4tzlemehl",
  "johannisbrotkernmehl",
  "guarkernmehl",
  "speisest\xE4rke",
  "maisst\xE4rke",
  "kartoffelst\xE4rke",
  "weizenst\xE4rke",
  "tapiokast\xE4rke",
  "tapioka",
  "haferflocken",
  "dinkelflocken",
  "m\xFCsli",
  "porridge",
  "cornflakes",
  "granola",
  "couscous",
  "bulgur",
  "quinoa",
  "polenta",
  "grie\xDF",
  "maisgrie\xDF",
  "paniermehl",
  "semmelbr\xF6sel",
  "zucker",
  "puderzucker",
  "brauner zucker",
  "kuvert\xFCre",
  "schokotropfen",
  "schokoraspel",
  "raspelschokolade",
  "kakaobutter",
  "backaroma",
  "rumaroma",
  "rum-aroma",
  "buttervanille",
  "zitronenaroma",
  "mandelaroma",
  "linsen",
  "rote linsen",
  "belugalinsen",
  "tellerlinsen",
  "kichererbsen",
  "kidneybohnen",
  "schwarze bohnen",
  "wei\xDFe bohnen",
  "bohnen",
  "zuckermais",
  "gew\xFCrzgurken",
  "essiggurken",
  "cornichons",
  "silberzwiebeln",
  "oliven",
  "kapern",
  "getrocknete tomaten",
  "sauerkraut",
  "rotkohl im glas",
  "apfelmus",
  "tomatensuppe",
  "suppe",
  "eintopf",
  "fertiggericht",
  "konserve",
  "thunfisch dose",
  "sardinen",
  "honig",
  "bl\xFCtenhonig",
  "ahornsirup",
  "agavendicksaft",
  "marmelade",
  "konfit\xFCre",
  "fruchtaufstrich",
  "pflaumenmus",
  "erdnussbutter",
  "erdnussmus",
  "mandelmus",
  "cashewmus",
  "tahini",
  "sesampaste",
  "mandeln",
  "waln\xFCsse",
  "walnusskerne",
  "haseln\xFCsse",
  "cashews",
  "cashewkerne",
  "pinienkerne",
  "sonnenblumenkerne",
  "k\xFCrbiskerne",
  "chiasamen",
  "leinsamen",
  "sesam",
  "rosinen",
  "datteln",
  "zitronensaft",
  "limettensaft",
  "tomatensaft",
  "weissweinessig",
  "kochwein",
  "babybrei",
  "babynahrung",
  "babygl\xE4schen",
  "gem\xFCsebrei",
  "abendbrei",
  "milchbrei",
  "folgemilch",
  "anfangsmilch",
  "pre-nahrung",
  "kindermilch",
  "bebivita",
  "alete",
  "holle",
  "milupa",
  "aptamil"
]);
var INVENTORY_CHILLED_RE = buildBoundaryRegex([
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
  "spr\xFChsahne",
  "kochcreme",
  "creme cuisine",
  "creme vega",
  "pflanzencreme",
  "pflanzen creme",
  "pflanzen-creme",
  "cremefine",
  "rama cremefine",
  "bratcreme",
  "schlagcreme",
  "hafersahne",
  "sojasahne",
  "kokossahne",
  "reissahne",
  "mandelsahne",
  "pflanzensahne",
  "kaffeesahne",
  "cr\xE8me fra\xEEche",
  "creme fraiche",
  "schmand",
  "saure sahne",
  "butter",
  "~butter",
  "s\xFC\xDFrahmbutter",
  "kr\xE4uterbutter",
  "tr\xFCffelbutter",
  "kerrygold",
  "margarine",
  "pflanzenmargarine",
  "rama",
  "becel",
  "sanella",
  "l\xE4tta",
  "alsan",
  "streichfett",
  "griebenschmalz",
  "g\xE4nseschmalz",
  "schmalz",
  "g\xE4nse schmaus",
  "frischk\xE4se",
  "frischk\xE4sezubereitung",
  "philadelphia",
  "exquisa",
  "buko",
  "miree",
  "bressot",
  "almette",
  "burrata",
  "h\xFCttenk\xE4se",
  "mascarpone",
  "ricotta",
  "k\xE4se",
  "~k\xE4se",
  "k\xE4sescheiben",
  "k\xE4sest\xFCcke",
  "gouda",
  "edamer",
  "emmentaler",
  "mozzarella",
  "parmesan",
  "parmigiano",
  "grana padano",
  "pecorino",
  "comt\xE9",
  "comte",
  "manchego",
  "ziegenrolle",
  "cheddar",
  "feta",
  "hirtenk\xE4se",
  "camembert",
  "brie",
  "halloumi",
  "bergk\xE4se",
  "raclette",
  "reibek\xE4se",
  "pizzak\xE4se",
  "schnittk\xE4se",
  "weichk\xE4se",
  "hartk\xE4se",
  "ofenk\xE4se",
  "sandwichscheiben",
  "eier",
  "freilandeier",
  "bio-eier",
  "ei",
  "tofu",
  "r\xE4uchertofu",
  "seidentofu",
  "seitan",
  "veggie hack",
  "hummus",
  "tzatziki",
  "guacamole",
  "kartoffelsalat",
  "nudelsalat",
  "eiersalat",
  "krautsalat",
  "meistersalat",
  "brotaufstrich",
  "pizzateig",
  "bl\xE4tterteig",
  "flammkuchenteig",
  "klo\xDFteig",
  "gnocchi",
  "fleisch",
  "~fleisch",
  "hackfleisch",
  "rinderhackfleisch",
  "rinderhack",
  "schweinehack",
  "schweinefilet",
  "schweineschnitzel",
  "schweinenacken",
  "schweinebauch",
  "schnitzel",
  "kotelett",
  "koteletts",
  "gulasch",
  "rindersteak",
  "rumpsteak",
  "roastbeef",
  "rinder-roastbeef",
  "rinder-rouladen",
  "~rouladen",
  "~braten",
  "lachsbraten",
  "entrec\xF4te",
  "rindfleisch",
  "schweinefleisch",
  "kalbfleisch",
  "kalbs-leber",
  "lammfleisch",
  "lamm-h\xFCfte",
  "lamm-medaillons",
  "lammhaxe",
  "kasseler-nackenscheiben",
  "kasseler-lachsscheiben",
  "minutensteaks",
  "ministeaks",
  "h\xE4hnchensteaks",
  "pollo fino",
  "cevapcici",
  "geschnetzeltes",
  "kaninchen",
  "ente",
  "entenbrust",
  "entenschenkel",
  "gans",
  "hafermast~",
  "~g\xE4nse",
  "g\xE4nsekeulen",
  "g\xE4nsebrust",
  "h\xE4hnchen",
  "h\xE4hnchenbrust",
  "h\xE4hnchenbrustfilet",
  "h\xE4hnchenschenkel",
  "h\xFChnchen",
  "pute",
  "putenbrust",
  "putenschnitzel",
  "puten-innenfilet",
  "innenfilet",
  "gefl\xFCgel",
  "wurst",
  "~wurst",
  "bratwurst",
  "bockwurst",
  "wiener w\xFCrstchen",
  "w\xFCrstchen",
  "w\xFCrstel",
  "sacher-w\xFCrstel",
  "frankfurter",
  "leberwurst",
  "mettwurst",
  "bierwurst",
  "lyoner",
  "mortadella",
  "salami",
  "~salami",
  "cervelatwurst",
  "neuburger",
  "schinken",
  "~schinken",
  "prosciutto",
  "kochschinken",
  "lachsschinken",
  "kesselschinken",
  "schwarzw\xE4lder schinken",
  "bierschinken",
  "speck",
  "bacon",
  "aufschnitt",
  "frikadelle",
  "fisch",
  "lachs",
  "~lachs",
  "wildlachs",
  "r\xE4ucherlachs",
  "lachsfilet",
  "lachsfilet-portionen",
  "forelle",
  "kabeljau",
  "seelachs",
  "hering",
  "heringsfilets",
  "matjes",
  "garnele",
  "garnelen",
  "prawns",
  "shrimps",
  "octopusarme",
  "thunfisch"
]);
var INVENTORY_BAKERY_RE = buildBoundaryRegex([
  "brot",
  "vollkornbrot",
  "mischbrot",
  "graubrot",
  "bauernbrot",
  "roggenbrot",
  "dinkelbrot",
  "kn\xE4ckebrot",
  "wasa",
  "toast",
  "toastbrot",
  "sandwichtoast",
  "br\xF6tchen",
  "aufbackbr\xF6tchen",
  "landbr\xF6tchen",
  "semmel",
  "semmeln",
  "croissant",
  "laugenstange",
  "laugenbr\xF6tchen",
  "brezel",
  "baguette",
  "ciabatta",
  "fladenbrot",
  "naan",
  "pita",
  "tortilla",
  "wrap",
  "wraps",
  "d\xFCr\xFCm",
  "burger buns",
  "berliner",
  "krapfen",
  "kuchen",
  "zitronenkuchen",
  "marmorkuchen",
  "muffin",
  "teilchen",
  "zimtschnecke",
  "b\xE4cker"
]);
var INVENTORY_FRESH_RE = buildBoundaryRegex([
  "tomate",
  "tomaten",
  "cherrytomate",
  "cherrytomaten",
  "rispentomate",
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
  "romanasalat",
  "ronanasalat",
  "r\xF6mersalat",
  "lollosalat",
  "bataviasalat",
  "eichblattsalat",
  "krachsalat",
  "pfl\xFCcksalat",
  "endivie",
  "chicor\xE9e",
  "radicchio",
  "rucola",
  "spinat",
  "babyspinat",
  "blattspinat",
  "paprika",
  "spitzpaprika",
  "chili",
  "peperoni",
  "jalape\xF1o",
  "karotte",
  "karotten",
  "m\xF6hre",
  "m\xF6hren",
  "zwiebel",
  "zwiebeln",
  "speisezwiebeln",
  "rote zwiebeln",
  "schalotte",
  "schalotten",
  "fr\xFChlingszwiebeln",
  "lauchzwiebeln",
  "lauch",
  "porree",
  "knoblauch",
  "knoblauchzehe",
  "kartoffel",
  "kartoffeln",
  "speisekartoffeln",
  "s\xFC\xDFkartoffel",
  "s\xFC\xDFkartoffeln",
  "brokkoli",
  "broccoli",
  "blumenkohl",
  "r\xF6schen",
  "r\xF6schen-trio",
  "blumenkohlr\xF6schen",
  "brokkolir\xF6schen",
  "gem\xFCsetrio",
  "gem\xFCse-trio",
  "gem\xFCsemix",
  "gem\xFCse-mix",
  "gem\xFCsemischung",
  "ofengem\xFCse",
  "grillgem\xFCse",
  "romanesco",
  "rosenkohl",
  "wei\xDFkohl",
  "weisskohl",
  "rotkohl",
  "wirsing",
  "spitzkohl",
  "kohlrabi",
  "zucchini",
  "aubergine",
  "fenchel",
  "sellerie",
  "staudensellerie",
  "knollensellerie",
  "spargel",
  "radieschen",
  "rettich",
  "rote bete",
  "pastinake",
  "k\xFCrbis",
  "hokkaido",
  "butternut",
  "prinzessbohnen",
  "pilz",
  "pilze",
  "champignon",
  "champignons",
  "pfifferling",
  "sommertr\xFCffel",
  "ingwer",
  "zitronengras",
  "petersilie",
  "basilikum",
  "schnittlauch",
  "koriander",
  "dill",
  "minze",
  "salbei",
  "thymian",
  "rosmarin",
  "suppengr\xFCn",
  "apfel",
  "\xE4pfel",
  "tafel\xE4pfel",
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
  "beeren",
  "erdbeere",
  "erdbeeren",
  "blaubeere",
  "blaubeeren",
  "heidelbeeren",
  "himbeere",
  "himbeeren",
  "brombeere",
  "brombeeren",
  "johannisbeeren",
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
  "passionsfr\xFCchte",
  "maracuja",
  "kaktusfeige",
  "kaktusfeigen",
  "melone",
  "melonen-mix",
  "galiamelone",
  "wassermelone",
  "honigmelone",
  "avocado",
  "granatapfel",
  "feige"
]);
var NON_FOOD_RECEIPT_EXCLUDE_RE = buildBoundaryRegex([
  "toilettenpapier",
  "klopapier",
  "k\xFCchenrolle",
  "k\xFCchent\xFCcher",
  "zewa",
  "taschent\xFCcher",
  "sp\xFClmittel",
  "handsp\xFClmittel",
  "sp\xFClmaschinentabs",
  "sp\xFClmaschinencaps",
  "geschirrsp\xFCltabs",
  "sp\xFCltabs",
  "klarsp\xFCler",
  "waschmittel",
  "vollwaschmittel",
  "colorwaschmittel",
  "~megaperls",
  "weichsp\xFCler",
  "allzweckreiniger",
  "badreiniger",
  "wc-reiniger",
  "wc-frisch",
  "glasreiniger",
  "entkalker",
  "scheuermilch",
  "lufterfrischer",
  "duschgel",
  "duschbad",
  "shampoo",
  "haarsp\xFClung",
  "handseife",
  "fl\xFCssigseife",
  "zahnpasta",
  "zahncreme",
  "zahnb\xFCrste",
  "mundsp\xFClung",
  "deo",
  "deodorant",
  "bodyspray",
  "bodylotion",
  "handcreme",
  "sonnencreme",
  "rasierer",
  "rasierklingen",
  "windeln",
  "feuchtt\xFCcher",
  "wattepads",
  "tampons",
  "binden",
  "m\xFCllbeutel",
  "gefrierbeutel",
  "backpapier",
  "alufolie",
  "frischhaltefolie",
  "duftkerze",
  "teelichter",
  "kerze",
  "batterien",
  "batterie",
  "gl\xFChbirne",
  "led-lampe",
  "bratpfanne",
  "kochtopf",
  "katzenfutter",
  "katzennahrung",
  "hundefutter",
  "hundenahrung",
  "katzenstreu",
  "alleinfuttermittel",
  "blumenerde",
  "feuerwerk",
  "zeitschrift",
  "magazin",
  "tabak",
  "zigarette",
  "zigaretten",
  "briefmarke",
  "telefonkarte"
]);
function isOrnamentalPlantText(text) {
  const norm = normalizeClassifyText(text);
  if (!ORNAMENTAL_PLANTS_RE.test(norm)) return false;
  if (KAKTUSFEIGE_GUARD_RE.test(norm)) return false;
  if (CULINARY_HERB_RE.test(norm) && !GARDEN_SUBSTRATE_GUARD_RE.test(norm)) return false;
  if (!GARDEN_SUBSTRATE_GUARD_RE.test(norm) && !ORNAMENTAL_FLOWER_SPECIFIC_RE.test(norm) && hasAnyRecognizedFoodSignal(norm)) {
    return false;
  }
  return true;
}
function isCulinaryHerbFoodText(text) {
  const norm = normalizeClassifyText(text);
  if (!CULINARY_HERB_RE.test(norm)) return false;
  if (GARDEN_SUBSTRATE_GUARD_RE.test(norm)) return false;
  if (DRUGSTORE_CARE_RE.test(norm) || HOUSEHOLD_CLEANING_RE.test(norm)) return false;
  if (OFFER_DRINK_RE.test(norm) && !NON_BEVERAGE_COOKING_GUARD_RE.test(norm)) return false;
  return true;
}
function hasAnyRecognizedFoodSignal(text) {
  return CULINARY_HERB_RE.test(text) || FOOD_DAIRY_GUARD_RE.test(text) || BAKING_PANTRY_GUARD_RE.test(text) || INVENTORY_FROZEN_RE.test(text) || INVENTORY_ASIA_RE.test(text) || INVENTORY_PANTRY_DRY_RE.test(text) || INVENTORY_CHILLED_RE.test(text) || INVENTORY_BAKERY_RE.test(text) || INVENTORY_FRESH_RE.test(text) || isBeverageOfferText(text) || isSnackOrDessertText(text);
}
function hasCookingFoodSignal(text) {
  return CULINARY_HERB_RE.test(text) || FOOD_PLANT_MILK_RE.test(text) || FOOD_DAIRY_GUARD_RE.test(text) || BAKING_PANTRY_GUARD_RE.test(text) || NON_BEVERAGE_COOKING_GUARD_RE.test(text) || INVENTORY_ASIA_RE.test(text) || INVENTORY_PANTRY_DRY_RE.test(text) || INVENTORY_CHILLED_RE.test(text) || INVENTORY_BAKERY_RE.test(text) || INVENTORY_FRESH_RE.test(text) || INVENTORY_FROZEN_RE.test(text) && !FROZEN_NON_PIZZA_GUARD_RE.test(text) && !isSnackOrDessertText(text);
}
function classifyNonFoodOfferCategory(text) {
  const norm = normalizeClassifyText(text);
  if (PET_SUPPLIES_RE.test(norm)) {
    return "Technik, Freizeit & Sonstiges";
  }
  const isHousehold = HOUSEHOLD_CLEANING_RE.test(norm) || KITCHEN_CONSUMABLES_RE.test(norm);
  const isDrugstore = DRUGSTORE_CARE_RE.test(norm) && !(/\bnahrungsergänzung\b/i.test(norm) && (isSnackOrDessertText(norm) || FOOD_DAIRY_GUARD_RE.test(norm)));
  if (isHousehold) {
    if (isDrugstore && !HOUSEHOLD_EXPLICIT_PRODUCT_RE.test(norm) && !KITCHEN_CONSUMABLES_RE.test(norm)) {
      return "Drogerie & Pflege";
    }
    if (!HOUSEHOLD_EXPLICIT_PRODUCT_RE.test(norm) && !KITCHEN_CONSUMABLES_RE.test(norm) && !isDrugstore && hasCookingFoodSignal(norm)) {
      return null;
    }
    return "Haushalt & Reinigung";
  }
  if (isDrugstore) {
    return "Drogerie & Pflege";
  }
  if (isKitchenHomeNonFoodText(norm)) {
    return "K\xFCche & Wohnen";
  }
  if (isOrnamentalPlantText(norm) || TECH_LEISURE_RE.test(norm)) {
    return "Technik, Freizeit & Sonstiges";
  }
  return null;
}
var UMBRELLA_RAW_CATEGORY_SEGMENTS = /* @__PURE__ */ new Set([
  "lebensmittel und getr\xE4nke",
  "lebensmittel & getr\xE4nke",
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
  "saison"
]);
function classifyRawCategorySegment(seg, hasCookingFoodSignal2, isCulinaryHerb) {
  const low = seg.trim().toLowerCase();
  if (!low || UMBRELLA_RAW_CATEGORY_SEGMENTS.has(low)) return null;
  if (/\b(?:katzenfutter|hundefutter|hundezubehör|katzenzubehör|tierbedarf|tiernahrung|tierfutter|haustier|alleinfuttermittel)\b/i.test(
    low
  )) {
    return "Technik, Freizeit & Sonstiges";
  }
  if (/\b(?:waschmittel|putzmittel|reinigung|reinigen|spülmittel|lufterfrischer|müllbeutel|müllentsorgung|toilettenpapier|küchenrolle|servietten|haushalt\s*&\s*reinigung|sanitär)\b/i.test(
    low
  ) || low === "haushalt" && !hasCookingFoodSignal2) {
    return "Haushalt & Reinigung";
  }
  if (/\b(?:drogerie|kosmetik|körperpflege|hygiene|duschgel|haarpflege|gesichtspflege|zahngesundheit|damenhygiene|deo|haarentfernung|rasierer|lippenstifte|damen\s+düfte|herren\s+düfte|duftsets|nahrungsergänzung|erkältungsmittel|nagelpflegeartikel|schmuck|drogerie\s*&\s*pflege)\b/i.test(
    low
  )) {
    return "Drogerie & Pflege";
  }
  if (!hasCookingFoodSignal2 && /\b(?:küche\s*&\s*wohnen|kueche\s*&\s*wohnen|essgeschirr|aufbewahrungsbehälter|filtersysteme|küchengeräte|haushaltswaren|küchenhelfer|kochgeschirr|geschirr|wohnen|möbel|heimtextilien|dekoration|kerzen|weihnachtsdeko)\b/i.test(
    low
  )) {
    return "K\xFCche & Wohnen";
  }
  if (/\b(?:technik|elektronik|gesundheitselektronik|freizeit|werkzeug|baumarkt|farben|auto|brennstoffe|feuerwerk|lampen|leuchten|arbeitsbekleidung|bekleidung|mode|pullover|schuhe|socken|unterwäsche|sport|spiele|spielwaren|plüschtiere|bausteine|non-food|nonfood)\b/i.test(
    low
  )) {
    return "Technik, Freizeit & Sonstiges";
  }
  if (/\b(?:garten|gartenpflanzen|gartenbepflanzung|zimmerpflanzen|pflanzen)\b/i.test(low)) {
    if (isCulinaryHerb || hasCookingFoodSignal2) return null;
    return "Technik, Freizeit & Sonstiges";
  }
  if (/\b(?:snacks\s*&\s*getränke|snacks\s*&\s*getraenke|snacks|knabbereien|knabberartikel|salzgebäck|chips|nussmix|studentenfutter|proteinriegel|protein-riegel|süßwaren|süßigkeiten|schokoladen|schokolade|schokoaufstrich|kekse|fruchtgummi|kaffee|tee|softdrinks|wasser|bier|wein|rotweine|weissweine|weißweine|roséweine|sekt|champagner|cava|liköre|wodka|cocktails|spirituosen|alkohol|eis|speiseeis|desserts|getränke|getraenke)\b/i.test(
    low
  )) {
    return hasCookingFoodSignal2 ? null : "Snacks & Getr\xE4nke";
  }
  if (/\b(?:käse|hartkäse|weichkäse|schnittkäse|joghurt|milch|butter|margarine|speisefette|eier|wurst|würste|schinken|salami|fleisch|rindfleisch|schweinefleisch|geflügel|wildfleisch|hackfleisch|mariniertes\s+fleisch|tiefkühlfleisch|tiefkühlgerichte|tiefkühlkost|tiefkühlprodukte|tiefkühlgemüse|pommes|frischfisch|räucherfisch|meeresfrüchte|fischkonserven|gemüsekonserven|konserven|fertiggerichte|suppen|saucen|obst|gemüse|küchenkräuter|beeren|melonen|zitrusfrüchte|exotische\s+früchte|trockenobst|paprika|tomaten|salate\s+und\s+blattgemüse|wurzelgemüse|zwiebeln\s+und\s+knoblauch|nudeln|eier-teigwaren|teigwaren|reis|mehl|mehle|stärken|getreide|backzutaten|backzubehör|fonds|soßen|hollandaise|pesto|dips|salatdressing|essig|essig\s+und\s+balsamico|öle\s+und\s+fette|gewürzmischungen|salz|honig|marmeladen|herzhafte\s+aufstriche|brot|antipasti|babynahrung|instantgerichte|kartoffelgerichte|nüsse)\b/i.test(
    low
  )) {
    return "Kochen";
  }
  return null;
}
function classifyRawOfferCategoryHint(rawCategory, hasCookingFoodSignal2, isCulinaryHerb) {
  const cleaned = normalizeClassifyText(rawCategory);
  if (!cleaned) return null;
  const segments = cleaned.split(/\s*(?:>|\||\/|;|,)\s*/).map((s) => s.trim()).filter(Boolean);
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const match = classifyRawCategorySegment(segments[i], hasCookingFoodSignal2, isCulinaryHerb);
    if (match) return match;
  }
  return classifyRawCategorySegment(cleaned, hasCookingFoodSignal2, isCulinaryHerb);
}
function classifyOfferWithConfidence(product, rawCategory = "", unit = "") {
  const productText = normalizeClassifyText(product);
  const unitText = normalizeClassifyText(unit);
  const combined = `${productText} ${unitText}`.trim();
  const nonFoodFromProduct = classifyNonFoodOfferCategory(combined);
  if (nonFoodFromProduct) {
    return { category: nonFoodFromProduct, confident: true };
  }
  const isCulinaryHerb = isCulinaryHerbFoodText(combined);
  const isPlantMilk = FOOD_PLANT_MILK_RE.test(combined);
  const isDairyFood = FOOD_DAIRY_GUARD_RE.test(combined);
  const isBakingStaple = BAKING_PANTRY_GUARD_RE.test(combined);
  const hasFoodMatch = hasAnyRecognizedFoodSignal(combined);
  const isNonBeverageCooking = NON_BEVERAGE_COOKING_GUARD_RE.test(combined);
  const isExplicitConfectioneryOrDessert = EXPLICIT_CONFECTIONERY_OR_DESSERT_RE.test(combined) || COMPOUND_ICE_CREAM_RE.test(combined);
  const isFrozenSavory = INVENTORY_FROZEN_RE.test(combined) && !FROZEN_NON_PIZZA_GUARD_RE.test(combined) && !isSnackOrDessertText(combined);
  const hasCookingSignal = isCulinaryHerb || isPlantMilk || isDairyFood || isBakingStaple || isNonBeverageCooking || isFrozenSavory || hasCookingFoodSignal(combined);
  if (rawCategory) {
    const rawNonFood = classifyRawOfferCategoryHint(rawCategory, hasCookingSignal, isCulinaryHerb);
    if (rawNonFood === "Technik, Freizeit & Sonstiges" && /\b(?:katzenfutter|hundefutter|tiernahrung|tierbedarf|alleinfuttermittel|feuerwerk)\b/i.test(rawCategory)) {
      return { category: rawNonFood, confident: true };
    }
  }
  if (isExplicitConfectioneryOrDessert && !isBakingStaple) {
    return { category: "Snacks & Getr\xE4nke", confident: true };
  }
  if (isBeverageOfferText(combined) && !isNonBeverageCooking && !isPlantMilk) {
    return { category: "Snacks & Getr\xE4nke", confident: true };
  }
  if (isDairyFood || isBakingStaple) {
    return { category: "Kochen", confident: true };
  }
  if (isSnackOrDessertText(combined)) {
    return { category: "Snacks & Getr\xE4nke", confident: true };
  }
  if (isCulinaryHerb || hasCookingSignal || hasFoodMatch || isFrozenSavory || isNonBeverageCooking) {
    return { category: "Kochen", confident: true };
  }
  const fromRaw = classifyRawOfferCategoryHint(rawCategory, hasCookingSignal, isCulinaryHerb);
  if (fromRaw) {
    return { category: fromRaw, confident: false };
  }
  return { category: "Kochen", confident: false };
}
function deriveOfferCategory(product, rawCategory = "", unit = "") {
  return classifyOfferWithConfidence(product, rawCategory, unit).category;
}
var VALID_OFFER_CATEGORIES = /* @__PURE__ */ new Set([
  "Kochen",
  "Snacks & Getr\xE4nke",
  "Haushalt & Reinigung",
  "Drogerie & Pflege",
  "K\xFCche & Wohnen",
  "Technik, Freizeit & Sonstiges"
]);
function repairOfferCategory(offer) {
  const { category: derived, confident } = classifyOfferWithConfidence(offer.product, "", offer.unit || "");
  if (!VALID_OFFER_CATEGORIES.has(offer.offerCategory)) {
    return derived;
  }
  if (offer.offerCategory === derived) {
    return offer.offerCategory;
  }
  if (confident) {
    return derived;
  }
  const noteNorm = normalizeClassifyText(offer.note || "");
  if (noteNorm && !isKitchenHomeNonFoodText(noteNorm) && !DRUGSTORE_CARE_RE.test(noteNorm) && !HOUSEHOLD_CLEANING_RE.test(noteNorm) && !PET_SUPPLIES_RE.test(noteNorm)) {
    if (hasAnyRecognizedFoodSignal(noteNorm) || isCulinaryHerbFoodText(noteNorm)) {
      if (isSnackOrDessertText(noteNorm) && !FOOD_DAIRY_GUARD_RE.test(noteNorm) && !INVENTORY_FRESH_RE.test(noteNorm)) {
        return "Snacks & Getr\xE4nke";
      }
      return "Kochen";
    }
  }
  const looksLikeCupFoodUnit = /\bbecher\b/i.test(offer.unit || "") && /\b\d+\s*(?:-\s*\d+\s*)?-?\s*(?:g|ml)\b/i.test(offer.unit || "");
  if (offer.offerCategory === "K\xFCche & Wohnen" && looksLikeCupFoodUnit && !isKitchenHomeNonFoodText(offer.product)) {
    return derived;
  }
  return offer.offerCategory;
}
function inferInventoryCategory(name, options) {
  const text = normalizeClassifyText(name);
  const offerCategory = options?.offerCategory;
  const isNonBeverageCooking = NON_BEVERAGE_COOKING_GUARD_RE.test(text);
  const isPlantMilk = FOOD_PLANT_MILK_RE.test(text);
  const isDairyFood = FOOD_DAIRY_GUARD_RE.test(text);
  const isBakingStaple = BAKING_PANTRY_GUARD_RE.test(text);
  const isExplicitConfectioneryOrDessert = EXPLICIT_CONFECTIONERY_OR_DESSERT_RE.test(text) || COMPOUND_ICE_CREAM_RE.test(text);
  if (PET_SUPPLIES_RE.test(text)) {
    return { category: "K\xFCche & Non-Food", shelfLifeDays: 365, confident: true };
  }
  if (DRUGSTORE_CARE_RE.test(text) || HOUSEHOLD_CLEANING_RE.test(text) && (HOUSEHOLD_EXPLICIT_PRODUCT_RE.test(text) || KITCHEN_CONSUMABLES_RE.test(text) || !hasCookingFoodSignal(text))) {
    return { category: "Haushalt & Drogerie", shelfLifeDays: 365, confident: true };
  }
  if (KITCHEN_CONSUMABLES_RE.test(text) || isKitchenHomeNonFoodText(text) || isOrnamentalPlantText(text) || TECH_LEISURE_RE.test(text)) {
    return { category: "K\xFCche & Non-Food", shelfLifeDays: 365, confident: true };
  }
  if ((INVENTORY_FROZEN_RE.test(text) || COMPOUND_ICE_CREAM_RE.test(text)) && !FROZEN_NON_PIZZA_GUARD_RE.test(text)) {
    return { category: "Tiefk\xFChl", shelfLifeDays: 120, confident: true };
  }
  if (INVENTORY_ASIA_RE.test(text)) {
    return { category: "Asia / Spezial", shelfLifeDays: 180, confident: true };
  }
  if (isBeverageOfferText(text) && !isNonBeverageCooking && !isPlantMilk) {
    return { category: "Getr\xE4nke", shelfLifeDays: 90, confident: true };
  }
  if (isExplicitConfectioneryOrDessert && !isBakingStaple || OFFER_SNACK_RE.test(text) && !isDairyFood && !isBakingStaple) {
    return { category: "Snacks & S\xFC\xDFes", shelfLifeDays: 60, confident: true };
  }
  if (INVENTORY_PANTRY_DRY_RE.test(text) || isBakingStaple) {
    return { category: "Trocken & Konserven", shelfLifeDays: 180, confident: true };
  }
  if (INVENTORY_CHILLED_RE.test(text) || isDairyFood) {
    return { category: "K\xFChlung (Milch/Fleisch/Tofu)", shelfLifeDays: 8, confident: true };
  }
  if (INVENTORY_BAKERY_RE.test(text)) {
    return { category: "Backwaren & Sonstiges", shelfLifeDays: 5, confident: true };
  }
  if (INVENTORY_FRESH_RE.test(text) || isCulinaryHerbFoodText(text)) {
    return { category: "Frisch & Gem\xFCse", shelfLifeDays: 6, confident: true };
  }
  if (offerCategory === "Drogerie & Pflege" || offerCategory === "Haushalt & Reinigung") {
    return { category: "Haushalt & Drogerie", shelfLifeDays: 365, confident: false };
  }
  if (offerCategory === "K\xFCche & Wohnen" || offerCategory === "Technik, Freizeit & Sonstiges") {
    return { category: "K\xFCche & Non-Food", shelfLifeDays: 365, confident: false };
  }
  if (offerCategory === "Snacks & Getr\xE4nke") {
    return { category: "Snacks & S\xFC\xDFes", shelfLifeDays: 60, confident: false };
  }
  return { category: "Trocken & Konserven", shelfLifeDays: 180, confident: false };
}

// src/lib/catalogs.ts
var QUICK_STORES = [
  "Penny",
  "Aldi S\xFCd",
  "Aldi Nord",
  "Lidl",
  "Rewe",
  "Edeka",
  "Kaufland",
  "Netto Marken-Discount",
  "Norma",
  "dm",
  "Go Asia"
];
var STORE_GROUPS = [
  {
    id: "asia_international",
    label: "Asia & International",
    items: [
      "Go Asia",
      "Tains",
      "Vinh-Loi",
      "Heng Long",
      "iShop / Ochama",
      "Oriental / T\xFCrkischer Supermarkt",
      "Mix Markt",
      "Indischer Supermarkt",
      "Italienischer Feinkostmarkt"
    ]
  },
  {
    id: "supermarkets",
    label: "Superm\xE4rkte & Discounter",
    items: [
      "Penny",
      "Aldi S\xFCd",
      "Aldi Nord",
      "Lidl",
      "Rewe",
      "Edeka",
      "Kaufland",
      "Netto Marken-Discount",
      "Netto (Scottie)",
      "Norma",
      "Hit",
      "Globus",
      "Marktkauf",
      "Famila",
      "Tegut",
      "Combi"
    ]
  },
  {
    id: "organic",
    label: "Bio & Unverpackt",
    items: [
      "Alnatura",
      "Denn's Biomarkt",
      "Bio Company",
      "VollCorner",
      "Reformhaus",
      "Unverpackt-Laden"
    ]
  },
  {
    id: "drugstore",
    label: "Drogerie & Sonderposten",
    items: ["dm", "Rossmann", "M\xFCller", "Budni", "Action", "Thomas Philipps"]
  },
  {
    id: "market_delivery",
    label: "Markt, Gro\xDFhandel & Lieferung",
    items: [
      "Wochenmarkt",
      "B\xE4ckerei / Metzgerei",
      "Metro",
      "Selgros",
      "Picnic",
      "Knuspr"
    ]
  }
];
var EXPANDED_STORE_CATALOG = Array.from(
  /* @__PURE__ */ new Set([...QUICK_STORES, ...STORE_GROUPS.flatMap((g) => g.items)])
);
var EQUIPMENT_GROUPS = [
  {
    id: "basics",
    label: "Grundausstattung",
    items: [
      "Herd/Kochplatten",
      "Gro\xDFer Kochtopf",
      "Bratpfanne",
      "Scharfes Messer & Schneidebrett",
      "Wasserkocher",
      "Sieb/Nudelsieb"
    ]
  },
  {
    id: "heat_appliances",
    label: "Ger\xE4te & Hitze",
    items: [
      "Backofen",
      "Induktionskochfeld",
      "Gasherd",
      "Mikrowelle",
      "Hei\xDFluftfritteuse (Airfryer)",
      "Reiskocher",
      "Schnellkochtopf / Instant Pot",
      "Slow Cooker / Schongarer",
      "Dampfgarer",
      "Kontaktgrill / Sandwichmaker",
      "Toaster",
      "Waffeleisen",
      "Multizerkleinerer / Thermomix-Stil",
      "Brotbackautomat",
      "Eismaschine",
      "Raclette / Fondue",
      "Sous-Vide-Garer"
    ]
  },
  {
    id: "pots_pans_baking",
    label: "T\xF6pfe, Pfannen & Backen",
    items: [
      "Wok",
      "Gusseisenpfanne",
      "Edelstahlpfanne",
      "Beschichtete Pfanne",
      "Grillpfanne",
      "Kleiner Stieltopf",
      "Br\xE4ter / Dutch Oven",
      "D\xE4mpfeinsatz / Bambusd\xE4mpfer",
      "Auflaufform",
      "Backblech",
      "Springform / Kastenform",
      "Muffinform / Tarteform",
      "Pizzastein",
      "Teigrolle / Nudelholz"
    ]
  },
  {
    id: "prep_tools",
    label: "Vorbereitung & Messen",
    items: [
      "K\xFCchenwaage",
      "Messbecher",
      "Messl\xF6ffel-Set",
      "Sparsch\xE4ler/Reibe",
      "Feinreibe / Zestenrei\xDFer",
      "Schneebesen & Teigschaber",
      "R\xFChrsch\xFCssel-Set",
      "K\xFCchenschere",
      "Reiswaschsieb / Feinsieb",
      "P\xFCrierstab/Standmixer",
      "Hochleistungsmixer",
      "Zerkleinerer / Food Processor",
      "K\xFCchenmaschine",
      "Handr\xFChrger\xE4t",
      "Nudelmaschine",
      "Mandoline / Gem\xFCsehobel",
      "Knoblauchpresse",
      "M\xF6rser & St\xF6\xDFel",
      "Salatschleuder",
      "Zitruspresse",
      "Kochthermometer"
    ]
  },
  {
    id: "coffee_drinks",
    label: "Kaffee, Tee & Getr\xE4nke",
    items: [
      "Filterkaffeemaschine",
      "Siebtr\xE4ger / Espressomaschine",
      "Espressokocher / Moka",
      "French Press / AeroPress",
      "Kaffeem\xFChle",
      "Milchsch\xE4umer",
      "Teekanne / Tee-Sieb",
      "Wassersprudler (SodaStream)",
      "Entsafter / Slow Juicer"
    ]
  },
  {
    id: "storage",
    label: "K\xFChlung & Aufbewahrung",
    items: [
      "Gefrierfach",
      "Gro\xDFer Tiefk\xFChler",
      "Frischhaltedosen / Meal-Prep-Boxen",
      "Einmachgl\xE4ser",
      "Vakuumierer"
    ]
  }
];
var REGIONAL_CUISINE_OPTIONS = [
  "Deutsch / Hausmannskost",
  "Mediterran / Italienisch",
  "Asiatisch",
  "Chinesisch / Sichuan",
  "Japanisch",
  "Koreanisch",
  "Thail\xE4ndisch",
  "Vietnamesisch",
  "Indisch",
  "Griechisch",
  "T\xFCrkisch / Levante",
  "Mexikanisch",
  "Amerikanisch / Comfort Food",
  "Franz\xF6sisch",
  "Osteurop\xE4isch / Nordisch",
  "Spanisch / Tapas"
];
var COOKING_STYLE_OPTIONS = [
  "Express (< 15 Min)",
  "Fertig & Schnell (Aufw\xE4rmen)",
  "Schnelle Feierabendk\xFCche (< 25 Min)",
  "One-Pot / Pfannengerichte",
  "Wok & Stir-Fry",
  "Ofenblech / Auflauf",
  "Suppen & Eint\xF6pfe",
  "Bowls & Salate",
  "Meal-Prep geeignet",
  "Low-Effort / Wenig Abwasch",
  "Vorratsschrank-Gericht",
  "D\xE4mpfen & Schonend",
  "Airfryer-Gerichte",
  "Grillen & Kontaktgrill",
  "Proteinreich / Fitness",
  "Budget-Fokus / Sparsam",
  "Resteverwertung",
  "Fr\xFChst\xFCck & Brunch",
  "G\xE4ste & Wochenende",
  "Saisonale Frischk\xFCche",
  "Herzhaft Backen",
  "S\xFC\xDFe Hauptgerichte / Pfannkuchen",
  "Kalt / No-Cook"
];
var DISPLAY_PRESETS = {
  minimal: {
    density: "minimal",
    inventory: {
      showCategory: false,
      showPackaging: false,
      showExpiry: true,
      showStockBreakdown: true,
      showTotalWeight: false,
      showLocation: false,
      showStore: false,
      showPrice: false,
      showTags: false,
      showNotes: false,
      showAddedAt: false
    },
    offers: {
      showPhoto: false,
      showUnitPrice: true,
      showPackaging: false,
      showCategory: false,
      showDiscount: true,
      showValidity: false,
      showSaleLabel: false
    },
    cooking: {
      showSummary: true,
      showIngredients: false,
      showEquipmentNote: false,
      showTags: false,
      showCost: true,
      showSource: false
    },
    planner: {
      showPantryItems: false,
      showBuyItems: true,
      showCost: true,
      showPrepTime: true,
      showStoreHint: true,
      showShoppingPhotos: false,
      showShoppingCategory: false,
      showShoppingPrice: true,
      showShoppingNote: false
    },
    budget: {
      showWeeklyPace: true,
      showDailyPace: false,
      showCategory: true,
      showNote: false,
      showProgressBar: true
    },
    inbox: {
      showCategory: false,
      showPackaging: false,
      showPrice: true,
      showOpenedFlag: true
    }
  },
  standard: {
    density: "standard",
    inventory: {
      showCategory: true,
      showPackaging: true,
      showExpiry: true,
      showStockBreakdown: true,
      showTotalWeight: true,
      showLocation: false,
      showStore: false,
      showPrice: false,
      showTags: true,
      showNotes: false,
      showAddedAt: false
    },
    offers: {
      showPhoto: true,
      showUnitPrice: true,
      showPackaging: false,
      showCategory: true,
      showDiscount: true,
      showValidity: true,
      showSaleLabel: true
    },
    cooking: {
      showSummary: true,
      showIngredients: true,
      showEquipmentNote: false,
      showTags: true,
      showCost: true,
      showSource: true
    },
    planner: {
      showPantryItems: true,
      showBuyItems: true,
      showCost: true,
      showPrepTime: true,
      showStoreHint: true,
      showShoppingPhotos: true,
      showShoppingCategory: false,
      showShoppingPrice: true,
      showShoppingNote: true
    },
    budget: {
      showWeeklyPace: true,
      showDailyPace: false,
      showCategory: true,
      showNote: true,
      showProgressBar: true
    },
    inbox: {
      showCategory: true,
      showPackaging: false,
      showPrice: true,
      showOpenedFlag: true
    }
  },
  detailed: {
    density: "detailed",
    inventory: {
      showCategory: true,
      showPackaging: true,
      showExpiry: true,
      showStockBreakdown: true,
      showTotalWeight: true,
      showLocation: true,
      showStore: true,
      showPrice: true,
      showTags: true,
      showNotes: true,
      showAddedAt: true
    },
    offers: {
      showPhoto: true,
      showUnitPrice: true,
      showPackaging: true,
      showCategory: true,
      showDiscount: true,
      showValidity: true,
      showSaleLabel: true
    },
    cooking: {
      showSummary: true,
      showIngredients: true,
      showEquipmentNote: true,
      showTags: true,
      showCost: true,
      showSource: true
    },
    planner: {
      showPantryItems: true,
      showBuyItems: true,
      showCost: true,
      showPrepTime: true,
      showStoreHint: true,
      showShoppingPhotos: true,
      showShoppingCategory: true,
      showShoppingPrice: true,
      showShoppingNote: true
    },
    budget: {
      showWeeklyPace: true,
      showDailyPace: true,
      showCategory: true,
      showNote: true,
      showProgressBar: true
    },
    inbox: {
      showCategory: true,
      showPackaging: true,
      showPrice: true,
      showOpenedFlag: true
    }
  }
};
var DEFAULT_DISPLAY_PREFERENCES = DISPLAY_PRESETS.standard;

// src/lib/offerDedup.ts
var EMBEDDED_QTY_PACK_RE = /(?:^|\b)(?:\d+\s*[x×*]\s*)?\d+(?:[.,]\d+)?(?:\s*-\s*\d+(?:[.,]\d+)?)?\s*-?\s*(?:kg|g|gr|gramm|ml|cl|l|liter|wl|waschladungen|tabs?|rollen?|stück|stk\.?|er)(?:\s*-\s*(?:becher|packung|pckg|pack|beutel|dose|dosen|glas|gläser|flasche|flaschen|schale|netz|zellulosenetz|karton|tafel|riegel|tube))?(?=$|[^a-zäöüß0-9])/gi;
var ASSORTMENT_OR_PARENS_TAIL_RE = /(?:,\s*|\(\s*)(?:z\.?\s*b\.?|beispielsweise|u\.?\s*a\.?|versch\.?\s*sorten|verschiedene\s+sorten|div\.?\s*sorten|diverse\s+sorten|alle\s+sorten)\b.*$/gi;
var MULTIWORD_FILLER_RE = /\b(?:versch\.?|verschiedene|div\.?|diverse|alle|ausgewählte|weitere)\s+(?:sorten|geschmacksrichtungen|varianten)\b/gi;
var CANONICAL_FILLER_WORDS = /* @__PURE__ */ new Set([
  "versch",
  "verschiedene",
  "div",
  "diverse",
  "sorten",
  "sorte",
  "aktion",
  "aktionspreis",
  "aktionspack",
  "preishit",
  "kn\xFCller",
  "knueller",
  "superkn\xFCller",
  "wochenkn\xFCller",
  "kracher",
  "angebot",
  "je",
  "ca",
  "zb",
  "ua",
  "becher",
  "packung",
  "pckg",
  "pack",
  "beutel",
  "dose",
  "dosen",
  "glas",
  "flasche",
  "flaschen",
  "schale",
  "netz",
  "zellulosenetz",
  "karton",
  "bundle",
  "tafel",
  "tube",
  "st\xFCck",
  "stk",
  "frisch",
  "frische",
  "frischer",
  "frisches",
  "original"
]);
var CANONICAL_OFFER_NAME_CACHE = /* @__PURE__ */ new Map();
var OFFER_RANGE_CACHE = /* @__PURE__ */ new Map();
function cleanOfferDisplayName(product) {
  const tokens = (product || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (tokens.length <= 1) return tokens.join(" ");
  for (let n = 3; n >= 1; n -= 1) {
    let i = 0;
    while (i + 2 * n <= tokens.length) {
      let match = true;
      for (let k = 0; k < n; k += 1) {
        if (tokens[i + k].toLowerCase() !== tokens[i + n + k].toLowerCase()) {
          match = false;
          break;
        }
      }
      if (match) {
        tokens.splice(i + n, n);
      } else {
        i += 1;
      }
    }
  }
  return tokens.join(" ");
}
function normalizeCanonicalOfferName(product) {
  const rawKey = product || "";
  const cached = CANONICAL_OFFER_NAME_CACHE.get(rawKey);
  if (cached !== void 0) return cached;
  let text = rawKey.replace(/\u00ad/g, "").replace(/[\u00a0\u2007\u202f]/g, " ").replace(/[\u2010-\u2015\u2212]/g, "-").replace(/[®™©*†‡]/g, "").trim().toLowerCase();
  if (!text) {
    if (CANONICAL_OFFER_NAME_CACHE.size >= 4e3) CANONICAL_OFFER_NAME_CACHE.clear();
    CANONICAL_OFFER_NAME_CACHE.set(rawKey, "");
    return "";
  }
  text = text.replace(/\bmueller\b/g, "m\xFCller").replace(/\bsued\b/g, "s\xFCd").replace(/\bkueche\b/g, "k\xFCche").replace(/\bgemuese\b/g, "gem\xFCse").replace(/\bfruechte\b/g, "fr\xFCchte").replace(/\bsuess\b/g, "s\xFC\xDF");
  text = text.replace(ASSORTMENT_OR_PARENS_TAIL_RE, " ");
  text = text.replace(MULTIWORD_FILLER_RE, " ");
  text = text.replace(EMBEDDED_QTY_PACK_RE, " ");
  const tokens = text.replace(/[^a-zäöüß0-9\s]/g, " ").split(/\s+/).map((t) => t.trim()).filter((t) => t.length > 0 && !CANONICAL_FILLER_WORDS.has(t));
  const res = tokens.join(" ").trim();
  if (CANONICAL_OFFER_NAME_CACHE.size >= 4e3) CANONICAL_OFFER_NAME_CACHE.clear();
  CANONICAL_OFFER_NAME_CACHE.set(rawKey, res);
  return res;
}
var RANGE_OR_SINGLE_QTY_RE = /(?:(\d+)\s*[x×*]\s*)?(\d+(?:[.,]\d+)?)(?:\s*-\s*(\d+(?:[.,]\d+)?))?\s*-?\s*(kg|g|gr|gramm|ml|cl|l|liter|wl|waschladungen|tabs?|rollen?|stück|stk\.?)\b/i;
function parseOfferComparableRange(unit = "", product = "") {
  const cacheKey = `${unit}\0${product}`;
  const cached = OFFER_RANGE_CACHE.get(cacheKey);
  if (cached !== void 0) return cached;
  const source = `${unit} ${product}`.replace(/\u00ad/g, "").replace(/[\u00a0\u2007\u202f]/g, " ").replace(/[\u2010-\u2015\u2212]/g, "-").trim();
  const match = source.match(RANGE_OR_SINGLE_QTY_RE);
  if (!match) {
    if (OFFER_RANGE_CACHE.size >= 4e3) OFFER_RANGE_CACHE.clear();
    OFFER_RANGE_CACHE.set(cacheKey, null);
    return null;
  }
  const mult = match[1] ? Math.max(1, Number.parseInt(match[1], 10)) : 1;
  const lowRaw = Number.parseFloat(match[2].replace(",", "."));
  const highRaw = match[3] ? Number.parseFloat(match[3].replace(",", ".")) : lowRaw;
  if (!Number.isFinite(lowRaw) || lowRaw <= 0 || !Number.isFinite(highRaw) || highRaw <= 0) {
    return null;
  }
  const low = Math.min(lowRaw, highRaw) * mult;
  const high = Math.max(lowRaw, highRaw) * mult;
  const u = match[4].toLowerCase().replace(/\.$/, "");
  const multipack = mult > 1;
  let parsedRange = null;
  if (u === "g" || u === "gr" || u === "gramm") {
    parsedRange = { kind: "weight_g", min: low, max: high, multipack };
  } else if (u === "kg") {
    parsedRange = { kind: "weight_g", min: low * 1e3, max: high * 1e3, multipack };
  } else if (u === "ml") {
    parsedRange = { kind: "volume_ml", min: low, max: high, multipack };
  } else if (u === "cl") {
    parsedRange = { kind: "volume_ml", min: low * 10, max: high * 10, multipack };
  } else if (u === "l" || u === "liter") {
    parsedRange = { kind: "volume_ml", min: low * 1e3, max: high * 1e3, multipack };
  } else if (u === "wl" || u === "waschladungen") {
    parsedRange = { kind: "count_wl", min: low, max: high, multipack };
  } else if (u === "tab" || u === "tabs") {
    parsedRange = { kind: "count_tab", min: low, max: high, multipack };
  } else if (u === "rolle" || u === "rollen") {
    parsedRange = { kind: "count_rolle", min: low, max: high, multipack };
  } else if (u === "st\xFCck" || u === "stk") {
    parsedRange = !multipack && high <= 1 ? null : { kind: "count_stk", min: low, max: high, multipack };
  }
  if (OFFER_RANGE_CACHE.size >= 4e3) OFFER_RANGE_CACHE.clear();
  OFFER_RANGE_CACHE.set(cacheKey, parsedRange);
  return parsedRange;
}
function areOfferSizesCompatible(a, b) {
  if (!a && !b) return true;
  if (!a) return !b.multipack && !(b.kind === "count_stk" && b.max >= 2);
  if (!b) return !a.multipack && !(a.kind === "count_stk" && a.max >= 2);
  if (a.kind !== b.kind || a.multipack !== b.multipack) return false;
  if (Math.max(a.min, b.min) <= Math.min(a.max, b.max)) return true;
  const minVal = Math.min(a.min, b.min);
  const maxVal = Math.max(a.max, b.max);
  return maxVal / minVal <= 1.45;
}
function computeOfferComparableUnitValue(price, range) {
  if (!Number.isFinite(price) || price <= 0 || !range) return null;
  const mid = (range.min + range.max) / 2;
  if (mid <= 0) return null;
  if (range.kind === "weight_g" || range.kind === "volume_ml") {
    return { kind: range.kind, value: Math.round(price / (mid / 1e3) * 100) / 100 };
  }
  return { kind: range.kind, value: Math.round(price / mid * 100) / 100 };
}
function scoreOfferImageUrl(url) {
  const clean = (url || "").trim().toLowerCase();
  if (!clean) return 0;
  if (clean.includes("img.hit.de/")) return 4;
  if (clean.includes("mg2de.b-cdn.net/")) return clean.includes("large.webp") ? 3 : 2;
  if (clean.includes("content-media.bonial.biz/")) {
    return clean.endsWith("/main.jpg") || clean.includes("/main.jpg?") ? 1 : 2;
  }
  return 3;
}
function storeKey(store) {
  return (store || "").toLowerCase().replace(/[^a-z0-9äöüß]+/g, " ").trim();
}
function getStoreFavoriteRank(store, favoriteSet) {
  if (favoriteSet.size === 0) return 0;
  const key = storeKey(store);
  if (favoriteSet.has(key)) return 1;
  for (const fav of favoriteSet) {
    if (fav && (key.includes(fav) || fav.includes(key))) return 1;
  }
  return 0;
}
function pickPreferredOfferCandidate(current, candidate, currentRange, candidateRange, favoriteSet) {
  if (Math.abs(candidate.price - current.price) >= 5e-3) {
    return candidate.price < current.price ? { winner: candidate, loser: current, winnerRange: candidateRange } : { winner: current, loser: candidate, winnerRange: currentRange };
  }
  const curUnit = computeOfferComparableUnitValue(current.price, currentRange);
  const candUnit = computeOfferComparableUnitValue(candidate.price, candidateRange);
  if (curUnit && candUnit && curUnit.kind === candUnit.kind && Math.abs(candUnit.value - curUnit.value) >= 0.01) {
    return candUnit.value < curUnit.value ? { winner: candidate, loser: current, winnerRange: candidateRange } : { winner: current, loser: candidate, winnerRange: currentRange };
  }
  const curOrig = current.originalPrice ?? 0;
  const candOrig = candidate.originalPrice ?? 0;
  if (Math.abs(candOrig - curOrig) >= 0.01) {
    return candOrig > curOrig ? { winner: candidate, loser: current, winnerRange: candidateRange } : { winner: current, loser: candidate, winnerRange: currentRange };
  }
  const curFav = getStoreFavoriteRank(current.store, favoriteSet);
  const candFav = getStoreFavoriteRank(candidate.store, favoriteSet);
  if (candFav !== curFav) {
    return candFav > curFav ? { winner: candidate, loser: current, winnerRange: candidateRange } : { winner: current, loser: candidate, winnerRange: currentRange };
  }
  const metaScore = (o) => (o.unit.trim() ? 4 : 0) + (o.basePrice.trim() ? 2 : 0) + scoreOfferImageUrl(o.imageUrl) + (o.validUntil ? 1 : 0);
  const curMeta = metaScore(current);
  const candMeta = metaScore(candidate);
  if (candMeta !== curMeta) {
    return candMeta > curMeta ? { winner: candidate, loser: current, winnerRange: candidateRange } : { winner: current, loser: candidate, winnerRange: currentRange };
  }
  return { winner: current, loser: candidate, winnerRange: currentRange };
}
function mergeCompatibleOfferMetadata(winner, loser, sameStore) {
  const next = { ...winner };
  const samePrice = Math.abs(winner.price - loser.price) < 5e-3;
  const winnerImgScore = scoreOfferImageUrl(next.imageUrl);
  const loserImgScore = scoreOfferImageUrl(loser.imageUrl);
  if (loser.imageUrl && (sameStore && loserImgScore > winnerImgScore || !next.imageUrl && loserImgScore > 0)) {
    next.imageUrl = loser.imageUrl;
  }
  let unitChanged = false;
  if (!next.unit.trim() && loser.unit.trim()) {
    next.unit = loser.unit;
    unitChanged = true;
  }
  if (samePrice) {
    if (!next.basePrice.trim() && loser.basePrice.trim()) {
      next.basePrice = loser.basePrice;
    }
    if (!next.originalPrice && loser.originalPrice && loser.originalPrice > next.price) {
      next.originalPrice = loser.originalPrice;
    }
    if (!next.saleLabel && loser.saleLabel) {
      next.saleLabel = loser.saleLabel;
    }
  }
  if (sameStore) {
    if (!next.validFrom && loser.validFrom) next.validFrom = loser.validFrom;
    if (!next.validUntil && loser.validUntil) next.validUntil = loser.validUntil;
  }
  if (unitChanged) {
    next.offerCategory = repairOfferCategory({
      product: next.product,
      offerCategory: next.offerCategory,
      unit: next.unit,
      note: next.note
    });
  }
  return next;
}
function deduplicateOffersCanonical(offers, options) {
  const sameStoreOnly = Boolean(options?.sameStoreOnly);
  const favoriteSet = new Set((options?.favoriteStores ?? []).map((s) => storeKey(s)).filter(Boolean));
  const buckets = /* @__PURE__ */ new Map();
  const orderedClusters = [];
  for (const raw of offers) {
    const cleanProduct = (raw.product || "").trim();
    if (!cleanProduct || !Number.isFinite(raw.price) || raw.price <= 0) continue;
    const repairedCategory = repairOfferCategory({
      product: cleanProduct,
      offerCategory: raw.offerCategory,
      unit: raw.unit,
      note: raw.note
    });
    const prepared = {
      ...raw,
      product: cleanProduct,
      unit: (raw.unit || "").trim(),
      basePrice: (raw.basePrice || "").trim(),
      offerCategory: repairedCategory
    };
    const canonicalName = normalizeCanonicalOfferName(cleanProduct) || cleanProduct.toLowerCase();
    const bucketKey = sameStoreOnly ? `${storeKey(prepared.store)}::${canonicalName}` : canonicalName;
    const range = parseOfferComparableRange(prepared.unit, cleanProduct);
    const bucket = buckets.get(bucketKey);
    if (!bucket) {
      const cluster = { offer: prepared, range };
      buckets.set(bucketKey, [cluster]);
      orderedClusters.push(cluster);
      continue;
    }
    const matchCluster = bucket.find((c) => areOfferSizesCompatible(c.range, range));
    if (!matchCluster) {
      const cluster = { offer: prepared, range };
      bucket.push(cluster);
      orderedClusters.push(cluster);
      continue;
    }
    const { winner, loser, winnerRange } = pickPreferredOfferCandidate(
      matchCluster.offer,
      prepared,
      matchCluster.range,
      range,
      favoriteSet
    );
    const sameStore = storeKey(winner.store) === storeKey(loser.store);
    matchCluster.offer = mergeCompatibleOfferMetadata(winner, loser, sameStore);
    matchCluster.range = winnerRange ?? matchCluster.range ?? range;
  }
  return orderedClusters.map((c) => c.offer);
}
function deduplicateOffersCheapestAcrossStores(offers, favoriteStores = []) {
  return deduplicateOffersCanonical(offers, {
    sameStoreOnly: false,
    favoriteStores
  });
}

// src/lib/domain.ts
var BASIC_EQUIPMENT_SET = new Set(EQUIPMENT_GROUPS[0].items);
var DEFAULT_EQUIPMENT = Object.fromEntries(
  EQUIPMENT_GROUPS.flatMap(
    (group) => group.items.map((name) => [name, BASIC_EQUIPMENT_SET.has(name)])
  )
);
var CUISINE_OPTIONS = Array.from(
  /* @__PURE__ */ new Set([...REGIONAL_CUISINE_OPTIONS, ...COOKING_STYLE_OPTIONS])
);
var KNOWN_BRANDS = [
  "san fabio",
  "oro di parma",
  "rewe beste wahl",
  "gut & g\xFCnstig",
  "gut&g\xFCnstig",
  "g&g",
  "flying goose",
  "lee kum kee",
  "dr. oetker",
  "dr oetker",
  "oetker",
  "develey",
  "kania",
  "alnatura",
  "mutti",
  "heinz",
  "oro",
  "thomy",
  "s&b",
  "kikkoman",
  "barilla",
  "knorr",
  "maggi",
  "oatly",
  "alpro",
  "exquisa",
  "philadelphia",
  "weihenstephan",
  "kerrygold",
  "milsani",
  "ja!",
  "lao gan ma",
  "aroy-d",
  "golden phoenix",
  "nongshim",
  "samyang",
  "buldak",
  "yum yum",
  "kewpie",
  "taifun",
  "mae ploy",
  "cock brand",
  "bibigo",
  "sempio",
  "dennree",
  "otafuku",
  "ajinomoto",
  "yamasa",
  "marukome",
  "hikari miso",
  "cj bibigo",
  "ottogi",
  "paldo",
  "indomie",
  "mama",
  "nissin",
  "koka",
  "de cecco",
  "rummo",
  "buitoni",
  "berio",
  "bertolli",
  "laoganma",
  "healthy boy",
  "megachef",
  "squid brand",
  "tiparos",
  "pearl river bridge",
  "haday",
  "lkk",
  "choya",
  "mizkan",
  "shirakiku",
  "hakubaku",
  "jongga",
  "k-classic",
  "k-bio",
  "k-take it veggie",
  "freshona",
  "combino",
  "milbona",
  "vemondo",
  "cucina",
  "gourmet",
  "king's crown",
  "dmbio",
  "balea",
  "denkmit",
  "isana",
  "domol",
  "enerbio",
  "rewe bio",
  "edeka bio",
  "edeka",
  "rewe",
  "lidl",
  "aldi",
  "kaufland",
  "dm",
  "rossmann",
  "naturgut",
  "food for future",
  "penny",
  "andechser",
  "berchtesgadener",
  "b\xE4renmarke",
  "landliebe",
  "m\xFCller",
  "ehrmann",
  "danone",
  "z\xF6tt",
  "zotti",
  "president",
  "galbani",
  "k\xF6lln",
  "seitenbacher",
  "schwartau",
  "langnese",
  "darbo",
  "zentis",
  "hela",
  "bautz'ner",
  "k\xFChne",
  "hengstenberg",
  "bonduelle",
  "iglo",
  "frosta",
  "persil",
  "ariel",
  "somat",
  "finish",
  "pril",
  "frosch",
  "zewa",
  "tempo",
  "nivea",
  "sanella",
  "wiltmann",
  "best moments",
  "namdong",
  "rama",
  "becel",
  "l\xE4tta",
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
  "rotk\xE4ppchen",
  "krombacher",
  "bitburger",
  "beck's",
  "erdinger",
  "franziskaner",
  "ruffles",
  "ruf",
  "mondamin",
  "go-tan",
  "bamboo garden",
  "tuc",
  "la vie",
  "herta",
  "rana",
  "giovanni rana",
  "sodebo",
  "tulip",
  "reinert",
  "gutfried",
  "gutfleisch",
  "r\xFCgenwalder",
  "ruegenwalder",
  "r\xFCgenwalder m\xFChle",
  "billie green",
  "wiesenhof",
  "zimbo",
  "meica",
  "abraham",
  "steinhaus",
  "nutella",
  "milka",
  "lindt",
  "ritter sport",
  "wagner",
  "like meat",
  "beyond meat",
  "garden gourmet",
  "greenforce",
  "velmondo",
  "mcdonald's",
  "mcdonalds",
  "sainsbury's",
  "tesco",
  "carrefour",
  "auchan",
  "leclerc",
  "intermarch\xE9",
  "edeka",
  "rewe",
  "aldi",
  "lidl",
  "kaufland",
  "rossmann",
  "dm"
];
var PRIVATE_LABEL_PREFIXES = [
  "rewe beste wahl",
  "rewe feine welt",
  "rewe bio",
  "gut & g\xFCnstig",
  "gut&g\xFCnstig",
  "gut und g\xFCnstig",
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
  "ja!"
];
function stripStoreLinePrefix(text) {
  const cleaned = (text || "").replace(/\s+/g, " ").trim();
  const low = cleaned.toLowerCase().replace(/\s*&\s*/g, " & ");
  const sorted = [...PRIVATE_LABEL_PREFIXES].sort((a, b) => b.length - a.length);
  for (const prefix of sorted) {
    if (low.startsWith(`${prefix} `)) {
      const normalizedClean = cleaned.replace(/\s*&\s*/g, " & ");
      const rest = normalizedClean.slice(prefix.length).replace(/^[\s\-–·:]+/, "").trim();
      if (rest.length >= 3) return rest;
    }
  }
  return cleaned;
}
var PACKAGING_LABELS = {
  tube: "Tube",
  can: "Dose",
  jar: "Glas",
  bottle: "Flasche",
  carton: "Karton",
  cup: "Becher",
  bag: "Beutel",
  block: "St\xFCck/Block",
  fresh: "Frisch",
  frozen: "Tiefk\xFChl"
};
var CONTAINER_KEYWORDS = {
  tube: ["tube", "tuben", "squeeze", "quetschtube"],
  can: ["dose", "dosen", "tin", "can", "canned", "konserve", "konserven", "blechdose", "ringpull"],
  jar: ["glas", "gl\xE4ser", "glaeser", "jar", "schraubglas", "einmachglas", "weithalsglas"],
  bottle: ["flasche", "flaschen", "bottle", "spender", "pumpflasche", "kanister"],
  carton: ["tetrapak", "tetra pak", "tetrabrik", "tetra brik", "brik", "combibloc", "karton", "milchkarton", "getr\xE4nkekarton", "getraenkekarton", "schachtel", "box"],
  cup: ["becher", "cup", "tub", "schale", "wanne", "tray"],
  bag: ["packung", "pack", "beutel", "netz", "t\xFCte", "tuete", "bag", "pouch", "sack", "standbeutel", "nachf\xFCllpack"],
  block: ["block", "st\xFCck", "stueck", "tafel", "laib", "vakuum", "riegel"],
  frozen: ["tiefk\xFChl", "tiefkuehl", "tk", "tiefgefroren", "frozen"],
  fresh: ["frisch", "bund", "knolle", "lose", "rispe", "kopf", "frischware"]
};
var DEFAULT_CONTAINER_RULES = [
  [["tomatenmark", "tomato paste", "wasabi", "zahnpasta", "knoblauchpaste", "ingwerpaste", "senf", "remoulade"], "tube"],
  [["kokosmilch", "kokosnuss-milch", "kokosnussmilch", "kokosnuss milch", "thunfisch", "dosentomaten", "gehackte tomaten", "st\xFCckige tomaten", "gesch\xE4lte tomaten", "polpa", "pizzatomaten", "mais", "kidney"], "can"],
  [["tiefk\xFChl", "tiefkuehl", "tk-", "pizza", "fischst\xE4bchen", "schlemmerfilet", "fries", "frites", "pommes", "wedges", "kroketten", "r\xF6sti", "kartoffelpuffer", "kaisergem\xFCse", "speiseeis", "eiscreme", "joghurt eis", "joghurteis", "fruchteis", "milcheis"], "frozen"],
  [["passata", "passierte tomaten", "sojasauce", "sojaso\xDFe", "teriyaki", "essig", "balsamico", "sriracha", "ketchup", "bbq sauce", "sweet chili", "oliven\xF6l", "raps\xF6l", "sonnenblumen\xF6l", "sesam\xF6l", "brat\xF6l", "pflanzencreme", "pflanzen creme", "pflanzen-creme", "bratcreme", "cola", "fanta", "sprite", "limo", "saft", "wasser", "sprudel", "bier", "wein", "duschgel", "shampoo", "sp\xFClung", "sp\xFClmittel", "geschirrsp\xFClmittel", "waschmittel", "weichsp\xFCler", "allzweckreiniger", "badreiniger", "wc-reiniger", "glasreiniger", "hygienereiniger", "duftsp\xFCler", "handseife", "fl\xFCssigseife", "cremeseife", "frosch"], "bottle"],
  [["tomatensauce", "tomatenso\xDFe", "nudelsauce", "bolognese", "sugo", "marinara", "arrabbiata", "erdnussbutter", "erdnussmus", "mandelmus", "tahini", "pesto", "honig", "marmelade", "konfit\xFCre", "chili\xF6l", "chilioel", "currypaste", "paprikapulver", "gew\xFCrz"], "jar"],
  [["hafermilch", "haferdrink", "sojamilch", "mandelmilch", "milch", "eier", "freilandeier", "bio-eier", "spaghetti"], "carton"],
  [["frischk\xE4se", "frischkaese", "h\xFCttenk\xE4se", "huettenkaese", "ricotta", "mascarpone", "schmand", "cr\xE8me fra\xEEche", "creme fraiche", "quark", "joghurt", "skyr", "sahne", "spr\xFChsahne", "cremefine", "kochcreme", "hafersahne", "sojasahne", "kokossahne", "reissahne", "mandelsahne", "pflanzensahne"], "cup"],
  [["butter", "margarine", "pflanzenfett", "kokosfett", "frittierfett", "speisefett", "palmin", "biskin", "alsan", "rama", "becel", "sanella", "l\xE4tta", "tofu", "tempeh", "k\xE4se", "kaese", "gouda", "parmesan", "mozzarella", "m\xF6zzarelli", "mozzarelli", "cheddar", "feta", "brot", "schokolade", "bacon", "speck"], "block"],
  [["reis", "basmati", "jasminreis", "linse", "mehl", "kartoffelmehl", "kartoffelst\xE4rke", "haferflocken", "zucker", "m\xFCsli", "penne", "fusilli", "rigatoni", "kartoffel", "zwiebel", "chips", "nachos", "knabbermix", "nussmix", "studentenfutter", "kaffee", "kaffeebohnen", "sp\xFClmaschinentabs", "geschirrsp\xFCltabs"], "bag"],
  [["spinat", "brokkoli", "paprika", "karotte", "m\xF6hre", "moehre", "knoblauch", "fr\xFChlingszwiebel", "gurke", "zucchini", "champignon", "pilz", "cherrytomate", "rispentomate", "tomate", "avocado", "apfel", "banane", "zitrone", "lachs"], "fresh"]
];
var LIQUID_TOMATO_CONFLICTS = [
  "passata",
  "passiert",
  "dosentomaten",
  "gesch\xE4lt",
  "geschaelt",
  "tomato puree",
  "tomato pur\xE9e",
  "polpa",
  "st\xFCckige tomaten",
  "gehackte tomaten",
  "chopped tomatoes"
];
var HOUSEHOLD_ICON_KEYWORDS = [
  "waschmittel",
  "weichsp\xFCler",
  "w\xE4scheduft",
  "w\xE4scheparf\xFCm",
  "sp\xFClmaschinentabs",
  "geschirrsp\xFCltabs",
  "sp\xFClmaschinen-tabs",
  "geschirrsp\xFCl-tabs",
  "sp\xFCltabs",
  "powerballs",
  "geschirrsp\xFClmittel",
  "sp\xFClmittel",
  "sp\xFClbalsam",
  "klarsp\xFCler",
  "allzweckreiniger",
  "badreiniger",
  "wc-reiniger",
  "wc-frisch",
  "wc frisch",
  "wc-stein",
  "wc-gel",
  "wc-einh\xE4nger",
  "klostein",
  "duftsp\xFCler",
  "duftstempel",
  "glasreiniger",
  "bodenreiniger",
  "hygienereiniger",
  "backofenreiniger",
  "edelstahlreiniger",
  "rohrreiniger",
  "abflussreiniger",
  "entkalker",
  "scheuermilch",
  "fleckenentferner",
  "fleckensalz",
  "fleckenspray",
  "gallseife",
  "toilettenpapier",
  "klopapier",
  "k\xFCchenrolle",
  "k\xFCchent\xFCcher",
  "taschent\xFCcher",
  "servietten",
  "m\xFCllbeutel",
  "gefrierbeutel",
  "alufolie",
  "frischhaltefolie",
  "backpapier",
  "putzschwamm",
  "mikrofasertuch",
  "swiffer",
  "bref",
  "sagrotan",
  "domestos",
  "viss",
  "ajax",
  "der general",
  "pril",
  "fairy",
  "finish",
  "somat",
  "persil",
  "ariel",
  "lenor",
  "vernel",
  "kuschelweich",
  "zewa",
  "tempo"
];
var DRUGSTORE_ICON_KEYWORDS = [
  "gesichtsreiniger",
  "hautreiniger",
  "porenreiniger",
  "reinigungsschaum",
  "reinigungsmilch",
  "shampoo",
  "haarsp\xFClung",
  "conditioner",
  "haarkur",
  "duschgel",
  "duschbad",
  "duschcreme",
  "cremedusche",
  "badesalz",
  "schaumbad",
  "handseife",
  "fl\xFCssigseife",
  "cremeseife",
  "seife",
  "zahnpasta",
  "zahncreme",
  "zahnb\xFCrste",
  "mundsp\xFClung",
  "deodorant",
  "deo-roller",
  "deo-spray",
  "bodyspray",
  "bodylotion",
  "bodybutter",
  "k\xF6rperbutter",
  "handcreme",
  "fu\xDFcreme",
  "fu\xDFbalsam",
  "gesichtscreme",
  "tagescreme",
  "nachtcreme",
  "pflegecreme",
  "hautcreme",
  "wundschutzcreme",
  "babysanft",
  "babybad",
  "babywaschgel",
  "sonnencreme",
  "sonnenmilch",
  "lippenpflege",
  "labello",
  "mizellenwasser",
  "gesichtsmaske",
  "tuchmaske",
  "rasierer",
  "rasierklinge",
  "rasierschaum",
  "windeln",
  "pampers",
  "feuchtt\xFCcher",
  "wattepads",
  "tampons",
  "damenbinden",
  "monatsbinden",
  "hygienebinden",
  "slipeinlagen",
  "parf\xFCm",
  "parfum"
];
var COMPOUND_ICON_RULES = [
  [["gesichtsreiniger", "hautreiniger", "porenreiniger", "reinigungsschaum", "reinigungsmilch"], "drugstore"],
  [HOUSEHOLD_ICON_KEYWORDS, "household"],
  [DRUGSTORE_ICON_KEYWORDS, "drugstore"],
  [["bratpfanne", "schmorpfanne", "grillpfanne", "wokpfanne", "kochtopf", "topfset", "auflaufform", "backform", "schneidebrett", "kochmesser", "vorratsdose", "frischhaltedose", "thermoskanne", "trinkflasche", "trinkbecher", "kaffeebecher", "thermobecher", "wasserkocher", "stabmixer", "handmixer", "standmixer", "kaffeemaschine", "teelicht", "tischgrill", "elektrogrill", "gasgrill", "holzkohlegrill", "kugelgrill"], "kitchenware"],
  [["batterien", "batterie", "akku", "powerbank", "ladekabel", "usb-c", "ladeger\xE4t", "steckdosenleiste", "gl\xFChbirne", "leuchtmittel", "led-lampe", "led-birne", "kopfh\xF6rer", "werkzeug", "akkuschrauber", "bohrer", "s\xE4gemehl", "holzmehl"], "electronics"],
  [["katzenfutter", "katzennahrung", "katzennassfutter", "katzenstreu", "hundefutter", "hundenahrung", "hundenassfutter", "tiernahrung", "alleinfuttermittel", "kaustangen", "knabberstangen", "knuspertaschen", "katzenmilch", "katzengras", "sheba", "whiskas", "purina", "vitakraft", "winston", "max's world", "maxs world", "mila's world", "milas world", "gourmet gold", "gourmet perle", "gourmet mon petit", "felix so gut wie es aussieht", "felix doppelt lecker", "cachet", "romeo", "dokas", "dreamies", "cesar", "pedigree", "frolic", "kitekat", "animonda", "dein bestes", "catsan", "biokat's", "biokats"], "pet"],
  [["bettw\xE4sche", "handtuch", "duschtuch", "kopfkissen", "dekokissen", "wohndecke", "fleecedecke", "socken", "t-shirt", "jacke", "pullover"], "textile"],
  [["blumenerde", "pflanzerde", "blumentopf", "zimmerpflanze", "topfpflanze", "weihnachtsstern", "weihnachtskaktus", "orchidee", "christrose", "gartend\xFCnger", "rasend\xFCnger", "gie\xDFkanne", "hornmehl", "knochenmehl", "blutmehl", "urgesteinsmehl", "steinmehl"], "garden"],
  [["tomatenmark (dose)", "tomatenmark dose", "dose tomatenmark"], "tomato_can"],
  [["tomatenmark", "tomato paste", "dreifach konzentriert", "3-fach konzentriert"], "tomato_paste"],
  [["dosentomaten", "gehackte tomaten", "st\xFCckige tomaten", "gesch\xE4lte tomaten", "polpa", "pizzatomaten"], "tomato_can"],
  [["tomatensauce", "tomatenso\xDFe", "nudelsauce", "bolognese", "sugo", "passata", "passierte tomaten"], "sauce_pot"],
  [["chili\xF6l", "chilioel", "knoblauch\xF6l", "kr\xE4uter\xF6l", "sesam\xF6l", "oliven\xF6l", "raps\xF6l", "sonnenblumen\xF6l", "pflanzen\xF6l", "speise\xF6l", "brat\xF6l", "pflanzencreme", "pflanzen creme", "pflanzen-creme", "bratcreme"], "oil"],
  [["paprikapulver", "knoblauchpulver", "chilipulver", "chiliflocken", "currypulver", "salz", "pfeffer", "br\xFChe", "gew\xFCrz"], "salt"],
  [["joghurt eis", "joghurteis", "fruchteis", "milcheis", "speiseeis", "eiscreme", "frozen yogurt", "tk-pizza", "tiefk\xFChl", "tk-", "fischst\xE4bchen", "schlemmerfilet", "pfannengem\xFCse", "fries", "frites", "pommes", "wedges", "kartoffelwedges", "kroketten", "r\xF6sti", "kartoffelpuffer", "kaisergem\xFCse", "rahmspinat"], "frozen"],
  [["frischk\xE4se", "h\xFCttenk\xE4se", "ricotta", "mascarpone", "schmand", "cr\xE8me fra\xEEche", "creme fraiche", "quark", "joghurt", "skyr", "sahne", "spr\xFChsahne", "cremefine", "kochcreme", "hafersahne", "sojasahne", "kokossahne", "reissahne", "mandelsahne", "pflanzensahne", "kondensmilch", "kaffeesahne"], "cream_dairy"],
  [["kartoffelmehl", "kartoffelst\xE4rke", "speisest\xE4rke", "maisst\xE4rke", "weizenst\xE4rke", "reismehl", "maismehl", "mandelmehl", "kokosmehl", "kichererbsenmehl", "buchweizenmehl", "sojamehl", "roggenmehl", "dinkelmehl", "weizenmehl", "vollkornmehl", "pizzamehl", "saucenbinder", "so\xDFenbinder", "mehl", "haferflocken", "zucker", "m\xFCsli", "backpulver", "trockenhefe", "frischhefe", "natron"], "flour"],
  [["nutella", "nuss-nougat", "schokocreme", "haselnusscreme", "erdnussbutter", "erdnussmus", "mandelmus", "tahini", "n\xFCsse", "mandeln", "cashews", "waln\xFCsse"], "nuts"],
  [["sojasauce", "sojaso\xDFe", "teriyaki", "essig", "balsamico", "sriracha"], "sauce_bottle"],
  [["wasabi", "senf", "mayonnaise", "mayo", "remoulade", "currypaste"], "tube_condiment"],
  [["ketchup", "bbq sauce", "sweet chili"], "bottle"],
  [["spaghetti", "penne", "fusilli", "rigatoni", "pasta", "nudeln", "ramen", "udon"], "pasta"],
  [["basmati", "jasminreis", "risotto", "reis"], "rice"],
  [["kartoffelchips", "chips", "flips", "schokolade", "pralinen", "keks", "cookie", "riegel", "protein bar", "protein-bar", "waffle bar", "proteinriegel", "protein pudding", "knabbermix", "nussmix", "studentenfutter", "quetschie", "quetschies", "quetschbeutel", "freche freunde", "gummib\xE4rchen", "haribo", "popcorn", "cracker", "reiscracker", "reiswaffeln", "pringles", "tuc", "grand dessert", "mousse au chocolat"], "snack"],
  [["cola", "fanta", "sprite", "limonade", "orangensaft", "apfelsaft", "schorle", "radler", "prosecco", "eistee", "mineralwasser"], "drink"],
  [["kartoffel", "s\xFC\xDFkartoffel", "gnocchi"], "potato"],
  [["tomate", "cherrytomate", "rispentomate"], "tomato"],
  [["zwiebel", "schalotte", "fr\xFChlingszwiebel", "lauch", "porree"], "onion"],
  [["knoblauch"], "garlic"],
  [["paprika", "chili", "peperoni"], "pepper"],
  [["karotte", "m\xF6hre"], "carrot"],
  [["gurke", "zucchini"], "cucumber"],
  [["brokkoli", "blumenkohl", "r\xF6schen", "gem\xFCsemix", "gem\xFCsetrio", "spinat", "salat", "rucola", "pak choi", "kohl", "petersilie", "schnittlauch", "basilikum", "koriander", "dill", "rosmarin", "thymian"], "greens"],
  [["champignon", "shiitake", "pilz"], "mushroom"],
  [["apfel", "birne", "banane", "avocado", "zitrone", "limette", "limone", "orange", "beeren", "erdbeer", "weintraube", "traube"], "fruit"],
  [["hafermilch", "haferdrink", "sojamilch", "mandelmilch", "milch", "kokosmilch", "kokosnuss-milch", "kokosnussmilch"], "milk"],
  [["gouda", "mozzarella", "m\xF6zzarelli", "mozzarelli", "parmesan", "cheddar", "feta", "emmental", "k\xE4se"], "cheese"],
  [["butter", "margarine", "pflanzenfett", "kokosfett", "frittierfett", "speisefett", "palmin", "biskin", "alsan", "rama", "becel", "sanella", "l\xE4tta"], "butter"],
  [["freilandeier", "bio-eier", "eier", "ei"], "egg"],
  [["tofu", "tempeh", "seitan"], "tofu"],
  [["h\xE4hnchen", "pute", "hackfleisch", "rind", "schwein", "wurst", "schinken", "speck", "bacon", "salami"], "meat"],
  [["lachs", "thunfisch", "fisch", "garnele", "forelle"], "fish"],
  [["brot", "toast", "br\xF6tchen", "semmel", "baguette", "wrap", "tortilla", "brezel"], "bread"],
  [["linse", "kichererbse", "bohne", "kidney", "mais", "erbse"], "legumes"],
  [["kaffee", "espresso", "cappuccino", "kaffeebohnen", "kr\xE4utertee", "gr\xFCntee", "schwarztee", "kamillentee", "fr\xFCchtetee", "pfefferminztee", "tee", "matcha"], "coffee"]
];
var STOPWORDS = /* @__PURE__ */ new Set([
  "und",
  "mit",
  "aus",
  "f\xFCr",
  "der",
  "die",
  "das",
  "ein",
  "eine",
  "bio",
  "classic",
  "original",
  "konzentriert",
  "fach",
  "fix",
  "fettreduziert",
  "light",
  "fein",
  "feine",
  "kernig",
  "kernige",
  "zart",
  "zarte",
  "extra",
  "dr"
]);
var UPPERCASE_KEEP_TOKENS = /* @__PURE__ */ new Set([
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
  "JA"
]);
var PRODUCT_OCR_TYPO_RULES = [
  [/\bm[öo]zzarell[ie]s?\b/gi, "Mozzarella"],
  [/\bmozzar\.?\b|\bmozz\.?\b/gi, "Mozzarella"],
  [/\btom\.?\s*mark\b/gi, "Tomatenmark"],
  [/\bjogh\.?\b|\bnat\.?\s*jogh\.?\b/gi, "Joghurt"],
  [/\bschin\.?k\.?\b/gi, "Schinken"],
  [/\bhaferfl\.?\b/gi, "Haferflocken"],
  [/\bknobl\.?\b/gi, "Knoblauch"],
  [/\bzwieb\.?\b/gi, "Zwiebeln"]
];
var LIGHTING_HARDWARE_RE = /(?:m[üu]ller[-\s]?licht|gl[üu]hbirne|energiesparlampe|sparbirne|leuchtmittel|halogenlampe|led[-\s]?(?:lampe|birne|leuchte|spot|r[öo]hre|panel|band|strip|licht)|filament[-\s]?led|\be27\b|\be14\b|\bgu10\b|\bgu5\.?3\b|\blumen\b|\bkelvin\b|\bdimmbar\b|\blichtfarbe\b|\bwarmwei[ßs]\b|\bkaltwei[ßs]\b|\btageslichtwei[ßs]\b|\bosram\b|\bpaulmann\b|\bledvance\b|\bphilips\s+hue\b|\bbatterie(?:n)?\b|\bakku\b|\bpowerbank\b|\bladekabel\b|\busb-?c\b|\bladeger[äa]t\b|\bsteckdosenleiste\b|\bwerkzeug\b|\bbohrer\b)/i;
var LIGHTING_BIRNE_CONTEXT_RE = /(?:\bbirne\b.*\b(?:led|watt|lumen|volt|lampe|licht|e27|e14|gu10|dimmbar|fassung|sockel)\b|\b(?:led|watt|lumen|volt|lampe|licht|e27|e14|gu10|dimmbar|fassung|sockel)\b.*\bbirne\b|\b\d+(?:[.,]\d+)?\s*w\b.*\b(?:led|birne|lampe|licht|e27|e14|gu10)\b)/i;
var DRUGSTORE_PET_NONFOOD_RE = /\b(?:katzenfutter|katzennahrung|katzennassfutter|katzenstreu|hundefutter|hundenahrung|hundenassfutter|hundesnack|tiernahrung|alleinfuttermittel|shampoo|duschgel|waschmittel|megaperls|weichsp[üu]ler|kuschelweich|sp[üu]lmaschinentabs|sp[üu]lmaschinencaps|geschirrsp[üu]ltabs|wc[-\s]?reiniger|wc[-\s]?frisch|rohrreiniger|entkalker|scheuermilch|lufterfrischer|deodorant|bodyspray|deo[-\s]?roll|zahnpasta|zahncreme|windeln|tampons|damenbinden|monatsbinden|hygienebinden|always\s+ultra|rasierklingen|haarfarbe)\b/i;
function isNonFoodLightingOrHardwareText(text) {
  const s = (text || "").trim();
  if (!s) return false;
  return LIGHTING_HARDWARE_RE.test(s) || LIGHTING_BIRNE_CONTEXT_RE.test(s);
}
function isNonFoodDrugstoreOrPetText(text) {
  const s = (text || "").trim();
  if (!s) return false;
  return DRUGSTORE_PET_NONFOOD_RE.test(s);
}
function sanitizeProductName(rawName) {
  let out = (rawName || "").replace(/\u00a0/g, " ").replace(/[\r\n]+/g, " ").replace(/^[•·\-_*]+\s*/, "").replace(/\s+/g, " ").trim();
  if (!out) return "";
  out = out.replace(/\s*=?\s*-?\d{1,4}(?:[.,]\d{2})\s*(?:€|eur|euro)\s*(?:[x×*]\s*\d{0,3})?\s*$/gi, "").replace(/\s+-?\d{1,4}(?:[.,]\d{2})\s*(?:€|eur|euro)\b(?:\s*[x×*]\s*\d{0,3})?/gi, " ").replace(/\s+(?:€|eur|euro)\s*(?:[x×*]\s*\d{0,3})?\s*$/gi, "").replace(/(?<=\d)\s+[x×*]\s*$/gi, "").replace(/\s+[x×*]\s*$/gi, "").replace(/^\s*\d{1,2}\s+[x×*]\s+(?=[A-ZÄÖÜa-zäöüß])/i, "").replace(/\s+/g, " ").trim();
  for (const [pattern, replacement] of PRODUCT_OCR_TYPO_RULES) {
    out = out.replace(pattern, replacement);
  }
  out = out.replace(/\s+-\s*([A-Za-zÄÖÜäöüß]{3,})/g, ", $1");
  out = out.replace(/\b(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/gi, (_, num, unit) => `${num} ${unit.toLowerCase()}`);
  out = out.replace(/\b([A-Za-zÄÖÜäöüß]{3,})\s+\1\b/gi, (_, w) => {
    if (w === w.toUpperCase() && w.length >= 4 && !UPPERCASE_KEEP_TOKENS.has(w)) {
      return `${w[0].toUpperCase()}${w.slice(1).toLowerCase()}`;
    }
    return w;
  });
  out = out.replace(/\s+([A-ZÄÖÜ]{4,})$/, (_, tail) => {
    if (UPPERCASE_KEEP_TOKENS.has(tail)) return ` ${tail}`;
    return ` ${tail[0]}${tail.slice(1).toLowerCase()}`;
  });
  return out.replace(/^[\s,·;:-]+|[\s,·;:-]+$/g, "").replace(/\s+/g, " ").trim();
}
var COMPOUND_ICON_RULES_COMPILED = COMPOUND_ICON_RULES.map(([keywords, key]) => ({
  key,
  matchers: keywords.map((kw) => {
    if (kw.length <= 3) {
      const esc = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(?:^|[^a-z\xE4\xF6\xFC\xDF0-9])${esc}(?=$|[^a-z\xE4\xF6\xFC\xDF0-9])`, "i");
    }
    return kw;
  })
}));
var ICON_KEY_CACHE = /* @__PURE__ */ new Map();
function resolveIngredientIconKey(name) {
  const rawKey = name || "";
  const cached = ICON_KEY_CACHE.get(rawKey);
  if (cached !== void 0) return cached;
  const clean = sanitizeProductName(rawKey);
  const low = clean.toLowerCase();
  let resolved = "pantry_generic";
  if (!low) {
    resolved = "pantry_generic";
  } else if (low.includes("tomatenmark") && /\b(dose|tin|konserve)\b/.test(low)) {
    resolved = "tomato_can";
  } else {
    const nonFoodCategory = classifyNonFoodOfferCategory(clean);
    if (nonFoodCategory === "Technik, Freizeit & Sonstiges") {
      if (PET_SUPPLIES_RE.test(clean)) resolved = "pet";
      else if (/(?:bettwäsche|handtuch|duschtuch|kopfkissen|dekokissen|wohndecke|fleecedecke|socken|t-shirt|jacke|pullover|jeans|pyjama|schuhe|hausschuhe|leggings)/i.test(low)) {
        resolved = "textile";
      } else if (/(?:blumenerde|pflanzerde|blumentopf|zimmerpflanze|topfpflanze|weihnachtsstern|weihnachtskaktus|orchidee|christrose|gartendünger|rasendünger|gießkanne|hornmehl|knochenmehl|blutmehl|urgesteinsmehl|steinmehl|pflanze)/i.test(low)) {
        resolved = "garden";
      } else {
        resolved = "electronics";
      }
    } else if (nonFoodCategory === "Haushalt & Reinigung") {
      resolved = "household";
    } else if (nonFoodCategory === "Drogerie & Pflege") {
      resolved = "drugstore";
    } else if (nonFoodCategory === "K\xFCche & Wohnen") {
      if (/(?:bettwäsche|handtuch|duschtuch|kopfkissen|dekokissen|wohndecke|fleecedecke)/i.test(low)) {
        resolved = "textile";
      } else {
        resolved = "kitchenware";
      }
    } else {
      outer: for (const rule of COMPOUND_ICON_RULES_COMPILED) {
        for (const m of rule.matchers) {
          if (typeof m === "string" ? low.includes(m) : m.test(low)) {
            resolved = rule.key;
            break outer;
          }
        }
      }
    }
  }
  if (ICON_KEY_CACHE.size >= 3e3) ICON_KEY_CACHE.clear();
  ICON_KEY_CACHE.set(rawKey, resolved);
  return resolved;
}
var BRAND_CANONICAL_ALIASES = {
  "dr oetker": "dr. oetker",
  oetker: "dr. oetker",
  "gut&g\xFCnstig": "gut & g\xFCnstig",
  "gut und g\xFCnstig": "gut & g\xFCnstig",
  "g&g": "gut & g\xFCnstig"
};
var STORE_BRAND_FAMILIES = [
  ["gut & g\xFCnstig", "edeka", "edeka bio"],
  ["rewe beste wahl", "rewe feine welt", "rewe bio", "ja!", "rewe"],
  ["best moments", "san fabio", "naturgut", "food for future", "penny"],
  ["milbona", "freshona", "combino", "italiamo", "vitasia", "chef select", "lidl"],
  ["milsani", "cucina", "aldi"],
  ["k-classic", "k-bio", "k-take it veggie", "kaufland"],
  ["balea", "dmbio", "denkmit", "dm"],
  ["isana", "domol", "enerbio", "rossmann"]
];
function brandsShareFamily(brandA, brandB) {
  const a = (BRAND_CANONICAL_ALIASES[brandA.toLowerCase()] ?? brandA).toLowerCase();
  const b = (BRAND_CANONICAL_ALIASES[brandB.toLowerCase()] ?? brandB).toLowerCase();
  if (a === b) return true;
  return STORE_BRAND_FAMILIES.some((fam) => fam.includes(a) && fam.includes(b));
}
function normalizeBrandSearchText(text) {
  return (text || "").toLowerCase().replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\bm[üu]ller[-\s]?licht\b/g, " muellerlicht ").replace(/\bdr\.?\s*/g, "dr ").replace(/\s*&\s*/g, " & ");
}
function cleanOffBrandLabel(rawBrand) {
  return (rawBrand || "").split(",").map((part) => part.trim().replace(/^[a-z]{2,3}:/i, "").trim()).filter(Boolean)[0] || "";
}
var KNOWN_BRAND_PATTERNS = KNOWN_BRANDS.map((brand) => {
  const brandNorm = normalizeBrandSearchText(brand);
  const escaped = brandNorm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return {
    canonical: BRAND_CANONICAL_ALIASES[brand] ?? brand,
    regex: new RegExp(`(^|[^a-z\xE4\xF6\xFC\xDF0-9])${escaped}($|[^a-z\xE4\xF6\xFC\xDF0-9])`, "i"),
    escaped
  };
});
var KNOWN_BRAND_PREFILTER_RE = new RegExp(
  `(?:^|[^a-z\xE4\xF6\xFC\xDF0-9])(?:${KNOWN_BRAND_PATTERNS.map((p) => p.escaped).join("|")})(?=$|[^a-z\xE4\xF6\xFC\xDF0-9])`,
  "i"
);
var DETECT_KNOWN_BRANDS_CACHE = /* @__PURE__ */ new Map();
function detectKnownBrands(text) {
  const key = text || "";
  const cached = DETECT_KNOWN_BRANDS_CACHE.get(key);
  if (cached !== void 0) return [...cached];
  const withoutPrefix = key.replace(/\b[a-z]{2,3}:(?=[a-zäöüß0-9])/gi, " ");
  const low = normalizeBrandSearchText(withoutPrefix);
  const found = [];
  if (KNOWN_BRAND_PREFILTER_RE.test(low)) {
    for (const pat of KNOWN_BRAND_PATTERNS) {
      if (pat.regex.test(low)) {
        if (!found.includes(pat.canonical) && !found.some((existing) => existing !== pat.canonical && existing.includes(pat.canonical))) {
          found.push(pat.canonical);
        }
      }
    }
  }
  if (DETECT_KNOWN_BRANDS_CACHE.size >= 3e3) DETECT_KNOWN_BRANDS_CACHE.clear();
  DETECT_KNOWN_BRANDS_CACHE.set(key, found);
  return [...found];
}
var CONTAINER_KEYWORD_PATTERNS = Object.entries(CONTAINER_KEYWORDS).map(([kind, words]) => {
  const alt = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return {
    kind,
    regex: new RegExp(`(^|[^a-z\xE4\xF6\xFC\xDF])(?:${alt})(?=$|[^a-z\xE4\xF6\xFC\xDF])`, "i")
  };
});
var DETECT_CONTAINER_CACHE = /* @__PURE__ */ new Map();
function detectContainerKind(text, applyDefaults = false) {
  const cacheKey = `${applyDefaults ? "1" : "0"}:${text || ""}`;
  const cached = DETECT_CONTAINER_CACHE.get(cacheKey);
  if (cached !== void 0) return cached;
  const low = (text || "").toLowerCase().replace(/[\u2010-\u2015\u2212]/g, "-").replace(/kokosnuss[-\s]?milch/g, "kokosmilch");
  let result = "";
  for (const pat of CONTAINER_KEYWORD_PATTERNS) {
    if (pat.regex.test(low)) {
      result = pat.kind;
      break;
    }
  }
  if (!result && applyDefaults) {
    for (const [keywords, kind] of DEFAULT_CONTAINER_RULES) {
      if (keywords.some((kw) => low.includes(kw))) {
        result = kind;
        break;
      }
    }
  }
  if (DETECT_CONTAINER_CACHE.size >= 3e3) DETECT_CONTAINER_CACHE.clear();
  DETECT_CONTAINER_CACHE.set(cacheKey, result);
  return result;
}
function getPackagingLabel(kind) {
  return PACKAGING_LABELS[kind] ?? "";
}
var EXPLICIT_PACKAGING_SUFFIX_RE = /\s*\((?:tube|dose|glas|flasche|karton|tetra\s*pak|becher|beutel|stück\/block|stueck\/block|block|stück|frisch|tiefkühl|tiefkuehl|tk)\)\s*$/i;
function applyPackagingTagToName(name, packaging) {
  const base = name.replace(EXPLICIT_PACKAGING_SUFFIX_RE, "").replace(/\s+/g, " ").trim();
  if (!base || packaging === "auto") return base;
  const label = PACKAGING_LABELS[packaging];
  return label ? `${base} (${label})` : base;
}
function parseGrams(text) {
  const m = text.match(/(\d+(?:[.,]\d+)?)\s*(g|ml|kg|l)\b/i);
  if (!m) return null;
  const val = Number.parseFloat(m[1].replace(",", "."));
  const unit = m[2].toLowerCase();
  return unit === "kg" || unit === "l" ? val * 1e3 : val;
}
function normalizeFoodTextTokens(text) {
  return (text || "").toLowerCase().replace(/[\u2010-\u2015\u2212]/g, "-").replace(/kokosnuss[-\s]?milch/g, "kokosmilch").replace(/\bflüssig(?:e|es|er|en)?\b/g, "fl\xFCssig");
}
function meaningfulTokens(text) {
  const matches = normalizeFoodTextTokens(text).match(/[a-zäöüß]{2,}/g) ?? [];
  return Array.from(new Set(matches.filter((t) => !STOPWORDS.has(t))));
}
var ANIMAL_PROTEIN_OR_DAIRY_QUERY_RE = /\b(?:bacon|speck|schinken|salami|wurst|fleisch|hähnchen|huhn|pute|rind|schwein|hackfleisch|lachs|thunfisch|fisch|garnele|käse|mozzarella|gouda|butter|milch|joghurt|sahne|eier|freilandeier)\b/i;
var PLANT_SUBSTITUTE_CAND_RE = /\b(?:vegetal|végétal|vegan(?:e|er|es|en)?|plant[-\s]?based|pflanzlich(?:e|er|es|en)?|fleischersatz|veggie|ohne\s+fleisch|genuss\s+wie|like\s+meat|beyond\s+meat|la\s+vie|billie\s+green|rügenwalder.*vegan|greenforce)\b/i;
var SNACK_CRACKER_CAND_RE = /\b(?:cracker|crackers|biscuit|biscuits|keks|kekse|cookies?|chips|flips|nachos|popcorn|pretzel|brezel|knabber|tuc|pringles|snack)\b/i;
var PASTA_OR_BAKED_DISH_CAND_RE = /\b(?:giovanni\s+rana|rana|ravioli|tortellini|tortelloni|cappelletti|gnocchi|lasagne|cannelloni|pizza|flammkuchen|nudeln\s+mit|pasta\s+mit|nudelgericht)\b/i;
var READY_MEAL_SALAD_CAND_RE = /\b(?:salade|salat|sandwich|baguette\s+mit|wrap|burger|big\s+tasty|fertiggericht|eintopf|risotto)\b/i;
var SAUCE_SEASONING_CAND_RE = /\b(?:gewürzmischung|gewürzsalz|würzsalz|würzmischung|seasoning|fix\s+für|soße|sauce|dip|dressing|marinade)\b/i;
var FLAT_TRAY_BLOCK_ITEMS_RE = /\b(?:bacon|speck|schinken|salami|wurst|aufschnitt|fleisch|hähnchen|pute|hackfleisch|käse|mozzarella|gouda|tofu|tempeh|lachs)\b/i;
var TRAY_ONLY_KEYWORDS_RE = /\b(?:schale|wanne|tray|barquette)\b/i;
var STRICT_CUP_KEYWORDS_RE = /\b(?:becher|cup|tub|yoghurt|joghurt|quark|skyr|pudding)\b/i;
function scorePhotoCandidate(query, cand) {
  const cleanedQuery = sanitizeProductName(query) || query;
  const queryNoBrackets = cleanedQuery.replace(/[\[\(][^\]\)]*[\]\)]/g, " ").trim();
  const qLow = normalizeFoodTextTokens(cleanedQuery);
  const full = `${cand.brand} ${cand.title} ${cand.packaging} ${cand.quantity}`.trim();
  const fullLow = full.toLowerCase();
  const qTok = meaningfulTokens(queryNoBrackets || cleanedQuery);
  const cTokList = meaningfulTokens(full);
  const cTok = new Set(cTokList);
  const qBrands = detectKnownBrands(cleanedQuery);
  const cBrands = detectKnownBrands(`${cand.brand} ${cand.title}`);
  const brandFamilyMatched = qBrands.length > 0 && qBrands.some((b) => cBrands.some((cb) => brandsShareFamily(b, cb)));
  const qBrandTokens = new Set(qBrands.flatMap((b) => meaningfulTokens(b)));
  const qProductTokens = qTok.filter((t) => !qBrandTokens.has(t));
  const productMatches = qProductTokens.filter(
    (t) => cTok.has(t) || t.length >= 4 && cTokList.some((ct) => ct.includes(t) || t.includes(ct))
  );
  const zeroProductOverlap = qProductTokens.length > 0 && productMatches.length === 0;
  const overlapBase = brandFamilyMatched && qProductTokens.length > 0 ? qProductTokens : qTok;
  const overlap = overlapBase.length ? overlapBase.filter(
    (t) => cTok.has(t) || t.length >= 4 && cTokList.some((ct) => ct.includes(t) || t.includes(ct))
  ).length / overlapBase.length : 0;
  let score = 0.25 + 0.55 * overlap;
  let brandConflict = false;
  let containerConflict = false;
  const reasons = [];
  const qIsHardware = isNonFoodLightingOrHardwareText(cleanedQuery);
  const cIsHardware = isNonFoodLightingOrHardwareText(`${cand.brand} ${cand.title} ${cand.imageUrl || ""}`);
  const qIsDrugstoreOrPet = isNonFoodDrugstoreOrPetText(cleanedQuery);
  const cIsDrugstoreOrPet = isNonFoodDrugstoreOrPetText(`${cand.brand} ${cand.title}`);
  const nonFoodMismatch = !qIsHardware && cIsHardware || !qIsHardware && !qIsDrugstoreOrPet && cIsDrugstoreOrPet;
  const qWantsPlant = PLANT_SUBSTITUTE_CAND_RE.test(cleanedQuery) || /\b(?:tofu|tempeh|seitan|hafermilch|haferdrink|sojadrink|sojamilch|mandelmilch|alsan|margarine)\b/i.test(
    cleanedQuery
  );
  const veganSubstituteMismatch = !nonFoodMismatch && !qWantsPlant && ANIMAL_PROTEIN_OR_DAIRY_QUERY_RE.test(cleanedQuery) && PLANT_SUBSTITUTE_CAND_RE.test(`${cand.brand} ${cand.title}`);
  const candTextNoBrand = `${cand.title}`;
  const culinaryCategoryMismatch = !nonFoodMismatch && !veganSubstituteMismatch && qProductTokens.length > 0 && (SNACK_CRACKER_CAND_RE.test(`${cand.brand} ${candTextNoBrand}`) && !SNACK_CRACKER_CAND_RE.test(cleanedQuery) || PASTA_OR_BAKED_DISH_CAND_RE.test(`${cand.brand} ${candTextNoBrand}`) && !PASTA_OR_BAKED_DISH_CAND_RE.test(cleanedQuery) || READY_MEAL_SALAD_CAND_RE.test(`${cand.brand} ${candTextNoBrand}`) && !READY_MEAL_SALAD_CAND_RE.test(cleanedQuery) || SAUCE_SEASONING_CAND_RE.test(candTextNoBrand) && !SAUCE_SEASONING_CAND_RE.test(cleanedQuery));
  if (nonFoodMismatch) {
    score = Math.min(score, cIsHardware ? 0.04 : 0.08);
    brandConflict = true;
    containerConflict = true;
    reasons.push(cIsHardware ? "Nicht-Lebensmittel (Beleuchtung/Technik)" : "Nicht-Lebensmittel (Drogerie/Tierbedarf)");
  } else if (veganSubstituteMismatch) {
    score = Math.min(score, 0.16);
    brandConflict = true;
    containerConflict = true;
    reasons.push("Pflanzliche Alternative statt Originalprodukt");
  } else if (culinaryCategoryMismatch) {
    score = Math.min(score, 0.2);
    containerConflict = true;
    reasons.push("Anderer Produkttyp (Snack/Pasta/Fertiggericht)");
  } else if (zeroProductOverlap) {
    score = Math.min(score, 0.22);
    brandConflict = true;
    reasons.push("Produktbegriff stimmt nicht \xFCberein");
  }
  if (!nonFoodMismatch && !veganSubstituteMismatch && qBrands.length > 0) {
    if (qBrands.some((b) => cBrands.some((cb) => brandsShareFamily(b, cb)))) {
      if (!zeroProductOverlap) {
        score += 0.22;
      }
    } else if (cBrands.length > 0) {
      score -= 0.65;
      brandConflict = true;
      reasons.push(`Markenkonflikt (${cBrands.join(", ")} statt ${qBrands.join(", ")})`);
    } else {
      score -= 0.3;
      brandConflict = true;
      reasons.push(`Marke fehlt (${qBrands.join(", ")})`);
    }
  }
  const explicitExpected = detectContainerKind(cleanedQuery, false);
  const expected = explicitExpected || detectContainerKind(cleanedQuery, true);
  const actual = detectContainerKind(`${cand.title} ${cand.packaging}`);
  const isCoconutMilk = qLow.includes("kokosmilch") || qLow.includes("kokosnuss-milch") || qLow.includes("kokosnussmilch");
  const coconutCanCartonToleration = isCoconutMilk && (expected === "can" && actual === "carton" || expected === "carton" && actual === "can");
  const candPkgText = `${cand.title} ${cand.packaging}`;
  const flatMeatOrCheeseTrayToleration = expected === "block" && actual === "cup" && FLAT_TRAY_BLOCK_ITEMS_RE.test(cleanedQuery) && TRAY_ONLY_KEYWORDS_RE.test(candPkgText) && !STRICT_CUP_KEYWORDS_RE.test(candPkgText);
  if (!nonFoodMismatch && !veganSubstituteMismatch && expected) {
    if (actual === expected || flatMeatOrCheeseTrayToleration) {
      score += 0.16;
    } else if (actual && actual !== expected) {
      if (coconutCanCartonToleration) {
        score -= 0.12;
      } else {
        score -= 0.55;
        containerConflict = true;
        reasons.push(
          `Verpackung ${getPackagingLabel(actual) || actual} statt ${getPackagingLabel(expected) || expected}`
        );
      }
    }
  }
  if (!nonFoodMismatch && qLow.includes("tomatenmark") && expected === "tube") {
    if (LIQUID_TOMATO_CONFLICTS.some((bad) => fullLow.includes(bad))) {
      score -= 0.6;
      containerConflict = true;
      reasons.push("Fl\xFCssig-/Dosentomaten-Mismatch");
    }
    const grams = parseGrams(`${cand.title} ${cand.quantity}`);
    if (grams !== null && grams >= 350) {
      score -= 0.45;
      containerConflict = true;
      reasons.push(`${Math.round(grams)} g zu gro\xDF f\xFCr Tube`);
    }
  }
  if (brandConflict && !nonFoodMismatch && !veganSubstituteMismatch && !culinaryCategoryMismatch && !zeroProductOverlap && !containerConflict) {
    score = Math.max(0.36, score);
  }
  const clamped = Math.round(Math.max(0, Math.min(1, score)) * 1e3) / 1e3;
  return {
    ...cand,
    score: clamped,
    brandConflict,
    containerConflict,
    nonFoodMismatch: nonFoodMismatch || veganSubstituteMismatch || culinaryCategoryMismatch,
    autoVerify: !nonFoodMismatch && !veganSubstituteMismatch && !culinaryCategoryMismatch && !zeroProductOverlap && cand.source !== "searxng" && clamped >= 0.78 && !brandConflict && !containerConflict,
    reasons
  };
}
var FILL_RE = /(?:\s*[·,|(/\-]\s*|\s+|^)(?:voll|¾\s*voll|3\/4\s*voll|½\s*voll|1\/2\s*voll|¼\s*voll|1\/4\s*voll|kleiner\s*rest|angebrochen|offen)(?:\s*\))?/gi;
function extractFillTag(amount) {
  const low = amount.toLowerCase();
  if (low.includes("kleiner rest")) return "kleiner Rest";
  if (low.includes("\xBC") || low.includes("1/4")) return "\xBC voll";
  if (low.includes("\xBD") || low.includes("1/2")) return "\xBD voll";
  if (low.includes("\xBE") || low.includes("3/4")) return "\xBE voll";
  if (/\bvoll\b/.test(low)) return "voll";
  return "";
}
var PACK_FROM_NAME_RE = /\b(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|stk\.?|st\.?|stück|pack|beutel|dose|glas|flasche|tube|becher)\b/i;
function extractPackAmountFromName(name) {
  const m = (name || "").match(PACK_FROM_NAME_RE);
  if (!m) return "";
  const unitRaw = m[2].toLowerCase().replace(".", "");
  const unit = unitRaw === "st" || unitRaw === "stk" || unitRaw === "st\xFCck" ? "Stk." : unitRaw === "kg" || unitRaw === "g" || unitRaw === "ml" || unitRaw === "l" ? unitRaw : unitRaw;
  return `${m[1]} ${unit}`;
}
var PRICE_LIKE_AMOUNT_RE = /^(?:\d+\s*[x×*]\s*)?\d{1,4}[.,]\d{1,3}(?:\s*[AB12*]{1,2})?$/i;
function sanitizeAmountLabel(amount, fallbackName = "") {
  const existing = extractFillTag(amount || "");
  let base = (amount || "").replace(FILL_RE, " ").replace(/\(\s*\)/g, "").replace(/(?:€|eur|euro)\s*[x×*]?/gi, " ").replace(/^[·,|/\-\s]+|[·,|/\-\s]+$/g, "").replace(/\s+/g, " ").trim();
  base = base.replace(/(\d)\s*(G|KG|ML|L)\b/g, (_, d, u) => `${d} ${u.toLowerCase()}`).replace(/(\d)(g|kg|ml|l)\b/g, "$1 $2");
  if (PRICE_LIKE_AMOUNT_RE.test(base)) {
    base = extractPackAmountFromName(fallbackName) || (existing ? "" : "1 Stk.");
  }
  if (base && existing) return `${base} (${existing})`;
  return base || existing;
}
var ALDI_SUED_PREFIXES = /* @__PURE__ */ new Set([
  "40",
  "41",
  "42",
  "45",
  "47",
  "50",
  "51",
  "52",
  "53",
  "54",
  "55",
  "56",
  "60",
  "61",
  "63",
  "64",
  "65",
  "66",
  "67",
  "68",
  "69",
  "70",
  "71",
  "72",
  "73",
  "74",
  "75",
  "76",
  "77",
  "78",
  "79",
  "80",
  "81",
  "82",
  "83",
  "84",
  "85",
  "86",
  "87",
  "88",
  "89",
  "90",
  "91",
  "92",
  "93",
  "94",
  "95",
  "96",
  "97"
]);
function detectAldiRegion(postalCode) {
  const cleaned = (postalCode || "").trim();
  if (/^\d{2}/.test(cleaned)) {
    return ALDI_SUED_PREFIXES.has(cleaned.slice(0, 2)) ? "Aldi S\xFCd" : "Aldi Nord";
  }
  return "Aldi S\xFCd";
}
var STORE_NORM_CACHE = /* @__PURE__ */ new Map();
var STORE_COMPACT_CACHE = /* @__PURE__ */ new Map();
var STORE_MATCH_CACHE = /* @__PURE__ */ new Map();
function normalizeStoreString(s) {
  const cached = STORE_NORM_CACHE.get(s);
  if (cached !== void 0) return cached;
  const res = (s || "").trim().toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
  if (STORE_NORM_CACHE.size >= 2e3) STORE_NORM_CACHE.clear();
  STORE_NORM_CACHE.set(s, res);
  return res;
}
function compactStoreString(raw, normalized) {
  const cached = STORE_COMPACT_CACHE.get(raw);
  if (cached !== void 0) return cached;
  const res = normalized.replace(/[\s\-_'’./]+/g, "");
  if (STORE_COMPACT_CACHE.size >= 2e3) STORE_COMPACT_CACHE.clear();
  STORE_COMPACT_CACHE.set(raw, res);
  return res;
}
function storeMatches(offerStore, filterStore) {
  const cacheKey = `${offerStore}\0${filterStore}`;
  const cached = STORE_MATCH_CACHE.get(cacheKey);
  if (cached !== void 0) return cached;
  const a = normalizeStoreString(offerStore);
  const b = normalizeStoreString(filterStore);
  let res = false;
  if (!b || b === "alle") {
    res = true;
  } else {
    const ca = compactStoreString(offerStore, a);
    const cb = compactStoreString(filterStore, b);
    if (a === b || ca === cb) {
      res = true;
    } else if (a === "aldi" && (b === "aldi sued" || b === "aldi nord") || b === "aldi" && (a === "aldi sued" || a === "aldi nord")) {
      res = true;
    } else if (ca.includes("goasia") && cb.includes("goasia") || ca.includes("vinhloi") && cb.includes("vinhloi") || ca.includes("henglong") && cb.includes("henglong") || ca.includes("mixmarkt") && cb.includes("mixmarkt") || ca.includes("denns") && cb.includes("denns") || ca.includes("biocompany") && cb.includes("biocompany") || ca.includes("vollcorner") && cb.includes("vollcorner")) {
      res = true;
    } else if (ca.includes("netto") && cb.includes("netto")) {
      const aScottie = a.includes("scottie") || a.includes("schwarz");
      const bScottie = b.includes("scottie") || b.includes("schwarz");
      const aMarken = a.includes("marken");
      const bMarken = b.includes("marken");
      res = !(aScottie && bMarken || bScottie && aMarken);
    } else if ((a === "dm" || a.includes("dm-drogerie") || a.includes("dm drogerie")) && (b === "dm" || b.includes("dm-drogerie") || b.includes("dm drogerie"))) {
      res = true;
    }
  }
  if (STORE_MATCH_CACHE.size >= 8e3) STORE_MATCH_CACHE.clear();
  STORE_MATCH_CACHE.set(cacheKey, res);
  return res;
}
function computeDiscountPercent(price, originalPrice) {
  if (!originalPrice || !Number.isFinite(originalPrice) || originalPrice <= price || price <= 0) {
    return 0;
  }
  return Math.round((originalPrice - price) / originalPrice * 100);
}
var UNIT_QTY_RE = /(?:(\d+)\s*[x×]\s*)?(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|liter|wl|waschladungen|tabs?|rollen?|stück|stk\.?)\b/i;
var BASE_PRICE_EQ_RE = /(?:(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|liter|wl|tab|rolle|stück|stk\.?)\s*=\s*)?(\d+(?:[.,]\d+)?)\s*€(?:\s*\/\s*(\d+(?:[.,]\d+)?)?\s*(kg|g|ml|l|liter|wl|tab|rolle|stück|stk\.?))?/i;
function computeNormalizedUnitPrice(price, unit = "", product = "", existingBasePrice = "") {
  const fmt = (val, suffix) => `${val.toFixed(2).replace(".", ",")} ${suffix}`;
  if (Number.isFinite(price) && price > 0) {
    const match = `${unit} ${product}`.match(UNIT_QTY_RE);
    if (match) {
      const mult = match[1] ? Math.max(1, Number.parseInt(match[1], 10)) : 1;
      const qty = Number.parseFloat(match[2].replace(",", ".")) * mult;
      if (Number.isFinite(qty) && qty > 0) {
        const u = match[3].toLowerCase().replace(/\.$/, "");
        if (u === "g") {
          const v = price / (qty / 1e3);
          return { value: Math.round(v * 100) / 100, label: fmt(v, "\u20AC/kg"), kind: "kg" };
        }
        if (u === "kg") {
          const v = price / qty;
          return { value: Math.round(v * 100) / 100, label: fmt(v, "\u20AC/kg"), kind: "kg" };
        }
        if (u === "ml") {
          const v = price / (qty / 1e3);
          return { value: Math.round(v * 100) / 100, label: fmt(v, "\u20AC/l"), kind: "l" };
        }
        if (u === "l" || u === "liter") {
          const v = price / qty;
          return { value: Math.round(v * 100) / 100, label: fmt(v, "\u20AC/l"), kind: "l" };
        }
        if (u === "wl" || u === "waschladungen") {
          const v = price / qty;
          return { value: Math.round(v * 100) / 100, label: fmt(v, "\u20AC/WL"), kind: "wl" };
        }
        if ((u === "tab" || u === "tabs") && qty >= 2) {
          const v = price / qty;
          return { value: Math.round(v * 100) / 100, label: fmt(v, "\u20AC/Tab"), kind: "tab" };
        }
        if ((u === "rolle" || u === "rollen") && qty >= 2) {
          const v = price / qty;
          return { value: Math.round(v * 100) / 100, label: fmt(v, "\u20AC/Rolle"), kind: "rolle" };
        }
        if ((u === "st\xFCck" || u === "stk") && qty >= 2) {
          const v = price / qty;
          return { value: Math.round(v * 100) / 100, label: fmt(v, "\u20AC/Stk."), kind: "stk" };
        }
      }
    }
  }
  const bp = existingBasePrice.trim();
  if (bp) {
    const m = bp.match(BASE_PRICE_EQ_RE);
    if (m) {
      const eur = Number.parseFloat((m[3] || "").replace(",", "."));
      const rawUnit = (m[5] || m[2] || "").toLowerCase().replace(/\.$/, "");
      const rawRefQty = m[4] || m[1] || "1";
      const refQty = Number.parseFloat(rawRefQty.replace(",", ".")) || 1;
      if (Number.isFinite(eur) && eur > 0 && rawUnit && refQty > 0) {
        if (rawUnit === "g") {
          const v = eur / refQty * 1e3;
          return { value: Math.round(v * 100) / 100, label: fmt(v, "\u20AC/kg"), kind: "kg" };
        }
        if (rawUnit === "kg") {
          const v = eur / refQty;
          return { value: Math.round(v * 100) / 100, label: fmt(v, "\u20AC/kg"), kind: "kg" };
        }
        if (rawUnit === "ml") {
          const v = eur / refQty * 1e3;
          return { value: Math.round(v * 100) / 100, label: fmt(v, "\u20AC/l"), kind: "l" };
        }
        if (rawUnit === "l" || rawUnit === "liter") {
          const v = eur / refQty;
          return { value: Math.round(v * 100) / 100, label: fmt(v, "\u20AC/l"), kind: "l" };
        }
        if (rawUnit === "wl") {
          const v = eur / refQty;
          return { value: Math.round(v * 100) / 100, label: fmt(v, "\u20AC/WL"), kind: "wl" };
        }
        if (rawUnit === "tab") {
          const v = eur / refQty;
          return { value: Math.round(v * 100) / 100, label: fmt(v, "\u20AC/Tab"), kind: "tab" };
        }
        if (rawUnit === "rolle") {
          const v = eur / refQty;
          return { value: Math.round(v * 100) / 100, label: fmt(v, "\u20AC/Rolle"), kind: "rolle" };
        }
        if (rawUnit === "st\xFCck" || rawUnit === "stk") {
          const v = eur / refQty;
          return { value: Math.round(v * 100) / 100, label: fmt(v, "\u20AC/Stk."), kind: "stk" };
        }
      }
    }
  }
  return null;
}
var OFFER_EXCLUSION_PRESETS = [
  {
    key: "pets",
    label: "Tiernahrung & Haustierbedarf",
    shortLabel: "Keine Tiernahrung",
    examples: "Katzenfutter, Katzenstreu, Hundefutter, Leckerlis",
    keywords: [
      "katzenfutter",
      "katzenstreu",
      "katzensnack",
      "katzenmilch",
      "katzengras",
      "hundefutter",
      "hundesnack",
      "hundeleckerli",
      "hundekotbeutel",
      "tiernahrung",
      "haustier",
      "vogelfutter",
      "meisenkn\xF6del",
      "nagerfutter",
      "kleintierstreu",
      "whiskas",
      "sheba",
      "purina",
      "pedigree",
      "frolic",
      "dreamies",
      "vitakraft",
      "felix",
      "cesar"
    ]
  },
  {
    key: "baby",
    label: "Baby & Kleinkind",
    shortLabel: "Kein Babybedarf",
    examples: "Windeln, Feuchtt\xFCcher, Babybrei, Quetschies, Folgemilch",
    keywords: [
      "windeln",
      "windel",
      "pampers",
      "feuchtt\xFCcher",
      "babynahrung",
      "babybrei",
      "babypflege",
      "babysanft",
      "babybad",
      "babywaschgel",
      "stilleinlagen",
      "folgemilch",
      "anfangsmilch",
      "pre-nahrung",
      "schnuller",
      "quetschie",
      "quetschies",
      "quetschbeutel",
      "freche freunde",
      "erdb\xE4r",
      "alete",
      "wundschutzcreme",
      "hipp ",
      "bebivita",
      "milupa",
      "aptamil"
    ]
  },
  {
    key: "alcohol_tobacco",
    label: "Alkohol & Tabak",
    shortLabel: "Kein Alkohol/Tabak",
    examples: "Bier, Wein, Sekt, Spirituosen, Tabak, Vapes",
    keywords: [
      "weizenbier",
      "pilsener",
      "radler",
      "rotwein",
      "wei\xDFwein",
      "weisswein",
      "gl\xFChwein",
      "prosecco",
      "champagner",
      "vodka",
      "wodka",
      "whisky",
      "whiskey",
      "tequila",
      "aperol",
      "lik\xF6r",
      "likoer",
      "zigaretten",
      "tabak",
      "e-zigarette",
      "shisha"
    ],
    wordBoundaryKeywords: ["bier", "pils", "wein", "ros\xE9", "sekt", "gin", "rum", "korn", "vape"]
  },
  {
    key: "meat_poultry",
    label: "Fleisch & Wurst",
    shortLabel: "Kein Fleisch/Wurst",
    examples: "H\xE4hnchen, Hackfleisch, Salami, Schinken, Wurst",
    skipIfPlantBased: true,
    keywords: [
      "h\xE4hnchen",
      "haehnchen",
      "h\xFChner",
      "huehner",
      "putenbrust",
      "putenschnitzel",
      "hackfleisch",
      "rindfleisch",
      "rindersteak",
      "schweinefleisch",
      "schweinenacken",
      "schweinefilet",
      "kalbfleisch",
      "lammfleisch",
      "bratwurst",
      "bockwurst",
      "currywurst",
      "wiener w\xFCrstchen",
      "salami",
      "schinken",
      "speck",
      "bacon",
      "leberk\xE4se",
      "fleischk\xE4se",
      "frikadelle",
      "schnitzel",
      "gulasch",
      "gyros",
      "mortadella",
      "cervelatwurst",
      "mettwurst",
      "gefl\xFCgel"
    ],
    wordBoundaryKeywords: ["pute", "wurst", "steak", "aufschnitt", "ente"]
  },
  {
    key: "fish_seafood",
    label: "Fisch & Meeresfr\xFCchte",
    shortLabel: "Kein Fisch",
    examples: "Lachs, Thunfisch, Garnelen, Fischst\xE4bchen",
    skipIfPlantBased: true,
    keywords: [
      "lachs",
      "thunfisch",
      "forelle",
      "kabeljau",
      "seelachs",
      "scholle",
      "makrele",
      "hering",
      "matjes",
      "garnele",
      "garnelen",
      "shrimps",
      "krabben",
      "calamari",
      "tintenfisch",
      "fischst\xE4bchen",
      "backfisch",
      "fischfilet",
      "rollmops",
      "kaviar"
    ]
  },
  {
    key: "dairy_eggs",
    label: "Milchprodukte & Eier",
    shortLabel: "Keine Milch/Eier",
    examples: "Milch, K\xE4se, Joghurt, Butter, Sahne, Eier",
    skipIfPlantBased: true,
    keywords: [
      "vollmilch",
      "kuhmilch",
      "h-milch",
      "frischmilch",
      "k\xE4se",
      "kaese",
      "gouda",
      "emmentaler",
      "mozzarella",
      "parmesan",
      "camembert",
      "frischk\xE4se",
      "schmand",
      "mascarpone",
      "schlagsahne",
      "freilandeier",
      "bodenhaltung"
    ],
    wordBoundaryKeywords: ["butter", "feta", "quark", "skyr", "joghurt", "sahne", "eier"]
  },
  {
    key: "sweets_snacks",
    label: "S\xFC\xDFigkeiten & Knabberkram",
    shortLabel: "Keine S\xFC\xDFigkeiten",
    examples: "Schokolade, Kekse, Gummib\xE4rchen, Chips, Eis",
    keywords: [
      "schokolade",
      "pralinen",
      "gummib\xE4rchen",
      "haribo",
      "lakritz",
      "bonbon",
      "schokoriegel",
      "kartoffelchips",
      "erdnussflips",
      "salzstangen",
      "popcorn",
      "speiseeis",
      "eiscreme",
      "nutella",
      "nougat",
      "keks",
      "kekse"
    ],
    wordBoundaryKeywords: ["chips", "flips", "nachos", "riegel"]
  },
  {
    key: "soft_drinks_energy",
    label: "Softdrinks & Energy-Drinks",
    shortLabel: "Keine Softdrinks",
    examples: "Cola, Fanta, Limonade, Eistee, Energy-Drinks",
    keywords: [
      "coca-cola",
      "coca cola",
      "pepsi",
      "fanta",
      "sprite",
      "mezzo mix",
      "limonade",
      "energy drink",
      "energydrink",
      "red bull",
      "monster energy",
      "eistee"
    ],
    wordBoundaryKeywords: ["cola", "limo", "brause"]
  },
  {
    key: "fashion_textiles",
    label: "Kleidung, Schuhe & Heimtextilien",
    shortLabel: "Keine Textilien",
    examples: "Socken, T-Shirts, Jacken, Bettw\xE4sche, Handt\xFCcher",
    keywords: [
      "socken",
      "str\xFCmpfe",
      "t-shirt",
      "pullover",
      "regenjacke",
      "winterjacke",
      "jeans",
      "sneaker",
      "unterw\xE4sche",
      "boxershorts",
      "pyjama",
      "bettw\xE4sche",
      "spannbettlaken",
      "handtuch",
      "duschtuch",
      "bademantel",
      "wohndecke"
    ],
    wordBoundaryKeywords: ["jacke", "hose", "schuhe", "kissen"]
  },
  {
    key: "diy_garden_auto",
    label: "Garten, Werkzeug & Auto",
    shortLabel: "Kein Garten/Werkzeug",
    examples: "Blumenerde, Pflanzen, D\xFCnger, Bohrer, Auto-Zubeh\xF6r",
    keywords: [
      "blumenerde",
      "blumentopf",
      "zimmerpflanze",
      "gartend\xFCnger",
      "gie\xDFkanne",
      "gartenschlauch",
      "akkuschrauber",
      "werkzeug",
      "schrauben",
      "motor\xF6l",
      "scheibenfrostschutz",
      "scheibenwischer",
      "fahrradhelm"
    ],
    wordBoundaryKeywords: ["d\xFCnger", "pflanze", "pflanzen", "bohrer"]
  },
  {
    key: "tech_living",
    label: "Technik, B\xFCro & Deko",
    shortLabel: "Keine Technik/Deko",
    examples: "Batterien, Kabel, Lampen, Kerzen, Spielzeug",
    keywords: [
      "batterien",
      "powerbank",
      "ladekabel",
      "kopfh\xF6rer",
      "steckdosenleiste",
      "gl\xFChbirne",
      "led-leuchte",
      "duftkerze",
      "bilderrahmen",
      "schreibwaren",
      "kugelschreiber",
      "spielzeug",
      "brettspiel"
    ],
    wordBoundaryKeywords: ["batterie", "akku", "kerze", "puzzle"]
  }
];
var EXCLUSION_PRESET_BY_KEY = new Map(OFFER_EXCLUSION_PRESETS.map((p) => [p.key, p]));
var RECEIPT_NOISE_RE = /(kasse\s*\d*|kassierer(?:in)?|kassiererin\*in|bediener|terminal|kartenzahlung|girocard|maestro|mastercard|visa\b|debit\s+card|contactless|zahlung\s+erfolgt|approved|ec[-\s]*beleg|kunden?[-\s]*beleg|kunde[-\s]*billeg|zahlungsbeleg|beleg[-\s]*nr|bon[-\s]*nr|trace[-\s]*nr|vu[-\s]*nr|pos[-\s]*info|as[-\s]*zeit|capt\.?-\s*ref|tse[-\s]*(?:signatur|nr|transaktion)?|ust[-\s]*id|uid[-\s]*nr|\buid\b|steuernr|summe\s+eur|zwischensumme|rückgeld|bar\s+eur|betrag\s+eur|geg\.?\s*(?:bar|mastercard|visa|karte|ec|debit)|aufnahme-\d|img[_-]?\d|scan[_-]?\d|\.(?:jpe?g|png|webp|heic)\b)/i;
var CANONICAL_RECEIPT_STORES = [
  [/\bedeka(?:\b|markt|center)|e\s*[-\s]?center|marktkauf/i, "Edeka"],
  [/\brewe(?:\b|markt|city|center)/i, "Rewe"],
  [/\baldi\s*s(?:ü|ue)d(?:\b|markt)?/i, "Aldi S\xFCd"],
  [/\baldi\s*nord(?:\b|markt)?/i, "Aldi Nord"],
  [/\baldi(?:\b|markt)/i, "Aldi S\xFCd"],
  [/\blidl(?:\b|markt|lohn|plus)/i, "Lidl"],
  [/\bpenny(?:\b|markt)/i, "Penny"],
  [/\bkaufland(?:\b|markt|filiale)/i, "Kaufland"],
  [/netto\s*marken[-\s]*discount/i, "Netto Marken-Discount"],
  [/netto\s*city/i, "Netto Marken-Discount"],
  [/\bnetto\s+markt\b|\bnetto\s*-\s*markt\b|(?<!steuer\s*%?\s*)(?<!mwst\s+)\bnetto(?=\s+(?!steuer|brutto|mwst|ust|eur|betrag|summe|gesamt|\d+[.,]\d{2})\S|\s*$)(?!\s*(?:steuer|brutto|mwst|ust))/i, "Netto Marken-Discount"],
  [/\bdm\b[-\s]*(?:drogerie|markt)?/i, "dm"],
  [/\brossmann(?:\b|markt)/i, "Rossmann"],
  [/\bmüller(?:\b|markt)|\bmueller(?:\b|markt)/i, "M\xFCller"],
  [/\bhit\b\s*(?:markt)?/i, "Hit"],
  [/\bnorma\b/i, "Norma"],
  [/\bglobus\b/i, "Globus"],
  [/\btegut\b/i, "tegut"],
  [/\bfamila\b/i, "famila"],
  [/\bdenn'?s\b/i, "dennree / Denn\u2019s"],
  [/\balnatura\b/i, "Alnatura"],
  [/\bgo[\s_-]*asia\b/i, "Go Asia"],
  [/\bmix[\s_-]*markt\b/i, "Mix Markt"],
  [/\bmärkisches\b|\bmüller\s*bäcker/i, "B\xE4ckerei"]
];
var PRIVATE_LABEL_TO_STORE = [
  [/gut\s*(?:&|und)\s*günstig|\bg\s*&\s*g\b|\bedeka\b/i, "Edeka"],
  [/\bja!(?=\s|$|[,.)])|\brewe\s+beste\s+wahl\b|\brewe\s+bio\b/i, "Rewe"],
  [/\bk[-\s]?classic\b|\bkaufland\b/i, "Kaufland"],
  [/\bsan\s+fabio\b|\bmike\s+mitchell\b|\bnaturgut\b/i, "Penny"],
  [/\bmilbona\b|\bchef\s+select\b|\bsol\s*&\s*mar\b|\bcombino\b|\bfreshona\b/i, "Lidl"],
  [/\bmilsani\b|\bcucina\s+nobile\b|\bgoldähren\b/i, "Aldi"],
  [/\bbalea\b|\bdmbio\b|\bdenkmit\b|\bprofissimo\b/i, "dm"],
  [/\bisana\b|\benerbio\b|\brossmann\b/i, "Rossmann"],
  [/\bgo[\s_-]*asia\b/i, "Go Asia"]
];
var PROMPT_ECHO_NOTE_RE = /pfand,?\s*leergut,?\s*tragetaschen,?\s*rabattzeilen\s+und\s+reines\s+non-food\s+ausgeschlossen\.?/gi;
function isLikelyGarbledStoreFragment(clean) {
  const stripped = clean.replace(/^[^a-zA-ZäöüßÄÖÜ0-9]+|[^a-zA-ZäöüßÄÖÜ0-9]+$/g, "").trim();
  if (!stripped) return true;
  const lettersOnly = stripped.replace(/[^a-zA-ZäöüßÄÖÜ]/g, "");
  if (lettersOnly.length < 2) return true;
  const compact = stripped.replace(/\s+/g, "");
  if (compact.length > 0 && lettersOnly.length / compact.length < 0.52) return true;
  const tokens = stripped.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  let singleCharTokens = 0;
  let shortTokens = 0;
  let digitOnlyTokens = 0;
  for (const tok of tokens) {
    const core = tok.replace(/[^a-zA-ZäöüßÄÖÜ0-9]/g, "");
    if (!core) continue;
    if (/^\d+$/.test(core)) {
      digitOnlyTokens += 1;
      shortTokens += 1;
      if (core.length <= 1) singleCharTokens += 1;
      continue;
    }
    if (core.length === 1) {
      singleCharTokens += 1;
      shortTokens += 1;
    } else if (core.length === 2) {
      shortTokens += 1;
    }
  }
  if (tokens.length >= 2 && singleCharTokens >= 2) return true;
  if (tokens.length >= 3 && shortTokens / tokens.length >= 0.75) return true;
  if (tokens.length >= 2 && shortTokens === tokens.length && digitOnlyTokens >= 1) return true;
  return false;
}
function isReceiptNoiseLabel(text) {
  const clean = (text || "").trim();
  if (!clean) return true;
  if (clean.length <= 2) return true;
  if (/^[\d\s.,:/-]+$/.test(clean)) return true;
  if (RECEIPT_NOISE_RE.test(clean)) return true;
  for (const [pattern] of CANONICAL_RECEIPT_STORES) {
    if (pattern.test(clean)) return false;
  }
  return isLikelyGarbledStoreFragment(clean);
}
function inferStoreFromReceiptItems(items) {
  for (const item of items) {
    const name = item?.name || "";
    for (const [pattern, store] of PRIVATE_LABEL_TO_STORE) {
      if (pattern.test(name)) return store;
    }
  }
  return "";
}
function extractCanonicalStore(raw) {
  const cleaned = (raw || "").replace(/\(\+\d+\s+weitere\)/gi, " ").replace(/\b(?:bon|kassenbon|kassenzettel|scan)\b/gi, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  for (const [pattern, store] of CANONICAL_RECEIPT_STORES) {
    if (pattern.test(cleaned)) return store;
  }
  if (isReceiptNoiseLabel(cleaned)) return "";
  const head = cleaned.split("\xB7")[0].trim();
  if (!head || isReceiptNoiseLabel(head)) return "";
  return head;
}
function sanitizeReceiptStoreLabel(rawStore, fallbackLabel = "", items = []) {
  const first = extractCanonicalStore(rawStore);
  if (first) return first;
  const second = extractCanonicalStore(fallbackLabel);
  if (second) return second;
  const inferred = inferStoreFromReceiptItems(items);
  if (inferred) return inferred;
  return "Unbekannter Markt";
}
function sanitizeReceiptExcludedNote(note) {
  const cleaned = (note || "").replace(PROMPT_ECHO_NOTE_RE, "").replace(/(?:^|\s)Auto-Erkennung:\s*Kassenbon(?:\s+mit\s+Artikeln\s+und\s+Summe)?/gi, "").replace(/^[\s·,;-]+|[\s·,;-]+$/g, "").replace(/\s*·\s*·\s*/g, " \xB7 ").trim();
  return cleaned;
}

// src/server/offers/http.ts
import dns from "node:dns";
import net from "node:net";
var BROWSER_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
var MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
var MAX_CUSTOM_STORES = 15;
var MAX_STORES_PER_REQUEST = 25;
function getIsoWeekKey(date = /* @__PURE__ */ new Date()) {
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 864e5 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}
function isPrivateIp(ip) {
  const clean = ip.split("%")[0].toLowerCase();
  if (net.isIPv4(clean)) {
    const parts = clean.split(".").map((n) => Number.parseInt(n, 10));
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    if (clean === "::" || clean === "::1") return true;
    if (clean.startsWith("fc") || clean.startsWith("fd") || clean.startsWith("fe80")) return true;
    if (clean.startsWith("::ffff:")) {
      return isPrivateIp(clean.slice("::ffff:".length));
    }
    return false;
  }
  return true;
}
async function assertSafePublicHttpUrl(rawUrl) {
  const parsed = new URL((rawUrl || "").trim());
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Nur HTTP(S)-URLs sind erlaubt.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("URLs mit eingebetteten Zugangsdaten sind nicht erlaubt.");
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".localhost")) {
    throw new Error(`Lokaler Hostname nicht erlaubt: ${host}`);
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error(`Nicht-\xF6ffentliche IP nicht erlaubt: ${host}`);
    }
    return parsed;
  }
  const records = await dns.promises.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error(`Hostname konnte nicht aufgel\xF6st werden: ${host}`);
  }
  for (const rec of records) {
    if (isPrivateIp(rec.address)) {
      throw new Error(`DNS-Ziel zeigt auf nicht-\xF6ffentliche IP: ${rec.address}`);
    }
  }
  return parsed;
}
async function safeFetchResponse(rawUrl, headers, timeoutMs = 9e3, signal, maxBytes = MAX_RESPONSE_BYTES) {
  let current = rawUrl;
  for (let hop = 0; hop < 4; hop += 1) {
    await assertSafePublicHttpUrl(current);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      const res = await fetch(current, {
        method: "GET",
        headers,
        redirect: "manual",
        signal: controller.signal
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) {
          return {
            status: res.status,
            contentType: (res.headers.get("content-type") || "").toLowerCase(),
            text: "",
            finalUrl: current
          };
        }
        current = new URL(loc, current).toString();
        continue;
      }
      const contentType = (res.headers.get("content-type") || "").toLowerCase();
      if (contentType.includes("application/pdf")) {
        return { status: res.status, contentType, text: "", finalUrl: current };
      }
      const rawLength = Number.parseInt(res.headers.get("content-length") || "", 10);
      if (Number.isFinite(rawLength) && rawLength > maxBytes) {
        await res.body?.cancel().catch(() => {
        });
        throw new Error(`Antwort \xFCberschreitet Gr\xF6\xDFenlimit (${Math.round(maxBytes / (1024 * 1024))} MB).`);
      }
      let buf;
      if (res.body) {
        const reader = res.body.getReader();
        const chunks = [];
        let totalBytes = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            totalBytes += value.byteLength;
            if (totalBytes > maxBytes) {
              await reader.cancel().catch(() => {
              });
              throw new Error(`Antwort \xFCberschreitet Gr\xF6\xDFenlimit (${Math.round(maxBytes / (1024 * 1024))} MB).`);
            }
            chunks.push(value);
          }
        }
        buf = Buffer.concat(chunks, totalBytes);
      } else {
        buf = Buffer.from(await res.arrayBuffer());
        if (buf.byteLength > maxBytes) {
          throw new Error(`Antwort \xFCberschreitet Gr\xF6\xDFenlimit (${Math.round(maxBytes / (1024 * 1024))} MB).`);
        }
      }
      return {
        status: res.status,
        contentType,
        text: buf.toString("utf-8"),
        finalUrl: current
      };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }
  throw new Error("Zu viele HTTP-Weiterleitungen.");
}
function decodeHtmlEntities(input) {
  return (input || "").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&nbsp;/gi, " ").replace(/&#(\d+);/g, (_, num) => {
    const code = Number.parseInt(num, 10);
    return Number.isFinite(code) ? String.fromCharCode(code) : "";
  });
}
function parsePriceNumber(val) {
  if (typeof val === "number" && Number.isFinite(val)) {
    return val > 0 ? Math.round(val * 100) / 100 : 0;
  }
  if (typeof val !== "string") return 0;
  let text = val.replace(/\u00a0/g, " ").replace(/EUR|€/gi, "").trim();
  if (text.includes(",") && text.includes(".") && text.lastIndexOf(",") > text.lastIndexOf(".")) {
    text = text.replace(/\./g, "");
  }
  const m = text.match(/\d+(?:[.,]\d{1,2})?/);
  if (!m) return 0;
  const parsed = Number.parseFloat(m[0].replace(",", "."));
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 0;
}
function splitDescriptionUnitAndBasePrice(desc) {
  const clean = decodeHtmlEntities(desc).replace(/\s+/g, " ").trim();
  if (!clean) return { unit: "", basePrice: "" };
  let basePrice = "";
  let remainder = clean;
  const bpMatch = clean.match(
    /\(([^()]*\d+[.,]\d+\s*(?:€|EUR)?[^()]*=[^()]*|\d+\s*(?:kg|g|l|ml|Stk\.?)\s*=\s*\d+[.,]\d+[^()]*)\)/i
  );
  if (bpMatch?.[1]) {
    const inner = bpMatch[1].trim();
    const eq = inner.match(/(\d+(?:[.,]\d+)?\s*(?:kg|g|l|ml|wl|stk\.?|stück))\s*=\s*(\d+(?:[.,]\d+)?)/i);
    if (eq) {
      const refUnit = eq[1].replace(/\s+/g, "");
      const val = Number.parseFloat(eq[2].replace(",", ".")).toFixed(2).replace(".", ",");
      basePrice = refUnit.startsWith("1") ? `${val} \u20AC/${refUnit.replace(/^1/, "")}` : `${val} \u20AC/${refUnit}`;
    } else {
      basePrice = inner;
    }
    remainder = clean.replace(bpMatch[0], "").trim();
  }
  const unitClean = remainder.replace(/^je\s+/i, "").replace(/[,;:\s]+$/, "").trim();
  return { unit: unitClean.slice(0, 60), basePrice: basePrice.slice(0, 60) };
}

// src/server/offers/adapters/kaufdaAdapter.ts
var KAUFDA_CONSUMER = "web-content-viewer-fe";
var BROCHURE_CACHE_TTL_MS = 20 * 60 * 1e3;
var GEO_CACHE_TTL_MS = 24 * 60 * 60 * 1e3;
var geoCache = /* @__PURE__ */ new Map();
var locationBrochuresCache = /* @__PURE__ */ new Map();
var ringBrochuresCache = /* @__PURE__ */ new Map();
var NEARBY_RING_OFFSETS = [
  [0, -0.03],
  [0, 0.03],
  [0.035, 0],
  [-0.035, 0],
  [0.045, -0.045],
  [0.045, 0.045],
  [-0.045, -0.045],
  [-0.045, 0.045]
];
var PLZ_DIGIT_FALLBACK = {
  "0": { lat: 51.0504, lng: 13.7373 },
  // Dresden/Leipzig
  "1": { lat: 52.52, lng: 13.405 },
  // Berlin
  "2": { lat: 53.5511, lng: 9.9937 },
  // Hamburg
  "3": { lat: 52.3759, lng: 9.732 },
  // Hannover
  "4": { lat: 51.2277, lng: 6.7735 },
  // Düsseldorf
  "5": { lat: 50.9375, lng: 6.9603 },
  // Köln
  "6": { lat: 50.1109, lng: 8.6821 },
  // Frankfurt
  "7": { lat: 48.7758, lng: 9.1829 },
  // Stuttgart
  "8": { lat: 48.1351, lng: 11.582 },
  // München
  "9": { lat: 49.4521, lng: 11.0767 }
  // Nürnberg
};
var STORE_TO_KAUFDA_SLUGS = {
  rewe: ["REWE"],
  "aldi s\xFCd": ["Aldi-Sued"],
  "aldi nord": ["Aldi-Nord"],
  aldi: ["Aldi-Sued", "Aldi-Nord"],
  edeka: ["Edeka"],
  penny: ["Penny"],
  lidl: ["Lidl"],
  kaufland: ["Kaufland"],
  "netto marken-discount": ["Netto-Marken-Discount"],
  netto: ["Netto-Marken-Discount"],
  "netto (scottie)": ["Netto"],
  norma: ["Norma"],
  hit: ["HIT-Markt", "HIT"],
  globus: ["Globus"],
  tegut: ["tegut"],
  "v-markt": ["V-Markt"],
  marktkauf: ["Marktkauf"],
  simmel: ["Simmel"],
  famila: ["Famila-Nordost", "Famila-Nordwest"],
  combi: ["Combi"],
  alnatura: ["Alnatura"],
  "denn's biomarkt": ["Denns-Biomarkt"],
  "bio company": ["Bio-Company"],
  dm: ["dm-drogerie-markt"],
  rossmann: ["Rossmann"],
  m\u00FCller: ["Mueller"],
  budni: ["Budni"],
  action: ["Action"],
  "mix markt": ["Mix-Markt"],
  "go asia": ["Go-Asia", "GoAsia"],
  "vinh-loi": ["Vinh-Loi"],
  vollcorner: ["VollCorner"],
  basic: ["basic-Bio"],
  "thomas philipps": ["Thomas-Philipps"],
  tedi: ["TEDi"],
  woolworth: ["Woolworth"],
  aez: ["AEZ"],
  metro: ["METRO"]
};
function getKaufdaHeaders() {
  return {
    "User-Agent": BROWSER_USER_AGENT,
    Accept: "application/json",
    "Bonial-Api-Consumer": KAUFDA_CONSUMER
  };
}
async function geocodeZipToCoords(zipCode, signal) {
  const cleanZip = /^\d{5}$/.test(zipCode.trim()) ? zipCode.trim() : "85635";
  const cached = geoCache.get(cleanZip);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.point;
  }
  try {
    const res = await safeFetchResponse(
      `https://photon.komoot.io/api/?q=${encodeURIComponent(`${cleanZip} Deutschland`)}&limit=1`,
      {
        "User-Agent": "SparKueche/1.0",
        Accept: "application/json"
      },
      4500,
      signal
    );
    if (res.status >= 200 && res.status < 300 && res.text) {
      const parsed = JSON.parse(res.text);
      const coords = parsed.features?.[0]?.geometry?.coordinates;
      if (Array.isArray(coords) && typeof coords[0] === "number" && typeof coords[1] === "number" && coords[1] >= 46 && coords[1] <= 56 && coords[0] >= 5 && coords[0] <= 16) {
        const point = { lat: coords[1], lng: coords[0] };
        geoCache.set(cleanZip, { expiresAt: Date.now() + GEO_CACHE_TTL_MS, point });
        return point;
      }
    }
  } catch {
  }
  const fallback = PLZ_DIGIT_FALLBACK[cleanZip[0]] || PLZ_DIGIT_FALLBACK["8"];
  geoCache.set(cleanZip, { expiresAt: Date.now() + 60 * 60 * 1e3, point: fallback });
  return fallback;
}
function kaufdaPublisherMatchesStore(store, publisherName, searchQuery = "") {
  const sLow = (store || "").trim().toLowerCase();
  const pLow = (publisherName || "").trim().toLowerCase();
  const qLow = (searchQuery || "").trim().toLowerCase();
  if (!pLow) return false;
  if (qLow && qLow.length >= 2 && pLow.includes(qLow)) return true;
  if (!sLow) return false;
  if (storeMatches(store, publisherName)) return true;
  if (sLow === "dm" && pLow.includes("dm-drogerie")) return true;
  if (sLow === "denn's biomarkt" && (pLow.includes("denns") || pLow.includes("denn's"))) return true;
  if (sLow === "m\xFCller" && (pLow === "m\xFCller" || pLow === "mueller")) return true;
  if (sLow === "netto (scottie)" && pLow.includes("scottie")) return true;
  if (sLow === "netto marken-discount" && pLow.includes("netto") && !pLow.includes("scottie")) return true;
  return pLow === sLow || pLow.startsWith(`${sLow} `);
}
async function fetchKaufdaBrochuresAtPoint(lat, lng, maxPages, signal) {
  const brochures = [];
  const seenIds = /* @__PURE__ */ new Set();
  for (let page = 0; page < maxPages; page += 1) {
    if (signal?.aborted) break;
    const url = `https://content-viewer-be.kaufda.de/v1/brochures/byLocation?lat=${lat.toFixed(4)}&lng=${lng.toFixed(4)}&size=100&page=${page}`;
    const res = await safeFetchResponse(url, getKaufdaHeaders(), 8e3, signal);
    if (res.status < 200 || res.status >= 300 || !res.text) break;
    try {
      const data = JSON.parse(res.text);
      const items = Array.isArray(data.contents) ? data.contents : [];
      for (const entry of items) {
        const c = entry.content;
        if (!c || typeof c !== "object") continue;
        const id = String(c.id || c.contentId || "").trim();
        const pub = c.publisher && typeof c.publisher === "object" ? c.publisher : {};
        const publisherName = String(pub.name || "").trim();
        if (!id || !publisherName || seenIds.has(id)) continue;
        seenIds.add(id);
        brochures.push({
          id,
          publisherName,
          title: String(c.title || "").trim(),
          pageCount: typeof c.pageCount === "number" ? c.pageCount : 40,
          lat,
          lng
        });
      }
      if (items.length < 100) break;
    } catch {
      break;
    }
  }
  return brochures;
}
async function getKaufdaBrochuresNear(zipCode, coords, signal) {
  const cached = locationBrochuresCache.get(zipCode);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.brochures;
  }
  const brochures = await fetchKaufdaBrochuresAtPoint(coords.lat, coords.lng, 2, signal);
  if (brochures.length > 0) {
    locationBrochuresCache.set(zipCode, {
      expiresAt: Date.now() + BROCHURE_CACHE_TTL_MS,
      brochures
    });
  }
  return brochures;
}
async function getKaufdaBrochuresInNearbyRing(zipCode, coords, store, searchQuery = "", signal) {
  const cached = ringBrochuresCache.get(zipCode);
  let nextIdx = 0;
  let ringBrochures = [];
  if (cached && cached.expiresAt > Date.now()) {
    nextIdx = cached.nextIdx;
    ringBrochures = [...cached.brochures];
  }
  let matched = ringBrochures.filter(
    (b) => kaufdaPublisherMatchesStore(store, b.publisherName, searchQuery)
  );
  if (matched.length > 0 || nextIdx >= NEARBY_RING_OFFSETS.length) {
    return matched;
  }
  const seenIds = new Set(ringBrochures.map((b) => b.id));
  while (nextIdx < NEARBY_RING_OFFSETS.length) {
    if (signal?.aborted) break;
    const [dLat, dLng] = NEARBY_RING_OFFSETS[nextIdx];
    nextIdx += 1;
    const pointItems = await fetchKaufdaBrochuresAtPoint(
      coords.lat + dLat,
      coords.lng + dLng,
      1,
      signal
    );
    if (pointItems.length === 0 && ringBrochures.length === 0 && nextIdx === 1) {
      break;
    }
    for (const b of pointItems) {
      if (!seenIds.has(b.id)) {
        seenIds.add(b.id);
        ringBrochures.push(b);
      }
    }
    matched = ringBrochures.filter(
      (b) => kaufdaPublisherMatchesStore(store, b.publisherName, searchQuery)
    );
    if (matched.length > 0) break;
  }
  ringBrochuresCache.set(zipCode, {
    expiresAt: Date.now() + BROCHURE_CACHE_TTL_MS,
    nextIdx,
    brochures: ringBrochures
  });
  return matched;
}
async function getFallbackBrochuresFromStorePage(store, searchQuery = "", signal) {
  const sLow = store.trim().toLowerCase();
  const candidates = new Set(STORE_TO_KAUFDA_SLUGS[sLow] || []);
  if (candidates.size === 0) {
    const cleanSlug = (searchQuery || store).trim().replace(/[äÄ]/g, "ae").replace(/[öÖ]/g, "oe").replace(/[üÜ]/g, "ue").replace(/ß/g, "ss").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (cleanSlug.length >= 2) candidates.add(cleanSlug);
  }
  for (const slug of candidates) {
    if (signal?.aborted) break;
    try {
      const res = await safeFetchResponse(
        `https://www.kaufda.de/Geschaefte/${encodeURIComponent(slug)}`,
        {
          "User-Agent": BROWSER_USER_AGENT,
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "de-DE,de;q=0.9"
        },
        7500,
        signal
      );
      if (res.status !== 200 || !res.text) continue;
      const m = res.text.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
      if (!m?.[1]) continue;
      const nd = JSON.parse(m[1]);
      const pi = nd.props?.pageProps?.pageInformation;
      const pubName = String(pi?.publisher?.name || "").trim();
      if (!pubName || !kaufdaPublisherMatchesStore(store, pubName, searchQuery)) continue;
      const viewer = Array.isArray(pi?.brochures?.viewer) ? pi.brochures.viewer : [];
      const others = Array.isArray(pi?.brochures?.others) ? pi.brochures.others : [];
      const candidates2 = viewer.length > 0 ? viewer : others;
      const out = [];
      for (const b of candidates2) {
        const cid = String(b.contentId || b.id || "").trim();
        if (!cid) continue;
        out.push({
          id: cid,
          publisherName: pubName,
          title: String(b.title || "").trim(),
          pageCount: 40
        });
      }
      if (out.length > 0) return out;
    } catch {
    }
  }
  return [];
}
function parseKaufdaOfferNode(node, store, weekKey) {
  const content = node.content && typeof node.content === "object" ? node.content : node;
  const products = Array.isArray(content.products) ? content.products.filter((p) => Boolean(p && typeof p === "object")) : [];
  const deals = Array.isArray(content.deals) ? content.deals.filter((d) => Boolean(d && typeof d === "object")) : [];
  if (products.length === 0 || deals.length === 0) return [];
  const salesDeals = deals.filter((d) => String(d.type || "").toUpperCase() === "SALES_PRICE");
  const regularDeals = deals.filter((d) => String(d.type || "").toUpperCase() === "REGULAR_PRICE");
  const fallbackDeal = salesDeals[0] || deals[0];
  const fallbackReg = regularDeals[0];
  const pubProfiles = Array.isArray(content.publicationProfiles) ? content.publicationProfiles : [];
  const firstValidity = pubProfiles[0] && typeof pubProfiles[0] === "object" && pubProfiles[0].validity && typeof pubProfiles[0].validity === "object" ? pubProfiles[0].validity : {};
  const validFrom = String(firstValidity.startDate || "").slice(0, 10) || void 0;
  const validUntil = String(firstValidity.endDate || "").slice(0, 10);
  const discObj = content.discountLabel && typeof content.discountLabel === "object" ? content.discountLabel : null;
  const sharedDiscountPct = discObj && String(discObj.type || "").includes("PERCENTAGE") ? Number.parseInt(String(discObj.value || ""), 10) || 0 : 0;
  const sharedImage = typeof content.image === "string" && content.image.startsWith("http") ? content.image.trim() : "";
  const out = [];
  for (let i = 0; i < products.length; i += 1) {
    const prod = products[i];
    const rawName = decodeHtmlEntities(String(prod.name || "")).replace(/\s+/g, " ").trim();
    if (rawName.length < 2) continue;
    const brandName = decodeHtmlEntities(String(prod.brandName || "")).trim();
    const rawCombined = brandName && !rawName.toLowerCase().includes(brandName.toLowerCase()) ? `${brandName} ${rawName}` : rawName;
    const product = cleanOfferDisplayName(rawCombined);
    const matchedSales = salesDeals.find((d) => String(d.description || "").toLowerCase().includes(rawName.toLowerCase())) || salesDeals[i] || fallbackDeal;
    const price = parsePriceNumber(matchedSales?.min ?? matchedSales?.max);
    if (price <= 0 || price > 5e3) continue;
    const matchedReg = regularDeals.find((d) => String(d.description || "").toLowerCase().includes(rawName.toLowerCase())) || regularDeals[i] || fallbackReg;
    const regCand = parsePriceNumber(matchedReg?.min ?? matchedReg?.max);
    const originalPrice = regCand > price ? regCand : void 0;
    const descBlocks = Array.isArray(prod.description) ? prod.description : [];
    const unit = descBlocks.map(
      (b) => b && typeof b === "object" ? decodeHtmlEntities(String(b.paragraph || "")) : ""
    ).filter(Boolean).join(" ").replace(/\s+/g, " ").trim().slice(0, 60);
    const rawBase = String(matchedSales?.priceByBaseUnit || "").replace(/^\(|\)$/g, "").trim();
    const basePrice = rawBase || computeNormalizedUnitPrice(price, unit, product)?.label || "";
    const prodImgs = Array.isArray(prod.images) ? prod.images : [];
    const prodImgUrl = prodImgs[0] && typeof prodImgs[0] === "object" ? String(prodImgs[0].url || "").trim() : "";
    const imageUrl = prodImgUrl.startsWith("http") ? prodImgUrl : sharedImage || void 0;
    const catPaths = Array.isArray(prod.categoryPaths) ? prod.categoryPaths : [];
    const rawCat = catPaths.map((c) => c && typeof c === "object" ? String(c.name || "").trim() : "").filter(Boolean).join(" > ");
    const discPct = computeDiscountPercent(price, originalPrice) || sharedDiscountPct;
    const saleLabel = discPct >= 5 ? `-${discPct}%` : void 0;
    out.push({
      store,
      product: product.slice(0, 140),
      price,
      originalPrice,
      unit,
      basePrice: basePrice.slice(0, 60),
      validFrom,
      validUntil,
      saleLabel,
      offerCategory: deriveOfferCategory(product, rawCat, unit),
      weekKey,
      iconKey: resolveIngredientIconKey(product),
      imageUrl
    });
  }
  return out;
}
var kaufdaAdapter = {
  id: "kaufda",
  label: "KaufDA / Bonial",
  supports() {
    return true;
  },
  async fetch(ctx) {
    try {
      const searchQuery = ctx.customConfig?.searchQuery || "";
      const coords = await geocodeZipToCoords(ctx.zipCode, ctx.signal);
      const localBrochures = await getKaufdaBrochuresNear(ctx.zipCode, coords, ctx.signal);
      let matchedBrochures = localBrochures.filter(
        (b) => kaufdaPublisherMatchesStore(ctx.store, b.publisherName, searchQuery)
      );
      if (matchedBrochures.length === 0) {
        matchedBrochures = await getKaufdaBrochuresInNearbyRing(
          ctx.zipCode,
          coords,
          ctx.store,
          searchQuery,
          ctx.signal
        );
      }
      if (matchedBrochures.length === 0) {
        matchedBrochures = await getFallbackBrochuresFromStorePage(ctx.store, searchQuery, ctx.signal);
      }
      if (matchedBrochures.length === 0) {
        return {
          sourceId: "kaufda",
          sourceLabel: "KaufDA / Bonial",
          offers: [],
          pagesFetched: 0,
          status: "unsupported",
          reason: `Kein KaufDA-Prospekt f\xFCr \u201E${ctx.store}\u201C in PLZ ${ctx.zipCode} gelistet.`
        };
      }
      const collected = [];
      let pagesFetched = 0;
      let truncated = false;
      for (const brochure of matchedBrochures.slice(0, 4)) {
        if (ctx.signal?.aborted || collected.length >= ctx.cap) break;
        const bLat = brochure.lat ?? coords.lat;
        const bLng = brochure.lng ?? coords.lng;
        const maxPages = Math.min(Math.max(brochure.pageCount || 80, 80), 160);
        for (let pageStart = 0; pageStart < maxPages; pageStart += 40) {
          if (ctx.signal?.aborted || collected.length >= ctx.cap) break;
          const pageEnd = pageStart + 39;
          const url = `https://content-viewer-be.kaufda.de/v1/brochures/${encodeURIComponent(brochure.id)}/pages?lat=${bLat.toFixed(4)}&lng=${bLng.toFixed(4)}&pageStart=${pageStart}&pageEnd=${pageEnd}`;
          const res = await safeFetchResponse(url, getKaufdaHeaders(), 8500, ctx.signal);
          if (res.status < 200 || res.status >= 300 || !res.text) break;
          pagesFetched += 1;
          try {
            const parsed = JSON.parse(res.text);
            const pages = Array.isArray(parsed.contents) ? parsed.contents : [];
            for (const pg of pages) {
              const pageOffers = Array.isArray(pg.offers) ? pg.offers : [];
              for (const rawOffer of pageOffers) {
                if (!rawOffer || typeof rawOffer !== "object") continue;
                const items = parseKaufdaOfferNode(rawOffer, ctx.store, ctx.weekKey);
                for (const item of items) {
                  collected.push(item);
                  if (collected.length >= ctx.cap) {
                    truncated = true;
                    break;
                  }
                }
                if (truncated) break;
              }
              if (truncated) break;
            }
            if (pages.length < 40) break;
          } catch {
            break;
          }
        }
      }
      if (collected.length > 0) {
        return {
          sourceId: "kaufda",
          sourceLabel: "KaufDA / Bonial",
          offers: collected,
          pagesFetched,
          truncated,
          status: "ok"
        };
      }
      return {
        sourceId: "kaufda",
        sourceLabel: "KaufDA / Bonial",
        offers: [],
        pagesFetched,
        status: "no_offers",
        reason: `Prospekt von \u201E${ctx.store}\u201C enth\xE4lt nur Bildseiten ohne maschinenlesbare Produktdaten.`
      };
    } catch (err) {
      return {
        sourceId: "kaufda",
        sourceLabel: "KaufDA / Bonial",
        offers: [],
        pagesFetched: 0,
        status: "unreachable",
        reason: err instanceof Error ? err.message : "KaufDA nicht erreichbar."
      };
    }
  }
};

// src/server/offers/adapters/marktguruAdapter.ts
var DEFAULT_CLIENT_KEY = process.env.MARKTGURU_CLIENT_KEY?.trim() || "WU/RH+PMGDi+gkZer3WbMelt6zcYHSTytNB7VpTia90=";
var DEFAULT_API_KEY = process.env.MARKTGURU_API_KEY?.trim() || "8Kk+pmbf7TgJ9nVj2cXeA7P5zBGv8iuutVVMRfOfvNE=";
var MARKTGURU_PAGE_SIZE = 60;
var ADVERTISERS_TTL_MS = 30 * 60 * 1e3;
var cachedWebKeys = null;
var advertiserCache = /* @__PURE__ */ new Map();
var STORE_ALIASES = {
  "aldi s\xFCd": ["aldi s\xFCd", "aldi sued"],
  "aldi nord": ["aldi nord"],
  aldi: ["aldi"],
  penny: ["penny"],
  rewe: ["rewe", "rewe center", "rewe city", "rewe dortmund", "rewe petz"],
  edeka: ["edeka", "e center", "e-center", "nah & gut", "nah und gut"],
  marktkauf: ["marktkauf"],
  lidl: ["lidl"],
  kaufland: ["kaufland"],
  "netto marken-discount": ["netto marken-discount", "netto marken discount"],
  netto: ["netto marken-discount", "netto"],
  "netto (scottie)": ["netto mit dem scottie", "netto scottie", "netto aps"],
  norma: ["norma"],
  globus: ["globus", "globus markthalle"],
  famila: ["famila"],
  tegut: ["tegut"],
  combi: ["combi"],
  hit: ["hit", "hit markt", "hit verbrauchermarkt"],
  "v-markt": ["v-markt", "v markt"],
  simmel: ["simmel"],
  aez: ["aez"],
  "go asia": ["go asia", "goasia", "go-asia"],
  "vinh-loi": ["vinh-loi", "vinh loi"],
  "heng long": ["heng long"],
  tains: ["tains"],
  "mix markt": ["mix markt", "mix-markt", "mixmarkt"],
  alnatura: ["alnatura"],
  "denn's biomarkt": ["denn's", "denns", "denn\u2019s biomarkt"],
  "bio company": ["bio company", "biocompany"],
  vollcorner: ["vollcorner"],
  basic: ["basic bio", "basic"],
  dm: ["dm", "dm-drogerie", "dm drogerie"],
  rossmann: ["rossmann"],
  m\u00FCller: ["m\xFCller", "mueller", "m\xFCller drogeriemarkt"],
  budni: ["budni", "budnikowsky"],
  action: ["action"],
  "thomas philipps": ["thomas philipps"],
  tedi: ["tedi"],
  woolworth: ["woolworth"],
  metro: ["metro"],
  selgros: ["selgros"],
  picnic: ["picnic"],
  knuspr: ["knuspr"]
};
function advertiserMatchesStore(store, advertiserName, searchQuery = "") {
  const sLow = (store || "").trim().toLowerCase();
  const aLow = (advertiserName || "").trim().toLowerCase();
  const qLow = (searchQuery || "").trim().toLowerCase();
  if (!aLow) return false;
  if (qLow && qLow.length >= 2 && aLow.includes(qLow)) return true;
  if (!sLow) return false;
  if (sLow === "dm") {
    return aLow === "dm" || aLow.includes("dm-drogerie") || aLow.includes("dm drogerie");
  }
  if (sLow === "hit") {
    return aLow === "hit" || aLow.startsWith("hit ") || aLow.includes("hit markt") || aLow.includes("hit verbrauchermarkt");
  }
  if (sLow === "netto marken-discount") {
    return aLow.includes("netto") && !aLow.includes("scottie") && !aLow.includes("aps");
  }
  if (sLow === "netto (scottie)") {
    return aLow.includes("scottie") || aLow.includes("netto aps");
  }
  if (sLow === "aldi s\xFCd") {
    return aLow.includes("aldi") && !aLow.includes("nord");
  }
  if (sLow === "aldi nord") {
    return aLow.includes("aldi") && !aLow.includes("s\xFCd") && !aLow.includes("sued");
  }
  if (sLow === "edeka") {
    if (aLow.includes("foodservice")) return false;
    return aLow === "edeka" || aLow.startsWith("edeka ") || aLow.includes("e center") || aLow.includes("e-center");
  }
  if (sLow === "rewe") {
    return aLow === "rewe" || aLow.startsWith("rewe ");
  }
  if (sLow === "globus") {
    if (aLow.includes("baumarkt")) return false;
    return aLow === "globus" || aLow.startsWith("globus ");
  }
  const aliases = STORE_ALIASES[sLow] || [sLow];
  return aliases.some((alias) => aLow.includes(alias));
}
function getMarktguruKeys() {
  const envClient = (process.env.MARKTGURU_CLIENT_KEY || "").trim();
  const envApi = (process.env.MARKTGURU_API_KEY || "").trim();
  if (envClient && envApi) {
    return { clientKey: envClient, apiKey: envApi };
  }
  if (cachedWebKeys) return cachedWebKeys;
  return { clientKey: DEFAULT_CLIENT_KEY, apiKey: DEFAULT_API_KEY };
}
function extractKeysFromText(text) {
  const ck = text.match(/["']?(?:clientKey|x-clientkey)["']?\s*[:=]\s*["']([A-Za-z0-9+/=_-]{16,96})["']/i);
  const ak = text.match(/["']?(?:apiKey|x-apikey)["']?\s*[:=]\s*["']([A-Za-z0-9+/=_-]{16,96})["']/i);
  if (ck?.[1] && ak?.[1]) {
    return { clientKey: ck[1].trim(), apiKey: ak[1].trim() };
  }
  return null;
}
async function refreshMarktguruKeys(signal) {
  try {
    const res = await safeFetchResponse(
      "https://www.marktguru.de/",
      {
        "User-Agent": BROWSER_USER_AGENT,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "de-DE,de;q=0.9"
      },
      8e3,
      signal
    );
    if (res.status !== 200 || !res.text) return null;
    const direct = extractKeysFromText(res.text);
    if (direct) {
      cachedWebKeys = direct;
      return direct;
    }
    const scriptMatches = Array.from(res.text.matchAll(/<script[^>]+src=["']([^"']+\.js(?:\?[^"']*)?)["']/gi));
    const scriptUrls = scriptMatches.map((m) => new URL(m[1], res.finalUrl).toString()).filter((u) => u.startsWith("https://")).slice(0, 4);
    for (const scriptUrl of scriptUrls) {
      const sRes = await safeFetchResponse(
        scriptUrl,
        { "User-Agent": BROWSER_USER_AGENT, Accept: "*/*" },
        8e3,
        signal
      );
      if (sRes.status === 200 && sRes.text) {
        const found = extractKeysFromText(sRes.text);
        if (found) {
          cachedWebKeys = found;
          return found;
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}
function buildMarktguruHeaders(keys) {
  return {
    "User-Agent": BROWSER_USER_AGENT,
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "de-DE,de;q=0.9,en;q=0.8",
    Origin: "https://www.marktguru.de",
    Referer: "https://www.marktguru.de/",
    "x-clientkey": keys.clientKey,
    "x-apikey": keys.apiKey
  };
}
async function fetchMarktguruJson(url, signal) {
  let keys = getMarktguruKeys();
  let res = await safeFetchResponse(url, buildMarktguruHeaders(keys), 9e3, signal);
  if (res.status === 401 || res.status === 403) {
    const refreshed = await refreshMarktguruKeys(signal);
    if (refreshed) {
      keys = refreshed;
      res = await safeFetchResponse(url, buildMarktguruHeaders(keys), 9e3, signal);
    }
  }
  if (res.status < 200 || res.status >= 300) {
    return { status: res.status, data: null, error: `HTTP ${res.status}` };
  }
  try {
    const parsed = JSON.parse(res.text);
    return { status: res.status, data: parsed, error: "" };
  } catch {
    return { status: res.status, data: null, error: "Ung\xFCltiges JSON" };
  }
}
async function getMarktguruAdvertisers(zipCode, signal) {
  const cached = advertiserCache.get(zipCode);
  if (cached && cached.expiresAt > Date.now()) {
    return { advertisers: cached.advertisers, status: 200, error: "" };
  }
  const advertisers = [];
  const seenIds = /* @__PURE__ */ new Set();
  let lastStatus = 200;
  let lastError = "";
  for (let offset = 0; offset < 500; offset += 100) {
    if (signal?.aborted) break;
    const params = new URLSearchParams({
      as: "web",
      zipCode,
      limit: "100",
      offset: String(offset)
    });
    const { status, data, error } = await fetchMarktguruJson(
      `https://api.marktguru.de/api/v1/advertisers?${params.toString()}`,
      signal
    );
    lastStatus = status;
    if (!data) {
      if (error) lastError = `Marktguru: ${error}`;
      break;
    }
    const results = Array.isArray(data.results) ? data.results : [];
    for (const raw of results) {
      if (!raw || typeof raw !== "object") continue;
      const rec = raw;
      if (rec.type !== "retailer") continue;
      const id = String(rec.id || "").trim();
      const nested = rec.data && typeof rec.data === "object" ? rec.data : {};
      const name = String(nested.name || "").trim();
      if (!id || !name || seenIds.has(id)) continue;
      seenIds.add(id);
      advertisers.push({ id, name });
    }
    if (results.length < 100) break;
  }
  if (advertisers.length > 0) {
    advertiserCache.set(zipCode, {
      expiresAt: Date.now() + ADVERTISERS_TTL_MS,
      advertisers
    });
  }
  return { advertisers, status: lastStatus, error: lastError };
}
function normalizeMarktguruOffer(raw, store, weekKey) {
  const brandObj = raw.brand && typeof raw.brand === "object" ? raw.brand : null;
  const prodObj = raw.product && typeof raw.product === "object" ? raw.product : null;
  const rawBrand = String(brandObj?.name || "").trim();
  const brand = /^(?:thisisnobrand\d*|nobrand\d*|no\s*brand|ohne\s*marke|keine\s*marke|unbekannt)$/i.test(
    rawBrand
  ) ? "" : rawBrand;
  const prodName = String(prodObj?.name || "").trim();
  const desc = String(raw.description || "").trim();
  const baseTitle = prodName || desc;
  if (!baseTitle) return null;
  const rawCombined = brand && !baseTitle.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${baseTitle}` : baseTitle;
  const product = cleanOfferDisplayName(rawCombined);
  const price = parsePriceNumber(raw.price);
  if (price <= 0) return null;
  const qty = typeof raw.quantity === "number" ? raw.quantity : 0;
  const unitRaw = raw.unit;
  const unitShort = typeof unitRaw === "string" ? unitRaw.trim() : unitRaw && typeof unitRaw === "object" ? String(unitRaw.shortName || "").trim() : "";
  let unit = "";
  if (qty > 0 && unitShort) {
    const qtyLabel = Number.isInteger(qty) ? String(qty) : String(qty).replace(".", ",");
    unit = `${qtyLabel} ${unitShort}`;
  } else if (unitShort) {
    unit = unitShort;
  }
  let originalPrice;
  for (const key of ["oldPrice", "originalPrice", "regularPrice", "strikePrice"]) {
    const cand = parsePriceNumber(raw[key]);
    if (cand > price) {
      originalPrice = cand;
      break;
    }
  }
  let basePrice = "";
  const refPrice = raw.referencePrice;
  if (typeof refPrice === "number" && refPrice > 0 && unitShort) {
    basePrice = `${refPrice.toFixed(2).replace(".", ",")} \u20AC/${unitShort}`;
  } else {
    basePrice = computeNormalizedUnitPrice(price, unit, product)?.label || "";
  }
  const validDates = Array.isArray(raw.validityDates) ? raw.validityDates : [];
  const firstDate = validDates[0] && typeof validDates[0] === "object" ? validDates[0] : {};
  const validFrom = String(firstDate.from || "").slice(0, 10) || void 0;
  const validUntil = String(firstDate.to || "").slice(0, 10);
  let saleLabel = "";
  const discPct = computeDiscountPercent(price, originalPrice);
  if (discPct >= 5) {
    saleLabel = `-${discPct}%`;
  } else {
    const rawBadge = String(raw.badge || raw.promotionLabel || "").trim();
    if (rawBadge) saleLabel = rawBadge.slice(0, 40);
  }
  const categories = Array.isArray(raw.categories) ? raw.categories : [];
  const catNames = categories.map((c) => c && typeof c === "object" ? String(c.name || "").trim() : "").filter(Boolean);
  if (/\b(?:alleinfuttermittel|ergänzungsfuttermittel)\b/i.test(desc)) {
    catNames.push("Alleinfuttermittel");
  }
  const rawCat = catNames.join(" > ");
  let imageUrl = "";
  let hasExplicitZeroImages = false;
  if (raw.images && !Array.isArray(raw.images) && typeof raw.images === "object") {
    const cnt = raw.images.count;
    if (typeof cnt === "number" && cnt <= 0) {
      hasExplicitZeroImages = true;
    }
  }
  const images = Array.isArray(raw.images) ? raw.images : [];
  if (images.length > 0) {
    const firstImg = images[0];
    if (typeof firstImg === "string" && firstImg.startsWith("http")) {
      imageUrl = firstImg.trim();
    } else if (firstImg && typeof firstImg === "object") {
      const imgObj = firstImg;
      for (const k of ["large", "medium", "url", "small"]) {
        const v = String(imgObj[k] || "").trim();
        if (v.startsWith("http")) {
          imageUrl = v;
          break;
        }
      }
    }
  }
  if (!imageUrl && !hasExplicitZeroImages && raw.id !== void 0 && /^\d+$/.test(String(raw.id).trim())) {
    imageUrl = `https://mg2de.b-cdn.net/api/v1/offers/${String(raw.id).trim()}/images/default/0/large.webp`;
  }
  return {
    store,
    product: product.slice(0, 140),
    price,
    originalPrice,
    unit: unit.slice(0, 60),
    basePrice,
    validFrom,
    validUntil,
    saleLabel: saleLabel || void 0,
    offerCategory: deriveOfferCategory(product, rawCat, unit),
    weekKey,
    iconKey: resolveIngredientIconKey(product),
    imageUrl: imageUrl || void 0
  };
}
var marktguruAdapter = {
  id: "marktguru",
  label: "Marktguru API",
  supports() {
    return true;
  },
  async fetch(ctx) {
    try {
      const { advertisers, status: advStatus, error: advErr } = await getMarktguruAdvertisers(
        ctx.zipCode,
        ctx.signal
      );
      if (advertisers.length === 0) {
        return {
          sourceId: "marktguru",
          sourceLabel: "Marktguru API",
          offers: [],
          pagesFetched: 0,
          status: advStatus === 401 || advStatus === 403 || advStatus === 429 ? "blocked" : "unreachable",
          reason: advErr || "Marktguru derzeit nicht erreichbar."
        };
      }
      const searchQ = ctx.customConfig?.searchQuery || "";
      const matching = advertisers.filter((a) => advertiserMatchesStore(ctx.store, a.name, searchQ));
      matching.sort((a, b) => {
        const aExact = a.name.trim().toLowerCase() === ctx.store.trim().toLowerCase() ? 0 : 1;
        const bExact = b.name.trim().toLowerCase() === ctx.store.trim().toLowerCase() ? 0 : 1;
        return aExact - bExact || a.name.length - b.name.length;
      });
      if (matching.length === 0) {
        return {
          sourceId: "marktguru",
          sourceLabel: "Marktguru API",
          offers: [],
          pagesFetched: 0,
          status: "unsupported",
          reason: `Kein passender H\xE4ndler-Feed f\xFCr \u201E${ctx.store}\u201C in PLZ ${ctx.zipCode}.`
        };
      }
      const collected = [];
      const seenOfferIds = /* @__PURE__ */ new Set();
      let pagesFetched = 0;
      let truncated = false;
      let lastErr = "";
      let lastStatus = 200;
      for (const adv of matching.slice(0, 3)) {
        if (collected.length >= ctx.cap || ctx.signal?.aborted) break;
        let offset = 0;
        while (collected.length < ctx.cap) {
          if (ctx.signal?.aborted) break;
          const params = new URLSearchParams({
            as: "web",
            zipCode: ctx.zipCode,
            advertiserId: adv.id,
            limit: String(Math.min(MARKTGURU_PAGE_SIZE, ctx.cap)),
            offset: String(offset)
          });
          const { status, data, error } = await fetchMarktguruJson(
            `https://api.marktguru.de/api/v1/offers?${params.toString()}`,
            ctx.signal
          );
          lastStatus = status;
          if (!data) {
            if (error) lastErr = `Marktguru: ${error}`;
            break;
          }
          const results = Array.isArray(data.results) ? data.results : [];
          if (results.length === 0) break;
          pagesFetched += 1;
          for (const item of results) {
            if (!item || typeof item !== "object") continue;
            const rec = item;
            const oid = String(rec.id || "").trim();
            if (oid && seenOfferIds.has(oid)) continue;
            if (oid) seenOfferIds.add(oid);
            const normalized = normalizeMarktguruOffer(rec, ctx.store, ctx.weekKey);
            if (normalized) {
              collected.push(normalized);
              if (collected.length >= ctx.cap) {
                truncated = true;
                break;
              }
            }
          }
          offset += results.length;
          const totalResults = typeof data.totalResults === "number" ? data.totalResults : 0;
          if (totalResults > 0 && offset >= totalResults) break;
          if (results.length < MARKTGURU_PAGE_SIZE) break;
        }
      }
      if (collected.length > 0) {
        return {
          sourceId: "marktguru",
          sourceLabel: "Marktguru API",
          offers: collected,
          pagesFetched,
          truncated,
          status: "ok"
        };
      }
      if (lastStatus === 401 || lastStatus === 403 || lastStatus === 429) {
        return {
          sourceId: "marktguru",
          sourceLabel: "Marktguru API",
          offers: [],
          pagesFetched,
          status: "blocked",
          reason: lastErr || `Marktguru HTTP ${lastStatus}`
        };
      }
      return {
        sourceId: "marktguru",
        sourceLabel: "Marktguru API",
        offers: [],
        pagesFetched,
        status: lastErr ? "unreachable" : "no_offers",
        reason: lastErr || `F\xFCr \u201E${ctx.store}\u201C sind in PLZ ${ctx.zipCode} aktuell 0 Online-Angebote gelistet.`
      };
    } catch (err) {
      return {
        sourceId: "marktguru",
        sourceLabel: "Marktguru API",
        offers: [],
        pagesFetched: 0,
        status: "unreachable",
        reason: err instanceof Error ? err.message : "Marktguru nicht erreichbar."
      };
    }
  }
};

// src/server/offers/extractors.ts
function typeNames(node) {
  const raw = node["@type"];
  if (typeof raw === "string") return [raw.split("/").pop().trim().toLowerCase()];
  if (Array.isArray(raw)) {
    return raw.map((t) => String(t).split("/").pop().trim().toLowerCase()).filter(Boolean);
  }
  return [];
}
function extractImageFromNode(rawImg, baseUrl) {
  if (typeof rawImg === "string") {
    const trimmed = rawImg.trim();
    if (!trimmed) return "";
    try {
      const abs = baseUrl ? new URL(trimmed, baseUrl).toString() : trimmed;
      return abs.startsWith("http://") || abs.startsWith("https://") ? abs : "";
    } catch {
      return "";
    }
  }
  if (Array.isArray(rawImg)) {
    for (const entry of rawImg) {
      const found = extractImageFromNode(entry, baseUrl);
      if (found) return found;
    }
  }
  if (rawImg && typeof rawImg === "object") {
    const obj = rawImg;
    for (const key of ["url", "contentUrl", "thumbnailUrl", "src", "medium"]) {
      const found = extractImageFromNode(obj[key], baseUrl);
      if (found) return found;
    }
  }
  return "";
}
function buildOfferRecord(params) {
  const product = decodeHtmlEntities(params.product).replace(/\s+/g, " ").trim();
  if (product.length < 2 || params.price <= 0 || params.price > 5e3) return null;
  const unit = decodeHtmlEntities(params.unit || "").replace(/\s+/g, " ").trim().slice(0, 60);
  const originalPrice = params.originalPrice && params.originalPrice > params.price ? params.originalPrice : void 0;
  const basePrice = (params.basePrice || "").trim().slice(0, 60) || computeNormalizedUnitPrice(params.price, unit, product)?.label || "";
  const discPct = computeDiscountPercent(params.price, originalPrice);
  const saleLabel = (params.saleLabel || "").trim().slice(0, 40) || (discPct >= 5 ? `-${discPct}%` : void 0);
  return {
    store: params.store,
    product: product.slice(0, 140),
    price: params.price,
    originalPrice,
    unit,
    basePrice,
    validFrom: params.validFrom ? params.validFrom.slice(0, 10) : void 0,
    validUntil: (params.validUntil || "").slice(0, 10),
    saleLabel,
    offerCategory: deriveOfferCategory(product, params.rawCategory || "", unit),
    weekKey: params.weekKey,
    iconKey: resolveIngredientIconKey(product),
    imageUrl: params.imageUrl || void 0
  };
}
function extractJsonLdOffersFromHtml(htmlText, store, weekKey, baseUrl = "", cap = 450) {
  const offers = [];
  const scriptRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  const walk = (node, categoryHint = "", depth = 0) => {
    if (depth > 12 || offers.length >= cap || !node) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, categoryHint, depth + 1);
      return;
    }
    if (typeof node !== "object") return;
    const obj = node;
    const types = typeNames(obj);
    const nextCategory = types.includes("offercatalog") && typeof obj.name === "string" ? decodeHtmlEntities(obj.name).trim() : categoryHint;
    if (types.includes("product") || types.includes("individualproduct")) {
      const rawName = decodeHtmlEntities(String(obj.name || "")).trim();
      if (!rawName) return;
      const brandRaw = obj.brand;
      const brand = typeof brandRaw === "string" ? decodeHtmlEntities(brandRaw).trim() : brandRaw && typeof brandRaw === "object" ? decodeHtmlEntities(String(brandRaw.name || "")).trim() : "";
      const rawCombined = brand && !rawName.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${rawName}` : rawName;
      const product = cleanOfferDisplayName(rawCombined);
      const rawOffers = obj.offers;
      const offerObjs = Array.isArray(rawOffers) ? rawOffers.filter((o) => Boolean(o && typeof o === "object")) : rawOffers && typeof rawOffers === "object" ? Array.isArray(rawOffers.offers) ? rawOffers.offers : [rawOffers] : [];
      const { unit, basePrice: descBasePrice } = splitDescriptionUnitAndBasePrice(String(obj.description || ""));
      const prodImg = extractImageFromNode(obj.image, baseUrl);
      const rawCat = decodeHtmlEntities(String(obj.category || nextCategory || "")).trim();
      for (const offerObj of offerObjs) {
        const price = parsePriceNumber(offerObj.price ?? offerObj.lowPrice);
        if (price <= 0) continue;
        const high = parsePriceNumber(offerObj.highPrice);
        const rec = buildOfferRecord({
          store,
          product,
          price,
          originalPrice: high > price ? high : void 0,
          unit,
          basePrice: descBasePrice,
          validFrom: String(offerObj.validFrom || ""),
          validUntil: String(offerObj.priceValidUntil || offerObj.validThrough || ""),
          rawCategory: rawCat,
          imageUrl: extractImageFromNode(offerObj.image, baseUrl) || prodImg,
          weekKey
        });
        if (rec) offers.push(rec);
        if (offers.length >= cap) return;
      }
      return;
    }
    if (types.includes("offer") && obj.itemOffered && typeof obj.itemOffered === "object") {
      const merged = { ...obj.itemOffered, offers: obj };
      walk(merged, nextCategory, depth + 1);
      return;
    }
    for (const key of ["@graph", "itemListElement", "hasOfferCatalog", "mainEntity", "item", "offers", "about"]) {
      if (obj[key] !== void 0) {
        walk(obj[key], nextCategory, depth + 1);
      }
    }
  };
  for (const match of htmlText.matchAll(scriptRe)) {
    const rawJson = (match[1] || "").trim();
    if (!rawJson) continue;
    try {
      walk(JSON.parse(rawJson));
    } catch {
    }
    if (offers.length >= cap) break;
  }
  return offers;
}
function walkGenericJsonOffers(node, store, weekKey, baseUrl, out, cap, categoryHint = "", depth = 0) {
  if (depth > 10 || out.length >= cap || !node) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      walkGenericJsonOffers(item, store, weekKey, baseUrl, out, cap, categoryHint, depth + 1);
      if (out.length >= cap) return;
    }
    return;
  }
  if (typeof node !== "object") return;
  const obj = node;
  const nextCat = String(obj.categoryName || obj.offerCategory || obj.category || categoryHint || "").trim();
  const title = String(obj.product || obj.productName || obj.title || obj.headline || obj.name || "").trim();
  const priceData = obj.priceData && typeof obj.priceData === "object" ? obj.priceData : null;
  let price = 0;
  let originalPrice;
  let basePrice = String(obj.basePrice || obj.pricePerUnit || "").trim();
  if (priceData) {
    const rawP = priceData.price ?? priceData.offerPrice;
    price = typeof rawP === "number" && rawP > 25 && Number.isInteger(rawP) ? Math.round(rawP) / 100 : parsePriceNumber(rawP);
    const rawReg = priceData.regularPriceCents ?? priceData.strikePrice ?? priceData.oldPrice;
    const candOrig = typeof rawReg === "number" && rawReg > 50 && Number.isInteger(rawReg) ? Math.round(rawReg) / 100 : parsePriceNumber(rawReg);
    if (candOrig > price && price > 0) originalPrice = candOrig;
    if (!basePrice) basePrice = String(priceData.basePrice || "").trim();
  } else {
    for (const pk of ["offerPrice", "promoPrice", "price", "currentPrice", "salePrice"]) {
      const cand = parsePriceNumber(obj[pk]);
      if (cand > 0) {
        price = cand;
        break;
      }
    }
    if (price > 0) {
      for (const ok of ["originalPrice", "oldPrice", "strikePrice", "regularPrice"]) {
        const cand = parsePriceNumber(obj[ok]);
        if (cand > price) {
          originalPrice = cand;
          break;
        }
      }
    }
  }
  const looksLikeProductNode = Boolean(title) && price > 0 && ("price" in obj || "offerPrice" in obj || "promoPrice" in obj || "priceData" in obj || "salePrice" in obj);
  if (looksLikeProductNode) {
    const rec = buildOfferRecord({
      store,
      product: title,
      price,
      originalPrice,
      unit: String(obj.unit || obj.subtitle || obj.quantity || "").trim(),
      basePrice,
      validFrom: String(obj.validFrom || obj.fromDate || ""),
      validUntil: String(obj.validUntil || obj.untilDate || obj.priceValidUntil || ""),
      rawCategory: nextCat,
      imageUrl: extractImageFromNode(obj.imageUrl ?? obj.images ?? obj.image, baseUrl),
      saleLabel: String(obj.saleLabel || obj.badge || obj.discount || "").trim(),
      weekKey
    });
    if (rec) out.push(rec);
    return;
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === "object") {
      walkGenericJsonOffers(val, store, weekKey, baseUrl, out, cap, nextCat, depth + 1);
      if (out.length >= cap) return;
    }
  }
}
function extractDirectJsonFeedOffers(jsonText, store, weekKey, baseUrl = "", cap = 450) {
  try {
    const parsed = JSON.parse(jsonText);
    const out = [];
    walkGenericJsonOffers(parsed, store, weekKey, baseUrl, out, cap);
    return out;
  } catch {
    return [];
  }
}
function extractEmbeddedJsonOffersFromHtml(htmlText, store, weekKey, baseUrl = "", cap = 450) {
  const out = [];
  const jsonScriptRe = /<script[^>]+(?:id=["']__NEXT_DATA__["']|type=["']application\/json["'])[^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of htmlText.matchAll(jsonScriptRe)) {
    const raw = (match[1] || "").trim();
    if (!raw || raw.length < 10) continue;
    try {
      walkGenericJsonOffers(JSON.parse(raw), store, weekKey, baseUrl, out, cap);
    } catch {
    }
    if (out.length >= cap) break;
  }
  return out;
}
function extractMicrodataOffersFromHtml(htmlText, store, weekKey, baseUrl = "", cap = 300) {
  const out = [];
  const blocks = htmlText.split(/itemtype=["']https?:\/\/schema\.org\/(?:Individual)?Product["']/i).slice(1);
  for (const chunk of blocks) {
    if (out.length >= cap) break;
    const windowText = chunk.slice(0, 6e3);
    const nameMatch = windowText.match(/itemprop=["']name["'][^>]*content=["']([^"']{2,140})["']/i) || windowText.match(/itemprop=["']name["'][^>]*>([^<]{2,140})</i);
    const priceMatch = windowText.match(/itemprop=["']price["'][^>]*content=["']([^"']+)["']/i) || windowText.match(/itemprop=["']price["'][^>]*>([^<]{1,32})</i);
    if (!nameMatch?.[1] || !priceMatch?.[1]) continue;
    const price = parsePriceNumber(priceMatch[1]);
    if (price <= 0) continue;
    const imgMatch = windowText.match(/itemprop=["']image["'][^>]*content=["']([^"']+)["']/i) || windowText.match(/itemprop=["']image["'][^>]*src=["']([^"']+)["']/i);
    const descMatch = windowText.match(/itemprop=["']description["'][^>]*>([^<]{2,120})</i);
    const { unit, basePrice } = splitDescriptionUnitAndBasePrice(descMatch?.[1] || "");
    const rec = buildOfferRecord({
      store,
      product: nameMatch[1],
      price,
      unit,
      basePrice,
      imageUrl: imgMatch?.[1] ? extractImageFromNode(imgMatch[1], baseUrl) : "",
      weekKey
    });
    if (rec) out.push(rec);
  }
  return out;
}
function classifyUnavailableSource(params) {
  const { status, contentType, bodyText, url } = params;
  const lowUrl = url.toLowerCase();
  const lowBody = bodyText.toLowerCase();
  if (status === 401 || status === 403 || status === 429) {
    return {
      status: "blocked",
      reason: `Website blockiert automatische Abrufe (HTTP ${status}) \u2014 Angebote bitte \xFCber Bon-/Prospekt-Scan oder manuell pflegen.`
    };
  }
  if (status < 200 || status >= 400) {
    return {
      status: "unreachable",
      reason: `Website lieferte HTTP ${status}.`
    };
  }
  if (contentType.includes("application/pdf") || lowUrl.endsWith(".pdf")) {
    return {
      status: "js_only",
      reason: "URL verweist auf ein PDF-Prospekt \u2014 bitte im Inbox-Tab als Prospekt scannen."
    };
  }
  if (lowBody.includes("cf-browser-verification") || lowBody.includes("just a moment...") || lowBody.includes("access denied")) {
    return {
      status: "blocked",
      reason: "Website nutzt Bot-Schutz (Cloudflare/Akamai) \u2014 Abruf nicht direkt m\xF6glich."
    };
  }
  const hasSpaMount = /<div\s+id=["'](?:root|app|__nuxt)["'][^>]*>\s*<\/div>/i.test(bodyText) || lowBody.includes("enable javascript");
  const euroMentions = (bodyText.match(/€|eur\b/gi) || []).length;
  if (hasSpaMount || euroMentions < 2) {
    return {
      status: "js_only",
      reason: "Seite l\xE4dt Inhalte erst dynamisch im Browser (JS-App) oder enth\xE4lt keine strukturierten Preisdaten."
    };
  }
  return {
    status: "no_offers",
    reason: "Keine maschinenlesbaren Angebotsdaten (JSON-LD, JSON-Feed, Microdata oder Angebots-Kacheln) auf der Seite gefunden."
  };
}
function extractHtmlOfferCards(htmlText, store, weekKey, baseUrl = "", cap = 250) {
  const out = [];
  const mixChunks = htmlText.split(/class=["'][^"']*text_holder[^"']*["']/i);
  if (mixChunks.length > 1) {
    for (let i = 1; i < mixChunks.length && out.length < cap; i += 1) {
      const prevChunk = mixChunks[i - 1].slice(-800);
      const chunk = mixChunks[i].slice(0, 1400);
      const headMatch = chunk.match(/class=["'][^"']*\bhead\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
      const priceMatch = chunk.match(/class=["'](?:[^"']*\s)?price(?:\s[^"']*)?["'][^>]*>([\s\S]*?)<\/div>/i);
      if (!headMatch?.[1] || !priceMatch?.[1]) continue;
      const title = decodeHtmlEntities(headMatch[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
      const price = parsePriceNumber(priceMatch[1].replace(/<[^>]+>/g, " "));
      if (!title || price <= 0) continue;
      const oldMatch = chunk.match(/class=["'](?:[^"']*\s)?price-old(?:\s[^"']*)?["'][^>]*>([\s\S]*?)<\/div>/i);
      const originalPrice = oldMatch?.[1] ? parsePriceNumber(oldMatch[1].replace(/<[^>]+>/g, " ")) : void 0;
      const noteMatch = chunk.match(/class=["'][^"']*\bnote\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
      const noteClean = noteMatch?.[1] ? decodeHtmlEntities(noteMatch[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() : "";
      const unitSplit = splitDescriptionUnitAndBasePrice(noteClean);
      const imgMatch = prevChunk.match(/<img[^>]+src=["']([^"']+)["']/i);
      const imageUrl = imgMatch?.[1] ? extractImageFromNode(imgMatch[1], baseUrl) : "";
      const rec = buildOfferRecord({
        store,
        product: title,
        price,
        originalPrice: originalPrice && originalPrice > price ? originalPrice : void 0,
        unit: unitSplit.unit || noteClean.slice(0, 40),
        basePrice: unitSplit.basePrice,
        imageUrl,
        weekKey
      });
      if (rec) out.push(rec);
    }
    if (out.length > 0) return out;
  }
  const cardRe = /<(?:article|li|div)[^>]+class=["'][^"']*(?:product|offer|angebot|deal|artikel|tile|card)[^"']*["'][^>]*>([\s\S]{30,1800}?)<\/(?:article|li|div)>/gi;
  for (const match of htmlText.matchAll(cardRe)) {
    if (out.length >= cap) break;
    const block = match[1];
    if (/versandkosten|mindestbestellwert|warenkorb|newsletter|cookie/i.test(block)) continue;
    const priceMatch = block.match(/(\d{1,3}[.,]\d{2})\s*€|€\s*(\d{1,3}[.,]\d{2})/);
    if (!priceMatch) continue;
    const price = parsePriceNumber(priceMatch[1] || priceMatch[2]);
    if (price <= 0) continue;
    const titleMatch = block.match(/<(?:h[1-5]|strong|a|span)[^>]*class=["'][^"']*(?:title|name|head|product)[^"']*["'][^>]*>([\s\S]{3,160}?)<\//i) || block.match(/<h[2-5][^>]*>([\s\S]{3,160}?)<\/h[2-5]>/i);
    if (!titleMatch?.[1]) continue;
    const title = decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    if (title.length < 3 || /^\d+[.,]\d+/.test(title)) continue;
    const imgMatch = block.match(/<img[^>]+(?:data-src|src)=["']([^"']+)["']/i);
    const imageUrl = imgMatch?.[1] ? extractImageFromNode(imgMatch[1], baseUrl) : "";
    const rec = buildOfferRecord({
      store,
      product: title,
      price,
      imageUrl,
      weekKey
    });
    if (rec) out.push(rec);
  }
  return out;
}

// src/server/offers/adapters/customUrlAdapter.ts
var customUrlAdapter = {
  id: "custom_url",
  label: "Eigene Markt-URL",
  supports(ctx) {
    return Boolean(ctx.customConfig?.flyerUrl && ctx.customConfig.flyerUrl.trim().length > 0);
  },
  async fetch(ctx) {
    const rawUrl = (ctx.customConfig?.flyerUrl || "").trim();
    if (!rawUrl) {
      return {
        sourceId: "custom_url",
        sourceLabel: "Eigene Markt-URL",
        offers: [],
        pagesFetched: 0,
        status: "unsupported",
        reason: "Keine Angebots-URL hinterlegt."
      };
    }
    try {
      const res = await safeFetchResponse(
        rawUrl,
        {
          "User-Agent": BROWSER_USER_AGENT,
          Accept: "application/json, text/html, application/xhtml+xml, application/xml;q=0.9, */*;q=0.8",
          "Accept-Language": "de-DE,de;q=0.9,en;q=0.8"
        },
        1e4,
        ctx.signal
      );
      if (res.status < 200 || res.status >= 300 || !res.text) {
        const info2 = classifyUnavailableSource({
          status: res.status,
          contentType: res.contentType,
          bodyText: res.text,
          url: res.finalUrl || rawUrl
        });
        return {
          sourceId: "custom_url",
          sourceLabel: "Eigene Markt-URL",
          offers: [],
          pagesFetched: 0,
          status: info2.status,
          reason: info2.reason
        };
      }
      const trimmed = res.text.trim();
      const isJsonResponse = res.contentType.includes("application/json") || trimmed.startsWith("{") || trimmed.startsWith("[");
      if (isJsonResponse) {
        const jsonOffers = extractDirectJsonFeedOffers(trimmed, ctx.store, ctx.weekKey, res.finalUrl, ctx.cap);
        if (jsonOffers.length > 0) {
          return {
            sourceId: "custom_url",
            sourceLabel: "Eigene URL (JSON-Feed)",
            offers: jsonOffers,
            pagesFetched: 1,
            truncated: jsonOffers.length >= ctx.cap,
            status: "ok"
          };
        }
      }
      const jsonLdOffers = extractJsonLdOffersFromHtml(res.text, ctx.store, ctx.weekKey, res.finalUrl, ctx.cap);
      if (jsonLdOffers.length > 0) {
        return {
          sourceId: "custom_url",
          sourceLabel: "Eigene URL (JSON-LD)",
          offers: jsonLdOffers,
          pagesFetched: 1,
          truncated: jsonLdOffers.length >= ctx.cap,
          status: "ok"
        };
      }
      const embeddedOffers = extractEmbeddedJsonOffersFromHtml(
        res.text,
        ctx.store,
        ctx.weekKey,
        res.finalUrl,
        ctx.cap
      );
      if (embeddedOffers.length > 0) {
        return {
          sourceId: "custom_url",
          sourceLabel: "Eigene URL (Embedded JSON)",
          offers: embeddedOffers,
          pagesFetched: 1,
          truncated: embeddedOffers.length >= ctx.cap,
          status: "ok"
        };
      }
      const microOffers = extractMicrodataOffersFromHtml(
        res.text,
        ctx.store,
        ctx.weekKey,
        res.finalUrl,
        ctx.cap
      );
      if (microOffers.length > 0) {
        return {
          sourceId: "custom_url",
          sourceLabel: "Eigene URL (Microdata)",
          offers: microOffers,
          pagesFetched: 1,
          truncated: microOffers.length >= ctx.cap,
          status: "ok"
        };
      }
      const cardOffers = extractHtmlOfferCards(
        res.text,
        ctx.store,
        ctx.weekKey,
        res.finalUrl,
        ctx.cap
      );
      if (cardOffers.length > 0) {
        return {
          sourceId: "custom_url",
          sourceLabel: "Eigene URL (HTML-Kacheln)",
          offers: cardOffers,
          pagesFetched: 1,
          truncated: cardOffers.length >= ctx.cap,
          status: "ok"
        };
      }
      const info = classifyUnavailableSource({
        status: res.status,
        contentType: res.contentType,
        bodyText: res.text,
        url: res.finalUrl || rawUrl
      });
      return {
        sourceId: "custom_url",
        sourceLabel: "Eigene Markt-URL",
        offers: [],
        pagesFetched: 1,
        status: info.status,
        reason: info.reason
      };
    } catch (err) {
      return {
        sourceId: "custom_url",
        sourceLabel: "Eigene Markt-URL",
        offers: [],
        pagesFetched: 0,
        status: "unreachable",
        reason: err instanceof Error ? err.message : "Angebots-URL nicht erreichbar."
      };
    }
  }
};

// src/server/offers/adapters/hitAdapter.ts
var HIT_STORES_TTL_MS = 12 * 60 * 60 * 1e3;
var PLZ_DIGIT_COORDS = {
  "0": { lat: 51.0504, lng: 13.7373 },
  "1": { lat: 52.52, lng: 13.405 },
  "2": { lat: 53.5511, lng: 9.9937 },
  "3": { lat: 52.3759, lng: 9.732 },
  "4": { lat: 51.2277, lng: 6.7735 },
  "5": { lat: 50.9375, lng: 6.9603 },
  "6": { lat: 50.1109, lng: 8.6821 },
  "7": { lat: 48.7758, lng: 9.1829 },
  "8": { lat: 48.1351, lng: 11.582 },
  "9": { lat: 49.4521, lng: 11.0767 }
};
var cachedHitStores = null;
var geoCache2 = /* @__PURE__ */ new Map();
function hitHeaders() {
  return {
    "User-Agent": BROWSER_USER_AGENT,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "de-DE,de;q=0.9,en;q=0.8",
    Referer: "https://www.hit.de/"
  };
}
async function geocodePlz(zipCode, signal) {
  const clean = /^\d{5}$/.test(zipCode.trim()) ? zipCode.trim() : "85635";
  const cached = geoCache2.get(clean);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.coords;
  }
  try {
    const res = await safeFetchResponse(
      `https://photon.komoot.io/api/?q=${encodeURIComponent(`${clean} Deutschland`)}&limit=1`,
      { "User-Agent": "SparKueche/1.0", Accept: "application/json" },
      4500,
      signal
    );
    if (res.status >= 200 && res.status < 300 && res.text) {
      const parsed = JSON.parse(res.text);
      const coords = parsed.features?.[0]?.geometry?.coordinates;
      if (Array.isArray(coords) && coords.length >= 2) {
        const lng = Number(coords[0]);
        const lat = Number(coords[1]);
        if (lat >= 46 && lat <= 56 && lng >= 5 && lng <= 16) {
          const out = { lat, lng };
          geoCache2.set(clean, { expiresAt: Date.now() + 24 * 60 * 60 * 1e3, coords: out });
          return out;
        }
      }
    }
  } catch {
  }
  return PLZ_DIGIT_COORDS[clean[0]] ?? PLZ_DIGIT_COORDS["8"];
}
async function loadHitStores(signal) {
  if (cachedHitStores && cachedHitStores.expiresAt > Date.now()) {
    return cachedHitStores.stores;
  }
  const res = await safeFetchResponse(
    "https://www.hit.de/maerkte",
    hitHeaders(),
    1e4,
    signal,
    6 * 1024 * 1024
  );
  if (res.status !== 200 || !res.text) {
    return [];
  }
  const match = res.text.match(/data-stores="([^"]+)"/i);
  if (!match?.[1]) return [];
  const raw = JSON.parse(decodeHtmlEntities(match[1]));
  if (!Array.isArray(raw)) return [];
  const stores = [];
  for (const item of raw) {
    const url = typeof item.url === "string" ? item.url.trim().replace(/\/+$/, "") : "";
    if (!url.startsWith("https://www.hit.de/")) continue;
    const loc = item.location ?? {};
    const lat = Number(loc.latitude);
    const lng = Number(loc.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    stores.push({
      url,
      zip: typeof item.zip === "string" ? item.zip.trim() : "",
      lat,
      lng
    });
  }
  if (stores.length > 0) {
    cachedHitStores = { expiresAt: Date.now() + HIT_STORES_TTL_MS, stores };
  }
  return stores;
}
function splitHitText(rawText) {
  let unit = "";
  let basePrice = "";
  const notes = [];
  const lines = (rawText || "").split(/\r?\n/).map((ln) => ln.replace(/\s+/g, " ").trim()).filter(Boolean);
  for (const rawLine of lines) {
    let line = rawLine;
    const bpMatch = line.match(
      /\(\s*(\d+(?:[.,]\d+)?\s*(?:kg|g|l|ml|wl|stk\.?|stück))\s*=\s*(\d+(?:[.,]\d+)?)\s*(?:€|eur)?\s*\)/i
    );
    if (bpMatch) {
      if (!basePrice) {
        const ref = bpMatch[1].replace(/\s+/g, "");
        const val = parsePriceNumber(bpMatch[2]);
        if (val > 0) {
          const formatted = val.toFixed(2).replace(".", ",");
          basePrice = /^1[^\d]/.test(ref) ? `${formatted} \u20AC/${ref.slice(1)}` : `${formatted} \u20AC / ${ref}`;
        }
      }
      line = `${line.slice(0, bpMatch.index ?? 0)} ${line.slice((bpMatch.index ?? 0) + bpMatch[0].length)}`.trim();
      if (!line) continue;
    }
    if (!unit && /\b\d+(?:[.,]\d+)?\s*(?:x\s*\d+(?:[.,]\d+)?\s*)?(?:kg|g|mg|l|ml|cl|stk\.?|stück|pack(?:ung)?|beutel|dose|flasche|glas|becher|schale|netz|bund|kasten|kiste|rollen|tabs|wl)\b/i.test(
      line
    )) {
      unit = line.slice(0, 60);
    } else if (!unit && line.length <= 28 && /\d/.test(line)) {
      unit = line.slice(0, 60);
    } else {
      notes.push(line);
    }
  }
  return { unit, basePrice: basePrice.slice(0, 80), note: notes.join(" \xB7 ").slice(0, 240) };
}
function parseHitAngeboteHtml(htmlText, store, weekKey, baseUrl, cap = 900) {
  const out = [];
  const seenIds = /* @__PURE__ */ new Set();
  const cardRe = /<a\b[^>]+href=["'](https:\/\/www\.hit\.de\/angebot\/\d+[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of htmlText.matchAll(cardRe)) {
    if (out.length >= cap) break;
    const block = match[2] ?? "";
    const dlMatch = block.match(/data-leaflet="([^"]+)"/i);
    if (!dlMatch?.[1]) continue;
    let payload;
    try {
      payload = JSON.parse(decodeHtmlEntities(dlMatch[1]));
    } catch {
      continue;
    }
    if (!payload || typeof payload !== "object") continue;
    const lid = String(payload.id ?? "").trim();
    if (lid && seenIds.has(lid)) continue;
    if (lid) seenIds.add(lid);
    const product = decodeHtmlEntities(String(payload.headline ?? "")).replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);
    if (product.length < 2) continue;
    const priceTag = payload.priceTag ?? {};
    let price = parsePriceNumber(payload.price);
    if (price <= 0 && priceTag.priceEuro !== void 0 && priceTag.priceCent !== void 0) {
      price = parsePriceNumber(`${priceTag.priceEuro}.${priceTag.priceCent}`);
    }
    if (price <= 0 || price > 5e3) continue;
    let originalPrice;
    if (payload.stringBeforePriceIsStrikethrough && payload.stringBeforePrice) {
      const cand = parsePriceNumber(String(payload.stringBeforePrice));
      if (cand > price) originalPrice = cand;
    }
    if (originalPrice === void 0 && priceTag.priceStrikeThroughText) {
      const cand = parsePriceNumber(String(priceTag.priceStrikeThroughText));
      if (cand > price) originalPrice = cand;
    }
    if (originalPrice === void 0) {
      for (const txt of [String(priceTag.badgeBelowText ?? ""), String(payload.stringBelowPrice ?? "")]) {
        if (/preis|uvp|vorwoche/i.test(txt)) {
          const cand = parsePriceNumber(txt);
          if (cand > price) {
            originalPrice = cand;
            break;
          }
        }
      }
    }
    const { unit, basePrice, note } = splitHitText(String(payload.text ?? payload.overview ?? ""));
    const catObj = payload.category ?? {};
    const rawCat = typeof catObj.name === "string" ? catObj.name : "";
    let imageUrl = "";
    const imgMatch = block.match(/<img\b[^>]+src=["']([^"']+)["']/i);
    if (imgMatch?.[1]) {
      try {
        const resolved = new URL(decodeHtmlEntities(imgMatch[1].trim()), baseUrl).toString();
        if (resolved.startsWith("http://") || resolved.startsWith("https://")) {
          imageUrl = resolved;
        }
      } catch {
        imageUrl = "";
      }
    }
    let saleLabel = "";
    if (originalPrice !== void 0 && originalPrice > price) {
      const pct = Math.round((1 - price / originalPrice) * 100);
      if (pct >= 1 && pct <= 95) saleLabel = `-${pct}%`;
    }
    if (!saleLabel) {
      const badge = String(payload.badgeText ?? priceTag.badgeText ?? "").trim();
      if (badge && !/^aktion!?$/i.test(badge)) saleLabel = badge.slice(0, 60);
    }
    out.push({
      store,
      product,
      price,
      ...originalPrice !== void 0 ? { originalPrice } : {},
      unit,
      basePrice,
      validFrom: String(payload.validFrom ?? "").slice(0, 10) || void 0,
      validUntil: String(payload.validTo ?? "").slice(0, 10),
      saleLabel: saleLabel || void 0,
      note: note || void 0,
      offerCategory: deriveOfferCategory(product, rawCat, unit),
      weekKey,
      imageUrl: imageUrl || void 0,
      iconKey: resolveIngredientIconKey(product)
    });
  }
  return out;
}
var hitAdapter = {
  id: "hit_direct",
  label: "HIT direkt",
  supports(ctx) {
    return storeMatches(ctx.store, "Hit");
  },
  async fetch(ctx) {
    try {
      const stores = await loadHitStores(ctx.signal);
      if (stores.length === 0) {
        return {
          sourceId: "hit_direct",
          sourceLabel: "HIT direkt",
          offers: [],
          pagesFetched: 0,
          status: "no_offers",
          reason: "HIT direkt: Keine Filialen gefunden."
        };
      }
      const cleanZip = (ctx.zipCode || "85635").trim();
      let nearest = stores.find((s) => s.zip === cleanZip);
      if (!nearest) {
        const coords = await geocodePlz(cleanZip, ctx.signal);
        const cosLat = Math.cos(coords.lat * Math.PI / 180);
        nearest = stores.reduce((best, cand) => {
          const dCand = Math.hypot(cand.lat - coords.lat, (cand.lng - coords.lng) * cosLat);
          const dBest = Math.hypot(best.lat - coords.lat, (best.lng - coords.lng) * cosLat);
          return dCand < dBest ? cand : best;
        }, stores[0]);
      }
      const targetUrl = `${nearest.url}/angebote`;
      const res = await safeFetchResponse(targetUrl, hitHeaders(), 15e3, ctx.signal, 12 * 1024 * 1024);
      if (res.status !== 200 || !res.text) {
        return {
          sourceId: "hit_direct",
          sourceLabel: "HIT direkt",
          offers: [],
          pagesFetched: 0,
          status: "unreachable",
          reason: `HIT direkt: HTTP ${res.status}`
        };
      }
      const offers = parseHitAngeboteHtml(res.text, ctx.store, ctx.weekKey, res.finalUrl || targetUrl, ctx.cap);
      return {
        sourceId: "hit_direct",
        sourceLabel: "HIT direkt",
        offers,
        pagesFetched: 1,
        truncated: offers.length >= ctx.cap,
        status: offers.length > 0 ? "ok" : "no_offers",
        reason: offers.length > 0 ? void 0 : "HIT direkt: Keine Angebotskarten gefunden."
      };
    } catch (err) {
      return {
        sourceId: "hit_direct",
        sourceLabel: "HIT direkt",
        offers: [],
        pagesFetched: 0,
        status: "unreachable",
        reason: err instanceof Error ? err.message : "HIT direkt nicht erreichbar."
      };
    }
  }
};

// src/server/offers/adapters/mixMarktAdapter.ts
var mixMarktAdapter = {
  id: "mix_markt",
  label: "Mix Markt Direkt",
  supports(ctx) {
    return storeMatches(ctx.store, "Mix Markt");
  },
  async fetch(ctx) {
    try {
      const res = await safeFetchResponse(
        "https://www.mixmarkt.eu/de/germany/angebote/",
        {
          "User-Agent": BROWSER_USER_AGENT,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "de-DE,de;q=0.9"
        },
        9e3,
        ctx.signal
      );
      if (res.status < 200 || res.status >= 300 || !res.text) {
        return {
          sourceId: "mix_markt",
          sourceLabel: "Mix Markt Direkt",
          offers: [],
          pagesFetched: 0,
          status: res.status === 403 || res.status === 429 ? "blocked" : "unreachable",
          reason: `Mix Markt: HTTP ${res.status}`
        };
      }
      const offers = extractHtmlOfferCards(res.text, "Mix Markt", ctx.weekKey, res.finalUrl, ctx.cap);
      return {
        sourceId: "mix_markt",
        sourceLabel: "Mix Markt Direkt",
        offers,
        pagesFetched: 1,
        truncated: offers.length >= ctx.cap,
        status: offers.length > 0 ? "ok" : "no_offers",
        reason: offers.length > 0 ? void 0 : "Mix Markt: Keine Angebots-Kacheln gefunden."
      };
    } catch (err) {
      return {
        sourceId: "mix_markt",
        sourceLabel: "Mix Markt Direkt",
        offers: [],
        pagesFetched: 0,
        status: "unreachable",
        reason: err instanceof Error ? err.message : "Mix Markt nicht erreichbar."
      };
    }
  }
};

// src/server/offers/adapters/pennyJsonLdAdapter.ts
var pennyJsonLdAdapter = {
  id: "penny_jsonld",
  label: "Penny JSON-LD",
  supports(ctx) {
    return storeMatches(ctx.store, "Penny");
  },
  async fetch(ctx) {
    try {
      const res = await safeFetchResponse(
        "https://www.penny.de/angebote",
        {
          "User-Agent": BROWSER_USER_AGENT,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "de-DE,de;q=0.9,en;q=0.8",
          Referer: "https://www.penny.de/"
        },
        1e4,
        ctx.signal
      );
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        return {
          sourceId: "penny_jsonld",
          sourceLabel: "Penny JSON-LD",
          offers: [],
          pagesFetched: 0,
          status: "blocked",
          reason: `Penny direkt blockiert (HTTP ${res.status}).`
        };
      }
      if (res.status < 200 || res.status >= 300 || !res.text) {
        return {
          sourceId: "penny_jsonld",
          sourceLabel: "Penny JSON-LD",
          offers: [],
          pagesFetched: 0,
          status: "unreachable",
          reason: `Penny direkt: HTTP ${res.status}`
        };
      }
      const offers = extractJsonLdOffersFromHtml(res.text, "Penny", ctx.weekKey, res.finalUrl, ctx.cap);
      return {
        sourceId: "penny_jsonld",
        sourceLabel: "Penny JSON-LD",
        offers,
        pagesFetched: 1,
        truncated: offers.length >= ctx.cap,
        status: offers.length > 0 ? "ok" : "no_offers",
        reason: offers.length > 0 ? void 0 : "Penny direkt: Keine JSON-LD-Angebote gefunden."
      };
    } catch (err) {
      return {
        sourceId: "penny_jsonld",
        sourceLabel: "Penny JSON-LD",
        offers: [],
        pagesFetched: 0,
        status: "unreachable",
        reason: err instanceof Error ? err.message : "Penny nicht erreichbar."
      };
    }
  }
};

// src/server/offers/adapters/reweAdapter.ts
var DEFAULT_REWE_MARKET_ID = "840153";
function sanitizeReweMarketId(raw) {
  const digits = String(raw || "").replace(/\D+/g, "").slice(0, 12);
  return digits.length >= 4 ? digits : DEFAULT_REWE_MARKET_ID;
}
function parseReweStationaryPayload(data, weekKey, cap = 900) {
  if (!data || typeof data !== "object") return [];
  const rec = data;
  const validUntil = String(rec.untilDate || "").slice(0, 10);
  const validFrom = String(rec.fromDate || "").slice(0, 10);
  const categories = Array.isArray(rec.categories) ? rec.categories : [];
  const results = [];
  for (const cat of categories) {
    if (!cat || typeof cat !== "object") continue;
    const catObj = cat;
    const catTitle = decodeHtmlEntities(String(catObj.title || "")).trim();
    const offers = Array.isArray(catObj.offers) ? catObj.offers : [];
    for (const rawOffer of offers) {
      if (!rawOffer || typeof rawOffer !== "object") continue;
      if (results.length >= cap) return results;
      const raw = rawOffer;
      const title = decodeHtmlEntities(String(raw.title || "")).replace(/\s+/g, " ").trim();
      const priceData = raw.priceData && typeof raw.priceData === "object" ? raw.priceData : {};
      const cents = priceData.price;
      const price = typeof cents === "number" && Number.isFinite(cents) && cents > 0 ? Math.round(cents) / 100 : 0;
      if (!title || price <= 0 || price > 5e3) continue;
      const unit = decodeHtmlEntities(String(raw.subtitle || "")).replace(/\s+/g, " ").trim().slice(0, 60);
      const rawBasePrice = decodeHtmlEntities(
        String(priceData.basePrice || raw.basePrice || "")
      ).trim();
      const basePrice = rawBasePrice.slice(0, 60) || computeNormalizedUnitPrice(price, unit, title)?.label || "";
      let originalPrice;
      const rawReg = priceData.regularPriceCents ?? priceData.strikePrice;
      if (typeof rawReg === "number" && Number.isFinite(rawReg) && rawReg > 0) {
        const cand = rawReg > 50 ? Math.round(rawReg) / 100 : Math.round(rawReg * 100) / 100;
        if (cand > price) {
          originalPrice = cand;
        }
      }
      const images = Array.isArray(raw.images) ? raw.images : [];
      const firstImage = typeof images[0] === "string" ? images[0].trim() : "";
      const imageUrl = firstImage.startsWith("http://") || firstImage.startsWith("https://") ? firstImage : void 0;
      const discPct = computeDiscountPercent(price, originalPrice);
      const rawDiscount = decodeHtmlEntities(String(priceData.discount || "")).trim().slice(0, 40);
      const saleLabel = rawDiscount || (discPct >= 5 ? `-${discPct}%` : void 0);
      results.push({
        store: "Rewe",
        product: title.slice(0, 140),
        price,
        originalPrice,
        unit,
        basePrice,
        validFrom: validFrom || void 0,
        validUntil,
        saleLabel,
        offerCategory: deriveOfferCategory(title, catTitle, unit),
        weekKey,
        iconKey: resolveIngredientIconKey(title),
        imageUrl
      });
    }
  }
  return results;
}
var reweAdapter = {
  id: "rewe_direct",
  label: "REWE Direkt",
  supports(ctx) {
    return storeMatches(ctx.store, "Rewe");
  },
  async fetch(ctx) {
    const marketId = sanitizeReweMarketId(ctx.reweMarketId);
    let apiStatus = 0;
    let apiReason = "";
    try {
      const apiRes = await safeFetchResponse(
        `https://mobile-clients-api.rewe.de/api/stationary-offers/${marketId}`,
        {
          "User-Agent": BROWSER_USER_AGENT,
          Accept: "application/json, text/plain, */*",
          "Accept-Language": "de-DE,de;q=0.9"
        },
        8e3,
        ctx.signal,
        8 * 1024 * 1024
      );
      apiStatus = apiRes.status;
      if (apiRes.status >= 200 && apiRes.status < 300 && apiRes.text) {
        try {
          const parsedJson = JSON.parse(apiRes.text);
          const offers = parseReweStationaryPayload(parsedJson, ctx.weekKey, ctx.cap);
          if (offers.length > 0) {
            return {
              sourceId: "rewe_direct",
              sourceLabel: "REWE Markt-API",
              offers,
              pagesFetched: 1,
              truncated: offers.length >= ctx.cap,
              status: "ok"
            };
          }
        } catch {
          apiReason = "REWE API lieferte ung\xFCltiges JSON.";
        }
      } else if (apiRes.status === 401 || apiRes.status === 403 || apiRes.status === 429) {
        apiReason = `REWE API blockiert (HTTP ${apiRes.status})`;
      } else if (apiRes.status > 0) {
        apiReason = `REWE API HTTP ${apiRes.status}`;
      }
    } catch (err) {
      apiReason = err instanceof Error ? err.message : "REWE API nicht erreichbar.";
    }
    try {
      const webRes = await safeFetchResponse(
        "https://www.rewe.de/angebote/",
        {
          "User-Agent": BROWSER_USER_AGENT,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "de-DE,de;q=0.9,en;q=0.8",
          Referer: "https://www.rewe.de/"
        },
        9e3,
        ctx.signal
      );
      if (webRes.status >= 200 && webRes.status < 300 && webRes.text) {
        let webOffers = extractJsonLdOffersFromHtml(
          webRes.text,
          "Rewe",
          ctx.weekKey,
          webRes.finalUrl,
          ctx.cap
        );
        if (webOffers.length === 0) {
          webOffers = extractEmbeddedJsonOffersFromHtml(
            webRes.text,
            "Rewe",
            ctx.weekKey,
            webRes.finalUrl,
            ctx.cap
          );
        }
        if (webOffers.length > 0) {
          return {
            sourceId: "rewe_direct",
            sourceLabel: "REWE Website",
            offers: webOffers,
            pagesFetched: 1,
            truncated: webOffers.length >= ctx.cap,
            status: "ok"
          };
        }
      } else if (webRes.status === 401 || webRes.status === 403 || webRes.status === 429) {
        return {
          sourceId: "rewe_direct",
          sourceLabel: "REWE Direkt",
          offers: [],
          pagesFetched: 0,
          status: "blocked",
          reason: apiReason || `REWE Website blockiert (HTTP ${webRes.status}).`
        };
      }
    } catch {
    }
    return {
      sourceId: "rewe_direct",
      sourceLabel: "REWE Direkt",
      offers: [],
      pagesFetched: 0,
      status: apiStatus === 401 || apiStatus === 403 || apiStatus === 429 ? "blocked" : apiReason ? "unreachable" : "no_offers",
      reason: apiReason || "REWE direkt: Keine strukturierten Angebotsdaten gefunden."
    };
  }
};

// src/server/offers/registry.ts
var adapters = [
  customUrlAdapter,
  pennyJsonLdAdapter,
  reweAdapter,
  hitAdapter,
  mixMarktAdapter,
  marktguruAdapter,
  kaufdaAdapter
];
function getRegisteredOfferAdapters() {
  return adapters;
}

// src/server/offers/engine.ts
import crypto from "node:crypto";
var STORE_OFFERS_TTL_MS = 10 * 60 * 1e3;
var PROBE_RATE_WINDOW_MS = 60 * 1e3;
var MAX_PROBES_PER_WINDOW = 20;
var PROBE_SAMPLE_LIMIT = 5;
var PROBE_PARSE_CAP = 100;
var DEFAULT_FALLBACK_STORES = [
  "Penny",
  "Aldi S\xFCd",
  "Lidl",
  "Kaufland",
  "Edeka",
  "Netto Marken-Discount",
  "dm",
  "Rossmann"
];
var storeOffersCache = /* @__PURE__ */ new Map();
var probeTimestamps = [];
var STATUS_PRIORITY = {
  ok: 6,
  blocked: 5,
  js_only: 4,
  no_offers: 3,
  unreachable: 2,
  limit_reached: 1,
  unsupported: 0
};
function hashKeyPart(value) {
  if (!value) return "none";
  return crypto.createHash("sha1").update(value).digest("hex").slice(0, 10);
}
function buildOfferId(store, weekKey, idx, product) {
  const slug = `${store}-${product}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32);
  return `off-${weekKey}-${slug}-${idx}`;
}
function deduplicateStoreOffers(rawOffers, store, weekKey, cap = 900) {
  const canonical = deduplicateOffersCanonical(rawOffers, { sameStoreOnly: true }).slice(0, cap);
  return canonical.map((raw, idx) => ({
    ...raw,
    id: buildOfferId(store, weekKey, idx, raw.product)
  }));
}
function pickPrimaryStatus(results) {
  if (results.length === 0) return "unsupported";
  const customResult = results.find((r) => r.sourceId === "custom_url");
  if (customResult && customResult.status !== "ok") {
    const anyOk = results.some((r) => r.sourceId !== "custom_url" && r.status === "ok");
    if (!anyOk && customResult.status !== "unsupported") {
      return customResult.status;
    }
  }
  let best = results[0].status;
  for (const r of results) {
    if (STATUS_PRIORITY[r.status] > STATUS_PRIORITY[best]) {
      best = r.status;
    }
  }
  return best;
}
function buildCapabilityHint(status, rawReason) {
  if (rawReason) return rawReason;
  switch (status) {
    case "blocked":
      return "Website blockiert automatische Abrufe (Bot-Schutz) \u2014 Angebote per Bon-/Prospekt-Scan oder manuell pflegen.";
    case "js_only":
      return "Seite l\xE4dt Angebote nur per JavaScript/PDF \u2014 bitte im Inbox-Tab scannen oder manuell erg\xE4nzen.";
    case "no_offers":
      return "Kein maschinenlesbarer Angebots-Feed f\xFCr diese PLZ/Woche gefunden.";
    case "limit_reached":
      return `Abruflimit erreicht (max. ${MAX_STORES_PER_REQUEST} M\xE4rkte pro Anfrage bzw. ${MAX_CUSTOM_STORES} eigene M\xE4rkte).`;
    case "unreachable":
      return "Angebotsquelle derzeit nicht erreichbar.";
    default:
      return "Kein automatischer Online-Prospekt verf\xFCgbar \u2014 eigene URL hinterlegen, scannen oder manuell eintragen.";
  }
}
async function runAdaptersForStore(ctx) {
  const matchingAdapters = getRegisteredOfferAdapters().filter((adapter) => adapter.supports(ctx));
  const settled = await Promise.all(
    matchingAdapters.map(
      (adapter) => adapter.fetch(ctx).catch((err) => ({
        sourceId: adapter.id,
        sourceLabel: adapter.label,
        status: "unreachable",
        offers: [],
        pagesFetched: 0,
        reason: err instanceof Error ? err.message : "Angebotsquelle derzeit nicht erreichbar."
      }))
    )
  );
  const results = [];
  const rawOffers = [];
  const sourcesUsed = [];
  let pagesFetched = 0;
  let truncated = false;
  for (const res of settled) {
    results.push(res);
    pagesFetched += res.pagesFetched;
    truncated = truncated || Boolean(res.truncated);
    if (res.offers.length > 0) {
      rawOffers.push(...res.offers);
      sourcesUsed.push(res.sourceLabel);
    }
  }
  return { results, rawOffers, sourcesUsed, pagesFetched, truncated };
}
async function fetchWeeklyOffersDeterministic(options = {}) {
  const weekKey = getIsoWeekKey();
  const rawPlz = (options.postalCode || "").trim();
  const zipCode = /^\d{5}$/.test(rawPlz) ? rawPlz : "85635";
  const requested = (options.stores || []).map((s) => s.trim()).filter(Boolean);
  const storeList = [];
  const overflowStores = [];
  const seenStoreKeys = /* @__PURE__ */ new Set();
  for (const name of requested.length > 0 ? requested : DEFAULT_FALLBACK_STORES) {
    const key = name.toLowerCase();
    if (!seenStoreKeys.has(key)) {
      seenStoreKeys.add(key);
      if (storeList.length < MAX_STORES_PER_REQUEST) {
        storeList.push(name);
      } else {
        overflowStores.push(name);
      }
    }
  }
  const bulk = Boolean(options.bulk);
  const capPerStore = bulk ? 350 : 900;
  const customMap = /* @__PURE__ */ new Map();
  for (const cs of (options.customStores || []).slice(0, MAX_CUSTOM_STORES)) {
    if (cs.name?.trim()) {
      customMap.set(cs.name.trim().toLowerCase(), {
        name: cs.name.trim(),
        flyerUrl: cs.flyerUrl?.trim() || "",
        searchQuery: cs.searchQuery?.trim() || ""
      });
    }
  }
  const allOffers = [];
  const storeReports = [];
  const errors = [];
  for (const store of storeList) {
    if (options.signal?.aborted) {
      errors.push("Abruf vorzeitig abgebrochen.");
      break;
    }
    const customCfg = customMap.get(store.toLowerCase());
    const marketSig = store.trim().toLowerCase() === "rewe" && options.reweMarketId ? options.reweMarketId.replace(/\D+/g, "").slice(0, 12) || "default" : "default";
    const cfgSignature = customCfg ? hashKeyPart(`${customCfg.flyerUrl || ""}::${customCfg.searchQuery || ""}`) : marketSig;
    const cacheKey = `${weekKey}::${zipCode}::${store.toLowerCase()}::${capPerStore}::${cfgSignature}`;
    const cached = !options.forceRefresh ? storeOffersCache.get(cacheKey) : void 0;
    if (cached && cached.expiresAt > Date.now()) {
      allOffers.push(...cached.offers);
      storeReports.push(cached.report);
      continue;
    }
    const { results, rawOffers, sourcesUsed, pagesFetched, truncated } = await runAdaptersForStore({
      store,
      zipCode,
      reweMarketId: options.reweMarketId,
      weekKey,
      cap: capPerStore,
      customConfig: customCfg,
      signal: options.signal
    });
    const deduped = deduplicateStoreOffers(rawOffers, store, weekKey, capPerStore);
    const isGoAsia = store.trim().toLowerCase().replace(/[^a-z]/g, "") === "goasia";
    const overallStatus = deduped.length > 0 ? "ok" : isGoAsia && pickPrimaryStatus(results) === "unsupported" ? "blocked" : pickPrimaryStatus(results);
    const failureReasons = Array.from(
      new Set(
        results.filter((r) => r.status !== "ok" && r.reason).sort((a, b) => STATUS_PRIORITY[b.status] - STATUS_PRIORITY[a.status]).map((r) => r.reason)
      )
    );
    const goAsiaHint = isGoAsia && deduped.length === 0 && overallStatus === "blocked" ? "Go Asia blockiert Direktabrufe per Cloudflare \u2014 Angebote bitte per Prospekt-/Bon-Scan oder manuell pflegen." : "";
    const primaryHint = goAsiaHint || buildCapabilityHint(overallStatus, failureReasons[0] || "");
    const isHardError = deduped.length === 0 && (overallStatus === "unreachable" || overallStatus === "blocked" && Boolean(customCfg?.flyerUrl));
    const errMsg = isHardError ? primaryHint.slice(0, 200) : "";
    const note = deduped.length === 0 ? isHardError ? "" : primaryHint : truncated || deduped.length >= capPerStore ? `Auf ${capPerStore} Angebote pro Markt begrenzt.` : "";
    const storeRep = {
      store,
      rawCount: rawOffers.length,
      savedCount: deduped.length,
      sourcesUsed,
      pagesFetched,
      imagesCached: deduped.filter((o) => Boolean(o.imageUrl)).length,
      truncated: truncated || deduped.length >= capPerStore,
      status: overallStatus,
      error: errMsg,
      note
    };
    if (errMsg) {
      errors.push(`${store}: ${errMsg}`);
    }
    if (deduped.length > 0) {
      storeOffersCache.set(cacheKey, {
        expiresAt: Date.now() + STORE_OFFERS_TTL_MS,
        offers: deduped,
        report: storeRep
      });
      allOffers.push(...deduped);
    }
    storeReports.push(storeRep);
  }
  for (const skipped of overflowStores) {
    const msg = `Maximal ${MAX_STORES_PER_REQUEST} M\xE4rkte pro Abruf-Anfrage erlaubt.`;
    storeReports.push({
      store: skipped,
      rawCount: 0,
      savedCount: 0,
      sourcesUsed: [],
      pagesFetched: 0,
      imagesCached: 0,
      truncated: false,
      status: "limit_reached",
      error: "",
      note: msg
    });
  }
  const dedupedAcrossStores = deduplicateOffersCheapestAcrossStores(allOffers, storeList);
  return {
    offers: dedupedAcrossStores,
    report: {
      week_key: weekKey,
      fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
      total: dedupedAcrossStores.length,
      cached_images: dedupedAcrossStores.filter((o) => Boolean(o.imageUrl)).length,
      errors,
      storeReports
    }
  };
}
async function probeOfferSource(options) {
  const store = (options.store || "").trim().slice(0, 60);
  if (store.length < 2) {
    return {
      store: store || "Unbekannt",
      status: "unsupported",
      sourceLabel: "Eingabe",
      offerCount: 0,
      sampleOffers: [],
      message: "Bitte einen Marktnamen (mind. 2 Zeichen) angeben."
    };
  }
  const now = Date.now();
  while (probeTimestamps.length > 0 && now - probeTimestamps[0] > PROBE_RATE_WINDOW_MS) {
    probeTimestamps.shift();
  }
  if (probeTimestamps.length >= MAX_PROBES_PER_WINDOW) {
    return {
      store,
      status: "limit_reached",
      sourceLabel: "Rate-Limit",
      offerCount: 0,
      sampleOffers: [],
      message: "Zu viele Quellenpr\xFCfungen in kurzer Zeit \u2014 bitte ca. 1 Minute warten."
    };
  }
  probeTimestamps.push(now);
  const weekKey = getIsoWeekKey();
  const rawPlz = (options.postalCode || "").trim();
  const zipCode = /^\d{5}$/.test(rawPlz) ? rawPlz : "85635";
  const flyerUrl = (options.flyerUrl || "").trim();
  const searchQuery = (options.searchQuery || "").trim();
  const { results, rawOffers, sourcesUsed } = await runAdaptersForStore({
    store,
    zipCode,
    weekKey,
    cap: PROBE_PARSE_CAP,
    customConfig: { name: store, flyerUrl, searchQuery },
    signal: options.signal
  });
  const deduped = deduplicateStoreOffers(rawOffers, store, weekKey, PROBE_PARSE_CAP);
  if (deduped.length > 0) {
    const sourceLabel = sourcesUsed.join(" + ") || "Strukturierte Quelle";
    return {
      store,
      status: "ok",
      sourceLabel,
      offerCount: deduped.length,
      sampleOffers: deduped.slice(0, PROBE_SAMPLE_LIMIT),
      message: `${deduped.length}${deduped.length >= PROBE_PARSE_CAP ? "+" : ""} strukturierte Angebote \xFCber ${sourceLabel} gefunden.`
    };
  }
  const isGoAsia = store.trim().toLowerCase().replace(/[^a-z]/g, "") === "goasia";
  const rawStatus = pickPrimaryStatus(results);
  const status = isGoAsia && rawStatus === "unsupported" ? "blocked" : rawStatus;
  const bestReason = isGoAsia && status === "blocked" ? "Go Asia blockiert Direktabrufe per Cloudflare \u2014 Angebote bitte per Prospekt-/Bon-Scan oder manuell pflegen." : results.filter((r) => r.reason).sort((a, b) => STATUS_PRIORITY[b.status] - STATUS_PRIORITY[a.status])[0]?.reason;
  return {
    store,
    status,
    sourceLabel: isGoAsia && status === "blocked" ? "Cloudflare-Schutz" : results[0]?.sourceLabel || "Keine aktive Online-Quelle",
    offerCount: 0,
    sampleOffers: [],
    message: buildCapabilityHint(status, bestReason || "")
  };
}

// src/lib/receiptParser.ts
var ABBREVIATION_RULES = [
  [/\bG\s*&\s*G\b/gi, "GUT&G\xDCNSTIG"],
  [/\bK-?CL\.?\b/gi, "K-Classic"],
  [/\bRBW\b/gi, "REWE Beste Wahl"],
  [/\bALNAT\.?\b/gi, "Alnatura"],
  [/\bTOM\.?\s*PASS\.?\b|\bPASS\.?\s*TOM\.?\b/gi, "Passierte Tomaten"],
  [/\bTOM\.?\s*MARK\b/gi, "Tomatenmark"],
  [/\bCH\.?\s*TOM(?:AT)?\.?\b|\bRISPENTOM\.?\b/gi, "Tomaten"],
  [/\bHAFERDR\.?\b|\bHAFER\s*DR\.?\b/gi, "Haferdrink"],
  [/\bSOJADR\.?\b/gi, "Sojadrink"],
  [/\bMANDELDR\.?\b/gi, "Mandeldrink"],
  [/\bH-?MILCH\b/gi, "H-Milch"],
  [/\bFRISCHM\.?\b/gi, "Frischmilch"],
  [/\bJOGH\.?\b|\bNAT\.?\s*JOGH\.?\b/gi, "Joghurt"],
  [/\bMOZZAR\.?\b|\bMOZZ\.?\b/gi, "Mozzarella"],
  [/\bCR[EÈ]ME\s*FR\.?\b/gi, "Cr\xE8me fra\xEEche"],
  [/\bSCHLAGS\.?\b/gi, "Schlagsahne"],
  [/\bFRISCHK\.?\b/gi, "Frischk\xE4se"],
  [/\bGOUDA\s*J\.?\b/gi, "Gouda jung"],
  [/\bEMMENT\.?\b/gi, "Emmentaler"],
  [/\bPARMES\.?\b/gi, "Parmesan"],
  [/\bRÄUCH\.?\s*LACHS\b|\bRAUCHL\.?\b/gi, "R\xE4ucherlachs"],
  [/\bHÄHN\.?\s*BR(?:UST)?\.?\b/gi, "H\xE4hnchenbrustfilet"],
  [/\bSCHWEINEFIL\.?\b/gi, "Schweinefilet"],
  [/\bRINDERH\.?\b|\bRIND\.?\s*HACK\.?\b/gi, "Rinderhackfleisch"],
  [/\bGEM\.?\s*HACK\.?\b/gi, "Gemischtes Hackfleisch"],
  [/\bSPAGH\.?\b/gi, "Spaghetti"],
  [/\bPENNE\s*RIG\.?\b/gi, "Penne Rigate"],
  [/\bBASMAT(?:I)?\.?\s*R\.?\b/gi, "Basmatireis"],
  [/\bJASMINR\.?\b/gi, "Jasminreis"],
  [/\bSONNENBL\.?\s*[ÖO]L\b/gi, "Sonnenblumen\xF6l"],
  [/\bOLIVEN[ÖO]L\b/gi, "Oliven\xF6l"],
  [/\bRAPS[ÖO]L\b/gi, "Raps\xF6l"],
  [/\bKART\.?\b/gi, "Kartoffeln"],
  [/\bZWIEB\.?\b/gi, "Zwiebeln"],
  [/\bKNOBL\.?\b/gi, "Knoblauch"],
  [/\bSALATG\.?\b|\bGURKE\s*SCHL\.?\b/gi, "Salatgurke"],
  [/\bPAPRIKA\s*M\.?\b/gi, "Paprika Mix"],
  [/\bKAROTT\.?\b|\bMÖHR\.?\b/gi, "Karotten"],
  [/\bCHAMP\.?\b/gi, "Champignons"],
  [/\bBROKK\.?\b/gi, "Brokkoli"],
  [/\bAVOC\.?\b/gi, "Avocado"],
  [/\bBANAN\.?\b/gi, "Bananen"],
  [/\bÄPF\.?\b|\bAPFEL\s*TAF\.?\b/gi, "\xC4pfel"],
  [/\bZITR\.?\b/gi, "Zitronen"],
  [/\bVOLLK\.?\s*BROT\b/gi, "Vollkornbrot"],
  [/\bTOASTBR\.?\b/gi, "Toastbrot"],
  [/\bHAFERFL\.?\b/gi, "Haferflocken"],
  [/\bKOKOSM\.?\b/gi, "Kokosmilch"],
  [/\bKIDNEYB\.?\b/gi, "Kidneybohnen"],
  [/\bKICHERERBS\.?\b/gi, "Kichererbsen"],
  [/\bERDNUSSM\.?\b/gi, "Erdnussmus"],
  [/\bSCHOKOL\.?\b|\bSCHOK\.?\b/gi, "Schokolade"],
  [/\bMINERALW\.?\b/gi, "Mineralwasser"],
  [/\bAPFELSCH\.?\b/gi, "Apfelschorle"],
  [/\bORANGENS\.?\b/gi, "Orangensaft"],
  [/\bTOIL\.?\s*PAP\.?\b/gi, "Toilettenpapier"],
  [/\bKÜCHENR\.?\b/gi, "K\xFCchenrolle"],
  [/\bSPÜLM\.?\b/gi, "Sp\xFClmittel"],
  [/\bGESCHIRRT\.?\b/gi, "Geschirrsp\xFCltabs"],
  [/\bRONANASALAT\b/gi, "Romanasalat"],
  [/\bROMANASALAT\b/gi, "Romanasalat"],
  [/\bKAFFED?RINK\b/gi, "Kaffeedrink"],
  [/\bCAPUC\.?\b/gi, "Cappuccino"],
  [/\bGR[I1][EF8][S5]{1,2}P\.?\s*M\.?(?=\s|$)/gi, "Grie\xDFpudding mit"],
  [/\bGR[I1][EF8][S5]{1,2}P\.?(?=\s|$)/gi, "Grie\xDFpudding"],
  [/\bGR[I1][EF8][S5]{1,2}PUDDING\b/gi, "Grie\xDFpudding"],
  [/\bG?L[UÜ]E?HW[UÜ]E?RMCHEN\b/gi, "Gl\xFChw\xFCrmchen"],
  // Common German thermal OCR typos (T->1, I->T, W->N/M, O->0, clipped "Bio" -> "BI")
  [/\b(?!weizenmehl\b)[WNMH]E[IT1]ZE[NM]MEHL\b/gi, "WEIZENMEHL"],
  [/\b(WEIZENMEHL|ROGGENMEHL|DINKELMEHL)\s+[1TI](405|55[0O]|630|050|150|370)\b/gi, "$1 T$2"],
  [/\b(WEIZENMEHL|ROGGENMEHL|DINKELMEHL)\s+T55O\b/gi, "$1 T550"],
  [/\b([A-ZÄÖÜa-zäöüß]{4,})\s+(?:BI|B10|B1O|BI0)$/gi, "$1 BIO"]
];
var PAYMENT_SLIP_MARKER_RE = /(kunden?[-\s]*beleg|kunde[-\s]*billeg|zahlungsbeleg|ec[-\s]*cash|gi?ro\s*card|kontaktlos|contactless|(?:debit\s+)?(?:m|n|rn)?aster\s*card|stercard|zahlung\s+erfolgt|autorisierung|vu[-\s]*n(?:umme)?r\.?|terminal[-\s]*id|a\.?i\.?d\.?\s*:)/i;
var HEADER_SKIP_RE = /^(?:kasse\b|kassierer|bediener|filiale\b|markt\s*\d|tel\.?|telefon|fax|www\.|http|steuernr|ust[-\s]*id|uid\b|datum\b|uhrzeit\b|bon[-\s]*nr|beleg[-\s]*nr|trace[-\s]*nr|vu[-\s]*nr|pos[-\s]*info|as[-\s]*zeit|as[-\s]*proc|capt\.?-\s*ref|tse\b|signatur|seriennr|transaktion|vielen\s+dank|danke\s+für|öffnungszeiten|mo[-\s]*sa|gmbh|ohg|kg\b|ag\b|str\.|straße|platz\b|plz\b|eur\b|bezahlung\b|approved\b|zahlung\s+erfolgt|\d{5}\s+[a-zäöüß])/i;
var TOTAL_LINE_RE = /\b(?:summe|su[mn]{1,2}e|gesamtbetrag|gesamt|zu\s+zahlen|endbetrag|rechnungsbetrag|total|bar\s+eur|ec[-\s]*zahlung|kartenzahlung|betrag\s+eur)(?:eur|\b)/i;
var CORRUPTED_TOTAL_NAME_RE = /^(?:se|su|sum|summ|summe|sme|sume|er|ur|ir|eu|ejr|flr|eur|br|bra|brt|bru|betr|ges|gesa|bar|net|mw|mwst|ust|st|steu|[abce]\s*=)\s*(?:\d\s*)?(?:er|eur)?$/i;
var FOOTER_STOP_RE = /\b(?:su[mn]{1,2}e|gesamtbetrag|zu\s+zahlen|endbetrag|rechnungsbetrag|bar\s+eur|betrag\s+eur|geg\.?\s*(?:bar|mastercard|visa|karte|ec|girocard|debit|kredit|credit|maestro|apple|google|pay)|kunden?[-\s]*beleg|kunde[-\s]*billeg|zahlungsbeleg|ec[-\s]*beleg|ec[-\s]*zahlung|kartenzahlung|bezahlung\b|zahlung\s+erfolgt|approved\b|debit\s+mastercard|contactless|steuer\s*%|tse[-\s]*(?:signatur|nr|transaktion)|tr(?:ace)?[-\s]*nr)\b|(?:m|n|rn)?aster\s*card|stercard|gi?ro\s*card/i;
function isTaxBreakdownLine(line) {
  const s = (line || "").trim();
  if (!s) return false;
  if (/(?:^|\s)(?:[abceABCE8]|[abceABCE]\s*=)\s*(?:7|19|0|5|16)(?:[.,]0)?\s*%(?=\s|$|\d)/.test(s)) {
    return true;
  }
  if (/\b(?:7|19)(?:[.,]0)?\s*%(?=\s|$|\d)/.test(s)) {
    const decimalCount = (s.match(/\d{1,4}[.,]\d{1,2}/g) || []).length;
    if (decimalCount >= 1 || /\b(?:mwst|ust|steuer|netto|brutto|bra|gesamt|we\b|b\s*=|a\s*=)\b/i.test(s)) {
      return true;
    }
  }
  return false;
}
var TAX_OR_CHANGE_RE = /\b(?:zwischensumme|mwst|ust\b|steuer|netto|brutto|rückgeld|wechselgeld|geg\.?\s*(?:bar|mastercard|visa|karte|ec|girocard|debit|kredit|credit|maestro|apple|google|pay)|gegeben|mastercard|visa\b|debit\s+card|debit\s+mastercard|contactless|zahlung\s+erfolgt|approved\b|trace[-\s]*nr|vu[-\s]*nr|pos[-\s]*info|as[-\s]*zeit|as[-\s]*proc|capt\.?-\s*ref|b\s*=\s*\d|eur\s*=\s*|punkte|payback|deutschlandcard|edeka\s*genuss|bonus|rabattaktion)\b|(?:m|n|rn)?aster\s*card|stercard|gi?ro\s*card|maestro/i;
var EXCLUDED_DEPOSIT_OR_FEE_RE = /\b(?:pfand|leergut|einwegpfand|mehrwegpfand|pfandrückgabe|pfandbon|tragetasche|papiertüte|papiertasche|einkaufstasche|beutel|kühlbox|rabatt|sofortrabatt|coupon|gutschein|preisnachlass|storno|preiskorrektur|mitarbeiter[-\s]*rabatt)\b/i;
var NON_FOOD_EXCLUDE_RE = NON_FOOD_RECEIPT_EXCLUDE_RE;
function parseGermanNumber(raw) {
  const cleaned = raw.replace(/\s+/g, "").replace(",", ".");
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}
function expandReceiptAbbreviations(rawName) {
  let name = rawName.replace(/\s+[AB12*]$/i, "").replace(/\s{2,}/g, " ").replace(/^[•·\-_*]+\s*/, "").trim();
  for (const [pattern, replacement] of ABBREVIATION_RULES) {
    name = name.replace(pattern, replacement);
  }
  return sanitizeProductName(name) || name.replace(/\s{2,}/g, " ").trim();
}
function extractPackAndAmount(name) {
  const match = name.match(
    /\b(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|stk\.?|st\.?|stück|pack|beutel|dose|glas)\b|\b(2|3|4|5|6|8|10|12|15|16|18|20|24|30|40|50|60|100)er\b/i
  );
  if (!match) {
    return { cleanName: name, amount: "1 Stk." };
  }
  if (match[3]) {
    return { cleanName: name, amount: `${match[3]}er` };
  }
  const unitRaw = match[2].toLowerCase().replace(".", "");
  const unit = unitRaw === "st" || unitRaw === "stk" || unitRaw === "st\xFCck" ? "Stk." : unitRaw === "kg" ? "kg" : unitRaw === "g" ? "g" : unitRaw === "ml" ? "ml" : unitRaw === "l" ? "l" : unitRaw;
  return {
    cleanName: name,
    amount: `${match[1]} ${unit}`
  };
}
function classifyReceiptItemCategory(name) {
  const clean = sanitizeProductName(name) || name;
  const { category, shelfLifeDays } = inferInventoryCategory(clean);
  return { category, shelfLifeDays };
}
function parseQtyMultiplierLine(line) {
  const countMatch = line.match(/^\s*(\d{1,3})\s*(?:stk\.?|st\.?|x|\*)\s*(?:x|\*)?\s*(\d{1,4}[.,]\d{2})\b/i);
  if (countMatch) {
    const qty = Number.parseInt(countMatch[1], 10);
    const unitPrice = parseGermanNumber(countMatch[2]);
    if (qty >= 1 && qty <= 99) {
      return {
        quantity: qty,
        unitPrice,
        expectedTotalEur: Math.round(qty * unitPrice * 100) / 100
      };
    }
  }
  const weightMatch = line.match(
    /^\s*(\d{1,3}[.,]\d{2,3})\s*(kg|g)\s*[x*]\s*(\d{1,4}[.,]\d{2})/i
  );
  if (weightMatch) {
    const weightVal = parseGermanNumber(weightMatch[1]);
    const unit = weightMatch[2].toLowerCase();
    const unitPrice = parseGermanNumber(weightMatch[3]);
    const kgFactor = unit === "g" ? weightVal / 1e3 : weightVal;
    return {
      quantity: 1,
      unitPrice,
      expectedTotalEur: Math.round(kgFactor * unitPrice * 100) / 100,
      amountHint: `${weightMatch[1]} ${unit}`
    };
  }
  return null;
}
function extractTrailingPriceLine(line) {
  const stripped = (line || "").replace(/[\s|_~;:'"`·\])]+$/, "").trim();
  const withoutCurr = stripped.replace(/\s*(?:€|eur|euro)\s*$/i, "");
  const hadCurrency = withoutCurr !== stripped;
  const withoutTax = withoutCurr.replace(/(?:[\s|_]+[AB1248*#]{1,2}|(?<=\d)[AB12*]{1,2})\s*$/i, "");
  const hadLetterTax = /(?:[\s|_]+|(?<=\d))[AB*]{1,2}\s*$/i.test(withoutCurr);
  const hadTaxOrCurrency = hadCurrency || withoutTax !== withoutCurr;
  const cleaned = withoutTax.replace(/\s*(?:€|eur|euro)\s*$/i, "").trim();
  let itemText = "";
  let priceEur = 0;
  const match = cleaned.match(/^(.+?)\s+(-?\d{1,4}\s*[.,]\s*\d{2})\s*$/);
  if (match) {
    itemText = match[1].trim();
    priceEur = parseGermanNumber(match[2].replace(/\s+/g, ""));
  } else if (hadTaxOrCurrency) {
    const shortMatch = cleaned.match(/^(.+?)\s+(-?\d{1,4}\s*[.,]\s*\d)\s*$/);
    if (shortMatch) {
      itemText = shortMatch[1].trim();
      priceEur = parseGermanNumber(shortMatch[2].replace(/\s+/g, ""));
    } else if (hadCurrency || hadLetterTax) {
      const centsMatch = cleaned.match(/^(.+?)\s+(\d{3,4})\s*$/);
      if (centsMatch) {
        const implied = Math.round(Number.parseInt(centsMatch[2], 10)) / 100;
        if (implied >= 0.1 && implied <= 49.99) {
          itemText = centsMatch[1].trim();
          priceEur = implied;
        }
      }
    }
  }
  if (!itemText || itemText.length < 2) return null;
  let inlineQty;
  const leadQty = itemText.match(/^(\d{1,2})\s*[x*]\s+(.+)$/i);
  if (leadQty) {
    inlineQty = Number.parseInt(leadQty[1], 10);
    itemText = leadQty[2].trim();
  }
  const inlineUnitPriceQty = itemText.match(/^(.+?)\s+\d{1,4}[.,]\d{2}\s*(?:€|eur|euro)?\s*[x×*]\s*(\d{1,2})\s*$/i);
  if (inlineUnitPriceQty) {
    itemText = inlineUnitPriceQty[1].trim();
    inlineQty = inlineQty ?? Number.parseInt(inlineUnitPriceQty[2], 10);
  }
  itemText = sanitizeProductName(itemText) || itemText;
  return { itemText, priceEur, inlineQty };
}
function extractFusedTrailingMultiplier(line) {
  const m = (line || "").match(
    /^(.+?)\s+(\d{1,2})\s*(?:stk\.?|st\.?|stück)?\s*[x×*]\s*(\d{1,4}[.,]\d{2})\s*(?:€|eur|euro)?\s*$/i
  );
  if (!m) return null;
  const itemText = sanitizeProductName(m[1].trim()) || m[1].trim();
  const quantity = Number.parseInt(m[2], 10);
  const unitPrice = parseGermanNumber(m[3]);
  if (itemText.length < 2 || quantity < 2 || quantity > 99 || unitPrice <= 0) return null;
  return {
    itemText,
    quantity,
    unitPrice,
    expectedTotalEur: Math.round(quantity * unitPrice * 100) / 100
  };
}
var IMPOSSIBLE_ONSET_RE = /^(?:fc|fn|fp|fq|ft|fz|gb|gd|gf|gj|gk|gm|gp|gq|gt|gv|gz|hb|hc|hd|hf|hg|hj|hk|hl|hm|hn|hp|hq|hr|hs|ht|hv|hw|hz|jb|jc|jd|jf|jg|jh|jk|jl|jm|jn|jp|jq|jr|js|jt|jv|jw|jx|jy|jz|kb|kc|kd|kf|kg|kh|kj|km|kp|kq|ks|kt|kv|kw|kz|lb|lc|ld|lf|lg|lk|lm|ln|lp|lq|lr|ls|lt|lv|lz|mb|md|mf|mg|mh|mj|mk|ml|mn|mp|mq|mr|ms|mt|mv|mz|nb|nc|nd|nf|ng|nh|nj|nk|nl|nm|np|nq|nr|ns|nt|nv|nz|pb|pc|pd|pg|pj|pk|pm|pn|pq|pt|pv|pw|pz|qb|qc|qd|qe|qf|qg|qh|qi|qj|qk|ql|qm|qn|qo|qp|qr|qs|qt|qv|qw|qx|qy|qz|rb|rc|rd|rf|rg|rj|rk|rl|rm|rn|rp|rq|rs|rt|rv|rz|tb|tc|td|tf|tg|tj|tk|tl|tm|tn|tp|tq|tv|tz|vb|vc|vd|vf|vg|vh|vj|vk|vl|vm|vn|vp|vq|vr|vs|vt|vw|vz|xb|xc|xd|xf|xg|xh|xj|xk|xl|xm|xn|xp|xq|xr|xs|xt|xv|xw|xz|zb|zc|zd|zf|zg|zh|zj|zk|zl|zm|zn|zp|zq|zr|zs|zt|zv|zx)/i;
var GARBLED_CLUSTER_RE = /(?:ehnl|ihnl|uhnl|yhnl|eeori|fcy|q[bcdfghjklmnpqrstvwxz]|j[bcdfghjklmnpqrstvwxz]|x[qzx]|[bcdfghjklmnpqrstvwxzß]{5,}|(.)\1\1)/i;
var KNOWN_DIGIT_WORDS_RE = /^(?:\d+(?:er|fach|g|kg|ml|l|%)?|3d|h2o|7up)$/i;
var KNOWN_REAL_SHORT_FOOD_RE = /^(?:ei|öl|tee|eis|mus|ses|rum|gin|jam)$/i;
var ALLOWED_SHORT_LABEL_TOKEN_RE = /^(?:in|im|an|am|zu|of|de|la|le|el|du|et|mit|und|von|aus|für|per|bio|ei|öl|dr|st|nr|pf|ok|kg|mg|ml|cl|dl|gr|xl|xs|tk|bbq|m|l|s|g)$/i;
function isLikelyGarbledOcrName(rawName) {
  const name = (rawName || "").trim();
  if (isTaxBreakdownLine(name) || CORRUPTED_TOTAL_NAME_RE.test(name) || PAYMENT_SLIP_MARKER_RE.test(name) || TAX_OR_CHANGE_RE.test(name)) {
    return true;
  }
  if (/\b(?:7|19)(?:[.,]0)?\s*%\s*\d/.test(name)) return true;
  const lettersOnly = name.replace(/[^a-zA-ZäöüßÄÖÜ]/g, "");
  if (lettersOnly.length < 2) return true;
  if (lettersOnly.length <= 2 && !KNOWN_REAL_SHORT_FOOD_RE.test(name)) return true;
  const tokens = name.split(/[\s/]+/).filter(Boolean);
  let garbledTokens = 0;
  let contentTokens = 0;
  let shortNoiseTokens = 0;
  for (const rawTok of tokens) {
    const tok = rawTok.replace(/^[^a-zA-ZäöüßÄÖÜ0-9]+|[^a-zA-ZäöüßÄÖÜ0-9]+$/g, "");
    if (!tok || /^\d+(?:[.,]\d+)?%?$/.test(tok)) continue;
    if (KNOWN_DIGIT_WORDS_RE.test(tok)) continue;
    contentTokens += 1;
    if (/[a-zA-ZäöüßÄÖÜ]\d+[a-zA-ZäöüßÄÖÜ]|\d+[a-zA-ZäöüßÄÖÜ]{3,}|[a-zA-ZäöüßÄÖÜ]{2,}\.\d+/.test(tok)) {
      garbledTokens += 1;
      continue;
    }
    if (/^[a-zA-Z]-[a-zA-Z]{5,}$/.test(tok) && !/^(?:h-milch|k-classic|e-center|u-brot|t-shirt)$/i.test(tok)) {
      if (GARBLED_CLUSTER_RE.test(tok.slice(2)) || IMPOSSIBLE_ONSET_RE.test(tok.slice(2))) {
        garbledTokens += 1;
        continue;
      }
    }
    if (/[a-zäöüß]{2,}-[a-z]$/i.test(tok)) {
      garbledTokens += 1;
      continue;
    }
    const alphaSource = /^[a-zA-Z]-[a-zA-ZäöüßÄÖÜ]{3,}$/.test(tok) && !/^(?:h-milch|k-classic|e-center|u-brot|t-shirt)$/i.test(tok) ? tok : tok.includes("-") && /^[a-zA-Z]-/i.test(tok) ? tok.slice(2) : tok;
    const alphaTok = alphaSource.replace(/[^a-zA-ZäöüßÄÖÜ]/g, "");
    if (alphaTok.length >= 4 && !/[aeiouyäöü]/i.test(alphaTok) && !/^(?:gmbh|mwst|inkl|exkl|brt)$/i.test(alphaTok)) {
      garbledTokens += 1;
      continue;
    }
    const simplified = alphaTok.toLowerCase().replace(/tsch|sch|chs|ck|tz|ph|th|qu/g, "x");
    if (IMPOSSIBLE_ONSET_RE.test(alphaTok) || GARBLED_CLUSTER_RE.test(alphaTok) || /[bcdfghjklmnpqrstvwxzß]{4,}/.test(simplified)) {
      if (IMPOSSIBLE_ONSET_RE.test(alphaTok) || GARBLED_CLUSTER_RE.test(alphaTok)) {
        garbledTokens += 1;
        continue;
      }
      if (!/[nrldmftgkbp][flbrplkrgrtrdrzwnvhs]/.test(simplified)) {
        garbledTokens += 1;
        continue;
      }
    }
    if (/^[a-zA-ZäöüßÄÖÜ]{1,2}$/.test(tok) && !ALLOWED_SHORT_LABEL_TOKEN_RE.test(tok)) {
      shortNoiseTokens += 1;
    }
  }
  if (contentTokens === 0) return true;
  if (contentTokens >= 3 && shortNoiseTokens >= 3 && shortNoiseTokens / contentTokens >= 0.5) {
    return true;
  }
  return garbledTokens > 0;
}
function isSuspiciousReceiptPrice(priceEur, allPrices, printedTotalEur) {
  if (!Number.isFinite(priceEur) || priceEur <= 0 || priceEur > 250) return true;
  const isRoundInt = priceEur >= 15 && Math.abs(priceEur - Math.round(priceEur)) < 1e-3;
  if (isRoundInt && allPrices.length >= 2) {
    const sorted = [...allPrices].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] || 0;
    if (median > 0 && median < 6 && priceEur >= 20) return true;
  }
  if (printedTotalEur !== null && printedTotalEur > 0 && priceEur > printedTotalEur + 0.05) {
    return true;
  }
  return false;
}
function extractReceiptDateIso(rawText) {
  const text = rawText || "";
  const matchWithLabel = text.match(/datum\s*:?\s*(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(20\d{2})/i);
  const matchAny = matchWithLabel || text.match(/\b(\d{1,2})\.(\d{1,2})\.(20\d{2})\b/);
  if (!matchAny) return void 0;
  const day = Number.parseInt(matchAny[1], 10);
  const month = Number.parseInt(matchAny[2], 10);
  const year = Number.parseInt(matchAny[3], 10);
  if (year < 2020 || year > 2035 || month < 1 || month > 12 || day < 1 || day > 31) {
    return void 0;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
function pickCleanMerchantHeaderLine(lines) {
  for (const raw of lines.slice(0, 6)) {
    const line = raw.replace(/\s+/g, " ").replace(/^[|!\\/[\](){}*·•\-:,;]\s*/, "").replace(/\s*[/\\|*_.,:;]+$/, "").replace(/^[a-zA-Z]\s+(?=[A-ZÄÖÜ][a-zäöüß]{2,})/, "").trim();
    if (line.length < 3 || line.length > 48) continue;
    if (/^[\d\s.,:/-]+$/.test(line)) continue;
    if (HEADER_SKIP_RE.test(line) || TOTAL_LINE_RE.test(line) || TAX_OR_CHANGE_RE.test(line) || PAYMENT_SLIP_MARKER_RE.test(line) || isTaxBreakdownLine(line)) {
      continue;
    }
    if (/\b(?:str\.?|straße|strasse|allee|gasse|weg|platz|ring)\s*\d/i.test(line)) continue;
    if (/\b(?:uid|ust[-\s]*id|steuernr|de\d{9}|\d{5}\s+[a-zäöüß])/i.test(line)) continue;
    if (/\b\d{1,3}[.,]\d{2}\s*(?:€|eur|[ab])?\s*$/i.test(line)) continue;
    if (isLikelyGarbledOcrName(line)) continue;
    const sanitized = sanitizeReceiptStoreLabel(line, "", []);
    if (!sanitized || sanitized === "Unbekannter Markt") continue;
    return sanitized;
  }
  return "";
}
function parseGermanReceiptText(rawText, opts) {
  const rawLines = (rawText || "").replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const engine = opts?.engine ?? "deterministic_text";
  const fullJoined = rawLines.join(" ");
  const receiptDateIso = extractReceiptDateIso(rawText);
  const knownStoreFromHeader = sanitizeReceiptStoreLabel(
    rawLines.slice(0, 6).join(" "),
    "",
    []
  );
  let detectedStore = "Unbekannter Markt";
  const headerSliceKnownCheck = /\b(?:edeka|rewe|aldi|lidl|penny|kaufland|netto\s*(?:marken[-\s]*discount|city|markt)|dm|rossmann|müller|mueller|hit|norma|globus|tegut|famila|denn'?s|alnatura|go[\s_-]*asia|mix[\s_-]*markt|marktkauf|e\s*[-\s]?center)\b/i;
  if (headerSliceKnownCheck.test(rawLines.slice(0, 8).join(" "))) {
    detectedStore = knownStoreFromHeader;
  } else if (headerSliceKnownCheck.test(fullJoined)) {
    detectedStore = sanitizeReceiptStoreLabel(fullJoined, "", []);
  } else {
    const cleanMerchant = pickCleanMerchantHeaderLine(rawLines);
    detectedStore = cleanMerchant ? sanitizeReceiptStoreLabel(cleanMerchant, opts?.hintStore || "", []) : sanitizeReceiptStoreLabel("", opts?.hintStore || "", []);
  }
  const STRICT_PAYMENT_SLIP_RE = /(kunden?[-\s]*beleg|zahlungsbeleg|ec[-\s]*cash|girocard|autorisierung|vu[-\s]*n(?:umme)?r\.?|terminal[-\s]*id|a\.?i\.?d\.?\s*:)/i;
  let printedTotalEur = null;
  let paymentSlipSignalCount = 0;
  for (const line of rawLines) {
    if (STRICT_PAYMENT_SLIP_RE.test(line)) {
      paymentSlipSignalCount += 1;
    }
    if (TOTAL_LINE_RE.test(line)) {
      const allMatches = Array.from(line.matchAll(/(\d{1,4}\s*[.,]\s*\d{1,2})/g));
      const m = allMatches.length > 0 ? allMatches[allMatches.length - 1] : null;
      if (m) {
        const val = parseGermanNumber(m[1].replace(/\s+/g, ""));
        if (val > 0 && (printedTotalEur === null || /\b(?:summe|zu\s+zahlen|gesamtbetrag)/i.test(line))) {
          printedTotalEur = val;
        }
      }
    }
  }
  const items = [];
  const excludedReasons = /* @__PURE__ */ new Set();
  let pendingQty = null;
  let pendingNameWithoutPrice = "";
  let inFooterSection = false;
  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i];
    if (line.length < 2) continue;
    const isSubtotalLine = /\bzwischensumme\b/i.test(line);
    if (!isSubtotalLine && items.length >= 1 && FOOTER_STOP_RE.test(line)) {
      inFooterSection = true;
      pendingQty = null;
      pendingNameWithoutPrice = "";
      continue;
    }
    if (inFooterSection) {
      continue;
    }
    if (TOTAL_LINE_RE.test(line) || TAX_OR_CHANGE_RE.test(line) || PAYMENT_SLIP_MARKER_RE.test(line) || isTaxBreakdownLine(line)) {
      if (printedTotalEur === null && (PAYMENT_SLIP_MARKER_RE.test(line) || /(?:m|n|rn)?aster\s*card|stercard|gi?ro\s*card/i.test(line))) {
        const payNums = Array.from(line.matchAll(/(\d{1,4}\s*[.,]\s*\d{2})/g));
        if (payNums.length > 0) {
          const val = parseGermanNumber(payNums[payNums.length - 1][1].replace(/\s+/g, ""));
          if (val > 0 && val <= 500) printedTotalEur = val;
        }
      }
      pendingQty = null;
      pendingNameWithoutPrice = "";
      continue;
    }
    const qtySpec = parseQtyMultiplierLine(line);
    if (qtySpec) {
      const prev = items.length > 0 ? items[items.length - 1] : null;
      const matchesPrevTotal = prev !== null && prev.quantity === 1 && qtySpec.expectedTotalEur !== void 0 && Math.abs(prev.priceEur - qtySpec.expectedTotalEur) <= 0.04;
      if (prev && matchesPrevTotal) {
        prev.quantity = qtySpec.quantity;
        if (qtySpec.amountHint && prev.amount === "1 Stk.") {
          prev.amount = sanitizeAmountLabel(qtySpec.amountHint, prev.name) || prev.amount;
        }
      } else {
        pendingQty = qtySpec;
      }
      continue;
    }
    const fusedMult = extractFusedTrailingMultiplier(line);
    if (fusedMult) {
      const prev = items.length > 0 ? items[items.length - 1] : null;
      const matchesPrevTotal = prev !== null && prev.quantity === 1 && Math.abs(prev.priceEur - fusedMult.expectedTotalEur) <= 0.04;
      if (prev && matchesPrevTotal) {
        prev.quantity = fusedMult.quantity;
        pendingNameWithoutPrice = fusedMult.itemText;
        pendingQty = null;
        continue;
      }
    }
    let trailing = extractTrailingPriceLine(line);
    if (!trailing && pendingNameWithoutPrice) {
      const standalonePriceOnly = /^-?\d{1,4}\s*[.,]\s*\d{1,2}(?:\s*(?:€|eur|euro|[AB1248*#]{1,2}))?\s*$/i.test(line) || /^\d{3,4}\s*(?:€|eur|euro|[AB*]{1,2})\s*$/i.test(line);
      if (standalonePriceOnly) {
        trailing = extractTrailingPriceLine(`${pendingNameWithoutPrice} ${line}`);
      }
    }
    if (!trailing) {
      if (!HEADER_SKIP_RE.test(line) && !/^[-=*_.]{3,}$/.test(line) && line.length >= 3 && line.length <= 48) {
        pendingNameWithoutPrice = line;
      }
      continue;
    }
    let rawName = trailing.itemText;
    if (/^\d+(?:[.,]\d+)?\s*(?:kg|g|stk\.?|st\.?)?\s*[x*]/i.test(rawName) && pendingNameWithoutPrice) {
      const qtyInner = parseQtyMultiplierLine(rawName);
      if (qtyInner) pendingQty = qtyInner;
      rawName = pendingNameWithoutPrice;
    }
    pendingNameWithoutPrice = "";
    const priceEur = trailing.priceEur;
    if (Math.abs(priceEur) > 500 || priceEur === 0) {
      pendingQty = null;
      continue;
    }
    if (priceEur < 0 || EXCLUDED_DEPOSIT_OR_FEE_RE.test(rawName)) {
      if (/pfand|leergut/i.test(rawName)) excludedReasons.add("Pfand/Leergut");
      else if (/tasche|tüte|beutel/i.test(rawName)) excludedReasons.add("Tragetaschen");
      else if (priceEur < 0 || /rabatt|coupon|nachlass|storno/i.test(rawName)) excludedReasons.add("Rabatt/Storno");
      pendingQty = null;
      continue;
    }
    if (HEADER_SKIP_RE.test(rawName) || /^[-=*_.]{2,}$/.test(rawName) || /^\d{4,}$/.test(rawName)) {
      pendingQty = null;
      continue;
    }
    if (CORRUPTED_TOTAL_NAME_RE.test(rawName.trim())) {
      if (printedTotalEur === null && priceEur > 0) {
        printedTotalEur = priceEur;
      }
      pendingQty = null;
      continue;
    }
    const expanded = expandReceiptAbbreviations(rawName);
    if (expanded.length < 2 || /^\d+[.,]?\d*$/.test(expanded) || CORRUPTED_TOTAL_NAME_RE.test(expanded.trim())) {
      pendingQty = null;
      continue;
    }
    const expandedLetters = expanded.replace(/[^a-zA-ZäöüßÄÖÜ]/g, "");
    if (expandedLetters.length === 2 && !KNOWN_REAL_SHORT_FOOD_RE.test(expanded.trim())) {
      if (printedTotalEur === null && priceEur > 0 && /^(?:er|ur|ir|eu|br|se|su|ar|tr|mw|st)$/i.test(expandedLetters)) {
        printedTotalEur = priceEur;
      }
      pendingQty = null;
      continue;
    }
    if (NON_FOOD_EXCLUDE_RE.test(expanded)) {
      excludedReasons.add("Non-Food/Drogerie");
      pendingQty = null;
      continue;
    }
    const { cleanName, amount } = extractPackAndAmount(expanded);
    const { category, shelfLifeDays } = classifyReceiptItemCategory(cleanName);
    const quantity = trailing.inlineQty ?? pendingQty?.quantity ?? 1;
    const effectiveAmount = sanitizeAmountLabel(pendingQty?.amountHint || amount, cleanName) || "1 Stk.";
    pendingQty = null;
    items.push({
      name: cleanName,
      quantity,
      amount: effectiveAmount,
      category,
      shelfLifeDays,
      priceEur
    });
  }
  const storeAfterItems = sanitizeReceiptStoreLabel(
    detectedStore === "Unbekannter Markt" ? "" : detectedStore,
    opts?.hintStore || "",
    items
  );
  const store = storeAfterItems || "Unbekannter Markt";
  let cookingTotalEur = 0;
  let snacksTotalEur = 0;
  let otherFoodTotalEur = 0;
  for (const it of items) {
    if (it.category === "Snacks & S\xFC\xDFes" || it.category === "Getr\xE4nke") {
      snacksTotalEur += it.priceEur;
    } else if (it.category === "Backwaren & Sonstiges") {
      otherFoodTotalEur += it.priceEur;
    } else {
      cookingTotalEur += it.priceEur;
    }
  }
  cookingTotalEur = Math.round(cookingTotalEur * 100) / 100;
  snacksTotalEur = Math.round(snacksTotalEur * 100) / 100;
  otherFoodTotalEur = Math.round(otherFoodTotalEur * 100) / 100;
  const parsedItemsTotalEur = Math.round((cookingTotalEur + snacksTotalEur + otherFoodTotalEur) * 100) / 100;
  const hasReceiptTaxTable = /\b(?:mwst|ust\b|ust[-\s]*id|uid[-\s]*nr\.?|steuernr|mehrwertsteuer|zwischensumme|brutto|netto|tse[-\s]*(?:transaktion|signatur|serien)|pfand)\b/i.test(
    fullJoined
  );
  const hasTseBase64Signature = /[A-Za-z0-9+/]{24,}/.test(fullJoined);
  const standalonePriceLines = rawLines.filter((ln) => /(?:^|\s)\d{1,3}[.,]\d{2}(?:\s*(?:€|eur|[ab12*]))?\s*$/i.test(ln)).length;
  const isPaymentSlipOnly = items.length === 0 && paymentSlipSignalCount >= 1 && (rawText || "").length <= 850 && rawLines.length <= 22 && !hasReceiptTaxTable && !hasTseBase64Signature && standalonePriceLines < 2 && excludedReasons.size === 0;
  const candidateContentLines = rawLines.filter(
    (ln) => ln.length >= 3 && !TOTAL_LINE_RE.test(ln) && !TAX_OR_CHANGE_RE.test(ln) && !PAYMENT_SLIP_MARKER_RE.test(ln) && !HEADER_SKIP_RE.test(ln) && !/^[-=*_.]{3,}$/.test(ln)
  ).length;
  const allItemPrices = items.map((it) => it.priceEur);
  const garbledItemCount = items.filter((it) => isLikelyGarbledOcrName(it.name)).length;
  const suspiciousPriceCount = items.filter(
    (it) => isSuspiciousReceiptPrice(it.priceEur, allItemPrices, printedTotalEur)
  ).length;
  const qualityCompromised = items.length > 0 && garbledItemCount / items.length >= 0.34 || suspiciousPriceCount > 0;
  let confidence = "low";
  if (qualityCompromised) {
    confidence = "low";
  } else if (items.length >= 2) {
    const sparseAgainstBody = items.length <= 2 && candidateContentLines >= 8;
    const reasonablyDense = items.length >= 3 || candidateContentLines <= items.length * 2 + 3;
    if (sparseAgainstBody) {
      confidence = "low";
    } else if (printedTotalEur !== null && printedTotalEur > 0) {
      const diff = Math.abs(printedTotalEur - parsedItemsTotalEur);
      if (diff <= Math.max(0.1, printedTotalEur * 0.03) && garbledItemCount === 0) {
        confidence = "high";
      } else if (diff <= Math.max(1, printedTotalEur * 0.15) && garbledItemCount === 0) {
        confidence = "medium";
      } else {
        confidence = "low";
      }
    } else if (items.length >= 3 && reasonablyDense && garbledItemCount === 0) {
      confidence = "high";
    } else {
      confidence = "medium";
    }
  } else if (items.length === 1) {
    if (printedTotalEur !== null && printedTotalEur > 0 && Math.abs(printedTotalEur - parsedItemsTotalEur) > Math.max(0.1, printedTotalEur * 0.05)) {
      confidence = "low";
    } else {
      confidence = candidateContentLines >= 6 ? "low" : "medium";
    }
  }
  const excludedNoteRaw = excludedReasons.size > 0 ? `Herausgerechnet: ${Array.from(excludedReasons).join(", ")}` : "";
  const excludedNote = sanitizeReceiptExcludedNote(excludedNoteRaw);
  return {
    store: store === "Unbekannter Markt" && isPaymentSlipOnly ? "" : store,
    isPaymentSlipOnly,
    items,
    cookingTotalEur,
    snacksTotalEur,
    otherFoodTotalEur,
    printedTotalEur,
    parsedItemsTotalEur,
    excludedNote,
    confidence,
    engine,
    rawLineCount: rawLines.length,
    ...receiptDateIso ? { receiptDateIso } : {}
  };
}

// src/lib/imageOrientation.ts
var MAX_SCAN_INPUT_BYTES = 25 * 1024 * 1024;

// src/lib/pdfReceipt.ts
var PDF_MAGIC = "%PDF-";
function hasPdfHeader(bytes) {
  if (!bytes || bytes.length < 5) return false;
  const probeLen = Math.min(bytes.length, 64);
  let ascii = "";
  for (let i = 0; i < probeLen; i += 1) {
    ascii += String.fromCharCode(bytes[i]);
  }
  return ascii.includes(PDF_MAGIC);
}
function reconstructLinesFromPdfTextItems(items, yTolerance = 3.5) {
  const clean = items.map((it) => ({
    str: (it.str || "").replace(/\u00a0/g, " "),
    x: Number.isFinite(it.x) ? it.x : 0,
    y: Number.isFinite(it.y) ? it.y : 0,
    width: Number.isFinite(it.width) && (it.width ?? 0) > 0 ? Number(it.width) : 0,
    hasEOL: Boolean(it.hasEOL)
  })).filter((it) => it.str.trim().length > 0 || it.hasEOL);
  if (clean.length === 0) return [];
  clean.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  for (const tok of clean) {
    const lastRow = rows[rows.length - 1];
    if (!lastRow || Math.abs(lastRow.anchorY - tok.y) > yTolerance) {
      rows.push({ anchorY: tok.y, tokens: [tok] });
    } else {
      lastRow.tokens.push(tok);
    }
  }
  const lines = [];
  for (const row of rows) {
    row.tokens.sort((a, b) => a.x - b.x);
    let line = "";
    let prevRightX = null;
    for (const tok of row.tokens) {
      const piece = tok.str.trim();
      if (!piece) continue;
      if (prevRightX !== null) {
        const gap = tok.x - prevRightX;
        if (gap > 1.8 && !line.endsWith(" ")) {
          line += " ";
        }
      }
      line += piece;
      const estimatedWidth = tok.width > 0 ? tok.width : piece.length * 4.2;
      prevRightX = tok.x + estimatedWidth;
    }
    const trimmed = line.replace(/\s{2,}/g, " ").trim();
    if (trimmed) {
      lines.push(trimmed);
    }
  }
  return lines;
}
async function loadPdfJsModule() {
  if (typeof window !== "undefined") {
    const mod = await import("pdfjs-dist");
    if (mod.GlobalWorkerOptions) {
      mod.GlobalWorkerOptions.workerSrc = "/ocr/pdf.worker.min.mjs";
    }
    return mod;
  }
  return import("pdfjs-dist/legacy/build/pdf.mjs");
}
async function extractReceiptTextFromPdfBytes(pdfBytes, opts) {
  if (!hasPdfHeader(pdfBytes)) {
    throw new Error("Die ausgew\xE4hlte Datei ist keine g\xFCltige PDF-Datei.");
  }
  const pdfjs = await loadPdfJsModule();
  const maxPages = Math.max(1, Math.min(20, opts?.maxPages ?? 8));
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(pdfBytes),
    verbosity: 0,
    isEvalSupported: false,
    useSystemFonts: true,
    ...typeof window === "undefined" ? { disableWorker: true } : {}
  });
  const doc = await loadingTask.promise;
  try {
    const pageCount = doc.numPages;
    const pagesToRead = Math.min(pageCount, maxPages);
    const pageTexts = [];
    for (let pageNo = 1; pageNo <= pagesToRead; pageNo += 1) {
      const page = await doc.getPage(pageNo);
      try {
        const content = await page.getTextContent();
        const positioned = [];
        for (const rawItem of content.items) {
          if (!rawItem || typeof rawItem !== "object" || !("str" in rawItem)) continue;
          const item = rawItem;
          const tr = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
          positioned.push({
            str: item.str,
            x: Number(tr[4]) || 0,
            y: Number(tr[5]) || 0,
            width: item.width,
            height: item.height,
            hasEOL: item.hasEOL
          });
        }
        const lines = reconstructLinesFromPdfTextItems(positioned);
        if (lines.length > 0) {
          pageTexts.push(lines.join("\n"));
        }
      } finally {
        page.cleanup();
      }
    }
    return {
      text: pageTexts.join("\n").trim(),
      pageCount
    };
  } finally {
    const anyDoc = doc;
    const anyTask = loadingTask;
    if (typeof anyDoc.destroy === "function") {
      await anyDoc.destroy().catch(() => {
      });
    } else if (typeof anyTask.destroy === "function") {
      await anyTask.destroy().catch(() => {
      });
    }
  }
}

// src/lib/localCatalog.ts
function normalizeEan(raw) {
  const digits = String(raw ?? "").replace(/[^0-9]/g, "");
  return digits.length >= 8 && digits.length <= 14 ? digits : "";
}

// src/lib/productPhotoFinder.ts
var _STOCK_OR_ABSTRACT_TOKENS = [
  ".svg",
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
  "wappen",
  "coat_of_arms",
  "favicon",
  "logo",
  "flag_of"
];
function isSafeHttpImageUrl(url) {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/product-photos/") || trimmed.startsWith("data:image/")) {
    return true;
  }
  const low = trimmed.toLowerCase();
  if (_STOCK_OR_ABSTRACT_TOKENS.some((tok) => low.includes(tok))) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}
function tokenMatchScore(a, b) {
  const norm = (s) => s.toLowerCase().replace(/[\u2010-\u2015\u2212]/g, "-");
  const toksA = norm(a).split(/[^a-zäöüß0-9]+/).filter((t) => t.length >= 3);
  const bLow = norm(b);
  if (toksA.length === 0) return 0;
  const hits = toksA.filter((t) => {
    if (bLow.includes(t)) return true;
    const stem = t.length >= 6 ? t.slice(0, t.length - 1) : "";
    return stem.length >= 5 && bLow.includes(stem);
  }).length;
  return hits / toksA.length;
}
var _hostCooldownUntil = /* @__PURE__ */ new Map();
async function fetchJsonWithTimeout(url, fetchImpl, timeoutMs = 6500) {
  let hostKey = "";
  try {
    hostKey = new URL(url).hostname.toLowerCase();
  } catch {
    hostKey = "";
  }
  if (hostKey && (_hostCooldownUntil.get(hostKey) ?? 0) > Date.now()) {
    return null;
  }
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller !== null ? setTimeout(() => controller.abort(), timeoutMs) : void 0;
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      ...controller ? { signal: controller.signal } : {}
    });
    if (res.status === 429 || res.status === 503 || res.status === 401 || res.status === 403) {
      if (hostKey && url.includes("/cgi/search.pl")) {
        _hostCooldownUntil.set(hostKey, Date.now() + 12e4);
      }
      return null;
    }
    if (!res.ok) return null;
    const contentType = (res.headers?.get?.("content-type") || "").toLowerCase();
    if (contentType && (contentType.includes("text/html") || contentType.includes("application/xhtml"))) {
      if (hostKey && url.includes("/cgi/search.pl")) {
        _hostCooldownUntil.set(hostKey, Date.now() + 12e4);
      }
      return null;
    }
    const data = await res.json();
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  } finally {
    if (timer !== void 0) clearTimeout(timer);
  }
}
var _QUERY_QUALIFIER_RE = /\b(?:fix|fettreduziert(?:e|er|es|en)?|fettarme?[rns]?|vollfett|halbfett|light|fein(?:e|es|er|en)?|kernig(?:e|es|er|en)?|zart(?:e|es|er|en)?|extra|bio|classic|klassik|klassisch(?:e|er|es)?|original|flüssig(?:e|es|er|en)?|ungesüßt(?:e|er|es)?|gezuckert(?:e|er|es)?|sofort|instant|gemahlen(?:e|er|es)?|blätter|blatt|haltbar(?:e|er|es)?|frisch(?:e|er|es|en)?|natur(?:trüb)?|cremig(?:e|er|es)?|mild(?:e|er|es)?|jung(?:e|er|es)?|alt(?:e|er|es)?|mittelalt(?:e|er|es)?|geräuchert(?:e|er|es)?|festkochend(?:e|er|es)?|mehligkochend(?:e|er|es)?|vorwiegend|deutsche(?:r|s|n)?|gelb(?:e|er|es)?|rot(?:e|er|es)?|braun(?:e|er|es)?|weiß(?:e|er|es)?|grün(?:e|er|es)?|elstar|gala|braeburn|scheiben|stück|vollkorn|magerstufe|type\s*\d+|mittelscharf|scharf|edelsüß|gekörnt)\b|\b\d+(?:[.,]\d+)?\s*%/gi;
var _DE_SYNONYM_RULES = [
  [/\bhafermilch\b/gi, "Haferdrink"],
  [/\bsojamilch\b/gi, "Sojadrink"],
  [/\bmandelmilch\b/gi, "Mandeldrink"],
  [/\bmarkenbutter\b/gi, "Butter"],
  [/\bspeisekartoffeln?\b/gi, "Kartoffel"],
  [/\bspeisezwiebeln?\b|\bzwiebeln\b/gi, "Zwiebel"],
  [/\bzitronen\b/gi, "Zitrone"],
  [/\bäpfel\b/gi, "Apfel"],
  [/\bbananen\b/gi, "Banane"],
  [/\bmöhren\b|\bkarotten\b/gi, "Karotte"],
  [/\bstrauchtomaten\b|\bcherrytomaten\b|\brispentomaten\b/gi, "Tomate"],
  [/\bsalatgurke\b/gi, "Gurke"],
  [/\bchampignons\b/gi, "Champignon"],
  [/\bfreilandeier\b|\bbio-?eier\b/gi, "Eier"],
  [/\bhähnchenbrustfilet\b/gi, "H\xE4hnchenbrust"],
  [/\bspeisequark\b/gi, "Quark"],
  [/\bnaturjoghurt\b/gi, "Joghurt"]
];
function buildFoodSearchFallbacks(rawQuery) {
  const sanitized = sanitizeProductName(rawQuery) || rawQuery || "";
  const cleanTerm = sanitized.replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\([^)]*\)/g, "").replace(/\b\d+(?:[.,]\d+)?\s*(?:g|kg|ml|l|stk\.?|stück)\b/gi, "").replace(/\s+/g, " ").trim();
  const normalized = cleanTerm.replace(/kokosnuss[-\s]?milch/gi, "Kokosmilch").replace(/\s*&\s*/g, " & ").replace(/\s+/g, " ").trim();
  const strippedStore = stripStoreLinePrefix(normalized);
  const stripQualifiers = (s) => s.replace(_QUERY_QUALIFIER_RE, " ").replace(/\s+/g, " ").trim();
  const brandedSet = /* @__PURE__ */ new Set();
  for (const candidate of [
    cleanTerm,
    normalized,
    stripQualifiers(normalized),
    strippedStore,
    stripQualifiers(strippedStore)
  ]) {
    if (candidate.length >= 2) brandedSet.add(candidate);
  }
  const queryBrands = detectKnownBrands(normalized);
  const stripBrandWords = (s) => {
    let out = s.replace(/\bdr\.?\s*oetker\b/gi, " ").replace(/\bgut\s*(?:&|und)\s*günstig\b/gi, " ");
    for (const brand of queryBrands) {
      const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      out = out.replace(new RegExp(`(^|[^a-z\xE4\xF6\xFC\xDF0-9])${escaped}($|[^a-z\xE4\xF6\xFC\xDF0-9])`, "gi"), " ");
    }
    return stripQualifiers(out).replace(/^[\s\-–·:]+|[\s\-–·:]+$/g, "").trim();
  };
  const coreSet = /* @__PURE__ */ new Set();
  for (const candidate of [
    stripBrandWords(normalized),
    stripBrandWords(strippedStore),
    stripQualifiers(strippedStore)
  ]) {
    if (candidate.length >= 3) coreSet.add(candidate);
  }
  const extraCoreCheck = Array.from(coreSet).join(" ").toLowerCase();
  if (extraCoreCheck.includes("kokosmilch")) {
    coreSet.add("Kokosnussmilch");
  }
  if (extraCoreCheck.includes("gelatine")) {
    coreSet.add("Gelatine");
    coreSet.add("Blattgelatine");
  }
  if (extraCoreCheck.includes("speisest\xE4rke")) {
    coreSet.add("Maisst\xE4rke");
  }
  for (const base of [...Array.from(brandedSet).slice(0, 2), ...Array.from(coreSet).slice(0, 2)]) {
    for (const [rx, repl] of _DE_SYNONYM_RULES) {
      if (rx.test(base)) {
        const syn = stripQualifiers(base.replace(rx, repl));
        if (syn.length >= 3) {
          brandedSet.add(syn);
          coreSet.add(syn);
        }
      }
      rx.lastIndex = 0;
    }
  }
  return {
    cleanTerm,
    brandedVariants: Array.from(brandedSet),
    coreTerms: Array.from(coreSet)
  };
}
var GENERIC_PANTRY_STAPLE_FALLBACK_RE = /\b(?:gelatine|blattgelatine|speisestärke|maisstärke|kartoffelstärke|natron|backpulver|vanillezucker|trockenhefe|frischhefe|kokosmilch|kokosnussmilch|passata|passierte\s+tomaten|dosentomaten|tomatenmark|olivenöl|rapsöl|sonnenblumenöl|weizenmehl|dinkelmehl|zucker|salz|haferflocken|spargelspitzen)\b/i;
async function fetchOpenFactsCandidates(query, ean, effectiveQuery, iconKey, category, fetchImpl, preferSearchApi = false) {
  const results = [];
  const seenUrls = /* @__PURE__ */ new Set();
  const queryLow = `${query} ${category}`.toLowerCase();
  const isDrugstoreOrHousehold = queryLow.includes("drogerie") || queryLow.includes("shampoo") || queryLow.includes("duschgel") || queryLow.includes("seife") || queryLow.includes("hautcreme") || queryLow.includes("handcreme") || queryLow.includes("gesichtscreme") || queryLow.includes("sonnencreme") || queryLow.includes("zahncreme") || queryLow.includes("k\xF6rpercreme") || queryLow.includes("bodylotion") || queryLow.includes("zahnpasta") || queryLow.includes("waschmittel") || queryLow.includes("sp\xFClmittel") || queryLow.includes("sp\xFClmaschinentabs") || queryLow.includes("reiniger");
  const primaryHosts = isDrugstoreOrHousehold ? [
    { host: "https://de.openbeautyfacts.org", source: "openbeautyfacts" },
    { host: "https://world.openproductsfacts.org", source: "openproductsfacts" },
    { host: "https://de.openfoodfacts.org", source: "openfoodfacts" }
  ] : [{ host: "https://de.openfoodfacts.org", source: "openfoodfacts" }];
  const fallbackHosts = isDrugstoreOrHousehold ? [
    { host: "https://world.openbeautyfacts.org", source: "openbeautyfacts" },
    { host: "https://world.openproductsfacts.org", source: "openproductsfacts" }
  ] : [{ host: "https://world.openfoodfacts.org", source: "openfoodfacts" }];
  const queryBrands = detectKnownBrands(query);
  const queryIsGenericPantryStaple = GENERIC_PANTRY_STAPLE_FALLBACK_RE.test(query);
  const mapOffProduct = (raw, source, idx, scoringTarget, maxScoreCap, allowGenericBrandFallback = false) => {
    const imgUrl = raw.image_front_url || raw.image_front_small_url || raw.image_url;
    if (!isSafeHttpImageUrl(imgUrl) || seenUrls.has(imgUrl)) return null;
    const title = String(raw.product_name_de || raw.product_name || "").trim();
    if (!title) return null;
    const rawBrandsValue = Array.isArray(raw.brands) ? raw.brands.join(",") : typeof raw.brands === "string" ? raw.brands : Array.isArray(raw.brands_tags) ? raw.brands_tags.join(",") : "";
    const brandStr = cleanOffBrandLabel(rawBrandsValue);
    const qIsHardware = isNonFoodLightingOrHardwareText(scoringTarget);
    const qIsDrugstore = isNonFoodDrugstoreOrPetText(scoringTarget);
    if (!qIsHardware && isNonFoodLightingOrHardwareText(`${brandStr} ${title} ${imgUrl}`)) {
      return null;
    }
    if (!qIsHardware && !qIsDrugstore && !isDrugstoreOrHousehold && isNonFoodDrugstoreOrPetText(`${brandStr} ${title}`)) {
      return null;
    }
    const offCategories = Array.isArray(raw.categories_tags) ? raw.categories_tags.map((c) => String(c).toLowerCase()) : [];
    const qLowClean = scoringTarget.toLowerCase();
    const qExpectsPlant = /\b(?:vegan|vegetal|veggie|tofu|tempeh|seitan|hafermilch|haferdrink|sojadrink|sojamilch|mandelmilch|margarine)\b/i.test(qLowClean);
    const qExpectsSnack = /\b(?:cracker|chips|keks|biscuit|flips|nachos|popcorn|pretzel|snack)\b/i.test(qLowClean);
    const qExpectsPastaMeal = /\b(?:ravioli|tortellini|tortelloni|gnocchi|lasagne|pizza|pasta|nudeln|salat|sandwich|burger)\b/i.test(qLowClean);
    const hasMismatchCategoryTag = !qExpectsPlant && offCategories.some(
      (c) => /(?:meat-analogues|plant-based-meat|vegan-bacon|plant-based-foods-and-beverages)/.test(c) && /\b(?:bacon|speck|schinken|salami|wurst|fleisch|hähnchen|käse|mozzarella|butter|milch|joghurt|sahne)\b/i.test(qLowClean)
    ) || !qExpectsSnack && offCategories.some((c) => /(?:crackers|salty-snacks|chips-and-fries|biscuits-and-cakes)/.test(c)) || !qExpectsPastaMeal && offCategories.some((c) => /(?:pasta-dishes|ravioli|stuffed-pastas|prepared-salads|sandwiches|burgers|pizzas)/.test(c));
    if (hasMismatchCategoryTag) {
      return null;
    }
    seenUrls.add(imgUrl);
    const pkgRaw = `${raw.packaging || ""} ${title}`.trim();
    const detectedPkg = detectContainerKind(pkgRaw, false);
    const pkgLabel = detectedPkg === "cup" && /\b(?:bacon|speck|schinken|salami|wurst|aufschnitt|fleisch|käse|tofu)\b/i.test(`${scoringTarget} ${title}`) && /\b(?:schale|wanne|tray|barquette)\b/i.test(pkgRaw) && !/\b(?:becher|cup|tub)\b/i.test(pkgRaw) ? "Schale" : getPackagingLabel(detectedPkg);
    const canDropBrandPenalty = allowGenericBrandFallback && queryIsGenericPantryStaple;
    const targetForScoring = canDropBrandPenalty ? scoringTarget : effectiveQuery;
    const targetBrands = canDropBrandPenalty ? [] : queryBrands;
    const candBrands = detectKnownBrands(`${brandStr} ${title}`);
    const competingBrand = !canDropBrandPenalty && targetBrands.length > 0 && candBrands.length > 0 && !targetBrands.some((b) => candBrands.some((cb) => brandsShareFamily(b, cb)));
    const scored = scorePhotoCandidate(targetForScoring, {
      id: `${source}-${raw.code || idx}`,
      title,
      brand: brandStr,
      packaging: pkgLabel || raw.packaging || "",
      packagingLabel: pkgLabel,
      quantity: (raw.quantity || "").trim(),
      iconKey: resolveIngredientIconKey(title) || iconKey,
      imageUrl: imgUrl,
      source,
      ean: normalizeEan(raw.code) || void 0
    });
    if (scored.nonFoodMismatch || scored.score <= 0.25 || scored.reasons.includes("Produktbegriff stimmt nicht \xFCberein")) {
      return null;
    }
    const countries = Array.isArray(raw.countries_tags) ? raw.countries_tags.map((c) => String(c).toLowerCase()) : [];
    const hasDeCountry = countries.includes("en:germany") || countries.includes("de");
    const foreignPenalty = countries.length > 0 && !hasDeCountry && !countries.includes("en:austria") && !countries.includes("en:switzerland") ? -0.1 : hasDeCountry ? 0.06 : 0;
    const finalBrandConflict = canDropBrandPenalty ? false : scored.brandConflict || competingBrand;
    const baseScore = scored.score + foreignPenalty;
    const cappedScore = maxScoreCap !== void 0 ? Math.min(maxScoreCap, baseScore) : baseScore;
    const finalScore = Math.round(
      Math.max(0, Math.min(1, competingBrand ? Math.min(0.54, cappedScore) : cappedScore)) * 1e3
    ) / 1e3;
    return {
      ...scored,
      score: finalScore,
      brandConflict: finalBrandConflict,
      autoVerify: scored.autoVerify && !finalBrandConflict && !competingBrand,
      reasons: competingBrand && !scored.brandConflict ? [...scored.reasons, `Andere Marke (${candBrands.join(", ")})`] : scored.reasons
    };
  };
  if (ean) {
    for (const { host, source } of [...primaryHosts, ...fallbackHosts]) {
      const data = await fetchJsonWithTimeout(
        `${host}/api/v2/product/${encodeURIComponent(ean)}.json?fields=code,product_name,product_name_de,brands,packaging,quantity,image_front_small_url,image_front_url,image_url`,
        fetchImpl
      );
      const prod = data?.product;
      if (prod) {
        const mapped = mapOffProduct({ ...prod, code: prod.code || ean }, source, 0, effectiveQuery);
        if (mapped) {
          results.push({
            ...mapped,
            score: Math.min(1, Math.round((mapped.score + 0.12) * 1e3) / 1e3),
            autoVerify: !mapped.brandConflict && !mapped.containerConflict
          });
          break;
        }
      }
    }
  }
  const { cleanTerm, brandedVariants, coreTerms } = buildFoodSearchFallbacks(query);
  const runSearchALicious = async (term, scoringTarget, maxScoreCap, allowGenericBrandFallback = false, langs = "de") => {
    if (term.length < 2 || isDrugstoreOrHousehold) return;
    const langParam = langs ? `&langs=${encodeURIComponent(langs)}` : "";
    const searchApiUrl = `https://search.openfoodfacts.org/search?q=${encodeURIComponent(term)}${langParam}&page_size=12&fields=code,product_name,product_name_de,brands,brands_tags,countries_tags,categories_tags,packaging,quantity,image_front_small_url,image_front_url,image_url`;
    const data = await fetchJsonWithTimeout(searchApiUrl, fetchImpl, 5500);
    const hits = Array.isArray(data?.hits) ? data.hits : Array.isArray(data?.products) ? data.products : [];
    for (let idx = 0; idx < hits.length; idx += 1) {
      const mapped = mapOffProduct(
        hits[idx],
        "openfoodfacts",
        idx,
        scoringTarget,
        maxScoreCap,
        allowGenericBrandFallback
      );
      if (mapped) results.push(mapped);
    }
  };
  const runSearchTerm = async (term, hostsToQuery, scoringTarget, maxScoreCap, allowGenericBrandFallback = false) => {
    if (term.length < 2) return;
    for (const hostInfo of hostsToQuery) {
      const searchUrl = `${hostInfo.host}/cgi/search.pl?search_terms=${encodeURIComponent(term)}&search_simple=1&action=process&json=1&page_size=8&fields=code,product_name,product_name_de,brands,packaging,quantity,image_front_small_url,image_front_url,image_url`;
      const data = await fetchJsonWithTimeout(searchUrl, fetchImpl);
      const products = Array.isArray(data?.products) ? data.products : [];
      let added = 0;
      for (let idx = 0; idx < products.length; idx += 1) {
        const mapped = mapOffProduct(
          products[idx],
          hostInfo.source,
          idx,
          scoringTarget,
          maxScoreCap,
          allowGenericBrandFallback
        );
        if (mapped) {
          results.push(mapped);
          added += 1;
        }
      }
      if (added > 0) break;
    }
  };
  if (preferSearchApi && !isDrugstoreOrHousehold) {
    for (const term of brandedVariants.slice(0, 2)) {
      const strippedToGeneric = queryBrands.length > 0 && detectKnownBrands(term).length === 0;
      await runSearchALicious(
        term,
        term === cleanTerm ? effectiveQuery : term,
        strippedToGeneric ? 0.72 : void 0,
        strippedToGeneric,
        "de"
      );
      if (results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.68)) {
        return results;
      }
    }
    if (results.length === 0 && coreTerms[0]) {
      await runSearchALicious(coreTerms[0], coreTerms[0], 0.72, true, "de");
      if (results.length === 0) {
        await runSearchALicious(coreTerms[0], coreTerms[0], 0.68, true, "");
      }
      if (results.length > 0) return results;
    }
  }
  for (const term of brandedVariants) {
    const scoringTarget = term === cleanTerm ? effectiveQuery : term;
    const strippedToGeneric = queryBrands.length > 0 && detectKnownBrands(term).length === 0;
    await runSearchTerm(
      term,
      primaryHosts,
      scoringTarget,
      strippedToGeneric ? 0.78 : void 0,
      strippedToGeneric
    );
    if (results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.7)) {
      return results;
    }
  }
  if (!results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.68)) {
    for (const term of brandedVariants.slice(0, 2)) {
      await runSearchTerm(term, fallbackHosts, term === cleanTerm ? effectiveQuery : term);
      if (results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.7)) {
        return results;
      }
    }
  }
  if (!isDrugstoreOrHousehold && !results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.68)) {
    for (const term of [brandedVariants[0], coreTerms[0]].filter((s) => Boolean(s && s.length >= 3))) {
      const isGeneric = term === coreTerms[0] && term !== brandedVariants[0];
      await runSearchALicious(
        term,
        isGeneric ? term : effectiveQuery,
        isGeneric ? 0.73 : void 0,
        isGeneric,
        "de"
      );
      if (results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.66)) {
        return results;
      }
    }
  }
  if (!results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.64)) {
    for (const coreTerm of coreTerms) {
      if (brandedVariants.some((v) => v.toLowerCase() === coreTerm.toLowerCase())) continue;
      await runSearchTerm(coreTerm, [...primaryHosts, ...fallbackHosts], coreTerm, 0.74, true);
      if (results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.64)) {
        break;
      }
    }
  }
  return results;
}
var _DE_TO_EN_FOOD_FALLBACK = [
  [/\bknoblauch\b/i, "Garlic"],
  [/\bzwiebel/i, "Onion"],
  [/\bzitrone/i, "Lemon"],
  [/\blimette/i, "Lime"],
  [/\bapfel\b|\bäpfel\b|\belstar\b/i, "Apple"],
  [/\bbanane/i, "Banana"],
  [/\bkartoffel/i, "Potato"],
  [/\bkarotte|\bmöhre/i, "Carrot"],
  [/\bgurke/i, "Cucumber"],
  [/\btomatenmark\b/i, "Tomato paste"],
  [/\btomate/i, "Tomato"],
  [/\bspinat\b|\bbabyspinat\b/i, "Spinach"],
  [/\bbrokkoli\b|\bbroccoli\b/i, "Broccoli"],
  [/\beisbergsalat\b/i, "Iceberg lettuce"],
  [/\bschnittlauch\b/i, "Chives"],
  [/\bchampignon/i, "Agaricus bisporus"],
  [/\bschmand\b/i, "Sour cream"],
  [/\bbutter\b|\bmarkenbutter\b/i, "Butter"],
  [/\bgouda\b/i, "Gouda cheese"],
  [/\bquark\b|\bspeisequark\b/i, "Quark (dairy product)"],
  [/\bhafermilch\b|\bhaferdrink\b/i, "Oat milk"],
  [/\bgelatine\b/i, "Gelatin"],
  [/\bkokos(?:nuss)?[-\s]?milch\b/i, "Coconut milk"],
  [/\bspeisestärke\b|\bmaisstärke\b/i, "Corn starch"],
  [/\bhaferflocken\b/i, "Rolled oats"],
  [/\bpaniermehl\b|\bsemmelbrösel\b/i, "Breadcrumbs"],
  [/\bfrischkäse\b/i, "Cream cheese"],
  [/\bsojasauce\b|\bsojasoße\b/i, "Soy sauce"],
  [/\bkichererbsen\b/i, "Chickpeas"]
];
var _WIKI_NONFOOD_BIO_RX = /\(\s*(?:\*|\+|geb\.?|gest\.?|†|um\s+\d{3,4}|\d{3,4}\s*[-–]\s*\d{3,4})|\b(?:geboren|gestorben|philosoph|politiker|schriftsteller|dichter|admiral|general|offizier|ritter|knight|baronet|earl|duke|bishop|bischof|priester|theologe|wissenschaftler|naturwissenschaftler|physiker|mathematiker|schauspieler|regisseur|musiker|sänger|fußballer|sportler|maler|bildhauer|architekt|jurist|anwalt|unternehmer|was\s+an?\s+(?:english|british|german|american|french|italian)|born\s+\d{3,4}|died\s+\d{3,4}|begriffsklärung|disambiguation|gemeinde\s+in|stadtteil\s+von|ortschaft\s+in|ein\s+deutscher\s+|ein\s+britischer\s+|ein\s+englischer\s+|ein\s+amerikanischer\s+|war\s+ein\s+)\b/i;
function isWikipediaPersonOrNonFood(title, extract = "", pageprops) {
  if (pageprops && Object.prototype.hasOwnProperty.call(pageprops, "disambiguation")) {
    return true;
  }
  return _WIKI_NONFOOD_BIO_RX.test(`${title} ${extract}`.trim());
}
async function fetchWikipediaFoodPhotoCandidates(query, iconKey, fetchImpl) {
  const { coreTerms, brandedVariants } = buildFoodSearchFallbacks(query);
  const searchVariants = [];
  for (const term of [...coreTerms, ...brandedVariants]) {
    if (term.length < 3) continue;
    if (!term.includes(" ")) {
      const culinary = `${term} Lebensmittel`;
      if (!searchVariants.includes(culinary)) searchVariants.push(culinary);
    }
    if (!searchVariants.includes(term)) searchVariants.push(term);
  }
  if (searchVariants.length === 0) return [];
  const results = [];
  const seenUrls = /* @__PURE__ */ new Set();
  const queryWiki = async (wikiHost, term, scoringBase) => {
    const apiUrl = `${wikiHost}/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(term)}&gsrlimit=5&prop=pageimages|extracts|pageprops&piprop=thumbnail&pithumbsize=480&exintro=1&explaintext=1&exsentences=2&format=json&origin=*`;
    const data = await fetchJsonWithTimeout(apiUrl, fetchImpl, 4500);
    const pagesObj = data?.query?.pages;
    if (!pagesObj || typeof pagesObj !== "object") return;
    const cleanTerm = term.replace(/\s+Lebensmittel$/i, "");
    for (const rawPage of Object.values(pagesObj)) {
      if (!rawPage || typeof rawPage !== "object") continue;
      const page = rawPage;
      const imgUrl = page.thumbnail?.source || "";
      const title = (page.title || "").trim();
      const extract = (page.extract || "").trim();
      if (!imgUrl || !title || !isSafeHttpImageUrl(imgUrl) || seenUrls.has(imgUrl)) continue;
      if ((page.thumbnail?.width ?? 0) < 80 || (page.thumbnail?.height ?? 0) < 80) continue;
      if (isWikipediaPersonOrNonFood(title, extract, page.pageprops) || !isNonFoodLightingOrHardwareText(query) && isNonFoodLightingOrHardwareText(`${title} ${imgUrl}`) || !isNonFoodDrugstoreOrPetText(query) && isNonFoodDrugstoreOrPetText(title)) {
        continue;
      }
      seenUrls.add(imgUrl);
      const overlap = tokenMatchScore(cleanTerm, title);
      const scored = scorePhotoCandidate(scoringBase, {
        id: `wiki-${page.pageid ?? results.length}`,
        title,
        brand: "Wikimedia Foto",
        packaging: "",
        packagingLabel: "",
        quantity: "",
        iconKey,
        imageUrl: imgUrl,
        source: "openfoodfacts"
      });
      if ((overlap >= 0.45 || scored.score >= 0.58) && scored.score > 0.22) {
        results.push({
          ...scored,
          brandConflict: false,
          containerConflict: false,
          score: Math.min(0.76, Math.max(scored.score, overlap >= 0.9 ? 0.72 : 0.66)),
          autoVerify: overlap >= 0.75
        });
      }
    }
  };
  for (const term of searchVariants) {
    await queryWiki("https://de.wikipedia.org", term, coreTerms[0] || term);
    if (results.length > 0) return results;
  }
  const enTerms = [];
  for (const term of searchVariants) {
    for (const [rx, en] of _DE_TO_EN_FOOD_FALLBACK) {
      if (rx.test(term) && !enTerms.includes(en)) enTerms.push(en);
    }
  }
  for (const enTerm of enTerms) {
    await queryWiki("https://en.wikipedia.org", enTerm, enTerm);
    if (results.length > 0) return results;
  }
  return results;
}

// src/server/photoProxy.ts
var ALLOWED_PHOTO_PROXY_HOSTS = /* @__PURE__ */ new Set([
  "images.openfoodfacts.org",
  "static.openfoodfacts.org",
  "images.openbeautyfacts.org",
  "static.openbeautyfacts.org",
  "images.openproductsfacts.org",
  "static.openproductsfacts.org",
  "upload.wikimedia.org",
  "de.wikipedia.org",
  "en.wikipedia.org",
  "products.dm-static.com"
]);
var MAX_PROXY_BYTES = 5 * 1024 * 1024;
var MAX_CACHE_ENTRY_BYTES = 512 * 1024;
var MAX_CACHE_ENTRIES = 120;
var PROXY_CACHE_TTL_MS = 30 * 60 * 1e3;
var PROXY_TIMEOUT_MS = 6e3;
var PROBE_TIMEOUT_MS = 2500;
var USER_AGENT = "SparKueche/1.0 (https://github.com/finhai/Sparkeuche)";
var photoCache = /* @__PURE__ */ new Map();
function pruneCacheIfNeeded() {
  while (photoCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = photoCache.keys().next().value;
    if (!oldestKey) break;
    photoCache.delete(oldestKey);
  }
}
function validatePhotoProxyUrl(rawUrl) {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed || trimmed.length > 2048) return null;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== "443") return null;
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_PHOTO_PROXY_HOSTS.has(host)) return null;
  return parsed;
}
async function fetchProxiedPhoto(rawUrl, fetchImpl = globalThis.fetch) {
  const initialUrl = validatePhotoProxyUrl(rawUrl);
  if (!initialUrl) {
    return { ok: false, status: 400, error: "disallowed_photo_url" };
  }
  const cacheKey = initialUrl.toString();
  const cached = photoCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < PROXY_CACHE_TTL_MS) {
    photoCache.delete(cacheKey);
    photoCache.set(cacheKey, cached);
    return {
      ok: true,
      status: 200,
      contentType: cached.contentType,
      body: cached.buffer
    };
  }
  let currentUrl = initialUrl;
  let res = null;
  try {
    for (let hop = 0; hop < 3; hop += 1) {
      res = await fetchImpl(currentUrl.toString(), {
        method: "GET",
        redirect: "manual",
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8"
        },
        signal: AbortSignal.timeout(PROXY_TIMEOUT_MS)
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location") || "";
        const resolved = loc ? new URL(loc, currentUrl).toString() : "";
        const safeNext = validatePhotoProxyUrl(resolved);
        if (!safeNext) {
          return { ok: false, status: 403, error: "disallowed_redirect_target" };
        }
        currentUrl = safeNext;
        res = null;
        continue;
      }
      break;
    }
  } catch {
    return { ok: false, status: 502, error: "upstream_timeout" };
  }
  if (!res || !res.ok) {
    return { ok: false, status: res?.status === 404 ? 404 : 502, error: "upstream_error" };
  }
  const rawType = (res.headers.get("content-type") || "").toLowerCase();
  const contentType = rawType.split(";")[0]?.trim() || "";
  if (!contentType.startsWith("image/") || contentType.includes("svg")) {
    return { ok: false, status: 415, error: "invalid_image_content_type" };
  }
  const declaredLen = Number.parseInt(res.headers.get("content-length") || "", 10);
  if (Number.isFinite(declaredLen) && declaredLen > MAX_PROXY_BYTES) {
    return { ok: false, status: 413, error: "image_too_large" };
  }
  try {
    const arr = new Uint8Array(await res.arrayBuffer());
    if (arr.byteLength === 0 || arr.byteLength > MAX_PROXY_BYTES) {
      return {
        ok: false,
        status: arr.byteLength === 0 ? 502 : 413,
        error: arr.byteLength === 0 ? "empty_image" : "image_too_large"
      };
    }
    if (arr.byteLength <= MAX_CACHE_ENTRY_BYTES) {
      photoCache.set(cacheKey, {
        buffer: arr,
        contentType,
        cachedAt: Date.now()
      });
      pruneCacheIfNeeded();
    }
    return {
      ok: true,
      status: 200,
      contentType,
      body: arr
    };
  } catch {
    return { ok: false, status: 502, error: "image_read_failed" };
  }
}
async function probeImageReachable(rawUrl, fetchImpl = globalThis.fetch) {
  const safeUrl = validatePhotoProxyUrl(rawUrl);
  if (!safeUrl) return false;
  if (photoCache.has(safeUrl.toString())) return true;
  try {
    const headRes = await fetchImpl(safeUrl.toString(), {
      method: "HEAD",
      redirect: "manual",
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS)
    });
    if (headRes.ok) {
      const ct = (headRes.headers.get("content-type") || "").toLowerCase();
      return ct.startsWith("image/") && !ct.includes("svg");
    }
    if (headRes.status === 405 || headRes.status === 403) {
      const rangeRes = await fetchImpl(safeUrl.toString(), {
        method: "GET",
        redirect: "manual",
        headers: {
          "User-Agent": USER_AGENT,
          Range: "bytes=0-1023"
        },
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS)
      });
      if (!rangeRes.ok) return false;
      const ct = (rangeRes.headers.get("content-type") || "").toLowerCase();
      return ct.startsWith("image/") && !ct.includes("svg");
    }
    return false;
  } catch {
    return false;
  }
}

// src/lib/tasteLearning.ts
function extractSafeHttpUrl(raw) {
  const cleaned = (raw || "").trim();
  if (!cleaned) return null;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

// src/server/previewHelpers.ts
var CACHE_TTL_MS = 30 * 60 * 1e3;
var MAX_CACHE_ENTRIES2 = 120;
var USER_AGENT2 = "SparKueche/1.0 (https://github.com/finhai/Sparkeuche)";
var OPEN_FACTS_SOURCES = [
  { source: "openfoodfacts", host: "de.openfoodfacts.org" },
  { source: "openfoodfacts", host: "world.openfoodfacts.org" },
  { source: "openbeautyfacts", host: "de.openbeautyfacts.org" },
  { source: "openbeautyfacts", host: "world.openbeautyfacts.org" },
  { source: "openproductsfacts", host: "world.openproductsfacts.org" }
];
var OPEN_FACTS_FIELDS = "code,product_name_de,product_name,brands,quantity,packaging_tags,categories_tags_en,image_front_url,image_front_display_url,image_front_small_url";
var locationCache = /* @__PURE__ */ new Map();
var barcodeCache = /* @__PURE__ */ new Map();
function pruneMap(map) {
  while (map.size > MAX_CACHE_ENTRIES2) {
    const oldest = map.keys().next().value;
    if (oldest === void 0) break;
    map.delete(oldest);
  }
}
async function fetchJsonSafe(url, fetchImpl, timeoutMs, extraHeaders) {
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      headers: {
        "User-Agent": USER_AGENT2,
        Accept: "application/json",
        ...extraHeaders
      },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text || text.trim().startsWith("<")) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}
function sanitizeMarketId(raw) {
  const digits = String(raw ?? "").trim();
  return /^\d{4,10}$/.test(digits) ? digits : "";
}
async function lookupPostalCodePreview(rawPostalCode, fetchImpl = globalThis.fetch) {
  const plz = String(rawPostalCode ?? "").trim();
  if (!/^\d{5}$/.test(plz)) {
    throw new Error("Bitte eine g\xFCltige 5-stellige deutsche Postleitzahl eingeben.");
  }
  const cached = locationCache.get(plz);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return cached.value;
  }
  const aldiRegion = detectAldiRegion(plz);
  let city = "";
  let state = "";
  const [openPlzData, reweData] = await Promise.all([
    fetchJsonSafe(
      `https://openplzapi.org/de/Localities?postalCode=${encodeURIComponent(plz)}`,
      fetchImpl,
      4500
    ),
    fetchJsonSafe(
      `https://mobile-clients-api.rewe.de/api/markets/search?searchTerm=${encodeURIComponent(plz)}`,
      fetchImpl,
      3800
    )
  ]);
  if (Array.isArray(openPlzData) && openPlzData.length > 0) {
    const first = openPlzData[0];
    city = String(first?.name ?? "").trim();
    const fed = first?.federalState;
    state = String(fed?.name ?? "").trim();
  }
  if (!city) {
    const nomData = await fetchJsonSafe(
      `https://nominatim.openstreetmap.org/search?postalcode=${encodeURIComponent(plz)}&countrycodes=de&format=jsonv2&addressdetails=1&limit=1`,
      fetchImpl,
      4500,
      { "Accept-Language": "de" }
    );
    if (Array.isArray(nomData) && nomData.length > 0 && nomData[0] && typeof nomData[0] === "object") {
      const addr = nomData[0].address;
      if (addr) {
        city = String(
          addr.city || addr.town || addr.village || addr.municipality || addr.suburb || ""
        ).trim();
        state = String(addr.state || "").trim();
      }
    }
  }
  const reweMarkets = [];
  const seenMarketIds = /* @__PURE__ */ new Set();
  const rawMarkets = Array.isArray(reweData) ? reweData : reweData && typeof reweData === "object" ? reweData.items || reweData.markets || [] : [];
  for (const entry of rawMarkets) {
    if (reweMarkets.length >= 6) break;
    if (!entry || typeof entry !== "object") continue;
    const obj = entry;
    const marketId = sanitizeMarketId(obj.id ?? obj.wwIdent);
    if (!marketId || seenMarketIds.has(marketId)) continue;
    seenMarketIds.add(marketId);
    const addrObj = obj.address && typeof obj.address === "object" ? obj.address : {};
    reweMarkets.push({
      marketId,
      name: String(obj.name ?? obj.companyName ?? "REWE Markt").trim() || "REWE Markt",
      street: String(addrObj.street ?? obj.street ?? "").trim(),
      postalCode: String(addrObj.postalCode ?? obj.postalCode ?? plz).trim() || plz,
      city: String(addrObj.city ?? obj.city ?? city).trim() || city
    });
  }
  const result = {
    postalCode: plz,
    city,
    state,
    aldiRegion,
    reweMarkets
  };
  if (city || reweMarkets.length > 0) {
    locationCache.set(plz, { value: result, cachedAt: Date.now() });
    pruneMap(locationCache);
  }
  return result;
}
function inferCategoryFromOpenFacts(sourceName, title, categoriesTags) {
  if (sourceName === "openbeautyfacts") {
    return { category: "Haushalt & Drogerie", shelfLifeDays: 365 };
  }
  const joined = `${title} ${categoriesTags.join(" ")}`.toLowerCase();
  if (/\b(cleaning|detergent|household|laundry|dishwasher|toilet-paper|cosmetic|shampoo|toothpaste|soap)\b/.test(
    joined
  )) {
    return { category: "Haushalt & Drogerie", shelfLifeDays: 365 };
  }
  if (sourceName === "openproductsfacts") {
    return { category: "K\xFCche & Non-Food", shelfLifeDays: 365 };
  }
  if (/(frozen|ice-cream|gyoza|dumpling|tiefkühl|pizza|joghurt\s*eis|joghurteis|fruchteis|milcheis|speiseeis|eiscreme)/.test(
    joined
  )) {
    return { category: "Tiefk\xFChl", shelfLifeDays: 90 };
  }
  if (/(asian|soy-sauce|sriracha|ramen|udon|miso|kimchi|gochujang|curry-paste|nori|panko|rice-noodles|fish-sauce|coconut-milk|teriyaki|sesame-oil|wasabi)/.test(
    joined
  )) {
    return { category: "Asia / Spezial", shelfLifeDays: 180 };
  }
  if (/(beverages|drinks|waters|sodas|juices|beers|wines|teas|soft-drinks)/.test(joined)) {
    return { category: "Getr\xE4nke", shelfLifeDays: 120 };
  }
  if (/(snacks|chocolates|biscuits|cookies|candies|chips|crisps|sweet-snacks)/.test(joined)) {
    return { category: "Snacks & S\xFC\xDFes", shelfLifeDays: 90 };
  }
  if (/(dairies|cheeses|yogurts|milks|butters|meats|poultry|fishes|seafood|tofu|eggs|fresh-foods)/.test(
    joined
  )) {
    return { category: "K\xFChlung (Milch/Fleisch/Tofu)", shelfLifeDays: 10 };
  }
  if (/(fresh-vegetables|fresh-fruits|salads|mushrooms|herbs)/.test(joined)) {
    return { category: "Frisch & Gem\xFCse", shelfLifeDays: 6 };
  }
  if (/(breads|pastries|buns|tortillas|wraps|bakery)/.test(joined)) {
    return { category: "Backwaren & Sonstiges", shelfLifeDays: 6 };
  }
  return { category: "Trocken & Konserven", shelfLifeDays: 180 };
}
async function lookupBarcodePreview(rawEan, fetchImpl = globalThis.fetch) {
  const ean = normalizeEan(rawEan);
  if (!ean) {
    throw new Error("Bitte einen g\xFCltigen Barcode mit 8 bis 14 Ziffern eingeben oder scannen.");
  }
  const cached = barcodeCache.get(ean);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return cached.value;
  }
  for (const { source, host } of OPEN_FACTS_SOURCES) {
    const url = `https://${host}/api/v2/product/${encodeURIComponent(ean)}.json?lc=de&fields=${encodeURIComponent(OPEN_FACTS_FIELDS)}`;
    const data = await fetchJsonSafe(url, fetchImpl, 4500);
    if (!data || typeof data !== "object") continue;
    const payload = data;
    if (Number(payload.status || 0) !== 1 || !payload.product || typeof payload.product !== "object") {
      continue;
    }
    const prod = payload.product;
    const rawName = String(prod.product_name_de ?? prod.product_name ?? "").trim();
    const brand = String(prod.brands ?? "").split(",", 1)[0]?.trim().slice(0, 80) ?? "";
    if (!rawName && !brand) continue;
    let displayName = rawName;
    if (brand && !rawName.toLowerCase().includes(brand.toLowerCase())) {
      displayName = `${brand} ${rawName}`.trim();
    }
    displayName = (sanitizeProductName(displayName) || displayName).slice(0, 140);
    const quantity = String(prod.quantity ?? "").trim().slice(0, 60);
    const pkgTags = Array.isArray(prod.packaging_tags) ? prod.packaging_tags.map(String).join(" ") : "";
    const catTags = Array.isArray(prod.categories_tags_en) ? prod.categories_tags_en.map(String) : [];
    const { category, shelfLifeDays } = inferCategoryFromOpenFacts(source, displayName, catTags);
    const packaging = detectContainerKind(`${displayName} ${pkgTags} ${quantity}`, true);
    const rawImage = String(
      prod.image_front_url ?? prod.image_front_display_url ?? prod.image_front_small_url ?? ""
    ).trim();
    const safeExternal = rawImage ? extractSafeHttpUrl(rawImage) ?? "" : "";
    const proxiedImage = safeExternal && validatePhotoProxyUrl(safeExternal) ? `/api/photo-proxy?url=${encodeURIComponent(safeExternal)}` : safeExternal;
    const hit = {
      found: true,
      ean,
      source,
      catalogId: null,
      name: displayName,
      brand,
      quantity,
      category,
      packaging,
      store: "",
      shelfLifeDays,
      imageUrl: proxiedImage,
      externalImageUrl: safeExternal,
      rawImagePath: "",
      verified: false,
      iconKey: resolveIngredientIconKey(displayName)
    };
    barcodeCache.set(ean, { value: hit, cachedAt: Date.now() });
    pruneMap(barcodeCache);
    return hit;
  }
  return {
    found: false,
    ean,
    source: "none",
    catalogId: null,
    name: "",
    brand: "",
    quantity: "",
    category: "Trocken & Konserven",
    packaging: "",
    store: "",
    shelfLifeDays: 14,
    imageUrl: "",
    rawImagePath: "",
    verified: false,
    iconKey: "pan"
  };
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var PORT = Number(process.env.PORT || 3e3);
var isProduction = process.env.NODE_ENV === "production";
function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
var ALLOWED_OCR_IMAGE_MIMES = /* @__PURE__ */ new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
  "image/bmp"
]);
function decodeImageDataUrl(dataUrl) {
  const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) return null;
  const mime = m[1].toLowerCase();
  if (!ALLOWED_OCR_IMAGE_MIMES.has(mime)) return null;
  try {
    return { mime: mime === "image/jpg" ? "image/jpeg" : mime, buffer: Buffer.from(m[2], "base64") };
  } catch {
    return null;
  }
}
async function runExternalReceiptOcrApi(images, hintStore) {
  const localOcrUrl = (process.env.RECEIPT_OCR_URL || process.env.SPARKUECHE_LOCAL_OCR_URL || "").trim();
  if (localOcrUrl) {
    const pageTexts = [];
    for (const img of images.slice(0, 4)) {
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(img.buffer)], { type: img.mime }), img.name || "bon.jpg");
      if (hintStore) form.append("store", hintStore);
      const headers = {};
      const ocrKey = (process.env.RECEIPT_OCR_API_KEY || "").trim();
      if (ocrKey) headers.Authorization = `Bearer ${ocrKey}`;
      const res = await fetch(localOcrUrl, {
        method: "POST",
        headers,
        body: form,
        signal: AbortSignal.timeout(25e3)
      });
      if (!res.ok) throw new Error(`OCR-Dienst HTTP ${res.status}`);
      const data = await res.json();
      const txt = data.rawText || data.text || (Array.isArray(data.lines) ? data.lines.join("\n") : "");
      if (txt.trim()) pageTexts.push(txt.trim());
    }
    if (pageTexts.length > 0) {
      return { rawText: pageTexts.join("\n"), engineLabel: "local-ocr-http" };
    }
  }
  const mindeeKey = (process.env.MINDEE_API_KEY || "").trim();
  if (mindeeKey) {
    const pageTexts = [];
    for (const img of images.slice(0, 3)) {
      const form = new FormData();
      form.append("document", new Blob([new Uint8Array(img.buffer)], { type: img.mime }), img.name || "bon.jpg");
      const res = await fetch("https://api.mindee.net/v1/products/mindee/expense_receipts/v5/predict", {
        method: "POST",
        headers: { Authorization: `Token ${mindeeKey}` },
        body: form,
        signal: AbortSignal.timeout(25e3)
      });
      if (!res.ok) throw new Error(`Mindee Receipt API HTTP ${res.status}`);
      const data = await res.json();
      const pred = data.document?.inference?.prediction;
      if (pred) {
        const lines = [];
        if (pred.supplier_name?.value) lines.push(pred.supplier_name.value);
        for (const li of pred.line_items || []) {
          const desc = (li.description || "").trim();
          const amt = typeof li.total_amount === "number" ? li.total_amount.toFixed(2).replace(".", ",") : "";
          if (desc && amt) lines.push(`${desc} ${amt}`);
        }
        if (typeof pred.total_amount?.value === "number") {
          lines.push(`SUMME ${pred.total_amount.value.toFixed(2).replace(".", ",")}`);
        }
        if (lines.length > 0) pageTexts.push(lines.join("\n"));
      }
    }
    if (pageTexts.length > 0) {
      return { rawText: pageTexts.join("\n"), engineLabel: "mindee-receipt-v5" };
    }
  }
  const azureEndpoint = (process.env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT || "").trim().replace(/\/+$/, "");
  const azureKey = (process.env.AZURE_DOCUMENT_INTELLIGENCE_KEY || "").trim();
  if (azureEndpoint && azureKey) {
    const pageTexts = [];
    for (const img of images.slice(0, 3)) {
      const submitUrl = `${azureEndpoint}/documentintelligence/documentModels/prebuilt-receipt:analyze?api-version=2024-11-30`;
      const submitRes = await fetch(submitUrl, {
        method: "POST",
        headers: {
          "Ocp-Apim-Subscription-Key": azureKey,
          "Content-Type": img.mime || "image/jpeg"
        },
        body: new Uint8Array(img.buffer),
        signal: AbortSignal.timeout(2e4)
      });
      if (!submitRes.ok) throw new Error(`Azure Document Intelligence HTTP ${submitRes.status}`);
      const opLoc = submitRes.headers.get("operation-location");
      if (!opLoc) continue;
      let validatedOpUrl;
      try {
        const expectedEndpoint = new URL(azureEndpoint);
        validatedOpUrl = new URL(opLoc);
        if (validatedOpUrl.protocol !== "https:" || validatedOpUrl.origin !== expectedEndpoint.origin) {
          throw new Error("Ung\xFCltige Azure-Antwortadresse.");
        }
      } catch {
        continue;
      }
      for (let poll = 0; poll < 15; poll += 1) {
        await new Promise((r) => setTimeout(r, 900));
        const pollRes = await fetch(validatedOpUrl.toString(), {
          headers: { "Ocp-Apim-Subscription-Key": azureKey },
          signal: AbortSignal.timeout(1e4)
        });
        if (!pollRes.ok) break;
        const pollData = await pollRes.json();
        if (pollData.status === "succeeded") {
          const content = (pollData.analyzeResult?.content || "").trim();
          if (content) pageTexts.push(content);
          break;
        }
        if (pollData.status === "failed") break;
      }
    }
    if (pageTexts.length > 0) {
      return { rawText: pageTexts.join("\n"), engineLabel: "azure-prebuilt-receipt" };
    }
  }
  return null;
}
function resolveLocalOllamaEndpoint() {
  const rawBase = (process.env.OLLAMA_BASE_URL || "").trim();
  if (!rawBase) return null;
  let parsed;
  try {
    parsed = new URL(rawBase);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const isLocalHost = host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".local") || host.startsWith("10.") || host.startsWith("192.168.") || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);
  if (!isLocalHost) {
    return null;
  }
  const rawModel = (process.env.OLLAMA_RECIPE_MODEL || process.env.SPARKUECHE_RECIPE_MODEL || "qwen3:8b").trim() || "qwen3:8b";
  const model = rawModel.replace(/^ollama\//i, "");
  return {
    baseUrl: parsed.toString().replace(/\/+$/, ""),
    model
  };
}
async function createServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: "12mb" }));
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (req.path.startsWith("/api/")) {
      res.setHeader("Cache-Control", "no-store");
    }
    next();
  });
  app.get("/api/health", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ ok: true, mode: "preview", port: PORT, uptimeSec: Math.round(process.uptime()) });
  });
  app.get(
    "/api/photo-proxy",
    asyncHandler(async (req, res) => {
      const rawUrl = typeof req.query.url === "string" ? req.query.url : "";
      const result = await fetchProxiedPhoto(rawUrl);
      if (!result.ok || !result.body || !result.contentType) {
        res.status(result.status).json({ error: result.error || "photo_proxy_failed" });
        return;
      }
      res.setHeader("Content-Type", result.contentType);
      res.setHeader("Cache-Control", "public, max-age=86400");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.status(200).send(Buffer.from(result.body));
    })
  );
  const photoSearchCache = /* @__PURE__ */ new Map();
  const photoSearchInflight = /* @__PURE__ */ new Map();
  const PHOTO_SEARCH_CACHE_TTL_MS = 30 * 6e4;
  app.get(
    "/api/photos/search",
    asyncHandler(async (req, res) => {
      const rawQuery = typeof req.query.q === "string" ? req.query.q.trim() : "";
      const rawEan = typeof req.query.ean === "string" ? req.query.ean.trim() : "";
      const packagingRaw = typeof req.query.packaging === "string" ? req.query.packaging.trim() : "auto";
      const category = typeof req.query.category === "string" ? req.query.category.trim() : "";
      const cleanEan = normalizeEan(rawEan);
      const query = sanitizeProductName(rawQuery) || rawQuery;
      if (!query && !cleanEan) {
        res.status(400).json({ ok: false, error: "missing_query", candidates: [] });
        return;
      }
      const packaging = packagingRaw || "auto";
      const cacheKey = `${query.toLowerCase()}|${cleanEan}|${packaging}|${category}`;
      const cached = photoSearchCache.get(cacheKey);
      if (cached && Date.now() - cached.ts < PHOTO_SEARCH_CACHE_TTL_MS) {
        res.setHeader("Cache-Control", "public, max-age=300");
        res.json({ ok: true, candidates: cached.candidates });
        return;
      }
      try {
        let task = photoSearchInflight.get(cacheKey);
        if (!task) {
          const effectiveQuery = packaging !== "auto" ? applyPackagingTagToName(query || cleanEan, packaging) : query || cleanEan;
          const iconKey = resolveIngredientIconKey(effectiveQuery);
          task = (async () => {
            const offCands = await fetchOpenFactsCandidates(
              query || cleanEan,
              cleanEan,
              effectiveQuery,
              iconKey,
              category,
              globalThis.fetch,
              true
            );
            const hasStrong = offCands.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.7);
            const wikiCands = hasStrong ? [] : await fetchWikipediaFoodPhotoCandidates(query || cleanEan, iconKey, globalThis.fetch);
            const dedupByUrl = /* @__PURE__ */ new Map();
            for (const c of [...offCands, ...wikiCands]) {
              if (!c.imageUrl || c.nonFoodMismatch || c.score < 0.28) continue;
              const prev = dedupByUrl.get(c.imageUrl);
              if (!prev || c.score > prev.score) dedupByUrl.set(c.imageUrl, c);
            }
            const sorted = Array.from(dedupByUrl.values()).sort((a, b) => b.score - a.score).slice(0, 8);
            const checks = await Promise.all(
              sorted.map(async (cand) => ({
                cand,
                reachable: await probeImageReachable(cand.imageUrl || "")
              }))
            );
            const reachable2 = checks.filter((x) => x.reachable).map((x) => x.cand);
            if (photoSearchCache.size >= 500) {
              const firstKey = photoSearchCache.keys().next().value;
              if (firstKey !== void 0) photoSearchCache.delete(firstKey);
            }
            photoSearchCache.set(cacheKey, { ts: Date.now(), candidates: reachable2 });
            return reachable2;
          })().finally(() => {
            photoSearchInflight.delete(cacheKey);
          });
          photoSearchInflight.set(cacheKey, task);
        }
        const reachable = await Promise.race([
          task,
          new Promise((resolve) => setTimeout(() => resolve([]), 5500))
        ]);
        res.setHeader("Cache-Control", "public, max-age=300");
        res.json({ ok: true, candidates: reachable });
      } catch {
        res.json({ ok: false, candidates: [] });
      }
    })
  );
  const LOCAL_OCR_ASSET_FILES = {
    "worker.min.js": {
      relPath: "node_modules/tesseract.js/dist/worker.min.js",
      contentType: "application/javascript; charset=utf-8"
    },
    "tesseract-core.wasm.js": {
      relPath: "node_modules/tesseract.js-core/tesseract-core.wasm.js",
      contentType: "application/javascript; charset=utf-8"
    },
    "tesseract-core-lstm.wasm.js": {
      relPath: "node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js",
      contentType: "application/javascript; charset=utf-8"
    },
    "tesseract-core-simd.wasm.js": {
      relPath: "node_modules/tesseract.js-core/tesseract-core-simd.wasm.js",
      contentType: "application/javascript; charset=utf-8"
    },
    "tesseract-core-simd-lstm.wasm.js": {
      relPath: "node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
      contentType: "application/javascript; charset=utf-8"
    },
    "tesseract-core-relaxedsimd.wasm.js": {
      relPath: "node_modules/tesseract.js-core/tesseract-core-relaxedsimd.wasm.js",
      contentType: "application/javascript; charset=utf-8"
    },
    "tesseract-core-relaxedsimd-lstm.wasm.js": {
      relPath: "node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js",
      contentType: "application/javascript; charset=utf-8"
    },
    "deu.traineddata.gz": {
      relPath: "node_modules/@tesseract.js-data/deu/4.0.0_best_int/deu.traineddata.gz",
      contentType: "application/octet-stream"
    },
    "pdf.worker.min.mjs": {
      relPath: "node_modules/pdfjs-dist/build/pdf.worker.min.mjs",
      contentType: "application/javascript; charset=utf-8"
    }
  };
  app.get("/ocr/:asset", (req, res) => {
    const assetName = typeof req.params.asset === "string" ? req.params.asset.trim() : "";
    const spec = Object.prototype.hasOwnProperty.call(LOCAL_OCR_ASSET_FILES, assetName) ? LOCAL_OCR_ASSET_FILES[assetName] : null;
    if (!spec) {
      res.status(404).end();
      return;
    }
    const distAsset = path.resolve(__dirname, "dist", "ocr", assetName);
    const devAsset = path.resolve(__dirname, spec.relPath);
    const chosen = fs.existsSync(distAsset) ? distAsset : devAsset;
    if (!fs.existsSync(chosen)) {
      res.status(404).end();
      return;
    }
    res.setHeader("Content-Type", spec.contentType);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.sendFile(chosen);
  });
  app.post("/api/receipts/parse-text", (req, res) => {
    const body = req.body || {};
    const rawText = typeof body.text === "string" ? body.text.trim() : "";
    if (rawText.length < 4) {
      res.status(400).json({ error: "empty_text", detail: "Bitte den Kassenbon- oder eBon-Text einf\xFCgen." });
      return;
    }
    if (rawText.length > 12e4) {
      res.status(400).json({ error: "text_too_large", detail: "Der eingef\xFCgte Kassenbon-Text ist zu lang." });
      return;
    }
    const text = rawText;
    const hintStore = typeof body.store === "string" ? body.store.trim().slice(0, 40) : "";
    const parsed = parseGermanReceiptText(text, {
      hintStore,
      engine: "deterministic_text"
    });
    res.json({ parsed, rawText: text });
  });
  app.post(
    "/api/receipts/parse-pdf",
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const rawB64 = typeof body.dataBase64 === "string" ? body.dataBase64.trim() : "";
      if (!rawB64) {
        res.status(400).json({ error: "empty_pdf", detail: "Keine PDF-Daten \xFCbermittelt." });
        return;
      }
      const cleanedB64 = rawB64.replace(/^data:application\/pdf;base64,/i, "");
      let pdfBytes;
      try {
        pdfBytes = Buffer.from(cleanedB64, "base64");
      } catch {
        res.status(400).json({ error: "invalid_pdf", detail: "PDF-Daten sind ung\xFCltig." });
        return;
      }
      if (pdfBytes.length < 32 || pdfBytes.length > 10 * 1024 * 1024) {
        res.status(400).json({ error: "invalid_pdf_size", detail: "PDF muss zwischen 32 Bytes und 10 MB gro\xDF sein." });
        return;
      }
      const bytesView = new Uint8Array(pdfBytes);
      if (!hasPdfHeader(bytesView)) {
        res.status(400).json({ error: "not_a_pdf", detail: "Die Datei ist keine g\xFCltige PDF-Datei (%PDF-)." });
        return;
      }
      const hintStore = typeof body.store === "string" ? body.store.trim().slice(0, 40) : "";
      try {
        const extracted = await extractReceiptTextFromPdfBytes(bytesView);
        const parsed = parseGermanReceiptText(extracted.text, {
          hintStore,
          engine: "deterministic_text"
        });
        res.json({
          parsed,
          rawText: extracted.text,
          pageCount: extracted.pageCount
        });
      } catch (err) {
        const detail = err instanceof Error ? err.message : "PDF konnte nicht gelesen werden.";
        res.status(422).json({ error: "pdf_parse_failed", detail });
      }
    })
  );
  app.post(
    "/api/receipts/ocr",
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const rawList = Array.isArray(body.images) ? body.images.slice(0, 4) : [];
      const hintStore = typeof body.store === "string" ? body.store.trim().slice(0, 40) : "";
      const decoded = [];
      for (const item of rawList) {
        if (!item || typeof item.dataUrl !== "string") continue;
        const parsedImg = decodeImageDataUrl(item.dataUrl);
        if (parsedImg && parsedImg.buffer.length <= 8 * 1024 * 1024) {
          decoded.push({
            name: typeof item.name === "string" && item.name ? item.name : "bon.jpg",
            buffer: parsedImg.buffer,
            mime: parsedImg.mime
          });
        }
      }
      if (decoded.length === 0) {
        res.json({ handled: false, reason: "no_images" });
        return;
      }
      try {
        const apiOut = await runExternalReceiptOcrApi(decoded, hintStore);
        if (!apiOut) {
          res.json({ handled: false, reason: "no_server_ocr_configured" });
          return;
        }
        const parsed = parseGermanReceiptText(apiOut.rawText, {
          hintStore,
          engine: "external_ocr_api"
        });
        res.json({
          handled: true,
          provider: apiOut.engineLabel,
          rawText: apiOut.rawText,
          parsed
        });
      } catch (err) {
        const detail = err instanceof Error ? err.message : "OCR-API nicht erreichbar";
        console.warn("External OCR API fallback to browser tesseract:", detail);
        res.json({ handled: false, reason: detail });
      }
    })
  );
  app.get(
    "/api/llm/status",
    asyncHandler(async (_req, res) => {
      const localOllama = resolveLocalOllamaEndpoint();
      if (!localOllama) {
        res.json({
          localLlmAvailable: false,
          provider: "browser-local",
          model: ""
        });
        return;
      }
      try {
        const ping = await fetch(`${localOllama.baseUrl}/api/tags`, {
          signal: AbortSignal.timeout(800)
        });
        res.json({
          localLlmAvailable: ping.ok,
          provider: ping.ok ? "ollama-local" : "browser-local",
          model: ping.ok ? localOllama.model : ""
        });
      } catch {
        res.json({
          localLlmAvailable: false,
          provider: "browser-local",
          model: ""
        });
      }
    })
  );
  app.post(
    "/api/offers/fetch-direct",
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const stores = Array.isArray(body.stores) ? body.stores.map((s) => String(s || "").trim()).filter(Boolean).slice(0, MAX_STORES_PER_REQUEST + 5) : void 0;
      const postalCode = typeof body.postalCode === "string" ? body.postalCode.trim() : "85635";
      const reweMarketId = typeof body.reweMarketId === "string" ? body.reweMarketId.trim() : "";
      const customStores = Array.isArray(body.customStores) ? body.customStores.filter((cs) => Boolean(cs && typeof cs === "object")).slice(0, MAX_CUSTOM_STORES).map((cs) => ({
        name: String(cs.name || "").trim(),
        flyerUrl: typeof cs.flyerUrl === "string" ? cs.flyerUrl.trim() : "",
        searchQuery: typeof cs.searchQuery === "string" ? cs.searchQuery.trim() : ""
      })).filter((cs) => cs.name.length >= 2) : [];
      const abortController = new AbortController();
      const onClose = () => {
        if (!res.writableEnded) {
          abortController.abort();
        }
      };
      res.on("close", onClose);
      try {
        const result = await fetchWeeklyOffersDeterministic({
          stores,
          postalCode,
          reweMarketId,
          customStores,
          bulk: Boolean(body.bulk),
          forceRefresh: Boolean(body.forceRefresh),
          signal: abortController.signal
        });
        if (!res.writableEnded) {
          res.json(result);
        }
      } catch (err) {
        if (!res.writableEnded) {
          const detail = err instanceof Error ? err.message : "Angebotsabruf fehlgeschlagen.";
          res.status(502).json({ error: "offer_fetch_failed", detail });
        }
      } finally {
        res.off("close", onClose);
      }
    })
  );
  app.post(
    "/api/offers/probe",
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const store = typeof body.store === "string" ? body.store.trim() : "";
      if (store.length < 2) {
        res.status(400).json({
          error: "invalid_store",
          detail: "Bitte einen Marktnamen mit mindestens 2 Zeichen angeben."
        });
        return;
      }
      const abortController = new AbortController();
      const onClose = () => {
        if (!res.writableEnded) {
          abortController.abort();
        }
      };
      res.on("close", onClose);
      try {
        const result = await probeOfferSource({
          store,
          flyerUrl: typeof body.flyerUrl === "string" ? body.flyerUrl.trim() : "",
          searchQuery: typeof body.searchQuery === "string" ? body.searchQuery.trim() : "",
          postalCode: typeof body.postalCode === "string" ? body.postalCode.trim() : "85635",
          signal: abortController.signal
        });
        if (!res.writableEnded) {
          res.json(result);
        }
      } catch (err) {
        if (!res.writableEnded) {
          const detail = err instanceof Error ? err.message : "Quellenpr\xFCfung fehlgeschlagen.";
          res.status(502).json({ error: "offer_probe_failed", detail });
        }
      } finally {
        res.off("close", onClose);
      }
    })
  );
  app.get(
    "/api/location/lookup",
    asyncHandler(async (req, res) => {
      const plz = typeof req.query.plz === "string" ? req.query.plz.trim() : "";
      try {
        const result = await lookupPostalCodePreview(plz);
        res.json(result);
      } catch (err) {
        const detail = err instanceof Error ? err.message : "PLZ-Abfrage fehlgeschlagen.";
        const status = /postleitzahl|plz/i.test(detail) ? 400 : 502;
        res.status(status).json({ error: status === 400 ? "invalid_postal_code" : "location_lookup_failed", detail });
      }
    })
  );
  app.get(
    "/api/catalog/barcode/:ean",
    asyncHandler(async (req, res) => {
      const ean = typeof req.params.ean === "string" ? req.params.ean.trim() : "";
      try {
        const result = await lookupBarcodePreview(ean);
        res.json(result);
      } catch (err) {
        const detail = err instanceof Error ? err.message : "Barcode-Abfrage fehlgeschlagen.";
        const status = /barcode|ziffern/i.test(detail) ? 400 : 502;
        res.status(status).json({ error: status === 400 ? "invalid_barcode" : "barcode_lookup_failed", detail });
      }
    })
  );
  app.use("/api/*", (_req, res) => {
    res.status(404).json({ error: "api_not_found", detail: "API-Route nicht gefunden." });
  });
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: {
          server: httpServer
        },
        watch: null
      },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      const indexFile = path.join(distDir, "index.html");
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send("Build output not found.");
      }
    });
  }
  app.use(
    (err, req, res, next) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      const errObj = err;
      if (errObj?.type === "entity.parse.failed" || err instanceof SyntaxError && errObj?.status === 400) {
        res.status(400).json({ error: "invalid_json", detail: "Ung\xFCltiges JSON in der Anfrage." });
        return;
      }
      if (errObj?.type === "entity.too.large" || errObj?.status === 413) {
        res.status(413).json({ error: "payload_too_large", detail: "Anfrage \xFCberschreitet das Gr\xF6\xDFenlimit." });
        return;
      }
      console.error(`[server] Unhandled error on ${req.method} ${req.originalUrl}:`, err);
      const status = typeof errObj?.statusCode === "number" && errObj.statusCode >= 400 ? errObj.statusCode : 500;
      res.status(status).json({
        error: "internal_server_error",
        detail: "Unerwarteter Serverfehler. Bitte kurz erneut versuchen."
      });
    }
  );
  httpServer.requestTimeout = 18e4;
  httpServer.headersTimeout = 6e4;
  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[server] ${signal} received, closing HTTP server gracefully...`);
    const forceTimer = setTimeout(() => {
      process.exit(0);
    }, 5e3);
    forceTimer.unref();
    httpServer.close(() => {
      clearTimeout(forceTimer);
      process.exit(0);
    });
  };
  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`SparK\xFCche server listening on http://0.0.0.0:${PORT}`);
  });
}
process.on("unhandledRejection", (reason) => {
  console.error("[server] Unhandled promise rejection:", reason);
});
process.on("uncaughtException", (err) => {
  console.error("[server] Uncaught exception:", err);
  setTimeout(() => process.exit(1), 250).unref();
});
createServer().catch((err) => {
  console.error("[server] Fatal startup error:", err);
  process.exit(1);
});
