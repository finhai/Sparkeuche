import assert from 'node:assert/strict';
import test from 'node:test';
import { getIsoWeekKeyForDate } from '../lib/domain';
import {
  clearPreviewLookupCaches,
  lookupBarcodePreview,
  lookupPostalCodePreview,
} from './previewHelpers';

test('getIsoWeekKeyForDate computes ISO week keys cleanly across year boundaries', () => {
  assert.equal(getIsoWeekKeyForDate('2026-12-11'), '2026-W50');
  assert.equal(getIsoWeekKeyForDate('2026-12-15'), '2026-W51');
  assert.equal(getIsoWeekKeyForDate('2026-01-01'), '2026-W01');
});

test('lookupPostalCodePreview rejects invalid PLZ formats', async () => {
  clearPreviewLookupCaches();
  await assert.rejects(
    () => lookupPostalCodePreview('1234', async () => new Response('[]')),
    /5-stellige/i
  );
});

test('lookupPostalCodePreview resolves OpenPLZ locality and ignores HTML-blocked REWE response', async () => {
  clearPreviewLookupCaches();
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('openplzapi.org')) {
      return new Response(
        JSON.stringify([
          {
            postalCode: '80331',
            name: 'München',
            federalState: { name: 'Bayern' },
          },
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('rewe.de')) {
      return new Response('<html><body>Blocked</body></html>', {
        status: 403,
        headers: { 'content-type': 'text/html' },
      });
    }
    return new Response('[]', { status: 404 });
  };

  const res = await lookupPostalCodePreview('80331', mockFetch);
  assert.equal(res.postalCode, '80331');
  assert.equal(res.city, 'München');
  assert.equal(res.state, 'Bayern');
  assert.equal(res.aldiRegion, 'Aldi Süd');
  assert.deepEqual(res.reweMarkets, []);
});

test('lookupPostalCodePreview detects Aldi Nord and parses REWE markets when JSON is returned', async () => {
  clearPreviewLookupCaches();
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('openplzapi.org')) {
      return new Response(
        JSON.stringify([
          {
            postalCode: '10115',
            name: 'Berlin',
            federalState: { name: 'Berlin' },
          },
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('rewe.de')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: '840153',
              name: 'REWE Markt',
              street: 'Chausseestraße 10',
              postalCode: '10115',
              city: 'Berlin',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response('[]', { status: 404 });
  };

  const res = await lookupPostalCodePreview('10115', mockFetch);
  assert.equal(res.aldiRegion, 'Aldi Nord');
  assert.equal(res.city, 'Berlin');
  assert.equal(res.reweMarkets.length, 1);
  assert.equal(res.reweMarkets[0]?.marketId, '840153');
});

test('lookupBarcodePreview validates EAN and maps OpenFoodFacts product metadata and proxied image', async () => {
  clearPreviewLookupCaches();
  await assert.rejects(
    () => lookupBarcodePreview('123', async () => new Response('{}')),
    /8 bis 14 Ziffern/i
  );

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('de.openfoodfacts.org')) {
      return new Response(
        JSON.stringify({
          status: 1,
          product: {
            code: '4000417025005',
            product_name_de: 'Alpenmilch',
            brands: 'Ritter Sport',
            quantity: '100 g',
            packaging_tags: ['en:plastic-wrapper'],
            categories_tags_en: ['en:snacks', 'en:chocolates'],
            image_front_url: 'https://images.openfoodfacts.org/images/products/400/041/702/5005/front_de.jpg',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ status: 0 }), { status: 404 });
  };

  const hit = await lookupBarcodePreview('4000417025005', mockFetch);
  assert.equal(hit.found, true);
  assert.equal(hit.source, 'openfoodfacts');
  assert.equal(hit.brand, 'Ritter Sport');
  assert.match(hit.name, /Ritter Sport Alpenmilch/);
  assert.equal(hit.category, 'Snacks & Süßes');
  assert.match(hit.imageUrl, /^\/api\/photo-proxy\?url=/);
});
