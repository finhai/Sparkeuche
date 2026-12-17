import type { InventoryCategory, ShoppingPriority } from './types';

export const OFFLINE_QUEUE_STORAGE_KEY = 'sparkueche_offline_queue_v1';

export type OfflineMutation =
  | {
      id: string;
      createdAt: string;
      kind: 'toggle_shopping';
      payload: { id: string; checked: boolean };
    }
  | {
      id: string;
      createdAt: string;
      kind: 'create_shopping';
      payload: {
        item: string;
        store: string;
        category?: InventoryCategory | string;
        priority?: ShoppingPriority;
        note?: string;
        offerStore?: string;
        offerProduct?: string;
        offerPrice?: number;
        plannedBuyDate?: string;
        plannedBuyLabel?: string;
      };
    }
  | {
      id: string;
      createdAt: string;
      kind: 'clear_checked_shopping';
      payload: Record<string, never>;
    }
  | {
      id: string;
      createdAt: string;
      kind: 'patch_inventory';
      payload: { id: string; patch: Record<string, unknown> };
    }
  | {
      id: string;
      createdAt: string;
      kind: 'delete_inventory';
      payload: { id: string };
    };

export type NewOfflineMutation =
  | { kind: 'toggle_shopping'; payload: { id: string; checked: boolean } }
  | {
      kind: 'create_shopping';
      payload: {
        item: string;
        store: string;
        category?: InventoryCategory | string;
        priority?: ShoppingPriority;
        note?: string;
        offerStore?: string;
        offerProduct?: string;
        offerPrice?: number;
        plannedBuyDate?: string;
        plannedBuyLabel?: string;
      };
    }
  | { kind: 'clear_checked_shopping'; payload: Record<string, never> }
  | { kind: 'patch_inventory'; payload: { id: string; patch: Record<string, unknown> } }
  | { kind: 'delete_inventory'; payload: { id: string } };

type QueueListener = (snapshot: { count: number; syncing: boolean }) => void;

const listeners = new Set<QueueListener>();
let isFlushing = false;

const VALID_MUTATION_KINDS = new Set([
  'toggle_shopping',
  'create_shopping',
  'clear_checked_shopping',
  'patch_inventory',
  'delete_inventory',
]);

function isValidMutationRecord(raw: unknown): raw is OfflineMutation {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const rec = raw as { kind?: unknown; payload?: unknown };
  if (typeof rec.kind !== 'string' || !VALID_MUTATION_KINDS.has(rec.kind)) return false;
  if (!rec.payload || typeof rec.payload !== 'object' || Array.isArray(rec.payload)) return false;
  return true;
}

function readRawQueue(): OfflineMutation[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidMutationRecord);
  } catch {
    return [];
  }
}

function writeRawQueue(items: OfflineMutation[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(OFFLINE_QUEUE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(items));
    }
  } catch {
    // Ignore storage quota issues
  }
  notifyListeners(items.length);
}

function notifyListeners(count = readRawQueue().length): void {
  const snap = { count, syncing: isFlushing };
  for (const listener of listeners) {
    try {
      listener(snap);
    } catch {
      // Never allow one broken subscriber to prevent others from updating
    }
  }
}

export function subscribeOfflineQueue(listener: QueueListener): () => void {
  listeners.add(listener);
  try {
    listener({ count: readRawQueue().length, syncing: isFlushing });
  } catch {
    // Ignore listener error on initial notify
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === OFFLINE_QUEUE_STORAGE_KEY) {
      try {
        listener({ count: readRawQueue().length, syncing: isFlushing });
      } catch {
        // Ignore listener error
      }
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

export function getOfflineQueue(): OfflineMutation[] {
  return readRawQueue();
}

export function getOfflineQueueCount(): number {
  return readRawQueue().length;
}

export function isOfflineQueueFlushing(): boolean {
  return isFlushing;
}

export function isNetworkUnavailableError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return true;
  }
  if (err && typeof err === 'object') {
    const status = (err as { status?: unknown }).status;
    if (typeof status === 'number' && (status === 0 || status === 502 || status === 503 || status === 504)) {
      return true;
    }
  }
  if (err instanceof TypeError) {
    return true;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err ?? '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('offline')
  );
}

export function enqueueOfflineMutation(entry: NewOfflineMutation): void {
  const current = readRawQueue();
  const nextEntry: OfflineMutation = {
    id: `oq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    ...entry,
  } as OfflineMutation;

  if (nextEntry.kind === 'toggle_shopping') {
    // Coalesce repeated toggles for the same shopping item id
    const filtered = current.filter(
      (q) => !(q.kind === 'toggle_shopping' && q.payload.id === nextEntry.payload.id)
    );
    filtered.push(nextEntry);
    writeRawQueue(filtered);
    return;
  }

  if (nextEntry.kind === 'patch_inventory') {
    const idx = current.findIndex(
      (q) => q.kind === 'patch_inventory' && q.payload.id === nextEntry.payload.id
    );
    if (idx >= 0) {
      const existing = current[idx] as Extract<OfflineMutation, { kind: 'patch_inventory' }>;
      const merged = [...current];
      merged[idx] = {
        ...nextEntry,
        payload: {
          id: nextEntry.payload.id,
          patch: { ...existing.payload.patch, ...nextEntry.payload.patch },
        },
      };
      writeRawQueue(merged);
      return;
    }
  }

  if (nextEntry.kind === 'delete_inventory') {
    const filtered = current.filter(
      (q) => !(q.kind === 'patch_inventory' && q.payload.id === nextEntry.payload.id)
    );
    filtered.push(nextEntry);
    writeRawQueue(filtered);
    return;
  }

  writeRawQueue([...current, nextEntry]);
}

export async function flushOfflineQueue(
  execute: (mutation: OfflineMutation) => Promise<void>
): Promise<{ flushed: number; remaining: number }> {
  if (isFlushing) {
    return { flushed: 0, remaining: readRawQueue().length };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { flushed: 0, remaining: readRawQueue().length };
  }
  const initial = readRawQueue();
  if (initial.length === 0) {
    return { flushed: 0, remaining: 0 };
  }

  isFlushing = true;
  notifyListeners(initial.length);

  let flushed = 0;
  let remaining = [...initial];

  try {
    for (let i = 0; i < initial.length; i += 1) {
      const item = initial[i];
      try {
        await execute(item);
        flushed += 1;
        remaining = remaining.slice(1);
        writeRawQueue(remaining);
      } catch (err) {
        if (isNetworkUnavailableError(err)) {
          break;
        }
        const status = (err as { status?: unknown } | null)?.status;
        if (typeof status === 'number' && status === 401) {
          break;
        }
        // Drop permanent client/404/400 entries so queue never wedges permanently
        remaining = remaining.slice(1);
        writeRawQueue(remaining);
      }
    }
  } finally {
    isFlushing = false;
    notifyListeners(readRawQueue().length);
  }

  return { flushed, remaining: readRawQueue().length };
}
