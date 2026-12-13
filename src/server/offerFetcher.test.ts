import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advertiserMatchesStore,
  assertSafePublicHttpUrl,
  classifyUnavailableSource,
  deduplicateStoreOffers,
  extractDirectJsonFeedOffers,
  extractEmbeddedJsonOffersFromHtml,
  extractHtmlOfferCards,
  extractJsonLdOffersFromHtml,
  extractMicrodataOffersFromHtml,
  fetchWeeklyOffersDeterministic,
  kaufdaPublisherMatchesStore,
  MAX_CUSTOM_STORES,
  MAX_STORES_PER_REQUEST,
  splitDescriptionUnitAndBasePrice,
} from './offerFetcher';
import { parseHitAngeboteHtml } from './offers/adapters/hitAdapter';
import { parseKaufdaOfferNode } from './offers/adapters/kaufdaAdapter';
import { normalizeMarktguruOffer } from './offers/adapters/marktguruAdapter';
import { parseReweStationaryPayload, sanitizeReweMarketId } from './offers/adapters/reweAdapter';

test('splitDescriptionUnitAndBasePrice splits Penny unit and basePrice', () => {
  const res1 = splitDescriptionUnitAndBasePrice('je 200 g (1 kg = 13.95)');
  assert.equal(res1.unit, '200 g');
  assert.equal(res1.basePrice, '13,95 €/kg');

  const res2 = splitDescriptionUnitAndBasePrice('je 750-g-Zellulosenetz (1 kg = 2.12)');
  assert.equal(res2.unit, '750-g-Zellulosenetz');
  assert.equal(res2.basePrice, '2,12 €/kg');
});

test('extractJsonLdOffersFromHtml parses OfferCatalog Product and Offer nodes', () => {
  const html = `
    <html><head>
      <script type="application/ld+json">
        {
          "@context": "https://schema.org",
          "@graph": [{
            "@type": "OfferCatalog",
            "name": "Obst & Gemüse",
            "itemListElement": [{
              "@type": "ListItem",
              "position": 1,
              "item": {
                "@type": "Product",
                "name": "NATURGUT Bio-Clementinen",
                "description": "je 750-g-Zellulosenetz (1 kg = 2.12)",
                "image": "https://cdn.penny.de/clementinen.png",
                "offers": {
                  "@type": "Offer",
                  "price": "1.59",
                  "priceCurrency": "EUR",
                  "validFrom": "2026-12-07",
                  "priceValidUntil": "2026-12-12"
                }
              }
            }]
          }]
        }
      </script>
    </head></html>
  `;
  const offers = extractJsonLdOffersFromHtml(html, 'Penny', '2026-W50', 'https://www.penny.de/angebote');
  assert.equal(offers.length, 1);
  assert.equal(offers[0].store, 'Penny');
  assert.equal(offers[0].product, 'NATURGUT Bio-Clementinen');
  assert.equal(offers[0].price, 1.59);
  assert.equal(offers[0].unit, '750-g-Zellulosenetz');
  assert.equal(offers[0].basePrice, '2,12 €/kg');
  assert.equal(offers[0].validFrom, '2026-12-07');
  assert.equal(offers[0].validUntil, '2026-12-12');
  assert.equal(offers[0].offerCategory, 'Kochen');
  assert.equal(offers[0].imageUrl, 'https://cdn.penny.de/clementinen.png');
});

test('extractDirectJsonFeedOffers handles nested JSON feeds and cent priceData', () => {
  const json = JSON.stringify({
    categories: [
      {
        categoryName: 'Obst & Gemüse',
        items: [
          {
            title: 'Bio-Äpfel Braeburn',
            subtitle: '1 kg Beutel',
            priceData: { price: 199, regularPriceCents: 299 },
            imageUrl: '/img/apples.jpg',
          },
          {
            product: 'Basmati Reis',
            unit: '1 kg',
            offerPrice: '2,49 €',
            originalPrice: '3,29 €',
          },
        ],
      },
    ],
  });
  const offers = extractDirectJsonFeedOffers(json, 'Bioladen Süd', '2026-W50', 'https://example.de/feed.json');
  assert.equal(offers.length, 2);
  assert.equal(offers[0].product, 'Bio-Äpfel Braeburn');
  assert.equal(offers[0].price, 1.99);
  assert.equal(offers[0].originalPrice, 2.99);
  assert.equal(offers[0].imageUrl, 'https://example.de/img/apples.jpg');
  assert.equal(offers[1].product, 'Basmati Reis');
  assert.equal(offers[1].price, 2.49);
});

