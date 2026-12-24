import React, { memo, Suspense, lazy, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  FileText,
  ImagePlus,
  Loader2,
  Pencil,
  RotateCw,
  ScanBarcode,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { BarcodeConfirmPayload } from '../components/BarcodeScannerModal';
import { ReceiptReviewModal } from '../components/ReceiptReviewModal';
import { DEFAULT_STORES, formatEur } from '../lib/domain';
import { isRealMobilePhoneDevice } from '../lib/deviceCapabilities';
import {
  computeChecksumSummary,
  formatEngineLabel,
  parseSimpleReceiptTextLines,
} from '../lib/receiptReviewHelpers';
import {
  MAX_GUIDED_RECEIPT_SECTIONS,
  assessReceiptBatch,
  getNextReceiptSectionGuidance,
  getReceiptSectionLabel,
} from '../lib/receiptCaptureGuide';
import { recognizeReceiptSmart } from '../lib/receiptOcrClient';
import { buildStagedEntryFromParsedReceipt } from '../lib/receiptParser';
import type {
  BarcodeLookupResult,
  DisplayPreferences,
  InventoryItem,
  QuarterTurn,
  ScanUploadResult,
  ScanUploadType,
  StagedScanEntry,
  WeeklyOffer,
} from '../lib/types';

const BarcodeScannerModal = lazy(() =>
  import('../components/BarcodeScannerModal').then((m) => ({ default: m.BarcodeScannerModal }))
);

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
  onOpenPhoneGuide?: () => void;
  display?: DisplayPreferences;
  onChangeDisplay?: (next: DisplayPreferences) => void;
}

interface PendingPhotoDraft {
  files: File[];
  previewUrls: string[];
  dims: Array<{ width: number; height: number }>;
  rotation: QuarterTurn;
  storeHint: string;
}

function readImageDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 0, height: img.naturalHeight || 0 });
    img.onerror = () => resolve({ width: 0, height: 0 });
    img.src = url;
  });
}

