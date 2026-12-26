import type {
  AldiRegion,
  AppState,
  BudgetCategory,
  CustomStoreSource,
  ExcludedRule,
  FillLevelTag,
  InventoryCategory,
  InventoryItem,
  MealPlan,
  OfferCategory,
  OfferExclusionGroupKey,
  OfferExclusionPreferences,
  OfferFetchReport,
  OfferSourceStatus,
  OfferStoreReport,
  PackagingKind,
  PhotoCandidate,
  RecipeCard,
  ScopeMode,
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
import {
  classifyNonFoodOfferCategory,
  classifyOfferWithConfidence,
  deriveOfferCategory,
  inferInventoryCategory,
  isNonFoodInventoryCategory,
  isNonFoodOfferCategory,
  PET_SUPPLIES_RE,
  repairOfferCategory,
} from './categories';
import {
  areOfferSizesCompatible,
  cleanOfferDisplayName,
  deduplicateOffersCanonical,
  deduplicateOffersCheapestAcrossStores,
  normalizeCanonicalOfferName,
  parseOfferComparableRange,
  scoreOfferImageUrl,
} from './offerDedup';
import {
  isShelfStableNonCriticalItem,
  mergeItemStocks,
  suggestShelfLifeAfterOpen,
  suggestShelfLifeProfile,
} from './stock';

export {
  areOfferSizesCompatible,
  classifyOfferWithConfidence,
  cleanOfferDisplayName,
  deduplicateOffersCanonical,
  deduplicateOffersCheapestAcrossStores,
  deriveOfferCategory,
  inferInventoryCategory,
  isNonFoodInventoryCategory,
  isNonFoodOfferCategory,
  normalizeCanonicalOfferName,
  parseOfferComparableRange,
  repairOfferCategory,
  scoreOfferImageUrl,
};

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
  'gut&günstig',
  'g&g',
  'flying goose',
  'lee kum kee',
  'dr. oetker',
  'dr oetker',
  'oetker',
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
  'edeka',
  'rewe',
  'lidl',
  'aldi',
  'kaufland',
  'dm',
  'rossmann',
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
  'sanella',
  'wiltmann',
  'best moments',
  'namdong',
  'rama',
  'becel',
  'lätta',
  'almette',
  'miracel whip',
  'popp',
  'homann',
  'nadler',
  'appel',
  'birkel',
  'zabler',
  'ferrero',
  'kinder',
  'haribo',
  'storck',
  'bahlsen',
  'coppenrath & wiese',
  'henkell',
  'rotkäppchen',
  'krombacher',
  'bitburger',
  'beck\'s',
  'erdinger',
  'franziskaner',
  'ruffles',
  'ruf',
  'mondamin',
  'go-tan',
  'bamboo garden',
  'tuc',
  'la vie',
  'herta',
  'rana',
  'giovanni rana',
  'sodebo',
  'tulip',
  'reinert',
  'gutfried',
  'gutfleisch',
  'rügenwalder',
  'ruegenwalder',
  'rügenwalder mühle',
  'billie green',
  'wiesenhof',
  'zimbo',
  'meica',
  'abraham',
  'steinhaus',
  'nutella',
  'milka',
  'lindt',
  'ritter sport',
  'wagner',
  'like meat',
  'beyond meat',
  'garden gourmet',
  'greenforce',
  'velmondo',
  'mcdonald\'s',
  'mcdonalds',
  'sainsbury\'s',
  'tesco',
  'carrefour',
  'auchan',
  'leclerc',
  'intermarché',
  'edeka',
  'rewe',
  'aldi',
  'lidl',
  'kaufland',
  'rossmann',
  'dm',
];

const PRIVATE_LABEL_PREFIXES = [
  'rewe beste wahl',
  'rewe feine welt',
  'rewe bio',
  'gut & günstig',
  'gut&günstig',
  'gut und günstig',
  'g&g',
  'best moments',
  'san fabio',
  'mike mitchell\'s',
  'take it veggie',
  'food for future',
  'naturgut',
  'k-classic',
  'k-bio',
  'milsani',
  'milbona',
  'combino',
  'freshona',
  'chef select',
  'italiamo',
  'vitasia',
  'namdong',
  'penny',
  'edeka',
  'rewe',
  'aldi',
  'lidl',
  'kaufland',
  'ja!',
];

export function stripStoreLinePrefix(text: string): string {
  const cleaned = (text || '').replace(/\s+/g, ' ').trim();
  const low = cleaned.toLowerCase().replace(/\s*&\s*/g, ' & ');
  const sorted = [...PRIVATE_LABEL_PREFIXES].sort((a, b) => b.length - a.length);
  for (const prefix of sorted) {
    if (low.startsWith(`${prefix} `)) {
      const normalizedClean = cleaned.replace(/\s*&\s*/g, ' & ');
      const rest = normalizedClean.slice(prefix.length).replace(/^[\s\-–·:]+/, '').trim();
      if (rest.length >= 3) return rest;
    }
  }
  return cleaned;
}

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
  carton: ['tetrapak', 'tetra pak', 'tetrabrik', 'tetra brik', 'brik', 'combibloc', 'karton', 'milchkarton', 'getränkekarton', 'getraenkekarton', 'schachtel', 'box'],
  cup: ['becher', 'cup', 'tub', 'schale', 'wanne', 'tray'],
  bag: ['packung', 'pack', 'beutel', 'netz', 'tüte', 'tuete', 'bag', 'pouch', 'sack', 'standbeutel', 'nachfüllpack'],
  block: ['block', 'stück', 'stueck', 'tafel', 'laib', 'vakuum', 'riegel'],
  frozen: ['tiefkühl', 'tiefkuehl', 'tk', 'tiefgefroren', 'frozen'],
  fresh: ['frisch', 'bund', 'knolle', 'lose', 'rispe', 'kopf', 'frischware'],
};

