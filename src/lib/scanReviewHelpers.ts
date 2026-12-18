import {
  isReceiptNoiseLabel,
  sanitizeReceiptExcludedNote,
  sanitizeReceiptStoreLabel,
} from './domain';
import {
  isLikelyGarbledOcrName,
  isSuspiciousReceiptPrice,
} from './receiptParser';
import type {
  InventoryCategory,
  StagedScanEntry,
  StagedScanItem,
} from './types';

export interface ReceiptCategoryTotals {
  cookingTotalEur: number;
  snacksTotalEur: number;
  otherFoodTotalEur: number;
}

export interface ReceiptQualitySummary {
  suspectItemIndices: number[];
  hasSuspectItems: boolean;
  itemsSumEur: number;
  categorySumEur: number;
  hasTotalMismatch: boolean;
}

const DEFAULT_SHELF_LIFE_BY_CATEGORY: Record<InventoryCategory, number> = {
  'Frisch & Gemüse': 5,
  'Kühlung (Milch/Fleisch/Tofu)': 7,
  'Asia / Spezial': 180,
  'Trocken & Konserven': 180,
  'Snacks & Süßes': 30,
  'Getränke': 60,
  'Tiefkühl': 90,
  'Backwaren & Sonstiges': 4,
  'Haushalt & Drogerie': 365,
  'Küche & Non-Food': 365,
};

export function getDefaultShelfLifeDays(category: InventoryCategory): number {
  return DEFAULT_SHELF_LIFE_BY_CATEGORY[category] ?? 14;
}

export function recalculateReceiptTotals(items: StagedScanItem[]): ReceiptCategoryTotals {
  let cooking = 0;
  let snacks = 0;
  let other = 0;
  for (const it of items) {
    const p = Math.max(0, Number(it.priceEur) || 0);
    if (p <= 0) continue;
    if (it.category === 'Snacks & Süßes' || it.category === 'Getränke') {
      snacks += p;
    } else if (it.category === 'Backwaren & Sonstiges') {
      other += p;
    } else {
      cooking += p;
    }
  }
  return {
    cookingTotalEur: Math.round(cooking * 100) / 100,
    snacksTotalEur: Math.round(snacks * 100) / 100,
    otherFoodTotalEur: Math.round(other * 100) / 100,
  };
}

/**
 * Returns a clean pre-filled store label for the review popout.
 * Garbled OCR fragments (e.g. "A A öl ES 7") and placeholder labels become ""
 * so the user gets a clean empty input with placeholder instead of garbage.
 */
export function normalizeReviewInitialStore(entry: StagedScanEntry): string {
  if (entry.scanType !== 'receipt') {
    return (entry.sourceLabel || '').trim();
  }
  const raw = (entry.sourceLabel || '').trim();
  if (!raw || raw === 'Unbekannter Markt' || isReceiptNoiseLabel(raw)) {
    const inferred = sanitizeReceiptStoreLabel(raw, '', entry.items);
    return inferred === 'Unbekannter Markt' ? '' : inferred;
  }
  const sanitized = sanitizeReceiptStoreLabel(raw, '', entry.items);
  if (sanitized === 'Unbekannter Markt') return '';
  return sanitized;
}

export function createEmptyStagedItem(
  defaultCategory: InventoryCategory = 'Trocken & Konserven'
): StagedScanItem {
  return {
    name: '',
    quantity: 1,
    amount: '1 Stk.',
    category: defaultCategory,
    shelfLifeDays: getDefaultShelfLifeDays(defaultCategory),
    priceEur: 0,
  };
}

