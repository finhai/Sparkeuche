import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractStepDurations,
  formatTimerClock,
  parseStoredTimerState,
  serializeStoredTimerState,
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
