import {
  sanitizeAmountLabel,
  sanitizeProductName,
  sanitizeReceiptExcludedNote,
  sanitizeReceiptStoreLabel,
} from './domain';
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
];

const PAYMENT_SLIP_MARKER_RE =
  /(kunden?[-\s]*beleg|kunde[-\s]*billeg|zahlungsbeleg|ec[-\s]*cash|girocard|kontaktlos|autorisierung|vu[-\s]*nummer|terminal[-\s]*id|a\.?i\.?d\.?\s*:)/i;

const HEADER_SKIP_RE =
  /^(?:kasse\b|kassierer|bediener|filiale\b|markt\s*\d|tel\.?|telefon|fax|www\.|http|steuernr|ust[-\s]*id|uid\b|datum\b|uhrzeit\b|bon[-\s]*nr|beleg[-\s]*nr|tse\b|signatur|seriennr|transaktion|vielen\s+dank|danke\s+für|öffnungszeiten|mo[-\s]*sa|gmbh|ohg|kg\b|ag\b|str\.|straße|platz\b|plz\b|\d{5}\s+[a-zäöüß])/i;

const TOTAL_LINE_RE =
  /\b(?:summe|gesamtbetrag|gesamt|zu\s+zahlen|endbetrag|rechnungsbetrag|total|bar\s+eur|ec[-\s]*zahlung|kartenzahlung|betrag\s+eur)\b/i;

const TAX_OR_CHANGE_RE =
  /\b(?:zwischensumme|mwst|ust\b|steuer|netto|brutto|rückgeld|wechselgeld|geg\.?\s*bar|gegeben|eur\s*=\s*|punkte|payback|deutschlandcard|edeka\s*genuss|bonus|rabattaktion)\b/i;

const EXCLUDED_DEPOSIT_OR_FEE_RE =
  /\b(?:pfand|leergut|einwegpfand|mehrwegpfand|pfandrückgabe|pfandbon|tragetasche|papiertüte|papiertasche|einkaufstasche|beutel|kühlbox|rabatt|sofortrabatt|coupon|gutschein|preisnachlass|storno|preiskorrektur|mitarbeiter[-\s]*rabatt)\b/i;

const NON_FOOD_EXCLUDE_RE =
  /\b(?:toilettenpapier|küchenrolle|spülmittel|geschirrspül|waschmittel|weichspüler|duschgel|shampoo|zahnpasta|deo\b|rasier|müllbeutel|backpapier|alufolie|frischhalte|kerze|batterie|katzenfutter|hundefutter|katzenstreu|zeitschrift|magazin|tabak|zigarette|briefmarke|telefonkarte)\b/i;

const SNACKS_DRINKS_RE =
  /\b(?:chips|flips|nachos|erdnüsse|salzstangen|schokolade|schoko|praline|kekse|keks|gummibär|haribo|bonbon|riegel|eis\b|speiseeis|nutella|cola|fanta|sprite|limonade|eistee|energy|red\s*bull|saft|schorle|wasser|sprudel|mineralwasser|bier|pils|weizen|wein|sekt|prosecco|kaffee|espresso|cappuccino|kakao)\b/i;

