import {
  applyPackagingTagToName,
  detectContainerKind,
  detectKnownBrands,
  findMatchingStudioPhotos,
  getPackagingLabel,
  resolveIngredientIconKey,
  resolveProductPhotoUrl,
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
  brands?: string;
  packaging?: string;
  quantity?: string;
  image_front_small_url?: string;
  image_front_url?: string;
  image_url?: string;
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
  const toksA = a
    .toLowerCase()
    .split(/[^a-zäöüß0-9]+/)
    .filter((t) => t.length >= 3);
  const bLow = b.toLowerCase();
  if (toksA.length === 0) return 0;
  const hits = toksA.filter((t) => bLow.includes(t)).length;
  return hits / toksA.length;
}

async function fetchJsonWithTimeout(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs = 4500
): Promise<Record<string, unknown> | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller !== null ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const _QUERY_QUALIFIER_RE =
  /\b(?:fix|fettreduziert(?:e|er|es)?|light|fein(?:e|es|er)?|kernig(?:e|es|er)?|zart(?:e|es|er)?|extra|bio|classic|klassik|original|flüssig(?:e|es|er|en)?)\b/gi;

function buildFoodSearchFallbacks(rawQuery: string): {
  cleanTerm: string;
  brandedVariants: string[];
  coreTerms: string[];
} {
  const cleanTerm = rawQuery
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
  for (const candidate of [cleanTerm, normalized, stripQualifiers(normalized), strippedStore, stripQualifiers(strippedStore)]) {
    if (candidate.length >= 2) brandedSet.add(candidate);
  }

  const queryBrands = detectKnownBrands(normalized);
  const stripBrandWords = (s: string): string => {
    let out = s.replace(/\bdr\.?\s*oetker\b/gi, ' ');
    for (const brand of queryBrands) {
      const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(`(^|[^a-zäöüß0-9])${escaped}($|[^a-zäöüß0-9])`, 'gi'), ' ');
    }
    return stripQualifiers(out).replace(/^[\s\-–·:]+|[\s\-–·:]+$/g, '').trim();
  };

  const coreSet = new Set<string>();
  for (const candidate of [
    stripQualifiers(strippedStore),
    stripBrandWords(normalized),
    stripBrandWords(strippedStore),
  ]) {
    if (candidate.length >= 3) coreSet.add(candidate);
  }

  return {
    cleanTerm,
    brandedVariants: Array.from(brandedSet),
    coreTerms: Array.from(coreSet),
  };
}

async function fetchOpenFactsCandidates(
  query: string,
  ean: string,
  effectiveQuery: string,
  iconKey: string,
  category: string,
  fetchImpl: typeof fetch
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

  const primaryHosts: Array<{ host: string; source: 'openfoodfacts' | 'openbeautyfacts' }> =
    isDrugstoreOrHousehold
      ? [
          { host: 'https://de.openbeautyfacts.org', source: 'openbeautyfacts' },
          { host: 'https://de.openfoodfacts.org', source: 'openfoodfacts' },
        ]
      : [{ host: 'https://de.openfoodfacts.org', source: 'openfoodfacts' }];

  const fallbackHosts: Array<{ host: string; source: 'openfoodfacts' | 'openbeautyfacts' }> =
    isDrugstoreOrHousehold
      ? [{ host: 'https://world.openbeautyfacts.org', source: 'openbeautyfacts' }]
      : [{ host: 'https://world.openfoodfacts.org', source: 'openfoodfacts' }];

  const queryBrands = detectKnownBrands(query);

  const mapOffProduct = (
    raw: OffProductRaw,
    source: 'openfoodfacts' | 'openbeautyfacts',
    idx: number,
    scoringTarget: string,
    maxScoreCap?: number
  ): PhotoCandidate | null => {
    const imgUrl = raw.image_front_small_url || raw.image_front_url || raw.image_url;
    if (!isSafeHttpImageUrl(imgUrl) || seenUrls.has(imgUrl)) return null;
    const title = (raw.product_name_de || raw.product_name || query).trim();
    if (!title) return null;
    seenUrls.add(imgUrl);
    const brandStr = (raw.brands || '').split(',')[0]?.trim() || '';
    const pkgRaw = `${raw.packaging || ''} ${title}`.trim();
    const detectedPkg = detectContainerKind(pkgRaw, false);
    const pkgLabel = getPackagingLabel(detectedPkg);
    const candBrands = detectKnownBrands(`${brandStr} ${title}`);
    const competingBrand =
      queryBrands.length > 0 &&
      candBrands.length > 0 &&
      !queryBrands.some((b) => candBrands.includes(b));

    const scored = scorePhotoCandidate(scoringTarget, {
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
    const finalBrandConflict = scored.brandConflict || competingBrand;
    const cappedScore =
      maxScoreCap !== undefined ? Math.min(maxScoreCap, scored.score) : scored.score;
    return {
      ...scored,
      score: competingBrand ? Math.min(0.25, cappedScore) : cappedScore,
      brandConflict: finalBrandConflict,
      autoVerify: scored.autoVerify && !finalBrandConflict,
      reasons:
        competingBrand && !scored.brandConflict
          ? [...scored.reasons, `Markenkonflikt (${candBrands.join(', ')})`]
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
  const runSearchTerm = async (
    term: string,
    hostsToQuery: Array<{ host: string; source: 'openfoodfacts' | 'openbeautyfacts' }>,
    scoringTarget: string,
    maxScoreCap?: number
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
        const mapped = mapOffProduct(products[idx], hostInfo.source, idx, scoringTarget, maxScoreCap);
        if (mapped) {
          results.push(mapped);
          added += 1;
        }
      }
      if (added > 0) break;
    }
  };

  for (const term of brandedVariants) {
    const scoringTarget = term === cleanTerm ? effectiveQuery : term;
    await runSearchTerm(term, primaryHosts, scoringTarget);
    if (results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.7)) {
      return results;
    }
  }

  // Wenn DE keinen klaren Treffer liefert, international (world.openfoodfacts.org) + Markenkern-Fallback prüfen
  if (!results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.68)) {
    for (const term of brandedVariants.slice(0, 2)) {
      await runSearchTerm(term, fallbackHosts, term === cleanTerm ? effectiveQuery : term);
      if (results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.7)) {
        return results;
      }
    }
  }

  if (!results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.64)) {
    for (const coreTerm of coreTerms) {
      if (brandedVariants.some((v) => v.toLowerCase() === coreTerm.toLowerCase())) continue;
      await runSearchTerm(coreTerm, [...primaryHosts, ...fallbackHosts], coreTerm, 0.75);
      if (results.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.64)) {
        break;
      }
    }
  }

  return results;
}

