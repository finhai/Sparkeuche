import {
  applyPackagingTagToName,
  brandsShareFamily,
  cleanOffBrandLabel,
  detectContainerKind,
  detectKnownBrands,
  findMatchingStudioPhotos,
  getPackagingLabel,
  isNonFoodDrugstoreOrPetText,
  isNonFoodLightingOrHardwareText,
  resolveIngredientIconKey,
  resolveProductPhotoUrl,
  sanitizeAmountLabel,
  sanitizeProductName,
  scorePhotoCandidate,
  stripStoreLinePrefix,
} from './domain';
import {
  findLocalCatalogMatch,
  normalizeEan,
  searchLocalCatalog,
  upsertLocalCatalogEntry,
} from './localCatalog';
import type {
  InventoryItem,
  PackagingKind,
  PhotoCandidate,
  WeeklyOffer,
} from './types';

export interface SearchPhotoOptions {
  packaging?: PackagingKind;
  ean?: string;
  category?: string;
  localOnlyStrict?: boolean;
  excludeExternalImageEnrichment?: boolean;
  existingOffers?: WeeklyOffer[];
  fetchImpl?: typeof fetch;
  forceRefresh?: boolean;
}

export interface AutoPhotoResult {
  imageUrl?: string;
  iconKey: string;
  ean?: string;
  photoVerified: boolean;
  source: 'catalog' | 'offer_db' | 'openfoodfacts' | 'openbeautyfacts' | 'wikipedia' | 'studio';
}

interface OffProductRaw {
  code?: string;
  product_name?: string;
  product_name_de?: string;
  brands?: string | string[];
  brands_tags?: string[];
  countries_tags?: string[];
  categories_tags?: string[];
  packaging?: string;
  quantity?: string;
  image_front_small_url?: string;
  image_front_url?: string;
  image_url?: string;
}

const PROXYABLE_REMOTE_HOSTS = new Set<string>([
  'images.openfoodfacts.org',
  'static.openfoodfacts.org',
  'images.openbeautyfacts.org',
  'static.openbeautyfacts.org',
  'images.openproductsfacts.org',
  'static.openproductsfacts.org',
  'upload.wikimedia.org',
  'de.wikipedia.org',
  'en.wikipedia.org',
  'products.dm-static.com',
  'www.themealdb.com',
]);

export function resolveBrowserImageSrc(url?: string | null): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('/product-photos/') ||
    trimmed.startsWith('/api/photo-proxy') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }
  if (typeof window === 'undefined') return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' && PROXYABLE_REMOTE_HOSTS.has(parsed.hostname.toLowerCase())) {
      return `/api/photo-proxy?url=${encodeURIComponent(parsed.toString())}`;
    }
  } catch {
    // Keep original string
  }
  return trimmed;
}

const _STOCK_OR_ABSTRACT_TOKENS = [
  '.svg',
  'shutterstock',
  'istockphoto',
  'alamy',
  'gettyimages',
  'dreamstime',
  '123rf',
  'depositphotos',
  'vecteezy',
  'freepik',
  'pngtree',
  'pngwing',
  'clipart',
  'vector',
  'cartoon',
  'illustration',
  'wappen',
  'coat_of_arms',
  'favicon',
  'logo',
  'flag_of',
];

function isSafeHttpImageUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/product-photos/') || trimmed.startsWith('data:image/')) {
    return true;
  }
  const low = trimmed.toLowerCase();
  if (_STOCK_OR_ABSTRACT_TOKENS.some((tok) => low.includes(tok))) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function tokenMatchScore(a: string, b: string): number {
  const norm = (s: string) => s.toLowerCase().replace(/[\u2010-\u2015\u2212]/g, '-');
  const toksA = norm(a)
    .split(/[^a-zäöüß0-9]+/)
    .filter((t) => t.length >= 3);
  const bLow = norm(b);
  if (toksA.length === 0) return 0;
  const hits = toksA.filter((t) => {
    if (bLow.includes(t)) return true;
    const stem = t.length >= 6 ? t.slice(0, t.length - 1) : '';
    return stem.length >= 5 && bLow.includes(stem);
  }).length;
  return hits / toksA.length;
}

const _hostCooldownUntil = new Map<string, number>();

