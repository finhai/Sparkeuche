import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Plus,
  RotateCw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { DEFAULT_STORES, formatEur } from '../lib/domain';
import {
  computeChecksumSummary,
  formatEngineLabel,
  formatReceiptAgeHint,
  recalculateReceiptTotals,
  sanitizeReceiptDraftItems,
} from '../lib/receiptReviewHelpers';
import {
  applySavedCountableUnit,
  detectUncertainAmount,
  saveUnitPreference,
} from '../lib/unitStandards';
import type { InventoryCategory, StagedScanEntry, StagedScanItem } from '../lib/types';

const CATEGORY_OPTIONS: InventoryCategory[] = [
  'Frisch & Gemüse',
  'Kühlung (Milch/Fleisch/Tofu)',
  'Asia / Spezial',
  'Trocken & Konserven',
  'Snacks & Süßes',
  'Getränke',
  'Tiefkühl',
  'Backwaren & Sonstiges',
  'Haushalt & Drogerie',
  'Küche & Non-Food',
];

export interface ReceiptReviewModalProps {
  entry: StagedScanEntry;
  selectedStores?: string[];
  initialFocusIndex?: number | null;
  onClose: () => void;
  onSaveDraft: (updated: StagedScanEntry) => void;
  onCommit: (updated: StagedScanEntry) => void;
}

