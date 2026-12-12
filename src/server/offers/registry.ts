import { customUrlAdapter } from './adapters/customUrlAdapter';
import { hitAdapter } from './adapters/hitAdapter';
import { kaufdaAdapter } from './adapters/kaufdaAdapter';
import { marktguruAdapter } from './adapters/marktguruAdapter';
import { mixMarktAdapter } from './adapters/mixMarktAdapter';
import { pennyJsonLdAdapter } from './adapters/pennyJsonLdAdapter';
import { reweAdapter } from './adapters/reweAdapter';
import type { OfferSourceAdapter } from './types';

const adapters: OfferSourceAdapter[] = [
  customUrlAdapter,
  pennyJsonLdAdapter,
  reweAdapter,
  hitAdapter,
  mixMarktAdapter,
  marktguruAdapter,
  kaufdaAdapter,
];

export function getRegisteredOfferAdapters(): readonly OfferSourceAdapter[] {
  return adapters;
}

export function registerOfferAdapter(adapter: OfferSourceAdapter): void {
  const existingIdx = adapters.findIndex((a) => a.id === adapter.id);
  if (existingIdx >= 0) {
    adapters[existingIdx] = adapter;
  } else {
    adapters.unshift(adapter);
  }
}
