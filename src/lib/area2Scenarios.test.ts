import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMealSlotsForRhythm,
  buildWorkScheduleForPreset,
  copyWeek1OverridesToWeek2,
  getGermanPublicHolidayName,
  getShopClosedReason,
  getShopSpecialHoursNote,
  isShopClosedDay,
  normalizeDayScheduleType,
  resolveDayScheduleType,
  resolveGermanFederalState,
  setDateAwayOverride,
  setDateServingsOverride,
  setDateSlotAwayOverride,
  setDateSlotPaceOverride,
  setDateSlotServingsOverride,
} from './plannerLogic';
import {
  autoResolveExpiryConflictsOnPlan,
  canonicalBuyKey,
  computeClosedShopDatesForPlan,
  dedupeExpiryScheduleConflicts,
  finalizePlannedShoppingLedger,
  findExpiryScheduleConflicts,
  findScheduledUrgentPantryItems,
  findUnscheduledUrgentPantryItems,
  generateGuidedMealPlan,
  integrateUrgentPantryItemsIntoPlan,
  matchesWithSynonyms,
  mergeProtectedUrgentPantryIds,
  partitionUnscheduledUrgentPantryItems,
  scheduleShoppingTripsForPlan,
  slotRequiresShopping,
} from './smartPlanner';
import {
  applyPwaUpdate,
  dismissPwaUpdate,
  isPwaUpdateAvailable,
  PWA_UPDATE_SNOOZE_MS,
  registerPwaUpdateHandler,
} from './pwaUpdates';
import { buildBudgetTestState } from './budgetTestAccount';
import { formatGroupedStoreSummary, groupOffersAcrossMarkets } from './offerGrouping';
import {
  classifyShoppingAisle,
  getAisleSortIndex,
  getStoreAisleOrder,
  moveAisleInOrder,
} from './aisleOrder';
import { convertRecipeStepUnits, formatIngredientForUnitSystem } from './cookingUnits';
import { analyzeRecipeShoppingPlan } from './recipeShoppingOptimizer';
import { createInitialState, RECIPE_CATALOG, REFERENCE_TODAY_ISO } from './seedData';
import type { InventoryItem, MealPlanDay, PlannedMealSlot, RecipeCard, WeeklyOffer } from './types';

const START_MONDAY = '2026-12-28'; // Monday for predictable weekday checks

test('Scenario 1: Unemployed / flexible schedule without breakfast prioritizes diversity on generous budget', () => {
  const initial = createInitialState();
  const schedule = buildWorkScheduleForPreset('flexible_focus');
  const slots = buildMealSlotsForRhythm('two_meals_flex');

  assert.equal(schedule.weekdayTypes['1'], 'flexible_focus');
  assert.equal(schedule.weekdayTypes['6'], 'free');
  assert.equal(slots.find((s) => s.slotType === 'breakfast')?.enabled, false);
  assert.equal(slots.find((s) => s.slotType === 'lunch')?.enabled, true);
  assert.equal(slots.find((s) => s.slotType === 'dinner')?.enabled, true);

  const plan = generateGuidedMealPlan({
    startDateIso: START_MONDAY,
    planDaysCount: 7,
    planBudgetEur: 85,
    workSchedule: schedule,
    slotConfigs: slots,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: REFERENCE_TODAY_ISO,
  });

  assert.equal(plan.days.length, 7);
  assert.equal(plan.planningStrategy, 'diversity');

  const breakfastCount = plan.days.reduce(
    (sum, day) => sum + (day.slots ?? []).filter((s) => s.slotId === 'breakfast').length,
    0
  );
  assert.equal(breakfastCount, 0, 'No separate breakfast slots should be scheduled');

  const mealTitles = plan.days.flatMap((d) =>
    (d.slots ?? []).filter((s) => !s.isBatchLeftover).map((s) => s.title)
  );
  const distinctTitles = new Set(mealTitles);
  assert.ok(
    distinctTitles.size >= 8,
    `Expected diverse 2-meal week (>= 8 distinct dishes), got ${distinctTitles.size}`
  );
});

test('Scenario 2: Breakfast at lunchtime (Brunch / 16:8) disables morning and schedules brunch dishes at midday', () => {
  const initial = createInitialState();
  const schedule = buildWorkScheduleForPreset('flexible_focus');
  const slots = buildMealSlotsForRhythm('late_breakfast');

  assert.equal(slots.find((s) => s.slotType === 'breakfast')?.enabled, false);
  const lunchCfg = slots.find((s) => s.slotType === 'lunch');
  assert.ok(lunchCfg?.enabled);
  assert.deepEqual(lunchCfg?.allowedMealTypes, ['breakfast']);
  assert.equal(lunchCfg?.time, '12:00');

  const plan = generateGuidedMealPlan({
    startDateIso: START_MONDAY,
    planDaysCount: 5,
    planBudgetEur: 60,
    workSchedule: schedule,
    slotConfigs: slots,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: REFERENCE_TODAY_ISO,
  });

  for (const day of plan.days) {
    assert.equal(
      (day.slots ?? []).some((s) => s.slotId === 'breakfast'),
      false,
      `Morning slot should be disabled on ${day.dateIso}`
    );
    const midday = (day.slots ?? []).find((s) => s.slotId === 'lunch');
    assert.ok(midday, `Midday brunch slot should exist on ${day.dateIso}`);
    assert.equal(midday.time, '12:00');
  }
});

test('Scenario 3: OMAD (1 main meal per day) schedules exactly one enabled slot per day without crashes', () => {
  const initial = createInitialState();
  const schedule = buildWorkScheduleForPreset('flexible_focus');
  const slots = buildMealSlotsForRhythm('one_meal_day');

  assert.equal(slots.filter((s) => s.enabled).length, 1);
  const onlySlot = slots.find((s) => s.enabled)!;
  assert.equal(onlySlot.slotType, 'dinner');
  assert.equal(onlySlot.label, 'Hauptmahlzeit');
  assert.ok(onlySlot.allowedMealTypes?.includes('lunch'));
  assert.ok(onlySlot.allowedMealTypes?.includes('breakfast'));

  // Switching back to two_meals_flex cleanly restores "Abendessen"
  const restored = buildMealSlotsForRhythm('two_meals_flex', slots);
  assert.equal(restored.find((s) => s.slotType === 'dinner')?.label, 'Abendessen');
  assert.equal(restored.filter((s) => s.enabled).length, 2);

  const plan = generateGuidedMealPlan({
    startDateIso: START_MONDAY,
    planDaysCount: 7,
    planBudgetEur: 45,
    workSchedule: schedule,
    slotConfigs: slots,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: REFERENCE_TODAY_ISO,
  });

  assert.equal(plan.days.length, 7);
  for (const day of plan.days) {
    assert.equal(
      day.slots?.length ?? 0,
      1,
      `OMAD day ${day.dateIso} should contain exactly 1 meal slot, got ${day.slots?.length ?? 0}`
    );
  }
});

test('Scenario 4: Full-time schedule with eating-out and guest date exceptions applies overrides accurately', () => {
  const initial = createInitialState();
  let schedule = buildWorkScheduleForPreset('standard');
  const awayDate = '2026-12-30'; // Wednesday
  const guestDate = '2027-01-02'; // Saturday
  schedule = setDateAwayOverride(schedule, awayDate, 'eating_out');
  schedule = setDateServingsOverride(schedule, guestDate, 4);

  const plan = generateGuidedMealPlan({
    startDateIso: START_MONDAY,
    planDaysCount: 7,
    planBudgetEur: 65,
    workSchedule: schedule,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: REFERENCE_TODAY_ISO,
  });

  const awayDay = plan.days.find((d) => d.dateIso === awayDate);
  assert.ok(awayDay);
  assert.equal(awayDay.slots?.length ?? 0, 0, 'Eating-out exception day should have no cooked meals');
  assert.equal(awayDay.estimatedCostEur, 0);

  const guestDay = plan.days.find((d) => d.dateIso === guestDate);
  assert.ok(guestDay);
  assert.equal(guestDay.servings, 4, 'Guest exception day should scale to 4 servings');
  for (const slot of guestDay.slots ?? []) {
    assert.equal(slot.servings, 4);
  }
});

test('Scenario 5: Shift work schedules (late_shift & night_shift) respect busy shift days', () => {
  const initial = createInitialState();

  for (const preset of ['late_shift', 'night_shift'] as const) {
    const schedule = buildWorkScheduleForPreset(preset);
    const plan = generateGuidedMealPlan({
      startDateIso: START_MONDAY,
      planDaysCount: 7,
      planBudgetEur: 55,
      workSchedule: schedule,
      calendarDays: [],
      inventory: initial.inventory,
      offers: initial.offers,
      preferences: initial.preferences,
      excludedRules: [],
      cookedComponents: [],
      todayIso: REFERENCE_TODAY_ISO,
    });
    assert.equal(plan.days.length, 7);
    assert.equal(plan.days[0].scheduleType, 'shift_busy', `${preset} Monday should be shift_busy`);
    assert.equal(plan.days[5].scheduleType, 'free', `${preset} Saturday should be free`);
  }
});

test('Scenario 6: Tight budget switches to budget_pantry fallback and lowers cost vs. generous plan', () => {
  const initial = createInitialState();
  const schedule = buildWorkScheduleForPreset('flexible_focus');
  const slots = buildMealSlotsForRhythm('two_meals_flex');

  const generousPlan = generateGuidedMealPlan({
    startDateIso: START_MONDAY,
    planDaysCount: 7,
    planBudgetEur: 90,
    workSchedule: schedule,
    slotConfigs: slots,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: REFERENCE_TODAY_ISO,
  });

  const tightPlan = generateGuidedMealPlan({
    startDateIso: START_MONDAY,
    planDaysCount: 7,
    planBudgetEur: 12,
    workSchedule: schedule,
    slotConfigs: slots,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, strictBudgetEnforcement: true },
    excludedRules: [],
    cookedComponents: [],
    todayIso: REFERENCE_TODAY_ISO,
  });

  assert.equal(generousPlan.planningStrategy, 'diversity');
  assert.equal(tightPlan.planningStrategy, 'budget_pantry');
  assert.ok(
    tightPlan.estimatedTotalEur <= generousPlan.estimatedTotalEur,
    `Expected tight plan (${tightPlan.estimatedTotalEur}) <= generous plan (${generousPlan.estimatedTotalEur})`
  );
});

