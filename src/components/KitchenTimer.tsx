import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Clock,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer,
  X,
} from 'lucide-react';
import {
  DEFAULT_TIMER_SECONDS,
  KITCHEN_TIMER_STORAGE_KEY,
  KITCHEN_TIMERS_STORAGE_KEY,
  MAX_TIMER_SECONDS,
  addOrRestartTimer,
  adjustKitchenTimer,
  createKitchenTimer,
  extractStepDurations,
  formatTimerClock,
  getRunningTimers,
  getTimerRemainingSec,
  markTimerFinished,
  parseStoredTimerState,
  parseStoredTimers,
  pauseKitchenTimer,
  removeKitchenTimer,
  serializeStoredTimerState,
  serializeStoredTimers,
  startKitchenTimer,
  type KitchenTimerItem,
} from '../lib/kitchenTimer';
import {
  getNotificationPermission,
  isNotificationSupported,
  sendBrowserNotification,
} from '../lib/notifications';

const TIMER_MUTE_STORAGE_KEY = 'sparkueche_kitchen_timer_muted_v1';

function playGentleTimerChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    // Short, gentle 2-note chime so it doesn't overpower video/podcasts
    const notes = [523.25, 659.25];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.14);
      gain.gain.setValueAtTime(0.0001, now + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.06, now + i * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.14 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.14);
      osc.stop(now + i * 0.14 + 0.3);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 800);
  } catch {
    // Ignore autoplay / audio context restrictions
  }
}

function triggerGentleVibration() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([120, 60, 120]);
    }
  } catch {
    // Ignore unsupported vibration APIs
  }
}

// ---------------------------------------------------------------------------
// Multi-Timer Hook (v2) — concurrent timers, custom timers & PiP-safe mute
// ---------------------------------------------------------------------------

