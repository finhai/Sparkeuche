import { storeMatches } from '../../../lib/domain';
import { extractHtmlOfferCards } from '../extractors';
import { BROWSER_USER_AGENT, safeFetchResponse } from '../http';
import type { AdapterFetchResult, OfferAdapterContext, OfferSourceAdapter } from '../types';

export const mixMarktAdapter: OfferSourceAdapter = {
  id: 'mix_markt',
  label: 'Mix Markt Direkt',
  supports(ctx: OfferAdapterContext): boolean {
    return storeMatches(ctx.store, 'Mix Markt');
  },
  async fetch(ctx: OfferAdapterContext): Promise<AdapterFetchResult> {
    try {
      const res = await safeFetchResponse(
        'https://www.mixmarkt.eu/de/germany/angebote/',
        {
          'User-Agent': BROWSER_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'de-DE,de;q=0.9',
        },
        9000,
        ctx.signal
      );
      if (res.status < 200 || res.status >= 300 || !res.text) {
        return {
          sourceId: 'mix_markt',
          sourceLabel: 'Mix Markt Direkt',
          offers: [],
          pagesFetched: 0,
          status: res.status === 403 || res.status === 429 ? 'blocked' : 'unreachable',
          reason: `Mix Markt: HTTP ${res.status}`,
        };
      }
      const offers = extractHtmlOfferCards(res.text, 'Mix Markt', ctx.weekKey, res.finalUrl, ctx.cap);
      return {
        sourceId: 'mix_markt',
        sourceLabel: 'Mix Markt Direkt',
        offers,
        pagesFetched: 1,
        truncated: offers.length >= ctx.cap,
        status: offers.length > 0 ? 'ok' : 'no_offers',
        reason: offers.length > 0 ? undefined : 'Mix Markt: Keine Angebots-Kacheln gefunden.',
      };
    } catch (err) {
      return {
        sourceId: 'mix_markt',
        sourceLabel: 'Mix Markt Direkt',
        offers: [],
        pagesFetched: 0,
        status: 'unreachable',
        reason: err instanceof Error ? err.message : 'Mix Markt nicht erreichbar.',
      };
    }
  },
};
