import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { Camera, Check, ImagePlus, Minus, PackageOpen, Plus, RotateCw, ScanBarcode, Search, StopCircle, X } from 'lucide-react';
import { EXPANDED_STORE_CATALOG, STORAGE_LOCATIONS } from '../lib/catalogs';
import {
  DEFAULT_STORES,
  INVENTORY_CATEGORIES,
  detectContainerKind,
  formatExpiryLabel,
  resolveIngredientIconKey,
  sanitizeAmountLabel,
  sanitizeProductName,
} from '../lib/domain';
import {
  buildPortraitCameraConstraints,
  getRotatedVideoClass,
  normalizeAndRotateImageFile,
  rotateClockwise,
  snapshotVideoToCanvas,
} from '../lib/imageOrientation';
import { formatPhotoSourceLabel, normalizeEan, readFileAsDataUrl } from '../lib/localCatalog';
import { isRealMobilePhoneDevice } from '../lib/deviceCapabilities';
import { computeStockMetrics, suggestShelfLifeProfile } from '../lib/stock';
import type {
  BarcodeLookupResult,
  InventoryCategory,
  InventoryItem,
  QuarterTurn,
  StorageLocation,
} from '../lib/types';
import { ProductGlyph } from './ProductGlyph';

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

type BarcodeDetectorCtor = new (options: { formats: string[] }) => BarcodeDetectorLike;

export interface BarcodeConfirmPayload {
  ean: string;
  name: string;
  brand: string;
  quantityLabel: string;
  category: InventoryCategory;
  store: string;
  storageLocation: StorageLocation | '';
  shelfLifeDays: number;
  imageUrl: string;
  imageSource: string;
  uploadedFile: File | null;
  quickAction?: 'add' | 'consume_one' | 'open_pack';
  existingItemId?: string;
}

interface BarcodeScannerModalProps {
  open: boolean;
  mode: 'add' | 'link';
  serverMode: boolean;
  allowExternalLookup?: boolean;
  /** Live camera & capture buttons are enabled exclusively in phone mode. */
  allowCamera?: boolean;
  selectedStores?: string[];
  inventoryItems?: InventoryItem[];
  initialEan?: string;
  initialItemName?: string;
  onClose: () => void;
  onLookupBarcode: (ean: string) => Promise<BarcodeLookupResult>;
  onConfirm: (payload: BarcodeConfirmPayload) => Promise<void>;
}

const SUPPORTED_ZXING_FORMATS = [
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.CODE_128,
];

