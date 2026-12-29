import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGoogleCalendarEventPayload,
  computeCalendarSyncDiff,
  GOOGLE_CALENDAR_SCOPES,
  type ExistingGoogleEvent,
} from './googleCalendarSync';
import type { UpcomingCalendarEvent } from './calendarSync';

const BASE_EVENTS: UpcomingCalendarEvent[] = [
  {
    id: 'shop-2026-12-28',
    kind: 'shop',
    dateIso: '2026-12-28',
    startTime: '17:00',
    durationMinutes: 45,
    title: 'Einkauf: Aldi Süd (5 Art.)',
    description: 'Milch, Eier, Spinat',
  },
  {
    id: 'thaw-2026-12-29',
    kind: 'thaw',
    dateIso: '2026-12-28',
    startTime: '19:00',
    durationMinutes: 15,
    title: 'Auftauen für morgen: Curry-Basis',
    description: '1 Portion in den Kühlschrank',
  },
  {
    id: 'cook-2026-12-28-dinner',
    kind: 'cook',
    dateIso: '2026-12-28',
    startTime: '18:30',
    durationMinutes: 25,
    title: 'Abendessen: Shakshuka',
    description: '2 Personen',
  },
];

test('uses least-privilege calendar.events.owned scope only', () => {
  assert.deepEqual([...GOOGLE_CALENDAR_SCOPES], [
    'https://www.googleapis.com/auth/calendar.events.owned',
  ]);
});

test('buildGoogleCalendarEventPayload applies native reminders and keeps cooking quiet by default', () => {
  const tz = 'Europe/Berlin';
  const shop = buildGoogleCalendarEventPayload(
    BASE_EVENTS[0],
    { includeAlarms: true, includeCookAlarms: false },
    tz
  );
  assert.equal(shop.extendedProperties.private.sparkuecheManaged, 'true');
  assert.equal(shop.extendedProperties.private.sparkuecheId, 'shop-2026-12-28');
  assert.deepEqual(shop.reminders, {
    useDefault: false,
    overrides: [{ method: 'popup', minutes: 60 }],
  });

  const thaw = buildGoogleCalendarEventPayload(
    BASE_EVENTS[1],
    { includeAlarms: true, includeCookAlarms: false },
    tz
  );
  assert.deepEqual(thaw.reminders.overrides, [{ method: 'popup', minutes: 0 }]);

  const cookQuiet = buildGoogleCalendarEventPayload(
    BASE_EVENTS[2],
    { includeAlarms: true, includeCookAlarms: false },
    tz
  );
  assert.deepEqual(cookQuiet.reminders.overrides, []);

  const cookWithAlert = buildGoogleCalendarEventPayload(
    BASE_EVENTS[2],
    { includeAlarms: true, includeCookAlarms: true },
    tz
  );
  assert.deepEqual(cookWithAlert.reminders.overrides, [{ method: 'popup', minutes: 15 }]);
});

test('computeCalendarSyncDiff classifies create, update, delete, and unchanged idempotently', () => {
  const opts = { includeAlarms: true, includeCookAlarms: false };
  const existing: ExistingGoogleEvent[] = [
    {
      id: 'g-shop-1',
      sparkuecheId: 'shop-2026-12-28',
      summary: 'Einkauf: Aldi Süd (5 Art.)',
      description: 'Milch, Eier, Spinat',
      startKey: '2026-12-28T17:00',
      endKey: '2026-12-28T17:45',
      reminderKey: 'popup:60',
    },
    {
      id: 'g-thaw-1',
      sparkuecheId: 'thaw-2026-12-29',
      summary: 'Auftauen für morgen: Curry-Basis (ALT)',
      description: '1 Portion in den Kühlschrank',
      startKey: '2026-12-28T19:00',
      endKey: '2026-12-28T19:15',
      reminderKey: 'popup:0',
    },
    {
      id: 'g-stale-1',
      sparkuecheId: 'expiry-2026-12-27',
      summary: 'Bald verbrauchen (1): Spinat',
      description: 'Alt',
      startKey: '2026-12-27T09:00',
      endKey: '2026-12-27T09:15',
      reminderKey: 'popup:0',
    },
  ];

  const diff = computeCalendarSyncDiff(BASE_EVENTS, existing, opts, 'Europe/Berlin');
  assert.equal(diff.unchangedCount, 1);
  assert.equal(diff.toCreate.length, 1);
  assert.equal(diff.toCreate[0].sparkuecheId, 'cook-2026-12-28-dinner');
  assert.equal(diff.toUpdate.length, 1);
  assert.equal(diff.toUpdate[0].existingGoogleId, 'g-thaw-1');
  assert.equal(diff.toDelete.length, 1);
  assert.equal(diff.toDelete[0].id, 'g-stale-1');
  assert.equal(diff.totalChanges, 3);
});
