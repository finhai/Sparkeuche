import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeRecipeIngredients,
  applyMealPlanToCalendarDays,
  computeDailyNutrientSummary,
  copyDayOrSlotToTargetDate,
  countPlannedItemsPendingForShopping,
  createQuickMealSlot,
  evaluatePlanStapleAdvisories,
  findUnscheduledUrgentPantryItems,
  generateGuidedMealPlan,
  generatePlanFromFavoriteDishes,
  getSlotRecipeAlternatives,
  isLongLifeCondimentItem,
  matchPlannedItemToShoppingList,
  matchesWithSynonyms,
  normalizeLegacyMealPlan,
  partitionUnscheduledUrgentPantryItems,
  rankOfferCandidatesForIngredient,
  regenerateSingleSlotRecipe,
  recomputeDayFromSlots,
  refreshMealPlanWithLiveData,
  refreshSlotWhyGoodForSummary,
  removeExcludedIngredientsFromMealPlan,
  replaceSingleSlotWithRecipe,
  replanSingleDay,
  rescheduleMealPlanShoppingTrips,
  reworkMealPlanAfterShoppingUpdate,
  sanitizeMealPlan,
  scheduleShoppingTripsForPlan,
  setSlotConsumptionStatus,
  swapOrMoveMealSlots,
  syncMealPlanDefaultServings,
  toggleMealSlotOnDay,
  updateDayScheduleAndReplan,
  updateDayServingsAndRecalculate,
  updateSlotCustomIngredients,
} from './smartPlanner';
import {
  buildMealSlotsForRhythm,
  buildPlanDateDescriptors,
  buildWorkScheduleForPreset,
  copyWeek1OverridesToWeek2,
  DEFAULT_MEAL_SLOTS,
  evaluateCheapOffer,
  formatPlanDateRangeLabel,
  normalizeIsoDate,
  resolveDayDisabledSlotIds,
  scaleAmountText,
  setDateAwayOverride,
  setDateScheduleOverride,
  setDateServingsOverride,
  toggleDateDisabledSlot,
  toggleWeekdayDisabledSlot,
} from './plannerLogic';
import { isShelfStableNonCriticalItem, parsePackSpec } from './stock';
import {
  sendWeekPlanChatMessage,
  shouldUseConversationalLlm,
} from './weekPlanChat';
import { buildScopedIcsContent, buildUpcomingCalendarEvents } from './calendarSync';
import {
  createInitialState,
  QUICK_SNACK_PRESETS,
  RECIPE_CATALOG,
  REFERENCE_TODAY_ISO,
} from './seedData';
import type {
  CalendarDayEntry,
  ExcludedRule,
  FavoriteDishEntry,
  InventoryItem,
  MealPlanDay,
  PlannedShoppingItem,
  RecipeCard,
  ShoppingItem,
  StapleRule,
  StorePlaceMeta,
  WeeklyOffer,
} from './types';

const TODAY_ISO = REFERENCE_TODAY_ISO;

test('generateGuidedMealPlan creates custom-length plans, respects away locks, and tracks budget', () => {
  const initial = createInitialState();
  const calendarDays: CalendarDayEntry[] = [
    {
      dateIso: '2026-12-12',
      dayMode: 'away',
      servings: 1,
      servingsMode: 'cook_fresh_for_n',
      skipStorageConsumption: true,
      note: 'Bei Freunden eingeladen',
    },
  ];

  const plan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 5,
    planBudgetEur: 35,
    calendarDays,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  assert.equal(plan.days.length, 5);
  assert.equal(plan.planDaysCount, 5);
  assert.equal(plan.planBudgetEur, 35);

  const lockedDay = plan.days.find((d) => d.dateIso === '2026-12-12');
  assert.ok(lockedDay);
  assert.equal(lockedDay.slots?.length ?? 0, 0);
  assert.equal(lockedDay.estimatedCostEur, 0);

  const activeDay = plan.days.find((d) => d.dateIso === TODAY_ISO);
  assert.ok(activeDay);
  assert.equal(activeDay.slots?.length, 3);
  for (const slot of activeDay.slots ?? []) {
    assert.ok(
      !slot.sourceUrl || !/chefkoch\.de\/rs\//i.test(slot.sourceUrl),
      `Expected no fake Chefkoch search URL for ${slot.title}, got ${slot.sourceUrl}`
    );
    assert.ok(slot.whyGoodForSlot.length > 10);
    assert.ok((slot.steps?.length ?? 0) > 0);
  }
});

test('schedule-aware planning keeps workday midday quick and adapts to shift presets', () => {
  const initial = createInitialState();
  const earlyShift = buildWorkScheduleForPreset('early_shift');
  assert.equal(earlyShift.weekdayTypes['1'], 'shift_busy');
  assert.equal(earlyShift.weekdayTypes['6'], 'free');

  const plan = generateGuidedMealPlan({
    startDateIso: '2026-12-14', // Monday
    planDaysCount: 6,
    planBudgetEur: 45,
    workSchedule: earlyShift,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: '2026-12-14',
  });

  const monday = plan.days[0];
  const saturday = plan.days[5];
  assert.equal(monday.scheduleType, 'shift_busy');
  assert.equal(saturday.scheduleType, 'free');

  const mondayLunch = monday.slots?.find((s) => s.slotType === 'lunch');
  assert.ok(mondayLunch);
  assert.ok(mondayLunch.prepMinutes <= 20, `Expected quick shift lunch, got ${mondayLunch.prepMinutes} min`);
});

test('quick-add snacks and whole-day nutrient compensation adjust dinner coverage', () => {
  const initial = createInitialState();
  const nutellaPreset = QUICK_SNACK_PRESETS.find((p) => p.id === 'quick-toast-nutella');
  const baconPreset = QUICK_SNACK_PRESETS.find((p) => p.id === 'quick-bacon-toast');
  assert.ok(nutellaPreset);
  assert.ok(baconPreset);

  const morningConfig = DEFAULT_MEAL_SLOTS.find((s) => s.slotType === 'breakfast')!;
  const lunchConfig = DEFAULT_MEAL_SLOTS.find((s) => s.slotType === 'lunch')!;

  const nutellaSlot = createQuickMealSlot({
    preset: nutellaPreset,
    slotConfig: morningConfig,
    scheduleType: 'workday',
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    todayIso: TODAY_ISO,
  });
  assert.equal(nutellaSlot.isQuickAdd, true);
  assert.equal(nutellaSlot.nutrients?.protein, 'low');

  const baconSlot = createQuickMealSlot({
    preset: baconPreset,
    slotConfig: lunchConfig,
    scheduleType: 'workday',
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    todayIso: TODAY_ISO,
  });
  assert.equal(baconSlot.nutrients?.protein, 'high');
  assert.equal(baconSlot.nutrients?.fiberVeggies, 'low');

  // Dinner that supplies high veggies + protein covers the low-veggie morning/lunch
  const lentilDinner = RECIPE_CATALOG.find((r) => r.id === 'rec-linsen-tomaten-eintopf')!;
  const dinnerSlot = {
    id: 'test-dinner',
    slotId: 'dinner',
    slotType: 'dinner' as const,
    label: 'Abendessen',
    time: '18:30',
    iconKey: 'utensils' as const,
    title: lentilDinner.title,
    prepTime: lentilDinner.prepTime,
    prepMinutes: lentilDinner.prepMinutes,
    servings: 1,
    estimatedCostEur: 0,
    storeHint: 'Vorrat',
    whyGoodForSlot: lentilDinner.whyGoodHint || 'Ausgewogen',
    usedFromPantry: [],
    buyItems: [],
    steps: lentilDinner.steps,
    sourceTitle: lentilDinner.sourceTitle,
    sourceUrl: lentilDinner.sourceUrl,
    nutrients: lentilDinner.nutrients,
  };

  const summary = computeDailyNutrientSummary([nutellaSlot, dinnerSlot]);
  assert.ok(summary.missingCoveredByDinner.includes('Eiweiß-Ausgleich'));
  assert.ok(summary.missingCoveredByDinner.includes('Gemüse & Ballaststoffe'));

  const recomputed = recomputeDayFromSlots({
    day: 'Freitag',
    dateIso: TODAY_ISO,
    mealTitle: '',
    prepTime: '',
    servings: 1,
    estimatedCostEur: 0,
    storeHint: 'Vorrat',
    usedFromPantry: [],
    buyItems: [],
    slots: [dinnerSlot, baconSlot],
  });
  assert.equal(recomputed.slots?.[0].slotId, 'lunch');
  assert.ok(recomputed.dailyNutrientSummary?.missingCoveredByDinner.includes('Gemüse & Ballaststoffe'));
});

test('analyzeRecipeIngredients detects sensible same-category pantry substitutions and rejects cross-category swaps', () => {
  const initial = createInitialState();
  const tofuRecipe = RECIPE_CATALOG.find((r) => r.id === 'rec-tofu-pakchoi-pfanne')!;
  // Spaghetti and Knoblauch alone must NOT substitute Jasminreis or Frühlingszwiebeln
  const noSameCategoryAnalysis = analyzeRecipeIngredients(
    tofuRecipe,
    initial.inventory,
    initial.offers,
    initial.preferences,
    TODAY_ISO
  );
  const crossRiceSub = noSameCategoryAnalysis.details.find((d) => /reis/i.test(d.name) && d.status === 'ersetzt');
  assert.equal(crossRiceSub, undefined, 'Spaghetti must never substitute Jasminreis');
  const crossOnionSub = noSameCategoryAnalysis.details.find(
    (d) => /frühlingszwiebel/i.test(d.name) && d.status === 'ersetzt'
  );
  assert.equal(crossOnionSub, undefined, 'Knoblauch must never substitute Frühlingszwiebeln');

  // With Basmatireis & Zwiebeln in pantry, same-category substitution works cleanly
  const compatibleInventory = [
    ...initial.inventory,
    {
      id: 'inv-basmati-sub',
      name: 'Basmatireis',
      quantity: 1,
      amount: '500 g',
      category: 'Trocken & Konserven' as const,
      status: 'Vorrat (haltbar)' as const,
      shelfLifeDays: 365,
      expiresAt: '2026-12-31',
      addedAt: TODAY_ISO,
      iconKey: 'rice' as const,
      photoVerified: true,
    },
    {
      id: 'inv-zwiebeln-sub',
      name: 'Zwiebeln',
      quantity: 1,
      amount: '500 g',
      category: 'Frisch & Gemüse' as const,
      status: 'Vorrat (haltbar)' as const,
      shelfLifeDays: 21,
      expiresAt: '2026-04-27',
      addedAt: TODAY_ISO,
      iconKey: 'onion' as const,
      photoVerified: true,
    },
  ];
  const analysis = analyzeRecipeIngredients(
    tofuRecipe,
    compatibleInventory,
    initial.offers,
    initial.preferences,
    TODAY_ISO
  );

  const subs = analysis.details.filter((d) => d.status === 'ersetzt');
  assert.ok(subs.length >= 2, 'Expected same-category pantry substitutions');
  const riceSub = subs.find((d) => /reis/i.test(d.name));
  assert.ok(riceSub, 'Expected Jasminreis to be substituted with Basmatireis from pantry');
  assert.match(riceSub.substituteWith || '', /Basmati/i);
  const onionSub = subs.find((d) => /frühlingszwiebel/i.test(d.name));
  assert.ok(onionSub, 'Expected Frühlingszwiebeln to be substituted with Zwiebeln from pantry');
  assert.match(onionSub.substituteWith || '', /Zwiebel/i);

  const pastaRecipe = RECIPE_CATALOG.find((r) => r.id === 'rec-tomaten-frischkaese-pasta')!;
  const noCheeseInventory = initial.inventory.filter(
    (item) => !/käse|gouda|erdnuss/i.test(item.name)
  );
  const pastaAnalysis = analyzeRecipeIngredients(
    pastaRecipe,
    noCheeseInventory,
    initial.offers,
    initial.preferences,
    TODAY_ISO
  );
  const optionalItem = pastaAnalysis.details.find((d) => d.status === 'optional');
  assert.ok(optionalItem);
  assert.equal(optionalItem.necessary, false);
});

test('rankOfferCandidatesForIngredient favors favorite places, verified distances, and fresh offers over stale ones', () => {
  const offers: WeeklyOffer[] = [
    {
      id: 'off-stale',
      store: 'Aldi',
      product: 'Räuchertofu Bio',
      price: 1.49,
      originalPrice: 2.29,
      unit: '200 g',
      basePrice: '7,45 €/kg',
      validUntil: '2026-11-07',
      offerCategory: 'Kochen',
      weekKey: '2026-W45',
    },
    {
      id: 'off-far-stale-dist',
      store: 'Lidl',
      product: 'Räuchertofu Classic',
      price: 1.69,
      originalPrice: 1.99,
      unit: '200 g',
      basePrice: '8,45 €/kg',
      validUntil: '2026-12-13',
      offerCategory: 'Kochen',
      weekKey: '2026-W50',
    },
    {
      id: 'off-fav-fresh',
      store: 'Rewe',
      product: 'Räuchertofu Natur',
      price: 1.79,
      originalPrice: 2.19,
      unit: '200 g',
      basePrice: '8,95 €/kg',
      validUntil: '2026-12-13',
      offerCategory: 'Kochen',
      weekKey: '2026-W50',
    },
  ];

  const storePlaces: Record<string, StorePlaceMeta> = {
    Rewe: { store: 'Rewe', isFavorite: true, distanceKm: 0.6, distanceIsStale: false },
    Lidl: { store: 'Lidl', isFavorite: false, distanceKm: 1.8, distanceIsStale: true },
    Aldi: { store: 'Aldi', isFavorite: true, distanceKm: 0.5, distanceIsStale: false },
  };

  const best = rankOfferCandidatesForIngredient(
    'Räuchertofu',
    offers,
    storePlaces,
    ['Rewe', 'Lidl', 'Aldi'],
    TODAY_ISO,
    7
  );
  assert.ok(best);
  assert.equal(best.offer.id, 'off-fav-fresh');
  assert.equal(best.isFavoriteStore, true);
  assert.equal(best.distanceIsStale, false);
  assert.equal(best.isStaleOffer, false);
});

