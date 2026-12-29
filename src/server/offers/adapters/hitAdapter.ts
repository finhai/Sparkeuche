import { deriveOfferCategory, resolveIngredientIconKey, storeMatches } from '../../../lib/domain';
import { detectOfferAppRequirement } from '../../../lib/offerAppRequirement';
import type { WeeklyOffer } from '../../../lib/types';
import {
  BROWSER_USER_AGENT,
  decodeHtmlEntities,
  parsePriceNumber,
  safeFetchResponse,
} from '../http';
import type { AdapterFetchResult, OfferAdapterContext, OfferSourceAdapter } from '../types';

const HIT_STORES_TTL_MS = 12 * 60 * 60 * 1000;
const PLZ_DIGIT_COORDS: Record<string, { lat: number; lng: number }> = {
  '0': { lat: 51.0504, lng: 13.7373 },
  '1': { lat: 52.52, lng: 13.405 },
  '2': { lat: 53.5511, lng: 9.9937 },
  '3': { lat: 52.3759, lng: 9.732 },
  '4': { lat: 51.2277, lng: 6.7735 },
  '5': { lat: 50.9375, lng: 6.9603 },
  '6': { lat: 50.1109, lng: 8.6821 },
  '7': { lat: 48.7758, lng: 9.1829 },
  '8': { lat: 48.1351, lng: 11.582 },
  '9': { lat: 49.4521, lng: 11.0767 },
};

interface HitStore {
  url: string;
  zip: string;
  lat: number;
  lng: number;
}

let cachedHitStores: { expiresAt: number; stores: HitStore[] } | null = null;
const geoCache = new Map<string, { expiresAt: number; coords: { lat: number; lng: number } }>();

function hitHeaders(): Record<string, string> {
  return {
    'User-Agent': BROWSER_USER_AGENT,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
    Referer: 'https://www.hit.de/',
  };
}

async function geocodePlz(zipCode: string, signal?: AbortSignal): Promise<{ lat: number; lng: number }> {
  const clean = /^\d{5}$/.test(zipCode.trim()) ? zipCode.trim() : '85635';
  const cached = geoCache.get(clean);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.coords;
  }
  try {
    const res = await safeFetchResponse(
      `https://photon.komoot.io/api/?q=${encodeURIComponent(`${clean} Deutschland`)}&limit=1`,
      { 'User-Agent': 'SparKueche/1.0', Accept: 'application/json' },
      4500,
      signal
    );
    if (res.status >= 200 && res.status < 300 && res.text) {
      const parsed = JSON.parse(res.text) as {
        features?: Array<{ geometry?: { coordinates?: number[] } }>;
      };
      const coords = parsed.features?.[0]?.geometry?.coordinates;
      if (Array.isArray(coords) && coords.length >= 2) {
        const lng = Number(coords[0]);
        const lat = Number(coords[1]);
        if (lat >= 46 && lat <= 56 && lng >= 5 && lng <= 16) {
          const out = { lat, lng };
          geoCache.set(clean, { expiresAt: Date.now() + 24 * 60 * 60 * 1000, coords: out });
          return out;
        }
      }
    }
  } catch {
    // Fallback below
  }
  return PLZ_DIGIT_COORDS[clean[0]] ?? PLZ_DIGIT_COORDS['8'];
}

async function loadHitStores(signal?: AbortSignal): Promise<HitStore[]> {
  if (cachedHitStores && cachedHitStores.expiresAt > Date.now()) {
    return cachedHitStores.stores;
  }
  const res = await safeFetchResponse(
    'https://www.hit.de/maerkte',
    hitHeaders(),
    10000,
    signal,
    6 * 1024 * 1024
  );
  if (res.status !== 200 || !res.text) {
    return [];
  }
  const match = res.text.match(/data-stores="([^"]+)"/i);
  if (!match?.[1]) return [];
  const raw = JSON.parse(decodeHtmlEntities(match[1])) as Array<Record<string, unknown>>;
  if (!Array.isArray(raw)) return [];
  const stores: HitStore[] = [];
  for (const item of raw) {
    const url = typeof item.url === 'string' ? item.url.trim().replace(/\/+$/, '') : '';
    if (!url.startsWith('https://www.hit.de/')) continue;
    const loc = (item.location ?? {}) as Record<string, unknown>;
    const lat = Number(loc.latitude);
    const lng = Number(loc.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    stores.push({
      url,
      zip: typeof item.zip === 'string' ? item.zip.trim() : '',
      lat,
      lng,
    });
  }
  if (stores.length > 0) {
    cachedHitStores = { expiresAt: Date.now() + HIT_STORES_TTL_MS, stores };
  }
  return stores;
}

