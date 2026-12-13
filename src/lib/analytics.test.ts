import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildExpensesCsv,
  buildInventoryCsv,
  buildQuarterlyReviewCsv,
  computeMonthlyAnalytics,
  computePantryAndKitchenStats,
  computeQuarterlyAnalytics,
  evaluateStapleRules,
  formatQuarterlyReviewMarkdown,
  getQuarterFromMonth,
  parseQuarterKey,
  shiftQuarterKey,
  shiftYearMonth,
} from './analytics.ts';
import { REFERENCE_TODAY_ISO, createInitialState } from './seedData.ts';

test('quarter and month helpers shift and parse accurately across year boundaries', () => {
  assert.equal(getQuarterFromMonth('2026-01').key, '2026-Q1');
  assert.equal(getQuarterFromMonth('2026-12').key, '2026-Q4');
  assert.deepEqual(parseQuarterKey('2026-Q3').months, ['2026-07', '2026-08', '2026-09']);
  assert.equal(shiftQuarterKey('2026-Q1', -1), '2025-Q4');
  assert.equal(shiftQuarterKey('2026-Q4', 1), '2027-Q1');
  assert.equal(shiftYearMonth('2026-01', -1), '2025-12');
  assert.equal(shiftYearMonth('2026-12', 1), '2027-01');
});

test('computeMonthlyAnalytics and computeQuarterlyAnalytics aggregate spending, savings, and Q-over-Q deltas', () => {
  const seed = createInitialState();
  const q4 = computeQuarterlyAnalytics(seed, '2026-Q4', REFERENCE_TODAY_ISO);
  assert.equal(q4.months.length, 3);
  assert.equal(q4.months[0].yearMonth, '2026-10');
  assert.equal(q4.months[2].yearMonth, '2026-12');
  assert.ok(q4.totalSpent > 0);
  assert.ok(q4.totalCombinedSavedEur > 0);
  assert.ok(q4.savingsRatePct > 0);
  assert.notEqual(q4.savedDeltaVsPrevEur, null);
  assert.ok(q4.storeLeaderboard.length > 0);

  const dec = computeMonthlyAnalytics(seed, '2026-12', REFERENCE_TODAY_ISO);
  assert.equal(dec.yearMonth, '2026-12');
  assert.ok(dec.totalCombinedSavedEur > 0);
  assert.equal(dec.savingsGoalEur, 65);
  assert.ok(dec.goalProgressPct > 0);
});

test('computePantryAndKitchenStats computes inventory value, waste rescue score, and location breakdown', () => {
  const seed = createInitialState();
  const stats = computePantryAndKitchenStats(seed, REFERENCE_TODAY_ISO);
  assert.equal(stats.totalItems, seed.inventory.length);
  assert.ok(stats.estimatedTotalValueEur > 0);
  assert.ok(stats.wasteRescueScore >= 0 && stats.wasteRescueScore <= 100);
  assert.ok(stats.byLocation.length > 0);
  assert.ok(stats.byCategory.length > 0);
  assert.ok(stats.activeOffersCount > 0);
});

test('evaluateStapleRules flags missing or low staple items accurately and respects zero quantities and household synonyms', () => {
  const seed = createInitialState();
  const customInventory = [
    ...seed.inventory,
    {
      id: 'inv-empty-shampoo',
      name: 'Balea Kokos Shampoo',
      quantity: 0,
      amount: '300 ml',
      category: 'Haushalt & Drogerie' as const,
      location: 'Bad' as const,
      expiresAt: '2028-01-01',
      shelfLifeDays: 365,
      status: 'Vorrat (haltbar)' as const,
      store: 'dm',
      addedAt: REFERENCE_TODAY_ISO,
      iconKey: 'shower_gel',
      photoVerified: false,
    },
    {
      id: 'inv-tp-stocked',
      name: 'Sanft&Sicher Klopapier 10er',
      quantity: 2,
      amount: '10 Rollen',
      category: 'Küche & Non-Food' as const,
      location: 'Abstellraum' as const,
      expiresAt: '2029-01-01',
      shelfLifeDays: 730,
      status: 'Vorrat (haltbar)' as const,
      store: 'dm',
      addedAt: REFERENCE_TODAY_ISO,
      iconKey: 'paper_rolls',
      photoVerified: false,
    },
  ];
  const statuses = evaluateStapleRules(
    [
      {
        id: 'st-knobi',
        name: 'Knoblauch',
        minQuantity: 1,
        defaultAmount: '1 Netz',
        category: 'Frisch & Gemüse',
        preferredStore: 'Penny',
        enabled: true,
      },
      {
        id: 'st-missing',
        name: 'Tahini',
        minQuantity: 1,
        defaultAmount: '1 Glas',
        category: 'Trocken & Konserven',
        preferredStore: 'Rewe',
        enabled: true,
      },
      {
        id: 'st-shampoo-zero',
        name: 'Shampoo',
        minQuantity: 1,
        defaultAmount: '300 ml',
        category: 'Haushalt & Drogerie',
        preferredStore: 'dm',
        preferredVariant: 'Balea Kokos Shampoo',
        enabled: true,
      },
      {
        id: 'st-tp-synonym',
        name: 'Toilettenpapier',
        minQuantity: 1,
        defaultAmount: '1 Packung',
        category: 'Küche & Non-Food',
        preferredStore: 'dm',
        enabled: true,
      },
    ],
    customInventory
  );
  const missingRule = statuses.find((s) => s.rule.id === 'st-missing');
  assert.ok(missingRule);
  assert.equal(missingRule.isLow, true);
  assert.equal(missingRule.currentQuantity, 0);

  const zeroShampooRule = statuses.find((s) => s.rule.id === 'st-shampoo-zero');
  assert.ok(zeroShampooRule);
  assert.equal(zeroShampooRule.isLow, true);
  assert.equal(zeroShampooRule.currentQuantity, 0);

  const tpRule = statuses.find((s) => s.rule.id === 'st-tp-synonym');
  assert.ok(tpRule);
  assert.equal(tpRule.isLow, false);
  assert.equal(tpRule.currentQuantity, 2);
});

