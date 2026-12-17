import React, { memo, useMemo, useState } from 'react';
import { AlertTriangle, Check, Copy, FileText, Pencil, Plus, Smartphone, Trash2, Upload, X } from 'lucide-react';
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
import { buildStagedEntryFromParsedReceipt, parseGermanReceiptText } from '../lib/receiptParser';
import { isPdfFile } from '../lib/pdfReceipt';
import { importPdfReceiptFile } from '../lib/receiptOcrClient';
import type {
  DisplayPreferences,
  InventoryCategory,
  SortDirection,
  StagedScanEntry,
  StagedScanItem,
} from '../lib/types';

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
  onCommitScan: (entry: StagedScanEntry) => void;
  onUpdateEntry?: (entry: StagedScanEntry) => void;
  onStageScan?: (entry: StagedScanEntry, taskLabel: string) => void;
  onUploadReceiptText?: (text: string, store?: string) => Promise<void>;
  onUploadReceiptPdf?: (file: File, store?: string) => Promise<void>;
  todayIso?: string;
  onDiscardScan: (id: string) => void;
  onSwitchToMobile?: () => void;
  display?: DisplayPreferences;
  onChangeDisplay?: (next: DisplayPreferences) => void;
}

export const InboxTab: React.FC<InboxTabProps> = memo(({
  entries,
  onCommitScan,
  onUpdateEntry,
  onStageScan,
  onUploadReceiptText,
  onUploadReceiptPdf,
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
  const [ebonText, setEbonText] = useState('');
  const [ebonStore, setEbonStore] = useState('');
  const [ebonImporting, setEbonImporting] = useState(false);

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
          onStageScan?.(staged, 'PDF-eBon');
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

      {/* Phone-Only Capture Guidance */}
      <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-[#6D214F]/35 border border-[#C94B82]/35 flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4 text-[#DE6B9C]" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <h2 className="text-sm font-semibold text-[#F5EFF3]">
              Fotos &amp; Scans direkt am Handy aufnehmen
            </h2>
            <p className="text-xs text-[#A896A3] max-w-2xl">
              Kassenbon, Vorrat, Prospekt oder Barcode direkt hochladen — SparKüche erkennt den Typ automatisch.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onSwitchToMobile && (
            <button
              type="button"
              onClick={onSwitchToMobile}
              className="h-9 px-3.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5"
            >
              <Smartphone className="w-3.5 h-3.5" />
              Handy-Modus öffnen
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopyMobileLink()}
            className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-[#6EC494]" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedLink ? 'Link kopiert' : 'Handy-Link kopieren'}
          </button>
        </div>
      </section>

      {/* Zero-LLM Digital eBon / PDF Import */}
      <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#6EC494]/15 border border-[#6EC494]/35 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4 text-[#6EC494]" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#F5EFF3]">
                Digitalen eBon (PDF / Text) hochladen
              </h2>
              <p className="text-xs text-[#A896A3]">
                Heruntergeladene PDF aus REWE-, Edeka-, Lidl-Plus-, Penny- oder Kaufland-App direkt wählen oder Text einfügen.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="h-8 px-3 rounded-lg bg-[#6D214F] hover:bg-[#82285f] border border-[#C94B82]/50 text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-[#F5EFF3]" />
              <span>{ebonImporting ? 'Lese PDF …' : 'PDF-eBon hochladen'}</span>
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
            <button
              type="button"
              onClick={() => setShowEbonImport((v) => !v)}
              className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3]"
            >
              {showEbonImport ? 'Schließen' : 'Text einfügen'}
            </button>
          </div>
        </div>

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