test('Scenario 7: Cross-market offer grouping highlights cheapest tie and sorts competing stores', () => {
  const offers: WeeklyOffer[] = [
    {
      id: 'o-rewe',
      store: 'Rewe',
      product: 'Bio Haferdrink Natur',
      price: 1.49,
      unit: '1 l',
      basePrice: '1,49 €/l',
      offerCategory: 'Kochen',
      validUntil: '2027-01-03',
      weekKey: '2026-W53',
    },
    {
      id: 'o-aldi',
      store: 'Aldi Süd',
      product: 'Bio Haferdrink Natur',
      price: 0.99,
      unit: '1 l',
      basePrice: '0,99 €/l',
      offerCategory: 'Kochen',
      validUntil: '2027-01-03',
      weekKey: '2026-W53',
    },
    {
      id: 'o-lidl',
      store: 'Lidl',
      product: 'Bio Haferdrink Natur',
      price: 0.99,
      unit: '1 l',
      basePrice: '0,99 €/l',
      offerCategory: 'Kochen',
      validUntil: '2027-01-03',
      weekKey: '2026-W53',
    },
    {
      id: 'o-edeka',
      store: 'Edeka',
      product: 'Bio Haferdrink Natur',
      price: 1.79,
      unit: '1 l',
      basePrice: '1,79 €/l',
      offerCategory: 'Kochen',
      validUntil: '2027-01-03',
      weekKey: '2026-W53',
    },
  ];

  const grouped = groupOffersAcrossMarkets(offers);
  assert.equal(grouped.length, 1);
  const g = grouped[0];
  assert.equal(g.minPriceEur, 0.99);
  assert.equal(g.maxPriceEur, 1.79);
  assert.equal(g.savingsSpreadEur, 0.8);
  assert.equal(g.tiedCheapestStores.length, 2);
  assert.equal(formatGroupedStoreSummary(g), 'Aldi Süd & Lidl');
  assert.equal(g.otherMarkets.length, 3);
  assert.equal(g.otherMarkets[0].isTiedCheapest, true);
  assert.equal(g.otherMarkets[1].offer.store, 'Rewe');
  assert.equal(g.otherMarkets[1].priceDiffEur, 0.5);
  assert.equal(g.otherMarkets[2].offer.store, 'Edeka');
  assert.equal(g.otherMarkets[2].priceDiffEur, 0.8);
});

test('Scenario 8: German aisle walking order handles umlauts and supports per-store reordering', () => {
  assert.equal(classifyShoppingAisle('Bio Äpfel 1 kg'), 'produce');
  assert.equal(classifyShoppingAisle('Vollmilch 1 l'), 'chilled');
  assert.equal(classifyShoppingAisle('Hähnchenbrustfilet 500 g'), 'meat_fish');
  assert.equal(classifyShoppingAisle('Spaghetti 500 g'), 'pantry');

  const defaultOrder = getStoreAisleOrder('Rewe');
  const movedOrder = moveAisleInOrder(defaultOrder, 'chilled', 'up');
  const customOrders = { Rewe: movedOrder };

  assert.ok(
    getAisleSortIndex('chilled', 'Rewe', customOrders) <
      getAisleSortIndex('chilled', 'Lidl', customOrders),
    'Custom Rewe order should move chilled earlier without affecting Lidl'
  );
});

test('Scenario 9: Cooking unit conversion switches metric <-> imperial cleanly and preserves countable items', () => {
  assert.match(formatIngredientForUnitSystem('200 g', 'imperial'), /7(\.1)?\s*oz/);
  assert.match(formatIngredientForUnitSystem('250 ml', 'imperial'), /1\s*cup/);
  assert.equal(formatIngredientForUnitSystem('1 EL', 'imperial'), '1 tbsp');
  assert.equal(formatIngredientForUnitSystem('2 Stk.', 'imperial'), '2 Stk.');
  assert.equal(formatIngredientForUnitSystem('200 g', 'metric'), '200 g');

  const stepImperial = convertRecipeStepUnits(
    'Backofen auf 180 °C vorheizen und 1 EL Öl in die Pfanne geben.',
    'imperial'
  );
  assert.ok(stepImperial.includes('356 °F'));
  assert.ok(stepImperial.includes('1 tbsp Öl'));
});

test('Scenario 10: Shopping optimizer sums numeric amounts, deducts partial pantry stock, and adds pack-size hints', () => {
  const baseRecipe = RECIPE_CATALOG[0];
  const recipeA: RecipeCard = {
    ...baseRecipe,
    id: 'test-rec-a',
    title: 'Champignon-Pfanne',
    prepTime: '20 Min.',
    prepMinutes: 20,
    servings: 2,
    mealTypes: ['dinner'],
    tags: [],
    sourceTitle: 'Test',
    sourceUrl: 'https://example.com/a',
    ingredients: [
      { name: 'Champignons', amount: '200 g', amountNoScale: '200 g', status: 'fehlt' },
      { name: 'Schmand', amount: '100 g', amountNoScale: '100 g', status: 'fehlt' },
    ],
    steps: ['Anbraten'],
  };
  const recipeB: RecipeCard = {
    ...baseRecipe,
    id: 'test-rec-b',
    title: 'Pilz-Pasta',
    prepTime: '20 Min.',
    prepMinutes: 20,
    servings: 2,
    mealTypes: ['dinner'],
    tags: [],
    sourceTitle: 'Test',
    sourceUrl: 'https://example.com/b',
    ingredients: [{ name: 'Champignons', amount: '150 g', amountNoScale: '150 g', status: 'fehlt' }],
    steps: ['Kochen'],
  };
  const inventory: InventoryItem[] = [
    {
      id: 'inv-champ',
      name: 'Champignons',
      quantity: 1,
      amount: '100 g',
      category: 'Frisch & Gemüse',
      storageLocation: 'Kühlschrank',
      shelfLifeDays: 4,
      expiresAt: REFERENCE_TODAY_ISO,
      status: 'Bald (diese Woche)',
      iconKey: 'mushroom',
      photoVerified: false,
      addedAt: REFERENCE_TODAY_ISO,
    },
  ];

  const result = analyzeRecipeShoppingPlan({
    selectedRecipes: [
      { recipe: recipeA, servings: 2 },
      { recipe: recipeB, servings: 2 },
    ],
    allAvailableRecipes: [...RECIPE_CATALOG, recipeA, recipeB],
    inventory,
    todayIso: REFERENCE_TODAY_ISO,
  });

  const mushroomLine = result.toBuyLines.find((l) => /champignon/i.test(l.name));
  assert.ok(mushroomLine, 'Partial pantry mushrooms should stay on to-buy list');
  assert.equal(mushroomLine.aggregatedAmountLabel, '350 g');
  assert.equal(mushroomLine.remainingToBuyLabel, '250 g');
  assert.ok(mushroomLine.partialStockNote?.includes('100 g im Vorrat'));
  assert.equal(mushroomLine.packSizeHint, 'ca. 1× 250 g Schale');

  const schmandLine = result.toBuyLines.find((l) => /schmand/i.test(l.name));
  assert.ok(schmandLine);
  assert.equal(schmandLine.packSizeHint, 'ca. 1× 200 g Becher');
});

test('Scenario 11: findExpiryScheduleConflicts detects meal planned after openUnits expiry and suggests earlier compatible slot', () => {
  const inventory: InventoryItem[] = [
    {
      id: 'inv-cucumber',
      name: 'Salatgurke',
      quantity: 1,
      amount: '1 Stk.',
      category: 'Frisch & Gemüse',
      storageLocation: 'Kühlschrank',
      shelfLifeDays: 5,
      expiresAt: '2026-12-31',
      status: 'Bald (diese Woche)',
      iconKey: 'cucumber',
      photoVerified: false,
      addedAt: '2026-12-24',
      stock: {
        sealedCount: 0,
        openUnits: [
          {
            id: 'open-1',
            openedAt: '2026-12-25',
            expiresAt: '2026-12-28',
            fillPercent: 50,
          },
        ],
      },
    },
  ];

  const days: MealPlanDay[] = [
    {
      dateIso: '2026-12-27',
      day: 'So',
      mealTitle: 'Linsen-Curry',
      prepTime: '20 Min.',
      servings: 1,
      estimatedCostEur: 2,
      storeHint: '',
      usedFromPantry: ['Rote Linsen'],
      buyItems: [],
      slots: [
        {
          id: 'd0-dinner',
          slotId: 'dinner',
          slotType: 'dinner',
          label: 'Abendessen',
          time: '19:00',
          iconKey: 'moon',
          title: 'Linsen-Curry',
          prepTime: '20 Min.',
          prepMinutes: 20,
          servings: 1,
          estimatedCostEur: 2,
          storeHint: '',
          whyGoodForSlot: '',
          usedFromPantry: ['Rote Linsen'],
          buyItems: [],
        },
      ],
    },
    {
      dateIso: '2026-12-30',
      day: 'Mi',
      mealTitle: 'Ofenkartoffeln mit Gurkensalat',
      prepTime: '25 Min.',
      servings: 1,
      estimatedCostEur: 1.5,
      storeHint: '',
      usedFromPantry: ['Salatgurke'],
      buyItems: [],
      slots: [
        {
          id: 'd1-dinner',
          slotId: 'dinner',
          slotType: 'dinner',
          label: 'Abendessen',
          time: '19:00',
          iconKey: 'moon',
          title: 'Ofenkartoffeln mit Gurkensalat',
          prepTime: '25 Min.',
          prepMinutes: 25,
          servings: 1,
          estimatedCostEur: 1.5,
          storeHint: '',
          whyGoodForSlot: '',
          usedFromPantry: ['Salatgurke'],
          buyItems: [],
        },
      ],
    },
  ];

  const conflicts = findExpiryScheduleConflicts(inventory, days, '2026-12-26');
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].itemName, 'Salatgurke');
  assert.equal(conflicts[0].expiresAt, '2026-12-28');
  assert.equal(conflicts[0].plannedDateIso, '2026-12-30');
  assert.equal(conflicts[0].daysAfterExpiry, 2);
  assert.equal(conflicts[0].suggestedEarlierDayIndex, 0);
  assert.equal(conflicts[0].suggestedEarlierDateIso, '2026-12-27');
  assert.equal(conflicts[0].suggestedEarlierSlotId, 'd0-dinner');
});

