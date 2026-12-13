import crypto from 'node:crypto';
import type {
  OfferFetchReport,
  OfferProbeResult,
  OfferSourceStatus,
  OfferStoreReport,
  WeeklyOffer,
} from '../../lib/types';
import {
  getIsoWeekKey,
  MAX_CUSTOM_STORES,
  MAX_STORES_PER_REQUEST,
} from './http';
import { getRegisteredOfferAdapters } from './registry';
import type { AdapterFetchResult, CustomStoreInput, OfferAdapterContext } from './types';

export interface FetchOffersDirectOptions {
  stores?: string[];
  postalCode?: string;
  reweMarketId?: string;
  customStores?: CustomStoreInput[];
  bulk?: boolean;
  forceRefresh?: boolean;
  signal?: AbortSignal;
}

export interface FetchOffersDirectResult {
  offers: WeeklyOffer[];
  report: OfferFetchReport;
}

export interface ProbeOfferSourceOptions {
  store: string;
  flyerUrl?: string;
  searchQuery?: string;
  postalCode?: string;
  signal?: AbortSignal;
}

const STORE_OFFERS_TTL_MS = 10 * 60 * 1000;
const PROBE_RATE_WINDOW_MS = 60 * 1000;
const MAX_PROBES_PER_WINDOW = 20;
const PROBE_SAMPLE_LIMIT = 5;
const PROBE_PARSE_CAP = 100;

const DEFAULT_FALLBACK_STORES = [
  'Penny',
  'Aldi Süd',
  'Lidl',
  'Kaufland',
  'Edeka',
  'Netto Marken-Discount',
  'dm',
  'Rossmann',
];

const storeOffersCache = new Map<
  string,
  { expiresAt: number; offers: WeeklyOffer[]; report: OfferStoreReport }
>();

const probeTimestamps: number[] = [];

const STATUS_PRIORITY: Record<OfferSourceStatus, number> = {
  ok: 6,
  blocked: 5,
  js_only: 4,
  no_offers: 3,
  unreachable: 2,
  limit_reached: 1,
  unsupported: 0,
};

function hashKeyPart(value: string): string {
  if (!value) return 'none';
  return crypto.createHash('sha1').update(value).digest('hex').slice(0, 10);
}