test('CSV and Markdown exporters format quarterly reviews, expenses, and inventory cleanly', () => {
  const seed = createInitialState();
  const q4 = computeQuarterlyAnalytics(seed, '2026-Q4', REFERENCE_TODAY_ISO);
  const md = formatQuarterlyReviewMarkdown(q4);
  assert.match(md, /# SparKüche Quartalsbilanz — Q4 2026/);
  const qCsv = buildQuarterlyReviewCsv(q4);
  assert.match(qCsv, /Monat;Ausgaben \(EUR\)/);
  const expCsv = buildExpensesCsv(seed.expenses);
  assert.match(expCsv, /Datum;Markt\/Quelle;Kategorie;Betrag \(EUR\);Bereich;Notiz/);
  const invCsv = buildInventoryCsv(seed.inventory);
  assert.match(invCsv, /Name;Menge;Einheit\/Packung;Kategorie;Lagerort;Status;MHD;Markt;Preis \(EUR\);Bereich;Tags/);
});

test('computeQuarterlyAnalytics does not invent savings for empty quarters or empty prior months in an unfinished quarter', () => {
  const seed = createInitialState();
  const emptyState = {
    budgetLimits: seed.budgetLimits,
    expenses: [],
    receipts: [],
    cookedRecipes: [],
    savingsLog: [],
    preferences: seed.preferences,
  };

  const emptyQ4 = computeQuarterlyAnalytics(emptyState, '2026-Q4', '2026-12-13');
  assert.equal(emptyQ4.hasData, false);
  assert.equal(emptyQ4.isEstimate, true);
  assert.equal(emptyQ4.realizedSavedEur, 0);
  assert.equal(emptyQ4.estimatedQuarterSavedEur, 0);
  assert.equal(emptyQ4.budgetSavedEur, 0);
  assert.equal(emptyQ4.totalCombinedSavedEur, 0);
  assert.equal(emptyQ4.months[0].budgetSavedEur, 0);
  assert.equal(emptyQ4.months[1].budgetSavedEur, 0);

  const partialDecState = {
    ...emptyState,
    expenses: [
      {
        id: 'exp-dec-1',
        source: 'Aldi Süd',
        budgetCategory: 'Kochen & Grundnahrungsmittel' as const,
        amountEur: 45,
        spentAt: '2026-12-10',
        note: 'Wocheneinkauf',
      },
    ],
    savingsLog: [
      {
        id: 'sav-dec-1',
        dateIso: '2026-12-10',
        kind: 'offer_discount' as const,
        amountEur: 6.5,
        label: 'Angebote',
      },
    ],
  };

  const partialQ4 = computeQuarterlyAnalytics(partialDecState, '2026-Q4', '2026-12-13');
  assert.equal(partialQ4.hasData, true);
  assert.equal(partialQ4.monthsWithDataCount, 1);
  assert.equal(partialQ4.isEstimate, true);
  // Empty Oct & Nov must contribute 0 EUR, not full budget limits
  assert.equal(partialQ4.months[0].hasData, false);
  assert.equal(partialQ4.months[0].totalCombinedSavedEur, 0);
  assert.equal(partialQ4.months[1].hasData, false);
  assert.equal(partialQ4.months[1].totalCombinedSavedEur, 0);
  // Realized savings exclude unfinished-month budget projection, while estimatedQuarterSavedEur provides an approximation
  assert.equal(partialQ4.realizedSavedEur, 6.5);
  assert.ok(partialQ4.estimatedQuarterSavedEur > partialQ4.realizedSavedEur);
});