export const InboxTab: React.FC<InboxTabProps> = memo(({
  entries,
  inventory = [],
  selectedStores = DEFAULT_STORES,
  serverMode = false,
  allowExternalBarcodeLookup = true,
  onCommitScan,
  onUpdateEntry,
  onStageScan,
  onUploadScanFiles,
  onUploadReceiptText,
  onUploadReceiptPdf,
  onLookupBarcode,
  onAddFromBarcode,
  onDiscardScan,
  onSwitchToMobile,
  onOpenPhoneGuide,
}) => {
  const isRealPhoneDevice = useMemo(() => isRealMobilePhoneDevice(), []);
  const [busyMessage, setBusyMessage] = useState('');
  const [copiedPhoneLink, setCopiedPhoneLink] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [reviewState, setReviewState] = useState<{
    entryId: string;
    focusIndex: number | null;
  } | null>(null);
  const [showTextBox, setShowTextBox] = useState(false);
  const [rawTextInput, setRawTextInput] = useState('');
  const [textStoreHint, setTextStoreHint] = useState('');
  const [showBarcodeModal, setShowBarcodeModal] = useState(false);
  const [pendingPhoto, setPendingPhoto] = useState<PendingPhotoDraft | null>(null);

  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const activeReviewEntry = useMemo(
    () => (reviewState ? entries.find((e) => e.id === reviewState.entryId) ?? null : null),
    [entries, reviewState]
  );

  const clearPendingPhoto = () => {
    if (pendingPhoto) {
      pendingPhoto.previewUrls.forEach((url) => URL.revokeObjectURL(url));
    }
    setPendingPhoto(null);
  };

  const handleSelectPdf = async (file: File | undefined) => {
    if (!file) return;
    setFeedback(null);
    if (!serverMode || !onUploadReceiptPdf) {
      setFeedback({
        kind: 'error',
        text: 'PDF-eBon-Import benötigt den lokalen SparKüche-Server. Alternativ kannst du den Bon-Text unten einfügen.',
      });
      return;
    }
    setBusyMessage('PDF-eBon wird exakt ausgelesen …');
    try {
      await onUploadReceiptPdf(file, '');
      setFeedback({ kind: 'ok', text: 'PDF-eBon wurde exakt ausgelesen und in die Inbox gelegt.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'PDF-eBon konnte nicht gelesen werden.',
      });
    } finally {
      setBusyMessage('');
    }
  };

  const appendPhotoRef = useRef(false);

  const pendingAssessment = useMemo(() => {
    if (!pendingPhoto) return null;
    return assessReceiptBatch(pendingPhoto.dims);
  }, [pendingPhoto]);

  const handlePickPhotos = async (fileList: FileList | null, append = false) => {
    if (!fileList || fileList.length === 0) return;
    const incoming = Array.from(fileList);
    if (!append || !pendingPhoto) {
      const files = incoming.slice(0, MAX_GUIDED_RECEIPT_SECTIONS);
      clearPendingPhoto();
      const previewUrls = files.map((f) => URL.createObjectURL(f));
      const dims = await Promise.all(previewUrls.map((url) => readImageDimensions(url)));
      setPendingPhoto({ files, previewUrls, dims, rotation: 0, storeHint: '' });
      setFeedback(null);
      return;
    }

    const remaining = Math.max(0, MAX_GUIDED_RECEIPT_SECTIONS - pendingPhoto.files.length);
    if (remaining === 0) {
      setFeedback({
        kind: 'error',
        text: `Maximal ${MAX_GUIDED_RECEIPT_SECTIONS} Abschnitte für einen Bon möglich.`,
      });
      return;
    }
    const extraFiles = incoming.slice(0, remaining);
    const extraUrls = extraFiles.map((f) => URL.createObjectURL(f));
    const extraDims = await Promise.all(extraUrls.map((url) => readImageDimensions(url)));
    setPendingPhoto((prev) =>
      prev
        ? {
            ...prev,
            files: [...prev.files, ...extraFiles],
            previewUrls: [...prev.previewUrls, ...extraUrls],
            dims: [...prev.dims, ...extraDims],
          }
        : null
    );
    setFeedback({
      kind: 'ok',
      text: `${extraFiles.length} weiterer Bon-Abschnitt ergänzt — alle Teile werden gemeinsam als 1 Bon ausgelesen.`,
    });
  };

  const removePendingPhotoAt = (idx: number) => {
    setPendingPhoto((prev) => {
      if (!prev) return null;
      const url = prev.previewUrls[idx];
      if (url) URL.revokeObjectURL(url);
      const nextFiles = prev.files.filter((_, i) => i !== idx);
      if (nextFiles.length === 0) return null;
      return {
        ...prev,
        files: nextFiles,
        previewUrls: prev.previewUrls.filter((_, i) => i !== idx),
        dims: prev.dims.filter((_, i) => i !== idx),
      };
    });
  };

  const handleSubmitPendingPhoto = async () => {
    if (!pendingPhoto) return;
    const sectionCount = pendingPhoto.files.length;
    setFeedback(null);
    if (serverMode && onUploadScanFiles) {
      setBusyMessage(
        sectionCount > 1
          ? `Alle ${sectionCount} Abschnitte werden als ein Bon ausgelesen …`
          : 'Bon wird per deterministischer Server-OCR ausgelesen (ohne KI) …'
      );
      try {
        const res = await onUploadScanFiles(
          'receipt',
          pendingPhoto.files,
          pendingPhoto.storeHint.trim(),
          pendingPhoto.rotation,
          false
        );
        clearPendingPhoto();
        setFeedback({
          kind: 'ok',
          text: `${res.label || 'Kassenbon'} ausgelesen (${res.itemCount ?? 0} Artikel · ${formatEngineLabel(res.engine)}).`,
        });
      } catch (err) {
        setFeedback({
          kind: 'error',
          text: err instanceof Error ? err.message : 'Kassenbon konnte nicht gelesen werden.',
        });
      } finally {
        setBusyMessage('');
      }
      return;
    }

    // Local browser OCR fallback for multi-photo receipt scanning (merges all sections as one receipt)
    setBusyMessage(
      sectionCount > 1
        ? `Lese ${sectionCount} Abschnitte lokal als einen Bon aus …`
        : 'Lese Bon lokal im Browser aus …'
    );
    try {
      const smartOut = await recognizeReceiptSmart(pendingPhoto.files, {
        hintStore: pendingPhoto.storeHint.trim(),
        rotation: pendingPhoto.rotation,
        onProgress: (p) => setBusyMessage(p.message),
      });
      const staged = buildStagedEntryFromParsedReceipt(
        smartOut.parsed,
        new Date().toISOString().slice(0, 10),
        smartOut.previewDataUrl
      );
      if (sectionCount > 1) {
        staged.sourceLabel = `${staged.sourceLabel} (${sectionCount} Teile)`;
      }
      onStageScan?.(staged, sectionCount > 1 ? `Kassenbon (${sectionCount} Teile)` : 'Kassenbon');
      clearPendingPhoto();
      setReviewState({ entryId: staged.id, focusIndex: null });
      setFeedback({
        kind: 'ok',
        text: `${staged.items.length} Artikel aus ${sectionCount === 1 ? '1 Foto' : `${sectionCount} zusammengeführten Abschnitten`} erkannt.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Lokale Texterkennung fehlgeschlagen. Alternativ eBon-Text einfügen.',
      });
    } finally {
      setBusyMessage('');
    }
  };

  const handleSubmitText = async () => {
    const trimmed = rawTextInput.trim();
    if (trimmed.length < 4) {
      setFeedback({ kind: 'error', text: 'Bitte füge zuerst einige Zeilen aus deinem eBon ein.' });
      return;
    }
    setFeedback(null);
    if (serverMode && onUploadReceiptText) {
      setBusyMessage('eBon-Text wird exakt ausgewertet …');
      try {
        await onUploadReceiptText(trimmed, textStoreHint.trim());
        setRawTextInput('');
        setTextStoreHint('');
        setShowTextBox(false);
        setFeedback({ kind: 'ok', text: 'eBon-Text wurde in die Inbox übernommen.' });
      } catch (err) {
        setFeedback({
          kind: 'error',
          text: err instanceof Error ? err.message : 'eBon-Text konnte nicht ausgewertet werden.',
        });
      } finally {
        setBusyMessage('');
      }
      return;
    }
    if (onStageScan) {
      const parsed = parseSimpleReceiptTextLines(trimmed, textStoreHint);
      const localEntry: StagedScanEntry = {
        id: `local-${Date.now()}`,
        scanType: 'receipt',
        sourceLabel: parsed.store,
        createdAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
        items: parsed.items,
        offers: [],
        cookingTotalEur: parsed.cookingTotalEur,
        snacksTotalEur: parsed.snacksTotalEur,
        otherFoodTotalEur: parsed.otherFoodTotalEur,
        excludedNote: '',
        rawOcrText: trimmed,
        printedTotalEur: parsed.printedTotalEur || undefined,
        parsedItemsTotalEur: parsed.cookingTotalEur + parsed.snacksTotalEur + parsed.otherFoodTotalEur,
        checksumStatus: parsed.checksumStatus,
        checksumDiffEur: parsed.checksumDiffEur,
        ocrEngine: 'deterministic_text',
      };
      onStageScan(localEntry, 'eBon-Text');
      setRawTextInput('');
      setTextStoreHint('');
      setShowTextBox(false);
      setReviewState({ entryId: localEntry.id, focusIndex: null });
    }
  };

  const handleSaveDraft = (updated: StagedScanEntry) => {
    onUpdateEntry?.(updated);
    setReviewState(null);
    setFeedback({ kind: 'ok', text: 'Änderungen gespeichert.' });
  };

  const handleCommitFromModal = (updated: StagedScanEntry) => {
    onUpdateEntry?.(updated);
    onCommitScan(updated);
    setReviewState(null);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-16">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-semibold text-white">Scan-Inbox</h1>
          <p className="mt-1 text-sm text-white/60">
            Deterministisch & ohne KI: PDF-eBon (exakt), Server-OCR für Bon-Fotos oder eBon-Text.
          </p>
        </div>
        {isRealPhoneDevice && onSwitchToMobile && (
          <button
            type="button"
            onClick={onSwitchToMobile}
            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-medium text-white/85 hover:bg-white/10"
          >
            <Smartphone className="h-4 w-4 text-rose-300" />
            Kamera auf Handy öffnen
          </button>
        )}
      </div>

      {!isRealPhoneDevice && (
        <div
          role="note"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#C94B82]/30 bg-[#6D214F]/15 px-4 py-3 text-xs text-white/85"
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <Smartphone className="h-4 w-4 text-[#DE6B9C] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <strong className="font-semibold text-white">Zum Fotografieren &amp; Live-Scannen bitte dein Handy nutzen.</strong>{' '}
              Die PC-Kamera wird bewusst nicht geöffnet. Am PC kannst du unten PDF-eBons, gespeicherte Fotos oder eBon-Text direkt hochladen.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const url = `${window.location.origin}/?tab=inbox`;
                void navigator.clipboard?.writeText(url).then(() => {
                  setCopiedPhoneLink(true);
                  window.setTimeout(() => setCopiedPhoneLink(false), 2200);
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-white/10 cursor-pointer"
            >
              {copiedPhoneLink ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Smartphone className="h-3.5 w-3.5 text-[#DE6B9C]" />}
              {copiedPhoneLink ? 'Link kopiert' : 'Handy-Link kopieren'}
            </button>
            {onOpenPhoneGuide && (
              <button
                type="button"
                onClick={onOpenPhoneGuide}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#6D214F] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#82285f] cursor-pointer"
              >
                QR / Handy koppeln
              </button>
            )}
          </div>
        </div>
      )}

      {/* Hidden inputs */}
      <input
        ref={pdfInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(ev) => {
          void handleSelectPdf(ev.target.files?.[0]);
          ev.target.value = '';
        }}
      />
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(ev) => {
          const shouldAppend = appendPhotoRef.current;
          appendPhotoRef.current = false;
          void handlePickPhotos(ev.target.files, shouldAppend);
          ev.target.value = '';
        }}
      />

      {/* 3 Clear Capture Actions */}
      <div className="grid gap-3 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => pdfInputRef.current?.click()}
          disabled={Boolean(busyMessage)}
          className="flex flex-col items-start gap-1.5 rounded-2xl border border-emerald-400/25 bg-emerald-500/[0.08] p-4 text-left transition hover:bg-emerald-500/[0.14] disabled:opacity-50"
        >
          <div className="flex items-center gap-2 text-emerald-200">
            <FileText className="h-5 w-5" />
            <span className="font-semibold">PDF-eBon laden</span>
          </div>
          <span className="text-xs text-white/65">100 % exakter Text & Summenabgleich</span>
        </button>

        <button
          type="button"
          onClick={() => photoInputRef.current?.click()}
          disabled={Boolean(busyMessage)}
          className="flex flex-col items-start gap-1.5 rounded-2xl border border-rose-400/25 bg-rose-500/[0.08] p-4 text-left transition hover:bg-rose-500/[0.14] disabled:opacity-50"
        >
          <div className="flex items-center gap-2 text-rose-200">
            <ImagePlus className="h-5 w-5" />
            <span className="font-semibold">Bon-Foto scannen</span>
          </div>
          <span className="text-xs text-white/65">1–5 überlappende Fotos als 1 Bon</span>
        </button>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setShowTextBox((v) => !v)}
            className="flex flex-1 items-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2.5 text-left text-sm font-medium text-white transition hover:bg-white/[0.09]"
          >
            <Upload className="h-4 w-4 text-white/75" />
            eBon-Text einfügen
          </button>
          {onAddFromBarcode && onLookupBarcode && (
            <button
              type="button"
              onClick={() => setShowBarcodeModal(true)}
              className="flex flex-1 items-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2.5 text-left text-sm font-medium text-white transition hover:bg-white/[0.09]"
            >
              <ScanBarcode className="h-4 w-4 text-white/75" />
              Barcode scannen
            </button>
          )}
        </div>
      </div>

      {/* Pending Photo Preview & Manual Rotate BEFORE Upload */}
      {pendingPhoto && (
        <div className="rounded-2xl border border-rose-400/30 bg-[#1e141d] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-semibold text-white">
              {pendingPhoto.files.length > 1
                ? `${pendingPhoto.files.length} Abschnitte als 1 Kassenbon`
                : 'Vorschau vor dem Auslesen (1 Foto)'}
            </div>
            <button
              type="button"
              onClick={clearPendingPhoto}
              className="rounded-lg p-1 text-white/55 hover:bg-white/10 hover:text-white"
              aria-label="Vorschau verwerfen"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {pendingAssessment?.anyTooLong && (
            <div className="rounded-xl border border-[#E4B45C]/40 bg-[#E4B45C]/10 px-3.5 py-2.5 text-xs text-[#F4D89B] flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="font-semibold">
                  Langer Bon erkannt ({pendingAssessment.maxAspectRatio.toFixed(1)}:1) — besser in{' '}
                  {pendingAssessment.recommendedSections} überlappende Fotos teilen
                </p>
                <p className="text-[#E9D8B8]">
                  {getNextReceiptSectionGuidance(
                    pendingPhoto.files.length,
                    pendingAssessment.recommendedSections
                  ).instruction}
                </p>
              </div>
              {pendingPhoto.files.length < MAX_GUIDED_RECEIPT_SECTIONS && (
                <button
                  type="button"
                  onClick={() => {
                    appendPhotoRef.current = true;
                    photoInputRef.current?.click();
                  }}
                  className="rounded-lg bg-[#E4B45C]/20 border border-[#E4B45C]/55 hover:bg-[#E4B45C]/30 px-3 py-1.5 font-semibold text-[#FAF0D7] shrink-0"
                >
                  + Teilfoto ergänzen
                </button>
              )}
            </div>
          )}

          <div className="flex gap-3 overflow-x-auto pb-1">
            {pendingPhoto.previewUrls.map((url, idx) => (
              <div key={url} className="relative shrink-0 space-y-1">
                <div className="flex h-36 w-28 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black/50 p-1">
                  <img
                    src={url}
                    alt={getReceiptSectionLabel(idx, pendingPhoto.previewUrls.length)}
                    className="max-h-full max-w-full object-contain transition-transform duration-150"
                    style={{ transform: `rotate(${pendingPhoto.rotation}deg)` }}
                  />
                </div>
                <p className="text-center text-[10px] font-medium text-white/70">
                  {getReceiptSectionLabel(idx, pendingPhoto.previewUrls.length)}
                </p>
                {pendingPhoto.files.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removePendingPhotoAt(idx)}
                    aria-label={`Abschnitt ${idx + 1} entfernen`}
                    className="absolute -top-1.5 -right-1.5 h-6 w-6 rounded-full border border-white/20 bg-[#161119] inline-flex items-center justify-center text-white/80 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
            {pendingPhoto.files.length < MAX_GUIDED_RECEIPT_SECTIONS && (
              <button
                type="button"
                onClick={() => {
                  appendPhotoRef.current = true;
                  photoInputRef.current?.click();
                }}
                className="flex h-36 w-24 shrink-0 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/20 bg-white/[0.03] px-2 text-center text-[11px] font-medium text-white/70 hover:border-rose-400/50 hover:text-white transition"
              >
                <ImagePlus className="h-4 w-4 text-rose-300" />
                <span>Weiterer Abschnitt</span>
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setPendingPhoto((prev) =>
                  prev ? { ...prev, rotation: ((prev.rotation + 90) % 360) as QuarterTurn } : null
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white hover:bg-white/10"
            >
              <RotateCw className="h-3.5 w-3.5" />
              Um 90° drehen ({pendingPhoto.rotation}°)
            </button>
            <input
              type="text"
              value={pendingPhoto.storeHint}
              onChange={(ev) =>
                setPendingPhoto((prev) => (prev ? { ...prev, storeHint: ev.target.value } : null))
              }
              placeholder="Markt optional (z. B. Rewe)"
              className="min-w-[170px] flex-1 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-white placeholder:text-white/35 focus:border-rose-400/60 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handleSubmitPendingPhoto()}
              disabled={Boolean(busyMessage)}
              className="rounded-xl bg-[#b44c77] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#c55986] disabled:opacity-50"
            >
              {pendingPhoto.files.length > 1
                ? `Alle ${pendingPhoto.files.length} Teile als 1 Bon auslesen`
                : 'Jetzt auslesen'}
            </button>
          </div>
        </div>
      )}

      {/* Paste eBon Text Composer */}
      {showTextBox && (
        <div className="rounded-2xl border border-white/15 bg-[#1e141d] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-white">eBon-Text einfügen</span>
            <button
              type="button"
              onClick={() => setShowTextBox(false)}
              className="rounded-lg p-1 text-white/55 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <input
            type="text"
            value={textStoreHint}
            onChange={(ev) => setTextStoreHint(ev.target.value)}
            placeholder="Markt optional (z. B. Edeka, Lidl, Aldi Süd)"
            className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white placeholder:text-white/35 focus:border-rose-400/60 focus:outline-none"
          />
          <textarea
            value={rawTextInput}
            onChange={(ev) => setRawTextInput(ev.target.value)}
            rows={6}
            placeholder={'Beispiel:\nREWE\nVollmilch 1L   1,29 B\nBio Bananen    1,99 B\nSUMME EUR      3,28'}
            className="w-full rounded-xl border border-white/10 bg-black/30 p-3 font-mono text-xs text-white placeholder:text-white/35 focus:border-rose-400/60 focus:outline-none"
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleSubmitText()}
              disabled={Boolean(busyMessage)}
              className="rounded-xl bg-[#b44c77] px-4 py-2 text-sm font-semibold text-white hover:bg-[#c55986] disabled:opacity-50"
            >
              Auswerten & prüfen
            </button>
          </div>
        </div>
      )}

      {/* Status / Feedback */}
      {busyMessage && (
        <div className="flex items-center gap-2.5 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-3 text-sm text-white/90">
          <Loader2 className="h-4 w-4 animate-spin text-rose-300" />
          <span>{busyMessage}</span>
        </div>
      )}
      {feedback && !busyMessage && (
        <div
          className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            feedback.kind === 'ok'
              ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-100'
              : 'border-rose-400/35 bg-rose-500/10 text-rose-100'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="rounded p-0.5 opacity-70 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Queue List */}
      {entries.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.02] px-6 py-12 text-center">
          <p className="text-sm font-medium text-white/75">Deine Scan-Inbox ist leer.</p>
          <p className="mt-1 text-xs text-white/45">
            Lade einen PDF-eBon, ein Bon-Foto oder füge einen eBon-Text ein — jeder Eintrag kann vor dem Übernehmen sauber geprüft werden.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {entries.map((entry) => {
            const isReceipt = entry.scanType === 'receipt';
            const totalEur =
              entry.scanType === 'flyer'
                ? entry.offers.reduce((s, o) => s + o.price, 0)
                : entry.cookingTotalEur + entry.snacksTotalEur + entry.otherFoodTotalEur;
            const checksum = isReceipt ? computeChecksumSummary(entry) : null;

            return (
              <div
                key={entry.id}
                className="overflow-hidden rounded-2xl border border-white/10 bg-[#1a1219]"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 px-4 py-3.5">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-serif text-lg font-semibold text-white">
                        {entry.sourceLabel || 'Unbekannter Markt'}
                      </span>
                      {isReceipt && checksum && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                            checksum.status === 'matched'
                              ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                              : checksum.status === 'mismatch'
                                ? 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                                : 'border-white/15 bg-white/5 text-white/65'
                          }`}
                        >
                          {checksum.status === 'matched' ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <AlertTriangle className="h-3 w-3" />
                          )}
                          {checksum.status === 'matched'
                            ? 'Summe stimmt'
                            : checksum.status === 'mismatch'
                              ? `Abweichung ${checksum.diffEur > 0 ? '+' : ''}${checksum.diffEur
                                  .toFixed(2)
                                  .replace('.', ',')} €`
                              : 'Summe prüfen'}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-white/55">
                      {formatEngineLabel(entry.ocrEngine)}
                      {entry.receiptDate ? ` · Bon vom ${entry.receiptDate}` : entry.createdAt ? ` · ${entry.createdAt.slice(0, 16)}` : ''}
                      {entry.excludedNote ? ` · ${entry.excludedNote}` : ''}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-base font-semibold tabular-nums text-white">
                      {formatEur(totalEur)}
                    </div>
                    <div className="text-[11px] text-white/50">
                      {entry.scanType === 'flyer'
                        ? `${entry.offers.length} Angebote`
                        : `${entry.items.length} Positionen`}
                    </div>
                  </div>
                </div>

                {/* Clickable item rows open ReceiptReviewModal directly focused on that item */}
                {entry.scanType !== 'flyer' && entry.items.length > 0 && (
                  <div className="divide-y divide-white/[0.06]">
                    {entry.items.slice(0, 12).map((item, idx) => (
                      <button
                        key={`${entry.id}-${idx}`}
                        type="button"
                        onClick={() => setReviewState({ entryId: entry.id, focusIndex: idx })}
                        className="flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-sm transition hover:bg-white/[0.05]"
                      >
                        <span className="min-w-0 flex-1 truncate text-white/90">
                          {item.name}
                          <span className="ml-2 text-xs text-white/45">{item.amount}</span>
                        </span>
                        <span className="shrink-0 tabular-nums text-white/80">
                          {formatEur(item.priceEur)}
                        </span>
                      </button>
                    ))}
                    {entry.items.length > 12 && (
                      <button
                        type="button"
                        onClick={() => setReviewState({ entryId: entry.id, focusIndex: 0 })}
                        className="w-full px-4 py-2 text-center text-xs text-rose-200 hover:bg-white/[0.04]"
                      >
                        Alle {entry.items.length} Positionen öffnen …
                      </button>
                    )}
                  </div>
                )}

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/10 bg-black/25 px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => onDiscardScan(entry.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-white/65 hover:bg-rose-500/15 hover:text-rose-200"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Verwerfen
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewState({ entryId: entry.id, focusIndex: null })}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/10"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Prüfen & bearbeiten
                  </button>
                  <button
                    type="button"
                    onClick={() => onCommitScan(entry)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#b44c77] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#c55986]"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Übernehmen
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Review Modal */}
      {activeReviewEntry && (
        <ReceiptReviewModal
          entry={activeReviewEntry}
          selectedStores={selectedStores}
          initialFocusIndex={reviewState?.focusIndex ?? null}
          onClose={() => setReviewState(null)}
          onSaveDraft={handleSaveDraft}
          onCommit={handleCommitFromModal}
        />
      )}

      {/* Barcode Modal */}
      {showBarcodeModal && onAddFromBarcode && onLookupBarcode && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            open={showBarcodeModal}
            mode="add"
            allowCamera={isRealPhoneDevice}
            serverMode={serverMode}
            allowExternalLookup={allowExternalBarcodeLookup}
            selectedStores={selectedStores}
            inventoryItems={inventory}
            onClose={() => setShowBarcodeModal(false)}
            onLookupBarcode={onLookupBarcode}
            onConfirm={async (payload) => {
              await onAddFromBarcode(payload);
              setShowBarcodeModal(false);
            }}
          />
        </Suspense>
      )}
    </div>
  );
});

InboxTab.displayName = 'InboxTab';
