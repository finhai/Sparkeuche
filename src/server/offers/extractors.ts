import {
  cleanOfferDisplayName,
  computeDiscountPercent,
  computeNormalizedUnitPrice,
  deriveOfferCategory,
  resolveIngredientIconKey,
} from '../../lib/domain';
import { detectOfferAppRequirement } from '../../lib/offerAppRequirement';
import type { OfferSourceStatus, WeeklyOffer } from '../../lib/types';
import {
  decodeHtmlEntities,
  parsePriceNumber,
  splitDescriptionUnitAndBasePrice,
} from './http';

function typeNames(node: Record<string, unknown>): string[] {
  const raw = node['@type'];
  if (typeof raw === 'string') return [raw.split('/').pop()!.trim().toLowerCase()];
  if (Array.isArray(raw)) {
    return raw.map((t) => String(t).split('/').pop()!.trim().toLowerCase()).filter(Boolean);
  }
  return [];
}

function extractImageFromNode(rawImg: unknown, baseUrl: string): string {
  if (typeof rawImg === 'string') {
    const trimmed = rawImg.trim();
    if (!trimmed) return '';
    try {
      const abs = baseUrl ? new URL(trimmed, baseUrl).toString() : trimmed;
      return abs.startsWith('http://') || abs.startsWith('https://') ? abs : '';
    } catch {
      return '';
    }
  }
  if (Array.isArray(rawImg)) {
    for (const entry of rawImg) {
      const found = extractImageFromNode(entry, baseUrl);
      if (found) return found;
    }
  }
  if (rawImg && typeof rawImg === 'object') {
    const obj = rawImg as Record<string, unknown>;
    for (const key of ['url', 'contentUrl', 'thumbnailUrl', 'src', 'medium']) {
      const found = extractImageFromNode(obj[key], baseUrl);
      if (found) return found;
    }
  }
  return '';
}

