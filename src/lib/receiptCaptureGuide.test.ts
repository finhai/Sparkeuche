import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeReceiptCompleteness } from './receiptCaptureGuide';

test('analyzeReceiptCompleteness flags long receipt before OCR', () => {
  const report = analyzeReceiptCompleteness({
    shots: [{ width: 900, height: 2200 }],
  });
  assert.equal(report.status, 'geometry_long');
  assert.equal(report.needsMorePhotos, true);
});

test('analyzeReceiptCompleteness confirms complete single receipt with header and total', () => {
  const report = analyzeReceiptCompleteness({
    shots: [{ width: 1000, height: 1500 }],
    ocrTexts: ['LIDL Filiale 1234\n26.12.2026\nHafermilch Bio 1,29 B\nÄpfel 2,49 A\nSUMME EUR 3,78\nKartenzahlung'],
  });
  assert.equal(report.status, 'complete');
  assert.equal(report.needsMorePhotos, false);
  assert.equal(report.hasHeader, true);
  assert.equal(report.hasTotal, true);
  assert.ok(report.detectedItemLines >= 2);
});

test('analyzeReceiptCompleteness requests bottom photo when total is missing', () => {
  const report = analyzeReceiptCompleteness({
    shots: [{ width: 1000, height: 1600 }],
    ocrTexts: ['REWE Markt GmbH\n26.12.2026\nBanane 1,49\nVollmilch 1,09'],
  });
  assert.equal(report.status, 'needs_more_bottom');
  assert.equal(report.needsMorePhotos, true);
  assert.equal(report.hasHeader, true);
  assert.equal(report.hasTotal, false);
});

test('analyzeReceiptCompleteness requests top photo when header is missing', () => {
  const report = analyzeReceiptCompleteness({
    shots: [{ width: 1000, height: 1400 }],
    ocrTexts: ['Nudeln 0,99\nSUMME EUR 0,99\nBAR 5,00\nRückgeld 4,01'],
  });
  assert.equal(report.status, 'needs_more_top');
  assert.equal(report.needsMorePhotos, true);
  assert.equal(report.hasHeader, false);
  assert.equal(report.hasTotal, true);
});

test('analyzeReceiptCompleteness merges multi-shot texts accurately', () => {
  const report = analyzeReceiptCompleteness({
    shots: [
      { width: 1000, height: 1500 },
      { width: 1000, height: 1500 },
    ],
    ocrTexts: [
      'ALDI SÜD\n26.12.2026\nBrokkoli 1,59\nKartoffeln 2,99',
      'Kartoffeln 2,99\nJoghurt 0,89\nSUMME 5,47\nGIROCARD',
    ],
  });
  assert.equal(report.status, 'complete');
  assert.equal(report.needsMorePhotos, false);
});
