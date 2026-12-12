import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCalendarHandoffUrl,
  buildGoogleCalendarEventUrl,
  buildScopedIcsContent,
  buildUpcomingCalendarEvents,
} from './calendarSync';
import type { CalendarDayEntry, CookedComponent, MealPlan } from './types';

const SAMPLE_DAYS: CalendarDayEntry[] = [
  {
    dateIso: '2026-12-12',
    dayMode: 'batch',
    servings: 4,
    servingsMode: 'cook_fresh_for_n',
    skipStorageConsumption: false,
    plannedTitle: 'Chili sin Carne',
    componentId: 'comp-1',
    freshBase: 'Reis',
    cookTime: '18:30',
    hasShopping: true,
    shoppingStore: 'Rewe',
    shoppingTime: '16:30',
    needsThawReminder: true,
    note: 'Für die Woche vorkochen',
  },
];

const SAMPLE_COMPONENTS: CookedComponent[] = [
  {
    id: 'comp-1',
    name: 'Curry-Basis',
    kind: 'curry',
    portionsTotal: 4,
    portionsRemaining: 4,
    volumePerPortionMl: 350,
    containerVolumeMl: 500,
    containerCount: 3,
    storage: 'freezer',
    cookedAt: '2026-12-10',
    expiresAt: '2027-02-10',
    suggestedBases: ['Reis'],
  },
];

const SAMPLE_PLAN: MealPlan = {
  weekKey: '2026-W50',
  weekSummary: 'Woche 50',
  detourRecommendation: 'Rewe',
  estimatedTotalEur: 7.5,
  days: [
    {
      day: 'Sa',
      dateIso: '2026-12-12',
      mealTitle: 'Chili sin Carne',
      prepTime: '30 Min.',
      servings: 4,
      estimatedCostEur: 7.5,
      storeHint: 'Rewe',
      usedFromPantry: [],
      buyItems: [],
    },
  ],
};

test('buildUpcomingCalendarEvents extracts cooking, shopping, and previous-day thaw reminders', () => {
  const all = buildUpcomingCalendarEvents(SAMPLE_DAYS, SAMPLE_COMPONENTS, SAMPLE_PLAN, '2026-12-11', 'all');
  assert.equal(all.some((e) => e.kind === 'shop' && e.title.includes('Rewe')), true);
  assert.equal(all.some((e) => e.kind === 'cook' && e.title.includes('Chili sin Carne')), true);
  assert.equal(all.some((e) => e.kind === 'thaw' && e.dateIso === '2026-12-11'), true);

  const shoppingOnly = buildUpcomingCalendarEvents(
    SAMPLE_DAYS,
    SAMPLE_COMPONENTS,
    SAMPLE_PLAN,
    '2026-12-11',
    'shopping_thaw'
  );
  assert.equal(shoppingOnly.some((e) => e.kind === 'cook'), false);
  assert.equal(shoppingOnly.some((e) => e.kind === 'shop'), true);
});

test('buildGoogleCalendarEventUrl and buildScopedIcsContent produce valid calendar links and ICS text', () => {
  const [first] = buildUpcomingCalendarEvents(SAMPLE_DAYS, SAMPLE_COMPONENTS, SAMPLE_PLAN, '2026-12-11', 'all');
  assert.ok(first);
  const gUrl = buildGoogleCalendarEventUrl(first);
  assert.match(gUrl, /^https:\/\/calendar\.google\.com\/calendar\/render\?/);
  assert.match(gUrl, /action=TEMPLATE/);

  const ics = buildScopedIcsContent(SAMPLE_DAYS, SAMPLE_COMPONENTS, SAMPLE_PLAN, 'cooking_only');
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.match(ics, /Chili sin Carne/);
  assert.equal(ics.includes('Einkaufen: Rewe'), false);

  assert.equal(
    buildCalendarHandoffUrl('https://sparkueche.example/', 'shopping_thaw'),
    'https://sparkueche.example/?tab=kalender&quickcal=shopping_thaw&view=mobile'
  );
});
