import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCalendarFeedUrl,
  buildCalendarHandoffUrl,
  buildGoogleCalendarEventUrl,
  buildScopedIcsContent,
  buildUpcomingCalendarEvents,
  detectCalendarDeviceTarget,
  isLocalLanOrigin,
} from './calendarSync';
import type { CalendarDayEntry, CookedComponent, InventoryItem, MealPlan } from './types';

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
  // Cooking alarms stay off by default so daily life stays quiet
  assert.equal(ics.includes('BEGIN:VALARM'), false);

  assert.equal(
    buildCalendarHandoffUrl('https://sparkueche.example/', 'shopping_thaw'),
    'https://sparkueche.example/?tab=kalender&quickcal=shopping_thaw&view=mobile'
  );
});

test('buildScopedIcsContent emits native VALARM reminders and groups urgent MHD expiry events', () => {
  const inventory = [
    { id: 'i1', name: 'Babyspinat', category: 'Obst & Gemüse', expiresAt: '2026-12-13' },
    { id: 'i2', name: 'Frischkäse', category: 'Kühlung & Milchprodukte', expiresAt: '2026-12-13' },
    { id: 'i3', name: 'Salz', category: 'Gewürze & Öl', expiresAt: '2026-12-13' },
    { id: 'i4', name: 'Nudeln', category: 'Konserven & Trockenvorrat', expiresAt: '2026-12-13' },
  ] as unknown as InventoryItem[];

  const ics = buildScopedIcsContent(SAMPLE_DAYS, SAMPLE_COMPONENTS, SAMPLE_PLAN, 'shopping_thaw', {
    includeAlarms: true,
    includeExpiry: true,
    inventoryItems: inventory,
    todayIso: '2026-12-11',
  });

  // Shopping alarm 1h before, thaw + expiry alarms at event start
  assert.match(ics, /TRIGGER:-PT1H/);
  assert.match(ics, /TRIGGER:PT0M/);
  assert.match(ics, /Bald verbrauchen \(2\): Babyspinat\\, Frischkäse/);
  assert.equal(ics.includes('Salz'), false);
  assert.equal(ics.includes('Nudeln'), false);
  // Meals stay excluded in shopping_thaw scope
  assert.equal(ics.includes('Chili sin Carne'), false);

  const preview = buildUpcomingCalendarEvents(
    SAMPLE_DAYS,
    SAMPLE_COMPONENTS,
    SAMPLE_PLAN,
    '2026-12-11',
    'shopping_thaw',
    12,
    inventory,
    true
  );
  assert.equal(preview.some((e) => e.kind === 'expiry' && e.dateIso === '2026-12-13'), true);
});

test('detectCalendarDeviceTarget, buildCalendarFeedUrl, and isLocalLanOrigin handle real clients', () => {
  assert.equal(detectCalendarDeviceTarget('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)').target, 'ios');
  assert.equal(detectCalendarDeviceTarget('Mozilla/5.0 (Linux; Android 15; Pixel 9)').target, 'android');
  assert.equal(detectCalendarDeviceTarget('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)').target, 'desktop');

  const url = buildCalendarFeedUrl('https://sparkueche.local/', '/api/calendar/feed/abc.ics', 'shopping_thaw', {
    includeAlarms: true,
    includeExpiry: true,
    includeCookAlarms: true,
  });
  assert.equal(
    url,
    'https://sparkueche.local/api/calendar/feed/abc.ics?scope=shopping_thaw&alerts=1&expiry=1'
  );
  assert.equal(isLocalLanOrigin('https://sparkueche.local'), true);
  assert.equal(isLocalLanOrigin('http://192.168.2.38:3000'), true);
  assert.equal(isLocalLanOrigin('https://kitchen.example.com'), false);
});