async function fetchWikipediaFoodPhotoCandidates(
  query: string,
  iconKey: string,
  fetchImpl: typeof fetch
): Promise<PhotoCandidate[]> {
  const { coreTerms, brandedVariants } = buildFoodSearchFallbacks(query);
  const searchVariants = Array.from(
    new Set([...coreTerms, ...brandedVariants].filter((s) => s.length >= 3))
  );
  if (searchVariants.length === 0) return [];

  const results: PhotoCandidate[] = [];
  const seenUrls = new Set<string>();
  for (const term of searchVariants) {
    const apiUrl =
      'https://de.wikipedia.org/w/api.php?action=query&generator=search' +
      `&gsrsearch=${encodeURIComponent(term)}&gsrlimit=4` +
      '&prop=pageimages&piprop=thumbnail&pithumbsize=320&format=json&origin=*';
    const data = await fetchJsonWithTimeout(apiUrl, fetchImpl, 3800);
    const pagesObj = (data?.query as Record<string, unknown> | undefined)?.pages;
    if (!pagesObj || typeof pagesObj !== 'object') continue;

    for (const rawPage of Object.values(pagesObj as Record<string, unknown>)) {
      if (!rawPage || typeof rawPage !== 'object') continue;
      const page = rawPage as {
        pageid?: number;
        title?: string;
        thumbnail?: { source?: string; width?: number; height?: number };
      };
      const imgUrl = page.thumbnail?.source || '';
      const title = (page.title || '').trim();
      if (!imgUrl || !title || !isSafeHttpImageUrl(imgUrl) || seenUrls.has(imgUrl)) continue;
      if ((page.thumbnail?.width ?? 0) < 80 || (page.thumbnail?.height ?? 0) < 80) continue;
      seenUrls.add(imgUrl);

      const overlap = tokenMatchScore(term, title);
      // Generisches Produktfoto (Wikipedia) nur gegen den bereinigten Markenkern werten,
      // damit fehlende Handelsmarken keine echten Zutatenfotos blockieren.
      const scoringBase = coreTerms[0] || term;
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
      if (overlap >= 0.5 || scored.score >= 0.62) {
        results.push({
          ...scored,
          brandConflict: false,
          score: Math.min(0.76, Math.max(scored.score, overlap >= 0.9 ? 0.72 : 0.65)),
          autoVerify: overlap >= 0.8 && !scored.containerConflict,
        });
      }
    }
    if (results.length > 0) break;
  }
  return results;
}

/**
 * Sucht passende echte Produktbilder aus lokalem Produktkatalog, Prospekt-Angeboten,
 * Open*Facts DE, Wikipedia-Echtfotos und den lokalen Studio-Fotos.
 */
