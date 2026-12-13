import { inferStapleGroup, PLAN_SCENARIO_META } from './catalogs';
import { diffDaysIso, storeMatches } from './domain';
import {
  addDaysIso,
  buildDefaultStorePlaces,
  computeInventorySignature,
  DAY_SCHEDULE_LABELS,
  DEFAULT_MEAL_SLOTS,
  DEFAULT_WORK_SCHEDULE,
  evaluateCheapOffer,
  isOfferStale,
  resolveDayScheduleType,
} from './plannerLogic';
import { QUICK_SNACK_PRESETS, RECIPE_CATALOG, type QuickSnackPreset } from './seedData';
import {
  buildRecipeSearchFallbackUrl,
  findMatchingExclusions,
  isExclusionActiveOn,
} from './tasteLearning';
import type {
  CalendarDayEntry,
  CookedComponent,
  DailyNutrientSummary,
  DayScheduleType,
  ExcludedRule,
  InventoryItem,
  MealIngredientDetail,
  MealPlan,
  MealPlanDay,
  MealSlotConfig,
  MealSlotIconKey,
  MealSlotType,
  NutritionFocus,
  OccasionPreferenceRule,
  PlanConstraintReport,
  PlannedMealSlot,
  PlanScenarioKey,
  PlanStapleAdvisory,
  RecipeCard,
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
    target: /frischkäse|ricotta|mascarpone/i,
    substitutes: ['quark', 'speisequark', 'schmand', 'joghurt', 'hafermilch'],
    note: 'Cremige Basis aus dem Vorrat statt Frischkäse',
  },
  {
    target: /quark|speisequark|joghurt/i,
    substitutes: ['frischkäse', 'schmand'],
    note: 'Frischkäse/Schmand als Dip-Basis nutzbar',
  },
  {
    target: /frühlingszwiebel|lauch/i,
    substitutes: ['zwiebeln', 'zwiebel', 'knoblauch'],
    note: 'Normale Zwiebel fein würfeln',
  },
  {
    target: /zwiebel/i,
    substitutes: ['frühlingszwiebel', 'knoblauch'],
    note: 'Knoblauch oder Frühlingszwiebel bringt Würze',
  },
  {
    target: /kokosmilch/i,
    substitutes: ['hafermilch', 'oatly', 'frischkäse'],
    note: 'Haferdrink + 1 TL Erdnussbutter/Öl ersetzt die Cremigkeit',
  },
  {
    target: /passierte tomaten|passata|dosentomaten/i,
    substitutes: ['tomatenmark', 'tomatensauce'],
    note: '2–3 EL Tomatenmark mit heißem Wasser verrühren',
  },
  {
    target: /jasminreis|basmati|reis/i,
    substitutes: ['spaghetti', 'nudeln', 'penne', 'kartoffel'],
    note: 'Sättigungsbeilage aus Vorrat tauschbar',
  },
  {
    target: /spaghetti|pasta|penne|udon/i,
    substitutes: ['jasminreis', 'reis', 'spaghetti', 'nudeln'],
    note: 'Vorhandene Pasta oder Reis nutzen',
  },
  {
    target: /parmesan|gouda|käse|pecorino|feta/i,
    substitutes: ['parmesan', 'gouda', 'mozzarella', 'feta', 'frischkäse', 'erdnussbutter'],
    note: 'Vorhandenen Käse oder würzige Alternative verwenden',
  },
  {
    target: /gourmetschinken|kochschinken|rohschinken|bacon|schinken|speck|prosciutto/i,
    substitutes: ['gourmetschinken', 'kochschinken', 'prosciutto', 'schinken', 'bacon', 'räuchertofu', 'tofu'],
    note: 'Vorhandenen Schinken oder krossen Räuchertofu nutzen',
  },
  {
    target: /romana|salatherz|römersalat|rucola|feldsalat|eisberg/i,
    substitutes: ['romana', 'salatherz', 'babyspinat', 'rucola', 'feldsalat', 'pak choi'],
    note: 'Frisches Blattgemüse aus dem Vorrat nutzen',
  },
  {
    target: /champignon|pilz/i,
    substitutes: ['champignon', 'shiitake', 'zucchini', 'paprika'],
    note: 'Vorhandene Pilze oder Pfannengemüse nutzen',
  },
  {
    target: /\bmilch\b|vollmilch|hafermilch|haferdrink/i,
    substitutes: ['hafermilch', 'oatly', 'haferdrink', 'vollmilch', 'fettarme milch', 'sojamilch'],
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
  [/hafermilch|haferdrink/i, ['hafermilch', 'haferdrink', 'oatly']],
  [/vollmilch|fettarme\s*milch|h-milch|laktosefreie\s*milch/i, ['vollmilch', 'fettarme milch', 'h-milch', 'laktosefreie milch', 'milch']],
  [/\bpasta\b|\bspaghetti\b|\bpenne\b|\bnudeln?\b/i, ['pasta', 'spaghetti', 'penne', 'fusilli', 'tagliatelle']],
  [/passierte\s+tomaten|passata/i, ['passierte tomaten', 'passata']],
  [/speisequark|quark|skyr/i, ['speisequark', 'quark', 'skyr']],
  [/\bavocado\b/i, ['avocado', 'hass-avocado', 'avocados']],
  [/romana|salatherz|römersalat/i, ['romana', 'salatherz', 'romana-salatherz', 'römersalat']],
  [/champignon|pilz/i, ['champignon', 'champignons', 'braune champignons', 'pilze', 'shiitake']],
  [/gourmetschinken|kochschinken|rohschinken|prosciutto|schinken/i, ['gourmetschinken', 'kochschinken', 'rohschinken', 'prosciutto', 'schinken', 'serrano']],
  [/parmesan|grana\s*padano|pecorino/i, ['parmesan', 'grana padano', 'pecorino', 'hartkäse']],
  [/mozzarella|burrata/i, ['mozzarella', 'burrata']],
  [/feta|hirtenkäse|schafskäse/i, ['feta', 'hirtenkäse', 'schafskäse']],
  [/gouda|bergkäse|emmentaler|cheddar|schnittkäse/i, ['gouda', 'bergkäse', 'emmentaler', 'cheddar', 'schnittkäse']],
  [/babyspinat|spinat/i, ['babyspinat', 'spinat']],
  [/bauernbrot|sauerteig|toast|ciabatta|baguette/i, ['bauernbrot', 'sauerteig', 'toast', 'ciabatta', 'baguette', 'vollkorntoast']],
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
  [/deo|deodorant/i, ['deo', 'deodorant', 'anti-transpirant']],
];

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