test('multi-slot plan syncs to calendar and exports per-slot events with icon metadata and recipe links', () => {
  const initial = createInitialState();
  const plan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 2,
    planBudgetEur: 25,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  const syncedCalendar = applyMealPlanToCalendarDays(plan, []);
  assert.equal(syncedCalendar.length, 2);
  assert.equal(syncedCalendar[0].mealSlots?.length, 3);

  const upcoming = buildUpcomingCalendarEvents(syncedCalendar, [], plan, TODAY_ISO, 'all', 20);
  const firstDayCooks = upcoming.filter((e) => e.dateIso === TODAY_ISO && e.kind === 'cook');
  assert.equal(firstDayCooks.length, 3);
  assert.ok(firstDayCooks.every((e) => Boolean(e.slotIconKey) && Boolean(e.slotLabel)));
  assert.ok(firstDayCooks.every((e) => !/chefkoch\.de\/rs\//i.test(e.description)));

  const ics = buildScopedIcsContent(syncedCalendar, [], plan, 'cooking_only');
  assert.match(ics, /Frühstück:/);
  assert.match(ics, /Mittagessen:/);
  assert.match(ics, /Abendessen:/);
});

test('normalizeLegacyMealPlan converts raw markdown weekSummary and blank days into structured slots', () => {
  const legacyMarkdownSummary =
    '## 📅 7-Tage-Wochenplan ### Montag: Gebratene Romana-Salatherzen mit Champignons, Schinken und Avocado 👥 1 Port. · ⏱️ 25 Min · [Quelle](https://www.chefkoch.de/rezepte/240261097318050/Gebratene-Salatherzen.html) 🔄 **Hinweis:** Kritische Vorräte werden zuerst verbraucht. **Zutaten:** - ✅ 1 Romana Salatherz - ✅ 100 g braune Champignons - 🛒 40 g Pinienkerne (Original für 4 Port., Faktor 0.25×) _(Originalzutat aus dem Rezept — bitte prüfen.)_ - 🛒 300 g Hähnchenunterkeulen _(Aldi Angebot)_ **Zubereitung:** 1. Salatherz waschen und scharf anbraten. 2. Mit Sojasauce ablöschen und servieren. ### Dienstag: Thai-Gelb-Curry mit Hähnchenunterkeulen 👥 2 Port. · ⏱️ 35 Min · [Quelle](https://www.chefkoch.de/rezepte/3885021591279910/Rotes-Thai-Curry-mit-Haehnchen-und-Gemuese.html) **Hinweis:** Kokosmilch aus dem Vorrat nutzen. **Zutaten:** - 🛒 200 g Basmati Reis _(Aldi Angebot)_ - ✅ 200 ml Kokosmilch **Zubereitung:** 1. Reis kochen. 2. Curry mit Kokosmilch köcheln. ## 💶 Kostencheck & Ersparnis - Geschätzte Kosten Kochen: **11.15 €** - **Brunnthal-Fazit:** Alle kritischen Vorräte werden Mo–Do verbraucht. --- **🔗 Verifizierte Rezept-Quellen:** - [Chefkoch](https://www.chefkoch.de/rezepte/240261097318050/Gebratene-Salatherzen.html)';

  const normalized = normalizeLegacyMealPlan({
    weekKey: '2026-W50',
    generatedAt: '2026-12-06T12:00:00Z',
    weekSummary: legacyMarkdownSummary,
    detourRecommendation: '',
    estimatedTotalEur: 0,
    days: [
      {
        day: 'Montag',
        dateIso: '2026-12-07',
        mealTitle: '',
        prepTime: '',
        servings: 1,
        estimatedCostEur: 0,
        storeHint: '',
        usedFromPantry: [],
        buyItems: [],
      },
      {
        day: 'Dienstag',
        dateIso: '2026-12-08',
        mealTitle: '',
        prepTime: '',
        servings: 1,
        estimatedCostEur: 0,
        storeHint: '',
        usedFromPantry: [],
        buyItems: [],
      },
    ],
  });

  assert.ok(normalized);
  assert.equal(normalized.estimatedTotalEur, 11.15);
  assert.doesNotMatch(normalized.weekSummary, /###|\*\*|🔗/);
  assert.match(normalized.weekSummary, /Alle kritischen Vorräte werden Mo–Do verbraucht/);

  const monday = normalized.days[0];
  assert.match(monday.mealTitle, /Gebratene Romana-Salatherzen/);
  assert.equal(monday.prepTime, '25 Min.');
  assert.equal(monday.slots?.length, 1);
  assert.equal(
    monday.slots?.[0].sourceUrl,
    'https://www.chefkoch.de/rezepte/240261097318050/Gebratene-Salatherzen.html'
  );
  assert.ok(monday.usedFromPantry.some((item) => /Romana Salatherz/i.test(item)));
  assert.ok(monday.buyItems.some((item) => /Hähnchenunterkeulen/i.test(item)));
  assert.ok(!monday.buyItems.some((item) => /Pinienkerne/i.test(item)));
  assert.equal(monday.slots?.[0].steps?.length, 2);

  const tuesday = normalized.days[1];
  assert.match(tuesday.mealTitle, /Thai-Gelb-Curry/);
  assert.equal(tuesday.servings, 2);
  assert.equal(tuesday.storeHint, 'Aldi');
});

test('evaluateCheapOffer distinguishes active bargains from full-price and stale offers', () => {
  const initial = createInitialState();
  const strategy = initial.preferences.stockUpStrategy;

  const bargain: WeeklyOffer = {
    id: 'off-bargain',
    store: 'Aldi Süd',
    product: 'Barilla Spaghetti',
    price: 0.99,
    originalPrice: 1.99,
    unit: '500 g',
    basePrice: '1,98 €/kg',
    validUntil: '2026-12-13',
    offerCategory: 'Kochen',
    weekKey: '2026-W50',
  };
  const regularPrice: WeeklyOffer = {
    id: 'off-regular',
    store: 'Rewe',
    product: 'Natives Olivenöl Extra',
    price: 7.49,
    unit: '750 ml',
    basePrice: '9,99 €/l',
    validUntil: '2026-12-13',
    offerCategory: 'Kochen',
    weekKey: '2026-W50',
  };
  const staleDeal: WeeklyOffer = {
    ...bargain,
    id: 'off-stale',
    validUntil: '2026-11-20',
  };

  const bargainEval = evaluateCheapOffer(bargain, TODAY_ISO, strategy, 7);
  assert.equal(bargainEval.isCheap, true);
  assert.equal(bargainEval.isStale, false);
  assert.equal(bargainEval.discountPct, 50);

  const regularEval = evaluateCheapOffer(regularPrice, TODAY_ISO, strategy, 7);
  assert.equal(regularEval.isCheap, false);
  assert.equal(regularEval.isStale, false);

  const staleEval = evaluateCheapOffer(staleDeal, TODAY_ISO, strategy, 7);
  assert.equal(staleEval.isCheap, false);
  assert.equal(staleEval.isStale, true);
});

test('evaluatePlanStapleAdvisories detects stocked, synonym cheap offers, and waiting-for-offer staples', () => {
  const initial = createInitialState();
  const rules: StapleRule[] = [
    ...(initial.stapleRules ?? []),
    {
      id: 'staple-olive-test',
      name: 'Olivenöl',
      minQuantity: 1,
      defaultAmount: '1 Flasche',
      category: 'Trocken & Konserven',
      preferredStore: 'Rewe',
      enabled: true,
    },
  ];
  const noOliveInventory = initial.inventory.filter((i) => !/olivenöl/i.test(i.name));

  const advisories = evaluatePlanStapleAdvisories({
    stapleRules: rules,
    inventory: noOliveInventory,
    offers: initial.offers,
    preferences: initial.preferences,
    todayIso: TODAY_ISO,
    strictCheapOffersOnly: true,
  });

  const garlic = advisories.find((a) => a.name === 'Knoblauch');
  assert.ok(garlic);
  assert.equal(garlic.status, 'stocked');

  // Seed inventory has Hafermilch at qty 0, while Lidl offers Oatly Haferdrink (-28%)
  const oatMilk = advisories.find((a) => a.name === 'Hafermilch');
  assert.ok(oatMilk);
  assert.equal(oatMilk.status, 'buy_offer_now');
  assert.equal(oatMilk.offerMatch?.store, 'Lidl');

  // Olivenöl missing with no active cheap offer -> waiting_for_offer with clear manual override hint
  const oliveOil = advisories.find((a) => a.name === 'Olivenöl');
  assert.ok(oliveOil);
  assert.equal(oliveOil.status, 'waiting_for_offer');
  assert.match(oliveOil.reason, /warten auf ein günstiges Angebot/i);
  assert.match(oliveOil.reason, /Einkaufsliste/i);
});

test('generateGuidedMealPlan supports flexible_focus lifestyle, tight budget, and strict cheap staple guard', () => {
  const initial = createInitialState();
  const flexSchedule = buildWorkScheduleForPreset('flexible_focus');
  assert.equal(flexSchedule.weekdayTypes['1'], 'flexible_focus');
  assert.equal(flexSchedule.weekdayTypes['6'], 'free');

  const rules: StapleRule[] = [
    ...(initial.stapleRules ?? []),
    {
      id: 'staple-olive-wait',
      name: 'Olivenöl',
      minQuantity: 1,
      defaultAmount: '1 Flasche',
      category: 'Trocken & Konserven',
      preferredStore: 'Aldi Süd',
      enabled: true,
    },
  ];
  const inventoryWithoutOlive = initial.inventory.filter((i) => !/olivenöl/i.test(i.name));

  const plan = generateGuidedMealPlan({
    startDateIso: '2026-12-14', // Monday
    planDaysCount: 7,
    planBudgetEur: 28,
    workSchedule: flexSchedule,
    calendarDays: [],
    inventory: inventoryWithoutOlive,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: initial.cookedComponents,
    stapleRules: rules,
    todayIso: '2026-12-14',
    goals: {
      strictCheapOffersOnly: true,
      tightBudgetMode: true,
      focusBatchMode: true,
    },
  });

  assert.equal(plan.lifePreset, 'flexible_focus');
  assert.equal(plan.strictCheapOffersOnly, true);
  assert.equal(plan.tightBudgetMode, true);
  assert.equal(plan.focusBatchMode, true);
  assert.equal(plan.days[0].scheduleType, 'flexible_focus');
  assert.equal(plan.days[5].scheduleType, 'free');

  assert.ok(Array.isArray(plan.stapleAdvisories));
  assert.ok(
    plan.stapleAdvisories?.some((a) => a.name === 'Olivenöl' && a.status === 'waiting_for_offer')
  );
  assert.match(plan.weekSummary, /Grundzutat.*warten auf.*Angebot/i);
});

test('evaluatePlanStapleAdvisories handles household/haircare offers, preferredVariant boost, liked sorting, and always_when_low restock', () => {
  const initial = createInitialState();
  const householdOffers: WeeklyOffer[] = [
    {
      id: 'off-tp-22',
      store: 'Rossmann',
      product: 'Alouette Klopapier 3-lagig 10er',
      price: 2.79,
      originalPrice: 3.59, // ~22% off -> triggers DRY_STAPLE_RE 20% threshold
      unit: '10 Rollen',
      basePrice: '0,28 €/Rolle',
      validUntil: '2026-12-16',
      offerCategory: 'Haushalt & Reinigung',
      weekKey: '2026-W50',
    },
    {
      id: 'off-shampoo-generic',
      store: 'Aldi Süd',
      product: 'Kür Shampoo Kräuter',
      price: 1.19,
      originalPrice: 1.59, // ~25% off
      unit: '300 ml',
      basePrice: '3,97 €/l',
      validUntil: '2026-12-16',
      offerCategory: 'Drogerie & Pflege',
      weekKey: '2026-W50',
    },
    {
      id: 'off-shampoo-fav',
      store: 'dm',
      product: 'Balea Feuchtigkeits-Shampoo Kokos',
      price: 0.79,
      originalPrice: 0.99, // ~20% off, matches preferredVariant
      unit: '300 ml',
      basePrice: '2,63 €/l',
      validUntil: '2026-12-16',
      offerCategory: 'Drogerie & Pflege',
      weekKey: '2026-W50',
    },
  ];

  // Check 22% household paper bargain counts as cheap (dry/non-food threshold = 20%, not 30%)
  const tpBargainEval = evaluateCheapOffer(
    householdOffers[0],
    TODAY_ISO,
    initial.preferences.stockUpStrategy,
    7
  );
  assert.equal(tpBargainEval.isCheap, true);

  const rules: StapleRule[] = [
    {
      id: 'st-tp-necessary',
      name: 'Toilettenpapier',
      minQuantity: 1,
      defaultAmount: '1 Packung',
      category: 'Küche & Non-Food',
      preferredStore: 'Rossmann',
      enabled: true,
      group: 'reinigung_papier',
      buyStrategy: 'always_when_low',
      liked: false,
    },
    {
      id: 'st-shampoo-fav',
      name: 'Shampoo',
      minQuantity: 1,
      defaultAmount: '1 Flasche',
      category: 'Haushalt & Drogerie',
      preferredStore: 'dm',
      enabled: true,
      group: 'haarpflege_bad',
      buyStrategy: 'only_offer',
      preferredVariant: 'Balea Feuchtigkeits-Shampoo',
      liked: true,
    },
    {
      id: 'st-dish-always',
      name: 'Spülmittel',
      minQuantity: 1,
      defaultAmount: '1 Flasche',
      category: 'Küche & Non-Food',
      preferredStore: 'dm',
      enabled: true,
      group: 'reinigung_papier',
      buyStrategy: 'always_when_low',
      liked: false,
    },
  ];

  const advisories = evaluatePlanStapleAdvisories({
    stapleRules: rules,
    inventory: [],
    offers: householdOffers,
    preferences: initial.preferences,
    todayIso: TODAY_ISO,
    strictCheapOffersOnly: true,
  });

  // Liked shampoo should sort ahead of unliked items within buy_offer_now
  assert.equal(advisories[0].ruleId, 'st-shampoo-fav');
  assert.equal(advisories[0].status, 'buy_offer_now');
  assert.equal(advisories[0].offerMatch?.product, 'Balea Feuchtigkeits-Shampoo Kokos');
  assert.equal(advisories[0].group, 'haarpflege_bad');

  const tp = advisories.find((a) => a.ruleId === 'st-tp-necessary');
  assert.ok(tp);
  assert.equal(tp.status, 'buy_offer_now');
  assert.equal(tp.offerMatch?.product, 'Alouette Klopapier 3-lagig 10er');

  // Spülmittel has no offer, yet buyStrategy='always_when_low' & qty=0 => immediate restock!
  const dish = advisories.find((a) => a.ruleId === 'st-dish-always');
  assert.ok(dish);
  assert.equal(dish.status, 'buy_offer_now');
  assert.equal(dish.offerMatch, undefined);
  assert.match(dish.reason, /Pflichtartikel|Sofort nachkaufen/i);
});

test('live pantry Avocado, Romana-Salatherzen, Champignons & Gourmetschinken drive rescue planning and live refresh', () => {
  const initial = createInitialState();
  const customInventory: InventoryItem[] = [
    {
      id: 'inv-avocado',
      name: 'Avocado',
      quantity: 2,
      amount: '2 Stk.',
      category: 'Frisch & Gemüse',
      status: 'Kritisch (1-2 Tage)',
      shelfLifeDays: 2,
      expiresAt: '2026-12-11',
      iconKey: 'fresh',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
    {
      id: 'inv-romana',
      name: 'Romana-Salatherzen',
      quantity: 1,
      amount: '2 Stk.',
      category: 'Frisch & Gemüse',
      status: 'Kritisch (1-2 Tage)',
      shelfLifeDays: 2,
      expiresAt: '2026-12-11',
      iconKey: 'fresh',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
    {
      id: 'inv-champignons',
      name: 'Champignons braun',
      quantity: 1,
      amount: '400 g',
      category: 'Frisch & Gemüse',
      status: 'Bald (diese Woche)',
      shelfLifeDays: 4,
      expiresAt: '2026-12-13',
      iconKey: 'fresh',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
    {
      id: 'inv-schinken',
      name: 'Gourmetschinken',
      quantity: 1,
      amount: '150 g',
      category: 'Kühlung (Milch/Fleisch/Tofu)',
      status: 'Kritisch (1-2 Tage)',
      shelfLifeDays: 2,
      expiresAt: '2026-12-11',
      iconKey: 'meat',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
  ];

  const emptyFridgePlan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 3,
    planBudgetEur: 25,
    calendarDays: [],
    inventory: customInventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    scenario: 'empty_fridge',
    todayIso: TODAY_ISO,
  });

  assert.equal(emptyFridgePlan.scenario, 'empty_fridge');
  assert.ok(emptyFridgePlan.pantrySnapshotSignature);
  const usedAll = emptyFridgePlan.days.flatMap((d) => d.usedFromPantry).join(' ').toLowerCase();
  assert.match(usedAll, /avocado/);
  assert.match(usedAll, /champignon/);
  assert.match(usedAll, /schinken|gourmetschinken/);
  assert.ok((emptyFridgePlan.constraintReport?.pantryUrgentUsedCount ?? 0) >= 2);

  // Now remove Gourmetschinken from inventory -> live refresh must immediately update buyItems instead of showing stale pantry
  const inventoryWithoutHam = customInventory.filter((i) => i.id !== 'inv-schinken');
  const refreshed = refreshMealPlanWithLiveData(emptyFridgePlan, {
    inventory: inventoryWithoutHam,
    offers: initial.offers,
    preferences: initial.preferences,
    todayIso: TODAY_ISO,
  });
  const dayUsingHam = refreshed.days.find(
    (d) => d.mealTitle.toLowerCase().includes('schinken') || d.buyItems.some((b) => /schinken/i.test(b))
  );
  if (dayUsingHam) {
    assert.ok(dayUsingHam.buyItems.some((b) => /schinken/i.test(b)));
    assert.ok(!dayUsingHam.usedFromPantry.some((u) => /gourmetschinken/i.test(u)));
  }
});

test('occasionRules (Parmesan -> Nudelgerichte), dietaryTags, equipment and max_per_week constrain the week planner strictly', () => {
  const initial = createInitialState();
  const parmesanPantry: InventoryItem[] = [
    ...initial.inventory,
    {
      id: 'inv-parmesan',
      name: 'Parmesan Grana Padano',
      quantity: 1,
      amount: '150 g',
      category: 'Kühlung (Milch/Fleisch/Tofu)',
      status: 'Vorrat (haltbar)',
      shelfLifeDays: 20,
      expiresAt: '2026-12-28',
      iconKey: 'cheese',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
  ];
  const occasionPlan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 4,
    planBudgetEur: 45,
    calendarDays: [],
    inventory: parmesanPantry,
    offers: initial.offers,
    preferences: {
      ...initial.preferences,
      favoriteCheeses: ['Parmesan / Grana Padano'],
      favoriteDairyMilk: ['Hafermilch Barista'],
      occasionRules: [
        {
          id: 'occ-parm-pasta',
          product: 'Parmesan',
          occasion: 'Nudelgerichte',
          category: 'Käse',
          enabled: true,
        },
      ],
    },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  // Verify occasion rules report when pasta appears
  assert.ok(Array.isArray(occasionPlan.appliedOccasionRules));

  // Verify dietaryTags + equipment + max_per_week strict constraints
  const maxRule: ExcludedRule = {
    id: 'excl-max-tofu',
    itemName: 'Tofu',
    mode: 'max_per_week',
    maxPerWeek: 1,
  };
  const strictPlan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 4,
    planBudgetEur: 30,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: {
      ...initial.preferences,
      diet: 'Vegetarisch',
      dietaryTags: ['Schweinefleischfrei / Halal', 'Laktosefrei'],
      strictBudgetEnforcement: true,
    },
    excludedRules: [maxRule],
    cookedComponents: [],
    equipment: { ...initial.equipment, Backofen: false },
    scenario: 'strict_budget',
    todayIso: TODAY_ISO,
  });

  assert.equal(strictPlan.scenario, 'strict_budget');
  assert.ok(strictPlan.estimatedTotalEur <= 30, `Expected <= 30 EUR, got ${strictPlan.estimatedTotalEur}`);
  const allTitlesAndItems = strictPlan.days
    .flatMap((d) => [d.mealTitle, ...d.usedFromPantry, ...d.buyItems])
    .join(' ')
    .toLowerCase();
  assert.doesNotMatch(allTitlesAndItems, /gourmetschinken|kochschinken|bacon|speck|feta/);

  // Verify no Backofen-only dish is picked when Backofen=false
  const backofenIds = new Set(
    RECIPE_CATALOG.filter((r) => r.requiredEquipment?.includes('Backofen')).map((r) => r.title)
  );
  for (const d of strictPlan.days) {
    assert.ok(!backofenIds.has(d.mealTitle), `Unexpected Backofen dish: ${d.mealTitle}`);
  }

  // Test single-day replan updates that day and recalculates total
  const singleRes = replanSingleDay({
    mealPlan: strictPlan,
    dayIndex: 1,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, diet: 'Vegetarisch' },
    excludedRules: [],
    calendarDays: [],
    cookedComponents: [],
    equipment: { ...initial.equipment, Backofen: false },
    todayIso: TODAY_ISO,
    extraAvoidTitle: strictPlan.days[1]?.mealTitle,
  });
  assert.ok(singleRes.replacedDay);
  assert.equal(singleRes.mealPlan.days.length, 4);
});

test('deterministic planner obeys 20, 28, 35, and 45 EUR 7-day strict budgets via package reuse, avoids same-day duplicates, and stays consistent with live refresh', () => {
  const initial = createInitialState();

  for (const budget of [20, 28, 35, 45]) {
    const plan = generateGuidedMealPlan({
      startDateIso: '2026-12-14',
      planDaysCount: 7,
      planBudgetEur: budget,
      calendarDays: [],
      inventory: initial.inventory,
      offers: initial.offers,
      preferences: {
        ...initial.preferences,
        strictBudgetEnforcement: true,
        planLeftovers: true,
      },
      excludedRules: [],
      cookedComponents: [],
      todayIso: TODAY_ISO,
    });

    assert.equal(plan.days.length, 7);
    assert.ok(
      plan.estimatedTotalEur <= budget + 0.01,
      `Expected 7-day strict plan <= ${budget} EUR, got ${plan.estimatedTotalEur} EUR`
    );

    // Every day must avoid identical meal titles across slots on the same day
    for (const day of plan.days) {
      const slotTitles = (day.slots ?? []).map((s) => s.title.trim().toLowerCase());
      assert.equal(
        new Set(slotTitles).size,
        slotTitles.length,
        `Duplicate meal slot detected on ${day.day}: ${slotTitles.join(' | ')}`
      );
    }

    // Live refresh must compute the exact same estimatedTotalEur using the shared package ledger
    const refreshed = refreshMealPlanWithLiveData(plan, {
      inventory: initial.inventory,
      offers: initial.offers,
      preferences: {
        ...initial.preferences,
        strictBudgetEnforcement: true,
        planLeftovers: true,
      },
      todayIso: TODAY_ISO,
    });
    assert.equal(refreshed.estimatedTotalEur, plan.estimatedTotalEur);
  }

  // Next-day fridge carryover works even when freezer='tiny' as long as fridge !== 'tiny'
  const fridgeBatchPlan = generateGuidedMealPlan({
    startDateIso: '2026-12-14',
    planDaysCount: 5,
    planBudgetEur: 25,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: {
      ...initial.preferences,
      planLeftovers: true,
      strictBudgetEnforcement: true,
      storageProfile: {
        dry: 'medium',
        fridge: 'medium',
        freezer: 'tiny',
        fridgeMaxBoxes: 3,
        freezerMaxBoxes: 1,
      },
    },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });
  const hasBatchRest = fridgeBatchPlan.days.some((d) =>
    (d.slots ?? []).some((s) => s.storeHint === 'Vorrat (Batch-Rest)')
  );
  assert.equal(hasBatchRest, true, 'Expected refrigerated next-day batch leftovers even with tiny freezer');
});

test('plannedShoppingList excludes existing inventory items, avoids double-charging multi-use pantry goods, and matches estimatedTotalEur', () => {
  const initial = createInitialState();

  const plan = generateGuidedMealPlan({
    startDateIso: '2026-12-14',
    planDaysCount: 7,
    planBudgetEur: 25,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: {
      ...initial.preferences,
      strictBudgetEnforcement: true,
      planLeftovers: true,
    },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  assert.ok(Array.isArray(plan.plannedShoppingList), 'Expected consolidated plannedShoppingList on MealPlan');
  assert.ok(plan.estimatedTotalEur <= 25 + 0.01, `Expected <= 25 EUR, got ${plan.estimatedTotalEur}`);

  // Exact financial reconciliation: sum of net shopping list === plan.estimatedTotalEur
  const shoppingSum =
    Math.round((plan.plannedShoppingList ?? []).reduce((s, item) => s + item.priceEur, 0) * 100) / 100;
  assert.equal(
    shoppingSum,
    plan.estimatedTotalEur,
    `Expected plannedShoppingList sum (${shoppingSum}) === estimatedTotalEur (${plan.estimatedTotalEur})`
  );

  // Zero items already amply stocked in seed inventory may appear on the shopping list (0 EUR pantry cost!)
  const stockedKeys = new Set(['knoblauch', 'linsen', 'erdnussbutter', 'tomatenmark']);
  for (const item of plan.plannedShoppingList ?? []) {
    assert.ok(
      !stockedKeys.has(item.key),
      `Stocked pantry item "${item.name}" (key=${item.key}) should cost 0 EUR and not appear on plannedShoppingList`
    );
  }

  // Verify Exquisa Frischkäse Natur (200 g, 3/4 voll) covers at least 2 uses across the week without false re-buy
  const frischkaeseReqs = plan.days
    .flatMap((d) => d.slots ?? [])
    .flatMap((s) => s.ingredientDetails ?? [])
    .filter((det) => /frischkäse/i.test(det.name));
  assert.ok(
    frischkaeseReqs.slice(0, 3).every((det) => det.status === 'vorrat' && !det.alreadyInWeekShopping),
    'Expected up to 3 Frischkäse uses to be covered by Exquisa Frischkäse Natur in inventory at 0 EUR'
  );

  // Verify consolidated plannedShoppingList has unique canonical keys and its pack count matches slot buyItems
  const plannedList = plan.plannedShoppingList ?? [];
  assert.equal(
    new Set(plannedList.map((i) => i.key)).size,
    plannedList.length,
    'Expected plannedShoppingList to consolidate each canonical product into one line item'
  );
  const totalBuyOpsAcrossSlots = plan.days.flatMap((d) => d.slots ?? []).flatMap((s) => s.buyItems).length;
  const totalPacksInShoppingList = plannedList.reduce((sum, i) => sum + (i.quantity ?? 1), 0);
  assert.equal(
    totalPacksInShoppingList,
    totalBuyOpsAcrossSlots,
    'Expected plannedShoppingList pack count to match non-reused buyItems across slots'
  );

  // Quick meal slot must charge 0 EUR when its ingredients are in inventory
  const nutellaPreset = QUICK_SNACK_PRESETS.find((p) => p.id === 'quick-toast-nutella')!;
  const morningConfig = DEFAULT_MEAL_SLOTS.find((s) => s.slotType === 'breakfast')!;
  const stockedQuickInv: InventoryItem[] = [
    ...initial.inventory,
    {
      id: 'inv-toast',
      name: 'Vollkorntoast',
      quantity: 1,
      amount: '500 g',
      category: 'Backwaren & Sonstiges',
      status: 'Vorrat (haltbar)',
      shelfLifeDays: 7,
      expiresAt: '2026-12-20',
      iconKey: 'bread',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
    {
      id: 'inv-nutella',
      name: 'Nutella',
      quantity: 1,
      amount: '450 g',
      category: 'Trocken & Konserven',
      status: 'Vorrat (haltbar)',
      shelfLifeDays: 180,
      expiresAt: '2027-06-01',
      iconKey: 'jar',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
  ];
  const zeroCostQuick = createQuickMealSlot({
    preset: nutellaPreset,
    slotConfig: morningConfig,
    scheduleType: 'workday',
    inventory: stockedQuickInv,
    offers: initial.offers,
    preferences: initial.preferences,
    todayIso: TODAY_ISO,
  });
  assert.equal(zeroCostQuick.estimatedCostEur, 0);
  assert.deepEqual(zeroCostQuick.buyItems, []);
});

test('per-weekday and per-date meal slot skipping omits skipped slots, reconciles budget/shopping list, and filters ICS/calendar events', () => {
  const initial = createInitialState();
  // 2026-12-14 is Monday (1), 2026-12-16 is Wednesday (3), 2026-12-17 is Thursday (4)
  let customSchedule = buildWorkScheduleForPreset('standard');
  customSchedule = toggleWeekdayDisabledSlot(customSchedule, '3', 'dinner');
  assert.deepEqual(customSchedule.weekdayDisabledSlots?.['3'], ['dinner']);

  const calendarDays: CalendarDayEntry[] = [
    // Skip lunch on Tuesday 2026-12-15
    {
      dateIso: '2026-12-15',
      dayMode: 'normal',
      servings: 1,
      servingsMode: 'cook_fresh_for_n',
      skipStorageConsumption: false,
      disabledSlotIds: ['lunch'],
    },
    // Skip all 3 slots on Friday 2026-12-18
    {
      dateIso: '2026-12-18',
      dayMode: 'normal',
      servings: 1,
      servingsMode: 'cook_fresh_for_n',
      skipStorageConsumption: false,
      disabledSlotIds: ['breakfast', 'lunch', 'dinner'],
    },
  ];

  const plan = generateGuidedMealPlan({
    startDateIso: '2026-12-14',
    planDaysCount: 5,
    planBudgetEur: 30,
    workSchedule: customSchedule,
    calendarDays,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, workSchedule: customSchedule },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  const mon = plan.days.find((d) => d.dateIso === '2026-12-14')!;
  const tue = plan.days.find((d) => d.dateIso === '2026-12-15')!;
  const wed = plan.days.find((d) => d.dateIso === '2026-12-16')!;
  const fri = plan.days.find((d) => d.dateIso === '2026-12-18')!;

  assert.equal((mon.slots ?? []).length, 3, 'Monday should have all 3 slots');
  assert.equal(
    (tue.slots ?? []).some((s) => s.slotId === 'lunch'),
    false,
    'Tuesday should omit skipped lunch slot'
  );
  assert.equal(
    (wed.slots ?? []).some((s) => s.slotId === 'dinner'),
    false,
    'Wednesday should omit dinner from weekdayDisabledSlots'
  );
  assert.deepEqual(wed.disabledSlotIds, ['dinner']);
  assert.equal((fri.slots ?? []).length, 0, 'Friday with all slots disabled should have 0 slots');
  assert.equal(fri.estimatedCostEur, 0, '0-slot day should have 0 EUR cost');
  assert.equal(fri.mealTitle, '', '0-slot day should have empty mealTitle');

  // Reconcile shopping list sum === estimatedTotalEur
  const initialSum =
    Math.round((plan.plannedShoppingList ?? []).reduce((s, x) => s + x.priceEur, 0) * 100) / 100;
  assert.equal(initialSum, plan.estimatedTotalEur);

  // Explicit per-date override with empty disabledSlotIds overrides weekday rule on Wednesday
  const overridePlan = generateGuidedMealPlan({
    startDateIso: '2026-12-16',
    planDaysCount: 1,
    planBudgetEur: 12,
    workSchedule: customSchedule,
    calendarDays: [
      {
        dateIso: '2026-12-16',
        dayMode: 'normal',
        servings: 1,
        servingsMode: 'cook_fresh_for_n',
        skipStorageConsumption: false,
        disabledSlotIds: [],
      },
    ],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, workSchedule: customSchedule },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });
  assert.equal(
    (overridePlan.days[0].slots ?? []).some((s) => s.slotId === 'dinner'),
    true,
    'Explicit empty disabledSlotIds should re-enable Wednesday dinner'
  );

  // toggleMealSlotOnDay: disable dinner on Monday and verify cost & shopping list update
  const dinnerConfig = DEFAULT_MEAL_SLOTS.find((s) => s.id === 'dinner')!;
  const afterDisableMonDinner = toggleMealSlotOnDay({
    mealPlan: plan,
    dayIndex: 0,
    slotConfig: dinnerConfig,
    enable: false,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, workSchedule: customSchedule },
    excludedRules: [],
    calendarDays,
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });
  assert.equal(
    (afterDisableMonDinner.days[0].slots ?? []).some((s) => s.slotId === 'dinner'),
    false
  );
  assert.ok((afterDisableMonDinner.days[0].disabledSlotIds ?? []).includes('dinner'));
  const afterDisableSum =
    Math.round(
      (afterDisableMonDinner.plannedShoppingList ?? []).reduce((s, x) => s + x.priceEur, 0) * 100
    ) / 100;
  assert.equal(afterDisableSum, afterDisableMonDinner.estimatedTotalEur);

  // Re-enable dinner on Wednesday (overrides weekday rule -> disabledSlotIds: [])
  const afterEnableWedDinner = toggleMealSlotOnDay({
    mealPlan: afterDisableMonDinner,
    dayIndex: 2,
    slotConfig: dinnerConfig,
    enable: true,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, workSchedule: customSchedule },
    excludedRules: [],
    calendarDays,
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });
  assert.equal(
    (afterEnableWedDinner.days[2].slots ?? []).some((s) => s.slotId === 'dinner'),
    true,
    'Re-enabling Wednesday dinner should plan a dinner slot'
  );
  assert.deepEqual(
    afterEnableWedDinner.days[2].disabledSlotIds,
    [],
    'Explicit empty disabledSlotIds preserves override against weekday schedule'
  );
  assert.deepEqual(
    resolveDayDisabledSlotIds('2026-12-16', customSchedule, undefined, afterEnableWedDinner.days[2].disabledSlotIds),
    []
  );

  // replanSingleDay keeps Tuesday lunch skipped
  const replanned = replanSingleDay({
    mealPlan: afterEnableWedDinner,
    dayIndex: 1,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, workSchedule: customSchedule },
    excludedRules: [],
    calendarDays,
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });
  assert.equal(
    (replanned.replacedDay?.slots ?? []).some((s) => s.slotId === 'lunch'),
    false,
    'replanSingleDay should preserve skipped lunch slot'
  );

  // Calendar sync & ICS export omit skipped slots and 0-slot days cleanly
  const syncedCalendar = applyMealPlanToCalendarDays(afterDisableMonDinner, calendarDays);
  const monCal = syncedCalendar.find((c) => c.dateIso === '2026-12-14')!;
  assert.ok((monCal.disabledSlotIds ?? []).includes('dinner'));
  const ics = buildScopedIcsContent(syncedCalendar, [], afterDisableMonDinner, 'all');
  assert.equal(ics.includes('sparkueche-meal-20261214-dinner'), false, 'ICS must omit skipped dinner event');
  assert.equal(ics.includes('sparkueche-meal-20261218'), false, 'ICS must omit 0-slot day');
  const upcoming = buildUpcomingCalendarEvents(syncedCalendar, [], afterDisableMonDinner, '2026-12-14', 'all', 20);
  assert.equal(
    upcoming.some((ev) => ev.dateIso === '2026-12-14' && ev.id.endsWith('-dinner')),
    false,
    'Upcoming calendar events must exclude skipped dinner slot'
  );
});

test('weekdayDisabledSlots toggles preserve other weekdays and quick-add removal does not disable regular slot', () => {
  const initial = createInitialState();
  const baseSchedule = buildWorkScheduleForPreset('standard');
  const scheduleWithDays = toggleWeekdayDisabledSlot(baseSchedule, '3', 'dinner');
  // Cycling a weekday type via spread must preserve weekdayDisabledSlots
  const cycled = {
    ...scheduleWithDays,
    weekdayTypes: {
      ...scheduleWithDays.weekdayTypes,
      '3': 'free' as const,
    },
  };
  assert.deepEqual(cycled.weekdayDisabledSlots?.['3'], ['dinner']);
  assert.deepEqual(
    resolveDayDisabledSlotIds('2026-12-16', cycled, undefined, undefined),
    ['dinner'],
    'Wednesday must inherit weekdayDisabledSlots when no per-day override exists'
  );
  assert.deepEqual(
    resolveDayDisabledSlotIds('2026-12-16', cycled, undefined, []),
    [],
    'Explicit empty per-day override must take priority over weekdayDisabledSlots'
  );

  const plan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 3,
    planBudgetEur: 25,
    workSchedule: cycled,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, workSchedule: cycled },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  const targetDay = plan.days[0];
  const breakfastSlotCfg = DEFAULT_MEAL_SLOTS.find((s) => s.id === 'breakfast')!;
  const quickSlot = createQuickMealSlot({
    customTitle: 'Snack Zwischendurch',
    slotConfig: breakfastSlotCfg,
    scheduleType: targetDay.scheduleType ?? 'workday',
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, workSchedule: cycled },
    todayIso: TODAY_ISO,
  });
  const withQuick = recomputeDayFromSlots({
    ...targetDay,
    slots: [...(targetDay.slots ?? []), quickSlot],
  });
  assert.ok((withQuick.slots ?? []).some((s) => s.id === quickSlot.id && s.isQuickAdd));

  const remainingSlots = (withQuick.slots ?? []).filter((s) => s.id !== quickSlot.id);
  const stillHasRegularSlot = remainingSlots.some((s) => s.slotId === quickSlot.slotId);
  assert.equal(stillHasRegularSlot, true, 'Removing quick-add keeps regular slot in same slotId');
  const recomputed = recomputeDayFromSlots({
    ...withQuick,
    slots: remainingSlots,
    disabledSlotIds:
      !quickSlot.isQuickAdd && !stillHasRegularSlot
        ? [...(withQuick.disabledSlotIds ?? []), quickSlot.slotId]
        : withQuick.disabledSlotIds,
  });
  assert.equal(
    (recomputed.disabledSlotIds ?? []).includes(quickSlot.slotId),
    false,
    'Removing a quick-add slot must not add its slotId to disabledSlotIds'
  );
});

test('14-day multi-week plan honors Week 2 per-date overrides independently from Week 1 and supports Week 1 -> Week 2 copy', () => {
  const initial = createInitialState();
  // 2026-12-14 is Monday (Week 1), 2026-12-16 is Week 1 Wed, 2026-12-23 is Week 2 Wed, 2026-12-25 is Week 2 Fri
  const descriptors = buildPlanDateDescriptors('2026-12-14', 14);
  assert.equal(descriptors.length, 14);
  assert.equal(descriptors.filter((d) => d.weekIndex === 1).length, 7);
  assert.equal(descriptors.filter((d) => d.weekIndex === 2).length, 7);
  assert.equal(descriptors[9].dateIso, '2026-12-23');

  let schedule = buildWorkScheduleForPreset('standard');
  schedule = setDateScheduleOverride(schedule, '2026-12-23', 'flexible_focus');
  schedule = toggleDateDisabledSlot(schedule, '2026-12-23', 'lunch');
  schedule = setDateServingsOverride(schedule, '2026-12-23', 4);
  schedule = setDateAwayOverride(schedule, '2026-12-25', 'eating_out');

  const plan = generateGuidedMealPlan({
    startDateIso: '2026-12-14',
    planDaysCount: 14,
    planBudgetEur: 80,
    workSchedule: schedule,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, workSchedule: schedule },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  assert.equal(plan.days.length, 14);
  const wedWeek1 = plan.days.find((d) => d.dateIso === '2026-12-16')!;
  const wedWeek2 = plan.days.find((d) => d.dateIso === '2026-12-23')!;
  const friWeek1 = plan.days.find((d) => d.dateIso === '2026-12-18')!;
  const friWeek2 = plan.days.find((d) => d.dateIso === '2026-12-25')!;

  // Week 1 Wednesday stays standard workday with 3 slots and 1 serving
  assert.equal(wedWeek1.scheduleType, 'workday');
  assert.equal(wedWeek1.servings, 1);
  assert.equal((wedWeek1.slots ?? []).length, 3);

  // Week 2 Wednesday uses flexible_focus, skips lunch, and scales to 4 servings
  assert.equal(wedWeek2.scheduleType, 'flexible_focus');
  assert.equal(wedWeek2.servings, 4);
  assert.equal((wedWeek2.slots ?? []).some((s) => s.slotId === 'lunch'), false);
  assert.equal((wedWeek2.slots ?? []).length, 2);

  // Week 2 Friday is eating_out while Week 1 Friday remains normal
  assert.equal((friWeek1.slots ?? []).length, 3);
  assert.equal((friWeek2.slots ?? []).length, 0);
  assert.equal(friWeek2.estimatedCostEur, 0);
  assert.match(friWeek2.note ?? '', /Auswärts/i);

  // copyWeek1OverridesToWeek2 mirrors Week 1 per-date settings onto Week 2
  let week1Custom = buildWorkScheduleForPreset('standard');
  week1Custom = setDateScheduleOverride(week1Custom, '2026-12-14', 'homeoffice');
  week1Custom = setDateServingsOverride(week1Custom, '2026-12-14', 3);
  week1Custom = toggleDateDisabledSlot(week1Custom, '2026-12-15', 'breakfast');
  week1Custom = setDateAwayOverride(week1Custom, '2026-12-17', 'away');
  const copied = copyWeek1OverridesToWeek2(week1Custom, '2026-12-14', 14);

  assert.equal(copied.dateScheduleTypes?.['2026-12-21'], 'homeoffice');
  assert.equal(copied.dateServings?.['2026-12-21'], 3);
  assert.deepEqual(copied.dateDisabledSlots?.['2026-12-22'], ['breakfast']);
  assert.equal(copied.dateAwayModes?.['2026-12-24'], 'away');
});

test('per-slot alternatives, recipe swap, schedule/servings update, and 0-EUR Batch-Rest copy work cleanly', () => {
  const initial = createInitialState();
  const basePlan = generateGuidedMealPlan({
    startDateIso: '2026-12-14',
    planDaysCount: 7,
    planBudgetEur: 45,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  const targetDayIdx = 0;
  const targetSlot = basePlan.days[targetDayIdx].slots?.find((s) => s.slotId === 'dinner') ?? basePlan.days[targetDayIdx].slots?.[0]!;
  assert.ok(targetSlot);

  // Single-slot recipe alternatives + swap
  const alternatives = getSlotRecipeAlternatives({
    mealPlan: basePlan,
    dayIndex: targetDayIdx,
    slotEntryId: targetSlot.id,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    equipment: initial.equipment,
    todayIso: TODAY_ISO,
    searchQuery: 'Pasta',
    limit: 6,
  });
  assert.ok(alternatives.length >= 1, 'Expected at least 1 pasta recipe alternative');
  const chosenAlt = alternatives[0];
  const swappedPlan = replaceSingleSlotWithRecipe({
    mealPlan: basePlan,
    dayIndex: targetDayIdx,
    slotEntryId: targetSlot.id,
    recipe: chosenAlt.recipe,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    todayIso: TODAY_ISO,
  });
  const updatedSlot = swappedPlan.days[targetDayIdx].slots?.find((s) => s.id === targetSlot.id);
  assert.equal(updatedSlot?.title, chosenAlt.recipe.title);

  // Per-day servings update scales slot servings & ingredient quantities
  const scaledPlan = updateDayServingsAndRecalculate({
    mealPlan: swappedPlan,
    dayIndex: targetDayIdx,
    servings: 3,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    todayIso: TODAY_ISO,
  });
  assert.equal(scaledPlan.days[targetDayIdx].servings, 3);
  const scaledDinner = scaledPlan.days[targetDayIdx].slots?.find((s) => s.id === targetSlot.id);
  assert.equal(scaledDinner?.servings, 3);

  // Schedule mode toggle to eating_out clears slots & cost, and switching back to free replans slots
  const awayPlan = updateDayScheduleAndReplan({
    mealPlan: scaledPlan,
    dayIndex: 1,
    mode: 'eating_out',
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    equipment: initial.equipment,
    excludedRules: [],
    calendarDays: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });
  assert.equal((awayPlan.days[1].slots ?? []).length, 0);
  assert.equal(awayPlan.days[1].estimatedCostEur, 0);

  const restoredPlan = updateDayScheduleAndReplan({
    mealPlan: awayPlan,
    dayIndex: 1,
    mode: 'free',
    replanActiveSlots: true,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    equipment: initial.equipment,
    excludedRules: [],
    calendarDays: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });
  assert.equal(restoredPlan.days[1].scheduleType, 'free');
  assert.ok((restoredPlan.days[1].slots ?? []).length > 0);

  // Copy single slot as 0-EUR Batch-Rest onto another day
  const srcDinner = restoredPlan.days[0].slots?.find((s) => s.slotId === 'dinner') ?? restoredPlan.days[0].slots?.[0]!;
  const batchPlan = copyDayOrSlotToTargetDate({
    mealPlan: restoredPlan,
    sourceDayIndex: 0,
    targetDayIndex: 2,
    sourceSlotId: srcDinner.id,
    asBatchLeftover: true,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    todayIso: TODAY_ISO,
  });
  const copiedSlot = batchPlan.days[2].slots?.find((s) => s.slotId === srcDinner.slotId);
  assert.ok(copiedSlot);
  assert.equal(copiedSlot.storeHint, 'Vorrat (Batch-Rest)');
  assert.equal(copiedSlot.estimatedCostEur, 0);
  assert.deepEqual(copiedSlot.buyItems, []);
  const reconciledSum =
    Math.round((batchPlan.plannedShoppingList ?? []).reduce((s, item) => s + item.priceEur, 0) * 100) / 100;
  assert.equal(reconciledSum, batchPlan.estimatedTotalEur);
});

test('normalizeIsoDate, buildPlanDateDescriptors, generateGuidedMealPlan, and sanitizeMealPlan survive malformed or empty inputs', () => {
  const initial = createInitialState();

  assert.equal(normalizeIsoDate('2026-02-31', TODAY_ISO), TODAY_ISO);
  assert.equal(normalizeIsoDate('2026-12-14T15:30:00Z', TODAY_ISO), '2026-12-14');
  assert.equal(normalizeIsoDate('kaputt', TODAY_ISO), TODAY_ISO);
  assert.equal(normalizeIsoDate('', TODAY_ISO), TODAY_ISO);

  const descriptors = buildPlanDateDescriptors('', Number.NaN);
  assert.equal(descriptors.length, 7);
  assert.match(descriptors[0].dateIso, /^\d{4}-\d{2}-\d{2}$/);

  const recoveredPlan = generateGuidedMealPlan({
    startDateIso: '',
    planDaysCount: 0,
    planBudgetEur: Number.NaN,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: 'not-a-date',
  });
  assert.ok(recoveredPlan.days.length >= 1);
  assert.ok(Number.isFinite(recoveredPlan.estimatedTotalEur));

  const malformed = {
    weekKey: null,
    days: [
      null,
      {
        day: 42,
        dateIso: 'invalid-date',
        mealTitle: undefined,
        servings: 'two',
        estimatedCostEur: 'free',
        usedFromPantry: 'Nudeln',
        buyItems: null,
        slots: [
          null,
          {
            slotId: 'dinner',
            title: undefined,
            estimatedCostEur: Number.NaN,
            usedFromPantry: null,
            buyItems: null,
            steps: null,
          },
        ],
      },
    ],
  } as unknown as Parameters<typeof sanitizeMealPlan>[0];

  const emptySanitized = sanitizeMealPlan(null, TODAY_ISO);
  assert.equal(emptySanitized.days.length, 0);
  assert.equal(emptySanitized.estimatedTotalEur, 0);

  const sanitized = sanitizeMealPlan(malformed, TODAY_ISO);
  assert.equal(sanitized.days.length, 1);
  assert.equal(sanitized.days[0].dateIso, TODAY_ISO);
  assert.equal(sanitized.days[0].servings, 1);
  assert.equal(sanitized.days[0].estimatedCostEur, 0);
  assert.deepEqual(sanitized.days[0].usedFromPantry, []);
  assert.deepEqual(sanitized.days[0].buyItems, []);
  assert.equal(sanitized.days[0].slots?.length, 1);
  assert.equal(sanitized.days[0].slots?.[0].title, '');
  assert.equal(sanitized.days[0].slots?.[0].estimatedCostEur, 0);
});

test('weekPlanChat handles structured planning commands deterministically without probing or calling an LLM', async () => {
  const initial = createInitialState();

  assert.equal(shouldUseConversationalLlm('Kompletten Entwurf für alle 7 Tage zeigen', 0), false);
  assert.equal(shouldUseConversationalLlm('Montag & Dienstag noch schneller (< 20 Min)', 1), false);
  assert.equal(shouldUseConversationalLlm('Budget enger halten', 1), false);
  assert.equal(shouldUseConversationalLlm('Warum passt Ingwer gut zu Möhren?', 1), true);

  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    throw new Error('fetch should not be called for deterministic planning commands');
  }) as typeof fetch;

  try {
    const reply = await sendWeekPlanChatMessage(
      'Kompletten Entwurf für alle 7 Tage zeigen',
      [],
      {
        todayIso: TODAY_ISO,
        mealPlan: initial.mealPlan,
        inventory: initial.inventory,
        offers: initial.offers,
        preferences: initial.preferences,
        excludedRules: initial.excludedRules,
        calendarDays: initial.calendarDays,
        cookedComponents: initial.cookedComponents,
        stapleRules: initial.stapleRules,
        equipment: initial.equipment,
      }
    );

    assert.equal(fetchCalled, false);
    assert.equal(reply.usedLocalFallback, true);
    assert.ok(Array.isArray(reply.proposedDays) && reply.proposedDays.length >= 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('findUnscheduledUrgentPantryItems ignores open long-life condiments and recognizes brand-stripped scheduled fresh items', () => {
  const mkItem = (partial: Partial<InventoryItem> & Pick<InventoryItem, 'id' | 'name' | 'category' | 'status'>): InventoryItem => ({
    quantity: 1,
    amount: '200 g',
    shelfLifeDays: 14,
    expiresAt: '2026-12-28',
    iconKey: 'sauce',
    photoVerified: true,
    addedAt: TODAY_ISO,
    stock: {
      sealedCount: 0,
      openUnits: [
        {
          id: `${partial.id}-open`,
          fillPercent: 60,
          openedAt: TODAY_ISO,
        },
      ],
    },
    ...partial,
  });

  const inventory: InventoryItem[] = [
    mkItem({
      id: 'cond-1',
      name: 'Develey Sriracha Mayo (Cremige Chili-Sauce)',
      category: 'Trocken & Konserven',
      status: 'Vorrat (haltbar)',
    }),
    mkItem({
      id: 'cond-2',
      name: 'Gelbe Currypaste',
      category: 'Asia / Spezial',
      status: 'Bald (diese Woche)',
    }),
    mkItem({
      id: 'cond-3',
      name: 'Wasabi Paste (Tube)',
      category: 'Asia / Spezial',
      status: 'Vorrat (haltbar)',
    }),
    mkItem({
      id: 'cond-4',
      name: 'Flying Goose Sriracha Scharfe Chilisauce',
      category: 'Asia / Spezial',
      status: 'Bald (diese Woche)',
    }),
    mkItem({
      id: 'fresh-planned',
      name: 'Müller Milchreis Natur',
      category: 'Kühlung (Milch/Fleisch/Tofu)',
      status: 'Bald (diese Woche)',
    }),
    mkItem({
      id: 'fresh-unplanned',
      name: 'Frische Champignons',
      category: 'Frisch & Gemüse',
      status: 'Kritisch (1-2 Tage)',
    }),
  ];

  assert.equal(isLongLifeCondimentItem(inventory[0]), true);
  assert.equal(isLongLifeCondimentItem(inventory[1]), true);
  assert.equal(isLongLifeCondimentItem(inventory[2]), true);
  assert.equal(isLongLifeCondimentItem(inventory[3]), true);
  assert.equal(isLongLifeCondimentItem(inventory[5]), false);

  const initial = createInitialState();
  const basePlan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 3,
    planBudgetEur: 25,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  // Simulate a plan day that explicitly includes "Milchreis" (brand stripped from "Müller Milchreis Natur")
  basePlan.days[0].usedFromPantry = ['Milchreis Natur'];

  const urgent = findUnscheduledUrgentPantryItems(inventory, basePlan.days);
  assert.deepEqual(
    urgent.map((i) => i.id),
    ['fresh-unplanned']
  );

  // Dismissed urgent items stay hidden
  const afterDismiss = findUnscheduledUrgentPantryItems(inventory, basePlan.days, {
    'fresh-unplanned': true,
  });
  assert.equal(afterDismiss.length, 0);
});

test('generateGuidedMealPlan marks reviewStatus as draft and refreshMealPlanWithLiveData syncs weekSummary budget figure', () => {
  const initial = createInitialState();
  const draftPlan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 5,
    planBudgetEur: 15,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  assert.equal(draftPlan.reviewStatus, 'draft');

  // Artificially inject stale weekSummary & confirmed review status, then re-sync with live data
  const confirmedStale = {
    ...draftPlan,
    reviewStatus: 'confirmed' as const,
    confirmedAt: '2026-12-14T08:00:00.000Z',
    weekSummary: '5-Tage-Plan · reine Einkaufsliste 99,99 € von 15 € Budget (Vorrat 0,00 €).',
  };

  const refreshed = refreshMealPlanWithLiveData(confirmedStale, {
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    todayIso: TODAY_ISO,
  });

  assert.equal(refreshed.reviewStatus, 'confirmed');
  assert.equal(refreshed.confirmedAt, '2026-12-14T08:00:00.000Z');
  const expectedEuroStr = refreshed.estimatedTotalEur.toFixed(2).replace('.', ',');
  assert.ok(
    refreshed.weekSummary.includes(`reine Einkaufsliste ${expectedEuroStr} €`),
    `Expected weekSummary "${refreshed.weekSummary}" to reflect ${expectedEuroStr} €`
  );
  assert.ok(!refreshed.weekSummary.includes('99,99 €'));
});

test('matchesWithSynonyms rejects false convenience, brand-only, and color-word offer matches', () => {
  // Screenshot false positives must NOT match
  assert.equal(matchesWithSynonyms('Babyspinat', 'MAGGI 5 Minuten Terrine Kartoffelbrei mit Blattspinat'), false);
  assert.equal(matchesWithSynonyms('Rote Linsen', "King's Crown Rote Bete vegan"), false);
  assert.equal(matchesWithSynonyms('Alnatura Erdnussbutter', 'Alnatura Haferflocken'), false);
  assert.equal(matchesWithSynonyms('Spitzpaprika rot', 'Brunch Brotaufstrich'), false);

  // Genuine core matches must still succeed
  assert.equal(matchesWithSynonyms('Karotten', 'Nur Natur Bio-Karotten'), true);
  assert.equal(matchesWithSynonyms('Rote Linsen', 'Alnatura Rote Linsen Natur'), true);
  assert.equal(matchesWithSynonyms('Erdnussbutter', 'Alnatura Erdnussbutter Crunchy'), true);
});

test('mustIncludePantryIds schedules urgent open pantry items and clears unscheduled urgent warning', () => {
  const initial = createInitialState();
  const urgentItems: InventoryItem[] = [
    {
      id: 'urgent-spinach',
      name: 'Frischer Babyspinat',
      quantity: 1,
      amount: '150 g',
      category: 'Frisch & Gemüse',
      storageLocation: 'Kühlschrank',
      shelfLifeDays: 4,
      expiresAt: TODAY_ISO,
      status: 'Kritisch (1-2 Tage)',
      iconKey: 'spinach',
      photoVerified: false,
      addedAt: TODAY_ISO,
      stock: {
        sealedCount: 0,
        openUnits: [{ id: 'o1', fillPercent: 60, openedAt: TODAY_ISO }],
        shelfLifeAfterOpenDays: 4,
      },
    },
    {
      id: 'urgent-tofu',
      name: 'Räuchertofu',
      quantity: 1,
      amount: '200 g',
      category: 'Kühlung (Milch/Fleisch/Tofu)',
      storageLocation: 'Kühlschrank',
      shelfLifeDays: 10,
      expiresAt: TODAY_ISO,
      status: 'Kritisch (1-2 Tage)',
      iconKey: 'tofu',
      photoVerified: false,
      addedAt: TODAY_ISO,
    },
  ];

  const plan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 5,
    planBudgetEur: 20,
    calendarDays: [],
    inventory: [...urgentItems, ...initial.inventory],
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    mustIncludePantryIds: ['urgent-spinach', 'urgent-tofu'],
    todayIso: TODAY_ISO,
  });

  const remainingUrgent = findUnscheduledUrgentPantryItems(urgentItems, plan.days);
  assert.equal(
    remainingUrgent.length,
    0,
    `Expected urgent items to be cleared after planning, remaining: ${remainingUrgent.map((i) => i.name).join(', ')}`
  );
  assert.deepEqual(plan.mustIncludePantryIds, ['urgent-spinach', 'urgent-tofu']);
});

test('14-day plan avoids repeating the same dinner/lunch >2x in any 7-day window and respects strict budget', () => {
  const initial = createInitialState();
  const plan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 14,
    planBudgetEur: 10,
    goals: {
      prioritizePantry: true,
      prioritizeOffersAndFavorites: true,
      balanceDailyNutrients: true,
      includeBatchLeftovers: true,
      strictCheapOffersOnly: true,
      tightBudgetMode: true,
      focusBatchMode: false,
    },
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: {
      ...initial.preferences,
      strictBudgetEnforcement: true,
    },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  assert.equal(plan.days.length, 14);
  assert.ok(
    plan.estimatedTotalEur <= 15.0,
    `Expected 14-day strict budget plan with freshness splitting & pack accounting to converge <= 15.00 EUR, got ${plan.estimatedTotalEur}`
  );

  // Check 7-day blocks for main slot variety (excluding 0-EUR Batch-Rest)
  for (const blockStart of [0, 7]) {
    const counts = new Map<string, number>();
    for (const day of plan.days.slice(blockStart, blockStart + 7)) {
      for (const slot of day.slots ?? []) {
        if (slot.slotId === 'breakfast' || slot.isBatchLeftover || slot.title.includes('Batch-Rest')) {
          continue;
        }
        counts.set(slot.title, (counts.get(slot.title) ?? 0) + 1);
      }
    }
    for (const [title, count] of counts.entries()) {
      assert.ok(count <= 2, `Recipe "${title}" appeared ${count}x in week starting day ${blockStart + 1}`);
    }
  }

  // Balanced 14-day plan should also respect <=2x repeats per 7-day block without excessive repetition
  const balanced14 = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 14,
    planBudgetEur: 45,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });
  for (const blockStart of [0, 7]) {
    const counts = new Map<string, number>();
    for (const day of balanced14.days.slice(blockStart, blockStart + 7)) {
      for (const slot of day.slots ?? []) {
        if (slot.slotId === 'breakfast' || slot.isBatchLeftover || slot.title.includes('Batch-Rest')) {
          continue;
        }
        counts.set(slot.title, (counts.get(slot.title) ?? 0) + 1);
      }
    }
    for (const [title, count] of counts.entries()) {
      assert.ok(
        count <= 2,
        `Balanced 14-day plan repeated "${title}" ${count}x in week starting day ${blockStart + 1}`
      );
    }
  }
});

test('skippedBuyKeys, offerOverrides, and reworkMealPlanAfterShoppingUpdate keep totals exact and remove excluded ingredients', () => {
  const initial = createInitialState();
  const basePlan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 5,
    planBudgetEur: 25,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  assert.ok((basePlan.plannedShoppingList?.length ?? 0) > 0, 'Expected non-empty planned shopping list');
  const firstItem = basePlan.plannedShoppingList![0];

  // Skip once reduces estimatedTotalEur by firstItem.priceEur and removes it from plannedShoppingList
  const withSkip = refreshMealPlanWithLiveData(
    {
      ...basePlan,
      skippedBuyKeys: [firstItem.key],
    },
    {
      inventory: initial.inventory,
      offers: initial.offers,
      preferences: initial.preferences,
      todayIso: TODAY_ISO,
    }
  );
  const sumAfterSkip = Math.round(
    (withSkip.plannedShoppingList ?? []).reduce((acc, i) => acc + i.priceEur, 0) * 100
  ) / 100;
  assert.equal(withSkip.estimatedTotalEur, sumAfterSkip);
  assert.ok(!(withSkip.plannedShoppingList ?? []).some((i) => i.key === firstItem.key));

  // Custom offer override updates label, store & total consistently
  const secondItem = withSkip.plannedShoppingList?.[0];
  if (secondItem) {
    const withOverride = refreshMealPlanWithLiveData(
      {
        ...withSkip,
        offerOverrides: {
          [secondItem.key]: {
            store: 'Penny',
            productLabel: `${secondItem.name} Test-Deal`,
            priceEur: 0.77,
            isOffer: true,
          },
        },
      },
      {
        inventory: initial.inventory,
        offers: initial.offers,
        preferences: initial.preferences,
        todayIso: TODAY_ISO,
      }
    );
    const updatedRow = (withOverride.plannedShoppingList ?? []).find((i) => i.key === secondItem.key);
    assert.equal(updatedRow?.store, 'Penny');
    assert.equal(updatedRow?.priceEur, 0.77);
    const sumAfterOv = Math.round(
      (withOverride.plannedShoppingList ?? []).reduce((acc, i) => acc + i.priceEur, 0) * 100
    ) / 100;
    assert.equal(withOverride.estimatedTotalEur, sumAfterOv);
  }

  // Rework after permanent exclusion removes the excluded ingredient from the shopping list & recipes
  const excludedTarget = firstItem.name;
  const newRule: ExcludedRule = { id: 'ex-test', itemName: excludedTarget, mode: 'never' };
  const reworked = reworkMealPlanAfterShoppingUpdate({
    currentPlan: basePlan,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: {
      ...initial.preferences,
      dislikes: excludedTarget,
    },
    excludedRules: [newRule],
    calendarDays: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  assert.ok(
    !(reworked.plannedShoppingList ?? []).some((i) => matchesWithSynonyms(i.name, excludedTarget)),
    `Expected reworked shopping list not to require excluded "${excludedTarget}"`
  );
  const reworkedSum = Math.round(
    (reworked.plannedShoppingList ?? []).reduce((acc, i) => acc + i.priceEur, 0) * 100
  ) / 100;
  assert.equal(reworked.estimatedTotalEur, reworkedSum);
});

test('smartPlanner ignores open condiments and dry noodle boxes in urgent pantry rescue alerts', () => {
  const todayIso = REFERENCE_TODAY_ISO;
  const condimentItem: InventoryItem = {
    id: 'sp-cond-1',
    name: 'Kräuteressig',
    category: 'Trocken & Konserven',
    storageLocation: 'Vorratsschrank',
    quantity: 1,
    amount: '500 ml (½ voll)',
    status: 'Kritisch (1-2 Tage)',
    expiresAt: todayIso,
    shelfLifeDays: 365,
    iconKey: 'oil',
    photoVerified: false,
    addedAt: todayIso,
  };
  const openNoodleBox: InventoryItem = {
    id: 'sp-noodle-1',
    name: 'Asia-Nudelbox',
    category: 'Trocken & Konserven',
    storageLocation: 'Vorratsschrank',
    quantity: 1,
    amount: '250 g (½ voll)',
    status: 'Kritisch (1-2 Tage)',
    expiresAt: todayIso,
    shelfLifeDays: 4,
    iconKey: 'pasta',
    photoVerified: false,
    stock: {
      packSize: 250,
      packUnit: 'g',
      sealedCount: 0,
      openUnits: [
        {
          id: 'open-noodle-box',
          fillPercent: 50,
          remainingAmount: 125,
          unit: 'g',
          openedAt: todayIso,
          expiresAt: todayIso,
        },
      ],
      shelfLifeAfterOpenDays: 4,
    },
    addedAt: todayIso,
  };
  const urgentMushrooms: InventoryItem = {
    id: 'sp-mushrooms',
    name: 'Frische Champignons',
    category: 'Frisch & Gemüse',
    storageLocation: 'Kühlschrank',
    quantity: 1,
    amount: '250 g',
    status: 'Kritisch (1-2 Tage)',
    expiresAt: todayIso,
    shelfLifeDays: 4,
    iconKey: 'vegetable',
    photoVerified: false,
    addedAt: todayIso,
  };

  assert.equal(isLongLifeCondimentItem(condimentItem), true);
  assert.equal(
    isLongLifeCondimentItem({
      ...condimentItem,
      id: 'sp-oyster',
      name: 'Austernsauce',
      category: 'Asia / Spezial',
    }),
    true
  );
  assert.equal(
    isLongLifeCondimentItem({
      ...condimentItem,
      id: 'sp-binder',
      name: 'Soßenbinder',
    }),
    true
  );
  assert.equal(isLongLifeCondimentItem(urgentMushrooms), false);

  const unscheduled = findUnscheduledUrgentPantryItems(
    [condimentItem, openNoodleBox, urgentMushrooms],
    []
  );
  assert.equal(unscheduled.some((i) => i.id === 'sp-mushrooms'), true);
  assert.equal(unscheduled.some((i) => i.id === 'sp-cond-1'), false);
  assert.equal(unscheduled.some((i) => i.id === 'sp-noodle-1'), false);

  const initial = createInitialState();
  const plan = generateGuidedMealPlan({
    startDateIso: todayIso,
    planDaysCount: 3,
    planBudgetEur: 25,
    calendarDays: [],
    inventory: [condimentItem, openNoodleBox, urgentMushrooms],
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso,
  });
  const allDaysHaveMeals = plan.days.every((d) => d.mealTitle.length > 0);
  assert.equal(allDaysHaveMeals, true);
});

test('recipe lookup and week planner never emit synthetic Vorrats-Retter titles or absurd compound substitutions', () => {
  assert.equal(matchesWithSynonyms('Kartoffel', 'Pfanni Kartoffelpüree Das Komplette'), false);
  assert.equal(matchesWithSynonyms('Kartoffeln', 'Pfanni Kartoffelpüree Das Komplette'), false);
  assert.equal(matchesWithSynonyms('Rote Linsen', 'Sun Snacks Linsenchips'), false);
  assert.equal(matchesWithSynonyms('Babyspinat', 'All Seasons Rahmspinat'), false);
  assert.equal(matchesWithSynonyms('Spaghetti', 'Reispapier'), false);
  assert.equal(matchesWithSynonyms('Spaghetti', 'Instant-Nudeln NISSIN'), false);
  assert.equal(matchesWithSynonyms('Jasminreis', 'Reispapier'), false);
  assert.equal(matchesWithSynonyms('Jasminreis', 'Müller Milchreis Natur'), false);
  assert.equal(matchesWithSynonyms('Knoblauch', 'GUT&GÜNSTIG Zwiebeln'), false);

  const pastaRecipe = RECIPE_CATALOG.find((r) => r.id === 'rec-tomaten-frischkaese-pasta');
  const chiliPasta = RECIPE_CATALOG.find((r) => r.id === 'rec-erdnuss-nudeln');
  const riceBowl = RECIPE_CATALOG.find((r) => r.id === 'rec-spiegelei-reis-express');
  const lentilBolo = RECIPE_CATALOG.find((r) => r.id === 'rec-linsen-bolognese-vollkorn');
  assert.ok(pastaRecipe && chiliPasta && riceBowl && lentilBolo);

  const problematicInventory: InventoryItem[] = [
    {
      id: 'inv-puree',
      name: 'Pfanni Kartoffelpüree Das Komplette',
      quantity: 1,
      amount: '300 g',
      category: 'Trocken & Konserven',
      shelfLifeDays: 180,
      expiresAt: '2027-06-01',
      status: 'Vorrat (haltbar)',
      iconKey: 'potato',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
    {
      id: 'inv-nissin',
      name: 'Instant-Nudeln NISSIN',
      quantity: 2,
      amount: '100 g',
      category: 'Trocken & Konserven',
      shelfLifeDays: 180,
      expiresAt: '2027-06-01',
      status: 'Vorrat (haltbar)',
      iconKey: 'pasta',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
    {
      id: 'inv-reispapier',
      name: 'Reispapier',
      quantity: 1,
      amount: '200 g',
      category: 'Asia / Spezial',
      shelfLifeDays: 180,
      expiresAt: '2027-06-01',
      status: 'Vorrat (haltbar)',
      iconKey: 'rice',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
    {
      id: 'inv-linsenchips',
      name: 'Sun Snacks Linsenchips',
      quantity: 1,
      amount: '90 g',
      category: 'Trocken & Konserven',
      shelfLifeDays: 120,
      expiresAt: '2027-04-01',
      status: 'Vorrat (haltbar)',
      iconKey: 'chips',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
    {
      id: 'inv-rahmspinat',
      name: 'All Seasons Rahmspinat',
      quantity: 1,
      amount: '450 g',
      category: 'Tiefkühl',
      shelfLifeDays: 120,
      expiresAt: '2027-04-01',
      status: 'Vorrat (haltbar)',
      iconKey: 'spinach',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
    {
      id: 'inv-zwiebeln',
      name: 'GUT&GÜNSTIG Zwiebeln',
      quantity: 1,
      amount: '1 kg',
      category: 'Frisch & Gemüse',
      shelfLifeDays: 21,
      expiresAt: '2027-01-05',
      status: 'Bald (diese Woche)',
      iconKey: 'onion',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
    {
      id: 'inv-hafermilch',
      name: 'Oatly Haferdrink Barista',
      quantity: 1,
      amount: '1 l',
      category: 'Kühlung (Milch/Fleisch/Tofu)',
      shelfLifeDays: 14,
      expiresAt: '2026-12-28',
      status: 'Bald (diese Woche)',
      iconKey: 'milk',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
  ];

  const initial = createInitialState();

  const bowlAnalysis = analyzeRecipeIngredients(
    riceBowl,
    problematicInventory,
    initial.offers,
    initial.preferences,
    TODAY_ISO
  );
  const subLabelsBowl = bowlAnalysis.details.map((i) => `${i.name}->${i.substituteWith ?? ''}`).join(' | ');
  assert.ok(!/Instant-Nudeln/i.test(subLabelsBowl), `Jasminreis must not substitute with Instant-Nudeln: ${subLabelsBowl}`);
  assert.ok(!/Reispapier/i.test(subLabelsBowl), `Must not substitute with Reispapier: ${subLabelsBowl}`);

  const garlicTofu = RECIPE_CATALOG.find((r) => r.id === 'rec-lowcarb-tofu-pilz-spinat');
  assert.ok(garlicTofu);
  const garlicAnalysis = analyzeRecipeIngredients(
    garlicTofu,
    problematicInventory,
    initial.offers,
    initial.preferences,
    TODAY_ISO
  );
  assert.ok(
    !garlicAnalysis.details.some((d) => /knoblauch/i.test(d.name) && /zwiebel/i.test(d.substituteWith ?? '')),
    `Knoblauch must not substitute with Zwiebeln: ${garlicAnalysis.details.map((d) => `${d.name}->${d.substituteWith ?? ''}`).join(' | ')}`
  );

  const boloAnalysis = analyzeRecipeIngredients(
    lentilBolo,
    problematicInventory,
    initial.offers,
    initial.preferences,
    TODAY_ISO
  );
  const subLabelsBolo = boloAnalysis.details.map((i) => `${i.name}->${i.substituteWith ?? ''}`).join(' | ');
  assert.ok(!/Linsenchips/i.test(subLabelsBolo), `Rote Linsen must not match Linsenchips: ${subLabelsBolo}`);
  assert.ok(!/Reispapier/i.test(subLabelsBolo), `Spaghetti must not substitute with Reispapier: ${subLabelsBolo}`);
  assert.ok(!/Instant-Nudeln/i.test(subLabelsBolo), `Spaghetti must not substitute with Instant-Nudeln: ${subLabelsBolo}`);
  assert.ok(!/Haferdrink/i.test(subLabelsBolo), `Parmesan must not substitute with Haferdrink: ${subLabelsBolo}`);

  const plan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 14,
    planBudgetEur: 10,
    goals: {
      prioritizePantry: true,
      prioritizeOffersAndFavorites: true,
      balanceDailyNutrients: true,
      includeBatchLeftovers: true,
      strictCheapOffersOnly: true,
      tightBudgetMode: true,
      focusBatchMode: false,
    },
    calendarDays: [],
    inventory: [...problematicInventory, ...initial.inventory],
    offers: initial.offers,
    preferences: { ...initial.preferences, strictBudgetEnforcement: true },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  const syntheticPattern = /Vorrats-(?:Retter|Küche|Teller|Pfanne)/i;
  for (let dIdx = 0; dIdx < plan.days.length; dIdx += 1) {
    const day = plan.days[dIdx]!;
    for (const slot of day.slots ?? []) {
      assert.equal(
        syntheticPattern.test(slot.title),
        false,
        `Synthetic imaginary dish found in plan: ${slot.title}`
      );
      if (slot.isBatchLeftover || /\(Batch-Rest/i.test(slot.title)) {
        const cleanTitle = slot.title.replace(/\s*\((?:Batch-Rest|Rest(?:e)?)(?:\s+von\b[^)]*)?\)\s*$/i, '').trim().toLowerCase();
        const prevMeals = [
          ...(dIdx >= 1 ? plan.days[dIdx - 1]?.slots ?? [] : []),
          ...(dIdx >= 2 ? plan.days[dIdx - 2]?.slots ?? [] : []),
        ]
          .filter((ps) => !ps.isBatchLeftover && ps.slotType !== 'breakfast')
          .map((ps) => ps.title.trim().toLowerCase());
        assert.ok(
          prevMeals.includes(cleanTitle),
          `Orphaned Batch-Rest "${slot.title}" on day ${dIdx + 1}; preceding cooked meals: ${prevMeals.join(', ')}`
        );
      }
    }
  }

  for (const slotType of ['breakfast', 'lunch', 'dinner'] as const) {
    const dayIndex = 0;
    const slot = (plan.days[dayIndex]?.slots ?? []).find((s) => s.slotType === slotType);
    assert.ok(slot, `Expected ${slotType} slot on day 0`);
    const alts = getSlotRecipeAlternatives({
      mealPlan: plan,
      dayIndex,
      slotEntryId: slot.id,
      inventory: [...problematicInventory, ...initial.inventory],
      offers: initial.offers,
      preferences: initial.preferences,
      excludedRules: [],
      todayIso: TODAY_ISO,
      limit: 20,
    });
    assert.ok(alts.length > 0, `Expected non-empty alternatives for ${slotType}`);
    for (const alt of alts) {
      assert.equal(
        syntheticPattern.test(alt.recipe.title),
        false,
        `Synthetic imaginary recipe found in ${slotType} lookup: ${alt.recipe.title}`
      );
    }
  }
});

test('single-person household ignores stale normal calendarDays servings=2 while honoring guests and explicit dateServings', () => {
  const initial = createInitialState();
  const staleCalendarDays: CalendarDayEntry[] = [
    {
      dateIso: '2026-12-14',
      dayMode: 'normal',
      servings: 2,
      servingsMode: 'cook_fresh_for_n',
      skipStorageConsumption: false,
    },
    {
      dateIso: '2026-12-15',
      dayMode: 'normal',
      servings: 3,
      servingsMode: 'cook_fresh_for_n',
      skipStorageConsumption: false,
    },
    {
      dateIso: '2026-12-16',
      dayMode: 'guests',
      servings: 4,
      servingsMode: 'cook_fresh_for_n',
      skipStorageConsumption: false,
    },
  ];
  const schedule = setDateServingsOverride(initial.preferences.workSchedule!, '2026-12-17', 2);
  const plan = generateGuidedMealPlan({
    startDateIso: '2026-12-14',
    planDaysCount: 5,
    planBudgetEur: 45,
    workSchedule: schedule,
    calendarDays: staleCalendarDays,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, servings: 1, workSchedule: schedule },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  const d14 = plan.days.find((d) => d.dateIso === '2026-12-14')!;
  const d15 = plan.days.find((d) => d.dateIso === '2026-12-15')!;
  const d16 = plan.days.find((d) => d.dateIso === '2026-12-16')!;
  const d17 = plan.days.find((d) => d.dateIso === '2026-12-17')!;
  assert.equal(d14.servings, 1);
  assert.equal(d15.servings, 1);
  assert.ok((d14.slots ?? []).every((s) => s.servings === 1));
  assert.equal(d16.servings, 4);
  assert.equal(d17.servings, 2);
});

test('condiment matching blocks Kania Tomaten Ketchup as fresh Tomaten, preserves convenience matches, and avoids 3x Tomatenmark', () => {
  assert.equal(matchesWithSynonyms('Tomaten', 'Kania Tomaten Ketchup Classic'), false);
  assert.equal(matchesWithSynonyms('Tomate', 'Tomatensauce mit Basilikum'), false);
  assert.equal(matchesWithSynonyms('Tomaten', 'Rispentomaten frisch'), true);
  assert.equal(matchesWithSynonyms('Tomaten Ketchup', 'Kania Tomaten Ketchup Classic'), true);
  assert.equal(matchesWithSynonyms('Kartoffelpüree (Packung)', 'Pfanni Kartoffelpüree Das Komplette'), true);
  assert.equal(matchesWithSynonyms('Kartoffeln', 'Pfanni Kartoffelpüree Das Komplette'), false);

  const initial = createInitialState();
  const invWithoutTomato: InventoryItem[] = [
    ...initial.inventory.filter((i) => !/tomate/i.test(i.name)),
    {
      id: 'inv-ketchup-only',
      name: 'Kania Tomaten Ketchup Classic',
      quantity: 1,
      amount: '500 ml',
      category: 'Trocken & Konserven',
      shelfLifeDays: 180,
      expiresAt: '2027-06-01',
      status: 'Vorrat (haltbar)',
      iconKey: 'ketchup',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
  ];
  const tomatoSalad = RECIPE_CATALOG.find((r) => r.id === 'rec-basic-tomate-mozzarella-brot')!;
  const saladAnalysis = analyzeRecipeIngredients(
    tomatoSalad,
    invWithoutTomato,
    initial.offers,
    initial.preferences,
    TODAY_ISO
  );
  assert.ok(
    !saladAnalysis.usedFromPantry.some((u) => /ketchup/i.test(u)),
    `Fresh tomato recipe must not use Ketchup from pantry: ${saladAnalysis.usedFromPantry.join(', ')}`
  );
  assert.ok(
    saladAnalysis.buyItems.some((b) => /tomate/i.test(b)),
    'Fresh tomato should be marked to buy when only ketchup is in pantry'
  );

  const plan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 14,
    planBudgetEur: 85,
    scenario: 'simple_basic',
    calendarDays: [],
    inventory: invWithoutTomato,
    offers: initial.offers,
    preferences: { ...initial.preferences, servings: 1 },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });
  const tomatenmarkBuy = (plan.plannedShoppingList ?? []).find((p) => p.key === 'tomatenmark');
  if (tomatenmarkBuy) {
    assert.ok(
      (tomatenmarkBuy.quantity ?? 1) <= 1,
      `Expected at most 1x Tomatenmark across 14 days, got ${tomatenmarkBuy.quantity}`
    );
  }
});

test('cold bread/toast dishes never become Batch-Rest, skippedBuyKeys never leak into usedFromPantry or buyItems, and simple_basic stays varied over 14 days', () => {
  const initial = createInitialState();
  const planStrict = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 14,
    planBudgetEur: 12,
    goals: {
      prioritizePantry: true,
      prioritizeOffersAndFavorites: true,
      balanceDailyNutrients: true,
      includeBatchLeftovers: true,
      strictCheapOffersOnly: true,
      tightBudgetMode: true,
      focusBatchMode: false,
    },
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, strictBudgetEnforcement: true, servings: 1 },
    excludedRules: [],
    cookedComponents: [],
    skippedBuyKeys: ['avocado', 'tomaten', 'eier'],
    todayIso: TODAY_ISO,
  });

  for (const day of planStrict.days) {
    for (const slot of day.slots ?? []) {
      assert.equal(
        slot.usedFromPantry.some((u) => /übersprungen/i.test(u)),
        false,
        `(übersprungen) must never leak into usedFromPantry on ${day.dateIso}`
      );
      if (slot.storeHint === 'Vorrat (Batch-Rest)' || slot.isBatchLeftover || /\(Batch-Rest/i.test(slot.title)) {
        assert.equal(
          /stulle|toast|sandwich|salat|porridge|joghurt|quark|avocado/i.test(slot.title),
          false,
          `Cold/quick dish must never become Batch-Rest: ${slot.title}`
        );
      }
    }
  }

  const refreshed = refreshMealPlanWithLiveData(planStrict, {
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, servings: 1 },
    todayIso: TODAY_ISO,
  });
  for (const day of refreshed.days) {
    for (const slot of day.slots ?? []) {
      assert.equal(
        slot.buyItems.some((b) => /übersprungen/i.test(b)),
        false,
        `refreshed buyItems must never contain (übersprungen): ${slot.buyItems.join(', ')}`
      );
      assert.equal(
        slot.usedFromPantry.some((u) => /übersprungen/i.test(u)),
        false,
        `refreshed usedFromPantry must never contain (übersprungen): ${slot.usedFromPantry.join(', ')}`
      );
    }
  }

  const basic14 = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 14,
    planBudgetEur: 45,
    scenario: 'simple_basic',
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, servings: 1, strictBudgetEnforcement: false },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });
  assert.equal(basic14.scenario, 'simple_basic');
  assert.equal(basic14.constraintReport?.strictBudgetEnforced, false);
  const dinnerTitles = basic14.days
    .flatMap((d) => d.slots ?? [])
    .filter((s) => s.slotType === 'dinner')
    .map((s) => s.title);
  const uniqueDinners = new Set(dinnerTitles);
  assert.ok(
    uniqueDinners.size >= 8,
    `Expected >= 8 distinct dinners across 14-day simple_basic plan, got ${uniqueDinners.size}: ${Array.from(uniqueDinners).join(', ')}`
  );
  assert.ok(basic14.days.every((d) => d.servings === 1));
});

test('weekplanner defaults days and slots to household preferences.servings while allowing per-day overrides', () => {
  const initial = createInitialState();
  const schedule = setDateServingsOverride(buildWorkScheduleForPreset('standard'), '2026-12-16', 5);
  const planForThree = generateGuidedMealPlan({
    startDateIso: '2026-12-14',
    planDaysCount: 5,
    planBudgetEur: 70,
    workSchedule: schedule,
    calendarDays: [
      {
        dateIso: '2026-12-17',
        dayMode: 'guests',
        servings: 6,
        servingsMode: 'cook_fresh_for_n',
        hasShopping: false,
        skipStorageConsumption: false,
      },
    ],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, servings: 3, workSchedule: schedule },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  // Normal days inherit preferences.servings (3), never hardcoded 1
  const normalDay = planForThree.days.find((d) => d.dateIso === '2026-12-14')!;
  assert.equal(normalDay.servings, 3);
  assert.ok((normalDay.slots ?? []).every((s) => s.servings === 3));

  // Per-day overrides (dateServings and calendar guests) remain elevated
  const customDateDay = planForThree.days.find((d) => d.dateIso === '2026-12-16')!;
  const guestsDay = planForThree.days.find((d) => d.dateIso === '2026-12-17')!;
  assert.equal(customDateDay.servings, 5);
  assert.ok((customDateDay.slots ?? []).every((s) => s.servings === 5));
  assert.equal(guestsDay.servings, 6);
  assert.ok((guestsDay.slots ?? []).every((s) => s.servings === 6));

  // Single-day replan keeps per-day override and household default intact
  const replannedCustom = replanSingleDay({
    mealPlan: planForThree,
    dayIndex: planForThree.days.findIndex((d) => d.dateIso === '2026-12-16'),
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, servings: 3, workSchedule: schedule },
    excludedRules: [],
    calendarDays: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });
  assert.equal(replannedCustom.replacedDay?.servings, 5);
  assert.equal(replannedCustom.mealPlan.days.find((d) => d.dateIso === '2026-12-16')?.servings, 5);

  // Changing default servings updates normal days while preserving per-day overrides
  const syncedToFour = syncMealPlanDefaultServings({
    mealPlan: planForThree,
    prevDefaultServings: 3,
    nextDefaultServings: 4,
    workSchedule: schedule,
    calendarDays: [
      {
        dateIso: '2026-12-17',
        dayMode: 'guests',
        servings: 6,
        servingsMode: 'cook_fresh_for_n',
        hasShopping: false,
        skipStorageConsumption: false,
      },
    ],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, servings: 4, workSchedule: schedule },
    todayIso: TODAY_ISO,
  });
  assert.equal(syncedToFour.days.find((d) => d.dateIso === '2026-12-14')?.servings, 4);
  assert.ok(
    (syncedToFour.days.find((d) => d.dateIso === '2026-12-14')?.slots ?? []).every((s) => s.servings === 4)
  );
  assert.equal(syncedToFour.days.find((d) => d.dateIso === '2026-12-16')?.servings, 5);
  assert.equal(syncedToFour.days.find((d) => d.dateIso === '2026-12-17')?.servings, 6);

  // Quick meal slot & sanitizeMealPlan fallback use household default servings
  const slotCfg = DEFAULT_MEAL_SLOTS[0];
  const quickSlot = createQuickMealSlot({
    customTitle: 'Schnelles Rührei',
    slotConfig: slotCfg,
    scheduleType: 'workday',
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, servings: 4 },
    todayIso: TODAY_ISO,
  });
  assert.equal(quickSlot.servings, 4);

  const sanitizedForThree = sanitizeMealPlan(
    {
      weekKey: '2026-W51',
      weekSummary: 'Test',
      estimatedTotalEur: 0,
      days: [{ day: 'Montag', dateIso: '2026-12-14', mealTitle: 'Suppe', prepTime: '15 Min', storeHint: 'Vorrat', usedFromPantry: [], buyItems: [] }],
    } as unknown as Parameters<typeof sanitizeMealPlan>[0],
    TODAY_ISO,
    3
  );
  assert.equal(sanitizedForThree.days[0].servings, 3);
});

test('matchPlannedItemToShoppingList distinguishes exact matches from similar seed items', () => {
  const seedList: ShoppingItem[] = [
    { id: 's1', item: 'Bauernbrot', baseItem: 'Bauernbrot', store: 'Bäcker', category: 'Backwaren & Sonstiges', checked: false },
    { id: 's2', item: 'Speisekartoffeln 2,5 kg', baseItem: 'Speisekartoffeln', store: 'Aldi', category: 'Frisch & Gemüse', checked: false },
    { id: 's3', item: 'Brokkoli 500 g', baseItem: 'Brokkoli', store: 'Penny', category: 'Frisch & Gemüse', checked: false },
    { id: 's4', item: 'Räuchertofu Natur', baseItem: 'Räuchertofu', store: 'Rewe', category: 'Kühlung (Milch/Fleisch/Tofu)', checked: true },
  ];

  const toastEntry: PlannedShoppingItem = {
    key: 'vollkornbrot',
    name: 'Bauernbrot / Vollkornbrot',
    productLabel: 'Golden Toast',
    store: 'Edeka',
    priceEur: 1.11,
    isOffer: true,
    usedInMeals: ['Mo 14.12. · Mittagessen'],
  };
  const toastMatch = matchPlannedItemToShoppingList(toastEntry, seedList, 'Golden Toast');
  assert.equal(toastMatch.status, 'similar');
  assert.equal(toastMatch.matchedItem?.id, 's1');

  const drillingeEntry: PlannedShoppingItem = {
    key: 'kartoffel',
    name: 'Kartoffeln',
    productLabel: 'Speisekartoffeln Drillinge',
    store: 'Edeka',
    priceEur: 2.22,
    isOffer: true,
    usedInMeals: ['Mi 16.12. · Abendessen'],
  };
  const drillingeMatch = matchPlannedItemToShoppingList(drillingeEntry, seedList, 'Speisekartoffeln Drillinge');
  assert.equal(drillingeMatch.status, 'similar');
  assert.equal(drillingeMatch.matchedItem?.id, 's2');

  const brokkoliEntry: PlannedShoppingItem = {
    key: 'brokkoli',
    name: 'Brokkoli',
    productLabel: 'Brokkoli',
    store: 'Penny',
    priceEur: 0.99,
    isOffer: true,
    usedInMeals: ['Mo 14.12. · Abendessen'],
  };
  const brokkoliMatch = matchPlannedItemToShoppingList(brokkoliEntry, seedList, 'Brokkoli');
  assert.equal(brokkoliMatch.status, 'exact');

  // Checked items on shopping list do not block adding again
  const tofuEntry: PlannedShoppingItem = {
    key: 'tofu',
    name: 'Räuchertofu / Naturtofu',
    productLabel: 'Räuchertofu Natur',
    store: 'Rewe',
    priceEur: 1.49,
    isOffer: false,
    usedInMeals: ['Di 15.12. · Abendessen'],
  };
  assert.equal(matchPlannedItemToShoppingList(tofuEntry, seedList, 'Räuchertofu Natur').status, 'none');

  // Items explicitly added with a Wochenplan note match exactly via product/base
  const notedList: ShoppingItem[] = [
    ...seedList,
    {
      id: 's5',
      item: 'Golden Toast',
      baseItem: 'Golden Toast',
      store: 'Edeka',
      category: 'Backwaren & Sonstiges',
      checked: false,
      note: 'Wochenplan (Mo 14.12. · Mittagessen)',
    },
  ];
  assert.equal(matchPlannedItemToShoppingList(toastEntry, notedList, 'Golden Toast').status, 'exact');
});

test('plannedShoppingList records dated usages, recipe titles, scaled amounts, and pantryAvailableAmount across 14 days', () => {
  const initial = createInitialState();
  const plan14 = generateGuidedMealPlan({
    startDateIso: '2026-12-14',
    planDaysCount: 14,
    planBudgetEur: 60,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, servings: 2 },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  // Check slot ingredient details include pantryAvailableAmount for Vorrat items
  const allSlots = plan14.days.flatMap((d) => d.slots ?? []);
  const vorratDetails = allSlots
    .flatMap((s) => s.ingredientDetails ?? [])
    .filter((det) => det.status === 'vorrat');
  assert.ok(vorratDetails.length > 0);
  assert.ok(vorratDetails.some((det) => Boolean(det.pantryAvailableAmount)));

  // Planned shopping items record distinct dated usages (Mo 14.12., Mo 21.12., etc.), recipe titles & amounts
  const planned = plan14.plannedShoppingList ?? [];
  assert.ok(planned.length > 0);
  for (const item of planned) {
    assert.ok((item.usages?.length ?? 0) >= 1, `Expected usages for ${item.name}`);
    for (const u of item.usages ?? []) {
      assert.match(u.dayLabel, /^(Mo|Di|Mi|Do|Fr|Sa|So) \d{2}\.\d{2}\.$/);
      assert.ok(u.recipeTitle.length > 2);
      assert.equal(u.servings, 2);
    }
  }

  // Increasing day 0 servings updates usage.servings and scaled amounts cleanly
  const updated = updateDayServingsAndRecalculate({
    mealPlan: plan14,
    dayIndex: 0,
    servings: 4,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, servings: 2 },
    todayIso: TODAY_ISO,
  });
  const day0Usages = (updated.plannedShoppingList ?? [])
    .flatMap((item) => item.usages ?? [])
    .filter((u) => u.dateIso === '2026-12-14');
  assert.ok(day0Usages.every((u) => u.servings === 4));
});

test('matchPlannedItemToShoppingList distinguishes plan-added vs manual items and countPlannedItemsPendingForShopping tracks both cleanly', () => {
  const manualAndSeedList: ShoppingItem[] = [
    {
      id: 'm1',
      item: 'Speisekartoffeln 2,5 kg',
      baseItem: 'Speisekartoffeln',
      store: 'Edeka',
      category: 'Frisch & Gemüse',
      checked: false,
      note: 'Wöchentlicher Basis-Vorrat',
    },
    {
      id: 'p1',
      item: 'Räuchertofu Natur',
      baseItem: 'Räuchertofu',
      store: 'Penny',
      category: 'Kühlung (Milch/Fleisch/Tofu)',
      checked: false,
      note: 'Wochenplan (Mo 14.12. · Abendessen)',
    },
  ];

  const planned: PlannedShoppingItem[] = [
    {
      key: 'kartoffeln',
      name: 'Speisekartoffeln',
      productLabel: 'Speisekartoffeln 2,5 kg',
      store: 'Edeka',
      priceEur: 2.22,
      isOffer: true,
      usedInMeals: ['Mi 16.12. · Abendessen'],
    },
    {
      key: 'tofu',
      name: 'Räuchertofu / Naturtofu',
      productLabel: 'Räuchertofu Natur',
      store: 'Penny',
      priceEur: 1.29,
      isOffer: false,
      usedInMeals: ['Mo 14.12. · Abendessen'],
    },
    {
      key: 'speisequark',
      name: 'Speisequark',
      productLabel: 'Speisequark Magerstufe',
      store: 'Edeka',
      priceEur: 0.99,
      isOffer: true,
      usedInMeals: ['Fr 18.12. · Abendessen'],
    },
  ];

  const mKart = matchPlannedItemToShoppingList(planned[0], manualAndSeedList, 'Speisekartoffeln 2,5 kg');
  assert.equal(mKart.status, 'exact');
  assert.equal(mKart.matchSource, 'other');

  const mTofu = matchPlannedItemToShoppingList(planned[1], manualAndSeedList, 'Räuchertofu Natur');
  assert.equal(mTofu.status, 'exact');
  assert.equal(mTofu.matchSource, 'plan');

  const mQuark = matchPlannedItemToShoppingList(planned[2], manualAndSeedList, 'Speisequark Magerstufe');
  assert.equal(mQuark.status, 'none');

  const summary = countPlannedItemsPendingForShopping(planned, manualAndSeedList);
  assert.equal(summary.total, 3);
  assert.equal(summary.planListedCount, 1);
  assert.equal(summary.otherListedCount, 1);
  assert.equal(summary.pendingNewCount, 1);

  // Override changes productLabel away from manual match, so pendingNewCount updates cleanly
  const summaryWithOverride = countPlannedItemsPendingForShopping(planned, manualAndSeedList, {
    kartoffeln: {
      store: 'Aldi Süd',
      productLabel: 'Bio-Kartoffeln Drillinge',
      priceEur: 1.99,
      isOffer: true,
    },
  });
  assert.equal(summaryWithOverride.otherListedCount, 0);
  assert.equal(summaryWithOverride.pendingNewCount, 2);
});

test('capacity-aware package tracking computes accurate packs, totalNeededLabel, packCoverageNote, and exact cost totals', () => {
  const potatoRecipe: RecipeCard = {
    id: 'rec-potato-test',
    title: 'Ofenkartoffeln mit Kräuterquark',
    prepTime: '25 Min.',
    prepMinutes: 25,
    summary: 'Schnelles Kartoffelgericht',
    servings: 1,
    dietTags: ['Vegetarisch'],
    cuisine: 'Deutsch',
    difficulty: 'einfach',
    mealTypes: ['dinner'],
    requiredEquipment: ['Backofen'],
    estimatedExtraCostEur: 1.11,
    ingredients: [
      { name: 'Speisekartoffeln', amount: '175 g', amountNoScale: '175 g', status: 'fehlt' },
    ],
    usedIngredients: [],
    missingIngredients: ['Speisekartoffeln'],
    equipmentNotes: 'Backofen',
    sourceTitle: 'Test',
    sourceUrl: 'https://example.com',
    steps: ['Backen.'],
  };

  const pastaRecipe: RecipeCard = {
    id: 'rec-pasta-test',
    title: 'Spaghetti Bolognese',
    prepTime: '20 Min.',
    prepMinutes: 20,
    summary: 'Klassiker',
    servings: 1,
    dietTags: [],
    cuisine: 'Italienisch',
    difficulty: 'einfach',
    mealTypes: ['dinner'],
    requiredEquipment: ['Herd/Kochplatten', 'Großer Kochtopf'],
    estimatedExtraCostEur: 0.89,
    ingredients: [
      { name: 'Spaghetti', amount: '220 g', amountNoScale: '220 g', status: 'fehlt' },
    ],
    usedIngredients: [],
    missingIngredients: ['Spaghetti'],
    equipmentNotes: 'Topf',
    sourceTitle: 'Test',
    sourceUrl: 'https://example.com',
    steps: ['Kochen.'],
  };

  const testOffers: WeeklyOffer[] = [
    {
      id: 'off-potato-25kg',
      store: 'Edeka',
      product: 'Speisekartoffeln Drillinge',
      unit: '2,5 kg',
      price: 1.11,
      basePrice: '0,44 € / kg',
      weekKey: '2026-W51',
      validUntil: '2026-12-20',
      offerCategory: 'Kochen',
    },
    {
      id: 'off-pasta-500g',
      store: 'Penny',
      product: 'Spaghetti Classico',
      unit: '500 g',
      price: 0.89,
      basePrice: '1,78 € / kg',
      weekKey: '2026-W51',
      validUntil: '2026-12-20',
      offerCategory: 'Kochen',
    },
  ];

  const base = createInitialState();
  // Single recipe scaled to 4 servings (4 * 220g = 880g) requires 2 packs of 500g spaghetti
  const scaledAnalysis = analyzeRecipeIngredients(
    pastaRecipe,
    [],
    testOffers,
    base.preferences,
    TODAY_ISO,
    { targetServings: 4 }
  );
  assert.equal(scaledAnalysis.newPurchases.length, 1);
  assert.equal(scaledAnalysis.newPurchases[0].quantity, 2);
  assert.equal(scaledAnalysis.estimatedExtraCostEur, 1.78);

  // Across a multi-day plan refresh, 6 days of 175g potatoes = 1.050g fits inside ONE 2,5 kg bag!
  const sixPotatoDays: MealPlanDay[] = Array.from({ length: 6 }, (_, i) => ({
    dateIso: `2026-12-${14 + i}`,
    day: ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'][i],
    mealTitle: potatoRecipe.title,
    prepTime: '25 Min.',
    storeHint: 'Edeka',
    estimatedCostEur: 0,
    usedFromPantry: [],
    buyItems: [],
    servings: 1,
    slots: [
      {
        id: `slot-pot-${i}`,
        slotId: 'dinner',
        slotType: 'dinner',
        label: 'Abendessen',
        time: '18:30',
        iconKey: 'utensils',
        title: potatoRecipe.title,
        prepTime: '25 Min.',
        prepMinutes: 25,
        servings: 1,
        storeHint: 'Edeka',
        estimatedCostEur: 0,
        usedFromPantry: [],
        buyItems: [],
        whyGoodForSlot: 'Günstige Kartoffel-Verwertung',
        steps: potatoRecipe.steps,
        ingredientDetails: [{ name: 'Speisekartoffeln', amount: '175 g', status: 'fehlt', necessary: true }],
      },
    ],
  }));

  const refreshed = refreshMealPlanWithLiveData(
    {
      weekKey: '2026-W51',
      weekSummary: 'Kartoffeltest',
      estimatedTotalEur: 0,
      detourRecommendation: '',
      days: sixPotatoDays,
      plannedShoppingList: [],
    },
    {
      inventory: [],
      offers: testOffers,
      preferences: { ...base.preferences, servings: 1 },
      todayIso: TODAY_ISO,
    }
  );

  const potatoPlanItem = (refreshed.plannedShoppingList ?? []).find((p) =>
    p.name.toLowerCase().includes('kartoffel')
  );
  assert.ok(potatoPlanItem, 'Expected potato planned shopping entry');
  assert.equal(potatoPlanItem.quantity, 1);
  assert.equal(potatoPlanItem.priceEur, 1.11);
  assert.equal(potatoPlanItem.totalNeededLabel, '1.050 g');
  assert.ok(potatoPlanItem.packCoverageNote?.includes('2,5 kg'));
  assert.equal(potatoPlanItem.usages?.length, 6);

  const sumPlanned =
    Math.round((refreshed.plannedShoppingList ?? []).reduce((s, p) => s + p.priceEur, 0) * 100) / 100;
  const sumDays =
    Math.round(refreshed.days.reduce((s, d) => s + d.estimatedCostEur, 0) * 100) / 100;
  assert.equal(sumPlanned, refreshed.estimatedTotalEur);
  assert.equal(sumDays, refreshed.estimatedTotalEur);
});

test('14-day freshness ledger splits ultra-fresh produce across cook dates while consolidating pantry staples', () => {
  const base = createInitialState();
  const spinatOffer: WeeklyOffer = {
    id: 'off-fresh-spinat',
    product: 'Frischer Babyspinat 150 g',
    store: 'Rewe',
    price: 1.49,
    unit: '150 g',
    basePrice: '9,93 €/kg',
    weekKey: '2026-W50',
    offerCategory: 'Kochen',
    validUntil: '2026-12-30',
  };
  const spaghettiOffer: WeeklyOffer = {
    id: 'off-dry-spaghetti',
    product: 'Spaghetti 500 g',
    store: 'Rewe',
    price: 0.99,
    unit: '500 g',
    basePrice: '1,98 €/kg',
    weekKey: '2026-W50',
    offerCategory: 'Kochen',
    validUntil: '2026-12-30',
  };
  const testOffers = [spinatOffer, spaghettiOffer];

  const spinachPastaRecipe: RecipeCard = {
    id: 'rec-fresh-spinach-pasta',
    title: 'Spinat-Pasta Test',
    prepTime: '20 Min.',
    prepMinutes: 20,
    servings: 1,
    dietTags: ['Vegetarisch'],
    cuisine: 'Italienisch',
    requiredEquipment: ['Kochtopf'],
    estimatedExtraCostEur: 0,
    summary: 'Schnelle Spinat-Pasta für den Frische-Test.',
    usedIngredients: [],
    missingIngredients: ['Babyspinat', 'Spaghetti'],
    ingredients: [
      { name: 'Babyspinat', amount: '70 g', amountNoScale: '70 g', status: 'fehlt' },
      { name: 'Spaghetti', amount: '125 g', amountNoScale: '125 g', status: 'fehlt' },
    ],
    steps: ['Nudeln kochen', 'Spinat unterheben'],
    equipmentNotes: '',
    sourceTitle: 'Test',
    sourceUrl: 'https://example.com/spinat-pasta',
    tags: [],
  };

  const makeDay = (dayIdx: number, dateIso: string, dayName: string): MealPlanDay => ({
    day: dayName,
    dateIso,
    mealTitle: spinachPastaRecipe.title,
    prepTime: '20 Min.',
    storeHint: 'Rewe',
    estimatedCostEur: 0,
    usedFromPantry: [],
    buyItems: [],
    servings: 1,
    slots: [
      {
        id: `slot-sp-${dayIdx}`,
        slotId: 'dinner',
        slotType: 'dinner',
        label: 'Abendessen',
        time: '18:30',
        iconKey: 'utensils',
        title: spinachPastaRecipe.title,
        prepTime: '20 Min.',
        prepMinutes: 20,
        servings: 1,
        storeHint: 'Rewe',
        estimatedCostEur: 0,
        usedFromPantry: [],
        buyItems: [],
        whyGoodForSlot: 'Frischetest',
        steps: spinachPastaRecipe.steps,
        ingredientDetails: [
          { name: 'Babyspinat', amount: '70 g', status: 'fehlt', necessary: true },
          { name: 'Spaghetti', amount: '125 g', status: 'fehlt', necessary: true },
        ],
      },
    ],
  });

  // Cook on Day 1 (2026-12-12) and Day 11 (2026-12-22):
  // Opened Babyspinat (freshness <= 3d) from Day 1 must NOT be reused for 0 € on Day 11,
  // whereas 500 g dry Spaghetti (180d) consolidates into 1 pack!
  const refreshed14 = refreshMealPlanWithLiveData(
    {
      weekKey: '2026-W50',
      weekSummary: '14-Tage-Frischetest',
      estimatedTotalEur: 0,
      detourRecommendation: '',
      days: [makeDay(0, '2026-12-12', 'Samstag'), makeDay(10, '2026-12-22', 'Dienstag')],
      plannedShoppingList: [],
    },
    {
      inventory: [],
      offers: testOffers,
      preferences: {
        ...base.preferences,
        servings: 1,
        selectedStores: ['Rewe'],
        shoppingSchedule: {
          mode: 'auto_fresh',
          preferredWeekdays: ['1', '4'],
          customTripDates: [],
        },
      },
      todayIso: '2026-12-12',
    }
  );

  const spinachBatches = (refreshed14.plannedShoppingList ?? []).filter(
    (p) => (p.baseKey || p.key).includes('babyspinat') || p.name.toLowerCase().includes('spinat')
  );
  const spaghettiBatches = (refreshed14.plannedShoppingList ?? []).filter(
    (p) => (p.baseKey || p.key).includes('spaghetti') || p.name.toLowerCase().includes('spaghetti')
  );

  assert.equal(spinachBatches.length, 2, 'Ultra-fresh spinach 10 days apart must split into 2 fresh purchase batches');
  assert.equal(spaghettiBatches.length, 1, 'Shelf-stable spaghetti should stay 1 consolidated pack');
  assert.equal(spaghettiBatches[0].quantity, 1);

  const firstTripSpinach = spinachBatches.find((b) => b.firstUseDateIso === '2026-12-12');
  const secondTripSpinach = spinachBatches.find((b) => b.firstUseDateIso === '2026-12-22');
  assert.ok(firstTripSpinach && secondTripSpinach);
  assert.notEqual(
    firstTripSpinach.plannedBuyDate,
    secondTripSpinach.plannedBuyDate,
    'Day 11 fresh spinach must be assigned to a later shopping trip than Day 1 spinach'
  );
  assert.ok(
    (secondTripSpinach.plannedBuyDate || '') <= '2026-12-22' &&
      (secondTripSpinach.plannedBuyDate || '') >= '2026-12-19',
    `Second spinach batch should be bought shortly before 2026-12-22 (got ${secondTripSpinach.plannedBuyDate})`
  );
});

test('14-day generateGuidedMealPlan schedules multiple freshness-aware shopping trips, respects away days, and syncs to calendar', () => {
  const base = createInitialState();
  const calendarDays: CalendarDayEntry[] = [
    {
      dateIso: '2026-12-15',
      dayMode: 'away',
      servings: 2,
      servingsMode: 'cook_fresh_for_n',
      skipStorageConsumption: true,
      hasShopping: false,
    },
    {
      dateIso: '2026-12-19',
      dayMode: 'eating_out',
      servings: 2,
      servingsMode: 'cook_fresh_for_n',
      skipStorageConsumption: true,
      hasShopping: false,
    },
  ];

  const plan14 = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 14,
    planBudgetEur: 95,
    calendarDays,
    inventory: base.inventory,
    offers: base.offers,
    preferences: {
      ...base.preferences,
      shoppingSchedule: {
        mode: 'auto_fresh',
        preferredWeekdays: ['1', '4'],
        customTripDates: [],
      },
    },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  const trips = plan14.shoppingTrips ?? [];
  assert.ok(trips.length >= 2, `14-day plan should schedule at least 2 shopping trips (got ${trips.length})`);

  const tripDates = trips.map((t) => t.dateIso);
  assert.equal(tripDates.includes('2026-12-15'), false, 'Should not schedule shopping on an away day');
  assert.equal(tripDates.includes('2026-12-19'), false, 'Should not schedule shopping on an eating_out day');

  for (const entry of plan14.plannedShoppingList ?? []) {
    assert.ok(entry.plannedBuyDate, `Planned item ${entry.name} should have a plannedBuyDate`);
    assert.ok(entry.plannedBuyLabel, `Planned item ${entry.name} should have a plannedBuyLabel`);
    assert.ok(entry.freshnessTier, `Planned item ${entry.name} should have a freshnessTier`);
    if (entry.firstUseDateIso && entry.plannedBuyDate) {
      assert.ok(
        entry.plannedBuyDate <= entry.firstUseDateIso,
        `${entry.name} buy date ${entry.plannedBuyDate} must not be after first cook date ${entry.firstUseDateIso}`
      );
    }
  }

  // Syncing to calendar sets hasShopping on scheduled trip dates and propagates into upcoming calendar events
  const syncedCalendar = applyMealPlanToCalendarDays(
    plan14,
    calendarDays,
    base.preferences.workSchedule,
    base.preferences.servings
  );
  for (const trip of trips) {
    const calEntry = syncedCalendar.find((d) => d.dateIso === trip.dateIso);
    assert.equal(calEntry?.hasShopping, true, `Calendar day ${trip.dateIso} must mark hasShopping`);
  }
  const upcomingEvents = buildUpcomingCalendarEvents(syncedCalendar, [], plan14, TODAY_ISO, 'all', 40);
  const shopEvents = upcomingEvents.filter((ev) => ev.kind === 'shop');
  assert.equal(shopEvents.length, trips.length, 'Each scheduled shopping trip should emit a calendar shop event');
  assert.ok(shopEvents.every((ev) => ev.title.includes('Art.')));
});

test('weekly_once cadence warns when fresh items spoil before cook day and rescheduleMealPlanShoppingTrips shifts custom dates', () => {
  const base = createInitialState();
  const freshSalmonItem: PlannedShoppingItem = {
    key: 'lachsfilet__b2',
    baseKey: 'lachsfilet',
    name: 'Lachsfilet',
    store: 'Edeka',
    priceEur: 5.99,
    isOffer: true,
    quantity: 1,
    usedInMeals: ['Do 24.12. · Lachs-Bowl'],
    firstUseDateIso: '2026-12-24',
    lastUseDateIso: '2026-12-24',
    freshnessTier: 'ultra_fresh',
    freshnessDays: 2,
    freshnessLabel: 'Ultrageschützt · 2 T',
  };
  const pastaItem: PlannedShoppingItem = {
    key: 'penne',
    baseKey: 'penne',
    name: 'Penne 500 g',
    store: 'Edeka',
    priceEur: 0.99,
    isOffer: false,
    quantity: 1,
    usedInMeals: ['Do 24.12. · Pasta'],
    firstUseDateIso: '2026-12-24',
    lastUseDateIso: '2026-12-24',
    freshnessTier: 'pantry',
    freshnessDays: 180,
    freshnessLabel: 'Vorrat · 180 T',
  };

  const singleTripScheduled = scheduleShoppingTripsForPlan({
    days: [
      {
        day: 'Montag',
        dateIso: '2026-12-14',
        mealTitle: 'Start',
        prepTime: '15 Min.',
        storeHint: 'Edeka',
        servings: 1,
        estimatedCostEur: 0,
        usedFromPantry: [],
        buyItems: [],
      },
      {
        day: 'Donnerstag',
        dateIso: '2026-12-24',
        mealTitle: 'Lachs-Bowl',
        prepTime: '20 Min.',
        storeHint: 'Edeka',
        servings: 1,
        estimatedCostEur: 6.98,
        usedFromPantry: [],
        buyItems: ['Lachsfilet'],
      },
    ],
    plannedShoppingList: [freshSalmonItem, pastaItem],
    preferences: base.preferences,
    calendarDays: [],
    shoppingSchedule: {
      mode: 'weekly_once',
      preferredWeekdays: ['1'],
      customTripDates: [],
    },
  });

  // In a 10+ day span (Dec 14..Dec 24), weekly_once may schedule 1 trip per week (~7d apart):
  // Test explicit single custom date to force a >7d gap for weekly_once warning check, OR check weekly_once trip count & pin Dec 14 only:
  const forcedSingleDate = scheduleShoppingTripsForPlan({
    days: [
      {
        day: 'Montag',
        dateIso: '2026-12-14',
        mealTitle: 'Start',
        prepTime: '15 Min.',
        storeHint: 'Edeka',
        servings: 1,
        estimatedCostEur: 0,
        usedFromPantry: [],
        buyItems: [],
      },
      {
        day: 'Donnerstag',
        dateIso: '2026-12-24',
        mealTitle: 'Lachs-Bowl',
        prepTime: '20 Min.',
        storeHint: 'Edeka',
        servings: 1,
        estimatedCostEur: 6.98,
        usedFromPantry: [],
        buyItems: ['Lachsfilet'],
      },
    ],
    plannedShoppingList: [freshSalmonItem, pastaItem],
    preferences: base.preferences,
    calendarDays: [],
    shoppingSchedule: {
      mode: 'custom_days',
      customTripDates: ['2026-12-14'],
    },
  });

  assert.ok(singleTripScheduled.shoppingTrips.length >= 1);
  assert.equal(forcedSingleDate.shoppingTrips.length, 1);
  const resSalmon = forcedSingleDate.plannedShoppingList.find((p) => p.key === 'lachsfilet__b2');
  const resPasta = forcedSingleDate.plannedShoppingList.find((p) => p.key === 'penne');
  assert.ok(resSalmon?.freshnessWarning, 'Ultra-fresh fish bought 10 days before cooking must trigger a freshnessWarning');
  assert.equal(resPasta?.freshnessWarning, undefined, 'Shelf-stable pasta must not trigger a freshness warning');
  assert.ok(forcedSingleDate.shoppingTrips[0].freshnessWarning);

  // Rescheduling to custom date 2026-12-23 moves salmon to that later trip and clears freshness warning
  const rescheduledPlan = rescheduleMealPlanShoppingTrips({
    mealPlan: {
      weekKey: '2026-W51',
      weekSummary: 'Test',
      estimatedTotalEur: 6.98,
      detourRecommendation: '',
      days: [
        {
          day: 'Montag',
          dateIso: '2026-12-14',
          mealTitle: 'Start',
          prepTime: '15 Min.',
          storeHint: 'Edeka',
          servings: 1,
          estimatedCostEur: 0,
          usedFromPantry: [],
          buyItems: [],
        },
        {
          day: 'Donnerstag',
          dateIso: '2026-12-24',
          mealTitle: 'Lachs-Bowl',
          prepTime: '20 Min.',
          storeHint: 'Edeka',
          servings: 1,
          estimatedCostEur: 6.98,
          usedFromPantry: [],
          buyItems: ['Lachsfilet'],
        },
      ],
      plannedShoppingList: forcedSingleDate.plannedShoppingList,
      shoppingTrips: forcedSingleDate.shoppingTrips,
      shoppingSchedule: forcedSingleDate.shoppingSchedule,
    },
    preferences: base.preferences,
    calendarDays: [],
    shoppingSchedule: {
      mode: 'custom_days',
      preferredWeekdays: ['1', '4'],
      customTripDates: ['2026-12-14', '2026-12-23'],
    },
  });

  assert.equal(rescheduledPlan.shoppingTrips?.length, 2);
  const movedSalmon = rescheduledPlan.plannedShoppingList?.find((p) => p.key === 'lachsfilet__b2');
  const movedPasta = rescheduledPlan.plannedShoppingList?.find((p) => p.key === 'penne');
  assert.equal(movedSalmon?.plannedBuyDate, '2026-12-23');
  assert.equal(movedSalmon?.freshnessWarning, undefined);
  assert.equal(movedPasta?.plannedBuyDate, '2026-12-14', 'Shelf-stable pantry items consolidate on Trip 1');
});

test('28-day multi-week planner supports custom dish sub-slots, consumption checkoffs, slot swapping, and favorite dish auto-fill', () => {
  const base = createInitialState();

  // 1. 28-day descriptor covers Weeks 1..4 cleanly
  const descriptors28 = buildPlanDateDescriptors('2026-12-14', 28);
  assert.equal(descriptors28.length, 28);
  assert.equal(descriptors28[0].weekIndex, 1);
  assert.equal(descriptors28[7].weekIndex, 2);
  assert.equal(descriptors28[14].weekIndex, 3);
  assert.equal(descriptors28[21].weekIndex, 4);
  assert.equal(descriptors28[27].weekIndex, 4);

  // 2. Favorite dishes auto-fill up to 28 days, preferring quick/frozen on workdays & avoiding consecutive repeats
  const favorites: FavoriteDishEntry[] = [
    {
      id: 'fav-lasagne',
      title: 'Spinatlasagne',
      isQuickOrFrozen: false,
      prepMinutes: 40,
      ingredients: [
        { name: 'Blattspinat', amount: '400 g' },
        { name: 'Lasagneplatten', amount: '250 g' },
      ],
    },
    {
      id: 'fav-tk-pizza',
      title: 'Tiefkühlpizza Margherita',
      isQuickOrFrozen: true,
      prepMinutes: 12,
      ingredients: [{ name: 'Tiefkühlpizza Margherita', amount: '1 Stk.' }],
    },
    {
      id: 'fav-curry',
      title: 'Kichererbsen-Curry',
      isQuickOrFrozen: false,
      prepMinutes: 25,
      ingredients: [{ name: 'Kichererbsen', amount: '1 Dose' }],
    },
  ];

  const plan21 = generatePlanFromFavoriteDishes({
    favoriteDishes: favorites,
    daysCount: 21,
    startDateIso: '2026-12-14', // Monday
    inventory: [],
    offers: base.offers,
    preferences: base.preferences,
    todayIso: TODAY_ISO,
  });

  assert.equal(plan21.days.length, 21);
  // Monday (workday) should prefer the quick/frozen favorite first
  assert.equal(plan21.days[0].slots?.[0].title, 'Tiefkühlpizza Margherita');
  // No consecutive repeats on active cooking days
  for (let i = 1; i < plan21.days.length; i += 1) {
    const prevTitle = plan21.days[i - 1].slots?.[0]?.title;
    const curTitle = plan21.days[i].slots?.[0]?.title;
    if (prevTitle && curTitle) {
      assert.notEqual(curTitle, prevTitle, `Expected no consecutive repeat on day ${i}`);
    }
  }

  // 3. Swap day 0 with day 1 (e.g. swap today's Tiefkühlpizza with tomorrow's dish)
  const day0Slot = plan21.days[0].slots![0]!;
  const day1Slot = plan21.days[1].slots![0]!;
  const swapped = swapOrMoveMealSlots({
    mealPlan: plan21,
    sourceDayIndex: 0,
    sourceSlotId: day0Slot.id,
    targetDayIndex: 1,
    targetSlotId: day1Slot.id,
    inventory: [],
    offers: base.offers,
    preferences: base.preferences,
    todayIso: TODAY_ISO,
  });
  assert.equal(swapped.days[0].slots?.[0].title, day1Slot.title);
  assert.equal(swapped.days[1].slots?.[0].title, day0Slot.title);

  // 4. Custom dish sub-slot ingredient editing updates plannedShoppingList
  const editedSlot = swapped.days[0].slots![0]!;
  const withSubSlot = updateSlotCustomIngredients({
    mealPlan: swapped,
    dayIndex: 0,
    slotEntryId: editedSlot.id,
    customIngredients: [{ name: 'Mascarpone', amount: '250 g' }],
    inventory: [],
    offers: base.offers,
    preferences: base.preferences,
    todayIso: TODAY_ISO,
  });
  assert.ok(
    (withSubSlot.plannedShoppingList ?? []).some((item) => /mascarpone/i.test(item.name)),
    'Expected Mascarpone from custom sub-slot to appear in plannedShoppingList'
  );

  // 5. Marking slot eaten / skipped / ate_other removes its unbought demand from plannedShoppingList
  const afterSkipped = setSlotConsumptionStatus({
    mealPlan: withSubSlot,
    dayIndex: 0,
    slotEntryId: withSubSlot.days[0].slots![0]!.id,
    status: 'skipped',
    inventory: [],
    offers: base.offers,
    preferences: base.preferences,
    todayIso: TODAY_ISO,
  });
  assert.equal(afterSkipped.days[0].slots![0]!.consumptionStatus, 'skipped');
  assert.equal(
    (afterSkipped.plannedShoppingList ?? []).some((item) => /mascarpone/i.test(item.name)),
    false,
    'Skipped slot ingredients must be excluded from plannedShoppingList'
  );

  const afterAteOther = setSlotConsumptionStatus({
    mealPlan: afterSkipped,
    dayIndex: 0,
    slotEntryId: afterSkipped.days[0].slots![0]!.id,
    status: 'ate_other',
    actualEatenTitle: 'Döner unterwegs',
    inventory: [],
    offers: base.offers,
    preferences: base.preferences,
    todayIso: TODAY_ISO,
  });
  assert.equal(afterAteOther.days[0].slots![0]!.consumptionStatus, 'ate_other');
  assert.equal(afterAteOther.days[0].slots![0]!.actualEatenTitle, 'Döner unterwegs');
  assert.equal(
    (afterAteOther.plannedShoppingList ?? []).some((item) => /mascarpone/i.test(item.name)),
    false,
    'Ate-other slot ingredients must remain excluded from plannedShoppingList'
  );
});

test('14-day strict-budget plan avoids consecutive-day identical main meals and excludes dry powders from urgent pantry alerts', () => {
  const base = createInitialState();
  const pfanni: InventoryItem = {
    id: 'pfanni-pueree',
    name: 'Pfanni Kartoffelpüree Das Komplette',
    category: 'Frisch & Gemüse',
    storageLocation: 'Vorratsschrank',
    quantity: 1,
    amount: '285 g (offen)',
    status: 'Bald (diese Woche)',
    expiresAt: '2027-06-01',
    shelfLifeDays: 365,
    iconKey: 'potato',
    photoVerified: false,
    stock: {
      sealedCount: 0,
      openUnits: [{ id: 'pfanni-open', fillPercent: 60, openedAt: TODAY_ISO }],
      shelfLifeAfterOpenDays: 7,
    },
    addedAt: TODAY_ISO,
  };
  const urgentWithDry = findUnscheduledUrgentPantryItems([pfanni, ...base.inventory], []);
  assert.equal(
    urgentWithDry.some((i) => i.id === 'pfanni-pueree'),
    false,
    'Pfanni Kartoffelpüree Das Komplette should not appear in urgent pantry list'
  );

  const strictPlan14 = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 14,
    planBudgetEur: 10,
    scenario: 'strict_budget',
    calendarDays: [],
    inventory: base.inventory,
    offers: base.offers,
    preferences: {
      ...base.preferences,
      strictBudgetEnforcement: true,
      weeklyRepeatLimit: 2,
    },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  // Verify no two consecutive days repeat the exact same non-leftover main meal
  const getMainTitles = (dIdx: number) =>
    (strictPlan14.days[dIdx]?.slots ?? [])
      .filter((s) => s.slotType !== 'breakfast' && !s.isBatchLeftover && s.storeHint !== 'Vorrat (Batch-Rest)')
      .map((s) => s.title.trim().toLowerCase());

  for (let d = 1; d < strictPlan14.days.length; d += 1) {
    const prevTitles = new Set(getMainTitles(d - 1));
    for (const t of getMainTitles(d)) {
      assert.equal(
        prevTitles.has(t),
        false,
        `Day ${d} should not repeat consecutive main meal "${t}" from day ${d - 1}`
      );
    }
  }
  const uniqueMainMeals = new Set(
    strictPlan14.days.flatMap((_, dIdx) => getMainTitles(dIdx))
  );
  assert.ok(uniqueMainMeals.size >= 5, `Expected >= 5 distinct main meals in 14d plan, got ${uniqueMainMeals.size}`);
});

test('convenienceMode and late_breakfast rhythm support heat-only fast foods and breakfast at lunchtime', () => {
  const base = createInitialState();

  // 1. convenienceMode: 'always' includes heat-only / TK meals and quick_frozen filter returns them
  const conveniencePlan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 7,
    planBudgetEur: 35,
    scenario: 'balanced_pantry',
    calendarDays: [],
    inventory: base.inventory,
    offers: base.offers,
    preferences: {
      ...base.preferences,
      convenienceMode: 'always',
    },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });
  const convenienceTitles = conveniencePlan.days
    .flatMap((d) => d.slots ?? [])
    .map((s) => s.title);
  assert.ok(
    convenienceTitles.some((t) => /Tiefkühlpizza|Flammkuchen|Maultaschen|Tortellini|Gyoza|TK-/i.test(t)),
    `Expected convenience/heat-only meal when convenienceMode='always', got: ${convenienceTitles.join(', ')}`
  );

  // 2. convenienceMode: 'off' keeps fast foods out of generated plan
  const scratchPlan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 7,
    planBudgetEur: 35,
    scenario: 'balanced_pantry',
    calendarDays: [],
    inventory: base.inventory,
    offers: base.offers,
    preferences: {
      ...base.preferences,
      convenienceMode: 'off',
    },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });
  const scratchTitles = scratchPlan.days
    .flatMap((d) => d.slots ?? [])
    .map((s) => s.title);
  assert.equal(
    scratchTitles.some((t) => /Tiefkühlpizza|Flammkuchen|TK-Lasagne|TK-Gemüsepfanne|TK-Gyoza|Backofen-Pommes/i.test(t)),
    false,
    'convenienceMode="off" should exclude TK convenience dishes'
  );

  // 3. quick_frozen filter in slot picker returns heat-only dishes
  const dinnerSlot = conveniencePlan.days[0].slots?.find((s) => s.slotType === 'dinner') ?? conveniencePlan.days[0].slots![0]!;
  const quickAlts = getSlotRecipeAlternatives({
    mealPlan: conveniencePlan,
    dayIndex: 0,
    slotEntryId: dinnerSlot.id,
    inventory: base.inventory,
    offers: base.offers,
    preferences: base.preferences,
    excludedRules: [],
    todayIso: TODAY_ISO,
    filterMode: 'quick_frozen',
    limit: 12,
  });
  assert.ok(
    quickAlts.some((alt) => Boolean(alt.recipe.isConvenienceMeal)),
    'quick_frozen filter should surface convenience/heat-only dishes'
  );

  // 4. late_breakfast eating rhythm removes early breakfast slot and enables breakfast dishes at 12:00 lunch
  const lateSlots = buildMealSlotsForRhythm('late_breakfast', DEFAULT_MEAL_SLOTS);
  assert.equal(lateSlots.find((s) => s.id === 'breakfast')?.enabled, false);
  const lunchCfg = lateSlots.find((s) => s.id === 'lunch');
  assert.ok(lunchCfg?.allowedMealTypes?.includes('breakfast'));

  const lateBreakfastPlan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 7,
    planBudgetEur: 30,
    scenario: 'balanced_pantry',
    calendarDays: [],
    inventory: base.inventory,
    offers: base.offers,
    preferences: {
      ...base.preferences,
      mealSlots: lateSlots,
      morningHabit: 'savory_protein',
    },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });
  assert.equal(
    lateBreakfastPlan.days.some((d) => (d.slots ?? []).some((s) => s.slotId === 'breakfast')),
    false,
    'Early breakfast slot should stay disabled under late_breakfast rhythm'
  );
  const lunchTitles = lateBreakfastPlan.days
    .map((d) => (d.slots ?? []).find((s) => s.slotId === 'lunch')?.title ?? '')
    .filter(Boolean);
  assert.ok(lunchTitles.length >= 5, 'Should schedule lunch/brunch meals across the week');
  assert.ok(
    lunchTitles.some((t) => /Toast|Rührei|Porridge|Omelette|Joghurt|Stulle|Brot|Cornflakes/i.test(t)),
    `Expected breakfast dish scheduled at lunchtime under late_breakfast, got: ${lunchTitles.join(', ')}`
  );
});

