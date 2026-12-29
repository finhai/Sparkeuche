import {
  cleanOfferDisplayName,
  computeDiscountPercent,
  computeNormalizedUnitPrice,
  deriveOfferCategory,
  resolveIngredientIconKey,
  storeMatches,
} from '../../../lib/domain';
import { detectOfferAppRequirement } from '../../../lib/offerAppRequirement';
import type { WeeklyOffer } from '../../../lib/types';
import { BROWSER_USER_AGENT, decodeHtmlEntities, parsePriceNumber, safeFetchResponse } from '../http';
import type { AdapterFetchResult, OfferAdapterContext, OfferSourceAdapter } from '../types';

const KAUFDA_CONSUMER = 'web-content-viewer-fe';
const BROCHURE_CACHE_TTL_MS = 20 * 60 * 1000;
const GEO_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface GeoPoint {
  lat: number;
  lng: number;
}

interface KaufdaBrochureSummary {
  id: string;
  publisherName: string;
  title: string;
  pageCount: number;
  lat?: number;
  lng?: number;
}

const geoCache = new Map<string, { expiresAt: number; point: GeoPoint }>();
const locationBrochuresCache = new Map<
  string,
  { expiresAt: number; brochures: KaufdaBrochureSummary[] }
>();
const ringBrochuresCache = new Map<
  string,
  { expiresAt: number; nextIdx: number; brochures: KaufdaBrochureSummary[] }
>();

const NEARBY_RING_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0.0, -0.03],
  [0.0, 0.03],
  [0.035, 0.0],
  [-0.035, 0.0],
  [0.045, -0.045],
  [0.045, 0.045],
  [-0.045, -0.045],
  [-0.045, 0.045],
];

// Fallback coordinates by leading German PLZ digit in case geocoding is temporarily unavailable
const PLZ_DIGIT_FALLBACK: Record<string, GeoPoint> = {
  '0': { lat: 51.0504, lng: 13.7373 }, // Dresden/Leipzig
  '1': { lat: 52.52, lng: 13.405 }, // Berlin
  '2': { lat: 53.5511, lng: 9.9937 }, // Hamburg
  '3': { lat: 52.3759, lng: 9.732 }, // Hannover
  '4': { lat: 51.2277, lng: 6.7735 }, // Düsseldorf
  '5': { lat: 50.9375, lng: 6.9603 }, // Köln
  '6': { lat: 50.1109, lng: 8.6821 }, // Frankfurt
  '7': { lat: 48.7758, lng: 9.1829 }, // Stuttgart
  '8': { lat: 48.1351, lng: 11.582 }, // München
  '9': { lat: 49.4521, lng: 11.0767 }, // Nürnberg
};

const STORE_TO_KAUFDA_SLUGS: Record<string, string[]> = {
  rewe: ['REWE'],
  'aldi süd': ['Aldi-Sued'],
  'aldi nord': ['Aldi-Nord'],
  aldi: ['Aldi-Sued', 'Aldi-Nord'],
  edeka: ['Edeka'],
  penny: ['Penny'],
  lidl: ['Lidl'],
  kaufland: ['Kaufland'],
  'netto marken-discount': ['Netto-Marken-Discount'],
  netto: ['Netto-Marken-Discount'],
  'netto (scottie)': ['Netto'],
  norma: ['Norma'],
  hit: ['HIT-Markt', 'HIT'],
  globus: ['Globus'],
  tegut: ['tegut'],
  'v-markt': ['V-Markt'],
  marktkauf: ['Marktkauf'],
  simmel: ['Simmel'],
  famila: ['Famila-Nordost', 'Famila-Nordwest'],
  combi: ['Combi'],
  alnatura: ['Alnatura'],
  "denn's biomarkt": ['Denns-Biomarkt'],
  'bio company': ['Bio-Company'],
  dm: ['dm-drogerie-markt'],
  rossmann: ['Rossmann'],
  müller: ['Mueller'],
  budni: ['Budni'],
  action: ['Action'],
  'mix markt': ['Mix-Markt'],
  'go asia': ['Go-Asia', 'GoAsia'],
  'vinh-loi': ['Vinh-Loi'],
  vollcorner: ['VollCorner'],
  basic: ['basic-Bio'],
  'thomas philipps': ['Thomas-Philipps'],
  tedi: ['TEDi'],
  woolworth: ['Woolworth'],
  aez: ['AEZ'],
  metro: ['METRO'],
};

