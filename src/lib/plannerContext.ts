import {
  computeNormalizedUnitPrice,
  diffDaysIso,
  isNonFoodOfferCategory,
  rankRescueRecipes,
} from './domain';
import { DEFAULT_MEAL_SLOTS, isOfferStale } from './plannerLogic';
import {
  getStorePlaceMeta,
  recipeMatchesDietaryTags,
  recipeMatchesEquipment,
} from './smartPlanner';
import { isShelfStableNonCriticalItem } from './stock';
import { RECIPE_CATALOG } from './seedData';
import { findMatchingExclusions, isExclusionActiveOn } from './tasteLearning';
import type {
  CalendarDayEntry,
  CookedComponent,
  ExcludedRule,
  InventoryItem,
  MealPlan,
  MealPlanDay,
  UserPreferences,
  WeeklyOffer,
} from './types';

export interface CompactInventoryHint {
  name: string;
  quantity: number;
  amount: string;
  status: InventoryItem['status'];
  expiresAt: string;
  daysLeft: number | null;
  category: string;
  openCount: number;
}

export interface CompactOfferHint {
  store: string;
  product: string;
  price: number;
  unit: string;
  unitPriceLabel?: string;
  isFavoriteStore?: boolean;
  distanceKm?: number;
  distanceIsStale?: boolean;
  isStaleOffer?: boolean;
}

export interface CompactRecipeIdeaHint {
  title: string;
  prepMinutes: number;
  urgentHits: string[];
  openHits: string[];
  missingIngredients: string[];
}

export interface OptimizedPlanContext {
  urgentInventory: CompactInventoryHint[];
  lockedCalendarDays: Array<{ dateIso: string; dayMode: string; reason: string }>;
  activeExclusions: string[];
  relevantOffers: CompactOfferHint[];
  preScoredIdeas: CompactRecipeIdeaHint[];
  enabledSlots: Array<{ label: string; time: string; slotType: string }>;
  favoritePlaces: Array<{ store: string; distanceKm?: number; distanceIsStale: boolean }>;
  availableComponents: Array<{
    name: string;
    portionsRemaining: number;
    storage: string;
    expiresAt: string;
  }>;
  dietaryTags: string[];
  favoriteDairyMilk: string[];
  favoriteCheeses: string[];
  occasionRules: Array<{ product: string; occasion: string }>;
}

export interface OptimizePlanInput {
  todayIso: string;
  mealPlan: MealPlan;
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  excludedRules: ExcludedRule[];
  calendarDays: CalendarDayEntry[];
  cookedComponents: CookedComponent[];
  equipment?: Record<string, boolean>;
  userWish?: string;
}

function isRuleExclusionText(text: string, activeTerms: string[]): boolean {
  const low = text.toLowerCase();
  return activeTerms.some((term) => term.length >= 2 && low.includes(term));
}

/**
 * Deterministic pre-processor that cuts LLM token load and prevents hallucinations:
 * 1) Scores & sorts inventory by actual daysLeft + opened units (top 28 items).
 * 2) Locks `away` / `eating_out` calendar days before prompting.
 * 3) Filters out non-food offers, excluded ingredients/dislikes, and normalizes unit prices (top 14).
 * 4) Pre-computes top 5 pantry-rescuing recipe ideas as concrete anchors.
 */
