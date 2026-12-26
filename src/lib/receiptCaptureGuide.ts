export const MAX_GUIDED_RECEIPT_SECTIONS = 8;
export const LONG_RECEIPT_ASPECT_RATIO = 1.95;
export const VERY_LONG_RECEIPT_ASPECT_RATIO = 2.75;

export type ReceiptLengthReason = 'ok' | 'clipped_edges' | 'aspect_ratio';

export interface ReceiptLengthAssessment {
  isTooLong: boolean;
  suggestedSections: number;
  aspectRatio: number;
  reason: ReceiptLengthReason;
  headline: string;
  tip: string;
}

export interface ReceiptSectionGuidance {
  nextSectionNumber: number;
  targetSections: number;
  label: string;
  shortTag: string;
  instruction: string;
  canAddMore: boolean;
  overlapRequired: boolean;
}

/**
 * Assesses whether a receipt photo or live viewfinder frame is too long to read
 * reliably in a single shot. Never claims a hard upper cap of 2 shots — long
 * weekly-shop receipts can use as many overlapping photos as needed (up to 8).
 */
export function assessReceiptLength(input: {
  width: number;
  height: number;
  clippedTop?: boolean;
  clippedBottom?: boolean;
  boxWidth?: number;
  boxHeight?: number;
}): ReceiptLengthAssessment {
  const w = Math.max(1, input.boxWidth && input.boxWidth > 0 ? input.boxWidth : input.width);
  const h = Math.max(1, input.boxHeight && input.boxHeight > 0 ? input.boxHeight : input.height);
  const aspectRatio = h / w;
  const hasVerticalClip = Boolean(input.clippedTop || input.clippedBottom);

  if (hasVerticalClip) {
    const suggestedSections = input.clippedTop && input.clippedBottom ? 3 : 2;
    return {
      isTooLong: true,
      suggestedSections,
      aspectRatio: Math.round(aspectRatio * 100) / 100,
      reason: 'clipped_edges',
      headline: 'Bon ragt hinaus — in überlappenden Abschnitten aufnehmen',
      tip: 'Starte oben (Markt, Datum & Uhrzeit) und fotografiere dann Stück für Stück leicht überlappend (~20 %) weiter, bis alle Artikel und die SUMME erfasst sind.',
    };
  }

  if (aspectRatio >= LONG_RECEIPT_ASPECT_RATIO) {
    const suggestedSections = Math.min(
      MAX_GUIDED_RECEIPT_SECTIONS,
      Math.max(2, aspectRatio >= VERY_LONG_RECEIPT_ASPECT_RATIO ? 3 : 2)
    );
    return {
      isTooLong: true,
      suggestedSections,
      aspectRatio: Math.round(aspectRatio * 100) / 100,
      reason: 'aspect_ratio',
      headline: `Langer Bon (${aspectRatio.toFixed(1)}:1) — mindestens ${suggestedSections} Teilfotos empfohlen`,
      tip: 'Bei langen Kassenzetteln werden Preise in einem Foto zu klein. Nimm so viele nähere, leicht überlappende Abschnitte auf (bis zu 8), bis Markt, Datum, alle Produkte und die SUMME sichtbar sind.',
    };
  }

  return {
    isTooLong: false,
    suggestedSections: 1,
    aspectRatio: Math.round(aspectRatio * 100) / 100,
    reason: 'ok',
    headline: 'Bon passt voraussichtlich in 1 Foto',
    tip: 'Prüfe danach kurz, ob Markt, Kaufdatum, Produkte mit Preisen und die SUMME vollständig erfasst sind.',
  };
}

/**
 * Returns a short human-readable German label for an existing section in a multi-photo receipt.
 */
export function getReceiptSectionLabel(index: number, total: number): string {
  if (total <= 1) return 'Teil 1';
  if (index === 0) return 'Teil 1 · Oben';
  return `Teil ${index + 1}`;
}

/**
 * Returns open-ended step-by-step guidance for capturing overlapping photos of a
 * single receipt without falsely claiming "Teil 2 von 2" before the bottom/SUMME
 * has actually been scanned.
 */
export function getNextReceiptSectionGuidance(
  capturedCount: number,
  suggestedSections = 2,
  maxSections = MAX_GUIDED_RECEIPT_SECTIONS
): ReceiptSectionGuidance {
  const safeCaptured = Math.max(0, capturedCount);
  const targetSections = Math.min(maxSections, Math.max(2, suggestedSections));
  const nextSectionNumber = safeCaptured + 1;
  const canAddMore = safeCaptured < maxSections;

  if (!canAddMore) {
    return {
      nextSectionNumber: maxSections,
      targetSections: maxSections,
      label: `Maximum erreicht (${maxSections}/${maxSections})`,
      shortTag: 'Fertig',
      instruction: `Du hast das Maximum von ${maxSections} Abschnitten erreicht. Jetzt alle gemeinsam als einen Kassenbon auslesen.`,
      canAddMore: false,
      overlapRequired: false,
    };
  }

  if (safeCaptured === 0) {
    return {
      nextSectionNumber,
      targetSections,
      label: 'Teil 1 · Start oben',
      shortTag: 'Oben',
      instruction:
        'Starte oben am Bon (Markt/Filiale, Adresse, Datum, Uhrzeit & erste Artikel) und halte die Kamera nah & gerade.',
      canAddMore: true,
      overlapRequired: false,
    };
  }

  return {
    nextSectionNumber,
    targetSections,
    label: `Teil ${nextSectionNumber} (weiter bis SUMME)`,
    shortTag: `Teil ${nextSectionNumber}`,
    instruction: `Lass die letzte Artikelzeile von Teil ${safeCaptured} oben im Bild (~20 % überlappen). Nimm so viele Abschnitte auf, bis alle Produkte und die SUMME sichtbar sind (max. ${maxSections}).`,
    canAddMore: true,
    overlapRequired: true,
  };
}

