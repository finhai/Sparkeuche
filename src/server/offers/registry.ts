import { customUrlAdapter } from './adapters/customUrlAdapter';
import { kaufdaAdapter } from './adapters/kaufdaAdapter';
import { marktguruAdapter } from './adapters/marktguruAdapter';
import { mixMarktAdapter } from './adapters/mixMarktAdapter';
import { pennyJsonLdAdapter } from './adapters/pennyJsonLdAdapter';
import type { OfferSourceAdapter } from './types';

const adapters: OfferSourceAdapter[] = [
  customUrlAdapter,
  pennyJsonLdAdapter,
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
