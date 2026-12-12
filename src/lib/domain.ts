import type {
  AldiRegion,
  BudgetCategory,
  ExcludedRule,
  FillLevelTag,
  InventoryCategory,
  InventoryItem,
  OfferCategory,
  PackagingKind,
  PhotoCandidate,
  RecipeCard,
  ShoppingItem,
  UrgencyStatus,
  WeeklyOffer,
} from './types';

export const DEFAULT_POSTAL_CODE = '85635';
export const DEFAULT_CITY = 'Höhenkirchen-Siegertsbrunn';
export const DEFAULT_NEARBY_AREAS = 'Brunnthal, Ottobrunn';
export const DEFAULT_RADIUS_KM = 10;
export const DEFAULT_REWE_MARKET_ID = '840153';
export const DEFAULT_LOCATION_HINT =
  '85635 Höhenkirchen-Siegertsbrunn / Brunnthal, Ottobrunn (Aldi Süd)';

export const STORE_CATALOG = [
  'Penny',
  'Aldi Süd',
  'Aldi Nord',
  'Rewe',
  'Edeka',
  'Lidl',
  'Kaufland',
  'Netto Marken-Discount',
  'Norma',
  'Hit',
  'Alnatura',
  'dm',
  'Rossmann',
  'Müller',
] as const;

export const DEFAULT_STORES: string[] = [
  'Penny',
  'Aldi Süd',
  'Rewe',
  'Edeka',
  'Lidl',
  'Kaufland',
  'dm',
];

export const OFFER_CATEGORIES: OfferCategory[] = [
  'Kochen',
  'Snacks & Getränke',
  'Haushalt & Reinigung',
  'Drogerie & Pflege',
  'Küche & Wohnen',
  'Technik, Freizeit & Sonstiges',
];

export const AVAILABLE_MODELS = [
  { id: 'ollama/sparkueche-koch', label: 'ollama/sparkueche-koch — Rezepte & Wochenplan' },
  { id: 'ollama/sparkueche-scanner', label: 'ollama/sparkueche-scanner — Bons & Produktfotos' },
  { id: 'ollama/qwen3:8b', label: 'ollama/qwen3:8b — Basisplanung' },
  { id: 'ollama/qwen3-vl:4b-instruct', label: 'ollama/qwen3-vl:4b-instruct — Vision-Fallback' },
  { id: 'ollama/qwen3:4b', label: 'ollama/qwen3:4b — RAM-schonend' },
] as const;

export const URGENCY_STATUSES: UrgencyStatus[] = [
  'Kritisch (1-2 Tage)',
  'Bald (diese Woche)',
  'Vorrat (haltbar)',
];

export const INVENTORY_CATEGORIES: InventoryCategory[] = [
  'Frisch & Gemüse',
  'Kühlung (Milch/Fleisch/Tofu)',
  'Asia / Spezial',
  'Trocken & Konserven',
  'Snacks & Süßes',
  'Getränke',
  'Tiefkühl',
  'Backwaren & Sonstiges',
  'Haushalt & Drogerie',
  'Küche & Non-Food',
];

export const BUDGET_CATEGORIES: BudgetCategory[] = [
  'Kochen & Grundnahrungsmittel',
  'Snacks, Süßes & Getränke',
  'Auswärts / Bäcker / Sonstiges',
  'Haushalt, Drogerie & Non-Food',
];

export const DEFAULT_BUDGET_LIMITS: Record<BudgetCategory, number> = {
  'Kochen & Grundnahrungsmittel': 220,
  'Snacks, Süßes & Getränke': 40,
  'Auswärts / Bäcker / Sonstiges': 40,
  'Haushalt, Drogerie & Non-Food': 50,
};

export const DEFAULT_EQUIPMENT: Record<string, boolean> = {
  'Herd/Kochplatten': true,
  'Großer Kochtopf': true,
  Bratpfanne: true,
  'Scharfes Messer & Schneidebrett': true,
  Wasserkocher: true,
  'Sieb/Nudelsieb': true,
  Backofen: false,
  Mikrowelle: false,
  Küchenwaage: false,
  Messbecher: false,
  'Sparschäler/Reibe': false,
  'Pürierstab/Standmixer': false,
  Wok: false,
  Reiskocher: false,
  'Heißluftfritteuse (Airfryer)': false,
  Auflaufform: false,
};

export const DIET_OPTIONS = [
  'Alles (ausgewogen & günstig)',
  'Vegetarisch',
  'Vegan',
  'High-Protein / Sport',
] as const;

export const CUISINE_OPTIONS = [
  'Deutsch / Hausmannskost',
  'Asiatisch',
  'Mediterran / Italienisch',
  'Schnelle Feierabendküche (< 25 Min)',
  'One-Pot / Pfannengerichte',
  'Meal-Prep geeignet',
] as const;

export const FILL_LEVEL_TAGS: FillLevelTag[] = [
  'voll',
  '¾ voll',
  '½ voll',
  '¼ voll',
  'kleiner Rest',
];

const KNOWN_BRANDS = [
  'san fabio',
  'oro di parma',
  'rewe beste wahl',
  'gut & günstig',
  'flying goose',
  'lee kum kee',
  'dr. oetker',
  'develey',
  'kania',
  'alnatura',
  'mutti',
  'heinz',
  'oro',
  'thomy',
  's&b',
  'kikkoman',
  'barilla',
  'knorr',
  'maggi',
  'oatly',
  'alpro',
  'exquisa',
  'philadelphia',
  'weihenstephan',
  'kerrygold',
  'milsani',
  'ja!',
];

export type KnownPackagingKind = Exclude<PackagingKind, 'auto'>;

export const PACKAGING_LABELS: Record<KnownPackagingKind, string> = {
  tube: 'Tube',
  can: 'Dose',
  jar: 'Glas',
  bottle: 'Flasche',
  carton: 'Karton',
  cup: 'Becher',
  bag: 'Beutel',
  block: 'Stück/Block',
  fresh: 'Frisch',
  frozen: 'Tiefkühl',
};

export const PACKAGING_OPTIONS: Array<{ value: PackagingKind; label: string }> = [
  { value: 'auto', label: 'Automatisch' },
  { value: 'tube', label: 'Tube' },
  { value: 'can', label: 'Dose' },
  { value: 'jar', label: 'Glas' },
  { value: 'bottle', label: 'Flasche' },
  { value: 'carton', label: 'Karton' },
  { value: 'cup', label: 'Becher' },
  { value: 'bag', label: 'Beutel' },
  { value: 'block', label: 'Stück/Block' },
  { value: 'fresh', label: 'Frisch' },
  { value: 'frozen', label: 'Tiefkühl' },
];

const CONTAINER_KEYWORDS: Record<KnownPackagingKind, string[]> = {
  tube: ['tube', 'tuben', 'squeeze', 'quetschtube'],
  can: ['dose', 'dosen', 'tin', 'can', 'canned', 'konserve', 'konserven', 'blechdose', 'ringpull'],
  jar: ['glas', 'gläser', 'glaeser', 'jar', 'schraubglas', 'einmachglas', 'weithalsglas'],
  bottle: ['flasche', 'flaschen', 'bottle', 'spender', 'pumpflasche', 'kanister'],
  carton: ['tetrapak', 'tetra pak', 'karton', 'milchkarton', 'getränkekarton', 'getraenkekarton', 'schachtel', 'box'],
  cup: ['becher', 'cup', 'tub', 'schale', 'wanne', 'tray'],
  bag: ['packung', 'pack', 'beutel', 'netz', 'tüte', 'tuete', 'bag', 'pouch', 'sack', 'standbeutel', 'nachfüllpack'],
  block: ['block', 'stück', 'stueck', 'tafel', 'laib', 'vakuum', 'riegel'],
  frozen: ['tiefkühl', 'tiefkuehl', 'tk', 'tiefgefroren', 'frozen'],
  fresh: ['frisch', 'bund', 'knolle', 'lose', 'rispe', 'kopf', 'frischware'],
};

