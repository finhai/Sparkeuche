import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeRecipeShoppingPlan,
  classifyPerishableIngredient,
  makeSwapKey,
} from './recipeShoppingOptimizer';
import type { InventoryItem, RecipeCard } from './types';

function makeRecipe(id: string, title: string, ingredients: Array<[string, string]>): RecipeCard {
  return {
    id,
    title,
    prepTime: '20 Min.',
    prepMinutes: 20,
    servings: 2,
    dietTags: [],
    cuisine: 'Test',
    difficulty: 'einfach',
    spiceLevel: 'mild',
    tags: [],
    requiredEquipment: [],
    estimatedExtraCostEur: 0,
    summary: '',
    ingredients: ingredients.map(([amount, name]) => ({
      amount,
      amountNoScale: amount,
      name,
      status: 'vorrat',
    })),
    steps: ['Kochen'],
    usedIngredients: [],
    missingIngredients: [],
    equipmentNotes: '',
    sourceTitle: 'Test',
    sourceUrl: '',
    isDirectSource: false,
  };
}

function makeInventoryItem(id: string, name: string, status: InventoryItem['status'], open = false): InventoryItem {
  return {
    id,
    name,
    quantity: 1,
    amount: '1 Packung',
    category: 'Frisch & Gemüse',
    status,
    shelfLifeDays: 3,
    expiresAt: '2026-12-22',
    iconKey: 'leaf',
    photoVerified: false,
    addedAt: '2026-12-19',
    stock: open
      ? { sealedCount: 0, openUnits: [{ id: 'ou1', remainingAmount: 50, unit: 'g', fillPercent: 50, openedAt: '2026-12-20' }] }
      : { sealedCount: 1, openUnits: [] },
  };
}

test('classifyPerishableIngredient distinguishes fresh perishables from shelf-stable staples', () => {
  assert.equal(classifyPerishableIngredient('Babyspinat').isPerishable, true);
  assert.equal(classifyPerishableIngredient('Frische Petersilie').isPerishable, true);
  assert.equal(classifyPerishableIngredient('Crème fraîche').isPerishable, true);
  assert.equal(classifyPerishableIngredient('Dosentomaten').isPerishable, false);
  assert.equal(classifyPerishableIngredient('Spaghetti').isPerishable, false);
});

test('suggests pantry swap when expiring fridge item matches a similar missing recipe perishable', () => {
  const r1 = makeRecipe('r1', 'Rucola-Pasta', [
    ['250 g', 'Spaghetti'],
    ['100 g', 'Rucola'],
  ]);
  const inventory = [
    {
      ...makeInventoryItem('i1', 'Babyspinat', 'Kritisch (1-2 Tage)', true),
      stock: {
        sealedCount: 0,
        openUnits: [{ id: 'ou1', remainingAmount: 100, unit: 'g' as const, fillPercent: 100, openedAt: '2026-12-20' }],
      },
    },
    makeInventoryItem('i2', 'Spaghetti', 'Vorrat (haltbar)'),
  ];

  const res = analyzeRecipeShoppingPlan({
    selectedRecipes: [{ recipe: r1, servings: 2 }],
    allAvailableRecipes: [r1],
    inventory,
    todayIso: '2026-12-21',
  });

  assert.equal(res.uncoveredUrgentCount, 1);
  assert.equal(res.swapSuggestions.length, 1);
  assert.equal(res.swapSuggestions[0].kind, 'use_pantry_swap');
  assert.equal(res.swapSuggestions[0].originalIngredient, 'Rucola');
  assert.equal(res.swapSuggestions[0].replacementIngredient, 'Babyspinat');

  // After applying the swap, shopping list is empty and urgent perishable is 100% covered!
  const after = analyzeRecipeShoppingPlan({
    selectedRecipes: [{ recipe: r1, servings: 2 }],
    allAvailableRecipes: [r1],
    inventory,
    todayIso: '2026-12-21',
    appliedSwaps: { [makeSwapKey('r1', 'Rucola')]: 'Babyspinat' },
  });
  assert.equal(after.uncoveredUrgentCount, 0);
  assert.equal(after.coveredUrgentCount, 1);
  assert.equal(after.toBuyLines.length, 0);
  assert.equal(after.reuseRatePct, 100);
});

