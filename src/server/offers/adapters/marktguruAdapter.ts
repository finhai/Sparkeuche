import {
  cleanOfferDisplayName,
  computeDiscountPercent,
  computeNormalizedUnitPrice,
  deriveOfferCategory,
  resolveIngredientIconKey,
} from '../../../lib/domain';
import { detectOfferAppRequirement } from '../../../lib/offerAppRequirement';
import type { WeeklyOffer } from '../../../lib/types';
import { BROWSER_USER_AGENT, parsePriceNumber, safeFetchResponse } from '../http';
import type { AdapterFetchResult, OfferAdapterContext, OfferSourceAdapter } from '../types';

interface MarktguruKeys {
  clientKey: string;
  apiKey: string;
}

interface MarktguruAdvertiser {
  id: string;
  name: string;
}

const DEFAULT_CLIENT_KEY =
  process.env.MARKTGURU_CLIENT_KEY?.trim() || 'WU/RH+PMGDi+gkZer3WbMelt6zcYHSTytNB7VpTia90=';
const DEFAULT_API_KEY =
  process.env.MARKTGURU_API_KEY?.trim() || '8Kk+pmbf7TgJ9nVj2cXeA7P5zBGv8iuutVVMRfOfvNE=';

const MARKTGURU_PAGE_SIZE = 60;
const ADVERTISERS_TTL_MS = 30 * 60 * 1000;

let cachedWebKeys: MarktguruKeys | null = null;
const advertiserCache = new Map<string, { expiresAt: number; advertisers: MarktguruAdvertiser[] }>();

const STORE_ALIASES: Record<string, string[]> = {
  'aldi süd': ['aldi süd', 'aldi sued'],
  'aldi nord': ['aldi nord'],
  aldi: ['aldi'],
  penny: ['penny'],
  rewe: ['rewe', 'rewe center', 'rewe city', 'rewe dortmund', 'rewe petz'],
  edeka: ['edeka', 'e center', 'e-center', 'nah & gut', 'nah und gut'],
  marktkauf: ['marktkauf'],
  lidl: ['lidl'],
  kaufland: ['kaufland'],
  'netto marken-discount': ['netto marken-discount', 'netto marken discount'],
  netto: ['netto marken-discount', 'netto'],
  'netto (scottie)': ['netto mit dem scottie', 'netto scottie', 'netto aps'],
  norma: ['norma'],
  globus: ['globus', 'globus markthalle'],
  famila: ['famila'],
  tegut: ['tegut'],
  combi: ['combi'],
  hit: ['hit', 'hit markt', 'hit verbrauchermarkt'],
  'v-markt': ['v-markt', 'v markt'],
  simmel: ['simmel'],
  aez: ['aez'],
  'go asia': ['go asia', 'goasia', 'go-asia'],
  'vinh-loi': ['vinh-loi', 'vinh loi'],
  'heng long': ['heng long'],
  tains: ['tains'],
  'mix markt': ['mix markt', 'mix-markt', 'mixmarkt'],
  alnatura: ['alnatura'],
  "denn's biomarkt": ["denn's", 'denns', 'denn’s biomarkt'],
  'bio company': ['bio company', 'biocompany'],
  vollcorner: ['vollcorner'],
  basic: ['basic bio', 'basic'],
  dm: ['dm', 'dm-drogerie', 'dm drogerie'],
  rossmann: ['rossmann'],
  müller: ['müller', 'mueller', 'müller drogeriemarkt'],
  budni: ['budni', 'budnikowsky'],
  action: ['action'],
  'thomas philipps': ['thomas philipps'],
  tedi: ['tedi'],
  woolworth: ['woolworth'],
  metro: ['metro'],
  selgros: ['selgros'],
  picnic: ['picnic'],
  knuspr: ['knuspr'],
};