const OTHER_BAKERY_RE =
  /\b(?:brötchen|croissant|laugenstange|brezel|berliner|kuchen|teilchen|schnecke|baguette|ciabatta|bäcker)\b/i;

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
  const match = name.match(/\b(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|stk\.?|st\.?|stück|er|pack|beutel|dose|glas)\b/i);
  if (!match) {
    return { cleanName: name, amount: '1 Stk.' };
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
  const low = (sanitizeProductName(name) || name).toLowerCase();
  if (NON_FOOD_EXCLUDE_RE.test(low)) {
    return { category: 'Haushalt & Drogerie', shelfLifeDays: 365 };
  }
  if (
    /\b(?:tiefkühl|\btk\b|pizza|pommes|beeren\s*mix|spinat\s*tk|erbsen\s*tk|fischstäbchen|gyoza|joghurt\s*eis|joghurteis|fruchteis|milcheis|speiseeis|eiscreme)\b/i.test(
      low
    )
  ) {
    return { category: 'Tiefkühl', shelfLifeDays: 120 };
  }
  if (
    /\b(?:tomate|gurke|salat|paprika|karotte|möhre|zwiebel|knoblauch|kartoffel|brokkoli|blumenkohl|zucchini|aubergine|pilz|champignon|apfel|äpfel|banane|zitrone|orange|beere|erdbeere|avocado|ingwer|petersilie|basilikum|schnittlauch|rucola|spinat|lauch|porree)\b/i.test(
      low
    )
  ) {
    return { category: 'Frisch & Gemüse', shelfLifeDays: 6 };
  }
  if (
    /\b(?:milch|h-milch|haferdrink|sojadrink|mandeldrink|joghurt|quark|sahne|schlagsahne|crème|creme\s*fraiche|schmand|butter|margarine|käse|gouda|mozzarella|mözzarelli|mozzarelli|frischkäse|parmesan|emmentaler|feta|tofu|fleisch|hähnchen|hühnchen|pute|rind|schwein|hack|wurst|schinken|speck|bacon|salami|lachs|fisch|ei\b|eier|freiland)\b/i.test(
      low
    )
  ) {
    return { category: 'Kühlung (Milch/Fleisch/Tofu)', shelfLifeDays: 8 };
  }
  if (
    /\b(?:sojasauce|sriracha|teriyaki|sesamöl|kokosmilch|curry|kimchi|miso|nori|udon|ramen|reisnudeln|gochujang|wasabi)\b/i.test(
      low
    )
  ) {
    return { category: 'Asia / Spezial', shelfLifeDays: 180 };
  }
  if (SNACKS_DRINKS_RE.test(low)) {
    if (/\b(?:cola|fanta|sprite|limonade|eistee|energy|saft|schorle|wasser|sprudel|bier|wein|sekt|prosecco)\b/i.test(low)) {
      return { category: 'Getränke', shelfLifeDays: 90 };
    }
    return { category: 'Snacks & Süßes', shelfLifeDays: 60 };
  }
  if (OTHER_BAKERY_RE.test(low) || /\b(?:brot|vollkornbrot|toast)\b/i.test(low)) {
    return { category: 'Backwaren & Sonstiges', shelfLifeDays: 5 };
  }
  return { category: 'Trocken & Konserven', shelfLifeDays: 180 };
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
  // Strip optional German tax flags A, B, 1, 2, *, EUR at the very end
  const cleaned = line
    .replace(/\s+(?:eur|euro)\s*$/i, '')
    .replace(/\s+[AB12*]{1,2}\s*$/i, '')
    .trim();

  // Match trailing price like " 1,49" or " -1,00" or " 12.99"
  const match = cleaned.match(/^(.+?)\s+(-?\d{1,4}[.,]\d{2})\s*$/);
  if (!match) return null;

  let itemText = match[1].trim();
  const priceEur = parseGermanNumber(match[2]);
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
  const headerSlice = rawLines.slice(0, 8).join(' ');
  const fullJoined = rawLines.join(' ');

  let detectedStore = sanitizeReceiptStoreLabel(headerSlice, opts?.hintStore || '', []);
  if (detectedStore === 'Unbekannter Markt') {
    detectedStore = sanitizeReceiptStoreLabel(fullJoined, opts?.hintStore || '', []);
  }

  let printedTotalEur: number | null = null;
  let paymentSlipSignalCount = 0;
  for (const line of rawLines) {
    if (PAYMENT_SLIP_MARKER_RE.test(line)) {
      paymentSlipSignalCount += 1;
    }
    if (TOTAL_LINE_RE.test(line)) {
      const m = line.match(/(\d{1,4}[.,]\d{2})/);
      if (m) {
        const val = parseGermanNumber(m[1]);
        if (val > 0 && (printedTotalEur === null || /\b(?:summe|zu\s+zahlen|gesamtbetrag)\b/i.test(line))) {
          printedTotalEur = val;
        }
      }
    }
  }

  const items: StagedScanItem[] = [];
  const excludedReasons = new Set<string>();
  let pendingQty: QtySpec | null = null;
  let pendingNameWithoutPrice = '';

  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i];
    if (line.length < 2) continue;

    if (TOTAL_LINE_RE.test(line) || TAX_OR_CHANGE_RE.test(line) || PAYMENT_SLIP_MARKER_RE.test(line)) {
      pendingQty = null;
      pendingNameWithoutPrice = '';
      continue;
    }

    const qtySpec = parseQtyMultiplierLine(line);
    if (qtySpec) {
      const prev = items.length > 0 ? items[items.length - 1] : null;
      const matchesPrevTotal =
        prev !== null &&
        qtySpec.expectedTotalEur !== undefined &&
        Math.abs(prev.priceEur - qtySpec.expectedTotalEur) <= 0.04;
      if (prev && pendingNameWithoutPrice === '' && matchesPrevTotal) {
        // Multiplier line appeared right below the item (common on Edeka/Rewe thermal printers)
        prev.quantity = qtySpec.quantity;
        if (qtySpec.amountHint && prev.amount === '1 Stk.') {
          prev.amount = qtySpec.amountHint;
        }
      } else {
        pendingQty = qtySpec;
      }
      continue;
    }

    const trailing = extractTrailingPriceLine(line);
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

    const expanded = expandReceiptAbbreviations(rawName);
    if (expanded.length < 2 || /^\d+[.,]?\d*$/.test(expanded)) {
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

  const isPaymentSlipOnly = items.length === 0 && paymentSlipSignalCount >= 1;

  let confidence: ParsedReceiptResult['confidence'] = 'low';
  if (items.length >= 2) {
    if (
      printedTotalEur === null ||
      Math.abs(printedTotalEur - parsedItemsTotalEur) <= Math.max(2.5, printedTotalEur * 0.25)
    ) {
      confidence = 'high';
    } else {
      confidence = 'medium';
    }
  } else if (items.length === 1) {
    confidence = 'medium';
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
  };
}

export function buildStagedEntryFromParsedReceipt(
  parsed: ParsedReceiptResult,
  todayIso: string,
  previewDataUrl?: string
): StagedScanEntry {
  return {
    id: `scan-ocr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    scanType: 'receipt',
    sourceLabel: parsed.store || 'Unbekannter Markt',
    createdAt: todayIso,
    items: parsed.items,
    offers: [],
    cookingTotalEur: parsed.cookingTotalEur,
    snacksTotalEur: parsed.snacksTotalEur,
    otherFoodTotalEur: parsed.otherFoodTotalEur,
    excludedNote: parsed.excludedNote,
    previewDataUrl,
  };
}
