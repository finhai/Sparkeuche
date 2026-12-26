import assert from 'node:assert/strict';
import test from 'node:test';

import { isReceiptNoiseLabel, sanitizeReceiptStoreLabel } from './domain';
import {
  buildReviewDraft,
  computeReceiptQualitySummary,
  createEmptyStagedItem,
  normalizeReviewInitialStore,
  prepareEntryForSaveOrCommit,
  recalculateReceiptTotals,
} from './scanReviewHelpers';

import {
  classifyPreviewScan,
  computeBoundedCanvasSize,
  computeBoundedReceiptSize,
  computeEnhancedThermalLum,
  detectDocumentBoundsFromPixels,
  detectTextOrientationAxisFromPixels,
  RECEIPT_MAX_HEIGHT,
  RECEIPT_MAX_PIXELS,
  RECEIPT_MAX_SIDE,
  RECEIPT_MAX_WIDTH,
} from './imageOrientation';
import {
  extractReceiptTextFromPdfBytes,
  hasPdfHeader,
  isPdfFile,
  reconstructLinesFromPdfTextItems,
} from './pdfReceipt';
import {
  formatWorkerErrorMessage,
  isOcrPayloadWithinLimit,
  mergeMultiPhotoOcrTexts,
  needsReceiptOcrRetry,
  parseTesseractTsvWordBoxes,
  pickBetterReceiptOcrCandidate,
  resetServerOcrCacheForTests,
  scoreParsedReceiptQuality,
  shouldTryServerReceiptOcr,
  withTimeout,
} from './receiptOcrClient';
import {
  hasReceiptTextCues,
  isLikelyGarbledOcrName,
  isReceiptParseComplete,
  isSuspiciousReceiptPrice,
  parseGermanReceiptText,
  reconstructLinesFromWordBoxes,
} from './receiptParser';
import { prepareOptimizedPlanContext, validateProposedPlanDays } from './plannerContext';
import { createInitialState, REFERENCE_TODAY_ISO } from './seedData';

test('parseGermanReceiptText extracts Edeka abbreviations, multi-line quantities, and excludes Pfand/bags/non-food', () => {
  const sampleEdeka = `
    E-Center Musterstadt
    Kasse 764, Kassiererin*in 3573
    G&G TOM.PASS. 500G          2,37 A
    3 x 0,79
    FRISCHM. 1L                 1,29 A
    2 x 1,49
    MOZZAR. 125G                2,98 A
    KAROTT.                     1,35 A
    0,450 kg x 2,99 EUR/kg
    SCHOKOL. VOLLMILCH          1,79 A
    TOIL.PAP. 8ER               3,49 B
    PFAND EINWEG                0,25 A
    PAPIERTUETE                 0,25 B
    SOFORTRABATT               -0,50 A
    SUMME EUR                   9,78
    GIROCARD KONTAKTLOS
  `;

  const parsed = parseGermanReceiptText(sampleEdeka);
  assert.equal(parsed.store, 'Edeka');
  assert.equal(parsed.isPaymentSlipOnly, false);
  assert.equal(parsed.confidence, 'high');
  assert.equal(parsed.printedTotalEur, 9.78);

  const names = parsed.items.map((it) => it.name);
  assert.ok(names.some((n) => n.includes('GUT&GÜNSTIG Passierte Tomaten')));
  assert.ok(names.some((n) => n.includes('Frischmilch')));
  assert.ok(names.some((n) => n.includes('Mozzarella')));
  assert.ok(names.some((n) => n.includes('Karotten')));
  assert.ok(!names.some((n) => n.toLowerCase().includes('pfand')));
  assert.ok(!names.some((n) => n.toLowerCase().includes('toilettenpapier')));

  const tomPass = parsed.items.find((it) => it.name.includes('Passierte Tomaten'));
  assert.equal(tomPass?.quantity, 3);
  const mozz = parsed.items.find((it) => it.name.includes('Mozzarella'));
  assert.equal(mozz?.quantity, 2);
  const karott = parsed.items.find((it) => it.name.includes('Karotten'));
  assert.equal(karott?.amount, '0,450 kg');

  assert.ok(parsed.cookingTotalEur > 0);
  assert.ok(parsed.snacksTotalEur >= 1.79);
  assert.ok(parsed.excludedNote.includes('Pfand/Leergut'));
  assert.ok(parsed.excludedNote.includes('Non-Food/Drogerie'));
});

test('parseGermanReceiptText infers store from Rewe ja! private label without explicit header', () => {
  const text = `
    ja! Basmatireis 1kg        2,29 A
    RBW Spagh. 500g            0,99 A
    SUMME EUR                  3,28
  `;
  const parsed = parseGermanReceiptText(text);
  assert.equal(parsed.store, 'Rewe');
  assert.equal(parsed.items.length, 2);
});

test('parseGermanReceiptText flags pure EC payment slips cleanly', () => {
  const slip = `
    KUNDE-BILLEG
    GIROCARD KONTAKTLOS
    TERMINAL-ID: 54120091
    VU-NUMMER: 882192
    AUTORISIERUNG ERFOLGT
    BETRAG EUR 18,67
  `;
  const parsed = parseGermanReceiptText(slip);
  assert.equal(parsed.isPaymentSlipOnly, true);
  assert.equal(parsed.items.length, 0);
});