const DEFAULT_CONTAINER_RULES: Array<[string[], KnownPackagingKind]> = [
  [['tomatenmark', 'tomato paste', 'wasabi', 'zahnpasta', 'knoblauchpaste', 'ingwerpaste', 'senf', 'remoulade'], 'tube'],
  [['kokosmilch', 'thunfisch', 'dosentomaten', 'gehackte tomaten', 'stückige tomaten', 'geschälte tomaten', 'polpa', 'pizzatomaten', 'mais', 'kidney'], 'can'],
  [['tiefkühl', 'tiefkuehl', 'tk-', 'pizza', 'fischstäbchen', 'speiseeis', 'eiscreme'], 'frozen'],
  [['passata', 'passierte tomaten', 'sojasauce', 'sojasoße', 'teriyaki', 'essig', 'balsamico', 'sriracha', 'ketchup', 'bbq sauce', 'sweet chili', 'olivenöl', 'rapsöl', 'sonnenblumenöl', 'sesamöl', 'bratöl', 'cola', 'fanta', 'sprite', 'limo', 'saft', 'wasser', 'sprudel', 'bier', 'wein', 'duschgel', 'shampoo', 'spülung', 'spülmittel', 'waschmittel', 'weichspüler'], 'bottle'],
  [['tomatensauce', 'tomatensoße', 'nudelsauce', 'bolognese', 'sugo', 'marinara', 'arrabbiata', 'erdnussbutter', 'erdnussmus', 'mandelmus', 'tahini', 'pesto', 'honig', 'marmelade', 'konfitüre', 'chiliöl', 'chilioel', 'currypaste', 'paprikapulver', 'gewürz'], 'jar'],
  [['hafermilch', 'haferdrink', 'sojamilch', 'mandelmilch', 'milch', 'eier', 'freilandeier', 'bio-eier', 'spaghetti'], 'carton'],
  [['frischkäse', 'frischkaese', 'hüttenkäse', 'huettenkaese', 'ricotta', 'mascarpone', 'schmand', 'crème fraîche', 'creme fraiche', 'quark', 'joghurt', 'skyr', 'sahne'], 'cup'],
  [['butter', 'margarine', 'tofu', 'tempeh', 'käse', 'kaese', 'gouda', 'parmesan', 'cheddar', 'feta', 'brot', 'schokolade'], 'block'],
  [['reis', 'basmati', 'jasminreis', 'linse', 'mehl', 'haferflocken', 'zucker', 'müsli', 'penne', 'fusilli', 'rigatoni', 'kartoffel', 'zwiebel', 'chips', 'nachos', 'kaffee', 'kaffeebohnen', 'spülmaschinentabs', 'geschirrspültabs'], 'bag'],
  [['spinat', 'brokkoli', 'paprika', 'karotte', 'möhre', 'moehre', 'knoblauch', 'frühlingszwiebel', 'gurke', 'zucchini', 'champignon', 'pilz', 'cherrytomate', 'rispentomate', 'tomate', 'avocado', 'apfel', 'banane', 'zitrone', 'lachs'], 'fresh'],
];

const LIQUID_TOMATO_CONFLICTS = [
  'passata',
  'passiert',
  'dosentomaten',
  'geschält',
  'geschaelt',
  'tomato puree',
  'tomato purée',
  'polpa',
  'stückige tomaten',
  'gehackte tomaten',
  'chopped tomatoes',
];

const SNACK_KEYWORDS = [
  'chips',
  'flips',
  'schokolade',
  'keks',
  'kekse',
  'haribo',
  'gummibärchen',
  'riegel',
  'popcorn',
  'cola',
  'fanta',
  'sprite',
  'limo',
  'energy drink',
  'eistee',
  'bier',
  'radler',
  'wein',
  'prosecco',
];

const HOUSEHOLD_KEYWORDS = [
  'waschmittel',
  'weichspüler',
  'spülmaschinentabs',
  'geschirrspültabs',
  'spülmittel',
  'klarspüler',
  'reiniger',
  'entkalker',
  'toilettenpapier',
  'klopapier',
  'küchenrolle',
  'taschentücher',
  'müllbeutel',
  'gefrierbeutel',
  'alufolie',
  'frischhaltefolie',
  'backpapier',
  'schwamm',
  'mikrofasertuch',
];

const DRUGSTORE_KEYWORDS = [
  'shampoo',
  'spülung',
  'duschgel',
  'duschbad',
  'seife',
  'zahnpasta',
  'zahnbürste',
  'mundspülung',
  'deo',
  'deodorant',
  'bodylotion',
  'creme',
  'sonnencreme',
  'rasierer',
  'windeln',
  'feuchttücher',
  'wattepads',
  'parfüm',
];

const KITCHEN_HOME_KEYWORDS = [
  'bratpfanne',
  'pfanne',
  'kochtopf',
  'topfset',
  'auflaufform',
  'backform',
  'schneidebrett',
  'kochmesser',
  'vorratsdose',
  'frischhaltedose',
  'trinkflasche',
  'thermoskanne',
  'wasserkocher',
  'toaster',
  'mixer',
  'airfryer',
  'heißluftfritteuse',
  'kaffeemaschine',
  'bettwäsche',
  'handtuch',
  'duschtuch',
  'kissen',
  'decke',
  'duftkerze',
];

const TECH_LEISURE_KEYWORDS = [
  'batterien',
  'batterie',
  'akku',
  'powerbank',
  'ladekabel',
  'usb-c',
  'ladegerät',
  'steckdosenleiste',
  'glühbirne',
  'led-lampe',
  'kopfhörer',
  'werkzeug',
  'schrauber',
  'bohrer',
  'katzenfutter',
  'katzenstreu',
  'hundefutter',
  'tiernahrung',
  'blumenerde',
  'blumentopf',
  'pflanze',
  'dünger',
  'socken',
  't-shirt',
  'jacke',
  'pullover',
  'rucksack',
];

const NON_BUYABLE_ITEMS = new Set([
  'wasser',
  'leitungswasser',
  'kaltes wasser',
  'warmes wasser',
  'heißes wasser',
  'kochwasser',
]);

