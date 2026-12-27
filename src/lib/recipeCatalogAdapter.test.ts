import assert from 'node:assert/strict';
import test from 'node:test';
import {
  categoryToBackendParam,
  hasActiveSweetExclusion,
  isSweetRecipe,
  mapBackendCatalogRowToRecipeCard,
  matchesCatalogCategory,
  matchesCatalogDiet,
} from './recipeCatalogAdapter';

test('mapBackendCatalogRowToRecipeCard preserves variantTags for vegetarian and vegan filtering', () => {
  const veggieFromVariant = mapBackendCatalogRowToRecipeCard({
    id: 101,
    title: 'Ofengemüse mit Feta',
    category: 'cooking',
    totalMinutes: 30,
    servings: 2,
    dietTags: [],
    variantTags: ['Vegetarisch', 'Alltag'],
    ingredients: [{ name: 'Zucchini', amount: '2', unit: 'Stück' }],
    steps: ['Schneiden', 'Backen'],
  });

  assert.equal(matchesCatalogDiet(veggieFromVariant, 'vegetarian'), true);
  assert.equal(matchesCatalogDiet(veggieFromVariant, 'vegan'), false);

  const veganFromSnakeVariant = mapBackendCatalogRowToRecipeCard({
    id: 102,
    title: 'Kichererbsen-Curry',
    category: 'cooking',
    total_minutes: 25,
    servings: 2,
    diet_tags: [],
    variant_tags: 'vegan, schnell',
    ingredients: [{ name: 'Kichererbsen', amount: '1', unit: 'Dose' }],
    steps: ['Köcheln'],
  });

  assert.equal(matchesCatalogDiet(veganFromSnakeVariant, 'vegan'), true);
  // Vegetarisch schließt vegane Rezepte automatisch ein.
  assert.equal(matchesCatalogDiet(veganFromSnakeVariant, 'vegetarian'), true);
});

test('categoryToBackendParam maps baking to baking,bread', () => {
  assert.equal(categoryToBackendParam('baking'), 'baking,bread');
  assert.equal(categoryToBackendParam('breakfast'), 'breakfast');
  assert.equal(categoryToBackendParam(''), undefined);
});

test('separates German compound cakes from Hauptgerichte and savory muffins from Snacks & Desserts', () => {
  const oilCake = mapBackendCatalogRowToRecipeCard({
    id: 201,
    title: 'Veganer Ölkuchen',
    category: 'cooking', // stale DB tag
    ingredients: [{ name: 'Mehl' }],
    steps: ['Backen'],
  });
  const chocoCake = mapBackendCatalogRowToRecipeCard({
    id: 202,
    title: 'Veganer Schokoladenkuchen',
    category: 'cooking', // stale DB tag
    ingredients: [{ name: 'Zucker' }],
    steps: ['Backen'],
  });
  const savoryMuffin = mapBackendCatalogRowToRecipeCard({
    id: 203,
    title: 'Herzhafte Zucchini-Käse-Muffins',
    category: 'baking',
    ingredients: [{ name: 'Zucchini' }],
    steps: ['Backen'],
  });
  const onionTart = mapBackendCatalogRowToRecipeCard({
    id: 204,
    title: 'Zwiebelkuchen',
    category: 'cooking',
    ingredients: [{ name: 'Zwiebeln' }],
    steps: ['Backen'],
  });

  assert.equal(matchesCatalogCategory(oilCake, 'cooking'), false);
  assert.equal(matchesCatalogCategory(oilCake, 'baking'), true);
  assert.equal(matchesCatalogCategory(chocoCake, 'cooking'), false);
  assert.equal(matchesCatalogCategory(chocoCake, 'baking'), true);

  assert.equal(matchesCatalogCategory(savoryMuffin, 'dessert'), false);
  assert.equal(matchesCatalogCategory(savoryMuffin, 'baking'), true);
  assert.equal(isSweetRecipe(savoryMuffin), false);

  assert.equal(matchesCatalogCategory(onionTart, 'cooking'), true);
  assert.equal(isSweetRecipe(onionTart), false);

  assert.equal(isSweetRecipe(oilCake), true);
  assert.equal(isSweetRecipe(chocoCake), true);
  assert.equal(hasActiveSweetExclusion([{ itemName: 'Süßigkeiten' }]), true);
  assert.equal(hasActiveSweetExclusion([{ itemName: 'Koriander' }]), false);
});

test('mapBackendCatalogRowToRecipeCard deduplicates repeated ingredient units', () => {
  const rec = mapBackendCatalogRowToRecipeCard({
    id: 301,
    title: 'Einfaches Brot',
    category: 'bread',
    ingredients: [
      { name: 'Mehl', amount: '¼ kg', unit: 'kg' },
      { name: 'Backpulver', amount: '1 Pkg', unit: 'Pkg' },
      { name: 'Milch', amount: '250', unit: 'ml' },
    ],
    steps: ['Backen'],
  });
  assert.equal(rec.ingredients[0]?.amount, '¼ kg');
  assert.equal(rec.ingredients[1]?.amount, '1 Pkg');
  assert.equal(rec.ingredients[2]?.amount, '250 ml');
});
