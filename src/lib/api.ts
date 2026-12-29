import type {
  ApplianceIdentifyResult,
  ApplianceProfile,
  AppState,
  BarcodeLookupResult,
  BudgetCategory,
  CalendarDayEntry,
  CatalogEntry,
  CookedComponent,
  CustomStoreSource,
  ExcludedRule,
  ExpenseEntry,
  InventoryItem,
  MealPlan,
  MealPlanChatMessage,
  OfferFetchReport,
  OfferProbeResult,
  PhotoCandidateSource,
  PreferenceSuggestion,
  QuarterTurn,
  QueueJobNotice,
  RecipeCard,
  RecipeVerifyHit,
  SavingsEntry,
  ShoppingAction,
  StagedScanEntry,
  StapleRule,
  TasteSignalType,
  UserPreferences,
  WeeklyOffer,
} from './types';

export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  displayLabel?: string;
  avatarColor?: string;
  email?: string;
  emailHint?: string;
  isSelf?: boolean;
  role: 'admin' | 'member';
  isActive: boolean;
  mustChangePassword?: boolean;
  profileCompleted?: boolean;
  inviteExpiresAt?: string;
  invitedBy?: string;
  lastLoginAt?: string;
  activeSessionCount?: number;
  isLocked?: boolean;
  lockedUntil?: string;
  failedAttempts?: number;
  createdAt: string;
  totpEnabled?: boolean;
}

export interface ServerInviteSettings {
  invitesEnabled: boolean;
  defaultRole: 'admin' | 'member';
  defaultExpiryHours: number;
  maxPendingInvites: number;
  defaultPersonalNote: string;
  updatedAt?: string | null;
  updatedBy?: string | null;
}

export interface ServerEmailInviteResponse {
  user: AuthUser;
  temporaryPassword: string;
  expiresAt: string;
  resent?: boolean;
  delivery: {
    mode: 'smtp' | 'preview' | 'failed';
    message: string;
  };
  emailPreview: {
    subject: string;
    html: string;
    text: string;
    mailtoUrl: string;
    loginUrl: string;
  };
  smtpConfigured: boolean;
}

export interface LoginResult {
  user?: AuthUser;
  requiresTotp?: boolean;
  mfaToken?: string;
  username?: string;
}

export interface TotpStatus {
  enabled: boolean;
  pendingSetup: boolean;
  recoveryCodesRemaining: number;
  enabledAt: string;
}

export interface TotpSetupResponse {
  secret: string;
  otpauthUri: string;
}

export interface ResetTokenInfo {
  valid: boolean;
  username: string;
  displayName?: string;
  expiresAt: string;
}

export interface PasswordResetLinkResponse {
  token: string;
  resetPath: string;
  codeHint: string;
  expiresAt: string;
  username: string;
}

export interface AuditLogEntry {
  id: number;
  createdAt: string;
  eventType: string;
  actorUserId: number | null;
  targetUserId: number | null;
  actorLabel: string;
  clientIp: string;
  detail: string;
}

export interface AuthMeResponse {
  needsSetup: boolean;
  inviteOnly?: boolean;
  user: AuthUser | null;
}

export interface InvitationInfo {
  valid: boolean;
  invitedLabel: string;
  role: 'admin' | 'member';
  expiresAt: string;
  remainingUses: number;
}

export interface InvitationRecord {
  id: number;
  codeHint: string;
  invitedLabel: string;
  role: 'admin' | 'member';
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  maxUses: number;
  usesCount: number;
  revoked: boolean;
  status: 'active' | 'used' | 'expired' | 'revoked';
  usedBy: string;
  usedAt: string;
}

export interface QueueResponse {
  busy: boolean;
  maxQueue: number;
  maxPerUser: number;
  fairQueuing?: boolean;
  jobs: QueueJobNotice[];
  ramLane?: {
    busy: boolean;
    waitingCount: number;
    activeLabel?: string;
    activeModel?: string;
  };
}

export interface DualLlmStatus {
  enabled: boolean;
  ramModel: string;
  ramMinFreeMb: number;
  canOffloadNow: boolean;
  ramAvailableMb: number | null;
}

export interface QuotaMetricSummary {
  used: number;
  limit: number;
  remaining: number;
}

export interface SystemStatusResponse {
  ollamaReachable: boolean;
  models: string[];
  runningModels: string[];
  ramAvailableMb: number | null;
  ramTotalMb?: number | null;
  diskFreeGb: number;
  fairQueuing?: boolean;
  queue: QueueResponse;
  dualLlm?: DualLlmStatus;
  quotas?: Record<string, QuotaMetricSummary>;
  storage?: {
    usedMb: number;
    limitMb: number;
  };
  backup?: {
    latestFile: string;
    latestSizeBytes: number;
    latestMtime: string;
    archiveCount: number;
  };
  auditRecent?: AuditLogEntry[];
  scanDiagnostics?: ScanDiagnosticEntry[];
}

export interface ScanDiagnosticEntry {
  ts: string;
  scanType: string;
  stage: string;
  engine: string;
  status: string;
  durationMs: number;
  frames: number;
  tiles: number;
  ocrChars: number;
  ocrItems: number;
  finalItems: number;
  store: string;
  model: string;
  error: string;
  sample: string;
}

export interface AccountSummaryResponse {
  quotas: Record<string, QuotaMetricSummary>;
  storage: {
    usedMb: number;
    limitMb: number;
  };
  totp?: TotpStatus;
  fairQueuing?: boolean;
}

export interface RescueResponse {
  recipes: RecipeCard[];
  twoMealCombo: string[];
  comboExplanation: string;
}

export interface ReweMarketOption {
  marketId: string;
  name: string;
  street: string;
  postalCode: string;
  city: string;
}