export function buildReviewDraft(entry: StagedScanEntry): StagedScanEntry {
  return {
    ...entry,
    sourceLabel: normalizeReviewInitialStore(entry),
    excludedNote:
      entry.scanType === 'receipt'
        ? sanitizeReceiptExcludedNote(entry.excludedNote)
        : entry.excludedNote,
    items: (entry.items ?? []).map((it) => ({
      ...it,
      quantity: Math.max(0.1, Number(it.quantity) || 1),
      amount: (it.amount || '').trim() || '1 Stk.',
      shelfLifeDays: Math.max(1, Math.round(Number(it.shelfLifeDays) || getDefaultShelfLifeDays(it.category))),
      priceEur: Math.max(0, Math.round((Number(it.priceEur) || 0) * 100) / 100),
    })),
    offers: (entry.offers ?? []).map((o) => ({ ...o })),
  };
}

export function prepareEntryForSaveOrCommit(draft: StagedScanEntry): StagedScanEntry {
  const cleanedItems = (draft.items ?? [])
    .map((it) => ({
      ...it,
      name: (it.name || '').trim(),
      quantity: Math.max(0.1, Number(it.quantity) || 1),
      amount: (it.amount || '').trim() || '1 Stk.',
      shelfLifeDays: Math.max(1, Math.round(Number(it.shelfLifeDays) || getDefaultShelfLifeDays(it.category))),
      priceEur: Math.max(0, Math.round((Number(it.priceEur) || 0) * 100) / 100),
    }))
    .filter((it) => it.name.length > 0);

  const cleanSource =
    draft.scanType === 'receipt'
      ? sanitizeReceiptStoreLabel(draft.sourceLabel, '', cleanedItems)
      : draft.sourceLabel.trim() || 'Vorrat · Scan';

  const cleanExcluded =
    draft.scanType === 'receipt'
      ? sanitizeReceiptExcludedNote(draft.excludedNote)
      : draft.excludedNote;

  const totals =
    draft.scanType === 'receipt'
      ? {
          cookingTotalEur: Math.max(0, Math.round((Number(draft.cookingTotalEur) || 0) * 100) / 100),
          snacksTotalEur: Math.max(0, Math.round((Number(draft.snacksTotalEur) || 0) * 100) / 100),
          otherFoodTotalEur: Math.max(0, Math.round((Number(draft.otherFoodTotalEur) || 0) * 100) / 100),
        }
      : {
          cookingTotalEur: 0,
          snacksTotalEur: 0,
          otherFoodTotalEur: 0,
        };

  return {
    ...draft,
    sourceLabel: cleanSource,
    excludedNote: cleanExcluded,
    items: cleanedItems,
    ...totals,
  };
}

export function computeReceiptQualitySummary(entry: StagedScanEntry): ReceiptQualitySummary {
  const items = entry.items ?? [];
  const allPrices = items.map((it) => Number(it.priceEur) || 0);
  const suspectItemIndices: number[] = [];

  for (let i = 0; i < items.length; i += 1) {
    const it = items[i];
    const suspectName = !it.name.trim() || isLikelyGarbledOcrName(it.name);
    const suspectPrice =
      entry.scanType === 'receipt' &&
      (Number(it.priceEur) || 0) > 0 &&
      isSuspiciousReceiptPrice(Number(it.priceEur) || 0, allPrices, null);
    if (suspectName || suspectPrice) {
      suspectItemIndices.push(i);
    }
  }

  const itemsSumEur =
    Math.round(items.reduce((sum, it) => sum + Math.max(0, Number(it.priceEur) || 0), 0) * 100) / 100;
  const categorySumEur =
    Math.round(
      (Math.max(0, Number(entry.cookingTotalEur) || 0) +
        Math.max(0, Number(entry.snacksTotalEur) || 0) +
        Math.max(0, Number(entry.otherFoodTotalEur) || 0)) *
        100
    ) / 100;
  const hasTotalMismatch =
    entry.scanType === 'receipt' &&
    items.length > 0 &&
    itemsSumEur > 0 &&
    Math.abs(itemsSumEur - categorySumEur) > 0.5;

  return {
    suspectItemIndices,
    hasSuspectItems: suspectItemIndices.length > 0,
    itemsSumEur,
    categorySumEur,
    hasTotalMismatch,
  };
}
