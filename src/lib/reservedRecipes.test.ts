import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RESERVED_RECIPES_STORAGE_KEY,
  buildReservedSlotAssignments,
  countOffersCoveringDateRange,
  formatReservedDayLabel,
  isIngredientInList,
  loadStoredReservedRecipes,
  parseDislikesList,
  removeReservedRecipe,
  saveStoredReservedRecipes,
  toggleIngredientFoodPreference,
  upsertReservedRecipe,
} from './reservedRecipes';
import { generateGuidedMealPlan } from './smartPlanner';
import { createInitialState } from './seedData';
import type { MealSlotConfig, RecipeCard } from './types';

function makeRecipe(id: string, title: string): RecipeCard {
  return {
    id,
    title,
    prepTime: '20 Min.',
    prepMinutes: 20,
    servings: 2,
    dietTags: [],
    cuisine: 'Italienisch',
    requiredEquipment: [],
    estimatedExtraCostEur: 3,
    summary: '',
    ingredients: [],
    steps: [],
    usedIngredients: [],
    missingIngredients: [],
    equipmentNotes: '',
    sourceTitle: '',
    sourceUrl: '',
  };
}

const SLOTS: MealSlotConfig[] = [
  {
    id: 'lunch',
    slotType: 'lunch',
    label: 'Mittag',
    time: '12:30',
    iconKey: 'utensils',
    enabled: true,
    workdayRule: 'quick',
    freeDayRule: 'normal',
    maxWorkdayMinutes: 20,
    maxFreeDayMinutes: 40,
  },
  {
    id: 'dinner',
    slotType: 'dinner',
    label: 'Abend',
    time: '19:00',
    iconKey: 'moon',
    enabled: true,
    workdayRule: 'normal',
    freeDayRule: 'elaborate',
    maxWorkdayMinutes: 35,
    maxFreeDayMinutes: 60,
  },
];

test('upsertReservedRecipe updates existing entries and removes cleanly', () => {
  const r1 = makeRecipe('r1', 'Pasta Pesto');
  let list = upsertReservedRecipe([], r1, { preferredDateIso: '2026-12-29', servings: 2 });
  assert.equal(list.length, 1);
  assert.equal(list[0].preferredDateIso, '2026-12-29');

  list = upsertReservedRecipe(list, r1, { preferredDateIso: '2026-12-30', servings: 4 });
  assert.equal(list.length, 1);
  assert.equal(list[0].preferredDateIso, '2026-12-30');
  assert.equal(list[0].servings, 4);

  list = removeReservedRecipe(list, 'r1');
  assert.equal(list.length, 0);
});

test('buildReservedSlotAssignments pins preferred dates first and avoids unavailable days', () => {
  const r1 = makeRecipe('r1', 'Freitags-Pasta');
  const r2 = makeRecipe('r2', 'Flexibles Curry');
  const r3 = makeRecipe('r3', 'Samstag-Konflikt');

  let reserved = upsertReservedRecipe([], r1, { preferredDateIso: '2026-12-29' });
  reserved = upsertReservedRecipe(reserved, r2, {});
  reserved = upsertReservedRecipe(reserved, r3, { preferredDateIso: '2026-12-30' });

  const { assignments, unassignedIds, warnings } = buildReservedSlotAssignments({
    reservedRecipes: reserved,
    dateIsos: ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'],
    slotConfigs: SLOTS,
    unavailableDates: new Set(['2026-12-30']),
    closedShopDates: new Set(['2026-12-28']),
  });

  assert.equal(unassignedIds.length, 0);
  const byTitle = Object.fromEntries(assignments.map((a) => [a.recipe.title, a]));
  assert.equal(byTitle['Freitags-Pasta'].dateIso, '2026-12-29');
  assert.equal(byTitle['Freitags-Pasta'].slotId, 'dinner');
  assert.equal(byTitle['Freitags-Pasta'].usedPreferredDate, true);
  assert.notEqual(byTitle['Samstag-Konflikt'].dateIso, '2026-12-30');
  assert.equal(warnings.length, 1);
  // Flexible recipes avoid closed-shop day when open days exist
  assert.notEqual(byTitle['Flexibles Curry'].dateIso, '2026-12-28');
});

test('formatReservedDayLabel formats relative German labels cleanly', () => {
  assert.equal(formatReservedDayLabel(undefined, '2026-12-27'), 'Flexibel (Planer wählt)');
  assert.equal(formatReservedDayLabel('2026-12-27', '2026-12-27'), 'Heute');
  assert.equal(formatReservedDayLabel('2026-12-28', '2026-12-27'), 'Morgen');
  assert.equal(formatReservedDayLabel('2026-12-30', '2026-12-27'), 'Mi 30.12.');
});

