import {
  sanitizeAmountLabel,
  sanitizeProductName,
  sanitizeReceiptExcludedNote,
  sanitizeReceiptStoreLabel,
} from './domain';
import {
  inferInventoryCategory,
  NON_FOOD_RECEIPT_EXCLUDE_RE,
} from './categories';
import type { InventoryCategory, StagedScanEntry, StagedScanItem } from './types';

export interface ParsedReceiptResult {
  store: string;
  isPaymentSlipOnly: boolean;
  items: StagedScanItem[];
  cookingTotalEur: number;
  snacksTotalEur: number;
  otherFoodTotalEur: number;
  printedTotalEur: number | null;
  parsedItemsTotalEur: number;
  excludedNote: string;
  confidence: 'high' | 'medium' | 'low';
  engine: 'deterministic_text' | 'ocr_deterministic' | 'external_ocr_api';
  rawLineCount: number;
  /** Auf dem Bon abgedrucktes Kaufdatum im ISO-Format (YYYY-MM-DD), falls lesbar. */
  receiptDateIso?: string;
}

const ABBREVIATION_RULES: Array<[RegExp, string]> = [
  [/\bG\s*&\s*G\b/gi, 'GUT&GÜNSTIG'],
  [/\bK-?CL\.?\b/gi, 'K-Classic'],
  [/\bRBW\b/gi, 'REWE Beste Wahl'],
  [/\bALNAT\.?\b/gi, 'Alnatura'],
  [/\bTOM\.?\s*PASS\.?\b|\bPASS\.?\s*TOM\.?\b/gi, 'Passierte Tomaten'],
  [/\bTOM\.?\s*MARK\b/gi, 'Tomatenmark'],
  [/\bCH\.?\s*TOM(?:AT)?\.?\b|\bRISPENTOM\.?\b/gi, 'Tomaten'],
  [/\bHAFERDR\.?\b|\bHAFER\s*DR\.?\b/gi, 'Haferdrink'],
  [/\bSOJADR\.?\b/gi, 'Sojadrink'],
  [/\bMANDELDR\.?\b/gi, 'Mandeldrink'],
  [/\bH-?MILCH\b/gi, 'H-Milch'],
  [/\bFRISCHM\.?\b/gi, 'Frischmilch'],
  [/\bJOGH\.?\b|\bNAT\.?\s*JOGH\.?\b/gi, 'Joghurt'],
  [/\bMOZZAR\.?\b|\bMOZZ\.?\b/gi, 'Mozzarella'],
  [/\bCR[EÈ]ME\s*FR\.?\b/gi, 'Crème fraîche'],
  [/\bSCHLAGS\.?\b/gi, 'Schlagsahne'],
  [/\bFRISCHK\.?\b/gi, 'Frischkäse'],
  [/\bGOUDA\s*J\.?\b/gi, 'Gouda jung'],
  [/\bEMMENT\.?\b/gi, 'Emmentaler'],
  [/\bPARMES\.?\b/gi, 'Parmesan'],
  [/\bRÄUCH\.?\s*LACHS\b|\bRAUCHL\.?\b/gi, 'Räucherlachs'],
  [/\bHÄHN\.?\s*BR(?:UST)?\.?\b/gi, 'Hähnchenbrustfilet'],
  [/\bSCHWEINEFIL\.?\b/gi, 'Schweinefilet'],
  [/\bRINDERH\.?\b|\bRIND\.?\s*HACK\.?\b/gi, 'Rinderhackfleisch'],
  [/\bGEM\.?\s*HACK\.?\b/gi, 'Gemischtes Hackfleisch'],
  [/\bSPAGH\.?\b/gi, 'Spaghetti'],
  [/\bPENNE\s*RIG\.?\b/gi, 'Penne Rigate'],
  [/\bBASMAT(?:I)?\.?\s*R\.?\b/gi, 'Basmatireis'],
  [/\bJASMINR\.?\b/gi, 'Jasminreis'],
  [/\bSONNENBL\.?\s*[ÖO]L\b/gi, 'Sonnenblumenöl'],
  [/\bOLIVEN[ÖO]L\b/gi, 'Olivenöl'],
  [/\bRAPS[ÖO]L\b/gi, 'Rapsöl'],
  [/\bKART\.?\b/gi, 'Kartoffeln'],
  [/\bZWIEB\.?\b/gi, 'Zwiebeln'],
  [/\bKNOBL\.?\b/gi, 'Knoblauch'],
  [/\bSALATG\.?\b|\bGURKE\s*SCHL\.?\b/gi, 'Salatgurke'],
  [/\bPAPRIKA\s*M\.?\b/gi, 'Paprika Mix'],
  [/\bKAROTT\.?\b|\bMÖHR\.?\b/gi, 'Karotten'],
  [/\bCHAMP\.?\b/gi, 'Champignons'],
  [/\bBROKK\.?\b/gi, 'Brokkoli'],
  [/\bAVOC\.?\b/gi, 'Avocado'],
  [/\bBANAN\.?\b/gi, 'Bananen'],
  [/\bÄPF\.?\b|\bAPFEL\s*TAF\.?\b/gi, 'Äpfel'],
  [/\bZITR\.?\b/gi, 'Zitronen'],
  [/\bVOLLK\.?\s*BROT\b/gi, 'Vollkornbrot'],
  [/\bTOASTBR\.?\b/gi, 'Toastbrot'],
  [/\bHAFERFL\.?\b/gi, 'Haferflocken'],
  [/\bKOKOSM\.?\b/gi, 'Kokosmilch'],
  [/\bKIDNEYB\.?\b/gi, 'Kidneybohnen'],
  [/\bKICHERERBS\.?\b/gi, 'Kichererbsen'],
  [/\bERDNUSSM\.?\b/gi, 'Erdnussmus'],
  [/\bSCHOKOL\.?\b|\bSCHOK\.?\b/gi, 'Schokolade'],
  [/\bMINERALW\.?\b/gi, 'Mineralwasser'],
  [/\bAPFELSCH\.?\b/gi, 'Apfelschorle'],
  [/\bORANGENS\.?\b/gi, 'Orangensaft'],
  [/\bTOIL\.?\s*PAP\.?\b/gi, 'Toilettenpapier'],
  [/\bKÜCHENR\.?\b/gi, 'Küchenrolle'],
  [/\bSPÜLM\.?\b/gi, 'Spülmittel'],
  [/\bGESCHIRRT\.?\b/gi, 'Geschirrspültabs'],
  [/\bRONANASALAT\b/gi, 'Romanasalat'],
  [/\bROMANASALAT\b/gi, 'Romanasalat'],
  [/\bKAFFED?RINK\b/gi, 'Kaffeedrink'],
  [/\bCAPUC\.?\b/gi, 'Cappuccino'],
  [/\bGR[I1][EF8][S5]{1,2}P\.?\s*M\.?(?=\s|$)/gi, 'Grießpudding mit'],
  [/\bGR[I1][EF8][S5]{1,2}P\.?(?=\s|$)/gi, 'Grießpudding'],
  [/\bGR[I1][EF8][S5]{1,2}PUDDING\b/gi, 'Grießpudding'],
  [/\bG?L[UÜ]E?HW[UÜ]E?RMCHEN\b/gi, 'Glühwürmchen'],
  // Common German thermal OCR typos (T->1, I->T, W->N/M, O->0, clipped "Bio" -> "BI")
  [/\b(?!weizenmehl\b)[WNMH]E[IT1]ZE[NM]MEHL\b/gi, 'WEIZENMEHL'],
  [/\b(WEIZENMEHL|ROGGENMEHL|DINKELMEHL)\s+[1TI](405|55[0O]|630|050|150|370)\b/gi, '$1 T$2'],
  [/\b(WEIZENMEHL|ROGGENMEHL|DINKELMEHL)\s+T55O\b/gi, '$1 T550'],
  [/\b([A-ZÄÖÜa-zäöüß]{4,})\s+(?:BI|B10|B1O|BI0)$/gi, '$1 BIO'],
];

