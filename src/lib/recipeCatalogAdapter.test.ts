import assert from 'node:assert/strict';
import test from 'node:test';
import {
  categoryToBackendParam,
  mapBackendCatalogRowToRecipeCard,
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
