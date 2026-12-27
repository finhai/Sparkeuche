export interface StepDuration {
  label: string;
  seconds: number;
}

export interface StoredTimerState {
  durationSec: number;
  endAtMs: number | null;
  label?: string;
}

export const KITCHEN_TIMER_STORAGE_KEY = 'sparkueche_kitchen_timer_v1';
export const DEFAULT_TIMER_SECONDS = 600;
export const MIN_TIMER_SECONDS = 5;
export const MAX_TIMER_SECONDS = 12 * 3600;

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

export function parseStoredTimerState(raw: string | null | undefined): StoredTimerState {
  if (!raw) return { durationSec: DEFAULT_TIMER_SECONDS, endAtMs: null };
  try {
    const parsed = JSON.parse(raw) as Partial<StoredTimerState>;
    const durationSec =
      typeof parsed.durationSec === 'number' && Number.isFinite(parsed.durationSec)
        ? clampTimerSeconds(parsed.durationSec)
        : DEFAULT_TIMER_SECONDS;
    const endAtMs =
      typeof parsed.endAtMs === 'number' && Number.isFinite(parsed.endAtMs) && parsed.endAtMs > Date.now()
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