const COMPOUND_ICON_RULES: Array<[string[], string]> = [
  [['tomatenmark (dose)', 'tomatenmark dose', 'dose tomatenmark'], 'tomato_can'],
  [['tomatenmark', 'tomato paste', 'dreifach konzentriert', '3-fach konzentriert'], 'tomato_paste'],
  [['dosentomaten', 'gehackte tomaten', 'stückige tomaten', 'polpa', 'pizzatomaten'], 'tomato_can'],
  [['tomatensauce', 'tomatensoße', 'nudelsauce', 'bolognese', 'sugo', 'passata', 'passierte tomaten'], 'sauce_pot'],
  [['chiliöl', 'chilioel', 'knoblauchöl', 'kräuteröl', 'sesamöl', 'olivenöl', 'rapsöl', 'sonnenblumenöl'], 'oil'],
  [['paprikapulver', 'knoblauchpulver', 'chilipulver', 'chiliflocken', 'currypulver', 'salz', 'pfeffer', 'brühe', 'gewürz'], 'salt'],
  [['frischkäse', 'hüttenkäse', 'ricotta', 'mascarpone', 'schmand', 'crème fraîche', 'quark', 'sahne', 'joghurt', 'skyr'], 'cream_dairy'],
  [['erdnussbutter', 'erdnussmus', 'mandelmus', 'tahini', 'nüsse', 'mandeln', 'cashews', 'walnüsse'], 'nuts'],
  [['sojasauce', 'sojasoße', 'teriyaki', 'essig', 'balsamico', 'sriracha'], 'sauce_bottle'],
  [['wasabi', 'senf', 'mayonnaise', 'mayo', 'remoulade', 'currypaste'], 'tube_condiment'],
  [['ketchup', 'bbq sauce', 'sweet chili'], 'bottle'],
  [['spaghetti', 'penne', 'fusilli', 'rigatoni', 'pasta', 'nudeln', 'ramen', 'udon'], 'pasta'],
  [['basmati', 'jasminreis', 'risotto', 'reis'], 'rice'],
  [['kartoffel', 'süßkartoffel', 'pommes', 'gnocchi'], 'potato'],
  [['tomate', 'cherrytomate', 'rispentomate'], 'tomato'],
  [['zwiebel', 'schalotte', 'frühlingszwiebel', 'lauch', 'porree'], 'onion'],
  [['knoblauch'], 'garlic'],
  [['paprika', 'chili', 'peperoni'], 'pepper'],
  [['karotte', 'möhre'], 'carrot'],
  [['gurke', 'zucchini'], 'cucumber'],
  [['brokkoli', 'blumenkohl', 'spinat', 'salat', 'rucola', 'pak choi', 'kohl'], 'greens'],
  [['champignon', 'shiitake', 'pilz'], 'mushroom'],
  [['apfel', 'birne', 'banane', 'avocado', 'zitrone', 'limette', 'orange', 'beeren', 'erdbeer', 'traube'], 'fruit'],
  [['hafermilch', 'haferdrink', 'sojamilch', 'mandelmilch', 'milch', 'kokosmilch'], 'milk'],
  [['gouda', 'mozzarella', 'parmesan', 'cheddar', 'feta', 'emmental', 'käse'], 'cheese'],
  [['butter', 'margarine'], 'butter'],
  [['freilandeier', 'bio-eier', 'eier', 'ei'], 'egg'],
  [['tofu', 'tempeh', 'seitan'], 'tofu'],
  [['hähnchen', 'pute', 'hackfleisch', 'rind', 'schwein', 'wurst', 'schinken', 'speck', 'salami'], 'meat'],
  [['lachs', 'thunfisch', 'fisch', 'garnele', 'forelle'], 'fish'],
  [['brot', 'toast', 'brötchen', 'semmel', 'baguette', 'wrap', 'tortilla', 'brezel'], 'bread'],
  [['linse', 'kichererbse', 'bohne', 'kidney', 'mais', 'erbse'], 'legumes'],
  [['mehl', 'haferflocken', 'zucker', 'müsli', 'backpulver'], 'flour'],
  [['kaffee', 'espresso', 'cappuccino', 'kaffeebohnen', 'tee', 'matcha'], 'coffee'],
  [['tiefkühl', 'tk-', 'pizza', 'fischstäbchen', 'speiseeis', 'eiscreme'], 'frozen'],
  [['chips', 'flips', 'schokolade', 'pralinen', 'keks', 'cookie', 'riegel', 'gummibärchen', 'haribo', 'popcorn'], 'snack'],
  [['cola', 'fanta', 'sprite', 'limo', 'saft', 'schorle', 'bier', 'radler', 'wein', 'prosecco', 'wasser', 'eistee'], 'drink'],
  [HOUSEHOLD_KEYWORDS, 'household'],
  [DRUGSTORE_KEYWORDS, 'drugstore'],
  [['bratpfanne', 'pfanne', 'kochtopf', 'topfset', 'auflaufform', 'backform', 'schneidebrett', 'kochmesser', 'vorratsdose', 'frischhaltedose', 'thermoskanne', 'trinkflasche', 'wasserkocher', 'toaster', 'mixer', 'airfryer', 'heißluftfritteuse', 'kaffeemaschine'], 'kitchenware'],
  [['batterien', 'batterie', 'akku', 'powerbank', 'ladekabel', 'usb-c', 'ladegerät', 'steckdosenleiste', 'glühbirne', 'led-lampe', 'kopfhörer', 'werkzeug', 'schrauber', 'bohrer'], 'electronics'],
  [['katzenfutter', 'katzenstreu', 'hundefutter', 'tiernahrung'], 'pet'],
  [['bettwäsche', 'handtuch', 'duschtuch', 'kissen', 'decke', 'socken', 't-shirt', 'jacke', 'pullover'], 'textile'],
  [['blumenerde', 'blumentopf', 'pflanze', 'dünger', 'gießkanne', 'garten'], 'garden'],
];

const STOPWORDS = new Set([
  'und',
  'mit',
  'aus',
  'für',
  'der',
  'die',
  'das',
  'ein',
  'eine',
  'bio',
  'classic',
  'original',
  'konzentriert',
  'fach',
]);

export function formatEur(amount: number): string {
  return `${amount.toFixed(2).replace('.', ',')} €`;
}

export function parseGermanFloat(value: string | number | null | undefined, fallback = 0): number {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  let text = value.replace(/\u00a0/g, ' ').replace(/€|EUR/gi, '').trim();
  if (text.includes(',') && text.includes('.') && text.lastIndexOf(',') > text.lastIndexOf('.')) {
    text = text.replace(/\./g, '');
  }
  const match = text.match(/-?\d+(?:[.,]\d+)?/);
  if (!match) return fallback;
  const parsed = Number.parseFloat(match[0].replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function resolveIngredientIconKey(name: string): string {
  const low = name.trim().replace(/\s+/g, ' ').toLowerCase();
  if (!low) return 'pantry_generic';
  if (low.includes('tomatenmark') && /\b(dose|tin|konserve)\b/.test(low)) {
    return 'tomato_can';
  }
  for (const [keywords, key] of COMPOUND_ICON_RULES) {
    for (const kw of keywords) {
      if (kw.length <= 2) {
        if (new RegExp(`\\b${kw}\\b`, 'i').test(low)) return key;
      } else if (low.includes(kw)) {
        return key;
      }
    }
  }
  return 'pantry_generic';
}

export function detectKnownBrands(text: string): string[] {
  const low = text.toLowerCase();
  const found: string[] = [];
  for (const brand of KNOWN_BRANDS) {
    const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[^a-zäöüß0-9])${escaped}($|[^a-zäöüß0-9])`, 'i');
    if (re.test(low) && !found.some((existing) => existing !== brand && existing.includes(brand))) {
      found.push(brand);
    }
  }
  return found;
}

export function detectContainerKind(text: string, applyDefaults = false): string {
  const low = (text || '').toLowerCase();
  for (const [kind, words] of Object.entries(CONTAINER_KEYWORDS)) {
    for (const w of words) {
      const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(^|[^a-zäöüß])${escaped}($|[^a-zäöüß])`, 'i');
      if (re.test(low)) return kind;
    }
  }
  if (applyDefaults) {
    for (const [keywords, kind] of DEFAULT_CONTAINER_RULES) {
      if (keywords.some((kw) => low.includes(kw))) {
        return kind;
      }
    }
  }
  return '';
}

export function getPackagingLabel(kind: string): string {
  return PACKAGING_LABELS[kind as KnownPackagingKind] ?? '';
}

const EXPLICIT_PACKAGING_SUFFIX_RE =
  /\s*\((?:tube|dose|glas|flasche|karton|tetra\s*pak|becher|beutel|stück\/block|stueck\/block|block|stück|frisch|tiefkühl|tiefkuehl|tk)\)\s*$/i;

export function applyPackagingTagToName(name: string, packaging: PackagingKind): string {
  const base = name.replace(EXPLICIT_PACKAGING_SUFFIX_RE, '').replace(/\s+/g, ' ').trim();
  if (!base || packaging === 'auto') return base;
  const label = PACKAGING_LABELS[packaging];
  return label ? `${base} (${label})` : base;
}

const PACKAGING_FALLBACK_PHOTO: Record<KnownPackagingKind, string> = {
  tube: 'tomato_paste_tube',
  can: 'legumes_can',
  jar: 'generic_jar',
  bottle: 'olive_oil_bottle',
  carton: 'oat_milk_carton',
  cup: 'yogurt_cup',
  bag: 'rice_bag',
  block: 'butter_block',
  frozen: 'frozen_box',
  fresh: 'broccoli_fresh',
};

function photoPath(stem: string): string {
  return `/product-photos/${stem}.jpg`;
}

/**
 * Ordnet Produktnamen inkl. erkannter oder explizit gewählter Verpackungsart
 * einem der 54 lokalen Studio-Produktfotos unter /product-photos/ zu.
 */
