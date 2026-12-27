import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  collectCalendarActionTimeline,
  detectSlotPrepTasks,
  resolveCalendarDaySlots,
} from './calendarPrepHelpers';
import type {
  CalendarDayEntry,
  CookedComponent,
  InventoryItem,
  MealPlan,
  MealPlanDay,
  PlannedMealSlot,
} from './types';

function makeSlot(overrides: Partial<PlannedMealSlot> = {}): PlannedMealSlot {
  return {
    id: overrides.id ?? 'slot-dinner',
    slotId: overrides.slotId ?? 'dinner',
    label: overrides.label ?? 'Abendessen',
    time: overrides.time ?? '18:30',
    slotType: overrides.slotType ?? 'dinner',
    iconKey: overrides.iconKey ?? 'utensils',
    title: overrides.title ?? 'Testgericht',
    prepTime: overrides.prepTime ?? '20 Min.',
    prepMinutes: overrides.prepMinutes ?? 20,
    servings: overrides.servings ?? 1,
    storeHint: overrides.storeHint ?? 'Vorrat',
    whyGoodForSlot: overrides.whyGoodForSlot ?? 'Passt gut',
    usedFromPantry: overrides.usedFromPantry ?? [],
    buyItems: overrides.buyItems ?? [],
    steps: overrides.steps ?? [],
    estimatedCostEur: overrides.estimatedCostEur ?? 0,
    ...overrides,
  };
}

function makePlanDay(dateIso: string, slots: PlannedMealSlot[]): MealPlanDay {
  return {
    day: dateIso,
    dateIso,
    mealTitle: slots[0]?.title ?? '',
    servings: 1,
    storeHint: 'Vorrat',
    slots,
    usedFromPantry: [],
    buyItems: [],
    estimatedCostEur: 0,
    prepTime: '20 Min.',
  };
}

function makeEntry(overrides: Partial<CalendarDayEntry>): CalendarDayEntry {
  return {
    dateIso: overrides.dateIso ?? '2026-12-27',
    dayMode: overrides.dayMode ?? 'normal',
    servings: overrides.servings ?? 1,
    servingsMode: overrides.servingsMode ?? 'cook_fresh_for_n',
    skipStorageConsumption: overrides.skipStorageConsumption ?? false,
    ...overrides,
  };
}

function makeFrozenItem(id: string, name: string, amount: string): InventoryItem {
  return {
    id,
    name,
    quantity: 1,
    amount,
    category: 'Tiefkühl',
    status: 'Vorrat (haltbar)',
    shelfLifeDays: 90,
    expiresAt: '2027-03-20',
    iconKey: 'frozen',
    photoVerified: false,
    addedAt: '2026-12-20',
    storageLocation: 'Gefrierfach',
  };
}

