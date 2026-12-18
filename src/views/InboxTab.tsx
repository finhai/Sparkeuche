import React, { memo, Suspense, lazy, useCallback, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  FileText,
  ImagePlus,
  Package,
  Pencil,
  Plus,
  ScanBarcode,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { BarcodeConfirmPayload } from '../components/BarcodeScannerModal';
import { DisplayOptionsMenu } from '../components/DisplayOptionsMenu';
import { ProductGlyph } from '../components/ProductGlyph';
import { SortControl, type SortOption } from '../components/SortControl';
import { DEFAULT_DISPLAY_PREFERENCES } from '../lib/catalogs';
import {
  DEFAULT_STORES,
  INVENTORY_CATEGORIES,
  detectContainerKind,
  formatEur,
  getPackagingLabel,
  isReceiptNoiseLabel,
  resolveIngredientIconKey,
  sanitizeReceiptExcludedNote,
  sanitizeReceiptStoreLabel,
} from '../lib/domain';
import { lookupLocalBarcode } from '../lib/localCatalog';
import {
  buildStagedProductScanEntry,
  parsePantryQuickListText,
  recognizeProductFromPhoto,
} from '../lib/productPhotoRecognizer';
import {
  buildStagedEntryFromParsedReceipt,
  isLikelyGarbledOcrName,
  isReceiptParseComplete,
  parseGermanReceiptText,
} from '../lib/receiptParser';
import { isPdfFile } from '../lib/pdfReceipt';
import {
  importPdfReceiptFile,
  prepareClientUploadImages,
  recognizeReceiptSmart,
} from '../lib/receiptOcrClient';
import { suggestShelfLifeProfile } from '../lib/stock';
import type {
  BarcodeLookupResult,
  DisplayPreferences,
  InventoryCategory,
  InventoryItem,
  QuarterTurn,
  ScanUploadResult,
  ScanUploadType,
  SortDirection,
  StagedScanEntry,
  StagedScanItem,
  WeeklyOffer,
} from '../lib/types';

const BarcodeScannerModal = lazy(() =>
  import('../components/BarcodeScannerModal').then((m) => ({ default: m.BarcodeScannerModal }))
);

type EntrySortKey = 'createdAt' | 'scanType' | 'sourceLabel' | 'count' | 'total';
type LineSortKey = 'name' | 'price' | 'category' | 'quantity' | 'shelfLife';

const ENTRY_SORT_OPTIONS: Array<SortOption<EntrySortKey>> = [
  { value: 'createdAt', label: 'Datum' },
  { value: 'scanType', label: 'Typ' },
  { value: 'sourceLabel', label: 'Quelle' },
  { value: 'count', label: 'Positionen' },
  { value: 'total', label: 'Summe' },
];

const LINE_SORT_OPTIONS: Array<SortOption<LineSortKey>> = [
  { value: 'name', label: 'Name' },
  { value: 'price', label: 'Preis' },
  { value: 'category', label: 'Kategorie' },
  { value: 'quantity', label: 'Menge' },
  { value: 'shelfLife', label: 'Haltbarkeit' },
];

const FLYER_SORT_OPTIONS: Array<SortOption<'name' | 'price' | 'category'>> = [
  { value: 'name', label: 'Name' },
  { value: 'price', label: 'Preis' },
  { value: 'category', label: 'Kategorie' },
];

function entryCount(entry: StagedScanEntry): number {
  return entry.scanType === 'flyer' ? entry.offers.length : entry.items.length;
}

function entryTotal(entry: StagedScanEntry): number {
  if (entry.scanType === 'flyer') {
    return entry.offers.reduce((sum, o) => sum + o.price, 0);
  }
  return entry.cookingTotalEur + entry.snacksTotalEur + entry.otherFoodTotalEur;
}

function recalculateReceiptTotals(items: StagedScanItem[]): {
  cookingTotalEur: number;
  snacksTotalEur: number;
  otherFoodTotalEur: number;
} {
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

interface InboxTabProps {
  entries: StagedScanEntry[];
  inventory?: InventoryItem[];
  offers?: WeeklyOffer[];
  selectedStores?: string[];
  serverMode?: boolean;
  allowExternalBarcodeLookup?: boolean;
  onCommitScan: (entry: StagedScanEntry) => void;
  onUpdateEntry?: (entry: StagedScanEntry) => void;
  onStageScan?: (entry: StagedScanEntry, taskLabel: string) => void;
  onStageStructuredScan?: (entry: StagedScanEntry, taskLabel: string) => Promise<StagedScanEntry>;
  onUploadScanFiles?: (
    scanType: ScanUploadType,
    files: File[],
    store?: string,
    rotation?: QuarterTurn,
    allowVision?: boolean
  ) => Promise<ScanUploadResult>;
  onUploadReceiptText?: (text: string, store?: string) => Promise<void>;
  onUploadReceiptPdf?: (file: File, store?: string) => Promise<void>;
  onLookupBarcode?: (ean: string) => Promise<BarcodeLookupResult>;
  onAddFromBarcode?: (payload: BarcodeConfirmPayload) => Promise<void>;
  todayIso?: string;
  onDiscardScan: (id: string) => void;
  onSwitchToMobile?: () => void;
  display?: DisplayPreferences;
  onChangeDisplay?: (next: DisplayPreferences) => void;
}

export const InboxTab: React.FC<InboxTabProps> = memo(({
  entries,
  inventory = [],
  offers = [],
  selectedStores = DEFAULT_STORES,
  serverMode = false,
  allowExternalBarcodeLookup = true,
  onCommitScan,
  onUpdateEntry,
  onStageScan,
  onStageStructuredScan,
  onUploadScanFiles,
  onUploadReceiptText,
  onUploadReceiptPdf,
  onLookupBarcode,
  onAddFromBarcode,
  todayIso = new Date().toISOString().slice(0, 10),
  onDiscardScan,
  onSwitchToMobile,
  display = DEFAULT_DISPLAY_PREFERENCES,
  onChangeDisplay,
}) => {
  const vis = display.inbox;
  const [copiedLink, setCopiedLink] = useState(false);
  const [feedback, setFeedback] = useState('');

  const [entrySort, setEntrySort] = useState<EntrySortKey>('createdAt');
  const [entrySortDir, setEntrySortDir] = useState<SortDirection>('desc');
  const [lineSort, setLineSort] = useState<LineSortKey>('name');
  const [lineSortDir, setLineSortDir] = useState<SortDirection>('asc');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<StagedScanEntry | null>(null);
  const [showEbonImport, setShowEbonImport] = useState(false);
  const [showQuickPantry, setShowQuickPantry] = useState(false);
  const [quickPantryText, setQuickPantryText] = useState('');
  const [ebonText, setEbonText] = useState('');
  const [ebonStore, setEbonStore] = useState('');
  const [ebonImporting, setEbonImporting] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [desktopPhotoMode, setDesktopPhotoMode] = useState<'receipt' | 'receipt_llm' | 'product' | 'flyer'>('receipt');
  const [barcodeModalOpen, setBarcodeModalOpen] = useState(false);
  const [optInVisionFiles, setOptInVisionFiles] = useState<File[] | null>(null);

  const sortedEntries = useMemo(() => {
    const factor = entrySortDir === 'asc' ? 1 : -1;
    return [...entries].sort((a, b) => {
      let cmp = 0;
      switch (entrySort) {
        case 'scanType':
          cmp = a.scanType.localeCompare(b.scanType, 'de');
          break;
        case 'sourceLabel':
          cmp = a.sourceLabel.localeCompare(b.sourceLabel, 'de');
          break;
        case 'count':
          cmp = entryCount(a) - entryCount(b);
          break;
        case 'total':
          cmp = entryTotal(a) - entryTotal(b);
          break;
        case 'createdAt':
        default:
          cmp = a.createdAt.localeCompare(b.createdAt);
          break;
      }
      return cmp * factor || b.createdAt.localeCompare(a.createdAt);
    });
  }, [entries, entrySort, entrySortDir]);

  async function handleCopyMobileLink() {
    if (typeof window === 'undefined' || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/?view=mobile`);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // Clipboard unavailable on plain non-focused contexts
    }
  }

  const effectiveBarcodeLookup = useCallback(
    async (ean: string) => {
      if (onLookupBarcode) return onLookupBarcode(ean);
      return lookupLocalBarcode(ean);
    },
    [onLookupBarcode]
  );

  async function stageStructuredDesktop(entry: StagedScanEntry, taskLabel: string): Promise<StagedScanEntry> {
    if (onStageStructuredScan) {
      return onStageStructuredScan(entry, taskLabel);
    }
    onStageScan?.(entry, taskLabel);
    return entry;
  }

  async function handleDesktopPhotoFiles(files: File[]) {
    if (files.length === 0 || ebonImporting) return;
    setEbonImporting(true);
    setOptInVisionFiles(null);

    let serverAttempted = false;
    const tryDesktopServerFallback = async (
      targetType: ScanUploadType,
      sourceFiles: File[],
      statusText: string
    ): Promise<boolean> => {
      if (!onUploadScanFiles) return false;
      serverAttempted = true;
      setFeedback(statusText);
      const isReceiptUpload = targetType === 'receipt' || targetType === 'auto';
      const compact = await prepareClientUploadImages(sourceFiles, {
        maxFiles: isReceiptUpload ? 5 : 1,
        maxSide: isReceiptUpload ? 1600 : 960,
        quality: isReceiptUpload ? 0.86 : 0.78,
        enhanceReceipt: false,
      });
      const res = await onUploadScanFiles(targetType, compact, ebonStore, 0, true);
      const countNote = typeof res.itemCount === 'number' && res.itemCount > 0 ? ` · ${res.itemCount} Positionen` : '';
      setOptInVisionFiles(null);
      setFeedback(
        `Server-KI abgeschlossen${res.detectedStore ? ` (${res.detectedStore})` : ''}${countNote} — liegt in der Inbox.`
      );
      return true;
    };

    try {
      if (desktopPhotoMode === 'flyer') {
        if (!onUploadScanFiles) {
          setFeedback('Prospekt-Fotoerkennung benötigt Server-Modus. Im Tab „Angebote“ findest du Live-Angebote.');
          return;
        }
        serverAttempted = true;
        setFeedback('Komprimiere Prospektfoto für Server-Auswertung …');
        const compact = await prepareClientUploadImages(files, {
          maxFiles: 1,
          maxSide: 1024,
          quality: 0.8,
          enhanceReceipt: false,
        });
        const res = await onUploadScanFiles('flyer', compact, ebonStore, 0, true);
        setFeedback(
          `Prospekt kompakt ausgelesen${res.detectedStore ? ` (${res.detectedStore})` : ''} — Angebote liegen in der Inbox.`
        );
        return;
      }

      if (desktopPhotoMode === 'product') {
        setFeedback('Prüfe Barcode & Etikett direkt im Browser …');
        const out = await recognizeProductFromPhoto(files[0], {
          inventory,
          offers,
          onLookupBarcode: effectiveBarcodeLookup,
          onStatus: (msg) => setFeedback(msg),
        });
        const cand = out.candidate;
        if (cand.confidence === 'low' && onUploadScanFiles) {
          try {
            const handled = await tryDesktopServerFallback(
              'product',
              files.slice(0, 1),
              'Etikett/Barcode nicht eindeutig — sende kompaktes Foto an Server-KI …'
            );
            if (handled) return;
          } catch (serverErr) {
            setOptInVisionFiles(files.slice(0, 1));
            setFeedback(
              serverErr instanceof Error
                ? `${serverErr.message} — du kannst „Mit Server-KI nachlesen“ erneut versuchen.`
                : 'Server-KI wegen Speicherschutz abgelehnt.'
            );
            return;
          }
        }
        const shelfProfile = suggestShelfLifeProfile(cand.name, cand.category, 'auto');
        const entry = buildStagedProductScanEntry(
          [
            {
              name: cand.confidence === 'low' && cand.name.startsWith('Produkt') ? 'Artikel (bitte ergänzen)' : cand.name,
              quantity: 1,
              amount: '1 Stk.',
              category: cand.category,
              shelfLifeDays: shelfProfile.shelfLifeDays,
              priceEur: cand.offerPrice ?? 0,
              barcode: cand.ean,
            },
          ],
          `Vorrat · ${cand.ean ? `EAN ${cand.ean}` : files[0].name}`,
          todayIso,
          out.previewUrl
        );
        await stageStructuredDesktop(entry, 'Vorrat (Browser-Scan)');
        if (!serverAttempted) {
          setFeedback(`Vorratseintrag „${entry.items[0]?.name}“ in die Inbox gelegt.`);
        }
        return;
      }

      if (desktopPhotoMode === 'receipt_llm') {
        if (!onUploadScanFiles) {
          setFeedback('Direkter KI-Scan benötigt den Server-Modus. Wechsle auf „Kassenbon (Auto)“.');
          return;
        }
        try {
          await tryDesktopServerFallback(
            'receipt',
            files.slice(0, 5),
            'Sende Kassenbon direkt an lokale Server-KI (Vision-LLM) …'
          );
        } catch (serverErr) {
          setOptInVisionFiles(files.slice(0, 5));
          setFeedback(
            serverErr instanceof Error
              ? serverErr.message
              : 'Server-KI konnte das Bild nicht auswerten. Du kannst unten erneut versuchen.'
          );
        }
        return;
      }

      setFeedback('Lese Kassenbon-Foto direkt im Browser aus (0 % Server-Last) …');
      const ocrOut = await recognizeReceiptSmart(files.slice(0, 3), {
        hintStore: ebonStore,
        onProgress: (p) => setFeedback(`${p.message} (${p.progressPct} %)`),
      });
      if (ocrOut.parsed.isPaymentSlipOnly) {
        setFeedback('Das Foto zeigt nur einen reinen EC-/Kartenbeleg ohne Artikelzeilen.');
        return;
      }
      const draftEntry = buildStagedEntryFromParsedReceipt(
        ocrOut.parsed,
        todayIso,
        ocrOut.previewDataUrl
      );
      const hasReadable =
        draftEntry.items.length > 0 ||
        draftEntry.cookingTotalEur + draftEntry.snacksTotalEur + draftEntry.otherFoodTotalEur > 0;
      const sumDiff =
        ocrOut.parsed.printedTotalEur !== null && ocrOut.parsed.printedTotalEur > 0
          ? Math.abs(ocrOut.parsed.parsedItemsTotalEur - ocrOut.parsed.printedTotalEur)
          : 0;
      const hasTotalMismatch = sumDiff > 0.05;
      const hasGarbledItem = ocrOut.parsed.items.some((it) => isLikelyGarbledOcrName(it.name));
      const isCompleteBrowserParse = isReceiptParseComplete(ocrOut.parsed, ocrOut.rawText);
      const needsServerFallback =
        !hasReadable ||
        !isCompleteBrowserParse ||
        hasTotalMismatch ||
        hasGarbledItem ||
        ocrOut.parsed.confidence === 'low';

      if (needsServerFallback && onUploadScanFiles) {
        try {
          const reasonMsg = !hasReadable
            ? 'Auf dem Kassenbon war lokal kaum Text lesbar'
            : hasTotalMismatch
              ? `Summe stimmt lokal nicht überein (${ocrOut.parsed.parsedItemsTotalEur
                  .toFixed(2)
                  .replace('.', ',')} € ≠ ${ocrOut.parsed.printedTotalEur!.toFixed(2).replace('.', ',')} €)`
              : 'Browser-OCR war unsicher oder unvollständig';
          const handled = await tryDesktopServerFallback(
            'receipt',
            files.slice(0, 5),
            `${reasonMsg} — prüfe Kassenbon per Server-OCR & Vision-LLM …`
          );
          if (handled) return;
        } catch (serverErr) {
          setOptInVisionFiles(files.slice(0, 5));
          if (hasReadable) {
            await stageStructuredDesktop(draftEntry, 'Kassenbon (Browser-OCR, prüfen)');
          }
          setFeedback(
            serverErr instanceof Error
              ? `${serverErr.message}${hasReadable ? ' Vorläufiges Browser-Ergebnis liegt zum Prüfen in der Inbox.' : ''}`
              : 'Server-KI konnte das Bild nicht auswerten. Du kannst unten erneut „Mit Server-KI nachlesen“ klicken.'
          );
          return;
        }
      }

      if (hasReadable) {
        const staged = await stageStructuredDesktop(draftEntry, 'Kassenbon (Browser-OCR)');
        if (ocrOut.parsed.confidence === 'low' || hasTotalMismatch || hasGarbledItem) {
          setOptInVisionFiles(onUploadScanFiles ? files.slice(0, 5) : null);
          const expectedNote = hasTotalMismatch
            ? ` (erkannte Positionen ${ocrOut.parsed.parsedItemsTotalEur.toFixed(2).replace('.', ',')} € ≠ Bon-Summe ${ocrOut.parsed.printedTotalEur!.toFixed(2).replace('.', ',')} €)`
            : '';
          setFeedback(
            `Kassenbon (${staged.sourceLabel}): ${staged.items.length} Artikel lokal ausgelesen — unsichere Erkennung${expectedNote}. Bitte Positionen prüfen, Foto drehen oder PDF-eBon nutzen.`
          );
        } else {
          setFeedback(
            `Kassenbon (${staged.sourceLabel}): ${staged.items.length} Artikel lokal ausgelesen — unten in der Inbox prüfen.`
          );
        }
      } else {
        setOptInVisionFiles(null);
        setFeedback(
          'Auf dem Kassenbon war per Browser-OCR kaum Text lesbar. Lade bitte den PDF-eBon hoch oder prüfe die Foto-Ausrichtung.'
        );
      }
    } catch (err) {
      if (onUploadScanFiles && !serverAttempted && desktopPhotoMode !== 'flyer') {
        const fallbackType: ScanUploadType = desktopPhotoMode === 'receipt_llm' ? 'receipt' : desktopPhotoMode;
        try {
          const handled = await tryDesktopServerFallback(
            fallbackType,
            files.slice(0, fallbackType === 'receipt' ? 5 : 1),
            'Browser-OCR fehlgeschlagen — sende kompaktes Foto an Server-KI …'
          );
          if (handled) return;
        } catch (serverErr) {
          setOptInVisionFiles(files.slice(0, fallbackType === 'receipt' ? 5 : 1));
          setFeedback(
            serverErr instanceof Error ? serverErr.message : 'Foto konnte nicht ausgewertet werden.'
          );
          return;
        }
      }
      setFeedback(err instanceof Error ? err.message : 'Foto konnte nicht ausgewertet werden.');
    } finally {
      setEbonImporting(false);
    }
  }

  async function handleDroppedOrPickedFiles(list: FileList | File[] | null) {
    if (!list) return;
    const all = Array.from(list);
    if (all.length === 0) return;
    const pdfs = all.filter((f) => isPdfFile(f));
    const texts = all.filter((f) => /\.(txt|csv)$/i.test(f.name) || f.type.startsWith('text/'));
    const images = all.filter((f) => !isPdfFile(f) && !texts.includes(f));

    if (pdfs.length > 0) {
      await handleEbonFileUpload(pdfs[0]);
      return;
    }
    if (texts.length > 0) {
      await handleEbonFileUpload(texts[0]);
      return;
    }
    if (images.length > 0) {
      await handleDesktopPhotoFiles(images);
    }
  }

  async function handleEbonFileUpload(file: File) {
    if (ebonImporting) return;
    if (!isPdfFile(file)) {
      const content = await file.text();
      setEbonText(content);
      setShowEbonImport(true);
      setFeedback(`Textdatei „${file.name}“ geladen — kurz prüfen und auf „Auslesen & prüfen“ klicken.`);
      return;
    }

    setEbonImporting(true);
    setFeedback(`Lese PDF-eBon „${file.name}“ …`);
    try {
      if (onUploadReceiptPdf) {
        try {
          await onUploadReceiptPdf(file, ebonStore);
          setFeedback(`PDF-eBon „${file.name}“ wurde ausgelesen und in die Inbox gelegt.`);
          setShowEbonImport(false);
          return;
        } catch {
          // Fall back to client-side PDF text + rendered-page OCR extraction (e.g., scanned image-only PDFs)
        }
      }

      const pdfOut = await importPdfReceiptFile(file, {
        hintStore: ebonStore,
        onProgress: (p) => setFeedback(`${p.message} (${p.progressPct} %)`),
      });
      const hasResult =
        pdfOut.parsed.items.length > 0 ||
        (pdfOut.parsed.printedTotalEur !== null && pdfOut.parsed.printedTotalEur > 0);

      if (pdfOut.parsed.isPaymentSlipOnly) {
        setFeedback('Die PDF enthält nur einen reinen EC-/Kartenbeleg ohne Artikelzeilen.');
        return;
      }

      if (hasResult) {
        if (onUploadReceiptText && pdfOut.rawText.trim().length >= 4 && !pdfOut.usedImageFallback) {
          await onUploadReceiptText(pdfOut.rawText, ebonStore);
          setFeedback(`PDF-eBon „${file.name}“ (${pdfOut.pageCount} S.) ausgelesen und in die Inbox gelegt.`);
        } else {
          const staged = buildStagedEntryFromParsedReceipt(
            pdfOut.parsed,
            todayIso,
            pdfOut.previewDataUrl
          );
          await stageStructuredDesktop(staged, 'PDF-eBon');
          setFeedback(
            `PDF-eBon (${staged.sourceLabel}, ${pdfOut.pageCount} S.): ${staged.items.length} Artikel (${formatEur(
              staged.cookingTotalEur + staged.snacksTotalEur + staged.otherFoodTotalEur
            )}) erkannt.`
          );
        }
        setEbonText('');
        setShowEbonImport(false);
      } else {
        setEbonText(pdfOut.rawText || '');
        setShowEbonImport(true);
        setFeedback(
          pdfOut.rawText.trim()
            ? 'PDF-Text geladen — keine eindeutigen Artikelzeilen erkannt. Bitte Text kurz prüfen.'
            : 'In dieser PDF wurden keine lesbaren Artikelzeilen gefunden.'
        );
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'PDF-eBon konnte nicht gelesen werden.');
    } finally {
      setEbonImporting(false);
    }
  }

  function startEditing(entry: StagedScanEntry) {
    const cleanedStore =
      entry.scanType === 'receipt'
        ? sanitizeReceiptStoreLabel(entry.sourceLabel, '', entry.items)
        : entry.sourceLabel;
    setEditingId(entry.id);
    setDraft({
      ...entry,
      sourceLabel: cleanedStore === 'Unbekannter Markt' && !isReceiptNoiseLabel(entry.sourceLabel)
        ? entry.sourceLabel
        : cleanedStore,
      excludedNote: entry.scanType === 'receipt' ? sanitizeReceiptExcludedNote(entry.excludedNote) : entry.excludedNote,
      items: entry.items.map((it) => ({ ...it })),
      offers: entry.offers.map((o) => ({ ...o })),
    });
  }

  function cancelEditing() {
    setEditingId(null);
    setDraft(null);
  }

  function saveDraft(andCommit = false) {
    if (!draft) return;
    const cleaned: StagedScanEntry = {
      ...draft,
      sourceLabel: draft.sourceLabel.trim() || 'Unbekannter Markt',
      items: draft.items.filter((it) => it.name.trim().length > 0),
    };
    onUpdateEntry?.(cleaned);
    setEditingId(null);
    setDraft(null);
    if (andCommit) {
      onCommitScan(cleaned);
      setFeedback(`„${cleaned.sourceLabel}“ wurde korrigiert und übernommen.`);
    } else {
      setFeedback(`Änderungen an „${cleaned.sourceLabel}“ gespeichert.`);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
            Inbox
          </h1>
          <p className="mt-1 text-sm text-[#CFC1CB]">
            Handy-Scans von Bons, Vorräten oder Prospekten kurz prüfen und übernehmen.
          </p>
        </div>
        {onChangeDisplay && (
          <DisplayOptionsMenu section="inbox" display={display} onChangeDisplay={onChangeDisplay} />
        )}
      </div>

      {/* Unified Desktop Scanner & Import Hub */}
      <section
        aria-label="Scanner & Import-Hub"
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          void handleDroppedOrPickedFiles(e.dataTransfer.files);
        }}
        className={`rounded-xl border p-4 sm:p-5 space-y-4 transition-colors ${
          dragActive
            ? 'bg-[#261724] border-[#C94B82] border-dashed'
            : 'bg-[#1D1620] border-[#F5EFF3]/10'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#6EC494]/15 border border-[#6EC494]/35 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4 text-[#6EC494]" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <h2 className="text-sm font-semibold text-[#F5EFF3]">
                eBon (PDF / Text), Bon-Foto oder Serien-Barcode erfassen
              </h2>
              <p className="text-xs text-[#A896A3] max-w-2xl">
                PDF-eBon (REWE, Edeka, Lidl Plus, Penny, Kaufland) oder Bon-Foto hier ablegen — Texterkennung läuft direkt im Browser, ohne Server-Absturz.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onSwitchToMobile && (
              <button
                type="button"
                onClick={onSwitchToMobile}
                className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5"
              >
                <Smartphone className="w-3.5 h-3.5 text-[#DE6B9C]" />
                Handy-Scanner
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCopyMobileLink()}
              className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-[#6EC494]" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedLink ? 'Kopiert' : 'Handy-Link'}
            </button>
          </div>
        </div>

        {/* Action Strip */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="h-9 px-3.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>{ebonImporting ? 'Verarbeite …' : 'PDF-eBon / Bon-Foto wählen'}</span>
            <input
              type="file"
              accept=".pdf,application/pdf,.txt,.csv,text/plain,image/*"
              multiple
              disabled={ebonImporting}
              className="sr-only"
              onChange={(ev) => {
                const fl = ev.target.files;
                void handleDroppedOrPickedFiles(fl);
                ev.currentTarget.value = '';
              }}
            />
          </label>

          {onAddFromBarcode && (
            <button
              type="button"
              onClick={() => setBarcodeModalOpen(true)}
              className="h-9 px-3.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] border border-[#C94B82]/50 text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5"
            >
              <ScanBarcode className="w-3.5 h-3.5" />
              <span>Barcode / Serien-Scan</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setShowEbonImport((v) => !v);
              setShowQuickPantry(false);
            }}
            className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${
              showEbonImport
                ? 'bg-[#6D214F]/50 border-[#C94B82] text-[#F5EFF3]'
                : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
            }`}
          >
            <FileText className="w-3.5 h-3.5 text-[#6EC494]" />
            <span>eBon-Text</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowQuickPantry((v) => !v);
              setShowEbonImport(false);
            }}
            className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${
              showQuickPantry
                ? 'bg-[#6D214F]/50 border-[#C94B82] text-[#F5EFF3]'
                : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
            }`}
          >
            <Package className="w-3.5 h-3.5 text-[#DE6B9C]" />
            <span>Schnellliste Vorrat</span>
          </button>

          <div className="ml-auto flex items-center gap-1.5 text-xs text-[#A896A3]">
            <ImagePlus className="w-3.5 h-3.5 text-[#DE6B9C]" />
            <span className="hidden sm:inline">Foto-Modus:</span>
            <select
              aria-label="Foto-Erkennungsmodus"
              value={desktopPhotoMode}
              onChange={(e) => setDesktopPhotoMode(e.target.value as 'receipt' | 'receipt_llm' | 'product' | 'flyer')}
              className="h-8 rounded-md bg-[#140F17] border border-[#F5EFF3]/15 px-2 text-xs text-[#F5EFF3]"
            >
              <option value="receipt">Kassenbon (Auto + KI-Fallback)</option>
              {onUploadScanFiles && <option value="receipt_llm">Kassenbon (direkt Server-KI)</option>}
              <option value="product">Artikel / Packung</option>
              <option value="flyer">Prospekt (kompakt)</option>
            </select>
          </div>
        </div>

        {optInVisionFiles && onUploadScanFiles && (
          <div className="rounded-lg bg-[#241B28] border border-[#E4B45C]/35 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#CFC1CB]">
              Optional: Foto auf max. 1280 px verkleinern und vom lokalen Server-Vision-Modell (LLM) nachlesen lassen.
            </span>
            <button
              type="button"
              disabled={ebonImporting}
              onClick={async () => {
                setEbonImporting(true);
                setFeedback('Verkleinere Foto & sende an Server-KI …');
                try {
                  const targetType: ScanUploadType =
                    desktopPhotoMode === 'receipt_llm' ? 'receipt' : desktopPhotoMode;
                  const compact = await prepareClientUploadImages(optInVisionFiles, {
                    maxFiles: targetType === 'receipt' ? 3 : 1,
                    maxSide: targetType === 'receipt' ? 1280 : 960,
                    quality: 0.85,
                    enhanceReceipt: false,
                  });
                  const res = await onUploadScanFiles(targetType, compact, ebonStore, 0, true);
                  setOptInVisionFiles(null);
                  setFeedback(
                    `Server-KI abgeschlossen${res.detectedStore ? ` (${res.detectedStore})` : ''}${
                      typeof res.itemCount === 'number' && res.itemCount > 0 ? ` · ${res.itemCount} Positionen` : ''
                    } — liegt in der Inbox.`
                  );
                } catch (err) {
                  setFeedback(err instanceof Error ? err.message : 'Server-KI wegen Speicherschutz abgelehnt.');
                } finally {
                  setEbonImporting(false);
                }
              }}
              className="h-8 px-3 rounded-md bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3]"
            >
              Mit Server-KI nachlesen
            </button>
          </div>
        )}

        {showQuickPantry && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const raw = quickPantryText.trim();
              if (!raw || ebonImporting) return;
              const items = parsePantryQuickListText(raw, inventory, offers);
              if (items.length === 0) {
                setFeedback('Bitte mindestens einen Artikel eingeben (z. B. „2x Vollmilch 1L, 500g Spaghetti“).');
                return;
              }
              setEbonImporting(true);
              try {
                const entry = buildStagedProductScanEntry(
                  items,
                  ebonStore ? `Vorrat · ${ebonStore}` : 'Vorrat · Schnellerfassung',
                  todayIso
                );
                await stageStructuredDesktop(entry, 'Vorrat-Schnellliste');
                setQuickPantryText('');
                setShowQuickPantry(false);
                setFeedback(`${items.length} Artikel in die Inbox übernommen.`);
              } catch (err) {
                setFeedback(err instanceof Error ? err.message : 'Schnellerfassung fehlgeschlagen.');
              } finally {
                setEbonImporting(false);
              }
            }}
            className="space-y-2.5 pt-1"
          >
            <textarea
              rows={3}
              value={quickPantryText}
              onChange={(e) => setQuickPantryText(e.target.value)}
              placeholder={'2x Vollmilch 1L, 500g Spaghetti, 1x Tomatenmark\noder einen Artikel pro Zeile'}
              className="w-full rounded-lg bg-[#140F17] border border-[#F5EFF3]/15 p-3 text-xs text-[#F5EFF3] placeholder:text-[#7F6E7B]"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={ebonImporting || quickPantryText.trim().length < 2}
                className="h-9 px-4 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-45 text-xs font-semibold text-[#F5EFF3]"
              >
                Artikel in Inbox legen
              </button>
            </div>
          </form>
        )}

        {showEbonImport && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const raw = ebonText.trim();
              if (!raw || ebonImporting) return;
              setEbonImporting(true);
              try {
                if (onUploadReceiptText) {
                  await onUploadReceiptText(raw, ebonStore);
                  setFeedback('Digitaler eBon ausgelesen und in die Inbox gelegt.');
                } else {
                  const parsed = parseGermanReceiptText(raw, {
                    hintStore: ebonStore,
                    engine: 'deterministic_text',
                  });
                  const staged = buildStagedEntryFromParsedReceipt(parsed, todayIso);
                  onStageScan?.(staged, 'Digitaler eBon');
                  setFeedback(
                    `eBon (${staged.sourceLabel}): ${staged.items.length} Artikel (${formatEur(
                      staged.cookingTotalEur + staged.snacksTotalEur + staged.otherFoodTotalEur
                    )}) erkannt.`
                  );
                }
                setEbonText('');
                setShowEbonImport(false);
              } catch (err) {
                setFeedback(err instanceof Error ? err.message : 'eBon konnte nicht ausgelesen werden.');
              } finally {
                setEbonImporting(false);
              }
            }}
            className="space-y-3 pt-1"
          >
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Markt optional vorgeben"
                value={ebonStore}
                onChange={(e) => setEbonStore(e.target.value)}
                className="h-9 rounded-lg bg-[#140F17] border border-[#F5EFF3]/15 px-2.5 text-xs text-[#F5EFF3]"
              >
                <option value="">Markt automatisch erkennen</option>
                {DEFAULT_STORES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              <label className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-[#DE6B9C]" />
                <span>PDF oder .txt wählen</span>
                <input
                  type="file"
                  accept=".pdf,application/pdf,.txt,.csv,text/plain"
                  disabled={ebonImporting}
                  className="sr-only"
                  onChange={async (ev) => {
                    const file = ev.target.files?.[0];
                    ev.currentTarget.value = '';
                    if (!file) return;
                    await handleEbonFileUpload(file);
                  }}
                />
              </label>
            </div>
            <textarea
              rows={5}
              value={ebonText}
              onChange={(e) => setEbonText(e.target.value)}
              placeholder={'EDEKA Markt\nG&G TOM.PASS. 500G   0,89 A\nHAFERDR. BARISTA     1,49 A\n2 x 1,49             2,98\nSUMME                3,87'}
              className="w-full rounded-lg bg-[#140F17] border border-[#F5EFF3]/15 p-3 text-xs font-mono text-[#F5EFF3] placeholder:text-[#7F6E7B]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="submit"
                disabled={ebonImporting || ebonText.trim().length < 4}
                className="h-9 px-4 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-45 text-xs font-semibold text-[#F5EFF3]"
              >
                {ebonImporting ? 'Lese aus …' : 'Auslesen & prüfen'}
              </button>
            </div>
          </form>
        )}
      </section>

      {feedback && (
        <p className="text-xs text-[#6EC494]" role="status">
          {feedback}
        </p>
      )}

      {barcodeModalOpen && onAddFromBarcode && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            open={barcodeModalOpen}
            mode="add"
            serverMode={serverMode}
            allowExternalLookup={allowExternalBarcodeLookup}
            allowCamera={true}
            selectedStores={selectedStores}
            inventoryItems={inventory}
            onClose={() => setBarcodeModalOpen(false)}
            onLookupBarcode={effectiveBarcodeLookup}
            onConfirm={async (payload) => {
              await onAddFromBarcode(payload);
              setFeedback(`${payload.name} (EAN ${payload.ean}) über Barcode gespeichert.`);
            }}
          />
        </Suspense>
      )}

      {/* Staged Inbox */}
      <section className="space-y-3" aria-label="Offene Einträge in der Scan-Inbox">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#F5EFF3]">
            Offen zur Prüfung ({entries.length})
          </h2>
          {entries.length > 1 && (
            <SortControl
              id="inbox-entry-sort"
              label="Scans sortieren"
              options={ENTRY_SORT_OPTIONS}
              value={entrySort}
              direction={entrySortDir}
              onChangeValue={(next) => {
                setEntrySort(next);
                setEntrySortDir(next === 'sourceLabel' || next === 'scanType' ? 'asc' : 'desc');
              }}
              onToggleDirection={() => setEntrySortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
            />
          )}
        </div>

        {sortedEntries.length === 0 ? (
          <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-8 text-center text-sm text-[#CFC1CB] space-y-1">
            <p className="font-medium text-[#F5EFF3]">Die Inbox ist leer — alles ist bereits gebucht.</p>
            <p className="text-xs text-[#A896A3]">
              Neue Fotos von Kassenbons, Vorräten oder Prospekten vom Handy erscheinen hier zuerst zur kurzen Kontrolle, bevor sie deinen Vorrat oder das Budget verändern.
            </p>
          </div>
        ) : (
          sortedEntries.map((entry) => {
            const isEditing = editingId === entry.id && draft !== null;
            const activeEntry = isEditing && draft ? draft : entry;
            const displayLabel =
              activeEntry.scanType === 'receipt'
                ? sanitizeReceiptStoreLabel(activeEntry.sourceLabel, '', activeEntry.items)
                : activeEntry.sourceLabel;
            const cleanedExcludedNote =
              activeEntry.scanType === 'receipt'
                ? sanitizeReceiptExcludedNote(activeEntry.excludedNote)
                : activeEntry.excludedNote;
            const isEmptyReceipt =
              activeEntry.scanType === 'receipt' &&
              activeEntry.items.length === 0 &&
              entryTotal(activeEntry) <= 0;
            const hasNoisyStore =
              activeEntry.scanType === 'receipt' &&
              (isReceiptNoiseLabel(activeEntry.sourceLabel) || displayLabel === 'Unbekannter Markt');

            const factor = lineSortDir === 'asc' ? 1 : -1;
            const flyerSortKey = lineSort === 'price' || lineSort === 'category' ? lineSort : 'name';
            const sortedOffers =
              activeEntry.scanType === 'flyer'
                ? [...activeEntry.offers].sort((a, b) => {
                    let cmp = 0;
                    if (flyerSortKey === 'price') cmp = a.price - b.price;
                    else if (flyerSortKey === 'category') cmp = a.offerCategory.localeCompare(b.offerCategory, 'de');
                    else cmp = a.product.localeCompare(b.product, 'de');
                    return cmp * factor;
                  })
                : [];
            const sortedItems =
              activeEntry.scanType !== 'flyer'
                ? [...activeEntry.items].sort((a, b) => {
                    let cmp = 0;
                    if (lineSort === 'price') cmp = a.priceEur - b.priceEur;
                    else if (lineSort === 'category') cmp = a.category.localeCompare(b.category, 'de');
                    else if (lineSort === 'quantity') cmp = a.quantity - b.quantity;
                    else if (lineSort === 'shelfLife') cmp = a.shelfLifeDays - b.shelfLifeDays;
                    else cmp = a.name.localeCompare(b.name, 'de');
                    return cmp * factor;
                  })
                : [];

            return (
              <article
                key={entry.id}
                className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/12 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-base font-semibold text-[#F5EFF3]">
                      {isEditing ? activeEntry.sourceLabel : displayLabel}
                    </h3>
                    <p className="text-xs text-[#A896A3] mt-0.5 tabular-nums">
                      {activeEntry.scanType === 'receipt'
                        ? 'Kassenbon'
                        : activeEntry.scanType === 'product'
                          ? 'Produktfoto'
                          : 'Prospekt'}
                      {' · '}
                      {activeEntry.createdAt}
                      {' · '}
                      {entryCount(activeEntry)} Positionen
                      {activeEntry.scanType === 'receipt' && (
                        <>
                          {' · '}
                          <span className="text-[#F5EFF3] font-medium">
                            Gesamt {formatEur(entryTotal(activeEntry))}
                          </span>
                          {' ('}Kochen {formatEur(activeEntry.cookingTotalEur)} · Snacks{' '}
                          {formatEur(activeEntry.snacksTotalEur)}
                          {activeEntry.otherFoodTotalEur > 0 &&
                            ` · Sonstiges ${formatEur(activeEntry.otherFoodTotalEur)}`}
                          {')'}
                        </>
                      )}
                    </p>
                    {cleanedExcludedNote && (
                      <p className="text-xs text-[#E4B45C] mt-1">{cleanedExcludedNote}</p>
                    )}
                    {isEmptyReceipt && (
                      <p className="mt-2 text-xs text-[#F5B5B5] bg-[#E66A6A]/10 border border-[#E66A6A]/30 rounded-lg px-3 py-2 inline-flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#E66A6A]" />
                        <span>
                          Keine Artikel oder Beträge erkannt (oft bei reinem EC-/Kunden-Beleg oder stark verblasstem Blaupapier).
                          Du kannst den Beleg verwerfen oder über „Bearbeiten“ manuell nachtragen.
                        </span>
                      </p>
                    )}
                    {!isEmptyReceipt && hasNoisyStore && !isEditing && (
                      <p className="mt-2 text-xs text-[#E4B45C] bg-[#E4B45C]/10 border border-[#E4B45C]/25 rounded-lg px-3 py-1.5 inline-flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        Marktname war auf dem Bon unklar — über „Bearbeiten“ kurz den Supermarkt wählen.
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isEditing && entryCount(activeEntry) > 1 && (
                      <SortControl
                        id={`inbox-lines-${entry.id}`}
                        label={`Positionen in ${displayLabel} sortieren`}
                        options={activeEntry.scanType === 'flyer' ? FLYER_SORT_OPTIONS : LINE_SORT_OPTIONS}
                        value={activeEntry.scanType === 'flyer' ? flyerSortKey : lineSort}
                        direction={lineSortDir}
                        onChangeValue={(next) => setLineSort(next)}
                        onToggleDirection={() => setLineSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                      />
                    )}
                    {!isEditing ? (
                      <>
                        {activeEntry.scanType !== 'flyer' && (
                          <button
                            type="button"
                            onClick={() => startEditing(entry)}
                            className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3]"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Bearbeiten
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isEmptyReceipt}
                          onClick={() => {
                            const toCommit =
                              activeEntry.scanType === 'receipt'
                                ? {
                                    ...activeEntry,
                                    sourceLabel: displayLabel,
                                    excludedNote: cleanedExcludedNote,
                                  }
                                : activeEntry;
                            onCommitScan(toCommit);
                            setFeedback(`„${toCommit.sourceLabel}“ wurde erfolgreich übernommen.`);
                          }}
                          className="h-9 px-4 inline-flex items-center gap-1.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold text-[#F5EFF3]"
                        >
                          <Check className="w-3.5 h-3.5" />
                          In {activeEntry.scanType === 'flyer' ? 'Angebote' : 'Vorrat & Budget'} übernehmen
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => saveDraft(false)}
                          className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3]"
                        >
                          <Check className="w-3.5 h-3.5 text-[#6EC494]" />
                          Speichern
                        </button>
                        <button
                          type="button"
                          onClick={() => saveDraft(true)}
                          className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3]"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Speichern &amp; Übernehmen
                        </button>
                        <button
                          type="button"
                          onClick={cancelEditing}
                          className="h-9 px-2.5 inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#CFC1CB]"
                        >
                          <X className="w-3.5 h-3.5" />
                          Abbrechen
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (isEditing) cancelEditing();
                        onDiscardScan(entry.id);
                      }}
                      aria-label={`${displayLabel} verwerfen`}
                      className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#E66A6A]/50 text-xs text-[#CFC1CB] hover:text-[#E66A6A]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Verwerfen
                    </button>
                  </div>
                </div>

                {isEditing && draft && (
                  <div className="rounded-xl bg-[#140F17] border border-[#C94B82]/35 p-4 space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <label className="block space-y-1 text-xs">
                        <span className="text-[#CFC1CB]">Markt / Quelle</span>
                        <input
                          type="text"
                          value={draft.sourceLabel}
                          onChange={(e) => setDraft({ ...draft, sourceLabel: e.target.value })}
                          placeholder="z. B. Edeka, Rewe, Penny"
                          className="w-full h-9 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/15 px-3 text-sm text-[#F5EFF3]"
                        />
                      </label>
                      {draft.scanType === 'receipt' && (
                        <div className="space-y-1 text-xs">
                          <span className="text-[#CFC1CB]">Schnellwahl Markt</span>
                          <div className="flex flex-wrap gap-1.5">
                            {DEFAULT_STORES.slice(0, 7).map((st) => (
                              <button
                                key={st}
                                type="button"
                                onClick={() => setDraft({ ...draft, sourceLabel: st })}
                                className={`h-7 px-2.5 rounded-md border text-[11px] transition-colors ${
                                  draft.sourceLabel.toLowerCase() === st.toLowerCase()
                                    ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                    : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB] hover:border-[#C94B82]/50'
                                }`}
                              >
                                {st}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {draft.scanType === 'receipt' && (
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                        <label className="block space-y-1 text-xs">
                          <span className="text-[#CFC1CB]">Kochen (€)</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={draft.cookingTotalEur}
                            onChange={(e) =>
                              setDraft({ ...draft, cookingTotalEur: Math.max(0, Number(e.target.value) || 0) })
                            }
                            className="w-full h-9 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/15 px-2.5 text-sm text-[#F5EFF3] tabular-nums"
                          />
                        </label>
                        <label className="block space-y-1 text-xs">
                          <span className="text-[#CFC1CB]">Snacks &amp; Getränke (€)</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={draft.snacksTotalEur}
                            onChange={(e) =>
                              setDraft({ ...draft, snacksTotalEur: Math.max(0, Number(e.target.value) || 0) })
                            }
                            className="w-full h-9 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/15 px-2.5 text-sm text-[#F5EFF3] tabular-nums"
                          />
                        </label>
                        <label className="block space-y-1 text-xs">
                          <span className="text-[#CFC1CB]">Sonstiges (€)</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={draft.otherFoodTotalEur}
                            onChange={(e) =>
                              setDraft({ ...draft, otherFoodTotalEur: Math.max(0, Number(e.target.value) || 0) })
                            }
                            className="w-full h-9 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/15 px-2.5 text-sm text-[#F5EFF3] tabular-nums"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => setDraft({ ...draft, ...recalculateReceiptTotals(draft.items) })}
                          className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3]"
                        >
                          Aus Artikeln summieren
                        </button>
                      </div>
                    )}

                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[#CFC1CB]">
                          Artikelpositionen ({draft.items.length})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              items: [
                                ...draft.items,
                                {
                                  name: '',
                                  quantity: 1,
                                  amount: '1 Stk.',
                                  category: 'Trocken & Konserven',
                                  shelfLifeDays: 14,
                                  priceEur: 0,
                                },
                              ],
                            })
                          }
                          className="h-7 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/15 text-[11px] text-[#DE6B9C] inline-flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" />
                          Zeile hinzufügen
                        </button>
                      </div>

                      <div className="divide-y divide-[#F5EFF3]/[0.07] rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 max-h-80 overflow-y-auto">
                        {draft.items.map((it, idx) => (
                          <div
                            key={idx}
                            className="grid grid-cols-12 gap-2 items-center p-2"
                          >
                            <input
                              type="text"
                              value={it.name}
                              aria-label={`Artikelname ${idx + 1}`}
                              placeholder="Produktname"
                              onChange={(e) => {
                                const next = [...draft.items];
                                next[idx] = { ...it, name: e.target.value };
                                setDraft({ ...draft, items: next });
                              }}
                              className="col-span-12 sm:col-span-4 h-8 rounded bg-[#140F17] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                            />
                            <input
                              type="number"
                              step="0.5"
                              min="0.1"
                              value={it.quantity}
                              aria-label={`Menge ${idx + 1}`}
                              onChange={(e) => {
                                const next = [...draft.items];
                                next[idx] = { ...it, quantity: Math.max(0.1, Number(e.target.value) || 1) };
                                setDraft({ ...draft, items: next });
                              }}
                              className="col-span-3 sm:col-span-1 h-8 rounded bg-[#140F17] border border-[#F5EFF3]/12 px-1.5 text-xs text-[#F5EFF3] tabular-nums"
                            />
                            <input
                              type="text"
                              value={it.amount}
                              aria-label={`Packung ${idx + 1}`}
                              placeholder="500 g"
                              onChange={(e) => {
                                const next = [...draft.items];
                                next[idx] = { ...it, amount: e.target.value };
                                setDraft({ ...draft, items: next });
                              }}
                              className="col-span-4 sm:col-span-2 h-8 rounded bg-[#140F17] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                            />
                            <select
                              value={it.category}
                              aria-label={`Kategorie ${idx + 1}`}
                              onChange={(e) => {
                                const next = [...draft.items];
                                next[idx] = { ...it, category: e.target.value as InventoryCategory };
                                setDraft({ ...draft, items: next });
                              }}
                              className="col-span-12 sm:col-span-3 h-8 rounded bg-[#140F17] border border-[#F5EFF3]/12 px-1.5 text-xs text-[#CFC1CB]"
                            >
                              {INVENTORY_CATEGORIES.map((cat) => (
                                <option key={cat} value={cat}>
                                  {cat}
                                </option>
                              ))}
                            </select>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={it.priceEur}
                              aria-label={`Preis Euro ${idx + 1}`}
                              onChange={(e) => {
                                const next = [...draft.items];
                                next[idx] = { ...it, priceEur: Math.max(0, Number(e.target.value) || 0) };
                                setDraft({ ...draft, items: next });
                              }}
                              className="col-span-4 sm:col-span-1 h-8 rounded bg-[#140F17] border border-[#F5EFF3]/12 px-1.5 text-xs text-[#F5EFF3] tabular-nums"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const next = draft.items.filter((_, j) => j !== idx);
                                setDraft({ ...draft, items: next });
                              }}
                              aria-label={`Zeile ${idx + 1} löschen`}
                              className="col-span-1 h-8 rounded text-[#A896A3] hover:text-[#E66A6A] inline-flex items-center justify-center"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {entry.previewDataUrl && (
                  <img
                    src={entry.previewDataUrl}
                    alt={`Vorschau ${displayLabel}`}
                    referrerPolicy="no-referrer"
                    className="max-h-40 rounded-lg border border-[#F5EFF3]/10 object-contain bg-[#140F17] p-1"
                  />
                )}

                {!isEditing &&
                  (activeEntry.scanType === 'flyer' ? (
                    <ul className="divide-y divide-[#F5EFF3]/[0.06] text-sm">
                      {sortedOffers.map((off, idx) => {
                        const pkgLabel = vis.showPackaging
                          ? getPackagingLabel(detectContainerKind(`${off.product} ${off.unit}`, true))
                          : '';
                        return (
                          <li key={idx} className="py-2 flex items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ProductGlyph
                                iconKey={off.iconKey || resolveIngredientIconKey(off.product)}
                                customImageDataUrl={off.imageUrl}
                                label={off.product}
                                amount={off.unit}
                                size="xs"
                                zoomable
                              />
                              <span className="text-[#F5EFF3] truncate">
                                {off.product}{' '}
                                <span className="text-xs text-[#A896A3]">
                                  {off.unit ? `· ${off.unit}` : ''}
                                  {vis.showCategory ? ` · ${off.offerCategory}` : ''}
                                  {pkgLabel ? ` · ${pkgLabel}` : ''}
                                </span>
                              </span>
                            </div>
                            {vis.showPrice && (
                              <span className="tabular-nums font-medium text-[#DE6B9C] shrink-0">
                                {formatEur(off.price)}
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <ul className="divide-y divide-[#F5EFF3]/[0.06] text-sm">
                      {sortedItems.map((it, idx) => {
                        const pkgLabel = vis.showPackaging
                          ? getPackagingLabel(detectContainerKind(`${it.name} ${it.amount}`, true))
                          : '';
                        return (
                          <li key={idx} className="py-2 flex flex-wrap items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ProductGlyph
                                iconKey={resolveIngredientIconKey(it.name)}
                                label={it.name}
                                amount={it.amount}
                                size="xs"
                                zoomable
                              />
                              <div className="min-w-0">
                                <span className="text-[#F5EFF3] font-medium">{it.name}</span>
                                <span className="text-xs text-[#A896A3]">
                                  {' · '}
                                  {it.quantity} × {it.amount}
                                  {vis.showCategory ? ` · ${it.category}` : ''}
                                  {pkgLabel ? ` · ${pkgLabel}` : ''}
                                  {vis.showOpenedFlag && it.isOpened ? (
                                    <span className="text-[#E4B45C]"> · angebrochen erkannt</span>
                                  ) : null}
                                </span>
                              </div>
                            </div>
                            {vis.showPrice && it.priceEur > 0 && (
                              <span className="text-xs tabular-nums text-[#CFC1CB] shrink-0">
                                {formatEur(it.priceEur)}
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  ))}
              </article>
            );
          })
        )}
      </section>
    </div>
  );
});