export const ReceiptReviewModal: React.FC<ReceiptReviewModalProps> = ({
  entry,
  selectedStores = DEFAULT_STORES,
  initialFocusIndex = null,
  onClose,
  onSaveDraft,
  onCommit,
}) => {
  const [store, setStore] = useState(
    entry.sourceLabel && entry.sourceLabel !== 'Unbekannter Markt' ? entry.sourceLabel : ''
  );
  const [receiptDate, setReceiptDate] = useState(entry.receiptDate || '');
  const [items, setItems] = useState<StagedScanItem[]>(() =>
    entry.items.length > 0
      ? entry.items.map((it) => ({
          ...it,
          amount: applySavedCountableUnit(it.name, it.amount),
        }))
      : []
  );
  const [imgRotate, setImgRotate] = useState(0);
  const [imgZoom, setImgZoom] = useState(1);
  const [activePreviewIdx, setActivePreviewIdx] = useState(0);
  const [previewExpanded, setPreviewExpanded] = useState(false);
  const [previewHidden, setPreviewHidden] = useState(false);
  const [showRawText, setShowRawText] = useState(false);

  const previewUrls = useMemo(() => {
    const list = (entry.previewDataUrls || []).filter((u) => typeof u === 'string' && u.length > 0);
    if (list.length > 0) return list;
    return entry.previewDataUrl ? [entry.previewDataUrl] : [];
  }, [entry.previewDataUrls, entry.previewDataUrl]);

  useEffect(() => {
    setActivePreviewIdx(0);
    setImgRotate(0);
    setImgZoom(1);
  }, [entry.id]);

  const nameInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const isReceipt = entry.scanType === 'receipt';

  useEffect(() => {
    if (initialFocusIndex !== null && initialFocusIndex >= 0 && initialFocusIndex < items.length) {
      const target = nameInputRefs.current[initialFocusIndex];
      if (target) {
        target.scrollIntoView({ block: 'center', behavior: 'smooth' });
        target.focus();
        target.select();
      }
    }
    // Only focus on initial open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.id, initialFocusIndex]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const storeChips = useMemo(() => {
    const merged = Array.from(
      new Set([...selectedStores, 'Penny', 'Aldi Süd', 'Rewe', 'Edeka', 'Lidl', 'Kaufland', 'dm', 'Netto Marken-Discount'])
    );
    return merged.slice(0, 10);
  }, [selectedStores]);

  const totals = useMemo(() => recalculateReceiptTotals(items), [items]);
  const checksum = useMemo(() => computeChecksumSummary(entry, items), [entry, items]);

  const updateItem = (idx: number, patch: Partial<StagedScanItem>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const addItemRow = () => {
    const nextIdx = items.length;
    setItems((prev) => [
      ...prev,
      {
        name: '',
        quantity: 1,
        amount: '1 Stk.',
        category: 'Trocken & Konserven',
        shelfLifeDays: 14,
        priceEur: 0,
      },
    ]);
    requestAnimationFrame(() => {
      nameInputRefs.current[nextIdx]?.focus();
    });
  };

  const removeItemRow = (idx: number) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const buildUpdatedEntry = (): StagedScanEntry => {
    const cleanItems = sanitizeReceiptDraftItems(items);
    const cleanTotals = recalculateReceiptTotals(cleanItems);
    const nextStore = store.trim() || (isReceipt ? 'Unbekannter Markt' : entry.sourceLabel);
    const nextChecksum = computeChecksumSummary(entry, cleanItems);
    return {
      ...entry,
      sourceLabel: nextStore,
      receiptDate: receiptDate.trim() || undefined,
      items: cleanItems,
      cookingTotalEur: isReceipt ? cleanTotals.cookingTotalEur : entry.cookingTotalEur,
      snacksTotalEur: isReceipt ? cleanTotals.snacksTotalEur : entry.snacksTotalEur,
      otherFoodTotalEur: isReceipt ? cleanTotals.otherFoodTotalEur : entry.otherFoodTotalEur,
      checksumStatus: isReceipt ? nextChecksum.status : entry.checksumStatus,
      checksumDiffEur: isReceipt ? nextChecksum.diffEur : entry.checksumDiffEur,
    };
  };

  const hasPreview = previewUrls.length > 0;
  const activePreviewUrl = previewUrls[Math.min(activePreviewIdx, Math.max(0, previewUrls.length - 1))];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Bon prüfen und übernehmen"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div
        className={`flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-white/10 bg-[#1c131b] text-white shadow-2xl sm:rounded-2xl ${
          hasPreview ? 'sm:max-w-5xl' : 'sm:max-w-2xl'
        }`}
      >
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 className="font-serif text-lg font-semibold leading-tight text-white">
              {isReceipt ? 'Bon prüfen & übernehmen' : 'Eintrag prüfen & übernehmen'}
            </h2>
            <p className="mt-0.5 text-xs text-white/60">
              {formatEngineLabel(entry.ocrEngine)}
              {entry.createdAt ? ` · ${entry.createdAt.slice(0, 16)}` : ''}
              {previewUrls.length > 1 ? ` · ${previewUrls.length} Fotos` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-white/10 bg-white/5 p-1.5 text-white/70 transition hover:bg-white/10 hover:text-white"
            aria-label="Schließen"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body: single smooth scroll on mobile, side-by-side independent scroll on desktop */}
        <div
          className={`flex min-h-0 flex-1 flex-col overflow-y-auto ${
            hasPreview ? 'lg:grid lg:grid-cols-[minmax(0,38%)_minmax(0,62%)] lg:overflow-hidden' : ''
          }`}
        >
          {/* Optional Receipt Image Viewer */}
          {hasPreview && (
            <div className="flex shrink-0 flex-col border-b border-white/10 bg-black/40 p-2.5 sm:p-3 lg:min-h-0 lg:border-b-0 lg:border-r">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[11px] font-medium text-white/70 shrink-0">
                    {previewUrls.length > 1
                      ? `Beleg-Foto ${activePreviewIdx + 1}/${previewUrls.length}`
                      : 'Original-Beleg'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPreviewHidden((v) => !v)}
                    className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-white/75 hover:bg-white/10 lg:hidden"
                  >
                    {previewHidden ? 'Anzeigen' : 'Ausblenden'}
                  </button>
                  {!previewHidden && (
                    <button
                      type="button"
                      onClick={() => setPreviewExpanded((v) => !v)}
                      className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-white/75 hover:bg-white/10 lg:hidden"
                    >
                      {previewExpanded ? 'Klein' : 'Groß'}
                    </button>
                  )}
                </div>
                {!previewHidden && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setImgZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))}
                      className="rounded-md border border-white/10 bg-white/5 p-1 text-white/75 hover:bg-white/10"
                      title="Verkleinern"
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setImgZoom((z) => Math.min(2.5, +(z + 0.25).toFixed(2)))}
                      className="rounded-md border border-white/10 bg-white/5 p-1 text-white/75 hover:bg-white/10"
                      title="Vergrößern"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setImgRotate((r) => (r + 90) % 360)}
                      className="flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-white/80 hover:bg-white/10"
                      title="Bild um 90° drehen"
                    >
                      <RotateCw className="h-3 w-3" />
                      90°
                    </button>
                  </div>
                )}
              </div>

              {!previewHidden && (
                <>
                  <div
                    className={`mt-2 flex items-center justify-center overflow-auto rounded-xl bg-black/50 p-2 lg:h-auto lg:min-h-[240px] lg:flex-1 lg:max-h-[62dvh] ${
                      previewExpanded ? 'h-[52dvh]' : 'h-[24dvh] max-h-[200px]'
                    }`}
                  >
                    <img
                      src={activePreviewUrl}
                      alt={`Kassenbon-Vorschau Foto ${activePreviewIdx + 1}`}
                      className="max-h-full max-w-full rounded object-contain transition-transform duration-150"
                      style={{ transform: `rotate(${imgRotate}deg) scale(${imgZoom})` }}
                    />
                  </div>
                  {previewUrls.length > 1 && (
                    <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
                      {previewUrls.map((url, idx) => {
                        const active = idx === activePreviewIdx;
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              setActivePreviewIdx(idx);
                              setImgZoom(1);
                            }}
                            className={`relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border transition ${
                              active
                                ? 'border-[#DE6B9C] ring-1 ring-[#DE6B9C]/60'
                                : 'border-white/15 opacity-70 hover:opacity-100'
                            }`}
                            aria-label={`Foto ${idx + 1} anzeigen`}
                          >
                            <img src={url} alt="" className="h-full w-full object-cover" />
                            <span
                              className={`absolute bottom-0.5 left-0.5 rounded px-1 text-[10px] font-bold leading-tight ${
                                active ? 'bg-[#C94B82] text-white' : 'bg-black/75 text-white/90'
                              }`}
                            >
                              {idx + 1}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Editor Column */}
          <div className="flex flex-col gap-3.5 p-3.5 sm:gap-4 sm:p-5 lg:min-h-0 lg:overflow-y-auto">
            {/* Mathematical Checksum Banner */}
            {isReceipt && (
              <div
                className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
                  checksum.status === 'matched'
                    ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                    : checksum.status === 'mismatch'
                      ? 'border-amber-400/35 bg-amber-500/10 text-amber-100'
                      : 'border-white/10 bg-white/[0.04] text-white/75'
                }`}
              >
                {checksum.status === 'matched' ? (
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                ) : (
                  <AlertTriangle
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      checksum.status === 'mismatch' ? 'text-amber-300' : 'text-white/50'
                    }`}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{checksum.label}</div>
                  {entry.excludedNote && (
                    <div className="mt-0.5 text-[11px] opacity-80">Separat gezählt: {entry.excludedNote}</div>
                  )}
                  {checksum.status !== 'matched' &&
                    (entry.ocrEngine || '').toLowerCase().startsWith('tesseract') && (
                      <div className="mt-1 text-[11px] opacity-85">
                        Hinweis: Auf dem Server lief nur der Tesseract-Fallback. Für deutlich bessere Thermobon-Erkennung bitte{' '}
                        <span className="font-mono">rapidocr</span> installieren, sehr lange Bons in 2–5 nahen, überlappenden Abschnitten fotografieren oder den PDF-eBon nutzen.
                      </div>
                    )}
                </div>
              </div>
            )}

            {/* Store + Date */}
            {isReceipt && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-white/75">Markt</label>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-white/60">Einkaufsdatum (Frische-Start)</span>
                    <input
                      type="date"
                      value={receiptDate}
                      onChange={(ev) => setReceiptDate(ev.target.value)}
                      className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1 text-xs text-white focus:border-rose-400/60 focus:outline-none"
                      aria-label="Einkaufsdatum"
                    />
                  </div>
                </div>
                {(() => {
                  const ageHint = formatReceiptAgeHint(receiptDate, new Date().toISOString().slice(0, 10));
                  if (!ageHint) return null;
                  return (
                    <p className="text-[11px] text-amber-200/85">
                      {ageHint} Bitte Packung/MHD zusätzlich prüfen.
                    </p>
                  );
                })()}
                <div className="flex flex-wrap gap-1.5">
                  {storeChips.map((chip) => {
                    const active = store.toLowerCase() === chip.toLowerCase();
                    return (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => setStore(chip)}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                          active
                            ? 'border-rose-400/60 bg-rose-500/20 text-rose-100'
                            : 'border-white/10 bg-white/[0.04] text-white/75 hover:bg-white/10'
                        }`}
                      >
                        {chip}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={store}
                  onChange={(ev) => setStore(ev.target.value)}
                  placeholder="Marktname eingeben (z. B. Rewe, Edeka, Lidl)"
                  className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white placeholder:text-white/35 focus:border-rose-400/60 focus:outline-none"
                />
              </div>
            )}

            {/* Editable Items List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-white/75">
                  Artikel ({items.length})
                </span>
                <button
                  type="button"
                  onClick={addItemRow}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-medium text-white hover:bg-white/10"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Position hinzufügen
                </button>
              </div>

              {items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/15 bg-black/20 px-4 py-6 text-center text-xs text-white/55">
                  Noch keine Artikelzeilen vorhanden. Tippe auf „Position hinzufügen“.
                </div>
              ) : (
                <div className="space-y-2">
                  {items.map((item, idx) => {
                    const isFocused = initialFocusIndex === idx;
                    const amtCheck = detectUncertainAmount(item.amount, item.name, item.category);
                    return (
                      <div
                        key={idx}
                        className={`rounded-xl border p-2.5 transition ${
                          isFocused
                            ? 'border-rose-400/55 bg-rose-500/[0.08]'
                            : amtCheck.uncertain
                              ? amtCheck.severity === 'error'
                                ? 'border-rose-400/45 bg-rose-500/[0.05]'
                                : 'border-amber-400/40 bg-amber-500/[0.04]'
                              : 'border-white/10 bg-black/25'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            ref={(el) => {
                              nameInputRefs.current[idx] = el;
                            }}
                            type="text"
                            value={item.name}
                            onChange={(ev) => updateItem(idx, { name: ev.target.value })}
                            placeholder="Artikelname"
                            className="min-w-0 flex-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-sm text-white placeholder:text-white/35 focus:border-rose-400/60 focus:outline-none"
                          />
                          <div className="flex w-24 shrink-0 items-center rounded-lg border border-white/10 bg-white/[0.04] px-2">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={Number.isFinite(item.priceEur) ? item.priceEur : 0}
                              onChange={(ev) =>
                                updateItem(idx, { priceEur: Math.max(0, Number(ev.target.value) || 0) })
                              }
                              className="w-full bg-transparent py-1.5 text-right text-sm tabular-nums text-white focus:outline-none"
                              aria-label="Preis in Euro"
                            />
                            <span className="ml-1 text-xs text-white/45">€</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeItemRow(idx)}
                            className="rounded-lg p-1.5 text-white/45 hover:bg-rose-500/15 hover:text-rose-300"
                            aria-label="Position löschen"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="mt-2 grid grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={item.amount}
                            onChange={(ev) => updateItem(idx, { amount: ev.target.value })}
                            placeholder="Menge (z. B. 500 g)"
                            className="rounded-lg border border-white/10 bg-black/25 px-2 py-1 text-xs text-white/85 focus:border-rose-400/50 focus:outline-none"
                          />
                          <select
                            value={item.category}
                            onChange={(ev) =>
                              updateItem(idx, { category: ev.target.value as InventoryCategory })
                            }
                            className="rounded-lg border border-white/10 bg-[#181018] px-2 py-1 text-xs text-white/85 focus:border-rose-400/50 focus:outline-none"
                          >
                            {CATEGORY_OPTIONS.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center rounded-lg border border-white/10 bg-black/25 px-2">
                            <span className="text-[11px] text-white/45">MHD</span>
                            <input
                              type="number"
                              min="1"
                              max="1825"
                              value={item.shelfLifeDays}
                              onChange={(ev) =>
                                updateItem(idx, {
                                  shelfLifeDays: Math.max(1, Math.min(1825, Number(ev.target.value) || 14)),
                                })
                              }
                              className="w-full bg-transparent px-1 py-1 text-right text-xs tabular-nums text-white/90 focus:outline-none"
                              aria-label="Haltbarkeit in Tagen"
                            />
                            <span className="text-[11px] text-white/45">T</span>
                          </div>
                        </div>

                        {amtCheck.uncertain && item.name.trim() && (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span
                              className={`inline-flex items-center gap-1 font-medium ${
                                amtCheck.severity === 'error' ? 'text-rose-300' : 'text-amber-300'
                              }`}
                            >
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                              Menge prüfen: {amtCheck.reason}
                            </span>
                            {amtCheck.quickOptions.slice(0, 5).map((opt) => (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => {
                                  saveUnitPreference(item.name, opt);
                                  updateItem(idx, { amount: opt });
                                }}
                                className="rounded-md border border-white/15 bg-white/[0.06] px-2 py-0.5 text-[11px] text-white/90 hover:border-rose-400/60 hover:bg-rose-500/15"
                              >
                                {opt}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Totals Summary */}
            {isReceipt && (
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-white/10 bg-black/30 px-3 py-2">
                  <div className="text-[11px] text-white/55">Kochen</div>
                  <div className="text-sm font-semibold tabular-nums text-white">
                    {formatEur(totals.cookingTotalEur)}
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-black/30 px-3 py-2">
                  <div className="text-[11px] text-white/55">Snacks & Getränke</div>
                  <div className="text-sm font-semibold tabular-nums text-white">
                    {formatEur(totals.snacksTotalEur)}
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-black/30 px-3 py-2">
                  <div className="text-[11px] text-white/55">Sonstiges</div>
                  <div className="text-sm font-semibold tabular-nums text-white">
                    {formatEur(totals.otherFoodTotalEur)}
                  </div>
                </div>
              </div>
            )}

            {/* Collapsible Raw OCR Text */}
            {entry.rawOcrText && (
              <div className="rounded-xl border border-white/10 bg-black/25">
                <button
                  type="button"
                  onClick={() => setShowRawText((v) => !v)}
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-white/65 hover:text-white"
                >
                  <span>Erkannten Rohtext anzeigen</span>
                  {showRawText ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
                {showRawText && (
                  <pre className="max-h-48 overflow-auto border-t border-white/10 px-3 py-2 font-mono text-[11px] leading-relaxed text-white/75 whitespace-pre-wrap">
                    {entry.rawOcrText}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-white/10 bg-black/35 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-end sm:px-5">
          <button
            type="button"
            onClick={() => onSaveDraft(buildUpdatedEntry())}
            className="min-h-[44px] rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-medium text-white/90 transition hover:bg-white/10"
          >
            Nur speichern
          </button>
          <button
            type="button"
            onClick={() => onCommit(buildUpdatedEntry())}
            className="min-h-[44px] rounded-xl bg-[#b44c77] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#c55986]"
          >
            In Vorrat & Budget übernehmen
          </button>
        </div>
      </div>
    </div>
  );
};
