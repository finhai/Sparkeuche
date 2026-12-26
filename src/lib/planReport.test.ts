import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlanImpactReport } from './planReport';
import type { InventoryItem, MealPlan } from './types';

const TODAY = '2026-12-26';

test('buildPlanImpactReport calculates exact g/kg partial and full consumption across days', () => {
  const inventory: InventoryItem[] = [
    {
      id: 'inv-mushrooms',
      name: 'Champignons braun',
      quantity: 1,
      amount: '400 g',
      category: 'Frisch & Gemüse',
      storageLocation: 'Kühlschrank',
      shelfLifeDays: 5,
      expiresAt: '2026-12-30',
      status: 'Bald (diese Woche)',
      iconKey: 'produce',
      photoVerified: false,
      addedAt: TODAY,
    },
    {
      id: 'inv-spinach',
      name: 'Babyspinat',
      quantity: 1,
      amount: '250 g',
      category: 'Frisch & Gemüse',
      storageLocation: 'Kühlschrank',
      shelfLifeDays: 3,
      expiresAt: '2026-12-27',
      status: 'Kritisch (1-2 Tage)',
      iconKey: 'spinach',
      photoVerified: false,
      addedAt: TODAY,
      stock: {
        sealedCount: 0,
        openUnits: [{ id: 'o1', fillPercent: 50, openedAt: TODAY }],
        shelfLifeAfterOpenDays: 3,
      },
    },
    {
      id: 'inv-oil',
      name: 'Olivenöl',
      quantity: 1,
      amount: '500 ml',
      category: 'Trocken & Konserven',
      storageLocation: 'Vorratsschrank',
      shelfLifeDays: 180,
      expiresAt: '2027-06-01',
      status: 'Vorrat (haltbar)',
      iconKey: 'oil',
      photoVerified: false,
      addedAt: TODAY,
    },
  ];

  const mealPlan: MealPlan = {
    weekKey: TODAY,
    weekSummary: 'Testplan',
    detourRecommendation: '',
    estimatedTotalEur: 2.5,
    days: [
      {
        day: 'Samstag',
        dateIso: '2026-12-26',
        mealTitle: 'Pilz-Pfanne',
        prepTime: '20 Min.',
        servings: 2,
        estimatedCostEur: 2.5,
        storeHint: 'Penny',
        usedFromPantry: ['Champignons braun', 'Babyspinat', 'Olivenöl'],
        buyItems: ['Sahne'],
        slots: [
          {
            id: 's1',
            slotId: 'dinner',
            slotType: 'dinner',
            label: 'Abendessen',
            time: '18:30',
            iconKey: 'utensils',
            title: 'Pilz-Pfanne',
            whyGoodForSlot: '',
            prepTime: '20 Min.',
            prepMinutes: 20,
            servings: 2,
            estimatedCostEur: 2.5,
            storeHint: 'Penny',
            usedFromPantry: ['Champignons braun', 'Babyspinat', 'Olivenöl'],
            buyItems: ['Sahne'],
            ingredientDetails: [
              { name: 'Champignons braun', amount: '100 g', status: 'vorrat', necessary: true },
              { name: 'Babyspinat', amount: '120 g', status: 'vorrat', necessary: true },
              { name: 'Olivenöl', amount: '2 EL', status: 'vorrat', necessary: true },
              { name: 'Sahne', amount: '200 ml', status: 'fehlt', necessary: true },
            ],
          },
        ],
      },
      {
        day: 'Sonntag',
        dateIso: '2026-12-27',
        mealTitle: 'Pilz-Risotto',
        prepTime: '25 Min.',
        servings: 2,
        estimatedCostEur: 0,
        storeHint: 'Vorrat',
        usedFromPantry: ['Champignons braun'],
        buyItems: [],
        slots: [
          {
            id: 's2',
            slotId: 'dinner',
            slotType: 'dinner',
            label: 'Abendessen',
            time: '18:30',
            iconKey: 'utensils',
            title: 'Pilz-Risotto',
            whyGoodForSlot: '',
            prepTime: '25 Min.',
            prepMinutes: 25,
            servings: 2,
            estimatedCostEur: 0,
            storeHint: 'Vorrat',
            usedFromPantry: ['Champignons braun'],
            buyItems: [],
            ingredientDetails: [
              { name: 'Champignons braun', amount: '150 g', status: 'vorrat', necessary: true },
            ],
          },
        ],
      },
    ],
    plannedShoppingList: [
      {
        key: 'sahne',
        name: 'Sahne',
        store: 'Penny',
        quantity: 1,
        priceEur: 2.5,
        plannedBuyDate: '2026-12-28',
        plannedBuyLabel: 'Einkauf Mo 28.12.',
        isOffer: false,
        usedInMeals: ['Pilz-Pfanne'],
        usages: [
          {
            dateIso: '2026-12-26',
            dayLabel: 'Sa 26.12.',
            slotLabel: 'Abendessen',
            recipeTitle: 'Pilz-Pfanne',
            amount: '200 ml',
            servings: 2,
          },
        ],
      },
    ],
  };

  const report = buildPlanImpactReport(mealPlan, inventory, TODAY);

  assert.equal(report.totals.buyCount, 1);
  assert.equal(report.totals.pantryItemCount, 3);
  assert.equal(report.totals.fullyUsedCount, 1);
  assert.equal(report.totals.partialUsedCount, 1);

  const mushrooms = report.pantryItems.find((p) => p.itemId === 'inv-mushrooms')!;
  assert.equal(mushrooms.consumptionState, 'partial');
  assert.equal(mushrooms.totalUsedAmountLabel, '250 g');
  assert.equal(mushrooms.remainingLabel, 'ca. 150 g Rest');
  assert.equal(mushrooms.usages.length, 2);

  // Open 50% of 250 g = 125 g available; using 120 g (>= 90%) => fully consumed
  const spinach = report.pantryItems.find((p) => p.itemId === 'inv-spinach')!;
  assert.equal(spinach.stockAmountLabel, '125 g');
  assert.equal(spinach.consumptionState, 'full');
  assert.equal(spinach.remainingLabel, 'vollständig verbraucht');

  // Incompatible unit (2 EL vs 500 ml bottle) stays honest
  const oil = report.pantryItems.find((p) => p.itemId === 'inv-oil')!;
  assert.equal(oil.consumptionState, 'unknown');
  assert.equal(oil.remainingLabel, 'Teilmenge genutzt');

  // Selected day summaries are connected accurately
  const sat = report.byDay['2026-12-26']!;
  assert.equal(sat.buyItems.length, 1);
  assert.equal(sat.buyItems[0]?.plannedBuyLabel, 'Einkauf Mo 28.12.');
  assert.equal(sat.pantryImpacts.find((p) => p.itemId === 'inv-mushrooms')?.dayUsedLabel, '100 g');
  assert.equal(sat.pantryImpacts.find((p) => p.itemId === 'inv-mushrooms')?.weekRemainingLabel, 'ca. 150 g Rest');

  const sun = report.byDay['2026-12-27']!;
  assert.equal(sun.buyItems.length, 0);
  assert.equal(sun.pantryImpacts.find((p) => p.itemId === 'inv-mushrooms')?.dayUsedLabel, '150 g');
});