export function resolveProductPhotoUrl(
  name: string,
  iconKey?: string,
  amount = '',
  explicitPackaging?: PackagingKind
): string {
  const combined = `${name || ''} ${amount || ''}`.trim().toLowerCase();
  const explicitKind =
    explicitPackaging && explicitPackaging !== 'auto' ? explicitPackaging : '';
  const detectedExplicit = detectContainerKind(combined, false);
  const pkg = explicitKind || detectedExplicit || detectContainerKind(combined, true);
  const key = iconKey || resolveIngredientIconKey(name || '');

  // 1. Tomatenprodukte strikt nach Verpackungsart unterscheiden
  if (combined.includes('tomatenmark') || combined.includes('tomato paste')) {
    return photoPath(pkg === 'can' ? 'tomato_paste_can' : 'tomato_paste_tube');
  }
  if (combined.includes('passata') || combined.includes('passierte tomaten')) {
    return photoPath(pkg === 'can' ? 'tomato_can' : 'passata_jar');
  }
  if (
    combined.includes('dosentomaten') ||
    combined.includes('gehackte tomaten') ||
    combined.includes('stückige tomaten') ||
    combined.includes('geschälte tomaten') ||
    combined.includes('polpa') ||
    combined.includes('pizzatomaten')
  ) {
    return photoPath('tomato_can');
  }
  if (
    combined.includes('tomatensauce') ||
    combined.includes('tomatensoße') ||
    combined.includes('nudelsauce') ||
    combined.includes('bolognese') ||
    combined.includes('sugo') ||
    combined.includes('marinara') ||
    combined.includes('arrabbiata')
  ) {
    return photoPath(pkg === 'can' ? 'tomato_can' : 'tomato_sauce_jar');
  }
  if (combined.includes('cherrytomate') || combined.includes('rispentomate') || combined.includes('tomate')) {
    if (pkg === 'can') return photoPath('tomato_can');
    if (pkg === 'tube') return photoPath('tomato_paste_tube');
    if (pkg === 'jar') return photoPath('tomato_sauce_jar');
    if (pkg === 'bottle') return photoPath('passata_jar');
    return photoPath('tomato_fresh');
  }

  // 2. Hülsenfrüchte, Milchalternativen, Pasta, Fisch & Milchprodukte mit Verpackungsvariante
  if (
    combined.includes('linse') ||
    combined.includes('kichererbse') ||
    combined.includes('bohne') ||
    combined.includes('kidney') ||
    combined.includes('mais') ||
    combined.includes('erbse') ||
    key === 'legumes'
  ) {
    return photoPath(pkg === 'can' ? 'legumes_can' : 'lentils_bag');
  }
  if (combined.includes('kokosmilch')) {
    return photoPath(pkg === 'carton' ? 'oat_milk_carton' : 'coconut_milk_can');
  }
  if (
    combined.includes('hafermilch') ||
    combined.includes('haferdrink') ||
    combined.includes('sojamilch') ||
    combined.includes('mandelmilch') ||
    combined.includes('milch') ||
    key === 'milk'
  ) {
    return photoPath(pkg === 'can' ? 'coconut_milk_can' : 'oat_milk_carton');
  }
  if (
    combined.includes('penne') ||
    combined.includes('fusilli') ||
    combined.includes('rigatoni') ||
    (key === 'pasta' && pkg === 'bag')
  ) {
    return photoPath('pasta_bag');
  }
  if (combined.includes('spaghetti') || combined.includes('pasta') || combined.includes('nudeln') || key === 'pasta') {
    return photoPath('spaghetti_carton');
  }
  if (combined.includes('thunfisch') || (key === 'fish' && pkg === 'can')) {
    return photoPath('tuna_can');
  }
  if (combined.includes('lachs') || combined.includes('fisch') || combined.includes('garnele') || key === 'fish') {
    return photoPath('fish_fresh');
  }
  if (combined.includes('frischkäse') || combined.includes('frischkaese') || combined.includes('philadelphia') || combined.includes('exquisa')) {
    return photoPath('cream_cheese_cup');
  }
  if (
    combined.includes('quark') ||
    combined.includes('joghurt') ||
    combined.includes('skyr') ||
    combined.includes('schmand') ||
    combined.includes('sahne') ||
    combined.includes('crème fraîche') ||
    key === 'cream_dairy'
  ) {
    return photoPath('yogurt_cup');
  }

  // 3. Saucen, Öle, Pasten, Gewürze & Aufstriche
  if (combined.includes('chiliöl') || combined.includes('chilioel')) {
    return photoPath('chili_oil_bottle');
  }
  if (key === 'oil' || combined.includes('olivenöl') || combined.includes('rapsöl') || combined.includes('sesamöl')) {
    return photoPath('olive_oil_bottle');
  }
  if (key === 'sauce_bottle' || combined.includes('sojasauce') || combined.includes('sojasoße') || combined.includes('teriyaki') || combined.includes('balsamico') || combined.includes('essig')) {
    return photoPath('soy_sauce_bottle');
  }
  if (combined.includes('ketchup') || combined.includes('bbq') || combined.includes('sriracha') || key === 'bottle') {
    return photoPath('ketchup_bottle');
  }
  if (combined.includes('currypaste') || combined.includes('pesto') || combined.includes('honig') || combined.includes('marmelade')) {
    return photoPath(pkg === 'tube' ? 'mustard_tube' : 'generic_jar');
  }
  if (key === 'tube_condiment' || combined.includes('senf') || combined.includes('wasabi') || combined.includes('mayo') || combined.includes('remoulade')) {
    return photoPath('mustard_tube');
  }
  if (key === 'nuts' || combined.includes('erdnussbutter') || combined.includes('mandelmus') || combined.includes('tahini')) {
    return photoPath('peanut_butter_jar');
  }
  if (key === 'salt' || combined.includes('paprikapulver') || combined.includes('gewürz') || combined.includes('salz') || combined.includes('pfeffer')) {
    return photoPath('spice_jar');
  }

  // 4. Trockenvorrat, Kühlung, Backwaren
  if (key === 'rice' || combined.includes('reis') || combined.includes('basmati') || combined.includes('jasmin')) {
    return photoPath('rice_bag');
  }
  if (key === 'flour' || combined.includes('mehl') || combined.includes('haferflocken') || combined.includes('zucker') || combined.includes('müsli')) {
    return photoPath('flour_bag');
  }
  if (key === 'butter' || combined.includes('butter') || combined.includes('margarine')) {
    return photoPath('butter_block');
  }
  if (key === 'cheese' || combined.includes('käse') || combined.includes('gouda') || combined.includes('parmesan') || combined.includes('mozzarella')) {
    return photoPath('cheese_wedge');
  }
  if (key === 'tofu' || combined.includes('tofu') || combined.includes('tempeh')) {
    return photoPath('tofu_block');
  }
  if (key === 'egg' || combined.includes('eier') || combined.includes('freilandeier')) {
    return photoPath('eggs_carton');
  }
  if (key === 'bread' || combined.includes('brot') || combined.includes('brötchen') || combined.includes('toast') || combined.includes('baguette')) {
    return photoPath('bread_loaf');
  }
  if (key === 'meat' || combined.includes('hähnchen') || combined.includes('pute') || combined.includes('hackfleisch') || combined.includes('fleisch')) {
    return photoPath('meat_pack');
  }
  if (key === 'frozen' || pkg === 'frozen') {
    return photoPath('frozen_box');
  }
  if (key === 'coffee' || combined.includes('kaffee') || combined.includes('espresso') || combined.includes('tee')) {
    return photoPath('coffee_bag');
  }

  // 5. Frisches Obst & Gemüse
  if (combined.includes('spinat') || combined.includes('salat') || combined.includes('rucola')) {
    return photoPath('spinach_fresh');
  }
  if (key === 'greens' || combined.includes('brokkoli') || combined.includes('blumenkohl') || combined.includes('kohl')) {
    return photoPath('broccoli_fresh');
  }
  if (key === 'pepper' || combined.includes('paprika') || combined.includes('chili') || combined.includes('peperoni')) {
    return photoPath('pepper_fresh');
  }
  if (key === 'carrot' || combined.includes('karotte') || combined.includes('möhre')) {
    return photoPath('carrots_fresh');
  }
  if (key === 'garlic' || combined.includes('knoblauch')) {
    return photoPath('garlic_fresh');
  }
  if (combined.includes('frühlingszwiebel') || combined.includes('lauch') || combined.includes('porree')) {
    return photoPath('spring_onions_fresh');
  }
  if (key === 'onion' || combined.includes('zwiebel') || combined.includes('schalotte')) {
    return photoPath('onions_bag');
  }
  if (key === 'potato' || combined.includes('kartoffel') || combined.includes('gnocchi')) {
    return photoPath('potatoes_bag');
  }
  if (key === 'cucumber' || combined.includes('gurke') || combined.includes('zucchini')) {
    return photoPath('cucumber_fresh');
  }
  if (key === 'mushroom' || combined.includes('champignon') || combined.includes('pilz')) {
    return photoPath('mushrooms_fresh');
  }
  if (key === 'fruit') {
    return photoPath('fruit_fresh');
  }

  // 6. Snacks, Getränke & Non-Food
  if (combined.includes('schokolade') || combined.includes('pralinen') || combined.includes('riegel')) {
    return photoPath('chocolate_bar');
  }
  if (key === 'snack' || combined.includes('chips') || combined.includes('nachos') || combined.includes('popcorn')) {
    return photoPath('chips_bag');
  }
  if (key === 'drink') {
    return photoPath('cola_bottle');
  }
  if (combined.includes('spülmaschinentabs') || combined.includes('geschirrspültabs') || combined.includes('tabs')) {
    return photoPath('dish_tabs_box');
  }
  if (combined.includes('toilettenpapier') || combined.includes('klopapier') || combined.includes('küchenrolle') || combined.includes('taschentücher')) {
    return photoPath('paper_rolls');
  }
  if (key === 'household') {
    return photoPath('detergent_bottle');
  }
  if (key === 'drugstore') {
    return photoPath(pkg === 'tube' ? 'tomato_paste_tube' : 'shower_gel_bottle');
  }
  if (key === 'kitchenware') {
    return photoPath('frying_pan');
  }
  if (key === 'electronics') {
    return photoPath('batteries_pack');
  }

  // 7. Verpackungs-Fallback für unbekannte Artikel
  if (pkg && pkg in PACKAGING_FALLBACK_PHOTO) {
    return photoPath(PACKAGING_FALLBACK_PHOTO[pkg as KnownPackagingKind]);
  }
  if (key === 'sauce_pot') return photoPath('tomato_sauce_jar');
  if (key === 'tomato_can') return photoPath('tomato_can');
  if (key === 'tomato_paste') return photoPath('tomato_paste_tube');
  return photoPath('generic_jar');
}

