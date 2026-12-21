import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import {
  buildInviteEmailTemplate,
  sanitizeHeaderLine,
  type BuiltInviteEmail,
} from '../lib/inviteEmailTemplate';

export type InviteRole = 'admin' | 'member';
export type InviteStatus = 'pending' | 'active' | 'expired' | 'revoked';

export interface InviteUserRecord {
  id: string;
  email: string;
  displayName: string;
  role: InviteRole;
  passwordSalt: string;
  passwordHash: string;
  mustChangePassword: boolean;
  invitedBy: string;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  revoked: boolean;
  deliveryMode: 'smtp' | 'preview';
  emailSent: boolean;
  lastSentAt: string | null;
  lastLoginAt: string | null;
  personalNote: string;
  tokenVersion: number;
}

export interface PublicInviteUser {
  id: string;
  email: string;
  displayName: string;
  role: InviteRole;
  mustChangePassword: boolean;
  createdAt: string;
  acceptedAt: string | null;
  lastLoginAt: string | null;
}

export interface PublicInviteRecord {
  id: string;
  email: string;
  displayName: string;
  role: InviteRole;
  status: InviteStatus;
  mustChangePassword: boolean;
  invitedBy: string;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  lastLoginAt: string | null;
  deliveryMode: 'smtp' | 'preview';
  emailSent: boolean;
  lastSentAt: string | null;
  personalNote: string;
  isPrimaryAdmin: boolean;
  activeSessionCount: number;
}

export interface InviteAdminSettings {
  invitesEnabled: boolean;
  defaultRole: InviteRole;
  defaultExpiryHours: number;
  maxPendingInvites: number;
  defaultPersonalNote: string;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface InviteAuditEntry {
  id: string;
  at: string;
  actorEmail: string;
  action:
    | 'admin_setup'
    | 'invite_created'
    | 'invite_resent'
    | 'invite_revoked'
    | 'user_reactivated'
    | 'user_role_changed'
    | 'user_updated'
    | 'password_changed'
    | 'password_reset'
    | 'sessions_revoked'
    | 'settings_updated';
  targetEmail: string;
  detail: string;
}

interface SessionRecord {
  tokenHash: string;
  userId: string;
  tokenVersion: number;
  createdAtMs: number;
  expiresAtMs: number;
}

interface RateLimitBucket {
  count: number;
  resetAtMs: number;
}

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MIN_PASSWORD_LEN = 10;
const MAX_PASSWORD_LEN = 128;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS_PER_WINDOW = 12;

// Process-scoped session secret fallback (never written to disk or .env.example)
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

const MAX_AUDIT_ENTRIES = 120;

const usersById = new Map<string, InviteUserRecord>();
const userIdByEmail = new Map<string, string>();
const sessionsByHash = new Map<string, SessionRecord>();
const rateBuckets = new Map<string, RateLimitBucket>();
const auditLog: InviteAuditEntry[] = [];

const DEFAULT_ADMIN_SETTINGS: InviteAdminSettings = {
  invitesEnabled: true,
  defaultRole: 'member',
  defaultExpiryHours: 168,
  maxPendingInvites: 50,
  defaultPersonalNote: '',
  updatedAt: null,
  updatedBy: null,
};

let adminSettings: InviteAdminSettings = { ...DEFAULT_ADMIN_SETTINGS };

function recordAudit(entry: Omit<InviteAuditEntry, 'id' | 'at'>): void {
  auditLog.unshift({
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    actorEmail: sanitizeHeaderLine(entry.actorEmail, 160),
    action: entry.action,
    targetEmail: sanitizeHeaderLine(entry.targetEmail, 160),
    detail: sanitizeHeaderLine(entry.detail, 240),
  });
  if (auditLog.length > MAX_AUDIT_ENTRIES) {
    auditLog.length = MAX_AUDIT_ENTRIES;
  }
}

export function getInviteAdminSettings(): InviteAdminSettings {
  return { ...adminSettings };
}

export function updateInviteAdminSettings(
  patch: {
    invitesEnabled?: unknown;
    defaultRole?: unknown;
    defaultExpiryHours?: unknown;
    maxPendingInvites?: unknown;
    defaultPersonalNote?: unknown;
  },
  actorEmail: string
): InviteAdminSettings {
  if (typeof patch.invitesEnabled === 'boolean') {
    adminSettings.invitesEnabled = patch.invitesEnabled;
  }
  if (patch.defaultRole === 'admin' || patch.defaultRole === 'member') {
    adminSettings.defaultRole = patch.defaultRole;
  }
  if (patch.defaultExpiryHours !== undefined) {
    const hrs = Math.round(Number(patch.defaultExpiryHours));
    if (Number.isFinite(hrs)) {
      adminSettings.defaultExpiryHours = Math.max(1, Math.min(720, hrs));
    }
  }
  if (patch.maxPendingInvites !== undefined) {
    const cap = Math.round(Number(patch.maxPendingInvites));
    if (Number.isFinite(cap)) {
      adminSettings.maxPendingInvites = Math.max(1, Math.min(500, cap));
    }
  }
  if (typeof patch.defaultPersonalNote === 'string') {
    adminSettings.defaultPersonalNote = patch.defaultPersonalNote.replace(/\0/g, '').trim().slice(0, 400);
  }
  adminSettings.updatedAt = new Date().toISOString();
  adminSettings.updatedBy = sanitizeHeaderLine(actorEmail, 160);
  recordAudit({
    actorEmail,
    action: 'settings_updated',
    targetEmail: '',
    detail: `Einladungen: ${adminSettings.invitesEnabled ? 'aktiv' : 'pausiert'}, Standard-Rolle: ${adminSettings.defaultRole === 'admin' ? 'Admin' : 'Mitglied'}, Gültigkeit: ${adminSettings.defaultExpiryHours} Std., Max. offen: ${adminSettings.maxPendingInvites}`,
  });
  return getInviteAdminSettings();
}

export function getInviteAuditLog(limit = 80): InviteAuditEntry[] {
  const safeLimit = Math.max(1, Math.min(MAX_AUDIT_ENTRIES, Math.round(limit) || 80));
  return auditLog.slice(0, safeLimit).map((item) => ({ ...item }));
}

function getSessionSecret(): string {
  const fromEnv = (process.env.SESSION_SECRET || '').trim();
  return fromEnv.length >= 16 ? fromEnv : EPHEMERAL_SESSION_SECRET;
}

export function normalizeEmail(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().slice(0, 160);
}

export function isValidInviteEmail(email: string): boolean {
  return email.length >= 5 && email.length <= 160 && EMAIL_RE.test(email);
}

export function hashPassword(password: string, saltHex?: string): { saltHex: string; hashHex: string } {
  const salt = saltHex ? Buffer.from(saltHex, 'hex') : crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, 64);
  return {
    saltHex: salt.toString('hex'),
    hashHex: derived.toString('hex'),
  };
}