test('buildPlanImpactReport ignores skipped and Batch-Rest slots for pantry depletion', () => {
  const inventory: InventoryItem[] = [
    {
      id: 'inv-tofu',
      name: 'Räuchertofu',
      quantity: 1,
      amount: '200 g',
      category: 'Kühlung (Milch/Fleisch/Tofu)',
      storageLocation: 'Kühlschrank',
      shelfLifeDays: 10,
      expiresAt: '2027-01-03',
      status: 'Vorrat (haltbar)',
      iconKey: 'tofu',
      photoVerified: false,
      addedAt: TODAY,
    },
  ];

  const mealPlan: MealPlan = {
    weekKey: TODAY,
    weekSummary: '',
    detourRecommendation: '',
    estimatedTotalEur: 0,
    days: [
      {
        day: 'Samstag',
        dateIso: '2026-12-26',
        mealTitle: 'Tofu-Pfanne',
        prepTime: '15 Min.',
        servings: 1,
        estimatedCostEur: 0,
        storeHint: 'Vorrat',
        usedFromPantry: ['Räuchertofu'],
        buyItems: [],
        slots: [
          {
            id: 's1',
            slotId: 'dinner',
            slotType: 'dinner',
            label: 'Abendessen',
            time: '18:30',
            iconKey: 'utensils',
            title: 'Tofu-Pfanne',
            whyGoodForSlot: '',
            prepTime: '15 Min.',
            prepMinutes: 15,
            servings: 1,
            estimatedCostEur: 0,
            storeHint: 'Vorrat',
            usedFromPantry: ['Räuchertofu'],
            buyItems: [],
            ingredientDetails: [{ name: 'Räuchertofu', amount: '100 g', status: 'vorrat', necessary: true }],
          },
        ],
      },
      {
        day: 'Sonntag',
        dateIso: '2026-12-27',
        mealTitle: 'Tofu-Pfanne (Rest)',
        prepTime: '5 Min.',
        servings: 1,
        estimatedCostEur: 0,
        storeHint: 'Vorrat (Batch-Rest)',
        usedFromPantry: ['Räuchertofu'],
        buyItems: [],
        slots: [
          {
            id: 's2',
            slotId: 'lunch',
            slotType: 'lunch',
            label: 'Mittagessen',
            time: '12:30',
            iconKey: 'sun',
            title: 'Tofu-Pfanne (Rest)',
            whyGoodForSlot: '',
            prepTime: '5 Min.',
            prepMinutes: 5,
            servings: 1,
            estimatedCostEur: 0,
            storeHint: 'Vorrat (Batch-Rest)',
            usedFromPantry: ['Räuchertofu'],
            buyItems: [],
            ingredientDetails: [{ name: 'Räuchertofu', amount: '100 g', status: 'vorrat', necessary: true }],
          },
        ],
      },
    ],
  };

  const report = buildPlanImpactReport(mealPlan, inventory, TODAY);
  assert.equal(report.pantryItems[0]?.totalUsedAmountLabel, '100 g');
  assert.equal(report.pantryItems[0]?.remainingLabel, 'ca. 100 g Rest');
});
