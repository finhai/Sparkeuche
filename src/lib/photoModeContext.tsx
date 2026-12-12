import { createContext, useContext } from 'react';
import type { PhotoMode } from './types';

export const PhotoModeContext = createContext<PhotoMode>('all');

export function usePhotoMode(): PhotoMode {
  return useContext(PhotoModeContext);
}
