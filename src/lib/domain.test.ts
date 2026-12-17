import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  applyInventoryCleanup,
  applyPackagingTagToName,
  buildBlankWeekMealPlan,
  buildPhotoCandidatesForQuery,
  calculateBudgetPacing,
  calculateShoppingCostSummary,
  clearDeviceCaches,
  cleanOfferDisplayName,
  compactStateForDeviceCache,
  computeDiscountPercent,
  computeNormalizedUnitPrice,
  deductNumericAmount,
  deduplicateOffersCheapestAcrossStores,
  deriveOfferCategory,
  detectAldiRegion,
  detectContainerKind,
  detectKnownBrands,
  evaluateOfferExclusion,
  getStoreEmptyBadgeMeta,
  inferInventoryCategory,
  isNonFoodOfferCategory,
  measureDeviceStorageKb,
  mergeShoppingItems,
  normalizeAmountWithFillTag,
  normalizeCanonicalOfferName,
  parseGermanFloat,
  previewInventoryCleanup,
  rankRescueRecipes,
  repairInventoryItem,
  repairOfferCategory,
  resolveAccurateProductPhotoUrl,
  resolveIngredientIconKey,
  resolveProductPhotoUrl,
  sanitizeAmountLabel,
  sanitizeProductName,
  scorePhotoCandidate,
  storeMatches,
  stripStoreLinePrefix,
  wipeHistoryKeepInventoryState,
} from './domain';
import { mapOfferCategoryToInventoryCategory } from './catalogs';
import { createInitialState, RECIPE_CATALOG, REFERENCE_TODAY_ISO } from './seedData';
import {
  addSealedPacks,
  applyMultiServingConsumption,
  computeStockMetrics,
  consumeOpenUnit,
  deductFromStock,
  getEffectiveStock,
  getEffectiveUrgencyStatus,
  getFillChipsForItem,
  getQuickDeductPresets,
  isDiscreteCountPack,
  isDryShelfStableFoodItem,
  isItemCriticalFood,
  isItemUrgentOrCriticalFood,
  isShelfStableNonCriticalItem,
  isSmallDoseCondiment,
  openPackAndDeduct,
  openSealedPack,
  suggestShelfLifeAfterOpen,
  suggestShelfLifeProfile,
  syncItemWithStock,
} from './stock';
import { buildExpiryAlertSummary } from './notifications';
import type { InventoryItem } from './types';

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
  assert.equal(deriveOfferCategory('Isolier-Trinkbecher 400 ml'), 'Küche & Wohnen');
  assert.equal(deriveOfferCategory('Varta AA Batterien 16 Stk.'), 'Technik, Freizeit & Sonstiges');
  assert.equal(isNonFoodOfferCategory('Küche & Wohnen'), true);
  assert.equal(isNonFoodOfferCategory('Kochen'), false);
  assert.equal(resolveIngredientIconKey('Edelstahl-Bratpfanne'), 'kitchenware');
  assert.equal(resolveIngredientIconKey('Persil Waschmittel'), 'household');
  assert.equal(resolveIngredientIconKey('Balea Shampoo'), 'drugstore');

  // Dairy / dessert cups ("Becher") must stay in food categories even if legacy raw category was Küche & Wohnen
  assert.equal(deriveOfferCategory('Müller Joghurt mit der Ecke', 'Küche & Wohnen', '150-g-Becher'), 'Kochen');
  assert.equal(deriveOfferCategory('Ehrmann Almighurt', 'Küche & Wohnen', '150-100 g Becher/Packung'), 'Kochen');
  assert.equal(deriveOfferCategory('Milsani Schmand', 'Küche & Wohnen', '24 % Fett, 200-g-Becher'), 'Kochen');
  assert.equal(deriveOfferCategory('Ehrmann Grand Dessert', 'Küche & Wohnen', '190 g Becher'), 'Snacks & Getränke');
  assert.equal(deriveOfferCategory('Mousse au Chocolat', 'Küche & Wohnen', '75g Becher'), 'Snacks & Getränke');
  assert.equal(
    repairOfferCategory({
      product: 'Berchtesgadener Land Frucht-Joghurt',
      unit: '150g Becher',
      offerCategory: 'Küche & Wohnen',
    }),
    'Kochen'
  );
  assert.equal(
    repairOfferCategory({
      product: 'Edelstahl-Bratpfanne 28 cm',
      unit: '1 Stück',
      offerCategory: 'Küche & Wohnen',
    }),
    'Küche & Wohnen'
  );
});

test('category classification avoids substring bleed between cooking, snacks/drinks, and non-food', () => {
  // Food words containing drink/snack/non-food substrings must stay in Kochen
  assert.equal(deriveOfferCategory('Schweinefilet frisch', 'Snacks & Getränke'), 'Kochen');
  assert.equal(deriveOfferCategory('Bierwurst Aufschnitt', 'Snacks & Getränke'), 'Kochen');
  assert.equal(deriveOfferCategory('Bierschinken 150 g', 'Snacks & Getränke'), 'Kochen');
  assert.equal(deriveOfferCategory('Weintrauben hell kernlos', 'Snacks & Getränke'), 'Kochen');
  assert.equal(deriveOfferCategory('Limonen 500 g Netz', 'Snacks & Getränke'), 'Kochen');
  assert.equal(deriveOfferCategory('Rodeo Chili Bohnen', 'Drogerie & Pflege'), 'Kochen');
  assert.equal(deriveOfferCategory('Crème fraîche 200 g', 'Drogerie & Pflege'), 'Kochen');
  assert.equal(deriveOfferCategory('Pflanzenöl 1 l', 'Technik, Freizeit & Sonstiges'), 'Kochen');
  assert.equal(deriveOfferCategory('Pfannengemüse Italia 450 g', 'Küche & Wohnen'), 'Kochen');
  assert.equal(deriveOfferCategory('Gemüsepfanne Asia', 'Küche & Wohnen'), 'Kochen');
  assert.equal(deriveOfferCategory('Schokokissen Müsli 500 g', 'Küche & Wohnen'), 'Snacks & Getränke');
  assert.equal(deriveOfferCategory('Weißweinessig 500 ml', 'Snacks & Getränke'), 'Kochen');
  assert.equal(deriveOfferCategory('Reiswein Mirin 250 ml', 'Snacks & Getränke'), 'Kochen');
  assert.equal(deriveOfferCategory('Semmelbrösel 400 g', 'Küche & Wohnen'), 'Kochen');
  assert.equal(deriveOfferCategory('Passierte Tomaten', 'Für die Küche', '500 g'), 'Kochen');

  // Hardware & cosmetics containing food words must stay strictly in Non-Food
  assert.equal(deriveOfferCategory('Melitta Kaffeefilter 1x4 80 Stk.'), 'Haushalt & Reinigung');
  assert.equal(deriveOfferCategory('Bosch Kaffeemaschine Filter'), 'Küche & Wohnen');
  assert.equal(deriveOfferCategory('Profissimo Teelichter 100er'), 'Küche & Wohnen');
  assert.equal(deriveOfferCategory('Alpecin Bier-Shampoo 250 ml'), 'Drogerie & Pflege');
  assert.equal(deriveOfferCategory('Nivea Kokos-Duschgel 250 ml'), 'Drogerie & Pflege');
  assert.equal(deriveOfferCategory('Viss Scheuermilch 500 ml'), 'Haushalt & Reinigung');
  assert.equal(deriveOfferCategory('Garnier Sonnenmilch LSF 50'), 'Drogerie & Pflege');
  assert.equal(deriveOfferCategory('Elvital Haaröl 100 ml'), 'Drogerie & Pflege');
  assert.equal(deriveOfferCategory('Nuss-Nougat-Creme 400 g', 'Drogerie & Pflege'), 'Snacks & Getränke');

  // repairOfferCategory heals misclassifications in all 6 directions
  assert.equal(repairOfferCategory({ product: 'Coca-Cola Zero', unit: '1,5 l', offerCategory: 'Kochen' }), 'Snacks & Getränke');
  assert.equal(repairOfferCategory({ product: 'Balea Duschgel', unit: '300 ml', offerCategory: 'Kochen' }), 'Drogerie & Pflege');
  assert.equal(repairOfferCategory({ product: 'Varta AA Batterien', unit: '12 Stk.', offerCategory: 'Kochen' }), 'Technik, Freizeit & Sonstiges');
  assert.equal(repairOfferCategory({ product: 'Pril Spülmittel', unit: '450 ml', offerCategory: 'Drogerie & Pflege' }), 'Haushalt & Reinigung');
  assert.equal(repairOfferCategory({ product: 'Basmatireis 1 kg', unit: '1 kg', offerCategory: 'Snacks & Getränke' }), 'Kochen');

  // Word boundaries for short icon keywords ('tee')
  assert.notEqual(resolveIngredientIconKey('Rote Beete 500 g'), 'coffee');
  assert.equal(resolveIngredientIconKey('Teelichter 50er'), 'kitchenware');
  assert.equal(resolveIngredientIconKey('Kamillentee 20 Beutel'), 'coffee');
});