function buildOfferRecord(params: {
  store: string;
  product: string;
  price: number;
  originalPrice?: number;
  unit?: string;
  basePrice?: string;
  validFrom?: string;
  validUntil?: string;
  rawCategory?: string;
  imageUrl?: string;
  saleLabel?: string;
  weekKey: string;
}): Omit<WeeklyOffer, 'id'> | null {
  const product = decodeHtmlEntities(params.product).replace(/\s+/g, ' ').trim();
  if (product.length < 2 || params.price <= 0 || params.price > 5000) return null;
  const unit = decodeHtmlEntities(params.unit || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const originalPrice =
    params.originalPrice && params.originalPrice > params.price ? params.originalPrice : undefined;
  const basePrice =
    (params.basePrice || '').trim().slice(0, 60) ||
    computeNormalizedUnitPrice(params.price, unit, product)?.label ||
    '';
  const discPct = computeDiscountPercent(params.price, originalPrice);
  const saleLabel = (params.saleLabel || '').trim().slice(0, 40) || (discPct >= 5 ? `-${discPct}%` : undefined);
  const appReq = detectOfferAppRequirement({
    store: params.store,
    product,
    saleLabel,
    description: unit,
  });
  return {
    store: params.store,
    product: product.slice(0, 140),
    price: params.price,
    originalPrice,
    unit,
    basePrice,
    validFrom: params.validFrom ? params.validFrom.slice(0, 10) : undefined,
    validUntil: (params.validUntil || '').slice(0, 10),
    saleLabel,
    ...(appReq
      ? {
          requiresApp: true,
          appProgram: appReq.appProgram,
          ...(appReq.nonAppPrice !== undefined && appReq.nonAppPrice > params.price
            ? { nonAppPrice: appReq.nonAppPrice }
            : {}),
        }
      : {}),
    offerCategory: deriveOfferCategory(product, params.rawCategory || '', unit),
    weekKey: params.weekKey,
    iconKey: resolveIngredientIconKey(product),
    imageUrl: params.imageUrl || undefined,
  };
}

export function extractJsonLdOffersFromHtml(
  htmlText: string,
  store: string,
  weekKey: string,
  baseUrl = '',
  cap = 450
): Omit<WeeklyOffer, 'id'>[] {
  const offers: Omit<WeeklyOffer, 'id'>[] = [];
  const scriptRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;

  const walk = (node: unknown, categoryHint = '', depth = 0) => {
    if (depth > 12 || offers.length >= cap || !node) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, categoryHint, depth + 1);
      return;
    }
    if (typeof node !== 'object') return;
    const obj = node as Record<string, unknown>;
    const types = typeNames(obj);
    const nextCategory =
      types.includes('offercatalog') && typeof obj.name === 'string'
        ? decodeHtmlEntities(obj.name).trim()
        : categoryHint;

    if (types.includes('product') || types.includes('individualproduct')) {
      const rawName = decodeHtmlEntities(String(obj.name || '')).trim();
      if (!rawName) return;
      const brandRaw = obj.brand;
      const brand =
        typeof brandRaw === 'string'
          ? decodeHtmlEntities(brandRaw).trim()
          : brandRaw && typeof brandRaw === 'object'
            ? decodeHtmlEntities(String((brandRaw as Record<string, unknown>).name || '')).trim()
            : '';
      const rawCombined =
        brand && !rawName.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${rawName}` : rawName;
      const product = cleanOfferDisplayName(rawCombined);

      const rawOffers = obj.offers;
      const offerObjs = Array.isArray(rawOffers)
        ? rawOffers.filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
        : rawOffers && typeof rawOffers === 'object'
          ? Array.isArray((rawOffers as Record<string, unknown>).offers)
            ? ((rawOffers as Record<string, unknown>).offers as Record<string, unknown>[])
            : [rawOffers as Record<string, unknown>]
          : [];

      const { unit, basePrice: descBasePrice } = splitDescriptionUnitAndBasePrice(String(obj.description || ''));
      const prodImg = extractImageFromNode(obj.image, baseUrl);
      const rawCat = decodeHtmlEntities(String(obj.category || nextCategory || '')).trim();

      for (const offerObj of offerObjs) {
        const price = parsePriceNumber(offerObj.price ?? offerObj.lowPrice);
        if (price <= 0) continue;
        const high = parsePriceNumber(offerObj.highPrice);
        const rec = buildOfferRecord({
          store,
          product,
          price,
          originalPrice: high > price ? high : undefined,
          unit,
          basePrice: descBasePrice,
          validFrom: String(offerObj.validFrom || ''),
          validUntil: String(offerObj.priceValidUntil || offerObj.validThrough || ''),
          rawCategory: rawCat,
          imageUrl: extractImageFromNode(offerObj.image, baseUrl) || prodImg,
          weekKey,
        });
        if (rec) offers.push(rec);
        if (offers.length >= cap) return;
      }
      return;
    }

    if (types.includes('offer') && obj.itemOffered && typeof obj.itemOffered === 'object') {
      const merged = { ...(obj.itemOffered as Record<string, unknown>), offers: obj };
      walk(merged, nextCategory, depth + 1);
      return;
    }

    for (const key of ['@graph', 'itemListElement', 'hasOfferCatalog', 'mainEntity', 'item', 'offers', 'about']) {
      if (obj[key] !== undefined) {
        walk(obj[key], nextCategory, depth + 1);
      }
    }
  };

  for (const match of htmlText.matchAll(scriptRe)) {
    const rawJson = (match[1] || '').trim();
    if (!rawJson) continue;
    try {
      walk(JSON.parse(rawJson));
    } catch {
      // Ignore malformed JSON-LD blocks
    }
    if (offers.length >= cap) break;
  }
  return offers;
}

function walkGenericJsonOffers(
  node: unknown,
  store: string,
  weekKey: string,
  baseUrl: string,
  out: Omit<WeeklyOffer, 'id'>[],
  cap: number,
  categoryHint = '',
  depth = 0
): void {
  if (depth > 10 || out.length >= cap || !node) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      walkGenericJsonOffers(item, store, weekKey, baseUrl, out, cap, categoryHint, depth + 1);
      if (out.length >= cap) return;
    }
    return;
  }
  if (typeof node !== 'object') return;
  const obj = node as Record<string, unknown>;
  const nextCat = String(obj.categoryName || obj.offerCategory || obj.category || categoryHint || '').trim();

  const title = String(obj.product || obj.productName || obj.title || obj.headline || obj.name || '').trim();
  const priceData =
    obj.priceData && typeof obj.priceData === 'object' ? (obj.priceData as Record<string, unknown>) : null;

  let price = 0;
  let originalPrice: number | undefined;
  let basePrice = String(obj.basePrice || obj.pricePerUnit || '').trim();

  if (priceData) {
    const rawP = priceData.price ?? priceData.offerPrice;
    price =
      typeof rawP === 'number' && rawP > 25 && Number.isInteger(rawP)
        ? Math.round(rawP) / 100
        : parsePriceNumber(rawP);
    const rawReg = priceData.regularPriceCents ?? priceData.strikePrice ?? priceData.oldPrice;
    const candOrig =
      typeof rawReg === 'number' && rawReg > 50 && Number.isInteger(rawReg)
        ? Math.round(rawReg) / 100
        : parsePriceNumber(rawReg);
    if (candOrig > price && price > 0) originalPrice = candOrig;
    if (!basePrice) basePrice = String(priceData.basePrice || '').trim();
  } else {
    for (const pk of ['offerPrice', 'promoPrice', 'price', 'currentPrice', 'salePrice']) {
      const cand = parsePriceNumber(obj[pk]);
      if (cand > 0) {
        price = cand;
        break;
      }
    }
    if (price > 0) {
      for (const ok of ['originalPrice', 'oldPrice', 'strikePrice', 'regularPrice']) {
        const cand = parsePriceNumber(obj[ok]);
        if (cand > price) {
          originalPrice = cand;
          break;
        }
      }
    }
  }

  const looksLikeProductNode =
    Boolean(title) &&
    price > 0 &&
    ('price' in obj || 'offerPrice' in obj || 'promoPrice' in obj || 'priceData' in obj || 'salePrice' in obj);

  if (looksLikeProductNode) {
    const rec = buildOfferRecord({
      store,
      product: title,
      price,
      originalPrice,
      unit: String(obj.unit || obj.subtitle || obj.quantity || '').trim(),
      basePrice,
      validFrom: String(obj.validFrom || obj.fromDate || ''),
      validUntil: String(obj.validUntil || obj.untilDate || obj.priceValidUntil || ''),
      rawCategory: nextCat,
      imageUrl: extractImageFromNode(obj.imageUrl ?? obj.images ?? obj.image, baseUrl),
      saleLabel: String(obj.saleLabel || obj.badge || obj.discount || '').trim(),
      weekKey,
    });
    if (rec) out.push(rec);
    return;
  }

  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') {
      walkGenericJsonOffers(val, store, weekKey, baseUrl, out, cap, nextCat, depth + 1);
      if (out.length >= cap) return;
    }
  }
}

export function extractDirectJsonFeedOffers(
  jsonText: string,
  store: string,
  weekKey: string,
  baseUrl = '',
  cap = 450
): Omit<WeeklyOffer, 'id'>[] {
  try {
    const parsed = JSON.parse(jsonText);
    const out: Omit<WeeklyOffer, 'id'>[] = [];
    walkGenericJsonOffers(parsed, store, weekKey, baseUrl, out, cap);
    return out;
  } catch {
    return [];
  }
}

export function extractEmbeddedJsonOffersFromHtml(
  htmlText: string,
  store: string,
  weekKey: string,
  baseUrl = '',
  cap = 450
): Omit<WeeklyOffer, 'id'>[] {
  const out: Omit<WeeklyOffer, 'id'>[] = [];
  const jsonScriptRe =
    /<script[^>]+(?:id=["']__NEXT_DATA__["']|type=["']application\/json["'])[^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of htmlText.matchAll(jsonScriptRe)) {
    const raw = (match[1] || '').trim();
    if (!raw || raw.length < 10) continue;
    try {
      walkGenericJsonOffers(JSON.parse(raw), store, weekKey, baseUrl, out, cap);
    } catch {
      // Ignore invalid JSON script blocks
    }
    if (out.length >= cap) break;
  }
  return out;
}

export function extractMicrodataOffersFromHtml(
  htmlText: string,
  store: string,
  weekKey: string,
  baseUrl = '',
  cap = 300
): Omit<WeeklyOffer, 'id'>[] {
  const out: Omit<WeeklyOffer, 'id'>[] = [];
  // Match Schema.org Microdata product blocks: itemtype="http(s)://schema.org/Product"
  const blocks = htmlText.split(/itemtype=["']https?:\/\/schema\.org\/(?:Individual)?Product["']/i).slice(1);
  for (const chunk of blocks) {
    if (out.length >= cap) break;
    const windowText = chunk.slice(0, 6000);
    const nameMatch =
      windowText.match(/itemprop=["']name["'][^>]*content=["']([^"']{2,140})["']/i) ||
      windowText.match(/itemprop=["']name["'][^>]*>([^<]{2,140})</i);
    const priceMatch =
      windowText.match(/itemprop=["']price["'][^>]*content=["']([^"']+)["']/i) ||
      windowText.match(/itemprop=["']price["'][^>]*>([^<]{1,32})</i);
    if (!nameMatch?.[1] || !priceMatch?.[1]) continue;
    const price = parsePriceNumber(priceMatch[1]);
    if (price <= 0) continue;
    const imgMatch =
      windowText.match(/itemprop=["']image["'][^>]*content=["']([^"']+)["']/i) ||
      windowText.match(/itemprop=["']image["'][^>]*src=["']([^"']+)["']/i);
    const descMatch = windowText.match(/itemprop=["']description["'][^>]*>([^<]{2,120})</i);
    const { unit, basePrice } = splitDescriptionUnitAndBasePrice(descMatch?.[1] || '');
    const rec = buildOfferRecord({
      store,
      product: nameMatch[1],
      price,
      unit,
      basePrice,
      imageUrl: imgMatch?.[1] ? extractImageFromNode(imgMatch[1], baseUrl) : '',
      weekKey,
    });
    if (rec) out.push(rec);
  }
  return out;
}

export function classifyUnavailableSource(params: {
  status: number;
  contentType: string;
  bodyText: string;
  url: string;
}): { status: OfferSourceStatus; reason: string } {
  const { status, contentType, bodyText, url } = params;
  const lowUrl = url.toLowerCase();
  const lowBody = bodyText.toLowerCase();

  if (status === 401 || status === 403 || status === 429) {
    return {
      status: 'blocked',
      reason: `Website blockiert automatische Abrufe (HTTP ${status}) — Angebote bitte über Bon-/Prospekt-Scan oder manuell pflegen.`,
    };
  }
  if (status < 200 || status >= 400) {
    return {
      status: 'unreachable',
      reason: `Website lieferte HTTP ${status}.`,
    };
  }
  if (contentType.includes('application/pdf') || lowUrl.endsWith('.pdf')) {
    return {
      status: 'js_only',
      reason: 'URL verweist auf ein PDF-Prospekt — bitte im Inbox-Tab als Prospekt scannen.',
    };
  }
  if (
    lowBody.includes('cf-browser-verification') ||
    lowBody.includes('just a moment...') ||
    lowBody.includes('access denied')
  ) {
    return {
      status: 'blocked',
      reason: 'Website nutzt Bot-Schutz (Cloudflare/Akamai) — Abruf nicht direkt möglich.',
    };
  }
  const hasSpaMount =
    /<div\s+id=["'](?:root|app|__nuxt)["'][^>]*>\s*<\/div>/i.test(bodyText) ||
    lowBody.includes('enable javascript');
  const euroMentions = (bodyText.match(/€|eur\b/gi) || []).length;
  if (hasSpaMount || euroMentions < 2) {
    return {
      status: 'js_only',
      reason: 'Seite lädt Inhalte erst dynamisch im Browser (JS-App) oder enthält keine strukturierten Preisdaten.',
    };
  }
  return {
    status: 'no_offers',
    reason: 'Keine maschinenlesbaren Angebotsdaten (JSON-LD, JSON-Feed, Microdata oder Angebots-Kacheln) auf der Seite gefunden.',
  };
}

export function extractHtmlOfferCards(
  htmlText: string,
  store: string,
  weekKey: string,
  baseUrl = '',
  cap = 250
): Omit<WeeklyOffer, 'id'>[] {
  const out: Omit<WeeklyOffer, 'id'>[] = [];

  // 1. Mix-Markt / TYPO3 card structure: <img src="..."> ... <div class="text_holder"><div class="head">Title</div><div class="note">Unit Base</div>...<div class="price"> 2,39 € </div>
  const mixChunks = htmlText.split(/class=["'][^"']*text_holder[^"']*["']/i);
  if (mixChunks.length > 1) {
    for (let i = 1; i < mixChunks.length && out.length < cap; i += 1) {
      const prevChunk = mixChunks[i - 1].slice(-800);
      const chunk = mixChunks[i].slice(0, 1400);
      const headMatch = chunk.match(/class=["'][^"']*\bhead\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
      const priceMatch = chunk.match(/class=["'](?:[^"']*\s)?price(?:\s[^"']*)?["'][^>]*>([\s\S]*?)<\/div>/i);
      if (!headMatch?.[1] || !priceMatch?.[1]) continue;

      const title = decodeHtmlEntities(headMatch[1].replace(/<[^>]+>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim();
      const price = parsePriceNumber(priceMatch[1].replace(/<[^>]+>/g, ' '));
      if (!title || price <= 0) continue;

      const oldMatch = chunk.match(/class=["'](?:[^"']*\s)?price-old(?:\s[^"']*)?["'][^>]*>([\s\S]*?)<\/div>/i);
      const originalPrice = oldMatch?.[1]
        ? parsePriceNumber(oldMatch[1].replace(/<[^>]+>/g, ' '))
        : undefined;

      const noteMatch = chunk.match(/class=["'][^"']*\bnote\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
      const noteClean = noteMatch?.[1]
        ? decodeHtmlEntities(noteMatch[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
        : '';
      const unitSplit = splitDescriptionUnitAndBasePrice(noteClean);

      const imgMatch = prevChunk.match(/<img[^>]+src=["']([^"']+)["']/i);
      const imageUrl = imgMatch?.[1] ? extractImageFromNode(imgMatch[1], baseUrl) : '';

      const rec = buildOfferRecord({
        store,
        product: title,
        price,
        originalPrice: originalPrice && originalPrice > price ? originalPrice : undefined,
        unit: unitSplit.unit || noteClean.slice(0, 40),
        basePrice: unitSplit.basePrice,
        imageUrl,
        weekKey,
      });
      if (rec) out.push(rec);
    }
    if (out.length > 0) return out;
  }

  // 2. Generic semantic HTML offer cards (<article|li|div with product/offer/deal/artikel class containing a heading + € price)
  const cardRe =
    /<(?:article|li|div)[^>]+class=["'][^"']*(?:product|offer|angebot|deal|artikel|tile|card)[^"']*["'][^>]*>([\s\S]{30,1800}?)<\/(?:article|li|div)>/gi;
  for (const match of htmlText.matchAll(cardRe)) {
    if (out.length >= cap) break;
    const block = match[1];
    if (/versandkosten|mindestbestellwert|warenkorb|newsletter|cookie/i.test(block)) continue;
    const priceMatch = block.match(/(\d{1,3}[.,]\d{2})\s*€|€\s*(\d{1,3}[.,]\d{2})/);
    if (!priceMatch) continue;
    const price = parsePriceNumber(priceMatch[1] || priceMatch[2]);
    if (price <= 0) continue;

    const titleMatch =
      block.match(/<(?:h[1-5]|strong|a|span)[^>]*class=["'][^"']*(?:title|name|head|product)[^"']*["'][^>]*>([\s\S]{3,160}?)<\//i) ||
      block.match(/<h[2-5][^>]*>([\s\S]{3,160}?)<\/h[2-5]>/i);
    if (!titleMatch?.[1]) continue;
    const title = decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (title.length < 3 || /^\d+[.,]\d+/.test(title)) continue;

    const imgMatch = block.match(/<img[^>]+(?:data-src|src)=["']([^"']+)["']/i);
    const imageUrl = imgMatch?.[1] ? extractImageFromNode(imgMatch[1], baseUrl) : '';

    const rec = buildOfferRecord({
      store,
      product: title,
      price,
      imageUrl,
      weekKey,
    });
    if (rec) out.push(rec);
  }

  return out;
}

