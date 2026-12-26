export const MAX_GUIDED_RECEIPT_SECTIONS = 5;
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
 * reliably in a single shot, and recommends how many overlapping photos to take.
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
    const suggestedSections =
      input.clippedTop && input.clippedBottom ? 3 : 2;
    return {
      isTooLong: true,
      suggestedSections,
      aspectRatio: Math.round(aspectRatio * 100) / 100,
      reason: 'clipped_edges',
      headline:
        input.clippedTop && input.clippedBottom
          ? `Bon sehr lang — besser in ${suggestedSections} überlappende Fotos teilen`
          : 'Bon ragt oben/unten hinaus — in 2 überlappende Fotos teilen',
      tip: 'Erst oben (Markt & Datum), dann leicht überlappend (~20 %) weiterschieben bis zur SUMME. Alle Teile werden als ein einziger Bon ausgelesen.',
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
      headline: `Langer Bon (${aspectRatio.toFixed(1)}:1) — ${suggestedSections} Teilfotos empfohlen`,
      tip: 'Bei langen Kassenzetteln werden einzelne Preise in einem Foto zu klein. Nimm 2–3 nähere, leicht überlappende Abschnitte auf — sie werden automatisch als ein Bon zusammengeführt.',
    };
  }

  return {
    isTooLong: false,
    suggestedSections: 1,
    aspectRatio: Math.round(aspectRatio * 100) / 100,
    reason: 'ok',
    headline: 'Bon passt komplett in ein Foto',
    tip: 'Alternativ kannst du weitere Abschnitte ergänzen, falls unten Artikel fehlen.',
  };
}

/**
 * Returns a short human-readable German label for an existing section in a multi-photo receipt.
 */
export function getReceiptSectionLabel(index: number, total: number): string {
  if (total <= 1) return 'Teil 1';
  if (index === 0) return 'Teil 1 · Oben';
  if (index === total - 1) return `Teil ${index + 1} · Unten`;
  return `Teil ${index + 1} · Mitte`;
}

/**
 * Returns step-by-step guidance for capturing the next overlapping photo of a single receipt.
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
      targetSections,
      label: `Maximum erreicht (${maxSections}/${maxSections})`,
      shortTag: 'Fertig',
      instruction: `Du hast alle ${maxSections} Abschnitte aufgenommen. Jetzt alle gemeinsam als einen Kassenbon auslesen.`,
      canAddMore: false,
      overlapRequired: false,
    };
  }

  if (safeCaptured === 0) {
    return {
      nextSectionNumber,
      targetSections,
      label: `Teil 1 von ${targetSections} · Oben`,
      shortTag: 'Oben',
      instruction: 'Starte oben am Bon (Markt, Datum & erste Artikel) und halte die Kamera nah & gerade.',
      canAddMore: true,
      overlapRequired: false,
    };
  }

  const isLikelyLast = nextSectionNumber >= targetSections;
  if (isLikelyLast) {
    return {
      nextSectionNumber,
      targetSections,
      label: `Teil ${nextSectionNumber} von ${Math.max(targetSections, nextSectionNumber)} · Unten / Summe`,
      shortTag: 'Unten',
      instruction: `Rücke nach unten und lasse die letzte Zeile von Teil ${safeCaptured} oben im Bild (~20 % überlappen), bis die SUMME sichtbar ist.`,
      canAddMore: true,
      overlapRequired: true,
    };
  }

  return {
    nextSectionNumber,
    targetSections,
    label: `Teil ${nextSectionNumber} von ${targetSections} · Mitte`,
    shortTag: 'Mitte',
    instruction: `Rücke etwas nach unten und lasse die letzte Zeile von Teil ${safeCaptured} oben im Bild (~20 % überlappen).`,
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

export interface ReceiptCompletenessReport {
  status: ReceiptCompletenessStatus;
  needsMorePhotos: boolean;
  hasHeader: boolean;
  hasTotal: boolean;
  detectedItemLines: number;
  headline: string;
  detail: string;
  recommendedActionLabel: string | null;
}

const RECEIPT_HEADER_RE =
  /\b(lidl|aldi|rewe|edeka|netto|penny|kaufland|dm[- ]?drogerie|rossmann|m[uü]ller|norma|denn'?s|alnatura|tegut|globus|famila|filiale|kasse|bon[- ]?nr|beleg|ust[- ]?id|steuernr|tel\.|www\.|gmbh)\b|\b\d{2}\.\d{2}\.(?:20)?\d{2}\b/i;

const RECEIPT_TOTAL_RE =
  /\b(summe|zu\s*zahlen|gesamt(?:betrag)?|total|endbetrag|barzahlung|r[uü]ckgeld|gegeben|ec[- ]?karte|kartenzahlung|girocard|mastercard|visa|maestro|apple\s*pay|google\s*pay|zahlbetrag|brutto|mwst|ust\s*\d|tse[- ]?signatur|vielen\s*dank|danke\s*f[uü]r\s*ihren\s*einkauf)\b/i;

const RECEIPT_PRICE_LINE_RE = /(?<!\d)\d{1,4}[.,]\d{2}(?!\d)/;

/**
 * Evaluates captured receipt photos (geometry and optional OCR text) to tell the
 * user honestly whether one photo looks complete or another overlapping shot is needed.
 */
