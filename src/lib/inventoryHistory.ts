import type { InventoryItem } from './types';

export type InventoryHistoryKind = 'delete' | 'add' | 'consume' | 'edit' | 'bulk' | 'restore';

export interface InventoryHistoryEntry {
  id: string;
  label: string;
  timestamp: number;
  kind: InventoryHistoryKind;
  affectedCount: number;
  before: InventoryItem[];
  after: InventoryItem[];
}

export interface InventoryHistoryState {
  past: InventoryHistoryEntry[];
  future: InventoryHistoryEntry[];
}

export interface InventoryHistoryActionResult {
  history: InventoryHistoryState;
  nextItems: InventoryItem[];
  entry: InventoryHistoryEntry;
}

export const MAX_INVENTORY_HISTORY = 50;
export const MAX_PERSISTED_INVENTORY_HISTORY = 25;
export const INVENTORY_HISTORY_STORAGE_KEY = 'sparkueche_inventory_history_v1';

export const EMPTY_INVENTORY_HISTORY: InventoryHistoryState = {
  past: [],
  future: [],
};

let seqCounter = 0;

function nextHistoryId(): string {
  seqCounter += 1;
  return `ih-${Date.now().toString(36)}-${seqCounter.toString(36)}`;
}

export function cloneInventorySnapshot(items: InventoryItem[]): InventoryItem[] {
  return items.map((item) => ({
    ...item,
    tags: item.tags ? [...item.tags] : undefined,
    stock: item.stock
      ? {
          ...item.stock,
          openUnits: item.stock.openUnits.map((u) => ({ ...u })),
        }
      : undefined,
  }));
}

function stableItemSignature(item: InventoryItem): string {
  return JSON.stringify({
    id: item.id,
    name: item.name,
    quantity: item.quantity,
    amount: item.amount,
    category: item.category,
    status: item.status,
    shelfLifeDays: item.shelfLifeDays,
    expiresAt: item.expiresAt,
    storageLocation: item.storageLocation ?? '',
    store: item.store ?? '',
    priceEur: item.priceEur ?? null,
    scope: item.scope ?? 'household',
    tags: item.tags ?? [],
    notes: item.notes ?? '',
    barcode: item.barcode ?? '',
    photoVerified: Boolean(item.photoVerified),
    iconKey: item.iconKey,
    customImageDataUrl: item.customImageDataUrl ?? '',
    stock: item.stock ?? null,
  });
}

export function areInventorySnapshotsEqual(a: InventoryItem[], b: InventoryItem[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (stableItemSignature(a[i]) !== stableItemSignature(b[i])) {
      return false;
    }
  }
  return true;
}

function formatItemQtyHint(item: InventoryItem): string {
  if (item.stock?.openUnits?.length && item.stock.openUnits.length > 0) {
    const first = item.stock.openUnits[0];
    if (typeof first.remainingAmount === 'number' && first.unit) {
      return `${first.remainingAmount} ${first.unit === 'stk' ? 'Stk.' : first.unit}`;
    }
    return `${first.fillPercent}%`;
  }
  if (item.amount && item.amount.trim()) {
    return item.quantity !== 1 ? `${item.quantity} × ${item.amount.trim()}` : item.amount.trim();
  }
  return `${item.quantity} Stk.`;
}

function approximateItemTotal(item: InventoryItem): number {
  const st = item.stock;
  if (st) {
    const openSum = st.openUnits.reduce((acc, u) => {
      if (typeof u.remainingAmount === 'number') return acc + u.remainingAmount;
      return acc + (u.fillPercent / 100) * (st.packSize ?? 1);
    }, 0);
    return st.sealedCount * (st.packSize ?? 1) + openSum;
  }
  return item.quantity;
}