async function fetchJsonWithTimeout(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs = 6500
): Promise<Record<string, unknown> | null> {
  let hostKey = '';
  try {
    hostKey = new URL(url).hostname.toLowerCase();
  } catch {
    hostKey = '';
  }
  if (hostKey && (_hostCooldownUntil.get(hostKey) ?? 0) > Date.now()) {
    return null;
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller !== null ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (res.status === 429 || res.status === 503 || res.status === 401 || res.status === 403) {
      if (hostKey && url.includes('/cgi/search.pl')) {
        _hostCooldownUntil.set(hostKey, Date.now() + 120_000);
      }
      return null;
    }
    if (!res.ok) return null;
    const contentType = (res.headers?.get?.('content-type') || '').toLowerCase();
    if (contentType && (contentType.includes('text/html') || contentType.includes('application/xhtml'))) {
      if (hostKey && url.includes('/cgi/search.pl')) {
        _hostCooldownUntil.set(hostKey, Date.now() + 120_000);
      }
      return null;
    }
    const data = (await res.json()) as unknown;
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const _QUERY_QUALIFIER_RE =
  /\b(?:fix|fettreduziert(?:e|er|es|en)?|fettarme?[rns]?|vollfett|halbfett|light|fein(?:e|es|er|en)?|kernig(?:e|es|er|en)?|zart(?:e|es|er|en)?|extra|bio|classic|klassik|klassisch(?:e|er|es)?|original|flüssig(?:e|es|er|en)?|ungesüßt(?:e|er|es)?|gezuckert(?:e|er|es)?|sofort|instant|gemahlen(?:e|er|es)?|blätter|blatt|haltbar(?:e|er|es)?|frisch(?:e|er|es|en)?|natur(?:trüb)?|cremig(?:e|er|es)?|mild(?:e|er|es)?|jung(?:e|er|es)?|alt(?:e|er|es)?|mittelalt(?:e|er|es)?|geräuchert(?:e|er|es)?|festkochend(?:e|er|es)?|mehligkochend(?:e|er|es)?|vorwiegend|deutsche(?:r|s|n)?|gelb(?:e|er|es)?|rot(?:e|er|es)?|braun(?:e|er|es)?|weiß(?:e|er|es)?|grün(?:e|er|es)?|elstar|gala|braeburn|scheiben|stück|vollkorn|magerstufe|type\s*\d+|mittelscharf|scharf|edelsüß|gekörnt)\b|\b\d+(?:[.,]\d+)?\s*%/gi;

const _DE_SYNONYM_RULES: ReadonlyArray<[RegExp, string]> = [
  [/\bhafermilch\b/gi, 'Haferdrink'],
  [/\bsojamilch\b/gi, 'Sojadrink'],
  [/\bmandelmilch\b/gi, 'Mandeldrink'],
  [/\bmarkenbutter\b/gi, 'Butter'],
  [/\bspeisekartoffeln?\b/gi, 'Kartoffel'],
  [/\bspeisezwiebeln?\b|\bzwiebeln\b/gi, 'Zwiebel'],
  [/\bzitronen\b/gi, 'Zitrone'],
  [/\bäpfel\b/gi, 'Apfel'],
  [/\bbananen\b/gi, 'Banane'],
  [/\bmöhren\b|\bkarotten\b/gi, 'Karotte'],
  [/\bstrauchtomaten\b|\bcherrytomaten\b|\brispentomaten\b/gi, 'Tomate'],
  [/\bsalatgurke\b/gi, 'Gurke'],
  [/\bchampignons\b/gi, 'Champignon'],
  [/\bfreilandeier\b|\bbio-?eier\b/gi, 'Eier'],
  [/\bhähnchenbrustfilet\b/gi, 'Hähnchenbrust'],
  [/\bspeisequark\b/gi, 'Quark'],
  [/\bnaturjoghurt\b/gi, 'Joghurt'],
];

function buildFoodSearchFallbacks(rawQuery: string): {
  cleanTerm: string;
  brandedVariants: string[];
  coreTerms: string[];
} {
  const sanitized = sanitizeProductName(rawQuery) || rawQuery || '';
  const cleanTerm = sanitized
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\([^)]*\)/g, '')
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:g|kg|ml|l|stk\.?|stück)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const normalized = cleanTerm
    .replace(/kokosnuss[-\s]?milch/gi, 'Kokosmilch')
    .replace(/\s*&\s*/g, ' & ')
    .replace(/\s+/g, ' ')
    .trim();
  const strippedStore = stripStoreLinePrefix(normalized);

  const stripQualifiers = (s: string) =>
    s
      .replace(_QUERY_QUALIFIER_RE, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const brandedSet = new Set<string>();
  for (const candidate of [
    cleanTerm,
    normalized,
    stripQualifiers(normalized),
    strippedStore,
    stripQualifiers(strippedStore),
  ]) {
    if (candidate.length >= 2) brandedSet.add(candidate);
  }

  const queryBrands = detectKnownBrands(normalized);
  const stripBrandWords = (s: string): string => {
    let out = s.replace(/\bdr\.?\s*oetker\b/gi, ' ').replace(/\bgut\s*(?:&|und)\s*günstig\b/gi, ' ');
    for (const brand of queryBrands) {
      const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(`(^|[^a-zäöüß0-9])${escaped}($|[^a-zäöüß0-9])`, 'gi'), ' ');
    }
    return stripQualifiers(out).replace(/^[\s\-–·:]+|[\s\-–·:]+$/g, '').trim();
  };

  const coreSet = new Set<string>();
  for (const candidate of [
    stripBrandWords(normalized),
    stripBrandWords(strippedStore),
    stripQualifiers(strippedStore),
  ]) {
    if (candidate.length >= 3) coreSet.add(candidate);
  }
  const extraCoreCheck = Array.from(coreSet).join(' ').toLowerCase();
  if (extraCoreCheck.includes('kokosmilch')) {
    coreSet.add('Kokosnussmilch');
  }
  if (extraCoreCheck.includes('gelatine')) {
    coreSet.add('Gelatine');
    coreSet.add('Blattgelatine');
  }
  if (extraCoreCheck.includes('speisestärke')) {
    coreSet.add('Maisstärke');
  }
  for (const base of [...Array.from(brandedSet).slice(0, 2), ...Array.from(coreSet).slice(0, 2)]) {
    for (const [rx, repl] of _DE_SYNONYM_RULES) {
      if (rx.test(base)) {
        const syn = stripQualifiers(base.replace(rx, repl));
        if (syn.length >= 3) {
          brandedSet.add(syn);
          coreSet.add(syn);
        }
      }
      rx.lastIndex = 0;
    }
  }

  return {
    cleanTerm,
    brandedVariants: Array.from(brandedSet),
    coreTerms: Array.from(coreSet),
  };
}

const GENERIC_PANTRY_STAPLE_FALLBACK_RE =
  /\b(?:gelatine|blattgelatine|speisestärke|maisstärke|kartoffelstärke|natron|backpulver|vanillezucker|trockenhefe|frischhefe|kokosmilch|kokosnussmilch|passata|passierte\s+tomaten|dosentomaten|tomatenmark|olivenöl|rapsöl|sonnenblumenöl|weizenmehl|dinkelmehl|zucker|salz|haferflocken|spargelspitzen)\b/i;