export function verifyPassword(password: string, saltHex: string, expectedHashHex: string): boolean {
  try {
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(expectedHashHex, 'hex');
    const actual = crypto.scryptSync(password, salt, expected.length);
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hb = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

function hashSessionToken(token: string): string {
  return crypto.createHmac('sha256', getSessionSecret()).update(token, 'utf8').digest('hex');
}

/**
 * Generates a readable, high-entropy one-time temporary password (14 chars, CSPRNG).
 */
export function generateTemporaryPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const specials = '!@#$%*?-';
  const all = upper + lower + digits;
  const pick = (alphabet: string) => alphabet[crypto.randomInt(0, alphabet.length)];
  const g1 = `${pick(upper)}${pick(lower)}${pick(digits)}${pick(lower)}`;
  const g2 = `${pick(all)}${pick(digits)}${pick(upper)}${pick(lower)}`;
  const g3 = `${pick(specials)}${pick(lower)}${pick(digits)}${pick(upper)}`;
  return `SK-${g1}-${g2}-${g3}`;
}

export function isSmtpConfigured(): boolean {
  return Boolean(
    (process.env.SMTP_HOST || '').trim() &&
      (process.env.SMTP_USER || '').trim() &&
      (process.env.SMTP_PASS || '').trim()
  );
}

export function hasConfiguredEnvAdminPasscode(): boolean {
  return Boolean((process.env.INVITE_ADMIN_PASSCODE || '').trim());
}

export function hasAnyAdminAccount(): boolean {
  for (const user of usersById.values()) {
    if (user.role === 'admin' && !user.revoked) return true;
  }
  return false;
}

export function isAdminSetupAvailable(): boolean {
  return !hasConfiguredEnvAdminPasscode() && !hasAnyAdminAccount();
}

export function checkRateLimit(bucketKey: string, limit = MAX_LOGIN_ATTEMPTS_PER_WINDOW): boolean {
  const now = Date.now();
  const existing = rateBuckets.get(bucketKey);
  if (!existing || existing.resetAtMs <= now) {
    rateBuckets.set(bucketKey, { count: 1, resetAtMs: now + RATE_WINDOW_MS });
    return true;
  }
  if (existing.count >= limit) {
    return false;
  }
  existing.count += 1;
  return true;
}

export function clearRateLimit(bucketKey: string): void {
  rateBuckets.delete(bucketKey);
}

function isPrimaryAdminRecord(user: InviteUserRecord): boolean {
  return user.invitedBy === 'system-setup' || user.invitedBy === 'env-admin';
}

function countActiveSessionsForUser(userId: string, tokenVersion: number): number {
  const now = Date.now();
  let count = 0;
  for (const [key, sess] of sessionsByHash.entries()) {
    if (sess.expiresAtMs <= now) {
      sessionsByHash.delete(key);
      continue;
    }
    if (sess.userId === userId && sess.tokenVersion === tokenVersion) {
      count += 1;
    }
  }
  return count;
}

function countActiveAdmins(): number {
  let count = 0;
  for (const user of usersById.values()) {
    if (user.role === 'admin' && !user.revoked) count += 1;
  }
  return count;
}

export function toPublicUser(user: InviteUserRecord): PublicInviteUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
    createdAt: user.createdAt,
    acceptedAt: user.acceptedAt,
    lastLoginAt: user.lastLoginAt,
  };
}