test('extractEmbeddedJsonOffersFromHtml parses __NEXT_DATA__ scripts', () => {
  const html = `
    <html><body>
      <script id="__NEXT_DATA__" type="application/json">
        {"props":{"pageProps":{"offers":[{"title":"Tofu Natur","unit":"400 g","price":1.49}]}}}
      </script>
    </body></html>
  `;
  const offers = extractEmbeddedJsonOffersFromHtml(html, 'Asia Markt', '2026-W50', 'https://example.de/offers');
  assert.equal(offers.length, 1);
  assert.equal(offers[0].product, 'Tofu Natur');
  assert.equal(offers[0].price, 1.49);
  assert.equal(offers[0].unit, '400 g');
});

test('extractMicrodataOffersFromHtml parses Schema.org Microdata product blocks', () => {
  const html = `
    <div itemtype="https://schema.org/Product" itemscope>
      <span itemprop="name">Dinkelbrot Kruste</span>
      <span itemprop="description">je 750 g (1 kg = 3.99)</span>
      <meta itemprop="price" content="2.99" />
      <img itemprop="image" src="/bread.jpg" />
    </div>
  `;
  const offers = extractMicrodataOffersFromHtml(html, 'Hofbäckerei', '2026-W50', 'https://example.de/aktionen');
  assert.equal(offers.length, 1);
  assert.equal(offers[0].product, 'Dinkelbrot Kruste');
  assert.equal(offers[0].price, 2.99);
  assert.equal(offers[0].unit, '750 g');
  assert.equal(offers[0].imageUrl, 'https://example.de/bread.jpg');
});

test('classifyUnavailableSource distinguishes blocked, pdf/js_only, no_offers, and unreachable', () => {
  assert.equal(
    classifyUnavailableSource({ status: 403, contentType: 'text/html', bodyText: 'Forbidden', url: 'https://goasia.net/' }).status,
    'blocked'
  );
  assert.equal(
    classifyUnavailableSource({ status: 200, contentType: 'application/pdf', bodyText: '', url: 'https://shop.de/prospekt.pdf' }).status,
    'js_only'
  );
  assert.equal(
    classifyUnavailableSource({
      status: 200,
      contentType: 'text/html',
      bodyText: '<html><body><div id="root"></div><script src="/app.js"></script></body></html>',
      url: 'https://www.biomarkt.de/angebote',
    }).status,
    'js_only'
  );
  assert.equal(
    classifyUnavailableSource({
      status: 200,
      contentType: 'text/html',
      bodyText: '<html><body><h1>Angebote</h1><p>Apfel 1,99 € und Birne 2,49 € im Laden.</p></body></html>',
      url: 'https://shop.de/angebote',
    }).status,
    'no_offers'
  );
  assert.equal(
    classifyUnavailableSource({ status: 500, contentType: 'text/html', bodyText: 'Error', url: 'https://shop.de/' }).status,
    'unreachable'
  );
});

test('advertiserMatchesStore distinguishes Aldi regions, Netto variants, Edeka foodservice, and searchQuery', () => {
  assert.equal(advertiserMatchesStore('Aldi Süd', 'ALDI SÜD'), true);
  assert.equal(advertiserMatchesStore('Aldi Süd', 'ALDI NORD'), false);
  assert.equal(advertiserMatchesStore('Aldi Nord', 'ALDI NORD'), true);
  assert.equal(advertiserMatchesStore('Netto Marken-Discount', 'Netto Marken-Discount'), true);
  assert.equal(advertiserMatchesStore('Netto Marken-Discount', 'Netto mit dem Scottie'), false);
  assert.equal(advertiserMatchesStore('Netto (Scottie)', 'Netto mit dem Scottie'), true);
  assert.equal(advertiserMatchesStore('Edeka', 'EDEKA Foodservice'), false);
  assert.equal(advertiserMatchesStore('Edeka', 'EDEKA'), true);
  assert.equal(advertiserMatchesStore('dm', 'dm-drogerie markt'), true);
  assert.equal(advertiserMatchesStore('Mein Dorfladen', 'V-Markt', 'v-markt'), true);
});

test('assertSafePublicHttpUrl blocks localhost and private IP literals', async () => {
  await assert.rejects(() => assertSafePublicHttpUrl('http://localhost:3000/test'));
  await assert.rejects(() => assertSafePublicHttpUrl('http://127.0.0.1/test'));
  await assert.rejects(() => assertSafePublicHttpUrl('http://192.168.1.10/test'));
  await assert.rejects(() => assertSafePublicHttpUrl('file:///etc/passwd'));
});

