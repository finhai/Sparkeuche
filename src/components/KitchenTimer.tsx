import React, { useCallback, useEffect, useState } from 'react';
import { Bell, Clock, Minus, Pause, Play, Plus, RotateCcw, X } from 'lucide-react';
import {
  DEFAULT_TIMER_SECONDS,
  KITCHEN_TIMER_STORAGE_KEY,
  MAX_TIMER_SECONDS,
  extractStepDurations,
  formatTimerClock,
  parseStoredTimerState,
  serializeStoredTimerState,
} from '../lib/kitchenTimer';
import {
  getNotificationPermission,
  isNotificationSupported,
  sendBrowserNotification,
} from '../lib/notifications';

function playTimerChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [587.33, 880, 1174.66];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.16);
      gain.gain.setValueAtTime(0.0001, now + i * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.12, now + i * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.16 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.16);
      osc.stop(now + i * 0.16 + 0.38);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1000);
  } catch {
    // Ignore autoplay / audio context restrictions
  }
}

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
    const [nowMs, setNowMs] = useState(() => Date.now());
    const [doneAlert, setDoneAlert] = useState<string | null>(null);

    useEffect(() => {
      if (endAtMs === null) return;
      setDoneAlert(null);
      setNowMs(Date.now());
      const id = window.setInterval(() => {
        const now = Date.now();
        setNowMs(now);
        if (now >= endAtMs) {
          const finishedLabel = activeLabel || 'Küchen-Timer';
          setDoneAlert(finishedLabel);
          playTimerChime();
          onSyncState(0, null, activeLabel);
          if (isNotificationSupported() && getNotificationPermission() === 'granted') {
            sendBrowserNotification(
              'SparKüche Timer abgelaufen',
              `${finishedLabel} ist fertig.`,
              `timer-${now}`
            );
          }
        }
      }, 500);
      return () => window.clearInterval(id);
    }, [endAtMs, activeLabel, onSyncState]);

    const remainingSec =
      endAtMs !== null ? Math.max(0, Math.ceil((endAtMs - nowMs) / 1000)) : durationSec;
    const isRunning = endAtMs !== null;
    const btnSize = compact ? 'min-w-[44px] min-h-[44px]' : 'w-8 h-8';
    const presetClass = compact
      ? 'flex-1 min-h-[40px] px-2 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] tabular-nums cursor-pointer'
      : 'h-7 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/10 hover:border-[#C94B82]/50 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] tabular-nums cursor-pointer';

    return (
      <div
        role="region"
        aria-label="Küchen-Timer"
        className={`rounded-xl border transition-colors ${
          compact ? 'px-3.5 py-2.5 space-y-2.5' : 'px-4 py-3 space-y-2.5'
        } text-xs ${
          doneAlert
            ? 'bg-[#6EC494]/18 border-[#6EC494]/55'
            : isRunning
              ? 'bg-[#2A1B29] border-[#C94B82]/45'
              : 'bg-[#1D1620] border-[#F5EFF3]/10'
        }`}
      >
        <div className={`flex ${compact ? 'flex-col gap-2' : 'flex-wrap items-center justify-between gap-3'}`}>
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#CFC1CB] min-w-0">
              {doneAlert ? (
                <Bell className="w-3.5 h-3.5 text-[#6EC494] shrink-0" />
              ) : (
                <Clock className={`w-3.5 h-3.5 shrink-0 ${isRunning ? 'text-[#DE6B9C]' : 'text-[#A896A3]'}`} />
              )}
              <span className="truncate">
                {doneAlert
                  ? `Fertig: ${doneAlert}`
                  : activeLabel
                    ? `Timer · ${activeLabel}`
                    : 'Küchen-Timer'}
              </span>
            </span>
            {doneAlert && (
              <button
                type="button"
                onClick={() => setDoneAlert(null)}
                aria-label="Timer-Hinweis schließen"
                className="p-1 rounded text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-1.5 tabular-nums">
            <button
              type="button"
              onClick={() => {
                setDoneAlert(null);
                const next = Math.max(60, remainingSec - 60);
                onSyncState(next, isRunning ? Date.now() + next * 1000 : null, activeLabel);
              }}
              aria-label="1 Minute weniger"
              className={`${btnSize} rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer`}
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span
              data-testid="kitchen-timer-clock"
              className={`font-semibold text-[#F5EFF3] text-center ${
                compact ? 'text-lg min-w-[68px]' : 'text-base min-w-[64px]'
              }`}
            >
              {formatTimerClock(remainingSec)}
            </span>
            <button
              type="button"
              onClick={() => {
                setDoneAlert(null);
                const next = Math.min(MAX_TIMER_SECONDS, remainingSec + 60);
                onSyncState(next, isRunning ? Date.now() + next * 1000 : null, activeLabel);
              }}
              aria-label="1 Minute mehr"
              className={`${btnSize} rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer`}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setDoneAlert(null);
                if (isRunning) {
                  onSyncState(remainingSec, null, activeLabel);
                } else {
                  const startSec = remainingSec > 0 ? remainingSec : DEFAULT_TIMER_SECONDS;
                  setNowMs(Date.now());
                  onSyncState(startSec, Date.now() + startSec * 1000, activeLabel);
                }
              }}
              aria-label={isRunning ? 'Timer pausieren' : 'Timer starten'}
              className={`${
                compact ? 'min-w-[48px] min-h-[44px]' : 'w-9 h-8'
              } rounded-lg bg-[#6D214F] hover:bg-[#82285F] text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer`}
            >
              {isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setDoneAlert(null);
                onSyncState(DEFAULT_TIMER_SECONDS, null, undefined);
              }}
              aria-label="Timer zurücksetzen"
              className={`${btnSize} rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-[#A896A3] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[5, 10, 15, 25].map((mins) => (
            <button
              key={mins}
              type="button"
              onClick={() => {
                const sec = mins * 60;
                setDoneAlert(null);
                setNowMs(Date.now());
                onSyncState(sec, Date.now() + sec * 1000, `${mins} Min.`);
              }}
              className={presetClass}
            >
              {mins} Min.
            </button>
          ))}
        </div>
      </div>
    );
  }
);

export interface StepDurationChipsProps {
  stepText: string;
  stepNumber: number;
  onStartTimer: (seconds: number, label: string) => void;
  compact?: boolean;
  className?: string;
}

export const StepDurationChips: React.FC<StepDurationChipsProps> = ({
  stepText,
  stepNumber,
  onStartTimer,
  compact = false,
  className = '',
}) => {
  const durations = extractStepDurations(stepText);
  if (durations.length === 0) return null;
  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className || 'mt-2'}`}>
      {durations.map((dur) => (
        <button
          key={`${stepNumber}-${dur.seconds}`}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onStartTimer(dur.seconds, `Schritt ${stepNumber} · ${dur.label}`);
          }}
          aria-label={`Timer für Schritt ${stepNumber} (${dur.label}) starten`}
          className={`${
            compact ? 'min-h-[36px] px-2.5 text-xs' : 'h-7 px-2.5 text-[11px]'
          } inline-flex items-center gap-1 rounded-md bg-[#2A1B29] border border-[#DE6B9C]/35 hover:border-[#DE6B9C]/75 hover:bg-[#3A2237] text-[#F5EFF3] font-medium tabular-nums transition-colors cursor-pointer`}
        >
          <Clock className="w-3 h-3 text-[#DE6B9C] shrink-0" />
          {dur.label} starten
        </button>
      ))}
    </div>
  );
};