function getKaufdaHeaders(): Record<string, string> {
  return {
    'User-Agent': BROWSER_USER_AGENT,
    Accept: 'application/json',
    'Bonial-Api-Consumer': KAUFDA_CONSUMER,
  };
}

async function geocodeZipToCoords(zipCode: string, signal?: AbortSignal): Promise<GeoPoint> {
  const cleanZip = /^\d{5}$/.test(zipCode.trim()) ? zipCode.trim() : '85635';
  const cached = geoCache.get(cleanZip);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.point;
  }

  try {
    const res = await safeFetchResponse(
      `https://photon.komoot.io/api/?q=${encodeURIComponent(`${cleanZip} Deutschland`)}&limit=1`,
      {
        'User-Agent': 'SparKueche/1.0',
        Accept: 'application/json',
      },
      4500,
      signal
    );
    if (res.status >= 200 && res.status < 300 && res.text) {
      const parsed = JSON.parse(res.text) as {
        features?: Array<{ geometry?: { coordinates?: [number, number] } }>;
      };
      const coords = parsed.features?.[0]?.geometry?.coordinates;
      if (
        Array.isArray(coords) &&
        typeof coords[0] === 'number' &&
        typeof coords[1] === 'number' &&
        coords[1] >= 46 &&
        coords[1] <= 56 &&
        coords[0] >= 5 &&
        coords[0] <= 16
      ) {
        const point = { lat: coords[1], lng: coords[0] };
        geoCache.set(cleanZip, { expiresAt: Date.now() + GEO_CACHE_TTL_MS, point });
        return point;
      }
    }
  } catch {
    // Use German PLZ regional centroid fallback below
  }

  const fallback = PLZ_DIGIT_FALLBACK[cleanZip[0]] || PLZ_DIGIT_FALLBACK['8'];
  geoCache.set(cleanZip, { expiresAt: Date.now() + 60 * 60 * 1000, point: fallback });
  return fallback;
}

export function kaufdaPublisherMatchesStore(
  store: string,
  publisherName: string,
  searchQuery = ''
): boolean {
  const sLow = (store || '').trim().toLowerCase();
  const pLow = (publisherName || '').trim().toLowerCase();
  const qLow = (searchQuery || '').trim().toLowerCase();
  if (!pLow) return false;
  if (qLow && qLow.length >= 2 && pLow.includes(qLow)) return true;
  if (!sLow) return false;
  if (storeMatches(store, publisherName)) return true;
  if (sLow === 'dm' && pLow.includes('dm-drogerie')) return true;
  if (sLow === "denn's biomarkt" && (pLow.includes('denns') || pLow.includes("denn's"))) return true;
  if (sLow === 'müller' && (pLow === 'müller' || pLow === 'mueller')) return true;
  if (sLow === 'netto (scottie)' && pLow.includes('scottie')) return true;
  if (sLow === 'netto marken-discount' && pLow.includes('netto') && !pLow.includes('scottie')) return true;
  return pLow === sLow || pLow.startsWith(`${sLow} `);
}

