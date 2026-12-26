import test from 'node:test';
import assert from 'node:assert/strict';
import { formatGroupedStoreSummary, groupOffersAcrossMarkets } from './offerGrouping';
import type { WeeklyOffer } from './types';

function makeOffer(overrides: Partial<WeeklyOffer>): WeeklyOffer {
  return {
    id: overrides.id ?? 'o-1',
    store: overrides.store ?? 'Lidl',
    product: overrides.product ?? 'Bio Hafermilch',
    price: overrides.price ?? 1.29,
    unit: overrides.unit ?? '1 l',
    basePrice: overrides.basePrice ?? '',
    validUntil: overrides.validUntil ?? '2026-12-31',
    offerCategory: overrides.offerCategory ?? 'Kochen',
    weekKey: overrides.weekKey ?? '2026-W52',
    ...overrides,
  };
}

test('groups identical products across multiple markets and picks cheapest first', () => {
  const offers: WeeklyOffer[] = [
    makeOffer({ id: 'r1', store: 'REWE', product: 'Bio Hafermilch 1 l', price: 1.49 }),
    makeOffer({ id: 'l1', store: 'Lidl', product: 'Bio Hafermilch', price: 0.99, unit: '1 L' }),
    makeOffer({ id: 'a1', store: 'Aldi Süd', product: 'Bio Hafermilch 1l', price: 1.19 }),
  ];

  const grouped = groupOffersAcrossMarkets(offers);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].primary.store, 'Lidl');
  assert.equal(grouped[0].primary.price, 0.99);
  assert.equal(grouped[0].storeCount, 3);
  assert.equal(grouped[0].otherMarkets.length, 2);
  assert.equal(grouped[0].otherMarkets[0].offer.store, 'Aldi Süd');
  assert.equal(grouped[0].otherMarkets[0].priceDiffEur, 0.2);
  assert.equal(grouped[0].otherMarkets[1].offer.store, 'REWE');
  assert.equal(grouped[0].otherMarkets[1].priceDiffEur, 0.5);
  assert.equal(grouped[0].savingsSpreadEur, 0.5);
});

test('tracks tied cheapest stores cleanly and summarizes them together', () => {
  const offers: WeeklyOffer[] = [
    makeOffer({ id: 'l1', store: 'Lidl', product: 'Passierte Tomaten', price: 0.79, unit: '500 g' }),
    makeOffer({ id: 'a1', store: 'Aldi Süd', product: 'Passierte Tomaten', price: 0.79, unit: '500 g' }),
    makeOffer({ id: 'e1', store: 'Edeka', product: 'Passierte Tomaten', price: 0.99, unit: '500 g' }),
  ];

  const grouped = groupOffersAcrossMarkets(offers);
  assert.equal(grouped.length, 1);
  assert.deepEqual(grouped[0].tiedCheapestStores, ['Aldi Süd', 'Lidl']);
  assert.equal(formatGroupedStoreSummary(grouped[0]), 'Aldi Süd & Lidl');
  assert.equal(grouped[0].otherMarkets.length, 2);
  assert.equal(grouped[0].otherMarkets[0].isTiedCheapest, true);
});

test('keeps incompatible pack sizes or distinct categories separate', () => {
  const offers: WeeklyOffer[] = [
    makeOffer({ id: '1', store: 'Lidl', product: 'Kerrygold Butter', price: 1.99, unit: '250 g' }),
    makeOffer({ id: '2', store: 'REWE', product: 'Kerrygold Butter', price: 3.49, unit: '500 g' }),
    makeOffer({ id: '3', store: 'Aldi Süd', product: 'Barilla Spaghetti', price: 0.99, unit: '500 g' }),
  ];

  const grouped = groupOffersAcrossMarkets(offers);
  assert.equal(grouped.length, 3);
});

test('does not merge vague single-word generic labels across different items', () => {
  const offers: WeeklyOffer[] = [
    makeOffer({ id: '1', store: 'Lidl', product: 'Mix', price: 1.99, unit: '250 g', offerCategory: 'Snacks & Getränke' }),
    makeOffer({ id: '2', store: 'REWE', product: 'Nuss Mix', price: 2.99, unit: '250 g', offerCategory: 'Snacks & Getränke' }),
  ];

  const grouped = groupOffersAcrossMarkets(offers);
  assert.equal(grouped.length, 2);
});
