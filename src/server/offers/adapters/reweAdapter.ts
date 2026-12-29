import {
  computeDiscountPercent,
  computeNormalizedUnitPrice,
  deriveOfferCategory,
  resolveIngredientIconKey,
  storeMatches,
} from '../../../lib/domain';
import { detectOfferAppRequirement } from '../../../lib/offerAppRequirement';
import type { WeeklyOffer } from '../../../lib/types';
import {
  extractEmbeddedJsonOffersFromHtml,
  extractJsonLdOffersFromHtml,
} from '../extractors';
import { BROWSER_USER_AGENT, decodeHtmlEntities, safeFetchResponse } from '../http';
import type { AdapterFetchResult, OfferAdapterContext, OfferSourceAdapter } from '../types';

const DEFAULT_REWE_MARKET_ID = '840153';

export function sanitizeReweMarketId(raw?: string): string {
  const digits = String(raw || '').replace(/\D+/g, '').slice(0, 12);
  return digits.length >= 4 ? digits : DEFAULT_REWE_MARKET_ID;
}

export function parseReweStationaryPayload(
  data: unknown,
  weekKey: string,
  cap = 900
): Omit<WeeklyOffer, 'id'>[] {
  if (!data || typeof data !== 'object') return [];
  const rec = data as Record<string, unknown>;
  const validUntil = String(rec.untilDate || '').slice(0, 10);
  const validFrom = String(rec.fromDate || '').slice(0, 10);
  const categories = Array.isArray(rec.categories) ? rec.categories : [];
  const results: Omit<WeeklyOffer, 'id'>[] = [];

  for (const cat of categories) {
    if (!cat || typeof cat !== 'object') continue;
    const catObj = cat as Record<string, unknown>;
    const catTitle = decodeHtmlEntities(String(catObj.title || '')).trim();
    const offers = Array.isArray(catObj.offers) ? catObj.offers : [];

    for (const rawOffer of offers) {
      if (!rawOffer || typeof rawOffer !== 'object') continue;
      if (results.length >= cap) return results;
      const raw = rawOffer as Record<string, unknown>;
      const title = decodeHtmlEntities(String(raw.title || '')).replace(/\s+/g, ' ').trim();
      const priceData =
        raw.priceData && typeof raw.priceData === 'object'
          ? (raw.priceData as Record<string, unknown>)
          : {};
      const cents = priceData.price;
      const price =
        typeof cents === 'number' && Number.isFinite(cents) && cents > 0
          ? Math.round(cents) / 100
          : 0;
      if (!title || price <= 0 || price > 5000) continue;

      const unit = decodeHtmlEntities(String(raw.subtitle || ''))
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60);
      const rawBasePrice = decodeHtmlEntities(
        String(priceData.basePrice || raw.basePrice || '')
      ).trim();
      const basePrice =
        rawBasePrice.slice(0, 60) ||
        computeNormalizedUnitPrice(price, unit, title)?.label ||
        '';

      let originalPrice: number | undefined;
      const rawReg = priceData.regularPriceCents ?? priceData.strikePrice;
      if (typeof rawReg === 'number' && Number.isFinite(rawReg) && rawReg > 0) {
        const cand = rawReg > 50 ? Math.round(rawReg) / 100 : Math.round(rawReg * 100) / 100;
        if (cand > price) {
          originalPrice = cand;
        }
      }

      const images = Array.isArray(raw.images) ? raw.images : [];
      const firstImage = typeof images[0] === 'string' ? images[0].trim() : '';
      const imageUrl =
        firstImage.startsWith('http://') || firstImage.startsWith('https://')
          ? firstImage
          : undefined;

      const discPct = computeDiscountPercent(price, originalPrice);
      const rawDiscount = decodeHtmlEntities(String(priceData.discount || ''))
        .trim()
        .slice(0, 40);
      const saleLabel = rawDiscount || (discPct >= 5 ? `-${discPct}%` : undefined);
      const rawTags = Array.isArray(raw.tags)
        ? raw.tags.map((t) => (typeof t === 'string' ? t : '')).filter(Boolean)
        : [];
      const extraCond = [
        rawDiscount,
        typeof priceData.label === 'string' ? priceData.label : '',
        typeof priceData.loyaltyText === 'string' ? priceData.loyaltyText : '',
        typeof raw.note === 'string' ? raw.note : '',
        typeof raw.loyaltyBonus === 'string' ? raw.loyaltyBonus : '',
        ...rawTags,
      ]
        .filter((v) => v.trim().length > 0)
        .join(' · ');
      const appReq = detectOfferAppRequirement({
        store: 'Rewe',
        product: title,
        saleLabel,
        conditions: extraCond,
      });

      results.push({
        store: 'Rewe',
        product: title.slice(0, 140),
        price,
        originalPrice,
        unit,
        basePrice,
        validFrom: validFrom || undefined,
        validUntil,
        saleLabel,
        ...(appReq
          ? {
              requiresApp: true,
              appProgram: appReq.appProgram,
              ...(appReq.nonAppPrice !== undefined && appReq.nonAppPrice > price
                ? { nonAppPrice: appReq.nonAppPrice }
                : {}),
            }
          : {}),
        offerCategory: deriveOfferCategory(title, catTitle, unit),
        weekKey,
        iconKey: resolveIngredientIconKey(title),
        imageUrl,
      });
    }
  }

  return results;
}