function buildOfferId(store: string, weekKey: string, idx: number, product: string): string {
  const slug = `${store}-${product}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  return `off-${weekKey}-${slug}-${idx}`;
}

function scoreOfferImageUrl(url?: string): number {
  const clean = (url || '').trim().toLowerCase();
  if (!clean) return 0;
  if (clean.includes('img.hit.de/')) return 4;
  if (clean.includes('mg2de.b-cdn.net/')) return clean.includes('large.webp') ? 3 : 2;
  if (clean.includes('content-media.bonial.biz/')) {
    return clean.endsWith('/main.jpg') || clean.includes('/main.jpg?') ? 1 : 2;
  }
  return 3;
}

export function deduplicateStoreOffers(
  rawOffers: Omit<WeeklyOffer, 'id'>[],
  store: string,
  weekKey: string,
  cap = 900
): WeeklyOffer[] {
  const deduped: WeeklyOffer[] = [];
  const indexByKey = new Map<string, number>();
  const bestImageByItemPrice = new Map<string, string>();

  for (const raw of rawOffers) {
    const product = raw.product.trim();
    if (!product || raw.price <= 0) continue;
    const itemPriceKey = `${raw.store.toLowerCase()}::${product.toLowerCase()}::${raw.price.toFixed(2)}`;
    if (scoreOfferImageUrl(raw.imageUrl) > scoreOfferImageUrl(bestImageByItemPrice.get(itemPriceKey))) {
      if (raw.imageUrl) bestImageByItemPrice.set(itemPriceKey, raw.imageUrl);
    }
    const key = `${itemPriceKey}::${raw.unit.toLowerCase()}`;
    const existingIdx = indexByKey.get(key);
    if (existingIdx !== undefined) {
      const existing = deduped[existingIdx];
      if (raw.imageUrl && scoreOfferImageUrl(raw.imageUrl) > scoreOfferImageUrl(existing.imageUrl)) {
        existing.imageUrl = raw.imageUrl;
      }
      if (!existing.basePrice && raw.basePrice) existing.basePrice = raw.basePrice;
      if (!existing.validFrom && raw.validFrom) existing.validFrom = raw.validFrom;
      if (!existing.validUntil && raw.validUntil) existing.validUntil = raw.validUntil;
      if (!existing.saleLabel && raw.saleLabel) existing.saleLabel = raw.saleLabel;
      if (!existing.originalPrice && raw.originalPrice && raw.originalPrice > existing.price) {
        existing.originalPrice = raw.originalPrice;
      }
      continue;
    }
    if (deduped.length >= cap) break;
    indexByKey.set(key, deduped.length);
    deduped.push({
      ...raw,
      id: buildOfferId(store, weekKey, deduped.length, product),
    });
  }

  for (const entry of deduped) {
    const itemPriceKey = `${entry.store.toLowerCase()}::${entry.product.toLowerCase()}::${entry.price.toFixed(2)}`;
    const best = bestImageByItemPrice.get(itemPriceKey);
    if (best && scoreOfferImageUrl(best) > scoreOfferImageUrl(entry.imageUrl)) {
      entry.imageUrl = best;
    }
  }

  return deduped;
}

function pickPrimaryStatus(results: AdapterFetchResult[]): OfferSourceStatus {
  if (results.length === 0) return 'unsupported';
  // Prefer custom URL failure over generic Marktguru unsupported when user supplied a URL
  const customResult = results.find((r) => r.sourceId === 'custom_url');
  if (customResult && customResult.status !== 'ok') {
    const anyOk = results.some((r) => r.sourceId !== 'custom_url' && r.status === 'ok');
    if (!anyOk && customResult.status !== 'unsupported') {
      return customResult.status;
    }
  }
  let best = results[0].status;
  for (const r of results) {
    if (STATUS_PRIORITY[r.status] > STATUS_PRIORITY[best]) {
      best = r.status;
    }
  }
  return best;
}

function buildCapabilityHint(status: OfferSourceStatus, rawReason: string): string {
  if (rawReason) return rawReason;
  switch (status) {
    case 'blocked':
      return 'Website blockiert automatische Abrufe (Bot-Schutz) — Angebote per Bon-/Prospekt-Scan oder manuell pflegen.';
    case 'js_only':
      return 'Seite lädt Angebote nur per JavaScript/PDF — bitte im Inbox-Tab scannen oder manuell ergänzen.';
    case 'no_offers':
      return 'Kein maschinenlesbarer Angebots-Feed für diese PLZ/Woche gefunden.';
    case 'limit_reached':
      return `Abruflimit erreicht (max. ${MAX_STORES_PER_REQUEST} Märkte pro Anfrage bzw. ${MAX_CUSTOM_STORES} eigene Märkte).`;
    case 'unreachable':
      return 'Angebotsquelle derzeit nicht erreichbar.';
    default:
      return 'Kein automatischer Online-Prospekt verfügbar — eigene URL hinterlegen, scannen oder manuell eintragen.';
  }
}

async function runAdaptersForStore(ctx: OfferAdapterContext): Promise<{
  results: AdapterFetchResult[];
  rawOffers: Omit<WeeklyOffer, 'id'>[];
  sourcesUsed: string[];
  pagesFetched: number;
  truncated: boolean;
}> {
  const matchingAdapters = getRegisteredOfferAdapters().filter((adapter) => adapter.supports(ctx));
  const settled = await Promise.all(
    matchingAdapters.map((adapter) =>
      adapter.fetch(ctx).catch((err): AdapterFetchResult => ({
        sourceId: adapter.id,
        sourceLabel: adapter.label,
        status: 'unreachable',
        offers: [],
        pagesFetched: 0,
        reason: err instanceof Error ? err.message : 'Angebotsquelle derzeit nicht erreichbar.',
      }))
    )
  );

  const results: AdapterFetchResult[] = [];
  const rawOffers: Omit<WeeklyOffer, 'id'>[] = [];
  const sourcesUsed: string[] = [];
  let pagesFetched = 0;
  let truncated = false;

  for (const res of settled) {
    results.push(res);
    pagesFetched += res.pagesFetched;
    truncated = truncated || Boolean(res.truncated);
    if (res.offers.length > 0) {
      rawOffers.push(...res.offers);
      sourcesUsed.push(res.sourceLabel);
    }
  }

  return { results, rawOffers, sourcesUsed, pagesFetched, truncated };
}

export async function fetchWeeklyOffersDeterministic(
  options: FetchOffersDirectOptions = {}
): Promise<FetchOffersDirectResult> {
  const weekKey = getIsoWeekKey();
  const rawPlz = (options.postalCode || '').trim();
  const zipCode = /^\d{5}$/.test(rawPlz) ? rawPlz : '85635';

  const requested = (options.stores || []).map((s) => s.trim()).filter(Boolean);
  const storeList: string[] = [];
  const overflowStores: string[] = [];
  const seenStoreKeys = new Set<string>();

  for (const name of requested.length > 0 ? requested : DEFAULT_FALLBACK_STORES) {
    const key = name.toLowerCase();
    if (!seenStoreKeys.has(key)) {
      seenStoreKeys.add(key);
      if (storeList.length < MAX_STORES_PER_REQUEST) {
        storeList.push(name);
      } else {
        overflowStores.push(name);
      }
    }
  }

  const bulk = Boolean(options.bulk);
  const capPerStore = bulk ? 350 : 900;

  const customMap = new Map<string, CustomStoreInput>();
  for (const cs of (options.customStores || []).slice(0, MAX_CUSTOM_STORES)) {
    if (cs.name?.trim()) {
      customMap.set(cs.name.trim().toLowerCase(), {
        name: cs.name.trim(),
        flyerUrl: cs.flyerUrl?.trim() || '',
        searchQuery: cs.searchQuery?.trim() || '',
      });
    }
  }

  const allOffers: WeeklyOffer[] = [];
  const storeReports: OfferStoreReport[] = [];
  const errors: string[] = [];

  for (const store of storeList) {
    if (options.signal?.aborted) {
      errors.push('Abruf vorzeitig abgebrochen.');
      break;
    }

    const customCfg = customMap.get(store.toLowerCase());
    const marketSig =
      store.trim().toLowerCase() === 'rewe' && options.reweMarketId
        ? options.reweMarketId.replace(/\D+/g, '').slice(0, 12) || 'default'
        : 'default';
    const cfgSignature = customCfg
      ? hashKeyPart(`${customCfg.flyerUrl || ''}::${customCfg.searchQuery || ''}`)
      : marketSig;
    const cacheKey = `${weekKey}::${zipCode}::${store.toLowerCase()}::${capPerStore}::${cfgSignature}`;

    const cached = !options.forceRefresh ? storeOffersCache.get(cacheKey) : undefined;
    if (cached && cached.expiresAt > Date.now()) {
      allOffers.push(...cached.offers);
      storeReports.push(cached.report);
      continue;
    }

    const { results, rawOffers, sourcesUsed, pagesFetched, truncated } = await runAdaptersForStore({
      store,
      zipCode,
      reweMarketId: options.reweMarketId,
      weekKey,
      cap: capPerStore,
      customConfig: customCfg,
      signal: options.signal,
    });

    const deduped = deduplicateStoreOffers(rawOffers, store, weekKey, capPerStore);
    const isGoAsia = store.trim().toLowerCase().replace(/[^a-z]/g, '') === 'goasia';
    const overallStatus: OfferSourceStatus =
      deduped.length > 0
        ? 'ok'
        : isGoAsia && pickPrimaryStatus(results) === 'unsupported'
          ? 'blocked'
          : pickPrimaryStatus(results);

    const failureReasons = Array.from(
      new Set(
        results
          .filter((r) => r.status !== 'ok' && r.reason)
          .sort((a, b) => STATUS_PRIORITY[b.status] - STATUS_PRIORITY[a.status])
          .map((r) => r.reason!)
      )
    );

    const goAsiaHint =
      isGoAsia && deduped.length === 0 && overallStatus === 'blocked'
        ? 'Go Asia blockiert Direktabrufe per Cloudflare — Angebote bitte per Prospekt-/Bon-Scan oder manuell pflegen.'
        : '';
    const primaryHint = goAsiaHint || buildCapabilityHint(overallStatus, failureReasons[0] || '');
    const isHardError = deduped.length === 0 && (overallStatus === 'unreachable' || (overallStatus === 'blocked' && Boolean(customCfg?.flyerUrl)));

    const errMsg = isHardError ? primaryHint.slice(0, 200) : '';
    const note =
      deduped.length === 0
        ? isHardError
          ? ''
          : primaryHint
        : truncated || deduped.length >= capPerStore
          ? `Auf ${capPerStore} Angebote pro Markt begrenzt.`
          : '';

    const storeRep: OfferStoreReport = {
      store,
      rawCount: rawOffers.length,
      savedCount: deduped.length,
      sourcesUsed,
      pagesFetched,
      imagesCached: deduped.filter((o) => Boolean(o.imageUrl)).length,
      truncated: truncated || deduped.length >= capPerStore,
      status: overallStatus,
      error: errMsg,
      note,
    };

    if (errMsg) {
      errors.push(`${store}: ${errMsg}`);
    }
    if (deduped.length > 0) {
      storeOffersCache.set(cacheKey, {
        expiresAt: Date.now() + STORE_OFFERS_TTL_MS,
        offers: deduped,
        report: storeRep,
      });
      allOffers.push(...deduped);
    }
    storeReports.push(storeRep);
  }

  for (const skipped of overflowStores) {
    const msg = `Maximal ${MAX_STORES_PER_REQUEST} Märkte pro Abruf-Anfrage erlaubt.`;
    storeReports.push({
      store: skipped,
      rawCount: 0,
      savedCount: 0,
      sourcesUsed: [],
      pagesFetched: 0,
      imagesCached: 0,
      truncated: false,
      status: 'limit_reached',
      error: '',
      note: msg,
    });
  }

  return {
    offers: allOffers,
    report: {
      week_key: weekKey,
      fetchedAt: new Date().toISOString(),
      total: allOffers.length,
      cached_images: allOffers.filter((o) => Boolean(o.imageUrl)).length,
      errors,
      storeReports,
    },
  };
}

export async function probeOfferSource(
  options: ProbeOfferSourceOptions
): Promise<OfferProbeResult> {
  const store = (options.store || '').trim().slice(0, 60);
  if (store.length < 2) {
    return {
      store: store || 'Unbekannt',
      status: 'unsupported',
      sourceLabel: 'Eingabe',
      offerCount: 0,
      sampleOffers: [],
      message: 'Bitte einen Marktnamen (mind. 2 Zeichen) angeben.',
    };
  }

  const now = Date.now();
  while (probeTimestamps.length > 0 && now - probeTimestamps[0] > PROBE_RATE_WINDOW_MS) {
    probeTimestamps.shift();
  }
  if (probeTimestamps.length >= MAX_PROBES_PER_WINDOW) {
    return {
      store,
      status: 'limit_reached',
      sourceLabel: 'Rate-Limit',
      offerCount: 0,
      sampleOffers: [],
      message: 'Zu viele Quellenprüfungen in kurzer Zeit — bitte ca. 1 Minute warten.',
    };
  }
  probeTimestamps.push(now);

  const weekKey = getIsoWeekKey();
  const rawPlz = (options.postalCode || '').trim();
  const zipCode = /^\d{5}$/.test(rawPlz) ? rawPlz : '85635';
  const flyerUrl = (options.flyerUrl || '').trim();
  const searchQuery = (options.searchQuery || '').trim();

  const { results, rawOffers, sourcesUsed } = await runAdaptersForStore({
    store,
    zipCode,
    weekKey,
    cap: PROBE_PARSE_CAP,
    customConfig: { name: store, flyerUrl, searchQuery },
    signal: options.signal,
  });

  const deduped = deduplicateStoreOffers(rawOffers, store, weekKey, PROBE_PARSE_CAP);
  if (deduped.length > 0) {
    const sourceLabel = sourcesUsed.join(' + ') || 'Strukturierte Quelle';
    return {
      store,
      status: 'ok',
      sourceLabel,
      offerCount: deduped.length,
      sampleOffers: deduped.slice(0, PROBE_SAMPLE_LIMIT),
      message: `${deduped.length}${deduped.length >= PROBE_PARSE_CAP ? '+' : ''} strukturierte Angebote über ${sourceLabel} gefunden.`,
    };
  }

  const isGoAsia = store.trim().toLowerCase().replace(/[^a-z]/g, '') === 'goasia';
  const rawStatus = pickPrimaryStatus(results);
  const status = isGoAsia && rawStatus === 'unsupported' ? 'blocked' : rawStatus;
  const bestReason =
    isGoAsia && status === 'blocked'
      ? 'Go Asia blockiert Direktabrufe per Cloudflare — Angebote bitte per Prospekt-/Bon-Scan oder manuell pflegen.'
      : results
          .filter((r) => r.reason)
          .sort((a, b) => STATUS_PRIORITY[b.status] - STATUS_PRIORITY[a.status])[0]?.reason;

  return {
    store,
    status,
    sourceLabel:
      isGoAsia && status === 'blocked'
        ? 'Cloudflare-Schutz'
        : results[0]?.sourceLabel || 'Keine aktive Online-Quelle',
    offerCount: 0,
    sampleOffers: [],
    message: buildCapabilityHint(status, bestReason || ''),
  };
}
