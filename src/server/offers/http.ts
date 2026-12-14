import dns from 'node:dns';
import net from 'node:net';

export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
export const MAX_CUSTOM_STORES = 15;
export const MAX_STORES_PER_REQUEST = 25;

export function getIsoWeekKey(date: Date = new Date()): string {
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function isPrivateIp(ip: string): boolean {
  const clean = ip.split('%')[0].toLowerCase();
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map((n) => Number.parseInt(n, 10));
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80')) return true;
    if (clean.startsWith('::ffff:')) {
      return isPrivateIp(clean.slice('::ffff:'.length));
    }
    return false;
  }
  return true;
}

export async function assertSafePublicHttpUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL((rawUrl || '').trim());
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Nur HTTP(S)-URLs sind erlaubt.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs mit eingebetteten Zugangsdaten sind nicht erlaubt.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.localhost')) {
    throw new Error(`Lokaler Hostname nicht erlaubt: ${host}`);
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error(`Nicht-öffentliche IP nicht erlaubt: ${host}`);
    }
    return parsed;
  }
  const records = await dns.promises.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error(`Hostname konnte nicht aufgelöst werden: ${host}`);
  }
  for (const rec of records) {
    if (isPrivateIp(rec.address)) {
      throw new Error(`DNS-Ziel zeigt auf nicht-öffentliche IP: ${rec.address}`);
    }
  }
  return parsed;
}

export async function safeFetchResponse(
  rawUrl: string,
  headers: Record<string, string>,
  timeoutMs = 9000,
  signal?: AbortSignal,
  maxBytes = MAX_RESPONSE_BYTES
): Promise<{ status: number; contentType: string; text: string; finalUrl: string }> {
  let current = rawUrl;
  for (let hop = 0; hop < 4; hop += 1) {
    await assertSafePublicHttpUrl(current);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const res = await fetch(current, {
        method: 'GET',
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) {
          return {
            status: res.status,
            contentType: (res.headers.get('content-type') || '').toLowerCase(),
            text: '',
            finalUrl: current,
          };
        }
        current = new URL(loc, current).toString();
        continue;
      }
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('application/pdf')) {
        return { status: res.status, contentType, text: '', finalUrl: current };
      }
      const rawLength = Number.parseInt(res.headers.get('content-length') || '', 10);
      if (Number.isFinite(rawLength) && rawLength > maxBytes) {
        await res.body?.cancel().catch(() => {});
        throw new Error(`Antwort überschreitet Größenlimit (${Math.round(maxBytes / (1024 * 1024))} MB).`);
      }
      let buf: Buffer;
      if (res.body) {
        const reader = res.body.getReader();
        const chunks: Uint8Array[] = [];
        let totalBytes = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            totalBytes += value.byteLength;
            if (totalBytes > maxBytes) {
              await reader.cancel().catch(() => {});
              throw new Error(`Antwort überschreitet Größenlimit (${Math.round(maxBytes / (1024 * 1024))} MB).`);
            }
            chunks.push(value);
          }
        }
        buf = Buffer.concat(chunks, totalBytes);
      } else {
        buf = Buffer.from(await res.arrayBuffer());
        if (buf.byteLength > maxBytes) {
          throw new Error(`Antwort überschreitet Größenlimit (${Math.round(maxBytes / (1024 * 1024))} MB).`);
        }
      }
      return {
        status: res.status,
        contentType,
        text: buf.toString('utf-8'),
        finalUrl: current,
      };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
  throw new Error('Zu viele HTTP-Weiterleitungen.');
}

export function decodeHtmlEntities(input: string): string {
  return (input || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number.parseInt(num, 10);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    });
}

export function parsePriceNumber(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return val > 0 ? Math.round(val * 100) / 100 : 0;
  }
  if (typeof val !== 'string') return 0;
  let text = val.replace(/\u00a0/g, ' ').replace(/EUR|€/gi, '').trim();
  if (text.includes(',') && text.includes('.') && text.lastIndexOf(',') > text.lastIndexOf('.')) {
    text = text.replace(/\./g, '');
  }
  const m = text.match(/\d+(?:[.,]\d{1,2})?/);
  if (!m) return 0;
  const parsed = Number.parseFloat(m[0].replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 0;
}

export function splitDescriptionUnitAndBasePrice(desc: string): { unit: string; basePrice: string } {
  const clean = decodeHtmlEntities(desc).replace(/\s+/g, ' ').trim();
  if (!clean) return { unit: '', basePrice: '' };
  let basePrice = '';
  let remainder = clean;
  const bpMatch = clean.match(
    /\(([^()]*\d+[.,]\d+\s*(?:€|EUR)?[^()]*=[^()]*|\d+\s*(?:kg|g|l|ml|Stk\.?)\s*=\s*\d+[.,]\d+[^()]*)\)/i
  );
  if (bpMatch?.[1]) {
    const inner = bpMatch[1].trim();
    const eq = inner.match(/(\d+(?:[.,]\d+)?\s*(?:kg|g|l|ml|wl|stk\.?|stück))\s*=\s*(\d+(?:[.,]\d+)?)/i);
    if (eq) {
      const refUnit = eq[1].replace(/\s+/g, '');
      const val = Number.parseFloat(eq[2].replace(',', '.')).toFixed(2).replace('.', ',');
      basePrice = refUnit.startsWith('1') ? `${val} €/${refUnit.replace(/^1/, '')}` : `${val} €/${refUnit}`;
    } else {
      basePrice = inner;
    }
    remainder = clean.replace(bpMatch[0], '').trim();
  }
  const unitClean = remainder.replace(/^je\s+/i, '').replace(/[,;:\s]+$/, '').trim();
  return { unit: unitClean.slice(0, 60), basePrice: basePrice.slice(0, 60) };
}