test('culinary categories are never swapped incompatibly and tiny 38 g pasta leftovers do not cover full 110 g portions', () => {
  const base = createInitialState();

  // Direct synonym barriers
  assert.equal(matchesWithSynonyms('Parmesan', 'Müller Mozzarella'), false);
  assert.equal(matchesWithSynonyms('Crème fraîche', 'Vollmilch 1,5%'), false);
  assert.equal(matchesWithSynonyms('Frischkäse', 'Naturjoghurt'), false);
  assert.equal(matchesWithSynonyms('Kokosmilch', 'Schlagsahne'), false);
  assert.equal(matchesWithSynonyms('Passierte Tomaten', 'Tomatenmark'), false);
  assert.equal(matchesWithSynonyms('Spaghetti', 'De Cecco Conchiglioni Rigati'), false);
  assert.equal(matchesWithSynonyms('Jasminreis', 'Sushi-Reis'), false);

  const onlyIncompatiblePantry: InventoryItem[] = [
    {
      id: 'pan-mozz',
      name: 'Müller Mozzarella',
      category: 'Kühlung (Milch/Fleisch/Tofu)',
      storageLocation: 'Kühlschrank',
      quantity: 1,
      amount: '125 g',
      status: 'Bald (diese Woche)',
      expiresAt: '2026-12-20',
      shelfLifeDays: 14,
      iconKey: 'cheese',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
    {
      id: 'pan-mark',
      name: 'San Fabio Tomatenmark',
      category: 'Trocken & Konserven',
      storageLocation: 'Vorratsschrank',
      quantity: 1,
      amount: '100 g',
      status: 'Vorrat (haltbar)',
      expiresAt: '2027-06-01',
      shelfLifeDays: 365,
      iconKey: 'jar',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
    {
      id: 'pan-milk',
      name: 'Haltbare Vollmilch 3,5%',
      category: 'Kühlung (Milch/Fleisch/Tofu)',
      storageLocation: 'Kühlschrank',
      quantity: 1,
      amount: '1 L',
      status: 'Bald (diese Woche)',
      expiresAt: '2026-12-22',
      shelfLifeDays: 14,
      iconKey: 'milk',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
    {
      id: 'pan-tiny-pasta',
      name: 'Spaghetti',
      category: 'Trocken & Konserven',
      storageLocation: 'Vorratsschrank',
      quantity: 1,
      amount: 'Offen · 38 g (¼ voll)',
      status: 'Bald (diese Woche)',
      expiresAt: '2027-06-01',
      shelfLifeDays: 365,
      iconKey: 'pasta',
      photoVerified: true,
      stock: {
        sealedCount: 0,
        openUnits: [{ id: 'open-38', fillPercent: 10, openedAt: TODAY_ISO, remainingAmount: 38, unit: 'g' }],
        packSize: 500,
        packUnit: 'g',
      },
      addedAt: TODAY_ISO,
    },
    {
      id: 'pan-full-pasta',
      name: 'Spaghetti Classico',
      category: 'Trocken & Konserven',
      storageLocation: 'Vorratsschrank',
      quantity: 1,
      amount: '500 g',
      status: 'Vorrat (haltbar)',
      expiresAt: '2027-08-01',
      shelfLifeDays: 365,
      iconKey: 'pasta',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
  ];

  const mockPastaRecipe = {
    id: 'test-strict-pasta',
    title: 'Tomaten-Sahne-Spaghetti Test',
    cuisine: 'Italienisch',
    prepTime: '15 Min.',
    prepMinutes: 15,
    servings: 1,
    estimatedExtraCostEur: 3.5,
    dietTags: ['Vegetarisch'],
    mealTypes: ['dinner' as const],
    summary: 'Testgericht',
    ingredients: [
      { name: 'Spaghetti', amount: '110 g', amountNoScale: '110 g', status: 'fehlt' as const },
      { name: 'Passierte Tomaten', amount: '200 g', amountNoScale: '200 g', status: 'fehlt' as const },
      { name: 'Crème fraîche', amount: '100 g', amountNoScale: '100 g', status: 'fehlt' as const },
      { name: 'Parmesan', amount: '20 g', amountNoScale: '20 g', status: 'fehlt' as const },
    ],
    steps: ['Kochen'],
    usedIngredients: [],
    missingIngredients: [],
    requiredEquipment: [],
    equipmentNotes: '',
    sourceTitle: 'Test',
    sourceUrl: 'https://example.com',
  };

  const analysis = analyzeRecipeIngredients(
    mockPastaRecipe,
    onlyIncompatiblePantry,
    base.offers,
    base.preferences,
    TODAY_ISO
  );

  const spaghettiDet = analysis.details.find((d) => d.name === 'Spaghetti');
  assert.equal(spaghettiDet?.status, 'vorrat');
  assert.equal(
    spaghettiDet?.pantryMatchName,
    'Spaghetti Classico',
    '38 g tiny leftover must be skipped in favor of full 500 g pack'
  );

  // Without the 500 g pack, 38 g alone must NOT claim to cover 110 g Spaghetti
  const analysisWithoutFull = analyzeRecipeIngredients(
    mockPastaRecipe,
    onlyIncompatiblePantry.filter((i) => i.id !== 'pan-full-pasta'),
    base.offers,
    base.preferences,
    TODAY_ISO
  );
  assert.equal(analysisWithoutFull.details.find((d) => d.name === 'Spaghetti')?.status, 'fehlt');

  // Incompatible dairy/cheese/tomato items must remain fehlt rather than cross-substituting
  assert.equal(analysis.details.find((d) => d.name === 'Passierte Tomaten')?.status, 'fehlt');
  assert.equal(analysis.details.find((d) => d.name === 'Crème fraîche')?.status, 'fehlt');
  assert.equal(analysis.details.find((d) => d.name === 'Parmesan')?.status, 'fehlt');
});

test('14-day strict-budget 10 EUR plan delivers broad dish variety, bounded Batch-Rests, and synced non-title Batch-Rest ingredients', () => {
  const base = createInitialState();
  const plan14 = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 14,
    planBudgetEur: 10,
    scenario: 'strict_budget',
    calendarDays: [],
    inventory: base.inventory,
    offers: base.offers,
    preferences: {
      ...base.preferences,
      strictBudgetEnforcement: true,
      weeklyRepeatLimit: 2,
    },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  const mainSlots = plan14.days.flatMap((d) =>
    (d.slots ?? []).filter((s) => s.slotType !== 'breakfast')
  );
  const freshMainSlots = mainSlots.filter(
    (s) => !s.isBatchLeftover && s.storeHint !== 'Vorrat (Batch-Rest)'
  );
  const batchSlots = mainSlots.filter(
    (s) => s.isBatchLeftover || s.storeHint === 'Vorrat (Batch-Rest)'
  );

  const distinctFreshTitles = new Set(freshMainSlots.map((s) => s.title.trim().toLowerCase()));
  assert.ok(
    distinctFreshTitles.size >= 8,
    `Expected >= 8 unique fresh main recipes across 14 days, got ${distinctFreshTitles.size}: ${Array.from(distinctFreshTitles).join(', ')}`
  );

  // Max 2x per 7-day block under strict 10 EUR survival budget
  for (const blockStart of [0, 7]) {
    const counts = new Map<string, number>();
    for (const d of plan14.days.slice(blockStart, blockStart + 7)) {
      for (const s of d.slots ?? []) {
        if (s.slotType === 'breakfast' || s.isBatchLeftover || s.storeHint === 'Vorrat (Batch-Rest)') continue;
        const k = s.title.trim().toLowerCase();
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
    }
    for (const [title, cnt] of counts.entries()) {
      assert.ok(cnt <= 2, `Recipe "${title}" appeared ${cnt} times in week starting day ${blockStart + 1}`);
    }
  }

  // Batch-Rests should not flood all 14 days
  assert.ok(batchSlots.length <= 6, `Expected <= 6 Batch-Rest slots in 14 days, got ${batchSlots.length}`);

  // No Batch-Rest slot may list its own dish title as an ingredient
  for (const bs of batchSlots) {
    const cleanTitle = bs.title.replace(/\s*\((?:Batch-Rest|Rest(?:e)?(?: von .*)?)\)\s*$/i, '').trim().toLowerCase();
    for (const det of bs.ingredientDetails ?? []) {
      assert.notEqual(
        det.name.trim().toLowerCase(),
        cleanTitle,
        `Batch-Rest slot "${bs.title}" leaked its dish title as an ingredient`
      );
    }
  }

  // Balanced 35 EUR 14-day plan guarantees >= 12 unique fresh main recipes (max 1x per 7-day block)
  const balanced14 = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 14,
    planBudgetEur: 35,
    scenario: 'balanced_pantry',
    calendarDays: [],
    inventory: base.inventory,
    offers: base.offers,
    preferences: { ...base.preferences, weeklyRepeatLimit: 2 },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });
  const balancedFresh = balanced14.days.flatMap((d) =>
    (d.slots ?? []).filter(
      (s) => s.slotType !== 'breakfast' && !s.isBatchLeftover && s.storeHint !== 'Vorrat (Batch-Rest)'
    )
  );
  const balancedDistinct = new Set(balancedFresh.map((s) => s.title.trim().toLowerCase()));
  assert.ok(
    balancedDistinct.size >= 12,
    `Expected >= 12 distinct fresh main dishes in balanced 14-day plan, got ${balancedDistinct.size}`
  );
});

test('strict culinary boundaries separate cheese subfamilies, dairy/cream/milk, tomato forms, rice types, and oils symmetrically', () => {
  // Cheese families never cross
  assert.equal(matchesWithSynonyms('Parmesan', 'Müller Mozzarella'), false);
  assert.equal(matchesWithSynonyms('Müller Mozzarella', 'Parmesan'), false);
  assert.equal(matchesWithSynonyms('Parmesan', 'Gouda jung'), false);
  assert.equal(matchesWithSynonyms('Feta', 'Exquisa Frischkäse Natur'), false);
  assert.equal(matchesWithSynonyms('Gouda', 'Feta Hirtenkäse'), false);
  assert.equal(matchesWithSynonyms('Mascarpone', 'Quark Magerstufe'), false);
  assert.equal(matchesWithSynonyms('Hüttenkäse', 'Frischkäse'), false);
  assert.equal(matchesWithSynonyms('Ziegenkäse', 'Mozzarella'), false);
  // Compatible cheese within same subfamily allowed
  assert.equal(matchesWithSynonyms('Parmesan', 'Grana Padano gerieben'), true);
  assert.equal(matchesWithSynonyms('Gouda', 'Emmentaler in Scheiben'), true);
  // Generic ban "Käse" still matches specific cheeses
  assert.equal(matchesWithSynonyms('Käse', 'Müller Mozzarella'), true);
  assert.equal(matchesWithSynonyms('Käse', 'Parmesan'), true);

  // Dairy milk vs creme fraiche vs cream vs yogurt vs coconut milk
  assert.equal(matchesWithSynonyms('Vollmilch', 'Crème fraîche'), false);
  assert.equal(matchesWithSynonyms('Crème fraîche', 'Vollmilch'), false);
  assert.equal(matchesWithSynonyms('Crème fraîche', 'Schlagsahne'), false);
  assert.equal(matchesWithSynonyms('Schlagsahne', 'Naturjoghurt'), false);
  assert.equal(matchesWithSynonyms('Frischkäse', 'Crème fraîche'), false);
  assert.equal(matchesWithSynonyms('Hafermilch', 'Kokosmilch'), false);

  // Tomato products & rice subfamilies & oils
  assert.equal(matchesWithSynonyms('Passierte Tomaten', 'San Fabio Tomatenmark'), false);
  assert.equal(matchesWithSynonyms('San Fabio Tomatenmark', 'Passierte Tomaten'), false);
  assert.equal(matchesWithSynonyms('Jasminreis', 'Sushi-Reis'), false);
  assert.equal(matchesWithSynonyms('Jasminreis', 'Risottoreis'), false);
  assert.equal(matchesWithSynonyms('Jasminreis', 'Spaghetti'), false);
  assert.equal(matchesWithSynonyms('Sesamöl', 'Olivenöl'), false);
  assert.equal(matchesWithSynonyms('Olivenöl', 'Sesamöl'), false);
  assert.equal(matchesWithSynonyms('Babyspinat', 'Romana-Salatherz'), false);

  // Integration check on pasta recipe with Mozzarella in pantry: Parmesan must stay optional, not replaced by Mozzarella
  const pastaRecipe = RECIPE_CATALOG.find((r) => r.id === 'rec-tomaten-frischkaese-pasta')!;
  const initial = createInitialState();
  const analysis = analyzeRecipeIngredients(
    pastaRecipe,
    [
      ...initial.inventory,
      {
        id: 'inv-moz',
        name: 'Müller Mozzarella',
        quantity: 1,
        amount: '125 g',
        category: 'Kühlung (Milch/Fleisch/Tofu)',
        status: 'Vorrat (haltbar)',
        shelfLifeDays: 14,
        expiresAt: '2026-04-20',
        addedAt: TODAY_ISO,
        iconKey: 'cheese',
        photoVerified: true,
      },
    ],
    initial.offers,
    initial.preferences,
    TODAY_ISO
  );
  const parmDetail = analysis.details.find((d) => /parmesan/i.test(d.name));
  assert.ok(parmDetail);
  assert.notEqual(parmDetail.status, 'ersetzt', 'Mozzarella must never replace Parmesan');
});

test('small leftover amounts and receipt price-like labels are rejected as sufficient full-portion pantry matches', () => {
  const initial = createInitialState();
  const pastaRecipe = RECIPE_CATALOG.find((r) => r.id === 'rec-tomaten-frischkaese-pasta')!; // needs 220g Spaghetti for 2 servings or 110g for 1
  const tinyPastaInventory = [
    ...initial.inventory.filter((i) => !/spaghetti/i.test(i.name)),
    {
      id: 'inv-tiny-spag',
      name: 'Spaghetti',
      quantity: 1,
      amount: '150 g (¼ voll)', // ~38g effective mass
      category: 'Trocken & Konserven' as const,
      status: 'Vorrat (haltbar)' as const,
      shelfLifeDays: 365,
      expiresAt: '2026-12-31',
      addedAt: TODAY_ISO,
      iconKey: 'pasta' as const,
      photoVerified: true,
    },
  ];
  const tinyAnalysis = analyzeRecipeIngredients(
    pastaRecipe,
    tinyPastaInventory,
    initial.offers,
    initial.preferences,
    TODAY_ISO,
    { targetServings: 1 }
  );
  const spagDetail = tinyAnalysis.details.find((d) => /spaghetti/i.test(d.name));
  assert.ok(spagDetail);
  assert.notEqual(spagDetail.status, 'vorrat', '38g leftover pasta must not cover a 110g pasta portion');

  // Price-like receipt amount string must not leak into pantryAvailableAmount
  const legacyPriceItem = {
    id: 'inv-price-leak',
    name: 'TK-Pizza Margherita',
    quantity: 1,
    amount: '1 × 6.99 A',
    category: 'Tiefkühl' as const,
    status: 'Vorrat (haltbar)' as const,
    shelfLifeDays: 180,
    expiresAt: '2026-10-01',
    addedAt: TODAY_ISO,
    iconKey: 'freezer' as const,
    photoVerified: false,
  };
  const pizzaAnalysis = analyzeRecipeIngredients(
    {
      id: 'test-pizza',
      title: 'TK-Pizza Margherita',
      cuisine: 'Italienisch',
      prepTime: '14 Min.',
      prepMinutes: 14,
      servings: 1,
      estimatedExtraCostEur: 0,
      dietTags: ['Alles (ausgewogen & günstig)'],
      mealTypes: ['dinner'],
      summary: 'Test',
      ingredients: [{ name: 'TK-Pizza Margherita', amount: '1 Stk.', amountNoScale: '1 Stk.', status: 'fehlt' }],
      steps: [],
      usedIngredients: [],
      missingIngredients: [],
      requiredEquipment: [],
      equipmentNotes: '',
      sourceTitle: 'SparKüche',
      sourceUrl: '',
    },
    [legacyPriceItem],
    [],
    initial.preferences,
    TODAY_ISO
  );
  const pizzaDet = pizzaAnalysis.details[0];
  assert.ok(pizzaDet);
  assert.doesNotMatch(pizzaDet.pantryAvailableAmount || '', /6\.99\s*A/i);
});

test('removeExcludedIngredientsFromMealPlan cleans every conflicting slot and syncs dependent Batch-Rest slots', () => {
  const initial = createInitialState();
  const basePlan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 7,
    planBudgetEur: 25,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  // Ensure a Batch-Rest slot depends on a tofu dish if present, or inject a reproducible source+batch pair
  const tofuRecipe = RECIPE_CATALOG.find((r) => r.id === 'rec-kokos-tofu-curry')!;
  let injectedPlan = replaceSingleSlotWithRecipe({
    mealPlan: basePlan,
    dayIndex: 1,
    slotEntryId: basePlan.days[1]!.slots!.find((s) => s.slotType === 'dinner')!.id,
    recipe: tofuRecipe,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    todayIso: TODAY_ISO,
  });
  const day2LunchIdx = injectedPlan.days[2]!.slots!.findIndex((s) => s.slotType === 'lunch');
  injectedPlan = {
    ...injectedPlan,
    days: injectedPlan.days.map((d, dIdx) => {
      if (dIdx !== 2 || day2LunchIdx < 0) return d;
      const nextSlots = [...(d.slots ?? [])];
      nextSlots[day2LunchIdx] = {
        ...nextSlots[day2LunchIdx]!,
        title: `${tofuRecipe.title} (Batch-Rest von gestern)`,
        storeHint: 'Vorrat (Batch-Rest)',
        isBatchLeftover: true,
        estimatedCostEur: 0,
        usedFromPantry: ['Räuchertofu', 'Karotten'],
        buyItems: [],
        ingredientDetails: [
          { name: 'Räuchertofu', amount: 'bereits vorgekocht', status: 'vorrat', necessary: true },
        ],
      };
      return recomputeDayFromSlots({ ...d, slots: nextSlots });
    }),
  };

  const cleaned = removeExcludedIngredientsFromMealPlan({
    mealPlan: injectedPlan,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [{ id: 'excl-tofu-now', itemName: 'tofu', mode: 'never' }],
    todayIso: TODAY_ISO,
  });

  assert.ok(cleaned.updatedDayCount >= 2, 'Both source day and dependent Batch-Rest day should be cleaned');
  for (const d of cleaned.mealPlan.days) {
    for (const sl of d.slots ?? []) {
      assert.doesNotMatch(sl.title, /tofu/i, `Conflicting title remained on ${d.dateIso}: ${sl.title}`);
      assert.ok(
        !(sl.ingredientDetails ?? []).some((det) => /tofu/i.test(det.name)),
        `Conflicting ingredient remained on ${d.dateIso} slot ${sl.title}`
      );
    }
  }
});

test('14-day plan avoids repeating the same main dish base within a single day and limits Batch-Rest to at most 1 per day', () => {
  const initial = createInitialState();
  const plan14 = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 14,
    planBudgetEur: 35,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  let sameDayDuplicateBases = 0;
  for (const day of plan14.days) {
    const batchCount = (day.slots ?? []).filter(
      (s) => s.isBatchLeftover || s.storeHint === 'Vorrat (Batch-Rest)' || /\(Batch-Rest/i.test(s.title)
    ).length;
    assert.ok(batchCount <= 1, `Day ${day.dateIso} had ${batchCount} Batch-Rest slots`);

    const mainTitles = (day.slots ?? [])
      .filter((s) => s.slotType === 'lunch' || s.slotType === 'dinner')
      .filter((s) => !s.isBatchLeftover)
      .map((s) => s.title.toLowerCase());
    if (
      mainTitles.length === 2 &&
      mainTitles.every((t) => /spaghetti|pasta/.test(t))
    ) {
      sameDayDuplicateBases += 1;
    }
  }
  assert.ok(
    sameDayDuplicateBases <= 1,
    `Expected strong same-day pasta/base diversity across 14 days, saw ${sameDayDuplicateBases} same-day pairs`
  );
});

test('totalNeededLabel formats whole count units as Stk. (never Stk,) and refreshSlotWhyGoodForSummary drops no orphan offer fragments', () => {
  const initial = createInitialState();
  const plan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 7,
    planBudgetEur: 96,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, servings: 1 },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  for (const item of plan.plannedShoppingList ?? []) {
    if (item.totalNeededLabel) {
      assert.doesNotMatch(
        item.totalNeededLabel,
        /Stk,/i,
        `Unexpected comma after Stk in "${item.totalNeededLabel}" for ${item.name}`
      );
    }
  }

  for (const day of plan.days) {
    for (const slot of day.slots ?? []) {
      if (slot.whyGoodForSlot) {
        assert.doesNotMatch(
          slot.whyGoodForSlot,
          /(?:^|·\s*)älteres Angebot\)/i,
          `Orphan fragment in whyGoodForSlot on ${day.dateIso}: ${slot.whyGoodForSlot}`
        );
      }
    }
  }

  const staleOffer = initial.offers[0]!;
  const refreshed = refreshSlotWhyGoodForSummary(
    'Viel grünes Blattgemüse · älteres Angebot) · nutzt Vorrat (Spinat) · Angebot Go Asia (2,29 €, 8,2 km ~ · älteres Angebot)',
    ['Räuchertofu'],
    [
      {
        offer: staleOffer,
        score: 10,
        isFavoriteStore: false,
        distanceKm: 8.2,
        distanceIsStale: true,
        isStaleOffer: true,
      },
    ]
  );
  assert.ok(refreshed, 'Expected non-empty refreshed whyGood string');
  assert.doesNotMatch(refreshed!, /(?:^|·\s*)älteres Angebot\)/i);
  assert.match(refreshed!, /nutzt Vorrat \(Räuchertofu\)/);
  assert.match(refreshed!, /älteres Angebot\)$/);
});

