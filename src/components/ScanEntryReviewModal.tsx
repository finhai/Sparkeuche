import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Contrast,
  Maximize2,
  Plus,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_STORES,
  INVENTORY_CATEGORIES,
  storeMatches,
} from '../lib/domain';
import {
  buildReviewDraft,
  computeReceiptQualitySummary,
  createEmptyStagedItem,
  getDefaultShelfLifeDays,
  prepareEntryForSaveOrCommit,
  recalculateReceiptTotals,
} from '../lib/scanReviewHelpers';
import type {
  InventoryCategory,
  QuarterTurn,
  StagedScanEntry,
  StagedScanItem,
} from '../lib/types';

export interface ScanEntryReviewModalProps {
  entry: StagedScanEntry;
  focusItemIndex?: number | null;
  storeOptions?: string[];
  onClose: () => void;
  onSave?: (updated: StagedScanEntry) => void;
  onCommit?: (updated: StagedScanEntry) => void;
  onDiscard?: (entryId: string) => void;
  optInServerVision?: {
    busy: boolean;
    onTrigger: (extraRotation?: QuarterTurn) => void;
  } | null;
}

function nextQuarterTurn(deg: QuarterTurn): QuarterTurn {
  if (deg === 0) return 90;
  if (deg === 90) return 180;
  if (deg === 180) return 270;
  return 0;
}

