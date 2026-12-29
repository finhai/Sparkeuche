import type { WeeklyOffer } from './types';

export interface OfferAppRequirement {
  requiresApp: boolean;
  appProgram: string;
  nonAppPrice?: number;
}

export interface OfferAppDetectionInput {
  store?: string;
  product?: string;
  note?: string;
  saleLabel?: string;
  description?: string;
  conditions?: string;
  tags?: string[];
}

const KNOWN_LOYALTY_PROGRAMS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\blidl\s*plus\b/i, label: 'Lidl Plus' },
  { pattern: /\bkaufland\s*card(?:\s*xtra)?\b/i, label: 'Kaufland Card' },
  { pattern: /\brewe\s*(?:bonus|app)\b/i, label: 'REWE App' },
  { pattern: /\bpenny[\s-]*app\b/i, label: 'Penny App' },
  { pattern: /\bnetto[\s-]*app\b/i, label: 'Netto App' },
  { pattern: /\bedeka[\s-]*app\b|\bgenuss\+(?!\w)|\bgenuss\s*plus\b/i, label: 'Edeka App' },
  { pattern: /\baldi[\s-]*app\b/i, label: 'Aldi App' },
  { pattern: /\brossmann[\s-]*app\b/i, label: 'Rossmann App' },
  { pattern: /\bdm[\s-]*app\b/i, label: 'dm App' },
  { pattern: /\bmüller[\s-]*app\b|\bmueller[\s-]*app\b/i, label: 'Müller App' },
  { pattern: /\bnorma[\s-]*app\b/i, label: 'Norma App' },
  { pattern: /\bhit[\s-]*app\b/i, label: 'HIT App' },
  { pattern: /\bpayback\b/i, label: 'Payback' },
  { pattern: /\bdeutschland\s*card\b/i, label: 'DeutschlandCard' },
];

const GENERIC_APP_REQUIREMENT_RE =
  /\b(?:nur\s+(?:mit|in\s+der|über\s+die|per)\s+(?:[a-zäöüß-]+\s+)?app|app[\s-]*(?:preis|rabatt|coupon|exklusiv|vorteil|aktion|deal)|mit\s+(?:der|deiner)\s+app|coupon\s+(?:in\s+der\s+app\s+)?aktivier(?:en|t)|in\s+der\s+app\s+aktivier(?:en|t)|kassenbon[\s-]*coupon|nur\s+mit\s+(?:kunden|treue)karte|kundenkarten[\s-]*preis|mit\s+(?:kunden|treue)karte)\b/i;

const GENERIC_APP_NOISE_RE =
  /\b(?:auch\s+ohne\s+(?:die\s+)?app|ohne\s+app\s+zum\s+gleichen\s+preis|nicht\s+nur\s+in\s+der\s+app|app\s+(?:jetzt\s+)?(?:kostenlos\s+)?herunterladen|mehr\s+infos\s+in\s+der\s+app)\b/i;

const DUAL_PRICE_RE =
  /(?:ohne\s+(?:app|lidl\s*plus|kaufland\s*card(?:\s*xtra)?|rewe\s*(?:app|bonus)|penny[\s-]*app|netto[\s-]*app|edeka[\s-]*app|genuss\+|rossmann[\s-]*app|dm[\s-]*app|payback|deutschland\s*card|coupon|kundenkarte|karte)|normalpreis\s+ohne\s+app|regulär\s+ohne\s+app|statt\s+ohne\s+app)[^0-9]{0,20}(\d{1,3}(?:[.,]\d{2}))\s*(?:€|eur)?/i;

const STORE_DEFAULT_APP_LABELS: Array<{ storeRe: RegExp; label: string }> = [
  { storeRe: /\blidl\b/i, label: 'Lidl Plus' },
  { storeRe: /\bkaufland\b/i, label: 'Kaufland Card' },
  { storeRe: /\brewe\b/i, label: 'REWE App' },
  { storeRe: /\bpenny\b/i, label: 'Penny App' },
  { storeRe: /\bnetto\b/i, label: 'Netto App' },
  { storeRe: /\bedeka\b/i, label: 'Edeka App' },
  { storeRe: /\baldi\b/i, label: 'Aldi App' },
  { storeRe: /\brossmann\b/i, label: 'Rossmann App' },
  { storeRe: /\bdm\b/i, label: 'dm App' },
  { storeRe: /\bmüller\b|\bmueller\b/i, label: 'Müller App' },
  { storeRe: /\bhit\b/i, label: 'HIT App' },
];