async function fetchKaufdaBrochuresAtPoint(
  lat: number,
  lng: number,
  maxPages: number,
  signal?: AbortSignal
): Promise<KaufdaBrochureSummary[]> {
  const brochures: KaufdaBrochureSummary[] = [];
  const seenIds = new Set<string>();
  for (let page = 0; page < maxPages; page += 1) {
    if (signal?.aborted) break;
    const url = `https://content-viewer-be.kaufda.de/v1/brochures/byLocation?lat=${lat.toFixed(4)}&lng=${lng.toFixed(4)}&size=100&page=${page}`;
    const res = await safeFetchResponse(url, getKaufdaHeaders(), 8000, signal);
    if (res.status < 200 || res.status >= 300 || !res.text) break;
    try {
      const data = JSON.parse(res.text) as { contents?: Array<{ content?: Record<string, unknown> }> };
      const items = Array.isArray(data.contents) ? data.contents : [];
      for (const entry of items) {
        const c = entry.content;
        if (!c || typeof c !== 'object') continue;
        const id = String(c.id || c.contentId || '').trim();
        const pub = c.publisher && typeof c.publisher === 'object' ? (c.publisher as Record<string, unknown>) : {};
        const publisherName = String(pub.name || '').trim();
        if (!id || !publisherName || seenIds.has(id)) continue;
        seenIds.add(id);
        brochures.push({
          id,
          publisherName,
          title: String(c.title || '').trim(),
          pageCount: typeof c.pageCount === 'number' ? c.pageCount : 40,
          lat,
          lng,
        });
      }
      if (items.length < 100) break;
    } catch {
      break;
    }
  }
  return brochures;
}

async function getKaufdaBrochuresNear(
  zipCode: string,
  coords: GeoPoint,
  signal?: AbortSignal
): Promise<KaufdaBrochureSummary[]> {
  const cached = locationBrochuresCache.get(zipCode);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.brochures;
  }

  const brochures = await fetchKaufdaBrochuresAtPoint(coords.lat, coords.lng, 2, signal);
  if (brochures.length > 0) {
    locationBrochuresCache.set(zipCode, {
      expiresAt: Date.now() + BROCHURE_CACHE_TTL_MS,
      brochures,
    });
  }
  return brochures;
}

async function getKaufdaBrochuresInNearbyRing(
  zipCode: string,
  coords: GeoPoint,
  store: string,
  searchQuery = '',
  signal?: AbortSignal
): Promise<KaufdaBrochureSummary[]> {
  const cached = ringBrochuresCache.get(zipCode);
  let nextIdx = 0;
  let ringBrochures: KaufdaBrochureSummary[] = [];
  if (cached && cached.expiresAt > Date.now()) {
    nextIdx = cached.nextIdx;
    ringBrochures = [...cached.brochures];
  }

  let matched = ringBrochures.filter((b) =>
    kaufdaPublisherMatchesStore(store, b.publisherName, searchQuery)
  );
  if (matched.length > 0 || nextIdx >= NEARBY_RING_OFFSETS.length) {
    return matched;
  }

  const seenIds = new Set(ringBrochures.map((b) => b.id));
  while (nextIdx < NEARBY_RING_OFFSETS.length) {
    if (signal?.aborted) break;
    const [dLat, dLng] = NEARBY_RING_OFFSETS[nextIdx];
    nextIdx += 1;
    const pointItems = await fetchKaufdaBrochuresAtPoint(
      coords.lat + dLat,
      coords.lng + dLng,
      1,
      signal
    );
    if (pointItems.length === 0 && ringBrochures.length === 0 && nextIdx === 1) {
      break;
    }
    for (const b of pointItems) {
      if (!seenIds.has(b.id)) {
        seenIds.add(b.id);
        ringBrochures.push(b);
      }
    }
    matched = ringBrochures.filter((b) =>
      kaufdaPublisherMatchesStore(store, b.publisherName, searchQuery)
    );
    if (matched.length > 0) break;
  }

  ringBrochuresCache.set(zipCode, {
    expiresAt: Date.now() + BROCHURE_CACHE_TTL_MS,
    nextIdx,
    brochures: ringBrochures,
  });
  return matched;
}

