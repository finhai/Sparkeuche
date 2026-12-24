import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeChecksumSummary,
  formatEngineLabel,
  formatReceiptAgeHint,
  parseSimpleReceiptTextLines,
  recalculateReceiptTotals,
  resolveReceiptPurchaseIso,
  sanitizeReceiptDraftItems,
} from './receiptReviewHelpers';
import type { StagedScanEntry } from './types';

function makeEntry(overrides: Partial<StagedScanEntry> = {}): StagedScanEntry {
  return {
    id: '1',
    scanType: 'receipt',
    sourceLabel: 'Rewe',
    createdAt: '2026-03-14 18:22:00',
    items: [
      { name: 'Vollmilch', quantity: 1, amount: '1 l', category: 'Kühlung (Milch/Fleisch/Tofu)', shelfLifeDays: 7, priceEur: 1.29 },
      { name: 'Chips', quantity: 1, amount: '150 g', category: 'Snacks & Süßes', shelfLifeDays: 120, priceEur: 1.99 },
    ],
    offers: [],
    cookingTotalEur: 1.29,
    snacksTotalEur: 1.99,
    otherFoodTotalEur: 0,
    excludedNote: '',
    ...overrides,
  };
}

test('recalculateReceiptTotals splits cooking, snacks, and non-food accurately', () => {
  const totals = recalculateReceiptTotals([
    { name: 'Haferflocken', quantity: 1, amount: '500 g', category: 'Trocken & Konserven', shelfLifeDays: 180, priceEur: 0.79 },
    { name: 'Apfelschorle', quantity: 1, amount: '1,5 l', category: 'Getränke', shelfLifeDays: 180, priceEur: 1.49 },
    { name: 'Spülmittel', quantity: 1, amount: '500 ml', category: 'Haushalt & Drogerie', shelfLifeDays: 365, priceEur: 2.0 },
  ]);
  assert.equal(totals.cookingTotalEur, 0.79);
  assert.equal(totals.snacksTotalEur, 1.49);
  assert.equal(totals.otherFoodTotalEur, 2.0);
  assert.equal(totals.itemsSumEur, 4.28);
});

test('computeChecksumSummary matches server reconciled total when unchanged and detects mismatch on edits', () => {
  const entry = makeEntry({
    printedTotalEur: 3.53,
    parsedItemsTotalEur: 3.28,
    reconciledTotalEur: 3.53, // inkl. 0,25 € Pfand
    checksumStatus: 'matched',
    checksumDiffEur: 0,
  });
  const initial = computeChecksumSummary(entry);
  assert.equal(initial.status, 'matched');

  const edited = computeChecksumSummary(entry, [
    { name: 'Vollmilch', quantity: 1, amount: '1 l', category: 'Kühlung (Milch/Fleisch/Tofu)', shelfLifeDays: 7, priceEur: 1.29 },
  ]);
  assert.equal(edited.status, 'mismatch');
  assert.equal(edited.diffEur, -2.24);
});

test('computeChecksumSummary returns unknown when no printed total is available', () => {
  const res = computeChecksumSummary(makeEntry());
  assert.equal(res.status, 'unknown');
});

test('formatEngineLabel produces clean human-readable German labels', () => {
  assert.equal(formatEngineLabel('pdf_ebon'), 'PDF-eBon');
  assert.equal(formatEngineLabel('paddleocr:cv2_clahe'), 'Server-OCR (Paddle)');
  assert.equal(formatEngineLabel('rapidocr:natural'), 'Server-OCR (Rapid)');
  assert.equal(formatEngineLabel('tesseract_psm4:pil_flat'), 'Server-OCR (Tesseract)');
});

test('sanitizeReceiptDraftItems strips empty rows and clamps invalid numbers', () => {
  const clean = sanitizeReceiptDraftItems([
    { name: '   ', quantity: 1, amount: '1 Stk.', category: 'Trocken & Konserven', shelfLifeDays: 14, priceEur: 1 },
    { name: 'Tomaten', quantity: -2, amount: '', category: 'Frisch & Gemüse', shelfLifeDays: 0, priceEur: -5 },
  ]);
  assert.equal(clean.length, 1);
  assert.equal(clean[0].name, 'Tomaten');
  assert.equal(clean[0].quantity, 1);
  assert.equal(clean[0].amount, '1 Stk.');
  assert.equal(clean[0].shelfLifeDays, 14);
  assert.equal(clean[0].priceEur, 0);
});

test('parseSimpleReceiptTextLines extracts store, items, and exact checksum status', () => {
  const res = parseSimpleReceiptTextLines(
    'LIDL\nBio Bananen  1,99 B\nVollmilch 1L  1,29 B\nPfand  0,25 A\nSUMME EUR  3,28'
  );
  assert.equal(res.store, 'LIDL');
  assert.equal(res.items.length, 2);
  assert.equal(res.printedTotalEur, 3.28);
  assert.equal(res.checksumStatus, 'matched');
});

test('resolveReceiptPurchaseIso anchors freshness to receipt date and rejects future/invalid dates', () => {
  const twoDaysAgo = resolveReceiptPurchaseIso('2026-12-22', '2026-12-24');
  assert.equal(twoDaysAgo.purchaseIso, '2026-12-22');
  assert.equal(twoDaysAgo.usedReceiptDate, true);
  assert.equal(twoDaysAgo.daysAgo, 2);

  const germanFmt = resolveReceiptPurchaseIso('21.12.2026', '2026-12-24');
  assert.equal(germanFmt.purchaseIso, '2026-12-21');
  assert.equal(germanFmt.daysAgo, 3);

  const future = resolveReceiptPurchaseIso('2026-12-29', '2026-12-24');
  assert.equal(future.purchaseIso, '2026-12-24');
  assert.equal(future.usedReceiptDate, false);

  const invalid = resolveReceiptPurchaseIso('2026-02-31', '2026-12-24');
  assert.equal(invalid.purchaseIso, '2026-12-24');
  assert.equal(invalid.usedReceiptDate, false);

  assert.match(formatReceiptAgeHint('2026-12-22', '2026-12-24') || '', /2 Tagen/);
});

test('parseSimpleReceiptTextLines assigns realistic garlic shelf life', () => {
  const res = parseSimpleReceiptTextLines('LIDL\nKnoblauch  0,99 B\nSUMME EUR  0,99');
  assert.equal(res.items.length, 1);
  assert.ok(res.items[0].shelfLifeDays >= 40, `expected garlic >= 40 days, got ${res.items[0].shelfLifeDays}`);
});
