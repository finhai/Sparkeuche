import type { OfferSourceStatus, WeeklyOffer } from '../../lib/types';

export interface CustomStoreInput {
  name: string;
  flyerUrl?: string;
  searchQuery?: string;
}

export interface OfferAdapterContext {
  store: string;
  zipCode: string;
  reweMarketId?: string;
  weekKey: string;
  cap: number;
  customConfig?: CustomStoreInput;
  signal?: AbortSignal;
}

export interface AdapterFetchResult {
  sourceId: string;
  sourceLabel: string;
  offers: Omit<WeeklyOffer, 'id'>[];
  pagesFetched: number;
  truncated?: boolean;
  status: OfferSourceStatus;
  reason?: string;
}

export interface OfferSourceAdapter {
  id: string;
  label: string;
  supports(ctx: OfferAdapterContext): boolean;
  fetch(ctx: OfferAdapterContext): Promise<AdapterFetchResult>;
}
