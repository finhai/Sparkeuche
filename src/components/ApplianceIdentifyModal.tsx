import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Loader2,
  RotateCw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  buildPortraitCameraConstraints,
  captureUprightVideoFrame,
  getRotatedVideoClass,
  normalizeAndRotateImageFile,
  rotateClockwise,
} from '../lib/imageOrientation';
import { isRealMobilePhoneDevice } from '../lib/deviceCapabilities';
import { previewIdentifyAppliance } from '../lib/plannerLogic';
import type {
  ApplianceIdentifyResult,
  ApplianceProfile,
  ApplianceSpecEntry,
  QuarterTurn,
} from '../lib/types';

interface ApplianceIdentifyModalProps {
  open: boolean;
  serverMode: boolean;
  /** Live camera & capture buttons are enabled exclusively on real mobile phones. */
  allowCamera?: boolean;
  equipmentKeys: string[];
  onIdentify: (file: File, rotateDeg: QuarterTurn) => Promise<ApplianceIdentifyResult>;
  onSave: (payload: Omit<ApplianceProfile, 'id' | 'addedAt'>) => Promise<void> | void;
  onClose: () => void;
}

type Stage = 'capture' | 'analyzing' | 'details' | 'confirm';
type DetailMode = 'guided' | 'all';

interface AnswerDraft {
  label: string;
  unit?: string;
  value: string;
  estimated: boolean;
}

