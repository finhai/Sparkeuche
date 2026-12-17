import React from 'react';

export const CHUNK_RELOAD_STORAGE_KEY = 'sparkueche_chunk_reload_at_v1';
export const CRASH_LOG_STORAGE_KEY = 'sparkueche_recent_crashes_v1';
const CHUNK_RELOAD_COOLDOWN_MS = 30_000;
const MAX_CRASH_LOG_ENTRIES = 12;

export const RECOVERABLE_STORAGE_KEYS = [
  'sparkueche_state_v1',
  'sparkueche_server_snapshot_v1',
  'sparkueche_mobile_session_v1',
  'sparkueche_ui_session_v1',
  'sparkueche_offline_queue_v1',
] as const;

export const PRUNABLE_CACHE_KEYS = [
  'sparkueche_photo_cache_v1',
  'sparkueche_local_catalog_v1',
  'sparkueche_mobile_session_v1',
  'sparkueche_server_snapshot_v1',
] as const;

export interface CrashRecord {
  ts: string;
  source: string;
  message: string;
}

const inMemoryCrashRing: CrashRecord[] = [];
let globalHandlersInstalled = false;

export function extractErrorMessage(err: unknown, fallback = 'Unbekannter Anwendungsfehler.'): string {
  if (err instanceof Error) {
    return (err.message || fallback).trim().slice(0, 400);
  }
  if (typeof err === 'string') {
    return (err.trim() || fallback).slice(0, 400);
  }
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message?: unknown }).message ?? '').trim();
    if (msg) return msg.slice(0, 400);
  }
  return fallback;
}

export function isChunkLoadError(err: unknown): boolean {
  const name = err instanceof Error ? err.name : '';
  const msg = extractErrorMessage(err, '').toLowerCase();
  if (name === 'ChunkLoadError') return true;
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('loading chunk') ||
    msg.includes('loading css chunk') ||
    msg.includes('unable to preload css')
  );
}

export function isBenignBrowserNoise(message: string, filename = ''): boolean {
  const lower = message.toLowerCase();
  const fileLower = filename.toLowerCase();
  if (
    lower.includes('resizeobserver loop limit exceeded') ||
    lower.includes('resizeobserver loop completed with undelivered notifications')
  ) {
    return true;
  }
  if (
    fileLower.startsWith('chrome-extension://') ||
    fileLower.startsWith('moz-extension://') ||
    fileLower.startsWith('safari-extension://')
  ) {
    return true;
  }
  return false;
}

export function shouldAttemptChunkReload(nowMs = Date.now(), storage?: Pick<Storage, 'getItem'> | null): boolean {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.sessionStorage : null);
    if (!store) return false;
    const raw = store.getItem(CHUNK_RELOAD_STORAGE_KEY);
    if (!raw) return true;
    const lastMs = Number(raw);
    if (!Number.isFinite(lastMs)) return true;
    return nowMs - lastMs >= CHUNK_RELOAD_COOLDOWN_MS;
  } catch {
    return false;
  }
}

export function tryRecoverFromChunkError(
  err: unknown,
  opts?: {
    nowMs?: number;
    storage?: Storage | null;
    reload?: () => void;
  }
): boolean {
  if (!isChunkLoadError(err)) return false;
  const nowMs = opts?.nowMs ?? Date.now();
  const store = opts?.storage ?? (typeof window !== 'undefined' ? window.sessionStorage : null);
  if (!shouldAttemptChunkReload(nowMs, store)) {
    return false;
  }
  try {
    store?.setItem(CHUNK_RELOAD_STORAGE_KEY, String(nowMs));
  } catch {
    return false;
  }
  const doReload =
    opts?.reload ??
    (typeof window !== 'undefined' ? () => window.location.reload() : undefined);
  if (doReload) {
    doReload();
    return true;
  }
  return false;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  retries = 1
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        return await factory();
      } catch (err) {
        lastError = err;
        if (attempt < retries) {
          await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
        }
      }
    }
    tryRecoverFromChunkError(lastError);
    throw lastError;
  });
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed === undefined || parsed === null ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = 'name' in err ? String((err as { name?: unknown }).name ?? '') : '';
  const code = 'code' in err ? Number((err as { code?: unknown }).code ?? 0) : 0;
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    code === 22 ||
    code === 1014
  );
}

export function writeLocalStorageWithQuotaRecovery(
  key: string,
  value: string,
  opts?: {
    storage?: Storage | null;
    prunableKeys?: readonly string[];
  }
): { ok: boolean; pruned: string[] } {
  const store = opts?.storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return { ok: false, pruned: [] };

  try {
    store.setItem(key, value);
    return { ok: true, pruned: [] };
  } catch (err) {
    if (!isQuotaExceededError(err)) {
      return { ok: false, pruned: [] };
    }
    const candidates = opts?.prunableKeys ?? PRUNABLE_CACHE_KEYS;
    const pruned: string[] = [];
    for (const cacheKey of candidates) {
      if (cacheKey === key) continue;
      try {
        if (store.getItem(cacheKey) !== null) {
          store.removeItem(cacheKey);
          pruned.push(cacheKey);
        }
        store.setItem(key, value);
        return { ok: true, pruned };
      } catch {
        // Continue pruning older non-essential caches
      }
    }
    return { ok: false, pruned };
  }
}

