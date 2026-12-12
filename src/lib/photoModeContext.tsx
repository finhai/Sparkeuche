import { createContext, useContext } from 'react';
import type { PhotoMode } from './types';

export const PhotoModeContext = createContext<PhotoMode>('real_only');

export function usePhotoMode(): PhotoMode {
  return useContext(PhotoModeContext);
}

export interface PhotoEnrichmentConfig {
  allowExternalAutoLookup: boolean;
  reloadNonce?: number;
}

export const PhotoEnrichmentContext = createContext<PhotoEnrichmentConfig>({
  allowExternalAutoLookup: true,
  reloadNonce: 0,
});

export function usePhotoEnrichmentConfig(): PhotoEnrichmentConfig {
  return useContext(PhotoEnrichmentContext);
}