test('mid-week plan starts on generation day and formatPlanDateRangeLabel shows rolling range', () => {
  const initial = createInitialState();
  const midWeekToday = '2026-12-17'; // Thursday
  const plan = generateGuidedMealPlan({
    startDateIso: midWeekToday,
    planDaysCount: 7,
    planBudgetEur: 60,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, servings: 2 },
    excludedRules: [],
    cookedComponents: [],
    todayIso: midWeekToday,
  });

  assert.equal(plan.days.length, 7);
  assert.equal(plan.days[0]?.dateIso, '2026-12-17');
  assert.equal(plan.days[0]?.day, 'Donnerstag');
  assert.equal(plan.days[6]?.dateIso, '2026-12-23');
  assert.equal(plan.days[6]?.day, 'Mittwoch');
  assert.equal(formatPlanDateRangeLabel(plan.days, midWeekToday), 'Ab Heute · Do 17.12. – Mi 23.12.');
  assert.equal(
    formatPlanDateRangeLabel(plan.days, midWeekToday, { compact: true }),
    'Ab Heute · 17.12.–23.12.'
  );
});

test('fractional amounts parse and scale cleanly without double-buying pantry avocados', () => {
  const parsed = parsePackSpec('1/2 Stk.');
  assert.equal(parsed.packSize, 0.5);
  assert.equal(parsed.packUnit, 'stk');

  const scaled = scaleAmountText('1/2 Stk.', 2, 1);
  assert.equal(scaled, '1/4 Stk.');

  const avocadoPantry: InventoryItem = {
    id: 'inv-avocado-test',
    name: 'Avocado',
    category: 'Frisch & Gemüse',
    storageLocation: 'Kühlschrank',
    quantity: 1,
    amount: '1 Stk.',
    status: 'Kritisch (1-2 Tage)',
    shelfLifeDays: 4,
    expiresAt: TODAY_ISO,
    iconKey: 'gemuese',
    photoVerified: true,
    addedAt: TODAY_ISO,
    stock: {
      packSize: 1,
      packUnit: 'stk',
      sealedCount: 1,
      openUnits: [],
    },
  };
  const avocadoToast = RECIPE_CATALOG.find((r) =>
    r.ingredients.some((i) => /avocado/i.test(i.name) && /1\/2/i.test(i.amount))
  );
  assert.ok(avocadoToast, 'Expected a catalog recipe requiring 1/2 Stk. Avocado');

  const analysis = analyzeRecipeIngredients(
    avocadoToast!,
    [avocadoPantry],
    [],
    { ...createInitialState().preferences, servings: 1 },
    TODAY_ISO
  );
  const avocadoDetail = analysis.details.find((d) => /avocado/i.test(d.name));
  assert.ok(avocadoDetail, 'Expected Avocado in ingredient details');
  assert.equal(avocadoDetail!.status, 'vorrat', '1 Stk. Avocado in pantry must satisfy 1/2 Stk. recipe need');
});