export async function fetchOpenFactsCandidates(
  query: string,
  ean: string,
  effectiveQuery: string,
  iconKey: string,
  category: string,
  fetchImpl: typeof fetch,
  preferSearchApi = false
): Promise<PhotoCandidate[]> {
  const results: PhotoCandidate[] = [];
  const seenUrls = new Set<string>();
  const queryLow = `${query} ${category}`.toLowerCase();
  const isDrugstoreOrHousehold =
    queryLow.includes('drogerie') ||
    queryLow.includes('shampoo') ||
    queryLow.includes('duschgel') ||
    queryLow.includes('seife') ||
    queryLow.includes('hautcreme') ||
    queryLow.includes('handcreme') ||
    queryLow.includes('gesichtscreme') ||
    queryLow.includes('sonnencreme') ||
    queryLow.includes('zahncreme') ||
    queryLow.includes('körpercreme') ||
    queryLow.includes('bodylotion') ||
    queryLow.includes('zahnpasta') ||
    queryLow.includes('waschmittel') ||
    queryLow.includes('spülmittel') ||
    queryLow.includes('spülmaschinentabs') ||
    queryLow.includes('reiniger');

  const primaryHosts: Array<{ host: string; source: 'openfoodfacts' | 'openbeautyfacts' | 'openproductsfacts' }> =
    isDrugstoreOrHousehold
      ? [
          { host: 'https://de.openbeautyfacts.org', source: 'openbeautyfacts' },
          { host: 'https://world.openproductsfacts.org', source: 'openproductsfacts' },
          { host: 'https://de.openfoodfacts.org', source: 'openfoodfacts' },
        ]
      : [{ host: 'https://de.openfoodfacts.org', source: 'openfoodfacts' }];

  const fallbackHosts: Array<{ host: string; source: 'openfoodfacts' | 'openbeautyfacts' | 'openproductsfacts' }> =
    isDrugstoreOrHousehold
      ? [
          { host: 'https://world.openbeautyfacts.org', source: 'openbeautyfacts' },
          { host: 'https://world.openproductsfacts.org', source: 'openproductsfacts' },
        ]
      : [{ host: 'https://world.openfoodfacts.org', source: 'openfoodfacts' }];

  const queryBrands = detectKnownBrands(query);
  const queryIsGenericPantryStaple = GENERIC_PANTRY_STAPLE_FALLBACK_RE.test(query);

  const mapOffProduct = (
    raw: OffProductRaw,
    source: 'openfoodfacts' | 'openbeautyfacts' | 'openproductsfacts',
    idx: number,
    scoringTarget: string,
    maxScoreCap?: number,
    allowGenericBrandFallback = false
  ): PhotoCandidate | null => {
    const imgUrl = raw.image_front_url || raw.image_front_small_url || raw.image_url;
    if (!isSafeHttpImageUrl(imgUrl) || seenUrls.has(imgUrl)) return null;
    const title = String(raw.product_name_de || raw.product_name || '').trim();
    if (!title) return null;
    const rawBrandsValue = Array.isArray(raw.brands)
      ? raw.brands.join(',')
      : typeof raw.brands === 'string'
        ? raw.brands
        : Array.isArray(raw.brands_tags)
          ? raw.brands_tags.join(',')
          : '';
    const brandStr = cleanOffBrandLabel(rawBrandsValue);
    const qIsHardware = isNonFoodLightingOrHardwareText(scoringTarget);
    const qIsDrugstore = isNonFoodDrugstoreOrPetText(scoringTarget);
    if (!qIsHardware && isNonFoodLightingOrHardwareText(`${brandStr} ${title} ${imgUrl}`)) {
      return null;
    }
    if (!qIsHardware && !qIsDrugstore && !isDrugstoreOrHousehold && isNonFoodDrugstoreOrPetText(`${brandStr} ${title}`)) {
      return null;
    }
    const offCategories = Array.isArray(raw.categories_tags)
      ? raw.categories_tags.map((c) => String(c).toLowerCase())
      : [];
    const qLowClean = scoringTarget.toLowerCase();
    const qExpectsPlant = /\b(?:vegan|vegetal|veggie|tofu|tempeh|seitan|hafermilch|haferdrink|sojadrink|sojamilch|mandelmilch|margarine)\b/i.test(qLowClean);
    const qExpectsSnack = /\b(?:cracker|chips|keks|biscuit|flips|nachos|popcorn|pretzel|snack)\b/i.test(qLowClean);
    const qExpectsPastaMeal = /\b(?:ravioli|tortellini|tortelloni|gnocchi|lasagne|pizza|pasta|nudeln|salat|sandwich|burger)\b/i.test(qLowClean);
    const hasMismatchCategoryTag =
      (!qExpectsPlant &&
        offCategories.some((c) =>
          /(?:meat-analogues|plant-based-meat|vegan-bacon|plant-based-foods-and-beverages)/.test(c) &&
          /\b(?:bacon|speck|schinken|salami|wurst|fleisch|hähnchen|käse|mozzarella|butter|milch|joghurt|sahne)\b/i.test(qLowClean)
        )) ||
      (!qExpectsSnack &&
        offCategories.some((c) => /(?:crackers|salty-snacks|chips-and-fries|biscuits-and-cakes)/.test(c))) ||
      (!qExpectsPastaMeal &&
        offCategories.some((c) => /(?:pasta-dishes|ravioli|stuffed-pastas|prepared-salads|sandwiches|burgers|pizzas)/.test(c)));
    if (hasMismatchCategoryTag) {
      return null;
    }
    seenUrls.add(imgUrl);
    const pkgRaw = `${raw.packaging || ''} ${title}`.trim();
    const detectedPkg = detectContainerKind(pkgRaw, false);
    const pkgLabel =
      detectedPkg === 'cup' &&
      /\b(?:bacon|speck|schinken|salami|wurst|aufschnitt|fleisch|käse|tofu)\b/i.test(`${scoringTarget} ${title}`) &&
      /\b(?:schale|wanne|tray|barquette)\b/i.test(pkgRaw) &&
      !/\b(?:becher|cup|tub)\b/i.test(pkgRaw)
        ? 'Schale'
        : getPackagingLabel(detectedPkg);

    const canDropBrandPenalty = allowGenericBrandFallback && queryIsGenericPantryStaple;
    const targetForScoring = canDropBrandPenalty ? scoringTarget : effectiveQuery;
    const targetBrands = canDropBrandPenalty ? [] : queryBrands;
    const candBrands = detectKnownBrands(`${brandStr} ${title}`);
    const competingBrand =
      !canDropBrandPenalty &&
      targetBrands.length > 0 &&
      candBrands.length > 0 &&
      !targetBrands.some((b) => candBrands.some((cb) => brandsShareFamily(b, cb)));

    const scored = scorePhotoCandidate(targetForScoring, {
      id: `${source}-${raw.code || idx}`,
      title,
      brand: brandStr,
      packaging: pkgLabel || raw.packaging || '',
      packagingLabel: pkgLabel,
      quantity: (raw.quantity || '').trim(),
      iconKey: resolveIngredientIconKey(title) || iconKey,
      imageUrl: imgUrl,
      source,
      ean: normalizeEan(raw.code) || undefined,
    });
    if (
      scored.nonFoodMismatch ||
      scored.score <= 0.25 ||
      scored.reasons.includes('Produktbegriff stimmt nicht überein')
    ) {
      return null;
    }

    const countries = Array.isArray(raw.countries_tags)
      ? raw.countries_tags.map((c) => String(c).toLowerCase())
      : [];
    const hasDeCountry = countries.includes('en:germany') || countries.includes('de');
    const foreignPenalty =
      countries.length > 0 && !hasDeCountry && !countries.includes('en:austria') && !countries.includes('en:switzerland')
        ? -0.1
        : hasDeCountry
          ? 0.06
          : 0;

    const finalBrandConflict = canDropBrandPenalty ? false : scored.brandConflict || competingBrand;
    const baseScore = scored.score + foreignPenalty;
    const cappedScore =
      maxScoreCap !== undefined ? Math.min(maxScoreCap, baseScore) : baseScore;
    const finalScore = Math.round(
      Math.max(0, Math.min(1, competingBrand ? Math.min(0.54, cappedScore) : cappedScore)) * 1000
    ) / 1000;

    return {
      ...scored,
      score: finalScore,
      brandConflict: finalBrandConflict,
      autoVerify: scored.autoVerify && !finalBrandConflict && !competingBrand,
      reasons:
        competingBrand && !scored.brandConflict
          ? [...scored.reasons, `Andere Marke (${candBrands.join(', ')})`]
          : scored.reasons,
    };
  };

  if (ean) {
    for (const { host, source } of [...primaryHosts, ...fallbackHosts]) {
      const data = await fetchJsonWithTimeout(
        `${host}/api/v2/product/${encodeURIComponent(ean)}.json?fields=code,product_name,product_name_de,brands,packaging,quantity,image_front_small_url,image_front_url,image_url`,
        fetchImpl
      );
      const prod = data?.product as OffProductRaw | undefined;
      if (prod) {
        const mapped = mapOffProduct({ ...prod, code: prod.code || ean }, source, 0, effectiveQuery);
        if (mapped) {
          results.push({
            ...mapped,
            score: Math.min(1, Math.round((mapped.score + 0.12) * 1000) / 1000),
            autoVerify: !mapped.brandConflict && !mapped.containerConflict,
          });
          break;
        }
      }
    }
  }

  const { cleanTerm, brandedVariants, coreTerms } = buildFoodSearchFallbacks(query);

  const runSearchALicious = async (
    term: string,
    scoringTarget: string,
    maxScoreCap?: number,
    allowGenericBrandFallback = false,
    langs = 'de'
  ) => {
    if (term.length < 2 || isDrugstoreOrHousehold) return;
    const langParam = langs ? `&langs=${encodeURIComponent(langs)}` : '';
    const searchApiUrl =
      `https://search.openfoodfacts.org/search?q=${encodeURIComponent(term)}${langParam}` +
      '&page_size=12&fields=code,product_name,product_name_de,brands,brands_tags,countries_tags,categories_tags,packaging,quantity,image_front_small_url,image_front_url,image_url';
    const data = await fetchJsonWithTimeout(searchApiUrl, fetchImpl, 5500);
    const hits = Array.isArray(data?.hits)
      ? (data.hits as OffProductRaw[])
      : Array.isArray(data?.products)
        ? (data.products as OffProductRaw[])
        : [];
    for (let idx = 0; idx < hits.length; idx += 1) {
      const mapped = mapOffProduct(
        hits[idx],
        'openfoodfacts',
        idx,
        scoringTarget,
        maxScoreCap,
        allowGenericBrandFallback
      );
      if (mapped) results.push(mapped);
    }
  };

  const runSearchTerm = async (
    term: string,
    hostsToQuery: Array<{ host: string; source: 'openfoodfacts' | 'openbeautyfacts' | 'openproductsfacts' }>,
    scoringTarget: string,
    maxScoreCap?: number,
    allowGenericBrandFallback = false
  ) => {
    if (term.length < 2) return;
    for (const hostInfo of hostsToQuery) {
      const searchUrl =
        `${hostInfo.host}/cgi/search.pl?search_terms=${encodeURIComponent(term)}` +
        '&search_simple=1&action=process&json=1&page_size=8' +
        '&fields=code,product_name,product_name_de,brands,packaging,quantity,image_front_small_url,image_front_url,image_url';
      const data = await fetchJsonWithTimeout(searchUrl, fetchImpl);
      const products = Array.isArray(data?.products) ? (data.products as OffProductRaw[]) : [];
      let added = 0;
      for (let idx = 0; idx < products.length; idx += 1) {
        const mapped = mapOffProduct(
          products[idx],
          hostInfo.source,
          idx,
          scoringTarget,
          maxScoreCap,
          allowGenericBrandFallback
        );
        if (mapped) {
          results.push(mapped);
          added += 1;
        }
      }
      if (added > 0) break;
    }
  };

  if (preferSearchApi && !isDrugstoreOrHousehold) {
    for (const term of brandedVariants.slice(0, 2)) {
      const strippedToGeneric = queryBrands.length > 0 && detectKnownBrands(term).length === 0;
      await runSearchALicious(
        term,
        term === cleanTerm ? effectiveQuery : term,
        strippedToGeneric ? 0.72 : undefined,
        strippedToGeneric,
        'de'
      );
      if (results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.68)) {
        return results;
      }
    }
    if (results.length === 0 && coreTerms[0]) {
      await runSearchALicious(coreTerms[0], coreTerms[0], 0.72, true, 'de');
      if (results.length === 0) {
        await runSearchALicious(coreTerms[0], coreTerms[0], 0.68, true, '');
      }
      if (results.length > 0) return results;
    }
  }

  for (const term of brandedVariants) {
    const scoringTarget = term === cleanTerm ? effectiveQuery : term;
    const strippedToGeneric = queryBrands.length > 0 && detectKnownBrands(term).length === 0;
    await runSearchTerm(
      term,
      primaryHosts,
      scoringTarget,
      strippedToGeneric ? 0.78 : undefined,
      strippedToGeneric
    );
    if (results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.7)) {
      return results;
    }
  }

  // Wenn DE keinen klaren Treffer liefert, international (world.openfoodfacts.org) + Search-a-licious prüfen
  if (!results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.68)) {
    for (const term of brandedVariants.slice(0, 2)) {
      await runSearchTerm(term, fallbackHosts, term === cleanTerm ? effectiveQuery : term);
      if (results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.7)) {
        return results;
      }
    }
  }

  if (!isDrugstoreOrHousehold && !results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.68)) {
    for (const term of [brandedVariants[0], coreTerms[0]].filter((s): s is string => Boolean(s && s.length >= 3))) {
      const isGeneric = term === coreTerms[0] && term !== brandedVariants[0];
      await runSearchALicious(
        term,
        isGeneric ? term : effectiveQuery,
        isGeneric ? 0.73 : undefined,
        isGeneric,
        'de'
      );
      if (results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.66)) {
        return results;
      }
    }
  }

  if (!results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.64)) {
    for (const coreTerm of coreTerms) {
      if (brandedVariants.some((v) => v.toLowerCase() === coreTerm.toLowerCase())) continue;
      await runSearchTerm(coreTerm, [...primaryHosts, ...fallbackHosts], coreTerm, 0.74, true);
      if (results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.64)) {
        break;
      }
    }
  }

  return results;
}

