import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectOfferAppRequirement,
  formatOfferAppTagLabel,
  resolveOfferAppRequirement,
} from './offerAppRequirement';
import { groupOffersAcrossMarkets } from './offerGrouping';

test('detectOfferAppRequirement recognizes known German store loyalty programs', () => {
  assert.deepEqual(
    detectOfferAppRequirement({ store: 'Lidl', saleLabel: 'Nur mit Lidl Plus' }),
    { requiresApp: true, appProgram: 'Lidl Plus' }
  );
  assert.deepEqual(
    detectOfferAppRequirement({ store: 'Kaufland', note: 'Preis mit Kaufland Card Xtra' }),
    { requiresApp: true, appProgram: 'Kaufland Card' }
  );
  assert.deepEqual(
    detectOfferAppRequirement({ store: 'Rewe', conditions: 'Mit REWE Bonus sichern' }),
    { requiresApp: true, appProgram: 'REWE App' }
  );
  assert.deepEqual(
    detectOfferAppRequirement({ store: 'Penny', note: 'PENNY-App Coupon aktivieren' }),
    { requiresApp: true, appProgram: 'Penny App' }
  );
  assert.deepEqual(
    detectOfferAppRequirement({ store: 'Edeka', note: 'Günstiger mit Genuss+' }),
    { requiresApp: true, appProgram: 'Edeka App' }
  );
  assert.deepEqual(
    detectOfferAppRequirement({ store: 'Netto Marken-Discount', description: 'Exklusiv in der Netto-App' }),
    { requiresApp: true, appProgram: 'Netto App' }
  );
  assert.deepEqual(
    detectOfferAppRequirement({ store: 'Rossmann', note: 'Rossmann-App Coupon' }),
    { requiresApp: true, appProgram: 'Rossmann App' }
  );
  assert.deepEqual(
    detectOfferAppRequirement({ store: 'dm', note: 'dm-App Vorteil' }),
    { requiresApp: true, appProgram: 'dm App' }
  );
  assert.deepEqual(
    detectOfferAppRequirement({ store: 'Rewe', note: 'Mit Payback Coupon 10-fach' }),
    { requiresApp: true, appProgram: 'Payback' }
  );
});

test('detectOfferAppRequirement extracts optional dual-price (nonAppPrice)', () => {
  assert.deepEqual(
    detectOfferAppRequirement({
      store: 'Lidl',
      product: 'Brokkoli 500 g',
      note: 'Nur mit Lidl Plus · ohne App 1,49 €',
    }),
    { requiresApp: true, appProgram: 'Lidl Plus', nonAppPrice: 1.49 }
  );
  assert.deepEqual(
    detectOfferAppRequirement({
      store: 'Kaufland',
      conditions: 'App-Preis, ohne Kaufland Card 2,99 EUR',
    }),
    { requiresApp: true, appProgram: 'Kaufland Card', nonAppPrice: 2.99 }
  );
});

test('detectOfferAppRequirement infers store app label for generic app-only text', () => {
  assert.deepEqual(
    detectOfferAppRequirement({ store: 'Lidl', saleLabel: 'App-Preis' }),
    { requiresApp: true, appProgram: 'Lidl Plus' }
  );
  assert.deepEqual(
    detectOfferAppRequirement({ store: 'Markt X', note: 'Nur in der App' }),
    { requiresApp: true, appProgram: 'App-Preis' }
  );
});

test('detectOfferAppRequirement avoids false positives on normal products and generic noise', () => {
  assert.equal(detectOfferAppRequirement({ store: 'Rewe', product: 'Appenzeller Classic 200 g' }), null);
  assert.equal(detectOfferAppRequirement({ store: 'Aldi Süd', product: 'Apple iTunes Karte' }), null);
  assert.equal(detectOfferAppRequirement({ store: 'Lidl', note: 'Auch ohne App zum gleichen Preis erhältlich' }), null);
  assert.equal(detectOfferAppRequirement({ store: 'Penny', note: 'App jetzt kostenlos herunterladen' }), null);
  assert.equal(detectOfferAppRequirement({ store: 'Edeka', product: 'Passierte Tomaten', saleLabel: '-30%' }), null);
});

test('resolveOfferAppRequirement honors explicit flags and falls back to text', () => {
  const explicit = resolveOfferAppRequirement({
    store: 'Lidl',
    product: 'Haferflocken',
    requiresApp: true,
    appProgram: 'Lidl Plus',
    nonAppPrice: 0.79,
  });
  assert.deepEqual(explicit, { requiresApp: true, appProgram: 'Lidl Plus', nonAppPrice: 0.79 });
  assert.equal(formatOfferAppTagLabel(explicit!), 'Lidl Plus');

  const inferred = resolveOfferAppRequirement({
    store: 'Penny',
    product: 'Butter 250 g',
    note: 'Nur mit Penny-App',
  });
  assert.deepEqual(inferred, { requiresApp: true, appProgram: 'Penny App' });
});

test('groupOffersAcrossMarkets prefers non-app offer when prices and units tie', () => {
  const grouped = groupOffersAcrossMarkets([
    {
      id: 'a1',
      store: 'Lidl',
      product: 'Brokkoli',
      price: 0.99,
      unit: '500 g',
      basePrice: '1,98 €/kg',
      validUntil: '2026-12-30',
      requiresApp: true,
      appProgram: 'Lidl Plus',
      offerCategory: 'Kochen',
      weekKey: '2026-W52',
    },
    {
      id: 'a2',
      store: 'Aldi Süd',
      product: 'Brokkoli',
      price: 0.99,
      unit: '500 g',
      basePrice: '1,98 €/kg',
      validUntil: '2026-12-30',
      offerCategory: 'Kochen',
      weekKey: '2026-W52',
    },
  ]);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0]!.primary.store, 'Aldi Süd');
  assert.equal(grouped[0]!.otherMarkets[0]?.offer.store, 'Lidl');
});
