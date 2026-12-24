import type { InventoryCategory, StagedScanEntry, StagedScanItem } from './types';
import { diffDaysIso } from './domain';
import { suggestShelfLifeProfile } from './stock';

export function resolveReceiptPurchaseIso(
  rawReceiptDate: string | undefined | null,
  fallbackTodayIso: string
): { purchaseIso: string; usedReceiptDate: boolean; daysAgo: number } {
  const fallback =
    /^\d{4}-\d{2}-\d{2}/.test((fallbackTodayIso || '').trim())
      ? fallbackTodayIso.trim().slice(0, 10)
      : new Date().toISOString().slice(0, 10);
  const raw = (rawReceiptDate || '').trim();
  if (!raw) {
    return { purchaseIso: fallback, usedReceiptDate: false, daysAgo: 0 };
  }

  let candidate = '';
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const deMatch = raw.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/);
  if (isoMatch) {
    candidate = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  } else if (deMatch) {
    const day = deMatch[1].padStart(2, '0');
    const month = deMatch[2].padStart(2, '0');
    const year = deMatch[3].length === 2 ? `20${deMatch[3]}` : deMatch[3];
    candidate = `${year}-${month}-${day}`;
  }
  if (!candidate) {
    return { purchaseIso: fallback, usedReceiptDate: false, daysAgo: 0 };
  }

  const parsedMs = Date.parse(`${candidate}T12:00:00Z`);
  if (Number.isNaN(parsedMs)) {
    return { purchaseIso: fallback, usedReceiptDate: false, daysAgo: 0 };
  }
  const verify = new Date(parsedMs).toISOString().slice(0, 10);
  if (verify !== candidate) {
    return { purchaseIso: fallback, usedReceiptDate: false, daysAgo: 0 };
  }

  const diff = diffDaysIso(candidate, fallback);
  if (diff === null || diff > 0 || diff < -365) {
    return { purchaseIso: fallback, usedReceiptDate: false, daysAgo: 0 };
  }

  return { purchaseIso: candidate, usedReceiptDate: true, daysAgo: Math.abs(diff) };
}

export function formatReceiptAgeHint(rawReceiptDate: string | undefined | null, todayIso: string): string | null {
  const res = resolveReceiptPurchaseIso(rawReceiptDate, todayIso);
  if (!res.usedReceiptDate) return null;
  if (res.daysAgo === 0) return 'Heute gekauft · Frische zählt ab heute.';
  if (res.daysAgo === 1) return 'Vor 1 Tag gekauft · Frische startet ab gestern.';
  return `Vor ${res.daysAgo} Tagen gekauft · Frische wird um ${res.daysAgo} Tage rückdatiert.`;
}

export interface ReceiptTotals {
  cookingTotalEur: number;
  snacksTotalEur: number;
  otherFoodTotalEur: number;
  itemsSumEur: number;
}

export interface ChecksumSummary {
  status: 'matched' | 'mismatch' | 'unknown';
  printedTotalEur: number;
  itemsSumEur: number;
  diffEur: number;
  label: string;
}