const _DE_TO_EN_FOOD_FALLBACK: ReadonlyArray<[RegExp, string]> = [
  [/\bknoblauch\b/i, 'Garlic'],
  [/\bzwiebel/i, 'Onion'],
  [/\bzitrone/i, 'Lemon'],
  [/\blimette/i, 'Lime'],
  [/\bapfel\b|\bäpfel\b|\belstar\b/i, 'Apple'],
  [/\bbanane/i, 'Banana'],
  [/\bkartoffel/i, 'Potato'],
  [/\bkarotte|\bmöhre/i, 'Carrot'],
  [/\bgurke/i, 'Cucumber'],
  [/\btomatenmark\b/i, 'Tomato paste'],
  [/\btomate/i, 'Tomato'],
  [/\bspinat\b|\bbabyspinat\b/i, 'Spinach'],
  [/\bbrokkoli\b|\bbroccoli\b/i, 'Broccoli'],
  [/\beisbergsalat\b/i, 'Iceberg lettuce'],
  [/\bschnittlauch\b/i, 'Chives'],
  [/\bchampignon/i, 'Agaricus bisporus'],
  [/\bschmand\b/i, 'Sour cream'],
  [/\bbutter\b|\bmarkenbutter\b/i, 'Butter'],
  [/\bgouda\b/i, 'Gouda cheese'],
  [/\bquark\b|\bspeisequark\b/i, 'Quark (dairy product)'],
  [/\bhafermilch\b|\bhaferdrink\b/i, 'Oat milk'],
  [/\bgelatine\b/i, 'Gelatin'],
  [/\bkokos(?:nuss)?[-\s]?milch\b/i, 'Coconut milk'],
  [/\bspeisestärke\b|\bmaisstärke\b/i, 'Corn starch'],
  [/\bhaferflocken\b/i, 'Rolled oats'],
  [/\bpaniermehl\b|\bsemmelbrösel\b/i, 'Breadcrumbs'],
  [/\bfrischkäse\b/i, 'Cream cheese'],
  [/\bsojasauce\b|\bsojasoße\b/i, 'Soy sauce'],
  [/\bkichererbsen\b/i, 'Chickpeas'],
];

