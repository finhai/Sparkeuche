import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyInventoryCleanup,
  calculateBudgetPacing,
  calculateShoppingCostSummary,
  compactStateForDeviceCache,
  mergeShoppingItems,
  rankRescueRecipes,
} from './domain';
import { ApiError, buildApiError } from './api';
import { parseGermanReceiptText } from './receiptParser';
import {
  generateGuidedMealPlan,
  refreshMealPlanWithLiveData,
  replanSingleDay,
} from './smartPlanner';
import { applyMultiServingConsumption, deductFromStock } from './stock';
import { createInitialState, RECIPE_CATALOG, REFERENCE_TODAY_ISO } from './seedData';
import type {
  ExpenseEntry,
  InventoryItem,
  ShoppingItem,
  WeeklyOffer,
} from './types';

function buildHeavyStressFixtures(): {
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  shoppingList: ShoppingItem[];
  expenses: ExpenseEntry[];
} {
  const stores = ['Rewe', 'Edeka', 'Lidl', 'Aldi Süd', 'Penny', 'dm'];
  const cats: InventoryItem['category'][] = [
    'Frisch & Gemüse',
    'Kühlung (Milch/Fleisch/Tofu)',
    'Trocken & Konserven',
    'Tiefkühl',
    'Snacks & Süßes',
    'Getränke',
    'Haushalt & Drogerie',
  ];
  const statuses: InventoryItem['status'][] = [
    'Kritisch (1-2 Tage)',
    'Bald (diese Woche)',
    'Vorrat (haltbar)',
  ];

  const baseProducts = [
    'Haferdrink',
    'Vollmilch',
    'Passierte Tomaten',
    'Spaghetti',
    'Tomatenmark',
    'Basmatireis',
    'Eier',
    'Mozzarella',
    'Karotten',
    'Zwiebeln',
    'Knoblauch',
    'Kidneybohnen',
    'Kokosmilch',
    'Speisequark',
    'Olivenöl',
    'Vollkornbrot',
    'Butter',
    'Brokkoli',
    'Kichererbsen',
    'Toilettenpapier',
  ];

  const inventory: InventoryItem[] = [];
  for (let i = 0; i < 1200; i += 1) {
    const baseName = baseProducts[i % baseProducts.length];
    const variant = Math.floor(i / baseProducts.length);
    const hasOpenUnit = i % 3 === 0;
    inventory.push({
      id: `stress-inv-${i}`,
      name: i % 4 === 0 ? `${baseName} ${variant} Bio` : `${baseName} ${variant}`,
      quantity: (i % 4) + 1,
      amount: i % 2 === 0 ? '500 g' : '1 l',
      category: cats[i % cats.length],
      status: statuses[i % statuses.length],
      shelfLifeDays: (i % 30) + 1,
      expiresAt: '2026-12-20',
      iconKey: 'pantry_generic',
      photoVerified: true,
      addedAt: REFERENCE_TODAY_ISO,
      customImageDataUrl:
        i % 5 === 0 ? `data:image/jpeg;base64,${'A'.repeat(256)}` : '/product-photos/tomato_can.jpg',
      stock: {
        packSize: 500,
        packUnit: 'g',
        sealedCount: (i % 3) + 1,
        openUnits: hasOpenUnit
          ? [{ id: `open-${i}`, fillPercent: ((i % 4) + 1) * 20, remainingAmount: 250, unit: 'g' }]
          : [],
      },
    });
  }

  const offers: WeeklyOffer[] = [];
  for (let i = 0; i < 2000; i += 1) {
    const baseName = baseProducts[i % baseProducts.length];
    const store = stores[i % stores.length];
    const price = Math.round((0.59 + (i % 19) * 0.35) * 100) / 100;
    offers.push({
      id: `stress-off-${i}`,
      store,
      product: `${store} Aktion ${baseName} Nr.${i}`,
      price,
      originalPrice: Math.round((price * 1.35) * 100) / 100,
      unit: i % 2 === 0 ? '500 g' : '1 l',
      basePrice: `${(price * 2).toFixed(2).replace('.', ',')} €/kg`,
      validUntil: '2026-12-20',
      offerCategory: cats[i % cats.length] === 'Haushalt & Drogerie' ? 'Haushalt & Reinigung' : 'Kochen',
      weekKey: '2026-W50',
      imageUrl: i % 10 === 0 ? `data:image/png;base64,${'B'.repeat(256)}` : undefined,
    });
  }

  const shoppingList: ShoppingItem[] = [];
  for (let i = 0; i < 250; i += 1) {
    const baseName = baseProducts[i % baseProducts.length];
    shoppingList.push({
      id: `stress-shop-${i}`,
      item: `${baseName} ${i}`,
      baseItem: baseName.toLowerCase(),
      store: stores[i % stores.length],
      category: cats[i % cats.length],
      offerPrice: i % 2 === 0 ? 1.49 + (i % 7) * 0.3 : undefined,
      checked: i % 9 === 0,
    });
  }

  const expenses: ExpenseEntry[] = [];
  for (let i = 0; i < 300; i += 1) {
    expenses.push({
      id: `stress-exp-${i}`,
      source: stores[i % stores.length],
      amountEur: 1.5 + (i % 15) * 0.85,
      budgetCategory: 'Kochen & Grundnahrungsmittel',
      spentAt: `2026-12-${String((i % 28) + 1).padStart(2, '0')}`,
      note: `Bon #${i}`,
    });
  }

  return { inventory, offers, shoppingList, expenses };
}