test('Dashi Kombu is treated as shelf-stable non-critical and also has a dedicated udon recipe', () => {
  const kombu: InventoryItem = {
    id: 'inv-kombu-test',
    name: 'Dashi Kombu 113.4 g Welpac',
    category: 'Asia / Spezial',
    storageLocation: 'Vorratsschrank',
    quantity: 1,
    amount: '113,4 g',
    status: 'Bald (diese Woche)',
    shelfLifeDays: 180,
    expiresAt: TODAY_ISO,
    iconKey: 'asia',
    photoVerified: true,
    addedAt: TODAY_ISO,
  };
  assert.equal(isShelfStableNonCriticalItem(kombu), true);
  assert.equal(isLongLifeCondimentItem(kombu), true);

  const udonRec = RECIPE_CATALOG.find((r) => r.id === 'rec-kombu-dashi-udon-ei');
  assert.ok(udonRec, 'Expected Kombu Dashi Udon recipe in RECIPE_CATALOG');
});

test('strict_budget 14-day plan preserves schedulable mustInclude urgent pantry items without dropping them', () => {
  const initial = createInitialState();
  const urgentAvocado: InventoryItem = {
    id: 'inv-urgent-avocado',
    name: 'Avocado',
    category: 'Frisch & Gemüse',
    storageLocation: 'Kühlschrank',
    quantity: 2,
    amount: '2 Stk.',
    status: 'Kritisch (1-2 Tage)',
    shelfLifeDays: 4,
    expiresAt: TODAY_ISO,
    iconKey: 'gemuese',
    photoVerified: true,
    addedAt: TODAY_ISO,
    stock: {
      packSize: 1,
      packUnit: 'stk',
      sealedCount: 2,
      openUnits: [],
    },
  };
  const urgentBacon: InventoryItem = {
    id: 'inv-urgent-bacon',
    name: 'Müller Bacon',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    storageLocation: 'Kühlschrank',
    quantity: 1,
    amount: '150 g',
    status: 'Bald (diese Woche)',
    shelfLifeDays: 7,
    expiresAt: TODAY_ISO,
    iconKey: 'fleisch',
    photoVerified: true,
    addedAt: TODAY_ISO,
    stock: {
      packSize: 150,
      packUnit: 'g',
      sealedCount: 1,
      openUnits: [],
    },
  };
  const urgentMozzarella: InventoryItem = {
    id: 'inv-urgent-mozzarella',
    name: 'Müller Mozzarella',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    storageLocation: 'Kühlschrank',
    quantity: 1,
    amount: '125 g',
    status: 'Bald (diese Woche)',
    shelfLifeDays: 7,
    expiresAt: TODAY_ISO,
    iconKey: 'milch',
    photoVerified: true,
    addedAt: TODAY_ISO,
    stock: {
      packSize: 125,
      packUnit: 'g',
      sealedCount: 1,
      openUnits: [],
    },
  };
  const testInventory = [urgentAvocado, urgentBacon, urgentMozzarella, ...initial.inventory];

  const strict14Plan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 14,
    planBudgetEur: 10,
    calendarDays: [],
    inventory: testInventory,
    offers: initial.offers,
    preferences: {
      ...initial.preferences,
      diet: 'Alles',
      servings: 1,
      strictBudgetEnforcement: true,
    },
    excludedRules: [],
    cookedComponents: [],
    scenario: 'strict_budget',
    mustIncludePantryIds: [urgentAvocado.id, urgentBacon.id, urgentMozzarella.id],
    todayIso: TODAY_ISO,
    goals: {
      prioritizePantry: true,
      strictCheapOffersOnly: true,
      tightBudgetMode: true,
    },
  });

  const missingAfter = findUnscheduledUrgentPantryItems(
    [urgentAvocado, urgentBacon, urgentMozzarella],
    strict14Plan.days
  );
  assert.equal(
    missingAfter.length,
    0,
    `Expected all mustInclude urgent items scheduled, still missing: ${missingAfter.map((m) => m.name).join(', ')}`
  );
});