test('fetchWeeklyOffersDeterministic enforces MAX_STORES_PER_REQUEST with limit_reached report', async () => {
  assert.equal(MAX_CUSTOM_STORES, 15);
  assert.equal(MAX_STORES_PER_REQUEST, 25);

  const ac = new AbortController();
  ac.abort();
  const manyStores = Array.from({ length: MAX_STORES_PER_REQUEST + 2 }, (_, i) => `Lokalmarkt ${i + 1}`);
  const result = await fetchWeeklyOffersDeterministic({
    stores: manyStores,
    postalCode: '85635',
    signal: ac.signal,
  });

  const limitReports = (result.report.storeReports ?? []).filter((r) => r.status === 'limit_reached');
  assert.equal(limitReports.length, 2);
  assert.equal(limitReports[0].store, `Lokalmarkt ${MAX_STORES_PER_REQUEST + 1}`);
});

test('extractHtmlOfferCards parses Mix Markt TYPO3 cards and generic semantic offer cards', () => {
  const mixHtml = `
    <div class="offer-item">
      <img src="/fileadmin/pelmeni.jpg" alt="Pelmeni" />
      <div class="text_holder">
        <div class="head">Dovgan Pelmeni Klassik</div>
        <div class="note">500 g Beutel (1 kg = 5.98)</div>
        <div class="price-old">3,99 €</div>
        <div class="price">2,99 €</div>
      </div>
    </div>
  `;
  const mixOffers = extractHtmlOfferCards(mixHtml, 'Mix Markt', '2026-W50', 'https://www.mixmarkt.eu/de/germany/angebote/');
  assert.equal(mixOffers.length, 1);
  assert.equal(mixOffers[0].product, 'Dovgan Pelmeni Klassik');
  assert.equal(mixOffers[0].price, 2.99);
  assert.equal(mixOffers[0].originalPrice, 3.99);
  assert.equal(mixOffers[0].unit, '500 g Beutel');
  assert.equal(mixOffers[0].basePrice, '5,98 €/kg');
  assert.equal(mixOffers[0].imageUrl, 'https://www.mixmarkt.eu/fileadmin/pelmeni.jpg');

  const genericHtml = `
    <article class="offer-card">
      <img src="/img/butter.jpg" />
      <h3>Frische Landbutter 250 g</h3>
      <span class="price">1,79 €</span>
    </article>
    <div class="offer-card">
      <h3>Versandkostenfrei ab 49 €</h3>
      <span>0,00 €</span>
    </div>
  `;
  const genericOffers = extractHtmlOfferCards(genericHtml, 'Dorfladen', '2026-W50', 'https://dorfladen.de/angebote');
  assert.equal(genericOffers.length, 1);
  assert.equal(genericOffers[0].product, 'Frische Landbutter 250 g');
  assert.equal(genericOffers[0].price, 1.79);
  assert.equal(genericOffers[0].imageUrl, 'https://dorfladen.de/img/butter.jpg');
});

test('kaufdaPublisherMatchesStore matches chains including REWE, dm, Denn’s Biomarkt, Müller, and Netto', () => {
  assert.equal(kaufdaPublisherMatchesStore('Rewe', 'REWE'), true);
  assert.equal(kaufdaPublisherMatchesStore('dm', 'dm-drogerie markt'), true);
  assert.equal(kaufdaPublisherMatchesStore("Denn's Biomarkt", 'Denns BioMarkt'), true);
  assert.equal(kaufdaPublisherMatchesStore('Müller', 'Mueller'), true);
  assert.equal(kaufdaPublisherMatchesStore('Netto Marken-Discount', 'Netto Marken-Discount'), true);
  assert.equal(kaufdaPublisherMatchesStore('Netto Marken-Discount', 'Netto mit dem Scottie'), false);
  assert.equal(kaufdaPublisherMatchesStore('Mein Markt', 'V-Markt', 'v-markt'), true);
});

test('deduplicateStoreOffers allows full catalogs above 220 items up to default 900 cap', () => {
  const raw = Array.from({ length: 420 }, (_, i) => ({
    store: 'Penny',
    product: `Angebot Artikel ${i + 1}`,
    price: 1.99,
    unit: '500 g',
    basePrice: '3,98 €/kg',
    validUntil: '2026-12-12',
    offerCategory: 'Kochen' as const,
    weekKey: '2026-W50',
    iconKey: 'tag',
  }));
  const deduped = deduplicateStoreOffers(raw, 'Penny', '2026-W50');
  assert.equal(deduped.length, 420);
});