test('Scenario 12: autoResolveExpiryConflictsOnPlan pulls conflicting meal earlier before expiry date', () => {
  const inventory: InventoryItem[] = [
    {
      id: 'inv-cucumber',
      name: 'Salatgurke',
      quantity: 1,
      amount: '1 Stk.',
      category: 'Frisch & Gemüse',
      storageLocation: 'Kühlschrank',
      shelfLifeDays: 4,
      expiresAt: '2026-12-28',
      status: 'Kritisch (1-2 Tage)',
      iconKey: 'cucumber',
      photoVerified: false,
      addedAt: '2026-12-25',
    },
  ];

  const days: MealPlanDay[] = [
    {
      dateIso: '2026-12-27',
      day: 'So',
      mealTitle: 'Linsen-Curry',
      prepTime: '20 Min.',
      servings: 1,
      estimatedCostEur: 2,
      storeHint: '',
      usedFromPantry: ['Rote Linsen'],
      buyItems: [],
      slots: [
        {
          id: 'd0-dinner',
          slotId: 'dinner',
          slotType: 'dinner',
          label: 'Abendessen',
          time: '19:00',
          iconKey: 'moon',
          title: 'Linsen-Curry',
          prepTime: '20 Min.',
          prepMinutes: 20,
          servings: 1,
          estimatedCostEur: 2,
          storeHint: '',
          whyGoodForSlot: '',
          usedFromPantry: ['Rote Linsen'],
          buyItems: [],
        },
      ],
    },
    {
      dateIso: '2026-12-30',
      day: 'Mi',
      mealTitle: 'Ofenkartoffeln mit Gurkensalat',
      prepTime: '25 Min.',
      servings: 1,
      estimatedCostEur: 1.5,
      storeHint: '',
      usedFromPantry: ['Salatgurke'],
      buyItems: [],
      slots: [
        {
          id: 'd1-dinner',
          slotId: 'dinner',
          slotType: 'dinner',
          label: 'Abendessen',
          time: '19:00',
          iconKey: 'moon',
          title: 'Ofenkartoffeln mit Gurkensalat',
          prepTime: '25 Min.',
          prepMinutes: 25,
          servings: 1,
          estimatedCostEur: 1.5,
          storeHint: '',
          whyGoodForSlot: '',
          usedFromPantry: ['Salatgurke'],
          buyItems: [],
        },
      ],
    },
  ];

  const resolved = autoResolveExpiryConflictsOnPlan(days, inventory, '2026-12-26');
  assert.equal(resolved[0].slots?.[0].title, 'Ofenkartoffeln mit Gurkensalat');
  assert.equal(resolved[1].slots?.[0].title, 'Linsen-Curry');
  assert.equal(resolved[0].mealTitle, 'Ofenkartoffeln mit Gurkensalat');
  assert.equal(resolved[1].mealTitle, 'Linsen-Curry');
  assert.equal(findExpiryScheduleConflicts(inventory, resolved, '2026-12-26').length, 0);
});

test('Scenario 13: partitionUnscheduledUrgentPantryItems matches Schmand via substitution rules while keeping unmatched garnish separate', () => {
  const initial = createInitialState();
  const items: InventoryItem[] = [
    {
      id: 'inv-schmand',
      name: 'Schmand',
      quantity: 1,
      amount: '200 g',
      category: 'Kühlung (Milch/Fleisch/Tofu)',
      storageLocation: 'Kühlschrank',
      shelfLifeDays: 5,
      expiresAt: '2026-12-29',
      status: 'Bald (diese Woche)',
      iconKey: 'dairy',
      photoVerified: false,
      addedAt: '2026-12-25',
    },
    {
      id: 'inv-exotic',
      name: 'Drachenfrucht-Gelee Spezial',
      quantity: 1,
      amount: '150 g',
      category: 'Backwaren & Sonstiges',
      storageLocation: 'Kühlschrank',
      shelfLifeDays: 3,
      expiresAt: '2026-12-28',
      status: 'Bald (diese Woche)',
      iconKey: 'jar',
      photoVerified: false,
      addedAt: '2026-12-25',
    },
  ];

  const partitioned = partitionUnscheduledUrgentPantryItems(items, {
    preferences: initial.preferences,
    excludedRules: [],
    equipment: {},
    todayIso: '2026-12-26',
  });

  assert.equal(
    partitioned.schedulable.some((i) => i.id === 'inv-schmand'),
    true,
    'Schmand should match dairy-based catalog recipes via substitution rules'
  );
  assert.equal(
    partitioned.unmatchable.some((i) => i.id === 'inv-exotic'),
    true,
    'Unrelated specialty item should remain unmatchable'
  );
});

test('Scenario 14: Cultured cream guard blocks Nutella false positive and matches real Schmand recipes', () => {
  assert.equal(matchesWithSynonyms('Crème fraîche', 'Nutella / Nuss-Nougat-Creme'), false);
  assert.equal(matchesWithSynonyms('Schmand', 'Nutella / Nuss-Nougat-Creme'), false);
  assert.equal(matchesWithSynonyms('Schmand', 'Crème fraîche'), true);
  assert.equal(matchesWithSynonyms('Saure Sahne', 'Schmand'), true);

  const schmandRecipes = RECIPE_CATALOG.filter((recipe) =>
    recipe.ingredients.some((ing) => matchesWithSynonyms('Schmand', ing.name))
  );
  assert.equal(
    schmandRecipes.some((r) => r.id === 'rec-ofenkartoffeln-kraeuter-schmand'),
    true,
    'Schmand should match Ofenkartoffeln mit Kräuter-Schmand'
  );
  assert.equal(
    schmandRecipes.some((r) => r.id === 'rec-flammkuchen-toast-schmand'),
    true,
    'Schmand should match Elsässer Schmand-Toast'
  );
  assert.equal(
    schmandRecipes.some((r) => /nutella/i.test(r.title)),
    false,
    'Schmand must never match Nutella recipes'
  );
});

test('Scenario 15: dedupeExpiryScheduleConflicts keeps one fixable entry per item and skips items already used in time', () => {
  const deduped = dedupeExpiryScheduleConflicts([
    {
      itemId: 'inv-1',
      itemName: 'Frischkäse',
      expiresAt: '2026-12-27',
      plannedDateIso: '2026-12-28',
      plannedDayLabel: 'Mo',
      plannedDayIndex: 2,
      slotId: 's-unfixable',
      slotTitle: 'Späteres Gericht',
      daysAfterExpiry: 1,
    },
    {
      itemId: 'inv-1',
      itemName: 'Frischkäse',
      expiresAt: '2026-12-27',
      plannedDateIso: '2026-12-29',
      plannedDayLabel: 'Di',
      plannedDayIndex: 3,
      slotId: 's-fixable',
      slotTitle: 'Vorziehbares Gericht',
      daysAfterExpiry: 2,
      suggestedEarlierDayIndex: 0,
      suggestedEarlierDateIso: '2026-12-26',
      suggestedEarlierSlotId: 's-early',
    },
    {
      itemId: 'inv-2',
      itemName: 'Quark',
      expiresAt: '2026-12-28',
      plannedDateIso: '2026-12-30',
      plannedDayLabel: 'Mi',
      plannedDayIndex: 4,
      slotId: 's-q',
      slotTitle: 'Quark-Bowl',
      daysAfterExpiry: 2,
    },
  ]);

  assert.equal(deduped.length, 2);
  assert.equal(deduped.find((c) => c.itemId === 'inv-1')?.slotId, 's-fixable');

  const inventory: InventoryItem[] = [
    {
      id: 'inv-frischkaese',
      name: 'Exquisa Frischkäse Natur',
      quantity: 1,
      amount: '200 g',
      category: 'Kühlung (Milch/Fleisch/Tofu)',
      storageLocation: 'Kühlschrank',
      shelfLifeDays: 2,
      expiresAt: '2026-12-27',
      status: 'Kritisch (1-2 Tage)',
      iconKey: 'dairy',
      photoVerified: false,
      addedAt: '2026-12-25',
    },
  ];
  const days: MealPlanDay[] = [
    {
      day: 'Sa',
      dateIso: '2026-12-26',
      mealTitle: 'Frischkäse-Brot',
      prepTime: '5 Min.',
      servings: 1,
      estimatedCostEur: 1,
      storeHint: '',
      usedFromPantry: ['Exquisa Frischkäse Natur'],
      buyItems: [],
      slots: [
        {
          id: 'd0-b',
          slotId: 'breakfast',
          slotType: 'breakfast',
          label: 'Frühstück',
          time: '08:00',
          iconKey: 'sun',
          title: 'Frischkäse-Brot',
          prepTime: '5 Min.',
          prepMinutes: 5,
          servings: 1,
          estimatedCostEur: 1,
          storeHint: '',
          whyGoodForSlot: '',
          usedFromPantry: ['Exquisa Frischkäse Natur'],
          buyItems: [],
        },
      ],
    },
    {
      day: 'Mo',
      dateIso: '2026-12-28',
      mealTitle: 'Wraps mit Frischkäse',
      prepTime: '15 Min.',
      servings: 1,
      estimatedCostEur: 2,
      storeHint: '',
      usedFromPantry: ['Exquisa Frischkäse Natur'],
      buyItems: [],
      slots: [
        {
          id: 'd2-d',
          slotId: 'dinner',
          slotType: 'dinner',
          label: 'Abendessen',
          time: '19:00',
          iconKey: 'moon',
          title: 'Wraps mit Frischkäse',
          prepTime: '15 Min.',
          prepMinutes: 15,
          servings: 1,
          estimatedCostEur: 2,
          storeHint: '',
          whyGoodForSlot: '',
          usedFromPantry: ['Exquisa Frischkäse Natur'],
          buyItems: [],
        },
      ],
    },
  ];

  assert.equal(findExpiryScheduleConflicts(inventory, days, '2026-12-26').length, 0);
});

