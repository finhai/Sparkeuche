import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_MEAL_PLAN_HISTORY,
  MAX_MEAL_PLAN_HISTORY,
  jumpMealPlanHistoryToFuture,
  jumpMealPlanHistoryToPast,
  parseMealPlanHistoryFromStorage,
  pushMealPlanHistory,
  redoMealPlanHistory,
  serializeMealPlanHistoryForStorage,
  undoMealPlanHistory,
} from './mealPlanHistory';
import type { MealPlan, PlannedMealSlot } from './types';

function makeSlot(id: string, title: string, servings = 1, slotLabel = 'Abendessen'): PlannedMealSlot {
  return {
    id,
    slotId: 'dinner',
    slotType: 'dinner',
    label: slotLabel,
    time: '18:30',
    iconKey: 'utensils',
    title,
    prepTime: '20 Min.',
    prepMinutes: 20,
    servings,
    estimatedCostEur: 2,
    storeHint: 'Vorrat',
    whyGoodForSlot: 'Gut',
    usedFromPantry: ['Spaghetti'],
    buyItems: [],
  };
}

function makePlan(
  days: Array<{ dateIso: string; day: string; title: string; servings?: number; cost?: number; extraSlot?: PlannedMealSlot }>,
  reviewStatus: 'draft' | 'confirmed' = 'draft'
): MealPlan {
  return {
    weekKey: '2026-W52',
    weekSummary: 'Testwoche',
    detourRecommendation: '',
    estimatedTotalEur: days.reduce((s, d) => s + (d.cost ?? 0), 0),
    usedOfferCount: 0,
    reviewStatus,
    days: days.map((d) => ({
      dateIso: d.dateIso,
      day: d.day,
      mealTitle: d.title,
      prepTime: '20 Min.',
      servings: d.servings ?? 1,
      estimatedCostEur: d.cost ?? 0,
      storeHint: 'Vorrat',
      usedFromPantry: [],
      buyItems: [],
      slots: [makeSlot(`s-${d.dateIso}`, d.title, d.servings ?? 1), ...(d.extraSlot ? [d.extraSlot] : [])],
    })),
  };
}

test('push/undo/redo restores previous day recipes and ignores metadata-only refreshes', () => {
  let history = EMPTY_MEAL_PLAN_HISTORY;
  const p0 = makePlan([
    { dateIso: '2026-12-26', day: 'Samstag', title: 'Goldene Bratkartoffeln', cost: 0 },
    { dateIso: '2026-12-27', day: 'Sonntag', title: 'Rote-Linsen-Dal', cost: 0 },
  ]);

  // Cosmetic/live metadata change (different estimatedTotalEur/whyGoodForSlot only) must NOT push history
  const pMetaOnly: MealPlan = {
    ...p0,
    estimatedTotalEur: 9.99,
    days: p0.days.map((d) => ({
      ...d,
      slots: d.slots?.map((s) => ({ ...s, whyGoodForSlot: 'aktualisiert' })),
    })),
  };
  const ignored = pushMealPlanHistory(history, p0, pMetaOnly);
  assert.equal(ignored.entry, null);
  assert.equal(ignored.history.past.length, 0);

  // Swap single slot on Saturday
  const p1 = makePlan([
    { dateIso: '2026-12-26', day: 'Samstag', title: 'Kräuter-Rührei', cost: 0 },
    { dateIso: '2026-12-27', day: 'Sonntag', title: 'Rote-Linsen-Dal', cost: 0 },
  ]);
  const r1 = pushMealPlanHistory(history, p0, p1);
  assert.ok(r1.entry);
  assert.equal(r1.entry.kind, 'swap');
  assert.ok(r1.entry.label.includes('Sa 26.12.'));
  history = r1.history;

  // Add a quick meal on Saturday
  const p2 = makePlan([
    {
      dateIso: '2026-12-26',
      day: 'Samstag',
      title: 'Kräuter-Rührei',
      extraSlot: makeSlot('quick-1', 'Toast mit Nutella', 1, 'Snack'),
    },
    { dateIso: '2026-12-27', day: 'Sonntag', title: 'Rote-Linsen-Dal' },
  ]);
  const r2 = pushMealPlanHistory(history, p1, p2);
  assert.ok(r2.entry);
  assert.equal(r2.entry.kind, 'add');
  assert.ok(r2.entry.label.includes('Toast mit Nutella'));
  history = r2.history;

  // Change servings on Saturday
  const p3 = makePlan([
    {
      dateIso: '2026-12-26',
      day: 'Samstag',
      title: 'Kräuter-Rührei',
      servings: 4,
      extraSlot: makeSlot('quick-1', 'Toast mit Nutella', 1, 'Snack'),
    },
    { dateIso: '2026-12-27', day: 'Sonntag', title: 'Rote-Linsen-Dal' },
  ]);
  const r3 = pushMealPlanHistory(history, p2, p3);
  assert.ok(r3.entry);
  history = r3.history;
  assert.equal(history.past.length, 3);

  // Undo back 1 step -> servings back to 1
  const u1 = undoMealPlanHistory(history);
  assert.ok(u1);
  assert.equal(u1.nextPlan.days[0]!.servings, 1);
  history = u1.history;

  // Jump straight back to oldest (before p1 -> Goldene Bratkartoffeln)
  const jPast = jumpMealPlanHistoryToPast(history, 0);
  assert.ok(jPast);
  assert.equal(jPast.nextPlan.days[0]!.mealTitle, 'Goldene Bratkartoffeln');
  assert.equal(jPast.history.past.length, 0);
  assert.equal(jPast.history.future.length, 3);
  history = jPast.history;

  // Redo 1 step -> Kräuter-Rührei
  const redo1 = redoMealPlanHistory(history);
  assert.ok(redo1);
  assert.equal(redo1.nextPlan.days[0]!.mealTitle, 'Kräuter-Rührei');
  history = redo1.history;

  // Jump forward to final step -> 4 servings + quick meal
  const jFuture = jumpMealPlanHistoryToFuture(history, 1);
  assert.ok(jFuture);
  assert.equal(jFuture.nextPlan.days[0]!.servings, 4);
  assert.equal(jFuture.nextPlan.days[0]!.slots?.length, 2);
});

