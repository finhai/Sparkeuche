// server.ts
import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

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
var SNACK_KEYWORDS = [
  "chips",
  "flips",
  "schokolade",
  "keks",
  "kekse",
  "haribo",
  "gummib\xE4rchen",
  "riegel",
  "popcorn",
  "cola",
  "fanta",
  "sprite",
  "limo",
  "energy drink",
  "eistee",
  "bier",
  "radler",
  "wein",
  "prosecco"
];
var HOUSEHOLD_KEYWORDS = [
  "waschmittel",
  "weichsp\xFCler",
  "sp\xFClmaschinentabs",
  "geschirrsp\xFCltabs",
  "sp\xFClmittel",
  "klarsp\xFCler",
  "reiniger",
  "entkalker",
  "toilettenpapier",
  "klopapier",
  "k\xFCchenrolle",
  "taschent\xFCcher",
  "m\xFCllbeutel",
  "gefrierbeutel",
  "alufolie",
  "frischhaltefolie",
  "backpapier",
  "schwamm",
  "mikrofasertuch"
];
var DRUGSTORE_KEYWORDS = [
  "shampoo",
  "sp\xFClung",
  "duschgel",
  "duschbad",
  "seife",
  "zahnpasta",
  "zahnb\xFCrste",
  "mundsp\xFClung",
  "deo",
  "deodorant",
  "bodylotion",
  "creme",
  "sonnencreme",
  "rasierer",
  "windeln",
  "feuchtt\xFCcher",
  "wattepads",
  "parf\xFCm"
];
var KITCHEN_HOME_KEYWORDS = [
  "bratpfanne",
  "pfanne",
  "kochtopf",
  "topfset",
  "auflaufform",
  "backform",
  "schneidebrett",
  "kochmesser",
  "vorratsdose",
  "frischhaltedose",
  "trinkflasche",
  "thermoskanne",
  "wasserkocher",
  "toaster",
  "mixer",
  "airfryer",
  "hei\xDFluftfritteuse",
  "kaffeemaschine",
  "bettw\xE4sche",
  "handtuch",
  "duschtuch",
  "kissen",
  "decke",
  "duftkerze"
];
var TECH_LEISURE_KEYWORDS = [
  "batterien",
  "batterie",
  "akku",
  "powerbank",
  "ladekabel",
  "usb-c",
  "ladeger\xE4t",
  "steckdosenleiste",
  "gl\xFChbirne",
  "led-lampe",
  "kopfh\xF6rer",
  "werkzeug",
  "schrauber",
  "bohrer",
  "katzenfutter",
  "katzenstreu",
  "hundefutter",
  "tiernahrung",
  "blumenerde",
  "blumentopf",
  "pflanze",
  "d\xFCnger",
  "socken",
  "t-shirt",
  "jacke",
  "pullover",
  "rucksack"
];
var COMPOUND_ICON_RULES = [
  [["tomatenmark (dose)", "tomatenmark dose", "dose tomatenmark"], "tomato_can"],
  [["tomatenmark", "tomato paste", "dreifach konzentriert", "3-fach konzentriert"], "tomato_paste"],
  [["dosentomaten", "gehackte tomaten", "st\xFCckige tomaten", "polpa", "pizzatomaten"], "tomato_can"],
  [["tomatensauce", "tomatenso\xDFe", "nudelsauce", "bolognese", "sugo", "passata", "passierte tomaten"], "sauce_pot"],
  [["chili\xF6l", "chilioel", "knoblauch\xF6l", "kr\xE4uter\xF6l", "sesam\xF6l", "oliven\xF6l", "raps\xF6l", "sonnenblumen\xF6l"], "oil"],
  [["paprikapulver", "knoblauchpulver", "chilipulver", "chiliflocken", "currypulver", "salz", "pfeffer", "br\xFChe", "gew\xFCrz"], "salt"],
  [["joghurt eis", "joghurteis", "fruchteis", "milcheis", "speiseeis", "eiscreme"], "frozen"],
  [["frischk\xE4se", "h\xFCttenk\xE4se", "ricotta", "mascarpone", "schmand", "cr\xE8me fra\xEEche", "quark", "sahne", "joghurt", "skyr"], "cream_dairy"],
  [["erdnussbutter", "erdnussmus", "mandelmus", "tahini", "n\xFCsse", "mandeln", "cashews", "waln\xFCsse"], "nuts"],
  [["sojasauce", "sojaso\xDFe", "teriyaki", "essig", "balsamico", "sriracha"], "sauce_bottle"],
  [["wasabi", "senf", "mayonnaise", "mayo", "remoulade", "currypaste"], "tube_condiment"],
  [["ketchup", "bbq sauce", "sweet chili"], "bottle"],
  [["spaghetti", "penne", "fusilli", "rigatoni", "pasta", "nudeln", "ramen", "udon"], "pasta"],
  [["basmati", "jasminreis", "risotto", "reis"], "rice"],
  [["kartoffel", "s\xFC\xDFkartoffel", "pommes", "gnocchi"], "potato"],
  [["tomate", "cherrytomate", "rispentomate"], "tomato"],
  [["zwiebel", "schalotte", "fr\xFChlingszwiebel", "lauch", "porree"], "onion"],
  [["knoblauch"], "garlic"],
  [["paprika", "chili", "peperoni"], "pepper"],
  [["karotte", "m\xF6hre"], "carrot"],
  [["gurke", "zucchini"], "cucumber"],
  [["brokkoli", "blumenkohl", "spinat", "salat", "rucola", "pak choi", "kohl"], "greens"],
  [["champignon", "shiitake", "pilz"], "mushroom"],
  [["apfel", "birne", "banane", "avocado", "zitrone", "limette", "orange", "beeren", "erdbeer", "traube"], "fruit"],
  [["hafermilch", "haferdrink", "sojamilch", "mandelmilch", "milch", "kokosmilch", "kokosnuss-milch", "kokosnussmilch"], "milk"],
  [["gouda", "mozzarella", "m\xF6zzarelli", "mozzarelli", "parmesan", "cheddar", "feta", "emmental", "k\xE4se"], "cheese"],
  [["butter", "margarine"], "butter"],
  [["freilandeier", "bio-eier", "eier", "ei"], "egg"],
  [["tofu", "tempeh", "seitan"], "tofu"],
  [["h\xE4hnchen", "pute", "hackfleisch", "rind", "schwein", "wurst", "schinken", "speck", "bacon", "salami"], "meat"],
  [["lachs", "thunfisch", "fisch", "garnele", "forelle"], "fish"],
  [["brot", "toast", "br\xF6tchen", "semmel", "baguette", "wrap", "tortilla", "brezel"], "bread"],
  [["linse", "kichererbse", "bohne", "kidney", "mais", "erbse"], "legumes"],
  [["mehl", "haferflocken", "zucker", "m\xFCsli", "backpulver"], "flour"],
  [["kaffee", "espresso", "cappuccino", "kaffeebohnen", "tee", "matcha"], "coffee"],
  [["tiefk\xFChl", "tk-", "pizza", "fischst\xE4bchen", "speiseeis", "eiscreme", "joghurt eis", "joghurteis", "fruchteis", "milcheis"], "frozen"],
  [["chips", "flips", "schokolade", "pralinen", "keks", "cookie", "riegel", "gummib\xE4rchen", "haribo", "popcorn"], "snack"],
  [["cola", "fanta", "sprite", "limo", "saft", "schorle", "bier", "radler", "wein", "prosecco", "wasser", "eistee"], "drink"],
  [HOUSEHOLD_KEYWORDS, "household"],
  [DRUGSTORE_KEYWORDS, "drugstore"],
  [["bratpfanne", "pfanne", "kochtopf", "topfset", "auflaufform", "backform", "schneidebrett", "kochmesser", "vorratsdose", "frischhaltedose", "thermoskanne", "trinkflasche", "wasserkocher", "toaster", "mixer", "airfryer", "hei\xDFluftfritteuse", "kaffeemaschine"], "kitchenware"],
  [["batterien", "batterie", "akku", "powerbank", "ladekabel", "usb-c", "ladeger\xE4t", "steckdosenleiste", "gl\xFChbirne", "leuchtmittel", "led-lampe", "led-birne", "kopfh\xF6rer", "werkzeug", "schrauber", "bohrer"], "electronics"],
  [["katzenfutter", "katzenstreu", "hundefutter", "tiernahrung"], "pet"],
  [["bettw\xE4sche", "handtuch", "duschtuch", "kissen", "decke", "socken", "t-shirt", "jacke", "pullover"], "textile"],
  [["blumenerde", "blumentopf", "pflanze", "d\xFCnger", "gie\xDFkanne", "garten"], "garden"]
];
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
function resolveIngredientIconKey(name) {
  const low = sanitizeProductName(name).toLowerCase();
  if (!low) return "pantry_generic";
  if (low.includes("tomatenmark") && /\b(dose|tin|konserve)\b/.test(low)) {
    return "tomato_can";
  }
  for (const [keywords, key] of COMPOUND_ICON_RULES) {
    for (const kw of keywords) {
      if (kw.length <= 2) {
        if (new RegExp(`\\b${kw}\\b`, "i").test(low)) return key;
      } else if (low.includes(kw)) {
        return key;
      }
    }
  }
  return "pantry_generic";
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
function sanitizeAmountLabel(amount, fallbackName = "") {
  const existing = extractFillTag(amount || "");
  let base = (amount || "").replace(FILL_RE, " ").replace(/\(\s*\)/g, "").replace(/(?:€|eur|euro)\s*[x×*]?/gi, " ").replace(/^[·,|/\-\s]+|[·,|/\-\s]+$/g, "").replace(/\s+/g, " ").trim();
  base = base.replace(/(\d)\s*(G|KG|ML|L)\b/g, (_, d, u) => `${d} ${u.toLowerCase()}`).replace(/(\d)(g|kg|ml|l)\b/g, "$1 $2");
  if (/^\d{1,4}[.,]\d{1,3}$/.test(base)) {
    base = extractPackAmountFromName(fallbackName) || (existing ? "" : "1 Stk.");
  }
  if (base && existing) return `${base} (${existing})`;
  return base || existing;
}
function storeMatches(offerStore, filterStore) {
  const norm = (s) => (s || "").trim().toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
  const compact = (s) => norm(s).replace(/[\s\-_'’./]+/g, "");
  const a = norm(offerStore);
  const b = norm(filterStore);
  if (!b || b === "alle") return true;
  if (a === b || compact(offerStore) === compact(filterStore)) return true;
  if (a === "aldi" && (b === "aldi sued" || b === "aldi nord") || b === "aldi" && (a === "aldi sued" || a === "aldi nord")) {
    return true;
  }
  const ca = compact(offerStore);
  const cb = compact(filterStore);
  if (ca.includes("goasia") && cb.includes("goasia")) return true;
  if (ca.includes("vinhloi") && cb.includes("vinhloi")) return true;
  if (ca.includes("henglong") && cb.includes("henglong")) return true;
  if (ca.includes("mixmarkt") && cb.includes("mixmarkt")) return true;
  if (ca.includes("denns") && cb.includes("denns")) return true;
  if (ca.includes("biocompany") && cb.includes("biocompany")) return true;
  if (ca.includes("vollcorner") && cb.includes("vollcorner")) return true;
  if (ca.includes("netto") && cb.includes("netto")) {
    const aScottie = a.includes("scottie") || a.includes("schwarz");
    const bScottie = b.includes("scottie") || b.includes("schwarz");
    const aMarken = a.includes("marken");
    const bMarken = b.includes("marken");
    if (aScottie && bMarken || bScottie && aMarken) return false;
    return true;
  }
  if ((a === "dm" || a.includes("dm-drogerie") || a.includes("dm drogerie")) && (b === "dm" || b.includes("dm-drogerie") || b.includes("dm drogerie"))) {
    return true;
  }
  return false;
}
function computeDiscountPercent(price, originalPrice) {
  if (!originalPrice || !Number.isFinite(originalPrice) || originalPrice <= price || price <= 0) {
    return 0;
  }
  return Math.round((originalPrice - price) / originalPrice * 100);
}
function deriveOfferCategory(product, rawCategory = "", unit = "") {
  const low = rawCategory.trim().toLowerCase();
  const combined = `${product} ${unit}`.toLowerCase();
  if (low.includes("haushalt") || low.includes("reinig")) return "Haushalt & Reinigung";
  if (low.includes("drogerie") || low.includes("pflege") || low.includes("kosmetik")) return "Drogerie & Pflege";
  if (low.includes("k\xFCche") || low.includes("kueche") || low.includes("wohnen")) return "K\xFCche & Wohnen";
  if (low.includes("technik") || low.includes("freizeit") || low.includes("garten") || low.includes("non-food")) {
    return "Technik, Freizeit & Sonstiges";
  }
  if (HOUSEHOLD_KEYWORDS.some((kw) => combined.includes(kw))) return "Haushalt & Reinigung";
  if (DRUGSTORE_KEYWORDS.some((kw) => combined.includes(kw))) return "Drogerie & Pflege";
  if (KITCHEN_HOME_KEYWORDS.some((kw) => combined.includes(kw))) return "K\xFCche & Wohnen";
  if (TECH_LEISURE_KEYWORDS.some((kw) => combined.includes(kw))) return "Technik, Freizeit & Sonstiges";
  if (low === "snacks & getr\xE4nke" || low === "snacks" || low === "getr\xE4nke") {
    return "Snacks & Getr\xE4nke";
  }
  if (SNACK_KEYWORDS.some((kw) => combined.includes(kw))) {
    return "Snacks & Getr\xE4nke";
  }
  return "Kochen";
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
var RECEIPT_NOISE_RE = /(kasse\s*\d*|kassierer(?:in)?|kassiererin\*in|bediener|terminal|kartenzahlung|girocard|maestro|ec[-\s]*beleg|kunden?[-\s]*beleg|kunde[-\s]*billeg|zahlungsbeleg|beleg[-\s]*nr|bon[-\s]*nr|tse[-\s]*(?:signatur|nr|transaktion)?|ust[-\s]*id|steuernr|summe\s+eur|zwischensumme|rückgeld|bar\s+eur|geg\.?\s*bar|aufnahme-\d|img[_-]?\d|scan[_-]?\d|\.(?:jpe?g|png|webp|heic)\b)/i;
var CANONICAL_RECEIPT_STORES = [
  [/\bedeka\b|e\s*[-\s]?center|marktkauf/i, "Edeka"],
  [/\brewe\b/i, "Rewe"],
  [/aldi\s*s(ü|ue)d/i, "Aldi S\xFCd"],
  [/aldi\s*nord/i, "Aldi Nord"],
  [/\baldi\b/i, "Aldi S\xFCd"],
  [/\blidl\b/i, "Lidl"],
  [/\bpenny\b/i, "Penny"],
  [/\bkaufland\b/i, "Kaufland"],
  [/netto\s*marken[-\s]*discount/i, "Netto Marken-Discount"],
  [/netto\s*city/i, "Netto Marken-Discount"],
  [/\bnetto\b/i, "Netto Marken-Discount"],
  [/\bdm\b[-\s]*(?:drogerie|markt)?/i, "dm"],
  [/\brossmann\b/i, "Rossmann"],
  [/\bmüller\b|\bmueller\b/i, "M\xFCller"],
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
function isReceiptNoiseLabel(text) {
  const clean = (text || "").trim();
  if (!clean) return true;
  if (clean.length <= 2) return true;
  if (/^[\d\s.,:/-]+$/.test(clean)) return true;
  return RECEIPT_NOISE_RE.test(clean);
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
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength > maxBytes) {
        throw new Error(`Antwort \xFCberschreitet Gr\xF6\xDFenlimit (${Math.round(maxBytes / (1024 * 1024))} MB).`);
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
    const product = brandName && !rawName.toLowerCase().includes(brandName.toLowerCase()) ? `${brandName} ${rawName}` : rawName;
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
    const rawCat = catPaths.map((c) => c && typeof c === "object" ? String(c.name || "") : "").filter(Boolean).join(" ");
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
  const brand = String(brandObj?.name || "").trim();
  const prodName = String(prodObj?.name || "").trim();
  const desc = String(raw.description || "").trim();
  const baseTitle = prodName || desc;
  if (!baseTitle) return null;
  const product = brand && !baseTitle.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${baseTitle}` : baseTitle;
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
  const rawCat = categories[0] && typeof categories[0] === "object" ? String(categories[0].name || "") : "";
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
      const product = brand && !rawName.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${rawName}` : rawName;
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
function deduplicateStoreOffers(rawOffers, store, weekKey, cap = 900) {
  const deduped = [];
  const indexByKey = /* @__PURE__ */ new Map();
  const bestImageByItemPrice = /* @__PURE__ */ new Map();
  for (const raw of rawOffers) {
    const product = raw.product.trim();
    if (!product || raw.price <= 0) continue;
    const itemPriceKey = `${raw.store.toLowerCase()}::${product.toLowerCase()}::${raw.price.toFixed(2)}`;
    if (scoreOfferImageUrl(raw.imageUrl) > scoreOfferImageUrl(bestImageByItemPrice.get(itemPriceKey))) {
      if (raw.imageUrl) bestImageByItemPrice.set(itemPriceKey, raw.imageUrl);
    }
    const key = `${itemPriceKey}::${raw.unit.toLowerCase()}`;
    const existingIdx = indexByKey.get(key);
    if (existingIdx !== void 0) {
      const existing = deduped[existingIdx];
      if (raw.imageUrl && scoreOfferImageUrl(raw.imageUrl) > scoreOfferImageUrl(existing.imageUrl)) {
        existing.imageUrl = raw.imageUrl;
      }
      if (!existing.basePrice && raw.basePrice) existing.basePrice = raw.basePrice;
      if (!existing.validFrom && raw.validFrom) existing.validFrom = raw.validFrom;
      if (!existing.validUntil && raw.validUntil) existing.validUntil = raw.validUntil;
      if (!existing.saleLabel && raw.saleLabel) existing.saleLabel = raw.saleLabel;
      if (!existing.originalPrice && raw.originalPrice && raw.originalPrice > existing.price) {
        existing.originalPrice = raw.originalPrice;
      }
      continue;
    }
    if (deduped.length >= cap) break;
    indexByKey.set(key, deduped.length);
    deduped.push({
      ...raw,
      id: buildOfferId(store, weekKey, deduped.length, product)
    });
  }
  for (const entry of deduped) {
    const itemPriceKey = `${entry.store.toLowerCase()}::${entry.product.toLowerCase()}::${entry.price.toFixed(2)}`;
    const best = bestImageByItemPrice.get(itemPriceKey);
    if (best && scoreOfferImageUrl(best) > scoreOfferImageUrl(entry.imageUrl)) {
      entry.imageUrl = best;
    }
  }
  return deduped;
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
  const settled = await Promise.all(matchingAdapters.map((adapter) => adapter.fetch(ctx)));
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
  return {
    offers: allOffers,
    report: {
      week_key: weekKey,
      fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
      total: allOffers.length,
      cached_images: allOffers.filter((o) => Boolean(o.imageUrl)).length,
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
  [/\bGESCHIRRT\.?\b/gi, "Geschirrsp\xFCltabs"]
];
var PAYMENT_SLIP_MARKER_RE = /(kunden?[-\s]*beleg|kunde[-\s]*billeg|zahlungsbeleg|ec[-\s]*cash|girocard|kontaktlos|autorisierung|vu[-\s]*nummer|terminal[-\s]*id|a\.?i\.?d\.?\s*:)/i;
var HEADER_SKIP_RE = /^(?:kasse\b|kassierer|bediener|filiale\b|markt\s*\d|tel\.?|telefon|fax|www\.|http|steuernr|ust[-\s]*id|uid\b|datum\b|uhrzeit\b|bon[-\s]*nr|beleg[-\s]*nr|tse\b|signatur|seriennr|transaktion|vielen\s+dank|danke\s+für|öffnungszeiten|mo[-\s]*sa|gmbh|ohg|kg\b|ag\b|str\.|straße|platz\b|plz\b|\d{5}\s+[a-zäöüß])/i;
var TOTAL_LINE_RE = /\b(?:summe|gesamtbetrag|gesamt|zu\s+zahlen|endbetrag|rechnungsbetrag|total|bar\s+eur|ec[-\s]*zahlung|kartenzahlung|betrag\s+eur)\b/i;
var TAX_OR_CHANGE_RE = /\b(?:zwischensumme|mwst|ust\b|steuer|netto|brutto|rückgeld|wechselgeld|geg\.?\s*bar|gegeben|eur\s*=\s*|punkte|payback|deutschlandcard|edeka\s*genuss|bonus|rabattaktion)\b/i;
var EXCLUDED_DEPOSIT_OR_FEE_RE = /\b(?:pfand|leergut|einwegpfand|mehrwegpfand|pfandrückgabe|pfandbon|tragetasche|papiertüte|papiertasche|einkaufstasche|beutel|kühlbox|rabatt|sofortrabatt|coupon|gutschein|preisnachlass|storno|preiskorrektur|mitarbeiter[-\s]*rabatt)\b/i;
var NON_FOOD_EXCLUDE_RE = /\b(?:toilettenpapier|küchenrolle|spülmittel|geschirrspül|waschmittel|weichspüler|duschgel|shampoo|zahnpasta|deo\b|rasier|müllbeutel|backpapier|alufolie|frischhalte|kerze|batterie|katzenfutter|hundefutter|katzenstreu|zeitschrift|magazin|tabak|zigarette|briefmarke|telefonkarte)\b/i;
var SNACKS_DRINKS_RE = /\b(?:chips|flips|nachos|erdnüsse|salzstangen|schokolade|schoko|praline|kekse|keks|gummibär|haribo|bonbon|riegel|eis\b|speiseeis|nutella|cola|fanta|sprite|limonade|eistee|energy|red\s*bull|saft|schorle|wasser|sprudel|mineralwasser|bier|pils|weizen|wein|sekt|prosecco|kaffee|espresso|cappuccino|kakao)\b/i;
var OTHER_BAKERY_RE = /\b(?:brötchen|croissant|laugenstange|brezel|berliner|kuchen|teilchen|schnecke|baguette|ciabatta|bäcker)\b/i;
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
  const match = name.match(/\b(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|stk\.?|st\.?|stück|er|pack|beutel|dose|glas)\b/i);
  if (!match) {
    return { cleanName: name, amount: "1 Stk." };
  }
  const unitRaw = match[2].toLowerCase().replace(".", "");
  const unit = unitRaw === "st" || unitRaw === "stk" || unitRaw === "st\xFCck" ? "Stk." : unitRaw === "kg" ? "kg" : unitRaw === "g" ? "g" : unitRaw === "ml" ? "ml" : unitRaw === "l" ? "l" : unitRaw;
  return {
    cleanName: name,
    amount: `${match[1]} ${unit}`
  };
}
function classifyReceiptItemCategory(name) {
  const low = (sanitizeProductName(name) || name).toLowerCase();
  if (NON_FOOD_EXCLUDE_RE.test(low)) {
    return { category: "Haushalt & Drogerie", shelfLifeDays: 365 };
  }
  if (/\b(?:tiefkühl|\btk\b|pizza|pommes|beeren\s*mix|spinat\s*tk|erbsen\s*tk|fischstäbchen|gyoza|joghurt\s*eis|joghurteis|fruchteis|milcheis|speiseeis|eiscreme)\b/i.test(
    low
  )) {
    return { category: "Tiefk\xFChl", shelfLifeDays: 120 };
  }
  if (/\b(?:tomate|gurke|salat|paprika|karotte|möhre|zwiebel|knoblauch|kartoffel|brokkoli|blumenkohl|zucchini|aubergine|pilz|champignon|apfel|äpfel|banane|zitrone|orange|beere|erdbeere|avocado|ingwer|petersilie|basilikum|schnittlauch|rucola|spinat|lauch|porree)\b/i.test(
    low
  )) {
    return { category: "Frisch & Gem\xFCse", shelfLifeDays: 6 };
  }
  if (/\b(?:milch|h-milch|haferdrink|sojadrink|mandeldrink|joghurt|quark|sahne|schlagsahne|crème|creme\s*fraiche|schmand|butter|margarine|käse|gouda|mozzarella|mözzarelli|mozzarelli|frischkäse|parmesan|emmentaler|feta|tofu|fleisch|hähnchen|hühnchen|pute|rind|schwein|hack|wurst|schinken|speck|bacon|salami|lachs|fisch|ei\b|eier|freiland)\b/i.test(
    low
  )) {
    return { category: "K\xFChlung (Milch/Fleisch/Tofu)", shelfLifeDays: 8 };
  }
  if (/\b(?:sojasauce|sriracha|teriyaki|sesamöl|kokosmilch|curry|kimchi|miso|nori|udon|ramen|reisnudeln|gochujang|wasabi)\b/i.test(
    low
  )) {
    return { category: "Asia / Spezial", shelfLifeDays: 180 };
  }
  if (SNACKS_DRINKS_RE.test(low)) {
    if (/\b(?:cola|fanta|sprite|limonade|eistee|energy|saft|schorle|wasser|sprudel|bier|wein|sekt|prosecco)\b/i.test(low)) {
      return { category: "Getr\xE4nke", shelfLifeDays: 90 };
    }
    return { category: "Snacks & S\xFC\xDFes", shelfLifeDays: 60 };
  }
  if (OTHER_BAKERY_RE.test(low) || /\b(?:brot|vollkornbrot|toast)\b/i.test(low)) {
    return { category: "Backwaren & Sonstiges", shelfLifeDays: 5 };
  }
  return { category: "Trocken & Konserven", shelfLifeDays: 180 };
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
  const cleaned = line.replace(/\s+(?:eur|euro)\s*$/i, "").replace(/\s+[AB12*]{1,2}\s*$/i, "").trim();
  const match = cleaned.match(/^(.+?)\s+(-?\d{1,4}[.,]\d{2})\s*$/);
  if (!match) return null;
  let itemText = match[1].trim();
  const priceEur = parseGermanNumber(match[2]);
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
function parseGermanReceiptText(rawText, opts) {
  const rawLines = (rawText || "").replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const engine = opts?.engine ?? "deterministic_text";
  const headerSlice = rawLines.slice(0, 8).join(" ");
  const fullJoined = rawLines.join(" ");
  let detectedStore = sanitizeReceiptStoreLabel(headerSlice, opts?.hintStore || "", []);
  if (detectedStore === "Unbekannter Markt") {
    detectedStore = sanitizeReceiptStoreLabel(fullJoined, opts?.hintStore || "", []);
  }
  let printedTotalEur = null;
  let paymentSlipSignalCount = 0;
  for (const line of rawLines) {
    if (PAYMENT_SLIP_MARKER_RE.test(line)) {
      paymentSlipSignalCount += 1;
    }
    if (TOTAL_LINE_RE.test(line)) {
      const m = line.match(/(\d{1,4}[.,]\d{2})/);
      if (m) {
        const val = parseGermanNumber(m[1]);
        if (val > 0 && (printedTotalEur === null || /\b(?:summe|zu\s+zahlen|gesamtbetrag)\b/i.test(line))) {
          printedTotalEur = val;
        }
      }
    }
  }
  const items = [];
  const excludedReasons = /* @__PURE__ */ new Set();
  let pendingQty = null;
  let pendingNameWithoutPrice = "";
  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i];
    if (line.length < 2) continue;
    if (TOTAL_LINE_RE.test(line) || TAX_OR_CHANGE_RE.test(line) || PAYMENT_SLIP_MARKER_RE.test(line)) {
      pendingQty = null;
      pendingNameWithoutPrice = "";
      continue;
    }
    const qtySpec = parseQtyMultiplierLine(line);
    if (qtySpec) {
      const prev = items.length > 0 ? items[items.length - 1] : null;
      const matchesPrevTotal = prev !== null && qtySpec.expectedTotalEur !== void 0 && Math.abs(prev.priceEur - qtySpec.expectedTotalEur) <= 0.04;
      if (prev && pendingNameWithoutPrice === "" && matchesPrevTotal) {
        prev.quantity = qtySpec.quantity;
        if (qtySpec.amountHint && prev.amount === "1 Stk.") {
          prev.amount = qtySpec.amountHint;
        }
      } else {
        pendingQty = qtySpec;
      }
      continue;
    }
    const trailing = extractTrailingPriceLine(line);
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
    const expanded = expandReceiptAbbreviations(rawName);
    if (expanded.length < 2 || /^\d+[.,]?\d*$/.test(expanded)) {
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
  const isPaymentSlipOnly = items.length === 0 && paymentSlipSignalCount >= 1;
  let confidence = "low";
  if (items.length >= 2) {
    if (printedTotalEur === null || Math.abs(printedTotalEur - parsedItemsTotalEur) <= Math.max(2.5, printedTotalEur * 0.25)) {
      confidence = "high";
    } else {
      confidence = "medium";
    }
  } else if (items.length === 1) {
    confidence = "medium";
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
    rawLineCount: rawLines.length
  };
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var PORT = Number(process.env.PORT || 3e3);
var isProduction = process.env.NODE_ENV === "production";
function decodeImageDataUrl(dataUrl) {
  const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) return null;
  try {
    return { mime: m[1], buffer: Buffer.from(m[2], "base64") };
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
      for (let poll = 0; poll < 15; poll += 1) {
        await new Promise((r) => setTimeout(r, 900));
        const pollRes = await fetch(opLoc, {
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
  app.use(express.json({ limit: "12mb" }));
  app.post("/api/receipts/parse-text", (req, res) => {
    const body = req.body || {};
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (text.length < 4) {
      res.status(400).json({ error: "empty_text", detail: "Bitte den Kassenbon- oder eBon-Text einf\xFCgen." });
      return;
    }
    const hintStore = typeof body.store === "string" ? body.store.trim().slice(0, 40) : "";
    const parsed = parseGermanReceiptText(text, {
      hintStore,
      engine: "deterministic_text"
    });
    res.json({ parsed, rawText: text });
  });
  app.post("/api/receipts/ocr", async (req, res) => {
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
  });
  app.get("/api/llm/status", async (_req, res) => {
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
  });
  app.post("/api/meal-plan/chat", async (req, res) => {
    const localOllama = resolveLocalOllamaEndpoint();
    if (!localOllama) {
      res.status(503).json({
        error: "online_llm_disabled",
        detail: "Online-LLMs sind deaktiviert. Es werden ausschlie\xDFlich lokale Ollama-Modelle oder der integrierte lokale Planer genutzt."
      });
      return;
    }
    const body = req.body || {};
    const message = String(body.message || "").trim();
    if (!message) {
      res.status(400).json({ error: "empty_message", detail: "Nachricht darf nicht leer sein." });
      return;
    }
    const ctx = body.context || {};
    const history = Array.isArray(body.history) ? body.history.slice(-12) : [];
    const systemInstruction = [
      'Du bist der pers\xF6nliche K\xFCchen- & Wochenplan-Berater in SparK\xFCche (immer per "Du", herzlich, konkret, alltagstauglich).',
      "F\xFChre ein echtes Planungsgespr\xE4ch mit dem Nutzer statt blind einen Plan aufzuzwingen:",
      "- Wenn der Nutzer erst Ideen sucht, Einschr\xE4nkungen nennt oder unsicher ist, stelle 1\u20132 gezielte R\xFCckfragen (z. B. volle Tage, G\xE4ste, Reste-Wunsch, Lust auf bestimmte K\xFCche) und biete erste Optionen an.",
      "- Wenn du konkrete Gerichte oder Tages\xE4nderungen vorschl\xE4gst, liefere sie sauber strukturiert in `proposedDays` (mit exakt denselben `day`- und `dateIso`-Werten aus dem Kontext). Du kannst nur 1\u20133 ge\xE4nderte Tage ODER alle 7 Tage liefern.",
      "- Priorisiere zuerst bald ablaufende (`Kritisch (1-2 Tage)`, `Bald (diese Woche)`) und bereits angebrochene Vorr\xE4te, sowie vorhandene `cookedComponents` (Vorgekochtes).",
      '- Beachte streng: Ern\xE4hrungsform, Abneigungen (`dislikes`), ausgeschlossene Zutaten (`excludedItems`), gesperrte Kalendertage (`gesperrteKalendertage` -> immer `mealTitle: ""`, `note: "Ausw\xE4rts / Abwesend"`) und verf\xFCgbare Zeit (`maxPrepMinutes`).',
      "Nutze bevorzugt die bereits vorgefilterten `relevanteAngebote` (inkl. \u2605 Favoriten & Entfernung) und `vorgescorerRezepte` als kompakte Ideen-Anker. Beachte `essenszeiten` f\xFCr kurze Arbeitstags-Mittagessen & nahrhaftes Abendessen.",
      "- Halte `reply` angenehm lesbar (2\u20135 S\xE4tze oder kurze Aufz\xE4hlung) und gib 2\u20134 passende `followUpChips` als schnelle Antworten.",
      "- Antworte ausschlie\xDFlich als g\xFCltiges JSON-Objekt mit den Feldern: reply (string), followUpChips (string[]), optional weekSummary (string), optional proposedDays (Array), optional shoppingSuggestions (Array)."
    ].join("\n");
    const contextPayload = {
      heute: ctx.todayIso || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
      aktuelleWoche: ctx.mealPlan || {},
      vorratPriorisiert: (ctx.inventory || []).slice(0, 22),
      vorgekochteKomponenten: (ctx.cookedComponents || []).slice(0, 8),
      relevanteAngebote: (ctx.offers || []).slice(0, 12),
      vorgescorerRezepte: (ctx.preScoredIdeas || []).slice(0, 5),
      essenszeiten: ctx.enabledSlots || [],
      lieblingsmaerkte: ctx.favoritePlaces || [],
      gesperrteKalendertage: ctx.lockedCalendarDays || [],
      einstellungen: ctx.preferences || {},
      ausgeschlosseneZutaten: ctx.excludedItems || [],
      kalenderTage: ctx.calendarDays || []
    };
    const messages = [
      { role: "system", content: systemInstruction },
      {
        role: "user",
        content: `Aktueller Haushalts-Kontext (JSON):
${JSON.stringify(contextPayload)}`
      },
      {
        role: "assistant",
        content: JSON.stringify({
          reply: "Alles klar, ich habe deinen Vorrat, die Termine und Angebote im Blick. Was steht diese Woche an?",
          followUpChips: ["Dringende Vorr\xE4te verbrauchen", "Schnelle Woche (< 25 Min)"]
        })
      },
      ...history.map((turn) => ({
        role: turn.role === "assistant" ? "assistant" : "user",
        content: turn.text
      })),
      { role: "user", content: message }
    ];
    try {
      const ollamaRes = await fetch(`${localOllama.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: localOllama.model,
          stream: false,
          format: "json",
          messages
        })
      });
      if (!ollamaRes.ok) {
        throw new Error(`Ollama HTTP ${ollamaRes.status}`);
      }
      const data = await ollamaRes.json();
      const rawText = (data.message?.content || "").trim();
      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Unbekannter Fehler";
      console.error("Local Ollama meal-plan chat error:", detail);
      res.status(502).json({ error: "local_ollama_failed", detail });
    }
  });
  app.post("/api/offers/fetch-direct", async (req, res) => {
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
  });
  app.post("/api/offers/probe", async (req, res) => {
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
  });
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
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
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`SparK\xFCche server listening on http://0.0.0.0:${PORT}`);
  });
}
void createServer();
