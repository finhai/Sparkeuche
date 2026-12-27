export interface StepDuration {
  label: string;
  seconds: number;
}

export interface StoredTimerState {
  durationSec: number;
  endAtMs: number | null;
  label?: string;
}

export interface KitchenTimerItem {
  id: string;
  label: string;
  durationSec: number;
  endAtMs: number | null;
  remainingSecWhenPaused: number | null;
  sourceStepNumber?: number;
  finished?: boolean;
  muted?: boolean;
}

export const KITCHEN_TIMER_STORAGE_KEY = 'sparkueche_kitchen_timer_v1';
export const KITCHEN_TIMERS_STORAGE_KEY = 'sparkueche_kitchen_timers_v2';
export const DEFAULT_TIMER_SECONDS = 600;
export const MIN_TIMER_SECONDS = 5;
export const MAX_TIMER_SECONDS = 12 * 3600;
export const MAX_ACTIVE_TIMERS = 8;

/**
 * Formats seconds as MM:SS, or H:MM:SS when >= 1 hour.
 */
export function formatTimerClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hours = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function parseLocaleNumber(raw: string): number {
  const normalized = raw.trim().replace(',', '.');
  if (normalized === '½') return 0.5;
  if (normalized === '¼') return 0.25;
  if (normalized === '¾') return 0.75;
  const num = Number.parseFloat(normalized);
  return Number.isFinite(num) ? num : NaN;
}