export const reweAdapter: OfferSourceAdapter = {
  id: 'rewe_direct',
  label: 'REWE Direkt',
  supports(ctx: OfferAdapterContext): boolean {
    return storeMatches(ctx.store, 'Rewe');
  },
  async fetch(ctx: OfferAdapterContext): Promise<AdapterFetchResult> {
    const marketId = sanitizeReweMarketId(ctx.reweMarketId);
    let apiStatus = 0;
    let apiReason = '';

    try {
      const apiRes = await safeFetchResponse(
        `https://mobile-clients-api.rewe.de/api/stationary-offers/${marketId}`,
        {
          'User-Agent': BROWSER_USER_AGENT,
          Accept: 'application/json, text/plain, */*',
          'Accept-Language': 'de-DE,de;q=0.9',
        },
        8000,
        ctx.signal,
        8 * 1024 * 1024
      );
      apiStatus = apiRes.status;
      if (apiRes.status >= 200 && apiRes.status < 300 && apiRes.text) {
        try {
          const parsedJson = JSON.parse(apiRes.text) as unknown;
          const offers = parseReweStationaryPayload(parsedJson, ctx.weekKey, ctx.cap);
          if (offers.length > 0) {
            return {
              sourceId: 'rewe_direct',
              sourceLabel: 'REWE Markt-API',
              offers,
              pagesFetched: 1,
              truncated: offers.length >= ctx.cap,
              status: 'ok',
            };
          }
        } catch {
          apiReason = 'REWE API lieferte ungültiges JSON.';
        }
      } else if (apiRes.status === 401 || apiRes.status === 403 || apiRes.status === 429) {
        apiReason = `REWE API blockiert (HTTP ${apiRes.status})`;
      } else if (apiRes.status > 0) {
        apiReason = `REWE API HTTP ${apiRes.status}`;
      }
    } catch (err) {
      apiReason = err instanceof Error ? err.message : 'REWE API nicht erreichbar.';
    }

    try {
      const webRes = await safeFetchResponse(
        'https://www.rewe.de/angebote/',
        {
          'User-Agent': BROWSER_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
          Referer: 'https://www.rewe.de/',
        },
        9000,
        ctx.signal
      );

      if (webRes.status >= 200 && webRes.status < 300 && webRes.text) {
        let webOffers = extractJsonLdOffersFromHtml(
          webRes.text,
          'Rewe',
          ctx.weekKey,
          webRes.finalUrl,
          ctx.cap
        );
        if (webOffers.length === 0) {
          webOffers = extractEmbeddedJsonOffersFromHtml(
            webRes.text,
            'Rewe',
            ctx.weekKey,
            webRes.finalUrl,
            ctx.cap
          );
        }
        if (webOffers.length > 0) {
          return {
            sourceId: 'rewe_direct',
            sourceLabel: 'REWE Website',
            offers: webOffers,
            pagesFetched: 1,
            truncated: webOffers.length >= ctx.cap,
            status: 'ok',
          };
        }
      } else if (webRes.status === 401 || webRes.status === 403 || webRes.status === 429) {
        return {
          sourceId: 'rewe_direct',
          sourceLabel: 'REWE Direkt',
          offers: [],
          pagesFetched: 0,
          status: 'blocked',
          reason: apiReason || `REWE Website blockiert (HTTP ${webRes.status}).`,
        };
      }
    } catch {
      // Fallback errors will be merged with aggregator adapters (KaufDA / Marktguru)
    }

    return {
      sourceId: 'rewe_direct',
      sourceLabel: 'REWE Direkt',
      offers: [],
      pagesFetched: 0,
      status:
        apiStatus === 401 || apiStatus === 403 || apiStatus === 429
          ? 'blocked'
          : apiReason
            ? 'unreachable'
            : 'no_offers',
      reason: apiReason || 'REWE direkt: Keine strukturierten Angebotsdaten gefunden.',
    };
  },
};
