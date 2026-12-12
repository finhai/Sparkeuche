import { inferStapleGroup } from './catalogs';
import { storeMatches } from './domain';
import {
  addDaysIso,
  buildDefaultStorePlaces,
  DAY_SCHEDULE_LABELS,
  DEFAULT_MEAL_SLOTS,
  DEFAULT_WORK_SCHEDULE,
  evaluateCheapOffer,
  isOfferStale,
  resolveDayScheduleType,
} from './plannerLogic';
import { QUICK_SNACK_PRESETS, RECIPE_CATALOG, type QuickSnackPreset } from './seedData';
import { findMatchingExclusions } from './tasteLearning';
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
  NutrientProfile,
  PlannedMealSlot,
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
    target: /parmesan|gouda|käse/i,
    substitutes: ['gouda', 'frischkäse', 'erdnussbutter'],
    note: 'Vorhandenen Käse oder würzige Alternative verwenden',
  },
  {
    target: /bacon|schinken|speck/i,
    substitutes: ['räuchertofu', 'tofu'],
    note: 'Knusprig angebratener Räuchertofu liefert Rauch-Umami',
  },
  {
    target: /milch/i,
    substitutes: ['hafermilch', 'oatly', 'haferdrink'],
    note: 'Pflanzendrink aus dem Vorrat nutzen',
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
  [/hafermilch|haferdrink/i, ['hafermilch', 'haferdrink']],
  [/\bpasta\b|\bspaghetti\b|\bpenne\b|\bnudeln?\b/i, ['pasta', 'spaghetti', 'penne', 'fusilli']],
  [/passierte\s+tomaten|passata/i, ['passierte tomaten', 'passata']],
  [/speisequark|quark/i, ['speisequark', 'quark']],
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

export function matchesWithSynonyms(targetName: string, candidateText: string): boolean {
  const ingLow = targetName
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .trim();
  const candLow = candidateText.toLowerCase();
  if (!ingLow || !candLow) return false;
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
    // Stale distance carries slight uncertainty discount so verified close places win ties
    if (place.distanceIsStale) score -= 2.5;
    // Stale offers are heavily downweighted unless nothing else exists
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

function findPantryItemMatch(ingredientName: string, inventory: InventoryItem[]): InventoryItem | undefined {
  return inventory.find((item) => {
    if (item.quantity <= 0) return false;
    return matchesWithSynonyms(ingredientName, item.name);
  });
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
      if (rule.preferredVariant && matchesWithSynonyms(rule.preferredVariant, item.name)) return true;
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
      if (
        preferences.selectedStores.length > 0 &&
        !preferences.selectedStores.some((s) => storeMatches(offer.store, s))
      ) {
        return false;
      }
      if (matchesWithSynonyms(rule.name, offer.product)) return true;
      if (rule.preferredVariant && matchesWithSynonyms(rule.preferredVariant, offer.product)) return true;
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
        if (rule.preferredVariant && matchesWithSynonyms(rule.preferredVariant, offer.product)) {
          score += 14;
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
  inventory: InventoryItem[]
): { item: InventoryItem; note: string } | null {
  for (const rule of SUBSTITUTION_RULES) {
    if (!rule.target.test(ingredientName)) continue;
    for (const sub of rule.substitutes) {
      const hit = inventory.find((i) => i.quantity > 0 && i.name.toLowerCase().includes(sub));
      if (hit) {
        return { item: hit, note: rule.note };
      }
    }
  }
  return null;
}

export function analyzeRecipeIngredients(
  recipe: RecipeCard,
  inventory: InventoryItem[],
  offers: WeeklyOffer[],
  preferences: UserPreferences,
  todayIso: string
): {
  details: MealIngredientDetail[];
  usedFromPantry: string[];
  buyItems: string[];
  estimatedExtraCostEur: number;
  bestStoreHint: string;
  matchedOffers: OfferRankResult[];
} {
  const details: MealIngredientDetail[] = [];
  const usedFromPantry: string[] = [];
  const buyItems: string[] = [];
  const matchedOffers: OfferRankResult[] = [];
  const storeScores = new Map<string, number>();

  let extraCost = 0;

  for (const ing of recipe.ingredients) {
    const isOptional = ing.status === 'optional_weggelassen';
    const pantryHit = findPantryItemMatch(ing.name, inventory);
    if (pantryHit) {
      details.push({
        name: ing.name,
        amount: ing.amount,
        status: 'vorrat',
        necessary: !isOptional,
      });
      usedFromPantry.push(pantryHit.name);
      continue;
    }

    const sub = findPantrySubstitution(ing.name, inventory);
    if (sub) {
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

    const rankedOffer = rankOfferCandidatesForIngredient(
      ing.name,
      offers,
      preferences.storePlaces,
      preferences.selectedStores,
      todayIso,
      preferences.offersStaleAfterDays ?? 7
    );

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

function slotMaxMinutes(slot: MealSlotConfig, scheduleType: DayScheduleType): number {
  if (scheduleType === 'flexible_focus') {
    return Math.max(slot.maxFreeDayMinutes, slot.slotType === 'dinner' ? 55 : 35);
  }
  if (scheduleType === 'free' || scheduleType === 'homeoffice') {
    return slot.maxFreeDayMinutes;
  }
  return slot.maxWorkdayMinutes;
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

function buildWhyGoodForSlot(
  slot: MealSlotConfig,
  scheduleType: DayScheduleType,
  recipe: RecipeCard,
  usedFromPantry: string[],
  matchedOffers: OfferRankResult[],
  deficitNeeds: { needProtein: boolean; needVeggies: boolean; needCarbs: boolean }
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
  const goals: GuidedPlanGoals = {
    prioritizePantry: input.goals?.prioritizePantry ?? true,
    prioritizeOffersAndFavorites: input.goals?.prioritizeOffersAndFavorites ?? true,
    balanceDailyNutrients: input.goals?.balanceDailyNutrients ?? true,
    includeBatchLeftovers: input.goals?.includeBatchLeftovers ?? Boolean(input.preferences.planLeftovers),
    strictCheapOffersOnly: input.goals?.strictCheapOffersOnly ?? true,
    tightBudgetMode: input.goals?.tightBudgetMode ?? (isFlexibleLifestyle || planBudgetEur <= 35),
    focusBatchMode: input.goals?.focusBatchMode ?? false,
  };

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

  const dietEligible = RECIPE_CATALOG.filter((rec) => {
    if (!recipeMatchesDiet(rec, input.preferences.diet)) return false;
    const text = [rec.title, rec.summary, ...rec.ingredients.map((i) => i.name)];
    if (findMatchingExclusions(text, input.excludedRules, input.todayIso).length > 0) return false;
    if (dislikeTerms.some((term) => text.some((t) => t.toLowerCase().includes(term)))) return false;
    return true;
  });
  const poolBase = dietEligible.length > 0 ? dietEligible : RECIPE_CATALOG;

  const recentRecipeIds: string[] = [];
  const days: MealPlanDay[] = [];
  let runningBudgetSpent = 0;
  let totalUsedOffers = 0;
  let hasStaleDistances = false;
  let hasStaleOffersUsed = false;

  // Order slots cleanly by time for output, but choose non-dinner before dinner so dinner balances the day
  const orderedSlots = [...slotConfigs].sort((a, b) => a.time.localeCompare(b.time));
  const selectionOrder = [
    ...orderedSlots.filter((s) => s.slotType !== 'dinner'),
    ...orderedSlots.filter((s) => s.slotType === 'dinner'),
  ];

  for (let i = 0; i < daysCount; i += 1) {
    const dateIso = addDaysIso(input.startDateIso, i);
    const dt = new Date(`${dateIso}T12:00:00Z`);
    const dayName = GERMAN_WEEKDAYS[dt.getUTCDay()] || 'Tag';
    const cal = calByDate.get(dateIso);
    const scheduleType = resolveDayScheduleType(dateIso, workSchedule, cal?.dayScheduleType);
    const servings = Math.max(1, cal?.servings || input.preferences.servings || 1);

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

    // Optional cooked-component quick reheat slot
    const usableComponent =
      goals.includeBatchLeftovers || cal?.dayMode === 'quick_reheat'
        ? input.cookedComponents.find((c) => c.portionsRemaining > 0)
        : undefined;

    for (const slot of selectionOrder) {
      const maxMin = slotMaxMinutes(slot, scheduleType);
      const slotPool = poolBase.filter((r) => recipeMatchesSlot(r, slot));
      const candidates = slotPool.length > 0 ? slotPool : poolBase;

      const needProtein = goals.balanceDailyNutrients && slot.slotType === 'dinner' && dayProteinSum <= 3;
      const needVeggies = goals.balanceDailyNutrients && slot.slotType === 'dinner' && dayVeggieSum <= 3;
      const needCarbs = goals.balanceDailyNutrients && slot.slotType === 'dinner' && dayCarbsSum <= 2;

      const scored = candidates.map((rec) => {
        const analysis = analyzeRecipeIngredients(
          rec,
          input.inventory,
          input.offers,
          input.preferences,
          input.todayIso
        );
        let score = 0;

        // Time fit
        if (rec.prepMinutes <= maxMin) score += 18;
        else score -= (rec.prepMinutes - maxMin) * 1.4;

        // Schedule rule fit
        const isFree =
          scheduleType === 'free' ||
          scheduleType === 'homeoffice' ||
          scheduleType === 'flexible_focus';
        const desiredRule = isFree ? slot.freeDayRule : slot.workdayRule;
        if (desiredRule === 'simple' && (rec.isQuickSnack || rec.prepMinutes <= 8)) score += 14;
        if (desiredRule === 'quick' && rec.prepMinutes <= 15) score += 12;
        if (desiredRule === 'elaborate' && rec.prepMinutes >= 20) score += 9;

        // Lifestyle & focus support (e.g. coding / job-seeking / project days)
        if (scheduleType === 'flexible_focus') {
          if (
            goals.focusBatchMode &&
            (rec.cookingStyles?.includes('Meal-Prep geeignet') ||
              rec.servings >= 3 ||
              rec.prepMinutes <= 15)
          ) {
            score += 10;
          } else if (!goals.focusBatchMode && rec.prepMinutes >= 15) {
            score += 6;
          }
          if (rec.nutrients?.protein !== 'low' && rec.nutrients?.fiberVeggies !== 'low') {
            score += 5;
          }
        }

        // Pantry rescue & substitutions
        if (goals.prioritizePantry) {
          score += analysis.usedFromPantry.length * 6;
          for (const u of analysis.usedFromPantry) {
            if (urgentSet.has(u.toLowerCase())) score += 10;
          }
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

        // Strict cheap-offer staple discipline: avoid forcing full-price buys of staples waiting for an offer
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

        // Budget awareness (+ extra discipline in tightBudgetMode)
        if (goals.tightBudgetMode) {
          if (analysis.estimatedExtraCostEur === 0) score += 15;
          else if (analysis.estimatedExtraCostEur <= 1.5) score += 9;
          else if (analysis.estimatedExtraCostEur > 3.0) {
            score -= (analysis.estimatedExtraCostEur - 3.0) * 6;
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

        // Variety penalty across recent picks & explicit avoid list
        const recentIdx = recentRecipeIds.lastIndexOf(rec.id);
        if (recentIdx >= 0) {
          const dist = recentRecipeIds.length - recentIdx;
          if (dist <= 3) score -= 32;
          else if (dist <= 6) score -= 14;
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
      const rec = winner.rec;
      const analysis = winner.analysis;

      recentRecipeIds.push(rec.id);
      dayProteinSum += levelToNum(rec.nutrients?.protein);
      dayVeggieSum += levelToNum(rec.nutrients?.fiberVeggies);
      dayCarbsSum += levelToNum(rec.nutrients?.carbsEnergy);

      for (const om of analysis.matchedOffers) {
        totalUsedOffers += 1;
        if (om.distanceIsStale) hasStaleDistances = true;
        if (om.isStaleOffer) hasStaleOffersUsed = true;
      }

      const whyGood = buildWhyGoodForSlot(
        slot,
        scheduleType,
        rec,
        analysis.usedFromPantry,
        analysis.matchedOffers,
        { needProtein, needVeggies, needCarbs }
      );

      let title = rec.title;
      let prepTime = rec.prepTime;
      let prepMinutes = rec.prepMinutes;
      let costEur = analysis.estimatedExtraCostEur;
      let storeHint = analysis.bestStoreHint;
      let whyFinal = whyGood;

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
        usedFromPantry: analysis.usedFromPantry,
        buyItems: analysis.buyItems,
        ingredientDetails: analysis.details,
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

  const totalCost = Math.round(days.reduce((s, d) => s + d.estimatedCostEur, 0) * 100) / 100;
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

  return {
    weekKey: input.startDateIso.slice(0, 10),
    weekSummary: `${daysCount}-Tage-Plan (${days.filter((d) => d.slots && d.slots.length > 0).length} aktive Tage · ${slotConfigs.length} Essenszeiten) — geschätzt ${totalCost.toFixed(2).replace('.', ',')} € von ${planBudgetEur.toFixed(0)} € Budget.${waitingStapleNames.length > 0 ? ` ${waitingStapleNames.length} Grundzutat(en) warten auf ein Angebot.` : ''}`,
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
