import {
  areOfferSizesCompatible,
  cleanOfferDisplayName,
  computeOfferComparableUnitValue,
  normalizeCanonicalOfferName,
  parseOfferComparableRange,
  scoreOfferImageUrl,
  type OfferComparableRange,
} from './offerDedup';
import { resolveOfferAppRequirement } from './offerAppRequirement';
import type { WeeklyOffer } from './types';

export interface GroupedOfferAlternative {
  offer: WeeklyOffer;
  priceDiffEur: number;
  isTiedCheapest: boolean;
  unitPriceValue?: number;
}

export interface GroupedOfferEntry {
  groupKey: string;
  canonicalName: string;
  displayProductName: string;
  primary: WeeklyOffer;
  tiedCheapestStores: string[];
  allOffers: WeeklyOffer[];
  /** Unique cheapest offer per competing store/market (excluding primary offer id). */
  otherMarkets: GroupedOfferAlternative[];
  /** Distinct store count represented inside this product group. */
  storeCount: number;
  minPriceEur: number;
  maxPriceEur: number;
  savingsSpreadEur: number;
  primaryUnitValue?: number;
}

const GENERIC_SINGLE_TOKENS = new Set([
  'bio',
  'classic',
  'natur',
  'mix',
  'salat',
  'käse',
  'kaese',
  'wurst',
  'brot',
  'saft',
  'wasser',
  'chips',
  'kaffee',
  'tee',
  'bier',
  'wein',
  'öl',
  'oel',
  'obst',
  'gemüse',
  'gemuese',
  'snack',
]);

function normalizeStoreKey(store: string): string {
  return (store || '')
    .toLowerCase()
    .replace(/[^a-z0-9äöüß]+/g, ' ')
    .trim();
}

function getStoreFavoriteRank(store: string, favoriteSet: Set<string>): number {
  if (favoriteSet.size === 0) return 0;
  const key = normalizeStoreKey(store);
  if (favoriteSet.has(key)) return 1;
  for (const fav of favoriteSet) {
    if (fav && (key.includes(fav) || fav.includes(key))) return 1;
  }
  return 0;
}

function buildGroupCanonicalKey(offer: WeeklyOffer): { key: string; allowCrossMerge: boolean } {
  const canonical = normalizeCanonicalOfferName(offer.product);
  if (!canonical || canonical.length < 3) {
    return { key: `id::${offer.id}`, allowCrossMerge: false };
  }
  const tokens = canonical.split(' ').filter(Boolean);
  // Avoid merging vague 1-word generic labels like "Mix" or "Bio" across unrelated items
  if (tokens.length === 1 && GENERIC_SINGLE_TOKENS.has(tokens[0])) {
    const cleanProd = offer.product.trim().toLowerCase();
    return { key: `generic::${offer.offerCategory}::${cleanProd}`, allowCrossMerge: true };
  }
  return { key: `${offer.offerCategory}::${canonical}`, allowCrossMerge: true };
}

function compareOfferRank(
  a: { offer: WeeklyOffer; range: OfferComparableRange | null },
  b: { offer: WeeklyOffer; range: OfferComparableRange | null },
  favoriteSet: Set<string>
): number {
  // 1. Cheapest price first (0.005€ tolerance for tie detection)
  if (Math.abs(a.offer.price - b.offer.price) >= 0.005) {
    return a.offer.price - b.offer.price;
  }
  // 2. Better normalized unit price (larger pack for same price)
  const ua = computeOfferComparableUnitValue(a.offer.price, a.range);
  const ub = computeOfferComparableUnitValue(b.offer.price, b.range);
  if (ua && ub && ua.kind === ub.kind && Math.abs(ua.value - ub.value) >= 0.01) {
    return ua.value - ub.value;
  }
  // 2.5 Prefer non-app offer when price and unit price are equal
  const ra = Boolean(resolveOfferAppRequirement(a.offer)?.requiresApp);
  const rb = Boolean(resolveOfferAppRequirement(b.offer)?.requiresApp);
  if (ra !== rb) return ra ? 1 : -1;
  // 3. Favorite store tie-breaker
  const fa = getStoreFavoriteRank(a.offer.store, favoriteSet);
  const fb = getStoreFavoriteRank(b.offer.store, favoriteSet);
  if (fa !== fb) return fb - fa;
  // 4. Better image / unit metadata
  const ma =
    (a.offer.unit.trim() ? 4 : 0) +
    (a.offer.basePrice.trim() ? 2 : 0) +
    scoreOfferImageUrl(a.offer.imageUrl);
  const mb =
    (b.offer.unit.trim() ? 4 : 0) +
    (b.offer.basePrice.trim() ? 2 : 0) +
    scoreOfferImageUrl(b.offer.imageUrl);
  if (ma !== mb) return mb - ma;
  return a.offer.store.localeCompare(b.offer.store, 'de');
}

/**
 * Groups identical/equivalent offers across all supermarkets so the UI initially shows
 * only the cheapest option (and any tied cheapest store names), with competing markets
 * tucked into an expandable dropdown sorted by price.
 */