export function matchesWithSynonyms(targetName: string, candidateText: string): boolean {
  const ingLow = targetName
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .trim();
  const candLow = candidateText.toLowerCase();
  if (!ingLow || !candLow) return false;

  // Prevent dairy milk from accidentally matching coconut milk
  if (/\bmilch\b|vollmilch|fettarme milch|h-milch/i.test(ingLow) && !/kokos/i.test(ingLow) && /kokosmilch/i.test(candLow)) {
    return false;
  }

  const tokens = ingLow
    .split(/[\s,/+-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);
  if (
    candLow.includes(ingLow) ||
    ingLow.includes(candLow) ||
    tokens.some((tok) => candLow.includes(tok))
  ) {
    return true;
  }
  for (const [rx, variants] of INGREDIENT_SYNONYM_GROUPS) {
    if (rx.test(ingLow) && variants.some((v) => candLow.includes(v))) {
      return true;
    }
  }
  return false;
}

export function rankOfferCandidatesForIngredient(
  ingredientName: string,
  offers: WeeklyOffer[],
  storePlaces: Record<string, StorePlaceMeta> | undefined,
  selectedStores: string[],
  todayIso: string,
  staleAfterDays = 7
): OfferRankResult | null {
  const ingLow = ingredientName
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .trim();
  const tokens = ingLow
    .split(/[\s,/+-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);
  if (tokens.length === 0) return null;

  const candidates: OfferRankResult[] = [];
  for (const offer of offers) {
    if (offer.offerCategory !== 'Kochen' && offer.offerCategory !== 'Snacks & Getränke') continue;
    if (selectedStores.length > 0 && !selectedStores.some((s) => storeMatches(offer.store, s))) {
      continue;
    }
    if (!matchesWithSynonyms(ingredientName, offer.product)) continue;

    const place = getStorePlaceMeta(offer.store, storePlaces);
    const staleOffer = isOfferStale(offer, todayIso, staleAfterDays);
    const discountPct =
      offer.originalPrice && offer.originalPrice > offer.price
        ? Math.round(((offer.originalPrice - offer.price) / offer.originalPrice) * 100)
        : 0;

    let score = 20;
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

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score || a.offer.price - b.offer.price);
  return candidates[0];
}

function inventoryUrgencyWeight(item: InventoryItem, todayIso?: string): number {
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
  /(salz|pfeffer|sojasauce|chiliöl|sesamöl|essig|balsamico|gewürz|senf|ketchup|paste|currypaste|misopaste|parmesan|grana padano|pecorino|honig|brühe|sriracha|olivenöl|speiseöl|paprikapulver|zimt)/i;

const BULK_DRY_RE =
  /(reis|spaghetti|pasta|nudeln|penne|haferflocken|mehl|linsen|kartoffel|kichererbsen|couscous|bulgur)/i;

function estimateItemRecipeUses(item: InventoryItem): number {
  const qty = Math.max(0, item.quantity);
  if (qty <= 0) return 0;
  const combined = `${item.name} ${item.amount || ''}`.toLowerCase();
  if (CONDIMENT_OR_LONG_PANTRY_RE.test(combined)) {
    return Math.max(5, Math.ceil(qty * 6));
  }
  const gramMatch = (item.amount || '').match(/(\d+(?:[.,]\d+)?)\s*(kg|g|l|ml)/i);
  if (gramMatch) {
    const rawNum = Number.parseFloat(gramMatch[1].replace(',', '.'));
    const unit = gramMatch[2].toLowerCase();
    const baseGrams = unit === 'kg' || unit === 'l' ? rawNum * 1000 : rawNum;
    if (BULK_DRY_RE.test(combined)) {
      return Math.max(2, Math.round((baseGrams / 160) * qty));
    }
    if (baseGrams >= 380) {
      return Math.max(2, Math.round(qty * 2));
    }
  }
  const stkMatch = (item.amount || '').match(/(\d+)\s*(?:stk|stück|eier|scheiben)/i);
  if (stkMatch) {
    const pcs = Number.parseInt(stkMatch[1], 10);
    if (/eier|\bei\b/i.test(combined)) {
      return Math.max(1, Math.floor((pcs * qty) / 2));
    }
    if (qty === 1 && pcs >= 2 && pcs <= 6) {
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

function findPantryItemMatch(
  ingredientName: string,
  inventory: InventoryItem[],
  todayIso?: string,
  remainingUses?: Map<string, number>,
  cache?: PlannerLookupCache
): InventoryItem | undefined {
  if (cache) {
    const key = ingredientName.trim().toLowerCase();
    let ordered = cache.pantryMatchCache.get(key);
    if (!ordered) {
      ordered = [];
      for (const entry of cache.sortedActiveInventory) {
        if (matchesWithSynonyms(ingredientName, entry.item.name)) {
          ordered.push(entry.item);
        }
      }
      cache.pantryMatchCache.set(key, ordered);
    }
    if (!remainingUses) return ordered[0];
    return ordered.find((item) => (remainingUses.get(item.id) ?? 0) > 0);
  }
  const matches = inventory.filter((item) => {
    if (item.quantity <= 0) return false;
    if (remainingUses && (remainingUses.get(item.id) ?? 0) <= 0) return false;
    return matchesWithSynonyms(ingredientName, item.name);
  });
  if (matches.length === 0) return undefined;
  matches.sort((a, b) => inventoryUrgencyWeight(b, todayIso) - inventoryUrgencyWeight(a, todayIso));
  return matches[0];
}

interface PlannerLookupCache {
  sortedActiveInventory: Array<{ item: InventoryItem; lowerName: string }>;
  eligibleOffers: WeeklyOffer[];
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
    sortedActiveInventory: weighted.map(({ item, lowerName }) => ({ item, lowerName })),
    eligibleOffers,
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

  const staleAfterDays = preferences.offersStaleAfterDays ?? 7;
  const activeRules = stapleRules.filter((r) => r.enabled);
  const advisories: PlanStapleAdvisory[] = [];

  for (const rule of activeRules) {
    const group = inferStapleGroup(rule.name, rule.category, rule.group);
    const buyStrategy = rule.buyStrategy ?? (strictCheapOffersOnly ? 'only_offer' : 'always_when_low');
    const matchingInv = inventory.filter((item) => {
      if (item.quantity <= 0) return false;
      if (matchesWithSynonyms(rule.name, item.name)) return true;
      if (rule.preferredVariant && matchesPreferredVariant(rule.preferredVariant, item.name)) return true;
      return false;
    });
    const currentQuantity = matchingInv.reduce((sum, item) => sum + item.quantity, 0);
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

    const matchingOffers = offers.filter((offer) => {
      if (group === 'kueche') {
        if (offer.offerCategory !== 'Kochen' && offer.offerCategory !== 'Snacks & Getränke') {
          return false;
        }
      } else if (offer.offerCategory === 'Technik, Freizeit & Sonstiges' && group !== 'sonstiges') {
        return false;
      }
      const allowedBySelected =
        preferences.selectedStores.length === 0 ||
        preferences.selectedStores.some((s) => storeMatches(offer.store, s));
      const allowedByRuleStore = Boolean(
        rule.preferredStore && storeMatches(offer.store, rule.preferredStore)
      );
      if (!allowedBySelected && !allowedByRuleStore) {
        return false;
      }
      if (matchesWithSynonyms(rule.name, offer.product)) return true;
      if (rule.preferredVariant && matchesPreferredVariant(rule.preferredVariant, offer.product)) return true;
      return false;
    });

    const rankedCandidates = matchingOffers
      .map((offer) => {
        const place = getStorePlaceMeta(offer.store, preferences.storePlaces);
        const evalRes = evaluateCheapOffer(
          offer,
          todayIso,
          preferences.stockUpStrategy,
          staleAfterDays
        );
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

function findPantrySubstitution(
  ingredientName: string,
  inventory: InventoryItem[],
  todayIso?: string,
  remainingUses?: Map<string, number>,
  cache?: PlannerLookupCache
): { item: InventoryItem; note: string } | null {
  if (cache) {
    const key = ingredientName.trim().toLowerCase();
    let ordered = cache.pantrySubCache.get(key);
    if (!ordered) {
      ordered = [];
      for (const rule of SUBSTITUTION_RULES) {
        if (!rule.target.test(ingredientName)) continue;
        for (const sub of rule.substitutes) {
          for (const entry of cache.sortedActiveInventory) {
            if (entry.lowerName.includes(sub)) {
              ordered.push({ item: entry.item, note: rule.note });
            }
          }
          if (ordered.length > 0) break;
        }
        if (ordered.length > 0) break;
      }
      cache.pantrySubCache.set(key, ordered);
    }
    if (!remainingUses) return ordered[0] ?? null;
    return ordered.find((cand) => (remainingUses.get(cand.item.id) ?? 0) > 0) ?? null;
  }
  for (const rule of SUBSTITUTION_RULES) {
    if (!rule.target.test(ingredientName)) continue;
    for (const sub of rule.substitutes) {
      const candidates = inventory.filter(
        (i) =>
          i.quantity > 0 &&
          (!remainingUses || (remainingUses.get(i.id) ?? 0) > 0) &&
          i.name.toLowerCase().includes(sub)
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
  /^(salz|pfeffer|salz\s*&\s*pfeffer|wasser|speiseöl|pflanzenöl|essig|brühe|gemüsebrühe|zucker|muskat)$/i;

export function recipeMatchesOccasion(recipe: RecipeCard, occasion: string): boolean {
  const occ = occasion.trim().toLowerCase();
  if (!occ) return false;
  if (recipe.occasionTags?.some((t) => t.toLowerCase().includes(occ) || occ.includes(t.toLowerCase()))) {
    return true;
  }
  const haystack = [
    recipe.title,
    recipe.summary,
    ...(recipe.cookingStyles ?? []),
    ...recipe.ingredients.map((i) => i.name),
  ]
    .join(' ')
    .toLowerCase();

  if (occ.includes('nudel') || occ.includes('pasta')) {
    return /(spaghetti|pasta|penne|fusilli|tagliatelle|udon|reisnudeln|nudel)/i.test(haystack);
  }
  if (occ.includes('kaffee') || occ.includes('porridge')) {
    return /(porridge|hafer|müsli|kaffee|frühstück)/i.test(haystack);
  }
  if (occ.includes('salat') || occ.includes('bowl')) {
    return /(salat|bowl|romana|rucola|feldsalat)/i.test(haystack);
  }
  if (occ.includes('frühstück') || occ.includes('rührei')) {
    return (
      recipe.mealTypes?.includes('breakfast') ||
      /(rührei|omelette|frühstück|eier|toast|porridge)/i.test(haystack)
    );
  }
  if (occ.includes('pfanne')) {
    return /(pfanne|wok|stir-fry|gebraten|one-pot)/i.test(haystack);
  }
  if (occ.includes('überback') || occ.includes('ofen')) {
    return /(ofen|auflauf|überbacken|blech|baked)/i.test(haystack);
  }
  if (occ.includes('brot') || occ.includes('toast')) {
    return /(toast|brot|ciabatta|baguette|wrap|sandwich)/i.test(haystack);
  }
  if (occ.includes('suppe') || occ.includes('eintopf')) {
    return /(suppe|eintopf|ramen|curry|dal)/i.test(haystack);
  }
  if (occ.includes('gäste') || occ.includes('wochenende')) {
    return Boolean(recipe.isGuestFriendly || recipe.servings >= 3);
  }
  if (occ.includes('abend') || occ.includes('snack')) {
    return recipe.mealTypes?.includes('dinner') || recipe.mealTypes?.includes('snack') || false;
  }
  return haystack.includes(occ);
}

export interface AnalyzeRecipeOptions {
  remainingUses?: Map<string, number>;
  consumeLedger?: boolean;
  lookupCache?: PlannerLookupCache;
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
} {
  const details: MealIngredientDetail[] = [];
  const usedFromPantry: string[] = [];
  const buyItems: string[] = [];
  const matchedOffers: OfferRankResult[] = [];
  const appliedOccasionRules: string[] = [];
  const storeScores = new Map<string, number>();

  const remainingUses = options?.remainingUses;
  const consumeLedger = Boolean(options?.consumeLedger && remainingUses);
  const lookupCache = options?.lookupCache;

  let extraCost = 0;

  for (const ing of recipe.ingredients) {
    const isOptional = ing.status === 'optional_weggelassen';
    const pantryHit = findPantryItemMatch(ing.name, inventory, todayIso, remainingUses, lookupCache);
    if (pantryHit) {
      if (consumeLedger && remainingUses) {
        remainingUses.set(pantryHit.id, Math.max(0, (remainingUses.get(pantryHit.id) ?? 1) - 1));
      }
      details.push({
        name: ing.name,
        amount: ing.amount,
        status: 'vorrat',
        necessary: !isOptional,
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
        amount: ing.amount,
        status: 'vorrat',
        necessary: !isOptional,
      });
      usedFromPantry.push(`${ing.name} (Küchenbasis)`);
      continue;
    }

    const sub = findPantrySubstitution(ing.name, inventory, todayIso, remainingUses, lookupCache);
    if (sub) {
      if (consumeLedger && remainingUses) {
        remainingUses.set(sub.item.id, Math.max(0, (remainingUses.get(sub.item.id) ?? 1) - 1));
      }
      details.push({
        name: ing.name,
        amount: ing.amount,
        status: 'ersetzt',
        necessary: !isOptional,
        substituteWith: sub.item.name,
        substituteNote: sub.note,
      });
      usedFromPantry.push(`${sub.item.name} (statt ${ing.name})`);
      continue;
    }

    if (isOptional) {
      details.push({
        name: ing.name,
        amount: ing.amount,
        status: 'optional',
        necessary: false,
      });
      continue;
    }

    let rankedOffer: OfferRankResult | null;
    if (lookupCache) {
      const offerKey = ing.name.trim().toLowerCase();
      if (lookupCache.offerRankCache.has(offerKey)) {
        rankedOffer = lookupCache.offerRankCache.get(offerKey) ?? null;
      } else {
        rankedOffer = rankOfferCandidatesForIngredient(
          ing.name,
          lookupCache.eligibleOffers,
          preferences.storePlaces,
          preferences.selectedStores,
          todayIso,
          preferences.offersStaleAfterDays ?? 7
        );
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

    if (rankedOffer) {
      matchedOffers.push(rankedOffer);
      extraCost += rankedOffer.offer.price;
      storeScores.set(
        rankedOffer.offer.store,
        (storeScores.get(rankedOffer.offer.store) ?? 0) + rankedOffer.score
      );
      details.push({
        name: ing.name,
        amount: ing.amount,
        status: 'fehlt',
        necessary: true,
        offerMatch: {
          store: rankedOffer.offer.store,
          product: rankedOffer.offer.product,
          price: rankedOffer.offer.price,
          isFavoriteStore: rankedOffer.isFavoriteStore,
          distanceKm: rankedOffer.distanceKm,
          distanceIsStale: rankedOffer.distanceIsStale,
          isStaleOffer: rankedOffer.isStaleOffer,
        },
      });
    } else {
      extraCost += 1.25;
      details.push({
        name: ing.name,
        amount: ing.amount,
        status: 'fehlt',
        necessary: true,
      });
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
  if (buyItems.length > 0) {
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
    estimatedExtraCostEur: Math.round((buyItems.length === 0 ? 0 : Math.max(0.45, extraCost)) * 100) / 100,
    bestStoreHint,
    matchedOffers,
    appliedOccasionRules: Array.from(new Set(appliedOccasionRules)),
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

function buildDynamicPantryRescueCandidates(
  inventory: InventoryItem[],
  preferences: UserPreferences,
  equipment: Record<string, boolean> | undefined,
  hardRules: ExcludedRule[],
  dislikeTerms: string[],
  todayIso: string
): RecipeCard[] {
  const foodItems = inventory
    .filter(
      (i) =>
        i.quantity > 0 &&
        i.category !== 'Haushalt & Drogerie' &&
        i.category !== 'Küche & Non-Food'
    )
    .filter((i) => {
      if (findMatchingExclusions([i.name], hardRules, todayIso).length > 0) return false;
      if (dislikeTerms.some((t) => i.name.toLowerCase().includes(t))) return false;
      return true;
    })
    .sort((a, b) => inventoryUrgencyWeight(b, todayIso) - inventoryUrgencyWeight(a, todayIso));

  const urgentOrFresh = foodItems.filter(
    (i) =>
      i.status === 'Kritisch (1-2 Tage)' ||
      i.status === 'Bald (diese Woche)' ||
      (i.stock?.openUnits?.length ?? 0) > 0 ||
      i.category === 'Frisch & Gemüse' ||
      i.category === 'Kühlung (Milch/Fleisch/Tofu)'
  );
  if (urgentOrFresh.length < 2) return [];

  const veggies = urgentOrFresh.filter(
    (i) =>
      i.category === 'Frisch & Gemüse' ||
      /(salat|romana|avocado|champignon|pilz|spinat|pak choi|paprika|zucchini|tomate|brokkoli|gurke|karotte)/i.test(
        i.name
      )
  );
  const proteins = urgentOrFresh.filter((i) =>
    /(schinken|prosciutto|bacon|tofu|ei|eier|käse|parmesan|mozzarella|feta|gouda|quark|thunfisch|lachs|hähnchen|linsen|kichererbsen)/i.test(
      i.name
    )
  );
  const carbs = foodItems.filter((i) =>
    /(pasta|spaghetti|nudeln|penne|reis|kartoffel|brot|toast|ciabatta|haferflocken|gnocchi|wrap)/i.test(
      i.name
    )
  );

  const synthetic: RecipeCard[] = [];

  const canSkillet =
    equipment?.['Bratpfanne'] !== false ||
    equipment?.['Wok'] !== false ||
    equipment?.['Beschichtete Pfanne'] !== false;

  if (canSkillet && veggies.length >= 1) {
    const pickedVeggies = veggies.slice(0, 3);
    const pickedProt = proteins.slice(0, 1);
    const coreNames = [...pickedVeggies, ...pickedProt].map((x) => x.name);
    const isVegan = !pickedProt.some((p) =>
      /(schinken|prosciutto|bacon|ei|eier|käse|parmesan|mozzarella|feta|gouda|quark|thunfisch|lachs|hähnchen)/i.test(
        p.name
      )
    );
    const isVegetarian = !pickedProt.some((p) =>
      /(schinken|prosciutto|bacon|thunfisch|lachs|hähnchen|speck)/i.test(p.name)
    );
    const hasPork = pickedProt.some((p) => /(schinken|prosciutto|bacon|speck)/i.test(p.name));
    const hasCheese = pickedProt.some((p) => /(käse|parmesan|mozzarella|feta|gouda)/i.test(p.name));

    const title = `Vorrats-Retter-Pfanne: ${coreNames.slice(0, 3).join(', ')}`;
    const card: RecipeCard = {
      id: `dyn-rescue-pan-${pickedVeggies.map((v) => v.id).join('-')}`,
      title,
      cuisine: 'Deutsch / Hausmannskost',
      prepTime: '18 Min.',
      prepMinutes: 18,
      servings: preferences.servings || 1,
      estimatedExtraCostEur: 0,
      whyGoodHint: 'Dynamisch aus deinen dringendsten Vorräten zusammengestellt — 0 € Zusatzkauf.',
      dietTags: [
        ...(isVegan ? ['Vegan'] : []),
        ...(isVegetarian ? ['Vegetarisch'] : []),
        ...(pickedProt.length > 0 ? ['High-Protein / Sport'] : []),
        'Low-Carb',
        'Alles (ausgewogen & günstig)',
      ],
      cookingStyles: [
        'One-Pot / Pfannengerichte',
        'Schnelle Feierabendküche (< 25 Min)',
        'Resteverwertung',
        'Low-Effort / Wenig Abwasch',
      ],
      mealTypes: ['lunch', 'dinner'],
      nutrients: {
        protein: pickedProt.length > 0 ? 'high' : 'medium',
        fiberVeggies: 'high',
        carbsEnergy: carbs.length > 0 ? 'medium' : 'low',
        micronutrients: ['Frisches Gemüse', 'Sekundäre Pflanzenstoffe'],
        approxKcal: 490,
      },
      summary: `Nutzt gezielt ${coreNames.join(', ')} aus deinem aktuellen Vorrat bevor etwas verdirbt.`,
      ingredients: [
        ...pickedVeggies.map((v) => ({
          name: v.name,
          amount: v.amount || 'nach Bedarf',
          amountNoScale: v.amount || 'nach Bedarf',
          status: 'vorrat' as const,
        })),
        ...pickedProt.map((p) => ({
          name: p.name,
          amount: p.amount || '1 Portion',
          amountNoScale: p.amount || '1 Portion',
          status: 'vorrat' as const,
        })),
        { name: 'Olivenöl', amount: '1 EL', amountNoScale: '1 EL', status: 'vorrat' as const },
        { name: 'Salz & Pfeffer', amount: 'nach Geschmack', amountNoScale: 'nach Geschmack', status: 'vorrat' as const },
      ],
      steps: [
        `${pickedVeggies.map((v) => v.name).join(', ')} putzen und mundgerecht vorbereiten.`,
        `Festeres Gemüse und Pilze 5 Min. in etwas Öl kräftig anbraten, empfindlichen Salat oder Avocado erst zum Schluss unterheben.`,
        pickedProt.length > 0
          ? `${pickedProt[0].name} kurz dazugeben bzw. frisch darüber anrichten und abschmecken.`
          : 'Mit Kräutern, Salz und Pfeffer abschmecken und sofort warm servieren.',
      ],
      usedIngredients: coreNames,
      missingIngredients: [],
      requiredEquipment: [],
      equipmentNotes: '1 Bratpfanne oder Wok',
      sourceTitle: 'Chefkoch Vorrats-Idee',
      sourceUrl: buildRecipeSearchFallbackUrl(coreNames.slice(0, 3).join(' ')),
      allergens: [
        ...(hasPork ? ['Schwein'] : []),
        ...(hasCheese ? ['Laktose'] : []),
      ],
      occasionTags: ['Pfannengerichte', 'Salate & Bowls'],
      dishesCount: 'one_pot',
      isGuestFriendly: true,
    };

    if (
      recipeMatchesDiet(card, preferences.diet) &&
      recipeMatchesDietaryTags(card, preferences.dietaryTags) &&
      recipeMatchesEquipment(card, equipment)
    ) {
      synthetic.push(card);
    }
  }

  // Dynamic carb+pantry skillet (e.g. Pasta / Reis / Brot + urgent veggies & proteins)
  if (carbs.length >= 1 && urgentOrFresh.length >= 2) {
    const baseCarb = carbs[0];
    const extras = urgentOrFresh
      .filter((x) => x.id !== baseCarb.id)
      .slice(0, 3);
    if (extras.length >= 2) {
      const names = [baseCarb.name, ...extras.slice(0, 2).map((e) => e.name)];
      const hasPork = extras.some((p) => /(schinken|prosciutto|bacon|speck)/i.test(p.name));
      const hasCheese = extras.some((p) => /(käse|parmesan|mozzarella|feta|gouda)/i.test(p.name));
      const hasEgg = extras.some((p) => /\b(ei|eier)\b/i.test(p.name));
      const isVegan = !hasPork && !hasCheese && !hasEgg;
      const isVegetarian = !hasPork;
      const isGlutenFree = !/(spaghetti|pasta|nudeln|penne|brot|toast|ciabatta)/i.test(baseCarb.name);

      const title = `Vorrats-Küche: ${baseCarb.name} mit ${extras.slice(0, 2).map((e) => e.name).join(' & ')}`;
      const card: RecipeCard = {
        id: `dyn-rescue-carb-${baseCarb.id}-${extras[0].id}`,
        title,
        cuisine: /(spaghetti|pasta|parmesan)/i.test(names.join(' '))
          ? 'Mediterran / Italienisch'
          : 'Deutsch / Hausmannskost',
        prepTime: '22 Min.',
        prepMinutes: 22,
        servings: preferences.servings || 1,
        estimatedExtraCostEur: 0,
        whyGoodHint: 'Sättigendes Vorratsgericht mit deinen aktuell knappsten Zutaten.',
        dietTags: [
          ...(isVegan ? ['Vegan'] : []),
          ...(isVegetarian ? ['Vegetarisch'] : []),
          'Alles (ausgewogen & günstig)',
        ],
        cookingStyles: [
          'Schnelle Feierabendküche (< 25 Min)',
          'Resteverwertung',
          'Budget-Fokus / Sparsam',
        ],
        mealTypes: ['lunch', 'dinner'],
        nutrients: {
          protein: proteins.length > 0 ? 'high' : 'medium',
          fiberVeggies: veggies.length > 0 ? 'high' : 'medium',
          carbsEnergy: 'high',
          micronutrients: ['Vollwert-Sättigung', 'Vitamine'],
          approxKcal: 610,
        },
        summary: `Verbindet ${baseCarb.name} direkt mit ${extras.map((e) => e.name).join(', ')} aus dem Vorrat.`,
        ingredients: [
          {
            name: baseCarb.name,
            amount: baseCarb.amount || '1 Portion',
            amountNoScale: baseCarb.amount || '1 Portion',
            status: 'vorrat' as const,
          },
          ...extras.map((e) => ({
            name: e.name,
            amount: e.amount || 'nach Bedarf',
            amountNoScale: e.amount || 'nach Bedarf',
            status: 'vorrat' as const,
          })),
          {
            name: 'Salz & Pfeffer',
            amount: 'nach Geschmack',
            amountNoScale: 'nach Geschmack',
            status: 'vorrat' as const,
          },
        ],
        steps: [
          `${baseCarb.name} je nach Art garen oder rösten.`,
          `${extras.map((e) => e.name).join(', ')} zerkleinern und kurz anbraten bzw. frisch anrichten.`,
          'Alles locker vermengen und direkt servieren.',
        ],
        usedIngredients: [baseCarb.name, ...extras.map((e) => e.name)],
        missingIngredients: [],
        requiredEquipment: [],
        equipmentNotes: 'Topf und Bratpfanne',
        sourceTitle: 'Chefkoch Vorrats-Idee',
        sourceUrl: buildRecipeSearchFallbackUrl(names.join(' ')),
        allergens: [
          ...(hasPork ? ['Schwein'] : []),
          ...(hasCheese ? ['Laktose'] : []),
          ...(hasEgg ? ['Eier'] : []),
          ...(!isGlutenFree ? ['Gluten'] : []),
        ],
        occasionTags: [
          ...(/(spaghetti|pasta|nudeln|penne)/i.test(baseCarb.name) ? ['Nudelgerichte'] : ['Brote & Toasts', 'Pfannengerichte']),
        ],
        dishesCount: 'normal',
        isGuestFriendly: true,
      };
      if (
        recipeMatchesDiet(card, preferences.diet) &&
        recipeMatchesDietaryTags(card, preferences.dietaryTags) &&
        recipeMatchesEquipment(card, equipment)
      ) {
        synthetic.push(card);
      }
    }
  }

  return synthetic;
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

  // Morning habit on breakfast slot
  if (slot.slotType === 'breakfast') {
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
      `Angebot ${top.offer.store} (${top.offer.price.toFixed(2).replace('.', ',')} €${flags.length ? `, ${flags.join(' · ')}` : ''})`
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
}

export function generateGuidedMealPlan(input: GuidedPlanInput): MealPlan {
  const daysCount = Math.max(1, Math.min(14, Math.round(input.planDaysCount || 7)));
  const planBudgetEur = Math.max(5, Number(input.planBudgetEur) || 45);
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
      input.goals?.prioritizePantry ?? (scenario === 'empty_fridge' || true),
    prioritizeOffersAndFavorites: input.goals?.prioritizeOffersAndFavorites ?? true,
    balanceDailyNutrients: input.goals?.balanceDailyNutrients ?? true,
    includeBatchLeftovers:
      input.goals?.includeBatchLeftovers ??
      Boolean(input.preferences.planLeftovers || scenario === 'batch_focus'),
    strictCheapOffersOnly: input.goals?.strictCheapOffersOnly ?? true,
    tightBudgetMode:
      input.goals?.tightBudgetMode ??
      (isFlexibleLifestyle ||
        planBudgetEur <= 35 ||
        scenario === 'strict_budget' ||
        Boolean(input.preferences.strictBudgetEnforcement)),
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
  const strictBudgetEnforced =
    Boolean(input.preferences.strictBudgetEnforcement) ||
    scenario === 'strict_budget' ||
    goals.tightBudgetMode;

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
  const dislikeTerms = (input.preferences.dislikes || '')
    .split(/[,;\n]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 2);

  const urgentSet = new Set(
    input.inventory
      .filter((i) => i.status === 'Kritisch (1-2 Tage)' || (i.stock?.openUnits?.length ?? 0) > 0)
      .map((i) => i.name.toLowerCase())
  );
  const soonSet = new Set(
    input.inventory
      .filter((i) => i.status === 'Bald (diese Woche)')
      .map((i) => i.name.toLowerCase())
  );

  // Separate hard bans (never / active snooze) from weekly limits (max_per_week)
  const hardExclusionRules = input.excludedRules.filter(
    (r) => r.mode !== 'max_per_week' && isExclusionActiveOn(r, input.todayIso)
  );
  const maxPerWeekRules = input.excludedRules.filter(
    (r) => r.mode === 'max_per_week' && (r.maxPerWeek ?? 1) >= 1
  );

  // Build dynamic pantry rescue candidates from live fridge/urgent stock
  const dynamicCandidates = buildDynamicPantryRescueCandidates(
    input.inventory,
    input.preferences,
    input.equipment,
    hardExclusionRules,
    dislikeTerms,
    input.todayIso
  );
  const fullCatalog: RecipeCard[] = [...dynamicCandidates, ...RECIPE_CATALOG];

  const strictPool = fullCatalog.filter((rec) => {
    if (!recipeMatchesDiet(rec, input.preferences.diet)) return false;
    if (!recipeMatchesDietaryTags(rec, input.preferences.dietaryTags)) return false;
    if (!recipeMatchesEquipment(rec, input.equipment)) return false;
    const text = [rec.title, rec.summary, ...rec.ingredients.map((i) => i.name)];
    if (findMatchingExclusions(text, hardExclusionRules, input.todayIso).length > 0) return false;
    if (dislikeTerms.some((term) => text.some((t) => t.toLowerCase().includes(term)))) return false;
    return true;
  });

  // Fallback if user disabled almost everything: relax equipment first, keep diet + allergies + bans!
  const dietSafeFallback = fullCatalog.filter((rec) => {
    if (!recipeMatchesDiet(rec, input.preferences.diet)) return false;
    if (!recipeMatchesDietaryTags(rec, input.preferences.dietaryTags)) return false;
    const text = [rec.title, rec.summary, ...rec.ingredients.map((i) => i.name)];
    if (findMatchingExclusions(text, hardExclusionRules, input.todayIso).length > 0) return false;
    if (dislikeTerms.some((term) => text.some((t) => t.toLowerCase().includes(term)))) return false;
    return true;
  });

  const poolBase =
    strictPool.length > 0
      ? strictPool
      : dietSafeFallback.length > 0
        ? dietSafeFallback
        : RECIPE_CATALOG;

  // Virtual multi-day inventory depletion ledger + shared O(1) lookup cache
  const remainingUses = buildInventoryUsesLedger(input.inventory);
  const lookupCache = createPlannerLookupCache(
    input.inventory,
    input.offers,
    input.preferences,
    input.todayIso
  );
  const recipeUseCount = new Map<string, number>();
  const weeklyExclusionCount = new Map<string, number>();
  const recentRecipeIds: string[] = [];
  const days: MealPlanDay[] = [];
  let runningBudgetSpent = 0;
  let totalUsedOffers = 0;
  let hasStaleDistances = false;
  let hasStaleOffersUsed = false;
  const weekAppliedOccasions = new Set<string>();
  const rescuedUrgentSeen = new Set<string>();
  const constraintNotes: string[] = [];

  // Track batch leftover carryover from yesterday's batch cooking
  let carriedBatchMeal: { title: string; prepMinutes: number; usedFromPantry: string[] } | null = null;

  const orderedSlots = [...slotConfigs].sort((a, b) => a.time.localeCompare(b.time));
  const selectionOrder = [
    ...orderedSlots.filter((s) => s.slotType !== 'dinner'),
    ...orderedSlots.filter((s) => s.slotType === 'dinner'),
  ];

  // Track candidate alternatives per slot so strict budget pass can swap down if needed
  const daySlotAlternates = new Map<
    string,
    Array<{ rec: RecipeCard; analysis: ReturnType<typeof analyzeRecipeIngredients>; score: number }>
  >();

  for (let i = 0; i < daysCount; i += 1) {
    const dateIso = addDaysIso(input.startDateIso, i);
    const dt = new Date(`${dateIso}T12:00:00Z`);
    const dayName = GERMAN_WEEKDAYS[dt.getUTCDay()] || 'Tag';
    const cal = calByDate.get(dateIso);
    const scheduleType = resolveDayScheduleType(dateIso, workSchedule, cal?.dayScheduleType);
    const isGuestDay = cal?.dayMode === 'guests' || (scenario === 'guests_weekend' && scheduleType === 'free');
    const isEmptyFridgeDay = cal?.dayMode === 'empty_fridge' || scenario === 'empty_fridge';
    const isBatchDay = cal?.dayMode === 'batch' || (scenario === 'batch_focus' && (scheduleType === 'flexible_focus' || scheduleType === 'free'));
    const servings = Math.max(
      1,
      isGuestDay ? Math.max(4, cal?.servings || input.preferences.servings || 2) : (cal?.servings || input.preferences.servings || 1)
    );

    if (cal && (cal.skipStorageConsumption || cal.dayMode === 'away' || cal.dayMode === 'eating_out')) {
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
        note: cal.note || (cal.dayMode === 'eating_out' ? 'Auswärts geplant' : 'Kein Kochen geplant'),
        slots: [],
        dailyNutrientSummary: computeDailyNutrientSummary([]),
      });
      continue;
    }

    const pickedSlotsById = new Map<string, PlannedMealSlot>();
    let dayProteinSum = 0;
    let dayVeggieSum = 0;
    let dayCarbsSum = 0;
    const remainingDays = Math.max(1, daysCount - i);
    const remainingBudgetPerDay = Math.max(0.5, (planBudgetEur - runningBudgetSpent) / remainingDays);

    const usableComponent =
      goals.includeBatchLeftovers || cal?.dayMode === 'quick_reheat'
        ? input.cookedComponents.find((c) => c.portionsRemaining > 0)
        : undefined;

    for (const slot of selectionOrder) {
      const maxMin = slotMaxMinutes(slot, scheduleType, input.preferences);
      const slotPool = poolBase.filter((r) => recipeMatchesSlot(r, slot));
      const baseCandidates = slotPool.length > 0 ? slotPool : poolBase;

      // Enforce max_per_week rules cleanly
      const maxFiltered = baseCandidates.filter((rec) => {
        if (maxPerWeekRules.length === 0) return true;
        const text = [rec.title, rec.summary, ...rec.ingredients.map((ing) => ing.name)]
          .join(' ')
          .toLowerCase();
        for (const rule of maxPerWeekRules) {
          const needle = rule.itemName.trim().toLowerCase();
          if (needle && text.includes(needle)) {
            const cur = weeklyExclusionCount.get(rule.id) ?? 0;
            if (cur >= (rule.maxPerWeek ?? 1)) return false;
          }
        }
        return true;
      });
      const candidates = maxFiltered.length > 0 ? maxFiltered : baseCandidates;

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
          { remainingUses, consumeLedger: false, lookupCache }
        );
        let score = 0;

        // Time fit
        if (rec.prepMinutes <= maxMin) score += 18;
        else score -= (rec.prepMinutes - maxMin) * 1.5;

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
        score += scorePreferenceFit(
          rec,
          slot,
          input.preferences,
          nutritionFocus,
          dishwashing,
          morningHabit
        );

        // Occasion rules bonus
        if (analysis.appliedOccasionRules.length > 0) {
          score += analysis.appliedOccasionRules.length * 16;
        }

        // Pantry rescue & urgency + depleted multi-day awareness
        if (goals.prioritizePantry || isEmptyFridgeDay) {
          const pantryWeight = isEmptyFridgeDay ? 11 : 7;
          score += analysis.usedFromPantry.length * pantryWeight;
          for (const u of analysis.usedFromPantry) {
            const uLow = u.toLowerCase();
            if (urgentSet.has(uLow)) score += isEmptyFridgeDay ? 20 : 13;
            else if (soonSet.has(uLow)) score += isEmptyFridgeDay ? 10 : 6;
          }
          if (isEmptyFridgeDay && analysis.buyItems.length === 0) {
            score += 22;
          }
        }

        // Dynamic pantry rescue candidates get extra push on Days 1-2 if they consume urgent items
        if (rec.id.startsWith('dyn-rescue-') && i <= 2 && analysis.usedFromPantry.length >= 2) {
          score += isEmptyFridgeDay ? 26 : 16;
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

        // Budget discipline
        if (goals.tightBudgetMode || strictBudgetEnforced) {
          if (analysis.estimatedExtraCostEur === 0) score += 18;
          else if (analysis.estimatedExtraCostEur <= 1.8) score += 10;
          else if (analysis.estimatedExtraCostEur > 3.0) {
            score -= (analysis.estimatedExtraCostEur - 3.0) * 7;
          }
        } else if (analysis.estimatedExtraCostEur <= remainingBudgetPerDay * 0.55) {
          score += 6;
        } else if (analysis.estimatedExtraCostEur > remainingBudgetPerDay) {
          score -= (analysis.estimatedExtraCostEur - remainingBudgetPerDay) * 5;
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

        // Weekly repeat limit & variety penalty
        const totalUses = recipeUseCount.get(rec.id) ?? 0;
        if (totalUses >= weeklyRepeatLimit) {
          score -= 85;
        }
        const recentIdx = recentRecipeIds.lastIndexOf(rec.id);
        if (recentIdx >= 0) {
          const dist = recentRecipeIds.length - recentIdx;
          if (dist <= 3) score -= 34;
          else if (dist <= 6) score -= 16;
        }
        if (
          input.avoidTitles?.some(
            (t) => t.trim().toLowerCase() === rec.title.trim().toLowerCase()
          )
        ) {
          score -= 40;
        }

        return { rec, analysis, score };
      });

      scored.sort((a, b) => b.score - a.score);
      const winner = scored[0];
      const slotKey = `${dateIso}::${slot.id}`;
      daySlotAlternates.set(slotKey, scored.slice(0, 6));

      // Re-run analysis with consumeLedger=true to deplete virtual pantry for subsequent days!
      const committedAnalysis = analyzeRecipeIngredients(
        winner.rec,
        input.inventory,
        input.offers,
        input.preferences,
        input.todayIso,
        { remainingUses, consumeLedger: true, lookupCache }
      );
      const rec = winner.rec;

      recentRecipeIds.push(rec.id);
      recipeUseCount.set(rec.id, (recipeUseCount.get(rec.id) ?? 0) + 1);
      for (const r of maxPerWeekRules) {
        const needle = r.itemName.trim().toLowerCase();
        const text = [rec.title, rec.summary, ...rec.ingredients.map((ing) => ing.name)]
          .join(' ')
          .toLowerCase();
        if (needle && text.includes(needle)) {
          weeklyExclusionCount.set(r.id, (weeklyExclusionCount.get(r.id) ?? 0) + 1);
        }
      }

      for (const occ of committedAnalysis.appliedOccasionRules) {
        weekAppliedOccasions.add(occ);
      }
      for (const u of committedAnalysis.usedFromPantry) {
        if (urgentSet.has(u.toLowerCase())) {
          rescuedUrgentSeen.add(u);
        }
      }

      dayProteinSum += levelToNum(rec.nutrients?.protein);
      dayVeggieSum += levelToNum(rec.nutrients?.fiberVeggies);
      dayCarbsSum += levelToNum(rec.nutrients?.carbsEnergy);

      for (const om of committedAnalysis.matchedOffers) {
        totalUsedOffers += 1;
        if (om.distanceIsStale) hasStaleDistances = true;
        if (om.isStaleOffer) hasStaleOffersUsed = true;
      }

      const whyGood = buildWhyGoodForSlot(
        slot,
        scheduleType,
        rec,
        committedAnalysis.usedFromPantry,
        committedAnalysis.matchedOffers,
        { needProtein, needVeggies, needCarbs },
        committedAnalysis.appliedOccasionRules
      );

      let title = rec.title;
      let prepTime = rec.prepTime;
      let prepMinutes = rec.prepMinutes;
      let costEur = committedAnalysis.estimatedExtraCostEur;
      let storeHint = committedAnalysis.bestStoreHint;
      let whyFinal = whyGood;
      let usedFromPantrySlot = committedAnalysis.usedFromPantry;
      let buyItemsSlot = committedAnalysis.buyItems;
      let detailsSlot = committedAnalysis.details;

      if (
        usableComponent &&
        slot.slotType === 'lunch' &&
        (scheduleType === 'workday' ||
          scheduleType === 'shift_busy' ||
          cal?.dayMode === 'quick_reheat' ||
          (scheduleType === 'flexible_focus' && goals.focusBatchMode)) &&
        i === 0
      ) {
        const base = usableComponent.suggestedBases[0] || 'Reis oder Pasta';
        title = `${usableComponent.name} + ${base} (Vorgekocht)`;
        prepTime = '10 Min.';
        prepMinutes = 10;
        costEur = 0;
        storeHint = 'Vorrat (Meal-Prep)';
        whyFinal =
          scheduleType === 'flexible_focus'
            ? `Aufwärmen aus ${usableComponent.storage === 'freezer' ? 'Gefrierfach' : 'Kühlschrank'} — lässt lange Fokus-Blöcke ungestört und spart Geld.`
            : `Aufwärmen aus ${usableComponent.storage === 'freezer' ? 'Gefrierfach' : 'Kühlschrank'} — spart am ${DAY_SCHEDULE_LABELS[scheduleType].short} Zeit und nutzt vorgekochte Portionen.`;
      } else if (carriedBatchMeal && slot.slotType === 'lunch' && i > 0) {
        title = `${carriedBatchMeal.title} (Batch-Rest von gestern)`;
        prepTime = '8 Min.';
        prepMinutes = 8;
        costEur = 0;
        storeHint = 'Vorrat (Batch-Rest)';
        usedFromPantrySlot = carriedBatchMeal.usedFromPantry;
        buyItemsSlot = [];
        detailsSlot = carriedBatchMeal.usedFromPantry.map((name) => ({
          name,
          amount: 'bereits vorgekocht',
          status: 'vorrat',
          necessary: true,
        }));
        whyFinal = 'Automatisches Aufwärmen aus dem gestrigen Vorkoch-Batch — 0 € Zusatzkosten & kein Aufwand.';
        carriedBatchMeal = null;
      }

      if (
        slot.slotType === 'dinner' &&
        goals.includeBatchLeftovers &&
        (isBatchDay || rec.servings >= 3 || rec.cookingStyles?.includes('Meal-Prep geeignet')) &&
        input.preferences.storageProfile?.freezer !== 'tiny'
      ) {
        carriedBatchMeal = {
          title: rec.title,
          prepMinutes: rec.prepMinutes,
          usedFromPantry: committedAnalysis.usedFromPantry.slice(0, 3),
        };
      }

      pickedSlotsById.set(slot.id, {
        id: `pslot-${dateIso}-${slot.id}`,
        slotId: slot.id,
        slotType: slot.slotType,
        label: slot.label,
        time: slot.time,
        iconKey: slot.iconKey,
        title,
        prepTime,
        prepMinutes,
        servings,
        estimatedCostEur: costEur,
        storeHint,
        whyGoodForSlot: whyFinal,
        usedFromPantry: usedFromPantrySlot,
        buyItems: buyItemsSlot,
        ingredientDetails: detailsSlot,
        steps: rec.steps,
        sourceTitle: rec.sourceTitle,
        sourceUrl: rec.sourceUrl,
        nutrients: rec.nutrients,
        isQuickAdd: rec.isQuickSnack,
      });
    }

    const daySlots = orderedSlots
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
      note: summary.summaryText,
      slots: daySlots,
      dailyNutrientSummary: summary,
    });
  }

  // Strict budget enforcement pass: swap costliest slots down to lowest-cost valid candidate
  let totalCost = Math.round(days.reduce((s, d) => s + d.estimatedCostEur, 0) * 100) / 100;
  if (strictBudgetEnforced && totalCost > planBudgetEur) {
    const slotRefs: Array<{ dayIdx: number; slotIdx: number; cost: number; key: string }> = [];
    days.forEach((d, dayIdx) => {
      (d.slots ?? []).forEach((sl, slotIdx) => {
        if (sl.estimatedCostEur > 0) {
          slotRefs.push({
            dayIdx,
            slotIdx,
            cost: sl.estimatedCostEur,
            key: `${d.dateIso}::${sl.slotId}`,
          });
        }
      });
    });
    slotRefs.sort((a, b) => b.cost - a.cost);

    let budgetAdjustedCount = 0;
    for (const ref of slotRefs) {
      if (totalCost <= planBudgetEur) break;
      const alts = daySlotAlternates.get(ref.key);
      if (!alts || alts.length <= 1) continue;
      const cheaper = [...alts].sort(
        (a, b) =>
          a.analysis.estimatedExtraCostEur - b.analysis.estimatedExtraCostEur ||
          b.score - a.score
      )[0];
      if (!cheaper || cheaper.analysis.estimatedExtraCostEur >= ref.cost) continue;

      const day = days[ref.dayIdx];
      const curSlot = day.slots?.[ref.slotIdx];
      if (!day || !curSlot) continue;

      const nextSlot: PlannedMealSlot = {
        ...curSlot,
        title: cheaper.rec.title,
        prepTime: cheaper.rec.prepTime,
        prepMinutes: cheaper.rec.prepMinutes,
        estimatedCostEur: cheaper.analysis.estimatedExtraCostEur,
        storeHint: cheaper.analysis.bestStoreHint,
        usedFromPantry: cheaper.analysis.usedFromPantry,
        buyItems: cheaper.analysis.buyItems,
        ingredientDetails: cheaper.analysis.details,
        steps: cheaper.rec.steps,
        sourceTitle: cheaper.rec.sourceTitle,
        sourceUrl: cheaper.rec.sourceUrl,
        nutrients: cheaper.rec.nutrients,
        whyGoodForSlot: `${curSlot.label}: budget-optimiert (${cheaper.analysis.estimatedExtraCostEur.toFixed(2).replace('.', ',')} €) aus Vorrat/Angeboten.`,
      };
      const nextSlots = [...(day.slots ?? [])];
      nextSlots[ref.slotIdx] = nextSlot;
      days[ref.dayIdx] = recomputeDayFromSlots({ ...day, slots: nextSlots });
      totalCost = Math.round(days.reduce((s, d) => s + d.estimatedCostEur, 0) * 100) / 100;
      budgetAdjustedCount += 1;
    }
    if (budgetAdjustedCount > 0) {
      constraintNotes.push(`${budgetAdjustedCount} Mahlzeit(en) auf Vorrats-/Angebots-Alternativen umgestellt, um ${planBudgetEur.toFixed(0)} € Budget einzuhalten.`);
    }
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

  return {
    weekKey: input.startDateIso.slice(0, 10),
    weekSummary: `${daysCount}-Tage-Plan${scenarioLabel ? ` (${scenarioLabel})` : ''} (${days.filter((d) => d.slots && d.slots.length > 0).length} aktive Tage · ${slotConfigs.length} Essenszeiten) — geschätzt ${totalCost.toFixed(2).replace('.', ',')} € von ${planBudgetEur.toFixed(0)} € Budget.${waitingStapleNames.length > 0 ? ` ${waitingStapleNames.length} Grundzutat(en) warten auf ein Angebot.` : ''}`,
    detourRecommendation:
      detourParts.join(' ') ||
      'Alle eingeplanten Angebote stammen aus deinen aktiven Märkten.',
    estimatedTotalEur: totalCost,
    days,
    planDaysCount: daysCount,
    planBudgetEur,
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
  };
}

/**
 * Re-evaluates every slot/day of an existing MealPlan against LIVE inventory (with multi-day depletion)
 * and LIVE offers so Vorrat/Einkauf badges, costs, and store hints are never stale after inventory edits.
 */
export function refreshMealPlanWithLiveData(
  mealPlan: MealPlan,
  params: {
    inventory: InventoryItem[];
    offers: WeeklyOffer[];
    preferences: UserPreferences;
    todayIso: string;
  }
): MealPlan {
  const { inventory, offers, preferences, todayIso } = params;
  const remainingUses = buildInventoryUsesLedger(inventory);
  const lookupCache = createPlannerLookupCache(inventory, offers, preferences, todayIso);
  const fullPool: RecipeCard[] = [...RECIPE_CATALOG];
  let totalOffersUsed = 0;
  const appliedOccasions = new Set<string>(mealPlan.appliedOccasionRules ?? []);

  const updatedDays = mealPlan.days.map((day) => {
    if (!day.mealTitle && (!day.slots || day.slots.length === 0)) {
      return day;
    }

    if (day.slots && day.slots.length > 0) {
      const nextSlots = day.slots.map((slot) => {
        if (slot.storeHint === 'Vorrat (Meal-Prep)') {
          return slot;
        }
        if (slot.storeHint === 'Vorrat (Batch-Rest)') {
          const nextUsed = slot.usedFromPantry.filter((name) =>
            Boolean(findPantryItemMatch(name, inventory, todayIso, undefined, lookupCache))
          );
          const removed = slot.usedFromPantry.filter(
            (name) => !findPantryItemMatch(name, inventory, todayIso, undefined, lookupCache)
          );
          if (removed.length === 0) return slot;
          const nextBuy = Array.from(new Set([...slot.buyItems, ...removed]));
          return {
            ...slot,
            usedFromPantry: nextUsed,
            buyItems: nextBuy,
            ingredientDetails: (slot.ingredientDetails ?? []).map((d) =>
              removed.includes(d.name) ? { ...d, status: 'fehlt' as const } : d
            ),
          };
        }
        const matchedRecipe = fullPool.find(
          (r) => r.title.trim().toLowerCase() === slot.title.trim().toLowerCase()
        );
        if (
          slot.isQuickAdd &&
          !matchedRecipe &&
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
          ingredients:
            slot.ingredientDetails && slot.ingredientDetails.length > 0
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
          sourceUrl: slot.sourceUrl ?? buildRecipeSearchFallbackUrl(slot.title),
        };

        const analysis = analyzeRecipeIngredients(
          pseudoRecipe,
          inventory,
          offers,
          preferences,
          todayIso,
          { remainingUses, consumeLedger: true, lookupCache }
        );
        totalOffersUsed += analysis.matchedOffers.length;
        analysis.appliedOccasionRules.forEach((o) => appliedOccasions.add(o));

        return {
          ...slot,
          estimatedCostEur: analysis.estimatedExtraCostEur,
          storeHint: analysis.bestStoreHint,
          usedFromPantry: analysis.usedFromPantry,
          buyItems: analysis.buyItems,
          ingredientDetails: analysis.details,
        };
      });

      return recomputeDayFromSlots({ ...day, slots: nextSlots });
    }

    // Legacy single-dish day without slots
    const matchedRecipe = fullPool.find(
      (r) => r.title.trim().toLowerCase() === day.mealTitle.trim().toLowerCase()
    );
    if (!matchedRecipe) return day;
    const analysis = analyzeRecipeIngredients(
      matchedRecipe,
      inventory,
      offers,
      preferences,
      todayIso,
      { remainingUses, consumeLedger: true, lookupCache }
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

  const estimatedTotalEur = Math.round(updatedDays.reduce((s, d) => s + d.estimatedCostEur, 0) * 100) / 100;
  return {
    ...mealPlan,
    days: updatedDays,
    estimatedTotalEur,
    usedOfferCount: totalOffersUsed,
    pantrySnapshotSignature: computeInventorySignature(inventory),
    appliedOccasionRules: Array.from(appliedOccasions),
  };
}

/**
 * Constraint-aware single-day replacement (replaces naive pickFilteredPreviewDay).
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

  const avoid = Array.from(
    new Set([
      targetDay.mealTitle,
      extraAvoidTitle || '',
      ...(targetDay.slots ?? []).map((s) => s.title),
    ].filter(Boolean))
  );

  // Use generateGuidedMealPlan for just this single date
  const singlePlan = generateGuidedMealPlan({
    startDateIso: targetDay.dateIso || todayIso,
    planDaysCount: 1,
    planBudgetEur: Math.max(5, (mealPlan.planBudgetEur ?? 45) / Math.max(1, mealPlan.days.length)),
    slotConfigs: mealPlan.slotConfigs ?? preferences.mealSlots,
    workSchedule: preferences.workSchedule,
    calendarDays,
    inventory,
    offers,
    preferences,
    excludedRules,
    cookedComponents,
    stapleRules,
    equipment,
    scenario: mealPlan.scenario,
    todayIso,
    avoidTitles: avoid,
  });

  const replacement = singlePlan.days[0];
  if (!replacement) return { mealPlan, replacedDay: null };
  const replacedDay: MealPlanDay = {
    ...replacement,
    day: targetDay.day || replacement.day,
    dateIso: targetDay.dateIso || replacement.dateIso,
  };
  const nextDays = mealPlan.days.map((d, idx) => (idx === dayIndex ? replacedDay : d));
  const estimatedTotalEur = Math.round(nextDays.reduce((s, d) => s + d.estimatedCostEur, 0) * 100) / 100;
  return {
    mealPlan: {
      ...mealPlan,
      days: nextDays,
      estimatedTotalEur,
      pantrySnapshotSignature: computeInventorySignature(inventory),
    },
    replacedDay,
  };
}


export function createQuickMealSlot(params: {
  preset?: QuickSnackPreset;
  customTitle?: string;
  slotConfig: MealSlotConfig;
  scheduleType: DayScheduleType;
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  todayIso: string;
}): PlannedMealSlot {
  const { preset, customTitle, slotConfig, scheduleType, inventory, offers, preferences, todayIso } = params;

  if (preset) {
    const usedFromPantry: string[] = [];
    const buyItems: string[] = [];
    const details: MealIngredientDetail[] = [];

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
      servings: 1,
      estimatedCostEur: buyItems.length === 0 ? 0 : preset.estimatedCostEur,
      storeHint: buyItems.length === 0 ? 'Vorrat' : preferences.selectedStores[0] || 'Supermarkt',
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
  const isProtein = /(ei|bacon|speck|käse|quark|joghurt|tofu|thunfisch|hähnchen|schinken)/i.test(low);
  const isVeggie = /(salat|apfel|banane|obst|gemüse|gurke|tomate|spinat|paprika|karotte)/i.test(low);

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
    });
  }

  const pantryHit = findPantryItemMatch(title, inventory);

  return {
    id: `qslot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    slotId: slotConfig.id,
    slotType: slotConfig.slotType,
    label: slotConfig.label,
    time: slotConfig.time,
    iconKey: slotConfig.iconKey as MealSlotIconKey,
    title,
    prepTime: '5 Min.',
    prepMinutes: 5,
    servings: 1,
    estimatedCostEur: pantryHit ? 0 : 0.9,
    storeHint: pantryHit ? 'Vorrat' : preferences.selectedStores[0] || 'Vorrat / Einkauf',
    whyGoodForSlot: `Direkt für ${slotConfig.label} (${DAY_SCHEDULE_LABELS[scheduleType]?.short ?? 'Alltag'}) eingetragen — Abendessen berücksichtigt die Nährstoffbilanz.`,
    usedFromPantry: pantryHit ? [pantryHit.name] : [],
    buyItems: pantryHit ? [] : [title],
    ingredientDetails: [
      {
        name: title,
        amount: '1 Portion',
        status: pantryHit ? 'vorrat' : 'fehlt',
        necessary: true,
      },
    ],
    steps: [`${title} kurz zubereiten oder anrichten.`],
    sourceTitle: 'Schnelleintrag (Basis)',
    sourceUrl: `https://www.chefkoch.de/rs/s0/${encodeURIComponent(title)}/Rezepte.html`,
    nutrients: {
      protein: isProtein ? 'medium' : 'low',
      fiberVeggies: isVeggie ? 'medium' : 'low',
      carbsEnergy: 'medium',
      micronutrients: isVeggie ? ['Vitamine'] : [],
      approxKcal: 320,
    },
    isQuickAdd: true,
  };
}

export function recomputeDayFromSlots(day: MealPlanDay): MealPlanDay {
  const slots = [...(day.slots ?? [])].sort((a, b) => a.time.localeCompare(b.time));
  const summary = computeDailyNutrientSummary(slots);
  const cost = Math.round(slots.reduce((s, sl) => s + (sl.estimatedCostEur || 0), 0) * 100) / 100;
  const main =
    slots.find((s) => s.slotType === 'dinner') ??
    slots.find((s) => s.slotType === 'lunch') ??
    slots[0];
  const allPantry = Array.from(new Set(slots.flatMap((s) => s.usedFromPantry)));
  const allBuy = Array.from(new Set(slots.flatMap((s) => s.buyItems)));
  const stores = Array.from(
    new Set(slots.map((s) => s.storeHint).filter((st) => st && !st.startsWith('Vorrat')))
  );
  return {
    ...day,
    slots,
    dailyNutrientSummary: summary,
    mealTitle: main?.title ?? day.mealTitle,
    prepTime: main?.prepTime ?? day.prepTime,
    estimatedCostEur: slots.length > 0 ? cost : day.estimatedCostEur,
    usedFromPantry: slots.length > 0 ? allPantry : day.usedFromPantry,
    buyItems: slots.length > 0 ? allBuy : day.buyItems,
    storeHint: slots.length > 0 ? (stores.join(' / ') || 'Vorrat') : day.storeHint,
    note: slots.length > 0 ? summary.summaryText : day.note,
  };
}

export function applyMealPlanToCalendarDays(
  mealPlan: MealPlan,
  existingCalendarDays: CalendarDayEntry[]
): CalendarDayEntry[] {
  const map = new Map<string, CalendarDayEntry>(
    existingCalendarDays.map((c) => [c.dateIso, { ...c }])
  );
  for (const day of mealPlan.days) {
    if (!day.dateIso) continue;
    const prev = map.get(day.dateIso);
    const isLocked =
      prev && (prev.skipStorageConsumption || prev.dayMode === 'away' || prev.dayMode === 'eating_out');
    if (isLocked) continue;

    const mainSlot =
      day.slots?.find((s) => s.slotType === 'dinner') ??
      day.slots?.find((s) => s.slotType === 'lunch') ??
      day.slots?.[0];

    map.set(day.dateIso, {
      dateIso: day.dateIso,
      dayMode: prev?.dayMode ?? 'normal',
      dayScheduleType: day.scheduleType ?? prev?.dayScheduleType,
      servings: day.servings || prev?.servings || 1,
      servingsMode: prev?.servingsMode ?? 'cook_fresh_for_n',
      skipStorageConsumption: false,
      plannedTitle: day.mealTitle || mainSlot?.title || prev?.plannedTitle,
      componentId: prev?.componentId,
      freshBase: prev?.freshBase,
      cookTime: mainSlot?.time || prev?.cookTime || '18:30',
      mealSlots: day.slots ? day.slots.map((s) => ({ ...s })) : prev?.mealSlots,
      hasShopping: prev?.hasShopping ?? (day.buyItems.length > 0 && day.storeHint !== 'Vorrat'),
      shoppingStore: prev?.shoppingStore || (day.storeHint !== 'Vorrat' ? day.storeHint.split(' / ')[0] : undefined),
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

export function normalizeLegacyMealPlan(mealPlan: MealPlan | undefined | null): MealPlan | undefined {
  if (!mealPlan) return undefined;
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
      sourceTitle: 'Originalrezept',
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
