import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApiError } from './api';
import {
  CHUNK_RELOAD_STORAGE_KEY,
  extractErrorMessage,
  isBenignBrowserNoise,
  isChunkLoadError,
  isQuotaExceededError,
  repairCorruptedLocalStorage,
  safeJsonParse,
  tryRecoverFromChunkError,
  writeLocalStorageWithQuotaRecovery,
} from './crashRecovery';
import { OFFLINE_QUEUE_STORAGE_KEY, getOfflineQueue, subscribeOfflineQueue } from './offlineQueue';

function createMemoryStorage(initial: Record<string, string> = {}, opts?: { quotaKeyLimit?: number }): Storage {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      if (opts?.quotaKeyLimit !== undefined && !map.has(key) && map.size >= opts.quotaKeyLimit) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      map.set(key, String(value));
    },
  };
}

test('isChunkLoadError detects stale Vite/Webpack chunk failures and ignores ordinary errors', () => {
  assert.equal(
    isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: /assets/Foo-123.js')),
    true
  );
  assert.equal(isChunkLoadError(new Error('Importing a module script failed.')), true);
  const chunkErr = new Error('chunk 4 missing');
  chunkErr.name = 'ChunkLoadError';
  assert.equal(isChunkLoadError(chunkErr), true);
  assert.equal(isChunkLoadError(new Error('Unable to preload CSS for /assets/foo.css')), true);

  assert.equal(isChunkLoadError(new TypeError('Cannot read properties of undefined')), false);
  assert.equal(isChunkLoadError('Netzwerkfehler'), false);
});

test('tryRecoverFromChunkError reloads once per cooldown window and prevents infinite loops', () => {
  const session = createMemoryStorage();
  let reloads = 0;

  const first = tryRecoverFromChunkError(
    new Error('Failed to fetch dynamically imported module'),
    { nowMs: 100_000, storage: session, reload: () => { reloads += 1; } }
  );
  assert.equal(first, true);
  assert.equal(reloads, 1);
  assert.equal(session.getItem(CHUNK_RELOAD_STORAGE_KEY), '100000');

  // Immediate repeat within 30s must NOT reload again
  const second = tryRecoverFromChunkError(
    new Error('Failed to fetch dynamically imported module'),
    { nowMs: 110_000, storage: session, reload: () => { reloads += 1; } }
  );
  assert.equal(second, false);
  assert.equal(reloads, 1);

  // After cooldown expires (>30s), another deploy reload is allowed
  const third = tryRecoverFromChunkError(
    new Error('Importing a module script failed.'),
    { nowMs: 135_000, storage: session, reload: () => { reloads += 1; } }
  );
  assert.equal(third, true);
  assert.equal(reloads, 2);
});

test('writeLocalStorageWithQuotaRecovery prunes non-essential caches on QuotaExceededError', () => {
  const storage = createMemoryStorage(
    {
      sparkueche_photo_cache_v1: '{"cached":true}',
      sparkueche_local_catalog_v1: '[{"name":"Tomaten"}]',
    },
    { quotaKeyLimit: 2 }
  );

  const err = new Error('Quota');
  err.name = 'QuotaExceededError';
  assert.equal(isQuotaExceededError(err), true);

  const res = writeLocalStorageWithQuotaRecovery('sparkueche_state_v1', '{"inventory":[]}', {
    storage,
  });
  assert.equal(res.ok, true);
  assert.ok(res.pruned.includes('sparkueche_photo_cache_v1'));
  assert.equal(storage.getItem('sparkueche_state_v1'), '{"inventory":[]}');
});

test('repairCorruptedLocalStorage clears invalid JSON and filters corrupt offline queue entries', () => {
  const storage = createMemoryStorage({
    sparkueche_state_v1: '{broken-json',
    sparkueche_mobile_session_v1: '[1,2,3]',
    sparkueche_offline_queue_v1: JSON.stringify([
      { id: '1', createdAt: '2026-12-17T00:00:00Z', kind: 'clear_checked_shopping', payload: {} },
      { bogus: true },
      'corrupt-entry',
    ]),
    sparkueche_photo_cache_v1: '{"old":1}',
  });

  const result = repairCorruptedLocalStorage(storage);
  assert.equal(storage.getItem('sparkueche_state_v1'), null);
  assert.equal(storage.getItem('sparkueche_mobile_session_v1'), null);
  assert.equal(storage.getItem('sparkueche_photo_cache_v1'), null);
  assert.ok(result.removed.includes('sparkueche_state_v1'));
  assert.ok(result.repaired.includes('sparkueche_offline_queue_v1'));

  const cleanedQueue = safeJsonParse<unknown[]>(storage.getItem('sparkueche_offline_queue_v1'), []);
  assert.equal(cleanedQueue.length, 1);
});

test('offlineQueue readRawQueue ignores corrupt entries and isolates failing listeners', () => {
  const mockLocalStorage = createMemoryStorage({
    [OFFLINE_QUEUE_STORAGE_KEY]: JSON.stringify([
      { id: 'ok-1', createdAt: '2026-12-17T00:00:00Z', kind: 'clear_checked_shopping', payload: {} },
      { id: 'bad-1', kind: 'unknown_kind', payload: {} },
      null,
    ]),
  });

  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: mockLocalStorage,
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  try {
    const queue = getOfflineQueue();
    assert.equal(queue.length, 1);
    assert.equal(queue[0].kind, 'clear_checked_shopping');

    const unsub = subscribeOfflineQueue(() => {
      throw new Error('broken listener');
    });
    unsub();
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('buildApiError formats gateway 502/503/504 errors cleanly and handles Retry-After', () => {
  const gatewayErr = buildApiError(502, null, null);
  assert.equal(gatewayErr.status, 502);
  assert.match(gatewayErr.message, /vorübergehend nicht erreichbar/i);

  const retryErr = buildApiError(503, { detail: 'Speicher voll' }, '5');
  assert.equal(retryErr.status, 503);
  assert.equal(retryErr.retryAfterSeconds, 5);
  assert.match(retryErr.message, /5 Sekunden/);
});

test('isBenignBrowserNoise and extractErrorMessage work safely for arbitrary inputs', () => {
  assert.equal(isBenignBrowserNoise('ResizeObserver loop limit exceeded'), true);
  assert.equal(isBenignBrowserNoise('TypeError: x is null', 'chrome-extension://abc/content.js'), true);
  assert.equal(isBenignBrowserNoise('TypeError: failed', '/assets/index.js'), false);
  assert.equal(extractErrorMessage(null, 'Fallback'), 'Fallback');
  assert.equal(extractErrorMessage('  Kurze Meldung  '), 'Kurze Meldung');
});