export interface LocationLookupResponse {
  postalCode: string;
  city: string;
  state: string;
  aldiRegion: 'Aldi Süd' | 'Aldi Nord';
  reweMarkets: ReweMarketOption[];
}

export interface ImageEnrichResponse {
  offersUpdated: number;
  inventoryUpdated: number;
  attempted: number;
}

export interface OfferFetchJobStatus {
  job_id: string;
  label: string;
  message: string;
  phase: string;
  elapsed_s: number;
  cancelled: boolean;
  done: boolean;
  error: string;
  report?: OfferFetchReport;
}

const CSRF_HEADER = { 'X-Requested-With': 'SparKueche' };

export function isServerMode(): boolean {
  if (typeof document === 'undefined') return false;
  const meta = document.querySelector('meta[name="sparkueche-mode"]');
  return meta?.getAttribute('content') === 'server';
}

export function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export class ApiError extends Error {
  status: number;
  retryAfterSeconds?: number;

  constructor(status: number, message: string, retryAfterSeconds?: number) {
    super(message);
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
    this.name = 'ApiError';
  }
}

export function parseRetryAfterHeader(rawRetry: string | null): number | undefined {
  if (!rawRetry) return undefined;
  const trimmed = rawRetry.trim();
  if (/^\d+$/.test(trimmed)) {
    const val = Number(trimmed);
    return val > 0 ? val : undefined;
  }
  const parsedDateMs = Date.parse(trimmed);
  if (Number.isFinite(parsedDateMs)) {
    const deltaSec = Math.ceil((parsedDateMs - Date.now()) / 1000);
    return deltaSec > 0 ? deltaSec : undefined;
  }
  return undefined;
}

export function buildApiError(
  status: number,
  payload: unknown,
  retryAfterHeader: string | null = null
): ApiError {
  const parsedRetry = parseRetryAfterHeader(retryAfterHeader);
  const rawDetail =
    payload &&
    typeof payload === 'object' &&
    'detail' in payload &&
    typeof (payload as { detail: unknown }).detail === 'string'
      ? (payload as { detail: string }).detail.trim()
      : '';
  const fallbackByStatus =
    status === 502 || status === 503 || status === 504
      ? `Server vorübergehend nicht erreichbar (HTTP ${status}).`
      : `Serverfehler (HTTP ${status}).`;
  let message = rawDetail || fallbackByStatus;
  if (parsedRetry && parsedRetry > 0) {
    const mentionsWait = /sekund|min\.?|minute|retry|wartezeit/i.test(message);
    if (!mentionsWait) {
      message = `${message} Bitte in ca. ${parsedRetry} Sekunden erneut versuchen.`;
    }
  }
  return new ApiError(status, message, parsedRetry);
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'SparKueche');
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const signal =
    init.signal ??
    (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(45_000)
      : undefined);

  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers,
      signal,
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'TimeoutError') {
      throw new ApiError(504, 'Zeitüberschreitung bei der Server-Antwort. Bitte kurz erneut versuchen.');
    }
    throw err;
  }

  let payload: unknown = null;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('application/json')) {
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }
  }
  if (!res.ok) {
    throw buildApiError(res.status, payload, res.headers.get('Retry-After'));
  }
  if (payload === null && (ct.includes('text/html') || !ct.includes('application/json'))) {
    if (res.status === 204) {
      return {} as T;
    }
    throw new ApiError(502, 'Unerwartete Server-Antwort (kein gültiges JSON).');
  }
  return payload as T;
}