test('prepareOptimizedPlanContext and validateProposedPlanDays enforce calendar locks, exclusions, and stocked pantry filtering', () => {
  const base = createInitialState();
  const lockedDate = base.mealPlan.days[1]?.dateIso || REFERENCE_TODAY_ISO;
  const ctxInput = {
    todayIso: REFERENCE_TODAY_ISO,
    mealPlan: base.mealPlan,
    inventory: base.inventory,
    offers: base.offers,
    preferences: {
      ...base.preferences,
      dislikes: 'Pilze',
    },
    excludedRules: [
      ...base.excludedRules,
      { id: 'excl-1', itemName: 'Champignons', mode: 'never' as const },
    ],
    calendarDays: [
      {
        dateIso: lockedDate,
        dayMode: 'eating_out' as const,
        skipStorageConsumption: true,
        servings: 0,
        servingsMode: 'cook_fresh_for_n' as const,
        note: 'Geburtstag auswärts',
      },
    ],
    cookedComponents: base.cookedComponents,
    userWish: 'schnell',
  };

  const compact = prepareOptimizedPlanContext(ctxInput);
  assert.ok(compact.urgentInventory.length > 0 && compact.urgentInventory.length <= 28);
  assert.equal(compact.lockedCalendarDays.length, 1);
  assert.equal(compact.lockedCalendarDays[0].dateIso, lockedDate);
  assert.ok(compact.activeExclusions.includes('Champignons'));
  assert.ok(compact.preScoredIdeas.length > 0);

  const firstStockedName = base.inventory.find((i) => i.quantity >= 1)?.name || 'Reis';
  const validated = validateProposedPlanDays(
    [
      {
        day: base.mealPlan.days[0].day,
        dateIso: base.mealPlan.days[0].dateIso,
        mealTitle: 'Cremige Champignons-Pfanne',
        prepTime: '20 Min.',
        servings: 2,
        estimatedCostEur: 3.5,
        storeHint: 'Rewe',
        usedFromPantry: ['Butter'],
        buyItems: ['Champignons', firstStockedName],
      },
      {
        day: base.mealPlan.days[1].day,
        dateIso: lockedDate,
        mealTitle: 'Lasagne',
        prepTime: '45 Min.',
        servings: 2,
        estimatedCostEur: 6.0,
        storeHint: 'Edeka',
        usedFromPantry: [],
        buyItems: ['Lasagneplatten'],
      },
    ],
    ctxInput
  );

  assert.ok(validated);
  // Day 0 hit excluded Champignons -> deterministically replaced
  assert.notEqual(validated[0].mealTitle, 'Cremige Champignons-Pfanne');
  // Day 1 is locked eating_out -> mealTitle and buyItems cleared
  assert.equal(validated[1].mealTitle, '');
  assert.deepEqual(validated[1].buyItems, []);
});

test('parseGermanReceiptText strips inline unit-price tails like 0,89 € x and classifies Mozzarella, Bacon, and Joghurt Eis cleanly', () => {
  const text = `
    Rewe
    Müller MÖZZARELLI 0,89 € x   1,78 A
    Müller Bacon 1,19 € x        2,38 A
    Joghurt Eis 470g             2,49 A
    SUMME EUR                    6,65
  `;
  const parsed = parseGermanReceiptText(text);
  const mozz = parsed.items.find((it) => it.name.toLowerCase().includes('mozzarella'));
  const bacon = parsed.items.find((it) => it.name.toLowerCase().includes('bacon'));
  const eis = parsed.items.find((it) => it.name.toLowerCase().includes('joghurt eis'));

  assert.equal(mozz?.name, 'Müller Mozzarella');
  assert.equal(mozz?.amount, '1 Stk.');
  assert.equal(mozz?.category, 'Kühlung (Milch/Fleisch/Tofu)');

  assert.equal(bacon?.name, 'Müller Bacon');
  assert.equal(bacon?.amount, '1 Stk.');
  assert.equal(bacon?.category, 'Kühlung (Milch/Fleisch/Tofu)');

  assert.equal(eis?.category, 'Tiefkühl');
  assert.equal(eis?.amount, '470 g');
});

test('parseGermanReceiptText cleanly separates sauces, drinks, meat, cookware, and drugstore non-food', () => {
  const text = `
    Edeka
    Geschälte Tomaten 400g      0,99 A
    Tomatensauce 350g            1,49 A
    Apfelsaft 1 l                1,29 A
    Schweinefilet 500g           4,99 A
    Kokosmilch 400ml             1,39 A
    Basmatireis 1kg              2,29 A
    Nuss-Nougat-Creme 400g       2,99 A
    Backpapier 30 Bogen          1,19 B
    Balea Duschgel 300ml         0,85 B
    SUMME EUR                    17,46
  `;
  const parsed = parseGermanReceiptText(text);
  const byName = (needle: string) =>
    parsed.items.find((it) => it.name.toLowerCase().includes(needle.toLowerCase()));

  assert.equal(byName('geschälte tomaten')?.category, 'Trocken & Konserven');
  assert.equal(byName('tomatensauce')?.category, 'Trocken & Konserven');
  assert.equal(byName('apfelsaft')?.category, 'Getränke');
  assert.equal(byName('schweinefilet')?.category, 'Kühlung (Milch/Fleisch/Tofu)');
  assert.equal(byName('kokosmilch')?.category, 'Asia / Spezial');
  assert.equal(byName('basmatireis')?.category, 'Trocken & Konserven');
  assert.equal(byName('nuss-nougat-creme')?.category, 'Snacks & Süßes');
  assert.equal(byName('backpapier'), undefined);
  assert.equal(byName('duschgel'), undefined);
  assert.ok(parsed.excludedNote.toLowerCase().includes('non-food'));
});

test('computeBoundedCanvasSize keeps narrow tall strips crisp while bounding mega-pixel mobile photos', () => {
  const tallStrip = computeBoundedCanvasSize(900, 3600, RECEIPT_MAX_SIDE, RECEIPT_MAX_PIXELS);
  assert.equal(tallStrip.height, RECEIPT_MAX_SIDE);
  assert.ok(tallStrip.width * tallStrip.height <= RECEIPT_MAX_PIXELS);

  const hugePortrait = computeBoundedCanvasSize(3024, 4032, RECEIPT_MAX_SIDE, RECEIPT_MAX_PIXELS);
  assert.ok(hugePortrait.width <= RECEIPT_MAX_SIDE && hugePortrait.height <= RECEIPT_MAX_SIDE);
  assert.ok(hugePortrait.width * hugePortrait.height <= RECEIPT_MAX_PIXELS + 4000);
});

