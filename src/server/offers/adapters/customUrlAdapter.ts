import {
  classifyUnavailableSource,
  extractDirectJsonFeedOffers,
  extractEmbeddedJsonOffersFromHtml,
  extractHtmlOfferCards,
  extractJsonLdOffersFromHtml,
  extractMicrodataOffersFromHtml,
} from '../extractors';
import { BROWSER_USER_AGENT, safeFetchResponse } from '../http';
import type { AdapterFetchResult, OfferAdapterContext, OfferSourceAdapter } from '../types';

export const customUrlAdapter: OfferSourceAdapter = {
  id: 'custom_url',
  label: 'Eigene Markt-URL',
  supports(ctx: OfferAdapterContext): boolean {
    return Boolean(ctx.customConfig?.flyerUrl && ctx.customConfig.flyerUrl.trim().length > 0);
  },
  async fetch(ctx: OfferAdapterContext): Promise<AdapterFetchResult> {
    const rawUrl = (ctx.customConfig?.flyerUrl || '').trim();
    if (!rawUrl) {
      return {
        sourceId: 'custom_url',
        sourceLabel: 'Eigene Markt-URL',
        offers: [],
        pagesFetched: 0,
        status: 'unsupported',
        reason: 'Keine Angebots-URL hinterlegt.',
      };
    }

    try {
      const res = await safeFetchResponse(
        rawUrl,
        {
          'User-Agent': BROWSER_USER_AGENT,
          Accept: 'application/json, text/html, application/xhtml+xml, application/xml;q=0.9, */*;q=0.8',
          'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
        },
        10000,
        ctx.signal
      );

      if (res.status < 200 || res.status >= 300 || !res.text) {
        const info = classifyUnavailableSource({
          status: res.status,
          contentType: res.contentType,
          bodyText: res.text,
          url: res.finalUrl || rawUrl,
        });
        return {
          sourceId: 'custom_url',
          sourceLabel: 'Eigene Markt-URL',
          offers: [],
          pagesFetched: 0,
          status: info.status,
          reason: info.reason,
        };
      }

      const trimmed = res.text.trim();
      const isJsonResponse =
        res.contentType.includes('application/json') ||
        trimmed.startsWith('{') ||
        trimmed.startsWith('[');

      if (isJsonResponse) {
        const jsonOffers = extractDirectJsonFeedOffers(trimmed, ctx.store, ctx.weekKey, res.finalUrl, ctx.cap);
        if (jsonOffers.length > 0) {
          return {
            sourceId: 'custom_url',
            sourceLabel: 'Eigene URL (JSON-Feed)',
            offers: jsonOffers,
            pagesFetched: 1,
            truncated: jsonOffers.length >= ctx.cap,
            status: 'ok',
          };
        }
      }

      const jsonLdOffers = extractJsonLdOffersFromHtml(res.text, ctx.store, ctx.weekKey, res.finalUrl, ctx.cap);
      if (jsonLdOffers.length > 0) {
        return {
          sourceId: 'custom_url',
          sourceLabel: 'Eigene URL (JSON-LD)',
          offers: jsonLdOffers,
          pagesFetched: 1,
          truncated: jsonLdOffers.length >= ctx.cap,
          status: 'ok',
        };
      }

      const embeddedOffers = extractEmbeddedJsonOffersFromHtml(
        res.text,
        ctx.store,
        ctx.weekKey,
        res.finalUrl,
        ctx.cap
      );
      if (embeddedOffers.length > 0) {
        return {
          sourceId: 'custom_url',
          sourceLabel: 'Eigene URL (Embedded JSON)',
          offers: embeddedOffers,
          pagesFetched: 1,
          truncated: embeddedOffers.length >= ctx.cap,
          status: 'ok',
        };
      }

      const microOffers = extractMicrodataOffersFromHtml(
        res.text,
        ctx.store,
        ctx.weekKey,
        res.finalUrl,
        ctx.cap
      );
      if (microOffers.length > 0) {
        return {
          sourceId: 'custom_url',
          sourceLabel: 'Eigene URL (Microdata)',
          offers: microOffers,
          pagesFetched: 1,
          truncated: microOffers.length >= ctx.cap,
          status: 'ok',
        };
      }

      const cardOffers = extractHtmlOfferCards(
        res.text,
        ctx.store,
        ctx.weekKey,
        res.finalUrl,
        ctx.cap
      );
      if (cardOffers.length > 0) {
        return {
          sourceId: 'custom_url',
          sourceLabel: 'Eigene URL (HTML-Kacheln)',
          offers: cardOffers,
          pagesFetched: 1,
          truncated: cardOffers.length >= ctx.cap,
          status: 'ok',
        };
      }

      const info = classifyUnavailableSource({
        status: res.status,
        contentType: res.contentType,
        bodyText: res.text,
        url: res.finalUrl || rawUrl,
      });
      return {
        sourceId: 'custom_url',
        sourceLabel: 'Eigene Markt-URL',
        offers: [],
        pagesFetched: 1,
        status: info.status,
        reason: info.reason,
      };
    } catch (err) {
      return {
        sourceId: 'custom_url',
        sourceLabel: 'Eigene Markt-URL',
        offers: [],
        pagesFetched: 0,
        status: 'unreachable',
        reason: err instanceof Error ? err.message : 'Angebots-URL nicht erreichbar.',
      };
    }
  },
};