export function describeInventoryChange(
  before: InventoryItem[],
  after: InventoryItem[],
  explicitLabel?: string
): { label: string; kind: InventoryHistoryKind; affectedCount: number } {
  const beforeMap = new Map(before.map((it) => [it.id, it]));
  const afterMap = new Map(after.map((it) => [it.id, it]));

  const removed: InventoryItem[] = [];
  const added: InventoryItem[] = [];
  const changed: Array<{ prev: InventoryItem; next: InventoryItem }> = [];

  for (const prev of before) {
    const next = afterMap.get(prev.id);
    if (!next) {
      removed.push(prev);
    } else if (stableItemSignature(prev) !== stableItemSignature(next)) {
      changed.push({ prev, next });
    }
  }
  for (const next of after) {
    if (!beforeMap.has(next.id)) {
      added.push(next);
    }
  }

  const affectedCount = removed.length + added.length + changed.length;

  let kind: InventoryHistoryKind = 'edit';
  if (removed.length > 0 && added.length === 0 && changed.length === 0) {
    kind = removed.length > 1 ? 'bulk' : 'delete';
  } else if (added.length > 0 && removed.length === 0 && changed.length === 0) {
    kind = added.length > 1 ? 'bulk' : 'add';
  } else if (changed.length === 1 && removed.length === 0 && added.length === 0) {
    const prevTotal = approximateItemTotal(changed[0].prev);
    const nextTotal = approximateItemTotal(changed[0].next);
    kind = nextTotal < prevTotal - 0.001 ? 'consume' : 'edit';
  } else if (affectedCount > 1) {
    kind = 'bulk';
  }

  const trimmedExplicit = explicitLabel?.trim();
  if (trimmedExplicit) {
    return { label: trimmedExplicit, kind, affectedCount: Math.max(1, affectedCount) };
  }

  if (removed.length === 1 && added.length === 0 && changed.length === 0) {
    return { label: `„${removed[0].name}“ gelöscht`, kind: 'delete', affectedCount: 1 };
  }
  if (removed.length > 1 && added.length === 0 && changed.length === 0) {
    return { label: `${removed.length} Artikel gelöscht`, kind: 'bulk', affectedCount: removed.length };
  }
  if (added.length === 1 && removed.length === 0 && changed.length === 0) {
    return { label: `„${added[0].name}“ hinzugefügt`, kind: 'add', affectedCount: 1 };
  }
  if (added.length > 1 && removed.length === 0 && changed.length === 0) {
    return { label: `${added.length} Artikel hinzugefügt`, kind: 'bulk', affectedCount: added.length };
  }
  if (changed.length === 1 && removed.length === 0 && added.length === 0) {
    const { prev, next } = changed[0];
    const prevHint = formatItemQtyHint(prev);
    const nextHint = formatItemQtyHint(next);
    if (prevHint !== nextHint) {
      return {
        label: `„${next.name}“ (${prevHint} → ${nextHint})`,
        kind,
        affectedCount: 1,
      };
    }
    if ((prev.storageLocation ?? '') !== (next.storageLocation ?? '') && next.storageLocation) {
      return {
        label: `„${next.name}“ → ${next.storageLocation}`,
        kind: 'edit',
        affectedCount: 1,
      };
    }
    if (prev.name !== next.name) {
      return { label: `„${prev.name}“ umbenannt in „${next.name}“`, kind: 'edit', affectedCount: 1 };
    }
    return { label: `„${next.name}“ aktualisiert`, kind: 'edit', affectedCount: 1 };
  }
  if (changed.length > 1 && removed.length === 0 && added.length === 0) {
    const targetLoc = changed[0].next.storageLocation;
    if (targetLoc && changed.every((c) => c.next.storageLocation === targetLoc && c.prev.storageLocation !== targetLoc)) {
      return {
        label: `${changed.length} Artikel nach ${targetLoc} verschoben`,
        kind: 'bulk',
        affectedCount: changed.length,
      };
    }
    return {
      label: `${changed.length} Artikel bearbeitet`,
      kind: 'bulk',
      affectedCount: changed.length,
    };
  }
  if (removed.length > 0 && (added.length > 0 || changed.length > 0)) {
    return {
      label: `Vorrat angepasst (${affectedCount} Änderungen)`,
      kind: 'bulk',
      affectedCount,
    };
  }
  return {
    label: `Vorrat aktualisiert (${Math.max(1, affectedCount)} Artikel)`,
    kind,
    affectedCount: Math.max(1, affectedCount),
  };
}

export function pushInventoryHistory(
  history: InventoryHistoryState,
  before: InventoryItem[],
  after: InventoryItem[],
  options?: { label?: string; timestamp?: number; maxEntries?: number }
): { history: InventoryHistoryState; entry: InventoryHistoryEntry | null } {
  if (areInventorySnapshotsEqual(before, after)) {
    return { history, entry: null };
  }
  const maxEntries = options?.maxEntries ?? MAX_INVENTORY_HISTORY;
  const meta = describeInventoryChange(before, after, options?.label);
  const entry: InventoryHistoryEntry = {
    id: nextHistoryId(),
    label: meta.label,
    timestamp: options?.timestamp ?? Date.now(),
    kind: meta.kind,
    affectedCount: meta.affectedCount,
    before: cloneInventorySnapshot(before),
    after: cloneInventorySnapshot(after),
  };
  const nextPast = [...history.past, entry];
  const trimmedPast = nextPast.length > maxEntries ? nextPast.slice(nextPast.length - maxEntries) : nextPast;
  return {
    history: {
      past: trimmedPast,
      future: [],
    },
    entry,
  };
}

export function undoInventoryHistory(history: InventoryHistoryState): InventoryHistoryActionResult | null {
  if (history.past.length === 0) return null;
  const entry = history.past[history.past.length - 1];
  const nextPast = history.past.slice(0, -1);
  const nextFuture = [entry, ...history.future].slice(0, MAX_INVENTORY_HISTORY);
  return {
    history: { past: nextPast, future: nextFuture },
    nextItems: cloneInventorySnapshot(entry.before),
    entry,
  };
}