const PAYMENT_SLIP_MARKER_RE =
  /(kunden?[-\s]*beleg|kunde[-\s]*billeg|zahlungsbeleg|ec[-\s]*cash|gi?ro\s*card|kontaktlos|contactless|(?:debit\s+)?(?:m|n|rn)?aster\s*card|stercard|zahlung\s+erfolgt|autorisierung|vu[-\s]*n(?:umme)?r\.?|terminal[-\s]*id|a\.?i\.?d\.?\s*:)/i;

const HEADER_SKIP_RE =
  /^(?:kasse\b|kassierer|bediener|filiale\b|markt\s*\d|tel\.?|telefon|fax|www\.|http|steuernr|ust[-\s]*id|uid\b|datum\b|uhrzeit\b|bon[-\s]*nr|beleg[-\s]*nr|trace[-\s]*nr|vu[-\s]*nr|pos[-\s]*info|as[-\s]*zeit|as[-\s]*proc|capt\.?-\s*ref|tse\b|signatur|seriennr|transaktion|vielen\s+dank|danke\s+für|öffnungszeiten|mo[-\s]*sa|gmbh|ohg|kg\b|ag\b|str\.|straße|platz\b|plz\b|eur\b|bezahlung\b|approved\b|zahlung\s+erfolgt|\d{5}\s+[a-zäöüß])/i;

const TOTAL_LINE_RE =
  /\b(?:summe|su[mn]{1,2}e|gesamtbetrag|gesamt|zu\s+zahlen|endbetrag|rechnungsbetrag|total|bar\s+eur|ec[-\s]*zahlung|kartenzahlung|betrag\s+eur)(?:eur|\b)/i;

// Corrupted OCR renderings of "SUMME EUR" or truncated payment/tax labels (e.g. "SE 7 ER 5,50", "ER 5,50", "Bra 5,50")
const CORRUPTED_TOTAL_NAME_RE =
  /^(?:se|su|sum|summ|summe|sme|sume|er|ur|ir|eu|ejr|flr|eur|br|bra|brt|bru|betr|ges|gesa|bar|net|mw|mwst|ust|st|steu|[abce]\s*=)\s*(?:\d\s*)?(?:er|eur)?$/i;

// Markers indicating the universal German fiscal receipt footer (KassenSichV/TSE).
// Never match "Zwischensumme" since items can continue after a subtotal.
const FOOTER_STOP_RE =
  /\b(?:su[mn]{1,2}e|gesamtbetrag|zu\s+zahlen|endbetrag|rechnungsbetrag|bar\s+eur|betrag\s+eur|geg\.?\s*(?:bar|mastercard|visa|karte|ec|girocard|debit|kredit|credit|maestro|apple|google|pay)|kunden?[-\s]*beleg|kunde[-\s]*billeg|zahlungsbeleg|ec[-\s]*beleg|ec[-\s]*zahlung|kartenzahlung|bezahlung\b|zahlung\s+erfolgt|approved\b|debit\s+mastercard|contactless|steuer\s*%|tse[-\s]*(?:signatur|nr|transaktion)|tr(?:ace)?[-\s]*nr)\b|(?:m|n|rn)?aster\s*card|stercard|gi?ro\s*card/i;

function isTaxBreakdownLine(line: string): boolean {
  const s = (line || '').trim();
  if (!s) return false;
  // VAT table header or rows like "B= 7,0% 5,14 0,36 5,50" or OCR "8 7,0% 5.4 We 5,50"
  if (/(?:^|\s)(?:[abceABCE8]|[abceABCE]\s*=)\s*(?:7|19|0|5|16)(?:[.,]0)?\s*%(?=\s|$|\d)/.test(s)) {
    return true;
  }
  if (/\b(?:7|19)(?:[.,]0)?\s*%(?=\s|$|\d)/.test(s)) {
    const decimalCount = (s.match(/\d{1,4}[.,]\d{1,2}/g) || []).length;
    if (decimalCount >= 1 || /\b(?:mwst|ust|steuer|netto|brutto|bra|gesamt|we\b|b\s*=|a\s*=)\b/i.test(s)) {
      return true;
    }
  }
  return false;
}

const TAX_OR_CHANGE_RE =
  /\b(?:zwischensumme|mwst|ust\b|steuer|netto|brutto|rückgeld|wechselgeld|geg\.?\s*(?:bar|mastercard|visa|karte|ec|girocard|debit|kredit|credit|maestro|apple|google|pay)|gegeben|mastercard|visa\b|debit\s+card|debit\s+mastercard|contactless|zahlung\s+erfolgt|approved\b|trace[-\s]*nr|vu[-\s]*nr|pos[-\s]*info|as[-\s]*zeit|as[-\s]*proc|capt\.?-\s*ref|b\s*=\s*\d|eur\s*=\s*|punkte|payback|deutschlandcard|edeka\s*genuss|bonus|rabattaktion)\b|(?:m|n|rn)?aster\s*card|stercard|gi?ro\s*card|maestro/i;

const EXCLUDED_DEPOSIT_OR_FEE_RE =
  /\b(?:pfand|leergut|einwegpfand|mehrwegpfand|pfandrückgabe|pfandbon|tragetasche|papiertüte|papiertasche|einkaufstasche|beutel|kühlbox|rabatt|sofortrabatt|coupon|gutschein|preisnachlass|storno|preiskorrektur|mitarbeiter[-\s]*rabatt)\b/i;

const NON_FOOD_EXCLUDE_RE = NON_FOOD_RECEIPT_EXCLUDE_RE;

const RECEIPT_CUE_STORE_RE =
  /\b(?:edeka|rewe|aldi(?:\s*s[uü]d|\s*nord)?|lidl|penny|kaufland|netto(?:\s*marken[-\s]*discount)?|norma|marktkauf|tegut|globus|alnatura|go[\s_-]?asia|rossmann|dm[-\s]*drogerie|g\s*&\s*g|gut\s*&\s*g[uü]nstig|k-?classic|milbona|san\s+fabio)\b/i;