function parseGrams(text: string): number | null {
  const m = text.match(/(\d+(?:[.,]\d+)?)\s*(g|ml|kg|l)\b/i);
  if (!m) return null;
  const val = Number.parseFloat(m[1].replace(',', '.'));
  const unit = m[2].toLowerCase();
  return unit === 'kg' || unit === 'l' ? val * 1000 : val;
}

function meaningfulTokens(text: string): string[] {
  const matches = text.toLowerCase().match(/[a-zäöüß]{2,}/g) ?? [];
  return Array.from(new Set(matches.filter((t) => !STOPWORDS.has(t))));
}

export function scorePhotoCandidate(
  query: string,
  cand: Omit<PhotoCandidate, 'score' | 'brandConflict' | 'containerConflict' | 'autoVerify' | 'reasons'>
): PhotoCandidate {
  const qLow = query.toLowerCase();
  const full = `${cand.brand} ${cand.title} ${cand.packaging} ${cand.quantity}`.trim();
  const fullLow = full.toLowerCase();
  const qTok = meaningfulTokens(query);
  const cTok = new Set(meaningfulTokens(full));
  const overlap = qTok.length ? qTok.filter((t) => cTok.has(t)).length / qTok.length : 0;

  let score = 0.25 + 0.55 * overlap;
  let brandConflict = false;
  let containerConflict = false;
  const reasons: string[] = [];

  const qBrands = detectKnownBrands(query);
  const cBrands = detectKnownBrands(`${cand.brand} ${cand.title}`);
  if (qBrands.length > 0) {
    if (qBrands.some((b) => cBrands.includes(b))) {
      score += 0.22;
    } else if (cBrands.length > 0) {
      score -= 0.65;
      brandConflict = true;
      reasons.push(`Markenkonflikt (${cBrands.join(', ')} statt ${qBrands.join(', ')})`);
    } else {
      score -= 0.3;
      brandConflict = true;
      reasons.push(`Marke fehlt (${qBrands.join(', ')})`);
    }
  }

  const expected = detectContainerKind(query, true);
  const actual = detectContainerKind(`${cand.title} ${cand.packaging}`);
  if (expected) {
    if (actual === expected) {
      score += 0.16;
    } else if (actual && actual !== expected) {
      score -= 0.55;
      containerConflict = true;
      reasons.push(
        `Verpackung ${getPackagingLabel(actual) || actual} statt ${getPackagingLabel(expected) || expected}`
      );
    }
  }

  if (qLow.includes('tomatenmark') && expected === 'tube') {
    if (LIQUID_TOMATO_CONFLICTS.some((bad) => fullLow.includes(bad))) {
      score -= 0.6;
      containerConflict = true;
      reasons.push('Flüssig-/Dosentomaten-Mismatch');
    }
    const grams = parseGrams(`${cand.title} ${cand.quantity}`);
    if (grams !== null && grams >= 350) {
      score -= 0.45;
      containerConflict = true;
      reasons.push(`${Math.round(grams)} g zu groß für Tube`);
    }
  }

  const clamped = Math.round(Math.max(0, Math.min(1, score)) * 1000) / 1000;
  return {
    ...cand,
    score: clamped,
    brandConflict,
    containerConflict,
    autoVerify: cand.source !== 'searxng' && clamped >= 0.78 && !brandConflict && !containerConflict,
    reasons,
  };
}

export function buildPhotoCandidatesForQuery(
  query: string,
  packaging: PackagingKind = 'auto'
): PhotoCandidate[] {
  const effectiveQuery = packaging !== 'auto' ? applyPackagingTagToName(query, packaging) : query;
  const iconKey = resolveIngredientIconKey(effectiveQuery);
  const qLow = effectiveQuery.toLowerCase();
  const detectedPkg = (packaging !== 'auto' ? packaging : detectContainerKind(effectiveQuery, true)) as KnownPackagingKind | '';
  const detectedLabel = detectedPkg ? PACKAGING_LABELS[detectedPkg] : 'Beutel';

  const raw: Array<Omit<PhotoCandidate, 'score' | 'brandConflict' | 'containerConflict' | 'autoVerify' | 'reasons'>> =
    qLow.includes('tomatenmark')
      ? [
          {
            id: 'cand-sf-tube',
            title: 'Tomatenmark 3-fach konzentriert Tube',
            brand: 'San Fabio',
            packaging: 'Tube',
            packagingLabel: 'Tube',
            quantity: '200 g',
            iconKey: 'tomato_paste',
            imageUrl: photoPath('tomato_paste_tube'),
            source: 'openfoodfacts',
          },
          {
            id: 'cand-oro-tube',
            title: 'Tomatenmark 3-fach Tube',
            brand: 'Oro di Parma',
            packaging: 'Tube',
            packagingLabel: 'Tube',
            quantity: '200 g',
            iconKey: 'tomato_paste',
            imageUrl: photoPath('tomato_paste_tube'),
            source: 'offer_db',
          },
          {
            id: 'cand-mutti-can',
            title: 'Tomatenmark Doppio Concentrato Dose',
            brand: 'Mutti',
            packaging: 'Dose',
            packagingLabel: 'Dose',
            quantity: '140 g',
            iconKey: 'tomato_can',
            imageUrl: photoPath('tomato_paste_can'),
            source: 'openfoodfacts',
          },
          {
            id: 'cand-heinz-bad',
            title: 'Tomato Puree Passata Dose',
            brand: 'Heinz',
            packaging: 'Dose',
            packagingLabel: 'Dose',
            quantity: '400 g',
            iconKey: 'tomato_can',
            imageUrl: photoPath('tomato_can'),
            source: 'searxng',
          },
        ]
      : [
          {
            id: `cand-exact-${iconKey}`,
            title: `${query} Original`,
            brand: detectKnownBrands(query)[0] ?? 'Hausmarke',
            packaging: detectedLabel,
            packagingLabel: detectedLabel,
            quantity: '250 g',
            iconKey,
            imageUrl: resolveProductPhotoUrl(query, iconKey, '', packaging),
            source: 'openfoodfacts',
          },
          {
            id: `cand-offer-${iconKey}`,
            title: `${query} Aktionspackung`,
            brand: 'Penny',
            packaging: detectedLabel,
            packagingLabel: detectedLabel,
            quantity: '500 g',
            iconKey,
            imageUrl: resolveProductPhotoUrl(query, iconKey, '', packaging),
            source: 'offer_db',
          },
          {
            id: `cand-bio-${iconKey}`,
            title: `Bio ${query.replace(/bio\s+/i, '')} im Glas`,
            brand: 'Alnatura',
            packaging: 'Glas',
            packagingLabel: 'Glas',
            quantity: '350 g',
            iconKey,
            imageUrl: resolveProductPhotoUrl(query, iconKey, '', 'jar'),
            source: 'openfoodfacts',
          },
          {
            id: `cand-can-${iconKey}`,
            title: `${query} (Dose)`,
            brand: 'SearXNG',
            packaging: 'Dose',
            packagingLabel: 'Dose',
            quantity: '400 g',
            iconKey,
            imageUrl: resolveProductPhotoUrl(query, iconKey, '', 'can'),
            source: 'searxng',
          },
        ];

  return raw.map((entry) => scorePhotoCandidate(effectiveQuery, entry)).sort((a, b) => b.score - a.score);
}

