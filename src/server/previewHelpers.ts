import {
  detectAldiRegion,
  detectContainerKind,
  resolveIngredientIconKey,
  sanitizeProductName,
} from '../lib/domain';
import { normalizeEan } from '../lib/localCatalog';
import { extractSafeHttpUrl } from '../lib/tasteLearning';
import type { LocationLookupResponse, ReweMarketOption } from '../lib/api';
import type { BarcodeLookupResult, InventoryCategory } from '../lib/types';
import { validatePhotoProxyUrl } from './photoProxy';

const CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_CACHE_ENTRIES = 120;
const USER_AGENT = 'SparKueche/1.0 (https://github.com/finhai/Sparkeuche)';

const OPEN_FACTS_SOURCES: Array<{
  source: 'openfoodfacts' | 'openbeautyfacts' | 'openproductsfacts';
  host: string;
}> = [
  { source: 'openfoodfacts', host: 'de.openfoodfacts.org' },
  { source: 'openfoodfacts', host: 'world.openfoodfacts.org' },
  { source: 'openbeautyfacts', host: 'de.openbeautyfacts.org' },
  { source: 'openbeautyfacts', host: 'world.openbeautyfacts.org' },
  { source: 'openproductsfacts', host: 'world.openproductsfacts.org' },
];

const OPEN_FACTS_FIELDS =
  'code,product_name_de,product_name,brands,quantity,packaging_tags,categories_tags_en,image_front_url,image_front_display_url,image_front_small_url';

const locationCache = new Map<string, { value: LocationLookupResponse; cachedAt: number }>();
const barcodeCache = new Map<string, { value: BarcodeLookupResult; cachedAt: number }>();

