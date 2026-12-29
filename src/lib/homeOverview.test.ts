import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysIsoUtc,
  buildTodayAlerts,
  computeTodayMealsTimeline,
  computeTomorrowPreview,
} from './homeOverview';
import type { MealPlan, PlannedMealSlot, PlannedRecipe } from './types';

function makeSlot(overrides: Partial<PlannedMealSlot>): PlannedMealSlot {
  return {
    id: overrides.id ?? 's1',
    slotId: overrides.slotId ?? 'dinner',
    slotType: overrides.slotType ?? 'dinner',
    label: overrides.label ?? 'Abendessen',
    time: overrides.time ?? '18:30',
    iconKey: overrides.iconKey ?? 'utensils',
    title: overrides.title ?? 'Rote-Linsen-Curry',
    prepTime: overrides.prepTime ?? '25 Min.',
    prepMinutes: overrides.prepMinutes ?? 25,
    servings: overrides.servings ?? 2,
    estimatedCostEur: overrides.estimatedCostEur ?? 1.5,
    storeHint: overrides.storeHint ?? 'Aldi Süd',
    whyGoodForSlot: '',
    usedFromPantry: [],
    buyItems: [],
    ...overrides,
  };
}

test('computeTodayMealsTimeline sorts slots chronologically, deduplicates titles, and computes missing items', () => {
  const plan = {
    reviewStatus: 'confirmed',
    days: [
      {
        dateIso: '2026-12-28',
        slots: [
          makeSlot({
            id: 'd1',
            label: 'Abendessen',
            time: '18:30',
            title: 'Rote-Linsen-Curry',
            ingredientDetails: [
              { name: 'Rote Linsen', amount: '200 g', status: 'vorrat', necessary: true },
              { name: 'Kokosmilch', amount: '400 ml', status: 'fehlt', necessary: true },
              { name: 'Koriander', amount: '1 Bund', status: 'optional', necessary: false },
            ],
          }),
          makeSlot({
            id: 'b1',
            slotType: 'breakfast',
            label: 'Frühstück',
            time: '08:00',
            title: 'Porridge mit Banane',
            ingredientDetails: [
              { name: 'Haferflocken', amount: '60 g', status: 'vorrat', necessary: true },
              { name: 'Banane', amount: '1 Stk.', status: 'vorrat', necessary: true },
            ],
          }),
        ],
      },
    ],
  } as unknown as MealPlan;

  const activePlanned = {
    id: 'p1',
    cookDate: '2026-12-28',
    priority: 'hoch',
    recipe: { id: 'r1', title: 'Rote-Linsen-Curry', prepTime: '25 Min.' },
  } as unknown as PlannedRecipe;

  const timeline = computeTodayMealsTimeline({
    todayIso: '2026-12-28',
    mealPlan: plan,
    plannedRecipes: [activePlanned],
    activePlanned,
    todayCalendar: null,
    todayComponent: null,
  });

  // Deduplicated: only 2 entries, sorted breakfast before dinner
  assert.equal(timeline.length, 2);
  assert.equal(timeline[0].title, 'Porridge mit Banane');
  assert.equal(timeline[0].ingredientStatus, 'all_ready');
  assert.equal(timeline[0].readyCount, 2);
  assert.equal(timeline[0].necessaryCount, 2);

  assert.equal(timeline[1].title, 'Rote-Linsen-Curry');
  assert.equal(timeline[1].ingredientStatus, 'missing');
  assert.equal(timeline[1].readyCount, 1);
  assert.equal(timeline[1].necessaryCount, 2);
  assert.deepEqual(timeline[1].missingItems, [
    { name: 'Kokosmilch', amount: '400 ml', storeHint: 'Aldi Süd' },
  ]);
});

test('buildTodayAlerts stays completely empty when nothing needs attention', () => {
  const alerts = buildTodayAlerts({
    todayIso: '2026-12-28',
    inbox: [],
    nextThaw: null,
    mealPlan: { reviewStatus: 'confirmed', shoppingTrips: [] } as unknown as MealPlan,
    todayCalendar: null,
    hasMealsToday: true,
  });
  assert.deepEqual(alerts, []);
});

