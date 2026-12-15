import test from 'node:test';
import assert from 'node:assert/strict';
import { matchProductTextToShoppingCandidate } from './productPhotoRecognizer';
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