async function getFallbackBrochuresFromStorePage(
  store: string,
  searchQuery = '',
  signal?: AbortSignal
): Promise<KaufdaBrochureSummary[]> {
  const sLow = store.trim().toLowerCase();
  const candidates = new Set<string>(STORE_TO_KAUFDA_SLUGS[sLow] || []);
  if (candidates.size === 0) {
    const cleanSlug = (searchQuery || store)
      .trim()
      .replace(/[äÄ]/g, 'ae')
      .replace(/[öÖ]/g, 'oe')
      .replace(/[üÜ]/g, 'ue')
      .replace(/ß/g, 'ss')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    if (cleanSlug.length >= 2) candidates.add(cleanSlug);
  }

  for (const slug of candidates) {
    if (signal?.aborted) break;
    try {
      const res = await safeFetchResponse(
        `https://www.kaufda.de/Geschaefte/${encodeURIComponent(slug)}`,
        {
          'User-Agent': BROWSER_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'de-DE,de;q=0.9',
        },
        7500,
        signal
      );
      if (res.status !== 200 || !res.text) continue;
      const m = res.text.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
      if (!m?.[1]) continue;
      const nd = JSON.parse(m[1]) as {
        props?: {
          pageProps?: {
            pageInformation?: {
              publisher?: { name?: string };
              brochures?: {
                viewer?: Array<{ contentId?: string; id?: string | number; title?: string }>;
                others?: Array<{ contentId?: string; id?: string | number; title?: string }>;
              };
            };
          };
        };
      };
      const pi = nd.props?.pageProps?.pageInformation;
      const pubName = String(pi?.publisher?.name || '').trim();
      if (!pubName || !kaufdaPublisherMatchesStore(store, pubName, searchQuery)) continue;

      const viewer = Array.isArray(pi?.brochures?.viewer) ? pi.brochures.viewer : [];
      const others = Array.isArray(pi?.brochures?.others) ? pi.brochures.others : [];
      const candidates = viewer.length > 0 ? viewer : others;
      const out: KaufdaBrochureSummary[] = [];
      for (const b of candidates) {
        const cid = String(b.contentId || b.id || '').trim();
        if (!cid) continue;
        out.push({
          id: cid,
          publisherName: pubName,
          title: String(b.title || '').trim(),
          pageCount: 40,
        });
      }
      if (out.length > 0) return out;
    } catch {
      // Try next candidate slug
    }
  }
  return [];
}

