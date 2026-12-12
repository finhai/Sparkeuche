import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChefHat,
  ImagePlus,
  Loader2,
  Monitor,
  RotateCw,
  ScanBarcode,
  Send,
  ShoppingCart,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { ApplianceIdentifyModal } from '../components/ApplianceIdentifyModal';
import { BarcodeScannerModal, type BarcodeConfirmPayload } from '../components/BarcodeScannerModal';
import { DEFAULT_STORES } from '../lib/domain';
import {
  buildPortraitCameraConstraints,
  captureUprightVideoFrame,
  classifyPreviewScan,
  formatDetectedScanLabel,
  getRotatedVideoClass,
  normalizeAndRotateImageFile,
  rotateClockwise,
} from '../lib/imageOrientation';
import { lookupLocalBarcode } from '../lib/localCatalog';
import { SAMPLE_SCANS } from '../lib/seedData';
import { previewIdentifyAppliance } from '../lib/plannerLogic';
import type {
  ApplianceIdentifyResult,
  ApplianceProfile,
  BarcodeLookupResult,
  DetectedScanType,
  PlannedRecipe,
  QuarterTurn,
  ScanUploadResult,
  ScanUploadType,
  ShoppingItem,
  StagedScanEntry,
} from '../lib/types';

type MobileTab = 'camera' | 'shopping' | 'cook';

interface QueuedShot {
  id: string;
  file: File;
  previewUrl: string;
  width: number;
  height: number;
  rotation: QuarterTurn;
  bakedRotation: boolean;
}

interface MobileViewProps {
  inboxCount: number;
  shoppingList: ShoppingItem[];
  activePlanned: PlannedRecipe | null;
  checkedSteps: Record<string, boolean>;
  selectedStores?: string[];
  serverMode?: boolean;
  onUploadScanFiles?: (
    scanType: ScanUploadType,
    files: File[],
    store?: string,
    rotation?: QuarterTurn
  ) => Promise<ScanUploadResult>;
  onStageScan: (entry: StagedScanEntry, taskLabel: string) => void;
  onToggleShopping: (id: string) => void;
  onToggleStep: (key: string) => void;
  onMarkCooked: (planned: PlannedRecipe) => void;
  onSwitchToDesktop: () => void;
  onLookupBarcode?: (ean: string) => Promise<BarcodeLookupResult>;
  onAddFromBarcode?: (payload: BarcodeConfirmPayload) => Promise<void>;
  equipmentKeys?: string[];
  onIdentifyAppliance?: (file: File, rotateDeg: QuarterTurn) => Promise<ApplianceIdentifyResult>;
  onSaveAppliance?: (payload: Omit<ApplianceProfile, 'id' | 'addedAt'>) => Promise<void> | void;
}

const PREVIEW_CYCLE: DetectedScanType[] = ['receipt', 'product', 'flyer'];