test('isOcrPayloadWithinLimit and mergeMultiPhotoOcrTexts guard API limits and deduplicate overlap lines', () => {
  assert.equal(isOcrPayloadWithinLimit([]), false);
  assert.equal(isOcrPayloadWithinLimit(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']), true);
  assert.equal(isOcrPayloadWithinLimit(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']), false);
  assert.equal(isOcrPayloadWithinLimit(['data:image/jpeg;base64,abc']), true);
  assert.equal(isOcrPayloadWithinLimit(['x'.repeat(1000)], 500), false);

  const merged = mergeMultiPhotoOcrTexts([
    'EDEKA\nVollmilch 1L 1,19 A\nButter 250g 1,99 A',
    'Butter 250g 1,99 A\nBanane 1kg 1,49 A\nSUMME 4,67',
  ]);
  assert.equal(merged.split('\n').filter((l) => l.includes('Butter')).length, 1);
  assert.ok(merged.includes('Banane 1kg 1,49 A'));
});

function buildMinimalPdfBytes(contentLines: string[]): Uint8Array {
  const escapedOps = contentLines
    .map((line, idx) => {
      const y = 760 - idx * 18;
      const safe = line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
      return `BT /F1 11 Tf 40 ${y} Td (${safe}) Tj ET`;
    })
    .join('\n');
  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj\n',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
    `5 0 obj << /Length ${Buffer.byteLength(escapedOps, 'latin1')} >>\nstream\n${escapedOps}\nendstream\nendobj\n`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Uint8Array.from(Buffer.from(pdf, 'latin1'));
}

test('reconstructLinesFromPdfTextItems merges two-column supermarket rows across slight baseline Y jitter', () => {
  const lines = reconstructLinesFromPdfTextItems([
    { str: 'SUMME EUR', x: 40, y: 500, width: 55 },
    { str: '2,38', x: 240, y: 501.2, width: 22 },
    { str: '0,89 A', x: 240, y: 540.5, width: 32 },
    { str: 'G&G TOM.PASS. 500G', x: 40, y: 540, width: 110 },
    { str: 'REWE Markt GmbH', x: 40, y: 600, width: 95 },
  ]);

  assert.deepEqual(lines, [
    'REWE Markt GmbH',
    'G&G TOM.PASS. 500G 0,89 A',
    'SUMME EUR 2,38',
  ]);
});

test('hasPdfHeader, isPdfFile, and extractReceiptTextFromPdfBytes parse German PDF eBon bytes end-to-end', async () => {
  const pdfBytes = buildMinimalPdfBytes([
    'REWE Markt GmbH',
    'ja! Passierte Tomaten 500g   0,89 A',
    'Haferdrink Barista 1L         1,49 A',
    'SUMME EUR                     2,38',
  ]);
  assert.equal(hasPdfHeader(pdfBytes), true);
  assert.equal(hasPdfHeader(new Uint8Array([0xef, 0xbb, 0xbf, ...pdfBytes.slice(0, 10)])), true);
  assert.equal(hasPdfHeader(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])), false);
  assert.equal(isPdfFile({ name: 'rewe-ebon.PDF', type: '' }), true);
  assert.equal(isPdfFile({ name: 'foto.jpg', type: 'image/jpeg' }), false);

  const extracted = await extractReceiptTextFromPdfBytes(pdfBytes);
  assert.equal(extracted.pageCount, 1);
  assert.ok(extracted.text.includes('REWE Markt GmbH'));

  const parsed = parseGermanReceiptText(extracted.text);
  assert.equal(parsed.store, 'Rewe');
  assert.equal(parsed.printedTotalEur, 2.38);
  assert.equal(parsed.items.length, 2);
});

test('withTimeout resolves fast promises and rejects stalled promises cleanly', async () => {
  const ok = await withTimeout(Promise.resolve('fertig'), 200, 'Timeout');
  assert.equal(ok, 'fertig');

  await assert.rejects(
    withTimeout(new Promise(() => {}), 25, 'OCR hängt'),
    /OCR hängt/
  );
});

test('shouldTryServerReceiptOcr skips legacy /api/receipts/ocr in serverMode and formatWorkerErrorMessage extracts detail', () => {
  resetServerOcrCacheForTests();
  assert.equal(shouldTryServerReceiptOcr(true), false);
  assert.equal(shouldTryServerReceiptOcr(false), true);

  assert.equal(formatWorkerErrorMessage(new Error('WASM compilation blocked')), 'WASM compilation blocked');
  assert.equal(formatWorkerErrorMessage('Script error.'), 'Script error.');
  assert.equal(formatWorkerErrorMessage({ message: 'Failed to load core' }), 'Failed to load core');
  assert.match(formatWorkerErrorMessage(null), /Worker-Start fehlgeschlagen/);
});

test('computeEnhancedThermalLum darkens faint Blue4est ink while keeping paper background white', () => {
  assert.equal(computeEnhancedThermalLum(0.95), 255);
  assert.equal(computeEnhancedThermalLum(0.5), 0);
  const faintInk = computeEnhancedThermalLum(0.78);
  assert.ok(faintInk > 0 && faintInk < 110, `expected darkened ink < 110, got ${faintInk}`);
});

test('classifyPreviewScan classifies standard 3:4 mobile portrait capture as receipt', () => {
  const portrait3by4 = classifyPreviewScan('IMG_4021.jpg', 900, 1200, '');
  assert.equal(portrait3by4.scanType, 'receipt');

  const landscapeShot = classifyPreviewScan('IMG_4022.jpg', 1200, 900, '');
  assert.equal(landscapeShot.scanType, 'product');
});

test('pickBetterReceiptOcrCandidate selects candidate with more parsed items over noisy longer raw text', () => {
  const weakLong = parseGermanReceiptText('Kasse 1 Terminal XY\nGirocard\nAutorisierung\nBeleg');
  const richClean = parseGermanReceiptText('REWE\nVollmilch 1L 1,19 A\nButter 250g 1,99 A\nSUMME EUR 3,18');

  const picked = pickBetterReceiptOcrCandidate([
    { parsed: weakLong, rawText: 'x'.repeat(300) },
    { parsed: richClean, rawText: 'REWE Vollmilch Butter' },
  ]);
  assert.equal(picked.parsed.items.length, 2);
  assert.ok(
    scoreParsedReceiptQuality(picked.parsed, picked.rawText) >
      scoreParsedReceiptQuality(weakLong, 'x'.repeat(300))
  );
});

test('hasReceiptTextCues detects blurry receipts even without parsed items and avoids false positives on product labels', () => {
  assert.equal(hasReceiptTextCues('EDEKA Markt\nVollmilch\nButter\nSUMME EUR\nMwSt 7%'), true);
  assert.equal(hasReceiptTextCues('G&G Haferdrink 1,49 A\nTomatenmark 0,89 A'), true);
  assert.equal(hasReceiptTextCues('Kasse 2\nBeleg-Nr 4123\nPfand 0,25'), true);

  assert.equal(hasReceiptTextCues('ZEWA Wisch & Weg\nSaugstarke Küchentücher 4x45 Blatt'), false);
  assert.equal(hasReceiptTextCues('Barilla Spaghetti Nr. 5\n500 g Hartweizengrieß'), false);
  assert.equal(hasReceiptTextCues('Oatly Barista Edition\nHaferdrink 1 Liter'), false);
});

test('parseGermanReceiptText handles trailing euro symbols, unspaced tax codes, and OCR-spaced decimals', () => {
  const raw = [
    'REWE Markt GmbH',
    'JA! Vollmilch 3,5% 1,19A',
    'Bio Bananen 2,49 € *',
    'Kerrygold Butter 1, 29 B',
    'SUMME EUR 4,97',
  ].join('\n');

  const parsed = parseGermanReceiptText(raw);
  assert.equal(parsed.store, 'Rewe');
  assert.equal(parsed.printedTotalEur, 4.97);
  assert.equal(parsed.items.length, 3);
  assert.equal(parsed.items[0]?.priceEur, 1.19);
  assert.equal(parsed.items[1]?.priceEur, 2.49);
  assert.equal(parsed.items[2]?.priceEur, 1.29);
});

test('parseGermanReceiptText recovers Tesseract dropped commas on tax-flagged prices and glued SUMMEEUR without false integer positives', () => {
  const ocrOut = 'REWEMarkt\n\nVollmilch 119 A\nBananen 1.9 A\nWasser 500\nSUMMEEUR2.68\n';
  const parsed = parseGermanReceiptText(ocrOut, { engine: 'ocr_deterministic' });

  assert.equal(parsed.store, 'Rewe');
  assert.equal(parsed.printedTotalEur, 2.68);
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.items[0]?.priceEur, 1.19);
  assert.equal(parsed.items[1]?.priceEur, 1.9);
});

test('parseGermanReceiptText does not misclassify a full receipt with Girocard footer and MwSt as payment slip when 0 items match', () => {
  const longGarbledReceipt = [
    'REWE Markt GmbH',
    ...Array.from({ length: 24 }, (_, idx) => `Unleserliche Bonzeile Nummer ${idx + 1} mit Extra Text`),
    'SUMME EUR 24,50',
    'MwSt A 7% 1,60',
    'GIROCARD KONTAKTLOS',
    'TERMINAL-ID 54120091',
    'Autorisierung erfolgt',
  ].join('\n');

  const parsed = parseGermanReceiptText(longGarbledReceipt, { engine: 'ocr_deterministic' });
  assert.equal(parsed.items.length, 0);
  assert.equal(parsed.isPaymentSlipOnly, false);
  assert.equal(parsed.printedTotalEur, 24.5);
});

test('parseGermanReceiptText pairs 2-line split item+price rows and strips OCR tax glyph 8/4', () => {
  const ocrSplit = [
    'EDEKA Markt',
    'JA! Vollmilch 1L',
    '1,19 8',
    'Barilla Spaghetti 500g',
    '1,79 A',
    'SUMME EUR 2,98',
  ].join('\n');

  const parsed = parseGermanReceiptText(ocrSplit, { engine: 'ocr_deterministic' });
  assert.equal(parsed.store, 'Edeka');
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.items[0]?.name, 'JA! Vollmilch 1 l');
  assert.equal(parsed.items[0]?.priceEur, 1.19);
  assert.equal(parsed.items[1]?.name, 'Barilla Spaghetti 500 g');
  assert.equal(parsed.items[1]?.priceEur, 1.79);
});

