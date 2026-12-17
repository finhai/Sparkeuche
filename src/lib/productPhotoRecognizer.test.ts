import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStagedProductScanEntry,
  matchProductTextToShoppingCandidate,
  parsePantryQuickListText,
} from './productPhotoRecognizer';
import type { InventoryItem, WeeklyOffer } from './types';

test('matchProductTextToShoppingCandidate maps household product packaging & brands deterministically', () => {
  const zewaHit = matchProductTextToShoppingCandidate('ZEWA Wisch & Weg\nSaugstarke Küchentücher 4x45 Blatt');
  assert.equal(zewaHit.name, 'Küchenrolle');
  assert.equal(zewaHit.category, 'Haushalt & Drogerie');
  assert.equal(zewaHit.confidence, 'high');
  assert.equal(zewaHit.matchedSource, 'lexicon');

  const finishHit = matchProductTextToShoppingCandidate('finish\nPowerball All in 1 Max\nSpülmaschinentabs 65er');
  assert.equal(finishHit.name, 'Spülmaschinentabs');
  assert.equal(finishHit.category, 'Haushalt & Drogerie');
  assert.equal(finishHit.confidence, 'high');
});

test('matchProductTextToShoppingCandidate matches existing inventory and active supermarket offers', () => {
  const inventory: InventoryItem[] = [
    {
      id: 'inv-tahini',
      name: 'Sesampaste Tahini (Glas)',
      quantity: 1,
      amount: '300 g',
      category: 'Trocken & Konserven',
      status: 'Vorrat (haltbar)',
      shelfLifeDays: 120,
      expiresAt: '2027-04-01',
      iconKey: 'jar',
      photoVerified: true,
      addedAt: '2026-12-10',
      store: 'Rewe',
    },
  ];
  const offers: WeeklyOffer[] = [
    {
      id: 'off-oat',
      store: 'dm',
      product: 'Alnatura Mandeldrink Ungesüßt',
      price: 1.45,
      unit: '1 l',
      basePrice: '1,45 €/l',
      validUntil: '2026-12-20',
      offerCategory: 'Kochen',
      weekKey: '2026-W50',
    },
  ];

  const invHit = matchProductTextToShoppingCandidate('Bio Sesampaste Tahini\n100% Sesam', inventory, offers);
  assert.equal(invHit.matchedSource, 'inventory');
  assert.equal(invHit.suggestedStore, 'Rewe');
  assert.equal(invHit.confidence, 'high');

  const offerHit = matchProductTextToShoppingCandidate('Alnatura Mandeldrink\nOhne Zuckerzusatz', [], offers);
  assert.equal(offerHit.matchedSource, 'offer');
  assert.equal(offerHit.suggestedStore, 'dm');
  assert.equal(offerHit.offerPrice, 1.45);
});

test('parsePantryQuickListText parses comma and newline pantry entries with quantities, units, and categories', () => {
  const parsed = parsePantryQuickListText('2x Vollmilch 1L, 500g Spaghetti\n3x Freilandeier\nZewa Küchenrolle');
  assert.equal(parsed.length, 4);

  assert.equal(parsed[0].quantity, 2);
  assert.match(parsed[0].name, /Milch/i);
  assert.equal(parsed[0].amount, '1 l');
  assert.equal(parsed[0].category, 'Kühlung (Milch/Fleisch/Tofu)');

  assert.equal(parsed[1].quantity, 1);
  assert.match(parsed[1].name, /Spaghetti/i);
  assert.equal(parsed[1].amount, '500 g');
  assert.equal(parsed[1].category, 'Trocken & Konserven');

  assert.equal(parsed[2].quantity, 3);
  assert.match(parsed[2].name, /Eier/i);

  assert.equal(parsed[3].name, 'Küchenrolle');
  assert.equal(parsed[3].category, 'Haushalt & Drogerie');

  const entry = buildStagedProductScanEntry(parsed, 'Vorrat Schnellliste', '2026-12-17');
  assert.equal(entry.scanType, 'product');
  assert.equal(entry.items.length, 4);
  assert.equal(entry.sourceLabel, 'Vorrat Schnellliste');
  assert.equal(entry.createdAt, '2026-12-17');
});