export const ScanEntryReviewModal: React.FC<ScanEntryReviewModalProps> = ({
  entry,
  focusItemIndex = null,
  storeOptions = DEFAULT_STORES,
  onClose,
  onSave,
  onCommit,
  onDiscard,
  optInServerVision = null,
}) => {
  const [draft, setDraft] = useState<StagedScanEntry>(() => buildReviewDraft(entry));
  const [highlightedIdx, setHighlightedIdx] = useState<number | null>(
    typeof focusItemIndex === 'number' && focusItemIndex >= 0 ? focusItemIndex : null
  );
  const [previewExpanded, setPreviewExpanded] = useState<boolean>(
    () => Boolean(entry.previewDataUrl) && (entry.items?.length ?? 0) === 0
  );
  const [previewRotation, setPreviewRotation] = useState<QuarterTurn>(0);
  const [previewHighContrast, setPreviewHighContrast] = useState(false);
  const [previewZoomOpen, setPreviewZoomOpen] = useState(false);
  const [showRawText, setShowRawText] = useState(false);
  const [pendingFocusIdx, setPendingFocusIdx] = useState<number | null>(
    typeof focusItemIndex === 'number' && focusItemIndex >= 0 ? focusItemIndex : null
  );

  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);
  const nameInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    setDraft(buildReviewDraft(entry));
    const idx = typeof focusItemIndex === 'number' && focusItemIndex >= 0 ? focusItemIndex : null;
    setHighlightedIdx(idx);
    setPendingFocusIdx(idx);
    setPreviewRotation(0);
    setPreviewExpanded(Boolean(entry.previewDataUrl) && (entry.items?.length ?? 0) === 0);
    setShowRawText(false);
  }, [entry.id, focusItemIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (pendingFocusIdx === null) return;
    const timer = window.setTimeout(() => {
      const rowEl = itemRefs.current[pendingFocusIdx];
      rowEl?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const inputEl = nameInputRefs.current[pendingFocusIdx];
      inputEl?.focus();
      setPendingFocusIdx(null);
    }, 60);
    return () => window.clearTimeout(timer);
  }, [pendingFocusIdx, draft.items.length]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        if (previewZoomOpen) {
          setPreviewZoomOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, previewZoomOpen]);

  const quality = useMemo(() => computeReceiptQualitySummary(draft), [draft]);
  const isReceipt = draft.scanType === 'receipt';
  const hasPreview = Boolean(draft.previewDataUrl);
  const totalEur = isReceipt
    ? draft.cookingTotalEur + draft.snacksTotalEur + draft.otherFoodTotalEur
    : 0;
  const validItemsCount = draft.items.filter((it) => it.name.trim().length > 0).length;
  const canCommit = validItemsCount > 0 || (isReceipt && totalEur > 0);
  const quickStores = useMemo(() => storeOptions.slice(0, 8), [storeOptions]);

  function applyItemsUpdate(nextItems: StagedScanItem[]) {
    setDraft((prev) => {
      if (prev.scanType !== 'receipt') {
        return { ...prev, items: nextItems };
      }
      return {
        ...prev,
        items: nextItems,
        ...recalculateReceiptTotals(nextItems),
      };
    });
  }

  function updateItem(idx: number, patch: Partial<StagedScanItem>) {
    const next = draft.items.map((it, i) => {
      if (i !== idx) return it;
      const merged = { ...it, ...patch };
      if (patch.category && patch.shelfLifeDays === undefined) {
        merged.shelfLifeDays = getDefaultShelfLifeDays(patch.category);
      }
      return merged;
    });
    applyItemsUpdate(next);
  }

  function handleAddRow() {
    const nextIdx = draft.items.length;
    applyItemsUpdate([...draft.items, createEmptyStagedItem()]);
    setHighlightedIdx(nextIdx);
    setPendingFocusIdx(nextIdx);
  }

  function handleRemoveRow(idx: number) {
    applyItemsUpdate(draft.items.filter((_, i) => i !== idx));
    if (highlightedIdx === idx) setHighlightedIdx(null);
  }

  function handleSaveOnly() {
    const cleaned = prepareEntryForSaveOrCommit(draft);
    onSave?.(cleaned);
    onClose();
  }

  function handleCommitClick() {
    const cleaned = prepareEntryForSaveOrCommit(draft);
    onCommit?.(cleaned);
    onClose();
  }

  const rotationClass =
    previewRotation === 90
      ? 'rotate-90'
      : previewRotation === 180
        ? 'rotate-180'
        : previewRotation === 270
          ? '-rotate-90'
          : '';
  const contrastClass = previewHighContrast ? 'grayscale contrast-150 brightness-105' : '';

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-sm overflow-y-auto p-3 sm:p-5 flex items-start justify-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scan-review-modal-title"
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full my-3 sm:my-6 rounded-2xl bg-[#1D1620] border border-[#C94B82]/45 shadow-2xl overflow-hidden ${
          hasPreview ? 'max-w-5xl' : 'max-w-2xl'
        }`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-[#F5EFF3]/10">
          <div className="min-w-0">
            <h2
              id="scan-review-modal-title"
              className="font-serif text-lg sm:text-xl font-medium text-[#F5EFF3]"
            >
              {draft.scanType === 'product'
                ? 'Artikel prüfen & übernehmen'
                : 'Bon prüfen & übernehmen'}
            </h2>
            <p className="text-xs text-[#A896A3] mt-0.5">
              {draft.scanType === 'product'
                ? 'Erkannte Vorratsartikel vor dem Speichern bei Bedarf anpassen.'
                : 'Markt, Datum und einzelne Positionen kurz prüfen oder ergänzen.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Prüffenster schließen"
            className="min-w-[38px] min-h-[38px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 hover:border-[#C94B82]/50 inline-flex items-center justify-center text-[#CFC1CB] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div
          className={`p-4 sm:p-5 grid gap-4 ${
            hasPreview ? 'grid-cols-1 lg:grid-cols-[minmax(280px,0.42fr)_1fr]' : 'grid-cols-1'
          }`}
        >
          {/* Receipt / Photo Preview Pane */}
          {hasPreview && draft.previewDataUrl && (
            <section className="space-y-2.5 lg:self-start">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewExpanded((v) => !v)}
                  className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1 lg:pointer-events-none"
                >
                  <span>Aufnahme</span>
                  <span className="lg:hidden">
                    {previewExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </span>
                </button>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPreviewRotation((r) => nextQuarterTurn(r))}
                    className="h-8 px-2 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1"
                    title="Vorschau um 90° drehen"
                  >
                    <RotateCw className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    <span>{previewRotation > 0 ? `${previewRotation}°` : 'Drehen'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewHighContrast((v) => !v)}
                    className={`h-8 px-2 rounded-lg border text-[11px] inline-flex items-center gap-1 ${
                      previewHighContrast
                        ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                        : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                    }`}
                    title="Kontrast für blasse Kassenbons erhöhen"
                  >
                    <Contrast className="w-3.5 h-3.5" />
                    <span>Kontrast</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewZoomOpen(true)}
                    aria-label="Aufnahme vergrößern"
                    className="h-8 w-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div
                className={`rounded-xl bg-[#140F17] border border-[#F5EFF3]/10 overflow-hidden items-center justify-center p-2 min-h-[200px] lg:flex lg:max-h-[62svh] ${
                  previewExpanded ? 'flex max-h-[42svh]' : 'hidden'
                }`}
              >
                <img
                  src={draft.previewDataUrl}
                  alt="Gescannte Aufnahme"
                  referrerPolicy="no-referrer"
                  onClick={() => setPreviewZoomOpen(true)}
                  className={`max-h-[38svh] lg:max-h-[58svh] max-w-full object-contain rounded cursor-zoom-in transition-transform duration-150 ${rotationClass} ${contrastClass}`}
                />
              </div>
            </section>
          )}

          {/* Editor Pane */}
          <div className="space-y-4 min-w-0">
            {optInServerVision && (
              <div className="rounded-xl bg-[#241B28] border border-[#E4B45C]/40 p-3 flex flex-wrap items-center justify-between gap-2.5">
                <span className="text-xs text-[#CFC1CB] leading-snug">
                  {draft.items.length === 0
                    ? 'Lokal kaum Text erkannt. Mit kompakter Bildgröße an die Server-KI senden?'
                    : 'Ergebnis unvollständig? Optional mit kompakter Bildgröße von der Server-KI nachlesen lassen.'}
                  {previewRotation > 0 ? ` (inkl. ${previewRotation}°-Drehung)` : ''}
                </span>
                <button
                  type="button"
                  disabled={optInServerVision.busy}
                  onClick={() => optInServerVision.onTrigger(previewRotation)}
                  className="min-h-[36px] px-3 rounded-lg bg-[#6D214F] hover:bg-[#82285f] disabled:opacity-50 text-xs font-semibold text-[#F5EFF3] shrink-0"
                >
                  {optInServerVision.busy ? 'Sende …' : 'Server-KI'}
                </button>
              </div>
            )}

            {/* Store & Date */}
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_150px] gap-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="scan-review-store"
                  className="block text-xs font-medium text-[#CFC1CB]"
                >
                  {isReceipt ? 'Markt' : 'Quelle / Bezeichnung'}
                </label>
                <input
                  id="scan-review-store"
                  type="text"
                  value={draft.sourceLabel}
                  onChange={(e) => setDraft({ ...draft, sourceLabel: e.target.value })}
                  placeholder={isReceipt ? 'z. B. Edeka, Rewe, Lidl …' : 'z. B. Vorrat · Einkauf'}
                  className="w-full min-h-[40px] rounded-lg bg-[#140F17] border border-[#F5EFF3]/15 px-3 text-sm text-[#F5EFF3] placeholder:text-[#7F6E7B]"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="scan-review-date"
                  className="block text-xs font-medium text-[#CFC1CB]"
                >
                  {isReceipt ? 'Belegdatum' : 'Datum'}
                </label>
                <input
                  id="scan-review-date"
                  type="date"
                  value={draft.createdAt.slice(0, 10)}
                  onChange={(e) => {
                    if (e.target.value) {
                      setDraft({ ...draft, createdAt: e.target.value });
                    }
                  }}
                  className="w-full min-h-[40px] rounded-lg bg-[#140F17] border border-[#F5EFF3]/15 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                />
              </div>
            </div>

            {isReceipt && (
              <div className="flex flex-wrap gap-1.5">
                {quickStores.map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setDraft({ ...draft, sourceLabel: st })}
                    className={`h-7 px-2.5 rounded-md border text-[11px] transition-colors ${
                      draft.sourceLabel && storeMatches(draft.sourceLabel, st)
                        ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                        : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:border-[#C94B82]/45'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            )}

            {draft.excludedNote && (
              <p className="text-xs text-[#CFC1CB] bg-[#241B28] border border-[#F5EFF3]/10 rounded-lg px-3 py-2">
                {draft.excludedNote}
              </p>
            )}

            {(quality.hasSuspectItems || quality.hasTotalMismatch) && (
              <div className="rounded-xl bg-[#241B28] border border-[#E4B45C]/45 p-2.5 flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <AlertTriangle className="w-4 h-4 text-[#E4B45C] shrink-0 mt-0.5" />
                  <p className="text-xs text-[#E4B45C] leading-snug">
                    {quality.hasSuspectItems
                      ? 'Einzelne Artikelnamen oder Preise wirken unklar (amber markiert) — bitte kurz prüfen.'
                      : `Summe der Positionen (${quality.itemsSumEur.toFixed(2).replace('.', ',')} €) weicht von den Kategorie-Summen (${quality.categorySumEur.toFixed(2).replace('.', ',')} €) ab.`}
                  </p>
                </div>
                {quality.hasTotalMismatch && (
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, ...recalculateReceiptTotals(draft.items) })}
                    className="h-7 px-2.5 rounded-md bg-[#1D1620] border border-[#E4B45C]/45 text-[11px] text-[#E4B45C] shrink-0"
                  >
                    Summen angleichen
                  </button>
                )}
              </div>
            )}

            {/* Items List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#F5EFF3]">
                  Positionen ({draft.items.length})
                </span>
                {draft.rawOcrText && draft.rawOcrText.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowRawText((v) => !v)}
                    className="text-[11px] text-[#DE6B9C] hover:underline"
                  >
                    {showRawText ? 'OCR-Rohtext ausblenden' : 'OCR-Rohtext anzeigen'}
                  </button>
                )}
              </div>

              {showRawText && draft.rawOcrText && (
                <pre className="max-h-36 overflow-y-auto rounded-lg bg-[#140F17] border border-[#F5EFF3]/10 p-2.5 text-[11px] font-mono text-[#CFC1CB] whitespace-pre-wrap break-words">
                  {draft.rawOcrText}
                </pre>
              )}

              {draft.items.length === 0 ? (
                <div className="rounded-xl bg-[#140F17] border border-dashed border-[#F5EFF3]/15 p-4 text-center space-y-1">
                  <p className="text-xs font-medium text-[#CFC1CB]">
                    Noch keine Positionen erkannt.
                  </p>
                  <p className="text-[11px] text-[#A896A3]">
                    {hasPreview
                      ? 'Du kannst die Aufnahme oben drehen/vergrößern und Artikel unten direkt eintragen.'
                      : 'Füge Positionen manuell hinzu oder lade den digitalen PDF-eBon.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-2 max-h-[42svh] overflow-y-auto pr-1">
                  {draft.items.map((item, idx) => {
                    const isSuspect = quality.suspectItemIndices.includes(idx);
                    const isFocused = highlightedIdx === idx;
                    return (
                      <div
                        key={`review-row-${idx}`}
                        ref={(el) => {
                          itemRefs.current[idx] = el;
                        }}
                        onClick={() => setHighlightedIdx(idx)}
                        className={`rounded-xl bg-[#241B28] border p-2.5 space-y-2 transition-colors ${
                          isFocused
                            ? 'border-[#C94B82] ring-1 ring-[#C94B82]/40'
                            : isSuspect
                              ? 'border-[#E4B45C]/65'
                              : 'border-[#F5EFF3]/10'
                        }`}
                      >
                        {/* Row 1: Name + Price + Delete */}
                        <div className="flex items-center gap-1.5">
                          <input
                            ref={(el) => {
                              nameInputRefs.current[idx] = el;
                            }}
                            type="text"
                            value={item.name}
                            aria-label={`Artikelname ${idx + 1}`}
                            placeholder="Produktname eingeben …"
                            onChange={(e) => updateItem(idx, { name: e.target.value })}
                            className="flex-1 min-w-0 min-h-[38px] rounded-lg bg-[#140F17] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3] placeholder:text-[#7F6E7B]"
                          />
                          {isReceipt && (
                            <div className="relative shrink-0 w-24">
                              <input
                                type="number"
                                min={0}
                                step={0.01}
                                value={item.priceEur}
                                aria-label={`Preis in Euro ${idx + 1}`}
                                onChange={(e) =>
                                  updateItem(idx, {
                                    priceEur: Math.max(0, Number.parseFloat(e.target.value) || 0),
                                  })
                                }
                                className="w-full min-h-[38px] rounded-lg bg-[#140F17] border border-[#F5EFF3]/12 pl-2 pr-6 text-sm text-right tabular-nums text-[#6EC494]"
                              />
                              <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-[#A896A3]">
                                €
                              </span>
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              handleRemoveRow(idx);
                            }}
                            aria-label={`Position ${idx + 1} entfernen`}
                            className="min-w-[36px] min-h-[38px] rounded-lg bg-[#140F17] border border-[#F5EFF3]/10 text-[#A896A3] hover:text-[#E66A6A] inline-flex items-center justify-center shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* Row 2: Quantity, Amount, Category, Shelf life */}
                        <div className="grid grid-cols-12 gap-1.5">
                          <label className="col-span-3 sm:col-span-2 space-y-0.5">
                            <span className="block text-[10px] text-[#A896A3]">Anzahl</span>
                            <input
                              type="number"
                              min={0.1}
                              step={0.5}
                              value={item.quantity}
                              aria-label={`Anzahl ${idx + 1}`}
                              onChange={(e) =>
                                updateItem(idx, {
                                  quantity: Math.max(0.1, Number.parseFloat(e.target.value) || 1),
                                })
                              }
                              className="w-full min-h-[34px] rounded-lg bg-[#140F17] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
                            />
                          </label>
                          <label className="col-span-5 sm:col-span-3 space-y-0.5">
                            <span className="block text-[10px] text-[#A896A3]">Packung</span>
                            <input
                              type="text"
                              value={item.amount}
                              aria-label={`Packung ${idx + 1}`}
                              placeholder="z. B. 500 g"
                              onChange={(e) => updateItem(idx, { amount: e.target.value })}
                              className="w-full min-h-[34px] rounded-lg bg-[#140F17] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] placeholder:text-[#7F6E7B]"
                            />
                          </label>
                          <label className="col-span-4 sm:col-span-2 space-y-0.5">
                            <span className="block text-[10px] text-[#A896A3]">MHD (Tage)</span>
                            <input
                              type="number"
                              min={1}
                              max={1800}
                              step={1}
                              value={item.shelfLifeDays}
                              aria-label={`Haltbarkeit in Tagen ${idx + 1}`}
                              onChange={(e) =>
                                updateItem(idx, {
                                  shelfLifeDays: Math.max(1, Math.round(Number(e.target.value) || 7)),
                                })
                              }
                              className="w-full min-h-[34px] rounded-lg bg-[#140F17] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
                            />
                          </label>
                          <label className="col-span-12 sm:col-span-5 space-y-0.5">
                            <span className="block text-[10px] text-[#A896A3]">Kategorie</span>
                            <select
                              value={item.category}
                              aria-label={`Kategorie ${idx + 1}`}
                              onChange={(e) =>
                                updateItem(idx, {
                                  category: e.target.value as InventoryCategory,
                                })
                              }
                              className="w-full min-h-[34px] rounded-lg bg-[#140F17] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                            >
                              {INVENTORY_CATEGORIES.map((cat) => (
                                <option key={cat} value={cat}>
                                  {cat}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>

                        {isSuspect && (
                          <p className="text-[11px] text-[#E4B45C]">
                            Name oder Preis wirkt unklar — bitte kurz prüfen oder entfernen.
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <button
                type="button"
                onClick={handleAddRow}
                className="w-full min-h-[38px] rounded-lg bg-[#241B28] border border-dashed border-[#F5EFF3]/20 hover:border-[#C94B82]/60 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5 text-[#DE6B9C]" />
                Position hinzufügen
              </button>
            </div>

            {/* Category Totals */}
            {isReceipt && (
              <div className="grid grid-cols-3 gap-2 text-xs">
                <label className="rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 p-2.5 space-y-0.5">
                  <span className="block text-[10px] text-[#A896A3]">Kochen €</span>
                  <input
                    type="number"
                    step={0.01}
                    min={0}
                    value={draft.cookingTotalEur}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        cookingTotalEur: Math.max(0, Number.parseFloat(e.target.value) || 0),
                      })
                    }
                    className="w-full bg-transparent text-sm font-semibold text-[#F5EFF3] tabular-nums"
                  />
                </label>
                <label className="rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 p-2.5 space-y-0.5">
                  <span className="block text-[10px] text-[#A896A3]">Snacks €</span>
                  <input
                    type="number"
                    step={0.01}
                    min={0}
                    value={draft.snacksTotalEur}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        snacksTotalEur: Math.max(0, Number.parseFloat(e.target.value) || 0),
                      })
                    }
                    className="w-full bg-transparent text-sm font-semibold text-[#F5EFF3] tabular-nums"
                  />
                </label>
                <label className="rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 p-2.5 space-y-0.5">
                  <span className="block text-[10px] text-[#A896A3]">Sonstiges €</span>
                  <input
                    type="number"
                    step={0.01}
                    min={0}
                    value={draft.otherFoodTotalEur}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        otherFoodTotalEur: Math.max(0, Number.parseFloat(e.target.value) || 0),
                      })
                    }
                    className="w-full bg-transparent text-sm font-semibold text-[#F5EFF3] tabular-nums"
                  />
                </label>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2 px-4 sm:px-5 py-3.5 border-t border-[#F5EFF3]/10 bg-[#140F17]/60">
          {onDiscard && (
            <button
              type="button"
              onClick={() => {
                onDiscard(draft.id);
                onClose();
              }}
              className="mr-auto min-h-[42px] px-3 rounded-xl bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#E66A6A]/50 text-xs font-medium text-[#CFC1CB] hover:text-[#E66A6A] inline-flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Verwerfen
            </button>
          )}
          {onSave && (
            <button
              type="button"
              onClick={handleSaveOnly}
              className="min-h-[42px] px-3.5 rounded-xl bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3]"
            >
              Nur speichern
            </button>
          )}
          {(onCommit || onSave) && (
            <button
              type="button"
              disabled={!canCommit && Boolean(onCommit)}
              onClick={onCommit ? handleCommitClick : handleSaveOnly}
              className="min-h-[42px] px-4 rounded-xl bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-45 disabled:cursor-not-allowed text-xs sm:text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>In Vorrat &amp; Budget übernehmen</span>
            </button>
          )}
        </div>
      </div>

      {/* Fullscreen Zoom Overlay */}
      {previewZoomOpen && draft.previewDataUrl && (
        <div
          className="fixed inset-0 z-[80] bg-black/95 p-4 flex flex-col items-center justify-center gap-3"
          onClick={() => setPreviewZoomOpen(false)}
        >
          <div
            className="flex items-center gap-2"
            onClick={(ev) => ev.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPreviewRotation((r) => nextQuarterTurn(r))}
              className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/20 text-xs text-[#F5EFF3] inline-flex items-center gap-1.5"
            >
              <RotateCw className="w-3.5 h-3.5 text-[#DE6B9C]" />
              Drehen ({previewRotation}°)
            </button>
            <button
              type="button"
              onClick={() => setPreviewHighContrast((v) => !v)}
              className={`h-9 px-3 rounded-lg border text-xs inline-flex items-center gap-1.5 ${
                previewHighContrast
                  ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                  : 'bg-[#241B28] border-[#F5EFF3]/20 text-[#F5EFF3]'
              }`}
            >
              <Contrast className="w-3.5 h-3.5" />
              Kontrast
            </button>
            <button
              type="button"
              onClick={() => setPreviewZoomOpen(false)}
              className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/20 text-xs text-[#F5EFF3] inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              Schließen
            </button>
          </div>
          <img
            src={draft.previewDataUrl}
            alt="Vergrößerte Aufnahme"
            referrerPolicy="no-referrer"
            onClick={(ev) => ev.stopPropagation()}
            className={`max-h-[82svh] max-w-[92vw] object-contain rounded ${rotationClass} ${contrastClass}`}
          />
        </div>
      )}
    </div>
  );
};