test('mapOfferCategoryToInventoryCategory and repairInventoryItem isolate food and non-food inventory buckets', () => {
  assert.equal(mapOfferCategoryToInventoryCategory('Haushalt & Reinigung', 'Persil Waschmittel'), 'Haushalt & Drogerie');
  assert.equal(mapOfferCategoryToInventoryCategory('Haushalt & Reinigung', 'Backpapier Zuschnitte'), 'Küche & Non-Food');
  assert.equal(mapOfferCategoryToInventoryCategory('Küche & Wohnen', 'Edelstahl Bratpfanne'), 'Küche & Non-Food');
  assert.equal(mapOfferCategoryToInventoryCategory('Kochen', 'Müller Joghurt mit der Ecke'), 'Kühlung (Milch/Fleisch/Tofu)');
  assert.equal(mapOfferCategoryToInventoryCategory('Snacks & Getränke', 'Coca-Cola 1,5 l'), 'Getränke');
  assert.equal(mapOfferCategoryToInventoryCategory('Kochen', 'Kikkoman Sojasauce'), 'Asia / Spezial');

  assert.equal(inferInventoryCategory('Geschälte Tomaten Dose').category, 'Trocken & Konserven');
  assert.equal(inferInventoryCategory('Tomatensauce Basilikum').category, 'Trocken & Konserven');
  assert.equal(inferInventoryCategory('Pflanzenöl 1 l').category, 'Trocken & Konserven');
  assert.equal(inferInventoryCategory('Frische Tomaten 500 g').category, 'Frisch & Gemüse');

  const dryInChilled = repairInventoryItem({
    id: 'inv-bleed-1',
    name: 'Basmatireis',
    quantity: 1,
    amount: '1 kg',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    status: 'Vorrat (haltbar)',
    shelfLifeDays: 180,
    expiresAt: '2027-05-01',
    iconKey: 'rice',
    photoVerified: true,
    addedAt: REFERENCE_TODAY_ISO,
  });
  assert.equal(dryInChilled.category, 'Trocken & Konserven');

  const asiaInChilled = repairInventoryItem({
    id: 'inv-bleed-2',
    name: 'Kokosmilch',
    quantity: 2,
    amount: '400 ml',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    status: 'Vorrat (haltbar)',
    shelfLifeDays: 180,
    expiresAt: '2027-05-01',
    iconKey: 'coconut_milk',
    photoVerified: true,
    addedAt: REFERENCE_TODAY_ISO,
  });
  assert.equal(asiaInChilled.category, 'Asia / Spezial');

  const passataInFresh = repairInventoryItem({
    id: 'inv-bleed-3',
    name: 'Passierte Tomaten',
    quantity: 1,
    amount: '500 g',
    category: 'Frisch & Gemüse',
    status: 'Bald (diese Woche)',
    shelfLifeDays: 6,
    expiresAt: '2026-12-17',
    iconKey: 'tomato_sauce',
    photoVerified: true,
    addedAt: REFERENCE_TODAY_ISO,
  });
  assert.equal(passataInFresh.category, 'Trocken & Konserven');

  const nutellaInDrugstore = repairInventoryItem({
    id: 'inv-bleed-4',
    name: 'Nuss-Nougat-Creme',
    quantity: 1,
    amount: '400 g',
    category: 'Haushalt & Drogerie',
    status: 'Vorrat (haltbar)',
    shelfLifeDays: 180,
    expiresAt: '2027-05-01',
    iconKey: 'spread',
    photoVerified: true,
    addedAt: REFERENCE_TODAY_ISO,
  });
  assert.equal(nutellaInDrugstore.category, 'Snacks & Süßes');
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

  const expandedCases: Array<[string, string]> = [
    ['Nongshim Shin Ramyun', '/product-photos/ramen_pack.jpg'],
    ['Reisnudeln Pad Thai', '/product-photos/rice_noodles_bag.jpg'],
    ['Udon Nudeln frisch', '/product-photos/udon_noodles_pack.jpg'],
    ['Bibigo Gyoza Gemüse', '/product-photos/gyoza_bag.jpg'],
    ['Flying Goose Sriracha', '/product-photos/sriracha_bottle.jpg'],
    ['Geröstetes Sesamöl', '/product-photos/sesame_oil_bottle.jpg'],
    ['Squid Fischsauce', '/product-photos/fish_sauce_bottle.jpg'],
    ['Mizkan Reisessig', '/product-photos/rice_vinegar_bottle.jpg'],
    ['Sempio Gochujang', '/product-photos/gochujang_tub.jpg'],
    ['Hikari Miso Paste', '/product-photos/miso_paste_tub.jpg'],
    ['Mae Ploy Rote Currypaste', '/product-photos/curry_paste_jar.jpg'],
    ['Jongga Mat Kimchi', '/product-photos/kimchi_jar.jpg'],
    ['Frischer Pak Choi', '/product-photos/bok_choy_fresh.jpg'],
    ['Bio Ingwer', '/product-photos/ginger_fresh.jpg'],
    ['Nori Algenblätter', '/product-photos/nori_sheets_pack.jpg'],
    ['Panko Paniermehl', '/product-photos/panko_bag.jpg'],
    ['Pesto alla Genovese', '/product-photos/pesto_jar.jpg'],
    ['Langnese Blütenhonig', '/product-photos/honey_jar.jpg'],
    ['Schwartau Erdbeer Marmelade', '/product-photos/jam_jar.jpg'],
    ['Kölln Haferflocken zart', '/product-photos/oats_bag.jpg'],
    ['Weihenstephan Vollmilch 3,5%', '/product-photos/milk_carton.jpg'],
    ['Kewpie Mayonnaise', '/product-photos/mayo_tube.jpg'],
    ['Weizen Tortilla Wraps', '/product-photos/tortilla_wraps_pack.jpg'],
    ['Bio Zitronen', '/product-photos/lemon_fresh.jpg'],
  ];
  for (const [label, expected] of expandedCases) {
    assert.equal(resolveProductPhotoUrl(label), expected, `Photo mismatch for ${label}`);
    const diskPath = join(process.cwd(), 'public', expected.replace(/^\//, ''));
    assert.ok(existsSync(diskPath), `Missing studio photo file: ${diskPath}`);
  }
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

test('storeMatches handles Go Asia, organic chains, and distinguishes Netto variants', () => {
  assert.equal(storeMatches('Go Asia', 'goasia'), true);
  assert.equal(storeMatches('Go-Asia Supermarkt', 'Go Asia'), true);
  assert.equal(storeMatches("Denn's", "Denn's Biomarkt"), true);
  assert.equal(storeMatches('Vinh Loi Asiamarkt', 'Vinh-Loi'), true);
  assert.equal(storeMatches('Netto', 'Netto Marken-Discount'), true);
  assert.equal(storeMatches('Netto', 'Netto (Scottie)'), true);
  assert.equal(storeMatches('Netto (Scottie)', 'Netto Marken-Discount'), false);
  assert.equal(computeDiscountPercent(1.99, 2.99), 33);
  assert.equal(computeDiscountPercent(2.99, 2.99), 0);
  assert.equal(computeDiscountPercent(2.99), 0);
});

test('multi-pack stock tracks sealed and opened packs independently with FIFO cascading deduction', () => {
  const base: InventoryItem = {
    id: 'inv-test-rice',
    name: 'Jasminreis',
    quantity: 3,
    amount: '500 g',
    category: 'Asia / Spezial',
    status: 'Vorrat (haltbar)',
    shelfLifeDays: 180,
    expiresAt: '2027-06-09',
    iconKey: 'rice_grain',
    photoVerified: true,
    addedAt: REFERENCE_TODAY_ISO,
  };

  // Opening 1 of 3 sealed 500 g packs leaves 2 sealed + 1 open without losing sealed expiry
  const opened = openSealedPack(base, REFERENCE_TODAY_ISO, {
    remainingAmount: 300,
    shelfLifeAfterOpenDays: 30,
  });
  assert.equal(opened.stock?.sealedCount, 2);
  assert.equal(opened.stock?.openUnits.length, 1);
  assert.equal(opened.stock?.openUnits[0].remainingAmount, 300);
  assert.equal(opened.expiresAt, '2027-06-09');
  assert.equal(opened.stock?.openUnits[0].expiresAt, '2027-01-10');

  const m1 = computeStockMetrics(opened);
  assert.equal(m1.sealedCount, 2);
  assert.equal(m1.openCount, 1);
  assert.equal(m1.totalMassG, 1300);
  assert.equal(m1.sortableTotalAmount, 1300);

  // Adding a sealed pack leaves the opened pack untouched
  const restocked = addSealedPacks(opened, 1, REFERENCE_TODAY_ISO);
  assert.ok(restocked);
  assert.equal(restocked.stock?.sealedCount, 3);
  assert.equal(restocked.stock?.openUnits.length, 1);

  // Deducting 450 g drains the 300 g open pack first and cracks open 1 sealed pack to 350 g
  const cascaded = deductFromStock(opened, 450, 'g', REFERENCE_TODAY_ISO);
  assert.equal(cascaded.applied, true);
  assert.equal(cascaded.openedNewPacks, 1);
  assert.ok(cascaded.item);
  assert.equal(cascaded.item.stock?.sealedCount, 1);
  assert.equal(cascaded.item.stock?.openUnits.length, 1);
  assert.equal(cascaded.item.stock?.openUnits[0].remainingAmount, 350);

  // Finishing just the open pack keeps the remaining 1 sealed pack intact
  const afterFinish = consumeOpenUnit(
    cascaded.item,
    cascaded.item.stock!.openUnits[0].id,
    REFERENCE_TODAY_ISO
  );
  assert.ok(afterFinish);
  assert.equal(afterFinish.stock?.sealedCount, 1);
  assert.equal(afterFinish.stock?.openUnits.length, 0);
});

test('seed data includes active Go Asia sale offers and selects Go Asia by default', () => {
  const state = createInitialState();
  assert.ok(state.preferences.selectedStores.includes('Go Asia'));
  const goAsiaOffers = state.offers.filter((o) => storeMatches(o.store, 'Go Asia'));
  assert.ok(goAsiaOffers.length >= 6);
  assert.ok(goAsiaOffers.some((o) => computeDiscountPercent(o.price, o.originalPrice) > 0));
});

test('resolveAccurateProductPhotoUrl blocks generic honey jar catch-all and mismatched meat/dairy fallbacks', () => {
  assert.equal(resolveAccurateProductPhotoUrl('Best Moments Spargelspitzen'), null);
  assert.equal(resolveAccurateProductPhotoUrl('Best Moments Mini-Knödel'), null);
  assert.equal(resolveAccurateProductPhotoUrl('Best Moments Dessert'), null);
  assert.equal(resolveAccurateProductPhotoUrl('Wiltmann Salami'), null);
  assert.equal(resolveAccurateProductPhotoUrl('Best Moments Sahnemerrettich'), null);
  assert.equal(resolveAccurateProductPhotoUrl('Namdong K-Noodles'), '/product-photos/ramen_pack.jpg');
  assert.equal(resolveAccurateProductPhotoUrl('Sanella Streichfett'), '/product-photos/butter_block.jpg');
  assert.equal(stripStoreLinePrefix('Best Moments Spargelspitzen'), 'Spargelspitzen');
  assert.equal(stripStoreLinePrefix('Rewe Beste Wahl Tomatenmark'), 'Tomatenmark');
});

test('wipeHistoryKeepInventoryState clears all cooking/budget/plan history while preserving inventory and settings', () => {
  const initial = createInitialState();
  const invLen = initial.inventory.length;
  const wiped = wipeHistoryKeepInventoryState(initial, { todayIso: REFERENCE_TODAY_ISO });
  assert.equal(wiped.inventory.length, invLen);
  assert.deepEqual(wiped.inventory, initial.inventory);
  assert.deepEqual(wiped.preferences, initial.preferences);
  assert.equal(wiped.cookedRecipes.length, 0);
  assert.equal(wiped.plannedRecipes.length, 0);
  assert.equal(wiped.shoppingList.length, 0);
  assert.equal(wiped.inbox.length, 0);
  assert.equal(wiped.receipts.length, 0);
  assert.equal(wiped.expenses.length, 0);
  assert.equal(wiped.calendarDays.length, 0);
  assert.equal(wiped.cookedComponents.length, 0);
  assert.equal(wiped.mealPlan.days.length, 7);
  assert.equal(wiped.mealPlan.days[0]?.dateIso, REFERENCE_TODAY_ISO);
  assert.ok(wiped.mealPlan.days.every((d) => d.mealTitle === ''));
  assert.equal(wiped.historyResetVersion, 1);

  const thursdayBlank = buildBlankWeekMealPlan('2026-12-17', 2);
  assert.equal(thursdayBlank.days[0]?.dateIso, '2026-12-17');
  assert.equal(thursdayBlank.days[0]?.day, 'Donnerstag');
  assert.equal(thursdayBlank.days[6]?.dateIso, '2026-12-23');
  assert.equal(thursdayBlank.days[6]?.day, 'Mittwoch');
  assert.equal(thursdayBlank.days[0]?.servings, 2);
});

test('evaluateOfferExclusion filters pet food, respects word boundaries and skips plant-based meat substitutes', () => {
  const petOffer = {
    id: 'o1',
    store: 'Penny',
    product: 'Whiskas Katzenfutter Lachs in Gelee',
    price: 0.55,
    unit: '85 g',
    validUntil: '2026-12-19',
    offerCategory: 'Haushalt & Reinigung' as const,
    weekKey: '2026-W50',
  };
  const petRes = evaluateOfferExclusion(petOffer, {
    excludedGroups: ['pets'],
    excludedKeywords: [],
  });
  assert.equal(petRes.excluded, true);
  assert.equal(petRes.reason, 'Keine Tiernahrung');

  const grapeOffer = {
    id: 'o2',
    store: 'Aldi Süd',
    product: 'Tafeltrauben Weintrauben kernlos hell',
    price: 1.99,
    unit: '500 g',
    validUntil: '2026-12-19',
    offerCategory: 'Kochen' as const,
    weekKey: '2026-W50',
  };
  assert.equal(
    evaluateOfferExclusion(grapeOffer, { excludedGroups: ['alcohol_tobacco'], excludedKeywords: [] }).excluded,
    false
  );

  const wineOffer = {
    ...grapeOffer,
    id: 'o3',
    product: 'Riesling Weißwein trocken',
  };
  assert.equal(
    evaluateOfferExclusion(wineOffer, { excludedGroups: ['alcohol_tobacco'], excludedKeywords: [] }).excluded,
    true
  );

  const veganSchnitzel = {
    ...grapeOffer,
    id: 'o4',
    product: 'Rügenwalder Veganes Schnitzel',
  };
  assert.equal(
    evaluateOfferExclusion(veganSchnitzel, { excludedGroups: ['meat_poultry'], excludedKeywords: [] }).excluded,
    false
  );
  assert.equal(
    evaluateOfferExclusion(veganSchnitzel, { excludedGroups: [], excludedKeywords: ['rügenwalder'] }).excluded,
    true
  );
});

test('getStoreEmptyBadgeMeta returns descriptive empty tags for blocked, js_only, filtered, and unfetched stores', () => {
  const blocked = getStoreEmptyBadgeMeta('Go Asia', 0, 0, {
    fetchedAt: '2026-12-12T10:00:00Z',
    week_key: '2026-W50',
    total: 0,
    cached_images: 0,
    errors: [],
    storeReports: [
      {
        store: 'Go Asia',
        status: 'blocked',
        savedCount: 0,
        rawCount: 0,
        sourcesUsed: ['kaufda', 'custom_url'],
        pagesFetched: 1,
        imagesCached: 0,
        truncated: false,
        error: 'Cloudflare',
        note: '',
      },
    ],
  });
  assert.ok(blocked);
  assert.equal(blocked.tag, 'Bot-Schutz');
  assert.equal(blocked.tone, 'error');

  const jsOnly = getStoreEmptyBadgeMeta('Bio Company', 0, 0, {
    fetchedAt: '2026-12-12T10:00:00Z',
    week_key: '2026-W50',
    total: 0,
    cached_images: 0,
    errors: [],
    storeReports: [
      {
        store: 'Bio Company',
        status: 'js_only',
        savedCount: 0,
        rawCount: 0,
        sourcesUsed: ['custom_url'],
        pagesFetched: 1,
        imagesCached: 0,
        truncated: false,
        error: '',
        note: 'PDF',
      },
    ],
  });
  assert.ok(jsOnly);
  assert.equal(jsOnly.tag, 'PDF/JS');
  assert.equal(jsOnly.tone, 'warn');

  const filteredOut = getStoreEmptyBadgeMeta('Rossmann', 24, 0, null);
  assert.ok(filteredOut);
  assert.equal(filteredOut.tag, '0/24');
  assert.equal(filteredOut.tone, 'neutral');

  const unfetched = getStoreEmptyBadgeMeta('Go Asia', 0, 0, null);
  assert.ok(unfetched);
  assert.equal(unfetched.tag, '0 · offen');
});

test('receipt sanitization strips cashier/EC slip noise, infers Edeka/Rewe from private labels, and removes prompt echo', async () => {
  const {
    isReceiptNoiseLabel,
    sanitizeReceiptExcludedNote,
    sanitizeReceiptStoreLabel,
  } = await import('./domain.ts');

  assert.equal(isReceiptNoiseLabel('Kasse 764, Kassiererin*in 3573'), true);
  assert.equal(isReceiptNoiseLabel('KUNDE-BILLEG'), true);
  assert.equal(isReceiptNoiseLabel('Edeka'), false);

  assert.equal(
    sanitizeReceiptStoreLabel('Kasse 764, Kassiererin*in 3573', '', [
      { name: 'GUT&GÜNSTIG Haferflocken' },
    ]),
    'Edeka'
  );
  assert.equal(
    sanitizeReceiptStoreLabel('KUNDE-BILLEG', '', [{ name: 'ja! Basmatireis' }]),
    'Rewe'
  );
  assert.equal(sanitizeReceiptStoreLabel('Kasse 764, Kassiererin*in 3573', '', []), 'Unbekannter Markt');
  assert.equal(sanitizeReceiptStoreLabel('E-Center Müllerstadt', '', []), 'Edeka');

  assert.equal(
    sanitizeReceiptExcludedNote(
      'Pfand, Leergut, Tragetaschen, Rabattzeilen und reines Non-Food ausgeschlossen. · Auto-Erkennung: Kassenbon mit Artikeln und Summe'
    ),
    ''
  );
  assert.equal(
    sanitizeReceiptExcludedNote('Pfand 0,50 € · Auto-Erkennung: Kassenbon mit Artikeln und Summe'),
    'Pfand 0,50 €'
  );
});

test('sanitizeProductName, brand masking, scoring and repairInventoryItem prevent Müller-Licht bulb mismatches and receipt noise', () => {
  assert.equal(sanitizeProductName('Müller MÖZZARELLI 0,89 € x'), 'Müller Mozzarella');
  assert.equal(sanitizeProductName('Müller Bacon 1,19 € x'), 'Müller Bacon');
  assert.equal(
    sanitizeProductName('Joghurt Eis mit Fruchtgeschmack -Milchpulver 470g COCON COCON'),
    'Joghurt Eis mit Fruchtgeschmack, Milchpulver 470 g Cocon'
  );
  assert.equal(sanitizeAmountLabel('1.78', 'Müller MÖZZARELLI 0,89 € x'), '1 Stk.');
  assert.equal(sanitizeAmountLabel('2.38', 'Müller Bacon 1,19 € x'), '1 Stk.');
  assert.equal(sanitizeAmountLabel('0,482 kg'), '0,482 kg');

  assert.deepEqual(detectKnownBrands('Müller-Licht LED Lampe E27 806 Lumen'), []);
  assert.equal(resolveIngredientIconKey('Joghurt Eis mit Fruchtgeschmack 470 g'), 'frozen');
  assert.equal(resolveProductPhotoUrl('Joghurt Eis mit Fruchtgeschmack 470 g'), '/product-photos/frozen_box.jpg');
  assert.equal(resolveProductPhotoUrl('Müller Mozzarella'), '/product-photos/cheese_wedge.jpg');
  assert.equal(resolveProductPhotoUrl('Müller Bacon'), '/product-photos/meat_pack.jpg');

  const bulbForMozzarella = scorePhotoCandidate('Müller Mozzarella', {
    id: 'bulb-1',
    title: 'Müller-Licht LED Leuchtmittel E27 warmweiß',
    brand: 'Müller-Licht',
    packaging: 'Karton',
    quantity: '1 Stk.',
    imageUrl: 'https://products.dm-static.com/images/f_auto/v123/mueller-licht-led.jpg',
    iconKey: 'electronics',
    source: 'openproductsfacts',
  });
  assert.equal(bulbForMozzarella.autoVerify, false);
  assert.equal(bulbForMozzarella.brandConflict, true);
  assert.equal(bulbForMozzarella.nonFoodMismatch, true);
  assert.ok(bulbForMozzarella.score <= 0.08);

  const repairedMozzarella = repairInventoryItem({
    id: 'inv-bad-1',
    name: 'Müller MÖZZARELLI 0,89 € x',
    quantity: 1,
    amount: '1.78',
    category: 'Frisch & Gemüse',
    status: 'Bald (diese Woche)',
    shelfLifeDays: 6,
    expiresAt: '2026-12-17',
    iconKey: 'fruit',
    customImageDataUrl: 'https://products.dm-static.com/images/f_auto/mueller-licht-led.jpg',
    photoVerified: true,
    addedAt: '2026-12-12',
  });
  assert.equal(repairedMozzarella.name, 'Müller Mozzarella');
  assert.equal(repairedMozzarella.amount, '1 Stk.');
  assert.equal(repairedMozzarella.category, 'Kühlung (Milch/Fleisch/Tofu)');
  assert.equal(repairedMozzarella.iconKey, 'cheese');
  assert.equal(repairedMozzarella.customImageDataUrl, undefined);

  const repairedIceCream = repairInventoryItem({
    id: 'inv-bad-2',
    name: 'Joghurt Eis mit Fruchtgeschmack -Milchpulver 470g COCON COCON',
    quantity: 1,
    amount: 'voll',
    category: 'Snacks & Süßes',
    status: 'Bald (diese Woche)',
    shelfLifeDays: 10,
    expiresAt: '2026-12-16',
    iconKey: 'snack',
    photoVerified: true,
    addedAt: '2026-12-12',
  });
  assert.equal(repairedIceCream.name, 'Joghurt Eis mit Fruchtgeschmack, Milchpulver 470 g Cocon');
  assert.equal(repairedIceCream.category, 'Tiefkühl');
  assert.equal(repairedIceCream.iconKey, 'frozen');
});

test('multipacks unpack sub-items and countable packages deduct items directly on open', () => {
  const udonMultipack: InventoryItem = {
    id: 'inv-udon-multi',
    name: 'Udon-Nudeln 3er-Pack',
    quantity: 1,
    amount: '3×200 g',
    category: 'Asia / Spezial',
    status: 'Vorrat (haltbar)',
    shelfLifeDays: 180,
    expiresAt: '2027-06-09',
    iconKey: 'pasta',
    photoVerified: true,
    addedAt: REFERENCE_TODAY_ISO,
  };
  const udonStock = getEffectiveStock(udonMultipack);
  assert.equal(udonStock.sealedCount, 3);
  assert.equal(udonStock.packSize, 200);
  assert.equal(udonStock.packUnit, 'g');

  // Taking 1 sub-pack (200 g) leaves 2 sealed 200 g packs cleanly
  const afterOnePack = openPackAndDeduct(udonMultipack, REFERENCE_TODAY_ISO, {
    consumeAmount: 200,
    consumeUnit: 'g',
  });
  assert.ok(afterOnePack);
  assert.equal(afterOnePack.stock?.sealedCount, 2);
  assert.equal(afterOnePack.stock?.openUnits.length, 0);

  const eggs: InventoryItem = {
    id: 'inv-eggs-10',
    name: 'Freilandeier (M)',
    quantity: 1,
    amount: '10 Stk.',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    status: 'Vorrat (haltbar)',
    shelfLifeDays: 18,
    expiresAt: '2026-12-28',
    iconKey: 'egg',
    photoVerified: true,
    addedAt: REFERENCE_TODAY_ISO,
  };
  assert.equal(isDiscreteCountPack(eggs), true);
  const eggPresets = getQuickDeductPresets({
    unit: 'stk',
    name: eggs.name,
    packSize: 10,
  });
  assert.deepEqual(
    eggPresets.map((p) => p.label),
    ['−1 Stk.', '−2 Stk.', '−3 Stk.']
  );

  // Opening eggs & immediately using 2 Stk. leaves 8 Stk. open
  const afterTwoEggs = openPackAndDeduct(eggs, REFERENCE_TODAY_ISO, {
    consumeAmount: 2,
    consumeUnit: 'stk',
  });
  assert.ok(afterTwoEggs);
  assert.equal(afterTwoEggs.stock?.sealedCount, 0);
  assert.equal(afterTwoEggs.stock?.openUnits.length, 1);
  assert.equal(afterTwoEggs.stock?.openUnits[0].remainingAmount, 8);
  assert.equal(afterTwoEggs.stock?.openUnits[0].fillPercent, 80);

  // Calling openSealedPack on already-open discrete count pack steps by 1 piece instead of 25%
  const afterThirdEgg = openSealedPack(afterTwoEggs, REFERENCE_TODAY_ISO);
  assert.equal(afterThirdEgg.stock?.openUnits[0].remainingAmount, 7);
});

test('condiments, sauces, oils, and spices use small dosing presets instead of 1/4th jumps', () => {
  assert.equal(isSmallDoseCondiment('Kikkoman Sojasauce'), true);
  assert.equal(isSmallDoseCondiment('Chiliöl'), true);
  assert.equal(isSmallDoseCondiment('Develey Mittelscharfer Senf'), true);
  assert.equal(isSmallDoseCondiment('San Fabio Tomatenmark'), true);
  assert.equal(isSmallDoseCondiment('Paprikapulver edelsüß'), true);
  assert.equal(isSmallDoseCondiment('San Fabio Passierte Tomaten'), false);
  assert.equal(isSmallDoseCondiment('Aroy-D Kokosmilch Classic'), false);

  const soyPresets = getQuickDeductPresets({
    unit: 'ml',
    name: 'Kikkoman Sojasauce',
    packSize: 250,
  });
  assert.deepEqual(
    soyPresets.map((p) => p.label),
    ['−1 TL (5 ml)', '−1 EL (15 ml)', '−30 ml']
  );

  const spicePresets = getQuickDeductPresets({
    unit: 'g',
    name: 'Paprikapulver edelsüß',
    storageLocation: 'Gewürzregal',
    packSize: 75,
  });
  assert.deepEqual(
    spicePresets.map((p) => p.label),
    ['−2 g', '−5 g', '−10 g']
  );

  const genericCondimentPresets = getQuickDeductPresets({
    name: 'Sriracha Chilisauce',
  });
  assert.ok(genericCondimentPresets.every((p) => p.amount < 25));

  const soySauce: InventoryItem = {
    id: 'inv-soy',
    name: 'Kikkoman Sojasauce',
    quantity: 1,
    amount: '250 ml',
    category: 'Asia / Spezial',
    status: 'Vorrat (haltbar)',
    shelfLifeDays: 240,
    expiresAt: '2027-06-12',
    iconKey: 'sauce_bottle',
    photoVerified: true,
    addedAt: REFERENCE_TODAY_ISO,
  };
  const chips = getFillChipsForItem(soySauce);
  assert.ok(chips.some((c) => c.pct === 90));
  assert.ok(chips.some((c) => c.pct === 5));

  // Deducting 1 EL (15 ml) from 250 ml bottle leaves 235 ml (94 %) — visible and not (voll)
  const afterSoySpoon = openPackAndDeduct(soySauce, REFERENCE_TODAY_ISO, {
    consumeAmount: 1,
    consumeUnit: 'el',
  });
  assert.ok(afterSoySpoon);
  assert.equal(afterSoySpoon.stock?.openUnits[0].remainingAmount, 235);
  assert.equal(afterSoySpoon.stock?.openUnits[0].fillPercent, 94);
  assert.ok(computeStockMetrics(afterSoySpoon).compactLabel.includes('94 %'));

  // Calling openSealedPack step-down on already-open soy sauce drops by ~5% instead of 25%
  const steppedSoy = openSealedPack(afterSoySpoon, REFERENCE_TODAY_ISO);
  assert.equal(steppedSoy.stock?.openUnits[0].fillPercent, 89);
});

test('suggestShelfLifeProfile adapts unopened and opened shelf life to packaging and storage', () => {
  const tomatoPasteTube = suggestShelfLifeProfile('San Fabio Tomatenmark (Tube)', 'Trocken & Konserven', 'tube');
  assert.equal(tomatoPasteTube.resolvedPackaging, 'tube');
  assert.equal(tomatoPasteTube.shelfLifeDays, 180);
  assert.equal(tomatoPasteTube.afterOpenDays, 28);

  const tomatoCan = suggestShelfLifeProfile('Mutti Polpa (Dose)', 'Trocken & Konserven', 'can');
  assert.equal(tomatoCan.resolvedPackaging, 'can');
  assert.equal(tomatoCan.shelfLifeDays, 540);
  assert.equal(tomatoCan.afterOpenDays, 4);

  const freshSpinach = suggestShelfLifeProfile('Frischer Babyspinat', 'Frisch & Gemüse', 'fresh');
  assert.equal(freshSpinach.resolvedPackaging, 'fresh');
  assert.equal(freshSpinach.shelfLifeDays, 3);
  assert.equal(freshSpinach.afterOpenDays, 3);

  const frozenSpinach = suggestShelfLifeProfile('Spinat', 'Frisch & Gemüse', 'auto', 'Gefrierfach');
  assert.equal(frozenSpinach.shelfLifeDays, 120);
  assert.equal(frozenSpinach.afterOpenDays, 60);

  const parmesanBlock = suggestShelfLifeProfile('Parmesan am Stück', 'Kühlung (Milch/Fleisch/Tofu)', 'block');
  assert.equal(parmesanBlock.shelfLifeDays, 30);
  assert.ok(parmesanBlock.reason.length > 0);
});

test('applyMultiServingConsumption scales weights, slices-to-grams, condiments, and leftovers for 4 people', () => {
  const inventory: InventoryItem[] = [
    {
      id: 'inv-pasta',
      name: 'Barilla Spaghetti',
      quantity: 2,
      amount: '500 g',
      category: 'Trocken & Konserven',
      status: 'Vorrat (haltbar)',
      shelfLifeDays: 365,
      expiresAt: '2027-06-01',
      iconKey: 'pasta',
      photoVerified: true,
      addedAt: REFERENCE_TODAY_ISO,
    },
    {
      id: 'inv-cheese',
      name: 'Gouda jung',
      quantity: 1,
      amount: '250 g',
      category: 'Kühlung (Milch/Fleisch/Tofu)',
      status: 'Kritisch (1-2 Tage)',
      priceEur: 2.2,
      shelfLifeDays: 14,
      expiresAt: '2026-12-13',
      iconKey: 'cheese',
      photoVerified: true,
      addedAt: REFERENCE_TODAY_ISO,
    },
    {
      id: 'inv-soy-batch',
      name: 'Kikkoman Sojasauce',
      quantity: 1,
      amount: '250 ml',
      category: 'Asia / Spezial',
      status: 'Vorrat (haltbar)',
      shelfLifeDays: 240,
      expiresAt: '2027-06-12',
      iconKey: 'sauce_bottle',
      photoVerified: true,
      addedAt: REFERENCE_TODAY_ISO,
    },
    {
      id: 'inv-leftover',
      name: 'Vorkoch-Curry',
      quantity: 1,
      amount: '5 Portionen',
      category: 'Kühlung (Milch/Fleisch/Tofu)',
      status: 'Bald (diese Woche)',
      shelfLifeDays: 4,
      expiresAt: '2026-12-15',
      iconKey: 'cooked',
      photoVerified: true,
      addedAt: REFERENCE_TODAY_ISO,
      stock: {
        sealedCount: 0,
        openUnits: [],
        isLeftover: true,
        portions: 5,
      },
    },
  ];

  // Scale a 2-serving recipe up to 4 servings (factor 2.0)
  const result = applyMultiServingConsumption(inventory, {
    baseServings: 2,
    targetServings: 4,
    todayIso: REFERENCE_TODAY_ISO,
    usedIngredients: ['Barilla Spaghetti', 'Gouda jung', 'Kikkoman Sojasauce', 'Vorkoch-Curry'],
    ingredients: [
      { name: 'Barilla Spaghetti', amount: '200 g' }, // -> 400 g deducted across 500 g pack
      { name: 'Gouda jung', amount: '2 Scheiben' }, // -> 4 Scheiben (~100 g) converted cleanly to g
      { name: 'Kikkoman Sojasauce', amount: 'etwas' }, // -> scaled condiment deduction, not wiped out
      { name: 'Vorkoch-Curry', amount: '' }, // -> 4 portions deducted from 5 portions leftover
    ],
  });

  assert.equal(result.scaleFactor, 2);
  assert.ok(result.rescuedEur > 0);
  assert.equal(result.deductedItems.length, 4);

  const pastaAfter = result.nextInventory.find((i) => i.id === 'inv-pasta');
  assert.ok(pastaAfter);
  // Started with 2 x 500g = 1000g, minus 400g = 1 sealed 500g + 1 open 100g = 600g
  assert.equal(computeStockMetrics(pastaAfter).totalMassG, 600);

  const cheeseAfter = result.nextInventory.find((i) => i.id === 'inv-cheese');
  assert.ok(cheeseAfter);
  // 250g - (4 Scheiben * 25g = 100g) = 150g remaining
  assert.equal(computeStockMetrics(cheeseAfter).totalMassG, 150);

  const soyAfter = result.nextInventory.find((i) => i.id === 'inv-soy-batch');
  assert.ok(soyAfter);
  assert.ok((computeStockMetrics(soyAfter).totalVolumeMl ?? 0) >= 220);

  const leftoverAfter = result.nextInventory.find((i) => i.id === 'inv-leftover');
  assert.ok(leftoverAfter);
  assert.equal(leftoverAfter.stock?.portions, 1);
});

test('compactStateForDeviceCache strips inline base64 photos and offloads history in serverSlim mode', () => {
  const base = createInitialState();
  base.inventory[0] = {
    ...base.inventory[0],
    customImageDataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
  };
  base.inbox = [
    {
      id: 'inbox-1',
      scanType: 'receipt',
      sourceLabel: 'Test-Bon',
      createdAt: REFERENCE_TODAY_ISO,
      items: [],
      offers: [],
      cookingTotalEur: 12.5,
      snacksTotalEur: 0,
      otherFoodTotalEur: 0,
      excludedNote: '',
      previewDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    },
  ];
  base.offers[0] = {
    ...base.offers[0],
    imageUrl: 'data:image/webp;base64,UklGRh4=',
  };
  base.mealPlanChat = [
    {
      id: 'chat-1',
      role: 'user',
      text: 'Schnelles Essen heute?',
      createdAt: REFERENCE_TODAY_ISO,
    },
  ];
  base.savingsLog = [
    {
      id: 'sav-1',
      dateIso: REFERENCE_TODAY_ISO,
      kind: 'offer_discount',
      amountEur: 2.5,
      label: 'Angebot',
    },
  ];

  // Offline local-only compaction keeps recent offers/history, strips inline base64
  const offlineCompact = compactStateForDeviceCache(base, { serverSlim: false });
  assert.equal(offlineCompact.inventory[0].customImageDataUrl, undefined);
  assert.equal(offlineCompact.inbox[0].previewDataUrl, undefined);
  assert.equal(offlineCompact.offers[0].imageUrl, undefined);
  assert.equal(offlineCompact.mealPlanChat?.length, 1);

  // Server-First thin client keeps inventory + mealPlan + shoppingList while dropping heavy logs/offers/chat
  const slimCompact = compactStateForDeviceCache(base, { serverSlim: true });
  assert.equal(slimCompact.inventory.length, base.inventory.length);
  assert.equal(slimCompact.inventory[0].customImageDataUrl, undefined);
  assert.equal(slimCompact.offers.length, 0);
  assert.equal(slimCompact.inbox.length, 0);
  assert.equal(slimCompact.receipts.length, 0);
  assert.equal(slimCompact.cookedRecipes.length, 0);
  assert.equal(slimCompact.expenses.length, 0);
  assert.equal(slimCompact.savingsLog?.length, 0);
  assert.equal(slimCompact.mealPlanChat?.length, 0);
});

test('clearDeviceCaches and measureDeviceStorageKb track and purge localStorage caches safely', () => {
  const store = new Map<string, string>([
    ['sparkueche_server_snapshot_v1', 'x'.repeat(512)],
    ['sparkueche_lazy_photo_hits_v2', 'y'.repeat(256)],
    ['sparkueche_offline_queue_v1', 'z'.repeat(128)],
  ]);
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      get length() {
        return store.size;
      },
      key(idx: number) {
        return Array.from(store.keys())[idx] ?? null;
      },
      getItem(k: string) {
        return store.get(k) ?? null;
      },
      removeItem(k: string) {
        store.delete(k);
      },
    },
  };
  try {
    const before = measureDeviceStorageKb();
    assert.ok(before.snapshotKb > 0);
    assert.ok(before.imageCacheKb > 0);
    assert.ok(before.queueKb > 0);
    assert.ok(before.totalKb > before.snapshotKb);

    const cleared = clearDeviceCaches();
    assert.equal(cleared.removedKeys, 2);
    assert.ok(cleared.freedKb > 0);
    // Offline write queue must stay intact when clearing regenerable caches
    assert.equal(store.has('sparkueche_offline_queue_v1'), true);
    assert.equal(store.has('sparkueche_server_snapshot_v1'), false);
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('culinary herbs stay in cooking/fresh while ornamental plants and pet food stay in Technik, Freizeit & Sonstiges', () => {
  // Culinary herbs must resist KaufDA/Marktguru Garten/Pflanzen tags and heal cached non-food offers
  assert.equal(
    deriveOfferCategory('REWE Beste Wahl Petersilie', 'Heimwerken und Garten > Gartenpflanzen > Pflanzen > Kräuter', '40-g-Pckg.'),
    'Kochen'
  );
  assert.equal(
    deriveOfferCategory('REWE Beste Wahl Schnittlauch', 'Garten > Pflanzen', '25-g-Pckg.'),
    'Kochen'
  );
  assert.equal(deriveOfferCategory('Basilikum XL', 'Pflanzen', 'im Topf'), 'Kochen');
  assert.equal(
    repairOfferCategory({
      product: 'REWE Beste Wahl Petersilie',
      unit: 'Ursprung: siehe Etikett 40-g-Pckg.',
      offerCategory: 'Technik, Freizeit & Sonstiges',
    }),
    'Kochen'
  );
  assert.equal(
    repairOfferCategory({
      product: 'REWE Beste Wahl Schnittlauch',
      unit: 'Ursprung: siehe Etikett 25-g-Pckg.',
      offerCategory: 'Technik, Freizeit & Sonstiges',
    }),
    'Kochen'
  );
  assert.equal(inferInventoryCategory('REWE Beste Wahl Petersilie').category, 'Frisch & Gemüse');
  assert.equal(inferInventoryCategory('REWE Beste Wahl Schnittlauch').category, 'Frisch & Gemüse');

  // Ornamental plants go to Technik, Freizeit & Sonstiges (except edible Kaktusfeige)
  for (const plant of ['Weihnachtsstern', 'Weihnachtskaktus', 'Schmetterlingsorchidee', 'Christrose']) {
    assert.equal(deriveOfferCategory(plant, 'Pflanzen'), 'Technik, Freizeit & Sonstiges', plant);
    assert.equal(inferInventoryCategory(plant).category, 'Küche & Non-Food', plant);
  }
  assert.equal(deriveOfferCategory('Kaktusfeige', 'Obst & Gemüse'), 'Kochen');
  assert.equal(inferInventoryCategory('Kaktusfeige').category, 'Frisch & Gemüse');

  // Pet food takes strict precedence over embedded meat/fish/gourmet words
  for (const pet of [
    'Sheba Katzennahrung',
    'Sheba Katzen Nassfutter',
    'Vitakraft Bonas Kaustangen mit Huhn oder Filets Streifen mit Entenbrust',
    "Max & Mila's World Gourmet Getrocknete Filets",
  ]) {
    assert.equal(deriveOfferCategory(pet), 'Technik, Freizeit & Sonstiges', pet);
    assert.equal(inferInventoryCategory(pet).category, 'Küche & Non-Food', pet);
  }
});

test('real store catalog edge cases: cleaning, fireworks, teapot guard, umbrella stripping, compounds and soft hyphens', () => {
  assert.equal(deriveOfferCategory('Persil Universal Megaperls', 'Drogerie'), 'Haushalt & Reinigung');
  assert.equal(deriveOfferCategory('WC Frisch Kraft-Aktiv-Duftspüler', 'Reinigen'), 'Haushalt & Reinigung');
  assert.equal(deriveOfferCategory('Comet Feuerwerk', 'Feuerwerk'), 'Technik, Freizeit & Sonstiges');
  assert.equal(deriveOfferCategory('Nintendo eShop Card 25 €'), 'Technik, Freizeit & Sonstiges');
  assert.equal(deriveOfferCategory('Teekanne Kräutertee', '', '20 Beutel'), 'Snacks & Getränke');
  assert.equal(deriveOfferCategory('Teekanne Edelstahl mit Siebeinsatz', '', '1,2 l'), 'Küche & Wohnen');
  assert.equal(deriveOfferCategory('Rubin Wasserfilter Kartuschen', '', '3 Stk.'), 'Küche & Wohnen');

  // Soft hyphens, KaufDA umbrella "Lebensmittel und Getränke", plant milks, desserts, and German compounds
  assert.equal(deriveOfferCategory('Rinder-Rouladen', 'Lebensmittel und Getränke > Fleisch'), 'Kochen');
  assert.equal(deriveOfferCategory('Kerrygold Extra', 'Lebensmittel und Getränke > Butter'), 'Kochen');
  assert.equal(deriveOfferCategory('Fromi Comté', 'Lebensmittel und Getränke > Hartkäse'), 'Kochen');
  assert.equal(deriveOfferCategory('ja! Grüne Tafelbirnen', 'Lebensmittel und Getränke > Obst'), 'Kochen');
  assert.equal(deriveOfferCategory('REWE Bio Rote Bio Tafeläpfel', 'Lebensmittel und Getränke'), 'Kochen');
  assert.equal(deriveOfferCategory('Lamm\u00ad-Medaillons', 'Lebensmittel und Getränke'), 'Kochen');
  assert.equal(deriveOfferCategory('Miracel Whip Salatcreme', 'Lebensmittel und Getränke'), 'Kochen');
  assert.equal(deriveOfferCategory('REWE Feine Welt Trüffelbutter', 'Lebensmittel und Getränke'), 'Kochen');
  assert.equal(deriveOfferCategory('Alpro Barista Kokosdrink', 'Lebensmittel und Getränke'), 'Kochen');

  assert.equal(deriveOfferCategory('REWE Feine Welt Crème brûlée', 'Lebensmittel und Getränke'), 'Snacks & Getränke');
  assert.equal(deriveOfferCategory('REWE Feine Welt Premium Eierlikör', 'Lebensmittel und Getränke'), 'Snacks & Getränke');
  assert.equal(deriveOfferCategory('Bratapfel-Eis', 'Lebensmittel und Getränke'), 'Snacks & Getränke');
  assert.equal(inferInventoryCategory('Bratapfel-Eis').category, 'Tiefkühl');
  assert.equal(deriveOfferCategory('CoffeeB Coffee Balls', 'Lebensmittel und Getränke'), 'Snacks & Getränke');

  // Additional real-feed fixes discovered in 8-store live check
  assert.equal(deriveOfferCategory('FELIX Doppelt lecker vom Land in Gelee', 'Drogerie', '60 x 85 g'), 'Technik, Freizeit & Sonstiges');
  assert.equal(deriveOfferCategory('FELIX So gut wie es aussieht', 'Drogerie', '60 x 85 g'), 'Technik, Freizeit & Sonstiges');
  assert.equal(deriveOfferCategory('KUSCHELWEICH', 'Drogerie', '1 l'), 'Haushalt & Reinigung');
  assert.equal(deriveOfferCategory('Gardenline Italienische Festtagskräuter', 'Pflanzen', '1 Stk'), 'Kochen');
  assert.equal(deriveOfferCategory('Philadelphia Kräuter', 'Snacks', '195-g-Pckg.'), 'Kochen');
  assert.equal(deriveOfferCategory('Best Moments Burrata', 'Snacks', '125 g'), 'Kochen');
  assert.equal(deriveOfferCategory('Henglein Kloßteig', 'Snacks', '750 g'), 'Kochen');
  assert.equal(deriveOfferCategory('Hafermast-brust', 'Snacks', '1 kg'), 'Kochen');
  assert.equal(deriveOfferCategory('Wolle Fortissima', 'Wohnen', '1 Stk'), 'Technik, Freizeit & Sonstiges');
});

test('refined catalog disambiguation: fries vs appliances, plant cooking creams vs plants, flours, veggie mixes, baby pouches, protein bars, multipurpose brands and pet food', () => {
  // Contextual kitchen appliances vs food prepared with appliance words
  assert.equal(deriveOfferCategory('MC CAIN Airfryer Frites', 'Tiefkühlkost', '600 g'), 'Kochen');
  assert.equal(inferInventoryCategory('MC CAIN Airfryer Frites').category, 'Tiefkühl');
  assert.equal(resolveIngredientIconKey('MC CAIN Airfryer Frites'), 'frozen');
  assert.equal(resolveProductPhotoUrl('MC CAIN Airfryer Frites'), '/product-photos/frozen_box.jpg');

  assert.equal(deriveOfferCategory('Philips Airfryer XL 2000 W', 'Küche', '1 Stk.'), 'Küche & Wohnen');
  assert.equal(resolveIngredientIconKey('Philips Airfryer XL 2000 W'), 'kitchenware');
  assert.equal(resolveProductPhotoUrl('Philips Airfryer XL 2000 W'), '/product-photos/frying_pan.jpg');

  assert.equal(deriveOfferCategory('Mikrowellen-Popcorn Salzig', 'Snacks', '3 x 100 g'), 'Snacks & Getränke');
  assert.equal(deriveOfferCategory('SodaStream Sirup Pepsi Max', 'Getränke', '440 ml'), 'Snacks & Getränke');
  assert.equal(deriveOfferCategory('SodaStream CO2-Zylinder', 'Küche & Haushalt', '1 Stk.'), 'Küche & Wohnen');

  // Cooking plant creams/fats vs ornamental plants
  assert.equal(deriveOfferCategory('Bellasan Pflanzen Creme', 'Kühlung', '500 ml'), 'Kochen');
  assert.equal(resolveIngredientIconKey('Bellasan Pflanzen Creme'), 'oil');
  assert.equal(resolveProductPhotoUrl('Bellasan Pflanzen Creme'), '/product-photos/olive_oil_bottle.jpg');

  assert.equal(deriveOfferCategory('Rama Cremefine zum Kochen', 'Milchprodukte', '250 ml'), 'Kochen');
  assert.equal(inferInventoryCategory('Rama Cremefine zum Kochen').category, 'Kühlung (Milch/Fleisch/Tofu)');
  assert.equal(resolveProductPhotoUrl('Rama Cremefine zum Kochen'), '/product-photos/yogurt_cup.jpg');

  assert.equal(deriveOfferCategory('Palmin Kokosfett', '', '250 g'), 'Kochen');
  assert.equal(resolveProductPhotoUrl('Palmin Kokosfett'), '/product-photos/butter_block.jpg');

  assert.equal(deriveOfferCategory('Gardenline Pflanze', 'Garten', '1 Topf'), 'Technik, Freizeit & Sonstiges');
  assert.equal(resolveIngredientIconKey('Gardenline Pflanze'), 'garden');

  // Flours, potato starch, sauces, and vegetable mixes
  assert.equal(deriveOfferCategory('KÜCHENMEISTER Kartoffelmehl', 'Backzutaten', '250 g'), 'Kochen');
  assert.equal(inferInventoryCategory('KÜCHENMEISTER Kartoffelmehl').category, 'Trocken & Konserven');
  assert.equal(resolveIngredientIconKey('KÜCHENMEISTER Kartoffelmehl'), 'flour');
  assert.equal(resolveProductPhotoUrl('KÜCHENMEISTER Kartoffelmehl'), '/product-photos/flour_bag.jpg');

  assert.equal(deriveOfferCategory('Hornmehl Naturdünger', 'Garten', '2,5 kg'), 'Technik, Freizeit & Sonstiges');
  assert.equal(resolveIngredientIconKey('Hornmehl Naturdünger'), 'garden');

  assert.equal(deriveOfferCategory('K-GOLD EDITION Röschen-Trio', '', '600 g'), 'Kochen');
  assert.equal(
    repairOfferCategory({
      product: 'K-GOLD EDITION Röschen-Trio',
      offerCategory: 'Technik, Freizeit & Sonstiges',
      unit: '600 g',
      note: 'Blumenkohl, Broccoli und Romanesco',
    }),
    'Kochen'
  );

  // Baby snacks vs baby skincare and nutrition bars
  assert.equal(deriveOfferCategory('erdbär Freche Freunde Bio Quetschie', 'Drogerie', '100 g'), 'Snacks & Getränke');
  assert.equal(deriveOfferCategory('HiPP Babysanft Pflegecreme', 'Drogerie', '75 ml'), 'Drogerie & Pflege');
  assert.equal(deriveOfferCategory('Maxi Nutrition Protein Waffle Bar', 'Nahrungsergänzung', '45 g'), 'Snacks & Getränke');
  assert.equal(inferInventoryCategory('Maxi Nutrition Protein Waffle Bar').category, 'Snacks & Süßes');
  assert.equal(
    evaluateOfferExclusion(
      { product: 'erdbär Freche Freunde Bio Quetschie', unit: '100 g', offerCategory: 'Snacks & Getränke' },
      { excludedGroups: ['baby'], excludedKeywords: [] }
    ).excluded,
    true
  );

  // Multipurpose brands (Frosch / Palmolive) and pet treats
  assert.equal(deriveOfferCategory('FROSCH Reiniger Zitrone', 'Drogerie', '750 ml'), 'Haushalt & Reinigung');
  assert.equal(resolveIngredientIconKey('FROSCH Reiniger Zitrone'), 'household');
  assert.equal(resolveProductPhotoUrl('FROSCH Reiniger Zitrone'), '/product-photos/detergent_bottle.jpg');

  assert.equal(deriveOfferCategory('Frosch Creme-Seife Aloe Vera', 'Drogerie', '300 ml'), 'Drogerie & Pflege');
  assert.equal(resolveIngredientIconKey('Frosch Creme-Seife Aloe Vera'), 'drugstore');
  assert.equal(resolveProductPhotoUrl('Frosch Creme-Seife Aloe Vera'), '/product-photos/shower_gel_bottle.jpg');

  assert.equal(deriveOfferCategory('PALMOLIVE Geschirrspülmittel', 'Drogerie', '500 ml'), 'Haushalt & Reinigung');
  assert.equal(deriveOfferCategory('Palmolive Duschcreme', 'Drogerie', '250 ml'), 'Drogerie & Pflege');

  for (const pet of [
    "MILA'S WORLD Herzhafte Häppchen",
    "Max's World Gourmet Festtags",
    'Winston Katzen-Leckerlis mit Hähnchen',
  ]) {
    assert.equal(deriveOfferCategory(pet, 'Snacks'), 'Technik, Freizeit & Sonstiges', pet);
    assert.equal(inferInventoryCategory(pet).category, 'Küche & Non-Food', pet);
    assert.equal(resolveIngredientIconKey(pet), 'pet', pet);
    assert.equal(resolveAccurateProductPhotoUrl(pet), null, pet);
  }
  assert.equal(deriveOfferCategory('CLARKYS Knabbermix', 'Snacks', '250 g'), 'Snacks & Getränke');
});

test('strict single-category isolation stops flavored dairy, baking staples, and ambiguous terms from bleeding across categories', () => {
  // Flavored yogurt / dairy variants stay strictly in Kochen & Kühlung (no split between plain and Schoko-Balls)
  for (const variant of [
    'MÜLLER Joghurt mit der Ecke',
    'Müller Joghurt mit der Ecke versch. Sorten',
    'MÜLLER Joghurt mit der Ecke Schoko-Balls',
    'MÜLLER Joghurt mit der Ecke Knusper-Keks',
    'Ehrmann Almighurt Schoko-Crisp',
  ]) {
    assert.equal(deriveOfferCategory(variant, 'Snacks', '150 g'), 'Kochen', variant);
    assert.equal(inferInventoryCategory(variant).category, 'Kühlung (Milch/Fleisch/Tofu)', variant);
  }

  // Genuine confectionery, ice cream & desserts still land in Snacks & Getränke / Tiefkühl
  assert.equal(deriveOfferCategory('Ritter Sport Joghurt', 'Schokolade', '100 g'), 'Snacks & Getränke');
  assert.equal(inferInventoryCategory('Ritter Sport Joghurt').category, 'Snacks & Süßes');
  assert.equal(deriveOfferCategory('Ehrmann Grand Dessert Schoko', 'Desserts', '190 g'), 'Snacks & Getränke');
  assert.equal(deriveOfferCategory('Mövenpick Joghurteis', 'Eis', '850 ml'), 'Snacks & Getränke');
  assert.equal(inferInventoryCategory('Mövenpick Joghurteis').category, 'Tiefkühl');
  assert.equal(deriveOfferCategory('Leibniz Butterkeks', 'Kekse', '200 g'), 'Snacks & Getränke');

  // Baking ingredients & ambiguous flour/bakery words stay in Kochen / Trocken & Konserven
  for (const bakingItem of [
    'Dr. Oetker Kuvertüre Zartbitter',
    'Backkakao schwach entölt',
    'Rumaroma Backaroma',
    'Helles Weizenmehl Type 405',
    'Helles Bauernbrot',
  ]) {
    assert.equal(deriveOfferCategory(bakingItem, '', '250 g'), 'Kochen', bakingItem);
  }
  assert.equal(inferInventoryCategory('Dr. Oetker Kuvertüre Zartbitter').category, 'Trocken & Konserven');
  assert.equal(deriveOfferCategory('Augustiner Helles Bier', 'Getränke', '20×0,5 l'), 'Snacks & Getränke');
  assert.equal(deriveOfferCategory('Regina Küchenrolle', 'Haushalt', '4 Rollen'), 'Haushalt & Reinigung');
});

test('normalizeCanonicalOfferName and deduplicateOffersCheapestAcrossStores keep only the single cheapest offer per product across shops', () => {
  assert.equal(
    normalizeCanonicalOfferName('MÜLLER Joghurt mit der Ecke, 150-g-Becher, versch. Sorten'),
    'müller joghurt mit der ecke'
  );
  assert.equal(
    normalizeCanonicalOfferName('Mueller Joghurt mit der Ecke Aktion'),
    'müller joghurt mit der ecke'
  );

  const deduped = deduplicateOffersCheapestAcrossStores(
    [
      {
        id: 'o-edeka',
        store: 'Edeka',
        product: 'MÜLLER Joghurt mit der Ecke, versch. Sorten',
        price: 0.69,
        unit: '150-g-Becher',
        basePrice: '4,60 €/kg',
        validUntil: '2026-12-19',
        offerCategory: 'Snacks & Getränke',
        weekKey: '2026-W51',
        iconKey: 'yogurt',
      },
      {
        id: 'o-aldi',
        store: 'Aldi Süd',
        product: 'Mueller Joghurt mit der Ecke',
        price: 0.49,
        unit: '113-150 g',
        basePrice: '',
        validUntil: '2026-12-19',
        offerCategory: 'Kochen',
        weekKey: '2026-W51',
        iconKey: 'yogurt',
      },
      {
        id: 'o-lidl',
        store: 'Lidl',
        product: 'Müller Joghurt mit der Ecke Aktion',
        price: 0.39,
        unit: '150 g',
        basePrice: '2,60 €/kg',
        validUntil: '2026-12-19',
        offerCategory: 'Kochen',
        weekKey: '2026-W51',
        iconKey: 'yogurt',
      },
      // Distinct pack tiers (single bottle vs 6-pack crate) stay separate!
      {
        id: 'o-cola-single',
        store: 'Rewe',
        product: 'Coca-Cola Zero',
        price: 1.19,
        unit: '1,25 l',
        basePrice: '0,95 €/l',
        validUntil: '2026-12-19',
        offerCategory: 'Snacks & Getränke',
        weekKey: '2026-W51',
        iconKey: 'drink',
      },
      {
        id: 'o-cola-crate',
        store: 'Aldi Süd',
        product: 'Coca-Cola Zero',
        price: 4.49,
        unit: '6×1,25 l',
        basePrice: '0,60 €/l',
        validUntil: '2026-12-19',
        offerCategory: 'Snacks & Getränke',
        weekKey: '2026-W51',
        iconKey: 'drink',
      },
    ],
    ['Rewe']
  );

  const joghurtOffers = deduped.filter((o) => o.product.toLowerCase().includes('joghurt'));
  assert.equal(joghurtOffers.length, 1);
  assert.equal(joghurtOffers[0].store, 'Lidl');
  assert.equal(joghurtOffers[0].price, 0.39);
  assert.equal(joghurtOffers[0].offerCategory, 'Kochen');

  const colaOffers = deduped.filter((o) => o.product.toLowerCase().includes('coca-cola'));
  assert.equal(colaOffers.length, 2);
});

test('condiments and open dry noodle boxes are never classified as critical/urgent food and heal short open expiries', () => {
  const todayIso = REFERENCE_TODAY_ISO;

  // 1. German compound condiments stay shelf-stable even when stored in fridge or opened
  const teriyaki: InventoryItem = {
    id: 'cond-teriyaki',
    name: 'Teriyakisauce',
    category: 'Asia / Spezial',
    storageLocation: 'Kühlschrank',
    quantity: 1,
    amount: '250 ml',
    status: 'Kritisch (1-2 Tage)',
    expiresAt: '2026-01-01',
    shelfLifeDays: 180,
    iconKey: 'sauce',
    photoVerified: false,
    addedAt: todayIso,
  };
  const chiliOil: InventoryItem = {
    id: 'cond-chilioil',
    name: 'Chiliöl',
    category: 'Trocken & Konserven',
    storageLocation: 'Vorratsschrank',
    quantity: 1,
    amount: '150 ml',
    status: 'Bald (diese Woche)',
    expiresAt: '2026-01-02',
    shelfLifeDays: 180,
    iconKey: 'oil',
    photoVerified: false,
    addedAt: todayIso,
  };
  const herbVinegar: InventoryItem = {
    id: 'cond-vinegar',
    name: 'Kräuteressig',
    category: 'Trocken & Konserven',
    storageLocation: 'Vorratsschrank',
    quantity: 1,
    amount: '500 ml (½ voll)',
    status: 'Kritisch (1-2 Tage)',
    expiresAt: '2026-01-01',
    shelfLifeDays: 365,
    iconKey: 'oil',
    photoVerified: false,
    addedAt: todayIso,
  };
  const sauceThickener: InventoryItem = {
    id: 'cond-binder',
    name: 'Soßenbinder dunkel',
    category: 'Trocken & Konserven',
    storageLocation: 'Gewürzregal',
    quantity: 1,
    amount: '250 g (offen)',
    status: 'Kritisch (1-2 Tage)',
    expiresAt: '2026-01-01',
    shelfLifeDays: 365,
    iconKey: 'flour',
    photoVerified: false,
    addedAt: todayIso,
  };

  for (const cond of [teriyaki, chiliOil, herbVinegar, sauceThickener]) {
    assert.equal(isSmallDoseCondiment(cond), true, `${cond.name} should be small-dose condiment`);
    assert.equal(isShelfStableNonCriticalItem(cond), true, `${cond.name} should be non-critical`);
    assert.equal(getEffectiveUrgencyStatus(cond), 'Vorrat (haltbar)');
    assert.equal(isItemCriticalFood(cond), false);
    assert.equal(isItemUrgentOrCriticalFood(cond), false);
    assert.ok(
      suggestShelfLifeAfterOpen(cond.name, cond.category, undefined, cond.storageLocation) >= 60,
      `${cond.name} open shelf life should be >= 60 days`
    );
  }

  // Opening a condiment does not create a short critical status
  const openedTeriyaki = openPackAndDeduct(teriyaki, todayIso, { initialFillPercent: 75 });
  assert.ok(openedTeriyaki);
  assert.equal(openedTeriyaki.status, 'Vorrat (haltbar)');
  assert.equal(isItemCriticalFood(openedTeriyaki), false);
  assert.ok((openedTeriyaki.stock?.shelfLifeAfterOpenDays ?? 0) >= 90);

  // 2. Open dry noodle boxes / dry pasta stay non-critical even if accidentally placed in fridge/fresh
  const noodleBox: InventoryItem = {
    id: 'dry-noodle-box',
    name: 'Asia-Nudelbox',
    category: 'Frisch & Gemüse',
    storageLocation: 'Vorratsschrank',
    quantity: 1,
    amount: '250 g (½ voll)',
    status: 'Kritisch (1-2 Tage)',
    expiresAt: '2026-01-01',
    shelfLifeDays: 4,
    iconKey: 'pasta',
    photoVerified: false,
    stock: {
      packSize: 250,
      packUnit: 'g',
      sealedCount: 0,
      openUnits: [
        {
          id: 'open-nb-1',
          fillPercent: 50,
          remainingAmount: 125,
          unit: 'g',
          openedAt: '2026-01-01',
          expiresAt: '2026-01-03',
        },
      ],
      shelfLifeAfterOpenDays: 4,
    },
    addedAt: todayIso,
  };
  const spaghetti: InventoryItem = {
    id: 'dry-spaghetti',
    name: 'Vollkornspaghetti',
    category: 'Trocken & Konserven',
    storageLocation: 'Vorratsschrank',
    quantity: 1,
    amount: '500 g (¾ voll)',
    status: 'Bald (diese Woche)',
    expiresAt: '2026-01-05',
    shelfLifeDays: 270,
    iconKey: 'pasta',
    photoVerified: false,
    addedAt: todayIso,
  };
  const eggNoodles: InventoryItem = {
    id: 'dry-eiernudeln',
    name: 'Eiernudeln',
    category: 'Trocken & Konserven',
    storageLocation: 'Vorratsschrank',
    quantity: 1,
    amount: '500 g',
    status: 'Vorrat (haltbar)',
    expiresAt: '2026-12-31',
    shelfLifeDays: 270,
    iconKey: 'pasta',
    photoVerified: false,
    addedAt: todayIso,
  };

  for (const dryItem of [noodleBox, spaghetti, eggNoodles]) {
    assert.equal(isDryShelfStableFoodItem(dryItem), true, `${dryItem.name} should be dry shelf-stable`);
    assert.equal(isShelfStableNonCriticalItem(dryItem), true, `${dryItem.name} should be non-critical`);
    assert.equal(getEffectiveUrgencyStatus(dryItem), 'Vorrat (haltbar)');
    assert.equal(isItemCriticalFood(dryItem), false);
    assert.equal(isItemUrgentOrCriticalFood(dryItem), false);
  }

  // Repair & sync heal poisoned short open expiries and stale Kritisch status
  const repairedBox = repairInventoryItem(noodleBox);
  assert.equal(repairedBox.status, 'Vorrat (haltbar)');
  assert.ok((repairedBox.stock?.shelfLifeAfterOpenDays ?? 0) >= 90);
  assert.ok((repairedBox.stock?.openUnits[0]?.expiresAt ?? '') > '2026-02-01');

  const syncedBox = syncItemWithStock(noodleBox, noodleBox.stock!, todayIso);
  assert.equal(syncedBox.status, 'Vorrat (haltbar)');
  assert.ok((syncedBox.stock?.shelfLifeAfterOpenDays ?? 0) >= 90);

  // 3. Truly perishable fresh items stay critical/perishable
  const freshTortellini: InventoryItem = {
    id: 'fresh-tortellini',
    name: 'Frische Tortellini',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    storageLocation: 'Kühlschrank',
    quantity: 1,
    amount: '250 g (½ voll)',
    status: 'Kritisch (1-2 Tage)',
    expiresAt: todayIso,
    shelfLifeDays: 7,
    iconKey: 'pasta',
    photoVerified: false,
    addedAt: todayIso,
  };
  const passata: InventoryItem = {
    id: 'wet-passata',
    name: 'Passata',
    category: 'Trocken & Konserven',
    storageLocation: 'Kühlschrank',
    quantity: 1,
    amount: '500 ml (½ voll)',
    status: 'Kritisch (1-2 Tage)',
    expiresAt: todayIso,
    shelfLifeDays: 5,
    iconKey: 'tomato_can',
    photoVerified: false,
    addedAt: todayIso,
  };
  const herbButter: InventoryItem = {
    id: 'fresh-herb-butter',
    name: 'Kräuterbutter',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    storageLocation: 'Kühlschrank',
    quantity: 1,
    amount: '125 g',
    status: 'Kritisch (1-2 Tage)',
    expiresAt: todayIso,
    shelfLifeDays: 14,
    iconKey: 'butter',
    photoVerified: false,
    addedAt: todayIso,
  };

  for (const freshItem of [freshTortellini, passata, herbButter]) {
    assert.equal(isShelfStableNonCriticalItem(freshItem), false, `${freshItem.name} must stay perishable`);
    assert.equal(isItemCriticalFood(freshItem), true, `${freshItem.name} must stay critical`);
  }

  // Expiry alert summary excludes condiments & dry open noodle boxes while alerting on perishables
  const alertSummary = buildExpiryAlertSummary(
    [teriyaki, chiliOil, repairedBox, freshTortellini],
    [],
    [],
    todayIso
  );
  assert.deepEqual(alertSummary.criticalNames, ['Frische Tortellini']);
});

test('cleanOfferDisplayName collapses duplicated brand and product tokens case-insensitively', () => {
  assert.equal(cleanOfferDisplayName('Golden Toast Toast'), 'Golden Toast');
  assert.equal(cleanOfferDisplayName('Nur Nur Natur Bio-Karotten'), 'Nur Natur Bio-Karotten');
  assert.equal(cleanOfferDisplayName('Alnatura alnatura Haferflocken'), 'Alnatura Haferflocken');
  assert.equal(cleanOfferDisplayName('Edeka Gut & Günstig Gut & Günstig Speisequark'), 'Edeka Gut & Günstig Speisequark');
  assert.equal(cleanOfferDisplayName('Speisekartoffeln Drillinge'), 'Speisekartoffeln Drillinge');
});

test('dry mixes like Pfanni Kartoffelpüree, Fix packets, preserves, spice rack, and open freezer packs are never marked urgent', () => {
  const todayIso = '2026-12-14';
  const kartoffelPueree: InventoryItem = {
    id: 'pueree-1',
    name: 'Pfanni Kartoffelpüree Das Komplette',
    category: 'Frisch & Gemüse',
    storageLocation: 'Vorratsschrank',
    quantity: 1,
    amount: '3x3 Portionen (offen)',
    status: 'Bald (diese Woche)',
    expiresAt: '2027-06-01',
    shelfLifeDays: 365,
    iconKey: 'potato',
    photoVerified: false,
    stock: {
      packSize: 285,
      packUnit: 'g',
      sealedCount: 0,
      openUnits: [{ id: 'o-1', fillPercent: 66, openedAt: todayIso }],
      shelfLifeAfterOpenDays: 5,
    },
    addedAt: todayIso,
  };
  const maggiFix: InventoryItem = {
    id: 'fix-1',
    name: 'Maggi Fix für Bratensoße',
    category: 'Trocken & Konserven',
    storageLocation: 'Vorratsschrank',
    quantity: 1,
    amount: '30 g (offen)',
    status: 'Kritisch (1-2 Tage)',
    expiresAt: '2027-01-01',
    shelfLifeDays: 365,
    iconKey: 'spice',
    photoVerified: false,
    addedAt: todayIso,
  };
  const essiggurken: InventoryItem = {
    id: 'gurken-1',
    name: 'Spreewälder Gewürzgurken Glas',
    category: 'Trocken & Konserven',
    storageLocation: 'Vorratsschrank',
    quantity: 1,
    amount: '360 g',
    status: 'Vorrat (haltbar)',
    expiresAt: '2027-10-01',
    shelfLifeDays: 365,
    iconKey: 'jar',
    photoVerified: false,
    stock: {
      packSize: 360,
      packUnit: 'g',
      sealedCount: 0,
      openUnits: [{ id: 'o-g1', fillPercent: 75, openedAt: todayIso, expiresAt: '2027-03-01' }],
    },
    addedAt: todayIso,
  };
  const openFrozenPeas: InventoryItem = {
    id: 'tk-erbsen',
    name: 'TK-Erbsen jung',
    category: 'Tiefkühl',
    storageLocation: 'Gefrierfach',
    quantity: 1,
    amount: '450 g (½ voll)',
    status: 'Vorrat (haltbar)',
    expiresAt: '2027-05-01',
    shelfLifeDays: 180,
    iconKey: 'frozen',
    photoVerified: false,
    stock: {
      packSize: 450,
      packUnit: 'g',
      sealedCount: 0,
      openUnits: [{ id: 'o-tk1', fillPercent: 50, openedAt: todayIso, expiresAt: '2027-02-15' }],
      shelfLifeAfterOpenDays: 60,
    },
    addedAt: todayIso,
  };
  const openBacon: InventoryItem = {
    id: 'bacon-1',
    name: 'Müller Bacon',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    storageLocation: 'Kühlschrank',
    quantity: 1,
    amount: '125 g (offen)',
    status: 'Bald (diese Woche)',
    expiresAt: '2026-12-18',
    shelfLifeDays: 7,
    iconKey: 'meat',
    photoVerified: false,
    addedAt: todayIso,
  };

  for (const item of [kartoffelPueree, maggiFix, essiggurken, openFrozenPeas]) {
    assert.equal(
      isItemUrgentOrCriticalFood(item, { refIso: todayIso }),
      false,
      `${item.name} must not trigger urgent alert`
    );
  }
  assert.equal(isItemUrgentOrCriticalFood(openBacon, { refIso: todayIso }), true);
});