/**
 * Checks whether a batch of images should trigger guided multi-photo receipt mode tips.
 */
export function assessReceiptBatch(
  items: Array<{ width: number; height: number; clippedTop?: boolean; clippedBottom?: boolean }>
): {
  anyTooLong: boolean;
  recommendedSections: number;
  maxAspectRatio: number;
  firstLongIndex: number;
} {
  let anyTooLong = false;
  let recommendedSections = 1;
  let maxAspectRatio = 0;
  let firstLongIndex = -1;

  items.forEach((item, idx) => {
    const a = assessReceiptLength(item);
    if (a.aspectRatio > maxAspectRatio) maxAspectRatio = a.aspectRatio;
    if (a.isTooLong && !anyTooLong) {
      anyTooLong = true;
      firstLongIndex = idx;
    }
    if (a.suggestedSections > recommendedSections) {
      recommendedSections = a.suggestedSections;
    }
  });

  return {
    anyTooLong,
    recommendedSections,
    maxAspectRatio: Math.round(maxAspectRatio * 100) / 100,
    firstLongIndex,
  };
}

export type ReceiptCompletenessStatus =
  | 'complete'
  | 'needs_more_bottom'
  | 'needs_more_top'
  | 'needs_both'
  | 'geometry_long'
  | 'geometry_ok';

export interface ReceiptMetadataChecklist {
  hasStore: boolean;
  hasDate: boolean;
  hasTime: boolean;
  hasItems: boolean;
  hasTotal: boolean;
  detectedItemLines: number;
  missingFields: string[];
}

export interface ReceiptCompletenessReport {
  status: ReceiptCompletenessStatus;
  needsMorePhotos: boolean;
  hasHeader: boolean;
  hasTotal: boolean;
  detectedItemLines: number;
  metadata: ReceiptMetadataChecklist;
  headline: string;
  detail: string;
  recommendedActionLabel: string | null;
}