test('computeBoundedReceiptSize preserves readable 1280px width on long tall receipts instead of crushing to 1600px height', () => {
  const longReceipt = computeBoundedReceiptSize(1800, 5400);
  assert.equal(longReceipt.width, RECEIPT_MAX_WIDTH);
  assert.equal(longReceipt.height, 3840);

  const superLong = computeBoundedReceiptSize(2000, 9000);
  assert.ok(superLong.height <= RECEIPT_MAX_HEIGHT);
  assert.ok(superLong.width >= 950);
});

test('isReceiptParseComplete rejects sparse 1-2 item matches out of many lines so server Vision fallback triggers', () => {
  const sparseCloseUp = [
    'EDEKA Center',
    'Müller Joghurt 150g 0,49 A',
    'Barilla Spaghett...',
    'Garbled Zeile ohne Preis 3',
    'Garbled Zeile ohne Preis 4',
    'Garbled Zeile ohne Preis 5',
    'Garbled Zeile ohne Preis 6',
    'Garbled Zeile ohne Preis 7',
    'Garbled Zeile ohne Preis 8',
    'Kerrygold Butter 1,99 A',
  ].join('\n');
  const sparseParsed = parseGermanReceiptText(sparseCloseUp, { engine: 'ocr_deterministic' });
  assert.equal(sparseParsed.items.length, 2);
  assert.equal(sparseParsed.confidence, 'low');
  assert.equal(isReceiptParseComplete(sparseParsed, sparseCloseUp), false);

  const cleanShort = ['REWE Markt', 'Vollmilch 1L 1,19 A', 'Butter 250g 1,99 A', 'SUMME EUR 3,18'].join('\n');
  const cleanParsed = parseGermanReceiptText(cleanShort, { engine: 'ocr_deterministic' });
  assert.equal(cleanParsed.confidence, 'high');
  assert.equal(isReceiptParseComplete(cleanParsed, cleanShort), true);
});

test('reconstructLinesFromWordBoxes and parseTesseractTsvWordBoxes stitch two-column receipt rows cleanly', () => {
  const header = 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext';
  const rows = [
    '5\t1\t1\t1\t1\t1\t40\t100\t140\t22\t94\tREWE',
    '5\t1\t1\t1\t1\t2\t190\t101\t80\t22\t92\tMarkt',
    '5\t1\t1\t1\t2\t1\t42\t150\t120\t22\t90\tVollmilch',
    '5\t1\t1\t1\t2\t2\t170\t150\t30\t22\t91\t1L',
    '5\t1\t2\t1\t1\t1\t460\t156\t55\t22\t89\t1,19',
    '5\t1\t2\t1\t1\t2\t520\t156\t18\t22\t88\tA',
  ];
  const boxes = parseTesseractTsvWordBoxes([header, ...rows].join('\n'));
  assert.equal(boxes.length, 6);
  const lines = reconstructLinesFromWordBoxes(boxes);
  assert.deepEqual(lines, ['REWE Markt', 'Vollmilch 1L 1,19 A']);
  const parsed = parseGermanReceiptText(lines.join('\n'), { engine: 'ocr_deterministic' });
  assert.equal(parsed.store, 'Rewe');
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0]?.priceEur, 1.19);
});

test('parseGermanReceiptText does not misclassify tax/Brutto/UID/Bezahlung receipt footers as payment-slip-only', () => {
  const realReceiptNoisy = [
    'BBB BB',
    'Crry-y-St.35 5986',
    '5,50 Brutto 5.50',
    'UID Nr.: DE355994459',
    'TSE-Signatur AbCDefGhIjKlMnOpQrStUvWxYz1234',
    'Bezahlung BAR / EC',
  ].join('\n');
  const parsed = parseGermanReceiptText(realReceiptNoisy, { engine: 'ocr_deterministic' });
  assert.equal(parsed.isPaymentSlipOnly, false);
});