export function parseKaufdaOfferNode(
  node: Record<string, unknown>,
  store: string,
  weekKey: string
): Omit<WeeklyOffer, 'id'>[] {
  const content =
    node.content && typeof node.content === 'object' ? (node.content as Record<string, unknown>) : node;

  const products = Array.isArray(content.products)
    ? content.products.filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
    : [];
  const deals = Array.isArray(content.deals)
    ? content.deals.filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object'))
    : [];

  if (products.length === 0 || deals.length === 0) return [];

  const salesDeals = deals.filter((d) => String(d.type || '').toUpperCase() === 'SALES_PRICE');
  const regularDeals = deals.filter((d) => String(d.type || '').toUpperCase() === 'REGULAR_PRICE');
  const fallbackDeal = salesDeals[0] || deals[0];
  const fallbackReg = regularDeals[0];

  const pubProfiles = Array.isArray(content.publicationProfiles) ? content.publicationProfiles : [];
  const firstValidity =
    pubProfiles[0] &&
    typeof pubProfiles[0] === 'object' &&
    (pubProfiles[0] as Record<string, unknown>).validity &&
    typeof (pubProfiles[0] as Record<string, unknown>).validity === 'object'
      ? ((pubProfiles[0] as Record<string, unknown>).validity as Record<string, unknown>)
      : {};
  const validFrom = String(firstValidity.startDate || '').slice(0, 10) || undefined;
  const validUntil = String(firstValidity.endDate || '').slice(0, 10);

  const discObj =
    content.discountLabel && typeof content.discountLabel === 'object'
      ? (content.discountLabel as Record<string, unknown>)
      : null;
  const sharedDiscountPct =
    discObj && String(discObj.type || '').includes('PERCENTAGE')
      ? Number.parseInt(String(discObj.value || ''), 10) || 0
      : 0;

  const sharedImage = typeof content.image === 'string' && content.image.startsWith('http') ? content.image.trim() : '';

  const out: Omit<WeeklyOffer, 'id'>[] = [];
  for (let i = 0; i < products.length; i += 1) {
    const prod = products[i];
    const rawName = decodeHtmlEntities(String(prod.name || '')).replace(/\s+/g, ' ').trim();
    if (rawName.length < 2) continue;
    const brandName = decodeHtmlEntities(String(prod.brandName || '')).trim();
    const rawCombined =
      brandName && !rawName.toLowerCase().includes(brandName.toLowerCase()) ? `${brandName} ${rawName}` : rawName;
    const product = cleanOfferDisplayName(rawCombined);

    const matchedSales =
      salesDeals.find((d) => String(d.description || '').toLowerCase().includes(rawName.toLowerCase())) ||
      salesDeals[i] ||
      fallbackDeal;
    const price = parsePriceNumber(matchedSales?.min ?? matchedSales?.max);
    if (price <= 0 || price > 5000) continue;

    const matchedReg =
      regularDeals.find((d) => String(d.description || '').toLowerCase().includes(rawName.toLowerCase())) ||
      regularDeals[i] ||
      fallbackReg;
    const regCand = parsePriceNumber(matchedReg?.min ?? matchedReg?.max);
    const originalPrice = regCand > price ? regCand : undefined;

    const descBlocks = Array.isArray(prod.description) ? prod.description : [];
    const unit = descBlocks
      .map((b) =>
        b && typeof b === 'object' ? decodeHtmlEntities(String((b as Record<string, unknown>).paragraph || '')) : ''
      )
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);

    const rawBase = String(matchedSales?.priceByBaseUnit || '').replace(/^\(|\)$/g, '').trim();
    const basePrice =
      rawBase || computeNormalizedUnitPrice(price, unit, product)?.label || '';

    const prodImgs = Array.isArray(prod.images) ? prod.images : [];
    const prodImgUrl =
      prodImgs[0] && typeof prodImgs[0] === 'object'
        ? String((prodImgs[0] as Record<string, unknown>).url || '').trim()
        : '';
    const imageUrl = prodImgUrl.startsWith('http') ? prodImgUrl : sharedImage || undefined;

    const catPaths = Array.isArray(prod.categoryPaths) ? prod.categoryPaths : [];
    const rawCat = catPaths
      .map((c) => (c && typeof c === 'object' ? String((c as Record<string, unknown>).name || '').trim() : ''))
      .filter(Boolean)
      .join(' > ');

    const discPct = computeDiscountPercent(price, originalPrice) || sharedDiscountPct;
    const saleLabel = discPct >= 5 ? `-${discPct}%` : undefined;
    const extraCond = [
      matchedSales?.description,
      matchedSales?.conditions,
      matchedSales?.note,
      matchedSales?.label,
      content.conditions,
      content.note,
      content.footnote,
      prod.note,
      typeof content.discountLabel === 'string' ? content.discountLabel : '',
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => decodeHtmlEntities(v).replace(/\s+/g, ' ').trim())
      .join(' · ');
    const appReq = detectOfferAppRequirement({
      store,
      product,
      saleLabel,
      description: unit,
      conditions: extraCond,
    });
    const note = appReq && extraCond ? extraCond.slice(0, 160) : undefined;

    out.push({
      store,
      product: product.slice(0, 140),
      price,
      originalPrice,
      unit,
      basePrice: basePrice.slice(0, 60),
      validFrom,
      validUntil,
      saleLabel,
      ...(note ? { note } : {}),
      ...(appReq
        ? {
            requiresApp: true,
            appProgram: appReq.appProgram,
            ...(appReq.nonAppPrice !== undefined && appReq.nonAppPrice > price
              ? { nonAppPrice: appReq.nonAppPrice }
              : {}),
          }
        : {}),
      offerCategory: deriveOfferCategory(product, rawCat, unit),
      weekKey,
      iconKey: resolveIngredientIconKey(product),
      imageUrl,
    });
  }

  return out;
}

