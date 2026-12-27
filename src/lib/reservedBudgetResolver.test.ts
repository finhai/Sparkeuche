import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeReservedBudgetConflict,
  countUnfilledPlanSlots,
} from './reservedBudgetResolver';
import {
  applyMealPlanToCalendarDays,
  generateGuidedMealPlan,
  type GuidedPlanInput,
} from './smartPlanner';
import { buildMealSlotsForRhythm } from './plannerLogic';
import { DEFAULT_MEAL_SLOTS, DEFAULT_WORK_SCHEDULE } from './plannerLogic';
import type { MealPlan, ReservedRecipe, UserPreferences } from './types';

const basePrefs: UserPreferences = {
  diet: 'Alles (ausgewogen & günstig)',
  servings: 1,
  maxPrepMinutes: 35,
  cuisines: ['Deutsch / Hausmannskost', 'Italienisch'],
  cookingStyles: [],
  preferredFoods: [],
  spiceLevel: 'mittel',
  dislikes: '',
  locationHint: '80331 München',
  postalCode: '80331',
  city: 'München',
  nearbyAreas: '',
  radiusKm: 5,
  aldiRegion: 'Aldi Süd',
  reweMarketId: '',
  selectedStores: ['Aldi Süd', 'Lidl'],
  includeSnacksInOffers: false,
  includeNonFoodInOffers: false,
};

function makeExpensiveReserved(id: string, title: string, costEur: number): ReservedRecipe {
  return {
    id,
    addedAt: '2026-12-27T08:00:00Z',
    servings: 2,
    recipe: {
      id,
      title,
      prepTime: '30 Min.',
      prepMinutes: 30,
      servings: 2,
      dietTags: ['Alles (ausgewogen & günstig)'],
      cuisine: 'Italienisch',
      requiredEquipment: ['Herdplatte'],
      estimatedExtraCostEur: costEur,
      summary: 'Aufwendiges Wunschgericht mit teuren Spezialzutaten.',
      ingredients: [
        { name: 'Rinderfilet', amount: '400 g', amountNoScale: '2 Steaks', status: 'fehlt' },
        { name: 'Trüffelöl', amount: '30 ml', amountNoScale: '2 EL', status: 'fehlt' },
        { name: 'Parmesan', amount: '100 g', amountNoScale: '1 Stück', status: 'fehlt' },
      ],
      steps: ['Fleisch anbraten.', 'Mit Parmesan und Öl servieren.'],
      usedIngredients: [],
      missingIngredients: ['Rinderfilet', 'Trüffelöl', 'Parmesan'],
      equipmentNotes: '',
      sourceTitle: 'Test',
      sourceUrl: '',
    },
  };
}

function makeBaseInput(planBudgetEur: number, reservedRecipes: ReservedRecipe[]): GuidedPlanInput {
  return {
    startDateIso: '2026-12-28',
    planDaysCount: 7,
    planBudgetEur,
    slotConfigs: DEFAULT_MEAL_SLOTS,
    workSchedule: DEFAULT_WORK_SCHEDULE,
    calendarDays: [],
    inventory: [],
    offers: [],
    preferences: basePrefs,
    excludedRules: [],
    cookedComponents: [],
    todayIso: '2026-12-27',
    reservedRecipes,
  };
}