test('heavy dataset stress: planning, live refresh, cleanup, basket comparison, rescue ranking, and caching stay fast and stable', () => {
  const baseState = createInitialState();
  const { inventory, offers, shoppingList, expenses } = buildHeavyStressFixtures();

  const tStart = performance.now();

  // 1. 14-day guided meal plan + live refresh + single-day replan against 1,200 inventory & 2,000 offers
  const plan = generateGuidedMealPlan({
    startDateIso: REFERENCE_TODAY_ISO,
    planDaysCount: 14,
    planBudgetEur: 95,
    calendarDays: baseState.calendarDays,
    inventory,
    offers,
    preferences: baseState.preferences,
    excludedRules: [],
    cookedComponents: baseState.cookedComponents,
    todayIso: REFERENCE_TODAY_ISO,
  });
  assert.equal(plan.days.length, 14);
  assert.ok(Number.isFinite(plan.estimatedTotalEur));

  const refreshed = refreshMealPlanWithLiveData(plan, {
    inventory,
    offers,
    preferences: baseState.preferences,
    todayIso: REFERENCE_TODAY_ISO,
  });
  assert.equal(refreshed.days.length, 14);
  assert.ok(Number.isFinite(refreshed.estimatedTotalEur));

  const replanned = replanSingleDay({
    mealPlan: refreshed,
    dayIndex: 2,
    inventory,
    offers,
    preferences: baseState.preferences,
    excludedRules: [],
    calendarDays: baseState.calendarDays,
    cookedComponents: baseState.cookedComponents,
    todayIso: REFERENCE_TODAY_ISO,
  });
  assert.ok(replanned.replacedDay);
  assert.equal(replanned.mealPlan.days.length, 14);

  // 2. Basket cost summary & cheaper offer matching across 250 items x 2,000 offers
  const summary = calculateShoppingCostSummary(
    shoppingList,
    offers,
    baseState.preferences.selectedStores
  );
  assert.ok(Number.isFinite(summary.totalKnownEur));
  assert.ok(summary.totalKnownEur > 0);
  assert.ok(summary.potentialSavingsEur >= 0);

  // 3. Deduplicated merge over 150 candidate items
  const merged = mergeShoppingItems(
    shoppingList,
    Array.from({ length: 150 }, (_, idx) => ({
      item: idx % 2 === 0 ? 'Leitungswasser' : `Neuzutat ${idx}`,
      store: 'Rewe',
    })),
    ['Tomatenmark']
  );
  assert.ok(merged.length > shoppingList.length);
  assert.ok(merged.every((m) => m.baseItem !== 'leitungswasser'));

  // 4. Rescue recipe ranking against 1,200 inventory items
  const rescue = rankRescueRecipes(
    RECIPE_CATALOG,
    inventory,
    baseState.preferences.diet,
    [],
    'tomate nudeln schnell',
    REFERENCE_TODAY_ISO,
    { prioritizeOpened: true }
  );
  assert.ok(rescue.length > 0);
  assert.ok(rescue.every((r) => Number.isFinite(r.score)));

  // 5. Inventory cleanup & repeated multi-serving stock deductions (1,200 items)
  const cleaned = applyInventoryCleanup(inventory);
  assert.ok(cleaned.length > 0 && cleaned.length <= inventory.length);

  let sampleItem: InventoryItem | null = inventory[0];
  for (let s = 0; s < 50 && sampleItem; s += 1) {
    const res = deductFromStock(sampleItem, 25, 'g', REFERENCE_TODAY_ISO);
    sampleItem = res.item;
  }
  const multiConsumed = applyMultiServingConsumption(inventory.slice(0, 60), {
    ingredients: [
      { name: 'Haferdrink 0', amount: '250 ml' },
      { name: 'Spaghetti 3', amount: '200 g' },
      { name: 'Mozzarella 7', amount: '125 g' },
    ],
    usedIngredients: ['Haferdrink 0', 'Spaghetti 3', 'Mozzarella 7'],
    baseServings: 2,
    targetServings: 4,
    todayIso: REFERENCE_TODAY_ISO,
  });
  assert.ok(Array.isArray(multiConsumed.nextInventory));

  // 6. Budget pacing & offline snapshot compaction stripping inline base64 blobs
  const monthSpent = expenses.reduce((sum, e) => sum + e.amountEur, 0);
  const pacing = calculateBudgetPacing(350, monthSpent, '2026-12', REFERENCE_TODAY_ISO);
  assert.ok(Number.isFinite(pacing.weeklyTarget));

  const heavyState = {
    ...baseState,
    inventory,
    offers,
    shoppingList,
    expenses,
    mealPlan: refreshed,
  };
  const slim = compactStateForDeviceCache(heavyState, { serverSlim: true });
  assert.equal(slim.offers.length, 0);
  assert.equal(slim.expenses.length, 0);
  assert.ok(slim.inventory.every((it) => !it.customImageDataUrl?.startsWith('data:image/')));

  const offline = compactStateForDeviceCache(heavyState, { serverSlim: false });
  assert.ok(offline.offers.length <= 120);
  assert.ok(offline.offers.every((o) => !o.imageUrl?.startsWith('data:image/')));

  const elapsedMs = performance.now() - tStart;
  assert.ok(elapsedMs < 5000, `Heavy client workload exceeded budget: ${elapsedMs.toFixed(1)} ms`);
});