test('suggests consolidating two similar missing perishables across recipes into one purchase', () => {
  const r1 = makeRecipe('r1', 'Kräuter-Kartoffeln', [['1 Becher', 'Crème fraîche']]);
  const r2 = makeRecipe('r2', 'Flammkuchen', [['1 Becher', 'Schmand']]);

  const res = analyzeRecipeShoppingPlan({
    selectedRecipes: [
      { recipe: r1, servings: 2 },
      { recipe: r2, servings: 2 },
    ],
    allAvailableRecipes: [r1, r2],
    inventory: [],
    todayIso: '2026-12-21',
  });

  assert.equal(res.toBuyLines.length, 2);
  assert.equal(res.singleUsePerishableCount, 2);
  const consolidate = res.swapSuggestions.find((s) => s.kind === 'consolidate_swap');
  assert.ok(consolidate, 'Expected a consolidate_swap suggestion');

  // Apply the consolidation swap
  const after = analyzeRecipeShoppingPlan({
    selectedRecipes: [
      { recipe: r1, servings: 2 },
      { recipe: r2, servings: 2 },
    ],
    allAvailableRecipes: [r1, r2],
    inventory: [],
    todayIso: '2026-12-21',
    appliedSwaps: { [consolidate.swapKey]: consolidate.replacementIngredient },
  });

  assert.equal(after.toBuyLines.length, 1);
  assert.equal(after.sharedPerishableCount, 1);
  assert.equal(after.singleUsePerishableCount, 0);
});

test('suggests exchanging a recipe when urgent pantry perishable is completely unused', () => {
  const r1 = makeRecipe('r1', 'Nudelsalat', [['200 g', 'Fusilli']]);
  const rRescue = makeRecipe('r2', 'Spinat-Feta-Pfanne', [
    ['150 g', 'Babyspinat'],
    ['100 g', 'Feta'],
  ]);
  const inventory = [makeInventoryItem('i1', 'Babyspinat', 'Kritisch (1-2 Tage)', true)];

  const res = analyzeRecipeShoppingPlan({
    selectedRecipes: [{ recipe: r1, servings: 2 }],
    allAvailableRecipes: [r1, rRescue],
    inventory,
    todayIso: '2026-12-21',
  });

  assert.equal(res.recipeSuggestions.length, 1);
  assert.equal(res.recipeSuggestions[0].kind, 'exchange_recipe');
  assert.equal(res.recipeSuggestions[0].replaceRecipeId, 'r1');
  assert.equal(res.recipeSuggestions[0].suggestedRecipe.id, 'r2');
  assert.deepEqual(res.recipeSuggestions[0].rescuedPantryItems, ['Babyspinat']);
});

test('aggregates compatible units numerically and detects partial pantry shortfalls', () => {
  const r1 = makeRecipe('r1', 'Pilz-Pasta', [['200 g', 'Champignons']]);
  const r2 = makeRecipe('r2', 'Pilz-Pfanne', [['150 g', 'Champignons']]);
  const partialStock: InventoryItem = {
    ...makeInventoryItem('i-mush', 'Champignons', 'Bald (diese Woche)', true),
    amount: '250 g',
    stock: {
      packSize: 250,
      packUnit: 'g',
      sealedCount: 0,
      openUnits: [{ id: 'ou-m', remainingAmount: 100, unit: 'g', fillPercent: 40, openedAt: '2026-12-20' }],
    },
  };

  const res = analyzeRecipeShoppingPlan({
    selectedRecipes: [
      { recipe: r1, servings: 2 },
      { recipe: r2, servings: 2 },
    ],
    allAvailableRecipes: [r1, r2],
    inventory: [partialStock],
    todayIso: '2026-12-21',
  });

  const line = res.shoppingLines.find((l) => l.name.toLowerCase().includes('champignon'));
  assert.ok(line);
  assert.equal(line.aggregatedAmountLabel, '350 g');
  assert.equal(line.inStock, false);
  assert.equal(line.remainingToBuyLabel, '250 g');
  assert.match(line.partialStockNote ?? '', /100 g im Vorrat/);
  assert.equal(line.packSizeHint, 'ca. 1× 250 g Schale');
});
