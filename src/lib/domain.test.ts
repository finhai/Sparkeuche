import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  applyInventoryCleanup,
  applyPackagingTagToName,
  buildPhotoCandidatesForQuery,
  calculateBudgetPacing,
  calculateShoppingCostSummary,
  computeNormalizedUnitPrice,
  deductNumericAmount,
  deriveOfferCategory,
  detectAldiRegion,
  detectContainerKind,
  isNonFoodOfferCategory,
  mergeShoppingItems,
  normalizeAmountWithFillTag,
  parseGermanFloat,
  previewInventoryCleanup,
  rankRescueRecipes,
  resolveIngredientIconKey,
  resolveProductPhotoUrl,
  scorePhotoCandidate,
  storeMatches,
} from './domain';
import { createInitialState, RECIPE_CATALOG, REFERENCE_TODAY_ISO } from './seedData';

test('parseGermanFloat parses Euro amounts with commas and thousand separators', () => {
  assert.equal(parseGermanFloat('1,99 €'), 1.99);
  assert.equal(parseGermanFloat('1.250,50 EUR'), 1250.5);
  assert.equal(parseGermanFloat(null, 5), 5);
});

test('resolveIngredientIconKey prioritizes German compound words over base nouns', () => {
  assert.equal(resolveIngredientIconKey('San Fabio Tomatenmark'), 'tomato_paste');
  assert.equal(resolveIngredientIconKey('Tomatenmark (Dose)'), 'tomato_can');
  assert.equal(resolveIngredientIconKey('Frischkäse'), 'cream_dairy');
  assert.equal(resolveIngredientIconKey('Erdnussbutter'), 'nuts');
  assert.equal(resolveIngredientIconKey('Paprikapulver'), 'salt');
  assert.equal(resolveIngredientIconKey('Tomatensauce'), 'sauce_pot');
  assert.equal(resolveIngredientIconKey('Chiliöl'), 'oil');
});

test('scorePhotoCandidate verifies San Fabio tube and rejects Heinz passata can', () => {
  const good = scorePhotoCandidate('San Fabio Tomatenmark', {
    id: '1',
    title: 'Tomatenmark 3-fach konzentriert Tube',
    brand: 'San Fabio',
    packaging: 'Tube',
    quantity: '200 g',
    iconKey: 'tomato_paste',
    source: 'openfoodfacts',
  });
  const bad = scorePhotoCandidate('San Fabio Tomatenmark', {
    id: '2',
    title: 'Tomato Puree Passata Dose',
    brand: 'Heinz',
    packaging: 'Dose',
    quantity: '400 g',
    iconKey: 'tomato_can',
    source: 'openfoodfacts',
  });
  assert.equal(good.autoVerify, true);
  assert.ok(good.score >= 0.78);
  assert.equal(bad.autoVerify, false);
  assert.equal(bad.brandConflict, true);
  assert.equal(bad.containerConflict, true);
  assert.ok(bad.score < 0.3);
});

test('fill-tag normalization prevents duplicates and deductNumericAmount handles kg to g', () => {
  assert.equal(normalizeAmountWithFillTag('200g (½ voll)', '¼ voll'), '200 g (¼ voll)');
  assert.equal(normalizeAmountWithFillTag('500g'), '500 g');
  assert.equal(deductNumericAmount('1 kg', 250, 'g'), '750 g');
  assert.equal(deductNumericAmount('200 g (¾ voll)', 100, 'g'), '100 g (¾ voll)');
});

test('inventory cleanup preview and merge collapses normalized duplicates', () => {
  const state = createInitialState();
  const preview = previewInventoryCleanup(state.inventory);
  assert.equal(preview.normalizedCount, 1);
  assert.equal(preview.mergeRemoveCount, 1);
  const cleaned = applyInventoryCleanup(state.inventory);
  assert.equal(cleaned.length, state.inventory.length - 1);
  const spaghetti = cleaned.find((i) => i.name === 'Spaghetti');
  assert.equal(spaghetti?.quantity, 2);
  assert.equal(spaghetti?.amount, '500 g');
});

test('deriveOfferCategory and mergeShoppingItems exclude tap water and duplicates', () => {
  assert.equal(deriveOfferCategory('Bio Haferflocken'), 'Kochen');
  assert.equal(deriveOfferCategory('Kartoffelchips Paprika'), 'Snacks & Getränke');
  assert.equal(deriveOfferCategory('Cola Zero', '', '1,5 l'), 'Snacks & Getränke');

  const merged = mergeShoppingItems(
    [],
    [
      { item: 'Leitungswasser', store: 'Beliebig' },
      { item: 'Brokkoli 500 g', store: 'Aldi' },
      { item: 'Brokkoli 1 Stk.', store: 'Penny' },
      { item: 'Spaghetti 500 g', store: 'Rewe' },
    ],
    ['Spaghetti']
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].store, 'Aldi');
});