export function prepareOptimizedPlanContext(ctx: OptimizePlanInput): OptimizedPlanContext {
  const hardRules = ctx.excludedRules.filter((r) => r.mode !== 'max_per_week');
  const activeExclusions = Array.from(
    new Set([
      ...hardRules
        .filter((r) => isExclusionActiveOn(r, ctx.todayIso))
        .map((r) => r.itemName.trim())
        .filter(Boolean),
      ...(ctx.preferences.dislikes || '')
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2),
    ])
  );
  const activeLower = activeExclusions.map((t) => t.toLowerCase());

  const scoredInventory = ctx.inventory
    .map((item) => {
      const daysLeft = item.expiresAt ? diffDaysIso(item.expiresAt, ctx.todayIso) : null;
      const openCount = item.stock?.openUnits?.length ?? 0;
      const nonCritical = isShelfStableNonCriticalItem(item);
      let score = 0;
      if (!nonCritical) {
        if (item.status === 'Kritisch (1-2 Tage)') score += 100;
        else if (item.status === 'Bald (diese Woche)') score += 50;
        if (daysLeft !== null && daysLeft <= 2) score += 80;
        else if (daysLeft !== null && daysLeft <= 7) score += 35;
        if (openCount > 0) score += 45;
      } else if (openCount > 0) {
        score += 5;
      }
      if (item.category === 'Haushalt & Drogerie' || item.category === 'Küche & Non-Food') score -= 90;
      return {
        score,
        nonCritical,
        hint: {
          name: item.name,
          quantity: item.quantity,
          amount: item.amount,
          status: nonCritical ? 'Vorrat (haltbar)' : item.status,
          expiresAt: item.expiresAt,
          daysLeft,
          category: item.category,
          openCount,
        } satisfies CompactInventoryHint,
      };
    })
    .filter((entry) => entry.score >= -20)
    .sort((a, b) => b.score - a.score)
    .slice(0, 28)
    .map((entry) => entry.hint);

  const lockedCalendarDays = ctx.calendarDays
    .filter(
      (c) => c.skipStorageConsumption || c.dayMode === 'away' || c.dayMode === 'eating_out'
    )
    .map((c) => ({
      dateIso: c.dateIso,
      dayMode: c.dayMode,
      reason: c.note?.trim() || (c.dayMode === 'away' ? 'Abwesend / kein Kochen' : 'Auswärts essen'),
    }));

  const pantryNamesLow = ctx.inventory.map((i) => i.name.toLowerCase());
  const selectedStoresLow = ctx.preferences.selectedStores.map((s) => s.toLowerCase());
  const staleDays = ctx.preferences.offersStaleAfterDays ?? 7;

  const relevantOffers = ctx.offers
    .filter((o) => !isNonFoodOfferCategory(o.offerCategory))
    .filter((o) => !isRuleExclusionText(`${o.product} ${o.note || ''}`, activeLower))
    .map((o) => {
      const pLow = o.product.toLowerCase();
      const storePreferred = selectedStoresLow.some((s) => o.store.toLowerCase().includes(s));
      const alreadyStocked = pantryNamesLow.some((n) => pLow.includes(n) || n.includes(pLow));
      const unitInfo = computeNormalizedUnitPrice(o.price, o.unit, o.product, o.basePrice);
      const place = getStorePlaceMeta(o.store, ctx.preferences.storePlaces);
      const staleOffer = isOfferStale(o, ctx.todayIso, staleDays);
      let rank = 0;
      if (o.offerCategory === 'Kochen') rank += 20;
      if (storePreferred) rank += 12;
      if (place.isFavorite) rank += 14;
      if (typeof place.distanceKm === 'number') rank -= place.distanceKm;
      if (!alreadyStocked) rank += 8;
      if (o.originalPrice && o.originalPrice > o.price) rank += 5;
      if (staleOffer) rank -= 25;
      return {
        rank,
        hint: {
          store: o.store,
          product: o.product,
          price: o.price,
          unit: o.unit,
          unitPriceLabel: unitInfo?.label,
          isFavoriteStore: place.isFavorite,
          distanceKm: place.distanceKm,
          distanceIsStale: place.distanceIsStale,
          isStaleOffer: staleOffer,
        } satisfies CompactOfferHint,
      };
    })
    .sort((a, b) => b.rank - a.rank || a.hint.price - b.hint.price)
    .slice(0, 12)
    .map((entry) => entry.hint);

  const urgentNames = scoredInventory
    .filter((i) => !isShelfStableNonCriticalItem(i) && (i.status === 'Kritisch (1-2 Tage)' || i.openCount > 0))
    .slice(0, 4)
    .map((i) => i.name)
    .join(' ');
  const combinedWish = [ctx.userWish || '', urgentNames].filter(Boolean).join(' ');

  const eligibleCatalog = RECIPE_CATALOG.filter(
    (rec) =>
      recipeMatchesDietaryTags(rec, ctx.preferences.dietaryTags) &&
      recipeMatchesEquipment(rec, ctx.equipment)
  );
  const ranked = rankRescueRecipes(
    eligibleCatalog.length > 0 ? eligibleCatalog : RECIPE_CATALOG,
    ctx.inventory,
    ctx.preferences.diet,
    hardRules,
    combinedWish,
    ctx.todayIso,
    {
      preferredFoods: ctx.preferences.preferredFoods,
      cuisines: ctx.preferences.cuisines,
      cookingStyles: ctx.preferences.cookingStyles,
      preferredSpice: ctx.preferences.spiceLevel,
      prioritizeOpened: true,
    }
  );

  const preScoredIdeas: CompactRecipeIdeaHint[] = ranked.slice(0, 5).map((r) => ({
    title: r.recipe.title,
    prepMinutes: r.recipe.prepMinutes,
    urgentHits: r.urgentHits,
    openHits: r.openHits,
    missingIngredients: r.recipe.missingIngredients.slice(0, 4),
  }));

  const availableComponents = ctx.cookedComponents
    .filter((c) => c.portionsRemaining > 0)
    .slice(0, 8)
    .map((c) => ({
      name: c.name,
      portionsRemaining: c.portionsRemaining,
      storage: c.storage,
      expiresAt: c.expiresAt,
    }));

  const enabledSlots = (
    ctx.preferences.mealSlots && ctx.preferences.mealSlots.length > 0
      ? ctx.preferences.mealSlots
      : DEFAULT_MEAL_SLOTS
  )
    .filter((s) => s.enabled)
    .map((s) => ({ label: s.label, time: s.time, slotType: s.slotType }));

  const favoritePlaces = Object.values(ctx.preferences.storePlaces ?? {})
    .filter((p) => p.isFavorite)
    .map((p) => ({
      store: p.store,
      distanceKm: p.distanceKm,
      distanceIsStale: p.distanceIsStale,
    }));

  return {
    urgentInventory: scoredInventory.slice(0, 22),
    lockedCalendarDays,
    activeExclusions,
    relevantOffers,
    preScoredIdeas,
    enabledSlots,
    favoritePlaces,
    availableComponents,
    dietaryTags: ctx.preferences.dietaryTags ?? [],
    favoriteDairyMilk: ctx.preferences.favoriteDairyMilk ?? [],
    favoriteCheeses: ctx.preferences.favoriteCheeses ?? [],
    occasionRules: (ctx.preferences.occasionRules ?? [])
      .filter((r) => r.enabled)
      .map((r) => ({ product: r.product, occasion: r.occasion })),
  };
}

