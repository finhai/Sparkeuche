import assert from 'node:assert/strict';
import test from 'node:test';
import {
  auditMealPlanVariety,
  generateGuidedMealPlan,
  replanSingleDay,
} from './smartPlanner';
import { createInitialState, REFERENCE_TODAY_ISO } from './seedData';
import type { MealPlan, MealPlanDay, PlannedMealSlot } from './types';

const TODAY = REFERENCE_TODAY_ISO;

function makeSlot(id: string, slotType: PlannedMealSlot['slotType'], title: string, extra: Partial<PlannedMealSlot> = {}): PlannedMealSlot {
  return {
    id,
    slotId: slotType,
    slotType,
    label: slotType,
    time: '12:00',
    iconKey: slotType === 'breakfast' ? 'coffee' : slotType === 'dinner' ? 'moon' : 'utensils',
    title,
    prepTime: '20 Min.',
    prepMinutes: 20,
    servings: 2,
    estimatedCostEur: 3,
    storeHint: 'Vorrat',
    whyGoodForSlot: '',
    usedFromPantry: [],
    buyItems: [],
    steps: [],
    ...extra,
  };
}

function makeDay(dateIso: string, slots: PlannedMealSlot[]): MealPlanDay {
  return {
    day: 'Mo',
    dateIso,
    mealTitle: slots.find((s) => s.slotType === 'dinner')?.title ?? slots[0]?.title ?? '',
    prepTime: '20 Min.',
    servings: 2,
    estimatedCostEur: 3,
    storeHint: 'Vorrat',
    usedFromPantry: [],
    buyItems: [],
    note: '',
    slots,
  };
}

test('auditMealPlanVariety detects duplicates and consecutive repeats while ignoring Batch-Rest slots', () => {
  const plan: MealPlan = {
    days: [
      makeDay('2026-12-14', [
        makeSlot('s1', 'breakfast', 'Hafer-Porridge mit Apfel'),
        makeSlot('s2', 'dinner', 'Spaghetti mit Tomatensauce'),
      ]),
      makeDay('2026-12-15', [
        makeSlot('s3', 'breakfast', 'Hafer-Porridge mit Apfel'),
        makeSlot('s4', 'lunch', 'Spaghetti mit Tomatensauce (Batch-Rest)', { isBatchLeftover: true, storeHint: 'Vorrat (Batch-Rest)' }),
        makeSlot('s5', 'dinner', 'Penne Pesto Parmesan'),
      ]),
      makeDay('2026-12-16', [
        makeSlot('s6', 'breakfast', 'Hafer-Porridge mit Apfel'),
        makeSlot('s7', 'dinner', 'Spaghetti mit Tomatensauce'),
      ]),
    ],
    weekKey: '2026-W51',
    detourRecommendation: '',
    estimatedTotalEur: 12,
    weekSummary: '',
    plannedShoppingList: [],
  };

  const audit = auditMealPlanVariety(plan);
  assert.equal(audit.totalMainSlots, 3, 'Batch-Rest slot should not count as duplicate main dish');
  assert.equal(audit.uniqueMainDishes, 2);
  assert.deepEqual(audit.duplicateMainTitles, ['Spaghetti mit Tomatensauce (2×)']);
  assert.equal(audit.consecutiveSameCuisinePairs, 2);
  assert.equal(audit.consecutiveSameBreakfastPairs, 2);
  assert.ok(audit.score < 80);
  assert.ok(audit.warnings.some((w) => w.includes('Doppelt geplant')));
});

test('generateGuidedMealPlan produces strong dish, cuisine, format, and breakfast variety over 7 and 14 days', () => {
  const initial = createInitialState();

  const plan7 = generateGuidedMealPlan({
    startDateIso: TODAY,
    planDaysCount: 7,
    planBudgetEur: 65,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY,
  });

  const audit7 = auditMealPlanVariety(plan7);
  assert.equal(audit7.duplicateMainTitles.length, 0, `Unexpected 7d duplicates: ${audit7.duplicateMainTitles.join(', ')}`);
  assert.ok(audit7.uniqueCuisines >= 3, `Expected >= 3 cuisines in 7d plan, got ${audit7.uniqueCuisines}`);
  assert.ok(audit7.uniqueFormats >= 3, `Expected >= 3 dish formats in 7d plan, got ${audit7.uniqueFormats}`);
  assert.ok(audit7.score >= 70, `Expected variety score >= 70 in 7d plan, got ${audit7.score}`);

  const plan14 = generateGuidedMealPlan({
    startDateIso: TODAY,
    planDaysCount: 14,
    planBudgetEur: 120,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY,
  });

  const audit14 = auditMealPlanVariety(plan14);
  assert.ok(audit14.uniqueCuisines >= 4, `Expected >= 4 cuisines in 14d plan, got ${audit14.uniqueCuisines}`);
  assert.ok(audit14.uniqueFormats >= 4, `Expected >= 4 dish formats in 14d plan, got ${audit14.uniqueFormats}`);
  if (audit14.breakfastTotalSlots >= 6) {
    assert.ok(
      audit14.breakfastUniqueCount >= 3,
      `Expected varied breakfasts in 14d plan, got ${audit14.breakfastUniqueCount} unique across ${audit14.breakfastTotalSlots} slots`
    );
  }
});

test('replanSingleDay avoids main dishes across the full 14-day plan, not just the first 6 days', () => {
  const initial = createInitialState();
  const plan14 = generateGuidedMealPlan({
    startDateIso: TODAY,
    planDaysCount: 14,
    planBudgetEur: 120,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY,
  });

  const targetIdx = 10;
  const targetDay = plan14.days[targetIdx];
  const otherMainTitles = new Set(
    plan14.days
      .filter((_, idx) => idx !== targetIdx)
      .flatMap((d) => (d.slots ?? []).filter((s) => s.slotType === 'lunch' || s.slotType === 'dinner').map((s) => s.title.trim().toLowerCase()))
  );

  const { replacedDay } = replanSingleDay({
    mealPlan: plan14,
    dayIndex: targetIdx,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    calendarDays: [],
    cookedComponents: [],
    todayIso: TODAY,
  });

  assert.ok(replacedDay);
  const newMainTitles = (replacedDay.slots ?? [])
    .filter((s) => s.slotType === 'lunch' || s.slotType === 'dinner')
    .map((s) => s.title.trim().toLowerCase());
  assert.ok(newMainTitles.length > 0);
  for (const title of newMainTitles) {
    assert.ok(!otherMainTitles.has(title), `Replanned day ${targetDay.dateIso} duplicated "${title}" from another day in the 14-day plan`);
  }
});