describe('resolveCalendarDaySlots', () => {
  it('prefers richer planDay.slots when entry.mealSlots only contains a stale partial snapshot', () => {
    const breakfast = makeSlot({ id: 'b1', slotId: 'breakfast', label: 'Brunch', time: '12:00', slotType: 'breakfast', title: 'Rührei' });
    const dinner = makeSlot({ id: 'd1', slotId: 'dinner', label: 'Abendessen', time: '18:30', slotType: 'dinner', title: 'Tofu-Pfanne' });
    const entry = makeEntry({ dateIso: '2026-12-27', mealSlots: [dinner] });
    const planDay = makePlanDay('2026-12-27', [dinner, breakfast]);

    const res = resolveCalendarDaySlots({ dateIso: '2026-12-27', entry, planDay });
    assert.equal(res.usedPlanFallback, true);
    assert.equal(res.hasPlanSlotConflict, false);
    assert.deepEqual(res.activeSlots.map((s) => s.title), ['Rührei', 'Tofu-Pfanne']);
  });

  it('recovers full plan slots when stale disabledSlotIds would hide every meal on a cooking day', () => {
    const breakfast = makeSlot({ id: 'b1', slotId: 'breakfast', label: 'Brunch', time: '12:00', slotType: 'breakfast', title: 'Rührei' });
    const dinner = makeSlot({ id: 'd1', slotId: 'dinner', label: 'Abendessen', time: '18:30', slotType: 'dinner', title: 'Tofu-Pfanne' });
    const entry = makeEntry({ dateIso: '2026-12-27', disabledSlotIds: ['breakfast', 'dinner'] });
    const planDay = makePlanDay('2026-12-27', [breakfast, dinner]);

    const res = resolveCalendarDaySlots({ dateIso: '2026-12-27', entry, planDay });
    assert.equal(res.hasPlanSlotConflict, true);
    assert.equal(res.activeSlots.length, 2);
    assert.equal(res.hiddenSlots.length, 0);
  });

  it('returns empty slots when skipStorageConsumption is true', () => {
    const dinner = makeSlot({ id: 'd1', slotId: 'dinner', title: 'Tofu-Pfanne' });
    const entry = makeEntry({ dateIso: '2026-12-27', dayMode: 'away', skipStorageConsumption: true });
    const planDay = makePlanDay('2026-12-27', [dinner]);

    const res = resolveCalendarDaySlots({ dateIso: '2026-12-27', entry, planDay });
    assert.equal(res.activeSlots.length, 0);
    assert.equal(res.hiddenSlots.length, 0);
  });

  it('sorts meals chronologically by slot time', () => {
    const dinner = makeSlot({ id: 'd1', slotId: 'dinner', time: '19:00', title: 'Abend' });
    const breakfast = makeSlot({ id: 'b1', slotId: 'breakfast', time: '08:30', title: 'Morgen' });
    const lunch = makeSlot({ id: 'l1', slotId: 'lunch', time: '12:15', title: 'Mittag' });
    const planDay = makePlanDay('2026-12-28', [dinner, lunch, breakfast]);

    const res = resolveCalendarDaySlots({ dateIso: '2026-12-28', planDay });
    assert.deepEqual(res.activeSlots.map((s) => s.title), ['Morgen', 'Mittag', 'Abend']);
  });
});

describe('detectSlotPrepTasks', () => {
  const frozenSpinach = makeFrozenItem('inv-tk-spinach', 'TK-Rahmspinat', '450 g');

  it('detects thaw_ingredient for frozen inventory items and skips explicit nicht-auftauen steps', () => {
    const slotNeedsThaw = makeSlot({
      id: 's1',
      title: 'Spinat-Lachs-Pfanne',
      usedFromPantry: ['TK-Rahmspinat'],
      steps: ['Spinat vorher auftauen lassen und ausdrücken.'],
    });
    const tasks = detectSlotPrepTasks(slotNeedsThaw, '2026-12-29', [frozenSpinach]);
    assert.equal(tasks.length, 1);
    assert.equal(tasks[0]?.kind, 'thaw_ingredient');
    assert.equal(tasks[0]?.actionDateIso, '2026-12-28');

    const slotDirectFromFrozen = makeSlot({
      id: 's2',
      title: 'Blitz-Spinat-Pasta',
      usedFromPantry: ['TK-Rahmspinat'],
      steps: ['TK-Rahmspinat nicht auftauen, tiefgefroren direkt in die Pfanne geben.'],
    });
    const skipped = detectSlotPrepTasks(slotDirectFromFrozen, '2026-12-29', [frozenSpinach]);
    assert.equal(skipped.length, 0);
  });

  it('detects overnight_prep for Overnight-Oats and long marinades', () => {
    const oats = makeSlot({
      id: 's-oats',
      label: 'Brunch / spätes Frühstück',
      time: '12:00',
      slotType: 'breakfast',
      title: 'Kalte Overnight-Oats mit Banane & Erdnussbutter',
    });
    const oatTasks = detectSlotPrepTasks(oats, '2026-12-29', []);
    assert.equal(oatTasks.length, 1);
    assert.equal(oatTasks[0]?.kind, 'overnight_prep');
    assert.equal(oatTasks[0]?.badgeLabel, 'Vorabend-Prep');
    assert.equal(oatTasks[0]?.actionDateIso, '2026-12-28');

    const tofu = makeSlot({
      id: 's-tofu',
      title: 'Asiatischer Knusper-Tofu',
      steps: ['Tofu mindestens 6 Stunden marinieren und kaltstellen.'],
    });
    const tofuTasks = detectSlotPrepTasks(tofu, '2026-12-30', []);
    assert.equal(tofuTasks.length, 1);
    assert.equal(tofuTasks[0]?.kind, 'overnight_prep');
    assert.equal(tofuTasks[0]?.badgeLabel, 'Marinieren');
    assert.equal(tofuTasks[0]?.actionDateIso, '2026-12-29');
  });
});