/**
 * Deterministic post-validator for LLM-proposed meal plan days:
 * - Enforces `away` / `eating_out` calendar locks (clears mealTitle & buyItems)
 * - Replaces meals that accidentally hit excludedRules or dislikes
 * - Strips buyItems that are already sufficiently stocked in inventory
 */
export function validateProposedPlanDays(
  proposedDays: MealPlanDay[] | undefined,
  ctx: OptimizePlanInput
): MealPlanDay[] | undefined {
  if (!Array.isArray(proposedDays) || proposedDays.length === 0) return proposedDays;

  const calByDate = new Map(ctx.calendarDays.map((c) => [c.dateIso, c]));
  const stockedTokens = ctx.inventory
    .filter((i) => i.quantity >= 1)
    .map((i) => i.name.trim().toLowerCase())
    .filter((n) => n.length >= 3);

  const dislikeTerms = (ctx.preferences.dislikes || '')
    .split(/[,;\n]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 3);

  const hardRules = ctx.excludedRules.filter((r) => r.mode !== 'max_per_week');
  const eligibleCatalog = RECIPE_CATALOG.filter(
    (rec) =>
      recipeMatchesDietaryTags(rec, ctx.preferences.dietaryTags) &&
      recipeMatchesEquipment(rec, ctx.equipment)
  );
  const safeRecipes = rankRescueRecipes(
    eligibleCatalog.length > 0 ? eligibleCatalog : RECIPE_CATALOG,
    ctx.inventory,
    ctx.preferences.diet,
    hardRules,
    '',
    ctx.todayIso,
    {
      preferredFoods: ctx.preferences.preferredFoods,
      cuisines: ctx.preferences.cuisines,
      cookingStyles: ctx.preferences.cookingStyles,
      preferredSpice: ctx.preferences.spiceLevel,
      prioritizeOpened: true,
    }
  );

  let fallbackCursor = 0;

  return proposedDays.map((day) => {
    const cal = day.dateIso ? calByDate.get(day.dateIso) : undefined;
    if (cal && (cal.skipStorageConsumption || cal.dayMode === 'away' || cal.dayMode === 'eating_out')) {
      return {
        ...day,
        mealTitle: '',
        prepTime: '',
        estimatedCostEur: 0,
        storeHint: '',
        usedFromPantry: [],
        buyItems: [],
        note: cal.note || 'Auswärts / kein Kochen geplant',
      };
    }

    const textsToCheck = [
      day.mealTitle || '',
      day.note || '',
      ...(Array.isArray(day.usedFromPantry) ? day.usedFromPantry : []),
      ...(Array.isArray(day.buyItems) ? day.buyItems : []),
    ];
    const hitsExclusion = findMatchingExclusions(textsToCheck, hardRules, ctx.todayIso).length > 0;
    const hitsDislike = dislikeTerms.some((term) =>
      textsToCheck.some((t) => t.toLowerCase().includes(term))
    );

    if ((hitsExclusion || hitsDislike) && safeRecipes.length > 0) {
      const replacement = safeRecipes[fallbackCursor % safeRecipes.length].recipe;
      fallbackCursor += 1;
      return {
        ...day,
        mealTitle: replacement.title,
        prepTime: replacement.prepTime,
        servings: Math.max(1, day.servings || ctx.preferences.servings || 1),
        estimatedCostEur: replacement.estimatedExtraCostEur,
        storeHint: replacement.missingIngredients.length === 0 ? 'Vorrat' : day.storeHint || 'Rewe',
        usedFromPantry: replacement.usedIngredients.slice(0, 4),
        buyItems: replacement.missingIngredients.slice(0, 4),
        note: 'Automatisch an Ausschlussregeln angepasst',
      };
    }

    const rawBuy = Array.isArray(day.buyItems) ? day.buyItems : [];
    const filteredBuy = rawBuy.filter((ing) => {
      const low = ing.trim().toLowerCase();
      if (!low) return false;
      // Only remove if an exact or strong core ingredient already sits in stocked pantry
      return !stockedTokens.some((tok) => tok === low || (tok.length >= 5 && low === tok));
    });

    return {
      ...day,
      servings: Math.max(1, Number(day.servings) || ctx.preferences.servings || 1),
      estimatedCostEur: Math.max(0, Number(day.estimatedCostEur) || 0),
      usedFromPantry: Array.isArray(day.usedFromPantry) ? day.usedFromPantry : [],
      buyItems: filteredBuy,
    };
  });
}
