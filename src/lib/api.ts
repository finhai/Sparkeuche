import type {
  AppState,
  BudgetCategory,
  ExcludedRule,
  ExpenseEntry,
  InventoryItem,
  QueueJobNotice,
  RecipeCard,
  ShoppingAction,
  StagedScanEntry,
  UserPreferences,
  WeeklyOffer,
} from './types';

export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  role: 'admin' | 'member';
  isActive: boolean;
  createdAt: string;
}

export interface AuthMeResponse {
  needsSetup: boolean;
  user: AuthUser | null;
}

export interface QueueResponse {
  busy: boolean;
  maxQueue: number;
  maxPerUser: number;
  jobs: QueueJobNotice[];
}

export interface SystemStatusResponse {
  ollamaReachable: boolean;
  models: string[];
  runningModels: string[];
  ramAvailableMb: number | null;
  diskFreeGb: number;
  queue: QueueResponse;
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

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
  }
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'SparKueche');
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  let payload: unknown = null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }
  }
  if (!res.ok) {
    const detail =
      payload && typeof payload === 'object' && 'detail' in payload && typeof (payload as { detail: unknown }).detail === 'string'
        ? (payload as { detail: string }).detail
        : `Serverfehler (HTTP ${res.status}).`;
    throw new ApiError(res.status, detail);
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
    requestJson<{ user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  logout: () => requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  changePassword: (currentPassword: string, newPassword: string) =>
    requestJson<{ ok: boolean }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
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
  resetUserPassword: (userId: number, newPassword: string) =>
    requestJson<{ ok: boolean }>(`/api/admin/users/${userId}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ newPassword }),
    }),

  // State, Queue & System
  getState: () => requestJson<AppState>('/api/state'),
  getQueue: () => requestJson<QueueResponse>('/api/queue'),
  getSystemStatus: () => requestJson<SystemStatusResponse>('/api/system/status'),

  // Inventory
  createInventoryItem: (item: Pick<InventoryItem, 'name' | 'quantity' | 'amount' | 'category' | 'status' | 'shelfLifeDays' | 'expiresAt'>) =>
    requestJson<{ id: string }>('/api/inventory', {
      method: 'POST',
      body: JSON.stringify(item),
    }),
  patchInventoryItem: (
    id: string,
    patch: Partial<Pick<InventoryItem, 'name' | 'quantity' | 'amount' | 'category' | 'status' | 'shelfLifeDays' | 'expiresAt'>>
  ) =>
    requestJson<{ ok: boolean }>(`/api/inventory/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteInventoryItem: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/inventory/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  verifyInventoryPhoto: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/inventory/${encodeURIComponent(id)}/verify-photo`, { method: 'POST' }),
  getInventoryPhotoCandidates: (id: string, query = '', packaging = '') => {
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (packaging.trim() && packaging !== 'auto') params.set('packaging', packaging.trim());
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
        source?: 'offer_db' | 'openfoodfacts' | 'searxng';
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

  // Scans & Inbox
  uploadScan: (scanType: 'receipt' | 'product' | 'flyer', files: File[], store = 'Penny') => {
    const form = new FormData();
    for (const file of files) {
      form.append('files', file);
    }
    form.append('store', store);
    return requestJson<{ id: string }>(`/api/scans/${scanType}`, {
      method: 'POST',
      headers: CSRF_HEADER,
      body: form,
    });
  },
  commitInbox: (entry: StagedScanEntry) =>
    requestJson<{ ok: boolean }>(`/api/inbox/${encodeURIComponent(entry.id)}/commit`, {
      method: 'POST',
      body: JSON.stringify({
        items: entry.items,
        offers: entry.offers,
        sourceLabel: entry.sourceLabel,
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
  planRecipe: (recipe: RecipeCard, cookDate: string) =>
    requestJson<{ id: string }>('/api/planned-recipes', {
      method: 'POST',
      body: JSON.stringify({ recipe, cookDate, priority: 'normal' }),
    }),
  deletePlannedRecipe: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/planned-recipes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  markRecipeCooked: (id: string) =>
    requestJson<{ ok: boolean; deducted: string[] }>(`/api/planned-recipes/${encodeURIComponent(id)}/cooked`, {
      method: 'POST',
    }),

  // Location & Image Enrichment
  lookupLocation: (plz: string) =>
    requestJson<LocationLookupResponse>(`/api/location/lookup?plz=${encodeURIComponent(plz.trim())}`),
  enrichImages: (scope: 'offers' | 'inventory' | 'all' = 'all', limit = 24) =>
    requestJson<ImageEnrichResponse>('/api/images/enrich', {
      method: 'POST',
      body: JSON.stringify({ scope, limit }),
    }),

  // Offers
  fetchWeeklyOffers: (stores?: string[], options?: { includeSnacks?: boolean; includeNonFood?: boolean }) =>
    requestJson<{ week_key: string; total: number; cached_images?: number; errors: string[] }>('/api/offers/fetch', {
      method: 'POST',
      body: JSON.stringify({
        stores: stores && stores.length > 0 ? stores : null,
        includeSnacks: options?.includeSnacks ?? null,
        includeNonFood: options?.includeNonFood ?? null,
      }),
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
  generateMealPlan: (dayToReplace = '') =>
    requestJson<{ ok: boolean }>('/api/meal-plan/generate', {
      method: 'POST',
      body: JSON.stringify({ dayToReplace }),
    }),
  createShoppingItem: (payload: {
    item: string;
    store: string;
    category?: string;
    offerStore?: string;
    offerPrice?: number;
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

  // Preferences, Equipment & Exclusions
  patchPreferences: (patch: Partial<UserPreferences> & { inventoryView?: 'photos' | 'compact' | 'table' }) =>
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
};