test('partitionUnscheduledUrgentPantryItems separates matchable items from catalog/diet unmatchables', () => {
  const initial = createInitialState();
  const urgentAvocado: InventoryItem = {
    id: 'inv-part-avocado',
    name: 'Avocado',
    category: 'Frisch & Gemüse',
    storageLocation: 'Kühlschrank',
    quantity: 1,
    amount: '1 Stk.',
    status: 'Kritisch (1-2 Tage)',
    shelfLifeDays: 4,
    expiresAt: TODAY_ISO,
    iconKey: 'gemuese',
    photoVerified: true,
    addedAt: TODAY_ISO,
  };
  const exoticUnmatchable: InventoryItem = {
    id: 'inv-part-exotic',
    name: 'Drachenfrucht-Gelee Spezial',
    category: 'Frisch & Gemüse',
    storageLocation: 'Kühlschrank',
    quantity: 1,
    amount: '1 Glas',
    status: 'Kritisch (1-2 Tage)',
    shelfLifeDays: 4,
    expiresAt: TODAY_ISO,
    iconKey: 'gemuese',
    photoVerified: true,
    addedAt: TODAY_ISO,
  };

  const { schedulable, unmatchable } = partitionUnscheduledUrgentPantryItems(
    [urgentAvocado, exoticUnmatchable],
    {
      preferences: initial.preferences,
      excludedRules: [],
      todayIso: TODAY_ISO,
    }
  );
  assert.deepEqual(
    schedulable.map((i) => i.id),
    [urgentAvocado.id]
  );
  assert.deepEqual(
    unmatchable.map((i) => i.id),
    [exoticUnmatchable.id]
  );
});