const RECEIPT_STORE_RE =
  /\b(lidl|aldi|rewe|edeka|netto|penny|kaufland|dm[- ]?drogerie|rossmann|m[uü]ller|norma|denn'?s|alnatura|tegut|globus|famila|hit|nahkauf|marktkauf|combi|feneberg|b[aä]ckerei|metzgerei|filiale|markt\s*gmbh|supermarkt)\b/i;

const RECEIPT_DATE_RE =
  /\b(?:0?[1-9]|[12]\d|3[01])[./-](?:0?[1-9]|1[0-2])[./-](?:20\d{2}|\d{2})\b/;

const RECEIPT_TIME_RE = /\b(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?\b/;

const RECEIPT_TOTAL_RE =
  /\b(summe|zu\s*zahlen|gesamt(?:betrag)?|total|endbetrag|barzahlung|r[uü]ckgeld|gegeben|ec[- ]?karte|kartenzahlung|girocard|mastercard|visa|maestro|apple\s*pay|google\s*pay|zahlbetrag|brutto|mwst|ust\s*\d|tse[- ]?signatur|vielen\s*dank|danke\s*f[uü]r\s*ihren\s*einkauf)\b/i;

const RECEIPT_PRICE_LINE_RE = /(?<!\d)\d{1,4}[.,]\d{2}(?!\d)/;

/**
 * Evaluates captured receipt photos (geometry and optional OCR text) against
 * all pantry-relevant receipt metadata: store (where), date & time (when),
 * products/amounts/prices (what), and total/payment (end of receipt).
 */
export function analyzeReceiptCompleteness(input: {
  shots: Array<{ width: number; height: number; clippedTop?: boolean; clippedBottom?: boolean }>;
  ocrTexts?: string[];
}): ReceiptCompletenessReport {
  const batch = assessReceiptBatch(input.shots);
  const rawTexts = (input.ocrTexts ?? []).map((t) => (t || '').trim()).filter(Boolean);

  if (rawTexts.length === 0) {
    const emptyMeta: ReceiptMetadataChecklist = {
      hasStore: false,
      hasDate: false,
      hasTime: false,
      hasItems: false,
      hasTotal: false,
      detectedItemLines: 0,
      missingFields: [],
    };
    if (batch.anyTooLong && input.shots.length <= 1) {
      return {
        status: 'geometry_long',
        needsMorePhotos: true,
        hasHeader: false,
        hasTotal: false,
        detectedItemLines: 0,
        metadata: emptyMeta,
        headline: `Langer Bon (${batch.maxAspectRatio.toFixed(1)}:1) — weitere Fotos empfohlen`,
        detail: `Fotografiere in überlappenden Abschnitten (bis zu ${MAX_GUIDED_RECEIPT_SECTIONS} Teile), bis Markt, Kaufdatum, Produkte/Preise und SUMME vollständig drin sind.`,
        recommendedActionLabel: `Teil ${input.shots.length + 1} aufnehmen`,
      };
    }
    return {
      status: 'geometry_ok',
      needsMorePhotos: false,
      hasHeader: false,
      hasTotal: false,
      detectedItemLines: 0,
      metadata: emptyMeta,
      headline:
        input.shots.length > 1
          ? `${input.shots.length} Abschnitte bereit — Metadaten prüfen`
          : 'Foto bereit — Metadaten prüfen',
      detail:
        'Prüfe, ob Markt/Filiale, Kaufdatum, Uhrzeit, Artikel/Preise und SUMME vollständig erkannt werden.',
      recommendedActionLabel: null,
    };
  }

  const combined = rawTexts.join('\n');
  const hasStore = RECEIPT_STORE_RE.test(combined);
  const hasDate = RECEIPT_DATE_RE.test(combined);
  const hasTime = RECEIPT_TIME_RE.test(combined);
  const hasTotal = RECEIPT_TOTAL_RE.test(combined);
  const detectedItemLines = combined
    .split(/\r?\n/)
    .filter((line) => RECEIPT_PRICE_LINE_RE.test(line) && /[a-zA-ZäöüÄÖÜß]{2,}/.test(line)).length;
  const hasItems = detectedItemLines > 0;
  const hasHeader = hasStore && hasDate;

  const missingFields: string[] = [];
  if (!hasStore) missingFields.push('Markt / Wo');
  if (!hasDate) missingFields.push('Kaufdatum');
  if (!hasItems) missingFields.push('Artikel & Preise');
  if (!hasTotal) missingFields.push('SUMME / Ende');

  const metadata: ReceiptMetadataChecklist = {
    hasStore,
    hasDate,
    hasTime,
    hasItems,
    hasTotal,
    detectedItemLines,
    missingFields,
  };

  if (missingFields.length === 0) {
    return {
      status: 'complete',
      needsMorePhotos: false,
      hasHeader: true,
      hasTotal: true,
      detectedItemLines,
      metadata,
      headline:
        input.shots.length > 1
          ? `Alle ${input.shots.length} Fotos erfassen alle Kerndaten`
          : 'Bon wirkt vollständig (1 Foto reicht)',
      detail: hasTime
        ? `Markt, Datum, Uhrzeit, ${detectedItemLines} Preiszeilen und SUMME erkannt.`
        : `Markt, Datum, ${detectedItemLines} Preiszeilen und SUMME erkannt (Uhrzeit nicht eindeutig lesbar — optional).`,
      recommendedActionLabel: null,
    };
  }

  const missingText = missingFields.join(', ');
  const canAddMore = input.shots.length < MAX_GUIDED_RECEIPT_SECTIONS;

  if (hasHeader && !hasTotal) {
    return {
      status: 'needs_more_bottom',
      needsMorePhotos: true,
      hasHeader: true,
      hasTotal: false,
      detectedItemLines,
      metadata,
      headline: 'Unteres Ende fehlt (noch keine SUMME)',
      detail: `Fehlt noch: ${missingText}. Nimm Teil ${input.shots.length + 1} mit ~20 % Überlappung weiter nach unten auf (bis zur SUMME / Zahlung).`,
      recommendedActionLabel: canAddMore ? `Teil ${input.shots.length + 1} (weiter unten)` : null,
    };
  }

  if (!hasHeader && hasTotal) {
    return {
      status: 'needs_more_top',
      needsMorePhotos: true,
      hasHeader: false,
      hasTotal: true,
      detectedItemLines,
      metadata,
      headline: 'Kopfdaten fehlen (Markt oder Kaufdatum)',
      detail: `Fehlt noch: ${missingText}. Ergänze ein Foto vom oberen Bon-Abschnitt mit ~20 % Überlappung.`,
      recommendedActionLabel: canAddMore ? 'Oberen Bereich ergänzen' : null,
    };
  }

  return {
    status: 'needs_both',
    needsMorePhotos: true,
    hasHeader,
    hasTotal,
    detectedItemLines,
    metadata,
    headline: 'Wichtige Bon-Daten fehlen noch',
    detail: `Fehlt noch: ${missingText}. Fotografiere näher & gerade oder ergänze weitere überlappende Abschnitte.`,
    recommendedActionLabel: canAddMore ? `Teil ${input.shots.length + 1} aufnehmen` : null,
  };
}