test('buildTodayAlerts surfaces inbox, thaw, shopping today, and draft notice in calm priority order', () => {
  const alerts = buildTodayAlerts({
    todayIso: '2026-12-28',
    inbox: [{ id: 'scan-1' } as never],
    nextThaw: {
      thawOnIso: '2026-12-28',
      component: { id: 'c1', name: 'Bolognese-Basis' },
    } as never,
    mealPlan: {
      reviewStatus: 'draft',
      shoppingTrips: [
        { dateIso: '2026-12-28', stores: ['Aldi Süd'], itemKeys: ['a', 'b'], freshCount: 1, estimatedEur: 5.5 },
      ],
    } as unknown as MealPlan,
    todayCalendar: null,
    hasMealsToday: true,
    formatAmount: (eur) => `${eur.toFixed(2).replace('.', ',')} €`,
  });

  assert.deepEqual(
    alerts.map((a) => a.id),
    ['inbox', 'thaw', 'shopping_today', 'draft_plan']
  );
  assert.match(alerts[2].detail, /5,50 €/);
});

test('computeTomorrowPreview returns next UTC day meals and thaw/shopping notes', () => {
  assert.equal(addDaysIsoUtc('2026-12-31', 1), '2027-01-01');
  const preview = computeTomorrowPreview({
    todayIso: '2026-12-28',
    mealPlan: {
      days: [
        {
          dateIso: '2026-12-29',
          slots: [makeSlot({ time: '19:00', label: 'Abendessen', title: 'Shakshuka' })],
        },
      ],
      shoppingTrips: [
        { dateIso: '2026-12-29', stores: ['Rewe'], itemKeys: ['a', 'b', 'c'], freshCount: 2, estimatedEur: 9 },
      ],
    } as unknown as MealPlan,
    thawReminders: [
      { thawOnIso: '2026-12-29', component: { id: 'c2', name: 'Kichererbsen-Eintopf' } } as never,
    ],
  });

  assert.equal(preview.dateIso, '2026-12-29');
  assert.equal(preview.meals[0].title, 'Shakshuka');
  assert.match(preview.thawNote ?? '', /Kichererbsen-Eintopf/);
  assert.match(preview.shoppingTripNote ?? '', /3 Art\. \(Rewe\)/);
});

test('computeTodayMealsTimeline treats alreadyInWeekShopping as missing and evaluates standalone planned readiness', () => {
  const plan = {
    reviewStatus: 'confirmed',
    days: [
      {
        dateIso: '2026-12-28',
        slots: [
          makeSlot({
            id: 'd-shop',
            label: 'Abendessen',
            time: '18:30',
            title: 'Gemüsepfanne',
            ingredientDetails: [
              { name: 'Zwiebel', amount: '1 Stk.', status: 'vorrat', necessary: true },
              {
                name: 'Paprika',
                amount: '2 Stk.',
                status: 'vorrat',
                necessary: true,
                alreadyInWeekShopping: true,
              },
            ],
          }),
        ],
      },
    ],
  } as unknown as MealPlan;

  const spontaneous = {
    id: 'p-spont',
    cookDate: '2026-12-28',
    priority: 'normal',
    recipe: {
      id: 'r-spont',
      title: 'Cremige Tomatenmark-Spaghetti',
      prepTime: '18 Min.',
      servings: 2,
      ingredients: [
        { name: 'Spaghetti', amount: '200 g', status: 'vorrat' },
        { name: 'Frischkäse', amount: '100 g', status: 'fehlt' },
      ],
    },
  } as unknown as PlannedRecipe;

  const timeline = computeTodayMealsTimeline({
    todayIso: '2026-12-28',
    mealPlan: plan,
    plannedRecipes: [spontaneous],
    activePlanned: spontaneous,
    todayCalendar: null,
    todayComponent: null,
  });

  assert.equal(timeline.length, 2);
  const slotEntry = timeline.find((e) => e.kind === 'slot');
  assert.ok(slotEntry);
  assert.equal(slotEntry.ingredientStatus, 'missing');
  assert.equal(slotEntry.readyCount, 1);
  assert.equal(slotEntry.necessaryCount, 2);
  assert.equal(slotEntry.missingItems[0].name, 'Paprika');

  const plannedEntry = timeline.find((e) => e.kind === 'planned');
  assert.ok(plannedEntry);
  assert.equal(plannedEntry.label, 'Spontan vorgemerkt');
  assert.equal(plannedEntry.servings, 2);
  assert.equal(plannedEntry.ingredientStatus, 'missing');
  assert.equal(plannedEntry.readyCount, 1);
  assert.equal(plannedEntry.necessaryCount, 2);
  assert.equal(plannedEntry.missingItems[0].name, 'Frischkäse');
});