describe('collectCalendarActionTimeline', () => {
  it('aggregates freezer components, frozen ingredients, overnight prep, and batch-leftover links', () => {
    const freezerBox: CookedComponent = {
      id: 'comp-chili',
      name: 'Chili sin Carne',
      kind: 'meal',
      portionsTotal: 4,
      portionsRemaining: 2,
      volumePerPortionMl: 350,
      containerVolumeMl: 700,
      containerCount: 1,
      storage: 'freezer',
      cookedAt: '2026-12-20',
      expiresAt: '2027-02-20',
      suggestedBases: ['Reis'],
    };

    const frozenPeas = makeFrozenItem('inv-peas', 'TK-Erbsen', '300 g');

    const calendarDays: CalendarDayEntry[] = [
      makeEntry({ dateIso: '2026-12-28', componentId: 'comp-chili', needsThawReminder: true }),
    ];

    const mealPlan: MealPlan = {
      weekKey: '2026-W53',
      weekSummary: 'Testwoche',
      detourRecommendation: '',
      estimatedTotalEur: 0,
      reviewStatus: 'confirmed',
      days: [
        makePlanDay('2026-12-28', [
          makeSlot({ id: 'd28', time: '18:30', title: 'Kartoffelsuppe' }),
        ]),
        makePlanDay('2026-12-29', [
          makeSlot({ id: 'b29', slotId: 'breakfast', time: '12:00', slotType: 'breakfast', title: 'Kalte Overnight-Oats' }),
          makeSlot({
            id: 'd29',
            time: '18:30',
            title: 'Kartoffelsuppe (Batch-Rest)',
            isBatchLeftover: true,
            usedFromPantry: ['TK-Erbsen'],
          }),
        ]),
      ],
      plannedShoppingList: [],
      shoppingTrips: [],
    };

    const timeline = collectCalendarActionTimeline({
      dates: ['2026-12-27', '2026-12-28', '2026-12-29'],
      calendarDays,
      mealPlan,
      cookedComponents: [freezerBox],
      inventory: [frozenPeas],
      todayIso: '2026-12-27',
    });

    // Dec 27 action: thaw freezer box for Dec 28
    assert.ok(timeline.actionsByActionDate.get('2026-12-27')?.some((a) => a.kind === 'thaw_component'));
    // Dec 28 actions: overnight prep for Dec 29 oats, thaw TK-Erbsen for Dec 29, batch cook link for Dec 29 leftover
    const dec28 = timeline.actionsByActionDate.get('2026-12-28') ?? [];
    assert.ok(dec28.some((a) => a.kind === 'overnight_prep'));
    assert.ok(dec28.some((a) => a.kind === 'thaw_ingredient'));
    assert.ok(dec28.some((a) => a.kind === 'batch_cook'));
    // Upcoming banner excludes batch_cook links (those live inline on the cooking day)
    assert.ok(timeline.upcomingActions.every((a) => a.kind !== 'batch_cook'));
    assert.equal(timeline.upcomingActions.length, 3);
    assert.equal(timeline.upcomingActions[0]?.actionDateIso, '2026-12-27');
  });
});
