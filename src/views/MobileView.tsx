import React, { Suspense, lazy, memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  ArrowUpDown,
  Ban,
  Bell,
  BookMarked,
  BookOpen,
  BookmarkPlus,
  CalendarCheck2,
  CalendarDays,
  Camera,
  Check,
  CheckCircle2,
  ChefHat,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Filter,
  Heart,
  HelpCircle,
  Home,
  ImageDown,
  ImagePlus,
  Inbox,
  Info,
  Link2,
  Loader2,
  LogOut,
  Menu,
  Minus,
  Monitor,
  MoreHorizontal,
  Package,
  PackageOpen,
  Palette,
  Pause,
  Pencil,
  Play,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ScanBarcode,
  Search,
  Send,
  Settings,
  Share2,
  ShoppingBasket,
  ShoppingCart,
  SkipForward,
  Snowflake,
  Sparkles,
  Store,
  Sun,
  Tag,
  Trash2,
  Upload,
  Utensils,
  Wallet,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import type { BarcodeConfirmPayload } from '../components/BarcodeScannerModal';
import { AppErrorBoundary } from '../components/AppErrorBoundary';
import { DisplayOptionsMenu } from '../components/DisplayOptionsMenu';
import {
  InventoryHistoryControls,
  MealPlanHistoryControls,
} from '../components/InventoryHistoryControls';
import { InventoryStockEditor } from '../components/InventoryStockEditor';
import { MealSlotIconBadge } from '../components/MealSlotIcon';
import { QuickActionSheet, type QuickActionContext } from '../components/QuickActionSheet';
import { RecipeDetailModal } from '../components/RecipeDetailModal';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { ProductGlyph } from '../components/ProductGlyph';
import { QuickOpenDeductBar } from '../components/QuickOpenDeductBar';
import { ReceiptReviewModal } from '../components/ReceiptReviewModal';
import { SEMANTIC_CATEGORIES } from '../lib/semanticColors';

const ApplianceIdentifyModal = lazy(() =>
  import('../components/ApplianceIdentifyModal').then((m) => ({ default: m.ApplianceIdentifyModal }))
);
const BarcodeScannerModal = lazy(() =>
  import('../components/BarcodeScannerModal').then((m) => ({ default: m.BarcodeScannerModal }))
);
const GuidedWeekPlanWizard = lazy(() =>
  import('../components/GuidedWeekPlanWizard').then((m) => ({ default: m.GuidedWeekPlanWizard }))
);
const ProductCatalogModal = lazy(() =>
  import('../components/ProductCatalogModal').then((m) => ({ default: m.ProductCatalogModal }))
);
const ProductPhotoShoppingModal = lazy(() =>
  import('../components/ProductPhotoShoppingModal').then((m) => ({ default: m.ProductPhotoShoppingModal }))
);

const MOBILE_INV_PAGE_SIZE = 60;
const MOBILE_OFFERS_PAGE_SIZE = 60;
import { DEFAULT_PRIVACY_PREFERENCES, downloadTextFile } from '../lib/analytics';
import { isRealMobilePhoneDevice } from '../lib/deviceCapabilities';
import {
  DEFAULT_DISPLAY_PREFERENCES,
  DISPLAY_PRESETS,
  EQUIPMENT_GROUPS,
  EXPANDED_STORE_CATALOG,
  MODULAR_NECESSITY_MODULES,
  STORAGE_LOCATIONS,
  THEME_OPTIONS,
  inferDefaultBuyStrategy,
  inferStapleGroup,
  mapOfferCategoryToInventoryCategory,
} from '../lib/catalogs';
import {
  BUDGET_CATEGORIES,
  DEFAULT_OFFER_EXCLUSIONS,
  DEFAULT_STORES,
  DIET_OPTIONS,
  INVENTORY_CATEGORIES,
  OFFER_CATEGORIES,
  OFFER_EXCLUSION_PRESETS,
  PACKAGING_OPTIONS,
  answerCookingQuestion,
  applyPackagingTagToName,
  clearDeviceCaches,
  measureDeviceStorageKb,
  calculateBudgetPacing,
  calculateShoppingCostSummary,
  cleanOfferDisplayName,
  computeDiscountPercent,
  computeExpiresAt,
  computeNormalizedUnitPrice,
  deriveOfferCategory,
  detectAldiRegion,
  detectContainerKind,
  detectKnownBrands,
  evaluateOfferExclusion,
  formatEur,
  formatExpiryLabel,
  formatLocationHint,
  getIsoWeekKeyForDate,
  getStoreEmptyBadgeMeta,
  isNonFoodOfferCategory,
  normalizeAmountWithFillTag,
  parseGermanFloat,
  rankRescueRecipes,
  resolveIngredientIconKey,
  scaleIngredientAmount,
  statusFromExpiry,
  storeMatches,
} from '../lib/domain';
import { clearLazyPhotoCache } from '../lib/productPhotoFinder';
import { getOfferSourceStatusBadge } from '../lib/offerDedup';
import { formatGroupedStoreSummary, groupOffersAcrossMarkets } from '../lib/offerGrouping';
import {
  convertRecipeStepUnits,
  formatIngredientForUnitSystem,
  type UnitSystem,
} from '../lib/cookingUnits';
import {
  AISLE_LABELS,
  classifyShoppingAisle,
  getAisleSortIndex,
} from '../lib/aisleOrder';
import { getOfflineQueueCount, subscribeOfflineQueue } from '../lib/offlineQueue';
import {
  buildPortraitCameraConstraints,
  captureShotPairFromVideo,
  classifyPreviewScan,
  detectDocumentBounds,
  formatDetectedScanLabel,
  getCameraFrameClass,
  normalizeAndRotateImageFile,
  prepareShotPairFromFile,
  RECEIPT_MAX_SIDE,
  rotateClockwise,
  type DocumentDetectionResult,
} from '../lib/imageOrientation';
import { lookupLocalBarcode } from '../lib/localCatalog';
import {
  DEFAULT_EXPIRY_NOTIFICATIONS,
  buildExpiryAlertSummary,
  getNotificationPermission,
  isNotificationSupported,
  requestNotificationPermission,
  sendBrowserNotification,
} from '../lib/notifications';
import {
  PlanImpactReport,
  SelectedDayImpactBar,
} from '../components/PlanImpactReport';
import { buildPlanImpactReport } from '../lib/planReport';
import {
  addDaysIso,
  computeInventorySignature,
  DEFAULT_MEAL_SLOTS,
  formatPlanDateRangeLabel,
  previewIdentifyAppliance,
  resolveDayDisabledSlotIds,
  resolveDayScheduleType,
} from '../lib/plannerLogic';
import {
  buildStagedEntryFromParsedReceipt,
  hasReceiptTextCues,
  parseGermanReceiptText,
} from '../lib/receiptParser';
import { isPdfFile } from '../lib/pdfReceipt';
import {
  importPdfReceiptFile,
  prepareClientUploadImages,
  recognizeReceiptSmart,
} from '../lib/receiptOcrClient';
import {
  MAX_GUIDED_RECEIPT_SECTIONS,
  assessReceiptBatch,
  assessReceiptLength,
  getNextReceiptSectionGuidance,
  getReceiptSectionLabel,
} from '../lib/receiptCaptureGuide';
import {
  buildStagedProductScanEntry,
  parsePantryQuickListText,
  recognizeProductFromPhoto,
} from '../lib/productPhotoRecognizer';
import {
  QUICK_SNACK_PRESETS,
  RECIPE_CATALOG,
  REFERENCE_TODAY_ISO,
  SAMPLE_SCANS,
  findCatalogRecipeByTitle,
  type QuickSnackPreset,
} from '../lib/seedData';
import {
  canonicalBuyKey,
  autoResolveExpiryConflictsOnPlan,
  computeClosedShopDatesForPlan,
  countPlannedItemsPendingForShopping,
  dedupeExpiryScheduleConflicts,
  evaluatePlanStapleAdvisories,
  findExpiryScheduleConflicts,
  findUnscheduledUrgentPantryItems,
  getSlotRecipeAlternatives,
  matchPlannedItemToShoppingList,
  matchesWithSynonyms,
  partitionUnscheduledUrgentPantryItems,
  rankAllOfferCandidatesForIngredient,
} from '../lib/smartPlanner';
import {
  addSealedPacks,
  computeStockMetrics,
  consumeOnePieceOrUnit,
  getEffectiveUrgencyStatus,
  isDiscreteCountPack,
  isItemCriticalFood,
  isShelfStableNonCriticalItem,
  openSealedPack,
  suggestShelfLifeProfile,
} from '../lib/stock';
import type { InventoryHistoryState } from '../lib/inventoryHistory';
import type { MealPlanHistoryState } from '../lib/mealPlanHistory';
import {
  classifyUnitStandard,
  formatGarlicHint,
  validateItemUnit,
} from '../lib/unitStandards';
import { extractSafeHttpUrl, isDirectRecipeUrl } from '../lib/tasteLearning';
import { KitchenTimer, StepDurationChips } from '../components/KitchenTimer';
import type {
  AppState,
  ApplianceIdentifyResult,
  ApplianceProfile,
  ArchivedReceipt,
  BarcodeLookupResult,
  BudgetCategory,
  CalendarDayEntry,
  CalendarDayMode,
  CatalogEntry,
  CookedComponent,
  CustomDishIngredient,
  CustomStoreSource,
  DayScheduleType,
  DetectedScanType,
  DisplayDensity,
  DisplayPreferences,
  ExcludedRule,
  ExpenseEntry,
  ExpiryNotificationPreferences,
  FavoriteDishEntry,
  InventoryCategory,
  InventoryItem,
  MealPlan,
  MealPlanDay,
  MealPlanOfferOverride,
  MealSlotConfig,
  MobileStartTab,
  OfferCategory,
  OfferExclusionGroupKey,
  OfferExclusionPreferences,
  OfferFetchReport,
  OfferProbeResult,
  OfferSourceStatus,
  PackagingKind,
  PhotoCandidate,
  PhotoMode,
  PlannedMealSlot,
  PlannedRecipe,
  PlannedShoppingItem,
  PlannedShoppingRowAction,
  PlannedShoppingTrip,
  QuarterTurn,
  RecipeCard,
  RecipeVerifyHit,
  ScanUploadResult,
  ScanUploadType,
  ScopeMode,
  ShoppingCadenceMode,
  ShoppingItem,
  ShoppingPriority,
  ShoppingScheduleConfig,
  StagedScanEntry,
  StapleRule,
  StorageLocation,
  TabKey,
  UserPreferences,
  WeeklyOffer,
} from '../lib/types';

export type MobileTab = 'home' | 'inventory' | 'shopping' | 'cook' | 'budget' | 'camera' | 'more';

export type MobileParitySection =
  | 'home'
  | 'planner'
  | 'inbox'
  | 'offers'
  | 'calendar'
  | 'budget'
  | 'cooking_full'
  | 'inventory_full'
  | 'settings';

function resolveMobileShoppingBuyMeta(item: ShoppingItem): { dateIso: string; label: string } {
  if (item.plannedBuyDate || item.plannedBuyLabel) {
    const raw = item.plannedBuyLabel || item.plannedBuyDate || '';
    return {
      dateIso: item.plannedBuyDate || '',
      label: raw.replace(/^Einkauf\s+/i, '').trim(),
    };
  }
  const m = item.note?.match(/Einkauf\s+([A-Za-zÄÖÜäöü]{2}\s+\d{2}\.\d{2}\.)/i);
  if (m) {
    return { dateIso: '', label: m[1].replace(/^Einkauf\s+/i, '').trim() };
  }
  return { dateIso: '', label: '' };
}

interface QueuedShot {
  id: string;
  file: File;
  previewUrl: string;
  rawFile: File;
  rawPreviewUrl: string;
  width: number;
  height: number;
  rotation: QuarterTurn;
  bakedRotation: boolean;
  enhanced: boolean;
  detectedBluePaper?: boolean;
}

interface MobileViewProps {
  initialTab?: MobileTab;
  explicitInitialTab?: boolean;
  inboxCount: number;
  inventory?: InventoryItem[];
  shoppingList: ShoppingItem[];
  offers?: WeeklyOffer[];
  customStores?: CustomStoreSource[];
  lastOfferFetchReport?: OfferFetchReport | null;
  offerExclusions?: OfferExclusionPreferences;
  onUpdateOfferExclusions?: (next: OfferExclusionPreferences) => void;
  plannedRecipes?: PlannedRecipe[];
  activePlanned: PlannedRecipe | null;
  onSelectActiveCook?: (id: string) => void;
  checkedSteps: Record<string, boolean>;
  selectedStores?: string[];
  todayIso?: string;
  calendarDays?: CalendarDayEntry[];
  cookedComponents?: CookedComponent[];
  expiryNotifications?: ExpiryNotificationPreferences;
  serverMode?: boolean;
  syncingNow?: boolean;
  offlineFallbackMode?: boolean;
  lastSnapshotAt?: string;
  onReconnectServer?: () => Promise<void>;
  onRefresh?: () => Promise<void>;
  onFetchWeeklyOffers?: (
    store: string,
    opts?: {
      fetchAllCatalog?: boolean;
      allStoreNames?: string[];
      onProgress?: (message: string) => void;
      signal?: AbortSignal;
    }
  ) => Promise<OfferFetchReport | void>;
  onUploadScanFiles?: (
    scanType: ScanUploadType,
    files: File[],
    store?: string,
    rotation?: QuarterTurn,
    allowVision?: boolean
  ) => Promise<ScanUploadResult>;
  onStageStructuredScan?: (entry: StagedScanEntry, taskLabel: string) => Promise<StagedScanEntry>;
  onStageScan: (entry: StagedScanEntry, taskLabel: string) => void;
  onUpdateInventoryItems?: (updater: (prev: InventoryItem[]) => InventoryItem[], historyLabel?: string) => void;
  inventoryHistory?: InventoryHistoryState;
  onUndoInventory?: () => void;
  onRedoInventory?: () => void;
  onMobileTabChange?: (tab: MobileTab) => void;
  onJumpInventoryPast?: (pastIndex: number) => void;
  onJumpInventoryFuture?: (futureIndex: number) => void;
  onClearInventoryHistory?: () => void;
  mealPlanHistory?: MealPlanHistoryState;
  onUndoMealPlan?: () => void;
  onRedoMealPlan?: () => void;
  onJumpMealPlanPast?: (pastIndex: number) => void;
  onJumpMealPlanFuture?: (futureIndex: number) => void;
  onClearMealPlanHistory?: () => void;
  onToggleShopping: (id: string) => void;
  onAddShoppingItem?: (
    itemName: string,
    store?: string,
    extra?: {
      category?: InventoryCategory;
      priority?: ShoppingPriority;
      note?: string;
      offerStore?: string;
      offerProduct?: string;
      offerPrice?: number;
      scope?: ScopeMode;
      plannedBuyDate?: string;
      plannedBuyLabel?: string;
    }
  ) => void;
  onRemoveShoppingItem?: (id: string) => void;
  onSwapShoppingOffer?: (shoppingId: string, offer: WeeklyOffer) => void;
  onAddOfferToShopping?: (offer: WeeklyOffer) => void;
  onAddManualOffer?: (offer: Omit<WeeklyOffer, 'id'>) => void;
  onDeleteOffer?: (id: string) => void;
  onClearOffers?: (store: string) => void;
  onAddCustomStore?: (payload: {
    name: string;
    flyerUrl: string;
    searchQuery: string;
    lastProbeStatus?: OfferSourceStatus;
    lastProbeNote?: string;
  }) => Promise<void>;
  onProbeCustomStore?: (payload: {
    store: string;
    flyerUrl: string;
    searchQuery: string;
  }) => Promise<OfferProbeResult>;
  onDeleteCustomStore?: (storeId: number, name: string) => Promise<void>;
  onClearOfferPhoto?: (offerId: string) => void;
  onReloadSingleOfferPhoto?: (offerId: string) => Promise<string>;
  onClearCheckedShopping?: () => void;
  onToggleStep: (key: string) => void;
  onMarkCooked: (
    planned: PlannedRecipe,
    opts?: {
      servingsScale?: number;
      leftoverPortions?: number;
      leftoverStorage?: 'fridge' | 'freezer';
    }
  ) => void;
  lastCookUndoLabel?: string | null;
  onUndoLastCook?: () => void;
  onDismissCookUndo?: () => void;
  onSwitchToDesktop: (targetTab?: TabKey) => void;
  onUpdateExpiryNotifications?: (patch: Partial<ExpiryNotificationPreferences>) => void;
  onLookupBarcode?: (ean: string) => Promise<BarcodeLookupResult>;
  onAddFromBarcode?: (payload: BarcodeConfirmPayload) => Promise<void>;
  equipment?: Record<string, boolean>;
  equipmentKeys?: string[];
  onToggleEquipment?: (name: string) => void;
  onIdentifyAppliance?: (file: File, rotateDeg: QuarterTurn) => Promise<ApplianceIdentifyResult>;
  onSaveAppliance?: (payload: Omit<ApplianceProfile, 'id' | 'addedAt'>) => Promise<void> | void;
  linkedDeviceCount?: number;
  syncConnected?: boolean;
  onOpenLinkedDevices?: () => void;
  onFetchPhotoCandidates?: (
    itemId: string,
    query: string,
    packaging: PackagingKind,
    ean?: string
  ) => Promise<PhotoCandidate[]>;
  onPickPhotoCandidate?: (itemId: string, imageUrl: string) => Promise<string>;
  onUploadInventoryPhoto?: (itemId: string, file: File) => Promise<string>;
  onClearPhoto?: (itemId: string) => Promise<void>;
  onListCatalog?: (query: string) => Promise<CatalogEntry[]>;
  onUploadCatalogPhoto?: (entryId: string, file: File) => Promise<CatalogEntry>;
  onDeleteCatalogEntry?: (entryId: string) => Promise<void>;
  onEnrichInventoryImages?: (opts?: { forceRefresh?: boolean; allowExternalOverride?: boolean }) => Promise<string>;
  onEnrichOfferImages?: (opts?: { forceRefresh?: boolean; allowExternalOverride?: boolean }) => Promise<string>;
  onEnrichAllImages?: (opts?: { forceRefresh?: boolean; allowExternalOverride?: boolean }) => Promise<string>;
  onEnableExternalPhotosAndEnrich?: (scope: 'offers' | 'inventory' | 'all') => Promise<string>;
  onChangePhotoMode?: (photoMode: PhotoMode) => void;
  display?: DisplayPreferences;
  onChangeDisplay?: (display: DisplayPreferences) => void;
  inboxEntries?: StagedScanEntry[];
  onCommitScan?: (entry: StagedScanEntry) => void;
  onUpdateInboxEntry?: (entry: StagedScanEntry) => void;
  onDiscardScan?: (id: string) => void;
  onUploadReceiptText?: (text: string, store?: string) => Promise<void>;
  onUploadReceiptPdf?: (file: File, store?: string) => Promise<void>;
  mealPlan?: MealPlan;
  stapleRules?: StapleRule[];
  onUpdateStapleRules?: (next: StapleRule[]) => void;
  onUpsertStapleRule?: (rule: Omit<StapleRule, 'id'> & { id?: string }) => void;
  onReplanWeek?: (opts?: { mustIncludePantryIds?: string[] }) => void;
  onApplyPlannedShoppingUpdates?: (payload: {
    actions: Record<string, PlannedShoppingRowAction>;
    favoritesToToggle?: string[];
    unskipKeys?: string[];
    offerOverridesPatch?: Record<string, MealPlanOfferOverride | null>;
    stapleWatchItems?: PlannedShoppingItem[];
    reworkPlan?: boolean;
  }) => void;
  onReplanDay?: (dayIdx: number, extraAvoidTitle?: string) => void;
  onApplyGuidedPlan?: (
    nextPlan: MealPlan,
    options: {
      syncToCalendar: boolean;
      applyMode?: 'append' | 'replace';
      mealSlots: import('../lib/types').MealSlotConfig[];
      workSchedule: import('../lib/types').WorkScheduleConfig;
      defaultPlanDays: number;
      storePlaces: Record<string, import('../lib/types').StorePlaceMeta>;
      servings?: number;
      shoppingSchedule?: import('../lib/types').ShoppingScheduleConfig;
      convenienceMode?: 'busy_only' | 'always' | 'off';
      diversityFocus?: import('../lib/types').DiversityFocus;
    }
  ) => void;
  onSyncPlanToCalendar?: () => void;
  onAddQuickMealToDay?: (
    dayIndex: number,
    payload: {
      preset?: QuickSnackPreset;
      customTitle?: string;
      slotId: string;
      customIngredients?: CustomDishIngredient[];
      prepMinutes?: number;
    }
  ) => void;
  onRemoveSlotFromDay?: (dayIndex: number, slotEntryId: string) => void;
  onToggleSlotForDay?: (dayIndex: number, slotConfig: MealSlotConfig, enable: boolean) => void;
  onReplaceSlotRecipe?: (dayIndex: number, slotEntryId: string, recipe: RecipeCard) => void;
  onRegenerateSlotRecipe?: (
    dayIndex: number,
    slotEntryId: string,
    opts?: { avoidTitles?: string[]; filterMode?: 'all' | 'quick_frozen' }
  ) => void;
  onUpdateDaySchedule?: (dayIndex: number, mode: DayScheduleType | 'away' | 'eating_out', replanSlots?: boolean) => void;
  onUpdateDayServings?: (dayIndex: number, servings: number) => void;
  onCopyDayOrSlot?: (
    sourceDayIndex: number,
    targetDayIndex: number,
    opts?: { sourceSlotId?: string; asBatchLeftover?: boolean }
  ) => void;
  onMarkSlotCooked?: (slot: PlannedMealSlot, servings: number) => void;
  onUpdateSlotIngredients?: (
    dayIndex: number,
    slotEntryId: string,
    customIngredients: CustomDishIngredient[]
  ) => void;
  onSetSlotConsumptionStatus?: (
    dayIndex: number,
    slotEntryId: string,
    status: import('../lib/types').SlotConsumptionStatus,
    opts?: { actualEatenTitle?: string; deductPantry?: boolean }
  ) => void;
  onSwapMealSlots?: (
    sourceDayIndex: number,
    sourceSlotId: string,
    targetDayIndex: number,
    targetSlotId?: string
  ) => void;
  onAutoResolveExpiryConflicts?: () => {
    movedItems: number;
    remainingItems: number;
    message: string;
  } | void;
  onFreezeExpiringItem?: (itemId: string) => void;
  onSaveCustomRecipe?: (recipe: RecipeCard) => void;
  onUpdateFavoriteDishes?: (nextFavorites: FavoriteDishEntry[]) => void;
  onGeneratePlanFromFavorites?: (daysCount: number) => void;
  onReconcilePlannedShoppingList?: () => void;
  onUpdateShoppingSchedule?: (next: ShoppingScheduleConfig) => void;
  onUpdateStorePlace?: (store: string, patch: Partial<import('../lib/types').StorePlaceMeta>) => void;
  onPlanRecipe?: (recipe: RecipeCard) => void;
  onAddExclusion?: (rule: Omit<ExcludedRule, 'id'>) => void;
  onDeleteExclusion?: (id: string) => void;
  onGenerateRescueLive?: (wish: string) => Promise<RecipeCard[]>;
  onAskFollowupLive?: (recipe: RecipeCard, question: string) => Promise<string>;
  onVerifyRecipe?: (title: string) => Promise<RecipeVerifyHit[]>;
  expenses?: ExpenseEntry[];
  receipts?: ArchivedReceipt[];
  budgetLimits?: Record<BudgetCategory, number>;
  onAddExpense?: (entry: Omit<ExpenseEntry, 'id'>) => void;
  onDeleteReceipt?: (id: string) => void;
  onSaveCalendarDay?: (entry: CalendarDayEntry) => void;
  onUpdateCookedComponent?: (
    id: string,
    patch: Partial<Pick<CookedComponent, 'portionsRemaining' | 'containerCount' | 'storage' | 'expiresAt' | 'notes'>>
  ) => void;
  preferences?: UserPreferences;
  onUpdatePreferences?: (patch: Partial<UserPreferences>) => void;
  excludedRules?: ExcludedRule[];
  fullState?: AppState;
  jumpTarget?: { tab: MobileTab; section: MobileParitySection | null; nonce: number } | null;
  renderParitySection?: (section: MobileParitySection) => React.ReactNode;
  onOpenCookingFocus?: (opts: { tab: 'custom' | 'shop_plan'; openCustomModal?: boolean; focusUrl?: boolean }) => void;
  onOpenIntroSetup?: () => void;
  currentUsername?: string;
  currentDisplayName?: string;
  onLogout?: () => void;
}

const MOBILE_SESSION_STORAGE_KEY = 'sparkueche_mobile_session_v1';

interface MobileSessionSnapshot {
  tab: MobileTab;
  shoppingSubTab: 'list' | 'offers' | 'planner';
  cookSubTab: 'guide' | 'recipes';
  invViewMode: 'quick' | 'full';
  activeMoreSection: MobileParitySection | null;
  shopGroupedByStore: boolean;
  shopGroupMode?: 'none' | 'store' | 'buy_date' | 'aisle';
  offerStoreFilter: string;
  cookServingsById: Record<string, number>;
  checkedCookIngredients: Record<string, boolean>;
  timerDurationSec: number;
  timerEndAtMs: number | null;
  savedAt: string;
}

function loadMobileSession(): Partial<MobileSessionSnapshot> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(MOBILE_SESSION_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<MobileSessionSnapshot>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

const PREVIEW_CYCLE: DetectedScanType[] = ['receipt', 'product', 'flyer'];

const SwipeRow: React.FC<{
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  leftHint?: string;
  rightHint?: string;
  children: React.ReactNode;
}> = ({ onSwipeLeft, onSwipeRight, leftHint, rightHint, children }) => {
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const axisRef = useRef<'h' | 'v' | null>(null);
  const offsetXRef = useRef(0);
  const swipedRef = useRef(false);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const rightHintRef = useRef<HTMLDivElement | null>(null);
  const leftHintRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const applyVisualOffset = (nextX: number, immediate: boolean) => {
    offsetXRef.current = nextX;
    const row = rowRef.current;
    if (row) {
      if (immediate) {
        row.style.transition = 'none';
      } else {
        row.style.transition = '';
      }
      row.style.transform = nextX !== 0 ? `translate3d(${nextX}px, 0, 0)` : '';
    }
    if (rightHintRef.current) {
      rightHintRef.current.style.opacity = nextX > 12 ? '1' : '0';
    }
    if (leftHintRef.current) {
      leftHintRef.current.style.opacity = nextX < -12 ? '1' : '0';
    }
  };

  const resetSwipe = () => {
    startRef.current = null;
    axisRef.current = null;
    setDragging(false);
    applyVisualOffset(0, false);
  };

  return (
    <div className="relative overflow-hidden bg-[#161119]" style={{ touchAction: 'pan-y' }}>
      {rightHint && (
        <div
          ref={rightHintRef}
          style={{ opacity: 0 }}
          className="absolute inset-y-0 left-0 flex items-center pl-4 text-xs font-semibold text-[#6EC494] pointer-events-none transition-opacity duration-75"
        >
          {rightHint}
        </div>
      )}
      {leftHint && (
        <div
          ref={leftHintRef}
          style={{ opacity: 0 }}
          className="absolute inset-y-0 right-0 flex items-center pr-4 text-xs font-semibold text-[#DE6B9C] pointer-events-none transition-opacity duration-75"
        >
          {leftHint}
        </div>
      )}
      <div
        ref={rowRef}
        onTouchStart={(e) => {
          if (e.touches.length !== 1) return;
          const targetEl = e.target as HTMLElement | null;
          if (targetEl?.closest('input, textarea, select, [data-no-swipe="true"]')) {
            startRef.current = null;
            return;
          }
          const t = e.touches[0];
          startRef.current = { x: t.clientX, y: t.clientY };
          axisRef.current = null;
          swipedRef.current = false;
          offsetXRef.current = 0;
        }}
        onTouchMove={(e) => {
          if (!startRef.current || e.touches.length !== 1) return;
          const t = e.touches[0];
          const dx = t.clientX - startRef.current.x;
          const dy = t.clientY - startRef.current.y;
          if (!axisRef.current && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
            axisRef.current = Math.abs(dx) > Math.abs(dy) * 1.1 ? 'h' : 'v';
            if (axisRef.current === 'h') {
              setDragging(true);
            }
          }
          if (axisRef.current === 'h') {
            const clamped = Math.max(onSwipeLeft ? -96 : 0, Math.min(onSwipeRight ? 96 : 0, dx));
            if (Math.abs(clamped) > 10) {
              swipedRef.current = true;
            }
            applyVisualOffset(clamped, true);
          }
        }}
        onTouchEnd={() => {
          const finalOffset = offsetXRef.current;
          const hadHorizontal = axisRef.current === 'h' && Math.abs(finalOffset) > 10;
          if (finalOffset <= -56 && onSwipeLeft) {
            onSwipeLeft();
          } else if (finalOffset >= 56 && onSwipeRight) {
            onSwipeRight();
          }
          resetSwipe();
          if (hadHorizontal) {
            window.setTimeout(() => {
              swipedRef.current = false;
            }, 80);
          }
        }}
        onTouchCancel={resetSwipe}
        onClickCapture={(e) => {
          if (swipedRef.current) {
            e.preventDefault();
            e.stopPropagation();
            swipedRef.current = false;
          }
        }}
        style={{ willChange: dragging ? 'transform' : undefined }}
        className={`relative bg-[#1D1620] ${dragging ? '' : 'transition-transform duration-150 ease-out'}`}
      >
        {children}
      </div>
    </div>
  );
};

export const MobileView: React.FC<MobileViewProps> = memo(({
  initialTab = 'shopping',
  explicitInitialTab = false,
  inboxCount,
  inventory = [],
  shoppingList,
  offers = [],
  customStores = [],
  lastOfferFetchReport = null,
  offerExclusions,
  onUpdateOfferExclusions,
  plannedRecipes = [],
  activePlanned,
  onSelectActiveCook,
  checkedSteps,
  selectedStores,
  todayIso = REFERENCE_TODAY_ISO,
  calendarDays = [],
  cookedComponents = [],
  expiryNotifications = DEFAULT_EXPIRY_NOTIFICATIONS,
  serverMode = false,
  syncingNow = false,
  offlineFallbackMode = false,
  lastSnapshotAt = '',
  onReconnectServer,
  onRefresh,
  onFetchWeeklyOffers,
  onUploadScanFiles,
  onStageStructuredScan,
  onStageScan,
  onUpdateInventoryItems,
  inventoryHistory,
  onUndoInventory,
  onRedoInventory,
  onMobileTabChange,
  onJumpInventoryPast,
  onJumpInventoryFuture,
  onClearInventoryHistory,
  mealPlanHistory,
  onUndoMealPlan,
  onRedoMealPlan,
  onJumpMealPlanPast,
  onJumpMealPlanFuture,
  onClearMealPlanHistory,
  onToggleShopping,
  onAddShoppingItem,
  onRemoveShoppingItem,
  onSwapShoppingOffer,
  onAddOfferToShopping,
  onAddManualOffer,
  onDeleteOffer,
  onClearOffers,
  onAddCustomStore,
  onProbeCustomStore,
  onDeleteCustomStore,
  onClearOfferPhoto,
  onReloadSingleOfferPhoto,
  onClearCheckedShopping,
  onToggleStep,
  onMarkCooked,
  lastCookUndoLabel = null,
  onUndoLastCook,
  onDismissCookUndo,
  onSwitchToDesktop,
  onUpdateExpiryNotifications,
  onLookupBarcode,
  onAddFromBarcode,
  equipment = {},
  equipmentKeys = [],
  onToggleEquipment,
  onIdentifyAppliance,
  onSaveAppliance,
  linkedDeviceCount = 0,
  syncConnected = false,
  onOpenLinkedDevices,
  onFetchPhotoCandidates,
  onPickPhotoCandidate,
  onUploadInventoryPhoto,
  onClearPhoto,
  onListCatalog,
  onUploadCatalogPhoto,
  onDeleteCatalogEntry,
  onEnrichInventoryImages,
  onEnrichOfferImages,
  onEnrichAllImages,
  onEnableExternalPhotosAndEnrich,
  onChangePhotoMode,
  display,
  onChangeDisplay,
  inboxEntries = [],
  onCommitScan,
  onUpdateInboxEntry,
  onDiscardScan,
  onUploadReceiptText,
  onUploadReceiptPdf,
  mealPlan,
  stapleRules = [],
  onUpdateStapleRules,
  onUpsertStapleRule,
  onReplanWeek,
  onApplyPlannedShoppingUpdates,
  onReplanDay,
  onApplyGuidedPlan,
  onSyncPlanToCalendar,
  onAddQuickMealToDay,
  onRemoveSlotFromDay,
  onToggleSlotForDay,
  onReplaceSlotRecipe,
  onRegenerateSlotRecipe,
  onUpdateDaySchedule,
  onUpdateDayServings,
  onCopyDayOrSlot,
  onMarkSlotCooked,
  onUpdateSlotIngredients,
  onSetSlotConsumptionStatus,
  onSwapMealSlots,
  onAutoResolveExpiryConflicts,
  onFreezeExpiringItem,
  onSaveCustomRecipe,
  onUpdateFavoriteDishes,
  onGeneratePlanFromFavorites,
  onReconcilePlannedShoppingList,
  onUpdateShoppingSchedule,
  onUpdateStorePlace,
  onPlanRecipe,
  onAddExclusion,
  onDeleteExclusion,
  onGenerateRescueLive,
  onAskFollowupLive,
  onVerifyRecipe,
  expenses = [],
  receipts = [],
  budgetLimits,
  onAddExpense,
  onDeleteReceipt,
  onSaveCalendarDay,
  onUpdateCookedComponent,
  preferences,
  onUpdatePreferences,
  excludedRules = [],
  fullState,
  jumpTarget = null,
  renderParitySection,
  onOpenCookingFocus,
  onOpenIntroSetup,
  currentUsername,
  currentDisplayName,
  onLogout,
}) => {
  const storeOptions = useMemo(() => {
    const base = selectedStores && selectedStores.length > 0 ? [...selectedStores] : [...DEFAULT_STORES];
    for (const cs of customStores) {
      if (cs.name && !base.some((s) => storeMatches(cs.name, s))) {
        base.push(cs.name);
      }
    }
    return base;
  }, [selectedStores, customStores]);

  const initialSession = useMemo(() => loadMobileSession(), []);
  const [tab, setTab] = useState<MobileTab>(() => initialTab ?? 'home');
  const [quickActionOpen, setQuickActionOpen] = useState(false);
  const lastPrimaryTabRef = useRef<'home' | 'inventory' | 'shopping' | 'cook' | 'budget'>('home');
  useEffect(() => {
    if (
      tab === 'home' ||
      tab === 'inventory' ||
      tab === 'shopping' ||
      tab === 'cook' ||
      tab === 'budget'
    ) {
      lastPrimaryTabRef.current = tab;
    }
  }, [tab]);
  useEffect(() => {
    onMobileTabChange?.(tab);
  }, [tab, onMobileTabChange]);
  const [shoppingSubTab, setShoppingSubTab] = useState<'list' | 'offers' | 'planner'>(() =>
    initialSession.shoppingSubTab === 'offers' ||
    initialSession.shoppingSubTab === 'planner' ||
    initialSession.shoppingSubTab === 'list'
      ? initialSession.shoppingSubTab
      : 'list'
  );
  const [cookSubTab, setCookSubTab] = useState<'guide' | 'recipes'>(() =>
    initialSession.cookSubTab === 'recipes' || initialSession.cookSubTab === 'guide'
      ? initialSession.cookSubTab
      : activePlanned
        ? 'guide'
        : 'recipes'
  );
  const [invViewMode, setInvViewMode] = useState<'quick' | 'full'>(() =>
    initialSession.invViewMode === 'full' ? 'full' : 'quick'
  );
  const [activeMoreSection, setActiveMoreSection] = useState<MobileParitySection | null>(null);
  const [shopGroupMode, setShopGroupMode] = useState<'none' | 'store' | 'buy_date' | 'aisle'>(() => {
    if (
      initialSession.shopGroupMode === 'none' ||
      initialSession.shopGroupMode === 'store' ||
      initialSession.shopGroupMode === 'buy_date' ||
      initialSession.shopGroupMode === 'aisle'
    ) {
      return initialSession.shopGroupMode;
    }
    return initialSession.shopGroupedByStore ? 'store' : 'none';
  });
  const [mobileShopStoreFilter, setMobileShopStoreFilter] = useState<string>('all');
  const [mobileShopTripFilter, setMobileShopTripFilter] = useState<string>('all');
  const [mobileOffersGroupByProduct, setMobileOffersGroupByProduct] = useState<boolean>(true);
  const [expandedOfferGroupKeys, setExpandedOfferGroupKeys] = useState<Record<string, boolean>>({});
  const [localUnitSystem, setLocalUnitSystem] = useState<UnitSystem>('metric');
  const activeUnitSystem: UnitSystem = preferences?.unitSystem ?? localUnitSystem;
  const handleSetUnitSystem = (next: UnitSystem) => {
    setLocalUnitSystem(next);
    onUpdatePreferences?.({ unitSystem: next });
  };
  const [offerStoreFilter, setOfferStoreFilter] = useState<string>(() =>
    initialSession.offerStoreFilter || 'Alle'
  );
  const [offerSearch, setOfferSearch] = useState('');
  const deferredOfferSearch = useDeferredValue(offerSearch);
  const [showMobileOfferFilters, setShowMobileOfferFilters] = useState(false);
  const [offerSortBy, setOfferSortBy] = useState<'price' | 'unit_price' | 'discount' | 'store'>('price');
  const [offerMatchOnly, setOfferMatchOnly] = useState(false);
  const [offerMaxPriceInput, setOfferMaxPriceInput] = useState('');
  const [offerMinDiscountInput, setOfferMinDiscountInput] = useState('');
  const [offerKeywordInput, setOfferKeywordInput] = useState('');
  const [mobileOffersFetching, setMobileOffersFetching] = useState(false);
  const [mobileOfferHint, setMobileOfferHint] = useState('');
  const [mobileEnrichOffersBusy, setMobileEnrichOffersBusy] = useState(false);
  const [mobileOffersLimit, setMobileOffersLimit] = useState(MOBILE_OFFERS_PAGE_SIZE);
  useEffect(() => {
    setMobileOffersLimit(MOBILE_OFFERS_PAGE_SIZE);
  }, [
    offerStoreFilter,
    deferredOfferSearch,
    offerSortBy,
    offerMatchOnly,
    offerMaxPriceInput,
    offerMinDiscountInput,
  ]);
  const [localOfferExclusions, setLocalOfferExclusions] = useState<OfferExclusionPreferences>(
    DEFAULT_OFFER_EXCLUSIONS
  );
  const activeOfferExclusions = offerExclusions ?? localOfferExclusions;
  const setMobileOfferExclusions = (next: OfferExclusionPreferences) => {
    if (onUpdateOfferExclusions) {
      onUpdateOfferExclusions(next);
    } else {
      setLocalOfferExclusions(next);
    }
  };

  const [storeHint, setStoreHint] = useState('');
  const [scanMode, setScanMode] = useState<ScanUploadType>('receipt');
  const [contrastBoost, setContrastBoost] = useState(true);
  const [autoRotate, setAutoRotate] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('sparkueche_scan_auto_rotate');
      return saved === null ? true : saved !== '0';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('sparkueche_scan_auto_rotate', autoRotate ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [autoRotate]);
  const [rotation, setRotation] = useState<QuarterTurn>(0);
  const [cameraState, setCameraState] = useState<'idle' | 'starting' | 'active' | 'unavailable'>('idle');
  const [cameraHint, setCameraHint] = useState('');
  const [flashActive, setFlashActive] = useState(false);
  const [liveDetection, setLiveDetection] = useState<DocumentDetectionResult | null>(null);
  const [stableReceiptGuide, setStableReceiptGuide] = useState<'ok' | 'long'>('ok');
  const guideStreakRef = useRef<{ candidate: 'ok' | 'long'; count: number }>({
    candidate: 'ok',
    count: 0,
  });
  const [videoDims, setVideoDims] = useState<{ w: number; h: number } | null>(null);

  const [queue, setQueue] = useState<QueuedShot[]>([]);
  const [multiSectionMode, setMultiSectionMode] = useState(false);
  const [selectedShotId, setSelectedShotId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'info' | 'err'; text: string } | null>(null);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [barcodeOpen, setBarcodeOpen] = useState(false);
  const [applianceOpen, setApplianceOpen] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  // Offline & connection monitoring for most recent cached state
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [offlineQueueCount, setOfflineQueueCount] = useState(() => getOfflineQueueCount());
  const [reconnecting, setReconnecting] = useState(false);

  // Pull-to-refresh state (DOM-ref driven during drag to avoid 60Hz full-view re-renders)
  const pullStartRef = useRef<{ x: number; y: number } | null>(null);
  const pullDistanceRef = useRef(0);
  const pullIndicatorRef = useRef<HTMLDivElement | null>(null);
  const pullTextRef = useRef<HTMLSpanElement | null>(null);
  const [pullRefreshing, setPullRefreshing] = useState(false);

  // Mobile Vorrat, Einkauf, Kochen, Bon-Prüfung & Standalone Mehr-Subpages
  const [invSearch, setInvSearch] = useState('');
  const deferredInvSearch = useDeferredValue(invSearch);
  const [invFilter, setInvFilter] = useState<'all' | 'urgent' | 'open'>('all');
  const [invLocFilter, setInvLocFilter] = useState<string>('Alle');
  const [invCatFilter, setInvCatFilter] = useState<string>('Alle');
  const [invScopeFilter, setInvScopeFilter] = useState<'all' | ScopeMode>('all');
  const [invSort, setInvSort] = useState<'urgency' | 'name' | 'quantity'>('urgency');
  const [mobileInvLimit, setMobileInvLimit] = useState(MOBILE_INV_PAGE_SIZE);
  useEffect(() => {
    setMobileInvLimit(MOBILE_INV_PAGE_SIZE);
  }, [deferredInvSearch, invFilter, invLocFilter, invCatFilter, invScopeFilter, invSort]);
  const [invFeedback, setInvFeedback] = useState('');
  useEffect(() => {
    if (!invFeedback) return;
    const id = window.setTimeout(() => setInvFeedback(''), 3500);
    return () => window.clearTimeout(id);
  }, [invFeedback]);
  const [showMobileInvOptions, setShowMobileInvOptions] = useState(false);
  const [showMobileInvFilters, setShowMobileInvFilters] = useState(false);
  const [expandedInvRowId, setExpandedInvRowId] = useState<string | null>(null);
  const [expandedOfferRowId, setExpandedOfferRowId] = useState<string | null>(null);
  const [expandedRecipeExtrasId, setExpandedRecipeExtrasId] = useState<string | null>(null);
  const [showMobileShopAddExtras, setShowMobileShopAddExtras] = useState(false);
  const [showMobileOfferTools, setShowMobileOfferTools] = useState(false);
  const [invEnrichBusy, setInvEnrichBusy] = useState(false);
  const [showMobileAddInv, setShowMobileAddInv] = useState(false);
  const [addInvName, setAddInvName] = useState('');
  const [addInvQty, setAddInvQty] = useState('1');
  const [addInvAmount, setAddInvAmount] = useState('');
  const [addInvCat, setAddInvCat] = useState<InventoryCategory>('Trocken & Konserven');
  const [addInvDays, setAddInvDays] = useState('240');
  const [addInvDaysTouched, setAddInvDaysTouched] = useState(false);
  const [addInvStore, setAddInvStore] = useState(storeOptions[0] ?? 'Rewe');
  const [addInvLoc, setAddInvLoc] = useState<StorageLocation>('Vorratsschrank');
  const [addInvPkg, setAddInvPkg] = useState<PackagingKind>('auto');
  const [addInvPrice, setAddInvPrice] = useState('');
  const [addInvNotes, setAddInvNotes] = useState('');
  const [addInvFormError, setAddInvFormError] = useState('');
  const [addInvStartOpen, setAddInvStartOpen] = useState(false);
  const [addInvScope, setAddInvScope] = useState<ScopeMode>(
    preferences?.privacy?.defaultScope ?? 'household'
  );
  const mobileShelfSuggestion = useMemo(
    () => suggestShelfLifeProfile(addInvName, addInvCat, addInvPkg, addInvLoc),
    [addInvName, addInvCat, addInvPkg, addInvLoc]
  );
  useEffect(() => {
    if (!addInvDaysTouched) {
      setAddInvDays(String(mobileShelfSuggestion.shelfLifeDays));
    }
  }, [mobileShelfSuggestion.shelfLifeDays, addInvDaysTouched]);
  const [invBulkMode, setInvBulkMode] = useState(false);
  const [invSelectedIds, setInvSelectedIds] = useState<Record<string, boolean>>({});
  const [confirmMobileBulkDelete, setConfirmMobileBulkDelete] = useState(false);
  const [invBulkLoc, setInvBulkLoc] = useState<StorageLocation>('Vorratsschrank');
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [editingInvId, setEditingInvId] = useState<string | null>(null);
  const [quickOpenInvId, setQuickOpenInvId] = useState<string | null>(null);
  const [photoModalItemId, setPhotoModalItemId] = useState<string | null>(null);
  const [photoSearchQ, setPhotoSearchQ] = useState('');
  const [photoCandidates, setPhotoCandidates] = useState<PhotoCandidate[]>([]);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoUploadBusy, setPhotoUploadBusy] = useState(false);

  const [showMobileManualOffer, setShowMobileManualOffer] = useState(false);
  const [manualOfferName, setManualOfferName] = useState('');
  const [manualOfferStore, setManualOfferStore] = useState(storeOptions[0] ?? 'Rewe');
  const [manualOfferPrice, setManualOfferPrice] = useState('');
  const [manualOfferOrigPrice, setManualOfferOrigPrice] = useState('');
  const [manualOfferUnit, setManualOfferUnit] = useState('');
  const [manualOfferCategory, setManualOfferCategory] = useState<'auto' | OfferCategory>('auto');
  const [showMobileCustomStore, setShowMobileCustomStore] = useState(false);
  const [customStoreName, setCustomStoreName] = useState('');
  const [customStoreUrl, setCustomStoreUrl] = useState('');
  const [customStoreQuery, setCustomStoreQuery] = useState('');
  const [customStoreProbe, setCustomStoreProbe] = useState<OfferProbeResult | null>(null);
  const [customStoreBusy, setCustomStoreBusy] = useState(false);
  const [customStoreErr, setCustomStoreErr] = useState('');
  const [showMobileOfferReport, setShowMobileOfferReport] = useState(false);
  const [reloadingOfferId, setReloadingOfferId] = useState<string | null>(null);
  const [showPlannerBasketCompare, setShowPlannerBasketCompare] = useState(false);
  const [showPlannerMoreActions, setShowPlannerMoreActions] = useState(false);
  const [showMobileWizard, setShowMobileWizard] = useState(false);
  const [mobileDismissedUrgentIds, setMobileDismissedUrgentIds] = useState<Record<string, boolean>>({});
  const [mobileDeselectedUrgentIds, setMobileDeselectedUrgentIds] = useState<Record<string, boolean>>({});
  const [mobileStagedPlanActions, setMobileStagedPlanActions] = useState<
    Record<string, PlannedShoppingRowAction>
  >({});
  const [mobileStagedFavorites, setMobileStagedFavorites] = useState<Record<string, string>>({});
  const [mobileStagedWatchItems, setMobileStagedWatchItems] = useState<Record<string, PlannedShoppingItem>>({});
  const [mobileStagedOfferOverrides, setMobileStagedOfferOverrides] = useState<
    Record<string, MealPlanOfferOverride>
  >({});
  const [mobileOpenOtherKey, setMobileOpenOtherKey] = useState<string | null>(null);
  const [mobileOfferPickerKey, setMobileOfferPickerKey] = useState<string | null>(null);
  const [mobileTripFilter, setMobileTripFilter] = useState<'all' | string>('all');
  const [mobileExpandedUsageKeys, setMobileExpandedUsageKeys] = useState<Record<string, boolean>>({});
  const [mobileExpandedSlotIngKeys, setMobileExpandedSlotIngKeys] = useState<Record<string, boolean>>({});
  const [showMobileStapleAdd, setShowMobileStapleAdd] = useState(false);
  const [mobileStapleDraft, setMobileStapleDraft] = useState('');
  const [mobileQuickDayDate, setMobileQuickDayDate] = useState<string | null>(null);
  const [mobileQuickSlotByDay, setMobileQuickSlotByDay] = useState<Record<string, string>>({});
  const [mobileQuickCustom, setMobileQuickCustom] = useState('');
  const [mobileQuickIngs, setMobileQuickIngs] = useState<CustomDishIngredient[]>([]);
  const [mobileQuickIngName, setMobileQuickIngName] = useState('');
  const [mobileQuickIngAmt, setMobileQuickIngAmt] = useState('');
  const [mobileWeekFilter, setMobileWeekFilter] = useState<'all' | 'w1' | 'w2' | 'w3' | 'w4'>('all');
  const [mobilePlannerSection, setMobilePlannerSection] = useState<'days' | 'shopping'>('days');
  const [mobilePlannerViewMode, setMobilePlannerViewMode] = useState<'focus' | 'all'>('focus');
  const [mobileSelectedDayIso, setMobileSelectedDayIso] = useState<string>('');
  const [mobileMarketsOpen, setMobileMarketsOpen] = useState(false);
  const [productPhotoModalOpen, setProductPhotoModalOpen] = useState(false);
  const [showFavoritesPanel, setShowFavoritesPanel] = useState(false);
  const [favTitleDraft, setFavTitleDraft] = useState('');
  const [favQuickDraft, setFavQuickDraft] = useState(false);
  const [favIngsDraft, setFavIngsDraft] = useState('');
  const [editingSlotIngTarget, setEditingSlotIngTarget] = useState<{ dayIndex: number; slotId: string } | null>(null);
  const [slotIngDraftName, setSlotIngDraftName] = useState('');
  const [slotIngDraftAmt, setSlotIngDraftAmt] = useState('');
  const [ateOtherTarget, setAteOtherTarget] = useState<{ dayIndex: number; slotId: string } | null>(null);
  const [ateOtherDraft, setAteOtherDraft] = useState('');
  const [swapSource, setSwapSource] = useState<{
    dayIndex: number;
    slotId: string;
    title: string;
    dayLabel: string;
  } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const longPressFiredRef = useRef(false);
  const [mobileSlotPicker, setMobileSlotPicker] = useState<{ dayIndex: number; slotId: string } | null>(null);
  const [mobileExpandedSteps, setMobileExpandedSteps] = useState<Record<string, boolean>>({});
  const [mobileSlotQuery, setMobileSlotQuery] = useState('');
  const [mobileSlotFilterMode, setMobileSlotFilterMode] = useState<'all' | 'quick_frozen'>('all');
  const [mobileRegeneratedHistory, setMobileRegeneratedHistory] = useState<Record<string, string[]>>({});
  const triggerMobileRegenerateSlot = (
    dayIdx: number,
    slotItem: PlannedMealSlot,
    filterMode: 'all' | 'quick_frozen' = 'all'
  ) => {
    if (!onRegenerateSlotRecipe) return;
    const key = `${dayIdx}:${slotItem.id}`;
    const prevAvoid = mobileRegeneratedHistory[key] ?? [];
    const nextAvoid = Array.from(new Set([...prevAvoid, slotItem.title])).slice(-12);
    setMobileRegeneratedHistory((cur) => ({ ...cur, [key]: nextAvoid }));
    onRegenerateSlotRecipe(dayIdx, slotItem.id, { avoidTitles: nextAvoid, filterMode });
  };
  const [mobileCopyTarget, setMobileCopyTarget] = useState<{ dayIndex: number; slotId?: string; label: string } | null>(null);
  const [mobileCopyBatch, setMobileCopyBatch] = useState(true);
  const [liveRescueRecipes, setLiveRescueRecipes] = useState<RecipeCard[] | null>(null);
  const [liveRescueBusy, setLiveRescueBusy] = useState(false);
  const [recipeServingsById, setRecipeServingsById] = useState<Record<string, number>>({});
  const [cookQInput, setCookQInput] = useState('');
  const [cookQAnswer, setCookQAnswer] = useState('');
  const [cookQBusy, setCookQBusy] = useState(false);
  const [recipeQById, setRecipeQById] = useState<Record<string, string>>({});
  const [recipeAnswerById, setRecipeAnswerById] = useState<Record<string, string>>({});
  const [recipeVerifyById, setRecipeVerifyById] = useState<
    Record<string, { busy: boolean; hits: RecipeVerifyHit[]; error?: string }>
  >({});

  const [reviewEntry, setReviewEntry] = useState<StagedScanEntry | null>(null);
  const [reviewFocusItemIdx, setReviewFocusItemIdx] = useState<number | null>(null);
  const [ocrProgressText, setOcrProgressText] = useState('');
  const [showMobileEbonInput, setShowMobileEbonInput] = useState(false);
  const [mobileEbonText, setMobileEbonText] = useState('');
  const [mobileEbonBusy, setMobileEbonBusy] = useState(false);
  const [showQuickPantryInput, setShowQuickPantryInput] = useState(false);
  const [quickPantryText, setQuickPantryText] = useState('');
  const [quickPantryBusy, setQuickPantryBusy] = useState(false);
  const [optInVisionPayload, setOptInVisionPayload] = useState<{
    scanType: ScanUploadType;
    files: File[];
    store: string;
    rotation: QuarterTurn;
  } | null>(null);

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutStore, setCheckoutStore] = useState(storeOptions[0] ?? 'Rewe');
  const [checkoutAmount, setCheckoutAmount] = useState('');
  const [checkoutCat, setCheckoutCat] = useState<BudgetCategory>('Kochen & Grundnahrungsmittel');

  const [recipeWish, setRecipeWish] = useState('');
  const [mobileMorePage, setMobileMorePage] = useState<'hub' | 'inbox' | 'budget' | 'calendar' | 'settings'>('hub');
  const [expSource, setExpSource] = useState(storeOptions[0] ?? 'Einkauf');
  const [expAmount, setExpAmount] = useState('');
  const [expCat, setExpCat] = useState<BudgetCategory>('Kochen & Grundnahrungsmittel');
  const [expNote, setExpNote] = useState('');

  const [cookFeedback, setCookFeedback] = useState('');
  useEffect(() => {
    if (!cookFeedback) return;
    const t = window.setTimeout(() => setCookFeedback(''), 4000);
    return () => window.clearTimeout(t);
  }, [cookFeedback]);
  const [cookServingsById, setCookServingsById] = useState<Record<string, number>>(
    () => initialSession.cookServingsById ?? {}
  );
  const [checkedCookIngredients, setCheckedCookIngredients] = useState<Record<string, boolean>>(
    () => initialSession.checkedCookIngredients ?? {}
  );
  const [timerDurationSec, setTimerDurationSec] = useState<number>(() =>
    typeof initialSession.timerDurationSec === 'number' && initialSession.timerDurationSec >= 0
      ? initialSession.timerDurationSec
      : 600
  );
  const [timerEndAtMs, setTimerEndAtMs] = useState<number | null>(() => {
    const end = initialSession.timerEndAtMs;
    return typeof end === 'number' && end > Date.now() ? end : null;
  });
  const [timerActiveLabel, setTimerActiveLabel] = useState<string | undefined>(undefined);

  const [leftoverPortions, setLeftoverPortions] = useState(0);
  const [leftoverStorage, setLeftoverStorage] = useState<'fridge' | 'freezer'>('fridge');
  const [quickShopName, setQuickShopName] = useState('');
  const [quickShopStore, setQuickShopStore] = useState(storeOptions[0] ?? 'Beliebig');
  const [quickShopPriority, setQuickShopPriority] = useState<ShoppingPriority>('normal');
  const [quickShopScope, setQuickShopScope] = useState<ScopeMode>(
    preferences?.privacy?.defaultScope ?? 'household'
  );
  const [shopScopeFilter, setShopScopeFilter] = useState<'all' | ScopeMode>('all');
  const [mobilePlzDraft, setMobilePlzDraft] = useState(() => preferences?.postalCode ?? '');
  const [mobileCityDraft, setMobileCityDraft] = useState(() => preferences?.city ?? '');
  const [mobileDislikesDraft, setMobileDislikesDraft] = useState(() => preferences?.dislikes ?? '');
  const [mobileSettingsHint, setMobileSettingsHint] = useState('');
  const [mobileAllEnrichBusy, setMobileAllEnrichBusy] = useState(false);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermission()
  );

  const effectiveDisplay = display ?? preferences?.display ?? DEFAULT_DISPLAY_PREFERENCES;
  const activePhotoMode: PhotoMode = preferences?.photoMode ?? 'all';
  const externalPhotosBlocked = Boolean(
    preferences?.privacy?.localOnlyStrict || preferences?.privacy?.excludeExternalImageEnrichment
  );

  useEffect(() => {
    if (!jumpTarget) return;
    setTab(jumpTarget.tab);
    setActiveMoreSection(jumpTarget.section);
    if (jumpTarget.tab === 'more' && jumpTarget.section) {
      setMobileMorePage('hub');
    }
  }, [jumpTarget]);

  useEffect(() => {
    setMobilePlzDraft(preferences?.postalCode ?? '');
    setMobileCityDraft(preferences?.city ?? '');
    setMobileDislikesDraft(preferences?.dislikes ?? '');
  }, [preferences?.postalCode, preferences?.city, preferences?.dislikes]);

  useEffect(() => {
    const unsub = subscribeOfflineQueue((snap) => {
      setOfflineQueueCount(snap.count);
    });
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      unsub();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const handleSyncTimerState = useCallback((durationSec: number, endAtMs: number | null, label?: string) => {
    setTimerDurationSec(durationSec);
    setTimerEndAtMs(endAtMs);
    setTimerActiveLabel(label);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
        const snapshot: MobileSessionSnapshot = {
          tab,
          shoppingSubTab,
          cookSubTab,
          invViewMode,
          activeMoreSection,
          shopGroupedByStore: shopGroupMode === 'store',
          shopGroupMode,
          offerStoreFilter,
          cookServingsById,
          checkedCookIngredients,
          timerDurationSec,
          timerEndAtMs,
          savedAt: new Date().toISOString(),
        };
        const rawSnapshot = JSON.stringify(snapshot);
        try {
          window.localStorage.setItem(MOBILE_SESSION_STORAGE_KEY, rawSnapshot);
        } catch {
          // Prune secondary caches if quota is exhausted, never crash render
          for (const k of ['sparkueche_photo_cache_v1', 'sparkueche_local_catalog_v1']) {
            try {
              window.localStorage.removeItem(k);
              window.localStorage.setItem(MOBILE_SESSION_STORAGE_KEY, rawSnapshot);
              break;
            } catch {
              // Continue
            }
          }
        }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    tab,
    shoppingSubTab,
    cookSubTab,
    invViewMode,
    activeMoreSection,
    shopGroupMode,
    offerStoreFilter,
    cookServingsById,
    checkedCookIngredients,
    timerDurationSec,
    timerEndAtMs,
  ]);

  useEffect(() => {
    if (tab !== 'cook' && wakeLockRef.current) {
      void wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
      setWakeLockActive(false);
    }
  }, [tab]);

  useEffect(() => {
    return () => {
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, []);

  async function toggleMobileWakeLock() {
    if (wakeLockActive && wakeLockRef.current) {
      await wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
      setWakeLockActive(false);
      return;
    }
    try {
      const nav = navigator as Navigator & {
        wakeLock?: {
          request: (
            type: 'screen'
          ) => Promise<{ release: () => Promise<void>; addEventListener?: (ev: string, cb: () => void) => void }>;
        };
      };
      if (!nav.wakeLock?.request) {
        setFeedback({ tone: 'info', text: 'Display-Wachhalten wird von diesem Browser nicht unterstützt.' });
        return;
      }
      const sentinel = await nav.wakeLock.request('screen');
      sentinel.addEventListener?.('release', () => {
        wakeLockRef.current = null;
        setWakeLockActive(false);
      });
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
    } catch {
      setFeedback({ tone: 'err', text: 'Display konnte nicht wachgehalten werden.' });
    }
  }

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraTokenRef = useRef(0);
  const nativeInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const queueRef = useRef<QueuedShot[]>([]);
  queueRef.current = queue;

  const isSecure = typeof window === 'undefined' ? true : window.isSecureContext;
  // Strictly detect a real phone/tablet; NEVER enable camera in PC desktop browser or ?view=mobile preview.
  const isRealPhoneDevice = useMemo(() => isRealMobilePhoneDevice(), []);
  const openShopping = useMemo(
    () =>
      shoppingList.filter((s) => {
        if (s.checked) return false;
        if (shopScopeFilter !== 'all' && (s.scope ?? 'household') !== shopScopeFilter) return false;
        return true;
      }),
    [shoppingList, shopScopeFilter]
  );
  const doneShopping = useMemo(
    () =>
      shoppingList.filter((s) => {
        if (!s.checked) return false;
        if (shopScopeFilter !== 'all' && (s.scope ?? 'household') !== shopScopeFilter) return false;
        return true;
      }),
    [shoppingList, shopScopeFilter]
  );
  const selectedShot = useMemo(
    () => (selectedShotId ? queue.find((q) => q.id === selectedShotId) ?? null : null),
    [queue, selectedShotId]
  );

  const sortedInventory = useMemo(() => {
    if (tab !== 'inventory') return [];
    const q = deferredInvSearch.trim().toLowerCase();
    const filtered = inventory.filter((it) => {
      if (q && !`${it.name} ${it.category} ${it.store ?? ''} ${it.storageLocation ?? ''}`.toLowerCase().includes(q)) {
        return false;
      }
      if (invLocFilter !== 'Alle' && (it.storageLocation || 'Vorratsschrank') !== invLocFilter) {
        return false;
      }
      if (invCatFilter !== 'Alle' && it.category !== invCatFilter) {
        return false;
      }
      if (invScopeFilter !== 'all' && (it.scope ?? 'household') !== invScopeFilter) {
        return false;
      }
      if (invFilter === 'urgent') {
        const eff = getEffectiveUrgencyStatus(it);
        return eff === 'Kritisch (1-2 Tage)' || eff === 'Bald (diese Woche)';
      }
      if (invFilter === 'open') {
        return computeStockMetrics(it).hasOpened;
      }
      return true;
    });
    const rank = (s: InventoryItem['status']) =>
      s === 'Kritisch (1-2 Tage)' ? 0 : s === 'Bald (diese Woche)' ? 1 : 2;
    const rankById = new Map<string, number>();
    if (invSort === 'urgency') {
      for (const it of filtered) {
        rankById.set(it.id, rank(getEffectiveUrgencyStatus(it)));
      }
    }
    return [...filtered].sort((a, b) => {
      if (invSort === 'name') {
        return a.name.localeCompare(b.name, 'de');
      }
      if (invSort === 'quantity') {
        return b.quantity - a.quantity || a.name.localeCompare(b.name, 'de');
      }
      return (
        (rankById.get(a.id) ?? 2) - (rankById.get(b.id) ?? 2) ||
        (a.expiresAt || '9999').localeCompare(b.expiresAt || '9999')
      );
    });
  }, [tab, inventory, deferredInvSearch, invFilter, invLocFilter, invCatFilter, invScopeFilter, invSort]);

  const urgentCount = useMemo(
    () => inventory.filter((it) => isItemCriticalFood(it)).length,
    [inventory]
  );

  const rescueRanking = useMemo(() => {
    if (tab !== 'cook') return [];
    const singleSessionCatalog = RECIPE_CATALOG.filter((r) => !r.requiresMultiDayPrep);
    return rankRescueRecipes(
      singleSessionCatalog,
      inventory,
      preferences?.diet ?? 'Alles (ausgewogen & günstig)',
      excludedRules,
      recipeWish,
      todayIso,
      {
        preferredFoods: preferences?.preferredFoods,
        cuisines: preferences?.cuisines,
        cookingStyles: preferences?.cookingStyles,
        preferredSpice: preferences?.spiceLevel,
        prioritizeOpened: true,
      }
    );
  }, [tab, inventory, preferences, excludedRules, recipeWish, todayIso]);

  const activeMonth = todayIso.slice(0, 7);
  const cookingLimitEur = budgetLimits?.['Kochen & Grundnahrungsmittel'] ?? 220;
  const cookingSpentEur = useMemo(
    () =>
      expenses
        .filter((e) => e.spentAt.startsWith(activeMonth) && e.budgetCategory === 'Kochen & Grundnahrungsmittel')
        .reduce((sum, e) => sum + e.amountEur, 0),
    [expenses, activeMonth]
  );
  const cookingPacing = useMemo(
    () => calculateBudgetPacing(cookingLimitEur, cookingSpentEur, activeMonth, todayIso),
    [cookingLimitEur, cookingSpentEur, activeMonth, todayIso]
  );

  const expiryAlertSummary = useMemo(
    () => buildExpiryAlertSummary(inventory, calendarDays, cookedComponents, todayIso, expiryNotifications),
    [inventory, calendarDays, cookedComponents, todayIso, expiryNotifications]
  );

  const shoppingCostSummary = useMemo(() => {
    if (tab !== 'shopping') {
      return {
        totalKnownEur: 0,
        pricedCount: 0,
        unpricedCount: 0,
        byStore: [],
        cheaperMatches: [],
        potentialSavingsEur: 0,
      };
    }
    return calculateShoppingCostSummary(shoppingList, offers, storeOptions);
  }, [tab, shoppingList, offers, storeOptions]);

  const mobileStapleAdvisories = useMemo(() => {
    if (tab !== 'shopping' || shoppingSubTab !== 'planner' || !mealPlan || !preferences) {
      return [];
    }
    return evaluatePlanStapleAdvisories({
      stapleRules,
      inventory,
      offers,
      preferences,
      todayIso,
      strictCheapOffersOnly: mealPlan.strictCheapOffersOnly ?? true,
    });
  }, [tab, shoppingSubTab, stapleRules, inventory, offers, preferences, todayIso, mealPlan]);

  const {
    schedulable: mobileUrgentSchedulable,
    unmatchable: mobileUrgentUnmatchable,
    attemptedUnscheduled: mobileUrgentAttempted,
  } = useMemo(() => {
    if (tab !== 'shopping' || shoppingSubTab !== 'planner' || !mealPlan) {
      return {
        schedulable: [] as InventoryItem[],
        unmatchable: [] as InventoryItem[],
        attemptedUnscheduled: [] as InventoryItem[],
      };
    }
    const items = findUnscheduledUrgentPantryItems(
      inventory,
      mealPlan.days,
      mobileDismissedUrgentIds,
      12,
      todayIso
    );
    const partitioned = partitionUnscheduledUrgentPantryItems(items, {
      preferences,
      excludedRules,
      equipment,
      todayIso,
    });
    const liveInventorySig = computeInventorySignature(inventory);
    const isPlanPantryStale = Boolean(
      mealPlan.pantrySnapshotSignature && mealPlan.pantrySnapshotSignature !== liveInventorySig
    );
    const attemptedSet = new Set(
      !isPlanPantryStale ? (mealPlan.unschedulablePantryIds ?? []) : []
    );
    const actionable: InventoryItem[] = [];
    const attempted: InventoryItem[] = [];
    for (const item of partitioned.schedulable) {
      if (attemptedSet.has(item.id)) attempted.push(item);
      else actionable.push(item);
    }
    return {
      schedulable: actionable,
      unmatchable: partitioned.unmatchable,
      attemptedUnscheduled: attempted,
    };
  }, [tab, shoppingSubTab, inventory, mealPlan, mobileDismissedUrgentIds, preferences, excludedRules, equipment, todayIso]);

  const [mobileShowExpiryDetails, setMobileShowExpiryDetails] = useState(false);
  const [mobileShowUrgentSelect, setMobileShowUrgentSelect] = useState(false);
  const [mobileDismissedExpiryKeys, setMobileDismissedExpiryKeys] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem('sparkueche_dismissed_expiry_conflicts_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      return [];
    }
  });
  const [mobileDetailModalTarget, setMobileDetailModalTarget] = useState<{
    slot: import('../lib/types').PlannedMealSlot;
    recipe: RecipeCard | null;
    servings: number;
  } | null>(null);
  const dismissMobileExpiryKeys = (keys: string[]) => {
    if (keys.length === 0) return;
    setMobileDismissedExpiryKeys((prev) => {
      const next = Array.from(new Set([...prev, ...keys])).slice(-120);
      try {
        window.localStorage.setItem('sparkueche_dismissed_expiry_conflicts_v1', JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };
  const [mobilePlanReportExpanded, setMobilePlanReportExpanded] = useState(false);
  const mobilePlanImpactReport = useMemo(() => {
    if (!mealPlan) return null;
    return buildPlanImpactReport(mealPlan, inventory, todayIso);
  }, [mealPlan, inventory, todayIso]);
  const mobileClosedShopDates = useMemo(() => {
    if (!mealPlan) return new Set<string>();
    return computeClosedShopDatesForPlan(
      mealPlan.days,
      todayIso,
      preferences,
      calendarDays,
      mealPlan.shoppingSchedule
    );
  }, [mealPlan, todayIso, preferences, calendarDays]);
  const mobileConflictOpts = useMemo(
    () => ({ closedShopDates: mobileClosedShopDates, federalState: preferences?.federalState }),
    [mobileClosedShopDates, preferences?.federalState]
  );
  const mobileAllExpiryConflicts = useMemo(() => {
    if (tab !== 'shopping' || shoppingSubTab !== 'planner' || !mealPlan) return [];
    return dedupeExpiryScheduleConflicts(
      findExpiryScheduleConflicts(inventory, mealPlan.days, todayIso, mobileConflictOpts)
    );
  }, [tab, shoppingSubTab, inventory, mealPlan, todayIso, mobileConflictOpts]);
  const mobileDismissedKeySet = useMemo(
    () => new Set(mobileDismissedExpiryKeys),
    [mobileDismissedExpiryKeys]
  );
  const mobileExpiryConflicts = useMemo(
    () => mobileAllExpiryConflicts.filter((c) => !mobileDismissedKeySet.has(`${c.itemId}::${c.expiresAt}`)),
    [mobileAllExpiryConflicts, mobileDismissedKeySet]
  );
  const mobileCanAutoResolveExpiry = useMemo(() => {
    if (!mealPlan || mobileExpiryConflicts.length === 0) return false;
    const beforeSet = new Set(
      findExpiryScheduleConflicts(inventory, mealPlan.days, todayIso, mobileConflictOpts).map(
        (c) => c.itemId
      )
    );
    const resolvedDays = autoResolveExpiryConflictsOnPlan(
      mealPlan.days,
      inventory,
      todayIso,
      mobileConflictOpts
    );
    const afterSet = new Set(
      findExpiryScheduleConflicts(inventory, resolvedDays, todayIso, mobileConflictOpts).map(
        (c) => c.itemId
      )
    );
    return afterSet.size < beforeSet.size;
  }, [mealPlan, mobileExpiryConflicts.length, inventory, todayIso, mobileConflictOpts]);

  const mobileDeduplicatedInfoOnlyNames = useMemo(() => {
    const seen = new Set<string>();
    const names: string[] = [];
    for (const item of [...mobileUrgentAttempted, ...mobileUrgentUnmatchable]) {
      const cleaned = item.name.trim();
      const key = cleaned.toLowerCase();
      if (!cleaned || seen.has(key)) continue;
      seen.add(key);
      names.push(cleaned);
    }
    return names;
  }, [mobileUrgentAttempted, mobileUrgentUnmatchable]);

  const effectiveMobileSelectedDayIso = useMemo(() => {
    const days = mealPlan?.days ?? [];
    if (days.length === 0) return todayIso;
    if (mobileSelectedDayIso && days.some((d) => d.dateIso === mobileSelectedDayIso)) {
      return mobileSelectedDayIso;
    }
    return days.find((d) => d.dateIso === todayIso)?.dateIso ?? days[0].dateIso;
  }, [mealPlan, mobileSelectedDayIso, todayIso]);

  const mobileShopStoreCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of openShopping) {
      const s = (item.offerStore || item.store || 'Beliebig').trim() || 'Beliebig';
      counts.set(s, (counts.get(s) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'));
  }, [openShopping]);

  const mobileShopTripCounts = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    for (const item of openShopping) {
      const meta = resolveMobileShoppingBuyMeta(item);
      if (!meta.dateIso) continue;
      const cur = counts.get(meta.dateIso) ?? { label: meta.label || meta.dateIso, count: 0 };
      cur.count += 1;
      counts.set(meta.dateIso, cur);
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0], 'de'));
  }, [openShopping]);

  const visibleOpenShopping = useMemo(() => {
    return openShopping.filter((item) => {
      if (mobileShopStoreFilter !== 'all') {
        const s = (item.offerStore || item.store || 'Beliebig').trim() || 'Beliebig';
        if (s !== mobileShopStoreFilter) return false;
      }
      if (mobileShopTripFilter !== 'all') {
        const meta = resolveMobileShoppingBuyMeta(item);
        if (meta.dateIso !== mobileShopTripFilter) return false;
      }
      return true;
    });
  }, [openShopping, mobileShopStoreFilter, mobileShopTripFilter]);

  const groupedOpenShopping = useMemo(() => {
    const groups = new Map<
      string,
      { key: string; store: string; items: ShoppingItem[]; subtotal: number; sortKey: string }
    >();
    const activeOrderStore =
      mobileShopStoreFilter !== 'all' ? mobileShopStoreFilter : storeOptions[0] ?? 'default';
    for (const item of visibleOpenShopping) {
      if (shopGroupMode === 'buy_date') {
        const buyMeta = resolveMobileShoppingBuyMeta(item);
        const label = buyMeta.label ? `Einkauf: ${buyMeta.label}` : 'Ohne Einkaufstag';
        const key = buyMeta.dateIso ? `d:${buyMeta.dateIso}` : `l:${label}`;
        const sortKey = buyMeta.dateIso || (buyMeta.label ? `8-${buyMeta.label}` : '9-ohne');
        const bucket = groups.get(key) ?? { key, store: label, items: [], subtotal: 0, sortKey };
        bucket.items.push(item);
        if (typeof item.offerPrice === 'number' && item.offerPrice > 0) {
          bucket.subtotal = Math.round((bucket.subtotal + item.offerPrice) * 100) / 100;
        }
        groups.set(key, bucket);
      } else if (shopGroupMode === 'aisle') {
        const aisleKey = classifyShoppingAisle(item.item, item.category);
        const label = AISLE_LABELS[aisleKey] ?? aisleKey;
        const sortKey = String(
          getAisleSortIndex(aisleKey, activeOrderStore, preferences?.storeAisleOrders)
        ).padStart(3, '0');
        const bucket = groups.get(aisleKey) ?? { key: aisleKey, store: label, items: [], subtotal: 0, sortKey };
        bucket.items.push(item);
        if (typeof item.offerPrice === 'number' && item.offerPrice > 0) {
          bucket.subtotal = Math.round((bucket.subtotal + item.offerPrice) * 100) / 100;
        }
        groups.set(aisleKey, bucket);
      } else {
        const storeName = (item.offerStore || item.store || 'Beliebig').trim() || 'Beliebig';
        const bucket = groups.get(storeName) ?? {
          key: storeName,
          store: storeName,
          items: [],
          subtotal: 0,
          sortKey: storeName,
        };
        bucket.items.push(item);
        if (typeof item.offerPrice === 'number' && item.offerPrice > 0) {
          bucket.subtotal = Math.round((bucket.subtotal + item.offerPrice) * 100) / 100;
        }
        groups.set(storeName, bucket);
      }
    }
    return Array.from(groups.values()).sort((a, b) =>
      shopGroupMode === 'buy_date' || shopGroupMode === 'aisle'
        ? a.sortKey.localeCompare(b.sortKey, 'de')
        : b.items.length - a.items.length || a.store.localeCompare(b.store, 'de')
    );
  }, [visibleOpenShopping, shopGroupMode, mobileShopStoreFilter, storeOptions, preferences?.storeAisleOrders]);

  const matchedStoresByRawStore = useMemo(() => {
    const cache = new Map<string, string[]>();
    if (tab !== 'shopping' || shoppingSubTab !== 'offers') return cache;
    for (const o of offers) {
      if (cache.has(o.store)) continue;
      const hits: string[] = [];
      for (const s of storeOptions) {
        if (storeMatches(o.store, s)) hits.push(s);
      }
      cache.set(o.store, hits);
    }
    return cache;
  }, [tab, shoppingSubTab, offers, storeOptions]);

  const totalOfferCountsByStore = useMemo(() => {
    const map = new Map<string, number>();
    if (tab !== 'shopping' || shoppingSubTab !== 'offers') return map;
    for (const o of offers) {
      const hits = matchedStoresByRawStore.get(o.store);
      if (!hits) continue;
      for (const s of hits) {
        map.set(s, (map.get(s) ?? 0) + 1);
      }
    }
    return map;
  }, [tab, shoppingSubTab, offers, matchedStoresByRawStore]);

  const excludedMobileOfferSet = useMemo(() => {
    const set = new Set<string>();
    if (tab !== 'shopping') return set;
    for (const o of offers) {
      if (evaluateOfferExclusion(o, activeOfferExclusions).excluded) set.add(o.id);
    }
    return set;
  }, [tab, offers, activeOfferExclusions]);

  const mobileOfferMetricsById = useMemo(() => {
    const map = new Map<string, { discountPct: number; unitPriceValue: number }>();
    if (tab !== 'shopping') return map;
    for (const o of offers) {
      map.set(o.id, {
        discountPct: computeDiscountPercent(o.price, o.originalPrice),
        unitPriceValue:
          computeNormalizedUnitPrice(o.price, o.unit, o.product, o.basePrice)?.value ?? Number.MAX_VALUE,
      });
    }
    return map;
  }, [tab, offers]);

  const visibleOfferCountsByStore = useMemo(() => {
    const map = new Map<string, number>();
    if (tab !== 'shopping' || shoppingSubTab !== 'offers') return map;
    for (const o of offers) {
      if (excludedMobileOfferSet.has(o.id)) continue;
      const hits = matchedStoresByRawStore.get(o.store);
      if (!hits) continue;
      for (const s of hits) {
        map.set(s, (map.get(s) ?? 0) + 1);
      }
    }
    return map;
  }, [tab, shoppingSubTab, offers, matchedStoresByRawStore, excludedMobileOfferSet]);

  const stapleRuleByInvId = useMemo(() => {
    const map = new Map<string, StapleRule>();
    if (tab !== 'inventory' || stapleRules.length === 0 || inventory.length === 0) return map;
    for (const item of inventory) {
      const hit = stapleRules.find((r) => matchesWithSynonyms(r.name, item.name));
      if (hit) map.set(item.id, hit);
    }
    return map;
  }, [tab, inventory, stapleRules]);

  const matchNeedTokens = useMemo(() => {
    if (tab !== 'shopping') return [];
    const tokens: string[] = [];
    for (const sh of shoppingList) {
      if (sh.checked) continue;
      for (const part of sh.item.toLowerCase().split(/\s+/)) {
        if (part.length >= 3) tokens.push(part);
      }
    }
    for (const it of inventory) {
      const eff = getEffectiveUrgencyStatus(it);
      if (eff === 'Kritisch (1-2 Tage)' || eff === 'Bald (diese Woche)') {
        for (const part of it.name.toLowerCase().split(/\s+/)) {
          if (part.length >= 3) tokens.push(part);
        }
      }
    }
    return Array.from(new Set(tokens));
  }, [tab, shoppingList, inventory]);

  const filteredMobileOffers = useMemo(() => {
    if (tab !== 'shopping') return [];
    const q = deferredOfferSearch.trim().toLowerCase();
    const maxPrice = Number.parseFloat(offerMaxPriceInput.replace(',', '.'));
    const minDiscount = Number.parseFloat(offerMinDiscountInput.replace(',', '.'));
    const includeSnacks = preferences?.includeSnacksInOffers ?? true;
    const includeNonFood = preferences?.includeNonFoodInOffers ?? true;
    return offers
      .filter((o) => {
        if (!includeNonFood && isNonFoodOfferCategory(o.offerCategory)) return false;
        if (!includeSnacks && o.offerCategory === 'Snacks & Getränke') return false;
        if (excludedMobileOfferSet.has(o.id)) return false;
        if (offerStoreFilter !== 'Alle' && !storeMatches(o.store, offerStoreFilter)) return false;
        if (Number.isFinite(maxPrice) && maxPrice > 0 && o.price > maxPrice) return false;
        if (Number.isFinite(minDiscount) && minDiscount > 0) {
          if ((mobileOfferMetricsById.get(o.id)?.discountPct ?? 0) < minDiscount) return false;
        }
        if (offerMatchOnly) {
          const pLow = o.product.toLowerCase();
          if (!matchNeedTokens.some((tok) => pLow.includes(tok))) return false;
        }
        if (
          q &&
          !o.product.toLowerCase().includes(q) &&
          !o.store.toLowerCase().includes(q) &&
          !(o.saleLabel || '').toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (offerSortBy === 'discount') {
          return (
            (mobileOfferMetricsById.get(b.id)?.discountPct ?? 0) -
              (mobileOfferMetricsById.get(a.id)?.discountPct ?? 0) || a.price - b.price
          );
        }
        if (offerSortBy === 'unit_price') {
          const ua = mobileOfferMetricsById.get(a.id)?.unitPriceValue ?? Number.MAX_VALUE;
          const ub = mobileOfferMetricsById.get(b.id)?.unitPriceValue ?? Number.MAX_VALUE;
          return ua - ub || a.price - b.price;
        }
        if (offerSortBy === 'store') {
          return a.store.localeCompare(b.store, 'de') || a.price - b.price;
        }
        return a.price - b.price || a.product.localeCompare(b.product, 'de');
      });
  }, [
    tab,
    offers,
    excludedMobileOfferSet,
    mobileOfferMetricsById,
    offerStoreFilter,
    deferredOfferSearch,
    offerSortBy,
    offerMatchOnly,
    offerMaxPriceInput,
    offerMinDiscountInput,
    matchNeedTokens,
    preferences?.includeSnacksInOffers,
    preferences?.includeNonFoodInOffers,
  ]);

  const stopCamera = useCallback(() => {
    cameraTokenRef.current += 1;
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraState((prev) => (prev === 'active' || prev === 'starting' ? 'idle' : prev));
  }, []);

  const startCamera = useCallback(async () => {
    stopCamera();
    if (!isRealPhoneDevice) {
      setCameraState('unavailable');
      setCameraHint('Scannen mit der Live-Kamera ist nur auf dem Handy verfügbar.');
      return;
    }
    setCameraHint('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || !isSecure) {
      setCameraState('unavailable');
      setCameraHint(
        !isSecure
          ? 'Über lokales HTTP nutzt der Auslöser direkt deine Handy-Kamera.'
          : 'Live-Vorschau nicht verfügbar — der Auslöser öffnet deine Handy-Kamera.'
      );
      return;
    }

    const token = cameraTokenRef.current;
    setCameraState('starting');

    await new Promise((r) => window.requestAnimationFrame(r));
    if (token !== cameraTokenRef.current) return;

    const candidates: MediaStreamConstraints[] = [
      buildPortraitCameraConstraints(),
      { video: { facingMode: { ideal: 'environment' } }, audio: false },
      { video: true, audio: false },
    ];
    let lastErr: unknown = null;
    for (const constraints of candidates) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        if (token !== cameraTokenRef.current || !videoRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const primaryTrack = stream.getVideoTracks()[0];
        if (primaryTrack) {
          primaryTrack.onended = () => {
            if (streamRef.current === stream) {
              stopCamera();
              setCameraHint('Kameravorschau wurde vom System pausiert — tippe zum Neustart.');
            }
          };
        }
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        if (videoRef.current.videoWidth > 0 && videoRef.current.videoHeight > 0) {
          setVideoDims({
            w: videoRef.current.videoWidth,
            h: videoRef.current.videoHeight,
          });
        }
        setCameraState('active');
        return;
      } catch (err) {
        lastErr = err;
        const name = err instanceof Error ? err.name.toLowerCase() : '';
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        if (
          name.includes('notallowed') ||
          name.includes('permission') ||
          msg.includes('permission') ||
          msg.includes('denied')
        ) {
          break;
        }
      }
    }

    stopCamera();
    const errName = lastErr instanceof Error ? lastErr.name.toLowerCase() : '';
    const msg = lastErr instanceof Error ? lastErr.message.toLowerCase() : '';
    setCameraState('unavailable');
    if (errName.includes('notallowed') || msg.includes('permission') || msg.includes('denied')) {
      setCameraHint('Kamerafreigabe verweigert — erlaube die Kamera in den Browser-Einstellungen oder nutze „Systemkamera öffnen“.');
    } else if (errName.includes('notfound') || msg.includes('requested device not found')) {
      setCameraHint('Keine Rückkamera gefunden — tippe auf „Systemkamera öffnen“ oder lade ein Foto hoch.');
    } else if (errName.includes('notreadable') || msg.includes('could not start video')) {
      setCameraHint('Kamera wird bereits von einer anderen App genutzt — schließe sie oder nutze „Systemkamera öffnen“.');
    } else {
      setCameraHint('Live-Vorschau konnte nicht gestartet werden — nutze direkt „Systemkamera öffnen“.');
    }
  }, [isRealPhoneDevice, isSecure, stopCamera]);

  useEffect(() => {
    // Camera stays off until explicitly started by the user; stop immediately when leaving tab or opening modals
    if (tab !== 'camera' || barcodeOpen || applianceOpen) {
      stopCamera();
      return;
    }
    return () => stopCamera();
  }, [tab, barcodeOpen, applianceOpen, stopCamera]);

  useEffect(() => {
    if (!isRealPhoneDevice || tab !== 'camera' || cameraState !== 'active') return;
    const onOrientChange = () => {
      void startCamera();
    };
    window.screen?.orientation?.addEventListener?.('change', onOrientChange);
    return () => {
      window.screen?.orientation?.removeEventListener?.('change', onOrientChange);
    };
  }, [isRealPhoneDevice, tab, cameraState, startCamera]);

  useEffect(() => {
    if (tab !== 'camera' || cameraState !== 'active' || selectedShotId) {
      setLiveDetection(null);
      setStableReceiptGuide('ok');
      guideStreakRef.current = { candidate: 'ok', count: 0 };
      setVideoDims(null);
      return;
    }
    const scratch = document.createElement('canvas');
    const sharpScratch = document.createElement('canvas');
    const runProbe = () => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
      setVideoDims({ w: video.videoWidth, h: video.videoHeight });
      const res = detectDocumentBounds(video, video.videoWidth, video.videoHeight, {
        mode: scanMode,
        rotation,
        scratchCanvas: scratch,
        sharpnessCanvas: sharpScratch,
      });
      setLiveDetection(res);

      // Hysteresis: require 3 consecutive agreeing checks (~2s) before switching the receipt guide state
      let candidate: 'ok' | 'long' = 'ok';
      if (scanMode === 'receipt' && res.found && res.box) {
        if (res.clippedEdges.top && res.clippedEdges.bottom) {
          candidate = 'long';
        } else if (res.box.h / Math.max(1, res.box.w) >= 1.95) {
          candidate = 'long';
        }
      }
      if (guideStreakRef.current.candidate === candidate) {
        guideStreakRef.current.count += 1;
      } else {
        guideStreakRef.current = { candidate, count: 1 };
      }
      if (guideStreakRef.current.count >= 3) {
        setStableReceiptGuide((prev) => (prev === candidate ? prev : candidate));
      }
    };
    runProbe();
    const timer = window.setInterval(runProbe, 650);
    return () => {
      window.clearInterval(timer);
      scratch.width = 0;
      scratch.height = 0;
      sharpScratch.width = 0;
      sharpScratch.height = 0;
    };
  }, [tab, cameraState, selectedShotId, scanMode, rotation]);

  useEffect(() => {
    return () => {
      for (const shot of queueRef.current) {
        URL.revokeObjectURL(shot.previewUrl);
        if (shot.rawPreviewUrl !== shot.previewUrl) {
          URL.revokeObjectURL(shot.rawPreviewUrl);
        }
      }
    };
  }, []);

  async function triggerRefresh() {
    if (!onRefresh || pullRefreshing) return;
    setPullRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setPullRefreshing(false);
    }
  }

  const shouldEnhanceCapture =
    scanMode === 'auto' && contrastBoost && /edeka|netto/i.test(storeHint);

  async function handleCaptureLiveFrame() {
    if (!isRealPhoneDevice) {
      galleryInputRef.current?.click();
      return;
    }
    if (cameraState !== 'active' || !videoRef.current) {
      nativeInputRef.current?.click();
      return;
    }
    setFeedback(null);
    try {
      setFlashActive(true);
      window.setTimeout(() => setFlashActive(false), 140);
      const maxDim = scanMode === 'receipt' ? RECEIPT_MAX_SIDE : 1600;
      const pair = await captureShotPairFromVideo(videoRef.current, rotation, {
        maxSide: maxDim,
        enhanceReceipt: shouldEnhanceCapture,
        receiptMode: scanMode === 'receipt' || shouldEnhanceCapture,
      });
      const isReceiptShot = scanMode === 'receipt' || shouldEnhanceCapture;
      const tooBlurryToRead = isReceiptShot && (pair.sharpnessScore ?? 10) < 3.4;
      if (isReceiptShot && (pair.tooSmall || tooBlurryToRead)) {
        URL.revokeObjectURL(pair.active.previewUrl);
        if (pair.raw.previewUrl !== pair.active.previewUrl) {
          URL.revokeObjectURL(pair.raw.previewUrl);
        }
        setFeedback({
          tone: 'err',
          text: pair.tooSmall
            ? 'Bon-Ausschnitt zu klein für feine Preisschrift — bitte näher herangehen oder rechts oben „Systemkamera (HD)“ nutzen.'
            : 'Aufnahme zu stark verwackelt — bitte ruhiger halten und erneut auslösen oder „Systemkamera (HD)“ nutzen.',
        });
        return;
      }
      const shot: QueuedShot = {
        id: `shot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        file: pair.active.file,
        previewUrl: pair.active.previewUrl,
        rawFile: pair.raw.file,
        rawPreviewUrl: pair.raw.previewUrl,
        width: pair.active.width,
        height: pair.active.height,
        rotation: 0,
        bakedRotation: pair.active.bakedRotation,
        enhanced: pair.enhanced,
        detectedBluePaper: pair.active.detectedBluePaper,
      };
      setQueue((prev) => [...prev, shot]);
      setSelectedShotId(null);
      const lengthCheck = assessReceiptLength({
        width: shot.width,
        height: shot.height,
        clippedTop: liveDetection?.clippedEdges.top,
        clippedBottom: liveDetection?.clippedEdges.bottom,
        boxWidth: liveDetection?.box?.w,
        boxHeight: liveDetection?.box?.h,
      });
      if (isReceiptShot && (lengthCheck.isTooLong || multiSectionMode)) {
        if (lengthCheck.isTooLong && !multiSectionMode) {
          setMultiSectionMode(true);
        }
        const nextCount = queueRef.current.length + 1;
        const guidance = getNextReceiptSectionGuidance(nextCount, Math.max(2, lengthCheck.suggestedSections));
        setFeedback({
          tone: 'info',
          text:
            nextCount === 1
              ? `${lengthCheck.headline}. ${guidance.instruction}`
              : `Teil ${nextCount} gespeichert. ${guidance.instruction}`,
        });
      } else if (pair.blurry) {
        setFeedback({
          tone: 'info',
          text: 'Foto wirkt leicht weich — für schärfere Bon-Ziffern ggf. näher auslösen oder Systemkamera (HD) wählen.',
        });
      } else if (pair.tooFar) {
        setFeedback({
          tone: 'info',
          text: 'Bon etwas weit entfernt erkannt — näher heran verbessert kleine Preise.',
        });
      } else if (pair.active.detectedBluePaper) {
        setFeedback({
          tone: 'ok',
          text: pair.cropped
            ? 'Blaues Öko-Thermopapier erkannt, zugeschnitten & kontrastverstärkt.'
            : 'Blaues Öko-Thermopapier (Edeka/Netto) erkannt — Kontrast automatisch verstärkt.',
        });
      } else if (pair.cropped) {
        setFeedback({
          tone: 'ok',
          text: 'Kassenbon automatisch auf Papierrand zugeschnitten.',
        });
      }
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Aufnahme fehlgeschlagen.',
      });
    }
  }

  async function handleMobilePdfFile(file: File) {
    if (mobileEbonBusy || uploading) return;
    if (!isPdfFile(file)) {
      try {
        const text = await file.text();
        setMobileEbonText(text);
        setShowMobileEbonInput(true);
        setFeedback({ tone: 'info', text: `Textdatei „${file.name}“ geladen — kurz prüfen und zerlegen.` });
      } catch {
        setFeedback({ tone: 'err', text: 'Datei konnte nicht als Text gelesen werden.' });
      }
      return;
    }

    setMobileEbonBusy(true);
    setFeedback({ tone: 'info', text: `Lese PDF-eBon „${file.name}“ …` });
    try {
      if (onUploadReceiptPdf) {
        try {
          await onUploadReceiptPdf(file, storeHint.trim());
          setFeedback({
            tone: 'ok',
            text: `PDF-eBon „${file.name}“ ausgelesen — liegt in deiner Inbox.`,
          });
          setShowMobileEbonInput(false);
          return;
        } catch {
          // Fall back to browser PDF text extraction / scanned-PDF OCR
        }
      }

      const pdfOut = await importPdfReceiptFile(file, {
        hintStore: storeHint.trim(),
        autoRotate,
        onProgress: (p) => setFeedback({ tone: 'info', text: `${p.message} (${p.progressPct} %)` }),
      });

      if (pdfOut.parsed.isPaymentSlipOnly) {
        setFeedback({
          tone: 'err',
          text: 'Die PDF enthält nur einen reinen EC-/Kartenbeleg ohne Artikelzeilen.',
        });
        return;
      }

      const hasResult =
        pdfOut.parsed.items.length > 0 ||
        (pdfOut.parsed.printedTotalEur !== null && pdfOut.parsed.printedTotalEur > 0);

      if (hasResult) {
        if (onUploadReceiptText && pdfOut.rawText.trim().length >= 4 && !pdfOut.usedImageFallback) {
          await onUploadReceiptText(pdfOut.rawText, storeHint.trim());
          setFeedback({
            tone: 'ok',
            text: `PDF-eBon „${file.name}“ (${pdfOut.pageCount} S.) ausgelesen — liegt in deiner Inbox.`,
          });
        } else {
          const staged = buildStagedEntryFromParsedReceipt(
            pdfOut.parsed,
            todayIso,
            pdfOut.previewDataUrl
          );
          onStageScan(staged, 'PDF-eBon');
          setReviewEntry(staged);
          setFeedback({
            tone: 'ok',
            text: `PDF-eBon (${staged.sourceLabel}): ${staged.items.length} Artikel erkannt.`,
          });
        }
        setMobileEbonText('');
        setShowMobileEbonInput(false);
      } else {
        if (pdfOut.rawText.trim()) {
          setMobileEbonText(pdfOut.rawText);
          setShowMobileEbonInput(true);
        }
        setFeedback({
          tone: 'err',
          text: pdfOut.rawText.trim()
            ? 'PDF-Text geladen, aber keine eindeutigen Artikelzeilen erkannt. Bitte kurz prüfen.'
            : 'In dieser PDF wurden keine lesbaren Artikelzeilen gefunden.',
        });
      }
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'PDF-eBon konnte nicht gelesen werden.',
      });
    } finally {
      setMobileEbonBusy(false);
    }
  }

  async function handlePickedFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setFeedback(null);
    const allPicked = Array.from(files);
    const pdfFiles = allPicked.filter((f) => isPdfFile(f));
    const imageFiles = allPicked.filter((f) => !isPdfFile(f));

    if (pdfFiles.length > 0) {
      await handleMobilePdfFile(pdfFiles[0]);
      if (imageFiles.length === 0) return;
    }

    const MAX_QUEUE_SHOTS = MAX_GUIDED_RECEIPT_SECTIONS;
    const remainingSlots = Math.max(0, MAX_QUEUE_SHOTS - queueRef.current.length);
    if (remainingSlots === 0) {
      setFeedback({
        tone: 'err',
        text: `Maximal ${MAX_QUEUE_SHOTS} Bon-Abschnitte gleichzeitig möglich. Bitte zuerst auslesen oder einen Abschnitt entfernen.`,
      });
      return;
    }

    const added: QueuedShot[] = [];
    let foundBluePaper = false;
    try {
      for (const raw of imageFiles.slice(0, remainingSlots)) {
        const maxDim = scanMode === 'receipt' ? RECEIPT_MAX_SIDE : 1600;
        const pair = await prepareShotPairFromFile(raw, rotation, {
          maxSide: maxDim,
          enhanceReceipt: false,
          receiptMode: scanMode === 'receipt',
          autoDetectReceipt: (w, h) =>
            scanMode === 'auto' &&
            (classifyPreviewScan(raw.name, w, h, storeHint).scanType === 'receipt' ||
              (w > 0 && h / w >= 1.28)),
        });
        if (pair.active.detectedBluePaper) foundBluePaper = true;
        added.push({
          id: `shot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          file: pair.active.file,
          previewUrl: pair.active.previewUrl,
          rawFile: pair.raw.file,
          rawPreviewUrl: pair.raw.previewUrl,
          width: pair.active.width,
          height: pair.active.height,
          rotation: pair.active.bakedRotation ? 0 : rotation,
          bakedRotation: pair.active.bakedRotation,
          enhanced: pair.enhanced,
          detectedBluePaper: pair.active.detectedBluePaper,
        });
      }
      setQueue((prev) => [...prev, ...added]);
      if (cameraState !== 'active' && added.length > 0) {
        setSelectedShotId(added[added.length - 1].id);
      }
      const batchCheck = assessReceiptBatch(added.map((a) => ({ width: a.width, height: a.height })));
      if (scanMode === 'receipt' && batchCheck.anyTooLong) {
        setMultiSectionMode(true);
        const guide = getNextReceiptSectionGuidance(
          queueRef.current.length + added.length,
          batchCheck.recommendedSections
        );
        setFeedback({
          tone: 'info',
          text: `Langer Bon erkannt (${batchCheck.maxAspectRatio.toFixed(1)}:1). ${guide.instruction}`,
        });
      } else if (foundBluePaper) {
        setFeedback({
          tone: 'ok',
          text: 'Blaues Öko-Thermopapier (Edeka/Netto) erkannt — Kontrast für bessere Lesbarkeit verstärkt.',
        });
      } else if (imageFiles.length > remainingSlots) {
        setFeedback({
          tone: 'info',
          text: `Es wurden ${remainingSlots} von ${imageFiles.length} Bildern geladen (Limit: ${MAX_QUEUE_SHOTS}).`,
        });
      }
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Bild konnte nicht geladen werden.',
      });
    }
  }

  async function toggleShotContrast(shotId: string) {
    const target = queue.find((q) => q.id === shotId);
    if (!target) return;
    if (target.enhanced) {
      setQueue((prev) =>
        prev.map((q) =>
          q.id === shotId
            ? { ...q, file: q.rawFile, previewUrl: q.rawPreviewUrl, enhanced: false }
            : q
        )
      );
      return;
    }
    try {
      const enh = await normalizeAndRotateImageFile(
        target.rawFile,
        target.bakedRotation ? 0 : target.rotation,
        RECEIPT_MAX_SIDE,
        0.89,
        true
      );
      setQueue((prev) =>
        prev.map((q) => {
          if (q.id !== shotId) return q;
          if (q.previewUrl !== q.rawPreviewUrl) {
            URL.revokeObjectURL(q.previewUrl);
          }
          return {
            ...q,
            file: enh.file,
            previewUrl: enh.previewUrl,
            width: enh.width || q.width,
            height: enh.height || q.height,
            enhanced: true,
            detectedBluePaper: enh.detectedBluePaper,
          };
        })
      );
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Kontrast-Optimierung für dieses Foto fehlgeschlagen.',
      });
    }
  }

  async function handleRotateAction() {
    if (selectedShot) {
      const target = selectedShot;
      if (target.bakedRotation) {
        try {
          const pair = await prepareShotPairFromFile(target.rawFile, 90, {
            maxSide: RECEIPT_MAX_SIDE,
            enhanceReceipt: target.enhanced,
          });
          setQueue((prev) =>
            prev.map((q) => {
              if (q.id !== target.id) return q;
              URL.revokeObjectURL(q.previewUrl);
              if (q.rawPreviewUrl !== q.previewUrl) URL.revokeObjectURL(q.rawPreviewUrl);
              return {
                ...q,
                file: pair.active.file,
                previewUrl: pair.active.previewUrl,
                rawFile: pair.raw.file,
                rawPreviewUrl: pair.raw.previewUrl,
                width: pair.active.width,
                height: pair.active.height,
                rotation: pair.active.bakedRotation ? 0 : rotateClockwise(q.rotation),
                bakedRotation: pair.active.bakedRotation,
              };
            })
          );
        } catch (err) {
          setFeedback({
            tone: 'err',
            text: err instanceof Error ? err.message : 'Bild konnte nicht gedreht werden.',
          });
        }
      } else {
        setQueue((prev) =>
          prev.map((q) => (q.id === target.id ? { ...q, rotation: rotateClockwise(q.rotation) } : q))
        );
      }
      return;
    }
    setRotation((prev) => rotateClockwise(prev));
  }

  function removeShot(id: string) {
    setQueue((prev) => {
      const target = prev.find((q) => q.id === id);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
        if (target.rawPreviewUrl !== target.previewUrl) URL.revokeObjectURL(target.rawPreviewUrl);
      }
      const next = prev.filter((q) => q.id !== id);
      if (selectedShotId === id) {
        setSelectedShotId(next.length > 0 && cameraState !== 'active' ? next[next.length - 1].id : null);
      }
      return next;
    });
  }

  function clearQueue() {
    for (const shot of queue) {
      URL.revokeObjectURL(shot.previewUrl);
      if (shot.rawPreviewUrl !== shot.previewUrl) URL.revokeObjectURL(shot.rawPreviewUrl);
    }
    setQueue([]);
    setSelectedShotId(null);
  }

  async function stageEntrySafe(entry: StagedScanEntry, taskLabel: string): Promise<StagedScanEntry> {
    if (onStageStructuredScan) {
      return onStageStructuredScan(entry, taskLabel);
    }
    onStageScan(entry, taskLabel);
    return entry;
  }

  async function handleOptInServerVision(extraRotation: QuarterTurn = 0) {
    if (!onUploadScanFiles || !optInVisionPayload || uploading) return;
    setUploading(true);
    setOcrProgressText('Bereite speicherschonende Übertragung vor …');
    try {
      const combinedRotation = (((optInVisionPayload.rotation + extraRotation) % 360) + 360) % 360 as QuarterTurn;
      const compactFiles = await prepareClientUploadImages(optInVisionPayload.files, {
        maxFiles: optInVisionPayload.scanType === 'receipt' ? 5 : 1,
        maxSide: optInVisionPayload.scanType === 'receipt' ? RECEIPT_MAX_SIDE : 960,
        quality: optInVisionPayload.scanType === 'receipt' ? 0.86 : 0.78,
        enhanceReceipt: false,
        receiptMode: optInVisionPayload.scanType === 'receipt' || optInVisionPayload.scanType === 'auto',
        rotation: combinedRotation,
      });
      setOcrProgressText('Sende kompakte Bilddaten an Server-KI …');
      const res = await onUploadScanFiles(
        optInVisionPayload.scanType,
        compactFiles,
        optInVisionPayload.store,
        0,
        true
      );
      const typeText = formatDetectedScanLabel(res.detectedType);
      const storeSuffix = res.detectedStore ? ` (${res.detectedStore})` : '';
      const countNote = typeof res.itemCount === 'number' && res.itemCount > 0 ? ` · ${res.itemCount} Positionen` : '';
      const canReviewNow = Boolean(
        res.entry && (res.detectedType === 'receipt' || res.detectedType === 'product')
      );
      setOptInVisionPayload(null);
      setReviewFocusItemIdx(null);
      setReviewEntry(canReviewNow ? res.entry ?? null : null);
      clearQueue();
      setFeedback({
        tone: 'ok',
        text: `Server-KI abgeschlossen: ${typeText}${storeSuffix}${countNote} — ${
          canReviewNow ? 'direkt prüfen & übernehmen.' : 'liegt in deiner Inbox.'
        }`,
      });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Server-KI konnte das Bild wegen Serverschutz nicht auswerten.',
      });
    } finally {
      setOcrProgressText('');
      setUploading(false);
    }
  }

  async function handleSendQueue() {
    if (queue.length === 0 || uploading) return;
    setUploading(true);
    setOcrProgressText('');
    setOptInVisionPayload(null);
    setFeedback({
      tone: 'info',
      text:
        scanMode === 'receipt'
          ? 'Sende Bon an deterministische Server-OCR (ohne KI) …'
          : scanMode === 'product'
            ? 'Prüfe Barcode & Etikett …'
            : 'Bereite Aufnahme-Auswertung vor …',
    });

    const files = queue.map((q) => q.file);
    const rawFiles = queue.slice(0, MAX_GUIDED_RECEIPT_SECTIONS).map((q) => q.rawFile);
    const first = queue[0];
    const unbakedRotation: QuarterTurn = queue.every((q) => q.bakedRotation) ? 0 : first.rotation;
    const effectiveStoreHint = storeHint.trim();

    const guessed =
      scanMode === 'auto'
        ? classifyPreviewScan(first.file.name, first.width, first.height, storeHint)
        : { scanType: scanMode as DetectedScanType, detectedStore: effectiveStoreHint };

    const looksLikeReceipt =
      scanMode === 'receipt' ||
      guessed.scanType === 'receipt' ||
      Boolean(first.detectedBluePaper) ||
      (scanMode === 'auto' && queue.length > 1) ||
      (first.width > 0 && first.height / first.width >= 1.22);

    let serverAttempted = false;
    const tryCompactServerScan = async (targetType: ScanUploadType, statusMessage: string): Promise<boolean> => {
      if (!onUploadScanFiles) return false;
      serverAttempted = true;
      setFeedback({ tone: 'info', text: statusMessage });
      setOcrProgressText('Bereite speicherschonende Übertragung vor …');
      const isReceiptUpload = targetType === 'receipt' || targetType === 'auto';
      const compactFiles = await prepareClientUploadImages(rawFiles, {
        maxFiles: isReceiptUpload ? MAX_GUIDED_RECEIPT_SECTIONS : 1,
        maxSide: isReceiptUpload ? RECEIPT_MAX_SIDE : 960,
        quality: isReceiptUpload ? 0.86 : 0.78,
        enhanceReceipt: false,
        receiptMode: isReceiptUpload,
        rotation: unbakedRotation,
      });
      setOcrProgressText('Sende kompakte Bilddaten an Server-KI …');
      const res = await onUploadScanFiles(targetType, compactFiles, effectiveStoreHint, 0, true);
      const typeText = formatDetectedScanLabel(res.detectedType);
      const storeSuffix = res.detectedStore ? ` (${res.detectedStore})` : '';
      const countNote = typeof res.itemCount === 'number' && res.itemCount > 0 ? ` · ${res.itemCount} Positionen` : '';
      const canReviewNow = Boolean(
        res.entry && (res.detectedType === 'receipt' || res.detectedType === 'product') && res.entry.items.length > 0
      );
      setOcrProgressText('');
      setOptInVisionPayload(null);
      setReviewEntry(canReviewNow ? res.entry ?? null : null);
      clearQueue();
      setFeedback({
        tone: 'ok',
        text: `Server-KI abgeschlossen: ${typeText}${storeSuffix}${countNote} — ${
          canReviewNow ? 'direkt prüfen & übernehmen.' : 'liegt in deiner Inbox.'
        }`,
      });
      return true;
    };

    const runReceiptOcrPipeline = async (_fallbackType: ScanUploadType): Promise<void> => {
      // Rein deterministischer, LLM-freier Bon-Scanner:
      // Kein Browser-Tesseract.js, keine harte Schwarz-Weiß-Binarisierung, kein Vision-LLM!
      if (!onUploadScanFiles) {
        const count = rawFiles.length;
        setOcrProgressText(
          count > 1
            ? `Führe ${count} Bon-Abschnitte als einen Bon zusammen …`
            : 'Lese Kassenbon lokal im Browser aus …'
        );
        try {
          const smartOut = await recognizeReceiptSmart(rawFiles, {
            hintStore: effectiveStoreHint || guessed.detectedStore,
            rotation: unbakedRotation,
            rawFiles,
            onProgress: (p) => setOcrProgressText(p.message),
          });
          const staged = buildStagedEntryFromParsedReceipt(
            smartOut.parsed,
            todayIso,
            smartOut.previewDataUrl ?? first.previewUrl
          );
          const localDataUrls = (
            await Promise.all(
              rawFiles.map(
                (blob) =>
                  new Promise<string>((resolve) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
                    reader.onerror = () => resolve('');
                    reader.readAsDataURL(blob);
                  })
              )
            )
          ).filter(Boolean);
          if (localDataUrls.length > 0) {
            staged.previewDataUrl = localDataUrls[0];
            staged.previewDataUrls = localDataUrls;
          }
          if (count > 1) {
            staged.sourceLabel = `${staged.sourceLabel} (${count} Teile)`;
          }
          clearQueue();
          setMultiSectionMode(false);
          setOcrProgressText('');
          setReviewFocusItemIdx(null);
          onStageScan(staged, count > 1 ? `Kassenbon (${count} Teile)` : 'Kassenbon');
          setReviewEntry(staged);
          setFeedback({
            tone: staged.items.length > 0 ? 'ok' : 'info',
            text:
              staged.items.length > 0
                ? `${staged.items.length} Artikel aus ${count === 1 ? '1 Foto' : `${count} Abschnitten`} als ein Bon erkannt.`
                : 'Bon ausgewertet, aber keine klaren Artikelzeilen gefunden — bitte kurz prüfen oder weitere Abschnitte nutzen.',
          });
        } catch {
          setOcrProgressText('');
          const emptyDraft: StagedScanEntry = {
            id: `local-${Date.now()}`,
            scanType: 'receipt',
            sourceLabel: effectiveStoreHint || guessed.detectedStore || 'Unbekannter Markt',
            createdAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
            items: [],
            offers: [],
            cookingTotalEur: 0,
            snacksTotalEur: 0,
            otherFoodTotalEur: 0,
            excludedNote: '',
            previewDataUrl: first.previewUrl,
            ocrEngine: 'manual',
          };
          clearQueue();
          setMultiSectionMode(false);
          setReviewFocusItemIdx(null);
          setReviewEntry(emptyDraft);
          setFeedback({
            tone: 'info',
            text: 'Die lokale Erkennung konnte nicht starten. Ergänze den Bon manuell oder füge eBon-Text ein.',
          });
        }
        return;
      }

      serverAttempted = true;
      setOcrProgressText('Bereite natürliches Bon-Foto vor …');
      const uprightFiles = await prepareClientUploadImages(rawFiles, {
        maxFiles: MAX_GUIDED_RECEIPT_SECTIONS,
        maxSide: RECEIPT_MAX_SIDE,
        quality: 0.9,
        enhanceReceipt: false,
        receiptMode: true,
        rotation: unbakedRotation,
      });
      setOcrProgressText('Lese Bon aus …');
      const res = await onUploadScanFiles('receipt', uprightFiles, effectiveStoreHint, 0, false);
      setOcrProgressText('');
      setOptInVisionPayload(null);

      const previewBlobs = uprightFiles.length > 0 ? uprightFiles : rawFiles;
      const previewDataUrls = (
        await Promise.all(
          previewBlobs.map(
            (blob) =>
              new Promise<string>((resolve) => {
                const reader = new FileReader();
                reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
                reader.onerror = () => resolve('');
                reader.readAsDataURL(blob);
              })
          )
        )
      ).filter(Boolean);
      const persistentPreviewUrl = previewDataUrls[0] || '';

      const entryWithPreview: StagedScanEntry | null = res.entry
        ? {
            ...res.entry,
            previewDataUrl: res.entry.previewDataUrl || persistentPreviewUrl || undefined,
            previewDataUrls:
              res.entry.previewDataUrls && res.entry.previewDataUrls.length > 0
                ? res.entry.previewDataUrls
                : previewDataUrls.length > 0
                  ? previewDataUrls
                  : undefined,
          }
        : null;
      clearQueue();
      setReviewFocusItemIdx(null);
      if (entryWithPreview) {
        setReviewEntry(entryWithPreview);
      }
      const countNote = typeof res.itemCount === 'number' ? ` · ${res.itemCount} Positionen` : '';
      const storeNote = res.detectedStore ? ` (${res.detectedStore})` : '';
      setFeedback({
        tone: 'ok',
        text: `Bon ausgelesen${storeNote}${countNote} — direkt prüfen & übernehmen.`,
      });
    };

    try {
      // 1. Receipt path (Server Mode & Preview Mode): ALWAYS run Edge OCR first, send ONLY tiny JSON (< 10 KB)!
      if (looksLikeReceipt) {
        const visionType: ScanUploadType =
          scanMode === 'receipt' || guessed.scanType === 'receipt' || Boolean(first.detectedBluePaper)
            ? 'receipt'
            : scanMode === 'auto'
              ? 'auto'
              : 'receipt';
        await runReceiptOcrPipeline(visionType);
        return;
      }

      // 2. Flyer path: requires Vision or direct App offer fetch -> strictly compress to max 1 <= 1024px image!
      if (scanMode === 'flyer' || guessed.scanType === 'flyer') {
        if (onUploadScanFiles) {
          serverAttempted = true;
          const compactFlyer = await prepareClientUploadImages(files, {
            maxFiles: 1,
            maxSide: 1024,
            quality: 0.8,
            enhanceReceipt: false,
            rotation: unbakedRotation,
          });
          const res = await onUploadScanFiles('flyer', compactFlyer, effectiveStoreHint, 0, true);
          const storeSuffix = res.detectedStore ? ` (${res.detectedStore})` : '';
          clearQueue();
          setFeedback({
            tone: 'ok',
            text: `Prospekt kompakt hochgeladen${storeSuffix} — Angebote liegen in deiner Inbox.`,
          });
          return;
        }
        const sample = SAMPLE_SCANS.flyer();
        const resolvedStore = guessed.detectedStore || storeOptions[0];
        const entry: StagedScanEntry = {
          ...sample,
          sourceLabel: `Prospekt ${resolvedStore} · ${first.file.name}`,
          offers: sample.offers.map((o) => ({ ...o, store: resolvedStore })),
          previewDataUrl: first.previewUrl,
        };
        onStageScan(entry, 'Prospekt-Scan');
        clearQueue();
        setFeedback({
          tone: 'ok',
          text: `Prospekt erkannt (${resolvedStore}) — liegt in deiner Inbox.`,
        });
        return;
      }

      // 3. Product / Pantry photo path: Edge Barcode + /ocr/ label matcher FIRST!
      const recognized = await recognizeProductFromPhoto(first.rawFile || first.file, {
        inventory,
        offers,
        rotation: first.bakedRotation ? 0 : first.rotation,
        onLookupBarcode: effectiveBarcodeLookup,
        onStatus: (msg) => setOcrProgressText(msg),
      });
      setOcrProgressText('');

      if (scanMode === 'auto' && recognized.candidate.matchedSource !== 'barcode') {
        const ocrRaw = recognized.ocrText || '';
        const nonEmptyLineCount = ocrRaw
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.length >= 3).length;
        const recheckReceipt = parseGermanReceiptText(ocrRaw, {
          hintStore: effectiveStoreHint || guessed.detectedStore,
        });
        if (recheckReceipt.isPaymentSlipOnly) {
          setFeedback({
            tone: 'err',
            text: 'Das Foto zeigt nur einen EC-/Kartenbeleg ohne Artikelzeilen. Bitte den eigentlichen Kassenbon fotografieren oder den PDF-eBon nutzen.',
          });
          return;
        }
        const detectedReceiptSignals =
          recheckReceipt.items.length >= 1 ||
          (recheckReceipt.printedTotalEur ?? 0) > 0 ||
          hasReceiptTextCues(ocrRaw) ||
          (recognized.candidate.matchedSource === 'ocr_text' && nonEmptyLineCount >= 6);
        if (detectedReceiptSignals) {
          if (recheckReceipt.items.length >= 2) {
            const draftReceipt = buildStagedEntryFromParsedReceipt(
              recheckReceipt,
              todayIso,
              recognized.previewUrl || first.previewUrl
            );
            const stagedReceipt = await stageEntrySafe(draftReceipt, 'Kassenbon (Edge-OCR)');
            clearQueue();
            setReviewEntry(stagedReceipt);
            setFeedback({
              tone: 'ok',
              text: `Ohne Server-Last als Kassenbon erkannt: ${stagedReceipt.items.length} Artikel (${stagedReceipt.sourceLabel}) — direkt prüfen & übernehmen.`,
            });
            return;
          }
          setFeedback({
            tone: 'info',
            text: 'Kassenbon erkannt — lese Artikelzeilen mit Kontrastfilter aus …',
          });
          await runReceiptOcrPipeline('receipt');
          return;
        }
      }

      const cand = recognized.candidate;
      const shelfProfile = suggestShelfLifeProfile(cand.name, cand.category, 'auto');
      const prodEntry = buildStagedProductScanEntry(
        [
          {
            name: cand.confidence === 'low' && cand.name.startsWith('Produkt') ? '' : cand.name,
            quantity: 1,
            amount: '1 Stk.',
            category: cand.category,
            shelfLifeDays: shelfProfile.shelfLifeDays,
            priceEur: cand.offerPrice ?? 0,
            barcode: cand.ean,
          },
        ],
        `Vorrat · ${cand.ean ? `EAN ${cand.ean}` : first.file.name}`,
        todayIso,
        recognized.previewUrl || first.previewUrl
      );

      if (onUploadScanFiles && cand.confidence === 'low') {
        const fallbackType: ScanUploadType = scanMode === 'auto' ? 'auto' : 'product';
        try {
          const handled = await tryCompactServerScan(
            fallbackType,
            'Barcode/Etikett nicht eindeutig — sende kompaktes Foto an Server-KI …'
          );
          if (handled) return;
        } catch (serverErr) {
          setOcrProgressText('');
          setOptInVisionPayload({
            scanType: fallbackType,
            files: rawFiles.slice(0, 1),
            store: effectiveStoreHint,
            rotation: unbakedRotation,
          });
          clearQueue();
          setReviewEntry(prodEntry);
          setFeedback({
            tone: 'err',
            text:
              serverErr instanceof Error
                ? serverErr.message
                : 'Server-KI konnte das Foto nicht auswerten — du kannst unten erneut versuchen oder manuell ergänzen.',
          });
          return;
        }
      }

      const stagedProd =
        prodEntry.items[0]?.name
          ? await stageEntrySafe(prodEntry, 'Vorrat-Scan')
          : prodEntry;
      clearQueue();
      setReviewEntry(stagedProd);
      setFeedback({
        tone: stagedProd.items[0]?.name ? 'ok' : 'info',
        text: stagedProd.items[0]?.name
          ? `${stagedProd.items[0].name} lokal erkannt — kurz prüfen & in den Vorrat übernehmen.`
          : 'Etikett nicht eindeutig lesbar — bitte Produktname eingeben oder Barcode scannen.',
      });
    } catch (err) {
      setOcrProgressText('');
      if (onUploadScanFiles && !serverAttempted) {
        const fallbackType: ScanUploadType = looksLikeReceipt
          ? scanMode === 'auto'
            ? 'auto'
            : 'receipt'
          : scanMode === 'auto'
            ? 'auto'
            : (scanMode as ScanUploadType);
        try {
          const handled = await tryCompactServerScan(
            fallbackType,
            'Browser-Scan unterbrochen — sende kompaktes Foto an Server-KI …'
          );
          if (handled) return;
        } catch (serverErr) {
          setOcrProgressText('');
          setOptInVisionPayload({
            scanType: fallbackType,
            files: rawFiles.slice(0, fallbackType === 'receipt' || fallbackType === 'auto' ? 5 : 1),
            store: effectiveStoreHint,
            rotation: unbakedRotation,
          });
          setFeedback({
            tone: 'err',
            text: serverErr instanceof Error ? serverErr.message : 'Scan fehlgeschlagen.',
          });
          return;
        }
      }
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Scan fehlgeschlagen.',
      });
    } finally {
      setUploading(false);
    }
  }

  function handlePreviewDemoShot() {
    const nextType = PREVIEW_CYCLE[previewIdx % PREVIEW_CYCLE.length];
    setPreviewIdx((i) => i + 1);
    const chosenStore = storeHint.trim() || storeOptions[0];
    const sample = SAMPLE_SCANS[nextType]();
    if (nextType === 'flyer') {
      sample.sourceLabel = `Prospekt ${chosenStore} (Handy-Foto)`;
      sample.offers = sample.offers.map((o) => ({ ...o, store: chosenStore }));
    } else if (nextType === 'receipt') {
      sample.sourceLabel = `${chosenStore} Kassenbon (Handy-Foto)`;
    } else {
      sample.sourceLabel = 'Kühlschrank & Vorrat (Handy-Foto)';
    }
    onStageScan(sample, `Auto-Scan (${formatDetectedScanLabel(nextType)})`);
    setFeedback({
      tone: 'ok',
      text: `Automatisch erkannt: ${formatDetectedScanLabel(nextType)} — liegt in deiner Inbox.`,
    });
  }

  function handleConsumeOneMobile(item: InventoryItem) {
    if (!onUpdateInventoryItems) return;
    const discrete = isDiscreteCountPack(item);
    const previewNext = consumeOnePieceOrUnit(item, todayIso);
    onUpdateInventoryItems((prev) =>
      prev.flatMap((it) => {
        if (it.id !== item.id) return [it];
        const next = consumeOnePieceOrUnit(it, todayIso);
        return next ? [next] : [];
      })
    );
    if (discrete) {
      setInvFeedback(
        previewNext
          ? `${item.name}: −1 entnommen (${computeStockMetrics(previewNext).compactLabel}).`
          : `${item.name} vollständig aufgebraucht.`
      );
    } else {
      setInvFeedback(`${item.name}: 1 Einheit verbraucht.`);
    }
  }

  const effectiveBarcodeLookup = useCallback(
    async (ean: string) => {
      if (onLookupBarcode) return onLookupBarcode(ean);
      return lookupLocalBarcode(ean);
    },
    [onLookupBarcode]
  );

  const handleBarcodeConfirm = async (payload: BarcodeConfirmPayload) => {
    if (onAddFromBarcode) {
      await onAddFromBarcode(payload);
    }
    const msg =
      payload.quickAction === 'consume_one'
        ? `${payload.name}: 1 Einheit verbraucht.`
        : payload.quickAction === 'open_pack'
          ? `${payload.name}: als angebrochen markiert.`
          : `${payload.name} (EAN ${payload.ean}) im Vorrat & Katalog gespeichert.`;
    setFeedback({
      tone: 'ok',
      text: msg,
    });
  };

  async function handleToggleExpiryPush(enable: boolean) {
    if (!onUpdateExpiryNotifications) return;
    if (enable && isNotificationSupported() && getNotificationPermission() === 'default') {
      const res = await requestNotificationPermission();
      setNotifPerm(res);
      if (res !== 'granted') {
        setFeedback({ tone: 'info', text: 'Bitte erlaube Benachrichtigungen im Browser für Ablauf-Hinweise.' });
        return;
      }
    }
    onUpdateExpiryNotifications({ enabled: enable });
  }

  return (
    <div
      className={`min-h-[100svh] bg-[#120F14] text-[#F5EFF3] ${
        tab === 'shopping' &&
        shoppingSubTab === 'list' &&
        (mobileShopStoreCounts.length > 1 || mobileShopTripCounts.length > 1)
          ? 'pb-[calc(9.5rem+env(safe-area-inset-bottom))]'
          : 'pb-[calc(6rem+env(safe-area-inset-bottom))]'
      }`}
      onTouchStart={(e) => {
        if (e.touches.length !== 1 || pullRefreshing) {
          pullStartRef.current = null;
          return;
        }
        const targetEl = e.target as HTMLElement | null;
        if (targetEl?.closest('[role="dialog"], .fixed.inset-0, input, textarea, select')) {
          pullStartRef.current = null;
          return;
        }
        if (typeof window !== 'undefined' && window.scrollY <= 4) {
          pullStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
          pullDistanceRef.current = 0;
        } else {
          pullStartRef.current = null;
        }
      }}
      onTouchMove={(e) => {
        if (!pullStartRef.current || e.touches.length !== 1) return;
        const dx = e.touches[0].clientX - pullStartRef.current.x;
        const dy = e.touches[0].clientY - pullStartRef.current.y;
        if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 12) {
          pullStartRef.current = null;
          pullDistanceRef.current = 0;
          if (pullIndicatorRef.current) {
            pullIndicatorRef.current.style.opacity = '0';
            pullIndicatorRef.current.style.transform = 'translate3d(-50%, -12px, 0)';
          }
          return;
        }
        if (dy > 18 && (typeof window === 'undefined' || window.scrollY <= 4)) {
          const dist = Math.min(84, Math.round((dy - 18) * 0.55));
          pullDistanceRef.current = dist;
          if (pullIndicatorRef.current) {
            pullIndicatorRef.current.style.opacity = dist > 8 ? '1' : '0';
            pullIndicatorRef.current.style.transform = `translate3d(-50%, ${Math.min(18, Math.round(dist * 0.25))}px, 0)`;
          }
          if (pullTextRef.current) {
            pullTextRef.current.textContent =
              dist >= 48 ? 'Zum Aktualisieren loslassen' : 'Herunterziehen zum Aktualisieren';
          }
        } else {
          pullDistanceRef.current = 0;
          if (pullIndicatorRef.current) {
            pullIndicatorRef.current.style.opacity = '0';
          }
        }
      }}
      onTouchEnd={() => {
        const shouldRefresh = pullDistanceRef.current >= 48;
        pullStartRef.current = null;
        pullDistanceRef.current = 0;
        if (pullIndicatorRef.current) {
          pullIndicatorRef.current.style.opacity = '0';
          pullIndicatorRef.current.style.transform = 'translate3d(-50%, -12px, 0)';
        }
        if (shouldRefresh) {
          void triggerRefresh();
        }
      }}
      onTouchCancel={() => {
        pullStartRef.current = null;
        pullDistanceRef.current = 0;
        if (pullIndicatorRef.current) {
          pullIndicatorRef.current.style.opacity = '0';
        }
      }}
    >
      <div
        ref={pullIndicatorRef}
        role="status"
        style={
          pullRefreshing
            ? { opacity: 1, transform: 'translate3d(-50%, 8px, 0)' }
            : { opacity: 0, transform: 'translate3d(-50%, -12px, 0)' }
        }
        className="fixed top-2 left-1/2 z-40 pointer-events-none rounded-full bg-[#1D1620]/95 border border-[#C94B82]/45 px-3 py-1.5 text-xs text-[#DE6B9C] shadow-lg flex items-center justify-center gap-1.5 transition-[opacity,transform] duration-150"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${pullRefreshing ? 'animate-spin' : ''}`} />
        <span ref={pullTextRef}>
          {pullRefreshing ? 'Aktualisiere Vorrat & Einkauf …' : 'Herunterziehen zum Aktualisieren'}
        </span>
      </div>

      <div
        className={`${
          (tab === 'more' && activeMoreSection) ||
          (tab === 'inventory' && invViewMode === 'full')
            ? 'max-w-4xl'
            : (tab === 'shopping' && shoppingSubTab === 'planner') ||
                (tab === 'cook' && cookSubTab === 'recipes')
              ? 'max-w-2xl'
              : 'max-w-md'
        } mx-auto px-4 pt-3 space-y-3`}
      >
        {/* Hide redundant app header inside scanner so the viewfinder & shutter bar fit cleanly above the bottom nav */}
        {tab !== 'camera' && (
        <header className="flex items-center justify-between gap-2 min-h-[44px]">
          <button
            type="button"
            onClick={() => setTab('home')}
            className="flex items-baseline gap-2 min-w-0 min-h-[44px] text-left cursor-pointer"
          >
            <span className="font-serif text-xl font-semibold tracking-tight text-[#F5EFF3]">
              SparKüche
            </span>
            {inboxCount > 0 && (
              <span className="text-xs font-medium text-[#DE6B9C] tabular-nums">
                {inboxCount} offen
              </span>
            )}
          </button>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setQuickActionOpen(true)}
              aria-label={inboxCount > 0 ? `Hinzufügen & Scannen (${inboxCount} in Inbox)` : 'Hinzufügen & Scannen'}
              aria-haspopup="dialog"
              aria-expanded={quickActionOpen}
              className={`min-h-[44px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
                quickActionOpen
                  ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                  : 'bg-[#1D1620] border-[#C94B82]/45 text-[#F5EFF3] hover:bg-[#6D214F]/35'
              }`}
            >
              <Plus className="w-4 h-4 text-[#DE6B9C]" />
              <span>Scannen</span>
            </button>
            <PWAInstallButton compact />
            {onRefresh && (
              <button
                type="button"
                onClick={() => void triggerRefresh()}
                aria-label="Daten synchronisieren"
                className="min-w-[44px] min-h-[44px] rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${pullRefreshing || syncingNow ? 'animate-spin text-[#DE6B9C]' : ''}`} />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (tab === 'more' && !activeMoreSection && mobileMorePage === 'hub') {
                  setTab(lastPrimaryTabRef.current);
                } else {
                  setActiveMoreSection(null);
                  setMobileMorePage('hub');
                  setTab('more');
                }
              }}
              aria-label="Einstellungen, Geräte & weitere Bereiche"
              aria-pressed={tab === 'more'}
              className={`min-w-[44px] min-h-[44px] rounded-lg border inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                tab === 'more'
                  ? 'bg-[#6D214F]/35 border-[#C94B82]/60 text-[#F5EFF3]'
                  : 'bg-[#1D1620] border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3]'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </header>
        )}

        {(offlineFallbackMode || !isOnline || offlineQueueCount > 0) && (
          <div
            role="status"
            className="rounded-xl bg-[#1D1620] border border-[#E4B45C]/40 px-3 py-2 text-xs flex items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <p className="font-semibold text-[#E4B45C] inline-flex items-center gap-1.5">
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {!isOnline
                    ? 'Offline · Letzter Stand aktiv'
                    : offlineFallbackMode
                      ? 'Zwischengespeicherter Stand'
                      : `${offlineQueueCount} Änderung(en) warten auf Sync`}
                </span>
              </p>
              <p className="text-[11px] text-[#CFC1CB] truncate">
                Vorrat, Einkauf &amp; Kochmodus bleiben nutzbar
                {lastSnapshotAt
                  ? ` · Stand ${new Date(lastSnapshotAt).toLocaleTimeString('de-DE', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`
                  : ''}
                {offlineQueueCount > 0 ? ` · ${offlineQueueCount} offen` : ''}
              </p>
            </div>
            {(onReconnectServer || onRefresh) && (
              <button
                type="button"
                disabled={reconnecting}
                onClick={async () => {
                  setReconnecting(true);
                  try {
                    if (onReconnectServer) await onReconnectServer();
                    else if (onRefresh) await onRefresh();
                  } finally {
                    setReconnecting(false);
                  }
                }}
                className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#E4B45C]/45 text-xs font-semibold text-[#F5EFF3] shrink-0"
              >
                {reconnecting ? 'Prüfe …' : 'Verbinden'}
              </button>
            )}
          </div>
        )}

        {tab === 'home' && (
          <section className="space-y-3" aria-label="Heute & Übersicht">
            {renderParitySection ? (
              renderParitySection('home')
            ) : (
              <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 text-sm text-[#CFC1CB]">
                Übersicht wird geladen …
              </div>
            )}
          </section>
        )}

        {tab === 'budget' && (
          <section className="space-y-3" aria-label="Budget & Ausgaben">
            {renderParitySection ? (
              renderParitySection('budget')
            ) : (
              <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 text-sm text-[#CFC1CB]">
                Budget wird geladen …
              </div>
            )}
          </section>
        )}

        {tab === 'camera' && (
          <section className="space-y-2.5" aria-label="Scannen über Server-OCR, PDF-eBon und Serien-Barcode">
            {/* Compact single-row scanner header */}
            <div className="flex items-center justify-between gap-2 min-h-[44px]">
              <button
                type="button"
                onClick={() => setTab(lastPrimaryTabRef.current)}
                className="min-h-[44px] px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4 text-[#DE6B9C]" />
                Zurück
              </button>
              <h1 className="font-serif text-lg font-medium text-[#F5EFF3] truncate">
                Scannen
              </h1>
              <div className="flex items-center gap-1.5 shrink-0">
                {inboxCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveMoreSection(null);
                      setMobileMorePage('inbox');
                      setTab('more');
                    }}
                    className="min-h-[44px] px-3 rounded-lg bg-[#1D1620] border border-[#C94B82]/45 text-xs font-medium text-[#DE6B9C] inline-flex items-center gap-1.5 cursor-pointer tabular-nums"
                  >
                    <Inbox className="w-3.5 h-3.5" />
                    {inboxCount}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setBarcodeOpen(true)}
                    aria-label="Barcode scannen"
                    className="min-w-[44px] min-h-[44px] rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 hover:border-[#C94B82]/60 inline-flex items-center justify-center text-[#DE6B9C] cursor-pointer"
                  >
                    <ScanBarcode className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Compact mode selector */}
            <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Scan-Typ wählen">
              {(
                [
                  { id: 'receipt', label: 'Kassenbon' },
                  { id: 'product', label: 'Vorrat' },
                  { id: 'flyer', label: 'Prospekt' },
                  { id: 'auto', label: 'Auto' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setScanMode(opt.id);
                    if (opt.id === 'receipt') setContrastBoost(true);
                  }}
                  className={`min-h-[40px] px-2 rounded-lg border text-xs font-medium transition-colors truncate cursor-pointer ${
                    scanMode === opt.id
                      ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                      : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Exact aspect-matched viewfinder: zero black bars, zero cropped receipt edges, stable dimensions */}
            <div className="w-full flex justify-center">
              <div
                className={`relative rounded-2xl overflow-hidden bg-[#0A080C] border border-[#F5EFF3]/12 ${
                  selectedShot
                    ? getCameraFrameClass(selectedShot.width, selectedShot.height)
                    : cameraState === 'active'
                      ? getCameraFrameClass(videoDims?.w ?? 4, videoDims?.h ?? 3)
                      : 'w-full h-[240px]'
                }`}
              >
                {selectedShot ? (
                  <img
                    src={selectedShot.previewUrl}
                    alt="Ausgewählte Aufnahme zur Vorschau"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain bg-[#0A080C]"
                  />
                ) : isRealPhoneDevice ? (
                  <video
                    ref={videoRef}
                    muted
                    playsInline
                    autoPlay
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget;
                      if (v.videoWidth > 0 && v.videoHeight > 0) {
                        setVideoDims({ w: v.videoWidth, h: v.videoHeight });
                      }
                    }}
                    onPlaying={(e) => {
                      const v = e.currentTarget;
                      if (v.videoWidth > 0 && v.videoHeight > 0) {
                        setVideoDims({ w: v.videoWidth, h: v.videoHeight });
                      }
                    }}
                    onResize={(e) => {
                      const v = e.currentTarget;
                      if (v.videoWidth > 0 && v.videoHeight > 0) {
                        setVideoDims({ w: v.videoWidth, h: v.videoHeight });
                      }
                    }}
                    className={`w-full h-full object-contain bg-[#0A080C] ${
                      cameraState === 'active' ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                ) : null}

              {/* Minimal floating controls when previewing a captured shot */}
              {selectedShot && (
                <div className="absolute top-2.5 inset-x-2.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedShotId(null)}
                    className="min-h-[36px] px-3 rounded-lg bg-black/75 border border-[#F5EFF3]/20 text-xs font-medium text-[#F5EFF3] cursor-pointer"
                  >
                    Live-Bild
                  </button>
                  {scanMode !== 'receipt' && (
                    <button
                      type="button"
                      onClick={() => void toggleShotContrast(selectedShot.id)}
                      className={`min-h-[36px] px-3 rounded-lg bg-black/75 border text-xs font-medium cursor-pointer ${
                        selectedShot.enhanced
                          ? 'border-[#6EC494]/60 text-[#6EC494]'
                          : 'border-[#F5EFF3]/20 text-[#F5EFF3]'
                      }`}
                    >
                      {selectedShot.enhanced ? 'Kontrast: An' : 'Original'}
                    </button>
                  )}
                </div>
              )}

              {/* Subtle framing corners hugging the actual video frame + single stop toggle */}
              {!selectedShot && isRealPhoneDevice && cameraState === 'active' && (
                <>
                  <div className="pointer-events-none absolute inset-2.5">
                    <span className="absolute top-0 left-0 w-5 h-5 border-t-2 border-l-2 border-[#F5EFF3]/45 rounded-tl-sm" />
                    <span className="absolute top-0 right-0 w-5 h-5 border-t-2 border-r-2 border-[#F5EFF3]/45 rounded-tr-sm" />
                    <span className="absolute bottom-0 left-0 w-5 h-5 border-b-2 border-l-2 border-[#F5EFF3]/45 rounded-bl-sm" />
                    <span className="absolute bottom-0 right-0 w-5 h-5 border-b-2 border-r-2 border-[#F5EFF3]/45 rounded-br-sm" />
                  </div>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="absolute top-2.5 right-2.5 min-h-[34px] px-2.5 rounded-lg bg-black/65 border border-[#F5EFF3]/20 text-[11px] font-medium text-[#F5EFF3] cursor-pointer"
                  >
                    Kamera aus
                  </button>
                </>
              )}

              {!selectedShot && (!isRealPhoneDevice || cameraState !== 'active') && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center gap-3">
                  <div className="w-12 h-12 rounded-full bg-[#241B28] border border-[#F5EFF3]/12 flex items-center justify-center">
                    {!isRealPhoneDevice ? (
                      <Monitor className="w-5 h-5 text-[#DE6B9C]" />
                    ) : cameraState === 'starting' ? (
                      <Loader2 className="w-5 h-5 text-[#DE6B9C] animate-spin" />
                    ) : (
                      <Camera className="w-5 h-5 text-[#DE6B9C]" />
                    )}
                  </div>
                  <div className="space-y-1 max-w-[280px]">
                    <p className="text-sm font-medium text-[#F5EFF3]">
                      {!isRealPhoneDevice
                        ? 'Kamera nur auf dem Handy'
                        : cameraState === 'starting'
                          ? 'Kamera wird gestartet …'
                          : 'Bereit zum Scannen'}
                    </p>
                    <p className="text-xs text-[#A896A3] leading-relaxed">
                      {!isRealPhoneDevice
                        ? 'Lade Fotos oder PDF-eBons hoch. Am Handy: prüfe, ob „Desktop-Website“ aus ist.'
                        : !isSecure
                          ? 'Live-Vorschau benötigt HTTPS. Du kannst sofort die Systemkamera nutzen.'
                          : cameraHint ||
                            'Live-Vorschau starten oder direkt mit dem Auslöser unten fotografieren.'}
                    </p>
                  </div>
                  {!isRealPhoneDevice ? (
                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      className="min-h-[44px] px-4 rounded-xl bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      Foto oder PDF-eBon hochladen
                    </button>
                  ) : (
                    isSecure && cameraState !== 'starting' && (
                      <button
                        type="button"
                        onClick={() => void startCamera()}
                        className="min-h-[44px] px-4 rounded-xl bg-[#6D214F] hover:bg-[#82285f] border border-[#C94B82]/50 text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Camera className="w-4 h-4" />
                        {cameraState === 'unavailable' ? 'Live erneut starten' : 'Live-Vorschau starten'}
                      </button>
                    )
                  )}
                </div>
              )}

              {flashActive && <div className="pointer-events-none absolute inset-0 bg-white/60" />}
              </div>
            </div>

            {isRealPhoneDevice && (
              <input
                ref={nativeInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={(e) => {
                  const picked = e.target.files;
                  void handlePickedFiles(picked);
                  e.currentTarget.value = '';
                }}
              />
            )}

            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*,.pdf,application/pdf"
              multiple
              className="sr-only"
              onChange={(e) => {
                const picked = e.target.files;
                void handlePickedFiles(picked);
                e.currentTarget.value = '';
              }}
            />

            {/* Primary Shutter Bar sits directly beneath the viewfinder so it is always visible */}
            {isRealPhoneDevice ? (
              <div className="py-1.5 flex items-center justify-center gap-8">
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  aria-label="Foto oder PDF-eBon aus Dateien wählen"
                  className="w-12 h-12 rounded-full bg-[#1D1620] border border-[#F5EFF3]/15 hover:border-[#C94B82]/55 inline-flex items-center justify-center text-[#F5EFF3] active:scale-95 transition-transform cursor-pointer"
                >
                  <ImagePlus className="w-5 h-5 text-[#CFC1CB]" />
                </button>

                <button
                  type="button"
                  disabled={uploading || queue.length >= MAX_GUIDED_RECEIPT_SECTIONS}
                  onClick={() => void handleCaptureLiveFrame()}
                  aria-label={cameraState === 'active' ? 'Foto aufnehmen' : 'Handy-Kamera öffnen'}
                  className="w-16 h-16 rounded-full bg-[#F5EFF3] ring-4 ring-[#C94B82]/80 ring-offset-[3px] ring-offset-[#120F14] disabled:opacity-45 active:scale-95 transition-transform flex items-center justify-center cursor-pointer"
                >
                  <span className="w-[52px] h-[52px] rounded-full border-2 border-[#120F14]/15" />
                </button>

                <button
                  type="button"
                  onClick={() => nativeInputRef.current?.click()}
                  aria-label="Systemkamera öffnen"
                  className="w-12 h-12 rounded-full bg-[#1D1620] border border-[#F5EFF3]/15 hover:border-[#C94B82]/55 inline-flex items-center justify-center text-[#F5EFF3] active:scale-95 transition-transform cursor-pointer"
                >
                  <Camera className="w-5 h-5 text-[#CFC1CB]" />
                </button>
              </div>
            ) : (
              <div className="py-1 flex items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => galleryInputRef.current?.click()}
                  className="min-h-[44px] px-4 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/15 hover:border-[#C94B82]/55 text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4 text-[#DE6B9C]" />
                  Weitere Dateien wählen
                </button>
              </div>
            )}

            {/* Full-width thumbnail strip separated from the action button so thumbnails are never crushed */}
            {queue.length > 0 && (
              <div className="space-y-2.5">
                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-[#CFC1CB] tabular-nums">
                      {scanMode === 'receipt' && queue.length > 1
                        ? `${queue.length} Fotos → 1 Bon`
                        : `${queue.length} / ${MAX_GUIDED_RECEIPT_SECTIONS} Foto${queue.length === 1 ? '' : 's'}`}
                    </span>
                    {queue.length > 1 && !uploading && (
                      <button
                        type="button"
                        onClick={clearQueue}
                        className="text-[#A896A3] hover:text-[#F5B5B5] font-medium cursor-pointer"
                      >
                        Alle löschen
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5 overflow-x-auto pb-0.5">
                    {queue.map((shot, idx) => {
                      const active = selectedShotId === shot.id;
                      return (
                        <div key={shot.id} className="relative shrink-0 pt-1 pr-1">
                          <button
                            type="button"
                            onClick={() => setSelectedShotId(active ? null : shot.id)}
                            aria-label={`Foto ${idx + 1} ansehen`}
                            className={`relative block w-14 h-[72px] rounded-lg overflow-hidden bg-[#0A080C] border-2 transition-colors cursor-pointer ${
                              active ? 'border-[#C94B82]' : 'border-[#F5EFF3]/15'
                            }`}
                          >
                            <img
                              src={shot.previewUrl}
                              alt={`Foto ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute left-1 bottom-1 px-1 rounded bg-black/80 text-[10px] font-semibold text-[#F5EFF3] tabular-nums">
                              {idx + 1}
                            </span>
                          </button>
                          {!uploading && (
                            <button
                              type="button"
                              onClick={() => removeShot(shot.id)}
                              aria-label={`Foto ${idx + 1} entfernen`}
                              className="absolute top-0 right-0 w-6 h-6 rounded-full bg-[#161119] border border-[#F5EFF3]/35 inline-flex items-center justify-center text-[#F5EFF3] cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => void handleSendQueue()}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-65 text-sm font-semibold text-[#F5EFF3] inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {uploading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span className="tabular-nums truncate">
                        {ocrProgressText || `Lese ${queue.length} Foto${queue.length === 1 ? '' : 's'} aus …`}
                      </span>
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4 shrink-0" />
                      <span className="tabular-nums">
                        {scanMode === 'receipt'
                          ? `Kassenbon auslesen (${queue.length})`
                          : `Erkennen & prüfen (${queue.length})`}
                      </span>
                    </>
                  )}
                </button>

              </div>
            )}

            {feedback && !uploading && (
              <p
                role={feedback.tone === 'err' ? 'alert' : 'status'}
                className={`text-xs text-center px-3 py-2 rounded-lg bg-[#1D1620] border ${
                  feedback.tone === 'ok'
                    ? 'border-[#6EC494]/35 text-[#6EC494]'
                    : feedback.tone === 'err'
                      ? 'border-[#E66A6A]/40 text-[#F5B5B5]'
                      : 'border-[#F5EFF3]/12 text-[#CFC1CB]'
                }`}
              >
                {feedback.text}
              </p>
            )}

            {!reviewEntry && optInVisionPayload && onUploadScanFiles && (
              <div className="rounded-xl bg-[#241B28] border border-[#E4B45C]/35 p-2.5 flex items-center justify-between gap-2">
                <span className="text-[11px] text-[#CFC1CB] leading-snug">
                  Mit kompakter Bildgröße erneut an Server-KI senden?
                </span>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => void handleOptInServerVision()}
                  className="min-h-[36px] px-2.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] disabled:opacity-50 text-[11px] font-semibold text-[#F5EFF3] shrink-0 cursor-pointer"
                >
                  {uploading ? 'Sende …' : 'Mit Server-KI nachlesen'}
                </button>
              </div>
            )}

            {/* Quick secondary scanners neatly below the fold */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setBarcodeOpen(true)}
                className="min-h-[42px] px-3 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 hover:border-[#C94B82]/55 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ScanBarcode className="w-4 h-4 text-[#DE6B9C]" />
                Barcode
              </button>
              <button
                type="button"
                onClick={() => setApplianceOpen(true)}
                className="min-h-[42px] px-3 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 hover:border-[#C94B82]/55 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Wrench className="w-4 h-4 text-[#DE6B9C]" />
                Gerät scannen
              </button>
            </div>

            <div className="pt-2 flex flex-col items-center gap-2">
              <div className="w-full rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-[#6EC494] shrink-0" />
                      Digitaler eBon (PDF / Text)
                    </span>
                    <p className="text-[11px] text-[#A896A3] leading-snug">
                      In REWE, Edeka oder Lidl Plus als PDF speichern und hier laden.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <label className="min-h-[44px] px-3 rounded-lg bg-[#6D214F] hover:bg-[#82285f] border border-[#C94B82]/50 text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{mobileEbonBusy ? 'Lese …' : 'PDF laden'}</span>
                      <input
                        type="file"
                        accept=".pdf,application/pdf,.txt,.csv,text/plain"
                        disabled={mobileEbonBusy}
                        className="sr-only"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.currentTarget.value = '';
                          if (!f) return;
                          void handleMobilePdfFile(f);
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowMobileEbonInput((v) => !v)}
                      className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#CFC1CB] shrink-0"
                    >
                      {showMobileEbonInput ? 'Schließen' : 'Text'}
                    </button>
                  </div>
                </div>
                {showMobileEbonInput && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const raw = mobileEbonText.trim();
                      if (!raw || mobileEbonBusy) return;
                      setMobileEbonBusy(true);
                      try {
                        if (onUploadReceiptText) {
                          await onUploadReceiptText(raw, storeHint.trim());
                          setFeedback({
                            tone: 'ok',
                            text: 'eBon ausgelesen — liegt in deiner Mobile-Inbox.',
                          });
                        } else {
                          const parsed = parseGermanReceiptText(raw, {
                            hintStore: storeHint.trim(),
                            engine: 'deterministic_text',
                          });
                          const staged = buildStagedEntryFromParsedReceipt(parsed, todayIso);
                          onStageScan(staged, 'Digitaler eBon');
                          setReviewEntry(staged);
                          setFeedback({
                            tone: 'ok',
                            text: `${staged.items.length} Artikel (${staged.sourceLabel}) erkannt.`,
                          });
                        }
                        setMobileEbonText('');
                        setShowMobileEbonInput(false);
                      } catch (err) {
                        setFeedback({
                          tone: 'err',
                          text: err instanceof Error ? err.message : 'eBon konnte nicht ausgelesen werden.',
                        });
                      } finally {
                        setMobileEbonBusy(false);
                      }
                    }}
                    className="space-y-2"
                  >
                    <textarea
                      rows={4}
                      value={mobileEbonText}
                      onChange={(e) => setMobileEbonText(e.target.value)}
                      placeholder={'EDEKA SÜDBAYERN\nG&G Tomaten pass. 500g   0,89 B\nSUMME EUR   0,89'}
                      className="w-full rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 py-2 text-xs font-mono text-[#F5EFF3] placeholder:text-[#7F6E7B]"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <label className="min-h-[38px] px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#CFC1CB] inline-flex items-center gap-1.5 cursor-pointer">
                        <Upload className="w-3.5 h-3.5 text-[#DE6B9C]" />
                        <span>PDF / .txt laden</span>
                        <input
                          type="file"
                          accept=".pdf,application/pdf,.txt,.csv,text/plain"
                          disabled={mobileEbonBusy}
                          className="sr-only"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.currentTarget.value = '';
                            if (!f) return;
                            void handleMobilePdfFile(f);
                          }}
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={mobileEbonBusy || !mobileEbonText.trim()}
                        className="min-h-[38px] px-3.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] disabled:opacity-50 text-xs font-semibold text-[#F5EFF3]"
                      >
                        {mobileEbonBusy ? 'Prüfe …' : 'Bon zerlegen'}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Schnellerfassung Vorrat (Textliste) */}
              <div className="w-full rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5">
                      <Package className="w-3.5 h-3.5 text-[#DE6B9C] shrink-0" />
                      Schnellliste Vorrat &amp; Serien-Barcode
                    </span>
                    <p className="text-[11px] text-[#A896A3] truncate">
                      Mehrere Artikel per Barcode oder Kommaliste in Sekunden erfassen
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setBarcodeOpen(true)}
                      className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#C94B82]/45 text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5"
                    >
                      <ScanBarcode className="w-3.5 h-3.5 text-[#DE6B9C]" />
                      <span>Serien-EAN</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowQuickPantryInput((v) => !v)}
                      className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#CFC1CB] shrink-0"
                    >
                      {showQuickPantryInput ? 'Schließen' : 'Liste'}
                    </button>
                  </div>
                </div>
                {showQuickPantryInput && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const raw = quickPantryText.trim();
                      if (!raw || quickPantryBusy) return;
                      const items = parsePantryQuickListText(raw, inventory, offers);
                      if (items.length === 0) {
                        setFeedback({ tone: 'err', text: 'Bitte mindestens einen Artikel eingeben (z. B. „2x Hafermilch 1L, Passata“).' });
                        return;
                      }
                      setQuickPantryBusy(true);
                      try {
                        const entry = buildStagedProductScanEntry(
                          items,
                          storeHint.trim() ? `Vorrat · ${storeHint.trim()}` : 'Vorrat · Schnellerfassung',
                          todayIso
                        );
                        const staged = await stageEntrySafe(entry, 'Vorrat-Schnellliste');
                        setQuickPantryText('');
                        setShowQuickPantryInput(false);
                        setReviewEntry(staged);
                        setFeedback({
                          tone: 'ok',
                          text: `${staged.items.length} Artikel erkannt — kurz prüfen & übernehmen.`,
                        });
                      } catch (err) {
                        setFeedback({
                          tone: 'err',
                          text: err instanceof Error ? err.message : 'Schnellliste konnte nicht übernommen werden.',
                        });
                      } finally {
                        setQuickPantryBusy(false);
                      }
                    }}
                    className="space-y-2"
                  >
                    <textarea
                      rows={3}
                      value={quickPantryText}
                      onChange={(e) => setQuickPantryText(e.target.value)}
                      placeholder={'2x Vollmilch 1L, 500g Spaghetti, 1x Tomatenmark\noder einen Artikel pro Zeile'}
                      className="w-full rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 py-2 text-xs text-[#F5EFF3] placeholder:text-[#7F6E7B]"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={quickPantryBusy || !quickPantryText.trim()}
                        className="min-h-[40px] px-3.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] disabled:opacity-50 text-xs font-semibold text-[#F5EFF3]"
                      >
                        {quickPantryBusy ? 'Ordne zu …' : 'In Prüffenster übernehmen'}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              <details className="w-full rounded-xl bg-[#1D1620] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
                <summary className="text-xs text-[#A896A3] cursor-pointer select-none flex items-center justify-between min-h-[32px]">
                  <span>Markt optional vorgeben</span>
                  <span className="text-[#CFC1CB]">{storeHint || 'Automatisch'}</span>
                </summary>
                <div className="pt-2.5">
                  <label htmlFor="mobile-store-hint" className="sr-only">
                    Optionaler Markt
                  </label>
                  <select
                    id="mobile-store-hint"
                    value={storeHint}
                    onChange={(e) => setStoreHint(e.target.value)}
                    className="w-full h-11 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
                  >
                    <option value="">Automatisch erkennen</option>
                    {storeOptions.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </details>

              <details className="w-full rounded-xl bg-[#1D1620] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
                <summary className="text-xs text-[#A896A3] cursor-pointer select-none flex items-center justify-between min-h-[32px]">
                  <span className="inline-flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    Tipps für blaue &amp; lange Bons (Edeka / Netto)
                  </span>
                </summary>
                <ul className="pt-2 space-y-1.5 text-xs text-[#CFC1CB] leading-relaxed list-disc pl-4">
                  <li>
                    <span className="text-[#F5EFF3] font-medium">Kein Blitz, helles Tageslicht:</span> Blaues
                    Öko-Papier (Blue4est) spiegelt bei direktem Blitz und verblasst bei Kratzern.
                  </li>
                  <li>
                    <span className="text-[#F5EFF3] font-medium">Lange Bons aufteilen:</span> Lieber 2–3
                    überlappende Fotos statt den gesamten Streifen aus großer Entfernung zu knipsen.
                  </li>
                  <li>
                    <span className="text-[#F5EFF3] font-medium">Nur Artikel-Bon:</span> Keinen separaten
                    EC-/Kunden-Beleg fotografieren; Kopfzeile mit Logo im ersten Bild mit aufnehmen.
                  </li>
                  <li>
                    <span className="text-[#F5EFF3] font-medium">Tipp für Edeka:</span> Digitalen eBon als Text
                    oder Screenshot hochladen — wird direkt und besonders präzise übernommen.
                  </li>
                </ul>
              </details>

              {!serverMode && (
                <button
                  type="button"
                  onClick={handlePreviewDemoShot}
                  className="min-h-[44px] px-3 text-xs text-[#A896A3] hover:text-[#F5EFF3] inline-flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#DE6B9C]" />
                  Beispiel-Aufnahme automatisch testen
                </button>
              )}
            </div>
          </section>
        )}

        {tab === 'inventory' && (
          <section className="space-y-3" aria-label="Mobiler Vorrat">
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h1 className="font-serif text-2xl font-medium text-[#F5EFF3] leading-tight">Vorrat</h1>
                  <p className="text-xs text-[#A896A3] tabular-nums mt-0.5">
                    {inventory.length} Artikel
                    {urgentCount > 0 ? ` · ${urgentCount} kritisch` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {renderParitySection && (
                    <button
                      type="button"
                      onClick={() => setInvViewMode((m) => (m === 'quick' ? 'full' : 'quick'))}
                      className={`min-h-[44px] px-2.5 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors ${
                        invViewMode === 'full'
                          ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                          : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                      }`}
                    >
                      {invViewMode === 'full' ? 'Kompakt' : 'Vollansicht'}
                    </button>
                  )}
                  {onUpdateInventoryItems && invViewMode === 'quick' && (
                    <button
                      type="button"
                      onClick={() => setShowMobileAddInv((v) => !v)}
                      className="min-h-[44px] px-3 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Artikel
                    </button>
                  )}
                </div>
              </div>

              {invViewMode === 'quick' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setBarcodeOpen(true)}
                      className="min-h-[44px] px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
                    >
                      <ScanBarcode className="w-3.5 h-3.5 text-[#DE6B9C]" />
                      <span>Barcode</span>
                    </button>
                    {inventoryHistory && onUndoInventory && onRedoInventory && (
                      <InventoryHistoryControls
                        history={inventoryHistory}
                        onUndo={onUndoInventory}
                        onRedo={onRedoInventory}
                        onJumpToPast={onJumpInventoryPast}
                        onJumpToFuture={onJumpInventoryFuture}
                        onClearHistory={onClearInventoryHistory}
                        compact
                        align="left"
                      />
                    )}
                    <button
                      type="button"
                      aria-expanded={showMobileInvOptions}
                      onClick={() => setShowMobileInvOptions((v) => !v)}
                      className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${
                        showMobileInvOptions || invBulkMode
                          ? 'bg-[#6D214F]/40 border-[#C94B82] text-[#F5EFF3]'
                          : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                      }`}
                    >
                      <MoreHorizontal className="w-3.5 h-3.5 text-[#DE6B9C]" />
                      <span>Optionen</span>
                    </button>
                  </div>
                  {showMobileInvOptions && (
                    <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-2.5 flex items-center gap-1.5 flex-wrap">
                      {onListCatalog && onUploadCatalogPhoto && onDeleteCatalogEntry && (
                        <button
                          type="button"
                          onClick={() => setCatalogModalOpen(true)}
                          className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
                        >
                          <BookMarked className="w-3.5 h-3.5 text-[#DE6B9C]" />
                          <span>Katalog</span>
                        </button>
                      )}
                      {onEnrichInventoryImages && (
                        <button
                          type="button"
                          disabled={invEnrichBusy}
                          onClick={async () => {
                            setInvEnrichBusy(true);
                            try {
                              const msg = await onEnrichInventoryImages({ forceRefresh: true });
                              setInvFeedback(msg || 'Produktfotos neu geladen.');
                            } finally {
                              setInvEnrichBusy(false);
                            }
                          }}
                          className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          {invEnrichBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#DE6B9C]" />
                          ) : (
                            <ImageDown className="w-3.5 h-3.5 text-[#DE6B9C]" />
                          )}
                          <span>{invEnrichBusy ? 'Lade …' : 'Bilder neu laden'}</span>
                        </button>
                      )}
                      {onUpdateInventoryItems && (
                        <button
                          type="button"
                          aria-pressed={invBulkMode}
                          onClick={() => {
                            setInvBulkMode((v) => !v);
                            setInvSelectedIds({});
                            setConfirmMobileBulkDelete(false);
                          }}
                          className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium ${
                            invBulkMode
                              ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                              : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                          }`}
                        >
                          Auswahl
                        </button>
                      )}
                      {onChangeDisplay && (
                        <DisplayOptionsMenu
                          section="inventory"
                          display={effectiveDisplay}
                          onChangeDisplay={onChangeDisplay}
                        />
                      )}
                      {(onChangePhotoMode || onUpdatePreferences) && (
                        <select
                          aria-label="Foto-Modus im Vorrat"
                          value={activePhotoMode}
                          onChange={(e) => {
                            const next = e.target.value as PhotoMode;
                            if (onChangePhotoMode) onChangePhotoMode(next);
                            else onUpdatePreferences?.({ photoMode: next });
                          }}
                          className="min-h-[44px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#CFC1CB]"
                        >
                          <option value="all">Fotos + Studio</option>
                          <option value="real_only">Nur echte Fotos</option>
                          <option value="icons_only">Nur Symbole</option>
                        </select>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {invViewMode === 'full' && renderParitySection ? (
              <div className="pt-1">{renderParitySection('inventory_full')}</div>
            ) : (
              <>
                {externalPhotosBlocked && activePhotoMode === 'real_only' && (
                  <div className="rounded-xl bg-[#1D1620] border border-[#E4B45C]/35 px-3 py-2.5 text-xs space-y-2">
                    <p className="text-[#CFC1CB] leading-relaxed">
                      Externe Produktfoto-Suche ist im Lokal-Datenschutz pausiert — nutze lokale Studio-Fotos oder erlaube externe Fotos.
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {externalPhotosBlocked && onEnableExternalPhotosAndEnrich && (
                        <button
                          type="button"
                          disabled={invEnrichBusy}
                          onClick={async () => {
                            setInvEnrichBusy(true);
                            try {
                              const msg = await onEnableExternalPhotosAndEnrich('inventory');
                              setInvFeedback(msg || 'Externe Fotos aktiviert & geladen.');
                            } finally {
                              setInvEnrichBusy(false);
                            }
                          }}
                          className="min-h-[34px] px-2.5 rounded-lg bg-[#6D214F] text-[11px] font-semibold text-[#F5EFF3]"
                        >
                          Externe Fotos aktivieren &amp; laden
                        </button>
                      )}
                      {(onChangePhotoMode || onUpdatePreferences) && (
                        <button
                          type="button"
                          onClick={() => {
                            if (onChangePhotoMode) onChangePhotoMode('all');
                            else onUpdatePreferences?.({ photoMode: 'all' });
                          }}
                          className="min-h-[34px] px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-[11px] text-[#CFC1CB]"
                        >
                          Studio-Fotos zeigen
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {showMobileAddInv && onUpdateInventoryItems && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = addInvName.trim();
                      if (!clean) return;
                      const taggedName = applyPackagingTagToName(clean, addInvPkg);
                      const unitCheck = validateItemUnit(taggedName, addInvAmount.trim(), addInvCat);
                      if (unitCheck.severity === 'error') {
                        setAddInvFormError(unitCheck.message || 'Bitte eine passende Einheit wählen.');
                        return;
                      }
                      setAddInvFormError('');
                      const qty = Math.max(1, Number.parseInt(addInvQty, 10) || 1);
                      const days = Math.max(1, Number.parseInt(addInvDays, 10) || 14);
                      const expiresAt = computeExpiresAt(days, new Date(`${todayIso}T12:00:00Z`));
                      const parsedPrice = parseGermanFloat(addInvPrice, 0);
                      const baseItem: InventoryItem = {
                        id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                        name: taggedName,
                        quantity: qty,
                        amount: normalizeAmountWithFillTag(addInvAmount.trim()),
                        category: addInvCat,
                        status: statusFromExpiry(expiresAt, todayIso),
                        shelfLifeDays: days,
                        expiresAt,
                        store: addInvStore || undefined,
                        storageLocation: addInvLoc,
                        priceEur: parsedPrice > 0 ? Math.round(parsedPrice * 100) / 100 : undefined,
                        notes: addInvNotes.trim() || undefined,
                        scope: addInvScope,
                        iconKey: resolveIngredientIconKey(taggedName),
                        photoVerified: detectKnownBrands(taggedName).length === 0,
                        addedAt: todayIso,
                      };
                      const created = addInvStartOpen
                        ? openSealedPack(baseItem, todayIso, {
                            initialFillPercent: 100,
                            shelfLifeAfterOpenDays: mobileShelfSuggestion.afterOpenDays || 4,
                          })
                        : baseItem;
                      onUpdateInventoryItems((prev) => [created, ...prev]);
                      setAddInvName('');
                      setAddInvAmount('');
                      setAddInvPrice('');
                      setAddInvNotes('');
                      setAddInvStartOpen(false);
                      setAddInvQty('1');
                      setAddInvPkg('auto');
                      setAddInvDaysTouched(false);
                      setShowMobileAddInv(false);
                      setInvFeedback(`${created.name} zum Vorrat hinzugefügt.`);
                    }}
                    className="rounded-xl bg-[#1D1620] border border-[#C94B82]/40 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#F5EFF3]">Artikel erfassen</span>
                      <button
                        type="button"
                        onClick={() => setShowMobileAddInv(false)}
                        aria-label="Formular schließen"
                        className="text-[#A896A3] hover:text-[#F5EFF3]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <input
                      type="text"
                      required
                      value={addInvName}
                      onChange={(e) => setAddInvName(e.target.value)}
                      placeholder="Produktname (z. B. Hafermilch)"
                      className="w-full min-h-[42px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
                    />
                    <div className="grid grid-cols-4 gap-2">
                      <input
                        type="number"
                        min={1}
                        value={addInvQty}
                        onChange={(e) => setAddInvQty(e.target.value)}
                        placeholder="Anz."
                        aria-label="Anzahl"
                        className="min-h-[40px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
                      />
                      <input
                        type="text"
                        value={addInvAmount}
                        onChange={(e) => {
                          setAddInvAmount(e.target.value);
                          if (addInvFormError) setAddInvFormError('');
                        }}
                        placeholder="z. B. 500 g"
                        aria-label="Menge pro Packung"
                        className="col-span-2 min-h-[40px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        value={addInvPrice}
                        onChange={(e) => setAddInvPrice(e.target.value)}
                        placeholder="€ opt."
                        aria-label="Preis in Euro"
                        className="min-h-[40px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-sm text-[#F5EFF3] placeholder:text-[#A896A3] tabular-nums"
                      />
                    </div>
                    {(() => {
                      const trimmedName = addInvName.trim();
                      const liveCheck = trimmedName
                        ? validateItemUnit(trimmedName, addInvAmount.trim(), addInvCat)
                        : null;
                      const liveProfile = trimmedName
                        ? classifyUnitStandard(trimmedName, addInvCat)
                        : null;
                      const showHints =
                        addInvFormError ||
                        (liveCheck &&
                          (liveCheck.severity === 'error' ||
                            (!addInvAmount.trim() && liveProfile?.quickAmountPresets.length)));
                      if (!showHints) return null;
                      return (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          {(addInvFormError || liveCheck?.message) && (
                            <span
                              role={addInvFormError || liveCheck?.severity === 'error' ? 'alert' : 'status'}
                              className={
                                addInvFormError || liveCheck?.severity === 'error'
                                  ? 'w-full text-[#E66A6A]'
                                  : 'w-full text-[#A896A3]'
                              }
                            >
                              {addInvFormError || liveCheck?.message}
                            </span>
                          )}
                          {liveCheck?.suggestedAmount && (
                            <button
                              type="button"
                              onClick={() => {
                                setAddInvAmount(liveCheck.suggestedAmount ?? '');
                                setAddInvFormError('');
                              }}
                              className="min-h-[32px] rounded-lg border border-[#C94B82]/55 bg-[#6D214F]/40 px-2.5 py-1 text-[11px] font-medium text-[#F5EFF3]"
                            >
                              Korrigieren: {liveCheck.suggestedAmount}
                            </button>
                          )}
                          {liveProfile &&
                            liveProfile.family !== 'generic' &&
                            liveProfile.quickAmountPresets
                              .filter((p) => p !== liveCheck?.suggestedAmount)
                              .slice(0, 3)
                              .map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() => {
                                    setAddInvAmount(preset);
                                    setAddInvFormError('');
                                  }}
                                  className="min-h-[32px] rounded-lg border border-[#F5EFF3]/15 bg-[#241B28] px-2.5 py-1 text-[11px] text-[#CFC1CB]"
                                >
                                  {preset}
                                </button>
                              ))}
                        </div>
                      );
                    })()}
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={addInvCat}
                        onChange={(e) => setAddInvCat(e.target.value as InventoryCategory)}
                        aria-label="Kategorie"
                        className="min-h-[40px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                      >
                        {INVENTORY_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <select
                        value={addInvStore}
                        onChange={(e) => setAddInvStore(e.target.value)}
                        aria-label="Markt"
                        className="min-h-[40px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                      >
                        {storeOptions.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={addInvLoc}
                        onChange={(e) => setAddInvLoc(e.target.value as StorageLocation)}
                        aria-label="Lagerort"
                        className="min-h-[40px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                      >
                        {STORAGE_LOCATIONS.map((loc) => (
                          <option key={loc} value={loc}>
                            {loc}
                          </option>
                        ))}
                      </select>
                      <select
                        value={addInvPkg}
                        onChange={(e) => setAddInvPkg(e.target.value as PackagingKind)}
                        aria-label="Verpackung"
                        className="min-h-[40px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                      >
                        {PACKAGING_OPTIONS.map((pkg) => (
                          <option key={pkg.value} value={pkg.value}>
                            Verpackung: {pkg.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <input
                      type="text"
                      value={addInvNotes}
                      onChange={(e) => setAddInvNotes(e.target.value)}
                      placeholder="Optionale Notiz (z. B. Bio, geöffnet am …)"
                      aria-label="Notiz"
                      className="w-full min-h-[38px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] placeholder:text-[#A896A3]"
                    />
                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="inline-flex rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setAddInvScope('household')}
                          className={`px-2 py-1 rounded-md font-medium ${
                            addInvScope === 'household' ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#A896A3]'
                          }`}
                        >
                          Haushalt
                        </button>
                        <button
                          type="button"
                          onClick={() => setAddInvScope('private')}
                          className={`px-2 py-1 rounded-md font-medium ${
                            addInvScope === 'private' ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#A896A3]'
                          }`}
                        >
                          Privat
                        </button>
                      </div>
                      <button
                        type="button"
                        aria-pressed={addInvStartOpen}
                        onClick={() => setAddInvStartOpen((v) => !v)}
                        className={`min-h-[32px] px-2 rounded-lg border text-[11px] font-medium ${
                          addInvStartOpen
                            ? 'bg-[#6D214F]/40 border-[#C94B82] text-[#F5EFF3]'
                            : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#A896A3]'
                        }`}
                      >
                        {addInvStartOpen ? '✓ Angebrochen' : 'Ungeöffnet'}
                      </button>
                      <div className="flex items-center gap-1.5 ml-auto">
                        <label className="text-xs text-[#A896A3] shrink-0">Haltbar (T.):</label>
                        <input
                          type="number"
                          min={1}
                          max={1095}
                          value={addInvDays}
                          onChange={(e) => {
                            setAddInvDays(e.target.value);
                            setAddInvDaysTouched(true);
                          }}
                          className="w-16 min-h-[38px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                        />
                        <button
                          type="submit"
                          className="min-h-[38px] px-4 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3]"
                        >
                          Speichern
                        </button>
                      </div>
                    </div>
                    <p className="text-[11px] text-[#A896A3] flex items-center justify-between gap-2">
                      <span>Vorschlag: {mobileShelfSuggestion.reason}</span>
                      {addInvDaysTouched && (
                        <button
                          type="button"
                          onClick={() => {
                            setAddInvDays(String(mobileShelfSuggestion.shelfLifeDays));
                            setAddInvDaysTouched(false);
                          }}
                          className="text-[#DE6B9C] underline shrink-0"
                        >
                          Übernehmen
                        </button>
                      )}
                    </p>
                  </form>
                )}

                <div className="flex items-center gap-2">
                  <input
                    type="search"
                    value={invSearch}
                    onChange={(e) => setInvSearch(e.target.value)}
                    placeholder="Vorrat durchsuchen …"
                    aria-label="Vorrat durchsuchen"
                    className="flex-1 min-w-0 min-h-[42px] rounded-xl bg-[#1D1620] border border-[#F5EFF3]/12 px-3.5 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
                  />
                  <select
                    value={invSort}
                    onChange={(e) => setInvSort(e.target.value as 'urgency' | 'name' | 'quantity')}
                    aria-label="Vorrat sortieren"
                    className="min-h-[42px] rounded-xl bg-[#1D1620] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#CFC1CB] shrink-0"
                  >
                    <option value="urgency">Dringend</option>
                    <option value="name">Name</option>
                    <option value="quantity">Menge</option>
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <div className="flex-1 min-w-0 flex items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: 'Alle' },
                        { id: 'urgent', label: 'Bald fällig' },
                        { id: 'open', label: 'Angebrochen' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setInvFilter(opt.id)}
                        className={`${opt.id === 'all' ? 'px-3 shrink-0' : 'flex-1 px-2'} min-h-[44px] rounded-lg border text-xs font-medium text-center whitespace-nowrap transition-colors ${
                          invFilter === opt.id
                            ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                            : 'bg-[#1D1620] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    aria-expanded={showMobileInvFilters}
                    onClick={() => setShowMobileInvFilters((v) => !v)}
                    className={`min-h-[44px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 shrink-0 ${
                      showMobileInvFilters || invCatFilter !== 'Alle' || invLocFilter !== 'Alle' || invScopeFilter !== 'all'
                        ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                        : 'bg-[#1D1620] border-[#F5EFF3]/10 text-[#CFC1CB]'
                    }`}
                  >
                    <Filter className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    <span>Filter</span>
                  </button>
                </div>

                {showMobileInvFilters && (
                  <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-2.5 space-y-2">
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={invCatFilter}
                        onChange={(e) => setInvCatFilter(e.target.value)}
                        aria-label="Kategorie filtern"
                        className="min-h-[44px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 px-2.5 text-xs text-[#CFC1CB]"
                      >
                        <option value="Alle">Alle Kategorien</option>
                        {INVENTORY_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <select
                        value={invLocFilter}
                        onChange={(e) => setInvLocFilter(e.target.value)}
                        aria-label="Lagerort filtern"
                        className="min-h-[44px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 px-2.5 text-xs text-[#CFC1CB]"
                      >
                        <option value="Alle">Alle Lagerorte</option>
                        {STORAGE_LOCATIONS.map((loc) => (
                          <option key={loc} value={loc}>
                            {loc}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#161119] border border-[#F5EFF3]/10 p-1 text-xs">
                      {(
                        [
                          { id: 'all', label: 'Alle Bereiche' },
                          { id: 'household', label: 'Haushalt' },
                          { id: 'private', label: 'Privat' },
                        ] as const
                      ).map((sc) => (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => setInvScopeFilter(sc.id)}
                          className={`min-h-[38px] px-2 rounded-md font-medium whitespace-nowrap ${
                            invScopeFilter === sc.id ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#A896A3]'
                          }`}
                        >
                          {sc.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {invBulkMode && onUpdateInventoryItems && (
                  <div className="rounded-xl bg-[#241B28] border border-[#C94B82]/45 p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-semibold text-[#F5EFF3]">
                        {Object.values(invSelectedIds).filter(Boolean).length} ausgewählt
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const allChecked =
                            sortedInventory.length > 0 && sortedInventory.every((it) => invSelectedIds[it.id]);
                          if (allChecked) {
                            setInvSelectedIds({});
                          } else {
                            const next: Record<string, boolean> = {};
                            for (const it of sortedInventory) next[it.id] = true;
                            setInvSelectedIds(next);
                          }
                        }}
                        className="min-h-[32px] px-2.5 rounded-md bg-[#1D1620] border border-[#F5EFF3]/12 text-[#CFC1CB]"
                      >
                        Alle umschalten
                      </button>
                    </div>
                    {Object.values(invSelectedIds).some(Boolean) && (
                      <div className="flex items-center gap-2 flex-wrap">
                        <select
                          value={invBulkLoc}
                          onChange={(e) => setInvBulkLoc(e.target.value as StorageLocation)}
                          aria-label="Ziel-Lagerort"
                          className="flex-1 min-h-[36px] rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                        >
                          {STORAGE_LOCATIONS.map((loc) => (
                            <option key={loc} value={loc}>
                              {loc}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            const ids = new Set(
                              Object.entries(invSelectedIds)
                                .filter(([, v]) => v)
                                .map(([k]) => k)
                            );
                            onUpdateInventoryItems((prev) =>
                              prev.map((it) => (ids.has(it.id) ? { ...it, storageLocation: invBulkLoc } : it))
                            );
                            setInvFeedback(`${ids.size} Artikel nach ${invBulkLoc} verschoben.`);
                            setInvSelectedIds({});
                          }}
                          className="min-h-[36px] px-3 rounded-lg bg-[#6D214F] text-xs font-semibold text-[#F5EFF3]"
                        >
                          Verschieben
                        </button>
                        {confirmMobileBulkDelete ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                const ids = new Set(
                                  Object.entries(invSelectedIds)
                                    .filter(([, v]) => v)
                                    .map(([k]) => k)
                                );
                                onUpdateInventoryItems((prev) => prev.filter((it) => !ids.has(it.id)));
                                setInvFeedback(`${ids.size} Artikel entfernt.`);
                                setInvSelectedIds({});
                                setConfirmMobileBulkDelete(false);
                              }}
                              className="min-h-[36px] px-3 rounded-lg bg-[#E66A6A]/30 border border-[#E66A6A]/65 text-xs font-semibold text-[#F5EFF3]"
                            >
                              Wirklich ({Object.values(invSelectedIds).filter(Boolean).length})?
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmMobileBulkDelete(false)}
                              className="min-h-[36px] px-2.5 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/15 text-xs text-[#CFC1CB]"
                            >
                              Abbruch
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmMobileBulkDelete(true)}
                            className="min-h-[36px] px-3 rounded-lg bg-[#E66A6A]/20 border border-[#E66A6A]/45 text-xs font-semibold text-[#F5B5B5]"
                          >
                            Löschen
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {cookedComponents.length > 0 && (
                  <div className="rounded-xl bg-[#1D1620] border border-[#6EC494]/25 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#F5EFF3]">
                        Vorgekochte Reste ({cookedComponents.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setTab('more');
                          setMobileMorePage('calendar');
                          setActiveMoreSection(null);
                        }}
                        className="text-[11px] text-[#DE6B9C] hover:underline"
                      >
                        Alle verwalten
                      </button>
                    </div>
                    <div className="flex gap-2 overflow-x-auto pb-0.5">
                      {cookedComponents.slice(0, 6).map((comp) => (
                        <div
                          key={comp.id}
                          className="shrink-0 w-44 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 p-2 space-y-1 text-xs"
                        >
                          <p className="font-medium text-[#F5EFF3] truncate">{comp.name}</p>
                          <p className="text-[11px] text-[#A896A3] tabular-nums">
                            {comp.portionsRemaining} Port. · {comp.storage === 'freezer' ? 'Gefrierfach' : 'Kühlschrank'}
                          </p>
                          {onUpdateCookedComponent && (
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateCookedComponent(comp.id, {
                                  portionsRemaining: Math.max(0, comp.portionsRemaining - 1),
                                });
                                setInvFeedback(`${comp.name}: 1 Portion entnommen.`);
                              }}
                              className="w-full min-h-[30px] rounded-md bg-[#1D1620] border border-[#F5EFF3]/12 text-[11px] text-[#6EC494]"
                            >
                              −1 Port. entnehmen
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {invFeedback && (
                  <div
                    role="status"
                    className="rounded-lg bg-[#6EC494]/12 border border-[#6EC494]/35 px-3 py-2 text-xs text-[#6EC494] flex items-center justify-between gap-2"
                  >
                    <span className="min-w-0 flex-1">{invFeedback}</span>
                    <button
                      type="button"
                      onClick={() => setInvFeedback('')}
                      aria-label="Hinweis schließen"
                      className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {sortedInventory.length === 0 ? (
                  <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-center text-sm text-[#CFC1CB]">
                    Keine passenden Artikel gefunden.
                  </div>
                ) : (
                  <>
                  <ul className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07] overflow-hidden">
                    {sortedInventory.slice(0, mobileInvLimit).map((item) => {
                      const shelfStable = isShelfStableNonCriticalItem(item);
                      const m = computeStockMetrics(item);
                      const rawExpiry = formatExpiryLabel(m.effectiveExpiry, todayIso);
                      const expiry = shelfStable ? { ...rawExpiry, tone: 'stock' as const } : rawExpiry;
                      const checked = Boolean(invSelectedIds[item.id]);
                      const rowExpanded = expandedInvRowId === item.id;
                      return (
                        <li key={item.id}>
                          <SwipeRow
                            leftHint="−1 Verbraucht"
                            rightHint="Öffnen / Abziehen"
                            onSwipeLeft={onUpdateInventoryItems ? () => handleConsumeOneMobile(item) : undefined}
                            onSwipeRight={
                              onUpdateInventoryItems
                                ? () => setQuickOpenInvId((prev) => (prev === item.id ? null : item.id))
                                : undefined
                            }
                          >
                            <div className="px-3.5 py-3 space-y-2">
                              <div className="flex items-start gap-2.5">
                                {invBulkMode && (
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) =>
                                      setInvSelectedIds((prev) => ({ ...prev, [item.id]: e.target.checked }))
                                    }
                                    aria-label={`${item.name} auswählen`}
                                    className="mt-2 w-4 h-4 accent-[#C94B82] shrink-0"
                                  />
                                )}
                                {activePhotoMode !== 'icons_only' && (
                                  <ProductGlyph
                                    iconKey={item.iconKey}
                                    customImageDataUrl={item.customImageDataUrl}
                                    size="sm"
                                    label={item.name}
                                    amount={item.amount}
                                    packaging={(detectContainerKind(item.name, false) as PackagingKind | '') || undefined}
                                    category={item.category}
                                    storageLocation={item.storageLocation}
                                    zoomable
                                    onEditPhoto={
                                      onFetchPhotoCandidates || onUploadInventoryPhoto || onUpdateInventoryItems
                                        ? () => {
                                            setPhotoModalItemId(item.id);
                                            setPhotoSearchQ(item.name);
                                            setPhotoCandidates([]);
                                            if (onFetchPhotoCandidates) {
                                              setPhotoLoading(true);
                                              const pkg =
                                                (detectContainerKind(item.name, false) as PackagingKind | '') || 'auto';
                                              void onFetchPhotoCandidates(item.id, item.name, pkg, item.barcode)
                                                .then((cands) => setPhotoCandidates(cands))
                                                .finally(() => setPhotoLoading(false));
                                            }
                                          }
                                        : undefined
                                    }
                                  />
                                )}
                                <button
                                  type="button"
                                  onClick={() => setEditingInvId(item.id)}
                                  className="flex-1 min-w-0 min-h-[44px] text-left space-y-0.5"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <p className="text-sm font-medium text-[#F5EFF3] leading-snug line-clamp-2">
                                      {item.name}
                                    </p>
                                    {item.scope === 'private' && (
                                      <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-[#6D214F]/45 text-[#DE6B9C] border border-[#C94B82]/35">
                                        Privat
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-[#A896A3] leading-snug tabular-nums">
                                    <span className={m.hasOpened && !shelfStable ? 'text-[#E4B45C]' : undefined}>
                                      {effectiveDisplay.inventory.showStockBreakdown && m.compactLabel
                                        ? m.compactLabel
                                        : `${item.quantity} × ${item.amount || 'Stk.'}`}
                                    </span>
                                    {(() => {
                                      const gHint = formatGarlicHint(
                                        `${item.quantity} × ${item.amount || ''}`,
                                        item.name
                                      );
                                      return gHint ? <span className="text-[#A896A3]"> ({gHint})</span> : null;
                                    })()}{' '}
                                    ·{' '}
                                    <span
                                      className={
                                        shelfStable
                                          ? 'text-[#A896A3]'
                                          : expiry.tone === 'urgent'
                                            ? 'text-[#E66A6A] font-medium'
                                            : expiry.tone === 'soon'
                                              ? 'text-[#E4B45C]'
                                              : 'text-[#CFC1CB]'
                                      }
                                    >
                                      {expiry.text}
                                    </span>
                                    {effectiveDisplay.inventory.showLocation && item.storageLocation
                                      ? ` · ${item.storageLocation}`
                                      : ''}
                                    {effectiveDisplay.inventory.showStore && item.store ? ` · ${item.store}` : ''}
                                  </p>
                                  {m.hasOpened && (
                                    <p
                                      className={`text-[11px] tabular-nums ${
                                        shelfStable ? 'text-[#A896A3]' : 'text-[#DE6B9C]'
                                      }`}
                                    >
                                      {m.openCount} angebrochen · {m.sealedCount} ungeöffnet
                                    </p>
                                  )}
                                </button>
                              </div>

                              <div className="flex items-center justify-end gap-1.5">
                                {onUpdateInventoryItems && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleConsumeOneMobile(item)}
                                      aria-label={`${item.name} 1 Einheit verbrauchen`}
                                      title="−1 verbrauchen"
                                      className="min-w-[44px] min-h-[44px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 text-[#DE6B9C] hover:border-[#C94B82]/50 inline-flex items-center justify-center"
                                    >
                                      <Minus className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onUpdateInventoryItems((prev) =>
                                          prev.map((it) =>
                                            it.id === item.id ? addSealedPacks(it, 1, todayIso) ?? it : it
                                          )
                                        );
                                        setInvFeedback(`${item.name}: +1 Packung.`);
                                      }}
                                      aria-label={`${item.name} +1 hinzufügen`}
                                      title="+1 Packung"
                                      className="min-w-[44px] min-h-[44px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 text-[#6EC494] hover:border-[#6EC494]/50 inline-flex items-center justify-center"
                                    >
                                      <Plus className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setQuickOpenInvId((prev) => (prev === item.id ? null : item.id))
                                      }
                                      aria-expanded={quickOpenInvId === item.id}
                                      aria-label={`${item.name} öffnen oder Menge abziehen`}
                                      title="Öffnen oder Menge abziehen"
                                      className={`min-h-[44px] px-2.5 rounded-lg border inline-flex items-center justify-center gap-1 text-[11px] font-medium whitespace-nowrap ${
                                        quickOpenInvId === item.id || (m.hasOpened && !shelfStable)
                                          ? 'bg-[#241B28] border-[#E4B45C]/45 text-[#E4B45C]'
                                          : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                                      }`}
                                    >
                                      <PackageOpen className="w-3.5 h-3.5 shrink-0" />
                                      <span>Öffnen</span>
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  aria-expanded={rowExpanded}
                                  aria-label={`Weitere Aktionen für ${item.name}`}
                                  onClick={() =>
                                    setExpandedInvRowId((prev) => (prev === item.id ? null : item.id))
                                  }
                                  className={`min-w-[44px] min-h-[44px] rounded-lg border inline-flex items-center justify-center ${
                                    rowExpanded
                                      ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                                      : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#A896A3] hover:text-[#F5EFF3]'
                                  }`}
                                >
                                  <MoreHorizontal className="w-4 h-4" />
                                </button>
                              </div>
                              {rowExpanded && (
                                <div className="flex flex-wrap items-center gap-1.5 border-t border-[#F5EFF3]/[0.07] pt-2">
                                  {(onFetchPhotoCandidates || onUploadInventoryPhoto || onUpdateInventoryItems) && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setPhotoModalItemId(item.id);
                                        setPhotoSearchQ(item.name);
                                        setPhotoCandidates([]);
                                        if (onFetchPhotoCandidates) {
                                          setPhotoLoading(true);
                                          const pkg =
                                            (detectContainerKind(item.name, false) as PackagingKind | '') || 'auto';
                                          void onFetchPhotoCandidates(item.id, item.name, pkg, item.barcode)
                                            .then((cands) => setPhotoCandidates(cands))
                                            .finally(() => setPhotoLoading(false));
                                        }
                                      }}
                                      aria-label={`Foto für ${item.name} ändern`}
                                      className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5"
                                    >
                                      <Camera className="w-3.5 h-3.5 text-[#DE6B9C]" />
                                      <span>Foto</span>
                                    </button>
                                  )}
                                  {onUpdateInventoryItems && (
                                    <button
                                      type="button"
                                      onClick={() => setEditingInvId(item.id)}
                                      aria-label={`${item.name} bearbeiten`}
                                      className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                      <span>Details</span>
                                    </button>
                                  )}
                                  {(onUpsertStapleRule || onUpdateStapleRules) && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const existing = stapleRules.find((r) =>
                                          matchesWithSynonyms(r.name, item.name)
                                        );
                                        const group = inferStapleGroup(item.name, item.category);
                                        const payload = {
                                          id: existing?.id,
                                          name: existing?.name || item.name,
                                          minQuantity: existing?.minQuantity ?? 1,
                                          defaultAmount:
                                            existing?.defaultAmount || item.amount || '1 Packung',
                                          category: existing?.category || item.category,
                                          preferredStore: item.store,
                                          enabled: true,
                                          group: existing?.group || group,
                                          liked: existing ? !existing.liked : true,
                                          preferredVariant: item.name,
                                          buyStrategy:
                                            existing?.buyStrategy ?? inferDefaultBuyStrategy(group),
                                        };
                                        if (onUpsertStapleRule) {
                                          onUpsertStapleRule(payload);
                                        } else if (onUpdateStapleRules) {
                                          if (existing) {
                                            onUpdateStapleRules(
                                              stapleRules.map((r) =>
                                                r.id === existing.id ? { ...r, ...payload, id: existing.id } : r
                                              )
                                            );
                                          } else {
                                            onUpdateStapleRules([
                                              { ...payload, id: `staple-${Date.now().toString(36)}` },
                                              ...stapleRules,
                                            ]);
                                          }
                                        }
                                        setInvFeedback(
                                          existing?.liked
                                            ? `${item.name} aus Favoriten entfernt.`
                                            : `${item.name} als regelmäßigen Favorit gemerkt.`
                                        );
                                      }}
                                      aria-label={`${item.name} als Stammartikel merken`}
                                      className={`min-h-[44px] px-3 rounded-lg bg-[#241B28] border text-xs font-medium inline-flex items-center gap-1.5 ${
                                        stapleRuleByInvId.get(item.id)?.liked
                                          ? 'border-[#C94B82]/55 text-[#F092BA]'
                                          : 'border-[#F5EFF3]/10 text-[#CFC1CB] hover:border-[#C94B82]/50'
                                      }`}
                                    >
                                      <BookmarkPlus className="w-3.5 h-3.5" />
                                      <span>Merken</span>
                                    </button>
                                  )}
                                  {onAddShoppingItem && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onAddShoppingItem(item.name, item.store, {
                                          category: item.category,
                                        });
                                        setInvFeedback(`${item.name} auf die Einkaufsliste gesetzt.`);
                                      }}
                                      aria-label={`${item.name} auf Einkaufsliste setzen`}
                                      className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 text-xs font-medium text-[#6EC494] hover:border-[#6EC494]/50 inline-flex items-center gap-1.5"
                                    >
                                      <ShoppingCart className="w-3.5 h-3.5" />
                                      <span>Auf Liste</span>
                                    </button>
                                  )}
                                </div>
                              )}
                              {quickOpenInvId === item.id && onUpdateInventoryItems && (
                                <QuickOpenDeductBar
                                  item={item}
                                  todayIso={todayIso}
                                  onReplaceItem={(next) =>
                                    onUpdateInventoryItems((prev) =>
                                      prev.flatMap((it) => {
                                        if (it.id !== item.id) return [it];
                                        return next ? [next] : [];
                                      })
                                    )
                                  }
                                  onClose={() => setQuickOpenInvId(null)}
                                  onFeedback={(msg) => setInvFeedback(msg)}
                                />
                              )}
                            </div>
                          </SwipeRow>
                        </li>
                      );
                    })}
                  </ul>
                  {sortedInventory.length > mobileInvLimit && (
                    <div className="flex items-center justify-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setMobileInvLimit((n) => n + MOBILE_INV_PAGE_SIZE)}
                        className="min-h-[38px] px-4 rounded-xl bg-[#241B28] border border-[#F5EFF3]/15 text-xs font-medium text-[#F5EFF3]"
                      >
                        Weitere {Math.min(MOBILE_INV_PAGE_SIZE, sortedInventory.length - mobileInvLimit)} anzeigen
                      </button>
                      <button
                        type="button"
                        onClick={() => setMobileInvLimit(sortedInventory.length)}
                        className="min-h-[38px] px-3 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 text-xs text-[#A896A3]"
                      >
                        Alle ({sortedInventory.length})
                      </button>
                    </div>
                  )}
                  </>
                )}
              </>
            )}
          </section>
        )}

        {tab === 'shopping' && (
          <section className="space-y-4" aria-label="Einkauf & Wochenplan">
            <div className="flex items-center gap-1 rounded-xl bg-[#1D1620] p-1 border border-[#F5EFF3]/10">
              <button
                type="button"
                onClick={() => setShoppingSubTab('list')}
                className={`flex-1 min-h-[44px] px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  shoppingSubTab === 'list'
                    ? 'bg-[#6D214F] text-[#F5EFF3]'
                    : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                }`}
              >
                Liste ({openShopping.length})
              </button>
              <button
                type="button"
                onClick={() => setShoppingSubTab('offers')}
                className={`flex-1 min-h-[44px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                  shoppingSubTab === 'offers'
                    ? 'bg-[#6D214F] text-[#F5EFF3]'
                    : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                }`}
              >
                <Tag className="w-3.5 h-3.5 shrink-0" />
                Angebote ({filteredMobileOffers.length})
              </button>
              {(mealPlan || renderParitySection) && (
                <button
                  type="button"
                  onClick={() => setShoppingSubTab('planner')}
                  className={`flex-1 min-h-[44px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                    shoppingSubTab === 'planner'
                      ? 'bg-[#6D214F] text-[#F5EFF3]'
                      : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                  Planer
                </button>
              )}
            </div>

            {shoppingSubTab === 'planner' ? (
              <AppErrorBoundary sectionTitle="Wochenplan">
              {mealPlan ? (
                <div className="space-y-3">
                  <div className="space-y-3">
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[11px] font-medium text-[#DE6B9C] tabular-nums">
                            {formatPlanDateRangeLabel(mealPlan.days, todayIso, { compact: true })} · {mealPlan.days.length} Tage
                          </p>
                          <h1 className="font-serif text-2xl font-medium text-[#F5EFF3]">Wochenplan</h1>
                          <p className="text-xs text-[#A896A3] tabular-nums">
                            Einkauf{' '}
                            <span className="whitespace-nowrap text-[#6EC494] font-medium">
                              {formatEur(mealPlan.estimatedTotalEur)}
                            </span>
                            {mealPlan.planBudgetEur ? ` / ${formatEur(mealPlan.planBudgetEur)}` : ''}
                            {' · Vorrat gratis genutzt'}
                            {excludedRules.length > 0 ? ` · ${excludedRules.length} Ausschlüsse` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {mealPlanHistory && onUndoMealPlan && onRedoMealPlan && (
                            <MealPlanHistoryControls
                              history={mealPlanHistory}
                              onUndo={onUndoMealPlan}
                              onRedo={onRedoMealPlan}
                              onJumpToPast={onJumpMealPlanPast}
                              onJumpToFuture={onJumpMealPlanFuture}
                              onClearHistory={onClearMealPlanHistory}
                              compact
                              align="right"
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => setShowPlannerMoreActions((v) => !v)}
                            aria-expanded={showPlannerMoreActions}
                            aria-label="Weitere Plan-Aktionen"
                            className={`min-w-[44px] min-h-[44px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center justify-center whitespace-nowrap shrink-0 ${
                              showPlannerMoreActions
                                ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                                : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                            }`}
                          >
                            <MoreHorizontal className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 w-full max-w-full min-w-0">
                        {onApplyGuidedPlan && preferences && (
                          <button
                            type="button"
                            onClick={() => setShowMobileWizard((v) => !v)}
                            className={`flex-1 min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${
                              showMobileWizard
                                ? 'bg-[#C94B82] border-[#C94B82] text-[#F5EFF3]'
                                : 'bg-[#6D214F] border-[#C94B82]/60 text-[#F5EFF3]'
                            }`}
                          >
                            <Sparkles className="w-3.5 h-3.5 shrink-0" />
                            Plan-Assistent
                          </button>
                        )}
                        {onReplanWeek && (
                          <button
                            type="button"
                            onClick={() => onReplanWeek()}
                            className="min-h-[44px] px-3 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/12 text-xs font-medium text-[#CFC1CB] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                          >
                            <RefreshCw className="w-3.5 h-3.5 text-[#DE6B9C]" />
                            Neu
                          </button>
                        )}
                        {onReconcilePlannedShoppingList && (
                          <button
                            type="button"
                            onClick={() => {
                              onReconcilePlannedShoppingList();
                            }}
                            className="min-h-[44px] px-3 rounded-xl bg-[#1D1620] border border-[#6EC494]/45 text-xs font-medium text-[#6EC494] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                          >
                            <ShoppingCart className="w-3.5 h-3.5" />
                            Abgleichen
                          </button>
                        )}
                      </div>
                      {showPlannerMoreActions && (
                        <div className="flex flex-wrap items-center gap-1.5 w-full rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-2">
                          {shoppingCostSummary.byStore.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setShowPlannerBasketCompare((v) => {
                                  const next = !v;
                                  if (next) setMobilePlannerSection('shopping');
                                  return next;
                                });
                              }}
                              aria-expanded={showPlannerBasketCompare}
                              className={`min-h-[40px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                                showPlannerBasketCompare
                                  ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                                  : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                              }`}
                            >
                              <ArrowRightLeft className="w-3.5 h-3.5 text-[#6EC494]" />
                              Korbvergleich
                            </button>
                          )}
                          {onSyncPlanToCalendar && (
                            <button
                              type="button"
                              onClick={() => {
                                onSyncPlanToCalendar();
                                setFeedback({ tone: 'ok', text: 'Plan in den Küchenkalender eingetragen.' });
                              }}
                              className="min-h-[40px] px-2.5 rounded-lg bg-[#241B28] border border-[#6EC494]/40 text-xs font-medium text-[#6EC494] inline-flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <CalendarCheck2 className="w-3.5 h-3.5" />
                              In Kalender
                            </button>
                          )}
                          {(onUpdateFavoriteDishes || onGeneratePlanFromFavorites) && (
                            <button
                              type="button"
                              onClick={() => setShowFavoritesPanel((v) => !v)}
                              aria-expanded={showFavoritesPanel}
                              className={`min-h-[40px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                                showFavoritesPanel
                                  ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                  : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                              }`}
                            >
                              <Heart className="w-3.5 h-3.5 text-[#F092BA]" />
                              Meine Gerichte ({preferences?.favoriteDishes?.length ?? 0})
                            </button>
                          )}
                          {renderParitySection && (
                            <button
                              type="button"
                              onClick={() => {
                                setTab('more');
                                setActiveMoreSection('planner');
                              }}
                              className="min-h-[40px] px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] whitespace-nowrap"
                            >
                              Vollansicht
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {showFavoritesPanel && (
                      <div className="rounded-xl bg-[#1D1620] border border-[#C94B82]/40 p-3 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-[#F5EFF3]">
                              Meine Lieblingsgerichte &amp; Wunsch-Wochenplan
                            </p>
                            <p className="text-[11px] text-[#A896A3]">
                              Gerichte mit Zutaten sammeln und per Tipp automatisch auf 1–4 Wochen verteilen.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setShowFavoritesPanel(false)}
                            className="text-[11px] text-[#A896A3]"
                          >
                            Schließen
                          </button>
                        </div>

                        {onUpdateFavoriteDishes && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const cleanTitle = favTitleDraft.trim();
                              if (!cleanTitle) return;
                              const parsedIngs: CustomDishIngredient[] = favIngsDraft
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean)
                                .map((token) => {
                                  const m = token.match(/^(.+?)\s*\(([^)]+)\)$/);
                                  return m
                                    ? { name: m[1].trim(), amount: m[2].trim() }
                                    : { name: token };
                                });
                              const nextList: FavoriteDishEntry[] = [
                                ...(preferences?.favoriteDishes ?? []),
                                {
                                  id: `favdish-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                                  title: cleanTitle,
                                  isQuickOrFrozen: favQuickDraft,
                                  prepMinutes: favQuickDraft ? 12 : 30,
                                  ingredients: parsedIngs,
                                },
                              ];
                              onUpdateFavoriteDishes(nextList);
                              setFavTitleDraft('');
                              setFavIngsDraft('');
                              setFavQuickDraft(false);
                              setFeedback({ tone: 'ok', text: `„${cleanTitle}“ zu Meine Gerichte gespeichert.` });
                            }}
                            className="space-y-1.5"
                          >
                            <div className="flex gap-1.5">
                              <input
                                type="text"
                                value={favTitleDraft}
                                onChange={(e) => setFavTitleDraft(e.target.value)}
                                placeholder="Gericht, z. B. Spinatlasagne oder Tiefkühlpizza"
                                className="flex-1 min-w-0 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 px-2.5 text-xs text-[#F5EFF3]"
                              />
                              <button
                                type="submit"
                                className="h-9 px-3 rounded-lg bg-[#C94B82] text-xs font-semibold text-white shrink-0"
                              >
                                + Merken
                              </button>
                            </div>
                            <input
                              type="text"
                              value={favIngsDraft}
                              onChange={(e) => setFavIngsDraft(e.target.value)}
                              placeholder="Zutaten (kommagetrennt), z. B. Lasagneplatten, Spinat (400g), Käse"
                              className="w-full h-8 rounded-lg bg-[#161119] border border-[#F5EFF3]/12 px-2.5 text-[11px] text-[#F5EFF3]"
                            />
                            <label className="inline-flex items-center gap-1.5 text-[11px] text-[#CFC1CB]">
                              <input
                                type="checkbox"
                                checked={favQuickDraft}
                                onChange={(e) => setFavQuickDraft(e.target.checked)}
                                className="accent-[#C94B82]"
                              />
                              <span>Schnell / Tiefkühl (bevorzugt an Arbeitstagen)</span>
                            </label>
                          </form>
                        )}

                        {(preferences?.favoriteDishes?.length ?? 0) > 0 && (
                          <div className="space-y-1 max-h-40 overflow-y-auto">
                            {(preferences?.favoriteDishes ?? []).map((dish) => (
                              <div
                                key={dish.id}
                                className="rounded-lg bg-[#241B28] px-2.5 py-1.5 flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <p className="font-medium text-[#F5EFF3] truncate">
                                    {dish.title}
                                    {dish.isQuickOrFrozen && (
                                      <span className="ml-1.5 text-[10px] text-[#E4B45C]">· Schnell/TK</span>
                                    )}
                                  </p>
                                  {dish.ingredients && dish.ingredients.length > 0 && (
                                    <p className="text-[10px] text-[#A896A3] truncate">
                                      Zutaten: {dish.ingredients.map((i) => i.amount ? `${i.name} (${i.amount})` : i.name).join(', ')}
                                    </p>
                                  )}
                                </div>
                                {onUpdateFavoriteDishes && (
                                  <button
                                    type="button"
                                    aria-label={`${dish.title} entfernen`}
                                    onClick={() =>
                                      onUpdateFavoriteDishes(
                                        (preferences?.favoriteDishes ?? []).filter((f) => f.id !== dish.id)
                                      )
                                    }
                                    className="p-1 text-[#A896A3] hover:text-[#F5B5B5]"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        {onGeneratePlanFromFavorites && (
                          <div className="space-y-1.5 pt-1 border-t border-[#F5EFF3]/10">
                            <p className="text-[11px] font-medium text-[#CFC1CB]">
                              Plan automatisch aus Wunschliste füllen:
                            </p>
                            <div className="grid grid-cols-4 gap-1.5">
                              {[7, 14, 21, 28].map((daysCnt) => (
                                <button
                                  key={daysCnt}
                                  type="button"
                                  onClick={() => {
                                    onGeneratePlanFromFavorites(daysCnt);
                                    setShowFavoritesPanel(false);
                                    setFeedback({
                                      tone: 'ok',
                                      text: `${daysCnt / 7}-Wochen-Plan (${daysCnt} Tage) erstellt.`,
                                    });
                                  }}
                                  className="min-h-[34px] rounded-lg bg-[#241B28] border border-[#6EC494]/40 text-[11px] font-semibold text-[#6EC494]"
                                >
                                  {daysCnt / 7} Wo. ({daysCnt} T.)
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {swapSource && (
                      <div className="sticky top-2 z-20 rounded-xl bg-[#6D214F] border border-[#F092BA]/60 px-3 py-2 flex items-center justify-between gap-2 text-xs shadow-lg">
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">
                            ⇄ Tauschen: „{swapSource.title}“ ({swapSource.dayLabel})
                          </p>
                          <p className="text-[11px] text-[#F5EFF3]/85">
                            Tippe ein anderes Gericht (oder „Hierher tauschen“) an, um beide Tage zu tauschen.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSwapSource(null)}
                          className="min-h-[30px] px-2.5 rounded-lg bg-black/25 text-[11px] font-semibold text-white shrink-0"
                        >
                          Abbrechen
                        </button>
                      </div>
                    )}

                    {(mobileExpiryConflicts.length > 0 || mobileUrgentSchedulable.length > 0) && (() => {
                      const selectedUrgentIds = mobileUrgentSchedulable
                        .filter((item) => !mobileDeselectedUrgentIds[item.id])
                        .map((item) => item.id);
                      const allUrgentSelected =
                        mobileUrgentSchedulable.length > 0 &&
                        selectedUrgentIds.length === mobileUrgentSchedulable.length;
                      const visibleExpiry = mobileExpiryConflicts.length > 0;
                      const singleMobileExpiry =
                        mobileExpiryConflicts.length === 1 ? mobileExpiryConflicts[0]! : null;
                      const formatShortIso = (iso?: string) => {
                        if (!iso || iso.length < 10) return iso ?? '';
                        return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
                      };
                      return (
                        <div className={`rounded-xl bg-[#1D1620] border ${SEMANTIC_CATEGORIES.warning.borderClass} border-l-4 ${SEMANTIC_CATEGORIES.warning.leftAccentClass} p-3 space-y-2 text-xs`}>
                          {visibleExpiry && (
                            <div className="space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-start gap-2 min-w-0">
                                  <AlertTriangle className={`w-3.5 h-3.5 ${SEMANTIC_CATEGORIES.warning.textClass} shrink-0 mt-0.5`} />
                                  <div className="min-w-0">
                                    <p className="text-[#F5EFF3] font-medium leading-snug">
                                      {mobileExpiryConflicts.length}{' '}
                                      {mobileExpiryConflicts.length === 1 ? 'Artikel läuft' : 'Artikel laufen'} vor Kochtag ab
                                    </p>
                                    {!mobileCanAutoResolveExpiry && (
                                      <p className="text-[11px] text-[#A896A3] mt-0.5">
                                        Kein Tausch ohne geschlossenen Einkaufstag frei — einfrieren oder ausblenden.
                                      </p>
                                    )}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  aria-label="Ablauf-Hinweis ausblenden"
                                  onClick={() =>
                                    dismissMobileExpiryKeys(
                                      mobileExpiryConflicts.map((c) => `${c.itemId}::${c.expiresAt}`)
                                    )
                                  }
                                  className="min-w-[32px] min-h-[32px] rounded-md text-[#A896A3] inline-flex items-center justify-center shrink-0"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                {mobileCanAutoResolveExpiry && onAutoResolveExpiryConflicts && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const res = onAutoResolveExpiryConflicts();
                                      if (res && typeof res === 'object' && 'message' in res) {
                                        setFeedback({ tone: 'ok', text: res.message });
                                      }
                                    }}
                                    className={`flex-1 min-h-[38px] px-3 rounded-lg ${SEMANTIC_CATEGORIES.warning.badgeClass} text-[11px] font-medium`}
                                  >
                                    Alle vorziehen
                                  </button>
                                )}
                                {singleMobileExpiry && onFreezeExpiringItem && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onFreezeExpiringItem(singleMobileExpiry.itemId);
                                      setFeedback({
                                        tone: 'ok',
                                        text: `„${singleMobileExpiry.itemName}“ wurde ins Gefrierfach verschoben (+90 T.).`,
                                      });
                                    }}
                                    className={`flex-1 min-h-[38px] px-3 rounded-lg ${SEMANTIC_CATEGORIES.shopping.badgeClass} text-[11px] font-medium inline-flex items-center justify-center gap-1`}
                                  >
                                    <Snowflake className="w-3.5 h-3.5" />
                                    Einfrieren (+90 T.)
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setMobileShowExpiryDetails((v) => !v)}
                                  aria-expanded={mobileShowExpiryDetails}
                                  className="min-h-[38px] px-3 rounded-lg border border-[#F5EFF3]/12 text-[11px] text-[#CFC1CB]"
                                >
                                  {mobileShowExpiryDetails ? 'Weniger' : 'Details'}
                                </button>
                              </div>
                              {mobileShowExpiryDetails && (
                                <div className="space-y-1.5 pt-1 border-t border-[#F5EFF3]/[0.07]">
                                  {mobileExpiryConflicts.map((conflict) => {
                                    const canMoveEarlier =
                                      conflict.suggestedEarlierDayIndex !== undefined &&
                                      Boolean(conflict.suggestedEarlierSlotId) &&
                                      (!conflict.suggestedEarlierDateIso || conflict.suggestedEarlierDateIso >= todayIso) &&
                                      Boolean(onSwapMealSlots);
                                    return (
                                      <div
                                        key={`${conflict.itemId}-${conflict.plannedDateIso}-${conflict.slotId}`}
                                        className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] p-2.5 space-y-2"
                                      >
                                        <div className="min-w-0">
                                          <p className="text-[#F5EFF3] font-medium">{conflict.itemName}</p>
                                          <p className="text-[11px] text-[#CFC1CB] tabular-nums mt-0.5">
                                            Läuft am{' '}
                                            <span className={`font-medium ${SEMANTIC_CATEGORIES.warning.textClass}`}>
                                              {formatShortIso(conflict.expiresAt)}
                                            </span>{' '}
                                            ab · eingeplant am{' '}
                                            <span className="font-medium text-[#F5EFF3]">
                                              {formatShortIso(conflict.plannedDateIso)}
                                            </span>
                                          </p>
                                          <p className="text-[11px] text-[#A896A3] truncate">{conflict.slotTitle}</p>
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                          {canMoveEarlier && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                onSwapMealSlots!(
                                                  conflict.plannedDayIndex,
                                                  conflict.slotId,
                                                  conflict.suggestedEarlierDayIndex!,
                                                  conflict.suggestedEarlierSlotId!
                                                )
                                              }
                                              className={`flex-1 min-h-[38px] px-3 rounded-lg ${SEMANTIC_CATEGORIES.warning.badgeClass} text-[11px] font-medium`}
                                            >
                                              Vorziehen{conflict.suggestedEarlierDateIso ? ` (${formatShortIso(conflict.suggestedEarlierDateIso)})` : ''}
                                            </button>
                                          )}
                                          {onFreezeExpiringItem && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                onFreezeExpiringItem(conflict.itemId);
                                                setFeedback({
                                                  tone: 'ok',
                                                  text: `„${conflict.itemName}“ wurde ins Gefrierfach verschoben (+90 T.).`,
                                                });
                                              }}
                                              className={`flex-1 min-h-[38px] px-3 rounded-lg ${SEMANTIC_CATEGORIES.shopping.badgeClass} text-[11px] font-medium inline-flex items-center justify-center gap-1`}
                                            >
                                              <Snowflake className="w-3.5 h-3.5" />
                                              Einfrieren (+90 T.)
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}

                          {mobileUrgentSchedulable.length > 0 && (
                            <div className={visibleExpiry ? 'pt-2 border-t border-[#F5EFF3]/[0.07] space-y-2' : 'space-y-2'}>
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-start gap-2 min-w-0">
                                  <Sparkles className="w-3.5 h-3.5 text-[#DE6B9C] shrink-0 mt-0.5" />
                                  <div className="min-w-0">
                                    <p className="font-medium text-[#F5EFF3] leading-snug">
                                      {mobileUrgentSchedulable.length === 1
                                        ? `${mobileUrgentSchedulable[0]!.name} noch nicht im Plan`
                                        : `${mobileUrgentSchedulable.length} offene Vorräte noch nicht im Plan`}
                                    </p>
                                    {mobileUrgentSchedulable.length > 1 && !mobileShowUrgentSelect && (
                                      <p className="text-[11px] text-[#A896A3] truncate mt-0.5">
                                        {mobileUrgentSchedulable.slice(0, 3).map((i) => i.name).join(', ')}
                                        {mobileUrgentSchedulable.length > 3 ? ` (+${mobileUrgentSchedulable.length - 3})` : ''}
                                      </p>
                                    )}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  aria-label="Hinweis ausblenden"
                                  onClick={() => {
                                    setMobileDismissedUrgentIds((prev) => {
                                      const next = { ...prev };
                                      for (const item of mobileUrgentSchedulable) {
                                        next[item.id] = true;
                                      }
                                      return next;
                                    });
                                  }}
                                  className="min-w-[32px] min-h-[32px] rounded-md text-[#A896A3] inline-flex items-center justify-center shrink-0"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              <div className="flex items-center gap-2">
                                {onReplanWeek && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onReplanWeek(
                                        selectedUrgentIds.length > 0
                                          ? { mustIncludePantryIds: selectedUrgentIds }
                                          : undefined
                                      );
                                      setMobileDismissedUrgentIds({});
                                      setMobileDeselectedUrgentIds({});
                                      setMobileShowUrgentSelect(false);
                                    }}
                                    className="flex-1 min-h-[40px] px-3 rounded-lg bg-[#241B28] border border-[#C94B82]/45 text-xs font-medium text-[#F5EFF3] inline-flex items-center justify-center gap-1.5"
                                  >
                                    <RefreshCw className="w-3.5 h-3.5 text-[#DE6B9C]" />
                                    {mobileUrgentSchedulable.length > 1 && selectedUrgentIds.length > 0
                                      ? `Einplanen (${selectedUrgentIds.length})`
                                      : 'Einplanen'}
                                  </button>
                                )}
                                {mobileUrgentSchedulable.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => setMobileShowUrgentSelect((v) => !v)}
                                    aria-expanded={mobileShowUrgentSelect}
                                    className="min-h-[40px] px-3 rounded-lg border border-[#F5EFF3]/12 text-[11px] text-[#CFC1CB]"
                                  >
                                    {mobileShowUrgentSelect ? 'Weniger' : 'Auswählen'}
                                  </button>
                                )}
                              </div>
                              {mobileShowUrgentSelect && mobileUrgentSchedulable.length > 1 && (
                                <div className="flex flex-wrap gap-1.5 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (allUrgentSelected) {
                                        const next: Record<string, boolean> = {};
                                        for (const item of mobileUrgentSchedulable) next[item.id] = true;
                                        setMobileDeselectedUrgentIds(next);
                                      } else {
                                        setMobileDeselectedUrgentIds({});
                                      }
                                    }}
                                    className="min-h-[34px] px-2.5 rounded-lg border border-[#F5EFF3]/12 bg-[#18121B] text-[11px] text-[#CFC1CB]"
                                  >
                                    {allUrgentSelected ? 'Alle abwählen' : 'Alle auswählen'}
                                  </button>
                                  {mobileUrgentSchedulable.map((item) => {
                                    const isSelected = !mobileDeselectedUrgentIds[item.id];
                                    const isCritical = isItemCriticalFood(item);
                                    const isOpen = !isShelfStableNonCriticalItem(item) && (item.stock?.openUnits?.length ?? 0) > 0;
                                    return (
                                      <button
                                        key={item.id}
                                        type="button"
                                        aria-pressed={isSelected}
                                        onClick={() =>
                                          setMobileDeselectedUrgentIds((prev) => ({
                                            ...prev,
                                            [item.id]: isSelected,
                                          }))
                                        }
                                        className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 ${
                                          isSelected
                                            ? 'bg-[#6D214F]/45 border-[#C94B82]/60 text-[#F5EFF3]'
                                            : 'bg-[#18121B] border-[#F5EFF3]/10 text-[#A896A3]'
                                        }`}
                                      >
                                        {isSelected && <Check className="w-3 h-3 text-[#DE6B9C]" />}
                                        <span>{item.name}</span>
                                        <span className="text-[10px] text-[#A896A3]">
                                          {isCritical ? 'kritisch' : isOpen ? 'offen' : 'bald'}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {mobileDeduplicatedInfoOnlyNames.length > 0 && (
                      <details className="px-1 text-[11px] text-[#A896A3]">
                        <summary className="cursor-pointer select-none py-1 list-inside">
                          {mobileDeduplicatedInfoOnlyNames.length} offene Reste / Garnituren ohne direktes Hauptrezept
                        </summary>
                        <p className="mt-1 pl-4 text-[#CFC1CB]">
                          {mobileDeduplicatedInfoOnlyNames.join(', ')}
                          <span className="text-[#A896A3]"> — ideal als Topping, Dip oder Beilage; keine manuelle Einplanung nötig.</span>
                        </p>
                      </details>
                    )}

                    {showMobileWizard && onApplyGuidedPlan && preferences && mealPlan && (
                      <Suspense
                        fallback={
                          <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 text-xs text-[#CFC1CB]">
                            Plan-Assistent wird geladen …
                          </div>
                        }
                      >
                        <GuidedWeekPlanWizard
                          todayIso={todayIso}
                          currentPlan={mealPlan}
                          weeklyTargetEur={mealPlan.planBudgetEur ?? 45}
                          inventory={inventory}
                          offers={offers}
                          preferences={preferences}
                          excludedRules={excludedRules}
                          calendarDays={calendarDays}
                          cookedComponents={cookedComponents}
                          stapleRules={stapleRules}
                          equipment={equipment}
                          onGenerateAndApply={(nextPlan, opts) => {
                            onApplyGuidedPlan(nextPlan, opts);
                            setShowMobileWizard(false);
                            setFeedback({
                              tone: 'ok',
                              text: `${nextPlan.days.length}-Tage-Plan erstellt${opts.syncToCalendar ? ' & im Kalender gespeichert' : ''}.`,
                            });
                          }}
                          onUpdateStorePlace={onUpdateStorePlace}
                        />
                      </Suspense>
                    )}

                    {(() => {
                      const plannedItems = mealPlan.plannedShoppingList ?? [];
                      const skippedKeys = mealPlan.skippedBuyKeys ?? [];
                      const fallbackStore = storeOptions[0] ?? 'Beliebig';
                      const effectiveOverrides = {
                        ...(mealPlan.offerOverrides ?? {}),
                        ...mobileStagedOfferOverrides,
                      };
                      const shoppingTrips: PlannedShoppingTrip[] = mealPlan.shoppingTrips ?? [];
                      const activeSchedule: ShoppingScheduleConfig =
                        mealPlan.shoppingSchedule ??
                        preferences?.shoppingSchedule ?? {
                          mode: 'auto_fresh',
                          preferredWeekdays: ['1', '4'],
                          customTripDates: [],
                        };
                      const activeTripFilter =
                        mobileTripFilter !== 'all' &&
                        shoppingTrips.some((t) => t.id === mobileTripFilter)
                          ? mobileTripFilter
                          : 'all';
                      const activeTripMeta =
                        activeTripFilter === 'all'
                          ? undefined
                          : shoppingTrips.find((t) => t.id === activeTripFilter);
                      const visiblePlannedItems =
                        activeTripFilter === 'all'
                          ? plannedItems
                          : plannedItems.filter(
                              (entry) =>
                                entry.plannedTripId === activeTripFilter ||
                                (activeTripMeta && entry.plannedBuyDate === activeTripMeta.dateIso)
                            );
                      const planFirstIso = mealPlan.days[0]?.dateIso;
                      const planLastIso = mealPlan.days[mealPlan.days.length - 1]?.dateIso;
                      const minMobileTripDate = planFirstIso
                        ? addDaysIso(planFirstIso, -2)
                        : undefined;
                      const maxMobileTripDate = planLastIso;
                      const moveMobileTripDate = (oldDateIso: string, newDateIso: string) => {
                        if (!onUpdateShoppingSchedule || !/^\d{4}-\d{2}-\d{2}$/.test(newDateIso)) return;
                        const updated = Array.from(
                          new Set(shoppingTrips.map((t) => (t.dateIso === oldDateIso ? newDateIso : t.dateIso)))
                        ).sort();
                        onUpdateShoppingSchedule({
                          ...activeSchedule,
                          mode: 'custom_days',
                          customTripDates: updated,
                        });
                      };
                      const resolveEntryOverride = (entry: PlannedShoppingItem) =>
                        effectiveOverrides[entry.key] ??
                        (entry.baseKey ? effectiveOverrides[entry.baseKey] : undefined);
                      const pendingCounts = countPlannedItemsPendingForShopping(
                        visiblePlannedItems,
                        shoppingList,
                        effectiveOverrides
                      );
                      const isMobileFav = (name: string) =>
                        (preferences?.preferredFoods ?? []).some((f) => matchesWithSynonyms(f, name)) ||
                        stapleRules.some((r) => r.liked && matchesWithSynonyms(r.name, name));
                      const stagedEntries = Object.entries(mobileStagedPlanActions);
                      const stagedFavNames = Object.values(mobileStagedFavorites);
                      const stagedWatchList = Object.values(mobileStagedWatchItems);
                      const stagedOfferCount = Object.keys(mobileStagedOfferOverrides).length;
                      const hasStaged =
                        stagedEntries.length > 0 ||
                        stagedFavNames.length > 0 ||
                        stagedWatchList.length > 0 ||
                        stagedOfferCount > 0;
                      const needsRework = stagedEntries.some(
                        ([, a]) => a === 'exclude_always' || a === 'snooze' || a === 'have'
                      );
                      const buildMobilePlannedNote = (entry: PlannedShoppingItem) => {
                        const qtyVal = entry.quantity ?? 1;
                        const qtyPrefix = qtyVal > 1 ? `${qtyVal}× · ` : '';
                        const needPrefix = entry.totalNeededLabel ? `Bedarf ${entry.totalNeededLabel} · ` : '';
                        const mealsNote = entry.usedInMeals.slice(0, 3).join(', ');
                        const body = `${qtyPrefix}${needPrefix}${mealsNote}`.trim();
                        const cleanBuy = entry.plannedBuyLabel
                          ? entry.plannedBuyLabel.replace(/^Einkauf\s+/i, '').trim()
                          : '';
                        const buyTag = cleanBuy ? ` · Einkauf ${cleanBuy}` : '';
                        return body ? `Wochenplan${buyTag} (${body})` : `Wochenplan${buyTag}`;
                      };
                      const toggleMobileRowAction = (key: string, action: PlannedShoppingRowAction) => {
                        setMobileStagedPlanActions((prev) => {
                          if (prev[key] === action) {
                            const next = { ...prev };
                            delete next[key];
                            return next;
                          }
                          return { ...prev, [key]: action };
                        });
                        setMobileOpenOtherKey(null);
                      };
                      const applyMobileUpdates = () => {
                        if (!hasStaged) return;
                        if (onApplyPlannedShoppingUpdates) {
                          onApplyPlannedShoppingUpdates({
                            actions: mobileStagedPlanActions,
                            favoritesToToggle: stagedFavNames,
                            offerOverridesPatch:
                              stagedOfferCount > 0 ? mobileStagedOfferOverrides : undefined,
                            stapleWatchItems: stagedWatchList,
                            reworkPlan: needsRework,
                          });
                        } else {
                          for (const [key, act] of stagedEntries) {
                            const item = plannedItems.find((i) => i.key === key);
                            if (!item) continue;
                            if (act === 'add' && onAddShoppingItem) {
                              const cleanedProd = cleanOfferDisplayName(item.productLabel || item.name);
                              if (
                                matchPlannedItemToShoppingList(item, shoppingList, cleanedProd)
                                  .status === 'exact'
                              ) {
                                continue;
                              }
                              onAddShoppingItem(cleanedProd, item.store || fallbackStore, {
                                offerStore: item.isOffer ? item.store : undefined,
                                offerProduct: item.productLabel ? cleanedProd : undefined,
                                offerPrice: item.priceEur,
                                note: buildMobilePlannedNote(item),
                                plannedBuyDate: item.plannedBuyDate,
                                plannedBuyLabel: item.plannedBuyLabel,
                              });
                            } else if (act === 'exclude_always' && onAddExclusion) {
                              onAddExclusion({ itemName: item.name, mode: 'never' });
                            }
                          }
                        }
                        setMobileStagedPlanActions({});
                        setMobileStagedFavorites({});
                        setMobileStagedWatchItems({});
                        setMobileStagedOfferOverrides({});
                        setMobileOpenOtherKey(null);
                        setMobileOfferPickerKey(null);
                        setFeedback({
                          tone: 'ok',
                          text: needsRework
                            ? 'Einkaufsliste aktualisiert & Wochenplan neu berechnet.'
                            : 'Einkaufsliste aktualisiert.',
                        });
                      };

                      const addTripItemsToMobileList = (trip: PlannedShoppingTrip) => {
                        if (!onAddShoppingItem) return;
                        const items = plannedItems.filter(
                          (it) => it.plannedTripId === trip.id || it.plannedBuyDate === trip.dateIso
                        );
                        let added = 0;
                        for (const entry of items) {
                          const staged = mobileStagedPlanActions[entry.key];
                          if (
                            staged === 'skip_once' ||
                            staged === 'exclude_always' ||
                            staged === 'snooze' ||
                            staged === 'have'
                          ) {
                            continue;
                          }
                          const ov = resolveEntryOverride(entry);
                          const targetProd = cleanOfferDisplayName(
                            ov?.productLabel || entry.productLabel || entry.name
                          );
                          if (
                            matchPlannedItemToShoppingList(entry, shoppingList, targetProd)
                              .status === 'exact'
                          ) {
                            continue;
                          }
                          onAddShoppingItem(targetProd, ov?.store || entry.store || fallbackStore, {
                            offerStore: (ov ? ov.isOffer : entry.isOffer)
                              ? ov?.store || entry.store
                              : undefined,
                            offerProduct: ov?.productLabel || entry.productLabel ? targetProd : undefined,
                            offerPrice: ov?.priceEur ?? entry.priceEur,
                            note: buildMobilePlannedNote(entry),
                            plannedBuyDate: entry.plannedBuyDate,
                            plannedBuyLabel: entry.plannedBuyLabel,
                          });
                          added += 1;
                        }
                        setFeedback({
                          tone: 'ok',
                          text:
                            added > 0
                              ? `${added} Artikel für Einkauf ${trip.dayLabel} auf Liste gesetzt.`
                              : `Einkauf ${trip.dayLabel} ist bereits vollständig auf der Liste.`,
                        });
                      };

                      return (
                        <div className="space-y-3">
                          {mobilePlanImpactReport && (
                            <PlanImpactReport
                              id="mobile-plan-report"
                              report={mobilePlanImpactReport}
                              selectedDayIso={effectiveMobileSelectedDayIso}
                              expanded={mobilePlanReportExpanded}
                              onToggleExpanded={() => setMobilePlanReportExpanded((v) => !v)}
                              onSelectDay={(dateIso) => {
                                setMobileSelectedDayIso(dateIso);
                                setMobilePlannerSection('days');
                                setMobilePlannerViewMode('focus');
                              }}
                              compact
                            />
                          )}
                          <div
                            role="tablist"
                            aria-label="Wochenplan Bereich"
                            className="grid grid-cols-2 gap-1 rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-1 tabular-nums"
                          >
                            <button
                              type="button"
                              role="tab"
                              aria-selected={mobilePlannerSection === 'days'}
                              onClick={() => setMobilePlannerSection('days')}
                              className={`min-h-[44px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                                mobilePlannerSection === 'days'
                                  ? 'bg-[#6D214F] text-[#F5EFF3]'
                                  : 'text-[#CFC1CB]'
                              }`}
                            >
                              <span>Tagesplan ({mealPlan.days.length} T.)</span>
                            </button>
                            <button
                              type="button"
                              role="tab"
                              aria-selected={mobilePlannerSection === 'shopping'}
                              onClick={() => setMobilePlannerSection('shopping')}
                              className={`min-h-[44px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                                mobilePlannerSection === 'shopping'
                                  ? 'bg-[#6D214F] text-[#F5EFF3]'
                                  : 'text-[#CFC1CB]'
                              }`}
                            >
                              <span>Einkauf &amp; Wache ({plannedItems.length})</span>
                            </button>
                          </div>

                          {mobilePlannerSection === 'days' && pendingCounts.pendingNewCount > 0 && (
                            <button
                              type="button"
                              onClick={() => setMobilePlannerSection('shopping')}
                              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 flex items-center justify-between gap-2 text-xs text-left"
                            >
                              <span className="text-[#CFC1CB] tabular-nums">
                                <strong className="text-[#DE6B9C] font-semibold">
                                  {pendingCounts.pendingNewCount} geplante Zutaten
                                </strong>{' '}
                                noch nicht auf der Liste ({formatEur(mealPlan.estimatedTotalEur)})
                              </span>
                              <span className="text-[#6EC494] font-semibold whitespace-nowrap shrink-0">
                                Einkauf prüfen →
                              </span>
                            </button>
                          )}

                          {mobilePlannerSection === 'shopping' && (
                            <div className="space-y-3">
                          {(shoppingTrips.length > 0 || (plannedItems.length > 0 && onUpdateShoppingSchedule)) && (
                            <div className="rounded-xl bg-[#1D1620] border border-[#90C2F0]/25 p-3 space-y-2.5 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5">
                                    <ShoppingCart className="w-3.5 h-3.5 text-[#90C2F0]" />
                                    Einkaufstage ({shoppingTrips.length})
                                  </p>
                                  <p className="text-[10px] text-[#A896A3]">
                                    Frische Zutaten werden zeitnah vor dem Kochtag gekauft.
                                  </p>
                                </div>
                                {onUpdateShoppingSchedule && (
                                  <div className="flex flex-wrap items-center gap-1">
                                    <div className="inline-flex rounded-lg bg-[#140F17] border border-[#F5EFF3]/10 p-0.5 text-[10px]">
                                      {(
                                        [
                                          ['auto_fresh', 'Auto'],
                                          ['twice_weekly', '2×/Wo'],
                                          ['weekly_once', '1×/Wo'],
                                          ['custom_days', 'Eigene'],
                                        ] as Array<[ShoppingCadenceMode, string]>
                                      ).map(([mode, lbl]) => (
                                        <button
                                          key={mode}
                                          type="button"
                                          onClick={() =>
                                            onUpdateShoppingSchedule({
                                              ...activeSchedule,
                                              mode,
                                              customTripDates: undefined,
                                            })
                                          }
                                          className={`px-2 py-1 rounded font-medium ${
                                            activeSchedule.mode === mode
                                              ? 'bg-[#6D214F] text-[#F5EFF3]'
                                              : 'text-[#A896A3]'
                                          }`}
                                        >
                                          {lbl}
                                        </button>
                                      ))}
                                    </div>
                                    {(activeSchedule.customTripDates?.length ?? 0) > 0 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onUpdateShoppingSchedule({
                                            ...activeSchedule,
                                            mode: 'auto_fresh',
                                            customTripDates: undefined,
                                          })
                                        }
                                        className="px-2 py-1 rounded border border-[#F5EFF3]/15 text-[10px] text-[#A896A3]"
                                      >
                                        Reset
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>

                              {shoppingTrips.length > 0 && (
                                <div className="rounded-lg bg-[#140F17] border border-[#F5EFF3]/[0.08] overflow-hidden divide-y divide-[#F5EFF3]/[0.08]">
                                  {shoppingTrips.map((trip, tripIdx) => {
                                    const isTripSelected = activeTripFilter === trip.id;
                                    return (
                                      <div
                                        key={trip.id}
                                        className={`p-2.5 space-y-1.5 transition-colors ${
                                          isTripSelected ? 'bg-[#2B1D2C]/55' : ''
                                        }`}
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setMobileTripFilter((prev) => (prev === trip.id ? 'all' : trip.id))
                                            }
                                            className="min-w-0 flex-1 text-left"
                                          >
                                            <p className="font-semibold text-[#F5EFF3]">
                                              Einkauf {tripIdx + 1} ·{' '}
                                              <span className="text-[#90C2F0]">{trip.dayLabel}</span>
                                              {trip.stores.length > 0 && (
                                                <span className="text-[#A896A3] font-normal">
                                                  {' '}
                                                  · {trip.stores.join(', ')}
                                                </span>
                                              )}
                                            </p>
                                            <p className="text-[10px] text-[#CFC1CB] tabular-nums">
                                              {trip.itemKeys.length} Art. ({trip.freshCount} frisch
                                              {trip.pantryCount > 0 ? `, ${trip.pantryCount} Vorrat/TK` : ''}) ·{' '}
                                              {trip.reason}
                                            </p>
                                          </button>
                                          <div className="text-right shrink-0 space-y-1">
                                            <span className="block text-[11px] font-semibold text-[#6EC494] tabular-nums">
                                              {formatEur(trip.estimatedEur)}
                                            </span>
                                            {onAddShoppingItem && trip.itemKeys.length > 0 && (
                                              <button
                                                type="button"
                                                onClick={() => addTripItemsToMobileList(trip)}
                                                className="px-2 py-0.5 rounded bg-[#241B28] border border-[#6EC494]/40 text-[10px] font-semibold text-[#6EC494]"
                                              >
                                                + Einkauf
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                        {trip.closedDayWarning && (
                                          <p className="text-[10px] text-[#F5B5B5]">
                                            {trip.closedDayWarning}
                                          </p>
                                        )}
                                        {trip.specialHoursNote && (
                                          <p className="text-[10px] text-[#E4B45C]">
                                            {trip.specialHoursNote}
                                          </p>
                                        )}
                                        {trip.freshnessWarning && (
                                          <p className="text-[10px] text-[#E4B45C]">
                                            {trip.freshnessWarning}
                                          </p>
                                        )}
                                        {onUpdateShoppingSchedule && activeSchedule.mode === 'custom_days' && (
                                          <label className="flex items-center gap-1.5 text-[10px] text-[#A896A3] pt-0.5">
                                            <span>Datum:</span>
                                            <input
                                              type="date"
                                              aria-label={`Einkaufsdatum für Einkauf ${tripIdx + 1} verschieben`}
                                              value={trip.dateIso}
                                              min={minMobileTripDate}
                                              max={maxMobileTripDate}
                                              onChange={(e) => moveMobileTripDate(trip.dateIso, e.target.value)}
                                              className="h-7 rounded bg-[#241B28] border border-[#F5EFF3]/15 px-1.5 text-[10px] text-[#F5EFF3]"
                                            />
                                          </label>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                              {onUpdateShoppingSchedule && activeSchedule.mode !== 'custom_days' && shoppingTrips.length > 0 && (
                                <p className="text-[10px] text-[#A896A3]">
                                  Tipp: Auf „Eigene“ tippen, um Einkaufsdaten manuell zu verschieben.
                                </p>
                              )}
                            </div>
                          )}

                        <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3 space-y-2.5 text-xs">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div>
                                <span className="font-semibold text-[#F5EFF3]">
                                  Einkaufsvorschau ({visiblePlannedItems.length}
                                  {activeTripFilter !== 'all' ? ` / ${plannedItems.length}` : ''})
                                </span>
                                <span className="ml-2 text-[#6EC494] font-semibold tabular-nums">
                                  {formatEur(activeTripMeta ? activeTripMeta.estimatedEur : mealPlan.estimatedTotalEur)}
                                </span>
                              </div>
                              <p className="text-[10px] text-[#A896A3] mt-0.5">
                                Mit Frische-Zeitfenster &amp; Rezept-Zuordnung. Per „+ Liste“ oder „+ Alle“ sofort auf Liste.
                              </p>
                            </div>
                            {onAddShoppingItem && visiblePlannedItems.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  let addedCount = 0;
                                  for (const entry of visiblePlannedItems) {
                                    const staged = mobileStagedPlanActions[entry.key];
                                    if (
                                      staged === 'skip_once' ||
                                      staged === 'exclude_always' ||
                                      staged === 'snooze' ||
                                      staged === 'have'
                                    ) {
                                      continue;
                                    }
                                    const ov = resolveEntryOverride(entry);
                                    const targetProd = cleanOfferDisplayName(
                                      ov?.productLabel || entry.productLabel || entry.name
                                    );
                                    if (
                                      matchPlannedItemToShoppingList(
                                        entry,
                                        shoppingList,
                                        targetProd
                                      ).status === 'exact'
                                    ) {
                                      continue;
                                    }
                                    onAddShoppingItem(
                                      targetProd,
                                      ov?.store || entry.store || fallbackStore,
                                      {
                                        offerStore: (ov ? ov.isOffer : entry.isOffer)
                                          ? ov?.store || entry.store
                                          : undefined,
                                        offerProduct: ov?.productLabel || entry.productLabel ? targetProd : undefined,
                                        offerPrice: ov?.priceEur ?? entry.priceEur,
                                        note: buildMobilePlannedNote(entry),
                                        plannedBuyDate: entry.plannedBuyDate,
                                        plannedBuyLabel: entry.plannedBuyLabel,
                                      }
                                    );
                                    addedCount += 1;
                                  }
                                  setFeedback({
                                    tone: 'ok',
                                    text:
                                      addedCount > 0
                                        ? `${addedCount} Artikel auf Einkaufsliste übernommen.`
                                        : 'Alle geplanten Artikel sind bereits auf deiner Einkaufsliste abgedeckt.',
                                  });
                                }}
                                className="min-h-[30px] px-2.5 rounded-lg bg-[#241B28] border border-[#6EC494]/40 text-[11px] font-semibold text-[#6EC494] shrink-0"
                              >
                                {pendingCounts.pendingNewCount === 0
                                  ? pendingCounts.planListedCount > 0
                                    ? 'Alles vom Plan ✓'
                                    : 'Abgedeckt ✓'
                                  : `+ Alle (${pendingCounts.pendingNewCount})`}
                              </button>
                            )}
                          </div>

                          {shoppingTrips.length > 1 && (
                            <div className="flex flex-wrap gap-1">
                              <button
                                type="button"
                                onClick={() => setMobileTripFilter('all')}
                                className={`px-2 py-1 rounded-md text-[10px] border ${
                                  activeTripFilter === 'all'
                                    ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                    : 'bg-[#140F17] border-[#F5EFF3]/10 text-[#A896A3]'
                                }`}
                              >
                                Alle ({plannedItems.length})
                              </button>
                              {shoppingTrips.map((trip, idx) => (
                                <button
                                  key={trip.id}
                                  type="button"
                                  onClick={() =>
                                    setMobileTripFilter((prev) => (prev === trip.id ? 'all' : trip.id))
                                  }
                                  className={`px-2 py-1 rounded-md text-[10px] border ${
                                    activeTripFilter === trip.id
                                      ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                      : 'bg-[#140F17] border-[#F5EFF3]/10 text-[#CFC1CB]'
                                  }`}
                                >
                                  Einkauf {idx + 1} · {trip.dayLabel} ({trip.itemKeys.length})
                                </button>
                              ))}
                            </div>
                          )}

                          {hasStaged && (
                            <div className="rounded-lg bg-[#241B28] border border-[#C94B82]/45 p-2.5 space-y-2">
                              <p className="text-[11px] text-[#F5EFF3]">
                                {stagedEntries.length + stagedFavNames.length + stagedWatchList.length + stagedOfferCount}{' '}
                                Änderung(en) vorgemerkt
                                {needsRework ? ' — Plan wird ohne ausgeschlossene Zutaten neu berechnet.' : '.'}
                              </p>
                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  onClick={applyMobileUpdates}
                                  className="min-h-[32px] px-3 rounded-lg bg-[#6D214F] text-[11px] font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5"
                                >
                                  <RefreshCw className="w-3.5 h-3.5 text-[#DE6B9C]" />
                                  {needsRework
                                    ? 'Änderungen übernehmen & Plan neu berechnen'
                                    : 'Vorgemerkte Änderungen übernehmen'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMobileStagedPlanActions({});
                                    setMobileStagedFavorites({});
                                    setMobileStagedWatchItems({});
                                    setMobileStagedOfferOverrides({});
                                    setMobileOpenOtherKey(null);
                                    setMobileOfferPickerKey(null);
                                  }}
                                  className="min-h-[32px] px-2.5 rounded-lg border border-[#F5EFF3]/15 text-[11px] text-[#CFC1CB]"
                                >
                                  Zurücksetzen
                                </button>
                              </div>
                            </div>
                          )}

                          {visiblePlannedItems.length === 0 ? (
                            <p className="text-[11px] text-[#6EC494]">
                              ✓ Komplette Woche aus dem Vorrat oder übersprungenen Artikeln gedeckt (0,00 €).
                            </p>
                          ) : (
                            <ul className="divide-y divide-[#F5EFF3]/[0.07] border-t border-[#F5EFF3]/[0.08] text-[11px] tabular-nums">
                              {visiblePlannedItems.map((entry) => {
                                const stagedAct = mobileStagedPlanActions[entry.key];
                                const activeOv = resolveEntryOverride(entry);
                                const effProduct = cleanOfferDisplayName(
                                  activeOv?.productLabel || entry.productLabel || entry.name
                                );
                                const effStore = activeOv?.store || entry.store;
                                const effPrice = activeOv?.priceEur ?? entry.priceEur;
                                const effIsOffer = activeOv ? activeOv.isOffer : entry.isOffer;
                                const listMatch = matchPlannedItemToShoppingList(
                                  entry,
                                  shoppingList,
                                  effProduct
                                );
                                const isPlanListed = listMatch.status === 'exact' && listMatch.matchSource === 'plan';
                                const isManualListed = listMatch.status === 'exact' && listMatch.matchSource === 'other';
                                const similarMatchItem = listMatch.status === 'similar' ? listMatch.matchedItem : undefined;
                                const qty = entry.quantity ?? 1;
                                const usages = entry.usages ?? [];
                                const isUsagesExpanded = Boolean(mobileExpandedUsageKeys[entry.key]);
                                const visibleUsages = isUsagesExpanded ? usages : usages.slice(0, 3);
                                const hiddenUsageCount = usages.length > 3 ? usages.length - 3 : 0;
                                const baseFav = isMobileFav(entry.name);
                                const effFav = mobileStagedFavorites[entry.key] ? !baseFav : baseFav;
                                const isOtherOpen = mobileOpenOtherKey === entry.key;
                                const isOfferPickerOpen = mobileOfferPickerKey === entry.key;
                                const rankedCandidates = isOfferPickerOpen
                                  ? rankAllOfferCandidatesForIngredient(
                                      entry.name,
                                      offers,
                                      preferences?.storePlaces,
                                      selectedStores ?? [],
                                      todayIso,
                                      preferences?.offersStaleAfterDays ?? 7
                                    ).slice(0, 5)
                                  : [];

                                return (
                                  <li key={entry.key} className="py-2.5 space-y-1.5">
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0 flex-1">
                                        <p
                                          className={`font-medium ${
                                            stagedAct === 'exclude_always' || stagedAct === 'snooze'
                                              ? 'line-through text-[#E66A6A]'
                                              : stagedAct === 'skip_once'
                                                ? 'line-through text-[#A896A3]'
                                                : 'text-[#F5EFF3]'
                                          }`}
                                        >
                                          {qty > 1 ? `${qty}× ` : ''}
                                          {effProduct}{' '}
                                          {entry.offerUnit && !activeOv && (
                                            <span className="text-[#CFC1CB] font-normal">({entry.offerUnit}) </span>
                                          )}
                                          <span className="text-[#A896A3]">· {effStore}</span>
                                          {effIsOffer && (
                                            <span className="ml-1 text-[#6EC494]">· Angebot</span>
                                          )}
                                        </p>
                                        {(entry.plannedBuyLabel || entry.freshnessLabel || effFav || stagedAct) && (
                                          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px]">
                                            {entry.plannedBuyLabel && (
                                              <span className="text-[#90C2F0] font-medium">
                                                Kaufen: {entry.plannedBuyLabel.replace(/^Einkauf\s+/i, '')}
                                              </span>
                                            )}
                                            {entry.freshnessLabel && (
                                              <span
                                                className={
                                                  entry.freshnessTier === 'ultra_fresh'
                                                    ? 'text-[#E4B45C]'
                                                    : entry.freshnessTier === 'fresh_chilled'
                                                      ? 'text-[#6EC494]'
                                                      : 'text-[#A896A3]'
                                                }
                                              >
                                                {entry.plannedBuyLabel ? '· ' : ''}
                                                {entry.freshnessLabel}
                                              </span>
                                            )}
                                            {effFav && (
                                              <span className="text-[#DE6B9C] inline-flex items-center gap-0.5">
                                                · <Heart className="w-2.5 h-2.5 fill-current" /> Favorit
                                              </span>
                                            )}
                                            {stagedAct === 'skip_once' && (
                                              <span className="text-[#E4B45C]">· Übersprungen</span>
                                            )}
                                            {stagedAct === 'exclude_always' && (
                                              <span className="text-[#E66A6A]">· Ausgeschlossen</span>
                                            )}
                                            {stagedAct === 'have' && (
                                              <span className="text-[#6EC494]">· Im Vorrat</span>
                                            )}
                                            {stagedAct === 'snooze' && (
                                              <span className="text-[#E4B45C]">· Pausiert</span>
                                            )}
                                          </p>
                                        )}
                                        {entry.freshnessWarning && (
                                          <p className="text-[10px] text-[#E4B45C] mt-0.5">
                                            {entry.freshnessWarning}
                                          </p>
                                        )}
                                        {isManualListed && listMatch.matchedItem && (
                                          <p className="text-[10px] text-[#7DD3FC]">
                                            Schon manuell auf Liste: „{listMatch.matchedItem.item}“
                                          </p>
                                        )}
                                        {similarMatchItem && stagedAct !== 'add' && !isPlanListed && !isManualListed && (
                                          <p className="text-[10px] text-[#E4B45C]">
                                            Ähnlich auf Liste: „{similarMatchItem.item}“
                                          </p>
                                        )}
                                        {(entry.totalNeededLabel || entry.packCoverageNote) && (
                                          <p className="text-[10px] text-[#CFC1CB] mt-0.5">
                                            {entry.totalNeededLabel && (
                                              <span>
                                                Bedarf: <strong className="text-[#F5EFF3]">{entry.totalNeededLabel}</strong>
                                              </span>
                                            )}
                                            {entry.packCoverageNote && (
                                              <span className={entry.packCoverageNote.includes('knapp') ? 'text-[#E4B45C]' : 'text-[#7DD3FC]'}>
                                                {entry.totalNeededLabel ? ' · ' : ''}
                                                {entry.packCoverageNote}
                                              </span>
                                            )}
                                          </p>
                                        )}
                                        {usages.length > 0 ? (
                                          <div className="mt-1 pl-2 border-l border-[#F5EFF3]/12 space-y-0.5">
                                            {(qty > 1 || usages.length > 1) && (
                                              <p className="text-[10px] text-[#A896A3]">
                                                Für {usages.length} {usages.length === 1 ? 'Mahlzeit' : 'Mahlzeiten'}:
                                              </p>
                                            )}
                                            {visibleUsages.map((u, uIdx) => (
                                              <p
                                                key={`${entry.key}-mu-${u.dateIso}-${uIdx}`}
                                                className="text-[10px] text-[#CFC1CB] leading-snug"
                                              >
                                                <span className="text-[#DE6B9C] font-medium">{u.dayLabel}</span>{' '}
                                                <span className="text-[#A896A3]">({u.servings} P.)</span>{' '}
                                                <span className="text-[#F5EFF3]">{u.recipeTitle}</span>
                                                {u.amount && (
                                                  <span className="text-[#6EC494] font-semibold"> ({u.amount})</span>
                                                )}
                                                {u.reusedPack && (
                                                  <span className="text-[#7DD3FC]"> · gleiche Pack.</span>
                                                )}
                                              </p>
                                            ))}
                                            {hiddenUsageCount > 0 && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setMobileExpandedUsageKeys((prev) => ({
                                                    ...prev,
                                                    [entry.key]: !prev[entry.key],
                                                  }))
                                                }
                                                className="text-[10px] text-[#DE6B9C] hover:underline"
                                              >
                                                {isUsagesExpanded
                                                  ? 'Weniger anzeigen'
                                                  : `+ ${hiddenUsageCount} weitere Rezepte`}
                                              </button>
                                            )}
                                          </div>
                                        ) : (
                                          <p className="text-[10px] text-[#A896A3] truncate">
                                            für {entry.usedInMeals.join(', ')}
                                          </p>
                                        )}
                                      </div>
                                      <div className="text-right shrink-0">
                                        <span className="text-[#F5EFF3] font-semibold block">
                                          {stagedAct === 'skip_once' || stagedAct === 'have'
                                            ? '0,00 €'
                                            : formatEur(effPrice)}
                                        </span>
                                        {qty > 1 && stagedAct !== 'skip_once' && stagedAct !== 'have' && (
                                          <span className="text-[9px] text-[#A896A3] block">
                                            je {formatEur(effPrice / qty)}
                                          </span>
                                        )}
                                      </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1">
                                      {isPlanListed && listMatch.matchedItem ? (
                                        <button
                                          type="button"
                                          disabled={!onRemoveShoppingItem}
                                          onClick={() => {
                                            if (onRemoveShoppingItem && listMatch.matchedItem) {
                                              onRemoveShoppingItem(listMatch.matchedItem.id);
                                              setFeedback({
                                                tone: 'ok',
                                                text: `„${listMatch.matchedItem.item}“ wieder von der Einkaufsliste entfernt.`,
                                              });
                                            }
                                          }}
                                          className="min-h-[26px] px-2 rounded border text-[10px] font-medium inline-flex items-center gap-1 bg-[#6EC494]/15 border-[#6EC494]/50 text-[#6EC494]"
                                        >
                                          <span>Vom Plan ✓</span>
                                          {onRemoveShoppingItem && <X className="w-2.5 h-2.5" />}
                                        </button>
                                      ) : isManualListed && listMatch.matchedItem ? (
                                        <button
                                          type="button"
                                          disabled={!onRemoveShoppingItem}
                                          onClick={() => {
                                            if (onRemoveShoppingItem && listMatch.matchedItem) {
                                              onRemoveShoppingItem(listMatch.matchedItem.id);
                                              setFeedback({
                                                tone: 'ok',
                                                text: `Manuellen Artikel „${listMatch.matchedItem.item}“ entfernt.`,
                                              });
                                            }
                                          }}
                                          className="min-h-[26px] px-2 rounded border text-[10px] font-medium inline-flex items-center gap-1 bg-[#7DD3FC]/10 border-[#7DD3FC]/40 text-[#7DD3FC]"
                                        >
                                          <span>Manuell auf Liste</span>
                                          {onRemoveShoppingItem && <X className="w-2.5 h-2.5" />}
                                        </button>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (onAddShoppingItem) {
                                              onAddShoppingItem(effProduct, effStore || fallbackStore, {
                                                offerStore: effIsOffer ? effStore : undefined,
                                                offerProduct:
                                                  activeOv?.productLabel || entry.productLabel ? effProduct : undefined,
                                                offerPrice: effPrice,
                                                note: buildMobilePlannedNote(entry),
                                                plannedBuyDate: entry.plannedBuyDate,
                                                plannedBuyLabel: entry.plannedBuyLabel,
                                              });
                                              setFeedback({
                                                tone: 'ok',
                                                text: `„${effProduct}“ sofort auf deine Einkaufsliste gesetzt.`,
                                              });
                                            }
                                          }}
                                          className="min-h-[26px] px-2 rounded border text-[10px] font-medium bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]"
                                        >
                                          + Liste
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        aria-label={`Weitere Aktionen für ${effProduct}`}
                                        aria-expanded={isOtherOpen}
                                        onClick={() => {
                                          setMobileOpenOtherKey(isOtherOpen ? null : entry.key);
                                          if (mobileOfferPickerKey && mobileOfferPickerKey !== entry.key) {
                                            setMobileOfferPickerKey(null);
                                          }
                                        }}
                                        className={`min-h-[26px] min-w-[30px] px-2 rounded border text-[10px] font-medium inline-flex items-center justify-center ${
                                          stagedAct ||
                                          effFav ||
                                          mobileStagedWatchItems[entry.key] ||
                                          activeOv
                                            ? 'bg-[#6D214F]/35 border-[#C94B82]/60 text-[#F5EFF3]'
                                            : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                                        }`}
                                      >
                                        <MoreHorizontal className="w-3.5 h-3.5" />
                                      </button>
                                    </div>

                                    {isOtherOpen && (
                                      <div className="rounded-lg bg-[#140F17] border border-[#F5EFF3]/12 p-1.5 flex flex-wrap gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => toggleMobileRowAction(entry.key, 'skip_once')}
                                          className={`px-2 py-1 rounded text-[10px] border ${
                                            stagedAct === 'skip_once'
                                              ? 'border-[#E4B45C]/65 text-[#F5D99B] bg-[#E4B45C]/15'
                                              : 'border-[#F5EFF3]/10 text-[#CFC1CB]'
                                          }`}
                                        >
                                          Diesmal überspr.
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => toggleMobileRowAction(entry.key, 'exclude_always')}
                                          className={`px-2 py-1 rounded text-[10px] border inline-flex items-center gap-1 ${
                                            stagedAct === 'exclude_always'
                                              ? 'border-[#E66A6A]/65 text-[#F7B2B2] bg-[#E66A6A]/15'
                                              : 'border-[#F5EFF3]/10 text-[#CFC1CB]'
                                          }`}
                                        >
                                          <Ban className="w-2.5 h-2.5" />
                                          <span>Immer ausschl.</span>
                                        </button>
                                        <button
                                          type="button"
                                          aria-pressed={effFav}
                                          onClick={() => {
                                            setMobileStagedFavorites((prev) => {
                                              if (prev[entry.key]) {
                                                const next = { ...prev };
                                                delete next[entry.key];
                                                return next;
                                              }
                                              return { ...prev, [entry.key]: entry.name };
                                            });
                                            setMobileOpenOtherKey(null);
                                          }}
                                          className={`px-2 py-1 rounded text-[10px] border inline-flex items-center gap-1 ${
                                            effFav
                                              ? 'border-[#DE6B9C]/70 text-[#DE6B9C] bg-[#6D214F]/35'
                                              : 'border-[#F5EFF3]/10 text-[#CFC1CB]'
                                          }`}
                                        >
                                          <Heart className={`w-2.5 h-2.5 ${effFav ? 'fill-current' : ''}`} />
                                          <span>{effFav ? 'Favorit ✓' : 'Favorit'}</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => toggleMobileRowAction(entry.key, 'have')}
                                          className={`px-2 py-1 rounded text-[10px] border ${
                                            stagedAct === 'have'
                                              ? 'border-[#6EC494]/60 text-[#6EC494] bg-[#6EC494]/10'
                                              : 'border-[#F5EFF3]/10 text-[#CFC1CB]'
                                          }`}
                                        >
                                          Habe ich schon → Vorrat
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => toggleMobileRowAction(entry.key, 'snooze')}
                                          className={`px-2 py-1 rounded text-[10px] border ${
                                            stagedAct === 'snooze'
                                              ? 'border-[#E4B45C]/60 text-[#E4B45C] bg-[#E4B45C]/10'
                                              : 'border-[#F5EFF3]/10 text-[#CFC1CB]'
                                          }`}
                                        >
                                          Für Plan pausieren
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setMobileStagedWatchItems((prev) => {
                                              if (prev[entry.key]) {
                                                const next = { ...prev };
                                                delete next[entry.key];
                                                return next;
                                              }
                                              return { ...prev, [entry.key]: entry };
                                            });
                                            setMobileOpenOtherKey(null);
                                          }}
                                          className={`px-2 py-1 rounded text-[10px] border ${
                                            mobileStagedWatchItems[entry.key]
                                              ? 'border-[#DE6B9C]/60 text-[#DE6B9C]'
                                              : 'border-[#F5EFF3]/10 text-[#CFC1CB]'
                                          }`}
                                        >
                                          Als Wache merken
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setMobileOfferPickerKey(isOfferPickerOpen ? null : entry.key);
                                            setMobileOpenOtherKey(null);
                                          }}
                                          className="px-2 py-1 rounded text-[10px] border border-[#F5EFF3]/10 text-[#CFC1CB]"
                                        >
                                          Anderes Angebot
                                        </button>
                                      </div>
                                    )}

                                    {isOfferPickerOpen && (
                                      <div className="rounded-lg bg-[#140F17] border border-[#F5EFF3]/12 p-2 space-y-1">
                                        <div className="flex items-center justify-between text-[10px]">
                                          <span className="font-semibold text-[#F5EFF3]">
                                            Angebote für „{entry.name}“
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => setMobileOfferPickerKey(null)}
                                            className="text-[#A896A3]"
                                          >
                                            Schließen
                                          </button>
                                        </div>
                                        {rankedCandidates.length === 0 ? (
                                          <p className="text-[10px] text-[#A896A3]">
                                            Keine weiteren passenden Angebote gefunden.
                                          </p>
                                        ) : (
                                          <div className="flex flex-wrap gap-1">
                                            {rankedCandidates.map((cand) => {
                                              const cleanedCandProd = cleanOfferDisplayName(cand.offer.product);
                                              return (
                                                <button
                                                  key={cand.offer.id}
                                                  type="button"
                                                  onClick={() => {
                                                    setMobileStagedOfferOverrides((prev) => ({
                                                      ...prev,
                                                      [entry.key]: {
                                                        store: cand.offer.store,
                                                        productLabel: cleanedCandProd,
                                                        priceEur: cand.offer.price,
                                                        isOffer: true,
                                                      },
                                                    }));
                                                    setMobileOfferPickerKey(null);
                                                  }}
                                                  className="px-2 py-1 rounded border border-[#F5EFF3]/12 bg-[#1D1620] text-[10px] text-[#CFC1CB]"
                                                >
                                                  {cleanedCandProd} · {cand.offer.store} ({formatEur(cand.offer.price)})
                                                </button>
                                              );
                                            })}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          )}

                          {skippedKeys.length > 0 && onApplyPlannedShoppingUpdates && (
                            <div className="pt-2 border-t border-[#F5EFF3]/[0.08] flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#A896A3]">
                              <span>{skippedKeys.length} übersprungen (0,00 €).</span>
                              <button
                                type="button"
                                onClick={() =>
                                  onApplyPlannedShoppingUpdates({
                                    actions: {},
                                    unskipKeys: skippedKeys,
                                    reworkPlan: false,
                                  })
                                }
                                className="text-[#DE6B9C] hover:underline"
                              >
                                Wieder einblenden
                              </button>
                            </div>
                          )}
                        </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {mobilePlannerSection === 'shopping' && (stapleRules.length > 0 || onUpsertStapleRule) && preferences && (() => {
                      const offerStaples = mobileStapleAdvisories.filter((a) => a.status === 'buy_offer_now');
                      const waitingStaples = mobileStapleAdvisories.filter((a) => a.status === 'waiting_for_offer');
                      const quickHouseholdTpls = MODULAR_NECESSITY_MODULES.flatMap((m) => [...m.items]).filter(
                        (tpl) =>
                          ['toilettenpapier', 'shampoo', 'duschgel', 'waschmittel', 'spueltaps', 'olivenoel'].includes(
                            tpl.key
                          )
                      );
                      if (offerStaples.length === 0 && waitingStaples.length === 0 && !onUpsertStapleRule) {
                        return null;
                      }
                      return (
                        <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3 space-y-2 text-xs">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="font-semibold text-[#F5EFF3]">Vorrats- &amp; Haushalts-Wache</span>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[11px] text-[#A896A3] tabular-nums whitespace-nowrap">
                                {offerStaples.length} sofort/Angebot · {waitingStaples.length} wartend
                              </span>
                              {onUpsertStapleRule && (
                                <button
                                  type="button"
                                  onClick={() => setShowMobileStapleAdd((v) => !v)}
                                  className="h-7 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 text-[11px] text-[#DE6B9C] font-medium whitespace-nowrap shrink-0"
                                >
                                  + Merken
                                </button>
                              )}
                            </div>
                          </div>

                          {showMobileStapleAdd && onUpsertStapleRule && (
                            <div className="space-y-2 pt-1.5 border-t border-[#F5EFF3]/[0.08]">
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  const clean = mobileStapleDraft.trim();
                                  if (!clean) return;
                                  const grp = inferStapleGroup(clean);
                                  onUpsertStapleRule({
                                    name: clean,
                                    minQuantity: 1,
                                    defaultAmount: '1 Packung',
                                    category:
                                      grp === 'haarpflege_bad'
                                        ? 'Haushalt & Drogerie'
                                        : grp === 'reinigung_papier'
                                          ? 'Küche & Non-Food'
                                          : 'Trocken & Konserven',
                                    preferredStore: storeOptions[0],
                                    enabled: true,
                                    group: grp,
                                    liked: true,
                                    buyStrategy: inferDefaultBuyStrategy(grp),
                                  });
                                  setMobileStapleDraft('');
                                  setShowMobileStapleAdd(false);
                                  setFeedback({ tone: 'ok', text: `${clean} gemerkt.` });
                                }}
                                className="flex gap-1.5"
                              >
                                <input
                                  type="text"
                                  value={mobileStapleDraft}
                                  onChange={(e) => setMobileStapleDraft(e.target.value)}
                                  placeholder="z. B. Toilettenpapier, Shampoo, Haargel …"
                                  className="flex-1 min-w-0 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                                />
                                <button
                                  type="submit"
                                  className="h-8 px-2.5 rounded-lg bg-[#6D214F] text-xs font-semibold text-[#F5EFF3]"
                                >
                                  OK
                                </button>
                              </form>
                              <div className="flex flex-wrap gap-1">
                                {quickHouseholdTpls.map((tpl) => {
                                  const exists = stapleRules.some((r) => matchesWithSynonyms(r.name, tpl.name));
                                  return (
                                    <button
                                      key={tpl.key}
                                      type="button"
                                      disabled={exists}
                                      onClick={() =>
                                        onUpsertStapleRule({
                                          name: tpl.name,
                                          minQuantity: tpl.minQuantity,
                                          defaultAmount: tpl.defaultAmount,
                                          category: tpl.category,
                                          preferredStore: tpl.preferredStore,
                                          enabled: true,
                                          group: tpl.group,
                                          liked: true,
                                          buyStrategy: tpl.buyStrategy,
                                        })
                                      }
                                      className={`h-6 px-2 rounded border text-[11px] ${
                                        exists
                                          ? 'bg-[#18121B] border-[#6EC494]/35 text-[#6EC494]'
                                          : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                                      }`}
                                    >
                                      {exists ? `✓ ${tpl.name}` : `+ ${tpl.name}`}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          <div className="divide-y divide-[#F5EFF3]/[0.08]">
                            {offerStaples.map((adv) => {
                              const alreadyListed = shoppingList.some(
                                (s) => !s.checked && matchesWithSynonyms(adv.name, s.item)
                              );
                              const itemTitle =
                                adv.preferredVariant &&
                                !adv.preferredVariant.toLowerCase().includes(adv.name.toLowerCase())
                                  ? `${adv.name} (${adv.preferredVariant})`
                                  : adv.preferredVariant || adv.name;
                              return (
                                <div key={adv.ruleId} className="py-2 flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="font-medium text-[#6EC494] truncate inline-flex items-center gap-1">
                                      {adv.liked && <Heart className="w-3 h-3 text-[#F092BA] fill-current shrink-0" />}
                                      {adv.name} ·{' '}
                                      {adv.buyStrategy === 'always_when_low' && !adv.offerMatch
                                        ? 'Sofort nachkaufen'
                                        : 'Angebot'}
                                    </p>
                                    <p className="text-[11px] text-[#CFC1CB]">{adv.reason}</p>
                                  </div>
                                  {onAddShoppingItem && (
                                    <button
                                      type="button"
                                      disabled={alreadyListed}
                                      onClick={() => {
                                        onAddShoppingItem(
                                          `${itemTitle}${adv.offerMatch?.unit ? ` (${adv.offerMatch.unit})` : ''}`,
                                          adv.offerMatch?.store || adv.preferredStore || storeOptions[0],
                                          {
                                            category: adv.category,
                                            offerPrice: adv.offerMatch?.price,
                                            priority: adv.buyStrategy === 'always_when_low' ? 'hoch' : 'normal',
                                          }
                                        );
                                        setFeedback({ tone: 'ok', text: `${adv.name} zur Liste hinzugefügt.` });
                                      }}
                                      className="min-h-[34px] px-2.5 rounded-lg bg-[#241B28] border border-[#6EC494]/45 text-[11px] font-medium text-[#6EC494] shrink-0"
                                    >
                                      {alreadyListed
                                        ? 'Auf Liste ✓'
                                        : adv.offerMatch
                                          ? '+ Angebot'
                                          : '+ Sofort'}
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                            {waitingStaples.map((adv) => {
                              const alreadyListed = shoppingList.some(
                                (s) => !s.checked && matchesWithSynonyms(adv.name, s.item)
                              );
                              return (
                                <div key={adv.ruleId} className="py-2 flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="font-medium text-[#E4B45C] truncate inline-flex items-center gap-1">
                                      {adv.liked && <Heart className="w-3 h-3 text-[#F092BA] fill-current shrink-0" />}
                                      {adv.name} · Wartet auf Angebot
                                    </p>
                                    <p className="text-[11px] text-[#CFC1CB]">{adv.reason}</p>
                                  </div>
                                  {onAddShoppingItem && (
                                    <button
                                      type="button"
                                      disabled={alreadyListed}
                                      onClick={() => {
                                        onAddShoppingItem(
                                          adv.preferredVariant || adv.name,
                                          adv.preferredStore || storeOptions[0],
                                          { category: adv.category }
                                        );
                                        setFeedback({ tone: 'ok', text: `${adv.name} manuell auf die Einkaufsliste gesetzt.` });
                                      }}
                                      className="min-h-[34px] px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 text-[11px] font-medium text-[#F5EFF3] shrink-0"
                                    >
                                      {alreadyListed ? 'Auf Liste ✓' : 'Trotzdem auf Liste'}
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}

                    {mobilePlannerSection === 'shopping' && showPlannerBasketCompare && (
                      <div className="rounded-xl bg-[#1D1620] border border-[#6EC494]/35 p-3 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#F5EFF3]">Warenkorb-Vergleich nach Markt</span>
                          {shoppingCostSummary.totalKnownEur > 0 && (
                            <span className="font-semibold text-[#6EC494] tabular-nums whitespace-nowrap">
                              Summe: {formatEur(shoppingCostSummary.totalKnownEur)}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {shoppingCostSummary.byStore.map((st) => (
                            <div
                              key={st.store}
                              className="rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 px-2.5 py-2 flex items-center justify-between gap-1"
                            >
                              <div className="min-w-0">
                                <p className="font-medium text-[#F5EFF3] truncate">{st.store}</p>
                                <p className="text-[10px] text-[#A896A3] tabular-nums">{st.totalItems} Artikel</p>
                              </div>
                              {st.subtotalEur > 0 && (
                                <span className="text-xs font-semibold text-[#6EC494] tabular-nums whitespace-nowrap shrink-0">
                                  {formatEur(st.subtotalEur)}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                        {shoppingCostSummary.cheaperMatches.length > 0 && (
                          <div className="space-y-1.5 pt-1 border-t border-[#F5EFF3]/10">
                            <p className="text-[11px] font-semibold text-[#6EC494]">
                              Günstigere Alternativen ({shoppingCostSummary.cheaperMatches.length} · Ersparnis ca.{' '}
                              <span className="whitespace-nowrap">
                                {formatEur(shoppingCostSummary.potentialSavingsEur)}
                              </span>
                              )
                            </p>
                            {shoppingCostSummary.cheaperMatches.slice(0, 6).map((m) => (
                              <div
                                key={`${m.shoppingItemId}-${m.offer.id}`}
                                className="rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 p-2 flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <p className="font-medium text-[#F5EFF3] truncate">{m.itemName}</p>
                                  <p className="text-[10px] text-[#A896A3] truncate tabular-nums">
                                    {m.offer.store}: {m.offer.product} ({formatEur(m.offer.price)})
                                    {m.savingsEur > 0 ? ` · −${formatEur(m.savingsEur)}` : ''}
                                  </p>
                                </div>
                                {onSwapShoppingOffer && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onSwapShoppingOffer(m.shoppingItemId, m.offer);
                                      setFeedback({
                                        tone: 'ok',
                                        text: `„${m.itemName}“ auf ${m.offer.store} (${formatEur(m.offer.price)}) umgestellt.`,
                                      });
                                    }}
                                    className="min-h-[34px] px-2.5 rounded-lg bg-[#6D214F] text-[11px] font-semibold text-[#F5EFF3] shrink-0"
                                  >
                                    Übernehmen
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {mobilePlannerSection === 'days' && mealPlan.days.length > 0 && (() => {
                    const isMobMultiWeek = mealPlan.days.length > 7;
                    const effMobWeek: 'all' | 'w1' | 'w2' | 'w3' | 'w4' = isMobMultiWeek ? mobileWeekFilter : 'all';
                    const sumWeek = (start: number, end: number) =>
                      Math.round(mealPlan.days.slice(start, end).reduce((s, d) => s + d.estimatedCostEur, 0) * 100) / 100;
                    const weekTabs: Array<readonly ['all' | 'w1' | 'w2' | 'w3' | 'w4', string, number]> = [
                      ['all', `Alle (${mealPlan.days.length} T.)`, mealPlan.estimatedTotalEur],
                      ['w1', 'Wo 1 (1–7)', sumWeek(0, 7)],
                      ['w2', `Wo 2 (8–${Math.min(14, mealPlan.days.length)})`, sumWeek(7, 14)],
                      ...(mealPlan.days.length > 14
                        ? ([['w3', `Wo 3 (15–${Math.min(21, mealPlan.days.length)})`, sumWeek(14, 21)]] as const)
                        : []),
                      ...(mealPlan.days.length > 21
                        ? ([['w4', `Wo 4 (22–${mealPlan.days.length})`, sumWeek(21, 28)]] as const)
                        : []),
                    ];
                    const visibleDays = mealPlan.days
                      .map((d, origIdx) => ({ d, origIdx }))
                      .filter(({ origIdx }) => {
                        if (effMobWeek === 'all') return true;
                        if (effMobWeek === 'w1') return origIdx < 7;
                        if (effMobWeek === 'w2') return origIdx >= 7 && origIdx < 14;
                        if (effMobWeek === 'w3') return origIdx >= 14 && origIdx < 21;
                        return origIdx >= 21;
                      });

                    const activeDayIso = visibleDays.some(({ d }) => d.dateIso === effectiveMobileSelectedDayIso)
                      ? effectiveMobileSelectedDayIso
                      : visibleDays[0]?.d.dateIso ?? effectiveMobileSelectedDayIso;
                    const activeFocusIdx = Math.max(
                      0,
                      visibleDays.findIndex(({ d }) => d.dateIso === activeDayIso)
                    );
                    const displayedDays =
                      mobilePlannerViewMode === 'focus'
                        ? visibleDays.filter(({ d }) => d.dateIso === activeDayIso)
                        : visibleDays;

                    return (
                      <div className="space-y-3">
                        {isMobMultiWeek && (
                          <div className="flex items-center gap-1 rounded-xl bg-[#161119] border border-[#F5EFF3]/10 p-1 text-[11px] tabular-nums overflow-x-auto">
                            {weekTabs.map(([k, lbl, cost]) => (
                              <button
                                key={k}
                                type="button"
                                onClick={() => setMobileWeekFilter(k)}
                                className={`min-h-[38px] px-2.5 rounded-lg font-medium whitespace-nowrap ${
                                  effMobWeek === k
                                    ? 'bg-[#6D214F] text-[#F5EFF3]'
                                    : 'text-[#CFC1CB]'
                                }`}
                              >
                                {lbl} · {formatEur(cost)}
                              </button>
                            ))}
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="inline-flex rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-0.5 text-xs">
                            <button
                              type="button"
                              onClick={() => setMobilePlannerViewMode('focus')}
                              className={`min-h-[38px] px-3 rounded-lg font-medium whitespace-nowrap transition-colors ${
                                mobilePlannerViewMode === 'focus'
                                  ? 'bg-[#6D214F] text-[#F5EFF3]'
                                  : 'text-[#CFC1CB]'
                              }`}
                            >
                              Einzelner Tag
                            </button>
                            <button
                              type="button"
                              onClick={() => setMobilePlannerViewMode('all')}
                              className={`min-h-[38px] px-3 rounded-lg font-medium whitespace-nowrap transition-colors ${
                                mobilePlannerViewMode === 'all'
                                  ? 'bg-[#6D214F] text-[#F5EFF3]'
                                  : 'text-[#CFC1CB]'
                              }`}
                            >
                              Alle ({visibleDays.length})
                            </button>
                          </div>

                          {mobilePlannerViewMode === 'focus' && visibleDays.length > 1 && (
                            <div className="inline-flex items-center gap-1 rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-0.5 tabular-nums">
                              <button
                                type="button"
                                aria-label="Vorheriger Tag"
                                disabled={activeFocusIdx <= 0}
                                onClick={() => {
                                  const prev = visibleDays[activeFocusIdx - 1];
                                  if (prev) setMobileSelectedDayIso(prev.d.dateIso);
                                }}
                                className="min-w-[38px] min-h-[38px] rounded-lg inline-flex items-center justify-center text-[#CFC1CB] disabled:opacity-35"
                              >
                                <ChevronLeft className="w-4 h-4" />
                              </button>
                              <span className="px-1.5 text-xs font-medium text-[#F5EFF3] whitespace-nowrap">
                                Tag {activeFocusIdx + 1}/{visibleDays.length}
                              </span>
                              <button
                                type="button"
                                aria-label="Nächster Tag"
                                disabled={activeFocusIdx >= visibleDays.length - 1}
                                onClick={() => {
                                  const next = visibleDays[activeFocusIdx + 1];
                                  if (next) setMobileSelectedDayIso(next.d.dateIso);
                                }}
                                className="min-w-[38px] min-h-[38px] rounded-lg inline-flex items-center justify-center text-[#CFC1CB] disabled:opacity-35"
                              >
                                <ChevronRight className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 overflow-x-auto snap-x snap-mandatory pb-1 max-w-full min-w-0">
                          {visibleDays.map(({ d, origIdx }) => {
                            const hasTripOnDay = (mealPlan.shoppingTrips ?? []).some((t) => t.dateIso === d.dateIso);
                            const isToday = d.dateIso === todayIso;
                            const isActive = d.dateIso === activeDayIso;
                            return (
                              <button
                                key={`mob-jump-${d.dateIso}-${origIdx}`}
                                type="button"
                                aria-pressed={isActive}
                                onClick={() => {
                                  setMobileSelectedDayIso(d.dateIso);
                                  if (mobilePlannerViewMode === 'all') {
                                    const el = document.getElementById(`mob-plan-day-${d.dateIso}`);
                                    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                  }
                                }}
                                className={`min-w-[86px] min-h-[58px] snap-start px-2.5 py-2 rounded-xl border text-left shrink-0 tabular-nums transition-colors ${
                                  isActive
                                    ? 'bg-[#6D214F]/70 border-[#F092BA] ring-1 ring-[#F092BA]/60 text-white shadow-sm'
                                    : 'bg-[#18121B] border-[#F5EFF3]/10 text-[#CFC1CB]'
                                }`}
                              >
                                <span className="flex items-center justify-between gap-1 text-[11px] font-semibold whitespace-nowrap">
                                  <span
                                    className={`inline-flex items-center gap-1 ${
                                      isActive
                                        ? 'text-white'
                                        : isToday
                                          ? 'text-[#DE6B9C]'
                                          : 'text-[#F5EFF3]'
                                    }`}
                                  >
                                    {isActive && (
                                      <span
                                        aria-hidden="true"
                                        className="w-1.5 h-1.5 rounded-full bg-[#F092BA] shrink-0"
                                      />
                                    )}
                                    {isToday ? 'Heute' : d.day.slice(0, 2)} {d.dateIso.slice(8, 10)}.{d.dateIso.slice(5, 7)}.
                                  </span>
                                  {hasTripOnDay && (
                                    <ShoppingCart className={`w-3 h-3 shrink-0 ${isActive ? 'text-[#B5D8F8]' : 'text-[#90C2F0]'}`} />
                                  )}
                                </span>
                                <span className={`block text-[11px] font-medium mt-0.5 whitespace-nowrap ${isActive ? 'text-[#8CE0B0]' : 'text-[#6EC494]'}`}>
                                  {d.estimatedCostEur > 0 ? formatEur(d.estimatedCostEur) : '0 €'}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        <div className="space-y-3">
                          {displayedDays.map(({ d, origIdx }) => {
                            const calEntry = calendarDays?.find((c) => c.dateIso === d.dateIso);
                            const disabledSlotIds = resolveDayDisabledSlotIds(
                              d.dateIso,
                              preferences?.workSchedule,
                              calEntry,
                              d.disabledSlotIds
                            );
                            const disabledSet = new Set(disabledSlotIds);
                            const slotConfigPool = (
                              mealPlan.slotConfigs && mealPlan.slotConfigs.length > 0
                                ? mealPlan.slotConfigs
                                : preferences?.mealSlots && preferences.mealSlots.length > 0
                                  ? preferences.mealSlots
                                  : DEFAULT_MEAL_SLOTS
                            ).filter((s) => s.enabled);
                            const awayMode =
                              preferences?.workSchedule?.dateAwayModes?.[d.dateIso] ??
                              (calEntry?.dayMode === 'eating_out'
                                ? 'eating_out'
                                : calEntry?.skipStorageConsumption || calEntry?.dayMode === 'away'
                                  ? 'away'
                                  : null);
                            const isNoCookDay = Boolean(awayMode || calEntry?.skipStorageConsumption);
                            const resolvedSched =
                              d.scheduleType ??
                              resolveDayScheduleType(d.dateIso, preferences?.workSchedule, calEntry?.dayScheduleType);
                            const effectiveMode: DayScheduleType | 'away' | 'eating_out' = awayMode ?? resolvedSched;
                            const defaultServings = Math.max(1, preferences?.servings || 1);
                            const explicitDateServings = preferences?.workSchedule?.dateServings?.[d.dateIso];
                            const explicitCalServings =
                              calEntry &&
                              (calEntry.dayMode === 'guests' || calEntry.dayMode === 'batch') &&
                              calEntry.servings > 1
                                ? calEntry.servings
                                : undefined;
                            const effectiveServings = Math.max(
                              1,
                              explicitDateServings ||
                                explicitCalServings ||
                                d.servings ||
                                defaultServings
                            );
                            const hasCustomServings = effectiveServings !== defaultServings;
                            const isTodayDay = d.dateIso === todayIso;

                            return (
                              <article
                                key={`${d.dateIso}-${origIdx}`}
                                id={`mob-plan-day-${d.dateIso}`}
                                className={`rounded-xl bg-[#1D1620] border overflow-hidden ${
                                  isTodayDay ? 'border-[#C94B82]/45' : 'border-[#F5EFF3]/10'
                                }`}
                              >
                                <div className="bg-[#18121B] border-b border-[#F5EFF3]/[0.08] px-3.5 py-3 flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <p className="text-[11px] font-semibold text-[#DE6B9C] uppercase tracking-wide tabular-nums">
                                        {d.day}, {d.dateIso.slice(8, 10)}.{d.dateIso.slice(5, 7)}.
                                        {isTodayDay ? ' · Heute' : ''}
                                        {d.prepTime ? ` · ${d.prepTime}` : ''}
                                      </p>
                                      {isMobMultiWeek && (
                                        <span className="text-[10px] text-[#A896A3]">
                                          W{Math.floor(origIdx / 7) + 1}
                                        </span>
                                      )}
                                    </div>
                                    <h2 className="text-base font-semibold text-[#F5EFF3] leading-snug mt-0.5">
                                      {d.mealTitle || d.note || 'Keine Mahlzeiten geplant'}
                                    </h2>
                                  </div>
                                  <div className="text-right shrink-0 tabular-nums">
                                    <span className="text-xs font-semibold text-[#6EC494] whitespace-nowrap">
                                      {formatEur(d.estimatedCostEur)}
                                    </span>
                                    {d.storeHint && (
                                      <span className="block text-[10px] text-[#A896A3]">{d.storeHint}</span>
                                    )}
                                  </div>
                                </div>

                                <div className="px-3.5 py-3 space-y-3">
                                {(onUpdateDaySchedule || onUpdateDayServings || onCopyDayOrSlot) && (
                                  <div className="flex flex-wrap items-center gap-2">
                                    {onUpdateDaySchedule && (
                                      <select
                                        aria-label={`Tagesrhythmus für ${d.day}`}
                                        value={effectiveMode}
                                        onChange={(e) =>
                                          onUpdateDaySchedule(
                                            origIdx,
                                            e.target.value as DayScheduleType | 'away' | 'eating_out',
                                            true
                                          )
                                        }
                                        className={`h-9 rounded-lg border px-2 text-xs font-medium ${
                                          isNoCookDay
                                            ? 'bg-[#2A1922] border-amber-400/40 text-amber-200'
                                            : 'bg-[#161119] border-[#F5EFF3]/12 text-[#CFC1CB]'
                                        }`}
                                      >
                                        <option value="workday">Arbeitstag</option>
                                        <option value="homeoffice">Homeoffice</option>
                                        <option value="flexible_focus">Viel Zeit / Fokus</option>
                                        <option value="shift_busy">Schicht</option>
                                        <option value="free">Frei / WE</option>
                                        <option value="eating_out">Auswärts</option>
                                        <option value="away">Kein Kochen</option>
                                      </select>
                                    )}
                                    {onUpdateDayServings && !isNoCookDay && (
                                      <div
                                        title={
                                          hasCustomServings
                                            ? `Abweichend vom Standard (${defaultServings} P.)`
                                            : `Standard (${defaultServings} P.)`
                                        }
                                        className={`inline-flex items-center rounded-lg border h-9 ${
                                          hasCustomServings
                                            ? 'bg-[#2A1922] border-[#C94B82]/45'
                                            : 'bg-[#161119] border-[#F5EFF3]/12'
                                        }`}
                                      >
                                        <button
                                          type="button"
                                          aria-label={`Portionen für ${d.day} verringern`}
                                          onClick={() =>
                                            onUpdateDayServings(origIdx, Math.max(1, effectiveServings - 1))
                                          }
                                          className="h-full px-2.5 text-[#CFC1CB]"
                                        >
                                          <Minus className="w-3.5 h-3.5" />
                                        </button>
                                        <span className="px-1.5 text-xs font-medium text-[#F5EFF3] tabular-nums whitespace-nowrap">
                                          {effectiveServings} P.
                                        </span>
                                        <button
                                          type="button"
                                          aria-label={`Portionen für ${d.day} erhöhen`}
                                          onClick={() =>
                                            onUpdateDayServings(origIdx, Math.min(12, effectiveServings + 1))
                                          }
                                          className="h-full px-2.5 text-[#CFC1CB]"
                                        >
                                          <Plus className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    )}
                                    {onCopyDayOrSlot && (d.slots?.length ?? 0) > 0 && mealPlan.days.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setMobileCopyTarget((cur) =>
                                            cur?.dayIndex === origIdx && !cur.slotId
                                              ? null
                                              : { dayIndex: origIdx, label: d.day }
                                          )
                                        }
                                        className="h-9 px-2.5 rounded-lg bg-[#161119] border border-[#F5EFF3]/12 text-xs text-[#CFC1CB] inline-flex items-center gap-1 whitespace-nowrap"
                                      >
                                        <Copy className="w-3.5 h-3.5" />
                                        Auf Tag kopieren
                                      </button>
                                    )}
                                  </div>
                                )}

                                {mobileCopyTarget && mobileCopyTarget.dayIndex === origIdx && onCopyDayOrSlot && (
                                  <div className="rounded-lg bg-[#161119] border border-[#C94B82]/40 p-2.5 space-y-2 text-[11px]">
                                    <div className="flex flex-wrap items-center justify-between gap-1">
                                      <span className="font-semibold text-[#F5EFF3]">
                                        {mobileCopyTarget.label} übertragen:
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => setMobileCopyTarget(null)}
                                        className="text-[#A896A3]"
                                      >
                                        Zu
                                      </button>
                                    </div>
                                    <label className="inline-flex items-center gap-1.5 text-[#CFC1CB]">
                                      <input
                                        type="checkbox"
                                        checked={mobileCopyBatch}
                                        onChange={(e) => setMobileCopyBatch(e.target.checked)}
                                        className="accent-[#6EC494]"
                                      />
                                      <span>Als 0-€-Batch-Rest (ohne Neukauf)</span>
                                    </label>
                                    <div className="flex flex-wrap gap-1.5">
                                      {mealPlan.days.map((dst, dstIdx) => {
                                        if (dstIdx === origIdx) return null;
                                        return (
                                          <button
                                            key={`mob-cp-${dst.dateIso}-${dstIdx}`}
                                            type="button"
                                            onClick={() => {
                                              onCopyDayOrSlot(origIdx, dstIdx, {
                                                sourceSlotId: mobileCopyTarget.slotId,
                                                asBatchLeftover: mobileCopyBatch,
                                              });
                                              setMobileCopyTarget(null);
                                              setFeedback({
                                                tone: 'ok',
                                                text: mobileCopyBatch
                                                  ? `Als Batch-Rest auf ${dst.day} eingeplant.`
                                                  : `Auf ${dst.day} kopiert.`,
                                              });
                                            }}
                                            className="min-h-[32px] px-2 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 text-[#F5EFF3] tabular-nums whitespace-nowrap"
                                          >
                                            → {dst.day.slice(0, 2)} {dst.dateIso.slice(8, 10)}.{dst.dateIso.slice(5, 7)}.
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}

                                {onToggleSlotForDay && !isNoCookDay && slotConfigPool.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1">
                                    {slotConfigPool.map((slotCfg) => {
                                      const isPresent = (d.slots ?? []).some((s) => s.slotId === slotCfg.id);
                                      const toggleActive = isPresent || !disabledSet.has(slotCfg.id);
                                      return (
                                        <button
                                          key={`${d.dateIso}-mob-toggle-${slotCfg.id}`}
                                          type="button"
                                          aria-pressed={toggleActive}
                                          aria-label={`${d.day}: ${slotCfg.label} ${toggleActive ? 'aussetzen' : 'einplanen'}`}
                                          onClick={() => onToggleSlotForDay(origIdx, slotCfg, !toggleActive)}
                                          className={`px-2 py-1 rounded-md border text-[10px] font-medium inline-flex items-center gap-1 ${
                                            toggleActive
                                              ? 'bg-[#241B28] border-[#6EC494]/35 text-[#F5EFF3]'
                                              : 'bg-[#161119] border-[#F5EFF3]/10 text-[#A896A3] line-through'
                                          }`}
                                        >
                                          {toggleActive ? (
                                            <Check className="w-2.5 h-2.5 text-[#6EC494]" />
                                          ) : (
                                            <Plus className="w-2.5 h-2.5" />
                                          )}
                                          <span>{slotCfg.label}</span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}

                                {d.dailyNutrientSummary && (d.slots?.length ?? 0) > 0 && (
                                  <div className="rounded-lg bg-[#161119] border border-[#F5EFF3]/8 px-2.5 py-1.5 text-[10px] text-[#CFC1CB] tabular-nums">
                                    <span>
                                      Tagesbilanz: Protein <strong className="text-[#F5EFF3]">{d.dailyNutrientSummary.proteinScore}/10</strong> ·{' '}
                                      Gemüse <strong className="text-[#F5EFF3]">{d.dailyNutrientSummary.veggieScore}/10</strong> ·{' '}
                                      Energie {d.dailyNutrientSummary.energyScore}/10
                                    </span>
                                    {d.dailyNutrientSummary.missingCoveredByDinner.length > 0 && (
                                      <span className="block text-[#6EC494] mt-0.5">
                                        ✓ {d.dailyNutrientSummary.summaryText}
                                      </span>
                                    )}
                                  </div>
                                )}

                                {mobilePlanImpactReport && (
                                  <SelectedDayImpactBar
                                    daySummary={mobilePlanImpactReport.byDay[d.dateIso]}
                                    onOpenFullReport={() => {
                                      setMobilePlanReportExpanded(true);
                                      if (typeof document !== 'undefined') {
                                        document.getElementById('mobile-plan-report')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                                      }
                                    }}
                                  />
                                )}

                                {d.slots && d.slots.length > 0 ? (
                                    <div className="rounded-lg bg-[#18121B]/65 border border-[#F5EFF3]/[0.08] divide-y divide-[#F5EFF3]/[0.08]">
                                      {d.slots.map((slot) => {
                                        const slotDetails = slot.ingredientDetails ?? [];
                                        const necessaryDetails = slotDetails.filter((det) => det.necessary);
                                        const readyFromPantryCount = necessaryDetails.filter(
                                          (det) =>
                                            !det.alreadyInWeekShopping &&
                                            (det.status === 'vorrat' || det.status === 'ersetzt')
                                        ).length;
                                        const activeListedBuyCount = necessaryDetails.filter((det) => {
                                          if (!det.alreadyInWeekShopping && det.status !== 'fehlt') return false;
                                          return (
                                            matchPlannedItemToShoppingList(
                                              { name: det.name, productLabel: det.offerMatch?.product },
                                              shoppingList
                                            ).status === 'exact'
                                          );
                                        }).length;
                                        const stillNeedToAddCount = necessaryDetails.filter((det) => {
                                          if (!det.alreadyInWeekShopping && det.status !== 'fehlt') return false;
                                          return (
                                            matchPlannedItemToShoppingList(
                                              { name: det.name, productLabel: det.offerMatch?.product },
                                              shoppingList
                                            ).status !== 'exact'
                                          );
                                        }).length;
                                        const allReadyInPantry =
                                          necessaryDetails.length > 0 && readyFromPantryCount === necessaryDetails.length;
                                        const allCoveredWithActiveList =
                                          !allReadyInPantry && necessaryDetails.length > 0 && stillNeedToAddCount === 0;
                                        const matchedRecipe = findCatalogRecipeByTitle(slot.title);
                                        const missingEquip =
                                          matchedRecipe && equipment && Object.keys(equipment).length > 0
                                            ? matchedRecipe.requiredEquipment.filter((eq) => equipment[eq] === false)
                                            : [];
                                        const slotIngKey = `${d.dateIso}-${slot.id}`;
                                        const slotIngOpen = Boolean(mobileExpandedSlotIngKeys[slotIngKey]);
                                        const targetSrv = effectiveServings || slot.servings || defaultServings;
                                        const pickerOpen =
                                          mobileSlotPicker?.dayIndex === origIdx && mobileSlotPicker?.slotId === slot.id;
                                        const slotAlts =
                                          pickerOpen && preferences
                                            ? getSlotRecipeAlternatives({
                                                mealPlan,
                                                dayIndex: origIdx,
                                                slotEntryId: slot.id,
                                                inventory,
                                                offers,
                                                preferences,
                                                excludedRules,
                                                equipment,
                                                todayIso,
                                                searchQuery: mobileSlotQuery,
                                                filterMode: mobileSlotFilterMode,
                                                limit: 6,
                                              })
                                            : [];

                                        const isSwapSelected =
                                          swapSource?.dayIndex === origIdx && swapSource.slotId === slot.id;
                                        const canAcceptSwap =
                                          Boolean(swapSource) && !isSwapSelected && Boolean(onSwapMealSlots);
                                        const slotIngEditing =
                                          editingSlotIngTarget?.dayIndex === origIdx &&
                                          editingSlotIngTarget.slotId === slot.id;
                                        const isAteOtherOpen =
                                          ateOtherTarget?.dayIndex === origIdx &&
                                          ateOtherTarget.slotId === slot.id;
                                        const isEaten = slot.consumptionStatus === 'eaten';
                                        const isSkipped = slot.consumptionStatus === 'skipped';
                                        const isAteOther = slot.consumptionStatus === 'ate_other';

                                        return (
                                          <div
                                            key={slot.id}
                                            onPointerDown={(e) => {
                                              if (!onSwapMealSlots || swapSource) return;
                                              const targetEl = e.target as HTMLElement | null;
                                              if (targetEl?.closest('button, input, select, a, label')) return;
                                              if (longPressTimerRef.current) {
                                                window.clearTimeout(longPressTimerRef.current);
                                              }
                                              longPressFiredRef.current = false;
                                              longPressStartRef.current = { x: e.clientX, y: e.clientY };
                                              longPressTimerRef.current = window.setTimeout(() => {
                                                longPressFiredRef.current = true;
                                                if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
                                                  try {
                                                    (navigator as Navigator & { vibrate?: (p: number) => boolean }).vibrate?.(25);
                                                  } catch {
                                                    // ignore vibration denial
                                                  }
                                                }
                                                setSwapSource({
                                                  dayIndex: origIdx,
                                                  slotId: slot.id,
                                                  title: slot.title,
                                                  dayLabel: `${d.day} (${d.dateIso.slice(8, 10)}.${d.dateIso.slice(5, 7)}.)`,
                                                });
                                              }, 420);
                                            }}
                                            onPointerMove={(e) => {
                                              if (!longPressTimerRef.current || !longPressStartRef.current) return;
                                              const dx = Math.abs(e.clientX - longPressStartRef.current.x);
                                              const dy = Math.abs(e.clientY - longPressStartRef.current.y);
                                              if (dx > 10 || dy > 10) {
                                                window.clearTimeout(longPressTimerRef.current);
                                                longPressTimerRef.current = null;
                                              }
                                            }}
                                            onPointerUp={() => {
                                              if (longPressTimerRef.current) {
                                                window.clearTimeout(longPressTimerRef.current);
                                                longPressTimerRef.current = null;
                                              }
                                            }}
                                            onPointerCancel={() => {
                                              if (longPressTimerRef.current) {
                                                window.clearTimeout(longPressTimerRef.current);
                                                longPressTimerRef.current = null;
                                              }
                                            }}
                                            onClick={() => {
                                              if (longPressFiredRef.current) {
                                                longPressFiredRef.current = false;
                                                return;
                                              }
                                              if (canAcceptSwap && swapSource && onSwapMealSlots) {
                                                onSwapMealSlots(swapSource.dayIndex, swapSource.slotId, origIdx, slot.id);
                                                setFeedback({
                                                  tone: 'ok',
                                                  text: `„${swapSource.title}“ mit „${slot.title}“ getauscht.`,
                                                });
                                                setSwapSource(null);
                                              }
                                            }}
                                            className={`p-3 space-y-2 transition-colors ${
                                              isSwapSelected
                                                ? 'bg-[#6D214F]/30'
                                                : canAcceptSwap
                                                  ? 'bg-[#241B28]/65 cursor-pointer'
                                                  : isEaten
                                                    ? 'bg-[#1A2521]/55'
                                                    : isSkipped || isAteOther
                                                      ? 'opacity-75'
                                                      : ''
                                            }`}
                                          >
                                            <div className="flex items-start justify-between gap-2">
                                              <div className="flex items-center gap-2 min-w-0">
                                                <MealSlotIconBadge iconKey={slot.iconKey} size="sm" />
                                                <div className="min-w-0">
                                                  <p className="text-[10px] text-[#A896A3] tabular-nums">
                                                    {slot.label} · {slot.time} · {slot.prepMinutes} Min. · für {targetSrv} P.
                                                    {matchedRecipe?.difficulty ? ` · ${matchedRecipe.difficulty}` : ''}
                                                    {matchedRecipe && matchedRecipe.requiredEquipment.length > 0 && (
                                                      <span className={missingEquip.length > 0 ? ' text-[#E4B45C]' : ' text-[#6EC494]'}>
                                                        {missingEquip.length > 0
                                                          ? ` · fehlt ggf.: ${missingEquip.join(', ')}`
                                                          : ' · Geräte ✓'}
                                                      </span>
                                                    )}
                                                  </p>
                                                  <p className={`text-xs font-semibold truncate ${isSkipped || isAteOther ? 'line-through text-[#A896A3]' : 'text-[#F5EFF3]'}`}>
                                                    {slot.title}
                                                  </p>
                                                  {isEaten && (
                                                    <p className="text-[10px] font-semibold text-[#6EC494]">
                                                      ✓ Gegessen
                                                    </p>
                                                  )}
                                                  {isSkipped && (
                                                    <p className="text-[10px] font-semibold text-[#E4B45C]">
                                                      Entfallen — Zutaten bleiben frei
                                                    </p>
                                                  )}
                                                  {isAteOther && (
                                                    <p className="text-[10px] font-semibold text-[#7DD3FC]">
                                                      Anderes gegessen: {slot.actualEatenTitle || 'Abweichendes Gericht'}
                                                    </p>
                                                  )}
                                                  {canAcceptSwap && (
                                                    <p className="text-[10px] font-semibold text-[#6EC494]">
                                                      ⇄ Tippen zum Tauschen mit „{swapSource?.title}“
                                                    </p>
                                                  )}
                                                  {necessaryDetails.length > 0 && !isSkipped && !isAteOther && !isEaten && (
                                                    <p
                                                      className={`text-[10px] font-medium tabular-nums ${
                                                        allReadyInPantry
                                                          ? 'text-[#6EC494]'
                                                          : allCoveredWithActiveList
                                                            ? 'text-[#7DD3FC]'
                                                            : 'text-[#CFC1CB]'
                                                      }`}
                                                    >
                                                      {allReadyInPantry
                                                        ? `✓ Kochbereit (${necessaryDetails.length}/${necessaryDetails.length} im Vorrat)`
                                                        : allCoveredWithActiveList
                                                          ? `✓ Bereit nach Einkauf (${readyFromPantryCount} Vorrat · ${activeListedBuyCount} auf Liste)`
                                                          : `${readyFromPantryCount}/${necessaryDetails.length} im Vorrat${
                                                              activeListedBuyCount > 0 ? ` · ${activeListedBuyCount} auf Liste` : ''
                                                            }${stillNeedToAddCount > 0 ? ` · ${stillNeedToAddCount} noch nicht auf Liste` : ''}`}
                                                    </p>
                                                  )}
                                                </div>
                                              </div>
                                              {(onToggleSlotForDay || onRemoveSlotFromDay) && (
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    const matchedCfg = slotConfigPool.find((sc) => sc.id === slot.slotId);
                                                    if (onToggleSlotForDay && matchedCfg && !slot.isQuickAdd) {
                                                      onToggleSlotForDay(origIdx, matchedCfg, false);
                                                    } else if (onRemoveSlotFromDay) {
                                                      onRemoveSlotFromDay(origIdx, slot.id);
                                                    }
                                                  }}
                                                  aria-label={`${slot.label} (${slot.title}) an ${d.day} entfernen`}
                                                  className="p-1 text-[#A896A3] hover:text-[#E66A6A]"
                                                >
                                                  <X className="w-3.5 h-3.5" />
                                                </button>
                                              )}
                                            </div>
                                            {slot.whyGoodForSlot && !isSkipped && !isAteOther && (
                                              <p className="text-[11px] text-[#CFC1CB] leading-snug">{slot.whyGoodForSlot}</p>
                                            )}

                                            {onSetSlotConsumptionStatus && (
                                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    onSetSlotConsumptionStatus(
                                                      origIdx,
                                                      slot.id,
                                                      isEaten ? 'planned' : 'eaten',
                                                      { deductPantry: true }
                                                    )
                                                  }
                                                  className={`min-h-[34px] px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 ${
                                                    isEaten
                                                      ? 'bg-[#6EC494]/20 border-[#6EC494] text-[#6EC494]'
                                                      : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                                                  }`}
                                                >
                                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                                  {isEaten ? 'Gegessen ✓' : 'Gegessen'}
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    onSetSlotConsumptionStatus(
                                                      origIdx,
                                                      slot.id,
                                                      isSkipped ? 'planned' : 'skipped'
                                                    )
                                                  }
                                                  className={`min-h-[34px] px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 ${
                                                    isSkipped
                                                      ? 'bg-[#E4B45C]/20 border-[#E4B45C] text-[#E4B45C]'
                                                      : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                                                  }`}
                                                >
                                                  <SkipForward className="w-3.5 h-3.5" />
                                                  Entfallen
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    if (isAteOtherOpen) {
                                                      setAteOtherTarget(null);
                                                    } else {
                                                      setAteOtherTarget({ dayIndex: origIdx, slotId: slot.id });
                                                      setAteOtherDraft(slot.actualEatenTitle || '');
                                                    }
                                                  }}
                                                  className={`min-h-[34px] px-2.5 rounded-md border text-[11px] font-medium ${
                                                    isAteOther
                                                      ? 'bg-[#7DD3FC]/20 border-[#7DD3FC] text-[#7DD3FC]'
                                                      : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                                                  }`}
                                                >
                                                  Anderes gegessen
                                                </button>
                                              </div>
                                            )}

                                            {isAteOtherOpen && onSetSlotConsumptionStatus && (
                                              <form
                                                onSubmit={(e) => {
                                                  e.preventDefault();
                                                  onSetSlotConsumptionStatus(origIdx, slot.id, 'ate_other', {
                                                    actualEatenTitle: ateOtherDraft.trim() || 'Anderes Gericht',
                                                  });
                                                  setAteOtherTarget(null);
                                                  setAteOtherDraft('');
                                                }}
                                                className="flex gap-1.5 pt-1"
                                              >
                                                <input
                                                  type="text"
                                                  value={ateOtherDraft}
                                                  onChange={(e) => setAteOtherDraft(e.target.value)}
                                                  placeholder="Was gab es stattdessen? (z. B. Auswärts / Döner)"
                                                  className="flex-1 min-w-0 h-8 rounded-lg bg-[#161119] border border-[#7DD3FC]/40 px-2 text-[11px] text-[#F5EFF3]"
                                                />
                                                <button
                                                  type="submit"
                                                  className="h-8 px-2.5 rounded-lg bg-[#6D214F] text-[11px] font-semibold text-white shrink-0"
                                                >
                                                  Speichern
                                                </button>
                                              </form>
                                            )}

                                            {(slotDetails.length > 0 || onUpdateSlotIngredients) && (
                                              <div className="space-y-1">
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                  {slotDetails.length > 0 && (
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        setMobileExpandedSlotIngKeys((prev) => ({
                                                          ...prev,
                                                          [slotIngKey]: !prev[slotIngKey],
                                                        }))
                                                      }
                                                      className="text-[11px] text-[#DE6B9C] font-medium inline-flex items-center gap-1"
                                                    >
                                                      <ChevronDown
                                                        className={`w-3 h-3 transition-transform ${slotIngOpen ? 'rotate-180' : ''}`}
                                                      />
                                                      <span>
                                                        {slotIngOpen
                                                          ? 'Zutaten-Unterslot ausblenden'
                                                          : `Zutaten-Unterslot (${slotDetails.length})`}
                                                      </span>
                                                    </button>
                                                  )}
                                                  {onUpdateSlotIngredients && (
                                                    <button
                                                      type="button"
                                                      onClick={() => {
                                                        if (slotIngEditing) {
                                                          setEditingSlotIngTarget(null);
                                                        } else {
                                                          setEditingSlotIngTarget({ dayIndex: origIdx, slotId: slot.id });
                                                          setSlotIngDraftName('');
                                                          setSlotIngDraftAmt('');
                                                          setMobileExpandedSlotIngKeys((prev) => ({
                                                            ...prev,
                                                            [slotIngKey]: true,
                                                          }));
                                                        }
                                                      }}
                                                      className="text-[10px] text-[#CFC1CB] hover:text-[#F5EFF3]"
                                                    >
                                                      {slotIngEditing ? 'Fertig' : '+ Zutat (Unterslot)'}
                                                    </button>
                                                  )}
                                                </div>

                                                {slotIngEditing && onUpdateSlotIngredients && (
                                                  <form
                                                    onSubmit={(e) => {
                                                      e.preventDefault();
                                                      const cleanIng = slotIngDraftName.trim();
                                                      if (!cleanIng) return;
                                                      const baseIngs: CustomDishIngredient[] =
                                                        slot.customIngredients && slot.customIngredients.length > 0
                                                          ? slot.customIngredients
                                                          : (slot.ingredientDetails ?? []).map((det) => ({
                                                              name: det.name,
                                                              amount: det.amount,
                                                            }));
                                                      onUpdateSlotIngredients(origIdx, slot.id, [
                                                        ...baseIngs,
                                                        {
                                                          name: cleanIng,
                                                          ...(slotIngDraftAmt.trim() ? { amount: slotIngDraftAmt.trim() } : {}),
                                                        },
                                                      ]);
                                                      setSlotIngDraftName('');
                                                      setSlotIngDraftAmt('');
                                                    }}
                                                    className="flex gap-1"
                                                  >
                                                    <input
                                                      type="text"
                                                      value={slotIngDraftName}
                                                      onChange={(e) => setSlotIngDraftName(e.target.value)}
                                                      placeholder="Zutat, z. B. Spinat"
                                                      className="flex-1 min-w-0 h-8 rounded-md bg-[#161119] border border-[#F5EFF3]/15 px-2 text-[11px] text-[#F5EFF3]"
                                                    />
                                                    <input
                                                      type="text"
                                                      value={slotIngDraftAmt}
                                                      onChange={(e) => setSlotIngDraftAmt(e.target.value)}
                                                      placeholder="Menge"
                                                      className="w-20 h-8 rounded-md bg-[#161119] border border-[#F5EFF3]/15 px-2 text-[11px] text-[#F5EFF3]"
                                                    />
                                                    <button
                                                      type="submit"
                                                      className="h-8 px-2.5 rounded-md bg-[#C94B82] text-[11px] font-semibold text-white"
                                                    >
                                                      +
                                                    </button>
                                                  </form>
                                                )}

                                                {slotIngOpen && slotDetails.length > 0 && (
                                                  <div className="border-t border-[#F5EFF3]/[0.07] divide-y divide-[#F5EFF3]/[0.06] pt-1 text-[11px] tabular-nums">
                                                    {slotDetails.map((det, detIdx) => {
                                                      const isBuyIng = det.alreadyInWeekShopping || det.status === 'fehlt';
                                                      const matchedPlanBuy = isBuyIng
                                                        ? (mealPlan.plannedShoppingList ?? []).find(
                                                            (p) =>
                                                              p.key === canonicalBuyKey(det.name) ||
                                                              matchesWithSynonyms(det.name, p.name) ||
                                                              (p.productLabel
                                                                ? matchesWithSynonyms(det.name, p.productLabel)
                                                                : false)
                                                          )
                                                        : undefined;
                                                      const buyDayLabel = matchedPlanBuy
                                                        ? (matchedPlanBuy.plannedTripId
                                                            ? (mealPlan.shoppingTrips ?? []).find(
                                                                (t) => t.id === matchedPlanBuy.plannedTripId
                                                              )?.dayLabel
                                                            : undefined) ??
                                                          (matchedPlanBuy.plannedBuyDate
                                                            ? (mealPlan.shoppingTrips ?? []).find(
                                                                (t) => t.dateIso === matchedPlanBuy.plannedBuyDate
                                                              )?.dayLabel ??
                                                              `${matchedPlanBuy.plannedBuyDate.slice(8, 10)}.${matchedPlanBuy.plannedBuyDate.slice(5, 7)}.`
                                                            : undefined)
                                                        : undefined;
                                                      const activeListMatch = isBuyIng
                                                        ? matchPlannedItemToShoppingList(
                                                            { name: det.name, productLabel: det.offerMatch?.product },
                                                            shoppingList
                                                          )
                                                        : null;
                                                      const onActiveList = activeListMatch?.status === 'exact';
                                                      const stTone = onActiveList
                                                        ? 'text-[#7DD3FC]'
                                                        : det.alreadyInWeekShopping
                                                          ? 'text-[#7DD3FC]'
                                                          : det.status === 'vorrat'
                                                            ? 'text-[#6EC494]'
                                                            : det.status === 'ersetzt'
                                                              ? 'text-[#E4B45C]'
                                                              : det.status === 'optional'
                                                                ? 'text-[#A896A3]'
                                                                : 'text-[#E4B45C]';
                                                      const hasDistinctPantryMatch = Boolean(
                                                        det.pantryMatchName &&
                                                          det.pantryMatchName.trim().toLowerCase() !==
                                                            det.name.trim().toLowerCase()
                                                      );
                                                      const stLabel = onActiveList && activeListMatch?.matchedItem
                                                        ? 'Auf Liste · kaufen'
                                                        : det.alreadyInWeekShopping
                                                          ? buyDayLabel
                                                            ? `Gleiche Packung (Kauf ${buyDayLabel} offen)`
                                                            : 'Gleiche Packung (noch nicht auf Liste)'
                                                          : det.status === 'vorrat'
                                                            ? hasDistinctPantryMatch
                                                              ? `✓ Vorrat: ${det.pantryMatchName}${det.pantryAvailableAmount ? ` (${det.pantryAvailableAmount})` : ''}`
                                                              : det.pantryAvailableAmount
                                                                ? `✓ Vorrat (da: ${det.pantryAvailableAmount})`
                                                                : det.substituteNote || '✓ Vorrat'
                                                            : det.status === 'ersetzt'
                                                              ? `⇄ ${det.substituteWith}${
                                                                  det.pantryAvailableAmount ? ` (${det.pantryAvailableAmount})` : ''
                                                                }`
                                                              : det.status === 'optional'
                                                                ? '○ Optional'
                                                                : det.offerMatch
                                                                  ? `Fehlt${buyDayLabel ? ` · Kauf ${buyDayLabel}` : ''} · ${det.offerMatch.store} ${formatEur(det.offerMatch.price)}`
                                                                  : buyDayLabel
                                                                    ? `Fehlt · Kauf ${buyDayLabel}`
                                                                    : 'Fehlt · noch nicht auf Liste';
                                                      return (
                                                        <div
                                                          key={`mob-ing-${slotIngKey}-${detIdx}`}
                                                          className="px-2 py-1 flex items-center justify-between gap-2"
                                                        >
                                                          <span className="text-[#F5EFF3] truncate">
                                                            {det.name}
                                                            {det.amount && (
                                                              <span className="text-[#CFC1CB] ml-1.5">{det.amount}</span>
                                                            )}
                                                          </span>
                                                          <div className="flex items-center gap-1.5 shrink-0">
                                                            <span className={`font-medium ${stTone}`}>
                                                              {stLabel}
                                                            </span>
                                                            {onUpdateSlotIngredients && (
                                                              <button
                                                                type="button"
                                                                aria-label={`${det.name} aus Unterslot entfernen`}
                                                                onClick={() => {
                                                                  const baseIngs: CustomDishIngredient[] =
                                                                    slot.customIngredients && slot.customIngredients.length > 0
                                                                      ? slot.customIngredients
                                                                      : slotDetails.map((dItem) => ({
                                                                          name: dItem.name,
                                                                          amount: dItem.amount,
                                                                        }));
                                                                  onUpdateSlotIngredients(
                                                                    origIdx,
                                                                    slot.id,
                                                                    baseIngs.filter((_, i) => i !== detIdx)
                                                                  );
                                                                }}
                                                                className="p-0.5 text-[#A896A3] hover:text-[#E66A6A]"
                                                              >
                                                                <X className="w-3 h-3" />
                                                              </button>
                                                            )}
                                                            {isBuyIng && !onActiveList && onAddShoppingItem && (
                                                              <button
                                                                type="button"
                                                                onClick={() => {
                                                                  const cleanProd = det.offerMatch?.product
                                                                    ? cleanOfferDisplayName(det.offerMatch.product)
                                                                    : det.name;
                                                                  const store =
                                                                    det.offerMatch?.store ||
                                                                    (slot.storeHint && slot.storeHint !== 'Vorrat'
                                                                      ? slot.storeHint.split(' / ')[0]
                                                                      : storeOptions[0] ?? 'Beliebig');
                                                                  onAddShoppingItem(cleanProd, store, {
                                                                    offerStore: det.offerMatch?.store,
                                                                    offerProduct: det.offerMatch?.product
                                                                      ? cleanOfferDisplayName(det.offerMatch.product)
                                                                      : undefined,
                                                                    offerPrice: det.offerMatch?.price,
                                                                    note: `Wochenplan (${d.day} · ${slot.label}: ${slot.title})`,
                                                                  });
                                                                  setFeedback({
                                                                    tone: 'ok',
                                                                    text: `„${cleanProd}“ auf Einkaufsliste gesetzt.`,
                                                                  });
                                                                }}
                                                                className="px-1.5 py-0.5 rounded border border-[#F5EFF3]/15 bg-[#241B28] text-[9px] text-[#CFC1CB]"
                                                              >
                                                                + Liste
                                                              </button>
                                                            )}
                                                          </div>
                                                        </div>
                                                      );
                                                    })}
                                                  </div>
                                                )}
                                              </div>
                                            )}

                                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                            {onRegenerateSlotRecipe && (
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  triggerMobileRegenerateSlot(origIdx, slot, 'all');
                                                  setFeedback({
                                                    tone: 'ok',
                                                    text: `Neues Gericht & Einkaufsartikel für ${slot.label} generiert.`,
                                                  });
                                                }}
                                                className="min-h-[30px] px-2 rounded-md border border-[#6EC494]/35 bg-[#6EC494]/10 text-[10px] font-semibold text-[#6EC494] inline-flex items-center gap-1 whitespace-nowrap"
                                              >
                                                <Sparkles className="w-3 h-3" />
                                                Neues Gericht
                                              </button>
                                            )}
                                            {onReplaceSlotRecipe && (
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  if (pickerOpen) {
                                                    setMobileSlotPicker(null);
                                                  } else {
                                                    setMobileSlotPicker({ dayIndex: origIdx, slotId: slot.id });
                                                    setMobileSlotQuery('');
                                                  }
                                                }}
                                                className={`min-h-[30px] px-2 rounded-md border text-[10px] font-medium inline-flex items-center gap-1 whitespace-nowrap ${
                                                  pickerOpen
                                                    ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                                    : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                                                }`}
                                              >
                                                <ArrowRightLeft className="w-3 h-3 text-[#DE6B9C]" />
                                                Wählen
                                              </button>
                                            )}
                                            {onSwapMealSlots && mealPlan.days.length > 1 && (
                                              <>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    if (isSwapSelected) {
                                                      setSwapSource(null);
                                                    } else if (swapSource) {
                                                      onSwapMealSlots(swapSource.dayIndex, swapSource.slotId, origIdx, slot.id);
                                                      setSwapSource(null);
                                                    } else {
                                                      setSwapSource({
                                                        dayIndex: origIdx,
                                                        slotId: slot.id,
                                                        title: slot.title,
                                                        dayLabel: `${d.day} (${d.dateIso.slice(8, 10)}.${d.dateIso.slice(5, 7)}.)`,
                                                      });
                                                    }
                                                  }}
                                                  className={`min-h-[30px] px-2 rounded-md border text-[10px] inline-flex items-center gap-1 whitespace-nowrap ${
                                                    isSwapSelected
                                                      ? 'bg-[#6D214F] border-[#F092BA] text-white'
                                                      : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                                                  }`}
                                                >
                                                  <ArrowUpDown className="w-3 h-3 text-[#DE6B9C]" />
                                                  {isSwapSelected ? 'Aktiv' : canAcceptSwap ? 'Hier tauschen' : 'Tauschen'}
                                                </button>
                                                {origIdx + 1 < mealPlan.days.length && (
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      onSwapMealSlots(origIdx, slot.id, origIdx + 1)
                                                    }
                                                    title="Mit morgigem Tag tauschen / nach unten schieben"
                                                    className="min-h-[30px] px-2 rounded-md bg-[#1D1620] border border-[#F5EFF3]/12 text-[10px] text-[#CFC1CB] whitespace-nowrap"
                                                  >
                                                    ▼ +1 Tag
                                                  </button>
                                                )}
                                              </>
                                            )}
                                            {onCopyDayOrSlot && mealPlan.days.length > 1 && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setMobileCopyTarget((cur) =>
                                                    cur?.dayIndex === origIdx && cur.slotId === slot.id
                                                      ? null
                                                      : {
                                                          dayIndex: origIdx,
                                                          slotId: slot.id,
                                                          label: `${slot.label} („${slot.title}“)`,
                                                        }
                                                  )
                                                }
                                                className="min-h-[30px] px-2 rounded-md bg-[#1D1620] border border-[#F5EFF3]/12 text-[10px] text-[#CFC1CB] inline-flex items-center gap-1 whitespace-nowrap"
                                              >
                                                <Copy className="w-3 h-3" />
                                                Als Rest
                                              </button>
                                            )}
                                            {slot.steps && slot.steps.length > 0 && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setMobileExpandedSteps((prev) => ({
                                                    ...prev,
                                                    [slot.id]: !prev[slot.id],
                                                  }))
                                                }
                                                className={`min-h-[30px] px-2 rounded-md border text-[10px] font-medium inline-flex items-center gap-1 whitespace-nowrap ${
                                                  mobileExpandedSteps[slot.id]
                                                    ? 'bg-[#6D214F]/40 border-[#C94B82] text-[#F5EFF3]'
                                                    : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                                                }`}
                                              >
                                                <BookOpen className="w-3 h-3 text-[#DE6B9C]" />
                                                {mobileExpandedSteps[slot.id] ? 'Schritte ausblenden' : 'Zubereitung'}
                                              </button>
                                            )}
                                            {(() => {
                                              const safeSlotUrl = extractSafeHttpUrl(slot.sourceUrl);
                                              if (safeSlotUrl && isDirectRecipeUrl(safeSlotUrl)) {
                                                return (
                                                  <a
                                                    href={safeSlotUrl}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="min-h-[30px] px-2 rounded-md border border-[#F5EFF3]/12 bg-[#1D1620] inline-flex items-center gap-1 text-[10px] font-medium text-[#DE6B9C] whitespace-nowrap"
                                                  >
                                                    <ExternalLink className="w-3 h-3" />
                                                    Original-Rezept
                                                  </a>
                                                );
                                              }
                                              return (
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    setMobileDetailModalTarget({
                                                      slot,
                                                      recipe: findCatalogRecipeByTitle(slot.title) ?? null,
                                                      servings: targetSrv,
                                                    })
                                                  }
                                                  className="min-h-[30px] px-2 rounded-md border border-[#F5EFF3]/12 bg-[#1D1620] inline-flex items-center gap-1 text-[10px] font-medium text-[#DE6B9C] whitespace-nowrap"
                                                >
                                                  <ExternalLink className="w-3 h-3" />
                                                  Original-Rezept
                                                </button>
                                              );
                                            })()}
                                            {onMarkSlotCooked &&
                                              (slot.usedFromPantry.length > 0 || (slot.ingredientDetails?.length ?? 0) > 0) && (
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    onMarkSlotCooked(slot, targetSrv);
                                                    setFeedback({
                                                      tone: 'ok',
                                                      text: `„${slot.title}“ (${targetSrv} P.) aus Vorrat abgebucht.`,
                                                    });
                                                  }}
                                                  className="min-h-[30px] px-2 rounded-md bg-[#1D1620] border border-[#6EC494]/40 text-[10px] font-medium text-[#6EC494] ml-auto tabular-nums whitespace-nowrap"
                                                >
                                                  Gekocht ({targetSrv} P.)
                                                </button>
                                              )}
                                          </div>

                                          {mobileExpandedSteps[slot.id] && slot.steps && slot.steps.length > 0 && (
                                            <div className="rounded-lg bg-[#161119] border border-[#C94B82]/30 p-2.5 space-y-1.5">
                                              <p className="text-[11px] font-semibold text-[#DE6B9C]">
                                                Zubereitung ({slot.steps.length} {slot.steps.length === 1 ? 'Schritt' : 'Schritte'})
                                              </p>
                                              <ol className="list-decimal list-inside space-y-1 text-[11px] text-[#CFC1CB] leading-relaxed">
                                                {slot.steps.map((st, sIdx) => (
                                                  <li key={sIdx}>{st}</li>
                                                ))}
                                              </ol>
                                            </div>
                                          )}

                                          {pickerOpen && onReplaceSlotRecipe && (
                                            <div className="rounded-lg bg-[#161119] border border-[#C94B82]/40 p-2 space-y-2 text-[11px]">
                                              <div className="flex items-center gap-1.5">
                                                <div className="relative flex-1 min-w-0">
                                                  <Search className="w-3 h-3 text-[#A896A3] absolute left-2.5 top-1/2 -translate-y-1/2" />
                                                  <input
                                                    type="text"
                                                    value={mobileSlotQuery}
                                                    onChange={(e) => setMobileSlotQuery(e.target.value)}
                                                    placeholder="Rezept suchen (Pizza, Pasta …)"
                                                    className="w-full h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 pl-7 pr-2 text-xs text-[#F5EFF3]"
                                                  />
                                                </div>
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    setMobileSlotFilterMode((m) => (m === 'quick_frozen' ? 'all' : 'quick_frozen'))
                                                  }
                                                  className={`h-8 px-2 rounded-md border text-[10px] font-medium whitespace-nowrap shrink-0 ${
                                                    mobileSlotFilterMode === 'quick_frozen'
                                                      ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                                      : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                                                  }`}
                                                >
                                                  TK &amp; Aufwärmen
                                                </button>
                                              </div>
                                              {onRegenerateSlotRecipe && (
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    triggerMobileRegenerateSlot(origIdx, slot, mobileSlotFilterMode);
                                                    setMobileSlotPicker(null);
                                                    setFeedback({
                                                      tone: 'ok',
                                                      text: `Neues Gericht & Einkaufsartikel für ${slot.label} generiert.`,
                                                    });
                                                  }}
                                                  className="w-full min-h-[34px] rounded-md bg-[#6EC494]/15 border border-[#6EC494]/40 text-[11px] font-semibold text-[#6EC494] inline-flex items-center justify-center gap-1.5"
                                                >
                                                  <Sparkles className="w-3.5 h-3.5" />
                                                  Neues Gericht generieren (inkl. Einkauf)
                                                </button>
                                              )}
                                              <div className="divide-y divide-[#F5EFF3]/[0.08] max-h-48 overflow-y-auto">
                                                {slotAlts.map((alt) => (
                                                  <div
                                                    key={alt.recipe.id}
                                                    className="py-1.5 flex items-center justify-between gap-2"
                                                  >
                                                    <div className="min-w-0">
                                                      <p className="font-medium text-[#F5EFF3] truncate">
                                                        {alt.recipe.title}
                                                      </p>
                                                      <p className="text-[10px] text-[#A896A3] tabular-nums">
                                                        {alt.recipe.prepTime}
                                                        {alt.pantryMatchCount > 0 ? ` · ✓ ${alt.pantryMatchCount} Vorrat` : ''}
                                                        {` · ${formatEur(alt.estimatedExtraCostEur)}`}
                                                      </p>
                                                    </div>
                                                    <button
                                                      type="button"
                                                      onClick={() => {
                                                        onReplaceSlotRecipe(origIdx, slot.id, alt.recipe);
                                                        setMobileSlotPicker(null);
                                                        setFeedback({
                                                          tone: 'ok',
                                                          text: `${slot.label} auf „${alt.recipe.title}“ geändert.`,
                                                        });
                                                      }}
                                                      className="min-h-[30px] px-2 rounded-md bg-[#6D214F] text-[10px] font-semibold text-white shrink-0"
                                                    >
                                                      Wählen
                                                    </button>
                                                  </div>
                                                ))}
                                              </div>
                                            </div>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <>
                                    {d.usedFromPantry.length > 0 && (
                                      <p className="text-[11px] text-[#CFC1CB]">
                                        Aus Vorrat: {d.usedFromPantry.join(', ')}
                                      </p>
                                    )}
                                  </>
                                )}

                                {d.buyItems.length > 0 && (
                                  <p className="text-[11px] text-[#E4B45C]">
                                    Einkaufen: {d.buyItems.join(', ')}
                                  </p>
                                )}

                                {onAddQuickMealToDay && !isNoCookDay && (() => {
                                  const selectedCustomSlotId =
                                    slotConfigPool.find((sc) => sc.id === mobileQuickSlotByDay[d.dateIso])?.id ??
                                    slotConfigPool[0]?.id ??
                                    'breakfast';
                                  return (
                                    <div className="pt-0.5 space-y-1.5">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {QUICK_SNACK_PRESETS.slice(0, 3).map((preset) => (
                                          <button
                                            key={preset.id}
                                            type="button"
                                            onClick={() => {
                                              const matchedSlot =
                                                slotConfigPool.find((sc) => sc.slotType === preset.slotType) ||
                                                slotConfigPool[0];
                                              const targetSlotId =
                                                matchedSlot?.id ??
                                                (preset.slotType === 'breakfast'
                                                  ? 'breakfast'
                                                  : preset.slotType === 'lunch'
                                                    ? 'lunch'
                                                    : 'breakfast');
                                              onAddQuickMealToDay(origIdx, { preset, slotId: targetSlotId });
                                              setFeedback({ tone: 'ok', text: `„${preset.title}“ zu ${d.day} hinzugefügt.` });
                                            }}
                                            className="px-2 py-1 rounded-md bg-[#161119] border border-[#F5EFF3]/10 text-[10px] text-[#CFC1CB] hover:text-[#F5EFF3]"
                                          >
                                            + {preset.title}
                                          </button>
                                        ))}
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setMobileQuickIngs([]);
                                            setMobileQuickIngName('');
                                            setMobileQuickIngAmt('');
                                            setMobileQuickDayDate((cur) => (cur === d.dateIso ? null : d.dateIso));
                                          }}
                                          className="px-2 py-1 rounded-md bg-[#161119] border border-[#C94B82]/35 text-[10px] text-[#DE6B9C]"
                                        >
                                          + Eigenes Gericht
                                        </button>
                                      </div>
                                      {mobileQuickDayDate === d.dateIso && (
                                        <form
                                          onSubmit={(e) => {
                                            e.preventDefault();
                                            const clean = mobileQuickCustom.trim();
                                            if (!clean) return;
                                            const pendingIng = mobileQuickIngName.trim()
                                              ? [
                                                  ...mobileQuickIngs,
                                                  {
                                                    name: mobileQuickIngName.trim(),
                                                    ...(mobileQuickIngAmt.trim()
                                                      ? { amount: mobileQuickIngAmt.trim() }
                                                      : {}),
                                                  },
                                                ]
                                              : mobileQuickIngs;
                                            onAddQuickMealToDay(origIdx, {
                                              customTitle: clean,
                                              slotId: selectedCustomSlotId,
                                              customIngredients: pendingIng.length > 0 ? pendingIng : undefined,
                                            });
                                            setMobileQuickCustom('');
                                            setMobileQuickIngs([]);
                                            setMobileQuickIngName('');
                                            setMobileQuickIngAmt('');
                                            setMobileQuickDayDate(null);
                                            setFeedback({ tone: 'ok', text: `„${clean}“ zu ${d.day} hinzugefügt.` });
                                          }}
                                          className="rounded-lg bg-[#161119] border border-[#C94B82]/30 p-2.5 space-y-2"
                                        >
                                          <div className="flex flex-wrap gap-1.5">
                                            {slotConfigPool.length > 0 && (
                                              <select
                                                aria-label="Mahlzeit-Slot"
                                                value={selectedCustomSlotId}
                                                onChange={(e) =>
                                                  setMobileQuickSlotByDay((prev) => ({
                                                    ...prev,
                                                    [d.dateIso]: e.target.value,
                                                  }))
                                                }
                                                className="h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 px-2 text-xs text-[#CFC1CB]"
                                              >
                                                {slotConfigPool.map((sc) => (
                                                  <option key={sc.id} value={sc.id}>
                                                    {sc.label}
                                                  </option>
                                                ))}
                                              </select>
                                            )}
                                            <input
                                              type="text"
                                              value={mobileQuickCustom}
                                              onChange={(e) => setMobileQuickCustom(e.target.value)}
                                              placeholder="Eigenes Gericht, z. B. Spinatlasagne"
                                              className="flex-1 min-w-[150px] h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 px-2.5 text-xs text-[#F5EFF3]"
                                            />
                                          </div>

                                          <div className="space-y-1.5 border-t border-[#F5EFF3]/10 pt-1.5">
                                            <p className="text-[10px] font-medium text-[#A896A3]">
                                              Zutaten-Unterslot (optional — landet automatisch im Einkauf):
                                            </p>
                                            {mobileQuickIngs.length > 0 && (
                                              <div className="flex flex-wrap gap-1">
                                                {mobileQuickIngs.map((qi, qIdx) => (
                                                  <span
                                                    key={`mqi-${qIdx}`}
                                                    className="inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 py-0.5 text-[10px] text-[#F5EFF3]"
                                                  >
                                                    {qi.name}
                                                    {qi.amount ? ` (${qi.amount})` : ''}
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        setMobileQuickIngs((prev) =>
                                                          prev.filter((_, idx) => idx !== qIdx)
                                                        )
                                                      }
                                                      className="text-[#A896A3] hover:text-[#E66A6A]"
                                                    >
                                                      <X className="w-2.5 h-2.5" />
                                                    </button>
                                                  </span>
                                                ))}
                                              </div>
                                            )}
                                            <div className="flex gap-1">
                                              <input
                                                type="text"
                                                value={mobileQuickIngName}
                                                onChange={(e) => setMobileQuickIngName(e.target.value)}
                                                placeholder="Zutat, z. B. Spinat"
                                                className="flex-1 min-w-0 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-[11px] text-[#F5EFF3]"
                                              />
                                              <input
                                                type="text"
                                                value={mobileQuickIngAmt}
                                                onChange={(e) => setMobileQuickIngAmt(e.target.value)}
                                                placeholder="Menge"
                                                className="w-20 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-[11px] text-[#F5EFF3]"
                                              />
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  const cleanName = mobileQuickIngName.trim();
                                                  if (!cleanName) return;
                                                  setMobileQuickIngs((prev) => [
                                                    ...prev,
                                                    {
                                                      name: cleanName,
                                                      ...(mobileQuickIngAmt.trim()
                                                        ? { amount: mobileQuickIngAmt.trim() }
                                                        : {}),
                                                    },
                                                  ]);
                                                  setMobileQuickIngName('');
                                                  setMobileQuickIngAmt('');
                                                }}
                                                className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 text-[11px] text-[#DE6B9C] font-semibold"
                                              >
                                                + Zutat
                                              </button>
                                            </div>
                                          </div>

                                          <button
                                            type="submit"
                                            className="w-full h-8 rounded-lg bg-[#C94B82] text-xs font-semibold text-white"
                                          >
                                            Gericht eintragen
                                          </button>
                                        </form>
                                      )}
                                    </div>
                                  );
                                })()}

                                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                  {onAddShoppingItem && d.buyItems.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        for (const b of d.buyItems) {
                                          onAddShoppingItem(b, d.storeHint && d.storeHint !== 'Vorrat' ? d.storeHint : undefined);
                                        }
                                        setFeedback({ tone: 'ok', text: `${d.buyItems.length} Zutat(en) auf die Liste gesetzt.` });
                                      }}
                                      className="min-h-[36px] px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#6EC494] inline-flex items-center gap-1"
                                    >
                                      <ShoppingBasket className="w-3.5 h-3.5" />
                                      + Einkauf
                                    </button>
                                  )}
                                  {onReplanDay && (
                                    <button
                                      type="button"
                                      onClick={() => onReplanDay(origIdx, d.mealTitle)}
                                      className="min-h-[36px] px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#CFC1CB] inline-flex items-center gap-1"
                                    >
                                      <RefreshCw className="w-3.5 h-3.5 text-[#DE6B9C]" />
                                      Tag neu planen
                                    </button>
                                  )}
                                </div>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                </div>
              ) : renderParitySection ? (
                <div>{renderParitySection('planner')}</div>
              ) : null}
              </AppErrorBoundary>
            ) : shoppingSubTab === 'offers' ? (
              <div className="space-y-3">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h1 className="font-serif text-2xl font-medium text-[#F5EFF3]">Angebote</h1>
                      <p className="text-xs text-[#A896A3] tabular-nums">
                        {filteredMobileOffers.length} von {offers.length} aktiv
                        {activeOfferExclusions.excludedGroups.length + activeOfferExclusions.excludedKeywords.length > 0
                          ? ` · ${activeOfferExclusions.excludedGroups.length + activeOfferExclusions.excludedKeywords.length} Ausschlüsse`
                          : ''}
                      </p>
                    </div>
                    {renderParitySection && (
                      <button
                        type="button"
                        onClick={() => {
                          setTab('more');
                          setActiveMoreSection('offers');
                        }}
                        className="min-h-[44px] px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] shrink-0"
                      >
                        Vollansicht
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {onFetchWeeklyOffers && (
                      <button
                        type="button"
                        disabled={mobileOffersFetching}
                        onClick={async () => {
                          setMobileOffersFetching(true);
                          setMobileOfferHint('');
                          try {
                            const rep = await onFetchWeeklyOffers(offerStoreFilter);
                            if (rep) {
                              setMobileOfferHint(`${rep.total} Angebote geladen.`);
                            } else {
                              setMobileOfferHint('Angebote aktualisiert.');
                            }
                          } catch (err) {
                            setMobileOfferHint(err instanceof Error ? err.message : 'Abruf fehlgeschlagen.');
                          } finally {
                            setMobileOffersFetching(false);
                          }
                        }}
                        className="min-h-[44px] px-3.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5"
                      >
                        {mobileOffersFetching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                        {mobileOffersFetching ? 'Lade …' : 'Abrufen'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowMobileOfferFilters((v) => !v)}
                      aria-expanded={showMobileOfferFilters}
                      className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${
                        showMobileOfferFilters ||
                        offerMatchOnly ||
                        Boolean(offerMaxPriceInput) ||
                        Boolean(offerMinDiscountInput) ||
                        activeOfferExclusions.excludedGroups.length + activeOfferExclusions.excludedKeywords.length > 0
                          ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                          : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                      }`}
                    >
                      <Filter className="w-3.5 h-3.5 text-[#DE6B9C]" />
                      Filter
                    </button>
                    <button
                      type="button"
                      aria-expanded={showMobileOfferTools}
                      onClick={() => setShowMobileOfferTools((v) => !v)}
                      className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${
                        showMobileOfferTools || showMobileManualOffer || showMobileCustomStore || showMobileOfferReport
                          ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                          : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                      }`}
                    >
                      <MoreHorizontal className="w-3.5 h-3.5 text-[#DE6B9C]" />
                      Optionen
                    </button>
                  </div>

                  {showMobileOfferTools && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {onFetchWeeklyOffers && (
                        <button
                          type="button"
                          disabled={mobileOffersFetching}
                          onClick={async () => {
                            setMobileOffersFetching(true);
                            setMobileOfferHint('');
                            try {
                              const rep = await onFetchWeeklyOffers('Alle', {
                                fetchAllCatalog: true,
                                allStoreNames: EXPANDED_STORE_CATALOG,
                              });
                              if (rep) {
                                setMobileOfferHint(`${rep.total} Angebote aus allen Katalog-Märkten geladen.`);
                              } else {
                                setMobileOfferHint('Alle Katalog-Märkte aktualisiert.');
                              }
                            } catch (err) {
                              setMobileOfferHint(err instanceof Error ? err.message : 'Abruf fehlgeschlagen.');
                            } finally {
                              setMobileOffersFetching(false);
                            }
                          }}
                          className="min-h-[44px] px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] disabled:opacity-50"
                        >
                          Alle Katalog-Märkte
                        </button>
                      )}
                      {onEnrichOfferImages && (
                        <button
                          type="button"
                          disabled={mobileEnrichOffersBusy}
                          onClick={async () => {
                            setMobileEnrichOffersBusy(true);
                            try {
                              const msg = await onEnrichOfferImages({ forceRefresh: true });
                              setMobileOfferHint(msg || 'Angebotsbilder aktualisiert.');
                            } finally {
                              setMobileEnrichOffersBusy(false);
                            }
                          }}
                          className="min-h-[44px] px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 text-xs font-medium text-[#DE6B9C] inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          {mobileEnrichOffersBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <ImageDown className="w-3.5 h-3.5" />
                          )}
                          Bilder neu laden
                        </button>
                      )}
                      {onAddManualOffer && (
                        <button
                          type="button"
                          aria-expanded={showMobileManualOffer}
                          onClick={() => {
                            setShowMobileManualOffer((v) => !v);
                            setShowMobileCustomStore(false);
                            setShowMobileOfferReport(false);
                          }}
                          className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1 ${
                            showMobileManualOffer
                              ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                              : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                          }`}
                        >
                          <Plus className="w-3.5 h-3.5 text-[#DE6B9C]" />
                          Angebot
                        </button>
                      )}
                      {onAddCustomStore && (
                        <button
                          type="button"
                          aria-expanded={showMobileCustomStore}
                          onClick={() => {
                            setShowMobileCustomStore((v) => !v);
                            setShowMobileManualOffer(false);
                            setShowMobileOfferReport(false);
                          }}
                          className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1 ${
                            showMobileCustomStore
                              ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                              : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                          }`}
                        >
                          <Store className="w-3.5 h-3.5 text-[#6EC494]" />
                          + Markt
                        </button>
                      )}
                      {lastOfferFetchReport && (
                        <button
                          type="button"
                          aria-expanded={showMobileOfferReport}
                          onClick={() => setShowMobileOfferReport((v) => !v)}
                          className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1 ${
                            showMobileOfferReport
                              ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                              : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                          }`}
                        >
                          <ClipboardList className="w-3.5 h-3.5 text-[#A896A3]" />
                          Bericht
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {externalPhotosBlocked && activePhotoMode === 'real_only' && (onEnableExternalPhotosAndEnrich || onChangePhotoMode) && (
                  <div className="rounded-xl bg-[#1D1620] border border-[#E4B45C]/35 p-3 space-y-2 text-xs">
                    <p className="text-[#F5EFF3]">
                      Externe Produktbilder sind aktuell durch deine Datenschutz-Einstellung blockiert.
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {externalPhotosBlocked && onEnableExternalPhotosAndEnrich && (
                        <button
                          type="button"
                          disabled={mobileEnrichOffersBusy}
                          onClick={async () => {
                            setMobileEnrichOffersBusy(true);
                            try {
                              const msg = await onEnableExternalPhotosAndEnrich('offers');
                              setMobileOfferHint(msg || 'Externe Fotos aktiviert & geladen.');
                            } finally {
                              setMobileEnrichOffersBusy(false);
                            }
                          }}
                          className="min-h-[34px] px-2.5 rounded-lg bg-[#C94B82] text-[11px] font-semibold text-[#F5EFF3]"
                        >
                          Externe Fotos aktivieren &amp; laden
                        </button>
                      )}
                      {onChangePhotoMode && (
                        <button
                          type="button"
                          onClick={() => onChangePhotoMode('all')}
                          className="min-h-[34px] px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 text-[11px] font-medium text-[#F5EFF3]"
                        >
                          Studio-Fotos zeigen
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {mobileOfferHint && (
                  <p role="status" className="text-xs text-[#6EC494] bg-[#1D1620] border border-[#6EC494]/35 rounded-lg px-3 py-2">
                    {mobileOfferHint}
                  </p>
                )}

                {showMobileOfferReport && lastOfferFetchReport && (
                  <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/12 p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#F5EFF3]">Letzter Abrufbericht</span>
                      <span className="text-[11px] text-[#A896A3] tabular-nums">
                        {lastOfferFetchReport.total} Angebote
                      </span>
                    </div>
                    <div className="space-y-1.5 max-h-56 overflow-y-auto">
                      {(lastOfferFetchReport.storeReports ?? []).map((src, i) => {
                        const badge = getOfferSourceStatusBadge(src.status, { compact: true });
                        return (
                          <div
                            key={`${src.store}-${i}`}
                            className="rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 p-2 space-y-0.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-[#F5EFF3] truncate">{src.store}</span>
                              <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold shrink-0 ${badge.className}`}>
                                {badge.label}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#A896A3] tabular-nums">
                              {src.savedCount} Artikel{src.note || src.error ? ` · ${src.note || src.error}` : ''}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {showMobileManualOffer && onAddManualOffer && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const cleanName = manualOfferName.trim();
                      const price = parseGermanFloat(manualOfferPrice);
                      if (!cleanName || !Number.isFinite(price) || price <= 0) {
                        setMobileOfferHint('Bitte Produktnamen und gültigen Aktionspreis angeben.');
                        return;
                      }
                      const orig = parseGermanFloat(manualOfferOrigPrice);
                      const unitStr = manualOfferUnit.trim() || '1 Stk';
                      const derivedCat: OfferCategory =
                        manualOfferCategory === 'auto'
                          ? deriveOfferCategory(cleanName, '', unitStr)
                          : manualOfferCategory;
                      const roundedPrice = Math.round(price * 100) / 100;
                      onAddManualOffer({
                        product: cleanName,
                        store: manualOfferStore,
                        price: roundedPrice,
                        originalPrice: Number.isFinite(orig) && orig > price ? Math.round(orig * 100) / 100 : undefined,
                        unit: unitStr,
                        basePrice: computeNormalizedUnitPrice(roundedPrice, unitStr, cleanName)?.label ?? '',
                        weekKey: getIsoWeekKeyForDate(todayIso),
                        validUntil: addDaysIso(todayIso, 6),
                        iconKey: resolveIngredientIconKey(cleanName),
                        offerCategory: derivedCat,
                      });
                      setManualOfferName('');
                      setManualOfferPrice('');
                      setManualOfferOrigPrice('');
                      setManualOfferUnit('');
                      setShowMobileManualOffer(false);
                      setMobileOfferHint(`Angebot „${cleanName}“ (${manualOfferStore}) gespeichert.`);
                    }}
                    className="rounded-xl bg-[#1D1620] border border-[#C94B82]/40 p-3 space-y-2.5 text-xs"
                  >
                    <p className="font-semibold text-[#F5EFF3]">Eigenes Angebot erfassen</p>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        value={manualOfferName}
                        onChange={(e) => setManualOfferName(e.target.value)}
                        placeholder="Produkt (z. B. Butter)"
                        className="col-span-2 min-h-[38px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
                      />
                      <select
                        value={manualOfferStore}
                        onChange={(e) => setManualOfferStore(e.target.value)}
                        aria-label="Markt"
                        className="min-h-[38px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                      >
                        {storeOptions.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={manualOfferUnit}
                        onChange={(e) => setManualOfferUnit(e.target.value)}
                        placeholder="Menge (z. B. 250g)"
                        className="min-h-[38px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        required
                        value={manualOfferPrice}
                        onChange={(e) => setManualOfferPrice(e.target.value)}
                        placeholder="Aktionspreis € *"
                        className="min-h-[38px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        value={manualOfferOrigPrice}
                        onChange={(e) => setManualOfferOrigPrice(e.target.value)}
                        placeholder="Vorher € (optional)"
                        className="min-h-[38px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                      />
                    </div>
                    <select
                      value={manualOfferCategory}
                      onChange={(e) => setManualOfferCategory(e.target.value as 'auto' | OfferCategory)}
                      aria-label="Angebotskategorie"
                      className="w-full min-h-[38px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                    >
                      <option value="auto">Kategorie automatisch erkennen</option>
                      {OFFER_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        className="flex-1 min-h-[38px] rounded-lg bg-[#C94B82] text-xs font-semibold text-[#F5EFF3]"
                      >
                        Angebot speichern
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowMobileManualOffer(false)}
                        className="min-h-[38px] px-3 rounded-lg bg-[#241B28] text-xs text-[#CFC1CB]"
                      >
                        Abbrechen
                      </button>
                    </div>
                  </form>
                )}

                {showMobileCustomStore && onAddCustomStore && (
                  <div className="rounded-xl bg-[#1D1620] border border-[#6EC494]/35 p-3 space-y-2.5 text-xs">
                    <p className="font-semibold text-[#F5EFF3]">Eigenen Markt &amp; Prospektquelle anlegen</p>
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={customStoreName}
                        onChange={(e) => setCustomStoreName(e.target.value)}
                        placeholder="Marktname (z. B. BioMarkt vor Ort)"
                        className="w-full min-h-[38px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                      />
                      <input
                        type="url"
                        value={customStoreUrl}
                        onChange={(e) => setCustomStoreUrl(e.target.value)}
                        placeholder="Prospekt-URL (optional)"
                        className="w-full min-h-[38px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                      />
                      <input
                        type="text"
                        value={customStoreQuery}
                        onChange={(e) => setCustomStoreQuery(e.target.value)}
                        placeholder="Suchbegriff (optional)"
                        className="w-full min-h-[38px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                      />
                    </div>
                    {customStoreErr && <p className="text-[11px] text-[#F5B5B5]">{customStoreErr}</p>}
                    {customStoreProbe && (
                      <div className="rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 p-2 space-y-1">
                        <span className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-semibold ${getOfferSourceStatusBadge(customStoreProbe.status, { compact: true }).className}`}>
                          {getOfferSourceStatusBadge(customStoreProbe.status, { compact: true }).label}
                        </span>
                        <p className="text-[11px] text-[#CFC1CB]">{customStoreProbe.message}</p>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {onProbeCustomStore && (
                        <button
                          type="button"
                          disabled={customStoreBusy || !customStoreName.trim()}
                          onClick={async () => {
                            setCustomStoreBusy(true);
                            setCustomStoreErr('');
                            try {
                              const probe = await onProbeCustomStore({
                                store: customStoreName.trim(),
                                flyerUrl: customStoreUrl.trim(),
                                searchQuery: customStoreQuery.trim(),
                              });
                              setCustomStoreProbe(probe);
                            } catch (err) {
                              setCustomStoreErr(err instanceof Error ? err.message : 'Prüfung fehlgeschlagen.');
                            } finally {
                              setCustomStoreBusy(false);
                            }
                          }}
                          className="min-h-[36px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#CFC1CB] disabled:opacity-50"
                        >
                          Quelle prüfen
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={customStoreBusy || !customStoreName.trim()}
                        onClick={async () => {
                          setCustomStoreBusy(true);
                          setCustomStoreErr('');
                          try {
                            await onAddCustomStore({
                              name: customStoreName.trim(),
                              flyerUrl: customStoreUrl.trim(),
                              searchQuery: customStoreQuery.trim(),
                              lastProbeStatus: customStoreProbe?.status,
                              lastProbeNote: customStoreProbe?.message,
                            });
                            setMobileOfferHint(`Markt „${customStoreName.trim()}“ hinzugefügt.`);
                            setCustomStoreName('');
                            setCustomStoreUrl('');
                            setCustomStoreQuery('');
                            setCustomStoreProbe(null);
                            setShowMobileCustomStore(false);
                          } catch (err) {
                            setCustomStoreErr(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
                          } finally {
                            setCustomStoreBusy(false);
                          }
                        }}
                        className="flex-1 min-h-[36px] px-3 rounded-lg bg-[#6D214F] text-xs font-semibold text-[#F5EFF3] disabled:opacity-50"
                      >
                        Markt speichern
                      </button>
                    </div>
                    {customStores.length > 0 && (
                      <div className="pt-2 border-t border-[#F5EFF3]/10 space-y-1.5">
                        <p className="text-[11px] font-semibold text-[#A896A3]">Eigene Märkte ({customStores.length})</p>
                        {customStores.map((cs) => {
                          const badge = getOfferSourceStatusBadge(cs.lastProbeStatus, { compact: true });
                          return (
                            <div
                              key={cs.id}
                              className="flex items-center justify-between gap-2 rounded-lg bg-[#241B28] px-2.5 py-1.5"
                            >
                              <div className="min-w-0">
                                <p className="font-medium text-[#F5EFF3] truncate">{cs.name}</p>
                                <span className={`inline-block px-1.5 py-0.5 rounded border text-[10px] ${badge.className}`}>
                                  {badge.label}
                                </span>
                              </div>
                              {onDeleteCustomStore && (
                                <button
                                  type="button"
                                  onClick={() => void onDeleteCustomStore(cs.id, cs.name)}
                                  aria-label={`${cs.name} entfernen`}
                                  className="min-w-[32px] min-h-[32px] rounded-md text-[#A896A3] hover:text-[#F5B5B5] inline-flex items-center justify-center"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {showMobileOfferFilters && (
                  <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3 space-y-3 text-xs">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-[#A896A3] mb-1">Sortierung</label>
                        <select
                          value={offerSortBy}
                          onChange={(e) =>
                            setOfferSortBy(e.target.value as 'price' | 'unit_price' | 'discount' | 'store')
                          }
                          className="w-full min-h-[36px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                        >
                          <option value="price">Niedrigster Preis</option>
                          <option value="unit_price">Grundpreis (€/kg, €/l)</option>
                          <option value="discount">Größter Rabatt (%)</option>
                          <option value="store">Nach Markt</option>
                        </select>
                      </div>
                      <div className="flex flex-col justify-end">
                        <button
                          type="button"
                          aria-pressed={offerMatchOnly}
                          onClick={() => setOfferMatchOnly((v) => !v)}
                          className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-medium ${
                            offerMatchOnly
                              ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                              : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                          }`}
                        >
                          {offerMatchOnly ? '✓ ' : ''}Passend zu Liste / Vorrat
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={offerMaxPriceInput}
                        onChange={(e) => setOfferMaxPriceInput(e.target.value)}
                        placeholder="Max. Preis € (z. B. 3,00)"
                        aria-label="Maximalpreis in Euro"
                        className="min-h-[36px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        value={offerMinDiscountInput}
                        onChange={(e) => setOfferMinDiscountInput(e.target.value)}
                        placeholder="Min. Rabatt % (z. B. 20)"
                        aria-label="Mindestrabatt in Prozent"
                        className="min-h-[36px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                      />
                    </div>

                    {onChangePhotoMode && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#CFC1CB]">Bilddarstellung</span>
                        <select
                          aria-label="Bildmodus für Angebote"
                          value={activePhotoMode}
                          onChange={(e) => onChangePhotoMode(e.target.value as PhotoMode)}
                          className="min-h-[36px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                        >
                          <option value="all">Echte + Studiofotos</option>
                          <option value="real_only">Nur echte Fotos</option>
                          <option value="icons_only">Nur lokale Symbole</option>
                        </select>
                      </div>
                    )}

                    {preferences && onUpdatePreferences && (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          aria-pressed={preferences.includeSnacksInOffers}
                          onClick={() =>
                            onUpdatePreferences({ includeSnacksInOffers: !preferences.includeSnacksInOffers })
                          }
                          className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium ${
                            preferences.includeSnacksInOffers
                              ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                              : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#A896A3]'
                          }`}
                        >
                          {preferences.includeSnacksInOffers ? '✓ Snacks & Getränke' : 'Snacks aus'}
                        </button>
                        <button
                          type="button"
                          aria-pressed={preferences.includeNonFoodInOffers}
                          onClick={() =>
                            onUpdatePreferences({ includeNonFoodInOffers: !preferences.includeNonFoodInOffers })
                          }
                          className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium ${
                            preferences.includeNonFoodInOffers
                              ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                              : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#A896A3]'
                          }`}
                        >
                          {preferences.includeNonFoodInOffers ? '✓ Non-Food & Drogerie' : 'Non-Food aus'}
                        </button>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#F5EFF3]">Produkte ausblenden</span>
                        {onClearOffers && offers.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              onClearOffers(offerStoreFilter);
                              setMobileOfferHint(
                                offerStoreFilter === 'Alle'
                                  ? 'Alle geladenen Angebote geleert.'
                                  : `Angebote für ${offerStoreFilter} geleert.`
                              );
                            }}
                            className="text-[11px] text-[#F5B5B5] hover:underline"
                          >
                            {offerStoreFilter === 'Alle' ? 'Alle Angebote leeren' : `${offerStoreFilter}-Angebote leeren`}
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {OFFER_EXCLUSION_PRESETS.map((preset) => {
                          const active = activeOfferExclusions.excludedGroups.includes(preset.key);
                          return (
                            <button
                              key={preset.key}
                              type="button"
                              aria-pressed={active}
                              onClick={() => {
                                const nextGroups: OfferExclusionGroupKey[] = active
                                  ? activeOfferExclusions.excludedGroups.filter((k) => k !== preset.key)
                                  : [...activeOfferExclusions.excludedGroups, preset.key];
                                setMobileOfferExclusions({
                                  ...activeOfferExclusions,
                                  excludedGroups: nextGroups,
                                });
                              }}
                              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium ${
                                active
                                  ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                  : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                              }`}
                            >
                              {active ? '✓ ' : '− '}
                              {preset.shortLabel}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const kw = offerKeywordInput.trim();
                          if (!kw) return;
                          if (
                            !activeOfferExclusions.excludedKeywords.some(
                              (existing) => existing.toLowerCase() === kw.toLowerCase()
                            )
                          ) {
                            setMobileOfferExclusions({
                              ...activeOfferExclusions,
                              excludedKeywords: [...activeOfferExclusions.excludedKeywords, kw],
                            });
                          }
                          setOfferKeywordInput('');
                        }}
                        className="flex gap-1.5"
                      >
                        <input
                          type="text"
                          value={offerKeywordInput}
                          onChange={(e) => setOfferKeywordInput(e.target.value)}
                          placeholder="Stichwort sperren (z. B. Energydrink)"
                          className="flex-1 min-w-0 min-h-[36px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                        />
                        <button
                          type="submit"
                          className="min-h-[36px] px-3 rounded-lg bg-[#6D214F] text-xs font-medium text-[#F5EFF3] shrink-0"
                        >
                          Sperren
                        </button>
                      </form>
                      {activeOfferExclusions.excludedKeywords.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {activeOfferExclusions.excludedKeywords.map((kw) => (
                            <button
                              key={kw}
                              type="button"
                              onClick={() =>
                                setMobileOfferExclusions({
                                  ...activeOfferExclusions,
                                  excludedKeywords: activeOfferExclusions.excludedKeywords.filter((k) => k !== kw),
                                })
                              }
                              className="px-2 py-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 text-[11px] text-[#CFC1CB] inline-flex items-center gap-1"
                            >
                              <span>{kw}</span>
                              <X className="w-3 h-3 text-[#DE6B9C]" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => setOfferStoreFilter('Alle')}
                    aria-pressed={offerStoreFilter === 'Alle'}
                    className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium shrink-0 whitespace-nowrap ${
                      offerStoreFilter === 'Alle'
                        ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                        : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                    }`}
                  >
                    Alle Märkte
                  </button>
                  {storeOptions.map((s) => {
                    const count = visibleOfferCountsByStore.get(s) ?? 0;
                    const total = totalOfferCountsByStore.get(s) ?? 0;
                    const customCfg = customStores.find((cs) => storeMatches(cs.name, s));
                    const emptyMeta = getStoreEmptyBadgeMeta(s, total, count, lastOfferFetchReport, customCfg);
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setOfferStoreFilter(s)}
                        aria-pressed={offerStoreFilter === s}
                        className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 tabular-nums shrink-0 whitespace-nowrap ${
                          offerStoreFilter === s
                            ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                            : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                        }`}
                      >
                        <span>{s}</span>
                        {count > 0 ? (
                          <span className="text-[10px] opacity-80">({count})</span>
                        ) : (
                          emptyMeta && (
                            <span
                              className={`rounded border px-1 py-0.5 text-[9px] font-semibold ${
                                emptyMeta.tone === 'error'
                                  ? 'bg-[#E66A6A]/18 text-[#F5B5B5] border-[#E66A6A]/40'
                                  : emptyMeta.tone === 'warn'
                                    ? 'bg-[#E4B45C]/18 text-[#E4B45C] border-[#E4B45C]/40'
                                    : 'bg-[#F5EFF3]/10 text-[#A896A3] border-[#F5EFF3]/15'
                              }`}
                            >
                              {emptyMeta.tag}
                            </span>
                          )
                        )}
                      </button>
                    );
                  })}
                </div>

                <input
                  type="search"
                  value={offerSearch}
                  onChange={(e) => setOfferSearch(e.target.value)}
                  placeholder="Angebote durchsuchen …"
                  aria-label="Angebote durchsuchen"
                  className="w-full min-h-[42px] rounded-xl bg-[#1D1620] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
                />

                {filteredMobileOffers.length === 0 ? (
                  (() => {
                    const single = offerStoreFilter !== 'Alle' ? offerStoreFilter : null;
                    const totalForStore = single ? totalOfferCountsByStore.get(single) ?? 0 : offers.length;
                    const customCfg = single
                      ? customStores.find((cs) => storeMatches(cs.name, single))
                      : undefined;
                    const meta = single
                      ? getStoreEmptyBadgeMeta(single, totalForStore, 0, lastOfferFetchReport, customCfg)
                      : null;
                    return (
                      <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 text-center space-y-2.5">
                        <p className="text-sm font-medium text-[#F5EFF3]">
                          {single ? `Keine sichtbaren Angebote für ${single}` : 'Keine passenden Angebote gefunden.'}
                        </p>
                        {meta && <p className="text-xs text-[#A896A3] leading-relaxed">{meta.explanation}</p>}
                        <div className="flex flex-wrap justify-center gap-2 pt-1">
                          {single && onFetchWeeklyOffers && (
                            <button
                              type="button"
                              disabled={mobileOffersFetching}
                              onClick={async () => {
                                setMobileOffersFetching(true);
                                setMobileOfferHint('');
                                try {
                                  const rep = await onFetchWeeklyOffers(single);
                                  setMobileOfferHint(
                                    rep ? `${rep.total} Angebote für ${single} geladen.` : `${single} aktualisiert.`
                                  );
                                } catch (err) {
                                  setMobileOfferHint(err instanceof Error ? err.message : 'Abruf fehlgeschlagen.');
                                } finally {
                                  setMobileOffersFetching(false);
                                }
                              }}
                              className="min-h-[38px] px-3 rounded-lg bg-[#6D214F] text-xs font-semibold text-[#F5EFF3]"
                            >
                              {single} abrufen
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setTab('camera')}
                            className="min-h-[38px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#CFC1CB]"
                          >
                            Prospekt scannen
                          </button>
                        </div>
                      </div>
                    );
                  })()
                ) : (() => {
                  const groupedMobileOffers = groupOffersAcrossMarkets(filteredMobileOffers);
                  const displayOfferRows = mobileOffersGroupByProduct
                    ? groupedMobileOffers.slice(0, mobileOffersLimit).map((g) => ({
                        offer: g.primary,
                        group: g,
                      }))
                    : filteredMobileOffers.slice(0, mobileOffersLimit).map((o) => ({
                        offer: o,
                        group: null,
                      }));
                  const totalDisplayCount = mobileOffersGroupByProduct
                    ? groupedMobileOffers.length
                    : filteredMobileOffers.length;
                  return (
                  <>
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="inline-flex rounded-lg bg-[#161119] p-0.5 border border-[#F5EFF3]/10">
                      <button
                        type="button"
                        onClick={() => setMobileOffersGroupByProduct(true)}
                        aria-pressed={mobileOffersGroupByProduct}
                        className={`min-h-[36px] px-2.5 rounded-md font-medium ${
                          mobileOffersGroupByProduct ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#A896A3]'
                        }`}
                      >
                        Nach Produkt ({groupedMobileOffers.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setMobileOffersGroupByProduct(false)}
                        aria-pressed={!mobileOffersGroupByProduct}
                        className={`min-h-[36px] px-2.5 rounded-md font-medium ${
                          !mobileOffersGroupByProduct ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#A896A3]'
                        }`}
                      >
                        Einzeln ({filteredMobileOffers.length})
                      </button>
                    </div>
                  </div>
                  <ul className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07] overflow-hidden">
                    {displayOfferRows.map(({ offer, group }) => {
                      const discPct = computeDiscountPercent(offer.price, offer.originalPrice);
                      const unitPrice = computeNormalizedUnitPrice(
                        offer.price,
                        offer.unit,
                        offer.product,
                        offer.basePrice
                      );
                      const busyReload = reloadingOfferId === offer.id;
                      const isGroupExpanded = Boolean(group && expandedOfferGroupKeys[group.groupKey]);
                      const hasAlternatives = Boolean(group && group.otherMarkets.length > 0);
                      const maxDiff = hasAlternatives
                        ? group!.otherMarkets[group!.otherMarkets.length - 1]!.priceDiffEur
                        : 0;
                      return (
                        <li key={group ? group.groupKey : offer.id} className="px-3.5 py-3 space-y-2">
                          <div className="flex items-start gap-2.5">
                            <ProductGlyph
                              iconKey={offer.iconKey || resolveIngredientIconKey(offer.product)}
                              customImageDataUrl={offer.imageUrl}
                              size="sm"
                              label={offer.product}
                              amount={offer.unit}
                              zoomable
                            />
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-[#F5EFF3] leading-snug line-clamp-2">
                                {offer.product}
                              </p>
                              <p className="mt-0.5 text-[11px] text-[#A896A3] truncate tabular-nums">
                                <span className="text-[#CFC1CB]">
                                  {group ? formatGroupedStoreSummary(group) : offer.store}
                                </span>
                                {group && hasAlternatives && (
                                  <span className="text-[#6EC494]"> (günstigster)</span>
                                )}
                                {offer.unit ? ` · ${offer.unit}` : ''}
                                {unitPrice ? ` · ${unitPrice.label}` : ''}
                              </p>
                            </div>
                            <div className="text-right shrink-0 tabular-nums">
                              {discPct > 0 && (
                                <span className="block text-[10px] font-semibold text-[#6EC494]">−{discPct} %</span>
                              )}
                              <span className="text-sm font-semibold text-[#F5EFF3] whitespace-nowrap">
                                {formatEur(offer.price)}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            {onUpsertStapleRule && (() => {
                              const matched = stapleRules.find(
                                (r) =>
                                  r.enabled &&
                                  (matchesWithSynonyms(r.name, offer.product) ||
                                    (r.preferredVariant &&
                                      matchesWithSynonyms(r.preferredVariant, offer.product)))
                              );
                              return (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const invCat = mapOfferCategoryToInventoryCategory(
                                      offer.offerCategory,
                                      offer.product
                                    );
                                    const group = inferStapleGroup(offer.product, invCat);
                                    onUpsertStapleRule({
                                      id: matched?.id,
                                      name: matched?.name || offer.product,
                                      minQuantity: matched?.minQuantity ?? 1,
                                      defaultAmount: matched?.defaultAmount || offer.unit || '1 Packung',
                                      category: matched?.category || invCat,
                                      preferredStore: offer.store,
                                      enabled: true,
                                      group: matched?.group || group,
                                      liked: matched ? !matched.liked : true,
                                      preferredVariant: offer.product,
                                      buyStrategy: matched?.buyStrategy ?? inferDefaultBuyStrategy(group),
                                    });
                                    setMobileOfferHint(
                                      matched?.liked
                                        ? `„${offer.product}“ von Favoriten entfernt.`
                                        : `„${offer.product}“ als Favorit & regelmäßiger Bedarf gespeichert.`
                                    );
                                  }}
                                  aria-label={`${offer.product} als Stammartikel merken`}
                                  className={`min-h-[44px] px-3 rounded-lg bg-[#241B28] border text-xs font-medium inline-flex items-center gap-1.5 ${
                                    matched?.liked
                                      ? 'border-[#C94B82]/55 text-[#F092BA]'
                                      : 'border-[#F5EFF3]/12 text-[#CFC1CB]'
                                  }`}
                                >
                                  <BookmarkPlus className="w-3.5 h-3.5" />
                                  {matched?.liked ? 'Gemerkt' : 'Merken'}
                                </button>
                              );
                            })()}
                            {(onAddOfferToShopping || onAddShoppingItem) && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (onAddOfferToShopping) {
                                    onAddOfferToShopping(offer);
                                  } else if (onAddShoppingItem) {
                                    onAddShoppingItem(
                                      offer.unit ? `${offer.product} ${offer.unit}` : offer.product,
                                      offer.store
                                    );
                                  }
                                  setMobileOfferHint(`„${offer.product}“ auf die Einkaufsliste gesetzt.`);
                                }}
                                className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#DE6B9C] inline-flex items-center gap-1.5"
                              >
                                <ShoppingBasket className="w-3.5 h-3.5" />
                                Auf Liste
                              </button>
                            )}
                            <button
                              type="button"
                              aria-expanded={expandedOfferRowId === offer.id}
                              aria-label={`Weitere Aktionen für ${offer.product}`}
                              onClick={() =>
                                setExpandedOfferRowId((prev) => (prev === offer.id ? null : offer.id))
                              }
                              className={`min-w-[44px] min-h-[44px] rounded-lg border inline-flex items-center justify-center ${
                                expandedOfferRowId === offer.id
                                  ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                                  : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#A896A3] hover:text-[#F5EFF3]'
                              }`}
                            >
                              <MoreHorizontal className="w-4 h-4" />
                            </button>
                          </div>
                          {expandedOfferRowId === offer.id && (
                            <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-[#F5EFF3]/[0.07] pt-2">
                              {onReloadSingleOfferPhoto && (
                                <button
                                  type="button"
                                  disabled={busyReload}
                                  onClick={async () => {
                                    setReloadingOfferId(offer.id);
                                    try {
                                      const url = await onReloadSingleOfferPhoto(offer.id);
                                      setMobileOfferHint(
                                        url
                                          ? `Neues Foto für „${offer.product}“ geladen.`
                                          : `Kein anderes Online-Foto für „${offer.product}“ gefunden.`
                                      );
                                    } finally {
                                      setReloadingOfferId(null);
                                    }
                                  }}
                                  aria-label={`Foto für ${offer.product} neu laden`}
                                  className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#CFC1CB] inline-flex items-center gap-1.5 disabled:opacity-50"
                                >
                                  {busyReload ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#DE6B9C]" />
                                  ) : (
                                    <RefreshCw className="w-3.5 h-3.5 text-[#DE6B9C]" />
                                  )}
                                  Foto
                                </button>
                              )}
                              {onClearOfferPhoto && offer.imageUrl && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClearOfferPhoto(offer.id);
                                    setMobileOfferHint(`Foto von „${offer.product}“ entfernt.`);
                                  }}
                                  aria-label={`Foto von ${offer.product} entfernen`}
                                  className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#A896A3] hover:text-[#F5EFF3]"
                                >
                                  Foto aus
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  const clean = offer.product.trim();
                                  if (!clean) return;
                                  if (
                                    !activeOfferExclusions.excludedKeywords.some(
                                      (k) => k.toLowerCase() === clean.toLowerCase()
                                    )
                                  ) {
                                    setMobileOfferExclusions({
                                      ...activeOfferExclusions,
                                      excludedKeywords: [...activeOfferExclusions.excludedKeywords, clean],
                                    });
                                  }
                                }}
                                aria-label={`${offer.product} ausblenden`}
                                className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 text-xs text-[#CFC1CB] hover:text-[#DE6B9C] inline-flex items-center gap-1.5"
                              >
                                <EyeOff className="w-3.5 h-3.5" />
                                Ausblenden
                              </button>
                              {onDeleteOffer && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteOffer(offer.id)}
                                  aria-label={`${offer.product} löschen`}
                                  className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 text-xs text-[#F5B5B5] inline-flex items-center gap-1.5"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Löschen
                                </button>
                              )}
                            </div>
                          )}
                          {group && hasAlternatives && (
                            <div className="pt-1">
                              <button
                                type="button"
                                aria-expanded={isGroupExpanded}
                                onClick={() =>
                                  setExpandedOfferGroupKeys((prev) => ({
                                    ...prev,
                                    [group.groupKey]: !prev[group.groupKey],
                                  }))
                                }
                                className="w-full min-h-[44px] px-3 rounded-lg bg-[#161119] border border-[#F5EFF3]/10 text-xs text-[#CFC1CB] flex items-center justify-between gap-2"
                              >
                                <span className="tabular-nums">
                                  +{group.otherMarkets.length}{' '}
                                  {group.otherMarkets.length === 1 ? 'weiterer Markt' : 'weitere Märkte'}
                                  {maxDiff > 0 ? ` (bis +${formatEur(maxDiff)})` : ' (gleichpreisig)'}
                                </span>
                                <ChevronDown
                                  className={`w-4 h-4 text-[#A896A3] transition-transform ${
                                    isGroupExpanded ? 'rotate-180' : ''
                                  }`}
                                />
                              </button>
                              {isGroupExpanded && (
                                <div className="mt-1.5 rounded-lg bg-[#161119] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.06] overflow-hidden">
                                  {group.otherMarkets.map((alt) => (
                                    <div
                                      key={alt.offer.id}
                                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                                    >
                                      <div className="min-w-0 flex-1">
                                        <p className="font-medium text-[#F5EFF3] truncate">{alt.offer.store}</p>
                                        <p className="text-[11px] text-[#A896A3] truncate tabular-nums">
                                          {alt.offer.unit || alt.offer.product}
                                          {alt.priceDiffEur > 0.005
                                            ? ` · +${formatEur(alt.priceDiffEur)}`
                                            : ' · Gleichpreisig'}
                                        </p>
                                      </div>
                                      <span className="font-semibold text-[#CFC1CB] tabular-nums whitespace-nowrap">
                                        {formatEur(alt.offer.price)}
                                      </span>
                                      {(onAddOfferToShopping || onAddShoppingItem) && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (onAddOfferToShopping) {
                                              onAddOfferToShopping(alt.offer);
                                            } else if (onAddShoppingItem) {
                                              onAddShoppingItem(
                                                alt.offer.unit
                                                  ? `${alt.offer.product} ${alt.offer.unit}`
                                                  : alt.offer.product,
                                                alt.offer.store
                                              );
                                            }
                                            setMobileOfferHint(
                                              `„${alt.offer.product}“ (${alt.offer.store}) auf die Einkaufsliste gesetzt.`
                                            );
                                          }}
                                          className="min-h-[36px] px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 text-[11px] font-medium text-[#DE6B9C] shrink-0"
                                        >
                                          + Liste
                                        </button>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {totalDisplayCount > mobileOffersLimit && (
                    <div className="flex items-center justify-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setMobileOffersLimit((n) => n + MOBILE_OFFERS_PAGE_SIZE)}
                        className="min-h-[38px] px-4 rounded-xl bg-[#241B28] border border-[#F5EFF3]/15 text-xs font-medium text-[#F5EFF3]"
                      >
                        Weitere {Math.min(MOBILE_OFFERS_PAGE_SIZE, totalDisplayCount - mobileOffersLimit)} anzeigen
                      </button>
                      <button
                        type="button"
                        onClick={() => setMobileOffersLimit(totalDisplayCount)}
                        className="min-h-[38px] px-3 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 text-xs text-[#A896A3]"
                      >
                        Alle ({totalDisplayCount})
                      </button>
                    </div>
                  )}
                  </>
                  );
                })()}
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="min-w-0">
                      <h1 className="font-serif text-2xl font-medium text-[#F5EFF3]">Einkaufsliste</h1>
                      <p className="text-xs text-[#A896A3] tabular-nums leading-relaxed">
                        {openShopping.length} offen
                        {shoppingCostSummary.totalKnownEur > 0 && (
                          <>
                            {' · '}
                            <span className="whitespace-nowrap">ca. {formatEur(shoppingCostSummary.totalKnownEur)}</span>
                          </>
                        )}
                        {budgetLimits && (
                          <>
                            {' · '}
                            <span className="whitespace-nowrap">Monatsrest {formatEur(cookingPacing.monthRemaining)}</span>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 w-full max-w-full min-w-0">
                      {onOpenLinkedDevices && (
                        <button
                          type="button"
                          onClick={onOpenLinkedDevices}
                          className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${
                            syncConnected
                              ? 'bg-[#172821] border-[#6EC494]/45 text-[#6EC494]'
                              : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                          }`}
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>{syncConnected ? `Partner-Sync${linkedDeviceCount > 0 ? ` (${linkedDeviceCount})` : ' ✓'}` : 'Mit Partner teilen'}</span>
                        </button>
                      )}
                      {renderParitySection && (
                        <button
                          type="button"
                          onClick={() => {
                            setTab('more');
                            setActiveMoreSection('planner');
                          }}
                          className="min-h-[44px] px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3]"
                        >
                          Korb &amp; Planer
                        </button>
                      )}
                      {openShopping.length > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setShopGroupMode((prev) => (prev === 'aisle' ? 'none' : 'aisle'))
                            }
                            aria-pressed={shopGroupMode === 'aisle'}
                            className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium ${
                              shopGroupMode === 'aisle'
                                ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                            }`}
                          >
                            {shopGroupMode === 'aisle' ? 'Abteilung ✓' : 'Abteilung'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setShopGroupMode((prev) => (prev === 'store' ? 'none' : 'store'))
                            }
                            aria-pressed={shopGroupMode === 'store'}
                            className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium ${
                              shopGroupMode === 'store'
                                ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                            }`}
                          >
                            {shopGroupMode === 'store' ? 'Nach Markt ✓' : 'Nach Markt'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setShopGroupMode((prev) => (prev === 'buy_date' ? 'none' : 'buy_date'))
                            }
                            aria-pressed={shopGroupMode === 'buy_date'}
                            className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium ${
                              shopGroupMode === 'buy_date'
                                ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                            }`}
                          >
                            {shopGroupMode === 'buy_date' ? 'Einkaufstag ✓' : 'Einkaufstag'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 p-1 text-xs w-full sm:w-auto">
                    {(
                      [
                        { id: 'all', label: 'Alle' },
                        { id: 'household', label: 'Haushalt' },
                        { id: 'private', label: 'Privat' },
                      ] as const
                    ).map((sc) => (
                      <button
                        key={sc.id}
                        type="button"
                        onClick={() => {
                          setShopScopeFilter(sc.id);
                          if (sc.id === 'household' || sc.id === 'private') {
                            setQuickShopScope(sc.id);
                          }
                        }}
                        className={`min-h-[44px] px-3 rounded-md font-medium ${
                          shopScopeFilter === sc.id ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#A896A3]'
                        }`}
                      >
                        {sc.label}
                      </button>
                    ))}
                  </div>
                </div>

                {(shoppingCostSummary.potentialSavingsEur > 0 || shoppingCostSummary.cheaperMatches.length > 0) && (
                  <div className="rounded-xl bg-[#1D1620] border border-[#6EC494]/35 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#6EC494]">
                        Spar-Hinweis: {shoppingCostSummary.cheaperMatches.length} günstigere Angebote
                      </p>
                      <p className="text-[11px] text-[#CFC1CB] tabular-nums">
                        Mögliche Ersparnis:{' '}
                        <span className="whitespace-nowrap">{formatEur(shoppingCostSummary.potentialSavingsEur)}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (mealPlan) {
                          setShoppingSubTab('planner');
                          setShowPlannerBasketCompare(true);
                        } else if (renderParitySection) {
                          setTab('more');
                          setActiveMoreSection('planner');
                        } else {
                          setShoppingSubTab('offers');
                        }
                      }}
                      className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#6EC494]/40 text-xs font-semibold text-[#F5EFF3] shrink-0"
                    >
                      Vergleichen
                    </button>
                  </div>
                )}

            {onAddShoppingItem && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!quickShopName.trim()) return;
                  onAddShoppingItem(quickShopName.trim(), quickShopStore, {
                    priority: quickShopPriority,
                    scope: quickShopScope,
                  });
                  setQuickShopName('');
                  setQuickShopPriority('normal');
                }}
                className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-2.5 space-y-2"
              >
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={quickShopName}
                    onChange={(e) => setQuickShopName(e.target.value)}
                    placeholder="Artikel hinzufügen, z. B. Milch …"
                    aria-label="Artikel zur Einkaufsliste hinzufügen"
                    className="flex-1 min-w-0 min-h-[44px] rounded-xl bg-[#161119] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
                  />
                  <button
                    type="submit"
                    aria-label="Hinzufügen"
                    className="min-w-[44px] min-h-[44px] rounded-xl bg-[#C94B82] hover:bg-[#d65a90] text-[#F5EFF3] inline-flex items-center justify-center shrink-0"
                  >
                    <Plus className="w-5 h-5" />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setBarcodeOpen(true)}
                    aria-label="Barcode scannen"
                    title="Barcode scannen"
                    className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-[#DE6B9C] inline-flex items-center gap-1.5 shrink-0"
                  >
                    <ScanBarcode className="w-3.5 h-3.5" />
                    <span>Barcode</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProductPhotoModalOpen(true)}
                    aria-label="Produkt fotografieren für Einkaufsliste"
                    title="Leeres Produkt abfotografieren"
                    className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-[#6EC494] inline-flex items-center gap-1.5 shrink-0"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Foto</span>
                  </button>
                  <button
                    type="button"
                    aria-expanded={showMobileShopAddExtras}
                    onClick={() => setShowMobileShopAddExtras((v) => !v)}
                    className={`min-h-[44px] px-3 rounded-lg border font-medium inline-flex items-center gap-1.5 ml-auto ${
                      showMobileShopAddExtras || quickShopPriority === 'hoch' || quickShopScope === 'private'
                        ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                        : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                    }`}
                  >
                    <MoreHorizontal className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    <span>{quickShopStore}</span>
                  </button>
                </div>
                {showMobileShopAddExtras && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#F5EFF3]/[0.07] text-xs">
                    <select
                      aria-label="Markt auswählen"
                      value={quickShopStore}
                      onChange={(e) => setQuickShopStore(e.target.value)}
                      className="flex-1 min-w-[110px] min-h-[44px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                    >
                      {storeOptions.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                      <option value="Beliebig">Beliebig</option>
                    </select>
                    <button
                      type="button"
                      aria-pressed={quickShopPriority === 'hoch'}
                      onClick={() => setQuickShopPriority((p) => (p === 'hoch' ? 'normal' : 'hoch'))}
                      className={`min-h-[44px] px-3 rounded-lg border font-medium whitespace-nowrap ${
                        quickShopPriority === 'hoch'
                          ? 'bg-[#E4B45C]/25 border-[#E4B45C]/60 text-[#E4B45C]'
                          : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                      }`}
                    >
                      {quickShopPriority === 'hoch' ? 'Dringend ✓' : 'Dringend'}
                    </button>
                    <button
                      type="button"
                      aria-pressed={quickShopScope === 'private'}
                      onClick={() => setQuickShopScope((s) => (s === 'private' ? 'household' : 'private'))}
                      title="Zielbereich für neue Artikel wechseln (Haushalt oder Privat)"
                      className={`min-h-[44px] px-3 rounded-lg border font-medium whitespace-nowrap ${
                        quickShopScope === 'private'
                          ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                          : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                      }`}
                    >
                      {quickShopScope === 'private' ? 'Privat ✓' : 'Haushalt'}
                    </button>
                  </div>
                )}
              </form>
            )}

            {visibleOpenShopping.length === 0 ? (
              <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-center text-sm text-[#CFC1CB] space-y-2">
                <p>
                  {openShopping.length === 0
                    ? 'Alles erledigt — keine offenen Artikel.'
                    : 'Keine offenen Artikel für diesen Filter.'}
                </p>
                {openShopping.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileShopStoreFilter('all');
                      setMobileShopTripFilter('all');
                    }}
                    className="min-h-[40px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs font-medium text-[#DE6B9C]"
                  >
                    Filter zurücksetzen
                  </button>
                )}
              </div>
            ) : shopGroupMode !== 'none' ? (
              <div className="space-y-3">
                {groupedOpenShopping.map((grp) => (
                  <div key={grp.key} className="space-y-1">
                    <div className="flex items-center justify-between px-1 text-xs">
                      <span className="font-semibold text-[#F5EFF3]">
                        {grp.store} ({grp.items.length})
                      </span>
                      {grp.subtotal > 0 && (
                        <span className="text-[#6EC494] font-semibold tabular-nums whitespace-nowrap">
                          {formatEur(grp.subtotal)}
                        </span>
                      )}
                    </div>
                    <ul className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07] overflow-hidden">
                      {grp.items.map((item) => {
                        const match = shoppingCostSummary.cheaperMatches.find((m) => m.shoppingItemId === item.id);
                        const buyMeta = resolveMobileShoppingBuyMeta(item);
                        return (
                          <li key={item.id}>
                            <SwipeRow
                              rightHint="Erledigt ✓"
                              onSwipeRight={() => onToggleShopping(item.id)}
                              leftHint={onRemoveShoppingItem ? 'Entfernen' : undefined}
                              onSwipeLeft={onRemoveShoppingItem ? () => onRemoveShoppingItem(item.id) : undefined}
                            >
                              <div className="px-3.5 py-2 flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => onToggleShopping(item.id)}
                                  className="flex-1 min-w-0 min-h-[44px] flex items-center gap-3 text-left active:bg-[#241B28]"
                                >
                                  <span className="w-5 h-5 rounded-md border border-[#F5EFF3]/30 shrink-0" />
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm font-medium text-[#F5EFF3] line-clamp-2">{item.item}</p>
                                    {(buyMeta.label || item.note || shopGroupMode === 'buy_date') && (
                                      <p className="text-xs text-[#A896A3] truncate">
                                        {shopGroupMode === 'buy_date'
                                          ? item.offerStore || item.store
                                          : buyMeta.label
                                            ? `Kaufen ${buyMeta.label}`
                                            : ''}
                                        {item.note
                                          ? `${shopGroupMode === 'buy_date' || buyMeta.label ? ' · ' : ''}${item.note}`
                                          : ''}
                                      </p>
                                    )}
                                  </div>
                                  {typeof item.offerPrice === 'number' && (
                                    <span className="text-xs font-semibold text-[#6EC494] tabular-nums whitespace-nowrap shrink-0">
                                      {formatEur(item.offerPrice)}
                                    </span>
                                  )}
                                </button>
                                {match && onSwapShoppingOffer && (
                                  <button
                                    type="button"
                                    onClick={() => onSwapShoppingOffer(item.id, match.offer)}
                                    className="min-h-[44px] px-2.5 rounded-lg bg-[#6EC494]/15 border border-[#6EC494]/40 text-[11px] font-semibold text-[#6EC494] whitespace-nowrap shrink-0"
                                  >
                                    {match.offer.store} {formatEur(match.offer.price)}
                                  </button>
                                )}
                                {onRemoveShoppingItem && (
                                  <button
                                    type="button"
                                    onClick={() => onRemoveShoppingItem(item.id)}
                                    aria-label={`${item.item} löschen`}
                                    className="min-w-[44px] min-h-[44px] rounded-lg text-[#A896A3] hover:text-[#F5B5B5] inline-flex items-center justify-center shrink-0"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </SwipeRow>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-1.5">
                <ul className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07] overflow-hidden">
                  {visibleOpenShopping.map((item) => {
                    const match = shoppingCostSummary.cheaperMatches.find((m) => m.shoppingItemId === item.id);
                    const buyMeta = resolveMobileShoppingBuyMeta(item);
                    return (
                      <li key={item.id}>
                        <SwipeRow
                          rightHint="Erledigt ✓"
                          onSwipeRight={() => onToggleShopping(item.id)}
                          leftHint={onRemoveShoppingItem ? 'Entfernen' : undefined}
                          onSwipeLeft={onRemoveShoppingItem ? () => onRemoveShoppingItem(item.id) : undefined}
                        >
                          <div className="px-3.5 py-2 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onToggleShopping(item.id)}
                              className="flex-1 min-w-0 min-h-[44px] flex items-center gap-3 text-left active:bg-[#241B28]"
                            >
                              <span className="w-5 h-5 rounded-md border border-[#F5EFF3]/30 shrink-0" />
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium text-[#F5EFF3] line-clamp-2">{item.item}</p>
                                <p className="text-xs text-[#A896A3] truncate">
                                  {item.offerStore || item.store}
                                  {buyMeta.label && (
                                    <span className="text-[#90C2F0]"> · Einkauf {buyMeta.label}</span>
                                  )}
                                  {item.note ? ` · ${item.note}` : ''}
                                </p>
                              </div>
                              {typeof item.offerPrice === 'number' && (
                                <span className="text-xs font-semibold text-[#6EC494] tabular-nums whitespace-nowrap shrink-0">
                                  {formatEur(item.offerPrice)}
                                </span>
                              )}
                            </button>
                            {match && onSwapShoppingOffer && (
                              <button
                                type="button"
                                onClick={() => onSwapShoppingOffer(item.id, match.offer)}
                                className="min-h-[44px] px-2.5 rounded-lg bg-[#6EC494]/15 border border-[#6EC494]/40 text-[11px] font-semibold text-[#6EC494] whitespace-nowrap shrink-0"
                              >
                                {match.offer.store} {formatEur(match.offer.price)}
                              </button>
                            )}
                            {onRemoveShoppingItem && (
                              <button
                                type="button"
                                onClick={() => onRemoveShoppingItem(item.id)}
                                aria-label={`${item.item} löschen`}
                                className="min-w-[44px] min-h-[44px] rounded-lg text-[#A896A3] hover:text-[#F5B5B5] inline-flex items-center justify-center shrink-0"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </SwipeRow>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {doneShopping.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="text-xs text-[#A896A3] tabular-nums">Erledigt ({doneShopping.length})</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(onUpdateInventoryItems || onAddExpense) && (
                      <button
                        type="button"
                        onClick={() => {
                          const knownSum = doneShopping.reduce(
                            (sum, item) => sum + (typeof item.offerPrice === 'number' ? item.offerPrice : 0),
                            0
                          );
                          const guessedStore =
                            doneShopping.find((i) => i.offerStore || i.store)?.offerStore ||
                            doneShopping[0]?.store ||
                            storeOptions[0] ||
                            'Einkauf';
                          setCheckoutStore(guessedStore);
                          setCheckoutAmount(knownSum > 0 ? knownSum.toFixed(2).replace('.', ',') : '');
                          setCheckoutOpen(true);
                        }}
                        className="min-h-[44px] px-3 rounded-lg bg-[#6EC494]/18 border border-[#6EC494]/45 text-xs font-semibold text-[#6EC494]"
                      >
                        Abhaken → Vorrat &amp; Budget
                      </button>
                    )}
                    {onClearCheckedShopping && (
                      <button
                        type="button"
                        onClick={onClearCheckedShopping}
                        className="min-h-[44px] px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 hover:border-[#C94B82]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3]"
                      >
                        Entfernen
                      </button>
                    )}
                  </div>
                </div>
                <ul className="rounded-xl bg-[#1D1620]/65 border border-[#F5EFF3]/[0.07] divide-y divide-[#F5EFF3]/[0.06] overflow-hidden">
                  {doneShopping.map((item) => (
                    <li key={item.id} className="flex items-center gap-2 pr-2">
                      <button
                        type="button"
                        onClick={() => onToggleShopping(item.id)}
                        className="flex-1 min-w-0 min-h-[48px] px-4 py-2.5 flex items-center gap-3 text-left text-[#A896A3]"
                      >
                        <span className="w-5 h-5 rounded-md bg-[#6EC494]/20 border border-[#6EC494]/50 inline-flex items-center justify-center shrink-0">
                          <Check className="w-3.5 h-3.5 text-[#6EC494]" />
                        </span>
                        <span className="text-sm line-through truncate">{item.item}</span>
                      </button>
                      {onRemoveShoppingItem && (
                        <button
                          type="button"
                          onClick={() => onRemoveShoppingItem(item.id)}
                          aria-label={`${item.item} löschen`}
                          className="min-w-[44px] min-h-[44px] rounded-md text-[#A896A3] hover:text-[#F5B5B5] inline-flex items-center justify-center shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
              </>
            )}
          </section>
        )}

        {tab === 'cook' && (
          <section className="space-y-4" aria-label="Kochmodus">
            <div className="flex items-center justify-between gap-2">
              <div className="flex-1 min-w-0 inline-flex items-center gap-1 rounded-xl bg-[#1D1620] p-1 border border-[#F5EFF3]/10">
                <button
                  type="button"
                  onClick={() => setCookSubTab('guide')}
                  className={`flex-1 min-h-[44px] px-2.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                    cookSubTab === 'guide'
                      ? 'bg-[#6D214F] text-[#F5EFF3]'
                      : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  Kochmodus
                </button>
                <button
                  type="button"
                  onClick={() => setCookSubTab('recipes')}
                  className={`flex-1 min-h-[44px] px-2.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                    cookSubTab === 'recipes'
                      ? 'bg-[#6D214F] text-[#F5EFF3]'
                      : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  Reste-Retter
                </button>
              </div>
              {renderParitySection && (
                <button
                  type="button"
                  onClick={() => {
                    setTab('more');
                    setActiveMoreSection('cooking_full');
                  }}
                  className="min-h-[44px] px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] whitespace-nowrap shrink-0"
                >
                  Vollansicht
                </button>
              )}
            </div>

            {lastCookUndoLabel && onUndoLastCook && (
              <div
                role="status"
                className="rounded-xl bg-[#2A1B29] border border-[#C94B82]/45 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-[#F5EFF3]"
              >
                <span className="min-w-0 truncate">
                  „<strong className="font-semibold">{lastCookUndoLabel}</strong>“ gekocht
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onUndoLastCook();
                      setCookFeedback(`„${lastCookUndoLabel}“ wiederhergestellt.`);
                    }}
                    className="min-h-[38px] px-3 rounded-lg bg-[#DE6B9C] text-[#1A131D] font-semibold inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Rückgängig
                  </button>
                  {onDismissCookUndo && (
                    <button
                      type="button"
                      onClick={onDismissCookUndo}
                      aria-label="Hinweis schließen"
                      className="min-w-[34px] min-h-[38px] inline-flex items-center justify-center text-[#A896A3]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}

            {renderParitySection && onOpenCookingFocus && (
              <div className="grid grid-cols-3 gap-1.5" aria-label="Schnellzugriff Kochen">
                <button
                  type="button"
                  onClick={() => {
                    onOpenCookingFocus({ tab: 'custom', openCustomModal: true, focusUrl: false });
                    setTab('more');
                    setActiveMoreSection('cooking_full');
                  }}
                  className="min-h-[40px] px-2 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 hover:border-[#C94B82]/50 text-[11px] font-medium text-[#F5EFF3] inline-flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 text-[#DE6B9C] shrink-0" />
                  <span className="truncate">Eigenes</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenCookingFocus({ tab: 'custom', openCustomModal: true, focusUrl: true });
                    setTab('more');
                    setActiveMoreSection('cooking_full');
                  }}
                  className="min-h-[40px] px-2 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 hover:border-[#C94B82]/50 text-[11px] font-medium text-[#F5EFF3] inline-flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  <Link2 className="w-3.5 h-3.5 text-[#DE6B9C] shrink-0" />
                  <span className="truncate">Aus Link</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenCookingFocus({ tab: 'shop_plan' });
                    setTab('more');
                    setActiveMoreSection('cooking_full');
                  }}
                  className="min-h-[40px] px-2 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 hover:border-[#C94B82]/50 text-[11px] font-medium text-[#F5EFF3] inline-flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  <ShoppingBasket className="w-3.5 h-3.5 text-[#DE6B9C] shrink-0" />
                  <span className="truncate">Einkauf planen</span>
                </button>
              </div>
            )}

            {cookSubTab === 'recipes' ? (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="min-w-0">
                    <h1 className="font-serif text-2xl font-medium text-[#F5EFF3]">Reste-Retter</h1>
                    <p className="text-xs text-[#A896A3]">
                      Passend zu deinem Vorrat — dringende &amp; angebrochene Zutaten zuerst.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 w-full max-w-full min-w-0">
                    {onGenerateRescueLive && (
                      <button
                        type="button"
                        disabled={liveRescueBusy}
                        onClick={async () => {
                          setLiveRescueBusy(true);
                          setCookFeedback('');
                          try {
                            const generated = await onGenerateRescueLive(recipeWish.trim());
                            setLiveRescueRecipes(generated);
                            setCookFeedback(
                              generated.length > 0
                                ? `${generated.length} frische Rezeptideen geladen.`
                                : 'Keine zusätzlichen Live-Ideen gefunden.'
                            );
                          } catch (err) {
                            setCookFeedback(
                              err instanceof Error ? err.message : 'Live-Ideen konnten nicht geladen werden.'
                            );
                          } finally {
                            setLiveRescueBusy(false);
                          }
                        }}
                        className="min-h-[44px] px-3.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {liveRescueBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-[#DE6B9C]" />
                        )}
                        Ideen generieren
                      </button>
                    )}
                    {liveRescueRecipes && liveRescueRecipes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setLiveRescueRecipes(null)}
                        className="min-h-[44px] px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 text-xs text-[#CFC1CB]"
                      >
                        Standard
                      </button>
                    )}
                  </div>
                </div>

                {cookFeedback && (
                  <p role="status" className="text-xs text-[#6EC494] bg-[#1D1620] border border-[#6EC494]/35 rounded-lg px-3 py-2">
                    {cookFeedback}
                  </p>
                )}

                <input
                  type="search"
                  value={recipeWish}
                  onChange={(e) => setRecipeWish(e.target.value)}
                  placeholder="Worauf hast du Lust? (z. B. Pasta, schnell, Curry)"
                  aria-label="Rezeptideen filtern"
                  className="w-full min-h-[44px] rounded-xl bg-[#1D1620] border border-[#F5EFF3]/12 px-3.5 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
                />

                <div className="space-y-2.5">
                  {(liveRescueRecipes && liveRescueRecipes.length > 0
                    ? liveRescueRecipes.map((recipe) => ({
                        recipe,
                        urgentHits: recipe.usedIngredients ?? [],
                        openHits: [] as string[],
                      }))
                    : rescueRanking.slice(0, 12)
                  ).map(({ recipe, urgentHits, openHits }) => {
                    const baseSrv = Math.max(1, recipe.servings || 2);
                    const curSrv = recipeServingsById[recipe.id] ?? baseSrv;
                    const verifyState = recipeVerifyById[recipe.id];
                    const qDraft = recipeQById[recipe.id] ?? '';
                    const qAns = recipeAnswerById[recipe.id] ?? '';
                    const extrasOpen = Boolean(
                      expandedRecipeExtrasId === recipe.id ||
                        verifyState?.busy ||
                        (verifyState && (verifyState.hits.length > 0 || verifyState.error)) ||
                        qAns
                    );
                    return (
                      <article
                        key={recipe.id}
                        className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3.5 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h2 className="text-sm font-semibold text-[#F5EFF3]">{recipe.title}</h2>
                            <p className="text-[11px] text-[#A896A3] tabular-nums">
                              {recipe.prepTime} · {recipe.cuisine} · Extra ca.{' '}
                              <span className="whitespace-nowrap">{formatEur(recipe.estimatedExtraCostEur)}</span>
                            </p>
                          </div>
                          <div className="inline-flex items-center gap-0.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 p-0.5 shrink-0 tabular-nums text-xs">
                            <button
                              type="button"
                              aria-label="Weniger Portionen"
                              onClick={() =>
                                setRecipeServingsById((p) => ({
                                  ...p,
                                  [recipe.id]: Math.max(1, curSrv - 1),
                                }))
                              }
                              className="min-w-[44px] min-h-[44px] rounded text-[#CFC1CB] inline-flex items-center justify-center"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="px-1.5 font-semibold text-[#F5EFF3]">{curSrv}P</span>
                            <button
                              type="button"
                              aria-label="Mehr Portionen"
                              onClick={() =>
                                setRecipeServingsById((p) => ({
                                  ...p,
                                  [recipe.id]: Math.min(8, curSrv + 1),
                                }))
                              }
                              className="min-w-[44px] min-h-[44px] rounded text-[#CFC1CB] inline-flex items-center justify-center"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        {(urgentHits.length > 0 || openHits.length > 0) && (
                          <p className="text-[11px] text-[#6EC494]">
                            Rettet: {Array.from(new Set([...urgentHits, ...openHits])).join(', ')}
                          </p>
                        )}
                        {recipe.missingIngredients.length > 0 && (
                          <p className="text-[11px] text-[#E4B45C]">
                            Fehlt: {recipe.missingIngredients.join(', ')}
                          </p>
                        )}
                        {curSrv !== baseSrv && recipe.ingredients.length > 0 && (
                          <p className="text-[11px] text-[#CFC1CB]">
                            Für {curSrv} Portionen:{' '}
                            {recipe.ingredients
                              .slice(0, 5)
                              .map((ing) => `${scaleIngredientAmount(ing.amount, curSrv / baseSrv)} ${ing.name}`)
                              .join(', ')}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {onPlanRecipe && (
                            <button
                              type="button"
                              onClick={() => {
                                onPlanRecipe({ ...recipe, servings: curSrv });
                                setCookSubTab('guide');
                              }}
                              className="min-h-[44px] px-3.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5"
                            >
                              <ChefHat className="w-3.5 h-3.5" />
                              Jetzt kochen
                            </button>
                          )}
                          {onAddShoppingItem && recipe.missingIngredients.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                for (const ing of recipe.missingIngredients) {
                                  onAddShoppingItem(ing);
                                }
                                setCookFeedback(`${recipe.missingIngredients.length} fehlende Zutat(en) auf Liste.`);
                              }}
                              className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#6EC494] inline-flex items-center gap-1.5"
                            >
                              <ShoppingCart className="w-3.5 h-3.5" />
                              Fehlende ({recipe.missingIngredients.length})
                            </button>
                          )}
                          <button
                            type="button"
                            aria-expanded={extrasOpen}
                            aria-label={`Weitere Aktionen und Rückfrage für ${recipe.title}`}
                            onClick={() =>
                              setExpandedRecipeExtrasId((prev) => (prev === recipe.id ? null : recipe.id))
                            }
                            className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ml-auto ${
                              extrasOpen
                                ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                                : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB]'
                            }`}
                          >
                            <HelpCircle className="w-3.5 h-3.5 text-[#DE6B9C]" />
                            <span>Frage &amp; mehr</span>
                          </button>
                        </div>

                        {extrasOpen && (
                          <div className="space-y-2 border-t border-[#F5EFF3]/[0.07] pt-2.5">
                            {(onVerifyRecipe || onAddExclusion) && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {onVerifyRecipe && (
                                  <button
                                    type="button"
                                    disabled={verifyState?.busy}
                                    onClick={async () => {
                                      setRecipeVerifyById((p) => ({
                                        ...p,
                                        [recipe.id]: { busy: true, hits: p[recipe.id]?.hits ?? [] },
                                      }));
                                      try {
                                        const hits = await onVerifyRecipe(recipe.title);
                                        setRecipeVerifyById((p) => ({
                                          ...p,
                                          [recipe.id]: { busy: false, hits },
                                        }));
                                      } catch (err) {
                                        setRecipeVerifyById((p) => ({
                                          ...p,
                                          [recipe.id]: {
                                            busy: false,
                                            hits: [],
                                            error: err instanceof Error ? err.message : 'Suche fehlgeschlagen.',
                                          },
                                        }));
                                      }
                                    }}
                                    className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#CFC1CB] inline-flex items-center gap-1.5"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5 text-[#DE6B9C]" />
                                    {verifyState?.busy ? 'Prüfe …' : 'Prüfen'}
                                  </button>
                                )}
                                {onAddExclusion && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onAddExclusion({ itemName: recipe.title, mode: 'never' });
                                      setCookFeedback(`„${recipe.title}“ künftig ausgeschlossen.`);
                                    }}
                                    className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#A896A3] hover:text-[#F5B5B5] inline-flex items-center gap-1.5"
                                  >
                                    <EyeOff className="w-3.5 h-3.5" />
                                    Nie wieder
                                  </button>
                                )}
                              </div>
                            )}

                            {verifyState && !verifyState.busy && (verifyState.hits.length > 0 || verifyState.error) && (
                              <div className="border-t border-[#F5EFF3]/[0.07] pt-2 space-y-1 text-[11px]">
                                {verifyState.error ? (
                                  <p className="text-[#F5B5B5]">{verifyState.error}</p>
                                ) : (
                                  verifyState.hits.slice(0, 3).map((hit, i) => {
                                    const safeUrl = extractSafeHttpUrl(hit.url);
                                    return (
                                      <div key={`${hit.title}-${i}`} className="flex items-start justify-between gap-2">
                                        {safeUrl ? (
                                          <a
                                            href={safeUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-[#DE6B9C] hover:underline truncate"
                                          >
                                            {hit.title} ({hit.domain})
                                          </a>
                                        ) : (
                                          <span className="text-[#CFC1CB] truncate">{hit.title}</span>
                                        )}
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            )}

                            <form
                              onSubmit={async (e) => {
                                e.preventDefault();
                                const q = qDraft.trim();
                                if (!q) return;
                                if (onAskFollowupLive) {
                                  try {
                                    const ans = await onAskFollowupLive(recipe, q);
                                    setRecipeAnswerById((p) => ({ ...p, [recipe.id]: ans }));
                                    return;
                                  } catch {
                                    // Fallback to deterministic answer below
                                  }
                                }
                                const ans = answerCookingQuestion(recipe, q, Boolean(equipment['Küchenwaage']));
                                setRecipeAnswerById((p) => ({ ...p, [recipe.id]: ans }));
                              }}
                              className="flex gap-1.5 pt-0.5"
                            >
                              <input
                                type="text"
                                value={qDraft}
                                onChange={(e) => setRecipeQById((p) => ({ ...p, [recipe.id]: e.target.value }))}
                                placeholder="Frage (z. B. Ersatz, Haltbarkeit) …"
                                aria-label={`Frage zu ${recipe.title}`}
                                className="flex-1 min-w-0 min-h-[44px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 px-3 text-xs text-[#F5EFF3] placeholder:text-[#A896A3]"
                              />
                              <button
                                type="submit"
                                aria-label="Frage absenden"
                                className="min-w-[44px] min-h-[44px] rounded-lg bg-[#6D214F] text-[#F5EFF3] inline-flex items-center justify-center shrink-0"
                              >
                                <Send className="w-4 h-4" />
                              </button>
                            </form>
                            {qAns && (
                              <p className="border-l-2 border-[#C94B82]/60 pl-2.5 py-0.5 text-xs text-[#CFC1CB] leading-relaxed">
                                {qAns}
                              </p>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
            ) : !activePlanned ? (
              <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-center space-y-3">
                <p className="font-serif text-lg text-[#F5EFF3]">Kein Gericht geplant</p>
                <p className="text-xs text-[#A896A3]">
                  Wähle ein Rezept unter „Reste-Retter“ oder plane im Wochenplan — es erscheint hier sofort Schritt für Schritt.
                </p>
                <button
                  type="button"
                  onClick={() => setCookSubTab('recipes')}
                  className="min-h-[44px] px-4 rounded-xl bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5"
                >
                  <ChefHat className="w-4 h-4" />
                  Reste-Retter öffnen
                </button>
              </div>
            ) : (() => {
              const baseServings = Math.max(1, activePlanned.recipe.servings || 2);
              const cookServings = cookServingsById[activePlanned.id] ?? baseServings;
              const scaleRatio = cookServings / baseServings;
              const totalSteps = activePlanned.recipe.steps.length;
              const doneSteps = activePlanned.recipe.steps.reduce(
                (acc, _s, idx) => acc + (checkedSteps[`${activePlanned.id}-${idx}`] ? 1 : 0),
                0
              );
              const stepProgressPct = totalSteps > 0 ? Math.round((doneSteps / totalSteps) * 100) : 0;
              const safeMobileUrl = extractSafeHttpUrl(activePlanned.recipe.sourceUrl);
              const hasVerifiedMobileLink = Boolean(
                safeMobileUrl && (activePlanned.recipe.isDirectSource || isDirectRecipeUrl(safeMobileUrl))
              );
              return (
              <>
                {plannedRecipes.length > 1 && onSelectActiveCook && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {plannedRecipes.map((plan) => {
                      const active = plan.id === activePlanned.id;
                      return (
                        <button
                          key={plan.id}
                          type="button"
                          onClick={() => onSelectActiveCook(plan.id)}
                          className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium max-w-[200px] truncate ${
                            active
                              ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                              : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                          }`}
                        >
                          {plan.recipe.title}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h1 className="font-serif text-2xl font-medium text-[#F5EFF3]">
                      {activePlanned.recipe.title}
                    </h1>
                    <p className="mt-1 text-xs text-[#A896A3] tabular-nums">
                      {activePlanned.recipe.prepTime} · {cookServings} Portionen
                    </p>
                    {hasVerifiedMobileLink && safeMobileUrl && (
                      <a
                        href={safeMobileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[#DE6B9C]"
                      >
                        Originalrezept
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void toggleMobileWakeLock()}
                    aria-pressed={wakeLockActive}
                    className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 shrink-0 ${
                      wakeLockActive
                        ? 'bg-[#6D214F]/45 border-[#C94B82] text-[#F5EFF3]'
                        : 'bg-[#1D1620] border-[#F5EFF3]/15 text-[#CFC1CB]'
                    }`}
                  >
                    <Sun className={`w-3.5 h-3.5 ${wakeLockActive ? 'text-[#E4B45C]' : 'text-[#A896A3]'}`} />
                    {wakeLockActive ? 'Wach' : 'Display an'}
                  </button>
                </div>

                {/* Shared Persistent Kitchen Timer */}
                <KitchenTimer
                  durationSec={timerDurationSec}
                  endAtMs={timerEndAtMs}
                  activeLabel={timerActiveLabel}
                  onSyncState={handleSyncTimerState}
                  compact
                />

                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 p-0.5 tabular-nums">
                    <button
                      type="button"
                      onClick={() =>
                        setCookServingsById((prev) => ({
                          ...prev,
                          [activePlanned.id]: Math.max(1, cookServings - 1),
                        }))
                      }
                      aria-label="Eine Portion weniger"
                      className="min-w-[44px] min-h-[44px] rounded-md text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="px-2 font-semibold text-[#F5EFF3] min-w-[54px] text-center">
                      {cookServings} Port.
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCookServingsById((prev) => ({
                          ...prev,
                          [activePlanned.id]: Math.min(8, cookServings + 1),
                        }))
                      }
                      aria-label="Eine Portion mehr"
                      className="min-w-[44px] min-h-[44px] rounded-md text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                  <div
                    role="group"
                    aria-label="Einheitensystem"
                    className="inline-flex items-center rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 p-0.5 text-[11px]"
                  >
                    <button
                      type="button"
                      aria-pressed={activeUnitSystem === 'metric'}
                      onClick={() => handleSetUnitSystem('metric')}
                      className={`min-h-[36px] px-2.5 rounded-md font-medium ${
                        activeUnitSystem === 'metric' ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#A896A3]'
                      }`}
                    >
                      g / ml / °C
                    </button>
                    <button
                      type="button"
                      aria-pressed={activeUnitSystem === 'imperial'}
                      onClick={() => handleSetUnitSystem('imperial')}
                      className={`min-h-[36px] px-2.5 rounded-md font-medium ${
                        activeUnitSystem === 'imperial' ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#A896A3]'
                      }`}
                    >
                      oz / cup / °F
                    </button>
                  </div>
                </div>

                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h2 className="text-xs font-semibold text-[#CFC1CB]">Zutaten (antippen zum Abhaken)</h2>
                    {onAddShoppingItem &&
                      activePlanned.recipe.ingredients.some((i) => i.status === 'fehlt') && (
                        <button
                          type="button"
                          onClick={() => {
                            const missing = activePlanned.recipe.ingredients.filter(
                              (i) => i.status === 'fehlt'
                            );
                            for (const ing of missing) {
                              onAddShoppingItem(ing.name);
                            }
                            setCookFeedback(`${missing.length} fehlende Zutat(en) auf die Einkaufsliste gesetzt.`);
                          }}
                          className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#6EC494]/60 text-xs font-medium text-[#6EC494] inline-flex items-center gap-1.5"
                        >
                          <ShoppingCart className="w-3.5 h-3.5" />
                          Fehlende ({activePlanned.recipe.ingredients.filter((i) => i.status === 'fehlt').length})
                        </button>
                      )}
                  </div>
                  {cookFeedback && (
                    <p role="status" className="text-xs text-[#6EC494]">
                      {cookFeedback}
                    </p>
                  )}
                  <ul className="space-y-1 text-sm">
                    {activePlanned.recipe.ingredients.map((ing, idx) => {
                      const ingKey = `${activePlanned.id}-${idx}`;
                      const checkedIng = Boolean(checkedCookIngredients[ingKey]);
                      return (
                      <li key={`${ing.name}-${idx}`} className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setCheckedCookIngredients((prev) => ({
                              ...prev,
                              [ingKey]: !prev[ingKey],
                            }))
                          }
                          className="inline-flex items-center gap-2.5 min-w-0 min-h-[44px] flex-1 text-left py-1"
                        >
                          <span
                            className={`w-4 h-4 rounded border inline-flex items-center justify-center shrink-0 ${
                              checkedIng
                                ? 'bg-[#6EC494]/20 border-[#6EC494]/60 text-[#6EC494]'
                                : ing.status === 'vorrat'
                                  ? 'border-[#6EC494]/60'
                                  : ing.status === 'fehlt'
                                    ? 'border-[#E4B45C]/70'
                                    : 'border-[#F5EFF3]/25'
                            }`}
                          >
                            {checkedIng && <Check className="w-3 h-3" />}
                          </span>
                          <span
                            className={`truncate ${
                              checkedIng ? 'line-through text-[#A896A3]' : 'text-[#F5EFF3]'
                            }`}
                          >
                            {ing.name}
                          </span>
                        </button>
                        <span className="inline-flex items-center gap-2 shrink-0">
                          <span className="text-xs text-[#A896A3] tabular-nums">
                            {formatIngredientForUnitSystem(scaleIngredientAmount(ing.amount, scaleRatio), activeUnitSystem)}
                          </span>
                          {onAddShoppingItem && ing.status === 'fehlt' && (
                            <button
                              type="button"
                              onClick={() => {
                                onAddShoppingItem(ing.name);
                                setCookFeedback(`${ing.name} auf die Einkaufsliste gesetzt.`);
                              }}
                              aria-label={`${ing.name} auf Einkaufsliste setzen`}
                              className="min-w-[44px] min-h-[44px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-[#6EC494] inline-flex items-center justify-center"
                            >
                              <ShoppingCart className="w-4 h-4" />
                            </button>
                          )}
                        </span>
                      </li>
                      );
                    })}
                  </ul>
                </div>

                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#F5EFF3]/[0.07] space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#CFC1CB]">
                        Zubereitung ({doneSteps} / {totalSteps} Schritte)
                      </span>
                      <span className="tabular-nums text-[#A896A3]">{stepProgressPct} %</span>
                    </div>
                    <div
                      className="h-1.5 w-full rounded-full bg-[#241B28] overflow-hidden"
                      role="progressbar"
                      aria-valuenow={stepProgressPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label="Kochfortschritt"
                    >
                      <div
                        className="h-full bg-[#6EC494] transition-all duration-300"
                        style={{ width: `${stepProgressPct}%` }}
                      />
                    </div>
                  </div>
                  <ol className="divide-y divide-[#F5EFF3]/[0.07]">
                    {activePlanned.recipe.steps.map((step, idx) => {
                      const key = `${activePlanned.id}-${idx}`;
                      const done = Boolean(checkedSteps[key]);
                      return (
                        <li key={key} className={done ? 'bg-[#172821]/35' : ''}>
                          <button
                            type="button"
                            onClick={() => onToggleStep(key)}
                            aria-pressed={done}
                            className="w-full min-h-[54px] px-4 py-3 flex items-start gap-3 text-left"
                          >
                            <span
                              className={`mt-0.5 w-6 h-6 rounded-md border inline-flex items-center justify-center shrink-0 text-xs font-semibold tabular-nums ${
                                done
                                  ? 'bg-[#6EC494]/25 border-[#6EC494]/70 text-[#6EC494]'
                                  : 'border-[#F5EFF3]/25 text-[#CFC1CB]'
                              }`}
                            >
                              {done ? <Check className="w-3.5 h-3.5" /> : idx + 1}
                            </span>
                            <span className={`text-sm leading-relaxed ${done ? 'line-through text-[#A896A3]' : 'text-[#F5EFF3]'}`}>
                              {convertRecipeStepUnits(step, activeUnitSystem)}
                            </span>
                          </button>
                          <StepDurationChips
                            stepText={step}
                            stepNumber={idx + 1}
                            compact
                            className="px-4 pb-3 pl-[52px]"
                            onStartTimer={(sec, label) => {
                              handleSyncTimerState(sec, Date.now() + sec * 1000, label);
                            }}
                          />
                        </li>
                      );
                    })}
                  </ol>
                </div>

                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3.5 space-y-2 text-xs">
                  <p className="font-semibold text-[#CFC1CB] inline-flex items-center gap-1.5">
                    <HelpCircle className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    Frag den Koch (Ersatz, Timing, Reste)
                  </p>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const q = cookQInput.trim();
                      if (!q) return;
                      setCookQBusy(true);
                      try {
                        if (onAskFollowupLive) {
                          try {
                            const ans = await onAskFollowupLive(activePlanned.recipe, q);
                            setCookQAnswer(ans);
                            return;
                          } catch {
                            // Fallback below
                          }
                        }
                        setCookQAnswer(
                          answerCookingQuestion(activePlanned.recipe, q, Boolean(equipment['Küchenwaage']))
                        );
                      } finally {
                        setCookQBusy(false);
                      }
                    }}
                    className="flex gap-1.5"
                  >
                    <input
                      type="text"
                      value={cookQInput}
                      onChange={(e) => setCookQInput(e.target.value)}
                      placeholder="z. B. Womit ersetze ich …?"
                      aria-label="Kochfrage eingeben"
                      className="flex-1 min-w-0 min-h-[44px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3] placeholder:text-[#A896A3]"
                    />
                    <button
                      type="submit"
                      disabled={cookQBusy}
                      className="min-h-[44px] px-3.5 rounded-lg bg-[#6D214F] text-xs font-semibold text-[#F5EFF3] shrink-0 disabled:opacity-50"
                    >
                      {cookQBusy ? '…' : 'Fragen'}
                    </button>
                  </form>
                  {cookQAnswer && (
                    <p className="border-l-2 border-[#C94B82]/60 pl-2.5 py-0.5 text-xs text-[#CFC1CB] leading-relaxed">
                      {cookQAnswer}
                    </p>
                  )}
                </div>

                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#CFC1CB] font-medium">Übrige Portionen als Rest</span>
                    <div className="inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 p-0.5 tabular-nums">
                      <button
                        type="button"
                        onClick={() => setLeftoverPortions((p) => Math.max(0, p - 1))}
                        aria-label="Rest-Portionen verringern"
                        className="min-w-[44px] min-h-[44px] rounded-md text-[#CFC1CB] inline-flex items-center justify-center"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="px-2 font-semibold text-[#F5EFF3] min-w-[28px] text-center">
                        {leftoverPortions}
                      </span>
                      <button
                        type="button"
                        onClick={() => setLeftoverPortions((p) => Math.min(6, p + 1))}
                        aria-label="Rest-Portionen erhöhen"
                        className="min-w-[44px] min-h-[44px] rounded-md text-[#CFC1CB] inline-flex items-center justify-center"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  {leftoverPortions > 0 && (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setLeftoverStorage('fridge')}
                        aria-pressed={leftoverStorage === 'fridge'}
                        className={`min-h-[44px] rounded-lg border text-xs font-medium ${
                          leftoverStorage === 'fridge'
                            ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                            : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                        }`}
                      >
                        Kühlschrank (3 T.)
                      </button>
                      <button
                        type="button"
                        onClick={() => setLeftoverStorage('freezer')}
                        aria-pressed={leftoverStorage === 'freezer'}
                        className={`min-h-[44px] rounded-lg border text-xs font-medium ${
                          leftoverStorage === 'freezer'
                            ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                            : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                        }`}
                      >
                        Gefrierfach (60 T.)
                      </button>
                    </div>
                  )}
                </div>

                {activePlanned.recipe.usedIngredients.length > 0 && (
                  <p className="text-[11px] text-[#CFC1CB] bg-[#1D1620] border border-[#F5EFF3]/[0.08] rounded-xl px-3 py-2 tabular-nums">
                    <span className="font-semibold text-[#6EC494]">
                      Sammel-Verbrauch ({cookServings} P.):
                    </span>{' '}
                    {activePlanned.recipe.usedIngredients.join(', ')}
                  </p>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onMarkCooked(activePlanned, {
                        servingsScale: scaleRatio,
                        leftoverPortions,
                        leftoverStorage,
                      });
                      setLeftoverPortions(0);
                    }}
                    className="flex-1 min-h-[48px] rounded-xl bg-[#C94B82] hover:bg-[#d65a90] text-sm font-semibold text-[#F5EFF3]"
                  >
                    Als gekocht abhaken
                  </button>
                  {onAddExclusion && (
                    <button
                      type="button"
                      onClick={() => {
                        onAddExclusion({ itemName: activePlanned.recipe.title, mode: 'never' });
                        setCookFeedback(`„${activePlanned.recipe.title}“ künftig ausgeschlossen.`);
                      }}
                      aria-label="Gericht künftig ausschließen"
                      className="min-h-[48px] px-3 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/12 text-xs text-[#A896A3] hover:text-[#F5B5B5] inline-flex items-center gap-1 shrink-0"
                    >
                      <EyeOff className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </>
              );
            })()}
          </section>
        )}

        {tab === 'more' && (
          <section className="space-y-4" aria-label="Alle Bereiche & Geräte">
            {activeMoreSection && renderParitySection ? (
              <div className="space-y-3">
                <div className="sticky top-0 z-20 -mx-4 px-4 py-2 bg-[#120F14]/95 backdrop-blur border-b border-[#F5EFF3]/10 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveMoreSection(null)}
                    className="min-h-[44px] px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
                  >
                    <ArrowLeft className="w-4 h-4 text-[#DE6B9C]" />
                    Zurück zu Mehr
                  </button>
                  <span className="text-xs font-medium text-[#CFC1CB] truncate">
                    {activeMoreSection === 'home'
                      ? 'Übersicht'
                      : activeMoreSection === 'planner'
                        ? 'Wochenplan & Korb'
                        : activeMoreSection === 'inbox'
                          ? 'Scan-Inbox'
                          : activeMoreSection === 'offers'
                            ? 'Angebote & Märkte'
                            : activeMoreSection === 'calendar'
                              ? 'Kalender & Geräte-Sync'
                              : activeMoreSection === 'budget'
                                ? 'Budget & Quartalsbilanz'
                                : activeMoreSection === 'cooking_full'
                                  ? 'Kochen & Rezepte'
                                  : activeMoreSection === 'inventory_full'
                                    ? 'Vorrat komplett'
                                    : 'Alle Einstellungen'}
                  </span>
                </div>
                {renderParitySection(activeMoreSection)}
              </div>
            ) : mobileMorePage !== 'hub' ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setMobileMorePage('hub')}
                    className="min-h-[44px] px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
                  >
                    <ArrowLeft className="w-4 h-4 text-[#DE6B9C]" />
                    Zurück
                  </button>
                  <span className="text-xs font-semibold text-[#F5EFF3] truncate">
                    {mobileMorePage === 'inbox'
                      ? `Scan-Inbox (${inboxEntries.length})`
                      : mobileMorePage === 'budget'
                        ? 'Budget & Schnell-Ausgabe'
                        : mobileMorePage === 'calendar'
                          ? 'Kalender & Batch-Reste'
                          : 'Einstellungen'}
                  </span>
                  {renderParitySection && (
                    <button
                      type="button"
                      onClick={() => setActiveMoreSection(mobileMorePage)}
                      className="min-h-[40px] px-2.5 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 text-xs font-medium text-[#DE6B9C] shrink-0"
                    >
                      Vollansicht
                    </button>
                  )}
                </div>

                {mobileMorePage === 'inbox' && (
                  <div className="space-y-3">
                    {inboxEntries.length === 0 ? (
                      <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-center space-y-3">
                        <p className="text-sm text-[#CFC1CB]">Deine Scan-Inbox ist aktuell leer.</p>
                        <button
                          type="button"
                          onClick={() => setTab('camera')}
                          className="min-h-[44px] px-4 rounded-xl bg-[#6D214F] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5"
                        >
                          <Camera className="w-4 h-4" />
                          Kassenbon oder PDF-eBon erfassen
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {inboxEntries.map((entry) => {
                          const total = entry.cookingTotalEur + entry.snacksTotalEur + entry.otherFoodTotalEur;
                          return (
                            <article
                              key={entry.id}
                              className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3.5 space-y-2.5"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-[#F5EFF3] truncate">{entry.sourceLabel}</p>
                                  <p className="text-xs text-[#A896A3] tabular-nums">
                                    {entry.scanType === 'flyer'
                                      ? `${entry.offers.length} Angebote`
                                      : `${entry.items.length} Positionen · ${formatEur(total)}`}
                                  </p>
                                </div>
                                {onDiscardScan && (
                                  <button
                                    type="button"
                                    onClick={() => onDiscardScan(entry.id)}
                                    aria-label={`${entry.sourceLabel} verwerfen`}
                                    className="min-w-[40px] min-h-[40px] rounded-lg bg-[#241B28] text-[#A896A3] hover:text-[#F5B5B5] inline-flex items-center justify-center"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                              {entry.excludedNote && (
                                <p className="text-[11px] text-[#E4B45C]">{entry.excludedNote}</p>
                              )}
                              {entry.scanType !== 'flyer' && entry.items.length > 0 && (
                                <ul className="divide-y divide-[#F5EFF3]/[0.06] rounded-lg bg-[#140F17]/70 border border-[#F5EFF3]/[0.08]">
                                  {entry.items.slice(0, 6).map((it, idx) => (
                                    <li key={`${entry.id}-it-${idx}`}>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setReviewFocusItemIdx(idx);
                                          setReviewEntry(entry);
                                        }}
                                        className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#241B28]/70 transition-colors"
                                      >
                                        <span className="min-w-0">
                                          <span className="block text-xs font-medium text-[#F5EFF3] truncate">
                                            {it.name || 'Artikel ergänzen'}
                                          </span>
                                          <span className="block text-[11px] text-[#A896A3] truncate">
                                            {it.quantity} × {it.amount || '1 Stk.'} · {it.category}
                                          </span>
                                        </span>
                                        {it.priceEur > 0 && (
                                          <span className="text-xs font-medium tabular-nums text-[#6EC494] shrink-0">
                                            {formatEur(it.priceEur)}
                                          </span>
                                        )}
                                      </button>
                                    </li>
                                  ))}
                                  {entry.items.length > 6 && (
                                    <li className="px-2.5 py-1.5 text-[11px] text-[#A896A3]">
                                      + {entry.items.length - 6} weitere Positionen (zum Öffnen tippen)
                                    </li>
                                  )}
                                </ul>
                              )}
                              <div className="flex items-center gap-2">
                                {entry.scanType !== 'flyer' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReviewFocusItemIdx(null);
                                      setReviewEntry(entry);
                                    }}
                                    className="min-h-[40px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
                                  >
                                    <Pencil className="w-3.5 h-3.5 text-[#DE6B9C]" />
                                    Prüfen &amp; bearbeiten
                                  </button>
                                )}
                                {onCommitScan && (
                                  <button
                                    type="button"
                                    onClick={() => onCommitScan(entry)}
                                    className="flex-1 min-h-[40px] px-3 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3]"
                                  >
                                    Übernehmen
                                  </button>
                                )}
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {mobileMorePage === 'budget' && (
                  <div className="space-y-3">
                    <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#F5EFF3]">Kochen &amp; Grundnahrungsmittel</span>
                        <span className="tabular-nums text-[#6EC494]">
                          {formatEur(cookingPacing.monthRemaining)} übrig
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[#241B28] overflow-hidden">
                        <div
                          className="h-full bg-[#C94B82]"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round((cookingPacing.monthSpent / Math.max(1, cookingPacing.monthLimit)) * 100)
                            )}%`,
                          }}
                        />
                      </div>
                      <p className="text-[11px] text-[#A896A3] tabular-nums">
                        {formatEur(cookingPacing.monthSpent)} von {formatEur(cookingPacing.monthLimit)} · Ziel/Woche ca.{' '}
                        {formatEur(cookingPacing.weeklyTarget)}
                      </p>
                    </div>

                    {onAddExpense && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const val = Number.parseFloat(expAmount.replace(',', '.'));
                          if (!Number.isFinite(val) || val <= 0) return;
                          onAddExpense({
                            source: expSource.trim() || 'Manuell',
                            amountEur: Math.round(val * 100) / 100,
                            budgetCategory: expCat,
                            note: expNote.trim() || 'Schnellbuchung Mobil',
                            spentAt: todayIso,
                          });
                          setExpAmount('');
                          setExpNote('');
                          setFeedback({ tone: 'ok', text: `Ausgabe (${formatEur(val)}) gebucht.` });
                        }}
                        className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3.5 space-y-2.5"
                      >
                        <p className="text-xs font-semibold text-[#F5EFF3]">Schnell-Ausgabe buchen</p>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={expSource}
                            onChange={(e) => setExpSource(e.target.value)}
                            placeholder="Markt / Bäcker"
                            className="min-h-[42px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
                          />
                          <input
                            type="text"
                            inputMode="decimal"
                            required
                            value={expAmount}
                            onChange={(e) => setExpAmount(e.target.value)}
                            placeholder="Betrag € (z. B. 12,40)"
                            className="min-h-[42px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
                          />
                        </div>
                        <select
                          value={expCat}
                          onChange={(e) => setExpCat(e.target.value as BudgetCategory)}
                          className="w-full min-h-[42px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                        >
                          {BUDGET_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={expNote}
                            onChange={(e) => setExpNote(e.target.value)}
                            placeholder="Notiz optional"
                            className="flex-1 min-h-[42px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                          />
                          <button
                            type="submit"
                            className="min-h-[42px] px-4 rounded-lg bg-[#C94B82] text-xs font-semibold text-[#F5EFF3]"
                          >
                            Buchen
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3.5 space-y-2">
                      <p className="text-xs font-semibold text-[#F5EFF3]">Archivierte Bons ({receipts.length})</p>
                      {receipts.length === 0 ? (
                        <p className="text-xs text-[#A896A3]">Noch keine Bons archiviert.</p>
                      ) : (
                        <ul className="divide-y divide-[#F5EFF3]/[0.07]">
                          {receipts.slice(0, 12).map((r) => (
                            <li key={r.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                              <div className="min-w-0">
                                <p className="font-medium text-[#F5EFF3] truncate">{r.sourceLabel}</p>
                                <p className="text-[11px] text-[#A896A3] tabular-nums">
                                  {r.scannedAt} · {r.items.length} Art. ·{' '}
                                  {formatEur(r.cookingTotalEur + r.snacksTotalEur + r.otherFoodTotalEur)}
                                </p>
                              </div>
                              {onDeleteReceipt && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteReceipt(r.id)}
                                  aria-label={`${r.sourceLabel} löschen`}
                                  className="min-w-[36px] min-h-[36px] rounded-lg text-[#A896A3] hover:text-[#F5B5B5] inline-flex items-center justify-center"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}

                {mobileMorePage === 'calendar' && (
                  <div className="space-y-3">
                    <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3">
                      <p className="text-xs font-semibold text-[#F5EFF3]">Nächste 7 Tage &amp; Einkäufe</p>
                      <p className="text-[11px] text-[#A896A3] mt-0.5">
                        Tages-Status, geplante Gerichte und Einkaufstouren direkt anpassen.
                      </p>
                    </div>

                    <div className="space-y-2">
                      {Array.from({ length: 7 }, (_, i) => {
                        const dateIso = addDaysIso(todayIso, i);
                        const existing = calendarDays.find((d) => d.dateIso === dateIso);
                        const planDay = mealPlan?.days.find((d) => d.dateIso === dateIso);
                        const tripIndex = (mealPlan?.shoppingTrips ?? []).findIndex(
                          (t) => t.dateIso === dateIso
                        );
                        const trip = tripIndex >= 0 ? mealPlan?.shoppingTrips?.[tripIndex] : undefined;
                        const mode = existing?.dayMode ?? 'normal';
                        const hasShop = Boolean(trip || existing?.hasShopping || mode === 'shopping');
                        const isOff = Boolean(existing?.skipStorageConsumption || mode === 'away' || mode === 'eating_out');
                        const label = new Date(`${dateIso}T12:00:00Z`).toLocaleDateString('de-DE', {
                          weekday: 'short',
                          day: '2-digit',
                          month: '2-digit',
                        });
                        const slotRows =
                          !isOff && planDay?.slots && planDay.slots.length > 0
                            ? planDay.slots.map((s) => ({
                                id: s.id || s.label,
                                label:
                                  s.label === 'Mittagessen'
                                    ? 'Mittag'
                                    : s.label === 'Abendessen'
                                      ? 'Abend'
                                      : s.label,
                                title: s.title,
                              }))
                            : [];
                        const fallbackTitle = isOff
                          ? 'Kein Kochen / Vorräte pausiert'
                          : existing?.plannedTitle || planDay?.mealTitle || '';
                        return (
                          <div
                            key={dateIso}
                            className={`rounded-xl border p-3 space-y-2.5 ${
                              dateIso === todayIso
                                ? 'bg-[#1D1620] border-[#DE6B9C]/45'
                                : 'bg-[#1D1620] border-[#F5EFF3]/10'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5">
                                {label}
                                {dateIso === todayIso && (
                                  <span className="text-[10px] font-semibold text-[#DE6B9C]">Heute</span>
                                )}
                              </span>
                              {hasShop && (
                                <span className="text-[11px] font-medium text-[#90C2F0] tabular-nums">
                                  {trip
                                    ? `Einkauf ${tripIndex + 1} · ${trip.itemKeys.length} Art. (${formatEur(trip.estimatedEur)})`
                                    : 'Einkauf'}
                                </span>
                              )}
                            </div>

                            {slotRows.length > 0 ? (
                              <div className="space-y-1">
                                {slotRows.map((row) => (
                                  <div
                                    key={row.id}
                                    className="grid grid-cols-[62px_minmax(0,1fr)] gap-2 items-baseline text-[11.5px] leading-snug"
                                  >
                                    <span className="text-[#A896A3] font-medium">{row.label}</span>
                                    <span className="text-[#EDE3EA]">{row.title}</span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              fallbackTitle && (
                                <p className={`text-[11.5px] leading-snug ${isOff ? 'text-[#A896A3]' : 'text-[#EDE3EA]'}`}>
                                  {fallbackTitle}
                                </p>
                              )
                            )}

                            {onSaveCalendarDay && (
                              <div className="grid grid-cols-5 gap-1 pt-0.5">
                                {(
                                  [
                                    { id: 'normal', label: 'Normal' },
                                    { id: 'quick_reheat', label: 'Schnell' },
                                    { id: 'batch', label: 'Batch' },
                                    { id: 'away', label: 'Pause' },
                                  ] as Array<{ id: CalendarDayMode; label: string }>
                                ).map((opt) => (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() =>
                                      onSaveCalendarDay({
                                        dateIso,
                                        dayMode: opt.id,
                                        servings: existing?.servings ?? (preferences?.servings ?? 2),
                                        servingsMode:
                                          opt.id === 'quick_reheat' ? 'use_prepped_for_n' : 'cook_fresh_for_n',
                                        skipStorageConsumption: opt.id === 'away',
                                        hasShopping: existing?.hasShopping,
                                        plannedTitle: existing?.plannedTitle,
                                      })
                                    }
                                    className={`min-h-[38px] px-1 rounded-lg border text-[10.5px] font-medium ${
                                      mode === opt.id
                                        ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                        : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB]'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSaveCalendarDay({
                                      dateIso,
                                      dayMode: mode,
                                      servings: existing?.servings ?? (preferences?.servings ?? 2),
                                      servingsMode: existing?.servingsMode ?? 'cook_fresh_for_n',
                                      skipStorageConsumption: Boolean(existing?.skipStorageConsumption),
                                      hasShopping: !existing?.hasShopping,
                                      plannedTitle: existing?.plannedTitle,
                                    })
                                  }
                                  className={`min-h-[38px] px-1 rounded-lg border text-[10.5px] font-medium ${
                                    existing?.hasShopping
                                      ? 'bg-[#90C2F0]/20 border-[#90C2F0]/55 text-[#90C2F0]'
                                      : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#A896A3]'
                                  }`}
                                >
                                  Einkauf
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {cookedComponents.length > 0 && (
                      <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3.5 space-y-2">
                        <p className="text-xs font-semibold text-[#F5EFF3]">Batch-Reste ({cookedComponents.length})</p>
                        {cookedComponents.map((comp) => (
                          <div key={comp.id} className="flex items-center justify-between gap-2 text-xs py-1">
                            <div className="min-w-0">
                              <p className="font-medium text-[#F5EFF3] truncate">{comp.name}</p>
                              <p className="text-[11px] text-[#A896A3] tabular-nums">
                                {comp.portionsRemaining} Port. · {comp.storage === 'freezer' ? 'Gefrierfach' : 'Kühlschrank'}
                              </p>
                            </div>
                            {onUpdateCookedComponent && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateCookedComponent(comp.id, {
                                    portionsRemaining: Math.max(0, comp.portionsRemaining - 1),
                                  })
                                }
                                className="min-h-[36px] px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-[11px] text-[#6EC494]"
                              >
                                −1 Port.
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {mobileMorePage === 'settings' && (
                  <div className="space-y-3">
                    {mobileSettingsHint && (
                      <p role="status" className="text-xs text-[#6EC494] bg-[#1D1620] border border-[#6EC494]/35 rounded-lg px-3 py-2">
                        {mobileSettingsHint}
                      </p>
                    )}
                    {preferences && onUpdatePreferences && (
                      <>
                        <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3">
                          <p className="text-xs font-semibold text-[#F5EFF3]">Ernährung &amp; Portionen</p>
                          <select
                            aria-label="Ernährungsform"
                            value={preferences.diet}
                            onChange={(e) => onUpdatePreferences({ diet: e.target.value })}
                            className="w-full min-h-[42px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
                          >
                            {DIET_OPTIONS.map((d) => (
                              <option key={d} value={d}>
                                {d}
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-[#CFC1CB]">Standard-Portionen</span>
                            <div className="inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 p-0.5 tabular-nums">
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdatePreferences({ servings: Math.max(1, preferences.servings - 1) })
                                }
                                className="min-w-[38px] min-h-[38px] rounded-md inline-flex items-center justify-center text-[#CFC1CB]"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="px-2 font-semibold text-[#F5EFF3]">{preferences.servings}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdatePreferences({ servings: Math.min(8, preferences.servings + 1) })
                                }
                                className="min-w-[38px] min-h-[38px] rounded-md inline-flex items-center justify-center text-[#CFC1CB]"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-2.5">
                          <p className="text-xs font-semibold text-[#F5EFF3]">Standort &amp; PLZ (Aldi Süd/Nord)</p>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={10}
                              value={mobilePlzDraft}
                              onChange={(e) => setMobilePlzDraft(e.target.value)}
                              placeholder="PLZ"
                              aria-label="Postleitzahl"
                              className="w-24 shrink-0 min-h-[40px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
                            />
                            <input
                              type="text"
                              value={mobileCityDraft}
                              onChange={(e) => setMobileCityDraft(e.target.value)}
                              placeholder="Ort / Stadt"
                              aria-label="Ort oder Stadt"
                              className="flex-1 min-w-0 min-h-[40px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-[#A896A3] truncate">
                              Region: {detectAldiRegion(mobilePlzDraft || preferences.postalCode)}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const plz = mobilePlzDraft.trim();
                                const city = mobileCityDraft.trim();
                                const aldiRegion = detectAldiRegion(plz || preferences.postalCode);
                                const locationHint = formatLocationHint(
                                  plz,
                                  city,
                                  preferences.nearbyAreas,
                                  aldiRegion
                                );
                                onUpdatePreferences({
                                  postalCode: plz,
                                  city,
                                  aldiRegion,
                                  locationHint,
                                });
                                setMobileSettingsHint(`Standort gespeichert (${locationHint}).`);
                              }}
                              className="min-h-[36px] px-3 rounded-lg bg-[#6D214F] text-xs font-semibold text-[#F5EFF3] shrink-0"
                            >
                              Standort sichern
                            </button>
                          </div>
                        </div>

                        <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3">
                          <p className="text-xs font-semibold text-[#F5EFF3]">Bilder, Katalog &amp; Datenschutz</p>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-[#CFC1CB]">Bilder in Listen</span>
                            <select
                              aria-label="Bildmodus"
                              value={activePhotoMode}
                              onChange={(e) => {
                                const nextMode = e.target.value as PhotoMode;
                                if (onChangePhotoMode) {
                                  onChangePhotoMode(nextMode);
                                } else {
                                  onUpdatePreferences({ photoMode: nextMode });
                                }
                              }}
                              className="min-h-[38px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                            >
                              <option value="all">Echte + Studiofotos</option>
                              <option value="real_only">Nur echte Fotos</option>
                              <option value="icons_only">Nur lokale Symbole</option>
                            </select>
                          </div>

                          <button
                            type="button"
                            aria-pressed={!externalPhotosBlocked}
                            onClick={() => {
                              const currentPrivacy = preferences.privacy ?? DEFAULT_PRIVACY_PREFERENCES;
                              const nextEnable = externalPhotosBlocked;
                              onUpdatePreferences({
                                privacy: {
                                  ...currentPrivacy,
                                  localOnlyStrict: !nextEnable,
                                  excludeExternalImageEnrichment: !nextEnable,
                                },
                              });
                              setMobileSettingsHint(
                                nextEnable
                                  ? 'Externe Produktfotos (OpenFoodFacts / Suche) erlaubt.'
                                  : 'Nur noch lokale Bilder & Symbole erlaubt.'
                              );
                            }}
                            className={`w-full min-h-[40px] px-3 rounded-lg border text-xs font-medium flex items-center justify-between ${
                              !externalPhotosBlocked
                                ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                                : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                            }`}
                          >
                            <span className="inline-flex items-center gap-1.5 text-left">
                              <ImageDown className="w-3.5 h-3.5 text-[#DE6B9C] shrink-0" />
                              Externe Produktfotos erlauben
                            </span>
                            <span className="shrink-0">{!externalPhotosBlocked ? 'An' : 'Aus'}</span>
                          </button>

                          <div className="flex flex-wrap gap-2">
                            {onEnrichAllImages && (
                              <button
                                type="button"
                                disabled={mobileAllEnrichBusy}
                                onClick={async () => {
                                  setMobileAllEnrichBusy(true);
                                  try {
                                    const msg = await onEnrichAllImages({
                                      forceRefresh: true,
                                      allowExternalOverride: true,
                                    });
                                    setMobileSettingsHint(msg || 'Alle Produkt- & Angebotsbilder neu geladen.');
                                  } finally {
                                    setMobileAllEnrichBusy(false);
                                  }
                                }}
                                className="flex-1 min-h-[38px] px-3 rounded-lg bg-[#6D214F] text-xs font-semibold text-[#F5EFF3] inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                              >
                                {mobileAllEnrichBusy ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <RefreshCw className="w-3.5 h-3.5" />
                                )}
                                Alle Fotos neu laden
                              </button>
                            )}
                            {onListCatalog && (
                              <button
                                type="button"
                                onClick={() => setCatalogModalOpen(true)}
                                className="min-h-[38px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5"
                              >
                                <BookMarked className="w-3.5 h-3.5 text-[#DE6B9C]" />
                                Produktkatalog
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3">
                          <p className="text-xs font-semibold text-[#F5EFF3]">Kochzeit, Abneigungen &amp; Anzeige</p>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-[#CFC1CB]">Max. Kochzeit</span>
                            <select
                              aria-label="Maximale Kochzeit"
                              value={preferences.maxPrepMinutes}
                              onChange={(e) =>
                                onUpdatePreferences({ maxPrepMinutes: Number.parseInt(e.target.value, 10) || 35 })
                              }
                              className="min-h-[38px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                            >
                              {[15, 25, 35, 45, 60, 90].map((m) => (
                                <option key={m} value={m}>
                                  bis {m} Min.
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={mobileDislikesDraft}
                              onChange={(e) => setMobileDislikesDraft(e.target.value)}
                              placeholder="Abneigungen (z. B. Koriander, Oliven)"
                              aria-label="Abneigungen"
                              className="flex-1 min-w-0 min-h-[38px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                onUpdatePreferences({ dislikes: mobileDislikesDraft.trim() });
                                setMobileSettingsHint('Abneigungen aktualisiert.');
                              }}
                              className="min-h-[38px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs font-medium text-[#F5EFF3] shrink-0"
                            >
                              Sichern
                            </button>
                          </div>

                          {onChangeDisplay && (
                            <div className="space-y-1.5 text-xs">
                              <span className="text-[#CFC1CB] block">Informationsdichte</span>
                              <div className="grid grid-cols-3 gap-1.5">
                                {(
                                  [
                                    { id: 'minimal', label: 'Minimal' },
                                    { id: 'standard', label: 'Standard' },
                                    { id: 'detailed', label: 'Detailliert' },
                                  ] as Array<{ id: DisplayDensity; label: string }>
                                ).map((opt) => {
                                  const active = effectiveDisplay.density === opt.id;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      aria-pressed={active}
                                      onClick={() => {
                                        onChangeDisplay(DISPLAY_PRESETS[opt.id]);
                                        setMobileSettingsHint(`Informationsdichte auf „${opt.label}“ gestellt.`);
                                      }}
                                      className={`min-h-[36px] px-2 rounded-lg border text-[11px] font-medium ${
                                        active
                                          ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                          : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          <div className="space-y-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[#CFC1CB] inline-flex items-center gap-1.5">
                                <Palette className="w-3.5 h-3.5 text-[#DE6B9C]" />
                                Farbthema
                              </span>
                              {onOpenIntroSetup && (
                                <button
                                  type="button"
                                  onClick={onOpenIntroSetup}
                                  className="min-h-[30px] px-2.5 rounded-md bg-[#6D214F] text-[11px] font-semibold text-[#F5EFF3] inline-flex items-center gap-1"
                                >
                                  <Sparkles className="w-3 h-3" />
                                  Einrichtung
                                </button>
                              )}
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              {THEME_OPTIONS.map((t) => {
                                const activeTheme = (preferences.theme ?? 'bordeaux') === t.id;
                                return (
                                  <button
                                    key={t.id}
                                    type="button"
                                    aria-pressed={activeTheme}
                                    onClick={() => onUpdatePreferences({ theme: t.id })}
                                    className={`min-h-[36px] px-2.5 rounded-lg border text-left text-[11px] font-medium flex items-center gap-2 ${
                                      activeTheme
                                        ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                                        : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                                    }`}
                                  >
                                    <span
                                      className="w-3.5 h-3.5 rounded-full border border-white/25 shrink-0"
                                      style={{ backgroundColor: t.accentHex }}
                                    />
                                    <span className="truncate">{t.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-[#CFC1CB]">Start-Tab am Handy</span>
                            <select
                              aria-label="Start-Tab am Handy"
                              value={preferences.mobileStartTab ?? 'shopping'}
                              onChange={(e) =>
                                onUpdatePreferences({ mobileStartTab: e.target.value as MobileStartTab })
                              }
                              className="min-h-[38px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                            >
                              <option value="shopping">Einkauf</option>
                              <option value="inventory">Vorrat</option>
                              <option value="cook">Kochen</option>
                              <option value="camera">Kamera</option>
                            </select>
                          </div>
                          <button
                            type="button"
                            aria-pressed={Boolean(preferences.privacy?.maskAmountsOnHome)}
                            onClick={() => {
                              const currentPrivacy = preferences.privacy ?? DEFAULT_PRIVACY_PREFERENCES;
                              onUpdatePreferences({
                                privacy: {
                                  ...currentPrivacy,
                                  maskAmountsOnHome: !currentPrivacy.maskAmountsOnHome,
                                },
                              });
                            }}
                            className={`w-full min-h-[40px] px-3 rounded-lg border text-xs font-medium flex items-center justify-between ${
                              preferences.privacy?.maskAmountsOnHome
                                ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                                : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                            }`}
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <Eye className="w-3.5 h-3.5 text-[#DE6B9C]" />
                              Diskret-Modus (Beträge maskieren)
                            </span>
                            <span>{preferences.privacy?.maskAmountsOnHome ? 'An' : 'Aus'}</span>
                          </button>

                          <div className="pt-1 space-y-1.5">
                            <button
                              type="button"
                              aria-pressed={preferences.privacy?.lowDeviceStorage !== false}
                              onClick={() => {
                                const currentPrivacy = preferences.privacy ?? DEFAULT_PRIVACY_PREFERENCES;
                                const nextVal = currentPrivacy.lowDeviceStorage === false;
                                if (nextVal) {
                                  clearLazyPhotoCache(true);
                                }
                                onUpdatePreferences({
                                  privacy: {
                                    ...currentPrivacy,
                                    lowDeviceStorage: nextVal,
                                  },
                                });
                                setMobileSettingsHint(
                                  nextVal
                                    ? 'Server-First aktiv: Verlauf & Bildcaches bleiben nur auf dem Server.'
                                    : 'Erweiterter lokaler Geräte-Cache aktiviert.'
                                );
                              }}
                              className={`w-full min-h-[40px] px-3 rounded-lg border text-xs font-medium flex items-center justify-between ${
                                preferences.privacy?.lowDeviceStorage !== false
                                  ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                                  : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                              }`}
                            >
                              <span className="inline-flex items-center gap-1.5">
                                <Package className="w-3.5 h-3.5 text-[#DE6B9C]" />
                                Gerätespeicher minimal (Server-First)
                              </span>
                              <span>{preferences.privacy?.lowDeviceStorage !== false ? 'An' : 'Aus'}</span>
                            </button>
                            <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-[#A896A3] tabular-nums">
                              <span>Geräte-Cache: {measureDeviceStorageKb().totalKb} KB</span>
                              <button
                                type="button"
                                onClick={() => {
                                  clearLazyPhotoCache(true);
                                  const { freedKb } = clearDeviceCaches();
                                  setMobileSettingsHint(
                                    freedKb > 0
                                      ? `${freedKb} KB Geräte-Cache geleert (Serverdaten sicher).`
                                      : 'Geräte-Cache ist bereits minimal.'
                                  );
                                }}
                                className="text-[#DE6B9C] hover:underline"
                              >
                                Cache leeren
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setMobileMarketsOpen((v) => !v)}
                            aria-expanded={mobileMarketsOpen}
                            className="w-full p-4 flex items-center justify-between gap-2 text-left"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5">
                                <Store className="w-3.5 h-3.5 text-[#DE6B9C]" />
                                Märkte ({preferences.selectedStores.length} aktiv)
                              </p>
                              <p className="text-[11px] text-[#A896A3] truncate mt-0.5">
                                {preferences.selectedStores.length > 0
                                  ? preferences.selectedStores.join(', ')
                                  : 'Tippen, um deine Märkte einzustellen'}
                              </p>
                            </div>
                            <ChevronDown
                              className={`w-4 h-4 text-[#A896A3] shrink-0 transition-transform ${
                                mobileMarketsOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          {mobileMarketsOpen && (
                            <div className="px-4 pb-4 pt-1 border-t border-[#F5EFF3]/10 space-y-2.5">
                              <div className="flex flex-wrap gap-1.5 pt-2">
                                {DEFAULT_STORES.map((store) => {
                                  const active = preferences.selectedStores.some((s) => storeMatches(s, store));
                                  return (
                                    <button
                                      key={store}
                                      type="button"
                                      aria-pressed={active}
                                      onClick={() => {
                                        const next = active
                                          ? preferences.selectedStores.filter((s) => !storeMatches(s, store))
                                          : [...preferences.selectedStores, store];
                                        onUpdatePreferences({ selectedStores: next });
                                      }}
                                      className={`min-h-[36px] px-3 rounded-lg border text-xs font-medium ${
                                        active
                                          ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                          : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                                      }`}
                                    >
                                      {active ? '✓ ' : ''}
                                      {store}
                                    </button>
                                  );
                                })}
                              </div>
                              {customStores.length > 0 && (
                                <div className="pt-2 border-t border-[#F5EFF3]/10 space-y-1.5 text-xs">
                                  <p className="text-[11px] font-semibold text-[#A896A3]">
                                    Eigene Märkte ({customStores.length})
                                  </p>
                                  {customStores.map((cs) => (
                                    <div
                                      key={cs.id}
                                      className="flex items-center justify-between gap-2 rounded-lg bg-[#241B28] px-2.5 py-1.5"
                                    >
                                      <span className="text-[#F5EFF3] truncate">{cs.name}</span>
                                      {onDeleteCustomStore && (
                                        <button
                                          type="button"
                                          onClick={() => void onDeleteCustomStore(cs.id, cs.name)}
                                          aria-label={`${cs.name} entfernen`}
                                          className="min-w-[30px] min-h-[30px] rounded text-[#A896A3] hover:text-[#F5B5B5] inline-flex items-center justify-center"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </>
                    )}

                    {excludedRules.length > 0 && (
                      <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-2 text-xs">
                        <p className="font-semibold text-[#F5EFF3]">
                          Ausgeschlossene Gerichte ({excludedRules.length})
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {excludedRules.map((rule) => (
                            <button
                              key={rule.id}
                              type="button"
                              onClick={() => onDeleteExclusion?.(rule.id)}
                              className="px-2.5 py-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-[11px] text-[#CFC1CB] inline-flex items-center gap-1"
                            >
                              <span>{rule.itemName}</span>
                              {onDeleteExclusion && <X className="w-3 h-3 text-[#DE6B9C]" />}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {onToggleEquipment && (
                      <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[#F5EFF3]">Küchengeräte (Schnellwahl)</p>
                          {renderParitySection && (
                            <button
                              type="button"
                              onClick={() => setActiveMoreSection('settings')}
                              className="text-[11px] text-[#DE6B9C] hover:underline"
                            >
                              Alle Geräte
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {EQUIPMENT_GROUPS.slice(0, 2)
                            .flatMap((g) => g.items)
                            .map((eqName) => {
                              const active = Boolean(equipment[eqName]);
                              return (
                                <button
                                  key={eqName}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => onToggleEquipment(eqName)}
                                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium ${
                                    active
                                      ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                      : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                                  }`}
                                >
                                  {active ? '✓ ' : ''}
                                  {eqName}
                                </button>
                              );
                            })}
                        </div>
                      </div>
                    )}

                    {fullState && (
                      <button
                        type="button"
                        onClick={() => {
                          downloadTextFile(
                            `sparkueche-backup-${todayIso}.json`,
                            JSON.stringify(fullState, null, 2),
                            'application/json'
                          );
                          setMobileSettingsHint('JSON-Backup heruntergeladen.');
                        }}
                        className="w-full min-h-[44px] rounded-xl bg-[#1D1620] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center justify-center gap-2"
                      >
                        <Download className="w-4 h-4 text-[#6EC494]" />
                        Komplettes JSON-Backup sichern
                      </button>
                    )}

                    {renderParitySection && (
                      <button
                        type="button"
                        onClick={() => setActiveMoreSection('settings')}
                        className="w-full min-h-[44px] rounded-xl bg-[#241B28] border border-[#F5EFF3]/12 text-xs font-medium text-[#F5EFF3]"
                      >
                        Alle erweiterten Einstellungen &amp; Konten öffnen
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <>
                <h1 className="font-serif text-2xl font-medium text-[#F5EFF3]">Alle Bereiche &amp; Sync</h1>

                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 overflow-hidden">
                  <p className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A896A3] border-b border-[#F5EFF3]/[0.07]">
                    Weitere Bereiche
                  </p>
                  <div className="divide-y divide-[#F5EFF3]/[0.07]">
                    {(
                      [
                        {
                          page: 'inbox' as const,
                          label: 'Scan-Inbox',
                          badge: inboxEntries.length > 0 ? String(inboxEntries.length) : undefined,
                          icon: Inbox,
                          accent: 'text-[#DE6B9C]',
                        },
                        { page: 'budget' as const, label: 'Budget & Bons', icon: Wallet, accent: 'text-[#6EC494]' },
                        { page: 'calendar' as const, label: 'Kalender & Reste', icon: CalendarDays, accent: 'text-[#DE6B9C]' },
                        { page: 'settings' as const, label: 'Einstellungen', icon: Settings, accent: 'text-[#CFC1CB]' },
                      ]
                    ).map(({ page, label, badge, icon: Icon, accent }) => (
                      <button
                        key={page}
                        type="button"
                        onClick={() => setMobileMorePage(page)}
                        className="w-full min-h-[52px] px-4 flex items-center justify-between gap-3 text-sm font-medium text-[#F5EFF3] hover:bg-[#241B28]/70 text-left"
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <Icon className={`w-4 h-4 shrink-0 ${accent}`} />
                          <span className="truncate">{label}</span>
                        </span>
                        <span className="flex items-center gap-2 shrink-0 text-[#A896A3]">
                          {badge && (
                            <span className="text-xs font-semibold text-[#DE6B9C] tabular-nums">{badge}</span>
                          )}
                          <ChevronRight className="w-4 h-4" />
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {renderParitySection && (
                  <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 overflow-hidden">
                    <p className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A896A3] border-b border-[#F5EFF3]/[0.07]">
                      Erweiterte Detailansichten
                    </p>
                    <div className="divide-y divide-[#F5EFF3]/[0.07]">
                      {(
                        [
                          { id: 'home', label: 'Übersicht & Status', icon: Home, accent: 'text-[#DE6B9C]' },
                          { id: 'offers', label: 'Angebote & Märkte', icon: Store, accent: 'text-[#DE6B9C]' },
                          { id: 'inventory_full', label: 'Vorrat (Detail)', icon: Package, accent: 'text-[#6EC494]' },
                          { id: 'cooking_full', label: 'Kochen (Detail)', icon: Utensils, accent: 'text-[#E4B45C]' },
                          { id: 'planner', label: 'Wochenplan & Korb', icon: ArrowRightLeft, accent: 'text-[#6EC494]' },
                        ] as const
                      ).map(({ id, label, icon: Icon, accent }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setActiveMoreSection(id)}
                          className="w-full min-h-[52px] px-4 flex items-center justify-between gap-3 text-sm font-medium text-[#F5EFF3] hover:bg-[#241B28]/70 text-left"
                        >
                          <span className="flex items-center gap-3 min-w-0">
                            <Icon className={`w-4 h-4 shrink-0 ${accent}`} />
                            <span className="truncate">{label}</span>
                          </span>
                          <ChevronRight className="w-4 h-4 text-[#A896A3] shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[#F5EFF3]">Verknüpfte Geräte &amp; Live-Sync</p>
                      <p className="text-xs text-[#A896A3] mt-0.5">
                        {syncConnected
                          ? `${linkedDeviceCount} Gerät(e) im Haushalt verbunden`
                          : 'Mit Kopplungscode blitzschnell zwischen Handy und PC synchronisieren'}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-medium shrink-0 ${
                        syncConnected ? 'text-[#6EC494]' : 'text-[#A896A3]'
                      }`}
                    >
                      {syncConnected ? 'Verbunden' : 'Nicht gekoppelt'}
                    </span>
                  </div>
                  {onOpenLinkedDevices && (
                    <button
                      type="button"
                      onClick={onOpenLinkedDevices}
                      className="w-full min-h-[44px] rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center justify-center gap-2"
                    >
                      <Link2 className="w-4 h-4" />
                      Geräte &amp; Sync öffnen
                    </button>
                  )}
                </div>

                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5">
                        <Bell className="w-4 h-4 text-[#DE6B9C]" />
                        Ablauf-Erinnerungen
                      </p>
                      <p className="text-xs text-[#A896A3] mt-0.5">
                        {expiryAlertSummary.count > 0
                          ? `${expiryAlertSummary.count} aktuelle Hinweise (MHD & Auftauen)`
                          : 'Aktuell alles frisch — keine dringenden Abläufe'}
                      </p>
                    </div>
                    {onUpdateExpiryNotifications && (
                      <button
                        type="button"
                        aria-pressed={Boolean(expiryNotifications?.enabled)}
                        onClick={() => void handleToggleExpiryPush(!expiryNotifications?.enabled)}
                        className={`min-h-[44px] px-3 rounded-lg border text-xs font-semibold shrink-0 ${
                          expiryNotifications?.enabled
                            ? 'bg-[#6EC494]/18 border-[#6EC494]/50 text-[#6EC494]'
                            : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                        }`}
                      >
                        {expiryNotifications?.enabled ? 'Aktiv' : 'Aktivieren'}
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const perm = await requestNotificationPermission();
                      setNotifPerm(perm);
                      if (perm === 'granted') {
                        sendBrowserNotification(
                          expiryAlertSummary.title,
                          expiryAlertSummary.body,
                          `test-${Date.now()}`
                        );
                        setFeedback({ tone: 'ok', text: 'Test-Benachrichtigung gesendet.' });
                      } else {
                        setFeedback({
                          tone: 'info',
                          text: `Mitteilungsstatus: ${perm === 'unsupported' ? 'Nicht unterstützt' : 'Bitte im Browser erlauben'}.`,
                        });
                      }
                    }}
                    className="w-full min-h-[44px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3]"
                  >
                    Test-Benachrichtigung senden ({notifPerm === 'granted' ? 'erlaubt' : 'prüfen'})
                  </button>
                </div>

                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3 flex items-center justify-between gap-2">
                  <span className="text-xs text-[#A896A3]">Große Mehrspalten-Ansicht</span>
                  <button
                    type="button"
                    onClick={() => onSwitchToDesktop()}
                    className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Monitor className="w-3.5 h-3.5 text-[#CFC1CB]" />
                    PC-Layout öffnen
                  </button>
                </div>

                {onLogout && (
                  <div className="rounded-xl bg-[#1D1620] border border-[#E66A6A]/25 p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#F5EFF3] truncate">
                          {currentDisplayName || currentUsername || 'Konto'}
                        </p>
                        {currentUsername && (
                          <p className="text-xs text-[#A896A3] truncate">
                            Angemeldet als @{currentUsername}
                          </p>
                        )}
                      </div>
                      <span className="text-xs text-[#CFC1CB] shrink-0">Konto wechseln</span>
                    </div>
                    <button
                      type="button"
                      onClick={onLogout}
                      className="w-full min-h-[44px] px-3.5 rounded-lg bg-[#E66A6A]/15 border border-[#E66A6A]/45 hover:bg-[#E66A6A]/25 text-xs font-semibold text-[#F5B5B5] inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      Abmelden{currentUsername ? ` (${currentUsername})` : ''}
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </div>

      {/* Thumb-zone active store / trip filter strip while shopping */}
      {tab === 'shopping' &&
        shoppingSubTab === 'list' &&
        (mobileShopStoreCounts.length > 1 || mobileShopTripCounts.length > 1) && (
          <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 bg-[#161119]/95 backdrop-blur border-t border-[#F5EFF3]/10">
            <div className="max-w-md mx-auto px-3 py-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setMobileShopStoreFilter('all');
                  setMobileShopTripFilter('all');
                }}
                aria-pressed={mobileShopStoreFilter === 'all' && mobileShopTripFilter === 'all'}
                className={`min-h-[34px] px-2.5 rounded-lg border font-medium whitespace-nowrap shrink-0 ${
                  mobileShopStoreFilter === 'all' && mobileShopTripFilter === 'all'
                    ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                    : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB]'
                }`}
              >
                Alle ({openShopping.length})
              </button>
              {mobileShopStoreCounts.length > 1 &&
                mobileShopStoreCounts.map(([storeName, count]) => (
                  <button
                    key={`st-${storeName}`}
                    type="button"
                    onClick={() =>
                      setMobileShopStoreFilter((prev) => (prev === storeName ? 'all' : storeName))
                    }
                    aria-pressed={mobileShopStoreFilter === storeName}
                    className={`min-h-[34px] px-2.5 rounded-lg border font-medium whitespace-nowrap shrink-0 ${
                      mobileShopStoreFilter === storeName
                        ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                        : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB]'
                    }`}
                  >
                    {storeName} ({count})
                  </button>
                ))}
              {mobileShopTripCounts.length > 1 &&
                mobileShopTripCounts.map(([dateIso, meta]) => (
                  <button
                    key={`tr-${dateIso}`}
                    type="button"
                    onClick={() =>
                      setMobileShopTripFilter((prev) => (prev === dateIso ? 'all' : dateIso))
                    }
                    aria-pressed={mobileShopTripFilter === dateIso}
                    className={`min-h-[34px] px-2.5 rounded-lg border font-medium whitespace-nowrap shrink-0 ${
                      mobileShopTripFilter === dateIso
                        ? 'bg-[#244132] border-[#6EC494]/60 text-[#6EC494]'
                        : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#90C2F0]'
                    }`}
                  >
                    {meta.label} ({meta.count})
                  </button>
                ))}
            </div>
          </div>
        )}

      {/* Unified 5-tab bottom navigation bar matching Desktop order (>= 44px touch targets) */}
      <nav
        aria-label="Hauptnavigation"
        className="fixed inset-x-0 bottom-0 z-30 h-[calc(4rem+env(safe-area-inset-bottom))] pb-[env(safe-area-inset-bottom)] bg-[#161119]/95 backdrop-blur-md border-t border-[#F5EFF3]/12"
      >
        <div className="max-w-md mx-auto h-full grid grid-cols-5">
          {(
            [
              { key: 'home', label: 'Heute', icon: Home, count: 0 },
              { key: 'inventory', label: 'Vorrat', icon: Package, count: urgentCount },
              { key: 'shopping', label: 'Einkauf', icon: ShoppingCart, count: openShopping.length },
              { key: 'cook', label: 'Kochen', icon: ChefHat, count: activePlanned ? 1 : 0 },
              { key: 'budget', label: 'Budget', icon: Wallet, count: 0 },
            ] as const
          ).map(({ key, label, icon: Icon, count }) => {
            const active = tab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  active ? 'text-[#DE6B9C]' : 'text-[#A896A3] hover:text-[#F5EFF3]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="tabular-nums truncate max-w-full px-0.5">
                  {label}
                  {count > 0 ? ` (${count})` : ''}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <QuickActionSheet
        open={quickActionOpen}
        onClose={() => setQuickActionOpen(false)}
        activeContext={
          (tab === 'inventory'
            ? 'vorrat'
            : tab === 'shopping'
              ? 'wochenplan'
              : tab === 'cook'
                ? 'kochen'
                : tab === 'budget'
                  ? 'budget'
                  : tab === 'camera'
                    ? 'inbox'
                    : 'home') as QuickActionContext
        }
        inboxCount={inboxCount}
        isRealPhoneDevice={isRealPhoneDevice}
        mode="mobile"
        onScanBarcode={() => setBarcodeOpen(true)}
        onOpenReceiptScan={() => setTab('camera')}
        onOpenProductPhoto={() => setProductPhotoModalOpen(true)}
        onOpenInbox={() => {
          setActiveMoreSection(null);
          setMobileMorePage('inbox');
          setTab('more');
        }}
        onQuickManualAdd={() => {
          if (tab === 'shopping' || tab === 'budget' || tab === 'cook') {
            setTab(tab);
          } else {
            setTab('inventory');
          }
        }}
        onOpenCalendar={() => {
          setActiveMoreSection('calendar');
          setTab('more');
        }}
        onOpenLinkedDevices={onOpenLinkedDevices}
        onOpenSettings={() => {
          setActiveMoreSection('settings');
          setTab('more');
        }}
        onSwitchViewMode={() => onSwitchToDesktop()}
      />

      {barcodeOpen && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            open={barcodeOpen}
            mode="add"
            serverMode={serverMode}
            allowExternalLookup={serverMode || (Boolean(onLookupBarcode) && !preferences?.privacy?.localOnlyStrict)}
            allowCamera={isRealPhoneDevice}
            selectedStores={storeOptions}
            inventoryItems={inventory}
            onClose={() => setBarcodeOpen(false)}
            onLookupBarcode={effectiveBarcodeLookup}
            onConfirm={handleBarcodeConfirm}
          />
        </Suspense>
      )}

      {productPhotoModalOpen && (
        <Suspense fallback={null}>
          <ProductPhotoShoppingModal
            open={productPhotoModalOpen}
            allowCamera={isRealPhoneDevice}
            storeOptions={storeOptions}
            inventory={inventory}
            offers={offers}
            onLookupBarcode={effectiveBarcodeLookup}
            onAddToShoppingList={(item, store, extra) => {
              onAddShoppingItem?.(item, store, extra);
              setFeedback({ tone: 'ok', text: `„${item}“ zur Einkaufsliste hinzugefügt.` });
            }}
            onClose={() => setProductPhotoModalOpen(false)}
          />
        </Suspense>
      )}

      {applianceOpen && (
        <Suspense fallback={null}>
          <ApplianceIdentifyModal
            open={applianceOpen}
            serverMode={serverMode}
            allowCamera={isRealPhoneDevice}
            equipmentKeys={equipmentKeys}
            onClose={() => setApplianceOpen(false)}
            onIdentify={
              onIdentifyAppliance
                ? onIdentifyAppliance
                : async (file) => previewIdentifyAppliance(file.name)
            }
            onSave={async (payload) => {
              if (onSaveAppliance) await onSaveAppliance(payload);
              setFeedback({
                tone: 'ok',
                text: `Gerät „${payload.name}“ gespeichert und Ausstattung aktualisiert.`,
              });
            }}
          />
        </Suspense>
      )}

      {editingInvId && onUpdateInventoryItems && (() => {
        const target = inventory.find((it) => it.id === editingInvId);
        if (!target) return null;
        return (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm overflow-y-auto p-3 flex items-start justify-center">
            <div className="w-full max-w-lg my-4">
              <InventoryStockEditor
                item={target}
                todayIso={todayIso}
                selectedStores={storeOptions}
                onReplaceItem={(nextItem) => {
                  onUpdateInventoryItems((prev) =>
                    nextItem === null
                      ? prev.filter((it) => it.id !== target.id)
                      : prev.map((it) => (it.id === target.id ? nextItem : it))
                  );
                  if (nextItem === null) {
                    setEditingInvId(null);
                    setInvFeedback(`${target.name} aus Vorrat entfernt.`);
                  } else {
                    setInvFeedback(`${nextItem.name} aktualisiert.`);
                  }
                }}
                onOpenPhotoPicker={(itemForPhoto) => {
                  setPhotoModalItemId(itemForPhoto.id);
                  setPhotoSearchQ(itemForPhoto.name);
                  setPhotoCandidates([]);
                  if (onFetchPhotoCandidates) {
                    setPhotoLoading(true);
                    const pkg = (detectContainerKind(itemForPhoto.name, false) as PackagingKind | '') || 'auto';
                    void onFetchPhotoCandidates(itemForPhoto.id, itemForPhoto.name, pkg, itemForPhoto.barcode)
                      .then((cands) => setPhotoCandidates(cands))
                      .finally(() => setPhotoLoading(false));
                  }
                }}
                onClose={() => setEditingInvId(null)}
              />
            </div>
          </div>
        );
      })()}

      {photoModalItemId && (() => {
        const target = inventory.find((it) => it.id === photoModalItemId);
        if (!target) return null;
        return (
          <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm overflow-y-auto p-3 flex items-start justify-center">
            <div className="w-full max-w-md my-6 rounded-2xl bg-[#1D1620] border border-[#F5EFF3]/15 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-serif text-lg text-[#F5EFF3] truncate">Foto für {target.name}</h2>
                <button
                  type="button"
                  onClick={() => setPhotoModalItemId(null)}
                  aria-label="Fotoauswahl schließen"
                  className="min-w-[36px] min-h-[36px] rounded-lg bg-[#241B28] inline-flex items-center justify-center text-[#CFC1CB] shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!onFetchPhotoCandidates || !photoSearchQ.trim()) return;
                  setPhotoLoading(true);
                  const pkg = (detectContainerKind(photoSearchQ, false) as PackagingKind | '') || 'auto';
                  void onFetchPhotoCandidates(target.id, photoSearchQ.trim(), pkg, target.barcode)
                    .then((cands) => setPhotoCandidates(cands))
                    .finally(() => setPhotoLoading(false));
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={photoSearchQ}
                  onChange={(e) => setPhotoSearchQ(e.target.value)}
                  className="flex-1 min-w-0 min-h-[42px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
                  placeholder="Produktname suchen …"
                />
                <button
                  type="submit"
                  disabled={photoLoading}
                  className="min-h-[42px] px-3.5 rounded-lg bg-[#6D214F] text-xs font-semibold text-[#F5EFF3] shrink-0"
                >
                  {photoLoading ? 'Suche …' : 'Suchen'}
                </button>
              </form>
              {onUploadInventoryPhoto && (
                <label className="w-full min-h-[40px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center justify-center gap-2 cursor-pointer">
                  {photoUploadBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#DE6B9C]" />
                  ) : (
                    <ImagePlus className="w-4 h-4 text-[#DE6B9C]" />
                  )}
                  <span>
                    {photoUploadBusy ? 'Lade Foto hoch …' : 'Eigenes Foto aufnehmen / hochladen'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={photoUploadBusy}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      setPhotoUploadBusy(true);
                      try {
                        await onUploadInventoryPhoto(target.id, file);
                        setPhotoModalItemId(null);
                        setInvFeedback(`Eigenes Foto für „${target.name}“ gespeichert.`);
                      } catch (err) {
                        setInvFeedback(
                          err instanceof Error ? err.message : 'Foto-Upload fehlgeschlagen.'
                        );
                      } finally {
                        setPhotoUploadBusy(false);
                      }
                    }}
                    className="sr-only"
                  />
                </label>
              )}
              {photoLoading ? (
                <div className="py-8 text-center text-xs text-[#A896A3] flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[#DE6B9C]" />
                  Suche Produktfotos …
                </div>
              ) : photoCandidates.length === 0 ? (
                <p className="text-xs text-[#A896A3] py-4 text-center">
                  Keine passenden Kandidaten gefunden — probiere einen kürzeren Suchbegriff oder lade direkt ein Foto hoch.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2 max-h-[50svh] overflow-y-auto">
                  {photoCandidates.slice(0, 8).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={async () => {
                        if (!c.imageUrl) return;
                        if (onPickPhotoCandidate) {
                          await onPickPhotoCandidate(target.id, c.imageUrl);
                        } else if (onUpdateInventoryItems) {
                          onUpdateInventoryItems((prev) =>
                            prev.map((it) =>
                              it.id === target.id
                                ? {
                                    ...it,
                                    customImageDataUrl: c.imageUrl,
                                    photoVerified: true,
                                    barcode: c.ean || it.barcode,
                                  }
                                : it
                            )
                          );
                        }
                        setPhotoModalItemId(null);
                        setInvFeedback(`Produktfoto für ${target.name} übernommen.`);
                      }}
                      className="rounded-xl bg-[#241B28] border border-[#F5EFF3]/10 hover:border-[#C94B82] p-2 text-left space-y-1.5"
                    >
                      <ProductGlyph
                        iconKey={c.iconKey}
                        customImageDataUrl={c.imageUrl}
                        photoMode={c.source === 'studio' ? 'all' : undefined}
                        size="md"
                        label={c.title}
                        amount={c.quantity}
                      />
                      <p className="text-xs font-medium text-[#F5EFF3] line-clamp-2">{c.title}</p>
                      <p className="text-[10px] text-[#A896A3] truncate">{c.brand || c.source}</p>
                    </button>
                  ))}
                </div>
              )}
              {(onClearPhoto || onUpdateInventoryItems) && target.customImageDataUrl && (
                <button
                  type="button"
                  onClick={async () => {
                    if (onClearPhoto) {
                      await onClearPhoto(target.id);
                    } else if (onUpdateInventoryItems) {
                      onUpdateInventoryItems((prev) =>
                        prev.map((it) =>
                          it.id === target.id ? { ...it, customImageDataUrl: undefined, photoVerified: false } : it
                        )
                      );
                    }
                    setPhotoModalItemId(null);
                    setInvFeedback(`Foto von ${target.name} entfernt.`);
                  }}
                  className="w-full min-h-[40px] rounded-lg bg-[#241B28] border border-[#E66A6A]/35 text-xs text-[#F5B5B5]"
                >
                  Aktuelles Foto entfernen
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {checkoutOpen && (
        <div className="fixed inset-0 z-[65] bg-black/80 backdrop-blur-sm p-3 flex items-end sm:items-center justify-center">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (onUpdateInventoryItems && doneShopping.length > 0) {
                const exp = computeExpiresAt(10, new Date(`${todayIso}T12:00:00Z`));
                const createdItems: InventoryItem[] = doneShopping.map((sh, idx) => ({
                  id: `inv-chk-${Date.now()}-${idx}`,
                  name: sh.item,
                  quantity: 1,
                  amount: '',
                  category: sh.category || 'Trocken & Konserven',
                  status: statusFromExpiry(exp, todayIso),
                  shelfLifeDays: 10,
                  expiresAt: exp,
                  store: checkoutStore || sh.offerStore || sh.store || undefined,
                  priceEur: typeof sh.offerPrice === 'number' && sh.offerPrice > 0 ? sh.offerPrice : undefined,
                  iconKey: resolveIngredientIconKey(sh.item),
                  photoVerified: detectKnownBrands(sh.item).length === 0,
                  addedAt: todayIso,
                }));
                onUpdateInventoryItems((prev) => [...createdItems, ...prev]);
              }
              const parsedTotal = Number.parseFloat(checkoutAmount.replace(',', '.'));
              if (onAddExpense && Number.isFinite(parsedTotal) && parsedTotal > 0) {
                onAddExpense({
                  source: checkoutStore.trim() || 'Einkauf',
                  amountEur: Math.round(parsedTotal * 100) / 100,
                  budgetCategory: checkoutCat,
                  note: `Mobile-Einkauf (${doneShopping.length} Artikel)`,
                  spentAt: todayIso,
                });
              }
              onClearCheckedShopping?.();
              setCheckoutOpen(false);
              setFeedback({
                tone: 'ok',
                text: `${doneShopping.length} Artikel in den Vorrat übernommen${Number.isFinite(parsedTotal) && parsedTotal > 0 ? ` & ${formatEur(parsedTotal)} gebucht` : ''}.`,
              });
            }}
            className="w-full max-w-md rounded-2xl bg-[#1D1620] border border-[#F5EFF3]/15 p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-serif text-lg text-[#F5EFF3]">Einkauf abschließen ({doneShopping.length})</h2>
              <button
                type="button"
                onClick={() => setCheckoutOpen(false)}
                aria-label="Schließen"
                className="min-w-[36px] min-h-[36px] rounded-lg bg-[#241B28] inline-flex items-center justify-center text-[#CFC1CB]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#CFC1CB]">
              Alle abgehakten Artikel wandern direkt in deinen Vorrat; der Betrag wird optional ins Budget gebucht.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Markt"
                value={checkoutStore}
                onChange={(e) => setCheckoutStore(e.target.value)}
                className="min-h-[42px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
              >
                {storeOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
                <option value="Einkauf">Einkauf</option>
              </select>
              <input
                type="text"
                inputMode="decimal"
                value={checkoutAmount}
                onChange={(e) => setCheckoutAmount(e.target.value)}
                placeholder="Gesamt € (optional)"
                aria-label="Gesamtbetrag in Euro"
                className="min-h-[42px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
              />
            </div>
            <select
              aria-label="Budgetkategorie"
              value={checkoutCat}
              onChange={(e) => setCheckoutCat(e.target.value as BudgetCategory)}
              className="w-full min-h-[42px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
            >
              {BUDGET_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="w-full min-h-[46px] rounded-xl bg-[#C94B82] hover:bg-[#d65a90] text-sm font-semibold text-[#F5EFF3]"
            >
              In Vorrat &amp; Budget übernehmen
            </button>
          </form>
        </div>
      )}

      {reviewEntry && (
        <ReceiptReviewModal
          entry={reviewEntry}
          selectedStores={storeOptions}
          initialFocusIndex={reviewFocusItemIdx}
          onClose={() => {
            setReviewEntry(null);
            setReviewFocusItemIdx(null);
            setOptInVisionPayload(null);
          }}
          onSaveDraft={(cleaned) => {
            onUpdateInboxEntry?.(cleaned);
            setReviewEntry(null);
            setReviewFocusItemIdx(null);
            setFeedback({
              tone: 'ok',
              text: `Änderungen an „${cleaned.sourceLabel}“ gespeichert.`,
            });
          }}
          onCommit={(cleaned) => {
            onUpdateInboxEntry?.(cleaned);
            if (onCommitScan) {
              onCommitScan(cleaned);
            }
            setReviewEntry(null);
            setReviewFocusItemIdx(null);
            setFeedback({
              tone: 'ok',
              text: `„${cleaned.sourceLabel}“ (${cleaned.items.length} Artikel) in Vorrat & Budget übernommen.`,
            });
          }}
        />
      )}
      {catalogModalOpen && onListCatalog && onUploadCatalogPhoto && onDeleteCatalogEntry && (
        <Suspense fallback={null}>
          <ProductCatalogModal
            open={catalogModalOpen}
            onClose={() => setCatalogModalOpen(false)}
            onListCatalog={onListCatalog}
            onUploadCatalogPhoto={onUploadCatalogPhoto}
            onDeleteCatalogEntry={onDeleteCatalogEntry}
            onOpenBarcodeAdd={() => {
              setCatalogModalOpen(false);
              setBarcodeOpen(true);
            }}
            onAddEntryToInventory={(entry) => {
              if (!onUpdateInventoryItems) return;
              const days = Math.max(1, entry.defaultShelfLifeDays || 14);
              const expiresAt = computeExpiresAt(days, new Date(`${todayIso}T12:00:00Z`));
              const newItem: InventoryItem = {
                id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                name: entry.name,
                quantity: 1,
                amount: normalizeAmountWithFillTag(entry.quantityLabel || ''),
                category: entry.category,
                status: statusFromExpiry(expiresAt, todayIso),
                shelfLifeDays: days,
                expiresAt,
                iconKey: entry.iconKey || resolveIngredientIconKey(entry.name),
                customImageDataUrl: entry.imageUrl || undefined,
                photoVerified: true,
                addedAt: todayIso,
                store: entry.store || undefined,
                barcode: entry.ean || undefined,
              };
              onUpdateInventoryItems((prev) => [newItem, ...prev]);
              setInvFeedback(`${entry.name} aus dem Produktkatalog hinzugefügt.`);
            }}
          />
        </Suspense>
      )}
      {mobileDetailModalTarget && (
        <RecipeDetailModal
          open
          onClose={() => setMobileDetailModalTarget(null)}
          slot={mobileDetailModalTarget.slot}
          recipe={mobileDetailModalTarget.recipe}
          initialServings={mobileDetailModalTarget.servings}
          onSaveToCustomRecipes={onSaveCustomRecipe}
        />
      )}
    </div>
  );
});