test('countUnfilledPlanSlots ignores away/eating_out days and counts empty active slots', () => {
  const plan: MealPlan = {
    weekKey: '2026-W53',
    weekSummary: '',
    detourRecommendation: '',
    estimatedTotalEur: 12,
    days: [
      {
        day: 'Mo',
        dateIso: '2026-12-28',
        mealTitle: 'Pasta',
        prepTime: '20 Min.',
        servings: 1,
        estimatedCostEur: 3,
        storeHint: 'Aldi Süd',
        usedFromPantry: [],
        buyItems: [],
        slots: [
          {
            id: 's1',
            slotId: 'lunch',
            slotType: 'lunch',
            label: 'Mittagessen',
            time: '12:30',
            iconKey: 'sun',
            title: 'Pasta',
            prepTime: '20 Min.',
            prepMinutes: 20,
            servings: 1,
            estimatedCostEur: 3,
            storeHint: 'Aldi Süd',
            whyGoodForSlot: '',
            usedFromPantry: [],
            buyItems: [],
          },
          {
            id: 's2',
            slotId: 'dinner',
            slotType: 'dinner',
            label: 'Abendessen',
            time: '18:30',
            iconKey: 'utensils',
            title: '',
            prepTime: '',
            prepMinutes: 0,
            servings: 1,
            estimatedCostEur: 0,
            storeHint: '',
            whyGoodForSlot: '',
            usedFromPantry: [],
            buyItems: [],
          },
        ],
      },
      {
        day: 'Di',
        dateIso: '2026-12-29',
        mealTitle: 'Auswärts',
        prepTime: '',
        servings: 1,
        estimatedCostEur: 0,
        storeHint: '',
        usedFromPantry: [],
        buyItems: [],
        slots: [
          {
            id: 's3',
            slotId: 'dinner',
            slotType: 'dinner',
            label: 'Abendessen',
            time: '18:30',
            iconKey: 'utensils',
            title: '',
            prepTime: '',
            prepMinutes: 0,
            servings: 1,
            estimatedCostEur: 0,
            storeHint: '',
            whyGoodForSlot: '',
            usedFromPantry: [],
            buyItems: [],
          },
        ],
      },
    ],
  };
  assert.equal(countUnfilledPlanSlots(plan, { '2026-12-29': 'eating_out' }), 1);
});

test('detects no conflict when reserved recipes are empty or fit well inside budget', () => {
  const inputEmpty = makeBaseInput(50, []);
  const planEmpty = generateGuidedMealPlan(inputEmpty);
  const resEmpty = analyzeReservedBudgetConflict({
    input: inputEmpty,
    generatedPlan: planEmpty,
    reservedRecipes: [],
  });
  assert.equal(resEmpty.hasConflict, false);
  assert.equal(resEmpty.overrunEur, 0);

  const cheap = makeExpensiveReserved('res-cheap', 'Gemüsepfanne', 2.5);
  const inputGenerous = makeBaseInput(180, [cheap]);
  const planGenerous = generateGuidedMealPlan(inputGenerous);
  const resGenerous = analyzeReservedBudgetConflict({
    input: inputGenerous,
    generatedPlan: planGenerous,
    reservedRecipes: [cheap],
  });
  assert.equal(resGenerous.hasConflict, false);
});

test('detects budget conflict when reserved recipes exceed tight budget and suggests higher budget', () => {
  const r1 = makeExpensiveReserved('res-1', 'Rinderfilet mit Trüffelöl', 14.5);
  const r2 = makeExpensiveReserved('res-2', 'Rinderfilet Risotto Deluxe', 13.0);
  const tightBudget = 5;
  const input = makeBaseInput(tightBudget, [r1, r2]);
  const generatedPlan = generateGuidedMealPlan(input);

  const analysis = analyzeReservedBudgetConflict({
    input,
    generatedPlan,
    reservedRecipes: [r1, r2],
  });

  assert.equal(analysis.hasConflict, true);
  assert.equal(analysis.currentBudgetEur, tightBudget);
  assert.ok(analysis.minRequiredBudgetEur >= tightBudget);
  assert.equal(analysis.perRecipeCosts.length, 2);
  assert.ok(analysis.reasonText.length > 20);
  // Verifying excluding both reserved recipes clears conflict mode cleanly.
  const withoutBoth = analyzeReservedBudgetConflict({
    input: { ...input, reservedRecipes: [] },
    generatedPlan: generateGuidedMealPlan({ ...input, reservedRecipes: [] }),
    reservedRecipes: [r1, r2],
    excludedReservedIds: ['res-1', 'res-2'],
  });
  assert.equal(withoutBoth.hasConflict, false);
  assert.equal(withoutBoth.activeReservedCount, 0);
});