function splitHitText(rawText: string): { unit: string; basePrice: string; note: string } {
  let unit = '';
  let basePrice = '';
  const notes: string[] = [];
  const lines = (rawText || '')
    .split(/\r?\n/)
    .map((ln) => ln.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  for (const rawLine of lines) {
    let line = rawLine;
    const bpMatch = line.match(
      /\(\s*(\d+(?:[.,]\d+)?\s*(?:kg|g|l|ml|wl|stk\.?|stück))\s*=\s*(\d+(?:[.,]\d+)?)\s*(?:€|eur)?\s*\)/i
    );
    if (bpMatch) {
      if (!basePrice) {
        const ref = bpMatch[1].replace(/\s+/g, '');
        const val = parsePriceNumber(bpMatch[2]);
        if (val > 0) {
          const formatted = val.toFixed(2).replace('.', ',');
          basePrice = /^1[^\d]/.test(ref) ? `${formatted} €/${ref.slice(1)}` : `${formatted} € / ${ref}`;
        }
      }
      line = `${line.slice(0, bpMatch.index ?? 0)} ${line.slice((bpMatch.index ?? 0) + bpMatch[0].length)}`.trim();
      if (!line) continue;
    }
    if (
      !unit &&
      /\b\d+(?:[.,]\d+)?\s*(?:x\s*\d+(?:[.,]\d+)?\s*)?(?:kg|g|mg|l|ml|cl|stk\.?|stück|pack(?:ung)?|beutel|dose|flasche|glas|becher|schale|netz|bund|kasten|kiste|rollen|tabs|wl)\b/i.test(
        line
      )
    ) {
      unit = line.slice(0, 60);
    } else if (!unit && line.length <= 28 && /\d/.test(line)) {
      unit = line.slice(0, 60);
    } else {
      notes.push(line);
    }
  }
  return { unit, basePrice: basePrice.slice(0, 80), note: notes.join(' · ').slice(0, 240) };
}

export function parseHitAngeboteHtml(
  htmlText: string,
  store: string,
  weekKey: string,
  baseUrl: string,
  cap = 900
): Omit<WeeklyOffer, 'id'>[] {
  const out: Omit<WeeklyOffer, 'id'>[] = [];
  const seenIds = new Set<string>();
  const cardRe = /<a\b[^>]+href=["'](https:\/\/www\.hit\.de\/angebot\/\d+[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;

  for (const match of htmlText.matchAll(cardRe)) {
    if (out.length >= cap) break;
    const block = match[2] ?? '';
    const dlMatch = block.match(/data-leaflet="([^"]+)"/i);
    if (!dlMatch?.[1]) continue;

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(decodeHtmlEntities(dlMatch[1])) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (!payload || typeof payload !== 'object') continue;

    const lid = String(payload.id ?? '').trim();
    if (lid && seenIds.has(lid)) continue;
    if (lid) seenIds.add(lid);

    const product = decodeHtmlEntities(String(payload.headline ?? ''))
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140);
    if (product.length < 2) continue;

    const priceTag = (payload.priceTag ?? {}) as Record<string, unknown>;
    let price = parsePriceNumber(payload.price);
    if (price <= 0 && priceTag.priceEuro !== undefined && priceTag.priceCent !== undefined) {
      price = parsePriceNumber(`${priceTag.priceEuro}.${priceTag.priceCent}`);
    }
    if (price <= 0 || price > 5000) continue;

    let originalPrice: number | undefined;
    if (payload.stringBeforePriceIsStrikethrough && payload.stringBeforePrice) {
      const cand = parsePriceNumber(String(payload.stringBeforePrice));
      if (cand > price) originalPrice = cand;
    }
    if (originalPrice === undefined && priceTag.priceStrikeThroughText) {
      const cand = parsePriceNumber(String(priceTag.priceStrikeThroughText));
      if (cand > price) originalPrice = cand;
    }
    if (originalPrice === undefined) {
      for (const txt of [String(priceTag.badgeBelowText ?? ''), String(payload.stringBelowPrice ?? '')]) {
        if (/preis|uvp|vorwoche/i.test(txt)) {
          const cand = parsePriceNumber(txt);
          if (cand > price) {
            originalPrice = cand;
            break;
          }
        }
      }
    }

    const { unit, basePrice, note } = splitHitText(String(payload.text ?? payload.overview ?? ''));
    const catObj = (payload.category ?? {}) as Record<string, unknown>;
    const rawCat = typeof catObj.name === 'string' ? catObj.name : '';

    let imageUrl = '';
    const imgMatch = block.match(/<img\b[^>]+src=["']([^"']+)["']/i);
    if (imgMatch?.[1]) {
      try {
        const resolved = new URL(decodeHtmlEntities(imgMatch[1].trim()), baseUrl).toString();
        if (resolved.startsWith('http://') || resolved.startsWith('https://')) {
          imageUrl = resolved;
        }
      } catch {
        imageUrl = '';
      }
    }

    let saleLabel = '';
    if (originalPrice !== undefined && originalPrice > price) {
      const pct = Math.round((1 - price / originalPrice) * 100);
      if (pct >= 1 && pct <= 95) saleLabel = `-${pct}%`;
    }
    if (!saleLabel) {
      const badge = String(payload.badgeText ?? priceTag.badgeText ?? '').trim();
      if (badge && !/^aktion!?$/i.test(badge)) saleLabel = badge.slice(0, 60);
    }

    const extraCond = [
      String(priceTag.badgeText ?? ''),
      String(priceTag.badgeBelowText ?? ''),
      String(payload.badgeText ?? ''),
      String(payload.stringBeforePrice ?? ''),
      String(payload.stringBelowPrice ?? ''),
      note,
    ]
      .filter((v) => v.trim().length > 0)
      .join(' · ');
    const appReq = detectOfferAppRequirement({
      store,
      product,
      saleLabel: saleLabel || undefined,
      note: note || undefined,
      conditions: extraCond,
    });

    out.push({
      store,
      product,
      price,
      ...(originalPrice !== undefined ? { originalPrice } : {}),
      unit,
      basePrice,
      validFrom: String(payload.validFrom ?? '').slice(0, 10) || undefined,
      validUntil: String(payload.validTo ?? '').slice(0, 10),
      saleLabel: saleLabel || undefined,
      note: note || undefined,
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
      imageUrl: imageUrl || undefined,
      iconKey: resolveIngredientIconKey(product),
    });
  }

  return out;
}