export const ApplianceIdentifyModal: React.FC<ApplianceIdentifyModalProps> = ({
  open,
  serverMode,
  allowCamera = isRealMobilePhoneDevice(),
  equipmentKeys,
  onIdentify,
  onSave,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [stage, setStage] = useState<Stage>('capture');
  const [detailMode, setDetailMode] = useState<DetailMode>('guided');
  const [questionIdx, setQuestionIdx] = useState(0);
  const [rotation, setRotation] = useState<QuarterTurn>(0);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [result, setResult] = useState<ApplianceIdentifyResult | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Küchengerät');
  const [brand, setBrand] = useState('');
  const [equipmentKey, setEquipmentKey] = useState('');
  const [notes, setNotes] = useState('');
  const [answers, setAnswers] = useState<Record<string, AnswerDraft>>({});

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraReady(false);
  };

  const resetAll = () => {
    stopCamera();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setStage('capture');
    setDetailMode('guided');
    setQuestionIdx(0);
    setRotation(0);
    setCameraError(null);
    setErrorMsg(null);
    setResult(null);
    setName('');
    setCategory('Küchengerät');
    setBrand('');
    setEquipmentKey('');
    setNotes('');
    setAnswers({});
    setSaving(false);
  };

  useEffect(() => {
    if (!open) {
      resetAll();
      return;
    }
    if (stage !== 'capture') {
      stopCamera();
      return;
    }
    if (!allowCamera) {
      stopCamera();
      setCameraError('Kamera nur auf dem Handy — bitte hier ein gespeichertes Foto vom Gerät hochladen.');
      return;
    }
    let cancelled = false;
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Direktkamera hier nicht verfügbar — bitte Foto aus Galerie oder Kamera-App wählen.');
      return;
    }
    navigator.mediaDevices
      .getUserMedia(buildPortraitCameraConstraints())
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setCameraError('Kamerazugriff nicht erteilt — du kannst stattdessen ein Foto auswählen.');
        }
      });
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, stage, allowCamera]);

  if (!open) return null;

  const applyIdentification = (detected: ApplianceIdentifyResult) => {
    setResult(detected);
    setName(detected.name || 'Küchengerät');
    setCategory(detected.category || 'Küchengerät');
    setBrand(detected.brand || '');
    const matchedEq =
      equipmentKeys.find((k) => k.toLowerCase() === (detected.equipmentKey || '').toLowerCase()) ||
      detected.equipmentKey ||
      '';
    setEquipmentKey(matchedEq);
    setNotes('');
    const nextAnswers: Record<string, AnswerDraft> = {};
    for (const s of detected.specs || []) {
      if (!s.label) continue;
      nextAnswers[s.key || s.label] = {
        label: s.label,
        value: s.value,
        estimated: Boolean(s.estimated),
      };
    }
    for (const q of detected.questions || []) {
      if (!nextAnswers[q.key]) {
        nextAnswers[q.key] = {
          label: q.label.replace(/\?$/, ''),
          unit: q.unit,
          value: '',
          estimated: false,
        };
      }
    }
    setAnswers(nextAnswers);
    setQuestionIdx(0);
    setDetailMode('guided');
    setStage(detected.needsFollowup && detected.questions.length > 0 ? 'details' : 'confirm');
  };

  const runIdentifyOnFile = async (rawFile: File, deg: QuarterTurn, existingPreview?: string | null) => {
    setErrorMsg(null);
    setStage('analyzing');
    stopCamera();
    try {
      let uploadFile = rawFile;
      let sendRot: QuarterTurn = deg;
      if (existingPreview) {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setPreviewUrl(existingPreview);
        sendRot = 0;
      } else {
        const normalized = await normalizeAndRotateImageFile(rawFile, deg, 1400, 0.86);
        uploadFile = normalized.file;
        sendRot = normalized.bakedRotation ? 0 : deg;
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setPreviewUrl(normalized.previewUrl);
      }
      const detected = await onIdentify(uploadFile, sendRot);
      applyIdentification(detected);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gerät konnte nicht ausgewertet werden.');
      setStage('capture');
    }
  };

  const handleShutter = async () => {
    if (!videoRef.current) return;
    try {
      const cap = await captureUprightVideoFrame(videoRef.current, rotation, 1400, 0.86);
      await runIdentifyOnFile(cap.file, 0, cap.previewUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Aufnahme fehlgeschlagen.');
    }
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    await runIdentifyOnFile(picked, rotation);
  };

  const handleDemoPreset = (hint: string) => {
    setErrorMsg(null);
    applyIdentification(previewIdentifyAppliance(hint));
  };

  const setQuestionAnswer = (key: string, label: string, value: string, estimated: boolean, unit?: string) => {
    setAnswers((prev) => ({
      ...prev,
      [key]: { label: label.replace(/\?$/, ''), unit, value, estimated },
    }));
  };

  const estimateRemaining = () => {
    if (!result) return;
    setAnswers((prev) => {
      const next = { ...prev };
      for (const q of result.questions) {
        if (!next[q.key]?.value?.trim() && q.estimatedValue) {
          next[q.key] = {
            label: q.label.replace(/\?$/, ''),
            unit: q.unit,
            value: q.estimatedValue,
            estimated: true,
          };
        }
      }
      return next;
    });
  };

  const handleSave = async () => {
    if (!name.trim() || saving) return;
    setSaving(true);
    setErrorMsg(null);
    const specs: ApplianceSpecEntry[] = Object.entries(answers)
      .map(([key, draft]) => ({
        key,
        label: draft.label.trim(),
        value: draft.value.trim(),
        estimated: draft.estimated,
      }))
      .filter((s) => s.label && s.value);

    try {
      await onSave({
        name: name.trim(),
        category: category.trim() || 'Küchengerät',
        brand: brand.trim() || undefined,
        equipmentKey: equipmentKey.trim() || undefined,
        confirmed: true,
        confidence: result?.confidence ?? 1,
        specs,
        notes: notes.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gerät konnte nicht gespeichert werden.');
      setSaving(false);
    }
  };

  const questions = result?.questions ?? [];
  const activeQuestion = questions[questionIdx];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Küchengerät per Foto erfassen"
    >
      <div className="flex max-h-[94dvh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-[#F5EFF3]/12 bg-[#161119] text-[#F5EFF3] sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-[#F5EFF3]/10 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold">Gerät per Foto erfassen</h2>
            <p className="text-xs text-[#A896A3]">
              {stage === 'capture' && 'Hochkant fotografieren — wir schätzen fehlende Maße'}
              {stage === 'analyzing' && 'Lokale Bilderkennung läuft'}
              {stage === 'details' && 'Kurze Rückfragen oder alle Infos direkt'}
              {stage === 'confirm' && 'Erkennung prüfen und bestätigen'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#F5EFF3]/10 text-[#CFC1CB] hover:bg-[#1D1620] hover:text-[#F5EFF3]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {errorMsg && (
            <div className="mb-3 rounded-lg border border-[#E66A6A]/35 bg-[#E66A6A]/10 px-3 py-2 text-xs text-[#F5C2C2]">
              {errorMsg}
            </div>
          )}

          {stage === 'capture' && (
            <div className="space-y-3">
              <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl border border-[#F5EFF3]/10 bg-[#120F14]">
                {allowCamera && !cameraError ? (
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className={`h-full w-full object-cover transition-transform ${getRotatedVideoClass(rotation)}`}
                  />
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-xs text-[#A896A3]">
                    {allowCamera ? (
                      <Camera className="h-7 w-7 text-[#DE6B9C]" />
                    ) : (
                      <ImagePlus className="h-7 w-7 text-[#DE6B9C]" />
                    )}
                    <p className="font-medium text-[#F5EFF3]">
                      {allowCamera ? 'Direktkamera pausiert' : 'Kamera nur auf dem Handy'}
                    </p>
                    <p>
                      {cameraError ||
                        'Auf dem PC kannst du ein gespeichertes Gerätefoto hochladen.'}
                    </p>
                  </div>
                )}
                {allowCamera && (
                  <button
                    type="button"
                    onClick={() => setRotation((r) => rotateClockwise(r))}
                    className="absolute right-3 top-3 flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#F5EFF3]/15 bg-[#120F14]/85 px-2.5 text-xs font-medium text-[#F5EFF3]"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    <span className="tabular-nums">{rotation}°</span>
                  </button>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                {...(allowCamera ? { capture: 'environment' as const } : {})}
                onChange={handleFilePicked}
                className="hidden"
              />

              {allowCamera ? (
                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <button
                    type="button"
                    onClick={cameraReady ? handleShutter : () => fileInputRef.current?.click()}
                    className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#C94B82] px-4 text-sm font-semibold text-white hover:bg-[#B63E73]"
                  >
                    <Camera className="h-4 w-4" />
                    {cameraReady ? 'Foto aufnehmen' : 'Foto wählen / aufnehmen'}
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-[#F5EFF3]/12 bg-[#1D1620] px-3.5 text-xs font-medium text-[#F5EFF3] hover:border-[#F5EFF3]/25"
                  >
                    <ImagePlus className="h-4 w-4" />
                    Galerie
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#C94B82] px-4 text-sm font-semibold text-white hover:bg-[#B63E73]"
                >
                  <ImagePlus className="h-4 w-4" />
                  Gerätefoto vom PC wählen
                </button>
              )}

              {!serverMode && (
                <div className="border-t border-[#F5EFF3]/10 pt-3">
                  <p className="mb-2 text-[11px] text-[#A896A3]">Vorschau-Test ohne lokalen Server:</p>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => handleDemoPreset('toaster')}
                      className="min-h-[38px] rounded-lg border border-[#F5EFF3]/10 bg-[#1D1620] px-2 text-xs text-[#F5EFF3] hover:border-[#DE6B9C]/50"
                    >
                      Toaster
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDemoPreset('kochtopf')}
                      className="min-h-[38px] rounded-lg border border-[#F5EFF3]/10 bg-[#1D1620] px-2 text-xs text-[#F5EFF3] hover:border-[#DE6B9C]/50"
                    >
                      Kochtopf
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDemoPreset('airfryer')}
                      className="min-h-[38px] rounded-lg border border-[#F5EFF3]/10 bg-[#1D1620] px-2 text-xs text-[#F5EFF3] hover:border-[#DE6B9C]/50"
                    >
                      Airfryer
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {stage === 'analyzing' && (
            <div className="flex flex-col items-center justify-center gap-3 py-14 text-center">
              <Loader2 className="h-7 w-7 animate-spin text-[#DE6B9C]" />
              <p className="text-sm font-medium">Foto wird lokal ausgewertet …</p>
              <p className="text-xs text-[#A896A3]">Prüfe Gerätetyp, Größe und nötige Rückfragen.</p>
            </div>
          )}

          {stage === 'details' && result && (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-3">
                {previewUrl && (
                  <img
                    src={previewUrl}
                    alt={name}
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 shrink-0 rounded-lg object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="truncate text-sm font-semibold">{name}</p>
                    <span className="shrink-0 text-[11px] text-[#A896A3] tabular-nums">
                      {Math.round(result.confidence * 100)} % sicher
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#CFC1CB]">{result.summary}</p>
                </div>
              </div>

              <div className="grid grid-cols-2 rounded-lg border border-[#F5EFF3]/10 bg-[#120F14] p-0.5">
                <button
                  type="button"
                  onClick={() => setDetailMode('guided')}
                  className={`min-h-[38px] rounded-md text-xs font-medium transition-colors ${
                    detailMode === 'guided' ? 'bg-[#6D214F] text-[#FAF5F8]' : 'text-[#A896A3] hover:text-[#F5EFF3]'
                  }`}
                >
                  Fragebogen ({questions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDetailMode('all')}
                  className={`min-h-[38px] rounded-md text-xs font-medium transition-colors ${
                    detailMode === 'all' ? 'bg-[#6D214F] text-[#FAF5F8]' : 'text-[#A896A3] hover:text-[#F5EFF3]'
                  }`}
                >
                  Alle Infos direkt
                </button>
              </div>

              {detailMode === 'guided' && activeQuestion && (
                <div className="space-y-3 rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-[#A896A3] tabular-nums">
                    Frage {questionIdx + 1} von {questions.length}
                  </p>
                  <p className="text-sm font-semibold">{activeQuestion.label}</p>
                  {activeQuestion.helpText && (
                    <p className="text-xs text-[#A896A3]">{activeQuestion.helpText}</p>
                  )}

                  {activeQuestion.options.length > 0 && (
                    <div className="grid grid-cols-2 gap-2">
                      {activeQuestion.options.map((opt) => {
                        const selected = answers[activeQuestion.key]?.value === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() =>
                              setQuestionAnswer(activeQuestion.key, activeQuestion.label, opt, false, activeQuestion.unit)
                            }
                            className={`min-h-[42px] rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                              selected
                                ? 'border-[#C94B82] bg-[#6D214F]/60 text-[#FAF5F8]'
                                : 'border-[#F5EFF3]/10 bg-[#161119] text-[#CFC1CB] hover:border-[#F5EFF3]/25'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <input
                    type="text"
                    value={answers[activeQuestion.key]?.value ?? ''}
                    onChange={(e) =>
                      setQuestionAnswer(
                        activeQuestion.key,
                        activeQuestion.label,
                        e.target.value,
                        false,
                        activeQuestion.unit
                      )
                    }
                    placeholder={
                      activeQuestion.unit
                        ? `Eigene Angabe (${activeQuestion.unit})`
                        : 'Eigene Angabe (optional)'
                    }
                    className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-3 py-2.5 text-xs text-[#F5EFF3] placeholder:text-[#7F6E7B] focus:border-[#C94B82] focus:outline-none"
                  />

                  {activeQuestion.estimatedValue && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuestionAnswer(
                          activeQuestion.key,
                          activeQuestion.label,
                          activeQuestion.estimatedValue,
                          true,
                          activeQuestion.unit
                        );
                        if (questionIdx + 1 < questions.length) {
                          setQuestionIdx((i) => i + 1);
                        } else {
                          setStage('confirm');
                        }
                      }}
                      className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#E4B45C]/30 bg-[#E4B45C]/10 px-3 text-xs font-medium text-[#F0CE86] hover:bg-[#E4B45C]/15"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Weiß ich nicht — schätzen ({activeQuestion.estimatedValue})
                    </button>
                  )}

                  <div className="flex items-center justify-between pt-2">
                    <button
                      type="button"
                      disabled={questionIdx === 0}
                      onClick={() => setQuestionIdx((i) => Math.max(0, i - 1))}
                      className="flex min-h-[40px] items-center gap-1 rounded-lg border border-[#F5EFF3]/10 px-3 text-xs text-[#CFC1CB] disabled:opacity-40"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Zurück
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (questionIdx + 1 < questions.length) {
                          setQuestionIdx((i) => i + 1);
                        } else {
                          estimateRemaining();
                          setStage('confirm');
                        }
                      }}
                      className="flex min-h-[40px] items-center gap-1 rounded-lg bg-[#C94B82] px-4 text-xs font-semibold text-white hover:bg-[#B63E73]"
                    >
                      {questionIdx + 1 < questions.length ? 'Weiter' : 'Zusammenfassung'}
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {detailMode === 'all' && (
                <div className="space-y-3 rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-4">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1 text-xs">
                      <span className="text-[#A896A3]">Name</span>
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2.5 py-2 text-xs text-[#F5EFF3]"
                      />
                    </label>
                    <label className="block space-y-1 text-xs">
                      <span className="text-[#A896A3]">Marke (optional)</span>
                      <input
                        type="text"
                        value={brand}
                        onChange={(e) => setBrand(e.target.value)}
                        className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2.5 py-2 text-xs text-[#F5EFF3]"
                      />
                    </label>
                  </div>

                  {questions.map((q) => {
                    const current = answers[q.key];
                    return (
                      <div key={q.key} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-[#CFC1CB]">{q.label.replace(/\?$/, '')}</span>
                          {q.estimatedValue && (
                            <button
                              type="button"
                              onClick={() =>
                                setQuestionAnswer(q.key, q.label, q.estimatedValue, true, q.unit)
                              }
                              className="text-[11px] text-[#E4B45C] hover:underline"
                            >
                              Schätzen ({q.estimatedValue})
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          value={current?.value ?? ''}
                          onChange={(e) =>
                            setQuestionAnswer(q.key, q.label, e.target.value, false, q.unit)
                          }
                          placeholder={q.estimatedValue ? `z. B. ${q.estimatedValue}` : 'Wert eingeben'}
                          className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2.5 py-2 text-xs text-[#F5EFF3] placeholder:text-[#7F6E7B]"
                        />
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => {
                      estimateRemaining();
                      setStage('confirm');
                    }}
                    className="min-h-[44px] w-full rounded-xl bg-[#C94B82] text-xs font-semibold text-white hover:bg-[#B63E73]"
                  >
                    Weiter zur Bestätigung
                  </button>
                </div>
              )}
            </div>
          )}

          {stage === 'confirm' && result && (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-xl border border-[#6EC494]/30 bg-[#1D1620] p-3.5">
                {previewUrl && (
                  <img
                    src={previewUrl}
                    alt={name}
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 shrink-0 rounded-lg object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-[#6EC494]">
                    {result.needsFollowup ? 'Angaben bereit' : 'Direkt erkannt'} ·{' '}
                    <span className="tabular-nums">{Math.round(result.confidence * 100)} %</span>
                  </p>
                  <p className="mt-0.5 text-sm font-semibold">{name}</p>
                  {result.summary && <p className="mt-0.5 text-xs text-[#A896A3]">{result.summary}</p>}
                </div>
              </div>

              <div className="space-y-2.5 rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-3.5">
                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1 text-xs">
                    <span className="text-[#A896A3]">Bezeichnung</span>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2.5 py-2 text-xs text-[#F5EFF3]"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span className="text-[#A896A3]">Kategorie</span>
                    <input
                      type="text"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2.5 py-2 text-xs text-[#F5EFF3]"
                    />
                  </label>
                </div>

                {equipmentKeys.length > 0 && (
                  <label className="block space-y-1 text-xs">
                    <span className="text-[#A896A3]">In Ausstattung aktivieren</span>
                    <select
                      value={equipmentKey}
                      onChange={(e) => setEquipmentKey(e.target.value)}
                      className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2.5 py-2 text-xs text-[#F5EFF3]"
                    >
                      <option value="">Nicht verknüpfen</option>
                      {equipmentKeys.map((key) => (
                        <option key={key} value={key}>
                          {key}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {Object.values(answers).some((a) => a.value.trim()) && (
                  <div className="divide-y divide-[#F5EFF3]/8 border-t border-[#F5EFF3]/10 pt-2">
                    {Object.entries(answers)
                      .filter(([, draft]) => draft.value.trim())
                      .map(([key, draft]) => (
                        <div key={key} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                          <span className="text-[#A896A3]">{draft.label}</span>
                          <span className="text-right font-medium text-[#F5EFF3]">
                            {draft.value}
                            {draft.estimated && (
                              <span className="ml-1 text-[11px] font-normal text-[#E4B45C]">(geschätzt)</span>
                            )}
                          </span>
                        </div>
                      ))}
                  </div>
                )}

                <label className="block space-y-1 text-xs">
                  <span className="text-[#A896A3]">Notiz (optional)</span>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="z. B. ohne Deckel, nur Oberhitze …"
                    className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2.5 py-2 text-xs text-[#F5EFF3] placeholder:text-[#7F6E7B]"
                  />
                </label>
              </div>

              <div className="flex items-center gap-2">
                {questions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setStage('details')}
                    className="min-h-[46px] rounded-xl border border-[#F5EFF3]/12 bg-[#1D1620] px-3.5 text-xs font-medium text-[#CFC1CB]"
                  >
                    Ändern
                  </button>
                )}
                <button
                  type="button"
                  disabled={!name.trim() || saving}
                  onClick={handleSave}
                  className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#C94B82] px-4 text-sm font-semibold text-white hover:bg-[#B63E73] disabled:opacity-50"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  Bestätigen & speichern
                </button>
              </div>

              <button
                type="button"
                onClick={() => setStage('capture')}
                className="w-full py-1.5 text-center text-xs text-[#A896A3] hover:text-[#F5EFF3]"
              >
                Neues Foto aufnehmen
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