export const api = {
  // Auth
  me: () => requestJson<AuthMeResponse>('/api/auth/me'),
  setup: (username: string, password: string, displayName: string) =>
    requestJson<{ user: AuthUser }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ username, password, displayName }),
    }),
  login: (username: string, password: string) =>
    requestJson<LoginResult>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  verifyTotpLogin: (mfaToken: string, code: string) =>
    requestJson<{ user: AuthUser }>('/api/auth/login/verify-totp', {
      method: 'POST',
      body: JSON.stringify({ mfaToken, code }),
    }),
  getTotpStatus: () => requestJson<TotpStatus>('/api/auth/totp'),
  setupTotp: () => requestJson<TotpSetupResponse>('/api/auth/totp/setup', { method: 'POST' }),
  enableTotp: (code: string) =>
    requestJson<{ ok: boolean; recoveryCodes: string[] }>('/api/auth/totp/enable', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  disableTotp: (password: string, code: string) =>
    requestJson<{ ok: boolean }>('/api/auth/totp/disable', {
      method: 'POST',
      body: JSON.stringify({ password, code }),
    }),
  checkResetToken: (resetToken: string) =>
    requestJson<ResetTokenInfo>(`/api/auth/reset/${encodeURIComponent(resetToken.trim())}`),
  redeemResetToken: (resetToken: string, newPassword: string) =>
    requestJson<{ ok: boolean; username: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ resetToken: resetToken.trim(), newPassword }),
    }),
  logout: () => requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  checkUsernameAvailable: (username: string) =>
    requestJson<{ available: boolean; reason: string }>(
      `/api/auth/username-available?username=${encodeURIComponent(username.trim().toLowerCase())}`
    ),
  changePassword: (
    currentPassword: string,
    newPassword: string,
    profile?: { newUsername?: string; displayName?: string; avatarColor?: string }
  ) =>
    requestJson<{ ok: boolean; user?: AuthUser }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({
        currentPassword,
        newPassword,
        ...(profile?.newUsername !== undefined ? { newUsername: profile.newUsername } : {}),
        ...(profile?.displayName !== undefined ? { displayName: profile.displayName } : {}),
        ...(profile?.avatarColor !== undefined ? { avatarColor: profile.avatarColor } : {}),
      }),
    }),
  updateOwnProfile: (payload: { username?: string; displayName?: string; avatarColor?: string }) =>
    requestJson<{ ok: boolean; user: AuthUser }>('/api/account/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getAccountSummary: () => requestJson<AccountSummaryResponse>('/api/account/summary'),
  exportAccountData: () => requestJson<Record<string, unknown>>('/api/account/export'),
  deleteAccount: (password: string) =>
    requestJson<{ ok: boolean }>('/api/account', {
      method: 'DELETE',
      body: JSON.stringify({ password }),
    }),

  // Admin
  listUsers: () => requestJson<{ users: AuthUser[] }>('/api/admin/users'),
  createUser: (username: string, password: string, displayName: string, role: 'admin' | 'member') =>
    requestJson<{ user: AuthUser }>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify({ username, password, displayName, role }),
    }),
  setUserActive: (userId: number, isActive: boolean) =>
    requestJson<{ ok: boolean }>(`/api/admin/users/${userId}/active`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    }),
  updateUserRole: (userId: number, role: 'admin' | 'member') =>
    requestJson<{ ok: boolean; user: AuthUser }>(`/api/admin/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),
  revokeUserSessions: (userId: number) =>
    requestJson<{ ok: boolean; revokedSessions: number }>(
      `/api/admin/users/${userId}/revoke-sessions`,
      { method: 'POST' }
    ),
  unlockUser: (userId: number) =>
    requestJson<{ ok: boolean; unlockedUserId: number }>(
      `/api/admin/users/${userId}/unlock`,
      { method: 'POST' }
    ),
  deleteUser: (userId: number) =>
    requestJson<{ ok: boolean; deletedUserId: number; label: string }>(
      `/api/admin/users/${userId}`,
      { method: 'DELETE' }
    ),
  resetUserPassword: (userId: number, newPassword: string) =>
    requestJson<{ ok: boolean }>(`/api/admin/users/${userId}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ newPassword }),
    }),
  resetUserTempPassword: (
    userId: number,
    payload: {
      expiresHours?: number;
      recipientEmail?: string;
      personalNote?: string;
      sendEmail?: boolean;
    } = {}
  ) =>
    requestJson<ServerEmailInviteResponse>(`/api/admin/users/${userId}/reset-temp-password`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createEmailInvite: (payload: {
    email: string;
    role?: 'admin' | 'member';
    expiresHours?: number;
    personalNote?: string;
    sendEmail?: boolean;
  }) =>
    requestJson<ServerEmailInviteResponse>('/api/admin/email-invites', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getInviteSettings: () =>
    requestJson<{ settings: ServerInviteSettings; smtpConfigured: boolean; publicAppUrl: string }>(
      '/api/admin/invite-settings'
    ),
  updateInviteSettings: (payload: Partial<ServerInviteSettings>) =>
    requestJson<{ settings: ServerInviteSettings; smtpConfigured: boolean; publicAppUrl: string }>(
      '/api/admin/invite-settings',
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),
  createUserResetLink: (userId: number) =>
    requestJson<PasswordResetLinkResponse>(`/api/admin/users/${userId}/reset-link`, {
      method: 'POST',
    }),
  getAuditLogs: (limit = 50) =>
    requestJson<{ logs: AuditLogEntry[] }>(`/api/admin/audit-logs?limit=${encodeURIComponent(String(limit))}`),
  checkInvite: (inviteToken: string) =>
    requestJson<InvitationInfo>(`/api/auth/invite/${encodeURIComponent(inviteToken.trim())}`),
  acceptInvite: (payload: {
    inviteToken: string;
    username: string;
    password: string;
    displayName?: string;
  }) =>
    requestJson<{ user: AuthUser }>('/api/auth/accept-invite', {
      method: 'POST',
      body: JSON.stringify({
        inviteToken: payload.inviteToken.trim(),
        username: payload.username,
        password: payload.password,
        displayName: payload.displayName || '',
      }),
    }),
  listInvitations: () => requestJson<{ invitations: InvitationRecord[] }>('/api/admin/invitations'),
  createInvitation: (payload: {
    invitedLabel?: string;
    role?: 'admin' | 'member';
    expiresHours?: number;
    maxUses?: number;
  }) =>
    requestJson<{ invitation: InvitationRecord; token: string; invitePath: string }>(
      '/api/admin/invitations',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  revokeInvitation: (inviteId: number) =>
    requestJson<{ ok: boolean }>(`/api/admin/invitations/${inviteId}`, { method: 'DELETE' }),

  // State, Queue & System
  getState: () => requestJson<AppState>('/api/state'),
  resetKeepInventory: (opts?: { clearOffers?: boolean; allUsers?: boolean }) =>
    requestJson<{ ok: boolean; counts?: Record<string, number>; usersReset?: number }>(
      opts?.allUsers ? '/api/admin/reset-keep-inventory' : '/api/state/reset-keep-inventory',
      {
        method: 'POST',
        body: JSON.stringify({ clearOffers: Boolean(opts?.clearOffers) }),
      }
    ),
  getQueue: () => requestJson<QueueResponse>('/api/queue'),
  getSystemStatus: () => requestJson<SystemStatusResponse>('/api/system/status'),

  // Inventory
  createInventoryItem: (
    item: Pick<
      InventoryItem,
      | 'name'
      | 'quantity'
      | 'amount'
      | 'category'
      | 'status'
      | 'shelfLifeDays'
      | 'expiresAt'
      | 'stock'
      | 'storageLocation'
      | 'store'
      | 'priceEur'
      | 'tags'
      | 'notes'
      | 'barcode'
    >
  ) =>
    requestJson<{ id: string }>('/api/inventory', {
      method: 'POST',
      body: JSON.stringify(item),
    }),
  patchInventoryItem: (
    id: string,
    patch: Partial<{
      name: InventoryItem['name'];
      quantity: InventoryItem['quantity'];
      amount: InventoryItem['amount'];
      category: InventoryItem['category'];
      status: InventoryItem['status'];
      shelfLifeDays: InventoryItem['shelfLifeDays'];
      expiresAt: InventoryItem['expiresAt'];
      stock: InventoryItem['stock'] | null;
      storageLocation: InventoryItem['storageLocation'] | '';
      store: string;
      priceEur: number | null;
      tags: string[];
      notes: string;
      barcode: string;
    }>
  ) =>
    requestJson<{ ok: boolean }>(`/api/inventory/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteInventoryItem: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/inventory/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  verifyInventoryPhoto: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/inventory/${encodeURIComponent(id)}/verify-photo`, { method: 'POST' }),
  clearInventoryPhoto: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/inventory/${encodeURIComponent(id)}/photo-clear`, { method: 'POST' }),
  getInventoryPhotoCandidates: (id: string, query = '', packaging = '', ean = '') => {
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (packaging.trim() && packaging !== 'auto') params.set('packaging', packaging.trim());
    if (ean.trim()) params.set('ean', ean.trim());
    const qs = params.toString();
    return requestJson<{
      candidates: Array<{
        title?: string;
        brand?: string;
        quantity?: string;
        packaging_kind?: string;
        packaging_label?: string;
        actual_container?: string;
        image_url?: string;
        preview_url?: string;
        source?: PhotoCandidateSource;
        ean?: string;
        score?: number;
        brand_conflict?: boolean;
        container_conflict?: boolean;
        auto_verify?: boolean;
        reasons?: string[];
      }>;
    }>(`/api/inventory/${encodeURIComponent(id)}/photo-candidates${qs ? `?${qs}` : ''}`);
  },
  pickInventoryPhoto: (id: string, imageUrl: string) =>
    requestJson<{ customImageDataUrl: string }>(`/api/inventory/${encodeURIComponent(id)}/photo-pick`, {
      method: 'POST',
      body: JSON.stringify({ imageUrl }),
    }),
  uploadInventoryPhoto: (id: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return requestJson<{ customImageDataUrl: string }>(`/api/inventory/${encodeURIComponent(id)}/photo-upload`, {
      method: 'POST',
      headers: CSRF_HEADER,
      body: form,
    });
  },

  // Shared Product Catalog & Barcode Lookup
  listCatalog: (q = '', limit = 120) => {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    params.set('limit', String(limit));
    return requestJson<{ entries: CatalogEntry[] }>(`/api/catalog?${params.toString()}`);
  },
  lookupBarcode: (ean: string) =>
    requestJson<BarcodeLookupResult>(`/api/catalog/barcode/${encodeURIComponent(ean.trim())}`),
  upsertCatalogEntry: (payload: {
    ean?: string;
    name: string;
    brand?: string;
    quantityLabel?: string;
    category?: string;
    packaging?: string;
    store?: string;
    defaultShelfLifeDays?: number;
    imageUrl?: string;
    imageSource?: string;
    verified?: boolean;
  }) =>
    requestJson<{ entry: CatalogEntry }>('/api/catalog', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  uploadCatalogPhoto: (entryId: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return requestJson<{ entry: CatalogEntry }>(`/api/catalog/${encodeURIComponent(entryId)}/photo-upload`, {
      method: 'POST',
      headers: CSRF_HEADER,
      body: form,
    });
  },
  deleteCatalogEntry: (entryId: string) =>
    requestJson<{ ok: boolean }>(`/api/catalog/${encodeURIComponent(entryId)}`, { method: 'DELETE' }),

  // Scans & Inbox
  uploadScan: (
    scanType: 'auto' | 'receipt' | 'product' | 'flyer',
    files: File[],
    store = '',
    rotation: 0 | 90 | 180 | 270 = 0,
    allowVision = true
  ) => {
    const form = new FormData();
    const maxFiles = scanType === 'receipt' || scanType === 'auto' ? 8 : 1;
    for (const file of files.slice(0, maxFiles)) {
      form.append('files', file);
    }
    form.append('store', store);
    form.append('rotation', String(rotation));
    form.append('allowVision', allowVision ? 'true' : 'false');
    return requestJson<import('./types').ScanUploadResult>(`/api/scans/${scanType}`, {
      method: 'POST',
      headers: CSRF_HEADER,
      body: form,
      signal: AbortSignal.timeout(300_000),
    });
  },
  stageStructuredScan: (payload: {
    scanType: 'receipt' | 'product';
    sourceLabel: string;
    items: StagedScanEntry['items'];
    cookingTotalEur?: number;
    snacksTotalEur?: number;
    otherFoodTotalEur?: number;
    excludedNote?: string;
    engine?: string;
  }) =>
    requestJson<{
      id: string;
      detectedType: 'receipt' | 'product';
      detectedStore?: string;
      label?: string;
      itemCount?: number;
      engine?: string;
    }>('/api/scans/staged', {
      method: 'POST',
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    }),
  uploadReceiptText: (text: string, store = '') =>
    requestJson<{
      id: string;
      detectedType: 'receipt';
      detectedStore?: string;
      label?: string;
      itemCount?: number;
      engine?: string;
    }>('/api/scans/receipt-text', {
      method: 'POST',
      body: JSON.stringify({ text, store }),
      signal: AbortSignal.timeout(30_000),
    }),
  uploadReceiptPdf: (file: File, store = '') => {
    const form = new FormData();
    form.append('file', file);
    form.append('store', store);
    return requestJson<{
      id: string;
      detectedType: 'receipt';
      detectedStore?: string;
      label?: string;
      itemCount?: number;
      engine?: string;
    }>('/api/scans/receipt-pdf', {
      method: 'POST',
      headers: CSRF_HEADER,
      body: form,
      signal: AbortSignal.timeout(45_000),
    });
  },
  commitInbox: (entry: StagedScanEntry) =>
    requestJson<{ ok: boolean }>(`/api/inbox/${encodeURIComponent(entry.id)}/commit`, {
      method: 'POST',
      body: JSON.stringify({
        items: entry.items,
        offers: entry.offers,
        sourceLabel: entry.sourceLabel,
        receiptDate: entry.receiptDate,
        cookingTotalEur: entry.cookingTotalEur,
        snacksTotalEur: entry.snacksTotalEur,
        otherFoodTotalEur: entry.otherFoodTotalEur,
        excludedNote: entry.excludedNote,
      }),
    }),
  deleteInbox: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/inbox/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Recipes
  generateRescueRecipes: (wish: string) =>
    requestJson<RescueResponse>('/api/recipes/rescue', {
      method: 'POST',
      body: JSON.stringify({ wish }),
    }),
  askRecipeFollowup: (recipeContext: string, question: string) =>
    requestJson<{ answer: string }>('/api/recipes/followup', {
      method: 'POST',
      body: JSON.stringify({ recipeContext, question }),
    }),
  verifyRecipe: (query: string) =>
    requestJson<{ results: RecipeVerifyHit[] }>(`/api/recipes/verify?q=${encodeURIComponent(query.trim())}`),
  listCustomRecipes: () =>
    requestJson<{ recipes: RecipeCard[] }>('/api/recipes/custom'),
  createCustomRecipe: (recipe: RecipeCard) =>
    requestJson<{ recipe: RecipeCard }>('/api/recipes/custom', {
      method: 'POST',
      body: JSON.stringify({ recipe }),
    }),
  updateCustomRecipe: (numericId: string, recipe: RecipeCard) =>
    requestJson<{ recipe: RecipeCard }>(`/api/recipes/custom/${encodeURIComponent(numericId)}`, {
      method: 'PUT',
      body: JSON.stringify({ recipe }),
    }),
  deleteCustomRecipe: (numericId: string) =>
    requestJson<{ ok: boolean }>(`/api/recipes/custom/${encodeURIComponent(numericId)}`, {
      method: 'DELETE',
    }),
  importRecipeFromUrl: (url: string, useLlmFallback = true) =>
    requestJson<{ recipe: RecipeCard; importMethod: 'jsonld' | 'llm'; warning?: string }>(
      '/api/recipes/import-url',
      {
        method: 'POST',
        body: JSON.stringify({ url: url.trim(), useLlmFallback }),
      }
    ),
  planRecipe: (recipe: RecipeCard, cookDate: string) =>
    requestJson<{ id: string }>('/api/planned-recipes', {
      method: 'POST',
      body: JSON.stringify({ recipe, cookDate, priority: 'normal' }),
    }),
  deletePlannedRecipe: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/planned-recipes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  markRecipeCooked: (
    id: string,
    opts?: {
      servingsScale?: number;
      leftoverPortions?: number;
      leftoverStorage?: 'fridge' | 'freezer';
    }
  ) =>
    requestJson<{ ok: boolean; deducted: string[] }>(`/api/planned-recipes/${encodeURIComponent(id)}/cooked`, {
      method: 'POST',
      body: JSON.stringify(opts ?? {}),
    }),

  // Location & Image Enrichment
  lookupLocation: (plz: string) =>
    requestJson<LocationLookupResponse>(`/api/location/lookup?plz=${encodeURIComponent(plz.trim())}`),
  enrichImages: (scope: 'offers' | 'inventory' | 'all' = 'all', limit = 24) =>
    requestJson<ImageEnrichResponse>('/api/images/enrich', {
      method: 'POST',
      body: JSON.stringify({ scope, limit }),
    }),

  // Offers & Custom Store Sources
  startOfferFetch: (
    stores?: string[],
    options?: {
      includeSnacks?: boolean;
      includeNonFood?: boolean;
      fetchAllCatalog?: boolean;
      appendReport?: boolean;
      notifyOnComplete?: boolean;
    }
  ) =>
    requestJson<{ jobId: string; alreadyRunning?: boolean }>('/api/offers/fetch/start', {
      method: 'POST',
      body: JSON.stringify({
        stores: stores && stores.length > 0 ? stores : null,
        includeSnacks: options?.includeSnacks ?? null,
        includeNonFood: options?.includeNonFood ?? null,
        fetchAllCatalog: Boolean(options?.fetchAllCatalog),
        appendReport: Boolean(options?.appendReport),
        notifyOnComplete: options?.notifyOnComplete ?? true,
      }),
    }),
  getOfferFetchStatus: (jobId: string) =>
    requestJson<OfferFetchJobStatus>(`/api/offers/fetch/status/${encodeURIComponent(jobId)}`),
  cancelOfferFetch: (jobId: string) =>
    requestJson<{ ok: boolean }>(`/api/offers/fetch/cancel/${encodeURIComponent(jobId)}`, {
      method: 'POST',
    }),
  fetchWeeklyOffers: async (
    stores?: string[],
    options?: {
      includeSnacks?: boolean;
      includeNonFood?: boolean;
      fetchAllCatalog?: boolean;
      onProgress?: (message: string) => void;
      signal?: AbortSignal;
    }
  ): Promise<OfferFetchReport> => {
    const runBatch = async (
      batchStores: string[] | undefined,
      batchOpts: {
        includeSnacks?: boolean;
        includeNonFood?: boolean;
        fetchAllCatalog?: boolean;
        appendReport?: boolean;
        notifyOnComplete?: boolean;
        prefix?: string;
      }
    ): Promise<OfferFetchReport> => {
      if (options?.signal?.aborted) {
        throw new Error('Angebotsabruf abgebrochen.');
      }
      const started = await api.startOfferFetch(batchStores, {
        includeSnacks: batchOpts.includeSnacks,
        includeNonFood: batchOpts.includeNonFood,
        fetchAllCatalog: batchOpts.fetchAllCatalog,
        appendReport: batchOpts.appendReport,
        notifyOnComplete: batchOpts.notifyOnComplete,
      });
      const jobId = started.jobId;
      let cancelSent = false;
      const onAbort = () => {
        if (!cancelSent) {
          cancelSent = true;
          void api.cancelOfferFetch(jobId).catch(() => {});
        }
      };
      options?.signal?.addEventListener('abort', onAbort, { once: true });
      let consecutivePollErrors = 0;
      try {
        while (true) {
          if (options?.signal?.aborted && !cancelSent) {
            cancelSent = true;
            await api.cancelOfferFetch(jobId).catch(() => {});
          }
          await new Promise((resolve) => window.setTimeout(resolve, 1100));
          let st: OfferFetchJobStatus;
          try {
            st = await api.getOfferFetchStatus(jobId);
            consecutivePollErrors = 0;
          } catch (err) {
            if (err instanceof ApiError && (err.status === 401 || err.status === 403 || err.status === 404)) {
              throw err;
            }
            consecutivePollErrors += 1;
            if (consecutivePollErrors >= 5) {
              throw err;
            }
            continue;
          }
          if (st.message) {
            options?.onProgress?.(batchOpts.prefix ? `${batchOpts.prefix} ${st.message}` : st.message);
          }
          if (st.done) {
            if (st.error) {
              throw new Error(st.error);
            }
            if (st.report) {
              return st.report;
            }
            throw new Error('Angebotsabruf beendet, aber kein Bericht erhalten.');
          }
        }
      } finally {
        options?.signal?.removeEventListener('abort', onAbort);
      }
    };

    const BATCH_SIZE = 5;
    if (stores && stores.length > BATCH_SIZE) {
      const chunks: string[][] = [];
      for (let i = 0; i < stores.length; i += BATCH_SIZE) {
        chunks.push(stores.slice(i, i + BATCH_SIZE));
      }
      let latestReport: OfferFetchReport | null = null;
      for (let i = 0; i < chunks.length; i += 1) {
        if (options?.signal?.aborted) {
          throw new Error('Angebotsabruf abgebrochen.');
        }
        const isLast = i === chunks.length - 1;
        const prefix = `Paket ${i + 1}/${chunks.length}:`;
        options?.onProgress?.(`${prefix} Starte ${chunks[i].join(', ')} …`);
        latestReport = await runBatch(chunks[i], {
          includeSnacks: options?.includeSnacks,
          includeNonFood: options?.includeNonFood,
          fetchAllCatalog: Boolean(options?.fetchAllCatalog),
          appendReport: i > 0,
          notifyOnComplete: isLast,
          prefix,
        });
        if (!isLast) {
          await new Promise((resolve) => window.setTimeout(resolve, 500));
        }
      }
      if (latestReport) {
        return latestReport;
      }
      throw new Error('Angebotsabruf beendet, aber kein Bericht erhalten.');
    }

    return runBatch(stores, {
      includeSnacks: options?.includeSnacks,
      includeNonFood: options?.includeNonFood,
      fetchAllCatalog: Boolean(options?.fetchAllCatalog),
      appendReport: false,
      notifyOnComplete: true,
    });
  },
  fetchOffersDirect: async (options: {
    stores?: string[];
    postalCode?: string;
    reweMarketId?: string;
    customStores?: Array<{ name: string; flyerUrl?: string; searchQuery?: string }>;
    bulk?: boolean;
    forceRefresh?: boolean;
    onProgress?: (message: string) => void;
    signal?: AbortSignal;
  }): Promise<{ offers: WeeklyOffer[]; report: OfferFetchReport }> => {
    const storeList = (options.stores || []).map((s) => s.trim()).filter(Boolean);
    const BATCH_SIZE = 4;
    const chunks: string[][] = [];
    if (storeList.length > BATCH_SIZE) {
      for (let i = 0; i < storeList.length; i += BATCH_SIZE) {
        chunks.push(storeList.slice(i, i + BATCH_SIZE));
      }
    } else {
      chunks.push(storeList);
    }

    const mergedOffers: WeeklyOffer[] = [];
    const mergedStoreReports: NonNullable<OfferFetchReport['storeReports']> = [];
    const mergedErrors: string[] = [];
    let latestWeekKey = '';
    let fetchedAt = new Date().toISOString();
    let totalCachedImages = 0;

    for (let idx = 0; idx < chunks.length; idx += 1) {
      if (options.signal?.aborted) {
        throw new Error('Angebotsabruf abgebrochen.');
      }
      const chunk = chunks[idx];
      if (chunk.length > 0) {
        const prefix = chunks.length > 1 ? `Paket ${idx + 1}/${chunks.length}: ` : '';
        options.onProgress?.(`${prefix}Lade ${chunk.join(', ')} …`);
      }
      const payload = await requestJson<{ offers: WeeklyOffer[]; report: OfferFetchReport }>(
        '/api/offers/fetch-direct',
        {
          method: 'POST',
          signal:
            options.signal ??
            (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
              ? AbortSignal.timeout(90_000)
              : undefined),
          body: JSON.stringify({
            stores: chunk.length > 0 ? chunk : undefined,
            postalCode: options.postalCode || '85635',
            reweMarketId: options.reweMarketId || '',
            customStores: options.customStores || [],
            bulk: Boolean(options.bulk),
            forceRefresh: Boolean(options.forceRefresh),
          }),
        }
      );
      if (Array.isArray(payload.offers)) {
        mergedOffers.push(...payload.offers);
      }
      if (payload.report) {
        latestWeekKey = payload.report.week_key || latestWeekKey;
        fetchedAt = payload.report.fetchedAt || fetchedAt;
        totalCachedImages += payload.report.cached_images ?? 0;
        if (Array.isArray(payload.report.errors)) {
          mergedErrors.push(...payload.report.errors);
        }
        if (Array.isArray(payload.report.storeReports)) {
          mergedStoreReports.push(...payload.report.storeReports);
        }
      }
    }

    return {
      offers: mergedOffers,
      report: {
        week_key: latestWeekKey,
        fetchedAt,
        total: mergedOffers.length,
        cached_images: totalCachedImages,
        errors: mergedErrors,
        storeReports: mergedStoreReports,
      },
    };
  },
  probeOfferSource: (
    payload: {
      store: string;
      flyerUrl?: string;
      searchQuery?: string;
      postalCode?: string;
    },
    signal?: AbortSignal
  ) =>
    requestJson<OfferProbeResult>('/api/offers/probe', {
      method: 'POST',
      signal,
      body: JSON.stringify(payload),
    }),
  listCustomStores: () => requestJson<{ stores: CustomStoreSource[] }>('/api/stores/custom'),
  createCustomStore: (payload: { name: string; flyerUrl?: string; searchQuery?: string; enabled?: boolean }) =>
    requestJson<{ store: CustomStoreSource }>('/api/stores/custom', {
      method: 'POST',
      body: JSON.stringify({
        name: payload.name,
        flyerUrl: payload.flyerUrl || '',
        searchQuery: payload.searchQuery || '',
        enabled: payload.enabled ?? true,
      }),
    }),
  deleteCustomStore: (storeId: number) =>
    requestJson<{ ok: boolean }>(`/api/stores/custom/${encodeURIComponent(String(storeId))}`, {
      method: 'DELETE',
    }),
  clearOfferPhoto: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/offers/${encodeURIComponent(id)}/photo-clear`, {
      method: 'POST',
    }),
  createOffer: (offer: Omit<WeeklyOffer, 'id'>) =>
    requestJson<{ saved: number }>('/api/offers', {
      method: 'POST',
      body: JSON.stringify(offer),
    }),
  deleteOffer: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/offers/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  clearOffers: (store: string) =>
    requestJson<{ ok: boolean }>(`/api/offers?store=${encodeURIComponent(store)}`, { method: 'DELETE' }),

  // Meal Plan & Shopping
  generateMealPlan: (dayToReplace = '', avoidTitles: string[] = []) =>
    requestJson<{ ok: boolean }>('/api/meal-plan/generate', {
      method: 'POST',
      body: JSON.stringify({ dayToReplace, avoidTitles }),
    }),
  saveMealPlan: (plan: MealPlan) =>
    requestJson<{ ok: boolean }>('/api/meal-plan', {
      method: 'PUT',
      body: JSON.stringify(plan),
    }),
  createShoppingItem: (payload: {
    item: string;
    store: string;
    category?: string;
    offerStore?: string;
    offerProduct?: string;
    offerPrice?: number;
    priority?: 'hoch' | 'normal' | 'niedrig';
    note?: string;
    plannedBuyDate?: string;
    plannedBuyLabel?: string;
  }) =>
    requestJson<{ id: string | null }>('/api/shopping', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  patchShoppingItem: (id: string, checked: boolean) =>
    requestJson<{ ok: boolean }>(`/api/shopping/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ checked }),
    }),
  updateShoppingItemOffer: (
    id: string,
    payload: { store: string; offerStore: string; offerProduct?: string; offerPrice: number }
  ) =>
    requestJson<{ ok: boolean }>(`/api/shopping/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  applyShoppingActions: (actions: Record<string, { action: ShoppingAction; item: string; category: string }>) =>
    requestJson<{ removed: number; moved_to_pantry: number; excluded: number }>('/api/shopping/apply-actions', {
      method: 'POST',
      body: JSON.stringify({ actions }),
    }),
  clearCheckedShopping: () => requestJson<{ ok: boolean }>('/api/shopping?checked_only=1', { method: 'DELETE' }),

  // Budget
  setBudgetLimit: (category: BudgetCategory, monthlyLimit: number) =>
    requestJson<{ ok: boolean }>('/api/budget/limits', {
      method: 'PUT',
      body: JSON.stringify({ category, monthlyLimit }),
    }),
  createExpense: (entry: Omit<ExpenseEntry, 'id'>) =>
    requestJson<{ id: string }>('/api/expenses', {
      method: 'POST',
      body: JSON.stringify(entry),
    }),
  deleteExpense: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/expenses/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  deleteReceipt: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/receipts/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  purgeOldReceipts: (olderThanDays: number) =>
    requestJson<{ ok: boolean; removed: number }>(
      `/api/receipts/purge?older_than_days=${encodeURIComponent(String(olderThanDays))}`,
      { method: 'DELETE' }
    ),
  clearCookedHistory: () =>
    requestJson<{ ok: boolean; removed: number }>('/api/cooked-recipes', { method: 'DELETE' }),

  // Preferences, Equipment & Exclusions
  patchPreferences: (
    patch: Partial<UserPreferences> & {
      inventoryView?: 'photos' | 'compact' | 'table';
      savingsLog?: SavingsEntry[];
      stapleRules?: StapleRule[];
      mealPlanChat?: MealPlanChatMessage[];
    }
  ) =>
    requestJson<{ ok: boolean }>('/api/preferences', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  setEquipment: (name: string, available: boolean) =>
    requestJson<{ ok: boolean }>('/api/equipment', {
      method: 'PUT',
      body: JSON.stringify({ name, available }),
    }),
  createExclusion: (rule: Omit<ExcludedRule, 'id'>) =>
    requestJson<{ id: string }>('/api/exclusions', {
      method: 'POST',
      body: JSON.stringify({
        itemName: rule.itemName,
        mode: rule.mode,
        snoozeUntil: rule.snoozeUntil || '',
        maxPerWeek: rule.maxPerWeek || 0,
      }),
    }),
  deleteExclusion: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/exclusions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  recordTasteSignal: (payload: {
    signalType: TasteSignalType;
    targetLabel: string;
    numericValue?: number;
    cuisine?: string;
    prepMinutes?: number;
  }) =>
    requestJson<{ suggestions: PreferenceSuggestion[] }>('/api/preferences/signals', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  respondPreferenceSuggestion: (id: string, action: 'accept' | 'snooze' | 'dismiss') =>
    requestJson<{ ok: boolean; message: string; suggestions: PreferenceSuggestion[] }>(
      `/api/preferences/suggestions/${encodeURIComponent(id)}/respond`,
      {
        method: 'POST',
        body: JSON.stringify({ action }),
      }
    ),
  resetTasteMemory: () =>
    requestJson<{ ok: boolean }>('/api/preferences/signals/reset', { method: 'POST' }),

  // Kitchen Calendar, Cooked Batch Components & iCalendar Sync
  upsertCalendarDay: (dateIso: string, entry: CalendarDayEntry) =>
    requestJson<CalendarDayEntry>(`/api/calendar/days/${encodeURIComponent(dateIso)}`, {
      method: 'PUT',
      body: JSON.stringify(entry),
    }),
  deleteCalendarDay: (dateIso: string) =>
    requestJson<{ ok: boolean }>(`/api/calendar/days/${encodeURIComponent(dateIso)}`, {
      method: 'DELETE',
    }),
  createCookedComponent: (payload: Omit<CookedComponent, 'id'>) =>
    requestJson<CookedComponent>('/api/components', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  patchCookedComponent: (
    id: string,
    patch: Partial<Pick<CookedComponent, 'portionsRemaining' | 'containerCount' | 'storage' | 'expiresAt' | 'notes'>>
  ) =>
    requestJson<{ ok: boolean; component: CookedComponent | null }>(
      `/api/components/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),
  deleteCookedComponent: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/components/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getCalendarToken: () => requestJson<{ token: string; path: string }>('/api/calendar/token'),
  rotateCalendarToken: () =>
    requestJson<{ token: string; path: string }>('/api/calendar/token/rotate', { method: 'POST' }),

  // Appliances (Photo Recognition + Specs)
  identifyAppliance: (file: File, rotateDeg: QuarterTurn = 0) => {
    const form = new FormData();
    form.append('file', file);
    form.append('rotateDeg', String(rotateDeg));
    return requestJson<ApplianceIdentifyResult>('/api/appliances/identify', {
      method: 'POST',
      headers: CSRF_HEADER,
      body: form,
    });
  },
  createAppliance: (payload: Omit<ApplianceProfile, 'id' | 'addedAt'>) =>
    requestJson<ApplianceProfile>('/api/appliances', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteAppliance: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/appliances/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Offline FTS5 Recipe Catalog Browser (separate read-only catalog DB)
  getRecipeCatalogStats: () =>
    requestJson<{
      dbExists: boolean;
      totalRecipes: number;
      canonicalCount: number;
      variantCount: number;
      categories: Record<string, number>;
      sources: Record<string, number>;
    }>('/api/recipes/catalog/stats'),
  searchRecipeCatalog: (params: {
    q?: string;
    ingredient?: string;
    pantry?: string[];
    maxMinutes?: number;
    diet?: string;
    category?: string;
    onlyCanonical?: boolean;
    sort?: 'relevance' | 'title' | 'time' | 'ingredients' | 'quality';
    sortDir?: 'asc' | 'desc';
    limit?: number;
    offset?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.ingredient) qs.set('ingredient', params.ingredient);
    if (params.pantry && params.pantry.length > 0) qs.set('pantry', params.pantry.slice(0, 60).join(','));
    if (params.maxMinutes && params.maxMinutes > 0) qs.set('max_minutes', String(Math.round(params.maxMinutes)));
    if (params.diet) qs.set('diet', params.diet);
    if (params.category) qs.set('category', params.category);
    if (params.onlyCanonical !== undefined) qs.set('only_canonical', params.onlyCanonical ? 'true' : 'false');
    if (params.sort) qs.set('sort', params.sort);
    if (params.sortDir) qs.set('sort_dir', params.sortDir);
    qs.set('limit', String(params.limit ?? 24));
    qs.set('offset', String(params.offset ?? 0));
    return requestJson<{
      items: Array<Record<string, unknown>>;
      total: number;
      dbExists: boolean;
    }>(`/api/recipes/catalog/search?${qs.toString()}`);
  },
  getRecipeCatalogVariants: (recipeId: number) =>
    requestJson<{
      recipe: Record<string, unknown>;
      variants: Array<Record<string, unknown>>;
      clusterKey: string;
    }>(`/api/recipes/catalog/${encodeURIComponent(String(recipeId))}/variants`),
};