export function repairCorruptedLocalStorage(storage?: Storage | null): { removed: string[]; repaired: string[] } {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  const removed: string[] = [];
  const repaired: string[] = [];
  if (!store) return { removed, repaired };

  const inspectJsonKey = (key: string, validator: (parsed: unknown) => boolean) => {
    try {
      const raw = store.getItem(key);
      if (raw === null) return;
      const parsed = JSON.parse(raw);
      if (!validator(parsed)) {
        store.removeItem(key);
        removed.push(key);
      }
    } catch {
      try {
        store.removeItem(key);
        removed.push(key);
      } catch {
        // Ignore storage restrictions
      }
    }
  };

  inspectJsonKey('sparkueche_state_v1', (p) =>
    Boolean(p && typeof p === 'object' && Array.isArray((p as { inventory?: unknown }).inventory))
  );
  inspectJsonKey('sparkueche_server_snapshot_v1', (p) =>
    Boolean(
      p &&
        typeof p === 'object' &&
        (p as { state?: { inventory?: unknown } }).state &&
        Array.isArray((p as { state: { inventory?: unknown } }).state.inventory)
    )
  );
  inspectJsonKey('sparkueche_mobile_session_v1', (p) => Boolean(p && typeof p === 'object' && !Array.isArray(p)));
  inspectJsonKey('sparkueche_ui_session_v1', (p) => Boolean(p && typeof p === 'object' && !Array.isArray(p)));

  try {
    const rawQueue = store.getItem('sparkueche_offline_queue_v1');
    if (rawQueue !== null) {
      const parsed = JSON.parse(rawQueue);
      if (!Array.isArray(parsed)) {
        store.removeItem('sparkueche_offline_queue_v1');
        removed.push('sparkueche_offline_queue_v1');
      } else {
        const valid = parsed.filter(
          (item) =>
            item &&
            typeof item === 'object' &&
            typeof (item as { kind?: unknown }).kind === 'string' &&
            (item as { payload?: unknown }).payload &&
            typeof (item as { payload?: unknown }).payload === 'object'
        );
        if (valid.length !== parsed.length) {
          if (valid.length === 0) {
            store.removeItem('sparkueche_offline_queue_v1');
            removed.push('sparkueche_offline_queue_v1');
          } else {
            store.setItem('sparkueche_offline_queue_v1', JSON.stringify(valid));
            repaired.push('sparkueche_offline_queue_v1');
          }
        }
      }
    }
  } catch {
    try {
      store.removeItem('sparkueche_offline_queue_v1');
      removed.push('sparkueche_offline_queue_v1');
    } catch {
      // Ignore
    }
  }

  for (const cacheKey of PRUNABLE_CACHE_KEYS) {
    if (cacheKey === 'sparkueche_server_snapshot_v1' || cacheKey === 'sparkueche_mobile_session_v1') continue;
    try {
      if (store.getItem(cacheKey) !== null) {
        store.removeItem(cacheKey);
        removed.push(cacheKey);
      }
    } catch {
      // Ignore
    }
  }

  return { removed, repaired };
}

export function resetAllLocalRecoveryCaches(storage?: Storage | null): void {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  for (const key of [...RECOVERABLE_STORAGE_KEYS, ...PRUNABLE_CACHE_KEYS]) {
    try {
      store.removeItem(key);
    } catch {
      // Ignore
    }
  }
}

export function recordCrashEvent(source: string, err: unknown): void {
  const entry: CrashRecord = {
    ts: new Date().toISOString(),
    source: source.slice(0, 48),
    message: extractErrorMessage(err),
  };
  inMemoryCrashRing.push(entry);
  if (inMemoryCrashRing.length > MAX_CRASH_LOG_ENTRIES) {
    inMemoryCrashRing.splice(0, inMemoryCrashRing.length - MAX_CRASH_LOG_ENTRIES);
  }
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(CRASH_LOG_STORAGE_KEY, JSON.stringify(inMemoryCrashRing));
    }
  } catch {
    // Ignore storage quota issues
  }
}

export function getRecentCrashEvents(): CrashRecord[] {
  return [...inMemoryCrashRing];
}

export function installGlobalErrorHandlers(): () => void {
  if (typeof window === 'undefined' || globalHandlersInstalled) {
    return () => {};
  }
  globalHandlersInstalled = true;

  const onError = (event: ErrorEvent) => {
    const err = event.error ?? event.message;
    const msg = extractErrorMessage(err, '');
    if (isBenignBrowserNoise(msg, event.filename || '')) {
      return;
    }
    recordCrashEvent('window.error', err);
    if (tryRecoverFromChunkError(err)) {
      event.preventDefault?.();
    }
  };

  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    const msg = extractErrorMessage(reason, '');
    if (isBenignBrowserNoise(msg)) {
      return;
    }
    recordCrashEvent('unhandledrejection', reason);
    if (tryRecoverFromChunkError(reason)) {
      event.preventDefault?.();
    }
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onUnhandledRejection);

  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onUnhandledRejection);
    globalHandlersInstalled = false;
  };
}
