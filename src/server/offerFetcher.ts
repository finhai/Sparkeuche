export { kaufdaPublisherMatchesStore } from './offers/adapters/kaufdaAdapter';
export { advertiserMatchesStore } from './offers/adapters/marktguruAdapter';
export {
  classifyUnavailableSource,
  extractDirectJsonFeedOffers,
  extractEmbeddedJsonOffersFromHtml,
  extractHtmlOfferCards,
  extractJsonLdOffersFromHtml,
  extractMicrodataOffersFromHtml,
} from './offers/extractors';
export {
  assertSafePublicHttpUrl,
  getIsoWeekKey,
  MAX_CUSTOM_STORES,
  MAX_STORES_PER_REQUEST,
  splitDescriptionUnitAndBasePrice,
} from './offers/http';
export { getRegisteredOfferAdapters, registerOfferAdapter } from './offers/registry';
export {
  deduplicateStoreOffers,
  fetchWeeklyOffersDeterministic,
  probeOfferSource,
  type FetchOffersDirectOptions,
  type FetchOffersDirectResult,
  type ProbeOfferSourceOptions,
} from './offers/engine';
export type { AdapterFetchResult, CustomStoreInput, OfferAdapterContext, OfferSourceAdapter } from './offers/types';
