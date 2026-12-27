import { inferStapleGroup, PLAN_SCENARIO_META } from './catalogs';
import { cleanOfferDisplayName, detectKnownBrands, diffDaysIso, sanitizeAmountLabel, storeMatches } from './domain';
import { parseOfferComparableRange } from './offerDedup';
import {
  addDaysIso,
  buildDefaultStorePlaces,
  computeInventorySignature,
  DAY_SCHEDULE_LABELS,
  DEFAULT_MEAL_SLOTS,
  DEFAULT_WORK_SCHEDULE,
  evaluateCheapOffer,
  getShopClosedReason,
  getShopSpecialHoursNote,
  isOfferStale,
  isShopClosedDay,
  normalizeIsoDate,
  resolveDayDisabledSlotIds,
  resolveDayScheduleType,
  resolveSlotAwayMode,
  resolveSlotEffectiveServings,
  resolveSlotPaceMode,
  scaleAmountText,
} from './plannerLogic';
import { buildReservedSlotAssignments, countOffersCoveringDateRange } from './reservedRecipes';
import { QUICK_SNACK_PRESETS, RECIPE_CATALOG, type QuickSnackPreset } from './seedData';
import {
  computeStockMetrics,
  estimatePlannedIngredientFreshness,
  isItemUrgentOrCriticalFood,
  isShelfStableNonCriticalItem,
} from './stock';
import {
  findMatchingExclusions,
  isExclusionActiveOn,
} from './tasteLearning';
import type {
  CalendarDayEntry,
  CookedComponent,
  CustomDishIngredient,
  DailyNutrientSummary,
  DayScheduleType,
  DiversityFocus,
  ExcludedRule,
  FavoriteDishEntry,
  FreshnessTier,
  InventoryItem,
  MealIngredientDetail,
  MealPlan,
  MealPlanDay,
  MealPlanOfferOverride,
  MealSlotConfig,
  MealSlotIconKey,
  MealSlotType,
  NutritionFocus,
  PlanConstraintReport,
  PlannedMealSlot,
  PlannedShoppingItem,
  PlannedShoppingTrip,
  PlannedShoppingUsage,
  PlanScenarioKey,
  PlanStapleAdvisory,
  ReservedRecipe,
  RecipeCard,
  ShoppingItem,
  ShoppingScheduleConfig,
  SlotConsumptionStatus,
  StapleRule,
  StorePlaceMeta,
  UserPreferences,
  WeeklyOffer,
  WorkScheduleConfig,
} from './types';

const GERMAN_WEEKDAYS = [
  'Sonntag',
  'Montag',
  'Dienstag',
  'Mittwoch',
  'Donnerstag',
  'Freitag',
  'Samstag',
];

export interface SubstitutionRule {
  target: RegExp;
  substitutes: string[];
  note: string;
}

export const SUBSTITUTION_RULES: SubstitutionRule[] = [
  {
    target: /\b(?:frischkäse|ricotta)\b/i,
    substitutes: ['ricotta', 'frischkäse'],
    note: 'Ricotta oder Frischkäse als cremige Basis nutzen',
  },
  {
    target: /\b(?:cr[eè]me\s*fra[iî]che|schmand|saure\s+sahne|sauerrahm)\b/i,
    substitutes: ['crème fraîche', 'creme fraiche', 'schmand', 'saure sahne', 'sauerrahm'],
    note: 'Schmand, Crème fraîche oder Sauerrahm aus dem Vorrat',
  },
  {
    target: /\b(?:kochsahne|schlagsahne|hafersahne|sojasahne|sahne)\b/i,
    substitutes: ['kochsahne', 'schlagsahne', 'sahne', 'hafersahne', 'sojasahne'],
    note: 'Vorhandene Koch- oder Schlagsahne nutzen',
  },
  {
    target: /\b(?:speisequark|quark|skyr)\b/i,
    substitutes: ['speisequark', 'quark', 'skyr'],
    note: 'Quark oder Skyr aus dem Vorrat nutzen',
  },
  {
    target: /\b(?:naturjoghurt|joghurt|griechischer\s+joghurt)\b/i,
    substitutes: ['naturjoghurt', 'joghurt', 'griechischer joghurt'],
    note: 'Naturjoghurt oder griechischen Joghurt aus dem Vorrat nutzen',
  },
  {
    target: /frühlingszwiebel|lauchzwiebel|\blauch\b|\bporree\b/i,
    substitutes: ['zwiebeln', 'zwiebel', 'schalotte'],
    note: 'Normale Zwiebel oder Schalotte fein würfeln',
  },
  {
    target: /\bzwiebeln?\b/i,
    substitutes: ['schalotte', 'frühlingszwiebel'],
    note: 'Schalotte oder Frühlingszwiebel nutzen',
  },
  {
    target: /passierte tomaten|passata|dosentomaten|stückige tomaten|geschälte tomaten/i,
    substitutes: ['passierte tomaten', 'passata', 'tomatensauce', 'dosentomaten', 'stückige tomaten', 'geschälte tomaten'],
    note: 'Passata, Tomatensauce oder Dosentomaten aus dem Vorrat',
  },
  {
    target: /\b(?:jasminreis|basmati(?:reis)?|vollkornreis|langkornreis|naturreis)\b/i,
    substitutes: ['jasminreis', 'basmati', 'basmatireis', 'langkornreis', 'vollkornreis', 'naturreis'],
    note: 'Vorhandene Langkorn- oder Duftreis-Sorte aus dem Vorrat nutzen',
  },
  {
    target: /\b(?:spaghetti|tagliatelle|linguine|penne|fusilli|rigatoni|farfalle|makkaroni|orecchiette)\b/i,
    substitutes: ['spaghetti', 'tagliatelle', 'linguine', 'penne', 'fusilli', 'rigatoni', 'farfalle', 'makkaroni'],
    note: 'Vorhandene klassische Pasta-Sorte nutzen',
  },
  {
    target: /\b(?:udon|mie[-\s]?nudeln|reisnudeln|glasnudeln|sobanudeln)\b/i,
    substitutes: ['udon', 'reisnudeln', 'glasnudeln', 'sobanudeln', 'mie-nudeln'],
    note: 'Vorhandene Asia-Nudelsorte nutzen',
  },
  {
    target: /\b(?:parmesan|grana\s*padano|pecorino)\b/i,
    substitutes: ['parmesan', 'grana padano', 'pecorino'],
    note: 'Grana Padano oder Pecorino statt Parmesan nutzen',
  },
  {
    target: /\b(?:mozzarella|burrata)\b/i,
    substitutes: ['mozzarella', 'burrata'],
    note: 'Burrata oder Mozzarella aus dem Vorrat nutzen',
  },
  {
    target: /\b(?:feta|hirtenkäse|schafskäse)\b/i,
    substitutes: ['feta', 'hirtenkäse', 'schafskäse'],
    note: 'Hirtenkäse oder Schafskäse statt Feta nutzen',
  },
  {
    target: /\b(?:gouda|emmentaler|bergkäse|cheddar|edamer|tilsiter|schnittkäse)\b/i,
    substitutes: ['gouda', 'emmentaler', 'bergkäse', 'cheddar', 'edamer', 'tilsiter', 'schnittkäse'],
    note: 'Vorhandenen milden oder würzigen Schnittkäse verwenden',
  },
  {
    target: /gourmetschinken|kochschinken|rohschinken|prosciutto|schinken/i,
    substitutes: ['gourmetschinken', 'kochschinken', 'rohschinken', 'prosciutto', 'schinken'],
    note: 'Vorhandenen Koch- oder Rohschinken nutzen',
  },
  {
    target: /\b(?:bacon|frühstücksspeck|speck|schinkenwürfel)\b/i,
    substitutes: ['bacon', 'frühstücksspeck', 'schinkenwürfel', 'speck'],
    note: 'Vorhandenen Speck oder Schinkenwürfel nutzen',
  },
  {
    target: /romana|salatherz|römersalat|rucola|feldsalat|eisberg/i,
    substitutes: ['romana', 'salatherz', 'rucola', 'feldsalat', 'eisberg'],
    note: 'Frischen Blattsalat aus dem Vorrat nutzen',
  },
  {
    target: /champignon|pilz/i,
    substitutes: ['champignon', 'shiitake', 'braune champignons', 'kräuterseitling', 'pilze'],
    note: 'Vorhandene Pilzsorte aus dem Vorrat nutzen',
  },
  {
    target: /\b(?:vollmilch|fettarme\s*milch|h-milch|laktosefreie\s*milch|kuhmilch|milch|hafermilch|haferdrink|sojamilch|mandelmilch)\b/i,
    substitutes: ['hafermilch', 'oatly', 'haferdrink', 'vollmilch', 'fettarme milch', 'sojamilch', 'mandelmilch'],
    note: 'Vorhandene Milch oder Pflanzendrink nutzen',
  },
];

export interface OfferRankResult {
  offer: WeeklyOffer;
  score: number;
  isFavoriteStore: boolean;
  distanceKm?: number;
  distanceIsStale: boolean;
  isStaleOffer: boolean;
}

export function getStorePlaceMeta(
  storeName: string,
  storePlaces?: Record<string, StorePlaceMeta>
): StorePlaceMeta {
  if (storePlaces) {
    if (storePlaces[storeName]) return storePlaces[storeName];
    const matched = Object.values(storePlaces).find((p) => storeMatches(storeName, p.store));
    if (matched) return matched;
  }
  const defaults = buildDefaultStorePlaces([storeName]);
  return (
    defaults[storeName] ?? {
      store: storeName,
      isFavorite: false,
      distanceKm: undefined,
      distanceIsStale: true,
    }
  );
}

const INGREDIENT_SYNONYM_GROUPS: Array<[RegExp, string[]]> = [
  [/hafermilch|haferdrink|\boatly\b/i, ['hafermilch', 'haferdrink', 'oatly']],
  [/vollmilch|fettarme\s*milch|h-milch|laktosefreie\s*milch/i, ['vollmilch', 'fettarme milch', 'h-milch', 'laktosefreie milch']],
  [/\bspaghetti\b|\bvollkornspaghetti\b/i, ['spaghetti', 'vollkornspaghetti']],
  [/\bpenne\b|\bfusilli\b|\brigatoni\b|\bfarfalle\b|\bmakkaroni\b/i, ['penne', 'fusilli', 'rigatoni', 'farfalle', 'makkaroni']],
  [/\b(?:pasta|nudeln?)\b/i, ['spaghetti', 'penne', 'fusilli', 'tagliatelle', 'rigatoni', 'farfalle', 'makkaroni']],
  [/passierte\s+tomaten|passata/i, ['passierte tomaten', 'passata']],
  [/dosentomaten|stückige\s+tomaten|geschälte\s+tomaten|gehackte\s+tomaten/i, ['dosentomaten', 'stückige tomaten', 'geschälte tomaten', 'gehackte tomaten']],
  [/speisequark|quark|skyr/i, ['speisequark', 'quark', 'skyr']],
  [/\b(?:cr[eè]me\s*fra[iî]che|schmand|saure\s+sahne|sauerrahm)\b/i, ['crème fraîche', 'creme fraiche', 'schmand', 'saure sahne', 'sauerrahm']],
  [/\bavocado\b/i, ['avocado', 'hass-avocado', 'avocados']],
  [/romana|salatherz|römersalat/i, ['romana', 'salatherz', 'romana-salatherz', 'römersalat']],
  [/champignon|pilze?/i, ['champignon', 'champignons', 'braune champignons', 'pilze', 'shiitake']],
  [/gourmetschinken|kochschinken|rohschinken|prosciutto|serrano|schinken/i, ['gourmetschinken', 'kochschinken', 'rohschinken', 'prosciutto', 'schinken', 'serrano']],
  [/parmesan|grana\s*padano|pecorino/i, ['parmesan', 'grana padano', 'pecorino']],
  [/mozzarella|burrata/i, ['mozzarella', 'burrata']],
  [/feta|hirtenkäse|schafskäse/i, ['feta', 'hirtenkäse', 'schafskäse']],
  [/gouda|bergkäse|emmentaler|cheddar|edamer|tilsiter|schnittkäse/i, ['gouda', 'bergkäse', 'emmentaler', 'cheddar', 'edamer', 'tilsiter', 'schnittkäse']],
  [/frischkäse|ricotta/i, ['frischkäse', 'frischkäsezubereitung', 'ricotta']],
  [/babyspinat|\bspinat\b|blattspinat/i, ['babyspinat', 'blattspinat', 'spinat']],
  [/spitzpaprika|gemüsepaprika|\bpaprika\b(?!pulver)/i, ['spitzpaprika', 'gemüsepaprika', 'paprika']],
  [/\btofu\b|räuchertofu|seidentofu/i, ['tofu', 'räuchertofu', 'seidentofu']],
  [/\blinsen\b|rote\s+linsen|berglinsen|tellerlinsen/i, ['rote linsen', 'linsen', 'berglinsen', 'tellerlinsen']],
  [/karotten?|möhren?/i, ['karotte', 'karotten', 'möhre', 'möhren']],
  [/freilandeier|\beier\b|\bei\b/i, ['freilandeier', 'bio-eier', 'eier']],
  [/bauernbrot|vollkornbrot|sauerteig|toastbrot|\btoast\b|ciabatta|baguette/i, ['bauernbrot', 'vollkornbrot', 'sauerteig', 'toastbrot', 'toast', 'ciabatta', 'baguette', 'vollkorntoast']],
  [/toilettenpapier|klopapier|\btp\b/i, ['toilettenpapier', 'klopapier']],
  [/shampoo|haarwäsche/i, ['shampoo', 'haarshampoo', 'koffein-shampoo']],
  [/haarspülung|conditioner|spülung/i, ['haarspülung', 'conditioner', 'spülung']],
  [/haargel|haarwachs|haarstyling|pomade/i, ['haargel', 'haarwachs', 'haarstyling', 'styling-gel', 'haarcreme']],
  [/haarkur|haaröl/i, ['haarkur', 'haaröl', 'haarmaske']],
  [/duschgel|duschbad|shower/i, ['duschgel', 'duschbad', 'cremedusche']],
  [/waschmittel|vollwaschmittel|colorwaschmittel/i, ['waschmittel', 'vollwaschmittel', 'colorwaschmittel', 'feinwaschmittel']],
  [/spülmaschinentabs|geschirrspültabs|spültabs/i, ['spülmaschinentabs', 'geschirrspültabs', 'spültabs']],
  [/küchenrolle|küchentücher|zewa/i, ['küchenrolle', 'küchentücher', 'zewa']],
  [/müllbeutel|mülltüten/i, ['müllbeutel', 'mülltüten', 'abfallbeutel']],
  [/zahnpasta|zahncreme/i, ['zahnpasta', 'zahncreme']],
  [/\bdeo\b|deodorant/i, ['deo', 'deodorant', 'anti-transpirant']],
  [/nutella|nuss[-\s]?nougat[-\s]?creme|nougatcreme/i, ['nutella', 'nuss-nougat-creme', 'nougatcreme']],
];

const NON_DISCRIMINATIVE_FOOD_WORDS = new Set([
  'rot',
  'rote',
  'roter',
  'rotes',
  'roten',
  'grün',
  'grüne',
  'grüner',
  'grünes',
  'grünen',
  'gelb',
  'gelbe',
  'gelber',
  'gelbes',
  'gelben',
  'weiß',
  'weiße',
  'weißer',
  'weißes',
  'weißen',
  'braun',
  'braune',
  'brauner',
  'braunes',
  'braunen',
  'schwarz',
  'schwarze',
  'schwarzer',
  'schwarzes',
  'schwarzen',
  'bio',
  'öko',
  'vegan',
  'vegane',
  'veganer',
  'veganes',
  'veggie',
  'vegetarisch',
  'vegetarische',
  'laktosefrei',
  'lactosefrei',
  'glutenfrei',
  'zuckerfrei',
  'frisch',
  'frische',
  'frischer',
  'frisches',
  'frischen',
  'jung',
  'junge',
  'mild',
  'milde',
  'scharf',
  'scharfe',
  'fein',
  'feine',
  'klassik',
  'classic',
  'original',
  'natur',
  'pur',
  'reine',
  'reiner',
  'extra',
  'klein',
  'kleine',
  'groß',
  'große',
  'mittel',
  'herzhaft',
  'cremig',
  'cremige',
  'würzig',
  'würzige',
  'knusprig',
  'knusprige',
  'kross',
  'krosse',
  'saftig',
  'saftige',
  'bunt',
  'bunte',
  'vorgekocht',
  'gekocht',
  'gebraten',
  'geröstet',
  'gerieben',
  'gehackt',
  'tiefgekühlt',
  'magerstufe',
  'fettarm',
  'vollfett',
  'halb',
  'ganz',
  'dose',
  'glas',
  'tube',
  'becher',
  'beutel',
  'packung',
  'pack',
  'pck',
  'stück',
  'stk',
  'scheibe',
  'scheiben',
  'bund',
  'zehe',
  'zehen',
  'flasche',
  'karton',
  'mit',
  'und',
  'oder',
  'aus',
  'für',
  'nach',
  'art',
  'ohne',
  'von',
  'vom',
  'der',
  'die',
  'das',
  'king',
  'kings',
  'crown',
  'nur',
  'gut',
  'günstig',
  'beste',
  'wahl',
  'golden',
  'alnatura',
  'san',
  'fabio',
  'exquisa',
  'philadelphia',
  'kikkoman',
  'maggi',
  'knorr',
  'hengstenberg',
  'barilla',
  'müller',
  'drei',
  'eichen',
  'brunch',
  'aroy',
]);

const PREPARED_CONVENIENCE_FOOD_RE =
  /(?:^|[^a-z0-9äöüß])(?:terrine|5\s*minuten|minuten[-\s]?terrine|tütensuppe|fertiggericht|fertigmenü|mikrowellengericht|tiefkühlpizza|tk-pizza|pizza|flammkuchen|lasagne|ravioli|tortellini|tortelloni|gnocchi|brotaufstrich|aufstrich|kartoffelbrei|[a-zäöüß]*püree|eintopf|suppe|maggi|knorr|miracoli|nissin|cup\s*noodles|nudelsnack|bechersnack|instant[-\s]?nudeln?|instantnudeln?|yum\s*yum|buldak|ramyun|ramen(?:\s*(?:nudeln|pack|snack))?|[a-zäöüß]*chips|cracker|keks|kekse|schokoriegel|riegel|pudding|dessert|milchreis|reispapier|reiswaffeln?|rahmspinat|cremespinat)(?=$|[^a-z0-9äöüß])/i;

const BRAND_BOUNDARY_RE_CACHE = new Map<string, RegExp>();
const STRIP_BRANDS_CACHE = new Map<string, string>();
const TOKENIZE_WORDS_CACHE = new Map<string, string[]>();
const CORE_TOKENS_CACHE = new Map<string, string[]>();
const PHRASE_REGEX_CACHE = new Map<string, RegExp>();
const MATCH_SYNONYMS_CACHE = new Map<string, boolean>();
const CANONICAL_BUY_KEY_CACHE = new Map<string, string>();
const RECIPE_OCCASION_CACHE = new Map<string, boolean>();
let _recipeCatalogByTitle: Map<string, RecipeCard> | null = null;
function getRecipeCatalogByTitle(): Map<string, RecipeCard> {
  if (!_recipeCatalogByTitle) {
    _recipeCatalogByTitle = new Map(RECIPE_CATALOG.map((r) => [r.title.trim().toLowerCase(), r]));
  }
  return _recipeCatalogByTitle;
}

function escapeFoodRegex(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripBrandsAndParens(raw: string): string {
  const key = raw || '';
  const cached = STRIP_BRANDS_CACHE.get(key);
  if (cached !== undefined) return cached;

  let out = key.replace(/\(.*?\)/g, ' ');
  for (const brand of detectKnownBrands(out)) {
    let re = BRAND_BOUNDARY_RE_CACHE.get(brand);
    if (!re) {
      re = new RegExp(`\\b${escapeFoodRegex(brand)}\\b`, 'gi');
      if (BRAND_BOUNDARY_RE_CACHE.size >= 1000) BRAND_BOUNDARY_RE_CACHE.clear();
      BRAND_BOUNDARY_RE_CACHE.set(brand, re);
    }
    out = out.replace(re, ' ');
  }
  const res = out.replace(/\s+/g, ' ').trim();
  if (STRIP_BRANDS_CACHE.size >= 4000) STRIP_BRANDS_CACHE.clear();
  STRIP_BRANDS_CACHE.set(key, res);
  return res;
}

function stemGermanFoodToken(tok: string): string {
  if (tok.length <= 3) {
    return tok === 'eier' ? 'ei' : tok;
  }
  if (tok === 'eier') return 'ei';
  if (tok === 'pilze') return 'pilz';
  if (tok === 'linsen') return 'linse';
  if (tok === 'karotten') return 'karotte';
  if (tok === 'möhren') return 'möhre';
  if (tok === 'tomaten') return 'tomate';
  if (tok === 'kartoffeln') return 'kartoffel';
  if (tok === 'zwiebeln') return 'zwiebel';
  if (tok === 'nudeln') return 'nudel';
  if (tok === 'bohnen') return 'bohne';
  if (tok === 'erbsen') return 'erbse';
  if (tok === 'avocados') return 'avocado';
  if (tok === 'beeren') return 'beere';
  if (tok === 'flocken') return 'flocke';
  if (tok === 'scheiben') return 'scheibe';
  if (tok === 'zehen') return 'zehe';
  return tok;
}

function tokenizeFoodWords(text: string): string[] {
  const cached = TOKENIZE_WORDS_CACHE.get(text);
  if (cached !== undefined) return cached;
  const tokens = text
    .toLowerCase()
    .split(/[^a-z0-9äöüß]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  if (TOKENIZE_WORDS_CACHE.size >= 4000) TOKENIZE_WORDS_CACHE.clear();
  TOKENIZE_WORDS_CACHE.set(text, tokens);
  return tokens;
}

function extractCoreFoodTokens(raw: string): string[] {
  const cached = CORE_TOKENS_CACHE.get(raw);
  if (cached !== undefined) return cached;
  const stripped = stripBrandsAndParens(raw).toLowerCase();
  const tokens = tokenizeFoodWords(stripped);
  const res = Array.from(new Set(tokens.filter((t) => !NON_DISCRIMINATIVE_FOOD_WORDS.has(t))));
  if (CORE_TOKENS_CACHE.size >= 4000) CORE_TOKENS_CACHE.clear();
  CORE_TOKENS_CACHE.set(raw, res);
  return res;
}

function isBlockedCompoundFoodMatch(
  tok: string,
  cw: string,
  targetLow: string,
  candLow: string
): boolean {
  if (tok === 'paprika' && /paprikapulver|paprikachips|paprikacreme|paprikalyoner|paprikawurst|edelsüß|rosenscharf/i.test(cw) && !/pulver|chips|creme|lyoner|wurst/i.test(targetLow)) {
    return true;
  }
  if ((tok === 'tomate' || tok === 'tomaten') && /tomatenmark|tomatenketchup|tomatensaft|tomatensuppe|tomatenpüree|tomatensoße|tomatensauce|tomatensalat/i.test(cw) && !/mark|ketchup|saft|suppe|püree|soße|sauce|salat/i.test(targetLow)) {
    return true;
  }
  if ((tok === 'karotte' || tok === 'karotten' || tok === 'möhre' || tok === 'möhren') && /saft|brei|kuchen|chips/i.test(cw) && !/saft|brei|kuchen|chips/i.test(targetLow)) {
    return true;
  }
  if (tok === 'butter' && /erdnussbutter|kakaobutter|kräuterbutter|butterkeks|buttermilch/i.test(cw) && !/erdnuss|kakao|kräuter|keks|milch/i.test(targetLow)) {
    return true;
  }
  if ((tok === 'kartoffel' || tok === 'kartoffeln') && /kartoffelchips|kartoffelbrei|kartoffelsalat|kartoffelpüree|kartoffelmehl|kartoffelstärke|kartoffelsuppe|kartoffelknödel|kartoffelkloß|kartoffelpuffer/i.test(cw) && !/chips|brei|salat|püree|mehl|stärke|suppe|knödel|kloß|puffer/i.test(targetLow)) {
    return true;
  }
  if ((tok === 'apfel' || tok === 'äpfel') && /apfelsaft|apfelschorle|apfelessig|apfelmus|apfelkuchen/i.test(cw) && !/saft|schorle|essig|mus|kuchen/i.test(targetLow)) {
    return true;
  }
  if ((tok === 'spinat' || tok === 'babyspinat' || tok === 'blattspinat') && /rahmspinat|cremespinat/i.test(cw) && !/rahm|creme/i.test(targetLow)) {
    return true;
  }
  if ((tok === 'linse' || tok === 'linsen') && /linsenchips|linsensuppe|linseneintopf|linsenwaffel/i.test(cw) && !/chips|suppe|eintopf|waffel/i.test(targetLow)) {
    return true;
  }
  if ((tok === 'nudeln' || tok === 'nudel' || tok === 'pasta' || tok === 'spaghetti') && /instantnudeln?|reisnudeln?|glasnudeln?|sobanudeln?|udonnudeln?|suppennudeln?|nudelsalat|nudelsuppe|nudelsnack/i.test(cw) && !/instant|reisnudel|glasnudel|soba|udon|suppe|salat|snack/i.test(targetLow)) {
    return true;
  }
  if (tok === 'reis' && /reispapier|reiswaffel|milchreis|reisnudel|reisessig|reisdrink|reismilch|reismehl|reissirup/i.test(cw) && !/papier|waffel|milch|nudel|essig|drink|mehl|sirup/i.test(targetLow)) {
    return true;
  }
  if (tok === 'lauch' && /knoblauch|schnittlauch|bärlauch/i.test(cw) && !/knoblauch|schnittlauch|bärlauch/i.test(targetLow)) {
    return true;
  }
  if ((tok === 'käse' || tok === 'frischkäse') && (
    (/frischkäse/i.test(targetLow) && !/frischkäse/i.test(cw) && /käse/i.test(cw)) ||
    (!/frischkäse/i.test(targetLow) && /frischkäse|käsekuchen|leberkäse|käsespätzle/i.test(cw))
  )) {
    return true;
  }
  if (tok === 'nuss' && /erdnuss/i.test(candLow) && !/erdnuss/i.test(targetLow)) {
    return true;
  }
  if (
    (tok === 'ei' || tok === 'eier' || tok === 'freilandeier' || tok === 'bioeier') &&
    /(?:ferrero|riesen[-\s]?ü[-\s]?ei|ü[-\s]?ei|überraschungs?[-\s]?ei|überraschung|schoko[-\s]?ei|schokoladenei|osterei|schokolade|praline|marzipan|eierlikör|likör|eiernudel|spätzle|eiersalat|eierstich|eierkuchen)/i.test(
      candLow
    ) &&
    !/(?:schoko|überraschung|ferrero|oster|praline|likör|nudel|spätzle|salat|kuchen)/i.test(targetLow)
  ) {
    return true;
  }
  return false;
}

function tokenMatchesCandWords(
  tok: string,
  candWords: string[],
  targetLow: string,
  candLow: string
): boolean {
  const stemTok = stemGermanFoodToken(tok);
  for (const cw of candWords) {
    if (isBlockedCompoundFoodMatch(tok, cw, targetLow, candLow)) {
      continue;
    }
    if (cw === tok || stemGermanFoodToken(cw) === stemTok) {
      return true;
    }
    if (
      tok.length >= 5 &&
      cw.length >= tok.length + 2 &&
      (cw.endsWith(tok) || cw.startsWith(tok))
    ) {
      return true;
    }
  }
  return false;
}

function phraseMatchesCandidate(
  phrase: string,
  candLow: string,
  candWords: string[],
  targetLow = ''
): boolean {
  const cleanPhrase = phrase.toLowerCase().trim();
  if (!cleanPhrase) return false;
  let rx = PHRASE_REGEX_CACHE.get(cleanPhrase);
  if (!rx) {
    rx = new RegExp(`(?:^|[^a-z0-9äöüß])${escapeFoodRegex(cleanPhrase)}(?=$|[^a-z0-9äöüß])`, 'i');
    if (PHRASE_REGEX_CACHE.size >= 4000) PHRASE_REGEX_CACHE.clear();
    PHRASE_REGEX_CACHE.set(cleanPhrase, rx);
  }
  if (rx.test(candLow)) return true;
  if (!cleanPhrase.includes(' ') && cleanPhrase.length >= 4) {
    const cleanStem = stemGermanFoodToken(cleanPhrase);
    return candWords.some((cw) => {
      if (isBlockedCompoundFoodMatch(cleanPhrase, cw, targetLow || cleanPhrase, candLow)) {
        return false;
      }
      return (
        cw === cleanPhrase ||
        stemGermanFoodToken(cw) === cleanStem ||
        (cleanPhrase.length >= 5 && (cw.endsWith(cleanPhrase) || cw.startsWith(cleanPhrase)))
      );
    });
  }
  return false;
}

const GENERIC_VARIANT_TOKENS = new Set([
  'shampoo',
  'spülung',
  'conditioner',
  'duschgel',
  'waschmittel',
  'milch',
  'käse',
  'öl',
  'speiseöl',
  'olivenöl',
  'toilettenpapier',
  'klopapier',
  'küchenrolle',
  'zahnpasta',
  'zahncreme',
  'seife',
  'creme',
  'gel',
  'joghurt',
  'quark',
  'butter',
  'brot',
  'schinken',
  'nudeln',
  'pasta',
  'reis',
  'natur',
  'bio',
  'classic',
  'mild',
  'frisch',
  'fein',
  'original',
  'mittelalt',
  'jung',
  'ungesüßt',
]);

export function matchesPreferredVariant(variant: string, candidateText: string): boolean {
  const varLow = variant.toLowerCase().replace(/\(.*?\)/g, '').trim();
  const candLow = candidateText.toLowerCase();
  if (!varLow || !candLow) return false;
  if (candLow.includes(varLow)) return true;

  const tokens = varLow
    .split(/[\s,/+-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);
  if (tokens.length === 0) return false;

  const specificTokens = tokens.filter((t) => !GENERIC_VARIANT_TOKENS.has(t));
  if (specificTokens.length > 0 && specificTokens.some((t) => candLow.includes(t))) {
    return true;
  }

  const hits = tokens.filter((t) => candLow.includes(t));
  return tokens.length >= 2 && hits.length >= 2;
}

const LONG_LIFE_CONDIMENT_RE =
  /(?:^|[\s(/\-]|(?:bio|asia|wok|chili|soja|kräuter|balsamico|apfel|weißwein|rotwein|reis|oliven|raps|sesam|curry|miso|würz|brüh|knoblauch|grill|steak|bbq)[-\s]?)(?:sriracha|mayo|mayonnaise|currypaste|wasabi|senf|ketchup|sojasauce|sojasoße|chiliöl|misopaste|gochujang|fischsauce|fischsoße|essig|olivenöl|rapsöl|sesamöl|honig|marmelade|konfitüre|gewürz(?:mischung|salz|pulver)?|salz|pfeffer|chilisauce|chilisoße|chili-sauce|sweet chili|teriyaki(?:sauce|soße)?|worcester|tabasco|pesto|würzpaste|sambal|tahini|balsamico|oyster\s*sauce|austernsauce|austernsoße|hoisin(?:sauce|soße)?|gemüsefond|soßenbinder|saucenbinder|speisestärke|aioli|chutney|kapern|kartoffelpüree|kartoffelbrei|püreepulver|soßenpulver|saucenpulver|backmischung|puddingpulver|essiggurken|gewürzgurken|cornichons|silberzwiebeln|preiselbeeren|apfelmus|speisewürze)\b/i;

const PANTRY_MATCH_GENERIC_WORDS = new Set([
  'scharfe',
  'cremige',
  'gelbe',
  'rote',
  'grüne',
  'frische',
  'frischer',
  'frisches',
  'mild',
  'klassik',
  'classic',
  'original',
  'bio',
  'extra',
  'tube',
  'glas',
  'flasche',
  'becher',
  'dose',
  'packung',
]);

export function isLongLifeCondimentItem(item: InventoryItem): boolean {
  if (isShelfStableNonCriticalItem(item)) return true;
  const text = `${item.name} ${item.notes || ''}`.toLowerCase();
  if (LONG_LIFE_CONDIMENT_RE.test(text)) return true;
  if (
    item.category === 'Asia / Spezial' &&
    /(?:sauce|soße|paste|öl|oil|essig|tube|flasche|glas)/i.test(text)
  ) {
    return true;
  }
  return false;
}

function buildPlannedPantryMatcher(mealPlanDays: MealPlanDay[]): (item: InventoryItem) => boolean {
  const plannedChunks: string[] = [];
  const cleanPantryPhrase = (s: string) => s.replace(/\s*\(statt\b[^)]*\)/gi, '').trim();
  for (const day of mealPlanDays) {
    const dayHasDetail =
      (day.slots ?? []).some(
        (s) => (s.usedFromPantry?.length ?? 0) > 0 || (s.ingredientDetails?.length ?? 0) > 0
      ) || (day.usedFromPantry?.length ?? 0) > 0;
    if (!dayHasDetail && day.mealTitle) plannedChunks.push(cleanPantryPhrase(day.mealTitle));
    for (const p of day.usedFromPantry ?? []) plannedChunks.push(cleanPantryPhrase(p));
    for (const slot of day.slots ?? []) {
      const slotHasDetail =
        (slot.usedFromPantry?.length ?? 0) > 0 || (slot.ingredientDetails?.length ?? 0) > 0;
      if (!slotHasDetail && slot.title) plannedChunks.push(cleanPantryPhrase(slot.title));
      for (const p of slot.usedFromPantry ?? []) plannedChunks.push(cleanPantryPhrase(p));
      for (const det of slot.ingredientDetails ?? []) {
        if (det.status === 'vorrat' && det.name) {
          plannedChunks.push(cleanPantryPhrase(det.name));
        } else if (det.status === 'ersetzt' && det.substituteWith) {
          plannedChunks.push(cleanPantryPhrase(det.substituteWith));
        }
      }
    }
  }
  const plannedLower = plannedChunks.join(' ').toLowerCase();
  const plannedWords = tokenizeFoodWords(plannedLower);

  return (item: InventoryItem): boolean => {
    if (!plannedLower) return false;
    const rawName = item.name.trim();
    if (!rawName) return false;
    if (matchesWithSynonyms(rawName, plannedLower)) return true;

    const stripped = stripBrandsAndParens(rawName);
    const coreTokens = stripped
      .toLowerCase()
      .split(/[\s,/+-]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 4 && !PANTRY_MATCH_GENERIC_WORDS.has(t) && !NON_DISCRIMINATIVE_FOOD_WORDS.has(t));
    if (
      coreTokens.length > 0 &&
      coreTokens.some(
        (tok) =>
          tokenMatchesCandWords(tok, plannedWords, stripped.toLowerCase(), plannedLower) ||
          matchesWithSynonyms(tok, plannedLower)
      )
    ) {
      return true;
    }
    return false;
  };
}

export function findScheduledUrgentPantryItems(
  inventory: InventoryItem[],
  mealPlanDays: MealPlanDay[],
  refIso?: string
): InventoryItem[] {
  const matchesPlanned = buildPlannedPantryMatcher(mealPlanDays);
  return inventory.filter((item) => {
    if (item.quantity <= 0) return false;
    if (isLongLifeCondimentItem(item) || isShelfStableNonCriticalItem(item)) return false;
    if (!isItemUrgentOrCriticalFood(item, { includeOpen: true, refIso })) return false;
    return matchesPlanned(item);
  });
}

export function mergeProtectedUrgentPantryIds(params: {
  inventory: InventoryItem[];
  mealPlanDays: MealPlanDay[];
  requestedIds: string[];
  refIso?: string;
  limit?: number;
}): string[] {
  const limit = params.limit ?? 24;
  const scheduled = findScheduledUrgentPantryItems(
    params.inventory,
    params.mealPlanDays,
    params.refIso
  );
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (id: string) => {
    if (!id || seen.has(id) || out.length >= limit) return;
    seen.add(id);
    out.push(id);
  };
  for (const id of params.requestedIds) push(id);
  for (const item of scheduled) push(item.id);
  return out;
}

export function findUnscheduledUrgentPantryItems(
  inventory: InventoryItem[],
  mealPlanDays: MealPlanDay[],
  dismissedIds?: Record<string, boolean>,
  limit = 12,
  refIso?: string
): InventoryItem[] {
  const matchesPlanned = buildPlannedPantryMatcher(mealPlanDays);

  return inventory
    .filter((item) => {
      if (item.quantity <= 0) return false;
      if (dismissedIds?.[item.id]) return false;
      if (isLongLifeCondimentItem(item) || isShelfStableNonCriticalItem(item)) return false;
      if (!isItemUrgentOrCriticalFood(item, { includeOpen: true, refIso })) return false;
      return !matchesPlanned(item);
    })
    .slice(0, limit);
}

export function partitionUnscheduledUrgentPantryItems(
  items: InventoryItem[],
  params?: {
    preferences?: UserPreferences;
    excludedRules?: ExcludedRule[];
    equipment?: Record<string, boolean>;
    todayIso?: string;
  }
): { schedulable: InventoryItem[]; unmatchable: InventoryItem[] } {
  if (items.length === 0) return { schedulable: [], unmatchable: [] };
  const prefs = params?.preferences;
  const rules = (params?.excludedRules ?? []).filter(
    (r) => r.mode !== 'max_per_week' && (!params?.todayIso || isExclusionActiveOn(r, params.todayIso))
  );
  const dislikes = (prefs?.dislikes || '')
    .split(/[,;\n/]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 2);
  const convMode = prefs?.convenienceMode ?? 'busy_only';
  const strictPool = RECIPE_CATALOG.filter((rec) => {
    if (convMode === 'off' && rec.isConvenienceMeal) return false;
    if (prefs?.diet && !recipeMatchesDiet(rec, prefs.diet)) return false;
    if (prefs?.dietaryTags && !recipeMatchesDietaryTags(rec, prefs.dietaryTags)) return false;
    if (params?.equipment && !recipeMatchesEquipment(rec, params.equipment)) return false;
    const text = [rec.title, rec.summary, ...rec.ingredients.map((i) => i.name)];
    if (rules.length > 0 && params?.todayIso && findMatchingExclusions(text, rules, params.todayIso).length > 0) {
      return false;
    }
    if (rules.some((rule) => rec.ingredients.some((ing) => matchesWithSynonyms(rule.itemName, ing.name)))) {
      return false;
    }
    if (
      dislikes.some((term) => matchesDislikeTerm(term, text, rec.ingredients))
    ) {
      return false;
    }
    return true;
  });
  const pool = strictPool.length > 0 ? strictPool : RECIPE_CATALOG;
  const schedulable: InventoryItem[] = [];
  const unmatchable: InventoryItem[] = [];
  for (const item of items) {
    const lowItem = item.name.trim().toLowerCase();
    const matchedSubRule = SUBSTITUTION_RULES.find((rule) => rule.target.test(lowItem));
    const hasMatch = pool.some((rec) =>
      rec.ingredients.some((ing) => {
        if (matchesWithSynonyms(item.name, ing.name)) return true;
        if (matchedSubRule && matchedSubRule.target.test(ing.name)) {
          return true;
        }
        return false;
      })
    );
    if (hasMatch) schedulable.push(item);
    else unmatchable.push(item);
  }
  return { schedulable, unmatchable };
}

export interface ExpiryScheduleConflict {
  itemId: string;
  itemName: string;
  expiresAt: string;
  plannedDateIso: string;
  plannedDayLabel: string;
  plannedDayIndex: number;
  slotId: string;
  slotTitle: string;
  daysAfterExpiry: number;
  suggestedEarlierDayIndex?: number;
  suggestedEarlierDateIso?: string;
  suggestedEarlierSlotId?: string;
}

function getEffectiveItemExpiryIso(item: InventoryItem): string | null {
  const candidates: string[] = [];
  if (item.expiresAt && /^\d{4}-\d{2}-\d{2}/.test(item.expiresAt)) {
    candidates.push(item.expiresAt.slice(0, 10));
  }
  for (const open of item.stock?.openUnits ?? []) {
    if (open.expiresAt && /^\d{4}-\d{2}-\d{2}/.test(open.expiresAt)) {
      candidates.push(open.expiresAt.slice(0, 10));
    }
  }
  if (candidates.length === 0) return null;
  candidates.sort();
  return candidates[0];
}

function slotUsesInventoryItem(slot: PlannedMealSlot, item: InventoryItem): boolean {
  const rawName = item.name.trim();
  if (!rawName) return false;
  const phrases: string[] = [];
  for (const p of slot.usedFromPantry ?? []) {
    phrases.push(p.replace(/\s*\(statt\b[^)]*\)/gi, '').trim());
  }
  for (const det of slot.ingredientDetails ?? []) {
    if (det.status === 'vorrat' && det.name) phrases.push(det.name);
    else if (det.status === 'ersetzt' && det.substituteWith) phrases.push(det.substituteWith);
  }
  if (phrases.length === 0) return false;
  const joined = phrases.join(' ').toLowerCase();
  if (matchesWithSynonyms(rawName, joined)) return true;
  const stripped = stripBrandsAndParens(rawName).toLowerCase();
  const coreTokens = stripped
    .split(/[\s,/+-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4 && !PANTRY_MATCH_GENERIC_WORDS.has(t) && !NON_DISCRIMINATIVE_FOOD_WORDS.has(t));
  if (coreTokens.length > 0) {
    const joinedWords = tokenizeFoodWords(joined);
    return coreTokens.some(
      (tok) => tokenMatchesCandWords(tok, joinedWords, stripped, joined) || matchesWithSynonyms(tok, joined)
    );
  }
  return false;
}

export interface ExpiryConflictOptions {
  closedShopDates?: Set<string>;
  federalState?: string | null;
}

export function slotRequiresShopping(slot: PlannedMealSlot): boolean {
  if (Array.isArray(slot.buyItems) && slot.buyItems.length > 0) return true;
  if (
    Array.isArray(slot.ingredientDetails) &&
    slot.ingredientDetails.some((d) => d.necessary && (d.status === 'fehlt' || d.alreadyInWeekShopping))
  ) {
    return true;
  }
  return (Number(slot.estimatedCostEur) || 0) > 0.01;
}

export function computeClosedShopDatesForPlan(
  days: MealPlanDay[],
  todayIso: string,
  preferences?: Pick<UserPreferences, 'federalState' | 'shoppingSchedule'>,
  calendarDays?: CalendarDayEntry[],
  shoppingSchedule?: ShoppingScheduleConfig
): Set<string> {
  const closedShopDates = new Set<string>();
  if (days.length === 0) return closedShopDates;
  const safeToday = todayIso ? normalizeIsoDate(todayIso) : '';
  const startDateIso = days[0]?.dateIso ? normalizeIsoDate(days[0].dateIso) : safeToday;
  if (!startDateIso) return closedShopDates;

  const calByDate = new Map((calendarDays ?? []).map((c) => [c.dateIso.slice(0, 10), c]));
  const effectiveShopSchedule = shoppingSchedule ?? preferences?.shoppingSchedule;
  const federalState = preferences?.federalState;
  const earliestShopSearchIso =
    safeToday && startDateIso < safeToday ? safeToday : startDateIso;

  let firstOpenShopDateIso = earliestShopSearchIso;
  for (let offset = 0; offset < Math.max(14, days.length + 7); offset += 1) {
    const candIso = addDaysIso(earliestShopSearchIso, offset);
    if (getShopClosedReason(candIso, federalState)) continue;
    const calCand = calByDate.get(candIso);
    if (calCand && (calCand.dayMode === 'away' || calCand.skipStorageConsumption)) continue;
    if (
      effectiveShopSchedule?.mode === 'custom_days' &&
      (effectiveShopSchedule.customTripDates?.length ?? 0) > 0
    ) {
      const validCustom = effectiveShopSchedule.customTripDates!
        .filter((d) => d >= earliestShopSearchIso && !getShopClosedReason(d, federalState))
        .sort();
      if (validCustom[0]) {
        firstOpenShopDateIso = validCustom[0];
        break;
      }
    }
    firstOpenShopDateIso = candIso;
    break;
  }

  for (const d of days) {
    const dIso = d.dateIso ? normalizeIsoDate(d.dateIso) : '';
    if (!dIso) continue;
    if (dIso < firstOpenShopDateIso) {
      closedShopDates.add(dIso);
    }
  }
  return closedShopDates;
}

function isDateClosedForShopping(dateIso: string, options?: ExpiryConflictOptions): boolean {
  if (!options) return false;
  if (options.closedShopDates?.has(dateIso)) return true;
  if (options.federalState !== undefined && getShopClosedReason(dateIso, options.federalState)) {
    return true;
  }
  return false;
}

/**
 * Detects planned meal slots scheduled on a date AFTER a perishable/opened pantry item's
 * effective expiry date (FEFO conflict check). Suggests an earlier day index when available.
 */
export function findExpiryScheduleConflicts(
  inventory: InventoryItem[],
  mealPlanDays: MealPlanDay[],
  todayIso?: string,
  options?: ExpiryConflictOptions
): ExpiryScheduleConflict[] {
  const perishableItems = inventory.filter((item) => {
    if (item.quantity <= 0) return false;
    if (isLongLifeCondimentItem(item) || isShelfStableNonCriticalItem(item)) return false;
    return Boolean(getEffectiveItemExpiryIso(item));
  });
  if (perishableItems.length === 0 || mealPlanDays.length === 0) return [];

  const safeToday = todayIso ? normalizeIsoDate(todayIso) : '';
  const itemUsedInTime = new Set<string>();
  for (const day of mealPlanDays) {
    const dayIso = day.dateIso.slice(0, 10);
    for (const slot of day.slots ?? []) {
      if (slot.isBatchLeftover) continue;
      for (const item of perishableItems) {
        if (itemUsedInTime.has(item.id)) continue;
        const effExpiry = getEffectiveItemExpiryIso(item);
        if (!effExpiry || dayIso > effExpiry) continue;
        if (slotUsesInventoryItem(slot, item)) {
          itemUsedInTime.add(item.id);
        }
      }
    }
  }
  const conflicts: ExpiryScheduleConflict[] = [];
  const seenKey = new Set<string>();

  for (let dayIdx = 0; dayIdx < mealPlanDays.length; dayIdx += 1) {
    const day = mealPlanDays[dayIdx];
    const dayIso = day.dateIso.slice(0, 10);
    for (const slot of day.slots ?? []) {
      if (slot.isBatchLeftover || slot.isReserved) continue;
      for (const item of perishableItems) {
        if (itemUsedInTime.has(item.id)) continue;
        const effExpiry = getEffectiveItemExpiryIso(item);
        if (!effExpiry) continue;
        // Only flag future expiry conflicts where cook date > expiry AND item wasn't already expired before today
        const daysAfter = diffDaysIso(dayIso, effExpiry);
        if (daysAfter === null || daysAfter <= 0) continue;
        if (safeToday && effExpiry < safeToday) continue;
        if (!slotUsesInventoryItem(slot, item)) continue;
        const key = `${item.id}::${dayIso}::${slot.id}`;
        if (seenKey.has(key)) continue;
        seenKey.add(key);

        // Never swap a batch-cook parent meal earlier if the next day depends on it as a Batch-Rest
        const nextDay = mealPlanDays[dayIdx + 1];
        const slotBaseTitle = slot.title.replace(/\s*\(batch-rest[^)]*\)/gi, '').trim().toLowerCase();
        const hasDependentLeftover = Boolean(
          nextDay?.slots?.some(
            (s) =>
              s.isBatchLeftover &&
              s.title.replace(/\s*\(batch-rest[^)]*\)/gi, '').trim().toLowerCase() === slotBaseTitle
          )
        );

        // Find the earliest compatible non-locked slot on a day <= effExpiry
        let suggestedEarlierDayIndex: number | undefined;
        let suggestedEarlierDateIso: string | undefined;
        let suggestedEarlierSlotId: string | undefined;
        if (!hasDependentLeftover) {
          const needsShopping = slotRequiresShopping(slot);
          for (let earlierIdx = 0; earlierIdx < dayIdx; earlierIdx += 1) {
            const earlierDay = mealPlanDays[earlierIdx];
            const earlierIso = earlierDay.dateIso.slice(0, 10);
            if (safeToday && earlierIso < safeToday) continue;
            if (earlierIso > effExpiry) break;
            if (needsShopping && isDateClosedForShopping(earlierIso, options)) continue;
            if (!earlierDay.slots || earlierDay.slots.length === 0) continue;
            const earlierNextDay = mealPlanDays[earlierIdx + 1];
            const compatSlot = earlierDay.slots.find((s) => {
              if (s.slotType !== slot.slotType || s.isBatchLeftover) return false;
              if (s.consumptionStatus === 'eaten' || s.consumptionStatus === 'skipped') return false;
              if (slotUsesInventoryItem(s, item)) return false;
              const candBase = s.title.replace(/\s*\(batch-rest[^)]*\)/gi, '').trim().toLowerCase();
              const candHasLeftover = Boolean(
                earlierNextDay?.slots?.some(
                  (ls) =>
                    ls.isBatchLeftover &&
                    ls.title.replace(/\s*\(batch-rest[^)]*\)/gi, '').trim().toLowerCase() === candBase
                )
              );
              return !candHasLeftover;
            });
            if (compatSlot) {
              suggestedEarlierDayIndex = earlierIdx;
              suggestedEarlierDateIso = earlierDay.dateIso;
              suggestedEarlierSlotId = compatSlot.id;
              break;
            }
          }
        }

        conflicts.push({
          itemId: item.id,
          itemName: item.name,
          expiresAt: effExpiry,
          plannedDateIso: dayIso,
          plannedDayLabel: day.day || dayIso,
          plannedDayIndex: dayIdx,
          slotId: slot.id,
          slotTitle: slot.title,
          daysAfterExpiry: daysAfter,
          suggestedEarlierDayIndex,
          suggestedEarlierDateIso,
          suggestedEarlierSlotId,
        });
      }
    }
  }
  return conflicts;
}

/**
 * Deduplicates expiry conflicts to one actionable entry per unique inventory item
 * (preferring entries with an automatic earlier swap suggestion, then earliest planned date).
 */
export function dedupeExpiryScheduleConflicts(
  conflicts: ExpiryScheduleConflict[]
): ExpiryScheduleConflict[] {
  const byItem = new Map<string, ExpiryScheduleConflict>();
  for (const c of conflicts) {
    const existing = byItem.get(c.itemId);
    if (!existing) {
      byItem.set(c.itemId, c);
      continue;
    }
    const existingFixable = Boolean(existing.suggestedEarlierSlotId);
    const nextFixable = Boolean(c.suggestedEarlierSlotId);
    if (!existingFixable && nextFixable) {
      byItem.set(c.itemId, c);
    } else if (existingFixable === nextFixable && c.plannedDateIso < existing.plannedDateIso) {
      byItem.set(c.itemId, c);
    }
  }
  return Array.from(byItem.values()).sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));
}

/**
 * FEFO post-pass: automatically swaps conflicting meal slots earlier onto a day on or before
 * the perishable ingredient's expiry date when a compatible earlier slot exists.
 */
export function autoResolveExpiryConflictsOnPlan(
  days: MealPlanDay[],
  inventory: InventoryItem[],
  todayIso: string,
  options?: ExpiryConflictOptions
): MealPlanDay[] {
  let nextDays: MealPlanDay[] = days.map((d) => ({
    ...d,
    slots: d.slots ? d.slots.map((s) => ({ ...s })) : undefined,
  }));
  const maxPasses = 12;
  const normalizeTitle = (t: string) =>
    t.replace(/\s*\(batch-rest[^)]*\)/gi, '').trim().toLowerCase();

  const safeToday = todayIso ? normalizeIsoDate(todayIso) : '';
  const scoreConflicts = (list: ExpiryScheduleConflict[]) =>
    list.reduce((sum, c) => sum + c.daysAfterExpiry, 0);

  const tryPass = (allowAdjacentRepeat: boolean, allowCrossWeek: boolean): boolean => {
    const conflicts = findExpiryScheduleConflicts(inventory, nextDays, todayIso, options);
    const beforeScore = scoreConflicts(conflicts);
    const candidates = conflicts.filter(
      (c) =>
        c.suggestedEarlierDayIndex !== undefined &&
        c.suggestedEarlierSlotId !== undefined &&
        c.suggestedEarlierDayIndex < c.plannedDayIndex
    );
    if (candidates.length === 0) return false;

    for (const fixable of candidates) {
      const srcDayIdx = fixable.plannedDayIndex;
      const srcDay = nextDays[srcDayIdx];
      if (!srcDay?.slots) continue;
      const srcSlotIdx = srcDay.slots.findIndex((s) => s.id === fixable.slotId);
      if (srcSlotIdx < 0) continue;
      const srcSlotOrig = srcDay.slots[srcSlotIdx]!;
      if (srcSlotOrig.consumptionStatus === 'eaten' || srcSlotOrig.consumptionStatus === 'skipped') {
        continue;
      }
      const srcNeedsShopping = slotRequiresShopping(srcSlotOrig);

      // Try all compatible earlier non-past slots <= expiresAt
      for (let dstDayIdx = 0; dstDayIdx < srcDayIdx; dstDayIdx += 1) {
        const dstDay = nextDays[dstDayIdx];
        if (!dstDay?.slots) continue;
        const dstIso = dstDay.dateIso.slice(0, 10);
        if (safeToday && dstIso < safeToday) continue;
        if (dstIso > fixable.expiresAt) break;
        if (srcNeedsShopping && isDateClosedForShopping(dstIso, options)) continue;
        if (!allowCrossWeek && Math.floor(srcDayIdx / 7) !== Math.floor(dstDayIdx / 7)) continue;
        const dstNextDay = nextDays[dstDayIdx + 1];

        for (let dstSlotIdx = 0; dstSlotIdx < dstDay.slots.length; dstSlotIdx += 1) {
          const dstSlotOrig = dstDay.slots[dstSlotIdx]!;
          if (dstSlotOrig.slotType !== srcSlotOrig.slotType || dstSlotOrig.isBatchLeftover) continue;
          if (dstSlotOrig.consumptionStatus === 'eaten' || dstSlotOrig.consumptionStatus === 'skipped') {
            continue;
          }
          const candBase = normalizeTitle(dstSlotOrig.title);
          const candHasLeftover = Boolean(
            dstNextDay?.slots?.some(
              (ls) => ls.isBatchLeftover && normalizeTitle(ls.title) === candBase
            )
          );
          if (candHasLeftover) continue;

          const candidateDays: MealPlanDay[] = nextDays.map((d) => ({
            ...d,
            slots: d.slots ? d.slots.map((s) => ({ ...s })) : undefined,
          }));
          const candSrcDay = candidateDays[srcDayIdx]!;
          const candDstDay = candidateDays[dstDayIdx]!;
          const srcSlot = candSrcDay.slots![srcSlotIdx]!;
          const dstSlot = candDstDay.slots![dstSlotIdx]!;

          const wouldRepeatNearby = (dayIdx: number, movedTitle: string, skipDayIdx: number, skipSlotIdx: number) => {
            const normMoved = normalizeTitle(movedTitle);
            if (!normMoved) return false;
            const checkDays = allowAdjacentRepeat ? [dayIdx] : [dayIdx - 1, dayIdx, dayIdx + 1];
            for (const neighbor of checkDays) {
              const nd = candidateDays[neighbor];
              if (!nd?.slots) continue;
              for (let si = 0; si < nd.slots.length; si += 1) {
                if (neighbor === dayIdx && si === skipSlotIdx) continue;
                if (neighbor === skipDayIdx) continue;
                if (normalizeTitle(nd.slots[si]!.title) === normMoved) return true;
              }
            }
            return false;
          };
          if (
            wouldRepeatNearby(dstDayIdx, srcSlot.title, srcDayIdx, dstSlotIdx) ||
            wouldRepeatNearby(srcDayIdx, dstSlot.title, dstDayIdx, srcSlotIdx)
          ) {
            continue;
          }

          candSrcDay.slots![srcSlotIdx] = {
            ...dstSlot,
            id: srcSlot.id,
            slotId: srcSlot.slotId,
            slotType: srcSlot.slotType,
            label: srcSlot.label,
            time: srcSlot.time,
            iconKey: srcSlot.iconKey,
          };
          candDstDay.slots![dstSlotIdx] = {
            ...srcSlot,
            id: dstSlot.id,
            slotId: dstSlot.slotId,
            slotType: dstSlot.slotType,
            label: dstSlot.label,
            time: dstSlot.time,
            iconKey: dstSlot.iconKey,
          };
          candidateDays[srcDayIdx] = recomputeDayFromSlots(candSrcDay);
          candidateDays[dstDayIdx] = recomputeDayFromSlots(candDstDay);

          const nextConflicts = findExpiryScheduleConflicts(inventory, candidateDays, todayIso, options);
          const nextScore = scoreConflicts(nextConflicts);
          if (nextConflicts.length < conflicts.length || (nextConflicts.length === conflicts.length && nextScore < beforeScore)) {
            nextDays = candidateDays;
            return true;
          }
        }
      }
    }
    return false;
  };

  for (let pass = 0; pass < maxPasses; pass += 1) {
    if (!tryPass(false, false)) {
      if (!tryPass(true, false)) {
        if (!tryPass(false, true)) {
          if (!tryPass(true, true)) break;
        }
      }
    }
  }
  return nextDays;
}

export function matchesWithSynonyms(targetName: string, candidateText: string): boolean {
  const key = `${targetName || ''}\u0000${candidateText || ''}`;
  const cached = MATCH_SYNONYMS_CACHE.get(key);
  if (cached !== undefined) return cached;

  const res = computeMatchesWithSynonyms(targetName, candidateText);
  if (MATCH_SYNONYMS_CACHE.size >= 100000) MATCH_SYNONYMS_CACHE.clear();
  MATCH_SYNONYMS_CACHE.set(key, res);
  return res;
}

type CulinaryDomain = 'dairy' | 'rice' | 'tomato' | 'oil' | 'greens' | 'allium' | 'protein';

interface CulinaryExclusionProfile {
  dairy: Set<string>;
  rice: Set<string>;
  tomato: Set<string>;
  oil: Set<string>;
  greens: Set<string>;
  allium: Set<string>;
  protein: Set<string>;
}

const CULINARY_GROUP_CACHE = new Map<string, CulinaryExclusionProfile>();

function getCulinaryExclusionGroups(text: string): CulinaryExclusionProfile {
  let norm = (text || '').toLowerCase().trim();
  const cached = CULINARY_GROUP_CACHE.get(norm);
  if (cached) return cached;
  const rawKey = norm;
  const profile: CulinaryExclusionProfile = {
    dairy: new Set<string>(),
    rice: new Set<string>(),
    tomato: new Set<string>(),
    oil: new Set<string>(),
    greens: new Set<string>(),
    allium: new Set<string>(),
    protein: new Set<string>(),
  };
  if (!norm) return profile;

  // 1) Dairy / cheeses / milks / fats (compound-first stripping prevents sub-token false positives)
  if (/\b(?:kokosmilch|kokosnuss[-\s]?milch)\b/i.test(norm)) {
    profile.dairy.add('coconut_milk');
    norm = norm.replace(/\b(?:kokosmilch|kokosnuss[-\s]?milch)\b/gi, ' ');
  }
  if (/\b(?:buttermilch|kondensmilch)\b/i.test(norm)) {
    profile.dairy.add('buttermilk');
    norm = norm.replace(/\b(?:buttermilch|kondensmilch)\b/gi, ' ');
  }
  if (/\bbutterkäse\b/i.test(norm)) {
    profile.dairy.add('cheese_sliced');
    norm = norm.replace(/\bbutterkäse\b/gi, ' ');
  }
  // Strip nut butters and chocolate milk before milk/butter checks
  norm = norm.replace(/\b(?:erdnussbutter|erdnussmus|mandelbutter|kakaobutter|sheabutter|schoko[-\s]?milch|schokoladenmilch)\b/gi, ' ');

  if (/\b(?:körniger?\s+frischkäse|hüttenkäse)\b/i.test(norm)) {
    profile.dairy.add('cheese_cottage');
    norm = norm.replace(/\b(?:körniger?\s+frischkäse|hüttenkäse)\b/gi, ' ');
  }
  if (/\b(?:ziegenfrischkäse|ziegenkäse|ziegenrolle)\b/i.test(norm)) {
    profile.dairy.add('cheese_goat');
    norm = norm.replace(/\b(?:ziegenfrischkäse|ziegenkäse|ziegenrolle)\b/gi, ' ');
  }
  if (/\bmascarpone\b/i.test(norm)) {
    profile.dairy.add('cheese_mascarpone');
    norm = norm.replace(/\bmascarpone\b/gi, ' ');
  }
  if (/\b(?:frischkäsezubereitung|frischkäse|ricotta)\b/i.test(norm)) {
    profile.dairy.add('cheese_fresh');
    norm = norm.replace(/\b(?:frischkäsezubereitung|frischkäse|ricotta)\b/gi, ' ');
  }
  if (/\b(?:parmesan|grana\s*padano|pecorino|hartkäse)\b/i.test(norm)) {
    profile.dairy.add('cheese_parmesan');
  }
  if (/\b(?:mozzarella|burrata)\b/i.test(norm)) {
    profile.dairy.add('cheese_mozzarella');
  }
  if (/\b(?:feta|hirtenkäse|schafskäse)\b/i.test(norm)) {
    profile.dairy.add('cheese_feta');
  }
  if (/\bhalloumi\b/i.test(norm)) {
    profile.dairy.add('cheese_halloumi');
  }
  if (/\b(?:camembert|brie|gorgonzola|weichkäse)\b/i.test(norm)) {
    profile.dairy.add('cheese_soft');
  }
  if (/\b(?:gouda|emmentaler|bergkäse|cheddar|edamer|tilsiter|schnittkäse|raclette|gratinkäse|reibekäse|streukäse)\b/i.test(norm)) {
    profile.dairy.add('cheese_sliced');
  }
  if (/\b(?:speisequark|quark|skyr)\b/i.test(norm)) {
    profile.dairy.add('cheese_quark');
  }
  if (/\b(?:cr[eè]me\s*fra[iî]che|creme\s*fraiche|schmand|saure\s+sahne|sauerrahm)\b/i.test(norm)) {
    profile.dairy.add('cultured_cream');
    norm = norm.replace(/\b(?:cr[eè]me\s*fra[iî]che|creme\s*fraiche|schmand|saure\s+sahne|sauerrahm)\b/gi, ' ');
  }
  if (/\b(?:schlagsahne|kochsahne|hafersahne|sojasahne|rama\s*cremefine|cremefine|sahne)\b/i.test(norm)) {
    profile.dairy.add('cream');
  }
  if (/\b(?:naturjoghurt|griechischer?\s+joghurt|joghurt)\b/i.test(norm)) {
    profile.dairy.add('yogurt');
  }
  if (/\b(?:butter|kräuterbutter|margarine)\b/i.test(norm)) {
    profile.dairy.add('butter');
  }

  // 2) Rice subfamilies vs rice derivatives
  if (/\b(?:sushi[-\s]?reis|milchreis|klebreis)\b/i.test(norm)) {
    profile.rice.add('sushi');
    norm = norm.replace(/\b(?:sushi[-\s]?reis|milchreis|klebreis)\b/gi, ' ');
  }
  if (/\b(?:risottoreis|risotto[-\s]?reis|arborio|carnaroli)\b/i.test(norm)) {
    profile.rice.add('risotto');
    norm = norm.replace(/\b(?:risottoreis|risotto[-\s]?reis|arborio|carnaroli)\b/gi, ' ');
  }
  if (/\b(?:reispapier|reiswaffel|reisnudel|reisessig|reisdrink|reismilch|reismehl|reissirup)\b/i.test(norm)) {
    profile.rice.add('derivative');
    norm = norm.replace(/\b(?:reispapier|reiswaffel|reisnudel|reisessig|reisdrink|reismilch|reismehl|reissirup)\b/gi, ' ');
  }
  if (/\b(?:jasminreis|basmati(?:reis)?|vollkornreis|langkornreis|naturreis|nasi[-\s]?reis|parboiled\s*reis|reis)\b/i.test(norm)) {
    profile.rice.add('long');
  }

  if (
    /\b(?:vollmilch|fettarme\s+milch|h-milch|laktosefreie\s+milch|kuhmilch|hafermilch|haferdrink|sojamilch|sojadrink|mandelmilch|mandeldrink|milch)\b/i.test(
      norm
    )
  ) {
    profile.dairy.add('milk');
  }

  // 3) Tomato products
  if (/\b(?:tomatenketchup|ketchup)\b/i.test(norm)) {
    profile.tomato.add('ketchup');
    norm = norm.replace(/\b(?:tomatenketchup|ketchup)\b/gi, ' ');
  }
  if (/\btomatenmark\b/i.test(norm)) {
    profile.tomato.add('paste');
    norm = norm.replace(/\btomatenmark\b/gi, ' ');
  }
  if (/\bgetrocknete\s+tomaten?\b/i.test(norm)) {
    profile.tomato.add('dried');
    norm = norm.replace(/\bgetrocknete\s+tomaten?\b/gi, ' ');
  }
  if (
    /\b(?:passierte\s+tomaten|passata|dosentomaten|stückige\s+tomaten|geschälte\s+tomaten|gehackte\s+tomaten|tomatensauce|tomatensoße|tomatenpüree)\b/i.test(
      norm
    )
  ) {
    profile.tomato.add('sauce');
    norm = norm.replace(
      /\b(?:passierte\s+tomaten|passata|dosentomaten|stückige\s+tomaten|geschälte\s+tomaten|gehackte\s+tomaten|tomatensauce|tomatensoße|tomatenpüree)\b/gi,
      ' '
    );
  }
  if (
    /\b(?:cherrytomaten?|cocktailtomaten?|rispentomaten?|strauchtomaten?|romatomaten?|fleischtomaten?|tomaten?)\b/i.test(
      norm
    )
  ) {
    profile.tomato.add('fresh');
  }

  // 4) Oils
  if (/\b(?:sesamöl|chiliöl|trüffelöl|kokosöl|walnussöl|kürbiskernöl|leinöl)\b/i.test(norm)) {
    profile.oil.add('finishing');
  }
  if (/\b(?:olivenöl|rapsöl|sonnenblumenöl|speiseöl|pflanzenöl|bratöl)\b/i.test(norm)) {
    profile.oil.add('cooking');
  }

  // 5) Greens
  if (/\b(?:babyspinat|blattspinat|spinat)\b/i.test(norm)) {
    profile.greens.add('spinach');
  }
  if (/\b(?:romana|salatherz|römersalat|rucola|feldsalat|eisberg|eisbergsalat|blattsalat|kopfsalat)\b/i.test(norm)) {
    profile.greens.add('lettuce');
  }

  // 6) Alliums (garlic vs onions/spring onions/leeks)
  if (/\bknoblauch(?:zehen?)?\b/i.test(norm)) {
    profile.allium.add('garlic');
  }
  if (/\b(?:frühlingszwiebel(?:n)?|lauchzwiebel(?:n)?|schalotte(?:n)?|zwiebel(?:n)?|\blauch\b|\bporree\b)\b/i.test(norm)) {
    profile.allium.add('onion');
  }

  // 7) Proteins
  if (/\b(?:lachs|lachsfilet|räucherlachs)\b/i.test(norm)) profile.protein.add('salmon');
  if (/\bthunfisch\b/i.test(norm)) profile.protein.add('tuna');
  if (/\b(?:hähnchen|hühnchen|hühner|pute|putenbrust|hähnchenbrust|hähnchenschenkel)\b/i.test(norm)) {
    profile.protein.add('poultry');
  }
  if (/\b(?:gourmetschinken|kochschinken|rohschinken|prosciutto|serrano|schinken|bacon|frühstücksspeck|schinkenwürfel|speck)\b/i.test(norm)) {
    profile.protein.add('cured_pork');
  }
  if (/\bhackfleisch\b/i.test(norm)) profile.protein.add('minced');
  if (/\b(?:räuchertofu|seidentofu|tofu)\b/i.test(norm)) profile.protein.add('tofu');

  if (CULINARY_GROUP_CACHE.size >= 8000) CULINARY_GROUP_CACHE.clear();
  CULINARY_GROUP_CACHE.set(rawKey, profile);
  return profile;
}

const CULINARY_DOMAINS: CulinaryDomain[] = ['dairy', 'rice', 'tomato', 'oil', 'greens', 'allium', 'protein'];

function haveMutuallyExclusiveFoodGroup(textA: string, textB: string): boolean {
  const a = getCulinaryExclusionGroups(textA);
  const b = getCulinaryExclusionGroups(textB);
  for (const domain of CULINARY_DOMAINS) {
    const setA = a[domain];
    const setB = b[domain];
    if (setA.size > 0 && setB.size > 0) {
      let overlaps = false;
      for (const tag of setA) {
        if (setB.has(tag)) {
          overlaps = true;
          break;
        }
      }
      if (!overlaps) return true;
    }
  }
  return false;
}

function matchesDislikeTerm(
  rawTerm: string,
  textParts: string[],
  ingredients: Array<{ name: string }>
): boolean {
  const term = (rawTerm || '').trim().toLowerCase();
  if (term.length < 2) return false;
  if (ingredients.some((ing) => matchesWithSynonyms(term, ing.name))) {
    return true;
  }
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const boundaryRe = new RegExp(`(?:^|[^a-z0-9äöüß])${escaped}(?=$|[^a-z0-9äöüß])`, 'i');
  const isOliveTerm = term === 'oliven' || term === 'olive';
  return textParts.some((raw) => {
    const cleaned = isOliveTerm ? raw.replace(/olivenöl|olive\s*oil/gi, ' ') : raw;
    return boundaryRe.test(cleaned) || (!isOliveTerm && term.length >= 5 && cleaned.toLowerCase().includes(term));
  });
}

function computeMatchesWithSynonyms(targetName: string, candidateText: string): boolean {
  const ingLow = (targetName || '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const candLow = (candidateText || '').toLowerCase().trim();
  if (!ingLow || !candLow) return false;

  // Symmetric culinary boundary check across dairy/cheeses, creams, milks, oils, rice, tomatoes, greens, alliums, and proteins
  if (haveMutuallyExclusiveFoodGroup(ingLow, candLow)) {
    return false;
  }

  // Generic "Käse" (e.g. user ban/search) matches every real cheese subfamily without cross-matching non-cheese items
  if (/^käse$/i.test(ingLow) && !/käsekuchen|leberkäse|käsespätzle/i.test(candLow)) {
    const candProfile = getCulinaryExclusionGroups(candLow);
    for (const tag of candProfile.dairy) {
      if (tag.startsWith('cheese_')) return true;
    }
  }

  // Keep table olives distinct from olive oil (e.g. dislike "Oliven" must not ban recipes cooked with "Olivenöl")
  const candWithoutOliveOil = candLow.replace(/olivenöl|olive\s*oil/gi, ' ');
  const ingWithoutOliveOil = ingLow.replace(/olivenöl|olive\s*oil/gi, ' ');
  if (
    (/\boliven?\b/i.test(ingWithoutOliveOil) &&
      !/\boliven?\b/i.test(candWithoutOliveOil) &&
      /olivenöl|olive\s*oil/i.test(candLow)) ||
    (/\boliven?\b/i.test(candWithoutOliveOil) &&
      !/\boliven?\b/i.test(ingWithoutOliveOil) &&
      /olivenöl|olive\s*oil/i.test(ingLow))
  ) {
    return false;
  }

  // Keep scallions (Frühlingszwiebel / Lauchzwiebel) distinct from regular onions in direct pantry matches so Zwiebeln shows as a substitute ("ersetzt")
  if (
    /\b(?:frühlingszwiebel|lauchzwiebel)/i.test(ingLow) &&
    !/frühlingszwiebel|lauchzwiebel/i.test(candLow)
  ) {
    return false;
  }

  // Prevent raw ingredients from matching ready-meals, instant cups, chips, spreads, or sweets
  if (!PREPARED_CONVENIENCE_FOOD_RE.test(ingLow) && PREPARED_CONVENIENCE_FOOD_RE.test(candLow)) {
    return false;
  }

  // Block confectionery/surprise/novelty eggs (e.g. "FERRERO Riesen-Ü-Ei") and processed egg products from matching real eggs
  if (
    /\b(?:freilandeier|bio[-\s]?eier|bodenhaltung[-\s]?eier|eier|ei)\b/i.test(ingLow) &&
    !/(?:schoko|überraschung|ferrero|oster|praline|likör|nudel|spätzle|salat|kuchen)/i.test(ingLow) &&
    /(?:ferrero|riesen[-\s]?ü[-\s]?ei|ü[-\s]?ei|überraschungs?[-\s]?ei|überraschung|schoko[-\s]?ei|schokoladenei|osterei|schokolade|praline|marzipan|eierlikör|likör|eiernudel|spätzle|eiersalat|eierstich|eierkuchen|\bkinder\b.*\b(?:ei|riegel|schokolade|bueno|maxi|pingui)\b)/i.test(
      candLow
    )
  ) {
    return false;
  }

  // Guard Italian pasta vs Asian/instant noodles AND keep giant stuffing shells (Conchiglioni) separate from Spaghetti/Penne
  if (
    /\b(?:spaghetti|pasta|penne|fusilli|tagliatelle|rigatoni|conchiglioni|farfalle|makkaroni|orecchiette)\b/i.test(ingLow) &&
    !/(?:asia|udon|ramen|reisnudel|glasnudel|instant)/i.test(ingLow) &&
    /(?:instant[-\s]?nudel|instantnudel|ramen|ramyun|buldak|yum\s*yum|nissin|cup\s*noodles|reisnudel|glasnudel|sobanudel|udon)/i.test(candLow)
  ) {
    return false;
  }
  if (
    /\b(?:spaghetti|penne|fusilli|tagliatelle|rigatoni|farfalle)\b/i.test(ingLow) &&
    !/conchiglioni/i.test(ingLow) &&
    /conchiglioni/i.test(candLow)
  ) {
    return false;
  }

  // Prevent whole rice and pasta from crossing even if one side omits specific variety modifiers
  if (
    /\b(?:spaghetti|pasta|penne|fusilli|tagliatelle|nudeln|kartoffel|kartoffeln|couscous|bulgur)\b/i.test(ingLow) &&
    !/\breis\b/i.test(ingLow) &&
    /\b(?:jasminreis|basmati|vollkornreis|langkornreis|naturreis|reis)\b/i.test(candLow)
  ) {
    return false;
  }

  // Guard compound salads (e.g. Kartoffelsalat vs Kartoffeln, Thunfischsalat vs Thunfisch)
  if (!/\bsalat\b/i.test(ingLow) && /\b[a-zäöüß]+salat\b/i.test(candLow)) {
    return false;
  }

  // Guard tomato form conflicts (Passata != Tomatenmark != Ketchup != fresh tomatoes)
  if (/tomatenmark/i.test(ingLow) && !/tomatenmark/i.test(candLow)) {
    return false;
  }
  if (/tomatenketchup|\bketchup\b/i.test(ingLow) && !/ketchup/i.test(candLow)) {
    return false;
  }
  if (/passierte\s+tomaten|passata/i.test(ingLow) && !/passierte\s+tomaten|passata/i.test(candLow)) {
    return false;
  }
  if (/\brote\s+bete\b/i.test(ingLow) && !/\brote\s+bete\b|\bbete\b/i.test(candLow)) {
    return false;
  }
  // Prevent "crème fraîche" / "creme fraiche" from matching bare "creme" products (e.g. Nuss-Nougat-Creme, Handcreme, Eiscreme)
  if (
    /\b(?:cr[eè]me\s*fra[iî]che|creme\s*fraiche|schmand|saure\s+sahne|sauerrahm)\b/i.test(ingLow) &&
    !/\b(?:cr[eè]me\s*fra[iî]che|creme\s*fraiche|schmand|saure\s+sahne|sauerrahm)\b/i.test(candLow)
  ) {
    return false;
  }

  // Strip processed forms out of candidate text when target asks for the fresh ingredient
  // (e.g., "Kania Tomaten Ketchup Classic" must not match "Tomaten", without breaking long recipe haystacks)
  let effCandLow = candLow;
  if (
    !/ketchup|mark|saft|suppe|püree|passata|passierte|soße|sauce|pesto|chutney|getrocknet/i.test(ingLow)
  ) {
    effCandLow = effCandLow
      .replace(/\btomaten?[-\s]*(?:ketchup|mark|püree|saft|suppe|soße|sauce|chutney|salat)\b/gi, ' ')
      .replace(/\b(?:passierte|gehackte|geschälte|stückige|getrocknete?)\s+tomaten?\b/gi, ' ')
      .replace(/\bketchup\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (!/chips|brei|salat|püree|mehl|stärke|suppe|knödel|kloß|puffer/i.test(ingLow)) {
    effCandLow = effCandLow
      .replace(/\bkartoffel[-\s]*(?:chips|brei|salat|püree|mehl|stärke|suppe|knödel|kloß|puffer)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (!/pulver|chips|creme|lyoner|wurst|edelsüß|rosenscharf/i.test(ingLow)) {
    effCandLow = effCandLow
      .replace(/\bpaprika[-\s]*(?:pulver|chips|creme|lyoner|wurst|edelsüß|rosenscharf)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (!effCandLow) return false;

  const candWords = tokenizeFoodWords(effCandLow);
  const candCore = extractCoreFoodTokens(effCandLow);

  // Full cleaned phrase match (word-bounded)
  const ingCleanNoBrand = stripBrandsAndParens(ingLow).toLowerCase();
  if (ingCleanNoBrand.length >= 3 && phraseMatchesCandidate(ingCleanNoBrand, effCandLow, candWords, ingLow)) {
    return true;
  }
  const candCleanNoBrand = stripBrandsAndParens(effCandLow).toLowerCase();
  if (
    candCleanNoBrand.length >= 4 &&
    candCore.length > 0 &&
    !(
      /ketchup|tomatenmark|tomatenpüree|passata|tomatensoße|tomatensauce/i.test(ingLow) &&
      !/ketchup|mark|püree|passata|soße|sauce/i.test(candCleanNoBrand)
    ) &&
    phraseMatchesCandidate(candCleanNoBrand, ingLow, tokenizeFoodWords(ingLow), ingLow)
  ) {
    return true;
  }

  // Check explicit synonym groups with word boundaries
  for (const [rx, variants] of INGREDIENT_SYNONYM_GROUPS) {
    if (rx.test(ingLow)) {
      if (variants.some((v) => phraseMatchesCandidate(v, effCandLow, candWords, ingLow))) {
        return true;
      }
    }
  }

  // Core food nouns (brand-stripped, color/packaging/modifier-stripped)
  const coreTokens = extractCoreFoodTokens(targetName);
  if (coreTokens.length === 0) {
    const rawTokens = tokenizeFoodWords(ingLow).filter((t) => !NON_DISCRIMINATIVE_FOOD_WORDS.has(t));
    return rawTokens.some((tok) => candWords.includes(tok));
  }

  // If ingredient has >=2 substantive food words (e.g. "Spitzpaprika Frischkäse"), avoid spurious single-word collisions
  // unless only 1 primary noun remains (e.g. "Rote Linsen" -> ["linsen"], "Spitzpaprika rot" -> ["spitzpaprika"], "Alnatura Erdnussbutter" -> ["erdnussbutter"])
  return coreTokens.some((tok) => {
    if (tok === 'paprika' && /paprikapulver|paprikachips|edelsüß|rosenscharf/i.test(effCandLow) && !/pulver|chips/i.test(ingLow)) {
      return false;
    }
    return tokenMatchesCandWords(tok, candWords, ingLow, effCandLow);
  });
}

export function rankAllOfferCandidatesForIngredient(
  ingredientName: string,
  offers: WeeklyOffer[],
  storePlaces: Record<string, StorePlaceMeta> | undefined,
  selectedStores: string[],
  todayIso: string,
  staleAfterDays = 7
): OfferRankResult[] {
  const ingLow = (ingredientName || '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .trim();
  const coreTokens = extractCoreFoodTokens(ingredientName);
  if (!ingLow || coreTokens.length === 0) return [];

  const targetBrands = detectKnownBrands(ingredientName).map((b) => b.toLowerCase());
  const candidates: OfferRankResult[] = [];
  const ingIsSweetOrSnack =
    /(?:schoko|keks|riegel|chip|praline|bonbon|gummi|kuchen|torte|dessert|pudding|müsli|cornflake|sirup|honig|marmelade|nutella|saft|cola|limo|tee|kaffee|kakao|snack)/i.test(
      ingLow
    );
  for (const offer of offers) {
    if (offer.offerCategory !== 'Kochen' && offer.offerCategory !== 'Snacks & Getränke') continue;
    if (
      !ingIsSweetOrSnack &&
      offer.offerCategory === 'Snacks & Getränke' &&
      /(?:ferrero|riesen[-\s]?ü[-\s]?ei|ü[-\s]?ei|überraschungs?[-\s]?ei|schokolade|praline|marzipan|haribo|milka|ritter\s*sport|snickers|mars|twix|bounty|hanuta|duplo|knoppers|giotto|raffaello|rocher|fruchtgummi|gummibärchen|kaugummi|chips|flips)/i.test(
        offer.product
      )
    ) {
      continue;
    }
    if (selectedStores.length > 0 && !selectedStores.some((s) => storeMatches(offer.store, s))) {
      continue;
    }
    if (!matchesWithSynonyms(ingredientName, offer.product)) continue;

    const prodLow = offer.product.toLowerCase();
    const prodWords = tokenizeFoodWords(prodLow);
    const place = getStorePlaceMeta(offer.store, storePlaces);
    const staleOffer = isOfferStale(offer, todayIso, staleAfterDays);
    const discountPct =
      offer.originalPrice && offer.originalPrice > offer.price
        ? Math.round(((offer.originalPrice - offer.price) / offer.originalPrice) * 100)
        : 0;

    let score = 20;
    // Specificity bonus: direct core-token / brand match scores above loose synonym
    const directCoreHits = coreTokens.filter((tok) => tokenMatchesCandWords(tok, prodWords, ingLow, prodLow)).length;
    score += (directCoreHits / Math.max(1, coreTokens.length)) * 18;
    if (targetBrands.some((b) => prodLow.includes(b))) {
      score += 8;
    }
    score += Math.min(25, discountPct * 0.6);
    score += Math.max(0, 10 - offer.price * 1.8);
    if (place.isFavorite) score += 24;
    if (typeof place.distanceKm === 'number') {
      score -= place.distanceKm * 1.6;
    }
    if (place.distanceIsStale) score -= 2.5;
    if (staleOffer) score -= 35;

    candidates.push({
      offer,
      score,
      isFavoriteStore: place.isFavorite,
      distanceKm: place.distanceKm,
      distanceIsStale: place.distanceIsStale,
      isStaleOffer: staleOffer,
    });
  }

  candidates.sort((a, b) => b.score - a.score || a.offer.price - b.offer.price);
  return candidates;
}

export function rankOfferCandidatesForIngredient(
  ingredientName: string,
  offers: WeeklyOffer[],
  storePlaces: Record<string, StorePlaceMeta> | undefined,
  selectedStores: string[],
  todayIso: string,
  staleAfterDays = 7
): OfferRankResult | null {
  const ranked = rankAllOfferCandidatesForIngredient(
    ingredientName,
    offers,
    storePlaces,
    selectedStores,
    todayIso,
    staleAfterDays
  );
  return ranked[0] ?? null;
}

function inventoryUrgencyWeight(item: InventoryItem, todayIso?: string): number {
  if (isShelfStableNonCriticalItem(item)) {
    return 8;
  }
  let score = 0;
  if (item.status === 'Kritisch (1-2 Tage)') score += 120;
  else if (item.status === 'Bald (diese Woche)') score += 55;
  else score += 10;
  if ((item.stock?.openUnits?.length ?? 0) > 0) score += 60;
  if (todayIso && item.expiresAt) {
    const daysLeft = diffDaysIso(item.expiresAt, todayIso);
    if (daysLeft !== null && daysLeft <= 2) score += 80;
    else if (daysLeft !== null && daysLeft <= 5) score += 35;
  }
  return score;
}

const CONDIMENT_OR_LONG_PANTRY_RE =
  /(salz|pfeffer|sojasauce|chiliöl|sesamöl|essig|balsamico|gewürz|senf|ketchup|paste|currypaste|misopaste|parmesan|grana padano|pecorino|honig|brühe|gemüsebrühe|sriracha|olivenöl|speiseöl|paprikapulver|currypulver|kurkuma|oregano|thymian|basilikum|chiliflocken|zimt|muskat|tomatenmark|pesto|nutella|erdnussbutter|erdnussmus|marmelade)/i;

const BULK_DRY_RE =
  /(reis|spaghetti|pasta|nudeln|penne|haferflocken|mehl|linsen|kartoffel|kichererbsen|couscous|bulgur|brot|toast|bauernbrot|vollkornbrot)/i;

const DAIRY_SPREAD_CHEESE_RE =
  /(frischkäse|quark|speisequark|skyr|joghurt|butter|margarine|gouda|schnittkäse|bergkäse|emmentaler|cheddar|mozzarella|feta|hirtenkäse|ricotta|schmand|sahne|hummus|aufstrich)/i;

const MILK_DRINK_RE =
  /(hafermilch|haferdrink|vollmilch|fettarme milch|h-milch|laktosefreie milch|mandelmilch|sojamilch|kokosmilch|\bmilch\b)/i;

function parseFillFactor(amount: string, qty: number): number {
  if (qty > 0 && qty < 1) return 1;
  const low = (amount || '').toLowerCase();
  if (/kleiner\s*rest/.test(low)) return 0.25;
  if (/¼|1\/4/.test(low)) return 0.25;
  if (/½|1\/2/.test(low)) return 0.5;
  if (/¾|3\/4/.test(low)) return 0.75;
  const pct = low.match(/(\d+)\s*%/);
  if (pct) {
    const val = Number.parseInt(pct[1], 10);
    if (Number.isFinite(val) && val > 0 && val <= 100) return val / 100;
  }
  return 1;
}

function estimateItemRecipeUses(item: InventoryItem): number {
  const qty = Math.max(0, item.quantity);
  if (qty <= 0) return 0;
  const combined = `${item.name} ${item.amount || ''}`.toLowerCase();
  const fillFactor = parseFillFactor(item.amount || '', qty);
  const metrics = getCachedItemStockMetrics(item);
  const effectiveGrams = metrics.totalMassG ?? metrics.totalVolumeMl ?? 0;

  if (CONDIMENT_OR_LONG_PANTRY_RE.test(combined)) {
    if (/(tomatenmark|tomatenpüree)/i.test(combined)) {
      if (effectiveGrams > 0) return Math.max(2, Math.floor(effectiveGrams / 25));
      return Math.max(6, Math.round(qty * 7 * fillFactor));
    }
    if (/pesto/i.test(combined)) {
      if (effectiveGrams > 0) return Math.max(2, Math.floor(effectiveGrams / 45));
      return Math.max(4, Math.round(qty * 4 * fillFactor));
    }
    if (/(erdnussbutter|erdnussmus|nutella|honig|marmelade|nuss[-\s]?nougat)/i.test(combined) && effectiveGrams > 0) {
      return Math.max(2, Math.floor(effectiveGrams / 15));
    }
    return Math.max(6, Math.ceil(qty * 10 * fillFactor));
  }

  if (/knoblauch/i.test(combined) && !/zehe/i.test(combined)) {
    return Math.max(5, Math.round(qty * 8 * fillFactor));
  }

  if (effectiveGrams > 0) {
    if (BULK_DRY_RE.test(combined)) {
      if (effectiveGrams < 55) return 0;
      return Math.max(1, Math.round(effectiveGrams / 120));
    }
    if (DAIRY_SPREAD_CHEESE_RE.test(combined)) {
      const perUse = /(quark|speisequark|skyr|joghurt|mozzarella|feta|hirtenkäse|ricotta|schmand|sahne)/i.test(combined)
        ? 100
        : 50;
      return Math.max(1, Math.floor(effectiveGrams / perUse));
    }
    if (MILK_DRINK_RE.test(combined)) {
      return Math.max(1, Math.floor(effectiveGrams / 180));
    }
    if (/karotte|möhre/i.test(combined)) {
      return Math.max(1, Math.floor(effectiveGrams / 90));
    }
    if (effectiveGrams >= 380) {
      return Math.max(2, Math.round(effectiveGrams / 180));
    }
    if (effectiveGrams >= 150) {
      return Math.max(1, Math.round(effectiveGrams / 140));
    }
    if (effectiveGrams < 40) return 0;
  }
  const stkMatch = (item.amount || '').match(/(\d+)\s*(?:stk|stück|eier|scheiben)/i);
  if (stkMatch) {
    const pcs = Number.parseInt(stkMatch[1], 10);
    if (/eier|\bei\b/i.test(combined)) {
      return Math.max(1, Math.floor((pcs * qty) / 2));
    }
    if (qty === 1 && pcs >= 2 && pcs <= 8) {
      return pcs;
    }
  }
  return Math.max(1, Math.round(qty));
}

export function buildInventoryUsesLedger(inventory: InventoryItem[]): Map<string, number> {
  const ledger = new Map<string, number>();
  for (const item of inventory) {
    if (item.quantity > 0) {
      ledger.set(item.id, estimateItemRecipeUses(item));
    }
  }
  return ledger;
}

const ITEM_METRICS_CACHE = new WeakMap<InventoryItem, ReturnType<typeof computeStockMetrics>>();
function getCachedItemStockMetrics(item: InventoryItem): ReturnType<typeof computeStockMetrics> {
  let cached = ITEM_METRICS_CACHE.get(item);
  if (!cached) {
    cached = computeStockMetrics(item);
    ITEM_METRICS_CACHE.set(item, cached);
  }
  return cached;
}

function pantryItemHasSufficientAmount(
  item: InventoryItem,
  neededMeasure?: ParsedRecipeMeasure | null
): boolean {
  if (!neededMeasure || neededMeasure.value <= 0) return true;
  const metrics = getCachedItemStockMetrics(item);
  const thresholdRatio = 0.85;
  if (neededMeasure.kind === 'weight_g' && metrics.totalMassG != null && metrics.totalMassG > 0) {
    return metrics.totalMassG + 0.5 >= neededMeasure.value * thresholdRatio;
  }
  if (neededMeasure.kind === 'volume_ml' && metrics.totalVolumeMl != null && metrics.totalVolumeMl > 0) {
    return metrics.totalVolumeMl + 0.5 >= neededMeasure.value * thresholdRatio;
  }
  if (neededMeasure.kind === 'spoon_ml') {
    if (metrics.totalVolumeMl != null && metrics.totalVolumeMl > 0) {
      return metrics.totalVolumeMl + 0.5 >= neededMeasure.value * thresholdRatio;
    }
    if (metrics.totalMassG != null && metrics.totalMassG > 0) {
      return metrics.totalMassG + 0.5 >= neededMeasure.value * thresholdRatio;
    }
  }
  const isBulkCountPack = /\b(?:knolle|bund|kopf|netz|beutel|sack|packung|pkg|dose|glas|flasche|tube)\b/i.test(
    item.amount || ''
  );
  if (
    neededMeasure.kind === 'count_stk' &&
    neededMeasure.value > 0 &&
    !isBulkCountPack &&
    metrics.totalMassG == null &&
    metrics.totalVolumeMl == null &&
    metrics.sortableTotalAmount > 0
  ) {
    return metrics.sortableTotalAmount + 0.05 >= neededMeasure.value * thresholdRatio;
  }
  return true;
}

function findPantryItemMatch(
  ingredientName: string,
  inventory: InventoryItem[],
  todayIso?: string,
  remainingUses?: Map<string, number>,
  cache?: PlannerLookupCache,
  neededMeasure?: ParsedRecipeMeasure | null
): InventoryItem | undefined {
  if (cache) {
    const key = ingredientName.trim().toLowerCase();
    let ordered = cache.pantryMatchCache.get(key);
    if (!ordered) {
      ordered = [];
      const candidateIndices = queryCandidateTokenIndex(cache.inventoryIndex, ingredientName);
      for (let i = 0; i < candidateIndices.length; i += 1) {
        const entry = cache.sortedActiveInventory[candidateIndices[i]];
        if (matchesWithSynonyms(ingredientName, entry.item.name)) {
          ordered.push(entry.item);
        }
      }
      cache.pantryMatchCache.set(key, ordered);
    }
    return ordered.find(
      (item) =>
        (!remainingUses || (remainingUses.get(item.id) ?? 0) > 0) &&
        pantryItemHasSufficientAmount(item, neededMeasure)
    );
  }
  const matches = inventory.filter((item) => {
    if (item.quantity <= 0) return false;
    if (remainingUses && (remainingUses.get(item.id) ?? 0) <= 0) return false;
    if (!pantryItemHasSufficientAmount(item, neededMeasure)) return false;
    return matchesWithSynonyms(ingredientName, item.name);
  });
  if (matches.length === 0) return undefined;
  matches.sort((a, b) => inventoryUrgencyWeight(b, todayIso) - inventoryUrgencyWeight(a, todayIso));
  return matches[0];
}

export type PackageCapacityKind = 'weight_g' | 'volume_ml' | 'count_stk';

export interface PurchasedPackageEntry {
  key: string;
  label: string;
  remainingUses: number;
  remainingCapacity?: number;
  capacityKind?: PackageCapacityKind;
  packSize?: number;
  priceEur: number;
  store: string;
  purchasedDateIso?: string;
  expiresOnIso?: string;
}

export function canonicalBuyKey(ingredientName: string): string {
  const cached = CANONICAL_BUY_KEY_CACHE.get(ingredientName);
  if (cached !== undefined) return cached;
  const res = computeCanonicalBuyKey(ingredientName);
  if (CANONICAL_BUY_KEY_CACHE.size >= 4000) CANONICAL_BUY_KEY_CACHE.clear();
  CANONICAL_BUY_KEY_CACHE.set(ingredientName, res);
  return res;
}

function computeCanonicalBuyKey(ingredientName: string): string {
  const clean = ingredientName
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[\/,&+–-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return 'sonstiges';

  if (/\b(hafermilch|haferdrink|oatly)\b/.test(clean)) return 'hafermilch';
  if (/\b(vollmilch|fettarme milch|h milch|laktosefreie milch|kuhmilch|milch)\b/.test(clean) && !/kokos/.test(clean)) {
    return 'milch';
  }
  if (/\b(kokosmilch|kokosnuss milch)\b/.test(clean)) return 'kokosmilch';
  if (/\b(bauernbrot|vollkornbrot|sauerteig|toast|vollkorntoast|ciabatta|baguette|toastbrot)\b/.test(clean)) {
    return 'toastbrot';
  }
  if (/\b(haferflocken|porridge)\b/.test(clean)) return 'haferflocken';
  if (/\b(cornflakes|müsli|granola)\b/.test(clean)) return 'cerealien';
  if (/\b(passierte tomaten|passata)\b/.test(clean)) return 'passata';
  if (/\b(dosentomaten|stückige tomaten|geschälte tomaten|gehackte tomaten)\b/.test(clean)) return 'dosentomaten';
  if (/\b(tomatenketchup|ketchup)\b/.test(clean)) return 'ketchup';
  if (/\b(tomatenmark)\b/.test(clean)) return 'tomatenmark';
  if (/\b(spaghetti|pasta|penne|fusilli|tagliatelle|nudeln)\b/.test(clean) && !/(udon|reis|mie|glas)/.test(clean)) {
    return 'pasta';
  }
  if (/\b(sushi reis|sushireis)\b/.test(clean)) return 'sushireis';
  if (/\b(milchreis)\b/.test(clean)) return 'milchreis';
  if (/\b(risottoreis|risotto reis|arborio)\b/.test(clean)) return 'risottoreis';
  if (/\b(jasminreis|basmati|basmatireis|langkornreis|vollkornreis|naturreis|reis)\b/.test(clean) && !/reisnudel|reispapier|reiswaffel/.test(clean)) {
    return 'reis';
  }
  if (/\b(speisekartoffel|speisekartoffeln|kartoffel|kartoffeln|süßkartoffel)\b/.test(clean)) {
    return /süß/.test(clean) ? 'suesskartoffel' : 'kartoffeln';
  }
  if (/\b(freilandeier|eier|ei)\b/.test(clean)) return 'eier';
  if (/\b(feta|hirtenkäse|schafskäse)\b/.test(clean)) return 'feta';
  if (/\b(parmesan|grana padano|pecorino)\b/.test(clean)) return 'parmesan';
  if (/\b(körniger frischkäse|hüttenkäse)\b/.test(clean)) return 'huettenkaese';
  if (/\b(ziegenfrischkäse|ziegenkäse)\b/.test(clean)) return 'ziegenkaese';
  if (/\b(mascarpone)\b/.test(clean)) return 'mascarpone';
  if (/\b(camembert|brie|gorgonzola|weichkäse)\b/.test(clean)) return 'weichkaese';
  if (/\b(halloumi)\b/.test(clean)) return 'halloumi';
  if (/\b(gouda|bergkäse|emmentaler|cheddar|edamer|tilsiter|butterkäse|gratinkäse|schnittkäse)\b/.test(clean)) {
    return 'schnittkaese';
  }
  if (/\b(mozzarella|burrata)\b/.test(clean)) return 'mozzarella';
  if (/\b(frischkäse|ricotta)\b/.test(clean)) return 'frischkaese';
  if (/\b(crème fraîche|creme fraiche|schmand|saure sahne|sauerrahm)\b/.test(clean)) return 'creme_fraiche';
  if (/\b(kochsahne|schlagsahne|hafersahne|sojasahne|sahne)\b/.test(clean)) return 'sahne';
  if (/\b(speisequark|quark|skyr)\b/.test(clean)) return 'quark';
  if (/\b(joghurt|naturjoghurt)\b/.test(clean)) return 'joghurt';
  if (/\b(champignon|champignons|pilz|pilze)\b/.test(clean)) return 'champignons';
  if (/\b(kichererbse|kichererbsen)\b/.test(clean)) return 'kichererbsen';
  if (/\b(linse|linsen)\b/.test(clean)) return 'linsen';
  if (/\b(kidneybohnen|schwarze bohnen|bohnen)\b/.test(clean)) return 'bohnen';
  if (/\b(gourmetschinken|kochschinken|rohschinken|prosciutto|schinken)\b/.test(clean)) return 'schinken';
  if (/\b(bacon|speck|frühstücksspeck)\b/.test(clean)) return 'bacon';
  if (/\b(räuchertofu|seidentofu|tofu)\b/.test(clean)) return 'tofu';
  if (/\b(erdnussbutter|erdnussmus)\b/.test(clean)) return 'erdnussbutter';
  if (/\b(nutella|schokocreme|nuss nougat)\b/.test(clean)) return 'nussnougat';
  if (/\b(honig|ahornsirup)\b/.test(clean)) return 'honig';
  if (/\b(zwiebel|zwiebeln)\b/.test(clean) && !/frühlings/.test(clean)) return 'zwiebeln';
  if (/\b(frühlingszwiebel|frühlingszwiebeln|lauchzwiebel)\b/.test(clean)) return 'fruehlingszwiebel';
  if (/\b(knoblauch|knoblauchzehe)\b/.test(clean)) return 'knoblauch';
  if (/\b(babyspinat|spinat)\b/.test(clean)) return 'spinat';
  if (/\b(romana|salatherz|römersalat)\b/.test(clean)) return 'romana';
  if (/\b(rucola|feldsalat|eisberg|eisbergsalat|blattsalat)\b/.test(clean)) return 'blattsalat';
  if (/\b(pak choi|chinakohl)\b/.test(clean)) return 'pakchoi';
  if (/\b(karotte|karotten|möhre|möhren)\b/.test(clean)) return 'karotten';
  if (
    /\b(spitzpaprika|gemüsepaprika|blockpaprika|kirschpaprika|minipaprika|peperoni|paprika)\b/.test(clean) &&
    !/(pulver|edelsüß|edelsuess|rosenscharf|geräuchert|geraeuchert|gewürz|gewuerz|paste|mark|chips|flocken|öl|oel|sauce|soße)/.test(clean)
  ) {
    return 'paprika';
  }

  return (
    clean
      .split(' ')
      .filter((t) => t.length >= 3 && !/^(bio|frisch|dose|glas|klein|groß|extra|natur|braun|rot|grün|gelb)$/.test(t))
      .slice(0, 2)
      .join('_') || clean
  );
}

export function estimateBoughtPackageYieldUses(ingredientName: string): number {
  const low = ingredientName.toLowerCase();
  if (/(tomatenmark|tomatenpüree|currypaste|misopaste|sojasauce|sriracha|chiliöl|sesamöl|brühe|gemüsebrühe|senf|ketchup|olivenöl|speiseöl)/i.test(low)) {
    return 8;
  }
  if (/(haferflocken|porridge|cornflakes|müsli|toast|bauernbrot|vollkornbrot|brot|nutella|erdnussbutter|honig|marmelade|mehl|zimt|pesto)/i.test(low)) {
    return 7;
  }
  if (/(reis|linsen|hafermilch|haferdrink|milch|kartoffel|zwiebel|knoblauch|tortilla|wrap|kidneybohnen)/i.test(low)) {
    return 5;
  }
  if (/(eier|\bei\b|parmesan|grana padano|gouda|schnittkäse|joghurt|quark|skyr|frischkäse|butter|margarine|karotte|möhre|paprika)/i.test(low)) {
    return 4;
  }
  if (/(spaghetti|pasta|penne|nudeln|passierte tomaten|passata|dosentomaten|kichererbsen|kokosmilch|feta|hirtenkäse|bacon|speck|schinken|tofu|spinat|champignon|brokkoli|broccoli|banane|apfel|tomate|gurke|mozzarella)/i.test(low)) {
    return 2;
  }
  if (/(lachs|hähnchen|pute|garnele|hackfleisch|rind|steak|fisch|thunfisch|avocado|romana|salat)/i.test(low)) {
    return 1;
  }
  return 2;
}

export function estimateDefaultBuyPriceEur(ingredientName: string): number {
  const low = ingredientName.toLowerCase();
  if (/(haferflocken|porridge|müsli)/i.test(low)) return 0.79;
  if (/(passata|passierte tomaten|dosentomaten|tomatenmark|zwiebel|knoblauch|karotte|möhre)/i.test(low)) return 0.69;
  if (/(spaghetti|pasta|penne|nudeln|toast|bauernbrot|vollkornbrot|reis|linsen|kichererbsen|bohnen|mehl|cornflakes)/i.test(low)) {
    return 1.19;
  }
  if (/(kartoffel|joghurt|quark|skyr|hafermilch|haferdrink|milch|tofu|spinat)/i.test(low)) return 1.29;
  if (/(frischkäse|butter|feta|mozzarella|kokosmilch|banane|apfel|gurke|tomate|paprika|zucchini)/i.test(low)) return 1.39;
  if (/(eier|\bei\b|parmesan|gouda|käse|schinken|bacon|speck|champignon|avocado|erdnussbutter|nutella|honig)/i.test(low)) {
    return 1.89;
  }
  if (/(lachs|hähnchen|pute|garnele|hackfleisch|rind|steak|thunfisch)/i.test(low)) return 3.29;
  return 1.25;
}

interface CandidateTokenIndex {
  sub3: Map<string, number[]>;
  prefix3: Map<string, number[]>;
  shortWords: Map<string, number[]>;
}

function buildCandidateTokenIndex(texts: string[]): CandidateTokenIndex {
  const sub3 = new Map<string, number[]>();
  const prefix3 = new Map<string, number[]>();
  const shortWords = new Map<string, number[]>();

  const pushUnique = (map: Map<string, number[]>, key: string, idx: number) => {
    let arr = map.get(key);
    if (!arr) {
      arr = [idx];
      map.set(key, arr);
    } else if (arr[arr.length - 1] !== idx) {
      arr.push(idx);
    }
  };

  for (let idx = 0; idx < texts.length; idx += 1) {
    const words = tokenizeFoodWords(texts[idx].toLowerCase());
    for (let w = 0; w < words.length; w += 1) {
      const cw = words[w];
      const stem = stemGermanFoodToken(cw);
      if (cw.length <= 3) {
        pushUnique(shortWords, cw, idx);
      }
      if (stem.length <= 3 && stem !== cw) {
        pushUnique(shortWords, stem, idx);
      }
      if (cw.length >= 3) {
        pushUnique(prefix3, cw.slice(0, 3), idx);
        for (let p = 0; p <= cw.length - 3; p += 1) {
          pushUnique(sub3, cw.slice(p, p + 3), idx);
        }
      }
      if (stem.length >= 3 && stem !== cw) {
        pushUnique(prefix3, stem.slice(0, 3), idx);
      }
    }
  }

  return { sub3, prefix3, shortWords };
}

const QUERY_TOKENS_CACHE = new Map<string, string[]>();

function getExpandedQueryTokens(targetName: string): string[] {
  const key = targetName || '';
  const cached = QUERY_TOKENS_CACHE.get(key);
  if (cached !== undefined) return cached;

  const ingLow = key
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!ingLow) {
    if (QUERY_TOKENS_CACHE.size >= 4000) QUERY_TOKENS_CACHE.clear();
    QUERY_TOKENS_CACHE.set(key, []);
    return [];
  }

  const queryTokens = new Set<string>([
    ...tokenizeFoodWords(ingLow),
    ...extractCoreFoodTokens(key),
  ]);
  for (let i = 0; i < INGREDIENT_SYNONYM_GROUPS.length; i += 1) {
    const [rx, variants] = INGREDIENT_SYNONYM_GROUPS[i];
    if (rx.test(ingLow)) {
      for (let v = 0; v < variants.length; v += 1) {
        const vtList = tokenizeFoodWords(variants[v]);
        for (let k = 0; k < vtList.length; k += 1) {
          queryTokens.add(vtList[k]);
        }
      }
    }
  }

  const res = Array.from(queryTokens);
  if (QUERY_TOKENS_CACHE.size >= 4000) QUERY_TOKENS_CACHE.clear();
  QUERY_TOKENS_CACHE.set(key, res);
  return res;
}

function queryCandidateTokenIndex(index: CandidateTokenIndex, targetName: string): number[] {
  const queryTokens = getExpandedQueryTokens(targetName);
  if (queryTokens.length === 0) return [];

  const hits = new Set<number>();
  for (let i = 0; i < queryTokens.length; i += 1) {
    const tok = queryTokens[i];
    const stem = stemGermanFoodToken(tok);
    if (tok.length <= 3) {
      const list = index.shortWords.get(tok);
      if (list) for (let k = 0; k < list.length; k += 1) hits.add(list[k]);
    }
    if (stem.length <= 3) {
      const list = index.shortWords.get(stem);
      if (list) for (let k = 0; k < list.length; k += 1) hits.add(list[k]);
    }
    if (tok.length >= 3) {
      const subHits = index.sub3.get(tok.slice(0, 3));
      if (subHits) for (let k = 0; k < subHits.length; k += 1) hits.add(subHits[k]);
      for (let p = 0; p <= tok.length - 3; p += 1) {
        const prefHits = index.prefix3.get(tok.slice(p, p + 3));
        if (prefHits) for (let k = 0; k < prefHits.length; k += 1) hits.add(prefHits[k]);
      }
    }
  }

  if (hits.size <= 1) return Array.from(hits);
  return Array.from(hits).sort((a, b) => a - b);
}

function queryPreferredVariantIndex(index: CandidateTokenIndex, variant: string): number[] | null {
  const varLow = variant.toLowerCase().replace(/\(.*?\)/g, '').trim();
  if (!varLow) return [];
  const rawTokens = varLow
    .split(/[\s,/+-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);
  if (rawTokens.length === 0) return [];

  const subPieces: string[] = [];
  for (let i = 0; i < rawTokens.length; i += 1) {
    const parts = rawTokens[i].split(/[^a-z0-9äöüß]+/);
    for (let p = 0; p < parts.length; p += 1) {
      if (parts[p].length >= 3) subPieces.push(parts[p]);
    }
  }
  if (subPieces.length === 0) return null;

  const hits = new Set<number>();
  for (let i = 0; i < subPieces.length; i += 1) {
    const subHits = index.sub3.get(subPieces[i].slice(0, 3));
    if (subHits) {
      for (let k = 0; k < subHits.length; k += 1) hits.add(subHits[k]);
    }
  }
  return Array.from(hits);
}

interface PlannerLookupCache {
  sortedActiveInventory: Array<{ item: InventoryItem; lowerName: string }>;
  eligibleOffers: WeeklyOffer[];
  inventoryIndex: CandidateTokenIndex;
  offerIndex: CandidateTokenIndex;
  pantryMatchCache: Map<string, InventoryItem[]>;
  pantrySubCache: Map<string, Array<{ item: InventoryItem; note: string }>>;
  offerRankCache: Map<string, OfferRankResult | null>;
}

function createPlannerLookupCache(
  inventory: InventoryItem[],
  offers: WeeklyOffer[],
  preferences: UserPreferences,
  todayIso: string
): PlannerLookupCache {
  const weighted = inventory
    .filter((item) => item.quantity > 0)
    .map((item) => ({
      item,
      lowerName: item.name.toLowerCase(),
      weight: inventoryUrgencyWeight(item, todayIso),
    }));
  weighted.sort((a, b) => b.weight - a.weight);
  const sortedActiveInventory = weighted.map(({ item, lowerName }) => ({ item, lowerName }));

  const selectedStores = preferences.selectedStores;
  const eligibleOffers = offers.filter((offer) => {
    if (offer.offerCategory !== 'Kochen' && offer.offerCategory !== 'Snacks & Getränke') {
      return false;
    }
    if (selectedStores.length > 0 && !selectedStores.some((s) => storeMatches(offer.store, s))) {
      return false;
    }
    return true;
  });

  return {
    sortedActiveInventory,
    eligibleOffers,
    inventoryIndex: buildCandidateTokenIndex(sortedActiveInventory.map((entry) => entry.item.name)),
    offerIndex: buildCandidateTokenIndex(eligibleOffers.map((offer) => offer.product)),
    pantryMatchCache: new Map(),
    pantrySubCache: new Map(),
    offerRankCache: new Map(),
  };
}

export function evaluatePlanStapleAdvisories(params: {
  stapleRules?: StapleRule[];
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  todayIso: string;
  strictCheapOffersOnly?: boolean;
}): PlanStapleAdvisory[] {
  const {
    stapleRules = [],
    inventory,
    offers,
    preferences,
    todayIso,
    strictCheapOffersOnly = true,
  } = params;

  const activeRules = stapleRules.filter((r) => r.enabled);
  if (activeRules.length === 0) return [];

  const staleAfterDays = preferences.offersStaleAfterDays ?? 7;
  const activeInventory = inventory.filter((item) => item.quantity > 0);
  const invIndex =
    activeInventory.length > 0
      ? buildCandidateTokenIndex(activeInventory.map((item) => item.name))
      : null;

  let offerIndex: CandidateTokenIndex | null = null;
  const storePlaceCache = new Map<string, StorePlaceMeta>();
  const storeSelectedCache = new Map<string, boolean>();
  const offerEvalCache = new Map<string, ReturnType<typeof evaluateCheapOffer>>();

  const getCachedPlace = (storeName: string): StorePlaceMeta => {
    let place = storePlaceCache.get(storeName);
    if (!place) {
      place = getStorePlaceMeta(storeName, preferences.storePlaces);
      storePlaceCache.set(storeName, place);
    }
    return place;
  };

  const isStoreAllowedBySelected = (storeName: string): boolean => {
    if (preferences.selectedStores.length === 0) return true;
    let allowed = storeSelectedCache.get(storeName);
    if (allowed === undefined) {
      allowed = preferences.selectedStores.some((s) => storeMatches(storeName, s));
      storeSelectedCache.set(storeName, allowed);
    }
    return allowed;
  };

  const advisories: PlanStapleAdvisory[] = [];

  for (const rule of activeRules) {
    const group = inferStapleGroup(rule.name, rule.category, rule.group);
    const buyStrategy = rule.buyStrategy ?? (strictCheapOffersOnly ? 'only_offer' : 'always_when_low');

    let currentQuantity = 0;
    if (invIndex && activeInventory.length > 0) {
      const nameIndices = queryCandidateTokenIndex(invIndex, rule.name);
      const variantIndices = rule.preferredVariant
        ? queryPreferredVariantIndex(invIndex, rule.preferredVariant)
        : [];
      if (variantIndices === null) {
        for (let i = 0; i < activeInventory.length; i += 1) {
          const item = activeInventory[i];
          if (
            matchesWithSynonyms(rule.name, item.name) ||
            (rule.preferredVariant && matchesPreferredVariant(rule.preferredVariant, item.name))
          ) {
            currentQuantity += item.quantity;
          }
        }
      } else {
        const candSet = variantIndices.length > 0 ? new Set([...nameIndices, ...variantIndices]) : nameIndices;
        for (const idx of candSet) {
          const item = activeInventory[idx];
          if (
            matchesWithSynonyms(rule.name, item.name) ||
            (rule.preferredVariant && matchesPreferredVariant(rule.preferredVariant, item.name))
          ) {
            currentQuantity += item.quantity;
          }
        }
      }
    }
    const missingQuantity = Math.max(0, rule.minQuantity - currentQuantity);

    if (missingQuantity === 0) {
      advisories.push({
        ruleId: rule.id,
        name: rule.name,
        defaultAmount: rule.defaultAmount,
        category: rule.category,
        preferredStore: rule.preferredStore,
        group,
        liked: Boolean(rule.liked),
        preferredVariant: rule.preferredVariant,
        buyStrategy,
        currentQuantity,
        minQuantity: rule.minQuantity,
        missingQuantity: 0,
        status: 'stocked',
        reason: `Vorrat vollständig (${currentQuantity}/${rule.minQuantity} vorhanden).`,
      });
      continue;
    }

    if (!offerIndex && offers.length > 0) {
      offerIndex = buildCandidateTokenIndex(offers.map((offer) => offer.product));
    }

    const matchingOffers: WeeklyOffer[] = [];
    if (offerIndex && offers.length > 0) {
      const nameIndices = queryCandidateTokenIndex(offerIndex, rule.name);
      const variantIndices = rule.preferredVariant
        ? queryPreferredVariantIndex(offerIndex, rule.preferredVariant)
        : [];
      const iterateOfferIndices: Iterable<number> =
        variantIndices === null
          ? Array.from({ length: offers.length }, (_, i) => i)
          : variantIndices.length > 0
            ? new Set([...nameIndices, ...variantIndices])
            : nameIndices;

      for (const idx of iterateOfferIndices) {
        const offer = offers[idx];
        if (group === 'kueche') {
          if (offer.offerCategory !== 'Kochen' && offer.offerCategory !== 'Snacks & Getränke') {
            continue;
          }
        } else if (offer.offerCategory === 'Technik, Freizeit & Sonstiges' && group !== 'sonstiges') {
          continue;
        }
        const allowedBySelected = isStoreAllowedBySelected(offer.store);
        const allowedByRuleStore = Boolean(
          rule.preferredStore && storeMatches(offer.store, rule.preferredStore)
        );
        if (!allowedBySelected && !allowedByRuleStore) {
          continue;
        }
        if (
          matchesWithSynonyms(rule.name, offer.product) ||
          (rule.preferredVariant && matchesPreferredVariant(rule.preferredVariant, offer.product))
        ) {
          matchingOffers.push(offer);
        }
      }
    }

    const rankedCandidates = matchingOffers
      .map((offer) => {
        const place = getCachedPlace(offer.store);
        let evalRes = offerEvalCache.get(offer.id);
        if (!evalRes) {
          evalRes = evaluateCheapOffer(
            offer,
            todayIso,
            preferences.stockUpStrategy,
            staleAfterDays
          );
          offerEvalCache.set(offer.id, evalRes);
        }
        let score = evalRes.isCheap ? 50 : 10;
        if (evalRes.isStale) score -= 45;
        score += Math.min(25, evalRes.discountPct * 0.6);
        score += Math.max(0, 10 - offer.price * 2);
        if (place.isFavorite) score += 16;
        if (typeof place.distanceKm === 'number') score -= place.distanceKm * 1.2;
        if (rule.preferredVariant && matchesPreferredVariant(rule.preferredVariant, offer.product)) {
          score += 28;
        }
        return { offer, place, evalRes, score };
      })
      .sort((a, b) => b.score - a.score || a.offer.price - b.offer.price);

    const best = rankedCandidates[0];
    const mustRestockImmediately = buyStrategy === 'always_when_low' && currentQuantity === 0;
    const allowOfferPurchase =
      Boolean(best && !best.evalRes.isStale) &&
      (best.evalRes.isCheap || !strictCheapOffersOnly || mustRestockImmediately);

    if (allowOfferPurchase && best) {
      const priceText = `${best.offer.price.toFixed(2).replace('.', ',')} €`;
      advisories.push({
        ruleId: rule.id,
        name: rule.name,
        defaultAmount: rule.defaultAmount,
        category: rule.category,
        preferredStore: best.offer.store,
        group,
        liked: Boolean(rule.liked),
        preferredVariant: rule.preferredVariant,
        buyStrategy,
        currentQuantity,
        minQuantity: rule.minQuantity,
        missingQuantity,
        status: 'buy_offer_now',
        offerMatch: {
          store: best.offer.store,
          product: best.offer.product,
          price: best.offer.price,
          originalPrice: best.offer.originalPrice,
          discountPct: best.evalRes.discountPct,
          unit: best.offer.unit,
          isFavoriteStore: best.place.isFavorite,
          distanceKm: best.place.distanceKm,
          distanceIsStale: best.place.distanceIsStale,
          isStaleOffer: best.evalRes.isStale,
          isCheapOffer: best.evalRes.isCheap,
        },
        reason: best.evalRes.isCheap
          ? `Bestand niedrig (${currentQuantity}/${rule.minQuantity}) · Günstiges Angebot bei ${best.offer.store} (${priceText}${best.evalRes.discountPct > 0 ? `, −${best.evalRes.discountPct}%` : ''}) — jetzt nachkaufen lohnt sich.`
          : mustRestockImmediately
            ? `Leer (${currentQuantity}/${rule.minQuantity}) · „Sofort nachkaufen“ aktiv — passendes Angebot bei ${best.offer.store} (${priceText}).`
            : `Bestand niedrig (${currentQuantity}/${rule.minQuantity}) · Angebot bei ${best.offer.store} (${priceText}) eingeplant.`,
      });
    } else if (mustRestockImmediately) {
      advisories.push({
        ruleId: rule.id,
        name: rule.name,
        defaultAmount: rule.defaultAmount,
        category: rule.category,
        preferredStore: rule.preferredStore,
        group,
        liked: Boolean(rule.liked),
        preferredVariant: rule.preferredVariant,
        buyStrategy,
        currentQuantity,
        minQuantity: rule.minQuantity,
        missingQuantity,
        status: 'buy_offer_now',
        reason: `Leer (0/${rule.minQuantity}) · „Sofort nachkaufen“ ist aktiv — direkt auf die Einkaufsliste setzen.`,
      });
    } else {
      const priceHint = best
        ? `${best.offer.store} hat aktuell „${best.offer.product}“ (${best.offer.price.toFixed(2).replace('.', ',')} € · ${best.evalRes.reason})`
        : 'aktuell kein Angebot in deinen Märkten';
      advisories.push({
        ruleId: rule.id,
        name: rule.name,
        defaultAmount: rule.defaultAmount,
        category: rule.category,
        preferredStore: best?.offer.store ?? rule.preferredStore,
        group,
        liked: Boolean(rule.liked),
        preferredVariant: rule.preferredVariant,
        buyStrategy,
        currentQuantity,
        minQuantity: rule.minQuantity,
        missingQuantity,
        status: 'waiting_for_offer',
        offerMatch: best
          ? {
              store: best.offer.store,
              product: best.offer.product,
              price: best.offer.price,
              originalPrice: best.offer.originalPrice,
              discountPct: best.evalRes.discountPct,
              unit: best.offer.unit,
              isFavoriteStore: best.place.isFavorite,
              distanceKm: best.place.distanceKm,
              distanceIsStale: best.place.distanceIsStale,
              isStaleOffer: best.evalRes.isStale,
              isCheapOffer: false,
            }
          : undefined,
        reason: `Bestand niedrig (${currentQuantity}/${rule.minQuantity}) · ${priceHint} — wir warten auf ein günstiges Angebot (jederzeit per 1 Klick auf die Einkaufsliste setzbar).`,
      });
    }
  }

  const statusOrder: Record<PlanStapleAdvisory['status'], number> = {
    buy_offer_now: 0,
    waiting_for_offer: 1,
    stocked: 2,
  };
  advisories.sort((a, b) => {
    const sDiff = statusOrder[a.status] - statusOrder[b.status];
    if (sDiff !== 0) return sDiff;
    if (Boolean(a.liked) !== Boolean(b.liked)) return a.liked ? -1 : 1;
    return a.name.localeCompare(b.name, 'de');
  });

  return advisories;
}

function isDisqualifiedPantrySubstitute(candLower: string, targetLower: string): boolean {
  if (PREPARED_CONVENIENCE_FOOD_RE.test(candLower) && !PREPARED_CONVENIENCE_FOOD_RE.test(targetLower)) {
    return true;
  }
  if (
    /(?:reispapier|reiswaffel|milchreis|kartoffelpüree|kartoffelbrei|instant[-\s]?nudel|instantnudel|cup\s*noodles|yum\s*yum|buldak|ramyun|nissin|linsenchips|kartoffelchips|rahmspinat|cremespinat)/i.test(
      candLower
    )
  ) {
    return true;
  }
  if (haveMutuallyExclusiveFoodGroup(targetLower, candLower)) {
    return true;
  }
  return false;
}

const VEGAN_DISALLOWED_SUB_RE =
  /(butter|milch|joghurt|quark|sahne|schmand|crème\s*fraîche|creme\s*fraiche|käse|mozzarella|parmesan|feta|gouda|\bei\b|eier|honig|fleisch|schinken|lachs|speck|bacon|thunfisch|hähnchen|pute)/i;
const LACTOSE_DISALLOWED_SUB_RE =
  /(vollmilch|fettarme\s*milch|h-milch|kuhmilch|butter|sahne|schmand|crème\s*fraîche|creme\s*fraiche|joghurt|quark|frischkäse|mozzarella|ricotta)/i;

function isSubstituteCompatibleWithDiet(candLower: string, preferences?: UserPreferences): boolean {
  if (!preferences) return true;
  const dietLow = (preferences.diet || '').toLowerCase();
  const tagsLow = (preferences.dietaryTags || []).join(' ').toLowerCase();
  if (
    dietLow.includes('vegan') &&
    VEGAN_DISALLOWED_SUB_RE.test(candLower) &&
    !/(hafermilch|sojamilch|mandelmilch|kokosmilch|vegan)/i.test(candLower)
  ) {
    return false;
  }
  if (
    (tagsLow.includes('laktose') || tagsLow.includes('milchfrei')) &&
    LACTOSE_DISALLOWED_SUB_RE.test(candLower) &&
    !/(laktosefrei|hafer|soja|mandel|kokos)/i.test(candLower)
  ) {
    return false;
  }
  return true;
}

function findPantrySubstitution(
  ingredientName: string,
  inventory: InventoryItem[],
  todayIso?: string,
  remainingUses?: Map<string, number>,
  cache?: PlannerLookupCache,
  neededMeasure?: ParsedRecipeMeasure | null,
  preferences?: UserPreferences
): { item: InventoryItem; note: string } | null {
  const ingLower = ingredientName.trim().toLowerCase();
  if (cache) {
    const key = ingLower;
    let ordered = cache.pantrySubCache.get(key);
    if (!ordered) {
      ordered = [];
      for (const rule of SUBSTITUTION_RULES) {
        if (!rule.target.test(ingredientName)) continue;
        for (const sub of rule.substitutes) {
          for (const entry of cache.sortedActiveInventory) {
            if (isDisqualifiedPantrySubstitute(entry.lowerName, ingLower)) continue;
            if (matchesWithSynonyms(sub, entry.item.name)) {
              ordered.push({ item: entry.item, note: rule.note });
            }
          }
          if (ordered.length > 0) break;
        }
        if (ordered.length > 0) break;
      }
      cache.pantrySubCache.set(key, ordered);
    }
    return (
      ordered.find(
        (cand) =>
          (!remainingUses || (remainingUses.get(cand.item.id) ?? 0) > 0) &&
          pantryItemHasSufficientAmount(cand.item, neededMeasure) &&
          isSubstituteCompatibleWithDiet(cand.item.name.toLowerCase(), preferences)
      ) ?? null
    );
  }
  for (const rule of SUBSTITUTION_RULES) {
    if (!rule.target.test(ingredientName)) continue;
    for (const sub of rule.substitutes) {
      const candidates = inventory.filter(
        (i) =>
          i.quantity > 0 &&
          (!remainingUses || (remainingUses.get(i.id) ?? 0) > 0) &&
          pantryItemHasSufficientAmount(i, neededMeasure) &&
          !isDisqualifiedPantrySubstitute(i.name.toLowerCase(), ingLower) &&
          isSubstituteCompatibleWithDiet(i.name.toLowerCase(), preferences) &&
          matchesWithSynonyms(sub, i.name)
      );
      if (candidates.length > 0) {
        candidates.sort((a, b) => inventoryUrgencyWeight(b, todayIso) - inventoryUrgencyWeight(a, todayIso));
        return { item: candidates[0], note: rule.note };
      }
    }
  }
  return null;
}

const BASIC_ASSUMED_PANTRY_RE =
  /^(salz|pfeffer|salz\s*(?:&|und|\/)\s*pfeffer|pfeffer\s*(?:&|und|\/)\s*salz|wasser|speiseöl|pflanzenöl|essig|brühe|gemüsebrühe|zucker|muskat|paprikapulver(?:\s+edelsüß)?|oregano|thymian|basilikum|rosmarin|chiliflocken(?:\s*\/\s*pfeffer)?|currypulver|kurkuma|kreuzkümmel|zimt|backpulver|speisestärke)$/i;

export function recipeMatchesOccasion(recipe: RecipeCard, occasion: string): boolean {
  const occ = occasion.trim().toLowerCase();
  if (!occ) return false;
  const cacheKey = `${recipe.id}::${recipe.title}::${occ}`;
  const cached = RECIPE_OCCASION_CACHE.get(cacheKey);
  if (cached !== undefined) return cached;

  let hit = false;
  if (recipe.occasionTags?.some((t) => t.toLowerCase().includes(occ) || occ.includes(t.toLowerCase()))) {
    hit = true;
  } else {
    const haystack = [
      recipe.title,
      recipe.summary,
      ...(recipe.cookingStyles ?? []),
      ...recipe.ingredients.map((i) => i.name),
    ]
      .join(' ')
      .toLowerCase();

    if (occ.includes('nudel') || occ.includes('pasta')) {
      hit = /(spaghetti|pasta|penne|fusilli|tagliatelle|udon|reisnudeln|nudel)/i.test(haystack);
    } else if (occ.includes('kaffee') || occ.includes('porridge')) {
      hit = /(porridge|hafer|müsli|kaffee|frühstück)/i.test(haystack);
    } else if (occ.includes('salat') || occ.includes('bowl')) {
      hit = /(salat|bowl|romana|rucola|feldsalat)/i.test(haystack);
    } else if (occ.includes('frühstück') || occ.includes('rührei')) {
      hit = Boolean(
        recipe.mealTypes?.includes('breakfast') ||
          /(rührei|omelette|frühstück|eier|toast|porridge)/i.test(haystack)
      );
    } else if (occ.includes('pfanne')) {
      hit = /(pfanne|wok|stir-fry|gebraten|one-pot)/i.test(haystack);
    } else if (occ.includes('überback') || occ.includes('ofen')) {
      hit = /(ofen|auflauf|überbacken|blech|baked)/i.test(haystack);
    } else if (occ.includes('brot') || occ.includes('toast')) {
      hit = /(toast|brot|ciabatta|baguette|wrap|sandwich)/i.test(haystack);
    } else if (occ.includes('suppe') || occ.includes('eintopf')) {
      hit = /(suppe|eintopf|ramen|curry|dal)/i.test(haystack);
    } else if (occ.includes('gäste') || occ.includes('wochenende')) {
      hit = Boolean(recipe.isGuestFriendly || recipe.servings >= 3);
    } else if (occ.includes('abend') || occ.includes('snack')) {
      hit = recipe.mealTypes?.includes('dinner') || recipe.mealTypes?.includes('snack') || false;
    } else {
      hit = haystack.includes(occ);
    }
  }

  if (RECIPE_OCCASION_CACHE.size >= 8000) RECIPE_OCCASION_CACHE.clear();
  RECIPE_OCCASION_CACHE.set(cacheKey, hit);
  return hit;
}

const PANTRY_AVAIL_LABEL_CACHE = new WeakMap<InventoryItem, string>();
function getCachedPantryAvailableLabel(item: InventoryItem): string | undefined {
  let cached = PANTRY_AVAIL_LABEL_CACHE.get(item);
  if (cached === undefined) {
    const metrics = getCachedItemStockMetrics(item);
    const sanitizedFallback = sanitizeAmountLabel(item.amount || '', item.name);
    cached = metrics.compactLabel || metrics.totalLabel || sanitizedFallback || '';
    PANTRY_AVAIL_LABEL_CACHE.set(item, cached);
  }
  return cached || undefined;
}

export interface AnalyzeRecipeOptions {
  remainingUses?: Map<string, number>;
  purchasedPackages?: Map<string, PurchasedPackageEntry>;
  consumeLedger?: boolean;
  lookupCache?: PlannerLookupCache;
  offerOverrides?: Record<string, MealPlanOfferOverride>;
  skippedBuyKeys?: Set<string>;
  skipDisplayMetadata?: boolean;
  targetServings?: number;
  cookDateIso?: string;
}

export interface AnalyzedPurchaseEntry {
  buyKey: string;
  name: string;
  productLabel?: string;
  offerUnit?: string;
  store: string;
  priceEur: number;
  quantity?: number;
  isOffer: boolean;
  detailIndex: number;
  estimatedPackUses: number;
}

export interface ReusedPurchaseEntry {
  buyKey: string;
  detailIndex: number;
}

export interface ShoppingListMatchResult {
  status: 'exact' | 'similar' | 'none';
  matchedItem?: ShoppingItem;
  matchSource?: 'plan' | 'other';
}

export function isPlanShoppingNote(note?: string): boolean {
  const n = (note || '').trim();
  return /^(?:wochenplan\b|(?:mo|di|mi|do|fr|sa|so|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)\s*[:·])/i.test(
    n
  );
}

export function countPlannedItemsPendingForShopping(
  plannedItems: PlannedShoppingItem[],
  shoppingList: ShoppingItem[],
  offerOverrides?: Record<string, MealPlanOfferOverride>
): {
  total: number;
  pendingNewCount: number;
  planListedCount: number;
  otherListedCount: number;
} {
  let pendingNewCount = 0;
  let planListedCount = 0;
  let otherListedCount = 0;
  for (const entry of plannedItems) {
    const ov = offerOverrides?.[entry.key];
    const effectiveProduct = cleanOfferDisplayName(ov?.productLabel || entry.productLabel || entry.name);
    const match = matchPlannedItemToShoppingList(entry, shoppingList, effectiveProduct);
    if (match.status === 'exact') {
      if (match.matchSource === 'plan') planListedCount += 1;
      else otherListedCount += 1;
    } else {
      pendingNewCount += 1;
    }
  }
  return {
    total: plannedItems.length,
    pendingNewCount,
    planListedCount,
    otherListedCount,
  };
}

function normalizeShoppingMatchText(value: string | undefined): string {
  return (value || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(
      /\b\d+(?:[.,]\d+)?\s*(?:kg|g|gr|gramm|ml|cl|l|liter|stk\.?|stück|pack(?:ung)?|pckg|beutel|dose|dosen|glas|flasche|bund|scheiben?)\b/gi,
      ' '
    )
    .replace(/[^a-z0-9äöüß]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchPlannedItemToShoppingList(
  entry: Pick<PlannedShoppingItem, 'name' | 'productLabel' | 'plannedBuyDate'>,
  shoppingList: ShoppingItem[],
  effectiveProductOverride?: string
): ShoppingListMatchResult {
  const active = shoppingList.filter((s) => !s.checked);
  if (active.length === 0) return { status: 'none' };

  const targetProduct = cleanOfferDisplayName(effectiveProductOverride || entry.productLabel || '');
  const normName = normalizeShoppingMatchText(entry.name);
  const normProduct = normalizeShoppingMatchText(targetProduct);

  const isTripCompatible = (row: ShoppingItem): boolean => {
    if (entry.plannedBuyDate && row.plannedBuyDate) {
      return row.plannedBuyDate === entry.plannedBuyDate;
    }
    return true;
  };

  const isExactRow = (row: ShoppingItem): boolean => {
    if (!isTripCompatible(row)) return false;
    const rowItem = normalizeShoppingMatchText(cleanOfferDisplayName(row.item));
    const rowOffer = normalizeShoppingMatchText(cleanOfferDisplayName(row.offerProduct || ''));
    const isFromPlan = isPlanShoppingNote(row.note);

    if (normProduct && (rowItem === normProduct || (rowOffer && rowOffer === normProduct))) {
      return true;
    }
    if (!normProduct && normName && rowItem === normName) {
      return true;
    }
    if (
      isFromPlan &&
      ((normName && (rowItem === normName || matchesWithSynonyms(entry.name, row.item))) ||
        (normProduct && matchesWithSynonyms(targetProduct, row.item)))
    ) {
      return true;
    }
    return false;
  };

  const planExactHit = active.find((row) => isPlanShoppingNote(row.note) && isExactRow(row));
  if (planExactHit) {
    return { status: 'exact', matchedItem: planExactHit, matchSource: 'plan' };
  }

  const otherExactHit = active.find(isExactRow);
  if (otherExactHit) {
    return { status: 'exact', matchedItem: otherExactHit, matchSource: 'other' };
  }

  const similarHit = active.find(
    (row) =>
      isTripCompatible(row) &&
      (matchesWithSynonyms(entry.name, row.item) ||
        matchesWithSynonyms(entry.name, row.baseItem) ||
        (targetProduct ? matchesWithSynonyms(targetProduct, row.item) : false))
  );
  if (similarHit) return { status: 'similar', matchedItem: similarHit };

  return { status: 'none' };
}

type ParsedRecipeMeasureKind = PackageCapacityKind | 'spoon_ml' | 'slices';

interface ParsedRecipeMeasure {
  kind: ParsedRecipeMeasureKind;
  value: number;
}

const RECIPE_QTY_TOKEN =
  '(?:(?:\\d+\\s+)?\\d+(?:[.,]\\d+)?\\s*\\/\\s*\\d+(?:[.,]\\d+)?|[½¼¾⅓⅔]|\\d+(?:[.,]\\d+)?)';
const RECIPE_UNIT_RE = new RegExp(
  `(?:^|\\s|\\b)(${RECIPE_QTY_TOKEN})(?:\\s*[-–]\\s*(${RECIPE_QTY_TOKEN}))?\\s*(kg|g|gr|gramm|ml|cl|l|liter|el|esslöffel|tl|teelöffel|scheiben?|stk\\.?|stück|eier|ei)\\b`,
  'i'
);

function parseRecipeNumericToken(rawTok: string): number {
  const s = (rawTok || '').trim();
  if (!s) return Number.NaN;
  const unicodeMap: Record<string, number> = {
    '½': 0.5,
    '¼': 0.25,
    '¾': 0.75,
    '⅓': 1 / 3,
    '⅔': 2 / 3,
  };
  if (s in unicodeMap) return unicodeMap[s];
  const mixed = s.match(/^(\d+)\s+(\d+(?:[.,]\d+)?\s*\/\s*\d+(?:[.,]\d+)?|[½¼¾⅓⅔])$/);
  if (mixed) {
    const whole = Number.parseFloat(mixed[1]);
    const fracVal = parseRecipeNumericToken(mixed[2]);
    return (Number.isFinite(whole) ? whole : 0) + (Number.isFinite(fracVal) ? fracVal : 0);
  }
  const slashIdx = s.indexOf('/');
  if (slashIdx > 0) {
    const num = Number.parseFloat(s.slice(0, slashIdx).replace(',', '.'));
    const den = Number.parseFloat(s.slice(slashIdx + 1).replace(',', '.'));
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) return num / den;
  }
  return Number.parseFloat(s.replace(',', '.'));
}

function parseRecipeNeededMeasure(amount: string | undefined): ParsedRecipeMeasure | null {
  const raw = (amount || '').trim();
  if (!raw) return null;
  const parenMatch = raw.match(/\(([^)]+)\)/);
  const candidate = parenMatch?.[1] && RECIPE_UNIT_RE.test(parenMatch[1]) ? parenMatch[1] : raw;
  const match = candidate.match(RECIPE_UNIT_RE);
  if (!match) return null;
  const low = parseRecipeNumericToken(match[1]);
  const high = match[2] ? parseRecipeNumericToken(match[2]) : low;
  const num = Number.isFinite(high) && high > 0 ? Math.max(low, high) : low;
  if (!Number.isFinite(num) || num <= 0) return null;
  const u = match[3].toLowerCase().replace(/\.$/, '');
  if (u === 'g' || u === 'gr' || u === 'gramm') return { kind: 'weight_g', value: num };
  if (u === 'kg') return { kind: 'weight_g', value: num * 1000 };
  if (u === 'ml') return { kind: 'volume_ml', value: num };
  if (u === 'cl') return { kind: 'volume_ml', value: num * 10 };
  if (u === 'l' || u === 'liter') return { kind: 'volume_ml', value: num * 1000 };
  if (u === 'el' || u === 'esslöffel') return { kind: 'spoon_ml', value: num * 15 };
  if (u === 'tl' || u === 'teelöffel') return { kind: 'spoon_ml', value: num * 5 };
  if (u === 'scheibe' || u === 'scheiben') return { kind: 'slices', value: num };
  if (u === 'stk' || u === 'stück' || u === 'ei' || u === 'eier') return { kind: 'count_stk', value: num };
  return null;
}

function convertMeasureToCapacityKind(
  measure: ParsedRecipeMeasure | null,
  targetKind: PackageCapacityKind,
  buyKey?: string
): number | null {
  if (!measure) return null;
  if (measure.kind === targetKind) return measure.value;
  if (measure.kind === 'spoon_ml') {
    if (targetKind === 'volume_ml' || targetKind === 'weight_g') return measure.value;
  }
  if (measure.kind === 'slices') {
    if (targetKind === 'weight_g') {
      const gramsPerSlice = buyKey === 'toastbrot' ? 35 : 25;
      return measure.value * gramsPerSlice;
    }
    if (targetKind === 'count_stk') return measure.value;
  }
  return null;
}

function parseOfferPackCapacity(
  offerUnit = '',
  offerProduct = ''
): { kind: PackageCapacityKind; size: number } | null {
  const range = parseOfferComparableRange(offerUnit, offerProduct);
  if (range && (range.kind === 'weight_g' || range.kind === 'volume_ml' || range.kind === 'count_stk')) {
    const mid = (range.min + range.max) / 2;
    if (mid > 0) return { kind: range.kind, size: mid };
  }
  const countPackMatch = `${offerUnit} ${offerProduct}`.match(/\b(\d{1,2})\s*er(?:-pack| pack)?\b/i);
  if (countPackMatch) {
    const n = Number.parseInt(countPackMatch[1], 10);
    if (n >= 2 && n <= 36) return { kind: 'count_stk', size: n };
  }
  return null;
}

function formatMeasureValueGerman(value: number, kind: PackageCapacityKind): string {
  const rounded = Math.round(value * 10) / 10;
  if (kind === 'weight_g') {
    if (rounded >= 1000 && Math.abs(rounded % 250) < 1) {
      const kg = Math.round((rounded / 1000) * 100) / 100;
      return `${String(kg).replace('.', ',')} kg`;
    }
    if (rounded >= 10000) {
      const kg = Math.round((rounded / 1000) * 10) / 10;
      return `${String(kg).replace('.', ',')} kg`;
    }
    return `${Math.round(rounded).toLocaleString('de-DE')} g`;
  }
  if (kind === 'volume_ml') {
    if (rounded >= 1000 && Math.abs(rounded % 250) < 1) {
      const l = Math.round((rounded / 1000) * 100) / 100;
      return `${String(l).replace('.', ',')} l`;
    }
    return `${Math.round(rounded).toLocaleString('de-DE')} ml`;
  }
  return `${String(Math.round(rounded * 10) / 10).replace('.', ',')} Stk.`;
}

function summarizeUsagesNeededAndCoverage(entry: PlannedShoppingItem): {
  totalNeededLabel?: string;
  packCoverageNote?: string;
} {
  const usages = entry.usages ?? [];
  const qty = Math.max(1, entry.quantity ?? 1);
  if (usages.length === 0) return {};

  const parsedList = usages.map((u) => parseRecipeNeededMeasure(u.amount));
  const nonNull = parsedList.filter((p): p is ParsedRecipeMeasure => p !== null);

  let aggKind: PackageCapacityKind | 'spoon_ml' | 'slices' | null = null;
  let aggTotal = 0;

  if (nonNull.length > 0 && nonNull.length === usages.length) {
    const firstKind = nonNull[0].kind;
    if (nonNull.every((p) => p.kind === firstKind)) {
      aggKind = firstKind;
      aggTotal = nonNull.reduce((sum, p) => sum + p.value, 0);
    } else if (
      nonNull.every((p) => p.kind === 'volume_ml' || p.kind === 'spoon_ml')
    ) {
      aggKind = 'volume_ml';
      aggTotal = nonNull.reduce((sum, p) => sum + p.value, 0);
    } else if (
      nonNull.every((p) => p.kind === 'weight_g' || p.kind === 'spoon_ml' || p.kind === 'slices')
    ) {
      aggKind = 'weight_g';
      aggTotal = nonNull.reduce(
        (sum, p) => sum + (convertMeasureToCapacityKind(p, 'weight_g', entry.key) ?? 0),
        0
      );
    }
  }

  let totalNeededLabel: string | undefined;
  if (aggKind === 'spoon_ml') {
    const elCount = Math.round((aggTotal / 15) * 10) / 10;
    totalNeededLabel = `${String(elCount).replace('.', ',')} EL (ca. ${Math.round(aggTotal)} ml)`;
  } else if (aggKind === 'slices') {
    const sliceCount = Math.round(aggTotal * 10) / 10;
    totalNeededLabel = `${String(sliceCount).replace('.', ',')} Scheiben`;
  } else if (aggKind) {
    totalNeededLabel = formatMeasureValueGerman(aggTotal, aggKind);
  }

  const pack = parseOfferPackCapacity(entry.offerUnit || '', entry.productLabel || entry.name);
  let packCoverageNote: string | undefined;

  if (pack && aggKind && aggTotal > 0) {
    const neededInPackKind = convertMeasureToCapacityKind({ kind: aggKind, value: aggTotal }, pack.kind, entry.key);
    if (neededInPackKind !== null && neededInPackKind > 0) {
      const totalBought = qty * pack.size;
      const packLabel = formatMeasureValueGerman(pack.size, pack.kind);
      const boughtLabel = formatMeasureValueGerman(totalBought, pack.kind);
      const diff = Math.round(totalBought - neededInPackKind);
      if (diff > 5 || (pack.kind === 'count_stk' && diff >= 1)) {
        const restLabel = formatMeasureValueGerman(diff, pack.kind);
        packCoverageNote =
          qty === 1
            ? `1× ${packLabel} reicht sicher (ca. ${restLabel} Rest)`
            : `${qty}× ${packLabel} = ${boughtLabel} (ca. ${restLabel} Rest)`;
      } else if (diff >= -2) {
        packCoverageNote = qty === 1 ? `1× ${packLabel} passt genau ✓` : `${qty}× ${packLabel} = ${boughtLabel} ✓`;
      } else {
        const shortLabel = formatMeasureValueGerman(Math.abs(diff), pack.kind);
        packCoverageNote = `${qty}× ${packLabel} = ${boughtLabel} (evtl. ca. ${shortLabel} knapp)`;
      }
    }
  }

  if (!packCoverageNote) {
    if (qty === 1 && usages.length > 1) {
      packCoverageNote = `1× Kauf deckt alle ${usages.length} Mahlzeiten`;
    } else if (qty > 1) {
      packCoverageNote = `${qty}× Kauf für ${usages.length} Mahlzeiten${
        entry.estimatedPackUses ? ` (ca. ${entry.estimatedPackUses} Einsätze/Pack.)` : ''
      }`;
    }
  }

  return { totalNeededLabel, packCoverageNote };
}

export function finalizePlannedShoppingLedger(shoppingLedger: Map<string, PlannedShoppingItem>): PlannedShoppingItem[] {
  const mergedByOffer = new Map<string, PlannedShoppingItem>();
  const orderedKeys: string[] = [];

  for (const rawEntry of shoppingLedger.values()) {
    const cleanedProd = rawEntry.productLabel ? cleanOfferDisplayName(rawEntry.productLabel) : undefined;
    const normalizedProd = cleanedProd
      ? cleanedProd.toLowerCase().replace(/\s+/g, ' ').trim()
      : '';
    const normalizedStore = (rawEntry.store || '').toLowerCase().trim();
    const batchSuffix = rawEntry.key.match(/__b\d+$/)?.[0] ?? '';
    const dedupKey =
      normalizedProd && normalizedStore
        ? `offer::${normalizedStore}::${normalizedProd}${batchSuffix}`
        : `key::${rawEntry.key}`;

    const existing = mergedByOffer.get(dedupKey);
    if (!existing) {
      mergedByOffer.set(dedupKey, {
        ...rawEntry,
        ...(cleanedProd ? { productLabel: cleanedProd } : {}),
        usedInMeals: [...rawEntry.usedInMeals],
        ...(rawEntry.usages ? { usages: [...rawEntry.usages] } : {}),
      });
      orderedKeys.push(dedupKey);
      continue;
    }

    // Gleiches Angebotsprodukt im selben Markt & Frische-Fenster zusammenführen (z. B. Spitzpaprika + Paprika -> Wonnemeyer Kirschpaprika).
    for (const meal of rawEntry.usedInMeals) {
      if (!existing.usedInMeals.includes(meal)) {
        existing.usedInMeals.push(meal);
      }
    }
    const existingUsages = existing.usages ? [...existing.usages] : [];
    for (const u of rawEntry.usages ?? []) {
      const dupUsage = existingUsages.some(
        (eu) =>
          eu.dateIso === u.dateIso &&
          eu.slotLabel === u.slotLabel &&
          eu.recipeTitle === u.recipeTitle &&
          eu.amount === u.amount
      );
      if (!dupUsage) existingUsages.push(u);
    }
    if (existingUsages.length > 0) existing.usages = existingUsages;

    if (rawEntry.firstUseDateIso && (!existing.firstUseDateIso || rawEntry.firstUseDateIso < existing.firstUseDateIso)) {
      existing.firstUseDateIso = rawEntry.firstUseDateIso;
    }
    if (rawEntry.lastUseDateIso && (!existing.lastUseDateIso || rawEntry.lastUseDateIso > existing.lastUseDateIso)) {
      existing.lastUseDateIso = rawEntry.lastUseDateIso;
    }
    if (!existing.offerUnit && rawEntry.offerUnit) existing.offerUnit = rawEntry.offerUnit;
    if (!existing.estimatedPackUses && rawEntry.estimatedPackUses) {
      existing.estimatedPackUses = rawEntry.estimatedPackUses;
    }
    existing.isOffer = existing.isOffer || rawEntry.isOffer;

    const unitPriceExisting =
      existing.quantity && existing.quantity > 0 ? existing.priceEur / existing.quantity : existing.priceEur;
    const unitPriceNew =
      rawEntry.quantity && rawEntry.quantity > 0 ? rawEntry.priceEur / rawEntry.quantity : rawEntry.priceEur;
    const unitPrice = unitPriceExisting > 0 ? unitPriceExisting : unitPriceNew;

    // Packungsanzahl nur erhöhen, wenn die kombinierte Menge nach Packungsgröße wirklich nicht in 1 Packung passt.
    const baseQty = Math.max(1, existing.quantity ?? 1, rawEntry.quantity ?? 1);
    const packCap = parseOfferPackCapacity(existing.offerUnit || '', cleanedProd || existing.name);
    let requiredQty = baseQty;
    if (packCap && existing.usages && existing.usages.length > 0) {
      let totalNeededInPack = 0;
      let allConvertible = true;
      for (const u of existing.usages) {
        const parsed = parseRecipeNeededMeasure(u.amount);
        const conv = parsed ? convertMeasureToCapacityKind(parsed, packCap.kind, existing.key) : null;
        if (conv !== null && conv > 0) {
          totalNeededInPack += conv;
        } else {
          allConvertible = false;
          break;
        }
      }
      if (allConvertible && totalNeededInPack > 0) {
        requiredQty = Math.max(1, Math.ceil(totalNeededInPack / packCap.size));
      }
    }
    existing.quantity = requiredQty;
    existing.priceEur = Math.round(unitPrice * requiredQty * 100) / 100;
  }

  const result: PlannedShoppingItem[] = [];
  for (const key of orderedKeys) {
    const entry = mergedByOffer.get(key)!;
    const { totalNeededLabel, packCoverageNote } = summarizeUsagesNeededAndCoverage(entry);
    const cleanedEntry: PlannedShoppingItem = { ...entry };
    if (totalNeededLabel) {
      cleanedEntry.totalNeededLabel = totalNeededLabel;
    } else {
      delete cleanedEntry.totalNeededLabel;
    }
    if (packCoverageNote) {
      cleanedEntry.packCoverageNote = packCoverageNote;
    } else {
      delete cleanedEntry.packCoverageNote;
    }
    result.push(cleanedEntry);
  }
  return result;
}

function appendPlannedAnalysisToLedger(
  shoppingLedger: Map<string, PlannedShoppingItem>,
  params: {
    dateIso: string;
    dayLabel: string;
    slotLabel: string;
    recipeTitle: string;
    servings: number;
    analysis: ReturnType<typeof analyzeRecipeIngredients>;
    finalDetails: MealIngredientDetail[];
    storageProfile?: UserPreferences['storageProfile'];
    activeBatchKeyByBuyKey?: Map<string, string>;
  }
) {
  const {
    dateIso,
    dayLabel,
    slotLabel,
    recipeTitle,
    servings,
    analysis,
    finalDetails,
    storageProfile,
    activeBatchKeyByBuyKey,
  } = params;
  const mealLabel = slotLabel ? `${dayLabel} · ${slotLabel}` : dayLabel;

  for (const np of analysis.newPurchases) {
    const detail = finalDetails[np.detailIndex];
    const addQty = Math.max(1, np.quantity ?? 1);
    const usage: PlannedShoppingUsage = {
      dateIso,
      dayLabel,
      slotLabel,
      recipeTitle,
      amount: detail?.amount || '',
      servings,
      reusedPack: false,
    };
    const cleanedLabel = np.productLabel ? cleanOfferDisplayName(np.productLabel) : undefined;
    const freshness = estimatePlannedIngredientFreshness(np.name, cleanedLabel, storageProfile);
    const currentKey = activeBatchKeyByBuyKey?.get(np.buyKey) ?? np.buyKey;
    const existing = shoppingLedger.get(currentKey);

    let shouldSplitFreshBatch = false;
    if (existing) {
      const anchorIso = existing.firstUseDateIso || existing.usages?.[0]?.dateIso || dateIso;
      const spanDays = Math.abs(diffDaysIso(dateIso, anchorIso) ?? 0);
      const isPerishable =
        freshness.tier === 'ultra_fresh' ||
        freshness.tier === 'fresh_chilled' ||
        freshness.tier === 'hardy_produce';
      if (isPerishable && spanDays > Math.max(1, freshness.afterOpenDays)) {
        shouldSplitFreshBatch = true;
      }
    }

    if (existing && !shouldSplitFreshBatch) {
      existing.quantity = (existing.quantity ?? 1) + addQty;
      existing.priceEur = Math.round((existing.priceEur + np.priceEur) * 100) / 100;
      if (!existing.usedInMeals.includes(mealLabel)) existing.usedInMeals.push(mealLabel);
      if (!existing.offerUnit && np.offerUnit) existing.offerUnit = np.offerUnit;
      if (!existing.estimatedPackUses && np.estimatedPackUses > 1) {
        existing.estimatedPackUses = np.estimatedPackUses;
      }
      if (!existing.usages) existing.usages = [];
      existing.usages.push(usage);
      if (!existing.firstUseDateIso || dateIso < existing.firstUseDateIso) existing.firstUseDateIso = dateIso;
      if (!existing.lastUseDateIso || dateIso > existing.lastUseDateIso) existing.lastUseDateIso = dateIso;
      activeBatchKeyByBuyKey?.set(np.buyKey, existing.key);
    } else {
      let targetKey = np.buyKey;
      if (existing && shouldSplitFreshBatch) {
        let batchIdx = 2;
        while (shoppingLedger.has(`${np.buyKey}__b${batchIdx}`)) {
          batchIdx += 1;
        }
        targetKey = `${np.buyKey}__b${batchIdx}`;
      }
      shoppingLedger.set(targetKey, {
        key: targetKey,
        baseKey: np.buyKey,
        name: np.name,
        ...(cleanedLabel ? { productLabel: cleanedLabel } : {}),
        ...(np.offerUnit ? { offerUnit: np.offerUnit } : {}),
        store: np.store,
        priceEur: Math.round(np.priceEur * 100) / 100,
        quantity: addQty,
        isOffer: np.isOffer,
        usedInMeals: [mealLabel],
        usages: [usage],
        freshnessTier: freshness.tier,
        freshnessDays: freshness.shelfLifeDays,
        freshnessLabel: freshness.label,
        firstUseDateIso: dateIso,
        lastUseDateIso: dateIso,
        ...(np.estimatedPackUses > 1 ? { estimatedPackUses: np.estimatedPackUses } : {}),
      });
      activeBatchKeyByBuyKey?.set(np.buyKey, targetKey);
    }
  }

  const reusedEntries =
    analysis.reusedPurchaseDetails && analysis.reusedPurchaseDetails.length > 0
      ? analysis.reusedPurchaseDetails
      : analysis.reusedPurchases.map((buyKey) => ({ buyKey, detailIndex: -1 }));

  for (const rp of reusedEntries) {
    const targetKey = activeBatchKeyByBuyKey?.get(rp.buyKey) ?? rp.buyKey;
    const existing = shoppingLedger.get(targetKey) ?? shoppingLedger.get(rp.buyKey);
    if (!existing) continue;
    if (!existing.usedInMeals.includes(mealLabel)) {
      existing.usedInMeals.push(mealLabel);
    }
    const detail =
      rp.detailIndex >= 0
        ? finalDetails[rp.detailIndex]
        : finalDetails.find((d) => d.alreadyInWeekShopping && canonicalBuyKey(d.name) === rp.buyKey);
    if (!existing.usages) existing.usages = [];
    existing.usages.push({
      dateIso,
      dayLabel,
      slotLabel,
      recipeTitle,
      amount: detail?.amount || '',
      servings,
      reusedPack: true,
    });
    if (!existing.firstUseDateIso || dateIso < existing.firstUseDateIso) existing.firstUseDateIso = dateIso;
    if (!existing.lastUseDateIso || dateIso > existing.lastUseDateIso) existing.lastUseDateIso = dateIso;
  }
}

export function analyzeRecipeIngredients(
  recipe: RecipeCard,
  inventory: InventoryItem[],
  offers: WeeklyOffer[],
  preferences: UserPreferences,
  todayIso: string,
  options?: AnalyzeRecipeOptions
): {
  details: MealIngredientDetail[];
  usedFromPantry: string[];
  buyItems: string[];
  estimatedExtraCostEur: number;
  bestStoreHint: string;
  matchedOffers: OfferRankResult[];
  appliedOccasionRules: string[];
  sharedPurchasedCount: number;
  substitutionCount: number;
  newPurchases: AnalyzedPurchaseEntry[];
  reusedPurchases: string[];
  reusedPurchaseDetails?: ReusedPurchaseEntry[];
} {
  const details: MealIngredientDetail[] = [];
  const usedFromPantry: string[] = [];
  const buyItems: string[] = [];
  const matchedOffers: OfferRankResult[] = [];
  const appliedOccasionRules: string[] = [];
  const newPurchases: AnalyzedPurchaseEntry[] = [];
  const reusedPurchases: string[] = [];
  const reusedPurchaseDetails: ReusedPurchaseEntry[] = [];
  const storeScores = new Map<string, number>();

  const remainingUses = options?.remainingUses;
  const purchasedPackages = options?.purchasedPackages;
  const consumeLedger = Boolean(options?.consumeLedger);
  const lookupCache = options?.lookupCache;

  let extraCost = 0;
  let sharedPurchasedCount = 0;
  let substitutionCount = 0;
  // Track temporary virtual deductions when scoring (consumeLedger === false) so duplicate ingredients in one recipe aren't double-counted
  const previewConsumedPackCounts = !consumeLedger && purchasedPackages ? new Map<string, number>() : null;
  const previewConsumedCapacity = !consumeLedger && purchasedPackages ? new Map<string, number>() : null;
  const baseRecipeServings = Math.max(1, recipe.servings || 1);
  const resolvedTargetServings = options?.targetServings ? Math.max(1, options.targetServings) : baseRecipeServings;

  for (const ing of recipe.ingredients) {
    const scaledIngAmount =
      resolvedTargetServings !== baseRecipeServings && ing.amount
        ? scaleAmountText(ing.amount, baseRecipeServings, resolvedTargetServings)
        : ing.amount;
    const neededMeasure = parseRecipeNeededMeasure(scaledIngAmount);
    const isOptional = ing.status === 'optional_weggelassen';
    const pantryHit = findPantryItemMatch(
      ing.name,
      inventory,
      todayIso,
      remainingUses,
      lookupCache,
      neededMeasure
    );
    if (pantryHit) {
      if (consumeLedger && remainingUses) {
        remainingUses.set(pantryHit.id, Math.max(0, (remainingUses.get(pantryHit.id) ?? 1) - 1));
      }
      details.push({
        name: ing.name,
        amount: scaledIngAmount,
        status: 'vorrat',
        necessary: !isOptional,
        pantryMatchName: pantryHit.name,
        ...(options?.skipDisplayMetadata ? {} : { pantryAvailableAmount: getCachedPantryAvailableLabel(pantryHit) }),
      });
      usedFromPantry.push(pantryHit.name);
      continue;
    }

    if (
      preferences.assumeBasicPantry !== false &&
      BASIC_ASSUMED_PANTRY_RE.test(ing.name.replace(/\(.*?\)/g, '').trim())
    ) {
      details.push({
        name: ing.name,
        amount: scaledIngAmount,
        status: 'vorrat',
        necessary: !isOptional,
        pantryAvailableAmount: 'Küchenbasis',
      });
      usedFromPantry.push(`${ing.name} (Küchenbasis)`);
      continue;
    }

    const sub = findPantrySubstitution(
      ing.name,
      inventory,
      todayIso,
      remainingUses,
      lookupCache,
      neededMeasure,
      preferences
    );
    if (sub) {
      if (consumeLedger && remainingUses) {
        remainingUses.set(sub.item.id, Math.max(0, (remainingUses.get(sub.item.id) ?? 1) - 1));
      }
      substitutionCount += 1;
      details.push({
        name: ing.name,
        amount: scaledIngAmount,
        status: 'ersetzt',
        necessary: !isOptional,
        pantryMatchName: sub.item.name,
        ...(options?.skipDisplayMetadata ? {} : { pantryAvailableAmount: getCachedPantryAvailableLabel(sub.item) }),
        substituteWith: sub.item.name,
        substituteNote: sub.note,
      });
      usedFromPantry.push(`${sub.item.name} (statt ${ing.name})`);
      continue;
    }

    if (isOptional) {
      details.push({
        name: ing.name,
        amount: scaledIngAmount,
        status: 'optional',
        necessary: false,
      });
      continue;
    }

    // Check if an already-purchased package from earlier this week still has remaining portions or weight/volume!
    const buyKey = canonicalBuyKey(ing.name);
    const isSkippedOnce = Boolean(options?.skippedBuyKeys?.has(buyKey));
    if (isSkippedOnce) {
      details.push({
        name: ing.name,
        amount: scaledIngAmount,
        status: 'vorrat',
        necessary: true,
        alreadyInWeekShopping: false,
        substituteNote: 'Diesmal übersprungen (0,00 €)',
      });
      continue;
    }

    const rawOpenPack = purchasedPackages?.get(buyKey);
    const isOpenPackFreshOnCookDate = Boolean(
      rawOpenPack &&
        (!rawOpenPack.expiresOnIso ||
          !options?.cookDateIso ||
          options.cookDateIso <= rawOpenPack.expiresOnIso)
    );
    const openPack = isOpenPackFreshOnCookDate ? rawOpenPack : undefined;
    const previewUsed = previewConsumedPackCounts?.get(buyKey) ?? 0;
    const neededInOpenCap =
      openPack?.capacityKind !== undefined
        ? convertMeasureToCapacityKind(neededMeasure, openPack.capacityKind, buyKey)
        : null;
    const openPackAvailCap =
      openPack?.remainingCapacity !== undefined
        ? openPack.remainingCapacity - (previewConsumedCapacity?.get(buyKey) ?? 0)
        : undefined;

    const canReuseByCapacity =
      openPack &&
      openPack.capacityKind !== undefined &&
      openPackAvailCap !== undefined &&
      neededInOpenCap !== null &&
      neededInOpenCap > 0
        ? openPackAvailCap + 0.001 >= neededInOpenCap
        : null;

    const canReuseOpenPack =
      canReuseByCapacity !== null
        ? canReuseByCapacity
        : Boolean(openPack && openPack.remainingUses - previewUsed > 0);

    if (openPack && canReuseOpenPack) {
      sharedPurchasedCount += 1;
      reusedPurchases.push(buyKey);
      if (consumeLedger) {
        if (openPack.remainingCapacity !== undefined) {
          const capDeduct =
            neededInOpenCap !== null && neededInOpenCap > 0
              ? neededInOpenCap
              : (openPack.packSize ?? 0) / Math.max(1, estimateBoughtPackageYieldUses(ing.name));
          openPack.remainingCapacity = Math.max(0, openPack.remainingCapacity - capDeduct);
          openPack.remainingUses = openPack.remainingCapacity > 0.01 ? Math.max(1, openPack.remainingUses - 1) : 0;
        } else {
          openPack.remainingUses = Math.max(0, openPack.remainingUses - 1);
        }
      } else if (previewConsumedPackCounts) {
        previewConsumedPackCounts.set(buyKey, previewUsed + 1);
        if (previewConsumedCapacity && neededInOpenCap !== null && neededInOpenCap > 0) {
          previewConsumedCapacity.set(buyKey, (previewConsumedCapacity.get(buyKey) ?? 0) + neededInOpenCap);
        }
      }
      storeScores.set(openPack.store, (storeScores.get(openPack.store) ?? 0) + 12);
      const reusedDetailIdx = details.length;
      reusedPurchaseDetails.push({ buyKey, detailIndex: reusedDetailIdx });
      details.push({
        name: ing.name,
        amount: scaledIngAmount,
        status: 'vorrat',
        necessary: true,
        alreadyInWeekShopping: true,
        substituteNote: `Aus Wocheneinkauf (${openPack.store})`,
      });
      continue;
    }

    const overrideOffer = options?.offerOverrides?.[buyKey];
    let rankedOffer: OfferRankResult | null;
    if (overrideOffer) {
      const ovPlace = getStorePlaceMeta(overrideOffer.store, preferences.storePlaces);
      rankedOffer = {
        offer: {
          id: `override-${buyKey}`,
          store: overrideOffer.store,
          product: overrideOffer.productLabel,
          price: overrideOffer.priceEur,
          unit: '',
          basePrice: '',
          validUntil: todayIso,
          offerCategory: 'Kochen',
          weekKey: todayIso,
        },
        score: 999,
        isFavoriteStore: ovPlace.isFavorite,
        distanceKm: ovPlace.distanceKm,
        distanceIsStale: ovPlace.distanceIsStale,
        isStaleOffer: false,
      };
    } else if (lookupCache) {
      const offerKey = ing.name.trim().toLowerCase();
      if (lookupCache.offerRankCache.has(offerKey)) {
        rankedOffer = lookupCache.offerRankCache.get(offerKey) ?? null;
      } else {
        const candidateIndices = queryCandidateTokenIndex(lookupCache.offerIndex, ing.name);
        const candidateOffers =
          candidateIndices.length > 0
            ? candidateIndices.map((idx) => lookupCache.eligibleOffers[idx])
            : [];
        rankedOffer =
          candidateOffers.length > 0
            ? rankOfferCandidatesForIngredient(
                ing.name,
                candidateOffers,
                preferences.storePlaces,
                [],
                todayIso,
                preferences.offersStaleAfterDays ?? 7
              )
            : null;
        lookupCache.offerRankCache.set(offerKey, rankedOffer);
      }
    } else {
      rankedOffer = rankOfferCandidatesForIngredient(
        ing.name,
        offers,
        preferences.storePlaces,
        preferences.selectedStores,
        todayIso,
        preferences.offersStaleAfterDays ?? 7
      );
    }

    const favFallbackStore =
      Object.values(preferences.storePlaces ?? {}).find((p) => p.isFavorite)?.store ||
      preferences.selectedStores[0] ||
      'Supermarkt';
    const pkgPrice = overrideOffer
      ? overrideOffer.priceEur
      : rankedOffer
        ? rankedOffer.offer.price
        : estimateDefaultBuyPriceEur(ing.name);
    const pkgStore = overrideOffer ? overrideOffer.store : rankedOffer ? rankedOffer.offer.store : favFallbackStore;

    const cleanedOfferProduct = rankedOffer ? cleanOfferDisplayName(rankedOffer.offer.product) : undefined;
    const offerUnitText = !overrideOffer && rankedOffer?.offer.unit ? rankedOffer.offer.unit.trim() || undefined : undefined;
    const packCap = parseOfferPackCapacity(offerUnitText || '', cleanedOfferProduct || ing.name);
    const neededInNewPack = packCap ? convertMeasureToCapacityKind(neededMeasure, packCap.kind, buyKey) : null;
    const carryoverCap =
      openPack && packCap && openPack.capacityKind === packCap.kind && openPack.remainingCapacity !== undefined
        ? openPack.remainingCapacity
        : 0;
    const packsNeededNow =
      packCap && neededInNewPack !== null && neededInNewPack > carryoverCap
        ? Math.max(1, Math.ceil((neededInNewPack - carryoverCap) / packCap.size))
        : 1;
    const totalPurchasePrice = Math.round(pkgPrice * packsNeededNow * 100) / 100;
    const purchaseDetailIndex = details.length;

    if (rankedOffer && (overrideOffer ? overrideOffer.isOffer : true)) {
      matchedOffers.push(rankedOffer);
      extraCost += totalPurchasePrice;
      storeScores.set(
        rankedOffer.offer.store,
        (storeScores.get(rankedOffer.offer.store) ?? 0) + rankedOffer.score
      );
      details.push({
        name: ing.name,
        amount: scaledIngAmount,
        status: 'fehlt',
        necessary: true,
        offerMatch: {
          store: rankedOffer.offer.store,
          product: cleanedOfferProduct || rankedOffer.offer.product,
          price: rankedOffer.offer.price,
          isFavoriteStore: rankedOffer.isFavoriteStore,
          distanceKm: rankedOffer.distanceKm,
          distanceIsStale: rankedOffer.distanceIsStale,
          isStaleOffer: rankedOffer.isStaleOffer,
        },
      });
    } else {
      extraCost += totalPurchasePrice;
      details.push({
        name: ing.name,
        amount: scaledIngAmount,
        status: 'fehlt',
        necessary: true,
      });
    }

    const fallbackYieldUses = estimateBoughtPackageYieldUses(ing.name);
    const computedYieldUses =
      packCap && neededInNewPack !== null && neededInNewPack > 0
        ? Math.max(1, Math.floor(packCap.size / neededInNewPack))
        : fallbackYieldUses;

    newPurchases.push({
      buyKey,
      name: ing.name,
      productLabel: overrideOffer ? cleanOfferDisplayName(overrideOffer.productLabel) : cleanedOfferProduct,
      offerUnit: offerUnitText,
      store: pkgStore,
      priceEur: totalPurchasePrice,
      quantity: packsNeededNow,
      isOffer: overrideOffer ? overrideOffer.isOffer : Boolean(rankedOffer),
      detailIndex: purchaseDetailIndex,
      estimatedPackUses: computedYieldUses,
    });

    if (consumeLedger && purchasedPackages) {
      const packFreshness = estimatePlannedIngredientFreshness(
        ing.name,
        overrideOffer ? cleanOfferDisplayName(overrideOffer.productLabel) : cleanedOfferProduct,
        preferences.storageProfile
      );
      const anchorCookDate = options?.cookDateIso;
      const expiresOnIso =
        anchorCookDate && packFreshness.shelfLifeDays < 180
          ? addDaysIso(anchorCookDate, Math.max(1, packFreshness.afterOpenDays))
          : undefined;

      if (packCap && packCap.size > 0) {
        const capUsed =
          neededInNewPack !== null && neededInNewPack > 0
            ? neededInNewPack
            : packCap.size / Math.max(1, fallbackYieldUses);
        const nextRemainingCap = Math.max(0, carryoverCap + packsNeededNow * packCap.size - capUsed);
        if (nextRemainingCap > 0.01) {
          purchasedPackages.set(buyKey, {
            key: buyKey,
            label: ing.name,
            remainingUses: Math.max(1, computedYieldUses - 1),
            remainingCapacity: nextRemainingCap,
            capacityKind: packCap.kind,
            packSize: packCap.size,
            priceEur: pkgPrice,
            store: pkgStore,
            ...(anchorCookDate ? { purchasedDateIso: anchorCookDate } : {}),
            ...(expiresOnIso ? { expiresOnIso } : {}),
          });
        } else {
          purchasedPackages.delete(buyKey);
        }
      } else if (fallbackYieldUses > 1) {
        purchasedPackages.set(buyKey, {
          key: buyKey,
          label: ing.name,
          remainingUses: fallbackYieldUses - 1,
          priceEur: pkgPrice,
          store: pkgStore,
          ...(anchorCookDate ? { purchasedDateIso: anchorCookDate } : {}),
          ...(expiresOnIso ? { expiresOnIso } : {}),
        });
      }
    }
    buyItems.push(ing.name);
  }

  // Evaluate user occasion rules (e.g. "Parmesan -> Nudelgerichte", "Hafermilch -> Kaffee & Porridge")
  const activeOccasionRules = (preferences.occasionRules ?? []).filter((r) => r.enabled);
  for (const rule of activeOccasionRules) {
    if (!recipeMatchesOccasion(recipe, rule.occasion)) continue;
    const ruleLabel = `${rule.product} → ${rule.occasion}`;
    const alreadyInRecipe = recipe.ingredients.some((i) => matchesWithSynonyms(rule.product, i.name));
    if (alreadyInRecipe) {
      appliedOccasionRules.push(ruleLabel);
      continue;
    }
    const pantryOccasionHit = findPantryItemMatch(
      rule.product,
      inventory,
      todayIso,
      remainingUses,
      lookupCache
    );
    if (pantryOccasionHit) {
      appliedOccasionRules.push(ruleLabel);
      if (consumeLedger && remainingUses) {
        remainingUses.set(
          pantryOccasionHit.id,
          Math.max(0, (remainingUses.get(pantryOccasionHit.id) ?? 1) - 1)
        );
      }
      details.push({
        name: pantryOccasionHit.name,
        amount: `nach Geschmack (${rule.occasion})`,
        status: 'vorrat',
        necessary: false,
      });
      usedFromPantry.push(pantryOccasionHit.name);
    } else {
      appliedOccasionRules.push(ruleLabel);
      details.push({
        name: rule.product,
        amount: `Wunsch (${rule.occasion})`,
        status: 'optional',
        necessary: false,
      });
    }
  }

  let bestStoreHint = 'Vorrat';
  if (extraCost <= 0 && sharedPurchasedCount > 0) {
    bestStoreHint =
      Array.from(storeScores.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ||
      'Vorrat (Wocheneinkauf)';
  } else if (buyItems.length > 0 && extraCost > 0) {
    if (storeScores.size > 0) {
      bestStoreHint = Array.from(storeScores.entries()).sort((a, b) => b[1] - a[1])[0][0];
    } else {
      const favEntry = Object.values(preferences.storePlaces ?? {}).find((p) => p.isFavorite);
      bestStoreHint = favEntry?.store || preferences.selectedStores[0] || 'Rewe';
    }
  }

  return {
    details,
    usedFromPantry: Array.from(new Set(usedFromPantry)),
    buyItems: Array.from(new Set(buyItems)),
    estimatedExtraCostEur: extraCost <= 0 ? 0 : Math.round(extraCost * 100) / 100,
    bestStoreHint,
    matchedOffers,
    appliedOccasionRules: Array.from(new Set(appliedOccasionRules)),
    sharedPurchasedCount,
    substitutionCount,
    newPurchases,
    reusedPurchases,
    reusedPurchaseDetails,
  };
}

function levelToNum(level: 'low' | 'medium' | 'high' | undefined): number {
  if (level === 'high') return 3;
  if (level === 'medium') return 2;
  return 1;
}

export function computeDailyNutrientSummary(slots: PlannedMealSlot[]): DailyNutrientSummary {
  if (slots.length === 0) {
    return {
      proteinScore: 0,
      veggieScore: 0,
      energyScore: 0,
      missingCoveredByDinner: [],
      summaryText: 'Kein Essen geplant (auswärts / abwesend).',
    };
  }

  const proteinScore = Math.min(
    10,
    slots.reduce((s, sl) => s + levelToNum(sl.nutrients?.protein), 0)
  );
  const veggieScore = Math.min(
    10,
    slots.reduce((s, sl) => s + levelToNum(sl.nutrients?.fiberVeggies), 0)
  );
  const energyScore = Math.min(
    10,
    slots.reduce((s, sl) => s + levelToNum(sl.nutrients?.carbsEnergy), 0)
  );

  const nonDinner = slots.filter((s) => s.slotType !== 'dinner');
  const dinner = slots.find((s) => s.slotType === 'dinner');
  const nonDinnerProteinLow = nonDinner.every((s) => (s.nutrients?.protein ?? 'low') === 'low');
  const nonDinnerVeggieLow = nonDinner.every((s) => (s.nutrients?.fiberVeggies ?? 'low') === 'low');

  const missingCoveredByDinner: string[] = [];
  if (dinner) {
    if (nonDinnerProteinLow && (dinner.nutrients?.protein === 'high' || dinner.nutrients?.protein === 'medium')) {
      missingCoveredByDinner.push('Eiweiß-Ausgleich');
    }
    if (nonDinnerVeggieLow && (dinner.nutrients?.fiberVeggies === 'high' || dinner.nutrients?.fiberVeggies === 'medium')) {
      missingCoveredByDinner.push('Gemüse & Ballaststoffe');
    }
    for (const micro of (dinner.nutrients?.micronutrients ?? []).slice(0, 2)) {
      missingCoveredByDinner.push(micro);
    }
  }

  const summaryParts: string[] = [];
  if (missingCoveredByDinner.length > 0 && dinner) {
    summaryParts.push(
      `Abendessen (${dinner.title}) gleicht aus: ${missingCoveredByDinner.join(', ')}`
    );
  } else {
    summaryParts.push(
      `Tagesbalance: Protein ${proteinScore}/10 · Gemüse/Ballaststoffe ${veggieScore}/10`
    );
  }

  return {
    proteinScore,
    veggieScore,
    energyScore,
    missingCoveredByDinner: Array.from(new Set(missingCoveredByDinner)),
    summaryText: summaryParts.join(' · '),
  };
}

function recipeMatchesDiet(recipe: RecipeCard, diet: string): boolean {
  const lowDiet = (diet || '').toLowerCase();
  if (!lowDiet || lowDiet.includes('alles')) return true;
  if (lowDiet.includes('vegan')) return recipe.dietTags.includes('Vegan');
  if (lowDiet.includes('vegetar')) {
    return recipe.dietTags.includes('Vegetarisch') || recipe.dietTags.includes('Vegan');
  }
  if (lowDiet.includes('pescatar')) {
    return (
      recipe.dietTags.includes('Pescatarisch') ||
      recipe.dietTags.includes('Vegetarisch') ||
      recipe.dietTags.includes('Vegan')
    );
  }
  if (lowDiet.includes('low-carb')) {
    return recipe.dietTags.includes('Low-Carb') || recipe.nutrients?.carbsEnergy === 'low';
  }
  if (lowDiet.includes('high-protein')) {
    return recipe.dietTags.includes('High-Protein / Sport') || recipe.nutrients?.protein === 'high';
  }
  if (lowDiet.includes('flexitar')) {
    return true;
  }
  return recipe.dietTags.some((t) => t.toLowerCase().includes(lowDiet)) || recipe.dietTags.includes('Alles (ausgewogen & günstig)');
}

function recipeAllergenText(recipe: RecipeCard): string {
  return [
    recipe.title,
    recipe.summary,
    ...(recipe.allergens ?? []),
    ...recipe.ingredients.map((i) => i.name),
  ]
    .join(' ')
    .toLowerCase();
}

export function recipeMatchesDietaryTags(recipe: RecipeCard, dietaryTags?: string[]): boolean {
  if (!dietaryTags || dietaryTags.length === 0) return true;
  const hay = recipeAllergenText(recipe);
  const allergens = (recipe.allergens ?? []).map((a) => a.toLowerCase());

  for (const tag of dietaryTags) {
    const low = tag.toLowerCase();
    if (low === 'vegan') {
      if (!recipe.dietTags.includes('Vegan')) return false;
    } else if (low === 'vegetarisch') {
      if (!recipe.dietTags.includes('Vegetarisch') && !recipe.dietTags.includes('Vegan')) return false;
    } else if (low === 'laktosefrei') {
      const hasDairy =
        allergens.includes('laktose') ||
        /\b(vollmilch|fettarme milch|h-milch|kuhmilch|sahne|kochsahne|butter|quark|speisequark|joghurt|schmand|frischkäse|käse|parmesan|pecorino|mozzarella|burrata|feta|gouda|cheddar|ricotta|mascarpone|halloumi)\b/i.test(
          hay
        );
      if (hasDairy && !recipe.dietTags.includes('Vegan') && !/laktosefrei|vegan/i.test(hay)) {
        return false;
      }
    } else if (low === 'glutenfrei') {
      const hasGluten =
        allergens.includes('gluten') ||
        /\b(spaghetti|pasta|penne|fusilli|udon|ramen|weizen|mehl|brot|bauernbrot|toast|ciabatta|baguette|panko|wrap|tortilla|couscous|bulgur|sojasauce)\b/i.test(
          hay
        );
      if (hasGluten && !/glutenfrei/i.test(hay)) return false;
    } else if (low === 'nussfrei') {
      if (
        allergens.includes('nüsse') ||
        allergens.includes('schalenfrüchte') ||
        /\b(mandel|cashew|walnuss|haselnuss|pinienkern|pistazi|pecan|nüsse)\b/i.test(hay)
      ) {
        return false;
      }
    } else if (low === 'erdnussfrei') {
      if (allergens.includes('erdnüsse') || /erdnuss/i.test(hay)) return false;
    } else if (low === 'sojafrei') {
      if (allergens.includes('soja') || /\b(tofu|räuchertofu|seidentofu|sojasauce|sojamilch|edamame|misopaste|tempeh)\b/i.test(hay)) {
        return false;
      }
    } else if (low === 'eifrei') {
      if (allergens.includes('eier') || /\b(ei|eier|eigelb|eiweiß|omelette|rührei|spiegelei|mayo)\b/i.test(hay)) {
        return false;
      }
    } else if (low === 'sesamfrei') {
      if (allergens.includes('sesam') || /\b(sesam|sesamöl|tahini)\b/i.test(hay)) return false;
    } else if (low.includes('fisch')) {
      if (allergens.includes('fisch') || /\b(lachs|thunfisch|fisch|fischsauce|garnele|shrimp)\b/i.test(hay)) {
        return false;
      }
    } else if (low.includes('schwein') || low.includes('halal')) {
      if (
        allergens.includes('schwein') ||
        /\b(schinken|gourmetschinken|kochschinken|rohschinken|prosciutto|serrano|speck|bacon|schwein|salami)\b/i.test(
          hay
        )
      ) {
        return false;
      }
    } else if (low === 'alkoholfrei') {
      if (/\b(weißwein|rotwein|wein|bier|sake|mirin|rum|schnaps)\b/i.test(hay)) return false;
    } else if (low === 'ohne koriander') {
      if (/koriander/i.test(hay)) return false;
    }
  }
  return true;
}

export function recipeMatchesEquipment(
  recipe: RecipeCard,
  equipment?: Record<string, boolean>
): boolean {
  if (!equipment || Object.keys(equipment).length === 0) return true;
  const hay = `${recipe.equipmentNotes} ${recipe.title} ${recipe.steps.join(' ')} ${(recipe.cookingStyles ?? []).join(' ')}`.toLowerCase();

  if (equipment['Backofen'] === false && /\b(backofen|ofen|auflauf|backblech|ofengericht)\b/i.test(hay)) {
    return false;
  }
  if (
    equipment['Heißluftfritteuse (Airfryer)'] === false &&
    /\b(airfryer|heißluftfritteuse)\b/i.test(hay)
  ) {
    return false;
  }
  if (
    equipment['Bratpfanne'] === false &&
    equipment['Wok'] === false &&
    equipment['Gusseisenpfanne'] === false &&
    equipment['Beschichtete Pfanne'] === false &&
    /\b(pfanne|wok|anbraten)\b/i.test(hay)
  ) {
    return false;
  }
  if (
    equipment['Mikrowelle'] === false &&
    /\b(nur mikrowelle|in der mikrowelle)\b/i.test(hay)
  ) {
    return false;
  }
  if (
    equipment['Kontaktgrill / Sandwichmaker'] === false &&
    equipment['Bratpfanne'] === false &&
    /\b(kontaktgrill|sandwichmaker)\b/i.test(hay)
  ) {
    return false;
  }
  return true;
}


function slotMaxMinutes(
  slot: MealSlotConfig,
  scheduleType: DayScheduleType,
  preferences?: UserPreferences
): number {
  const isFree =
    scheduleType === 'free' ||
    scheduleType === 'homeoffice' ||
    scheduleType === 'flexible_focus';
  const prefCap = isFree
    ? preferences?.weekendMaxPrepMinutes ?? 60
    : preferences?.maxPrepMinutes ?? 35;

  if (scheduleType === 'flexible_focus') {
    return Math.min(prefCap, Math.max(slot.maxFreeDayMinutes, slot.slotType === 'dinner' ? 55 : 35));
  }
  if (isFree) {
    return Math.min(prefCap, slot.maxFreeDayMinutes);
  }
  return Math.min(prefCap, slot.maxWorkdayMinutes);
}

function recipeMatchesSlot(recipe: RecipeCard, slot: MealSlotConfig): boolean {
  const types = recipe.mealTypes ?? ['lunch', 'dinner'];
  if (slot.allowedMealTypes && slot.allowedMealTypes.length > 0) {
    return slot.allowedMealTypes.some((allowed) => {
      if (allowed === 'breakfast') {
        return types.includes('breakfast') || Boolean(recipe.isQuickSnack);
      }
      if (allowed === 'snack') {
        return types.includes('snack') || Boolean(recipe.isQuickSnack) || recipe.prepMinutes <= 12;
      }
      if (allowed === 'custom') {
        return true;
      }
      return types.includes(allowed);
    });
  }
  if (slot.slotType === 'breakfast') {
    return types.includes('breakfast') || Boolean(recipe.isQuickSnack);
  }
  if (slot.slotType === 'snack') {
    return types.includes('snack') || Boolean(recipe.isQuickSnack) || recipe.prepMinutes <= 12;
  }
  if (slot.slotType === 'custom') {
    return true;
  }
  return types.includes(slot.slotType);
}

function scorePreferenceFit(
  recipe: RecipeCard,
  slot: MealSlotConfig,
  preferences: UserPreferences,
  nutritionFocus: NutritionFocus,
  dishwashing: 'low_effort' | 'balanced' | 'any',
  morningHabit: string
): number {
  let bonus = 0;
  const hay = [
    recipe.title,
    recipe.cuisine,
    recipe.summary,
    ...(recipe.cookingStyles ?? []),
    ...recipe.ingredients.map((i) => i.name),
  ]
    .join(' ')
    .toLowerCase();

  // Cuisine match
  if (
    preferences.cuisines.some(
      (c) =>
        recipe.cuisine.toLowerCase().includes(c.toLowerCase().split('/')[0].trim()) ||
        (recipe.cookingStyles ?? []).some((st) => st.toLowerCase().includes(c.toLowerCase()))
    )
  ) {
    bonus += 10;
  }

  // Cooking styles match
  if ((preferences.cookingStyles ?? []).length > 0 && recipe.cookingStyles) {
    const styleHits = (preferences.cookingStyles ?? []).filter((s) =>
      recipe.cookingStyles!.some((rs) => rs.toLowerCase() === s.toLowerCase())
    ).length;
    bonus += Math.min(18, styleHits * 8);
  }

  // Preferred foods + Favorite dairy milk + Favorite cheeses
  const allFavorites = [
    ...(preferences.preferredFoods ?? []),
    ...(preferences.favoriteDairyMilk ?? []),
    ...(preferences.favoriteCheeses ?? []),
  ];
  for (const fav of allFavorites) {
    if (matchesWithSynonyms(fav, hay)) {
      bonus += 7;
    }
  }

  // Spice & skill level
  if (preferences.spiceLevel === 'mild' && /chili|scharf|gochujang|sichuan|sriracha/i.test(hay)) {
    bonus -= 10;
  }
  if (
    (preferences.spiceLevel === 'scharf' || preferences.spiceLevel === 'sehr scharf') &&
    /chili|scharf|gochujang|sichuan|curry|kimchi/i.test(hay)
  ) {
    bonus += 7;
  }
  if (preferences.skillLevel === 'einsteiger' && recipe.prepMinutes > 35) {
    bonus -= 8;
  }

  // Dishwashing tolerance
  if (dishwashing === 'low_effort') {
    if (
      recipe.dishesCount === 'one_pot' ||
      recipe.cookingStyles?.some((s) => /One-Pot|Low-Effort|Ofenblech/i.test(s))
    ) {
      bonus += 12;
    } else if (recipe.dishesCount === 'multi') {
      bonus -= 10;
    }
  }

  // Nutrition focus
  if (nutritionFocus === 'high_protein') {
    if (recipe.nutrients?.protein === 'high') bonus += 16;
    else if (recipe.nutrients?.protein === 'low') bonus -= 8;
  } else if (nutritionFocus === 'veggie_rich') {
    if (recipe.nutrients?.fiberVeggies === 'high') bonus += 16;
    else if (recipe.nutrients?.fiberVeggies === 'low') bonus -= 8;
  } else if (nutritionFocus === 'low_carb') {
    if (recipe.nutrients?.carbsEnergy === 'low' || recipe.dietTags.includes('Low-Carb')) bonus += 15;
    else if (recipe.nutrients?.carbsEnergy === 'high') bonus -= 6;
  } else if (nutritionFocus === 'budget_comfort') {
    if (recipe.estimatedExtraCostEur <= 1.5) bonus += 10;
  }

  // Morning habit on breakfast slot OR lunch slot when breakfast-at-lunchtime is enabled
  const slotAllowsBreakfast = (slot.allowedMealTypes ?? [slot.slotType]).includes('breakfast');
  const isBreakfastDish = (recipe.mealTypes ?? []).includes('breakfast') || Boolean(recipe.isQuickSnack);
  if (slotAllowsBreakfast && isBreakfastDish) {
    if (morningHabit === 'savory_protein') {
      if (recipe.nutrients?.protein === 'high' || /(ei|rührei|omelette|schinken|avocado)/i.test(hay)) {
        bonus += 16;
      }
    } else if (morningHabit === 'porridge_oats') {
      if (/(porridge|hafer|müsli)/i.test(hay)) bonus += 18;
    } else if (morningHabit === 'quick_sweet') {
      if (recipe.prepMinutes <= 8 || /(toast|quark|joghurt|porridge)/i.test(hay)) bonus += 10;
    } else if (morningHabit === 'coffee_only') {
      if (recipe.prepMinutes <= 5) bonus += 14;
    }
  }

  // Convenience / TK / heat-only preference scoring
  const convMode = preferences.convenienceMode ?? 'busy_only';
  if (recipe.isConvenienceMeal) {
    if (convMode === 'always') bonus += 62;
    else if (convMode === 'off') bonus -= 60;
  }

  return bonus;
}

function buildWhyGoodForSlot(
  slot: MealSlotConfig,
  scheduleType: DayScheduleType,
  recipe: RecipeCard,
  usedFromPantry: string[],
  matchedOffers: OfferRankResult[],
  deficitNeeds: { needProtein: boolean; needVeggies: boolean; needCarbs: boolean },
  appliedOccasionRules: string[] = []
): string {
  const parts: string[] = [];
  const schedLabel = DAY_SCHEDULE_LABELS[scheduleType]?.short ?? 'Tag';
  if (slot.slotType === 'breakfast') {
    if (scheduleType === 'flexible_focus') {
      parts.push(`Fokus-Start am Morgen (${recipe.prepTime}): ruhige Grundlage ohne Hektik`);
    } else {
      parts.push(`${schedLabel} am Morgen (${recipe.prepTime}): leicht & ohne Stress`);
    }
  } else if (slot.slotType === 'lunch') {
    if (scheduleType === 'workday' || scheduleType === 'shift_busy') {
      parts.push(`${schedLabel}-Mittag in ${recipe.prepTime}: schnell in der Pause machbar`);
    } else if (scheduleType === 'flexible_focus') {
      parts.push(
        `Viel Zeit / Fokus-Tag (${recipe.prepTime}): frisch & günstig gekocht statt teurem Lieferservice`
      );
    } else {
      parts.push(`Entspannter ${schedLabel}-Mittag (${recipe.prepTime})`);
    }
  } else if (slot.slotType === 'dinner') {
    const filled: string[] = [];
    if (deficitNeeds.needProtein && recipe.nutrients?.protein === 'high') filled.push('Protein');
    if (deficitNeeds.needVeggies && recipe.nutrients?.fiberVeggies === 'high') filled.push('Gemüse/Ballaststoffe');
    if (filled.length > 0) {
      parts.push(`Abend-Ausgleich: liefert fehlendes ${filled.join(' & ')}`);
    } else if (recipe.whyGoodHint) {
      parts.push(recipe.whyGoodHint);
    } else {
      parts.push(`Ausgewogenes Abendessen (${recipe.prepTime})`);
    }
  } else {
    parts.push(`${slot.label} (${recipe.prepTime})`);
  }

  if (usedFromPantry.length > 0) {
    parts.push(`nutzt Vorrat (${usedFromPantry.slice(0, 2).join(', ')})`);
  }
  if (appliedOccasionRules.length > 0) {
    parts.push(`Anlass-Regel: ${appliedOccasionRules[0]}`);
  }
  if (matchedOffers.length > 0) {
    const top = matchedOffers[0];
    const flags: string[] = [];
    if (top.isFavoriteStore) flags.push('★ Favorit');
    if (typeof top.distanceKm === 'number') {
      flags.push(`${top.distanceKm.toFixed(1).replace('.', ',')} km${top.distanceIsStale ? ' ~' : ''}`);
    }
    if (top.isStaleOffer) flags.push('älteres Angebot');
    parts.push(
      `Angebot ${top.offer.store} (${top.offer.price.toFixed(2).replace('.', ',')} €${flags.length ? `, ${flags.join(', ')}` : ''})`
    );
  }
  return parts.join(' · ');
}

export interface GuidedPlanGoals {
  prioritizePantry: boolean;
  prioritizeOffersAndFavorites: boolean;
  balanceDailyNutrients: boolean;
  includeBatchLeftovers: boolean;
  strictCheapOffersOnly: boolean;
  tightBudgetMode: boolean;
  focusBatchMode: boolean;
}

export interface GuidedPlanInput {
  startDateIso: string;
  planDaysCount: number;
  planBudgetEur: number;
  slotConfigs?: MealSlotConfig[];
  workSchedule?: WorkScheduleConfig;
  calendarDays: CalendarDayEntry[];
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  excludedRules: ExcludedRule[];
  cookedComponents: CookedComponent[];
  stapleRules?: StapleRule[];
  equipment?: Record<string, boolean>;
  scenario?: PlanScenarioKey;
  todayIso: string;
  goals?: Partial<GuidedPlanGoals>;
  avoidTitles?: string[];
  /** Titel der unmittelbar benachbarten Tage (für Basis-/Küchen-/Format-Abwechslung beim Neuplanen eines einzelnen Tages). */
  avoidNeighborTitles?: string[];
  /** Explizite Überschreibung ausgesetzter Slot-IDs pro Datum (YYYY-MM-DD -> slotIds). */
  perDateDisabledSlotIds?: Record<string, string[]>;
  /** Dringende / offene Vorrats-IDs, die garantiert in den nächsten Plan aufgenommen werden sollen. */
  mustIncludePantryIds?: string[];
  /** Artikel-Keys aus geplanter Einkaufsliste, die für diesen Plan übersprungen werden (0,00 €). */
  skippedBuyKeys?: string[];
  /** Manuell gewählte Alternativ-Angebote je Artikel-Key. */
  offerOverrides?: Record<string, MealPlanOfferOverride>;
  /** Gewünschter Einkaufs-Rhythmus und bevorzugte/gepinnte Einkaufstage. */
  shoppingSchedule?: ShoppingScheduleConfig;
  /** Fokus für Rezept-Abwechslung: nur Abendessen, Hauptgerichte, alle Mahlzeiten oder entspannt. */
  diversityFocus?: DiversityFocus;
  /** Aus Area 3 vorgemerkte Wunschrezepte, die zuerst eingeplant werden (Reste fließen automatisch in offene Tage). */
  reservedRecipes?: ReservedRecipe[];
  /** Tage, an denen veraltete Kalender-Abwesenheitsflags („Auswärts essen“ / „Kein Kochen“) explizit aufgehoben wurden. */
  clearedAwayDates?: string[];
  /** Wenn true, gelten nur explizite Einträge aus workSchedule.dateAwayModes (nicht ältere calendarDays-Flags). */
  ignoreCalendarAwayModes?: boolean;
  /** Wenn true, überschreiben ältere calendarDays.disabledSlotIds nicht die aktuell gewählten Essenszeiten. */
  ignoreCalendarDisabledSlots?: boolean;
  /** Wenn true, überschreiben ältere calendarDays.dayScheduleType nicht das aktuelle Wochenmuster (workSchedule). */
  ignoreCalendarScheduleTypes?: boolean;
}

function formatShortGermanTripDate(dateIso: string): string {
  const dt = new Date(`${dateIso}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return dateIso;
  const wd = GERMAN_WEEKDAYS[dt.getUTCDay()]?.slice(0, 2) || '';
  return `${wd} ${dateIso.slice(8, 10)}.${dateIso.slice(5, 7)}.`.trim();
}

function isoWeekdayNumberString(dateIso: string): string {
  const dt = new Date(`${dateIso}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return '1';
  const dow = dt.getUTCDay();
  return String(dow === 0 ? 7 : dow);
}

export interface ScheduleShoppingTripsParams {
  days: MealPlanDay[];
  plannedShoppingList: PlannedShoppingItem[];
  preferences: UserPreferences;
  calendarDays?: CalendarDayEntry[];
  offers?: WeeklyOffer[];
  shoppingSchedule?: ShoppingScheduleConfig;
}

/**
 * Optimiert realistische Einkaufstage über den Planungszeitraum (z. B. 7–14 Tage),
 * damit frische/leicht verderbliche Zutaten nicht Tage zu früh gekauft werden
 * und haltbare Vorratsartikel auf gemeinsame Einkäufe gebündelt werden.
 */
export function scheduleShoppingTripsForPlan(params: ScheduleShoppingTripsParams): {
  plannedShoppingList: PlannedShoppingItem[];
  shoppingTrips: PlannedShoppingTrip[];
  shoppingSchedule: ShoppingScheduleConfig;
} {
  const {
    days,
    plannedShoppingList,
    preferences,
    calendarDays = [],
    offers = [],
    shoppingSchedule: rawSchedule,
  } = params;

  const schedule: ShoppingScheduleConfig = {
    mode: rawSchedule?.mode ?? preferences.shoppingSchedule?.mode ?? 'auto_fresh',
    ...(rawSchedule?.preferredWeekdays?.length
      ? { preferredWeekdays: Array.from(new Set(rawSchedule.preferredWeekdays)) }
      : preferences.shoppingSchedule?.preferredWeekdays?.length
        ? { preferredWeekdays: Array.from(new Set(preferences.shoppingSchedule.preferredWeekdays)) }
        : {}),
    ...(rawSchedule?.customTripDates?.length
      ? { customTripDates: Array.from(new Set(rawSchedule.customTripDates)).sort() }
      : preferences.shoppingSchedule?.customTripDates?.length
        ? { customTripDates: Array.from(new Set(preferences.shoppingSchedule.customTripDates)).sort() }
        : {}),
  };

  const orderedPlanDates = days
    .map((d) => d.dateIso)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  if (orderedPlanDates.length === 0) {
    return { plannedShoppingList, shoppingTrips: [], shoppingSchedule: schedule };
  }
  const planStartIso = orderedPlanDates[0]!;
  const planEndIso = orderedPlanDates[orderedPlanDates.length - 1]!;
  const calByDate = new Map(calendarDays.map((c) => [c.dateIso, c]));
  const pinnedDateSet = new Set(
    (schedule.customTripDates ?? []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
  );
  const preferredWeekdaySet = new Set(schedule.preferredWeekdays ?? []);
  const workSchedule = preferences.workSchedule;

  const offerValidUntilByProduct = new Map<string, string>();
  for (const off of offers) {
    if (off.validUntil && /^\d{4}-\d{2}-\d{2}$/.test(off.validUntil)) {
      const k = cleanOfferDisplayName(off.product).toLowerCase();
      if (!offerValidUntilByProduct.has(k)) {
        offerValidUntilByProduct.set(k, off.validUntil);
      }
    }
  }

  // Enrich items with freshness windows
  interface ItemWindow {
    item: PlannedShoppingItem;
    freshnessTier: FreshnessTier;
    freshnessDays: number;
    freshnessLabel: string;
    freezeable: boolean;
    firstUseDateIso: string;
    lastUseDateIso: string;
    earliestBuyIso: string;
    latestBuyIso: string;
    offerValidUntil?: string;
  }

  const enrichedItems: ItemWindow[] = plannedShoppingList.map((item) => {
    const fresh = estimatePlannedIngredientFreshness(
      item.name,
      item.productLabel,
      preferences.storageProfile
    );
    const tier = item.freshnessTier ?? fresh.tier;
    const daysFresh = item.freshnessDays ?? fresh.shelfLifeDays;
    const labelFresh = item.freshnessLabel ?? fresh.label;
    const usageDates = (item.usages ?? [])
      .map((u) => u.dateIso)
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    const firstUse = item.firstUseDateIso || usageDates[0] || planStartIso;
    const lastUse = item.lastUseDateIso || usageDates[usageDates.length - 1] || firstUse;
    const earliestFresh =
      tier === 'pantry' || tier === 'frozen'
        ? planStartIso
        : addDaysIso(lastUse, -Math.max(1, daysFresh));
    const earliestBuyIso = earliestFresh > firstUse ? firstUse : earliestFresh < planStartIso ? planStartIso : earliestFresh;
    const prodKey = item.productLabel ? cleanOfferDisplayName(item.productLabel).toLowerCase() : '';
    const offerValidUntil = prodKey ? offerValidUntilByProduct.get(prodKey) : undefined;
    return {
      item: {
        ...item,
        baseKey: item.baseKey || item.key.replace(/__b\d+$/, ''),
        freshnessTier: tier,
        freshnessDays: daysFresh,
        freshnessLabel: labelFresh,
        firstUseDateIso: firstUse,
        lastUseDateIso: lastUse,
      },
      freshnessTier: tier,
      freshnessDays: daysFresh,
      freshnessLabel: labelFresh,
      freezeable: fresh.freezeable,
      firstUseDateIso: firstUse,
      lastUseDateIso: lastUse,
      earliestBuyIso,
      latestBuyIso: firstUse,
      offerValidUntil,
    };
  });

  if (enrichedItems.length === 0 && pinnedDateSet.size === 0) {
    return { plannedShoppingList: [], shoppingTrips: [], shoppingSchedule: schedule };
  }

  const candidateDatesSet = new Set<string>(orderedPlanDates);
  for (const pd of pinnedDateSet) {
    if (pd >= addDaysIso(planStartIso, -2) && pd <= planEndIso) {
      candidateDatesSet.add(pd);
    }
  }
  const candidateDates = Array.from(candidateDatesSet).sort();
  // Exclude Sundays and German public holidays (incl. configured Bundesland) from automatic shopping selection
  const federalState = preferences.federalState;
  const openCandidateDates = candidateDates.filter((d) => !isShopClosedDay(d, federalState));
  const autoSelectableDates = openCandidateDates.length > 0 ? openCandidateDates : candidateDates;
  const openPlanDates = orderedPlanDates.filter((d) => !isShopClosedDay(d, federalState));
  const selectablePlanDates = openPlanDates.length > 0 ? openPlanDates : orderedPlanDates;
  const firstOpenDateIso = selectablePlanDates[0] ?? planStartIso;

  const scoreDateConvenience = (dateIso: string): number => {
    const cal = calByDate.get(dateIso);
    const awayMode = workSchedule?.dateAwayModes?.[dateIso];
    let score = 0;
    if (pinnedDateSet.has(dateIso)) score += 120;
    if (cal?.dayMode === 'shopping') score += 85;
    if (isShopClosedDay(dateIso, federalState) && !pinnedDateSet.has(dateIso) && cal?.dayMode !== 'shopping') {
      score -= 1000;
    }
    if (awayMode || cal?.dayMode === 'away' || cal?.dayMode === 'eating_out' || cal?.skipStorageConsumption) {
      score -= 120;
    }
    const schedType = resolveDayScheduleType(dateIso, workSchedule, cal?.dayScheduleType);
    if (schedType === 'free') score += 16;
    else if (schedType === 'flexible_focus') score += 14;
    else if (schedType === 'homeoffice') score += 11;
    else if (schedType === 'workday') score += 5;
    else if (schedType === 'shift_busy') score -= 10;

    if (preferredWeekdaySet.has(isoWeekdayNumberString(dateIso))) {
      score += 28;
    }
    if (dateIso === firstOpenDateIso) {
      score += 6;
    }
    return score;
  };

  const selectedDateSet = new Set<string>();
  // Include explicitly pinned dates or calendar shopping-mode days
  for (const d of candidateDates) {
    if (pinnedDateSet.has(d) || calByDate.get(d)?.dayMode === 'shopping') {
      selectedDateSet.add(d);
    }
  }

  if (schedule.mode === 'custom_days') {
    if (pinnedDateSet.size === 0) {
      const targetWeekdays =
        preferredWeekdaySet.size > 0 ? preferredWeekdaySet : new Set(['1', '4']);
      for (const d of orderedPlanDates) {
        if (!targetWeekdays.has(isoWeekdayNumberString(d))) continue;
        // Skip closed Sundays/holidays unless the user deliberately selected Sunday ('7')
        if (isShopClosedDay(d, federalState) && !(isoWeekdayNumberString(d) === '7' && preferredWeekdaySet.has('7'))) {
          continue;
        }
        selectedDateSet.add(d);
      }
    }
    if (selectedDateSet.size === 0) {
      selectedDateSet.add(firstOpenDateIso);
    }
  } else if (schedule.mode === 'weekly_once') {
    for (let blockStart = 0; blockStart < orderedPlanDates.length; blockStart += 7) {
      const blockDates = orderedPlanDates.slice(blockStart, blockStart + 7);
      if (blockDates.length === 0) continue;
      const openBlockDates = blockDates.filter((d) => !isShopClosedDay(d, federalState));
      const usableBlock = openBlockDates.length > 0 ? openBlockDates : blockDates;
      const blockEnd = blockDates[blockDates.length - 1]!;
      const blockFirstNeed = enrichedItems
        .filter((iw) => iw.firstUseDateIso >= blockDates[0]! && iw.firstUseDateIso <= blockEnd)
        .map((iw) => iw.firstUseDateIso)
        .sort()[0];
      if (!blockFirstNeed && selectedDateSet.size > 0) continue;
      const eligible = usableBlock.filter((d) => !blockFirstNeed || d <= blockFirstNeed);
      const pool = eligible.length > 0 ? eligible : usableBlock;
      const hasAlreadyInBlock = blockDates.some((d) => selectedDateSet.has(d));
      if (!hasAlreadyInBlock) {
        const best = [...pool].sort(
          (a, b) => scoreDateConvenience(b) - scoreDateConvenience(a) || a.localeCompare(b)
        )[0];
        if (best) selectedDateSet.add(best);
      }
    }
    if (selectedDateSet.size === 0) selectedDateSet.add(firstOpenDateIso);
  } else if (schedule.mode === 'twice_weekly') {
    for (let blockStart = 0; blockStart < orderedPlanDates.length; blockStart += 7) {
      const blockDates = orderedPlanDates.slice(blockStart, blockStart + 7);
      const firstHalf = blockDates.slice(0, Math.min(3, blockDates.length));
      const secondHalf = blockDates.slice(Math.min(3, blockDates.length));
      for (const half of [firstHalf, secondHalf]) {
        if (half.length === 0) continue;
        if (half.some((d) => selectedDateSet.has(d))) continue;
        const halfStart = half[0]!;
        const halfEnd = half[half.length - 1]!;
        const halfNeeds = enrichedItems.filter(
          (iw) => iw.firstUseDateIso >= halfStart && iw.firstUseDateIso <= addDaysIso(halfEnd, 2)
        );
        if (halfNeeds.length === 0 && half !== firstHalf) continue;
        const openHalf = half.filter((d) => !isShopClosedDay(d, federalState));
        const pool = openHalf.length > 0 ? openHalf : half;
        const best = [...pool].sort(
          (a, b) => scoreDateConvenience(b) - scoreDateConvenience(a) || a.localeCompare(b)
        )[0];
        if (best) selectedDateSet.add(best);
      }
    }
    if (selectedDateSet.size === 0) selectedDateSet.add(firstOpenDateIso);
  } else {
    // 'auto_fresh': greedy interval covering over item windows [earliestBuyIso, latestBuyIso]
    const pendingWindows = [...enrichedItems].sort(
      (a, b) =>
        a.latestBuyIso.localeCompare(b.latestBuyIso) ||
        a.earliestBuyIso.localeCompare(b.earliestBuyIso)
    );

    const isCovered = (iw: ItemWindow): boolean =>
      Array.from(selectedDateSet).some(
        (d) => d >= iw.earliestBuyIso && d <= iw.latestBuyIso
      );

    for (const iw of pendingWindows) {
      if (isCovered(iw)) continue;
      const feasible = autoSelectableDates.filter(
        (d) => d >= iw.earliestBuyIso && d <= iw.latestBuyIso
      );
      if (feasible.length === 0) {
        const beforeOrEqual = autoSelectableDates.filter((d) => d <= iw.latestBuyIso);
        const fallback = beforeOrEqual[beforeOrEqual.length - 1] ?? firstOpenDateIso;
        selectedDateSet.add(fallback);
        continue;
      }
      // Score each feasible open date by how many uncovered upcoming items it satisfies + day convenience
      const ranked = feasible.map((candDate) => {
        const newlyCovered = pendingWindows.filter(
          (other) =>
            !isCovered(other) &&
            candDate >= other.earliestBuyIso &&
            candDate <= other.latestBuyIso
        );
        const perishableCovered = newlyCovered.filter(
          (o) => o.freshnessTier === 'ultra_fresh' || o.freshnessTier === 'fresh_chilled'
        ).length;
        const offerHitBonus = newlyCovered.filter(
          (o) => o.offerValidUntil && candDate <= o.offerValidUntil
        ).length;
        const conv = scoreDateConvenience(candDate);
        // Slightly prefer buying closer to perishable use dates within the feasible window unless Day 1 fits all
        const proximityBonus =
          iw.freshnessTier === 'ultra_fresh' || iw.freshnessTier === 'fresh_chilled'
            ? -Math.abs(diffDaysIso(iw.latestBuyIso, candDate) ?? 0) * 2
            : 0;
        return {
          candDate,
          score:
            newlyCovered.length * 14 +
            perishableCovered * 10 +
            offerHitBonus * 5 +
            conv +
            proximityBonus,
        };
      });
      ranked.sort((a, b) => b.score - a.score || a.candDate.localeCompare(b.candDate));
      if (ranked[0]) selectedDateSet.add(ranked[0].candDate);
    }
    if (selectedDateSet.size === 0 && enrichedItems.length > 0) {
      selectedDateSet.add(firstOpenDateIso);
    }
  }

  const tripDates = Array.from(selectedDateSet).sort();
  if (tripDates.length === 0) {
    return {
      plannedShoppingList: enrichedItems.map((iw) => iw.item),
      shoppingTrips: [],
      shoppingSchedule: schedule,
    };
  }

  // Assign each PlannedShoppingItem to the optimal trip date
  const assignedByTripDate = new Map<string, PlannedShoppingItem[]>();
  for (const td of tripDates) {
    assignedByTripDate.set(td, []);
  }

  const updatedItems: PlannedShoppingItem[] = enrichedItems.map((iw) => {
    const onOrBeforeUse = tripDates.filter((td) => td <= iw.firstUseDateIso);
    const inFreshWindow = onOrBeforeUse.filter((td) => td >= iw.earliestBuyIso);

    let chosenTripDate: string;
    if (inFreshWindow.length > 0) {
      if (iw.freshnessTier === 'pantry' || iw.freshnessTier === 'frozen') {
        // Consolidate shelf-stable & frozen items onto earliest valid trip (preferably offer-aligned)
        const offerTrips = iw.offerValidUntil
          ? inFreshWindow.filter((td) => td <= iw.offerValidUntil!)
          : [];
        chosenTripDate = offerTrips[0] ?? inFreshWindow[0]!;
      } else {
        // Maximize freshness for chilled / produce items by buying on the latest trip before cooking
        chosenTripDate = inFreshWindow[inFreshWindow.length - 1]!;
      }
    } else if (onOrBeforeUse.length > 0) {
      chosenTripDate = onOrBeforeUse[onOrBeforeUse.length - 1]!;
    } else {
      chosenTripDate = tripDates[0]!;
    }

    const tripIdx = tripDates.indexOf(chosenTripDate);
    const tripId = `trip-${chosenTripDate}`;
    const chosenLabel = formatShortGermanTripDate(chosenTripDate);

    let freshnessWarning: string | undefined;
    if (chosenTripDate > iw.firstUseDateIso) {
      const closedOnFirstUse = getShopClosedReason(iw.firstUseDateIso, federalState);
      freshnessWarning = closedOnFirstUse
        ? `Wird am ${formatShortGermanTripDate(iw.firstUseDateIso)} benötigt (${closedOnFirstUse}: Geschäfte geschlossen) — nächster Einkauf am ${chosenLabel}, besser vorab besorgen oder aus dem Vorrat kochen.`
        : `Wird schon am ${formatShortGermanTripDate(iw.firstUseDateIso)} benötigt — vor dem Einkauf am ${chosenLabel}.`;
    } else if (iw.freshnessTier !== 'pantry' && iw.freshnessTier !== 'frozen') {
      const storageSpan = diffDaysIso(iw.lastUseDateIso, chosenTripDate) ?? 0;
      if (storageSpan > iw.freshnessDays) {
        freshnessWarning = iw.freezeable
          ? `Hält gekühlt ca. ${iw.freshnessDays} T. (${storageSpan} T. bis zum Kochen am ${formatShortGermanTripDate(iw.lastUseDateIso)}). Tipp: Teilmenge einfrieren oder Zwischeneinkauf einplanen.`
          : `Hält frisch ca. ${iw.freshnessDays} T. (${storageSpan} T. bis zum Einsatz am ${formatShortGermanTripDate(iw.lastUseDateIso)}). Lieber näher am Kochtag einkaufen.`;
      }
    }

    const { freshnessWarning: _prevFreshnessWarning, ...baseItem } = iw.item;
    const updatedItem: PlannedShoppingItem = {
      ...baseItem,
      plannedBuyDate: chosenTripDate,
      plannedBuyLabel: `Einkauf ${chosenLabel}`,
      plannedTripId: tripId,
      ...(freshnessWarning ? { freshnessWarning } : {}),
    };
    const bucket = assignedByTripDate.get(chosenTripDate);
    if (bucket) bucket.push(updatedItem);
    else assignedByTripDate.set(chosenTripDate, [updatedItem]);

    if (tripIdx < 0) {
      assignedByTripDate.set(chosenTripDate, [updatedItem]);
    }
    return updatedItem;
  });

  // Build trip summaries, omitting empty unpinned trips
  const nonEmptyTripDates = tripDates.filter(
    (td) =>
      (assignedByTripDate.get(td)?.length ?? 0) > 0 ||
      pinnedDateSet.has(td) ||
      calByDate.get(td)?.dayMode === 'shopping'
  );

  const shoppingTrips: PlannedShoppingTrip[] = nonEmptyTripDates.map((td, idx) => {
    const itemsInTrip = assignedByTripDate.get(td) ?? [];
    const storeCounts = new Map<string, number>();
    let freshCount = 0;
    let pantryCount = 0;
    let estimatedEur = 0;
    let coversFromIso = td;
    let coversToIso = td;
    const warningItems: PlannedShoppingItem[] = [];

    for (const it of itemsInTrip) {
      estimatedEur += it.priceEur || 0;
      if (it.store && it.store !== 'Beliebig') {
        storeCounts.set(it.store, (storeCounts.get(it.store) ?? 0) + 1);
      }
      if (it.freshnessTier === 'ultra_fresh' || it.freshnessTier === 'fresh_chilled') {
        freshCount += 1;
      } else {
        pantryCount += 1;
      }
      if (it.firstUseDateIso && (itemsInTrip[0] === it || it.firstUseDateIso < coversFromIso)) {
        coversFromIso = it.firstUseDateIso;
      }
      if (it.lastUseDateIso && (itemsInTrip[0] === it || it.lastUseDateIso > coversToIso)) {
        coversToIso = it.lastUseDateIso;
      }
      if (it.freshnessWarning) warningItems.push(it);
    }

    const stores = Array.from(storeCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'))
      .map(([st]) => st);

    const dayIdxInPlan = Math.max(0, diffDaysIso(td, planStartIso) ?? 0);
    const weekNumber = Math.floor(dayIdxInPlan / 7) + 1;
    const weekPrefix = orderedPlanDates.length > 7 ? `Woche ${weekNumber} · ` : '';
    const isPinned = pinnedDateSet.has(td) || calByDate.get(td)?.dayMode === 'shopping';
    let reason = `${weekPrefix}Frische-Nachkauf`;
    if (idx === 0) {
      reason =
        pantryCount > 0 && freshCount > 0
          ? `${weekPrefix}Starteinkauf & Vorrat`
          : pantryCount > 0
            ? `${weekPrefix}Vorrats- & Wocheneinkauf`
            : `${weekPrefix}Frischestart`;
    } else if (isPinned && itemsInTrip.length === 0) {
      reason = `${weekPrefix}Vorgemerkter Einkaufstag`;
    } else if (freshCount > 0 && pantryCount === 0) {
      reason = `${weekPrefix}Frische-Nachkauf (${freshCount}× frisch)`;
    } else if (dayIdxInPlan >= 7 && idx > 0) {
      const prevTd = nonEmptyTripDates[idx - 1];
      const prevWeek = prevTd ? Math.floor(Math.max(0, diffDaysIso(prevTd, planStartIso) ?? 0) / 7) + 1 : 1;
      reason = prevWeek < weekNumber ? `${weekPrefix}Frischestart` : `${weekPrefix}Frische-Nachkauf`;
    }

    const hasOfferItems = itemsInTrip.some((it) => it.isOffer);
    const freshnessWarning =
      warningItems.length > 0
        ? `${warningItems.length} Zutat${warningItems.length === 1 ? '' : 'en'} (${warningItems
            .slice(0, 2)
            .map((w) => w.name)
            .join(', ')}${warningItems.length > 2 ? ' …' : ''}) ${warningItems.length === 1 ? 'liegt' : 'liegen'} über der idealen Frische-Dauer.`
        : undefined;

    const closedReason = getShopClosedReason(td, federalState);
    const closedDayWarning = closedReason
      ? `${closedReason}: Reguläre Supermärkte in DE sind geschlossen — bitte auf Vortag/Folgetag legen (außer verkaufsoffener Sonntag / Spätkauf).`
      : undefined;
    const specialHoursNote = getShopSpecialHoursNote(td) ?? undefined;

    return {
      id: `trip-${td}`,
      tripIndex: idx + 1,
      dateIso: td,
      dayLabel: formatShortGermanTripDate(td),
      reason,
      stores,
      itemKeys: itemsInTrip.map((it) => it.key),
      estimatedEur: Math.round(estimatedEur * 100) / 100,
      freshCount,
      pantryCount,
      coversFromIso: itemsInTrip.length > 0 ? coversFromIso : td,
      coversToIso: itemsInTrip.length > 0 ? coversToIso : td,
      ...(hasOfferItems ? { isOfferAligned: true } : {}),
      ...(isPinned ? { isUserPinned: true } : {}),
      ...(freshnessWarning ? { freshnessWarning } : {}),
      ...(closedDayWarning ? { closedDayWarning } : {}),
      ...(specialHoursNote ? { specialHoursNote } : {}),
    };
  });

  // Update trip index in item.plannedBuyLabel if helpful (clean label stays `Einkauf Mo 14.12.`)
  return {
    plannedShoppingList: updatedItems,
    shoppingTrips,
    shoppingSchedule: schedule,
  };
}

/**
 * Berechnet die Einkaufstage eines bestehenden Plans ohne Rezept-Änderung sofort neu
 * (z. B. wenn der Nutzer den Einkaufs-Rhythmus oder ein Datum verschiebt).
 */
export function rescheduleMealPlanShoppingTrips(params: {
  mealPlan: MealPlan;
  preferences: UserPreferences;
  calendarDays?: CalendarDayEntry[];
  offers?: WeeklyOffer[];
  shoppingSchedule: ShoppingScheduleConfig;
}): MealPlan {
  const { mealPlan, preferences, calendarDays = [], offers = [], shoppingSchedule } = params;
  const scheduled = scheduleShoppingTripsForPlan({
    days: mealPlan.days,
    plannedShoppingList: mealPlan.plannedShoppingList ?? [],
    preferences: { ...preferences, shoppingSchedule },
    calendarDays,
    offers,
    shoppingSchedule,
  });
  return {
    ...mealPlan,
    plannedShoppingList: scheduled.plannedShoppingList,
    shoppingTrips: scheduled.shoppingTrips,
    shoppingSchedule: scheduled.shoppingSchedule,
  };
}

function extractSlotBatchRestIngredients(sourceSlot: PlannedMealSlot): string[] {
  const fromUsed = sourceSlot.usedFromPantry.filter(
    (n) => Boolean(n && n.trim().length > 0 && !/\(übersprungen\)/i.test(n))
  );
  if (fromUsed.length > 0) return fromUsed.slice(0, 3);
  const fromDetails = (sourceSlot.ingredientDetails ?? [])
    .filter((d) => d.necessary && d.status !== 'optional')
    .map((d) => d.pantryMatchName || d.name)
    .filter((n) => Boolean(n && n.trim().length > 0));
  return fromDetails.slice(0, 3);
}

function stripTrailingSummarySegments(text: string): string {
  // Split strictly on " · " and also remove nested-parenthesis clauses like "nutzt Vorrat (Freilandeier (Gr. M), Champignons braun)".
  const segments = text.split(' · ');
  const kept: string[] = [];
  for (const rawSeg of segments) {
    const seg = rawSeg.trim();
    if (!seg) continue;
    if (/^(?:nutzt Vorrat|Angebot)\b/i.test(seg)) continue;
    if (/^(?:★\s*Favorit|älteres Angebot|\d+(?:,\d+)?\s*km(?:\s*~)?)\)?$/i.test(seg)) continue;
    // Heal previously corrupted entries where an inner ')' truncated "nutzt Vorrat (...)" and appended ", Foo), Foo)"
    const healed = seg
      .replace(/(?:,\s*[^,()]+?\)){2,}\s*$/g, '')
      .replace(/,\s*[^,(]+?\)\s*$/g, '')
      .trim();
    if (healed) kept.push(healed);
  }
  return kept.join(' · ');
}

export function refreshSlotWhyGoodForSummary(
  currentText: string | undefined,
  usedFromPantry: string[],
  matchedOffers: OfferRankResult[]
): string | undefined {
  if (!currentText) return currentText;
  const cleaned = stripTrailingSummarySegments(currentText);
  const parts = cleaned ? [cleaned] : [];
  if (usedFromPantry.length > 0) {
    parts.push(`nutzt Vorrat (${usedFromPantry.slice(0, 2).join(', ')})`);
  }
  if (matchedOffers.length > 0) {
    const top = matchedOffers[0];
    const flags: string[] = [];
    if (top.isFavoriteStore) flags.push('★ Favorit');
    if (typeof top.distanceKm === 'number') {
      flags.push(`${top.distanceKm.toFixed(1).replace('.', ',')} km${top.distanceIsStale ? ' ~' : ''}`);
    }
    if (top.isStaleOffer) flags.push('älteres Angebot');
    parts.push(
      `Angebot ${top.offer.store} (${top.offer.price.toFixed(2).replace('.', ',')} €${flags.length ? `, ${flags.join(', ')}` : ''})`
    );
  }
  return parts.join(' · ');
}

function syncBatchRestSlotsInDays(
  days: MealPlanDay[],
  options?: { allowFallbackToPrevMain?: boolean }
): MealPlanDay[] {
  const nextDays = [...days];
  for (let dIdx = 0; dIdx < nextDays.length; dIdx += 1) {
    const day = nextDays[dIdx];
    if (!day?.slots || day.slots.length === 0) continue;
    let dayDirty = false;
    const syncedSlots = day.slots.map((slot, slotIdx) => {
      const isBatch = Boolean(
        slot.isBatchLeftover ||
          slot.storeHint === 'Vorrat (Batch-Rest)' ||
          /\(Batch-Rest/i.test(slot.title)
      );
      if (!isBatch) return slot;
      const baseTitleLow = slot.title
        .replace(/\s*\((?:Batch-Rest|Rest(?:e)?(?: von .*)?)\)\s*$/i, '')
        .trim()
        .toLowerCase();
      const sameDayOtherTitles = new Set(
        day.slots!
          .filter((_, idx) => idx !== slotIdx)
          .map((s) => s.title.replace(/\s*\((?:Batch-Rest|Rest(?:e)?(?: von .*)?)\)\s*$/i, '').trim().toLowerCase())
      );
      const candidates: Array<{ src: PlannedMealSlot; dayIdx: number; dayLabel: string }> = [];
      for (const backOffset of [1, 2]) {
        const pIdx = dIdx - backOffset;
        if (pIdx < 0) continue;
        const prevDay = nextDays[pIdx];
        if (!prevDay?.slots) continue;
        const orderedPrev = [
          ...prevDay.slots.filter((s) => s.slotType === 'dinner'),
          ...prevDay.slots.filter((s) => s.slotType === 'lunch'),
        ];
        for (const ps of orderedPrev) {
          if (
            ps.isBatchLeftover ||
            ps.storeHint === 'Vorrat (Batch-Rest)' ||
            ps.storeHint === 'Vorrat (Meal-Prep)' ||
            /\(Batch-Rest/i.test(ps.title)
          ) {
            continue;
          }
          if (!isBatchReheatableDish(ps.title, ps.prepMinutes, ps.slotType, ps.isQuickAdd)) continue;
          candidates.push({ src: ps, dayIdx: pIdx, dayLabel: prevDay.day });
        }
      }
      const matchedExact =
        candidates.find(
          (c) =>
            c.src.title.replace(/\s*\((?:Batch-Rest|Rest(?:e)?(?: von .*)?)\)\s*$/i, '').trim().toLowerCase() ===
              baseTitleLow &&
            (!/von gestern/i.test(slot.title) || c.dayIdx === dIdx - 1)
        ) ??
        candidates.find(
          (c) =>
            c.src.title.replace(/\s*\((?:Batch-Rest|Rest(?:e)?(?: von .*)?)\)\s*$/i, '').trim().toLowerCase() ===
            baseTitleLow
        );
      const matchedSource =
        matchedExact ??
        (options?.allowFallbackToPrevMain
          ? candidates.find(
              (c) =>
                !sameDayOtherTitles.has(
                  c.src.title.replace(/\s*\((?:Batch-Rest|Rest(?:e)?(?: von .*)?)\)\s*$/i, '').trim().toLowerCase()
                )
            ) ?? candidates[0]
          : undefined);
      if (!matchedSource) return slot;
      const srcIngs = extractSlotBatchRestIngredients(matchedSource.src);
      dayDirty = true;
      const cleanSrc = matchedSource.src.title
        .replace(/\s*\((?:Batch-Rest|Rest(?:e)?(?: von .*)?)\)\s*$/i, '')
        .trim();
      const fromLabel = matchedSource.dayIdx === dIdx - 1 ? 'gestern' : matchedSource.dayLabel.slice(0, 2);
      return {
        ...slot,
        title: `${cleanSrc} (Batch-Rest von ${fromLabel})`,
        estimatedCostEur: 0,
        storeHint: 'Vorrat (Batch-Rest)',
        isBatchLeftover: true,
        buyItems: [],
        usedFromPantry: srcIngs,
        ingredientDetails: srcIngs.map((n) => ({
          name: n,
          amount: 'bereits vorgekocht',
          status: 'vorrat' as const,
          necessary: true,
        })),
        steps: [`Portion „${cleanSrc}“ schonend in Pfanne oder Topf erwärmen.`],
        sourceTitle: matchedSource.src.sourceTitle,
        sourceUrl: matchedSource.src.sourceUrl,
        nutrients: matchedSource.src.nutrients,
      };
    });
    if (dayDirty) {
      nextDays[dIdx] = recomputeDayFromSlots({ ...day, slots: syncedSlots });
    }
  }
  return nextDays;
}

export function sanitizeMealPlan(
  plan: MealPlan | undefined | null,
  fallbackTodayIso?: string,
  defaultServings = 1
): MealPlan {
  const safeToday = normalizeIsoDate(fallbackTodayIso);
  const safeDefaultServings = Math.max(1, Math.min(12, Math.round(defaultServings || 1)));
  if (!plan || typeof plan !== 'object') {
    return {
      weekKey: safeToday,
      weekSummary: 'Noch kein Wochenplan aktiv.',
      detourRecommendation: '',
      estimatedTotalEur: 0,
      days: [],
      plannedShoppingList: [],
    };
  }
  const rawDays = Array.isArray(plan.days) ? plan.days : [];
  const days: MealPlanDay[] = rawDays
    .filter((d): d is MealPlanDay => Boolean(d && typeof d === 'object'))
    .map((d, idx) => {
      const safeDateIso = normalizeIsoDate(d.dateIso, addDaysIso(safeToday, idx));
      const dt = new Date(`${safeDateIso}T12:00:00Z`);
      const fallbackDayName = GERMAN_WEEKDAYS[dt.getUTCDay()] || 'Tag';
      const resolvedDayServings = Number.isFinite(Number(d.servings))
        ? Math.max(1, Number(d.servings))
        : safeDefaultServings;
      const safeSlots: PlannedMealSlot[] | undefined = Array.isArray(d.slots)
        ? d.slots
            .filter((sl): sl is PlannedMealSlot => Boolean(sl && typeof sl === 'object'))
            .map((sl, slIdx) => ({
              ...sl,
              id: typeof sl.id === 'string' && sl.id ? sl.id : `pslot-${safeDateIso}-${slIdx}`,
              slotId: typeof sl.slotId === 'string' && sl.slotId ? sl.slotId : 'dinner',
              slotType: sl.slotType || 'dinner',
              label: typeof sl.label === 'string' && sl.label ? sl.label : 'Mahlzeit',
              time: typeof sl.time === 'string' && sl.time ? sl.time : '18:30',
              iconKey: sl.iconKey || 'utensils',
              title: typeof sl.title === 'string' ? sl.title : '',
              prepTime: typeof sl.prepTime === 'string' ? sl.prepTime : '',
              prepMinutes: Number.isFinite(Number(sl.prepMinutes)) ? Math.max(0, Number(sl.prepMinutes)) : 20,
              servings: Number.isFinite(Number(sl.servings))
                ? Math.max(1, Number(sl.servings))
                : resolvedDayServings,
              estimatedCostEur: Number.isFinite(Number(sl.estimatedCostEur))
                ? Math.max(0, Number(sl.estimatedCostEur))
                : 0,
              storeHint: typeof sl.storeHint === 'string' ? sl.storeHint : 'Vorrat',
              whyGoodForSlot: typeof sl.whyGoodForSlot === 'string' ? sl.whyGoodForSlot : '',
              usedFromPantry: Array.isArray(sl.usedFromPantry) ? sl.usedFromPantry.filter(Boolean) : [],
              buyItems: Array.isArray(sl.buyItems) ? sl.buyItems.filter(Boolean) : [],
              ingredientDetails: Array.isArray(sl.ingredientDetails) ? sl.ingredientDetails : [],
              ...(Array.isArray(sl.customIngredients)
                ? {
                    customIngredients: sl.customIngredients
                      .filter((ci): ci is CustomDishIngredient => Boolean(ci && typeof ci.name === 'string' && ci.name.trim()))
                      .map((ci) => ({
                        name: ci.name.trim(),
                        ...(typeof ci.amount === 'string' && ci.amount.trim() ? { amount: ci.amount.trim() } : {}),
                      })),
                  }
                : {}),
              ...(sl.consumptionStatus === 'planned' ||
              sl.consumptionStatus === 'eaten' ||
              sl.consumptionStatus === 'skipped' ||
              sl.consumptionStatus === 'ate_other'
                ? { consumptionStatus: sl.consumptionStatus }
                : {}),
              ...(typeof sl.actualEatenTitle === 'string' && sl.actualEatenTitle.trim()
                ? { actualEatenTitle: sl.actualEatenTitle.trim() }
                : {}),
              ...(typeof sl.pantryDeducted === 'boolean' ? { pantryDeducted: sl.pantryDeducted } : {}),
              steps: Array.isArray(sl.steps) ? sl.steps.filter(Boolean) : [],
            }))
        : undefined;
      return {
        ...d,
        day: typeof d.day === 'string' && d.day.trim() ? d.day : fallbackDayName,
        dateIso: safeDateIso,
        mealTitle: typeof d.mealTitle === 'string' ? d.mealTitle : '',
        prepTime: typeof d.prepTime === 'string' ? d.prepTime : '',
        servings: resolvedDayServings,
        estimatedCostEur: Number.isFinite(Number(d.estimatedCostEur))
          ? Math.max(0, Number(d.estimatedCostEur))
          : 0,
        storeHint: typeof d.storeHint === 'string' ? d.storeHint : 'Vorrat',
        usedFromPantry: Array.isArray(d.usedFromPantry) ? d.usedFromPantry.filter(Boolean) : [],
        buyItems: Array.isArray(d.buyItems) ? d.buyItems.filter(Boolean) : [],
        ...(safeSlots !== undefined ? { slots: safeSlots } : {}),
        ...(d.planStatus === 'active' || d.planStatus === 'draft' ? { planStatus: d.planStatus } : {}),
        ...(typeof d.planCycleId === 'string' && d.planCycleId.trim() ? { planCycleId: d.planCycleId } : {}),
      };
    });
  const totalEur = Number.isFinite(Number(plan.estimatedTotalEur))
    ? Math.max(0, Number(plan.estimatedTotalEur))
    : Math.round(days.reduce((s, d) => s + d.estimatedCostEur, 0) * 100) / 100;
  return {
    ...plan,
    weekKey:
      typeof plan.weekKey === 'string' && plan.weekKey.trim()
        ? plan.weekKey.trim().slice(0, 10)
        : days[0]?.dateIso || safeToday,
    weekSummary: typeof plan.weekSummary === 'string' ? plan.weekSummary : '',
    detourRecommendation: typeof plan.detourRecommendation === 'string' ? plan.detourRecommendation : '',
    estimatedTotalEur: totalEur,
    days,
    plannedShoppingList: Array.isArray(plan.plannedShoppingList) ? plan.plannedShoppingList : [],
    ...(Array.isArray(plan.shoppingTrips) ? { shoppingTrips: plan.shoppingTrips } : {}),
    ...(plan.shoppingSchedule && typeof plan.shoppingSchedule === 'object'
      ? { shoppingSchedule: plan.shoppingSchedule }
      : {}),
    ...(Array.isArray(plan.skippedBuyKeys) ? { skippedBuyKeys: plan.skippedBuyKeys } : {}),
    ...(Array.isArray(plan.mustIncludePantryIds) ? { mustIncludePantryIds: plan.mustIncludePantryIds } : {}),
    ...(Array.isArray(plan.unschedulablePantryIds) ? { unschedulablePantryIds: plan.unschedulablePantryIds } : {}),
    ...(plan.offerOverrides && typeof plan.offerOverrides === 'object'
      ? { offerOverrides: plan.offerOverrides }
      : {}),
    reviewStatus: plan.reviewStatus === 'draft' || plan.reviewStatus === 'confirmed' ? plan.reviewStatus : undefined,
    confirmedAt: typeof plan.confirmedAt === 'string' ? plan.confirmedAt : undefined,
    ...(plan.hasUnappliedShoppingDiff ? { hasUnappliedShoppingDiff: true } : {}),
    ...(Array.isArray(plan.reservedRecipesSnapshot) ? { reservedRecipesSnapshot: plan.reservedRecipesSnapshot } : {}),
    ...(Array.isArray(plan.reservedWarnings) ? { reservedWarnings: plan.reservedWarnings } : {}),
    ...(Array.isArray(plan.unassignedReservedIds) ? { unassignedReservedIds: plan.unassignedReservedIds } : {}),
    ...(typeof plan.offersMatchedWindowCount === 'number'
      ? { offersMatchedWindowCount: plan.offersMatchedWindowCount }
      : {}),
  };
}

function isBatchReheatableDish(
  title: string,
  prepMinutes: number | undefined,
  slotType: MealSlotType,
  isQuickAdd?: boolean
): boolean {
  if (slotType === 'breakfast' || slotType === 'snack' || isQuickAdd) {
    return false;
  }
  if (
    /stulle|\bbrot\b|toast|sandwich|wrap|salat\b|romana|bowl|omelette|rührei|spiegelei|porridge|overnight|quark|joghurt|müsli|cornflakes|avocado|brotzeit|knäckebrot|baguette|ciabatta/i.test(
      title
    )
  ) {
    return false;
  }
  if (
    prepMinutes !== undefined &&
    prepMinutes <= 12 &&
    !/(eintopf|suppe|curry|dal|bolognese|soße|sauce|auflauf|pfanne|reis|pasta|spaghetti|püree|gulasch|chili)/i.test(
      title
    )
  ) {
    return false;
  }
  return true;
}

function inferRecipeCoreBase(rec: {
  title: string;
  ingredients?: Array<{ name: string }>;
  isConvenienceMeal?: boolean;
}): string {
  const hay = [rec.title, ...(rec.ingredients ?? []).slice(0, 3).map((i) => i.name)].join(' ').toLowerCase();
  if (/linsen/.test(hay)) return 'linsen';
  if (/kartoffel|püree/.test(hay)) return 'kartoffeln';
  if (/spaghetti|pasta|penne|fusilli|nudeln|ramen|udon/.test(hay)) return 'pasta';
  if (/\breis\b|jasmin|basmati|risotto/.test(hay)) return 'reis';
  if (/stulle|brot|toast|sandwich|wrap|ciabatta|baguette/.test(hay)) return 'brot';
  if (/rührei|spiegelei|omelette|frittata|shakshuka/.test(hay)) return 'ei';
  if (/lachs|fisch|thunfisch|hähnchen|pute|schinken|hackfleisch|wurst|speck|bacon/.test(hay)) return 'fleisch_fisch';
  if (/tofu|edamame|kichererbse/.test(hay)) return 'huelsen_tofu';
  if (/porridge|hafer|müsli|quark|joghurt/.test(hay)) return 'hafer_joghurt';
  if (rec.isConvenienceMeal || /tiefkühlpizza|tk-pizza|flammkuchen|tk-lasagne|tk-gemüse/i.test(hay)) return 'fertiggericht';
  return 'gemischt';
}

const CUISINE_FAMILY_LABELS: Record<string, string> = {
  italienisch: 'Italienisch',
  asiatisch: 'Asiatisch',
  orientalisch: 'Orientalisch',
  mexikanisch: 'Mexikanisch',
  mediterran: 'Mediterran',
  franzoesisch: 'Französisch',
  amerikanisch: 'Amerikanisch',
  deutsch: 'Deutsch',
  international: 'International',
};

const DISH_FORMAT_LABELS: Record<string, string> = {
  suppe_eintopf: 'Suppe/Eintopf',
  curry: 'Curry',
  ofen_auflauf: 'Ofen/Auflauf',
  bowl_salat: 'Bowl/Salat',
  pasta_nudel: 'Pasta/Nudeln',
  pfanne_wok: 'Pfanne/Wok',
  brot_wrap: 'Brot/Wrap',
  eiergericht: 'Eiergericht',
  suess_porridge: 'Süß/Porridge',
  sonstiges: 'Sonstiges',
};

function inferRecipeCuisineFamily(
  rec: Pick<RecipeCard, 'title'> & { cuisine?: string; ingredients?: Array<{ name: string }> }
): string {
  const hay = [rec.cuisine ?? '', rec.title, ...(rec.ingredients ?? []).slice(0, 4).map((i) => i.name)]
    .join(' ')
    .toLowerCase();
  if (/italien|pasta|spaghetti|penne|fusilli|risotto|pesto|lasagne|bolognese|carbonara|caprese|gnocchi|pizza|minestrone|ciabatta|parmesan/.test(hay)) {
    return 'italienisch';
  }
  if (/asia|japan|korea|thai|china|vietnam|ramen|udon|wok|teriyaki|soja|kimchi|miso|gyoza|gochujang|sesam|pak choi|curry|kokosmilch|erdnuss/.test(hay)) {
    return 'asiatisch';
  }
  if (/orient|türk|arab|liban|indisch|shakshuka|hummus|falafel|couscous|kichererbse|kreuzkümmel|tajine|\bdal\b|tikka|masala|naan/.test(hay)) {
    return 'orientalisch';
  }
  if (/mexik|taco|burrito|quesadilla|chili con|chili sin|fajita|guacamole|enchilada|salsa|kidneybohne|tortilla/.test(hay)) {
    return 'mexikanisch';
  }
  if (/mediterran|griech|span|feta|olive|tzatziki|ratatouille|paella|halloumi|zucchini|aubergine/.test(hay)) {
    return 'mediterran';
  }
  if (/franz|flammkuchen|quiche|gratin|croque|baguette|crêpe|brie|camembert/.test(hay)) {
    return 'franzoesisch';
  }
  if (/amerika|burger|mac and cheese|coleslaw|pancake|bbq|pulled|hot dog|sandwich/.test(hay)) {
    return 'amerikanisch';
  }
  if (/deutsch|klassisch|hausmann|eintopf|bratkartoffel|kartoffelsalat|spätzle|maultasch|kohl|frikadelle|gulasch|schnitzel|stulle|brotzeit|bäuer/.test(hay)) {
    return 'deutsch';
  }
  return 'international';
}

function inferRecipeDishFormat(
  rec: Pick<RecipeCard, 'title'> & { isQuickSnack?: boolean; ingredients?: Array<{ name: string }> }
): string {
  const hay = [rec.title, ...(rec.ingredients ?? []).slice(0, 3).map((i) => i.name)].join(' ').toLowerCase();
  if (/suppe|eintopf|ramen|pho|minestrone|\bdal\b|chili|gulasch|brühe|linsentopf|gemüsetopf|topf/.test(hay)) {
    return 'suppe_eintopf';
  }
  if (/curry|tikka|masala|korma/.test(hay)) return 'curry';
  if (/auflauf|gratin|lasagne|ofen|blech|quiche|pizza|flammkuchen|überbacken|gebacken|tarte/.test(hay)) {
    return 'ofen_auflauf';
  }
  if (/bowl|salat|poke|buddha/.test(hay)) return 'bowl_salat';
  if (/pasta|spaghetti|penne|fusilli|tagliatelle|nudel|udon|\bmac\b|gnocchi|tortellini|spätzle|maultasch/.test(hay)) {
    return 'pasta_nudel';
  }
  if (/pfanne|wok|stir[- ]?fry|bratkartoffel|bratreis|geschnetzeltes|ragout/.test(hay)) {
    return 'pfanne_wok';
  }
  if (/wrap|stulle|brot|toast|sandwich|burger|taco|burrito|quesadilla|baguette|ciabatta|brötchen|panini/.test(hay)) {
    return 'brot_wrap';
  }
  if (/rührei|spiegelei|omelette|frittata|shakshuka|strammer max|eierspeis/.test(hay)) {
    return 'eiergericht';
  }
  if (/porridge|hafer|müsli|overnight|joghurt|quark|pancake|waffel|french toast|crêpe|grießbrei/.test(hay)) {
    return 'suess_porridge';
  }
  return 'sonstiges';
}

export interface MealPlanVarietyAudit {
  totalMainSlots: number;
  uniqueMainDishes: number;
  duplicateMainTitles: string[];
  uniqueCuisines: number;
  cuisineLabels: string[];
  uniqueFormats: number;
  formatLabels: string[];
  uniqueBases: number;
  consecutiveSameBasePairs: number;
  consecutiveSameCuisinePairs: number;
  consecutiveSameFormatPairs: number;
  breakfastTotalSlots: number;
  breakfastUniqueCount: number;
  consecutiveSameBreakfastPairs: number;
  score: number;
  summary: string;
  warnings: string[];
}

function isBatchRestSlot(slot: PlannedMealSlot): boolean {
  return Boolean(
    slot.isBatchLeftover ||
      slot.storeHint === 'Vorrat (Batch-Rest)' ||
      slot.storeHint === 'Vorrat (Meal-Prep)' ||
      /\((?:Batch-Rest|Meal-Prep)\)/i.test(slot.title)
  );
}

/**
 * Deterministic audit of meal-plan variety (dishes, cuisines, formats, bases, breakfasts).
 * Planned Batch-Rest slots are intentionally excluded from duplicate-dish penalties.
 */
export function auditMealPlanVariety(mealPlan: MealPlan): MealPlanVarietyAudit {
  const mainTitleCounts = new Map<string, { display: string; count: number }>();
  const cuisineSet = new Set<string>();
  const formatSet = new Set<string>();
  const baseSet = new Set<string>();
  const breakfastTitles = new Set<string>();

  let totalMainSlots = 0;
  let breakfastTotalSlots = 0;
  let consecutiveSameBasePairs = 0;
  let consecutiveSameCuisinePairs = 0;
  let consecutiveSameFormatPairs = 0;
  let consecutiveSameBreakfastPairs = 0;

  let prevDayBases = new Set<string>();
  let prevDayCuisines = new Set<string>();
  let prevDayFormats = new Set<string>();
  let prevDayBreakfasts = new Set<string>();

  for (const day of mealPlan.days ?? []) {
    const slots = (day.slots ?? []).filter((s) => s.title && s.title.trim().length > 0);
    if (slots.length === 0) {
      prevDayBases = new Set<string>();
      prevDayCuisines = new Set<string>();
      prevDayFormats = new Set<string>();
      prevDayBreakfasts = new Set<string>();
      continue;
    }

    const dayBases = new Set<string>();
    const dayCuisines = new Set<string>();
    const dayFormats = new Set<string>();
    const dayBreakfasts = new Set<string>();

    for (const slot of slots) {
      if (isBatchRestSlot(slot)) continue;
      const normalizedTitle = slot.title.trim().toLowerCase();
      const synth = {
        title: slot.title,
        ingredients: (slot.ingredientDetails ?? []).map((d) => ({ name: d.name })),
      };

      if (slot.slotType === 'breakfast') {
        breakfastTotalSlots += 1;
        breakfastTitles.add(normalizedTitle);
        dayBreakfasts.add(normalizedTitle);
        continue;
      }

      if (slot.slotType === 'lunch' || slot.slotType === 'dinner') {
        totalMainSlots += 1;
        const entry = mainTitleCounts.get(normalizedTitle);
        if (entry) entry.count += 1;
        else mainTitleCounts.set(normalizedTitle, { display: slot.title.trim(), count: 1 });

        const base = inferRecipeCoreBase(synth);
        const cuisine = inferRecipeCuisineFamily(synth);
        const format = inferRecipeDishFormat(synth);

        if (base !== 'gemischt') {
          baseSet.add(base);
          dayBases.add(base);
        }
        cuisineSet.add(cuisine);
        if (cuisine !== 'international') {
          dayCuisines.add(cuisine);
        }
        formatSet.add(format);
        if (format !== 'sonstiges') {
          dayFormats.add(format);
        }
      }
    }

    if (Array.from(dayBases).some((b) => prevDayBases.has(b))) {
      consecutiveSameBasePairs += 1;
    }
    if (Array.from(dayCuisines).some((c) => prevDayCuisines.has(c))) {
      consecutiveSameCuisinePairs += 1;
    }
    if (Array.from(dayFormats).some((f) => prevDayFormats.has(f))) {
      consecutiveSameFormatPairs += 1;
    }
    if (Array.from(dayBreakfasts).some((bf) => prevDayBreakfasts.has(bf))) {
      consecutiveSameBreakfastPairs += 1;
    }

    prevDayBases = dayBases;
    prevDayCuisines = dayCuisines;
    prevDayFormats = dayFormats;
    prevDayBreakfasts = dayBreakfasts;
  }

  const duplicateMainTitles = Array.from(mainTitleCounts.values())
    .filter((v) => v.count >= 2)
    .map((v) => `${v.display} (${v.count}×)`);
  const uniqueMainDishes = mainTitleCounts.size;
  const cuisineLabels = Array.from(cuisineSet).map((k) => CUISINE_FAMILY_LABELS[k] ?? k);
  const formatLabels = Array.from(formatSet).map((k) => DISH_FORMAT_LABELS[k] ?? k);

  const rawScore =
    100 -
    duplicateMainTitles.length * 16 -
    consecutiveSameBasePairs * 7 -
    consecutiveSameCuisinePairs * 5 -
    consecutiveSameFormatPairs * 5 -
    consecutiveSameBreakfastPairs * 4;
  const score = Math.max(0, Math.min(100, rawScore));

  const warnings: string[] = [];
  if (duplicateMainTitles.length > 0) {
    warnings.push(`Doppelt geplant: ${duplicateMainTitles.slice(0, 3).join(', ')}`);
  }
  if (consecutiveSameCuisinePairs >= 2) {
    warnings.push(`${consecutiveSameCuisinePairs}× gleiche Küche an Folgetagen`);
  }
  if (consecutiveSameFormatPairs >= 2) {
    warnings.push(`${consecutiveSameFormatPairs}× gleiche Gerichtsart an Folgetagen`);
  }
  if (consecutiveSameBasePairs >= 2) {
    warnings.push(`${consecutiveSameBasePairs}× gleiche Hauptbasis an Folgetagen`);
  }
  if (consecutiveSameBreakfastPairs >= 2) {
    warnings.push(`${consecutiveSameBreakfastPairs}× gleiches Frühstück direkt hintereinander`);
  }

  const summaryParts = [`${uniqueMainDishes} Gerichte`];
  if (cuisineSet.size > 0) summaryParts.push(`${cuisineSet.size} Küchen`);
  if (formatSet.size > 0) summaryParts.push(`${formatSet.size} Arten`);

  return {
    totalMainSlots,
    uniqueMainDishes,
    duplicateMainTitles,
    uniqueCuisines: cuisineSet.size,
    cuisineLabels,
    uniqueFormats: formatSet.size,
    formatLabels,
    uniqueBases: baseSet.size,
    consecutiveSameBasePairs,
    consecutiveSameCuisinePairs,
    consecutiveSameFormatPairs,
    breakfastTotalSlots,
    breakfastUniqueCount: breakfastTitles.size,
    consecutiveSameBreakfastPairs,
    score,
    summary: summaryParts.join(' · '),
    warnings,
  };
}

export function generateGuidedMealPlan(rawInput: GuidedPlanInput): MealPlan {
  const safeTodayIso = normalizeIsoDate(rawInput.todayIso);
  const safeStartDateIso = normalizeIsoDate(rawInput.startDateIso, safeTodayIso);
  const input: GuidedPlanInput = {
    ...rawInput,
    startDateIso: safeStartDateIso,
    todayIso: safeTodayIso,
  };
  const daysCount = Math.max(1, Math.min(28, Math.round(Number(input.planDaysCount) || 7)));
  const rawBudget = Number(input.planBudgetEur);
  const planBudgetEur =
    daysCount === 1
      ? Number.isFinite(rawBudget)
        ? Math.max(0, rawBudget)
        : 10
      : Math.max(5, rawBudget || 45);
  const slotConfigs = (input.slotConfigs && input.slotConfigs.length > 0
    ? input.slotConfigs
    : input.preferences.mealSlots && input.preferences.mealSlots.length > 0
      ? input.preferences.mealSlots
      : DEFAULT_MEAL_SLOTS
  ).filter((s) => s.enabled);
  const workSchedule = input.workSchedule ?? input.preferences.workSchedule ?? DEFAULT_WORK_SCHEDULE;
  const isFlexibleLifestyle = workSchedule.preset === 'flexible_focus';
  const scenario: PlanScenarioKey =
    input.scenario ??
    (input.goals?.focusBatchMode
      ? 'batch_focus'
      : input.preferences.strictBudgetEnforcement || input.goals?.tightBudgetMode
        ? 'strict_budget'
        : 'balanced_pantry');

  const goals: GuidedPlanGoals = {
    prioritizePantry:
      input.goals?.prioritizePantry ??
      (scenario === 'empty_fridge' ||
        scenario === 'strict_budget' ||
        Boolean(input.goals?.tightBudgetMode) ||
        Boolean(input.preferences.strictBudgetEnforcement)),
    prioritizeOffersAndFavorites: input.goals?.prioritizeOffersAndFavorites ?? true,
    balanceDailyNutrients: input.goals?.balanceDailyNutrients ?? true,
    includeBatchLeftovers:
      input.goals?.includeBatchLeftovers ??
      Boolean(input.preferences.planLeftovers || scenario === 'batch_focus'),
    strictCheapOffersOnly: input.goals?.strictCheapOffersOnly ?? true,
    tightBudgetMode:
      input.goals?.tightBudgetMode ??
      (scenario === 'strict_budget' || Boolean(input.preferences.strictBudgetEnforcement)),
    focusBatchMode: input.goals?.focusBatchMode ?? scenario === 'batch_focus',
  };

  const nutritionFocus: NutritionFocus =
    scenario === 'high_protein'
      ? 'high_protein'
      : scenario === 'strict_budget'
        ? 'budget_comfort'
        : input.preferences.nutritionFocus ?? 'balanced';
  const dishwashing = input.preferences.dishwashingTolerance ?? 'balanced';
  const morningHabit = input.preferences.morningHabit ?? 'quick_sweet';
  const weeklyRepeatLimit = Math.max(1, input.preferences.weeklyRepeatLimit ?? 2);
  const diversityFocus: DiversityFocus =
    input.diversityFocus ?? input.preferences.diversityFocus ?? 'main';
  const strictBudgetEnforced =
    Boolean(input.preferences.strictBudgetEnforcement) ||
    scenario === 'strict_budget' ||
    Boolean(input.goals?.tightBudgetMode && scenario !== 'empty_fridge');

  const stapleAdvisories = evaluatePlanStapleAdvisories({
    stapleRules: input.stapleRules ?? [],
    inventory: input.inventory,
    offers: input.offers,
    preferences: input.preferences,
    todayIso: input.todayIso,
    strictCheapOffersOnly: goals.strictCheapOffersOnly,
  });
  const waitingStapleNames = stapleAdvisories
    .filter((a) => a.status === 'waiting_for_offer')
    .map((a) => a.name);
  const cheapOfferStapleNames = stapleAdvisories
    .filter((a) => a.status === 'buy_offer_now')
    .map((a) => a.name);

  const calByDate = new Map(input.calendarDays.map((c) => [c.dateIso, c]));
  // Compute the earliest open shopping date from max(startDateIso, todayIso) so days before shopping
  // (e.g. today on a holiday or Sunday) strongly enforce pantry-only (0-buy) cookable recipes.
  const effectiveShopSchedule = input.shoppingSchedule ?? input.preferences.shoppingSchedule;
  const earliestShopSearchIso = input.startDateIso >= safeTodayIso ? input.startDateIso : safeTodayIso;
  let firstOpenShopDateIso = earliestShopSearchIso;
  for (let offset = 0; offset < Math.max(14, daysCount + 7); offset += 1) {
    const candIso = addDaysIso(earliestShopSearchIso, offset);
    if (getShopClosedReason(candIso, input.preferences.federalState)) continue;
    const calCand = calByDate.get(candIso);
    if (calCand && (calCand.dayMode === 'away' || calCand.skipStorageConsumption)) continue;
    if (
      effectiveShopSchedule?.mode === 'custom_days' &&
      (effectiveShopSchedule.customTripDates?.length ?? 0) > 0
    ) {
      const validCustom = effectiveShopSchedule.customTripDates!
        .filter((d) => d >= earliestShopSearchIso && !getShopClosedReason(d, input.preferences.federalState))
        .sort();
      if (validCustom[0]) {
        firstOpenShopDateIso = validCustom[0];
        break;
      }
    }
    firstOpenShopDateIso = candIso;
    break;
  }
  const closedShopDates = new Set<string>();
  for (let i = 0; i < daysCount; i += 1) {
    const dIso = addDaysIso(input.startDateIso, i);
    if (dIso < firstOpenShopDateIso) {
      closedShopDates.add(dIso);
    }
  }
  const dislikeTerms = (input.preferences.dislikes || '')
    .split(/[,;\n/]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 2);

  const urgentSet = new Set(
    input.inventory
      .filter((i) => !isLongLifeCondimentItem(i) && isItemUrgentOrCriticalFood(i, { refIso: safeTodayIso }))
      .map((i) => i.name.toLowerCase())
  );
  const soonSet = new Set(
    input.inventory
      .filter((i) => !isLongLifeCondimentItem(i) && !isShelfStableNonCriticalItem(i) && i.status === 'Bald (diese Woche)')
      .map((i) => i.name.toLowerCase())
  );
  const perishableExpiryByLowerName = new Map<string, string>();
  for (const invItem of input.inventory) {
    if (invItem.quantity <= 0) continue;
    if (isLongLifeCondimentItem(invItem) || isShelfStableNonCriticalItem(invItem)) continue;
    const effExp = getEffectiveItemExpiryIso(invItem);
    if (!effExp || effExp < safeTodayIso) continue;
    const key = invItem.name.trim().toLowerCase();
    const prev = perishableExpiryByLowerName.get(key);
    if (!prev || effExp < prev) perishableExpiryByLowerName.set(key, effExp);
  }

  const mustIncludeIds = Array.from(new Set((input.mustIncludePantryIds ?? []).filter(Boolean)));
  const mustIncludeSet = new Set(mustIncludeIds);
  const mustIncludeItems = input.inventory.filter((i) => mustIncludeSet.has(i.id) && i.quantity > 0);
  const skippedBuyKeys = Array.from(new Set((input.skippedBuyKeys ?? []).filter(Boolean)));
  const skippedBuyKeySet = new Set(skippedBuyKeys);
  const offerOverrides = input.offerOverrides;

  // Separate hard bans (never / active snooze) from weekly limits (max_per_week)
  const hardExclusionRules = input.excludedRules.filter(
    (r) => r.mode !== 'max_per_week' && isExclusionActiveOn(r, input.todayIso)
  );
  const maxPerWeekRules = input.excludedRules.filter(
    (r) => r.mode === 'max_per_week' && (r.maxPerWeek ?? 1) >= 1
  );

  // Use curated recipes from RECIPE_CATALOG only (never generate synthetic Frankenstein meals)
  const fullCatalog: RecipeCard[] = [...RECIPE_CATALOG];

  const matchesHardExclusionOrDislike = (rec: RecipeCard): boolean => {
    const text = [rec.title, rec.summary, ...rec.ingredients.map((i) => i.name)];
    if (findMatchingExclusions(text, hardExclusionRules, input.todayIso).length > 0) return true;
    if (
      hardExclusionRules.some((rule) =>
        rec.ingredients.some((ing) => matchesWithSynonyms(rule.itemName, ing.name))
      )
    ) {
      return true;
    }
    if (dislikeTerms.some((term) => matchesDislikeTerm(term, text, rec.ingredients))) {
      return true;
    }
    return false;
  };

  const convenienceMode = input.preferences.convenienceMode ?? 'busy_only';
  const strictPool = fullCatalog.filter((rec) => {
    if (convenienceMode === 'off' && rec.isConvenienceMeal) return false;
    if (!recipeMatchesDiet(rec, input.preferences.diet)) return false;
    if (!recipeMatchesDietaryTags(rec, input.preferences.dietaryTags)) return false;
    if (!recipeMatchesEquipment(rec, input.equipment)) return false;
    if (matchesHardExclusionOrDislike(rec)) return false;
    return true;
  });

  // Fallback if user disabled almost everything: relax equipment first, keep diet + allergies + bans!
  const dietSafeFallback = fullCatalog.filter((rec) => {
    if (convenienceMode === 'off' && rec.isConvenienceMeal) return false;
    if (!recipeMatchesDiet(rec, input.preferences.diet)) return false;
    if (!recipeMatchesDietaryTags(rec, input.preferences.dietaryTags)) return false;
    if (matchesHardExclusionOrDislike(rec)) return false;
    return true;
  });

  const poolBase =
    strictPool.length > 0
      ? strictPool
      : dietSafeFallback.length > 0
        ? dietSafeFallback
        : RECIPE_CATALOG;

  const lookupCache = createPlannerLookupCache(
    input.inventory,
    input.offers,
    input.preferences,
    input.todayIso
  );
  const fullPoolLookup = new Map<string, RecipeCard>(
    fullCatalog.map((r) => [r.title.trim().toLowerCase(), r])
  );
  const recipeTextLowerById = new Map<string, string>(
    fullCatalog.map((r) => [
      r.id,
      [r.title, r.summary, ...r.ingredients.map((ing) => ing.name)].join(' ').toLowerCase(),
    ])
  );
  const slotPoolBySlotId = new Map<string, RecipeCard[]>();
  for (const s of slotConfigs) {
    const filtered = poolBase.filter((r) => recipeMatchesSlot(r, s));
    slotPoolBySlotId.set(s.id, filtered.length > 0 ? filtered : poolBase);
  }
  const prefFitCache = new Map<string, number>();

  const orderedSlots = [...slotConfigs].sort((a, b) => a.time.localeCompare(b.time));
  const selectionOrder = [
    ...orderedSlots.filter((s) => s.slotType !== 'dinner'),
    ...orderedSlots.filter((s) => s.slotType === 'dinner'),
  ];

  const extractBatchRestIngredients = (sourceSlot: PlannedMealSlot): string[] => {
    const fromUsed = sourceSlot.usedFromPantry.filter((n) => Boolean(n && n.trim().length > 0));
    if (fromUsed.length > 0) return fromUsed.slice(0, 3);
    const fromDetails = (sourceSlot.ingredientDetails ?? [])
      .filter((d) => d.necessary && d.status !== 'optional')
      .map((d) => d.pantryMatchName || d.name)
      .filter((n) => Boolean(n && n.trim().length > 0));
    return fromDetails.slice(0, 3);
  };

  function buildReconciledWeek(rawDays: MealPlanDay[], skipDisplayMetadata = false): {
    days: MealPlanDay[];
    plannedShoppingList: PlannedShoppingItem[];
    totalCost: number;
    totalUsedOffers: number;
    hasStaleDistances: boolean;
    hasStaleOffersUsed: boolean;
    weekAppliedOccasions: Set<string>;
    rescuedUrgentSeen: Set<string>;
    remainingUses: Map<string, number>;
    purchasedPackages: Map<string, PurchasedPackageEntry>;
  } {
    const remainingUses = buildInventoryUsesLedger(input.inventory);
    const purchasedPackages = new Map<string, PurchasedPackageEntry>();
    const shoppingLedger = new Map<string, PlannedShoppingItem>();
    const activeBatchKeyByBuyKey = new Map<string, string>();
    let totalUsedOffers = 0;
    let hasStaleDistances = false;
    let hasStaleOffersUsed = false;
    const weekAppliedOccasions = new Set<string>();
    const rescuedUrgentSeen = new Set<string>();

    const nextDays = rawDays.map((day) => {
      if (!day.slots || day.slots.length === 0) return day;

      const updatedSlots = day.slots.map((slot) => {
        if (slot.consumptionStatus === 'skipped' || slot.consumptionStatus === 'ate_other' || slot.consumptionStatus === 'eaten') {
          return {
            ...slot,
            estimatedCostEur: 0,
            buyItems: [],
          };
        }
        if (slot.storeHint === 'Vorrat (Meal-Prep)' || slot.storeHint === 'Vorrat (Batch-Rest)') {
          return slot;
        }
        const hasCustomIngs = Array.isArray(slot.customIngredients) && slot.customIngredients.length > 0;
        const matched = hasCustomIngs ? undefined : fullPoolLookup.get(slot.title.trim().toLowerCase());
        const pseudoRecipe: RecipeCard = matched ?? {
          id: `reconcile-${slot.id}`,
          title: slot.title,
          cuisine: input.preferences.cuisines[0] ?? 'Alltag',
          prepTime: slot.prepTime || `${slot.prepMinutes || 20} Min.`,
          prepMinutes: slot.prepMinutes || 20,
          servings: slot.servings || 1,
          estimatedExtraCostEur: slot.estimatedCostEur || 0,
          dietTags: ['Alles (ausgewogen & günstig)'],
          mealTypes: [slot.slotType === 'breakfast' ? 'breakfast' : slot.slotType === 'snack' ? 'snack' : 'dinner'],
          summary: slot.whyGoodForSlot,
          ingredients: hasCustomIngs
            ? slot.customIngredients!.map((ci) => ({
                name: ci.name,
                amount: ci.amount || 'nach Bedarf',
                amountNoScale: ci.amount || 'nach Bedarf',
                status: 'fehlt' as const,
              }))
            : (slot.ingredientDetails ?? []).map((d) => ({
                name: d.name,
                amount: d.amount || '',
                amountNoScale: d.amount || '',
                status: d.status === 'optional' ? ('optional_weggelassen' as const) : ('fehlt' as const),
              })),
          steps: slot.steps ?? [],
          usedIngredients: slot.usedFromPantry,
          missingIngredients: slot.buyItems,
          requiredEquipment: [],
          equipmentNotes: '',
          sourceTitle: slot.sourceTitle ?? 'SparKüche',
          sourceUrl: slot.sourceUrl ?? '',
        };
        const targetSlotServings = Math.max(1, slot.servings || day.servings || 1);
        const analysis = analyzeRecipeIngredients(
          pseudoRecipe,
          input.inventory,
          input.offers,
          input.preferences,
          input.todayIso,
          {
            remainingUses,
            purchasedPackages,
            consumeLedger: true,
            lookupCache,
            offerOverrides,
            skippedBuyKeys: skippedBuyKeySet,
            skipDisplayMetadata,
            cookDateIso: day.dateIso,
            ...(matched ? { targetServings: targetSlotServings } : {}),
          }
        );
        for (const om of analysis.matchedOffers) {
          totalUsedOffers += 1;
          if (om.distanceIsStale) hasStaleDistances = true;
          if (om.isStaleOffer) hasStaleOffersUsed = true;
        }
        for (const occ of analysis.appliedOccasionRules) {
          weekAppliedOccasions.add(occ);
        }
        for (const u of analysis.usedFromPantry) {
          if (urgentSet.has(u.toLowerCase())) {
            rescuedUrgentSeen.add(u);
          }
        }
        const finalDetails = analysis.details;
        const shortDayLabel = `${day.day.slice(0, 2)} ${day.dateIso.slice(8, 10)}.${day.dateIso.slice(5, 7)}.`;
        appendPlannedAnalysisToLedger(shoppingLedger, {
          dateIso: day.dateIso,
          dayLabel: shortDayLabel,
          slotLabel: slot.label,
          recipeTitle: slot.title,
          servings: targetSlotServings,
          analysis,
          finalDetails,
          storageProfile: input.preferences.storageProfile,
          activeBatchKeyByBuyKey,
        });
        return {
          ...slot,
          estimatedCostEur: analysis.estimatedExtraCostEur,
          storeHint: analysis.bestStoreHint,
          usedFromPantry: analysis.usedFromPantry,
          buyItems: analysis.buyItems,
          ingredientDetails: finalDetails,
        };
      });
      return recomputeDayFromSlots({ ...day, slots: updatedSlots });
    });

    const syncedDays = syncBatchRestSlotsInDays(nextDays, { allowFallbackToPrevMain: false });

    const finalizedPlannedList = finalizePlannedShoppingLedger(shoppingLedger);
    const totalCost = Math.round(finalizedPlannedList.reduce((s, item) => s + (item.priceEur || 0), 0) * 100) / 100;
    return {
      days: syncedDays,
      plannedShoppingList: finalizedPlannedList,
      totalCost,
      totalUsedOffers,
      hasStaleDistances,
      hasStaleOffersUsed,
      weekAppliedOccasions,
      rescuedUrgentSeen,
      remainingUses,
      purchasedPackages,
    };
  }

  function runSchedulePass(passOpts: { frugalBias: number; forceBatchOnTight: boolean }) {
    const remainingUses = buildInventoryUsesLedger(input.inventory);
    const purchasedPackages = new Map<string, PurchasedPackageEntry>();
    const recipeUseCount = new Map<string, number>();
    const weekBlockUseCount = new Map<string, number>();
    const weeklyExclusionCount = new Map<string, number>();
    const scheduledMustIds = new Set<string>();
    const scheduledUrgentNames = new Set<string>();
    const recentRecipeIds: string[] = [];
    const recentMainBasesAll: string[] = [];
    const recentMainCuisinesAll: string[] = [];
    const recentMainFormatsAll: string[] = [];
    const baseTotalCount = new Map<string, number>();
    const cuisineTotalCount = new Map<string, number>();
    const formatTotalCount = new Map<string, number>();
    const breakfastWeekUseCount = new Map<string, number>();
    const batchRestPerWeek = new Map<number, number>();
    let lastBatchRestDayIdx = -10;
    let prevDayMainBases = new Set<string>();
    let prevDayMainCuisines = new Set<string>();
    let prevDayMainFormats = new Set<string>();
    let prevDayMainRecipeIds = new Set<string>();
    let twoDaysAgoMainRecipeIds = new Set<string>();
    let prevBreakfastRecipeId: string | null = null;
    const neighborAvoidBases = new Set<string>();
    const neighborAvoidCuisines = new Set<string>();
    const neighborAvoidFormats = new Set<string>();
    if (input.avoidNeighborTitles && input.avoidNeighborTitles.length > 0) {
      for (const nt of input.avoidNeighborTitles) {
        if (!nt || !nt.trim()) continue;
        const synth = { title: nt };
        const nb = inferRecipeCoreBase(synth);
        const nc = inferRecipeCuisineFamily(synth);
        const nf = inferRecipeDishFormat(synth);
        if (nb !== 'gemischt') neighborAvoidBases.add(nb);
        if (nc !== 'international') neighborAvoidCuisines.add(nc);
        if (nf !== 'sonstiges') neighborAvoidFormats.add(nf);
      }
    }
    const prevSlotMainRecipeId: Partial<Record<MealSlotType, string>> = {};
    const recentBasesBySlotType: Record<MealSlotType, string[]> = {
      breakfast: [],
      lunch: [],
      dinner: [],
      snack: [],
      custom: [],
    };
    const days: MealPlanDay[] = [];
    let runningBudgetSpent = 0;
    let carriedBatchMeal: {
      title: string;
      prepMinutes: number;
      usedFromPantry: string[];
      sourceSlotTitle?: string;
    } | null = null;
    const daySlotAlternates = new Map<string, RecipeCard[]>();
    const clearedAwaySet = new Set(input.clearedAwayDates ?? []);
    const isCalAwayEffective = (d: string, calEntry?: CalendarDayEntry) => {
      if (input.ignoreCalendarAwayModes || clearedAwaySet.has(d)) return false;
      return Boolean(
        calEntry &&
          (calEntry.skipStorageConsumption ||
            calEntry.dayMode === 'away' ||
            calEntry.dayMode === 'eating_out')
      );
    };
    const reservedBySlotKey = new Map<string, { recipe: RecipeCard; reservedId: string }>();
    const reservedWarnings: string[] = [];
    const unassignedReservedIds: string[] = [];
    if (input.reservedRecipes && input.reservedRecipes.length > 0) {
      const planDateIsos = Array.from({ length: daysCount }, (_, idx) =>
        addDaysIso(input.startDateIso, idx)
      );
      const unavailableDates = new Set<string>();
      const unavailableSlotKeys = new Set<string>();
      for (const d of planDateIsos) {
        const cal = calByDate.get(d);
        const scheduleAway = workSchedule.dateAwayModes?.[d];
        const disabledIds = resolveDayDisabledSlotIds(
          d,
          workSchedule,
          input.ignoreCalendarDisabledSlots ? undefined : cal,
          input.perDateDisabledSlotIds?.[d]
        );
        const activeSlotsForDate = orderedSlots.filter((s) => !disabledIds.includes(s.id));
        const isAway =
          isCalAwayEffective(d, cal) ||
          scheduleAway === 'away' ||
          scheduleAway === 'eating_out' ||
          activeSlotsForDate.length === 0;
        if (isAway) {
          unavailableDates.add(d);
          continue;
        }
        for (const s of orderedSlots) {
          if (disabledIds.includes(s.id) || resolveSlotAwayMode(d, s.id, workSchedule)) {
            unavailableSlotKeys.add(`${d}::${s.id}`);
          }
        }
      }
      const { assignments, unassignedIds, warnings } = buildReservedSlotAssignments({
        reservedRecipes: input.reservedRecipes,
        dateIsos: planDateIsos,
        slotConfigs: orderedSlots,
        unavailableDates,
        closedShopDates,
        unavailableSlotKeys,
      });
      reservedWarnings.push(...warnings);
      unassignedReservedIds.push(...unassignedIds);
      for (const a of assignments) {
        reservedBySlotKey.set(`${a.dateIso}::${a.slotId}`, {
          recipe: a.recipe,
          reservedId: a.reservedId,
        });
      }
    }

    for (let i = 0; i < daysCount; i += 1) {
      const dateIso = addDaysIso(input.startDateIso, i);
      const dt = new Date(`${dateIso}T12:00:00Z`);
      const dayName = GERMAN_WEEKDAYS[dt.getUTCDay()] || 'Tag';
      const cal = calByDate.get(dateIso);
      const scheduleAwayMode = workSchedule.dateAwayModes?.[dateIso];
      const scheduleType = resolveDayScheduleType(
        dateIso,
        workSchedule,
        input.ignoreCalendarScheduleTypes ? undefined : cal?.dayScheduleType
      );
      const isGuestDay = cal?.dayMode === 'guests' || (scenario === 'guests_weekend' && scheduleType === 'free');
      const isEmptyFridgeDay = cal?.dayMode === 'empty_fridge' || scenario === 'empty_fridge';
      const isBatchDay =
        cal?.dayMode === 'batch' ||
        (scenario === 'batch_focus' && (scheduleType === 'flexible_focus' || scheduleType === 'free'));
      const explicitCalendarServings =
        cal && (cal.dayMode === 'guests' || cal.dayMode === 'batch') && cal.servings > 1
          ? cal.servings
          : undefined;
      const baseServings =
        workSchedule.dateServings?.[dateIso] ||
        explicitCalendarServings ||
        input.preferences.servings ||
        cal?.servings ||
        1;
      const servings = Math.max(
        1,
        isGuestDay ? Math.max(4, baseServings) : baseServings
      );

      const dayDisabledSlotIds = resolveDayDisabledSlotIds(
        dateIso,
        workSchedule,
        input.ignoreCalendarDisabledSlots ? undefined : cal,
        input.perDateDisabledSlotIds?.[dateIso]
      );
      const daySlotConfigs = orderedSlots.filter((s) => !dayDisabledSlotIds.includes(s.id));
      const daySelectionOrder = selectionOrder.filter((s) => !dayDisabledSlotIds.includes(s.id));

      const calAwayActive = isCalAwayEffective(dateIso, cal);
      const effectiveAway = calAwayActive || Boolean(scheduleAwayMode);

      if (effectiveAway || daySlotConfigs.length === 0) {
        days.push({
          day: dayName,
          dateIso,
          scheduleType,
          mealTitle: '',
          prepTime: '',
          servings,
          estimatedCostEur: 0,
          storeHint: '',
          usedFromPantry: [],
          buyItems: [],
          note:
            (calAwayActive ? cal?.note : '') ||
            ((calAwayActive && cal?.dayMode === 'eating_out') || scheduleAwayMode === 'eating_out'
              ? 'Auswärts geplant'
              : daySlotConfigs.length === 0 && !effectiveAway
                ? 'Alle Essenszeiten für diesen Tag ausgesetzt'
                : 'Kein Kochen geplant'),
          slots: [],
          ...(dayDisabledSlotIds.length > 0 ? { disabledSlotIds: dayDisabledSlotIds } : {}),
          dailyNutrientSummary: computeDailyNutrientSummary([]),
        });
        carriedBatchMeal = null;
        twoDaysAgoMainRecipeIds = prevDayMainRecipeIds;
        prevDayMainRecipeIds = new Set<string>();
        prevDayMainBases = new Set<string>();
        prevDayMainCuisines = new Set<string>();
        prevDayMainFormats = new Set<string>();
        prevBreakfastRecipeId = null;
        continue;
      }

      const pickedSlotsById = new Map<string, PlannedMealSlot>();
      const dayUsedRecipeIds = new Set<string>();
      const dayMainRecipeIds = new Set<string>();
      const dayMainBases = new Set<string>();
      const dayMainCuisines = new Set<string>();
      const dayMainFormats = new Set<string>();
      let dayProteinSum = 0;
      let dayVeggieSum = 0;
      let dayCarbsSum = 0;
      const remainingDays = Math.max(1, daysCount - i);
      const remainingBudgetPerDay = Math.max(0.5, (planBudgetEur - runningBudgetSpent) / remainingDays);

      const usableComponent =
        goals.includeBatchLeftovers || cal?.dayMode === 'quick_reheat'
          ? input.cookedComponents.find((c) => c.portionsRemaining > 0)
          : undefined;

      const skippedSlotNotes: string[] = [];

      for (const slot of daySelectionOrder) {
        const slotAwayMode = resolveSlotAwayMode(dateIso, slot.id, workSchedule);
        if (slotAwayMode) {
          skippedSlotNotes.push(
            `${slot.label}: ${slotAwayMode === 'eating_out' ? 'Auswärts' : 'Kein Kochen'}`
          );
          continue;
        }
        const slotPaceMode = resolveSlotPaceMode(dateIso, slot.id, workSchedule);
        const slotServings = resolveSlotEffectiveServings(dateIso, slot.id, servings, workSchedule);
        const baseMaxMin = slotMaxMinutes(slot, scheduleType, input.preferences);
        const maxMin =
          slotPaceMode === 'busy'
            ? Math.min(baseMaxMin, Math.max(10, slot.maxWorkdayMinutes || 20), 20)
            : slotPaceMode === 'relaxed'
              ? Math.max(baseMaxMin, slot.maxFreeDayMinutes || 45, 45)
              : baseMaxMin;
        const baseCandidates = slotPoolBySlotId.get(slot.id) ?? poolBase;

        // Enforce max_per_week rules cleanly
        const maxFiltered =
          maxPerWeekRules.length === 0
            ? baseCandidates
            : baseCandidates.filter((rec) => {
                const text = recipeTextLowerById.get(rec.id) ?? '';
                for (const rule of maxPerWeekRules) {
                  const needle = rule.itemName.trim().toLowerCase();
                  if (needle && text.includes(needle)) {
                    const cur = weeklyExclusionCount.get(rule.id) ?? 0;
                    if (cur >= (rule.maxPerWeek ?? 1)) return false;
                  }
                }
                return true;
              });
        const weekCandidates = maxFiltered.length > 0 ? maxFiltered : baseCandidates;
        // Enforce hard same-day uniqueness AND prevent consecutive-day identical main meals
        const dayUnique = weekCandidates.filter((r) => !dayUsedRecipeIds.has(r.id));
        const poolAfterDay = dayUnique.length > 0 ? dayUnique : weekCandidates;
        const noConsecutiveMain =
          slot.slotType === 'lunch' || slot.slotType === 'dinner'
            ? poolAfterDay.filter((r) => !prevDayMainRecipeIds.has(r.id))
            : [];
        const candidates = noConsecutiveMain.length > 0 ? noConsecutiveMain : poolAfterDay;

        const needProtein = goals.balanceDailyNutrients && slot.slotType === 'dinner' && dayProteinSum <= 3;
        const needVeggies = goals.balanceDailyNutrients && slot.slotType === 'dinner' && dayVeggieSum <= 3;
        const needCarbs = goals.balanceDailyNutrients && slot.slotType === 'dinner' && dayCarbsSum <= 2;

        const scored = candidates.map((rec) => {
          const analysis = analyzeRecipeIngredients(
            rec,
            input.inventory,
            input.offers,
            input.preferences,
            input.todayIso,
            {
              remainingUses,
              purchasedPackages,
              consumeLedger: false,
              lookupCache,
              offerOverrides,
              skippedBuyKeys: skippedBuyKeySet,
              targetServings: slotServings,
              cookDateIso: dateIso,
            }
          );
          let score = 0;

          // Time fit — strongly respect workday / shift prep caps when quick/simple recipes exist
          if (rec.prepMinutes <= maxMin) {
            score += 24;
          } else {
            const penaltyPerMin =
              scheduleType === 'shift_busy' || scheduleType === 'workday' ? 5.5 : 2.0;
            score -= (rec.prepMinutes - maxMin) * penaltyPerMin;
          }

          // Schedule rule fit
          const isFree =
            scheduleType === 'free' ||
            scheduleType === 'homeoffice' ||
            scheduleType === 'flexible_focus';
          const desiredRule = isFree ? slot.freeDayRule : slot.workdayRule;
          if (desiredRule === 'simple' && (rec.isQuickSnack || rec.prepMinutes <= 8)) score += 14;
          if (desiredRule === 'quick' && rec.prepMinutes <= 15) score += 12;
          if (desiredRule === 'elaborate' && rec.prepMinutes >= 20) score += 9;

          // Lifestyle & batch / guest / empty_fridge support
          if (scheduleType === 'flexible_focus' || isBatchDay) {
            if (
              (goals.focusBatchMode || isBatchDay) &&
              (rec.cookingStyles?.includes('Meal-Prep geeignet') ||
                rec.servings >= 3 ||
                rec.prepMinutes <= 18)
            ) {
              score += 12;
            }
          }
          if (isGuestDay && slot.slotType === 'dinner') {
            if (rec.isGuestFriendly || rec.servings >= 3) score += 18;
          }
          if (cal?.dayMode === 'shopping' && analysis.matchedOffers.length > 0) {
            score += 12;
          }

          // Preferences (cuisines, cookingStyles, milk/cheese favorites, nutrition, dishwashing, morningHabit)
          const prefKey = `${rec.id}::${slot.slotType}`;
          let prefScore = prefFitCache.get(prefKey);
          if (prefScore === undefined) {
            prefScore = scorePreferenceFit(
              rec,
              slot,
              input.preferences,
              nutritionFocus,
              dishwashing,
              morningHabit
            );
            prefFitCache.set(prefKey, prefScore);
          }
          score += prefScore;

          // Zero-overthinking "Einfach & Ohne Nachdenken" scoring
          if (scenario === 'simple_basic') {
            if (rec.difficulty === 'einfach' || rec.prepMinutes <= 20) score += 20;
            if (rec.ingredients.length <= 5) score += 16;
            if (rec.tags?.includes('Basic')) score += 18;
            if (rec.dishesCount === 'one_pot') score += 10;
            if (rec.prepMinutes > 25 || rec.ingredients.length >= 6) score -= 22;
            if (
              /(curry|thai|gochujang|miso|tahini|kichererbse|kimchi|risotto)/i.test(rec.title) &&
              analysis.usedFromPantry.length < 2
            ) {
              score -= 18;
            }
          }

          // Penalize awkward multi-ingredient Franken-substitutions so missing headline dishes don't get butchered
          if (analysis.substitutionCount >= 2) {
            score -= (analysis.substitutionCount - 1) * (passOpts.frugalBias >= 3 ? 8 : 34);
          } else if (analysis.substitutionCount === 1) {
            const subDet = analysis.details.find((d) => d.status === 'ersetzt');
            const isSwappedHeadline =
              subDet &&
              !/pasta|spaghetti|penne|fusilli|tagliatelle|nudeln|käse|parmesan|gouda|milch/i.test(subDet.name) &&
              rec.title.toLowerCase().includes(subDet.name.toLowerCase().split(/[\s(]/)[0] || '');
            if (isSwappedHeadline) score -= passOpts.frugalBias >= 3 ? 6 : 22;
          }

          // Occasion rules bonus
          if (analysis.appliedOccasionRules.length > 0) {
            score += analysis.appliedOccasionRules.length * 16;
          }

          // Guaranteed sync for user-selected urgent/open pantry items (mustIncludePantryIds):
          // Only award full inclusion priority when the recipe actually consumes the pantry item!
          for (const mustItem of mustIncludeItems) {
            if (scheduledMustIds.has(mustItem.id)) continue;
            const hitInPantry =
              analysis.usedFromPantry.some((u) => matchesWithSynonyms(mustItem.name, u)) ||
              analysis.details.some(
                (det) =>
                  (det.status === 'vorrat' || det.status === 'ersetzt') &&
                  !det.alreadyInWeekShopping &&
                  (det.pantryMatchName
                    ? matchesWithSynonyms(mustItem.name, det.pantryMatchName)
                    : matchesWithSynonyms(mustItem.name, det.name))
              );
            if (hitInPantry) {
              // Strong enough to prefer compatible dishes over unprioritized ones,
              // while staying balanced so budget, time, variety, and offers still differentiate candidates.
              const isCriticalNow = mustItem.status === 'Kritisch (1-2 Tage)';
              score += i <= 2 ? (isCriticalNow ? 380 : 320) : i <= 6 ? 280 : 210;
            }
          }

          // Pantry reuse & urgency: ONLY prioritized when funds are tight/insufficient,
          // empty_fridge mode is active, or user explicitly opted into prioritizePantry.
          // When budget is sufficient, keep scoring diversity-first!
          const pantryFirstActive =
            passOpts.frugalBias > 0 ||
            goals.tightBudgetMode ||
            strictBudgetEnforced ||
            scenario === 'empty_fridge' ||
            isEmptyFridgeDay ||
            Boolean(input.goals?.prioritizePantry);

          if (pantryFirstActive) {
            const pantryWeight =
              scenario === 'empty_fridge' || isEmptyFridgeDay
                ? 14
                : passOpts.frugalBias >= 2
                  ? 10
                  : 7;
            score += analysis.usedFromPantry.length * pantryWeight;
            for (const u of analysis.usedFromPantry) {
              const uLow = u.toLowerCase();
              if (urgentSet.has(uLow)) {
                const unscheduledUrgentBonus = !scheduledUrgentNames.has(uLow) ? 28 : 10;
                score +=
                  scenario === 'empty_fridge' || isEmptyFridgeDay
                    ? unscheduledUrgentBonus + 12
                    : unscheduledUrgentBonus;
              } else if (soonSet.has(uLow)) {
                score += scenario === 'empty_fridge' || isEmptyFridgeDay ? 22 : 6;
              }
            }
            if ((scenario === 'empty_fridge' || isEmptyFridgeDay) && analysis.buyItems.length === 0) {
              score += 24;
            }
          }

          // FEFO timing bias: gently pull expiring perishables into days <= expiry and discourage scheduling them after expiry
          if (perishableExpiryByLowerName.size > 0 && analysis.usedFromPantry.length > 0) {
            for (const u of analysis.usedFromPantry) {
              const effExp = perishableExpiryByLowerName.get(u.trim().toLowerCase());
              if (!effExp) continue;
              if (dateIso <= effExp) {
                const daysLeft = diffDaysIso(effExp, dateIso);
                if (daysLeft !== null && daysLeft <= 2) {
                  score += 24;
                }
              } else {
                score -= 55;
              }
            }
          }

          // Package sharing synergy across the week: only push heavily when funds are tight
          if (pantryFirstActive && analysis.sharedPurchasedCount > 0) {
            score += analysis.sharedPurchasedCount * (passOpts.frugalBias > 0 ? 15 : 8);
          }

          // Offers + favorites + distance
          if (goals.prioritizeOffersAndFavorites) {
            for (const om of analysis.matchedOffers) {
              score += om.isStaleOffer ? 1 : 9;
              if (om.isFavoriteStore) score += 7;
              if (typeof om.distanceKm === 'number') {
                score += Math.max(-4, 5 - om.distanceKm);
              }
            }
          }

          // Strict cheap-offer staple guard
          if (goals.strictCheapOffersOnly && analysis.buyItems.length > 0) {
            for (const buyItem of analysis.buyItems) {
              if (waitingStapleNames.some((w) => matchesWithSynonyms(w, buyItem))) {
                score -= 8;
              }
              if (cheapOfferStapleNames.some((c) => matchesWithSynonyms(c, buyItem))) {
                score += 7;
              }
            }
          }

          // Marginal budget discipline calibrated by pass frugalBias
          const marginalCost = analysis.estimatedExtraCostEur;
          if (passOpts.frugalBias >= 3) {
            if (marginalCost === 0) score += 110;
            else score -= marginalCost * 52;
          } else if (passOpts.frugalBias >= 1 || goals.tightBudgetMode || strictBudgetEnforced) {
            if (marginalCost === 0) score += 26;
            else if (marginalCost <= 1.5) score += 12;
            else if (marginalCost > 2.2) score -= (marginalCost - 2.2) * 14;
            if (marginalCost > remainingBudgetPerDay * 1.1) {
              score -= (marginalCost - remainingBudgetPerDay) * 8;
            }
          } else if (marginalCost <= remainingBudgetPerDay * 0.55) {
            score += 6;
          } else if (marginalCost > remainingBudgetPerDay) {
            score -= (marginalCost - remainingBudgetPerDay) * 5;
          }

          // Daily nutrient compensation for dinner
          if (slot.slotType === 'dinner' && goals.balanceDailyNutrients) {
            if (needProtein) {
              if (rec.nutrients?.protein === 'high') score += 22;
              else if (rec.nutrients?.protein === 'medium') score += 8;
            }
            if (needVeggies) {
              if (rec.nutrients?.fiberVeggies === 'high') score += 22;
              else if (rec.nutrients?.fiberVeggies === 'medium') score += 8;
            }
            if (needCarbs && rec.nutrients?.carbsEnergy === 'high') {
              score += 6;
            }
          }

          // Lifestyle & convenience heat-only boost on busy/simple days
          if (rec.isConvenienceMeal) {
            if (passOpts.frugalBias >= 3 && strictBudgetEnforced && daysCount >= 10 && planBudgetEur <= daysCount * 1.15) {
              score -= convenienceMode === 'always' ? 0 : 12;
            } else if (convenienceMode === 'busy_only') {
              if (scheduleType === 'workday' || scheduleType === 'shift_busy' || scenario === 'simple_basic') {
                score += 14;
              } else if (scheduleType === 'free' || scheduleType === 'flexible_focus') {
                score -= 12;
              }
            }
          }

          // Closed / pre-first-shopping-day guard: strongly enforce 100% pantry-only cookable meals
          // (including blocking reuse of items already scheduled to be bought on a later open day!)
          const mustCookFromPantry = closedShopDates.has(dateIso);
          if (mustCookFromPantry) {
            const unbuyableCount = analysis.details.filter(
              (d) => d.necessary && (d.status === 'fehlt' || d.alreadyInWeekShopping)
            ).length;
            if (unbuyableCount === 0) {
              score += 1800;
            } else {
              score -= 1000 + unbuyableCount * 550;
            }
          }

          // Consecutive-day base, cuisine & format diversity for lunch & dinner (scaled by diversityFocus)
          const isLightMeal =
            slot.slotType === 'breakfast' || slot.slotType === 'snack' || Boolean(rec.isQuickSnack);
          const relaxLightRepeat =
            (diversityFocus === 'dinner' || diversityFocus === 'main' || diversityFocus === 'relaxed') &&
            isLightMeal;
          const relaxLunchRepeat =
            (diversityFocus === 'dinner' || diversityFocus === 'relaxed') && slot.slotType === 'lunch';
          const relaxDinnerRepeat = diversityFocus === 'relaxed' && slot.slotType === 'dinner';
          const mainDivScale = mustCookFromPantry
            ? 0.25
            : relaxLunchRepeat
              ? 0.22
              : relaxDinnerRepeat
                ? 0.35
                : 1;

          if (slot.slotType === 'dinner' || slot.slotType === 'lunch') {
            const recBase = inferRecipeCoreBase(rec);
            const recCuisine = inferRecipeCuisineFamily(rec);
            const recFormat = inferRecipeDishFormat(rec);
            const recentBases = recentBasesBySlotType[slot.slotType];
            const prevSlotBase = recentBases[recentBases.length - 1];
            const lastOverallBase = recentMainBasesAll[recentMainBasesAll.length - 1];
            const recentWindowCount = recentMainBasesAll.slice(-4).filter((b) => b === recBase).length;
            const totalBaseCount = baseTotalCount.get(recBase) ?? 0;

            if (recBase !== 'gemischt') {
              if (lastOverallBase === recBase) {
                score -= Math.round(145 * mainDivScale);
              } else if (prevDayMainBases.has(recBase) || prevSlotBase === recBase || neighborAvoidBases.has(recBase)) {
                score -= Math.round(120 * mainDivScale);
              }
              if (dayMainBases.has(recBase)) {
                score -= Math.round((passOpts.frugalBias >= 3 ? 210 : 340) * mainDivScale);
              }
              if (recentWindowCount >= 2) {
                score -= Math.round(140 * mainDivScale);
              } else if (recentWindowCount === 1) {
                score -= Math.round(42 * mainDivScale);
              }
              if (totalBaseCount === 0) {
                score += pantryFirstActive ? 26 : 36;
              } else if (totalBaseCount === 1 && recentMainBasesAll.length >= 4) {
                score += pantryFirstActive ? 12 : 16;
              }
            }

            if (recCuisine !== 'international') {
              const lastOverallCuisine = recentMainCuisinesAll[recentMainCuisinesAll.length - 1];
              const recentCuisineWindow = recentMainCuisinesAll.slice(-4).filter((c) => c === recCuisine).length;
              const totalCuisineCount = cuisineTotalCount.get(recCuisine) ?? 0;
              if (dayMainCuisines.has(recCuisine)) {
                score -= Math.round((passOpts.frugalBias >= 3 ? 110 : 190) * mainDivScale);
              } else if (lastOverallCuisine === recCuisine) {
                score -= Math.round((passOpts.frugalBias >= 3 ? 58 : 95) * mainDivScale);
              } else if (prevDayMainCuisines.has(recCuisine) || neighborAvoidCuisines.has(recCuisine)) {
                score -= Math.round((passOpts.frugalBias >= 3 ? 42 : 72) * mainDivScale);
              }
              if (recentCuisineWindow >= 2) {
                score -= Math.round((passOpts.frugalBias >= 3 ? 52 : 90) * mainDivScale);
              } else if (recentCuisineWindow === 1) {
                score -= Math.round(18 * mainDivScale);
              }
              if (totalCuisineCount === 0) {
                score += pantryFirstActive ? 24 : 34;
              } else if (totalCuisineCount === 1 && recentMainCuisinesAll.length >= 4) {
                score += pantryFirstActive ? 10 : 15;
              }
            }

            if (recFormat !== 'sonstiges') {
              const lastOverallFormat = recentMainFormatsAll[recentMainFormatsAll.length - 1];
              const recentFormatWindow = recentMainFormatsAll.slice(-4).filter((f) => f === recFormat).length;
              const totalFormatCount = formatTotalCount.get(recFormat) ?? 0;
              if (dayMainFormats.has(recFormat)) {
                score -= Math.round((passOpts.frugalBias >= 3 ? 95 : 165) * mainDivScale);
              } else if (lastOverallFormat === recFormat) {
                score -= Math.round((passOpts.frugalBias >= 3 ? 52 : 88) * mainDivScale);
              } else if (prevDayMainFormats.has(recFormat) || neighborAvoidFormats.has(recFormat)) {
                score -= Math.round((passOpts.frugalBias >= 3 ? 38 : 65) * mainDivScale);
              }
              if (recentFormatWindow >= 2) {
                score -= Math.round((passOpts.frugalBias >= 3 ? 48 : 82) * mainDivScale);
              } else if (recentFormatWindow === 1) {
                score -= Math.round(16 * mainDivScale);
              }
              if (totalFormatCount === 0) {
                score += pantryFirstActive ? 22 : 30;
              } else if (totalFormatCount === 1 && recentMainFormatsAll.length >= 4) {
                score += pantryFirstActive ? 8 : 12;
              }
            }

            if (prevSlotMainRecipeId[slot.slotType] === rec.id) {
              score -= Math.round(480 * mainDivScale);
            } else if (twoDaysAgoMainRecipeIds.has(rec.id)) {
              score -= Math.round(220 * mainDivScale);
            }
          }

          // Per-7-day block repeat caps + total repeat discipline + recency spacing for rich 14-day variety
          const weekBlockKey = `${Math.floor(i / 7)}::${rec.id}`;
          const weekBlockUses = weekBlockUseCount.get(weekBlockKey) ?? 0;
          const totalUses = recipeUseCount.get(rec.id) ?? 0;
          const strictUltraTight14d = strictBudgetEnforced && daysCount >= 10 && planBudgetEur <= daysCount * 1.15;
          const effectiveWeeklyLimit =
            daysCount >= 7 && !strictUltraTight14d && slot.slotType !== 'breakfast' && weekCandidates.length >= 10
              ? Math.min(weeklyRepeatLimit, 1)
              : weeklyRepeatLimit;
          const scaledMaxUses =
            daysCount >= 7 && slot.slotType !== 'breakfast' && weekCandidates.length >= 10
              ? strictUltraTight14d
                ? Math.min(3, Math.ceil(daysCount / 7) * weeklyRepeatLimit)
                : Math.max(1, Math.min(2, Math.ceil(daysCount / 7)))
              : Math.max(weeklyRepeatLimit, Math.ceil(daysCount / 7) * weeklyRepeatLimit);
          const relaxFrugalBreakfastRepeat =
            relaxLightRepeat || (passOpts.frugalBias >= 3 && slot.slotType === 'breakfast' && marginalCost <= 1.5);
          const slotRepeatScale = mustCookFromPantry
            ? 0.15
            : relaxFrugalBreakfastRepeat
              ? 0.08
              : relaxLunchRepeat
                ? 0.22
                : relaxDinnerRepeat
                  ? 0.35
                  : 1;

          // Ensure breakfast variety too when diversityFocus === 'all'
          if (slot.slotType === 'breakfast' && !strictUltraTight14d && !relaxFrugalBreakfastRepeat) {
            if (prevBreakfastRecipeId === rec.id && weekCandidates.length >= 2) {
              score -= 220;
            }
            const bfUsesThisWeek = breakfastWeekUseCount.get(weekBlockKey) ?? 0;
            if (bfUsesThisWeek >= 2 && weekCandidates.length >= 4) {
              score -= 320;
            }
          } else if (slot.slotType === 'breakfast' && relaxLightRepeat && prevBreakfastRecipeId === rec.id) {
            score -= 18;
          }

          if (weekBlockUses >= effectiveWeeklyLimit) {
            score -= Math.round(640 * slotRepeatScale);
          } else if (totalUses >= scaledMaxUses) {
            score -= Math.round(600 * slotRepeatScale);
          } else if (totalUses >= 1 && weekCandidates.length >= 4) {
            score -= Math.round((passOpts.frugalBias >= 3 ? 42 : 48) * slotRepeatScale) * totalUses;
          }
          const recentIdx = recentRecipeIds.lastIndexOf(rec.id);
          if (recentIdx >= 0) {
            const dist = recentRecipeIds.length - recentIdx;
            if (relaxFrugalBreakfastRepeat) {
              if (dist <= 2) score -= 18;
              else if (dist <= 4) score -= 8;
            } else if (passOpts.frugalBias >= 3) {
              if (dist <= 3) score -= Math.round(240 * slotRepeatScale);
              else if (dist <= 6) score -= Math.round(115 * slotRepeatScale);
              else if (dist <= 9) score -= Math.round(55 * slotRepeatScale);
              else if (dist <= 12) score -= Math.round(24 * slotRepeatScale);
            } else {
              if (dist <= 3) score -= Math.round(260 * slotRepeatScale);
              else if (dist <= 6) score -= Math.round(140 * slotRepeatScale);
              else if (dist <= 9) score -= Math.round(70 * slotRepeatScale);
              else if (dist <= 12) score -= Math.round(30 * slotRepeatScale);
            }
          }
          if (
            input.avoidTitles?.some(
              (t) => t.trim().toLowerCase() === rec.title.trim().toLowerCase()
            )
          ) {
            score -= slot.slotType === 'breakfast' ? 140 : 280;
          }

          return { rec, analysis, score };
        });

        scored.sort((a, b) => b.score - a.score);
        // Hard-enforce pantry-only cookable recipes on closed/pre-first-shopping dates whenever any exist
        const mustCookPantryForSlot = closedShopDates.has(dateIso);
        const isAnalysisPantryOnly = (a: ReturnType<typeof analyzeRecipeIngredients>): boolean =>
          a.details.every(
            (d) => !d.necessary || (d.status !== 'fehlt' && !d.alreadyInWeekShopping)
          );
        const countAnalysisMissing = (a: ReturnType<typeof analyzeRecipeIngredients>): number =>
          a.details.filter(
            (d) => d.necessary && (d.status === 'fehlt' || d.alreadyInWeekShopping)
          ).length;

        let pantryOnlyScored = mustCookPantryForSlot
          ? scored.filter((s) => isAnalysisPantryOnly(s.analysis))
          : [];
        if (mustCookPantryForSlot && pantryOnlyScored.length === 0) {
          // Relax repeat/weekly caps within the same slot pool before ever falling back to shopping items
          const fallbackPool =
            slot.slotType === 'breakfast'
              ? baseCandidates
              : Array.from(new Map([...baseCandidates, ...poolBase].map((r) => [r.id, r])).values());
          const checkedIds = new Set(candidates.map((r) => r.id));
          const extraPantryOnly: typeof scored = [];
          for (const rec of fallbackPool) {
            if (checkedIds.has(rec.id)) continue;
            const analysis = analyzeRecipeIngredients(
              rec,
              input.inventory,
              input.offers,
              input.preferences,
              input.todayIso,
              {
                remainingUses,
                purchasedPackages,
                consumeLedger: false,
                lookupCache,
                offerOverrides,
                skippedBuyKeys: skippedBuyKeySet,
                targetServings: slotServings,
                cookDateIso: dateIso,
              }
            );
            if (!isAnalysisPantryOnly(analysis)) continue;
            const alreadyUsedTodayPenalty = dayUsedRecipeIds.has(rec.id) ? 500 : 0;
            const sameSlotBonus = baseCandidates.some((b) => b.id === rec.id) ? 250 : 0;
            extraPantryOnly.push({
              rec,
              analysis,
              score: 1800 + sameSlotBonus - alreadyUsedTodayPenalty + analysis.usedFromPantry.length * 10 - rec.prepMinutes * 0.5,
            });
          }
          if (extraPantryOnly.length > 0) {
            extraPantryOnly.sort((a, b) => b.score - a.score);
            pantryOnlyScored = extraPantryOnly;
          }
        }
        const effectiveScored =
          pantryOnlyScored.length > 0
            ? pantryOnlyScored
            : mustCookPantryForSlot
              ? [...scored].sort(
                  (a, b) =>
                    countAnalysisMissing(a.analysis) - countAnalysisMissing(b.analysis) ||
                    b.score - a.score
                )
              : scored;
        const pinnedReservedEntry = reservedBySlotKey.get(`${dateIso}::${slot.id}`);
        const pinnedReserved = pinnedReservedEntry?.recipe;
        const winner = pinnedReserved
          ? {
              rec: pinnedReserved,
              analysis: analyzeRecipeIngredients(
                pinnedReserved,
                input.inventory,
                input.offers,
                input.preferences,
                input.todayIso,
                {
                  remainingUses,
                  purchasedPackages,
                  consumeLedger: false,
                  lookupCache,
                  offerOverrides,
                  skippedBuyKeys: skippedBuyKeySet,
                  targetServings: slotServings,
                  cookDateIso: dateIso,
                }
              ),
              score: 9999,
            }
          : effectiveScored[0];
        const slotKey = `${dateIso}::${slot.id}`;
        // Retain already-sorted candidates for global marginal-cost optimization without O(N^2) re-sorting
        daySlotAlternates.set(
          slotKey,
          effectiveScored.map((s) => s.rec)
        );

        // Check whether this lunch slot turns into a 0 € Meal-Prep / Fridge Batch-Rest BEFORE committing fresh ingredients
        const isBreakfastAtLunchSlot =
          slot.allowedMealTypes?.[0] === 'breakfast' && slot.allowedMealTypes.length === 1;
        const useSavedComponent = Boolean(
          !pinnedReserved &&
            !isBreakfastAtLunchSlot &&
            usableComponent &&
            slot.slotType === 'lunch' &&
            (scheduleType === 'workday' ||
              scheduleType === 'shift_busy' ||
              cal?.dayMode === 'quick_reheat' ||
              (scheduleType === 'flexible_focus' && goals.focusBatchMode)) &&
            i === 0
        );
        const currentWeekIdx = Math.floor(i / 7);
        const weekBatchUsed = batchRestPerWeek.get(currentWeekIdx) ?? 0;
        const maxBatchPerWeek = goals.focusBatchMode ? 5 : 2;
        const batchCooldownOk = goals.focusBatchMode || i - lastBatchRestDayIdx >= 2;
        const deferBatchToOptimizer =
          strictBudgetEnforced && daysCount >= 10 && !goals.focusBatchMode;
        const useCarriedBatch = Boolean(
          !pinnedReserved &&
            !deferBatchToOptimizer &&
            !isBreakfastAtLunchSlot &&
            !useSavedComponent &&
            carriedBatchMeal &&
            slot.slotType === 'lunch' &&
            i > 0 &&
            weekBatchUsed < maxBatchPerWeek &&
            batchCooldownOk
        );

        if (useSavedComponent && usableComponent) {
          const base = usableComponent.suggestedBases[0] || 'Reis oder Pasta';
          pickedSlotsById.set(slot.id, {
            id: `pslot-${dateIso}-${slot.id}`,
            slotId: slot.id,
            slotType: slot.slotType,
            label: slot.label,
            time: slot.time,
            iconKey: slot.iconKey,
            title: `${usableComponent.name} + ${base} (Vorgekocht)`,
            prepTime: '10 Min.',
            prepMinutes: 10,
            servings: slotServings,
            estimatedCostEur: 0,
            storeHint: 'Vorrat (Meal-Prep)',
            whyGoodForSlot:
              scheduleType === 'flexible_focus'
                ? `Aufwärmen aus ${usableComponent.storage === 'freezer' ? 'Gefrierfach' : 'Kühlschrank'} — lässt lange Fokus-Blöcke ungestört und spart Geld.`
                : `Aufwärmen aus ${usableComponent.storage === 'freezer' ? 'Gefrierfach' : 'Kühlschrank'} — spart am ${DAY_SCHEDULE_LABELS[scheduleType].short} Zeit und nutzt vorgekochte Portionen.`,
            usedFromPantry: [usableComponent.name],
            buyItems: [],
            ingredientDetails: [
              { name: usableComponent.name, amount: 'vorgekocht', status: 'vorrat', necessary: true },
            ],
            steps: [`${usableComponent.name} erwärmen und mit ${base} servieren.`],
            sourceTitle: 'Meal-Prep Vorrat',
            sourceUrl: '',
            nutrients: winner.rec.nutrients,
            isQuickAdd: false,
          });
          continue;
        }

        if (useCarriedBatch && carriedBatchMeal) {
          pickedSlotsById.set(slot.id, {
            id: `pslot-${dateIso}-${slot.id}`,
            slotId: slot.id,
            slotType: slot.slotType,
            label: slot.label,
            time: slot.time,
            iconKey: slot.iconKey,
            title: `${carriedBatchMeal.title} (Batch-Rest von gestern)`,
            prepTime: '8 Min.',
            prepMinutes: 8,
            servings: slotServings,
            estimatedCostEur: 0,
            storeHint: 'Vorrat (Batch-Rest)',
            isBatchLeftover: true,
            whyGoodForSlot: 'Automatisches Aufwärmen aus dem gestrigen Vorkoch-Batch — 0 € Zusatzkosten & kein Aufwand.',
            usedFromPantry: carriedBatchMeal.usedFromPantry,
            buyItems: [],
            ingredientDetails: carriedBatchMeal.usedFromPantry.map((name) => ({
              name,
              amount: 'bereits vorgekocht',
              status: 'vorrat',
              necessary: true,
            })),
            steps: [`Portion „${carriedBatchMeal.title}“ schonend in Pfanne oder Topf erwärmen.`],
            sourceTitle: winner.rec.sourceTitle,
            sourceUrl: winner.rec.sourceUrl,
            nutrients: winner.rec.nutrients,
            isQuickAdd: false,
          });
          batchRestPerWeek.set(currentWeekIdx, weekBatchUsed + 1);
          lastBatchRestDayIdx = i;
          carriedBatchMeal = null;
          continue;
        }

        // Commit winning recipe and deplete BOTH pantry ledger + bought-package ledger
        const committedAnalysis = analyzeRecipeIngredients(
          winner.rec,
          input.inventory,
          input.offers,
          input.preferences,
          input.todayIso,
          {
            remainingUses,
            purchasedPackages,
            consumeLedger: true,
            lookupCache,
            offerOverrides,
            skippedBuyKeys: skippedBuyKeySet,
            targetServings: slotServings,
            cookDateIso: dateIso,
          }
        );
        const rec = winner.rec;

        dayUsedRecipeIds.add(rec.id);
        const committedBase = inferRecipeCoreBase(rec);
        const committedCuisine = inferRecipeCuisineFamily(rec);
        const committedFormat = inferRecipeDishFormat(rec);
        const wkKey = `${Math.floor(i / 7)}::${rec.id}`;
        if (slot.slotType === 'lunch' || slot.slotType === 'dinner') {
          dayMainRecipeIds.add(rec.id);
          dayMainBases.add(committedBase);
          recentMainBasesAll.push(committedBase);
          baseTotalCount.set(committedBase, (baseTotalCount.get(committedBase) ?? 0) + 1);
          if (committedCuisine !== 'international') {
            dayMainCuisines.add(committedCuisine);
            recentMainCuisinesAll.push(committedCuisine);
            cuisineTotalCount.set(committedCuisine, (cuisineTotalCount.get(committedCuisine) ?? 0) + 1);
          }
          if (committedFormat !== 'sonstiges') {
            dayMainFormats.add(committedFormat);
            recentMainFormatsAll.push(committedFormat);
            formatTotalCount.set(committedFormat, (formatTotalCount.get(committedFormat) ?? 0) + 1);
          }
          prevSlotMainRecipeId[slot.slotType] = rec.id;
        } else if (slot.slotType === 'breakfast') {
          prevBreakfastRecipeId = rec.id;
          breakfastWeekUseCount.set(wkKey, (breakfastWeekUseCount.get(wkKey) ?? 0) + 1);
        }
        recentRecipeIds.push(rec.id);
        recentBasesBySlotType[slot.slotType].push(committedBase);
        recipeUseCount.set(rec.id, (recipeUseCount.get(rec.id) ?? 0) + 1);
        weekBlockUseCount.set(wkKey, (weekBlockUseCount.get(wkKey) ?? 0) + 1);
        for (const u of committedAnalysis.usedFromPantry) {
          scheduledUrgentNames.add(u.toLowerCase());
        }
        for (const mustItem of mustIncludeItems) {
          const matchedFromPantry =
            committedAnalysis.usedFromPantry.some((u) => matchesWithSynonyms(mustItem.name, u)) ||
            committedAnalysis.details.some(
              (det) =>
                (det.status === 'vorrat' || det.status === 'ersetzt') &&
                !det.alreadyInWeekShopping &&
                (det.pantryMatchName
                  ? matchesWithSynonyms(mustItem.name, det.pantryMatchName)
                  : matchesWithSynonyms(mustItem.name, det.name))
            );
          if (matchedFromPantry) {
            scheduledMustIds.add(mustItem.id);
          }
        }
        for (const r of maxPerWeekRules) {
          const needle = r.itemName.trim().toLowerCase();
          const text = [rec.title, rec.summary, ...rec.ingredients.map((ing) => ing.name)]
            .join(' ')
            .toLowerCase();
          if (needle && text.includes(needle)) {
            weeklyExclusionCount.set(r.id, (weeklyExclusionCount.get(r.id) ?? 0) + 1);
          }
        }

        dayProteinSum += levelToNum(rec.nutrients?.protein);
        dayVeggieSum += levelToNum(rec.nutrients?.fiberVeggies);
        dayCarbsSum += levelToNum(rec.nutrients?.carbsEnergy);

        const baseWhyGood = buildWhyGoodForSlot(
          slot,
          scheduleType,
          rec,
          committedAnalysis.usedFromPantry,
          committedAnalysis.matchedOffers,
          { needProtein, needVeggies, needCarbs },
          committedAnalysis.appliedOccasionRules
        );
        const closedReasonForSlot = closedShopDates.has(dateIso)
          ? getShopClosedReason(dateIso, input.preferences.federalState)
          : null;
        const committedUnbuyableCount = committedAnalysis.details.filter(
          (d) => d.necessary && (d.status === 'fehlt' || d.alreadyInWeekShopping)
        ).length;
        const whyGood =
          closedShopDates.has(dateIso) && committedUnbuyableCount === 0
            ? `${baseWhyGood} · Kochbereit aus Vorrat (${closedReasonForSlot ?? 'vor erstem Einkauf'})`
            : closedShopDates.has(dateIso) && committedUnbuyableCount > 0
              ? `${baseWhyGood} · Vorrat reicht heute nicht ganz ohne Einkauf (${committedUnbuyableCount} fehlt)`
              : baseWhyGood;

        // Refrigerated next-day carryover works as long as fridge is not 'tiny', ONLY for warm/reheatable dishes
        const canCarryInFridge = String(input.preferences.storageProfile?.fridge ?? 'medium') !== 'tiny';
        const batchEligible =
          goals.includeBatchLeftovers || goals.focusBatchMode || isBatchDay || passOpts.forceBatchOnTight;
        if (
          slot.slotType === 'dinner' &&
          batchEligible &&
          canCarryInFridge &&
          i + 1 < daysCount &&
          isBatchReheatableDish(rec.title, rec.prepMinutes, slot.slotType, rec.isQuickSnack) &&
          (isBatchDay ||
            rec.servings >= 2 ||
            rec.cookingStyles?.includes('Meal-Prep geeignet') ||
            passOpts.forceBatchOnTight)
        ) {
          const carriedIngs =
            committedAnalysis.usedFromPantry.length > 0
              ? committedAnalysis.usedFromPantry.slice(0, 3)
              : committedAnalysis.details
                  .filter((d) => d.necessary && d.status !== 'optional')
                  .map((d) => d.pantryMatchName || d.name)
                  .slice(0, 3);
          carriedBatchMeal = {
            title: rec.title,
            prepMinutes: rec.prepMinutes,
            usedFromPantry: carriedIngs,
          };
        }

        pickedSlotsById.set(slot.id, {
          id: `pslot-${dateIso}-${slot.id}`,
          slotId: slot.id,
          slotType: slot.slotType,
          label: slot.label,
          time: slot.time,
          iconKey: slot.iconKey,
          title: rec.title,
          prepTime: rec.prepTime,
          prepMinutes: rec.prepMinutes,
          servings: slotServings,
          estimatedCostEur: committedAnalysis.estimatedExtraCostEur,
          storeHint: committedAnalysis.bestStoreHint,
          whyGoodForSlot: whyGood,
          usedFromPantry: committedAnalysis.usedFromPantry,
          buyItems: committedAnalysis.buyItems,
          ingredientDetails: committedAnalysis.details,
          steps: rec.steps,
          sourceTitle: rec.sourceTitle,
          sourceUrl: rec.sourceUrl,
          nutrients: rec.nutrients,
          isQuickAdd: rec.isQuickSnack,
          ...(pinnedReservedEntry
            ? { isReserved: true, reservedRecipeId: pinnedReservedEntry.reservedId }
            : {}),
        });
      }

      const daySlots = daySlotConfigs
        .map((s) => pickedSlotsById.get(s.id))
        .filter((s): s is PlannedMealSlot => Boolean(s));

      const summary = computeDailyNutrientSummary(daySlots);
      const dayCost = Math.round(daySlots.reduce((s, sl) => s + sl.estimatedCostEur, 0) * 100) / 100;
      runningBudgetSpent = Math.round((runningBudgetSpent + dayCost) * 100) / 100;

      const mainSlot =
        daySlots.find((s) => s.slotType === 'dinner') ??
        daySlots.find((s) => s.slotType === 'lunch') ??
        daySlots[0];
      const allPantry = Array.from(new Set(daySlots.flatMap((s) => s.usedFromPantry)));
      const allBuy = Array.from(new Set(daySlots.flatMap((s) => s.buyItems)));
      const storeSet = Array.from(
        new Set(daySlots.map((s) => s.storeHint).filter((st) => st && !st.startsWith('Vorrat')))
      );

      days.push({
        day: dayName,
        dateIso,
        scheduleType,
        mealTitle: mainSlot?.title ?? '',
        prepTime: mainSlot?.prepTime ?? '',
        servings,
        estimatedCostEur: dayCost,
        storeHint: storeSet.length > 0 ? storeSet.slice(0, 2).join(' / ') : 'Vorrat',
        usedFromPantry: allPantry,
        buyItems: allBuy,
        note:
          skippedSlotNotes.length > 0
            ? `${skippedSlotNotes.join(' · ')}${summary.summaryText ? ` — ${summary.summaryText}` : ''}`
            : summary.summaryText,
        slots: daySlots,
        ...(dayDisabledSlotIds.length > 0 ? { disabledSlotIds: dayDisabledSlotIds } : {}),
        dailyNutrientSummary: summary,
      });
      twoDaysAgoMainRecipeIds = prevDayMainRecipeIds;
      prevDayMainRecipeIds = dayMainRecipeIds;
      prevDayMainBases = dayMainBases;
      prevDayMainCuisines = dayMainCuisines;
      prevDayMainFormats = dayMainFormats;
    }

    // Post-pass invariant: guarantee no reserved recipe is ever silently dropped.
    if (input.reservedRecipes && input.reservedRecipes.length > 0) {
      const placedIds = new Set<string>();
      for (const d of days) {
        for (const s of d.slots ?? []) {
          if (s.isReserved && s.reservedRecipeId) {
            placedIds.add(s.reservedRecipeId);
          }
        }
      }
      for (const res of input.reservedRecipes) {
        if (!placedIds.has(res.id) && !unassignedReservedIds.includes(res.id)) {
          unassignedReservedIds.push(res.id);
          reservedWarnings.push(
            `„${res.recipe.title}“ konnte wegen zu wenig freien Essenszeiten nicht platziert werden.`
          );
        }
      }
    }

    const reconciled = buildReconciledWeek(days, strictBudgetEnforced || goals.tightBudgetMode);
    return { ...reconciled, daySlotAlternates, reservedWarnings, unassignedReservedIds };
  }

  function optimizeDownToBudget(
    passResult: ReturnType<typeof runSchedulePass>
  ): {
    reconciled: ReturnType<typeof buildReconciledWeek>;
    adjustedCount: number;
    reservedWarnings: string[];
    unassignedReservedIds: string[];
  } {
    let workingDays = passResult.days;
    let bestRec: ReturnType<typeof buildReconciledWeek> = passResult;
    let adjustedCount = 0;

    if (!(strictBudgetEnforced || goals.tightBudgetMode) || bestRec.totalCost <= planBudgetEur) {
      return {
        reconciled: buildReconciledWeek(bestRec.days, false),
        adjustedCount,
        reservedWarnings: passResult.reservedWarnings,
        unassignedReservedIds: passResult.unassignedReservedIds,
      };
    }

    const swapDeadlineMs = Date.now() + (strictBudgetEnforced ? 2400 : 600);
    const maxIterations = Math.min(20, Math.max(8, daysCount + 4));

    const cleanBatchBaseTitle = (title: string): string =>
      title.replace(/\s*\((?:Batch-Rest|Rest(?:e)?(?: von .*)?)\)\s*$/i, '').trim();

    const isFreshCookedMainSlot = (s: PlannedMealSlot): boolean => {
      if (
        (s.slotType !== 'dinner' && s.slotType !== 'lunch') ||
        s.isBatchLeftover ||
        s.storeHint === 'Vorrat (Batch-Rest)' ||
        s.storeHint === 'Vorrat (Meal-Prep)'
      ) {
        return false;
      }
      if (/(?:tiefkühlpizza|tk-pizza|flammkuchen|tk-lasagne|tk-gemüsepfanne|toast|stulle|brot\b|sandwich)/i.test(s.title)) {
        return false;
      }
      const catalogRec = fullPoolLookup.get(s.title.trim().toLowerCase());
      if (catalogRec?.isConvenienceMeal) return false;
      return isBatchReheatableDish(s.title, s.prepMinutes, s.slotType, s.isQuickAdd);
    };

    const isBatchLeftoverSlot = (s: PlannedMealSlot): boolean =>
      Boolean(s.isBatchLeftover || s.storeHint === 'Vorrat (Batch-Rest)' || /\(Batch-Rest/i.test(s.title));

    const strictUltraTightSwap = strictBudgetEnforced && daysCount >= 10 && planBudgetEur <= daysCount * 1.15;
    const effectiveMainWeeklyLimit =
      daysCount >= 7 && !strictUltraTightSwap && poolBase.length >= 10 ? Math.min(weeklyRepeatLimit, 1) : weeklyRepeatLimit;
    const maxTotalMainRepeats =
      daysCount >= 7 && poolBase.length >= 10
        ? strictUltraTightSwap
          ? Math.min(3, Math.ceil(daysCount / 7) * weeklyRepeatLimit)
          : Math.max(1, Math.min(2, Math.ceil(daysCount / 7)))
        : Math.max(weeklyRepeatLimit, Math.ceil(daysCount / 7) * weeklyRepeatLimit);
    const getBaseDiversityTieBreakerEur = (rec: RecipeCard, dayIdx: number, planDays: MealPlanDay[]): number => {
      const recBase = inferRecipeCoreBase(rec);
      const recCuisine = inferRecipeCuisineFamily(rec);
      const recFormat = inferRecipeDishFormat(rec);
      let penalty = 0;
      const sameDayPen = strictUltraTightSwap ? 0.08 : 0.35;
      const adjDayPen = strictUltraTightSwap ? 0.02 : 0.18;
      const sameDayStylePen = strictUltraTightSwap ? 0.04 : 0.18;
      const adjDayStylePen = strictUltraTightSwap ? 0.01 : 0.09;
      for (const checkIdx of [dayIdx - 1, dayIdx, dayIdx + 1]) {
        const d = planDays[checkIdx];
        if (!d) continue;
        for (const sl of d.slots ?? []) {
          if (sl.slotType === 'breakfast' || isBatchLeftoverSlot(sl)) continue;
          const slRec = fullPoolLookup.get(sl.title.trim().toLowerCase());
          const synth = slRec ?? { title: sl.title };
          if (recBase !== 'gemischt' && inferRecipeCoreBase(synth) === recBase) {
            penalty += checkIdx === dayIdx ? sameDayPen : adjDayPen;
          }
          if (recCuisine !== 'international' && inferRecipeCuisineFamily(synth) === recCuisine) {
            penalty += checkIdx === dayIdx ? sameDayStylePen : adjDayStylePen;
          }
          if (recFormat !== 'sonstiges' && inferRecipeDishFormat(synth) === recFormat) {
            penalty += checkIdx === dayIdx ? sameDayStylePen : adjDayStylePen;
          }
        }
      }
      return penalty;
    };
    const isMainRecipeAllowedForSwap = (
      planDays: MealPlanDay[],
      dayIdx: number,
      slotType: MealSlotType,
      lowTitle: string,
      sameDayOtherTitles: Set<string>
    ): boolean => {
      if (sameDayOtherTitles.has(lowTitle)) return false;
      if (slotType === 'breakfast') return true;
      for (const adjIdx of [dayIdx - 1, dayIdx + 1]) {
        const adjDay = planDays[adjIdx];
        if (!adjDay) continue;
        for (const adjSlot of adjDay.slots ?? []) {
          if (
            adjSlot.slotId !== 'breakfast' &&
            !isBatchLeftoverSlot(adjSlot) &&
            adjSlot.title.trim().toLowerCase() === lowTitle
          ) {
            return false;
          }
        }
      }
      const blockStart = Math.floor(dayIdx / 7) * 7;
      const blockDays = planDays.slice(blockStart, blockStart + 7);
      let blockUses = 0;
      for (const bd of blockDays) {
        for (const bs of bd.slots ?? []) {
          if (
            bs.slotId !== 'breakfast' &&
            !isBatchLeftoverSlot(bs) &&
            bs.title.trim().toLowerCase() === lowTitle
          ) {
            blockUses += 1;
          }
        }
      }
      if (blockUses >= effectiveMainWeeklyLimit) return false;
      let totalUses = 0;
      for (const pd of planDays) {
        for (const ps of pd.slots ?? []) {
          if (
            ps.slotId !== 'breakfast' &&
            !isBatchLeftoverSlot(ps) &&
            ps.title.trim().toLowerCase() === lowTitle
          ) {
            totalUses += 1;
          }
        }
      }
      return totalUses < maxTotalMainRepeats;
    };

    const getCoveredMustIds = (planDays: MealPlanDay[], pantryOnly = true): Set<string> => {
      const covered = new Set<string>();
      if (mustIncludeItems.length === 0) return covered;
      for (const d of planDays) {
        for (const sl of d.slots ?? []) {
          const slotTerms = pantryOnly
            ? [
                ...sl.usedFromPantry,
                ...(sl.ingredientDetails ?? [])
                  .filter(
                    (det) =>
                      !det.alreadyInWeekShopping &&
                      (det.status === 'vorrat' || det.status === 'ersetzt')
                  )
                  .map((det) => det.pantryMatchName || det.name),
              ]
            : [
                sl.title,
                ...sl.usedFromPantry,
                ...(sl.ingredientDetails ?? []).map((det) => det.name),
              ];
          for (const mustItem of mustIncludeItems) {
            if (slotTerms.some((t) => matchesWithSynonyms(mustItem.name, t))) {
              covered.add(mustItem.id);
            }
          }
        }
      }
      return covered;
    };

    const buildSwappedSlot = (curSlot: PlannedMealSlot, cand: RecipeCard): PlannedMealSlot => ({
      ...curSlot,
      title: cand.title,
      prepTime: cand.prepTime,
      prepMinutes: cand.prepMinutes,
      steps: cand.steps,
      sourceTitle: cand.sourceTitle,
      sourceUrl: cand.sourceUrl,
      nutrients: cand.nutrients,
      storeHint: 'Vorrat',
      isBatchLeftover: false,
      whyGoodForSlot: `${curSlot.label}: budget-optimiert für ${planBudgetEur.toFixed(0)} € Wochenbudget.`,
      ingredientDetails: cand.ingredients.map((ing) => ({
        name: ing.name,
        amount: ing.amount,
        status: ing.status === 'optional_weggelassen' ? 'optional' : 'fehlt',
        necessary: ing.status !== 'optional_weggelassen',
      })),
      usedFromPantry: [],
      buyItems: [],
      estimatedCostEur: cand.estimatedExtraCostEur,
    });

    const baseRecipeCostCache = new Map<string, number>();
    const getBaseRecipeCost = (rec: RecipeCard): number => {
      const cached = baseRecipeCostCache.get(rec.id);
      if (cached !== undefined) return cached;
      const cost = analyzeRecipeIngredients(
        rec,
        input.inventory,
        input.offers,
        input.preferences,
        input.todayIso,
        {
          lookupCache,
          offerOverrides,
          skippedBuyKeys: skippedBuyKeySet,
        }
      ).estimatedExtraCostEur;
      baseRecipeCostCache.set(rec.id, cost);
      return cost;
    };
    const getLiveRecipeCost = (
      rec: RecipeCard,
      recSnapshot: ReturnType<typeof buildReconciledWeek>,
      cookDateIso?: string
    ): number =>
      analyzeRecipeIngredients(
        rec,
        input.inventory,
        input.offers,
        input.preferences,
        input.todayIso,
        {
          remainingUses: recSnapshot.remainingUses,
          purchasedPackages: recSnapshot.purchasedPackages,
          consumeLedger: false,
          lookupCache,
          offerOverrides,
          skippedBuyKeys: skippedBuyKeySet,
          ...(cookDateIso ? { cookDateIso } : {}),
        }
      ).estimatedExtraCostEur;

    // Keep every (Batch-Rest ...) slot strictly bound to an actual cooked dinner/lunch in the preceding 1-2 days
    const reconcileBatchLeftovers = (
      planDays: MealPlanDay[],
      avoidIngredientName?: string
    ): MealPlanDay[] => {
      const nextDays = planDays.map((d) => ({ ...d, slots: d.slots ? [...d.slots] : undefined }));
      for (let dIdx = 0; dIdx < nextDays.length; dIdx += 1) {
        const day = nextDays[dIdx];
        if (!day?.slots || day.slots.length === 0) continue;
        for (let slotIdx = 0; slotIdx < day.slots.length; slotIdx += 1) {
          const curSlot = day.slots[slotIdx]!;
          if (!isBatchLeftoverSlot(curSlot)) continue;

          const baseTitleLow = cleanBatchBaseTitle(curSlot.title).toLowerCase();
          const sameDayOtherTitles = new Set(
            day.slots
              .filter((_, idx) => idx !== slotIdx)
              .map((s) => cleanBatchBaseTitle(s.title).toLowerCase())
          );

          const prevSources: Array<{ slot: PlannedMealSlot; dayIdx: number; dayLabel: string }> = [];
          for (const backOffset of [1, 2]) {
            const pIdx = dIdx - backOffset;
            if (pIdx < 0) continue;
            const prevDay = nextDays[pIdx];
            if (!prevDay?.slots) continue;
            const orderedPrev = [
              ...prevDay.slots.filter((s) => s.slotType === 'dinner'),
              ...prevDay.slots.filter((s) => s.slotType === 'lunch'),
            ];
            for (const ps of orderedPrev) {
              if (!isFreshCookedMainSlot(ps)) continue;
              if (sameDayOtherTitles.has(cleanBatchBaseTitle(ps.title).toLowerCase())) continue;
              prevSources.push({ slot: ps, dayIdx: pIdx, dayLabel: prevDay.day });
            }
          }

          const exactSource = prevSources.find(
            (src) =>
              cleanBatchBaseTitle(src.slot.title).toLowerCase() === baseTitleLow &&
              (!/von gestern/i.test(curSlot.title) || src.dayIdx === dIdx - 1)
          );
          const chosenSource = exactSource ?? prevSources[0];
          if (chosenSource) {
            const srcClean = cleanBatchBaseTitle(chosenSource.slot.title);
            const fromLabel =
              chosenSource.dayIdx === dIdx - 1 ? 'gestern' : chosenSource.dayLabel.slice(0, 2);
            const srcPantry = extractBatchRestIngredients(chosenSource.slot);
            day.slots[slotIdx] = {
              ...curSlot,
              title: `${srcClean} (Batch-Rest von ${fromLabel})`,
              prepTime: '8 Min.',
              prepMinutes: 8,
              estimatedCostEur: 0,
              storeHint: 'Vorrat (Batch-Rest)',
              isBatchLeftover: true,
              whyGoodForSlot:
                chosenSource.dayIdx === dIdx - 1
                  ? 'Automatisches Aufwärmen aus dem gestrigen Vorkoch-Batch — 0 € Zusatzkosten & kein Aufwand.'
                  : `Budget-Batch von ${chosenSource.dayLabel}: 0,00 € Zusatzkauf & spart Kochzeit.`,
              usedFromPantry: srcPantry,
              buyItems: [],
              ingredientDetails: srcPantry.map((n) => ({
                name: n,
                amount: 'bereits vorgekocht',
                status: 'vorrat' as const,
                necessary: true,
              })),
              steps: [`Portion „${srcClean}“ schonend in Pfanne oder Topf erwärmen.`],
              sourceTitle: chosenSource.slot.sourceTitle,
              sourceUrl: chosenSource.slot.sourceUrl,
              nutrients: chosenSource.slot.nutrients,
              isQuickAdd: false,
            };
          } else {
            const slotKey = `${day.dateIso}::${curSlot.slotId}`;
            const targetServingsForDay = Math.max(1, curSlot.servings || day.servings || 1);
            const isPantryOnlyOnClosedDay = (rec: RecipeCard): boolean => {
              if (!closedShopDates.has(day.dateIso)) return true;
              const check = analyzeRecipeIngredients(
                rec,
                input.inventory,
                input.offers,
                input.preferences,
                input.todayIso,
                {
                  remainingUses: bestRec.remainingUses,
                  purchasedPackages: bestRec.purchasedPackages,
                  consumeLedger: false,
                  lookupCache,
                  offerOverrides,
                  skippedBuyKeys: skippedBuyKeySet,
                  skipDisplayMetadata: true,
                  targetServings: targetServingsForDay,
                  cookDateIso: day.dateIso,
                }
              );
              return check.details.every(
                (d) => !d.necessary || (d.status !== 'fehlt' && !d.alreadyInWeekShopping)
              );
            };
            const poolAlts = passResult.daySlotAlternates.get(slotKey) ?? [];
            const candidates = poolAlts.filter((rec) => {
              const lowTitle = rec.title.trim().toLowerCase();
              return (
                isMainRecipeAllowedForSwap(nextDays, dIdx, curSlot.slotType, lowTitle, sameDayOtherTitles) &&
                isPantryOnlyOnClosedDay(rec)
              );
            });
            const usesAvoided = (rec: RecipeCard): boolean =>
              Boolean(
                avoidIngredientName &&
                  rec.ingredients.some((ing) => matchesWithSynonyms(avoidIngredientName, ing.name))
              );
            const altCand =
              [...candidates].sort((a, b) => {
                const avA = usesAvoided(a) ? 1 : 0;
                const avB = usesAvoided(b) ? 1 : 0;
                if (avA !== avB) return avA - avB;
                return getLiveRecipeCost(a, bestRec, day.dateIso) - getLiveRecipeCost(b, bestRec, day.dateIso);
              })[0] ??
              poolAlts.find(
                (rec) =>
                  !sameDayOtherTitles.has(rec.title.trim().toLowerCase()) &&
                  !usesAvoided(rec) &&
                  isPantryOnlyOnClosedDay(rec)
              ) ??
              poolAlts.find(
                (rec) =>
                  !sameDayOtherTitles.has(rec.title.trim().toLowerCase()) &&
                  isPantryOnlyOnClosedDay(rec)
              ) ??
              (closedShopDates.has(day.dateIso)
                ? undefined
                : poolAlts.find(
                    (rec) => !sameDayOtherTitles.has(rec.title.trim().toLowerCase())
                  ));
            if (altCand) {
              day.slots[slotIdx] = buildSwappedSlot(curSlot, altCand);
            }
          }
        }
      }
      return nextDays;
    };

    const baselineMustCount = getCoveredMustIds(workingDays).size;

    const aggregateExpensiveBuysByBaseKey = (
      shoppingList: PlannedShoppingItem[],
      limit = 16
    ): Array<{ baseKey: string; name: string; priceEur: number }> => {
      const grouped = new Map<string, { baseKey: string; name: string; priceEur: number }>();
      for (const b of shoppingList) {
        if (b.priceEur <= 0) continue;
        const aggKey = b.baseKey ?? b.key;
        const prev = grouped.get(aggKey);
        if (prev) {
          prev.priceEur = Math.round((prev.priceEur + b.priceEur) * 100) / 100;
        } else {
          grouped.set(aggKey, { baseKey: aggKey, name: b.name, priceEur: b.priceEur });
        }
      }
      return Array.from(grouped.values())
        .sort((a, b) => b.priceEur - a.priceEur)
        .slice(0, limit);
    };

    const cheapBreakfastPool = poolBase
      .filter((r) => (r.mealTypes ?? []).includes('breakfast'))
      .map((r) => ({
        rec: r,
        cost: getBaseRecipeCost(r),
      }))
      .sort((a, b) => a.cost - b.cost)
      .slice(0, 6)
      .map((x) => x.rec);

    const cheapMainPoolByType = {
      lunch: poolBase
        .filter((r) => (r.mealTypes ?? []).includes('lunch'))
        .map((r) => ({ rec: r, cost: getBaseRecipeCost(r) }))
        .filter((x) => x.cost <= 2.6)
        .sort((a, b) => a.cost - b.cost)
        .slice(0, 18)
        .map((x) => x.rec),
      dinner: poolBase
        .filter((r) => (r.mealTypes ?? []).includes('dinner'))
        .map((r) => ({ rec: r, cost: getBaseRecipeCost(r) }))
        .filter((x) => x.cost <= 2.6)
        .sort((a, b) => a.cost - b.cost)
        .slice(0, 18)
        .map((x) => x.rec),
    };

    const buildFallbackCandidates = (
      trialPlanDays: MealPlanDay[],
      dayIdx: number,
      curSlot: PlannedMealSlot,
      sameDayOtherTitles: Set<string>,
      avoidBuyKey?: string | Set<string>,
      avoidBuyName?: string | Set<string>,
      snapshotRemaining?: Map<string, number>,
      snapshotPackages?: Map<string, PurchasedPackageEntry>
    ) => {
      const cookDateIso = trialPlanDays[dayIdx]!.dateIso;
      const slotKey = `${cookDateIso}::${curSlot.slotId}`;
      const slotAlts = passResult.daySlotAlternates.get(slotKey) ?? [];
      const mergedMap = new Map<string, RecipeCard>();
      for (const rec of slotAlts) mergedMap.set(rec.id, rec);
      if (curSlot.slotType === 'breakfast') {
        for (const rec of cheapBreakfastPool) mergedMap.set(rec.id, rec);
      } else {
        const allAreBreakfast =
          slotAlts.length > 0 &&
          slotAlts.every(
            (r) =>
              (r.mealTypes ?? []).includes('breakfast') &&
              !(r.mealTypes ?? []).includes(curSlot.slotType)
          );
        const poolExtra = allAreBreakfast
          ? cheapBreakfastPool
          : cheapMainPoolByType[curSlot.slotType === 'lunch' ? 'lunch' : 'dinner'];
        for (const rec of poolExtra) mergedMap.set(rec.id, rec);
      }
      const remUses = snapshotRemaining ?? bestRec.remainingUses;
      const pkgMap = snapshotPackages ?? bestRec.purchasedPackages;
      return Array.from(mergedMap.values())
        .filter((rec) => {
          const lowTitle = rec.title.trim().toLowerCase();
          if (lowTitle === curSlot.title.trim().toLowerCase()) return false;
          if (!isMainRecipeAllowedForSwap(trialPlanDays, dayIdx, curSlot.slotType, lowTitle, sameDayOtherTitles)) {
            return false;
          }
          if (avoidBuyKey && avoidBuyName) {
            const keySet = typeof avoidBuyKey === 'string' ? null : avoidBuyKey;
            const nameSet = typeof avoidBuyName === 'string' ? null : avoidBuyName;
            return !rec.ingredients.some((ing) => {
              if (ing.status === 'optional_weggelassen') return false;
              const ck = canonicalBuyKey(ing.name);
              if (keySet ? keySet.has(ck) : ck === avoidBuyKey) return true;
              if (nameSet) {
                for (const nm of nameSet) {
                  if (matchesWithSynonyms(ing.name, nm)) return true;
                }
                return false;
              }
              return matchesWithSynonyms(ing.name, avoidBuyName as string);
            });
          }
          return true;
        })
        .filter((rec) => {
          if (!closedShopDates.has(cookDateIso)) return true;
          const quickCheck = analyzeRecipeIngredients(
            rec,
            input.inventory,
            input.offers,
            input.preferences,
            input.todayIso,
            {
              remainingUses: remUses,
              purchasedPackages: pkgMap,
              consumeLedger: false,
              lookupCache,
              offerOverrides,
              skippedBuyKeys: skippedBuyKeySet,
              skipDisplayMetadata: true,
              targetServings: Math.max(1, curSlot.servings || trialPlanDays[dayIdx]?.servings || 1),
              cookDateIso,
            }
          );
          return quickCheck.details.every(
            (d) => !d.necessary || (d.status !== 'fehlt' && !d.alreadyInWeekShopping)
          );
        })
        .map((rec) => {
          const analysis = analyzeRecipeIngredients(
            rec,
            input.inventory,
            input.offers,
            input.preferences,
            input.todayIso,
            {
              remainingUses: remUses,
              purchasedPackages: pkgMap,
              consumeLedger: false,
              lookupCache,
              offerOverrides,
              skippedBuyKeys: skippedBuyKeySet,
              skipDisplayMetadata: true,
              targetServings: Math.max(1, curSlot.servings || trialPlanDays[dayIdx]?.servings || 1),
              cookDateIso,
            }
          );
          const liveCost = analysis.estimatedExtraCostEur;
          let multiUseBonus = 0;
          if (strictBudgetEnforced && analysis.newPurchases.length > 0) {
            for (const np of analysis.newPurchases) {
              if (np.estimatedPackUses >= 4) {
                multiUseBonus += 0.12;
              }
            }
          }
          return {
            rec,
            liveCost,
            sortScore: liveCost - multiUseBonus + getBaseDiversityTieBreakerEur(rec, dayIdx, trialPlanDays),
          };
        })
        .sort((a, b) => a.sortScore - b.sortScore);
    };

    const clonePurchasedPackages = (
      src: Map<string, PurchasedPackageEntry>
    ): Map<string, PurchasedPackageEntry> => {
      const cloned = new Map<string, PurchasedPackageEntry>();
      for (const [k, v] of src.entries()) {
        cloned.set(k, { ...v });
      }
      return cloned;
    };

    // Step A: Targeted elimination of costliest shared shopping items & split freshness batches
    const runStepAElimination = (maxIters: number, deadlineMs: number) => {
      for (let itemIter = 0; itemIter < maxIters; itemIter += 1) {
        if (bestRec.totalCost <= planBudgetEur || Date.now() >= deadlineMs) break;
        const groupedBuys = aggregateExpensiveBuysByBaseKey(bestRec.plannedShoppingList, 16).map((g) => ({
          baseKey: g.baseKey,
          name: g.name,
          priceEur: g.priceEur,
          batchDateSet: null as Set<string> | null,
          batchTitleSet: null as Set<string> | null,
        }));
        const splitBatchTargets = bestRec.plannedShoppingList
          .filter((b) => b.key.includes('__b') && b.priceEur > 0 && (b.usages?.length ?? 0) > 0)
          .map((b) => ({
            baseKey: b.baseKey ?? b.key,
            name: b.name,
            priceEur: b.priceEur,
            batchDateSet: new Set(b.usages!.map((u) => u.dateIso)),
            batchTitleSet: new Set(b.usages!.map((u) => u.recipeTitle.trim().toLowerCase())),
          }));
        const expensiveBuys = [...splitBatchTargets, ...groupedBuys].sort((a, b) => b.priceEur - a.priceEur);

        let itemDropped = false;
        for (const buyItem of expensiveBuys) {
          if (Date.now() >= deadlineMs) break;
          const matchingRefs: Array<{ dayIdx: number; slotIdx: number }> = [];
          workingDays.forEach((d, dayIdx) => {
            if (buyItem.batchDateSet && !buyItem.batchDateSet.has(d.dateIso)) return;
            (d.slots ?? []).forEach((sl, slotIdx) => {
              if (sl.isReserved || sl.storeHint === 'Vorrat (Meal-Prep)' || sl.storeHint === 'Vorrat (Batch-Rest)') return;
              if (buyItem.batchTitleSet && !buyItem.batchTitleSet.has(sl.title.trim().toLowerCase())) return;
              const usesBuy =
                sl.buyItems.some((bi) => matchesWithSynonyms(bi, buyItem.name)) ||
                (sl.ingredientDetails ?? []).some(
                  (det) =>
                    (det.status === 'fehlt' || det.alreadyInWeekShopping) &&
                    (canonicalBuyKey(det.name) === buyItem.baseKey || matchesWithSynonyms(det.name, buyItem.name))
                );
              if (usesBuy) {
                matchingRefs.push({ dayIdx, slotIdx });
              }
            });
          });
          if (matchingRefs.length === 0 || matchingRefs.length > Math.max(8, daysCount)) continue;

          // Build a vacated snapshot so freed pantry reserves & packages are visible across all Step A swaps
          const vacatedDays: MealPlanDay[] = workingDays.map((d) => ({ ...d, slots: d.slots ? [...d.slots] : undefined }));
          for (const ref of matchingRefs) {
            const cur = vacatedDays[ref.dayIdx]?.slots?.[ref.slotIdx];
            if (cur) {
              vacatedDays[ref.dayIdx]!.slots![ref.slotIdx] = {
                ...cur,
                title: '__vacated__',
                ingredientDetails: [],
                usedFromPantry: [],
                buyItems: [],
                estimatedCostEur: 0,
              };
            }
          }
          const vacatedRec = buildReconciledWeek(vacatedDays, true);
          const simRemUses = new Map(vacatedRec.remainingUses);
          const simPackages = clonePurchasedPackages(vacatedRec.purchasedPackages);

          const trialDays: MealPlanDay[] = workingDays.map((d) => ({ ...d, slots: d.slots ? [...d.slots] : undefined }));
          let replacedAll = true;
          for (const ref of matchingRefs) {
            const day = trialDays[ref.dayIdx];
            const curSlot = day?.slots?.[ref.slotIdx];
            if (!day || !curSlot) {
              replacedAll = false;
              break;
            }
            const sameDayOtherTitles = new Set(
              (day.slots ?? [])
                .filter((_, idx) => idx !== ref.slotIdx)
                .map((s) => s.title.trim().toLowerCase())
            );
            const alts = buildFallbackCandidates(
              trialDays,
              ref.dayIdx,
              curSlot,
              sameDayOtherTitles,
              buyItem.baseKey,
              buyItem.name,
              simRemUses,
              simPackages
            );
            const pick = alts[0]?.rec;
            if (!pick) {
              replacedAll = false;
              break;
            }
            analyzeRecipeIngredients(
              pick,
              input.inventory,
              input.offers,
              input.preferences,
              input.todayIso,
              {
                remainingUses: simRemUses,
                purchasedPackages: simPackages,
                consumeLedger: true,
                lookupCache,
                offerOverrides,
                skippedBuyKeys: skippedBuyKeySet,
                skipDisplayMetadata: true,
                cookDateIso: day.dateIso,
              }
            );
            trialDays[ref.dayIdx]!.slots![ref.slotIdx] = buildSwappedSlot(curSlot, pick);
          }

          if (replacedAll) {
            const syncedTrialDays = reconcileBatchLeftovers(trialDays, buyItem.name);
            if (getCoveredMustIds(syncedTrialDays, false).size < baselineMustCount) continue;
            const trialRec = buildReconciledWeek(syncedTrialDays, true);
            if (getCoveredMustIds(trialRec.days, true).size < baselineMustCount) continue;
            if (trialRec.totalCost + 0.005 < bestRec.totalCost) {
              workingDays = trialRec.days;
              bestRec = trialRec;
              adjustedCount += matchingRefs.length;
              itemDropped = true;
              break;
            }
          }
        }
        if (!itemDropped) break;
      }
    };

    runStepAElimination(8, swapDeadlineMs);

    const runStepBSwaps = (itersLimit: number, deadlineMs: number) => {
      for (let iter = 0; iter < itersLimit; iter += 1) {
        if (bestRec.totalCost <= planBudgetEur || Date.now() >= deadlineMs) break;

        const costlyRefs: Array<{ dayIdx: number; slotIdx: number; cost: number; key: string }> = [];
        workingDays.forEach((d, dayIdx) => {
          (d.slots ?? []).forEach((sl, slotIdx) => {
            if (
              !sl.isReserved &&
              sl.estimatedCostEur > 0 &&
              sl.storeHint !== 'Vorrat (Meal-Prep)' &&
              sl.storeHint !== 'Vorrat (Batch-Rest)'
            ) {
              costlyRefs.push({
                dayIdx,
                slotIdx,
                cost: sl.estimatedCostEur,
                key: `${d.dateIso}::${sl.slotId}`,
              });
            }
          });
        });
        if (costlyRefs.length === 0) break;
        costlyRefs.sort((a, b) => b.cost - a.cost);

        let improved = false;
        for (const ref of costlyRefs.slice(0, strictBudgetEnforced ? 6 : 4)) {
          if (Date.now() >= deadlineMs) break;
          const day = workingDays[ref.dayIdx];
          const curSlot = day?.slots?.[ref.slotIdx];
          if (!day || !curSlot) continue;

          const sameDayOtherTitles = new Set(
            (day.slots ?? [])
              .filter((_, idx) => idx !== ref.slotIdx)
              .map((s) => s.title.trim().toLowerCase())
          );

          const sortedAlts = buildFallbackCandidates(workingDays, ref.dayIdx, curSlot, sameDayOtherTitles)
            .slice(0, 3)
            .map((x) => x.rec);

          let bestCandidateSwap: { nextDays: MealPlanDay[]; recResult: ReturnType<typeof buildReconciledWeek> } | null = null;

          for (const cand of sortedAlts) {
            if (Date.now() >= deadlineMs) break;
            const testSlot = buildSwappedSlot(curSlot, cand);
            const rawTrialDays = workingDays.map((d, dIdx) => {
              if (dIdx !== ref.dayIdx) return d;
              const nextSlots = [...(d.slots ?? [])];
              nextSlots[ref.slotIdx] = testSlot;
              return { ...d, slots: nextSlots };
            });
            const trialDays = reconcileBatchLeftovers(rawTrialDays);
            if (getCoveredMustIds(trialDays, false).size < baselineMustCount) continue;
            const trialRec = buildReconciledWeek(trialDays, true);
            if (getCoveredMustIds(trialRec.days, true).size < baselineMustCount) continue;
            if (
              trialRec.totalCost + 0.005 <
              (bestCandidateSwap ? bestCandidateSwap.recResult.totalCost : bestRec.totalCost)
            ) {
              bestCandidateSwap = { nextDays: trialRec.days, recResult: trialRec };
            }
          }

          if (bestCandidateSwap) {
            workingDays = bestCandidateSwap.nextDays;
            bestRec = bestCandidateSwap.recResult;
            adjustedCount += 1;
            improved = true;
            break;
          }
        }

        if (!improved) break;
      }
    };

    // Step B: Single-slot cost swaps
    runStepBSwaps(maxIterations, swapDeadlineMs);

    // Step C: Strict budget safeguard — convert costliest lunches (and if still over strict budget, secondary dinners) to 0-EUR Batch-Rest from yesterday's cooked meal
    const canCarryInFridge = String(input.preferences.storageProfile?.fridge ?? 'medium') !== 'tiny';
    if (strictBudgetEnforced && bestRec.totalCost > planBudgetEur && canCarryInFridge) {
      const convertSlotToBatchRest = (
        dayIdx: number,
        slotIdx: number,
        srcSlot: PlannedMealSlot,
        srcDay: string
      ) => {
        const dayHasBatch = (workingDays[dayIdx]?.slots ?? []).some(
          (s, idx) => idx !== slotIdx && isBatchLeftoverSlot(s)
        );
        if (dayHasBatch) return;
        const cleanTitle = cleanBatchBaseTitle(srcSlot.title);
        const srcPantry = extractBatchRestIngredients(srcSlot);
        const rawTrialDays = workingDays.map((d, dIdx) => {
          if (dIdx !== dayIdx) return d;
          const nextSlots = [...(d.slots ?? [])];
          const curSlot = nextSlots[slotIdx]!;
          nextSlots[slotIdx] = {
            ...curSlot,
            title: `${cleanTitle} (Batch-Rest von ${srcDay.slice(0, 2)})`,
            prepTime: '8 Min.',
            prepMinutes: 8,
            estimatedCostEur: 0,
            storeHint: 'Vorrat (Batch-Rest)',
            isBatchLeftover: true,
            whyGoodForSlot: `Budget-Batch von ${srcDay}: 0,00 € Zusatzkauf & spart Kochzeit.`,
            usedFromPantry: srcPantry,
            buyItems: [],
            ingredientDetails: srcPantry.map((n) => ({
              name: n,
              amount: 'bereits vorgekocht',
              status: 'vorrat' as const,
              necessary: true,
            })),
            steps: [`Portion „${cleanTitle}“ schonend erwärmen.`],
            isQuickAdd: false,
          };
          return { ...d, slots: nextSlots };
        });
        const trialDays = reconcileBatchLeftovers(rawTrialDays);
        if (getCoveredMustIds(trialDays, false).size < baselineMustCount) return;
        const trialRec = buildReconciledWeek(trialDays, true);
        if (getCoveredMustIds(trialRec.days, true).size < baselineMustCount) return;
        if (trialRec.totalCost + 0.005 < bestRec.totalCost) {
          workingDays = trialRec.days;
          bestRec = trialRec;
          adjustedCount += 1;
        }
      };

      const countWeekBatchRests = (planDays: MealPlanDay[], dayIdx: number): number => {
        const bStart = Math.floor(dayIdx / 7) * 7;
        return planDays
          .slice(bStart, bStart + 7)
          .reduce((acc, d) => acc + ((d.slots ?? []).some((s) => isBatchLeftoverSlot(s)) ? 1 : 0), 0);
      };
      const hasAdjacentBatchDay = (planDays: MealPlanDay[], dayIdx: number): boolean =>
        [dayIdx - 1, dayIdx + 1].some(
          (idx) => idx >= 0 && idx < planDays.length && (planDays[idx]?.slots ?? []).some((s) => isBatchLeftoverSlot(s))
        );
      const stepCMaxBatchPerWeek = goals.focusBatchMode ? 5 : 2;

      const collectBatchCandidates = (targetSlotType: 'lunch' | 'dinner') => {
        const list: Array<{ dayIdx: number; slotIdx: number; cost: number; srcSlot: PlannedMealSlot; srcDay: string }> = [];
        for (let dIdx = 1; dIdx < workingDays.length; dIdx += 1) {
          if ((workingDays[dIdx]?.slots ?? []).some((s) => isBatchLeftoverSlot(s))) continue;
          const sameDayOtherTitles = new Set(
            (workingDays[dIdx]?.slots ?? [])
              .filter((s) => s.slotType !== targetSlotType)
              .map((s) => cleanBatchBaseTitle(s.title).toLowerCase())
          );
          const candidatePrevSlots = [
            ...(workingDays[dIdx - 1]?.slots ?? []).map((s) => ({ s, dayLabel: workingDays[dIdx - 1]!.day })),
            ...(dIdx >= 2 ? (workingDays[dIdx - 2]?.slots ?? []).map((s) => ({ s, dayLabel: workingDays[dIdx - 2]!.day })) : []),
          ];
          const prevMealEntry = candidatePrevSlots.find(
            ({ s }) =>
              isFreshCookedMainSlot(s) &&
              !sameDayOtherTitles.has(cleanBatchBaseTitle(s.title).toLowerCase())
          );
          const curIdx = (workingDays[dIdx]?.slots ?? []).findIndex(
            (s) =>
              s.slotType === targetSlotType &&
              s.estimatedCostEur > 0 &&
              !s.isReserved &&
              !isBatchLeftoverSlot(s) &&
              s.storeHint !== 'Vorrat (Meal-Prep)'
          );
          if (prevMealEntry && curIdx >= 0) {
            list.push({
              dayIdx: dIdx,
              slotIdx: curIdx,
              cost: workingDays[dIdx]!.slots![curIdx]!.estimatedCostEur,
              srcSlot: prevMealEntry.s,
              srcDay: prevMealEntry.dayLabel,
            });
          }
        }
        list.sort((a, b) => b.cost - a.cost);
        return list;
      };

      if (bestRec.totalCost > planBudgetEur) {
        const stepCDeadlineMs = Date.now() + 1800;
        for (let bPass = 0; bPass < 8 && bestRec.totalCost > planBudgetEur && Date.now() < stepCDeadlineMs; bPass += 1) {
          const costlyDinBuys = aggregateExpensiveBuysByBaseKey(bestRec.plannedShoppingList, 16);
          let bestBuySwap: {
            trialRec: ReturnType<typeof buildReconciledWeek>;
            refCount: number;
          } | null = null;
          for (const buyItem of costlyDinBuys) {
            if (Date.now() >= stepCDeadlineMs) break;
            const refs: Array<{ dayIdx: number; slotIdx: number }> = [];
            workingDays.forEach((d, dayIdx) => {
              (d.slots ?? []).forEach((sl, slotIdx) => {
                if (sl.isReserved || isBatchLeftoverSlot(sl) || sl.storeHint === 'Vorrat (Meal-Prep)') {
                  return;
                }
                const usesBuy =
                  sl.buyItems.some((bi) => matchesWithSynonyms(bi, buyItem.name)) ||
                  (sl.ingredientDetails ?? []).some(
                    (det) =>
                      (det.status === 'fehlt' || det.alreadyInWeekShopping) &&
                      (canonicalBuyKey(det.name) === buyItem.baseKey || matchesWithSynonyms(det.name, buyItem.name))
                  );
                if (usesBuy) {
                  refs.push({ dayIdx, slotIdx });
                }
              });
            });
            if (refs.length === 0 || refs.length > 12) continue;

            const vacatedDaysC: MealPlanDay[] = workingDays.map((d) => ({ ...d, slots: d.slots ? [...d.slots] : undefined }));
            for (const { dayIdx, slotIdx } of refs) {
              const cur = vacatedDaysC[dayIdx]?.slots?.[slotIdx];
              if (cur) {
                vacatedDaysC[dayIdx]!.slots![slotIdx] = {
                  ...cur,
                  title: '__vacated__',
                  ingredientDetails: [],
                  usedFromPantry: [],
                  buyItems: [],
                  estimatedCostEur: 0,
                };
              }
            }
            const vacatedRecC = buildReconciledWeek(vacatedDaysC, true);
            const simRemC = new Map(vacatedRecC.remainingUses);
            const simPkgC = clonePurchasedPackages(vacatedRecC.purchasedPackages);

            const rawTrialDays = workingDays.map((d) => ({ ...d, slots: d.slots ? [...d.slots] : undefined }));
            let allReplaced = true;
            for (const { dayIdx, slotIdx } of refs) {
              const curSlot = rawTrialDays[dayIdx]!.slots![slotIdx]!;
              const sameDayOtherTitles = new Set(
                (rawTrialDays[dayIdx]?.slots ?? [])
                  .filter((_, idx) => idx !== slotIdx)
                  .map((s) => cleanBatchBaseTitle(s.title).toLowerCase())
              );
              const dayAlreadyHasBatch = (rawTrialDays[dayIdx]?.slots ?? []).some((s) => isBatchLeftoverSlot(s));
              const canConvertToBatchHere =
                curSlot.slotType !== 'breakfast' &&
                dayIdx > 0 &&
                (goals.focusBatchMode ||
                  (!dayAlreadyHasBatch && countWeekBatchRests(rawTrialDays, dayIdx) < stepCMaxBatchPerWeek + 1));
              let prevEntry: { s: PlannedMealSlot; dayLabel: string } | undefined;
              if (canConvertToBatchHere) {
                for (let lookBack = dayIdx - 1; lookBack >= Math.max(0, dayIdx - 2); lookBack -= 1) {
                  const candidateSlot = (rawTrialDays[lookBack]?.slots ?? []).find(
                    (s) =>
                      isFreshCookedMainSlot(s) &&
                      !sameDayOtherTitles.has(cleanBatchBaseTitle(s.title).toLowerCase())
                  );
                  if (candidateSlot) {
                    prevEntry = { s: candidateSlot, dayLabel: rawTrialDays[lookBack]!.day };
                    break;
                  }
                }
              }
              if (!prevEntry) {
                const fallbackAlts = buildFallbackCandidates(
                  rawTrialDays,
                  dayIdx,
                  curSlot,
                  sameDayOtherTitles,
                  buyItem.baseKey,
                  buyItem.name,
                  simRemC,
                  simPkgC
                );
                const fallbackPick = fallbackAlts[0]?.rec;
                if (!fallbackPick) {
                  allReplaced = false;
                  break;
                }
                analyzeRecipeIngredients(
                  fallbackPick,
                  input.inventory,
                  input.offers,
                  input.preferences,
                  input.todayIso,
                  {
                    remainingUses: simRemC,
                    purchasedPackages: simPkgC,
                    consumeLedger: true,
                    lookupCache,
                    offerOverrides,
                    skippedBuyKeys: skippedBuyKeySet,
                    skipDisplayMetadata: true,
                    targetServings: Math.max(1, curSlot.servings || rawTrialDays[dayIdx]?.servings || 1),
                    cookDateIso: rawTrialDays[dayIdx]!.dateIso,
                  }
                );
                rawTrialDays[dayIdx]!.slots![slotIdx] = buildSwappedSlot(curSlot, fallbackPick);
                continue;
              }
              const cleanTitle = cleanBatchBaseTitle(prevEntry.s.title);
              const prevBatchIngs = extractBatchRestIngredients(prevEntry.s);
              rawTrialDays[dayIdx]!.slots![slotIdx] = {
                ...curSlot,
                title: `${cleanTitle} (Batch-Rest von ${prevEntry.dayLabel.slice(0, 2)})`,
                prepTime: '8 Min.',
                prepMinutes: 8,
                estimatedCostEur: 0,
                storeHint: 'Vorrat (Batch-Rest)',
                isBatchLeftover: true,
                whyGoodForSlot: `Budget-Batch von ${prevEntry.dayLabel}: 0,00 € Zusatzkauf & spart Kochzeit.`,
                usedFromPantry: prevBatchIngs,
                buyItems: [],
                ingredientDetails: prevBatchIngs.map((n) => ({
                  name: n,
                  amount: 'bereits vorgekocht',
                  status: 'vorrat' as const,
                  necessary: true,
                })),
                steps: [`Portion „${cleanTitle}“ schonend erwärmen.`],
                isQuickAdd: false,
              };
            }
            if (allReplaced) {
              const trialDays = reconcileBatchLeftovers(rawTrialDays, buyItem.name);
              if (getCoveredMustIds(trialDays, false).size < baselineMustCount) continue;
              const trialRec = buildReconciledWeek(trialDays, true);
              if (getCoveredMustIds(trialRec.days, true).size < baselineMustCount) continue;
              const currentBestTotal = bestBuySwap ? bestBuySwap.trialRec.totalCost : bestRec.totalCost;
              if (trialRec.totalCost + 0.005 < currentBestTotal) {
                bestBuySwap = { trialRec, refCount: refs.length };
              }
            }
          }
          if (!bestBuySwap) break;
          workingDays = bestBuySwap.trialRec.days;
          bestRec = bestBuySwap.trialRec;
          adjustedCount += bestBuySwap.refCount;
        }
      }

      for (const bc of collectBatchCandidates('lunch')) {
        if (bestRec.totalCost <= planBudgetEur) break;
        if (!goals.focusBatchMode && countWeekBatchRests(workingDays, bc.dayIdx) >= stepCMaxBatchPerWeek) continue;
        if (!goals.focusBatchMode && hasAdjacentBatchDay(workingDays, bc.dayIdx)) continue;
        convertSlotToBatchRest(bc.dayIdx, bc.slotIdx, bc.srcSlot, bc.srcDay);
      }

      if (bestRec.totalCost > planBudgetEur) {
        const rankedBatchTargets = [...collectBatchCandidates('lunch'), ...collectBatchCandidates('dinner')].sort(
          (a, b) => b.cost - a.cost
        );
        for (const bc of rankedBatchTargets) {
          if (bestRec.totalCost <= planBudgetEur) break;
          if (!goals.focusBatchMode && countWeekBatchRests(workingDays, bc.dayIdx) >= stepCMaxBatchPerWeek + 1) {
            continue;
          }
          convertSlotToBatchRest(bc.dayIdx, bc.slotIdx, bc.srcSlot, bc.srcDay);
        }
      }

      // If strict budget is still exceeded, consolidate expensive breakfast variety onto the cheapest pantry-backed breakfasts (single or alternating/split pairs)
      if (bestRec.totalCost > planBudgetEur && cheapBreakfastPool.length > 0) {
        const tryBreakfastAssignment = (pickBreakfast: (dayIdx: number, sl: PlannedMealSlot) => RecipeCard | null) => {
          const rawTrialDays = workingDays.map((d, dIdx) => ({
            ...d,
            slots: d.slots?.map((sl) => {
              if (sl.slotType !== 'breakfast' || sl.isReserved) return sl;
              const picked = pickBreakfast(dIdx, sl);
              if (!picked) return sl;
              if (closedShopDates.has(d.dateIso)) {
                const check = analyzeRecipeIngredients(
                  picked,
                  input.inventory,
                  input.offers,
                  input.preferences,
                  input.todayIso,
                  {
                    remainingUses: bestRec.remainingUses,
                    purchasedPackages: bestRec.purchasedPackages,
                    consumeLedger: false,
                    lookupCache,
                    offerOverrides,
                    skippedBuyKeys: skippedBuyKeySet,
                    skipDisplayMetadata: true,
                    targetServings: Math.max(1, sl.servings || d.servings || 1),
                    cookDateIso: d.dateIso,
                  }
                );
                if (
                  check.details.some(
                    (det) => det.necessary && (det.status === 'fehlt' || det.alreadyInWeekShopping)
                  )
                ) {
                  return sl;
                }
              }
              return buildSwappedSlot(sl, picked);
            }),
          }));
          const trialDays = reconcileBatchLeftovers(rawTrialDays);
          if (getCoveredMustIds(trialDays, false).size < baselineMustCount) return;
          const trialRec = buildReconciledWeek(trialDays, true);
          if (getCoveredMustIds(trialRec.days, true).size < baselineMustCount) return;
          if (trialRec.totalCost + 0.005 < bestRec.totalCost) {
            workingDays = trialRec.days;
            bestRec = trialRec;
            adjustedCount += 1;
          }
        };

        for (let bIdx = 0; bIdx < Math.min(3, cheapBreakfastPool.length) && bestRec.totalCost > planBudgetEur; bIdx += 1) {
          const baseBf = cheapBreakfastPool[bIdx]!;
          tryBreakfastAssignment((_, sl) => {
            const usesExpensiveExtra =
              sl.buyItems.some((bi) =>
                /(nutella|hafermilch|milch|bacon|avocado|speisequark|cornflakes|eier|bauernbrot|vollkornbrot|toastbrot|frischkäse|schinken|erdnussbutter)/i.test(bi)
              ) ||
              (sl.ingredientDetails ?? []).some(
                (det) =>
                  (det.status === 'fehlt' || det.alreadyInWeekShopping) &&
                  /(nutella|hafermilch|milch|bacon|avocado|speisequark|cornflakes|eier|bauernbrot|vollkornbrot|toastbrot|frischkäse|schinken|erdnussbutter)/i.test(
                    `${det.name} ${det.offerMatch?.product ?? ''}`
                  )
              );
            if (!usesExpensiveExtra && sl.estimatedCostEur <= 0.8) return null;
            return baseBf;
          });
          for (
            let altIdx = bIdx + 1;
            altIdx < Math.min(cheapBreakfastPool.length, bIdx + 5) && bestRec.totalCost > planBudgetEur;
            altIdx += 1
          ) {
            const altBf = cheapBreakfastPool[altIdx]!;
            const candidateSplits = Array.from(
              new Set([
                3,
                4,
                5,
                6,
                Math.min(10, Math.max(7, Math.floor(workingDays.length / 2))),
                Math.max(1, workingDays.length - 4),
                Math.max(1, workingDays.length - 3),
              ].filter((d) => d > 0 && d < workingDays.length))
            );
            for (const splitDay of candidateSplits) {
              if (bestRec.totalCost <= planBudgetEur) break;
              tryBreakfastAssignment((dIdx) => (dIdx < splitDay ? altBf : baseBf));
              if (bestRec.totalCost > planBudgetEur) {
                tryBreakfastAssignment((dIdx) => (dIdx < workingDays.length - splitDay ? baseBf : altBf));
              }
            }
            if (bestRec.totalCost > planBudgetEur) {
              tryBreakfastAssignment((dIdx) => (dIdx % 2 === 0 ? baseBf : altBf));
            }
          }
        }
      }

      if (bestRec.totalCost > planBudgetEur) {
        runStepAElimination(6, Date.now() + 900);
      }
      if (bestRec.totalCost > planBudgetEur) {
        runStepBSwaps(8, Date.now() + 700);
      }
      if (bestRec.totalCost > planBudgetEur) {
        const runPairConsolidation = (deadlineMs: number) => {
          for (let round = 0; round < 3 && bestRec.totalCost > planBudgetEur && Date.now() < deadlineMs; round += 1) {
            const lowUseBuys = bestRec.plannedShoppingList
              .filter((b) => b.priceEur >= 0.65 && (b.usages?.length ?? 0) > 0 && (b.usages?.length ?? 0) <= 3)
              .map((b) => ({
                baseKey: b.baseKey ?? b.key,
                name: b.name,
                priceEur: b.priceEur,
                useCount: b.usages?.length ?? 1,
                unitCost: b.priceEur / Math.max(1, b.usages?.length ?? 1),
              }))
              .sort((a, b) => b.unitCost - a.unitCost || b.priceEur - a.priceEur)
              .slice(0, 5);
            if (lowUseBuys.length < 2) break;
            let pairImproved = false;
            for (let i = 0; i < lowUseBuys.length && !pairImproved && Date.now() < deadlineMs; i += 1) {
              for (let j = i + 1; j < lowUseBuys.length && !pairImproved && Date.now() < deadlineMs; j += 1) {
                const a = lowUseBuys[i]!;
                const b = lowUseBuys[j]!;
                if (a.baseKey === b.baseKey) continue;
                const avoidKeys = new Set([a.baseKey, b.baseKey]);
                const avoidNames = new Set([a.name, b.name]);
                const refs: Array<{ dayIdx: number; slotIdx: number }> = [];
                workingDays.forEach((d, dayIdx) => {
                  (d.slots ?? []).forEach((sl, slotIdx) => {
                    if (sl.isReserved || isBatchLeftoverSlot(sl) || sl.storeHint === 'Vorrat (Meal-Prep)') return;
                    const usesEither =
                      sl.buyItems.some((bi) => matchesWithSynonyms(bi, a.name) || matchesWithSynonyms(bi, b.name)) ||
                      (sl.ingredientDetails ?? []).some(
                        (det) =>
                          (det.status === 'fehlt' || det.alreadyInWeekShopping) &&
                          (avoidKeys.has(canonicalBuyKey(det.name)) ||
                            matchesWithSynonyms(det.name, a.name) ||
                            matchesWithSynonyms(det.name, b.name))
                      );
                    if (usesEither) refs.push({ dayIdx, slotIdx });
                  });
                });
                if (refs.length === 0 || refs.length > 6) continue;
                const vacatedDaysP: MealPlanDay[] = workingDays.map((d) => ({
                  ...d,
                  slots: d.slots ? [...d.slots] : undefined,
                }));
                for (const ref of refs) {
                  const cur = vacatedDaysP[ref.dayIdx]?.slots?.[ref.slotIdx];
                  if (cur) {
                    vacatedDaysP[ref.dayIdx]!.slots![ref.slotIdx] = {
                      ...cur,
                      title: '__vacated__',
                      ingredientDetails: [],
                      usedFromPantry: [],
                      buyItems: [],
                      estimatedCostEur: 0,
                    };
                  }
                }
                const vacatedRecP = buildReconciledWeek(vacatedDaysP, true);
                const simRemP = new Map(vacatedRecP.remainingUses);
                const simPkgP = clonePurchasedPackages(vacatedRecP.purchasedPackages);
                const trialDays: MealPlanDay[] = workingDays.map((d) => ({
                  ...d,
                  slots: d.slots ? [...d.slots] : undefined,
                }));
                let okAll = true;
                for (const ref of refs) {
                  const day = trialDays[ref.dayIdx];
                  const curSlot = day?.slots?.[ref.slotIdx];
                  if (!day || !curSlot) {
                    okAll = false;
                    break;
                  }
                  const sameDayOtherTitles = new Set(
                    (day.slots ?? [])
                      .filter((_, idx) => idx !== ref.slotIdx)
                      .map((s) => s.title.trim().toLowerCase())
                  );
                  const alts = buildFallbackCandidates(
                    trialDays,
                    ref.dayIdx,
                    curSlot,
                    sameDayOtherTitles,
                    avoidKeys,
                    avoidNames,
                    simRemP,
                    simPkgP
                  );
                  const pick = alts[0]?.rec;
                  if (!pick) {
                    okAll = false;
                    break;
                  }
                  analyzeRecipeIngredients(
                    pick,
                    input.inventory,
                    input.offers,
                    input.preferences,
                    input.todayIso,
                    {
                      remainingUses: simRemP,
                      purchasedPackages: simPkgP,
                      consumeLedger: true,
                      lookupCache,
                      offerOverrides,
                      skippedBuyKeys: skippedBuyKeySet,
                      skipDisplayMetadata: true,
                      cookDateIso: day.dateIso,
                    }
                  );
                  trialDays[ref.dayIdx]!.slots![ref.slotIdx] = buildSwappedSlot(curSlot, pick);
                }
                if (okAll) {
                  const synced = reconcileBatchLeftovers(trialDays);
                  if (getCoveredMustIds(synced, false).size < baselineMustCount) continue;
                  const trialRec = buildReconciledWeek(synced, true);
                  if (getCoveredMustIds(trialRec.days, true).size < baselineMustCount) continue;
                  if (trialRec.totalCost + 0.005 < bestRec.totalCost) {
                    workingDays = trialRec.days;
                    bestRec = trialRec;
                    adjustedCount += refs.length;
                    pairImproved = true;
                  }
                }
              }
            }
            if (!pairImproved) break;
          }
        };
        runPairConsolidation(Date.now() + 700);
      }
    }

    // Step D: Hard strict-budget safeguard — try the absolute cheapest compatible recipes across remaining paid slots
    // (including breakfasts and allowing repeats as a last resort so strict budgets actually stay within budget when feasible).
    if (strictBudgetEnforced && bestRec.totalCost > planBudgetEur) {
      const hardDeadlineMs = Date.now() + 1100;
      const maxHardIters = Math.min(24, daysCount * 3);
      for (let hIter = 0; hIter < maxHardIters && bestRec.totalCost > planBudgetEur && Date.now() < hardDeadlineMs; hIter += 1) {
        const paidRefs: Array<{ dayIdx: number; slotIdx: number; cost: number }> = [];
        workingDays.forEach((d, dayIdx) => {
          (d.slots ?? []).forEach((sl, slotIdx) => {
            if (!sl.isReserved && sl.estimatedCostEur > 0.01 && !isBatchLeftoverSlot(sl) && sl.storeHint !== 'Vorrat (Meal-Prep)') {
              paidRefs.push({ dayIdx, slotIdx, cost: sl.estimatedCostEur });
            }
          });
        });
        if (paidRefs.length === 0) break;
        paidRefs.sort((a, b) => b.cost - a.cost);

        let hardImproved = false;
        for (const ref of paidRefs.slice(0, 6)) {
          if (Date.now() >= hardDeadlineMs) break;
          const day = workingDays[ref.dayIdx];
          const curSlot = day?.slots?.[ref.slotIdx];
          if (!day || !curSlot) continue;
          const curTitleLow = curSlot.title.trim().toLowerCase();

          const scoredCands = strictPool
            .filter((rec) => {
              if (rec.title.trim().toLowerCase() === curTitleLow) return false;
              const isBrkRec =
                Boolean(rec.mealTypes?.includes('breakfast')) ||
                Boolean(rec.tags?.some((t) => /frühstück/i.test(t)));
              if (curSlot.slotType === 'breakfast') return isBrkRec;
              return !isBrkRec || rec.estimatedExtraCostEur <= 2.5;
            })
            .map((rec) => {
              const analysis = analyzeRecipeIngredients(
                rec,
                input.inventory,
                input.offers,
                input.preferences,
                input.todayIso,
                {
                  lookupCache,
                  offerOverrides,
                  skippedBuyKeys: skippedBuyKeySet,
                  skipDisplayMetadata: true,
                  targetServings: Math.max(1, curSlot.servings || day.servings || 1),
                  cookDateIso: day.dateIso,
                }
              );
              const rawCost = analysis.newPurchases.reduce((s, p) => s + p.priceEur, 0);
              const missingCount = analysis.details.filter(
                (d) => d.necessary && (d.status === 'fehlt' || d.alreadyInWeekShopping)
              ).length;
              return { rec, rawCost, missingCount };
            })
            .filter((cand) => !closedShopDates.has(day.dateIso) || cand.missingCount === 0)
            .sort((a, b) => a.rawCost - b.rawCost || a.rec.estimatedExtraCostEur - b.rec.estimatedExtraCostEur)
            .slice(0, 5);

          let bestTrial: ReturnType<typeof buildReconciledWeek> | null = null;
          for (const { rec } of scoredCands) {
            if (Date.now() >= hardDeadlineMs) break;
            const trialDays = workingDays.map((d, dIdx) => {
              if (dIdx !== ref.dayIdx) return d;
              const nextSlots = [...(d.slots ?? [])];
              nextSlots[ref.slotIdx] = buildSwappedSlot(curSlot, rec);
              return { ...d, slots: nextSlots };
            });
            const syncedTrial = reconcileBatchLeftovers(trialDays);
            if (getCoveredMustIds(syncedTrial, false).size < baselineMustCount) continue;
            const trialRec = buildReconciledWeek(syncedTrial, true);
            if (getCoveredMustIds(trialRec.days, true).size < baselineMustCount) continue;
            if (trialRec.totalCost + 0.005 < (bestTrial ? bestTrial.totalCost : bestRec.totalCost)) {
              bestTrial = trialRec;
            }
          }
          if (bestTrial) {
            workingDays = bestTrial.days;
            bestRec = bestTrial;
            adjustedCount += 1;
            hardImproved = true;
            break;
          }
        }
        if (!hardImproved) break;
      }
    }

    const finalSyncedDays = adjustedCount > 0 ? reconcileBatchLeftovers(bestRec.days) : bestRec.days;
    bestRec = buildReconciledWeek(finalSyncedDays, false);

    return {
      reconciled: bestRec,
      adjustedCount,
      reservedWarnings: passResult.reservedWarnings,
      unassignedReservedIds: passResult.unassignedReservedIds,
    };
  }

  const constraintNotes: string[] = [];

  const countReconciledMustCoverage = (planDays: MealPlanDay[]): number => {
    if (mustIncludeItems.length === 0) return 0;
    const unscheduled = findUnscheduledUrgentPantryItems(mustIncludeItems, planDays, undefined, mustIncludeItems.length);
    return mustIncludeItems.length - unscheduled.length;
  };

  // Pass 1: Diversity-first pass (unless user explicitly requested strict_budget / tightBudgetMode / empty_fridge)
  const initialPantryFirst =
    strictBudgetEnforced || goals.tightBudgetMode || scenario === 'empty_fridge';
  const pass1 = runSchedulePass({
    frugalBias: strictBudgetEnforced || goals.tightBudgetMode ? 1 : 0,
    forceBatchOnTight: false,
  });
  let chosen = optimizeDownToBudget(pass1);
  let usedBudgetPantryFallback = initialPantryFirst;

  // Pass 2: If funds are NOT enough (exceeds planBudgetEur), automatically switch to pantry-reuse / frugal pass!
  if (chosen.reconciled.totalCost > planBudgetEur) {
    const pass2 = runSchedulePass({
      frugalBias: 3,
      forceBatchOnTight: true,
    });
    const opt2 = optimizeDownToBudget(pass2);
    const chosenMustCov = countReconciledMustCoverage(chosen.reconciled.days);
    const opt2MustCov = countReconciledMustCoverage(opt2.reconciled.days);
    if (
      opt2MustCov > chosenMustCov ||
      (opt2MustCov === chosenMustCov && opt2.reconciled.totalCost < chosen.reconciled.totalCost)
    ) {
      chosen = opt2;
      usedBudgetPantryFallback = true;
      if (!initialPantryFirst) {
        constraintNotes.push(
          `Budget (${planBudgetEur.toFixed(0)} €) war für maximale Abwechslung knapp — Vorratsverwertung automatisch aktiviert.`
        );
      }
    }
  }

  const {
    days,
    plannedShoppingList,
    totalCost,
    totalUsedOffers,
    hasStaleDistances,
    hasStaleOffersUsed,
    weekAppliedOccasions,
    rescuedUrgentSeen,
  } = chosen.reconciled;
  if (chosen.adjustedCount > 0) {
    constraintNotes.push(
      `${chosen.adjustedCount} Mahlzeit(en) auf Vorrats-/Angebots-Alternativen umgestellt, um ${planBudgetEur.toFixed(0)} € Budget einzuhalten.`
    );
  }

  const favStores = Object.values(input.preferences.storePlaces ?? {})
    .filter((p) => p.isFavorite)
    .map((p) =>
      typeof p.distanceKm === 'number'
        ? `${p.store} (${p.distanceKm.toFixed(1).replace('.', ',')} km${p.distanceIsStale ? ' geschätzt' : ''})`
        : p.store
    );

  const detourParts: string[] = [];
  if (favStores.length > 0) {
    detourParts.push(`Lieblingsmärkte priorisiert: ${favStores.join(', ')}.`);
  }
  if (waitingStapleNames.length > 0) {
    detourParts.push(
      `Grundzutaten im Warte-Modus (warten auf günstiges Angebot): ${waitingStapleNames.join(', ')}.`
    );
  }
  if (cheapOfferStapleNames.length > 0) {
    detourParts.push(
      `Grundzutaten jetzt günstig im Angebot: ${cheapOfferStapleNames.join(', ')}.`
    );
  }
  if (hasStaleDistances) {
    detourParts.push(
      'Einige Markt-Entfernungen sind noch Schätzwerte (veraltet) — du kannst sie unter „Einstellungen → Märkte“ bestätigen.'
    );
  }
  if (hasStaleOffersUsed) {
    detourParts.push('Hinweis: Ältere/abgelaufene Angebote wurden herabgestuft.');
  }

  const scenarioLabel = PLAN_SCENARIO_META.find((m) => m.key === scenario)?.shortLabel;
  const budgetRespected = totalCost <= planBudgetEur + 0.01;
  if (!budgetRespected && strictBudgetEnforced) {
    constraintNotes.push(
      `Trotz Sparsuche fehlen noch Zutaten für ${totalCost.toFixed(2).replace('.', ',')} € (Budget ${planBudgetEur.toFixed(0)} €).`
    );
  }
  if (rescuedUrgentSeen.size > 0) {
    constraintNotes.push(`Dringende Vorräte verplant: ${Array.from(rescuedUrgentSeen).slice(0, 4).join(', ')}.`);
  }

  const zeroCostDays = days.filter(
    (d) => Boolean(d.mealTitle || (d.slots && d.slots.length > 0)) && d.estimatedCostEur <= 0.01
  ).length;
  const constraintReport: PlanConstraintReport = {
    budgetRespected,
    dietaryRespected: strictPool.length > 0,
    equipmentRespected: strictPool.length > 0,
    occasionMatchesCount: weekAppliedOccasions.size,
    rescuedUrgentCount: rescuedUrgentSeen.size,
    pantryUrgentUsedCount: rescuedUrgentSeen.size,
    pantryZeroCostDays: zeroCostDays,
    offersMatchedCount: totalUsedOffers,
    strictBudgetEnforced,
    budgetOverrunEur: totalCost > planBudgetEur ? Math.round((totalCost - planBudgetEur) * 100) / 100 : 0,
    notes: constraintNotes,
  };

  const fefoDays = autoResolveExpiryConflictsOnPlan(days, input.inventory, input.todayIso, {
    closedShopDates,
    federalState: input.preferences.federalState,
  });
  days.splice(0, days.length, ...fefoDays);

  const scheduledTrips = scheduleShoppingTripsForPlan({
    days,
    plannedShoppingList,
    preferences: input.preferences,
    calendarDays: input.calendarDays,
    offers: input.offers,
    shoppingSchedule: input.shoppingSchedule ?? input.preferences.shoppingSchedule,
  });

  if (scheduledTrips.shoppingTrips.length > 1) {
    constraintNotes.push(
      `${scheduledTrips.shoppingTrips.length} Einkaufstage eingeplant (${scheduledTrips.shoppingTrips
        .map((t) => t.dayLabel)
        .join(', ')}), passend zur Frische.`
    );
  }

  return {
    weekKey: input.startDateIso.slice(0, 10),
    weekSummary: `${daysCount}-Tage-Plan${scenarioLabel ? ` (${scenarioLabel})` : ''} (${days.filter((d) => d.slots && d.slots.length > 0).length} aktive Tage · ${slotConfigs.length} Essenszeiten) — reine Einkaufsliste ${totalCost.toFixed(2).replace('.', ',')} € von ${planBudgetEur.toFixed(0)} € Budget (Vorrat 0,00 €).${waitingStapleNames.length > 0 ? ` ${waitingStapleNames.length} Grundzutat(en) warten auf ein Angebot.` : ''}`,
    detourRecommendation:
      detourParts.join(' ') ||
      'Alle eingeplanten Angebote stammen aus deinen aktiven Märkten.',
    estimatedTotalEur: totalCost,
    days,
    plannedShoppingList: scheduledTrips.plannedShoppingList,
    shoppingTrips: scheduledTrips.shoppingTrips,
    shoppingSchedule: scheduledTrips.shoppingSchedule,
    ...(skippedBuyKeys.length > 0 ? { skippedBuyKeys } : {}),
    ...(mustIncludeIds.length > 0 ? { mustIncludePantryIds: mustIncludeIds } : {}),
    ...(() => {
      if (mustIncludeItems.length === 0) return {};
      const stillUnscheduled = findUnscheduledUrgentPantryItems(
        mustIncludeItems,
        days,
        undefined,
        mustIncludeItems.length,
        input.todayIso
      ).map((it) => it.id);
      return stillUnscheduled.length > 0 ? { unschedulablePantryIds: stillUnscheduled } : {};
    })(),
    ...(offerOverrides && Object.keys(offerOverrides).length > 0 ? { offerOverrides } : {}),
    planDaysCount: daysCount,
    planBudgetEur,
    defaultServings: Math.max(1, Math.round(input.preferences.servings || 1)),
    appliedStores: input.preferences.selectedStores ? [...input.preferences.selectedStores] : undefined,
    slotConfigs: slotConfigs.map((s) => ({ ...s })),
    generatedAt: new Date().toISOString(),
    usedOfferCount: totalUsedOffers,
    stapleAdvisories,
    strictCheapOffersOnly: goals.strictCheapOffersOnly,
    lifePreset: workSchedule.preset,
    focusBatchMode: goals.focusBatchMode,
    tightBudgetMode: goals.tightBudgetMode,
    scenario,
    pantrySnapshotSignature: computeInventorySignature(input.inventory),
    appliedOccasionRules: Array.from(weekAppliedOccasions),
    constraintReport,
    planningStrategy: usedBudgetPantryFallback ? 'budget_pantry' : 'diversity',
    diversityFocus,
    reviewStatus: 'draft',
    ...(input.reservedRecipes && input.reservedRecipes.length > 0
      ? { reservedRecipesSnapshot: input.reservedRecipes.map((r) => ({ ...r })) }
      : {}),
    ...(chosen.reservedWarnings.length > 0
      ? { reservedWarnings: chosen.reservedWarnings }
      : {}),
    ...(chosen.unassignedReservedIds.length > 0
      ? { unassignedReservedIds: chosen.unassignedReservedIds }
      : {}),
    offersMatchedWindowCount: countOffersCoveringDateRange(
      input.offers,
      input.startDateIso,
      daysCount
    ),
  };
}

/**
 * Re-evaluates every slot/day of an existing MealPlan against LIVE inventory (with multi-day depletion)
 * and LIVE offers so Vorrat/Einkauf badges, costs, and store hints are never stale after inventory edits.
 */
export function refreshMealPlanWithLiveData(
  rawMealPlan: MealPlan,
  params: {
    inventory: InventoryItem[];
    offers: WeeklyOffer[];
    preferences: UserPreferences;
    todayIso: string;
  }
): MealPlan {
  const { inventory, offers, preferences } = params;
  const todayIso = normalizeIsoDate(params.todayIso);
  const mealPlan = sanitizeMealPlan(rawMealPlan, todayIso, Math.max(1, preferences.servings || 1));
  const hasAnyPlannedMeals = mealPlan.days.some(
    (day) => Boolean(day.mealTitle?.trim()) || Boolean(day.slots && day.slots.length > 0)
  );
  if (!hasAnyPlannedMeals) {
    return {
      ...mealPlan,
      pantrySnapshotSignature: computeInventorySignature(inventory),
    };
  }
  const remainingUses = buildInventoryUsesLedger(inventory);
  const purchasedPackages = new Map<string, PurchasedPackageEntry>();
  const shoppingLedger = new Map<string, PlannedShoppingItem>();
  const activeBatchKeyByBuyKey = new Map<string, string>();
  const lookupCache = createPlannerLookupCache(inventory, offers, preferences, todayIso);
  const skippedBuyKeySet = new Set(mealPlan.skippedBuyKeys ?? []);
  const offerOverrides = mealPlan.offerOverrides;
  let totalOffersUsed = 0;
  const appliedOccasions = new Set<string>(mealPlan.appliedOccasionRules ?? []);

  const recordAnalysisPurchases = (
    dateIso: string,
    dayLabel: string,
    slotLabel: string,
    recipeTitle: string,
    servings: number,
    analysis: ReturnType<typeof analyzeRecipeIngredients>,
    finalDetails: MealIngredientDetail[]
  ) => {
    appendPlannedAnalysisToLedger(shoppingLedger, {
      dateIso,
      dayLabel,
      slotLabel,
      recipeTitle,
      servings,
      analysis,
      finalDetails,
      storageProfile: preferences.storageProfile,
      activeBatchKeyByBuyKey,
    });
  };

  const updatedDays = mealPlan.days.map((day) => {
    if (!day.mealTitle && (!day.slots || day.slots.length === 0)) {
      return day;
    }

    if (day.slots && day.slots.length > 0) {
      const nextSlots = day.slots.map((slot) => {
        if (
          slot.consumptionStatus === 'skipped' ||
          slot.consumptionStatus === 'ate_other' ||
          slot.consumptionStatus === 'eaten'
        ) {
          return {
            ...slot,
            estimatedCostEur: 0,
            buyItems: [],
          };
        }
        if (slot.storeHint === 'Vorrat (Meal-Prep)') {
          return slot;
        }
        if (slot.storeHint === 'Vorrat (Batch-Rest)') {
          const cleanPantryLookup = (name: string) =>
            name.replace(/\s*\(statt\b[^)]*\)/gi, '').trim();
          const cleanedUsed = slot.usedFromPantry.filter((name) => !/\(übersprungen\)/i.test(name));
          const nextUsed = cleanedUsed.filter(
            (name) =>
              /\(Küchenbasis\)/i.test(name) ||
              Boolean(findPantryItemMatch(cleanPantryLookup(name), inventory, todayIso, undefined, lookupCache))
          );
          const removed = cleanedUsed.filter(
            (name) =>
              !/\(Küchenbasis\)/i.test(name) &&
              !findPantryItemMatch(cleanPantryLookup(name), inventory, todayIso, undefined, lookupCache)
          );
          const hadSkipped = cleanedUsed.length !== slot.usedFromPantry.length;
          if (removed.length === 0 && !hadSkipped) return slot;
          const nextBuy = Array.from(
            new Set([...slot.buyItems, ...removed.map(cleanPantryLookup)])
          );
          return {
            ...slot,
            usedFromPantry: nextUsed,
            buyItems: nextBuy,
            ingredientDetails: (slot.ingredientDetails ?? [])
              .filter((d) => !/übersprungen/i.test(d.name))
              .map((d) =>
                removed.includes(d.name) ? { ...d, status: 'fehlt' as const } : d
              ),
          };
        }
        const hasCustomIngs = Array.isArray(slot.customIngredients) && slot.customIngredients.length > 0;
        const matchedRecipe = hasCustomIngs
          ? undefined
          : getRecipeCatalogByTitle().get(slot.title.trim().toLowerCase());
        if (
          slot.isQuickAdd &&
          !matchedRecipe &&
          !hasCustomIngs &&
          (!slot.ingredientDetails || slot.ingredientDetails.length === 0) &&
          slot.usedFromPantry.length === 0 &&
          slot.buyItems.length === 0
        ) {
          return slot;
        }
        const pseudoRecipe: RecipeCard = matchedRecipe ?? {
          id: `live-${slot.id}`,
          title: slot.title,
          cuisine: preferences.cuisines[0] ?? 'Alltag',
          prepTime: slot.prepTime || `${slot.prepMinutes || 20} Min.`,
          prepMinutes: slot.prepMinutes || 20,
          servings: slot.servings || 1,
          estimatedExtraCostEur: slot.estimatedCostEur || 0,
          dietTags: ['Alles (ausgewogen & günstig)'],
          mealTypes: [slot.slotType === 'breakfast' ? 'breakfast' : slot.slotType === 'snack' ? 'snack' : 'dinner'],
          summary: slot.whyGoodForSlot,
          ingredients: hasCustomIngs
            ? slot.customIngredients!.map((ci) => ({
                name: ci.name,
                amount: ci.amount || 'nach Bedarf',
                amountNoScale: ci.amount || 'nach Bedarf',
                status: 'fehlt' as const,
              }))
            : slot.ingredientDetails && slot.ingredientDetails.length > 0
              ? slot.ingredientDetails.map((d) => ({
                  name: d.name,
                  amount: d.amount || '',
                  amountNoScale: d.amount || '',
                  status: d.status === 'optional' ? ('optional_weggelassen' as const) : ('fehlt' as const),
                }))
              : [
                  ...slot.usedFromPantry.map((n) => ({
                    name: n,
                    amount: '',
                    amountNoScale: '',
                    status: 'vorrat' as const,
                  })),
                  ...slot.buyItems.map((n) => ({
                    name: n,
                    amount: '',
                    amountNoScale: '',
                    status: 'fehlt' as const,
                  })),
                ],
          steps: slot.steps ?? [],
          usedIngredients: slot.usedFromPantry,
          missingIngredients: slot.buyItems,
          requiredEquipment: [],
          equipmentNotes: '',
          sourceTitle: slot.sourceTitle ?? 'SparKüche',
          sourceUrl: slot.sourceUrl ?? '',
        };

        const targetSlotServings = Math.max(1, slot.servings || day.servings || 1);
        const analysis = analyzeRecipeIngredients(
          pseudoRecipe,
          inventory,
          offers,
          preferences,
          todayIso,
          {
            remainingUses,
            purchasedPackages,
            consumeLedger: true,
            lookupCache,
            offerOverrides,
            skippedBuyKeys: skippedBuyKeySet,
            cookDateIso: day.dateIso,
            ...(matchedRecipe ? { targetServings: targetSlotServings } : {}),
          }
        );
        const finalDetails = analysis.details;
        const shortDayLabel = `${day.day.slice(0, 2)} ${day.dateIso.slice(8, 10)}.${day.dateIso.slice(5, 7)}.`;
        recordAnalysisPurchases(
          day.dateIso,
          shortDayLabel,
          slot.label,
          slot.title,
          targetSlotServings,
          analysis,
          finalDetails
        );
        totalOffersUsed += analysis.matchedOffers.length;
        analysis.appliedOccasionRules.forEach((o) => appliedOccasions.add(o));

        return {
          ...slot,
          estimatedCostEur: analysis.estimatedExtraCostEur,
          storeHint: analysis.bestStoreHint,
          usedFromPantry: analysis.usedFromPantry,
          buyItems: analysis.buyItems,
          ingredientDetails: finalDetails,
          ...(slot.whyGoodForSlot
            ? {
                whyGoodForSlot: refreshSlotWhyGoodForSummary(
                  slot.whyGoodForSlot,
                  analysis.usedFromPantry,
                  analysis.matchedOffers
                ),
              }
            : {}),
        };
      });

      return recomputeDayFromSlots({ ...day, slots: nextSlots });
    }

    // Legacy single-dish day without slots
    const matchedRecipe = getRecipeCatalogByTitle().get(day.mealTitle.trim().toLowerCase());
    if (!matchedRecipe) return day;
    const targetDayServings = Math.max(1, day.servings || preferences.servings || 1);
    const analysis = analyzeRecipeIngredients(
      matchedRecipe,
      inventory,
      offers,
      preferences,
      todayIso,
      {
        remainingUses,
        purchasedPackages,
        consumeLedger: true,
        lookupCache,
        offerOverrides,
        skippedBuyKeys: skippedBuyKeySet,
        targetServings: targetDayServings,
        cookDateIso: day.dateIso,
      }
    );
    const scaledDetails = analysis.details;
    const shortDayLabel = `${day.day.slice(0, 2)} ${day.dateIso.slice(8, 10)}.${day.dateIso.slice(5, 7)}.`;
    recordAnalysisPurchases(
      day.dateIso,
      shortDayLabel,
      '',
      day.mealTitle,
      targetDayServings,
      analysis,
      scaledDetails
    );
    totalOffersUsed += analysis.matchedOffers.length;
    return {
      ...day,
      estimatedCostEur: analysis.estimatedExtraCostEur,
      storeHint: analysis.bestStoreHint,
      usedFromPantry: analysis.usedFromPantry,
      buyItems: analysis.buyItems,
    };
  });

  const syncedDays = syncBatchRestSlotsInDays(updatedDays, { allowFallbackToPrevMain: true });
  const rawPlannedList = finalizePlannedShoppingLedger(shoppingLedger);
  const finalEstimatedTotalEur = Math.round(rawPlannedList.reduce((s, item) => s + (item.priceEur || 0), 0) * 100) / 100;
  const finalZeroCostDays = syncedDays.filter(
    (d) => Boolean(d.mealTitle || (d.slots && d.slots.length > 0)) && d.estimatedCostEur <= 0.01
  ).length;
  const formattedTotal = finalEstimatedTotalEur.toFixed(2).replace('.', ',');
  let syncedSummary = mealPlan.weekSummary || '';
  if (syncedSummary.includes('reine Einkaufsliste ')) {
    syncedSummary = syncedSummary.replace(
      /reine Einkaufsliste [\d.,]+\s*€/,
      `reine Einkaufsliste ${formattedTotal} €`
    );
  }
  const budgetCap = mealPlan.planBudgetEur;
  const updatedConstraintReport = mealPlan.constraintReport
    ? {
        ...mealPlan.constraintReport,
        pantryZeroCostDays: finalZeroCostDays,
        offersMatchedCount: totalOffersUsed,
        ...(typeof budgetCap === 'number' && budgetCap > 0
          ? {
              budgetRespected: finalEstimatedTotalEur <= budgetCap + 0.01,
              budgetOverrunEur:
                finalEstimatedTotalEur > budgetCap ? Math.round((finalEstimatedTotalEur - budgetCap) * 100) / 100 : 0,
            }
          : {}),
      }
    : undefined;

  const scheduled = scheduleShoppingTripsForPlan({
    days: syncedDays,
    plannedShoppingList: rawPlannedList,
    preferences,
    offers,
    shoppingSchedule: mealPlan.shoppingSchedule ?? preferences.shoppingSchedule,
  });

  return {
    ...mealPlan,
    weekSummary: syncedSummary,
    days: syncedDays,
    plannedShoppingList: scheduled.plannedShoppingList,
    shoppingTrips: scheduled.shoppingTrips,
    shoppingSchedule: scheduled.shoppingSchedule,
    ...(mealPlan.skippedBuyKeys && mealPlan.skippedBuyKeys.length > 0
      ? { skippedBuyKeys: mealPlan.skippedBuyKeys }
      : { skippedBuyKeys: undefined }),
    ...(mealPlan.mustIncludePantryIds && mealPlan.mustIncludePantryIds.length > 0
      ? { mustIncludePantryIds: mealPlan.mustIncludePantryIds }
      : { mustIncludePantryIds: undefined }),
    ...(() => {
      const prevUnsched = mealPlan.unschedulablePantryIds ?? [];
      if (prevUnsched.length === 0) return { unschedulablePantryIds: undefined };
      const prevItems = inventory.filter((it) => prevUnsched.includes(it.id) && it.quantity > 0);
      const stillUnsched = findUnscheduledUrgentPantryItems(
        prevItems,
        syncedDays,
        undefined,
        prevItems.length,
        todayIso
      ).map((it) => it.id);
      return stillUnsched.length > 0
        ? { unschedulablePantryIds: stillUnsched }
        : { unschedulablePantryIds: undefined };
    })(),
    ...(mealPlan.offerOverrides && Object.keys(mealPlan.offerOverrides).length > 0
      ? { offerOverrides: mealPlan.offerOverrides }
      : { offerOverrides: undefined }),
    estimatedTotalEur: finalEstimatedTotalEur,
    usedOfferCount: totalOffersUsed,
    pantrySnapshotSignature: computeInventorySignature(inventory),
    appliedOccasionRules: Array.from(appliedOccasions),
    ...(updatedConstraintReport ? { constraintReport: updatedConstraintReport } : {}),
    ...(mealPlan.reviewStatus ? { reviewStatus: mealPlan.reviewStatus } : {}),
    ...(mealPlan.confirmedAt ? { confirmedAt: mealPlan.confirmedAt } : {}),
    ...(mealPlan.reservedRecipesSnapshot ? { reservedRecipesSnapshot: mealPlan.reservedRecipesSnapshot } : {}),
    ...(mealPlan.reservedWarnings ? { reservedWarnings: mealPlan.reservedWarnings } : {}),
    ...(mealPlan.unassignedReservedIds ? { unassignedReservedIds: mealPlan.unassignedReservedIds } : {}),
    offersMatchedWindowCount: countOffersCoveringDateRange(
      offers,
      mealPlan.days[0]?.dateIso ?? todayIso,
      mealPlan.days.length
    ),
  };
}

/**
 * Integrates unscheduled urgent pantry items into an existing MealPlan by patching
 * only non-protected slots. Already-scheduled urgent pantry items are never evicted,
 * unrelated meals stay untouched, and items that cannot fit under current rules/budget
 * are recorded in `unschedulablePantryIds` so the user does not loop forever.
 */
export function integrateUrgentPantryItemsIntoPlan(params: {
  mealPlan: MealPlan;
  targetItemIds: string[];
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  excludedRules: ExcludedRule[];
  equipment?: Record<string, boolean>;
  todayIso: string;
}): {
  mealPlan: MealPlan;
  addedNames: string[];
  alreadyScheduledNames: string[];
  unplacedItems: InventoryItem[];
  patchedSlotCount: number;
} {
  const {
    mealPlan,
    targetItemIds,
    inventory,
    offers,
    preferences,
    excludedRules,
    equipment,
  } = params;
  const todayIso = normalizeIsoDate(params.todayIso);
  const workingPlan = sanitizeMealPlan(
    mealPlan,
    todayIso,
    Math.max(1, preferences.servings || 1)
  );
  const workingDays: MealPlanDay[] = workingPlan.days.map((d) => ({
    ...d,
    slots: (d.slots ?? []).map((s) => ({
      ...s,
      usedFromPantry: [...s.usedFromPantry],
      buyItems: [...s.buyItems],
      ingredientDetails: s.ingredientDetails ? s.ingredientDetails.map((det) => ({ ...det })) : undefined,
    })),
  }));

  const targetIdSet = new Set(targetItemIds.filter(Boolean));
  const requestedItems = inventory.filter((it) => targetIdSet.has(it.id) && it.quantity > 0);
  const initialMatcher = buildPlannedPantryMatcher(workingDays);
  const alreadyScheduledNames: string[] = [];
  const pendingItems: InventoryItem[] = [];

  for (const item of requestedItems) {
    if (initialMatcher(item)) alreadyScheduledNames.push(item.name);
    else pendingItems.push(item);
  }

  pendingItems.sort((a, b) => {
    const aCrit = a.status === 'Kritisch (1-2 Tage)' ? 0 : 1;
    const bCrit = b.status === 'Kritisch (1-2 Tage)' ? 0 : 1;
    if (aCrit !== bCrit) return aCrit - bCrit;
    const aExp = getEffectiveItemExpiryIso(a) ?? '9999-12-31';
    const bExp = getEffectiveItemExpiryIso(b) ?? '9999-12-31';
    return aExp.localeCompare(bExp);
  });

  const hardRules = excludedRules.filter(
    (r) => r.mode !== 'max_per_week' && isExclusionActiveOn(r, todayIso)
  );
  const dislikeTerms = (preferences.dislikes || '')
    .split(/[,;\n/]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 2);
  const convMode = preferences.convenienceMode ?? 'busy_only';
  const safePool = RECIPE_CATALOG.filter((rec) => {
    if (convMode === 'off' && rec.isConvenienceMeal) return false;
    if (!recipeMatchesDiet(rec, preferences.diet)) return false;
    if (!recipeMatchesDietaryTags(rec, preferences.dietaryTags)) return false;
    if (!recipeMatchesEquipment(rec, equipment)) return false;
    const text = [rec.title, rec.summary, ...rec.ingredients.map((i) => i.name)];
    if (findMatchingExclusions(text, hardRules, todayIso).length > 0) return false;
    if (hardRules.some((r) => rec.ingredients.some((ing) => matchesWithSynonyms(r.itemName, ing.name)))) {
      return false;
    }
    if (dislikeTerms.some((term) => matchesDislikeTerm(term, text, rec.ingredients))) return false;
    return true;
  });
  const pool = safePool.length > 0 ? safePool : RECIPE_CATALOG;

  const slotConfigs =
    workingPlan.slotConfigs && workingPlan.slotConfigs.length > 0
      ? workingPlan.slotConfigs
      : preferences.mealSlots && preferences.mealSlots.length > 0
        ? preferences.mealSlots
        : DEFAULT_MEAL_SLOTS;

  const lookupCache = createPlannerLookupCache(inventory, offers, preferences, todayIso);
  const skippedBuyKeySet = new Set(workingPlan.skippedBuyKeys ?? []);
  const offerOverrides = workingPlan.offerOverrides;

  const itemUsesFromPantry = (
    item: InventoryItem,
    usedFromPantry: string[],
    details?: MealIngredientDetail[]
  ): boolean =>
    usedFromPantry.some((u) => matchesWithSynonyms(item.name, u)) ||
    Boolean(
      details?.some(
        (det) =>
          (det.status === 'vorrat' || det.status === 'ersetzt') &&
          !det.alreadyInWeekShopping &&
          matchesWithSynonyms(item.name, det.pantryMatchName || det.substituteWith || det.name)
      )
    );

  // Protect every urgent item that is already scheduled before we touch any slot.
  const protectedItems = findScheduledUrgentPantryItems(inventory, workingDays, todayIso);
  const protectedById = new Map<string, InventoryItem>(protectedItems.map((it) => [it.id, it]));
  const patchedSlotKeys = new Set<string>();
  const addedNames: string[] = [];
  const addedItemIds = new Set<string>();

  const slotCoversItem = (day: MealPlanDay, slot: PlannedMealSlot, item: InventoryItem): boolean => {
    if (itemUsesFromPantry(item, slot.usedFromPantry, slot.ingredientDetails)) return true;
    const slotMatcher = buildPlannedPantryMatcher([
      { ...day, usedFromPantry: [], mealTitle: '', slots: [slot] },
    ]);
    return slotMatcher(item);
  };

  for (const targetItem of pendingItems) {
    const stillUnscheduledCheck = buildPlannedPantryMatcher(workingDays);
    if (stillUnscheduledCheck(targetItem)) {
      addedNames.push(targetItem.name);
      addedItemIds.add(targetItem.id);
      protectedById.set(targetItem.id, targetItem);
      continue;
    }

    const activeProtected = Array.from(protectedById.values());
    const unscheduledPending = pendingItems.filter(
      (p) => p.id !== targetItem.id && !addedItemIds.has(p.id) && !stillUnscheduledCheck(p)
    );

    const matchingRecipes = pool.filter((rec) => {
      const analysis = analyzeRecipeIngredients(rec, inventory, offers, preferences, todayIso, {
        consumeLedger: false,
        lookupCache,
        offerOverrides,
        skippedBuyKeys: skippedBuyKeySet,
      });
      return itemUsesFromPantry(targetItem, analysis.usedFromPantry, analysis.details);
    });
    if (matchingRecipes.length === 0) continue;

    // Count how many times each recipe title currently appears & which slots cover each protected item.
    const titleCounts = new Map<string, number>();
    const protectedCoverageCount = new Map<string, number>();
    for (const day of workingDays) {
      for (const sl of day.slots ?? []) {
        const tk = sl.title.trim().toLowerCase();
        titleCounts.set(tk, (titleCounts.get(tk) ?? 0) + 1);
        for (const pItem of activeProtected) {
          if (slotCoversItem(day, sl, pItem)) {
            protectedCoverageCount.set(pItem.id, (protectedCoverageCount.get(pItem.id) ?? 0) + 1);
          }
        }
      }
    }

    const targetEffExp = getEffectiveItemExpiryIso(targetItem);
    const currentTotalCost = workingDays.reduce(
      (sum, d) => sum + (d.slots ?? []).reduce((s, sl) => s + (sl.estimatedCostEur || 0), 0),
      0
    );
    const budgetCeiling =
      workingPlan.planBudgetEur && workingPlan.planBudgetEur > 0
        ? workingPlan.planBudgetEur
        : Number.POSITIVE_INFINITY;
    const strictBudget = Boolean(workingPlan.tightBudgetMode && Number.isFinite(budgetCeiling));

    type CandidateMove = {
      dayIdx: number;
      slotIdx: number;
      slot: PlannedMealSlot;
      rec: RecipeCard;
      analysis: ReturnType<typeof analyzeRecipeIngredients>;
      score: number;
      extraCovered: InventoryItem[];
    };

    const closedShopDatesForUrgent = computeClosedShopDatesForPlan(
      workingDays,
      todayIso,
      preferences,
      undefined,
      workingPlan.shoppingSchedule
    );
    let bestMove: CandidateMove | null = null;

    for (let dayIdx = 0; dayIdx < workingDays.length; dayIdx++) {
      const day = workingDays[dayIdx]!;
      const isDayClosedForShopping =
        closedShopDatesForUrgent.has(day.dateIso) ||
        Boolean(getShopClosedReason(day.dateIso, preferences.federalState));
      const slots = day.slots ?? [];
      if (slots.length === 0) continue;
      const scheduleType =
        day.scheduleType ?? resolveDayScheduleType(day.dateIso, preferences.workSchedule);
      const dayOtherTitles = (excludeIdx: number) =>
        new Set(slots.filter((_, idx) => idx !== excludeIdx).map((s) => s.title.trim().toLowerCase()));

      for (let slotIdx = 0; slotIdx < slots.length; slotIdx++) {
        const slot = slots[slotIdx]!;
        if (
          slot.consumptionStatus === 'eaten' ||
          slot.consumptionStatus === 'skipped' ||
          slot.consumptionStatus === 'ate_other' ||
          slot.storeHint === 'Vorrat (Batch-Rest)' ||
          slot.storeHint === 'Vorrat (Meal-Prep)'
        ) {
          continue;
        }
        const slotKey = `${day.dateIso}:${slot.id}`;
        if (patchedSlotKeys.has(slotKey)) continue;

        const slotCfg =
          slotConfigs.find((sc) => sc.id === slot.slotId) ?? {
            id: slot.slotId,
            slotType: slot.slotType,
            label: slot.label,
            time: slot.time,
            iconKey: slot.iconKey,
            enabled: true,
            workdayRule: 'normal' as const,
            freeDayRule: 'normal' as const,
            maxWorkdayMinutes: 30,
            maxFreeDayMinutes: 55,
          };
        const maxMin = slotMaxMinutes(slotCfg, scheduleType, preferences);
        const uniquelyHeld = activeProtected.filter(
          (pItem) => slotCoversItem(day, slot, pItem) && (protectedCoverageCount.get(pItem.id) ?? 0) <= 1
        );
        const otherDayTitles = dayOtherTitles(slotIdx);

        for (const rec of matchingRecipes) {
          if (!recipeMatchesSlot(rec, slotCfg)) continue;
          const recLow = rec.title.trim().toLowerCase();
          if (recLow === slot.title.trim().toLowerCase()) continue;
          if (otherDayTitles.has(recLow)) continue;

          const analysis = analyzeRecipeIngredients(rec, inventory, offers, preferences, todayIso, {
            consumeLedger: false,
            lookupCache,
            offerOverrides,
            skippedBuyKeys: skippedBuyKeySet,
            cookDateIso: day.dateIso,
          });
          if (!itemUsesFromPantry(targetItem, analysis.usedFromPantry, analysis.details)) continue;
          if (
            isDayClosedForShopping &&
            analysis.details.some((d) => d.necessary && (d.status === 'fehlt' || d.alreadyInWeekShopping))
          ) {
            continue;
          }

          // Monotonic guarantee: never evict an already-scheduled urgent pantry item!
          const trialSlot: PlannedMealSlot = {
            ...slot,
            title: rec.title,
            usedFromPantry: analysis.usedFromPantry,
            ingredientDetails: analysis.details,
          };
          const losesProtected = uniquelyHeld.some(
            (pItem) => !slotCoversItem(day, trialSlot, pItem)
          );
          if (losesProtected) continue;

          const costDelta = analysis.estimatedExtraCostEur - (slot.estimatedCostEur || 0);
          if (strictBudget && currentTotalCost + costDelta > budgetCeiling + 0.05) continue;

          const extraCovered = unscheduledPending.filter((p) =>
            itemUsesFromPantry(p, analysis.usedFromPantry, analysis.details)
          );
          const oldRepeats = titleCounts.get(slot.title.trim().toLowerCase()) ?? 1;
          const newRepeats = titleCounts.get(recLow) ?? 0;

          let score = 100;
          score += extraCovered.length * 85;
          score -= costDelta * 14;
          score += (oldRepeats - 1) * 32;
          score -= newRepeats * 38;
          score += analysis.usedFromPantry.length * 6;
          score += analysis.matchedOffers.length * 5;
          if (uniquelyHeld.length === 0) score += 28;
          if (rec.prepMinutes <= maxMin) score += 18;
          else score -= Math.min(35, (rec.prepMinutes - maxMin) * 1.2);
          if (targetEffExp) {
            if (day.dateIso <= targetEffExp) score += 26 - Math.min(18, dayIdx * 2.5);
            else score -= 18;
          }
          if (!bestMove || score > bestMove.score) {
            bestMove = { dayIdx, slotIdx, slot, rec, analysis, score, extraCovered };
          }
        }
      }
    }

    if (!bestMove) continue;

    const targetDay = workingDays[bestMove.dayIdx]!;
    const prevDayBackup = targetDay;
    const targetSlots = targetDay.slots ? [...targetDay.slots] : [];
    const oldSlot = bestMove.slot;
    const rec = bestMove.rec;
    const analysis = bestMove.analysis;
    const patchedSlot: PlannedMealSlot = {
      ...oldSlot,
      title: rec.title,
      prepTime: rec.prepTime,
      prepMinutes: rec.prepMinutes,
      steps: rec.steps,
      sourceTitle: rec.sourceTitle,
      sourceUrl: rec.sourceUrl,
      nutrients: rec.nutrients,
      storeHint: analysis.bestStoreHint,
      isBatchLeftover: false,
      whyGoodForSlot: `${oldSlot.label}: ergänzt für offenen Vorrat (${targetItem.name}) ohne bestehende Vorräte zu verdrängen.`,
      ingredientDetails: analysis.details,
      usedFromPantry: analysis.usedFromPantry,
      buyItems: analysis.buyItems,
      estimatedCostEur: analysis.estimatedExtraCostEur,
    };
    targetSlots[bestMove.slotIdx] = patchedSlot;
    workingDays[bestMove.dayIdx] = recomputeDayFromSlots({
      ...targetDay,
      slots: targetSlots,
    });

    // Verify full multi-day pantry depletion ledger did NOT drop any protected item.
    const checkReconciled = refreshMealPlanWithLiveData(
      {
        ...workingPlan,
        days: workingDays,
        reviewStatus: 'draft',
      },
      { inventory, offers, preferences, todayIso }
    );
    const afterMatcher = buildPlannedPantryMatcher(checkReconciled.days);
    const droppedProtected = activeProtected.some((pItem) => !afterMatcher(pItem));
    if (droppedProtected || !afterMatcher(targetItem)) {
      workingDays[bestMove.dayIdx] = prevDayBackup;
      continue;
    }

    patchedSlotKeys.add(`${targetDay.dateIso}:${oldSlot.id}`);

    addedNames.push(targetItem.name);
    addedItemIds.add(targetItem.id);
    protectedById.set(targetItem.id, targetItem);
    for (const extra of bestMove.extraCovered) {
      if (!addedItemIds.has(extra.id) && afterMatcher(extra)) {
        addedItemIds.add(extra.id);
        addedNames.push(extra.name);
        protectedById.set(extra.id, extra);
      }
    }
  }

  const protectedIdsUnion = mergeProtectedUrgentPantryIds({
    inventory,
    mealPlanDays: workingDays,
    requestedIds: [...(workingPlan.mustIncludePantryIds ?? []), ...Array.from(targetIdSet)],
    refIso: todayIso,
    limit: 24,
  });

  const refreshed = refreshMealPlanWithLiveData(
    {
      ...workingPlan,
      days: workingDays,
      mustIncludePantryIds: protectedIdsUnion.length > 0 ? protectedIdsUnion : undefined,
      reviewStatus: 'draft',
    },
    { inventory, offers, preferences, todayIso }
  );

  // Verify against the final reconciled plan (source of truth)
  const finalMatcher = buildPlannedPantryMatcher(refreshed.days);
  const unplacedItems = pendingItems.filter((it) => !finalMatcher(it));
  const nextUnschedSet = new Set<string>(
    (refreshed.unschedulablePantryIds ?? []).filter((id) => {
      const it = inventory.find((x) => x.id === id && x.quantity > 0);
      return Boolean(it && !finalMatcher(it));
    })
  );
  for (const unplaced of unplacedItems) nextUnschedSet.add(unplaced.id);

  const finalPlan: MealPlan = {
    ...refreshed,
    unschedulablePantryIds:
      nextUnschedSet.size > 0 ? Array.from(nextUnschedSet) : undefined,
  };

  return {
    mealPlan: finalPlan,
    addedNames: Array.from(new Set(addedNames.filter((n) => {
      const match = pendingItems.find((p) => p.name === n);
      return !match || finalMatcher(match);
    }))),
    alreadyScheduledNames,
    unplacedItems,
    patchedSlotCount: patchedSlotKeys.size,
  };
}

/**
 * Constraint-aware single-day replacement preserving surrounding week variety and package ledger.
 */
export function replanSingleDay(params: {
  mealPlan: MealPlan;
  dayIndex: number;
  extraAvoidTitle?: string;
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  equipment?: Record<string, boolean>;
  excludedRules: ExcludedRule[];
  calendarDays: CalendarDayEntry[];
  cookedComponents: CookedComponent[];
  stapleRules?: StapleRule[];
  todayIso: string;
}): { mealPlan: MealPlan; replacedDay: MealPlanDay | null } {
  const {
    mealPlan,
    dayIndex,
    extraAvoidTitle,
    inventory,
    offers,
    preferences,
    equipment,
    excludedRules,
    calendarDays,
    cookedComponents,
    stapleRules,
    todayIso,
  } = params;
  const targetDay = mealPlan.days[dayIndex];
  if (!targetDay) return { mealPlan, replacedDay: null };

  const otherDayTitles = mealPlan.days
    .filter((_, idx) => idx !== dayIndex)
    .flatMap((d) => [d.mealTitle, ...(d.slots ?? []).map((s) => s.title)])
    .filter(Boolean);

  const neighborTitles = [mealPlan.days[dayIndex - 1], mealPlan.days[dayIndex + 1]]
    .filter((d): d is MealPlanDay => Boolean(d))
    .flatMap((d) => (d.slots ?? []).filter((s) => s.slotType === 'lunch' || s.slotType === 'dinner').map((s) => s.title))
    .filter(Boolean);

  const avoid = Array.from(
    new Set([
      targetDay.mealTitle,
      extraAvoidTitle || '',
      ...(targetDay.slots ?? []).map((s) => s.title),
      ...otherDayTitles,
    ].filter(Boolean))
  );

  const targetDateIso = targetDay.dateIso || todayIso;
  const calForDate = calendarDays.find((c) => c.dateIso === targetDateIso);
  const preservedDisabled =
    calForDate && calForDate.disabledSlotIds !== undefined
      ? calForDate.disabledSlotIds
      : targetDay.disabledSlotIds;
  const prefDefaultServings = Math.max(1, preferences.servings || 1);
  const effectiveWorkScheduleForDay =
    targetDay.servings &&
    targetDay.servings !== prefDefaultServings &&
    !preferences.workSchedule?.dateServings?.[targetDateIso]
      ? {
          ...(preferences.workSchedule ?? DEFAULT_WORK_SCHEDULE),
          dateServings: {
            ...(preferences.workSchedule?.dateServings ?? {}),
            [targetDateIso]: targetDay.servings,
          },
        }
      : preferences.workSchedule;

  const totalWeekBudget = mealPlan.planBudgetEur ?? null;
  const isStrictBudget = Boolean(
    mealPlan.constraintReport?.strictBudgetEnforced ||
      preferences.strictBudgetEnforcement ||
      mealPlan.scenario === 'strict_budget'
  );
  const otherDaysCost = mealPlan.days.reduce(
    (sum, d, idx) => (idx === dayIndex ? sum : sum + (Number(d.estimatedCostEur) || 0)),
    0
  );
  const remainingDayBudget =
    totalWeekBudget !== null && Number.isFinite(totalWeekBudget)
      ? Math.max(0, Math.round((totalWeekBudget - otherDaysCost) * 100) / 100)
      : Math.max(2, Math.round((45 / Math.max(1, mealPlan.days.length)) * 100) / 100);
  const useTightBudget = isStrictBudget || Boolean(mealPlan.tightBudgetMode) || remainingDayBudget <= 2.5;
  const effectivePrefs = isStrictBudget
    ? { ...preferences, strictBudgetEnforcement: true }
    : preferences;

  const buildCandidatePlan = (scenarioOverride: PlanScenarioKey | undefined, budgetOverride: number): MealPlan =>
    generateGuidedMealPlan({
      startDateIso: targetDateIso,
      planDaysCount: 1,
      planBudgetEur: budgetOverride,
      slotConfigs: mealPlan.slotConfigs ?? preferences.mealSlots,
      workSchedule: effectiveWorkScheduleForDay,
      calendarDays,
      shoppingSchedule: mealPlan.shoppingSchedule ?? preferences.shoppingSchedule,
      inventory,
      offers,
      preferences: effectivePrefs,
      excludedRules,
      cookedComponents,
      stapleRules,
      equipment,
      scenario: scenarioOverride,
      goals: {
        tightBudgetMode: useTightBudget,
        prioritizePantry: useTightBudget,
      },
      todayIso,
      avoidTitles: avoid,
      avoidNeighborTitles: Array.from(new Set(neighborTitles)),
      ...(preservedDisabled !== undefined
        ? { perDateDisabledSlotIds: { [targetDateIso]: preservedDisabled } }
        : {}),
    });

  const singlePlan = buildCandidatePlan(mealPlan.scenario, remainingDayBudget);
  const replacement = singlePlan.days[0];
  if (!replacement) return { mealPlan, replacedDay: null };

  const reconcileWithReplacement = (candidateDay: MealPlanDay): { plan: MealPlan; day: MealPlanDay } => {
    const nextDay: MealPlanDay = {
      ...candidateDay,
      day: targetDay.day || candidateDay.day,
      dateIso: targetDay.dateIso || candidateDay.dateIso,
    };
    const nextDays = mealPlan.days.map((d, idx) => (idx === dayIndex ? nextDay : d));
    const reconciled = refreshMealPlanWithLiveData(
      {
        ...mealPlan,
        days: nextDays,
        pantrySnapshotSignature: computeInventorySignature(inventory),
      },
      { inventory, offers, preferences, todayIso }
    );
    return { plan: reconciled, day: reconciled.days[dayIndex] ?? nextDay };
  };

  let best = reconcileWithReplacement(replacement);

  // Under strict budget, retry with a pantry-first 0 € pass if the first replacement busts the budget worse than before.
  if (
    isStrictBudget &&
    totalWeekBudget !== null &&
    best.plan.estimatedTotalEur > totalWeekBudget + 0.01 &&
    best.plan.estimatedTotalEur > mealPlan.estimatedTotalEur + 0.01
  ) {
    const pantryPlan = buildCandidatePlan('empty_fridge', 0);
    const pantryReplacement = pantryPlan.days[0];
    if (pantryReplacement) {
      const pantryResult = reconcileWithReplacement(pantryReplacement);
      if (pantryResult.plan.estimatedTotalEur < best.plan.estimatedTotalEur) {
        best = pantryResult;
      }
    }
  }

  return {
    mealPlan: best.plan,
    replacedDay: best.day,
  };
}

/**
 * Toggles a specific meal slot on or off for a single planned day and recalculates
 * day totals, daily nutrient summary, and the consolidated week shopping list.
 */
export function toggleMealSlotOnDay(params: {
  mealPlan: MealPlan;
  dayIndex: number;
  slotConfig: MealSlotConfig;
  enable: boolean;
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  equipment?: Record<string, boolean>;
  excludedRules: ExcludedRule[];
  calendarDays: CalendarDayEntry[];
  cookedComponents: CookedComponent[];
  stapleRules?: StapleRule[];
  todayIso: string;
}): MealPlan {
  const {
    mealPlan,
    dayIndex,
    slotConfig,
    enable,
    inventory,
    offers,
    preferences,
    equipment,
    excludedRules,
    calendarDays,
    cookedComponents,
    stapleRules,
    todayIso,
  } = params;
  const targetDay = mealPlan.days[dayIndex];
  if (!targetDay) return mealPlan;

  const targetDateIso = targetDay.dateIso || todayIso;
  const calForDate = calendarDays.find((c) => c.dateIso === targetDateIso);
  const curDisabled = resolveDayDisabledSlotIds(
    targetDateIso,
    preferences.workSchedule,
    calForDate,
    targetDay.disabledSlotIds
  );

  if (!enable) {
    const nextDisabled = Array.from(new Set([...curDisabled, slotConfig.id]));
    const nextSlots = (targetDay.slots ?? []).filter((s) => s.slotId !== slotConfig.id);
    const updatedDay = recomputeDayFromSlots({
      ...targetDay,
      slots: nextSlots,
      disabledSlotIds: nextDisabled,
    });
    const nextDays = mealPlan.days.map((d, idx) => (idx === dayIndex ? updatedDay : d));
    return refreshMealPlanWithLiveData(
      {
        ...mealPlan,
        days: nextDays,
        pantrySnapshotSignature: computeInventorySignature(inventory),
      },
      { inventory, offers, preferences, todayIso }
    );
  }

  const nextDisabled = curDisabled.filter((id) => id !== slotConfig.id);
  const existingSlots = targetDay.slots ?? [];
  const alreadyPresent = existingSlots.some((s) => s.slotId === slotConfig.id);
  let nextSlots = existingSlots;

  if (!alreadyPresent) {
    const otherTitles = mealPlan.days.flatMap((d) => [
      d.mealTitle,
      ...(d.slots ?? []).map((s) => s.title),
    ]);
    const configuredPool =
      mealPlan.slotConfigs && mealPlan.slotConfigs.length > 0
        ? mealPlan.slotConfigs
        : preferences.mealSlots && preferences.mealSlots.length > 0
          ? preferences.mealSlots
          : DEFAULT_MEAL_SLOTS;
    const ensureSlotInPool = configuredPool.some((s) => s.id === slotConfig.id)
      ? configuredPool.map((s) => (s.id === slotConfig.id ? { ...slotConfig, enabled: true } : s))
      : [...configuredPool, { ...slotConfig, enabled: true }];

    const singlePlan = generateGuidedMealPlan({
      startDateIso: targetDateIso,
      planDaysCount: 1,
      planBudgetEur: Math.max(2, (mealPlan.planBudgetEur ?? 45) / Math.max(1, mealPlan.days.length)),
      slotConfigs: ensureSlotInPool,
      workSchedule: preferences.workSchedule,
      calendarDays: calendarDays.map((c) =>
        c.dateIso === targetDateIso ? { ...c, skipStorageConsumption: false } : c
      ),
      inventory,
      offers,
      preferences,
      excludedRules,
      cookedComponents,
      stapleRules,
      equipment,
      scenario: mealPlan.scenario,
      todayIso,
      avoidTitles: Array.from(new Set(otherTitles.filter(Boolean))),
      perDateDisabledSlotIds: {
        [targetDateIso]: ensureSlotInPool.filter((s) => s.id !== slotConfig.id).map((s) => s.id),
      },
    });
    const generatedSlot = singlePlan.days[0]?.slots?.[0];
    if (generatedSlot) {
      nextSlots = [
        ...existingSlots,
        {
          ...generatedSlot,
          id: `pslot-${targetDateIso}-${slotConfig.id}`,
          slotId: slotConfig.id,
          slotType: slotConfig.slotType,
          label: slotConfig.label,
          time: slotConfig.time,
          iconKey: slotConfig.iconKey,
        },
      ];
    }
  }

  const weekdayDefaults = resolveDayDisabledSlotIds(targetDateIso, preferences.workSchedule);
  const updatedDay = recomputeDayFromSlots({
    ...targetDay,
    slots: nextSlots,
    disabledSlotIds:
      nextDisabled.length > 0
        ? nextDisabled
        : weekdayDefaults.length > 0
          ? []
          : undefined,
  });
  const nextDays = mealPlan.days.map((d, idx) => (idx === dayIndex ? updatedDay : d));
  return refreshMealPlanWithLiveData(
    {
      ...mealPlan,
      days: nextDays,
      pantrySnapshotSignature: computeInventorySignature(inventory),
    },
    { inventory, offers, preferences, todayIso }
  );
}


export function createQuickMealSlot(params: {
  preset?: QuickSnackPreset;
  customTitle?: string;
  customIngredients?: CustomDishIngredient[];
  prepMinutes?: number;
  slotConfig: MealSlotConfig;
  scheduleType: DayScheduleType;
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  todayIso: string;
  servings?: number;
}): PlannedMealSlot {
  const {
    preset,
    customTitle,
    customIngredients,
    prepMinutes,
    slotConfig,
    scheduleType,
    inventory,
    offers,
    preferences,
    todayIso,
  } = params;
  const resolvedServings = Math.max(1, Math.min(12, Math.round(params.servings ?? preferences.servings ?? 1)));

  if (preset) {
    const usedFromPantry: string[] = [];
    const buyItems: string[] = [];
    const details: MealIngredientDetail[] = [];
    let missingCostSum = 0;
    const storeScore = new Map<string, number>();

    for (const ing of [...preset.usedFromPantry, ...preset.buyItems]) {
      const hit = findPantryItemMatch(ing, inventory);
      if (hit) {
        usedFromPantry.push(hit.name);
        details.push({ name: ing, amount: 'nach Bedarf', status: 'vorrat', necessary: true });
      } else {
        const sub = findPantrySubstitution(ing, inventory);
        if (sub) {
          usedFromPantry.push(`${sub.item.name} (statt ${ing})`);
          details.push({
            name: ing,
            amount: 'nach Bedarf',
            status: 'ersetzt',
            necessary: true,
            substituteWith: sub.item.name,
            substituteNote: sub.note,
          });
        } else {
          const om = rankOfferCandidatesForIngredient(
            ing,
            offers,
            preferences.storePlaces,
            preferences.selectedStores,
            todayIso,
            preferences.offersStaleAfterDays ?? 7
          );
          const itemCost = om ? om.offer.price : estimateDefaultBuyPriceEur(ing);
          missingCostSum += itemCost;
          if (om) {
            storeScore.set(om.offer.store, (storeScore.get(om.offer.store) ?? 0) + 1);
          }
          buyItems.push(ing);
          details.push({
            name: ing,
            amount: 'nach Bedarf',
            status: 'fehlt',
            necessary: true,
            ...(om
              ? {
                  offerMatch: {
                    store: om.offer.store,
                    product: om.offer.product,
                    price: om.offer.price,
                    isFavoriteStore: om.isFavoriteStore,
                    distanceKm: om.distanceKm,
                    distanceIsStale: om.distanceIsStale,
                    isStaleOffer: om.isStaleOffer,
                  },
                }
              : {}),
          });
        }
      }
    }

    const bestStore =
      buyItems.length === 0
        ? 'Vorrat'
        : Array.from(storeScore.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ||
          preferences.selectedStores[0] ||
          'Supermarkt';

    return {
      id: `qslot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      slotId: slotConfig.id,
      slotType: slotConfig.slotType,
      label: slotConfig.label,
      time: slotConfig.time,
      iconKey: preset.iconKey || slotConfig.iconKey,
      title: preset.title,
      prepTime: `${preset.prepMinutes} Min.`,
      prepMinutes: preset.prepMinutes,
      servings: resolvedServings,
      estimatedCostEur: buyItems.length === 0 ? 0 : Math.round(missingCostSum * 100) / 100,
      storeHint: bestStore,
      whyGoodForSlot: preset.whyGoodForSlot,
      usedFromPantry,
      buyItems,
      ingredientDetails: details,
      steps: preset.steps,
      sourceTitle: preset.sourceTitle,
      sourceUrl: preset.sourceUrl,
      nutrients: preset.nutrients,
      isQuickAdd: true,
    };
  }

  const title = (customTitle || '').trim() || 'Schnelle Mahlzeit';
  const low = title.toLowerCase();
  const isProtein = /(ei|bacon|speck|käse|quark|joghurt|tofu|thunfisch|hähnchen|schinken|lasagne|pizza)/i.test(low);
  const isVeggie = /(salat|apfel|banane|obst|gemüse|gurke|tomate|spinat|paprika|karotte|brokkoli)/i.test(low);

  const normalizedCustomIngs = (customIngredients ?? [])
    .map((ci) => ({
      name: (ci.name || '').trim(),
      ...(ci.amount?.trim() ? { amount: ci.amount.trim() } : {}),
    }))
    .filter((ci) => ci.name.length > 0);

  if (normalizedCustomIngs.length > 0) {
    const usedFromPantry: string[] = [];
    const buyItems: string[] = [];
    const details: MealIngredientDetail[] = [];
    let missingCostSum = 0;
    const storeScore = new Map<string, number>();

    for (const ing of normalizedCustomIngs) {
      const hit = findPantryItemMatch(ing.name, inventory);
      if (hit) {
        usedFromPantry.push(hit.name);
        details.push({
          name: ing.name,
          amount: ing.amount || 'nach Bedarf',
          status: 'vorrat',
          necessary: true,
        });
      } else {
        const sub = findPantrySubstitution(ing.name, inventory);
        if (sub) {
          usedFromPantry.push(`${sub.item.name} (statt ${ing.name})`);
          details.push({
            name: ing.name,
            amount: ing.amount || 'nach Bedarf',
            status: 'ersetzt',
            necessary: true,
            substituteWith: sub.item.name,
            substituteNote: sub.note,
          });
        } else {
          const om = rankOfferCandidatesForIngredient(
            ing.name,
            offers,
            preferences.storePlaces,
            preferences.selectedStores,
            todayIso,
            preferences.offersStaleAfterDays ?? 7
          );
          const itemCost = om ? om.offer.price : estimateDefaultBuyPriceEur(ing.name);
          missingCostSum += itemCost;
          if (om) {
            storeScore.set(om.offer.store, (storeScore.get(om.offer.store) ?? 0) + 1);
          }
          buyItems.push(ing.name);
          details.push({
            name: ing.name,
            amount: ing.amount || 'nach Bedarf',
            status: 'fehlt',
            necessary: true,
            ...(om
              ? {
                  offerMatch: {
                    store: om.offer.store,
                    product: om.offer.product,
                    price: om.offer.price,
                    isFavoriteStore: om.isFavoriteStore,
                    distanceKm: om.distanceKm,
                    distanceIsStale: om.distanceIsStale,
                    isStaleOffer: om.isStaleOffer,
                  },
                }
              : {}),
          });
        }
      }
    }

    const bestStore =
      buyItems.length === 0
        ? 'Vorrat'
        : Array.from(storeScore.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ||
          preferences.selectedStores[0] ||
          'Supermarkt';
    const effPrepMin =
      typeof prepMinutes === 'number' && prepMinutes >= 1 ? Math.round(prepMinutes) : 15;

    return {
      id: `qslot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      slotId: slotConfig.id,
      slotType: slotConfig.slotType,
      label: slotConfig.label,
      time: slotConfig.time,
      iconKey: slotConfig.iconKey as MealSlotIconKey,
      title,
      prepTime: `${effPrepMin} Min.`,
      prepMinutes: effPrepMin,
      servings: resolvedServings,
      estimatedCostEur: buyItems.length === 0 ? 0 : Math.round(missingCostSum * 100) / 100,
      storeHint: bestStore,
      whyGoodForSlot: `Eigenes Gericht (${normalizedCustomIngs.length} Zutat${normalizedCustomIngs.length === 1 ? '' : 'en'}) für ${slotConfig.label} (${DAY_SCHEDULE_LABELS[scheduleType]?.short ?? 'Alltag'}).`,
      usedFromPantry,
      buyItems,
      ingredientDetails: details,
      customIngredients: normalizedCustomIngs,
      steps: [`${title} mit ${normalizedCustomIngs.map((i) => i.name).join(', ')} zubereiten.`],
      sourceTitle: 'Eigenes Gericht',
      sourceUrl: '',
      nutrients: {
        protein: isProtein ? 'medium' : 'low',
        fiberVeggies: isVeggie ? 'medium' : 'low',
        carbsEnergy: 'medium',
        micronutrients: isVeggie ? ['Vitamine'] : [],
        approxKcal: 450,
      },
      isQuickAdd: true,
    };
  }

  // Also check if user typed something matching one of the quick presets
  const matchedPreset = QUICK_SNACK_PRESETS.find((p) =>
    low.includes('nutella')
      ? p.id === 'quick-toast-nutella'
      : low.includes('bacon') || low.includes('speck')
        ? p.id === 'quick-bacon-toast'
        : low.includes('cornflake')
          ? p.id === 'quick-cornflakes'
          : false
  );
  if (matchedPreset && !customTitle?.includes('(')) {
    return createQuickMealSlot({
      preset: matchedPreset,
      slotConfig,
      scheduleType,
      inventory,
      offers,
      preferences,
      todayIso,
      servings: resolvedServings,
    });
  }

  const pantryHit = findPantryItemMatch(title, inventory);
  const effPrepMin =
    typeof prepMinutes === 'number' && prepMinutes >= 1 ? Math.round(prepMinutes) : 10;

  return {
    id: `qslot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    slotId: slotConfig.id,
    slotType: slotConfig.slotType,
    label: slotConfig.label,
    time: slotConfig.time,
    iconKey: slotConfig.iconKey as MealSlotIconKey,
    title,
    prepTime: `${effPrepMin} Min.`,
    prepMinutes: effPrepMin,
    servings: resolvedServings,
    estimatedCostEur: pantryHit ? 0 : 0.9,
    storeHint: pantryHit ? 'Vorrat' : preferences.selectedStores[0] || 'Vorrat / Einkauf',
    whyGoodForSlot: `Eigenes Gericht für ${slotConfig.label} (${DAY_SCHEDULE_LABELS[scheduleType]?.short ?? 'Alltag'}) eingetragen.`,
    usedFromPantry: pantryHit ? [pantryHit.name] : [],
    buyItems: pantryHit ? [] : [title],
    ingredientDetails: [
      {
        name: title,
        amount: resolvedServings === 1 ? '1 Portion' : `${resolvedServings} Portionen`,
        status: pantryHit ? 'vorrat' : 'fehlt',
        necessary: true,
      },
    ],
    steps: [`${title} kurz zubereiten oder anrichten.`],
    sourceTitle: 'Eigenes Gericht',
    sourceUrl: '',
    nutrients: {
      protein: isProtein ? 'medium' : 'low',
      fiberVeggies: isVeggie ? 'medium' : 'low',
      carbsEnergy: 'medium',
      micronutrients: isVeggie ? ['Vitamine'] : [],
      approxKcal: 360,
    },
    isQuickAdd: true,
  };
}

export function recomputeDayFromSlots(day: MealPlanDay): MealPlanDay {
  const slots = [...(day.slots ?? [])].sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  const activeForPlanning = slots.filter(
    (s) => s.consumptionStatus !== 'skipped' && s.consumptionStatus !== 'ate_other'
  );
  const activeForShopping = activeForPlanning.filter((s) => s.consumptionStatus !== 'eaten');
  const summary = computeDailyNutrientSummary(activeForPlanning);
  const cost = Math.round(activeForShopping.reduce((s, sl) => s + (sl.estimatedCostEur || 0), 0) * 100) / 100;
  const main =
    slots.find((s) => s.slotType === 'dinner') ??
    slots.find((s) => s.slotType === 'lunch') ??
    slots[0];
  const allPantry = Array.from(new Set(activeForPlanning.flatMap((s) => s.usedFromPantry ?? [])));
  const allBuy = Array.from(new Set(activeForShopping.flatMap((s) => s.buyItems ?? [])));
  const stores = Array.from(
    new Set(activeForShopping.map((s) => s.storeHint).filter((st) => st && !st.startsWith('Vorrat')))
  );
  const allSkippedOrAlt =
    slots.length > 0 &&
    slots.every((s) => s.consumptionStatus === 'skipped' || s.consumptionStatus === 'ate_other');
  const allEatenOrResolved =
    slots.length > 0 &&
    slots.every(
      (s) =>
        s.consumptionStatus === 'eaten' ||
        s.consumptionStatus === 'skipped' ||
        s.consumptionStatus === 'ate_other'
    );
  const displayMainTitle =
    main?.consumptionStatus === 'ate_other' && main.actualEatenTitle
      ? `${main.actualEatenTitle} (statt ${main.title})`
      : main?.title ?? '';
  return {
    ...day,
    slots,
    dailyNutrientSummary: summary,
    mealTitle: slots.length > 0 ? displayMainTitle : '',
    prepTime: slots.length > 0 ? (main?.prepTime ?? '') : '',
    estimatedCostEur: slots.length > 0 ? cost : 0,
    usedFromPantry: slots.length > 0 ? allPantry : [],
    buyItems: slots.length > 0 ? allBuy : [],
    storeHint: slots.length > 0 ? (stores.join(' / ') || 'Vorrat') : 'Vorrat',
    note: (() => {
      if (slots.length === 0) {
        return day.disabledSlotIds?.length
          ? 'Alle Essenszeiten für diesen Tag ausgesetzt'
          : (day.note ?? '');
      }
      if (allSkippedOrAlt) return 'Plan für heute angepasst (entfallen / anderes gegessen)';
      if (allEatenOrResolved) return 'Abgehakt ✓';
      const prevNote = day.note ?? '';
      const prefixCandidate = prevNote.split(' — ')[0] ?? '';
      const hasMealScopedPrefix = /:\s*(Auswärts|Kein Kochen)\b/.test(prefixCandidate);
      if (hasMealScopedPrefix) {
        return summary.summaryText ? `${prefixCandidate} — ${summary.summaryText}` : prefixCandidate;
      }
      return summary.summaryText;
    })(),
  };
}

export function applyMealPlanToCalendarDays(
  mealPlan: MealPlan,
  existingCalendarDays: CalendarDayEntry[],
  workSchedule?: WorkScheduleConfig,
  defaultServings = 1,
  options?: { clearedAwayDates?: Set<string> }
): CalendarDayEntry[] {
  const safeDefaultServings = Math.max(1, Math.min(12, Math.round(defaultServings || 1)));
  const clearedAwaySet = options?.clearedAwayDates;
  const map = new Map<string, CalendarDayEntry>(
    existingCalendarDays.map((c) => [c.dateIso, { ...c }])
  );
  const hasExplicitTrips = Array.isArray(mealPlan.shoppingTrips);
  const tripsByDate = new Map(
    (mealPlan.shoppingTrips ?? []).map((t) => [t.dateIso, t])
  );

  for (const day of mealPlan.days) {
    if (!day.dateIso) continue;
    const prev = map.get(day.dateIso);
    const trip = tripsByDate.get(day.dateIso);
    const scheduleAway = workSchedule?.dateAwayModes?.[day.dateIso];
    if (scheduleAway) {
      map.set(day.dateIso, {
        dateIso: day.dateIso,
        dayMode: scheduleAway,
        dayScheduleType: day.scheduleType ?? prev?.dayScheduleType,
        servings: day.servings || prev?.servings || safeDefaultServings,
        servingsMode: prev?.servingsMode ?? 'cook_fresh_for_n',
        skipStorageConsumption: true,
        plannedTitle: '',
        mealSlots: [],
        disabledSlotIds: day.disabledSlotIds ?? prev?.disabledSlotIds,
        hasShopping: Boolean(trip || prev?.dayMode === 'shopping'),
        ...(trip ? { shoppingStore: trip.stores.slice(0, 2).join(' / ') || prev?.shoppingStore } : {}),
        note: day.note || (scheduleAway === 'eating_out' ? 'Auswärts geplant' : 'Kein Kochen geplant'),
      });
      continue;
    }

    const explicitlyUnlocked =
      Boolean(clearedAwaySet?.has(day.dateIso)) || Boolean(day.slots && day.slots.length > 0);
    const isLocked =
      !explicitlyUnlocked &&
      prev &&
      (prev.skipStorageConsumption || prev.dayMode === 'away' || prev.dayMode === 'eating_out');
    if (isLocked) continue;

    const normalizedPrevMode =
      prev && (prev.dayMode === 'away' || prev.dayMode === 'eating_out') && explicitlyUnlocked
        ? 'normal'
        : prev?.dayMode;

    const mainSlot =
      day.slots?.find((s) => s.slotType === 'dinner') ??
      day.slots?.find((s) => s.slotType === 'lunch') ??
      day.slots?.[0];

    const resolvedHasShopping = hasExplicitTrips
      ? Boolean(trip || prev?.dayMode === 'shopping')
      : prev?.hasShopping ?? (day.buyItems.length > 0 && day.storeHint !== 'Vorrat');
    const resolvedShoppingStore = trip
      ? trip.stores.slice(0, 2).join(' / ') || prev?.shoppingStore || 'Supermarkt'
      : prev?.dayMode === 'shopping'
        ? prev.shoppingStore
        : hasExplicitTrips
          ? undefined
          : prev?.shoppingStore || (day.storeHint !== 'Vorrat' ? day.storeHint.split(' / ')[0] : undefined);

    map.set(day.dateIso, {
      dateIso: day.dateIso,
      dayMode: normalizedPrevMode ?? 'normal',
      dayScheduleType: day.scheduleType ?? prev?.dayScheduleType,
      servings: day.servings || prev?.servings || safeDefaultServings,
      servingsMode: prev?.servingsMode ?? 'cook_fresh_for_n',
      skipStorageConsumption: false,
      plannedTitle: day.mealTitle || mainSlot?.title || (day.slots && day.slots.length === 0 ? '' : prev?.plannedTitle),
      componentId: prev?.componentId,
      freshBase: prev?.freshBase,
      cookTime: mainSlot?.time || prev?.cookTime || '18:30',
      mealSlots: day.slots ? day.slots.map((s) => ({ ...s })) : prev?.mealSlots,
      disabledSlotIds: day.disabledSlotIds ?? prev?.disabledSlotIds,
      hasShopping: resolvedHasShopping,
      shoppingStore: resolvedShoppingStore,
      shoppingTime: prev?.shoppingTime,
      needsThawReminder: prev?.needsThawReminder,
      note: day.dailyNutrientSummary?.summaryText || day.note || prev?.note,
    });
  }
  return Array.from(map.values()).sort((a, b) => a.dateIso.localeCompare(b.dateIso));
}

function stripMarkdownMarkup(raw: string): string {
  return raw
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|\s)_([^_]+)_/g, '$1$2')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/[🔄👥⏱️📅🍿🛒💶🔗]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeLegacyMealPlan(
  rawMealPlan: MealPlan | undefined | null,
  defaultServings = 1
): MealPlan | undefined {
  if (!rawMealPlan) return undefined;
  const mealPlan = sanitizeMealPlan(rawMealPlan, undefined, defaultServings);
  const rawSummary = (mealPlan.weekSummary || '').trim();
  const hasRawMarkdown =
    /###\s+\S+:|\*\*Zutaten:\*\*|\*\*Zubereitung:\*\*|^#{1,3}\s+/m.test(rawSummary);

  if (!hasRawMarkdown) {
    return mealPlan;
  }

  // Parse day blocks like "### Montag: Gebratene Romana-Salatherzen ... ### Dienstag: ..."
  const dayBlockRegex =
    /###\s+(Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag)\s*:\s*([\s\S]*?)(?=(?:\s*###\s+(?:Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag)\s*:|\s*##\s+|$))/gi;

  const parsedByWeekday = new Map<
    string,
    {
      title: string;
      prepTime: string;
      prepMinutes: number;
      servings: number;
      sourceUrl?: string;
      whyGoodForSlot: string;
      usedFromPantry: string[];
      buyItems: string[];
      ingredientDetails: MealIngredientDetail[];
      steps: string[];
      storeHint: string;
    }
  >();

  let match: RegExpExecArray | null;
  while ((match = dayBlockRegex.exec(rawSummary)) !== null) {
    const weekday = match[1].trim();
    const block = match[2].trim();
    const hintIdx = block.search(/\*\*Hinweis:\*\*/i);
    const headerPart = hintIdx >= 0 ? block.slice(0, hintIdx) : block.split('\n')[0] || block;

    const urlMatch = headerPart.match(/\[Quelle\]\((https?:\/\/[^)\s]+)\)/i);
    const sourceUrl = urlMatch?.[1];
    const prepMatch = headerPart.match(/(\d+)\s*Min/i);
    const prepMinutes = prepMatch ? Number.parseInt(prepMatch[1], 10) : 25;
    const servMatch = headerPart.match(/(\d+)\s*Port/i);
    const servings = servMatch ? Number.parseInt(servMatch[1], 10) : 1;

    const cleanTitle = stripMarkdownMarkup(
      headerPart
        .replace(/\[Quelle\]\([^)]*\)/gi, '')
        .replace(/👥\s*\d+\s*Port\.?/gi, '')
        .replace(/⏱️?\s*\d+\s*Min\.?/gi, '')
        .replace(/·\s*·/g, ' ')
    )
      .replace(/[·\s]+$/g, '')
      .trim();

    const zutIdx = block.search(/\*\*Zutaten:\*\*/i);
    const zubIdx = block.search(/\*\*Zubereitung:\*\*/i);

    const hintRaw =
      hintIdx >= 0
        ? block.slice(
            hintIdx + '**Hinweis:**'.length,
            zutIdx > hintIdx ? zutIdx : zubIdx > hintIdx ? zubIdx : block.length
          )
        : '';
    const whyGoodForSlot = stripMarkdownMarkup(hintRaw);

    const zutRaw =
      zutIdx >= 0
        ? block.slice(zutIdx + '**Zutaten:**'.length, zubIdx > zutIdx ? zubIdx : block.length)
        : '';

    const usedFromPantry: string[] = [];
    const buyItems: string[] = [];
    const ingredientDetails: MealIngredientDetail[] = [];
    const storeHits: string[] = [];

    const ingChunks = zutRaw
      .split(/(?:^|\s)-\s*(?=[✅🛒➖])/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const chunk of ingChunks) {
      // Skip noisy unparsed recipe cross-check lines if already huge, or mark optional cleanly
      const isOriginalCheck = /Originalzutat aus dem Rezept/i.test(chunk);
      const isPantry = chunk.includes('✅');
      const isBuy = chunk.includes('🛒');
      const isSkipped = chunk.includes('➖');
      const cleanIng = stripMarkdownMarkup(chunk.replace(/^[-\s✅🛒➖]+/, ''))
        .replace(/\(Originalzutat aus dem Rezept\s*[—-]\s*bitte prüfen\.?\)/gi, '')
        .replace(/\(Original\s*für\s*\d+\s*Port\.,?\s*Faktor\s*[\d.,]+×\)/gi, '')
        .trim();
      if (!cleanIng) continue;

      const storeDetect = cleanIng.match(/\b(Aldi(?:\s+Süd|\s+Nord)?|Penny|Rewe|Lidl|Edeka|Kaufland|Go\s*Asia)\b/i);
      if (storeDetect && isBuy && !isOriginalCheck) {
        storeHits.push(storeDetect[1]);
      }

      if (isPantry) {
        if (!isOriginalCheck) usedFromPantry.push(cleanIng);
        ingredientDetails.push({
          name: cleanIng,
          amount: '',
          status: isOriginalCheck ? 'optional' : 'vorrat',
          necessary: !isOriginalCheck,
        });
      } else if (isBuy) {
        if (!isOriginalCheck) {
          buyItems.push(cleanIng);
          ingredientDetails.push({
            name: cleanIng,
            amount: '',
            status: 'fehlt',
            necessary: true,
          });
        }
      } else if (isSkipped) {
        ingredientDetails.push({
          name: cleanIng,
          amount: '',
          status: 'optional',
          necessary: false,
        });
      }
    }

    const zubRaw = zubIdx >= 0 ? block.slice(zubIdx + '**Zubereitung:**'.length) : '';
    const steps = zubRaw
      .split(/\s+(?=\d+\.\s)/)
      .map((s) => stripMarkdownMarkup(s.replace(/^\d+\.\s*/, '')))
      .filter((s) => s.length > 3);

    parsedByWeekday.set(weekday.toLowerCase(), {
      title: cleanTitle || `Gericht (${weekday})`,
      prepTime: `${prepMinutes} Min.`,
      prepMinutes,
      servings,
      sourceUrl,
      whyGoodForSlot,
      usedFromPantry: Array.from(new Set(usedFromPantry)),
      buyItems: Array.from(new Set(buyItems)),
      ingredientDetails,
      steps,
      storeHint: storeHits[0] || (buyItems.length === 0 ? 'Vorrat' : 'Supermarkt'),
    });
  }

  const costMatch = rawSummary.match(/Geschätzte Kosten Kochen:\s*\*\*([\d.,]+)\s*€/i);
  const parsedTotalCost = costMatch
    ? Number.parseFloat(costMatch[1].replace(',', '.')) || 0
    : mealPlan.estimatedTotalEur;

  const updatedDays = mealPlan.days.map((day) => {
    const hasExistingContent =
      Boolean(day.mealTitle && day.mealTitle.trim()) ||
      (Array.isArray(day.slots) && day.slots.length > 0);
    if (hasExistingContent) return day;

    const parsed = parsedByWeekday.get(day.day.trim().toLowerCase());
    if (!parsed) return day;

    const dinnerSlot: PlannedMealSlot = {
      id: `pslot-legacy-${day.dateIso}-dinner`,
      slotId: 'dinner',
      slotType: 'dinner',
      label: 'Hauptmahlzeit',
      time: '18:30',
      iconKey: 'utensils',
      title: parsed.title,
      prepTime: parsed.prepTime,
      prepMinutes: parsed.prepMinutes,
      servings: parsed.servings,
      estimatedCostEur: 0,
      storeHint: parsed.storeHint,
      whyGoodForSlot: parsed.whyGoodForSlot || 'Importiertes Tagesgericht.',
      usedFromPantry: parsed.usedFromPantry,
      buyItems: parsed.buyItems,
      ingredientDetails: parsed.ingredientDetails.slice(0, 14),
      steps: parsed.steps,
      sourceTitle: parsed.sourceUrl ? 'Originalrezept' : 'SparKüche Rezept',
      sourceUrl: parsed.sourceUrl,
      nutrients: {
        protein: 'medium',
        fiberVeggies: 'medium',
        carbsEnergy: 'medium',
        micronutrients: [],
      },
    };

    return {
      ...day,
      mealTitle: parsed.title,
      prepTime: parsed.prepTime,
      servings: parsed.servings,
      storeHint: parsed.storeHint,
      usedFromPantry: parsed.usedFromPantry,
      buyItems: parsed.buyItems,
      slots: [dinnerSlot],
      dailyNutrientSummary: computeDailyNutrientSummary([dinnerSlot]),
    };
  });

  const activeDaysCount = updatedDays.filter(
    (d) => Boolean(d.mealTitle) || (d.slots && d.slots.length > 0)
  ).length;
  const effectiveTotalEur =
    mealPlan.estimatedTotalEur > 0 ? mealPlan.estimatedTotalEur : parsedTotalCost;

  const fazitMatch = rawSummary.match(
    /\*\*[^*]*Fazit:\*\*\s*([\s\S]*?)(?=\s*---|\s*\*\*🔗|\s*##|$)/i
  );
  const cleanSummary = fazitMatch
    ? stripMarkdownMarkup(fazitMatch[1])
    : `${updatedDays.length}-Tage-Plan (${activeDaysCount} aktive Tage) · geschätzter Einkauf ${effectiveTotalEur.toFixed(2).replace('.', ',')} €.`;

  return {
    ...mealPlan,
    weekSummary: cleanSummary,
    estimatedTotalEur: effectiveTotalEur,
    days: updatedDays,
  };
}

export interface SlotRecipeAlternative {
  recipe: RecipeCard;
  score: number;
  estimatedExtraCostEur: number;
  storeHint: string;
  usedFromPantry: string[];
  buyItems: string[];
  pantryMatchCount: number;
  matchedOfferCount: number;
  prepMinutes: number;
  isTimeFit: boolean;
}

/**
 * Finds ranked recipe alternatives for a single meal slot on a given day,
 * honoring dietary restrictions, exclusions, equipment, search query, and live pantry/offers.
 */
export function getSlotRecipeAlternatives(params: {
  mealPlan: MealPlan;
  dayIndex: number;
  slotEntryId: string;
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  excludedRules: ExcludedRule[];
  equipment?: Record<string, boolean>;
  todayIso: string;
  searchQuery?: string;
  filterMode?: 'all' | 'quick_frozen';
  limit?: number;
}): SlotRecipeAlternative[] {
  const {
    mealPlan,
    dayIndex,
    slotEntryId,
    inventory,
    offers,
    preferences,
    excludedRules,
    equipment,
    todayIso,
    searchQuery = '',
    filterMode = 'all',
    limit = 10,
  } = params;

  const targetDay = mealPlan.days[dayIndex];
  const targetSlot = targetDay?.slots?.find((s) => s.id === slotEntryId);
  if (!targetDay || !targetSlot) return [];

  const slotConfigs =
    mealPlan.slotConfigs && mealPlan.slotConfigs.length > 0
      ? mealPlan.slotConfigs
      : preferences.mealSlots && preferences.mealSlots.length > 0
        ? preferences.mealSlots
        : DEFAULT_MEAL_SLOTS;
  const slotCfg =
    slotConfigs.find((sc) => sc.id === targetSlot.slotId) ?? {
      id: targetSlot.slotId,
      slotType: targetSlot.slotType,
      label: targetSlot.label,
      time: targetSlot.time,
      iconKey: targetSlot.iconKey,
      enabled: true,
      workdayRule: 'normal' as const,
      freeDayRule: 'normal' as const,
      maxWorkdayMinutes: 30,
      maxFreeDayMinutes: 55,
    };

  const scheduleType =
    targetDay.scheduleType ?? resolveDayScheduleType(targetDay.dateIso, preferences.workSchedule);
  const maxMin = slotMaxMinutes(slotCfg, scheduleType, preferences);

  const hardExclusionRules = excludedRules.filter(
    (r) => r.mode !== 'max_per_week' && isExclusionActiveOn(r, todayIso)
  );
  const dislikeTerms = (preferences.dislikes || '')
    .split(/[,;\n/]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 2);

  const fullCatalog: RecipeCard[] = [...RECIPE_CATALOG];

  const safePool = fullCatalog.filter((rec) => {
    if (!recipeMatchesDiet(rec, preferences.diet)) return false;
    if (!recipeMatchesDietaryTags(rec, preferences.dietaryTags)) return false;
    if (!recipeMatchesEquipment(rec, equipment)) return false;
    const text = [rec.title, rec.summary, ...rec.ingredients.map((i) => i.name)];
    if (findMatchingExclusions(text, hardExclusionRules, todayIso).length > 0) return false;
    if (hardExclusionRules.some((r) => rec.ingredients.some((ing) => matchesWithSynonyms(r.itemName, ing.name)))) {
      return false;
    }
    if (dislikeTerms.some((term) => matchesDislikeTerm(term, text, rec.ingredients))) {
      return false;
    }
    return true;
  });
  const basePool = safePool.length > 0 ? safePool : RECIPE_CATALOG;

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const quickFrozenMatches =
    filterMode === 'quick_frozen'
      ? basePool.filter((rec) => Boolean(rec.isConvenienceMeal) || Boolean(rec.isQuickSnack))
      : [];
  const modeFilteredPool =
    filterMode === 'quick_frozen'
      ? quickFrozenMatches.length >= 3
        ? quickFrozenMatches
        : basePool.filter(
            (rec) => Boolean(rec.isConvenienceMeal) || Boolean(rec.isQuickSnack) || rec.prepMinutes <= 15
          )
      : basePool;
  const effectivePool = modeFilteredPool.length > 0 ? modeFilteredPool : basePool;

  const queryMatches = trimmedQuery
    ? effectivePool.filter((rec) => {
        const hay = [rec.title, rec.cuisine, rec.summary, ...rec.ingredients.map((i) => i.name)]
          .join(' ')
          .toLowerCase();
        return hay.includes(trimmedQuery);
      })
    : filterMode === 'quick_frozen'
      ? effectivePool
      : effectivePool.filter((rec) => recipeMatchesSlot(rec, slotCfg));

  const candidates =
    queryMatches.length > 0
      ? queryMatches
      : trimmedQuery
        ? []
        : effectivePool;

  const lookupCache = createPlannerLookupCache(inventory, offers, preferences, todayIso);
  const currentTitleLow = targetSlot.title.trim().toLowerCase();
  const sameDayOtherTitles = new Set(
    (targetDay.slots ?? [])
      .filter((s) => s.id !== slotEntryId)
      .map((s) => s.title.trim().toLowerCase())
  );
  const weekUseCount = new Map<string, number>();
  for (const d of mealPlan.days) {
    for (const sl of d.slots ?? []) {
      const key = sl.title.trim().toLowerCase();
      weekUseCount.set(key, (weekUseCount.get(key) ?? 0) + 1);
    }
  }

  const nutritionFocus: NutritionFocus = preferences.nutritionFocus ?? 'balanced';
  const dishwashing = preferences.dishwashingTolerance ?? 'balanced';
  const morningHabit = preferences.morningHabit ?? 'quick_sweet';

  const ranked: SlotRecipeAlternative[] = [];
  for (const rec of candidates) {
    const lowTitle = rec.title.trim().toLowerCase();
    if (lowTitle === currentTitleLow) continue;

    const analysis = analyzeRecipeIngredients(rec, inventory, offers, preferences, todayIso, {
      consumeLedger: false,
      lookupCache,
    });
    let score = 20;
    const isTimeFit = rec.prepMinutes <= maxMin;
    if (isTimeFit) score += 16;
    else score -= (rec.prepMinutes - maxMin) * 1.2;

    if (recipeMatchesSlot(rec, slotCfg)) score += 12;
    if (filterMode === 'quick_frozen') {
      if (rec.isConvenienceMeal) score += 65;
      else if (rec.isQuickSnack) score += 20;
    }
    score += scorePreferenceFit(rec, slotCfg, preferences, nutritionFocus, dishwashing, morningHabit);
    score += analysis.usedFromPantry.length * 8;
    score += analysis.matchedOffers.length * 8;
    const targetDateIso = targetDay.dateIso ? normalizeIsoDate(targetDay.dateIso) : todayIso;
    const isClosedTargetDay = Boolean(
      targetDateIso && getShopClosedReason(targetDateIso, preferences.federalState)
    );
    if (analysis.estimatedExtraCostEur === 0) score += isClosedTargetDay ? 90 : 22;
    else score -= analysis.estimatedExtraCostEur * (isClosedTargetDay ? 20 : 4);

    if (sameDayOtherTitles.has(lowTitle)) score -= 80;
    const usedElsewhere = weekUseCount.get(lowTitle) ?? 0;
    if (usedElsewhere > 0) score -= usedElsewhere * 14;

    ranked.push({
      recipe: rec,
      score,
      estimatedExtraCostEur: analysis.estimatedExtraCostEur,
      storeHint: analysis.bestStoreHint,
      usedFromPantry: analysis.usedFromPantry,
      buyItems: analysis.buyItems,
      pantryMatchCount: analysis.usedFromPantry.length,
      matchedOfferCount: analysis.matchedOffers.length,
      prepMinutes: rec.prepMinutes,
      isTimeFit,
    });
  }

  ranked.sort((a, b) => b.score - a.score || a.estimatedExtraCostEur - b.estimatedExtraCostEur);
  return ranked.slice(0, Math.max(1, limit));
}

/**
 * Replaces a single slot inside a planned day with a chosen RecipeCard, preserving all other slots on that day.
 */
export function replaceSingleSlotWithRecipe(params: {
  mealPlan: MealPlan;
  dayIndex: number;
  slotEntryId: string;
  recipe: RecipeCard;
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  todayIso: string;
}): MealPlan {
  const { mealPlan, dayIndex, slotEntryId, recipe, inventory, offers, preferences, todayIso } = params;
  const targetDay = mealPlan.days[dayIndex];
  if (!targetDay || !targetDay.slots) return mealPlan;
  const existingSlot = targetDay.slots.find((s) => s.id === slotEntryId);
  if (!existingSlot) return mealPlan;

  const targetServings = Math.max(1, targetDay.servings || existingSlot.servings || preferences.servings || 1);
  const analysis = analyzeRecipeIngredients(recipe, inventory, offers, preferences, todayIso, {
    consumeLedger: false,
    targetServings,
  });
  const scaledDetails = analysis.details;

  const replacedSlot: PlannedMealSlot = {
    ...existingSlot,
    title: recipe.title,
    prepTime: recipe.prepTime,
    prepMinutes: recipe.prepMinutes,
    servings: targetServings,
    estimatedCostEur: analysis.estimatedExtraCostEur,
    storeHint: analysis.bestStoreHint,
    whyGoodForSlot:
      recipe.whyGoodHint ||
      `Gezielt für ${existingSlot.label} gewählt (${recipe.prepTime}${analysis.usedFromPantry.length > 0 ? ` · nutzt ${analysis.usedFromPantry.slice(0, 2).join(', ')}` : ''}).`,
    usedFromPantry: analysis.usedFromPantry,
    buyItems: analysis.buyItems,
    ingredientDetails: scaledDetails,
    steps: recipe.steps,
    sourceTitle: recipe.sourceTitle,
    sourceUrl: recipe.sourceUrl,
    nutrients: recipe.nutrients,
    isQuickAdd: Boolean(recipe.isQuickSnack),
  };

  const nextSlots = targetDay.slots.map((s) => (s.id === slotEntryId ? replacedSlot : s));
  const updatedDay = recomputeDayFromSlots({ ...targetDay, slots: nextSlots });
  const nextDays = mealPlan.days.map((d, idx) => (idx === dayIndex ? updatedDay : d));

  return refreshMealPlanWithLiveData(
    {
      ...mealPlan,
      days: nextDays,
      pantrySnapshotSignature: computeInventorySignature(inventory),
    },
    { inventory, offers, preferences, todayIso }
  );
}

/**
 * Generates a fresh recipe alternative for a single meal slot on the same day,
 * skipping the current title and any previously cycled avoidTitles, and recalculating
 * shopping items, pantry usage, costs, and planned shopping trips cleanly.
 */
export function regenerateSingleSlotRecipe(params: {
  mealPlan: MealPlan;
  dayIndex: number;
  slotEntryId: string;
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  excludedRules: ExcludedRule[];
  equipment?: Record<string, boolean>;
  todayIso: string;
  avoidTitles?: string[];
  filterMode?: 'all' | 'quick_frozen';
}): {
  mealPlan: MealPlan;
  chosenRecipe: RecipeCard;
  buyItems: string[];
  usedFromPantry: string[];
} | null {
  const {
    mealPlan,
    dayIndex,
    slotEntryId,
    inventory,
    offers,
    preferences,
    excludedRules,
    equipment,
    todayIso,
    avoidTitles = [],
    filterMode = 'all',
  } = params;

  const targetDay = mealPlan.days[dayIndex];
  const existingSlot = targetDay?.slots?.find((s) => s.id === slotEntryId);
  if (!targetDay || !existingSlot) return null;

  const currentNorm = existingSlot.title.trim().toLowerCase();
  const avoidSet = new Set(
    [currentNorm, ...avoidTitles.map((t) => t.trim().toLowerCase())].filter(Boolean)
  );

  const candidates = getSlotRecipeAlternatives({
    mealPlan,
    dayIndex,
    slotEntryId,
    inventory,
    offers,
    preferences,
    excludedRules,
    equipment,
    todayIso,
    filterMode,
    limit: 30,
  });

  if (candidates.length === 0) return null;

  const freshCandidate =
    candidates.find((c) => !avoidSet.has(c.recipe.title.trim().toLowerCase())) ??
    candidates.find((c) => c.recipe.title.trim().toLowerCase() !== currentNorm);

  if (!freshCandidate) return null;

  const updatedPlan = replaceSingleSlotWithRecipe({
    mealPlan,
    dayIndex,
    slotEntryId,
    recipe: freshCandidate.recipe,
    inventory,
    offers,
    preferences,
    todayIso,
  });

  const nextDay = updatedPlan.days[dayIndex];
  const nextSlot = nextDay?.slots?.find((s) => s.id === slotEntryId);
  const pantryNote =
    freshCandidate.usedFromPantry.length > 0
      ? ` · nutzt ${freshCandidate.usedFromPantry.slice(0, 2).join(', ')}`
      : '';
  const patchedPlan: MealPlan = nextSlot
    ? {
        ...updatedPlan,
        days: updatedPlan.days.map((d, idx) =>
          idx === dayIndex && d.slots
            ? {
                ...d,
                slots: d.slots.map((s) =>
                  s.id === slotEntryId
                    ? {
                        ...s,
                        whyGoodForSlot: `Neu generiert für ${s.label} (${freshCandidate.recipe.prepTime}${pantryNote}).`,
                      }
                    : s
                ),
              }
            : d
        ),
      }
    : updatedPlan;

  return {
    mealPlan: patchedPlan,
    chosenRecipe: freshCandidate.recipe,
    buyItems: nextSlot?.buyItems ?? freshCandidate.buyItems,
    usedFromPantry: nextSlot?.usedFromPantry ?? freshCandidate.usedFromPantry,
  };
}

/**
 * Updates a single planned day's schedule mode (or marks it as away / eating out) and keeps slots + shopping consistent.
 */
export function updateDayScheduleAndReplan(params: {
  mealPlan: MealPlan;
  dayIndex: number;
  mode: DayScheduleType | 'away' | 'eating_out';
  replanActiveSlots?: boolean;
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  equipment?: Record<string, boolean>;
  excludedRules: ExcludedRule[];
  calendarDays: CalendarDayEntry[];
  cookedComponents: CookedComponent[];
  stapleRules?: StapleRule[];
  todayIso: string;
}): MealPlan {
  const {
    mealPlan,
    dayIndex,
    mode,
    replanActiveSlots = false,
    inventory,
    offers,
    preferences,
    equipment,
    excludedRules,
    calendarDays,
    cookedComponents,
    stapleRules,
    todayIso,
  } = params;

  const targetDay = mealPlan.days[dayIndex];
  if (!targetDay) return mealPlan;

  if (mode === 'away' || mode === 'eating_out') {
    const clearedDay = recomputeDayFromSlots({
      ...targetDay,
      slots: [],
      note: mode === 'eating_out' ? 'Auswärts geplant' : 'Kein Kochen geplant',
    });
    const nextDays = mealPlan.days.map((d, idx) =>
      idx === dayIndex
        ? {
            ...clearedDay,
            note: mode === 'eating_out' ? 'Auswärts geplant' : 'Kein Kochen geplant',
          }
        : d
    );
    return refreshMealPlanWithLiveData(
      {
        ...mealPlan,
        days: nextDays,
        pantrySnapshotSignature: computeInventorySignature(inventory),
      },
      { inventory, offers, preferences, todayIso }
    );
  }

  const nextSchedule: WorkScheduleConfig = {
    ...(preferences.workSchedule ?? DEFAULT_WORK_SCHEDULE),
    dateScheduleTypes: {
      ...(preferences.workSchedule?.dateScheduleTypes ?? {}),
      [targetDay.dateIso]: mode,
    },
  };
  if (nextSchedule.dateAwayModes?.[targetDay.dateIso]) {
    const restAway = { ...nextSchedule.dateAwayModes };
    delete restAway[targetDay.dateIso];
    nextSchedule.dateAwayModes = Object.keys(restAway).length > 0 ? restAway : undefined;
  }

  const wasEmpty = !targetDay.slots || targetDay.slots.length === 0;
  if (wasEmpty || replanActiveSlots) {
    const updatedCalendar = calendarDays.map((c) =>
      c.dateIso === targetDay.dateIso
        ? {
            ...c,
            dayMode: 'normal' as const,
            skipStorageConsumption: false,
            dayScheduleType: mode,
          }
        : c
    );
    const updatedPrefs: UserPreferences = { ...preferences, workSchedule: nextSchedule };
    const otherTitles = mealPlan.days
      .filter((_, idx) => idx !== dayIndex)
      .flatMap((d) => [d.mealTitle, ...(d.slots ?? []).map((s) => s.title)])
      .filter(Boolean);

    const singlePlan = generateGuidedMealPlan({
      startDateIso: targetDay.dateIso,
      planDaysCount: 1,
      planBudgetEur: Math.max(3, (mealPlan.planBudgetEur ?? 45) / Math.max(1, mealPlan.days.length)),
      slotConfigs: mealPlan.slotConfigs ?? preferences.mealSlots,
      workSchedule: nextSchedule,
      calendarDays: updatedCalendar,
      inventory,
      offers,
      preferences: updatedPrefs,
      excludedRules,
      cookedComponents,
      stapleRules,
      equipment,
      scenario: mealPlan.scenario,
      todayIso,
      avoidTitles: Array.from(new Set(otherTitles)),
      ignoreCalendarAwayModes: true,
      ignoreCalendarDisabledSlots: wasEmpty,
      ...(!wasEmpty && targetDay.disabledSlotIds !== undefined
        ? { perDateDisabledSlotIds: { [targetDay.dateIso]: targetDay.disabledSlotIds } }
        : {}),
    });
    const replacement = singlePlan.days[0];
    if (replacement) {
      const nextDays = mealPlan.days.map((d, idx) =>
        idx === dayIndex
          ? {
              ...replacement,
              day: targetDay.day || replacement.day,
              dateIso: targetDay.dateIso || replacement.dateIso,
              scheduleType: mode,
            }
          : d
      );
      return refreshMealPlanWithLiveData(
        {
          ...mealPlan,
          days: nextDays,
          pantrySnapshotSignature: computeInventorySignature(inventory),
        },
        { inventory, offers, preferences: updatedPrefs, todayIso }
      );
    }
  }

  const nextDays = mealPlan.days.map((d, idx) =>
    idx === dayIndex ? { ...d, scheduleType: mode } : d
  );
  return {
    ...mealPlan,
    days: nextDays,
  };
}

/**
 * Updates servings on a single planned day, scales slot ingredient amounts, and recalculates plan totals.
 */
export function updateDayServingsAndRecalculate(params: {
  mealPlan: MealPlan;
  dayIndex: number;
  servings: number;
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  todayIso: string;
}): MealPlan {
  const { mealPlan, dayIndex, servings, inventory, offers, preferences, todayIso } = params;
  const targetDay = mealPlan.days[dayIndex];
  if (!targetDay) return mealPlan;
  const clampedServings = Math.max(1, Math.min(12, Math.round(servings)));
  const scaledSlots = (targetDay.slots ?? []).map((slot) => {
    const prevSlotServings = Math.max(1, slot.servings || targetDay.servings || 1);
    return {
      ...slot,
      servings: clampedServings,
      ingredientDetails: (slot.ingredientDetails ?? []).map((det) => ({
        ...det,
        amount: det.amount ? scaleAmountText(det.amount, prevSlotServings, clampedServings) : det.amount,
      })),
    };
  });
  const updatedDay = recomputeDayFromSlots({
    ...targetDay,
    servings: clampedServings,
    slots: scaledSlots,
  });
  const nextDays = mealPlan.days.map((d, idx) => (idx === dayIndex ? updatedDay : d));
  return refreshMealPlanWithLiveData(
    {
      ...mealPlan,
      days: nextDays,
      pantrySnapshotSignature: computeInventorySignature(inventory),
    },
    { inventory, offers, preferences, todayIso }
  );
}

/**
 * Propagates a new household default servings count to all planned days that do not have an
 * explicit per-date override (workSchedule.dateServings or guests/batch calendar entry),
 * preserving user per-day increases/overrides.
 */
export function syncMealPlanDefaultServings(params: {
  mealPlan: MealPlan;
  prevDefaultServings?: number;
  nextDefaultServings: number;
  workSchedule?: WorkScheduleConfig;
  calendarDays?: CalendarDayEntry[];
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  todayIso: string;
}): MealPlan {
  const {
    mealPlan,
    prevDefaultServings,
    nextDefaultServings,
    workSchedule,
    calendarDays = [],
    inventory,
    offers,
    preferences,
    todayIso,
  } = params;
  const clampedNext = Math.max(1, Math.min(12, Math.round(nextDefaultServings || 1)));
  const prevDef = Math.max(1, Math.min(12, Math.round(prevDefaultServings ?? 1)));
  if (!mealPlan?.days?.length) return mealPlan;
  const calByDate = new Map(calendarDays.map((c) => [c.dateIso, c]));
  let changed = false;

  const nextDays = mealPlan.days.map((day) => {
    const explicitDateOverride = workSchedule?.dateServings?.[day.dateIso];
    if (typeof explicitDateOverride === 'number' && explicitDateOverride > 0) {
      return day;
    }
    const cal = calByDate.get(day.dateIso);
    if (cal && (cal.dayMode === 'guests' || cal.dayMode === 'batch') && cal.servings > 1) {
      return day;
    }
    if (day.servings && day.servings !== prevDef) {
      // Day already has a distinct non-default serving count — keep user adjustment intact
      return day;
    }
    if (day.servings === clampedNext && (!day.slots || day.slots.every((s) => s.servings === clampedNext))) {
      return day;
    }
    changed = true;
    const prevDayServings = Math.max(1, day.servings || prevDef);
    const nextSlots = (day.slots ?? []).map((slot) => {
      if (workSchedule?.dateSlotServings?.[day.dateIso]?.[slot.slotId]) {
        return slot;
      }
      const prevSlotServings = Math.max(1, slot.servings || prevDayServings);
      if (prevSlotServings === clampedNext && slot.servings === clampedNext) {
        return slot;
      }
      return {
        ...slot,
        servings: clampedNext,
        ingredientDetails: (slot.ingredientDetails ?? []).map((det) => ({
          ...det,
          amount: det.amount ? scaleAmountText(det.amount, prevSlotServings, clampedNext) : det.amount,
        })),
      };
    });
    if (day.slots && day.slots.length > 0) {
      return recomputeDayFromSlots({
        ...day,
        servings: clampedNext,
        slots: nextSlots,
      });
    }
    return {
      ...day,
      servings: clampedNext,
    };
  });

  if (!changed) return mealPlan;
  return refreshMealPlanWithLiveData(
    {
      ...mealPlan,
      days: nextDays,
      pantrySnapshotSignature: computeInventorySignature(inventory),
    },
    {
      inventory,
      offers,
      preferences: { ...preferences, servings: clampedNext },
      todayIso,
    }
  );
}

/**
 * Copies a single meal slot or an entire day's meals onto another date in the plan,
 * optionally as a 0-EUR Batch-Rest (reheated leftover) that avoids double-buying groceries.
 */
export function copyDayOrSlotToTargetDate(params: {
  mealPlan: MealPlan;
  sourceDayIndex: number;
  targetDayIndex: number;
  sourceSlotId?: string;
  asBatchLeftover?: boolean;
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  todayIso: string;
}): MealPlan {
  const {
    mealPlan,
    sourceDayIndex,
    targetDayIndex,
    sourceSlotId,
    asBatchLeftover = false,
    inventory,
    offers,
    preferences,
    todayIso,
  } = params;
  if (sourceDayIndex === targetDayIndex) return mealPlan;
  const srcDay = mealPlan.days[sourceDayIndex];
  const dstDay = mealPlan.days[targetDayIndex];
  if (!srcDay || !dstDay) return mealPlan;

  const transformSlot = (srcSlot: PlannedMealSlot): PlannedMealSlot => {
    const cleanTitle = srcSlot.title.replace(/\s*\((?:Batch-Rest|Rest(?:e)?(?: von .*)?)\)\s*$/i, '').trim();
    const targetServings = Math.max(1, dstDay.servings || preferences.servings || srcSlot.servings || 1);
    if (asBatchLeftover) {
      const batchIngs =
        srcSlot.usedFromPantry.length > 0
          ? srcSlot.usedFromPantry.slice(0, 3)
          : (srcSlot.ingredientDetails ?? [])
              .filter((d) => d.necessary && d.status !== 'optional')
              .map((d) => d.pantryMatchName || d.name)
              .slice(0, 3);
      return {
        ...srcSlot,
        id: `pslot-${dstDay.dateIso}-${srcSlot.slotId}-batch-${Date.now().toString(36).slice(-3)}`,
        title: `${cleanTitle} (Batch-Rest von ${srcDay.day.slice(0, 2)})`,
        prepTime: '8 Min.',
        prepMinutes: 8,
        servings: targetServings,
        estimatedCostEur: 0,
        storeHint: 'Vorrat (Batch-Rest)',
        isBatchLeftover: true,
        whyGoodForSlot: `Aufwärmen aus Vorgekochtem von ${srcDay.day} — 0,00 € Zusatzkauf & spart Zeit.`,
        usedFromPantry: batchIngs,
        buyItems: [],
        ingredientDetails: batchIngs.map((n) => ({
          name: n,
          amount: 'bereits vorgekocht',
          status: 'vorrat' as const,
          necessary: true,
        })),
        steps: [`Portion „${cleanTitle}“ schonend in Pfanne oder Topf erwärmen.`],
        isQuickAdd: false,
      };
    }
    const srcServings = Math.max(1, srcSlot.servings || 1);
    return {
      ...srcSlot,
      id: `pslot-${dstDay.dateIso}-${srcSlot.slotId}`,
      servings: targetServings,
      ingredientDetails:
        srcServings !== targetServings
          ? (srcSlot.ingredientDetails ?? []).map((det) => ({
              ...det,
              amount: det.amount ? scaleAmountText(det.amount, srcServings, targetServings) : det.amount,
            }))
          : srcSlot.ingredientDetails,
    };
  };

  let nextTargetSlots: PlannedMealSlot[] = [];
  if (sourceSlotId) {
    const srcSlot = (srcDay.slots ?? []).find((s) => s.id === sourceSlotId);
    if (!srcSlot) return mealPlan;
    const copied = transformSlot(srcSlot);
    const existingWithoutTarget = (dstDay.slots ?? []).filter((s) => s.slotId !== copied.slotId);
    nextTargetSlots = [...existingWithoutTarget, copied].sort((a, b) => a.time.localeCompare(b.time));
  } else {
    nextTargetSlots = (srcDay.slots ?? []).map(transformSlot);
  }

  const nextDisabled = (dstDay.disabledSlotIds ?? []).filter(
    (id) => !nextTargetSlots.some((s) => s.slotId === id)
  );
  const updatedTargetDay = recomputeDayFromSlots({
    ...dstDay,
    slots: nextTargetSlots,
    ...(nextDisabled.length > 0 ? { disabledSlotIds: nextDisabled } : { disabledSlotIds: undefined }),
  });

  const nextDays = mealPlan.days.map((d, idx) => (idx === targetDayIndex ? updatedTargetDay : d));
  return refreshMealPlanWithLiveData(
    {
      ...mealPlan,
      days: nextDays,
      pantrySnapshotSignature: computeInventorySignature(inventory),
    },
    { inventory, offers, preferences, todayIso }
  );
}

/**
 * Reworks the meal plan cleanly after planned shopping list exclusions, snoozes, pantry additions,
 * or skipped items while preserving horizon, budget, slots, per-date overrides, and review status.
 */
export function reworkMealPlanAfterShoppingUpdate(params: {
  currentPlan: MealPlan;
  calendarDays: CalendarDayEntry[];
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  excludedRules: ExcludedRule[];
  cookedComponents: CookedComponent[];
  stapleRules?: StapleRule[];
  equipment?: Record<string, boolean>;
  todayIso: string;
  skippedBuyKeys?: string[];
  offerOverrides?: Record<string, MealPlanOfferOverride>;
  mustIncludePantryIds?: string[];
}): MealPlan {
  const {
    currentPlan,
    calendarDays,
    inventory,
    offers,
    preferences,
    excludedRules,
    cookedComponents,
    stapleRules,
    equipment,
    todayIso,
  } = params;
  const perDateDisabledSlotIds: Record<string, string[]> = {};
  for (const day of currentPlan.days) {
    if (day.dateIso && Array.isArray(day.disabledSlotIds) && day.disabledSlotIds.length > 0) {
      perDateDisabledSlotIds[day.dateIso] = day.disabledSlotIds;
    }
  }
  const startDateIso =
    currentPlan.days[0]?.dateIso ||
    (typeof currentPlan.weekKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(currentPlan.weekKey)
      ? currentPlan.weekKey
      : todayIso);

  const reworked = generateGuidedMealPlan({
    startDateIso,
    planDaysCount: currentPlan.planDaysCount ?? Math.max(1, currentPlan.days.length || 7),
    planBudgetEur: currentPlan.planBudgetEur ?? 45,
    slotConfigs: currentPlan.slotConfigs ?? preferences.mealSlots,
    workSchedule: preferences.workSchedule,
    shoppingSchedule: currentPlan.shoppingSchedule ?? preferences.shoppingSchedule,
    calendarDays,
    inventory,
    offers,
    preferences,
    excludedRules,
    cookedComponents,
    stapleRules,
    equipment,
    scenario: currentPlan.scenario,
    todayIso,
    ...(Object.keys(perDateDisabledSlotIds).length > 0 ? { perDateDisabledSlotIds } : {}),
    skippedBuyKeys: params.skippedBuyKeys ?? currentPlan.skippedBuyKeys,
    offerOverrides: params.offerOverrides ?? currentPlan.offerOverrides,
    mustIncludePantryIds: params.mustIncludePantryIds ?? currentPlan.mustIncludePantryIds,
  });

  return {
    ...reworked,
    ...(currentPlan.reviewStatus === 'confirmed'
      ? { reviewStatus: 'confirmed' as const, confirmedAt: currentPlan.confirmedAt }
      : {}),
  };
}

/**
 * Replaces every slot across an existing MealPlan that conflicts with active ingredient exclusions
 * (or dislikes), updates dependent (Batch-Rest) slots, and refreshes live pantry/offer/trip data.
 */
export function removeExcludedIngredientsFromMealPlan(params: {
  mealPlan: MealPlan;
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  excludedRules: ExcludedRule[];
  calendarDays?: CalendarDayEntry[];
  cookedComponents?: CookedComponent[];
  stapleRules?: StapleRule[];
  equipment?: Record<string, boolean>;
  todayIso: string;
}): { mealPlan: MealPlan; replacedCount: number; updatedDayCount: number } {
  const {
    mealPlan,
    inventory,
    offers,
    preferences,
    excludedRules,
    equipment,
    todayIso,
  } = params;
  const safeToday = normalizeIsoDate(todayIso);
  const hardExclusions = excludedRules.filter(
    (r) => r.mode !== 'max_per_week' && isExclusionActiveOn(r, safeToday)
  );
  const dislikeTerms = (preferences.dislikes || '')
    .split(/[,;\n/]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 2);

  if (hardExclusions.length === 0 && dislikeTerms.length === 0) {
    return { mealPlan, replacedCount: 0, updatedDayCount: 0 };
  }

  const slotConflictsWithExclusions = (slot: PlannedMealSlot): boolean => {
    if (slot.consumptionStatus === 'skipped' || slot.consumptionStatus === 'ate_other') {
      return false;
    }
    const terms = [
      slot.title,
      ...slot.usedFromPantry,
      ...slot.buyItems,
      ...(slot.ingredientDetails ?? []).map((d) => `${d.name} ${d.pantryMatchName || ''} ${d.substituteWith || ''}`.trim()),
      ...(slot.customIngredients ?? []).map((c) => c.name),
    ].filter(Boolean);
    if (findMatchingExclusions(terms, hardExclusions, safeToday).length > 0) return true;
    for (const rule of hardExclusions) {
      if (terms.some((t) => matchesWithSynonyms(rule.itemName, t))) return true;
    }
    for (const dTerm of dislikeTerms) {
      if (terms.some((t) => t.toLowerCase().includes(dTerm) || matchesWithSynonyms(dTerm, t))) {
        return true;
      }
    }
    return false;
  };

  const recipeConflictsWithExclusions = (rec: RecipeCard): boolean => {
    const terms = [rec.title, rec.summary, ...rec.ingredients.map((i) => i.name)];
    if (findMatchingExclusions(terms, hardExclusions, safeToday).length > 0) return true;
    if (hardExclusions.some((rule) => rec.ingredients.some((ing) => matchesWithSynonyms(rule.itemName, ing.name)))) {
      return true;
    }
    if (dislikeTerms.some((term) => matchesDislikeTerm(term, terms, rec.ingredients))) {
      return true;
    }
    return false;
  };

  const convenienceMode = preferences.convenienceMode ?? 'busy_only';
  const cleanPool = RECIPE_CATALOG.filter((rec) => {
    if (convenienceMode === 'off' && rec.isConvenienceMeal) return false;
    if (!recipeMatchesDiet(rec, preferences.diet)) return false;
    if (!recipeMatchesDietaryTags(rec, preferences.dietaryTags)) return false;
    if (!recipeMatchesEquipment(rec, equipment)) return false;
    if (recipeConflictsWithExclusions(rec)) return false;
    return true;
  });
  const fallbackCleanPool =
    cleanPool.length > 0
      ? cleanPool
      : RECIPE_CATALOG.filter(
          (rec) =>
            recipeMatchesDiet(rec, preferences.diet) &&
            recipeMatchesDietaryTags(rec, preferences.dietaryTags) &&
            !recipeConflictsWithExclusions(rec)
        );

  const lookupCache = createPlannerLookupCache(inventory, offers, preferences, safeToday);
  const slotConfigById = new Map<string, MealSlotConfig>(
    (mealPlan.slotConfigs ?? preferences.mealSlots ?? DEFAULT_MEAL_SLOTS).map((s) => [s.id, s])
  );
  const remainingUses = buildInventoryUsesLedger(inventory);

  let replacedCount = 0;
  const updatedDayIndices = new Set<number>();

  const pickReplacementRecipe = (
    dayIdx: number,
    slot: PlannedMealSlot,
    daysSnapshot: MealPlanDay[],
    servings: number
  ): RecipeCard | null => {
    const slotCfg: MealSlotConfig = slotConfigById.get(slot.slotId) ?? {
      id: slot.slotId,
      label: slot.label,
      time: slot.time,
      slotType: slot.slotType,
      enabled: true,
      iconKey: slot.iconKey,
      workdayRule: 'quick',
      freeDayRule: 'normal',
      maxWorkdayMinutes: 15,
      maxFreeDayMinutes: 30,
    };
    const sameDayTitles = new Set(
      (daysSnapshot[dayIdx]?.slots ?? []).map((s) =>
        s.title.replace(/\s*\((?:Batch-Rest|Rest(?:e)?(?: von .*)?)\)\s*$/i, '').trim().toLowerCase()
      )
    );
    const adjTitles = new Set(
      [daysSnapshot[dayIdx - 1], daysSnapshot[dayIdx + 1]]
        .flatMap((d) => (d?.slots ?? []).map((s) => s.title.replace(/\s*\((?:Batch-Rest|Rest(?:e)?(?: von .*)?)\)\s*$/i, '').trim().toLowerCase()))
    );
    const sameDayBases = new Set(
      (daysSnapshot[dayIdx]?.slots ?? [])
        .filter((s) => s.id !== slot.id && s.slotType !== 'breakfast')
        .map((s) => getRecipeCatalogByTitle().get(s.title.trim().toLowerCase()))
        .filter((r): r is RecipeCard => Boolean(r))
        .map((r) => inferRecipeCoreBase(r))
    );

    const slotCandidates = fallbackCleanPool.filter((r) => recipeMatchesSlot(r, slotCfg));
    const candidates = slotCandidates.length > 0 ? slotCandidates : fallbackCleanPool;
    if (candidates.length === 0) return null;

    const ranked = candidates
      .map((rec) => {
        const analysis = analyzeRecipeIngredients(rec, inventory, offers, preferences, safeToday, {
          remainingUses,
          consumeLedger: false,
          lookupCache,
          targetServings: servings,
          cookDateIso: daysSnapshot[dayIdx]?.dateIso,
        });
        let score = analysis.usedFromPantry.length * 14 - analysis.estimatedExtraCostEur * 16;
        if (sameDayTitles.has(rec.title.trim().toLowerCase())) score -= 500;
        if (adjTitles.has(rec.title.trim().toLowerCase())) score -= 220;
        const base = inferRecipeCoreBase(rec);
        if (slot.slotType !== 'breakfast' && base !== 'gemischt' && sameDayBases.has(base)) score -= 180;
        if (rec.prepMinutes <= 20) score += 8;
        return { rec, score };
      })
      .sort((a, b) => b.score - a.score);

    return ranked[0]?.rec ?? null;
  };

  // Pass 1: replace conflicting primary (non-Batch-Rest) slots first
  const workingDays: MealPlanDay[] = mealPlan.days.map((d) => ({
    ...d,
    slots: d.slots ? [...d.slots] : undefined,
  }));

  for (let dIdx = 0; dIdx < workingDays.length; dIdx += 1) {
    const day = workingDays[dIdx];
    if (!day.slots || day.slots.length === 0) continue;
    const servings = Math.max(1, day.servings || preferences.servings || 1);
    for (let sIdx = 0; sIdx < day.slots.length; sIdx += 1) {
      const slot = day.slots[sIdx]!;
      const isBatch = Boolean(
        slot.isBatchLeftover || slot.storeHint === 'Vorrat (Batch-Rest)' || /\(Batch-Rest/i.test(slot.title)
      );
      if (isBatch) continue;
      if (!slotConflictsWithExclusions(slot)) continue;
      const replacement = pickReplacementRecipe(dIdx, slot, workingDays, servings);
      if (!replacement) continue;
      const analysis = analyzeRecipeIngredients(replacement, inventory, offers, preferences, safeToday, {
        remainingUses,
        consumeLedger: true,
        lookupCache,
        targetServings: servings,
        cookDateIso: day.dateIso,
      });
      day.slots[sIdx] = {
        ...slot,
        title: replacement.title,
        prepTime: replacement.prepTime,
        prepMinutes: replacement.prepMinutes,
        servings,
        estimatedCostEur: analysis.estimatedExtraCostEur,
        storeHint: analysis.bestStoreHint,
        isBatchLeftover: false,
        customIngredients: undefined,
        whyGoodForSlot:
          replacement.whyGoodHint ||
          `${slot.label}: automatisch ohne gemiedene Zutat neu geplant (${replacement.prepTime}).`,
        usedFromPantry: analysis.usedFromPantry,
        buyItems: analysis.buyItems,
        ingredientDetails: analysis.details,
        steps: replacement.steps,
        sourceTitle: replacement.sourceTitle,
        sourceUrl: replacement.sourceUrl,
        nutrients: replacement.nutrients,
        isQuickAdd: Boolean(replacement.isQuickSnack),
      };
      replacedCount += 1;
      updatedDayIndices.add(dIdx);
    }
  }

  // Pass 2: sync Batch-Rest slots to their updated cooked sources, then replace any remaining conflicting Batch-Rest slots
  const syncedAfterPrimary = syncBatchRestSlotsInDays(workingDays, { allowFallbackToPrevMain: true });
  for (let dIdx = 0; dIdx < syncedAfterPrimary.length; dIdx += 1) {
    const day = syncedAfterPrimary[dIdx];
    if (!day.slots || day.slots.length === 0) continue;
    const origDay = mealPlan.days[dIdx];
    for (let sIdx = 0; sIdx < day.slots.length; sIdx += 1) {
      const slot = day.slots[sIdx]!;
      if (origDay?.slots?.[sIdx]?.title !== slot.title) {
        updatedDayIndices.add(dIdx);
      }
      if (!slotConflictsWithExclusions(slot)) continue;
      const servings = Math.max(1, day.servings || preferences.servings || 1);
      const replacement = pickReplacementRecipe(dIdx, slot, syncedAfterPrimary, servings);
      if (!replacement) continue;
      const analysis = analyzeRecipeIngredients(replacement, inventory, offers, preferences, safeToday, {
        remainingUses,
        consumeLedger: true,
        lookupCache,
        targetServings: servings,
        cookDateIso: day.dateIso,
      });
      day.slots[sIdx] = {
        ...slot,
        title: replacement.title,
        prepTime: replacement.prepTime,
        prepMinutes: replacement.prepMinutes,
        servings,
        estimatedCostEur: analysis.estimatedExtraCostEur,
        storeHint: analysis.bestStoreHint,
        isBatchLeftover: false,
        customIngredients: undefined,
        whyGoodForSlot:
          replacement.whyGoodHint ||
          `${slot.label}: automatisch ohne gemiedene Zutat neu geplant (${replacement.prepTime}).`,
        usedFromPantry: analysis.usedFromPantry,
        buyItems: analysis.buyItems,
        ingredientDetails: analysis.details,
        steps: replacement.steps,
        sourceTitle: replacement.sourceTitle,
        sourceUrl: replacement.sourceUrl,
        nutrients: replacement.nutrients,
        isQuickAdd: Boolean(replacement.isQuickSnack),
      };
      replacedCount += 1;
      updatedDayIndices.add(dIdx);
    }
    if (updatedDayIndices.has(dIdx)) {
      syncedAfterPrimary[dIdx] = recomputeDayFromSlots({ ...day, slots: day.slots });
    }
  }

  if (updatedDayIndices.size === 0) {
    return { mealPlan, replacedCount: 0, updatedDayCount: 0 };
  }

  const refreshed = refreshMealPlanWithLiveData(
    {
      ...mealPlan,
      days: syncedAfterPrimary,
      pantrySnapshotSignature: computeInventorySignature(inventory),
    },
    { inventory, offers, preferences, todayIso: safeToday }
  );

  return {
    mealPlan: refreshed,
    replacedCount,
    updatedDayCount: updatedDayIndices.size,
  };
}

/**
 * Updates the custom ingredient sub-slot list on a planned meal slot and refreshes live
 * pantry matching & planned shopping list.
 */
export function updateSlotCustomIngredients(params: {
  mealPlan: MealPlan;
  dayIndex: number;
  slotEntryId: string;
  customIngredients: CustomDishIngredient[];
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  todayIso: string;
}): MealPlan {
  const { mealPlan, dayIndex, slotEntryId, customIngredients, inventory, offers, preferences, todayIso } = params;
  const cleanedIngs = customIngredients
    .map((ci) => ({
      name: (ci.name || '').trim(),
      ...(ci.amount?.trim() ? { amount: ci.amount.trim() } : {}),
    }))
    .filter((ci) => ci.name.length > 0);

  const nextDays = mealPlan.days.map((day, idx) => {
    if (idx !== dayIndex || !day.slots) return day;
    const nextSlots = day.slots.map((slot) => {
      if (slot.id !== slotEntryId) return slot;
      return {
        ...slot,
        customIngredients: cleanedIngs,
        ingredientDetails: cleanedIngs.map((ci) => ({
          name: ci.name,
          amount: ci.amount || 'nach Bedarf',
          status: 'fehlt' as const,
          necessary: true,
        })),
      };
    });
    return recomputeDayFromSlots({ ...day, slots: nextSlots });
  });

  return refreshMealPlanWithLiveData(
    {
      ...mealPlan,
      days: nextDays,
      pantrySnapshotSignature: computeInventorySignature(inventory),
    },
    { inventory, offers, preferences, todayIso }
  );
}

/**
 * Sets per-slot consumption status ('planned' | 'eaten' | 'skipped' | 'ate_other')
 * and recalculates upcoming shopping needs & pantry reservations immediately.
 */
export function setSlotConsumptionStatus(params: {
  mealPlan: MealPlan;
  dayIndex: number;
  slotEntryId: string;
  status: SlotConsumptionStatus;
  actualEatenTitle?: string;
  pantryDeducted?: boolean;
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  todayIso: string;
}): MealPlan {
  const {
    mealPlan,
    dayIndex,
    slotEntryId,
    status,
    actualEatenTitle,
    pantryDeducted,
    inventory,
    offers,
    preferences,
    todayIso,
  } = params;

  const nextDays = mealPlan.days.map((day, idx) => {
    if (idx !== dayIndex || !day.slots) return day;
    const nextSlots = day.slots.map((slot) => {
      if (slot.id !== slotEntryId) return slot;
      return {
        ...slot,
        consumptionStatus: status,
        ...(status === 'ate_other' && actualEatenTitle?.trim()
          ? { actualEatenTitle: actualEatenTitle.trim() }
          : status !== 'ate_other'
            ? { actualEatenTitle: undefined }
            : {}),
        ...(typeof pantryDeducted === 'boolean' ? { pantryDeducted } : {}),
      };
    });
    return recomputeDayFromSlots({ ...day, slots: nextSlots });
  });

  return refreshMealPlanWithLiveData(
    {
      ...mealPlan,
      days: nextDays,
      pantrySnapshotSignature: computeInventorySignature(inventory),
    },
    { inventory, offers, preferences, todayIso }
  );
}

/**
 * Swaps or moves a planned meal slot across days (e.g. swapping today's Spinatlasagne
 * with tomorrow's Tiefkühlpizza, or moving a dish down to the next day).
 */
export function swapOrMoveMealSlots(params: {
  mealPlan: MealPlan;
  sourceDayIndex: number;
  sourceSlotId: string;
  targetDayIndex: number;
  targetSlotId?: string;
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  todayIso: string;
}): MealPlan {
  const {
    mealPlan,
    sourceDayIndex,
    sourceSlotId,
    targetDayIndex,
    targetSlotId,
    inventory,
    offers,
    preferences,
    todayIso,
  } = params;
  const daysCopy = mealPlan.days.map((d) => ({
    ...d,
    slots: d.slots ? d.slots.map((s) => ({ ...s })) : [],
  }));
  const srcDay = daysCopy[sourceDayIndex];
  const dstDay = daysCopy[targetDayIndex];
  if (!srcDay || !dstDay) return mealPlan;
  const srcIdx = srcDay.slots.findIndex((s) => s.id === sourceSlotId);
  if (srcIdx < 0) return mealPlan;
  const srcSlot = srcDay.slots[srcIdx]!;

  // If moving/swapping within the same day between two distinct slots
  if (sourceDayIndex === targetDayIndex) {
    if (!targetSlotId || targetSlotId === sourceSlotId) return mealPlan;
    const dstIdx = dstDay.slots.findIndex((s) => s.id === targetSlotId);
    if (dstIdx < 0) return mealPlan;
    const dstSlot = dstDay.slots[dstIdx]!;
    srcDay.slots[srcIdx] = {
      ...dstSlot,
      id: srcSlot.id,
      slotId: srcSlot.slotId,
      slotType: srcSlot.slotType,
      label: srcSlot.label,
      time: srcSlot.time,
    };
    dstDay.slots[dstIdx] = {
      ...srcSlot,
      id: dstSlot.id,
      slotId: dstSlot.slotId,
      slotType: dstSlot.slotType,
      label: dstSlot.label,
      time: dstSlot.time,
    };
    const nextDays = daysCopy.map((d, idx) =>
      idx === sourceDayIndex ? recomputeDayFromSlots(d) : d
    );
    return refreshMealPlanWithLiveData(
      { ...mealPlan, days: nextDays, pantrySnapshotSignature: computeInventorySignature(inventory) },
      { inventory, offers, preferences, todayIso }
    );
  }

  // Cross-day: find explicit target slot OR matching slotId / slotType on target day to swap with
  let dstIdx = targetSlotId
    ? dstDay.slots.findIndex((s) => s.id === targetSlotId)
    : dstDay.slots.findIndex((s) => s.slotId === srcSlot.slotId);
  if (dstIdx < 0 && !targetSlotId) {
    dstIdx = dstDay.slots.findIndex((s) => s.slotType === srcSlot.slotType);
  }

  if (dstIdx >= 0) {
    const dstSlot = dstDay.slots[dstIdx]!;
    srcDay.slots[srcIdx] = {
      ...dstSlot,
      id: `swap-${srcDay.dateIso}-${srcSlot.slotId}-${Math.random().toString(36).slice(2, 5)}`,
      slotId: srcSlot.slotId,
      slotType: srcSlot.slotType,
      label: srcSlot.label,
      time: srcSlot.time,
    };
    dstDay.slots[dstIdx] = {
      ...srcSlot,
      id: `swap-${dstDay.dateIso}-${dstSlot.slotId}-${Math.random().toString(36).slice(2, 5)}`,
      slotId: dstSlot.slotId,
      slotType: dstSlot.slotType,
      label: dstSlot.label,
      time: dstSlot.time,
    };
  } else {
    // Move slot into target day when target day has no matching slot
    srcDay.slots.splice(srcIdx, 1);
    dstDay.slots.push({
      ...srcSlot,
      id: `move-${dstDay.dateIso}-${srcSlot.slotId}-${Math.random().toString(36).slice(2, 5)}`,
    });
  }

  const nextDays = daysCopy.map((d, idx) =>
    idx === sourceDayIndex || idx === targetDayIndex ? recomputeDayFromSlots(d) : d
  );

  return refreshMealPlanWithLiveData(
    {
      ...mealPlan,
      days: nextDays,
      pantrySnapshotSignature: computeInventorySignature(inventory),
    },
    { inventory, offers, preferences, todayIso }
  );
}

/**
 * Generates a 1-to-4 week (7-28 days) meal plan automatically from the user's personal
 * favorite dishes list ('Meine Gerichte'), preferring quick/frozen dishes on workdays and
 * avoiding back-to-back repeats while resolving each dish's ingredient sub-slots.
 */
export function generatePlanFromFavoriteDishes(params: {
  favoriteDishes: FavoriteDishEntry[];
  daysCount: number;
  startDateIso: string;
  slotConfigs?: MealSlotConfig[];
  calendarDays?: CalendarDayEntry[];
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  todayIso: string;
}): MealPlan {
  const {
    favoriteDishes,
    daysCount,
    startDateIso,
    slotConfigs,
    calendarDays = [],
    inventory,
    offers,
    preferences,
    todayIso,
  } = params;
  const safeCount = Math.max(1, Math.min(28, Math.round(daysCount || 7)));
  const safeStart = normalizeIsoDate(startDateIso, todayIso);
  const enabledSlots = (
    slotConfigs && slotConfigs.length > 0
      ? slotConfigs
      : preferences.mealSlots && preferences.mealSlots.length > 0
        ? preferences.mealSlots
        : DEFAULT_MEAL_SLOTS
  ).filter((s) => s.enabled);
  const mainSlotCfg =
    enabledSlots.find((s) => s.slotType === 'dinner') ??
    enabledSlots.find((s) => s.slotType === 'lunch') ??
    enabledSlots[0] ??
    DEFAULT_MEAL_SLOTS[0];
  const validFavorites = favoriteDishes.filter((d) => d.title && d.title.trim().length > 0);
  if (validFavorites.length === 0) {
    return generateGuidedMealPlan({
      startDateIso: safeStart,
      planDaysCount: safeCount,
      planBudgetEur: Math.max(25, Math.round((safeCount * 6.5) / 5) * 5),
      slotConfigs: enabledSlots,
      calendarDays,
      inventory,
      offers,
      preferences,
      excludedRules: [],
      cookedComponents: [],
      todayIso,
    });
  }

  const calByDate = new Map(calendarDays.map((c) => [c.dateIso, c]));
  const workSchedule = preferences.workSchedule ?? DEFAULT_WORK_SCHEDULE;
  const defaultServings = Math.max(1, Math.round(preferences.servings || 1));

  const usageCount = new Map<string, number>();
  let lastPickedId: string | null = null;
  const days: MealPlanDay[] = [];

  for (let i = 0; i < safeCount; i += 1) {
    const dateIso = addDaysIso(safeStart, i);
    const dt = new Date(`${dateIso}T12:00:00Z`);
    const dayName = GERMAN_WEEKDAYS[dt.getUTCDay()] || 'Tag';
    const cal = calByDate.get(dateIso);
    const scheduleType = resolveDayScheduleType(dateIso, workSchedule, cal?.dayScheduleType);
    const dayServings =
      workSchedule.dateServings?.[dateIso] ??
      (cal && cal.servings > 0 ? cal.servings : defaultServings);

    const awayMode =
      workSchedule.dateAwayModes?.[dateIso] ??
      (cal?.dayMode === 'eating_out'
        ? 'eating_out'
        : cal?.skipStorageConsumption || cal?.dayMode === 'away'
          ? 'away'
          : null);

    if (awayMode) {
      days.push({
        day: dayName,
        dateIso,
        scheduleType,
        servings: dayServings,
        mealTitle: awayMode === 'eating_out' ? 'Auswärts essen' : 'Kein Kochen / Abwesend',
        prepTime: '—',
        estimatedCostEur: 0,
        storeHint: 'Kein Einkauf',
        usedFromPantry: [],
        buyItems: [],
        slots: [],
        note: awayMode === 'eating_out' ? 'Auswärts geplant' : 'Tag ohne eigenes Kochen',
      });
      continue;
    }

    const isBusyWorkday = scheduleType === 'workday' || scheduleType === 'shift_busy';
    const ranked = [...validFavorites].sort((a, b) => {
      const aWasLast = validFavorites.length > 1 && a.id === lastPickedId ? 1 : 0;
      const bWasLast = validFavorites.length > 1 && b.id === lastPickedId ? 1 : 0;
      if (aWasLast !== bWasLast) return aWasLast - bWasLast;

      const aCount = usageCount.get(a.id) ?? 0;
      const bCount = usageCount.get(b.id) ?? 0;
      if (aCount !== bCount) return aCount - bCount;

      if (isBusyWorkday) {
        const aQuick = a.isQuickOrFrozen ? 1 : 0;
        const bQuick = b.isQuickOrFrozen ? 1 : 0;
        if (aQuick !== bQuick) return bQuick - aQuick;
      } else {
        const aElab = a.isQuickOrFrozen ? 0 : 1;
        const bElab = b.isQuickOrFrozen ? 0 : 1;
        if (aElab !== bElab) return bElab - aElab;
      }
      return 0;
    });

    const chosen = ranked[0]!;
    lastPickedId = chosen.id;
    usageCount.set(chosen.id, (usageCount.get(chosen.id) ?? 0) + 1);

    const targetSlotCfg =
      (chosen.preferredSlotType
        ? enabledSlots.find((s) => s.slotType === chosen.preferredSlotType)
        : undefined) ?? mainSlotCfg;

    const builtSlot = createQuickMealSlot({
      customTitle: chosen.title,
      customIngredients: chosen.ingredients,
      prepMinutes: chosen.prepMinutes ?? (chosen.isQuickOrFrozen ? 12 : 30),
      slotConfig: targetSlotCfg,
      scheduleType,
      inventory,
      offers,
      preferences,
      todayIso,
      servings: dayServings,
    });
    builtSlot.id = `fav-${dateIso}-${targetSlotCfg.id}-${i}`;

    days.push(
      recomputeDayFromSlots({
        day: dayName,
        dateIso,
        scheduleType,
        servings: dayServings,
        mealTitle: builtSlot.title,
        prepTime: builtSlot.prepTime,
        estimatedCostEur: builtSlot.estimatedCostEur,
        storeHint: builtSlot.storeHint,
        usedFromPantry: builtSlot.usedFromPantry,
        buyItems: builtSlot.buyItems,
        slots: [builtSlot],
      })
    );
  }

  const basePlan: MealPlan = {
    weekKey: safeStart,
    planDaysCount: safeCount,
    planBudgetEur: Math.max(25, Math.round((safeCount * 6.5) / 5) * 5),
    slotConfigs: enabledSlots,
    weekSummary: `Wunschplan aus deinen ${validFavorites.length} Lieblingsgerichten für ${safeCount} Tage (${Math.ceil(safeCount / 7)} ${safeCount <= 7 ? 'Woche' : 'Wochen'}).`,
    detourRecommendation: '',
    estimatedTotalEur: 0,
    days,
    plannedShoppingList: [],
    pantrySnapshotSignature: computeInventorySignature(inventory),
    reviewStatus: 'draft',
  };

  return refreshMealPlanWithLiveData(basePlan, {
    inventory,
    offers,
    preferences,
    todayIso,
  });
}