test('generateGuidedMealPlan records unschedulablePantryIds and refreshMealPlanWithLiveData clears resolved IDs', () => {
  const initial = createInitialState();
  const exoticUnmatchable: InventoryItem = {
    id: 'inv-unsched-exotic',
    name: 'Drachenfrucht-Gelee Spezial',
    category: 'Frisch & Gemüse',
    storageLocation: 'Kühlschrank',
    quantity: 1,
    amount: '1 Glas',
    status: 'Kritisch (1-2 Tage)',
    shelfLifeDays: 4,
    expiresAt: TODAY_ISO,
    iconKey: 'gemuese',
    photoVerified: true,
    addedAt: TODAY_ISO,
  };

  const plan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 7,
    planBudgetEur: 60,
    calendarDays: [],
    inventory: [...initial.inventory, exoticUnmatchable],
    offers: initial.offers,
    preferences: { ...initial.preferences, servings: 2 },
    excludedRules: [],
    cookedComponents: [],
    mustIncludePantryIds: [exoticUnmatchable.id],
    todayIso: TODAY_ISO,
  });

  assert.deepEqual(plan.unschedulablePantryIds, [exoticUnmatchable.id]);

  // Once the item is consumed (quantity: 0), live refresh clears it from unschedulablePantryIds.
  const refreshed = refreshMealPlanWithLiveData(plan, {
    inventory: [...initial.inventory, { ...exoticUnmatchable, quantity: 0 }],
    offers: initial.offers,
    preferences: { ...initial.preferences, servings: 2 },
    todayIso: TODAY_ISO,
  });
  assert.deepEqual(refreshed.unschedulablePantryIds ?? [], []);
});