const FILL_RE =
  /(?:\s*[·,|(/\-]\s*|\s+|^)(?:voll|¾\s*voll|3\/4\s*voll|½\s*voll|1\/2\s*voll|¼\s*voll|1\/4\s*voll|kleiner\s*rest|angebrochen|offen)(?:\s*\))?/gi;

export function extractFillTag(amount: string): FillLevelTag | '' {
  const low = amount.toLowerCase();
  if (low.includes('kleiner rest')) return 'kleiner Rest';
  if (low.includes('¼') || low.includes('1/4')) return '¼ voll';
  if (low.includes('½') || low.includes('1/2')) return '½ voll';
  if (low.includes('¾') || low.includes('3/4')) return '¾ voll';
  if (/\bvoll\b/.test(low)) return 'voll';
  return '';
}

export function normalizeAmountWithFillTag(amount: string, nextFill?: FillLevelTag | ''): string {
  const existing = extractFillTag(amount);
  let base = amount
    .replace(FILL_RE, ' ')
    .replace(/\(\s*\)/g, '')
    .replace(/^[·,|/\-\s]+|[·,|/\-\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  base = base
    .replace(/(\d)\s*(G|KG|ML|L)\b/g, (_, d: string, u: string) => `${d} ${u.toLowerCase()}`)
    .replace(/(\d)(g|kg|ml|l)\b/g, '$1 $2');
  const tag = nextFill === undefined ? existing : nextFill;
  if (base && tag) return `${base} (${tag})`;
  return base || tag;
}

export function deductNumericAmount(amount: string, delta: number, unit: 'g' | 'ml'): string {
  const fill = extractFillTag(amount);
  const base = normalizeAmountWithFillTag(amount, '');
  const match = base.match(/(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/i);
  if (!match) return normalizeAmountWithFillTag(amount);
  let cur = Number.parseFloat(match[1].replace(',', '.'));
  let curUnit = match[2].toLowerCase();
  if (curUnit === 'kg' && unit === 'g') {
    cur *= 1000;
    curUnit = 'g';
  } else if (curUnit === 'l' && unit === 'ml') {
    cur *= 1000;
    curUnit = 'ml';
  } else if (curUnit !== unit) {
    return normalizeAmountWithFillTag(amount);
  }
  const rest = Math.max(0, cur - delta);
  if (rest === 0) return 'kleiner Rest';
  const formatted =
    rest >= 1000 && rest % 100 === 0
      ? `${(rest / 1000).toString().replace('.', ',')} ${curUnit === 'g' ? 'kg' : 'l'}`
      : `${Math.round(rest)} ${curUnit}`;
  return normalizeAmountWithFillTag(formatted, fill);
}

export function computeExpiresAt(shelfLifeDays: number, refDate = new Date()): string {
  const d = new Date(Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), refDate.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + Math.max(0, Math.round(shelfLifeDays)));
  return d.toISOString().slice(0, 10);
}

export function diffDaysIso(targetIso: string, refIso: string): number | null {
  if (!targetIso || targetIso.length < 10) return null;
  const t = Date.parse(`${targetIso.slice(0, 10)}T00:00:00Z`);
  const r = Date.parse(`${refIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(t) || Number.isNaN(r)) return null;
  return Math.round((t - r) / 86_400_000);
}

export function statusFromExpiry(expiresAt: string, refIso: string): UrgencyStatus {
  const diff = diffDaysIso(expiresAt, refIso);
  if (diff === null) return 'Vorrat (haltbar)';
  if (diff <= 2) return 'Kritisch (1-2 Tage)';
  if (diff <= 7) return 'Bald (diese Woche)';
  return 'Vorrat (haltbar)';
}

export function formatExpiryLabel(expiresAt: string, refIso: string): { text: string; tone: 'urgent' | 'soon' | 'stock' } {
  const diff = diffDaysIso(expiresAt, refIso);
  if (diff === null) return { text: 'ohne MHD', tone: 'stock' };
  if (diff < 0) return { text: `abgelaufen (${Math.abs(diff)} T.)`, tone: 'urgent' };
  if (diff === 0) return { text: 'heute fällig', tone: 'urgent' };
  if (diff === 1) return { text: 'morgen fällig', tone: 'urgent' };
  if (diff <= 5) return { text: `noch ${diff} Tage`, tone: 'soon' };
  if (diff <= 14) return { text: `noch ${diff} Tage`, tone: 'stock' };
  return { text: `${expiresAt.slice(0, 10)} (${diff} T.)`, tone: 'stock' };
}

export function previewInventoryCleanup(items: InventoryItem[]): {
  normalizedCount: number;
  duplicateGroups: InventoryItem[][];
  mergeRemoveCount: number;
} {
  let normalizedCount = 0;
  const groups = new Map<string, InventoryItem[]>();
  for (const item of items) {
    const norm = normalizeAmountWithFillTag(item.amount);
    if (norm !== item.amount) normalizedCount += 1;
    const key = `${item.name.trim().replace(/\s+/g, ' ').toLowerCase()}::${norm.toLowerCase()}`;
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  const duplicateGroups = Array.from(groups.values()).filter((g) => g.length > 1);
  const mergeRemoveCount = duplicateGroups.reduce((acc, g) => acc + (g.length - 1), 0);
  return { normalizedCount, duplicateGroups, mergeRemoveCount };
}

export function applyInventoryCleanup(items: InventoryItem[]): InventoryItem[] {
  const groups = new Map<string, InventoryItem[]>();
  for (const item of items) {
    const normAmt = normalizeAmountWithFillTag(item.amount);
    const cleaned: InventoryItem = { ...item, name: item.name.trim().replace(/\s+/g, ' '), amount: normAmt };
    const key = `${cleaned.name.toLowerCase()}::${normAmt.toLowerCase()}`;
    const list = groups.get(key) ?? [];
    list.push(cleaned);
    groups.set(key, list);
  }
  const merged: InventoryItem[] = [];
  for (const grp of groups.values()) {
    const ordered = [...grp].sort((a, b) => (a.expiresAt || '9999-12-31').localeCompare(b.expiresAt || '9999-12-31'));
    const keeper = ordered[0];
    const totalQty = Math.round(ordered.reduce((s, r) => s + r.quantity, 0) * 100) / 100;
    const verified = ordered.some((r) => r.photoVerified);
    const customImg = ordered.find((r) => r.customImageDataUrl)?.customImageDataUrl;
    merged.push({ ...keeper, quantity: totalQty, photoVerified: verified, customImageDataUrl: customImg });
  }
  return merged;
}

const ALDI_SUED_PREFIXES = new Set([
  '40', '41', '42', '45', '47',
  '50', '51', '52', '53', '54', '55', '56',
  '60', '61', '63', '64', '65', '66', '67', '68', '69',
  '70', '71', '72', '73', '74', '75', '76', '77', '78', '79',
  '80', '81', '82', '83', '84', '85', '86', '87', '88', '89',
  '90', '91', '92', '93', '94', '95', '96', '97',
]);

export function detectAldiRegion(postalCode: string): AldiRegion {
  const cleaned = (postalCode || '').trim();
  if (/^\d{2}/.test(cleaned)) {
    return ALDI_SUED_PREFIXES.has(cleaned.slice(0, 2)) ? 'Aldi Süd' : 'Aldi Nord';
  }
  return 'Aldi Süd';
}

export function formatLocationHint(
  postalCode = DEFAULT_POSTAL_CODE,
  city = DEFAULT_CITY,
  nearbyAreas = DEFAULT_NEARBY_AREAS,
  aldiRegion?: AldiRegion
): string {
  const plz = postalCode.trim();
  const place = city.trim();
  const nearby = nearbyAreas.trim();
  const region = aldiRegion ?? detectAldiRegion(plz);
  const head = [plz, place].filter(Boolean).join(' ') || DEFAULT_CITY;
  return `${nearby ? `${head} / ${nearby}` : head} (${region})`;
}

export function storeMatches(offerStore: string, filterStore: string): boolean {
  const a = (offerStore || '').trim().toLowerCase();
  const b = (filterStore || '').trim().toLowerCase();
  if (!b || b === 'alle') return true;
  if (a === b) return true;
  if (
    (a === 'aldi' && (b === 'aldi süd' || b === 'aldi sued' || b === 'aldi nord')) ||
    (b === 'aldi' && (a === 'aldi süd' || a === 'aldi sued' || a === 'aldi nord'))
  ) {
    return true;
  }
  if (a.includes('netto') && b.includes('netto')) return true;
  if ((a === 'dm' || a.includes('dm-drogerie')) && (b === 'dm' || b.includes('dm-drogerie'))) return true;
  return a.replace(/ü/g, 'ue') === b.replace(/ü/g, 'ue');
}

export function isNonFoodOfferCategory(category: OfferCategory): boolean {
  return (
    category === 'Haushalt & Reinigung' ||
    category === 'Drogerie & Pflege' ||
    category === 'Küche & Wohnen' ||
    category === 'Technik, Freizeit & Sonstiges'
  );
}

export function deriveOfferCategory(product: string, rawCategory = '', unit = ''): OfferCategory {
  const low = rawCategory.trim().toLowerCase();
  const combined = `${product} ${unit}`.toLowerCase();

  if (low.includes('haushalt') || low.includes('reinig')) return 'Haushalt & Reinigung';
  if (low.includes('drogerie') || low.includes('pflege') || low.includes('kosmetik')) return 'Drogerie & Pflege';
  if (low.includes('küche') || low.includes('kueche') || low.includes('wohnen')) return 'Küche & Wohnen';
  if (low.includes('technik') || low.includes('freizeit') || low.includes('garten') || low.includes('non-food')) {
    return 'Technik, Freizeit & Sonstiges';
  }

  if (HOUSEHOLD_KEYWORDS.some((kw) => combined.includes(kw))) return 'Haushalt & Reinigung';
  if (DRUGSTORE_KEYWORDS.some((kw) => combined.includes(kw))) return 'Drogerie & Pflege';
  if (KITCHEN_HOME_KEYWORDS.some((kw) => combined.includes(kw))) return 'Küche & Wohnen';
  if (TECH_LEISURE_KEYWORDS.some((kw) => combined.includes(kw))) return 'Technik, Freizeit & Sonstiges';

  if (low === 'snacks & getränke' || low === 'snacks' || low === 'getränke') {
    return 'Snacks & Getränke';
  }
  if (SNACK_KEYWORDS.some((kw) => combined.includes(kw))) {
    return 'Snacks & Getränke';
  }
  return 'Kochen';
}

export interface NormalizedUnitPrice {
  value: number;
  label: string;
  kind: 'kg' | 'l' | 'wl' | 'tab' | 'rolle' | 'stk';
}

const UNIT_QTY_RE =
  /(?:(\d+)\s*[x×]\s*)?(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|liter|wl|waschladungen|tabs?|rollen?|stück|stk\.?)\b/i;

export function computeNormalizedUnitPrice(
  price: number,
  unit = '',
  product = ''
): NormalizedUnitPrice | null {
  if (!Number.isFinite(price) || price <= 0) return null;
  const match = `${unit} ${product}`.match(UNIT_QTY_RE);
  if (!match) return null;
  const mult = match[1] ? Math.max(1, Number.parseInt(match[1], 10)) : 1;
  const qty = Number.parseFloat(match[2].replace(',', '.')) * mult;
  if (!Number.isFinite(qty) || qty <= 0) return null;
  const u = match[3].toLowerCase().replace(/\.$/, '');
  const fmt = (val: number, suffix: string) => `${val.toFixed(2).replace('.', ',')} ${suffix}`;

  if (u === 'g') {
    const v = price / (qty / 1000);
    return { value: Math.round(v * 100) / 100, label: fmt(v, '€/kg'), kind: 'kg' };
  }
  if (u === 'kg') {
    const v = price / qty;
    return { value: Math.round(v * 100) / 100, label: fmt(v, '€/kg'), kind: 'kg' };
  }
  if (u === 'ml') {
    const v = price / (qty / 1000);
    return { value: Math.round(v * 100) / 100, label: fmt(v, '€/l'), kind: 'l' };
  }
  if (u === 'l' || u === 'liter') {
    const v = price / qty;
    return { value: Math.round(v * 100) / 100, label: fmt(v, '€/l'), kind: 'l' };
  }
  if (u === 'wl' || u === 'waschladungen') {
    const v = price / qty;
    return { value: Math.round(v * 100) / 100, label: fmt(v, '€/WL'), kind: 'wl' };
  }
  if ((u === 'tab' || u === 'tabs') && qty >= 2) {
    const v = price / qty;
    return { value: Math.round(v * 100) / 100, label: fmt(v, '€/Tab'), kind: 'tab' };
  }
  if ((u === 'rolle' || u === 'rollen') && qty >= 2) {
    const v = price / qty;
    return { value: Math.round(v * 100) / 100, label: fmt(v, '€/Rolle'), kind: 'rolle' };
  }
  if ((u === 'stück' || u === 'stk') && qty >= 2) {
    const v = price / qty;
    return { value: Math.round(v * 100) / 100, label: fmt(v, '€/Stk.'), kind: 'stk' };
  }
  return null;
}

export interface CheaperOfferMatch {
  shoppingItemId: string;
  itemName: string;
  currentStore: string;
  currentPrice: number | null;
  offer: WeeklyOffer;
  savingsEur: number;
}

export interface StoreBasketBreakdown {
  store: string;
  totalItems: number;
  pricedItems: number;
  unpricedItems: number;
  subtotalEur: number;
}

export interface ShoppingCostSummary {
  totalKnownEur: number;
  pricedCount: number;
  unpricedCount: number;
  byStore: StoreBasketBreakdown[];
  cheaperMatches: CheaperOfferMatch[];
  potentialSavingsEur: number;
}

/**
 * Berechnet reine Produkt- und Angebotspreise je Markt sowie Sparpotenzial
 * über aktive Wochenangebote — bewusst ohne Fahrt-, Sprit- oder Distanzkosten.
 */
export function calculateShoppingCostSummary(
  shoppingList: ShoppingItem[],
  offers: WeeklyOffer[],
  activeStores: string[] = []
): ShoppingCostSummary {
  const openItems = shoppingList.filter((i) => !i.checked);
  const storeMap = new Map<string, StoreBasketBreakdown>();
  let totalKnownEur = 0;
  let pricedCount = 0;
  let unpricedCount = 0;

  for (const entry of openItems) {
    const store = entry.store || 'Beliebig';
    const bucket = storeMap.get(store) ?? {
      store,
      totalItems: 0,
      pricedItems: 0,
      unpricedItems: 0,
      subtotalEur: 0,
    };
    bucket.totalItems += 1;
    if (typeof entry.offerPrice === 'number' && entry.offerPrice > 0) {
      bucket.pricedItems += 1;
      bucket.subtotalEur = Math.round((bucket.subtotalEur + entry.offerPrice) * 100) / 100;
      totalKnownEur += entry.offerPrice;
      pricedCount += 1;
    } else {
      bucket.unpricedItems += 1;
      unpricedCount += 1;
    }
    storeMap.set(store, bucket);
  }

  const eligibleOffers =
    activeStores.length > 0
      ? offers.filter((o) => activeStores.some((s) => storeMatches(o.store, s)))
      : offers;

  const cheaperMatches: CheaperOfferMatch[] = [];
  for (const entry of openItems) {
    const base = (entry.baseItem || normalizeBaseShoppingItem(entry.item)).toLowerCase();
    const tokens = base.split(/\s+/).filter((t) => t.length >= 3);
    if (tokens.length === 0) continue;

    const matching = eligibleOffers
      .filter((o) => {
        if (!Number.isFinite(o.price) || o.price <= 0) return false;
        const prodLow = o.product.toLowerCase();
        return tokens.every((t) => prodLow.includes(t)) || (base.length >= 4 && prodLow.includes(base));
      })
      .sort((a, b) => a.price - b.price);

    const best = matching[0];
    if (!best) continue;

    const currentPrice = typeof entry.offerPrice === 'number' && entry.offerPrice > 0 ? entry.offerPrice : null;
    if (currentPrice === null) {
      cheaperMatches.push({
        shoppingItemId: entry.id,
        itemName: entry.item,
        currentStore: entry.store || 'Beliebig',
        currentPrice: null,
        offer: best,
        savingsEur: 0,
      });
    } else if (best.price + 0.01 < currentPrice) {
      cheaperMatches.push({
        shoppingItemId: entry.id,
        itemName: entry.item,
        currentStore: entry.store || 'Beliebig',
        currentPrice,
        offer: best,
        savingsEur: Math.round((currentPrice - best.price) * 100) / 100,
      });
    }
  }

  const byStore = Array.from(storeMap.values()).sort((a, b) => b.subtotalEur - a.subtotalEur || a.store.localeCompare(b.store, 'de'));
  const potentialSavingsEur =
    Math.round(cheaperMatches.reduce((sum, m) => sum + m.savingsEur, 0) * 100) / 100;

  return {
    totalKnownEur: Math.round(totalKnownEur * 100) / 100,
    pricedCount,
    unpricedCount,
    byStore,
    cheaperMatches,
    potentialSavingsEur,
  };
}

export function normalizeBaseShoppingItem(label: string): string {
  return label
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:kg|g|ml|l|stk\.?|stück|el|tl|pack(?:ung)?|dosen?|gläser|glas|tuben?|bund)\b/gi, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-zA-ZäöüÄÖÜß\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function isNonBuyable(label: string): boolean {
  const base = normalizeBaseShoppingItem(label);
  return !base || NON_BUYABLE_ITEMS.has(base);
}

export function mergeShoppingItems(
  existing: ShoppingItem[],
  candidates: Array<{ item: string; store: string; category?: InventoryCategory; offerStore?: string; offerPrice?: number }>,
  pantryNames: string[]
): ShoppingItem[] {
  const pantryNorm = pantryNames.map((n) => n.toLowerCase());
  const next = [...existing];
  const openBases = new Set(next.filter((i) => !i.checked).map((i) => i.baseItem.toLowerCase()));

  for (const cand of candidates) {
    const clean = cand.item.trim().replace(/\s+/g, ' ');
    const base = normalizeBaseShoppingItem(clean);
    if (!clean || !base || NON_BUYABLE_ITEMS.has(base)) continue;
    if (pantryNorm.some((p) => p === base || p.includes(base))) continue;
    if (openBases.has(base)) continue;
    openBases.add(base);
    next.push({
      id: `shop-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      item: clean,
      baseItem: base,
      store: cand.store || 'Beliebig',
      category: cand.category ?? 'Trocken & Konserven',
      offerStore: cand.offerStore,
      offerPrice: cand.offerPrice,
      checked: false,
    });
  }
  return next;
}