export const MobileView: React.FC<MobileViewProps> = ({
  inboxCount,
  shoppingList,
  activePlanned,
  checkedSteps,
  selectedStores,
  serverMode = false,
  onUploadScanFiles,
  onStageScan,
  onToggleShopping,
  onToggleStep,
  onMarkCooked,
  onSwitchToDesktop,
  onLookupBarcode,
  onAddFromBarcode,
  equipmentKeys = [],
  onIdentifyAppliance,
  onSaveAppliance,
}) => {
  const storeOptions = selectedStores && selectedStores.length > 0 ? selectedStores : DEFAULT_STORES;
  const [tab, setTab] = useState<MobileTab>('camera');
  const [storeHint, setStoreHint] = useState('');
  const [rotation, setRotation] = useState<QuarterTurn>(0);
  const [cameraState, setCameraState] = useState<'idle' | 'starting' | 'active' | 'unavailable'>('idle');
  const [cameraHint, setCameraHint] = useState('');
  const [flashActive, setFlashActive] = useState(false);

  const [queue, setQueue] = useState<QueuedShot[]>([]);
  const [selectedShotId, setSelectedShotId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'info' | 'err'; text: string } | null>(null);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [barcodeOpen, setBarcodeOpen] = useState(false);
  const [applianceOpen, setApplianceOpen] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraTokenRef = useRef(0);
  const nativeInputRef = useRef<HTMLInputElement | null>(null);
  const queueRef = useRef<QueuedShot[]>([]);
  queueRef.current = queue;

  const isSecure = typeof window === 'undefined' ? true : window.isSecureContext;
  const openShopping = useMemo(() => shoppingList.filter((s) => !s.checked), [shoppingList]);
  const doneShopping = useMemo(() => shoppingList.filter((s) => s.checked), [shoppingList]);
  const selectedShot = useMemo(
    () => (selectedShotId ? queue.find((q) => q.id === selectedShotId) ?? null : null),
    [queue, selectedShotId]
  );

  const stopCamera = useCallback(() => {
    cameraTokenRef.current += 1;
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
    setCameraState((prev) => (prev === 'active' || prev === 'starting' ? 'idle' : prev));
  }, []);

  const startCamera = useCallback(async () => {
    stopCamera();
    setCameraHint('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || !isSecure) {
      setCameraState('unavailable');
      setCameraHint(
        !isSecure
          ? 'Über lokales HTTP nutzt der Auslöser direkt deine Handy-Kamera.'
          : 'Live-Vorschau nicht verfügbar — der Auslöser öffnet deine Handy-Kamera.'
      );
      return;
    }

    const token = cameraTokenRef.current;
    setCameraState('starting');

    await new Promise((r) => window.requestAnimationFrame(r));
    if (token !== cameraTokenRef.current) return;

    try {
      const stream = await navigator.mediaDevices.getUserMedia(buildPortraitCameraConstraints());
      if (token !== cameraTokenRef.current || !videoRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      setCameraState('active');
    } catch (err) {
      stopCamera();
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      setCameraState('unavailable');
      if (msg.includes('permission') || msg.includes('denied') || msg.includes('notallowed')) {
        setCameraHint('Kamerafreigabe fehlt — tippe auf den Auslöser für ein Foto über die Systemkamera.');
      } else {
        setCameraHint('Live-Vorschau pausiert — tippe unten auf den Auslöser, um direkt zu fotografieren.');
      }
    }
  }, [isSecure, stopCamera]);

  // Keep camera active only on the Camera tab and not covered by a scanner modal
  useEffect(() => {
    if (tab !== 'camera' || barcodeOpen || applianceOpen) {
      stopCamera();
      return;
    }
    if (isSecure && typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)) {
      void startCamera();
    } else {
      setCameraState('unavailable');
      setCameraHint('Über lokales HTTP öffnet der Auslöser direkt die Systemkamera deines Handys.');
    }
    return () => stopCamera();
  }, [tab, barcodeOpen, applianceOpen, isSecure, startCamera, stopCamera]);

  // Re-bind portrait constraints when the phone actually rotates screen orientation
  useEffect(() => {
    if (tab !== 'camera' || cameraState !== 'active') return;
    const onOrientChange = () => {
      void startCamera();
    };
    window.screen?.orientation?.addEventListener?.('change', onOrientChange);
    return () => {
      window.screen?.orientation?.removeEventListener?.('change', onOrientChange);
    };
  }, [tab, cameraState, startCamera]);

  // Revoke object URLs on unmount
  useEffect(() => {
    return () => {
      for (const shot of queueRef.current) {
        URL.revokeObjectURL(shot.previewUrl);
      }
    };
  }, []);

  async function handleCaptureLiveFrame() {
    if (cameraState !== 'active' || !videoRef.current) {
      nativeInputRef.current?.click();
      return;
    }
    setFeedback(null);
    try {
      setFlashActive(true);
      window.setTimeout(() => setFlashActive(false), 140);
      const captured = await captureUprightVideoFrame(videoRef.current, rotation, 1600, 0.88);
      const shot: QueuedShot = {
        id: `shot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        file: captured.file,
        previewUrl: captured.previewUrl,
        width: captured.width,
        height: captured.height,
        rotation: 0,
        bakedRotation: captured.bakedRotation,
      };
      setQueue((prev) => [...prev, shot]);
      setSelectedShotId(null);
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Aufnahme fehlgeschlagen.',
      });
    }
  }

  async function handlePickedFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setFeedback(null);
    const added: QueuedShot[] = [];
    for (const raw of Array.from(files)) {
      const normalized = await normalizeAndRotateImageFile(raw, rotation, 1800, 0.88);
      added.push({
        id: `shot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        file: normalized.file,
        previewUrl: normalized.previewUrl,
        width: normalized.width,
        height: normalized.height,
        rotation: normalized.bakedRotation ? 0 : rotation,
        bakedRotation: normalized.bakedRotation,
      });
    }
    setQueue((prev) => [...prev, ...added]);
    if (cameraState !== 'active' && added.length > 0) {
      setSelectedShotId(added[added.length - 1].id);
    }
  }

  async function handleRotateAction() {
    if (selectedShot) {
      const target = selectedShot;
      if (target.bakedRotation) {
        const rotated = await normalizeAndRotateImageFile(target.file, 90, 1800, 0.88);
        setQueue((prev) =>
          prev.map((q) => {
            if (q.id !== target.id) return q;
            URL.revokeObjectURL(q.previewUrl);
            return {
              ...q,
              file: rotated.file,
              previewUrl: rotated.previewUrl,
              width: rotated.width,
              height: rotated.height,
              rotation: rotated.bakedRotation ? 0 : rotateClockwise(q.rotation),
              bakedRotation: rotated.bakedRotation,
            };
          })
        );
      } else {
        setQueue((prev) =>
          prev.map((q) => (q.id === target.id ? { ...q, rotation: rotateClockwise(q.rotation) } : q))
        );
      }
      return;
    }
    setRotation((prev) => rotateClockwise(prev));
  }

  function removeShot(id: string) {
    setQueue((prev) => {
      const target = prev.find((q) => q.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      const next = prev.filter((q) => q.id !== id);
      if (selectedShotId === id) {
        setSelectedShotId(next.length > 0 && cameraState !== 'active' ? next[next.length - 1].id : null);
      }
      return next;
    });
  }

  function clearQueue() {
    for (const shot of queue) {
      URL.revokeObjectURL(shot.previewUrl);
    }
    setQueue([]);
    setSelectedShotId(null);
  }

  async function handleSendQueue() {
    if (queue.length === 0 || uploading) return;
    setUploading(true);
    setFeedback({ tone: 'info', text: 'Erkenne Motiv und werte Aufnahme aus …' });

    const files = queue.map((q) => q.file);
    const first = queue[0];
    const unbakedRotation: QuarterTurn = queue.every((q) => q.bakedRotation) ? 0 : first.rotation;

    try {
      if (onUploadScanFiles) {
        const res = await onUploadScanFiles('auto', files, storeHint.trim(), unbakedRotation);
        const typeText = formatDetectedScanLabel(res.detectedType);
        const storeSuffix = res.detectedStore ? ` (${res.detectedStore})` : '';
        clearQueue();
        setFeedback({
          tone: 'ok',
          text: `Automatisch erkannt: ${typeText}${storeSuffix} — liegt in deiner Inbox.`,
        });
        return;
      }

      // Preview-mode heuristic classification
      const guessed = classifyPreviewScan(first.file.name, first.width, first.height, storeHint);
      const sample = SAMPLE_SCANS[guessed.scanType]();
      const suffix = files.length > 1 ? ` (+${files.length - 1} weitere)` : '';
      const resolvedStore = guessed.detectedStore || storeOptions[0];
      const entry: StagedScanEntry = {
        ...sample,
        sourceLabel:
          guessed.scanType === 'flyer'
            ? `Prospekt ${resolvedStore} · ${first.file.name}${suffix}`
            : guessed.scanType === 'receipt'
              ? `${resolvedStore} · ${first.file.name}${suffix}`
              : `Vorrat · ${first.file.name}${suffix}`,
        offers:
          guessed.scanType === 'flyer'
            ? sample.offers.map((o) => ({ ...o, store: resolvedStore }))
            : sample.offers,
      };
      onStageScan(entry, `Auto-Scan (${formatDetectedScanLabel(guessed.scanType)})`);
      clearQueue();
      setFeedback({
        tone: 'ok',
        text: `Automatisch erkannt: ${formatDetectedScanLabel(guessed.scanType)}${
          guessed.detectedStore ? ` (${guessed.detectedStore})` : ''
        } — liegt in deiner Inbox.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Upload fehlgeschlagen.',
      });
    } finally {
      setUploading(false);
    }
  }

  function handlePreviewDemoShot() {
    const nextType = PREVIEW_CYCLE[previewIdx % PREVIEW_CYCLE.length];
    setPreviewIdx((i) => i + 1);
    const chosenStore = storeHint.trim() || storeOptions[0];
    const sample = SAMPLE_SCANS[nextType]();
    if (nextType === 'flyer') {
      sample.sourceLabel = `Prospekt ${chosenStore} (Handy-Foto)`;
      sample.offers = sample.offers.map((o) => ({ ...o, store: chosenStore }));
    } else if (nextType === 'receipt') {
      sample.sourceLabel = `${chosenStore} Kassenbon (Handy-Foto)`;
    } else {
      sample.sourceLabel = 'Kühlschrank & Vorrat (Handy-Foto)';
    }
    onStageScan(sample, `Auto-Scan (${formatDetectedScanLabel(nextType)})`);
    setFeedback({
      tone: 'ok',
      text: `Automatisch erkannt: ${formatDetectedScanLabel(nextType)} — liegt in deiner Inbox.`,
    });
  }

  const effectiveBarcodeLookup = useCallback(
    async (ean: string) => {
      if (onLookupBarcode) return onLookupBarcode(ean);
      return lookupLocalBarcode(ean);
    },
    [onLookupBarcode]
  );

  const handleBarcodeConfirm = async (payload: BarcodeConfirmPayload) => {
    if (onAddFromBarcode) {
      await onAddFromBarcode(payload);
    }
    setFeedback({
      tone: 'ok',
      text: `${payload.name} (EAN ${payload.ean}) im Vorrat & Katalog gespeichert.`,
    });
  };

  return (
    <div className="min-h-[100svh] bg-[#120F14] text-[#F5EFF3] pb-24">
      <div className="max-w-md mx-auto px-4 pt-3 space-y-3">
        {/* Compact non-sticky top strip */}
        <header className="flex items-center justify-between gap-2 h-11">
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="font-serif text-xl font-semibold tracking-tight text-[#F5EFF3]">
              SparKüche
            </span>
            {inboxCount > 0 && (
              <span className="text-xs text-[#DE6B9C] tabular-nums">{inboxCount} in Inbox</span>
            )}
          </div>
          <button
            type="button"
            onClick={onSwitchToDesktop}
            className="h-9 px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5 shrink-0"
          >
            <Monitor className="w-3.5 h-3.5" />
            PC-Ansicht
          </button>
        </header>

        {tab === 'camera' && (
          <section className="space-y-3" aria-label="Einhand-Kamera mit automatischer Erkennung">
            <p className="text-xs text-[#CFC1CB] text-center">
              Einfach hochkant fotografieren — Kassenbon, Vorrat oder Prospekt wird automatisch erkannt.
            </p>

            {/* Portrait 3:4 viewfinder optimized for vertical one-handed grip */}
            <div className="relative rounded-2xl overflow-hidden bg-[#161119] border border-[#F5EFF3]/12 aspect-[3/4] max-h-[54svh] w-full">
              {selectedShot ? (
                <img
                  src={selectedShot.previewUrl}
                  alt="Ausgewählte Aufnahme zur Vorschau"
                  referrerPolicy="no-referrer"
                  className={`w-full h-full object-contain bg-black transition-transform duration-150 ${getRotatedVideoClass(selectedShot.rotation)}`}
                />
              ) : (
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  autoPlay
                  className={`w-full h-full object-cover transition-transform duration-150 ${
                    cameraState === 'active' ? 'opacity-100' : 'opacity-0'
                  } ${getRotatedVideoClass(rotation)}`}
                />
              )}

              {/* Subtle viewfinder framing brackets when live */}
              {!selectedShot && cameraState === 'active' && (
                <div className="pointer-events-none absolute inset-6">
                  <span className="absolute top-0 left-0 w-5 h-5 border-t-2 border-l-2 border-[#F5EFF3]/55 rounded-tl-sm" />
                  <span className="absolute top-0 right-0 w-5 h-5 border-t-2 border-r-2 border-[#F5EFF3]/55 rounded-tr-sm" />
                  <span className="absolute bottom-0 left-0 w-5 h-5 border-b-2 border-l-2 border-[#F5EFF3]/55 rounded-bl-sm" />
                  <span className="absolute bottom-0 right-0 w-5 h-5 border-b-2 border-r-2 border-[#F5EFF3]/55 rounded-br-sm" />
                </div>
              )}

              {/* Fallback vertical canvas when live preview cannot run (e.g. plain LAN HTTP) */}
              {!selectedShot && cameraState !== 'active' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center gap-3">
                  <div className="w-14 h-14 rounded-full bg-[#241B28] border border-[#F5EFF3]/12 flex items-center justify-center">
                    {cameraState === 'starting' ? (
                      <Loader2 className="w-6 h-6 text-[#DE6B9C] animate-spin" />
                    ) : (
                      <Camera className="w-6 h-6 text-[#DE6B9C]" />
                    )}
                  </div>
                  <div className="space-y-1 max-w-[240px]">
                    <p className="text-sm font-medium text-[#F5EFF3]">
                      {cameraState === 'starting' ? 'Kamera wird gestartet …' : 'Bereit für deine Aufnahme'}
                    </p>
                    <p className="text-xs text-[#A896A3] leading-relaxed">
                      {cameraHint || 'Halte das Handy bequem hochkant mit einer Hand.'}
                    </p>
                  </div>
                  {cameraState === 'unavailable' && isSecure && (
                    <button
                      type="button"
                      onClick={() => void startCamera()}
                      className="h-10 px-4 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 text-xs font-medium text-[#F5EFF3]"
                    >
                      Erneut verbinden
                    </button>
                  )}
                </div>
              )}

              {/* Gentle shutter flash */}
              {flashActive && <div className="pointer-events-none absolute inset-0 bg-white/60" />}

              {/* Top overlay bar: back-to-live (when inspecting shot) & barcode trigger */}
              <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2">
                {selectedShot ? (
                  <button
                    type="button"
                    onClick={() => setSelectedShotId(null)}
                    className="h-10 px-3 rounded-lg bg-black/70 border border-[#F5EFF3]/20 text-xs font-medium text-[#F5EFF3]"
                  >
                    Zur Kamera
                  </button>
                ) : rotation !== 0 ? (
                  <span className="px-2.5 py-1.5 rounded-md bg-black/70 text-[11px] font-medium text-[#F5EFF3] tabular-nums">
                    Ausrichtung {rotation}°
                  </span>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setApplianceOpen(true)}
                    className="h-10 px-2.5 rounded-lg bg-black/70 border border-[#F5EFF3]/20 hover:border-[#C94B82]/70 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
                  >
                    <Wrench className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    Gerät
                  </button>
                  <button
                    type="button"
                    onClick={() => setBarcodeOpen(true)}
                    className="h-10 px-2.5 rounded-lg bg-black/70 border border-[#F5EFF3]/20 hover:border-[#C94B82]/70 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
                  >
                    <ScanBarcode className="w-4 h-4 text-[#DE6B9C]" />
                    Barcode
                  </button>
                </div>
              </div>
            </div>

            {/* Queued multi-shot vertical thumbnail tray (ideal for long receipts) */}
            {queue.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 overflow-x-auto py-1">
                  {queue.map((shot, idx) => {
                    const active = selectedShotId === shot.id;
                    return (
                      <div key={shot.id} className="relative shrink-0">
                        <button
                          type="button"
                          onClick={() => setSelectedShotId(active ? null : shot.id)}
                          aria-label={`Aufnahme ${idx + 1} ansehen`}
                          className={`w-14 h-[74px] rounded-lg overflow-hidden bg-black border-2 transition-colors ${
                            active ? 'border-[#C94B82]' : 'border-[#F5EFF3]/15'
                          }`}
                        >
                          <img
                            src={shot.previewUrl}
                            alt={`Aufnahme ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            className={`w-full h-full object-cover ${getRotatedVideoClass(shot.rotation)}`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeShot(shot.id)}
                          aria-label={`Aufnahme ${idx + 1} entfernen`}
                          className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-[#161119] border border-[#F5EFF3]/25 inline-flex items-center justify-center text-[#F5EFF3]"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => void handleSendQueue()}
                  className="w-full h-12 rounded-xl bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-sm font-semibold text-[#F5EFF3] inline-flex items-center justify-center gap-2"
                >
                  {uploading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Erkenne &amp; sende …
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4" />
                      Erkennen &amp; senden ({queue.length})
                    </>
                  )}
                </button>
              </div>
            )}

            {/* Status feedback */}
            {feedback && (
              <p
                role={feedback.tone === 'err' ? 'alert' : 'status'}
                className={`text-xs text-center px-3 py-2 rounded-lg bg-[#1D1620] border ${
                  feedback.tone === 'ok'
                    ? 'border-[#6EC494]/35 text-[#6EC494]'
                    : feedback.tone === 'err'
                      ? 'border-[#E66A6A]/40 text-[#F5B5B5]'
                      : 'border-[#F5EFF3]/12 text-[#CFC1CB]'
                }`}
              >
                {feedback.text}
              </p>
            )}

            {/* Hidden rear-camera file input */}
            <input
              ref={nativeInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              className="sr-only"
              onChange={(e) => {
                void handlePickedFiles(e.target.files);
                e.currentTarget.value = '';
              }}
            />

            {/* One-handed thumb-zone shutter controls */}
            <div className="pt-1 pb-1 flex items-center justify-center gap-8">
              <button
                type="button"
                onClick={() => nativeInputRef.current?.click()}
                aria-label="Foto aus Kamera oder Galerie wählen"
                className="w-12 h-12 rounded-full bg-[#1D1620] border border-[#F5EFF3]/15 hover:border-[#C94B82]/55 inline-flex items-center justify-center text-[#F5EFF3] active:scale-95 transition-transform"
              >
                <ImagePlus className="w-5 h-5 text-[#CFC1CB]" />
              </button>

              <button
                type="button"
                disabled={uploading}
                onClick={() => void handleCaptureLiveFrame()}
                aria-label={cameraState === 'active' ? 'Foto aufnehmen' : 'Handy-Kamera öffnen'}
                className="w-[68px] h-[68px] rounded-full bg-[#F5EFF3] ring-4 ring-[#C94B82]/80 ring-offset-4 ring-offset-[#120F14] disabled:opacity-50 active:scale-95 transition-transform flex items-center justify-center"
              >
                <span className="w-14 h-14 rounded-full border-2 border-[#120F14]/15" />
              </button>

              <button
                type="button"
                onClick={() => void handleRotateAction()}
                aria-label="Bildausrichtung um 90 Grad drehen"
                className="relative w-12 h-12 rounded-full bg-[#1D1620] border border-[#F5EFF3]/15 hover:border-[#C94B82]/55 inline-flex items-center justify-center text-[#F5EFF3] active:scale-95 transition-transform"
              >
                <RotateCw className="w-5 h-5 text-[#CFC1CB]" />
                {(selectedShot ? selectedShot.rotation : rotation) !== 0 && (
                  <span className="absolute -bottom-5 text-[10px] text-[#DE6B9C] font-medium tabular-nums">
                    {selectedShot ? selectedShot.rotation : rotation}°
                  </span>
                )}
              </button>
            </div>

            {/* Quiet optional controls */}
            <div className="pt-2 flex flex-col items-center gap-2">
              <details className="w-full rounded-xl bg-[#1D1620] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
                <summary className="text-xs text-[#A896A3] cursor-pointer select-none flex items-center justify-between">
                  <span>Markt optional vorgeben</span>
                  <span className="text-[#CFC1CB]">{storeHint || 'Automatisch'}</span>
                </summary>
                <div className="pt-2.5">
                  <label htmlFor="mobile-store-hint" className="sr-only">
                    Optionaler Markt
                  </label>
                  <select
                    id="mobile-store-hint"
                    value={storeHint}
                    onChange={(e) => setStoreHint(e.target.value)}
                    className="w-full h-11 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
                  >
                    <option value="">Automatisch erkennen</option>
                    {storeOptions.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </details>

              {!serverMode && (
                <button
                  type="button"
                  onClick={handlePreviewDemoShot}
                  className="text-xs text-[#A896A3] hover:text-[#F5EFF3] inline-flex items-center gap-1.5 py-1"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#DE6B9C]" />
                  Beispiel-Aufnahme automatisch testen
                </button>
              )}
            </div>
          </section>
        )}

        {tab === 'shopping' && (
          <section className="space-y-4" aria-label="Einkaufsliste">
            <div className="flex items-baseline justify-between">
              <h1 className="font-serif text-2xl font-medium text-[#F5EFF3]">Einkaufsliste</h1>
              <span className="text-xs text-[#A896A3] tabular-nums">{openShopping.length} offen</span>
            </div>

            {openShopping.length === 0 ? (
              <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-center text-sm text-[#CFC1CB]">
                Alles erledigt — keine offenen Artikel.
              </div>
            ) : (
              <ul className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07] overflow-hidden">
                {openShopping.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => onToggleShopping(item.id)}
                      className="w-full min-h-[54px] px-4 py-3 flex items-center gap-3 text-left active:bg-[#241B28]"
                    >
                      <span className="w-5 h-5 rounded-md border border-[#F5EFF3]/30 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-[#F5EFF3] truncate">{item.item}</p>
                        <p className="text-xs text-[#A896A3] truncate">
                          {item.offerStore || item.store}
                          {item.note ? ` · ${item.note}` : ''}
                        </p>
                      </div>
                      {typeof item.offerPrice === 'number' && (
                        <span className="text-xs font-semibold text-[#6EC494] tabular-nums shrink-0">
                          {item.offerPrice.toFixed(2).replace('.', ',')} €
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {doneShopping.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs text-[#A896A3] tabular-nums">Erledigt ({doneShopping.length})</p>
                <ul className="rounded-xl bg-[#1D1620]/65 border border-[#F5EFF3]/[0.07] divide-y divide-[#F5EFF3]/[0.06] overflow-hidden">
                  {doneShopping.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => onToggleShopping(item.id)}
                        className="w-full min-h-[48px] px-4 py-2.5 flex items-center gap-3 text-left text-[#A896A3]"
                      >
                        <span className="w-5 h-5 rounded-md bg-[#6EC494]/20 border border-[#6EC494]/50 inline-flex items-center justify-center shrink-0">
                          <Check className="w-3.5 h-3.5 text-[#6EC494]" />
                        </span>
                        <span className="text-sm line-through truncate">{item.item}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        {tab === 'cook' && (
          <section className="space-y-4" aria-label="Kochmodus">
            {!activePlanned ? (
              <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-center space-y-2">
                <p className="font-serif text-lg text-[#F5EFF3]">Kein Gericht geplant</p>
                <p className="text-xs text-[#A896A3]">
                  Wähle am PC ein Rezept unter Kochen aus — es erscheint hier sofort Schritt für Schritt.
                </p>
              </div>
            ) : (
              <>
                <div>
                  <h1 className="font-serif text-2xl font-medium text-[#F5EFF3]">
                    {activePlanned.recipe.title}
                  </h1>
                  <p className="mt-1 text-xs text-[#A896A3] tabular-nums">
                    {activePlanned.recipe.prepTime} · {activePlanned.recipe.servings} Portionen
                  </p>
                </div>

                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-2">
                  <h2 className="text-xs font-semibold text-[#CFC1CB]">Zutaten</h2>
                  <ul className="space-y-1.5 text-sm">
                    {activePlanned.recipe.ingredients.map((ing, idx) => (
                      <li key={`${ing.name}-${idx}`} className="flex items-baseline justify-between gap-3">
                        <span className="text-[#F5EFF3]">{ing.name}</span>
                        <span className="text-xs text-[#A896A3] tabular-nums shrink-0">{ing.amount}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <ol className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07] overflow-hidden">
                  {activePlanned.recipe.steps.map((step, idx) => {
                    const key = `${activePlanned.id}-${idx}`;
                    const done = Boolean(checkedSteps[key]);
                    return (
                      <li key={key}>
                        <button
                          type="button"
                          onClick={() => onToggleStep(key)}
                          className="w-full min-h-[54px] px-4 py-3 flex items-start gap-3 text-left"
                        >
                          <span
                            className={`mt-0.5 w-5 h-5 rounded-md border inline-flex items-center justify-center shrink-0 text-[11px] font-semibold tabular-nums ${
                              done
                                ? 'bg-[#6EC494]/20 border-[#6EC494]/60 text-[#6EC494]'
                                : 'border-[#F5EFF3]/25 text-[#CFC1CB]'
                            }`}
                          >
                            {done ? <Check className="w-3.5 h-3.5" /> : idx + 1}
                          </span>
                          <span className={`text-sm leading-relaxed ${done ? 'line-through text-[#A896A3]' : 'text-[#F5EFF3]'}`}>
                            {step}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>

                <button
                  type="button"
                  onClick={() => onMarkCooked(activePlanned)}
                  className="w-full h-12 rounded-xl bg-[#C94B82] hover:bg-[#d65a90] text-sm font-semibold text-[#F5EFF3]"
                >
                  Als gekocht abhaken
                </button>
              </>
            )}
          </section>
        )}
      </div>

      {/* Fixed one-handed bottom thumb navigation bar (64px height) */}
      <nav
        aria-label="Handy-Navigation"
        className="fixed inset-x-0 bottom-0 z-30 h-16 bg-[#161119]/95 backdrop-blur-md border-t border-[#F5EFF3]/12"
      >
        <div className="max-w-md mx-auto h-full grid grid-cols-3">
          {(
            [
              { key: 'camera', label: 'Kamera', icon: Camera, count: 0 },
              { key: 'shopping', label: 'Einkauf', icon: ShoppingCart, count: openShopping.length },
              { key: 'cook', label: 'Kochen', icon: ChefHat, count: activePlanned ? 1 : 0 },
            ] as const
          ).map(({ key, label, icon: Icon, count }) => {
            const active = tab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                  active ? 'text-[#DE6B9C]' : 'text-[#A896A3] hover:text-[#F5EFF3]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="tabular-nums">
                  {label}
                  {count > 0 ? ` (${count})` : ''}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Portrait one-handed Barcode Scanner */}
      <BarcodeScannerModal
        open={barcodeOpen}
        mode="add"
        serverMode={serverMode}
        allowCamera={true}
        selectedStores={storeOptions}
        onClose={() => setBarcodeOpen(false)}
        onLookupBarcode={effectiveBarcodeLookup}
        onConfirm={handleBarcodeConfirm}
      />

      {/* Portrait one-handed Appliance Photo Scanner */}
      <ApplianceIdentifyModal
        open={applianceOpen}
        serverMode={serverMode}
        equipmentKeys={equipmentKeys}
        onClose={() => setApplianceOpen(false)}
        onIdentify={
          onIdentifyAppliance
            ? onIdentifyAppliance
            : async (file) => previewIdentifyAppliance(file.name)
        }
        onSave={async (payload) => {
          if (onSaveAppliance) await onSaveAppliance(payload);
          setFeedback({
            tone: 'ok',
            text: `Gerät „${payload.name}“ gespeichert und Ausstattung aktualisiert.`,
          });
        }}
      />
    </div>
  );
};