test('isLikelyGarbledOcrName and isSuspiciousReceiptPrice flag screenshot gibberish while allowing real German groceries', () => {
  for (const bad of ['FCYANASALAT BIO', 'K-FEEORINK Caplic', 'JEHNLERMCHEN', 'Crry-y-St.35', 'V0LLM1LCH']) {
    assert.equal(isLikelyGarbledOcrName(bad), true, `Expected garbled: ${bad}`);
  }
  for (const good of [
    'Vollmilch 1L',
    'Bio Erdbeeren',
    'Rindfleisch',
    'Senfglas',
    'Lachsfilet',
    'Champignons',
    'Kichererbsen',
    'Mozzarella',
    'GUT&GÜNSTIG Passierte Tomaten',
  ]) {
    assert.equal(isLikelyGarbledOcrName(good), false, `Expected valid: ${good}`);
  }

  assert.equal(isSuspiciousReceiptPrice(50, [5.5, 0.49, 50], null), true);
  assert.equal(isSuspiciousReceiptPrice(0.49, [5.5, 0.49, 50], null), false);

  const garbledReceipt = [
    'EDEKA Center',
    'FCYANASALAT BIO 5,50 A',
    'K-FEEORINK Caplic 0,49 A',
    'JEHNLERMCHEN 50,00 A',
  ].join('\n');
  const parsed = parseGermanReceiptText(garbledReceipt, { engine: 'ocr_deterministic' });
  assert.equal(parsed.confidence, 'low');
  assert.equal(isReceiptParseComplete(parsed, garbledReceipt), false);
});

test('detectDocumentBoundsFromPixels detects receipt paper bounds, flags too_far, and rejects low-contrast flat frames', () => {
  const makeSyntheticFrame = (w: number, h: number, rect?: { x0: number; y0: number; x1: number; y1: number }) => {
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const inside = rect && x >= rect.x0 && x <= rect.x1 && y >= rect.y0 && y <= rect.y1;
        const val = inside ? (x % 7 === 0 && y % 9 === 0 ? 55 : 228) : 34;
        const idx = (y * w + x) * 4;
        rgba[idx] = val;
        rgba[idx + 1] = val;
        rgba[idx + 2] = val;
        rgba[idx + 3] = 255;
      }
    }
    return rgba;
  };

  // Well-framed receipt (~65% frame width)
  const goodFrame = makeSyntheticFrame(120, 160, { x0: 21, y0: 14, x1: 99, y1: 146 });
  const goodDet = detectDocumentBoundsFromPixels(goodFrame, 120, 160, { mode: 'receipt', externalSharpnessScore: 12 });
  assert.equal(goodDet.found, true);
  assert.equal(goodDet.quality, 'good');
  assert.ok(goodDet.fillWidthRatio >= 0.5 && goodDet.fillWidthRatio <= 0.8);

  // Far-away receipt (~28% frame width) -> too_far
  const farFrame = makeSyntheticFrame(120, 160, { x0: 43, y0: 25, x1: 77, y1: 135 });
  const farDet = detectDocumentBoundsFromPixels(farFrame, 120, 160, { mode: 'receipt', externalSharpnessScore: 12 });
  assert.equal(farDet.found, true);
  assert.equal(farDet.quality, 'too_far');

  // Uniform dark frame -> low_contrast, not found
  const darkFrame = makeSyntheticFrame(120, 160);
  const darkDet = detectDocumentBoundsFromPixels(darkFrame, 120, 160, { mode: 'receipt', externalSharpnessScore: 12 });
  assert.equal(darkDet.found, false);
  assert.equal(darkDet.quality, 'low_contrast');
});

test('parseGermanReceiptText accurately parses the Shkelqim Lumi oHG receipt upright with exact sum, date, categories, and multiplier', () => {
  const uprightText = `
    Shkelqim Lumi oHG
    Carl-Wery-Str. 35
    5 9 8 6
    UID Nr.: DE355994459
    EUR
    ROMANASALAT BIO        1,49 B
    KAFFEDRINK CAPUC       0,75 B
    GRIESSP.M. ZIMT        0,98 B
    2 Stk x 0,49
    WEIZENMEHL T550        1,19 B
    GLUEHWUERMCHEN         1,09 B
    SUMME            EUR   5,50
    Geg. Mastercard  EUR   5,50
    * * Kundenbeleg * *
    Datum:       17.12.2026
    Uhrzeit:     14:14:17 Uhr
    Beleg-Nr.    1664
    Trace-Nr.    178486
    Bezahlung
    Contactless
    DEBIT MASTERCARD
    Zahlung erfolgt
    Approved
    Betrag EUR             5,50
    Steuer %  Netto  Steuer  Brutto
    B= 7,0%   5,14   0,36    5,50
    Gesamtbetrag 5,14 0,36   5,50
  `;

  const parsed = parseGermanReceiptText(uprightText, { engine: 'ocr_deterministic' });
  assert.equal(parsed.store, 'Shkelqim Lumi oHG');
  assert.equal(parsed.receiptDateIso, '2026-12-17');
  assert.equal(parsed.printedTotalEur, 5.5);
  assert.equal(parsed.parsedItemsTotalEur, 5.5);
  assert.equal(parsed.items.length, 5);
  assert.equal(parsed.confidence, 'high');
  assert.equal(isReceiptParseComplete(parsed, uprightText), true);
  assert.equal(needsReceiptOcrRetry(parsed, uprightText), false);

  const salad = parsed.items.find((i) => i.name.includes('Romanasalat'));
  assert.ok(salad, 'Expected Romanasalat Bio');
  assert.equal(salad.category, 'Frisch & Gemüse');
  assert.equal(salad.priceEur, 1.49);

  const coffee = parsed.items.find((i) => i.name.includes('Kaffeedrink'));
  assert.ok(coffee, 'Expected Kaffeedrink Cappuccino');
  assert.equal(coffee.category, 'Getränke');
  assert.equal(coffee.priceEur, 0.75);

  const griess = parsed.items.find((i) => i.name.includes('Grießpudding'));
  assert.ok(griess, 'Expected Grießpudding mit Zimt');
  assert.equal(griess.quantity, 2);
  assert.equal(griess.priceEur, 0.98);

  const flour = parsed.items.find((i) => i.name.includes('WEIZENMEHL'));
  assert.ok(flour, 'Expected WEIZENMEHL T550');
  assert.equal(flour.category, 'Trocken & Konserven');
  assert.equal(flour.priceEur, 1.19);

  const worms = parsed.items.find((i) => i.name.includes('Glühwürmchen'));
  assert.ok(worms, 'Expected Glühwürmchen');
  assert.equal(worms.category, 'Snacks & Süßes');
  assert.equal(worms.priceEur, 1.09);
});

