import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoAssociatePhotoForProduct,
  enrichInventoryPhotosClient,
  enrichOffersPhotosClient,
  fetchWikipediaFoodPhotoCandidates,
  isWikipediaPersonOrNonFood,
  searchClientPhotoCandidates,
} from './productPhotoFinder';
import type { InventoryItem, WeeklyOffer } from './types';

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

test('enrichOffersPhotosClient retries without store-line prefix and filters stock/SVG URLs', async () => {
  const offers: WeeklyOffer[] = [
    {
      id: 'off-1',
      store: 'Penny',
      product: 'Best Moments Spargelspitzen',
      price: 1.99,
      basePrice: '0,99 € / 100 g',
      unit: '200 g',
      offerCategory: 'Kochen',
      validUntil: '2026-12-19',
      weekKey: '2026-W51',
      iconKey: 'spice_jar',
    },
  ];

  const mockFetch = (async (input: string | URL) => {
    const url = String(input);
    if (url.includes('openfoodfacts.org')) {
      const parsed = new URL(url);
      const term = parsed.searchParams.get('search_terms') || '';
      if (term === 'Spargelspitzen') {
        return new Response(
          JSON.stringify({
            products: [
              {
                code: '400000000001',
                product_name_de: 'Spargelspitzen weiß im Glas',
                brands: 'Gourmet',
                packaging: 'Glas',
                quantity: '200 g',
                image_front_small_url: 'https://images.openfoodfacts.org/spargel_real.jpg',
              },
              {
                code: '400000000002',
                product_name_de: 'Spargelspitzen Vektor',
                brands: '',
                packaging: '',
                quantity: '',
                image_front_small_url: 'https://cdn.shutterstock.com/spargel_clipart.svg',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ products: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response('{}', { status: 404 });
  }) as unknown as typeof fetch;

  const res = await enrichOffersPhotosClient(offers, {
    localOnlyStrict: false,
    fetchImpl: mockFetch,
  });

  assert.equal(res.realUpdatedCount, 1);
  assert.equal(res.updatedOffers[0].imageUrl, 'https://images.openfoodfacts.org/spargel_real.jpg');
});

test('autoAssociatePhotoForProduct resolves Dr. Oetker Gelatine fix via generic Gelatine fallback without brand deadlock', async () => {
  const mockFetch = (async (input: string | URL) => {
    const url = String(input);
    if (url.includes('openfoodfacts.org/cgi/search.pl')) {
      const parsed = new URL(url);
      const term = parsed.searchParams.get('search_terms') || '';
      if (term.toLowerCase() === 'gelatine') {
        return new Response(
          JSON.stringify({
            products: [
              {
                code: '400000000123',
                product_name_de: 'Gelatine gemahlen',
                brands: 'Ruf',
                packaging: 'Beutel',
                quantity: '30 g',
                image_front_small_url: 'https://images.openfoodfacts.org/gelatine_ruf.jpg',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ products: [] }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  }) as unknown as typeof fetch;

  const found = await autoAssociatePhotoForProduct('Dr. Oetker Gelatine fix', {
    localOnlyStrict: false,
    fetchImpl: mockFetch,
  });

  assert.equal(found.imageUrl, 'https://images.openfoodfacts.org/gelatine_ruf.jpg');
  assert.equal(found.photoVerified, true);
  assert.equal(found.source, 'openfoodfacts');
});

test('autoAssociatePhotoForProduct resolves Gut & Günstig Kokosnuss-Milch fettreduziert [Karton] with Edeka family and carton/can toleration', async () => {
  const mockFetch = (async (input: string | URL) => {
    const url = String(input);
    if (url.includes('de.openfoodfacts.org/cgi/search.pl')) {
      const parsed = new URL(url);
      const term = (parsed.searchParams.get('search_terms') || '').toLowerCase();
      if (term.includes('kokosmilch')) {
        return new Response(
          JSON.stringify({
            products: [
              {
                code: '4311501000001',
                product_name_de: 'Kokosnuss-Milch fettreduziert',
                brands: 'EDEKA',
                packaging: 'Dose',
                quantity: '400 ml',
                image_front_small_url: 'https://images.openfoodfacts.org/gg_kokosmilch.jpg',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }
    return new Response(JSON.stringify({ products: [] }), { status: 200 });
  }) as unknown as typeof fetch;

  const found = await autoAssociatePhotoForProduct('Gut & Günstig Kokosnuss\u2013Milch fettreduziert', {
    packaging: 'carton',
    localOnlyStrict: false,
    fetchImpl: mockFetch,
  });

  assert.equal(found.imageUrl, 'https://images.openfoodfacts.org/gg_kokosmilch.jpg');
  assert.equal(found.photoVerified, true);
});

test('autoAssociatePhotoForProduct and searchClientPhotoCandidates reject Müller-Licht LED bulbs for food items', async () => {
  const mockFetch = (async (input: string | URL) => {
    const url = String(input);
    if (url.includes('openfoodfacts.org/cgi/search.pl')) {
      return new Response(
        JSON.stringify({
          products: [
            {
              code: '4018412345678',
              product_name_de: 'Müller-Licht LED Birne E27 806 Lumen',
              brands: 'Müller-Licht',
              packaging: 'Karton',
              quantity: '1 Stk.',
              image_front_small_url: 'https://products.dm-static.com/images/mueller-licht-led-e27.jpg',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ products: [] }), { status: 200 });
  }) as unknown as typeof fetch;

  const cands = await searchClientPhotoCandidates('Müller MÖZZARELLI 0,89 € x', {
    localOnlyStrict: false,
    fetchImpl: mockFetch,
  });
  assert.ok(!cands.some((c) => (c.imageUrl || '').includes('dm-static.com') || /m[üu]ller[-\s]?licht/i.test(c.title)));

  const associated = await autoAssociatePhotoForProduct('Müller MÖZZARELLI 0,89 € x', {
    localOnlyStrict: false,
    fetchImpl: mockFetch,
  });
  assert.equal(associated.imageUrl, '/product-photos/cheese_wedge.jpg');
  assert.equal(associated.source, 'studio');
});

test('searchClientPhotoCandidates filters Tuc crackers, La Vie vegan bacon, Rana ravioli, Sodebo salads, and tolerates Herta Schale packaging for Müller Bacon', async () => {
  const mockFetch = (async (input: string | URL) => {
    const url = String(input);
    if (url.includes('openfoodfacts.org/cgi/search.pl')) {
      return new Response(
        JSON.stringify({
          products: [
            {
              code: '3770019110011',
              product_name: 'Bacon Vegetal Fumé',
              brands: 'xx:la-vie',
              categories_tags: ['en:plant-based-foods', 'en:meat-analogues', 'en:vegan-bacon'],
              packaging: 'barquette',
              quantity: '120 g',
              image_front_small_url: 'https://images.openfoodfacts.org/lavie_vegan_bacon.jpg',
            },
            {
              code: '5410041010800',
              product_name: 'Tuc Bacon',
              brands: 'Tuc',
              categories_tags: ['en:snacks', 'en:salty-snacks', 'en:crackers-biscuits'],
              packaging: 'Kunststoff',
              quantity: '100 g',
              image_front_small_url: 'https://images.openfoodfacts.org/tuc_cracker_bacon.jpg',
            },
            {
              code: '8001665702214',
              product_name: 'Rana Bacon, mozzarella & speck',
              brands: 'Rana',
              categories_tags: ['en:meals', 'en:pasta-dishes', 'en:ravioli'],
              packaging: 'Schale',
              quantity: '250 g',
              image_front_small_url: 'https://images.openfoodfacts.org/rana_ravioli_bacon.jpg',
            },
            {
              code: '3242272000011',
              product_name: 'Sodebo salade&cie 320g brooklyn poulet roti',
              brands: 'Sodebo',
              categories_tags: ['en:prepared-salads'],
              packaging: 'Schale',
              quantity: '320 g',
              image_front_small_url: 'https://images.openfoodfacts.org/sodebo_salade.jpg',
            },
            {
              code: '3095757900111',
              product_name: 'Bacon 15T',
              brands: 'Herta',
              categories_tags: ['en:meats', 'en:pork-and-its-products', 'en:bacon'],
              countries_tags: ['en:germany'],
              packaging: 'Schale',
              quantity: '150 g',
              image_front_small_url: 'https://images.openfoodfacts.org/herta_bacon_15t.jpg',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ products: [] }), { status: 200 });
  }) as unknown as typeof fetch;

  const cands = await searchClientPhotoCandidates('Müller Bacon', {
    localOnlyStrict: false,
    fetchImpl: mockFetch,
  });

  const titles = cands.map((c) => `${c.brand || ''} ${c.title}`.toLowerCase());
  assert.ok(!titles.some((t) => t.includes('la vie')), `Should reject vegan substitute: ${titles.join(', ')}`);
  assert.ok(!titles.some((t) => t.includes('tuc')), `Should reject cracker snack: ${titles.join(', ')}`);
  assert.ok(!titles.some((t) => t.includes('rana')), `Should reject pasta ravioli: ${titles.join(', ')}`);
  assert.ok(!titles.some((t) => t.includes('sodebo')), `Should reject prepared salad: ${titles.join(', ')}`);

  const herta = cands.find((c) => (c.brand || '').toLowerCase().includes('herta'));
  assert.ok(herta, 'Should retain Herta cured bacon candidate');
  assert.equal(herta.containerConflict, false);
  assert.ok(!herta.reasons.some((r) => /Verpackung/i.test(r)));
  assert.ok(cands.some((c) => c.source === 'studio' && c.imageUrl === '/product-photos/meat_pack.jpg'));
});

test('isWikipediaPersonOrNonFood and fetchWikipediaFoodPhotoCandidates reject Reginald/Roger Bacon biographies and disambiguation pages', async () => {
  assert.equal(
    isWikipediaPersonOrNonFood(
      'Reginald Bacon',
      'Admiral Sir Reginald Hugh Spencer Bacon (1863–1947) was a British Royal Navy officer.',
      {}
    ),
    true
  );
  assert.equal(
    isWikipediaPersonOrNonFood(
      'Roger Bacon',
      'Roger Bacon (* 1219 oder 1220; † um 1292) war ein englischer Philosoph.',
      {}
    ),
    true
  );
  assert.equal(
    isWikipediaPersonOrNonFood('Bacon (Begriffsklärung)', 'Bacon steht für:', { disambiguation: '' }),
    true
  );
  assert.equal(
    isWikipediaPersonOrNonFood('Frühstücksspeck', 'Frühstücksspeck (engl. Bacon) ist gepökelter und geräucherter Schweinebauch.', {}),
    false
  );

  const mockFetch = (async (input: string | URL) => {
    const url = String(input);
    if (url.includes('wikipedia.org/w/api.php')) {
      return new Response(
        JSON.stringify({
          query: {
            pages: {
              '1': {
                pageid: 1,
                title: 'Reginald Bacon',
                extract: 'Sir Reginald Bacon (1863-1947) was an English naval officer.',
                thumbnail: { source: 'https://upload.wikimedia.org/reginald_bacon.jpg', width: 240, height: 300 },
              },
              '2': {
                pageid: 2,
                title: 'Roger Bacon',
                extract: 'Roger Bacon war ein englischer Philosoph.',
                thumbnail: { source: 'https://upload.wikimedia.org/roger_bacon.jpg', width: 240, height: 300 },
              },
              '3': {
                pageid: 3,
                title: 'Bacon',
                extract: 'Frühstücksspeck (Bacon) ist eine Fleischware aus gepökeltem Schweinebauch.',
                thumbnail: { source: 'https://upload.wikimedia.org/streaky_bacon.jpg', width: 400, height: 300 },
              },
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({}), { status: 404 });
  }) as unknown as typeof fetch;

  const cands = await fetchWikipediaFoodPhotoCandidates('Müller Bacon', 'meat', mockFetch);
  const titles = cands.map((c) => c.title.toLowerCase());
  assert.ok(!titles.some((t) => t.includes('reginald')), 'Must reject Reginald Bacon');
  assert.ok(!titles.some((t) => t.includes('roger')), 'Must reject Roger Bacon');
  assert.ok(titles.some((t) => t === 'bacon'), 'Should retain genuine Bacon food page');
});




