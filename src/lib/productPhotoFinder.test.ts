import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoAssociatePhotoForProduct,
  enrichInventoryPhotosClient,
  searchClientPhotoCandidates,
} from './productPhotoFinder';
import type { InventoryItem } from './types';

test('searchClientPhotoCandidates respects localOnlyStrict and returns matching studio photos offline', async () => {
  let fetchCalled = false;
  const mockFetch = (async () => {
    fetchCalled = true;
    return new Response('{}', { status: 200 });
  }) as unknown as typeof fetch;

  const cands = await searchClientPhotoCandidates('Bio Jasminreis 1 kg', {
    localOnlyStrict: true,
    fetchImpl: mockFetch,
  });

  assert.equal(fetchCalled, false, 'Should not perform external fetch in localOnlyStrict mode');
  assert.ok(cands.length >= 1);
  assert.equal(cands[0].imageUrl, '/product-photos/rice_bag.jpg');
});

test('autoAssociatePhotoForProduct fetches OpenFoodFacts DE photo when allowed and skips brand conflicts', async () => {
  const mockFetch = (async (input: string | URL) => {
    const url = String(input);
    if (url.includes('de.openfoodfacts.org/cgi/search.pl')) {
      return new Response(
        JSON.stringify({
          products: [
            {
              code: '4008400404127',
              product_name_de: 'Nutella Nuss-Nougat-Creme',
              brands: 'Ferrero',
              packaging: 'Glas',
              quantity: '450 g',
              image_front_small_url: 'https://images.openfoodfacts.org/images/products/nutella.jpg',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('{}', { status: 404 });
  }) as unknown as typeof fetch;

  const found = await autoAssociatePhotoForProduct('Nutella Nuss-Nougat-Creme', {
    localOnlyStrict: false,
    fetchImpl: mockFetch,
  });

  assert.equal(found.imageUrl, 'https://images.openfoodfacts.org/images/products/nutella.jpg');
  assert.equal(found.photoVerified, true);
  assert.equal(found.ean, '4008400404127');
});

test('enrichInventoryPhotosClient falls back to studio photos when external enrichment is excluded', async () => {
  const items: InventoryItem[] = [
    {
      id: 'inv-1',
      name: 'Frische Erdbeeren',
      quantity: 1,
      amount: '500 g',
      category: 'Frisch & Gemüse',
      status: 'Kritisch (1-2 Tage)',
      shelfLifeDays: 3,
      expiresAt: '2026-12-13',
      iconKey: 'fruit',
      photoVerified: true,
      addedAt: '2026-12-11',
    },
  ];

  const res = await enrichInventoryPhotosClient(items, {
    excludeExternalImageEnrichment: true,
  });

  assert.equal(res.studioAssignedCount, 1);
  assert.equal(res.updatedItems[0].customImageDataUrl, '/product-photos/fruit_fresh.jpg');
});