test('history serializes cleanly and caps at MAX_MEAL_PLAN_HISTORY', () => {
  let history = EMPTY_MEAL_PLAN_HISTORY;
  let cur = makePlan([{ dateIso: '2026-12-26', day: 'Samstag', title: 'Start' }]);
  for (let i = 1; i <= MAX_MEAL_PLAN_HISTORY + 5; i += 1) {
    const next = makePlan([{ dateIso: '2026-12-26', day: 'Samstag', title: `Gericht ${i}` }]);
    const res = pushMealPlanHistory(history, cur, next);
    history = res.history;
    cur = next;
  }
  assert.equal(history.past.length, MAX_MEAL_PLAN_HISTORY);

  const raw = serializeMealPlanHistoryForStorage(history, 8);
  const parsed = parseMealPlanHistoryFromStorage(raw);
  assert.equal(parsed.past.length, 8);
  assert.equal(parsed.past[parsed.past.length - 1]!.after.days[0]!.mealTitle, `Gericht ${MAX_MEAL_PLAN_HISTORY + 5}`);
});

test('confirming draft plan and generating full week produce clear German labels', () => {
  const empty = makePlan([]);
  const generated = makePlan([
    { dateIso: '2026-12-26', day: 'Samstag', title: 'A', cost: 2 },
    { dateIso: '2026-12-27', day: 'Sonntag', title: 'B', cost: 3 },
    { dateIso: '2026-12-28', day: 'Montag', title: 'C', cost: 4 },
  ]);
  const rGen = pushMealPlanHistory(EMPTY_MEAL_PLAN_HISTORY, empty, generated);
  assert.equal(rGen.entry?.kind, 'generate');
  assert.ok(rGen.entry?.label.includes('3-Tage-Plan'));

  const confirmed = makePlan(
    [
      { dateIso: '2026-12-26', day: 'Samstag', title: 'A', cost: 2 },
      { dateIso: '2026-12-27', day: 'Sonntag', title: 'B', cost: 3 },
      { dateIso: '2026-12-28', day: 'Montag', title: 'C', cost: 4 },
    ],
    'confirmed'
  );
  const rConf = pushMealPlanHistory(rGen.history, generated, confirmed);
  assert.equal(rConf.entry?.kind, 'confirm');
  assert.equal(rConf.entry?.label, 'Wochenplan bestätigt');
});