export function computeInviteStatus(user: InviteUserRecord, nowMs = Date.now()): InviteStatus {
  if (user.revoked) return 'revoked';
  if (!user.mustChangePassword && user.acceptedAt) return 'active';
  if (new Date(user.expiresAt).getTime() <= nowMs) return 'expired';
  return 'pending';
}

export function toPublicInviteRecord(user: InviteUserRecord): PublicInviteRecord {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    status: computeInviteStatus(user),
    mustChangePassword: user.mustChangePassword,
    invitedBy: user.invitedBy,
    createdAt: user.createdAt,
    expiresAt: user.expiresAt,
    acceptedAt: user.acceptedAt,
    lastLoginAt: user.lastLoginAt,
    deliveryMode: user.deliveryMode,
    emailSent: user.emailSent,
    lastSentAt: user.lastSentAt,
    personalNote: user.personalNote,
    isPrimaryAdmin: isPrimaryAdminRecord(user),
    activeSessionCount: countActiveSessionsForUser(user.id, user.tokenVersion),
  };
}

function issueSession(user: InviteUserRecord): string {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  const nowMs = Date.now();
  sessionsByHash.set(tokenHash, {
    tokenHash,
    userId: user.id,
    tokenVersion: user.tokenVersion,
    createdAtMs: nowMs,
    expiresAtMs: nowMs + SESSION_TTL_MS,
  });
  return rawToken;
}

export function revokeSessionToken(rawToken: string | null): void {
  if (!rawToken) return;
  sessionsByHash.delete(hashSessionToken(rawToken));
}

export function revokeAllUserSessions(userId: string): number {
  let removed = 0;
  for (const [key, sess] of sessionsByHash.entries()) {
    if (sess.userId === userId) {
      sessionsByHash.delete(key);
      removed += 1;
    }
  }
  return removed;
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+([A-Za-z0-9\-._~+/]+=*)$/);
  return match ? match[1] : null;
}

export function authenticateBearer(authHeader: string | undefined): {
  token: string;
  user: InviteUserRecord;
} | null {
  const token = extractBearerToken(authHeader);
  if (!token) return null;
  const sess = sessionsByHash.get(hashSessionToken(token));
  if (!sess) return null;
  if (sess.expiresAtMs <= Date.now()) {
    sessionsByHash.delete(sess.tokenHash);
    return null;
  }
  const user = usersById.get(sess.userId);
  if (!user || user.revoked || user.tokenVersion !== sess.tokenVersion) {
    sessionsByHash.delete(sess.tokenHash);
    return null;
  }
  return { token, user };
}

