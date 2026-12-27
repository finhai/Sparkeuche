import assert from 'node:assert/strict';
import test from 'node:test';

import {
  appendDraftMealPlan,
  computeNextUnplannedDateIso,
  computeShoppingListDiff,
  confirmAllPlanDays,
  createEmptyMealPlan,
  findUncheckedPlanShoppingItems,
  getDayLockState,
  hasActiveConfirmedPlan,
  hasActivePlanStarted,
  partitionPlanCycles,
  resolveDayPlanStatus,
} from './planLifecycle';
import type { MealPlan, MealPlanDay, ShoppingItem } from './types';

function makeDay(
  dateIso: string,
  mealTitle: string,
  extra?: Partial<MealPlanDay>
): MealPlanDay {
  return {
    day: 'Montag',
    dateIso,
    mealTitle,
    prepTime: '20 Min.',
    servings: 2,
    estimatedCostEur: 3.5,
    storeHint: 'Lidl',
    usedFromPantry: ['Reis'],
    buyItems: [],
    slots: mealTitle
      ? [
          {
            id: `slot-${dateIso}`,
            slotId: 'dinner',
            slotType: 'dinner',
            label: 'Abendessen',
            time: '18:30',
            iconKey: 'moon',
            title: mealTitle,
            prepTime: '20 Min.',
            prepMinutes: 20,
            servings: 2,
            estimatedCostEur: 3.5,
            storeHint: 'Lidl',
            whyGoodForSlot: 'Gut',
            usedFromPantry: ['Reis'],
            buyItems: [],
          },
        ]
      : [],
    ...extra,
  };
}

function makePlan(days: MealPlanDay[], extra?: Partial<MealPlan>): MealPlan {
  return {
    weekKey: days[0]?.dateIso ?? '2026-12-26',
    weekSummary: 'Testplan',
    detourRecommendation: '',
    estimatedTotalEur: days.reduce((s, d) => s + d.estimatedCostEur, 0),
    days,
    plannedShoppingList: [],
    shoppingTrips: [],
    ...extra,
  };
}

test('computeNextUnplannedDateIso picks the day after the last populated planned day and never precedes today', () => {
  const today = '2026-12-26';
  const activePlan = makePlan([
    makeDay('2026-12-25', 'Gestern Pasta', { planStatus: 'active' }),
    makeDay('2026-12-26', 'Heute Bowl', { planStatus: 'active' }),
    makeDay('2026-12-28', 'Übermorgen Curry', { planStatus: 'active' }),
    makeDay('2026-12-29', ''), // empty placeholder should not push start forward
  ]);
  assert.equal(computeNextUnplannedDateIso(activePlan, today), '2026-12-29');

  const expiredPlan = makePlan([makeDay('2026-12-20', 'Altes Gericht')]);
  assert.equal(computeNextUnplannedDateIso(expiredPlan, today), today);
  assert.equal(computeNextUnplannedDateIso(null, today), today);
});

test('getDayLockState enforces graduated soft lock: past read-only, active confirmed soft-locked, draft editable', () => {
  const today = '2026-12-26';
  const plan = makePlan(
    [
      makeDay('2026-12-25', 'Gestern'),
      makeDay('2026-12-26', 'Heute aktiv'),
      makeDay('2026-12-27', 'Morgen aktiv'),
      makeDay('2026-12-28', 'Folgewoche Entwurf', { planStatus: 'draft' }),
    ],
    { reviewStatus: 'confirmed' }
  );

  const lockedState = { unlockActivePlan: false, unlockedPastDates: new Set<string>() };
  assert.deepEqual(getDayLockState(plan.days[0], plan, today, lockedState), { locked: true, reason: 'past' });
  assert.deepEqual(getDayLockState(plan.days[1], plan, today, lockedState), { locked: true, reason: 'active_confirmed' });
  assert.deepEqual(getDayLockState(plan.days[2], plan, today, lockedState), { locked: true, reason: 'active_confirmed' });
  assert.deepEqual(getDayLockState(plan.days[3], plan, today, lockedState), { locked: false, reason: 'none' });

  const unlockedState = { unlockActivePlan: true, unlockedPastDates: new Set(['2026-12-25']) };
  assert.equal(getDayLockState(plan.days[0], plan, today, unlockedState).locked, false);
  assert.equal(getDayLockState(plan.days[1], plan, today, unlockedState).locked, false);
  assert.equal(hasActiveConfirmedPlan(plan), true);
  assert.equal(hasActivePlanStarted(plan, today), true);
});