function pruneMap<K, V>(map: Map<K, V>) {
  while (map.size > MAX_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

export function clearPreviewLookupCaches(): void {
  locationCache.clear();
  barcodeCache.clear();
}

async function fetchJsonSafe(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  extraHeaders?: Record<string, string>
): Promise<unknown> {
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
        ...extraHeaders,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text || text.trim().startsWith('<')) return null;
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function sanitizeMarketId(raw: unknown): string {
  const digits = String(raw ?? '').trim();
  return /^\d{4,10}$/.test(digits) ? digits : '';
}

export async function lookupPostalCodePreview(
  rawPostalCode: string,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<LocationLookupResponse> {
  const plz = String(rawPostalCode ?? '').trim();
  if (!/^\d{5}$/.test(plz)) {
    throw new Error('Bitte eine gültige 5-stellige deutsche Postleitzahl eingeben.');
  }

  const cached = locationCache.get(plz);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return cached.value;
  }

  const aldiRegion = detectAldiRegion(plz);
  let city = '';
  let state = '';

  const [openPlzData, reweData] = await Promise.all([
    fetchJsonSafe(
      `https://openplzapi.org/de/Localities?postalCode=${encodeURIComponent(plz)}`,
      fetchImpl,
      4500
    ),
    fetchJsonSafe(
      `https://mobile-clients-api.rewe.de/api/markets/search?searchTerm=${encodeURIComponent(plz)}`,
      fetchImpl,
      3800
    ),
  ]);

  if (Array.isArray(openPlzData) && openPlzData.length > 0) {
    const first = openPlzData[0] as Record<string, unknown>;
    city = String(first?.name ?? '').trim();
    const fed = first?.federalState as Record<string, unknown> | undefined;
    state = String(fed?.name ?? '').trim();
  }

  if (!city) {
    const nomData = await fetchJsonSafe(
      `https://nominatim.openstreetmap.org/search?postalcode=${encodeURIComponent(plz)}&countrycodes=de&format=jsonv2&addressdetails=1&limit=1`,
      fetchImpl,
      4500,
      { 'Accept-Language': 'de' }
    );
    if (Array.isArray(nomData) && nomData.length > 0 && nomData[0] && typeof nomData[0] === 'object') {
      const addr = (nomData[0] as Record<string, unknown>).address as Record<string, unknown> | undefined;
      if (addr) {
        city = String(
          addr.city || addr.town || addr.village || addr.municipality || addr.suburb || ''
        ).trim();
        state = String(addr.state || '').trim();
      }
    }
  }

  const reweMarkets: ReweMarketOption[] = [];
  const seenMarketIds = new Set<string>();
  const rawMarkets = Array.isArray(reweData)
    ? reweData
    : reweData && typeof reweData === 'object'
      ? ((reweData as Record<string, unknown>).items as unknown[]) ||
        ((reweData as Record<string, unknown>).markets as unknown[]) ||
        []
      : [];

  for (const entry of rawMarkets) {
    if (reweMarkets.length >= 6) break;
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const marketId = sanitizeMarketId(obj.id ?? obj.wwIdent);
    if (!marketId || seenMarketIds.has(marketId)) continue;
    seenMarketIds.add(marketId);
    const addrObj = obj.address && typeof obj.address === 'object' ? (obj.address as Record<string, unknown>) : {};
    reweMarkets.push({
      marketId,
      name: String(obj.name ?? obj.companyName ?? 'REWE Markt').trim() || 'REWE Markt',
      street: String(addrObj.street ?? obj.street ?? '').trim(),
      postalCode: String(addrObj.postalCode ?? obj.postalCode ?? plz).trim() || plz,
      city: String(addrObj.city ?? obj.city ?? city).trim() || city,
    });
  }

  const result: LocationLookupResponse = {
    postalCode: plz,
    city,
    state,
    aldiRegion,
    reweMarkets,
  };

  if (city || reweMarkets.length > 0) {
    locationCache.set(plz, { value: result, cachedAt: Date.now() });
    pruneMap(locationCache);
  }
  return result;
}

function inferCategoryFromOpenFacts(
  sourceName: 'openfoodfacts' | 'openbeautyfacts' | 'openproductsfacts',
  title: string,
  categoriesTags: string[]
): { category: InventoryCategory; shelfLifeDays: number } {
  if (sourceName === 'openbeautyfacts') {
    return { category: 'Haushalt & Drogerie', shelfLifeDays: 365 };
  }
  const joined = `${title} ${categoriesTags.join(' ')}`.toLowerCase();
  if (
    /\b(cleaning|detergent|household|laundry|dishwasher|toilet-paper|cosmetic|shampoo|toothpaste|soap)\b/.test(
      joined
    )
  ) {
    return { category: 'Haushalt & Drogerie', shelfLifeDays: 365 };
  }
  if (sourceName === 'openproductsfacts') {
    return { category: 'Küche & Non-Food', shelfLifeDays: 365 };
  }
  if (
    /(frozen|ice-cream|gyoza|dumpling|tiefkühl|pizza|joghurt\s*eis|joghurteis|fruchteis|milcheis|speiseeis|eiscreme)/.test(
      joined
    )
  ) {
    return { category: 'Tiefkühl', shelfLifeDays: 90 };
  }
  if (
    /(asian|soy-sauce|sriracha|ramen|udon|miso|kimchi|gochujang|curry-paste|nori|panko|rice-noodles|fish-sauce|coconut-milk|teriyaki|sesame-oil|wasabi)/.test(
      joined
    )
  ) {
    return { category: 'Asia / Spezial', shelfLifeDays: 180 };
  }
  if (/(beverages|drinks|waters|sodas|juices|beers|wines|teas|soft-drinks)/.test(joined)) {
    return { category: 'Getränke', shelfLifeDays: 120 };
  }
  if (/(snacks|chocolates|biscuits|cookies|candies|chips|crisps|sweet-snacks)/.test(joined)) {
    return { category: 'Snacks & Süßes', shelfLifeDays: 90 };
  }
  if (
    /(dairies|cheeses|yogurts|milks|butters|meats|poultry|fishes|seafood|tofu|eggs|fresh-foods)/.test(
      joined
    )
  ) {
    return { category: 'Kühlung (Milch/Fleisch/Tofu)', shelfLifeDays: 10 };
  }
  if (/(fresh-vegetables|fresh-fruits|salads|mushrooms|herbs)/.test(joined)) {
    return { category: 'Frisch & Gemüse', shelfLifeDays: 6 };
  }
  if (/(breads|pastries|buns|tortillas|wraps|bakery)/.test(joined)) {
    return { category: 'Backwaren & Sonstiges', shelfLifeDays: 6 };
  }
  return { category: 'Trocken & Konserven', shelfLifeDays: 180 };
}

export async function lookupBarcodePreview(
  rawEan: string,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<BarcodeLookupResult> {
  const ean = normalizeEan(rawEan);
  if (!ean) {
    throw new Error('Bitte einen gültigen Barcode mit 8 bis 14 Ziffern eingeben oder scannen.');
  }

  const cached = barcodeCache.get(ean);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return cached.value;
  }

  for (const { source, host } of OPEN_FACTS_SOURCES) {
    const url = `https://${host}/api/v2/product/${encodeURIComponent(ean)}.json?lc=de&fields=${encodeURIComponent(OPEN_FACTS_FIELDS)}`;
    const data = await fetchJsonSafe(url, fetchImpl, 4500);
    if (!data || typeof data !== 'object') continue;
    const payload = data as Record<string, unknown>;
    if (Number(payload.status || 0) !== 1 || !payload.product || typeof payload.product !== 'object') {
      continue;
    }

    const prod = payload.product as Record<string, unknown>;
    const rawName = String(prod.product_name_de ?? prod.product_name ?? '').trim();
    const brand = String(prod.brands ?? '').split(',', 1)[0]?.trim().slice(0, 80) ?? '';
    if (!rawName && !brand) continue;

    let displayName = rawName;
    if (brand && !rawName.toLowerCase().includes(brand.toLowerCase())) {
      displayName = `${brand} ${rawName}`.trim();
    }
    displayName = (sanitizeProductName(displayName) || displayName).slice(0, 140);
    const quantity = String(prod.quantity ?? '').trim().slice(0, 60);
    const pkgTags = Array.isArray(prod.packaging_tags) ? prod.packaging_tags.map(String).join(' ') : '';
    const catTags = Array.isArray(prod.categories_tags_en) ? prod.categories_tags_en.map(String) : [];

    const { category, shelfLifeDays } = inferCategoryFromOpenFacts(source, displayName, catTags);
    const packaging = detectContainerKind(`${displayName} ${pkgTags} ${quantity}`, true);
    const rawImage = String(
      prod.image_front_url ?? prod.image_front_display_url ?? prod.image_front_small_url ?? ''
    ).trim();
    const safeExternal = rawImage ? extractSafeHttpUrl(rawImage) ?? '' : '';
    const proxiedImage =
      safeExternal && validatePhotoProxyUrl(safeExternal)
        ? `/api/photo-proxy?url=${encodeURIComponent(safeExternal)}`
        : safeExternal;

    const hit: BarcodeLookupResult = {
      found: true,
      ean,
      source,
      catalogId: null,
      name: displayName,
      brand,
      quantity,
      category,
      packaging,
      store: '',
      shelfLifeDays,
      imageUrl: proxiedImage,
      externalImageUrl: safeExternal,
      rawImagePath: '',
      verified: false,
      iconKey: resolveIngredientIconKey(displayName),
    };
    barcodeCache.set(ean, { value: hit, cachedAt: Date.now() });
    pruneMap(barcodeCache);
    return hit;
  }

  return {
    found: false,
    ean,
    source: 'none',
    catalogId: null,
    name: '',
    brand: '',
    quantity: '',
    category: 'Trocken & Konserven',
    packaging: '',
    store: '',
    shelfLifeDays: 14,
    imageUrl: '',
    rawImagePath: '',
    verified: false,
    iconKey: 'pan',
  };
}