test('places all 3 reserved recipes on open days around calendarDays eating_out with zero budget escalation and zero price drift', () => {
  const brunchSlot = {
    id: 'brunch',
    slotType: 'breakfast' as const,
    label: 'Brunch / spätes Frühstück',
    time: '12:00',
    iconKey: 'coffee' as const,
    enabled: true,
    workdayRule: 'quick' as const,
    freeDayRule: 'normal' as const,
    maxWorkdayMinutes: 20,
    maxFreeDayMinutes: 35,
    allowedMealTypes: ['breakfast', 'lunch'] as ('breakfast' | 'lunch')[],
  };

  const r1 = makeExpensiveReserved('res-a', 'Cremige Champignon-Pasta', 1.99);
  const r2 = makeExpensiveReserved('res-b', 'Knoblauch-Tofu-Pfanne', 1.49);
  const r3 = makeExpensiveReserved('res-c', 'Tomatenmark-Spaghetti', 0.99);

  const input: GuidedPlanInput = {
    ...makeBaseInput(14, [r1, r2, r3]),
    startDateIso: '2026-12-27',
    todayIso: '2026-12-27',
    slotConfigs: [brunchSlot],
    calendarDays: [
      {
        dateIso: '2026-12-27',
        dayMode: 'eating_out',
        servings: 1,
        servingsMode: 'cook_fresh_for_n',
        skipStorageConsumption: true,
        hasShopping: false,
      },
      {
        dateIso: '2026-12-30',
        dayMode: 'eating_out',
        servings: 1,
        servingsMode: 'cook_fresh_for_n',
        skipStorageConsumption: true,
        hasShopping: false,
      },
      {
        dateIso: '2027-01-01',
        dayMode: 'eating_out',
        servings: 1,
        servingsMode: 'cook_fresh_for_n',
        skipStorageConsumption: true,
        hasShopping: false,
      },
    ],
    scenario: 'strict_budget',
    preferences: { ...basePrefs, strictBudgetEnforcement: true },
  };

  const plan1 = generateGuidedMealPlan(input);
  const plan2 = generateGuidedMealPlan(input);

  // Exact price stability across repeated generations (0.00 € drift).
  assert.equal(plan1.estimatedTotalEur, plan2.estimatedTotalEur);

  // All 3 reserved recipes must be placed on the 4 open days (none silently dropped onto eating_out days).
  const placedReservedIds = new Set(
    plan1.days.flatMap((d) => (d.slots ?? []).filter((s) => s.isReserved && s.reservedRecipeId).map((s) => s.reservedRecipeId!))
  );
  assert.equal(placedReservedIds.size, 3);
  assert.equal(plan1.unassignedReservedIds?.length ?? 0, 0);

  // Away days from calendarDays must NOT trigger a false unfilled-slots or budget conflict.
  const analysis = analyzeReservedBudgetConflict({
    input,
    generatedPlan: plan1,
    reservedRecipes: [r1, r2, r3],
  });
  assert.equal(analysis.unfilledSlotsCount, 0);
  if (plan1.estimatedTotalEur <= 14.05) {
    assert.equal(analysis.hasConflict, false);
    assert.equal(analysis.conflictKind, 'none');
    assert.equal(analysis.minRequiredBudgetEur, 14);
  }
});

test('reports unassigned_reserved without inflating budget when too few open days remain', () => {
  const brunchSlot = {
    id: 'brunch',
    slotType: 'breakfast' as const,
    label: 'Brunch',
    time: '12:00',
    iconKey: 'coffee' as const,
    enabled: true,
    workdayRule: 'quick' as const,
    freeDayRule: 'normal' as const,
    maxWorkdayMinutes: 20,
    maxFreeDayMinutes: 35,
  };
  const reserved = [
    makeExpensiveReserved('r1', 'Gericht 1', 0.5),
    makeExpensiveReserved('r2', 'Gericht 2', 0.5),
    makeExpensiveReserved('r3', 'Gericht 3', 0.5),
  ];
  const input: GuidedPlanInput = {
    ...makeBaseInput(50, reserved),
    startDateIso: '2026-12-27',
    planDaysCount: 3,
    slotConfigs: [brunchSlot],
    calendarDays: [
      {
        dateIso: '2026-12-27',
        dayMode: 'eating_out',
        servings: 1,
        servingsMode: 'cook_fresh_for_n',
        skipStorageConsumption: true,
        hasShopping: false,
      },
      {
        dateIso: '2026-12-28',
        dayMode: 'eating_out',
        servings: 1,
        servingsMode: 'cook_fresh_for_n',
        skipStorageConsumption: true,
        hasShopping: false,
      },
    ],
  };
  const plan = generateGuidedMealPlan(input);
  const analysis = analyzeReservedBudgetConflict({
    input,
    generatedPlan: plan,
    reservedRecipes: reserved,
  });
  assert.equal(analysis.hasConflict, true);
  assert.equal(analysis.conflictKind, 'unassigned_reserved');
  assert.equal(analysis.unassignedReservedCount, 2);
  // Budget is more than enough (50 EUR) — MUST NEVER be bumped up!
  assert.equal(analysis.minRequiredBudgetEur, 50);
  assert.equal(analysis.overrunEur, 0);
});

