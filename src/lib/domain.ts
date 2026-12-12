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
  ShoppingPriority,
  SpiceLevel,
  UrgencyStatus,
  WeeklyOffer,
} from './types';
import {
  COOKING_STYLE_OPTIONS,
  EQUIPMENT_GROUPS,
  EXPANDED_STORE_CATALOG,
  REGIONAL_CUISINE_OPTIONS,
} from './catalogs';
import { mergeItemStocks } from './stock';

export const DEFAULT_POSTAL_CODE = '85635';
export const DEFAULT_CITY = 'Höhenkirchen-Siegertsbrunn';
export const DEFAULT_NEARBY_AREAS = 'Brunnthal, Ottobrunn';
export const DEFAULT_RADIUS_KM = 10;
export const DEFAULT_REWE_MARKET_ID = '840153';
export const DEFAULT_LOCATION_HINT =
  '85635 Höhenkirchen-Siegertsbrunn / Brunnthal, Ottobrunn (Aldi Süd)';

export const STORE_CATALOG = EXPANDED_STORE_CATALOG;

export const DEFAULT_STORES: string[] = [
  'Penny',
  'Aldi Süd',
  'Rewe',
  'Edeka',
  'Lidl',
  'Kaufland',
  'dm',
  'Go Asia',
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

const BASIC_EQUIPMENT_SET = new Set(EQUIPMENT_GROUPS[0].items);

export const DEFAULT_EQUIPMENT: Record<string, boolean> = Object.fromEntries(
  EQUIPMENT_GROUPS.flatMap((group) =>
    group.items.map((name) => [name, BASIC_EQUIPMENT_SET.has(name)])
  )
);

export const DIET_OPTIONS = [
  'Alles (ausgewogen & günstig)',
  'Flexitarisch',
  'Vegetarisch',
  'Vegan',
  'Pescatarisch',
  'High-Protein / Sport',
  'Low-Carb',
  'Mediterran',
  'Vollwert / Clean Eating',
] as const;

export const CUISINE_OPTIONS = Array.from(
  new Set([...REGIONAL_CUISINE_OPTIONS, ...COOKING_STYLE_OPTIONS])
);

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
  'lao gan ma',
  'aroy-d',
  'golden phoenix',
  'nongshim',
  'samyang',
  'buldak',
  'yum yum',
  'kewpie',
  'taifun',
  'mae ploy',
  'cock brand',
  'bibigo',
  'sempio',
  'dennree',
  'otafuku',
  'ajinomoto',
  'yamasa',
  'marukome',
  'hikari miso',
  'cj bibigo',
  'ottogi',
  'paldo',
  'indomie',
  'mama',
  'nissin',
  'koka',
  'de cecco',
  'rummo',
  'buitoni',
  'berio',
  'bertolli',
  'laoganma',
  'healthy boy',
  'megachef',
  'squid brand',
  'tiparos',
  'pearl river bridge',
  'haday',
  'lkk',
  'choya',
  'mizkan',
  'shirakiku',
  'hakubaku',
  'jongga',
  'k-classic',
  'k-bio',
  'k-take it veggie',
  'freshona',
  'combino',
  'milbona',
  'vemondo',
  'cucina',
  'gourmet',
  'king\'s crown',
  'dmbio',
  'balea',
  'denkmit',
  'isana',
  'domol',
  'enerbio',
  'rewe bio',
  'edeka bio',
  'naturgut',
  'food for future',
  'penny',
  'andechser',
  'berchtesgadener',
  'bärenmarke',
  'landliebe',
  'müller',
  'ehrmann',
  'danone',
  'zött',
  'zotti',
  'president',
  'galbani',
  'kölln',
  'seitenbacher',
  'schwartau',
  'langnese',
  'darbo',
  'zentis',
  'hela',
  'bautz\'ner',
  'kühne',
  'hengstenberg',
  'bonduelle',
  'iglo',
  'frosta',
  'persil',
  'ariel',
  'somat',
  'finish',
  'pril',
  'frosch',
  'zewa',
  'tempo',
  'nivea',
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
 * einem der 78 lokalen Studio-Produktfotos unter /product-photos/ zu.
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

  // 2. Asiatische Spezialitäten & Nudeln (spezifische Packshots vor generischen Gruppen)
  if (
    combined.includes('gyoza') ||
    combined.includes('dumpling') ||
    combined.includes('teigtasche') ||
    combined.includes('mandu') ||
    combined.includes('dim sum') ||
    combined.includes('wonton') ||
    combined.includes('wantan') ||
    combined.includes('baozi') ||
    combined.includes('frühlingsrolle')
  ) {
    return photoPath('gyoza_bag');
  }
  if (combined.includes('udon')) {
    return photoPath('udon_noodles_pack');
  }
  if (
    combined.includes('reisnudel') ||
    combined.includes('rice noodle') ||
    combined.includes('glasnudel') ||
    combined.includes('pad thai') ||
    combined.includes('pho nudel') ||
    combined.includes('pho-nudel') ||
    combined.includes('vermicelli') ||
    combined.includes('mie-nudel') ||
    combined.includes('mienudel') ||
    combined.includes('soba')
  ) {
    return photoPath('rice_noodles_bag');
  }
  if (
    combined.includes('ramen') ||
    combined.includes('ramyun') ||
    combined.includes('buldak') ||
    combined.includes('instantnudel') ||
    combined.includes('instant nudel') ||
    combined.includes('yum yum') ||
    combined.includes('indomie') ||
    combined.includes('shin ')
  ) {
    return photoPath('ramen_pack');
  }
  if (combined.includes('kimchi')) {
    return photoPath('kimchi_jar');
  }
  if (combined.includes('gochujang') || combined.includes('ssamjang') || combined.includes('doenjang')) {
    return photoPath('gochujang_tub');
  }
  if (combined.includes('miso') || combined.includes('misopaste')) {
    return photoPath('miso_paste_tub');
  }
  if (
    combined.includes('currypaste') ||
    combined.includes('curry paste') ||
    combined.includes('curry-paste') ||
    combined.includes('massaman') ||
    combined.includes('panang') ||
    combined.includes('sambal') ||
    combined.includes('harissa') ||
    combined.includes('laksa') ||
    combined.includes('tom yum paste') ||
    combined.includes('doubanjiang')
  ) {
    return photoPath(pkg === 'tube' ? 'mustard_tube' : 'curry_paste_jar');
  }
  if (combined.includes('nori') || combined.includes('seetang') || combined.includes('algenblatt') || combined.includes('sushi-alge')) {
    return photoPath('nori_sheets_pack');
  }
  if (combined.includes('panko') || combined.includes('paniermehl') || combined.includes('semmelbrösel')) {
    return photoPath('panko_bag');
  }
  if (combined.includes('pak choi') || combined.includes('pakchoi') || combined.includes('bok choy') || combined.includes('bokchoy') || combined.includes('chinakohl') || combined.includes('choi sum') || combined.includes('gai lan')) {
    return photoPath('bok_choy_fresh');
  }
  if (combined.includes('ingwer') || combined.includes('ginger') || combined.includes('galgant') || combined.includes('kurkumawurzel')) {
    return photoPath('ginger_fresh');
  }

  // 3. Hülsenfrüchte, Milch & Alternativen, Pasta, Fisch & Milchprodukte mit Verpackungsvariante
  if (
    combined.includes('linse') ||
    combined.includes('kichererbse') ||
    combined.includes('bohne') ||
    combined.includes('kidney') ||
    combined.includes('mais') ||
    combined.includes('erbse') ||
    combined.includes('edamame') ||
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
    combined.includes('sojadrink') ||
    combined.includes('mandelmilch') ||
    combined.includes('mandeldrink') ||
    combined.includes('reisdrink') ||
    combined.includes('erbsendrink') ||
    combined.includes('barista')
  ) {
    return photoPath('oat_milk_carton');
  }
  if (
    combined.includes('vollmilch') ||
    combined.includes('frischmilch') ||
    combined.includes('h-milch') ||
    combined.includes('weidemilch') ||
    combined.includes('alpenmilch') ||
    combined.includes('buttermilch') ||
    combined.includes('kefir') ||
    combined.includes('milch') ||
    key === 'milk'
  ) {
    return photoPath(pkg === 'can' ? 'coconut_milk_can' : 'milk_carton');
  }
  if (
    combined.includes('penne') ||
    combined.includes('fusilli') ||
    combined.includes('rigatoni') ||
    combined.includes('farfalle') ||
    combined.includes('makkaroni') ||
    combined.includes('tortellini') ||
    (key === 'pasta' && pkg === 'bag')
  ) {
    return photoPath('pasta_bag');
  }
  if (combined.includes('spaghetti') || combined.includes('tagliatelle') || combined.includes('linguine') || combined.includes('pasta') || combined.includes('nudeln') || key === 'pasta') {
    return photoPath('spaghetti_carton');
  }
  if (combined.includes('thunfisch') || combined.includes('sardine') || combined.includes('makrele') || (key === 'fish' && pkg === 'can')) {
    return photoPath('tuna_can');
  }
  if (
    !combined.includes('fischsauce') &&
    !combined.includes('fischsoße') &&
    !combined.includes('fish sauce') &&
    (combined.includes('lachs') || combined.includes('fisch') || combined.includes('garnele') || combined.includes('shrimp') || key === 'fish')
  ) {
    return photoPath('fish_fresh');
  }
  if (combined.includes('frischkäse') || combined.includes('frischkaese') || combined.includes('philadelphia') || combined.includes('exquisa') || combined.includes('mascarpone') || combined.includes('ricotta')) {
    return photoPath('cream_cheese_cup');
  }
  if (
    combined.includes('quark') ||
    combined.includes('joghurt') ||
    combined.includes('skyr') ||
    combined.includes('schmand') ||
    combined.includes('sahne') ||
    combined.includes('crème fraîche') ||
    combined.includes('creme fraiche') ||
    key === 'cream_dairy'
  ) {
    return photoPath('yogurt_cup');
  }

  // 4. Saucen, Öle, Pasten, Gewürze & Aufstriche
  if (combined.includes('sriracha') || combined.includes('sweet chili') || combined.includes('chilisauce') || combined.includes('chilisoße') || combined.includes('tabasco') || combined.includes('hot sauce')) {
    return photoPath('sriracha_bottle');
  }
  if (combined.includes('chiliöl') || combined.includes('chilioel') || combined.includes('lao gan ma') || combined.includes('laoganma') || combined.includes('crispy chili')) {
    return photoPath('chili_oil_bottle');
  }
  if (combined.includes('sesamöl') || combined.includes('sesamoel') || combined.includes('sesame oil')) {
    return photoPath('sesame_oil_bottle');
  }
  if (combined.includes('fischsauce') || combined.includes('fischsoße') || combined.includes('fish sauce') || combined.includes('nam pla') || combined.includes('nuoc mam')) {
    return photoPath('fish_sauce_bottle');
  }
  if (combined.includes('reisessig') || combined.includes('rice vinegar') || combined.includes('mirin') || combined.includes('shaoxing') || combined.includes('kochwein') || combined.includes('apfelessig')) {
    return photoPath('rice_vinegar_bottle');
  }
  if (key === 'oil' || combined.includes('olivenöl') || combined.includes('rapsöl') || combined.includes('sonnenblumenöl') || combined.includes('bratöl') || combined.includes('leinöl')) {
    return photoPath('olive_oil_bottle');
  }
  if (key === 'sauce_bottle' || combined.includes('sojasauce') || combined.includes('sojasoße') || combined.includes('tamari') || combined.includes('teriyaki') || combined.includes('hoisin') || combined.includes('austernsauce') || combined.includes('oyster sauce') || combined.includes('ponzu') || combined.includes('worcester') || combined.includes('balsamico') || combined.includes('essig') || combined.includes('maggi')) {
    return photoPath('soy_sauce_bottle');
  }
  if (combined.includes('ketchup') || combined.includes('bbq') || key === 'bottle') {
    return photoPath('ketchup_bottle');
  }
  if (combined.includes('pesto')) {
    return photoPath(pkg === 'tube' ? 'mustard_tube' : 'pesto_jar');
  }
  if (combined.includes('honig') || combined.includes('ahornsirup') || combined.includes('agavendicksaft')) {
    return photoPath('honey_jar');
  }
  if (combined.includes('marmelade') || combined.includes('konfitüre') || combined.includes('fruchtaufstrich') || combined.includes('gelee') || combined.includes('pflaumenmus')) {
    return photoPath('jam_jar');
  }
  if (combined.includes('mayo') || combined.includes('mayonnaise') || combined.includes('remoulade') || combined.includes('aioli') || combined.includes('kewpie')) {
    return photoPath('mayo_tube');
  }
  if (key === 'tube_condiment' || combined.includes('senf') || combined.includes('wasabi') || combined.includes('meerrettich')) {
    return photoPath('mustard_tube');
  }
  if (key === 'nuts' || combined.includes('erdnussbutter') || combined.includes('erdnussmus') || combined.includes('mandelmus') || combined.includes('cashewmus') || combined.includes('tahini') || combined.includes('sesampaste')) {
    return photoPath('peanut_butter_jar');
  }
  if (key === 'salt' || combined.includes('paprikapulver') || combined.includes('gewürz') || combined.includes('salz') || combined.includes('pfeffer') || combined.includes('currypulver') || combined.includes('kreuzkümmel') || combined.includes('kurkuma') || combined.includes('furikake') || combined.includes('sesam') || combined.includes('brühe') || combined.includes('dashi')) {
    return photoPath('spice_jar');
  }

  // 5. Trockenvorrat, Kühlung, Backwaren
  if (combined.includes('tortilla') || combined.includes('wrap') || combined.includes('dürüm') || combined.includes('fladenbrot') || combined.includes('naan') || combined.includes('pita') || combined.includes('reispapier')) {
    return photoPath('tortilla_wraps_pack');
  }
  if (combined.includes('haferflocken') || combined.includes('müsli') || combined.includes('porridge') || combined.includes('granola') || combined.includes('dinkelflocken') || combined.includes('cornflakes')) {
    return photoPath('oats_bag');
  }
  if (key === 'rice' || combined.includes('reis') || combined.includes('basmati') || combined.includes('jasmin') || combined.includes('risotto') || combined.includes('sushi')) {
    return photoPath('rice_bag');
  }
  if (key === 'flour' || combined.includes('mehl') || combined.includes('zucker') || combined.includes('stärke') || combined.includes('grieß') || combined.includes('couscous') || combined.includes('bulgur') || combined.includes('quinoa')) {
    return photoPath('flour_bag');
  }
  if (key === 'butter' || combined.includes('butter') || combined.includes('margarine') || combined.includes('ghee')) {
    return photoPath('butter_block');
  }
  if (key === 'cheese' || combined.includes('käse') || combined.includes('gouda') || combined.includes('parmesan') || combined.includes('mozzarella') || combined.includes('feta') || combined.includes('cheddar') || combined.includes('halloumi')) {
    return photoPath('cheese_wedge');
  }
  if (key === 'tofu' || combined.includes('tofu') || combined.includes('tempeh') || combined.includes('seitan')) {
    return photoPath('tofu_block');
  }
  if (key === 'egg' || combined.includes('eier') || combined.includes('freilandeier')) {
    return photoPath('eggs_carton');
  }
  if (key === 'bread' || combined.includes('brot') || combined.includes('brötchen') || combined.includes('toast') || combined.includes('baguette') || combined.includes('ciabatta')) {
    return photoPath('bread_loaf');
  }
  if (key === 'meat' || combined.includes('hähnchen') || combined.includes('pute') || combined.includes('hackfleisch') || combined.includes('fleisch') || combined.includes('wurst') || combined.includes('schinken') || combined.includes('speck')) {
    return photoPath('meat_pack');
  }
  if (key === 'frozen' || pkg === 'frozen') {
    return photoPath('frozen_box');
  }
  if (key === 'coffee' || combined.includes('kaffee') || combined.includes('espresso') || combined.includes('tee') || combined.includes('matcha') || combined.includes('kakao')) {
    return photoPath('coffee_bag');
  }

  // 6. Frisches Obst & Gemüse
  if (combined.includes('zitrone') || combined.includes('limette') || combined.includes('lemon') || combined.includes('lime') || combined.includes('yuzu')) {
    return photoPath('lemon_fresh');
  }
  if (combined.includes('spinat') || combined.includes('salat') || combined.includes('rucola') || combined.includes('koriander') || combined.includes('basilikum') || combined.includes('petersilie')) {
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
  if (combined.includes('frühlingszwiebel') || combined.includes('lauch') || combined.includes('porree') || combined.includes('zitronengras') || combined.includes('schnittlauch')) {
    return photoPath('spring_onions_fresh');
  }
  if (key === 'onion' || combined.includes('zwiebel') || combined.includes('schalotte')) {
    return photoPath('onions_bag');
  }
  if (key === 'potato' || combined.includes('kartoffel') || combined.includes('gnocchi') || combined.includes('süßkartoffel')) {
    return photoPath('potatoes_bag');
  }
  if (key === 'cucumber' || combined.includes('gurke') || combined.includes('zucchini') || combined.includes('aubergine')) {
    return photoPath('cucumber_fresh');
  }
  if (key === 'mushroom' || combined.includes('champignon') || combined.includes('shiitake') || combined.includes('enoki') || combined.includes('pilz')) {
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
    const mergedStock = mergeItemStocks(ordered);
    const mergedTags = Array.from(new Set(ordered.flatMap((r) => r.tags ?? [])));
    const location = ordered.find((r) => r.storageLocation)?.storageLocation;
    const store = ordered.find((r) => r.store)?.store;
    const priceEur = ordered.find((r) => typeof r.priceEur === 'number')?.priceEur;
    const notes = ordered.map((r) => r.notes?.trim()).filter(Boolean).join(' · ') || undefined;
    merged.push({
      ...keeper,
      quantity: totalQty,
      photoVerified: verified,
      customImageDataUrl: customImg,
      ...(mergedStock ? { stock: mergedStock } : {}),
      ...(mergedTags.length > 0 ? { tags: mergedTags } : {}),
      ...(location ? { storageLocation: location } : {}),
      ...(store ? { store } : {}),
      ...(priceEur !== undefined ? { priceEur } : {}),
      ...(notes ? { notes } : {}),
    });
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
  const norm = (s: string) =>
    (s || '')
      .trim()
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss');
  const compact = (s: string) => norm(s).replace(/[\s\-_'’./]+/g, '');
  const a = norm(offerStore);
  const b = norm(filterStore);
  if (!b || b === 'alle') return true;
  if (a === b || compact(offerStore) === compact(filterStore)) return true;
  if (
    (a === 'aldi' && (b === 'aldi sued' || b === 'aldi nord')) ||
    (b === 'aldi' && (a === 'aldi sued' || a === 'aldi nord'))
  ) {
    return true;
  }
  const ca = compact(offerStore);
  const cb = compact(filterStore);
  if (ca.includes('goasia') && cb.includes('goasia')) return true;
  if (ca.includes('vinhloi') && cb.includes('vinhloi')) return true;
  if (ca.includes('henglong') && cb.includes('henglong')) return true;
  if (ca.includes('mixmarkt') && cb.includes('mixmarkt')) return true;
  if (ca.includes('denns') && cb.includes('denns')) return true;
  if (ca.includes('biocompany') && cb.includes('biocompany')) return true;
  if (ca.includes('vollcorner') && cb.includes('vollcorner')) return true;
  if (ca.includes('netto') && cb.includes('netto')) {
    const aScottie = a.includes('scottie') || a.includes('schwarz');
    const bScottie = b.includes('scottie') || b.includes('schwarz');
    const aMarken = a.includes('marken');
    const bMarken = b.includes('marken');
    if ((aScottie && bMarken) || (bScottie && aMarken)) return false;
    return true;
  }
  if ((a === 'dm' || a.includes('dm-drogerie') || a.includes('dm drogerie')) && (b === 'dm' || b.includes('dm-drogerie') || b.includes('dm drogerie'))) {
    return true;
  }
  return false;
}

export function computeDiscountPercent(price: number, originalPrice?: number): number {
  if (!originalPrice || !Number.isFinite(originalPrice) || originalPrice <= price || price <= 0) {
    return 0;
  }
  return Math.round(((originalPrice - price) / originalPrice) * 100);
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
  candidates: Array<{
    item: string;
    store: string;
    category?: InventoryCategory;
    offerStore?: string;
    offerPrice?: number;
    priority?: ShoppingPriority;
    note?: string;
  }>,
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
      priority: cand.priority,
      note: cand.note,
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

export interface RescueRankOptions {
  preferredFoods?: string[];
  cuisines?: string[];
  cookingStyles?: string[];
  preferredSpice?: SpiceLevel;
  prioritizeOpened?: boolean;
}

export function rankRescueRecipes(
  catalog: RecipeCard[],
  inventory: InventoryItem[],
  diet: string,
  excluded: ExcludedRule[],
  wish: string,
  refIso: string,
  options?: RescueRankOptions
): Array<{ recipe: RecipeCard; urgentHits: string[]; openHits: string[]; score: number }> {
  const urgentNames = inventory
    .filter((i) => i.status === 'Kritisch (1-2 Tage)')
    .map((i) => i.name.toLowerCase());
  const soonNames = inventory
    .filter((i) => i.status === 'Bald (diese Woche)')
    .map((i) => i.name.toLowerCase());
  const openedNames = inventory
    .filter(
      (i) =>
        (i.stock && i.stock.openUnits.length > 0) ||
        /\((?:¾|½|¼)\s*voll|kleiner\s*rest\)/i.test(i.amount)
    )
    .map((i) => i.name.toLowerCase());
  const allNames = inventory.map((i) => i.name.toLowerCase());
  const wishTokens = meaningfulTokens(wish);
  const prefFoods = (options?.preferredFoods ?? []).map((f) => f.toLowerCase());
  const prefCuisines = (options?.cuisines ?? []).map((c) => c.toLowerCase());
  const prefStyles = (options?.cookingStyles ?? []).map((s) => s.toLowerCase());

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
      const openHits: string[] = [];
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
        if (openedNames.some((n) => n.includes(uLow) || uLow.includes(n))) {
          openHits.push(used);
          if (options?.prioritizeOpened) score += 2.5;
        }
      }
      const text = `${rec.title} ${rec.summary} ${rec.cuisine} ${(rec.cookingStyles ?? []).join(' ')} ${(rec.tags ?? []).join(' ')}`.toLowerCase();
      for (const tok of wishTokens) {
        if (text.includes(tok)) score += 4;
      }
      if (diet === 'High-Protein / Sport' && rec.dietTags.includes('High-Protein / Sport')) {
        score += 3;
      }
      if (prefCuisines.some((c) => rec.cuisine.toLowerCase().includes(c) || c.includes(rec.cuisine.toLowerCase()))) {
        score += 1.5;
      }
      if (prefStyles.some((s) => (rec.cookingStyles ?? []).some((rs) => rs.toLowerCase() === s))) {
        score += 1;
      }
      const ingText = rec.ingredients.map((i) => i.name.toLowerCase()).join(' ');
      for (const fav of prefFoods) {
        if (fav.length >= 3 && (ingText.includes(fav) || text.includes(fav))) {
          score += 0.75;
        }
      }
      if (options?.preferredSpice && rec.spiceLevel === options.preferredSpice) {
        score += 0.5;
      }
      return { recipe: rec, urgentHits, openHits, score };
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