const RECEIPT_META_CUE_RE =
  /\b(?:summe|gesamtbetrag|zu\s+zahlen|endbetrag|zwischensumme|mwst|ust[-\s]*id|kasse\s*\d|beleg[-\s]*nr|bon[-\s]*nr|tse|rückgeld|wechselgeld|geg\.?\s*bar|girocard|kartenzahlung|ec[-\s]*beleg|kunden[-\s]*beleg|pfand|leergut|tragetasche)\b/i;

const RECEIPT_PRICE_LINE_RE = /(?:^|\s)-?\d{1,3}[.,]\d{2}(?:\s*(?:€|eur|[ab12*]{1,2}))?\s*$/i;

export interface OcrWordBox {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  conf?: number;
}

/**
 * Reconstructs visual horizontal reading rows from OCR word bounding boxes so left-aligned
 * product names and right-aligned prices ("1,19 A") stay paired on the same line even when
 * Tesseract/RapidOCR splits them into separate vertical text blocks.
 */
export function reconstructLinesFromWordBoxes(words: OcrWordBox[]): string[] {
  const clean = (words || [])
    .map((w) => ({
      text: (w.text || '').replace(/\s+/g, ' ').trim(),
      x0: Number.isFinite(w.x0) ? w.x0 : 0,
      y0: Number.isFinite(w.y0) ? w.y0 : 0,
      x1: Number.isFinite(w.x1) ? w.x1 : 0,
      y1: Number.isFinite(w.y1) ? w.y1 : 0,
      conf: typeof w.conf === 'number' ? w.conf : 80,
    }))
    .filter((w) => w.text.length > 0 && w.conf >= 0);

  if (clean.length === 0) return [];

  const heights = clean
    .map((w) => Math.max(4, w.y1 - w.y0))
    .sort((a, b) => a - b);
  const medianH = heights[Math.floor(heights.length / 2)] || 20;
  const rowTol = Math.max(8, medianH * 0.62);

  // Sort top-to-bottom by vertical center, then left-to-right
  const sorted = [...clean].sort((a, b) => {
    const ay = (a.y0 + a.y1) / 2;
    const by = (b.y0 + b.y1) / 2;
    return ay - by || a.x0 - b.x0;
  });

  const rows: Array<{ anchorY: number; tokens: typeof sorted }> = [];
  for (const tok of sorted) {
    const yMid = (tok.y0 + tok.y1) / 2;
    let bestRow: (typeof rows)[number] | null = null;
    let bestDist = Infinity;
    for (let i = Math.max(0, rows.length - 6); i < rows.length; i += 1) {
      const candidate = rows[i];
      const dist = Math.abs(candidate.anchorY - yMid);
      if (dist <= rowTol && dist < bestDist) {
        bestDist = dist;
        bestRow = candidate;
      }
    }
    if (!bestRow) {
      rows.push({ anchorY: yMid, tokens: [tok] });
    } else {
      bestRow.tokens.push(tok);
      bestRow.anchorY =
        bestRow.tokens.reduce((acc, t) => acc + (t.y0 + t.y1) / 2, 0) / bestRow.tokens.length;
    }
  }

  rows.sort((a, b) => a.anchorY - b.anchorY);
  const lines: string[] = [];
  for (const row of rows) {
    row.tokens.sort((a, b) => a.x0 - b.x0);
    const joined = row.tokens
      .map((t) => t.text)
      .join(' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (joined) lines.push(joined);
  }
  return lines;
}

/**
 * Detects whether OCR text from a camera photo represents a German supermarket receipt
 * rather than a single pantry product package, even when thermal print contrast made some prices blurry.
 */
export function hasReceiptTextCues(rawText: string): boolean {
  const lines = (rawText || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (lines.length === 0) return false;

  const joined = lines.join('\n');
  if (PAYMENT_SLIP_MARKER_RE.test(joined) || TOTAL_LINE_RE.test(joined) || TAX_OR_CHANGE_RE.test(joined)) {
    return true;
  }

  let priceLineCount = 0;
  let metaCueCount = 0;
  for (const line of lines) {
    if (RECEIPT_PRICE_LINE_RE.test(line)) priceLineCount += 1;
    if (RECEIPT_META_CUE_RE.test(line)) metaCueCount += 1;
  }

  if (priceLineCount >= 2 || metaCueCount >= 2) {
    return true;
  }
  if (RECEIPT_CUE_STORE_RE.test(joined) && (priceLineCount >= 1 || metaCueCount >= 1 || lines.length >= 4)) {
    return true;
  }
  if (EXCLUDED_DEPOSIT_OR_FEE_RE.test(joined) && (priceLineCount >= 1 || lines.length >= 3)) {
    return true;
  }
  return false;
}

function parseGermanNumber(raw: string): number {
  const cleaned = raw.replace(/\s+/g, '').replace(',', '.');
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

export function expandReceiptAbbreviations(rawName: string): string {
  let name = rawName
    .replace(/\s+[AB12*]$/i, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[•·\-_*]+\s*/, '')
    .trim();
  for (const [pattern, replacement] of ABBREVIATION_RULES) {
    name = name.replace(pattern, replacement);
  }
  return sanitizeProductName(name) || name.replace(/\s{2,}/g, ' ').trim();
}

function extractPackAndAmount(name: string): { cleanName: string; amount: string } {
  // Match explicit mass/volume/pack units first; require "er" to be directly attached or a standard pack count
  // so corrupted OCR currency tokens like "SE 7 ER" (from "EUR") are never mistaken for "7 er".
  const match = name.match(
    /\b(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|stk\.?|st\.?|stück|pack|beutel|dose|glas)\b|\b(2|3|4|5|6|8|10|12|15|16|18|20|24|30|40|50|60|100)er\b/i
  );
  if (!match) {
    return { cleanName: name, amount: '1 Stk.' };
  }
  if (match[3]) {
    return { cleanName: name, amount: `${match[3]}er` };
  }
  const unitRaw = match[2].toLowerCase().replace('.', '');
  const unit =
    unitRaw === 'st' || unitRaw === 'stk' || unitRaw === 'stück'
      ? 'Stk.'
      : unitRaw === 'kg'
        ? 'kg'
        : unitRaw === 'g'
          ? 'g'
          : unitRaw === 'ml'
            ? 'ml'
            : unitRaw === 'l'
              ? 'l'
              : unitRaw;
  return {
    cleanName: name,
    amount: `${match[1]} ${unit}`,
  };
}

export function classifyReceiptItemCategory(name: string): {
  category: InventoryCategory;
  shelfLifeDays: number;
} {
  const clean = sanitizeProductName(name) || name;
  const { category, shelfLifeDays } = inferInventoryCategory(clean);
  return { category, shelfLifeDays };
}

interface QtySpec {
  quantity: number;
  unitPrice?: number;
  expectedTotalEur?: number;
  amountHint?: string;
}

function parseQtyMultiplierLine(line: string): QtySpec | null {
  // e.g. "2 x 1,49" or "2 Stk x 1,49" or "3 x 0,79 EUR"
  const countMatch = line.match(/^\s*(\d{1,3})\s*(?:stk\.?|st\.?|x|\*)\s*(?:x|\*)?\s*(\d{1,4}[.,]\d{2})\b/i);
  if (countMatch) {
    const qty = Number.parseInt(countMatch[1], 10);
    const unitPrice = parseGermanNumber(countMatch[2]);
    if (qty >= 1 && qty <= 99) {
      return {
        quantity: qty,
        unitPrice,
        expectedTotalEur: Math.round(qty * unitPrice * 100) / 100,
      };
    }
  }
  // e.g. "0,482 kg x 3,99 EUR/kg" or "0.482 kg x 3.99"
  const weightMatch = line.match(
    /^\s*(\d{1,3}[.,]\d{2,3})\s*(kg|g)\s*[x*]\s*(\d{1,4}[.,]\d{2})/i
  );
  if (weightMatch) {
    const weightVal = parseGermanNumber(weightMatch[1]);
    const unit = weightMatch[2].toLowerCase();
    const unitPrice = parseGermanNumber(weightMatch[3]);
    const kgFactor = unit === 'g' ? weightVal / 1000 : weightVal;
    return {
      quantity: 1,
      unitPrice,
      expectedTotalEur: Math.round(kgFactor * unitPrice * 100) / 100,
      amountHint: `${weightMatch[1]} ${unit}`,
    };
  }
  return null;
}

function extractTrailingPriceLine(line: string): {
  itemText: string;
  priceEur: number;
  inlineQty?: number;
} | null {
  // Strip noisy trailing OCR border chars plus optional German tax flags A, B, 1, 2, *, €, EUR
  const stripped = (line || '').replace(/[\s|_~;:'"`·\])]+$/, '').trim();
  const withoutCurr = stripped.replace(/\s*(?:€|eur|euro)\s*$/i, '');
  const hadCurrency = withoutCurr !== stripped;
  const withoutTax = withoutCurr.replace(/(?:[\s|_]+[AB1248*#]{1,2}|(?<=\d)[AB12*]{1,2})\s*$/i, '');
  const hadLetterTax = /(?:[\s|_]+|(?<=\d))[AB*]{1,2}\s*$/i.test(withoutCurr);
  const hadTaxOrCurrency = hadCurrency || withoutTax !== withoutCurr;
  const cleaned = withoutTax.replace(/\s*(?:€|eur|euro)\s*$/i, '').trim();

  // Match trailing price like " 1,49", " -1,00", noisy OCR " 1, 49", or tax-flagged " 1.9 A" / " 119 A"
  let itemText = '';
  let priceEur = 0;
  const match = cleaned.match(/^(.+?)\s+(-?\d{1,4}\s*[.,]\s*\d{2})\s*$/);
  if (match) {
    itemText = match[1].trim();
    priceEur = parseGermanNumber(match[2].replace(/\s+/g, ''));
  } else if (hadTaxOrCurrency) {
    const shortMatch = cleaned.match(/^(.+?)\s+(-?\d{1,4}\s*[.,]\s*\d)\s*$/);
    if (shortMatch) {
      itemText = shortMatch[1].trim();
      priceEur = parseGermanNumber(shortMatch[2].replace(/\s+/g, ''));
    } else if (hadCurrency || hadLetterTax) {
      const centsMatch = cleaned.match(/^(.+?)\s+(\d{3,4})\s*$/);
      if (centsMatch) {
        const implied = Math.round(Number.parseInt(centsMatch[2], 10)) / 100;
        if (implied >= 0.1 && implied <= 49.99) {
          itemText = centsMatch[1].trim();
          priceEur = implied;
        }
      }
    }
  }
  if (!itemText || itemText.length < 2) return null;

  // Check inline leading qty: "2x GUT&GÜNSTIG MILCH" or "2 GUT&GÜNSTIG MILCH"
  let inlineQty: number | undefined;
  const leadQty = itemText.match(/^(\d{1,2})\s*[x*]\s+(.+)$/i);
  if (leadQty) {
    inlineQty = Number.parseInt(leadQty[1], 10);
    itemText = leadQty[2].trim();
  }

  // Check trailing inline unit price * multiplier, e.g. "Müller MÖZZARELLI 0,89 € x 2"
  const inlineUnitPriceQty = itemText.match(/^(.+?)\s+\d{1,4}[.,]\d{2}\s*(?:€|eur|euro)?\s*[x×*]\s*(\d{1,2})\s*$/i);
  if (inlineUnitPriceQty) {
    itemText = inlineUnitPriceQty[1].trim();
    inlineQty = inlineQty ?? Number.parseInt(inlineUnitPriceQty[2], 10);
  }
  itemText = sanitizeProductName(itemText) || itemText;

  return { itemText, priceEur, inlineQty };
}

/**
 * Detects an item line that accidentally fused a preceding multiplier token on the right,
 * e.g. "NEIZENMEHL T550 2 x 0,49" or "WEIZENMEHL T550 2 Stk x 0,49".
 */
function extractFusedTrailingMultiplier(line: string): {
  itemText: string;
  quantity: number;
  unitPrice: number;
  expectedTotalEur: number;
} | null {
  const m = (line || '').match(
    /^(.+?)\s+(\d{1,2})\s*(?:stk\.?|st\.?|stück)?\s*[x×*]\s*(\d{1,4}[.,]\d{2})\s*(?:€|eur|euro)?\s*$/i
  );
  if (!m) return null;
  const itemText = sanitizeProductName(m[1].trim()) || m[1].trim();
  const quantity = Number.parseInt(m[2], 10);
  const unitPrice = parseGermanNumber(m[3]);
  if (itemText.length < 2 || quantity < 2 || quantity > 99 || unitPrice <= 0) return null;
  return {
    itemText,
    quantity,
    unitPrice,
    expectedTotalEur: Math.round(quantity * unitPrice * 100) / 100,
  };
}

const IMPOSSIBLE_ONSET_RE =
  /^(?:fc|fn|fp|fq|ft|fz|gb|gd|gf|gj|gk|gm|gp|gq|gt|gv|gz|hb|hc|hd|hf|hg|hj|hk|hl|hm|hn|hp|hq|hr|hs|ht|hv|hw|hz|jb|jc|jd|jf|jg|jh|jk|jl|jm|jn|jp|jq|jr|js|jt|jv|jw|jx|jy|jz|kb|kc|kd|kf|kg|kh|kj|km|kp|kq|ks|kt|kv|kw|kz|lb|lc|ld|lf|lg|lk|lm|ln|lp|lq|lr|ls|lt|lv|lz|mb|md|mf|mg|mh|mj|mk|ml|mn|mp|mq|mr|ms|mt|mv|mz|nb|nc|nd|nf|ng|nh|nj|nk|nl|nm|np|nq|nr|ns|nt|nv|nz|pb|pc|pd|pg|pj|pk|pm|pn|pq|pt|pv|pw|pz|qb|qc|qd|qe|qf|qg|qh|qi|qj|qk|ql|qm|qn|qo|qp|qr|qs|qt|qv|qw|qx|qy|qz|rb|rc|rd|rf|rg|rj|rk|rl|rm|rn|rp|rq|rs|rt|rv|rz|tb|tc|td|tf|tg|tj|tk|tl|tm|tn|tp|tq|tv|tz|vb|vc|vd|vf|vg|vh|vj|vk|vl|vm|vn|vp|vq|vr|vs|vt|vw|vz|xb|xc|xd|xf|xg|xh|xj|xk|xl|xm|xn|xp|xq|xr|xs|xt|xv|xw|xz|zb|zc|zd|zf|zg|zh|zj|zk|zl|zm|zn|zp|zq|zr|zs|zt|zv|zx)/i;

const GARBLED_CLUSTER_RE =
  /(?:ehnl|ihnl|uhnl|yhnl|eeori|fcy|q[bcdfghjklmnpqrstvwxz]|j[bcdfghjklmnpqrstvwxz]|x[qzx]|[bcdfghjklmnpqrstvwxzß]{5,}|(.)\1\1)/i;

const KNOWN_DIGIT_WORDS_RE = /^(?:\d+(?:er|fach|g|kg|ml|l|%)?|3d|h2o|7up)$/i;

const KNOWN_REAL_SHORT_FOOD_RE = /^(?:ei|öl|tee|eis|mus|ses|rum|gin|jam)$/i;
const ALLOWED_SHORT_LABEL_TOKEN_RE = /^(?:in|im|an|am|zu|of|de|la|le|el|du|et|mit|und|von|aus|für|per|bio|ei|öl|dr|st|nr|pf|ok|kg|mg|ml|cl|dl|gr|xl|xs|tk|bbq|m|l|s|g)$/i;

/**
 * Returns true if a parsed receipt item name looks like garbled thermal-print OCR
 * or hallucinated vision text (e.g. "FCYANASALAT BIO", "K-FEEORINK Caplic", "JEHNLERMCHEN", "ER",
 * or fragmented payment noise like "ee TR a CH En astercard E").
 */
export function isLikelyGarbledOcrName(rawName: string): boolean {
  const name = (rawName || '').trim();
  if (
    isTaxBreakdownLine(name) ||
    CORRUPTED_TOTAL_NAME_RE.test(name) ||
    PAYMENT_SLIP_MARKER_RE.test(name) ||
    TAX_OR_CHANGE_RE.test(name)
  ) {
    return true;
  }
  if (/\b(?:7|19)(?:[.,]0)?\s*%\s*\d/.test(name)) return true;
  const lettersOnly = name.replace(/[^a-zA-ZäöüßÄÖÜ]/g, '');
  if (lettersOnly.length < 2) return true;
  if (lettersOnly.length <= 2 && !KNOWN_REAL_SHORT_FOOD_RE.test(name)) return true;

  const tokens = name.split(/[\s/]+/).filter(Boolean);
  let garbledTokens = 0;
  let contentTokens = 0;
  let shortNoiseTokens = 0;

  for (const rawTok of tokens) {
    const tok = rawTok.replace(/^[^a-zA-ZäöüßÄÖÜ0-9]+|[^a-zA-ZäöüßÄÖÜ0-9]+$/g, '');
    if (!tok || /^\d+(?:[.,]\d+)?%?$/.test(tok)) continue;
    if (KNOWN_DIGIT_WORDS_RE.test(tok)) continue;
    contentTokens += 1;

    // Mixed digits inside alphabetic word (e.g. "V0LLM1LCH", "St.35")
    if (/[a-zA-ZäöüßÄÖÜ]\d+[a-zA-ZäöüßÄÖÜ]|\d+[a-zA-ZäöüßÄÖÜ]{3,}|[a-zA-ZäöüßÄÖÜ]{2,}\.\d+/.test(tok)) {
      garbledTokens += 1;
      continue;
    }

    // Strange hyphenations like "K-FEEORINK" or "Crry-y"
    if (/^[a-zA-Z]-[a-zA-Z]{5,}$/.test(tok) && !/^(?:h-milch|k-classic|e-center|u-brot|t-shirt)$/i.test(tok)) {
      if (GARBLED_CLUSTER_RE.test(tok.slice(2)) || IMPOSSIBLE_ONSET_RE.test(tok.slice(2))) {
        garbledTokens += 1;
        continue;
      }
    }
    if (/[a-zäöüß]{2,}-[a-z]$/i.test(tok)) {
      garbledTokens += 1;
      continue;
    }

    const alphaSource =
      /^[a-zA-Z]-[a-zA-ZäöüßÄÖÜ]{3,}$/.test(tok) &&
      !/^(?:h-milch|k-classic|e-center|u-brot|t-shirt)$/i.test(tok)
        ? tok
        : tok.includes('-') && /^[a-zA-Z]-/i.test(tok)
          ? tok.slice(2)
          : tok;
    const alphaTok = alphaSource.replace(/[^a-zA-ZäöüßÄÖÜ]/g, '');
    if (alphaTok.length >= 4 && !/[aeiouyäöü]/i.test(alphaTok) && !/^(?:gmbh|mwst|inkl|exkl|brt)$/i.test(alphaTok)) {
      garbledTokens += 1;
      continue;
    }

    // Collapse German digraphs before checking consonant clusters & onsets
    const simplified = alphaTok
      .toLowerCase()
      .replace(/tsch|sch|chs|ck|tz|ph|th|qu/g, 'x');
    if (IMPOSSIBLE_ONSET_RE.test(alphaTok) || GARBLED_CLUSTER_RE.test(alphaTok) || /[bcdfghjklmnpqrstvwxzß]{4,}/.test(simplified)) {
      // Allow compound words whose inner 4-consonant boundary uses a valid coda+onset split unless onset/trigram failed
      if (IMPOSSIBLE_ONSET_RE.test(alphaTok) || GARBLED_CLUSTER_RE.test(alphaTok)) {
        garbledTokens += 1;
        continue;
      }
      if (!/[nrldmftgkbp][flbrplkrgrtrdrzwnvhs]/.test(simplified)) {
        garbledTokens += 1;
        continue;
      }
    }
    if (/^[a-zA-ZäöüßÄÖÜ]{1,2}$/.test(tok) && !ALLOWED_SHORT_LABEL_TOKEN_RE.test(tok)) {
      shortNoiseTokens += 1;
    }
  }

  if (contentTokens === 0) return true;
  if (contentTokens >= 3 && shortNoiseTokens >= 3 && shortNoiseTokens / contentTokens >= 0.5) {
    return true;
  }
  return garbledTokens > 0;
}

export function isSuspiciousReceiptPrice(
  priceEur: number,
  allPrices: number[],
  printedTotalEur: number | null
): boolean {
  if (!Number.isFinite(priceEur) || priceEur <= 0 || priceEur > 250) return true;
  const isRoundInt = priceEur >= 15 && Math.abs(priceEur - Math.round(priceEur)) < 0.001;
  if (isRoundInt && allPrices.length >= 2) {
    const sorted = [...allPrices].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] || 0;
    if (median > 0 && median < 6 && priceEur >= 20) return true;
  }
  if (printedTotalEur !== null && printedTotalEur > 0 && priceEur > printedTotalEur + 0.05) {
    return true;
  }
  return false;
}

export function extractReceiptDateIso(rawText: string): string | undefined {
  const text = rawText || '';
  const matchWithLabel = text.match(/datum\s*:?\s*(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(20\d{2})/i);
  const matchAny = matchWithLabel || text.match(/\b(\d{1,2})\.(\d{1,2})\.(20\d{2})\b/);
  if (!matchAny) return undefined;
  const day = Number.parseInt(matchAny[1], 10);
  const month = Number.parseInt(matchAny[2], 10);
  const year = Number.parseInt(matchAny[3], 10);
  if (year < 2020 || year > 2035 || month < 1 || month > 12 || day < 1 || day > 31) {
    return undefined;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function pickCleanMerchantHeaderLine(lines: string[]): string {
  for (const raw of lines.slice(0, 6)) {
    const line = raw
      .replace(/\s+/g, ' ')
      .replace(/^[|!\\/[\](){}*·•\-:,;]\s*/, '')
      .replace(/\s*[/\\|*_.,:;]+$/, '')
      // Strip isolated single-letter OCR edge noise like "V Shkelqim Lumi"
      .replace(/^[a-zA-Z]\s+(?=[A-ZÄÖÜ][a-zäöüß]{2,})/, '')
      .trim();
    if (line.length < 3 || line.length > 48) continue;
    if (/^[\d\s.,:/-]+$/.test(line)) continue;
    if (HEADER_SKIP_RE.test(line) || TOTAL_LINE_RE.test(line) || TAX_OR_CHANGE_RE.test(line) || PAYMENT_SLIP_MARKER_RE.test(line) || isTaxBreakdownLine(line)) {
      continue;
    }
    if (/\b(?:str\.?|straße|strasse|allee|gasse|weg|platz|ring)\s*\d/i.test(line)) continue;
    if (/\b(?:uid|ust[-\s]*id|steuernr|de\d{9}|\d{5}\s+[a-zäöüß])/i.test(line)) continue;
    if (/\b\d{1,3}[.,]\d{2}\s*(?:€|eur|[ab])?\s*$/i.test(line)) continue;
    if (isLikelyGarbledOcrName(line)) continue;
    const sanitized = sanitizeReceiptStoreLabel(line, '', []);
    if (!sanitized || sanitized === 'Unbekannter Markt') continue;
    return sanitized;
  }
  return '';
}

/**
 * Deterministic German supermarket receipt & eBon parser (0% LLM).
 * Handles paper OCR output (including Edeka/Netto Blue4est thermal lines)
 * as well as digital eBon plain text / PDF text exports.
 */
export function parseGermanReceiptText(
  rawText: string,
  opts?: {
    hintStore?: string;
    engine?: ParsedReceiptResult['engine'];
  }
): ParsedReceiptResult {
  const rawLines = (rawText || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const engine = opts?.engine ?? 'deterministic_text';
  const fullJoined = rawLines.join(' ');
  const receiptDateIso = extractReceiptDateIso(rawText);

  // Only match known supermarket chains against multi-line slices; for independent/franchise
  // receipts (e.g. "Shkelqim Lumi oHG"), pick ONE clean merchant header line instead of merging 8 lines.
  const knownStoreFromHeader = sanitizeReceiptStoreLabel(
    rawLines.slice(0, 6).join(' '),
    '',
    []
  );
  let detectedStore = 'Unbekannter Markt';
  const headerSliceKnownCheck = /\b(?:edeka|rewe|aldi|lidl|penny|kaufland|netto\s*(?:marken[-\s]*discount|city|markt)|dm|rossmann|müller|mueller|hit|norma|globus|tegut|famila|denn'?s|alnatura|go[\s_-]*asia|mix[\s_-]*markt|marktkauf|e\s*[-\s]?center)\b/i;
  if (headerSliceKnownCheck.test(rawLines.slice(0, 8).join(' '))) {
    detectedStore = knownStoreFromHeader;
  } else if (headerSliceKnownCheck.test(fullJoined)) {
    detectedStore = sanitizeReceiptStoreLabel(fullJoined, '', []);
  } else {
    const cleanMerchant = pickCleanMerchantHeaderLine(rawLines);
    detectedStore = cleanMerchant
      ? sanitizeReceiptStoreLabel(cleanMerchant, opts?.hintStore || '', [])
      : sanitizeReceiptStoreLabel('', opts?.hintStore || '', []);
  }

  const STRICT_PAYMENT_SLIP_RE =
    /(kunden?[-\s]*beleg|zahlungsbeleg|ec[-\s]*cash|girocard|autorisierung|vu[-\s]*n(?:umme)?r\.?|terminal[-\s]*id|a\.?i\.?d\.?\s*:)/i;
  let printedTotalEur: number | null = null;
  let paymentSlipSignalCount = 0;
  for (const line of rawLines) {
    if (STRICT_PAYMENT_SLIP_RE.test(line)) {
      paymentSlipSignalCount += 1;
    }
    if (TOTAL_LINE_RE.test(line)) {
      // Pick the LAST decimal amount on the line so tax-table rows like "Gesamtbetrag 5,14 0,36 5,50"
      // always extract Brutto (5,50) instead of Netto (5,14).
      const allMatches = Array.from(line.matchAll(/(\d{1,4}\s*[.,]\s*\d{1,2})/g));
      const m = allMatches.length > 0 ? allMatches[allMatches.length - 1] : null;
      if (m) {
        const val = parseGermanNumber(m[1].replace(/\s+/g, ''));
        if (val > 0 && (printedTotalEur === null || /\b(?:summe|zu\s+zahlen|gesamtbetrag)/i.test(line))) {
          printedTotalEur = val;
        }
      }
    }
  }

  const items: StagedScanItem[] = [];
  const excludedReasons = new Set<string>();
  let pendingQty: QtySpec | null = null;
  let pendingNameWithoutPrice = '';
  let inFooterSection = false;

  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i];
    if (line.length < 2) continue;

    const isSubtotalLine = /\bzwischensumme\b/i.test(line);
    if (!isSubtotalLine && items.length >= 1 && FOOTER_STOP_RE.test(line)) {
      inFooterSection = true;
      pendingQty = null;
      pendingNameWithoutPrice = '';
      continue;
    }
    if (inFooterSection) {
      continue;
    }

    if (
      TOTAL_LINE_RE.test(line) ||
      TAX_OR_CHANGE_RE.test(line) ||
      PAYMENT_SLIP_MARKER_RE.test(line) ||
      isTaxBreakdownLine(line)
    ) {
      if (printedTotalEur === null && (PAYMENT_SLIP_MARKER_RE.test(line) || /(?:m|n|rn)?aster\s*card|stercard|gi?ro\s*card/i.test(line))) {
        const payNums = Array.from(line.matchAll(/(\d{1,4}\s*[.,]\s*\d{2})/g));
        if (payNums.length > 0) {
          const val = parseGermanNumber(payNums[payNums.length - 1][1].replace(/\s+/g, ''));
          if (val > 0 && val <= 500) printedTotalEur = val;
        }
      }
      pendingQty = null;
      pendingNameWithoutPrice = '';
      continue;
    }

    const qtySpec = parseQtyMultiplierLine(line);
    if (qtySpec) {
      const prev = items.length > 0 ? items[items.length - 1] : null;
      const matchesPrevTotal =
        prev !== null &&
        prev.quantity === 1 &&
        qtySpec.expectedTotalEur !== undefined &&
        Math.abs(prev.priceEur - qtySpec.expectedTotalEur) <= 0.04;
      if (prev && matchesPrevTotal) {
        // Multiplier line belongs to the item directly above (even if an unpriced item line sat in between due to OCR)
        prev.quantity = qtySpec.quantity;
        if (qtySpec.amountHint && prev.amount === '1 Stk.') {
          prev.amount = sanitizeAmountLabel(qtySpec.amountHint, prev.name) || prev.amount;
        }
      } else {
        pendingQty = qtySpec;
      }
      continue;
    }

    // Handle OCR fusing the previous item's multiplier onto the next item name:
    // e.g. "GRIESSP.M. ZIMT 0,98 B" followed by "NEIZENMEHL T550 2 x 0,49"
    const fusedMult = extractFusedTrailingMultiplier(line);
    if (fusedMult) {
      const prev = items.length > 0 ? items[items.length - 1] : null;
      const matchesPrevTotal =
        prev !== null &&
        prev.quantity === 1 &&
        Math.abs(prev.priceEur - fusedMult.expectedTotalEur) <= 0.04;
      if (prev && matchesPrevTotal) {
        prev.quantity = fusedMult.quantity;
        pendingNameWithoutPrice = fusedMult.itemText;
        pendingQty = null;
        continue;
      }
    }

    let trailing = extractTrailingPriceLine(line);
    if (!trailing && pendingNameWithoutPrice) {
      const standalonePriceOnly =
        /^-?\d{1,4}\s*[.,]\s*\d{1,2}(?:\s*(?:€|eur|euro|[AB1248*#]{1,2}))?\s*$/i.test(line) ||
        /^\d{3,4}\s*(?:€|eur|euro|[AB*]{1,2})\s*$/i.test(line);
      if (standalonePriceOnly) {
        trailing = extractTrailingPriceLine(`${pendingNameWithoutPrice} ${line}`);
      }
    }
    if (!trailing) {
      // Might be a multi-line item title whose price is on the next line ("2 x 1,49   2,98 A")
      if (!HEADER_SKIP_RE.test(line) && !/^[-=*_.]{3,}$/.test(line) && line.length >= 3 && line.length <= 48) {
        pendingNameWithoutPrice = line;
      }
      continue;
    }

    let rawName = trailing.itemText;
    // Handle case where name was on previous line and this line was "2 x 1,49  2,98"
    if (/^\d+(?:[.,]\d+)?\s*(?:kg|g|stk\.?|st\.?)?\s*[x*]/i.test(rawName) && pendingNameWithoutPrice) {
      const qtyInner = parseQtyMultiplierLine(rawName);
      if (qtyInner) pendingQty = qtyInner;
      rawName = pendingNameWithoutPrice;
    }
    pendingNameWithoutPrice = '';

    const priceEur = trailing.priceEur;
    if (Math.abs(priceEur) > 500 || priceEur === 0) {
      pendingQty = null;
      continue;
    }

    if (priceEur < 0 || EXCLUDED_DEPOSIT_OR_FEE_RE.test(rawName)) {
      if (/pfand|leergut/i.test(rawName)) excludedReasons.add('Pfand/Leergut');
      else if (/tasche|tüte|beutel/i.test(rawName)) excludedReasons.add('Tragetaschen');
      else if (priceEur < 0 || /rabatt|coupon|nachlass|storno/i.test(rawName)) excludedReasons.add('Rabatt/Storno');
      pendingQty = null;
      continue;
    }

    if (HEADER_SKIP_RE.test(rawName) || /^[-=*_.]{2,}$/.test(rawName) || /^\d{4,}$/.test(rawName)) {
      pendingQty = null;
      continue;
    }

    if (CORRUPTED_TOTAL_NAME_RE.test(rawName.trim())) {
      if (printedTotalEur === null && priceEur > 0) {
        printedTotalEur = priceEur;
      }
      pendingQty = null;
      continue;
    }

    const expanded = expandReceiptAbbreviations(rawName);
    if (expanded.length < 2 || /^\d+[.,]?\d*$/.test(expanded) || CORRUPTED_TOTAL_NAME_RE.test(expanded.trim())) {
      pendingQty = null;
      continue;
    }
    const expandedLetters = expanded.replace(/[^a-zA-ZäöüßÄÖÜ]/g, '');
    if (expandedLetters.length === 2 && !KNOWN_REAL_SHORT_FOOD_RE.test(expanded.trim())) {
      if (printedTotalEur === null && priceEur > 0 && /^(?:er|ur|ir|eu|br|se|su|ar|tr|mw|st)$/i.test(expandedLetters)) {
        printedTotalEur = priceEur;
      }
      pendingQty = null;
      continue;
    }

    if (NON_FOOD_EXCLUDE_RE.test(expanded)) {
      excludedReasons.add('Non-Food/Drogerie');
      pendingQty = null;
      continue;
    }

    const { cleanName, amount } = extractPackAndAmount(expanded);
    const { category, shelfLifeDays } = classifyReceiptItemCategory(cleanName);
    const quantity = trailing.inlineQty ?? pendingQty?.quantity ?? 1;
    const effectiveAmount = sanitizeAmountLabel(pendingQty?.amountHint || amount, cleanName) || '1 Stk.';
    pendingQty = null;

    items.push({
      name: cleanName,
      quantity,
      amount: effectiveAmount,
      category,
      shelfLifeDays,
      priceEur,
    });
  }

  // Re-infer supermarket from recognized private labels (e.g. GUT&GÜNSTIG -> Edeka, ja! -> Rewe)
  const storeAfterItems = sanitizeReceiptStoreLabel(
    detectedStore === 'Unbekannter Markt' ? '' : detectedStore,
    opts?.hintStore || '',
    items
  );
  const store = storeAfterItems || 'Unbekannter Markt';

  let cookingTotalEur = 0;
  let snacksTotalEur = 0;
  let otherFoodTotalEur = 0;
  for (const it of items) {
    if (it.category === 'Snacks & Süßes' || it.category === 'Getränke') {
      snacksTotalEur += it.priceEur;
    } else if (it.category === 'Backwaren & Sonstiges') {
      otherFoodTotalEur += it.priceEur;
    } else {
      cookingTotalEur += it.priceEur;
    }
  }
  cookingTotalEur = Math.round(cookingTotalEur * 100) / 100;
  snacksTotalEur = Math.round(snacksTotalEur * 100) / 100;
  otherFoodTotalEur = Math.round(otherFoodTotalEur * 100) / 100;
  const parsedItemsTotalEur = Math.round((cookingTotalEur + snacksTotalEur + otherFoodTotalEur) * 100) / 100;

  const hasReceiptTaxTable =
    /\b(?:mwst|ust\b|ust[-\s]*id|uid[-\s]*nr\.?|steuernr|mehrwertsteuer|zwischensumme|brutto|netto|tse[-\s]*(?:transaktion|signatur|serien)|pfand)\b/i.test(
      fullJoined
    );
  const hasTseBase64Signature = /[A-Za-z0-9+/]{24,}/.test(fullJoined);
  const standalonePriceLines = rawLines.filter((ln) => /(?:^|\s)\d{1,3}[.,]\d{2}(?:\s*(?:€|eur|[ab12*]))?\s*$/i.test(ln)).length;
  const isPaymentSlipOnly =
    items.length === 0 &&
    paymentSlipSignalCount >= 1 &&
    (rawText || '').length <= 850 &&
    rawLines.length <= 22 &&
    !hasReceiptTaxTable &&
    !hasTseBase64Signature &&
    standalonePriceLines < 2 &&
    excludedReasons.size === 0;

  const candidateContentLines = rawLines.filter(
    (ln) =>
      ln.length >= 3 &&
      !TOTAL_LINE_RE.test(ln) &&
      !TAX_OR_CHANGE_RE.test(ln) &&
      !PAYMENT_SLIP_MARKER_RE.test(ln) &&
      !HEADER_SKIP_RE.test(ln) &&
      !/^[-=*_.]{3,}$/.test(ln)
  ).length;

  const allItemPrices = items.map((it) => it.priceEur);
  const garbledItemCount = items.filter((it) => isLikelyGarbledOcrName(it.name)).length;
  const suspiciousPriceCount = items.filter((it) =>
    isSuspiciousReceiptPrice(it.priceEur, allItemPrices, printedTotalEur)
  ).length;
  const qualityCompromised =
    (items.length > 0 && garbledItemCount / items.length >= 0.34) || suspiciousPriceCount > 0;

  let confidence: ParsedReceiptResult['confidence'] = 'low';
  if (qualityCompromised) {
    confidence = 'low';
  } else if (items.length >= 2) {
    const sparseAgainstBody = items.length <= 2 && candidateContentLines >= 8;
    const reasonablyDense = items.length >= 3 || candidateContentLines <= items.length * 2 + 3;
    if (sparseAgainstBody) {
      confidence = 'low';
    } else if (printedTotalEur !== null && printedTotalEur > 0) {
      const diff = Math.abs(printedTotalEur - parsedItemsTotalEur);
      if (diff <= Math.max(0.1, printedTotalEur * 0.03) && garbledItemCount === 0) {
        confidence = 'high';
      } else if (diff <= Math.max(1.0, printedTotalEur * 0.15) && garbledItemCount === 0) {
        confidence = 'medium';
      } else {
        confidence = 'low';
      }
    } else if (items.length >= 3 && reasonablyDense && garbledItemCount === 0) {
      confidence = 'high';
    } else {
      confidence = 'medium';
    }
  } else if (items.length === 1) {
    if (
      printedTotalEur !== null &&
      printedTotalEur > 0 &&
      Math.abs(printedTotalEur - parsedItemsTotalEur) > Math.max(0.1, printedTotalEur * 0.05)
    ) {
      confidence = 'low';
    } else {
      confidence = candidateContentLines >= 6 ? 'low' : 'medium';
    }
  }

  const excludedNoteRaw =
    excludedReasons.size > 0
      ? `Herausgerechnet: ${Array.from(excludedReasons).join(', ')}`
      : '';
  const excludedNote = sanitizeReceiptExcludedNote(excludedNoteRaw);

  return {
    store: store === 'Unbekannter Markt' && isPaymentSlipOnly ? '' : store,
    isPaymentSlipOnly,
    items,
    cookingTotalEur,
    snacksTotalEur,
    otherFoodTotalEur,
    printedTotalEur,
    parsedItemsTotalEur,
    excludedNote,
    confidence,
    engine,
    rawLineCount: rawLines.length,
    ...(receiptDateIso ? { receiptDateIso } : {}),
  };
}

export function isReceiptParseComplete(parsed: ParsedReceiptResult, rawText = ''): boolean {
  if (parsed.isPaymentSlipOnly) return true;
  if (parsed.items.length === 0) return false;
  if (parsed.confidence === 'low') return false;
  const garbledCount = parsed.items.filter((it) => isLikelyGarbledOcrName(it.name)).length;
  if (garbledCount > 0 && (parsed.items.length === 1 || garbledCount / parsed.items.length >= 0.34)) return false;
  if (
    parsed.items.length === 1 &&
    parsed.engine !== 'deterministic_text' &&
    (parsed.printedTotalEur === null || parsed.printedTotalEur <= 0) &&
    !inferInventoryCategory(parsed.items[0].name).confident
  ) {
    return false;
  }
  const candidateLines = (rawText || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(
      (ln) =>
        ln.length >= 3 &&
        !TOTAL_LINE_RE.test(ln) &&
        !TAX_OR_CHANGE_RE.test(ln) &&
        !PAYMENT_SLIP_MARKER_RE.test(ln) &&
        !HEADER_SKIP_RE.test(ln) &&
        !/^[-=*_.]{3,}$/.test(ln)
    ).length;
  if (candidateLines >= 8 && parsed.items.length <= 2) {
    return false;
  }
  if (
    parsed.printedTotalEur !== null &&
    parsed.printedTotalEur > 0 &&
    parsed.items.length < 4 &&
    parsed.parsedItemsTotalEur < parsed.printedTotalEur * 0.4
  ) {
    return false;
  }
  if (
    parsed.printedTotalEur !== null &&
    parsed.printedTotalEur > 0 &&
    Math.abs(parsed.parsedItemsTotalEur - parsed.printedTotalEur) >
      Math.max(0.5, parsed.printedTotalEur * 0.1)
  ) {
    return false;
  }
  return true;
}

export function buildStagedEntryFromParsedReceipt(
  parsed: ParsedReceiptResult,
  todayIso: string,
  previewDataUrl?: string,
  rawOcrText?: string
): StagedScanEntry {
  const cleanRaw = (rawOcrText || '').trim();
  return {
    id: `scan-ocr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    scanType: 'receipt',
    sourceLabel: parsed.store || 'Unbekannter Markt',
    createdAt: parsed.receiptDateIso || todayIso,
    items: parsed.items,
    offers: [],
    cookingTotalEur: parsed.cookingTotalEur,
    snacksTotalEur: parsed.snacksTotalEur,
    otherFoodTotalEur: parsed.otherFoodTotalEur,
    excludedNote: parsed.excludedNote,
    previewDataUrl,
    ...(cleanRaw ? { rawOcrText: cleanRaw.slice(0, 4000) } : {}),
  };
}