const DEFAULT_CONTAINER_RULES: Array<[string[], KnownPackagingKind]> = [
  [['tomatenmark', 'tomato paste', 'wasabi', 'zahnpasta', 'knoblauchpaste', 'ingwerpaste', 'senf', 'remoulade'], 'tube'],
  [['kokosmilch', 'kokosnuss-milch', 'kokosnussmilch', 'kokosnuss milch', 'thunfisch', 'dosentomaten', 'gehackte tomaten', 'stückige tomaten', 'geschälte tomaten', 'polpa', 'pizzatomaten', 'mais', 'kidney'], 'can'],
  [['tiefkühl', 'tiefkuehl', 'tk-', 'pizza', 'fischstäbchen', 'schlemmerfilet', 'fries', 'frites', 'pommes', 'wedges', 'kroketten', 'rösti', 'kartoffelpuffer', 'kaisergemüse', 'speiseeis', 'eiscreme', 'joghurt eis', 'joghurteis', 'fruchteis', 'milcheis'], 'frozen'],
  [['passata', 'passierte tomaten', 'sojasauce', 'sojasoße', 'teriyaki', 'essig', 'balsamico', 'sriracha', 'ketchup', 'bbq sauce', 'sweet chili', 'olivenöl', 'rapsöl', 'sonnenblumenöl', 'sesamöl', 'bratöl', 'pflanzencreme', 'pflanzen creme', 'pflanzen-creme', 'bratcreme', 'cola', 'fanta', 'sprite', 'limo', 'saft', 'wasser', 'sprudel', 'bier', 'wein', 'duschgel', 'shampoo', 'spülung', 'spülmittel', 'geschirrspülmittel', 'waschmittel', 'weichspüler', 'allzweckreiniger', 'badreiniger', 'wc-reiniger', 'glasreiniger', 'hygienereiniger', 'duftspüler', 'handseife', 'flüssigseife', 'cremeseife', 'frosch'], 'bottle'],
  [['tomatensauce', 'tomatensoße', 'nudelsauce', 'bolognese', 'sugo', 'marinara', 'arrabbiata', 'erdnussbutter', 'erdnussmus', 'mandelmus', 'tahini', 'pesto', 'honig', 'marmelade', 'konfitüre', 'chiliöl', 'chilioel', 'currypaste', 'paprikapulver', 'gewürz'], 'jar'],
  [['hafermilch', 'haferdrink', 'sojamilch', 'mandelmilch', 'milch', 'eier', 'freilandeier', 'bio-eier', 'spaghetti'], 'carton'],
  [['frischkäse', 'frischkaese', 'hüttenkäse', 'huettenkaese', 'ricotta', 'mascarpone', 'schmand', 'crème fraîche', 'creme fraiche', 'quark', 'joghurt', 'skyr', 'sahne', 'sprühsahne', 'cremefine', 'kochcreme', 'hafersahne', 'sojasahne', 'kokossahne', 'reissahne', 'mandelsahne', 'pflanzensahne'], 'cup'],
  [['butter', 'margarine', 'pflanzenfett', 'kokosfett', 'frittierfett', 'speisefett', 'palmin', 'biskin', 'alsan', 'rama', 'becel', 'sanella', 'lätta', 'tofu', 'tempeh', 'käse', 'kaese', 'gouda', 'parmesan', 'mozzarella', 'mözzarelli', 'mozzarelli', 'cheddar', 'feta', 'brot', 'schokolade', 'bacon', 'speck'], 'block'],
  [['reis', 'basmati', 'jasminreis', 'linse', 'mehl', 'kartoffelmehl', 'kartoffelstärke', 'haferflocken', 'zucker', 'müsli', 'penne', 'fusilli', 'rigatoni', 'kartoffel', 'zwiebel', 'chips', 'nachos', 'knabbermix', 'nussmix', 'studentenfutter', 'kaffee', 'kaffeebohnen', 'spülmaschinentabs', 'geschirrspültabs'], 'bag'],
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

const HOUSEHOLD_ICON_KEYWORDS = [
  'waschmittel',
  'weichspüler',
  'wäscheduft',
  'wäscheparfüm',
  'spülmaschinentabs',
  'geschirrspültabs',
  'spülmaschinen-tabs',
  'geschirrspül-tabs',
  'spültabs',
  'powerballs',
  'geschirrspülmittel',
  'spülmittel',
  'spülbalsam',
  'klarspüler',
  'allzweckreiniger',
  'badreiniger',
  'wc-reiniger',
  'wc-frisch',
  'wc frisch',
  'wc-stein',
  'wc-gel',
  'wc-einhänger',
  'klostein',
  'duftspüler',
  'duftstempel',
  'glasreiniger',
  'bodenreiniger',
  'hygienereiniger',
  'backofenreiniger',
  'edelstahlreiniger',
  'rohrreiniger',
  'abflussreiniger',
  'entkalker',
  'scheuermilch',
  'fleckenentferner',
  'fleckensalz',
  'fleckenspray',
  'gallseife',
  'toilettenpapier',
  'klopapier',
  'küchenrolle',
  'küchentücher',
  'taschentücher',
  'servietten',
  'müllbeutel',
  'gefrierbeutel',
  'alufolie',
  'frischhaltefolie',
  'backpapier',
  'putzschwamm',
  'mikrofasertuch',
  'swiffer',
  'bref',
  'sagrotan',
  'domestos',
  'viss',
  'ajax',
  'der general',
  'pril',
  'fairy',
  'finish',
  'somat',
  'persil',
  'ariel',
  'lenor',
  'vernel',
  'kuschelweich',
  'zewa',
  'tempo',
];

const DRUGSTORE_ICON_KEYWORDS = [
  'gesichtsreiniger',
  'hautreiniger',
  'porenreiniger',
  'reinigungsschaum',
  'reinigungsmilch',
  'shampoo',
  'haarspülung',
  'conditioner',
  'haarkur',
  'duschgel',
  'duschbad',
  'duschcreme',
  'cremedusche',
  'badesalz',
  'schaumbad',
  'handseife',
  'flüssigseife',
  'cremeseife',
  'seife',
  'zahnpasta',
  'zahncreme',
  'zahnbürste',
  'mundspülung',
  'deodorant',
  'deo-roller',
  'deo-spray',
  'bodyspray',
  'bodylotion',
  'bodybutter',
  'körperbutter',
  'handcreme',
  'fußcreme',
  'fußbalsam',
  'gesichtscreme',
  'tagescreme',
  'nachtcreme',
  'pflegecreme',
  'hautcreme',
  'wundschutzcreme',
  'babysanft',
  'babybad',
  'babywaschgel',
  'sonnencreme',
  'sonnenmilch',
  'lippenpflege',
  'labello',
  'mizellenwasser',
  'gesichtsmaske',
  'tuchmaske',
  'rasierer',
  'rasierklinge',
  'rasierschaum',
  'windeln',
  'pampers',
  'feuchttücher',
  'wattepads',
  'tampons',
  'damenbinden',
  'monatsbinden',
  'hygienebinden',
  'slipeinlagen',
  'parfüm',
  'parfum',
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
  [['gesichtsreiniger', 'hautreiniger', 'porenreiniger', 'reinigungsschaum', 'reinigungsmilch'], 'drugstore'],
  [HOUSEHOLD_ICON_KEYWORDS, 'household'],
  [DRUGSTORE_ICON_KEYWORDS, 'drugstore'],
  [['bratpfanne', 'schmorpfanne', 'grillpfanne', 'wokpfanne', 'kochtopf', 'topfset', 'auflaufform', 'backform', 'schneidebrett', 'kochmesser', 'vorratsdose', 'frischhaltedose', 'thermoskanne', 'trinkflasche', 'trinkbecher', 'kaffeebecher', 'thermobecher', 'wasserkocher', 'stabmixer', 'handmixer', 'standmixer', 'kaffeemaschine', 'teelicht', 'tischgrill', 'elektrogrill', 'gasgrill', 'holzkohlegrill', 'kugelgrill'], 'kitchenware'],
  [['batterien', 'batterie', 'akku', 'powerbank', 'ladekabel', 'usb-c', 'ladegerät', 'steckdosenleiste', 'glühbirne', 'leuchtmittel', 'led-lampe', 'led-birne', 'kopfhörer', 'werkzeug', 'akkuschrauber', 'bohrer', 'sägemehl', 'holzmehl'], 'electronics'],
  [['katzenfutter', 'katzennahrung', 'katzennassfutter', 'katzenstreu', 'hundefutter', 'hundenahrung', 'hundenassfutter', 'tiernahrung', 'alleinfuttermittel', 'kaustangen', 'knabberstangen', 'knuspertaschen', 'katzenmilch', 'katzengras', 'sheba', 'whiskas', 'purina', 'vitakraft', 'winston', "max's world", 'maxs world', "mila's world", 'milas world', 'gourmet gold', 'gourmet perle', 'gourmet mon petit', 'felix so gut wie es aussieht', 'felix doppelt lecker', 'cachet', 'romeo', 'dokas', 'dreamies', 'cesar', 'pedigree', 'frolic', 'kitekat', 'animonda', 'dein bestes', 'catsan', "biokat's", 'biokats'], 'pet'],
  [['bettwäsche', 'handtuch', 'duschtuch', 'kopfkissen', 'dekokissen', 'wohndecke', 'fleecedecke', 'socken', 't-shirt', 'jacke', 'pullover'], 'textile'],
  [['blumenerde', 'pflanzerde', 'blumentopf', 'zimmerpflanze', 'topfpflanze', 'weihnachtsstern', 'weihnachtskaktus', 'orchidee', 'christrose', 'gartendünger', 'rasendünger', 'gießkanne', 'hornmehl', 'knochenmehl', 'blutmehl', 'urgesteinsmehl', 'steinmehl'], 'garden'],
  [['tomatenmark (dose)', 'tomatenmark dose', 'dose tomatenmark'], 'tomato_can'],
  [['tomatenmark', 'tomato paste', 'dreifach konzentriert', '3-fach konzentriert'], 'tomato_paste'],
  [['dosentomaten', 'gehackte tomaten', 'stückige tomaten', 'geschälte tomaten', 'polpa', 'pizzatomaten'], 'tomato_can'],
  [['tomatensauce', 'tomatensoße', 'nudelsauce', 'bolognese', 'sugo', 'passata', 'passierte tomaten'], 'sauce_pot'],
  [['chiliöl', 'chilioel', 'knoblauchöl', 'kräuteröl', 'sesamöl', 'olivenöl', 'rapsöl', 'sonnenblumenöl', 'pflanzenöl', 'speiseöl', 'bratöl', 'pflanzencreme', 'pflanzen creme', 'pflanzen-creme', 'bratcreme'], 'oil'],
  [['paprikapulver', 'knoblauchpulver', 'chilipulver', 'chiliflocken', 'currypulver', 'salz', 'pfeffer', 'brühe', 'gewürz'], 'salt'],
  [['joghurt eis', 'joghurteis', 'fruchteis', 'milcheis', 'speiseeis', 'eiscreme', 'frozen yogurt', 'tk-pizza', 'tiefkühl', 'tk-', 'fischstäbchen', 'schlemmerfilet', 'pfannengemüse', 'fries', 'frites', 'pommes', 'wedges', 'kartoffelwedges', 'kroketten', 'rösti', 'kartoffelpuffer', 'kaisergemüse', 'rahmspinat'], 'frozen'],
  [['frischkäse', 'hüttenkäse', 'ricotta', 'mascarpone', 'schmand', 'crème fraîche', 'creme fraiche', 'quark', 'joghurt', 'skyr', 'sahne', 'sprühsahne', 'cremefine', 'kochcreme', 'hafersahne', 'sojasahne', 'kokossahne', 'reissahne', 'mandelsahne', 'pflanzensahne', 'kondensmilch', 'kaffeesahne'], 'cream_dairy'],
  [['kartoffelmehl', 'kartoffelstärke', 'speisestärke', 'maisstärke', 'weizenstärke', 'reismehl', 'maismehl', 'mandelmehl', 'kokosmehl', 'kichererbsenmehl', 'buchweizenmehl', 'sojamehl', 'roggenmehl', 'dinkelmehl', 'weizenmehl', 'vollkornmehl', 'pizzamehl', 'saucenbinder', 'soßenbinder', 'mehl', 'haferflocken', 'zucker', 'müsli', 'backpulver', 'trockenhefe', 'frischhefe', 'natron'], 'flour'],
  [['nutella', 'nuss-nougat', 'schokocreme', 'haselnusscreme', 'erdnussbutter', 'erdnussmus', 'mandelmus', 'tahini', 'nüsse', 'mandeln', 'cashews', 'walnüsse'], 'nuts'],
  [['sojasauce', 'sojasoße', 'teriyaki', 'essig', 'balsamico', 'sriracha'], 'sauce_bottle'],
  [['wasabi', 'senf', 'mayonnaise', 'mayo', 'remoulade', 'currypaste'], 'tube_condiment'],
  [['ketchup', 'bbq sauce', 'sweet chili'], 'bottle'],
  [['spaghetti', 'penne', 'fusilli', 'rigatoni', 'pasta', 'nudeln', 'ramen', 'udon'], 'pasta'],
  [['basmati', 'jasminreis', 'risotto', 'reis'], 'rice'],
  [['kartoffelchips', 'chips', 'flips', 'schokolade', 'pralinen', 'keks', 'cookie', 'riegel', 'protein bar', 'protein-bar', 'waffle bar', 'proteinriegel', 'protein pudding', 'knabbermix', 'nussmix', 'studentenfutter', 'quetschie', 'quetschies', 'quetschbeutel', 'freche freunde', 'gummibärchen', 'haribo', 'popcorn', 'cracker', 'reiscracker', 'reiswaffeln', 'pringles', 'tuc', 'grand dessert', 'mousse au chocolat'], 'snack'],
  [['cola', 'fanta', 'sprite', 'limonade', 'orangensaft', 'apfelsaft', 'schorle', 'radler', 'prosecco', 'eistee', 'mineralwasser'], 'drink'],
  [['kartoffel', 'süßkartoffel', 'gnocchi'], 'potato'],
  [['tomate', 'cherrytomate', 'rispentomate'], 'tomato'],
  [['zwiebel', 'schalotte', 'frühlingszwiebel', 'lauch', 'porree'], 'onion'],
  [['knoblauch'], 'garlic'],
  [['paprika', 'chili', 'peperoni'], 'pepper'],
  [['karotte', 'möhre'], 'carrot'],
  [['gurke', 'zucchini'], 'cucumber'],
  [['brokkoli', 'blumenkohl', 'röschen', 'gemüsemix', 'gemüsetrio', 'spinat', 'salat', 'rucola', 'pak choi', 'kohl', 'petersilie', 'schnittlauch', 'basilikum', 'koriander', 'dill', 'rosmarin', 'thymian'], 'greens'],
  [['champignon', 'shiitake', 'pilz'], 'mushroom'],
  [['apfel', 'birne', 'banane', 'avocado', 'zitrone', 'limette', 'limone', 'orange', 'beeren', 'erdbeer', 'weintraube', 'traube'], 'fruit'],
  [['hafermilch', 'haferdrink', 'sojamilch', 'mandelmilch', 'milch', 'kokosmilch', 'kokosnuss-milch', 'kokosnussmilch'], 'milk'],
  [['gouda', 'mozzarella', 'mözzarelli', 'mozzarelli', 'parmesan', 'cheddar', 'feta', 'emmental', 'käse'], 'cheese'],
  [['butter', 'margarine', 'pflanzenfett', 'kokosfett', 'frittierfett', 'speisefett', 'palmin', 'biskin', 'alsan', 'rama', 'becel', 'sanella', 'lätta'], 'butter'],
  [['freilandeier', 'bio-eier', 'eier', 'ei'], 'egg'],
  [['tofu', 'tempeh', 'seitan'], 'tofu'],
  [['hähnchen', 'pute', 'hackfleisch', 'rind', 'schwein', 'wurst', 'schinken', 'speck', 'bacon', 'salami'], 'meat'],
  [['lachs', 'thunfisch', 'fisch', 'garnele', 'forelle'], 'fish'],
  [['brot', 'toast', 'brötchen', 'semmel', 'baguette', 'wrap', 'tortilla', 'brezel'], 'bread'],
  [['linse', 'kichererbse', 'bohne', 'kidney', 'mais', 'erbse'], 'legumes'],
  [['kaffee', 'espresso', 'cappuccino', 'kaffeebohnen', 'kräutertee', 'grüntee', 'schwarztee', 'kamillentee', 'früchtetee', 'pfefferminztee', 'tee', 'matcha'], 'coffee'],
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
  'fix',
  'fettreduziert',
  'light',
  'fein',
  'feine',
  'kernig',
  'kernige',
  'zart',
  'zarte',
  'extra',
  'dr',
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

const UPPERCASE_KEEP_TOKENS = new Set([
  'GUT',
  'REWE',
  'EDEKA',
  'ALDI',
  'LIDL',
  'PENNY',
  'NORMA',
  'DM',
  'BIO',
  'XXL',
  'UHT',
  'BBQ',
  'LED',
  'USB',
  'TK',
  'JA',
]);

const PRODUCT_OCR_TYPO_RULES: ReadonlyArray<[RegExp, string]> = [
  [/\bm[öo]zzarell[ie]s?\b/gi, 'Mozzarella'],
  [/\bmozzar\.?\b|\bmozz\.?\b/gi, 'Mozzarella'],
  [/\btom\.?\s*mark\b/gi, 'Tomatenmark'],
  [/\bjogh\.?\b|\bnat\.?\s*jogh\.?\b/gi, 'Joghurt'],
  [/\bschin\.?k\.?\b/gi, 'Schinken'],
  [/\bhaferfl\.?\b/gi, 'Haferflocken'],
  [/\bknobl\.?\b/gi, 'Knoblauch'],
  [/\bzwieb\.?\b/gi, 'Zwiebeln'],
];

const LIGHTING_HARDWARE_RE =
  /(?:m[üu]ller[-\s]?licht|gl[üu]hbirne|energiesparlampe|sparbirne|leuchtmittel|halogenlampe|led[-\s]?(?:lampe|birne|leuchte|spot|r[öo]hre|panel|band|strip|licht)|filament[-\s]?led|\be27\b|\be14\b|\bgu10\b|\bgu5\.?3\b|\blumen\b|\bkelvin\b|\bdimmbar\b|\blichtfarbe\b|\bwarmwei[ßs]\b|\bkaltwei[ßs]\b|\btageslichtwei[ßs]\b|\bosram\b|\bpaulmann\b|\bledvance\b|\bphilips\s+hue\b|\bbatterie(?:n)?\b|\bakku\b|\bpowerbank\b|\bladekabel\b|\busb-?c\b|\bladeger[äa]t\b|\bsteckdosenleiste\b|\bwerkzeug\b|\bbohrer\b)/i;

const LIGHTING_BIRNE_CONTEXT_RE =
  /(?:\bbirne\b.*\b(?:led|watt|lumen|volt|lampe|licht|e27|e14|gu10|dimmbar|fassung|sockel)\b|\b(?:led|watt|lumen|volt|lampe|licht|e27|e14|gu10|dimmbar|fassung|sockel)\b.*\bbirne\b|\b\d+(?:[.,]\d+)?\s*w\b.*\b(?:led|birne|lampe|licht|e27|e14|gu10)\b)/i;

const DRUGSTORE_PET_NONFOOD_RE =
  /\b(?:katzenfutter|katzennahrung|katzennassfutter|katzenstreu|hundefutter|hundenahrung|hundenassfutter|hundesnack|tiernahrung|alleinfuttermittel|shampoo|duschgel|waschmittel|megaperls|weichsp[üu]ler|kuschelweich|sp[üu]lmaschinentabs|sp[üu]lmaschinencaps|geschirrsp[üu]ltabs|wc[-\s]?reiniger|wc[-\s]?frisch|rohrreiniger|entkalker|scheuermilch|lufterfrischer|deodorant|bodyspray|deo[-\s]?roll|zahnpasta|zahncreme|windeln|tampons|damenbinden|monatsbinden|hygienebinden|always\s+ultra|rasierklingen|haarfarbe)\b/i;

export function isNonFoodLightingOrHardwareText(text: string): boolean {
  const s = (text || '').trim();
  if (!s) return false;
  return LIGHTING_HARDWARE_RE.test(s) || LIGHTING_BIRNE_CONTEXT_RE.test(s);
}

export function isNonFoodDrugstoreOrPetText(text: string): boolean {
  const s = (text || '').trim();
  if (!s) return false;
  return DRUGSTORE_PET_NONFOOD_RE.test(s);
}

/**
 * Bereinigt Kassenbon-, OCR- und Barcode-Artefakte in Produktnamen
 * (z. B. "Müller MÖZZARELLI 0,89 € x" -> "Müller Mozzarella",
 * "Joghurt Eis mit Fruchtgeschmack -Milchpulver 470g COCON COCON" -> "Joghurt Eis mit Fruchtgeschmack, Milchpulver 470 g Cocon").
 */
export function sanitizeProductName(rawName: string): string {
  let out = (rawName || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .replace(/^[•·\-_*]+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!out) return '';

  // Kassenbon-Preis-/Multiplikator-Artefakte am Ende oder mit Euro-Symbol entfernen
  out = out
    .replace(/\s*=?\s*-?\d{1,4}(?:[.,]\d{2})\s*(?:€|eur|euro)\s*(?:[x×*]\s*\d{0,3})?\s*$/gi, '')
    .replace(/\s+-?\d{1,4}(?:[.,]\d{2})\s*(?:€|eur|euro)\b(?:\s*[x×*]\s*\d{0,3})?/gi, ' ')
    .replace(/\s+(?:€|eur|euro)\s*(?:[x×*]\s*\d{0,3})?\s*$/gi, '')
    .replace(/(?<=\d)\s+[x×*]\s*$/gi, '')
    .replace(/\s+[x×*]\s*$/gi, '')
    .replace(/^\s*\d{1,2}\s+[x×*]\s+(?=[A-ZÄÖÜa-zäöüß])/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Häufige OCR-/Bon-Abkürzungen & Tippfehler korrigieren (z. B. MÖZZARELLI -> Mozzarella)
  for (const [pattern, replacement] of PRODUCT_OCR_TYPO_RULES) {
    out = out.replace(pattern, replacement);
  }

  // OpenFoodFacts/Barcode-Bindestrich-Artefakte wie " -Milchpulver" -> ", Milchpulver"
  out = out.replace(/\s+-\s*([A-Za-zÄÖÜäöüß]{3,})/g, ', $1');

  // Gewichtseinheiten sauber trennen ("470g" -> "470 g"), aber keine Marken wie "E27" anfassen
  out = out.replace(/\b(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/gi, (_, num: string, unit: string) => `${num} ${unit.toLowerCase()}`);

  // Doppelte aufeinanderfolgende Wörter entfernen ("COCON COCON" -> "Cocon")
  out = out.replace(/\b([A-Za-zÄÖÜäöüß]{3,})\s+\1\b/gi, (_, w: string) => {
    if (w === w.toUpperCase() && w.length >= 4 && !UPPERCASE_KEEP_TOKENS.has(w)) {
      return `${w[0].toUpperCase()}${w.slice(1).toLowerCase()}`;
    }
    return w;
  });

  // Abschließende alleinstehende ALL-CAPS-Markenwörter (>=4 Zeichen, keine Markenkürzel) lesbarer machen
  out = out.replace(/\s+([A-ZÄÖÜ]{4,})$/, (_, tail: string) => {
    if (UPPERCASE_KEEP_TOKENS.has(tail)) return ` ${tail}`;
    return ` ${tail[0]}${tail.slice(1).toLowerCase()}`;
  });

  return out.replace(/^[\s,·;:-]+|[\s,·;:-]+$/g, '').replace(/\s+/g, ' ').trim();
}

const COMPOUND_ICON_RULES_COMPILED: Array<{
  key: string;
  matchers: Array<string | RegExp>;
}> = COMPOUND_ICON_RULES.map(([keywords, key]) => ({
  key,
  matchers: keywords.map((kw) => {
    if (kw.length <= 3) {
      const esc = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(?:^|[^a-zäöüß0-9])${esc}(?=$|[^a-zäöüß0-9])`, 'i');
    }
    return kw;
  }),
}));

const ICON_KEY_CACHE = new Map<string, string>();

export function resolveIngredientIconKey(name: string): string {
  const rawKey = name || '';
  const cached = ICON_KEY_CACHE.get(rawKey);
  if (cached !== undefined) return cached;

  const clean = sanitizeProductName(rawKey);
  const low = clean.toLowerCase();
  let resolved = 'pantry_generic';

  if (!low) {
    resolved = 'pantry_generic';
  } else if (low.includes('tomatenmark') && /\b(dose|tin|konserve)\b/.test(low)) {
    resolved = 'tomato_can';
  } else {
    const nonFoodCategory = classifyNonFoodOfferCategory(clean);
    if (nonFoodCategory === 'Technik, Freizeit & Sonstiges') {
      if (PET_SUPPLIES_RE.test(clean)) resolved = 'pet';
      else if (/(?:bettwäsche|handtuch|duschtuch|kopfkissen|dekokissen|wohndecke|fleecedecke|socken|t-shirt|jacke|pullover|jeans|pyjama|schuhe|hausschuhe|leggings)/i.test(low)) {
        resolved = 'textile';
      } else if (/(?:blumenerde|pflanzerde|blumentopf|zimmerpflanze|topfpflanze|weihnachtsstern|weihnachtskaktus|orchidee|christrose|gartendünger|rasendünger|gießkanne|hornmehl|knochenmehl|blutmehl|urgesteinsmehl|steinmehl|pflanze)/i.test(low)) {
        resolved = 'garden';
      } else {
        resolved = 'electronics';
      }
    } else if (nonFoodCategory === 'Haushalt & Reinigung') {
      resolved = 'household';
    } else if (nonFoodCategory === 'Drogerie & Pflege') {
      resolved = 'drugstore';
    } else if (nonFoodCategory === 'Küche & Wohnen') {
      if (/(?:bettwäsche|handtuch|duschtuch|kopfkissen|dekokissen|wohndecke|fleecedecke)/i.test(low)) {
        resolved = 'textile';
      } else {
        resolved = 'kitchenware';
      }
    } else {
      outer: for (const rule of COMPOUND_ICON_RULES_COMPILED) {
        for (const m of rule.matchers) {
          if (typeof m === 'string' ? low.includes(m) : m.test(low)) {
            resolved = rule.key;
            break outer;
          }
        }
      }
    }
  }

  if (ICON_KEY_CACHE.size >= 3000) ICON_KEY_CACHE.clear();
  ICON_KEY_CACHE.set(rawKey, resolved);
  return resolved;
}

const BRAND_CANONICAL_ALIASES: Record<string, string> = {
  'dr oetker': 'dr. oetker',
  oetker: 'dr. oetker',
  'gut&günstig': 'gut & günstig',
  'gut und günstig': 'gut & günstig',
  'g&g': 'gut & günstig',
};

const STORE_BRAND_FAMILIES: ReadonlyArray<ReadonlyArray<string>> = [
  ['gut & günstig', 'edeka', 'edeka bio'],
  ['rewe beste wahl', 'rewe feine welt', 'rewe bio', 'ja!', 'rewe'],
  ['best moments', 'san fabio', 'naturgut', 'food for future', 'penny'],
  ['milbona', 'freshona', 'combino', 'italiamo', 'vitasia', 'chef select', 'lidl'],
  ['milsani', 'cucina', 'aldi'],
  ['k-classic', 'k-bio', 'k-take it veggie', 'kaufland'],
  ['balea', 'dmbio', 'denkmit', 'dm'],
  ['isana', 'domol', 'enerbio', 'rossmann'],
];

export function brandsShareFamily(brandA: string, brandB: string): boolean {
  const a = (BRAND_CANONICAL_ALIASES[brandA.toLowerCase()] ?? brandA).toLowerCase();
  const b = (BRAND_CANONICAL_ALIASES[brandB.toLowerCase()] ?? brandB).toLowerCase();
  if (a === b) return true;
  return STORE_BRAND_FAMILIES.some((fam) => fam.includes(a) && fam.includes(b));
}

function normalizeBrandSearchText(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\bm[üu]ller[-\s]?licht\b/g, ' muellerlicht ')
    .replace(/\bdr\.?\s*/g, 'dr ')
    .replace(/\s*&\s*/g, ' & ');
}

export function cleanOffBrandLabel(rawBrand: string): string {
  return (rawBrand || '')
    .split(',')
    .map((part) => part.trim().replace(/^[a-z]{2,3}:/i, '').trim())
    .filter(Boolean)[0] || '';
}

const KNOWN_BRAND_PATTERNS: Array<{
  canonical: string;
  regex: RegExp;
  escaped: string;
}> = KNOWN_BRANDS.map((brand) => {
  const brandNorm = normalizeBrandSearchText(brand);
  const escaped = brandNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return {
    canonical: BRAND_CANONICAL_ALIASES[brand] ?? brand,
    regex: new RegExp(`(^|[^a-zäöüß0-9])${escaped}($|[^a-zäöüß0-9])`, 'i'),
    escaped,
  };
});

const KNOWN_BRAND_PREFILTER_RE = new RegExp(
  `(?:^|[^a-zäöüß0-9])(?:${KNOWN_BRAND_PATTERNS.map((p) => p.escaped).join('|')})(?=$|[^a-zäöüß0-9])`,
  'i'
);

const DETECT_KNOWN_BRANDS_CACHE = new Map<string, string[]>();

export function detectKnownBrands(text: string): string[] {
  const key = text || '';
  const cached = DETECT_KNOWN_BRANDS_CACHE.get(key);
  if (cached !== undefined) return [...cached];

  const withoutPrefix = key.replace(/\b[a-z]{2,3}:(?=[a-zäöüß0-9])/gi, ' ');
  const low = normalizeBrandSearchText(withoutPrefix);
  const found: string[] = [];

  if (KNOWN_BRAND_PREFILTER_RE.test(low)) {
    for (const pat of KNOWN_BRAND_PATTERNS) {
      if (pat.regex.test(low)) {
        if (
          !found.includes(pat.canonical) &&
          !found.some((existing) => existing !== pat.canonical && existing.includes(pat.canonical))
        ) {
          found.push(pat.canonical);
        }
      }
    }
  }

  if (DETECT_KNOWN_BRANDS_CACHE.size >= 3000) DETECT_KNOWN_BRANDS_CACHE.clear();
  DETECT_KNOWN_BRANDS_CACHE.set(key, found);
  return [...found];
}

const CONTAINER_KEYWORD_PATTERNS: Array<{ kind: KnownPackagingKind; regex: RegExp }> = (
  Object.entries(CONTAINER_KEYWORDS) as Array<[KnownPackagingKind, string[]]>
).map(([kind, words]) => {
  const alt = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return {
    kind,
    regex: new RegExp(`(^|[^a-zäöüß])(?:${alt})(?=$|[^a-zäöüß])`, 'i'),
  };
});

const DETECT_CONTAINER_CACHE = new Map<string, string>();

export function detectContainerKind(text: string, applyDefaults = false): string {
  const cacheKey = `${applyDefaults ? '1' : '0'}:${text || ''}`;
  const cached = DETECT_CONTAINER_CACHE.get(cacheKey);
  if (cached !== undefined) return cached;

  const low = (text || '')
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/kokosnuss[-\s]?milch/g, 'kokosmilch');
  let result = '';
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

  if (DETECT_CONTAINER_CACHE.size >= 3000) DETECT_CONTAINER_CACHE.clear();
  DETECT_CONTAINER_CACHE.set(cacheKey, result);
  return result;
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

export interface StudioProductPhoto {
  stem: string;
  label: string;
  imageUrl: string;
  packaging: KnownPackagingKind;
  iconKey: string;
  keywords: string[];
}

export const STUDIO_PRODUCT_PHOTOS: ReadonlyArray<StudioProductPhoto> = [
  { stem: 'batteries_pack', label: 'Batterien & Akkus', imageUrl: '/product-photos/batteries_pack.jpg', packaging: 'bag', iconKey: 'electronics', keywords: ['batterie', 'akku', 'varta', 'duracell', 'kabel', 'elektronik'] },
  { stem: 'bok_choy_fresh', label: 'Pak Choi / Chinakohl', imageUrl: '/product-photos/bok_choy_fresh.jpg', packaging: 'fresh', iconKey: 'greens', keywords: ['pak choi', 'bok choy', 'chinakohl', 'blattgemüse'] },
  { stem: 'bread_loaf', label: 'Brot, Brötchen & Toast', imageUrl: '/product-photos/bread_loaf.jpg', packaging: 'bag', iconKey: 'bread', keywords: ['brot', 'brötchen', 'toast', 'baguette', 'ciabatta', 'semmel'] },
  { stem: 'broccoli_fresh', label: 'Brokkoli & Kohl', imageUrl: '/product-photos/broccoli_fresh.jpg', packaging: 'fresh', iconKey: 'greens', keywords: ['brokkoli', 'blumenkohl', 'kohl', 'gemüse'] },
  { stem: 'butter_block', label: 'Butter & Margarine', imageUrl: '/product-photos/butter_block.jpg', packaging: 'block', iconKey: 'butter', keywords: ['butter', 'margarine', 'ghee', 'butterschmalz', 'kerrygold'] },
  { stem: 'carrots_fresh', label: 'Karotten & Möhren', imageUrl: '/product-photos/carrots_fresh.jpg', packaging: 'fresh', iconKey: 'carrot', keywords: ['karotte', 'möhre', 'suppengrün', 'pastinake'] },
  { stem: 'cheese_wedge', label: 'Käse & Parmesan', imageUrl: '/product-photos/cheese_wedge.jpg', packaging: 'block', iconKey: 'cheese', keywords: ['käse', 'gouda', 'parmesan', 'mozzarella', 'feta', 'cheddar', 'halloumi'] },
  { stem: 'chili_oil_bottle', label: 'Chiliöl & Crispy Chili', imageUrl: '/product-photos/chili_oil_bottle.jpg', packaging: 'bottle', iconKey: 'oil', keywords: ['chiliöl', 'lao gan ma', 'laoganma', 'würzöl'] },
  { stem: 'chips_bag', label: 'Chips & Knabbereien', imageUrl: '/product-photos/chips_bag.jpg', packaging: 'bag', iconKey: 'snack', keywords: ['chips', 'nachos', 'popcorn', 'flips', 'cracker', 'nüsse'] },
  { stem: 'chocolate_bar', label: 'Schokolade & Riegel', imageUrl: '/product-photos/chocolate_bar.jpg', packaging: 'bag', iconKey: 'snack', keywords: ['schokolade', 'riegel', 'praline', 'keks', 'cookie'] },
  { stem: 'coconut_milk_can', label: 'Kokosmilch (Dose)', imageUrl: '/product-photos/coconut_milk_can.jpg', packaging: 'can', iconKey: 'milk', keywords: ['kokosmilch', 'kokoscreme', 'dose'] },
  { stem: 'coffee_bag', label: 'Kaffee, Tee & Kakao', imageUrl: '/product-photos/coffee_bag.jpg', packaging: 'bag', iconKey: 'coffee', keywords: ['kaffee', 'espresso', 'tee', 'matcha', 'kakao'] },
  { stem: 'cola_bottle', label: 'Getränke & Schorlen', imageUrl: '/product-photos/cola_bottle.jpg', packaging: 'bottle', iconKey: 'drink', keywords: ['cola', 'limo', 'saft', 'schorle', 'eistee', 'getränk', 'bier', 'wasser'] },
  { stem: 'cream_cheese_cup', label: 'Frischkäse & Dips', imageUrl: '/product-photos/cream_cheese_cup.jpg', packaging: 'cup', iconKey: 'cream_dairy', keywords: ['frischkäse', 'hummus', 'tzatziki', 'mascarpone', 'ricotta', 'dip'] },
  { stem: 'cucumber_fresh', label: 'Gurke & Zucchini', imageUrl: '/product-photos/cucumber_fresh.jpg', packaging: 'fresh', iconKey: 'cucumber', keywords: ['gurke', 'zucchini', 'aubergine'] },
  { stem: 'curry_paste_jar', label: 'Currypaste & Würzpaste', imageUrl: '/product-photos/curry_paste_jar.jpg', packaging: 'jar', iconKey: 'sauce_pot', keywords: ['currypaste', 'sambal', 'harissa', 'laksa', 'massaman'] },
  { stem: 'detergent_bottle', label: 'Wasch- & Reinigungsmittel', imageUrl: '/product-photos/detergent_bottle.jpg', packaging: 'bottle', iconKey: 'household', keywords: ['waschmittel', 'spülmittel', 'reiniger', 'weichspüler', 'persil'] },
  { stem: 'dish_tabs_box', label: 'Spülmaschinentabs', imageUrl: '/product-photos/dish_tabs_box.jpg', packaging: 'carton', iconKey: 'household', keywords: ['spülmaschinentabs', 'tabs', 'finish', 'somat'] },
  { stem: 'eggs_carton', label: 'Eier-Karton', imageUrl: '/product-photos/eggs_carton.jpg', packaging: 'carton', iconKey: 'egg', keywords: ['eier', 'freilandeier', 'bio-eier'] },
  { stem: 'fish_fresh', label: 'Lachs, Fisch & Garnelen', imageUrl: '/product-photos/fish_fresh.jpg', packaging: 'fresh', iconKey: 'fish', keywords: ['lachs', 'fisch', 'garnele', 'shrimp', 'forelle', 'kabeljau'] },
  { stem: 'fish_sauce_bottle', label: 'Fischsauce', imageUrl: '/product-photos/fish_sauce_bottle.jpg', packaging: 'bottle', iconKey: 'sauce_bottle', keywords: ['fischsauce', 'fischsoße', 'nam pla'] },
  { stem: 'flour_bag', label: 'Mehl, Zucker & Backzutaten', imageUrl: '/product-photos/flour_bag.jpg', packaging: 'bag', iconKey: 'flour', keywords: ['mehl', 'zucker', 'stärke', 'grieß', 'couscous', 'bulgur', 'quinoa'] },
  { stem: 'frozen_box', label: 'Tiefkühlkost & Pizza', imageUrl: '/product-photos/frozen_box.jpg', packaging: 'frozen', iconKey: 'frozen', keywords: ['tiefkühl', 'tk', 'pizza', 'fischstäbchen', 'eis', 'pommes'] },
  { stem: 'fruit_fresh', label: 'Frisches Obst & Beeren', imageUrl: '/product-photos/fruit_fresh.jpg', packaging: 'fresh', iconKey: 'fruit', keywords: ['obst', 'apfel', 'banane', 'birne', 'beeren', 'erdbeere', 'blaubeere', 'avocado', 'traube'] },
  { stem: 'frying_pan', label: 'Pfanne & Küchenzubehör', imageUrl: '/product-photos/frying_pan.jpg', packaging: 'fresh', iconKey: 'kitchenware', keywords: ['pfanne', 'bratpfanne', 'topf', 'küche'] },
  { stem: 'garlic_fresh', label: 'Knoblauch', imageUrl: '/product-photos/garlic_fresh.jpg', packaging: 'fresh', iconKey: 'garlic', keywords: ['knoblauch', 'knoblauchzehe'] },
  { stem: 'generic_jar', label: 'Vorratsglas (allgemein)', imageUrl: '/product-photos/generic_jar.jpg', packaging: 'jar', iconKey: 'pantry_generic', keywords: ['glas', 'konserve', 'eingelegt', 'vorrat'] },
  { stem: 'ginger_fresh', label: 'Ingwer & Kurkuma', imageUrl: '/product-photos/ginger_fresh.jpg', packaging: 'fresh', iconKey: 'greens', keywords: ['ingwer', 'galgant', 'kurkumawurzel'] },
  { stem: 'gochujang_tub', label: 'Gochujang & Ssamjang', imageUrl: '/product-photos/gochujang_tub.jpg', packaging: 'cup', iconKey: 'sauce_pot', keywords: ['gochujang', 'ssamjang', 'doenjang'] },
  { stem: 'gyoza_bag', label: 'Gyoza & Teigtaschen', imageUrl: '/product-photos/gyoza_bag.jpg', packaging: 'bag', iconKey: 'pasta', keywords: ['gyoza', 'dumpling', 'teigtasche', 'mandu', 'wonton'] },
  { stem: 'honey_jar', label: 'Honig & Sirup', imageUrl: '/product-photos/honey_jar.jpg', packaging: 'jar', iconKey: 'sauce_pot', keywords: ['honig', 'ahornsirup', 'agavendicksaft'] },
  { stem: 'jam_jar', label: 'Marmelade & Aufstrich', imageUrl: '/product-photos/jam_jar.jpg', packaging: 'jar', iconKey: 'sauce_pot', keywords: ['marmelade', 'konfitüre', 'fruchtaufstrich', 'pflaumenmus'] },
  { stem: 'ketchup_bottle', label: 'Ketchup & BBQ-Sauce', imageUrl: '/product-photos/ketchup_bottle.jpg', packaging: 'bottle', iconKey: 'bottle', keywords: ['ketchup', 'bbq', 'grillsauce'] },
  { stem: 'kimchi_jar', label: 'Kimchi im Glas', imageUrl: '/product-photos/kimchi_jar.jpg', packaging: 'jar', iconKey: 'greens', keywords: ['kimchi', 'fermentiert'] },
  { stem: 'legumes_can', label: 'Hülsenfrüchte & Mais (Dose)', imageUrl: '/product-photos/legumes_can.jpg', packaging: 'can', iconKey: 'legumes', keywords: ['kichererbsen', 'kidneybohnen', 'bohnen', 'mais', 'erbsen', 'dose'] },
  { stem: 'lemon_fresh', label: 'Zitrone & Limette', imageUrl: '/product-photos/lemon_fresh.jpg', packaging: 'fresh', iconKey: 'fruit', keywords: ['zitrone', 'limette', 'yuzu'] },
  { stem: 'lentils_bag', label: 'Linsen & getr. Hülsenfrüchte', imageUrl: '/product-photos/lentils_bag.jpg', packaging: 'bag', iconKey: 'legumes', keywords: ['linsen', 'rote linsen', 'belugalinsen', 'kichererbsen'] },
  { stem: 'mayo_tube', label: 'Mayonnaise & Remoulade', imageUrl: '/product-photos/mayo_tube.jpg', packaging: 'tube', iconKey: 'tube_condiment', keywords: ['mayo', 'mayonnaise', 'remoulade', 'aioli', 'kewpie'] },
  { stem: 'meat_pack', label: 'Fleisch, Geflügel & Wurst', imageUrl: '/product-photos/meat_pack.jpg', packaging: 'block', iconKey: 'meat', keywords: ['hähnchen', 'pute', 'hackfleisch', 'rind', 'schinken', 'speck', 'wurst'] },
  { stem: 'milk_carton', label: 'Milch, Buttermilch & Kefir', imageUrl: '/product-photos/milk_carton.jpg', packaging: 'carton', iconKey: 'milk', keywords: ['vollmilch', 'frischmilch', 'h-milch', 'milch', 'buttermilch', 'kefir'] },
  { stem: 'miso_paste_tub', label: 'Miso-Paste', imageUrl: '/product-photos/miso_paste_tub.jpg', packaging: 'cup', iconKey: 'sauce_pot', keywords: ['miso', 'misopaste'] },
  { stem: 'mushrooms_fresh', label: 'Pilze & Champignons', imageUrl: '/product-photos/mushrooms_fresh.jpg', packaging: 'fresh', iconKey: 'mushroom', keywords: ['champignon', 'shiitake', 'pilze', 'pfifferling', 'enoki'] },
  { stem: 'mustard_tube', label: 'Senf, Wasabi & Paste (Tube)', imageUrl: '/product-photos/mustard_tube.jpg', packaging: 'tube', iconKey: 'tube_condiment', keywords: ['senf', 'wasabi', 'meerrettich', 'knoblauchpaste'] },
  { stem: 'nori_sheets_pack', label: 'Nori-Blätter & Seetang', imageUrl: '/product-photos/nori_sheets_pack.jpg', packaging: 'bag', iconKey: 'greens', keywords: ['nori', 'seetang', 'sushi', 'algen'] },
  { stem: 'oat_milk_carton', label: 'Haferdrink & Pflanzendrink', imageUrl: '/product-photos/oat_milk_carton.jpg', packaging: 'carton', iconKey: 'milk', keywords: ['haferdrink', 'hafermilch', 'sojadrink', 'mandeldrink', 'oatly', 'barista'] },
  { stem: 'oats_bag', label: 'Haferflocken & Müsli', imageUrl: '/product-photos/oats_bag.jpg', packaging: 'bag', iconKey: 'flour', keywords: ['haferflocken', 'müsli', 'porridge', 'granola', 'cornflakes'] },
  { stem: 'olive_oil_bottle', label: 'Speiseöl (Oliven/Raps)', imageUrl: '/product-photos/olive_oil_bottle.jpg', packaging: 'bottle', iconKey: 'oil', keywords: ['olivenöl', 'rapsöl', 'sonnenblumenöl', 'bratöl', 'leinöl'] },
  { stem: 'onions_bag', label: 'Zwiebeln & Schalotten', imageUrl: '/product-photos/onions_bag.jpg', packaging: 'bag', iconKey: 'onion', keywords: ['zwiebel', 'schalotte'] },
  { stem: 'panko_bag', label: 'Panko & Paniermehl', imageUrl: '/product-photos/panko_bag.jpg', packaging: 'bag', iconKey: 'flour', keywords: ['panko', 'paniermehl', 'semmelbrösel'] },
  { stem: 'paper_rolls', label: 'Küchenrolle & Toilettenpapier', imageUrl: '/product-photos/paper_rolls.jpg', packaging: 'bag', iconKey: 'household', keywords: ['toilettenpapier', 'klopapier', 'küchenrolle', 'taschentücher'] },
  { stem: 'passata_jar', label: 'Passierte Tomaten (Flasche/Glas)', imageUrl: '/product-photos/passata_jar.jpg', packaging: 'jar', iconKey: 'tomato_can', keywords: ['passata', 'passierte tomaten'] },
  { stem: 'pasta_bag', label: 'Pasta (Penne/Fusilli) & Teigwaren', imageUrl: '/product-photos/pasta_bag.jpg', packaging: 'bag', iconKey: 'pasta', keywords: ['penne', 'fusilli', 'rigatoni', 'farfalle', 'tortellini', 'ravioli'] },
  { stem: 'peanut_butter_jar', label: 'Erdnussbutter, Nussmus & Nüsse', imageUrl: '/product-photos/peanut_butter_jar.jpg', packaging: 'jar', iconKey: 'nuts', keywords: ['erdnussbutter', 'erdnussmus', 'nutella', 'mandelmus', 'tahini', 'nüsse', 'mandeln', 'walnüsse'] },
  { stem: 'pepper_fresh', label: 'Paprika & Chili', imageUrl: '/product-photos/pepper_fresh.jpg', packaging: 'fresh', iconKey: 'pepper', keywords: ['paprika', 'chili', 'peperoni'] },
  { stem: 'pesto_jar', label: 'Pesto im Glas', imageUrl: '/product-photos/pesto_jar.jpg', packaging: 'jar', iconKey: 'sauce_pot', keywords: ['pesto', 'basilikumpesto'] },
  { stem: 'potatoes_bag', label: 'Kartoffeln & Gnocchi', imageUrl: '/product-photos/potatoes_bag.jpg', packaging: 'bag', iconKey: 'potato', keywords: ['kartoffel', 'süßkartoffel', 'gnocchi'] },
  { stem: 'ramen_pack', label: 'Ramen & Instant-Nudeln', imageUrl: '/product-photos/ramen_pack.jpg', packaging: 'bag', iconKey: 'pasta', keywords: ['ramen', 'ramyun', 'buldak', 'instantnudel', 'yum yum'] },
  { stem: 'rice_bag', label: 'Reis (Jasmin/Basmati)', imageUrl: '/product-photos/rice_bag.jpg', packaging: 'bag', iconKey: 'rice', keywords: ['reis', 'jasminreis', 'basmati', 'risotto', 'sushireis'] },
  { stem: 'rice_noodles_bag', label: 'Reisnudeln, Glas- & Mie-Nudeln', imageUrl: '/product-photos/rice_noodles_bag.jpg', packaging: 'bag', iconKey: 'pasta', keywords: ['reisnudel', 'glasnudel', 'mienudel', 'pad thai', 'soba'] },
  { stem: 'rice_vinegar_bottle', label: 'Reisessig, Mirin & Essig', imageUrl: '/product-photos/rice_vinegar_bottle.jpg', packaging: 'bottle', iconKey: 'sauce_bottle', keywords: ['reisessig', 'mirin', 'apfelessig', 'shaoxing'] },
  { stem: 'sesame_oil_bottle', label: 'Sesamöl', imageUrl: '/product-photos/sesame_oil_bottle.jpg', packaging: 'bottle', iconKey: 'oil', keywords: ['sesamöl', 'sesamoel'] },
  { stem: 'shower_gel_bottle', label: 'Drogerie, Shampoo & Pflege', imageUrl: '/product-photos/shower_gel_bottle.jpg', packaging: 'bottle', iconKey: 'drugstore', keywords: ['duschgel', 'shampoo', 'seife', 'balea', 'creme', 'lotion', 'zahnpasta'] },
  { stem: 'soy_sauce_bottle', label: 'Sojasauce & Asiasaucen', imageUrl: '/product-photos/soy_sauce_bottle.jpg', packaging: 'bottle', iconKey: 'sauce_bottle', keywords: ['sojasauce', 'sojasoße', 'teriyaki', 'tamari', 'hoisin', 'balsamico', 'essig'] },
  { stem: 'spaghetti_carton', label: 'Spaghetti & Bandnudeln', imageUrl: '/product-photos/spaghetti_carton.jpg', packaging: 'carton', iconKey: 'pasta', keywords: ['spaghetti', 'tagliatelle', 'linguine', 'nudeln', 'pasta'] },
  { stem: 'spice_jar', label: 'Gewürze, Salz & Brühe', imageUrl: '/product-photos/spice_jar.jpg', packaging: 'jar', iconKey: 'salt', keywords: ['gewürz', 'salz', 'pfeffer', 'paprikapulver', 'currypulver', 'brühe', 'sesam'] },
  { stem: 'spinach_fresh', label: 'Spinat, Salat & Kräuter', imageUrl: '/product-photos/spinach_fresh.jpg', packaging: 'fresh', iconKey: 'greens', keywords: ['spinat', 'salat', 'rucola', 'basilikum', 'petersilie', 'koriander'] },
  { stem: 'spring_onions_fresh', label: 'Frühlingszwiebeln & Lauch', imageUrl: '/product-photos/spring_onions_fresh.jpg', packaging: 'fresh', iconKey: 'onion', keywords: ['frühlingszwiebel', 'lauch', 'porree', 'schnittlauch', 'zitronengras'] },
  { stem: 'sriracha_bottle', label: 'Sriracha & Chilisauce', imageUrl: '/product-photos/sriracha_bottle.jpg', packaging: 'bottle', iconKey: 'bottle', keywords: ['sriracha', 'chilisauce', 'sweet chili', 'hot sauce'] },
  { stem: 'tofu_block', label: 'Tofu, Tempeh & Seitan', imageUrl: '/product-photos/tofu_block.jpg', packaging: 'block', iconKey: 'tofu', keywords: ['tofu', 'räuchertofu', 'tempeh', 'seitan'] },
  { stem: 'tomato_can', label: 'Dosentomaten / Polpa', imageUrl: '/product-photos/tomato_can.jpg', packaging: 'can', iconKey: 'tomato_can', keywords: ['dosentomaten', 'polpa', 'gehackte tomaten', 'tomaten dose'] },
  { stem: 'tomato_fresh', label: 'Frische Tomaten', imageUrl: '/product-photos/tomato_fresh.jpg', packaging: 'fresh', iconKey: 'tomato', keywords: ['tomaten', 'cherrytomaten', 'rispentomaten'] },
  { stem: 'tomato_paste_can', label: 'Tomatenmark (Dose)', imageUrl: '/product-photos/tomato_paste_can.jpg', packaging: 'can', iconKey: 'tomato_can', keywords: ['tomatenmark dose', 'mutti'] },
  { stem: 'tomato_paste_tube', label: 'Tomatenmark (Tube)', imageUrl: '/product-photos/tomato_paste_tube.jpg', packaging: 'tube', iconKey: 'tomato_paste', keywords: ['tomatenmark', 'tomatenmark tube', 'san fabio'] },
  { stem: 'tomato_sauce_jar', label: 'Tomatensauce & Sugo (Glas)', imageUrl: '/product-photos/tomato_sauce_jar.jpg', packaging: 'jar', iconKey: 'sauce_pot', keywords: ['tomatensauce', 'sugo', 'bolognese', 'arrabbiata'] },
  { stem: 'tortilla_wraps_pack', label: 'Tortilla-Wraps & Fladenbrot', imageUrl: '/product-photos/tortilla_wraps_pack.jpg', packaging: 'bag', iconKey: 'bread', keywords: ['tortilla', 'wrap', 'fladenbrot', 'naan', 'pita', 'pizzateig'] },
  { stem: 'tuna_can', label: 'Thunfisch & Fischkonserve', imageUrl: '/product-photos/tuna_can.jpg', packaging: 'can', iconKey: 'fish', keywords: ['thunfisch', 'sardine', 'makrele'] },
  { stem: 'udon_noodles_pack', label: 'Udon-Nudeln', imageUrl: '/product-photos/udon_noodles_pack.jpg', packaging: 'bag', iconKey: 'pasta', keywords: ['udon'] },
  { stem: 'yogurt_cup', label: 'Joghurt, Quark, Skyr & Sahne', imageUrl: '/product-photos/yogurt_cup.jpg', packaging: 'cup', iconKey: 'cream_dairy', keywords: ['joghurt', 'quark', 'skyr', 'sahne', 'schmand', 'crème fraîche'] },
];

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

export function findMatchingStudioPhotos(query: string, limit = 8): StudioProductPhoto[] {
  const clean = query.trim().toLowerCase();
  if (!clean) return STUDIO_PRODUCT_PHOTOS.slice(0, limit);
  const tokens = clean.split(/[^a-zäöüß0-9]+/).filter((t) => t.length >= 2);
  const primaryUrl = resolveProductPhotoUrl(query);
  return [...STUDIO_PRODUCT_PHOTOS]
    .map((photo) => {
      let score = photo.imageUrl === primaryUrl ? 10 : 0;
      const hay = `${photo.label} ${photo.keywords.join(' ')} ${photo.stem.replace(/_/g, ' ')}`.toLowerCase();
      if (hay.includes(clean)) score += 6;
      for (const tok of tokens) {
        if (photo.keywords.some((kw) => kw.includes(tok) || tok.includes(kw))) score += 3;
        else if (hay.includes(tok)) score += 1.5;
      }
      return { photo, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.photo);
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
  const cleanName = sanitizeProductName(name || '').replace(/[\u2010-\u2015\u2212]/g, '-');
  const combined = `${cleanName} ${amount || ''}`.trim().toLowerCase();
  const explicitKind =
    explicitPackaging && explicitPackaging !== 'auto' ? explicitPackaging : '';
  const detectedExplicit = detectContainerKind(combined, false);
  const pkg = explicitKind || detectedExplicit || detectContainerKind(combined, true);
  const computedKey = resolveIngredientIconKey(name || '');
  const key =
    !iconKey ||
    iconKey === 'pantry_generic' ||
    (computedKey !== 'pantry_generic' &&
      (computedKey === 'pet' ||
        computedKey === 'household' ||
        computedKey === 'drugstore' ||
        computedKey === 'garden' ||
        computedKey === 'textile' ||
        computedKey === 'electronics' ||
        computedKey === 'frozen' ||
        computedKey === 'flour' ||
        iconKey === 'kitchenware'))
      ? computedKey
      : iconKey;

  // 0. Non-Food strikt vor Lebensmitteln abfangen (damit z. B. "Winston Hähnchen" kein Fleisch-Foto zeigt)
  if (key === 'household') {
    if (
      combined.includes('spülmaschinentabs') ||
      combined.includes('geschirrspültabs') ||
      combined.includes('spülmaschinen-tabs') ||
      combined.includes('geschirrspül-tabs') ||
      combined.includes('spültabs') ||
      combined.includes('powerballs') ||
      /\btabs\b/.test(combined)
    ) {
      return photoPath('dish_tabs_box');
    }
    if (
      combined.includes('toilettenpapier') ||
      combined.includes('klopapier') ||
      combined.includes('küchenrolle') ||
      combined.includes('küchentücher') ||
      combined.includes('taschentücher') ||
      combined.includes('servietten')
    ) {
      return photoPath('paper_rolls');
    }
    return photoPath('detergent_bottle');
  }
  if (key === 'drugstore') {
    return photoPath('shower_gel_bottle');
  }
  if (key === 'kitchenware') {
    return photoPath('frying_pan');
  }
  if (key === 'electronics') {
    return photoPath('batteries_pack');
  }
  if (key === 'pet' || key === 'garden' || key === 'textile') {
    return photoPath('generic_jar');
  }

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
    combined.includes('k-noodle') ||
    combined.includes('noodles') ||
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
    (combined.includes('mais') &&
      !combined.includes('maisstärke') &&
      !combined.includes('maismehl') &&
      !combined.includes('maisgrieß') &&
      !combined.includes('maiswaffel') &&
      !combined.includes('maiskringel') &&
      !combined.includes('maisstangen')) ||
    combined.includes('erbse') ||
    combined.includes('edamame') ||
    key === 'legumes'
  ) {
    return photoPath(pkg === 'can' ? 'legumes_can' : 'lentils_bag');
  }
  if (combined.includes('kokosmilch') || combined.includes('kokosnuss-milch') || combined.includes('kokosnussmilch')) {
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
  if (
    key === 'frozen' ||
    pkg === 'frozen' ||
    combined.includes('speiseeis') ||
    combined.includes('eiscreme') ||
    combined.includes('joghurt eis') ||
    combined.includes('joghurteis') ||
    combined.includes('fruchteis') ||
    combined.includes('milcheis') ||
    combined.includes('fries') ||
    combined.includes('frites') ||
    combined.includes('pommes')
  ) {
    return photoPath('frozen_box');
  }
  if (
    combined.includes('pflanzencreme') ||
    combined.includes('pflanzen creme') ||
    combined.includes('pflanzen-creme') ||
    combined.includes('bratcreme')
  ) {
    return photoPath('olive_oil_bottle');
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
    combined.includes('cremefine') ||
    combined.includes('kochcreme') ||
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
  if (combined.includes('haferflocken') || combined.includes('müsli') || combined.includes('porridge') || combined.includes('granola') || combined.includes('dinkelflocken') || combined.includes('cornflakes')) {
    return photoPath('oats_bag');
  }
  if (
    key === 'flour' ||
    combined.includes('mehl') ||
    combined.includes('zucker') ||
    combined.includes('stärke') ||
    combined.includes('grieß') ||
    combined.includes('couscous') ||
    combined.includes('bulgur') ||
    combined.includes('quinoa') ||
    combined.includes('saucenbinder') ||
    combined.includes('soßenbinder')
  ) {
    return photoPath('flour_bag');
  }
  if (
    combined.includes('nutella') ||
    combined.includes('nuss-nougat') ||
    combined.includes('nuss nougat') ||
    combined.includes('schokocreme') ||
    key === 'nuts' ||
    combined.includes('erdnussbutter') ||
    combined.includes('erdnussmus') ||
    combined.includes('mandelmus') ||
    combined.includes('cashewmus') ||
    combined.includes('tahini') ||
    combined.includes('sesampaste') ||
    combined.includes('mandeln') ||
    combined.includes('walnuss') ||
    combined.includes('walnüsse') ||
    combined.includes('cashew') ||
    combined.includes('erdnüsse')
  ) {
    return photoPath('peanut_butter_jar');
  }
  if (key === 'salt' || combined.includes('paprikapulver') || combined.includes('gewürz') || combined.includes('salz') || combined.includes('pfeffer') || combined.includes('currypulver') || combined.includes('kreuzkümmel') || combined.includes('kurkuma') || combined.includes('furikake') || combined.includes('sesam') || combined.includes('brühe') || combined.includes('dashi')) {
    return photoPath('spice_jar');
  }

  // 5. Trockenvorrat, Kühlung, Backwaren
  if (combined.includes('tortilla') || combined.includes('wrap') || combined.includes('dürüm') || combined.includes('fladenbrot') || combined.includes('naan') || combined.includes('pita') || combined.includes('reispapier')) {
    return photoPath('tortilla_wraps_pack');
  }
  if (key === 'rice' || combined.includes('reis') || combined.includes('basmati') || combined.includes('jasmin') || combined.includes('risotto') || combined.includes('sushi')) {
    return photoPath('rice_bag');
  }
  if (
    key === 'butter' ||
    combined.includes('butter') ||
    combined.includes('margarine') ||
    combined.includes('pflanzenfett') ||
    combined.includes('kokosfett') ||
    combined.includes('frittierfett') ||
    combined.includes('speisefett') ||
    combined.includes('palmin') ||
    combined.includes('biskin') ||
    combined.includes('alsan') ||
    combined.includes('sanella') ||
    combined.includes('rama') ||
    combined.includes('becel') ||
    combined.includes('lätta') ||
    combined.includes('streichfett') ||
    combined.includes('ghee')
  ) {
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
  if (key === 'meat' || combined.includes('hähnchen') || combined.includes('pute') || combined.includes('hackfleisch') || combined.includes('fleisch') || combined.includes('wurst') || combined.includes('schinken') || combined.includes('speck') || combined.includes('bacon')) {
    return photoPath('meat_pack');
  }
  if (
    key === 'frozen' ||
    pkg === 'frozen' ||
    combined.includes('speiseeis') ||
    combined.includes('eiscreme') ||
    combined.includes('joghurt eis') ||
    combined.includes('joghurteis') ||
    combined.includes('fruchteis')
  ) {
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
  if (
    key === 'fruit' ||
    combined.includes('erdbeer') ||
    combined.includes('blaubeer') ||
    combined.includes('heidelbeer') ||
    combined.includes('himbeer') ||
    combined.includes('brombeer') ||
    combined.includes('banane') ||
    combined.includes('apfel') ||
    combined.includes('birne') ||
    combined.includes('mango') ||
    combined.includes('kiwi') ||
    combined.includes('avocado') ||
    combined.includes('mandarine') ||
    combined.includes('orange') ||
    combined.includes('traube') ||
    combined.includes('beeren')
  ) {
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

/**
 * Gibt ein Studio-Produktfoto nur dann zurück, wenn Motiv und Artikel wirklich zueinander passen
 * (kein irreführendes generic_jar.jpg oder Hähnchen-Foto für Salami).
 */
export function resolveAccurateProductPhotoUrl(
  name: string,
  iconKey?: string,
  amount = '',
  explicitPackaging?: PackagingKind
): string | null {
  const url = resolveProductPhotoUrl(name, iconKey, amount, explicitPackaging);
  if (!url || url.endsWith('/generic_jar.jpg')) return null;
  const low = `${name || ''} ${amount || ''}`.toLowerCase();
  if (
    url.endsWith('/meat_pack.jpg') &&
    (low.includes('salami') ||
      low.includes('wurst') ||
      low.includes('schinken') ||
      low.includes('lyoner') ||
      low.includes('mortadella') ||
      low.includes('aufschnitt'))
  ) {
    return null;
  }
  if (
    (url.endsWith('/cream_cheese_cup.jpg') || url.endsWith('/yogurt_cup.jpg')) &&
    (low.includes('merrettich') || low.includes('dessert') || low.includes('pudding'))
  ) {
    return null;
  }
  return url;
}

function parseGrams(text: string): number | null {
  const m = text.match(/(\d+(?:[.,]\d+)?)\s*(g|ml|kg|l)\b/i);
  if (!m) return null;
  const val = Number.parseFloat(m[1].replace(',', '.'));
  const unit = m[2].toLowerCase();
  return unit === 'kg' || unit === 'l' ? val * 1000 : val;
}

function normalizeFoodTextTokens(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/kokosnuss[-\s]?milch/g, 'kokosmilch')
    .replace(/\bflüssig(?:e|es|er|en)?\b/g, 'flüssig');
}

function meaningfulTokens(text: string): string[] {
  const matches = normalizeFoodTextTokens(text).match(/[a-zäöüß]{2,}/g) ?? [];
  return Array.from(new Set(matches.filter((t) => !STOPWORDS.has(t))));
}

const ANIMAL_PROTEIN_OR_DAIRY_QUERY_RE =
  /\b(?:bacon|speck|schinken|salami|wurst|fleisch|hähnchen|huhn|pute|rind|schwein|hackfleisch|lachs|thunfisch|fisch|garnele|käse|mozzarella|gouda|butter|milch|joghurt|sahne|eier|freilandeier)\b/i;

const PLANT_SUBSTITUTE_CAND_RE =
  /\b(?:vegetal|végétal|vegan(?:e|er|es|en)?|plant[-\s]?based|pflanzlich(?:e|er|es|en)?|fleischersatz|veggie|ohne\s+fleisch|genuss\s+wie|like\s+meat|beyond\s+meat|la\s+vie|billie\s+green|rügenwalder.*vegan|greenforce)\b/i;

const SNACK_CRACKER_CAND_RE =
  /\b(?:cracker|crackers|biscuit|biscuits|keks|kekse|cookies?|chips|flips|nachos|popcorn|pretzel|brezel|knabber|tuc|pringles|snack)\b/i;

const PASTA_OR_BAKED_DISH_CAND_RE =
  /\b(?:giovanni\s+rana|rana|ravioli|tortellini|tortelloni|cappelletti|gnocchi|lasagne|cannelloni|pizza|flammkuchen|nudeln\s+mit|pasta\s+mit|nudelgericht)\b/i;

const READY_MEAL_SALAD_CAND_RE =
  /\b(?:salade|salat|sandwich|baguette\s+mit|wrap|burger|big\s+tasty|fertiggericht|eintopf|risotto)\b/i;

const SAUCE_SEASONING_CAND_RE =
  /\b(?:gewürzmischung|gewürzsalz|würzsalz|würzmischung|seasoning|fix\s+für|soße|sauce|dip|dressing|marinade)\b/i;

const FLAT_TRAY_BLOCK_ITEMS_RE =
  /\b(?:bacon|speck|schinken|salami|wurst|aufschnitt|fleisch|hähnchen|pute|hackfleisch|käse|mozzarella|gouda|tofu|tempeh|lachs)\b/i;

const TRAY_ONLY_KEYWORDS_RE = /\b(?:schale|wanne|tray|barquette)\b/i;
const STRICT_CUP_KEYWORDS_RE = /\b(?:becher|cup|tub|yoghurt|joghurt|quark|skyr|pudding)\b/i;

export function scorePhotoCandidate(
  query: string,
  cand: Omit<PhotoCandidate, 'score' | 'brandConflict' | 'containerConflict' | 'autoVerify' | 'reasons'>
): PhotoCandidate {
  const cleanedQuery = sanitizeProductName(query) || query;
  const queryNoBrackets = cleanedQuery.replace(/[\[\(][^\]\)]*[\]\)]/g, ' ').trim();
  const qLow = normalizeFoodTextTokens(cleanedQuery);
  const full = `${cand.brand} ${cand.title} ${cand.packaging} ${cand.quantity}`.trim();
  const fullLow = full.toLowerCase();
  const qTok = meaningfulTokens(queryNoBrackets || cleanedQuery);
  const cTokList = meaningfulTokens(full);
  const cTok = new Set(cTokList);

  const qBrands = detectKnownBrands(cleanedQuery);
  const cBrands = detectKnownBrands(`${cand.brand} ${cand.title}`);
  const brandFamilyMatched =
    qBrands.length > 0 && qBrands.some((b) => cBrands.some((cb) => brandsShareFamily(b, cb)));

  // Produktbegriff-Prüfung (Markenwörter zählen allein NICHT als Produkt-Treffer!)
  const qBrandTokens = new Set(qBrands.flatMap((b) => meaningfulTokens(b)));
  const qProductTokens = qTok.filter((t) => !qBrandTokens.has(t));
  const productMatches = qProductTokens.filter(
    (t) => cTok.has(t) || (t.length >= 4 && cTokList.some((ct) => ct.includes(t) || t.includes(ct)))
  );
  const zeroProductOverlap = qProductTokens.length > 0 && productMatches.length === 0;

  const overlapBase = brandFamilyMatched && qProductTokens.length > 0 ? qProductTokens : qTok;
  const overlap = overlapBase.length
    ? overlapBase.filter(
        (t) => cTok.has(t) || (t.length >= 4 && cTokList.some((ct) => ct.includes(t) || t.includes(ct)))
      ).length / overlapBase.length
    : 0;

  let score = 0.25 + 0.55 * overlap;
  let brandConflict = false;
  let containerConflict = false;
  const reasons: string[] = [];

  // Strikte Nicht-Lebensmittel- / Beleuchtungs-Schutzregel (z. B. Müller-Licht LED vs. Müller Bacon/Mozzarella)
  const qIsHardware = isNonFoodLightingOrHardwareText(cleanedQuery);
  const cIsHardware = isNonFoodLightingOrHardwareText(`${cand.brand} ${cand.title} ${cand.imageUrl || ''}`);
  const qIsDrugstoreOrPet = isNonFoodDrugstoreOrPetText(cleanedQuery);
  const cIsDrugstoreOrPet = isNonFoodDrugstoreOrPetText(`${cand.brand} ${cand.title}`);
  const nonFoodMismatch = (!qIsHardware && cIsHardware) || (!qIsHardware && !qIsDrugstoreOrPet && cIsDrugstoreOrPet);

  // Vegane/Pflanzliche Ersatzprodukte vs. Fleisch/Milch-Original
  const qWantsPlant =
    PLANT_SUBSTITUTE_CAND_RE.test(cleanedQuery) ||
    /\b(?:tofu|tempeh|seitan|hafermilch|haferdrink|sojadrink|sojamilch|mandelmilch|alsan|margarine)\b/i.test(
      cleanedQuery
    );
  const veganSubstituteMismatch =
    !nonFoodMismatch &&
    !qWantsPlant &&
    ANIMAL_PROTEIN_OR_DAIRY_QUERY_RE.test(cleanedQuery) &&
    PLANT_SUBSTITUTE_CAND_RE.test(`${cand.brand} ${cand.title}`);

  // Produktkategorie-Mismatch (z. B. Tuc Bacon Cracker, Rana Ravioli Bacon, Sodebo Salat, Burger für reinen Bacon)
  const candTextNoBrand = `${cand.title}`;
  const culinaryCategoryMismatch =
    !nonFoodMismatch &&
    !veganSubstituteMismatch &&
    qProductTokens.length > 0 &&
    ((SNACK_CRACKER_CAND_RE.test(`${cand.brand} ${candTextNoBrand}`) &&
      !SNACK_CRACKER_CAND_RE.test(cleanedQuery)) ||
      (PASTA_OR_BAKED_DISH_CAND_RE.test(`${cand.brand} ${candTextNoBrand}`) &&
        !PASTA_OR_BAKED_DISH_CAND_RE.test(cleanedQuery)) ||
      (READY_MEAL_SALAD_CAND_RE.test(`${cand.brand} ${candTextNoBrand}`) &&
        !READY_MEAL_SALAD_CAND_RE.test(cleanedQuery)) ||
      (SAUCE_SEASONING_CAND_RE.test(candTextNoBrand) && !SAUCE_SEASONING_CAND_RE.test(cleanedQuery)));

  if (nonFoodMismatch) {
    score = Math.min(score, cIsHardware ? 0.04 : 0.08);
    brandConflict = true;
    containerConflict = true;
    reasons.push(cIsHardware ? 'Nicht-Lebensmittel (Beleuchtung/Technik)' : 'Nicht-Lebensmittel (Drogerie/Tierbedarf)');
  } else if (veganSubstituteMismatch) {
    score = Math.min(score, 0.16);
    brandConflict = true;
    containerConflict = true;
    reasons.push('Pflanzliche Alternative statt Originalprodukt');
  } else if (culinaryCategoryMismatch) {
    score = Math.min(score, 0.2);
    containerConflict = true;
    reasons.push('Anderer Produkttyp (Snack/Pasta/Fertiggericht)');
  } else if (zeroProductOverlap) {
    score = Math.min(score, 0.22);
    brandConflict = true;
    reasons.push('Produktbegriff stimmt nicht überein');
  }

  if (!nonFoodMismatch && !veganSubstituteMismatch && qBrands.length > 0) {
    if (qBrands.some((b) => cBrands.some((cb) => brandsShareFamily(b, cb)))) {
      if (!zeroProductOverlap) {
        score += 0.22;
      }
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

  const explicitExpected = detectContainerKind(cleanedQuery, false);
  const expected = explicitExpected || detectContainerKind(cleanedQuery, true);
  const actual = detectContainerKind(`${cand.title} ${cand.packaging}`);
  const isCoconutMilk =
    qLow.includes('kokosmilch') || qLow.includes('kokosnuss-milch') || qLow.includes('kokosnussmilch');
  const coconutCanCartonToleration =
    isCoconutMilk &&
    ((expected === 'can' && actual === 'carton') || (expected === 'carton' && actual === 'can'));
  const candPkgText = `${cand.title} ${cand.packaging}`;
  const flatMeatOrCheeseTrayToleration =
    expected === 'block' &&
    actual === 'cup' &&
    FLAT_TRAY_BLOCK_ITEMS_RE.test(cleanedQuery) &&
    TRAY_ONLY_KEYWORDS_RE.test(candPkgText) &&
    !STRICT_CUP_KEYWORDS_RE.test(candPkgText);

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

  if (!nonFoodMismatch && qLow.includes('tomatenmark') && expected === 'tube') {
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

  if (
    brandConflict &&
    !nonFoodMismatch &&
    !veganSubstituteMismatch &&
    !culinaryCategoryMismatch &&
    !zeroProductOverlap &&
    !containerConflict
  ) {
    // Passendes Konkurrenzmarken-Produkt bleibt im Auswahlmenü auswählbar (mit Markenkonflikt, nie autoVerify)
    score = Math.max(0.36, score);
  }

  const clamped = Math.round(Math.max(0, Math.min(1, score)) * 1000) / 1000;
  return {
    ...cand,
    score: clamped,
    brandConflict,
    containerConflict,
    nonFoodMismatch: nonFoodMismatch || veganSubstituteMismatch || culinaryCategoryMismatch,
    autoVerify:
      !nonFoodMismatch &&
      !veganSubstituteMismatch &&
      !culinaryCategoryMismatch &&
      !zeroProductOverlap &&
      cand.source !== 'searxng' &&
      clamped >= 0.78 &&
      !brandConflict &&
      !containerConflict,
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

  const primaryScored = raw
    .map((entry) => scorePhotoCandidate(effectiveQuery, entry))
    .sort((a, b) => b.score - a.score);

  const seenUrls = new Set(primaryScored.map((c) => c.imageUrl).filter(Boolean));
  const studioExtras = findMatchingStudioPhotos(effectiveQuery, 4)
    .filter((st) => !seenUrls.has(st.imageUrl))
    .map((st) =>
      scorePhotoCandidate(effectiveQuery, {
        id: `cand-studio-${st.stem}`,
        title: st.label,
        brand: 'Studio-Foto',
        packaging: PACKAGING_LABELS[st.packaging] || '',
        packagingLabel: PACKAGING_LABELS[st.packaging] || '',
        quantity: '',
        iconKey: st.iconKey,
        imageUrl: st.imageUrl,
        source: 'studio',
      })
    );

  return [...primaryScored, ...studioExtras];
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

const PACK_FROM_NAME_RE =
  /\b(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|stk\.?|st\.?|stück|pack|beutel|dose|glas|flasche|tube|becher)\b/i;

export function extractPackAmountFromName(name: string): string {
  const m = (name || '').match(PACK_FROM_NAME_RE);
  if (!m) return '';
  const unitRaw = m[2].toLowerCase().replace('.', '');
  const unit =
    unitRaw === 'st' || unitRaw === 'stk' || unitRaw === 'stück'
      ? 'Stk.'
      : unitRaw === 'kg' || unitRaw === 'g' || unitRaw === 'ml' || unitRaw === 'l'
        ? unitRaw
        : unitRaw;
  return `${m[1]} ${unit}`;
}

const PRICE_LIKE_AMOUNT_RE = /^(?:\d+\s*[x×*]\s*)?\d{1,4}[.,]\d{1,3}(?:\s*[AB12*]{1,2})?$/i;

export function sanitizeAmountLabel(amount: string, fallbackName = ''): string {
  const existing = extractFillTag(amount || '');
  let base = (amount || '')
    .replace(FILL_RE, ' ')
    .replace(/\(\s*\)/g, '')
    .replace(/(?:€|eur|euro)\s*[x×*]?/gi, ' ')
    .replace(/^[·,|/\-\s]+|[·,|/\-\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  base = base
    .replace(/(\d)\s*(G|KG|ML|L)\b/g, (_, d: string, u: string) => `${d} ${u.toLowerCase()}`)
    .replace(/(\d)(g|kg|ml|l)\b/g, '$1 $2');

  // Einheitslose Dezimalzahl / Bon-Preis wie "1.78", "6.99 A" oder "1 × 6.99 A" -> durch echte Menge ersetzen
  if (PRICE_LIKE_AMOUNT_RE.test(base)) {
    base = extractPackAmountFromName(fallbackName) || (existing ? '' : '1 Stk.');
  }

  if (base && existing) return `${base} (${existing})`;
  return base || existing;
}

export function normalizeAmountWithFillTag(
  amount: string,
  nextFill?: FillLevelTag | '',
  fallbackName = ''
): string {
  const existing = extractFillTag(amount);
  let base = amount
    .replace(FILL_RE, ' ')
    .replace(/\(\s*\)/g, '')
    .replace(/(?:€|eur|euro)\s*[x×*]?/gi, ' ')
    .replace(/^[·,|/\-\s]+|[·,|/\-\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  base = base
    .replace(/(\d)\s*(G|KG|ML|L)\b/g, (_, d: string, u: string) => `${d} ${u.toLowerCase()}`)
    .replace(/(\d)(g|kg|ml|l)\b/g, '$1 $2');
  const tag = nextFill === undefined ? existing : nextFill;
  if (PRICE_LIKE_AMOUNT_RE.test(base)) {
    base = extractPackAmountFromName(fallbackName) || (tag ? '' : '1 Stk.');
  }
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
    const cleanName = sanitizeProductName(item.name) || item.name.trim().replace(/\s+/g, ' ');
    const norm = normalizeAmountWithFillTag(item.amount, undefined, cleanName);
    if (norm !== item.amount || cleanName !== item.name) normalizedCount += 1;
    const key = `${cleanName.toLowerCase()}::${norm.toLowerCase()}`;
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  const duplicateGroups = Array.from(groups.values()).filter((g) => g.length > 1);
  const mergeRemoveCount = duplicateGroups.reduce((acc, g) => acc + (g.length - 1), 0);
  return { normalizedCount, duplicateGroups, mergeRemoveCount };
}

export function repairInventoryItem(item: InventoryItem): InventoryItem {
  const cleanName = sanitizeProductName(item.name) || item.name.trim().replace(/\s+/g, ' ');
  const normAmt = normalizeAmountWithFillTag(item.amount, undefined, cleanName);
  const nameChanged = cleanName !== item.name;
  const inferred = inferInventoryCategory(cleanName);
  let nextCategory: InventoryCategory = INVENTORY_CATEGORIES.includes(item.category)
    ? item.category
    : inferred.category;

  if (inferred.confident && nextCategory !== inferred.category) {
    const isFoodVsNonFoodBleed =
      isNonFoodInventoryCategory(nextCategory) !== isNonFoodInventoryCategory(inferred.category);
    const isNonFoodBucketBleed =
      isNonFoodInventoryCategory(nextCategory) && isNonFoodInventoryCategory(inferred.category);
    const isIceCreamBleed =
      inferred.category === 'Tiefkühl' &&
      /\b(?:joghurt\s*eis|joghurteis|fruchteis|milcheis|speiseeis|eiscreme|stieleis|eis\s+am\s+stiel|frozen\s+yogurt)\b/i.test(
        cleanName
      );
    const isFreshBleed = nextCategory === 'Frisch & Gemüse';
    const isDryInChilledOrFrozenBleed =
      inferred.category === 'Trocken & Konserven' &&
      (nextCategory === 'Kühlung (Milch/Fleisch/Tofu)' || nextCategory === 'Tiefkühl');
    const isAsiaBleed =
      inferred.category === 'Asia / Spezial' &&
      (nextCategory === 'Kühlung (Milch/Fleisch/Tofu)' ||
        nextCategory === 'Frisch & Gemüse' ||
        nextCategory === 'Snacks & Süßes');
    const isDrinkBleed =
      inferred.category === 'Getränke' &&
      (nextCategory === 'Snacks & Süßes' ||
        nextCategory === 'Trocken & Konserven' ||
        nextCategory === 'Frisch & Gemüse' ||
        nextCategory === 'Kühlung (Milch/Fleisch/Tofu)');
    const isSnackDessertBleed =
      inferred.category === 'Snacks & Süßes' &&
      (nextCategory === 'Kühlung (Milch/Fleisch/Tofu)' || nextCategory === 'Frisch & Gemüse');

    if (
      isFoodVsNonFoodBleed ||
      isNonFoodBucketBleed ||
      isIceCreamBleed ||
      isFreshBleed ||
      isDryInChilledOrFrozenBleed ||
      isAsiaBleed ||
      isDrinkBleed ||
      isSnackDessertBleed
    ) {
      nextCategory = inferred.category;
    }
  }

  const rawImg = (item.customImageDataUrl || '').trim();
  const isAutoRemoteOrCachedPhoto =
    Boolean(rawImg) &&
    !rawImg.startsWith('/product-photos/') &&
    !rawImg.startsWith('data:image/');
  const isDmPhotoForNonDrugstore =
    isAutoRemoteOrCachedPhoto &&
    (rawImg.toLowerCase().includes('dm-static.com') || rawImg.toLowerCase().includes('dmtech')) &&
    !isNonFoodDrugstoreOrPetText(cleanName) &&
    !isNonFoodInventoryCategory(nextCategory);
  const clearStalePhoto =
    Boolean(rawImg && !rawImg.startsWith('/product-photos/')) &&
    ((nameChanged && isAutoRemoteOrCachedPhoto) ||
      isDmPhotoForNonDrugstore ||
      (!isNonFoodLightingOrHardwareText(cleanName) && isNonFoodLightingOrHardwareText(rawImg)));

  const candidateForStability = {
    ...item,
    name: cleanName,
    amount: normAmt,
    category: nextCategory,
  };
  let nextStatus = item.status;
  let nextStock = item.stock;
  let nextExpiresAt = item.expiresAt;
  let nextShelfLifeDays = item.shelfLifeDays;

  if (isShelfStableNonCriticalItem(candidateForStability)) {
    nextStatus = 'Vorrat (haltbar)';
    const suggestedAfterOpen = suggestShelfLifeAfterOpen(
      cleanName,
      nextCategory,
      undefined,
      item.storageLocation
    );
    const suggestedProfile = suggestShelfLifeProfile(
      cleanName,
      nextCategory,
      'auto',
      item.storageLocation
    );
    if (typeof item.shelfLifeDays === 'number' && item.shelfLifeDays < 21 && suggestedProfile.shelfLifeDays >= 60) {
      nextShelfLifeDays = suggestedProfile.shelfLifeDays;
      if (item.addedAt && item.expiresAt) {
        const expectedFromAdd = computeExpiresAt(
          suggestedProfile.shelfLifeDays,
          new Date(`${item.addedAt.slice(0, 10)}T12:00:00Z`)
        );
        if (item.expiresAt < expectedFromAdd) {
          nextExpiresAt = expectedFromAdd;
        }
      }
    }
    if (nextStock) {
      const prevOpenDays = nextStock.shelfLifeAfterOpenDays;
      const healedOpenDays = Math.max(prevOpenDays ?? 0, suggestedAfterOpen);
      const shouldHealUnits =
        Array.isArray(nextStock.openUnits) &&
        nextStock.openUnits.length > 0 &&
        (prevOpenDays === undefined || prevOpenDays < 21);
      const nextOpenUnits = shouldHealUnits
        ? nextStock.openUnits.map((ou) => {
            const baseIso =
              ou.openedAt && ou.openedAt.length >= 10
                ? ou.openedAt.slice(0, 10)
                : (item.addedAt || new Date().toISOString()).slice(0, 10);
            const expectedOpenExp = computeExpiresAt(
              healedOpenDays,
              new Date(`${baseIso}T12:00:00Z`)
            );
            if (!ou.expiresAt || ou.expiresAt < expectedOpenExp) {
              return { ...ou, expiresAt: expectedOpenExp };
            }
            return ou;
          })
        : nextStock.openUnits;
      nextStock = {
        ...nextStock,
        shelfLifeAfterOpenDays: healedOpenDays,
        openUnits: nextOpenUnits,
      };
    }
  }

  return {
    ...item,
    name: cleanName,
    amount: normAmt,
    category: nextCategory,
    status: nextStatus,
    expiresAt: nextExpiresAt,
    ...(nextShelfLifeDays !== undefined ? { shelfLifeDays: nextShelfLifeDays } : {}),
    ...(nextStock ? { stock: nextStock } : {}),
    iconKey: resolveIngredientIconKey(cleanName),
    ...(clearStalePhoto ? { customImageDataUrl: undefined, photoVerified: false } : {}),
  };
}

export function applyInventoryCleanup(items: InventoryItem[]): InventoryItem[] {
  const groups = new Map<string, InventoryItem[]>();
  for (const item of items) {
    const cleaned = repairInventoryItem(item);
    const key = `${cleaned.name.toLowerCase()}::${cleaned.amount.toLowerCase()}`;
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

const STORE_NORM_CACHE = new Map<string, string>();
const STORE_COMPACT_CACHE = new Map<string, string>();
const STORE_MATCH_CACHE = new Map<string, boolean>();

function normalizeStoreString(s: string): string {
  const cached = STORE_NORM_CACHE.get(s);
  if (cached !== undefined) return cached;
  const res = (s || '')
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss');
  if (STORE_NORM_CACHE.size >= 2000) STORE_NORM_CACHE.clear();
  STORE_NORM_CACHE.set(s, res);
  return res;
}

function compactStoreString(raw: string, normalized: string): string {
  const cached = STORE_COMPACT_CACHE.get(raw);
  if (cached !== undefined) return cached;
  const res = normalized.replace(/[\s\-_'’./]+/g, '');
  if (STORE_COMPACT_CACHE.size >= 2000) STORE_COMPACT_CACHE.clear();
  STORE_COMPACT_CACHE.set(raw, res);
  return res;
}

export function storeMatches(offerStore: string, filterStore: string): boolean {
  const cacheKey = `${offerStore}\u0000${filterStore}`;
  const cached = STORE_MATCH_CACHE.get(cacheKey);
  if (cached !== undefined) return cached;

  const a = normalizeStoreString(offerStore);
  const b = normalizeStoreString(filterStore);
  let res = false;
  if (!b || b === 'alle') {
    res = true;
  } else {
    const ca = compactStoreString(offerStore, a);
    const cb = compactStoreString(filterStore, b);
    if (a === b || ca === cb) {
      res = true;
    } else if (
      (a === 'aldi' && (b === 'aldi sued' || b === 'aldi nord')) ||
      (b === 'aldi' && (a === 'aldi sued' || a === 'aldi nord'))
    ) {
      res = true;
    } else if (
      (ca.includes('goasia') && cb.includes('goasia')) ||
      (ca.includes('vinhloi') && cb.includes('vinhloi')) ||
      (ca.includes('henglong') && cb.includes('henglong')) ||
      (ca.includes('mixmarkt') && cb.includes('mixmarkt')) ||
      (ca.includes('denns') && cb.includes('denns')) ||
      (ca.includes('biocompany') && cb.includes('biocompany')) ||
      (ca.includes('vollcorner') && cb.includes('vollcorner'))
    ) {
      res = true;
    } else if (ca.includes('netto') && cb.includes('netto')) {
      const aScottie = a.includes('scottie') || a.includes('schwarz');
      const bScottie = b.includes('scottie') || b.includes('schwarz');
      const aMarken = a.includes('marken');
      const bMarken = b.includes('marken');
      res = !((aScottie && bMarken) || (bScottie && aMarken));
    } else if (
      (a === 'dm' || a.includes('dm-drogerie') || a.includes('dm drogerie')) &&
      (b === 'dm' || b.includes('dm-drogerie') || b.includes('dm drogerie'))
    ) {
      res = true;
    }
  }

  if (STORE_MATCH_CACHE.size >= 8000) STORE_MATCH_CACHE.clear();
  STORE_MATCH_CACHE.set(cacheKey, res);
  return res;
}

export function computeDiscountPercent(price: number, originalPrice?: number): number {
  if (!originalPrice || !Number.isFinite(originalPrice) || originalPrice <= price || price <= 0) {
    return 0;
  }
  return Math.round(((originalPrice - price) / originalPrice) * 100);
}

// isNonFoodOfferCategory, deriveOfferCategory & repairOfferCategory werden oben aus ./categories re-exportiert.

export interface NormalizedUnitPrice {
  value: number;
  label: string;
  kind: 'kg' | 'l' | 'wl' | 'tab' | 'rolle' | 'stk';
}

const UNIT_QTY_RE =
  /(?:(\d+)\s*[x×]\s*)?(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|liter|wl|waschladungen|tabs?|rollen?|stück|stk\.?)\b/i;

const BASE_PRICE_EQ_RE =
  /(?:(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|liter|wl|tab|rolle|stück|stk\.?)\s*=\s*)?(\d+(?:[.,]\d+)?)\s*€(?:\s*\/\s*(\d+(?:[.,]\d+)?)?\s*(kg|g|ml|l|liter|wl|tab|rolle|stück|stk\.?))?/i;

export function computeNormalizedUnitPrice(
  price: number,
  unit = '',
  product = '',
  existingBasePrice = ''
): NormalizedUnitPrice | null {
  const fmt = (val: number, suffix: string) => `${val.toFixed(2).replace('.', ',')} ${suffix}`;

  if (Number.isFinite(price) && price > 0) {
    const match = `${unit} ${product}`.match(UNIT_QTY_RE);
    if (match) {
      const mult = match[1] ? Math.max(1, Number.parseInt(match[1], 10)) : 1;
      const qty = Number.parseFloat(match[2].replace(',', '.')) * mult;
      if (Number.isFinite(qty) && qty > 0) {
        const u = match[3].toLowerCase().replace(/\.$/, '');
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
      }
    }
  }

  const bp = existingBasePrice.trim();
  if (bp) {
    const m = bp.match(BASE_PRICE_EQ_RE);
    if (m) {
      const eur = Number.parseFloat((m[3] || '').replace(',', '.'));
      const rawUnit = (m[5] || m[2] || '').toLowerCase().replace(/\.$/, '');
      const rawRefQty = m[4] || m[1] || '1';
      const refQty = Number.parseFloat(rawRefQty.replace(',', '.')) || 1;
      if (Number.isFinite(eur) && eur > 0 && rawUnit && refQty > 0) {
        if (rawUnit === 'g') {
          const v = (eur / refQty) * 1000;
          return { value: Math.round(v * 100) / 100, label: fmt(v, '€/kg'), kind: 'kg' };
        }
        if (rawUnit === 'kg') {
          const v = eur / refQty;
          return { value: Math.round(v * 100) / 100, label: fmt(v, '€/kg'), kind: 'kg' };
        }
        if (rawUnit === 'ml') {
          const v = (eur / refQty) * 1000;
          return { value: Math.round(v * 100) / 100, label: fmt(v, '€/l'), kind: 'l' };
        }
        if (rawUnit === 'l' || rawUnit === 'liter') {
          const v = eur / refQty;
          return { value: Math.round(v * 100) / 100, label: fmt(v, '€/l'), kind: 'l' };
        }
        if (rawUnit === 'wl') {
          const v = eur / refQty;
          return { value: Math.round(v * 100) / 100, label: fmt(v, '€/WL'), kind: 'wl' };
        }
        if (rawUnit === 'tab') {
          const v = eur / refQty;
          return { value: Math.round(v * 100) / 100, label: fmt(v, '€/Tab'), kind: 'tab' };
        }
        if (rawUnit === 'rolle') {
          const v = eur / refQty;
          return { value: Math.round(v * 100) / 100, label: fmt(v, '€/Rolle'), kind: 'rolle' };
        }
        if (rawUnit === 'stück' || rawUnit === 'stk') {
          const v = eur / refQty;
          return { value: Math.round(v * 100) / 100, label: fmt(v, '€/Stk.'), kind: 'stk' };
        }
      }
    }
  }
  return null;
}

const OFFER_NOISE_WORDS = new Set([
  'bio',
  'xxl',
  'aktion',
  'versch',
  'sorten',
  'original',
  'fresh',
  'frisch',
  'fein',
  'extra',
  'classic',
  'klassik',
  'premium',
  'ja',
  'rewe',
  'beste',
  'wahl',
  'edeka',
  'gut',
  'günstig',
  'kclassic',
  'milbona',
  'milsani',
  'alnatura',
  'demeter',
]);

export function parseComparableOfferKey(product: string): string {
  const cleaned = product
    .toLowerCase()
    .replace(/\b(?:\d+\s*[x×]\s*)?\d+(?:[.,]\d+)?\s*(?:kg|g|ml|l|liter|wl|tabs?|rollen?|stück|stk\.?)\b/gi, ' ')
    .replace(/[^a-zäöüß0-9\s]/g, ' ');
  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !OFFER_NOISE_WORDS.has(t) && !/^\d+$/.test(t));
  if (tokens.length === 0) return '';
  return tokens.slice(-2).sort().join('_');
}

function formatScaledNumberDe(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '0';
  if (val >= 10) return String(Math.round(val));
  const rounded = Math.round(val * 4) / 4;
  if (Math.abs(rounded - Math.round(rounded)) < 0.01) {
    return String(Math.round(rounded));
  }
  const oneDec = Math.round(val * 10) / 10;
  return oneDec.toFixed(1).replace(/\.0$/, '').replace('.', ',');
}

export function scaleIngredientAmount(amountStr: string, ratio: number): string {
  const raw = amountStr.trim();
  if (!raw || !Number.isFinite(ratio) || Math.abs(ratio - 1) < 0.01) {
    return raw;
  }
  const normalized = raw
    .replace(/½/g, '0.5')
    .replace(/¼/g, '0.25')
    .replace(/¾/g, '0.75')
    .replace(/⅓/g, '0.33')
    .replace(/⅔/g, '0.67');

  const fracMatch = normalized.match(/^(\d+)\s*\/\s*(\d+)(.*)$/);
  if (fracMatch) {
    const num = Number.parseFloat(fracMatch[1]);
    const den = Number.parseFloat(fracMatch[2]);
    if (den > 0) {
      return `${formatScaledNumberDe((num / den) * ratio)}${fracMatch[3]}`;
    }
  }

  return normalized.replace(/\d+(?:[.,]\d+)?/g, (numToken) => {
    const parsed = Number.parseFloat(numToken.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) return numToken;
    return formatScaledNumberDe(parsed * ratio);
  });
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
  const prepOfferRe =
    /\b(?:terrine|5\s*minuten|tütensuppe|fertiggericht|tk-pizza|tiefkühlpizza|lasagne|ravioli|tortellini|brotaufstrich|aufstrich|kartoffelbrei|kartoffelchips|chips|cracker|kekse|pudding|dessert)\b/i;
  const skipTokens = new Set(['rot', 'rote', 'roter', 'grün', 'grüne', 'gelb', 'gelbe', 'bio', 'frisch', 'frische', 'natur', 'dose', 'glas']);
  const preppedOffers = eligibleOffers
    .filter((o) => Number.isFinite(o.price) && o.price > 0)
    .map((offer) => {
      const prodLow = offer.product.toLowerCase();
      return {
        offer,
        prodLow,
        isPrep: prepOfferRe.test(prodLow),
      };
    });

  for (const entry of openItems) {
    const base = (entry.baseItem || normalizeBaseShoppingItem(entry.item)).toLowerCase();
    const allTokens = base.split(/[^a-z0-9äöüß]+/).filter((t) => t.length >= 3);
    const tokens = allTokens.filter((t) => !skipTokens.has(t));
    const effectiveTokens = tokens.length > 0 ? tokens : allTokens;
    if (effectiveTokens.length === 0) continue;

    const isBasePrep = prepOfferRe.test(base);
    const tokenMatchers = effectiveTokens.map((t) => ({
      tok: t,
      rx: new RegExp(`(?:^|[^a-z0-9äöüß])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i'),
    }));

    let best: WeeklyOffer | null = null;
    for (let i = 0; i < preppedOffers.length; i += 1) {
      const cand = preppedOffers[i];
      if (best && cand.offer.price >= best.price) continue;
      if (!isBasePrep && cand.isPrep) continue;
      let allHit = true;
      for (let t = 0; t < tokenMatchers.length; t += 1) {
        const tm = tokenMatchers[t];
        if (!cand.prodLow.includes(tm.tok) || !tm.rx.test(cand.prodLow)) {
          allHit = false;
          break;
        }
      }
      if (allHit) {
        best = cand.offer;
      }
    }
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

export interface ShoppingItemCandidate {
  item: string;
  store: string;
  category?: InventoryCategory;
  offerStore?: string;
  offerProduct?: string;
  offerPrice?: number;
  priority?: ShoppingPriority;
  note?: string;
  plannedBuyDate?: string;
  plannedBuyLabel?: string;
  scope?: ScopeMode;
}

export interface MergeShoppingItemsDetailedResult {
  nextList: ShoppingItem[];
  added: ShoppingItem[];
  duplicates: string[];
  skippedNonBuyable: string[];
  skippedPantry: string[];
}

export function mergeShoppingItemsDetailed(
  existing: ShoppingItem[],
  candidates: ShoppingItemCandidate[],
  pantryNames: string[]
): MergeShoppingItemsDetailedResult {
  const pantryNorm = pantryNames.map((n) => n.toLowerCase());
  const next = [...existing];
  const added: ShoppingItem[] = [];
  const duplicates: string[] = [];
  const skippedNonBuyable: string[] = [];
  const skippedPantry: string[] = [];
  const openUndatedBases = new Set(
    next.filter((i) => !i.checked && !i.plannedBuyDate).map((i) => i.baseItem.toLowerCase())
  );
  const openDatedKeys = new Set(
    next
      .filter((i) => !i.checked && Boolean(i.plannedBuyDate))
      .map((i) => `${i.baseItem.toLowerCase()}::${i.plannedBuyDate}`)
  );

  for (const cand of candidates) {
    const clean = cand.item.trim().replace(/\s+/g, ' ');
    const base = normalizeBaseShoppingItem(clean);
    if (!clean) continue;
    if (!base || NON_BUYABLE_ITEMS.has(base)) {
      skippedNonBuyable.push(clean);
      continue;
    }
    if (pantryNorm.some((p) => p === base || p.includes(base))) {
      skippedPantry.push(clean);
      continue;
    }
    if (cand.plannedBuyDate) {
      const datedKey = `${base}::${cand.plannedBuyDate}`;
      if (openDatedKeys.has(datedKey)) {
        duplicates.push(clean);
        continue;
      }
      openDatedKeys.add(datedKey);
    } else {
      if (openUndatedBases.has(base) || next.some((i) => !i.checked && i.baseItem.toLowerCase() === base)) {
        duplicates.push(clean);
        continue;
      }
      openUndatedBases.add(base);
    }
    const created: ShoppingItem = {
      id: `shop-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      item: clean,
      baseItem: base,
      store: cand.store || 'Beliebig',
      category: cand.category ?? 'Trocken & Konserven',
      offerStore: cand.offerStore,
      ...(cand.offerProduct ? { offerProduct: cand.offerProduct } : {}),
      offerPrice: cand.offerPrice,
      priority: cand.priority,
      note: cand.note,
      ...(cand.plannedBuyDate ? { plannedBuyDate: cand.plannedBuyDate } : {}),
      ...(cand.plannedBuyLabel ? { plannedBuyLabel: cand.plannedBuyLabel } : {}),
      scope: cand.scope,
      checked: false,
    };
    next.push(created);
    added.push(created);
  }
  return {
    nextList: next,
    added,
    duplicates,
    skippedNonBuyable,
    skippedPantry,
  };
}

export function mergeShoppingItems(
  existing: ShoppingItem[],
  candidates: ShoppingItemCandidate[],
  pantryNames: string[]
): ShoppingItem[] {
  return mergeShoppingItemsDetailed(existing, candidates, pantryNames).nextList;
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
    .filter((i) => !isShelfStableNonCriticalItem(i) && i.status === 'Kritisch (1-2 Tage)')
    .map((i) => i.name.toLowerCase());
  const soonNames = inventory
    .filter((i) => !isShelfStableNonCriticalItem(i) && i.status === 'Bald (diese Woche)')
    .map((i) => i.name.toLowerCase());
  const openedNames = inventory
    .filter(
      (i) =>
        !isShelfStableNonCriticalItem(i) &&
        ((i.stock && i.stock.openUnits.length > 0) ||
          /\((?:¾|½|¼)\s*voll|kleiner\s*rest\)/i.test(i.amount))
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

const WEEKDAY_NAMES_DE = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

export function getIsoWeekKeyForDate(dateIso?: string): string {
  const clean = (dateIso || '').trim().slice(0, 10);
  const parsed = clean ? new Date(`${clean}T12:00:00Z`) : new Date();
  const validRef = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const isoDay = (validRef.getUTCDay() + 6) % 7;
  const monday = new Date(validRef);
  monday.setUTCDate(validRef.getUTCDate() - isoDay);
  const thurs = new Date(monday);
  thurs.setUTCDate(monday.getUTCDate() + 3);
  const yearStart = new Date(Date.UTC(thurs.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((thurs.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${thurs.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function buildBlankWeekMealPlan(
  todayIso: string,
  servings = 1,
  existingPlan?: MealPlan | null
): MealPlan {
  const ref = new Date(`${(todayIso || '').slice(0, 10) || '2026-12-11'}T12:00:00Z`);
  const validRef = Number.isNaN(ref.getTime()) ? new Date('2026-12-11T12:00:00Z') : ref;
  const weekdayByUtcDay = [
    'Sonntag',
    'Montag',
    'Dienstag',
    'Mittwoch',
    'Donnerstag',
    'Freitag',
    'Samstag',
  ] as const;

  const days = WEEKDAY_NAMES_DE.map((_, idx) => {
    const dt = new Date(validRef);
    dt.setUTCDate(validRef.getUTCDate() + idx);
    const dateIso = dt.toISOString().slice(0, 10);
    const dayName = weekdayByUtcDay[dt.getUTCDay()] ?? WEEKDAY_NAMES_DE[idx];
    const existingDay = existingPlan?.days?.[idx];
    return {
      day: existingDay?.day || dayName,
      dateIso: existingDay?.dateIso || dateIso,
      mealTitle: '',
      prepTime: '',
      servings: Math.max(1, servings || 1),
      estimatedCostEur: 0,
      storeHint: '',
      usedFromPantry: [],
      buyItems: [],
      note: '',
    };
  });

  const weekKey = getIsoWeekKeyForDate(validRef.toISOString().slice(0, 10));

  return {
    weekKey: existingPlan?.weekKey || weekKey,
    weekSummary: 'Noch kein Wochenplan — starte den Plan-Assistenten oder plane einzelne Tage ab heute.',
    detourRecommendation: '',
    estimatedTotalEur: 0,
    days,
  };
}

export function wipeHistoryKeepInventoryState(
  prev: AppState,
  opts?: { clearOffers?: boolean; todayIso?: string }
): AppState {
  const todayIso = opts?.todayIso || new Date().toISOString().slice(0, 10);
  return {
    ...prev,
    inbox: [],
    offers: opts?.clearOffers ? [] : prev.offers,
    lastOfferFetchReport: opts?.clearOffers ? null : prev.lastOfferFetchReport,
    plannedRecipes: [],
    cookedRecipes: [],
    activeCookRecipeId: null,
    checkedCookSteps: {},
    mealPlan: buildBlankWeekMealPlan(todayIso, prev.preferences?.servings ?? 1),
    mealPlanChat: [],
    shoppingList: [],
    calendarDays: [],
    cookedComponents: [],
    expenses: [],
    receipts: [],
    savingsLog: [],
    preferenceSuggestions: [],
    tasteMemory: {
      counts: {},
      recentPrepMinutes: [],
      snoozedUntil: {},
      dismissedKeys: [],
    },
    replanNotice: null,
    historyResetVersion: 1,
  };
}

export interface OfferExclusionPreset {
  key: OfferExclusionGroupKey;
  label: string;
  shortLabel: string;
  examples: string;
  keywords: string[];
  wordBoundaryKeywords?: string[];
  skipIfPlantBased?: boolean;
}

export const DEFAULT_OFFER_EXCLUSIONS: OfferExclusionPreferences = {
  excludedGroups: [],
  excludedKeywords: [],
};

export const OFFER_EXCLUSION_PRESETS: readonly OfferExclusionPreset[] = [
  {
    key: 'pets',
    label: 'Tiernahrung & Haustierbedarf',
    shortLabel: 'Keine Tiernahrung',
    examples: 'Katzenfutter, Katzenstreu, Hundefutter, Leckerlis',
    keywords: [
      'katzenfutter',
      'katzenstreu',
      'katzensnack',
      'katzenmilch',
      'katzengras',
      'hundefutter',
      'hundesnack',
      'hundeleckerli',
      'hundekotbeutel',
      'tiernahrung',
      'haustier',
      'vogelfutter',
      'meisenknödel',
      'nagerfutter',
      'kleintierstreu',
      'whiskas',
      'sheba',
      'purina',
      'pedigree',
      'frolic',
      'dreamies',
      'vitakraft',
      'felix',
      'cesar',
    ],
  },
  {
    key: 'baby',
    label: 'Baby & Kleinkind',
    shortLabel: 'Kein Babybedarf',
    examples: 'Windeln, Feuchttücher, Babybrei, Quetschies, Folgemilch',
    keywords: [
      'windeln',
      'windel',
      'pampers',
      'feuchttücher',
      'babynahrung',
      'babybrei',
      'babypflege',
      'babysanft',
      'babybad',
      'babywaschgel',
      'stilleinlagen',
      'folgemilch',
      'anfangsmilch',
      'pre-nahrung',
      'schnuller',
      'quetschie',
      'quetschies',
      'quetschbeutel',
      'freche freunde',
      'erdbär',
      'alete',
      'wundschutzcreme',
      'hipp ',
      'bebivita',
      'milupa',
      'aptamil',
    ],
  },
  {
    key: 'alcohol_tobacco',
    label: 'Alkohol & Tabak',
    shortLabel: 'Kein Alkohol/Tabak',
    examples: 'Bier, Wein, Sekt, Spirituosen, Tabak, Vapes',
    keywords: [
      'weizenbier',
      'pilsener',
      'radler',
      'rotwein',
      'weißwein',
      'weisswein',
      'glühwein',
      'prosecco',
      'champagner',
      'vodka',
      'wodka',
      'whisky',
      'whiskey',
      'tequila',
      'aperol',
      'likör',
      'likoer',
      'zigaretten',
      'tabak',
      'e-zigarette',
      'shisha',
    ],
    wordBoundaryKeywords: ['bier', 'pils', 'wein', 'rosé', 'sekt', 'gin', 'rum', 'korn', 'vape'],
  },
  {
    key: 'meat_poultry',
    label: 'Fleisch & Wurst',
    shortLabel: 'Kein Fleisch/Wurst',
    examples: 'Hähnchen, Hackfleisch, Salami, Schinken, Wurst',
    skipIfPlantBased: true,
    keywords: [
      'hähnchen',
      'haehnchen',
      'hühner',
      'huehner',
      'putenbrust',
      'putenschnitzel',
      'hackfleisch',
      'rindfleisch',
      'rindersteak',
      'schweinefleisch',
      'schweinenacken',
      'schweinefilet',
      'kalbfleisch',
      'lammfleisch',
      'bratwurst',
      'bockwurst',
      'currywurst',
      'wiener würstchen',
      'salami',
      'schinken',
      'speck',
      'bacon',
      'leberkäse',
      'fleischkäse',
      'frikadelle',
      'schnitzel',
      'gulasch',
      'gyros',
      'mortadella',
      'cervelatwurst',
      'mettwurst',
      'geflügel',
    ],
    wordBoundaryKeywords: ['pute', 'wurst', 'steak', 'aufschnitt', 'ente'],
  },
  {
    key: 'fish_seafood',
    label: 'Fisch & Meeresfrüchte',
    shortLabel: 'Kein Fisch',
    examples: 'Lachs, Thunfisch, Garnelen, Fischstäbchen',
    skipIfPlantBased: true,
    keywords: [
      'lachs',
      'thunfisch',
      'forelle',
      'kabeljau',
      'seelachs',
      'scholle',
      'makrele',
      'hering',
      'matjes',
      'garnele',
      'garnelen',
      'shrimps',
      'krabben',
      'calamari',
      'tintenfisch',
      'fischstäbchen',
      'backfisch',
      'fischfilet',
      'rollmops',
      'kaviar',
    ],
  },
  {
    key: 'dairy_eggs',
    label: 'Milchprodukte & Eier',
    shortLabel: 'Keine Milch/Eier',
    examples: 'Milch, Käse, Joghurt, Butter, Sahne, Eier',
    skipIfPlantBased: true,
    keywords: [
      'vollmilch',
      'kuhmilch',
      'h-milch',
      'frischmilch',
      'käse',
      'kaese',
      'gouda',
      'emmentaler',
      'mozzarella',
      'parmesan',
      'camembert',
      'frischkäse',
      'schmand',
      'mascarpone',
      'schlagsahne',
      'freilandeier',
      'bodenhaltung',
    ],
    wordBoundaryKeywords: ['butter', 'feta', 'quark', 'skyr', 'joghurt', 'sahne', 'eier'],
  },
  {
    key: 'sweets_snacks',
    label: 'Süßigkeiten & Knabberkram',
    shortLabel: 'Keine Süßigkeiten',
    examples: 'Schokolade, Kekse, Gummibärchen, Chips, Eis',
    keywords: [
      'schokolade',
      'pralinen',
      'gummibärchen',
      'haribo',
      'lakritz',
      'bonbon',
      'schokoriegel',
      'kartoffelchips',
      'erdnussflips',
      'salzstangen',
      'popcorn',
      'speiseeis',
      'eiscreme',
      'nutella',
      'nougat',
      'keks',
      'kekse',
    ],
    wordBoundaryKeywords: ['chips', 'flips', 'nachos', 'riegel'],
  },
  {
    key: 'soft_drinks_energy',
    label: 'Softdrinks & Energy-Drinks',
    shortLabel: 'Keine Softdrinks',
    examples: 'Cola, Fanta, Limonade, Eistee, Energy-Drinks',
    keywords: [
      'coca-cola',
      'coca cola',
      'pepsi',
      'fanta',
      'sprite',
      'mezzo mix',
      'limonade',
      'energy drink',
      'energydrink',
      'red bull',
      'monster energy',
      'eistee',
    ],
    wordBoundaryKeywords: ['cola', 'limo', 'brause'],
  },
  {
    key: 'fashion_textiles',
    label: 'Kleidung, Schuhe & Heimtextilien',
    shortLabel: 'Keine Textilien',
    examples: 'Socken, T-Shirts, Jacken, Bettwäsche, Handtücher',
    keywords: [
      'socken',
      'strümpfe',
      't-shirt',
      'pullover',
      'regenjacke',
      'winterjacke',
      'jeans',
      'sneaker',
      'unterwäsche',
      'boxershorts',
      'pyjama',
      'bettwäsche',
      'spannbettlaken',
      'handtuch',
      'duschtuch',
      'bademantel',
      'wohndecke',
    ],
    wordBoundaryKeywords: ['jacke', 'hose', 'schuhe', 'kissen'],
  },
  {
    key: 'diy_garden_auto',
    label: 'Garten, Werkzeug & Auto',
    shortLabel: 'Kein Garten/Werkzeug',
    examples: 'Blumenerde, Pflanzen, Dünger, Bohrer, Auto-Zubehör',
    keywords: [
      'blumenerde',
      'blumentopf',
      'zimmerpflanze',
      'gartendünger',
      'gießkanne',
      'gartenschlauch',
      'akkuschrauber',
      'werkzeug',
      'schrauben',
      'motoröl',
      'scheibenfrostschutz',
      'scheibenwischer',
      'fahrradhelm',
    ],
    wordBoundaryKeywords: ['dünger', 'pflanze', 'pflanzen', 'bohrer'],
  },
  {
    key: 'tech_living',
    label: 'Technik, Büro & Deko',
    shortLabel: 'Keine Technik/Deko',
    examples: 'Batterien, Kabel, Lampen, Kerzen, Spielzeug',
    keywords: [
      'batterien',
      'powerbank',
      'ladekabel',
      'kopfhörer',
      'steckdosenleiste',
      'glühbirne',
      'led-leuchte',
      'duftkerze',
      'bilderrahmen',
      'schreibwaren',
      'kugelschreiber',
      'spielzeug',
      'brettspiel',
    ],
    wordBoundaryKeywords: ['batterie', 'akku', 'kerze', 'puzzle'],
  },
];

const PLANT_BASED_MARKER_RE = /\b(vegan\w*|vegetarisch\w*|fleischlos\w*|plant[- ]?based|tofu|seitan|hafer\w*|soja\w*|mandel\w*)\b/i;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const WORD_TOKEN_RE_CACHE = new Map<string, RegExp>();
const EXCLUSION_PRESET_BY_KEY = new Map(OFFER_EXCLUSION_PRESETS.map((p) => [p.key, p]));

function matchesWordToken(text: string, token: string): boolean {
  if (!token) return false;
  let re = WORD_TOKEN_RE_CACHE.get(token);
  if (!re) {
    re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegex(token)}([^\\p{L}\\p{N}]|$)`, 'iu');
    if (WORD_TOKEN_RE_CACHE.size >= 1000) WORD_TOKEN_RE_CACHE.clear();
    WORD_TOKEN_RE_CACHE.set(token, re);
  }
  return re.test(text);
}

export function evaluateOfferExclusion(
  offer: Pick<WeeklyOffer, 'product' | 'unit' | 'note' | 'saleLabel' | 'offerCategory'>,
  prefs?: OfferExclusionPreferences | null
): { excluded: boolean; reason?: string } {
  if (!prefs) return { excluded: false };
  const groups = Array.isArray(prefs.excludedGroups) ? prefs.excludedGroups : [];
  const customKeywords = Array.isArray(prefs.excludedKeywords) ? prefs.excludedKeywords : [];
  if (groups.length === 0 && customKeywords.length === 0) {
    return { excluded: false };
  }

  const text = `${offer.product} ${offer.unit || ''} ${offer.saleLabel || ''} ${offer.note || ''}`.toLowerCase();
  const isPlantBased = PLANT_BASED_MARKER_RE.test(text);

  for (let i = 0; i < customKeywords.length; i += 1) {
    const rawKw = customKeywords[i];
    const kw = rawKw.trim().toLowerCase();
    if (!kw || kw.length < 2) continue;
    if (kw.length <= 4 ? matchesWordToken(text, kw) : text.includes(kw)) {
      return { excluded: true, reason: `Begriff „${rawKw.trim()}“` };
    }
  }

  for (let i = 0; i < groups.length; i += 1) {
    const preset = EXCLUSION_PRESET_BY_KEY.get(groups[i]);
    if (!preset) continue;
    if (preset.skipIfPlantBased && isPlantBased) continue;
    if (preset.keywords.some((kw) => text.includes(kw))) {
      return { excluded: true, reason: preset.shortLabel };
    }
    if (preset.wordBoundaryKeywords?.some((kw) => matchesWordToken(text, kw))) {
      return { excluded: true, reason: preset.shortLabel };
    }
  }

  return { excluded: false };
}

export function findStoreReportForName(
  storeName: string,
  report?: OfferFetchReport | null
): OfferStoreReport | undefined {
  if (!report?.storeReports?.length) return undefined;
  return (
    report.storeReports.find((r) => r.store.trim().toLowerCase() === storeName.trim().toLowerCase()) ||
    report.storeReports.find((r) => storeMatches(r.store, storeName))
  );
}

export interface StoreChipEmptyMeta {
  tag: string;
  tone: 'neutral' | 'warn' | 'error';
  effectiveStatus: OfferSourceStatus | 'unfetched';
  explanation: string;
}

export function getStoreEmptyBadgeMeta(
  storeName: string,
  totalOffersForStore: number,
  visibleOffersForStore: number,
  report?: OfferFetchReport | null,
  customStore?: CustomStoreSource
): StoreChipEmptyMeta | null {
  if (visibleOffersForStore > 0) return null;

  if (totalOffersForStore > 0) {
    return {
      tag: `0/${totalOffersForStore}`,
      tone: 'neutral',
      effectiveStatus: 'ok',
      explanation: `Alle ${totalOffersForStore} Angebote von ${storeName} sind durch deine aktuellen Filter oder Ausschlüsse ausgeblendet.`,
    };
  }

  const rep = findStoreReportForName(storeName, report);
  const status: OfferSourceStatus | 'unfetched' =
    rep?.status ??
    (rep ? (rep.savedCount > 0 ? 'ok' : rep.error ? 'unreachable' : 'no_offers') : customStore?.lastProbeStatus ?? 'unfetched');

  switch (status) {
    case 'blocked':
      return {
        tag: 'Bot-Schutz',
        tone: 'error',
        effectiveStatus: 'blocked',
        explanation:
          rep?.error ||
          rep?.note ||
          `${storeName} schützt seine Website vor automatischem Abruf (z. B. Cloudflare). Du kannst den Prospekt einfach über Inbox scannen oder Angebote manuell eintragen.`,
      };
    case 'js_only':
      return {
        tag: 'PDF/JS',
        tone: 'warn',
        effectiveStatus: 'js_only',
        explanation:
          rep?.note ||
          rep?.error ||
          `${storeName} lädt Angebote nur interaktiv als Bild/PDF. Nutze „Prospekt scannen“ in der Inbox oder trage Wunsch-Angebote manuell ein.`,
      };
    case 'unreachable':
      return {
        tag: 'Fehler',
        tone: 'error',
        effectiveStatus: 'unreachable',
        explanation:
          rep?.error ||
          rep?.note ||
          `${storeName} war beim letzten Abruf nicht erreichbar. Bitte später erneut abrufen.`,
      };
    case 'limit_reached':
      return {
        tag: 'Limit',
        tone: 'warn',
        effectiveStatus: 'limit_reached',
        explanation:
          rep?.note ||
          `${storeName} wurde wegen des Abruf-Limits übersprungen — klicke auf „${storeName} abrufen“, um ihn einzeln zu laden.`,
      };
    case 'unsupported':
      return {
        tag: 'Kein Feed',
        tone: 'neutral',
        effectiveStatus: 'unsupported',
        explanation:
          rep?.note ||
          customStore?.lastProbeNote ||
          `Für ${storeName} ist noch kein automatischer Online-Prospekt hinterlegt. Du kannst eine Prospekt-URL anlegen, scannen oder manuell ergänzen.`,
      };
    case 'no_offers':
    case 'ok':
      return {
        tag: '0',
        tone: 'neutral',
        effectiveStatus: 'no_offers',
        explanation:
          rep?.note ||
          `Aktuell wurden 0 Angebote für ${storeName} gefunden — für diese Woche/PLZ liegt kein maschinenlesbares Angebot vor.`,
      };
    case 'unfetched':
    default:
      return {
        tag: '0 · offen',
        tone: 'neutral',
        effectiveStatus: 'unfetched',
        explanation: `${storeName} wurde noch nicht abgerufen. Klicke auf „${storeName} abrufen“, um aktuelle Angebote zu prüfen.`,
      };
  }
}

const RECEIPT_NOISE_RE =
  /(kasse\s*\d*|kassierer(?:in)?|kassiererin\*in|bediener|terminal|kartenzahlung|girocard|maestro|mastercard|visa\b|debit\s+card|contactless|zahlung\s+erfolgt|approved|ec[-\s]*beleg|kunden?[-\s]*beleg|kunde[-\s]*billeg|zahlungsbeleg|beleg[-\s]*nr|bon[-\s]*nr|trace[-\s]*nr|vu[-\s]*nr|pos[-\s]*info|as[-\s]*zeit|capt\.?-\s*ref|tse[-\s]*(?:signatur|nr|transaktion)?|ust[-\s]*id|uid[-\s]*nr|\buid\b|steuernr|summe\s+eur|zwischensumme|rückgeld|bar\s+eur|betrag\s+eur|geg\.?\s*(?:bar|mastercard|visa|karte|ec|debit)|aufnahme-\d|img[_-]?\d|scan[_-]?\d|\.(?:jpe?g|png|webp|heic)\b)/i;

const CANONICAL_RECEIPT_STORES: Array<[RegExp, string]> = [
  [/\bedeka(?:\b|markt|center)|e\s*[-\s]?center|marktkauf/i, 'Edeka'],
  [/\brewe(?:\b|markt|city|center)/i, 'Rewe'],
  [/\baldi\s*s(?:ü|ue)d(?:\b|markt)?/i, 'Aldi Süd'],
  [/\baldi\s*nord(?:\b|markt)?/i, 'Aldi Nord'],
  [/\baldi(?:\b|markt)/i, 'Aldi Süd'],
  [/\blidl(?:\b|markt|lohn|plus)/i, 'Lidl'],
  [/\bpenny(?:\b|markt)/i, 'Penny'],
  [/\bkaufland(?:\b|markt|filiale)/i, 'Kaufland'],
  [/netto\s*marken[-\s]*discount/i, 'Netto Marken-Discount'],
  [/netto\s*city/i, 'Netto Marken-Discount'],
  [/\bnetto\s+markt\b|\bnetto\s*-\s*markt\b|(?<!steuer\s*%?\s*)(?<!mwst\s+)\bnetto(?=\s+(?!steuer|brutto|mwst|ust|eur|betrag|summe|gesamt|\d+[.,]\d{2})\S|\s*$)(?!\s*(?:steuer|brutto|mwst|ust))/i, 'Netto Marken-Discount'],
  [/\bdm\b[-\s]*(?:drogerie|markt)?/i, 'dm'],
  [/\brossmann(?:\b|markt)/i, 'Rossmann'],
  [/\bmüller(?:\b|markt)|\bmueller(?:\b|markt)/i, 'Müller'],
  [/\bhit\b\s*(?:markt)?/i, 'Hit'],
  [/\bnorma\b/i, 'Norma'],
  [/\bglobus\b/i, 'Globus'],
  [/\btegut\b/i, 'tegut'],
  [/\bfamila\b/i, 'famila'],
  [/\bdenn'?s\b/i, 'dennree / Denn’s'],
  [/\balnatura\b/i, 'Alnatura'],
  [/\bgo[\s_-]*asia\b/i, 'Go Asia'],
  [/\bmix[\s_-]*markt\b/i, 'Mix Markt'],
  [/\bmärkisches\b|\bmüller\s*bäcker/i, 'Bäckerei'],
];

const PRIVATE_LABEL_TO_STORE: Array<[RegExp, string]> = [
  [/gut\s*(?:&|und)\s*günstig|\bg\s*&\s*g\b|\bedeka\b/i, 'Edeka'],
  [/\bja!(?=\s|$|[,.)])|\brewe\s+beste\s+wahl\b|\brewe\s+bio\b/i, 'Rewe'],
  [/\bk[-\s]?classic\b|\bkaufland\b/i, 'Kaufland'],
  [/\bsan\s+fabio\b|\bmike\s+mitchell\b|\bnaturgut\b/i, 'Penny'],
  [/\bmilbona\b|\bchef\s+select\b|\bsol\s*&\s*mar\b|\bcombino\b|\bfreshona\b/i, 'Lidl'],
  [/\bmilsani\b|\bcucina\s+nobile\b|\bgoldähren\b/i, 'Aldi'],
  [/\bbalea\b|\bdmbio\b|\bdenkmit\b|\bprofissimo\b/i, 'dm'],
  [/\bisana\b|\benerbio\b|\brossmann\b/i, 'Rossmann'],
  [/\bgo[\s_-]*asia\b/i, 'Go Asia'],
];

const PROMPT_ECHO_NOTE_RE =
  /pfand,?\s*leergut,?\s*tragetaschen,?\s*rabattzeilen\s+und\s+reines\s+non-food\s+ausgeschlossen\.?/gi;

function isLikelyGarbledStoreFragment(clean: string): boolean {
  // Strip outer OCR punctuation noise before token inspection
  const stripped = clean.replace(/^[^a-zA-ZäöüßÄÖÜ0-9]+|[^a-zA-ZäöüßÄÖÜ0-9]+$/g, '').trim();
  if (!stripped) return true;
  const lettersOnly = stripped.replace(/[^a-zA-ZäöüßÄÖÜ]/g, '');
  if (lettersOnly.length < 2) return true;
  const compact = stripped.replace(/\s+/g, '');
  if (compact.length > 0 && lettersOnly.length / compact.length < 0.52) return true;

  const tokens = stripped.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;

  let singleCharTokens = 0;
  let shortTokens = 0;
  let digitOnlyTokens = 0;
  for (const tok of tokens) {
    const core = tok.replace(/[^a-zA-ZäöüßÄÖÜ0-9]/g, '');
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

  // Catch OCR header garbage like "A A öl ES 7", "X Y z", "B 8 1"
  if (tokens.length >= 2 && singleCharTokens >= 2) return true;
  if (tokens.length >= 3 && shortTokens / tokens.length >= 0.75) return true;
  if (tokens.length >= 2 && shortTokens === tokens.length && digitOnlyTokens >= 1) return true;
  return false;
}

export function isReceiptNoiseLabel(text: string): boolean {
  const clean = (text || '').trim();
  if (!clean) return true;
  if (clean.length <= 2) return true;
  if (/^[\d\s.,:/-]+$/.test(clean)) return true;
  if (RECEIPT_NOISE_RE.test(clean)) return true;
  // Canonical stores (e.g. "dm", "Hit", "Go Asia") are handled in extractCanonicalStore before this
  for (const [pattern] of CANONICAL_RECEIPT_STORES) {
    if (pattern.test(clean)) return false;
  }
  return isLikelyGarbledStoreFragment(clean);
}

export function inferStoreFromReceiptItems(items: Array<{ name: string }>): string {
  for (const item of items) {
    const name = item?.name || '';
    for (const [pattern, store] of PRIVATE_LABEL_TO_STORE) {
      if (pattern.test(name)) return store;
    }
  }
  return '';
}

function extractCanonicalStore(raw: string): string {
  const cleaned = (raw || '')
    .replace(/\(\+\d+\s+weitere\)/gi, ' ')
    .replace(/\b(?:bon|kassenbon|kassenzettel|scan)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  for (const [pattern, store] of CANONICAL_RECEIPT_STORES) {
    if (pattern.test(cleaned)) return store;
  }
  if (isReceiptNoiseLabel(cleaned)) return '';
  // Strip trailing date / upload filename segments like "Edeka · bon-123.jpg"
  const head = cleaned.split('·')[0].trim();
  if (!head || isReceiptNoiseLabel(head)) return '';
  return head;
}

export function sanitizeReceiptStoreLabel(
  rawStore: string,
  fallbackLabel = '',
  items: Array<{ name: string }> = []
): string {
  const first = extractCanonicalStore(rawStore);
  if (first) return first;
  const second = extractCanonicalStore(fallbackLabel);
  if (second) return second;
  const inferred = inferStoreFromReceiptItems(items);
  if (inferred) return inferred;
  return 'Unbekannter Markt';
}

export function sanitizeReceiptExcludedNote(note: string): string {
  const cleaned = (note || '')
    .replace(PROMPT_ECHO_NOTE_RE, '')
    .replace(/(?:^|\s)Auto-Erkennung:\s*Kassenbon(?:\s+mit\s+Artikeln\s+und\s+Summe)?/gi, '')
    .replace(/^[\s·,;-]+|[\s·,;-]+$/g, '')
    .replace(/\s*·\s*·\s*/g, ' · ')
    .trim();
  return cleaned;
}

function stripInlineBase64Url(url: string | undefined): string | undefined {
  if (!url) return undefined;
  return url.startsWith('data:image/') ? undefined : url;
}

/**
 * Reduziert den im Browser abgelegten Offline-Snapshot auf ein Minimum:
 * entfernt inline Base64-Fotos (Server hält Medien unter /api/media), kürzt historische Arrays
 * und lagert mit `serverSlim: true` reine Verlaufs-/Angebotslisten komplett auf den Server aus,
 * während Vorrat, Einkaufsliste, aktueller Wochenplan und Präferenzen offline bereit bleiben.
 */
export function compactStateForDeviceCache(
  state: AppState,
  options: { serverSlim?: boolean } = {}
): AppState {
  const serverSlim = Boolean(options.serverSlim);
  const compactRecipes = (list: AppState['cookedRecipes']) =>
    (list ?? []).slice(0, 12).map((entry) => ({
      ...entry,
      recipe: {
        ...entry.recipe,
        steps: (entry.recipe.steps ?? []).slice(0, 10),
      },
    }));

  const compactOffers = serverSlim
    ? []
    : (state.offers ?? []).slice(0, 120).map((offer) => ({
        ...offer,
        imageUrl: stripInlineBase64Url(offer.imageUrl),
      }));

  return {
    ...state,
    inventory: (state.inventory ?? []).map((item) => ({
      ...item,
      customImageDataUrl: stripInlineBase64Url(item.customImageDataUrl),
    })),
    inbox: serverSlim
      ? []
      : (state.inbox ?? []).slice(0, 15).map((entry) => ({
          ...entry,
          previewDataUrl: stripInlineBase64Url(entry.previewDataUrl),
        })),
    offers: compactOffers,
    receipts: serverSlim ? [] : (state.receipts ?? []).slice(0, 15),
    cookedRecipes: serverSlim ? [] : compactRecipes(state.cookedRecipes),
    expenses: serverSlim ? [] : (state.expenses ?? []).slice(0, 120),
    savingsLog: serverSlim ? [] : (state.savingsLog ?? []).slice(0, 120),
    mealPlanChat: serverSlim ? [] : (state.mealPlanChat ?? []).slice(-10),
  };
}

const PURGEABLE_CACHE_KEYS = [
  'sparkueche_server_snapshot_v1',
  'sparkueche_local_catalog_v1',
  'sparkueche_lazy_photo_hits_v2',
  'sparkueche_lazy_photo_hits_v1',
  'sparkueche_mobile_session_v1',
  'sparkueche_ui_session_v1',
] as const;

export function clearDeviceCaches(): { removedKeys: number; freedKb: number } {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { removedKeys: 0, freedKb: 0 };
  }
  let removedKeys = 0;
  let freedBytes = 0;
  try {
    for (const key of PURGEABLE_CACHE_KEYS) {
      const val = window.localStorage.getItem(key);
      if (val !== null) {
        freedBytes += (key.length + val.length) * 2;
        window.localStorage.removeItem(key);
        removedKeys += 1;
      }
    }
  } catch {
    // Ignore storage restriction errors
  }
  return {
    removedKeys,
    freedKb: Math.round((freedBytes / 1024) * 10) / 10,
  };
}

export function measureDeviceStorageKb(): {
  totalKb: number;
  snapshotKb: number;
  queueKb: number;
  imageCacheKb: number;
} {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { totalKb: 0, snapshotKb: 0, queueKb: 0, imageCacheKb: 0 };
  }
  let totalBytes = 0;
  let snapshotBytes = 0;
  let queueBytes = 0;
  let imageCacheBytes = 0;
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      const val = window.localStorage.getItem(key) ?? '';
      const bytes = (key.length + val.length) * 2;
      totalBytes += bytes;
      if (key.includes('snapshot') || key.includes('state_v1') || key.includes('storage')) snapshotBytes += bytes;
      else if (key.includes('queue')) queueBytes += bytes;
      else if (key.includes('photo') || key.includes('catalog')) imageCacheBytes += bytes;
    }
  } catch {
    // Ignore storage inspection issues
  }
  const toKb = (b: number) => Math.round((b / 1024) * 10) / 10;
  return {
    totalKb: toKb(totalBytes),
    snapshotKb: toKb(snapshotBytes),
    queueKb: toKb(queueBytes),
    imageCacheKb: toKb(imageCacheBytes),
  };
}