export function advertiserMatchesStore(store: string, advertiserName: string, searchQuery = ''): boolean {
  const sLow = (store || '').trim().toLowerCase();
  const aLow = (advertiserName || '').trim().toLowerCase();
  const qLow = (searchQuery || '').trim().toLowerCase();
  if (!aLow) return false;
  if (qLow && qLow.length >= 2 && aLow.includes(qLow)) return true;
  if (!sLow) return false;

  if (sLow === 'dm') {
    return aLow === 'dm' || aLow.includes('dm-drogerie') || aLow.includes('dm drogerie');
  }
  if (sLow === 'hit') {
    return (
      aLow === 'hit' ||
      aLow.startsWith('hit ') ||
      aLow.includes('hit markt') ||
      aLow.includes('hit verbrauchermarkt')
    );
  }
  if (sLow === 'netto marken-discount') {
    return aLow.includes('netto') && !aLow.includes('scottie') && !aLow.includes('aps');
  }
  if (sLow === 'netto (scottie)') {
    return aLow.includes('scottie') || aLow.includes('netto aps');
  }
  if (sLow === 'aldi süd') {
    return aLow.includes('aldi') && !aLow.includes('nord');
  }
  if (sLow === 'aldi nord') {
    return aLow.includes('aldi') && !aLow.includes('süd') && !aLow.includes('sued');
  }
  if (sLow === 'edeka') {
    if (aLow.includes('foodservice')) return false;
    return aLow === 'edeka' || aLow.startsWith('edeka ') || aLow.includes('e center') || aLow.includes('e-center');
  }
  if (sLow === 'rewe') {
    return aLow === 'rewe' || aLow.startsWith('rewe ');
  }
  if (sLow === 'globus') {
    if (aLow.includes('baumarkt')) return false;
    return aLow === 'globus' || aLow.startsWith('globus ');
  }
  const aliases = STORE_ALIASES[sLow] || [sLow];
  return aliases.some((alias) => aLow.includes(alias));
}

function getMarktguruKeys(): MarktguruKeys {
  const envClient = (process.env.MARKTGURU_CLIENT_KEY || '').trim();
  const envApi = (process.env.MARKTGURU_API_KEY || '').trim();
  if (envClient && envApi) {
    return { clientKey: envClient, apiKey: envApi };
  }
  if (cachedWebKeys) return cachedWebKeys;
  return { clientKey: DEFAULT_CLIENT_KEY, apiKey: DEFAULT_API_KEY };
}

