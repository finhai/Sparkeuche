import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_GUIDED_RECEIPT_SECTIONS,
  assessReceiptBatch,
  assessReceiptLength,
  getNextReceiptSectionGuidance,
  getReceiptSectionLabel,
} from './receiptCaptureGuide';
import { mergeMultiPhotoOcrTexts } from './receiptOcrClient';

test('assessReceiptLength detects normal, clipped, tall, and very tall receipts', () => {
  const normal = assessReceiptLength({ width: 1000, height: 1400 });
  assert.equal(normal.isTooLong, false);
  assert.equal(normal.suggestedSections, 1);
  assert.equal(normal.reason, 'ok');

  const clippedTop = assessReceiptLength({ width: 1000, height: 1400, clippedTop: true });
  assert.equal(clippedTop.isTooLong, true);
  assert.equal(clippedTop.suggestedSections, 2);
  assert.equal(clippedTop.reason, 'clipped_edges');

  const clippedBoth = assessReceiptLength({
    width: 1000,
    height: 1600,
    clippedTop: true,
    clippedBottom: true,
  });
  assert.equal(clippedBoth.isTooLong, true);
  assert.equal(clippedBoth.suggestedSections, 3);
  assert.equal(clippedBoth.reason, 'clipped_edges');

  const tall = assessReceiptLength({ width: 1000, height: 2200 });
  assert.equal(tall.isTooLong, true);
  assert.equal(tall.suggestedSections, 2);
  assert.equal(tall.reason, 'aspect_ratio');

  const veryTall = assessReceiptLength({ width: 1000, height: 3100 });
  assert.equal(veryTall.isTooLong, true);
  assert.equal(veryTall.suggestedSections, 3);
  assert.equal(veryTall.reason, 'aspect_ratio');
});

test('getReceiptSectionLabel and getNextReceiptSectionGuidance progress cleanly up to max cap', () => {
  assert.equal(getReceiptSectionLabel(0, 1), 'Teil 1');
  assert.equal(getReceiptSectionLabel(0, 3), 'Teil 1 · Oben');
  assert.equal(getReceiptSectionLabel(1, 3), 'Teil 2 · Mitte');
  assert.equal(getReceiptSectionLabel(2, 3), 'Teil 3 · Unten');

  const first = getNextReceiptSectionGuidance(0, 3);
  assert.equal(first.nextSectionNumber, 1);
  assert.equal(first.overlapRequired, false);
  assert.equal(first.canAddMore, true);

  const middle = getNextReceiptSectionGuidance(1, 3);
  assert.equal(middle.nextSectionNumber, 2);
  assert.equal(middle.shortTag, 'Mitte');
  assert.equal(middle.overlapRequired, true);
  assert.equal(middle.canAddMore, true);

  const last = getNextReceiptSectionGuidance(2, 3);
  assert.equal(last.nextSectionNumber, 3);
  assert.equal(last.shortTag, 'Unten');
  assert.equal(last.overlapRequired, true);
  assert.equal(last.canAddMore, true);

  const capped = getNextReceiptSectionGuidance(MAX_GUIDED_RECEIPT_SECTIONS, 3);
  assert.equal(capped.canAddMore, false);
  assert.equal(capped.overlapRequired, false);
});

test('assessReceiptBatch finds long receipts and recommends highest section count', () => {
  const shortBatch = assessReceiptBatch([
    { width: 1000, height: 1300 },
    { width: 1200, height: 1500 },
  ]);
  assert.equal(shortBatch.anyTooLong, false);
  assert.equal(shortBatch.recommendedSections, 1);
  assert.equal(shortBatch.firstLongIndex, -1);

  const mixedBatch = assessReceiptBatch([
    { width: 1000, height: 1300 },
    { width: 1000, height: 2900 },
    { width: 1000, height: 1800, clippedBottom: true },
  ]);
  assert.equal(mixedBatch.anyTooLong, true);
  assert.equal(mixedBatch.recommendedSections, 3);
  assert.equal(mixedBatch.firstLongIndex, 1);
});

test('mergeMultiPhotoOcrTexts merges 3 overlapping receipt sections without duplicating noisy overlap lines', () => {
  const part1 = [
    'REWE Markt GmbH',
    '12.12.2026',
    'Vollmilch 1L     1,19 A',
    'Bio Eier 10 Stk  3,49 B',
    'Spaghetti 500g   1,29 B',
  ].join('\n');

  const part2 = [
    'Bio Eier 10 Stk  3.49 8',
    'Spaghetti 500g   1,29 B',
    'Passata 700g     1,49 B',
    'Knoblauch Netz   1,99 B',
  ].join('\n');

  const part3 = [
    'Knoblauch Netz   1.99 B',
    'Olivenoel 500ml  6,99 B',
    'SUMME EUR       16,44',
  ].join('\n');

  const merged = mergeMultiPhotoOcrTexts([part1, part2, part3]);
  const lines = merged.split('\n').map((l) => l.trim()).filter(Boolean);

  assert.equal(lines.filter((l) => /Bio Eier/i.test(l)).length, 1);
  assert.equal(lines.filter((l) => /Spaghetti/i.test(l)).length, 1);
  assert.equal(lines.filter((l) => /Knoblauch/i.test(l)).length, 1);
  assert.ok(lines.some((l) => /REWE Markt/i.test(l)));
  assert.ok(lines.some((l) => /Passata/i.test(l)));
  assert.ok(lines.some((l) => /Olivenoel/i.test(l)));
  assert.ok(lines.some((l) => /SUMME EUR/i.test(l)));
});
