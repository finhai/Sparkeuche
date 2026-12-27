import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeReservedBudgetConflict,
  countUnfilledPlanSlots,
} from './reservedBudgetResolver';
import { generateGuidedMealPlan, type GuidedPlanInput } from './smartPlanner';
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
