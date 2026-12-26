type UpdateListener = (available: boolean) => void;

const SNOOZE_STORAGE_KEY = 'sparkueche_pwa_update_snooze_until';
export const PWA_UPDATE_SNOOZE_MS = 12 * 60 * 60 * 1000;

let updateAvailable = false;
let applyUpdateFn: (() => Promise<void> | void) | null = null;
const listeners = new Set<UpdateListener>();

function isSnoozed(nowMs = Date.now()): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    const raw = localStorage.getItem(SNOOZE_STORAGE_KEY);
    if (!raw) return false;
    const until = Number(raw);
    return Number.isFinite(until) && until > nowMs;
  } catch {
    return false;
  }
}

function setSnooze(untilMs: number | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (untilMs === null) localStorage.removeItem(SNOOZE_STORAGE_KEY);
    else localStorage.setItem(SNOOZE_STORAGE_KEY, String(untilMs));
  } catch {
    // ignore storage errors
  }
}

function notify(): void {
  for (const listener of listeners) {
    listener(updateAvailable);
  }
}

export function registerPwaUpdateHandler(
  fn: () => Promise<void> | void,
  opts?: { nowMs?: number }
): void {
  applyUpdateFn = fn;
  if (isSnoozed(opts?.nowMs)) {
    updateAvailable = false;
    notify();
    return;
  }
  updateAvailable = true;
  notify();
}

export function isPwaUpdateAvailable(): boolean {
  return updateAvailable;
}

export function subscribePwaUpdate(listener: UpdateListener): () => void {
  listeners.add(listener);
  listener(updateAvailable);
  return () => {
    listeners.delete(listener);
  };
}

export function dismissPwaUpdate(nowMs?: number): void {
  const ts = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
  setSnooze(ts + PWA_UPDATE_SNOOZE_MS);
  updateAvailable = false;
  notify();
}

export async function applyPwaUpdate(): Promise<void> {
  const fn = applyUpdateFn;
  setSnooze(null);
  updateAvailable = false;
  notify();
  if (fn) {
    await fn();
  } else if (typeof window !== 'undefined') {
    window.location.reload();
  }
}