test('appendDraftMealPlan keeps active confirmed days untouched while appending draft cycle after them', () => {
  const today = '2026-12-26';
  const existing = makePlan(
    [
      makeDay('2026-12-25', 'Gestern Fix'),
      makeDay('2026-12-26', 'Heute Fix'),
      makeDay('2026-12-27', 'Morgen Fix'),
    ],
    {
      reviewStatus: 'confirmed',
      confirmedAt: '2026-12-25',
      planBudgetEur: 20,
      shoppingTrips: [
        {
          id: 'trip-active-1',
          tripIndex: 0,
          dateIso: '2026-12-26',
          dayLabel: 'Sa 26.12.',
          reason: 'Aktiv',
          stores: ['Lidl'],
          itemKeys: ['brokkoli'],
          estimatedEur: 3.5,
          freshCount: 1,
          pantryCount: 0,
          coversFromIso: '2026-12-26',
          coversToIso: '2026-12-27',
        },
      ],
      plannedShoppingList: [
        {
          key: 'brokkoli',
          name: 'Brokkoli',
          store: 'Lidl',
          priceEur: 0.89,
          isOffer: true,
          usedInMeals: ['Heute Fix'],
          plannedBuyDate: '2026-12-26',
          plannedTripId: 'trip-active-1',
        },
      ],
    }
  );
  const appendedDraft = makePlan(
    [
      makeDay('2026-12-28', 'Neu Montag'),
      makeDay('2026-12-29', 'Neu Dienstag'),
    ],
    {
      reviewStatus: 'draft',
      planBudgetEur: 15,
      shoppingTrips: [
        {
          id: 'trip-1',
          tripIndex: 0,
          dateIso: '2026-12-28',
          dayLabel: 'Mo 28.12.',
          reason: 'Entwurf',
          stores: ['Penny'],
          itemKeys: ['tofu'],
          estimatedEur: 2.5,
          freshCount: 1,
          pantryCount: 0,
          coversFromIso: '2026-12-28',
          coversToIso: '2026-12-29',
        },
      ],
      plannedShoppingList: [
        {
          key: 'tofu',
          name: 'Bio Tofu',
          store: 'Penny',
          priceEur: 1.69,
          isOffer: true,
          usedInMeals: ['Neu Montag'],
          plannedBuyDate: '2026-12-28',
          plannedTripId: 'trip-1',
        },
      ],
    }
  );

  const merged = appendDraftMealPlan(existing, appendedDraft, today);
  assert.equal(merged.days.length, 5);
  assert.equal(resolveDayPlanStatus(merged.days[0], merged), 'active');
  assert.equal(resolveDayPlanStatus(merged.days[2], merged), 'active');
  assert.equal(resolveDayPlanStatus(merged.days[3], merged), 'draft');
  assert.equal(resolveDayPlanStatus(merged.days[4], merged), 'draft');

  const part = partitionPlanCycles(merged);
  assert.equal(part.hasMixedCycles, true);
  assert.equal(part.lastActiveDateIso, '2026-12-27');
  assert.equal(part.firstDraftDateIso, '2026-12-28');
  assert.equal(merged.shoppingTrips?.length, 2);
  assert.equal(merged.plannedShoppingList?.length, 2);

  const confirmed = confirmAllPlanDays(merged, today);
  assert.equal(confirmed.reviewStatus, 'confirmed');
  assert.ok(confirmed.days.every((d) => d.planStatus === 'active'));
});