test('calculateBudgetPacing isolates months without rollover', () => {
  const current = calculateBudgetPacing(220, 80, '2026-12', '2026-12-11');
  assert.equal(current.monthRemaining, 140);
  assert.equal(current.daysInMonth, 31);
  assert.equal(current.daysRemaining, 21);
  assert.equal(current.weeksRemaining, 3);
  assert.equal(current.weeklyTarget, 46.67);

  const past = calculateBudgetPacing(220, 184.5, '2026-11', '2026-12-11');
  assert.equal(past.daysRemaining, 0);
  assert.equal(past.weeklyTarget, 0);
});

test('rankRescueRecipes prioritizes critical pantry items and respects diet/exclusions', () => {
  const state = createInitialState();
  const ranked = rankRescueRecipes(
    RECIPE_CATALOG,
    state.inventory,
    'Alles (ausgewogen & günstig)',
    state.excludedRules,
    '',
    REFERENCE_TODAY_ISO
  );
  assert.equal(ranked[0].recipe.id, 'rec-tomaten-frischkaese-pasta');
  assert.ok(ranked[0].urgentHits.length >= 2);

  const vegan = rankRescueRecipes(
    RECIPE_CATALOG,
    state.inventory,
    'Vegan',
    state.excludedRules,
    '',
    REFERENCE_TODAY_ISO
  );
  assert.ok(vegan.every((r) => r.recipe.dietTags.includes('Vegan')));
});

test('detectAldiRegion and storeMatches handle German postal prefixes and legacy Aldi labels', () => {
  assert.equal(detectAldiRegion('85635'), 'Aldi Süd');
  assert.equal(detectAldiRegion('10115'), 'Aldi Nord');
  assert.equal(storeMatches('Aldi', 'Aldi Süd'), true);
  assert.equal(storeMatches('Aldi Süd', 'Aldi'), true);
  assert.equal(storeMatches('Aldi Süd', 'Aldi Nord'), false);
  assert.equal(storeMatches('dm-drogerie markt', 'dm'), true);
  assert.equal(storeMatches('Netto', 'Netto Marken-Discount'), true);
});

test('deriveOfferCategory classifies household, drugstore, kitchen, and tech/leisure non-food items', () => {
  assert.equal(deriveOfferCategory('Persil Waschmittel 50 WL'), 'Haushalt & Reinigung');
  assert.equal(deriveOfferCategory('Balea Duschgel Sensitive'), 'Drogerie & Pflege');
  assert.equal(deriveOfferCategory('Edelstahl-Bratpfanne 28 cm'), 'Küche & Wohnen');
  assert.equal(deriveOfferCategory('Varta AA Batterien 16 Stk.'), 'Technik, Freizeit & Sonstiges');
  assert.equal(isNonFoodOfferCategory('Küche & Wohnen'), true);
  assert.equal(isNonFoodOfferCategory('Kochen'), false);
  assert.equal(resolveIngredientIconKey('Edelstahl-Bratpfanne'), 'kitchenware');
  assert.equal(resolveIngredientIconKey('Persil Waschmittel'), 'household');
  assert.equal(resolveIngredientIconKey('Balea Shampoo'), 'drugstore');
});

test('computeNormalizedUnitPrice formats comparable German unit prices across packs and units', () => {
  assert.deepEqual(computeNormalizedUnitPrice(1.49, '500 g'), { value: 2.98, label: '2,98 €/kg', kind: 'kg' });
  assert.deepEqual(computeNormalizedUnitPrice(3.0, '2 kg'), { value: 1.5, label: '1,50 €/kg', kind: 'kg' });
  assert.deepEqual(computeNormalizedUnitPrice(1.19, '500 ml'), { value: 2.38, label: '2,38 €/l', kind: 'l' });
  assert.deepEqual(computeNormalizedUnitPrice(7.5, '6×1,25 l'), { value: 1.0, label: '1,00 €/l', kind: 'l' });
  assert.deepEqual(computeNormalizedUnitPrice(9.75, '65 Tabs'), { value: 0.15, label: '0,15 €/Tab', kind: 'tab' });
  assert.deepEqual(computeNormalizedUnitPrice(10.0, '50 WL'), { value: 0.2, label: '0,20 €/WL', kind: 'wl' });
  assert.equal(computeNormalizedUnitPrice(0, '500 g'), null);
});