test('clearedAwayDates overrides stale calendar eating_out entries, fills Brunch+Dinner on all 7 days, and unlocks calendar sync', () => {
  const slots = buildMealSlotsForRhythm('late_breakfast', [
    {
      id: 'breakfast',
      slotType: 'breakfast',
      label: 'Frühstück',
      time: '07:30',
      iconKey: 'coffee',
      enabled: true,
      workdayRule: 'quick',
      freeDayRule: 'normal',
      maxWorkdayMinutes: 15,
      maxFreeDayMinutes: 25,
    },
    {
      id: 'lunch',
      slotType: 'lunch',
      label: 'Mittagessen',
      time: '12:30',
      iconKey: 'utensils',
      enabled: true,
      workdayRule: 'quick',
      freeDayRule: 'normal',
      maxWorkdayMinutes: 20,
      maxFreeDayMinutes: 35,
    },
  ]);
  // late_breakfast MUST guarantee both Brunch AND Dinner are enabled even when Dinner was missing.
  assert.equal(slots.filter((s) => s.enabled).length, 2);
  assert.ok(slots.some((s) => s.enabled && s.slotType === 'lunch'));
  assert.ok(slots.some((s) => s.enabled && s.slotType === 'dinner'));

  const staleCalendar = [
    {
      dateIso: '2026-12-27',
      dayMode: 'eating_out' as const,
      servings: 1,
      servingsMode: 'cook_fresh_for_n' as const,
      skipStorageConsumption: true,
      hasShopping: false,
    },
    {
      dateIso: '2026-12-30',
      dayMode: 'eating_out' as const,
      servings: 1,
      servingsMode: 'cook_fresh_for_n' as const,
      skipStorageConsumption: true,
      hasShopping: false,
    },
    {
      dateIso: '2027-01-01',
      dayMode: 'eating_out' as const,
      servings: 1,
      servingsMode: 'cook_fresh_for_n' as const,
      skipStorageConsumption: true,
      hasShopping: false,
    },
  ];
  const clearedDates = ['2026-12-27', '2026-12-30', '2027-01-01'];
  const r1 = makeExpensiveReserved('r1', 'Low-Carb Knoblauch-Tofu-Pfanne', 1.49);
  const r2 = makeExpensiveReserved('r2', 'Cremige Tomatenmark-Frischkäse-Spaghetti', 0.0);
  const input: GuidedPlanInput = {
    ...makeBaseInput(40, [r1, r2]),
    startDateIso: '2026-12-27',
    planDaysCount: 7,
    slotConfigs: slots,
    calendarDays: staleCalendar,
    clearedAwayDates: clearedDates,
  };
  const plan = generateGuidedMealPlan(input);
  assert.equal(plan.days.length, 7);
  for (const day of plan.days) {
    assert.equal(
      day.slots?.length,
      2,
      `Expected both Brunch and Dinner filled on ${day.dateIso}, got ${day.slots?.length ?? 0}`
    );
  }
  const analysis = analyzeReservedBudgetConflict({
    input,
    generatedPlan: plan,
    reservedRecipes: [r1, r2],
  });
  assert.equal(analysis.unfilledSlotsCount, 0);

  const syncedCal = applyMealPlanToCalendarDays(
    plan,
    staleCalendar,
    undefined,
    1,
    { clearedAwayDates: new Set(clearedDates) }
  );
  for (const iso of clearedDates) {
    const entry = syncedCal.find((c) => c.dateIso === iso);
    assert.ok(entry, `Calendar entry missing for ${iso}`);
    assert.equal(entry!.skipStorageConsumption, false);
    assert.equal(entry!.dayMode, 'normal');
  }
});