test('Scenario 16: buildBudgetTestState guided plan schedules compatible urgent items without expiry conflicts', () => {
  const today = '2026-12-26';
  const state = buildBudgetTestState(today);
  const initialUrgent = findUnscheduledUrgentPantryItems(state.inventory, [], {}, 20, today);
  const partitioned = partitionUnscheduledUrgentPantryItems(initialUrgent, {
    preferences: state.preferences,
    excludedRules: [],
    equipment: state.equipment,
    todayIso: today,
  });
  const plan = generateGuidedMealPlan({
    startDateIso: today,
    planDaysCount: 7,
    planBudgetEur: 30,
    scenario: 'balanced_pantry',
    calendarDays: state.calendarDays,
    inventory: state.inventory,
    offers: state.offers,
    preferences: state.preferences,
    excludedRules: [],
    cookedComponents: [],
    mustIncludePantryIds: partitioned.schedulable.slice(0, 20).map((i) => i.id),
    todayIso: today,
  });

  const closedShopDates = computeClosedShopDatesForPlan(
    plan.days,
    today,
    state.preferences,
    state.calendarDays,
    plan.shoppingSchedule
  );
  for (const closedIso of closedShopDates) {
    const d = plan.days.find((day) => day.dateIso === closedIso);
    for (const sl of d?.slots ?? []) {
      assert.equal(
        slotRequiresShopping(sl),
        false,
        `Closed day ${closedIso} slot "${sl.title}" must stay pantry-only after FEFO auto-resolve`
      );
    }
  }
  const conflicts = findExpiryScheduleConflicts(state.inventory, plan.days, today, {
    closedShopDates,
    federalState: state.preferences.federalState,
  });
  const actionable = conflicts.filter((c) => Boolean(c.suggestedEarlierSlotId));
  assert.equal(
    actionable.length,
    0,
    `No auto-swappable expiry conflicts should remain: ${actionable.map((c) => c.itemName).join(', ')}`
  );

  const remainingUrgent = findUnscheduledUrgentPantryItems(state.inventory, plan.days, {}, 20, today);
  const afterPartition = partitionUnscheduledUrgentPantryItems(remainingUrgent, {
    preferences: state.preferences,
    excludedRules: [],
    equipment: state.equipment,
    todayIso: today,
  });
  assert.equal(
    afterPartition.schedulable.length,
    0,
    `Expected all compatible urgent items scheduled, remaining: ${afterPartition.schedulable.map((i) => i.name).join(', ')}`
  );
});

test('Scenario 17: Sundays and nationwide German public holidays are never chosen for automatic shopping trips', () => {
  assert.equal(getGermanPublicHolidayName('2026-12-25'), '1. Weihnachtstag');
  assert.equal(getGermanPublicHolidayName('2026-12-26'), '2. Weihnachtstag');
  assert.equal(getGermanPublicHolidayName('2027-01-01'), 'Neujahr');
  assert.equal(getGermanPublicHolidayName('2026-04-03'), 'Karfreitag');
  assert.equal(getGermanPublicHolidayName('2026-04-06'), 'Ostermontag');
  assert.equal(getShopClosedReason('2026-12-27'), 'Sonntag');
  assert.equal(isShopClosedDay('2026-12-27'), true);
  assert.equal(isShopClosedDay('2026-12-28'), false);
  assert.ok(getShopSpecialHoursNote('2026-12-31')?.includes('14 Uhr'));

  const initial = createInitialState();
  const days: MealPlanDay[] = [
    '2026-12-26', // Sa, 2. Weihnachtstag (closed)
    '2026-12-27', // So (closed)
    '2026-12-28', // Mo (open)
    '2026-12-29', // Di (open)
    '2026-12-30', // Mi (open)
    '2026-12-31', // Do, Silvester (open early close)
    '2027-01-01', // Fr, Neujahr (closed)
  ].map((dateIso) => ({
    day: 'Tag',
    dateIso,
    mealTitle: 'Testgericht',
    prepTime: '20 Min.',
    servings: 1,
    estimatedCostEur: 3,
    storeHint: 'Penny',
    usedFromPantry: [],
    buyItems: ['Tomaten'],
  }));

  const plannedList = [
    {
      key: 'tomaten',
      name: 'Tomaten',
      amount: '400 g',
      store: 'Penny',
      priceEur: 1.99,
      isOffer: false,
      freshnessTier: 'ultra_fresh' as const,
      freshnessDays: 3,
      firstUseDateIso: '2026-12-27',
      lastUseDateIso: '2026-12-27',
      usedInMeals: ['Salat'],
      usages: [{ dateIso: '2026-12-27', dayLabel: 'So 27.12.', slotLabel: 'Abendessen', recipeTitle: 'Salat', amount: '400 g', servings: 1 }],
    },
    {
      key: 'milch',
      name: 'Vollmilch',
      amount: '1 l',
      store: 'Edeka',
      priceEur: 1.19,
      isOffer: false,
      freshnessTier: 'fresh_chilled' as const,
      freshnessDays: 4,
      firstUseDateIso: '2026-12-31',
      lastUseDateIso: '2027-01-01',
      usedInMeals: ['Porridge'],
      usages: [{ dateIso: '2026-12-31', dayLabel: 'Do 31.12.', slotLabel: 'Frühstück', recipeTitle: 'Porridge', amount: '200 ml', servings: 1 }],
    },
  ];

  // Auto mode with empty preferredWeekdays ("Egal") must skip closed days (Sa 26.12., So 27.12., Fr 01.01.)
  const scheduled = scheduleShoppingTripsForPlan({
    days,
    plannedShoppingList: plannedList,
    preferences: {
      ...initial.preferences,
      shoppingSchedule: { mode: 'auto_fresh', preferredWeekdays: [] },
    },
    offers: [],
  });
  assert.ok(scheduled.shoppingTrips.length > 0);
  for (const trip of scheduled.shoppingTrips) {
    assert.equal(
      isShopClosedDay(trip.dateIso),
      false,
      `Trip should not be auto-scheduled on closed day ${trip.dateIso} (${getShopClosedReason(trip.dateIso)})`
    );
  }
  const tomaten = scheduled.plannedShoppingList.find((i) => i.key === 'tomaten');
  assert.ok(
    tomaten?.freshnessWarning?.includes('Sonntag'),
    'Item needed on Sunday should explain that shops are closed'
  );
  const silvesterTrip = scheduled.shoppingTrips.find((t) => t.dateIso === '2026-12-31');
  if (silvesterTrip) {
    assert.ok(silvesterTrip.specialHoursNote?.includes('14 Uhr'));
  }

  // Explicit pinned Sunday preserves user override AND surfaces closedDayWarning
  const pinnedSunday = scheduleShoppingTripsForPlan({
    days,
    plannedShoppingList: plannedList,
    preferences: initial.preferences,
    shoppingSchedule: { mode: 'custom_days', customTripDates: ['2026-12-27'] },
    offers: [],
  });
  assert.equal(pinnedSunday.shoppingTrips[0]?.dateIso, '2026-12-27');
  assert.ok(pinnedSunday.shoppingTrips[0]?.closedDayWarning?.includes('Sonntag'));
});

test('Scenario 18: Per-meal day exceptions scale only dinner servings, skip only lunch, and preserve copy to Week 2', () => {
  const initial = createInitialState();
  const baseSchedule = buildWorkScheduleForPreset('standard');
  const slots = buildMealSlotsForRhythm('classic_3');
  const lunchSlot = slots.find((s) => s.slotType === 'lunch')!;
  const dinnerSlot = slots.find((s) => s.slotType === 'dinner')!;

  let ws = setDateSlotServingsOverride(baseSchedule, '2026-12-29', dinnerSlot.id, 3);
  ws = setDateSlotAwayOverride(ws, '2026-12-29', lunchSlot.id, 'eating_out');
  ws = setDateSlotPaceOverride(ws, '2026-12-30', dinnerSlot.id, 'busy');

  const plan = generateGuidedMealPlan({
    startDateIso: START_MONDAY,
    planDaysCount: 7,
    planBudgetEur: 55,
    scenario: 'balanced_pantry',
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: {
      ...initial.preferences,
      servings: 1,
      mealSlots: slots,
      workSchedule: ws,
    },
    excludedRules: [],
    cookedComponents: [],
    todayIso: START_MONDAY,
  });

  const tuesday = plan.days.find((d) => d.dateIso === '2026-12-29')!;
  assert.ok(tuesday, 'Tuesday should exist in plan');
  assert.equal(
    tuesday.slots?.some((s) => s.slotId === lunchSlot.id),
    false,
    'Lunch slot marked eating_out should be skipped'
  );
  assert.equal(
    tuesday.slots?.find((s) => s.slotType === 'breakfast')?.servings,
    1,
    'Breakfast must remain at 1 serving'
  );
  assert.equal(
    tuesday.slots?.find((s) => s.slotId === dinnerSlot.id)?.servings,
    3,
    'Dinner with guest override must scale to 3 servings'
  );
  assert.ok(
    tuesday.note?.includes('Mittagessen: Auswärts'),
    'Day note should reflect meal-scoped away status'
  );

  const wednesday = plan.days.find((d) => d.dateIso === '2026-12-30')!;
  const wedDinner = wednesday.slots?.find((s) => s.slotId === dinnerSlot.id);
  assert.ok(wedDinner && wedDinner.prepMinutes <= 25, 'Busy-scoped dinner should stay quick');

  const copied = copyWeek1OverridesToWeek2(ws, START_MONDAY, 14);
  assert.equal(copied.dateSlotServings?.['2027-01-05']?.[dinnerSlot.id], 3);
  assert.equal(copied.dateSlotAwayModes?.['2027-01-05']?.[lunchSlot.id], 'eating_out');
  assert.equal(copied.dateSlotPaceModes?.['2027-01-06']?.[dinnerSlot.id], 'busy');
});

