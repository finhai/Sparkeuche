import { cleanOfferDisplayName, resolveIngredientIconKey, sanitizeAmountLabel, sanitizeProductName } from './domain';
import { normalizeAndRotateImageFile } from './imageOrientation';
import {
  createLocalTesseractWorker,
  terminateWorkerSafely,
  withTimeout,
} from './receiptOcrClient';
import { suggestShelfLifeProfile } from './stock';
import type {
  BarcodeLookupResult,
  InventoryCategory,
  InventoryItem,
  StagedScanEntry,
  StagedScanItem,
  WeeklyOffer,
} from './types';

export interface ProductPhotoCandidate {
  name: string;
  category: InventoryCategory;
  confidence: 'high' | 'medium' | 'low';
  matchedSource: 'barcode' | 'inventory' | 'offer' | 'lexicon' | 'ocr_text';
  rawSnippet: string;
  ean?: string;
  suggestedStore?: string;
  offerPrice?: number;
  iconKey: string;
}

interface ProductKeywordEntry {
  name: string;
  category: InventoryCategory;
  patterns: RegExp[];
}

const GERMAN_PRODUCT_LEXICON: ProductKeywordEntry[] = [
  {
    name: 'Küchenrolle',
    category: 'Haushalt & Drogerie',
    patterns: [
      /k[uü]chenrolle/i,
      /k[uü]chent[uü]ch/i,
      /\bzewa\b/i,
      /wisch\s*&?\s*weg/i,
      /kitchen\s*towel/i,
      /saugstark.*blatt/i,
    ],
  },
  {
    name: 'Spülmaschinentabs',
    category: 'Haushalt & Drogerie',
    patterns: [
      /sp[uü]lmaschinentab/i,
      /geschirrsp[uü]ltab/i,
      /sp[uü]ltab/i,
      /\bfinish\b/i,
      /\bsomat\b/i,
      /all\s*in\s*1.*tab/i,
      /quantum.*tab/i,
      /powerball/i,
    ],
  },
  {
    name: 'Toilettenpapier',
    category: 'Haushalt & Drogerie',
    patterns: [
      /toilettenpapier/i,
      /klopapier/i,
      /\bhakle\b/i,
      /\bcharmin\b/i,
      /\bkokett\b/i,
      /\bsanft\s*&?\s*sicher\b/i,
      /4[-\s]*lagig/i,
      /3[-\s]*lagig/i,
    ],
  },
  {
    name: 'Taschentücher',
    category: 'Haushalt & Drogerie',
    patterns: [/taschent[uü]ch/i, /\btempo\b/i, /\bkleenex\b/i],
  },
  {
    name: 'Spülmittel',
    category: 'Haushalt & Drogerie',
    patterns: [/sp[uü]lmittel/i, /handsp[uü]l/i, /\bpril\b/i, /\bfairy\b/i, /\bfrosch\b.*sp[uü]l/i],
  },
  {
    name: 'Waschmittel',
    category: 'Haushalt & Drogerie',
    patterns: [/waschmittel/i, /vollwasch/i, /colorwasch/i, /\bpersil\b/i, /\bariel\b/i, /\bspee\b/i, /\blenor\b/i],
  },
  {
    name: 'Müllbeutel',
    category: 'Haushalt & Drogerie',
    patterns: [/m[uü]llbeutel/i, /m[uü]lls[aä]ck/i, /\bswirl\b/i, /zugband.*\d+\s*l/i],
  },
  {
    name: 'Backpapier',
    category: 'Küche & Non-Food',
    patterns: [/backpapier/i, /back[-\s]*bogen/i, /toppits.*back/i],
  },
  {
    name: 'Alufolie / Frischhaltefolie',
    category: 'Küche & Non-Food',
    patterns: [/alufolie/i, /frischhaltefolie/i, /\btoppits\b/i, /gefrierbeutel/i],
  },
  {
    name: 'Hafermilch',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    patterns: [/haferdrink/i, /hafermilch/i, /\boatly\b/i, /barista.*hafer/i, /oat\s*drink/i],
  },
  {
    name: 'Milch',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    patterns: [/vollmilch/i, /frischmilch/i, /h[-\s]*milch/i, /weidemilch/i, /\bmilch\b.*3[,.]5/i, /\bmilch\b.*1[,.]5/i],
  },
  {
    name: 'Butter',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    patterns: [/markenbutter/i, /s[uü][ßs]rahmbutter/i, /\bkerrygold\b/i, /\bmeggle\b.*butter/i, /streichzart/i],
  },
  {
    name: 'Käse',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    patterns: [/\bgouda\b/i, /emmentaler/i, /mozzarella/i, /parmesan/i, /schnittk[aä]se/i, /frischk[aä]se/i, /\bphiladelphia\b/i],
  },
  {
    name: 'Joghurt',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    patterns: [/joghurt/i, /naturjoghurt/i, /\bskyr\b/i, /\bquark\b/i, /speisequark/i],
  },
  {
    name: 'Eier',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    patterns: [/freiland.*eier/i, /bodenhaltung.*eier/i, /\b(?:6|10|12)\s*eier\b/i, /bio[-\s]*eier/i],
  },
  {
    name: 'Kaffee',
    category: 'Getränke',
    patterns: [/kaffee/i, /\bjacobs\b/i, /\btchibo\b/i, /\blavazza\b/i, /\bdallmayr\b/i, /\bmelitta\b/i, /espresso.*bohn/i],
  },
  {
    name: 'Tiefkühlpizza',
    category: 'Tiefkühl',
    patterns: [/ristorante/i, /tradizionale/i, /steinofen.*pizza/i, /tiefk[uü]hl.*pizza/i, /gustavo\s*gusto/i, /\bpizza\b.*salami/i, /\bpizza\b.*margherita/i],
  },
  {
    name: 'Nutella / Nuss-Nougat-Creme',
    category: 'Snacks & Süßes',
    patterns: [/\bnutella\b/i, /nuss[-\s]*nougat/i, /\bnudossi\b/i],
  },
  {
    name: 'Ketchup',
    category: 'Trocken & Konserven',
    patterns: [/tomaten[-\s]*ketchup/i, /\bketchup\b/i, /\bhela\b/i, /\bheinz\b.*ketchup/i],
  },
  {
    name: 'Senf',
    category: 'Trocken & Konserven',
    patterns: [/mittelscharf.*senf/i, /\bl[oö]wensenf\b/i, /\bbautz'?ner\b/i, /\bsenf\b/i],
  },
  {
    name: 'Olivenöl',
    category: 'Trocken & Konserven',
    patterns: [/oliven[oö]l/i, /nativ.*extra/i, /bertolli/i, /sonnenblumen[oö]l/i, /raps[oö]l/i],
  },
  {
    name: 'Spaghetti / Nudeln',
    category: 'Trocken & Konserven',
    patterns: [/spaghetti/i, /\bpenne\b/i, /\bfusilli\b/i, /\bbarilla\b/i, /\bde\s*cecco\b/i, /hartweizen.*nudeln/i],
  },
  {
    name: 'Reis',
    category: 'Trocken & Konserven',
    patterns: [/basmati/i, /jasminreis/i, /langkornreis/i, /\bonkel\s*ben/i, /\boryza\b/i],
  },
  {
    name: 'Passierte Tomaten / Tomatenmark',
    category: 'Trocken & Konserven',
    patterns: [/passierte\s*tomaten/i, /passata/i, /tomatenmark/i, /mutti/i, /oro\s*di\s*parma/i],
  },
  {
    name: 'Brot / Toast',
    category: 'Backwaren & Sonstiges',
    patterns: [/sandwich.*toast/i, /golden\s*toast/i, /vollkornbrot/i, /buttertoast/i, /kn[aä]ckebrot/i],
  },
  {
    name: 'Duschgel / Seife',
    category: 'Haushalt & Drogerie',
    patterns: [/duschgel/i, /cremedusche/i, /fl[uü]ssigseife/i, /\bnivea\b/i, /\bdove\b/i, /\bbalea\b/i, /\bfa\b.*dusche/i],
  },
  {
    name: 'Zahnpasta',
    category: 'Haushalt & Drogerie',
    patterns: [/zahnpasta/i, /zahncreme/i, /\bcolgate\b/i, /\belmex\b/i, /\bodol\b/i, /\bsignal\b/i],
  },
  {
    name: 'Shampoo',
    category: 'Haushalt & Drogerie',
    patterns: [/shampoo/i, /sp[uü]lung/i, /head\s*&?\s*shoulders/i, /\bguhl\b/i, /\belvital\b/i],
  },
  {
    name: 'Batterien',
    category: 'Haushalt & Drogerie',
    patterns: [/alkaline/i, /\bduracell\b/i, /\bvarta\b/i, /\benergizer\b/i, /batterie/i],
  },
];

function normalizeSearchToken(text: string): string {
  return text
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function guessCategoryFromName(name: string): InventoryCategory {
  const low = name.toLowerCase();
  if (/(küchenrolle|toilettenpapier|klopapier|taschentüch|spül|tab|waschmittel|müllbeutel|seife|dusch|zahnpasta|shampoo|batterie|putz|reinig)/.test(low)) {
    return 'Haushalt & Drogerie';
  }
  if (/(backpapier|alufolie|frischhalte|gefrierbeutel|pfanne|folie)/.test(low)) {
    return 'Küche & Non-Food';
  }
  if (/(milch|butter|käse|joghurt|quark|skyr|sahne|eier|tofu)/.test(low)) {
    return 'Kühlung (Milch/Fleisch/Tofu)';
  }
  if (/(tiefkühl|pizza|pommes|gyoza|tk)/.test(low)) {
    return 'Tiefkühl';
  }
  if (/(kaffee|tee|wasser|cola|saft|drink|limo|bier)/.test(low)) {
    return 'Getränke';
  }
  if (/(brot|toast)/.test(low)) {
    return 'Backwaren & Sonstiges';
  }
  if (/(nutella|marmelade|honig|schoko|chips)/.test(low)) {
    return 'Snacks & Süßes';
  }
  return 'Trocken & Konserven';
}

/**
 * Deterministically maps OCR text extracted from a product photo / packaging label to the best
 * grocery or household shopping list item using:
 * 1. Curated German packaging/brand lexicon (e.g. Zewa -> Küchenrolle, Finish -> Spülmaschinentabs)
 * 2. Exact/partial matches against the household's existing inventory items
 * 3. Active weekly supermarket offers
 * 4. Cleaned longest meaningful OCR line as editable fallback
 */
export function matchProductTextToShoppingCandidate(
  ocrText: string,
  inventory: InventoryItem[] = [],
  offers: WeeklyOffer[] = []
): ProductPhotoCandidate {
  const raw = (ocrText || '').trim();
  const normalizedOcr = normalizeSearchToken(raw);
  const firstMeaningfulLine = raw
    .split(/\r?\n/)
    .map((l) => l.replace(/[^\p{L}\p{N}\s.,&%-]/gu, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 3 && !/^\d+$/.test(l))
    .slice(0, 3)
    .join(' · ');

  // 1. Check German household/grocery lexicon (handles brand -> generic product e.g. Zewa -> Küchenrolle, Finish -> Spülmaschinentabs)
  for (const entry of GERMAN_PRODUCT_LEXICON) {
    if (entry.patterns.some((re) => re.test(raw) || re.test(normalizedOcr))) {
      const matchingOffer = offers.find((o) =>
        normalizeSearchToken(o.product).includes(normalizeSearchToken(entry.name.split('/')[0] ?? entry.name))
      );
      return {
        name: entry.name,
        category: entry.category,
        confidence: 'high',
        matchedSource: 'lexicon',
        rawSnippet: firstMeaningfulLine || entry.name,
        suggestedStore: matchingOffer?.store,
        offerPrice: matchingOffer?.price,
        iconKey: resolveIngredientIconKey(entry.name),
      };
    }
  }

  // 2. Match against existing inventory names (user photographing empty bottle/pack they already own)
  if (normalizedOcr.length >= 3) {
    let bestInv: { item: InventoryItem; score: number } | null = null;
    for (const item of inventory) {
      const cleanName = item.name.replace(/\([^)]*\)/g, '').trim();
      const normName = normalizeSearchToken(cleanName);
      if (normName.length < 3) continue;
      if (normalizedOcr.includes(normName)) {
        const score = normName.length + 10;
        if (!bestInv || score > bestInv.score) {
          bestInv = { item, score };
        }
      } else {
        const words = normName.split(' ').filter((w) => w.length >= 4);
        const hits = words.filter((w) => normalizedOcr.includes(w));
        if (hits.length > 0 && hits.length >= Math.ceil(words.length / 2)) {
          const score = hits.join(' ').length;
          if (!bestInv || score > bestInv.score) {
            bestInv = { item, score };
          }
        }
      }
    }
    if (bestInv) {
      return {
        name: bestInv.item.name.replace(/\s*\(Packung.*\)/i, '').trim(),
        category: bestInv.item.category,
        confidence: 'high',
        matchedSource: 'inventory',
        rawSnippet: firstMeaningfulLine || bestInv.item.name,
        suggestedStore: bestInv.item.store,
        iconKey: bestInv.item.iconKey || resolveIngredientIconKey(bestInv.item.name),
      };
    }
  }

  // 3. Match against current supermarket offers
  if (normalizedOcr.length >= 4) {
    for (const offer of offers) {
      const cleanProd = cleanOfferDisplayName(offer.product);
      const normProd = normalizeSearchToken(cleanProd);
      const tokens = normProd.split(' ').filter((t) => t.length >= 5);
      if (tokens.some((t) => normalizedOcr.includes(t))) {
        return {
          name: cleanProd,
          category: guessCategoryFromName(cleanProd),
          confidence: 'medium',
          matchedSource: 'offer',
          rawSnippet: firstMeaningfulLine || cleanProd,
          suggestedStore: offer.store,
          offerPrice: offer.price,
          iconKey: resolveIngredientIconKey(cleanProd),
        };
      }
    }
  }

  // 4. Clean OCR line fallback
  const fallbackWords = raw
    .split(/\r?\n/)
    .map((l) => l.replace(/[^a-zA-ZäöüÄÖÜß0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 4 && /[a-zA-ZäöüÄÖÜß]{3,}/.test(l));
  const bestLine = fallbackWords.sort((a, b) => b.length - a.length)[0]?.slice(0, 48) || '';

  return {
    name: bestLine || 'Produkt (bitte ergänzen)',
    category: bestLine ? guessCategoryFromName(bestLine) : 'Haushalt & Drogerie',
    confidence: bestLine ? 'low' : 'low',
    matchedSource: 'ocr_text',
    rawSnippet: firstMeaningfulLine,
    iconKey: resolveIngredientIconKey(bestLine || 'Einkauf'),
  };
}

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

type BarcodeDetectorCtor = new (options: { formats: string[] }) => BarcodeDetectorLike;

async function tryDecodeBarcodeFromPreviewUrl(previewUrl: string): Promise<string> {
  // 1. Native BarcodeDetector when supported
  const ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (ctor) {
    try {
      const detector = new ctor({
        formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'],
      });
      const img = new Image();
      img.src = previewUrl;
      await new Promise<void>((res, rej) => {
        img.onload = () => res();
        img.onerror = () => rej(new Error('Bild konnte nicht geladen werden'));
      });
      const hits = await detector.detect(img);
      const code = hits.find((h) => h.rawValue && h.rawValue.trim().length >= 8)?.rawValue?.trim();
      if (code) return code;
    } catch {
      // Fall through to ZXing
    }
  }

  // 2. ZXing image decode fallback (loaded lazily so pure-text matching works in all runtimes)
  try {
    const [{ BrowserMultiFormatReader }, zxingLib] = await Promise.all([
      import('@zxing/browser'),
      import('@zxing/library'),
    ]);
    const lib =
      (zxingLib as unknown as { default?: typeof import('@zxing/library') }).default ?? zxingLib;
    const hints = new Map();
    hints.set(lib.DecodeHintType.POSSIBLE_FORMATS, [
      lib.BarcodeFormat.EAN_13,
      lib.BarcodeFormat.EAN_8,
      lib.BarcodeFormat.UPC_A,
      lib.BarcodeFormat.UPC_E,
      lib.BarcodeFormat.CODE_128,
    ]);
    const reader = new BrowserMultiFormatReader(hints);
    const res = await reader.decodeFromImageUrl(previewUrl);
    const txt = res?.getText()?.trim();
    if (txt) return txt;
  } catch {
    // No barcode in photo — expected for front-of-pack photos
  }

  return '';
}

export async function recognizeProductFromPhoto(
  file: File,
  opts: {
    inventory?: InventoryItem[];
    offers?: WeeklyOffer[];
    rotation?: import('./types').QuarterTurn;
    onLookupBarcode?: (ean: string) => Promise<BarcodeLookupResult>;
    onStatus?: (msg: string) => void;
  }
): Promise<{ candidate: ProductPhotoCandidate; previewUrl: string; ocrText: string; ocrError?: string }> {
  opts.onStatus?.('Bereite Produktfoto vor …');
  const prepared = await normalizeAndRotateImageFile(file, opts.rotation ?? 0, 1400, 0.9, false);

  // Step 1: Try reading an EAN barcode first (fastest & most accurate if visible)
  opts.onStatus?.('Prüfe Barcode auf der Packung …');
  const ean = await tryDecodeBarcodeFromPreviewUrl(prepared.previewUrl);
  if (ean && opts.onLookupBarcode) {
    try {
      const lookup = await opts.onLookupBarcode(ean);
      if (lookup.found && lookup.name) {
        const clean = lookup.name.trim();
        return {
          previewUrl: prepared.previewUrl,
          ocrText: '',
          candidate: {
            name: clean,
            category: lookup.category || guessCategoryFromName(clean),
            confidence: 'high',
            matchedSource: 'barcode',
            rawSnippet: `EAN ${ean}`,
            ean,
            suggestedStore: lookup.store,
            iconKey: resolveIngredientIconKey(clean),
          },
        };
      }
    } catch {
      // Fall back to local label OCR below
    }
  }

  // Step 2: Run local self-hosted Tesseract OCR (deu) on product packaging text
  opts.onStatus?.('Lese Produktbeschriftung lokal …');
  let ocrText = '';
  let ocrError: string | undefined;
  let worker: Awaited<ReturnType<typeof createLocalTesseractWorker>> | null = null;
  try {
    const { PSM } = await import('tesseract.js');
    worker = await createLocalTesseractWorker({ psm: PSM.AUTO, timeoutMs: 28_000 });
    const result = await withTimeout(
      worker.recognize(prepared.file),
      26_000,
      'Produkt-Texterkennung dauerte zu lange.'
    );
    ocrText = (result?.data?.text || '').trim();
    if (ocrText.length < 15) {
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
        preserve_interword_spaces: '1',
      });
      const sparseRes = await withTimeout(
        worker.recognize(prepared.file),
        22_000,
        'Zweitprüfung Produktfoto dauerte zu lange.'
      );
      const sparseTxt = (sparseRes?.data?.text || '').trim();
      if (sparseTxt.length > ocrText.length) {
        ocrText = sparseTxt;
      }
    }
  } catch (err) {
    ocrError = err instanceof Error ? err.message : 'Lokale Texterkennung fehlgeschlagen.';
  } finally {
    await terminateWorkerSafely(worker);
  }

  opts.onStatus?.('Ordne Produkt zu …');
  const candidate = matchProductTextToShoppingCandidate(
    ocrText,
    opts.inventory ?? [],
    opts.offers ?? []
  );

  return {
    previewUrl: prepared.previewUrl,
    ocrText,
    ocrError,
    candidate: ean ? { ...candidate, ean } : candidate,
  };
}

/**
 * Parses fast comma- or newline-separated pantry quick-capture entries such as
 * "2x Vollmilch 1L, 500g Spaghetti, Passata, 3x Eier" into structured StagedScanItem rows.
 */
export function parsePantryQuickListText(
  rawText: string,
  inventory: InventoryItem[] = [],
  offers: WeeklyOffer[] = []
): StagedScanItem[] {
  const parts = (rawText || '')
    .split(/[\r\n,;]+/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 2);

  const items: StagedScanItem[] = [];
  for (const part of parts.slice(0, 40)) {
    let working = part;
    let quantity = 1;
    const prefixQty = working.match(/^(\d+(?:[.,]\d+)?)\s*(?:x|×|\*)\s+(.+)$/i);
    if (prefixQty) {
      quantity = Math.max(1, Math.round(Number.parseFloat(prefixQty[1].replace(',', '.')) || 1));
      working = prefixQty[2].trim();
    }

    let amount = '';
    const amountMatch = working.match(/(\d+(?:[.,]\d+)?\s*(?:kg|g|l|ml|stk\.?|st\.?|stück|er|pack|bund|becher|dose|glas))/i);
    if (amountMatch) {
      amount = amountMatch[1].replace(/\s+/g, ' ').trim();
    }

    const matched = matchProductTextToShoppingCandidate(working, inventory, offers);
    const cleanedRaw = sanitizeProductName(working) || working;
    const finalName =
      matched.confidence === 'high' && working.split(/\s+/).length <= 3
        ? matched.name
        : cleanedRaw;
    const category =
      matched.confidence === 'high' ? matched.category : guessCategoryFromName(finalName);
    const shelfProfile = suggestShelfLifeProfile(finalName, category, 'auto');

    items.push({
      name: finalName,
      quantity,
      amount: sanitizeAmountLabel(amount || (quantity > 1 ? `${quantity} Stk.` : ''), finalName) || (quantity > 1 ? `${quantity} Stk.` : '1 Stk.'),
      category,
      shelfLifeDays: shelfProfile.shelfLifeDays,
      priceEur: matched.offerPrice ?? 0,
    });
  }
  return items;
}

export function buildStagedProductScanEntry(
  items: StagedScanItem[],
  sourceLabel: string,
  todayIso: string,
  previewDataUrl?: string
): StagedScanEntry {
  return {
    id: `scan-prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    scanType: 'product',
    sourceLabel: sourceLabel || `Vorrat · ${items[0]?.name || 'Schnellerfassung'}`,
    createdAt: todayIso,
    items,
    offers: [],
    cookingTotalEur: 0,
    snacksTotalEur: 0,
    otherFoodTotalEur: 0,
    excludedNote: '',
    previewDataUrl,
  };
}