export function claimInitialAdmin(params: {
  email: string;
  password: string;
  displayName?: string;
}): { ok: true; user: InviteUserRecord; token: string } | { ok: false; status: number; error: string } {
  if (!isAdminSetupAvailable()) {
    return {
      ok: false,
      status: 403,
      error: 'Admin-Zugang ist bereits eingerichtet. Bitte melde dich normal an.',
    };
  }
  const email = normalizeEmail(params.email);
  if (!isValidInviteEmail(email)) {
    return { ok: false, status: 400, error: 'Bitte eine gültige E-Mail-Adresse eingeben.' };
  }
  const password = String(params.password || '');
  if (password.length < MIN_PASSWORD_LEN || password.length > MAX_PASSWORD_LEN) {
    return {
      ok: false,
      status: 400,
      error: `Das Passwort muss zwischen ${MIN_PASSWORD_LEN} und ${MAX_PASSWORD_LEN} Zeichen lang sein.`,
    };
  }
  const { saltHex, hashHex } = hashPassword(password);
  const nowIso = new Date().toISOString();
  const user: InviteUserRecord = {
    id: crypto.randomUUID(),
    email,
    displayName: sanitizeHeaderLine(params.displayName || email.split('@')[0] || 'Admin', 80),
    role: 'admin',
    passwordSalt: saltHex,
    passwordHash: hashHex,
    mustChangePassword: false,
    invitedBy: 'system-setup',
    createdAt: nowIso,
    expiresAt: new Date(Date.now() + 365 * 24 * 3600_000).toISOString(),
    acceptedAt: nowIso,
    revoked: false,
    deliveryMode: 'preview',
    emailSent: false,
    lastSentAt: null,
    lastLoginAt: nowIso,
    personalNote: '',
    tokenVersion: 1,
  };
  usersById.set(user.id, user);
  userIdByEmail.set(email, user.id);
  const token = issueSession(user);
  recordAudit({
    actorEmail: email,
    action: 'admin_setup',
    targetEmail: email,
    detail: 'Admin-Hauptkonto eingerichtet',
  });
  return { ok: true, user, token };
}

export function loginWithEmailPassword(params: {
  email: string;
  password: string;
}): { ok: true; user: InviteUserRecord; token: string } | { ok: false; status: number; error: string } {
  const email = normalizeEmail(params.email);
  const password = String(params.password || '');
  if (!isValidInviteEmail(email) || !password) {
    return { ok: false, status: 400, error: 'Bitte gültige E-Mail-Adresse und Passwort eingeben.' };
  }

  // Env-configured INVITE_ADMIN_PASSCODE always takes precedence as break-glass admin override
  const envPasscode = (process.env.INVITE_ADMIN_PASSCODE || '').trim();
  if (envPasscode && timingSafeStringEqual(password, envPasscode)) {
    const existingId = userIdByEmail.get(email);
    let adminUser = existingId ? usersById.get(existingId) : undefined;
    if (!adminUser) {
      const { saltHex, hashHex } = hashPassword(envPasscode);
      const nowIso = new Date().toISOString();
      adminUser = {
        id: crypto.randomUUID(),
        email,
        displayName: sanitizeHeaderLine(email.split('@')[0] || 'Admin', 80),
        role: 'admin',
        passwordSalt: saltHex,
        passwordHash: hashHex,
        mustChangePassword: false,
        invitedBy: 'env-admin',
        createdAt: nowIso,
        expiresAt: new Date(Date.now() + 365 * 24 * 3600_000).toISOString(),
        acceptedAt: nowIso,
        revoked: false,
        deliveryMode: 'preview',
        emailSent: false,
        lastSentAt: null,
        lastLoginAt: nowIso,
        personalNote: '',
        tokenVersion: 1,
      };
      usersById.set(adminUser.id, adminUser);
      userIdByEmail.set(email, adminUser.id);
    }
    if (adminUser.role === 'admin' && !adminUser.revoked) {
      adminUser.lastLoginAt = new Date().toISOString();
      const token = issueSession(adminUser);
      return { ok: true, user: adminUser, token };
    }
  }

  const userId = userIdByEmail.get(email);
  const user = userId ? usersById.get(userId) : undefined;
  if (!user || user.revoked) {
    return {
      ok: false,
      status: 401,
      error: 'E-Mail oder Passwort ungültig. Zugang ist nur per Einladung möglich.',
    };
  }

  const status = computeInviteStatus(user);
  if (status === 'expired') {
    return {
      ok: false,
      status: 401,
      error: 'Diese Einladung ist abgelaufen. Bitte fordere beim Admin eine neue E-Mail-Einladung an.',
    };
  }

  if (!verifyPassword(password, user.passwordSalt, user.passwordHash)) {
    return { ok: false, status: 401, error: 'E-Mail oder Passwort ungültig.' };
  }

  user.lastLoginAt = new Date().toISOString();
  const token = issueSession(user);
  return { ok: true, user, token };
}

