import assert from 'node:assert/strict';
import test from 'node:test';

import { computeBoundedCanvasSize, RECEIPT_MAX_PIXELS, RECEIPT_MAX_SIDE } from './imageOrientation';
import { isOcrPayloadWithinLimit, mergeMultiPhotoOcrTexts } from './receiptOcrClient';
import { parseGermanReceiptText } from './receiptParser';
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
  assert.equal(isOcrPayloadWithinLimit(['a', 'b', 'c', 'd', 'e']), false);
  assert.equal(isOcrPayloadWithinLimit(['data:image/jpeg;base64,abc']), true);
  assert.equal(isOcrPayloadWithinLimit(['x'.repeat(1000)], 500), false);

  const merged = mergeMultiPhotoOcrTexts([
    'EDEKA\nVollmilch 1L 1,19 A\nButter 250g 1,99 A',
    'Butter 250g 1,99 A\nBanane 1kg 1,49 A\nSUMME 4,67',
  ]);
  assert.equal(merged.split('\n').filter((l) => l.includes('Butter')).length, 1);
  assert.ok(merged.includes('Banane 1kg 1,49 A'));
});


