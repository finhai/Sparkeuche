import { storeMatches } from '../../../lib/domain';
import { extractJsonLdOffersFromHtml } from '../extractors';
import { BROWSER_USER_AGENT, safeFetchResponse } from '../http';
import type { AdapterFetchResult, OfferAdapterContext, OfferSourceAdapter } from '../types';

export const pennyJsonLdAdapter: OfferSourceAdapter = {
  id: 'penny_jsonld',
  label: 'Penny JSON-LD',
  supports(ctx: OfferAdapterContext): boolean {
    return storeMatches(ctx.store, 'Penny');
  },
  async fetch(ctx: OfferAdapterContext): Promise<AdapterFetchResult> {
    try {
      const res = await safeFetchResponse(
        'https://www.penny.de/angebote',
        {
          'User-Agent': BROWSER_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
          Referer: 'https://www.penny.de/',
        },
        10000,
        ctx.signal
      );
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        return {
          sourceId: 'penny_jsonld',
          sourceLabel: 'Penny JSON-LD',
          offers: [],
          pagesFetched: 0,
          status: 'blocked',
          reason: `Penny direkt blockiert (HTTP ${res.status}).`,
        };
      }
      if (res.status < 200 || res.status >= 300 || !res.text) {
        return {
          sourceId: 'penny_jsonld',
          sourceLabel: 'Penny JSON-LD',
          offers: [],
          pagesFetched: 0,
          status: 'unreachable',
          reason: `Penny direkt: HTTP ${res.status}`,
        };
      }
      const offers = extractJsonLdOffersFromHtml(res.text, 'Penny', ctx.weekKey, res.finalUrl, ctx.cap);
      return {
        sourceId: 'penny_jsonld',
        sourceLabel: 'Penny JSON-LD',
        offers,
        pagesFetched: 1,
        truncated: offers.length >= ctx.cap,
        status: offers.length > 0 ? 'ok' : 'no_offers',
        reason: offers.length > 0 ? undefined : 'Penny direkt: Keine JSON-LD-Angebote gefunden.',
      };
    } catch (err) {
      return {
        sourceId: 'penny_jsonld',
        sourceLabel: 'Penny JSON-LD',
        offers: [],
        pagesFetched: 0,
        status: 'unreachable',
        reason: err instanceof Error ? err.message : 'Penny nicht erreichbar.',
      };
    }
  },
};
