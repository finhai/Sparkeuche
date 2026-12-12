import type { AppState } from './types';

export interface VerifiedBackupMeta {
  sha256: string;
  exportedAt: string;
  itemCount: number;
  byteSize: number;
}

const BACKUP_META_KEY = 'sparkueche_last_backup_meta_v1';

export async function computeSha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function createVerifiedBackupEnvelope(state: AppState): Promise<{
  json: string;
  meta: VerifiedBackupMeta;
}> {
  const exportedAt = new Date().toISOString();
  const canonicalStateJson = JSON.stringify(state);
  const sha256 = await computeSha256Hex(canonicalStateJson);
  const envelope = {
    format: 'sparkueche-backup-v2',
    exportedAt,
    sha256,
    state,
  };
  const json = JSON.stringify(envelope, null, 2);
  const meta: VerifiedBackupMeta = {
    sha256,
    exportedAt,
    itemCount: state.inventory.length,
    byteSize: new TextEncoder().encode(json).length,
  };
  saveLastBackupMeta(meta);
  return { json, meta };
}

export async function verifyBackupPayload(rawJson: string): Promise<{
  ok: boolean;
  validChecksum: boolean | null;
  hasEnvelope: boolean;
  sha256: string;
  exportedAt?: string;
  state: Partial<AppState>;
  summary: string;
}> {
  const parsed = JSON.parse(rawJson) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Ungültige JSON-Backup-Struktur.');
  }

  if (parsed.format === 'sparkueche-backup-v2' && parsed.state && typeof parsed.state === 'object') {
    const stateObj = parsed.state as Partial<AppState>;
    const actualHash = await computeSha256Hex(JSON.stringify(stateObj));
    const expectedHash = typeof parsed.sha256 === 'string' ? parsed.sha256.toLowerCase() : '';
    const validChecksum = Boolean(expectedHash && actualHash === expectedHash);
    const exportedAt = typeof parsed.exportedAt === 'string' ? parsed.exportedAt : undefined;
    return {
      ok: validChecksum,
      validChecksum,
      hasEnvelope: true,
      sha256: actualHash,
      exportedAt,
      state: stateObj,
      summary: validChecksum
        ? `SHA-256 Prüfsumme verifiziert (${actualHash.slice(0, 12)}…) · ${(stateObj.inventory?.length ?? 0)} Vorratsartikel.`
        : `Achtung: SHA-256 Prüfsumme stimmt nicht überein (erwartet ${expectedHash.slice(0, 10)}…, berechnet ${actualHash.slice(0, 10)}…).`,
    };
  }

  const rawState = parsed as Partial<AppState>;
  const sha256 = await computeSha256Hex(JSON.stringify(rawState));
  return {
    ok: true,
    validChecksum: null,
    hasEnvelope: false,
    sha256,
    state: rawState,
    summary: `Älteres Backup ohne Signatur geprüft · SHA-256: ${sha256.slice(0, 12)}… · ${(rawState.inventory?.length ?? 0)} Artikel.`,
  };
}

export function loadLastBackupMeta(): VerifiedBackupMeta | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(BACKUP_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VerifiedBackupMeta>;
    if (typeof parsed.sha256 === 'string' && typeof parsed.exportedAt === 'string') {
      return parsed as VerifiedBackupMeta;
    }
  } catch {
    // Ignore storage read error
  }
  return null;
}

export function saveLastBackupMeta(meta: VerifiedBackupMeta): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BACKUP_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore quota errors
  }
}