const _WIKI_NONFOOD_BIO_RX =
  /\(\s*(?:\*|\+|geb\.?|gest\.?|†|um\s+\d{3,4}|\d{3,4}\s*[-–]\s*\d{3,4})|\b(?:geboren|gestorben|philosoph|politiker|schriftsteller|dichter|admiral|general|offizier|ritter|knight|baronet|earl|duke|bishop|bischof|priester|theologe|wissenschaftler|naturwissenschaftler|physiker|mathematiker|schauspieler|regisseur|musiker|sänger|fußballer|sportler|maler|bildhauer|architekt|jurist|anwalt|unternehmer|was\s+an?\s+(?:english|british|german|american|french|italian)|born\s+\d{3,4}|died\s+\d{3,4}|begriffsklärung|disambiguation|gemeinde\s+in|stadtteil\s+von|ortschaft\s+in|ein\s+deutscher\s+|ein\s+britischer\s+|ein\s+englischer\s+|ein\s+amerikanischer\s+|war\s+ein\s+)\b/i;

export function isWikipediaPersonOrNonFood(
  title: string,
  extract = '',
  pageprops?: Record<string, unknown>
): boolean {
  if (pageprops && Object.prototype.hasOwnProperty.call(pageprops, 'disambiguation')) {
    return true;
  }
  return _WIKI_NONFOOD_BIO_RX.test(`${title} ${extract}`.trim());
}

export async function fetchWikipediaFoodPhotoCandidates(
  query: string,
  iconKey: string,
  fetchImpl: typeof fetch
): Promise<PhotoCandidate[]> {
  const { coreTerms, brandedVariants } = buildFoodSearchFallbacks(query);
  const searchVariants: string[] = [];
  for (const term of [...coreTerms, ...brandedVariants]) {
    if (term.length < 3) continue;
    if (!term.includes(' ')) {
      const culinary = `${term} Lebensmittel`;
      if (!searchVariants.includes(culinary)) searchVariants.push(culinary);
    }
    if (!searchVariants.includes(term)) searchVariants.push(term);
  }
  if (searchVariants.length === 0) return [];

  const results: PhotoCandidate[] = [];
  const seenUrls = new Set<string>();
  const queryWiki = async (wikiHost: string, term: string, scoringBase: string) => {
    const apiUrl =
      `${wikiHost}/w/api.php?action=query&generator=search` +
      `&gsrsearch=${encodeURIComponent(term)}&gsrlimit=5` +
      '&prop=pageimages|extracts|pageprops&piprop=thumbnail&pithumbsize=480&exintro=1&explaintext=1&exsentences=2&format=json&origin=*';
    const data = await fetchJsonWithTimeout(apiUrl, fetchImpl, 4500);
    const pagesObj = (data?.query as Record<string, unknown> | undefined)?.pages;
    if (!pagesObj || typeof pagesObj !== 'object') return;

    const cleanTerm = term.replace(/\s+Lebensmittel$/i, '');
    for (const rawPage of Object.values(pagesObj as Record<string, unknown>)) {
      if (!rawPage || typeof rawPage !== 'object') continue;
      const page = rawPage as {
        pageid?: number;
        title?: string;
        extract?: string;
        pageprops?: Record<string, unknown>;
        thumbnail?: { source?: string; width?: number; height?: number };
      };
      const imgUrl = page.thumbnail?.source || '';
      const title = (page.title || '').trim();
      const extract = (page.extract || '').trim();
      if (!imgUrl || !title || !isSafeHttpImageUrl(imgUrl) || seenUrls.has(imgUrl)) continue;
      if ((page.thumbnail?.width ?? 0) < 80 || (page.thumbnail?.height ?? 0) < 80) continue;
      if (
        isWikipediaPersonOrNonFood(title, extract, page.pageprops) ||
        (!isNonFoodLightingOrHardwareText(query) && isNonFoodLightingOrHardwareText(`${title} ${imgUrl}`)) ||
        (!isNonFoodDrugstoreOrPetText(query) && isNonFoodDrugstoreOrPetText(title))
      ) {
        continue;
      }
      seenUrls.add(imgUrl);

      const overlap = tokenMatchScore(cleanTerm, title);
      const scored = scorePhotoCandidate(scoringBase, {
        id: `wiki-${page.pageid ?? results.length}`,
        title,
        brand: 'Wikimedia Foto',
        packaging: '',
        packagingLabel: '',
        quantity: '',
        iconKey,
        imageUrl: imgUrl,
        source: 'openfoodfacts',
      });
      if ((overlap >= 0.45 || scored.score >= 0.58) && scored.score > 0.22) {
        results.push({
          ...scored,
          brandConflict: false,
          containerConflict: false,
          score: Math.min(0.76, Math.max(scored.score, overlap >= 0.9 ? 0.72 : 0.66)),
          autoVerify: overlap >= 0.75,
        });
      }
    }
  };

  for (const term of searchVariants) {
    await queryWiki('https://de.wikipedia.org', term, coreTerms[0] || term);
    if (results.length > 0) return results;
  }

  // Englischsprachige Wikipedia & Wikimedia Commons als letzter Echtfoto-Fallback für Grundzutaten
  const enTerms: string[] = [];
  for (const term of searchVariants) {
    for (const [rx, en] of _DE_TO_EN_FOOD_FALLBACK) {
      if (rx.test(term) && !enTerms.includes(en)) enTerms.push(en);
    }
  }
  for (const enTerm of enTerms) {
    await queryWiki('https://en.wikipedia.org', enTerm, enTerm);
    if (results.length > 0) return results;
  }

  return results;
}

/**
 * Sucht passende echte Produktbilder aus lokalem Produktkatalog, Prospekt-Angeboten,
 * Open*Facts DE, Wikipedia-Echtfotos und den lokalen Studio-Fotos.
 */
export async function searchClientPhotoCandidates(
  rawQuery: string,
  opts: SearchPhotoOptions = {}
): Promise<PhotoCandidate[]> {
  const query = sanitizeProductName(rawQuery) || (rawQuery || '').trim();
  const packaging = opts.packaging ?? 'auto';
  const cleanEan = normalizeEan(opts.ean);
  const effectiveQuery =
    packaging !== 'auto' ? applyPackagingTagToName(query, packaging) : query;
  const iconKey = resolveIngredientIconKey(effectiveQuery);
  const candidates: PhotoCandidate[] = [];
  const qIsHardware = isNonFoodLightingOrHardwareText(effectiveQuery);
  const qIsDrugstore = isNonFoodDrugstoreOrPetText(effectiveQuery);

  // 1. Lokaler Produktkatalog (bereits bestätigte Artikel)
  for (const cat of searchLocalCatalog(cleanEan || query)) {
    if (!isSafeHttpImageUrl(cat.imageUrl)) continue;
    if (!qIsHardware && isNonFoodLightingOrHardwareText(`${cat.name} ${cat.brand} ${cat.imageUrl}`)) continue;
    if (!qIsHardware && !qIsDrugstore && isNonFoodDrugstoreOrPetText(`${cat.name} ${cat.brand}`)) continue;
    const pkgLabel = getPackagingLabel(cat.packaging);
    const scored = scorePhotoCandidate(effectiveQuery, {
      id: `cat-${cat.id}`,
      title: cat.name,
      brand: cat.brand,
      packaging: pkgLabel || cat.packaging,
      packagingLabel: pkgLabel,
      quantity: cat.quantityLabel,
      iconKey: cat.iconKey || iconKey,
      imageUrl: cat.imageUrl,
      source: 'catalog',
      ean: cat.ean || undefined,
    });
    if (scored.score <= 0.12) continue;
    candidates.push({
      ...scored,
      score: Math.min(1, Math.round((scored.score + 0.1) * 1000) / 1000),
      autoVerify: !scored.brandConflict && !scored.containerConflict,
    });
  }

  // 2. Aktive Angebote mit vorhandenem Produktfoto
  if (Array.isArray(opts.existingOffers)) {
    for (const off of opts.existingOffers) {
      if (!isSafeHttpImageUrl(off.imageUrl)) continue;
      if (!qIsHardware && isNonFoodLightingOrHardwareText(`${off.product} ${off.imageUrl}`)) continue;
      if (!qIsHardware && !qIsDrugstore && isNonFoodDrugstoreOrPetText(off.product)) continue;
      if (tokenMatchScore(query, off.product) < 0.5) continue;
      const pkg = detectContainerKind(`${off.product} ${off.unit}`, true);
      const pkgLabel = getPackagingLabel(pkg);
      const scored = scorePhotoCandidate(effectiveQuery, {
        id: `offer-${off.id}`,
        title: off.product,
        brand: off.store,
        packaging: pkgLabel,
        packagingLabel: pkgLabel,
        quantity: off.unit,
        iconKey: off.iconKey || iconKey,
        imageUrl: off.imageUrl,
        source: 'offer_db',
      });
      if (scored.score > 0.12) {
        candidates.push(scored);
      }
    }
  }

  // 3. Server-verifizierte Suche (/api/photos/search) oder direkt Open*Facts / Wikipedia (nur wenn nicht lokal-strikt)
  const allowExternal =
    !opts.localOnlyStrict &&
    !opts.excludeExternalImageEnrichment &&
    typeof (opts.fetchImpl ?? globalThis.fetch) === 'function';
  if (allowExternal) {
    const fetchFn = opts.fetchImpl ?? globalThis.fetch;
    let handledByServer = false;

    if (!opts.fetchImpl && typeof window !== 'undefined') {
      try {
        const params = new URLSearchParams({
          q: query,
          packaging,
          category: opts.category ?? '',
        });
        if (cleanEan) params.set('ean', cleanEan);
        const srvRes = await fetchJsonWithTimeout(`/api/photos/search?${params.toString()}`, fetchFn, 8500);
        if (srvRes && typeof srvRes === 'object') {
          if (srvRes.ok === true && Array.isArray(srvRes.candidates) && srvRes.candidates.length > 0) {
            handledByServer = true;
            for (const rawCand of srvRes.candidates as PhotoCandidate[]) {
              if (!rawCand || !isSafeHttpImageUrl(rawCand.imageUrl)) continue;
              candidates.push(rawCand);
            }
          }
        }
      } catch {
        handledByServer = false;
      }
    }

    if (!handledByServer) {
      const remote = await fetchOpenFactsCandidates(
        query,
        cleanEan,
        effectiveQuery,
        iconKey,
        opts.category ?? '',
        fetchFn,
        !opts.fetchImpl
      );
      candidates.push(...remote);

      const hasStrongRemote = remote.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.7);
      if (!hasStrongRemote) {
        const wikiHits = await fetchWikipediaFoodPhotoCandidates(query, iconKey, fetchFn);
        candidates.push(...wikiHits);
      }
    }
  }

  // 4. Mitgelieferte Studio-Produktfotos (nur offline/Fallback, niemals vor echten Treffern)
  const primaryStudioUrl = resolveProductPhotoUrl(query, iconKey, '', packaging);
  const studioMatches = findMatchingStudioPhotos(query, 6);
  const studioUrlsSeen = new Set<string>();
  const orderedStudio = [
    ...studioMatches.filter((s) => s.imageUrl === primaryStudioUrl),
    ...studioMatches.filter((s) => s.imageUrl !== primaryStudioUrl),
  ];
  for (const st of orderedStudio) {
    if (studioUrlsSeen.has(st.imageUrl)) continue;
    studioUrlsSeen.add(st.imageUrl);
    const pkgLabel = getPackagingLabel(st.packaging);
    const scored = scorePhotoCandidate(effectiveQuery, {
      id: `studio-${st.stem}`,
      title: st.label,
      brand: 'Studio-Foto',
      packaging: pkgLabel,
      packagingLabel: pkgLabel,
      quantity: '',
      iconKey: st.iconKey,
      imageUrl: st.imageUrl,
      source: 'studio',
    });
    candidates.push({
      ...scored,
      brandConflict: false,
      nonFoodMismatch: false,
      reasons: scored.containerConflict
        ? scored.reasons.filter((r) => r.startsWith('Verpackung'))
        : [],
      score:
        st.imageUrl === primaryStudioUrl
          ? Math.max(scored.score, 0.72)
          : Math.max(scored.score, 0.45),
    });
  }

  // Deduplizieren nach imageUrl und unpassende/Fehltyp-Treffer aus Remote-Quellen herausfiltern
  const byUrl = new Map<string, PhotoCandidate>();
  for (const cand of candidates) {
    if (!cand.imageUrl) continue;
    const isRemote = cand.source !== 'studio' && cand.source !== 'catalog';
    if (isRemote && (cand.nonFoodMismatch || cand.score < 0.28)) {
      continue;
    }
    const prev = byUrl.get(cand.imageUrl);
    if (!prev || cand.score > prev.score) {
      byUrl.set(cand.imageUrl, cand);
    }
  }

  return Array.from(byUrl.values()).sort((a, b) => b.score - a.score);
}