test('sideways garbled OCR ("SE 7 ER 5,50") drops corrupted total item, triggers rotation retry, and loses to upright candidate', () => {
  const sidewaysGarbled = `
    hkelaim Lumi oHG
    Car)-Hery-Str. 35
    UID N
    GRIESSP. M. Zimt       0,98
    RONANASALAT BIO        1,49
    SE 7 ER                5,50
  `;
  const parsedSideways = parseGermanReceiptText(sidewaysGarbled, { engine: 'ocr_deterministic' });
  assert.ok(
    !parsedSideways.items.some((it) => /\bSE\b.*ER/i.test(it.name)),
    'Expected corrupted "SE 7 ER" total line to be excluded from items'
  );
  assert.equal(parsedSideways.printedTotalEur, 5.5);
  assert.equal(parsedSideways.parsedItemsTotalEur, 2.47);
  assert.equal(isReceiptParseComplete(parsedSideways, sidewaysGarbled), false);
  assert.equal(needsReceiptOcrRetry(parsedSideways, sidewaysGarbled), true);
  assert.ok(!parsedSideways.store.includes('UID'), 'Store label must not merge UID header');
  assert.ok(!parsedSideways.store.includes('Car)'), 'Store label must not merge mangled street line');

  const uprightClean = parseGermanReceiptText(`
    Shkelqim Lumi oHG
    ROMANASALAT BIO        1,49 B
    KAFFEDRINK CAPUC       0,75 B
    GRIESSP.M. ZIMT        0,98 B
    2 Stk x 0,49
    WEIZENMEHL T550        1,19 B
    GLUEHWUERMCHEN         1,09 B
    SUMME EUR              5,50
    Datum: 17.12.2026
  `);
  const best = pickBetterReceiptOcrCandidate([
    { parsed: parsedSideways, rawText: sidewaysGarbled },
    { parsed: uprightClean, rawText: 'upright' },
  ]);
  assert.equal(best.parsed.items.length, 5);
  assert.equal(best.parsed.parsedItemsTotalEur, 5.5);
  assert.ok(
    scoreParsedReceiptQuality(uprightClean, 'upright') >
      scoreParsedReceiptQuality(parsedSideways, sidewaysGarbled)
  );
});

test('parseGermanReceiptText drops OCR VAT row "8 7,0% 5.4 We 5,50", truncated "Bra 5,50", trims merchant noise, and forces LLM fallback', () => {
  const brokenScreenshotOcr = `
    V Shkelgim Lumi /
    GLUEHWUERMCHEN         1,09 B
    SUMME            EUR   5,50
    Bra                    5,50
    8 7,0% 5.4 We          5,50
    B= 7,0%  5,14  0,36    5,50
  `;
  const parsed = parseGermanReceiptText(brokenScreenshotOcr, { engine: 'ocr_deterministic' });
  assert.equal(parsed.store, 'Shkelgim Lumi');
  assert.equal(parsed.printedTotalEur, 5.5);
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].name, 'Glühwürmchen');
  assert.equal(parsed.items[0].priceEur, 1.09);
  assert.equal(parsed.confidence, 'low');
  assert.equal(isReceiptParseComplete(parsed, brokenScreenshotOcr), false);
  assert.equal(needsReceiptOcrRetry(parsed, brokenScreenshotOcr), true);
});

test('parseGermanReceiptText keeps food items with fat/cocoa percentages and honors Zwischensumme without dropping later items', () => {
  const text = `
    REWE Markt
    H-Milch 1,5%           1,19 A
    Vollmilch 3,5%         1,35 A
    Saure Sahne 10%        0,89 A
    Zwischensumme          3,43
    Schokolade 70%         1,99 B
    SUMME EUR              5,42
    Geg. Mastercard        5,42
    B= 7,0% 3,21 0,22      3,43
    A= 19,0% 1,67 0,32     1,99
    Extra Postfooter Row   9,99
  `;
  const parsed = parseGermanReceiptText(text, { engine: 'deterministic_text' });
  assert.equal(parsed.store, 'Rewe');
  assert.equal(parsed.items.length, 4);
  assert.equal(parsed.parsedItemsTotalEur, 5.42);
  assert.equal(parsed.printedTotalEur, 5.42);
  assert.equal(parsed.confidence, 'high');
  assert.equal(parsed.items.some((i) => i.name.includes('Extra Postfooter')), false);
});

test('detectTextOrientationAxisFromPixels distinguishes horizontal vs 90°-rotated vertical text lines', () => {
  const makeTextLike = (w: number, h: number, vertical: boolean) => {
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const inside = x >= 12 && x < w - 12 && y >= 12 && y < h - 12;
        const coord = vertical ? x : y;
        const isInkRow = inside && coord % 8 >= 2 && coord % 8 <= 4;
        const val = isInkRow ? 40 : 235;
        const idx = (y * w + x) * 4;
        rgba[idx] = val;
        rgba[idx + 1] = val;
        rgba[idx + 2] = val;
        rgba[idx + 3] = 255;
      }
    }
    return rgba;
  };

  const horiz = detectTextOrientationAxisFromPixels(makeTextLike(120, 160, false), 120, 160);
  const vert = detectTextOrientationAxisFromPixels(makeTextLike(120, 160, true), 120, 160);
  assert.equal(horiz.axis, 'horizontal');
  assert.equal(vert.axis, 'vertical');
});