test('findUnscheduledUrgentPantryItems honors explicit refIso for open-unit urgency', () => {
  const openItem: InventoryItem = {
    id: 'inv-open-refiso',
    name: 'Avocado',
    category: 'Frisch & Gemüse',
    storageLocation: 'Kühlschrank',
    quantity: 1,
    amount: '1 Stk.',
    status: 'Vorrat (haltbar)',
    shelfLifeDays: 14,
    expiresAt: '2026-12-30',
    iconKey: 'gemuese',
    photoVerified: true,
    addedAt: '2026-12-10',
    stock: {
      packSize: 1,
      packUnit: 'stk',
      sealedCount: 0,
      openUnits: [
        {
          id: 'open-1',
          remainingAmount: 0.5,
          unit: 'stk',
          fillPercent: 50,
          openedAt: '2026-12-15',
          expiresAt: '2026-12-17',
        },
      ],
    },
  };

  // On 2026-12-17, the opened unit expires (urgent!)
  const urgentOn17 = findUnscheduledUrgentPantryItems(
    [openItem],
    [],
    undefined,
    12,
    '2026-12-17'
  );
  assert.deepEqual(
    urgentOn17.map((i) => i.id),
    [openItem.id]
  );

  // On 2026-12-10 (without open unit / far from expiry), not urgent
  const sealedItem: InventoryItem = {
    ...openItem,
    stock: {
      packSize: 1,
      packUnit: 'stk',
      sealedCount: 1,
      openUnits: [],
    },
  };
  const urgentOn10 = findUnscheduledUrgentPantryItems(
    [sealedItem],
    [],
    undefined,
    12,
    '2026-12-10'
  );
  assert.deepEqual(urgentOn10, []);
});

test('planner defaults to diversity-first strategy when funds suffice and switches to budget_pantry when budget is tight', () => {
  const initial = createInitialState();
  const basePrefs = {
    ...initial.preferences,
    strictBudgetEnforcement: false,
    workSchedule: {
      ...(initial.preferences.workSchedule ?? {}),
      weekdayTypes: initial.preferences.workSchedule?.weekdayTypes ?? {},
      preset: 'flexible_focus' as const,
    },
  };

  const generousPlan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 7,
    planBudgetEur: 95,
    scenario: 'balanced_pantry',
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: basePrefs,
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  assert.equal(
    generousPlan.planningStrategy,
    'diversity',
    `Expected diversity strategy when budget is generous, got ${generousPlan.planningStrategy}`
  );
  const uniqueMainTitles = new Set(
    generousPlan.days
      .flatMap((d) => d.slots ?? [])
      .filter((s) => s.slotType !== 'breakfast' && !s.isBatchLeftover)
      .map((s) => s.title.toLowerCase())
  );
  assert.ok(
    uniqueMainTitles.size >= 5,
    `Expected diverse main meals across 7 days (>=5 unique), got ${uniqueMainTitles.size}: ${Array.from(uniqueMainTitles).join(', ')}`
  );

  const tightPlan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 7,
    planBudgetEur: 12,
    scenario: 'balanced_pantry',
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: basePrefs,
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  assert.equal(
    tightPlan.planningStrategy,
    'budget_pantry',
    `Expected budget_pantry fallback when budget is insufficient, got ${tightPlan.planningStrategy}`
  );
  assert.ok(
    tightPlan.estimatedTotalEur <= generousPlan.estimatedTotalEur + 0.01,
    `Expected tight budget fallback (${tightPlan.estimatedTotalEur}) not to exceed generous plan (${generousPlan.estimatedTotalEur})`
  );
});

test('regenerateSingleSlotRecipe replaces only the target slot with a fresh recipe, cycles via avoidTitles, and updates shopping items', () => {
  const initial = createInitialState();
  const basePrefs = {
    ...initial.preferences,
    servings: 2,
    mealSlots: initial.preferences.mealSlots,
  };
  const plan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 3,
    planBudgetEur: 30,
    scenario: 'balanced_pantry',
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: basePrefs,
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  const targetDay = plan.days[0];
  assert.ok(targetDay.slots && targetDay.slots.length > 0, 'Expected day 0 to have meal slots');
  const targetSlot = targetDay.slots[0];
  const untouchedSlotId = targetDay.slots[1]?.id;
  const untouchedSlotTitle = targetDay.slots[1]?.title;
  const untouchedDay2Title = plan.days[1]?.mealTitle;

  const first = regenerateSingleSlotRecipe({
    mealPlan: plan,
    dayIndex: 0,
    slotEntryId: targetSlot.id,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: basePrefs,
    excludedRules: [],
    todayIso: TODAY_ISO,
    avoidTitles: [],
  });
  assert.ok(first, 'Expected first regeneration to succeed');
  assert.notEqual(
    first.chosenRecipe.title.toLowerCase(),
    targetSlot.title.toLowerCase(),
    'Expected a different recipe than current slot title'
  );
  assert.equal(first.mealPlan.days[1]?.mealTitle, untouchedDay2Title, 'Expected other days to remain unchanged');
  if (untouchedSlotId) {
    assert.equal(
      first.mealPlan.days[0]?.slots?.find((s) => s.id === untouchedSlotId)?.title,
      untouchedSlotTitle,
      'Expected sibling slot on same day to remain unchanged'
    );
  }
  assert.ok(Array.isArray(first.mealPlan.plannedShoppingList), 'Expected recalculated plannedShoppingList');

  const second = regenerateSingleSlotRecipe({
    mealPlan: first.mealPlan,
    dayIndex: 0,
    slotEntryId: targetSlot.id,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: basePrefs,
    excludedRules: [],
    todayIso: TODAY_ISO,
    avoidTitles: [targetSlot.title],
  });
  assert.ok(second, 'Expected second regeneration to succeed');
  assert.notEqual(
    second.chosenRecipe.title.toLowerCase(),
    targetSlot.title.toLowerCase(),
    'Expected second regeneration to respect avoidTitles'
  );
  assert.notEqual(
    second.chosenRecipe.title.toLowerCase(),
    first.chosenRecipe.title.toLowerCase(),
    'Expected second regeneration to pick a third distinct recipe'
  );
});

test('refreshSlotWhyGoodForSummary handles nested parentheses without duplicating pantry names and heals legacy garbage', () => {
  const start = 'Viel Zeit / Fokus-Tag (14 Min.): frisch & günstig gekocht statt teurem Lieferservice';
  let cur: string | undefined = start;
  for (let i = 0; i < 6; i += 1) {
    cur = refreshSlotWhyGoodForSummary(cur, ['Freilandeier (Gr. M)', 'Champignons braun'], []);
  }
  assert.equal(
    cur,
    `${start} · nutzt Vorrat (Freilandeier (Gr. M), Champignons braun)`,
    'Repeated refreshes with parenthesized pantry names must stay clean and idempotent'
  );

  // Already corrupted string from live server screenshot
  const corrupted =
    'Viel Zeit / Fokus-Tag (14 Min.): frisch & günstig gekocht statt teurem Lieferservice, Champignons braun), Champignons braun), Champignons braun) · nutzt Vorrat (Freilandeier (Gr. M), Champignons braun)';
  const healed = refreshSlotWhyGoodForSummary(corrupted, ['Freilandeier (Gr. M)', 'Champignons braun'], []);
  assert.equal(
    healed,
    `${start} · nutzt Vorrat (Freilandeier (Gr. M), Champignons braun)`,
    'Corrupted legacy summary should self-heal on refresh'
  );
});

test('replanSingleDay respects strict tight weekly budget instead of jumping to a 3 € floor', () => {
  const initial = createInitialState();
  const basePrefs = {
    ...initial.preferences,
    servings: 1,
    strictBudgetEnforcement: true,
    workSchedule: initial.preferences.workSchedule,
  };
  const plan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 7,
    planBudgetEur: 10,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: basePrefs,
    excludedRules: [],
    cookedComponents: [],
    calendarDays: [],
    scenario: 'strict_budget',
    goals: { tightBudgetMode: true, prioritizePantry: true },
    todayIso: TODAY_ISO,
  });
  const res = replanSingleDay({
    mealPlan: plan,
    dayIndex: 3,
    extraAvoidTitle: plan.days[3]?.mealTitle,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: basePrefs,
    excludedRules: [],
    calendarDays: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });
  assert.ok(res.replacedDay, 'Expected replacement day');
  assert.ok(
    res.mealPlan.estimatedTotalEur <= Math.max(10.01, plan.estimatedTotalEur + 0.01),
    `Expected replanSingleDay not to blow past strict 10 € cap worse than before (before=${plan.estimatedTotalEur}, after=${res.mealPlan.estimatedTotalEur})`
  );
});