test('loadStoredReservedRecipes and saveStoredReservedRecipes persist safely in localStorage', () => {
  const store = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
  };

  try {
    assert.deepEqual(loadStoredReservedRecipes(), []);

    const list = upsertReservedRecipe([], makeRecipe('r1', 'Lasagne'), {
      preferredDateIso: '2026-12-29',
      servings: 3,
      nowIso: '2026-12-27T12:00:00.000Z',
    });
    saveStoredReservedRecipes(list);
    assert.equal(store.has(RESERVED_RECIPES_STORAGE_KEY), true);

    const loaded = loadStoredReservedRecipes();
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].recipe.title, 'Lasagne');
    assert.equal(loaded[0].preferredDateIso, '2026-12-29');
    assert.equal(loaded[0].servings, 3);

    // Malformed JSON and invalid entry shapes are handled safely
    store.set(RESERVED_RECIPES_STORAGE_KEY, '{not-valid-json');
    assert.deepEqual(loadStoredReservedRecipes(), []);

    store.set(
      RESERVED_RECIPES_STORAGE_KEY,
      JSON.stringify([null, { id: 'bad' }, { id: 'ok', recipe: { title: 'Suppe' } }])
    );
    const filtered = loadStoredReservedRecipes();
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].id, 'ok');

    // Empty list clears the storage key
    saveStoredReservedRecipes([]);
    assert.equal(store.has(RESERVED_RECIPES_STORAGE_KEY), false);
    assert.deepEqual(loadStoredReservedRecipes(), []);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('countOffersCoveringDateRange accurately detects empty and non-overlapping offer weeks', () => {
  assert.equal(countOffersCoveringDateRange([], '2026-12-28', 7), 0);
  const offers = [
    { validFrom: '2026-12-21', validUntil: '2026-12-26' },
    { validFrom: '2026-12-28', validUntil: '2027-01-02' },
    { price: 1.99 }, // undated offer counts as generally available
  ];
  assert.equal(countOffersCoveringDateRange(offers, '2026-12-28', 7), 2);
  assert.equal(countOffersCoveringDateRange(offers.slice(0, 1), '2026-12-28', 7), 0);
});

test('toggleIngredientFoodPreference keeps preferredFoods and dislikes mutually exclusive', () => {
  const step1 = toggleIngredientFoodPreference({
    ingredientName: 'Koriander',
    target: 'dislike',
    preferredFoods: ['Knoblauch', 'Koriander'],
    dislikes: 'Oliven',
  });
  assert.equal(step1.action, 'added');
  assert.deepEqual(step1.preferredFoods, ['Knoblauch']);
  assert.deepEqual(parseDislikesList(step1.dislikes), ['Oliven', 'Koriander']);

  const step2 = toggleIngredientFoodPreference({
    ingredientName: 'Koriander',
    target: 'favorite',
    preferredFoods: step1.preferredFoods,
    dislikes: step1.dislikes,
  });
  assert.equal(step2.action, 'added');
  assert.equal(isIngredientInList(step2.preferredFoods, 'Koriander'), true);
  assert.deepEqual(parseDislikesList(step2.dislikes), ['Oliven']);

  const step3 = toggleIngredientFoodPreference({
    ingredientName: 'Koriander',
    target: 'favorite',
    preferredFoods: step2.preferredFoods,
    dislikes: step2.dislikes,
  });
  assert.equal(step3.action, 'removed');
  assert.equal(isIngredientInList(step3.preferredFoods, 'Koriander'), false);
});

test('generateGuidedMealPlan hard-locks all reserved recipes even under tight budget optimization', () => {
  const r1 = {
    ...makeRecipe('res-special-1', 'Saffran-Risotto Wunsch'),
    estimatedExtraCostEur: 14,
    ingredients: [
      { name: 'Risottoreis', amount: '250 g', amountNoScale: '250 g', status: 'fehlt' as const },
      { name: 'Safran', amount: '1 Prise', amountNoScale: '1 Prise', status: 'fehlt' as const },
    ],
  };
  const r2 = {
    ...makeRecipe('res-special-2', 'Trüffel-Pasta Wunsch'),
    estimatedExtraCostEur: 12,
    ingredients: [
      { name: 'Tagliatelle', amount: '250 g', amountNoScale: '250 g', status: 'fehlt' as const },
      { name: 'Trüffelöl', amount: '2 EL', amountNoScale: '2 EL', status: 'fehlt' as const },
    ],
  };
  let reserved = upsertReservedRecipe([], r1, { preferredDateIso: '2026-12-28' });
  reserved = upsertReservedRecipe(reserved, r2, { preferredDateIso: '2026-12-29' });

  const baseState = createInitialState();
  const plan = generateGuidedMealPlan({
    startDateIso: '2026-12-28',
    planDaysCount: 5,
    planBudgetEur: 5, // deliberately ultra-tight budget to stress optimizer
    slotConfigs: SLOTS,
    workSchedule: baseState.preferences.workSchedule,
    calendarDays: [],
    inventory: [],
    offers: [],
    preferences: { ...baseState.preferences, strictBudgetEnforcement: true },
    excludedRules: [],
    cookedComponents: [],
    stapleRules: [],
    equipment: {},
    todayIso: '2026-12-27',
    reservedRecipes: reserved,
  });

  const allSlots = plan.days.flatMap((d) => d.slots ?? []);
  const titles = new Set(allSlots.map((s) => s.title));
  assert.equal(titles.has('Saffran-Risotto Wunsch'), true);
  assert.equal(titles.has('Trüffel-Pasta Wunsch'), true);
  assert.equal(allSlots.filter((s) => s.isReserved).length, 2);
  assert.equal(plan.offersMatchedWindowCount, 0);
  assert.equal(plan.reservedRecipesSnapshot?.length, 2);
});