test('detectDocumentBoundsFromPixels keeps full long receipt height across a dark fold/crease and warns on top/bottom clipping', () => {
  const w = 120;
  const h = 160;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    const isCrease = y >= 72 && y <= 81; // 10px (~6.25%) dark fold across the middle of the receipt
    for (let x = 0; x < w; x += 1) {
      const insidePaper = x >= 24 && x <= 96 && y >= 10 && y <= 150;
      const val = !insidePaper ? 30 : isCrease ? 45 : x % 7 === 0 && y % 6 === 0 ? 60 : 230;
      const idx = (y * w + x) * 4;
      rgba[idx] = val;
      rgba[idx + 1] = val;
      rgba[idx + 2] = val;
      rgba[idx + 3] = 255;
    }
  }
  const det = detectDocumentBoundsFromPixels(rgba, w, h, { mode: 'receipt', externalSharpnessScore: 12 });
  assert.equal(det.found, true);
  assert.ok(det.box !== null);
  assert.ok(det.box.y <= 90, `Expected box top near 63 (10/160), got ${det.box.y}`);
  assert.ok(det.box.y + det.box.h >= 910, `Expected box bottom near 940 (150/160), got ${det.box.y + det.box.h}`);

  // Receipt touching top & bottom edges -> clipped warning mentioning top/bottom
  const clippedRgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const inside = x >= 22 && x <= 98;
      const val = inside ? (x % 7 === 0 && y % 8 === 0 ? 55 : 230) : 30;
      const idx = (y * w + x) * 4;
      clippedRgba[idx] = val;
      clippedRgba[idx + 1] = val;
      clippedRgba[idx + 2] = val;
      clippedRgba[idx + 3] = 255;
    }
  }
  const clippedDet = detectDocumentBoundsFromPixels(clippedRgba, w, h, { mode: 'receipt', externalSharpnessScore: 12 });
  assert.equal(clippedDet.found, true);
  assert.equal(clippedDet.clippedEdges.top, true);
  assert.equal(clippedDet.clippedEdges.bottom, true);
  assert.equal(clippedDet.quality, 'clipped');
  assert.match(clippedDet.hint, /oben\/unten/i);
});

test('detectDocumentBoundsFromPixels ignores keyboard and wood desk edge across empty gaps and warns when receipt lies sideways', () => {
  const w = 160;
  const h = 120; // 4:3 landscape sensor frame like 1920x1440
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let val = 36; // dark desk mat
      if (y < 24) {
        val = (x % 12 < 8 && y % 8 < 5) ? 115 : 42; // gray keyboard at top
      } else if (y >= 52 && y <= 84) {
        val = (x % 6 === 0 && y % 5 === 0) ? 70 : 228; // sideways white receipt across middle
      } else if (y >= 112) {
        val = 148; // wood desk border at bottom
      }
      const idx = (y * w + x) * 4;
      rgba[idx] = val;
      rgba[idx + 1] = val;
      rgba[idx + 2] = val;
      rgba[idx + 3] = 255;
    }
  }
  const det = detectDocumentBoundsFromPixels(rgba, w, h, { mode: 'receipt', externalSharpnessScore: 12 });
  assert.equal(det.found, true);
  assert.ok(det.box !== null);
  assert.ok(det.box.y >= 380, `Should not jump up onto keyboard (y=${det.box.y})`);
  assert.ok(det.box.y + det.box.h <= 760, `Should not stretch down to desk edge (bottom=${det.box.y + det.box.h})`);
  assert.equal(det.quality, 'clipped');
  assert.match(det.hint, /quer/i);
});

test('garbled OCR store fragments like "A A öl ES 7" are rejected while valid stores stay intact', () => {
  assert.equal(isReceiptNoiseLabel('A A öl ES 7'), true);
  assert.equal(isReceiptNoiseLabel('X Y z'), true);
  assert.equal(isReceiptNoiseLabel('B 8 1'), true);
  assert.equal(sanitizeReceiptStoreLabel('A A öl ES 7', '', []), 'Unbekannter Markt');

  // Canonical stores & real merchants must stay intact
  assert.equal(sanitizeReceiptStoreLabel('dm', '', []), 'dm');
  assert.equal(sanitizeReceiptStoreLabel('Hit', '', []), 'Hit');
  assert.equal(sanitizeReceiptStoreLabel('Go Asia', '', []), 'Go Asia');
  assert.equal(sanitizeReceiptStoreLabel('Rewe', '', []), 'Rewe');
  assert.equal(sanitizeReceiptStoreLabel('Edeka', '', []), 'Edeka');
  assert.equal(sanitizeReceiptStoreLabel('Shkelqim Lumi oHG', '', []), 'Shkelqim Lumi oHG');
  assert.equal(isReceiptNoiseLabel('Shkelqim Lumi oHG'), false);

  // Header parsing skips "A A öl ES 7" noise line
  const parsed = parseGermanReceiptText('A A öl ES 7\nTomaten 500g   1,99 A\nSUMME 1,99');
  assert.equal(parsed.store, 'Unbekannter Markt');
});

test('scanReviewHelpers sanitize garbled store pre-fill, recalculate totals, and drop blank rows on save/commit', () => {
  const noisyEntry = {
    id: 'scan-1',
    scanType: 'receipt' as const,
    sourceLabel: 'A A öl ES 7',
    createdAt: '2026-12-18',
    items: [
      {
        name: 'Vollmilch',
        quantity: 2,
        amount: '1 l',
        category: 'Kühlung (Milch/Fleisch/Tofu)' as const,
        shelfLifeDays: 7,
        priceEur: 2.38,
      },
      {
        name: 'Kartoffelchips',
        quantity: 1,
        amount: '175 g',
        category: 'Snacks & Süßes' as const,
        shelfLifeDays: 30,
        priceEur: 1.49,
      },
      {
        name: 'Bauernbrot',
        quantity: 1,
        amount: '500 g',
        category: 'Backwaren & Sonstiges' as const,
        shelfLifeDays: 4,
        priceEur: 2.2,
      },
    ],
    offers: [],
    cookingTotalEur: 0,
    snacksTotalEur: 0,
    otherFoodTotalEur: 0,
    excludedNote: '',
  };

  assert.equal(normalizeReviewInitialStore(noisyEntry), '');
  const draft = buildReviewDraft(noisyEntry);
  assert.equal(draft.sourceLabel, '');

  const totals = recalculateReceiptTotals(draft.items);
  assert.equal(totals.cookingTotalEur, 2.38);
  assert.equal(totals.snacksTotalEur, 1.49);
  assert.equal(totals.otherFoodTotalEur, 2.2);

  // Category vs item sum mismatch detected before syncing
  const beforeSync = computeReceiptQualitySummary(draft);
  assert.equal(beforeSync.hasTotalMismatch, true);
  assert.equal(beforeSync.itemsSumEur, 6.07);

  // Blank row added by "+ Position hinzufügen" is dropped cleanly on commit
  const withBlank = {
    ...draft,
    ...totals,
    sourceLabel: 'Rewe',
    items: [...draft.items, createEmptyStagedItem()],
  };
  const committed = prepareEntryForSaveOrCommit(withBlank);
  assert.equal(committed.sourceLabel, 'Rewe');
  assert.equal(committed.items.length, 3);
  assert.equal(committed.cookingTotalEur, 2.38);
  assert.equal(committed.snacksTotalEur, 1.49);
  assert.equal(committed.otherFoodTotalEur, 2.2);
});