export const hitAdapter: OfferSourceAdapter = {
  id: 'hit_direct',
  label: 'HIT direkt',
  supports(ctx: OfferAdapterContext): boolean {
    return storeMatches(ctx.store, 'Hit');
  },
  async fetch(ctx: OfferAdapterContext): Promise<AdapterFetchResult> {
    try {
      const stores = await loadHitStores(ctx.signal);
      if (stores.length === 0) {
        return {
          sourceId: 'hit_direct',
          sourceLabel: 'HIT direkt',
          offers: [],
          pagesFetched: 0,
          status: 'no_offers',
          reason: 'HIT direkt: Keine Filialen gefunden.',
        };
      }
      const cleanZip = (ctx.zipCode || '85635').trim();
      let nearest = stores.find((s) => s.zip === cleanZip);
      if (!nearest) {
        const coords = await geocodePlz(cleanZip, ctx.signal);
        const cosLat = Math.cos((coords.lat * Math.PI) / 180);
        nearest = stores.reduce((best, cand) => {
          const dCand = Math.hypot(cand.lat - coords.lat, (cand.lng - coords.lng) * cosLat);
          const dBest = Math.hypot(best.lat - coords.lat, (best.lng - coords.lng) * cosLat);
          return dCand < dBest ? cand : best;
        }, stores[0]);
      }
      const targetUrl = `${nearest.url}/angebote`;
      const res = await safeFetchResponse(targetUrl, hitHeaders(), 15000, ctx.signal, 12 * 1024 * 1024);
      if (res.status !== 200 || !res.text) {
        return {
          sourceId: 'hit_direct',
          sourceLabel: 'HIT direkt',
          offers: [],
          pagesFetched: 0,
          status: 'unreachable',
          reason: `HIT direkt: HTTP ${res.status}`,
        };
      }
      const offers = parseHitAngeboteHtml(res.text, ctx.store, ctx.weekKey, res.finalUrl || targetUrl, ctx.cap);
      return {
        sourceId: 'hit_direct',
        sourceLabel: 'HIT direkt',
        offers,
        pagesFetched: 1,
        truncated: offers.length >= ctx.cap,
        status: offers.length > 0 ? 'ok' : 'no_offers',
        reason: offers.length > 0 ? undefined : 'HIT direkt: Keine Angebotskarten gefunden.',
      };
    } catch (err) {
      return {
        sourceId: 'hit_direct',
        sourceLabel: 'HIT direkt',
        offers: [],
        pagesFetched: 0,
        status: 'unreachable',
        reason: err instanceof Error ? err.message : 'HIT direkt nicht erreichbar.',
      };
    }
  },
};