test('calculateShoppingCostSummary compares pure product prices with zero distance costs', () => {
  const state = createInitialState();
  const summary = calculateShoppingCostSummary(
    state.shoppingList,
    state.offers,
    state.preferences.selectedStores
  );
  assert.ok(summary.byStore.length >= 1);
  assert.ok(summary.totalKnownEur > 0);
  const brokkoliSwap = summary.cheaperMatches.find((m) => m.itemName.toLowerCase().includes('brokkoli'));
  assert.ok(brokkoliSwap);
  assert.equal(brokkoliSwap.offer.store, 'Lidl');
  assert.equal(brokkoliSwap.offer.price, 0.89);
  assert.ok(summary.potentialSavingsEur > 0);
});

test('resolveProductPhotoUrl distinguishes tubes, cans, jars, bottles, cartons, cups, bags and fresh goods', () => {
  assert.equal(resolveProductPhotoUrl('San Fabio Tomatenmark'), '/product-photos/tomato_paste_tube.jpg');
  assert.equal(resolveProductPhotoUrl('Tomatenmark (Dose)'), '/product-photos/tomato_paste_can.jpg');
  assert.equal(resolveProductPhotoUrl('Tomatenmark', undefined, '', 'can'), '/product-photos/tomato_paste_can.jpg');
  assert.equal(resolveProductPhotoUrl('Dosentomaten gehackt'), '/product-photos/tomato_can.jpg');
  assert.equal(resolveProductPhotoUrl('San Fabio Passierte Tomaten'), '/product-photos/passata_jar.jpg');
  assert.equal(resolveProductPhotoUrl('Tomatensauce Basilikum'), '/product-photos/tomato_sauce_jar.jpg');
  assert.equal(resolveProductPhotoUrl('Cherrytomaten'), '/product-photos/tomato_fresh.jpg');
  assert.equal(resolveProductPhotoUrl('Kichererbsen (Dose)'), '/product-photos/legumes_can.jpg');
  assert.equal(resolveProductPhotoUrl('Rote Linsen'), '/product-photos/lentils_bag.jpg');
  assert.equal(resolveProductPhotoUrl('Kokosmilch'), '/product-photos/coconut_milk_can.jpg');
  assert.equal(resolveProductPhotoUrl('Oatly Haferdrink'), '/product-photos/oat_milk_carton.jpg');
  assert.equal(resolveProductPhotoUrl('Exquisa Frischkäse Natur'), '/product-photos/cream_cheese_cup.jpg');
  assert.equal(resolveProductPhotoUrl('Bio Joghurt Natur'), '/product-photos/yogurt_cup.jpg');
  assert.equal(resolveProductPhotoUrl('Spaghetti Nr. 5'), '/product-photos/spaghetti_carton.jpg');
  assert.equal(resolveProductPhotoUrl('Penne Rigate'), '/product-photos/pasta_bag.jpg');
  assert.equal(resolveProductPhotoUrl('Thunfisch in eigenem Saft'), '/product-photos/tuna_can.jpg');
  assert.equal(resolveProductPhotoUrl('Edelstahl-Bratpfanne 28 cm'), '/product-photos/frying_pan.jpg');
  assert.equal(resolveProductPhotoUrl('Varta AA Batterien 16 Stk.'), '/product-photos/batteries_pack.jpg');

  assert.equal(applyPackagingTagToName('Tomatenmark', 'can'), 'Tomatenmark (Dose)');
  assert.equal(applyPackagingTagToName('Tomatenmark (Dose)', 'tube'), 'Tomatenmark (Tube)');
  assert.equal(applyPackagingTagToName('Tomatenmark (Tube)', 'auto'), 'Tomatenmark');
  assert.equal(detectContainerKind('Kichererbsen (Dose)', true), 'can');
  assert.equal(detectContainerKind('San Fabio Tomatenmark', true), 'tube');

  const cands = buildPhotoCandidatesForQuery('San Fabio Tomatenmark');
  assert.equal(cands[0].imageUrl, '/product-photos/tomato_paste_tube.jpg');
  assert.ok(cands.some((c) => c.imageUrl === '/product-photos/tomato_paste_can.jpg' && c.containerConflict));
});

test('every seed inventory item and offer resolves to an existing local studio photo file', () => {
  const state = createInitialState();
  for (const item of state.inventory) {
    const url = resolveProductPhotoUrl(item.name, item.iconKey, item.amount);
    const diskPath = join(process.cwd(), 'public', url.replace(/^\//, ''));
    assert.ok(existsSync(diskPath), `Missing studio photo for inventory item "${item.name}": ${url}`);
  }
  for (const offer of state.offers) {
    const url = resolveProductPhotoUrl(offer.product, offer.iconKey, offer.unit);
    const diskPath = join(process.cwd(), 'public', url.replace(/^\//, ''));
    assert.ok(existsSync(diskPath), `Missing studio photo for offer "${offer.product}": ${url}`);
  }
});