test('parseHitAngeboteHtml, normalizeMarktguruOffer, and deduplicateStoreOffers prefer best brochure photos', () => {
  const leaflet = JSON.stringify({
    id: 777111,
    headline: 'Kerrygold Irische Butter',
    text: 'versch. Sorten\n250 g\n(1 kg = 7.56)',
    price: '1.89',
    stringBeforePriceIsStrikethrough: true,
    stringBeforePrice: '3.29',
    validFrom: '2026-12-07T00:00:00',
    validTo: '2026-12-12T23:59:00',
    category: { name: 'Kühlung' },
  }).replace(/"/g, '&quot;');

  const hitHtml = `
    <a href="https://www.hit.de/angebot/777111-kerrygold">
      <div data-leaflet="${leaflet}"></div>
      <img src="https://img.hit.de/kerrygold_720px.webp" alt="Kerrygold" />
    </a>
  `;
  const hitOffers = parseHitAngeboteHtml(hitHtml, 'Hit', '2026-W50', 'https://www.hit.de/maerkte/parsdorf/angebote');
  assert.equal(hitOffers.length, 1);
  assert.equal(hitOffers[0].product, 'Kerrygold Irische Butter');
  assert.equal(hitOffers[0].price, 1.89);
  assert.equal(hitOffers[0].originalPrice, 3.29);
  assert.equal(hitOffers[0].unit, '250 g');
  assert.equal(hitOffers[0].basePrice, '7,56 €/kg');
  assert.equal(hitOffers[0].imageUrl, 'https://img.hit.de/kerrygold_720px.webp');

  const mgWithImg = normalizeMarktguruOffer(
    { id: 99001, product: { name: 'Bio Milch' }, price: 1.19, unit: '1 l', images: { count: 1 } },
    'Edeka',
    '2026-W50'
  );
  assert.equal(
    mgWithImg?.imageUrl,
    'https://mg2de.b-cdn.net/api/v1/offers/99001/images/default/0/large.webp'
  );

  const mgWithoutImg = normalizeMarktguruOffer(
    { id: 99002, product: { name: 'Bio Joghurt' }, price: 0.79, unit: '500 g', images: { count: 0 } },
    'Edeka',
    '2026-W50'
  );
  assert.equal(mgWithoutImg?.imageUrl, undefined);

  const ranked = deduplicateStoreOffers(
    [
      {
        store: 'Edeka',
        product: 'Bio Milch',
        price: 1.19,
        unit: '1 l',
        basePrice: '1,19 €/l',
        validUntil: '2026-12-12',
        offerCategory: 'Kochen',
        weekKey: '2026-W50',
        iconKey: 'milk',
        imageUrl: 'https://content-media.bonial.biz/edeka/main.jpg',
      },
      {
        store: 'Edeka',
        product: 'Bio Milch',
        price: 1.19,
        unit: '',
        basePrice: '',
        validUntil: '2026-12-12',
        offerCategory: 'Kochen',
        weekKey: '2026-W50',
        iconKey: 'milk',
        imageUrl: 'https://mg2de.b-cdn.net/api/v1/offers/99001/images/default/0/large.webp',
      },
    ],
    'Edeka',
    '2026-W50'
  );
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].unit, '1 l');
  assert.equal(ranked[0].imageUrl, 'https://mg2de.b-cdn.net/api/v1/offers/99001/images/default/0/large.webp');
});

test('sanitizeReweMarketId and parseReweStationaryPayload extract offers, prices, and unit metadata', () => {
  assert.equal(sanitizeReweMarketId('840-153'), '840153');
  assert.equal(sanitizeReweMarketId('abc'), '840153');

  const offers = parseReweStationaryPayload(
    {
      fromDate: '2026-12-14',
      untilDate: '2026-12-19',
      categories: [
        {
          title: 'Obst & Gemüse',
          offers: [
            {
              title: 'REWE Bio Bananen',
              subtitle: 'je 1 kg',
              priceData: {
                price: 169,
                regularPriceCents: 219,
                basePrice: '1,69 €/kg',
              },
              images: ['https://img.rewe-static.de/bananas.png'],
            },
          ],
        },
        {
          title: 'Tiernahrung',
          offers: [
            {
              title: 'Ja! Katzennahrung',
              subtitle: '100 g Schale',
              priceData: { price: 35 },
              images: [],
            },
          ],
        },
      ],
    },
    '2026-W51'
  );

  assert.equal(offers.length, 2);
  assert.equal(offers[0].store, 'Rewe');
  assert.equal(offers[0].product, 'REWE Bio Bananen');
  assert.equal(offers[0].price, 1.69);
  assert.equal(offers[0].originalPrice, 2.19);
  assert.equal(offers[0].basePrice, '1,69 €/kg');
  assert.equal(offers[0].validUntil, '2026-12-19');
  assert.equal(offers[1].product, 'Ja! Katzennahrung');
  assert.equal(offers[1].price, 0.35);
});