test('parseGermanReceiptText rejects bare "ER 5,50" total fragments, fixes "Romanasalat BI" and "WETZENMEHL 1550", and keeps short real food words', () => {
  const screenshotOcr = `
    REWE Markt
    ER                     5,50
    Romanasalat BI         1,49
    WETZENMEHL 1550        1,09
  `;
  const parsed = parseGermanReceiptText(screenshotOcr, { engine: 'ocr_deterministic' });
  assert.equal(parsed.store, 'Rewe');
  assert.equal(parsed.items.length, 2, 'Bare "ER 5,50" must never become a grocery item');
  assert.equal(parsed.printedTotalEur, 5.5, 'Bare "ER 5,50" should be treated as printed total hint');
  assert.equal(parsed.items[0]?.name, 'Romanasalat BIO');
  assert.equal(parsed.items[0]?.priceEur, 1.49);
  assert.equal(parsed.items[1]?.name, 'WEIZENMEHL T550');
  assert.equal(parsed.items[1]?.priceEur, 1.09);
  assert.equal(parsed.confidence, 'low', '2,58 != 5,50 must keep confidence low');

  // Ensure garbled detector catches bare 2-letter OCR junk while keeping real German foods
  assert.equal(isLikelyGarbledOcrName('ER'), true);
  assert.equal(isLikelyGarbledOcrName('UR'), true);
  assert.equal(isLikelyGarbledOcrName('Ei'), false);
  assert.equal(isLikelyGarbledOcrName('Öl'), false);
  assert.equal(isLikelyGarbledOcrName('Tee'), false);
  assert.equal(isLikelyGarbledOcrName('Eis'), false);
});

test('computeEnhancedThermalLum preserves thin thermal strokes at norm=0.60 instead of crushing to pure black', () => {
  const midStroke = computeEnhancedThermalLum(0.6);
  assert.ok(midStroke > 0 && midStroke < 80, `Expected soft dark stroke > 0, got ${midStroke}`);
});

test('parseGermanReceiptText fixes GRIFSSP, NEIZENMEHL, clipped LUEHWUERMCHEN, and attaches multiplier to Grießpudding even with an unpriced or fused flour line', () => {
  const screenshotVariant = `
    REWE Markt
    ROMANASALAT BIO        1,49 B
    KAFFEDRINK Capuc       0,75 B
    GRIFSSP M Zimt         0,98 B
    NEIZENMEHL T550
    2 Stk x 0,49
    1,19 B
    LUEHWUERMCHEN          1,09 B
    SUMME            EUR   5,50
  `;
  const parsed = parseGermanReceiptText(screenshotVariant, { engine: 'ocr_deterministic' });
  assert.equal(parsed.items.length, 5);
  assert.equal(parsed.parsedItemsTotalEur, 5.5);
  assert.equal(parsed.items[0]?.name, 'Romanasalat BIO');
  assert.equal(parsed.items[0]?.category, 'Frisch & Gemüse');
  assert.equal(parsed.items[1]?.name, 'Kaffeedrink Cappuccino');
  assert.equal(parsed.items[1]?.category, 'Getränke');
  assert.equal(parsed.items[2]?.name, 'Grießpudding mit Zimt');
  assert.equal(parsed.items[2]?.quantity, 2, '2 Stk x 0,49 must attach to Grießpudding (0,98 €), not flour');
  assert.equal(parsed.items[2]?.priceEur, 0.98);
  assert.equal(parsed.items[3]?.name, 'WEIZENMEHL T550');
  assert.equal(parsed.items[3]?.quantity, 1, 'Flour must stay quantity 1');
  assert.equal(parsed.items[3]?.priceEur, 1.19);
  assert.equal(parsed.items[3]?.category, 'Trocken & Konserven');
  assert.equal(parsed.items[4]?.name, 'Glühwürmchen');
  assert.equal(parsed.items[4]?.category, 'Snacks & Süßes');
  assert.equal(parsed.items[4]?.priceEur, 1.09);

  // Also handle OCR fusing "2 x 0,49" directly onto the flour line
  const fusedVariant = `
    REWE Markt
    GRIFSSP M Zimt         0,98 B
    NEIZENMEHL T550 2 x 0,49
    1,19 B
    LUEHWUERMCHEN          1,09 B
  `;
  const parsedFused = parseGermanReceiptText(fusedVariant, { engine: 'ocr_deterministic' });
  assert.equal(parsedFused.items.length, 3);
  assert.equal(parsedFused.items[0]?.name, 'Grießpudding mit Zimt');
  assert.equal(parsedFused.items[0]?.quantity, 2);
  assert.equal(parsedFused.items[0]?.priceEur, 0.98);
  assert.equal(parsedFused.items[1]?.name, 'WEIZENMEHL T550');
  assert.equal(parsedFused.items[1]?.quantity, 1);
  assert.equal(parsedFused.items[1]?.priceEur, 1.19);
  assert.equal(parsedFused.items[2]?.name, 'Glühwürmchen');
  assert.equal(parsedFused.items[2]?.priceEur, 1.09);
});

test('parseGermanReceiptText rejects corrupted payment line "ee TR a CH En astercard E 5,50" and blocks 1-item garbage from completing OCR', () => {
  const sample = `
    REWE Markt
    ee TR a CH En astercard E 5,50
  `;
  const parsed = parseGermanReceiptText(sample, { engine: 'ocr_deterministic' });
  assert.equal(parsed.items.length, 0, 'Truncated Mastercard payment line must never become an item');
  assert.equal(parsed.printedTotalEur, 5.5, 'Payment line amount should still populate printedTotalEur');
  assert.equal(isReceiptParseComplete(parsed, sample), false);

  // Also ensure fragmented short-token noise is flagged even without payment words
  assert.equal(isLikelyGarbledOcrName('ee TR a CH En astercard E'), true);
  assert.equal(isLikelyGarbledOcrName('aa b C d foo E'), true);
  assert.equal(isLikelyGarbledOcrName('Grießpudding mit Zimt'), false);
  assert.equal(isLikelyGarbledOcrName('Tomaten in Saft'), false);

  // Even a hypothetical 1-item OCR parse with an unknown word and no printed total must not skip server fallback
  const unknownSingle = parseGermanReceiptText('Fooquxbar 5,50', { engine: 'ocr_deterministic' });
  assert.equal(isReceiptParseComplete(unknownSingle, 'Fooquxbar 5,50'), false);
});


