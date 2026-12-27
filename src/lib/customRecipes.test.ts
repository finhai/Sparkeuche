import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCustomRecipeDraft,
  draftToRecipeCard,
  formatIngredientsToText,
  matchCustomRecipeAgainstInventory,
  parseIngredientTextLines,
  parseStepsTextLines,
  validateCustomRecipeDraft,
} from './customRecipes';
import type { InventoryItem } from './types';

test('parseIngredientTextLines splits German amounts and units cleanly', () => {
  const parsed = parseIngredientTextLines('- 200 g Spaghetti\n2 EL Olivenöl\n1½ TL Salz\n½ Zitrone\nPfeffer nach Geschmack');
  assert.equal(parsed.length, 5);
  assert.equal(parsed[0].amount, '200 g');
  assert.equal(parsed[0].name, 'Spaghetti');
  assert.equal(parsed[1].amount, '2 EL');
  assert.equal(parsed[1].name, 'Olivenöl');
  assert.equal(parsed[3].amount, '½');
  assert.equal(parsed[3].name, 'Zitrone');
  assert.equal(parsed[4].amount, '');
  assert.equal(parsed[4].name, 'Pfeffer nach Geschmack');
  assert.equal(formatIngredientsToText(parsed.slice(0, 2)), '200 g Spaghetti\n2 EL Olivenöl');
});

test('parseStepsTextLines strips leading step numbering', () => {
  const steps = parseStepsTextLines('1. Wasser aufkochen\n2) Nudeln garen\nKurz abschmecken\n\n');
  assert.deepEqual(steps, ['Wasser aufkochen', 'Nudeln garen', 'Kurz abschmecken']);
});

test('validateCustomRecipeDraft rejects empty titles, empty content, and unsafe URLs', () => {
  const empty = buildCustomRecipeDraft();
  assert.ok(validateCustomRecipeDraft(empty));

  const missingContent = buildCustomRecipeDraft({ title: 'Pasta' });
  assert.ok(validateCustomRecipeDraft(missingContent));

  const badUrl = {
    ...buildCustomRecipeDraft({ title: 'Pasta', sourceUrl: 'javascript:alert(1)' }),
    ingredientsText: '200 g Nudeln',
  };
  assert.ok(validateCustomRecipeDraft(badUrl));

  const valid = {
    ...buildCustomRecipeDraft({ title: 'Pasta', sourceUrl: 'https://www.chefkoch.de/rezepte/123/pasta.html' }),
    ingredientsText: '200 g Nudeln',
    stepsText: 'Kochen',
  };
  assert.equal(validateCustomRecipeDraft(valid), null);
  const card = draftToRecipeCard(valid);
  assert.equal(card.isCustom, true);
  assert.equal(card.prepTime, '25 Min.');
  assert.equal(card.ingredients.length, 1);
  assert.equal(card.steps.length, 1);
});

test('matchCustomRecipeAgainstInventory splits used vs missing ingredients', () => {
  const recipe = draftToRecipeCard({
    ...buildCustomRecipeDraft({ title: 'Tomatenpasta' }),
    ingredientsText: '250 g Spaghetti\n400 g Tomaten\n50 g Parmesan',
    stepsText: 'Alles kombinieren',
  });
  const inventory = [
    { id: '1', name: 'Spaghetti Nr. 5', quantity: 1 },
    { id: '2', name: 'Passierte Tomaten', quantity: 2 },
    { id: '3', name: 'Parmesan', quantity: 0 },
  ] as unknown as InventoryItem[];

  const matched = matchCustomRecipeAgainstInventory(recipe, inventory);
  assert.equal(matched.inStockCount, 2);
  assert.equal(matched.missingCount, 1);
  assert.deepEqual(matched.recipe.missingIngredients, ['Parmesan']);
});

test('draftToRecipeCard preserves guided metadata and multi-day prep settings', () => {
  const draft = {
    ...buildCustomRecipeDraft({ title: 'Sauerteigbrot' }),
    ingredientsText: '500 g Weizenmehl',
    stepsText: 'Teig falten und ruhen lassen',
    dietTags: ['Vegan'],
    mealTypes: ['breakfast' as const],
    requiredEquipment: ['Backofen'],
    allergensText: 'Gluten, Weizen',
    dishesCount: 'one_pot' as const,
    isGuestFriendly: true,
    requiresMultiDayPrep: true,
    prepLeadDays: 2,
    imageUrl: 'javascript:alert(1)',
  };
  assert.ok(validateCustomRecipeDraft(draft));

  const validDraft = { ...draft, imageUrl: 'https://example.com/brot.jpg' };
  assert.equal(validateCustomRecipeDraft(validDraft), null);
  const card = draftToRecipeCard(validDraft);
  assert.deepEqual(card.dietTags, ['Vegan']);
  assert.deepEqual(card.mealTypes, ['breakfast']);
  assert.deepEqual(card.requiredEquipment, ['Backofen']);
  assert.deepEqual(card.allergens, ['Gluten', 'Weizen']);
  assert.equal(card.dishesCount, 'one_pot');
  assert.equal(card.isGuestFriendly, true);
  assert.equal(card.requiresMultiDayPrep, true);
  assert.equal(card.prepLeadDays, 2);
  assert.equal(card.imageUrl, 'https://example.com/brot.jpg');
});