export function groupOffersAcrossMarkets(
  offers: WeeklyOffer[],
  options?: { favoriteStores?: string[] }
): GroupedOfferEntry[] {
  const favoriteSet = new Set(
    (options?.favoriteStores ?? []).map((s) => normalizeStoreKey(s)).filter(Boolean)
  );

  interface Cluster {
    key: string;
    canonicalName: string;
    members: Array<{ offer: WeeklyOffer; range: OfferComparableRange | null }>;
  }

  const buckets = new Map<string, Cluster[]>();
  const orderedClusters: Cluster[] = [];

  for (const offer of offers) {
    if (!offer || !offer.product?.trim() || !Number.isFinite(offer.price) || offer.price <= 0) {
      continue;
    }
    const { key, allowCrossMerge } = buildGroupCanonicalKey(offer);
    const range = parseOfferComparableRange(offer.unit, offer.product);
    const canonicalName = normalizeCanonicalOfferName(offer.product) || offer.product.trim().toLowerCase();

    if (!allowCrossMerge) {
      const cluster: Cluster = { key, canonicalName, members: [{ offer, range }] };
      orderedClusters.push(cluster);
      continue;
    }

    const bucket = buckets.get(key);
    if (!bucket) {
      const cluster: Cluster = { key, canonicalName, members: [{ offer, range }] };
      buckets.set(key, [cluster]);
      orderedClusters.push(cluster);
      continue;
    }

    const match = bucket.find((c) => areOfferSizesCompatible(c.members[0].range, range));
    if (match) {
      match.members.push({ offer, range });
    } else {
      const variantKey = `${key}::${bucket.length}`;
      const cluster: Cluster = { key: variantKey, canonicalName, members: [{ offer, range }] };
      bucket.push(cluster);
      orderedClusters.push(cluster);
    }
  }

  return orderedClusters.map((cluster) => {
    const sorted = [...cluster.members].sort((a, b) => compareOfferRank(a, b, favoriteSet));
    const best = sorted[0];
    const bestPrice = best.offer.price;
    const bestUnit = computeOfferComparableUnitValue(best.offer.price, best.range);

    // Enrich primary display image if another member has a higher-resolution photo and primary lacks one
    let primaryOffer = best.offer;
    if (!primaryOffer.imageUrl) {
      const withBestImg = [...sorted]
        .filter((m) => Boolean(m.offer.imageUrl))
        .sort((a, b) => scoreOfferImageUrl(b.offer.imageUrl) - scoreOfferImageUrl(a.offer.imageUrl))[0];
      if (withBestImg?.offer.imageUrl) {
        primaryOffer = { ...primaryOffer, imageUrl: withBestImg.offer.imageUrl };
      }
    }

    // Collect distinct store names that tie at the cheapest price
    const tiedStoreKeys = new Set<string>();
    const tiedCheapestStores: string[] = [];
    for (const m of sorted) {
      if (Math.abs(m.offer.price - bestPrice) < 0.005) {
        const sk = normalizeStoreKey(m.offer.store);
        if (!tiedStoreKeys.has(sk)) {
          tiedStoreKeys.add(sk);
          tiedCheapestStores.push(m.offer.store);
        }
      }
    }

    // Deduplicate competing markets: show the cheapest entry per competing store in the dropdown
    const primaryStoreKey = normalizeStoreKey(primaryOffer.store);
    const seenOtherStores = new Set<string>([primaryStoreKey]);
    const otherMarkets: GroupedOfferAlternative[] = [];
    for (const m of sorted.slice(1)) {
      const sk = normalizeStoreKey(m.offer.store);
      if (seenOtherStores.has(sk)) continue;
      seenOtherStores.add(sk);
      const u = computeOfferComparableUnitValue(m.offer.price, m.range);
      otherMarkets.push({
        offer: m.offer,
        priceDiffEur: Math.round((m.offer.price - bestPrice) * 100) / 100,
        isTiedCheapest: Math.abs(m.offer.price - bestPrice) < 0.005,
        unitPriceValue: u?.value,
      });
    }

    const distinctStoreSet = new Set(sorted.map((m) => normalizeStoreKey(m.offer.store)));
    const maxPriceEur = Math.max(...sorted.map((m) => m.offer.price));
    const savingsSpreadEur = Math.round((maxPriceEur - bestPrice) * 100) / 100;

    return {
      groupKey: cluster.key,
      canonicalName: cluster.canonicalName,
      displayProductName: cleanOfferDisplayName(primaryOffer.product),
      primary: primaryOffer,
      tiedCheapestStores,
      allOffers: sorted.map((m) => m.offer),
      otherMarkets,
      storeCount: distinctStoreSet.size,
      minPriceEur: bestPrice,
      maxPriceEur,
      savingsSpreadEur,
      primaryUnitValue: bestUnit?.value,
    };
  });
}

/**
 * Formats the primary store label including tied cheapest markets (e.g. "Lidl & Aldi Süd").
 */
export function formatGroupedStoreSummary(entry: GroupedOfferEntry): string {
  if (entry.tiedCheapestStores.length <= 1) return entry.primary.store;
  if (entry.tiedCheapestStores.length === 2) {
    return `${entry.tiedCheapestStores[0]} & ${entry.tiedCheapestStores[1]}`;
  }
  return `${entry.tiedCheapestStores[0]} & ${entry.tiedCheapestStores.length - 1} weitere`;
}