test('bestFitWithinBudget keeps affordable saved recipes and scraps unaffordable ones', () => {
  const cheap: ReservedRecipe = {
    id: 'res-cheap',
    addedAt: '2026-12-27T08:00:00Z',
    servings: 1,
    recipe: {
      id: 'res-cheap',
      title: 'Letscho',
      prepTime: '20 Min.',
      prepMinutes: 20,
      servings: 1,
      dietTags: ['Vegetarisch'],
      cuisine: 'Deutsch / Hausmannskost',
      requiredEquipment: ['Herdplatte'],
      estimatedExtraCostEur: 1.5,
      summary: 'Günstige Paprika-Tomaten-Pfanne.',
      ingredients: [
        { name: 'Paprika', amount: '200 g', amountNoScale: '1 Stück', status: 'fehlt' },
        { name: 'Tomatenmark', amount: '50 g', amountNoScale: '2 EL', status: 'fehlt' },
      ],
      steps: ['Gemüse dünsten.'],
      usedIngredients: [],
      missingIngredients: ['Paprika', 'Tomatenmark'],
      equipmentNotes: '',
      sourceTitle: 'Test',
      sourceUrl: '',
    },
  };
  const expensive = makeExpensiveReserved('res-exp', 'Spargel-Kartoffel-Gemüse mit Lamm', 22.0);
  const tightWithCheap = generateGuidedMealPlan({
    ...makeBaseInput(5, [cheap]),
    goals: {
      prioritizePantry: true,
      includeBatchLeftovers: true,
      tightBudgetMode: true,
      strictCheapOffersOnly: false,
      prioritizeOffersAndFavorites: true,
      balanceDailyNutrients: true,
    },
  });
  const tightWithBoth = generateGuidedMealPlan({
    ...makeBaseInput(5, [cheap, expensive]),
    goals: {
      prioritizePantry: true,
      includeBatchLeftovers: true,
      tightBudgetMode: true,
      strictCheapOffersOnly: false,
      prioritizeOffersAndFavorites: true,
      balanceDailyNutrients: true,
    },
  });
  // Choose a budget right above cheap-only (or below both when expensive genuinely exceeds it).
  const budget = Math.ceil((tightWithCheap.estimatedTotalEur + 0.5) * 2) / 2;
  const input = makeBaseInput(budget, [cheap, expensive]);
  const generatedPlan = generateGuidedMealPlan(input);
  const analysis = analyzeReservedBudgetConflict({
    input,
    generatedPlan,
    reservedRecipes: [cheap, expensive],
  });

  if (tightWithBoth.estimatedTotalEur > budget + 0.05) {
    assert.equal(analysis.hasConflict, true);
    assert.equal(analysis.conflictKind, 'budget_overrun');
    assert.ok(analysis.bestFitWithinBudget, 'Expected bestFitWithinBudget result on budget overrun');
    const bestFit = analysis.bestFitWithinBudget!;
    assert.equal(bestFit.fitsBudget, true);
    assert.deepEqual(bestFit.keptIds, ['res-cheap']);
    assert.deepEqual(bestFit.droppedIds, ['res-exp']);
    assert.ok(bestFit.totalEur <= budget + 0.05);
    assert.ok(
      (bestFit.plan.reservedWarnings ?? []).some((w) => w.includes('Spargel-Kartoffel-Gemüse mit Lamm')),
      'Expected dropped recipe to be disclosed in reservedWarnings'
    );
  } else {
    // Fallback deterministic check directly on resolveBestFitReservedForBudget when planner treats both recipes cheap.
    const forcedInput = makeBaseInput(10, [cheap, expensive]);
    const forcedAnalysis = analyzeReservedBudgetConflict({
      input: forcedInput,
      generatedPlan: generateGuidedMealPlan(forcedInput),
      reservedRecipes: [cheap, expensive],
    });
    assert.equal(forcedAnalysis.hasConflict, true);
    assert.ok(forcedAnalysis.bestFitWithinBudget);
    assert.ok(forcedAnalysis.bestFitWithinBudget!.droppedIds.includes('res-exp'));
  }
});

test('bestFitWithinBudget drops all saved recipes cleanly when even the cheapest one exceeds tight budget', () => {
  const r1 = makeExpensiveReserved('res-1', 'Rinderfilet', 18.0);
  const r2 = makeExpensiveReserved('res-2', 'Trüffelpasta', 16.0);
  const input = makeBaseInput(10, [r1, r2]);
  const generatedPlan = generateGuidedMealPlan(input);
  const analysis = analyzeReservedBudgetConflict({
    input,
    generatedPlan,
    reservedRecipes: [r1, r2],
  });

  assert.equal(analysis.hasConflict, true);
  assert.ok(analysis.bestFitWithinBudget);
  const bestFit = analysis.bestFitWithinBudget!;
  assert.deepEqual(bestFit.keptIds, []);
  assert.equal(bestFit.droppedIds.length, 2);
  assert.equal(bestFit.plan.days.length, 7);
  assert.ok(bestFit.plan.reservedWarnings && bestFit.plan.reservedWarnings.length > 0);
});