/**
 * Findet vollautomatisch das passendste Bild für ein einzelnes Produkt
 * (Katalog -> Angebot -> Open*Facts DE / Wikipedia-Foto -> Studio-Foto).
 */
export async function autoAssociatePhotoForProduct(
  rawName: string,
  opts: SearchPhotoOptions & { amount?: string } = {}
): Promise<AutoPhotoResult> {
  const name = sanitizeProductName(rawName) || (rawName || '').trim();
  const iconKey = resolveIngredientIconKey(name);
  const cleanEan = normalizeEan(opts.ean);

  // Sofort-Treffer aus lokalem Katalog
  const localHit = findLocalCatalogMatch(name, cleanEan);
  if (
    localHit &&
    isSafeHttpImageUrl(localHit.imageUrl) &&
    (isNonFoodLightingOrHardwareText(name) ||
      !isNonFoodLightingOrHardwareText(`${localHit.name} ${localHit.brand} ${localHit.imageUrl}`))
  ) {
    return {
      imageUrl: localHit.imageUrl,
      iconKey: localHit.iconKey || iconKey,
      ean: localHit.ean || cleanEan || undefined,
      photoVerified: true,
      source: 'catalog',
    };
  }

  const candidates = await searchClientPhotoCandidates(name, opts);
  const realMatch = candidates.find(
    (c) =>
      c.source !== 'studio' &&
      !c.brandConflict &&
      !c.containerConflict &&
      (c.autoVerify || c.score >= 0.64)
  );
  if (realMatch?.imageUrl) {
    try {
      upsertLocalCatalogEntry({
        ean: realMatch.ean || cleanEan,
        name: name.trim(),
        brand: realMatch.brand,
        quantityLabel: realMatch.quantity || opts.amount || '',
        imageUrl: realMatch.imageUrl,
        imageSource: realMatch.source,
        verified: true,
      });
    } catch {
      // Katalog-Caching ist best-effort
    }
    return {
      imageUrl: realMatch.imageUrl,
      iconKey: realMatch.iconKey || iconKey,
      ean: realMatch.ean || cleanEan || undefined,
      photoVerified: true,
      source:
        realMatch.source === 'openbeautyfacts'
          ? 'openbeautyfacts'
          : realMatch.source === 'offer_db'
            ? 'offer_db'
            : realMatch.source === 'catalog'
              ? 'catalog'
              : realMatch.id.startsWith('wiki-')
                ? 'wikipedia'
                : 'openfoodfacts',
    };
  }

  // Fallback auf passendes Studio-Foto
  const studioUrl = resolveProductPhotoUrl(
    name,
    iconKey,
    opts.amount || '',
    opts.packaging ?? 'auto'
  );
  const hasBrand = detectKnownBrands(name).length > 0;
  return {
    imageUrl: studioUrl,
    iconKey,
    ean: cleanEan || undefined,
    photoVerified: !hasBrand,
    source: 'studio',
  };
}