test('normalizeMarktguruOffer filters placeholder brands, joins categories, and detects pet food descriptions', () => {
  const petOffer = normalizeMarktguruOffer(
    {
      id: 88001,
      brand: { name: 'thisisnobrand123' },
      product: { name: "Max & Mila's World Gourmet Festtagspastete" },
      description: 'Alleinfuttermittel für ausgewachsene Hunde, 300 g Schale',
      price: 1.29,
      quantity: 300,
      unit: { shortName: 'g' },
      categories: [{ name: 'Tierbedarf' }, { name: 'Hundefutter' }],
    },
    'Lidl',
    '2026-W51'
  );
  assert.ok(petOffer);
  assert.equal(petOffer.product, "Max & Mila's World Gourmet Festtagspastete");
  assert.equal(petOffer.offerCategory, 'Technik, Freizeit & Sonstiges');

  const wcOffer = normalizeMarktguruOffer(
    {
      id: 88002,
      brand: { name: 'WC Frisch' },
      product: { name: 'Kraft-Aktiv-Duftspüler' },
      price: 1.49,
      categories: [{ name: 'Drogerie' }, { name: 'Reinigen' }],
    },
    'Rossmann',
    '2026-W51'
  );
  assert.ok(wcOffer);
  assert.equal(wcOffer.offerCategory, 'Haushalt & Reinigung');
});

test('parseKaufdaOfferNode preserves leaf categoryPaths and culinary herb guards', () => {
  const node = {
    products: [
      {
        name: 'Comté',
        brandName: 'Fromi',
        description: [{ paragraph: '200 g Stück' }],
        categoryPaths: [
          { name: 'Lebensmittel und Getränke' },
          { name: 'Milchprodukte & Käse' },
          { name: 'Hartkäse' },
        ],
      },
      {
        name: 'Petersilie',
        brandName: 'REWE Beste Wahl',
        description: [{ paragraph: '40-g-Pckg.' }],
        categoryPaths: [
          { name: 'Heimwerken und Garten' },
          { name: 'Gartenpflanzen' },
          { name: 'Pflanzen' },
        ],
      },
    ],
    deals: [
      { type: 'SALES_PRICE', description: 'Comté', min: 3.49 },
      { type: 'SALES_PRICE', description: 'Petersilie', min: 0.99 },
    ],
  };

  const parsed = parseKaufdaOfferNode(node, 'Rewe', '2026-W51');
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].product, 'Fromi Comté');
  assert.equal(parsed[0].offerCategory, 'Kochen');
  assert.equal(parsed[1].product, 'REWE Beste Wahl Petersilie');
  assert.equal(parsed[1].offerCategory, 'Kochen');
});

test('deduplicateStoreOffers collapses brochure variants within one shop keeping cheapest offer and single category', () => {
  const deduped = deduplicateStoreOffers(
    [
      {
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
        store: 'Edeka',
        product: 'Müller Joghurt mit der Ecke',
        price: 0.49,
        unit: '113-150 g',
        basePrice: '',
        validUntil: '2026-12-19',
        offerCategory: 'Kochen',
        weekKey: '2026-W51',
        iconKey: 'yogurt',
        imageUrl: 'https://mg2de.b-cdn.net/api/v1/offers/777/images/default/0/large.webp',
      },
      {
        store: 'Edeka',
        product: 'Müller Joghurt mit der Ecke Aktion',
        price: 0.59,
        unit: '',
        basePrice: '',
        validUntil: '2026-12-19',
        offerCategory: 'Küche & Wohnen',
        weekKey: '2026-W51',
        iconKey: 'yogurt',
      },
    ],
    'Edeka',
    '2026-W51'
  );
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].price, 0.49);
  assert.equal(deduped[0].offerCategory, 'Kochen');
  assert.equal(deduped[0].imageUrl, 'https://mg2de.b-cdn.net/api/v1/offers/777/images/default/0/large.webp');
});