export function changeUserPassword(params: {
  user: InviteUserRecord;
  currentPassword: string;
  newPassword: string;
}): { ok: true; user: InviteUserRecord; token: string } | { ok: false; status: number; error: string } {
  const { user } = params;
  const currentPassword = String(params.currentPassword || '');
  const newPassword = String(params.newPassword || '');
  if (!currentPassword) {
    return { ok: false, status: 400, error: 'Bitte dein aktuelles bzw. Startpasswort eingeben.' };
  }
  if (!verifyPassword(currentPassword, user.passwordSalt, user.passwordHash)) {
    return { ok: false, status: 401, error: 'Das aktuelle Passwort stimmt nicht.' };
  }
  if (newPassword.length < MIN_PASSWORD_LEN || newPassword.length > MAX_PASSWORD_LEN) {
    return {
      ok: false,
      status: 400,
      error: `Das neue Passwort muss zwischen ${MIN_PASSWORD_LEN} und ${MAX_PASSWORD_LEN} Zeichen lang sein.`,
    };
  }
  if (timingSafeStringEqual(currentPassword, newPassword)) {
    return {
      ok: false,
      status: 400,
      error: 'Das neue Passwort muss sich vom Startpasswort unterscheiden.',
    };
  }

  const { saltHex, hashHex } = hashPassword(newPassword);
  user.passwordSalt = saltHex;
  user.passwordHash = hashHex;
  user.mustChangePassword = false;
  if (!user.acceptedAt) {
    user.acceptedAt = new Date().toISOString();
  }
  user.tokenVersion += 1;
  revokeAllUserSessions(user.id);
  const freshToken = issueSession(user);
  recordAudit({
    actorEmail: user.email,
    action: 'password_changed',
    targetEmail: user.email,
    detail: 'Passwort selbstständig geändert (alte Sitzungen abgemeldet)',
  });
  return { ok: true, user, token: freshToken };
}

export async function sendInviteEmailIfConfigured(params: {
  to: string;
  built: BuiltInviteEmail;
}): Promise<{ deliveryMode: 'smtp' | 'preview'; emailSent: boolean; deliveryNote: string }> {
  if (!isSmtpConfigured()) {
    return {
      deliveryMode: 'preview',
      emailSent: false,
      deliveryNote:
        'SMTP ist noch nicht konfiguriert – du kannst die fertige deutsche Einladungs-E-Mail hier direkt prüfen, kopieren oder im Mail-Programm öffnen.',
    };
  }

  const host = (process.env.SMTP_HOST || '').trim();
  const rawPort = Number.parseInt((process.env.SMTP_PORT || '587').trim(), 10);
  const port = Number.isFinite(rawPort) && rawPort >= 1 && rawPort <= 65535 ? rawPort : 587;
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const from = sanitizeHeaderLine((process.env.SMTP_FROM || user).trim(), 180);
  const secureFlag = (process.env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = secureFlag === 'true' || secureFlag === '1' || port === 465;

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });

  await transporter.sendMail({
    from,
    to: sanitizeHeaderLine(params.to, 160),
    subject: params.built.subject,
    text: params.built.text,
    html: params.built.html,
  });

  return {
    deliveryMode: 'smtp',
    emailSent: true,
    deliveryNote: `Einladungs-E-Mail wurde erfolgreich an ${params.to} versendet.`,
  };
}

export async function createOrReplaceEmailInvite(params: {
  email: string;
  displayName?: string;
  role?: InviteRole;
  expiresHours?: number;
  personalNote?: string;
  invitedBy: string;
  actorEmail?: string;
  appUrl: string;
  isResend?: boolean;
}): Promise<
  | {
      ok: true;
      invitation: PublicInviteRecord;
      temporaryPassword: string;
      emailPreview: BuiltInviteEmail;
      deliveryNote: string;
    }
  | { ok: false; status: number; error: string }