test('receipt parser and API backpressure error handling stay stable under repeated heavy bursts', () => {
  const largeReceiptLines = [
    'EDEKA Markt 412',
    'Kasse 3 · Datum 13.12.2026',
    ...Array.from({ length: 180 }, (_, idx) =>
      idx % 6 === 0
        ? 'PFAND EINWEG                     0,25 A'
        : `G&G TOM.PASS. 500G Nr.${idx}        1,${String((idx % 89) + 10).padStart(2, '0')} A`
    ),
    'SUMME EUR                        225,00',
  ].join('\n');

  const t0 = performance.now();
  for (let run = 0; run < 20; run += 1) {
    const parsed = parseGermanReceiptText(largeReceiptLines);
    assert.equal(parsed.store, 'Edeka');
    assert.equal(parsed.isPaymentSlipOnly, false);
    assert.equal(parsed.items.length, 150);
    assert.ok(parsed.cookingTotalEur > 0);
    assert.match(parsed.excludedNote, /Pfand/i);
  }
  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs < 2000, `Receipt stress burst exceeded budget: ${elapsedMs.toFixed(1)} ms`);

  // Simulated 429/503 Retry-After flood handling
  for (let i = 1; i <= 100; i += 1) {
    const err = buildApiError(i % 2 === 0 ? 429 : 503, { detail: 'Warteschlange voll' }, String(i));
    assert.ok(err instanceof ApiError);
    assert.equal(err.retryAfterSeconds, i);
    assert.match(err.message, new RegExp(`${i} Sekunden`));
  }
});

test('14-day strict-budget planner stays fast and non-blocking under tight budget with heavy fixtures', () => {
  const baseState = createInitialState();
  const { inventory, offers } = buildHeavyStressFixtures();

  const t0 = performance.now();
  const strictPlan = generateGuidedMealPlan({
    startDateIso: REFERENCE_TODAY_ISO,
    planDaysCount: 14,
    planBudgetEur: 22,
    calendarDays: baseState.calendarDays,
    inventory,
    offers,
    preferences: {
      ...baseState.preferences,
      strictBudgetEnforcement: true,
      planLeftovers: true,
    },
    excludedRules: [],
    cookedComponents: baseState.cookedComponents,
    todayIso: REFERENCE_TODAY_ISO,
  });
  const elapsedMs = performance.now() - t0;

  assert.equal(strictPlan.days.length, 14);
  assert.ok(Number.isFinite(strictPlan.estimatedTotalEur));
  assert.ok(
    elapsedMs < 2500,
    `Strict 14-day optimization exceeded time guard: ${elapsedMs.toFixed(1)} ms`
  );
});