export interface BudgetPacing {
  monthLimit: number;
  monthSpent: number;
  monthRemaining: number;
  daysInMonth: number;
  daysRemaining: number;
  weeksRemaining: number;
  weeklyTarget: number;
}

export function calculateBudgetPacing(
  monthLimit: number,
  monthSpent: number,
  yearMonth: string,
  refIso: string
): BudgetPacing {
  const [yStr, mStr] = yearMonth.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const [ryStr, rmStr, rdStr] = refIso.split('-');
  const refYear = Number(ryStr);
  const refMonth = Number(rmStr);
  const refDay = Number(rdStr);

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  let daysRemaining = daysInMonth;
  if (year < refYear || (year === refYear && month < refMonth)) {
    daysRemaining = 0;
  } else if (year === refYear && month === refMonth) {
    daysRemaining = Math.max(1, daysInMonth - refDay + 1);
  }

  const limitVal = Math.round(Math.max(0, monthLimit) * 100) / 100;
  const spentVal = Math.round(Math.max(0, monthSpent) * 100) / 100;
  const remainingVal = Math.round((limitVal - spentVal) * 100) / 100;
  const weeksRemaining = daysRemaining > 0 ? Math.round((daysRemaining / 7) * 100) / 100 : 0;
  const weeklyTarget =
    daysRemaining > 0
      ? Math.round((Math.max(0, remainingVal) / Math.max(1, daysRemaining / 7)) * 100) / 100
      : 0;

  return {
    monthLimit: limitVal,
    monthSpent: spentVal,
    monthRemaining: remainingVal,
    daysInMonth,
    daysRemaining,
    weeksRemaining,
    weeklyTarget,
  };
}

