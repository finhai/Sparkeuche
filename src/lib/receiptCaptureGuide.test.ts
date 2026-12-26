import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_GUIDED_RECEIPT_SECTIONS,
  analyzeReceiptCompleteness,
  getNextReceiptSectionGuidance,
} from './receiptCaptureGuide';

test('getNextReceiptSectionGuidance stays open-ended instead of forcing 2 of 2', () => {
  assert.equal(MAX_GUIDED_RECEIPT_SECTIONS, 8);
  const afterFirst = getNextReceiptSectionGuidance(1, 2);
  assert.equal(afterFirst.label, 'Teil 2 (weiter bis SUMME)');
  assert.equal(afterFirst.canAddMore, true);
  assert.equal(afterFirst.overlapRequired, true);
  assert.ok(!afterFirst.label.includes('von 2'));

  const afterThird = getNextReceiptSectionGuidance(3, 2);
  assert.equal(afterThird.label, 'Teil 4 (weiter bis SUMME)');
  assert.equal(afterThird.canAddMore, true);

  const atLimit = getNextReceiptSectionGuidance(8, 2);
  assert.equal(atLimit.canAddMore, false);
});

test('analyzeReceiptCompleteness flags long receipt before OCR', () => {
  const report = analyzeReceiptCompleteness({
    shots: [{ width: 900, height: 2200 }],
  });
  assert.equal(report.status, 'geometry_long');
  assert.equal(report.needsMorePhotos, true);
});

test('analyzeReceiptCompleteness confirms complete single receipt with store, date, time, items, and total', () => {
  const report = analyzeReceiptCompleteness({
    shots: [{ width: 1000, height: 1500 }],
    ocrTexts: ['LIDL Filiale 1234\n26.12.2026 14:32\nHafermilch Bio 1,29 B\nÄpfel 2,49 A\nSUMME EUR 3,78\nKartenzahlung'],
  });
  assert.equal(report.status, 'complete');
  assert.equal(report.needsMorePhotos, false);
  assert.equal(report.metadata.hasStore, true);
  assert.equal(report.metadata.hasDate, true);
  assert.equal(report.metadata.hasTime, true);
  assert.equal(report.metadata.hasItems, true);
  assert.equal(report.metadata.hasTotal, true);
  assert.deepEqual(report.metadata.missingFields, []);
});

test('analyzeReceiptCompleteness flags missing purchase date even when store and total exist', () => {
  const report = analyzeReceiptCompleteness({
    shots: [{ width: 1000, height: 1400 }],
    ocrTexts: ['LIDL Filiale\nHafermilch 1,29\nSUMME EUR 1,29\nBAR 2,00'],
  });
  assert.equal(report.status, 'needs_more_top');
  assert.equal(report.needsMorePhotos, true);
  assert.equal(report.metadata.hasStore, true);
  assert.equal(report.metadata.hasDate, false);
  assert.ok(report.metadata.missingFields.includes('Kaufdatum'));
});

test('analyzeReceiptCompleteness requests bottom photo when total is missing', () => {
  const report = analyzeReceiptCompleteness({
    shots: [{ width: 1000, height: 1600 }],
    ocrTexts: ['REWE Markt GmbH\n26.12.2026 09:15\nBanane 1,49\nVollmilch 1,09'],
  });
  assert.equal(report.status, 'needs_more_bottom');
  assert.equal(report.needsMorePhotos, true);
  assert.equal(report.metadata.hasStore, true);
  assert.equal(report.metadata.hasDate, true);
  assert.equal(report.metadata.hasTime, true);
  assert.equal(report.metadata.hasTotal, false);
});

test('analyzeReceiptCompleteness merges multi-shot texts accurately across 3 parts', () => {
  const report = analyzeReceiptCompleteness({
    shots: [
      { width: 1000, height: 1500 },
      { width: 1000, height: 1500 },
      { width: 1000, height: 1500 },
    ],
    ocrTexts: [
      'ALDI SÜD\n26.12.2026 11:04\nBrokkoli 1,59',
      'Brokkoli 1,59\nKartoffeln 2,99\nLinsen 1,49',
      'Linsen 1,49\nJoghurt 0,89\nSUMME 6,96\nGIROCARD',
    ],
  });
  assert.equal(report.status, 'complete');
  assert.equal(report.needsMorePhotos, false);
  assert.equal(report.metadata.hasTime, true);
});