export function useMultiKitchenTimers(defaultMuted = false) {
  const [timers, setTimers] = useState<KitchenTimerItem[]>(() => {
    try {
      return parseStoredTimers(
        window.localStorage.getItem(KITCHEN_TIMERS_STORAGE_KEY),
        window.localStorage.getItem(KITCHEN_TIMER_STORAGE_KEY)
      );
    } catch {
      return [];
    }
  });

  const [muted, setMuted] = useState<boolean>(() => {
    try {
      const stored = window.localStorage.getItem(TIMER_MUTE_STORAGE_KEY);
      if (stored === '1') return true;
      if (stored === '0') return false;
      return defaultMuted;
    } catch {
      return defaultMuted;
    }
  });

  const [nowMs, setNowMs] = useState(() => Date.now());
  const notifiedIdsRef = useRef<Set<string>>(new Set());

  const persistTimers = useCallback((next: KitchenTimerItem[]) => {
    try {
      window.localStorage.setItem(KITCHEN_TIMERS_STORAGE_KEY, serializeStoredTimers(next));
    } catch {
      // Ignore quota errors
    }
  }, []);

  const updateTimers = useCallback(
    (updater: (prev: KitchenTimerItem[]) => KitchenTimerItem[]) => {
      setTimers((prev) => {
        const next = updater(prev);
        persistTimers(next);
        return next;
      });
    },
    [persistTimers]
  );

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(TIMER_MUTE_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  // Poll running timers using real end timestamps (survives tab switches & lock screen)
  useEffect(() => {
    const hasRunning = timers.some((t) => !t.finished && t.endAtMs !== null);
    if (!hasRunning) return;

    const tick = () => {
      const now = Date.now();
      setNowMs(now);
      let anyFinished = false;
      const justDone: KitchenTimerItem[] = [];
      timers.forEach((t) => {
        if (!t.finished && t.endAtMs !== null && now >= t.endAtMs) {
          anyFinished = true;
          justDone.push(t);
        }
      });
      if (anyFinished) {
        updateTimers((prev) =>
          prev.map((t) =>
            !t.finished && t.endAtMs !== null && now >= t.endAtMs ? markTimerFinished(t) : t
          )
        );
        for (const done of justDone) {
          if (notifiedIdsRef.current.has(done.id)) continue;
          notifiedIdsRef.current.add(done.id);
          triggerGentleVibration();
          if (!muted && !done.muted) {
            playGentleTimerChime();
          }
          if (isNotificationSupported() && getNotificationPermission() === 'granted') {
            sendBrowserNotification(
              'SparKüche Timer fertig',
              `${done.label} ist abgelaufen.`,
              `timer-${done.id}`
            );
          }
        }
      }
    };

    const intervalId = window.setInterval(tick, 500);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [timers, muted, updateTimers]);

  const startTimer = useCallback(
    (seconds: number, label?: string, opts?: { sourceStepNumber?: number; autoStart?: boolean }) => {
      const now = Date.now();
      setNowMs(now);
      const next = createKitchenTimer({
        label,
        durationSec: seconds,
        autoStart: opts?.autoStart ?? true,
        sourceStepNumber: opts?.sourceStepNumber,
        muted,
        nowMs: now,
      });
      updateTimers((prev) => addOrRestartTimer(prev, next));
      return next;
    },
    [muted, updateTimers]
  );

  const togglePlayPause = useCallback(
    (id: string) => {
      const now = Date.now();
      setNowMs(now);
      updateTimers((prev) =>
        prev.map((t) => {
          if (t.id !== id) return t;
          if (t.finished) {
            notifiedIdsRef.current.delete(id);
            return startKitchenTimer({ ...t, remainingSecWhenPaused: t.durationSec, finished: false }, now);
          }
          return t.endAtMs !== null ? pauseKitchenTimer(t, now) : startKitchenTimer(t, now);
        })
      );
    },
    [updateTimers]
  );

  const adjust = useCallback(
    (id: string, deltaSec: number) => {
      const now = Date.now();
      setNowMs(now);
      notifiedIdsRef.current.delete(id);
      updateTimers((prev) =>
        prev.map((t) => (t.id === id ? adjustKitchenTimer(t, deltaSec, now) : t))
      );
    },
    [updateTimers]
  );

  const remove = useCallback(
    (id: string) => {
      notifiedIdsRef.current.delete(id);
      updateTimers((prev) => removeKitchenTimer(prev, id));
    },
    [updateTimers]
  );

  const clearFinished = useCallback(() => {
    updateTimers((prev) => prev.filter((t) => !t.finished));
  }, [updateTimers]);

  const runningCount = getRunningTimers(timers, nowMs).length;
  const finishedCount = timers.filter((t) => t.finished).length;

  return {
    timers,
    nowMs,
    muted,
    runningCount,
    finishedCount,
    toggleMute,
    startTimer,
    togglePlayPause,
    adjust,
    remove,
    clearFinished,
  };
}

// ---------------------------------------------------------------------------
// Multi-Timer UI Bar (compact, calm, PiP-safe, includes + Eigener Timer)
// ---------------------------------------------------------------------------

export interface MultiKitchenTimerBarProps {
  timers: KitchenTimerItem[];
  nowMs: number;
  muted: boolean;
  onToggleMute: () => void;
  onStartTimer: (seconds: number, label?: string, opts?: { sourceStepNumber?: number }) => void;
  onTogglePlayPause: (id: string) => void;
  onAdjust: (id: string, deltaSec: number) => void;
  onRemove: (id: string) => void;
  onClearFinished: () => void;
  compact?: boolean;
  defaultOpenCreator?: boolean;
}

export const MultiKitchenTimerBar: React.FC<MultiKitchenTimerBarProps> = React.memo(
  ({
    timers,
    nowMs,
    muted,
    onToggleMute,
    onStartTimer,
    onTogglePlayPause,
    onAdjust,
    onRemove,
    onClearFinished,
    compact = false,
    defaultOpenCreator = false,
  }) => {
    const [creatorOpen, setCreatorOpen] = useState(defaultOpenCreator);
    const [customLabel, setCustomLabel] = useState('');
    const [customMins, setCustomMins] = useState('10');
    const [customSecs, setCustomSecs] = useState('0');

    const runningCount = getRunningTimers(timers, nowMs).length;
    const finishedCount = timers.filter((t) => t.finished).length;

    const handleSubmitCustom = (e: React.FormEvent) => {
      e.preventDefault();
      const mins = Math.max(0, Number.parseInt(customMins || '0', 10) || 0);
      const secs = Math.max(0, Number.parseInt(customSecs || '0', 10) || 0);
      const total = mins * 60 + secs;
      if (total < 5) return;
      onStartTimer(total, customLabel.trim() || `${mins > 0 ? `${mins} Min.` : `${secs} Sek.`}`);
      setCustomLabel('');
      setCreatorOpen(false);
    };

    const btnSize = compact ? 'min-w-[40px] min-h-[40px]' : 'w-7 h-7';

    return (
      <div
        role="region"
        aria-label="Küchen-Timer"
        className={`rounded-xl border transition-colors ${
          finishedCount > 0
            ? 'bg-[#172821] border-[#6EC494]/50'
            : runningCount > 0
              ? 'bg-[#211524] border-[#C94B82]/40'
              : 'bg-[#1D1620] border-[#F5EFF3]/10'
        } ${compact ? 'px-3 py-2.5' : 'px-3.5 py-2.5'} space-y-2.5 text-xs`}
      >
        {/* Header strip */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {finishedCount > 0 ? (
              <Bell className="w-3.5 h-3.5 text-[#6EC494] shrink-0" />
            ) : (
              <Timer className={`w-3.5 h-3.5 shrink-0 ${runningCount > 0 ? 'text-[#DE6B9C]' : 'text-[#A896A3]'}`} />
            )}
            <span className="font-medium text-[#F5EFF3] truncate tabular-nums">
              {finishedCount > 0
                ? `${finishedCount} Timer fertig`
                : runningCount > 0
                  ? `${runningCount} ${runningCount === 1 ? 'Timer läuft' : 'Timer laufen'}`
                  : timers.length > 0
                    ? `${timers.length} ${timers.length === 1 ? 'Timer pausiert' : 'Timer bereit'}`
                    : 'Timer'}
            </span>
            {finishedCount > 0 && (
              <button
                type="button"
                onClick={onClearFinished}
                className="text-[11px] text-[#6EC494] hover:underline cursor-pointer shrink-0"
              >
                Bestätigen
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleMute}
              aria-pressed={muted}
              title={
                muted
                  ? 'Leise (Video/Podcast wird nicht gestört) — nur Banner & kurze Vibration'
                  : 'Sanfter Hinweiston aktiv'
              }
              className={`${
                compact ? 'min-h-[38px] px-2.5' : 'h-7 px-2'
              } rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                muted
                  ? 'bg-[#241B28] border-[#F5EFF3]/15 text-[#A896A3]'
                  : 'bg-[#241B28] border-[#C94B82]/35 text-[#F5EFF3]'
              }`}
            >
              {muted ? <BellOff className="w-3 h-3" /> : <Bell className="w-3 h-3 text-[#DE6B9C]" />}
              <span>{muted ? 'Stumm' : 'Ton'}</span>
            </button>
            <button
              type="button"
              onClick={() => setCreatorOpen((v) => !v)}
              aria-expanded={creatorOpen}
              className={`${
                compact ? 'min-h-[38px] px-2.5' : 'h-7 px-2.5'
              } rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                creatorOpen
                  ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                  : 'bg-[#241B28] border-[#DE6B9C]/35 hover:border-[#DE6B9C]/70 text-[#F5EFF3]'
              }`}
            >
              {creatorOpen ? <X className="w-3 h-3" /> : <Plus className="w-3 h-3 text-[#DE6B9C]" />}
              <span>{creatorOpen ? 'Schließen' : 'Eigener Timer'}</span>
            </button>
          </div>
        </div>

        {/* Active / Paused / Finished Timer List */}
        {timers.length > 0 && (
          <ul className="space-y-1.5">
            {timers.map((t) => {
              const remaining = getTimerRemainingSec(t, nowMs);
              const isRunning = !t.finished && t.endAtMs !== null;
              return (
                <li
                  key={t.id}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${
                    t.finished
                      ? 'bg-[#6EC494]/18 border-[#6EC494]/55'
                      : isRunning
                        ? 'bg-[#2A1B29] border-[#C94B82]/35'
                        : 'bg-[#161119] border-[#F5EFF3]/10'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-xs font-medium truncate ${
                        t.finished ? 'text-[#B6E8CA]' : 'text-[#F5EFF3]'
                      }`}
                    >
                      {t.finished ? `Fertig · ${t.label}` : t.label}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 tabular-nums shrink-0">
                    <button
                      type="button"
                      onClick={() => onAdjust(t.id, -60)}
                      aria-label={`${t.label}: 1 Minute weniger`}
                      className={`${btnSize} rounded-md bg-[#241B28] border border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer`}
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span
                      data-testid={`kitchen-timer-clock-${t.id}`}
                      className={`font-semibold text-center min-w-[54px] ${
                        compact ? 'text-sm' : 'text-xs'
                      } ${t.finished ? 'text-[#6EC494]' : 'text-[#F5EFF3]'}`}
                    >
                      {t.finished ? '00:00' : formatTimerClock(remaining)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onAdjust(t.id, 60)}
                      aria-label={`${t.label}: 1 Minute mehr`}
                      className={`${btnSize} rounded-md bg-[#241B28] border border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer`}
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onTogglePlayPause(t.id)}
                      aria-label={
                        t.finished
                          ? `${t.label} neu starten`
                          : isRunning
                            ? `${t.label} pausieren`
                            : `${t.label} fortsetzen`
                      }
                      className={`${btnSize} rounded-md bg-[#6D214F] hover:bg-[#82285F] text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer`}
                    >
                      {t.finished ? (
                        <RotateCcw className="w-3 h-3" />
                      ) : isRunning ? (
                        <Pause className="w-3 h-3" />
                      ) : (
                        <Play className="w-3 h-3" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemove(t.id)}
                      aria-label={`${t.label} entfernen`}
                      className={`${btnSize} rounded-md bg-[#241B28] border border-[#F5EFF3]/10 text-[#A896A3] hover:text-[#E66A6A] inline-flex items-center justify-center cursor-pointer`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {/* Inline Custom Timer Creator */}
        {creatorOpen && (
          <form
            onSubmit={handleSubmitCustom}
            className="rounded-lg bg-[#161119] border border-[#F5EFF3]/10 p-2.5 space-y-2"
          >
            <div className="flex flex-wrap gap-1.5">
              {[1, 3, 5, 10, 15, 30].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    onStartTimer(m * 60, customLabel.trim() || `${m} Min.`);
                    setCustomLabel('');
                    setCreatorOpen(false);
                  }}
                  className={`${
                    compact ? 'min-h-[38px] px-2.5' : 'h-7 px-2'
                  } rounded-md bg-[#241B28] border border-[#F5EFF3]/10 hover:border-[#DE6B9C]/60 text-[11px] font-medium text-[#CFC1CB] hover:text-[#F5EFF3] tabular-nums cursor-pointer`}
                >
                  {m} Min.
                </button>
              ))}
            </div>
            <div className="grid grid-cols-12 gap-1.5 items-end">
              <div className="col-span-6 sm:col-span-5">
                <label className="block text-[10px] text-[#A896A3] mb-0.5">Name (optional)</label>
                <input
                  type="text"
                  value={customLabel}
                  onChange={(e) => setCustomLabel(e.target.value)}
                  placeholder="z. B. Pasta, Teig, Ofen"
                  className={`w-full ${
                    compact ? 'h-10' : 'h-8'
                  } rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] placeholder:text-[#A896A3]`}
                />
              </div>
              <div className="col-span-3 sm:col-span-2">
                <label className="block text-[10px] text-[#A896A3] mb-0.5">Min.</label>
                <input
                  type="number"
                  min={0}
                  max={720}
                  value={customMins}
                  onChange={(e) => setCustomMins(e.target.value)}
                  className={`w-full ${
                    compact ? 'h-10' : 'h-8'
                  } rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums`}
                />
              </div>
              <div className="col-span-3 sm:col-span-2">
                <label className="block text-[10px] text-[#A896A3] mb-0.5">Sek.</label>
                <input
                  type="number"
                  min={0}
                  max={59}
                  value={customSecs}
                  onChange={(e) => setCustomSecs(e.target.value)}
                  className={`w-full ${
                    compact ? 'h-10' : 'h-8'
                  } rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums`}
                />
              </div>
              <div className="col-span-12 sm:col-span-3">
                <button
                  type="submit"
                  className={`w-full ${
                    compact ? 'h-10' : 'h-8'
                  } rounded-md bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] cursor-pointer`}
                >
                  Starten
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    );
  }
);

// ---------------------------------------------------------------------------
// Step Duration Chips (supports direct start & post-task prompt)
// ---------------------------------------------------------------------------

export interface StepDurationChipsProps {
  stepText: string;
  stepNumber: number;
  onStartTimer: (seconds: number, label: string, opts?: { sourceStepNumber?: number }) => void;
  compact?: boolean;
  className?: string;
  highlightPrompt?: boolean;
}

export const StepDurationChips: React.FC<StepDurationChipsProps> = ({
  stepText,
  stepNumber,
  onStartTimer,
  compact = false,
  className = '',
  highlightPrompt = false,
}) => {
  const durations = extractStepDurations(stepText);
  if (durations.length === 0) return null;
  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className || 'mt-2'}`}>
      {highlightPrompt && (
        <span className="text-[11px] font-medium text-[#6EC494] mr-0.5">
          Aufgabe fertig → Timer starten:
        </span>
      )}
      {durations.map((dur) => (
        <button
          key={`${stepNumber}-${dur.seconds}`}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onStartTimer(dur.seconds, `Schritt ${stepNumber} · ${dur.label}`, {
              sourceStepNumber: stepNumber,
            });
          }}
          aria-label={`Timer für Schritt ${stepNumber} (${dur.label}) starten`}
          className={`${
            compact ? 'min-h-[40px] px-3 text-xs' : 'h-7 px-2.5 text-[11px]'
          } inline-flex items-center gap-1.5 rounded-lg border font-medium tabular-nums transition-colors cursor-pointer ${
            highlightPrompt
              ? 'bg-[#6EC494]/18 border-[#6EC494]/60 text-[#E5F7EC] hover:bg-[#6EC494]/28'
              : 'bg-[#2A1B29] border-[#DE6B9C]/35 hover:border-[#DE6B9C]/75 hover:bg-[#3A2237] text-[#F5EFF3]'
          }`}
        >
          <Clock className={`w-3 h-3 shrink-0 ${highlightPrompt ? 'text-[#6EC494]' : 'text-[#DE6B9C]'}`} />
          {dur.label} starten
        </button>
      ))}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Legacy single-timer exports (kept for backwards compatibility)
// ---------------------------------------------------------------------------

export function useKitchenTimerState() {
  const [state, setState] = useState<{
    durationSec: number;
    endAtMs: number | null;
    label?: string;
  }>(() => {
    try {
      return parseStoredTimerState(window.localStorage.getItem(KITCHEN_TIMER_STORAGE_KEY));
    } catch {
      return { durationSec: DEFAULT_TIMER_SECONDS, endAtMs: null };
    }
  });

  const syncTimer = useCallback((durationSec: number, endAtMs: number | null, label?: string) => {
    const next = { durationSec, endAtMs, label };
    setState(next);
    try {
      window.localStorage.setItem(KITCHEN_TIMER_STORAGE_KEY, serializeStoredTimerState(next));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const startPreset = useCallback(
    (seconds: number, label?: string) => {
      const safeSec = Math.max(5, Math.min(MAX_TIMER_SECONDS, Math.round(seconds)));
      syncTimer(safeSec, Date.now() + safeSec * 1000, label);
    },
    [syncTimer]
  );

  return {
    durationSec: state.durationSec,
    endAtMs: state.endAtMs,
    activeLabel: state.label,
    syncTimer,
    startPreset,
  };
}

export interface KitchenTimerProps {
  durationSec: number;
  endAtMs: number | null;
  activeLabel?: string;
  onSyncState: (durationSec: number, endAtMs: number | null, label?: string) => void;
  compact?: boolean;
}

export const KitchenTimer: React.FC<KitchenTimerProps> = React.memo(
  ({ durationSec, endAtMs, activeLabel, onSyncState, compact = false }) => {
    const multi = useMultiKitchenTimers();
    const mapped: KitchenTimerItem[] =
      multi.timers.length > 0
        ? multi.timers
        : endAtMs !== null || activeLabel
          ? [
              createKitchenTimer({
                id: 'legacy',
                label: activeLabel ?? 'Timer',
                durationSec: durationSec || DEFAULT_TIMER_SECONDS,
                autoStart: false,
              }),
            ].map((t) =>
              endAtMs !== null ? { ...t, endAtMs, remainingSecWhenPaused: null } : t
            )
          : [];

    return (
      <MultiKitchenTimerBar
        timers={mapped}
        nowMs={multi.nowMs}
        muted={multi.muted}
        onToggleMute={multi.toggleMute}
        onStartTimer={(sec, label, opts) => {
          multi.startTimer(sec, label, opts);
          onSyncState(sec, Date.now() + sec * 1000, label);
        }}
        onTogglePlayPause={multi.togglePlayPause}
        onAdjust={multi.adjust}
        onRemove={multi.remove}
        onClearFinished={multi.clearFinished}
        compact={compact}
      />
    );
  }
);