/**
 * Ergänzt fehlende Produktbilder im Vorrat automatisch (Client/PWA-Modus).
 */
export async function enrichInventoryPhotosClient(
  items: InventoryItem[],
  opts: SearchPhotoOptions = {}
): Promise<{
  updatedItems: InventoryItem[];
  realUpdatedCount: number;
  studioAssignedCount: number;
  message: string;
}> {
  if (opts.forceRefresh) {
    clearLazyPhotoCache(true);
  }
  let realUpdatedCount = 0;
  let studioAssignedCount = 0;

  const updatedItems = await Promise.all(
    items.map(async (item) => {
      const cleanName = sanitizeProductName(item.name) || item.name.trim();
      const cleanAmount = sanitizeAmountLabel(item.amount || '', cleanName);
      const curUrl = (item.customImageDataUrl || '').trim();
      const isUserUpload = curUrl.startsWith('data:image/');
      const isDmForFood =
        (curUrl.toLowerCase().includes('dm-static.com') || curUrl.toLowerCase().includes('dmtech')) &&
        !isNonFoodDrugstoreOrPetText(cleanName) &&
        !['Haushalt & Drogerie', 'Küche & Non-Food', 'Technik, Freizeit & Sonstiges'].includes(item.category);
      const isBadLightingUrl =
        !isNonFoodLightingOrHardwareText(cleanName) && isNonFoodLightingOrHardwareText(curUrl);
      const hasRealPhoto =
        Boolean(curUrl && !curUrl.startsWith('/product-photos/')) &&
        !isDmForFood &&
        !isBadLightingUrl &&
        !(cleanName !== item.name && !isUserUpload);
      if ((hasRealPhoto && item.photoVerified && !opts.forceRefresh) || isUserUpload) {
        return cleanName !== item.name || cleanAmount !== item.amount
          ? { ...item, name: cleanName, amount: cleanAmount, iconKey: resolveIngredientIconKey(cleanName) }
          : item;
      }

      const found = await autoAssociatePhotoForProduct(cleanName, {
        ...opts,
        ean: item.barcode,
        category: item.category,
        amount: cleanAmount,
      });

      if (found.source !== 'studio' && found.imageUrl) {
        realUpdatedCount += 1;
        return {
          ...item,
          name: cleanName,
          amount: cleanAmount,
          customImageDataUrl: found.imageUrl,
          barcode: found.ean || item.barcode,
          iconKey: found.iconKey || item.iconKey,
          photoVerified: true,
        };
      }

      if ((!curUrl || isDmForFood || isBadLightingUrl || opts.forceRefresh) && found.imageUrl) {
        studioAssignedCount += 1;
        return {
          ...item,
          name: cleanName,
          amount: cleanAmount,
          customImageDataUrl: found.imageUrl,
          iconKey: found.iconKey || item.iconKey,
        };
      }

      return item;
    })
  );

  const message =
    realUpdatedCount > 0
      ? `${realUpdatedCount} Produktfoto(s) automatisch gefunden${studioAssignedCount > 0 ? ` · ${studioAssignedCount} Studio-Fotos ergänzt` : ''}.`
      : studioAssignedCount > 0
        ? `${studioAssignedCount} passende Studio-Produktfotos verknüpft.`
        : 'Alle Artikel haben bereits passende Produktfotos.';

  return { updatedItems, realUpdatedCount, studioAssignedCount, message };
}

/**
 * Ergänzt fehlende echte Produktbilder für Angebote automatisch (Client/PWA-Modus).
 */
export async function enrichOffersPhotosClient(
  offers: WeeklyOffer[],
  opts: SearchPhotoOptions & { limit?: number } = {}
): Promise<{
  updatedOffers: WeeklyOffer[];
  realUpdatedCount: number;
  message: string;
}> {
  if (opts.forceRefresh) {
    clearLazyPhotoCache(true);
  }
  const maxItems = Math.max(1, Math.min(80, opts.limit ?? 36));
  let realUpdatedCount = 0;
  let attempted = 0;
  const updatedOffers: WeeklyOffer[] = [];

  for (const offer of offers) {
    const curUrl = (offer.imageUrl || '').trim();
    const isUserUpload = curUrl.startsWith('data:image/');
    const hasRealPhoto = Boolean(curUrl && !curUrl.startsWith('/product-photos/'));
    if (((hasRealPhoto && !opts.forceRefresh) || isUserUpload) || attempted >= maxItems) {
      updatedOffers.push(offer);
      continue;
    }
    attempted += 1;
    const found = await autoAssociatePhotoForProduct(offer.product, {
      ...opts,
      amount: offer.unit,
      category: offer.offerCategory,
      existingOffers: offers,
    });
    if (found.source !== 'studio' && found.imageUrl) {
      realUpdatedCount += 1;
      updatedOffers.push({
        ...offer,
        imageUrl: found.imageUrl,
        iconKey: found.iconKey || offer.iconKey,
      });
    } else {
      updatedOffers.push(offer);
    }
  }

  const message =
    realUpdatedCount > 0
      ? `${realUpdatedCount} echte(s) Angebotsfoto(s) automatisch geladen.`
      : 'Keine weiteren eindeutigen Angebotsfotos gefunden.';
  return { updatedOffers, realUpdatedCount, message };
}