function formatDurationLabel(seconds: number): string {
  if (seconds >= 3600 && seconds % 3600 === 0) {
    return `${seconds / 3600} Std.`;
  }
  if (seconds >= 3600) {
    const hours = seconds / 3600;
    return `${String(Math.round(hours * 10) / 10).replace('.', ',')} Std.`;
  }
  if (seconds >= 60 && seconds % 60 === 0) {
    return `${seconds / 60} Min.`;
  }
  if (seconds >= 60) {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${String(secs).padStart(2, '0')} Min.`;
  }
  return `${seconds} Sek.`;
}

const STEP_DURATION_RE =
  /(?<![\d/.,])(\d+(?:[.,]\d+)?|[½¼¾])(?:\s*(?:[-–—]|bis)\s*(\d+(?:[.,]\d+)?))?\s*(Std\.?|Stunden?|Min\.?|Minuten?|Sek\.?|Sekunden?)\b(?![\w°%])/gi;

/**
 * Extracts clickable kitchen timer durations from German recipe step instructions.
 * For ranges like "4–5 Min.", picks the upper bound so users don't stop too early.
 * Deduplicates identical second values while preserving step order.
 */
export function extractStepDurations(stepText: string): StepDuration[] {
  if (!stepText || typeof stepText !== 'string') return [];
  const results: StepDuration[] = [];
  const seenSeconds = new Set<number>();

  STEP_DURATION_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = STEP_DURATION_RE.exec(stepText)) !== null) {
    const first = parseLocaleNumber(match[1]);
    const second = match[2] ? parseLocaleNumber(match[2]) : NaN;
    const rawValue = Number.isFinite(second) && second >= first ? second : first;
    if (!Number.isFinite(rawValue) || rawValue <= 0) continue;

    const unit = match[3].toLowerCase();
    let multiplier = 60;
    if (unit.startsWith('std') || unit.startsWith('stund')) {
      multiplier = 3600;
    } else if (unit.startsWith('sek')) {
      multiplier = 1;
    }

    const seconds = Math.round(rawValue * multiplier);
    if (seconds < MIN_TIMER_SECONDS || seconds > MAX_TIMER_SECONDS) continue;
    if (seenSeconds.has(seconds)) continue;

    seenSeconds.add(seconds);
    const isRange = Number.isFinite(second) && second > first;
    const label = isRange
      ? `${match[1]}–${match[2]} ${
          multiplier === 3600 ? 'Std.' : multiplier === 1 ? 'Sek.' : 'Min.'
        }`
      : formatDurationLabel(seconds);
    results.push({ label, seconds });
  }

  return results;
}

export function clampTimerSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return DEFAULT_TIMER_SECONDS;
  return Math.max(0, Math.min(MAX_TIMER_SECONDS, Math.round(seconds)));
}

export function clampActiveTimerSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return DEFAULT_TIMER_SECONDS;
  return Math.max(MIN_TIMER_SECONDS, Math.min(MAX_TIMER_SECONDS, Math.round(seconds)));
}

export function parseStoredTimerState(
  raw: string | null | undefined,
  nowMs = Date.now()
): StoredTimerState {
  if (!raw) return { durationSec: DEFAULT_TIMER_SECONDS, endAtMs: null };
  try {
    const parsed = JSON.parse(raw) as Partial<StoredTimerState>;
    const durationSec =
      typeof parsed.durationSec === 'number' && Number.isFinite(parsed.durationSec)
        ? clampTimerSeconds(parsed.durationSec)
        : DEFAULT_TIMER_SECONDS;
    const endAtMs =
      typeof parsed.endAtMs === 'number' && Number.isFinite(parsed.endAtMs) && parsed.endAtMs > nowMs
        ? parsed.endAtMs
        : null;
    const label = typeof parsed.label === 'string' && parsed.label.trim() ? parsed.label.trim().slice(0, 80) : undefined;
    return { durationSec, endAtMs, label };
  } catch {
    return { durationSec: DEFAULT_TIMER_SECONDS, endAtMs: null };
  }
}

export function serializeStoredTimerState(state: StoredTimerState): string {
  return JSON.stringify({
    durationSec: clampTimerSeconds(state.durationSec),
    endAtMs: state.endAtMs && Number.isFinite(state.endAtMs) ? state.endAtMs : null,
    ...(state.label ? { label: state.label.slice(0, 80) } : {}),
  });
}

// ---------------------------------------------------------------------------
// Multi-Timer Engine (v2) — concurrent timers, custom timers & PiP-safe status
// ---------------------------------------------------------------------------

function makeTimerId(nowMs: number, seq = Math.floor(Math.random() * 10000)): string {
  return `tmr-${nowMs.toString(36)}-${seq.toString(36)}`;
}

export function createKitchenTimer(params: {
  label?: string;
  durationSec: number;
  autoStart?: boolean;
  sourceStepNumber?: number;
  muted?: boolean;
  nowMs?: number;
  id?: string;
}): KitchenTimerItem {
  const now = params.nowMs ?? Date.now();
  const safeDuration = clampActiveTimerSeconds(params.durationSec);
  const autoStart = params.autoStart !== false;
  const cleanLabel = (params.label ?? '').trim().slice(0, 64) || formatDurationLabel(safeDuration);
  return {
    id: params.id ?? makeTimerId(now),
    label: cleanLabel,
    durationSec: safeDuration,
    endAtMs: autoStart ? now + safeDuration * 1000 : null,
    remainingSecWhenPaused: autoStart ? null : safeDuration,
    ...(params.sourceStepNumber ? { sourceStepNumber: params.sourceStepNumber } : {}),
    finished: false,
    ...(params.muted ? { muted: true } : {}),
  };
}

export function getTimerRemainingSec(timer: KitchenTimerItem, nowMs = Date.now()): number {
  if (timer.finished) return 0;
  if (timer.endAtMs !== null) {
    return Math.max(0, Math.ceil((timer.endAtMs - nowMs) / 1000));
  }
  if (typeof timer.remainingSecWhenPaused === 'number' && Number.isFinite(timer.remainingSecWhenPaused)) {
    return Math.max(0, Math.ceil(timer.remainingSecWhenPaused));
  }
  return clampTimerSeconds(timer.durationSec);
}

export function startKitchenTimer(timer: KitchenTimerItem, nowMs = Date.now()): KitchenTimerItem {
  const remaining = getTimerRemainingSec(timer, nowMs);
  const nextSec = remaining > 0 ? remaining : clampActiveTimerSeconds(timer.durationSec);
  return {
    ...timer,
    endAtMs: nowMs + nextSec * 1000,
    remainingSecWhenPaused: null,
    finished: false,
  };
}

export function pauseKitchenTimer(timer: KitchenTimerItem, nowMs = Date.now()): KitchenTimerItem {
  if (timer.endAtMs === null) return timer;
  const remaining = getTimerRemainingSec(timer, nowMs);
  if (remaining <= 0) {
    return { ...timer, endAtMs: null, remainingSecWhenPaused: 0, finished: true };
  }
  return {
    ...timer,
    endAtMs: null,
    remainingSecWhenPaused: remaining,
    finished: false,
  };
}

export function adjustKitchenTimer(
  timer: KitchenTimerItem,
  deltaSec: number,
  nowMs = Date.now()
): KitchenTimerItem {
  const cur = getTimerRemainingSec(timer, nowMs);
  const next = clampActiveTimerSeconds(cur + deltaSec);
  if (timer.endAtMs !== null) {
    return {
      ...timer,
      durationSec: Math.max(timer.durationSec, next),
      endAtMs: nowMs + next * 1000,
      remainingSecWhenPaused: null,
      finished: false,
    };
  }
  return {
    ...timer,
    durationSec: next,
    remainingSecWhenPaused: next,
    finished: false,
  };
}

export function markTimerFinished(timer: KitchenTimerItem): KitchenTimerItem {
  return {
    ...timer,
    endAtMs: null,
    remainingSecWhenPaused: 0,
    finished: true,
  };
}

export function addOrRestartTimer(
  timers: KitchenTimerItem[],
  nextTimer: KitchenTimerItem
): KitchenTimerItem[] {
  // Replace an identical step timer if still paused/finished so users don't get spam duplicates;
  // otherwise allow multiple distinct simultaneous timers up to MAX_ACTIVE_TIMERS.
  const withoutExactDuplicate = timers.filter(
    (t) =>
      !(
        nextTimer.sourceStepNumber &&
        t.sourceStepNumber === nextTimer.sourceStepNumber &&
        t.durationSec === nextTimer.durationSec &&
        t.label === nextTimer.label
      )
  );
  const nextList = [nextTimer, ...withoutExactDuplicate];
  return nextList.slice(0, MAX_ACTIVE_TIMERS);
}

export function removeKitchenTimer(timers: KitchenTimerItem[], id: string): KitchenTimerItem[] {
  return timers.filter((t) => t.id !== id);
}

export function getRunningTimers(timers: KitchenTimerItem[], nowMs = Date.now()): KitchenTimerItem[] {
  return timers.filter((t) => !t.finished && t.endAtMs !== null && t.endAtMs > nowMs);
}

export function getNextFinishingTimer(
  timers: KitchenTimerItem[],
  nowMs = Date.now()
): KitchenTimerItem | null {
  const running = getRunningTimers(timers, nowMs);
  if (running.length === 0) return null;
  return running.reduce((best, cur) =>
    (cur.endAtMs ?? Infinity) < (best.endAtMs ?? Infinity) ? cur : best
  );
}

export function parseStoredTimers(
  rawV2: string | null | undefined,
  legacyV1?: string | null | undefined,
  nowMs = Date.now()
): KitchenTimerItem[] {
  if (rawV2) {
    try {
      const parsed = JSON.parse(rawV2);
      if (Array.isArray(parsed)) {
        const out: KitchenTimerItem[] = [];
        for (const item of parsed) {
          if (!item || typeof item !== 'object') continue;
          const obj = item as Partial<KitchenTimerItem>;
          const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 64) : makeTimerId(nowMs, out.length);
          const durationSec =
            typeof obj.durationSec === 'number' && Number.isFinite(obj.durationSec)
              ? clampActiveTimerSeconds(obj.durationSec)
              : DEFAULT_TIMER_SECONDS;
          const label =
            typeof obj.label === 'string' && obj.label.trim()
              ? obj.label.trim().slice(0, 64)
              : formatDurationLabel(durationSec);
          const rawEnd =
            typeof obj.endAtMs === 'number' && Number.isFinite(obj.endAtMs) ? obj.endAtMs : null;
          // If a running timer expired while the app was closed/backgrounded, mark it finished clearly
          const expiredWhileAway = rawEnd !== null && rawEnd <= nowMs;
          const endAtMs = rawEnd !== null && rawEnd > nowMs ? rawEnd : null;
          const remainingSecWhenPaused =
            endAtMs !== null
              ? null
              : expiredWhileAway
                ? 0
                : typeof obj.remainingSecWhenPaused === 'number' &&
                    Number.isFinite(obj.remainingSecWhenPaused)
                  ? clampTimerSeconds(obj.remainingSecWhenPaused)
                  : durationSec;
          const finished = Boolean(obj.finished || expiredWhileAway);
          out.push({
            id,
            label,
            durationSec,
            endAtMs,
            remainingSecWhenPaused,
            ...(typeof obj.sourceStepNumber === 'number' && obj.sourceStepNumber > 0
              ? { sourceStepNumber: Math.round(obj.sourceStepNumber) }
              : {}),
            finished,
            ...(obj.muted ? { muted: true } : {}),
          });
          if (out.length >= MAX_ACTIVE_TIMERS) break;
        }
        return out;
      }
    } catch {
      // Fall through to legacy migration
    }
  }
  if (legacyV1) {
    const legacy = parseStoredTimerState(legacyV1, nowMs);
    if (legacy.endAtMs !== null || legacy.label) {
      return [
        createKitchenTimer({
          label: legacy.label ?? formatDurationLabel(legacy.durationSec),
          durationSec: legacy.durationSec || DEFAULT_TIMER_SECONDS,
          autoStart: false,
          nowMs,
        }),
      ].map((t) =>
        legacy.endAtMs !== null && legacy.endAtMs > nowMs
          ? { ...t, endAtMs: legacy.endAtMs, remainingSecWhenPaused: null }
          : t
      );
    }
  }
  return [];
}

export function serializeStoredTimers(timers: KitchenTimerItem[]): string {
  return JSON.stringify(
    timers.slice(0, MAX_ACTIVE_TIMERS).map((t) => ({
      id: t.id,
      label: t.label.slice(0, 64),
      durationSec: clampActiveTimerSeconds(t.durationSec),
      endAtMs: t.endAtMs && Number.isFinite(t.endAtMs) ? t.endAtMs : null,
      remainingSecWhenPaused:
        t.endAtMs !== null ? null : clampTimerSeconds(t.remainingSecWhenPaused ?? t.durationSec),
      ...(t.sourceStepNumber ? { sourceStepNumber: t.sourceStepNumber } : {}),
      ...(t.finished ? { finished: true } : {}),
      ...(t.muted ? { muted: true } : {}),
    }))
  );
}

/**
 * Calm, single-line status summary for Mobile PiP-safe Cooking Mode.
 */
export function formatCookingStatusLine(params: {
  currentStep: number;
  totalSteps: number;
  timers: KitchenTimerItem[];
  wakeLockActive: boolean;
  wakeLockUnsupported?: boolean;
  nowMs?: number;
}): string {
  const now = params.nowMs ?? Date.now();
  const parts: string[] = [];

  if (params.totalSteps > 0) {
    const safeCur = Math.max(1, Math.min(params.totalSteps, params.currentStep));
    parts.push(`Schritt ${safeCur}/${params.totalSteps}`);
  }

  const finishedCount = params.timers.filter((t) => t.finished).length;
  const running = getRunningTimers(params.timers, now);
  if (finishedCount > 0) {
    parts.push(
      finishedCount === 1 ? '1 Timer fertig' : `${finishedCount} Timer fertig`
    );
  } else if (running.length > 0) {
    const next = getNextFinishingTimer(params.timers, now);
    const clock = next ? formatTimerClock(getTimerRemainingSec(next, now)) : '';
    parts.push(
      running.length === 1
        ? `1 Timer läuft (${clock})`
        : `${running.length} Timer laufen (${clock})`
    );
  }

  if (params.wakeLockActive) {
    parts.push('Bildschirm bleibt an');
  } else if (params.wakeLockUnsupported) {
    parts.push('Display-Sperre manuell aus');
  }

  return parts.join(' · ');
}