> {
  if (!adminSettings.invitesEnabled) {
    return {
      ok: false,
      status: 403,
      error: 'Neue Einladungen sind in den Einladungs-Einstellungen derzeit pausiert.',
    };
  }

  const email = normalizeEmail(params.email);
  if (!isValidInviteEmail(email)) {
    return { ok: false, status: 400, error: 'Bitte eine gültige E-Mail-Adresse eingeben.' };
  }
  const role: InviteRole =
    params.role === 'admin' || params.role === 'member' ? params.role : adminSettings.defaultRole;
  const displayName = sanitizeHeaderLine(params.displayName || email.split('@')[0] || '', 80);
  const rawNote =
    params.personalNote !== undefined ? params.personalNote : adminSettings.defaultPersonalNote;
  const personalNote = rawNote.replace(/\0/g, '').trim().slice(0, 400);
  const expiresHours = Math.max(
    1,
    Math.min(720, Math.round(Number(params.expiresHours) || adminSettings.defaultExpiryHours))
  );

  const existingId = userIdByEmail.get(email);
  const existingUser = existingId ? usersById.get(existingId) : undefined;
  if (existingUser && !existingUser.revoked && !existingUser.mustChangePassword && existingUser.acceptedAt) {
    return {
      ok: false,
      status: 409,
      error: 'Diese E-Mail-Adresse besitzt bereits ein aktives SparKüche-Konto.',
    };
  }

  if (!existingUser) {
    const pendingCount = Array.from(usersById.values()).filter(
      (u) => !isPrimaryAdminRecord(u) && computeInviteStatus(u) === 'pending'
    ).length;
    if (pendingCount >= adminSettings.maxPendingInvites) {
      return {
        ok: false,
        status: 409,
        error: `Maximale Anzahl offener Einladungen erreicht (${adminSettings.maxPendingInvites}). Limit in den Einstellungen anpassen oder offene Einladungen widerrufen.`,
      };
    }
  }

  const temporaryPassword = generateTemporaryPassword();
  const { saltHex, hashHex } = hashPassword(temporaryPassword);
  const nowIso = new Date().toISOString();
  const expiresAtIso = new Date(Date.now() + expiresHours * 3600_000).toISOString();

  const emailPreview = buildInviteEmailTemplate({
    recipientEmail: email,
    recipientName: displayName,
    inviterName: params.invitedBy,
    temporaryPassword,
    appUrl: params.appUrl,
    expiresAtIso,
    role,
    personalNote,
  });

  let deliveryResult: { deliveryMode: 'smtp' | 'preview'; emailSent: boolean; deliveryNote: string };
  try {
    deliveryResult = await sendInviteEmailIfConfigured({ to: email, built: emailPreview });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'SMTP-Fehler';
    deliveryResult = {
      deliveryMode: 'preview',
      emailSent: false,
      deliveryNote: `SMTP-Versand fehlgeschlagen (${msg}). Die Einladung wurde erstellt – kopiere die E-Mail bitte manuell.`,
    };
  }

  const record: InviteUserRecord = existingUser
    ? {
        ...existingUser,
        displayName,
        role,
        passwordSalt: saltHex,
        passwordHash: hashHex,
        mustChangePassword: true,
        invitedBy: params.invitedBy,
        createdAt: existingUser.createdAt,
        expiresAt: expiresAtIso,
        acceptedAt: null,
        lastLoginAt: existingUser.lastLoginAt,
        revoked: false,
        deliveryMode: deliveryResult.deliveryMode,
        emailSent: deliveryResult.emailSent,
        lastSentAt: nowIso,
        personalNote,
        tokenVersion: existingUser.tokenVersion + 1,
      }
    : {
        id: crypto.randomUUID(),
        email,
        displayName,
        role,
        passwordSalt: saltHex,
        passwordHash: hashHex,
        mustChangePassword: true,
        invitedBy: params.invitedBy,
        createdAt: nowIso,
        expiresAt: expiresAtIso,
        acceptedAt: null,
        lastLoginAt: null,
        revoked: false,
        deliveryMode: deliveryResult.deliveryMode,
        emailSent: deliveryResult.emailSent,
        lastSentAt: nowIso,
        personalNote,
        tokenVersion: 1,
      };

  usersById.set(record.id, record);
  userIdByEmail.set(email, record.id);
  revokeAllUserSessions(record.id);

  recordAudit({
    actorEmail: params.actorEmail || params.invitedBy,
    action: params.isResend ? 'invite_resent' : 'invite_created',
    targetEmail: email,
    detail: `Rolle: ${role === 'admin' ? 'Admin' : 'Mitglied'}, gültig ${expiresHours} Std. (${deliveryResult.emailSent ? 'SMTP' : 'Vorschau'})`,
  });

  return {
    ok: true,
    invitation: toPublicInviteRecord(record),
    temporaryPassword,
    emailPreview,
    deliveryNote: deliveryResult.deliveryNote,
  };
}

export async function resendEmailInvite(params: {
  id: string;
  invitedBy: string;
  actorEmail?: string;
  appUrl: string;
  expiresHours?: number;
}) {
  const existing = usersById.get(params.id);
  if (!existing) {
    return { ok: false as const, status: 404, error: 'Einladung nicht gefunden.' };
  }
  if (isPrimaryAdminRecord(existing)) {
    return { ok: false as const, status: 400, error: 'Admin-Hauptkonto kann nicht neu eingeladen werden.' };
  }
  return createOrReplaceEmailInvite({
    email: existing.email,
    displayName: existing.displayName,
    role: existing.role,
    expiresHours: params.expiresHours ?? adminSettings.defaultExpiryHours,
    personalNote: existing.personalNote,
    invitedBy: params.invitedBy,
    actorEmail: params.actorEmail,
    appUrl: params.appUrl,
    isResend: true,
  });
}

export function listEmailInvites(): PublicInviteRecord[] {
  return Array.from(usersById.values())
    .filter((u) => !isPrimaryAdminRecord(u))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(toPublicInviteRecord);
}

