import test from 'node:test';
import assert from 'node:assert/strict';
import { convertRecipeStepUnits, formatIngredientForUnitSystem } from './cookingUnits';

test('metric mode keeps German ingredient strings untouched', () => {
  assert.equal(formatIngredientForUnitSystem('250 g', 'metric'), '250 g');
  assert.equal(formatIngredientForUnitSystem('1,5 l', 'metric'), '1,5 l');
  assert.equal(convertRecipeStepUnits('Bei 180 °C 20 Minuten backen.', 'metric'), 'Bei 180 °C 20 Minuten backen.');
});

test('imperial mode converts weights, liquids, spoons, and lengths cleanly', () => {
  assert.equal(formatIngredientForUnitSystem('250 g', 'imperial'), '8.8 oz');
  assert.equal(formatIngredientForUnitSystem('1 kg', 'imperial'), '2.2 lb');
  assert.equal(formatIngredientForUnitSystem('250 ml', 'imperial'), '1 cup');
  assert.equal(formatIngredientForUnitSystem('120 ml', 'imperial'), '½ cup');
  assert.equal(formatIngredientForUnitSystem('15 ml', 'imperial'), '1 tbsp');
  assert.equal(formatIngredientForUnitSystem('5 ml', 'imperial'), '1 tsp');
  assert.equal(formatIngredientForUnitSystem('1,5 l', 'imperial'), '1.6 qt');
  assert.equal(formatIngredientForUnitSystem('2 EL', 'imperial'), '2 tbsp');
  assert.equal(formatIngredientForUnitSystem('1 TL', 'imperial'), '1 tsp');
  assert.equal(formatIngredientForUnitSystem('2,5 cm', 'imperial'), '1 in');
});

test('imperial mode preserves countable German household units', () => {
  assert.equal(formatIngredientForUnitSystem('2 Stk.', 'imperial'), '2 Stk.');
  assert.equal(formatIngredientForUnitSystem('1 Knolle', 'imperial'), '1 Knolle');
  assert.equal(formatIngredientForUnitSystem('3 Zehen', 'imperial'), '3 Zehen');
  assert.equal(formatIngredientForUnitSystem('1 Bund', 'imperial'), '1 Bund');
  assert.equal(formatIngredientForUnitSystem('nach Bedarf', 'imperial'), 'nach Bedarf');
});

test('imperial mode converts temperatures and embedded amounts in recipe steps', () => {
  assert.equal(
    convertRecipeStepUnits('Backofen auf 180 °C vorheizen und 300 g Kartoffeln mit 2 EL Öl mischen.', 'imperial'),
    'Backofen auf 356 °F vorheizen und 11 oz Kartoffeln mit 2 tbsp Öl mischen.'
  );
  assert.equal(
    convertRecipeStepUnits('Bei 180–200 °C goldbraun backen.', 'imperial'),
    'Bei 356–392 °F goldbraun backen.'
  );
});

test('imperial mode handles ranges in ingredient amounts', () => {
  assert.equal(formatIngredientForUnitSystem('200–250 g', 'imperial'), '7.1 oz–8.8 oz');
});
