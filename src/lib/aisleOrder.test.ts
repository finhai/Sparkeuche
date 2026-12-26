import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_AISLE_ORDER,
  classifyShoppingAisle,
  getAisleSortIndex,
  getStoreAisleOrder,
  moveAisleInOrder,
} from './aisleOrder';

test('classifies German supermarket items into sensible walking aisles', () => {
  assert.equal(classifyShoppingAisle('Bio Knoblauch 1 Knolle', 'Frisch & Gemüse'), 'produce');
  assert.equal(classifyShoppingAisle('Vollkornbrot 500 g', 'Backwaren & Sonstiges'), 'bakery');
  assert.equal(classifyShoppingAisle('Hähnchenbrustfilet 400 g', 'Kühlung (Milch/Fleisch/Tofu)'), 'meat_fish');
  assert.equal(classifyShoppingAisle('Schlagsahne 200 ml', 'Kühlung (Milch/Fleisch/Tofu)'), 'chilled');
  assert.equal(classifyShoppingAisle('Spaghetti 500 g', 'Trocken & Konserven'), 'pantry');
  assert.equal(classifyShoppingAisle('Sojasauce 250 ml', 'Asia / Spezial'), 'asia_special');
  assert.equal(classifyShoppingAisle('TK-Spinat 450 g', 'Tiefkühl'), 'frozen');
  assert.equal(classifyShoppingAisle('Haferflocken 500 g', 'Trocken & Konserven'), 'breakfast_snacks');
  assert.equal(classifyShoppingAisle('Spülmittel 500 ml', 'Haushalt & Drogerie'), 'household');
  assert.equal(classifyShoppingAisle('Mineralwasser 1,5 l', 'Getränke'), 'drinks');
  assert.equal(classifyShoppingAisle('Bio Äpfel 1 kg', 'Trocken & Konserven'), 'produce');
  assert.equal(classifyShoppingAisle('Vollmilch 1 l', 'Trocken & Konserven'), 'chilled');
  assert.equal(classifyShoppingAisle('Hähnchenbrustfilet 500 g', 'Trocken & Konserven'), 'meat_fish');
});

test('supports custom per-store aisle reordering and fills missing aisles', () => {
  const custom = {
    Lidl: ['bakery', 'produce'] as typeof DEFAULT_AISLE_ORDER,
  };
  const resolved = getStoreAisleOrder('Lidl', custom);
  assert.equal(resolved[0], 'bakery');
  assert.equal(resolved[1], 'produce');
  assert.equal(resolved.length, DEFAULT_AISLE_ORDER.length);
  assert.ok(getAisleSortIndex('bakery', 'Lidl', custom) < getAisleSortIndex('produce', 'Lidl', custom));

  const moved = moveAisleInOrder(['produce', 'bakery', 'chilled'], 'bakery', 'up');
  assert.deepEqual(moved, ['bakery', 'produce', 'chilled']);
});