test('Scenario 19: Targeted urgent pantry integration is monotonic, keeps existing meals mostly intact, and parks unplaceable items', () => {
  const testState = buildBudgetTestState('2026-12-26');
  const todayIso = '2026-12-26';

  const basePlan = generateGuidedMealPlan({
    startDateIso: todayIso,
    planDaysCount: 7,
    planBudgetEur: 85,
    scenario: 'balanced_pantry',
    calendarDays: testState.calendarDays,
    inventory: testState.inventory,
    offers: testState.offers,
    preferences: testState.preferences,
    excludedRules: testState.excludedRules,
    cookedComponents: [],
    todayIso,
  });

  // Add two fresh urgent items: one schedulable (Spinat/Brokkoli or Zucchini) and one exotic unmatchable
  const extraSpinach: InventoryItem = {
    id: 'extra-urgent-brokkoli',
    name: 'Brokkoli',
    quantity: 1,
    amount: '500 g',
    category: 'Frisch & Gemüse',
    storageLocation: 'Kühlschrank',
    shelfLifeDays: 4,
    expiresAt: '2026-12-27',
    status: 'Kritisch (1-2 Tage)',
    iconKey: 'produce',
    photoVerified: false,
    addedAt: todayIso,
  };
  const exoticUrgent: InventoryItem = {
    id: 'extra-urgent-drachenfrucht',
    name: 'Exotische Drachenfrucht',
    quantity: 1,
    amount: '1 Stück',
    category: 'Frisch & Gemüse',
    storageLocation: 'Kühlschrank',
    shelfLifeDays: 2,
    expiresAt: '2026-12-27',
    status: 'Kritisch (1-2 Tage)',
    iconKey: 'produce',
    photoVerified: false,
    addedAt: todayIso,
  };
  const extendedInventory = [...testState.inventory, extraSpinach, exoticUrgent];

  const scheduledBefore = findScheduledUrgentPantryItems(extendedInventory, basePlan.days, todayIso);
  const missingBefore = findUnscheduledUrgentPantryItems(
    extendedInventory,
    basePlan.days,
    undefined,
    24,
    todayIso
  );
  assert.ok(missingBefore.length >= 2, 'Expected added urgent items to start unscheduled');

  const mergedIds = mergeProtectedUrgentPantryIds({
    inventory: extendedInventory,
    mealPlanDays: basePlan.days,
    requestedIds: missingBefore.map((i) => i.id),
    refIso: todayIso,
  });
  for (const prevItem of scheduledBefore) {
    assert.ok(mergedIds.includes(prevItem.id), `Merged IDs must keep ${prevItem.name}`);
  }

  const integrated = integrateUrgentPantryItemsIntoPlan({
    mealPlan: basePlan,
    targetItemIds: missingBefore.map((i) => i.id),
    inventory: extendedInventory,
    offers: testState.offers,
    preferences: testState.preferences,
    excludedRules: testState.excludedRules,
    equipment: testState.equipment,
    todayIso,
  });

  // 1) Monotonic guarantee: NO previously scheduled urgent pantry item was evicted!
  const scheduledAfterIds = new Set(
    findScheduledUrgentPantryItems(extendedInventory, integrated.mealPlan.days, todayIso).map((i) => i.id)
  );
  for (const prevItem of scheduledBefore) {
    assert.ok(
      scheduledAfterIds.has(prevItem.id),
      `Previously scheduled urgent item "${prevItem.name}" must NOT be evicted when adding new urgent items`
    );
  }

  // 2) No infinite whack-a-mole loop: every still-unscheduled item is parked in unschedulablePantryIds!
  const remainingAfter = findUnscheduledUrgentPantryItems(
    extendedInventory,
    integrated.mealPlan.days,
    undefined,
    24,
    todayIso
  );
  const parkedSet = new Set(integrated.mealPlan.unschedulablePantryIds ?? []);
  for (const rem of remainingAfter) {
    assert.ok(
      parkedSet.has(rem.id),
      `Remaining unplaced item "${rem.name}" must be parked in unschedulablePantryIds`
    );
  }

  // 3) Minimal disruption: most existing slots remain unchanged!
  const beforeTitles = basePlan.days.flatMap((d) => (d.slots ?? []).map((s) => `${d.dateIso}:${s.slotId}:${s.title}`));
  const afterTitles = integrated.mealPlan.days.flatMap((d) => (d.slots ?? []).map((s) => `${d.dateIso}:${s.slotId}:${s.title}`));
  const unchangedCount = beforeTitles.filter((t, idx) => afterTitles[idx] === t).length;
  assert.ok(
    unchangedCount >= Math.floor(beforeTitles.length * 0.5),
    `Expected minimal disruption (kept ${unchangedCount}/${beforeTitles.length} slots unchanged)`
  );
});

test('Scenario 20: PWA update snooze suppresses re-prompts on reload until cooldown expires or update is applied', async () => {
  const store = new Map<string, string>();
  const origLocalStorage = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    },
  });
  try {
    const t0 = 1_766_760_000_000;
    let appliedCount = 0;
    registerPwaUpdateHandler(() => { appliedCount += 1; }, { nowMs: t0 });
    assert.equal(isPwaUpdateAvailable(), true);

    dismissPwaUpdate(t0);
    assert.equal(isPwaUpdateAvailable(), false);

    // Reload 5 minutes later: must stay snoozed
    registerPwaUpdateHandler(() => { appliedCount += 1; }, { nowMs: t0 + 5 * 60 * 1000 });
    assert.equal(isPwaUpdateAvailable(), false);

    // After snooze expires: banner may appear again
    registerPwaUpdateHandler(() => { appliedCount += 1; }, { nowMs: t0 + PWA_UPDATE_SNOOZE_MS + 1000 });
    assert.equal(isPwaUpdateAvailable(), true);

    // Applying update invokes handler and clears snooze
    await applyPwaUpdate();
    assert.equal(appliedCount, 1);
    assert.equal(isPwaUpdateAvailable(), false);
    assert.equal(store.size, 0);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: origLocalStorage,
    });
  }
});

test('Scenario 21: findExpiryScheduleConflicts never suggests past dates or eaten/skipped slots', () => {
  const today = '2026-12-26';
  const inventory: InventoryItem[] = [
    {
      id: 'inv-spinat',
      name: 'Babyspinat',
      quantity: 1,
      amount: '150 g',
      category: 'Frisch & Gemüse',
      status: 'Kritisch (1-2 Tage)',
      shelfLifeDays: 3,
      storageLocation: 'Kühlschrank',
      iconKey: 'greens',
      photoVerified: false,
      addedAt: '2026-12-25',
      expiresAt: '2026-12-28',
      stock: {
        sealedCount: 0,
        openUnits: [{ id: 'u1', fillPercent: 100, openedAt: '2026-12-25', expiresAt: '2026-12-28' }],
      },
    },
  ];
  const makeSlot = (
    id: string,
    title: string,
    usedFromPantry: string[],
    consumptionStatus?: 'planned' | 'eaten' | 'skipped'
  ) => ({
    id,
    slotId: 'dinner',
    slotType: 'dinner' as const,
    label: 'Abendessen',
    time: '18:30',
    iconKey: 'moon' as const,
    title,
    prepTime: '20 Min.',
    prepMinutes: 20,
    usedFromPantry,
    buyItems: [] as string[],
    estimatedCostEur: 0,
    storeHint: 'Vorrat',
    whyGoodForSlot: 'Test',
    servings: 2,
    consumptionStatus,
  });
  const days: MealPlanDay[] = [
    {
      dateIso: '2026-12-25',
      day: 'Freitag',
      mealTitle: 'Reis-Pfanne',
      prepTime: '20 Min.',
      usedFromPantry: ['Jasminreis'],
      buyItems: [],
      estimatedCostEur: 0,
      storeHint: 'Vorrat',
      servings: 2,
      slots: [makeSlot('s-past', 'Reis-Pfanne', ['Jasminreis'], 'planned')],
    },
    {
      dateIso: '2026-12-26',
      day: 'Samstag',
      mealTitle: 'Nudeln',
      prepTime: '20 Min.',
      usedFromPantry: ['Nudeln'],
      buyItems: [],
      estimatedCostEur: 0,
      storeHint: 'Vorrat',
      servings: 2,
      slots: [makeSlot('s-eaten', 'Nudeln', ['Nudeln'], 'eaten')],
    },
    {
      dateIso: '2026-12-27',
      day: 'Sonntag',
      mealTitle: 'Suppe',
      prepTime: '20 Min.',
      usedFromPantry: ['Brühe'],
      buyItems: [],
      estimatedCostEur: 0,
      storeHint: 'Vorrat',
      servings: 2,
      slots: [makeSlot('s-skipped', 'Suppe', ['Brühe'], 'skipped')],
    },
    {
      dateIso: '2026-12-30',
      day: 'Mittwoch',
      mealTitle: 'Spinat-Pasta',
      prepTime: '20 Min.',
      usedFromPantry: ['Babyspinat'],
      buyItems: [],
      estimatedCostEur: 0,
      storeHint: 'Vorrat',
      servings: 2,
      slots: [makeSlot('s-spinat', 'Spinat-Pasta', ['Babyspinat'], 'planned')],
    },
  ];

  const conflicts = findExpiryScheduleConflicts(inventory, days, today);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].suggestedEarlierDateIso, undefined, 'Must not suggest past, eaten, or skipped slots');
});

