import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addOrRestartTimer,
  adjustKitchenTimer,
  createKitchenTimer,
  extractStepDurations,
  formatCookingStatusLine,
  formatTimerClock,
  getNextFinishingTimer,
  getRunningTimers,
  getTimerRemainingSec,
  markTimerFinished,
  parseStoredTimerState,
  parseStoredTimers,
  pauseKitchenTimer,
  removeKitchenTimer,
  serializeStoredTimerState,
  serializeStoredTimers,
  startKitchenTimer,
} from './kitchenTimer';

test('formatTimerClock formats seconds, minutes, and hours', () => {
  assert.equal(formatTimerClock(0), '00:00');
  assert.equal(formatTimerClock(45), '00:45');
  assert.equal(formatTimerClock(600), '10:00');
  assert.equal(formatTimerClock(754), '12:34');
  assert.equal(formatTimerClock(3600), '1:00:00');
  assert.equal(formatTimerClock(5430), '1:30:30');
  assert.equal(formatTimerClock(-5), '00:00');
});

test('extractStepDurations parses minutes, seconds, hours, decimals, and ranges', () => {
  const step1 =
    'Reis aufkochen, zugedeckt 12 Min. quellen lassen und 5 Min. neben dem Herd ruhen lassen.';
  assert.deepEqual(extractStepDurations(step1), [
    { label: '12 Min.', seconds: 720 },
    { label: '5 Min.', seconds: 300 },
  ]);

  const step2 = 'Knoblauch in den letzten 45 Sek. einrühren, dann 2–3 Min. goldbraun braten.';
  assert.deepEqual(extractStepDurations(step2), [
    { label: '45 Sek.', seconds: 45 },
    { label: '2–3 Min.', seconds: 180 },
  ]);

  const step3 = 'Teig 1,5 Std. gehen lassen oder 1 Stunde ruhen lassen.';
  assert.deepEqual(extractStepDurations(step3), [
    { label: '1,5 Std.', seconds: 5400 },
    { label: '1 Std.', seconds: 3600 },
  ]);
});

test('extractStepDurations ignores temperatures, weights, and duplicates', () => {
  const step = 'Bei 200 °C mit 250 g Mehl erst 4 Min. und später nochmals 4 Minuten backen.';
  assert.deepEqual(extractStepDurations(step), [{ label: '4 Min.', seconds: 240 }]);

  const noTimers = 'Kartoffeln schälen, waschen und in 2 cm große Würfel schneiden.';
  assert.deepEqual(extractStepDurations(noTimers), []);
});

test('extractStepDurations supports bis ranges and German fractions', () => {
  assert.deepEqual(extractStepDurations('3 bis 4 Minuten anbraten.'), [
    { label: '3–4 Min.', seconds: 240 },
  ]);
  assert.deepEqual(extractStepDurations('½ Std. köcheln lassen.'), [
    { label: '30 Min.', seconds: 1800 },
  ]);
});

test('parseStoredTimerState and serializeStoredTimerState round-trip safely', () => {
  const future = Date.now() + 90_000;
  const raw = serializeStoredTimerState({ durationSec: 90, endAtMs: future, label: 'Schritt 2' });
  const parsed = parseStoredTimerState(raw);
  assert.equal(parsed.durationSec, 90);
  assert.equal(parsed.endAtMs, future);
  assert.equal(parsed.label, 'Schritt 2');

  const expiredRaw = JSON.stringify({ durationSec: 300, endAtMs: Date.now() - 5_000 });
  const expired = parseStoredTimerState(expiredRaw);
  assert.equal(expired.durationSec, 300);
  assert.equal(expired.endAtMs, null);

  assert.deepEqual(parseStoredTimerState('not json'), { durationSec: 600, endAtMs: null });
});

test('multi-timer supports concurrent pasta + sauce timers, pause, resume, adjust, and finish', () => {
  const t0 = 1_700_000_000_000;
  const pasta = createKitchenTimer({ id: 'p', label: 'Nudeln', durationSec: 600, nowMs: t0 });
  const sauce = createKitchenTimer({ id: 's', label: 'Soße', durationSec: 300, nowMs: t0 });
  let list = addOrRestartTimer([], pasta);
  list = addOrRestartTimer(list, sauce);

  assert.equal(list.length, 2);
  assert.equal(getRunningTimers(list, t0).length, 2);
  assert.equal(getNextFinishingTimer(list, t0)?.id, 's');

  const tLater = t0 + 60_000;
  assert.equal(getTimerRemainingSec(pasta, tLater), 540);
  assert.equal(getTimerRemainingSec(sauce, tLater), 240);

  const pausedPasta = pauseKitchenTimer(pasta, tLater);
  assert.equal(pausedPasta.endAtMs, null);
  assert.equal(pausedPasta.remainingSecWhenPaused, 540);

  const adjusted = adjustKitchenTimer(pausedPasta, 60, tLater);
  assert.equal(adjusted.remainingSecWhenPaused, 600);

  const resumed = startKitchenTimer(adjusted, tLater + 10_000);
  assert.equal(resumed.endAtMs, tLater + 10_000 + 600_000);

  const finished = markTimerFinished(sauce);
  assert.equal(finished.finished, true);
  assert.equal(getTimerRemainingSec(finished, tLater), 0);

  assert.equal(removeKitchenTimer(list, 'p').length, 1);
});

test('parseStoredTimers round-trips v2, marks expired-while-away timers finished, and migrates v1', () => {
  const now = 1_700_000_000_000;
  const active = createKitchenTimer({ id: 'a', label: 'Ofen', durationSec: 900, nowMs: now });
  const expired = createKitchenTimer({ id: 'b', label: 'Tee', durationSec: 120, nowMs: now - 200_000 });
  const serialized = serializeStoredTimers([active, expired]);
  const parsed = parseStoredTimers(serialized, null, now);

  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].endAtMs, now + 900_000);
  assert.equal(parsed[0].finished, false);
  assert.equal(parsed[1].endAtMs, null);
  assert.equal(parsed[1].finished, true);

  const migrated = parseStoredTimers(
    null,
    JSON.stringify({ durationSec: 420, endAtMs: now + 420_000, label: 'Reis' }),
    now
  );
  assert.equal(migrated.length, 1);
  assert.equal(migrated[0].label, 'Reis');
  assert.equal(migrated[0].endAtMs, now + 420_000);
});

test('formatCookingStatusLine produces calm single-line PiP-safe status summary', () => {
  const now = 1_700_000_000_000;
  const t1 = createKitchenTimer({ id: '1', label: 'Soße', durationSec: 252, nowMs: now });
  const line = formatCookingStatusLine({
    currentStep: 2,
    totalSteps: 5,
    timers: [t1],
    wakeLockActive: true,
    nowMs: now,
  });
  assert.equal(line, 'Schritt 2/5 · 1 Timer läuft (04:12) · Bildschirm bleibt an');

  const multi = formatCookingStatusLine({
    currentStep: 3,
    totalSteps: 4,
    timers: [
      t1,
      createKitchenTimer({ id: '2', label: 'Pasta', durationSec: 600, nowMs: now }),
    ],
    wakeLockActive: false,
    wakeLockUnsupported: true,
    nowMs: now,
  });
  assert.equal(multi, 'Schritt 3/4 · 2 Timer laufen (04:12) · Display-Sperre manuell aus');
});