function createZxingReader(): BrowserMultiFormatReader {
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, SUPPORTED_ZXING_FORMATS);
  return new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 220 });
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  open,
  mode,
  serverMode,
  allowExternalLookup = true,
  allowCamera = isRealMobilePhoneDevice(),
  selectedStores = DEFAULT_STORES,
  inventoryItems = [],
  initialEan = '',
  initialItemName = '',
  onClose,
  onLookupBarcode,
  onConfirm,
}) => {
  const [eanInput, setEanInput] = useState(initialEan);
  const [scanning, setScanning] = useState(false);
  const [rotation, setRotation] = useState<QuarterTurn>(0);
  const rotationRef = useRef<QuarterTurn>(0);
  rotationRef.current = rotation;
  const [cameraError, setCameraError] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [result, setResult] = useState<BarcodeLookupResult | null>(null);

  // Editable product fields after lookup
  const [name, setName] = useState(initialItemName);
  const [brand, setBrand] = useState('');
  const [quantityLabel, setQuantityLabel] = useState('');
  const [category, setCategory] = useState<InventoryCategory>('Trocken & Konserven');
  const [store, setStore] = useState('');
  const [storageLocation, setStorageLocation] = useState<StorageLocation | ''>('');
  const storageLocationRef = useRef<StorageLocation | ''>('');
  storageLocationRef.current = storageLocation;
  const [shelfLifeDays, setShelfLifeDays] = useState('14');
  const [imageUrl, setImageUrl] = useState('');
  const [imageSource, setImageSource] = useState('manual');
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [batchMode, setBatchMode] = useState(false);
  const [batchHistory, setBatchHistory] = useState<
    Array<{ ean: string; name: string; action: 'add' | 'consume_one' | 'open_pack' }>
  >([]);
  const [batchNotice, setBatchNotice] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const zxingControlsRef = useRef<IScannerControls | null>(null);
  const rafRef = useRef<number | null>(null);
  const activeScanTokenRef = useRef(0);

  const storeSuggestions = useMemo(
    () => Array.from(new Set([...selectedStores, ...EXPANDED_STORE_CATALOG])),
    [selectedStores]
  );

  const matchedInventoryItem = useMemo(() => {
    if (mode !== 'add' || inventoryItems.length === 0) return null;
    const cleanEan = normalizeEan(result?.ean || eanInput);
    if (cleanEan) {
      const byBarcode = inventoryItems.find((it) => normalizeEan(it.barcode ?? '') === cleanEan);
      if (byBarcode) return byBarcode;
    }
    const qName = (name || result?.name || '').trim().toLowerCase();
    if (qName.length >= 3) {
      return (
        inventoryItems.find((it) => it.name.trim().toLowerCase() === qName) ??
        inventoryItems.find(
          (it) => it.name.trim().toLowerCase().includes(qName) || qName.includes(it.name.trim().toLowerCase())
        ) ??
        null
      );
    }
    return null;
  }, [mode, inventoryItems, result, eanInput, name]);

  const isSecure = typeof window === 'undefined' ? true : window.isSecureContext;

  const stopCamera = useCallback(() => {
    activeScanTokenRef.current += 1;
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (zxingControlsRef.current) {
      try {
        zxingControlsRef.current.stop();
      } catch {
        // Ignore teardown errors
      }
      zxingControlsRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setScanning(false);
  }, []);

  const runLookup = useCallback(
    async (raw: string) => {
      const clean = normalizeEan(raw);
      if (!clean) {
        setLookupError('Bitte einen gültigen Barcode mit 8 bis 14 Ziffern eingeben oder scannen.');
        return;
      }
      setEanInput(clean);
      setLookingUp(true);
      setLookupError('');
      setSaveError('');
      try {
        const res = await onLookupBarcode(clean);
        setResult(res);
        setUploadedFile(null);
        if (res.found) {
          const cleanFoundName = sanitizeProductName(res.name) || res.name;
          setName(mode === 'link' && initialItemName && !cleanFoundName ? initialItemName : cleanFoundName);
          setBrand(res.brand || '');
          setQuantityLabel(sanitizeAmountLabel(res.quantity || '', cleanFoundName));
          setCategory(res.category || 'Trocken & Konserven');
          setStore(res.store || '');
          const suggested = suggestShelfLifeProfile(
            cleanFoundName,
            res.category || 'Trocken & Konserven',
            'auto',
            storageLocationRef.current || undefined
          );
          setShelfLifeDays(String(res.shelfLifeDays && res.shelfLifeDays !== 14 ? res.shelfLifeDays : suggested.shelfLifeDays));
          setImageUrl(res.imageUrl || '');
          setImageSource(res.source === 'none' ? 'manual' : res.source);
        } else {
          setName(mode === 'link' ? initialItemName : '');
          setBrand('');
          setQuantityLabel('');
          setCategory('Trocken & Konserven');
          setStore('');
          setShelfLifeDays('240');
          setImageUrl('');
          setImageSource('manual');
        }
      } catch (err) {
        setLookupError(err instanceof Error ? err.message : 'Barcode-Abfrage fehlgeschlagen.');
      } finally {
        setLookingUp(false);
      }
    },
    [initialItemName, mode, onLookupBarcode]
  );

  useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }
    setEanInput(initialEan);
    setCameraError('');
    setLookupError('');
    setSaveError('');
    setResult(null);
    setName(initialItemName);
    setBrand('');
    setQuantityLabel('');
    setCategory('Trocken & Konserven');
    setStore('');
    setStorageLocation('');
    setShelfLifeDays('14');
    setImageUrl('');
    setImageSource('manual');
    setUploadedFile(null);
    setBatchHistory([]);
    setBatchNotice('');
    if (normalizeEan(initialEan)) {
      void runLookup(initialEan);
    }
  }, [open, initialEan, initialItemName, runLookup, stopCamera]);

  useEffect(() => () => stopCamera(), [stopCamera]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        stopCamera();
        onClose();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, stopCamera]);

  async function startCamera() {
    if (!allowCamera) return;
    stopCamera();
    setCameraError('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Live-Kamera ist in diesem Browser nicht verfügbar. Nutze „Barcode-Foto“ oder tippe die Nummer ein.'
      );
      return;
    }
    const token = activeScanTokenRef.current;
    setScanning(true);

    // Wait a frame so the <video> element is mounted
    await new Promise((r) => window.requestAnimationFrame(r));
    if (token !== activeScanTokenRef.current || !videoRef.current) {
      setScanning(false);
      return;
    }

    const constraints = buildPortraitCameraConstraints();
    const NativeDetector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;

    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (token !== activeScanTokenRef.current || !videoRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();

      const nativeDetector =
        typeof NativeDetector === 'function'
          ? new NativeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] })
          : null;
      const zxingReader = nativeDetector ? null : createZxingReader();
      let frameIndex = 0;

      const tick = async () => {
        if (token !== activeScanTokenRef.current || !videoRef.current) return;
        const videoEl = videoRef.current;
        if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
          // Alternate the user's chosen upright rotation with a 90° quarter-turn so
          // both horizontal and vertical barcodes decode smoothly while holding the phone upright.
          const baseRot = rotationRef.current;
          const probeRot: QuarterTurn = frameIndex % 3 === 2 ? rotateClockwise(baseRot) : baseRot;
          frameIndex += 1;
          try {
            let hit = '';
            if (nativeDetector) {
              const source: ImageBitmapSource =
                probeRot === 0 ? videoEl : (snapshotVideoToCanvas(videoEl, probeRot, 960) ?? videoEl);
              const found = await nativeDetector.detect(source);
              hit = found.map((b) => normalizeEan(b.rawValue)).find(Boolean) ?? '';
            } else if (zxingReader) {
              const canvas = snapshotVideoToCanvas(videoEl, probeRot, 960);
              if (canvas) {
                const decoded = zxingReader.decodeFromCanvas(canvas);
                hit = normalizeEan(decoded.getText());
              }
            }
            if (hit) {
              stopCamera();
              void runLookup(hit);
              return;
            }
          } catch {
            // Expected when no barcode is present in the current frame
          }
        }
        window.setTimeout(() => {
          if (token === activeScanTokenRef.current) {
            rafRef.current = window.requestAnimationFrame(() => {
              void tick();
            });
          }
        }, nativeDetector ? 120 : 240);
      };

      rafRef.current = window.requestAnimationFrame(() => {
        void tick();
      });
    } catch (err) {
      stopCamera();
      const msg = err instanceof Error ? err.message : '';
      if (!isSecure) {
        setCameraError(
          'Live-Kamera erfordert HTTPS. Über lokales HTTP funktioniert „Barcode-Foto“ oder die direkte EAN-Eingabe.'
        );
      } else if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('denied')) {
        setCameraError('Kamerazugriff abgelehnt. Bitte Berechtigung erlauben oder „Barcode-Foto“ nutzen.');
      } else {
        setCameraError('Kamera konnte nicht gestartet werden. Nutze „Barcode-Foto“ oder tippe den EAN-Code ein.');
      }
    }
  }

  async function handleDecodeBarcodeImage(file: File | undefined) {
    if (!file) return;
    stopCamera();
    setCameraError('');
    setLookupError('');
    const tries: QuarterTurn[] = [rotation, rotateClockwise(rotation)];
    const NativeDetector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;

    for (const deg of tries) {
      const normalized = await normalizeAndRotateImageFile(file, deg, 1600, 0.92);
      try {
        if (typeof NativeDetector === 'function' && typeof createImageBitmap === 'function') {
          try {
            const bitmap = await createImageBitmap(normalized.file);
            try {
              const detector = new NativeDetector({
                formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'],
              });
              const hits = await detector.detect(bitmap);
              const code = hits.map((b) => normalizeEan(b.rawValue)).find(Boolean);
              if (code) {
                await runLookup(code);
                return;
              }
            } finally {
              bitmap.close();
            }
          } catch {
            // Fall back to ZXing image decoder
          }
        }
        const reader = createZxingReader();
        const decoded = await reader.decodeFromImageUrl(normalized.previewUrl);
        const code = normalizeEan(decoded.getText());
        if (code) {
          await runLookup(code);
          return;
        }
      } catch {
        // Try next quarter turn
      } finally {
        URL.revokeObjectURL(normalized.previewUrl);
      }
    }
    setCameraError('Kein Barcode im Foto erkannt. Bitte scharf von oben aufnehmen oder die Ziffern eingeben.');
  }

  async function handlePickProductPhoto(file: File | undefined) {
    if (!file) return;
    try {
      const preview = await readFileAsDataUrl(file);
      setUploadedFile(file);
      setImageUrl(preview);
      setImageSource('manual');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Foto konnte nicht gelesen werden.');
    }
  }

  async function submitWithAction(quickAction: 'add' | 'consume_one' | 'open_pack' = 'add') {
    const cleanName = name.trim();
    const cleanEan = normalizeEan(eanInput);
    if (quickAction === 'add' && !cleanEan) {
      setSaveError('Bitte zuerst einen gültigen EAN-Barcode (8–14 Ziffern) prüfen.');
      return;
    }
    if (quickAction === 'add' && mode === 'add' && !cleanName) {
      setSaveError('Bitte einen Produktnamen eingeben.');
      return;
    }
    const wasLiveCameraActive = scanning || Boolean(streamRef.current);
    setSaving(true);
    setSaveError('');
    const resolvedName = cleanName || matchedInventoryItem?.name || initialItemName;
    try {
      await onConfirm({
        ean: cleanEan,
        name: resolvedName,
        brand: brand.trim(),
        quantityLabel: quantityLabel.trim(),
        category,
        store: store.trim(),
        storageLocation,
        shelfLifeDays: Math.max(1, Math.min(1825, Number.parseInt(shelfLifeDays, 10) || 14)),
        imageUrl: result?.rawImagePath || imageUrl,
        imageSource,
        uploadedFile,
        quickAction,
        existingItemId: matchedInventoryItem?.id,
      });

      if (batchMode && mode === 'add') {
        setBatchHistory((prev) => [{ ean: cleanEan, name: resolvedName, action: quickAction }, ...prev]);
        setBatchNotice(
          quickAction === 'consume_one'
            ? `${resolvedName}: 1 Einheit verbraucht — bereit für den nächsten Barcode.`
            : quickAction === 'open_pack'
              ? `${resolvedName}: als angebrochen gespeichert — bereit für den nächsten Barcode.`
              : `${resolvedName} im Vorrat gespeichert — bereit für den nächsten Barcode.`
        );
        setResult(null);
        setEanInput('');
        setName('');
        setBrand('');
        setQuantityLabel('');
        setImageUrl('');
        setUploadedFile(null);
        setLookupError('');
        if (wasLiveCameraActive && allowCamera && isSecure) {
          void startCamera();
        }
        return;
      }

      stopCamera();
      onClose();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await submitWithAction('add');
  }

  if (!open) return null;

  const detectedPkg = detectContainerKind(`${name} ${quantityLabel}`, true);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="barcode-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopCamera();
          onClose();
        }
      }}
    >
      <div className="w-full max-w-xl rounded-2xl bg-[#1D1620] border border-[#F5EFF3]/15 shadow-2xl overflow-hidden my-auto">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#F5EFF3]/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <ScanBarcode className="w-5 h-5 text-[#DE6B9C] shrink-0" />
            <div className="min-w-0">
              <h2 id="barcode-modal-title" className="text-base font-semibold text-[#F5EFF3] truncate">
                {mode === 'link' ? `Barcode verknüpfen — ${initialItemName}` : 'Produkt per Barcode erfassen'}
              </h2>
              <p className="text-xs text-[#A896A3]">
                {serverMode || allowExternalLookup
                  ? 'Prüft zuerst deinen Katalog, danach Open Food, Beauty & Products Facts.'
                  : 'Strikter Lokalmodus: sucht nur im lokalen Katalog (z. B. 8801043015653 oder 8853662056173).'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Barcode-Scanner schließen"
            className="w-8 h-8 rounded-lg border border-[#F5EFF3]/12 inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {mode === 'add' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#161119] border border-[#F5EFF3]/10 px-3 py-2">
              <div className="min-w-0">
                <span className="text-xs font-medium text-[#F5EFF3]">Serien-Scan (Stapelmodus)</span>
                <p className="text-[11px] text-[#A896A3]">
                  Lässt den Scanner nach dem Speichern für mehrere Artikel offen.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={batchMode}
                onClick={() => {
                  setBatchMode((v) => !v);
                  setBatchNotice('');
                }}
                className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold transition-colors ${
                  batchMode
                    ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                    : 'bg-[#241B28] border-[#F5EFF3]/15 text-[#CFC1CB]'
                }`}
              >
                {batchMode ? `Aktiv · ${batchHistory.length} erfasst` : 'Aus'}
              </button>
            </div>
          )}

          {batchNotice && (
            <div role="status" className="rounded-xl bg-[#6EC494]/12 border border-[#6EC494]/35 px-3 py-2 text-xs text-[#6EC494] flex items-center justify-between gap-2">
              <span className="truncate">{batchNotice}</span>
              <span className="tabular-nums shrink-0 font-semibold">{batchHistory.length}×</span>
            </div>
          )}

          {/* Scan actions & manual EAN entry */}
          {!allowCamera && (
            <div className="rounded-xl border border-[#C94B82]/30 bg-[#6D214F]/18 px-3.5 py-2.5 text-xs text-[#E8DCE4] leading-relaxed">
              <strong className="font-semibold text-[#F5EFF3]">Kamera-Scan nur auf dem Handy:</strong>{' '}
              Öffne SparKüche auf deinem Smartphone, um Barcodes live zu scannen. Am PC kannst du hier ein gespeichertes Barcode-Foto hochladen oder die EAN-Nummer eintippen.
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {allowCamera && (
              <>
                {scanning ? (
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="h-11 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3]"
                  >
                    <StopCircle className="w-4 h-4" />
                    Stoppen
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    className="h-11 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3]"
                  >
                    <Camera className="w-4 h-4" />
                    Live scannen
                  </button>
                )}
              </>
            )}
            <label className="h-11 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] cursor-pointer">
              <ImagePlus className="w-3.5 h-3.5 text-[#DE6B9C]" />
              Barcode-Foto
              <input
                type="file"
                accept="image/*"
                {...(allowCamera ? { capture: 'environment' as const } : {})}
                className="sr-only"
                onChange={(e) => {
                  void handleDecodeBarcodeImage(e.target.files?.[0]);
                  e.currentTarget.value = '';
                }}
              />
            </label>
            <div className="flex-1 min-w-[180px] flex items-center gap-1.5">
              <label htmlFor="barcode-ean-input" className="sr-only">
                EAN-Nummer eingeben
              </label>
              <input
                id="barcode-ean-input"
                type="text"
                inputMode="numeric"
                value={eanInput}
                onChange={(e) => setEanInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void runLookup(eanInput);
                  }
                }}
                placeholder="EAN / Barcode (8–14 Ziffern) …"
                className="flex-1 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 px-3 text-xs text-[#F5EFF3] tabular-nums"
              />
              <button
                type="button"
                disabled={lookingUp}
                onClick={() => void runLookup(eanInput)}
                className="h-9 px-3 inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/60 disabled:opacity-60 text-xs font-medium text-[#F5EFF3]"
              >
                <Search className="w-3.5 h-3.5" />
                {lookingUp ? 'Prüfe …' : 'Prüfen'}
              </button>
            </div>
          </div>

          {!serverMode && !result && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#A896A3]">
              <span>Beispiele:</span>
              {[
                ['8801043015653', 'Shin Ramyun'],
                ['8853662056173', 'Sriracha'],
                ['8801052041148', 'Kimchi'],
                ['7394376616501', 'Oatly'],
              ].map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => void runLookup(code)}
                  className="px-2 py-0.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/10 hover:border-[#C94B82]/45 text-[#CFC1CB] hover:text-[#F5EFF3]"
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {scanning && (
            <div className="relative rounded-xl overflow-hidden bg-black border border-[#C94B82]/45 aspect-[3/4] max-h-[52svh] max-w-[340px] mx-auto">
              <video
                ref={videoRef}
                muted
                playsInline
                className={`w-full h-full object-cover transition-transform duration-150 ${getRotatedVideoClass(rotation)}`}
              />
              <div className="pointer-events-none absolute inset-x-8 top-1/2 -translate-y-1/2 h-0.5 bg-[#DE6B9C]/90" />
              <div className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-2">
                <span className="px-2.5 py-1.5 rounded-md bg-black/70 text-[11px] text-[#F5EFF3]">
                  Hochkant halten — quer &amp; längs erkannt
                </span>
                <button
                  type="button"
                  onClick={() => setRotation((prev) => rotateClockwise(prev))}
                  aria-label="Kamerabild um 90 Grad drehen"
                  className="h-11 px-3 rounded-lg bg-black/75 border border-[#F5EFF3]/20 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5 shrink-0"
                >
                  <RotateCw className="w-3.5 h-3.5 text-[#DE6B9C]" />
                  <span className="tabular-nums">{rotation}°</span>
                </button>
              </div>
            </div>
          )}

          {cameraError && (
            <p role="alert" className="text-xs text-[#E4B45C]">
              {cameraError}
            </p>
          )}
          {lookupError && (
            <p role="alert" className="text-xs text-[#E66A6A]">
              {lookupError}
            </p>
          )}

          {result && (
            <form onSubmit={(e) => void handleSubmit(e)} className="pt-3 border-t border-[#F5EFF3]/10 space-y-4">
              <div className="flex items-start gap-3.5">
                {imageUrl ? (
                  <div className="w-16 h-16 rounded-xl bg-[#372E38] border border-[#F5EFF3]/12 overflow-hidden shrink-0 flex items-center justify-center">
                    <img
                      src={imageUrl}
                      alt={name || result.ean}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  </div>
                ) : (
                  <ProductGlyph
                    iconKey={resolveIngredientIconKey(name || initialItemName)}
                    label={name || initialItemName || 'Produkt'}
                    amount={quantityLabel}
                    size="md"
                  />
                )}
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 rounded-md border ${
                        result.found
                          ? 'bg-[#6EC494]/12 border-[#6EC494]/35 text-[#6EC494]'
                          : 'bg-[#E4B45C]/12 border-[#E4B45C]/35 text-[#E4B45C]'
                      }`}
                    >
                      {result.found ? formatPhotoSourceLabel(result.source) : 'Noch nicht bekannt'}
                    </span>
                    <span className="text-[11px] text-[#A896A3] tabular-nums">EAN {result.ean}</span>
                  </div>
                  <p className="text-xs text-[#CFC1CB]">
                    {result.found
                      ? 'Daten & Foto prüfen — beim Speichern merkt sich dein lokaler Katalog dieses Produkt dauerhaft.'
                      : 'Einmal anlegen und optional abfotografieren — beim nächsten Scan wird es sofort erkannt.'}
                  </p>
                  <div className="pt-1 flex flex-wrap items-center gap-2">
                    {allowCamera && (
                      <label className="h-9 px-3 inline-flex items-center gap-1.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-[11px] font-medium text-[#F5EFF3] cursor-pointer">
                        <Camera className="w-3.5 h-3.5 text-[#DE6B9C]" />
                        {imageUrl ? 'Foto ersetzen' : 'Packung fotografieren'}
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          className="sr-only"
                          onChange={(e) => {
                            void handlePickProductPhoto(e.target.files?.[0]);
                            e.currentTarget.value = '';
                          }}
                        />
                      </label>
                    )}
                    {imageUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setImageUrl('');
                          setUploadedFile(null);
                          setImageSource('manual');
                        }}
                        className="h-8 px-2 text-[11px] text-[#A896A3] hover:text-[#F5EFF3]"
                      >
                        Studio-Foto nutzen
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {mode === 'add' && matchedInventoryItem && (
                <div className="rounded-xl bg-[#161119] border border-[#C94B82]/35 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#F5EFF3] truncate">
                        Bereits im Vorrat: {matchedInventoryItem.name}
                      </p>
                      <p className="text-[11px] text-[#A896A3] tabular-nums">
                        {(() => {
                          const m = computeStockMetrics(matchedInventoryItem);
                          const todayIso = new Date().toISOString().slice(0, 10);
                          const exp = formatExpiryLabel(m.effectiveExpiry || matchedInventoryItem.expiresAt, todayIso);
                          const openTxt = m.openCount > 0 ? ` · ${m.openCount} angebrochen` : '';
                          return `${m.compactLabel}${openTxt} · ${exp.text}`;
                        })()}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void submitWithAction('consume_one')}
                      className="min-h-[44px] px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#E66A6A]/60 text-xs font-medium text-[#F5EFF3] inline-flex items-center justify-center gap-1 disabled:opacity-60"
                    >
                      <Minus className="w-3.5 h-3.5 text-[#E66A6A]" />
                      <span>Verbrauchen</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void submitWithAction('open_pack')}
                      className="min-h-[44px] px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#E4B45C]/60 text-xs font-medium text-[#F5EFF3] inline-flex items-center justify-center gap-1 disabled:opacity-60"
                    >
                      <PackageOpen className="w-3.5 h-3.5 text-[#E4B45C]" />
                      <span>Anbruch</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void submitWithAction('add')}
                      className="min-h-[44px] px-2.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center justify-center gap-1 disabled:opacity-60"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>+1 Einlagern</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label htmlFor="bc-name" className="block text-[11px] text-[#CFC1CB] mb-1">
                    Produktname
                  </label>
                  <input
                    id="bc-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="z. B. Nongshim Shin Ramyun"
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3]"
                  />
                </div>
                <div>
                  <label htmlFor="bc-brand" className="block text-[11px] text-[#CFC1CB] mb-1">
                    Marke
                  </label>
                  <input
                    id="bc-brand"
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="z. B. Go Asia, Rewe, Kikkoman"
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3]"
                  />
                </div>
                <div>
                  <label htmlFor="bc-qty" className="block text-[11px] text-[#CFC1CB] mb-1">
                    Packungsgröße
                  </label>
                  <input
                    id="bc-qty"
                    type="text"
                    value={quantityLabel}
                    onChange={(e) => setQuantityLabel(e.target.value)}
                    placeholder="z. B. 500 g, 455 ml"
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3]"
                  />
                </div>
                <div>
                  <label htmlFor="bc-category" className="block text-[11px] text-[#CFC1CB] mb-1">
                    Kategorie
                  </label>
                  <select
                    id="bc-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as InventoryCategory)}
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                  >
                    {INVENTORY_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="bc-store" className="block text-[11px] text-[#CFC1CB] mb-1">
                    Markt (optional)
                  </label>
                  <input
                    id="bc-store"
                    type="text"
                    list="barcode-store-suggestions"
                    value={store}
                    onChange={(e) => setStore(e.target.value)}
                    placeholder="z. B. Go Asia, Rewe, Lidl"
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3]"
                  />
                  <datalist id="barcode-store-suggestions">
                    {storeSuggestions.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>
                {mode === 'add' && (
                  <>
                    <div>
                      <label htmlFor="bc-location" className="block text-[11px] text-[#CFC1CB] mb-1">
                        Lagerort (optional)
                      </label>
                      <select
                        id="bc-location"
                        value={storageLocation}
                        onChange={(e) => setStorageLocation(e.target.value as StorageLocation | '')}
                        className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                      >
                        <option value="">Kein Lagerort</option>
                        {STORAGE_LOCATIONS.map((loc) => (
                          <option key={loc} value={loc}>
                            {loc}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="bc-days" className="block text-[11px] text-[#CFC1CB] mb-1">
                        Haltbarkeit (Tage){detectedPkg ? ` · ${detectedPkg}` : ''}
                      </label>
                      <input
                        id="bc-days"
                        type="number"
                        min={1}
                        max={1825}
                        value={shelfLifeDays}
                        onChange={(e) => setShelfLifeDays(e.target.value)}
                        className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3] tabular-nums"
                      />
                    </div>
                  </>
                )}
              </div>

              {saveError && (
                <p role="alert" className="text-xs text-[#E66A6A]">
                  {saveError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#F5EFF3]/10">
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    onClose();
                  }}
                  className="h-9 px-3 rounded-lg border border-[#F5EFF3]/12 text-xs text-[#CFC1CB] hover:text-[#F5EFF3]"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 px-4 inline-flex items-center gap-1.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3]"
                >
                  <Check className="w-3.5 h-3.5" />
                  {saving
                    ? 'Speichere …'
                    : mode === 'link'
                      ? 'Barcode & Foto übernehmen'
                      : 'In Vorrat & Katalog speichern'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