test('Scenario 22: autoResolveExpiryConflictsOnPlan swaps cross-week to prevent expiry', () => {
  const today = '2026-12-26';
  const inventory: InventoryItem[] = [
    {
      id: 'inv-joghurt',
      name: 'Naturjoghurt 3,5 %',
      quantity: 1,
      amount: '500 g',
      category: 'Kühlung (Milch/Fleisch/Tofu)',
      status: 'Kritisch (1-2 Tage)',
      shelfLifeDays: 5,
      storageLocation: 'Kühlschrank',
      iconKey: 'dairy',
      photoVerified: false,
      addedAt: '2026-12-24',
      expiresAt: '2026-12-29',
      stock: {
        sealedCount: 0,
        openUnits: [{ id: 'u2', fillPercent: 100, openedAt: '2026-12-24', expiresAt: '2026-12-29' }],
      },
    },
  ];
  const makeSlot = (id: string, title: string, usedFromPantry: string[]) => ({
    id,
    slotId: 'breakfast',
    slotType: 'breakfast' as const,
    label: 'Frühstück',
    time: '08:00',
    iconKey: 'sunrise' as const,
    title,
    prepTime: '10 Min.',
    prepMinutes: 10,
    usedFromPantry,
    buyItems: [] as string[],
    estimatedCostEur: 0,
    storeHint: 'Vorrat',
    whyGoodForSlot: 'Test',
    servings: 2,
    consumptionStatus: 'planned' as const,
  });
  // Build 10 days so day index 8 (week 2) has the expiring yogurt and week 1 (>= today) is free to swap
  const days: MealPlanDay[] = Array.from({ length: 10 }, (_, idx) => {
    const dayNum = 26 + idx;
    const dateIso =
      dayNum <= 31
        ? `2026-12-${String(dayNum).padStart(2, '0')}`
        : `2027-01-${String(dayNum - 31).padStart(2, '0')}`;
    const isConflictDay = idx === 8;
    const title = isConflictDay ? 'Joghurt-Bowl' : `Hafer-Toast ${idx}`;
    const used = isConflictDay ? ['Naturjoghurt 3,5 %'] : ['Toastbrot'];
    return {
      dateIso,
      day: `Tag ${idx}`,
      mealTitle: title,
      prepTime: '10 Min.',
      usedFromPantry: used,
      buyItems: [],
      estimatedCostEur: 0,
      storeHint: 'Vorrat',
      servings: 2,
      slots: [makeSlot(`bf-${idx}`, title, used)],
    };
  });

  const beforeConflicts = findExpiryScheduleConflicts(inventory, days, today);
  assert.equal(beforeConflicts.length, 1);

  const resolvedDays = autoResolveExpiryConflictsOnPlan(days, inventory, today);
  const afterConflicts = findExpiryScheduleConflicts(inventory, resolvedDays, today);
  assert.equal(afterConflicts.length, 0, 'Expected cross-week FEFO swap to eliminate expiry conflict');
});

test('German Bundesland public holidays close supermarkets accurately while regular Saturdays stay open', () => {
  // Regular Saturday is OPEN
  assert.equal(getShopClosedReason('2026-12-19', 'BY'), null);
  assert.equal(isShopClosedDay('2026-12-19', 'NW'), false);

  // Holiday Saturday (2. Weihnachtstag) is CLOSED everywhere
  assert.equal(getShopClosedReason('2026-12-26'), '2. Weihnachtstag');
  assert.equal(isShopClosedDay('2026-12-26', 'HH'), true);

  // Resolve full German & English names
  assert.equal(resolveGermanFederalState('Bayern'), 'BY');
  assert.equal(resolveGermanFederalState('Baden-Württemberg'), 'BW');
  assert.equal(resolveGermanFederalState('Nordrhein-Westfalen'), 'NW');
  assert.equal(resolveGermanFederalState('Thüringen'), 'TH');
  assert.equal(resolveGermanFederalState('Bavaria'), 'BY');
  assert.equal(resolveGermanFederalState('unknown'), '');

  // Heilige Drei Könige (01-06): BW, BY, ST only
  assert.equal(getGermanPublicHolidayName('2026-01-06', 'BY'), 'Heilige Drei Könige');
  assert.equal(getGermanPublicHolidayName('2026-01-06', 'BW'), 'Heilige Drei Könige');
  assert.equal(getGermanPublicHolidayName('2026-01-06', 'ST'), 'Heilige Drei Könige');
  assert.equal(getGermanPublicHolidayName('2026-01-06', 'NW'), null);
  assert.equal(getGermanPublicHolidayName('2026-01-06'), null);

  // Internationaler Frauentag (03-08): BE, MV only
  assert.equal(getGermanPublicHolidayName('2026-03-08', 'BE'), 'Internationaler Frauentag');
  assert.equal(getGermanPublicHolidayName('2026-03-08', 'MV'), 'Internationaler Frauentag');
  assert.equal(getGermanPublicHolidayName('2026-03-08', 'HE'), null);

  // Fronleichnam (Easter + 60 -> 2026-06-04): BW, BY, HE, NW, RP, SL
  assert.equal(getGermanPublicHolidayName('2026-06-04', 'NW'), 'Fronleichnam');
  assert.equal(getGermanPublicHolidayName('2026-06-04', 'BY'), 'Fronleichnam');
  assert.equal(getGermanPublicHolidayName('2026-06-04', 'HE'), 'Fronleichnam');
  assert.equal(getGermanPublicHolidayName('2026-06-04', 'RP'), 'Fronleichnam');
  assert.equal(getGermanPublicHolidayName('2026-06-04', 'SL'), 'Fronleichnam');
  assert.equal(getGermanPublicHolidayName('2026-06-04', 'NI'), null);

  // Mariä Himmelfahrt (08-15, Saturday in 2026): SL, BY
  assert.equal(getShopClosedReason('2026-08-15', 'SL'), 'Mariä Himmelfahrt');
  assert.equal(getShopClosedReason('2026-08-15', 'BY'), 'Mariä Himmelfahrt');
  assert.equal(getShopClosedReason('2026-08-15', 'BE'), null);

  // Weltkindertag (09-20): TH
  assert.equal(getGermanPublicHolidayName('2026-09-20', 'TH'), 'Weltkindertag');
  assert.equal(getGermanPublicHolidayName('2026-09-20', 'BY'), null);

  // Reformationstag (10-31, Saturday in 2026): northern/eastern states
  assert.equal(getShopClosedReason('2026-10-31', 'NI'), 'Reformationstag');
  assert.equal(getShopClosedReason('2026-10-31', 'SN'), 'Reformationstag');
  assert.equal(getShopClosedReason('2026-10-31', 'HH'), 'Reformationstag');
  assert.equal(getShopClosedReason('2026-10-31', 'BY'), null);

  // Allerheiligen (11-01): BW, BY, NW, RP, SL
  assert.equal(getGermanPublicHolidayName('2026-11-01', 'BW'), 'Allerheiligen');
  assert.equal(getGermanPublicHolidayName('2026-11-01', 'NW'), 'Allerheiligen');
  assert.equal(getGermanPublicHolidayName('2026-11-01', 'NI'), null);

  // Buß- und Bettag (Wednesday before Nov 23 -> 2026-11-18): SN only
  assert.equal(getGermanPublicHolidayName('2026-11-18', 'SN'), 'Buß- und Bettag');
  assert.equal(getGermanPublicHolidayName('2026-11-18', 'BY'), null);
});

test('generateGuidedMealPlan strictly picks pantry-only meals on closed holiday Saturday (2026-12-26 & NI 2026-10-31)', () => {
  const initial = createInitialState();
  const baseWorkSchedule = buildWorkScheduleForPreset('flexible_focus');
  const slots = buildMealSlotsForRhythm('two_meals_flex');
  // Remove Spitzpaprika so the chicken-broccoli-rice bowl requires buying an offer item,
  // while adding pantry staples for multiple competing 0-buy dishes (Bratkartoffeln, Butter-Käse-Spaghetti, Erdnussbutter-Nudeln).
  const baseTemplate = initial.inventory[0]!;
  const extraItems: InventoryItem[] = [
    { ...baseTemplate, id: 't-pot', name: 'Speisekartoffeln festkochend', quantity: 2, amount: '2,5 kg', category: 'Frisch & Gemüse', expiresAt: '2027-01-20', status: 'Vorrat (haltbar)' },
    { ...baseTemplate, id: 't-oni', name: 'Zwiebeln gelb', quantity: 2, amount: '1 kg', category: 'Frisch & Gemüse', expiresAt: '2027-02-01', status: 'Vorrat (haltbar)' },
    { ...baseTemplate, id: 't-egg', name: 'Freilandeier (Gr. M)', quantity: 2, amount: '10 Stk.', category: 'Kühlung (Milch/Fleisch/Tofu)', expiresAt: '2027-01-05', status: 'Vorrat (haltbar)' },
    { ...baseTemplate, id: 't-but', name: 'Deutsche Markenbutter', quantity: 1, amount: '250 g', category: 'Kühlung (Milch/Fleisch/Tofu)', expiresAt: '2027-01-15', status: 'Vorrat (haltbar)' },
    { ...baseTemplate, id: 't-gou', name: 'Gouda jung (Scheiben)', quantity: 2, amount: '400 g', category: 'Kühlung (Milch/Fleisch/Tofu)', expiresAt: '2027-01-10', status: 'Vorrat (haltbar)' },
    { ...baseTemplate, id: 't-chi', name: 'Hähnchenbrustfilet', quantity: 1, amount: '400 g', category: 'Kühlung (Milch/Fleisch/Tofu)', expiresAt: '2026-12-28', status: 'Kritisch (1-2 Tage)' },
    { ...baseTemplate, id: 't-bro', name: 'TK-Brokkoli', quantity: 1, amount: '750 g', category: 'Tiefkühl', expiresAt: '2027-06-01', status: 'Vorrat (haltbar)' },
    { ...baseTemplate, id: 't-ric', name: 'Jasminreis', quantity: 1, amount: '1 kg', category: 'Trocken & Konserven', expiresAt: '2027-12-01', status: 'Vorrat (haltbar)' },
  ];
  const testInventory: InventoryItem[] = [
    ...initial.inventory.filter((i) => !/paprika/i.test(i.name)),
    ...extraItems,
  ];
  const baseOffer = initial.offers[0]!;
  const testOffers: WeeklyOffer[] = [
    ...initial.offers,
    {
      ...baseOffer,
      id: 'off-paprika-sat',
      store: 'Aldi Süd',
      product: 'Wonnemeyer Kirschpaprika',
      price: 1.39,
      unit: 'Packung',
      validUntil: '2026-12-31',
    },
  ];

  for (const tc of [
    { startDateIso: '2026-12-26', federalState: 'BY' as const, label: '2. Weihnachtstag' },
    { startDateIso: '2026-10-31', federalState: 'NI' as const, label: 'Reformationstag (NI)' },
  ]) {
    const workSchedule = setDateServingsOverride(baseWorkSchedule, tc.startDateIso, 4);
    const plan = generateGuidedMealPlan({
      startDateIso: tc.startDateIso,
      planDaysCount: 7,
      planBudgetEur: 10,
      scenario: 'batch_focus',
      workSchedule,
      slotConfigs: slots,
      calendarDays: [],
      inventory: testInventory,
      offers: testOffers,
      preferences: {
        ...initial.preferences,
        federalState: tc.federalState,
        strictBudgetEnforcement: true,
      },
      excludedRules: [],
      cookedComponents: [],
      todayIso: tc.startDateIso,
    });

    const closedSat = plan.days.find((d) => d.dateIso === tc.startDateIso);
    assert.ok(closedSat, `Expected ${tc.startDateIso} in generated plan`);
    for (const slot of closedSat.slots ?? []) {
      const unbuyable = (slot.ingredientDetails ?? []).filter(
        (d) => d.necessary && (d.status === 'fehlt' || d.alreadyInWeekShopping)
      );
      assert.equal(
        unbuyable.length,
        0,
        `Closed holiday ${tc.label} (${tc.startDateIso}) slot "${slot.title}" should be 100% pantry-only, but misses: ${unbuyable.map((u) => u.name).join(', ')}`
      );
    }
    const firstTrip = plan.shoppingTrips?.[0]?.dateIso;
    assert.ok(
      !firstTrip || firstTrip > tc.startDateIso,
      `First shopping trip should not fall on closed ${tc.label} (${tc.startDateIso}), got ${firstTrip}`
    );
  }
});

