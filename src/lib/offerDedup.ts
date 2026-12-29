import { repairOfferCategory } from './categories';
import { resolveOfferAppRequirement } from './offerAppRequirement';
import type { OfferCategory, OfferSourceStatus, WeeklyOffer } from './types';

export interface OfferComparableRange {
  kind: 'weight_g' | 'volume_ml' | 'count_wl' | 'count_tab' | 'count_rolle' | 'count_stk';
  min: number;
  max: number;
  multipack: boolean;
}

const EMBEDDED_QTY_PACK_RE =
  /(?:^|\b)(?:\d+\s*[x×*]\s*)?\d+(?:[.,]\d+)?(?:\s*-\s*\d+(?:[.,]\d+)?)?\s*-?\s*(?:kg|g|gr|gramm|ml|cl|l|liter|wl|waschladungen|tabs?|rollen?|stück|stk\.?|er)(?:\s*-\s*(?:becher|packung|pckg|pack|beutel|dose|dosen|glas|gläser|flasche|flaschen|schale|netz|zellulosenetz|karton|tafel|riegel|tube))?(?=$|[^a-zäöüß0-9])/gi;

const ASSORTMENT_OR_PARENS_TAIL_RE =
  /(?:,\s*|\(\s*)(?:z\.?\s*b\.?|beispielsweise|u\.?\s*a\.?|versch\.?\s*sorten|verschiedene\s+sorten|div\.?\s*sorten|diverse\s+sorten|alle\s+sorten)\b.*$/gi;

const MULTIWORD_FILLER_RE =
  /\b(?:versch\.?|verschiedene|div\.?|diverse|alle|ausgewählte|weitere)\s+(?:sorten|geschmacksrichtungen|varianten)\b/gi;

const CANONICAL_FILLER_WORDS = new Set([
  'versch',
  'verschiedene',
  'div',
  'diverse',
  'sorten',
  'sorte',
  'aktion',
  'aktionspreis',
  'aktionspack',
  'preishit',
  'knüller',
  'knueller',
  'superknüller',
  'wochenknüller',
  'kracher',
  'angebot',
  'je',
  'ca',
  'zb',
  'ua',
  'becher',
  'packung',
  'pckg',
  'pack',
  'beutel',
  'dose',
  'dosen',
  'glas',
  'flasche',
  'flaschen',
  'schale',
  'netz',
  'zellulosenetz',
  'karton',
  'bundle',
  'tafel',
  'tube',
  'stück',
  'stk',
  'frisch',
  'frische',
  'frischer',
  'frisches',
  'original',
]);

const CANONICAL_OFFER_NAME_CACHE = new Map<string, string>();
const OFFER_RANGE_CACHE = new Map<string, OfferComparableRange | null>();

export function cleanOfferDisplayName(product: string): string {
  const tokens = (product || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (tokens.length <= 1) return tokens.join(' ');
  for (let n = 3; n >= 1; n -= 1) {
    let i = 0;
    while (i + 2 * n <= tokens.length) {
      let match = true;
      for (let k = 0; k < n; k += 1) {
        if (tokens[i + k].toLowerCase() !== tokens[i + n + k].toLowerCase()) {
          match = false;
          break;
        }
      }
      if (match) {
        tokens.splice(i + n, n);
      } else {
        i += 1;
      }
    }
  }
  return tokens.join(' ');
}

export function normalizeCanonicalOfferName(product: string): string {
  const rawKey = product || '';
  const cached = CANONICAL_OFFER_NAME_CACHE.get(rawKey);
  if (cached !== undefined) return cached;

  let text = rawKey
    .replace(/\u00ad/g, '')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[®™©*†‡]/g, '')
    .trim()
    .toLowerCase();

  if (!text) {
    if (CANONICAL_OFFER_NAME_CACHE.size >= 4000) CANONICAL_OFFER_NAME_CACHE.clear();
    CANONICAL_OFFER_NAME_CACHE.set(rawKey, '');
    return '';
  }

  text = text
    .replace(/\bmueller\b/g, 'müller')
    .replace(/\bsued\b/g, 'süd')
    .replace(/\bkueche\b/g, 'küche')
    .replace(/\bgemuese\b/g, 'gemüse')
    .replace(/\bfruechte\b/g, 'früchte')
    .replace(/\bsuess\b/g, 'süß');

  text = text.replace(ASSORTMENT_OR_PARENS_TAIL_RE, ' ');
  text = text.replace(MULTIWORD_FILLER_RE, ' ');
  text = text.replace(EMBEDDED_QTY_PACK_RE, ' ');

  const tokens = text
    .replace(/[^a-zäöüß0-9\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && !CANONICAL_FILLER_WORDS.has(t));

  const res = tokens.join(' ').trim();
  if (CANONICAL_OFFER_NAME_CACHE.size >= 4000) CANONICAL_OFFER_NAME_CACHE.clear();
  CANONICAL_OFFER_NAME_CACHE.set(rawKey, res);
  return res;
}

const RANGE_OR_SINGLE_QTY_RE =
  /(?:(\d+)\s*[x×*]\s*)?(\d+(?:[.,]\d+)?)(?:\s*-\s*(\d+(?:[.,]\d+)?))?\s*-?\s*(kg|g|gr|gramm|ml|cl|l|liter|wl|waschladungen|tabs?|rollen?|stück|stk\.?)\b/i;

export function parseOfferComparableRange(unit = '', product = ''): OfferComparableRange | null {
  const cacheKey = `${unit}\u0000${product}`;
  const cached = OFFER_RANGE_CACHE.get(cacheKey);
  if (cached !== undefined) return cached;

  const source = `${unit} ${product}`
    .replace(/\u00ad/g, '')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .trim();

  const match = source.match(RANGE_OR_SINGLE_QTY_RE);
  if (!match) {
    if (OFFER_RANGE_CACHE.size >= 4000) OFFER_RANGE_CACHE.clear();
    OFFER_RANGE_CACHE.set(cacheKey, null);
    return null;
  }

  const mult = match[1] ? Math.max(1, Number.parseInt(match[1], 10)) : 1;
  const lowRaw = Number.parseFloat(match[2].replace(',', '.'));
  const highRaw = match[3] ? Number.parseFloat(match[3].replace(',', '.')) : lowRaw;
  if (!Number.isFinite(lowRaw) || lowRaw <= 0 || !Number.isFinite(highRaw) || highRaw <= 0) {
    return null;
  }

  const low = Math.min(lowRaw, highRaw) * mult;
  const high = Math.max(lowRaw, highRaw) * mult;
  const u = match[4].toLowerCase().replace(/\.$/, '');
  const multipack = mult > 1;

  let parsedRange: OfferComparableRange | null = null;
  if (u === 'g' || u === 'gr' || u === 'gramm') {
    parsedRange = { kind: 'weight_g', min: low, max: high, multipack };
  } else if (u === 'kg') {
    parsedRange = { kind: 'weight_g', min: low * 1000, max: high * 1000, multipack };
  } else if (u === 'ml') {
    parsedRange = { kind: 'volume_ml', min: low, max: high, multipack };
  } else if (u === 'cl') {
    parsedRange = { kind: 'volume_ml', min: low * 10, max: high * 10, multipack };
  } else if (u === 'l' || u === 'liter') {
    parsedRange = { kind: 'volume_ml', min: low * 1000, max: high * 1000, multipack };
  } else if (u === 'wl' || u === 'waschladungen') {
    parsedRange = { kind: 'count_wl', min: low, max: high, multipack };
  } else if (u === 'tab' || u === 'tabs') {
    parsedRange = { kind: 'count_tab', min: low, max: high, multipack };
  } else if (u === 'rolle' || u === 'rollen') {
    parsedRange = { kind: 'count_rolle', min: low, max: high, multipack };
  } else if (u === 'stück' || u === 'stk') {
    parsedRange = !multipack && high <= 1 ? null : { kind: 'count_stk', min: low, max: high, multipack };
  }
  if (OFFER_RANGE_CACHE.size >= 4000) OFFER_RANGE_CACHE.clear();
  OFFER_RANGE_CACHE.set(cacheKey, parsedRange);
  return parsedRange;
}

export function areOfferSizesCompatible(
  a: OfferComparableRange | null,
  b: OfferComparableRange | null
): boolean {
  if (!a && !b) return true;
  if (!a) return !b!.multipack && !(b!.kind === 'count_stk' && b!.max >= 2);
  if (!b) return !a.multipack && !(a.kind === 'count_stk' && a.max >= 2);
  if (a.kind !== b.kind || a.multipack !== b.multipack) return false;
  // Ranges overlap or overlap closely
  if (Math.max(a.min, b.min) <= Math.min(a.max, b.max)) return true;
  const minVal = Math.min(a.min, b.min);
  const maxVal = Math.max(a.max, b.max);
  return maxVal / minVal <= 1.45;
}

export function computeOfferComparableUnitValue(
  price: number,
  range: OfferComparableRange | null
): { kind: OfferComparableRange['kind']; value: number } | null {
  if (!Number.isFinite(price) || price <= 0 || !range) return null;
  const mid = (range.min + range.max) / 2;
  if (mid <= 0) return null;
  if (range.kind === 'weight_g' || range.kind === 'volume_ml') {
    return { kind: range.kind, value: Math.round((price / (mid / 1000)) * 100) / 100 };
  }
  return { kind: range.kind, value: Math.round((price / mid) * 100) / 100 };
}

export function scoreOfferImageUrl(url?: string): number {
  const clean = (url || '').trim().toLowerCase();
  if (!clean) return 0;
  if (clean.includes('img.hit.de/')) return 4;
  if (clean.includes('mg2de.b-cdn.net/')) return clean.includes('large.webp') ? 3 : 2;
  if (clean.includes('content-media.bonial.biz/')) {
    return clean.endsWith('/main.jpg') || clean.includes('/main.jpg?') ? 1 : 2;
  }
  return 3;
}

function storeKey(store: string): string {
  return (store || '')
    .toLowerCase()
    .replace(/[^a-z0-9äöüß]+/g, ' ')
    .trim();
}

function getStoreFavoriteRank(store: string, favoriteSet: Set<string>): number {
  if (favoriteSet.size === 0) return 0;
  const key = storeKey(store);
  if (favoriteSet.has(key)) return 1;
  for (const fav of favoriteSet) {
    if (fav && (key.includes(fav) || fav.includes(key))) return 1;
  }
  return 0;
}

function pickPreferredOfferCandidate<T extends Omit<WeeklyOffer, 'id'> & { id?: string }>(
  current: T,
  candidate: T,
  currentRange: OfferComparableRange | null,
  candidateRange: OfferComparableRange | null,
  favoriteSet: Set<string>
): { winner: T; loser: T; winnerRange: OfferComparableRange | null } {
  // 1. Cheapest price always wins (with 0.005 tolerance for float equality)
  if (Math.abs(candidate.price - current.price) >= 0.005) {
    return candidate.price < current.price
      ? { winner: candidate, loser: current, winnerRange: candidateRange }
      : { winner: current, loser: candidate, winnerRange: currentRange };
  }

  // 2. Same price -> better normalized unit price wins (larger pack for the same euro!)
  const curUnit = computeOfferComparableUnitValue(current.price, currentRange);
  const candUnit = computeOfferComparableUnitValue(candidate.price, candidateRange);
  if (curUnit && candUnit && curUnit.kind === candUnit.kind && Math.abs(candUnit.value - curUnit.value) >= 0.01) {
    return candUnit.value < curUnit.value
      ? { winner: candidate, loser: current, winnerRange: candidateRange }
      : { winner: current, loser: candidate, winnerRange: currentRange };
  }

  // 3. Higher originalPrice (bigger discount) wins
  const curOrig = current.originalPrice ?? 0;
  const candOrig = candidate.originalPrice ?? 0;
  if (Math.abs(candOrig - curOrig) >= 0.01) {
    return candOrig > curOrig
      ? { winner: candidate, loser: current, winnerRange: candidateRange }
      : { winner: current, loser: candidate, winnerRange: currentRange };
  }

  // 3.5 Prefer non-app offer when price and unit price are tied
  const curReqApp = Boolean(resolveOfferAppRequirement(current)?.requiresApp);
  const candReqApp = Boolean(resolveOfferAppRequirement(candidate)?.requiresApp);
  if (curReqApp !== candReqApp) {
    return !candReqApp
      ? { winner: candidate, loser: current, winnerRange: candidateRange }
      : { winner: current, loser: candidate, winnerRange: currentRange };
  }

  // 4. Preferred / favorite store tie-breaker
  const curFav = getStoreFavoriteRank(current.store, favoriteSet);
  const candFav = getStoreFavoriteRank(candidate.store, favoriteSet);
  if (candFav !== curFav) {
    return candFav > curFav
      ? { winner: candidate, loser: current, winnerRange: candidateRange }
      : { winner: current, loser: candidate, winnerRange: currentRange };
  }

  // 5. Better metadata completeness (explicit unit, basePrice, image quality, validUntil)
  const metaScore = (o: T): number =>
    (o.unit.trim() ? 4 : 0) +
    (o.basePrice.trim() ? 2 : 0) +
    scoreOfferImageUrl(o.imageUrl) +
    (o.validUntil ? 1 : 0);

  const curMeta = metaScore(current);
  const candMeta = metaScore(candidate);
  if (candMeta !== curMeta) {
    return candMeta > curMeta
      ? { winner: candidate, loser: current, winnerRange: candidateRange }
      : { winner: current, loser: candidate, winnerRange: currentRange };
  }

  return { winner: current, loser: candidate, winnerRange: currentRange };
}

function mergeCompatibleOfferMetadata<T extends Omit<WeeklyOffer, 'id'> & { id?: string }>(
  winner: T,
  loser: T,
  sameStore: boolean
): T {
  const next: T = { ...winner };
  const samePrice = Math.abs(winner.price - loser.price) < 0.005;

  // Upgrade image if loser has a better photo (within same store always; cross-store when winner lacks one)
  const winnerImgScore = scoreOfferImageUrl(next.imageUrl);
  const loserImgScore = scoreOfferImageUrl(loser.imageUrl);
  if (loser.imageUrl && ((sameStore && loserImgScore > winnerImgScore) || (!next.imageUrl && loserImgScore > 0))) {
    next.imageUrl = loser.imageUrl;
  }

  // Fill missing unit when winner lacked one
  let unitChanged = false;
  if (!next.unit.trim() && loser.unit.trim()) {
    next.unit = loser.unit;
    unitChanged = true;
  }

  // Only inherit price-dependent metadata when prices match (or same store equal price)
  if (samePrice) {
    if (!next.basePrice.trim() && loser.basePrice.trim()) {
      next.basePrice = loser.basePrice;
    }
    if (!next.originalPrice && loser.originalPrice && loser.originalPrice > next.price) {
      next.originalPrice = loser.originalPrice;
    }
    if (!next.saleLabel && loser.saleLabel) {
      next.saleLabel = loser.saleLabel;
    }
    if (next.requiresApp) {
      if (!next.appProgram && loser.appProgram) next.appProgram = loser.appProgram;
      if (!next.nonAppPrice && loser.nonAppPrice && loser.nonAppPrice > next.price) {
        next.nonAppPrice = loser.nonAppPrice;
      }
    }
  }

  if (sameStore) {
    if (!next.validFrom && loser.validFrom) next.validFrom = loser.validFrom;
    if (!next.validUntil && loser.validUntil) next.validUntil = loser.validUntil;
  }

  // Re-run repairOfferCategory only when unit changed (otherwise prepared already repaired it)
  if (unitChanged) {
    next.offerCategory = repairOfferCategory({
      product: next.product,
      offerCategory: next.offerCategory as OfferCategory,
      unit: next.unit,
      note: next.note,
    });
  }

  return next;
}

export function deduplicateOffersCanonical<T extends Omit<WeeklyOffer, 'id'> & { id?: string }>(
  offers: T[],
  options?: {
    sameStoreOnly?: boolean;
    favoriteStores?: string[];
  }
): T[] {
  const sameStoreOnly = Boolean(options?.sameStoreOnly);
  const favoriteSet = new Set((options?.favoriteStores ?? []).map((s) => storeKey(s)).filter(Boolean));

  interface Cluster {
    offer: T;
    range: OfferComparableRange | null;
  }

  const buckets = new Map<string, Cluster[]>();
  const orderedClusters: Cluster[] = [];

  for (const raw of offers) {
    const cleanProduct = (raw.product || '').trim();
    if (!cleanProduct || !Number.isFinite(raw.price) || raw.price <= 0) continue;

    const repairedCategory = repairOfferCategory({
      product: cleanProduct,
      offerCategory: raw.offerCategory,
      unit: raw.unit,
      note: raw.note,
    });
    const prepared: T = {
      ...raw,
      product: cleanProduct,
      unit: (raw.unit || '').trim(),
      basePrice: (raw.basePrice || '').trim(),
      offerCategory: repairedCategory,
    };

    const canonicalName = normalizeCanonicalOfferName(cleanProduct) || cleanProduct.toLowerCase();
    const bucketKey = sameStoreOnly ? `${storeKey(prepared.store)}::${canonicalName}` : canonicalName;
    const range = parseOfferComparableRange(prepared.unit, cleanProduct);

    const bucket = buckets.get(bucketKey);
    if (!bucket) {
      const cluster: Cluster = { offer: prepared, range };
      buckets.set(bucketKey, [cluster]);
      orderedClusters.push(cluster);
      continue;
    }

    const matchCluster = bucket.find((c) => areOfferSizesCompatible(c.range, range));
    if (!matchCluster) {
      const cluster: Cluster = { offer: prepared, range };
      bucket.push(cluster);
      orderedClusters.push(cluster);
      continue;
    }

    const { winner, loser, winnerRange } = pickPreferredOfferCandidate(
      matchCluster.offer,
      prepared,
      matchCluster.range,
      range,
      favoriteSet
    );
    const sameStore = storeKey(winner.store) === storeKey(loser.store);
    matchCluster.offer = mergeCompatibleOfferMetadata(winner, loser, sameStore);
    matchCluster.range = winnerRange ?? matchCluster.range ?? range;
  }

  return orderedClusters.map((c) => c.offer);
}

export function deduplicateOffersCheapestAcrossStores(
  offers: WeeklyOffer[],
  favoriteStores: string[] = []
): WeeklyOffer[] {
  return deduplicateOffersCanonical(offers, {
    sameStoreOnly: false,
    favoriteStores,
  });
}

export function getOfferSourceStatusBadge(
  status?: OfferSourceStatus,
  options?: { compact?: boolean }
): { label: string; className: string } {
  const compact = Boolean(options?.compact);
  switch (status) {
    case 'ok':
      return {
        label: 'Online-Feed',
        className: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300',
      };
    case 'blocked':
      return {
        label: 'Bot-Schutz',
        className: 'bg-[#E66A6A]/15 border-[#E66A6A]/35 text-[#E66A6A]',
      };
    case 'js_only':
      return {
        label: 'JS-App / PDF',
        className: 'bg-[#E4B45C]/15 border-[#E4B45C]/35 text-[#E4B45C]',
      };
    case 'no_offers':
      return {
        label: compact ? 'Kein Feed' : 'Kein Online-Feed',
        className: 'bg-[#E4B45C]/15 border-[#E4B45C]/35 text-[#E4B45C]',
      };
    case 'limit_reached':
      return {
        label: 'Limit erreicht',
        className: 'bg-[#E4B45C]/15 border-[#E4B45C]/35 text-[#E4B45C]',
      };
    case 'unreachable':
      return {
        label: 'Nicht erreichbar',
        className: 'bg-[#E66A6A]/15 border-[#E66A6A]/35 text-[#E66A6A]',
      };
    case 'unsupported':
    default:
      return {
        label: compact ? 'Nur manuell' : 'Nur manuell / Scan',
        className: 'bg-[#F5EFF3]/10 border-[#F5EFF3]/20 text-[#CFC1CB]',
      };
  }
}
