export const ALLOWED_PHOTO_PROXY_HOSTS = new Set<string>([
  'images.openfoodfacts.org',
  'static.openfoodfacts.org',
  'images.openbeautyfacts.org',
  'static.openbeautyfacts.org',
  'images.openproductsfacts.org',
  'static.openproductsfacts.org',
  'upload.wikimedia.org',
  'de.wikipedia.org',
  'en.wikipedia.org',
  'products.dm-static.com',
]);

const MAX_PROXY_BYTES = 5 * 1024 * 1024;
const MAX_CACHE_ENTRY_BYTES = 512 * 1024;
const MAX_CACHE_ENTRIES = 120;
const PROXY_CACHE_TTL_MS = 30 * 60 * 1000;
const PROXY_TIMEOUT_MS = 6000;
const PROBE_TIMEOUT_MS = 2500;
const USER_AGENT = 'SparKueche/1.0 (https://github.com/finhai/Sparkeuche)';

interface CachedPhotoEntry {
  buffer: Uint8Array;
  contentType: string;
  cachedAt: number;
}

const photoCache = new Map<string, CachedPhotoEntry>();

function pruneCacheIfNeeded() {
  while (photoCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = photoCache.keys().next().value;
    if (!oldestKey) break;
    photoCache.delete(oldestKey);
  }
}

export function validatePhotoProxyUrl(rawUrl: string): URL | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || trimmed.length > 2048) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== '443') return null;
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_PHOTO_PROXY_HOSTS.has(host)) return null;
  return parsed;
}

export function clearPhotoProxyCache(): void {
  photoCache.clear();
}

export async function fetchProxiedPhoto(
  rawUrl: string,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<{
  ok: boolean;
  status: number;
  contentType?: string;
  body?: Uint8Array;
  error?: string;
}> {
  const initialUrl = validatePhotoProxyUrl(rawUrl);
  if (!initialUrl) {
    return { ok: false, status: 400, error: 'disallowed_photo_url' };
  }

  const cacheKey = initialUrl.toString();
  const cached = photoCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < PROXY_CACHE_TTL_MS) {
    // Touch LRU order
    photoCache.delete(cacheKey);
    photoCache.set(cacheKey, cached);
    return {
      ok: true,
      status: 200,
      contentType: cached.contentType,
      body: cached.buffer,
    };
  }

  let currentUrl = initialUrl;
  let res: Response | null = null;
  try {
    for (let hop = 0; hop < 3; hop += 1) {
      res = await fetchImpl(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8',
        },
        signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location') || '';
        const resolved = loc ? new URL(loc, currentUrl).toString() : '';
        const safeNext = validatePhotoProxyUrl(resolved);
        if (!safeNext) {
          return { ok: false, status: 403, error: 'disallowed_redirect_target' };
        }
        currentUrl = safeNext;
        res = null;
        continue;
      }
      break;
    }
  } catch {
    return { ok: false, status: 502, error: 'upstream_timeout' };
  }

  if (!res || !res.ok) {
    return { ok: false, status: res?.status === 404 ? 404 : 502, error: 'upstream_error' };
  }

  const rawType = (res.headers.get('content-type') || '').toLowerCase();
  const contentType = rawType.split(';')[0]?.trim() || '';
  if (!contentType.startsWith('image/') || contentType.includes('svg')) {
    return { ok: false, status: 415, error: 'invalid_image_content_type' };
  }

  const declaredLen = Number.parseInt(res.headers.get('content-length') || '', 10);
  if (Number.isFinite(declaredLen) && declaredLen > MAX_PROXY_BYTES) {
    return { ok: false, status: 413, error: 'image_too_large' };
  }

  try {
    const arr = new Uint8Array(await res.arrayBuffer());
    if (arr.byteLength === 0 || arr.byteLength > MAX_PROXY_BYTES) {
      return {
        ok: false,
        status: arr.byteLength === 0 ? 502 : 413,
        error: arr.byteLength === 0 ? 'empty_image' : 'image_too_large',
      };
    }

    if (arr.byteLength <= MAX_CACHE_ENTRY_BYTES) {
      photoCache.set(cacheKey, {
        buffer: arr,
        contentType,
        cachedAt: Date.now(),
      });
      pruneCacheIfNeeded();
    }

    return {
      ok: true,
      status: 200,
      contentType,
      body: arr,
    };
  } catch {
    return { ok: false, status: 502, error: 'image_read_failed' };
  }
}

export async function probeImageReachable(
  rawUrl: string,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<boolean> {
  const safeUrl = validatePhotoProxyUrl(rawUrl);
  if (!safeUrl) return false;
  if (photoCache.has(safeUrl.toString())) return true;
  try {
    const headRes = await fetchImpl(safeUrl.toString(), {
      method: 'HEAD',
      redirect: 'manual',
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (headRes.ok) {
      const ct = (headRes.headers.get('content-type') || '').toLowerCase();
      return ct.startsWith('image/') && !ct.includes('svg');
    }
    if (headRes.status === 405 || headRes.status === 403) {
      const rangeRes = await fetchImpl(safeUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': USER_AGENT,
          Range: 'bytes=0-1023',
        },
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      });
      if (!rangeRes.ok) return false;
      const ct = (rangeRes.headers.get('content-type') || '').toLowerCase();
      return ct.startsWith('image/') && !ct.includes('svg');
    }
    return false;
  } catch {
    return false;
  }
}