test('Expiry conflict checks never suggest or swap shopping-requiring meals onto a closed Sunday', () => {
  const today = '2026-12-27'; // Sunday
  const yogurt: InventoryItem = {
    id: 'inv-yoghurt',
    name: 'Naturjoghurt 3,5 %',
    amount: '1 Becher',
    quantity: 1,
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    status: 'Bald (diese Woche)',
    shelfLifeDays: 2,
    expiresAt: '2026-12-28',
    iconKey: 'dairy',
    photoVerified: false,
    addedAt: '2026-12-25',
  };

  const sundayPantrySlot: PlannedMealSlot = {
    id: 's-sun',
    slotId: 'dinner',
    slotType: 'dinner',
    label: 'Abendessen',
    time: '18:30',
    iconKey: 'utensils',
    title: 'Vorrats-Omelette',
    prepTime: '12 Min.',
    prepMinutes: 12,
    servings: 1,
    estimatedCostEur: 0,
    storeHint: 'Vorrat',
    whyGoodForSlot: '',
    usedFromPantry: ['Eier'],
    buyItems: [],
  };

  const tuesdayShoppingSlot: PlannedMealSlot = {
    id: 's-tue',
    slotId: 'dinner',
    slotType: 'dinner',
    label: 'Abendessen',
    time: '18:30',
    iconKey: 'utensils',
    title: 'Joghurt-Bowl mit frischen Beeren',
    prepTime: '10 Min.',
    prepMinutes: 10,
    servings: 1,
    estimatedCostEur: 2.49,
    storeHint: 'Aldi Süd',
    whyGoodForSlot: '',
    usedFromPantry: ['Naturjoghurt 3,5 %'],
    buyItems: ['Frische Beeren'],
  };

  const days: MealPlanDay[] = [
    {
      day: 'Sonntag, 27.12.',
      dateIso: '2026-12-27',
      mealTitle: sundayPantrySlot.title,
      prepTime: sundayPantrySlot.prepTime,
      usedFromPantry: sundayPantrySlot.usedFromPantry,
      buyItems: [],
      estimatedCostEur: 0,
      storeHint: 'Vorrat',
      servings: 1,
      slots: [sundayPantrySlot],
    },
    {
      day: 'Dienstag, 29.12.',
      dateIso: '2026-12-29',
      mealTitle: tuesdayShoppingSlot.title,
      prepTime: tuesdayShoppingSlot.prepTime,
      usedFromPantry: tuesdayShoppingSlot.usedFromPantry,
      buyItems: tuesdayShoppingSlot.buyItems,
      estimatedCostEur: tuesdayShoppingSlot.estimatedCostEur,
      storeHint: tuesdayShoppingSlot.storeHint,
      servings: 1,
      slots: [tuesdayShoppingSlot],
    },
  ];

  assert.equal(slotRequiresShopping(sundayPantrySlot), false);
  assert.equal(slotRequiresShopping(tuesdayShoppingSlot), true);

  const closedShopDates = computeClosedShopDatesForPlan(days, today, { federalState: 'BY' });
  assert.equal(closedShopDates.has('2026-12-27'), true);
  assert.equal(closedShopDates.has('2026-12-29'), false);

  const conflicts = findExpiryScheduleConflicts([yogurt], days, today, {
    closedShopDates,
    federalState: 'BY',
  });
  assert.equal(conflicts.length, 1);
  assert.equal(
    conflicts[0]!.suggestedEarlierSlotId,
    undefined,
    'Must not suggest swapping a shopping-requiring Tuesday slot onto closed Sunday'
  );

  const resolved = autoResolveExpiryConflictsOnPlan(days, [yogurt], today, {
    closedShopDates,
    federalState: 'BY',
  });
  assert.equal(
    resolved[0]!.slots![0]!.title,
    'Vorrats-Omelette',
    'Closed Sunday must keep its pantry-only meal after FEFO auto-resolve'
  );
  assert.equal(
    slotRequiresShopping(resolved[0]!.slots![0]!),
    false,
    'Closed Sunday must never receive a shopping-requiring meal'
  );

  // Confirm a 0-buy pantry meal IS allowed to move earlier onto closed Sunday
  const tuesdayPantrySlot: PlannedMealSlot = {
    ...tuesdayShoppingSlot,
    buyItems: [],
    estimatedCostEur: 0,
    storeHint: 'Vorrat',
    title: 'Joghurt-Haferflocken aus Vorrat',
  };
  const pantryDays: MealPlanDay[] = [
    days[0]!,
    {
      ...days[1]!,
      mealTitle: tuesdayPantrySlot.title,
      buyItems: [],
      estimatedCostEur: 0,
      storeHint: 'Vorrat',
      slots: [tuesdayPantrySlot],
    },
  ];
  const resolvedPantry = autoResolveExpiryConflictsOnPlan(pantryDays, [yogurt], today, {
    closedShopDates,
    federalState: 'BY',
  });
  assert.equal(
    resolvedPantry[0]!.slots![0]!.title,
    'Joghurt-Haferflocken aus Vorrat',
    'Pantry-only meal should still be allowed to swap onto closed Sunday'
  );
});

test('Basic-Plan on closed Sunday prioritizes 0-buy pantry meals across lunch/dinner and explains gaps honestly', () => {
  const s = createInitialState();
  const today = '2026-12-27'; // Sunday (shops closed)
  const plan = generateGuidedMealPlan({
    scenario: 'simple_basic',
    planDaysCount: 7,
    startDateIso: today,
    todayIso: today,
    planBudgetEur: 25,
    inventory: s.inventory,
    offers: s.offers,
    preferences: { ...s.preferences, strictBudgetEnforcement: true },
    calendarDays: s.calendarDays,
    shoppingSchedule: s.preferences.shoppingSchedule,
    excludedRules: [],
    cookedComponents: [],
    slotConfigs: [
      { id: 'bf', slotType: 'breakfast', label: 'Frühstück', time: '08:00', iconKey: 'coffee', enabled: true, workdayRule: 'normal', freeDayRule: 'normal', maxWorkdayMinutes: 20, maxFreeDayMinutes: 30 },
      { id: 'lu', slotType: 'lunch', label: 'Mittagessen', time: '12:30', iconKey: 'utensils', enabled: true, workdayRule: 'normal', freeDayRule: 'normal', maxWorkdayMinutes: 30, maxFreeDayMinutes: 45 },
      { id: 'di', slotType: 'dinner', label: 'Abendessen', time: '18:30', iconKey: 'utensils', enabled: true, workdayRule: 'normal', freeDayRule: 'normal', maxWorkdayMinutes: 35, maxFreeDayMinutes: 60 },
    ],
  });
  const sunday = plan.days[0];
  assert.ok(sunday && sunday.dateIso === today);
  for (const sl of sunday.slots ?? []) {
    if (sl.slotType === 'lunch' || sl.slotType === 'dinner') {
      assert.equal(
        slotRequiresShopping(sl),
        false,
        `Closed Sunday ${sl.slotType} "${sl.title}" must use a 0-buy pantry meal (buyItems: ${sl.buyItems.join(', ')})`
      );
    } else if (slotRequiresShopping(sl)) {
      assert.ok(
        sl.whyGoodForSlot.includes('Vorrat reicht heute nicht ganz ohne Einkauf'),
        'Unfillable closed-day breakfast must calmly explain the pantry gap'
      );
    }
  }
});