export function rankRescueRecipes(
  catalog: RecipeCard[],
  inventory: InventoryItem[],
  diet: string,
  excluded: ExcludedRule[],
  wish: string,
  refIso: string
): Array<{ recipe: RecipeCard; urgentHits: string[]; score: number }> {
  const urgentNames = inventory
    .filter((i) => i.status === 'Kritisch (1-2 Tage)')
    .map((i) => i.name.toLowerCase());
  const soonNames = inventory
    .filter((i) => i.status === 'Bald (diese Woche)')
    .map((i) => i.name.toLowerCase());
  const allNames = inventory.map((i) => i.name.toLowerCase());
  const wishTokens = meaningfulTokens(wish);

  const activeExclusions = excluded
    .filter((r) => r.mode === 'never' || (r.mode === 'snooze' && (r.snoozeUntil ?? '') >= refIso))
    .map((r) => r.itemName.toLowerCase());

  return catalog
    .filter((rec) => {
      if (diet === 'Vegan' && !rec.dietTags.includes('Vegan')) return false;
      if (diet === 'Vegetarisch' && !rec.dietTags.includes('Vegetarisch') && !rec.dietTags.includes('Vegan')) {
        return false;
      }
      const haystack = `${rec.title} ${rec.usedIngredients.join(' ')} ${rec.missingIngredients.join(' ')}`.toLowerCase();
      return !activeExclusions.some((ex) => ex && haystack.includes(ex));
    })
    .map((rec) => {
      let score = 0;
      const urgentHits: string[] = [];
      for (const used of rec.usedIngredients) {
        const uLow = used.toLowerCase();
        if (urgentNames.some((n) => n.includes(uLow) || uLow.includes(n))) {
          score += 5;
          urgentHits.push(used);
        } else if (soonNames.some((n) => n.includes(uLow) || uLow.includes(n))) {
          score += 3;
        } else if (allNames.some((n) => n.includes(uLow) || uLow.includes(n))) {
          score += 1;
        }
      }
      const text = `${rec.title} ${rec.summary} ${rec.cuisine}`.toLowerCase();
      for (const tok of wishTokens) {
        if (text.includes(tok)) score += 4;
      }
      if (diet === 'High-Protein / Sport' && rec.dietTags.includes('High-Protein / Sport')) {
        score += 3;
      }
      return { recipe: rec, urgentHits, score };
    })
    .sort((a, b) => b.score - a.score);
}

export function answerCookingQuestion(recipe: RecipeCard, question: string, hasScale: boolean): string {
  const q = question.toLowerCase();
  if (q.includes('ersatz') || q.includes('ersetz') || q.includes('statt') || q.includes('ohne')) {
    return `Für „${recipe.title}“ kannst du frische Kräuter durch 1 TL getrockneten Oregano, Sahne/Frischkäse durch etwas Nudelwasser + Olivenöl oder Haferdrink und Frühlingszwiebeln durch eine fein gewürfelte Haushaltszwiebel ersetzen.`;
  }
  if (q.includes('aufbewahr') || q.includes('haltbar') || q.includes('einfrier') || q.includes('meal')) {
    return `Luftdicht verpackt hält sich „${recipe.title}“ 2–3 Tage im Kühlschrank. Beim Aufwärmen in der Pfanne 2–3 EL Wasser zugeben, damit die Sauce wieder cremig wird.`;
  }
  if (q.includes('menge') || q.includes('waage') || q.includes('el') || q.includes('tasse')) {
    return hasScale
      ? 'Deine Küchenwaage ist aktiviert — alle Grammangaben stehen direkt an den Zutaten.'
      : 'Richtwerte ohne Waage: 1 gehäufter EL Tomatenmark ≈ 20 g, 1 Tasse ungekochter Reis ≈ 180 g (2 Portionen), 1 gute Handvoll Spaghetti ≈ 100 g.';
  }
  if (q.includes('zeit') || q.includes('schnell')) {
    return `Parallel starten spart ca. 6 Minuten: Erst Wasser im Wasserkocher aufkochen, währenddessen Gemüse grob schneiden und die Pfanne vorheizen (${recipe.prepTime}).`;
  }
  return `Tipp zu „${recipe.title}“: Erst am Ende abschmecken — Tomatenmark oder Sojasauce bringen bereits kräftige Würze mit. ${recipe.equipmentNotes}`;
}