test('computeShoppingListDiff never marks checked-off grocery items for removal', () => {
  const plan = makePlan(
    [makeDay('2026-12-26', 'Heute')],
    {
      plannedShoppingList: [
        {
          key: 'paprika',
          name: 'Paprika rot',
          store: 'Lidl',
          priceEur: 1.49,
          isOffer: false,
          usedInMeals: ['Heute'],
        },
      ],
    }
  );
  const shoppingList: ShoppingItem[] = [
    {
      id: '1',
      item: 'Brokkoli',
      baseItem: 'brokkoli',
      store: 'Lidl',
      category: 'Frisch & Gemüse',
      note: 'Wochenplan · Sa 26.12.',
      checked: true, // already bought!
    },
    {
      id: '2',
      item: 'Zucchini',
      baseItem: 'zucchini',
      store: 'Lidl',
      category: 'Frisch & Gemüse',
      note: 'Wochenplan · Sa 26.12.',
      checked: false,
    },
    {
      id: '3',
      item: 'Kaffeebohnen',
      baseItem: 'kaffeebohnen',
      store: 'Aldi Süd',
      category: 'Getränke',
      note: 'Manuell hinzugefügt',
      checked: false,
    },
  ];
  const diff = computeShoppingListDiff(plan, shoppingList);
  assert.equal(diff.addedCount, 1);
  assert.equal(diff.addedItems[0]?.name, 'Paprika rot');
  assert.equal(diff.removedCount, 1);
  assert.equal(diff.removedItems[0]?.item, 'Zucchini');
  assert.equal(diff.checkedPreservedCount, 1);
});

test('createEmptyMealPlan clears all active/draft plan fields cleanly', () => {
  const empty = createEmptyMealPlan('2026-12-27');
  assert.equal(empty.weekKey, '2026-12-27');
  assert.deepEqual(empty.days, []);
  assert.deepEqual(empty.plannedShoppingList, []);
  assert.deepEqual(empty.shoppingTrips, []);
  assert.equal(empty.estimatedTotalEur, 0);
  assert.equal(empty.reviewStatus, undefined);
  assert.equal(empty.confirmedAt, undefined);
  assert.equal(empty.hasUnappliedShoppingDiff, false);
  assert.equal(hasActiveConfirmedPlan(empty), false);
});

test('findUncheckedPlanShoppingItems only targets open plan-generated entries and keeps bought or manual items', () => {
  const shoppingList: ShoppingItem[] = [
    {
      id: 'bought-plan',
      item: 'Brokkoli',
      baseItem: 'brokkoli',
      store: 'Lidl',
      category: 'Frisch & Gemüse',
      note: 'Wochenplan · Sa 26.12.',
      checked: true,
    },
    {
      id: 'open-plan-1',
      item: 'Zucchini',
      baseItem: 'zucchini',
      store: 'Lidl',
      category: 'Frisch & Gemüse',
      note: 'Wochenplan · So 27.12.',
      checked: false,
    },
    {
      id: 'open-plan-2',
      item: 'Tofu',
      baseItem: 'tofu',
      store: 'Penny',
      category: 'Kühlung (Milch/Fleisch/Tofu)',
      note: 'Mo: Curry',
      checked: false,
    },
    {
      id: 'manual',
      item: 'Kaffeebohnen',
      baseItem: 'kaffeebohnen',
      store: 'Aldi Süd',
      category: 'Getränke',
      note: 'Manuell hinzugefügt',
      checked: false,
    },
  ];
  const removable = findUncheckedPlanShoppingItems(shoppingList);
  assert.deepEqual(
    removable.map((i) => i.id),
    ['open-plan-1', 'open-plan-2']
  );
});