function parseGermanPrice(raw: string): number | undefined {
  const num = Number.parseFloat(raw.replace(',', '.'));
  if (!Number.isFinite(num) || num <= 0 || num >= 5000) return undefined;
  return Math.round(num * 100) / 100;
}

function inferStoreAppLabel(store?: string): string {
  const clean = (store || '').trim();
  if (!clean) return 'App-Preis';
  for (const entry of STORE_DEFAULT_APP_LABELS) {
    if (entry.storeRe.test(clean)) return entry.label;
  }
  return 'App-Preis';
}

/**
 * Detects whether a German retail flyer offer requires a store loyalty app or card
 * (e.g. Lidl Plus, Kaufland Card, REWE App, Penny App, Netto App, Payback).
 * Carefully avoids false positives from unrelated mentions like "Apple", "Appenzeller",
 * or generic marketing lines such as "App herunterladen".
 */
export function detectOfferAppRequirement(
  input: OfferAppDetectionInput
): OfferAppRequirement | null {
  const joined = [
    input.saleLabel || '',
    input.note || '',
    input.conditions || '',
    input.description || '',
    ...(input.tags || []),
    input.product || '',
  ]
    .join(' · ')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!joined) return null;

  // Extract explicit dual price first ("ohne Lidl Plus 1,49 €", "ohne App 1,99 €")
  const dualPriceMatch = joined.match(DUAL_PRICE_RE);
  const nonAppPrice = dualPriceMatch?.[1] ? parseGermanPrice(dualPriceMatch[1]) : undefined;

  // Explicit opt-out noise only blocks detection when no dual-price contrast exists
  if (!nonAppPrice && GENERIC_APP_NOISE_RE.test(joined)) {
    return null;
  }

  for (const { pattern, label } of KNOWN_LOYALTY_PROGRAMS) {
    if (pattern.test(joined)) {
      return {
        requiresApp: true,
        appProgram: label,
        ...(nonAppPrice !== undefined ? { nonAppPrice } : {}),
      };
    }
  }

  if (GENERIC_APP_REQUIREMENT_RE.test(joined) || nonAppPrice !== undefined) {
    return {
      requiresApp: true,
      appProgram: inferStoreAppLabel(input.store),
      ...(nonAppPrice !== undefined ? { nonAppPrice } : {}),
    };
  }

  return null;
}

/**
 * Returns the app requirement for a WeeklyOffer, honoring explicitly persisted flags
 * and falling back to text detection for older offers already stored locally or in SQLite.
 */
export function resolveOfferAppRequirement(
  offer: Partial<
    Pick<
      WeeklyOffer,
      'store' | 'product' | 'note' | 'saleLabel' | 'tags' | 'requiresApp' | 'appProgram' | 'nonAppPrice'
    >
  >
): OfferAppRequirement | null {
  if (offer.requiresApp) {
    return {
      requiresApp: true,
      appProgram: (offer.appProgram || '').trim() || inferStoreAppLabel(offer.store),
      ...(typeof offer.nonAppPrice === 'number' && offer.nonAppPrice > 0
        ? { nonAppPrice: offer.nonAppPrice }
        : {}),
    };
  }
  return detectOfferAppRequirement({
    store: offer.store,
    product: offer.product,
    note: offer.note,
    saleLabel: offer.saleLabel,
    tags: offer.tags,
  });
}

/**
 * Short display label for compact inline tags (keeps UI calm and scannable).
 */
export function formatOfferAppTagLabel(req: OfferAppRequirement): string {
  const clean = (req.appProgram || '').trim();
  return clean || 'App-Preis';
}