export function analyzeReceiptCompleteness(input: {
  shots: Array<{ width: number; height: number; clippedTop?: boolean; clippedBottom?: boolean }>;
  ocrTexts?: string[];
}): ReceiptCompletenessReport {
  const batch = assessReceiptBatch(input.shots);
  const rawTexts = (input.ocrTexts ?? []).map((t) => (t || '').trim()).filter(Boolean);

  if (rawTexts.length === 0) {
    if (batch.anyTooLong && input.shots.length <= 1) {
      return {
        status: 'geometry_long',
        needsMorePhotos: true,
        hasHeader: false,
        hasTotal: false,
        detectedItemLines: 0,
        headline: `Langer Bon erkannt (${batch.maxAspectRatio.toFixed(1)}:1) — weitere Fotos empfohlen`,
        detail: `Für scharfe Preise besser in etwa ${batch.recommendedSections} überlappende Abschnitte teilen oder kurz prüfen lassen.`,
        recommendedActionLabel: `Teil ${input.shots.length + 1} aufnehmen`,
      };
    }
    return {
      status: 'geometry_ok',
      needsMorePhotos: false,
      hasHeader: false,
      hasTotal: false,
      detectedItemLines: 0,
      headline:
        input.shots.length > 1
          ? `${input.shots.length} Abschnitte bereit — kurz auf Vollständigkeit prüfen`
          : 'Foto bereit — auf Vollständigkeit prüfen',
      detail:
        'Prüfe per Knopfdruck, ob Markt/Datum oben und die SUMME unten vollständig lesbar sind.',
      recommendedActionLabel: null,
    };
  }

  const combined = rawTexts.join('\n');
  const firstText = rawTexts[0] ?? '';
  const lastText = rawTexts[rawTexts.length - 1] ?? '';

  const hasHeader = RECEIPT_HEADER_RE.test(firstText) || RECEIPT_HEADER_RE.test(combined);
  const hasTotal = RECEIPT_TOTAL_RE.test(lastText) || RECEIPT_TOTAL_RE.test(combined);
  const detectedItemLines = combined
    .split(/\r?\n/)
    .filter((line) => RECEIPT_PRICE_LINE_RE.test(line) && /[a-zA-ZäöüÄÖÜß]{2,}/.test(line)).length;

  if (hasHeader && hasTotal) {
    return {
      status: 'complete',
      needsMorePhotos: false,
      hasHeader: true,
      hasTotal: true,
      detectedItemLines,
      headline:
        input.shots.length > 1
          ? `Alle ${input.shots.length} Fotos wirken vollständig`
          : 'Bon wirkt vollständig (1 Foto reicht)',
      detail: `Kopf (Markt/Datum) und Ende (Summe/Zahlung) erkannt${
        detectedItemLines > 0 ? ` · ca. ${detectedItemLines} Preiszeilen` : ''
      }.`,
      recommendedActionLabel: null,
    };
  }

  if (hasHeader && !hasTotal) {
    return {
      status: 'needs_more_bottom',
      needsMorePhotos: true,
      hasHeader: true,
      hasTotal: false,
      detectedItemLines,
      headline: 'Unteres Ende fehlt (keine Summe erkannt)',
      detail:
        'Markt/Datum oben sind da, aber unten fehlt die SUMME oder Zahlungszeile. Nimm Teil ' +
        `${input.shots.length + 1} mit ~20 % Überlappung nach unten auf.`,
      recommendedActionLabel: `Teil ${input.shots.length + 1} (Unten) aufnehmen`,
    };
  }

  if (!hasHeader && hasTotal) {
    return {
      status: 'needs_more_top',
      needsMorePhotos: true,
      hasHeader: false,
      hasTotal: true,
      detectedItemLines,
      headline: 'Oberer Bereich fehlt (Markt/Datum nicht erkannt)',
      detail:
        'Die SUMME ist sichtbar, aber oben fehlen Marktname oder Datum. Ergänze ein Foto vom oberen Bon-Abschnitt mit ~20 % Überlappung.',
      recommendedActionLabel: 'Oberen Abschnitt ergänzen',
    };
  }

  return {
    status: 'needs_both',
    needsMorePhotos: true,
    hasHeader: false,
    hasTotal: false,
    detectedItemLines,
    headline: 'Noch nicht vollständig lesbar',
    detail:
      'Weder klarer Bon-Kopf noch SUMME erkannt. Fotografiere näher & gerade — oder nimm lange Bons in 2–3 überlappenden Teilen auf.',
    recommendedActionLabel: `Teil ${input.shots.length + 1} aufnehmen`,
  };
}