export function listManagedUsers(): PublicInviteRecord[] {
  return Array.from(usersById.values())
    .sort((a, b) => {
      if (isPrimaryAdminRecord(a) !== isPrimaryAdminRecord(b)) return isPrimaryAdminRecord(a) ? -1 : 1;
      if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
      return b.createdAt.localeCompare(a.createdAt);
    })
    .map(toPublicInviteRecord);
}

export function updateManagedUser(params: {
  id: string;
  actorUser: InviteUserRecord;
  role?: InviteRole;
  displayName?: string;
  revoked?: boolean;
}): { ok: true; user: PublicInviteRecord } | { ok: false; status: number; error: string } {
  const target = usersById.get(params.id);
  if (!target) {
    return { ok: false, status: 404, error: 'Benutzerkonto nicht gefunden.' };
  }

  const changes: string[] = [];

  if (typeof params.displayName === 'string') {
    const cleanName = sanitizeHeaderLine(params.displayName, 80);
    if (cleanName && cleanName !== target.displayName) {
      target.displayName = cleanName;
      changes.push(`Name geändert`);
    }
  }

  if (params.role === 'admin' || params.role === 'member') {
    if (params.role !== target.role) {
      if (isPrimaryAdminRecord(target) && params.role !== 'admin') {
        return { ok: false, status: 400, error: 'Das Admin-Hauptkonto kann nicht herabgestuft werden.' };
      }
      if (target.id === params.actorUser.id && params.role !== 'admin') {
        return { ok: false, status: 400, error: 'Du kannst dir die eigene Admin-Rolle nicht selbst entziehen.' };
      }
      if (target.role === 'admin' && params.role === 'member' && !target.revoked && countActiveAdmins() <= 1) {
        return { ok: false, status: 400, error: 'Mindestens ein aktiver Administrator muss bestehen bleiben.' };
      }
      target.role = params.role;
      target.tokenVersion += 1;
      revokeAllUserSessions(target.id);
      changes.push(`Rolle → ${params.role === 'admin' ? 'Admin' : 'Mitglied'}`);
      recordAudit({
        actorEmail: params.actorUser.email,
        action: 'user_role_changed',
        targetEmail: target.email,
        detail: `Neue Rolle: ${params.role === 'admin' ? 'Admin' : 'Mitglied'} (Sitzungen erneuert)`,
      });
    }
  }

  if (typeof params.revoked === 'boolean' && params.revoked !== target.revoked) {
    if (params.revoked) {
      if (isPrimaryAdminRecord(target)) {
        return { ok: false, status: 400, error: 'Das Admin-Hauptkonto kann nicht deaktiviert werden.' };
      }
      if (target.id === params.actorUser.id) {
        return { ok: false, status: 400, error: 'Du kannst dein eigenes Konto nicht deaktivieren.' };
      }
      if (target.role === 'admin' && countActiveAdmins() <= 1) {
        return { ok: false, status: 400, error: 'Der letzte aktive Administrator kann nicht deaktiviert werden.' };
      }
      target.revoked = true;
      target.tokenVersion += 1;
      revokeAllUserSessions(target.id);
      changes.push('deaktiviert');
      recordAudit({
        actorEmail: params.actorUser.email,
        action: 'invite_revoked',
        targetEmail: target.email,
        detail: 'Zugang deaktiviert und alle Sitzungen beendet',
      });
    } else {
      target.revoked = false;
      if (target.mustChangePassword && new Date(target.expiresAt).getTime() <= Date.now()) {
        target.expiresAt = new Date(Date.now() + adminSettings.defaultExpiryHours * 3600_000).toISOString();
      }
      changes.push('reaktiviert');
      recordAudit({
        actorEmail: params.actorUser.email,
        action: 'user_reactivated',
        targetEmail: target.email,
        detail: 'Zugang wieder aktiviert',
      });
    }
  }

  if (changes.length > 0 && !changes.some((c) => c.startsWith('Rolle') || c === 'deaktiviert' || c === 'reaktiviert')) {
    recordAudit({
      actorEmail: params.actorUser.email,
      action: 'user_updated',
      targetEmail: target.email,
      detail: changes.join(', '),
    });
  }

  return { ok: true, user: toPublicInviteRecord(target) };
}

export async function resetManagedUserPassword(params: {
  id: string;
  actorUser: InviteUserRecord;
  appUrl: string;
  expiresHours?: number;
}): Promise<
  | {
      ok: true;
      invitation: PublicInviteRecord;
      temporaryPassword: string;
      emailPreview: BuiltInviteEmail;
      deliveryNote: string;
    }
  | { ok: false; status: number; error: string }