export async function searchClientPhotoCandidates(
  query: string,
  opts: SearchPhotoOptions = {}
): Promise<PhotoCandidate[]> {
  const packaging = opts.packaging ?? 'auto';
  const cleanEan = normalizeEan(opts.ean);
  const effectiveQuery =
    packaging !== 'auto' ? applyPackagingTagToName(query, packaging) : query.trim();
  const iconKey = resolveIngredientIconKey(effectiveQuery);
  const candidates: PhotoCandidate[] = [];

  // 1. Lokaler Produktkatalog (bereits bestätigte Artikel)
  for (const cat of searchLocalCatalog(cleanEan || query)) {
    if (!isSafeHttpImageUrl(cat.imageUrl)) continue;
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
      if (tokenMatchScore(query, off.product) < 0.5) continue;
      const pkg = detectContainerKind(`${off.product} ${off.unit}`, true);
      const pkgLabel = getPackagingLabel(pkg);
      candidates.push(
        scorePhotoCandidate(effectiveQuery, {
          id: `offer-${off.id}`,
          title: off.product,
          brand: off.store,
          packaging: pkgLabel,
          packagingLabel: pkgLabel,
          quantity: off.unit,
          iconKey: off.iconKey || iconKey,
          imageUrl: off.imageUrl,
          source: 'offer_db',
        })
      );
    }
  }

  // 3. Open*Facts DE & ggf. Wikipedia-Echtfoto (nur wenn nicht lokal-strikt / nicht ausgeschlossen)
  const allowExternal =
    !opts.localOnlyStrict &&
    !opts.excludeExternalImageEnrichment &&
    typeof (opts.fetchImpl ?? globalThis.fetch) === 'function';
  if (allowExternal) {
    const fetchFn = opts.fetchImpl ?? globalThis.fetch;
    const remote = await fetchOpenFactsCandidates(
      query,
      cleanEan,
      effectiveQuery,
      iconKey,
      opts.category ?? '',
      fetchFn
    );
    candidates.push(...remote);

    const hasStrongRemote = remote.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.7);
    if (!hasStrongRemote) {
      const wikiHits = await fetchWikipediaFoodPhotoCandidates(query, iconKey, fetchFn);
      candidates.push(...wikiHits);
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
      score:
        st.imageUrl === primaryStudioUrl
          ? Math.max(scored.score, 0.72)
          : Math.max(scored.score, 0.45),
    });
  }

  // Deduplizieren nach imageUrl und absteigend sortieren
  const byUrl = new Map<string, PhotoCandidate>();
  for (const cand of candidates) {
    if (!cand.imageUrl) continue;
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
  name: string,
  opts: SearchPhotoOptions & { amount?: string } = {}
): Promise<AutoPhotoResult> {
  const iconKey = resolveIngredientIconKey(name);
  const cleanEan = normalizeEan(opts.ean);

  // Sofort-Treffer aus lokalem Katalog
  const localHit = findLocalCatalogMatch(name, cleanEan);
  if (localHit && isSafeHttpImageUrl(localHit.imageUrl)) {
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
  let realUpdatedCount = 0;
  let studioAssignedCount = 0;

  const updatedItems = await Promise.all(
    items.map(async (item) => {
      const curUrl = (item.customImageDataUrl || '').trim();
      const hasRealPhoto = Boolean(curUrl && !curUrl.startsWith('/product-photos/'));
      if (hasRealPhoto && item.photoVerified) {
        return item;
      }

      const found = await autoAssociatePhotoForProduct(item.name, {
        ...opts,
        ean: item.barcode,
        category: item.category,
        amount: item.amount,
      });

      if (found.source !== 'studio' && found.imageUrl) {
        realUpdatedCount += 1;
        return {
          ...item,
          customImageDataUrl: found.imageUrl,
          barcode: found.ean || item.barcode,
          iconKey: found.iconKey || item.iconKey,
          photoVerified: true,
        };
      }

      if (!curUrl && found.imageUrl) {
        studioAssignedCount += 1;
        return {
          ...item,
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
  const maxItems = Math.max(1, Math.min(80, opts.limit ?? 36));
  let realUpdatedCount = 0;
  let attempted = 0;
  const updatedOffers: WeeklyOffer[] = [];

  for (const offer of offers) {
    const curUrl = (offer.imageUrl || '').trim();
    const hasRealPhoto = Boolean(curUrl && !curUrl.startsWith('/product-photos/'));
    if (hasRealPhoto || attempted >= maxItems) {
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

const _lazyPhotoCache = new Map<string, string | null>();
const _lazyPhotoInflight = new Map<string, Promise<string | null>>();
const _lazyWaitQueue: Array<() => void> = [];
let _lazyActiveCount = 0;
const _LAZY_MAX_CONCURRENT = 4;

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
    if (next) next();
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
  const cleanName = (name || '').trim();
  if (!cleanName) return null;
  const key = `${cleanName.toLowerCase()}::${normalizeEan(opts.ean)}::${opts.packaging ?? 'auto'}`;
  if (_lazyPhotoCache.has(key)) {
    return _lazyPhotoCache.get(key) ?? null;
  }
  const existing = _lazyPhotoInflight.get(key);
  if (existing) return existing;

  const task = withLazySlot(async () => {
    try {
      const found = await autoAssociatePhotoForProduct(cleanName, opts);
      const url = found.source !== 'studio' && found.imageUrl ? found.imageUrl : null;
      _lazyPhotoCache.set(key, url);
      return url;
    } catch {
      _lazyPhotoCache.set(key, null);
      return null;
    } finally {
      _lazyPhotoInflight.delete(key);
    }
  });

  _lazyPhotoInflight.set(key, task);
  return task;
}