export async function reloadSingleOfferPhotoClient(
  offer: WeeklyOffer,
  opts: SearchPhotoOptions = {}
): Promise<{ offer: WeeklyOffer; foundReal: boolean }> {
  clearLazyPhotoCache(true);
  const found = await autoAssociatePhotoForProduct(offer.product, {
    ...opts,
    amount: offer.unit,
    category: offer.offerCategory,
  });
  if (found.source !== 'studio' && found.imageUrl) {
    return {
      offer: {
        ...offer,
        imageUrl: found.imageUrl,
        iconKey: found.iconKey || offer.iconKey,
      },
      foundReal: true,
    };
  }
  return {
    offer: {
      ...offer,
      imageUrl: found.imageUrl || offer.imageUrl,
      iconKey: found.iconKey || offer.iconKey,
    },
    foundReal: false,
  };
}

interface LazyCacheEntry {
  url: string | null;
  ts: number;
}

const _LAZY_MISS_TTL_MS = 60_000;
const _LAZY_STORAGE_KEY = 'sparkueche_lazy_photo_hits_v2';
const _LEGACY_LAZY_STORAGE_KEY = 'sparkueche_lazy_photo_hits_v1';
const _lazyPhotoCache = new Map<string, LazyCacheEntry>();
const _lazyPhotoInflight = new Map<string, Promise<string | null>>();
const _lazyWaitQueue: Array<() => void> = [];
let _lazyActiveCount = 0;
const _LAZY_MAX_CONCURRENT = 2;
let _lazyPersistEnabled = true;
let _persistedLazyMap: Record<string, string> | null = null;
let _persistedLazyFlushTimer: ReturnType<typeof setTimeout> | null = null;

function ensurePersistedLazyMapLoaded(): Record<string, string> {
  if (_persistedLazyMap !== null) return _persistedLazyMap;
  if (typeof window === 'undefined' || !window.localStorage) {
    _persistedLazyMap = {};
    return _persistedLazyMap;
  }
  try {
    if (window.localStorage.getItem(_LEGACY_LAZY_STORAGE_KEY) !== null) {
      window.localStorage.removeItem(_LEGACY_LAZY_STORAGE_KEY);
    }
    if (!_lazyPersistEnabled) {
      _persistedLazyMap = {};
      return _persistedLazyMap;
    }
    const raw = window.localStorage.getItem(_LAZY_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    _persistedLazyMap = parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    _persistedLazyMap = {};
  }
  return _persistedLazyMap;
}

function schedulePersistedLazyFlush(): void {
  if (!_lazyPersistEnabled || _persistedLazyFlushTimer !== null) return;
  if (typeof window === 'undefined' || !window.localStorage) return;
  _persistedLazyFlushTimer = setTimeout(() => {
    _persistedLazyFlushTimer = null;
    if (!_lazyPersistEnabled || !_persistedLazyMap) return;
    try {
      const keys = Object.keys(_persistedLazyMap);
      if (keys.length > 220) {
        for (const oldKey of keys.slice(0, keys.length - 200)) {
          delete _persistedLazyMap[oldKey];
        }
      }
      window.localStorage.setItem(_LAZY_STORAGE_KEY, JSON.stringify(_persistedLazyMap));
    } catch {
      // Ignore storage quota errors
    }
  }, 800);
}

export function setPhotoCachePersistEnabled(enabled: boolean): void {
  _lazyPersistEnabled = enabled;
  if (!enabled) {
    _persistedLazyMap = {};
    if (_persistedLazyFlushTimer !== null) {
      clearTimeout(_persistedLazyFlushTimer);
      _persistedLazyFlushTimer = null;
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.removeItem(_LAZY_STORAGE_KEY);
        window.localStorage.removeItem(_LEGACY_LAZY_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
    }
  }
}

function readPersistedLazyHit(key: string): string | null {
  try {
    if (!_lazyPersistEnabled || typeof window === 'undefined' || !window.localStorage) return null;
    const map = ensurePersistedLazyMapLoaded();
    const val = map[key];
    if (!val || !isSafeHttpImageUrl(val) || val.startsWith('/product-photos/') || isNonFoodLightingOrHardwareText(val)) {
      return null;
    }
    return val;
  } catch {
    return null;
  }
}

function writePersistedLazyHit(key: string, url: string): void {
  if (!_lazyPersistEnabled) return;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const map = ensurePersistedLazyMapLoaded();
    map[key] = url;
    schedulePersistedLazyFlush();
  } catch {
    // Ignore storage quota errors
  }
}

export function clearLazyPhotoCache(clearPersisted = false): void {
  _lazyPhotoCache.clear();
  _lazyPhotoInflight.clear();
  if (clearPersisted) {
    _persistedLazyMap = {};
    if (_persistedLazyFlushTimer !== null) {
      clearTimeout(_persistedLazyFlushTimer);
      _persistedLazyFlushTimer = null;
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.removeItem(_LAZY_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
    }
  }
}

async function withLazySlot<T>(fn: () => Promise<T>): Promise<T> {
  if (_lazyActiveCount >= _LAZY_MAX_CONCURRENT) {
    await new Promise<void>((resolve) => {
      _lazyWaitQueue.push(resolve);
    });
  }
  _lazyActiveCount += 1;
  try {
    return await fn();
  } finally {
    _lazyActiveCount = Math.max(0, _lazyActiveCount - 1);
    const next = _lazyWaitQueue.shift();
    if (next) {
      setTimeout(next, 60);
    }
  }
}

/**
 * Deduplizierte Echtfoto-Auflösung für Produktkarten (Katalog -> Open*Facts -> Wikipedia-Echtfoto),
 * ohne jemals Studio-Platzhalter oder abstrakte Icons zurückzugeben.
 */
export async function resolveLazyRealPhotoUrl(
  name: string,
  opts: SearchPhotoOptions & { amount?: string } = {}
): Promise<string | null> {
  const cleanName = sanitizeProductName(name || '') || (name || '').trim();
  if (!cleanName) return null;
  const key = `${cleanName.toLowerCase()}::${normalizeEan(opts.ean)}::${opts.packaging ?? 'auto'}`;
  const cached = _lazyPhotoCache.get(key);
  if (cached) {
    if (cached.url) return cached.url;
    if (Date.now() - cached.ts < _LAZY_MISS_TTL_MS) return null;
    _lazyPhotoCache.delete(key);
  }
  const persisted = readPersistedLazyHit(key);
  if (persisted) {
    _lazyPhotoCache.set(key, { url: persisted, ts: Date.now() });
    return persisted;
  }
  const existing = _lazyPhotoInflight.get(key);
  if (existing) return existing;

  const task = withLazySlot(async () => {
    try {
      const found = await autoAssociatePhotoForProduct(cleanName, opts);
      const url = found.source !== 'studio' && found.imageUrl ? found.imageUrl : null;
      _lazyPhotoCache.set(key, { url, ts: Date.now() });
      if (url) writePersistedLazyHit(key, url);
      return url;
    } catch {
      _lazyPhotoCache.set(key, { url: null, ts: Date.now() });
      return null;
    } finally {
      _lazyPhotoInflight.delete(key);
    }
  });

  _lazyPhotoInflight.set(key, task);
  return task;
}
