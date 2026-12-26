import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMealSlotsForRhythm,
  buildWorkScheduleForPreset,
  setDateAwayOverride,
  setDateServingsOverride,
} from './plannerLogic';
import {
  autoResolveExpiryConflictsOnPlan,
  dedupeExpiryScheduleConflicts,
  findExpiryScheduleConflicts,
  findUnscheduledUrgentPantryItems,
  generateGuidedMealPlan,
  matchesWithSynonyms,
  partitionUnscheduledUrgentPantryItems,
} from './smartPlanner';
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
import type { InventoryItem, MealPlanDay, RecipeCard, WeeklyOffer } from './types';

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

  const conflicts = findExpiryScheduleConflicts(state.inventory, plan.days, today);
  assert.equal(conflicts.length, 0, 'New plan should schedule expiring perishables before expiry');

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


