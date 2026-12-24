import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Trash2, X } from 'lucide-react';
import {
  detectContainerKind,
  getPackagingLabel,
  resolveAccurateProductPhotoUrl,
  sanitizeProductName,
} from '../lib/domain';
import { usePhotoEnrichmentConfig, usePhotoMode } from '../lib/photoModeContext';
import { resolveBrowserImageSrc, resolveLazyRealPhotoUrl } from '../lib/productPhotoFinder';
import { resolveItemStorageGuidance } from '../lib/storageGuidance';
import type { InventoryCategory, PackagingKind, PhotoMode, StorageLocation } from '../lib/types';

interface ProductGlyphProps {
  iconKey: string;
  customImageDataUrl?: string;
  size?: 'xs' | 'sm' | 'md';
  label: string;
  amount?: string;
  packaging?: PackagingKind;
  category?: InventoryCategory;
  storageLocation?: StorageLocation;
  zoomable?: boolean;
  photoMode?: PhotoMode;
  onClearPhoto?: () => void;
  onEditPhoto?: () => void;
  onImageError?: () => void;
}

function buildProductMonogram(label: string): string {
  const words = (label || '')
    .replace(/[^a-zA-ZäöüÄÖÜß0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'SK';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase();
}

/**
 * Zeigt je nach globalem photoMode:
 * - 'real_only' (Standard): nur echte hochgeladene/Barcode-/Prospekt-/Live-Fotos (sonst ruhiges Monogramm, keine abstrakten Icons).
 * - 'all': echte Fotos → eindeutig passende Studiofotos (niemals generic_jar) → ruhiges Monogramm.
 * - 'icons_only': ausschließlich ruhige Verpackungs-Symbole.
 */
export const ProductGlyph: React.FC<ProductGlyphProps> = memo(({
  iconKey,
  customImageDataUrl,
  size = 'sm',
  label,
  amount = '',
  packaging,
  category,
  storageLocation,
  zoomable = false,
  photoMode: photoModeOverride,
  onClearPhoto,
  onEditPhoto,
  onImageError,
}) => {
  const contextMode = usePhotoMode();
  const { allowExternalAutoLookup, reloadNonce = 0 } = usePhotoEnrichmentConfig();
  const mode: PhotoMode = photoModeOverride ?? contextMode;
  const cleanLabel = useMemo(() => sanitizeProductName(label) || (label || '').trim(), [label]);
  const storageGuidance = useMemo(
    () =>
      resolveItemStorageGuidance({
        name: cleanLabel,
        category,
        packaging,
        storageLocation,
      }),
    [cleanLabel, category, packaging, storageLocation]
  );
  const studioUrl = useMemo(
    () => (mode === 'all' ? resolveAccurateProductPhotoUrl(cleanLabel, iconKey, amount, packaging) : null),
    [mode, cleanLabel, iconKey, amount, packaging]
  );
  const [customFailed, setCustomFailed] = useState(false);
  const [studioFailed, setStudioFailed] = useState(false);
  const [lazyRealUrl, setLazyRealUrl] = useState<string | null>(null);
  const [lazyFailed, setLazyFailed] = useState(false);
  const [userCleared, setUserCleared] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [hoverToastPos, setHoverToastPos] = useState<{ top: number; left: number; placement: 'above' | 'below' } | null>(null);
  const containerRef = useRef<HTMLDivElement | HTMLButtonElement | null>(null);

  const showStorageToast = () => {
    if (lightboxOpen || typeof window === 'undefined') return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const toastWidth = Math.min(288, window.innerWidth - 24);
    const estHeight = 148;
    const spaceBelow = window.innerHeight - rect.bottom;
    const placement: 'above' | 'below' = spaceBelow < estHeight + 16 && rect.top > estHeight + 16 ? 'above' : 'below';
    const rawLeft = rect.left;
    const left = Math.max(12, Math.min(rawLeft, window.innerWidth - toastWidth - 12));
    const top = placement === 'below' ? rect.bottom + 8 : Math.max(12, rect.top - 8);
    setHoverToastPos({ top, left, placement });
  };

  const hideStorageToast = () => setHoverToastPos(null);

  const hoverToastHandlers = {
    onMouseEnter: showStorageToast,
    onMouseLeave: hideStorageToast,
    onFocus: showStorageToast,
    onBlur: hideStorageToast,
  };

  const storageToastNode =
    hoverToastPos && !lightboxOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            role="tooltip"
            style={{
              position: 'fixed',
              top: hoverToastPos.top,
              left: hoverToastPos.left,
              width: Math.min(288, typeof window !== 'undefined' ? window.innerWidth - 24 : 288),
              transform: hoverToastPos.placement === 'above' ? 'translateY(-100%)' : undefined,
              backgroundColor: 'var(--sk-bg-elev)',
              borderColor: 'var(--sk-photo-border)',
              color: 'var(--sk-ink)',
            }}
            className="pointer-events-none z-[70] rounded-xl border p-3 shadow-2xl space-y-1.5 text-left"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-semibold leading-snug" style={{ color: 'var(--sk-ink-bright)' }}>
                {cleanLabel}
              </p>
              <span
                className="shrink-0 text-[10px] font-medium"
                style={{ color: 'var(--sk-accent-soft)' }}
              >
                Lagerung
              </span>
            </div>
            <p className="text-[11px] font-medium leading-snug" style={{ color: 'var(--sk-ink)' }}>
              {storageGuidance.locationLabel}
            </p>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--sk-ink-muted)' }}>
              {storageGuidance.tip}
            </p>
            <p className="text-[10px] leading-snug pt-1 border-t" style={{ borderColor: 'var(--sk-photo-border)', color: 'var(--sk-ink-dim)' }}>
              {storageGuidance.shelfSummary} · {storageGuidance.packagingReminder}
            </p>
          </div>,
          document.body
        )
      : null;

  const prevCustomKeyRef = useRef<string>(`${customImageDataUrl ?? ''}::${reloadNonce}`);
  const prevStudioKeyRef = useRef<string>(`${studioUrl ?? ''}::${reloadNonce}`);
  const prevLazyKeyRef = useRef<string>(`${label}::${amount}::${packaging ?? ''}::${reloadNonce}`);

  useEffect(() => {
    const nextKey = `${customImageDataUrl ?? ''}::${reloadNonce}`;
    if (prevCustomKeyRef.current === nextKey) return;
    prevCustomKeyRef.current = nextKey;
    setCustomFailed(false);
    setUserCleared(false);
  }, [customImageDataUrl, reloadNonce]);

  useEffect(() => {
    const nextKey = `${studioUrl ?? ''}::${reloadNonce}`;
    if (prevStudioKeyRef.current === nextKey) return;
    prevStudioKeyRef.current = nextKey;
    setStudioFailed(false);
  }, [studioUrl, reloadNonce]);

  useEffect(() => {
    const nextKey = `${label}::${amount}::${packaging ?? ''}::${reloadNonce}`;
    if (prevLazyKeyRef.current === nextKey) return;
    prevLazyKeyRef.current = nextKey;
    setLazyRealUrl(null);
    setLazyFailed(false);
  }, [label, amount, packaging, reloadNonce]);

  useEffect(() => {
    if (!hoverToastPos) return;
    const hide = () => setHoverToastPos(null);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, [hoverToastPos]);

  useEffect(() => {
    if (!lightboxOpen) return;
    setHoverToastPos(null);
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxOpen]);

  const trimmedCustom = userCleared ? '' : (customImageDataUrl || '').trim();
  const customIsBundled = trimmedCustom.startsWith('/product-photos/');
  const customIsGenericStudio = trimmedCustom.endsWith('/generic_jar.jpg');
  const hasRealCustom =
    mode !== 'icons_only' &&
    Boolean(trimmedCustom) &&
    !customIsBundled &&
    !customFailed;
  const allowCustom =
    mode !== 'icons_only' &&
    Boolean(trimmedCustom) &&
    !customFailed &&
    !customIsGenericStudio &&
    (mode === 'all' || !customIsBundled);
  const allowLazyReal =
    mode !== 'icons_only' &&
    !hasRealCustom &&
    !userCleared &&
    Boolean(lazyRealUrl) &&
    !lazyFailed;
  const allowStudio =
    mode === 'all' && !allowCustom && !allowLazyReal && Boolean(studioUrl) && !studioFailed;
  const activeSrc = hasRealCustom
    ? trimmedCustom
    : allowLazyReal
      ? lazyRealUrl
      : allowCustom
        ? trimmedCustom
        : allowStudio
          ? studioUrl
          : null;
  const isBundledStudio = Boolean(activeSrc && activeSrc.startsWith('/product-photos/'));
  const displaySrc = activeSrc ? resolveBrowserImageSrc(activeSrc) : null;
  const isRealPhoto = Boolean(hasRealCustom || allowLazyReal);

  useEffect(() => {
    if (
      mode === 'icons_only' ||
      hasRealCustom ||
      userCleared ||
      !label.trim() ||
      !allowExternalAutoLookup ||
      typeof window === 'undefined' ||
      typeof IntersectionObserver === 'undefined'
    ) {
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    let cancelled = false;
    let started = false;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const triggerLookup = () => {
      if (started || cancelled) return;
      started = true;
      void resolveLazyRealPhotoUrl(cleanLabel, {
        amount,
        packaging,
        localOnlyStrict: false,
        excludeExternalImageEnrichment: false,
      }).then((foundUrl) => {
        if (!cancelled && foundUrl) {
          setLazyFailed(false);
          setLazyRealUrl(foundUrl);
        }
      });
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const isVisible = entries.some((e) => e.isIntersecting);
        if (isVisible) {
          if (debounceTimer === null && !started) {
            debounceTimer = setTimeout(() => {
              debounceTimer = null;
              observer.disconnect();
              triggerLookup();
            }, 120);
          }
        } else if (debounceTimer !== null) {
          clearTimeout(debounceTimer);
          debounceTimer = null;
        }
      },
      { rootMargin: '40px' }
    );
    observer.observe(el);
    return () => {
      cancelled = true;
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      observer.disconnect();
    };
  }, [mode, hasRealCustom, userCleared, cleanLabel, label, amount, packaging, allowExternalAutoLookup, reloadNonce]);

  const pkgKind = useMemo(
    () => (packaging && packaging !== 'auto' ? packaging : detectContainerKind(`${cleanLabel} ${amount}`, true)),
    [packaging, cleanLabel, amount]
  );
  const pkgLabel = useMemo(() => getPackagingLabel(pkgKind), [pkgKind]);

  const dim =
    size === 'xs'
      ? 'w-10 h-10 rounded-lg'
      : size === 'sm'
        ? 'w-12 h-12 rounded-lg'
        : 'w-16 h-16 rounded-xl';

  if (activeSrc) {
    const isPackshotStage = Boolean(isRealPhoto && !isBundledStudio);
    const frameClass = `${dim} shrink-0 ${
      isPackshotStage
        ? 'sk-product-stage border p-1'
        : isRealPhoto
          ? 'bg-[#1F1823] border border-[#C94B82]/35 p-0.5'
          : 'bg-[#1F1823] border border-[#F5EFF3]/12 p-0.5'
    } flex items-center justify-center overflow-hidden ${
      zoomable
        ? 'cursor-zoom-in transition-colors hover:border-[#DE6B9C]/65 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#DE6B9C]'
        : ''
    }`;

    const markLoadError = () => {
      if (allowCustom) setCustomFailed(true);
      else if (allowLazyReal) setLazyFailed(true);
      else setStudioFailed(true);
      onImageError?.();
    };

    const imgEl = (
      <img
        src={displaySrc ?? activeSrc}
        alt={pkgLabel ? `${label} (${pkgLabel})` : label}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={(e) => {
          if (e.currentTarget.naturalWidth === 0) markLoadError();
        }}
        onError={markLoadError}
        className={`w-full h-full object-contain ${isPackshotStage ? 'rounded-[5px] sk-product-stage-img' : ''}`}
      />
    );

    const sourceCaption = isRealPhoto ? 'Echtes Produktfoto' : 'Studio-Platzhalterfoto';

    return (
      <>
        {zoomable ? (
          <button
            ref={containerRef as React.RefObject<HTMLButtonElement>}
            type="button"
            aria-label={`${label} vergrößern (${storageGuidance.locationLabel})`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setHoverToastPos(null);
              setLightboxOpen(true);
            }}
            {...hoverToastHandlers}
            className={frameClass}
          >
            {imgEl}
          </button>
        ) : (
          <div
            ref={containerRef as React.RefObject<HTMLDivElement>}
            className={frameClass}
            tabIndex={0}
            aria-label={`Lagerhinweis für ${label}: ${storageGuidance.locationLabel}`}
            {...hoverToastHandlers}
          >
            {imgEl}
          </div>
        )}
        {storageToastNode}

        {lightboxOpen &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Produktfoto: ${label}`}
              onClick={() => setLightboxOpen(false)}
              className="fixed inset-0 z-50 bg-[#0D0A10]/85 backdrop-blur-xs flex items-center justify-center p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="relative w-full max-w-sm rounded-2xl bg-[#1D1620] border border-[#F5EFF3]/15 p-4 shadow-2xl space-y-3"
              >
                <button
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  aria-label="Großansicht schließen"
                  className="absolute top-3 right-3 w-8 h-8 rounded-lg bg-[#241B28]/90 border border-[#F5EFF3]/15 text-[#CFC1CB] hover:text-[#F5EFF3] hover:border-[#DE6B9C]/60 inline-flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
                <div
                  className={`aspect-square w-full rounded-xl overflow-hidden border flex items-center justify-center ${
                    isPackshotStage ? 'sk-product-stage p-4' : 'bg-[#1F1823] border-[#F5EFF3]/10 p-2'
                  }`}
                >
                  <img
                    src={displaySrc ?? activeSrc}
                    alt={label}
                    referrerPolicy="no-referrer"
                    className={`w-full h-full object-contain ${isPackshotStage ? 'rounded-lg sk-product-stage-img-lg' : ''}`}
                  />
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-sm font-semibold text-[#F5EFF3] leading-snug">{label}</p>
                  {pkgLabel && (
                    <span className="shrink-0 text-xs font-medium text-[#DE6B9C]">{pkgLabel}</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 -mt-1">
                  <p className="text-xs text-[#A896A3]">
                    {amount ? `${amount} · ` : ''}
                    {sourceCaption}
                  </p>
                  <div className="flex items-center gap-1.5">
                    {onEditPhoto && (
                      <button
                        type="button"
                        onClick={() => {
                          setLightboxOpen(false);
                          onEditPhoto();
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#C94B82]/40 bg-[#6D214F]/35 px-2.5 py-1 text-xs font-medium text-[#F5EFF3] hover:bg-[#6D214F]/60 transition-colors cursor-pointer"
                      >
                        Bild ändern
                      </button>
                    )}
                    {isRealPhoto && (onClearPhoto || allowLazyReal) && (
                      <button
                        type="button"
                        onClick={() => {
                          setLightboxOpen(false);
                          setUserCleared(true);
                          setLazyRealUrl(null);
                          onClearPhoto?.();
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-200 hover:bg-rose-500/20 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        Entfernen
                      </button>
                    )}
                  </div>
                </div>
                <div
                  className="rounded-xl border px-3 py-2.5 space-y-1 text-left"
                  style={{
                    backgroundColor: 'var(--sk-bg-soft, rgba(255,255,255,0.03))',
                    borderColor: 'var(--sk-photo-border)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold" style={{ color: 'var(--sk-ink-bright)' }}>
                      {storageGuidance.locationLabel}
                    </span>
                    <span className="text-[10px] font-medium" style={{ color: 'var(--sk-accent-soft)' }}>
                      Lagerung
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed" style={{ color: 'var(--sk-ink-muted)' }}>
                    {storageGuidance.tip}
                  </p>
                  <p className="text-[10px] leading-snug" style={{ color: 'var(--sk-ink-dim)' }}>
                    {storageGuidance.shelfSummary} · {storageGuidance.packagingReminder}
                  </p>
                </div>
              </div>
            </div>,
            document.body
          )}
      </>
    );
  }

  if (mode === 'icons_only') {
    return (
      <>
        <div
          ref={containerRef as React.RefObject<HTMLDivElement>}
          className={`${dim} shrink-0 p-1.5 bg-[#F5EFF3]/[0.06] border border-[#F5EFF3]/10 flex items-center justify-center`}
          tabIndex={0}
          aria-label={`Lagerhinweis für ${label}: ${storageGuidance.locationLabel}`}
          {...hoverToastHandlers}
        >
          <svg viewBox="0 0 40 40" className="w-full h-full">
            {renderShape(iconKey)}
          </svg>
        </div>
        {storageToastNode}
      </>
    );
  }

  return (
    <>
      <div
        ref={containerRef as React.RefObject<HTMLDivElement>}
        className={`${dim} shrink-0 bg-[#1B1420] border border-[#F5EFF3]/10 flex items-center justify-center select-none`}
        tabIndex={0}
        aria-label={`Lagerhinweis für ${label}: ${storageGuidance.locationLabel}`}
        {...hoverToastHandlers}
      >
        <span className="font-serif text-xs sm:text-sm font-semibold tracking-wider text-[#A896A3]">
          {buildProductMonogram(label)}
        </span>
      </div>
      {storageToastNode}
    </>
  );
});

function renderShape(key: string): React.ReactNode {
  switch (key) {
    case 'tomato_paste':
      return (
        <g>
          <rect x="13" y="4" width="14" height="4.5" rx="1" fill="#D4CFD7" />
          <path d="M13.5 8.5h13L23.5 31h-7L13.5 8.5Z" fill="#C93B3B" />
          <rect x="15.2" y="14.5" width="9.6" height="8" rx="1" fill="#F5ECE2" />
          <circle cx="20" cy="18.5" r="2.7" fill="#D13B3B" />
          <rect x="17.2" y="31" width="5.6" height="4.8" rx="1" fill="#EFE8EC" />
        </g>
      );
    case 'tomato_can':
      return (
        <g>
          <rect x="9" y="8" width="22" height="24" rx="2.5" fill="#B83B3B" />
          <ellipse cx="20" cy="8.5" rx="11" ry="2.6" fill="#D9D4DC" />
          <ellipse cx="20" cy="31.5" rx="11" ry="2.2" fill="#8C2A2A" />
          <rect x="9.5" y="14.5" width="21" height="10" fill="#F4EAE0" />
          <circle cx="20" cy="19.5" r="3.4" fill="#C93B3B" />
        </g>
      );
    case 'sauce_pot':
      return (
        <g>
          <rect x="12" y="11" width="16" height="22" rx="3.5" fill="#C44139" />
          <rect x="14" y="6.5" width="12" height="4.5" rx="1.2" fill="#E6D2B5" />
          <rect x="13" y="17" width="14" height="8" rx="1" fill="#F6EFE7" />
          <path d="M17 21c1.5-2 4.5-2 6 0" stroke="#538D5A" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        </g>
      );
    case 'cream_dairy':
      return (
        <g>
          <path d="M7.5 14.5h25l-2.6 16.5H10.1L7.5 14.5Z" fill="#F1ECEF" />
          <rect x="6" y="11" width="28" height="4" rx="1.8" fill="#5D8EC9" />
          <rect x="10.2" y="20" width="19.6" height="5" fill="#77A7DF" />
        </g>
      );
    case 'greens':
      return (
        <g>
          <path d="M20 33C11 30 8 20 15 11c5 3 8 9 5 22Z" fill="#4D9E67" />
          <path d="M20 33c9-3 12-13 5-22-5 3-8 9-5 22Z" fill="#68BD81" />
          <path d="M20 34V16" stroke="#2D6A42" strokeWidth="1.6" strokeLinecap="round" />
        </g>
      );
    case 'pepper':
      return (
        <g>
          <path d="M20 11c-5 0-8.5 3.6-8 10 .5 6.8 4.4 12.8 8 12.8s7.5-6 8-12.8c.5-6.4-3-10-8-10Z" fill="#D9443A" />
          <path d="M20 11c0-3 1.5-4.8 3.5-5.2" stroke="#5A9F60" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </g>
      );
    case 'tomato':
      return (
        <g>
          <circle cx="20" cy="22" r="10.5" fill="#D93F36" />
          <path d="M20 12c-1-3-3-4-5-4m5 4c1-3 3-4 5-4m-5 4V8" stroke="#539E5C" strokeWidth="2" strokeLinecap="round" />
          <path d="M14.5 19c.6-2 2-3.3 4-3.7" stroke="#F49A8E" strokeWidth="1.6" fill="none" strokeLinecap="round" />
        </g>
      );
    case 'onion':
      return (
        <g>
          <path d="M20 8c1.5 4.8 10 8.5 10 16.2a10 10 0 0 1-20 0C10 16.5 18.5 12.8 20 8Z" fill="#CFA063" />
          <path d="M20 10v24M15.5 15c-2 5-2 12 1.2 17M24.5 15c2 5 2 12-1.2 17" stroke="#A6763E" strokeWidth="1.2" fill="none" />
          <path d="M18.5 8 20 5l1.5 3" fill="#7D5A31" />
        </g>
      );
    case 'cucumber':
      return (
        <g>
          <rect x="8" y="16" width="24" height="9.5" rx="4.75" transform="rotate(-28 20 20.75)" fill="#3F8F54" />
          <circle cx="15" cy="22" r="1" fill="#74C488" />
          <circle cx="21" cy="19" r="1" fill="#74C488" />
          <circle cx="26" cy="17" r="1" fill="#74C488" />
        </g>
      );
    case 'mushroom':
      return (
        <g>
          <path d="M8 22c0-7.5 5.4-12.5 12-12.5S32 14.5 32 22H8Z" fill="#D8C7B6" />
          <ellipse cx="20" cy="22" rx="12" ry="2.2" fill="#A9927E" />
          <rect x="15.5" y="22" width="9" height="11" rx="3" fill="#EFE6DC" />
        </g>
      );
    case 'potato':
      return (
        <g>
          <ellipse cx="20" cy="21" rx="12" ry="8.5" transform="rotate(-12 20 21)" fill="#C69A61" />
          <circle cx="15" cy="19" r="1.2" fill="#926A3B" />
          <circle cx="23" cy="23" r="1.1" fill="#926A3B" />
          <circle cx="25" cy="17.5" r="0.9" fill="#926A3B" />
        </g>
      );
    case 'fruit':
      return (
        <g>
          <path d="M20 13c-5.5-1.5-10 2.5-10 9 0 6.2 4 11.5 8 11.5 1.2 0 1.6-.6 2-.6s.8.6 2 .6c4 0 8-5.3 8-11.5 0-6.5-4.5-10.5-10-9Z" fill="#E05B5B" />
          <path d="M20 13c0-3 1.4-5 3.2-5.8" stroke="#7A5236" strokeWidth="1.9" fill="none" strokeLinecap="round" />
          <path d="M21 10.5c3-2 6-1 6.5 1.2-2.6 1.2-5 .6-6.5-1.2Z" fill="#63B36F" />
        </g>
      );
    case 'tofu':
      return (
        <g>
          <polygon points="8,16 20,10 32,16 20,22" fill="#E8D3B0" />
          <polygon points="8,16 20,22 20,32 8,26" fill="#C9AC7E" />
          <polygon points="32,16 20,22 20,32 32,26" fill="#B59362" />
        </g>
      );
    case 'pasta':
      return (
        <g>
          <rect x="11" y="6" width="18" height="28" rx="2.5" fill="#2A4D7C" />
          <rect x="14" y="13" width="12" height="14" rx="1.5" fill="#E8C268" />
          <path d="M16.5 13v14M20 13v14M23.5 13v14" stroke="#C99B3B" strokeWidth="1.2" />
        </g>
      );
    case 'rice':
      return (
        <g>
          <path d="M11 11h18l2 22H9l2-22Z" fill="#EFE7DC" />
          <rect x="13" y="7" width="14" height="4" rx="1" fill="#C9A87C" />
          <ellipse cx="20" cy="22" rx="6" ry="4.5" fill="#C94B82" opacity="0.22" />
          <circle cx="17.5" cy="22" r="1.2" fill="#FFFFFF" />
          <circle cx="20.5" cy="20.8" r="1.2" fill="#FFFFFF" />
          <circle cx="22.5" cy="22.8" r="1.2" fill="#FFFFFF" />
        </g>
      );
    case 'flour':
      return (
        <g>
          <path d="M11 11h18l2 22H9l2-22Z" fill="#EFE7DC" />
          <rect x="13" y="7" width="14" height="4" rx="1" fill="#C9A87C" />
          <circle cx="20" cy="22" r="5" fill="#D5B88E" />
        </g>
      );
    case 'legumes':
      return (
        <g>
          <rect x="10" y="9" width="20" height="24" rx="4" fill="#D97242" />
          <circle cx="16" cy="18" r="2" fill="#F4B084" />
          <circle cx="23" cy="17" r="2" fill="#F4B084" />
          <circle cx="20" cy="23" r="2.2" fill="#F4B084" />
          <circle cx="15.5" cy="26" r="1.8" fill="#F4B084" />
          <circle cx="24.5" cy="25" r="1.8" fill="#F4B084" />
        </g>
      );
    case 'nuts':
      return (
        <g>
          <rect x="11" y="11" width="18" height="22" rx="4" fill="#C08245" />
          <rect x="12.5" y="6.5" width="15" height="4.5" rx="1.4" fill="#7D4A21" />
          <rect x="12" y="17.5" width="16" height="8.5" fill="#F3E6D3" />
          <circle cx="20" cy="21.7" r="2.8" fill="#A8692F" />
        </g>
      );
    case 'sauce_bottle':
      return (
        <g>
          <rect x="17" y="5" width="6" height="4" rx="1" fill="#C83E3B" />
          <path d="M17.5 9h5l3.5 11v13a2 2 0 0 1-2 2H16a2 2 0 0 1-2-2V20l3.5-11Z" fill="#3A2622" stroke="#8C6D63" strokeWidth="1" />
          <rect x="15" y="21" width="10" height="7" rx="1" fill="#E8D8C3" />
        </g>
      );
    case 'tube_condiment':
      return (
        <g>
          <rect x="13.5" y="4.5" width="13" height="4" rx="1" fill="#D4CFD7" />
          <path d="M14 8.5h12L23 30.5h-6L14 8.5Z" fill="#E2B94B" />
          <rect x="15.8" y="14.5" width="8.4" height="8.5" rx="1" fill="#FFF7E2" />
          <rect x="17.2" y="30.5" width="5.6" height="4.8" rx="1" fill="#D94A3D" />
        </g>
      );
    case 'bottle':
      return (
        <g>
          <rect x="17" y="4.5" width="6" height="4" rx="1" fill="#F1ECEF" />
          <path d="M17.2 8.5h5.6l3.7 9.5v15a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V18l3.7-9.5Z" fill="#C9413B" />
          <rect x="14.5" y="19.5" width="11" height="8.5" rx="1.2" fill="#F5ECE5" />
        </g>
      );
    case 'oil':
      return (
        <g>
          <rect x="17" y="5" width="6" height="4" rx="1" fill="#B98A42" />
          <path d="M17.5 9h5l3.5 9v15a2 2 0 0 1-2 2H16a2 2 0 0 1-2-2V18l3.5-9Z" fill="#D48B2A" />
          <circle cx="18" cy="27" r="1.4" fill="#F6D57A" />
          <circle cx="22" cy="29" r="1.2" fill="#F6D57A" />
          <circle cx="20.5" cy="24" r="1.2" fill="#F6D57A" />
        </g>
      );
    case 'salt':
      return (
        <g>
          <rect x="13" y="11" width="14" height="22" rx="3" fill="#C94B38" />
          <rect x="14" y="6.5" width="12" height="4.5" rx="1.5" fill="#D8CFD4" />
          <rect x="14" y="17" width="12" height="8" fill="#F5ECE6" />
        </g>
      );
    case 'carrot':
      return (
        <g>
          <path d="M13 31 24 11l6 5L15 33l-2-2Z" fill="#E67E2B" />
          <path d="M26 12l4-6M28 14l6-3" stroke="#5EA964" strokeWidth="2" strokeLinecap="round" />
        </g>
      );
    case 'garlic':
      return (
        <g>
          <path d="M20 8c1 5 9 8 9 16a9 9 0 0 1-18 0c0-8 8-11 9-16Z" fill="#F1E9E2" />
          <path d="M20 10v23M16 14c-1.5 5-1.5 13 1 18M24 14c1.5 5 1.5 13-1 18" stroke="#CFC1B6" strokeWidth="1.2" fill="none" />
        </g>
      );
    case 'milk':
      return (
        <g>
          <path d="M13 13l7-6 7 6v21H13V13Z" fill="#E9E4DF" />
          <rect x="13" y="19" width="14" height="7" fill="#6F9EC9" />
        </g>
      );
    case 'cheese':
      return (
        <g>
          <path d="M7 28 19 11l14 7v12H7v-2Z" fill="#ECC04C" />
          <circle cx="17" cy="23" r="2.2" fill="#C99927" />
          <circle cx="26" cy="24" r="1.8" fill="#C99927" />
        </g>
      );
    case 'butter':
      return (
        <g>
          <rect x="7" y="15" width="26" height="13" rx="2.5" fill="#F4D77B" />
          <rect x="11" y="15" width="18" height="13" fill="#E8C252" />
          <rect x="14" y="19" width="12" height="5" rx="1" fill="#FFF8E3" />
        </g>
      );
    case 'egg':
      return (
        <g>
          <path d="M16 10c3.6 0 6.5 6.4 6.5 11.8a6.5 6.5 0 0 1-13 0C9.5 16.4 12.4 10 16 10Z" fill="#EFE4D6" />
          <path d="M24.5 12c3.3 0 6 5.8 6 10.8a6 6 0 0 1-12 0c0-5 2.7-10.8 6-10.8Z" fill="#DEC4A4" />
        </g>
      );
    case 'meat':
      return (
        <g>
          <path d="M9 22c0-6.5 6-11 13.5-11 5.2 0 9 3.2 9 7.8 0 6-6.2 11.2-13.8 11.2-5 0-8.7-3.2-8.7-8Z" fill="#C95656" />
          <ellipse cx="22.5" cy="18.5" rx="4.2" ry="2.8" fill="#F2DDD9" />
          <circle cx="22.5" cy="18.5" r="1.6" fill="#C95656" />
        </g>
      );
    case 'fish':
      return (
        <g>
          <path d="M8 20c4.5-6.5 13-7.5 19.5-1l5-4.5v11l-5-4.5C21 27.5 12.5 26.5 8 20Z" fill="#6FA7C9" />
          <circle cx="14" cy="19" r="1.3" fill="#182733" />
          <path d="M19 16.5c1.3 2.2 1.3 4.8 0 7" stroke="#BCE0F5" strokeWidth="1.2" fill="none" />
        </g>
      );
    case 'bread':
      return (
        <g>
          <path d="M8 22c0-6.2 5.4-10 12-10s12 3.8 12 10v6a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2v-6Z" fill="#C98A4B" />
          <path d="M14 14.5l3 3.5M20 13.5l3 3.5M25.5 15l2.5 3" stroke="#F0CFA3" strokeWidth="1.6" strokeLinecap="round" />
        </g>
      );
    case 'coffee':
      return (
        <g>
          <rect x="9" y="14" width="18" height="16" rx="3" fill="#6B4631" />
          <path d="M27 17h3a3.5 3.5 0 0 1 0 7h-3" fill="none" stroke="#D8C3B2" strokeWidth="2.2" />
          <path d="M14 11c0-2 1.5-2.5 1.5-4.2M20 11c0-2 1.5-2.5 1.5-4.2" stroke="#CFC1CB" strokeWidth="1.5" fill="none" strokeLinecap="round" />
        </g>
      );
    case 'frozen':
      return (
        <g>
          <rect x="8" y="8" width="24" height="24" rx="4" fill="#2A4C6B" />
          <path d="M20 12v16M12 20h16M14.5 14.5l11 11M25.5 14.5l-11 11" stroke="#A6D9F7" strokeWidth="1.8" strokeLinecap="round" />
        </g>
      );
    case 'snack':
      return (
        <g>
          <path d="M11 8h18l1.5 24h-21L11 8Z" fill="#D98B2B" />
          <rect x="11" y="6" width="18" height="3" fill="#F2C26B" />
          <rect x="9.5" y="31" width="21" height="3" fill="#F2C26B" />
          <circle cx="20" cy="20" r="5" fill="#F7DC88" />
        </g>
      );
    case 'drink':
      return (
        <g>
          <rect x="13" y="9" width="14" height="24" rx="3" fill="#467EC2" />
          <ellipse cx="20" cy="9.5" rx="6.5" ry="1.8" fill="#D4DAE0" />
          <path d="M13 18h14v6H13Z" fill="#DE6B9C" />
        </g>
      );
    case 'household':
      return (
        <g>
          <path d="M15 8h11v4h-3l4 6v14a2 2 0 0 1-2 2H14a2 2 0 0 1-2-2V18l3-6V8Z" fill="#4D9E9E" />
          <path d="M15 8l-3 1.5M26 10h2.5" stroke="#CFEAEA" strokeWidth="1.8" strokeLinecap="round" />
          <rect x="14.5" y="20" width="10" height="7.5" rx="1.2" fill="#E8F6F6" />
        </g>
      );
    case 'drugstore':
      return (
        <g>
          <rect x="17" y="7" width="6" height="3.5" rx="1" fill="#E7DCE4" />
          <path d="M14 7h9" stroke="#E7DCE4" strokeWidth="1.8" strokeLinecap="round" />
          <rect x="12" y="11" width="16" height="22" rx="4" fill="#B76BA3" />
          <rect x="14.5" y="18" width="11" height="8" rx="1.5" fill="#F7EDF4" />
        </g>
      );
    case 'kitchenware':
      return (
        <g>
          <circle cx="17" cy="21" r="9.5" fill="#5D6472" stroke="#C5CBD6" strokeWidth="2" />
          <circle cx="17" cy="21" r="6" fill="#3B404A" />
          <rect x="25.5" y="18.8" width="9" height="4.4" rx="2" fill="#C94B82" />
        </g>
      );
    case 'electronics':
      return (
        <g>
          <rect x="12" y="10" width="16" height="23" rx="2.5" fill="#3E4B5E" stroke="#98A9C2" strokeWidth="1.4" />
          <rect x="16" y="6.5" width="8" height="3.5" rx="1" fill="#C7D2E0" />
          <path d="M21 15l-4.5 7h3.5l-1 6 4.5-7H20l1-6Z" fill="#F2C85B" />
        </g>
      );
    case 'pet':
      return (
        <g>
          <ellipse cx="20" cy="25" rx="6.5" ry="5.2" fill="#C98A5B" />
          <circle cx="12.5" cy="18.5" r="2.6" fill="#C98A5B" />
          <circle cx="17.5" cy="15" r="2.6" fill="#C98A5B" />
          <circle cx="22.5" cy="15" r="2.6" fill="#C98A5B" />
          <circle cx="27.5" cy="18.5" r="2.6" fill="#C98A5B" />
        </g>
      );
    case 'textile':
      return (
        <g>
          <path d="M14 10h12l6 5-3.5 4.5-2.5-2V31H14V17.5l-2.5 2L8 15l6-5Z" fill="#7D6BA8" />
          <path d="M16.5 10a3.5 3.5 0 0 0 7 0" fill="none" stroke="#EFEAF8" strokeWidth="1.5" />
        </g>
      );
    case 'garden':
      return (
        <g>
          <path d="M12 22h16l-2.2 10.5H14.2L12 22Z" fill="#B86B43" />
          <rect x="10.5" y="19.5" width="19" height="3" rx="1" fill="#D17F52" />
          <path d="M20 19.5V12M20 16c-4.5-.5-6.5-3.5-6-6 3.5 0 5.8 2 6 6ZM20 15c4.5-.5 6.5-3.5 6-6-3.5 0-5.8 2-6 6Z" fill="#5CB26F" stroke="#3F8550" strokeWidth="1.1" />
        </g>
      );
    default:
      return (
        <g>
          <rect x="10" y="11" width="20" height="22" rx="3.5" fill="#46364D" stroke="#A896A3" strokeWidth="1.2" />
          <rect x="13" y="7" width="14" height="4" rx="1" fill="#C94B82" />
          <rect x="14" y="18" width="12" height="7" rx="1" fill="#F5EFF3" opacity="0.82" />
        </g>
      );
  }
}