test('integrateUrgentPantryItemsIntoPlan never places a shopping-requiring dish onto closed Sunday', () => {
  const s = createInitialState();
  const today = '2026-12-27'; // Sunday (shops closed)
  const urgentItem: InventoryItem = {
    id: 'urgent-tofu',
    name: 'Räuchertofu',
    quantity: 1,
    amount: '200 g',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    storageLocation: 'Kühlschrank',
    shelfLifeDays: 1,
    expiresAt: '2026-12-27',
    status: 'Kritisch (1-2 Tage)',
    iconKey: 'dairy',
    photoVerified: false,
    addedAt: '2026-12-20',
  };
  const sundaySlot: PlannedMealSlot = {
    id: 'pslot-2026-12-27-dinner',
    slotId: 'dinner',
    slotType: 'dinner',
    label: 'Abendessen',
    time: '18:30',
    iconKey: 'utensils',
    title: 'Schnelle Erdnussbutter-Chili-Nudeln',
    prepTime: '14 Min.',
    prepMinutes: 14,
    servings: 1,
    estimatedCostEur: 0,
    storeHint: 'Vorrat',
    whyGoodForSlot: 'Kochbereit aus Vorrat (Sonntag)',
    usedFromPantry: ['Spaghetti', 'Alnatura Erdnussbutter', 'Kikkoman Sojasauce'],
    buyItems: [],
  };
  const plan = {
    weekKey: '2026-W52',
    weekLabel: 'Testwoche',
    weekSummary: 'Test',
    detourRecommendation: '',
    estimatedTotalEur: 0,
    planBudgetEur: 30,
    days: [
      {
        day: 'So',
        dateIso: today,
        mealTitle: sundaySlot.title,
        prepTime: sundaySlot.prepTime,
        servings: 1,
        estimatedCostEur: 0,
        storeHint: 'Vorrat',
        usedFromPantry: [...sundaySlot.usedFromPantry],
        buyItems: [],
        slots: [sundaySlot],
      },
    ],
  };

  const result = integrateUrgentPantryItemsIntoPlan({
    mealPlan: plan,
    targetItemIds: [urgentItem.id],
    inventory: [...s.inventory.filter((i) => i.name !== 'Räuchertofu'), urgentItem],
    offers: s.offers,
    preferences: s.preferences,
    excludedRules: [],
    todayIso: today,
  });

  const afterSundaySlot = result.mealPlan.days[0]!.slots![0]!;
  assert.equal(
    slotRequiresShopping(afterSundaySlot),
    false,
    `Urgent integration must never introduce shopping items on closed Sunday (got "${afterSundaySlot.title}" needing: ${afterSundaySlot.buyItems.join(', ')})`
  );
});

test('Scenario 22: Brunch & Dinner fills all 7 days ignoring stale calendar away/disabled flags and keeps reserved recipes', () => {
  const s = buildBudgetTestState('2026-12-27');
  const startIso = '2026-12-27';
  const brunchDinnerSlots = buildMealSlotsForRhythm('late_breakfast', s.preferences.mealSlots);
  const staleCalendarDays = [0, 1, 2, 3, 4, 5, 6].map((offset) => {
    const dt = new Date(`${startIso}T12:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + offset);
    const iso = dt.toISOString().slice(0, 10);
    return {
      dateIso: iso,
      dayMode: (offset === 0 || offset === 3 || offset === 5 ? 'eating_out' : 'normal') as 'eating_out' | 'normal',
      skipStorageConsumption: offset === 0 || offset === 3 || offset === 5,
      servings: 1,
      servingsMode: 'cook_fresh_for_n' as const,
      hasShopping: false,
      disabledSlotIds: ['dinner'],
    };
  });
  const plan = generateGuidedMealPlan({
    startDateIso: startIso,
    todayIso: startIso,
    planDaysCount: 7,
    planBudgetEur: 10,
    slotConfigs: brunchDinnerSlots,
    workSchedule: {
      preset: 'standard',
      weekdayTypes: { '1': 'workday', '2': 'workday', '3': 'workday', '4': 'workday', '5': 'workday', '6': 'free', '7': 'free' },
    },
    calendarDays: staleCalendarDays,
    inventory: s.inventory,
    offers: s.offers,
    preferences: { ...s.preferences, mealSlots: brunchDinnerSlots },
    excludedRules: [],
    cookedComponents: [],
    stapleRules: [],
    ignoreCalendarAwayModes: true,
    ignoreCalendarDisabledSlots: true,
  });
  assert.equal(plan.days.length, 7);
  for (const day of plan.days) {
    assert.equal(
      day.slots?.length,
      2,
      `Expected both Brunch and Dinner on ${day.dateIso}, got ${day.slots?.length ?? 0} (${day.note ?? ''})`
    );
    assert.ok(day.slots?.some((sl) => sl.slotType === 'dinner'), `Dinner missing on ${day.dateIso}`);
  }
});

test('Scenario 23: Bell pepper variants share canonicalBuyKey and finalizePlannedShoppingLedger merges identical offer products without double charging', () => {
  assert.equal(canonicalBuyKey('Spitzpaprika rot'), 'paprika');
  assert.equal(canonicalBuyKey('Paprika rot/grün/gelb'), 'paprika');
  assert.equal(canonicalBuyKey('Gemüsepaprika gelb'), 'paprika');
  assert.equal(canonicalBuyKey('Kirschpaprika'), 'paprika');
  assert.notEqual(canonicalBuyKey('Paprikapulver edelsüß'), 'paprika');
  assert.notEqual(canonicalBuyKey('Geräucherte Paprika Gewürz'), 'paprika');

  const ledger = new Map([
    [
      'spitzpaprika',
      {
        key: 'spitzpaprika',
        baseKey: 'spitzpaprika',
        name: 'Spitzpaprika rot',
        productLabel: 'Wonnemeyer Kirschpaprika',
        store: 'Aldi Süd',
        priceEur: 1.39,
        quantity: 1,
        isOffer: true,
        usedInMeals: ['Mo 28.12. · Abendessen', 'Do 31.12. · Abendessen'],
        usages: [
          {
            dateIso: '2026-12-28',
            dayLabel: 'Mo 28.12.',
            slotLabel: 'Abendessen',
            recipeTitle: 'Letscho',
            amount: '1 Stk.',
            servings: 1,
            reusedPack: false,
          },
          {
            dateIso: '2026-12-31',
            dayLabel: 'Do 31.12.',
            slotLabel: 'Abendessen',
            recipeTitle: 'Paprika-Pfanne',
            amount: '0,5 Stk.',
            servings: 1,
            reusedPack: true,
          },
        ],
        firstUseDateIso: '2026-12-28',
        lastUseDateIso: '2026-12-31',
      },
    ],
    [
      'paprika',
      {
        key: 'paprika',
        baseKey: 'paprika',
        name: 'Paprika rot/grün/gelb',
        productLabel: 'Wonnemeyer Kirschpaprika',
        store: 'Aldi Süd',
        priceEur: 1.39,
        quantity: 1,
        isOffer: true,
        usedInMeals: ['Di 29.12. · Abendessen'],
        usages: [
          {
            dateIso: '2026-12-29',
            dayLabel: 'Di 29.12.',
            slotLabel: 'Abendessen',
            recipeTitle: 'Gulasch-Topf',
            amount: '1 Stk.',
            servings: 1,
            reusedPack: false,
          },
        ],
        firstUseDateIso: '2026-12-29',
        lastUseDateIso: '2026-12-29',
      },
    ],
  ]);

  const merged = finalizePlannedShoppingLedger(ledger);
  assert.equal(merged.length, 1, 'Identical offer products at same store must merge into one row');
  assert.equal(merged[0]!.priceEur, 1.39, 'Must not double-charge 1.39 EUR for the same pack');
  assert.equal(merged[0]!.usedInMeals.length, 3, 'All 3 meals must stay preserved on the single row');
  assert.equal(merged[0]!.usages?.length, 3, 'All 3 usages must stay preserved');
  assert.equal(merged[0]!.firstUseDateIso, '2026-12-28');
  assert.equal(merged[0]!.lastUseDateIso, '2026-12-31');
});

test('Scenario 24: normalizeDayScheduleType heals legacy invalid values and ignoreCalendarScheduleTypes prevents stale workday calendar stamps from overwriting flexible_focus Wochenmuster', () => {
  assert.equal(normalizeDayScheduleType('work'), 'workday');
  assert.equal(normalizeDayScheduleType('home_office'), 'homeoffice');
  assert.equal(normalizeDayScheduleType('late_shift'), 'shift_busy');
  assert.equal(normalizeDayScheduleType('night_shift'), 'shift_busy');
  assert.equal(normalizeDayScheduleType('flexible_focus'), 'flexible_focus');
  assert.equal(normalizeDayScheduleType('free'), 'free');
  assert.equal(normalizeDayScheduleType('unknown_legacy'), undefined);

  const flexSchedule = buildWorkScheduleForPreset('flexible_focus');
  assert.equal(resolveDayScheduleType('2026-12-28', flexSchedule, 'work'), 'workday');
  assert.equal(resolveDayScheduleType('2026-12-28', flexSchedule), 'flexible_focus');
  assert.equal(
    resolveDayScheduleType('2026-12-28', {
      preset: 'custom',
      weekdayTypes: { '1': 'flexible_focus', '2': 'flexible_focus', '3': 'flexible_focus', '4': 'flexible_focus', '5': 'flexible_focus', '6': 'free', '7': 'free' },
      dateScheduleTypes: { '2026-12-28': 'home_office' as never },
    }),
    'homeoffice'
  );

  const s = buildBudgetTestState('2026-12-27');
  const startIso = '2026-12-28'; // Monday
  const staleWorkdayCalendar = Array.from({ length: 7 }, (_, offset) => {
    const dt = new Date(`${startIso}T12:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + offset);
    const iso = dt.toISOString().slice(0, 10);
    return {
      dateIso: iso,
      dayMode: 'normal' as const,
      dayScheduleType: 'workday' as const,
      skipStorageConsumption: false,
      servings: 1,
      servingsMode: 'cook_fresh_for_n' as const,
      hasShopping: false,
    };
  });

  const plan = generateGuidedMealPlan({
    startDateIso: startIso,
    todayIso: '2026-12-27',
    planDaysCount: 7,
    planBudgetEur: 15,
    slotConfigs: buildMealSlotsForRhythm('late_breakfast'),
    workSchedule: flexSchedule,
    calendarDays: staleWorkdayCalendar,
    inventory: s.inventory,
    offers: s.offers,
    preferences: { ...s.preferences, workSchedule: flexSchedule },
    excludedRules: [],
    cookedComponents: [],
    stapleRules: [],
    ignoreCalendarAwayModes: true,
    ignoreCalendarDisabledSlots: true,
    ignoreCalendarScheduleTypes: true,
  });

  assert.equal(plan.days.length, 7);
  for (let i = 0; i < 5; i += 1) {
    assert.equal(
      plan.days[i]!.scheduleType,
      'flexible_focus',
      `Weekday ${plan.days[i]!.dateIso} must stay flexible_focus instead of stale calendar workday`
    );
  }
  assert.equal(plan.days[5]!.scheduleType, 'free');
  assert.equal(plan.days[6]!.scheduleType, 'free');
});
