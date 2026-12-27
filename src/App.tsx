import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  ChevronDown,
  Inbox,
  Info,
  Link2,
  LogOut,
  Monitor,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  Settings,
  Shield,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Undo2,
  WifiOff,
  X,
} from 'lucide-react';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { ForcePasswordChangeModal } from './components/ForcePasswordChangeModal';
import type { IntroSetupSavePayload } from './components/IntroSetupModal';
import { InviteEmailLoginModal } from './components/InviteEmailLoginModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { QuickActionSheet } from './components/QuickActionSheet';
import { ApiError, api, getLocalTodayIso, isServerMode, type AuthUser, type QueueResponse } from './lib/api';
import { inviteClient, type InviteAuthUser } from './lib/inviteClient';
import { lazyWithRetry, writeLocalStorageWithQuotaRecovery } from './lib/crashRecovery';
import { applyPwaUpdate, dismissPwaUpdate, subscribePwaUpdate } from './lib/pwaUpdates';
import {
  enqueueOfflineMutation,
  flushOfflineQueue,
  getOfflineQueueCount,
  isNetworkUnavailableError,
} from './lib/offlineQueue';
import { DEFAULT_PRIVACY_PREFERENCES } from './lib/analytics';
import {
  buildReconciliationPlan,
  formatShoppingAddFeedback,
  inferNoticeTone,
  type ActionToastAction,
  type ActionToastPayload,
  type ActionToastTone,
} from './lib/actionFeedback';
import type { CalendarSyncScope } from './lib/calendarSync';
import {
  PRIMARY_PILLARS,
  TAB_LABELS,
  getPillarSubTabs,
  isValidTabKey,
  resolveActivePillar,
  resolveTabFromQuery,
} from './lib/navigation';
import { mergeDisplayPreferences } from './lib/catalogs';
import {
  ensureHouseholdForUser,
  fetchHouseholdVersion,
  formatFirebaseSyncError,
  generatePairingCode,
  getOrCreateLocalDevice,
  joinHouseholdByPairingCode,
  leaveHouseholdGroup,
  pushStateToGroup,
  removeLinkedDevice,
  sanitizeStateForFirestore,
  saveLocalDeviceName,
  sendDeviceHandoff,
  subscribeHouseholdState,
  subscribeLinkedDevices,
  upsertDevicePresence,
  type EnsureHouseholdResult,
  type LinkedDeviceRecord,
  type LocalDeviceMeta,
  type PairingCodeResult,
} from './lib/deviceSync';
import { auth, googleProvider } from './lib/firebase';
import {
  cleanOfferDisplayName,
  DEFAULT_EQUIPMENT,
  DEFAULT_OFFER_EXCLUSIONS,
  STORE_CATALOG,
  calculateBudgetPacing,
  clearDeviceCaches,
  compactStateForDeviceCache,
  computeExpiresAt,
  deduplicateOffersCheapestAcrossStores,
  detectKnownBrands,
  findMatchingStudioPhotos,
  formatLocationHint,
  getPackagingLabel,
  isNonFoodDrugstoreOrPetText,
  isNonFoodLightingOrHardwareText,
  mergeShoppingItems,
  mergeShoppingItemsDetailed,
  normalizeAmountWithFillTag,
  repairInventoryItem,
  repairOfferCategory,
  resolveIngredientIconKey,
  sanitizeAmountLabel,
  sanitizeProductName,
  sanitizeReceiptExcludedNote,
  sanitizeReceiptStoreLabel,
  statusFromExpiry,
  storeMatches,
  wipeHistoryKeepInventoryState,
} from './lib/domain';
import {
  RECIPE_CATALOG,
  createInitialState,
  type QuickSnackPreset,
} from './lib/seedData';
import {
  applyMealPlanToCalendarDays,
  autoResolveExpiryConflictsOnPlan,
  computeClosedShopDatesForPlan,
  copyDayOrSlotToTargetDate,
  createQuickMealSlot,
  findExpiryScheduleConflicts,
  findUnscheduledUrgentPantryItems,
  generateGuidedMealPlan,
  getStorePlaceMeta,
  integrateUrgentPantryItemsIntoPlan,
  matchPlannedItemToShoppingList,
  matchesWithSynonyms,
  normalizeLegacyMealPlan,
  generatePlanFromFavoriteDishes,
  isLongLifeCondimentItem,
  partitionUnscheduledUrgentPantryItems,
  recomputeDayFromSlots,
  refreshMealPlanWithLiveData,
  removeExcludedIngredientsFromMealPlan,
  regenerateSingleSlotRecipe,
  replaceSingleSlotWithRecipe,
  replanSingleDay,
  rescheduleMealPlanShoppingTrips,
  reworkMealPlanAfterShoppingUpdate,
  setSlotConsumptionStatus,
  swapOrMoveMealSlots,
  syncMealPlanDefaultServings,
  toggleMealSlotOnDay,
  updateDayScheduleAndReplan,
  updateDayServingsAndRecalculate,
  updateSlotCustomIngredients,
} from './lib/smartPlanner';
import {
  appendDraftMealPlan,
  confirmAllPlanDays,
  createEmptyMealPlan,
  findUncheckedPlanShoppingItems,
  hasActiveConfirmedPlan,
  resolveDayPlanStatus,
} from './lib/planLifecycle';
import {
  loadStoredReservedRecipes,
  removeReservedRecipe,
  saveStoredReservedRecipes,
  toggleIngredientFoodPreference,
  upsertReservedRecipe,
} from './lib/reservedRecipes';
import {
  applyMultiServingConsumption,
  computeStockMetrics,
  consumeOnePieceOrUnit,
  isItemCriticalFood,
  isItemUrgentOrCriticalFood,
  isShelfStableNonCriticalItem,
  openSealedPack,
  parsePackSpec,
  suggestShelfLifeAfterOpen,
  suggestShelfLifeProfile,
  syncItemWithStock,
} from './lib/stock';
import {
  EMPTY_INVENTORY_HISTORY,
  INVENTORY_HISTORY_STORAGE_KEY,
  jumpInventoryHistoryToFuture,
  jumpInventoryHistoryToPast,
  parseInventoryHistoryFromStorage,
  pushInventoryHistory,
  redoInventoryHistory,
  serializeInventoryHistoryForStorage,
  undoInventoryHistory,
  type InventoryHistoryState,
} from './lib/inventoryHistory';
import {
  EMPTY_MEAL_PLAN_HISTORY,
  MEAL_PLAN_HISTORY_STORAGE_KEY,
  jumpMealPlanHistoryToFuture,
  jumpMealPlanHistoryToPast,
  parseMealPlanHistoryFromStorage,
  pushMealPlanHistory,
  redoMealPlanHistory,
  serializeMealPlanHistoryForStorage,
  undoMealPlanHistory,
  type MealPlanHistoryState,
} from './lib/mealPlanHistory';
import {
  backupRealStateBeforeTestMode,
  buildBudgetTestState,
  clearRealStateBackup,
  isBudgetTestModeActive,
  loadRealStateBackup,
  setBudgetTestModeActive,
} from './lib/budgetTestAccount';
import {
  deleteLocalCatalogEntry,
  lookupLocalBarcode,
  readFileAsDataUrl,
  searchLocalCatalog,
  setCatalogLocalPersistEnabled,
  upsertLocalCatalogEntry,
} from './lib/localCatalog';
import {
  buildDefaultStorePlaces,
  DEFAULT_CONTAINERS,
  DEFAULT_LLM_POWER_PROFILE,
  DEFAULT_MEAL_SLOTS,
  DEFAULT_OCCASION_RULES,
  DEFAULT_STOCK_UP_STRATEGY,
  DEFAULT_STORAGE_PROFILE,
  DEFAULT_WORK_SCHEDULE,
  normalizeDayScheduleType,
  previewIdentifyAppliance,
  resolveDayDisabledSlotIds,
  resolveDayScheduleType,
  setDateServingsOverride,
} from './lib/plannerLogic';
import { PhotoEnrichmentContext, PhotoModeContext } from './lib/photoModeContext';
import {
  DEFAULT_EXPIRY_NOTIFICATIONS,
  buildExpiryAlertSummary,
  isNotificationSupported,
  sendBrowserNotification,
} from './lib/notifications';
import {
  autoAssociatePhotoForProduct,
  enrichInventoryPhotosClient,
  enrichOffersPhotosClient,
  reloadSingleOfferPhotoClient,
  searchClientPhotoCandidates,
  setPhotoCachePersistEnabled,
} from './lib/productPhotoFinder';
import {
  EMPTY_TASTE_MEMORY,
  addDaysIso,
  parsePrepMinutesClient,
  recordLocalTasteSignal,
  respondLocalPreferenceSuggestion,
} from './lib/tasteLearning';
import { isRealMobilePhoneDevice } from './lib/deviceCapabilities';
import { resolveReceiptPurchaseIso } from './lib/receiptReviewHelpers';
import type { BarcodeConfirmPayload } from './components/BarcodeScannerModal';
import type {
  ApplianceIdentifyResult,
  ApplianceProfile,
  AppState,
  BarcodeLookupResult,
  BudgetCategory,
  CalendarDayEntry,
  CatalogEntry,
  CookedComponent,
  CustomDishIngredient,
  DayScheduleType,
  DisplayPreferences,
  ExcludedRule,
  ExpenseEntry,
  ExpiryNotificationPreferences,
  FavoriteDishEntry,
  InventoryCategory,
  InventoryItem,
  MealPlan,
  MealPlanDay,
  MealSlotConfig,
  MobileStartTab,
  OfferExclusionPreferences,
  OfferFetchReport,
  OfferProbeResult,
  OfferSourceStatus,
  OfferStoreReport,
  PackagingKind,
  PhotoCandidate,
  PhotoMode,
  PlannedMealSlot,
  PlannedRecipe,
  QuarterTurn,
  QueueJobNotice,
  RecipeCard,
  ReservedRecipe,
  SavingsEntry,
  ScanUploadResult,
  ScanUploadType,
  ScopeMode,
  ShoppingAction,
  ShoppingItem,
  ShoppingPriority,
  ShoppingScheduleConfig,
  SlotConsumptionStatus,
  StagedScanEntry,
  StapleRule,
  StorePlaceMeta,
  TabKey,
  TasteSignalType,
  ThemeId,
  UserPreferences,
  ViewMode,
  WeeklyOffer,
  WorkScheduleConfig,
} from './lib/types';
import type { MobileParitySection, MobileTab } from './views/MobileView';

const IntroSetupModal = lazyWithRetry(() =>
  import('./components/IntroSetupModal').then((m) => ({ default: m.IntroSetupModal }))
);
const LinkedDevicesModal = lazyWithRetry(() =>
  import('./components/LinkedDevicesModal').then((m) => ({ default: m.LinkedDevicesModal }))
);
const BarcodeScannerModal = lazyWithRetry(() =>
  import('./components/BarcodeScannerModal').then((m) => ({ default: m.BarcodeScannerModal }))
);
const ProductPhotoShoppingModal = lazyWithRetry(() =>
  import('./components/ProductPhotoShoppingModal').then((m) => ({ default: m.ProductPhotoShoppingModal }))
);
const AuthScreen = lazyWithRetry(() =>
  import('./views/AuthScreen').then((m) => ({ default: m.AuthScreen }))
);
const BudgetTab = lazyWithRetry(() =>
  import('./views/BudgetTab').then((m) => ({ default: m.BudgetTab }))
);
const CalendarTab = lazyWithRetry(() =>
  import('./views/CalendarTab').then((m) => ({ default: m.CalendarTab }))
);
import type { CookingFocusRequest } from './views/CookingTab';
const CookingTab = lazyWithRetry(() =>
  import('./views/CookingTab').then((m) => ({ default: m.CookingTab }))
);
const HomeTab = lazyWithRetry(() =>
  import('./views/HomeTab').then((m) => ({ default: m.HomeTab }))
);
const InboxTab = lazyWithRetry(() =>
  import('./views/InboxTab').then((m) => ({ default: m.InboxTab }))
);
const InventoryTab = lazyWithRetry(() =>
  import('./views/InventoryTab').then((m) => ({ default: m.InventoryTab }))
);
const MobileView = lazyWithRetry(() =>
  import('./views/MobileView').then((m) => ({ default: m.MobileView }))
);
const OffersTab = lazyWithRetry(() =>
  import('./views/OffersTab').then((m) => ({ default: m.OffersTab }))
);
const PlannerTab = lazyWithRetry(() =>
  import('./views/PlannerTab').then((m) => ({ default: m.PlannerTab }))
);
const SettingsTab = lazyWithRetry(() =>
  import('./views/SettingsTab').then((m) => ({ default: m.SettingsTab }))
);
const AdminTab = lazyWithRetry(() =>
  import('./views/AdminTab').then((m) => ({ default: m.AdminTab }))
);

const VIEW_SUSPENSE_FALLBACK = (
  <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-center text-xs text-[#A896A3]">
    Ansicht wird geladen …
  </div>
);

const STORAGE_KEY = 'sparkueche_state_v1';
const PENDING_PAIR_STORAGE_KEY = 'sparkueche_pending_pair_v1';
const PENDING_INVITE_STORAGE_KEY = 'sparkueche_pending_invite_v1';
const PENDING_RESET_STORAGE_KEY = 'sparkueche_pending_reset_v1';
const UI_SESSION_STORAGE_KEY = 'sparkueche_ui_session_v1';
const SERVER_SNAPSHOT_STORAGE_KEY = 'sparkueche_server_snapshot_v1';

interface PersistedUiSession {
  tab: TabKey;
  view: ViewMode;
  savedAt: string;
}

interface ServerSnapshotRecord {
  savedAt: string;
  username: string;
  state: AppState;
}

function readUiSession(): PersistedUiSession | null {
  try {
    const raw = window.localStorage.getItem(UI_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedUiSession>;
    const validTab = isValidTabKey(parsed.tab) ? parsed.tab : 'home';
    const validView: ViewMode =
      parsed.view === 'mobile' || parsed.view === 'desktop' ? parsed.view : 'desktop';
    return {
      tab: validTab,
      view: validView,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
    };
  } catch {
    return null;
  }
}

function loadServerSnapshot(): ServerSnapshotRecord | null {
  try {
    const raw = window.localStorage.getItem(SERVER_SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ServerSnapshotRecord>;
    if (!parsed.state || !Array.isArray(parsed.state.inventory) || !parsed.state.preferences) {
      return null;
    }
    return {
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
      username: typeof parsed.username === 'string' && parsed.username ? parsed.username : 'Haushalt',
      state: parsed.state,
    };
  } catch {
    return null;
  }
}

function saveServerSnapshot(
  username: string,
  snapshotState: AppState,
  opts: { lowDeviceStorage?: boolean } = {}
): string {
  const savedAt = new Date().toISOString();
  try {
    const payload: ServerSnapshotRecord = {
      savedAt,
      username: username || 'Haushalt',
      state: compactStateForDeviceCache(snapshotState, {
        serverSlim: opts.lowDeviceStorage !== false,
      }),
    };
    writeLocalStorageWithQuotaRecovery(SERVER_SNAPSHOT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage serialization errors
  }
  return savedAt;
}

function readInitialQuery(): {
  tab: TabKey;
  view: ViewMode;
  explicitTab: boolean;
  explicitView: boolean;
  pairCode: string;
  inviteToken: string;
  inviteEmail: string;
  resetToken: string;
  quickCal: CalendarSyncScope | null;
  setup: '1' | '0' | null;
} {
  const params = new URLSearchParams(window.location.search);
  const explicitTab = params.has('tab');
  const rawTab = params.get('tab');
  // Respect explicit URL ?tab= on refresh/deep-links; start bare cold opens cleanly on 'home' instead of snapping to a stale saved tab.
  const { tab } = resolveTabFromQuery(rawTab, explicitTab, null);
  const rawView = params.get('view');
  const explicitView = rawView === 'mobile' || rawView === 'desktop';
  const savedSession = typeof window !== 'undefined' ? readUiSession() : null;
  let view: ViewMode = savedSession?.view ?? 'desktop';
  if (rawView === 'mobile') {
    view = 'mobile';
  } else if (rawView === 'desktop') {
    view = 'desktop';
  } else if (
    !savedSession &&
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(max-width: 767px) and (pointer: coarse)').matches
  ) {
    view = 'mobile';
  }
  const pairCode = (params.get('pair') || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const inviteToken = (params.get('invite') || '').trim();
  const inviteEmail = (params.get('invite_email') || '').trim().toLowerCase().slice(0, 160);
  const resetToken = (params.get('reset') || '').trim();
  const rawQuickCal = params.get('quickcal');
  const quickCal: CalendarSyncScope | null =
    rawQuickCal === 'all' || rawQuickCal === 'shopping_thaw' || rawQuickCal === 'cooking_only'
      ? rawQuickCal
      : null;
  const rawSetup = params.get('setup');
  const setup: '1' | '0' | null =
    rawSetup === '1' || rawSetup === '0'
      ? rawSetup
      : params.get('autostart') === '1'
        ? '0'
        : null;
  return { tab, view, explicitTab, explicitView, pairCode, inviteToken, inviteEmail, resetToken, quickCal, setup };
}

function validatePreviewStoreUrl(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return '';
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new Error('Bitte eine gültige http(s)-Prospekt-URL eingeben.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Es sind nur öffentliche http- oder https-Adressen erlaubt.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs dürfen keine Zugangsdaten enthalten.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const isPrivateHost =
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('169.254.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80:');
  if (!host || isPrivateHost) {
    throw new Error('Lokale oder private Netzwerkadressen sind nicht erlaubt.');
  }
  return parsed.toString();
}

function repairCachedOffer(offer: WeeklyOffer): WeeklyOffer {
  const repairedCategory = repairOfferCategory(offer);
  const freshIconKey = resolveIngredientIconKey(offer.product);
  const nextIconKey =
    freshIconKey !== offer.iconKey &&
    (freshIconKey !== 'pantry_generic' || offer.iconKey === 'kitchenware' || !offer.iconKey)
      ? freshIconKey
      : offer.iconKey;
  if (repairedCategory === offer.offerCategory && nextIconKey === offer.iconKey) {
    return offer;
  }
  return { ...offer, offerCategory: repairedCategory, iconKey: nextIconKey };
}

function getFavoriteStoreNames(storePlaces?: Record<string, { isFavorite?: boolean }>): string[] {
  if (!storePlaces) return [];
  return Object.entries(storePlaces)
    .filter(([, meta]) => Boolean(meta?.isFavorite))
    .map(([store]) => store);
}

function hydrateState(incoming: Partial<AppState>, base: AppState): AppState {
  const mergedStores =
    Array.isArray(incoming.preferences?.selectedStores) && incoming.preferences.selectedStores.length > 0
      ? incoming.preferences.selectedStores
      : base.preferences.selectedStores;
  const rawPhotoMode = incoming.preferences?.photoMode;
  const photoMode: PhotoMode =
    rawPhotoMode === 'all' || rawPhotoMode === 'icons_only' || rawPhotoMode === 'real_only'
      ? rawPhotoMode
      : base.preferences.photoMode ?? 'all';
  const rawMobileStart = incoming.preferences?.mobileStartTab;
  const mobileStartTab: MobileStartTab =
    rawMobileStart === 'shopping' ||
    rawMobileStart === 'inventory' ||
    rawMobileStart === 'cook' ||
    rawMobileStart === 'camera'
      ? rawMobileStart
      : base.preferences.mobileStartTab ?? 'shopping';
  const rawTheme = incoming.preferences?.theme;
  const theme: ThemeId =
    rawTheme === 'midnight' ||
    rawTheme === 'forest' ||
    rawTheme === 'light' ||
    rawTheme === 'bordeaux'
      ? rawTheme
      : base.preferences.theme ?? 'bordeaux';
  const onboardingCompleted =
    typeof incoming.preferences?.onboardingCompleted === 'boolean'
      ? incoming.preferences.onboardingCompleted
      : incoming.preferences
        ? true
        : Boolean(base.preferences.onboardingCompleted);
  const cleanedInventory = (Array.isArray(incoming.inventory) ? incoming.inventory : base.inventory)
    .filter((it): it is InventoryItem => Boolean(it && typeof it === 'object'))
    .map((it) => repairInventoryItem(it));
  const mergedOffers = (Array.isArray(incoming.offers) ? incoming.offers : base.offers)
    .filter((offer): offer is WeeklyOffer => Boolean(offer && typeof offer === 'object'))
    .map((offer) => repairCachedOffer(offer));
  const rawServings = Number(incoming.preferences?.servings ?? base.preferences.servings);
  const resolvedDefaultServings = Number.isFinite(rawServings) && rawServings >= 1 ? Math.round(rawServings) : 1;
  const normalizedMealPlan =
    normalizeLegacyMealPlan(incoming.mealPlan ?? base.mealPlan, resolvedDefaultServings) ?? base.mealPlan;
  const mergedPreferences: AppState['preferences'] = {
    ...base.preferences,
    ...(incoming.preferences ?? {}),
    selectedStores: mergedStores,
    photoMode,
    mobileStartTab,
    theme,
    onboardingCompleted,
    defaultShoppingStore:
      typeof incoming.preferences?.defaultShoppingStore === 'string'
        ? incoming.preferences.defaultShoppingStore
        : base.preferences.defaultShoppingStore,
    adaptivePromptsEnabled: incoming.preferences?.adaptivePromptsEnabled ?? true,
    cookingRhythm: incoming.preferences?.cookingRhythm ?? base.preferences.cookingRhythm ?? 'batch',
    favoriteDairyMilk: Array.isArray(incoming.preferences?.favoriteDairyMilk)
      ? incoming.preferences.favoriteDairyMilk
      : (base.preferences.favoriteDairyMilk ?? []),
    favoriteCheeses: Array.isArray(incoming.preferences?.favoriteCheeses)
      ? incoming.preferences.favoriteCheeses
      : (base.preferences.favoriteCheeses ?? []),
    occasionRules: Array.isArray(incoming.preferences?.occasionRules)
      ? incoming.preferences.occasionRules
      : (base.preferences.occasionRules ?? DEFAULT_OCCASION_RULES.map((r) => ({ ...r }))),
    dishwashingTolerance:
      incoming.preferences?.dishwashingTolerance ?? base.preferences.dishwashingTolerance ?? 'balanced',
    nutritionFocus:
      incoming.preferences?.nutritionFocus ?? base.preferences.nutritionFocus ?? 'balanced',
    morningHabit:
      incoming.preferences?.morningHabit ?? base.preferences.morningHabit ?? 'quick_sweet',
    strictBudgetEnforcement:
      typeof incoming.preferences?.strictBudgetEnforcement === 'boolean'
        ? incoming.preferences.strictBudgetEnforcement
        : Boolean(base.preferences.strictBudgetEnforcement),
    weeklyRepeatLimit:
      typeof incoming.preferences?.weeklyRepeatLimit === 'number' && incoming.preferences.weeklyRepeatLimit >= 1
        ? incoming.preferences.weeklyRepeatLimit
        : (base.preferences.weeklyRepeatLimit ?? 2),
    containers:
      Array.isArray(incoming.preferences?.containers) && incoming.preferences.containers.length > 0
        ? incoming.preferences.containers
        : DEFAULT_CONTAINERS.map((c) => ({ ...c })),
    storageProfile: {
      ...DEFAULT_STORAGE_PROFILE,
      ...(incoming.preferences?.storageProfile ?? {}),
    },
    stockUpStrategy: {
      ...DEFAULT_STOCK_UP_STRATEGY,
      ...(incoming.preferences?.stockUpStrategy ?? {}),
    },
    llmPowerProfile: {
      ...DEFAULT_LLM_POWER_PROFILE,
      ...(incoming.preferences?.llmPowerProfile ?? {}),
    },
    display: mergeDisplayPreferences(incoming.preferences?.display),
    monthlySavingsGoalEur:
      incoming.preferences?.monthlySavingsGoalEur ?? base.preferences.monthlySavingsGoalEur ?? 65,
    eatingOutBaselineEur:
      incoming.preferences?.eatingOutBaselineEur ?? base.preferences.eatingOutBaselineEur ?? 12.5,
    customInventoryCategories: Array.isArray(incoming.preferences?.customInventoryCategories)
      ? incoming.preferences.customInventoryCategories
      : (base.preferences.customInventoryCategories ?? []),
    customBudgetCategories: Array.isArray(incoming.preferences?.customBudgetCategories)
      ? incoming.preferences.customBudgetCategories
      : (base.preferences.customBudgetCategories ?? []),
    privacy: {
      ...DEFAULT_PRIVACY_PREFERENCES,
      ...(base.preferences.privacy ?? {}),
      ...(incoming.preferences?.privacy ?? {}),
    },
    expiryNotifications: {
      ...DEFAULT_EXPIRY_NOTIFICATIONS,
      ...(base.preferences.expiryNotifications ?? {}),
      ...(incoming.preferences?.expiryNotifications ?? {}),
    },
    offerExclusions: {
      excludedGroups: Array.isArray(incoming.preferences?.offerExclusions?.excludedGroups)
        ? incoming.preferences.offerExclusions.excludedGroups
        : (base.preferences.offerExclusions?.excludedGroups ?? DEFAULT_OFFER_EXCLUSIONS.excludedGroups),
      excludedKeywords: Array.isArray(incoming.preferences?.offerExclusions?.excludedKeywords)
        ? incoming.preferences.offerExclusions.excludedKeywords
        : (base.preferences.offerExclusions?.excludedKeywords ?? DEFAULT_OFFER_EXCLUSIONS.excludedKeywords),
    },
    mealSlots:
      Array.isArray(incoming.preferences?.mealSlots) && incoming.preferences.mealSlots.length > 0
        ? incoming.preferences.mealSlots
        : (base.preferences.mealSlots ?? DEFAULT_MEAL_SLOTS.map((s) => ({ ...s }))),
    workSchedule: (() => {
      const incomingWs = incoming.preferences?.workSchedule;
      const baseWs = base.preferences.workSchedule;
      const rawDisabled = incomingWs?.weekdayDisabledSlots ?? baseWs?.weekdayDisabledSlots;
      const clonedDisabled = rawDisabled
        ? Object.fromEntries(
            Object.entries(rawDisabled)
              .filter(([, ids]) => Array.isArray(ids))
              .map(([k, ids]) => [k, [...ids]])
          )
        : undefined;
      const rawDateTypes = incomingWs?.dateScheduleTypes ?? baseWs?.dateScheduleTypes;
      const clonedDateTypesEntries = rawDateTypes
        ? Object.entries(rawDateTypes)
            .map(([d, v]) => [d, normalizeDayScheduleType(v as string)] as const)
            .filter((entry): entry is readonly [string, DayScheduleType] => Boolean(entry[1]))
        : [];
      const clonedDateTypes =
        clonedDateTypesEntries.length > 0 ? Object.fromEntries(clonedDateTypesEntries) : undefined;
      const rawDateDisabled = incomingWs?.dateDisabledSlots ?? baseWs?.dateDisabledSlots;
      const clonedDateDisabled = rawDateDisabled
        ? Object.fromEntries(
            Object.entries(rawDateDisabled)
              .filter(([, ids]) => Array.isArray(ids))
              .map(([k, ids]) => [k, [...ids]])
          )
        : undefined;
      const rawDateAway = incomingWs?.dateAwayModes ?? baseWs?.dateAwayModes;
      const clonedDateAway =
        rawDateAway && Object.keys(rawDateAway).length > 0 ? { ...rawDateAway } : undefined;
      const rawDateServings = incomingWs?.dateServings ?? baseWs?.dateServings;
      const clonedDateServings =
        rawDateServings && Object.keys(rawDateServings).length > 0 ? { ...rawDateServings } : undefined;
      const cloneNestedMap = <T,>(raw?: Record<string, Record<string, T>>) => {
        if (!raw) return undefined;
        const entries = Object.entries(raw)
          .filter(([, inner]) => inner && typeof inner === 'object' && Object.keys(inner).length > 0)
          .map(([d, inner]) => [d, { ...inner }] as const);
        return entries.length > 0 ? Object.fromEntries(entries) : undefined;
      };
      const clonedDateSlotServings = cloneNestedMap(incomingWs?.dateSlotServings ?? baseWs?.dateSlotServings);
      const clonedDateSlotAway = cloneNestedMap(incomingWs?.dateSlotAwayModes ?? baseWs?.dateSlotAwayModes);
      const clonedDateSlotPace = cloneNestedMap(incomingWs?.dateSlotPaceModes ?? baseWs?.dateSlotPaceModes);
      const normalizedWeekdayTypes: Record<string, DayScheduleType> = {
        ...DEFAULT_WORK_SCHEDULE.weekdayTypes,
      };
      for (const [k, v] of Object.entries({ ...(baseWs?.weekdayTypes ?? {}), ...(incomingWs?.weekdayTypes ?? {}) })) {
        const norm = normalizeDayScheduleType(v as string);
        if (norm) normalizedWeekdayTypes[k] = norm;
      }
      return {
        preset: incomingWs?.preset ?? baseWs?.preset ?? DEFAULT_WORK_SCHEDULE.preset,
        weekdayTypes: normalizedWeekdayTypes,
        ...(clonedDisabled && Object.keys(clonedDisabled).length > 0
          ? { weekdayDisabledSlots: clonedDisabled }
          : {}),
        ...(clonedDateTypes ? { dateScheduleTypes: clonedDateTypes } : {}),
        ...(clonedDateDisabled && Object.keys(clonedDateDisabled).length > 0
          ? { dateDisabledSlots: clonedDateDisabled }
          : {}),
        ...(clonedDateAway ? { dateAwayModes: clonedDateAway } : {}),
        ...(clonedDateServings ? { dateServings: clonedDateServings } : {}),
        ...(clonedDateSlotServings ? { dateSlotServings: clonedDateSlotServings } : {}),
        ...(clonedDateSlotAway ? { dateSlotAwayModes: clonedDateSlotAway } : {}),
        ...(clonedDateSlotPace ? { dateSlotPaceModes: clonedDateSlotPace } : {}),
      };
    })(),
    ...(incoming.preferences?.shoppingSchedule || base.preferences.shoppingSchedule
      ? {
          shoppingSchedule: {
            mode:
              incoming.preferences?.shoppingSchedule?.mode ??
              base.preferences.shoppingSchedule?.mode ??
              'auto_fresh',
            ...(Array.isArray(
              incoming.preferences?.shoppingSchedule?.preferredWeekdays ??
                base.preferences.shoppingSchedule?.preferredWeekdays
            )
              ? {
                  preferredWeekdays: [
                    ...(incoming.preferences?.shoppingSchedule?.preferredWeekdays ??
                      base.preferences.shoppingSchedule?.preferredWeekdays ??
                      []),
                  ],
                }
              : {}),
            ...(Array.isArray(
              incoming.preferences?.shoppingSchedule?.customTripDates ??
                base.preferences.shoppingSchedule?.customTripDates
            )
              ? {
                  customTripDates: [
                    ...(incoming.preferences?.shoppingSchedule?.customTripDates ??
                      base.preferences.shoppingSchedule?.customTripDates ??
                      []),
                  ],
                }
              : {}),
          },
        }
      : {}),
    storePlaces: {
      ...buildDefaultStorePlaces(mergedStores),
      ...(base.preferences.storePlaces ?? {}),
      ...(incoming.preferences?.storePlaces ?? {}),
    },
    offersStaleAfterDays:
      typeof incoming.preferences?.offersStaleAfterDays === 'number' && incoming.preferences.offersStaleAfterDays >= 1
        ? incoming.preferences.offersStaleAfterDays
        : (base.preferences.offersStaleAfterDays ?? 7),
    defaultPlanDays:
      typeof incoming.preferences?.defaultPlanDays === 'number' && incoming.preferences.defaultPlanDays >= 1
        ? incoming.preferences.defaultPlanDays
        : (base.preferences.defaultPlanDays ?? 7),
    favoriteDishes: Array.isArray(incoming.preferences?.favoriteDishes)
      ? incoming.preferences!.favoriteDishes
      : (base.preferences.favoriteDishes ?? []),
    unitSystem:
      incoming.preferences?.unitSystem === 'imperial' || incoming.preferences?.unitSystem === 'metric'
        ? incoming.preferences.unitSystem
        : (base.preferences.unitSystem ?? 'metric'),
    storeAisleOrders:
      incoming.preferences?.storeAisleOrders && typeof incoming.preferences.storeAisleOrders === 'object'
        ? { ...(base.preferences.storeAisleOrders ?? {}), ...incoming.preferences.storeAisleOrders }
        : (base.preferences.storeAisleOrders ?? {}),
  };
  const favoriteStoreNames = getFavoriteStoreNames(mergedPreferences.storePlaces);
  const dedupedOffers = deduplicateOffersCheapestAcrossStores(mergedOffers, favoriteStoreNames);
  const liveRefreshedMealPlan = refreshMealPlanWithLiveData(normalizedMealPlan, {
    inventory: cleanedInventory,
    offers: dedupedOffers,
    preferences: mergedPreferences,
    todayIso: getLocalTodayIso(),
  });
  return {
    ...base,
    ...incoming,
    inbox: Array.isArray(incoming.inbox) ? incoming.inbox : base.inbox,
    shoppingList: Array.isArray(incoming.shoppingList) ? incoming.shoppingList : base.shoppingList,
    expenses: Array.isArray(incoming.expenses) ? incoming.expenses : base.expenses,
    receipts: Array.isArray(incoming.receipts) ? incoming.receipts : base.receipts,
    excludedRules: Array.isArray(incoming.excludedRules) ? incoming.excludedRules : base.excludedRules,
    cookedRecipes: Array.isArray(incoming.cookedRecipes) ? incoming.cookedRecipes : base.cookedRecipes,
    plannedRecipes: Array.isArray(incoming.plannedRecipes) ? incoming.plannedRecipes : base.plannedRecipes,
    reservedRecipes: Array.isArray(incoming.reservedRecipes) ? incoming.reservedRecipes : (base.reservedRecipes ?? []),
    checkedCookSteps:
      incoming.checkedCookSteps && typeof incoming.checkedCookSteps === 'object'
        ? incoming.checkedCookSteps
        : base.checkedCookSteps,
    offers: dedupedOffers,
    mealPlan: liveRefreshedMealPlan,
    inventory: cleanedInventory,
    calendarDays: Array.isArray(incoming.calendarDays) ? incoming.calendarDays : base.calendarDays,
    cookedComponents: Array.isArray(incoming.cookedComponents) ? incoming.cookedComponents : base.cookedComponents,
    appliances: Array.isArray(incoming.appliances) ? incoming.appliances : base.appliances,
    customStores: Array.isArray(incoming.customStores) ? incoming.customStores : base.customStores ?? [],
    lastOfferFetchReport:
      incoming.lastOfferFetchReport !== undefined
        ? incoming.lastOfferFetchReport
        : base.lastOfferFetchReport ?? null,
    preferenceSuggestions: Array.isArray(incoming.preferenceSuggestions)
      ? incoming.preferenceSuggestions
      : base.preferenceSuggestions ?? [],
    tasteMemory: {
      counts: { ...(incoming.tasteMemory?.counts ?? EMPTY_TASTE_MEMORY.counts) },
      recentPrepMinutes: Array.isArray(incoming.tasteMemory?.recentPrepMinutes)
        ? incoming.tasteMemory.recentPrepMinutes
        : [],
      snoozedUntil: { ...(incoming.tasteMemory?.snoozedUntil ?? EMPTY_TASTE_MEMORY.snoozedUntil) },
      dismissedKeys: Array.isArray(incoming.tasteMemory?.dismissedKeys)
        ? incoming.tasteMemory.dismissedKeys
        : [],
    },
    equipment: {
      ...DEFAULT_EQUIPMENT,
      ...(incoming.equipment ?? {}),
    },
    preferences: mergedPreferences,
    budgetLimits: {
      ...base.budgetLimits,
      ...(incoming.budgetLimits ?? {}),
    },
    savingsLog: Array.isArray(incoming.savingsLog) ? incoming.savingsLog : (base.savingsLog ?? []),
    stapleRules: Array.isArray(incoming.stapleRules) ? incoming.stapleRules : (base.stapleRules ?? []),
    mealPlanChat: Array.isArray(incoming.mealPlanChat)
      ? incoming.mealPlanChat
      : (base.mealPlanChat ?? []),
    customRecipes: Array.isArray(incoming.customRecipes) ? incoming.customRecipes : (base.customRecipes ?? []),
    historyResetVersion:
      typeof incoming.historyResetVersion === 'number'
        ? incoming.historyResetVersion
        : base.historyResetVersion,
  };
}

function loadState(): AppState {
  const base = createInitialState();
  const today = getLocalTodayIso();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppState>;
      if (Array.isArray(parsed.inventory) && parsed.preferences && parsed.budgetLimits) {
        const hydrated = hydrateState(parsed, base);
        if ((hydrated.historyResetVersion ?? 0) < 1) {
          return wipeHistoryKeepInventoryState(hydrated, { todayIso: today });
        }
        return hydrated;
      }
    }
  } catch {
    // Fallback to clean deterministic seed data
  }
  if (isBudgetTestModeActive()) {
    return hydrateState(buildBudgetTestState(today), base);
  }
  return wipeHistoryKeepInventoryState(hydrateState(base, base), { todayIso: today });
}

function applyThemeToDom(themeId: ThemeId) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = themeId;
  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) {
    const hex =
      themeId === 'light'
        ? '#f8f4f7'
        : themeId === 'midnight'
          ? '#0c1322'
          : themeId === 'forest'
            ? '#0b1410'
            : '#6d214f';
    themeColorMeta.setAttribute('content', hex);
  }
}

export default function App() {
  const serverMode = useMemo(() => isServerMode(), []);
  const todayIso = getLocalTodayIso();
  const activeMonth = todayIso.slice(0, 7);

  const initialQuery = useMemo(() => readInitialQuery(), []);
  const persistedPairCode = useMemo(() => {
    if (initialQuery.pairCode) {
      try {
        window.sessionStorage.setItem(PENDING_PAIR_STORAGE_KEY, initialQuery.pairCode);
      } catch {
        // Ignore sessionStorage restriction
      }
      return initialQuery.pairCode;
    }
    try {
      return (window.sessionStorage.getItem(PENDING_PAIR_STORAGE_KEY) || '').trim();
    } catch {
      return '';
    }
  }, [initialQuery.pairCode]);
  const persistedInviteToken = useMemo(() => {
    if (initialQuery.inviteToken) {
      try {
        window.sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, initialQuery.inviteToken);
      } catch {
        // Ignore sessionStorage restriction
      }
      return initialQuery.inviteToken;
    }
    try {
      return (window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY) || '').trim();
    } catch {
      return '';
    }
  }, [initialQuery.inviteToken]);
  const persistedResetToken = useMemo(() => {
    if (initialQuery.resetToken) {
      try {
        window.sessionStorage.setItem(PENDING_RESET_STORAGE_KEY, initialQuery.resetToken);
      } catch {
        // Ignore sessionStorage restriction
      }
      return initialQuery.resetToken;
    }
    try {
      return (window.sessionStorage.getItem(PENDING_RESET_STORAGE_KEY) || '').trim();
    } catch {
      return '';
    }
  }, [initialQuery.resetToken]);
  const isRealPhoneDevice = useMemo(() => isRealMobilePhoneDevice(), []);
  const [activeTab, setActiveTab] = useState<TabKey>(initialQuery.tab);
  const [viewMode, setViewModeState] = useState<ViewMode>(
    isRealPhoneDevice ? initialQuery.view : 'desktop'
  );
  const setViewMode = useCallback(
    (next: ViewMode) => {
      if (next === 'mobile' && !isRealPhoneDevice) {
        setViewModeState('desktop');
        setDevicesModalOpen(true);
        return;
      }
      setViewModeState(next);
    },
    [isRealPhoneDevice]
  );
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;
  const initialServerSnapshot = useMemo(
    () => (serverMode ? loadServerSnapshot() : null),
    [serverMode]
  );
  const [state, setState] = useState<AppState>(() => {
    const storedReserved = loadStoredReservedRecipes();
    if (!serverMode) {
      const loaded = loadState();
      return (loaded.reservedRecipes?.length ?? 0) > 0
        ? loaded
        : { ...loaded, reservedRecipes: storedReserved };
    }
    if (initialServerSnapshot?.state) {
      const hydrated = hydrateState(initialServerSnapshot.state, createInitialState());
      return (hydrated.reservedRecipes?.length ?? 0) > 0
        ? hydrated
        : { ...hydrated, reservedRecipes: storedReserved };
    }
    return { ...createInitialState(), reservedRecipes: storedReserved };
  });
  const stateRef = useRef(state);
  stateRef.current = state;

  const previewThemeRef = useRef<ThemeId | null>(null);
  const [setupModalNonce, setSetupModalNonce] = useState(0);
  const [photoReloadNonce, setPhotoReloadNonce] = useState(0);
  const [setupModalOpen, setSetupModalOpen] = useState<boolean>(() => {
    if (initialQuery.setup === '1') return true;
    if (initialQuery.setup === '0') return false;
    if (!serverMode) {
      return !state.preferences.onboardingCompleted;
    }
    return false;
  });

  useEffect(() => {
    applyThemeToDom(previewThemeRef.current ?? state.preferences.theme ?? 'bordeaux');
  }, [state.preferences.theme]);

  const [pendingShopping, setPendingShopping] = useState<Record<string, ShoppingAction>>({});
  const [queueJobs, setQueueJobs] = useState<QueueJobNotice[]>([]);
  const [queueMax, setQueueMax] = useState(8);
  const [ramLaneStatus, setRamLaneStatus] = useState<QueueResponse['ramLane'] | null>(null);
  const [mobileJumpTarget, setMobileJumpTarget] = useState<{
    tab: MobileTab;
    section: MobileParitySection | null;
    nonce: number;
  } | null>(null);
  const [quickActionOpen, setQuickActionOpen] = useState(false);
  const [desktopBarcodeOpen, setDesktopBarcodeOpen] = useState(false);
  const [desktopProductPhotoOpen, setDesktopProductPhotoOpen] = useState(false);

  // Server auth & sync status
  const [authChecking, setAuthChecking] = useState(serverMode);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [offlineFallbackMode, setOfflineFallbackMode] = useState(false);

  // Email-invite session held strictly in memory (never localStorage/sessionStorage)
  const [inviteAuthToken, setInviteAuthToken] = useState<string | null>(null);
  const [inviteUser, setInviteUser] = useState<InviteAuthUser | null>(null);
  const [inviteLoginModalOpen, setInviteLoginModalOpen] = useState<boolean>(
    () => !serverMode && Boolean(initialQuery.inviteEmail)
  );
  const [forcePwBusy, setForcePwBusy] = useState(false);
  const [forcePwError, setForcePwError] = useState('');
  const [settingsSubTab, setSettingsSubTab] = useState<'display' | 'system' | undefined>(undefined);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const headerMenuRef = useRef<HTMLDivElement | null>(null);
  const [cookingFocusRequest, setCookingFocusRequest] = useState<CookingFocusRequest | null>(null);
  const [selectedDateIso, setSelectedDateIso] = useState<string>(todayIso);
  const [adminAccessOverride, setAdminAccessOverride] = useState(false);
  const [budgetTestMode, setBudgetTestMode] = useState<boolean>(
    () => !serverMode && isBudgetTestModeActive()
  );

  const handleEnterBudgetTestMode = useCallback(() => {
    if (serverMode) return;
    backupRealStateBeforeTestMode(stateRef.current);
    setBudgetTestModeActive(true);
    setBudgetTestMode(true);
    const next = hydrateState(buildBudgetTestState(todayIso), createInitialState());
    writeLocalStorageWithQuotaRecovery(STORAGE_KEY, JSON.stringify(next));
    setState(next);
    setPendingShopping({});
    setSetupModalOpen(false);
    setActiveTab('home');
  }, [serverMode, todayIso]);

  const handleResetBudgetTestMode = useCallback(() => {
    if (serverMode) return;
    const next = hydrateState(buildBudgetTestState(todayIso), createInitialState());
    writeLocalStorageWithQuotaRecovery(STORAGE_KEY, JSON.stringify(next));
    setState(next);
    setPendingShopping({});
    setSetupModalOpen(false);
  }, [serverMode, todayIso]);

  const handleExitBudgetTestMode = useCallback(() => {
    if (serverMode) return;
    const base = createInitialState();
    const backup = loadRealStateBackup();
    const restored = backup
      ? hydrateState(backup, base)
      : wipeHistoryKeepInventoryState(hydrateState(base, base), { todayIso });
    setBudgetTestModeActive(false);
    setBudgetTestMode(false);
    clearRealStateBackup();
    writeLocalStorageWithQuotaRecovery(STORAGE_KEY, JSON.stringify(restored));
    setState(restored);
    setPendingShopping({});
    setActiveTab('home');
  }, [serverMode, todayIso]);
  const isAnyAdmin = Boolean(
    (serverMode && currentUser?.role === 'admin' && !currentUser.mustChangePassword) ||
      (!serverMode && inviteUser?.role === 'admin' && !inviteUser.mustChangePassword)
  );

  const handleInviteAuthChange = useCallback((token: string | null, user: InviteAuthUser | null) => {
    setInviteAuthToken(token);
    setInviteUser(user);
    setForcePwError('');
  }, []);

  const handleForceChangePasswordSubmit = useCallback(
    async (
      currentPassword: string,
      newPassword: string,
      profile?: { newUsername?: string; displayName?: string }
    ) => {
      if (!inviteAuthToken) return;
      setForcePwBusy(true);
      setForcePwError('');
      try {
        const res = await inviteClient.changePassword(inviteAuthToken, {
          currentPassword,
          newPassword,
        });
        setInviteAuthToken(res.token);
        setInviteUser(res.user);
        try {
          const params = new URLSearchParams(window.location.search);
          if (params.has('invite_email')) {
            params.delete('invite_email');
            const qs = params.toString();
            window.history.replaceState(null, '', qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
          }
        } catch {
          // Ignore URL cleanup errors
        }
        // Directly launch the short German introduction & first-time setup after password change
        setSetupModalNonce((n) => n + 1);
        setSetupModalOpen(true);
      } catch (err) {
        setForcePwError(err instanceof Error ? err.message : 'Passwortänderung fehlgeschlagen.');
      } finally {
        setForcePwBusy(false);
      }
    },
    [inviteAuthToken]
  );

  const handleForceLogout = useCallback(() => {
    void inviteClient.logout(inviteAuthToken).catch(() => {});
    setInviteAuthToken(null);
    setInviteUser(null);
    setForcePwError('');
  }, [inviteAuthToken]);
  const [lastSnapshotAt, setLastSnapshotAt] = useState<string>(
    () => initialServerSnapshot?.savedAt ?? ''
  );
  const [syncing, setSyncing] = useState(false);
  const [serverBusy, setServerBusy] = useState(0);
  const [apiError, setApiError] = useState('');
  const syncingRef = useRef(syncing);
  syncingRef.current = syncing;
  const serverBusyRef = useRef(serverBusy);
  serverBusyRef.current = serverBusy;
  const mutationEpochRef = useRef(0);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const lastFocusRefreshAtRef = useRef(0);
  const lastRemoteStateJsonRef = useRef('');
  const sseConnectedRef = useRef(false);
  const [pwaUpdateReady, setPwaUpdateReady] = useState(false);

  useEffect(() => subscribePwaUpdate(setPwaUpdateReady), []);

  // Spotify-style Linked Devices & Cross-Device Sync (Firebase)
  const [localDevice, setLocalDevice] = useState<LocalDeviceMeta>(() => getOrCreateLocalDevice());
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [firebaseAuthBusy, setFirebaseAuthBusy] = useState(false);
  const [syncGroupId, setSyncGroupId] = useState('');
  const [syncGroupName, setSyncGroupName] = useState('Mein Haushalt');
  const [syncGroupOwnerUid, setSyncGroupOwnerUid] = useState('');
  const [syncMemberCount, setSyncMemberCount] = useState(1);
  const [linkedDevices, setLinkedDevices] = useState<LinkedDeviceRecord[]>([]);
  const [devicesModalOpen, setDevicesModalOpen] = useState(Boolean(persistedPairCode));
  const [pairingCode, setPairingCode] = useState<PairingCodeResult | null>(null);
  const [syncStatusError, setSyncStatusError] = useState('');
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [lastSyncedFrom, setLastSyncedFrom] = useState('');
  const [handoffNotice, setHandoffNotice] = useState('');
  const [inventoryHistory, setInventoryHistory] = useState<InventoryHistoryState>(() => {
    if (typeof window === 'undefined') return EMPTY_INVENTORY_HISTORY;
    try {
      return parseInventoryHistoryFromStorage(
        window.localStorage.getItem(INVENTORY_HISTORY_STORAGE_KEY)
      );
    } catch {
      return EMPTY_INVENTORY_HISTORY;
    }
  });
  const inventoryHistoryRef = useRef<InventoryHistoryState>(inventoryHistory);
  inventoryHistoryRef.current = inventoryHistory;
  const [inventoryToast, setInventoryToast] = useState<{
    id: number;
    message: string;
    tone: 'change' | 'undo' | 'redo';
  } | null>(null);
  const inventoryToastPausedRef = useRef(false);
  const inventoryToastTimerRef = useRef<number | null>(null);
  const [mealPlanHistory, setMealPlanHistory] = useState<MealPlanHistoryState>(() => {
    if (typeof window === 'undefined') return EMPTY_MEAL_PLAN_HISTORY;
    try {
      return parseMealPlanHistoryFromStorage(
        window.localStorage.getItem(MEAL_PLAN_HISTORY_STORAGE_KEY)
      );
    } catch {
      return EMPTY_MEAL_PLAN_HISTORY;
    }
  });
  const mealPlanHistoryRef = useRef<MealPlanHistoryState>(mealPlanHistory);
  mealPlanHistoryRef.current = mealPlanHistory;
  const [mealPlanToast, setMealPlanToast] = useState<{
    id: number;
    message: string;
    tone: 'change' | 'undo' | 'redo';
  } | null>(null);
  const mealPlanToastPausedRef = useRef(false);
  const mealPlanToastTimerRef = useRef<number | null>(null);
  const mealPlanHistoryBootstrappedRef = useRef(false);
  const lastTrackedMealPlanRef = useRef<MealPlan>(state.mealPlan);
  const skipMealPlanHistoryRef = useRef(false);
  type CookingPrefSnapshot = {
    label: string;
    preferredFoods: string[];
    dislikes: string;
    reservedRecipes: ReservedRecipe[];
  };
  const [cookingPrefHistory, setCookingPrefHistory] = useState<{
    past: CookingPrefSnapshot[];
    future: CookingPrefSnapshot[];
  }>({ past: [], future: [] });
  const cookingPrefHistoryRef = useRef(cookingPrefHistory);
  cookingPrefHistoryRef.current = cookingPrefHistory;
  const [lastCookUndo, setLastCookUndo] = useState<{
    recipeTitle: string;
    inventory: InventoryItem[];
    mealPlan: MealPlan;
    plannedRecipes: PlannedRecipe[];
    activeCookRecipeId: string | null;
    cookedComponents: CookedComponent[];
    savingsLog: SavingsEntry[];
    cookedRecipes: AppState['cookedRecipes'];
    checkedCookSteps: Record<string, boolean>;
  } | null>(null);
  useEffect(() => {
    if (!lastCookUndo) return;
    const t = window.setTimeout(() => setLastCookUndo(null), 15000);
    return () => window.clearTimeout(t);
  }, [lastCookUndo]);
  const pendingPairCodeRef = useRef(persistedPairCode);
  const syncVersionRef = useRef(1);
  const applyingRemoteRef = useRef(false);
  const lastPushedJsonRef = useRef('');
  const lastHandledCommandNonceRef = useRef(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      writeLocalStorageWithQuotaRecovery(
        INVENTORY_HISTORY_STORAGE_KEY,
        serializeInventoryHistoryForStorage(inventoryHistory),
        { storage: window.localStorage }
      );
    } catch {
      // Ignore quota or storage restriction failures; in-memory undo/redo still works.
    }
  }, [inventoryHistory]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      writeLocalStorageWithQuotaRecovery(
        MEAL_PLAN_HISTORY_STORAGE_KEY,
        serializeMealPlanHistoryForStorage(mealPlanHistory),
        { storage: window.localStorage }
      );
    } catch {
      // Ignore quota or storage restriction failures; in-memory undo/redo still works.
    }
  }, [mealPlanHistory]);

  const [mobileActiveTab, setMobileActiveTab] = useState<string>('home');
  const isViewingPantry =
    viewMode === 'mobile' ? mobileActiveTab === 'vorrat' : activeTab === 'vorrat';
  const isViewingPlanner =
    viewMode === 'mobile' ? mobileActiveTab === 'shopping' : activeTab === 'wochenplan';

  const showInventoryToast = useCallback(
    (message: string, tone: 'change' | 'undo' | 'redo' = 'change') => {
      if (isViewingPantry) return;
      inventoryToastPausedRef.current = false;
      if (inventoryToastTimerRef.current !== null) {
        window.clearTimeout(inventoryToastTimerRef.current);
        inventoryToastTimerRef.current = null;
      }
      setMealPlanToast(null);
      setInventoryToast({ id: Date.now(), message, tone });
    },
    [isViewingPantry]
  );

  const showMealPlanToast = useCallback(
    (message: string, tone: 'change' | 'undo' | 'redo' = 'change') => {
      if (isViewingPlanner) return;
      mealPlanToastPausedRef.current = false;
      if (mealPlanToastTimerRef.current !== null) {
        window.clearTimeout(mealPlanToastTimerRef.current);
        mealPlanToastTimerRef.current = null;
      }
      setInventoryToast(null);
      setMealPlanToast({ id: Date.now(), message, tone });
    },
    [isViewingPlanner]
  );

  useEffect(() => {
    if (isViewingPantry && inventoryToast) {
      setInventoryToast(null);
    }
  }, [isViewingPantry, inventoryToast]);

  useEffect(() => {
    if (isViewingPlanner && mealPlanToast) {
      setMealPlanToast(null);
    }
  }, [isViewingPlanner, mealPlanToast]);

  // Automatically record structural meal-plan edits into Undo/Redo history while
  // ignoring live pantry/offer metadata refreshes and remote sync loads.
  useEffect(() => {
    if (!mealPlanHistoryBootstrappedRef.current) {
      mealPlanHistoryBootstrappedRef.current = true;
      lastTrackedMealPlanRef.current = state.mealPlan;
      return;
    }
    const prevPlan = lastTrackedMealPlanRef.current;
    const nextPlan = state.mealPlan;
    if (prevPlan === nextPlan) return;
    lastTrackedMealPlanRef.current = nextPlan;
    if (applyingRemoteRef.current) return;
    if (skipMealPlanHistoryRef.current) {
      skipMealPlanHistoryRef.current = false;
      return;
    }
    const { history: nextHistory, entry } = pushMealPlanHistory(
      mealPlanHistoryRef.current,
      prevPlan,
      nextPlan
    );
    if (entry) {
      mealPlanHistoryRef.current = nextHistory;
      setMealPlanHistory(nextHistory);
      showMealPlanToast(entry.label, 'change');
    }
  }, [state.mealPlan, showMealPlanToast]);

  const [actionToast, setActionToast] = useState<ActionToastPayload | null>(null);
  const actionToastPausedRef = useRef(false);
  const actionToastTimerRef = useRef<number | null>(null);
  const replanNoticeBootstrappedRef = useRef(false);
  const lastToastedReplanNoticeRef = useRef<string | null>(null);
  const plannerSubTabRef = useRef<'week' | 'preview' | 'shopping'>('week');
  const [plannerNavSignal, setPlannerNavSignal] = useState<{
    subTab: 'week' | 'preview' | 'shopping';
    resetFilters?: boolean;
    nonce: number;
  } | null>(null);
  const shoppingAddBatchRef = useRef<{
    scheduled: boolean;
    workingList: ShoppingItem[] | null;
    addedItems: Array<{ name: string; store?: string }>;
    duplicates: string[];
    skippedNonBuyable: string[];
    skippedPantry: string[];
    hasExplicitAction?: boolean;
  }>({
    scheduled: false,
    workingList: null,
    addedItems: [],
    duplicates: [],
    skippedNonBuyable: [],
    skippedPantry: [],
  });

  const showActionToast = useCallback(
    (
      message: string,
      opts?: { tone?: ActionToastTone; action?: ActionToastAction }
    ) => {
      const cleanMsg = message.trim();
      if (!cleanMsg) return;
      actionToastPausedRef.current = false;
      if (actionToastTimerRef.current !== null) {
        window.clearTimeout(actionToastTimerRef.current);
        actionToastTimerRef.current = null;
      }
      // Keep one single authoritative floating toast visible at a time.
      setInventoryToast(null);
      setMealPlanToast(null);
      setActionToast({
        id: Date.now() + Math.floor(Math.random() * 1000),
        message: cleanMsg,
        tone: opts?.tone ?? 'success',
        action: opts?.action,
      });
    },
    []
  );

  useEffect(() => {
    if (!actionToast) {
      actionToastPausedRef.current = false;
      return;
    }
    if (actionToastPausedRef.current) return;
    if (actionToastTimerRef.current !== null) {
      window.clearTimeout(actionToastTimerRef.current);
    }
    actionToastTimerRef.current = window.setTimeout(() => {
      actionToastPausedRef.current = false;
      setActionToast(null);
      actionToastTimerRef.current = null;
    }, actionToast.action ? 5200 : 4000);
    return () => {
      if (actionToastTimerRef.current !== null) {
        window.clearTimeout(actionToastTimerRef.current);
        actionToastTimerRef.current = null;
      }
    };
  }, [actionToast]);

  // Only pop floating toasts inside Wochenplan when truly necessary (warnings/errors
  // or cross-tab shopping-list jumps); routine confirmations live in the fixed top Undo/Redo bar.
  useEffect(() => {
    if (!replanNoticeBootstrappedRef.current) {
      replanNoticeBootstrappedRef.current = true;
      lastToastedReplanNoticeRef.current = state.replanNotice ?? null;
      return;
    }
    const nextNotice = state.replanNotice?.trim() || null;
    if (!nextNotice) {
      lastToastedReplanNoticeRef.current = null;
      return;
    }
    if (nextNotice === lastToastedReplanNoticeRef.current) return;
    lastToastedReplanNoticeRef.current = nextNotice;
    const tone = inferNoticeTone(nextNotice);
    const suggestsShoppingJump =
      /(?:auf die einkaufsliste übernommen|liste abgeglichen:\s*\+)/i.test(nextNotice) &&
      (viewMode === 'mobile'
        ? mobileActiveTab !== 'shopping'
        : activeTab !== 'wochenplan' || plannerSubTabRef.current !== 'shopping');
    const shouldShowToast =
      !isViewingPlanner || suggestsShoppingJump || tone === 'warning' || tone === 'error';
    if (shouldShowToast) {
      showActionToast(nextNotice, {
        tone,
        ...(suggestsShoppingJump
          ? { action: { label: 'Zur Liste', kind: 'open_shopping_list' as const } }
          : {}),
      });
    }
    // Clear stored notice so it never re-fires on unrelated state merges.
    setState((cur) => (cur.replanNotice === state.replanNotice ? { ...cur, replanNotice: null } : cur));
  }, [state.replanNotice, showActionToast, viewMode, mobileActiveTab, activeTab, isViewingPlanner]);

  const handleActionToastButton = useCallback(
    (action: ActionToastAction) => {
      setActionToast(null);
      if (action.kind === 'open_shopping_list') {
        if (viewMode === 'mobile') {
          setMobileActiveTab('shopping');
          setMobileJumpTarget({ tab: 'shopping', section: null, nonce: Date.now() });
        } else {
          setActiveTab('wochenplan');
          setPlannerNavSignal({ subTab: 'shopping', nonce: Date.now() });
        }
      } else if (action.kind === 'reset_shopping_filters') {
        if (viewMode === 'mobile') {
          setMobileActiveTab('shopping');
          setMobileJumpTarget({ tab: 'shopping', section: null, nonce: Date.now() });
        } else {
          setActiveTab('wochenplan');
          setPlannerNavSignal({ subTab: 'shopping', resetFilters: true, nonce: Date.now() });
        }
      }
    },
    [viewMode]
  );

  useEffect(() => {
    if (!inventoryToast) {
      inventoryToastPausedRef.current = false;
      return;
    }
    if (inventoryToastPausedRef.current) return;
    if (inventoryToastTimerRef.current !== null) {
      window.clearTimeout(inventoryToastTimerRef.current);
    }
    inventoryToastTimerRef.current = window.setTimeout(() => {
      inventoryToastPausedRef.current = false;
      setInventoryToast(null);
      inventoryToastTimerRef.current = null;
    }, 3500);
    return () => {
      if (inventoryToastTimerRef.current !== null) {
        window.clearTimeout(inventoryToastTimerRef.current);
        inventoryToastTimerRef.current = null;
      }
    };
  }, [inventoryToast]);

  useEffect(() => {
    if (!mealPlanToast) {
      mealPlanToastPausedRef.current = false;
      return;
    }
    if (mealPlanToastPausedRef.current) return;
    if (mealPlanToastTimerRef.current !== null) {
      window.clearTimeout(mealPlanToastTimerRef.current);
    }
    mealPlanToastTimerRef.current = window.setTimeout(() => {
      mealPlanToastPausedRef.current = false;
      setMealPlanToast(null);
      mealPlanToastTimerRef.current = null;
    }, 3500);
    return () => {
      if (mealPlanToastTimerRef.current !== null) {
        window.clearTimeout(mealPlanToastTimerRef.current);
        mealPlanToastTimerRef.current = null;
      }
    };
  }, [mealPlanToast]);

  const handleApiFailure = useCallback((err: unknown, fallback = 'Aktion fehlgeschlagen.') => {
    if (err instanceof ApiError && err.status === 401) {
      setCurrentUser(null);
      setOfflineFallbackMode(false);
      setApiError('');
      return;
    }
    setApiError(err instanceof Error ? err.message : fallback);
  }, []);

  const refreshServerState = useCallback(
    async (opts?: { silent?: boolean; force?: boolean }) => {
      if (!serverMode) return;
      if (refreshInFlightRef.current && !opts?.force) {
        return refreshInFlightRef.current;
      }
      let run!: Promise<void>;
      run = (async () => {
        if (!opts?.silent) setSyncing(true);
        const startEpoch = mutationEpochRef.current;
        try {
          const remote = await api.getState();
          setOfflineFallbackMode(false);
          if (mutationEpochRef.current !== startEpoch) {
            return;
          }
          const hydratedRemote = hydrateState(remote, {
            ...createInitialState(),
            savingsLog: [],
            stapleRules: [],
            mealPlanChat: [],
          });
          // Skip full-tree setState if the remote payload is identical to the last applied snapshot.
          let incomingJson = '';
          try {
            incomingJson = JSON.stringify(hydratedRemote);
          } catch {
            incomingJson = '';
          }
          if (
            opts?.silent &&
            !opts?.force &&
            incomingJson &&
            incomingJson === lastRemoteStateJsonRef.current
          ) {
            return;
          }
          if (incomingJson) {
            lastRemoteStateJsonRef.current = incomingJson;
          }
          setState((prev) => ({
            ...hydratedRemote,
            checkedCookSteps: prev.checkedCookSteps,
            replanNotice: prev.replanNotice,
            reservedRecipes:
              hydratedRemote.reservedRecipes && hydratedRemote.reservedRecipes.length > 0
                ? hydratedRemote.reservedRecipes
                : (prev.reservedRecipes ?? []),
          }));
        } catch (err) {
          if (
            isNetworkUnavailableError(err) &&
            (loadServerSnapshot() || stateRef.current.inventory.length > 0)
          ) {
            setOfflineFallbackMode(true);
            setApiError('');
            return;
          }
          if (!opts?.silent) {
            handleApiFailure(err, 'Daten konnten nicht geladen werden.');
          }
        } finally {
          if (!opts?.silent) setSyncing(false);
          if (refreshInFlightRef.current === run) {
            refreshInFlightRef.current = null;
          }
        }
      })();
      refreshInFlightRef.current = run;
      return run;
    },
    [serverMode, handleApiFailure]
  );

  const runServerMutation = useCallback(
    async (
      task: () => Promise<unknown>,
      {
        trackBusy = false,
        refresh = true,
        onNetworkUnavailable,
      }: {
        trackBusy?: boolean;
        refresh?: boolean;
        onNetworkUnavailable?: () => void;
      } = {}
    ) => {
      setApiError('');
      mutationEpochRef.current += 1;
      if (onNetworkUnavailable && typeof navigator !== 'undefined' && !navigator.onLine) {
        onNetworkUnavailable();
        return;
      }
      if (trackBusy) setServerBusy((c) => c + 1);
      try {
        await task();
        if (refresh && getOfflineQueueCount() === 0) {
          await refreshServerState({ silent: true, force: true });
        }
      } catch (err) {
        if (onNetworkUnavailable && isNetworkUnavailableError(err)) {
          onNetworkUnavailable();
          setApiError('');
          return;
        }
        handleApiFailure(err);
        if (refresh && getOfflineQueueCount() === 0) {
          await refreshServerState({ silent: true, force: true });
        }
        throw err;
      } finally {
        if (trackBusy) setServerBusy((c) => Math.max(0, c - 1));
      }
    },
    [handleApiFailure, refreshServerState]
  );

  const replayOfflineQueue = useCallback(
    async (opts?: { force?: boolean }) => {
      if (!serverMode || (!currentUser && !opts?.force)) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (getOfflineQueueCount() === 0) return;
      const res = await flushOfflineQueue(async (mutation) => {
        switch (mutation.kind) {
          case 'toggle_shopping':
            if (/^\d+$/.test(mutation.payload.id)) {
              await api.patchShoppingItem(mutation.payload.id, mutation.payload.checked);
            }
            break;
          case 'create_shopping':
            await api.createShoppingItem({
              item: mutation.payload.item,
              store: mutation.payload.store,
              category: mutation.payload.category,
              priority: mutation.payload.priority,
              note: mutation.payload.note,
              offerStore: mutation.payload.offerStore,
              offerProduct: mutation.payload.offerProduct,
              offerPrice: mutation.payload.offerPrice,
              plannedBuyDate: mutation.payload.plannedBuyDate,
              plannedBuyLabel: mutation.payload.plannedBuyLabel,
            });
            break;
          case 'clear_checked_shopping':
            await api.clearCheckedShopping();
            break;
          case 'patch_inventory':
            if (/^\d+$/.test(mutation.payload.id)) {
              await api.patchInventoryItem(
                mutation.payload.id,
                mutation.payload.patch as Parameters<typeof api.patchInventoryItem>[1]
              );
            }
            break;
          case 'delete_inventory':
            if (/^\d+$/.test(mutation.payload.id)) {
              await api.deleteInventoryItem(mutation.payload.id);
            }
            break;
        }
      });
      if (res.flushed > 0) {
        setApiError('');
        await refreshServerState({ silent: true });
      }
    },
    [serverMode, currentUser, refreshServerState]
  );

  const handleReconnectServer = useCallback(async () => {
    if (!serverMode) return;
    setSyncing(true);
    try {
      const res = await api.me();
      setNeedsSetup(res.needsSetup);
      setCurrentUser(res.user);
      if (res.user) {
        setOfflineFallbackMode(false);
        setApiError('');
        if (!res.user.mustChangePassword) {
          await replayOfflineQueue({ force: true });
          await refreshServerState({ silent: true });
        }
      } else {
        setOfflineFallbackMode(false);
      }
    } catch (err) {
      if (
        isNetworkUnavailableError(err) &&
        (loadServerSnapshot() || stateRef.current.inventory.length > 0)
      ) {
        setOfflineFallbackMode(true);
        setApiError('');
      } else {
        handleApiFailure(err, 'Verbindung zum Server fehlgeschlagen.');
      }
    } finally {
      setSyncing(false);
    }
  }, [serverMode, replayOfflineQueue, refreshServerState, handleApiFailure]);

  // Initial session check in server mode
  useEffect(() => {
    if (!serverMode) return;
    let cancelled = false;
    api
      .me()
      .then((res) => {
        if (cancelled) return;
        setNeedsSetup(res.needsSetup);
        setCurrentUser(res.user);
        setOfflineFallbackMode(false);
        if (res.user && !res.user.mustChangePassword) {
          void refreshServerState();
        }
      })
      .catch((err) => {
        if (cancelled) return;
        const snap = loadServerSnapshot();
        if (snap && (isNetworkUnavailableError(err) || (typeof navigator !== 'undefined' && !navigator.onLine))) {
          setOfflineFallbackMode(true);
          setApiError('');
          return;
        }
        handleApiFailure(err, 'Server nicht erreichbar.');
      })
      .finally(() => {
        if (!cancelled) setAuthChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [serverMode, refreshServerState, handleApiFailure]);

  // Auto-reconnect when coming back online during offline fallback mode
  useEffect(() => {
    if (!serverMode || !offlineFallbackMode) return;
    const onBackOnline = () => {
      void handleReconnectServer();
    };
    window.addEventListener('online', onBackOnline);
    return () => window.removeEventListener('online', onBackOnline);
  }, [serverMode, offlineFallbackMode, handleReconnectServer]);

  // Live SSE push + offline queue replay + fallback focus/visibility sync in serverMode
  useEffect(() => {
    if (!serverMode || !currentUser) return;
    void replayOfflineQueue();

    let disposed = false;
    let sseDebounce: number | null = null;
    let sseReconnectTimer: number | null = null;
    let sseRetryCount = 0;
    let eventSource: EventSource | null = null;

    const connectEventSource = () => {
      if (disposed || typeof EventSource === 'undefined') return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      eventSource?.close();
      const es = new EventSource('/api/events');
      eventSource = es;
      es.addEventListener('ready', () => {
        sseRetryCount = 0;
        sseConnectedRef.current = true;
      });
      es.addEventListener('state_changed', () => {
        sseRetryCount = 0;
        sseConnectedRef.current = true;
        if (sseDebounce !== null) window.clearTimeout(sseDebounce);
        sseDebounce = window.setTimeout(() => {
          if (serverBusyRef.current === 0 && !syncingRef.current && getOfflineQueueCount() === 0) {
            void refreshServerState({ silent: true });
          }
        }, 250);
      });
      es.onerror = () => {
        sseConnectedRef.current = false;
        es.close();
        if (eventSource === es) eventSource = null;
        if (disposed) return;
        sseRetryCount += 1;
        if (sseRetryCount > 6) return;
        const delayMs = Math.min(30_000, 2000 * 2 ** (sseRetryCount - 1));
        if (sseReconnectTimer !== null) window.clearTimeout(sseReconnectTimer);
        sseReconnectTimer = window.setTimeout(() => {
          sseReconnectTimer = null;
          if (!disposed && (typeof document === 'undefined' || document.visibilityState === 'visible')) {
            connectEventSource();
          }
        }, delayMs);
      };
    };

    connectEventSource();

    const onOnline = () => {
      sseRetryCount = 0;
      if (!eventSource) connectEventSource();
      void replayOfflineQueue().then(() => {
        if (getOfflineQueueCount() === 0 && serverBusyRef.current === 0 && !syncingRef.current) {
          void refreshServerState({ silent: true });
        }
      });
    };
    const onFocusOrVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!eventSource) {
        sseRetryCount = 0;
        connectEventSource();
      }
      const now = Date.now();
      if (now - lastFocusRefreshAtRef.current < 30_000) return;
      lastFocusRefreshAtRef.current = now;
      void replayOfflineQueue();
      if (!sseConnectedRef.current && serverBusyRef.current === 0 && !syncingRef.current && getOfflineQueueCount() === 0) {
        void refreshServerState({ silent: true });
      }
    };
    // Only poll as a 60s fallback when live SSE push is unavailable (never spam full-state overwrites every 15s).
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (getOfflineQueueCount() > 0) {
        void replayOfflineQueue();
        return;
      }
      if (!sseConnectedRef.current && serverBusyRef.current === 0 && !syncingRef.current) {
        void refreshServerState({ silent: true });
      }
    }, 60_000);
    window.addEventListener('online', onOnline);
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      disposed = true;
      sseConnectedRef.current = false;
      if (sseDebounce !== null) window.clearTimeout(sseDebounce);
      if (sseReconnectTimer !== null) window.clearTimeout(sseReconnectTimer);
      eventSource?.close();
      eventSource = null;
      window.clearInterval(timer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [serverMode, currentUser, refreshServerState, replayOfflineQueue]);

  // Initial queue fetch on login in server mode
  useEffect(() => {
    if (!serverMode || !currentUser) return;
    let cancelled = false;
    api
      .getQueue()
      .then((q) => {
        if (cancelled) return;
        setQueueJobs(q.jobs);
        setQueueMax(q.maxQueue || 8);
        setRamLaneStatus(q.ramLane ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [serverMode, currentUser]);

  // Poll FIFO Ollama queue (+ parallel RAM lane) only while work is active
  const hasActiveQueueWork = serverBusy > 0 || queueJobs.length > 0 || Boolean(ramLaneStatus?.busy);
  useEffect(() => {
    if (!serverMode || !currentUser || !hasActiveQueueWork) return;
    let cancelled = false;
    const poll = () => {
      api
        .getQueue()
        .then((q) => {
          if (cancelled) return;
          setQueueJobs(q.jobs);
          setQueueMax(q.maxQueue || 8);
          setRamLaneStatus(q.ramLane ?? null);
        })
        .catch(() => {
          // Ignore transient poll errors
        });
    };
    poll();
    const timer = window.setInterval(poll, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [serverMode, currentUser, hasActiveQueueWork]);

  // Keep heavy local caches disabled when running Server-First / Cloud-Sync with lowDeviceStorage
  const lowDeviceStorage = state.preferences.privacy?.lowDeviceStorage !== false;
  const hasRemoteBackend = serverMode || Boolean(firebaseUser && syncGroupId);
  useEffect(() => {
    const allowHeavyLocalCaches = !(hasRemoteBackend && lowDeviceStorage);
    setPhotoCachePersistEnabled(allowHeavyLocalCaches);
    setCatalogLocalPersistEnabled(allowHeavyLocalCaches);
  }, [hasRemoteBackend, lowDeviceStorage]);

  // Persist local demo state in preview mode (debounced + idle-scheduled to keep UI responsive)
  const localPersistDirtyRef = useRef(false);
  const lastPersistedSlicesRef = useRef<Partial<AppState> | null>(null);
  const lastSyncSlicesRef = useRef<Partial<AppState> | null>(null);

  useEffect(() => {
    const prevPersist = lastPersistedSlicesRef.current;
    const persistChanged =
      !prevPersist ||
      prevPersist.inventoryView !== state.inventoryView ||
      prevPersist.inventory !== state.inventory ||
      prevPersist.inbox !== state.inbox ||
      prevPersist.offers !== state.offers ||
      prevPersist.mealPlan !== state.mealPlan ||
      prevPersist.plannedRecipes !== state.plannedRecipes ||
      prevPersist.reservedRecipes !== state.reservedRecipes ||
      prevPersist.shoppingList !== state.shoppingList ||
      prevPersist.expenses !== state.expenses ||
      prevPersist.budgetLimits !== state.budgetLimits ||
      prevPersist.receipts !== state.receipts ||
      prevPersist.excludedRules !== state.excludedRules ||
      prevPersist.preferences !== state.preferences ||
      prevPersist.equipment !== state.equipment ||
      prevPersist.tasteMemory !== state.tasteMemory ||
      prevPersist.preferenceSuggestions !== state.preferenceSuggestions ||
      prevPersist.calendarDays !== state.calendarDays ||
      prevPersist.cookedComponents !== state.cookedComponents ||
      prevPersist.appliances !== state.appliances ||
      prevPersist.customStores !== state.customStores ||
      prevPersist.savingsLog !== state.savingsLog ||
      prevPersist.stapleRules !== state.stapleRules ||
      prevPersist.mealPlanChat !== state.mealPlanChat ||
      prevPersist.checkedCookSteps !== state.checkedCookSteps ||
      prevPersist.lastOfferFetchReport !== state.lastOfferFetchReport ||
      prevPersist.customRecipes !== state.customRecipes ||
      prevPersist.cookedRecipes !== state.cookedRecipes ||
      prevPersist.historyResetVersion !== state.historyResetVersion;

    if (!persistChanged) return;

    lastPersistedSlicesRef.current = {
      inventoryView: state.inventoryView,
      inventory: state.inventory,
      inbox: state.inbox,
      offers: state.offers,
      mealPlan: state.mealPlan,
      plannedRecipes: state.plannedRecipes,
      reservedRecipes: state.reservedRecipes,
      shoppingList: state.shoppingList,
      expenses: state.expenses,
      budgetLimits: state.budgetLimits,
      receipts: state.receipts,
      excludedRules: state.excludedRules,
      preferences: state.preferences,
      equipment: state.equipment,
      tasteMemory: state.tasteMemory,
      preferenceSuggestions: state.preferenceSuggestions,
      calendarDays: state.calendarDays,
      cookedComponents: state.cookedComponents,
      appliances: state.appliances,
      customStores: state.customStores,
      savingsLog: state.savingsLog,
      stapleRules: state.stapleRules,
      mealPlanChat: state.mealPlanChat,
      checkedCookSteps: state.checkedCookSteps,
      lastOfferFetchReport: state.lastOfferFetchReport,
      customRecipes: state.customRecipes,
      cookedRecipes: state.cookedRecipes,
      historyResetVersion: state.historyResetVersion,
    };

    if (!serverMode) {
      localPersistDirtyRef.current = true;
      let cancelled = false;
      let idleHandle: number | null = null;
      const flushLocal = () => {
        if (cancelled || !localPersistDirtyRef.current) return;
        localPersistDirtyRef.current = false;
        try {
          const latest = stateRef.current;
          const toStore =
            firebaseUser && syncGroupId && lowDeviceStorage
              ? compactStateForDeviceCache(latest, { serverSlim: true })
              : lowDeviceStorage
                ? compactStateForDeviceCache(latest, { serverSlim: false })
                : latest;
          const res = writeLocalStorageWithQuotaRecovery(STORAGE_KEY, JSON.stringify(toStore));
          if (!res.ok) {
            const slimmed = compactStateForDeviceCache(latest, { serverSlim: true });
            writeLocalStorageWithQuotaRecovery(STORAGE_KEY, JSON.stringify(slimmed));
          }
        } catch {
          // Ignore serialization errors
        }
      };
      const timer = window.setTimeout(() => {
        if (cancelled) return;
        const win = window as Window & {
          requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
          cancelIdleCallback?: (id: number) => void;
        };
        if (typeof win.requestIdleCallback === 'function') {
          idleHandle = win.requestIdleCallback(flushLocal, { timeout: 1200 });
        } else {
          flushLocal();
        }
      }, 650);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
        if (idleHandle !== null) {
          const win = window as Window & { cancelIdleCallback?: (id: number) => void };
          win.cancelIdleCallback?.(idleHandle);
        }
      };
    }
    if (!currentUser && !offlineFallbackMode) return;
    const timer = window.setTimeout(() => {
      const savedAt = saveServerSnapshot(
        currentUser?.username || initialServerSnapshot?.username || 'Haushalt',
        stateRef.current,
        { lowDeviceStorage }
      );
      setLastSnapshotAt(savedAt);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [
    serverMode,
    currentUser,
    offlineFallbackMode,
    initialServerSnapshot,
    firebaseUser,
    syncGroupId,
    lowDeviceStorage,
    state,
  ]);

  useEffect(() => {
    if (serverMode) return;
    const handlePageHide = () => {
      if (!localPersistDirtyRef.current) return;
      localPersistDirtyRef.current = false;
      try {
        const latest = stateRef.current;
        const toStore =
          firebaseUser && syncGroupId && lowDeviceStorage
            ? compactStateForDeviceCache(latest, { serverSlim: true })
            : lowDeviceStorage
              ? compactStateForDeviceCache(latest, { serverSlim: false })
              : latest;
        const res = writeLocalStorageWithQuotaRecovery(STORAGE_KEY, JSON.stringify(toStore));
        if (!res.ok) {
          const slimmed = compactStateForDeviceCache(latest, { serverSlim: true });
          writeLocalStorageWithQuotaRecovery(STORAGE_KEY, JSON.stringify(slimmed));
        }
      } catch {
        // Ignore serialization errors
      }
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => window.removeEventListener('pagehide', handlePageHide);
  }, [serverMode, firebaseUser, syncGroupId, lowDeviceStorage]);

  const applyRemoteHouseholdInit = useCallback(
    (res: EnsureHouseholdResult) => {
      setSyncGroupId(res.groupId);
      setSyncGroupName(res.groupName);
      setSyncGroupOwnerUid(res.ownerUid);
      setSyncMemberCount(Math.max(1, res.memberUids.length));
      syncVersionRef.current = res.version;
      if (
        !res.createdNew &&
        res.state &&
        (res.version > 1 || res.updatedByDeviceId !== localDevice.deviceId)
      ) {
        const nextHydrated = hydrateState(res.state, stateRef.current);
        const needsCleanSlate = (nextHydrated.historyResetVersion ?? 0) < 1;
        const finalState = needsCleanSlate
          ? wipeHistoryKeepInventoryState(nextHydrated, { todayIso })
          : nextHydrated;
        // If we performed the one-time clean-slate wipe keeping Vorrat, keep lastPushedJsonRef at the pre-wipe
        // snapshot so the debounced Firebase sync pushes historyResetVersion=1 back to the cloud household.
        lastPushedJsonRef.current = JSON.stringify(sanitizeStateForFirestore(nextHydrated));
        applyingRemoteRef.current = true;
        setState(finalState);
        setLastSyncedFrom(res.updatedByName || 'Cloud');
        queueMicrotask(() => {
          applyingRemoteRef.current = false;
        });
      } else {
        lastPushedJsonRef.current = JSON.stringify(sanitizeStateForFirestore(stateRef.current));
      }
    },
    [localDevice.deviceId, todayIso]
  );

  // Firebase Auth listener for Linked Devices & Live Cross-Device Sync (disabled in local serverMode)
  useEffect(() => {
    if (serverMode) return;
    void getRedirectResult(auth).catch((err) => {
      setSyncStatusError(formatFirebaseSyncError(err, 'Google-Weiterleitung fehlgeschlagen.'));
    });
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setSyncStatusError('');
      if (!user) {
        setSyncGroupId('');
        setSyncGroupOwnerUid('');
        setSyncMemberCount(1);
        setLinkedDevices([]);
        setPairingCode(null);
        return;
      }
      void (async () => {
        try {
          if (pendingPairCodeRef.current) {
            const code = pendingPairCodeRef.current;
            pendingPairCodeRef.current = '';
            try {
              window.sessionStorage.removeItem(PENDING_PAIR_STORAGE_KEY);
            } catch {
              // Ignore
            }
            try {
              const joined = await joinHouseholdByPairingCode(code, user);
              applyRemoteHouseholdInit(joined);
              const url = new URL(window.location.href);
              url.searchParams.delete('pair');
              window.history.replaceState(null, '', url.toString());
              return;
            } catch (err) {
              setSyncStatusError(formatFirebaseSyncError(err, 'Kopplung fehlgeschlagen.'));
            }
          }
          const ensured = await ensureHouseholdForUser(user, stateRef.current, localDevice);
          applyRemoteHouseholdInit(ensured);
        } catch (err) {
          setSyncStatusError(
            formatFirebaseSyncError(err, 'Geräte-Synchronisation konnte nicht initialisiert werden.')
          );
        }
      })();
    });
    return unsubscribe;
  }, [serverMode, localDevice, applyRemoteHouseholdInit]);

  // Subscribe to household state & linked devices when signed in
  useEffect(() => {
    if (serverMode || !firebaseUser || !syncGroupId) return;
    const unsubState = subscribeHouseholdState(
      syncGroupId,
      (remote) => {
        setSyncGroupName(remote.groupName);
        setSyncGroupOwnerUid(remote.ownerUid);
        setSyncMemberCount(Math.max(1, remote.memberUids.length));
        if (remote.updatedByDeviceId !== localDevice.deviceId && remote.version >= syncVersionRef.current) {
          syncVersionRef.current = remote.version;
          const nextHydrated = hydrateState(remote.state, stateRef.current);
          const needsCleanSlate = (nextHydrated.historyResetVersion ?? 0) < 1;
          const finalState = needsCleanSlate
            ? wipeHistoryKeepInventoryState(nextHydrated, { todayIso: getLocalTodayIso() })
            : nextHydrated;
          lastPushedJsonRef.current = JSON.stringify(sanitizeStateForFirestore(nextHydrated));
          applyingRemoteRef.current = true;
          setState(finalState);
          setLastSyncedFrom(remote.updatedByName || 'Anderes Gerät');
          queueMicrotask(() => {
            applyingRemoteRef.current = false;
          });
        } else if (remote.version > syncVersionRef.current) {
          syncVersionRef.current = remote.version;
        }
      },
      (err) => setSyncStatusError(formatFirebaseSyncError(err))
    );

    const unsubDevices = subscribeLinkedDevices(
      syncGroupId,
      (list) => {
        setLinkedDevices(list);
        const selfRecord = list.find((d) => d.deviceId === localDevice.deviceId);
        if (
          selfRecord &&
          selfRecord.commandTab &&
          selfRecord.commandNonce &&
          selfRecord.commandNonce > lastHandledCommandNonceRef.current
        ) {
          lastHandledCommandNonceRef.current = selfRecord.commandNonce;
          const targetTab = selfRecord.commandTab as TabKey;
          if (isValidTabKey(targetTab)) {
            setActiveTab(targetTab);
          }
          if (selfRecord.commandView === 'mobile' || selfRecord.commandView === 'desktop') {
            setViewMode(selfRecord.commandView);
          }
          setHandoffNotice(`Von ${selfRecord.commandFrom || 'anderem Gerät'} geöffnet`);
          window.setTimeout(() => setHandoffNotice(''), 4200);
          void upsertDevicePresence(
            syncGroupId,
            firebaseUser.uid,
            localDevice,
            isValidTabKey(targetTab) ? targetTab : activeTabRef.current,
            selfRecord.commandView === 'mobile' || selfRecord.commandView === 'desktop'
              ? selfRecord.commandView
              : viewModeRef.current,
            '',
            true
          ).catch(() => {});
        }
      },
      (err) => setSyncStatusError(formatFirebaseSyncError(err))
    );

    return () => {
      unsubState();
      unsubDevices();
    };
  }, [serverMode, firebaseUser, syncGroupId, localDevice]);

  const tryPushGroupState = useCallback(
    async (targetGroupId: string, payloadState: AppState, groupName: string) => {
      const nextVersion = syncVersionRef.current + 1;
      try {
        await pushStateToGroup(targetGroupId, payloadState, nextVersion, localDevice, groupName);
        syncVersionRef.current = nextVersion;
        setSyncStatusError('');
        setLastSyncedFrom(`${localDevice.name} (eben)`);
      } catch (err) {
        const remoteVer = await fetchHouseholdVersion(targetGroupId);
        if (remoteVer !== null && remoteVer >= nextVersion) {
          const retryVer = remoteVer + 1;
          await pushStateToGroup(targetGroupId, payloadState, retryVer, localDevice, groupName);
          syncVersionRef.current = retryVer;
          setSyncStatusError('');
          setLastSyncedFrom(`${localDevice.name} (eben)`);
          return;
        }
        throw err;
      }
    },
    [localDevice]
  );

  // Debounced push of state changes to linked household devices (with O(1) slice-reference precheck)
  useEffect(() => {
    if (serverMode || !firebaseUser || !syncGroupId || applyingRemoteRef.current) return;
    const prevSlices = lastSyncSlicesRef.current;
    const hasSliceChange =
      !prevSlices ||
      prevSlices.inventoryView !== state.inventoryView ||
      prevSlices.inventory !== state.inventory ||
      prevSlices.inbox !== state.inbox ||
      prevSlices.offers !== state.offers ||
      prevSlices.mealPlan !== state.mealPlan ||
      prevSlices.plannedRecipes !== state.plannedRecipes ||
      prevSlices.reservedRecipes !== state.reservedRecipes ||
      prevSlices.shoppingList !== state.shoppingList ||
      prevSlices.expenses !== state.expenses ||
      prevSlices.budgetLimits !== state.budgetLimits ||
      prevSlices.receipts !== state.receipts ||
      prevSlices.excludedRules !== state.excludedRules ||
      prevSlices.preferences !== state.preferences ||
      prevSlices.equipment !== state.equipment ||
      prevSlices.tasteMemory !== state.tasteMemory ||
      prevSlices.preferenceSuggestions !== state.preferenceSuggestions ||
      prevSlices.calendarDays !== state.calendarDays ||
      prevSlices.cookedComponents !== state.cookedComponents ||
      prevSlices.appliances !== state.appliances ||
      prevSlices.customStores !== state.customStores ||
      prevSlices.savingsLog !== state.savingsLog ||
      prevSlices.stapleRules !== state.stapleRules ||
      prevSlices.customRecipes !== state.customRecipes ||
      prevSlices.cookedRecipes !== state.cookedRecipes ||
      prevSlices.historyResetVersion !== state.historyResetVersion;
    if (!hasSliceChange) return;

    const timer = window.setTimeout(() => {
      if (applyingRemoteRef.current) return;
      const latest = stateRef.current;
      lastSyncSlicesRef.current = {
        inventoryView: latest.inventoryView,
        inventory: latest.inventory,
        inbox: latest.inbox,
        offers: latest.offers,
        mealPlan: latest.mealPlan,
        plannedRecipes: latest.plannedRecipes,
        reservedRecipes: latest.reservedRecipes,
        shoppingList: latest.shoppingList,
        expenses: latest.expenses,
        budgetLimits: latest.budgetLimits,
        receipts: latest.receipts,
        excludedRules: latest.excludedRules,
        preferences: latest.preferences,
        equipment: latest.equipment,
        tasteMemory: latest.tasteMemory,
        preferenceSuggestions: latest.preferenceSuggestions,
        calendarDays: latest.calendarDays,
        cookedComponents: latest.cookedComponents,
        appliances: latest.appliances,
        customStores: latest.customStores,
        savingsLog: latest.savingsLog,
        stapleRules: latest.stapleRules,
        customRecipes: latest.customRecipes,
        cookedRecipes: latest.cookedRecipes,
        historyResetVersion: latest.historyResetVersion,
      };
      const latestJson = JSON.stringify(sanitizeStateForFirestore(latest));
      if (latestJson === lastPushedJsonRef.current) return;
      lastPushedJsonRef.current = latestJson;
      setCloudSyncing(true);
      void tryPushGroupState(syncGroupId, latest, syncGroupName)
        .catch((err) => {
          setSyncStatusError(formatFirebaseSyncError(err, 'Sync fehlgeschlagen.'));
        })
        .finally(() => {
          setCloudSyncing(false);
        });
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [state, serverMode, firebaseUser, syncGroupId, syncGroupName, tryPushGroupState]);

  // Update active device presence on tab/view/name changes
  useEffect(() => {
    if (serverMode || !firebaseUser || !syncGroupId) return;
    const openShop = stateRef.current.shoppingList.filter((s) => !s.checked).length;
    const statusLabel =
      activeTab === 'wochenplan'
        ? `${openShop} Einkaufs-Artikel offen`
        : activeTab === 'vorrat'
          ? `${stateRef.current.inventory.length} Vorratsartikel`
          : activeTab === 'kochen'
            ? 'Koch-Modus aktiv'
            : activeTab === 'kalender'
              ? `${stateRef.current.calendarDays.length} Kalendertage`
              : '';
    void upsertDevicePresence(syncGroupId, firebaseUser.uid, localDevice, activeTab, viewMode, statusLabel).catch(
      () => {}
    );
  }, [serverMode, firebaseUser, syncGroupId, localDevice, activeTab, viewMode]);

  useEffect(() => {
    if (serverMode && !currentUser && !offlineFallbackMode) return;
    try {
      window.localStorage.setItem(
        UI_SESSION_STORAGE_KEY,
        JSON.stringify({ tab: activeTab, view: viewMode, savedAt: new Date().toISOString() })
      );
    } catch {
      // Ignore storage quota errors
    }
    const params = new URLSearchParams(window.location.search);
    if (activeTab === 'home' && !params.has('tab')) {
      // Keep clean root URL on default start view
    } else {
      params.set('tab', activeTab);
    }
    if (viewMode === 'mobile') {
      params.set('view', 'mobile');
    } else if (params.has('view')) {
      params.delete('view');
    }
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (nextUrl !== currentUrl) {
      window.history.replaceState(null, '', nextUrl);
    }
  }, [activeTab, viewMode, serverMode, currentUser, offlineFallbackMode]);

  // Daily browser expiry & thaw reminder notification check
  useEffect(() => {
    const notifPrefs = state.preferences.expiryNotifications;
    if (!notifPrefs?.enabled || notifPrefs.lastNotifiedDate === todayIso) return;
    if (!isNotificationSupported() || Notification.permission !== 'granted') return;
    const summary = buildExpiryAlertSummary(
      state.inventory,
      state.calendarDays,
      state.cookedComponents,
      todayIso,
      notifPrefs
    );
    if (summary.count > 0) {
      sendBrowserNotification(summary.title, summary.body);
    }
    setState((prev) => ({
      ...prev,
      preferences: {
        ...prev.preferences,
        expiryNotifications: {
          ...(prev.preferences.expiryNotifications ?? DEFAULT_EXPIRY_NOTIFICATIONS),
          lastNotifiedDate: todayIso,
        },
      },
    }));
  }, [
    state.preferences.expiryNotifications,
    state.inventory,
    state.calendarDays,
    state.cookedComponents,
    todayIso,
  ]);

  function pushQueueNotice(label: string, model: string, durationMs = 1400) {
    if (serverMode) return;
    const id = `q-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    setQueueJobs((prev) => [
      ...prev,
      { id, label, model, position: prev.length, remainingS: Math.ceil(durationMs / 1000) },
    ]);
    window.setTimeout(() => {
      setQueueJobs((prev) => prev.filter((j) => j.id !== id));
    }, durationMs);
  }

  async function runBounded<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>) {
    const limit = Math.max(1, concurrency);
    for (let i = 0; i < items.length; i += limit) {
      await Promise.all(items.slice(i, i + limit).map((item) => worker(item)));
    }
  }

  function syncInventoryDiffToServer(
    before: InventoryItem[],
    after: InventoryItem[],
    extraTasks?: Array<() => Promise<unknown>>
  ) {
    if (!serverMode) return;
    const beforeMap = new Map(before.map((item) => [item.id, item]));
    const afterMap = new Map(after.map((item) => [item.id, item]));

    const pendingDeletes: string[] = [];
    const pendingPatches: Array<{ id: string; patch: Record<string, unknown> }> = [];
    const pendingCreates: InventoryItem[] = [];
    const pendingVerifyIds: string[] = [];

    for (const prevItem of before) {
      if (!afterMap.has(prevItem.id) && /^\d+$/.test(prevItem.id)) {
        pendingDeletes.push(prevItem.id);
      }
    }
    for (const nextItem of after) {
      const prevItem = beforeMap.get(nextItem.id);
      if (!prevItem) {
        pendingCreates.push(nextItem);
        continue;
      }
      if (!/^\d+$/.test(nextItem.id)) continue;
      const patch: Parameters<typeof api.patchInventoryItem>[1] = {};
      if (prevItem.name !== nextItem.name) patch.name = nextItem.name;
      if (prevItem.quantity !== nextItem.quantity) patch.quantity = nextItem.quantity;
      if (prevItem.amount !== nextItem.amount) patch.amount = nextItem.amount;
      if (prevItem.category !== nextItem.category) patch.category = nextItem.category;
      if (prevItem.status !== nextItem.status) patch.status = nextItem.status;
      if (prevItem.shelfLifeDays !== nextItem.shelfLifeDays) patch.shelfLifeDays = nextItem.shelfLifeDays;
      if (prevItem.expiresAt !== nextItem.expiresAt) patch.expiresAt = nextItem.expiresAt;
      if (JSON.stringify(prevItem.stock ?? null) !== JSON.stringify(nextItem.stock ?? null)) {
        patch.stock = nextItem.stock ?? null;
      }
      if ((prevItem.storageLocation ?? '') !== (nextItem.storageLocation ?? '')) {
        patch.storageLocation = nextItem.storageLocation ?? '';
      }
      if ((prevItem.store ?? '') !== (nextItem.store ?? '')) {
        patch.store = nextItem.store ?? '';
      }
      if ((prevItem.priceEur ?? null) !== (nextItem.priceEur ?? null)) {
        patch.priceEur = nextItem.priceEur ?? null;
      }
      if (JSON.stringify(prevItem.tags ?? []) !== JSON.stringify(nextItem.tags ?? [])) {
        patch.tags = nextItem.tags ?? [];
      }
      if ((prevItem.notes ?? '') !== (nextItem.notes ?? '')) {
        patch.notes = nextItem.notes ?? '';
      }
      if ((prevItem.barcode ?? '') !== (nextItem.barcode ?? '')) {
        patch.barcode = nextItem.barcode ?? '';
      }
      if (Object.keys(patch).length > 0) {
        pendingPatches.push({ id: nextItem.id, patch: patch as Record<string, unknown> });
      }
      if (!prevItem.photoVerified && nextItem.photoVerified) {
        pendingVerifyIds.push(nextItem.id);
      }
    }

    if (
      pendingDeletes.length === 0 &&
      pendingPatches.length === 0 &&
      pendingCreates.length === 0 &&
      pendingVerifyIds.length === 0 &&
      (!extraTasks || extraTasks.length === 0)
    ) {
      return;
    }

    const queueInventoryDiffs = () => {
      for (const delId of pendingDeletes) {
        enqueueOfflineMutation({ kind: 'delete_inventory', payload: { id: delId } });
      }
      for (const entry of pendingPatches) {
        enqueueOfflineMutation({ kind: 'patch_inventory', payload: entry });
      }
    };

    void runServerMutation(
      async () => {
        await runBounded(pendingDeletes, 6, async (delId) => {
          await api.deleteInventoryItem(delId);
        });
        await runBounded(pendingCreates, 4, async (nextItem) => {
          await api.createInventoryItem({
            name: nextItem.name,
            quantity: nextItem.quantity,
            amount: nextItem.amount,
            category: nextItem.category,
            status: nextItem.status,
            shelfLifeDays: nextItem.shelfLifeDays,
            expiresAt: nextItem.expiresAt,
            stock: nextItem.stock,
            storageLocation: nextItem.storageLocation,
            store: nextItem.store,
            priceEur: nextItem.priceEur,
            tags: nextItem.tags,
            notes: nextItem.notes,
            barcode: nextItem.barcode,
          });
        });
        await runBounded(pendingPatches, 6, async (entry) => {
          await api.patchInventoryItem(
            entry.id,
            entry.patch as Parameters<typeof api.patchInventoryItem>[1]
          );
        });
        await runBounded(pendingVerifyIds, 6, async (verifyId) => {
          await api.verifyInventoryPhoto(verifyId);
        });
        if (extraTasks && extraTasks.length > 0) {
          await runBounded(extraTasks, 4, async (task) => {
            await task();
          });
        }
      },
      {
        // Only fetch full state when new items were created (to obtain numeric server IDs); patches/deletes are already optimistic
        refresh: pendingCreates.length > 0,
        onNetworkUnavailable:
          pendingDeletes.length > 0 || pendingPatches.length > 0 ? queueInventoryDiffs : undefined,
      }
    ).catch(() => {});
  }

  const applyRestoredInventorySnapshot = useCallback(
    (nextInventory: InventoryItem[], prevInventory: InventoryItem[]) => {
      stateRef.current = { ...stateRef.current, inventory: nextInventory };
      setState((prev) => ({
        ...prev,
        inventory: nextInventory,
        mealPlan: refreshMealPlanWithLiveData(prev.mealPlan, {
          inventory: nextInventory,
          offers: prev.offers,
          preferences: prev.preferences,
          todayIso,
        }),
      }));
      syncInventoryDiffToServer(prevInventory, nextInventory);
    },
    [todayIso]
  );

  function handleUpdateInventoryItems(
    updater: (prev: InventoryItem[]) => InventoryItem[],
    historyLabel?: string
  ) {
    const before = stateRef.current.inventory;
    const after = updater(before);
    const { history: nextHistory, entry } = pushInventoryHistory(
      inventoryHistoryRef.current,
      before,
      after,
      { label: historyLabel }
    );
    if (entry) {
      inventoryHistoryRef.current = nextHistory;
      setInventoryHistory(nextHistory);
      showInventoryToast(entry.label, 'change');
    }
    stateRef.current = { ...stateRef.current, inventory: after };
    setState((prev) => ({
      ...prev,
      inventory: after,
      mealPlan: refreshMealPlanWithLiveData(prev.mealPlan, {
        inventory: after,
        offers: prev.offers,
        preferences: prev.preferences,
        todayIso,
      }),
    }));
    syncInventoryDiffToServer(before, after);
  }

  const handleUndoInventory = useCallback(() => {
    const res = undoInventoryHistory(inventoryHistoryRef.current);
    if (!res) return;
    const prevInventory = stateRef.current.inventory;
    inventoryHistoryRef.current = res.history;
    setInventoryHistory(res.history);
    applyRestoredInventorySnapshot(res.nextItems, prevInventory);
  }, [applyRestoredInventorySnapshot]);

  const handleRedoInventory = useCallback(() => {
    const res = redoInventoryHistory(inventoryHistoryRef.current);
    if (!res) return;
    const prevInventory = stateRef.current.inventory;
    inventoryHistoryRef.current = res.history;
    setInventoryHistory(res.history);
    applyRestoredInventorySnapshot(res.nextItems, prevInventory);
  }, [applyRestoredInventorySnapshot]);

  const handleJumpInventoryPast = useCallback(
    (pastIndex: number) => {
      const res = jumpInventoryHistoryToPast(inventoryHistoryRef.current, pastIndex);
      if (!res) return;
      const prevInventory = stateRef.current.inventory;
      inventoryHistoryRef.current = res.history;
      setInventoryHistory(res.history);
      applyRestoredInventorySnapshot(res.nextItems, prevInventory);
    },
    [applyRestoredInventorySnapshot]
  );

  const handleJumpInventoryFuture = useCallback(
    (futureIndex: number) => {
      const res = jumpInventoryHistoryToFuture(inventoryHistoryRef.current, futureIndex);
      if (!res) return;
      const prevInventory = stateRef.current.inventory;
      inventoryHistoryRef.current = res.history;
      setInventoryHistory(res.history);
      applyRestoredInventorySnapshot(res.nextItems, prevInventory);
    },
    [applyRestoredInventorySnapshot]
  );

  const handleClearInventoryHistory = useCallback(() => {
    inventoryHistoryRef.current = EMPTY_INVENTORY_HISTORY;
    setInventoryHistory(EMPTY_INVENTORY_HISTORY);
    try {
      window.localStorage.removeItem(INVENTORY_HISTORY_STORAGE_KEY);
    } catch {
      // Ignore storage failures.
    }
  }, []);

  const applyRestoredMealPlanSnapshot = useCallback(
    (nextPlan: MealPlan, feedbackLabel?: string, feedbackTone: 'undo' | 'redo' = 'undo') => {
      skipMealPlanHistoryRef.current = true;
      lastTrackedMealPlanRef.current = nextPlan;
      stateRef.current = { ...stateRef.current, mealPlan: nextPlan };
      setState((prev) => ({
        ...prev,
        mealPlan: nextPlan,
      }));
      if (feedbackLabel) {
        showMealPlanToast(feedbackLabel, feedbackTone);
      }
      if (serverMode) {
        void runServerMutation(
          async () => {
            await api.saveMealPlan(nextPlan);
          },
          { refresh: false }
        ).catch(() => {});
      }
    },
    [serverMode, showMealPlanToast]
  );

  const handleUndoMealPlan = useCallback(() => {
    const res = undoMealPlanHistory(mealPlanHistoryRef.current);
    if (!res) return;
    mealPlanHistoryRef.current = res.history;
    setMealPlanHistory(res.history);
    applyRestoredMealPlanSnapshot(res.nextPlan, `Rückgängig: ${res.entry.label}`, 'undo');
  }, [applyRestoredMealPlanSnapshot]);

  const handleRedoMealPlan = useCallback(() => {
    const res = redoMealPlanHistory(mealPlanHistoryRef.current);
    if (!res) return;
    mealPlanHistoryRef.current = res.history;
    setMealPlanHistory(res.history);
    applyRestoredMealPlanSnapshot(res.nextPlan, `Wiederholt: ${res.entry.label}`, 'redo');
  }, [applyRestoredMealPlanSnapshot]);

  const handleJumpMealPlanPast = useCallback(
    (pastIndex: number) => {
      const res = jumpMealPlanHistoryToPast(mealPlanHistoryRef.current, pastIndex);
      if (!res) return;
      mealPlanHistoryRef.current = res.history;
      setMealPlanHistory(res.history);
      applyRestoredMealPlanSnapshot(res.nextPlan, `Zurück zu: ${res.entry.label}`, 'undo');
    },
    [applyRestoredMealPlanSnapshot]
  );

  const handleJumpMealPlanFuture = useCallback(
    (futureIndex: number) => {
      const res = jumpMealPlanHistoryToFuture(mealPlanHistoryRef.current, futureIndex);
      if (!res) return;
      mealPlanHistoryRef.current = res.history;
      setMealPlanHistory(res.history);
      applyRestoredMealPlanSnapshot(res.nextPlan, `Wiederhergestellt: ${res.entry.label}`, 'redo');
    },
    [applyRestoredMealPlanSnapshot]
  );

  const handleClearMealPlanHistory = useCallback(() => {
    mealPlanHistoryRef.current = EMPTY_MEAL_PLAN_HISTORY;
    setMealPlanHistory(EMPTY_MEAL_PLAN_HISTORY);
    try {
      window.localStorage.removeItem(MEAL_PLAN_HISTORY_STORAGE_KEY);
    } catch {
      // Ignore storage failures.
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const inPantryContext = isViewingPantry || Boolean(inventoryToast);
      const inPlannerContext = !inPantryContext && (isViewingPlanner || Boolean(mealPlanToast));
      if (!inPantryContext && !inPlannerContext) return;
      if (key === 'z' && !e.shiftKey) {
        if (inPlannerContext) {
          if (mealPlanHistoryRef.current.past.length === 0) return;
          e.preventDefault();
          handleUndoMealPlan();
        } else {
          if (inventoryHistoryRef.current.past.length === 0) return;
          e.preventDefault();
          handleUndoInventory();
        }
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        if (inPlannerContext) {
          if (mealPlanHistoryRef.current.future.length === 0) return;
          e.preventDefault();
          handleRedoMealPlan();
        } else {
          if (inventoryHistoryRef.current.future.length === 0) return;
          e.preventDefault();
          handleRedoInventory();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isViewingPantry,
    isViewingPlanner,
    inventoryToast,
    mealPlanToast,
    handleUndoInventory,
    handleRedoInventory,
    handleUndoMealPlan,
    handleRedoMealPlan,
  ]);

  function applyPendingShoppingActions(fromTabLeave = false) {
    const entries = Object.entries(pendingShopping).filter(([, act]) => act !== 'keep');
    if (entries.length === 0) return;

    const hadExclude = entries.some(([, act]) => act === 'exclude');
    const hadHave = entries.some(([, act]) => act === 'have');

    if (serverMode) {
      const prev = stateRef.current;
      const payload: Record<string, { action: ShoppingAction; item: string; category: string }> = {};
      const nextExcludedRules = [...prev.excludedRules];
      const addedDislikes: string[] = [];
      for (const [id, action] of entries) {
        const target = prev.shoppingList.find((s) => s.id === id);
        if (!target) continue;
        payload[id] = { action, item: target.item, category: target.category };
        if (action === 'exclude') {
          const cleanName = (target.baseItem || target.item).trim();
          if (cleanName) {
            addedDislikes.push(cleanName);
            if (!nextExcludedRules.some((r) => r.itemName.trim().toLowerCase() === cleanName.toLowerCase())) {
              nextExcludedRules.unshift({
                id: `excl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                itemName: cleanName,
                mode: 'never',
              });
            }
          }
        }
      }
      const nextPrefs =
        addedDislikes.length > 0
          ? {
              ...prev.preferences,
              dislikes: Array.from(
                new Set([
                  ...(prev.preferences.dislikes || '').split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean),
                  ...addedDislikes,
                ])
              ).join(', '),
            }
          : prev.preferences;
      const reworkedPlan =
        hadExclude && prev.mealPlan.days.length > 0
          ? reworkMealPlanAfterShoppingUpdate({
              currentPlan: prev.mealPlan,
              calendarDays: prev.calendarDays,
              inventory: prev.inventory,
              offers: prev.offers,
              preferences: nextPrefs,
              excludedRules: nextExcludedRules,
              cookedComponents: prev.cookedComponents,
              stapleRules: prev.stapleRules ?? [],
              equipment: prev.equipment,
              todayIso,
            })
          : null;

      setPendingShopping({});
      setState((cur) => ({
        ...cur,
        ...(reworkedPlan ? { mealPlan: reworkedPlan, excludedRules: nextExcludedRules, preferences: nextPrefs } : {}),
        replanNotice: reworkedPlan
          ? `Einkaufsliste aktualisiert & Wochenplan ohne ausgeschlossene Zutaten neu berechnet.`
          : fromTabLeave
            ? `${entries.length} vorgemerkte Einkaufslisten-Änderung(en) wurden beim Tab-Wechsel gespeichert.`
            : `${entries.length} Änderung(en) auf die Einkaufsliste angewendet.`,
      }));
      void runServerMutation(async () => {
        await api.applyShoppingActions(payload);
        if (addedDislikes.length > 0) {
          await api.patchPreferences({ dislikes: nextPrefs.dislikes });
        }
        if (reworkedPlan) {
          await api.saveMealPlan(reworkedPlan);
        }
      }).catch(() => {});
      return;
    }

    setState((prev) => {
      const removedIds = new Set<string>();
      const addedInventory: InventoryItem[] = [];
      const addedExclusions = [...prev.excludedRules];
      const addedDislikes: string[] = [];

      for (const [id, action] of entries) {
        const target = prev.shoppingList.find((s) => s.id === id);
        if (!target) continue;
        removedIds.add(id);
        if (action === 'have') {
          const profile = suggestShelfLifeProfile(target.item, target.category);
          const expiresAt = computeExpiresAt(profile.shelfLifeDays, new Date(`${todayIso}T12:00:00Z`));
          addedInventory.push(
            repairInventoryItem({
              id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: target.item,
              quantity: 1,
              amount: '',
              category: target.category,
              status: statusFromExpiry(expiresAt, todayIso),
              shelfLifeDays: profile.shelfLifeDays,
              expiresAt,
              iconKey: resolveIngredientIconKey(target.item),
              photoVerified: detectKnownBrands(target.item).length === 0,
              addedAt: todayIso,
            })
          );
        } else if (action === 'exclude') {
          const exclName = (target.baseItem || target.item).trim();
          if (exclName) {
            addedDislikes.push(exclName);
            if (!addedExclusions.some((r) => r.itemName.trim().toLowerCase() === exclName.toLowerCase())) {
              addedExclusions.push({
                id: `excl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                itemName: exclName,
                mode: 'never',
              });
            }
          }
        }
      }

      const nextInventory = [...addedInventory, ...prev.inventory];
      const nextPrefs: UserPreferences =
        addedDislikes.length > 0
          ? {
              ...prev.preferences,
              dislikes: Array.from(
                new Set([
                  ...(prev.preferences.dislikes || '').split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean),
                  ...addedDislikes,
                ])
              ).join(', '),
            }
          : prev.preferences;
      const nextPlan =
        hadExclude && prev.mealPlan.days.length > 0
          ? reworkMealPlanAfterShoppingUpdate({
              currentPlan: prev.mealPlan,
              calendarDays: prev.calendarDays,
              inventory: nextInventory,
              offers: prev.offers,
              preferences: nextPrefs,
              excludedRules: addedExclusions,
              cookedComponents: prev.cookedComponents,
              stapleRules: prev.stapleRules ?? [],
              equipment: prev.equipment,
              todayIso,
            })
          : hadHave && prev.mealPlan.days.length > 0
            ? refreshMealPlanWithLiveData(prev.mealPlan, {
                inventory: nextInventory,
                offers: prev.offers,
                preferences: nextPrefs,
                todayIso,
              })
            : prev.mealPlan;

      return {
        ...prev,
        inventory: nextInventory,
        excludedRules: addedExclusions,
        preferences: nextPrefs,
        mealPlan: nextPlan,
        shoppingList: prev.shoppingList.filter((s) => !removedIds.has(s.id)),
        replanNotice: hadExclude
          ? `Einkaufsliste aktualisiert & Wochenplan ohne ausgeschlossene Zutaten neu berechnet.`
          : fromTabLeave
            ? `${entries.length} vorgemerkte Einkaufslisten-Änderung(en) wurden beim Tab-Wechsel gespeichert.`
            : `${entries.length} Änderung(en) auf die Einkaufsliste angewendet.`,
      };
    });
    setPendingShopping({});
  }

  useEffect(() => {
    if (!headerMenuOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (headerMenuRef.current && !headerMenuRef.current.contains(ev.target as Node)) {
        setHeaderMenuOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setHeaderMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [headerMenuOpen]);

  function handleSelectTab(nextTab: TabKey) {
    setHeaderMenuOpen(false);
    if (activeTab === 'wochenplan' && nextTab !== 'wochenplan') {
      applyPendingShoppingActions(true);
    }
    setActiveTab(nextTab);
  }

  function handleStageScan(entry: StagedScanEntry, taskLabel: string) {
    pushQueueNotice(taskLabel, 'Lokale KI', 1300);
    setState((prev) => ({ ...prev, inbox: [entry, ...prev.inbox] }));
  }

  async function handleStageStructuredScan(entry: StagedScanEntry, taskLabel: string): Promise<StagedScanEntry> {
    if (!serverMode) {
      handleStageScan(entry, taskLabel);
      return entry;
    }
    let stagedId = entry.id;
    let resolvedLabel = entry.sourceLabel;
    await runServerMutation(
      async () => {
        const res = await api.stageStructuredScan({
          scanType: entry.scanType === 'product' ? 'product' : 'receipt',
          sourceLabel: entry.sourceLabel,
          items: entry.items,
          cookingTotalEur: entry.cookingTotalEur,
          snacksTotalEur: entry.snacksTotalEur,
          otherFoodTotalEur: entry.otherFoodTotalEur,
          excludedNote: entry.excludedNote,
          engine: 'edge_ocr',
        });
        if (res.id) stagedId = res.id;
        if (res.label) resolvedLabel = res.label;
      },
      { trackBusy: true }
    );
    return { ...entry, id: stagedId, sourceLabel: resolvedLabel };
  }

  async function handleUploadScanFiles(
    scanType: ScanUploadType,
    files: File[],
    store = '',
    rotation: QuarterTurn = 0,
    allowVision = true
  ): Promise<ScanUploadResult> {
    let result: ScanUploadResult = { id: '', detectedType: 'product' };
    await runServerMutation(
      async () => {
        result = await api.uploadScan(scanType, files, store, rotation, allowVision);
      },
      { trackBusy: true }
    );
    if (result.entry) {
      const nextEntry = result.entry;
      setState((prev) => ({
        ...prev,
        inbox: [nextEntry, ...prev.inbox.filter((e) => e.id !== nextEntry.id)],
      }));
    }
    return result;
  }

  function handleUpdateInboxEntry(updated: StagedScanEntry) {
    setState((prev) => ({
      ...prev,
      inbox: prev.inbox.map((e) => (e.id === updated.id ? updated : e)),
    }));
  }

  function handleCommitScan(entry: StagedScanEntry) {
    const cleanSource =
      entry.scanType === 'receipt'
        ? sanitizeReceiptStoreLabel(entry.sourceLabel, '', entry.items)
        : entry.sourceLabel;
    const cleanExcluded =
      entry.scanType === 'receipt'
        ? sanitizeReceiptExcludedNote(entry.excludedNote)
        : entry.excludedNote;
    const preparedEntry: StagedScanEntry =
      entry.scanType === 'receipt'
        ? { ...entry, sourceLabel: cleanSource, excludedNote: cleanExcluded }
        : entry;

    if (serverMode) {
      setState((prev) => ({ ...prev, inbox: prev.inbox.filter((e) => e.id !== preparedEntry.id) }));
      void runServerMutation(() => api.commitInbox(preparedEntry)).catch(() => {});
      return;
    }

    setState((prev) => {
      const nextInbox = prev.inbox.filter((e) => e.id !== preparedEntry.id);
      if (preparedEntry.scanType === 'flyer') {
        const addedOffers = preparedEntry.offers.map((o, idx) =>
          repairCachedOffer({
            ...o,
            id: `off-${Date.now()}-${idx}`,
            offerCategory: repairOfferCategory({
              product: o.product,
              offerCategory: o.offerCategory,
              unit: o.unit,
              note: o.note,
            }),
          })
        );
        const favStores = getFavoriteStoreNames(prev.preferences.storePlaces);
        const deduped = deduplicateOffersCheapestAcrossStores([...addedOffers, ...prev.offers], favStores);
        return { ...prev, inbox: nextInbox, offers: deduped };
      }

      const knownStores = Array.from(new Set([...prev.preferences.selectedStores, ...STORE_CATALOG]));
      const detectedStore = knownStores.find((s) =>
        preparedEntry.sourceLabel.toLowerCase().includes(s.toLowerCase()) ||
        storeMatches(preparedEntry.sourceLabel, s)
      );

      const { purchaseIso } = resolveReceiptPurchaseIso(
        preparedEntry.scanType === 'receipt' ? preparedEntry.receiptDate : undefined,
        todayIso
      );
      const purchaseDateObj = new Date(`${purchaseIso}T12:00:00Z`);

      const addedInv: InventoryItem[] = preparedEntry.items.map((it, idx) => {
        const qty = Math.max(1, it.quantity || 1);
        const shelfDays = it.shelfLifeDays || 14;
        const exp = computeExpiresAt(shelfDays, purchaseDateObj);
        const cleanName = sanitizeProductName(it.name) || it.name.trim();
        const cleanAmount = sanitizeAmountLabel(it.amount || '', cleanName);
        const parsed = parsePackSpec(cleanAmount || cleanName);
        const baseItem: InventoryItem = repairInventoryItem({
          id: `inv-${Date.now()}-${idx}`,
          name: cleanName,
          quantity: qty,
          amount: normalizeAmountWithFillTag(cleanAmount, it.isOpened ? '¾ voll' : undefined, cleanName),
          category: it.category,
          status: statusFromExpiry(exp, todayIso),
          shelfLifeDays: shelfDays,
          expiresAt: exp,
          store: detectedStore,
          priceEur: it.priceEur > 0 ? it.priceEur : undefined,
          iconKey: resolveIngredientIconKey(cleanName),
          photoVerified: detectKnownBrands(cleanName).length === 0,
          addedAt: purchaseIso,
        });
        if (it.isOpened) {
          const suggestedAfterOpen = suggestShelfLifeAfterOpen(
            baseItem.name,
            baseItem.category,
            undefined,
            baseItem.storageLocation
          );
          const afterOpenDays = isShelfStableNonCriticalItem(baseItem)
            ? suggestedAfterOpen
            : (prev.preferences.defaultOpenShelfLifeDays ?? suggestedAfterOpen);
          const openExpCandidate = computeExpiresAt(afterOpenDays, purchaseDateObj);
          const openExp = openExpCandidate < exp ? openExpCandidate : exp;
          const sealedCount = Math.max(0, Math.floor(qty) - 1);
          return syncItemWithStock(
            baseItem,
            {
              packSize: parsed.packSize,
              packUnit: parsed.packUnit,
              sealedCount,
              openUnits: [
                {
                  id: `open-${Date.now()}-${idx}`,
                  fillPercent: 75,
                  remainingAmount:
                    parsed.packSize !== undefined ? Math.round(parsed.packSize * 0.75 * 100) / 100 : undefined,
                  unit: parsed.packUnit,
                  openedAt: purchaseIso,
                  expiresAt: openExp,
                },
              ],
              shelfLifeAfterOpenDays: afterOpenDays,
            },
            todayIso
          );
        }
        return baseItem;
      });

      const nextExpenses = [...prev.expenses];
      const nextReceipts = [...prev.receipts];
      const receiptTotalSum =
        preparedEntry.cookingTotalEur + preparedEntry.snacksTotalEur + preparedEntry.otherFoodTotalEur;
      if (preparedEntry.scanType === 'receipt' && (preparedEntry.items.length > 0 || receiptTotalSum > 0)) {
        nextReceipts.unshift({
          id: `rcpt-${Date.now()}`,
          sourceLabel: preparedEntry.sourceLabel,
          scannedAt: purchaseIso,
          cookingTotalEur: preparedEntry.cookingTotalEur,
          snacksTotalEur: preparedEntry.snacksTotalEur,
          otherFoodTotalEur: preparedEntry.otherFoodTotalEur,
          excludedNote: preparedEntry.excludedNote,
          items: preparedEntry.items.map((i) => ({
            name: i.name,
            quantity: i.quantity,
            amount: i.amount,
            priceEur: i.priceEur,
          })),
        });
        if (preparedEntry.cookingTotalEur > 0) {
          nextExpenses.unshift({
            id: `exp-c-${Date.now()}`,
            source: preparedEntry.sourceLabel,
            amountEur: preparedEntry.cookingTotalEur,
            budgetCategory: 'Kochen & Grundnahrungsmittel',
            note: 'Übernommen aus Bon-Scan',
            spentAt: purchaseIso,
          });
        }
        if (preparedEntry.snacksTotalEur > 0) {
          nextExpenses.unshift({
            id: `exp-s-${Date.now()}`,
            source: preparedEntry.sourceLabel,
            amountEur: preparedEntry.snacksTotalEur,
            budgetCategory: 'Snacks, Süßes & Getränke',
            note: 'Übernommen aus Bon-Scan',
            spentAt: purchaseIso,
          });
        }
        if (preparedEntry.otherFoodTotalEur > 0) {
          nextExpenses.unshift({
            id: `exp-o-${Date.now()}`,
            source: preparedEntry.sourceLabel,
            amountEur: preparedEntry.otherFoodTotalEur,
            budgetCategory: 'Auswärts / Bäcker / Sonstiges',
            note: 'Übernommen aus Bon-Scan',
            spentAt: purchaseIso,
          });
        }
      }

      const nextInventory = [...addedInv, ...prev.inventory];
      return {
        ...prev,
        inbox: nextInbox,
        inventory: nextInventory,
        mealPlan: refreshMealPlanWithLiveData(prev.mealPlan, {
          inventory: nextInventory,
          offers: prev.offers,
          preferences: prev.preferences,
          todayIso,
        }),
        expenses: nextExpenses,
        receipts: nextReceipts,
      };
    });
  }

  function handlePlanRecipe(recipe: RecipeCard) {
    if (serverMode) {
      void runServerMutation(() => api.planRecipe(recipe, todayIso)).catch(() => {});
      return;
    }
    const entry: PlannedRecipe = {
      id: `plan-${Date.now()}`,
      cookDate: todayIso,
      priority: 'normal',
      recipe,
    };
    setState((prev) => {
      const nextBase: AppState = {
        ...prev,
        plannedRecipes: [entry, ...prev.plannedRecipes],
        activeCookRecipeId: entry.id,
      };
      const learned = recordLocalTasteSignal(
        nextBase,
        {
          signalType: 'dish_planned',
          targetLabel: recipe.title,
          cuisine: recipe.cuisine,
        },
        todayIso
      );
      return { ...nextBase, ...learned };
    });
  }

  function handleReserveRecipe(
    recipe: RecipeCard,
    opts?: { preferredDateIso?: string; servings?: number }
  ) {
    setState((prev) => {
      const nextReserved = upsertReservedRecipe(prev.reservedRecipes ?? [], recipe, opts);
      saveStoredReservedRecipes(nextReserved);
      return {
        ...prev,
        reservedRecipes: nextReserved,
      };
    });
  }

  function handleUnreserveRecipe(idOrRecipeId: string) {
    setState((prev) => {
      const nextReserved = removeReservedRecipe(prev.reservedRecipes ?? [], idOrRecipeId);
      saveStoredReservedRecipes(nextReserved);
      return {
        ...prev,
        reservedRecipes: nextReserved,
      };
    });
  }

  function handleClearReservedRecipes() {
    saveStoredReservedRecipes([]);
    setState((prev) => ({
      ...prev,
      reservedRecipes: [],
    }));
  }

  function handleRestoreReservedRecipes(recipes: ReservedRecipe[]) {
    if (!Array.isArray(recipes) || recipes.length === 0) return;
    const cloned = recipes.map((r) => ({ ...r }));
    saveStoredReservedRecipes(cloned);
    setState((prev) => ({
      ...prev,
      reservedRecipes: cloned,
    }));
  }

  function pushCookingPrefHistory(label: string, snapshot?: Partial<CookingPrefSnapshot>) {
    const cur = stateRef.current;
    const entry: CookingPrefSnapshot = {
      label,
      preferredFoods: snapshot?.preferredFoods ?? [...(cur.preferences.preferredFoods ?? [])],
      dislikes: snapshot?.dislikes ?? (cur.preferences.dislikes ?? ''),
      reservedRecipes: snapshot?.reservedRecipes ?? [...(cur.reservedRecipes ?? [])],
    };
    setCookingPrefHistory((prev) => ({
      past: [entry, ...prev.past].slice(0, 30),
      future: [],
    }));
  }

  function handleToggleIngredientPreference(
    ingredientName: string,
    target: 'favorite' | 'dislike'
  ) {
    const cur = stateRef.current;
    const clean = ingredientName.trim();
    if (!clean) return;
    const prevPreferred = cur.preferences.preferredFoods ?? [];
    const prevDislikes = cur.preferences.dislikes ?? '';
    const next = toggleIngredientFoodPreference({
      ingredientName: clean,
      target,
      preferredFoods: prevPreferred,
      dislikes: prevDislikes,
    });
    const label =
      target === 'favorite'
        ? next.action === 'added'
          ? `♥ ${clean} favorisiert`
          : `${clean} aus Favoriten entfernt`
        : next.action === 'added'
          ? `⊘ ${clean} ausgeschlossen`
          : `${clean} wieder erlaubt`;
    pushCookingPrefHistory(label, {
      preferredFoods: [...prevPreferred],
      dislikes: prevDislikes,
    });
    setState((prev) => ({
      ...prev,
      preferences: {
        ...prev.preferences,
        preferredFoods: next.preferredFoods,
        dislikes: next.dislikes,
      },
    }));
    if (serverMode) {
      void runServerMutation(
        () =>
          api.patchPreferences({
            preferredFoods: next.preferredFoods,
            dislikes: next.dislikes,
          }),
        { refresh: false }
      ).catch(() => {});
    }
  }

  function handleUndoCookingPref() {
    const hist = cookingPrefHistoryRef.current;
    if (hist.past.length === 0) return;
    const [prevSnap, ...restPast] = hist.past;
    const cur = stateRef.current;
    const currentSnap: CookingPrefSnapshot = {
      label: prevSnap.label,
      preferredFoods: [...(cur.preferences.preferredFoods ?? [])],
      dislikes: cur.preferences.dislikes ?? '',
      reservedRecipes: [...(cur.reservedRecipes ?? [])],
    };
    setCookingPrefHistory({
      past: restPast,
      future: [currentSnap, ...hist.future].slice(0, 30),
    });
    saveStoredReservedRecipes(prevSnap.reservedRecipes);
    setState((prev) => ({
      ...prev,
      reservedRecipes: prevSnap.reservedRecipes,
      preferences: {
        ...prev.preferences,
        preferredFoods: prevSnap.preferredFoods,
        dislikes: prevSnap.dislikes,
      },
    }));
    if (serverMode) {
      void runServerMutation(
        () =>
          api.patchPreferences({
            preferredFoods: prevSnap.preferredFoods,
            dislikes: prevSnap.dislikes,
          }),
        { refresh: false }
      ).catch(() => {});
    }
  }

  function handleRedoCookingPref() {
    const hist = cookingPrefHistoryRef.current;
    if (hist.future.length === 0) return;
    const [nextSnap, ...restFuture] = hist.future;
    const cur = stateRef.current;
    const currentSnap: CookingPrefSnapshot = {
      label: nextSnap.label,
      preferredFoods: [...(cur.preferences.preferredFoods ?? [])],
      dislikes: cur.preferences.dislikes ?? '',
      reservedRecipes: [...(cur.reservedRecipes ?? [])],
    };
    setCookingPrefHistory({
      past: [currentSnap, ...hist.past].slice(0, 30),
      future: restFuture,
    });
    saveStoredReservedRecipes(nextSnap.reservedRecipes);
    setState((prev) => ({
      ...prev,
      reservedRecipes: nextSnap.reservedRecipes,
      preferences: {
        ...prev.preferences,
        preferredFoods: nextSnap.preferredFoods,
        dislikes: nextSnap.dislikes,
      },
    }));
    if (serverMode) {
      void runServerMutation(
        () =>
          api.patchPreferences({
            preferredFoods: nextSnap.preferredFoods,
            dislikes: nextSnap.dislikes,
          }),
        { refresh: false }
      ).catch(() => {});
    }
  }

  function handleMarkCooked(
    planned: PlannedRecipe,
    opts?: {
      servingsScale?: number;
      leftoverPortions?: number;
      leftoverStorage?: 'fridge' | 'freezer';
    }
  ) {
    if (serverMode) {
      void runServerMutation(() => api.markRecipeCooked(planned.id, opts)).catch(() => {});
      return;
    }
    const scale = opts?.servingsScale && Number.isFinite(opts.servingsScale) && opts.servingsScale > 0
      ? opts.servingsScale
      : 1;
    const leftoverCount = Math.max(0, Math.min(16, Math.round(opts?.leftoverPortions ?? 0)));
    const leftoverStorage = opts?.leftoverStorage === 'freezer' ? 'freezer' : 'fridge';
    const preSnapshot = stateRef.current;
    setLastCookUndo({
      recipeTitle: planned.recipe.title,
      inventory: preSnapshot.inventory,
      mealPlan: preSnapshot.mealPlan,
      plannedRecipes: preSnapshot.plannedRecipes,
      activeCookRecipeId: preSnapshot.activeCookRecipeId,
      cookedComponents: preSnapshot.cookedComponents,
      savingsLog: preSnapshot.savingsLog ?? [],
      cookedRecipes: preSnapshot.cookedRecipes,
      checkedCookSteps: preSnapshot.checkedCookSteps,
    });
    setState((prev) => {
      const consumed = applyMultiServingConsumption(prev.inventory, {
        ingredients: planned.recipe.ingredients,
        usedIngredients: planned.recipe.usedIngredients,
        baseServings: Math.max(1, planned.recipe.servings || 1),
        servingsScale: scale,
        todayIso,
      });
      const deducted = consumed.deductedItems;
      const rescuedEur = consumed.rescuedEur;
      const nextInventory = consumed.nextInventory;

      const autoSavingsEntry: SavingsEntry | null =
        rescuedEur >= 0.5
          ? {
              id: `sav-rescue-${Date.now()}`,
              kind: 'rescued_food',
              amountEur: Math.round(rescuedEur * 100) / 100,
              label: `Gerettet: ${planned.recipe.title}`,
              dateIso: todayIso,
            }
          : prev.preferences.eatingOutBaselineEur && prev.preferences.eatingOutBaselineEur > 4
            ? {
                id: `sav-cook-${Date.now()}`,
                kind: 'home_cooked',
                amountEur:
                  Math.round(
                    Math.max(
                      2,
                      (prev.preferences.eatingOutBaselineEur ?? 12.5) -
                        Math.max(0, planned.recipe.estimatedExtraCostEur) -
                        3.5
                    ) * 100
                  ) / 100,
                label: `Selbst gekocht: ${planned.recipe.title}`,
                dateIso: todayIso,
              }
            : null;

      const newComponent: CookedComponent | null =
        leftoverCount > 0
          ? {
              id: `comp-cook-${Date.now()}`,
              name: `${planned.recipe.title} (Rest)`,
              kind: 'meal',
              portionsTotal: leftoverCount,
              portionsRemaining: leftoverCount,
              volumePerPortionMl: 350,
              containerVolumeMl: 700,
              containerCount: Math.max(1, Math.ceil(leftoverCount / 2)),
              storage: leftoverStorage,
              cookedAt: todayIso,
              expiresAt: computeExpiresAt(
                leftoverStorage === 'freezer' ? 60 : 3,
                new Date(`${todayIso}T12:00:00Z`)
              ),
              suggestedBases: [],
              notes: `Batch-Rest aus ${planned.recipe.title}`,
            }
          : null;

      const remainingPlanned = prev.plannedRecipes.filter((p) => p.id !== planned.id);
      const nextBase: AppState = {
        ...prev,
        inventory: nextInventory,
        mealPlan: refreshMealPlanWithLiveData(prev.mealPlan, {
          inventory: nextInventory,
          offers: prev.offers,
          preferences: prev.preferences,
          todayIso,
        }),
        plannedRecipes: remainingPlanned,
        activeCookRecipeId: remainingPlanned[0]?.id ?? null,
        cookedComponents: newComponent ? [newComponent, ...prev.cookedComponents] : prev.cookedComponents,
        savingsLog: autoSavingsEntry ? [autoSavingsEntry, ...(prev.savingsLog ?? [])] : (prev.savingsLog ?? []),
        cookedRecipes: [
          {
            id: `cook-${Date.now()}`,
            cookedAt: todayIso,
            recipe: planned.recipe,
            deductedItems: deducted,
          },
          ...prev.cookedRecipes,
        ],
      };
      const learned = recordLocalTasteSignal(
        nextBase,
        {
          signalType: 'dish_cooked',
          targetLabel: planned.recipe.title,
          cuisine: planned.recipe.cuisine,
          prepMinutes: planned.recipe.prepMinutes || parsePrepMinutesClient(planned.recipe.prepTime),
        },
        todayIso
      );
      return { ...nextBase, ...learned };
    });
  }

  function handleUndoLastCook() {
    if (!lastCookUndo) return;
    const snap = lastCookUndo;
    setLastCookUndo(null);
    skipMealPlanHistoryRef.current = true;
    setState((prev) => ({
      ...prev,
      inventory: snap.inventory,
      mealPlan: snap.mealPlan,
      plannedRecipes: snap.plannedRecipes,
      activeCookRecipeId: snap.activeCookRecipeId,
      cookedComponents: snap.cookedComponents,
      savingsLog: snap.savingsLog,
      cookedRecipes: snap.cookedRecipes,
      checkedCookSteps: snap.checkedCookSteps,
    }));
  }

  function handleMarkPlannedSlotCooked(slot: PlannedMealSlot, targetServings: number) {
    const cleanServings = Math.max(1, Math.min(12, Math.round(targetServings || slot.servings || 1)));
    const prevSnapshot = stateRef.current;
    const slotIngredients = (slot.ingredientDetails ?? []).map((d) => ({
      name: d.name,
      amount: d.amount,
    }));
    const consumed = applyMultiServingConsumption(prevSnapshot.inventory, {
      ingredients: slotIngredients,
      usedIngredients: slot.usedFromPantry,
      baseServings: Math.max(1, slot.servings || 1),
      targetServings: cleanServings,
      todayIso,
    });

    const nextInventory = consumed.nextInventory;
    const rescuedEur = consumed.rescuedEur;
    const autoSavingsEntry: SavingsEntry | null =
      rescuedEur >= 0.5
        ? {
            id: `sav-slot-rescue-${Date.now()}`,
            kind: 'rescued_food',
            amountEur: rescuedEur,
            label: `Gerettet (${cleanServings} P.): ${slot.title}`,
            dateIso: todayIso,
          }
        : prevSnapshot.preferences.eatingOutBaselineEur && prevSnapshot.preferences.eatingOutBaselineEur > 4
          ? {
              id: `sav-slot-cook-${Date.now()}`,
              kind: 'home_cooked',
              amountEur:
                Math.round(
                  Math.max(
                    2,
                    ((prevSnapshot.preferences.eatingOutBaselineEur ?? 12.5) -
                      Math.max(0, slot.estimatedCostEur) -
                      3.5) *
                      Math.max(1, cleanServings * 0.7)
                  ) * 100
                ) / 100,
              label: `Selbst gekocht (${cleanServings} P.): ${slot.title}`,
              dateIso: todayIso,
            }
          : null;

    const syntheticCard: RecipeCard = {
      id: `slot-cooked-${slot.id}`,
      title: slot.title,
      cuisine: prevSnapshot.preferences.cuisines[0] ?? 'Alltag',
      prepTime: slot.prepTime || `${slot.prepMinutes || 20} Min.`,
      prepMinutes: slot.prepMinutes || 20,
      servings: cleanServings,
      estimatedExtraCostEur: slot.estimatedCostEur,
      dietTags: ['Alles (ausgewogen & günstig)'],
      mealTypes: [slot.slotType === 'breakfast' ? 'breakfast' : slot.slotType === 'snack' ? 'snack' : 'dinner'],
      summary: slot.whyGoodForSlot,
      ingredients: (slot.ingredientDetails ?? []).map((d) => ({
        name: d.name,
        amount: d.amount || '',
        amountNoScale: d.amount || '',
        status:
          d.status === 'vorrat'
            ? ('vorrat' as const)
            : d.status === 'ersetzt'
              ? ('ersetzt' as const)
              : d.status === 'optional'
                ? ('optional_weggelassen' as const)
                : ('fehlt' as const),
      })),
      steps: slot.steps ?? [],
      usedIngredients: slot.usedFromPantry,
      missingIngredients: slot.buyItems,
      requiredEquipment: [],
      equipmentNotes: '',
      sourceTitle: slot.sourceTitle ?? 'Wochenplan',
      sourceUrl: slot.sourceUrl ?? '',
    };

    const isMealPrepSlot = slot.storeHint === 'Vorrat (Meal-Prep)';
    let nextCookedComponents = prevSnapshot.cookedComponents;
    const componentMutations: Array<() => Promise<unknown>> = [];
    if (isMealPrepSlot && prevSnapshot.cookedComponents.length > 0) {
      let remainingToDeduct = cleanServings;
      const normalizedTitle = slot.title.toLowerCase();
      nextCookedComponents = prevSnapshot.cookedComponents.flatMap((comp) => {
        if (remainingToDeduct <= 0) return [comp];
        const compName = comp.name.toLowerCase();
        if (normalizedTitle.startsWith(compName) || normalizedTitle.includes(compName)) {
          const take = Math.min(comp.portionsRemaining, remainingToDeduct);
          remainingToDeduct -= take;
          const left = comp.portionsRemaining - take;
          if (left <= 0) {
            if (/^\d+$/.test(comp.id)) {
              componentMutations.push(() => api.deleteCookedComponent(comp.id));
            }
            return [];
          }
          if (/^\d+$/.test(comp.id)) {
            componentMutations.push(() => api.patchCookedComponent(comp.id, { portionsRemaining: left }));
          }
          return [{ ...comp, portionsRemaining: left }];
        }
        return [comp];
      });
    }

    const nextSavingsLog = autoSavingsEntry
      ? [autoSavingsEntry, ...(prevSnapshot.savingsLog ?? [])]
      : (prevSnapshot.savingsLog ?? []);

    setState((prev) => {
      const nextBase: AppState = {
        ...prev,
        inventory: nextInventory,
        cookedComponents: nextCookedComponents,
        mealPlan: refreshMealPlanWithLiveData(prev.mealPlan, {
          inventory: nextInventory,
          offers: prev.offers,
          preferences: prev.preferences,
          todayIso,
        }),
        savingsLog: nextSavingsLog,
        cookedRecipes: [
          {
            id: `cook-slot-${Date.now()}`,
            cookedAt: todayIso,
            recipe: syntheticCard,
            deductedItems: consumed.deductedItems,
          },
          ...prev.cookedRecipes,
        ],
      };

      const learned = recordLocalTasteSignal(
        nextBase,
        {
          signalType: 'dish_cooked',
          targetLabel: slot.title,
          cuisine: syntheticCard.cuisine,
          prepMinutes: slot.prepMinutes || 20,
        },
        todayIso
      );
      return { ...nextBase, ...learned };
    });

    if (serverMode) {
      const extraTasks: Array<() => Promise<unknown>> = [...componentMutations];
      if (autoSavingsEntry) {
        extraTasks.push(() => api.patchPreferences({ savingsLog: nextSavingsLog }));
      }
      extraTasks.push(() =>
        api.recordTasteSignal({
          signalType: 'dish_cooked',
          targetLabel: slot.title,
          cuisine: syntheticCard.cuisine,
          prepMinutes: slot.prepMinutes || 20,
        })
      );
      syncInventoryDiffToServer(prevSnapshot.inventory, nextInventory, extraTasks);
    }
  }

  function handleToggleShopping(id: string) {
    const target = stateRef.current.shoppingList.find((s) => s.id === id);
    const nextChecked = target ? !target.checked : true;
    setState((prev) => ({
      ...prev,
      shoppingList: prev.shoppingList.map((s) => (s.id === id ? { ...s, checked: nextChecked } : s)),
    }));
    if (target) {
      showActionToast(
        nextChecked
          ? `„${target.item}“ abgehakt ✓`
          : `„${target.item}“ wieder offen.`,
        { tone: nextChecked ? 'success' : 'info' }
      );
    }
    if (serverMode) {
      void runServerMutation(() => api.patchShoppingItem(id, nextChecked), {
        refresh: false,
        onNetworkUnavailable: () =>
          enqueueOfflineMutation({
            kind: 'toggle_shopping',
            payload: { id, checked: nextChecked },
          }),
      }).catch(() => {});
    }
  }

  function handleClearCheckedShopping() {
    const removedCount = stateRef.current.shoppingList.filter((s) => s.checked).length;
    if (removedCount === 0) {
      showActionToast('Keine abgehakten Artikel zum Entfernen.', { tone: 'info' });
      return;
    }
    setState((prev) => ({
      ...prev,
      shoppingList: prev.shoppingList.filter((s) => !s.checked),
    }));
    showActionToast(
      removedCount === 1
        ? '1 abgehakter Artikel entfernt.'
        : `${removedCount} abgehakte Artikel entfernt.`,
      { tone: 'info' }
    );
    if (serverMode) {
      void runServerMutation(() => api.clearCheckedShopping(), {
        onNetworkUnavailable: () =>
          enqueueOfflineMutation({
            kind: 'clear_checked_shopping',
            payload: {},
          }),
      }).catch(() => {});
    }
  }

  function handleSwapShoppingOffer(itemId: string, offer: WeeklyOffer) {
    setState((prev) => {
      const target = prev.shoppingList.find((s) => s.id === itemId);
      const refPrice =
        target && typeof target.offerPrice === 'number' && target.offerPrice > offer.price
          ? target.offerPrice
          : offer.originalPrice && offer.originalPrice > offer.price
            ? offer.originalPrice
            : undefined;
      const savedDelta =
        refPrice && refPrice > offer.price ? Math.round((refPrice - offer.price) * 100) / 100 : 0;
      const swapSaving: SavingsEntry | null =
        savedDelta >= 0.05 && target
          ? {
              id: `sav-swap-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              kind: 'basket_swap',
              amountEur: savedDelta,
              store: offer.store,
              label: `Spar-Wechsel: ${target.item} → ${offer.store}`,
              dateIso: todayIso,
            }
          : null;

      return {
        ...prev,
        shoppingList: prev.shoppingList.map((s) =>
          s.id === itemId
            ? {
                ...s,
                store: offer.store,
                offerStore: offer.store,
                offerPrice: offer.price,
                iconKey: offer.iconKey || s.iconKey || resolveIngredientIconKey(s.item),
                imageUrl: offer.imageUrl || s.imageUrl,
              }
            : s
        ),
        savingsLog: swapSaving ? [swapSaving, ...(prev.savingsLog ?? [])] : (prev.savingsLog ?? []),
        replanNotice: `Auf ${offer.store} (${offer.price.toFixed(2).replace('.', ',')} €) umgestellt.`,
      };
    });
    if (serverMode) {
      void runServerMutation(() =>
        api.updateShoppingItemOffer(itemId, {
          store: offer.store,
          offerStore: offer.store,
          offerProduct: offer.product,
          offerPrice: offer.price,
        })
      ).catch(() => {});
    }
  }

  function handleAutoFindItemPhoto(item: InventoryItem) {
    if (serverMode) return;
    const privacy = stateRef.current.preferences.privacy;
    void autoAssociatePhotoForProduct(item.name, {
      ean: item.barcode,
      category: item.category,
      amount: item.amount,
      localOnlyStrict: Boolean(privacy?.localOnlyStrict),
      excludeExternalImageEnrichment: Boolean(privacy?.excludeExternalImageEnrichment),
      existingOffers: stateRef.current.offers,
    }).then((found) => {
      if (!found.imageUrl) return;
      setState((prev) => ({
        ...prev,
        inventory: prev.inventory.map((it) => {
          if (it.id !== item.id) return it;
          const alreadyReal = Boolean(
            it.customImageDataUrl && !it.customImageDataUrl.startsWith('/product-photos/')
          );
          if (alreadyReal) return it;
          return {
            ...it,
            customImageDataUrl: found.imageUrl,
            barcode: found.ean || it.barcode,
            iconKey: found.iconKey || it.iconKey,
            photoVerified: found.photoVerified || it.photoVerified,
          };
        }),
      }));
    });
  }

  async function handleEnrichImages(
    scope: 'offers' | 'inventory' | 'all',
    opts?: { forceRefresh?: boolean; allowExternalOverride?: boolean }
  ): Promise<string> {
    if (opts?.forceRefresh) {
      setPhotoReloadNonce((n) => n + 1);
    }
    if (!serverMode) {
      const privacy = stateRef.current.preferences.privacy;
      const clientOpts = {
        localOnlyStrict: opts?.allowExternalOverride ? false : Boolean(privacy?.localOnlyStrict),
        excludeExternalImageEnrichment: opts?.allowExternalOverride
          ? false
          : Boolean(privacy?.excludeExternalImageEnrichment),
        existingOffers: stateRef.current.offers,
        forceRefresh: Boolean(opts?.forceRefresh),
      };
      const msgs: string[] = [];
      if (scope === 'offers' || scope === 'all') {
        const offerRes = await enrichOffersPhotosClient(stateRef.current.offers, {
          ...clientOpts,
          limit: 60,
        });
        if (offerRes.realUpdatedCount > 0) {
          setState((prev) => ({ ...prev, offers: offerRes.updatedOffers }));
        }
        msgs.push(offerRes.message);
      }
      if (scope === 'inventory' || scope === 'all') {
        const invRes = await enrichInventoryPhotosClient(stateRef.current.inventory, clientOpts);
        if (invRes.realUpdatedCount > 0 || invRes.studioAssignedCount > 0) {
          setState((prev) => ({ ...prev, inventory: invRes.updatedItems }));
        }
        msgs.push(invRes.message);
      }
      setPhotoReloadNonce((n) => n + 1);
      return msgs.join(' ');
    }
    const res = await api.enrichImages(scope, 160);
    await refreshServerState();
    setPhotoReloadNonce((n) => n + 1);
    const totalUpdated = (res.offersUpdated || 0) + (res.inventoryUpdated || 0);
    if (totalUpdated === 0) {
      return `Geprüft (${res.attempted}) — keine weiteren eindeutigen Produktfotos gefunden.`;
    }
    return `${totalUpdated} eindeutige(s) Produktfoto(s) geladen (${res.offersUpdated} Angebote, ${res.inventoryUpdated} Vorrat).`;
  }

  async function handleEnableExternalPhotosAndEnrich(
    scope: 'offers' | 'inventory' | 'all'
  ): Promise<string> {
    const curPrivacy = stateRef.current.preferences.privacy ?? DEFAULT_PRIVACY_PREFERENCES;
    const nextPrivacy = {
      ...curPrivacy,
      localOnlyStrict: false,
      excludeExternalImageEnrichment: false,
    };
    const nextPhotoMode: PhotoMode =
      stateRef.current.preferences.photoMode === 'icons_only'
        ? 'all'
        : stateRef.current.preferences.photoMode ?? 'all';
    handleUpdatePreferences({ privacy: nextPrivacy, photoMode: nextPhotoMode });
    return handleEnrichImages(scope, { forceRefresh: true, allowExternalOverride: true });
  }

  async function handleReloadSingleOfferPhoto(offerId: string): Promise<string> {
    const target = stateRef.current.offers.find((o) => o.id === offerId);
    if (!target) return 'Angebot nicht gefunden.';
    if (serverMode) {
      setPhotoReloadNonce((n) => n + 1);
      await api.enrichImages('offers', 40);
      await refreshServerState();
      return `Bild für „${target.product}“ neu geprüft.`;
    }
    const privacy = stateRef.current.preferences.privacy;
    const res = await reloadSingleOfferPhotoClient(target, {
      localOnlyStrict: Boolean(privacy?.localOnlyStrict),
      excludeExternalImageEnrichment: Boolean(privacy?.excludeExternalImageEnrichment),
      existingOffers: stateRef.current.offers,
      forceRefresh: true,
    });
    setState((prev) => ({
      ...prev,
      offers: prev.offers.map((o) => (o.id === offerId ? res.offer : o)),
    }));
    setPhotoReloadNonce((n) => n + 1);
    return res.foundReal
      ? `Echtes Produktfoto für „${target.product}“ geladen.`
      : `Kein eindeutiges Echtfoto für „${target.product}“ gefunden.`;
  }

  async function handleFetchPhotoCandidates(
    itemId: string,
    query: string,
    packaging: PackagingKind,
    ean = ''
  ): Promise<PhotoCandidate[]> {
    if (!serverMode) {
      const privacy = stateRef.current.preferences.privacy;
      const item = stateRef.current.inventory.find((i) => i.id === itemId);
      return searchClientPhotoCandidates(query, {
        packaging,
        ean: ean || item?.barcode,
        category: item?.category,
        localOnlyStrict: false,
        excludeExternalImageEnrichment: Boolean(privacy?.excludeExternalImageEnrichment),
        existingOffers: stateRef.current.offers,
      });
    }
    const res = await api.getInventoryPhotoCandidates(itemId, query, packaging, ean);
    const nonFoodAllowed =
      isNonFoodLightingOrHardwareText(query) || isNonFoodDrugstoreOrPetText(query);
    const mapped: PhotoCandidate[] = (res.candidates || [])
      .filter((c) => {
        const title = c.title || '';
        const imgUrl = c.image_url || '';
        if (nonFoodAllowed) return true;
        return !isNonFoodLightingOrHardwareText(`${title} ${imgUrl}`) && !isNonFoodDrugstoreOrPetText(title);
      })
      .map((c, idx) => {
        const title = c.title || query;
        const pkgKind = c.packaging_kind || c.actual_container || '';
        const pkgLabel = c.packaging_label || getPackagingLabel(pkgKind);
        return {
          id: `srv-cand-${idx}-${c.source || 'src'}`,
          title,
          brand: c.brand || '',
          packaging: pkgLabel || pkgKind,
          packagingLabel: pkgLabel,
          quantity: c.quantity || '',
          iconKey: resolveIngredientIconKey(title),
          imageUrl: c.image_url || undefined,
          previewUrl: c.preview_url || undefined,
          source: c.source || 'openfoodfacts',
          ean: c.ean || undefined,
          score: typeof c.score === 'number' ? c.score : 0,
          brandConflict: Boolean(c.brand_conflict),
          containerConflict: Boolean(c.container_conflict),
          autoVerify: Boolean(c.auto_verify),
          reasons: Array.isArray(c.reasons) ? c.reasons : [],
        };
      });
    const seenUrls = new Set(mapped.map((m) => m.imageUrl).filter(Boolean));
    for (const studio of findMatchingStudioPhotos(query, 4)) {
      if (seenUrls.has(studio.imageUrl)) continue;
      seenUrls.add(studio.imageUrl);
      mapped.push({
        id: `studio-${studio.stem}`,
        title: studio.label,
        brand: 'Studio-Foto',
        packaging: 'Studio',
        packagingLabel: 'Studio-Foto',
        quantity: '',
        iconKey: studio.iconKey,
        imageUrl: studio.imageUrl,
        previewUrl: studio.imageUrl,
        source: 'studio',
        score: 0.56,
        brandConflict: false,
        containerConflict: false,
        autoVerify: false,
        reasons: [],
      });
    }
    return mapped;
  }

  async function handlePickPhotoCandidate(itemId: string, imageUrl: string): Promise<string> {
    if (serverMode) {
      const res = await api.pickInventoryPhoto(itemId, imageUrl);
      await refreshServerState();
      setPhotoReloadNonce((n) => n + 1);
      return res.customImageDataUrl;
    }
    const item = stateRef.current.inventory.find((i) => i.id === itemId);
    if (item) {
      upsertLocalCatalogEntry({
        ean: item.barcode,
        name: item.name,
        quantityLabel: item.amount,
        category: item.category,
        store: item.store,
        defaultShelfLifeDays: item.shelfLifeDays,
        imageUrl,
        imageSource: 'manual',
        verified: true,
      });
    }
    setState((prev) => ({
      ...prev,
      inventory: prev.inventory.map((it) =>
        it.id === itemId ? { ...it, customImageDataUrl: imageUrl, photoVerified: true } : it
      ),
    }));
    setPhotoReloadNonce((n) => n + 1);
    return imageUrl;
  }

  async function handleUploadInventoryPhoto(itemId: string, file: File): Promise<string> {
    if (serverMode) {
      const res = await api.uploadInventoryPhoto(itemId, file);
      await refreshServerState();
      setPhotoReloadNonce((n) => n + 1);
      return res.customImageDataUrl;
    }
    const dataUrl = await readFileAsDataUrl(file);
    const item = stateRef.current.inventory.find((i) => i.id === itemId);
    if (item) {
      upsertLocalCatalogEntry({
        ean: item.barcode,
        name: item.name,
        quantityLabel: item.amount,
        category: item.category,
        store: item.store,
        defaultShelfLifeDays: item.shelfLifeDays,
        imageUrl: dataUrl,
        imageSource: 'manual',
        verified: true,
      });
    }
    setState((prev) => ({
      ...prev,
      inventory: prev.inventory.map((it) =>
        it.id === itemId ? { ...it, customImageDataUrl: dataUrl, photoVerified: true } : it
      ),
    }));
    setPhotoReloadNonce((n) => n + 1);
    return dataUrl;
  }

  async function handleClearInventoryPhoto(itemId: string): Promise<void> {
    if (serverMode) {
      await api.clearInventoryPhoto(itemId);
      await refreshServerState();
      setPhotoReloadNonce((n) => n + 1);
      return;
    }
    setState((prev) => ({
      ...prev,
      inventory: prev.inventory.map((it) =>
        it.id === itemId ? { ...it, customImageDataUrl: undefined, photoVerified: false } : it
      ),
    }));
    setPhotoReloadNonce((n) => n + 1);
  }

  const handleLookupBarcodeServer = useCallback(async (ean: string): Promise<BarcodeLookupResult> => {
    return api.lookupBarcode(ean);
  }, []);

  const handleLookupBarcodePreview = useCallback(async (ean: string): Promise<BarcodeLookupResult> => {
    const localHit = lookupLocalBarcode(ean);
    if (localHit.found) return localHit;
    if (stateRef.current.preferences.privacy?.localOnlyStrict) {
      return localHit;
    }
    try {
      return await api.lookupBarcode(ean);
    } catch {
      return localHit;
    }
  }, []);

  const handleListCatalogServer = useCallback(async (query: string): Promise<CatalogEntry[]> => {
    if (!serverMode) return searchLocalCatalog(query);
    const res = await api.listCatalog(query, 150);
    return res.entries || [];
  }, [serverMode]);

  const handleUploadCatalogPhotoServer = useCallback(async (entryId: string, file: File): Promise<CatalogEntry> => {
    if (serverMode) {
      const res = await api.uploadCatalogPhoto(entryId, file);
      return res.entry;
    }
    const dataUrl = await readFileAsDataUrl(file);
    const existing = searchLocalCatalog('').find((e) => e.id === entryId);
    if (!existing) throw new Error('Katalogeintrag nicht gefunden.');
    return upsertLocalCatalogEntry({
      ean: existing.ean,
      name: existing.name,
      brand: existing.brand,
      quantityLabel: existing.quantityLabel,
      category: existing.category,
      packaging: existing.packaging,
      store: existing.store,
      defaultShelfLifeDays: existing.defaultShelfLifeDays,
      imageUrl: dataUrl,
      imageSource: 'manual',
      verified: true,
    });
  }, [serverMode]);

  const handleDeleteCatalogEntryServer = useCallback(async (entryId: string): Promise<void> => {
    if (serverMode) {
      await api.deleteCatalogEntry(entryId);
      return;
    }
    deleteLocalCatalogEntry(entryId);
  }, [serverMode]);

  function applyBarcodeQuickInventoryAction(payload: BarcodeConfirmPayload): boolean {
    if (!payload.existingItemId || (payload.quickAction !== 'consume_one' && payload.quickAction !== 'open_pack')) {
      return false;
    }
    const targetId = payload.existingItemId;
    if (payload.quickAction === 'consume_one') {
      handleUpdateInventoryItems((prev) =>
        prev.flatMap((it) => {
          if (it.id !== targetId) return [it];
          const next = consumeOnePieceOrUnit(it, todayIso);
          return next ? [next] : [];
        })
      );
      return true;
    }
    handleUpdateInventoryItems((prev) =>
      prev.map((it) => {
        if (it.id !== targetId) return it;
        const m = computeStockMetrics(it);
        const suggestedOpen = suggestShelfLifeAfterOpen(it.name, it.category, undefined, it.storageLocation);
        const afterOpenDays = isShelfStableNonCriticalItem(it)
          ? Math.max(m.stock.shelfLifeAfterOpenDays ?? 0, suggestedOpen)
          : (m.stock.shelfLifeAfterOpenDays ?? (suggestedOpen || 4));
        return openSealedPack(it, todayIso, {
          initialFillPercent: m.sealedCount > 0 ? 100 : undefined,
          shelfLifeAfterOpenDays: afterOpenDays,
        });
      })
    );
    return true;
  }

  async function handleAddFromBarcodeServer(payload: BarcodeConfirmPayload): Promise<void> {
    if (applyBarcodeQuickInventoryAction(payload)) return;
    const cleanPayloadName = sanitizeProductName(payload.name) || payload.name.trim();
    const cleanQtyLabel = sanitizeAmountLabel(payload.quantityLabel || '', cleanPayloadName);
    const fixedCategory =
      payload.category === 'Frisch & Gemüse' &&
      /\b(?:mozzarella|käse|gouda|bacon|schinken|speck|milch|joghurt|quark)\b/i.test(cleanPayloadName)
        ? 'Kühlung (Milch/Fleisch/Tofu)'
        : /\b(?:joghurt\s*eis|joghurteis|fruchteis|milcheis|speiseeis|eiscreme)\b/i.test(cleanPayloadName)
          ? 'Tiefkühl'
          : payload.category;
    const saved = await api.upsertCatalogEntry({
      ean: payload.ean,
      name: cleanPayloadName,
      brand: payload.brand,
      quantityLabel: cleanQtyLabel,
      category: fixedCategory,
      store: payload.store,
      defaultShelfLifeDays: payload.shelfLifeDays,
      imageUrl: payload.uploadedFile ? '' : payload.imageUrl,
      imageSource: payload.imageSource || 'barcode',
      verified: true,
    });
    if (payload.uploadedFile) {
      await api.uploadCatalogPhoto(saved.entry.id, payload.uploadedFile);
    }
    const expiresAt = computeExpiresAt(payload.shelfLifeDays, new Date(`${todayIso}T12:00:00Z`));
    await api.createInventoryItem({
      name: cleanPayloadName,
      quantity: 1,
      amount: normalizeAmountWithFillTag(cleanQtyLabel),
      category: fixedCategory,
      status: statusFromExpiry(expiresAt, todayIso),
      shelfLifeDays: payload.shelfLifeDays,
      expiresAt,
      storageLocation: payload.storageLocation || undefined,
      store: payload.store || undefined,
      barcode: payload.ean,
    });
    await refreshServerState();
  }

  async function handleAddFromBarcodeLocal(payload: BarcodeConfirmPayload): Promise<void> {
    if (applyBarcodeQuickInventoryAction(payload)) return;
    const savedImg = payload.uploadedFile ? await readFileAsDataUrl(payload.uploadedFile) : payload.imageUrl;
    const cleanPayloadName = sanitizeProductName(payload.name) || payload.name.trim();
    const cleanQtyLabel = sanitizeAmountLabel(payload.quantityLabel || '', cleanPayloadName);
    const entry = upsertLocalCatalogEntry({
      ean: payload.ean,
      name: cleanPayloadName,
      brand: payload.brand,
      quantityLabel: cleanQtyLabel,
      category: payload.category,
      store: payload.store,
      defaultShelfLifeDays: payload.shelfLifeDays,
      imageUrl: savedImg || undefined,
      imageSource: payload.imageSource || 'barcode',
      verified: true,
    });
    const days = Math.max(1, payload.shelfLifeDays || 14);
    const expiresAt = computeExpiresAt(days, new Date(`${todayIso}T12:00:00Z`));
    const created: InventoryItem = {
      id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: entry.name,
      quantity: 1,
      amount: normalizeAmountWithFillTag(entry.quantityLabel || '', undefined, entry.name),
      category: entry.category,
      status: statusFromExpiry(expiresAt, todayIso),
      shelfLifeDays: days,
      expiresAt,
      iconKey: entry.iconKey,
      customImageDataUrl: entry.imageUrl || undefined,
      photoVerified: true,
      addedAt: todayIso,
      store: entry.store || undefined,
      storageLocation: payload.storageLocation || undefined,
      barcode: entry.ean || undefined,
    };
    handleUpdateInventoryItems((prev) => [created, ...prev]);
  }

  function handleConsumeOneFromHome(item: InventoryItem) {
    handleUpdateInventoryItems((prev) =>
      prev.flatMap((it) => {
        if (it.id !== item.id) return [it];
        const next = consumeOnePieceOrUnit(it, todayIso);
        return next ? [next] : [];
      })
    );
  }

  function handleChangeDisplay(display: DisplayPreferences) {
    setState((prev) => ({
      ...prev,
      preferences: { ...prev.preferences, display },
    }));
    if (serverMode) {
      void runServerMutation(() => api.patchPreferences({ display }), { refresh: false }).catch(() => {});
    }
  }

  async function handleSaveCalendarDay(entry: CalendarDayEntry) {
    const prev = stateRef.current;
    const nextCalendarDays = [
      ...prev.calendarDays.filter((d) => d.dateIso !== entry.dateIso),
      entry,
    ].sort((a, b) => a.dateIso.localeCompare(b.dateIso));

    let nextMealPlan: MealPlan | null = null;
    const planDayIdx = prev.mealPlan.days.findIndex((d) => d.dateIso === entry.dateIso);
    if (planDayIdx >= 0) {
      const planDay = prev.mealPlan.days[planDayIdx];
      const disabledSet = new Set(
        resolveDayDisabledSlotIds(entry.dateIso, prev.preferences.workSchedule, entry)
      );
      if (entry.skipStorageConsumption || entry.dayMode === 'away' || entry.dayMode === 'eating_out') {
        const clearedDay = recomputeDayFromSlots({
          ...planDay,
          slots: [],
          disabledSlotIds: entry.disabledSlotIds,
        });
        const updatedDays = prev.mealPlan.days.map((d, idx) =>
          idx === planDayIdx
            ? {
                ...clearedDay,
                note:
                  entry.note ||
                  (entry.dayMode === 'eating_out' ? 'Auswärts geplant' : 'Kein Kochen geplant'),
              }
            : d
        );
        nextMealPlan = refreshMealPlanWithLiveData(
          { ...prev.mealPlan, days: updatedDays },
          {
            inventory: prev.inventory,
            offers: prev.offers,
            preferences: prev.preferences,
            todayIso,
          }
        );
      } else if (entry.disabledSlotIds !== undefined && Array.isArray(planDay.slots)) {
        const filteredSlots = planDay.slots.filter((s) => !disabledSet.has(s.slotId));
        if (
          filteredSlots.length !== planDay.slots.length ||
          JSON.stringify(planDay.disabledSlotIds ?? []) !== JSON.stringify(entry.disabledSlotIds)
        ) {
          const updatedDay = recomputeDayFromSlots({
            ...planDay,
            slots: filteredSlots,
            disabledSlotIds: entry.disabledSlotIds,
          });
          const updatedDays = prev.mealPlan.days.map((d, idx) =>
            idx === planDayIdx ? updatedDay : d
          );
          nextMealPlan = refreshMealPlanWithLiveData(
            { ...prev.mealPlan, days: updatedDays },
            {
              inventory: prev.inventory,
              offers: prev.offers,
              preferences: prev.preferences,
              todayIso,
            }
          );
        }
      }
    }

    setState((cur) => ({
      ...cur,
      calendarDays: nextCalendarDays,
      ...(nextMealPlan ? { mealPlan: nextMealPlan } : {}),
    }));
    if (serverMode) {
      await runServerMutation(async () => {
        await api.upsertCalendarDay(entry.dateIso, entry);
        if (nextMealPlan) {
          await api.saveMealPlan(nextMealPlan);
        }
      });
    }
  }

  async function handleDeleteCalendarDay(dateIso: string) {
    setState((prev) => ({
      ...prev,
      calendarDays: prev.calendarDays.filter((d) => d.dateIso !== dateIso),
    }));
    if (serverMode) {
      await runServerMutation(() => api.deleteCalendarDay(dateIso));
    }
  }

  async function handleCreateCookedComponent(payload: Omit<CookedComponent, 'id'>) {
    if (serverMode) {
      await runServerMutation(() => api.createCookedComponent(payload));
      return;
    }
    const created: CookedComponent = { ...payload, id: `comp-${Date.now()}` };
    setState((prev) => ({
      ...prev,
      cookedComponents: [created, ...prev.cookedComponents],
    }));
  }

  async function handleUpdateCookedComponent(
    id: string,
    patch: Partial<Pick<CookedComponent, 'portionsRemaining' | 'containerCount' | 'storage' | 'expiresAt' | 'notes'>>
  ) {
    setState((prev) => ({
      ...prev,
      cookedComponents: prev.cookedComponents.flatMap((c) => {
        if (c.id !== id) return [c];
        const next = { ...c, ...patch };
        return next.portionsRemaining <= 0 ? [] : [next];
      }),
    }));
    if (serverMode) {
      await runServerMutation(() => api.patchCookedComponent(id, patch));
    }
  }

  async function handleDeleteCookedComponent(id: string) {
    setState((prev) => ({
      ...prev,
      cookedComponents: prev.cookedComponents.filter((c) => c.id !== id),
    }));
    if (serverMode) {
      await runServerMutation(() => api.deleteCookedComponent(id));
    }
  }

  const handleIdentifyAppliance = useCallback(
    async (file: File, rotateDeg: QuarterTurn): Promise<ApplianceIdentifyResult> => {
      if (serverMode) {
        return api.identifyAppliance(file, rotateDeg);
      }
      return previewIdentifyAppliance(file.name);
    },
    [serverMode]
  );

  async function handleSaveAppliance(payload: Omit<ApplianceProfile, 'id' | 'addedAt'>) {
    if (serverMode) {
      await runServerMutation(() => api.createAppliance(payload));
      return;
    }
    const created: ApplianceProfile = {
      ...payload,
      id: `app-${Date.now()}`,
      addedAt: todayIso,
    };
    setState((prev) => ({
      ...prev,
      appliances: [created, ...prev.appliances],
      equipment: payload.equipmentKey
        ? { ...prev.equipment, [payload.equipmentKey]: true }
        : prev.equipment,
    }));
  }

  function handleDeleteAppliance(id: string) {
    setState((prev) => ({
      ...prev,
      appliances: prev.appliances.filter((a) => a.id !== id),
    }));
    if (serverMode) {
      void runServerMutation(() => api.deleteAppliance(id)).catch(() => {});
    }
  }

  const effectiveDisplay = useMemo(
    () => mergeDisplayPreferences(state.preferences.display),
    [state.preferences.display]
  );

  async function handleLogout() {
    try {
      await api.logout();
    } catch {
      // Clear local session view regardless
    }
    setCurrentUser(null);
    setOfflineFallbackMode(false);
    setLastSnapshotAt('');
    setPendingShopping({});
    setQueueJobs([]);
    try {
      window.localStorage.removeItem(SERVER_SNAPSHOT_STORAGE_KEY);
    } catch {
      // Ignore storage restriction
    }
  }

  const cookingSpentCurrent = useMemo(
    () =>
      state.expenses
        .filter(
          (e) =>
            e.spentAt.startsWith(activeMonth) &&
            e.budgetCategory === 'Kochen & Grundnahrungsmittel'
        )
        .reduce((sum, e) => sum + e.amountEur, 0),
    [state.expenses, activeMonth]
  );

  const cookingPacing = useMemo(
    () =>
      calculateBudgetPacing(
        state.budgetLimits['Kochen & Grundnahrungsmittel'],
        cookingSpentCurrent,
        activeMonth,
        todayIso
      ),
    [state.budgetLimits, cookingSpentCurrent, activeMonth, todayIso]
  );

  const allowExternalAutoLookup =
    !state.preferences.privacy?.localOnlyStrict &&
    !state.preferences.privacy?.excludeExternalImageEnrichment;

  const photoEnrichmentValue = useMemo(
    () => ({ allowExternalAutoLookup, reloadNonce: photoReloadNonce }),
    [allowExternalAutoLookup, photoReloadNonce]
  );

  const activePlanned =
    state.plannedRecipes.find((p) => p.id === state.activeCookRecipeId) ??
    state.plannedRecipes[0] ??
    null;

  function clearSetupQueryParam() {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.has('setup')) {
      params.delete('setup');
      const qs = params.toString();
      window.history.replaceState(null, '', qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
    }
  }

  const handlePreviewTheme = useCallback((t: ThemeId) => {
    previewThemeRef.current = t;
    applyThemeToDom(t);
  }, []);

  const handleOpenIntroSetup = useCallback(() => {
    setSetupModalNonce((n) => n + 1);
    setSetupModalOpen(true);
  }, []);

  const handleCompleteIntroSetup = useCallback(
    (payload: IntroSetupSavePayload) => {
      previewThemeRef.current = null;
      applyThemeToDom(
        payload.preferencesPatch.theme ?? stateRef.current.preferences.theme ?? 'bordeaux'
      );
      setSetupModalOpen(false);
      clearSetupQueryParam();
      const prevPrefs = stateRef.current.preferences;
      const nextPrefs = {
        ...prevPrefs,
        ...payload.preferencesPatch,
      };
      const prevDefaultServings = Math.max(1, prevPrefs.servings || 1);
      const nextDefaultServings = Math.max(1, nextPrefs.servings || 1);
      const shouldSyncServings =
        payload.preferencesPatch.servings !== undefined && nextDefaultServings !== prevDefaultServings;
      const syncedPlan = shouldSyncServings
        ? syncMealPlanDefaultServings({
            mealPlan: stateRef.current.mealPlan,
            prevDefaultServings,
            nextDefaultServings,
            workSchedule: nextPrefs.workSchedule,
            calendarDays: stateRef.current.calendarDays,
            inventory: stateRef.current.inventory,
            offers: stateRef.current.offers,
            preferences: nextPrefs,
            todayIso,
          })
        : stateRef.current.mealPlan;
      const syncedCalendarDays = shouldSyncServings
        ? stateRef.current.calendarDays.map((c) => {
            if (c.dayMode !== 'normal') return c;
            const explicitOverride = nextPrefs.workSchedule?.dateServings?.[c.dateIso];
            if (typeof explicitOverride === 'number' && explicitOverride > 0) return c;
            if (c.servings && c.servings !== prevDefaultServings) return c;
            return { ...c, servings: nextDefaultServings };
          })
        : stateRef.current.calendarDays;
      setState((prev) => ({
        ...prev,
        mealPlan: shouldSyncServings ? syncedPlan : prev.mealPlan,
        calendarDays: shouldSyncServings ? syncedCalendarDays : prev.calendarDays,
        preferences: {
          ...prev.preferences,
          ...payload.preferencesPatch,
        },
        equipment: {
          ...prev.equipment,
          ...payload.equipmentPatch,
        },
        budgetLimits: {
          ...prev.budgetLimits,
          ...payload.budgetLimits,
        },
      }));
      if (serverMode) {
        const eqEntries = Object.entries(payload.equipmentPatch);
        const budgetEntries = Object.entries(payload.budgetLimits);
        void runServerMutation(
          async () => {
            await api.patchPreferences(payload.preferencesPatch);
            if (shouldSyncServings && syncedPlan !== stateRef.current.mealPlan) {
              await api.saveMealPlan(syncedPlan);
            }
            await runBounded(eqEntries, 6, async ([k, v]) => {
              await api.setEquipment(k, v);
            });
            await runBounded(budgetEntries, 6, async ([cat, val]) => {
              await api.setBudgetLimit(cat as BudgetCategory, val);
            });
          },
          { refresh: false }
        ).catch(() => {});
      }
    },
    [serverMode, runServerMutation, todayIso]
  );

  const handleSkipIntroSetup = useCallback(() => {
    previewThemeRef.current = null;
    applyThemeToDom(stateRef.current.preferences.theme ?? 'bordeaux');
    setSetupModalOpen(false);
    clearSetupQueryParam();
    const cur = stateRef.current.preferences;
    setState((prev) => ({
      ...prev,
      preferences: { ...prev.preferences, onboardingCompleted: true },
    }));
    if (serverMode && !cur.onboardingCompleted) {
      void runServerMutation(() => api.patchPreferences({ onboardingCompleted: true }), {
        refresh: false,
      }).catch(() => {});
    }
  }, [serverMode, runServerMutation]);

  if (serverMode && authChecking) {
    return (
      <div className="min-h-screen bg-[#120F14] text-[#CFC1CB] flex items-center justify-center text-sm">
        SparKüche wird geladen …
      </div>
    );
  }

  if (serverMode && !currentUser && !offlineFallbackMode) {
    return (
      <AppErrorBoundary sectionTitle="Anmeldung">
        <Suspense
          fallback={
            <div className="min-h-screen bg-[#120F14] text-[#CFC1CB] flex items-center justify-center text-sm">
              SparKüche wird geladen …
            </div>
          }
        >
          <AuthScreen
            needsSetup={needsSetup}
            initialInviteToken={persistedInviteToken}
            initialInviteEmail={initialQuery.inviteEmail}
            initialResetToken={persistedResetToken}
            onResetComplete={() => {
              try {
                window.sessionStorage.removeItem(PENDING_RESET_STORAGE_KEY);
              } catch {
                // Ignore
              }
            }}
            onAuthenticated={(user) => {
              try {
                window.sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
                window.sessionStorage.removeItem(PENDING_RESET_STORAGE_KEY);
              } catch {
                // Ignore
              }
              setNeedsSetup(false);
              setOfflineFallbackMode(false);
              setCurrentUser(user);
              if (!user.mustChangePassword) {
                void refreshServerState();
              }
            }}
          />
        </Suspense>
      </AppErrorBoundary>
    );
  }

  function emitTasteSignal(payload: {
    signalType: TasteSignalType;
    targetLabel: string;
    cuisine?: string;
    prepMinutes?: number | null;
  }) {
    const label = payload.targetLabel.trim();
    if (label.length < 2) return;
    if (serverMode) {
      void api
        .recordTasteSignal({
          signalType: payload.signalType,
          targetLabel: label,
          cuisine: payload.cuisine,
          prepMinutes: payload.prepMinutes ?? undefined,
        })
        .then((res) => {
          setState((prev) => ({
            ...prev,
            preferenceSuggestions: Array.isArray(res.suggestions) ? res.suggestions : prev.preferenceSuggestions,
          }));
        })
        .catch(() => {});
      return;
    }
    setState((prev) => ({
      ...prev,
      ...recordLocalTasteSignal(prev, { ...payload, targetLabel: label }, todayIso),
    }));
  }

  function handleRespondSuggestion(id: string, action: 'accept' | 'snooze' | 'dismiss') {
    if (serverMode) {
      setState((prev) => ({
        ...prev,
        preferenceSuggestions: (prev.preferenceSuggestions ?? []).filter((s) => s.id !== id),
      }));
      void api
        .respondPreferenceSuggestion(id, action)
        .then(async (res) => {
          await refreshServerState();
          if (res.message) {
            setState((prev) => ({ ...prev, replanNotice: res.message }));
          }
        })
        .catch(() => {
          void refreshServerState();
        });
      return;
    }
    setState((prev) => {
      const { nextState, message } = respondLocalPreferenceSuggestion(
        prev,
        id,
        action,
        new Date(`${todayIso}T12:00:00Z`)
      );
      return message ? { ...nextState, replanNotice: message } : nextState;
    });
  }

  function handleResetTasteMemory() {
    setState((prev) => ({
      ...prev,
      tasteMemory: {
        counts: {},
        recentPrepMinutes: [],
        snoozedUntil: {},
        dismissedKeys: [],
      },
      preferenceSuggestions: [],
      replanNotice: 'Lernverlauf wurde zurückgesetzt.',
    }));
    if (serverMode) {
      void runServerMutation(() => api.resetTasteMemory(), { refresh: false }).catch(() => {});
    }
  }

  function handleAddExclusion(rule: Omit<ExcludedRule, 'id'>) {
    const cleanedName = rule.itemName.trim();
    if (!cleanedName) return;
    const normalizedRule: Omit<ExcludedRule, 'id'> = {
      ...rule,
      itemName: cleanedName,
    };
    const prev = stateRef.current;
    const low = cleanedName.toLowerCase();
    const newRuleWithId: ExcludedRule = { ...normalizedRule, id: `excl-${Date.now()}` };
    const nextRules = [
      newRuleWithId,
      ...prev.excludedRules.filter((r) => r.itemName.trim().toLowerCase() !== low),
    ];

    let nextPlan = prev.mealPlan;
    let planChanged = false;
    let replanNotice = prev.replanNotice;
    if (normalizedRule.mode !== 'max_per_week' && prev.mealPlan.days.length > 0) {
      const cleanup = removeExcludedIngredientsFromMealPlan({
        mealPlan: prev.mealPlan,
        inventory: prev.inventory,
        offers: prev.offers,
        preferences: prev.preferences,
        excludedRules: nextRules,
        calendarDays: prev.calendarDays,
        cookedComponents: prev.cookedComponents,
        stapleRules: prev.stapleRules ?? [],
        equipment: prev.equipment,
        todayIso,
      });
      if (cleanup.updatedDayCount > 0) {
        nextPlan = cleanup.mealPlan;
        planChanged = true;
        replanNotice = `„${cleanedName}“ gemieden — ${cleanup.updatedDayCount} Tag(e) im Wochenplan automatisch angepasst.`;
      }
    }

    if (serverMode) {
      if (planChanged) {
        setState((cur) => ({
          ...cur,
          excludedRules: [newRuleWithId, ...cur.excludedRules.filter((r) => r.itemName.trim().toLowerCase() !== low)],
          mealPlan: nextPlan,
          replanNotice,
        }));
        void runServerMutation(
          async () => {
            await api.createExclusion(normalizedRule);
            await api.saveMealPlan(nextPlan);
          },
          { refresh: false }
        ).catch(() => {});
      } else {
        void runServerMutation(() => api.createExclusion(normalizedRule)).catch(() => {});
      }
      return;
    }

    setState((cur) => {
      const curWithoutDup = cur.excludedRules.filter((r) => r.itemName.trim().toLowerCase() !== low);
      const nextBase: AppState = {
        ...cur,
        excludedRules: [newRuleWithId, ...curWithoutDup],
        ...(planChanged ? { mealPlan: nextPlan, replanNotice } : {}),
      };
      if (normalizedRule.mode === 'snooze') {
        const learned = recordLocalTasteSignal(
          nextBase,
          { signalType: 'ingredient_snoozed', targetLabel: cleanedName },
          todayIso
        );
        return { ...nextBase, ...learned };
      }
      return nextBase;
    });
  }

  function handleDeleteExclusion(id: string) {
    setState((prev) => ({
      ...prev,
      excludedRules: prev.excludedRules.filter((r) => r.id !== id),
    }));
    if (serverMode) {
      void runServerMutation(() => api.deleteExclusion(id)).catch(() => {});
    }
  }

  function handleExcludeAndReplanDay(itemName: string, mode: 'snooze' | 'never', dayIndex: number) {
    const cleaned = itemName.trim();
    if (!cleaned) return;
    const snoozeDays = Math.max(7, stateRef.current.mealPlan.days.length || 7);
    const newRule: Omit<ExcludedRule, 'id'> =
      mode === 'snooze'
        ? { itemName: cleaned, mode: 'snooze', snoozeUntil: addDaysIso(snoozeDays, new Date(`${todayIso}T12:00:00Z`)) }
        : { itemName: cleaned, mode: 'never' };

    pushQueueNotice('Tag neu planen', 'Smart-Planer', 700);
    const prev = stateRef.current;
    const low = cleaned.toLowerCase();
    const nextRules: ExcludedRule[] = [
      { ...newRule, id: `excl-${Date.now()}` },
      ...prev.excludedRules.filter((r) => r.itemName.trim().toLowerCase() !== low),
    ];
    let nextPlan = prev.mealPlan;
    let replanNotice: string | null =
      mode === 'snooze'
        ? `„${cleaned}“ für ${snoozeDays} Tage pausiert.`
        : `„${cleaned}“ dauerhaft ausgeschlossen.`;
    if (prev.mealPlan.days[dayIndex]) {
      const res = replanSingleDay({
        mealPlan: prev.mealPlan,
        dayIndex,
        inventory: prev.inventory,
        offers: prev.offers,
        preferences: prev.preferences,
        excludedRules: nextRules,
        calendarDays: prev.calendarDays,
        cookedComponents: prev.cookedComponents,
        stapleRules: prev.stapleRules ?? [],
        equipment: prev.equipment,
        todayIso,
        extraAvoidTitle: prev.mealPlan.days[dayIndex].mealTitle,
      });
      nextPlan = res.mealPlan;
      if (res.replacedDay?.mealTitle) {
        replanNotice = `${replanNotice} ${res.replacedDay.day} wurde auf „${res.replacedDay.mealTitle}“ umgeplant.`;
      } else {
        replanNotice = `${replanNotice} Keine passende Alternative ohne ausgeschlossene Zutaten gefunden.`;
      }
    }
    if (nextPlan.days.length > 0) {
      const planCleanup = removeExcludedIngredientsFromMealPlan({
        mealPlan: nextPlan,
        inventory: prev.inventory,
        offers: prev.offers,
        preferences: prev.preferences,
        excludedRules: nextRules,
        calendarDays: prev.calendarDays,
        cookedComponents: prev.cookedComponents,
        stapleRules: prev.stapleRules ?? [],
        equipment: prev.equipment,
        todayIso,
      });
      if (planCleanup.updatedDayCount > 0) {
        nextPlan = planCleanup.mealPlan;
        replanNotice = `${replanNotice} Weitere betroffene Tage (${planCleanup.updatedDayCount}) wurden ebenfalls angepasst.`;
      }
    }
    setState((cur) => {
      const nextBase: AppState = {
        ...cur,
        excludedRules: nextRules,
        mealPlan: nextPlan,
        replanNotice,
      };
      if (mode === 'snooze') {
        const learned = recordLocalTasteSignal(
          nextBase,
          { signalType: 'ingredient_snoozed', targetLabel: cleaned },
          todayIso
        );
        return { ...nextBase, ...learned };
      }
      return nextBase;
    });
    if (serverMode) {
      void runServerMutation(
        async () => {
          await api.createExclusion(newRule);
          await api.saveMealPlan(nextPlan);
        },
        { refresh: false }
      ).catch(() => {});
    }
  }

  async function handleAddCustomStore(payload: {
    name: string;
    flyerUrl: string;
    searchQuery: string;
    lastProbeStatus?: OfferSourceStatus;
    lastProbeNote?: string;
  }): Promise<void> {
    const cleanName = payload.name.trim().slice(0, 60);
    if (cleanName.length < 2) {
      throw new Error('Bitte einen Marktnamen mit mindestens 2 Zeichen angeben.');
    }
    const existingList = stateRef.current.customStores ?? [];
    const alreadyExists = existingList.some((c) => c.name.trim().toLowerCase() === cleanName.toLowerCase());
    if (!alreadyExists && existingList.length >= 15) {
      throw new Error('Maximal 15 eigene Märkte möglich — bitte zuerst einen nicht benötigten Markt entfernen.');
    }
    const cleanSearch = payload.searchQuery.trim().slice(0, 120);
    if (serverMode) {
      await runServerMutation(async () => {
        await api.createCustomStore({
          name: cleanName,
          flyerUrl: payload.flyerUrl.trim(),
          searchQuery: cleanSearch,
          enabled: true,
        });
        const existingStores = stateRef.current.preferences.selectedStores;
        if (!existingStores.some((s) => storeMatches(s, cleanName))) {
          await api.patchPreferences({ selectedStores: [...existingStores, cleanName] });
        }
      });
      return;
    }
    const safeUrl = validatePreviewStoreUrl(payload.flyerUrl);
    setState((prev) => {
      const existingCustom = prev.customStores ?? [];
      const matchIdx = existingCustom.findIndex((c) => c.name.trim().toLowerCase() === cleanName.toLowerCase());
      const entry = {
        id: matchIdx >= 0 ? existingCustom[matchIdx].id : Date.now(),
        name: cleanName,
        flyerUrl: safeUrl,
        searchQuery: cleanSearch,
        enabled: true,
        createdAt: todayIso,
        lastProbeStatus: payload.lastProbeStatus ?? existingCustom[matchIdx]?.lastProbeStatus,
        lastProbeNote: payload.lastProbeNote ?? existingCustom[matchIdx]?.lastProbeNote,
      };
      const nextCustom =
        matchIdx >= 0
          ? existingCustom.map((c, idx) => (idx === matchIdx ? entry : c))
          : [entry, ...existingCustom];
      const hasSelected = prev.preferences.selectedStores.some((s) => storeMatches(s, cleanName));
      return {
        ...prev,
        customStores: nextCustom,
        preferences: hasSelected
          ? prev.preferences
          : { ...prev.preferences, selectedStores: [...prev.preferences.selectedStores, cleanName] },
      };
    });
  }

  async function handleProbeCustomStore(payload: {
    store: string;
    flyerUrl: string;
    searchQuery: string;
  }): Promise<OfferProbeResult> {
    const safeUrl = payload.flyerUrl.trim() ? validatePreviewStoreUrl(payload.flyerUrl) : '';
    return api.probeOfferSource({
      store: payload.store.trim(),
      flyerUrl: safeUrl,
      searchQuery: payload.searchQuery.trim(),
      postalCode: stateRef.current.preferences.postalCode,
    });
  }

  async function handleDeleteCustomStore(storeId: number, _name: string): Promise<void> {
    if (serverMode) {
      await runServerMutation(() => api.deleteCustomStore(storeId));
      return;
    }
    setState((prev) => ({
      ...prev,
      customStores: (prev.customStores ?? []).filter((c) => c.id !== storeId),
    }));
  }

  function handleClearOfferPhoto(offerId: string) {
    setState((prev) => ({
      ...prev,
      offers: prev.offers.map((o) => (o.id === offerId ? { ...o, imageUrl: undefined } : o)),
    }));
    if (serverMode) {
      void runServerMutation(() => api.clearOfferPhoto(offerId), { refresh: false }).catch(() => {
        void refreshServerState();
      });
    }
  }

  function handleChangePhotoMode(photoMode: PhotoMode) {
    setState((prev) => ({
      ...prev,
      preferences: { ...prev.preferences, photoMode },
    }));
    if (serverMode) {
      void runServerMutation(() => api.patchPreferences({ photoMode }), { refresh: false }).catch(() => {});
    }
  }

  function handleUpdateExpiryNotifications(patch: Partial<ExpiryNotificationPreferences>) {
    const nextPrefs = {
      ...(stateRef.current.preferences.expiryNotifications ?? DEFAULT_EXPIRY_NOTIFICATIONS),
      ...patch,
    };
    setState((prev) => ({
      ...prev,
      preferences: {
        ...prev.preferences,
        expiryNotifications: nextPrefs,
      },
    }));
    if (serverMode) {
      void runServerMutation(() => api.patchPreferences({ expiryNotifications: nextPrefs }), {
        refresh: false,
      }).catch(() => {});
    }
  }

  function handleRemoveShoppingItemById(id: string) {
    const target = stateRef.current.shoppingList.find((s) => s.id === id);
    if (!target) return;
    setState((prev) => ({
      ...prev,
      shoppingList: prev.shoppingList.filter((s) => s.id !== id),
    }));
    showActionToast(`„${target.item}“ von der Einkaufsliste entfernt.`, { tone: 'info' });
    if (serverMode) {
      void runServerMutation(
        () =>
          api.applyShoppingActions({
            [id]: {
              action: 'remove',
              item: target.item || 'Artikel',
              category: target.category || 'Kochen & Grundnahrungsmittel',
            },
          }),
        { refresh: false }
      ).catch(() => {});
    }
  }

  function handleQuickAddShopping(payload: {
    item: string;
    store?: string;
    category?: InventoryCategory;
    priority?: ShoppingPriority;
    note?: string;
    offerStore?: string;
    offerProduct?: string;
    offerPrice?: number;
    scope?: ScopeMode;
    plannedBuyDate?: string;
    plannedBuyLabel?: string;
    suppressToast?: boolean;
  }) {
    const clean = payload.item.trim();
    if (!clean) return;
    const targetStore =
      payload.store?.trim() ||
      stateRef.current.preferences.defaultShoppingStore?.trim() ||
      stateRef.current.preferences.selectedStores[0] ||
      'Beliebig';
    const candidate = {
      item: clean,
      store: targetStore,
      category: payload.category,
      priority: payload.priority ?? 'normal',
      note: payload.note,
      offerStore: payload.offerStore,
      offerProduct: payload.offerProduct,
      offerPrice: payload.offerPrice,
      scope: payload.scope,
      plannedBuyDate: payload.plannedBuyDate,
      plannedBuyLabel: payload.plannedBuyLabel,
    };

    const batch = shoppingAddBatchRef.current;
    const baseList = batch.workingList ?? stateRef.current.shoppingList;
    const detailed = mergeShoppingItemsDetailed(baseList, [candidate], []);
    batch.workingList = detailed.nextList;

    if (!payload.suppressToast) {
      for (const a of detailed.added) {
        batch.addedItems.push({ name: a.item, store: a.store });
      }
      batch.duplicates.push(...detailed.duplicates);
      batch.skippedNonBuyable.push(...detailed.skippedNonBuyable);
      batch.skippedPantry.push(...detailed.skippedPantry);
    }

    if (!batch.scheduled) {
      batch.scheduled = true;
      queueMicrotask(() => {
        const snapshot = {
          addedItems: [...batch.addedItems],
          duplicates: [...batch.duplicates],
          skippedNonBuyable: [...batch.skippedNonBuyable],
          skippedPantry: [...batch.skippedPantry],
        };
        batch.scheduled = false;
        batch.workingList = null;
        batch.addedItems = [];
        batch.duplicates = [];
        batch.skippedNonBuyable = [];
        batch.skippedPantry = [];

        if (
          snapshot.addedItems.length === 0 &&
          snapshot.duplicates.length === 0 &&
          snapshot.skippedNonBuyable.length === 0 &&
          snapshot.skippedPantry.length === 0
        ) {
          return;
        }
        const feedback = formatShoppingAddFeedback(snapshot);
        const alreadyOnDesktopList =
          viewMode !== 'mobile' &&
          activeTab === 'wochenplan' &&
          plannerSubTabRef.current === 'shopping';
        const alreadyOnMobileList =
          viewMode === 'mobile' && mobileActiveTab === 'shopping';
        const showOpenAction =
          snapshot.addedItems.length > 0 && !alreadyOnDesktopList && !alreadyOnMobileList;
        showActionToast(feedback.message, {
          tone: feedback.tone,
          action: showOpenAction
            ? { label: 'Zur Liste', kind: 'open_shopping_list' }
            : undefined,
        });
      });
    }

    setState((prev) => ({
      ...prev,
      shoppingList: mergeShoppingItems(prev.shoppingList, [candidate], []),
    }));
    if (serverMode) {
      const requestPayload = {
        item: clean,
        store: targetStore,
        category: payload.category,
        priority: payload.priority ?? 'normal',
        note: payload.note,
        offerStore: payload.offerStore,
        offerProduct: payload.offerProduct,
        offerPrice: payload.offerPrice,
        plannedBuyDate: payload.plannedBuyDate,
        plannedBuyLabel: payload.plannedBuyLabel,
      };
      void runServerMutation(() => api.createShoppingItem(requestPayload), {
        onNetworkUnavailable: () =>
          enqueueOfflineMutation({
            kind: 'create_shopping',
            payload: requestPayload,
          }),
      }).catch(() => {});
    }
  }

  function computeInitialMobileTab(): MobileTab {
    if (initialQuery.explicitTab) {
      if (activeTab === 'home' || activeTab === 'kalender') return 'home';
      if (activeTab === 'wochenplan' || activeTab === 'angebote') return 'shopping';
      if (activeTab === 'vorrat') return 'inventory';
      if (activeTab === 'kochen') return 'cook';
      if (activeTab === 'budget') return 'budget';
      if (activeTab === 'inbox') return 'camera';
    }
    return state.preferences.mobileStartTab ?? 'home';
  }

  async function handleRefreshSync(): Promise<void> {
    if (serverMode) {
      if (offlineFallbackMode || !currentUser) {
        await handleReconnectServer();
      } else {
        await refreshServerState();
      }
    } else if (firebaseUser && syncGroupId) {
      setCloudSyncing(true);
      try {
        await tryPushGroupState(syncGroupId, stateRef.current, syncGroupName);
      } catch (err) {
        setSyncStatusError(formatFirebaseSyncError(err, 'Synchronisation fehlgeschlagen.'));
      } finally {
        setCloudSyncing(false);
      }
    } else {
      setState(loadState());
    }
  }

  const visibleSuggestions =
    state.preferences.adaptivePromptsEnabled === false ? [] : (state.preferenceSuggestions ?? []);

  async function handleResetHistoryKeepInventory(opts?: { clearOffers?: boolean }) {
    if (serverMode) {
      await runServerMutation(() => api.resetKeepInventory({ clearOffers: Boolean(opts?.clearOffers) }));
      return;
    }
    setState((prev) =>
      wipeHistoryKeepInventoryState(prev, {
        clearOffers: opts?.clearOffers,
        todayIso,
      })
    );
    setPendingShopping({});
  }

  const renderInventoryTab = () => (
    <InventoryTab
      items={state.inventory}
      viewStyle={state.inventoryView}
      receipts={state.receipts}
      stapleRules={state.stapleRules ?? []}
      defaultScope={state.preferences.privacy?.defaultScope ?? 'household'}
      todayIso={todayIso}
      selectedStores={state.preferences.selectedStores}
      defaultOpenShelfLifeDays={state.preferences.defaultOpenShelfLifeDays}
      customTags={state.preferences.customTags}
      display={effectiveDisplay}
      onChangeDisplay={handleChangeDisplay}
      serverMode={serverMode}
      onEnrichImages={() => handleEnrichImages('inventory')}
      onFetchPhotoCandidates={handleFetchPhotoCandidates}
      onAutoFindItemPhoto={serverMode ? undefined : handleAutoFindItemPhoto}
      onPickPhotoCandidate={handlePickPhotoCandidate}
      onUploadPhoto={handleUploadInventoryPhoto}
      onClearPhoto={handleClearInventoryPhoto}
      onListCatalog={handleListCatalogServer}
      onUploadCatalogPhoto={handleUploadCatalogPhotoServer}
      onDeleteCatalogEntry={handleDeleteCatalogEntryServer}
      onChangeView={(inventoryView) => {
        setState((prev) => ({ ...prev, inventoryView }));
        if (serverMode) {
          void runServerMutation(() => api.patchPreferences({ inventoryView }), { refresh: false }).catch(() => {});
        }
      }}
      onUpdateItems={handleUpdateInventoryItems}
      inventoryHistory={inventoryHistory}
      onUndoInventory={handleUndoInventory}
      onRedoInventory={handleRedoInventory}
      onJumpInventoryPast={handleJumpInventoryPast}
      onJumpInventoryFuture={handleJumpInventoryFuture}
      onClearInventoryHistory={handleClearInventoryHistory}
      onAddToShopping={(item) => {
        handleQuickAddShopping({
          item: item.name,
          store: item.store,
          category: item.category,
          priority: isItemCriticalFood(item) ? 'hoch' : 'normal',
          note: 'Aus Vorrat nachkaufen',
        });
      }}
      onAddStapleToShopping={(item: string, store: string, category: InventoryCategory) => {
        handleQuickAddShopping({
          item,
          store,
          category,
          priority: 'hoch',
          note: 'Grundvorrat auffüllen',
        });
      }}
      onUpdateStapleRules={handleUpdateStapleRules}
      onUpsertStapleRule={handleUpsertStapleRule}
    />
  );

  function handleDiscardScan(id: string) {
    setState((prev) => ({ ...prev, inbox: prev.inbox.filter((e) => e.id !== id) }));
    if (serverMode) {
      void runServerMutation(() => api.deleteInbox(id)).catch(() => {});
    }
  }

  async function handleUploadReceiptText(text: string, store = ''): Promise<void> {
    if (!serverMode) return;
    await runServerMutation(() => api.uploadReceiptText(text, store), { trackBusy: true });
  }

  async function handleUploadReceiptPdf(file: File, store = ''): Promise<void> {
    if (!serverMode) return;
    await runServerMutation(() => api.uploadReceiptPdf(file, store), { trackBusy: true });
  }

  function handleUpdateStorePlace(store: string, patch: Partial<StorePlaceMeta>) {
    const curPlaces = stateRef.current.preferences.storePlaces ?? {};
    const existing = getStorePlaceMeta(store, curPlaces);
    const nextMeta: StorePlaceMeta = {
      ...existing,
      ...patch,
      store,
      distanceUpdatedAt:
        patch.distanceKm !== undefined || patch.distanceIsStale !== undefined
          ? patch.distanceUpdatedAt ?? todayIso
          : existing.distanceUpdatedAt,
    };
    handleUpdatePreferences({
      storePlaces: {
        ...curPlaces,
        [store]: nextMeta,
      },
    });
  }

  function handleApplyGuidedPlan(
    nextPlan: MealPlan,
    options: {
      syncToCalendar: boolean;
      applyMode?: 'append' | 'replace';
      mealSlots: MealSlotConfig[];
      workSchedule: WorkScheduleConfig;
      defaultPlanDays: number;
      storePlaces: Record<string, StorePlaceMeta>;
      servings?: number;
      shoppingSchedule?: ShoppingScheduleConfig;
      convenienceMode?: 'busy_only' | 'always' | 'off';
      diversityFocus?: 'dinner' | 'main' | 'all' | 'relaxed';
      clearedAwayDates?: string[];
    }
  ) {
    const prevPlan = stateRef.current.mealPlan;
    const activeExists = hasActiveConfirmedPlan(prevPlan);
    const shouldAppend = options.applyMode !== 'replace' && activeExists;
    const taggedIncoming: MealPlan = {
      ...nextPlan,
      reviewStatus: 'draft',
      days: nextPlan.days.map((d) => ({
        ...d,
        planStatus: 'draft' as const,
        planCycleId: `draft-${nextPlan.days[0]?.dateIso ?? todayIso}`,
      })),
    };
    const draftPlan: MealPlan = shouldAppend
      ? appendDraftMealPlan(prevPlan, taggedIncoming, todayIso)
      : taggedIncoming;
    const effectiveDefaultServings = Math.max(
      1,
      Math.round(options.servings ?? stateRef.current.preferences.servings ?? 1)
    );
    const effectiveShoppingSchedule =
      options.shoppingSchedule ?? draftPlan.shoppingSchedule ?? stateRef.current.preferences.shoppingSchedule;
    const clearedAwaySet = new Set<string>(options.clearedAwayDates ?? []);
    if (options.applyMode === 'replace') {
      for (const day of draftPlan.days) {
        if (day.dateIso && day.slots && day.slots.length > 0 && !options.workSchedule.dateAwayModes?.[day.dateIso]) {
          clearedAwaySet.add(day.dateIso);
        }
      }
    }
    // Calendar sync is now automatic on plan apply/replace so both views always stay aligned
    const syncedCalendar = applyMealPlanToCalendarDays(
      draftPlan,
      stateRef.current.calendarDays,
      options.workSchedule,
      effectiveDefaultServings,
      clearedAwaySet.size > 0 ? { clearedAwayDates: clearedAwaySet } : undefined
    );
    const firstIncomingIso = taggedIncoming.days[0]?.dateIso;
    if (firstIncomingIso) {
      setSelectedDateIso(firstIncomingIso);
    }
    const startLabel = firstIncomingIso
      ? `${firstIncomingIso.slice(8, 10)}.${firstIncomingIso.slice(5, 7)}.`
      : todayIso;
    setState((prev) => ({
      ...prev,
      mealPlan: draftPlan,
      calendarDays: syncedCalendar,
      preferences: {
        ...prev.preferences,
        servings: effectiveDefaultServings,
        mealSlots: options.mealSlots,
        workSchedule: options.workSchedule,
        ...(effectiveShoppingSchedule ? { shoppingSchedule: effectiveShoppingSchedule } : {}),
        ...(options.convenienceMode ? { convenienceMode: options.convenienceMode } : {}),
        ...(options.diversityFocus ? { diversityFocus: options.diversityFocus } : {}),
        defaultPlanDays: options.defaultPlanDays,
        storePlaces: options.storePlaces,
        strictBudgetEnforcement: Boolean(draftPlan.constraintReport?.strictBudgetEnforced),
      },
      replanNotice: shouldAppend
        ? `${taggedIncoming.days.length} neue Entwurfstage ab ${startLabel} angehängt & im Kalender vorgemerkt (bestehender Plan bleibt unverändert).`
        : `${draftPlan.days.length}-Tage-Entwurf (${draftPlan.estimatedTotalEur.toFixed(2).replace('.', ',')} € · ${draftPlan.shoppingTrips?.length ?? 1} ${(draftPlan.shoppingTrips?.length ?? 1) === 1 ? 'Einkauf' : 'Einkäufe'} · Standard ${effectiveDefaultServings} P.) erstellt & im Kalender vorgemerkt — Gerichte prüfen und bestätigen.`,
    }));
    if (serverMode) {
      const planDates = new Set(draftPlan.days.map((d) => d.dateIso));
      const daysToSync = syncedCalendar.filter((calDay) => planDates.has(calDay.dateIso));
      void runServerMutation(
        async () => {
          await api.saveMealPlan(draftPlan);
          await api.patchPreferences({
            servings: effectiveDefaultServings,
            mealSlots: options.mealSlots,
            workSchedule: options.workSchedule,
            ...(effectiveShoppingSchedule ? { shoppingSchedule: effectiveShoppingSchedule } : {}),
            ...(options.convenienceMode ? { convenienceMode: options.convenienceMode } : {}),
            defaultPlanDays: options.defaultPlanDays,
            storePlaces: options.storePlaces,
            strictBudgetEnforcement: Boolean(draftPlan.constraintReport?.strictBudgetEnforced),
          });
          await runBounded(daysToSync, 6, async (calDay) => {
            await api.upsertCalendarDay(calDay.dateIso, calDay);
          });
        },
        { refresh: false }
      ).catch(() => {});
    }
  }

  function handleUpdateMealPlanShoppingSchedule(nextSchedule: ShoppingScheduleConfig) {
    const prev = stateRef.current;
    const nextPrefs: UserPreferences = {
      ...prev.preferences,
      shoppingSchedule: nextSchedule,
    };
    const updatedPlan = rescheduleMealPlanShoppingTrips({
      mealPlan: prev.mealPlan,
      calendarDays: prev.calendarDays,
      offers: prev.offers,
      preferences: nextPrefs,
      shoppingSchedule: nextSchedule,
    });
    const planDates = new Set(updatedPlan.days.map((d) => d.dateIso));
    const hasSyncedCal = prev.calendarDays.some((c) => planDates.has(c.dateIso));
    const syncedCalendar = hasSyncedCal
      ? applyMealPlanToCalendarDays(
          updatedPlan,
          prev.calendarDays,
          nextPrefs.workSchedule,
          nextPrefs.servings
        )
      : prev.calendarDays;
    setState((cur) => ({
      ...cur,
      mealPlan: updatedPlan,
      calendarDays: syncedCalendar,
      preferences: {
        ...cur.preferences,
        shoppingSchedule: nextSchedule,
      },
      replanNotice: `Einkaufstage-Plan aktualisiert: ${updatedPlan.shoppingTrips?.length ?? 1} Einkaufstermin(e) mit Frische-Zuordnung.`,
    }));
    if (serverMode) {
      const daysToSync = hasSyncedCal
        ? syncedCalendar.filter((calDay) => planDates.has(calDay.dateIso))
        : [];
      void runServerMutation(
        async () => {
          await api.saveMealPlan(updatedPlan);
          await api.patchPreferences({ shoppingSchedule: nextSchedule });
          await runBounded(daysToSync, 6, async (calDay) => {
            await api.upsertCalendarDay(calDay.dateIso, calDay);
          });
        },
        { refresh: false }
      ).catch(() => {});
    }
  }

  function handleConfirmWeekPlan(options: { addMissingToShopping: boolean; syncToCalendar: boolean }) {
    const prev = stateRef.current;
    const livePlan = refreshMealPlanWithLiveData(prev.mealPlan, {
      inventory: prev.inventory,
      offers: prev.offers,
      preferences: prev.preferences,
      todayIso,
    });
    const confirmedPlan: MealPlan = confirmAllPlanDays(livePlan, todayIso);
    const shouldSyncCal = options.syncToCalendar !== false;
    const syncedCalendar = shouldSyncCal
      ? applyMealPlanToCalendarDays(
          confirmedPlan,
          prev.calendarDays,
          prev.preferences.workSchedule,
          prev.preferences.servings
        )
      : prev.calendarDays;

    const addedKeys = new Set<string>();
    const toAdd: Array<{
      item: string;
      store: string;
      category: InventoryCategory;
      offerStore?: string;
      offerProduct?: string;
      offerPrice?: number;
      note: string;
      plannedBuyDate?: string;
      plannedBuyLabel?: string;
    }> = [];
    if (options.addMissingToShopping) {
      const activeOverrides = livePlan.offerOverrides ?? {};
      for (const entry of livePlan.plannedShoppingList ?? []) {
        const cleanName = entry.name.trim();
        const ov = activeOverrides[entry.key] ?? (entry.baseKey ? activeOverrides[entry.baseKey] : undefined);
        const rawProd = ov?.productLabel || entry.productLabel;
        const cleanProd = rawProd ? cleanOfferDisplayName(rawProd) : undefined;
        const effStore =
          ov?.store ||
          entry.store ||
          prev.preferences.defaultShoppingStore ||
          prev.preferences.selectedStores[0] ||
          'Beliebig';
        const effPrice = ov?.priceEur ?? entry.priceEur;
        const effIsOffer = ov ? ov.isOffer : entry.isOffer;
        if (!cleanName || addedKeys.has(entry.key)) continue;
        if (matchPlannedItemToShoppingList(entry, prev.shoppingList, cleanProd).status === 'exact') continue;
        addedKeys.add(entry.key);
        const qty = entry.quantity ?? 1;
        const qtyPrefix = qty > 1 ? `${qty}× · ` : '';
        const needPrefix = entry.totalNeededLabel ? `Bedarf ${entry.totalNeededLabel} · ` : '';
        const mealsNote = entry.usedInMeals.slice(0, 3).join(', ');
        const cleanBuy = entry.plannedBuyLabel ? entry.plannedBuyLabel.replace(/^Einkauf\s+/i, '').trim() : '';
        const buyTag = cleanBuy ? `Einkauf ${cleanBuy}` : '';
        const noteBody = `${qtyPrefix}${needPrefix}${mealsNote}`.trim();
        const formattedNote =
          buyTag && noteBody
            ? `Wochenplan · ${buyTag} (${noteBody})`
            : buyTag
              ? `Wochenplan · ${buyTag}`
              : noteBody
                ? `Wochenplan (${noteBody})`
                : 'Wochenplan';
        toAdd.push({
          item: cleanProd || cleanName,
          store: effStore,
          category: 'Trocken & Konserven',
          offerStore: effIsOffer ? effStore : undefined,
          offerProduct: cleanProd,
          offerPrice: effPrice > 0 ? effPrice : undefined,
          note: formattedNote,
          plannedBuyDate: entry.plannedBuyDate,
          plannedBuyLabel: entry.plannedBuyLabel,
        });
      }
    }

    const wasDraft = prev.mealPlan.reviewStatus !== 'confirmed';
    const currentReserved = prev.reservedRecipes ?? [];
    const shouldClearReserved = wasDraft && currentReserved.length > 0;
    const confirmedPlanWithSnapshot: MealPlan = {
      ...confirmedPlan,
      reservedRecipesSnapshot:
        confirmedPlan.reservedRecipesSnapshot && confirmedPlan.reservedRecipesSnapshot.length > 0
          ? confirmedPlan.reservedRecipesSnapshot
          : currentReserved.length > 0
            ? currentReserved
            : undefined,
    };
    if (shouldClearReserved) {
      pushCookingPrefHistory(
        `${currentReserved.length} vorgemerkte(s) Rezept(e) nach Plan-Bestätigung geleert`,
        { reservedRecipes: [...currentReserved] }
      );
      saveStoredReservedRecipes([]);
    }

    setState((cur) => ({
      ...cur,
      mealPlan: confirmedPlanWithSnapshot,
      reservedRecipes: shouldClearReserved ? [] : (cur.reservedRecipes ?? []),
      calendarDays: syncedCalendar,
      shoppingList: toAdd.length > 0 ? mergeShoppingItems(cur.shoppingList, toAdd, []) : cur.shoppingList,
      replanNotice: options.addMissingToShopping
        ? toAdd.length > 0
          ? `Wochenplan bestätigt — ${toAdd.length} fehlende Zutat(en) nach Einkaufstagen auf die Einkaufsliste übernommen.`
          : 'Wochenplan bestätigt — alle fehlenden Zutaten stehen bereits auf deiner Einkaufsliste.'
        : 'Wochenplan bestätigt (Einkaufsliste unverändert).',
    }));

    if (serverMode) {
      const planDates = new Set(confirmedPlan.days.map((d) => d.dateIso));
      const daysToSync = shouldSyncCal
        ? syncedCalendar.filter((calDay) => planDates.has(calDay.dateIso))
        : [];
      void runServerMutation(
        async () => {
          await api.saveMealPlan(confirmedPlanWithSnapshot);
          for (const buy of toAdd) {
            await api.createShoppingItem(buy);
          }
          await runBounded(daysToSync, 6, async (calDay) => {
            await api.upsertCalendarDay(calDay.dateIso, calDay);
          });
        },
        { refresh: toAdd.length > 0 }
      ).catch(() => {});
    }
  }

  function handleRemovePlanShoppingItems() {
    const prev = stateRef.current;
    const isPlanNote = (note?: string) => {
      const n = (note || '').trim();
      return /^(?:wochenplan\b|(?:mo|di|mi|do|fr|sa|so|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)\s*[:·])/i.test(n);
    };
    const planItems = prev.shoppingList.filter((s) => isPlanNote(s.note));
    if (planItems.length === 0) return;
    const removeIds = new Set(planItems.map((s) => s.id));
    setState((cur) => ({
      ...cur,
      shoppingList: cur.shoppingList.filter((s) => !removeIds.has(s.id)),
      replanNotice: `${planItems.length} Wochenplan-Artikel von der Einkaufsliste entfernt.`,
    }));
    if (serverMode) {
      const payload: Record<string, { action: ShoppingAction; item: string; category: string }> = {};
      for (const s of planItems) {
        payload[s.id] = { action: 'remove', item: s.item, category: s.category };
      }
      void runServerMutation(() => api.applyShoppingActions(payload)).catch(() => {});
    }
  }

  function handleDeleteMealPlan(opts?: { removeUncheckedShoppingItems?: boolean }) {
    const prev = stateRef.current;
    const clearedPlan = createEmptyMealPlan(todayIso);
    const removableItems = opts?.removeUncheckedShoppingItems
      ? findUncheckedPlanShoppingItems(prev.shoppingList)
      : [];
    const removeIds = new Set(removableItems.map((s) => s.id));
    setState((cur) => ({
      ...cur,
      mealPlan: clearedPlan,
      shoppingList:
        removeIds.size > 0
          ? cur.shoppingList.filter((s) => !removeIds.has(s.id))
          : cur.shoppingList,
      replanNotice:
        removeIds.size > 0
          ? `Wochenplan gelöscht (${removeIds.size} offene Plan-Artikel entfernt, abgehakte bleiben erhalten). Über „Rückgängig“ wiederherstellbar.`
          : 'Wochenplan gelöscht. Deine Einkaufsliste blieb unverändert — über „Rückgängig“ wiederherstellbar.',
    }));
    if (serverMode) {
      void runServerMutation(
        async () => {
          await api.saveMealPlan(clearedPlan);
          if (removableItems.length > 0) {
            const payload: Record<string, { action: ShoppingAction; item: string; category: string }> = {};
            for (const s of removableItems) {
              payload[s.id] = { action: 'remove', item: s.item, category: s.category };
            }
            await api.applyShoppingActions(payload);
          }
        },
        { refresh: removableItems.length > 0 }
      ).catch(() => {});
    }
  }

  function handleSyncPlanToCalendar() {
    const synced = applyMealPlanToCalendarDays(
      stateRef.current.mealPlan,
      stateRef.current.calendarDays,
      stateRef.current.preferences.workSchedule,
      stateRef.current.preferences.servings
    );
    setState((prev) => ({
      ...prev,
      calendarDays: synced,
      replanNotice: `Alle ${stateRef.current.mealPlan.days.length} Tage mit Icons in den Kalender eingetragen.`,
    }));
    if (serverMode) {
      const planDates = new Set(stateRef.current.mealPlan.days.map((d) => d.dateIso));
      const daysToSync = synced.filter((calDay) => planDates.has(calDay.dateIso));
      void runServerMutation(
        async () => {
          await runBounded(daysToSync, 6, async (calDay) => {
            await api.upsertCalendarDay(calDay.dateIso, calDay);
          });
        },
        { refresh: false }
      ).catch(() => {});
    }
  }

  function handleAddQuickMealToDay(
    dayIndex: number,
    payload: {
      preset?: QuickSnackPreset;
      customTitle?: string;
      slotId: string;
      customIngredients?: CustomDishIngredient[];
      prepMinutes?: number;
    }
  ) {
    const prev = stateRef.current;
    const targetDay = prev.mealPlan.days[dayIndex];
    if (!targetDay) return;
    const configuredSlots =
      prev.preferences.mealSlots?.length ? prev.preferences.mealSlots : DEFAULT_MEAL_SLOTS;
    const slotCfg =
      configuredSlots.find((s) => s.id === payload.slotId) ?? configuredSlots[0] ?? DEFAULT_MEAL_SLOTS[0];
    const dayScheduleType =
      targetDay.scheduleType ??
      resolveDayScheduleType(targetDay.dateIso, prev.preferences.workSchedule ?? DEFAULT_WORK_SCHEDULE);
    const dayDefaultServings = Math.max(1, targetDay.servings || prev.preferences.servings || 1);
    const newSlot = createQuickMealSlot({
      slotConfig: slotCfg,
      scheduleType: dayScheduleType,
      preset: payload.preset,
      customTitle: payload.customTitle,
      customIngredients: payload.customIngredients,
      prepMinutes: payload.prepMinutes,
      servings: dayDefaultServings,
      inventory: prev.inventory,
      offers: prev.offers,
      preferences: prev.preferences,
      todayIso,
    });
    const existingSlots = targetDay.slots ?? [];
    const needsUniqueId = existingSlots.some((s) => s.id === newSlot.id);
    const nextSlots = [
      ...existingSlots,
      needsUniqueId ? { ...newSlot, id: `${newSlot.id}-${existingSlots.length}` } : newSlot,
    ];
    nextSlots.sort((a, b) => a.time.localeCompare(b.time));
    const nextDisabled = (targetDay.disabledSlotIds ?? []).filter((id) => id !== slotCfg.id);
    const weekdayDefaults = resolveDayDisabledSlotIds(targetDay.dateIso, prev.preferences.workSchedule);
    const updatedDay = recomputeDayFromSlots({
      ...targetDay,
      slots: nextSlots,
      disabledSlotIds:
        nextDisabled.length > 0 ? nextDisabled : weekdayDefaults.length > 0 ? [] : undefined,
    });
    const nextDays = prev.mealPlan.days.map((d, idx) => (idx === dayIndex ? updatedDay : d));
    const nextPlan = refreshMealPlanWithLiveData(
      {
        ...prev.mealPlan,
        days: nextDays,
      },
      {
        inventory: prev.inventory,
        offers: prev.offers,
        preferences: prev.preferences,
        todayIso,
      }
    );
    const syncedUpdatedDay = nextPlan.days[dayIndex] ?? updatedDay;
    const hasCalEntry = prev.calendarDays.some((c) => c.dateIso === syncedUpdatedDay.dateIso);
    const nextCalendarDays = hasCalEntry
      ? applyMealPlanToCalendarDays(
          { ...nextPlan, days: [syncedUpdatedDay] },
          prev.calendarDays,
          prev.preferences.workSchedule,
          prev.preferences.servings
        )
      : prev.calendarDays;
    const updatedCalDay = hasCalEntry
      ? nextCalendarDays.find((c) => c.dateIso === syncedUpdatedDay.dateIso)
      : undefined;

    setState((cur) => ({
      ...cur,
      mealPlan: nextPlan,
      calendarDays: nextCalendarDays,
      replanNotice: `„${newSlot.title}“ zu ${syncedUpdatedDay.day} (${slotCfg.label}) hinzugefügt.`,
    }));

    if (serverMode) {
      void runServerMutation(
        async () => {
          await api.saveMealPlan(nextPlan);
          if (updatedCalDay) {
            await api.upsertCalendarDay(updatedCalDay.dateIso, updatedCalDay);
          }
        },
        { refresh: false }
      ).catch(() => {});
    }
  }

  function handleRemoveSlotFromDay(dayIndex: number, slotEntryId: string) {
    const prev = stateRef.current;
    const targetDay = prev.mealPlan.days[dayIndex];
    if (!targetDay || !targetDay.slots) return;
    const removedSlot = targetDay.slots.find((s) => s.id === slotEntryId);
    const nextSlots = targetDay.slots.filter((s) => s.id !== slotEntryId);
    const stillHasSlotType = removedSlot
      ? nextSlots.some((s) => s.slotId === removedSlot.slotId)
      : true;
    const existingCal = prev.calendarDays.find((c) => c.dateIso === targetDay.dateIso);
    const curDisabled = resolveDayDisabledSlotIds(
      targetDay.dateIso,
      prev.preferences.workSchedule,
      existingCal,
      targetDay.disabledSlotIds
    );
    const nextDisabled =
      removedSlot && !removedSlot.isQuickAdd && !stillHasSlotType
        ? Array.from(new Set([...curDisabled, removedSlot.slotId]))
        : curDisabled;
    const updatedDay = recomputeDayFromSlots({
      ...targetDay,
      slots: nextSlots,
      ...(nextDisabled.length > 0 ? { disabledSlotIds: nextDisabled } : {}),
    });
    const nextDays = prev.mealPlan.days.map((d, idx) => (idx === dayIndex ? updatedDay : d));
    const isActiveEdit = resolveDayPlanStatus(targetDay, prev.mealPlan) === 'active';
    const nextPlanRaw = refreshMealPlanWithLiveData(
      { ...prev.mealPlan, days: nextDays },
      {
        inventory: prev.inventory,
        offers: prev.offers,
        preferences: prev.preferences,
        todayIso,
      }
    );
    const nextPlan: MealPlan = isActiveEdit
      ? { ...nextPlanRaw, hasUnappliedShoppingDiff: true }
      : nextPlanRaw;
    const syncedDay = nextPlan.days[dayIndex] ?? updatedDay;
    const shouldSyncCal = Boolean(existingCal) || (syncedDay.disabledSlotIds?.length ?? 0) > 0;
    const nextCalendarDays = shouldSyncCal
      ? applyMealPlanToCalendarDays(
          { ...nextPlan, days: [syncedDay] },
          prev.calendarDays,
          prev.preferences.workSchedule,
          prev.preferences.servings
        )
      : prev.calendarDays;
    const updatedCalDay = shouldSyncCal
      ? nextCalendarDays.find((c) => c.dateIso === syncedDay.dateIso)
      : undefined;

    setState((cur) => ({
      ...cur,
      mealPlan: nextPlan,
      calendarDays: nextCalendarDays,
      ...(removedSlot
        ? { replanNotice: `${removedSlot.label} für ${syncedDay.day} entfernt — Einkaufsliste angepasst.` }
        : {}),
    }));

    if (serverMode) {
      void runServerMutation(
        async () => {
          await api.saveMealPlan(nextPlan);
          if (updatedCalDay) {
            await api.upsertCalendarDay(updatedCalDay.dateIso, updatedCalDay);
          }
        },
        { refresh: false }
      ).catch(() => {});
    }
  }

  function handleToggleMealSlotOnDay(dayIndex: number, slotConfig: MealSlotConfig, enable: boolean) {
    const prev = stateRef.current;
    const targetDay = prev.mealPlan.days[dayIndex];
    if (!targetDay) return;
    const isActiveEdit = resolveDayPlanStatus(targetDay, prev.mealPlan) === 'active';
    const nextPlanRaw = toggleMealSlotOnDay({
      mealPlan: prev.mealPlan,
      dayIndex,
      slotConfig,
      enable,
      inventory: prev.inventory,
      offers: prev.offers,
      preferences: prev.preferences,
      equipment: prev.equipment,
      excludedRules: prev.excludedRules,
      calendarDays: prev.calendarDays,
      cookedComponents: prev.cookedComponents,
      stapleRules: prev.stapleRules,
      todayIso,
    });
    const nextPlan: MealPlan = isActiveEdit
      ? { ...nextPlanRaw, hasUnappliedShoppingDiff: true }
      : nextPlanRaw;
    const updatedDay = nextPlan.days[dayIndex] ?? targetDay;
    const existingCal = prev.calendarDays.find((c) => c.dateIso === updatedDay.dateIso);
    const shouldSyncCal = Boolean(existingCal) || updatedDay.disabledSlotIds !== undefined;
    const nextCalendarDays = shouldSyncCal
      ? applyMealPlanToCalendarDays(
          { ...nextPlan, days: [updatedDay] },
          prev.calendarDays,
          prev.preferences.workSchedule,
          prev.preferences.servings
        )
      : prev.calendarDays;
    const updatedCalDay = shouldSyncCal
      ? nextCalendarDays.find((c) => c.dateIso === updatedDay.dateIso)
      : undefined;

    setState((cur) => ({
      ...cur,
      mealPlan: nextPlan,
      calendarDays: nextCalendarDays,
      replanNotice: enable
        ? `${slotConfig.label} für ${updatedDay.day} wieder eingeplant.`
        : `${slotConfig.label} für ${updatedDay.day} ausgesetzt — Einkaufsliste angepasst.`,
    }));

    if (serverMode) {
      void runServerMutation(
        async () => {
          await api.saveMealPlan(nextPlan);
          if (updatedCalDay) {
            await api.upsertCalendarDay(updatedCalDay.dateIso, updatedCalDay);
          }
        },
        { refresh: false }
      ).catch(() => {});
    }
  }

  function handleReplaceSlotRecipe(dayIndex: number, slotEntryId: string, recipe: RecipeCard) {
    const prev = stateRef.current;
    const targetDay = prev.mealPlan.days[dayIndex];
    if (!targetDay) return;
    const isActiveEdit = resolveDayPlanStatus(targetDay, prev.mealPlan) === 'active';
    const nextPlanRaw = replaceSingleSlotWithRecipe({
      mealPlan: prev.mealPlan,
      dayIndex,
      slotEntryId,
      recipe,
      inventory: prev.inventory,
      offers: prev.offers,
      preferences: prev.preferences,
      todayIso,
    });
    const nextPlan: MealPlan = isActiveEdit
      ? { ...nextPlanRaw, hasUnappliedShoppingDiff: true }
      : nextPlanRaw;
    const updatedDay = nextPlan.days[dayIndex] ?? targetDay;
    const hasCalEntry = prev.calendarDays.some((c) => c.dateIso === updatedDay.dateIso);
    const nextCalendarDays = hasCalEntry
      ? applyMealPlanToCalendarDays(
          { ...nextPlan, days: [updatedDay] },
          prev.calendarDays,
          prev.preferences.workSchedule,
          prev.preferences.servings
        )
      : prev.calendarDays;
    const updatedCalDay = hasCalEntry
      ? nextCalendarDays.find((c) => c.dateIso === updatedDay.dateIso)
      : undefined;

    emitTasteSignal({ signalType: 'dish_swapped', targetLabel: recipe.title });
    setState((cur) => ({
      ...cur,
      mealPlan: nextPlan,
      calendarDays: nextCalendarDays,
      replanNotice: `${updatedDay.day}: „${recipe.title}“ übernommen — Einkaufsliste angepasst.`,
    }));

    if (serverMode) {
      void runServerMutation(
        async () => {
          await api.saveMealPlan(nextPlan);
          if (updatedCalDay) {
            await api.upsertCalendarDay(updatedCalDay.dateIso, updatedCalDay);
          }
        },
        { refresh: false }
      ).catch(() => {});
    }
  }

  function handleRegenerateSlotRecipe(
    dayIndex: number,
    slotEntryId: string,
    opts?: { avoidTitles?: string[]; filterMode?: 'all' | 'quick_frozen' }
  ) {
    const prev = stateRef.current;
    const targetDay = prev.mealPlan.days[dayIndex];
    const targetSlot = targetDay?.slots?.find((s) => s.id === slotEntryId);
    if (!targetDay || !targetSlot) return;

    const regen = regenerateSingleSlotRecipe({
      mealPlan: prev.mealPlan,
      dayIndex,
      slotEntryId,
      inventory: prev.inventory,
      offers: prev.offers,
      preferences: prev.preferences,
      excludedRules: prev.excludedRules,
      equipment: prev.equipment,
      todayIso,
      avoidTitles: opts?.avoidTitles,
      filterMode: opts?.filterMode,
    });
    if (!regen) {
      setState((cur) => ({
        ...cur,
        replanNotice:
          'Für diese Mahlzeit konnte keine weitere Alternative innerhalb deiner aktiven Filter gefunden werden.',
      }));
      return;
    }

    const isActiveEdit = resolveDayPlanStatus(targetDay, prev.mealPlan) === 'active';
    const nextPlan: MealPlan = isActiveEdit
      ? { ...regen.mealPlan, hasUnappliedShoppingDiff: true }
      : regen.mealPlan;
    const updatedDay = nextPlan.days[dayIndex] ?? targetDay;
    const hasCalEntry = prev.calendarDays.some((c) => c.dateIso === updatedDay.dateIso);
    const nextCalendarDays = hasCalEntry
      ? applyMealPlanToCalendarDays(
          { ...nextPlan, days: [updatedDay] },
          prev.calendarDays,
          prev.preferences.workSchedule,
          prev.preferences.servings
        )
      : prev.calendarDays;
    const updatedCalDay = hasCalEntry
      ? nextCalendarDays.find((c) => c.dateIso === updatedDay.dateIso)
      : undefined;

    emitTasteSignal({ signalType: 'dish_swapped', targetLabel: targetSlot.title });
    const buyText =
      regen.buyItems.length > 0
        ? ` · ${regen.buyItems.length} Einkaufsartikel neu berechnet`
        : ' · komplett aus Vorrat';
    setState((cur) => ({
      ...cur,
      mealPlan: nextPlan,
      calendarDays: nextCalendarDays,
      replanNotice: `${updatedDay.day} (${targetSlot.label}): „${regen.chosenRecipe.title}“ neu generiert${buyText}.`,
    }));

    if (serverMode) {
      void runServerMutation(
        async () => {
          await api.saveMealPlan(nextPlan);
          if (updatedCalDay) {
            await api.upsertCalendarDay(updatedCalDay.dateIso, updatedCalDay);
          }
        },
        { refresh: false }
      ).catch(() => {});
    }
  }

  function handleUpdateDaySchedule(
    dayIndex: number,
    mode: DayScheduleType | 'away' | 'eating_out',
    replanSlots = true
  ) {
    const prev = stateRef.current;
    const targetDay = prev.mealPlan.days[dayIndex];
    if (!targetDay) return;

    const baseSchedule = prev.preferences.workSchedule ?? DEFAULT_WORK_SCHEDULE;
    const nextSchedule: WorkScheduleConfig = {
      ...baseSchedule,
      weekdayTypes: { ...baseSchedule.weekdayTypes },
    };
    if (mode === 'away' || mode === 'eating_out') {
      nextSchedule.dateAwayModes = {
        ...(baseSchedule.dateAwayModes ?? {}),
        [targetDay.dateIso]: mode,
      };
    } else {
      nextSchedule.dateScheduleTypes = {
        ...(baseSchedule.dateScheduleTypes ?? {}),
        [targetDay.dateIso]: mode,
      };
      if (baseSchedule.dateAwayModes?.[targetDay.dateIso]) {
        const restAway = { ...baseSchedule.dateAwayModes };
        delete restAway[targetDay.dateIso];
        if (Object.keys(restAway).length > 0) {
          nextSchedule.dateAwayModes = restAway;
        } else {
          delete nextSchedule.dateAwayModes;
        }
      }
    }

    const isActiveEdit = resolveDayPlanStatus(targetDay, prev.mealPlan) === 'active';
    const nextPlanRaw = updateDayScheduleAndReplan({
      mealPlan: prev.mealPlan,
      dayIndex,
      mode,
      replanActiveSlots: replanSlots,
      inventory: prev.inventory,
      offers: prev.offers,
      preferences: { ...prev.preferences, workSchedule: nextSchedule },
      equipment: prev.equipment,
      excludedRules: prev.excludedRules,
      calendarDays: prev.calendarDays,
      cookedComponents: prev.cookedComponents,
      stapleRules: prev.stapleRules,
      todayIso,
    });
    const nextPlan: MealPlan = isActiveEdit
      ? { ...nextPlanRaw, hasUnappliedShoppingDiff: true }
      : nextPlanRaw;

    const updatedDay = nextPlan.days[dayIndex] ?? targetDay;
    const existingCal = prev.calendarDays.find((c) => c.dateIso === updatedDay.dateIso);
    const shouldSyncCal = Boolean(existingCal) || mode === 'away' || mode === 'eating_out';
    const isSwitchingToCook = mode !== 'away' && mode !== 'eating_out';
    const nextCalendarDays = shouldSyncCal
      ? applyMealPlanToCalendarDays(
          { ...nextPlan, days: [updatedDay] },
          prev.calendarDays,
          nextSchedule,
          prev.preferences.servings,
          isSwitchingToCook ? { clearedAwayDates: new Set([updatedDay.dateIso]) } : undefined
        )
      : prev.calendarDays;
    const updatedCalDay = shouldSyncCal
      ? nextCalendarDays.find((c) => c.dateIso === updatedDay.dateIso)
      : undefined;

    const modeNotice =
      mode === 'eating_out'
        ? 'als „Auswärts“ markiert'
        : mode === 'away'
          ? 'als „Kein Kochen“ markiert'
          : 'Tagesrhythmus aktualisiert';

    setState((cur) => ({
      ...cur,
      mealPlan: nextPlan,
      calendarDays: nextCalendarDays,
      preferences: {
        ...cur.preferences,
        workSchedule: nextSchedule,
      },
      replanNotice: `${updatedDay.day}: ${modeNotice}.`,
    }));

    if (serverMode) {
      void runServerMutation(
        async () => {
          await api.saveMealPlan(nextPlan);
          await api.patchPreferences({ workSchedule: nextSchedule });
          if (updatedCalDay) {
            await api.upsertCalendarDay(updatedCalDay.dateIso, updatedCalDay);
          }
        },
        { refresh: false }
      ).catch(() => {});
    }
  }

  function handleUpdateDayServings(dayIndex: number, servings: number) {
    const prev = stateRef.current;
    const targetDay = prev.mealPlan.days[dayIndex];
    if (!targetDay) return;
    const clamped = Math.max(1, Math.min(12, Math.round(servings)));
    const defaultServings = Math.max(1, Math.round(prev.preferences.servings || 1));
    const baseSchedule = prev.preferences.workSchedule ?? DEFAULT_WORK_SCHEDULE;
    const nextSchedule = setDateServingsOverride(
      baseSchedule,
      targetDay.dateIso,
      clamped === defaultServings ? null : clamped
    );
    const isActiveEdit = resolveDayPlanStatus(targetDay, prev.mealPlan) === 'active';
    const nextPlanRaw = updateDayServingsAndRecalculate({
      mealPlan: prev.mealPlan,
      dayIndex,
      servings: clamped,
      inventory: prev.inventory,
      offers: prev.offers,
      preferences: { ...prev.preferences, workSchedule: nextSchedule },
      todayIso,
    });
    const nextPlan: MealPlan = isActiveEdit
      ? { ...nextPlanRaw, hasUnappliedShoppingDiff: true }
      : nextPlanRaw;
    const updatedDay = nextPlan.days[dayIndex] ?? targetDay;
    const existingCal = prev.calendarDays.find((c) => c.dateIso === updatedDay.dateIso);
    const nextCalendarDays = existingCal
      ? prev.calendarDays.map((c) =>
          c.dateIso === updatedDay.dateIso ? { ...c, servings: clamped } : c
        )
      : prev.calendarDays;
    const updatedCalDay = existingCal
      ? nextCalendarDays.find((c) => c.dateIso === updatedDay.dateIso)
      : undefined;

    setState((cur) => ({
      ...cur,
      mealPlan: nextPlan,
      calendarDays: nextCalendarDays,
      preferences: {
        ...cur.preferences,
        workSchedule: nextSchedule,
      },
      replanNotice:
        clamped === defaultServings
          ? `${updatedDay.day}: Portionen wieder auf Standard (${defaultServings} P.) gesetzt.`
          : `${updatedDay.day}: Portionen auf ${clamped} P. angepasst.`,
    }));

    if (serverMode) {
      void runServerMutation(
        async () => {
          await api.saveMealPlan(nextPlan);
          await api.patchPreferences({ workSchedule: nextSchedule });
          if (updatedCalDay) {
            await api.upsertCalendarDay(updatedCalDay.dateIso, updatedCalDay);
          }
        },
        { refresh: false }
      ).catch(() => {});
    }
  }

  function handleCopyDayOrSlot(
    sourceDayIndex: number,
    targetDayIndex: number,
    opts?: { sourceSlotId?: string; asBatchLeftover?: boolean }
  ) {
    const prev = stateRef.current;
    const srcDay = prev.mealPlan.days[sourceDayIndex];
    const dstDay = prev.mealPlan.days[targetDayIndex];
    if (!srcDay || !dstDay || sourceDayIndex === targetDayIndex) return;
    const isActiveEdit = resolveDayPlanStatus(dstDay, prev.mealPlan) === 'active';
    const nextPlanRaw = copyDayOrSlotToTargetDate({
      mealPlan: prev.mealPlan,
      sourceDayIndex,
      targetDayIndex,
      sourceSlotId: opts?.sourceSlotId,
      asBatchLeftover: opts?.asBatchLeftover,
      inventory: prev.inventory,
      offers: prev.offers,
      preferences: prev.preferences,
      todayIso,
    });
    const nextPlan: MealPlan = isActiveEdit
      ? { ...nextPlanRaw, hasUnappliedShoppingDiff: true }
      : nextPlanRaw;
    const updatedDst = nextPlan.days[targetDayIndex] ?? dstDay;
    const hasCalEntry = prev.calendarDays.some((c) => c.dateIso === updatedDst.dateIso);
    const nextCalendarDays = hasCalEntry
      ? applyMealPlanToCalendarDays(
          { ...nextPlan, days: [updatedDst] },
          prev.calendarDays,
          prev.preferences.workSchedule,
          prev.preferences.servings
        )
      : prev.calendarDays;
    const updatedCalDay = hasCalEntry
      ? nextCalendarDays.find((c) => c.dateIso === updatedDst.dateIso)
      : undefined;

    setState((cur) => ({
      ...cur,
      mealPlan: nextPlan,
      calendarDays: nextCalendarDays,
      replanNotice: opts?.asBatchLeftover
        ? `${srcDay.day} als 0-€-Batch-Rest auf ${updatedDst.day} eingeplant.`
        : `${srcDay.day} auf ${updatedDst.day} kopiert.`,
    }));

    if (serverMode) {
      void runServerMutation(
        async () => {
          await api.saveMealPlan(nextPlan);
          if (updatedCalDay) {
            await api.upsertCalendarDay(updatedCalDay.dateIso, updatedCalDay);
          }
        },
        { refresh: false }
      ).catch(() => {});
    }
  }

  function handleUpdateSlotIngredients(
    dayIndex: number,
    slotEntryId: string,
    customIngredients: CustomDishIngredient[]
  ) {
    const prev = stateRef.current;
    const nextPlan = updateSlotCustomIngredients({
      mealPlan: prev.mealPlan,
      dayIndex,
      slotEntryId,
      customIngredients,
      inventory: prev.inventory,
      offers: prev.offers,
      preferences: prev.preferences,
      todayIso,
    });
    const day = nextPlan.days[dayIndex];
    setState((cur) => ({
      ...cur,
      mealPlan: nextPlan,
      replanNotice: day
        ? `${day.day}: Zutaten-Unterslot aktualisiert (${customIngredients.length} Zutat${customIngredients.length === 1 ? '' : 'en'}).`
        : 'Zutaten aktualisiert.',
    }));
    if (serverMode) {
      void runServerMutation(() => api.saveMealPlan(nextPlan), { refresh: false }).catch(() => {});
    }
  }

  function handleSetSlotConsumptionStatus(
    dayIndex: number,
    slotEntryId: string,
    status: SlotConsumptionStatus,
    opts?: { actualEatenTitle?: string; deductPantry?: boolean }
  ) {
    const prev = stateRef.current;
    const targetDay = prev.mealPlan.days[dayIndex];
    const targetSlot = targetDay?.slots?.find((s) => s.id === slotEntryId);
    if (!targetDay || !targetSlot) return;

    let nextInventory = prev.inventory;
    let didDeduct = Boolean(targetSlot.pantryDeducted);
    if (
      status === 'eaten' &&
      opts?.deductPantry &&
      !targetSlot.pantryDeducted &&
      (targetSlot.usedFromPantry.length > 0 || (targetSlot.ingredientDetails?.length ?? 0) > 0)
    ) {
      const targetSrv = Math.max(1, targetSlot.servings || targetDay.servings || prev.preferences.servings || 1);
      const consumed = applyMultiServingConsumption(prev.inventory, {
        ingredients: (targetSlot.ingredientDetails ?? []).map((d) => ({ name: d.name, amount: d.amount })),
        usedIngredients: targetSlot.usedFromPantry,
        baseServings: Math.max(1, targetSlot.servings || 1),
        targetServings: targetSrv,
        todayIso,
      });
      nextInventory = consumed.nextInventory;
      didDeduct = true;
    }

    const nextPlan = setSlotConsumptionStatus({
      mealPlan: prev.mealPlan,
      dayIndex,
      slotEntryId,
      status,
      actualEatenTitle: opts?.actualEatenTitle,
      pantryDeducted: didDeduct,
      inventory: nextInventory,
      offers: prev.offers,
      preferences: prev.preferences,
      todayIso,
    });

    const notice =
      status === 'eaten'
        ? `„${targetSlot.title}“ abgehakt ✓${didDeduct && !targetSlot.pantryDeducted ? ' (Vorrat abgebucht)' : ''}.`
        : status === 'skipped'
          ? `„${targetSlot.title}“ entfallen — Zutaten bleiben frei & Einkauf aktualisiert.`
          : status === 'ate_other'
            ? `${targetDay.day}: „${opts?.actualEatenTitle?.trim() || 'Anderes Gericht'}“ statt „${targetSlot.title}“ eingetragen.`
            : `„${targetSlot.title}“ wieder als geplant markiert.`;

    setState((cur) => ({
      ...cur,
      inventory: nextInventory,
      mealPlan: nextPlan,
      replanNotice: notice,
    }));

    if (serverMode) {
      void runServerMutation(
        async () => {
          await api.saveMealPlan(nextPlan);
        },
        { refresh: false }
      ).catch(() => {});
    }
  }

  function handleSwapMealSlots(
    sourceDayIndex: number,
    sourceSlotId: string,
    targetDayIndex: number,
    targetSlotId?: string
  ) {
    const prev = stateRef.current;
    const srcDay = prev.mealPlan.days[sourceDayIndex];
    const dstDay = prev.mealPlan.days[targetDayIndex];
    if (!srcDay || !dstDay) return;
    const isActiveEdit =
      resolveDayPlanStatus(srcDay, prev.mealPlan) === 'active' ||
      resolveDayPlanStatus(dstDay, prev.mealPlan) === 'active';
    const nextPlanRaw = swapOrMoveMealSlots({
      mealPlan: prev.mealPlan,
      sourceDayIndex,
      sourceSlotId,
      targetDayIndex,
      targetSlotId,
      inventory: prev.inventory,
      offers: prev.offers,
      preferences: prev.preferences,
      todayIso,
    });
    const nextPlan: MealPlan = isActiveEdit
      ? { ...nextPlanRaw, hasUnappliedShoppingDiff: true }
      : nextPlanRaw;
    const nextCalendarDays = applyMealPlanToCalendarDays(
      nextPlan,
      prev.calendarDays,
      prev.preferences.workSchedule,
      prev.preferences.servings
    );

    setState((cur) => ({
      ...cur,
      mealPlan: nextPlan,
      calendarDays: nextCalendarDays,
      replanNotice: `${srcDay.day} ⇄ ${dstDay.day} getauscht — Einkaufsliste angepasst.`,
    }));

    if (serverMode) {
      void runServerMutation(() => api.saveMealPlan(nextPlan), { refresh: false }).catch(() => {});
    }
  }

  function handleAutoResolveExpiryConflicts(): {
    movedItems: number;
    remainingItems: number;
    message: string;
  } {
    const prev = stateRef.current;
    const closedShopDates = computeClosedShopDatesForPlan(
      prev.mealPlan.days,
      todayIso,
      prev.preferences,
      prev.calendarDays,
      prev.mealPlan.shoppingSchedule
    );
    const conflictOpts = {
      closedShopDates,
      federalState: prev.preferences.federalState,
    };
    const beforeConflicts = findExpiryScheduleConflicts(
      prev.inventory,
      prev.mealPlan.days,
      todayIso,
      conflictOpts
    );
    if (beforeConflicts.length === 0) {
      return { movedItems: 0, remainingItems: 0, message: 'Keine Ablauf-Konflikte offen.' };
    }
    const resolvedDays = autoResolveExpiryConflictsOnPlan(
      prev.mealPlan.days,
      prev.inventory,
      todayIso,
      conflictOpts
    );
    const nextPlan = refreshMealPlanWithLiveData(
      { ...prev.mealPlan, days: resolvedDays },
      {
        inventory: prev.inventory,
        offers: prev.offers,
        preferences: prev.preferences,
        todayIso,
      }
    );
    const nextCalendarDays = applyMealPlanToCalendarDays(
      nextPlan,
      prev.calendarDays,
      prev.preferences.workSchedule,
      prev.preferences.servings
    );
    const afterConflicts = findExpiryScheduleConflicts(
      prev.inventory,
      nextPlan.days,
      todayIso,
      conflictOpts
    );
    const beforeItemCount = new Set(beforeConflicts.map((c) => c.itemId)).size;
    const afterItemCount = new Set(afterConflicts.map((c) => c.itemId)).size;
    const fixedItemsCount = Math.max(0, beforeItemCount - afterItemCount);
    const notice =
      afterConflicts.length === 0
        ? 'Alle frischen Artikel wurden erfolgreich vor ihr Ablaufdatum vorgezogen.'
        : fixedItemsCount > 0
          ? `${fixedItemsCount} Artikel vorgezogen — übrige Artikel kannst du einfrieren (+90 T.) oder ausblenden.`
          : 'Kein passender Tausch ohne geschlossenen Einkaufstag frei — einfrieren (+90 T.) oder ausblenden.';
    setState((cur) => ({
      ...cur,
      mealPlan: nextPlan,
      calendarDays: nextCalendarDays,
      replanNotice: notice,
    }));
    if (serverMode) {
      void runServerMutation(() => api.saveMealPlan(nextPlan), { refresh: false }).catch(() => {});
    }
    return { movedItems: fixedItemsCount, remainingItems: afterItemCount, message: notice };
  }

  function handleFreezeExpiringItem(itemId: string) {
    const prev = stateRef.current;
    const target = prev.inventory.find((i) => i.id === itemId);
    if (!target) return;
    const extendedExpiry = addDaysIso(90, new Date(`${todayIso}T12:00:00`));
    const nextInventory = prev.inventory.map((it) =>
      it.id === itemId
        ? {
            ...it,
            storageLocation: 'Gefrierfach' as const,
            expiresAt: extendedExpiry,
            shelfLifeDays: Math.max(it.shelfLifeDays, 90),
            status: 'Vorrat (haltbar)' as const,
            stock: it.stock
              ? {
                  ...it.stock,
                  openUnits: it.stock.openUnits.map((u) => ({
                    ...u,
                    expiresAt: extendedExpiry,
                  })),
                }
              : undefined,
          }
        : it
    );
    const nextPlan = refreshMealPlanWithLiveData(prev.mealPlan, {
      inventory: nextInventory,
      offers: prev.offers,
      preferences: prev.preferences,
      todayIso,
    });
    setState((cur) => ({
      ...cur,
      inventory: nextInventory,
      mealPlan: nextPlan,
      replanNotice: `„${target.name}“ ins Gefrierfach verschoben (neues MHD ${extendedExpiry.slice(8, 10)}.${extendedExpiry.slice(5, 7)}.).`,
    }));
    if (serverMode) {
      syncInventoryDiffToServer(prev.inventory, nextInventory);
      void runServerMutation(() => api.saveMealPlan(nextPlan), { refresh: false }).catch(() => {});
    }
  }

  function handleUpdateFavoriteDishes(nextFavorites: FavoriteDishEntry[]) {
    handleUpdatePreferences({ favoriteDishes: nextFavorites });
  }

  async function handleSaveCustomRecipe(recipe: RecipeCard, isEdit: boolean) {
    if (serverMode) {
      setServerBusy((c) => c + 1);
      try {
        const numericId = recipe.id.replace(/^custom-/, '');
        const res =
          isEdit && /^\d+$/.test(numericId)
            ? await api.updateCustomRecipe(numericId, recipe)
            : await api.createCustomRecipe(recipe);
        const saved = res.recipe;
        setState((prev) => {
          const list = prev.customRecipes ?? [];
          const next = isEdit
            ? list.map((r) => (r.id === recipe.id || r.id === saved.id ? saved : r))
            : [saved, ...list.filter((r) => r.id !== saved.id)];
          return { ...prev, customRecipes: next };
        });
      } finally {
        setServerBusy((c) => Math.max(0, c - 1));
      }
      return;
    }
    setState((prev) => {
      const list = prev.customRecipes ?? [];
      const localCard: RecipeCard = { ...recipe, isCustom: true };
      const next = isEdit
        ? list.map((r) => (r.id === localCard.id ? localCard : r))
        : [localCard, ...list];
      return { ...prev, customRecipes: next };
    });
  }

  async function handleDeleteCustomRecipe(id: string) {
    setState((prev) => ({
      ...prev,
      customRecipes: (prev.customRecipes ?? []).filter((r) => r.id !== id),
    }));
    if (serverMode) {
      const numericId = id.replace(/^custom-/, '');
      if (/^\d+$/.test(numericId)) {
        await runServerMutation(() => api.deleteCustomRecipe(numericId), { refresh: false }).catch(() => {});
      }
    }
  }

  async function handleImportRecipeUrl(url: string) {
    setServerBusy((c) => c + 1);
    try {
      return await api.importRecipeFromUrl(url, true);
    } finally {
      setServerBusy((c) => Math.max(0, c - 1));
    }
  }

  function handleGeneratePlanFromFavorites(daysCount: number) {
    const prev = stateRef.current;
    const favs = prev.preferences.favoriteDishes ?? [];
    const safeDays = Math.max(1, Math.min(28, Math.round(daysCount || 7)));
    const nextPlan = generatePlanFromFavoriteDishes({
      favoriteDishes: favs,
      daysCount: safeDays,
      startDateIso: todayIso,
      slotConfigs: prev.mealPlan.slotConfigs ?? prev.preferences.mealSlots,
      calendarDays: prev.calendarDays,
      inventory: prev.inventory,
      offers: prev.offers,
      preferences: prev.preferences,
      todayIso,
    });
    setState((cur) => ({
      ...cur,
      mealPlan: nextPlan,
      preferences: { ...cur.preferences, defaultPlanDays: safeDays },
      replanNotice:
        favs.length > 0
          ? `${safeDays}-Tage-Plan automatisch aus deinen ${favs.length} Wunschgerichten erstellt.`
          : `${safeDays}-Tage-Plan automatisch erstellt.`,
    }));
    if (serverMode) {
      void runServerMutation(
        async () => {
          await api.saveMealPlan(nextPlan);
          await api.patchPreferences({ defaultPlanDays: safeDays });
        },
        { refresh: false }
      ).catch(() => {});
    }
  }

  function handleReconcilePlannedShoppingList() {
    const prev = stateRef.current;
    const livePlan: MealPlan = {
      ...refreshMealPlanWithLiveData(prev.mealPlan, {
        inventory: prev.inventory,
        offers: prev.offers,
        preferences: prev.preferences,
        todayIso,
      }),
      hasUnappliedShoppingDiff: false,
    };
    const fallbackStore =
      prev.preferences.defaultShoppingStore ||
      prev.preferences.selectedStores[0] ||
      'Beliebig';
    const rec = buildReconciliationPlan(livePlan, prev.shoppingList, fallbackStore);
    const removeIds = new Set(rec.toRemoveItems.map((i) => i.id));

    setState((cur) => {
      const pruned = removeIds.size > 0
        ? cur.shoppingList.filter((item) => !removeIds.has(item.id))
        : cur.shoppingList;
      return {
        ...cur,
        mealPlan: livePlan,
        shoppingList: rec.toAdd.length > 0 ? mergeShoppingItems(pruned, rec.toAdd, []) : pruned,
        replanNotice: rec.message,
      };
    });

    if (
      serverMode &&
      (rec.toAdd.length > 0 || rec.toRemoveItems.length > 0 || prev.mealPlan.hasUnappliedShoppingDiff)
    ) {
      void runServerMutation(
        async () => {
          await api.saveMealPlan(livePlan);
          if (rec.toRemoveItems.length > 0) {
            const payload: Record<string, { action: ShoppingAction; item: string; category: string }> = {};
            for (const s of rec.toRemoveItems) {
              payload[s.id] = { action: 'remove', item: s.item, category: s.category };
            }
            await api.applyShoppingActions(payload);
          }
          for (const buy of rec.toAdd) {
            await api.createShoppingItem(buy);
          }
        },
        { refresh: rec.toAdd.length > 0 || rec.toRemoveItems.length > 0 }
      ).catch(() => {});
    }
  }

  function handleReplanWeek(opts?: { mustIncludePantryIds?: string[] }) {
    pushQueueNotice('Smart-Wochenplan', 'Smart-Planer', 800);
    const prev = stateRef.current;
    const explicitIds = Array.isArray(opts?.mustIncludePantryIds)
      ? opts!.mustIncludePantryIds.filter(Boolean)
      : [];
    const isTargetedUrgentReplan = explicitIds.length > 0;
    const hasPlannedMeals = prev.mealPlan.days.some(
      (d) => Boolean(d.mealTitle) || (d.slots?.length ?? 0) > 0
    );
    const formatListWithOverflow = (names: string[], max = 4) =>
      names.length > max ? `${names.slice(0, max).join(', ')} (+${names.length - max} weitere)` : names.join(', ');

    if (isTargetedUrgentReplan && hasPlannedMeals) {
      const integrated = integrateUrgentPantryItemsIntoPlan({
        mealPlan: prev.mealPlan,
        targetItemIds: explicitIds,
        inventory: prev.inventory,
        offers: prev.offers,
        preferences: prev.preferences,
        excludedRules: prev.excludedRules,
        equipment: prev.equipment,
        todayIso,
      });
      const addedList = integrated.addedNames;
      const unplacedNames = integrated.unplacedItems.map((i) => i.name);
      let replanNotice: string | null = null;
      if (addedList.length > 0 && unplacedNames.length === 0) {
        replanNotice = `Ergänzt (${integrated.patchedSlotCount} Slot${integrated.patchedSlotCount === 1 ? '' : 's'} angepasst, übrige Vorräte behalten): ${formatListWithOverflow(addedList, 5)}.`;
      } else if (addedList.length > 0 && unplacedNames.length > 0) {
        replanNotice = `Ergänzt: ${formatListWithOverflow(addedList, 4)} · Nicht ohne Verdrängung/Regelkonflikt passend: ${formatListWithOverflow(unplacedNames, 3)} (im Hinweis unten geparkt).`;
      } else if (unplacedNames.length > 0) {
        replanNotice = `Für ${formatListWithOverflow(unplacedNames, 3)} passt aktuell kein freier Slot ohne andere offene Vorräte zu verdrängen — im Hinweis unten geparkt.`;
      }
      setState((cur) => ({
        ...cur,
        mealPlan: integrated.mealPlan,
        replanNotice,
      }));
      if (serverMode) {
        void runServerMutation(() => api.saveMealPlan(integrated.mealPlan), { refresh: false }).catch(() => {});
      }
      return;
    }

    const allActiveUrgentItems = prev.inventory.filter(
      (item) =>
        item.quantity > 0 &&
        !isLongLifeCondimentItem(item) &&
        !isShelfStableNonCriticalItem(item) &&
        isItemUrgentOrCriticalFood(item, { includeOpen: true, refIso: todayIso })
    );
    const seenIds = new Set<string>();
    const mergedCandidateItems: InventoryItem[] = [];
    const pushById = (id: string) => {
      if (seenIds.has(id)) return;
      const found = prev.inventory.find((i) => i.id === id && i.quantity > 0);
      if (found) {
        seenIds.add(id);
        mergedCandidateItems.push(found);
      }
    };
    if (isTargetedUrgentReplan) {
      for (const id of explicitIds) pushById(id);
    } else {
      for (const item of allActiveUrgentItems) pushById(item.id);
    }

    const { schedulable: schedulableUrgent } = partitionUnscheduledUrgentPantryItems(
      mergedCandidateItems,
      {
        preferences: prev.preferences,
        excludedRules: prev.excludedRules,
        equipment: prev.equipment,
        todayIso,
      }
    );
    const effectiveMustIncludeIds = (
      schedulableUrgent.length > 0
        ? schedulableUrgent.map((i) => i.id)
        : explicitIds.length > 0
          ? explicitIds
          : []
    ).slice(0, 24);

    const prevFirstIso = prev.mealPlan.days[0]?.dateIso;
    const effectiveStartDateIso =
      hasPlannedMeals && prevFirstIso && prevFirstIso >= todayIso ? prevFirstIso : todayIso;

    const existingGoals = {
      prioritizePantry: true,
      strictCheapOffersOnly: prev.mealPlan.strictCheapOffersOnly ?? true,
      tightBudgetMode: Boolean(prev.mealPlan.tightBudgetMode),
      focusBatchMode: Boolean(prev.mealPlan.focusBatchMode),
      includeBatchLeftovers: Boolean(
        prev.mealPlan.focusBatchMode || prev.preferences.planLeftovers
      ),
    };

    const prevReservedSnapshot = prev.mealPlan.reservedRecipesSnapshot ?? [];
    const samePlanWindow = Boolean(
      prev.mealPlan.days?.[0]?.dateIso && prev.mealPlan.days[0].dateIso === effectiveStartDateIso
    );
    const effectiveReservedRecipes: ReservedRecipe[] = (() => {
      const live = prev.reservedRecipes ?? [];
      if (!samePlanWindow || prevReservedSnapshot.length === 0) return live;
      const merged: ReservedRecipe[] = [...live];
      const seenIds = new Set(merged.map((r) => r.id));
      const seenTitles = new Set(merged.map((r) => r.recipe.title.trim().toLowerCase()));
      for (const snap of prevReservedSnapshot) {
        const titleKey = snap.recipe.title.trim().toLowerCase();
        if (seenIds.has(snap.id) || seenTitles.has(titleKey)) continue;
        seenIds.add(snap.id);
        seenTitles.add(titleKey);
        merged.push(snap);
      }
      return merged;
    })();

    const nextPlan = generateGuidedMealPlan({
      todayIso,
      startDateIso: effectiveStartDateIso,
      planDaysCount: prev.mealPlan.days.length || prev.preferences.defaultPlanDays || 7,
      planBudgetEur: prev.mealPlan.planBudgetEur ?? cookingPacing.weeklyTarget,
      slotConfigs: prev.mealPlan.slotConfigs ?? prev.preferences.mealSlots,
      workSchedule: prev.preferences.workSchedule,
      shoppingSchedule: prev.mealPlan.shoppingSchedule ?? prev.preferences.shoppingSchedule,
      inventory: prev.inventory,
      offers: prev.offers,
      preferences: prev.preferences,
      excludedRules: prev.excludedRules,
      calendarDays: prev.calendarDays,
      cookedComponents: prev.cookedComponents,
      stapleRules: prev.stapleRules ?? [],
      equipment: prev.equipment,
      scenario: prev.mealPlan.scenario,
      goals: existingGoals,
      ...(isTargetedUrgentReplan
        ? {}
        : { avoidTitles: prev.mealPlan.days.map((d) => d.mealTitle) }),
      mustIncludePantryIds: effectiveMustIncludeIds,
      skippedBuyKeys: prev.mealPlan.skippedBuyKeys,
      offerOverrides: prev.mealPlan.offerOverrides,
      reservedRecipes: effectiveReservedRecipes,
      ignoreCalendarAwayModes: true,
      ignoreCalendarDisabledSlots: true,
      ignoreCalendarScheduleTypes: true,
    });
    const draftPlan: MealPlan = {
      ...nextPlan,
      mustIncludePantryIds: effectiveMustIncludeIds,
      reviewStatus: 'draft',
    };
    const requestedItems = prev.inventory.filter((i) =>
      (isTargetedUrgentReplan ? explicitIds : effectiveMustIncludeIds).includes(i.id)
    );
    const stillMissingRequested = findUnscheduledUrgentPantryItems(
      requestedItems,
      draftPlan.days,
      undefined,
      Math.max(12, requestedItems.length),
      todayIso
    );
    const stillMissingIds = new Set(stillMissingRequested.map((i) => i.id));
    const scheduledNames = requestedItems
      .filter((i) => !stillMissingIds.has(i.id))
      .map((i) => i.name);

    let replanNotice: string | null = null;
    if (requestedItems.length === 0) {
      replanNotice = `Wochenplan-Entwurf mit aktuellem Vorrat (${prev.inventory.filter((i) => i.quantity > 0).length} Artikel) & Präferenzen neu optimiert.`;
    } else if (stillMissingRequested.length === 0) {
      replanNotice = `Wochenplan optimiert — eingeplant: ${formatListWithOverflow(scheduledNames, 5)}.`;
    } else if (scheduledNames.length > 0) {
      replanNotice = `Wochenplan optimiert (${formatListWithOverflow(scheduledNames, 4)} eingeplant).`;
    } else {
      replanNotice = isTargetedUrgentReplan
        ? `Für ${formatListWithOverflow(stillMissingRequested.map((i) => i.name), 3)} gibt es aktuell kein passendes Rezept innerhalb deiner Regeln — bleibt ruhig im Vorrat.`
        : null;
    }

    setState((cur) => ({
      ...cur,
      mealPlan: draftPlan,
      replanNotice,
    }));
    if (serverMode) {
      void runServerMutation(() => api.saveMealPlan(draftPlan), { refresh: false }).catch(() => {});
    }
  }

  function handleApplyPlannedShoppingUpdates(payload: {
    actions: Record<string, import('./lib/types').PlannedShoppingRowAction>;
    favoritesToToggle?: string[];
    unskipKeys?: string[];
    offerOverridesPatch?: Record<string, import('./lib/types').MealPlanOfferOverride | null>;
    stapleWatchItems?: import('./lib/types').PlannedShoppingItem[];
    reworkPlan?: boolean;
  }) {
    const prev = stateRef.current;
    const currentItems = prev.mealPlan.plannedShoppingList ?? [];
    const byKey = new Map(currentItems.map((item) => [item.key, item]));

    const nextSkippedSet = new Set(prev.mealPlan.skippedBuyKeys ?? []);
    for (const uk of payload.unskipKeys ?? []) {
      nextSkippedSet.delete(uk);
    }

    const nextOfferOverrides: Record<string, import('./lib/types').MealPlanOfferOverride> = {
      ...(prev.mealPlan.offerOverrides ?? {}),
    };
    if (payload.offerOverridesPatch) {
      for (const [k, val] of Object.entries(payload.offerOverridesPatch)) {
        if (val === null) delete nextOfferOverrides[k];
        else nextOfferOverrides[k] = val;
      }
    }

    let nextInventory = [...prev.inventory];
    const addedInventoryItems: InventoryItem[] = [];
    let nextExcludedRules = [...prev.excludedRules];
    const createdExclusionPayloads: Array<Omit<ExcludedRule, 'id'>> = [];
    let nextShoppingList = [...prev.shoppingList];
    const shoppingItemsToAdd: Array<{
      item: string;
      store: string;
      offerStore?: string;
      offerProduct?: string;
      offerPrice?: number;
      note?: string;
      plannedBuyDate?: string;
      plannedBuyLabel?: string;
    }> = [];
    const nextPreferredFoods = new Set(prev.preferences.preferredFoods ?? []);
    const nextDislikesSet = new Set(
      (prev.preferences.dislikes || '')
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    );
    let nextStapleRules = [...(prev.stapleRules ?? [])];

    const ensureFavorite = (label: string, enable: boolean) => {
      const clean = label.trim();
      if (!clean) return;
      if (enable) {
        nextPreferredFoods.add(clean);
      } else {
        for (const existing of Array.from(nextPreferredFoods)) {
          if (existing.toLowerCase() === clean.toLowerCase() || matchesWithSynonyms(existing, clean)) {
            nextPreferredFoods.delete(existing);
          }
        }
      }
      const existingIdx = nextStapleRules.findIndex((r) => matchesWithSynonyms(r.name, clean));
      if (existingIdx >= 0) {
        nextStapleRules[existingIdx] = { ...nextStapleRules[existingIdx]!, liked: enable };
      } else if (enable) {
        nextStapleRules.unshift({
          id: `staple-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: clean,
          minQuantity: 1,
          defaultAmount: '1 Packung',
          category: 'Trocken & Konserven',
          group: 'kueche',
          buyStrategy: 'only_offer',
          liked: true,
          enabled: true,
        });
      }
    };

    for (const favName of payload.favoritesToToggle ?? []) {
      const alreadyFav =
        Array.from(nextPreferredFoods).some((f) => matchesWithSynonyms(f, favName)) ||
        nextStapleRules.some((r) => r.liked && matchesWithSynonyms(r.name, favName));
      ensureFavorite(favName, !alreadyFav);
    }

    for (const watchItem of payload.stapleWatchItems ?? []) {
      if (!nextStapleRules.some((r) => matchesWithSynonyms(r.name, watchItem.name))) {
        nextStapleRules.unshift({
          id: `staple-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: watchItem.name,
          preferredVariant: watchItem.productLabel,
          minQuantity: 1,
          defaultAmount: '1 Packung',
          category: 'Trocken & Konserven',
          preferredStore: watchItem.store,
          group: 'kueche',
          buyStrategy: 'only_offer',
          liked: true,
          enabled: true,
        });
      }
    }

    let needsPlanRework = Boolean(payload.reworkPlan);
    let skippedCount = 0;
    let excludedCount = 0;
    let snoozedCount = 0;
    let haveCount = 0;
    let addedCount = 0;

    for (const [key, action] of Object.entries(payload.actions)) {
      const entry = byKey.get(key);
      if (!entry) continue;
      const baseSkipKey = entry.baseKey || key.replace(/__b\d+$/, '');
      if (action === 'add') {
        const ov = nextOfferOverrides[key] ?? nextOfferOverrides[baseSkipKey];
        const effStore = ov?.store || entry.store || prev.preferences.selectedStores[0] || 'Supermarkt';
        const effPrice = ov?.priceEur ?? entry.priceEur;
        const effIsOffer = ov ? ov.isOffer : entry.isOffer;
        const rawProd = ov?.productLabel || entry.productLabel;
        const cleanProd = rawProd ? cleanOfferDisplayName(rawProd) : undefined;
        const qty = entry.quantity ?? 1;
        const qtyPrefix = qty > 1 ? `${qty}× · ` : '';
        const needPrefix = entry.totalNeededLabel ? `Bedarf ${entry.totalNeededLabel} · ` : '';
        const mealsNote = entry.usedInMeals.slice(0, 3).join(', ');
        const cleanBuy = entry.plannedBuyLabel ? entry.plannedBuyLabel.replace(/^Einkauf\s+/i, '').trim() : '';
        const buyTag = cleanBuy ? `Einkauf ${cleanBuy}` : '';
        const noteBody = `${qtyPrefix}${needPrefix}${mealsNote}`.trim();
        const formattedNote =
          buyTag && noteBody
            ? `Wochenplan · ${buyTag} (${noteBody})`
            : buyTag
              ? `Wochenplan · ${buyTag}`
              : noteBody
                ? `Wochenplan (${noteBody})`
                : 'Wochenplan';
        shoppingItemsToAdd.push({
          item: cleanProd || entry.name,
          store: effStore,
          offerStore: effIsOffer ? effStore : undefined,
          offerProduct: cleanProd,
          offerPrice: effPrice,
          note: formattedNote,
          plannedBuyDate: entry.plannedBuyDate,
          plannedBuyLabel: entry.plannedBuyLabel,
        });
        addedCount += 1;
      } else if (action === 'skip_once') {
        nextSkippedSet.add(baseSkipKey);
        skippedCount += 1;
      } else if (action === 'exclude_always') {
        needsPlanRework = true;
        excludedCount += 1;
        nextSkippedSet.delete(key);
        nextSkippedSet.delete(baseSkipKey);
        const ruleName = entry.name.trim();
        nextDislikesSet.add(ruleName);
        nextExcludedRules = nextExcludedRules.filter(
          (r) => r.itemName.trim().toLowerCase() !== ruleName.toLowerCase()
        );
        const newRule: Omit<ExcludedRule, 'id'> = { itemName: ruleName, mode: 'never' };
        createdExclusionPayloads.push(newRule);
        nextExcludedRules.unshift({
          ...newRule,
          id: `excl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        });
        nextShoppingList = nextShoppingList.filter(
          (s) => !matchesWithSynonyms(ruleName, s.item) && !matchesWithSynonyms(ruleName, s.baseItem)
        );
      } else if (action === 'snooze') {
        needsPlanRework = true;
        snoozedCount += 1;
        nextSkippedSet.delete(key);
        const snoozeDays = Math.max(7, prev.mealPlan.days.length || 7);
        const ruleName = entry.name.trim();
        nextExcludedRules = nextExcludedRules.filter(
          (r) => r.itemName.trim().toLowerCase() !== ruleName.toLowerCase()
        );
        const newRule: Omit<ExcludedRule, 'id'> = {
          itemName: ruleName,
          mode: 'snooze',
          snoozeUntil: addDaysIso(snoozeDays, new Date(`${todayIso}T12:00:00Z`)),
        };
        createdExclusionPayloads.push(newRule);
        nextExcludedRules.unshift({
          ...newRule,
          id: `excl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        });
        nextShoppingList = nextShoppingList.filter(
          (s) => !matchesWithSynonyms(ruleName, s.item) && !matchesWithSynonyms(ruleName, s.baseItem)
        );
      } else if (action === 'have') {
        needsPlanRework = true;
        haveCount += 1;
        nextSkippedSet.delete(key);
        const itemLabel = entry.productLabel || entry.name;
        const profile = suggestShelfLifeProfile(itemLabel, 'Trocken & Konserven');
        const expiresAt = computeExpiresAt(profile.shelfLifeDays, new Date(`${todayIso}T12:00:00Z`));
        const newInv: InventoryItem = repairInventoryItem({
          id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: itemLabel,
          quantity: 1,
          amount: '',
          category: 'Trocken & Konserven',
          status: statusFromExpiry(expiresAt, todayIso),
          shelfLifeDays: profile.shelfLifeDays,
          expiresAt,
          iconKey: resolveIngredientIconKey(itemLabel),
          photoVerified: detectKnownBrands(itemLabel).length === 0,
          addedAt: todayIso,
        });
        addedInventoryItems.push(newInv);
        nextInventory = [newInv, ...nextInventory];
        nextShoppingList = nextShoppingList.filter(
          (s) => !matchesWithSynonyms(entry.name, s.item) && !matchesWithSynonyms(entry.name, s.baseItem)
        );
      } else if (action === 'favorite') {
        ensureFavorite(entry.name, true);
      }
    }

    if (shoppingItemsToAdd.length > 0) {
      nextShoppingList = mergeShoppingItems(nextShoppingList, shoppingItemsToAdd, []);
    }

    const nextPreferences: UserPreferences = {
      ...prev.preferences,
      preferredFoods: Array.from(nextPreferredFoods),
      dislikes: Array.from(nextDislikesSet).join(', '),
    };
    const nextSkippedKeys = Array.from(nextSkippedSet);

    if (needsPlanRework) {
      pushQueueNotice('Wochenplan neu berechnen', 'Smart-Planer', 900);
    }

    const nextPlan: MealPlan = needsPlanRework
      ? reworkMealPlanAfterShoppingUpdate({
          currentPlan: prev.mealPlan,
          calendarDays: prev.calendarDays,
          inventory: nextInventory,
          offers: prev.offers,
          preferences: nextPreferences,
          excludedRules: nextExcludedRules,
          cookedComponents: prev.cookedComponents,
          stapleRules: nextStapleRules,
          equipment: prev.equipment,
          todayIso,
          skippedBuyKeys: nextSkippedKeys,
          offerOverrides: nextOfferOverrides,
        })
      : refreshMealPlanWithLiveData(
          {
            ...prev.mealPlan,
            skippedBuyKeys: nextSkippedKeys,
            offerOverrides: nextOfferOverrides,
          },
          {
            inventory: nextInventory,
            offers: prev.offers,
            preferences: nextPreferences,
            todayIso,
          }
        );

    const summaryBits: string[] = [];
    if (addedCount > 0) summaryBits.push(`${addedCount}× auf Einkaufsliste`);
    if (skippedCount > 0) summaryBits.push(`${skippedCount}× diesmal übersprungen`);
    if (excludedCount > 0) summaryBits.push(`${excludedCount}× dauerhaft ausgeschlossen`);
    if (snoozedCount > 0) summaryBits.push(`${snoozedCount}× pausiert`);
    if (haveCount > 0) summaryBits.push(`${haveCount}× in Vorrat übernommen`);
    if ((payload.favoritesToToggle?.length ?? 0) > 0) summaryBits.push('Favoriten aktualisiert');
    if (payload.offerOverridesPatch && Object.keys(payload.offerOverridesPatch).length > 0) {
      summaryBits.push('Angebot getauscht');
    }

    const noticeText =
      needsPlanRework && (excludedCount > 0 || snoozedCount > 0)
        ? `Einkaufsliste aktualisiert (${summaryBits.join(', ')}) & Wochenplan ohne gemiedene Zutaten neu berechnet.`
        : summaryBits.length > 0
          ? `Geplante Einkaufsliste aktualisiert: ${summaryBits.join(', ')}.`
          : 'Geplante Einkaufsliste aktualisiert.';

    setState((cur) => ({
      ...cur,
      inventory: nextInventory,
      excludedRules: nextExcludedRules,
      preferences: nextPreferences,
      stapleRules: nextStapleRules,
      shoppingList: nextShoppingList,
      mealPlan: nextPlan,
      replanNotice: noticeText,
    }));

    if (serverMode) {
      void runServerMutation(
        async () => {
          for (const rulePayload of createdExclusionPayloads) {
            await api.createExclusion(rulePayload);
          }
          for (const shopPayload of shoppingItemsToAdd) {
            await api.createShoppingItem(shopPayload);
          }
          await api.patchPreferences({
            preferredFoods: nextPreferences.preferredFoods,
            dislikes: nextPreferences.dislikes,
            stapleRules: nextStapleRules,
          });
          await api.saveMealPlan(nextPlan);
        },
        { refresh: false }
      ).catch(() => {});
      if (addedInventoryItems.length > 0) {
        syncInventoryDiffToServer(prev.inventory, nextInventory);
      }
    }
  }

  function handleReplanDay(dayIdx: number, extraAvoidTitle?: string) {
    const prev = stateRef.current;
    const targetDayObj = prev.mealPlan.days[dayIdx];
    const swappedTitle = extraAvoidTitle || targetDayObj?.mealTitle || '';
    if (swappedTitle) {
      emitTasteSignal({ signalType: 'dish_swapped', targetLabel: swappedTitle });
    }
    pushQueueNotice('Tag neu planen', 'Smart-Planer', 800);
    const res = replanSingleDay({
      mealPlan: prev.mealPlan,
      dayIndex: dayIdx,
      inventory: prev.inventory,
      offers: prev.offers,
      preferences: prev.preferences,
      excludedRules: prev.excludedRules,
      calendarDays: prev.calendarDays,
      cookedComponents: prev.cookedComponents,
      stapleRules: prev.stapleRules ?? [],
      equipment: prev.equipment,
      todayIso,
      extraAvoidTitle,
    });
    if (!res.replacedDay) {
      setState((cur) => ({
        ...cur,
        replanNotice:
          'Für diesen Tag konnte keine alternative Mahlzeit innerhalb der aktiven Einschränkungen gefunden werden.',
      }));
      return;
    }
    const isActiveEdit = Boolean(
      targetDayObj && resolveDayPlanStatus(targetDayObj, prev.mealPlan) === 'active'
    );
    const updatedPlan: MealPlan = isActiveEdit
      ? { ...res.mealPlan, hasUnappliedShoppingDiff: true }
      : res.mealPlan;
    const syncedCalendar = applyMealPlanToCalendarDays(
      { ...updatedPlan, days: [res.replacedDay] },
      prev.calendarDays,
      prev.preferences.workSchedule,
      prev.preferences.servings
    );
    setState((cur) => ({
      ...cur,
      mealPlan: updatedPlan,
      calendarDays: syncedCalendar,
      replanNotice: `${res.replacedDay?.day || 'Tag'} auf „${res.replacedDay?.mealTitle || 'Neu geplant'}“ mit aktuellem Vorrat umgestellt.`,
    }));
    if (serverMode) {
      const updatedCalDay = syncedCalendar.find((c) => c.dateIso === res.replacedDay?.dateIso);
      void runServerMutation(
        async () => {
          await api.saveMealPlan(updatedPlan);
          if (updatedCalDay) {
            await api.upsertCalendarDay(updatedCalDay.dateIso, updatedCalDay);
          }
        },
        { refresh: false }
      ).catch(() => {});
    }
  }

  function handleAddExpense(entry: Omit<ExpenseEntry, 'id'>) {
    if (serverMode) {
      void runServerMutation(() => api.createExpense(entry)).catch(() => {});
      return;
    }
    setState((prev) => ({
      ...prev,
      expenses: [{ ...entry, id: `exp-${Date.now()}` }, ...prev.expenses],
    }));
  }

  function handleDeleteReceipt(id: string) {
    setState((prev) => ({
      ...prev,
      receipts: prev.receipts.filter((r) => r.id !== id),
    }));
    if (serverMode) {
      void runServerMutation(() => api.deleteReceipt(id)).catch(() => {});
    }
  }

  function handleUpdatePreferences(patch: Partial<UserPreferences>) {
    const {
      recipeModel: _rm,
      visionModel: _vm,
      llmPowerProfile: _lp,
      ...sanitizedPatch
    } = patch;
    if (Object.keys(sanitizedPatch).length === 0) return;
    const cur = stateRef.current.preferences;
    const next = { ...cur, ...sanitizedPatch };
    const locationFieldChanged =
      sanitizedPatch.postalCode !== undefined ||
      sanitizedPatch.city !== undefined ||
      sanitizedPatch.nearbyAreas !== undefined ||
      sanitizedPatch.aldiRegion !== undefined;
    const effectivePatch =
      locationFieldChanged && sanitizedPatch.locationHint === undefined
        ? {
            ...sanitizedPatch,
            locationHint: formatLocationHint(
              next.postalCode,
              next.city,
              next.nearbyAreas,
              next.aldiRegion
            ),
          }
        : sanitizedPatch;
    const prevDefaultServings = Math.max(1, cur.servings || 1);
    const rawNextServings =
      effectivePatch.servings !== undefined
        ? Math.max(1, Math.min(12, Math.round(effectivePatch.servings || 1)))
        : prevDefaultServings;
    const normalizedPatch =
      effectivePatch.servings !== undefined
        ? { ...effectivePatch, servings: rawNextServings }
        : effectivePatch;
    const servingsChanged =
      normalizedPatch.servings !== undefined && rawNextServings !== prevDefaultServings;
    const syncedPlan = servingsChanged
      ? syncMealPlanDefaultServings({
          mealPlan: stateRef.current.mealPlan,
          prevDefaultServings,
          nextDefaultServings: rawNextServings,
          workSchedule: next.workSchedule,
          calendarDays: stateRef.current.calendarDays,
          inventory: stateRef.current.inventory,
          offers: stateRef.current.offers,
          preferences: { ...next, servings: rawNextServings },
          todayIso,
        })
      : stateRef.current.mealPlan;
    const syncedCalendarDays = servingsChanged
      ? stateRef.current.calendarDays.map((c) => {
          if (c.dayMode !== 'normal') return c;
          const explicitOverride = next.workSchedule?.dateServings?.[c.dateIso];
          if (typeof explicitOverride === 'number' && explicitOverride > 0) return c;
          if (c.servings && c.servings !== prevDefaultServings) return c;
          return { ...c, servings: rawNextServings };
        })
      : stateRef.current.calendarDays;

    setState((prev) => ({
      ...prev,
      mealPlan: servingsChanged ? syncedPlan : prev.mealPlan,
      calendarDays: servingsChanged ? syncedCalendarDays : prev.calendarDays,
      preferences: { ...prev.preferences, ...normalizedPatch },
      ...(servingsChanged
        ? {
            replanNotice: `Standard-Portionen auf ${rawNextServings} ${rawNextServings === 1 ? 'Person' : 'Personen'} aktualisiert (individuelle Tagesmengen bleiben erhalten).`,
          }
        : {}),
    }));
    if (serverMode) {
      void runServerMutation(
        async () => {
          await api.patchPreferences(normalizedPatch);
          if (servingsChanged && syncedPlan !== stateRef.current.mealPlan) {
            await api.saveMealPlan(syncedPlan);
          }
        },
        { refresh: false }
      ).catch(() => {});
    }
  }

  function handleUpdateStapleRules(nextRules: StapleRule[]) {
    setState((prev) => ({ ...prev, stapleRules: nextRules }));
    if (serverMode) {
      void runServerMutation(() => api.patchPreferences({ stapleRules: nextRules }), {
        refresh: false,
      }).catch(() => {});
    }
  }

  function handleUpsertStapleRule(incoming: Omit<StapleRule, 'id'> & { id?: string }) {
    const cleanName = incoming.name.trim();
    if (!cleanName) return;
    const current = stateRef.current.stapleRules ?? [];
    const existing = current.find(
      (r) =>
        (incoming.id && r.id === incoming.id) ||
        matchesWithSynonyms(r.name, cleanName) ||
        (incoming.preferredVariant &&
          r.preferredVariant &&
          r.preferredVariant.toLowerCase() === incoming.preferredVariant.toLowerCase())
    );
    const nextRules: StapleRule[] = existing
      ? current.map((r) =>
          r.id === existing.id
            ? {
                ...r,
                ...incoming,
                name: incoming.name || r.name,
                id: existing.id,
                enabled: incoming.enabled ?? true,
              }
            : r
        )
      : [
          {
            ...incoming,
            name: cleanName,
            id:
              incoming.id ||
              `staple-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          },
          ...current,
        ];
    handleUpdateStapleRules(nextRules);
  }

  const renderInboxTab = () => (
    <InboxTab
      entries={state.inbox}
      inventory={state.inventory}
      offers={state.offers}
      selectedStores={state.preferences.selectedStores}
      serverMode={serverMode}
      allowExternalBarcodeLookup={serverMode || !state.preferences.privacy?.localOnlyStrict}
      todayIso={todayIso}
      display={effectiveDisplay}
      onChangeDisplay={handleChangeDisplay}
      onSwitchToMobile={isRealPhoneDevice ? () => setViewMode('mobile') : undefined}
      onOpenPhoneGuide={() => setDevicesModalOpen(true)}
      onStageScan={handleStageScan}
      onStageStructuredScan={handleStageStructuredScan}
      onUploadScanFiles={serverMode ? handleUploadScanFiles : undefined}
      onUploadReceiptText={serverMode ? handleUploadReceiptText : undefined}
      onUploadReceiptPdf={serverMode ? handleUploadReceiptPdf : undefined}
      onLookupBarcode={serverMode ? handleLookupBarcodeServer : handleLookupBarcodePreview}
      onAddFromBarcode={serverMode ? handleAddFromBarcodeServer : handleAddFromBarcodeLocal}
      onUpdateEntry={handleUpdateInboxEntry}
      onCommitScan={handleCommitScan}
      onDiscardScan={handleDiscardScan}
    />
  );

  const renderCookingTab = () => (
    <CookingTab
      inventory={state.inventory}
      diet={state.preferences.diet}
      hasScale={Boolean(state.equipment['Küchenwaage'])}
      cuisines={state.preferences.cuisines}
      cookingStyles={state.preferences.cookingStyles}
      preferredFoods={state.preferences.preferredFoods}
      spiceLevel={state.preferences.spiceLevel}
      equipment={state.equipment}
      todayIso={todayIso}
      display={effectiveDisplay}
      onChangeDisplay={handleChangeDisplay}
      unitSystem={state.preferences.unitSystem ?? 'metric'}
      onChangeUnitSystem={(unitSystem) => handleUpdatePreferences({ unitSystem })}
      excludedRules={state.excludedRules}
      plannedRecipes={state.plannedRecipes}
      reservedRecipes={state.reservedRecipes ?? []}
      cookedRecipes={state.cookedRecipes}
      customRecipes={state.customRecipes ?? []}
      offers={state.offers}
      storePlaces={state.preferences.storePlaces}
      selectedStores={state.preferences.selectedStores}
      activeCookRecipeId={state.activeCookRecipeId}
      checkedSteps={state.checkedCookSteps}
      onPlanRecipe={handlePlanRecipe}
      onReserveRecipe={handleReserveRecipe}
      onUnreserveRecipe={handleUnreserveRecipe}
      serverMode={serverMode}
      dislikes={state.preferences.dislikes}
      onToggleIngredientPreference={handleToggleIngredientPreference}
      canUndoPref={cookingPrefHistory.past.length > 0}
      canRedoPref={cookingPrefHistory.future.length > 0}
      onUndoPref={handleUndoCookingPref}
      onRedoPref={handleRedoCookingPref}
      prefHistoryLabels={cookingPrefHistory.past.map((entry) => entry.label)}
      onOpenPlannerTab={() => handleSelectTab('wochenplan')}
      initialSubTab={cookingFocusRequest}
      onSaveCustomRecipe={handleSaveCustomRecipe}
      onDeleteCustomRecipe={handleDeleteCustomRecipe}
      onImportRecipeUrl={serverMode ? handleImportRecipeUrl : undefined}
      onAddToShopping={(itemName, note) => {
        handleQuickAddShopping({
          item: itemName,
          note: note || 'Rezept-Zutat',
        });
      }}
      onRemovePlanned={(id) => {
        setState((prev) => ({
          ...prev,
          plannedRecipes: prev.plannedRecipes.filter((p) => p.id !== id),
        }));
        if (serverMode) {
          void runServerMutation(() => api.deletePlannedRecipe(id)).catch(() => {});
        }
      }}
      onSelectActiveCook={(activeCookRecipeId) =>
        setState((prev) => ({ ...prev, activeCookRecipeId }))
      }
      onToggleStep={(key) =>
        setState((prev) => ({
          ...prev,
          checkedCookSteps: { ...prev.checkedCookSteps, [key]: !prev.checkedCookSteps[key] },
        }))
      }
      onMarkCooked={handleMarkCooked}
      lastCookUndoLabel={lastCookUndo?.recipeTitle ?? null}
      onUndoLastCook={lastCookUndo ? handleUndoLastCook : undefined}
      onDismissCookUndo={() => setLastCookUndo(null)}
      onRunRescueNotice={() =>
        pushQueueNotice('Reste-Retter Rezepte', 'Lokale KI', 900)
      }
      onGenerateRescueLive={
        serverMode
          ? async (wish) => {
              setServerBusy((c) => c + 1);
              try {
                return await api.generateRescueRecipes(wish);
              } finally {
                setServerBusy((c) => Math.max(0, c - 1));
              }
            }
          : undefined
      }
      onAskFollowupLive={
        serverMode
          ? async (recipe, question) => {
              setServerBusy((c) => c + 1);
              try {
                const ctx = `${recipe.title}\nZutaten: ${recipe.ingredients.map((i) => `${i.amount} ${i.name}`).join(', ')}\nSchritte: ${recipe.steps.join(' ')}`;
                const res = await api.askRecipeFollowup(ctx, question);
                return res.answer;
              } finally {
                setServerBusy((c) => Math.max(0, c - 1));
              }
            }
          : undefined
      }
      onVerifyRecipe={
        serverMode
          ? async (title) => {
              const res = await api.verifyRecipe(title);
              return Array.isArray(res.results) ? res.results : [];
            }
          : undefined
      }
      onAddExclusion={handleAddExclusion}
      onRemoveExclusion={handleDeleteExclusion}
      onLikeDish={(title, cuisine) =>
        emitTasteSignal({ signalType: 'dish_liked', targetLabel: title, cuisine })
      }
      preferenceSuggestions={visibleSuggestions}
      onRespondSuggestion={handleRespondSuggestion}
    />
  );

  function handleUpdateOfferExclusions(offerExclusions: OfferExclusionPreferences) {
    setState((prev) => ({
      ...prev,
      preferences: { ...prev.preferences, offerExclusions },
    }));
    if (serverMode && currentUser && !offlineFallbackMode) {
      void runServerMutation(() => api.patchPreferences({ offerExclusions }), {
        refresh: false,
      }).catch(() => {});
    }
  }

  function handleAddOfferToShopping(offer: WeeklyOffer) {
    const label = offer.unit ? `${offer.product} ${offer.unit}` : offer.product;
    handleQuickAddShopping({
      item: label,
      store: offer.store,
      offerStore: offer.store,
      offerPrice: offer.price,
    });
    if (!stateRef.current.preferences.selectedStores.some((s) => storeMatches(s, offer.store))) {
      emitTasteSignal({ signalType: 'store_shopped', targetLabel: offer.store });
    }
  }

  async function handleFetchWeeklyOffers(
    storeFilter: string,
    opts?: {
      fetchAllCatalog?: boolean;
      allStoreNames?: string[];
      onProgress?: (message: string) => void;
      signal?: AbortSignal;
    }
  ): Promise<OfferFetchReport | void> {
    if (serverMode) {
      const storesArg = opts?.fetchAllCatalog
        ? opts.allStoreNames
        : storeFilter === 'Alle'
          ? undefined
          : [storeFilter];
      let latestReport: OfferFetchReport | undefined;
      await runServerMutation(
        async () => {
          const report = await api.fetchWeeklyOffers(storesArg, {
            includeSnacks: stateRef.current.preferences.includeSnacksInOffers,
            includeNonFood: stateRef.current.preferences.includeNonFoodInOffers,
            fetchAllCatalog: Boolean(opts?.fetchAllCatalog),
            onProgress: opts?.onProgress,
            signal: opts?.signal,
          });
          latestReport = report;
          setState((prev) => ({ ...prev, lastOfferFetchReport: report }));
        },
        { trackBusy: true }
      );
      return latestReport;
    }

    const targetStores = opts?.fetchAllCatalog
      ? (opts.allStoreNames ?? [])
      : storeFilter === 'Alle'
        ? stateRef.current.preferences.selectedStores
        : [storeFilter];
    const res = await api.fetchOffersDirect({
      stores: targetStores,
      postalCode: stateRef.current.preferences.postalCode,
      reweMarketId: stateRef.current.preferences.reweMarketId,
      customStores: (stateRef.current.customStores ?? []).map((cs) => ({
        name: cs.name,
        flyerUrl: cs.flyerUrl,
        searchQuery: cs.searchQuery,
      })),
      bulk: Boolean(opts?.fetchAllCatalog),
      onProgress: opts?.onProgress,
      signal: opts?.signal,
    });
    const storesToReplace = new Set(
      (res.report.storeReports ?? [])
        .filter((r) => r.savedCount > 0 || (r.status === 'no_offers' && !r.error))
        .map((r) => r.store)
    );
    setState((prev) => {
      const kept =
        storesToReplace.size === 0
          ? prev.offers
          : prev.offers.filter(
              (o) => !Array.from(storesToReplace).some((st) => storeMatches(o.store, st))
            );
      const prevReports = prev.lastOfferFetchReport?.storeReports ?? [];
      const mergedReports: OfferStoreReport[] = [...prevReports];
      for (const rep of res.report.storeReports ?? []) {
        const idx = mergedReports.findIndex((existing) => storeMatches(existing.store, rep.store));
        if (idx >= 0) {
          mergedReports[idx] = rep;
        } else {
          mergedReports.push(rep);
        }
      }
      const mergedReport: OfferFetchReport = {
        ...res.report,
        storeReports: mergedReports.length > 0 ? mergedReports : res.report.storeReports,
      };
      const repairedIncomingOffers = res.offers.map((offer) => repairCachedOffer(offer));
      const favStores = getFavoriteStoreNames(prev.preferences.storePlaces);
      const dedupedOffers = deduplicateOffersCheapestAcrossStores([...repairedIncomingOffers, ...kept], favStores);
      return {
        ...prev,
        offers: dedupedOffers,
        lastOfferFetchReport: mergedReport,
      };
    });
    return res.report;
  }

  const renderOffersTab = () => (
    <OffersTab
      offers={state.offers}
      customStores={state.customStores ?? []}
      lastFetchReport={state.lastOfferFetchReport ?? null}
      photoMode={state.preferences.photoMode ?? 'all'}
      onChangePhotoMode={handleChangePhotoMode}
      locationHint={state.preferences.locationHint}
      selectedStores={state.preferences.selectedStores}
      storePlaces={state.preferences.storePlaces}
      offersStaleAfterDays={state.preferences.offersStaleAfterDays ?? 7}
      onUpdateStorePlace={handleUpdateStorePlace}
      includeSnacks={state.preferences.includeSnacksInOffers}
      includeNonFood={state.preferences.includeNonFoodInOffers}
      offerExclusions={state.preferences.offerExclusions}
      onUpdateOfferExclusions={handleUpdateOfferExclusions}
      inventoryItems={state.inventory}
      shoppingList={state.shoppingList}
      stapleRules={state.stapleRules ?? []}
      onUpsertStapleRule={handleUpsertStapleRule}
      onOpenInbox={() => handleSelectTab('inbox')}
      todayIso={todayIso}
      display={effectiveDisplay}
      onChangeDisplay={handleChangeDisplay}
      onClearOfferPhoto={handleClearOfferPhoto}
      onAddCustomStore={handleAddCustomStore}
      onProbeCustomStore={!serverMode ? handleProbeCustomStore : undefined}
      onDeleteCustomStore={handleDeleteCustomStore}
      onEnrichImages={() => handleEnrichImages('offers')}
      onFetchWeeklyOffers={handleFetchWeeklyOffers}
      onToggleIncludeSnacks={(includeSnacksInOffers) => {
        setState((prev) => ({
          ...prev,
          preferences: { ...prev.preferences, includeSnacksInOffers },
        }));
        if (serverMode) {
          void runServerMutation(() => api.patchPreferences({ includeSnacksInOffers }), { refresh: false }).catch(() => {});
        }
      }}
      onToggleIncludeNonFood={(includeNonFoodInOffers) => {
        setState((prev) => ({
          ...prev,
          preferences: { ...prev.preferences, includeNonFoodInOffers },
        }));
        if (serverMode) {
          void runServerMutation(() => api.patchPreferences({ includeNonFoodInOffers }), { refresh: false }).catch(() => {});
        }
      }}
      onAddToShopping={handleAddOfferToShopping}
      onAddManualOffer={(offer) => {
        if (serverMode) {
          void runServerMutation(() => api.createOffer(offer)).catch(() => {});
          return;
        }
        setState((prev) => {
          const repaired = repairCachedOffer({ ...offer, id: `off-${Date.now()}` });
          const favStores = getFavoriteStoreNames(prev.preferences.storePlaces);
          return {
            ...prev,
            offers: deduplicateOffersCheapestAcrossStores([repaired, ...prev.offers], favStores),
          };
        });
      }}
      onDeleteOffer={(id) => {
        setState((prev) => ({ ...prev, offers: prev.offers.filter((o) => o.id !== id) }));
        if (serverMode) {
          void runServerMutation(() => api.deleteOffer(id)).catch(() => {});
        }
      }}
      onClearOffers={(store) => {
        setState((prev) => ({
          ...prev,
          offers: store === 'Alle' ? [] : prev.offers.filter((o) => !storeMatches(o.store, store)),
        }));
        if (serverMode) {
          void runServerMutation(() => api.clearOffers(store)).catch(() => {});
        }
      }}
    />
  );

  const renderPlannerTab = () => (
    <AppErrorBoundary sectionTitle="Wochenplan">
    <PlannerTab
      mealPlan={state.mealPlan}
      weeklyTargetEur={cookingPacing.weeklyTarget}
      shoppingList={state.shoppingList}
      offers={state.offers}
      selectedStores={state.preferences.selectedStores}
      todayIso={todayIso}
      inventory={state.inventory}
      cookedComponents={state.cookedComponents}
      preferences={state.preferences}
      storeAisleOrders={state.preferences.storeAisleOrders}
      onUpdateStoreAisleOrder={(store, nextOrder) =>
        handleUpdatePreferences({
          storeAisleOrders: {
            ...(state.preferences.storeAisleOrders ?? {}),
            [store]: nextOrder,
          },
        })
      }
      calendarDays={state.calendarDays}
      stapleRules={state.stapleRules ?? []}
      equipment={state.equipment}
      selectedDateIso={selectedDateIso}
      onSelectDateIso={setSelectedDateIso}
      onAddStapleRule={(rule) => handleUpsertStapleRule(rule)}
      onUpdateStapleRules={handleUpdateStapleRules}
      onOpenCalendar={() => handleSelectTab('kalender')}
      display={effectiveDisplay}
      onChangeDisplay={handleChangeDisplay}
      pendingActions={pendingShopping}
      replanNotice={state.replanNotice}
      onSwapShoppingOffer={handleSwapShoppingOffer}
      onDismissReplanNotice={() => setState((prev) => ({ ...prev, replanNotice: null }))}
      mealPlanHistory={mealPlanHistory}
      onUndoMealPlan={handleUndoMealPlan}
      onRedoMealPlan={handleRedoMealPlan}
      onJumpMealPlanPast={handleJumpMealPlanPast}
      onJumpMealPlanFuture={handleJumpMealPlanFuture}
      onClearMealPlanHistory={handleClearMealPlanHistory}
      onReplanWeek={handleReplanWeek}
      onApplyPlannedShoppingUpdates={handleApplyPlannedShoppingUpdates}
      onApplyGuidedPlan={handleApplyGuidedPlan}
      onUpdateShoppingSchedule={handleUpdateMealPlanShoppingSchedule}
      onConfirmWeekPlan={handleConfirmWeekPlan}
      onRemovePlanShoppingItems={handleRemovePlanShoppingItems}
      onDeleteMealPlan={handleDeleteMealPlan}
      onSyncPlanToCalendar={handleSyncPlanToCalendar}
      onAddQuickMealToDay={handleAddQuickMealToDay}
      onRemoveSlotFromDay={handleRemoveSlotFromDay}
      onToggleSlotForDay={handleToggleMealSlotOnDay}
      onReplaceSlotRecipe={handleReplaceSlotRecipe}
      onRegenerateSlotRecipe={handleRegenerateSlotRecipe}
      onUpdateDaySchedule={handleUpdateDaySchedule}
      onUpdateDayServings={handleUpdateDayServings}
      onCopyDayOrSlot={handleCopyDayOrSlot}
      onMarkSlotCooked={handleMarkPlannedSlotCooked}
      onUpdateSlotIngredients={handleUpdateSlotIngredients}
      onSetSlotConsumptionStatus={handleSetSlotConsumptionStatus}
      onSwapMealSlots={handleSwapMealSlots}
      onAutoResolveExpiryConflicts={handleAutoResolveExpiryConflicts}
      onFreezeExpiringItem={handleFreezeExpiringItem}
      customRecipes={state.customRecipes ?? []}
      reservedRecipes={state.reservedRecipes ?? []}
      onReserveRecipe={handleReserveRecipe}
      onRemoveReservedRecipe={handleUnreserveRecipe}
      onClearReservedRecipes={handleClearReservedRecipes}
      onRestoreReservedRecipes={handleRestoreReservedRecipes}
      onToggleIngredientPreference={handleToggleIngredientPreference}
      onSaveCustomRecipe={(recipe) => {
        void handleSaveCustomRecipe(recipe, false);
      }}
      onUpdateFavoriteDishes={handleUpdateFavoriteDishes}
      onGeneratePlanFromFavorites={handleGeneratePlanFromFavorites}
      onReconcilePlannedShoppingList={handleReconcilePlannedShoppingList}
      onUpdateStorePlace={handleUpdateStorePlace}
      excludedRules={state.excludedRules}
      onAddExclusion={handleAddExclusion}
      onRemoveExclusion={handleDeleteExclusion}
      onExcludeAndReplanDay={handleExcludeAndReplanDay}
      preferenceSuggestions={visibleSuggestions}
      onRespondSuggestion={handleRespondSuggestion}
      onReplanDay={handleReplanDay}
      externalNavSignal={plannerNavSignal}
      onActiveSubTabChange={(sub) => {
        plannerSubTabRef.current = sub;
      }}
      onNotify={showActionToast}
      onAddShoppingItem={(item, store, extra) => {
        handleQuickAddShopping({
          item,
          store,
          category: extra?.category,
          priority: extra?.priority,
          note: extra?.note,
          offerStore: extra?.offerStore,
          offerProduct: extra?.offerProduct,
          offerPrice: extra?.offerPrice,
          plannedBuyDate: extra?.plannedBuyDate,
          plannedBuyLabel: extra?.plannedBuyLabel,
          suppressToast: extra?.suppressToast,
        });
      }}
      onRemoveShoppingItem={handleRemoveShoppingItemById}
      onToggleChecked={handleToggleShopping}
      onQueueAction={(id, action) =>
        setPendingShopping((prev) => ({ ...prev, [id]: action }))
      }
      onApplyPending={() => applyPendingShoppingActions(false)}
      onClearChecked={handleClearCheckedShopping}
    />
    </AppErrorBoundary>
  );

  const renderCalendarTab = () => (
    <CalendarTab
      todayIso={todayIso}
      selectedDateIso={selectedDateIso}
      onSelectDateIso={setSelectedDateIso}
      serverMode={serverMode}
      calendarDays={state.calendarDays}
      cookedComponents={state.cookedComponents}
      mealPlan={state.mealPlan}
      inventory={state.inventory}
      unitSystem={state.preferences.unitSystem ?? 'metric'}
      offers={state.offers}
      preferences={state.preferences}
      monthlyCookingRemaining={cookingPacing.monthRemaining}
      onSaveDay={handleSaveCalendarDay}
      onDeleteDay={handleDeleteCalendarDay}
      onCreateComponent={handleCreateCookedComponent}
      onUpdateComponent={handleUpdateCookedComponent}
      onDeleteComponent={handleDeleteCookedComponent}
      onAddOfferToShopping={(offer, note) => {
        const label = offer.unit ? `${offer.product} (${offer.unit})` : offer.product;
        setState((prev) => ({
          ...prev,
          shoppingList: mergeShoppingItems(
            prev.shoppingList,
            [
              {
                item: label,
                store: offer.store,
                category: 'Trocken & Konserven',
                offerPrice: offer.price,
                note,
              },
            ],
            []
          ),
        }));
        if (serverMode) {
          void runServerMutation(() =>
            api.createShoppingItem({
              item: label,
              store: offer.store,
              offerStore: offer.store,
              offerPrice: offer.price,
              note,
            })
          ).catch(() => {});
        }
      }}
      onLoadFeedToken={serverMode ? () => api.getCalendarToken() : undefined}
      onRotateFeedToken={serverMode ? () => api.rotateCalendarToken() : undefined}
      initialOpenSync={Boolean(initialQuery.quickCal)}
      initialSyncScope={initialQuery.quickCal ?? 'all'}
      onOpenLinkedDevices={() => setDevicesModalOpen(true)}
    />
  );

  const renderBudgetTab = () => (
    <BudgetTab
      limits={state.budgetLimits}
      expenses={state.expenses}
      receipts={state.receipts}
      savingsLog={state.savingsLog ?? []}
      inventory={state.inventory}
      cookedRecipes={state.cookedRecipes}
      offers={state.offers}
      preferences={state.preferences}
      todayIso={todayIso}
      selectedStores={state.preferences.selectedStores}
      display={effectiveDisplay}
      onChangeDisplay={handleChangeDisplay}
      defaultMonth={activeMonth}
      onUpdateLimit={(cat, val) => {
        setState((prev) => ({
          ...prev,
          budgetLimits: { ...prev.budgetLimits, [cat]: val },
        }));
        if (serverMode) {
          void runServerMutation(() => api.setBudgetLimit(cat, val), { refresh: false }).catch(() => {});
        }
      }}
      onAddExpense={handleAddExpense}
      onDeleteExpense={(id) => {
        setState((prev) => ({
          ...prev,
          expenses: prev.expenses.filter((e) => e.id !== id),
        }));
        if (serverMode) {
          void runServerMutation(() => api.deleteExpense(id)).catch(() => {});
        }
      }}
      onDeleteReceipt={handleDeleteReceipt}
      onAddSavings={(entry) => {
        const nextLog = [{ ...entry, id: `sav-${Date.now()}` }, ...(stateRef.current.savingsLog ?? [])];
        setState((prev) => ({
          ...prev,
          savingsLog: nextLog,
        }));
        if (serverMode) {
          void runServerMutation(() => api.patchPreferences({ savingsLog: nextLog }), {
            refresh: false,
          }).catch(() => {});
        }
      }}
      onDeleteSavings={(id) => {
        const nextLog = (stateRef.current.savingsLog ?? []).filter((s) => s.id !== id);
        setState((prev) => ({
          ...prev,
          savingsLog: nextLog,
        }));
        if (serverMode) {
          void runServerMutation(() => api.patchPreferences({ savingsLog: nextLog }), {
            refresh: false,
          }).catch(() => {});
        }
      }}
      onUpdateMonthlySavingsGoal={(monthlySavingsGoalEur) => {
        setState((prev) => ({
          ...prev,
          preferences: { ...prev.preferences, monthlySavingsGoalEur },
        }));
        if (serverMode) {
          void runServerMutation(() => api.patchPreferences({ monthlySavingsGoalEur }), {
            refresh: false,
          }).catch(() => {});
        }
      }}
    />
  );

  const renderSettingsTab = () => (
    <SettingsTab
      preferences={state.preferences}
      equipment={state.equipment}
      appliances={state.appliances}
      excludedRules={state.excludedRules}
      stapleRules={state.stapleRules ?? []}
      fullState={state}
      onDeleteAppliance={handleDeleteAppliance}
      onSwitchToMobile={() => setViewMode('mobile')}
      serverMode={serverMode}
      currentUser={currentUser}
      onUpdatePreferences={handleUpdatePreferences}
      onToggleEquipment={(name) => {
        const nextVal = !stateRef.current.equipment[name];
        setState((prev) => ({
          ...prev,
          equipment: { ...prev.equipment, [name]: nextVal },
        }));
        if (serverMode) {
          void runServerMutation(() => api.setEquipment(name, nextVal), { refresh: false }).catch(() => {});
        }
      }}
      onSetEquipmentItems={(patch) => {
        const entries = Object.entries(patch);
        if (entries.length === 0) return;
        setState((prev) => ({
          ...prev,
          equipment: { ...prev.equipment, ...patch },
        }));
        if (serverMode) {
          void runServerMutation(
            async () => {
              await runBounded(entries, 6, async ([k, v]) => {
                await api.setEquipment(k, v);
              });
            },
            { refresh: false }
          ).catch(() => {});
        }
      }}
      onAddExcluded={handleAddExclusion}
      onDeleteExcluded={handleDeleteExclusion}
      onUpdateStapleRules={handleUpdateStapleRules}
      onImportStateJson={(incoming) => {
        setState((prev) => hydrateState(incoming, prev));
      }}
      onPurgeOldReceipts={(olderThanDays) => {
        const cutoff = addDaysIso(-olderThanDays, new Date(`${todayIso}T12:00:00Z`));
        const before = stateRef.current.receipts.length;
        const kept = stateRef.current.receipts.filter((r) => r.scannedAt >= cutoff);
        setState((prev) => ({ ...prev, receipts: kept }));
        if (serverMode) {
          void runServerMutation(() => api.purgeOldReceipts(olderThanDays), {
            refresh: false,
          }).catch(() => {});
        }
        return before - kept.length;
      }}
      onClearCookedHistory={() => {
        setState((prev) => ({ ...prev, cookedRecipes: [] }));
        if (serverMode) {
          void runServerMutation(() => api.clearCookedHistory(), {
            refresh: false,
          }).catch(() => {});
        }
      }}
      onClearSavingsLog={() => {
        setState((prev) => ({ ...prev, savingsLog: [] }));
        if (serverMode) {
          void runServerMutation(() => api.patchPreferences({ savingsLog: [] }), {
            refresh: false,
          }).catch(() => {});
        }
      }}
      onResetTasteMemory={handleResetTasteMemory}
      onResetHistoryKeepInventory={handleResetHistoryKeepInventory}
      onResetDemoData={() => {
        if (budgetTestMode) {
          handleResetBudgetTestMode();
          return;
        }
        window.localStorage.removeItem(STORAGE_KEY);
        clearDeviceCaches();
        setState(wipeHistoryKeepInventoryState(createInitialState(), { todayIso }));
        setPendingShopping({});
      }}
      budgetTestMode={budgetTestMode}
      onEnterBudgetTestMode={handleEnterBudgetTestMode}
      onResetBudgetTestMode={handleResetBudgetTestMode}
      onExitBudgetTestMode={handleExitBudgetTestMode}
      syncConnected={Boolean((serverMode && currentUser) || (firebaseUser && syncGroupId))}
      linkedDeviceCount={linkedDevices.length}
      onOpenLinkedDevices={() => setDevicesModalOpen(true)}
      onOpenIntroSetup={handleOpenIntroSetup}
      inviteAuthToken={inviteAuthToken}
      inviteUser={inviteUser}
      inviteInitialEmail={initialQuery.inviteEmail}
      onInviteAuthChange={handleInviteAuthChange}
      onOpenAdminTab={() => handleSelectTab('admin')}
      initialSubTab={settingsSubTab}
      onAccountDeleted={() => {
        clearDeviceCaches();
        setCurrentUser(null);
        setOfflineFallbackMode(false);
        setLastSnapshotAt('');
        setPendingShopping({});
        setQueueJobs([]);
        try {
          window.localStorage.removeItem(SERVER_SNAPSHOT_STORAGE_KEY);
        } catch {
          // Ignore storage restriction
        }
      }}
    />
  );

  const renderAdminTab = () => {
    if (!isAnyAdmin && !adminAccessOverride) {
      return (
        <section
          aria-label="Verwaltung"
          className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 max-w-xl space-y-4"
        >
          <div className="space-y-1">
            <h1 className="font-serif text-2xl font-medium text-[#F5EFF3] inline-flex items-center gap-2">
              <Shield className="w-5 h-5 text-[#DE6B9C]" />
              Verwaltung nur für Admins
            </h1>
            <p className="text-sm text-[#CFC1CB]">
              Dieser Bereich ist für angemeldete Administrator-Konten reserviert. Wechsle zurück zu deiner Übersicht oder melde dich bei Bedarf als Admin an.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleSelectTab('home')}
              className="h-9 px-4 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] cursor-pointer"
            >
              Zu Heute
            </button>
            <button
              type="button"
              onClick={() => handleSelectTab('einstellungen')}
              className="h-9 px-4 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
            >
              Einstellungen
            </button>
            <button
              type="button"
              onClick={() => setAdminAccessOverride(true)}
              className="h-9 px-3 rounded-lg text-xs font-medium text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
            >
              Admin-Anmeldung öffnen
            </button>
          </div>
        </section>
      );
    }
    return (
      <AdminTab
        serverMode={serverMode}
        serverUser={currentUser}
        authToken={inviteAuthToken}
        currentUser={inviteUser}
        initialEmail={initialQuery.inviteEmail}
        onAuthChange={handleInviteAuthChange}
        onOpenIntroSetup={handleOpenIntroSetup}
        onOpenSettingsSystem={() => {
          setSettingsSubTab('system');
          handleSelectTab('einstellungen');
        }}
        budgetTestMode={budgetTestMode}
        onEnterBudgetTestMode={handleEnterBudgetTestMode}
        onResetBudgetTestMode={handleResetBudgetTestMode}
        onExitBudgetTestMode={handleExitBudgetTestMode}
      />
    );
  };

  const navigateFromMobileHome = (targetTab: TabKey) => {
    const nonce = Date.now() + Math.floor(Math.random() * 1000);
    switch (targetTab) {
      case 'home':
        setMobileJumpTarget({ tab: 'home', section: null, nonce });
        break;
      case 'vorrat':
        setMobileJumpTarget({ tab: 'inventory', section: null, nonce });
        break;
      case 'inbox':
        setMobileJumpTarget({ tab: 'more', section: 'inbox', nonce });
        break;
      case 'kochen':
        setMobileJumpTarget({ tab: 'cook', section: null, nonce });
        break;
      case 'angebote':
        setMobileJumpTarget({ tab: 'more', section: 'offers', nonce });
        break;
      case 'wochenplan':
        setMobileJumpTarget({ tab: 'shopping', section: null, nonce });
        break;
      case 'kalender':
        setMobileJumpTarget({ tab: 'more', section: 'calendar', nonce });
        break;
      case 'budget':
        setMobileJumpTarget({ tab: 'budget', section: null, nonce });
        break;
      case 'einstellungen':
        setMobileJumpTarget({ tab: 'more', section: 'settings', nonce });
        break;
      case 'admin':
        setViewMode('desktop');
        setActiveTab('admin');
        break;
    }
  };

  const renderHomeTab = (onNavigateOverride?: (tab: TabKey) => void) => (
    <HomeTab
      inventory={state.inventory}
      inbox={state.inbox}
      shoppingList={state.shoppingList}
      offers={state.offers}
      mealPlan={state.mealPlan}
      plannedRecipes={state.plannedRecipes}
      activePlanned={activePlanned}
      calendarDays={state.calendarDays}
      cookedComponents={state.cookedComponents}
      budgetLimits={state.budgetLimits}
      expenses={state.expenses}
      receipts={state.receipts}
      cookedRecipes={state.cookedRecipes}
      savingsLog={state.savingsLog ?? []}
      recipeCatalog={RECIPE_CATALOG}
      excludedRules={state.excludedRules}
      preferences={state.preferences}
      cookingBudgetLimit={state.budgetLimits['Kochen & Grundnahrungsmittel']}
      cookingSpent={cookingSpentCurrent}
      cookingPacing={cookingPacing}
      todayIso={todayIso}
      onNavigate={onNavigateOverride ?? handleSelectTab}
      onSwitchToMobile={() => setViewMode('mobile')}
      onConsumeOne={handleConsumeOneFromHome}
      onAddInventoryToShopping={(item) => {
        handleQuickAddShopping({
          item: item.name,
          store: item.store,
          category: item.category,
          priority: isItemCriticalFood(item) ? 'hoch' : 'normal',
          note: 'Nachkaufen',
        });
      }}
      onAddOfferToShopping={(offer) => {
        const label = offer.unit ? `${offer.product} ${offer.unit}` : offer.product;
        handleQuickAddShopping({
          item: label,
          store: offer.store,
          offerStore: offer.store,
          offerPrice: offer.price,
        });
      }}
      onPlanRecipe={handlePlanRecipe}
      onTogglePrivacyMask={() => {
        const cur = stateRef.current.preferences.privacy ?? DEFAULT_PRIVACY_PREFERENCES;
        const nextPrivacy = { ...cur, maskAmountsOnHome: !cur.maskAmountsOnHome };
        setState((prev) => ({
          ...prev,
          preferences: { ...prev.preferences, privacy: nextPrivacy },
        }));
      }}
      preferenceSuggestions={visibleSuggestions}
      onRespondSuggestion={handleRespondSuggestion}
    />
  );

  const renderMobileParitySection = (section: MobileParitySection): React.ReactNode => {
    const sectionTitles: Record<MobileParitySection, string> = {
      home: 'Übersicht',
      planner: 'Wochenplan',
      inbox: 'Inbox',
      offers: 'Angebote',
      calendar: 'Kalender',
      budget: 'Budget',
      cooking_full: 'Kochen',
      inventory_full: 'Vorrat',
      settings: 'Einstellungen',
    };
    const content = (() => {
      switch (section) {
        case 'home':
          return renderHomeTab(navigateFromMobileHome);
        case 'planner':
          return renderPlannerTab();
        case 'inbox':
          return renderInboxTab();
        case 'offers':
          return renderOffersTab();
        case 'calendar':
          return renderCalendarTab();
        case 'budget':
          return renderBudgetTab();
        case 'cooking_full':
          return renderCookingTab();
        case 'inventory_full':
          return renderInventoryTab();
        case 'settings':
          return renderSettingsTab();
      }
    })();
    return (
      <AppErrorBoundary key={`mobile-parity-${section}`} sectionTitle={sectionTitles[section]}>
        <Suspense fallback={VIEW_SUSPENSE_FALLBACK}>{content}</Suspense>
      </AppErrorBoundary>
    );
  };

  return (
    <PhotoModeContext.Provider value={state.preferences.photoMode ?? 'all'}>
    <PhotoEnrichmentContext.Provider value={photoEnrichmentValue}>
    <div className="min-h-screen bg-[#120F14] text-[#F5EFF3]">
      {viewMode === 'desktop' && (() => {
        const activePillar = resolveActivePillar(activeTab);
        const pillarSubTabs = getPillarSubTabs(activePillar);
        const inboxActive = activeTab === 'inbox';
        const settingsActive = activeTab === 'einstellungen' || activeTab === 'admin';
        const inboxCount = state.inbox.length;
        return (
          <header className="border-b border-[#F5EFF3]/10 bg-[#161119] sticky top-0 z-30">
            <div className="max-w-[1320px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
              <div className="flex items-center gap-6 min-w-0">
                <button
                  type="button"
                  onClick={() => handleSelectTab('home')}
                  className="font-serif text-xl sm:text-2xl font-semibold tracking-tight text-[#F5EFF3] hover:text-[#DE6B9C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  SparKüche
                </button>

                <nav
                  role="tablist"
                  aria-label="Hauptnavigation"
                  className="flex items-center gap-1 overflow-x-auto scrollbar-none"
                >
                  {PRIMARY_PILLARS.map((pillar) => {
                    const selected = activePillar === pillar.key;
                    const pillarTargetTab =
                      pillar.key === 'heute' && activeTab === 'kalender'
                        ? 'kalender'
                        : pillar.key === 'einkauf' && activeTab === 'angebote'
                          ? 'angebote'
                          : pillar.defaultTab;
                    return (
                      <button
                        key={pillar.key}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => handleSelectTab(pillarTargetTab)}
                        className={`h-14 px-3 -mb-px border-b-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          selected
                            ? 'border-[#DE6B9C] text-[#F5EFF3]'
                            : 'border-transparent text-[#CFC1CB] hover:text-[#F5EFF3] hover:border-[#F5EFF3]/20'
                        }`}
                      >
                        {pillar.label}
                      </button>
                    );
                  })}
                </nav>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setQuickActionOpen(true)}
                  aria-label={inboxCount > 0 ? `Hinzufügen & Scannen (${inboxCount} in Inbox)` : 'Hinzufügen & Scannen'}
                  aria-haspopup="dialog"
                  aria-expanded={quickActionOpen}
                  className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    inboxActive || quickActionOpen
                      ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                      : 'bg-[#1D1620] border-[#C94B82]/45 text-[#F5EFF3] hover:bg-[#6D214F]/35'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5 text-[#DE6B9C]" />
                  <span>Scannen</span>
                  {inboxCount > 0 && (
                    <span className="tabular-nums text-[11px] font-semibold text-[#DE6B9C]">
                      · {inboxCount}
                    </span>
                  )}
                </button>

                {isRealPhoneDevice && (
                  <div
                    className="hidden md:inline-flex items-center rounded-lg bg-[#120F14] p-0.5 border border-[#F5EFF3]/10"
                    role="group"
                    aria-label="Darstellungsmodus"
                  >
                    <button
                      type="button"
                      onClick={() => setViewMode('desktop')}
                      aria-pressed={true}
                      className="h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 bg-[#6D214F] text-[#F5EFF3] whitespace-nowrap shrink-0"
                    >
                      <Monitor className="w-3.5 h-3.5" />
                      <span>PC</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('mobile')}
                      aria-pressed={false}
                      className="h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 text-[#CFC1CB] hover:text-[#F5EFF3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>Handy</span>
                    </button>
                  </div>
                )}

                <PWAInstallButton compact />

                <button
                  type="button"
                  onClick={() => void handleRefreshSync()}
                  aria-label="Ansicht synchronisieren"
                  title="Synchronisieren"
                  className="h-9 w-9 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing || cloudSyncing ? 'animate-spin' : ''}`} />
                </button>

                <div className="relative" ref={headerMenuRef}>
                  <button
                    type="button"
                    onClick={() => setHeaderMenuOpen((open) => !open)}
                    aria-haspopup="menu"
                    aria-expanded={headerMenuOpen}
                    aria-label="Einstellungen und Konto"
                    className={`h-9 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer ${
                      settingsActive || headerMenuOpen
                        ? 'bg-[#6D214F]/35 border-[#C94B82]/60 text-[#F5EFF3]'
                        : 'bg-[#1D1620] border-[#F5EFF3]/10 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3]'
                    }`}
                  >
                    <Settings className="w-4 h-4" />
                    <ChevronDown className="w-3 h-3 opacity-80" />
                  </button>

                  {headerMenuOpen && (
                    <div
                      role="menu"
                      aria-label="Einstellungen und Werkzeuge"
                      className="absolute right-0 mt-2 w-56 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/14 shadow-2xl py-1.5 z-50"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setSettingsSubTab('display');
                          handleSelectTab('einstellungen');
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#F5EFF3] hover:bg-[#241B28] inline-flex items-center gap-2.5 cursor-pointer"
                      >
                        <Settings className="w-3.5 h-3.5 text-[#DE6B9C]" />
                        <span>Einstellungen</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setHeaderMenuOpen(false);
                          handleSelectTab('inbox');
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] hover:bg-[#241B28] inline-flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <Inbox className="w-3.5 h-3.5 text-[#DE6B9C]" />
                          <span>Scan-Inbox</span>
                        </span>
                        {inboxCount > 0 && (
                          <span className="tabular-nums text-[11px] font-semibold text-[#DE6B9C]">
                            {inboxCount}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setSettingsSubTab('system');
                          handleSelectTab('einstellungen');
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] hover:bg-[#241B28] inline-flex items-center gap-2.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-[#A896A3]" />
                        <span>System &amp; Daten</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setHeaderMenuOpen(false);
                          setDevicesModalOpen(true);
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] hover:bg-[#241B28] inline-flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <Link2 className="w-3.5 h-3.5 text-[#DE6B9C]" />
                          <span>Verknüpfte Geräte</span>
                        </span>
                        {!serverMode && firebaseUser && linkedDevices.length > 0 && (
                          <span className="tabular-nums text-[11px] text-[#A896A3]">
                            {linkedDevices.length}
                          </span>
                        )}
                      </button>
                      {isRealPhoneDevice && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setHeaderMenuOpen(false);
                            setViewMode('mobile');
                          }}
                          className="md:hidden w-full px-3.5 py-2 text-left text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] hover:bg-[#241B28] inline-flex items-center gap-2.5 cursor-pointer"
                        >
                          <Smartphone className="w-3.5 h-3.5 text-[#A896A3]" />
                          <span>Handy-Ansicht</span>
                        </button>
                      )}
                      {isAnyAdmin && (
                        <>
                          <div className="my-1 border-t border-[#F5EFF3]/10" />
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => handleSelectTab('admin')}
                            className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#F5EFF3] hover:bg-[#241B28] inline-flex items-center gap-2.5 cursor-pointer"
                          >
                            <Shield className="w-3.5 h-3.5 text-[#DE6B9C]" />
                            <span>Verwaltung</span>
                          </button>
                        </>
                      )}
                      {serverMode && currentUser && (
                        <>
                          <div className="my-1 border-t border-[#F5EFF3]/10" />
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setHeaderMenuOpen(false);
                              void handleLogout();
                            }}
                            className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#F5B5B5] hover:bg-[#E66A6A]/15 inline-flex items-center gap-2.5 cursor-pointer"
                          >
                            <LogOut className="w-3.5 h-3.5" />
                            <span>Abmelden ({currentUser.username})</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {pillarSubTabs.length > 0 && (
              <div className="border-t border-[#F5EFF3]/[0.07] bg-[#120F14]/55">
                <div className="max-w-[1320px] mx-auto px-4 sm:px-6 flex items-center gap-1 overflow-x-auto scrollbar-none">
                  <div
                    role="tablist"
                    aria-label={activePillar === 'heute' ? 'Bereiche in Heute' : 'Bereiche in Einkauf'}
                    className="flex items-center gap-1"
                  >
                    {pillarSubTabs.map((sub) => {
                      const subActive = activeTab === sub.key;
                      return (
                        <button
                          key={sub.key}
                          type="button"
                          role="tab"
                          aria-selected={subActive}
                          onClick={() => handleSelectTab(sub.key)}
                          className={`h-9 px-3 -mb-px border-b-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                            subActive
                              ? 'border-[#DE6B9C] text-[#F5EFF3]'
                              : 'border-transparent text-[#A896A3] hover:text-[#F5EFF3] hover:border-[#F5EFF3]/15'
                          }`}
                        >
                          {sub.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </header>
        );
      })()}

      {apiError && (
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 pt-3">
          <div
            role="alert"
            className="rounded-lg bg-[#E66A6A]/15 border border-[#E66A6A]/45 px-4 py-2 text-xs text-[#F5B5B5] flex items-center justify-between gap-3"
          >
            <span>{apiError}</span>
            <button
              type="button"
              onClick={() => setApiError('')}
              aria-label="Fehlermeldung schließen"
              className="p-0.5 hover:text-[#F5EFF3]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {(queueJobs.length > 0 || ramLaneStatus?.busy) && (
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 pt-3 space-y-2">
          {queueJobs.length > 0 && (
            <div
              role="status"
              className="rounded-lg bg-[#6D214F]/25 border border-[#C94B82]/45 px-4 py-2 text-xs text-[#F5EFF3]"
            >
              <span className="font-semibold">Warteschlange:</span> {queueJobs[0].label} (
              {queueJobs[0].model}) · {queueJobs.length}/{queueMax} aktiv
              {queueJobs[0].remainingS > 0 ? ` · ca. ${queueJobs[0].remainingS} s` : ''}
            </div>
          )}
          {ramLaneStatus?.busy && (
            <div
              role="status"
              className="rounded-lg bg-[#6EC494]/15 border border-[#6EC494]/40 px-4 py-2 text-xs text-[#E7F8EE]"
            >
              <span className="font-semibold">RAM-Offload parallel aktiv:</span>{' '}
              {ramLaneStatus.activeLabel || 'Leichte KI-Aufgabe'}
              {ramLaneStatus.activeModel ? ` (${ramLaneStatus.activeModel})` : ''}
              {ramLaneStatus.waitingCount > 0 ? ` · +${ramLaneStatus.waitingCount} wartend` : ''}
            </div>
          )}
        </div>
      )}

      {serverMode && offlineFallbackMode && viewMode === 'desktop' && (
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 pt-3">
          <div
            role="status"
            className="rounded-lg bg-[#E4B45C]/15 border border-[#E4B45C]/40 px-4 py-2 text-xs text-[#F5D99B] flex flex-wrap items-center justify-between gap-3"
          >
            <span className="inline-flex items-center gap-2">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span>
                Offline-Modus aktiv — letzter Stand
                {lastSnapshotAt
                  ? ` (${new Date(lastSnapshotAt).toLocaleString('de-DE', {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })})`
                  : ''}
                . Vorrat, Einkauf &amp; Koch-Modus bleiben bedienbar.
              </span>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleReconnectServer()}
                className="px-2.5 py-1 rounded bg-[#6D214F] hover:bg-[#822B60] text-[#F5EFF3] font-medium"
              >
                Verbinden
              </button>
              <button
                type="button"
                onClick={() => setOfflineFallbackMode(false)}
                className="px-2.5 py-1 rounded bg-[#1D1620] border border-[#F5EFF3]/15 text-[#CFC1CB] hover:text-[#F5EFF3]"
              >
                Anmelden
              </button>
            </div>
          </div>
        </div>
      )}

      {pwaUpdateReady && (
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 pt-3">
          <div
            role="status"
            className="rounded-lg bg-[#6D214F]/25 border border-[#DE6B9C]/45 px-4 py-2 text-xs text-[#F5EFF3] flex flex-wrap items-center justify-between gap-3"
          >
            <span className="inline-flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 text-[#DE6B9C] shrink-0" />
              <span>Neue Version von SparKüche verfügbar. Seite wird erst nach deinem Klick neu geladen.</span>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void applyPwaUpdate()}
                className="px-2.5 py-1 rounded bg-[#6D214F] hover:bg-[#822B60] text-[#FAF5F8] font-medium cursor-pointer"
              >
                Aktualisieren
              </button>
              <button
                type="button"
                onClick={() => dismissPwaUpdate()}
                className="px-2.5 py-1 rounded bg-[#1D1620] border border-[#F5EFF3]/15 text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
              >
                Später
              </button>
            </div>
          </div>
        </div>
      )}

      {!serverMode && budgetTestMode && (
        <div className="bg-[#261B15] border-b border-[#E4B45C]/35 px-4 py-2 text-xs text-[#F5E1B8]">
          <div className="max-w-[1320px] mx-auto flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-[#E4B45C] shrink-0" />
              <span>
                <strong className="font-semibold text-[#FAF0D7]">Budget-Testkonto aktiv</strong>
                {' · '}Realistische Spardaten (€0 Testkosten) — deine echten lokalen Daten sind gesichert.
              </span>
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleResetBudgetTestMode}
                className="px-2.5 py-1 rounded bg-[#1D1620] border border-[#E4B45C]/35 text-[#F5E1B8] hover:border-[#E4B45C]/70 hover:text-[#FAF5F8] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Testdaten zurücksetzen
              </button>
              <button
                type="button"
                onClick={handleExitBudgetTestMode}
                className="px-2.5 py-1 rounded bg-[#6D214F] hover:bg-[#822B60] text-[#FAF5F8] font-medium cursor-pointer"
              >
                Zurück zum echten Konto
              </button>
            </div>
          </div>
        </div>
      )}

      <main className={viewMode === 'mobile' ? '' : 'max-w-[1320px] mx-auto px-4 sm:px-6 py-6 sm:py-8'}>
        <Suspense fallback={VIEW_SUSPENSE_FALLBACK}>
          {viewMode === 'mobile' ? (
            <AppErrorBoundary
              key="mobile-view-root"
              sectionTitle="Handy-Ansicht"
              onFallbackNavigate={() => setViewMode('desktop')}
            >
            <MobileView
            initialTab={computeInitialMobileTab()}
            onMobileTabChange={setMobileActiveTab}
            explicitInitialTab={initialQuery.explicitTab}
            inboxCount={state.inbox.length}
            inventory={state.inventory}
            shoppingList={state.shoppingList}
            offers={state.offers}
            customStores={state.customStores ?? []}
            lastOfferFetchReport={state.lastOfferFetchReport ?? null}
            offerExclusions={state.preferences.offerExclusions}
            onUpdateOfferExclusions={handleUpdateOfferExclusions}
            plannedRecipes={state.plannedRecipes}
            reservedRecipes={state.reservedRecipes ?? []}
            cookedRecipes={state.cookedRecipes}
            customRecipes={state.customRecipes ?? []}
            onReserveRecipe={handleReserveRecipe}
            onUnreserveRecipe={handleUnreserveRecipe}
            todayPlanSlots={state.mealPlan.days.find((d) => d.dateIso === todayIso)?.slots ?? []}
            preferredFoods={state.preferences.preferredFoods}
            dislikes={state.preferences.dislikes}
            onToggleIngredientPreference={handleToggleIngredientPreference}
            activePlanned={activePlanned}
            onSelectActiveCook={(activeCookRecipeId) =>
              setState((prev) => ({ ...prev, activeCookRecipeId }))
            }
            checkedSteps={state.checkedCookSteps}
            selectedStores={state.preferences.selectedStores}
            todayIso={todayIso}
            calendarDays={state.calendarDays}
            cookedComponents={state.cookedComponents}
            expiryNotifications={state.preferences.expiryNotifications}
            serverMode={serverMode}
            syncingNow={syncing || cloudSyncing}
            offlineFallbackMode={offlineFallbackMode}
            lastSnapshotAt={lastSnapshotAt}
            onReconnectServer={serverMode ? handleReconnectServer : undefined}
            onRefresh={handleRefreshSync}
            onFetchWeeklyOffers={(store, opts) => handleFetchWeeklyOffers(store, opts)}
            onUploadScanFiles={serverMode ? handleUploadScanFiles : undefined}
            onStageStructuredScan={handleStageStructuredScan}
            onStageScan={handleStageScan}
            onUpdateInventoryItems={handleUpdateInventoryItems}
            inventoryHistory={inventoryHistory}
            onUndoInventory={handleUndoInventory}
            onRedoInventory={handleRedoInventory}
            onJumpInventoryPast={handleJumpInventoryPast}
            onJumpInventoryFuture={handleJumpInventoryFuture}
            onClearInventoryHistory={handleClearInventoryHistory}
            mealPlanHistory={mealPlanHistory}
            onUndoMealPlan={handleUndoMealPlan}
            onRedoMealPlan={handleRedoMealPlan}
            onJumpMealPlanPast={handleJumpMealPlanPast}
            onJumpMealPlanFuture={handleJumpMealPlanFuture}
            onClearMealPlanHistory={handleClearMealPlanHistory}
            onToggleShopping={handleToggleShopping}
            onAddShoppingItem={(itemName, store, extra) => {
              handleQuickAddShopping({
                item: itemName,
                store,
                category: extra?.category,
                priority: extra?.priority,
                note: extra?.note,
                offerStore: extra?.offerStore,
                offerProduct: extra?.offerProduct,
                offerPrice: extra?.offerPrice,
                scope: extra?.scope,
                plannedBuyDate: extra?.plannedBuyDate,
                plannedBuyLabel: extra?.plannedBuyLabel,
              });
            }}
            onRemoveShoppingItem={handleRemoveShoppingItemById}
            onSwapShoppingOffer={handleSwapShoppingOffer}
            onAddOfferToShopping={handleAddOfferToShopping}
            onAddManualOffer={(offer) => {
              if (serverMode) {
                void runServerMutation(() => api.createOffer(offer)).catch(() => {});
                return;
              }
              setState((prev) => {
                const repaired = repairCachedOffer({ ...offer, id: `off-${Date.now()}` });
                const favStores = getFavoriteStoreNames(prev.preferences.storePlaces);
                return {
                  ...prev,
                  offers: deduplicateOffersCheapestAcrossStores([repaired, ...prev.offers], favStores),
                };
              });
            }}
            onDeleteOffer={(id) => {
              setState((prev) => ({ ...prev, offers: prev.offers.filter((o) => o.id !== id) }));
              if (serverMode) {
                void runServerMutation(() => api.deleteOffer(id)).catch(() => {});
              }
            }}
            onClearOffers={(store) => {
              setState((prev) => ({
                ...prev,
                offers: store === 'Alle' ? [] : prev.offers.filter((o) => !storeMatches(o.store, store)),
              }));
              if (serverMode) {
                void runServerMutation(() => api.clearOffers(store)).catch(() => {});
              }
            }}
            onAddCustomStore={handleAddCustomStore}
            onProbeCustomStore={!serverMode ? handleProbeCustomStore : undefined}
            onDeleteCustomStore={handleDeleteCustomStore}
            onClearOfferPhoto={handleClearOfferPhoto}
            onReloadSingleOfferPhoto={handleReloadSingleOfferPhoto}
            onClearCheckedShopping={handleClearCheckedShopping}
            onToggleStep={(key) =>
              setState((prev) => ({
                ...prev,
                checkedCookSteps: { ...prev.checkedCookSteps, [key]: !prev.checkedCookSteps[key] },
              }))
            }
            onMarkCooked={handleMarkCooked}
            lastCookUndoLabel={lastCookUndo?.recipeTitle ?? null}
            onUndoLastCook={lastCookUndo ? handleUndoLastCook : undefined}
            onDismissCookUndo={() => setLastCookUndo(null)}
            onSwitchToDesktop={(targetTab) => {
              if (targetTab) handleSelectTab(targetTab);
              setViewMode('desktop');
            }}
            onUpdateExpiryNotifications={handleUpdateExpiryNotifications}
            onLookupBarcode={serverMode ? handleLookupBarcodeServer : handleLookupBarcodePreview}
            onAddFromBarcode={serverMode ? handleAddFromBarcodeServer : handleAddFromBarcodeLocal}
            equipment={state.equipment}
            equipmentKeys={Object.keys(state.equipment)}
            onToggleEquipment={(name) => {
              const nextVal = !stateRef.current.equipment[name];
              setState((prev) => ({
                ...prev,
                equipment: { ...prev.equipment, [name]: nextVal },
              }));
              if (serverMode) {
                void runServerMutation(() => api.setEquipment(name, nextVal), { refresh: false }).catch(() => {});
              }
            }}
            onIdentifyAppliance={handleIdentifyAppliance}
            onSaveAppliance={handleSaveAppliance}
            linkedDeviceCount={linkedDevices.length}
            syncConnected={Boolean((serverMode && currentUser) || (firebaseUser && syncGroupId))}
            onOpenLinkedDevices={() => setDevicesModalOpen(true)}
            currentUsername={serverMode && currentUser ? currentUser.username : undefined}
            currentDisplayName={
              serverMode && currentUser
                ? currentUser.displayName || currentUser.username
                : undefined
            }
            onLogout={
              serverMode && currentUser
                ? () => {
                    void handleLogout();
                  }
                : undefined
            }
            onFetchPhotoCandidates={handleFetchPhotoCandidates}
            onPickPhotoCandidate={handlePickPhotoCandidate}
            onUploadInventoryPhoto={handleUploadInventoryPhoto}
            onClearPhoto={handleClearInventoryPhoto}
            onListCatalog={handleListCatalogServer}
            onUploadCatalogPhoto={handleUploadCatalogPhotoServer}
            onDeleteCatalogEntry={handleDeleteCatalogEntryServer}
            onEnrichInventoryImages={(opts) => handleEnrichImages('inventory', opts)}
            onEnrichOfferImages={(opts) => handleEnrichImages('offers', opts)}
            onEnrichAllImages={(opts) => handleEnrichImages('all', opts)}
            onEnableExternalPhotosAndEnrich={handleEnableExternalPhotosAndEnrich}
            onChangePhotoMode={handleChangePhotoMode}
            display={effectiveDisplay}
            onChangeDisplay={handleChangeDisplay}
            inboxEntries={state.inbox}
            onCommitScan={handleCommitScan}
            onUpdateInboxEntry={handleUpdateInboxEntry}
            onDiscardScan={handleDiscardScan}
            onUploadReceiptText={serverMode ? handleUploadReceiptText : undefined}
            onUploadReceiptPdf={serverMode ? handleUploadReceiptPdf : undefined}
            mealPlan={state.mealPlan}
            stapleRules={state.stapleRules ?? []}
            onUpdateStapleRules={handleUpdateStapleRules}
            onUpsertStapleRule={handleUpsertStapleRule}
            onReplanWeek={handleReplanWeek}
            onReplanDay={handleReplanDay}
            onApplyPlannedShoppingUpdates={handleApplyPlannedShoppingUpdates}
            onApplyGuidedPlan={handleApplyGuidedPlan}
            onSyncPlanToCalendar={handleSyncPlanToCalendar}
            onAddQuickMealToDay={handleAddQuickMealToDay}
            onRemoveSlotFromDay={handleRemoveSlotFromDay}
            onToggleSlotForDay={handleToggleMealSlotOnDay}
            onReplaceSlotRecipe={handleReplaceSlotRecipe}
            onRegenerateSlotRecipe={handleRegenerateSlotRecipe}
            onUpdateDaySchedule={handleUpdateDaySchedule}
            onUpdateDayServings={handleUpdateDayServings}
            onCopyDayOrSlot={handleCopyDayOrSlot}
            onMarkSlotCooked={handleMarkPlannedSlotCooked}
            onUpdateSlotIngredients={handleUpdateSlotIngredients}
            onSetSlotConsumptionStatus={handleSetSlotConsumptionStatus}
            onSwapMealSlots={handleSwapMealSlots}
            onAutoResolveExpiryConflicts={handleAutoResolveExpiryConflicts}
            onFreezeExpiringItem={handleFreezeExpiringItem}
            onConfirmWeekPlan={handleConfirmWeekPlan}
            onDeleteMealPlan={handleDeleteMealPlan}
            onSaveCustomRecipe={(recipe) => {
              void handleSaveCustomRecipe(recipe, false);
            }}
            onUpdateFavoriteDishes={handleUpdateFavoriteDishes}
            onGeneratePlanFromFavorites={handleGeneratePlanFromFavorites}
            onReconcilePlannedShoppingList={handleReconcilePlannedShoppingList}
            onUpdateShoppingSchedule={handleUpdateMealPlanShoppingSchedule}
            onUpdateStorePlace={handleUpdateStorePlace}
            onPlanRecipe={handlePlanRecipe}
            onAddExclusion={handleAddExclusion}
            onDeleteExclusion={handleDeleteExclusion}
            onGenerateRescueLive={
              serverMode
                ? async (wish) => {
                    setServerBusy((c) => c + 1);
                    try {
                      const res = await api.generateRescueRecipes(wish);
                      return Array.isArray(res.recipes) ? res.recipes : [];
                    } finally {
                      setServerBusy((c) => Math.max(0, c - 1));
                    }
                  }
                : undefined
            }
            onAskFollowupLive={
              serverMode
                ? async (recipe, question) => {
                    setServerBusy((c) => c + 1);
                    try {
                      const ctx = `${recipe.title}\nZutaten: ${recipe.ingredients.map((i) => `${i.amount} ${i.name}`).join(', ')}\nSchritte: ${recipe.steps.join(' ')}`;
                      const res = await api.askRecipeFollowup(ctx, question);
                      return res.answer;
                    } finally {
                      setServerBusy((c) => Math.max(0, c - 1));
                    }
                  }
                : undefined
            }
            onVerifyRecipe={
              serverMode
                ? async (title) => {
                    const res = await api.verifyRecipe(title);
                    return Array.isArray(res.results) ? res.results : [];
                  }
                : undefined
            }
            expenses={state.expenses}
            receipts={state.receipts}
            budgetLimits={state.budgetLimits}
            onAddExpense={handleAddExpense}
            onDeleteReceipt={handleDeleteReceipt}
            onSaveCalendarDay={handleSaveCalendarDay}
            onUpdateCookedComponent={handleUpdateCookedComponent}
            preferences={state.preferences}
            onUpdatePreferences={handleUpdatePreferences}
            excludedRules={state.excludedRules}
            fullState={state}
            jumpTarget={mobileJumpTarget}
            renderParitySection={renderMobileParitySection}
            onOpenCookingFocus={(opts) => {
              setCookingFocusRequest({
                tab: opts.tab,
                openCustomModal: opts.openCustomModal,
                focusUrl: opts.focusUrl,
                nonce: Date.now() + Math.floor(Math.random() * 1000),
              });
            }}
            onOpenIntroSetup={handleOpenIntroSetup}
          />
          </AppErrorBoundary>
        ) : (
          <AppErrorBoundary
            key={`desktop-tab-${activeTab}`}
            sectionTitle={TAB_LABELS[activeTab] ?? 'Bereich'}
            onFallbackNavigate={() => handleSelectTab('home')}
          >
            {activeTab === 'home'
              ? renderHomeTab()
              : activeTab === 'vorrat'
                ? renderInventoryTab()
                : activeTab === 'inbox'
                  ? renderInboxTab()
                  : activeTab === 'kochen'
                    ? renderCookingTab()
                    : activeTab === 'angebote'
                      ? renderOffersTab()
                      : activeTab === 'wochenplan'
                        ? renderPlannerTab()
                        : activeTab === 'kalender'
                          ? renderCalendarTab()
                          : activeTab === 'budget'
                            ? renderBudgetTab()
                            : activeTab === 'admin'
                              ? renderAdminTab()
                              : renderSettingsTab()}
          </AppErrorBoundary>
        )}
        </Suspense>
      </main>

      {handoffNotice && (
        <div
          role="status"
          className="fixed bottom-16 sm:bottom-4 right-4 z-50 flex items-center gap-2 rounded-xl border border-[#C94B82]/55 bg-[#1D1620] px-4 py-2.5 text-xs font-medium text-[#FAF5F8] shadow-lg"
        >
          <ArrowRightLeft className="w-3.5 h-3.5 text-[#DE6B9C]" />
          <span>{handoffNotice}</span>
        </div>
      )}

      {actionToast && (
        <div
          key={actionToast.id}
          role="status"
          aria-live="polite"
          data-testid="action-toast"
          onMouseEnter={() => {
            if (typeof window !== 'undefined' && window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) {
              actionToastPausedRef.current = true;
              if (actionToastTimerRef.current !== null) {
                window.clearTimeout(actionToastTimerRef.current);
                actionToastTimerRef.current = null;
              }
            }
          }}
          onMouseLeave={() => {
            if (actionToastPausedRef.current) {
              actionToastPausedRef.current = false;
              if (actionToastTimerRef.current !== null) {
                window.clearTimeout(actionToastTimerRef.current);
              }
              actionToastTimerRef.current = window.setTimeout(() => {
                setActionToast(null);
                actionToastTimerRef.current = null;
              }, 1600);
            }
          }}
          className={`fixed ${
            handoffNotice ? 'bottom-28 sm:bottom-16' : 'bottom-20 sm:bottom-5'
          } left-3 right-3 sm:left-auto sm:right-5 sm:max-w-lg z-50 flex items-center justify-between gap-2.5 rounded-xl border bg-[#1D1620] px-3.5 py-2.5 text-xs text-[#FAF5F8] shadow-2xl transition-all duration-150 ${
            actionToast.tone === 'success'
              ? 'border-[#6EC494]/55'
              : actionToast.tone === 'warning'
                ? 'border-[#E4B45C]/60'
                : actionToast.tone === 'error'
                  ? 'border-[#E66A6A]/65'
                  : 'border-[#C94B82]/50'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {actionToast.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-[#6EC494] shrink-0" />
            ) : actionToast.tone === 'warning' ? (
              <AlertTriangle className="w-4 h-4 text-[#E4B45C] shrink-0" />
            ) : actionToast.tone === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-[#E66A6A] shrink-0" />
            ) : (
              <Info className="w-4 h-4 text-[#DE6B9C] shrink-0" />
            )}
            <span className="min-w-0 leading-snug font-medium text-[#F5EFF3]">
              {actionToast.message}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {actionToast.action && (
              <button
                type="button"
                onClick={() => handleActionToastButton(actionToast.action!)}
                className="h-7 px-2.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-[#F5EFF3] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
              >
                {actionToast.action.kind === 'open_shopping_list' && (
                  <ShoppingCart className="w-3 h-3" />
                )}
                <span>{actionToast.action.label}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActionToast(null)}
              aria-label="Meldung schließen"
              className="w-7 h-7 rounded-lg hover:bg-[#241B28] inline-flex items-center justify-center text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {!actionToast && inventoryToast && (
        <div
          role="status"
          aria-live="polite"
          onMouseEnter={() => {
            if (typeof window !== 'undefined' && window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) {
              inventoryToastPausedRef.current = true;
              if (inventoryToastTimerRef.current !== null) {
                window.clearTimeout(inventoryToastTimerRef.current);
                inventoryToastTimerRef.current = null;
              }
            }
          }}
          onMouseLeave={() => {
            if (inventoryToastPausedRef.current) {
              inventoryToastPausedRef.current = false;
              if (inventoryToastTimerRef.current !== null) {
                window.clearTimeout(inventoryToastTimerRef.current);
              }
              inventoryToastTimerRef.current = window.setTimeout(() => {
                setInventoryToast(null);
                inventoryToastTimerRef.current = null;
              }, 1500);
            }
          }}
          className={`fixed ${
            handoffNotice ? 'bottom-28 sm:bottom-16' : 'bottom-20 sm:bottom-5'
          } left-3 right-3 sm:left-auto sm:right-5 sm:max-w-md z-50 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 rounded-xl border bg-[#1D1620] px-3.5 py-2.5 text-xs text-[#FAF5F8] shadow-2xl ${
            inventoryToast.tone === 'undo'
              ? 'border-[#DE6B9C]/55'
              : inventoryToast.tone === 'redo'
                ? 'border-[#6EC494]/55'
                : 'border-[#C94B82]/45'
          }`}
        >
          <span className="min-w-0 flex-1 truncate font-medium">{inventoryToast.message}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            {inventoryHistory.past.length > 0 && (
              <button
                type="button"
                onClick={handleUndoInventory}
                className="h-7 px-2.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-[#F5EFF3] font-semibold inline-flex items-center gap-1 transition-colors"
              >
                <Undo2 className="w-3 h-3" />
                <span>Rückgängig</span>
              </button>
            )}
            {inventoryHistory.future.length > 0 && (
              <button
                type="button"
                onClick={handleRedoInventory}
                className="h-7 px-2.5 rounded-lg bg-[#241B28] border border-[#6EC494]/40 hover:border-[#6EC494] text-[#6EC494] font-semibold inline-flex items-center gap-1 transition-colors"
              >
                <Redo2 className="w-3 h-3" />
                <span>Wiederholen</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setInventoryToast(null)}
              aria-label="Meldung schließen"
              className="w-7 h-7 rounded-lg hover:bg-[#241B28] inline-flex items-center justify-center text-[#A896A3] hover:text-[#F5EFF3]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {!actionToast && !inventoryToast && mealPlanToast && (
        <div
          role="status"
          aria-live="polite"
          onMouseEnter={() => {
            if (typeof window !== 'undefined' && window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) {
              mealPlanToastPausedRef.current = true;
              if (mealPlanToastTimerRef.current !== null) {
                window.clearTimeout(mealPlanToastTimerRef.current);
                mealPlanToastTimerRef.current = null;
              }
            }
          }}
          onMouseLeave={() => {
            if (mealPlanToastPausedRef.current) {
              mealPlanToastPausedRef.current = false;
              if (mealPlanToastTimerRef.current !== null) {
                window.clearTimeout(mealPlanToastTimerRef.current);
              }
              mealPlanToastTimerRef.current = window.setTimeout(() => {
                setMealPlanToast(null);
                mealPlanToastTimerRef.current = null;
              }, 1500);
            }
          }}
          className={`fixed ${
            handoffNotice ? 'bottom-28 sm:bottom-16' : 'bottom-20 sm:bottom-5'
          } left-3 right-3 sm:left-auto sm:right-5 sm:max-w-md z-50 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 rounded-xl border bg-[#1D1620] px-3.5 py-2.5 text-xs text-[#FAF5F8] shadow-2xl ${
            mealPlanToast.tone === 'undo'
              ? 'border-[#DE6B9C]/55'
              : mealPlanToast.tone === 'redo'
                ? 'border-[#6EC494]/55'
                : 'border-[#C94B82]/45'
          }`}
        >
          <span className="min-w-0 flex-1 truncate font-medium">{mealPlanToast.message}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            {mealPlanHistory.past.length > 0 && (
              <button
                type="button"
                onClick={handleUndoMealPlan}
                className="h-7 px-2.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-[#F5EFF3] font-semibold inline-flex items-center gap-1 transition-colors"
              >
                <Undo2 className="w-3 h-3" />
                <span>Rückgängig</span>
              </button>
            )}
            {mealPlanHistory.future.length > 0 && (
              <button
                type="button"
                onClick={handleRedoMealPlan}
                className="h-7 px-2.5 rounded-lg bg-[#241B28] border border-[#6EC494]/40 hover:border-[#6EC494] text-[#6EC494] font-semibold inline-flex items-center gap-1 transition-colors"
              >
                <Redo2 className="w-3 h-3" />
                <span>Wiederholen</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setMealPlanToast(null)}
              aria-label="Meldung schließen"
              className="w-7 h-7 rounded-lg hover:bg-[#241B28] inline-flex items-center justify-center text-[#A896A3] hover:text-[#F5EFF3]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <OfflineIndicator />

      {devicesModalOpen && (
        <AppErrorBoundary sectionTitle="Verknüpfte Geräte" onReset={() => setDevicesModalOpen(false)}>
        <Suspense fallback={null}>
          <LinkedDevicesModal
            open={devicesModalOpen}
            onClose={() => setDevicesModalOpen(false)}
            serverMode={serverMode}
            serverUser={currentUser}
            onRefreshServerSync={handleRefreshSync}
            firebaseUser={firebaseUser}
            authBusy={firebaseAuthBusy}
            syncError={syncStatusError}
            groupId={syncGroupId}
            groupName={syncGroupName}
            groupOwnerUid={syncGroupOwnerUid}
            memberCount={syncMemberCount}
            localDevice={localDevice}
            devices={linkedDevices}
            activeTab={activeTab}
            activeView={viewMode}
            lastSyncedFrom={lastSyncedFrom}
            syncingNow={cloudSyncing}
            pairingCode={pairingCode}
            initialJoinCode={persistedPairCode}
            onSignInGoogle={async () => {
              setFirebaseAuthBusy(true);
              setSyncStatusError('');
              try {
                if (localDevice.isStandalonePwa) {
                  await signInWithRedirect(auth, googleProvider);
                  return;
                }
                await signInWithPopup(auth, googleProvider);
              } catch (err) {
                const msg = err instanceof Error ? err.message.toLowerCase() : '';
                if (
                  msg.includes('popup-blocked') ||
                  msg.includes('operation-not-supported') ||
                  msg.includes('cancelled-popup-request')
                ) {
                  try {
                    await signInWithRedirect(auth, googleProvider);
                    return;
                  } catch (redirectErr) {
                    setSyncStatusError(
                      formatFirebaseSyncError(redirectErr, 'Google-Weiterleitung fehlgeschlagen.')
                    );
                  }
                } else {
                  setSyncStatusError(formatFirebaseSyncError(err, 'Google-Anmeldung fehlgeschlagen.'));
                }
              } finally {
                setFirebaseAuthBusy(false);
              }
            }}
            onSignOutGoogle={async () => {
              await signOut(auth);
              setSyncGroupId('');
              setSyncGroupOwnerUid('');
              setSyncMemberCount(1);
              setLinkedDevices([]);
            }}
            onRenameLocalDevice={(nextName) => {
              const cleaned = saveLocalDeviceName(nextName);
              setLocalDevice((prev) => ({ ...prev, name: cleaned }));
            }}
            onCreatePairingCode={async () => {
              if (!syncGroupId) return;
              setSyncStatusError('');
              try {
                const res = await generatePairingCode(syncGroupId, syncGroupName, localDevice.name);
                setPairingCode(res);
              } catch (err) {
                setSyncStatusError(formatFirebaseSyncError(err, 'Code konnte nicht erzeugt werden.'));
              }
            }}
            onJoinByCode={async (rawCode) => {
              if (!firebaseUser) return;
              setSyncStatusError('');
              try {
                const joined = await joinHouseholdByPairingCode(rawCode, firebaseUser);
                applyRemoteHouseholdInit(joined);
                setPairingCode(null);
                try {
                  window.sessionStorage.removeItem(PENDING_PAIR_STORAGE_KEY);
                } catch {
                  // Ignore
                }
              } catch (err) {
                setSyncStatusError(formatFirebaseSyncError(err, 'Beitritt fehlgeschlagen.'));
              }
            }}
            onPushNow={async () => {
              if (!syncGroupId) return;
              setCloudSyncing(true);
              setSyncStatusError('');
              try {
                lastPushedJsonRef.current = JSON.stringify(sanitizeStateForFirestore(stateRef.current));
                await tryPushGroupState(syncGroupId, stateRef.current, syncGroupName);
              } catch (err) {
                setSyncStatusError(formatFirebaseSyncError(err, 'Synchronisation fehlgeschlagen.'));
              } finally {
                setCloudSyncing(false);
              }
            }}
            onHandoffToDevice={async (targetDeviceId, tab, view) => {
              if (!syncGroupId) return;
              await sendDeviceHandoff(syncGroupId, targetDeviceId, tab, view, localDevice.name);
            }}
            onPullDeviceTabHere={(dev) => {
              if (isValidTabKey(dev.activeTab)) {
                setActiveTab(dev.activeTab);
              }
              setDevicesModalOpen(false);
            }}
            onRemoveDevice={async (deviceId) => {
              if (!syncGroupId) return;
              await removeLinkedDevice(syncGroupId, deviceId);
            }}
            onLeaveHousehold={async () => {
              if (!syncGroupId || !firebaseUser) return;
              const nextGroup = await leaveHouseholdGroup(
                syncGroupId,
                firebaseUser,
                stateRef.current,
                localDevice
              );
              if (nextGroup) {
                applyRemoteHouseholdInit(nextGroup);
              } else {
                setSyncGroupId('');
                setSyncGroupName('Mein Haushalt');
                setSyncGroupOwnerUid('');
                setSyncMemberCount(1);
                setLinkedDevices([]);
              }
              setPairingCode(null);
            }}
          />
        </Suspense>
        </AppErrorBoundary>
      )}

      {setupModalOpen && (
        <AppErrorBoundary sectionTitle="Einrichtungs-Assistent" onReset={() => setSetupModalOpen(false)}>
        <Suspense fallback={null}>
          <IntroSetupModal
            key={setupModalNonce}
            open={setupModalOpen}
            preferences={state.preferences}
            equipment={state.equipment}
            budgetLimits={state.budgetLimits}
            onPreviewTheme={handlePreviewTheme}
            onComplete={handleCompleteIntroSetup}
            onSkip={handleSkipIntroSetup}
          />
        </Suspense>
        </AppErrorBoundary>
      )}

      {inviteLoginModalOpen && !inviteUser && (
        <InviteEmailLoginModal
          open={inviteLoginModalOpen}
          initialEmail={initialQuery.inviteEmail}
          onClose={() => setInviteLoginModalOpen(false)}
          onAuthenticated={(token, user) => {
            setInviteLoginModalOpen(false);
            handleInviteAuthChange(token, user);
          }}
        />
      )}

      {serverMode && currentUser?.mustChangePassword && (
        <ForcePasswordChangeModal
          open={true}
          userEmail={currentUser.emailHint || ''}
          userDisplayName={currentUser.displayName || ''}
          requireUsernameSetup={currentUser.profileCompleted === false}
          busy={forcePwBusy}
          error={forcePwError}
          onSubmit={async (currentPassword, newPassword, profile) => {
            setForcePwBusy(true);
            setForcePwError('');
            try {
              const res = await api.changePassword(currentPassword, newPassword, profile);
              if (res.user) {
                setCurrentUser(res.user);
              } else {
                const me = await api.me();
                setCurrentUser(me.user);
              }
              void refreshServerState();
              setSetupModalNonce((n) => n + 1);
              setSetupModalOpen(true);
            } catch (err) {
              setForcePwError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
            } finally {
              setForcePwBusy(false);
            }
          }}
          onLogout={() => {
            void api.logout().catch(() => {});
            setCurrentUser(null);
            setForcePwError('');
          }}
        />
      )}

      {!serverMode && inviteUser?.mustChangePassword && (
        <ForcePasswordChangeModal
          open={true}
          userEmail={inviteUser.email}
          userDisplayName={inviteUser.displayName}
          busy={forcePwBusy}
          error={forcePwError}
          onSubmit={handleForceChangePasswordSubmit}
          onLogout={handleForceLogout}
        />
      )}

      {viewMode === 'desktop' && (
        <>
          <QuickActionSheet
            open={quickActionOpen}
            onClose={() => setQuickActionOpen(false)}
            activeContext={activeTab}
            inboxCount={state.inbox.length}
            isRealPhoneDevice={isRealPhoneDevice}
            mode="desktop"
            onScanBarcode={() => setDesktopBarcodeOpen(true)}
            onOpenReceiptScan={() => handleSelectTab('inbox')}
            onOpenProductPhoto={() => setDesktopProductPhotoOpen(true)}
            onOpenInbox={() => handleSelectTab('inbox')}
            onQuickManualAdd={() => {
              if (activeTab === 'wochenplan' || activeTab === 'angebote') {
                handleSelectTab('wochenplan');
              } else if (activeTab === 'budget') {
                handleSelectTab('budget');
              } else if (activeTab === 'kochen') {
                handleSelectTab('kochen');
              } else {
                handleSelectTab('vorrat');
              }
            }}
            onOpenCalendar={() => handleSelectTab('kalender')}
            onOpenLinkedDevices={() => setDevicesModalOpen(true)}
            onOpenSettings={() => {
              setSettingsSubTab('display');
              handleSelectTab('einstellungen');
            }}
            onSwitchViewMode={isRealPhoneDevice ? () => setViewMode('mobile') : undefined}
            onOpenAdmin={isAnyAdmin ? () => handleSelectTab('admin') : undefined}
          />

          {desktopBarcodeOpen && (
            <Suspense fallback={null}>
              <BarcodeScannerModal
                open={desktopBarcodeOpen}
                mode="add"
                serverMode={serverMode}
                allowExternalLookup={serverMode || !state.preferences.privacy?.localOnlyStrict}
                allowCamera={isRealPhoneDevice}
                selectedStores={state.preferences.selectedStores}
                inventoryItems={state.inventory}
                onClose={() => setDesktopBarcodeOpen(false)}
                onLookupBarcode={serverMode ? handleLookupBarcodeServer : handleLookupBarcodePreview}
                onConfirm={async (payload) => {
                  if (serverMode) {
                    await handleAddFromBarcodeServer(payload);
                  } else {
                    await handleAddFromBarcodeLocal(payload);
                  }
                }}
              />
            </Suspense>
          )}

          {desktopProductPhotoOpen && (
            <Suspense fallback={null}>
              <ProductPhotoShoppingModal
                open={desktopProductPhotoOpen}
                allowCamera={isRealPhoneDevice}
                storeOptions={state.preferences.selectedStores}
                inventory={state.inventory}
                offers={state.offers}
                onLookupBarcode={serverMode ? handleLookupBarcodeServer : handleLookupBarcodePreview}
                onAddToShoppingList={(itemName, store, extra) => {
                  handleQuickAddShopping({
                    item: itemName,
                    store,
                    category: extra?.category,
                    priority: extra?.priority,
                    note: extra?.note,
                    offerPrice: extra?.offerPrice,
                  });
                }}
                onClose={() => setDesktopProductPhotoOpen(false)}
              />
            </Suspense>
          )}
        </>
      )}
    </div>
    </PhotoEnrichmentContext.Provider>
    </PhotoModeContext.Provider>
  );
}