> {
  const target = usersById.get(params.id);
  if (!target) {
    return { ok: false, status: 404, error: 'Benutzerkonto nicht gefunden.' };
  }
  if (isPrimaryAdminRecord(target)) {
    return { ok: false, status: 400, error: 'Passwort des Admin-Hauptkontos kann hier nicht zurückgesetzt werden.' };
  }
  if (target.id === params.actorUser.id) {
    return { ok: false, status: 400, error: 'Nutze für dein eigenes Konto die normale Passwortänderung.' };
  }

  const expiresHours = Math.max(
    1,
    Math.min(720, Math.round(Number(params.expiresHours) || adminSettings.defaultExpiryHours))
  );
  const temporaryPassword = generateTemporaryPassword();
  const { saltHex, hashHex } = hashPassword(temporaryPassword);
  const nowIso = new Date().toISOString();
  const expiresAtIso = new Date(Date.now() + expiresHours * 3600_000).toISOString();

  const emailPreview = buildInviteEmailTemplate({
    recipientEmail: target.email,
    recipientName: target.displayName,
    inviterName: params.actorUser.displayName || params.actorUser.email,
    temporaryPassword,
    appUrl: params.appUrl,
    expiresAtIso,
    role: target.role,
    personalNote:
      'Dein Zugang wurde zurückgesetzt. Bitte melde dich mit dem neuen Startpasswort an und lege sofort ein eigenes Passwort fest.',
  });

  let deliveryResult: { deliveryMode: 'smtp' | 'preview'; emailSent: boolean; deliveryNote: string };
  try {
    deliveryResult = await sendInviteEmailIfConfigured({ to: target.email, built: emailPreview });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'SMTP-Fehler';
    deliveryResult = {
      deliveryMode: 'preview',
      emailSent: false,
      deliveryNote: `SMTP-Versand fehlgeschlagen (${msg}). Bitte sende das neue Startpasswort manuell.`,
    };
  }

  target.passwordSalt = saltHex;
  target.passwordHash = hashHex;
  target.mustChangePassword = true;
  target.revoked = false;
  target.expiresAt = expiresAtIso;
  target.deliveryMode = deliveryResult.deliveryMode;
  target.emailSent = deliveryResult.emailSent;
  target.lastSentAt = nowIso;
  target.tokenVersion += 1;
  revokeAllUserSessions(target.id);

  recordAudit({
    actorEmail: params.actorUser.email,
    action: 'password_reset',
    targetEmail: target.email,
    detail: `Neues Startpasswort vergeben & alle Sitzungen abgemeldet (${deliveryResult.emailSent ? 'SMTP' : 'Vorschau'})`,
  });

  return {
    ok: true,
    invitation: toPublicInviteRecord(target),
    temporaryPassword,
    emailPreview,
    deliveryNote: deliveryResult.deliveryNote,
  };
}

export function revokeManagedUserSessions(params: {
  id: string;
  actorUser: InviteUserRecord;
}): { ok: true; user: PublicInviteRecord; revokedCount: number } | { ok: false; status: number; error: string } {
  const target = usersById.get(params.id);
  if (!target) {
    return { ok: false, status: 404, error: 'Benutzerkonto nicht gefunden.' };
  }
  const revokedCount = revokeAllUserSessions(target.id);
  target.tokenVersion += 1;
  recordAudit({
    actorEmail: params.actorUser.email,
    action: 'sessions_revoked',
    targetEmail: target.email,
    detail: `${revokedCount} aktive Sitzung(en) beendet`,
  });
  return { ok: true, user: toPublicInviteRecord(target), revokedCount };
}

export function revokeEmailInvite(
  id: string,
  actorEmail = 'admin'
): { ok: true; invitation: PublicInviteRecord } | { ok: false; status: number; error: string } {
  const user = usersById.get(id);
  if (!user) {
    return { ok: false, status: 404, error: 'Einladung nicht gefunden.' };
  }
  if (isPrimaryAdminRecord(user)) {
    return { ok: false, status: 400, error: 'Admin-Hauptkonto kann hier nicht widerrufen werden.' };
  }
  user.revoked = true;
  user.tokenVersion += 1;
  revokeAllUserSessions(user.id);
  recordAudit({
    actorEmail,
    action: 'invite_revoked',
    targetEmail: user.email,
    detail: 'Einladung widerrufen & Sitzungen beendet',
  });
  return { ok: true, invitation: toPublicInviteRecord(user) };
}

export function resetEmailInvitesStoreForTests(): void {
  usersById.clear();
  userIdByEmail.clear();
  sessionsByHash.clear();
  rateBuckets.clear();
  auditLog.length = 0;
  adminSettings = { ...DEFAULT_ADMIN_SETTINGS };
}