export const kaufdaAdapter: OfferSourceAdapter = {
  id: 'kaufda',
  label: 'KaufDA / Bonial',
  supports() {
    return true;
  },
  async fetch(ctx: OfferAdapterContext): Promise<AdapterFetchResult> {
    try {
      const searchQuery = ctx.customConfig?.searchQuery || '';
      const coords = await geocodeZipToCoords(ctx.zipCode, ctx.signal);
      const localBrochures = await getKaufdaBrochuresNear(ctx.zipCode, coords, ctx.signal);

      let matchedBrochures = localBrochures.filter((b) =>
        kaufdaPublisherMatchesStore(ctx.store, b.publisherName, searchQuery)
      );

      if (matchedBrochures.length === 0) {
        matchedBrochures = await getKaufdaBrochuresInNearbyRing(
          ctx.zipCode,
          coords,
          ctx.store,
          searchQuery,
          ctx.signal
        );
      }

      if (matchedBrochures.length === 0) {
        matchedBrochures = await getFallbackBrochuresFromStorePage(ctx.store, searchQuery, ctx.signal);
      }

      if (matchedBrochures.length === 0) {
        return {
          sourceId: 'kaufda',
          sourceLabel: 'KaufDA / Bonial',
          offers: [],
          pagesFetched: 0,
          status: 'unsupported',
          reason: `Kein KaufDA-Prospekt für „${ctx.store}“ in PLZ ${ctx.zipCode} gelistet.`,
        };
      }

      const collected: Omit<WeeklyOffer, 'id'>[] = [];
      let pagesFetched = 0;
      let truncated = false;

      for (const brochure of matchedBrochures.slice(0, 4)) {
        if (ctx.signal?.aborted || collected.length >= ctx.cap) break;
        const bLat = brochure.lat ?? coords.lat;
        const bLng = brochure.lng ?? coords.lng;
        const maxPages = Math.min(Math.max(brochure.pageCount || 80, 80), 160);

        for (let pageStart = 0; pageStart < maxPages; pageStart += 40) {
          if (ctx.signal?.aborted || collected.length >= ctx.cap) break;
          const pageEnd = pageStart + 39;
          const url = `https://content-viewer-be.kaufda.de/v1/brochures/${encodeURIComponent(brochure.id)}/pages?lat=${bLat.toFixed(4)}&lng=${bLng.toFixed(4)}&pageStart=${pageStart}&pageEnd=${pageEnd}`;
          const res = await safeFetchResponse(url, getKaufdaHeaders(), 8500, ctx.signal);
          if (res.status < 200 || res.status >= 300 || !res.text) break;

          pagesFetched += 1;
          try {
            const parsed = JSON.parse(res.text) as { contents?: Array<{ offers?: Record<string, unknown>[] }> };
            const pages = Array.isArray(parsed.contents) ? parsed.contents : [];
            for (const pg of pages) {
              const pageOffers = Array.isArray(pg.offers) ? pg.offers : [];
              for (const rawOffer of pageOffers) {
                if (!rawOffer || typeof rawOffer !== 'object') continue;
                const items = parseKaufdaOfferNode(rawOffer, ctx.store, ctx.weekKey);
                for (const item of items) {
                  collected.push(item);
                  if (collected.length >= ctx.cap) {
                    truncated = true;
                    break;
                  }
                }
                if (truncated) break;
              }
              if (truncated) break;
            }
            if (pages.length < 40) break;
          } catch {
            break;
          }
        }
      }

      if (collected.length > 0) {
        return {
          sourceId: 'kaufda',
          sourceLabel: 'KaufDA / Bonial',
          offers: collected,
          pagesFetched,
          truncated,
          status: 'ok',
        };
      }

      return {
        sourceId: 'kaufda',
        sourceLabel: 'KaufDA / Bonial',
        offers: [],
        pagesFetched,
        status: 'no_offers',
        reason: `Prospekt von „${ctx.store}“ enthält nur Bildseiten ohne maschinenlesbare Produktdaten.`,
      };
    } catch (err) {
      return {
        sourceId: 'kaufda',
        sourceLabel: 'KaufDA / Bonial',
        offers: [],
        pagesFetched: 0,
        status: 'unreachable',
        reason: err instanceof Error ? err.message : 'KaufDA nicht erreichbar.',
      };
    }
  },
};