export function roundEur(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function recalculateReceiptTotals(items: StagedScanItem[]): ReceiptTotals {
  let cooking = 0;
  let snacks = 0;
  let other = 0;
  for (const item of items) {
    const price = Number.isFinite(item.priceEur) ? Math.max(0, item.priceEur) : 0;
    if (price <= 0) continue;
    if (item.category === 'Snacks & Süßes' || item.category === 'Getränke') {
      snacks += price;
    } else if (item.category === 'Haushalt & Drogerie' || item.category === 'Küche & Non-Food') {
      other += price;
    } else {
      cooking += price;
    }
  }
  const c = roundEur(cooking);
  const s = roundEur(snacks);
  const o = roundEur(other);
  return {
    cookingTotalEur: c,
    snacksTotalEur: s,
    otherFoodTotalEur: o,
    itemsSumEur: roundEur(c + s + o),
  };
}

export function computeChecksumSummary(entry: StagedScanEntry, items?: StagedScanItem[]): ChecksumSummary {
  const activeItems = items ?? entry.items;
  const { itemsSumEur } = recalculateReceiptTotals(activeItems);
  const printed = roundEur(Number(entry.printedTotalEur ?? 0));

  if (printed <= 0) {
    return {
      status: 'unknown',
      printedTotalEur: 0,
      itemsSumEur,
      diffEur: 0,
      label: 'Keine gedruckte Gesamtsumme erkannt',
    };
  }

  // Wenn das Backend bereits Pfand/Rabatte/Taschen in reconciledTotalEur verrechnet hat und
  // die Artikel noch nicht manuell verändert wurden, nutzen wir den genauen Server-Abgleich.
  const serverUnchanged =
    items === undefined &&
    typeof entry.reconciledTotalEur === 'number' &&
    typeof entry.parsedItemsTotalEur === 'number' &&
    Math.abs(entry.parsedItemsTotalEur - itemsSumEur) <= 0.01;
  const comparedSum = serverUnchanged ? roundEur(entry.reconciledTotalEur!) : itemsSumEur;
  const diff = roundEur(comparedSum - printed);
  const matched = Math.abs(diff) <= 0.05;

  const fmt = (n: number) => `${n >= 0 ? '' : '-'}${Math.abs(n).toFixed(2).replace('.', ',')} €`;
  const signedFmt = (n: number) => `${n > 0 ? '+' : n < 0 ? '-' : ''}${Math.abs(n).toFixed(2).replace('.', ',')} €`;

  return {
    status: matched ? 'matched' : 'mismatch',
    printedTotalEur: printed,
    itemsSumEur,
    diffEur: diff,
    label: matched
      ? `Summe stimmt (${fmt(printed)})`
      : `Differenz ${signedFmt(diff)} (erkannt ${fmt(comparedSum)} vs. Bon ${fmt(printed)})`,
  };
}

export function formatEngineLabel(engine?: string): string {
  const raw = (engine || '').trim().toLowerCase();
  if (!raw) return 'Lokal';
  if (raw === 'pdf_ebon') return 'PDF-eBon';
  if (raw === 'deterministic_text') return 'eBon-Text';
  if (raw === 'manual') return 'Manuell';
  if (raw.startsWith('paddleocr')) return 'Server-OCR (Paddle)';
  if (raw.startsWith('rapidocr')) return 'Server-OCR (Rapid)';
  if (raw.startsWith('tesseract')) return 'Server-OCR (Tesseract)';
  return raw.slice(0, 28);
}

export function sanitizeReceiptDraftItems(items: StagedScanItem[]): StagedScanItem[] {
  return items
    .map((item) => ({
      ...item,
      name: (item.name || '').trim(),
      quantity: Number.isFinite(item.quantity) && item.quantity > 0 ? roundEur(item.quantity) : 1,
      amount: (item.amount || '').trim() || '1 Stk.',
      category: (item.category || 'Trocken & Konserven') as InventoryCategory,
      shelfLifeDays: Number.isFinite(item.shelfLifeDays) && item.shelfLifeDays >= 1 ? Math.min(1825, Math.round(item.shelfLifeDays)) : 14,
      priceEur: Number.isFinite(item.priceEur) && item.priceEur >= 0 ? roundEur(item.priceEur) : 0,
    }))
    .filter((item) => item.name.length > 0);
}

/** Einfacher deterministischer Offline-/Demo-Parser für eingefügten eBon-Text (ohne Browser-Tesseract). */
export function parseSimpleReceiptTextLines(rawText: string, hintStore = ''): {
  store: string;
  items: StagedScanItem[];
  printedTotalEur: number;
  cookingTotalEur: number;
  snacksTotalEur: number;
  otherFoodTotalEur: number;
  checksumStatus: 'matched' | 'mismatch' | 'unknown';
  checksumDiffEur: number;
} {
  const lines = (rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const storeMatchRe = /\b(edeka|rewe|aldi\s*s[üu]d|aldi\s*nord|aldi|lidl|penny|kaufland|netto|dm|rossmann|m[üu]ller|hit|norma|globus|tegut|alnatura)\b/i;
  let store = hintStore.trim();
  if (!store) {
    for (const ln of lines.slice(0, 8)) {
      const m = ln.match(storeMatchRe);
      if (m) {
        store = m[1].replace(/\s+/g, ' ');
        store = store.charAt(0).toUpperCase() + store.slice(1);
        break;
      }
    }
  }
  const priceRe = /^(.+?)\s+(-?\d{1,4}[.,]\d{2})\s*(?:€|EUR)?\s*[ABCDE12\*]?\s*$/i;
  const totalRe = /\b(zu\s+zahlen|gesamt\s*betrag|summe\s*eur|endbetrag|gesamt|summe|total)\b/i;
  const skipRe = /\b(mwst|ust|netto|brutto|rückgeld|rueckgeld|wechselgeld|girocard|mastercard|visa|bar\s+eur|pfand|rabatt|nachlass|coupon|tragetasche|tüte|tuete)\b/i;
  let printedTotalEur = 0;
  const items: StagedScanItem[] = [];

  for (const ln of lines) {
    const m = ln.match(priceRe);
    if (!m) continue;
    const name = m[1].trim();
    const val = roundEur(Number(m[2].replace(',', '.')));
    if (!Number.isFinite(val)) continue;
    if (totalRe.test(name) && !/zwischen/i.test(name)) {
      printedTotalEur = Math.abs(val);
      break;
    }
    if (skipRe.test(name) || val <= 0) continue;
    const low = name.toLowerCase();
    let category: InventoryCategory = 'Trocken & Konserven';
    if (/milch|käse|joghurt|quark|skyr|butter|eier|fleisch|hähnchen|wurst|tofu|lachs|sahne/i.test(low)) {
      category = 'Kühlung (Milch/Fleisch/Tofu)';
    } else if (/apfel|banane|tomate|gurke|paprika|salat|zwiebel|knoblauch|kartoffel|karotte|möhre|broccoli|brokkoli|beere|zitrone|ingwer/i.test(low)) {
      category = 'Frisch & Gemüse';
    } else if (/wasser|saft|cola|limo|bier|wein|tee|kaffee|schorle/i.test(low)) {
      category = 'Getränke';
    } else if (/schoko|chip|keks|gummi|haribo|riegel|nutella|snack/i.test(low)) {
      category = 'Snacks & Süßes';
    } else if (/brot|brötchen|toast|brezel|croissant/i.test(low)) {
      category = 'Backwaren & Sonstiges';
    }
    const shelfLifeDays = suggestShelfLifeProfile(name, category, 'auto').shelfLifeDays;
    items.push({
      name: name.slice(0, 80),
      quantity: 1,
      amount: '1 Stk.',
      category,
      shelfLifeDays,
      priceEur: val,
    });
  }

  const totals = recalculateReceiptTotals(items);
  const diff = printedTotalEur > 0 ? roundEur(totals.itemsSumEur - printedTotalEur) : 0;
  const status: 'matched' | 'mismatch' | 'unknown' =
    printedTotalEur <= 0 ? 'unknown' : Math.abs(diff) <= 0.05 ? 'matched' : 'mismatch';

  return {
    store: store || 'Unbekannter Markt',
    items,
    printedTotalEur,
    cookingTotalEur: totals.cookingTotalEur,
    snacksTotalEur: totals.snacksTotalEur,
    otherFoodTotalEur: totals.otherFoodTotalEur,
    checksumStatus: status,
    checksumDiffEur: diff,
  };
}