export function redoInventoryHistory(history: InventoryHistoryState): InventoryHistoryActionResult | null {
  if (history.future.length === 0) return null;
  const entry = history.future[0];
  const nextFuture = history.future.slice(1);
  const nextPast = [...history.past, entry].slice(-MAX_INVENTORY_HISTORY);
  return {
    history: { past: nextPast, future: nextFuture },
    nextItems: cloneInventorySnapshot(entry.after),
    entry,
  };
}

/**
 * Jumps directly back to the snapshot before `pastIndex` (0 = oldest, past.length - 1 = most recent).
 * All skipped entries move to the front of `future` so they can still be re-applied with Redo.
 */
export function jumpInventoryHistoryToPast(
  history: InventoryHistoryState,
  pastIndex: number
): InventoryHistoryActionResult | null {
  if (pastIndex < 0 || pastIndex >= history.past.length) return null;
  const targetEntry = history.past[pastIndex];
  const rolledBack = history.past.slice(pastIndex);
  const nextPast = history.past.slice(0, pastIndex);
  const nextFuture = [...rolledBack, ...history.future].slice(0, MAX_INVENTORY_HISTORY);
  return {
    history: { past: nextPast, future: nextFuture },
    nextItems: cloneInventorySnapshot(targetEntry.before),
    entry: targetEntry,
  };
}

/**
 * Jumps directly forward to the snapshot after `futureIndex` (0 = next redo step).
 * All entries up to and including `futureIndex` move back onto `past` so they can be undone again.
 */
export function jumpInventoryHistoryToFuture(
  history: InventoryHistoryState,
  futureIndex: number
): InventoryHistoryActionResult | null {
  if (futureIndex < 0 || futureIndex >= history.future.length) return null;
  const targetEntry = history.future[futureIndex];
  const reapplied = history.future.slice(0, futureIndex + 1);
  const nextFuture = history.future.slice(futureIndex + 1);
  const nextPast = [...history.past, ...reapplied].slice(-MAX_INVENTORY_HISTORY);
  return {
    history: { past: nextPast, future: nextFuture },
    nextItems: cloneInventorySnapshot(targetEntry.after),
    entry: targetEntry,
  };
}

function compactItemForHistoryStorage(item: InventoryItem): InventoryItem {
  // Drop oversized inline base64 photo blobs in persisted history to keep localStorage fast & within quota.
  // Current live inventory items still retain their full photos, and deleted items restore cleanly with name/stock/expiry.
  const hasInlinePhoto = Boolean(item.customImageDataUrl && item.customImageDataUrl.length > 2000);
  if (!hasInlinePhoto) return item;
  const { customImageDataUrl: _drop, ...rest } = item;
  return rest;
}

export function serializeInventoryHistoryForStorage(
  history: InventoryHistoryState,
  maxEntries = MAX_PERSISTED_INVENTORY_HISTORY
): string {
  const past = history.past.slice(-maxEntries).map((e) => ({
    ...e,
    before: e.before.map(compactItemForHistoryStorage),
    after: e.after.map(compactItemForHistoryStorage),
  }));
  const future = history.future.slice(0, Math.min(12, maxEntries)).map((e) => ({
    ...e,
    before: e.before.map(compactItemForHistoryStorage),
    after: e.after.map(compactItemForHistoryStorage),
  }));
  return JSON.stringify({ past, future });
}

function isValidHistoryEntry(val: unknown): val is InventoryHistoryEntry {
  if (!val || typeof val !== 'object') return false;
  const obj = val as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    typeof obj.label === 'string' &&
    typeof obj.timestamp === 'number' &&
    Array.isArray(obj.before) &&
    Array.isArray(obj.after)
  );
}

export function parseInventoryHistoryFromStorage(raw: string | null): InventoryHistoryState {
  if (!raw) return EMPTY_INVENTORY_HISTORY;
  try {
    const parsed = JSON.parse(raw) as { past?: unknown; future?: unknown };
    const past = Array.isArray(parsed.past)
      ? parsed.past.filter(isValidHistoryEntry).slice(-MAX_INVENTORY_HISTORY)
      : [];
    const future = Array.isArray(parsed.future)
      ? parsed.future.filter(isValidHistoryEntry).slice(0, MAX_INVENTORY_HISTORY)
      : [];
    return { past, future };
  } catch {
    return EMPTY_INVENTORY_HISTORY;
  }
}

export function formatHistoryRelativeTime(timestamp: number, now = Date.now()): string {
  const diffSec = Math.max(0, Math.round((now - timestamp) / 1000));
  if (diffSec < 10) return 'gerade eben';
  if (diffSec < 60) return `vor ${diffSec} Sek.`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `vor ${diffMin} Min.`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `vor ${diffHours} Std.`;
  try {
    return new Date(timestamp).toLocaleDateString('de-DE', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'älter';
  }
}