function extractKeysFromText(text: string): MarktguruKeys | null {
  const ck = text.match(/["']?(?:clientKey|x-clientkey)["']?\s*[:=]\s*["']([A-Za-z0-9+/=_-]{16,96})["']/i);
  const ak = text.match(/["']?(?:apiKey|x-apikey)["']?\s*[:=]\s*["']([A-Za-z0-9+/=_-]{16,96})["']/i);
  if (ck?.[1] && ak?.[1]) {
    return { clientKey: ck[1].trim(), apiKey: ak[1].trim() };
  }
  return null;
}

async function refreshMarktguruKeys(signal?: AbortSignal): Promise<MarktguruKeys | null> {
  try {
    const res = await safeFetchResponse(
      'https://www.marktguru.de/',
      {
        'User-Agent': BROWSER_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'de-DE,de;q=0.9',
      },
      8000,
      signal
    );
    if (res.status !== 200 || !res.text) return null;
    const direct = extractKeysFromText(res.text);
    if (direct) {
      cachedWebKeys = direct;
      return direct;
    }
    const scriptMatches = Array.from(res.text.matchAll(/<script[^>]+src=["']([^"']+\.js(?:\?[^"']*)?)["']/gi));
    const scriptUrls = scriptMatches
      .map((m) => new URL(m[1], res.finalUrl).toString())
      .filter((u) => u.startsWith('https://'))
      .slice(0, 4);
    for (const scriptUrl of scriptUrls) {
      const sRes = await safeFetchResponse(
        scriptUrl,
        { 'User-Agent': BROWSER_USER_AGENT, Accept: '*/*' },
        8000,
        signal
      );
      if (sRes.status === 200 && sRes.text) {
        const found = extractKeysFromText(sRes.text);
        if (found) {
          cachedWebKeys = found;
          return found;
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

function buildMarktguruHeaders(keys: MarktguruKeys): Record<string, string> {
  return {
    'User-Agent': BROWSER_USER_AGENT,
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
    Origin: 'https://www.marktguru.de',
    Referer: 'https://www.marktguru.de/',
    'x-clientkey': keys.clientKey,
    'x-apikey': keys.apiKey,
  };
}

async function fetchMarktguruJson(
  url: string,
  signal?: AbortSignal
): Promise<{ status: number; data: Record<string, unknown> | null; error: string }> {
  let keys = getMarktguruKeys();
  let res = await safeFetchResponse(url, buildMarktguruHeaders(keys), 9000, signal);
  if (res.status === 401 || res.status === 403) {
    const refreshed = await refreshMarktguruKeys(signal);
    if (refreshed) {
      keys = refreshed;
      res = await safeFetchResponse(url, buildMarktguruHeaders(keys), 9000, signal);
    }
  }
  if (res.status < 200 || res.status >= 300) {
    return { status: res.status, data: null, error: `HTTP ${res.status}` };
  }
  try {
    const parsed = JSON.parse(res.text) as Record<string, unknown>;
    return { status: res.status, data: parsed, error: '' };
  } catch {
    return { status: res.status, data: null, error: 'Ungültiges JSON' };
  }
}

async function getMarktguruAdvertisers(
  zipCode: string,
  signal?: AbortSignal
): Promise<{ advertisers: MarktguruAdvertiser[]; status: number; error: string }> {
  const cached = advertiserCache.get(zipCode);
  if (cached && cached.expiresAt > Date.now()) {
    return { advertisers: cached.advertisers, status: 200, error: '' };
  }
  const advertisers: MarktguruAdvertiser[] = [];
  const seenIds = new Set<string>();
  let lastStatus = 200;
  let lastError = '';
  for (let offset = 0; offset < 500; offset += 100) {
    if (signal?.aborted) break;
    const params = new URLSearchParams({
      as: 'web',
      zipCode,
      limit: '100',
      offset: String(offset),
    });
    const { status, data, error } = await fetchMarktguruJson(
      `https://api.marktguru.de/api/v1/advertisers?${params.toString()}`,
      signal
    );
    lastStatus = status;
    if (!data) {
      if (error) lastError = `Marktguru: ${error}`;
      break;
    }
    const results = Array.isArray(data.results) ? data.results : [];
    for (const raw of results) {
      if (!raw || typeof raw !== 'object') continue;
      const rec = raw as Record<string, unknown>;
      if (rec.type !== 'retailer') continue;
      const id = String(rec.id || '').trim();
      const nested = rec.data && typeof rec.data === 'object' ? (rec.data as Record<string, unknown>) : {};
      const name = String(nested.name || '').trim();
      if (!id || !name || seenIds.has(id)) continue;
      seenIds.add(id);
      advertisers.push({ id, name });
    }
    if (results.length < 100) break;
  }
  if (advertisers.length > 0) {
    advertiserCache.set(zipCode, {
      expiresAt: Date.now() + ADVERTISERS_TTL_MS,
      advertisers,
    });
  }
  return { advertisers, status: lastStatus, error: lastError };
}

export function normalizeMarktguruOffer(
  raw: Record<string, unknown>,
  store: string,
  weekKey: string
): Omit<WeeklyOffer, 'id'> | null {
  const brandObj = raw.brand && typeof raw.brand === 'object' ? (raw.brand as Record<string, unknown>) : null;
  const prodObj = raw.product && typeof raw.product === 'object' ? (raw.product as Record<string, unknown>) : null;
  const rawBrand = String(brandObj?.name || '').trim();
  const brand = /^(?:thisisnobrand\d*|nobrand\d*|no\s*brand|ohne\s*marke|keine\s*marke|unbekannt)$/i.test(
    rawBrand
  )
    ? ''
    : rawBrand;
  const prodName = String(prodObj?.name || '').trim();
  const desc = String(raw.description || '').trim();
  const baseTitle = prodName || desc;
  if (!baseTitle) return null;

  const rawCombined =
    brand && !baseTitle.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${baseTitle}` : baseTitle;
  const product = cleanOfferDisplayName(rawCombined);
  const price = parsePriceNumber(raw.price);
  if (price <= 0) return null;

  const qty = typeof raw.quantity === 'number' ? raw.quantity : 0;
  const unitRaw = raw.unit;
  const unitShort =
    typeof unitRaw === 'string'
      ? unitRaw.trim()
      : unitRaw && typeof unitRaw === 'object'
        ? String((unitRaw as Record<string, unknown>).shortName || '').trim()
        : '';
  let unit = '';
  if (qty > 0 && unitShort) {
    const qtyLabel = Number.isInteger(qty) ? String(qty) : String(qty).replace('.', ',');
    unit = `${qtyLabel} ${unitShort}`;
  } else if (unitShort) {
    unit = unitShort;
  }

  let originalPrice: number | undefined;
  for (const key of ['oldPrice', 'originalPrice', 'regularPrice', 'strikePrice']) {
    const cand = parsePriceNumber(raw[key]);
    if (cand > price) {
      originalPrice = cand;
      break;
    }
  }

  let basePrice = '';
  const refPrice = raw.referencePrice;
  if (typeof refPrice === 'number' && refPrice > 0 && unitShort) {
    basePrice = `${refPrice.toFixed(2).replace('.', ',')} €/${unitShort}`;
  } else {
    basePrice = computeNormalizedUnitPrice(price, unit, product)?.label || '';
  }

  const validDates = Array.isArray(raw.validityDates) ? raw.validityDates : [];
  const firstDate =
    validDates[0] && typeof validDates[0] === 'object' ? (validDates[0] as Record<string, unknown>) : {};
  const validFrom = String(firstDate.from || '').slice(0, 10) || undefined;
  const validUntil = String(firstDate.to || '').slice(0, 10);

  let saleLabel = '';
  const discPct = computeDiscountPercent(price, originalPrice);
  if (discPct >= 5) {
    saleLabel = `-${discPct}%`;
  } else {
    const rawBadge = String(raw.badge || raw.promotionLabel || '').trim();
    if (rawBadge) saleLabel = rawBadge.slice(0, 40);
  }

  const categories = Array.isArray(raw.categories) ? raw.categories : [];
  const catNames = categories
    .map((c) => (c && typeof c === 'object' ? String((c as Record<string, unknown>).name || '').trim() : ''))
    .filter(Boolean);
  if (/\b(?:alleinfuttermittel|ergänzungsfuttermittel)\b/i.test(desc)) {
    catNames.push('Alleinfuttermittel');
  }
  const rawCat = catNames.join(' > ');

  let imageUrl = '';
  let hasExplicitZeroImages = false;
  if (raw.images && !Array.isArray(raw.images) && typeof raw.images === 'object') {
    const cnt = (raw.images as Record<string, unknown>).count;
    if (typeof cnt === 'number' && cnt <= 0) {
      hasExplicitZeroImages = true;
    }
  }
  const images = Array.isArray(raw.images) ? raw.images : [];
  if (images.length > 0) {
    const firstImg = images[0];
    if (typeof firstImg === 'string' && firstImg.startsWith('http')) {
      imageUrl = firstImg.trim();
    } else if (firstImg && typeof firstImg === 'object') {
      const imgObj = firstImg as Record<string, unknown>;
      for (const k of ['large', 'medium', 'url', 'small']) {
        const v = String(imgObj[k] || '').trim();
        if (v.startsWith('http')) {
          imageUrl = v;
          break;
        }
      }
    }
  }
  if (!imageUrl && !hasExplicitZeroImages && raw.id !== undefined && /^\d+$/.test(String(raw.id).trim())) {
    imageUrl = `https://mg2de.b-cdn.net/api/v1/offers/${String(raw.id).trim()}/images/default/0/large.webp`;
  }

  const extraCond = [
    desc,
    raw.badge,
    raw.promotionLabel,
    raw.conditions,
    raw.disclaimer,
    raw.footnote,
    raw.priceInfo,
    raw.note,
    raw.loyaltyProgram,
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.replace(/\s+/g, ' ').trim())
    .join(' · ');
  const appReq = detectOfferAppRequirement({
    store,
    product,
    saleLabel: saleLabel || undefined,
    description: desc,
    conditions: extraCond,
  });
  const note = appReq && extraCond ? extraCond.slice(0, 160) : undefined;

  return {
    store,
    product: product.slice(0, 140),
    price,
    originalPrice,
    unit: unit.slice(0, 60),
    basePrice,
    validFrom,
    validUntil,
    saleLabel: saleLabel || undefined,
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
    imageUrl: imageUrl || undefined,
  };
}

export const marktguruAdapter: OfferSourceAdapter = {
  id: 'marktguru',
  label: 'Marktguru API',
  supports() {
    return true;
  },
  async fetch(ctx: OfferAdapterContext): Promise<AdapterFetchResult> {
    try {
      const { advertisers, status: advStatus, error: advErr } = await getMarktguruAdvertisers(
        ctx.zipCode,
        ctx.signal
      );
      if (advertisers.length === 0) {
        return {
          sourceId: 'marktguru',
          sourceLabel: 'Marktguru API',
          offers: [],
          pagesFetched: 0,
          status: advStatus === 401 || advStatus === 403 || advStatus === 429 ? 'blocked' : 'unreachable',
          reason: advErr || 'Marktguru derzeit nicht erreichbar.',
        };
      }

      const searchQ = ctx.customConfig?.searchQuery || '';
      const matching = advertisers.filter((a) => advertiserMatchesStore(ctx.store, a.name, searchQ));
      matching.sort((a, b) => {
        const aExact = a.name.trim().toLowerCase() === ctx.store.trim().toLowerCase() ? 0 : 1;
        const bExact = b.name.trim().toLowerCase() === ctx.store.trim().toLowerCase() ? 0 : 1;
        return aExact - bExact || a.name.length - b.name.length;
      });

      if (matching.length === 0) {
        return {
          sourceId: 'marktguru',
          sourceLabel: 'Marktguru API',
          offers: [],
          pagesFetched: 0,
          status: 'unsupported',
          reason: `Kein passender Händler-Feed für „${ctx.store}“ in PLZ ${ctx.zipCode}.`,
        };
      }

      const collected: Omit<WeeklyOffer, 'id'>[] = [];
      const seenOfferIds = new Set<string>();
      let pagesFetched = 0;
      let truncated = false;
      let lastErr = '';
      let lastStatus = 200;

      for (const adv of matching.slice(0, 3)) {
        if (collected.length >= ctx.cap || ctx.signal?.aborted) break;
        let offset = 0;
        while (collected.length < ctx.cap) {
          if (ctx.signal?.aborted) break;
          const params = new URLSearchParams({
            as: 'web',
            zipCode: ctx.zipCode,
            advertiserId: adv.id,
            limit: String(Math.min(MARKTGURU_PAGE_SIZE, ctx.cap)),
            offset: String(offset),
          });
          const { status, data, error } = await fetchMarktguruJson(
            `https://api.marktguru.de/api/v1/offers?${params.toString()}`,
            ctx.signal
          );
          lastStatus = status;
          if (!data) {
            if (error) lastErr = `Marktguru: ${error}`;
            break;
          }
          const results = Array.isArray(data.results) ? data.results : [];
          if (results.length === 0) break;
          pagesFetched += 1;

          for (const item of results) {
            if (!item || typeof item !== 'object') continue;
            const rec = item as Record<string, unknown>;
            const oid = String(rec.id || '').trim();
            if (oid && seenOfferIds.has(oid)) continue;
            if (oid) seenOfferIds.add(oid);
            const normalized = normalizeMarktguruOffer(rec, ctx.store, ctx.weekKey);
            if (normalized) {
              collected.push(normalized);
              if (collected.length >= ctx.cap) {
                truncated = true;
                break;
              }
            }
          }

          offset += results.length;
          const totalResults = typeof data.totalResults === 'number' ? data.totalResults : 0;
          if (totalResults > 0 && offset >= totalResults) break;
          if (results.length < MARKTGURU_PAGE_SIZE) break;
        }
      }

      if (collected.length > 0) {
        return {
          sourceId: 'marktguru',
          sourceLabel: 'Marktguru API',
          offers: collected,
          pagesFetched,
          truncated,
          status: 'ok',
        };
      }

      if (lastStatus === 401 || lastStatus === 403 || lastStatus === 429) {
        return {
          sourceId: 'marktguru',
          sourceLabel: 'Marktguru API',
          offers: [],
          pagesFetched,
          status: 'blocked',
          reason: lastErr || `Marktguru HTTP ${lastStatus}`,
        };
      }

      return {
        sourceId: 'marktguru',
        sourceLabel: 'Marktguru API',
        offers: [],
        pagesFetched,
        status: lastErr ? 'unreachable' : 'no_offers',
        reason: lastErr || `Für „${ctx.store}“ sind in PLZ ${ctx.zipCode} aktuell 0 Online-Angebote gelistet.`,
      };
    } catch (err) {
      return {
        sourceId: 'marktguru',
        sourceLabel: 'Marktguru API',
        offers: [],
        pagesFetched: 0,
        status: 'unreachable',
        reason: err instanceof Error ? err.message : 'Marktguru nicht erreichbar.',
      };
    }
  },
};
