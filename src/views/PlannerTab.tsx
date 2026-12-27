import React, { Suspense, lazy, memo, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  ArrowUpDown,
  Ban,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  Heart,
  Lock,
  MapPin,
  Maximize2,
  Minus,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  SkipForward,
  Snowflake,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Unlock,
  Utensils,
  X,
} from 'lucide-react';
import { DisplayOptionsMenu } from '../components/DisplayOptionsMenu';
import { MealPlanHistoryControls } from '../components/InventoryHistoryControls';
import { MealSlotIconBadge } from '../components/MealSlotIcon';
import { ProductGlyph } from '../components/ProductGlyph';
import { PlanReviewModal } from '../components/PlanReviewModal';
import { RecipeDetailModal } from '../components/RecipeDetailModal';
import { countOffersCoveringDateRange } from '../lib/reservedRecipes';
import { SortControl, type SortOption } from '../components/SortControl';
import { SubTabBar } from '../components/SubTabBar';

const GuidedWeekPlanWizard = lazy(() =>
  import('../components/GuidedWeekPlanWizard').then((m) => ({ default: m.GuidedWeekPlanWizard }))
);
import {
  DEFAULT_DISPLAY_PREFERENCES,
  MODULAR_NECESSITY_MODULES,
  PLAN_SCENARIO_META,
  STAPLE_GROUP_META,
  inferStapleGroup,
} from '../lib/catalogs';
import {
  AISLE_LABELS,
  classifyShoppingAisle,
  getAisleSortIndex,
  getStoreAisleOrder,
  type AisleKey,
} from '../lib/aisleOrder';
import {
  DEFAULT_STORES,
  INVENTORY_CATEGORIES,
  calculateShoppingCostSummary,
  cleanOfferDisplayName,
  computeNormalizedUnitPrice,
  formatEur,
  isNonBuyable,
  normalizeBaseShoppingItem,
  parseGermanFloat,
  resolveIngredientIconKey,
  storeMatches,
} from '../lib/domain';
import {
  PlanImpactReport,
  SelectedDayImpactBar,
} from '../components/PlanImpactReport';
import { buildPlanImpactReport } from '../lib/planReport';
import {
  DAY_SCHEDULE_LABELS,
  DEFAULT_MEAL_SLOTS,
  computeInventorySignature,
  formatPlanDateRangeLabel,
  getDayModeMeta,
  getShopClosedReason,
  isOfferStale,
  resolveDayDisabledSlotIds,
  resolveDayScheduleType,
} from '../lib/plannerLogic';
import {
  QUICK_SNACK_PRESETS,
  findCatalogRecipeByTitle,
  type QuickSnackPreset,
} from '../lib/seedData';
import {
  auditMealPlanVariety,
  autoResolveExpiryConflictsOnPlan,
  canonicalBuyKey,
  computeClosedShopDatesForPlan,
  countPlannedItemsPendingForShopping,
  dedupeExpiryScheduleConflicts,
  evaluatePlanStapleAdvisories,
  findExpiryScheduleConflicts,
  findUnscheduledUrgentPantryItems,
  getSlotRecipeAlternatives,
  getStorePlaceMeta,
  matchPlannedItemToShoppingList,
  matchesWithSynonyms,
  partitionUnscheduledUrgentPantryItems,
  rankAllOfferCandidatesForIngredient,
  refreshMealPlanWithLiveData,
  sanitizeMealPlan,
} from '../lib/smartPlanner';
import {
  buildReconciliationPlan,
  getHiddenShoppingFilterLabel,
  type ActionToastAction,
  type ActionToastTone,
} from '../lib/actionFeedback';
import {
  computeNextUnplannedDateIso,
  findUncheckedPlanShoppingItems,
  getDayLockState,
  hasActiveConfirmedPlan,
  isPlanDayPopulated,
  partitionPlanCycles,
  resolveDayPlanStatus,
} from '../lib/planLifecycle';
import type { MealPlanHistoryState } from '../lib/mealPlanHistory';
import { isItemCriticalFood, isShelfStableNonCriticalItem } from '../lib/stock';
import {
  addDaysIso,
  extractSafeHttpUrl,
  isDirectRecipeUrl,
  isExclusionActiveOn,
  mealMatchesExclusion,
  stripQuantityPrefix,
} from '../lib/tasteLearning';
import { PLANNER_COLOR_LEGEND, SEMANTIC_CATEGORIES } from '../lib/semanticColors';
import type {
  CalendarDayEntry,
  CookedComponent,
  CustomDishIngredient,
  DayScheduleType,
  DisplayPreferences,
  DiversityFocus,
  ExcludedRule,
  FavoriteDishEntry,
  InventoryCategory,
  InventoryItem,
  MealPlan,
  MealPlanDay,
  MealPlanOfferOverride,
  MealSlotConfig,
  PlannedMealSlot,
  PlannedShoppingItem,
  PlannedShoppingRowAction,
  PreferenceSuggestion,
  RecipeCard,
  ReservedRecipe,
  ScopeMode,
  ShoppingAction,
  ShoppingCadenceMode,
  ShoppingItem,
  ShoppingPriority,
  ShoppingScheduleConfig,
  SlotConsumptionStatus,
  SortDirection,
  StapleBuyStrategy,
  StapleGroup,
  StapleRule,
  StorePlaceMeta,
  UserPreferences,
  WeeklyOffer,
  WorkScheduleConfig,
} from '../lib/types';

type PlannerSubTab = 'week' | 'preview' | 'shopping';
type BasketSortKey = 'subtotal' | 'store' | 'count';
type MatchSortKey = 'savings' | 'price' | 'store' | 'item';
type DaySortKey = 'date' | 'prep_time' | 'cost' | 'title' | 'store' | 'buy_count';
type ShoppingSortKey = 'status' | 'item' | 'store' | 'category' | 'price' | 'priority';
type ShoppingGroupMode = 'store' | 'buy_date' | 'aisle' | 'category' | 'flat';

const PRIORITY_RANK: Record<ShoppingPriority, number> = {
  hoch: 0,
  normal: 1,
  niedrig: 2,
};

const BASKET_SORT_OPTIONS: Array<SortOption<BasketSortKey>> = [
  { value: 'subtotal', label: 'Summe' },
  { value: 'store', label: 'Markt' },
  { value: 'count', label: 'Artikelzahl' },
];

const MATCH_SORT_OPTIONS: Array<SortOption<MatchSortKey>> = [
  { value: 'savings', label: 'Ersparnis' },
  { value: 'price', label: 'Angebotspreis' },
  { value: 'store', label: 'Markt' },
  { value: 'item', label: 'Artikel' },
];

const DAY_SORT_OPTIONS: Array<SortOption<DaySortKey>> = [
  { value: 'date', label: 'Datum' },
  { value: 'prep_time', label: 'Kochzeit' },
  { value: 'cost', label: 'Kosten' },
  { value: 'title', label: 'Gericht' },
  { value: 'store', label: 'Markt' },
  { value: 'buy_count', label: 'Einkaufs-Zutaten' },
];

const SHOP_SORT_OPTIONS: Array<SortOption<ShoppingSortKey>> = [
  { value: 'status', label: 'Offen zuerst' },
  { value: 'priority', label: 'Priorität' },
  { value: 'item', label: 'Artikel' },
  { value: 'store', label: 'Markt' },
  { value: 'category', label: 'Kategorie' },
  { value: 'price', label: 'Preis' },
];

function parsePrepMinutes(text: string): number {
  const match = text.match(/(\d+)/);
  return match ? Number.parseInt(match[1], 10) : 999;
}

function formatCleanSummary(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (/###\s+\S+:|\*\*Zutaten:\*\*|\*\*Zubereitung:\*\*|^#{1,3}\s+/m.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}

export interface AddShoppingExtras {
  category?: InventoryCategory;
  priority?: ShoppingPriority;
  note?: string;
  offerStore?: string;
  offerProduct?: string;
  offerPrice?: number;
  plannedBuyDate?: string;
  plannedBuyLabel?: string;
  suppressToast?: boolean;
}

interface PlannerTabProps {
  mealPlan: MealPlan;
  weeklyTargetEur: number;
  shoppingList: ShoppingItem[];
  offers: WeeklyOffer[];
  selectedStores: string[];
  todayIso?: string;
  inventory?: InventoryItem[];
  cookedComponents?: CookedComponent[];
  stapleRules?: StapleRule[];
  equipment?: Record<string, boolean>;
  onAddStapleRule?: (rule: Omit<StapleRule, 'id'>) => void;
  onUpdateStapleRules?: (next: StapleRule[]) => void;
  preferences?: UserPreferences;
  storeAisleOrders?: Record<string, string[]>;
  onUpdateStoreAisleOrder?: (store: string, nextOrder: string[]) => void;
  calendarDays?: CalendarDayEntry[];
  selectedDateIso?: string;
  onSelectDateIso?: (iso: string) => void;
  onOpenCalendar?: () => void;
  display?: DisplayPreferences;
  onChangeDisplay?: (next: DisplayPreferences) => void;
  pendingActions: Record<string, ShoppingAction>;
  replanNotice: string | null;
  onDismissReplanNotice: () => void;
  mealPlanHistory?: MealPlanHistoryState;
  onUndoMealPlan?: () => void;
  onRedoMealPlan?: () => void;
  onJumpMealPlanPast?: (pastIndex: number) => void;
  onJumpMealPlanFuture?: (futureIndex: number) => void;
  onClearMealPlanHistory?: () => void;
  onReplanWeek: (opts?: { mustIncludePantryIds?: string[] }) => void;
  onReplanDay: (dayIndex: number, extraAvoidTitle?: string) => void;
  onApplyPlannedShoppingUpdates?: (payload: {
    actions: Record<string, PlannedShoppingRowAction>;
    favoritesToToggle?: string[];
    unskipKeys?: string[];
    offerOverridesPatch?: Record<string, MealPlanOfferOverride | null>;
    stapleWatchItems?: PlannedShoppingItem[];
    reworkPlan?: boolean;
  }) => void;
  onApplyGuidedPlan?: (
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
      diversityFocus?: DiversityFocus;
    }
  ) => void;
  onUpdateShoppingSchedule?: (next: ShoppingScheduleConfig) => void;
  onConfirmWeekPlan?: (options: { addMissingToShopping: boolean; syncToCalendar: boolean }) => void;
  onRemovePlanShoppingItems?: () => void;
  onDeleteMealPlan?: (opts?: { removeUncheckedShoppingItems?: boolean }) => void;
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
    status: SlotConsumptionStatus,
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
  customRecipes?: RecipeCard[];
  reservedRecipes?: ReservedRecipe[];
  onRemoveReservedRecipe?: (id: string) => void;
  onClearReservedRecipes?: () => void;
  onReserveRecipe?: (recipe: RecipeCard, opts?: { preferredDateIso?: string; servings?: number }) => void;
  onToggleIngredientPreference?: (ingredientName: string, target: 'favorite' | 'dislike') => void;
  onSaveCustomRecipe?: (recipe: RecipeCard) => void;
  onUpdateFavoriteDishes?: (nextFavorites: FavoriteDishEntry[]) => void;
  onGeneratePlanFromFavorites?: (daysCount: number) => void;
  onReconcilePlannedShoppingList?: () => void;
  onUpdateStorePlace?: (store: string, patch: Partial<StorePlaceMeta>) => void;
  excludedRules?: ExcludedRule[];
  onAddExclusion?: (rule: Omit<ExcludedRule, 'id'>) => void;
  onRemoveExclusion?: (id: string) => void;
  onExcludeAndReplanDay?: (itemName: string, mode: 'snooze' | 'never', dayIndex: number) => void;
  preferenceSuggestions?: PreferenceSuggestion[];
  onRespondSuggestion?: (id: string, action: 'accept' | 'snooze' | 'dismiss') => void;
  externalNavSignal?: {
    subTab: PlannerSubTab;
    resetFilters?: boolean;
    nonce: number;
  } | null;
  onActiveSubTabChange?: (subTab: PlannerSubTab) => void;
  onNotify?: (
    message: string,
    opts?: { tone?: ActionToastTone; action?: ActionToastAction }
  ) => void;
  onAddShoppingItem: (item: string, store: string, extra?: AddShoppingExtras) => void;
  onRemoveShoppingItem?: (id: string) => void;
  onSwapShoppingOffer: (itemId: string, offer: WeeklyOffer) => void;
  onToggleChecked: (id: string) => void;
  onQueueAction: (id: string, action: ShoppingAction) => void;
  onApplyPending: () => void;
  onClearChecked: () => void;
}

const ACTION_LABELS: Record<ShoppingAction, string> = {
  keep: 'Behalten',
  have: 'Habe ich schon',
  remove: 'Entfernen',
  exclude: 'Ausschließen',
};

export const PlannerTab: React.FC<PlannerTabProps> = memo(({
  mealPlan,
  weeklyTargetEur,
  shoppingList,
  offers,
  selectedStores,
  todayIso = new Date().toISOString().slice(0, 10),
  inventory = [],
  cookedComponents = [],
  stapleRules = [],
  equipment,
  onAddStapleRule,
  onUpdateStapleRules,
  preferences,
  storeAisleOrders,
  onUpdateStoreAisleOrder,
  calendarDays = [],
  selectedDateIso,
  onSelectDateIso,
  onOpenCalendar,
  display = DEFAULT_DISPLAY_PREFERENCES,
  onChangeDisplay,
  pendingActions,
  replanNotice,
  onDismissReplanNotice,
  mealPlanHistory,
  onUndoMealPlan,
  onRedoMealPlan,
  onJumpMealPlanPast,
  onJumpMealPlanFuture,
  onClearMealPlanHistory,
  onReplanWeek,
  onReplanDay,
  onApplyPlannedShoppingUpdates,
  onApplyGuidedPlan,
  onUpdateShoppingSchedule,
  onConfirmWeekPlan,
  onRemovePlanShoppingItems,
  onDeleteMealPlan,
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
  customRecipes = [],
  reservedRecipes = [],
  onRemoveReservedRecipe,
  onClearReservedRecipes,
  onReserveRecipe,
  onToggleIngredientPreference,
  onSaveCustomRecipe,
  onUpdateFavoriteDishes,
  onGeneratePlanFromFavorites,
  onReconcilePlannedShoppingList,
  onUpdateStorePlace,
  excludedRules = [],
  onAddExclusion,
  onRemoveExclusion,
  onExcludeAndReplanDay,
  preferenceSuggestions: _preferenceSuggestions = [],
  onRespondSuggestion: _onRespondSuggestion,
  externalNavSignal,
  onActiveSubTabChange,
  onNotify,
  onAddShoppingItem,
  onRemoveShoppingItem,
  onSwapShoppingOffer,
  onToggleChecked,
  onQueueAction,
  onApplyPending,
  onClearChecked,
}) => {
  const vis = display.planner;
  const defaultHouseholdServings = Math.max(1, preferences?.servings || 1);
  const livePlanningPrefs = useMemo(() => {
    if (!preferences) return undefined;
    return {
      ...preferences,
    };
  }, [
    preferences?.servings,
    preferences?.selectedStores,
    preferences?.storePlaces,
    preferences?.offersStaleAfterDays,
    preferences?.stockUpStrategy,
    preferences?.mealSlots,
    preferences?.workSchedule,
    preferences?.shoppingSchedule,
    preferences?.storageProfile,
    preferences?.favoriteDairyMilk,
    preferences?.favoriteCheeses,
    preferences?.diet,
    preferences?.cuisines,
    preferences?.occasionRules,
    preferences?.favoriteDishes,
  ]);
  const displayMealPlan = useMemo(
    () =>
      livePlanningPrefs
        ? refreshMealPlanWithLiveData(mealPlan, {
            inventory,
            offers,
            preferences: livePlanningPrefs,
            todayIso,
          })
        : sanitizeMealPlan(mealPlan, todayIso, defaultHouseholdServings),
    [mealPlan, inventory, offers, livePlanningPrefs, todayIso, defaultHouseholdServings]
  );
  const liveInventorySig = useMemo(() => computeInventorySignature(inventory), [inventory]);
  const isPlanPantryStale = Boolean(
    mealPlan.pantrySnapshotSignature && mealPlan.pantrySnapshotSignature !== liveInventorySig
  );
  const [dismissedUrgentIds, setDismissedUrgentIds] = useState<Record<string, boolean>>({});
  const [deselectedUrgentIds, setDeselectedUrgentIds] = useState<Record<string, boolean>>({});
  const [showExpiryDetails, setShowExpiryDetails] = useState(false);
  const [showUrgentSelect, setShowUrgentSelect] = useState(false);
  const [dismissedExpiryKeys, setDismissedExpiryKeys] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem('sparkueche_dismissed_expiry_conflicts_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      return [];
    }
  });
  const [detailModalTarget, setDetailModalTarget] = useState<{
    slot: PlannedMealSlot;
    recipe: RecipeCard | null;
    servings: number;
    isCustom: boolean;
  } | null>(null);
  const dismissExpiryConflictKeys = (keys: string[]) => {
    if (keys.length === 0) return;
    setDismissedExpiryKeys((prev) => {
      const next = Array.from(new Set([...prev, ...keys])).slice(-120);
      try {
        window.localStorage.setItem('sparkueche_dismissed_expiry_conflicts_v1', JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };
  const [planReportExpanded, setPlanReportExpanded] = useState(false);
  const planImpactReport = useMemo(
    () => buildPlanImpactReport(displayMealPlan, inventory, todayIso),
    [displayMealPlan, inventory, todayIso]
  );
  const {
    schedulable: schedulableUrgentItems,
    unmatchable: unmatchableUrgentItems,
    attemptedUnscheduled: attemptedUnscheduledUrgentItems,
  } = useMemo(() => {
    const rawUrgent = findUnscheduledUrgentPantryItems(
      inventory,
      displayMealPlan.days,
      dismissedUrgentIds,
      12,
      todayIso
    );
    const partitioned = partitionUnscheduledUrgentPantryItems(rawUrgent, {
      preferences: livePlanningPrefs,
      excludedRules,
      equipment,
      todayIso,
    });
    const attemptedSet = new Set(
      !isPlanPantryStale ? (displayMealPlan.unschedulablePantryIds ?? []) : []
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
  }, [
    inventory,
    displayMealPlan.days,
    displayMealPlan.unschedulablePantryIds,
    isPlanPantryStale,
    dismissedUrgentIds,
    livePlanningPrefs,
    excludedRules,
    equipment,
    todayIso,
  ]);
  const closedShopDates = useMemo(
    () =>
      computeClosedShopDatesForPlan(
        displayMealPlan.days,
        todayIso,
        preferences,
        calendarDays,
        displayMealPlan.shoppingSchedule
      ),
    [displayMealPlan.days, displayMealPlan.shoppingSchedule, todayIso, preferences, calendarDays]
  );
  const expiryConflictOpts = useMemo(
    () => ({ closedShopDates, federalState: preferences?.federalState }),
    [closedShopDates, preferences?.federalState]
  );
  const allExpiryConflicts = useMemo(
    () =>
      dedupeExpiryScheduleConflicts(
        findExpiryScheduleConflicts(inventory, displayMealPlan.days, todayIso, expiryConflictOpts)
      ),
    [inventory, displayMealPlan.days, todayIso, expiryConflictOpts]
  );
  const dismissedExpiryKeySet = useMemo(() => new Set(dismissedExpiryKeys), [dismissedExpiryKeys]);
  const expiryConflicts = useMemo(
    () => allExpiryConflicts.filter((c) => !dismissedExpiryKeySet.has(`${c.itemId}::${c.expiresAt}`)),
    [allExpiryConflicts, dismissedExpiryKeySet]
  );
  const canActuallyAutoResolveExpiry = useMemo(() => {
    if (expiryConflicts.length === 0) return false;
    const beforeSet = new Set(
      findExpiryScheduleConflicts(inventory, displayMealPlan.days, todayIso, expiryConflictOpts).map(
        (c) => c.itemId
      )
    );
    const resolvedDays = autoResolveExpiryConflictsOnPlan(
      displayMealPlan.days,
      inventory,
      todayIso,
      expiryConflictOpts
    );
    const afterSet = new Set(
      findExpiryScheduleConflicts(inventory, resolvedDays, todayIso, expiryConflictOpts).map(
        (c) => c.itemId
      )
    );
    return afterSet.size < beforeSet.size;
  }, [expiryConflicts.length, inventory, displayMealPlan.days, todayIso, expiryConflictOpts]);
  const deduplicatedInfoOnlyUrgentNames = useMemo(() => {
    const seen = new Set<string>();
    const names: string[] = [];
    for (const item of [...attemptedUnscheduledUrgentItems, ...unmatchableUrgentItems]) {
      const cleaned = item.name.trim();
      const key = cleaned.toLowerCase();
      if (!cleaned || seen.has(key)) continue;
      seen.add(key);
      names.push(cleaned);
    }
    return names;
  }, [attemptedUnscheduledUrgentItems, unmatchableUrgentItems]);
  const [stagedPlanActions, setStagedPlanActions] = useState<Record<string, PlannedShoppingRowAction>>({});
  const [stagedFavorites, setStagedFavorites] = useState<Record<string, string>>({});
  const [stagedWatchItems, setStagedWatchItems] = useState<Record<string, PlannedShoppingItem>>({});
  const [stagedOfferOverrides, setStagedOfferOverrides] = useState<Record<string, MealPlanOfferOverride>>({});
  const [openOtherMenuKey, setOpenOtherMenuKey] = useState<string | null>(null);
  const [offerPickerKey, setOfferPickerKey] = useState<string | null>(null);
  const [selectedTripFilter, setSelectedTripFilter] = useState<string>('all');

  const calendarByDate = useMemo(
    () => new Map(calendarDays.map((d) => [d.dateIso, d])),
    [calendarDays]
  );
  const shoppingTripsOverview = useMemo(
    () => displayMealPlan.shoppingTrips ?? [],
    [displayMealPlan.shoppingTrips]
  );
  const shoppingTripByDate = useMemo(
    () => new Map(shoppingTripsOverview.map((t) => [t.dateIso, t])),
    [shoppingTripsOverview]
  );
  const shoppingTripById = useMemo(
    () => new Map(shoppingTripsOverview.map((t) => [t.id, t])),
    [shoppingTripsOverview]
  );
  const plannedBuyByKey = useMemo(() => {
    const map = new Map<string, PlannedShoppingItem>();
    for (const p of displayMealPlan.plannedShoppingList ?? []) {
      if (p.key && !map.has(p.key)) map.set(p.key, p);
    }
    return map;
  }, [displayMealPlan.plannedShoppingList]);
  const [activeSubTab, setActiveSubTab] = useState<PlannerSubTab>('week');
  const [justAddedManual, setJustAddedManual] = useState(false);
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const [collapsedSlots, setCollapsedSlots] = useState<Record<string, boolean>>({});
  const [expiryActionFeedback, setExpiryActionFeedback] = useState<string | null>(null);
  const [showPriceComparison, setShowPriceComparison] = useState(true);
  const [expandedSlotActions, setExpandedSlotActions] = useState<Record<string, boolean>>({});
  const [expandedUsageKeys, setExpandedUsageKeys] = useState<Record<string, boolean>>({});
  const [quickDraftByDay, setQuickDraftByDay] = useState<Record<string, string>>({});
  const [quickSlotByDay, setQuickSlotByDay] = useState<Record<string, string>>({});
  const [quickIngsByDay, setQuickIngsByDay] = useState<Record<string, CustomDishIngredient[]>>({});
  const [quickIngNameDraft, setQuickIngNameDraft] = useState('');
  const [quickIngAmtDraft, setQuickIngAmtDraft] = useState('');
  const [openQuickAddDay, setOpenQuickAddDay] = useState<string | null>(null);
  const [cookedSlotFeedback, setCookedSlotFeedback] = useState<Record<string, boolean>>({});
  const [reconciledFeedback, setReconciledFeedback] = useState(false);
  const [wizardEditorSignal, setWizardEditorSignal] = useState<{
    nonce: number;
    mode: 'replace' | 'append';
  } | null>(null);
  const openWizardForPlan = (mode: 'replace' | 'append' = 'replace') => {
    setWizardEditorSignal({ nonce: Date.now(), mode });
    if (typeof document !== 'undefined') {
      window.setTimeout(() => {
        document.getElementById('guided-plan-wizard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  };
  const [showFavoritesPanel, setShowFavoritesPanel] = useState(false);
  const [favTitleDraft, setFavTitleDraft] = useState('');
  const [favIngsDraft, setFavIngsDraft] = useState('');
  const [favQuickDraft, setFavQuickDraft] = useState(false);
  const [swapSource, setSwapSource] = useState<{
    dayIndex: number;
    slotId: string;
    title: string;
    dayLabel: string;
  } | null>(null);
  const [ateOtherTarget, setAteOtherTarget] = useState<{ dayIndex: number; slotId: string } | null>(null);
  const [ateOtherDraft, setAteOtherDraft] = useState('');
  const [editingSlotIngTarget, setEditingSlotIngTarget] = useState<{ dayIndex: number; slotId: string } | null>(null);
  const [slotIngDraftName, setSlotIngDraftName] = useState('');
  const [slotIngDraftAmt, setSlotIngDraftAmt] = useState('');
  const [showAddStaple, setShowAddStaple] = useState(false);
  const [stapleNameInput, setStapleNameInput] = useState('');
  const [stapleAmountInput, setStapleAmountInput] = useState('1 Packung');
  const [stapleGroupInput, setStapleGroupInput] = useState<StapleGroup>('reinigung_papier');
  const [stapleVariantInput, setStapleVariantInput] = useState('');
  const [stapleStrategyInput, setStapleStrategyInput] = useState<StapleBuyStrategy>('only_offer');
  const [stapleLikedInput, setStapleLikedInput] = useState(true);
  const [stapleWatchFilter, setStapleWatchFilter] = useState<'all' | 'kueche' | 'household' | 'liked'>('all');

  const liveStapleAdvisories = useMemo(() => {
    if (activeSubTab !== 'week' && activeSubTab !== 'preview') return [];
    if (stapleRules.length > 0 && livePlanningPrefs) {
      return evaluatePlanStapleAdvisories({
        stapleRules,
        inventory,
        offers,
        preferences: livePlanningPrefs,
        todayIso,
        strictCheapOffersOnly: displayMealPlan.strictCheapOffersOnly ?? true,
      });
    }
    return displayMealPlan.stapleAdvisories ?? [];
  }, [
    activeSubTab,
    stapleRules,
    inventory,
    offers,
    livePlanningPrefs,
    todayIso,
    displayMealPlan.strictCheapOffersOnly,
    displayMealPlan.stapleAdvisories,
  ]);

  const activeMealSlots = useMemo(
    () =>
      (preferences?.mealSlots && preferences.mealSlots.length > 0
        ? preferences.mealSlots
        : DEFAULT_MEAL_SLOTS
      ).filter((s) => s.enabled),
    [preferences?.mealSlots]
  );

  const storeOptions = useMemo(
    () => (selectedStores.length > 0 ? selectedStores : DEFAULT_STORES),
    [selectedStores]
  );

  const [newItem, setNewItem] = useState('');
  const [newStore, setNewStore] = useState<string>(storeOptions[0] ?? 'Penny');
  const [showAddOptions, setShowAddOptions] = useState(false);
  const [newCategory, setNewCategory] = useState<InventoryCategory>('Trocken & Konserven');
  const [newPriority, setNewPriority] = useState<ShoppingPriority>('normal');
  const [newPrice, setNewPrice] = useState('');
  const [newNote, setNewNote] = useState('');
  const [inputHint, setInputHint] = useState('');
  const [showAddExclusion, setShowAddExclusion] = useState(false);
  const [exclInput, setExclInput] = useState('');
  const [exclMode, setExclMode] = useState<'snooze' | 'never'>('snooze');
  const [openTokenMenu, setOpenTokenMenu] = useState<{ dateIso: string; label: string } | null>(null);
  const [addedDayKeys, setAddedDayKeys] = useState<Record<string, boolean>>({});
  const [weekFilter, setWeekFilter] = useState<'all' | 'w1' | 'w2' | 'w3' | 'w4'>('all');
  const [highlightedDayIso, setHighlightedDayIso] = useState<string | null>(null);
  const [slotPickerTarget, setSlotPickerTarget] = useState<{ dayIndex: number; slotId: string } | null>(null);
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [showHeaderDeleteConfirm, setShowHeaderDeleteConfirm] = useState(false);
  const [headerDeleteRemoveUnchecked, setHeaderDeleteRemoveUnchecked] = useState(true);
  const [slotPickerQuery, setSlotPickerQuery] = useState('');
  const [slotPickerFilterMode, setSlotPickerFilterMode] = useState<'all' | 'quick_frozen'>('all');
  const [regeneratedHistory, setRegeneratedHistory] = useState<Record<string, string[]>>({});
  const triggerRegenerateSlot = (
    dayIdx: number,
    slotItem: PlannedMealSlot,
    filterMode: 'all' | 'quick_frozen' = 'all'
  ) => {
    if (!onRegenerateSlotRecipe) return;
    const key = `${dayIdx}:${slotItem.id}`;
    const prevAvoid = regeneratedHistory[key] ?? [];
    const nextAvoid = Array.from(new Set([...prevAvoid, slotItem.title])).slice(-12);
    setRegeneratedHistory((cur) => ({ ...cur, [key]: nextAvoid }));
    onRegenerateSlotRecipe(dayIdx, slotItem.id, { avoidTitles: nextAvoid, filterMode });
  };
  const [copyTarget, setCopyTarget] = useState<{ dayIndex: number; slotId?: string; label: string } | null>(null);
  const [copyAsBatch, setCopyAsBatch] = useState(true);
  const [showEmptyDays, setShowEmptyDays] = useState(false);
  const hasAnyPlannedMeals = displayMealPlan.days.some(
    (d) => Boolean(d.mealTitle) || (d.slots?.length ?? 0) > 0
  );

  const markDayAdded = (key: string) => {
    setAddedDayKeys((prev) => ({ ...prev, [key]: true }));
    window.setTimeout(() => {
      setAddedDayKeys((prev) => ({ ...prev, [key]: false }));
    }, 1800);
  };

  const activeExclusions = useMemo(
    () => excludedRules.filter((r) => isExclusionActiveOn(r, todayIso)),
    [excludedRules, todayIso]
  );

  const planSnoozeDays = Math.max(7, displayMealPlan.days.length || 7);

  function submitQuickExclusion(e: React.FormEvent) {
    e.preventDefault();
    if (!onAddExclusion) return;
    const clean = stripQuantityPrefix(exclInput) || exclInput.trim();
    if (!clean) return;
    onAddExclusion(
      exclMode === 'snooze'
        ? { itemName: clean, mode: 'snooze', snoozeUntil: addDaysIso(planSnoozeDays, new Date(`${todayIso}T12:00:00Z`)) }
        : { itemName: clean, mode: 'never' }
    );
    setExclInput('');
    setShowAddExclusion(false);
  }

  function applyTokenExclusion(rawLabel: string, mode: 'snooze' | 'never', dayIdx: number, replan: boolean) {
    const clean = stripQuantityPrefix(rawLabel) || rawLabel.trim();
    setOpenTokenMenu(null);
    if (!clean) return;
    if (replan && onExcludeAndReplanDay) {
      onExcludeAndReplanDay(clean, mode, dayIdx);
      return;
    }
    if (onAddExclusion) {
      onAddExclusion(
        mode === 'snooze'
          ? { itemName: clean, mode: 'snooze', snoozeUntil: addDaysIso(planSnoozeDays, new Date(`${todayIso}T12:00:00Z`)) }
          : { itemName: clean, mode: 'never' }
      );
    }
    if (replan) {
      onReplanDay(dayIdx);
    }
  }
  const [scopeFilter, setScopeFilter] = useState<'all' | ScopeMode>('all');
  const [originFilter, setOriginFilter] = useState<'all' | 'plan' | 'offer_staple' | 'manual'>('all');

  useEffect(() => {
    onActiveSubTabChange?.(activeSubTab);
  }, [activeSubTab, onActiveSubTabChange]);

  useEffect(() => {
    if (!externalNavSignal) return;
    setActiveSubTab(externalNavSignal.subTab);
    if (externalNavSignal.resetFilters) {
      setScopeFilter('all');
      setOriginFilter('all');
    }
  }, [externalNavSignal?.nonce]);
  const [basketSort, setBasketSort] = useState<BasketSortKey>('subtotal');
  const [basketSortDir, setBasketSortDir] = useState<SortDirection>('desc');
  const [matchSort, setMatchSort] = useState<MatchSortKey>('savings');
  const [matchSortDir, setMatchSortDir] = useState<SortDirection>('desc');
  const [daySort, setDaySort] = useState<DaySortKey>('date');
  const [daySortDir, setDaySortDir] = useState<SortDirection>('asc');
  const [shopGroup, setShopGroup] = useState<ShoppingGroupMode>('store');
  const [shopSort, setShopSort] = useState<ShoppingSortKey>('status');
  const [shopSortDir, setShopSortDir] = useState<SortDirection>('asc');

  const classifyShoppingOrigin = (item: ShoppingItem): 'plan' | 'offer_staple' | 'manual' => {
    const note = (item.note || '').trim();
    if (
      /^(?:wochenplan\b|(?:mo|di|mi|do|fr|sa|so|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)\s*[:·])/i.test(
        note
      )
    ) {
      return 'plan';
    }
    if (
      item.offerStore ||
      /grundvorrat|stammartikel|angebot|prospekt|vorrat/i.test(note)
    ) {
      return 'offer_staple';
    }
    return 'manual';
  };

  const shoppingOriginCounts = useMemo(() => {
    let planOpen = 0;
    let planTotal = 0;
    let offerStapleOpen = 0;
    let manualOpen = 0;
    for (const item of shoppingList) {
      const origin = classifyShoppingOrigin(item);
      if (origin === 'plan') {
        planTotal += 1;
        if (!item.checked) planOpen += 1;
      } else if (origin === 'offer_staple') {
        if (!item.checked) offerStapleOpen += 1;
      } else if (!item.checked) {
        manualOpen += 1;
      }
    }
    return { planOpen, planTotal, offerStapleOpen, manualOpen };
  }, [shoppingList]);

  const effectiveNewStore =
    newStore === 'Beliebig' || storeOptions.includes(newStore) ? newStore : (storeOptions[0] ?? 'Beliebig');

  const sortedShopping = useMemo(() => {
    const factor = shopSortDir === 'asc' ? 1 : -1;
    const scoped = shoppingList.filter((item) => {
      if (scopeFilter !== 'all' && (item.scope ?? 'household') !== scopeFilter) return false;
      if (originFilter !== 'all' && classifyShoppingOrigin(item) !== originFilter) return false;
      return true;
    });
    return [...scoped].sort((a, b) => {
      let cmp = 0;
      switch (shopSort) {
        case 'item':
          cmp = a.item.localeCompare(b.item, 'de');
          break;
        case 'store':
          cmp = (a.store || 'Beliebig').localeCompare(b.store || 'Beliebig', 'de');
          break;
        case 'category':
          cmp = INVENTORY_CATEGORIES.indexOf(a.category) - INVENTORY_CATEGORIES.indexOf(b.category);
          break;
        case 'price': {
          const pa = a.offerPrice;
          const pb = b.offerPrice;
          if (pa === undefined && pb === undefined) cmp = 0;
          else if (pa === undefined) return 1;
          else if (pb === undefined) return -1;
          else cmp = pa - pb;
          break;
        }
        case 'priority':
          cmp = PRIORITY_RANK[a.priority ?? 'normal'] - PRIORITY_RANK[b.priority ?? 'normal'];
          break;
        case 'status':
        default:
          cmp = Number(a.checked) - Number(b.checked);
          if (cmp === 0) {
            cmp = PRIORITY_RANK[a.priority ?? 'normal'] - PRIORITY_RANK[b.priority ?? 'normal'];
          }
          break;
      }
      return cmp * factor || a.item.localeCompare(b.item, 'de');
    });
  }, [shoppingList, scopeFilter, originFilter, shopSort, shopSortDir]);

  const resolveShoppingRowBuyMeta = (item: ShoppingItem): { dateIso: string; label: string } | null => {
    if (item.plannedBuyDate) {
      const rawLabel =
        item.plannedBuyLabel ||
        displayMealPlan.shoppingTrips?.find((t) => t.dateIso === item.plannedBuyDate)?.dayLabel ||
        `${item.plannedBuyDate.slice(8, 10)}.${item.plannedBuyDate.slice(5, 7)}.`;
      return { dateIso: item.plannedBuyDate, label: rawLabel.replace(/^Einkauf\s+/i, '').trim() };
    }
    const noteMatch = (item.note || '').match(/Einkauf\s+([A-Za-zÄÖÜäöüß]{2}\s+\d{2}\.\d{2}\.)/i);
    if (noteMatch) {
      const matchedTrip = displayMealPlan.shoppingTrips?.find(
        (t) => t.dayLabel.toLowerCase() === noteMatch[1]!.toLowerCase()
      );
      return {
        dateIso: matchedTrip?.dateIso || noteMatch[1]!,
        label: (matchedTrip?.dayLabel || noteMatch[1]!).replace(/^Einkauf\s+/i, '').trim(),
      };
    }
    return null;
  };

  const grouped = useMemo(() => {
    if (shopGroup === 'flat') {
      return sortedShopping.length > 0 ? ([['Alle Artikel', sortedShopping]] as Array<[string, ShoppingItem[]]>) : [];
    }
    if (shopGroup === 'buy_date') {
      const bucketMap = new Map<string, { sortKey: string; title: string; items: ShoppingItem[] }>();
      for (const item of sortedShopping) {
        const meta = resolveShoppingRowBuyMeta(item);
        const bucketKey = meta ? meta.dateIso : 'zzz-unscheduled';
        const existing = bucketMap.get(bucketKey);
        if (existing) {
          existing.items.push(item);
        } else {
          bucketMap.set(bucketKey, {
            sortKey: meta && /^\d{4}-\d{2}-\d{2}$/.test(meta.dateIso) ? meta.dateIso : meta ? `mmm-${meta.label}` : 'zzz',
            title: meta ? `Einkauf ${meta.label}` : 'Ohne festen Einkaufstag',
            items: [item],
          });
        }
      }
      return Array.from(bucketMap.values())
        .sort((a, b) => a.sortKey.localeCompare(b.sortKey, 'de'))
        .map((b) => [b.title, b.items] as [string, ShoppingItem[]]);
    }
    if (shopGroup === 'aisle') {
      const orderStoreKey = storeOptions[0] ?? 'default';
      const activeOrders = storeAisleOrders ?? preferences?.storeAisleOrders;
      const aisleMap = new Map<AisleKey, ShoppingItem[]>();
      for (const item of sortedShopping) {
        const aisleKey = classifyShoppingAisle(item.item, item.category);
        const arr = aisleMap.get(aisleKey) ?? [];
        arr.push(item);
        aisleMap.set(aisleKey, arr);
      }
      return Array.from(aisleMap.entries())
        .sort(
          (a, b) =>
            getAisleSortIndex(a[0], orderStoreKey, activeOrders) -
            getAisleSortIndex(b[0], orderStoreKey, activeOrders)
        )
        .map(([aisleKey, items]) => [AISLE_LABELS[aisleKey] ?? aisleKey, items] as [string, ShoppingItem[]]);
    }
    const map = new Map<string, ShoppingItem[]>();
    for (const item of sortedShopping) {
      const key = shopGroup === 'category' ? item.category : item.store || 'Beliebig';
      const arr = map.get(key) ?? [];
      arr.push(item);
      map.set(key, arr);
    }
    return Array.from(map.entries()).sort((a, b) => {
      if (shopGroup === 'category') {
        return (
          INVENTORY_CATEGORIES.indexOf(a[0] as InventoryCategory) -
          INVENTORY_CATEGORIES.indexOf(b[0] as InventoryCategory)
        );
      }
      const ia = storeOptions.findIndex((s) => storeMatches(a[0], s));
      const ib = storeOptions.findIndex((s) => storeMatches(b[0], s));
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a[0].localeCompare(b[0], 'de');
    });
  }, [sortedShopping, shopGroup, storeOptions, displayMealPlan.shoppingTrips, storeAisleOrders, preferences?.storeAisleOrders]);

  const costSummary = useMemo(
    () => calculateShoppingCostSummary(shoppingList, offers, storeOptions),
    [shoppingList, offers, storeOptions]
  );

  const sortedBaskets = useMemo(() => {
    if (activeSubTab !== 'shopping') return [];
    const factor = basketSortDir === 'asc' ? 1 : -1;
    return [...costSummary.byStore].sort((a, b) => {
      let cmp = 0;
      if (basketSort === 'store') cmp = a.store.localeCompare(b.store, 'de');
      else if (basketSort === 'count') cmp = a.totalItems - b.totalItems;
      else cmp = a.subtotalEur - b.subtotalEur;
      return cmp * factor || a.store.localeCompare(b.store, 'de');
    });
  }, [activeSubTab, costSummary.byStore, basketSort, basketSortDir]);

  const sortedMatches = useMemo(() => {
    if (activeSubTab !== 'shopping') return [];
    const factor = matchSortDir === 'asc' ? 1 : -1;
    return [...costSummary.cheaperMatches].sort((a, b) => {
      let cmp = 0;
      if (matchSort === 'price') cmp = a.offer.price - b.offer.price;
      else if (matchSort === 'store') cmp = a.offer.store.localeCompare(b.offer.store, 'de');
      else if (matchSort === 'item') cmp = a.itemName.localeCompare(b.itemName, 'de');
      else cmp = a.savingsEur - b.savingsEur;
      return cmp * factor || a.itemName.localeCompare(b.itemName, 'de');
    });
  }, [activeSubTab, costSummary.cheaperMatches, matchSort, matchSortDir]);

  const isMultiWeek = displayMealPlan.days.length > 7;
  const effectiveWeekFilter: 'all' | 'w1' | 'w2' | 'w3' | 'w4' = isMultiWeek ? weekFilter : 'all';

  const sumWeekEur = (start: number, end: number) =>
    Math.round(displayMealPlan.days.slice(start, end).reduce((s, d) => s + d.estimatedCostEur, 0) * 100) / 100;

  const week1TotalEur = useMemo(
    () => sumWeekEur(0, 7),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [displayMealPlan.days]
  );
  const week2TotalEur = useMemo(
    () => sumWeekEur(7, 14),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [displayMealPlan.days]
  );
  const week3TotalEur = useMemo(
    () => sumWeekEur(14, 21),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [displayMealPlan.days]
  );
  const week4TotalEur = useMemo(
    () => sumWeekEur(21, 28),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [displayMealPlan.days]
  );

  const sortedDays = useMemo(() => {
    const factor = daySortDir === 'asc' ? 1 : -1;
    return displayMealPlan.days
      .map((day, origIdx) => ({ day, origIdx }))
      .filter(({ origIdx }) => {
        if (effectiveWeekFilter === 'all') return true;
        if (effectiveWeekFilter === 'w1') return origIdx < 7;
        if (effectiveWeekFilter === 'w2') return origIdx >= 7 && origIdx < 14;
        if (effectiveWeekFilter === 'w3') return origIdx >= 14 && origIdx < 21;
        return origIdx >= 21;
      })
      .sort((a, b) => {
        let cmp = 0;
        switch (daySort) {
          case 'prep_time':
            cmp = parsePrepMinutes(a.day.prepTime) - parsePrepMinutes(b.day.prepTime);
            break;
          case 'cost':
            cmp = a.day.estimatedCostEur - b.day.estimatedCostEur;
            break;
          case 'title':
            cmp = a.day.mealTitle.localeCompare(b.day.mealTitle, 'de');
            break;
          case 'store':
            cmp = a.day.storeHint.localeCompare(b.day.storeHint, 'de');
            break;
          case 'buy_count':
            cmp = a.day.buyItems.length - b.day.buyItems.length;
            break;
          case 'date':
          default:
            cmp = a.day.dateIso.localeCompare(b.day.dateIso);
            break;
        }
        return cmp * factor || a.origIdx - b.origIdx;
      });
  }, [displayMealPlan.days, effectiveWeekFilter, daySort, daySortDir]);

  const slotAlternatives = useMemo(() => {
    if (!slotPickerTarget || !livePlanningPrefs) return [];
    return getSlotRecipeAlternatives({
      mealPlan: displayMealPlan,
      dayIndex: slotPickerTarget.dayIndex,
      slotEntryId: slotPickerTarget.slotId,
      inventory,
      offers,
      preferences: livePlanningPrefs,
      excludedRules,
      equipment,
      todayIso,
      searchQuery: slotPickerQuery,
      filterMode: slotPickerFilterMode,
      limit: 8,
    });
  }, [slotPickerTarget, slotPickerQuery, slotPickerFilterMode, displayMealPlan, inventory, offers, livePlanningPrefs, excludedRules, equipment, todayIso]);

  const [planViewMode, setPlanViewMode] = useState<'focus' | 'all'>('focus');
  const [localSelectedDayIso, setLocalSelectedDayIso] = useState<string>(() => {
    const todayMatch = displayMealPlan.days.find((d) => d.dateIso === todayIso);
    return todayMatch?.dateIso ?? displayMealPlan.days[0]?.dateIso ?? todayIso;
  });
  const selectedDayIso = selectedDateIso ?? localSelectedDayIso;
  const setSelectedDayIso = (iso: string) => {
    setLocalSelectedDayIso(iso);
    onSelectDateIso?.(iso);
  };

  // Session-ephemeral soft-lock state: reloading always protects a started/confirmed plan again
  const [unlockActivePlan, setUnlockActivePlan] = useState(false);
  const [unlockedPastDates, setUnlockedPastDates] = useState<Set<string>>(() => new Set());
  const hasActivePlan = useMemo(
    () => hasActiveConfirmedPlan(displayMealPlan),
    [displayMealPlan]
  );
  const cyclePartition = useMemo(
    () => partitionPlanCycles(displayMealPlan),
    [displayMealPlan]
  );
  const nextUnplannedIso = useMemo(
    () => computeNextUnplannedDateIso(displayMealPlan, todayIso),
    [displayMealPlan, todayIso]
  );
  const nextUnplannedShort = `${nextUnplannedIso.slice(8, 10)}.${nextUnplannedIso.slice(5, 7)}.`;
  const shoppingDiff = useMemo(
    () => buildReconciliationPlan(displayMealPlan, shoppingList, storeOptions[0] ?? 'Beliebig'),
    [displayMealPlan, shoppingList, storeOptions]
  );
  const showDiffBanner = Boolean(
    hasActivePlan &&
      (displayMealPlan.hasUnappliedShoppingDiff ||
        (unlockActivePlan &&
          (shoppingDiff.toAdd.length > 0 || shoppingDiff.toRemoveItems.length > 0)))
  );

  const effectiveSelectedDay = useMemo(() => {
    const pool = sortedDays.length > 0 ? sortedDays : displayMealPlan.days.map((day, origIdx) => ({ day, origIdx }));
    return (
      pool.find((e) => e.day.dateIso === selectedDayIso) ??
      pool.find((e) => e.day.dateIso === todayIso) ??
      pool[0] ??
      null
    );
  }, [sortedDays, displayMealPlan.days, selectedDayIso, todayIso]);

  const effectiveSelectedDayIso = effectiveSelectedDay?.day.dateIso ?? selectedDayIso;

  const displayedDays = useMemo(() => {
    if (planViewMode === 'focus' && daySort === 'date' && effectiveSelectedDay) {
      return [effectiveSelectedDay];
    }
    return sortedDays;
  }, [planViewMode, daySort, effectiveSelectedDay, sortedDays]);

  const isFocusConnected =
    activeSubTab === 'week' &&
    planViewMode === 'focus' &&
    daySort === 'date' &&
    hasAnyPlannedMeals &&
    displayedDays.length === 1;

  function jumpToPlanDay(dateIso: string, origIdx: number) {
    if (activeSubTab !== 'week') {
      setActiveSubTab('week');
    }
    if (isMultiWeek && effectiveWeekFilter !== 'all') {
      const targetWeek: 'w1' | 'w2' | 'w3' | 'w4' =
        origIdx < 7 ? 'w1' : origIdx < 14 ? 'w2' : origIdx < 21 ? 'w3' : 'w4';
      if (effectiveWeekFilter !== targetWeek) setWeekFilter(targetWeek);
    }
    setSelectedDayIso(dateIso);
    setHighlightedDayIso(dateIso);
    if (planViewMode === 'all') {
      window.setTimeout(() => {
        const el = document.getElementById(`plan-day-${dateIso}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 50);
    }
    window.setTimeout(() => {
      setHighlightedDayIso((cur) => (cur === dateIso ? null : cur));
    }, 1800);
  }

  const pendingCount = Object.values(pendingActions).filter((a) => a !== 'keep').length;
  const checkedCount = shoppingList.filter((i) => i.checked).length;

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const clean = newItem.trim();
    if (!clean) {
      setInputHint('Bitte zuerst einen Artikelnamen eingeben.');
      return;
    }
    if (isNonBuyable(clean)) {
      const msg = 'Leitungswasser wird nicht auf die Einkaufsliste gesetzt.';
      setInputHint(msg);
      onNotify?.(msg, { tone: 'warning' });
      return;
    }
    const parsedPrice = parseGermanFloat(newPrice, 0);
    const offerPrice = parsedPrice > 0 ? Math.round(parsedPrice * 100) / 100 : undefined;
    const noteText = newNote.trim() || undefined;
    const cleanBase = normalizeBaseShoppingItem(clean);
    const alreadyOpen = shoppingList.some(
      (i) => !i.checked && i.baseItem.toLowerCase() === cleanBase
    );
    const hiddenByFilter = getHiddenShoppingFilterLabel(
      {
        note: noteText,
        offerPrice,
        scope: 'household',
      },
      { scopeFilter, originFilter }
    );
    const willBeHidden = Boolean(!alreadyOpen && hiddenByFilter);

    onAddShoppingItem(clean, effectiveNewStore, {
      category: showAddOptions ? newCategory : undefined,
      priority: newPriority !== 'normal' ? newPriority : undefined,
      note: noteText,
      offerPrice,
      suppressToast: willBeHidden,
    });

    if (willBeHidden && hiddenByFilter) {
      const hiddenMsg = `„${clean}“ (${effectiveNewStore}) hinzugefügt — durch Filter „${hiddenByFilter}“ ausgeblendet.`;
      setInputHint(`Im Filter „${hiddenByFilter}“ ausgeblendet.`);
      onNotify?.(hiddenMsg, {
        tone: 'warning',
        action: { label: 'Alle zeigen', kind: 'reset_shopping_filters' },
      });
    } else {
      setInputHint('');
    }
    if (!alreadyOpen) {
      setJustAddedManual(true);
      window.setTimeout(() => setJustAddedManual(false), 1400);
    }
    setNewItem('');
    setNewPrice('');
    setNewNote('');
    setNewPriority('normal');
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[#DE6B9C] tabular-nums">
            {formatPlanDateRangeLabel(displayMealPlan.days, todayIso)} · {displayMealPlan.days.length}{' '}
            {displayMealPlan.days.length === 1 ? 'Tag' : 'Tage'}
          </p>
          <h1 className="mt-0.5 font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
            Wochenplan
          </h1>
          {(() => {
            const activeBudget = displayMealPlan.planBudgetEur ?? weeklyTargetEur;
            const isOverBudget = activeBudget > 0 && displayMealPlan.estimatedTotalEur > activeBudget + 0.01;
            const isStrict = Boolean(displayMealPlan.constraintReport?.strictBudgetEnforced);
            const planServings = displayMealPlan.defaultServings ?? defaultHouseholdServings;
            return (
              <p className="mt-1 text-xs sm:text-sm text-[#CFC1CB] tabular-nums">
                Einkauf{' '}
                <span className={`font-semibold ${isOverBudget ? 'text-[#E66A6A]' : 'text-[#6EC494]'}`}>
                  {formatEur(displayMealPlan.estimatedTotalEur)}
                </span>{' '}
                · {displayMealPlan.planBudgetEur ? 'Plan-Budget' : 'Wochenziel'}{' '}
                <span className="text-[#F5EFF3] font-medium">{formatEur(activeBudget)}</span>
                {isStrict ? <span className="text-[#E4B45C] font-medium"> (strikt)</span> : null}{' '}
                · Vorrat gratis genutzt · Standard:{' '}
                <span className="text-[#F5EFF3] font-medium">
                  {planServings} {planServings === 1 ? 'Person' : 'Personen'}
                </span>
              </p>
            );
          })()}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {mealPlanHistory && onUndoMealPlan && onRedoMealPlan && (
            <MealPlanHistoryControls
              history={mealPlanHistory}
              onUndo={onUndoMealPlan}
              onRedo={onRedoMealPlan}
              onJumpToPast={onJumpMealPlanPast}
              onJumpToFuture={onJumpMealPlanFuture}
              onClearHistory={onClearMealPlanHistory}
              align="left"
            />
          )}
          {(onUpdateFavoriteDishes || onGeneratePlanFromFavorites) && (
            <button
              type="button"
              onClick={() => setShowFavoritesPanel((v) => !v)}
              aria-expanded={showFavoritesPanel}
              className={`h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                showFavoritesPanel
                  ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                  : 'bg-[#1D1620] border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#F5EFF3]'
              }`}
            >
              <Heart className="w-3.5 h-3.5 text-[#F092BA]" />
              Meine Gerichte ({preferences?.favoriteDishes?.length ?? 0})
            </button>
          )}
          {onOpenCalendar && (
            <button
              type="button"
              onClick={onOpenCalendar}
              className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] cursor-pointer"
            >
              <CalendarDays className="w-3.5 h-3.5 text-[#DE6B9C]" />
              Kalender
            </button>
          )}
          {onChangeDisplay && (
            <DisplayOptionsMenu section="planner" display={display} onChangeDisplay={onChangeDisplay} />
          )}
          <button
            type="button"
            disabled={hasActivePlan && !unlockActivePlan}
            onClick={() => onReplanWeek()}
            title={
              hasActivePlan && !unlockActivePlan
                ? `Aktiver Plan ist geschützt — erst „Plan bearbeiten“ öffnen oder im Plan-Assistent ab ${nextUnplannedShort} anhängen`
                : 'Neuen Wochenplan-Entwurf ab heute optimieren'
            }
            className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-medium text-[#F5EFF3] cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#DE6B9C]" />
            Neu rotieren
          </button>
        </div>
      </div>

      {showFavoritesPanel && (
        <section className="rounded-xl bg-[#1D1620] border border-[#C94B82]/40 p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#F5EFF3]">
                Meine Lieblingsgerichte &amp; Wunsch-Wochenplan (1–4 Wochen)
              </h2>
              <p className="text-[11px] text-[#A896A3]">
                Eigene Gerichte samt Zutaten speichern und per Klick automatisch auf 1 bis 4 Wochen verteilen.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowFavoritesPanel(false)}
              className="text-xs text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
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
                    return m ? { name: m[1].trim(), amount: m[2].trim() } : { name: token };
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
              }}
              className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center"
            >
              <input
                type="text"
                value={favTitleDraft}
                onChange={(e) => setFavTitleDraft(e.target.value)}
                placeholder="Gericht, z. B. Spinatlasagne oder Tiefkühlpizza"
                className="md:col-span-4 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 px-3 text-xs text-[#F5EFF3]"
              />
              <input
                type="text"
                value={favIngsDraft}
                onChange={(e) => setFavIngsDraft(e.target.value)}
                placeholder="Zutaten (kommagetrennt), z. B. Lasagneplatten, Spinat (400g), Käse"
                className="md:col-span-5 h-9 rounded-lg bg-[#161119] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3]"
              />
              <label className="md:col-span-2 inline-flex items-center gap-1.5 text-[11px] text-[#CFC1CB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={favQuickDraft}
                  onChange={(e) => setFavQuickDraft(e.target.checked)}
                  className="accent-[#C94B82]"
                />
                <span>Schnell / TK</span>
              </label>
              <button
                type="submit"
                className="md:col-span-1 h-9 px-3 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-white cursor-pointer"
              >
                + Merken
              </button>
            </form>
          )}

          {(preferences?.favoriteDishes?.length ?? 0) > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto">
              {(preferences?.favoriteDishes ?? []).map((dish) => (
                <div
                  key={dish.id}
                  className="rounded-lg bg-[#241B28] px-3 py-2 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-[#F5EFF3] truncate">
                      {dish.title}
                      {dish.isQuickOrFrozen && (
                        <span className="ml-1.5 text-[10px] text-[#E4B45C]">· Schnell/TK</span>
                      )}
                    </p>
                    {dish.ingredients && dish.ingredients.length > 0 && (
                      <p className="text-[11px] text-[#A896A3] truncate">
                        Zutaten:{' '}
                        {dish.ingredients.map((i) => (i.amount ? `${i.name} (${i.amount})` : i.name)).join(', ')}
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
                      className="p-1 text-[#A896A3] hover:text-[#F5B5B5] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {onGeneratePlanFromFavorites && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#F5EFF3]/10">
              <span className="text-[11px] font-medium text-[#CFC1CB]">
                Plan automatisch aus Wunschliste füllen:
              </span>
              {[7, 14, 21, 28].map((daysCnt) => (
                <button
                  key={daysCnt}
                  type="button"
                  onClick={() => {
                    onGeneratePlanFromFavorites(daysCnt);
                    setShowFavoritesPanel(false);
                  }}
                  className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#6EC494]/40 hover:bg-[#6EC494]/15 text-xs font-semibold text-[#6EC494] cursor-pointer"
                >
                  {daysCnt / 7} {daysCnt === 7 ? 'Woche' : 'Wochen'} ({daysCnt} Tage)
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Transient planner notices now surface through the single always-visible floating toast in App.tsx. */}
      {void replanNotice}
      {void onDismissReplanNotice}

      <div className="space-y-2">
        <SubTabBar<PlannerSubTab>
          ariaLabel="Wochenplan Unterbereiche"
          active={activeSubTab}
          onChange={setActiveSubTab}
          items={[
            { key: 'week', label: 'Wochenplan', icon: <Utensils className="w-3.5 h-3.5" />, badge: displayMealPlan.days.length },
            {
              key: 'preview',
              label: 'Einkaufstermine',
              icon: <CalendarDays className="w-3.5 h-3.5" />,
              badge: (displayMealPlan.plannedShoppingList?.length ?? 0) > 0 ? displayMealPlan.plannedShoppingList?.length : undefined,
            },
            {
              key: 'shopping',
              label: 'Einkaufsliste',
              icon: <ShoppingCart className="w-3.5 h-3.5" />,
              badge: shoppingList.filter((i) => !i.checked).length,
            },
          ]}
        />
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-0.5 text-[11px]">
          <p className="text-[var(--sk-cat-meta)]">
            {activeSubTab === 'week'
              ? 'Rezepte pro Tag planen & Vorrat rechtzeitig verbrauchen.'
              : activeSubTab === 'preview'
                ? 'Wann du welche fehlenden Zutaten frisch einkaufst.'
                : 'Aktuelle Liste abhaken & Märkte / Angebote vergleichen.'}
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1" aria-label="Farblegende">
            {PLANNER_COLOR_LEGEND.map((cat) => {
              const meta = SEMANTIC_CATEGORIES[cat];
              return (
                <span
                  key={cat}
                  title={meta.description}
                  className="inline-flex items-center gap-1.5 text-[10px] text-[#CFC1CB] whitespace-nowrap"
                >
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: meta.cssColorVar }}
                  />
                  {meta.label}
                </span>
              );
            })}
          </div>
        </div>
      </div>

      {/* Guided Multi-Slot Weekplan + Optional Chat Advisor */}
      {activeSubTab === 'week' && (
        <section className={isFocusConnected ? 'space-y-4 mb-0!' : 'space-y-4'}>
          {preferences && onApplyGuidedPlan && (
            <Suspense
              fallback={
                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 text-xs text-[#A896A3]">
                  Plan-Assistent wird geladen …
                </div>
              }
            >
              <GuidedWeekPlanWizard
                todayIso={todayIso}
                currentPlan={displayMealPlan}
                weeklyTargetEur={weeklyTargetEur}
                inventory={inventory}
                offers={offers}
                preferences={preferences}
                excludedRules={excludedRules}
                calendarDays={calendarDays}
                cookedComponents={cookedComponents}
                stapleRules={stapleRules}
                equipment={equipment}
                onGenerateAndApply={(plan, opts) => {
                  onApplyGuidedPlan(plan, opts);
                  setReviewModalOpen(true);
                }}
                onUpdateStorePlace={onUpdateStorePlace}
                openEditorSignal={wizardEditorSignal}
                reservedRecipes={reservedRecipes}
                onRemoveReservedRecipe={onRemoveReservedRecipe}
                onClearReservedRecipes={onClearReservedRecipes}
              />
            </Suspense>
          )}

          {displayMealPlan.reviewStatus === 'draft' &&
            displayMealPlan.days.length > 0 &&
            !reviewModalOpen && (
              <div className="rounded-xl bg-[#E4B45C]/12 border border-[#E4B45C]/40 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-[#F5EFF3]">
                    Plan-Entwurf bereit — noch nicht bestätigt
                  </p>
                  <p className="text-[#E9CE9A] mt-0.5">
                    Prüfe deinen neuen Plan in Ruhe im isolierten Fenster, tausche Gerichte oder bestätige ihn später.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReviewModalOpen(true)}
                  className="h-9 px-3.5 rounded-lg bg-[#6D214F] hover:bg-[#82285F] text-xs font-semibold text-[#F5EFF3] cursor-pointer whitespace-nowrap"
                >
                  Plan prüfen &amp; bearbeiten
                </button>
              </div>
            )}

          {(expiryConflicts.length > 0 || schedulableUrgentItems.length > 0) && (() => {
            const selectedUrgentIds = schedulableUrgentItems
              .filter((item) => !deselectedUrgentIds[item.id])
              .map((item) => item.id);
            const allUrgentSelected =
              schedulableUrgentItems.length > 0 && selectedUrgentIds.length === schedulableUrgentItems.length;
            const visibleExpiry = expiryConflicts.length > 0;
            const singleExpiry = expiryConflicts.length === 1 ? expiryConflicts[0]! : null;
            const formatShortIso = (iso?: string) => {
              if (!iso || iso.length < 10) return iso ?? '';
              return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
            };

            return (
              <div className={`rounded-xl bg-[#1D1620] border ${SEMANTIC_CATEGORIES.warning.borderClass} border-l-4 ${SEMANTIC_CATEGORIES.warning.leftAccentClass} px-3.5 py-2.5 space-y-2 text-xs`}>
                {visibleExpiry && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <AlertTriangle className={`w-3.5 h-3.5 ${SEMANTIC_CATEGORIES.warning.textClass} shrink-0`} />
                        <p className="text-[#CFC1CB] truncate">
                          <strong className="font-medium text-[#F5EFF3]">
                            {expiryConflicts.length}{' '}
                            {expiryConflicts.length === 1 ? 'frischer Artikel läuft' : 'frische Artikel laufen'} vor dem Kochtag ab
                          </strong>
                          {!showExpiryDetails && (
                            <span className="text-[var(--sk-cat-meta)] hidden sm:inline">
                              {' · '}
                              {expiryConflicts.slice(0, 3).map((c) => c.itemName).join(', ')}
                              {expiryConflicts.length > 3 ? ` (+${expiryConflicts.length - 3})` : ''}
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {canActuallyAutoResolveExpiry && onAutoResolveExpiryConflicts && (
                          <button
                            type="button"
                            onClick={() => {
                              const res = onAutoResolveExpiryConflicts();
                              if (res && typeof res === 'object' && 'message' in res) {
                                setExpiryActionFeedback(res.message);
                              }
                            }}
                            className={`h-7 px-2.5 rounded-md ${SEMANTIC_CATEGORIES.warning.badgeClass} hover:brightness-110 text-[11px] font-medium cursor-pointer whitespace-nowrap`}
                          >
                            Alle vorziehen
                          </button>
                        )}
                        {singleExpiry && onFreezeExpiringItem && (
                          <button
                            type="button"
                            onClick={() => {
                              onFreezeExpiringItem(singleExpiry.itemId);
                              setExpiryActionFeedback(
                                `„${singleExpiry.itemName}“ wurde ins Gefrierfach verschoben (+90 Tage haltbar).`
                              );
                            }}
                            title={`${singleExpiry.itemName} ins Gefrierfach verschieben (+90 Tage)`}
                            className={`h-7 px-2.5 rounded-md ${SEMANTIC_CATEGORIES.shopping.badgeClass} hover:brightness-110 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap`}
                          >
                            <Snowflake className="w-3 h-3" />
                            Einfrieren (+90 T.)
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowExpiryDetails((v) => !v)}
                          aria-expanded={showExpiryDetails}
                          className="h-7 px-2 rounded-md border border-[#F5EFF3]/10 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1 cursor-pointer"
                        >
                          {showExpiryDetails ? 'Weniger' : 'Details'}
                          {showExpiryDetails ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            dismissExpiryConflictKeys(
                              expiryConflicts.map((c) => `${c.itemId}::${c.expiresAt}`)
                            );
                            setExpiryActionFeedback(null);
                          }}
                          title="Hinweis für diese Artikel dauerhaft ausblenden"
                          aria-label="Ablauf-Hinweis ausblenden"
                          className="h-7 px-2 rounded-md border border-[#F5EFF3]/10 text-[11px] text-[#A896A3] hover:text-[#F5EFF3] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                          <span className="hidden sm:inline">Erledigt</span>
                        </button>
                      </div>
                    </div>

                    {!canActuallyAutoResolveExpiry && !expiryActionFeedback && (
                      <p className="text-[11px] text-[#A896A3] pl-5">
                        Kein früherer Tausch nötig oder ohne geschlossenen Einkaufstag möglich — einfrieren (+90 T.) oder mit „Erledigt“ ausblenden.
                      </p>
                    )}

                    {expiryActionFeedback && (
                      <p className={`text-[11px] rounded-md px-2.5 py-1.5 ${SEMANTIC_CATEGORIES.warning.softBgClass} ${SEMANTIC_CATEGORIES.warning.textClass}`}>
                        {expiryActionFeedback}
                      </p>
                    )}

                    {showExpiryDetails && (
                      <div className="space-y-1.5 pl-5 pt-1.5 border-t border-[#F5EFF3]/[0.07]">
                        {expiryConflicts.map((conflict) => {
                          const canMoveEarlier =
                            conflict.suggestedEarlierDayIndex !== undefined &&
                            Boolean(conflict.suggestedEarlierSlotId) &&
                            (!conflict.suggestedEarlierDateIso || conflict.suggestedEarlierDateIso >= todayIso) &&
                            Boolean(onSwapMealSlots);
                          return (
                            <div
                              key={`${conflict.itemId}-${conflict.plannedDateIso}-${conflict.slotId}`}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3 py-2"
                            >
                              <div className="min-w-0">
                                <p className="text-[#F5EFF3] font-medium">
                                  {conflict.itemName}
                                  <span className="font-normal text-[#A896A3] hidden sm:inline"> · {conflict.slotTitle}</span>
                                </p>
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
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                {canMoveEarlier && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onSwapMealSlots!(
                                        conflict.plannedDayIndex,
                                        conflict.slotId,
                                        conflict.suggestedEarlierDayIndex!,
                                        conflict.suggestedEarlierSlotId!
                                      );
                                      setExpiryActionFeedback(
                                        `„${conflict.slotTitle}“ wurde auf ${formatShortIso(conflict.suggestedEarlierDateIso)} vorgezogen.`
                                      );
                                    }}
                                    className={`h-7 px-2.5 rounded-md ${SEMANTIC_CATEGORIES.warning.badgeClass} hover:brightness-110 text-[11px] font-medium cursor-pointer whitespace-nowrap`}
                                  >
                                    Vorziehen{conflict.suggestedEarlierDateIso ? ` (${formatShortIso(conflict.suggestedEarlierDateIso)})` : ''}
                                  </button>
                                )}
                                {onFreezeExpiringItem && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onFreezeExpiringItem(conflict.itemId);
                                      setExpiryActionFeedback(
                                        `„${conflict.itemName}“ wurde ins Gefrierfach verschoben (+90 Tage haltbar).`
                                      );
                                    }}
                                    title={`${conflict.itemName} ins Gefrierfach verschieben (+90 Tage)`}
                                    className={`h-7 px-2.5 rounded-md ${SEMANTIC_CATEGORIES.shopping.badgeClass} hover:brightness-110 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap`}
                                  >
                                    <Snowflake className="w-3 h-3" />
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

                {schedulableUrgentItems.length > 0 && (
                  <div className={visibleExpiry ? 'pt-2 border-t border-[#F5EFF3]/[0.07] space-y-2' : 'space-y-2'}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Sparkles className="w-3.5 h-3.5 text-[#DE6B9C] shrink-0" />
                        <p className="text-[#CFC1CB] truncate">
                          <strong className="font-medium text-[#F5EFF3]">
                            {schedulableUrgentItems.length === 1
                              ? `${schedulableUrgentItems[0]!.name} noch nicht im Plan`
                              : `${schedulableUrgentItems.length} offene Vorräte noch nicht im Plan`}
                          </strong>
                          {schedulableUrgentItems.length > 1 && !showUrgentSelect && (
                            <span className="text-[#A896A3] hidden sm:inline">
                              {' · '}
                              {schedulableUrgentItems.slice(0, 3).map((i) => i.name).join(', ')}
                              {schedulableUrgentItems.length > 3 ? ` (+${schedulableUrgentItems.length - 3})` : ''}
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onReplanWeek(
                              selectedUrgentIds.length > 0
                                ? { mustIncludePantryIds: selectedUrgentIds }
                                : undefined
                            );
                            setDismissedUrgentIds({});
                            setDeselectedUrgentIds({});
                            setShowUrgentSelect(false);
                          }}
                          className="h-7 px-2.5 rounded-md bg-[#241B28] border border-[#C94B82]/45 hover:bg-[#6D214F]/60 text-[11px] font-medium text-[#F5EFF3] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <RefreshCw className="w-3 h-3 text-[#DE6B9C]" />
                          {schedulableUrgentItems.length > 1 && selectedUrgentIds.length > 0
                            ? `Einplanen (${selectedUrgentIds.length})`
                            : 'Einplanen'}
                        </button>
                        {schedulableUrgentItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setShowUrgentSelect((v) => !v)}
                            aria-expanded={showUrgentSelect}
                            className="h-7 px-2 rounded-md border border-[#F5EFF3]/10 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                          >
                            {showUrgentSelect ? 'Weniger' : 'Auswählen'}
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label="Hinweis ausblenden"
                          onClick={() => {
                            setDismissedUrgentIds((prev) => {
                              const next = { ...prev };
                              for (const item of schedulableUrgentItems) {
                                next[item.id] = true;
                              }
                              return next;
                            });
                          }}
                          className="h-7 w-7 rounded-md text-[#A896A3] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {showUrgentSelect && schedulableUrgentItems.length > 1 && (
                      <div className="flex flex-wrap items-center gap-1.5 pl-5">
                        <button
                          type="button"
                          onClick={() => {
                            if (allUrgentSelected) {
                              const next: Record<string, boolean> = {};
                              for (const item of schedulableUrgentItems) next[item.id] = true;
                              setDeselectedUrgentIds(next);
                            } else {
                              setDeselectedUrgentIds({});
                            }
                          }}
                          className="h-6 px-2 rounded-md border border-[#F5EFF3]/12 bg-[#18121B] text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                        >
                          {allUrgentSelected ? 'Alle abwählen' : 'Alle auswählen'}
                        </button>
                        {schedulableUrgentItems.map((item) => {
                          const isSelected = !deselectedUrgentIds[item.id];
                          const isCritical = isItemCriticalFood(item);
                          const isOpen =
                            !isShelfStableNonCriticalItem(item) && (item.stock?.openUnits?.length ?? 0) > 0;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() =>
                                setDeselectedUrgentIds((prev) => ({
                                  ...prev,
                                  [item.id]: isSelected,
                                }))
                              }
                              className={`h-6 px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[#6D214F]/45 border-[#C94B82]/60 text-[#F5EFF3]'
                                  : 'bg-[#18121B] border-[#F5EFF3]/10 text-[#A896A3] hover:text-[#CFC1CB]'
                              }`}
                            >
                              {isSelected && <Check className="w-2.5 h-2.5 text-[#DE6B9C]" />}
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

          {hasAnyPlannedMeals && (
            <PlanImpactReport
              id="desktop-plan-report"
              report={planImpactReport}
              selectedDayIso={effectiveSelectedDayIso}
              expanded={planReportExpanded}
              onToggleExpanded={() => setPlanReportExpanded((v) => !v)}
              onSelectDay={(dateIso) => {
                setSelectedDayIso(dateIso);
                setActiveSubTab('week');
                setPlanViewMode('focus');
              }}
            />
          )}

          <div
            className={`bg-[#1D1620] border border-[#F5EFF3]/10 p-3.5 space-y-2.5 ${
              isFocusConnected
                ? 'rounded-t-xl rounded-b-none border-b-0 pb-0'
                : 'rounded-xl'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <h2 className="text-sm font-semibold text-[#F5EFF3]">
                    {displayMealPlan.days.length}-Tage-Plan
                    {displayMealPlan.planBudgetEur ? ` · Budgetziel ${formatEur(displayMealPlan.planBudgetEur)}` : ''}
                  </h2>
                  <span className="text-xs text-[#CFC1CB] tabular-nums">
                    {formatEur(displayMealPlan.estimatedTotalEur)} Einkauf · Vorrat gratis genutzt
                  </span>
                  {displayMealPlan.scenario && (
                    <span className="text-[11px] font-medium text-[#CFC1CB]">
                      · {PLAN_SCENARIO_META.find((m) => m.key === displayMealPlan.scenario)?.shortLabel ?? displayMealPlan.scenario}
                    </span>
                  )}
                  {displayMealPlan.planningStrategy && (
                    <span className="text-[11px] text-[#A896A3]">
                      · {displayMealPlan.planningStrategy === 'budget_pantry' ? 'Vorrat zuerst' : 'Abwechslung zuerst'}
                    </span>
                  )}
                  {cyclePartition.hasMixedCycles ? (
                    <span className="text-xs font-medium">
                      <span className="text-[#6EC494]">· {cyclePartition.activeDays.length} aktiv</span>
                      <span className="text-[#A896A3]"> + </span>
                      <span className="text-[#E4B45C]">{cyclePartition.draftDays.length} Entwurf</span>
                    </span>
                  ) : displayMealPlan.reviewStatus === 'draft' ? (
                    <span className="inline-flex items-center rounded-md bg-[#E4B45C]/12 border border-[#E4B45C]/30 px-1.5 py-0.5 text-[11px] text-[#E4B45C] font-medium">
                      Entwurf
                    </span>
                  ) : displayMealPlan.reviewStatus === 'confirmed' ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#6EC494]">
                      · {unlockActivePlan ? (
                        <>
                          <Unlock className="w-3 h-3 text-[#E4B45C]" />
                          <span className="text-[#E4B45C]">Bearbeitung aktiv</span>
                        </>
                      ) : (
                        <>
                          <Lock className="w-3 h-3" />
                          <span>Aktiv · Gesperrt</span>
                        </>
                      )}
                    </span>
                  ) : null}
                </div>
                {(() => {
                  const rawSum = formatCleanSummary(
                    displayMealPlan.weekSummary,
                    `${displayMealPlan.days.filter((d) => Boolean(d.mealTitle) || (d.slots && d.slots.length > 0)).length} von ${displayMealPlan.days.length} Tagen geplant.`
                  );
                  const compactSum = rawSum
                    .replace(/^\d+-Tage-Plan(?:\s*\([^)]+\))?\s*/i, '')
                    .replace(/^\(([^)]+)\)\s*/, '$1 ')
                    .trim();
                  const varietyAudit = displayMealPlan.days.length > 0 ? auditMealPlanVariety(displayMealPlan) : null;
                  return (
                    <>
                      {compactSum && <p className="text-xs text-[#A896A3] mt-0.5">{compactSum}</p>}
                      {varietyAudit && varietyAudit.totalMainSlots >= 2 && (
                        <p
                          className={`text-xs mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 ${
                            varietyAudit.warnings.length > 0 ? 'text-[#E4B45C]' : 'text-[#6EC494]'
                          }`}
                          title={[
                            varietyAudit.cuisineLabels.length > 0
                              ? `Küchen: ${varietyAudit.cuisineLabels.join(', ')}`
                              : '',
                            varietyAudit.formatLabels.length > 0
                              ? `Gerichtsarten: ${varietyAudit.formatLabels.join(', ')}`
                              : '',
                            ...varietyAudit.warnings,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        >
                          <span>Abwechslung: {varietyAudit.summary}</span>
                          {varietyAudit.warnings.length > 0 && (
                            <span className="text-[#E4B45C]/90">· {varietyAudit.warnings[0]}</span>
                          )}
                        </p>
                      )}
                    </>
                  );
                })()}
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {displayMealPlan.days.some(isPlanDayPopulated) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (hasActivePlan) {
                        setUnlockActivePlan(true);
                      }
                      setReviewModalOpen(true);
                    }}
                    className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border bg-[#241B28] border-[#C94B82]/50 hover:border-[#C94B82] text-xs font-semibold text-[#F5EFF3] cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <Maximize2 className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    {hasActivePlan ? 'Plan im Fenster bearbeiten' : 'Plan im Fenster öffnen'}
                  </button>
                )}
                {displayMealPlan.days.some(isPlanDayPopulated) && onDeleteMealPlan && (
                  <button
                    type="button"
                    onClick={() => setShowHeaderDeleteConfirm((v) => !v)}
                    aria-expanded={showHeaderDeleteConfirm}
                    className={`h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                      showHeaderDeleteConfirm
                        ? 'bg-[#E66A6A]/20 border-[#E66A6A]/65 text-[#FAD1D1]'
                        : 'bg-[#18121B] border-[#E66A6A]/35 hover:border-[#E66A6A]/65 text-[#F2A1A1] hover:text-[#FAD1D1]'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Plan löschen
                  </button>
                )}
                {preferences &&
                  onApplyGuidedPlan &&
                  (displayMealPlan.days.some((d) => Boolean(d.mealTitle?.trim() || d.slots?.length)) ||
                    Boolean(displayMealPlan.planBudgetEur)) && (
                  <button
                    type="button"
                    onClick={() => openWizardForPlan('replace')}
                    className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg bg-[#18121B] border border-[#F5EFF3]/15 hover:border-[#C94B82]/55 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer whitespace-nowrap transition-colors"
                  >
                    Anforderungen ändern
                  </button>
                )}
                {(displayMealPlan.reviewStatus === 'draft' || cyclePartition.draftDays.length > 0) &&
                  onConfirmWeekPlan &&
                  displayMealPlan.days.length > 0 && (() => {
                    const draftCounts = countPlannedItemsPendingForShopping(
                      displayMealPlan.plannedShoppingList ?? [],
                      shoppingList,
                      { ...(displayMealPlan.offerOverrides ?? {}), ...stagedOfferOverrides }
                    );
                    return (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            onConfirmWeekPlan({ addMissingToShopping: true, syncToCalendar: true });
                            setUnlockActivePlan(false);
                          }}
                          title={
                            draftCounts.pendingNewCount > 0
                              ? `Plan aktivieren, Kalender aktualisieren und ${draftCounts.pendingNewCount} fehlende Artikel auf die Einkaufsliste setzen`
                              : 'Plan aktivieren und Kalender aktualisieren'
                          }
                          className="h-8 px-3 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#6EC494]" />
                          {draftCounts.pendingNewCount > 0
                            ? `Bestätigen & Liste füllen (${draftCounts.pendingNewCount})`
                            : cyclePartition.hasMixedCycles
                              ? 'Neue Tage bestätigen'
                              : 'Plan bestätigen'}
                        </button>
                        {draftCounts.pendingNewCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              onConfirmWeekPlan({ addMissingToShopping: false, syncToCalendar: true });
                              setUnlockActivePlan(false);
                            }}
                            title="Plan aktivieren, ohne fehlende Artikel auf die Einkaufsliste zu setzen"
                            className="h-8 px-2.5 rounded-lg border border-[#F5EFF3]/15 bg-[#18121B] hover:border-[#C94B82]/50 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer whitespace-nowrap"
                          >
                            Ohne Liste aktivieren
                          </button>
                        )}
                      </>
                    );
                  })()}
                {hasActivePlan &&
                  !showDiffBanner &&
                  cyclePartition.draftDays.length === 0 &&
                  onReconcilePlannedShoppingList &&
                  (displayMealPlan.plannedShoppingList?.length ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onReconcilePlannedShoppingList();
                        setReconciledFeedback(true);
                        window.setTimeout(() => setReconciledFeedback(false), 2200);
                      }}
                      className="h-8 px-2.5 rounded-lg border border-[#6EC494]/40 text-xs font-medium text-[#6EC494] hover:bg-[#6EC494]/10 cursor-pointer whitespace-nowrap"
                    >
                      {reconciledFeedback ? 'Liste abgeglichen ✓' : 'Liste abgleichen'}
                    </button>
                  )}
              </div>
            </div>

            {showHeaderDeleteConfirm && displayMealPlan.days.length > 0 && onDeleteMealPlan && (() => {
              const openPlanCount = findUncheckedPlanShoppingItems(shoppingList).length;
              return (
                <div
                  role="alert"
                  className="rounded-xl bg-[#3A1620]/65 border border-[#E66A6A]/55 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <p className="font-semibold text-[#F5EFF3]">
                      {hasActivePlan
                        ? 'Aktiven, gesperrten Wochenplan wirklich löschen?'
                        : 'Plan-Entwurf wirklich löschen?'}
                    </p>
                    {openPlanCount > 0 ? (
                      <label className="inline-flex items-center gap-2 text-[#F3CFD6] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={headerDeleteRemoveUnchecked}
                          onChange={(e) => setHeaderDeleteRemoveUnchecked(e.target.checked)}
                          className="rounded border-[#E66A6A]/50 bg-[#1B1420] accent-[#C94B82]"
                        />
                        <span>
                          {openPlanCount} offene Plan-Artikel von der Einkaufsliste entfernen (abgehakte bleiben)
                        </span>
                      </label>
                    ) : (
                      <p className="text-[#F3CFD6]">
                        Über „Rückgängig“ kannst du den gelöschten Plan wiederherstellen.
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 ml-auto shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowHeaderDeleteConfirm(false)}
                      className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                    >
                      Abbrechen
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteMealPlan({
                          removeUncheckedShoppingItems:
                            openPlanCount > 0 && headerDeleteRemoveUnchecked,
                        });
                        setShowHeaderDeleteConfirm(false);
                        setUnlockActivePlan(false);
                      }}
                      className="h-8 px-3 rounded-lg bg-[#A82A3B] hover:bg-[#BE3346] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Endgültig löschen
                    </button>
                  </div>
                </div>
              );
            })()}

            {(displayMealPlan.days.some((d) => Boolean(d.mealTitle?.trim() || d.slots?.length)) ||
              Boolean(displayMealPlan.planBudgetEur)) && (() => {
              const reqBudget = displayMealPlan.planBudgetEur;
              const reqStrict = Boolean(displayMealPlan.constraintReport?.strictBudgetEnforced);
              const reqServings = displayMealPlan.defaultServings ?? defaultHouseholdServings;
              const reqScenario = PLAN_SCENARIO_META.find((m) => m.key === displayMealPlan.scenario)?.shortLabel;
              const reqMode = displayMealPlan.shoppingSchedule?.mode;
              const reqCadenceLabel =
                reqMode === 'weekly_once'
                  ? '1×/Woche'
                  : reqMode === 'twice_weekly'
                    ? '2×/Woche'
                    : reqMode === 'custom_days'
                      ? 'Eigene Einkaufstage'
                      : 'Auto (Frische)';
              const overrun = reqBudget && displayMealPlan.estimatedTotalEur > reqBudget + 0.01
                ? displayMealPlan.estimatedTotalEur - reqBudget
                : 0;
              const hasLeadingItem = Boolean(reqBudget);
              return (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#CFC1CB] tabular-nums border-t border-[#F5EFF3]/[0.06] pt-2">
                    <span className="font-medium text-[#A896A3]">Gewählte Anforderungen:</span>
                    {reqBudget ? (
                      <span className={overrun > 0 ? 'text-[#E66A6A] font-medium' : 'text-[#F5EFF3] font-medium'}>
                        {formatEur(reqBudget)} ({reqStrict ? 'strikt' : 'flexibel'})
                      </span>
                    ) : null}
                    {reqScenario ? <span>{hasLeadingItem ? '· ' : ''}{reqScenario}</span> : null}
                    <span>{hasLeadingItem || reqScenario ? '· ' : ''}{displayMealPlan.planDaysCount ?? displayMealPlan.days.length} Tage</span>
                    <span>· {reqServings} P.</span>
                    <span>· {reqCadenceLabel}</span>
                    {(() => {
                      const div = displayMealPlan.diversityFocus ?? preferences?.diversityFocus ?? 'main';
                      const divLbl =
                        div === 'dinner'
                          ? 'Vielfalt: Abends'
                          : div === 'all'
                            ? 'Vielfalt: Alle'
                            : div === 'relaxed'
                              ? 'Vielfalt: Entspannt'
                              : 'Vielfalt: Hauptgerichte';
                      return <span>· {divLbl}</span>;
                    })()}
                    {displayMealPlan.focusBatchMode ? <span className="text-[#DE6B9C]">· Batch</span> : null}
                    {displayMealPlan.tightBudgetMode && !reqStrict ? <span className="text-[#E4B45C]">· Sparmodus</span> : null}
                  </div>
                  {overrun > 0 && reqBudget ? (
                    <div className="rounded-lg bg-[#E66A6A]/10 border border-[#E66A6A]/35 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <p className="text-[#F5C2C2] flex items-center gap-1.5 tabular-nums">
                        <AlertTriangle className="w-3.5 h-3.5 text-[#E66A6A] shrink-0" />
                        <span>
                          <strong className="font-semibold text-[#F5EFF3]">Budget überschritten:</strong>{' '}
                          {formatEur(displayMealPlan.estimatedTotalEur)} statt {formatEur(reqBudget)} (+{formatEur(overrun)})
                          {reqStrict ? ' — trotz Sparsuche keine günstigere Kombination gefunden.' : '.'}
                        </span>
                      </p>
                      {preferences && onApplyGuidedPlan && (
                        <button
                          type="button"
                          onClick={() => openWizardForPlan('replace')}
                          className="h-7 px-2.5 rounded-md bg-[#E66A6A]/20 border border-[#E66A6A]/45 text-[11px] font-semibold text-[#F5EFF3] hover:bg-[#E66A6A]/30 cursor-pointer whitespace-nowrap"
                        >
                          Budget anpassen
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })()}

            {showDiffBanner && (
              <div className="rounded-lg bg-[#E4B45C]/10 border border-[#E4B45C]/35 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <p className="text-[#F5EFF3] tabular-nums">
                  <strong className="font-semibold text-[#E4B45C]">Plan geändert</strong>
                  {' · '}
                  <span className="text-[#6EC494]">+{shoppingDiff.toAdd.length} neu</span>
                  {' / '}
                  <span className="text-[#F5C2C2]">−{shoppingDiff.toRemoveItems.length} offen</span>
                  {shoppingDiff.checkedPreservedCount > 0 && (
                    <span className="text-[#CFC1CB]">
                      {' · '}
                      {shoppingDiff.checkedPreservedCount} abgehakte Artikel bleiben geschützt
                    </span>
                  )}
                </p>
                {onReconcilePlannedShoppingList && (
                  <button
                    type="button"
                    onClick={() => {
                      onReconcilePlannedShoppingList();
                      setReconciledFeedback(true);
                      window.setTimeout(() => setReconciledFeedback(false), 2200);
                    }}
                    className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#6EC494]/20 border border-[#6EC494]/50 text-[11px] font-semibold text-[#6EC494] hover:bg-[#6EC494]/30 cursor-pointer whitespace-nowrap"
                  >
                    <ShoppingCart className="w-3 h-3" />
                    {reconciledFeedback ? 'Liste abgeglichen ✓' : 'Liste abgleichen'}
                  </button>
                )}
              </div>
            )}

            {!displayMealPlan.days.some((d) => Boolean(d.mealTitle) || (d.slots?.length ?? 0) > 0) && (
              <div className="flex flex-wrap items-center gap-3 text-xs text-[#CFC1CB]">
                {activeMealSlots.map((sl) => (
                  <span key={sl.id} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <MealSlotIconBadge iconKey={sl.iconKey} size="sm" title={sl.label} />
                    <span>{sl.label}</span>
                  </span>
                ))}
              </div>
            )}
            {(displayMealPlan.constraintReport ||
              (displayMealPlan.appliedOccasionRules && displayMealPlan.appliedOccasionRules.length > 0)) && (
              <p className="text-[11px] text-[#CFC1CB] tabular-nums">
                {displayMealPlan.constraintReport && (
                  <span>
                    {displayMealPlan.constraintReport.pantryUrgentUsedCount} dringende Vorräte verplant ·{' '}
                    {displayMealPlan.constraintReport.pantryZeroCostDays}× 0-€-Vorratstag ·{' '}
                    {displayMealPlan.constraintReport.offersMatchedCount} Angebots-Treffer
                    {displayMealPlan.constraintReport.strictBudgetEnforced
                      ? (displayMealPlan.constraintReport.budgetOverrunEur ?? 0) > 0
                        ? ` · Budget um ${formatEur(displayMealPlan.constraintReport.budgetOverrunEur ?? 0)} überschritten`
                        : ' · Budget eingehalten ✓'
                      : ''}
                  </span>
                )}
                {(displayMealPlan.appliedOccasionRules ?? []).length > 0 && (
                  <span className="text-[#6EC494]">
                    {' · '}
                    {(displayMealPlan.appliedOccasionRules ?? []).join(' · ')}
                  </span>
                )}
              </p>
            )}
            {displayMealPlan.planBudgetEur && displayMealPlan.planBudgetEur > 0 ? (
              <div className="h-1.5 rounded-full bg-[#140F17] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    displayMealPlan.estimatedTotalEur > displayMealPlan.planBudgetEur
                      ? 'bg-[#E66A6A]'
                      : 'bg-[#6EC494]'
                  }`}
                  style={{
                    width: `${Math.min(100, Math.max(4, Math.round((displayMealPlan.estimatedTotalEur / displayMealPlan.planBudgetEur) * 100)))}%`,
                  }}
                />
              </div>
            ) : null}

            {shoppingTripsOverview.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#CFC1CB] tabular-nums">
                <span className="inline-flex items-center gap-1 font-medium text-[#DE6B9C]">
                  <ShoppingCart className="w-3 h-3" />
                  Einkaufstage:
                </span>
                {shoppingTripsOverview.map((trip) => (
                  <button
                    key={trip.id}
                    type="button"
                    onClick={() => {
                      setSelectedTripFilter(trip.id);
                      setActiveSubTab('preview');
                    }}
                    className="hover:text-[#F5EFF3] hover:underline decoration-[#DE6B9C]/60 underline-offset-2 cursor-pointer transition-colors"
                  >
                    <span className="font-semibold text-[#F5EFF3]">{trip.dayLabel}</span>
                    {' · '}
                    <span className="text-[#6EC494]">{formatEur(trip.estimatedEur)}</span>
                    {trip.stores.length > 0 ? (
                      <span className="text-[#A896A3]"> ({trip.stores.slice(0, 2).join(', ')})</span>
                    ) : null}
                  </button>
                ))}
              </div>
            )}

            {/* Week Switcher + Quick-Jump Overview Grid */}
            {!hasAnyPlannedMeals && !showEmptyDays ? (
              <div className="pt-2.5 border-t border-[#F5EFF3]/[0.08] flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[#CFC1CB]">
                  Noch keine Rezepte geplant — erzeuge oben mit <span className="font-semibold text-[#F5EFF3]">„Smart-Plan erzeugen“</span> passende Vorschläge aus Vorrat &amp; Angeboten, oder plane einzelne Tage selbst.
                </p>
                <button
                  type="button"
                  onClick={() => setShowEmptyDays(true)}
                  className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] whitespace-nowrap cursor-pointer"
                >
                  Leere Tage manuell bearbeiten
                </button>
              </div>
            ) : displayMealPlan.days.length > 0 && (
              <div className="pt-2.5 border-t border-[#F5EFF3]/[0.08] space-y-2.5">
                {isMultiWeek && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex flex-wrap rounded-lg bg-[#140F17] p-0.5 border border-[#F5EFF3]/10 text-xs">
                      {(
                        [
                          ['all', `Alle (${displayMealPlan.days.length} T.)`, displayMealPlan.estimatedTotalEur],
                          ['w1', 'Woche 1 (1–7)', week1TotalEur],
                          ['w2', `Woche 2 (8–${Math.min(14, displayMealPlan.days.length)})`, week2TotalEur],
                          ...(displayMealPlan.days.length > 14
                            ? ([['w3', `Woche 3 (15–${Math.min(21, displayMealPlan.days.length)})`, week3TotalEur]] as const)
                            : []),
                          ...(displayMealPlan.days.length > 21
                            ? ([['w4', `Woche 4 (22–${displayMealPlan.days.length})`, week4TotalEur]] as const)
                            : []),
                        ] as const
                      ).map(([key, label, cost]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setWeekFilter(key)}
                          className={`h-7 px-2.5 rounded-md font-medium whitespace-nowrap cursor-pointer transition-colors tabular-nums ${
                            effectiveWeekFilter === key
                              ? 'bg-[#6D214F] text-[#F5EFF3]'
                              : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                          }`}
                        >
                          {label} · {formatEur(cost)}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px]">
                      <span className="text-[#A896A3]">
                        Klick auf einen Tag springt direkt zur Bearbeitung
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const el = document.getElementById('plan-days-section');
                          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}
                        className="text-[#DE6B9C] hover:underline font-medium cursor-pointer"
                      >
                        ↓ Zu den Tages-Rezepten
                      </button>
                    </div>
                  </div>
                )}

                {/* Ribbon controls inline (no separate toolbar splitting the week strip from its day card) */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg bg-[#140F17] border border-[#F5EFF3]/10 p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setPlanViewMode('focus');
                        if (daySort !== 'date') setDaySort('date');
                      }}
                      aria-pressed={planViewMode === 'focus' && daySort === 'date'}
                      className={`h-7 px-2.5 rounded-md font-medium whitespace-nowrap cursor-pointer transition-colors ${
                        planViewMode === 'focus' && daySort === 'date'
                          ? 'bg-[#6D214F] text-[#F5EFF3]'
                          : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                      }`}
                    >
                      Einzelner Tag
                    </button>
                    <button
                      type="button"
                      onClick={() => setPlanViewMode('all')}
                      aria-pressed={planViewMode === 'all' || daySort !== 'date'}
                      className={`h-7 px-2.5 rounded-md font-medium whitespace-nowrap cursor-pointer transition-colors tabular-nums ${
                        planViewMode === 'all' || daySort !== 'date'
                          ? 'bg-[#6D214F] text-[#F5EFF3]'
                          : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                      }`}
                    >
                      Alle {sortedDays.length} Tage
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {onAddExclusion && (
                      <button
                        type="button"
                        onClick={() => setShowAddExclusion((v) => !v)}
                        className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#18121B] border border-[#F5EFF3]/10 hover:border-[#C94B82]/50 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                      >
                        <Ban className="w-3 h-3 text-[#DE6B9C]" />
                        Zutat ausschließen
                      </button>
                    )}
                    <SortControl
                      id="day-sort"
                      label="Tage sortieren"
                      options={DAY_SORT_OPTIONS}
                      value={daySort}
                      direction={daySortDir}
                      onChangeValue={(next) => {
                        setDaySort(next);
                        if (next !== 'date') setPlanViewMode('all');
                      }}
                      onToggleDirection={() => setDaySortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                    />
                  </div>
                </div>

                {(activeExclusions.length > 0 || showAddExclusion) && (
                  <div className="rounded-lg bg-[#140F17] border border-[#F5EFF3]/10 px-3 py-2 space-y-2 text-xs">
                    {activeExclusions.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-[#A896A3] mr-1">Im Plan gemieden:</span>
                        {activeExclusions.map((rule) => (
                          <span
                            key={rule.id}
                            className="inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/10 px-2 py-0.5 text-[11px] text-[#F5EFF3]"
                          >
                            {rule.itemName}
                            <span className="text-[#A896A3]">
                              {rule.mode === 'snooze' ? '(Plan)' : rule.mode === 'max_per_week' ? `(max. ${rule.maxPerWeek ?? 1}×)` : '(dauerhaft)'}
                            </span>
                            {onRemoveExclusion && (
                              <button
                                type="button"
                                onClick={() => onRemoveExclusion(rule.id)}
                                aria-label={`${rule.itemName} wieder zulassen`}
                                className="text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                    {showAddExclusion && onAddExclusion && (
                      <form onSubmit={submitQuickExclusion} className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          value={exclInput}
                          onChange={(e) => setExclInput(e.target.value)}
                          placeholder="Zutat, z. B. Brokkoli, Pilze, Tofu …"
                          className="flex-1 min-w-[160px] h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] placeholder:text-[#A896A3]"
                        />
                        <select
                          aria-label="Dauer des Ausschlusses"
                          value={exclMode}
                          onChange={(e) => setExclMode(e.target.value as 'snooze' | 'never')}
                          className="h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                        >
                          <option value="snooze">Nur diesen Plan ({planSnoozeDays} Tage)</option>
                          <option value="never">Dauerhaft</option>
                        </select>
                        <button
                          type="submit"
                          className="h-8 px-3 rounded-md bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] cursor-pointer"
                        >
                          Merken
                        </button>
                      </form>
                    )}
                  </div>
                )}

                <div
                  className={`flex overflow-x-auto snap-x snap-mandatory lg:grid lg:grid-cols-7 divide-x divide-[#F5EFF3]/[0.07] [scrollbar-width:thin] [scrollbar-color:rgba(201,75,130,0.45)_transparent] ${
                    isFocusConnected
                      ? 'border-t border-[#F5EFF3]/10 bg-[#140F17] -mx-3.5 px-0'
                      : 'rounded-xl border border-[#F5EFF3]/10 bg-[#16101A]'
                  }`}
                >
                  {displayMealPlan.days
                    .map((d, idx) => ({ d, idx }))
                    .filter(({ idx }) => {
                      if (effectiveWeekFilter === 'all') return true;
                      if (effectiveWeekFilter === 'w1') return idx < 7;
                      if (effectiveWeekFilter === 'w2') return idx >= 7 && idx < 14;
                      if (effectiveWeekFilter === 'w3') return idx >= 14 && idx < 21;
                      return idx >= 21;
                    })
                    .map(({ d, idx }) => {
                      const cal = calendarByDate.get(d.dateIso);
                      const awayMode =
                        preferences?.workSchedule?.dateAwayModes?.[d.dateIso] ??
                        (cal?.dayMode === 'eating_out'
                          ? 'eating_out'
                          : cal?.skipStorageConsumption || cal?.dayMode === 'away'
                            ? 'away'
                            : null);
                      const sched =
                        d.scheduleType ??
                        resolveDayScheduleType(d.dateIso, preferences?.workSchedule, cal?.dayScheduleType);
                      const shortSched =
                        awayMode === 'eating_out'
                          ? 'Auswärts'
                          : awayMode === 'away'
                            ? 'Kein Kochen'
                            : DAY_SCHEDULE_LABELS[sched]?.short ?? 'Arbeit';
                      const dayShort = d.day.slice(0, 2);
                      const dateShort = `${d.dateIso.slice(8, 10)}.${d.dateIso.slice(5, 7)}.`;
                      const dayTrip = shoppingTripByDate.get(d.dateIso);
                      const isTodayCell = d.dateIso === todayIso;
                      const isPastCell = d.dateIso < todayIso;
                      const dayStatus = resolveDayPlanStatus(d, displayMealPlan);
                      const isDraftCell = dayStatus === 'draft';
                      const isCycleBoundary =
                        cyclePartition.hasMixedCycles &&
                        cyclePartition.firstDraftDateIso === d.dateIso;
                      const isSelectedFocus =
                        (planViewMode === 'focus' && daySort === 'date' && effectiveSelectedDayIso === d.dateIso) ||
                        highlightedDayIso === d.dateIso;
                      return (
                        <button
                          key={`overview-${d.dateIso}-${idx}`}
                          type="button"
                          onClick={() => jumpToPlanDay(d.dateIso, idx)}
                          aria-current={isSelectedFocus ? 'date' : undefined}
                          className={`w-[172px] lg:w-auto lg:min-w-0 shrink-0 snap-start px-3 py-3 text-left cursor-pointer transition-all relative flex flex-col justify-between gap-2 ${
                            isCycleBoundary ? 'border-l-2 border-l-[#E4B45C]/80' : ''
                          } ${
                            isSelectedFocus
                              ? isFocusConnected
                                ? 'bg-gradient-to-b from-[#6D214F]/75 to-[#441634]/85 shadow-[inset_0_3px_0_0_#F092BA] text-white'
                                : 'bg-gradient-to-b from-[#6D214F]/65 to-[#3D142E]/75 shadow-[inset_0_0_0_1.5px_#F092BA] text-white'
                              : isPastCell
                                ? `bg-[#120D15]/90 opacity-60 hover:opacity-100 ${isFocusConnected ? 'shadow-[inset_0_-1px_0_0_rgba(245,239,243,0.1)]' : ''}`
                                : isDraftCell
                                  ? `bg-[#E4B45C]/[0.04] hover:bg-[#E4B45C]/[0.09] shadow-[inset_0_2px_0_0_rgba(228,180,92,0.55)]`
                                  : awayMode
                                    ? `bg-[#1B151D] hover:bg-[#241B28] ${isFocusConnected ? 'shadow-[inset_0_-1px_0_0_rgba(245,239,243,0.1)]' : ''}`
                                    : isTodayCell
                                      ? `bg-[#241622] hover:bg-[#2D1B2B] shadow-[inset_0_2px_0_0_rgba(222,107,156,0.75)]`
                                      : `hover:bg-[#221926] ${isFocusConnected ? 'shadow-[inset_0_-1px_0_0_rgba(245,239,243,0.1)]' : ''}`
                          }`}
                        >
                          <div className="w-full flex items-baseline justify-between gap-1.5 tabular-nums">
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap ${
                                isSelectedFocus
                                  ? 'text-white'
                                  : isTodayCell
                                    ? 'text-[#F092BA]'
                                    : 'text-[#E7DCE3]'
                              }`}
                            >
                              {(isPastCell || (dayStatus === 'active' && !unlockActivePlan)) && (
                                <Lock
                                  className={`w-2.5 h-2.5 shrink-0 ${isSelectedFocus ? 'text-[#F5EFF3]/80' : 'text-[#A896A3]'}`}
                                  aria-label={isPastCell ? 'Vergangen' : 'Gesperrt'}
                                />
                              )}
                              <span>{isTodayCell ? 'Heute' : dayShort}</span>
                              <span className={isSelectedFocus ? 'text-[#F5EFF3]/75 font-normal' : 'text-[#A896A3] font-normal'}>
                                {dateShort}
                              </span>
                            </span>
                            <span
                              className={`text-[11px] font-semibold whitespace-nowrap ${
                                isSelectedFocus
                                  ? 'text-[#8CE0B0]'
                                  : d.estimatedCostEur > 0
                                    ? 'text-[#6EC494]'
                                    : 'text-[#A896A3]'
                              }`}
                            >
                              {d.estimatedCostEur > 0 ? formatEur(d.estimatedCostEur) : 'Vorrat'}
                            </span>
                          </div>
                          <p
                            className={`text-[12px] leading-snug line-clamp-2 min-h-[2.15rem] ${
                              isSelectedFocus ? 'text-white font-semibold' : 'text-[#F5EFF3]/92 font-medium'
                            }`}
                          >
                            {d.mealTitle || d.note || 'Offen'}
                          </p>
                          <div
                            className={`flex items-center justify-between gap-1 text-[10px] tabular-nums pt-0.5 ${
                              isSelectedFocus ? 'text-[#F5EFF3]/80' : 'text-[#A896A3]'
                            }`}
                          >
                            <span className="truncate">
                              {isMultiWeek ? `W${Math.floor(idx / 7) + 1} · ` : ''}
                              {isDraftCell ? (
                                <span className={isSelectedFocus ? 'text-[#F6CF7D] font-medium' : 'text-[#E4B45C] font-medium'}>
                                  Entwurf
                                </span>
                              ) : isPastCell ? (
                                'Vergangen'
                              ) : (
                                shortSched
                              )}
                            </span>
                            {dayTrip ? (
                              <span
                                className={`inline-flex items-center gap-0.5 whitespace-nowrap font-medium ${
                                  isSelectedFocus ? 'text-[#B5D8F8]' : 'text-[#90C2F0]'
                                }`}
                              >
                                <ShoppingCart className="w-2.5 h-2.5" />
                                {dayTrip.itemKeys.length}
                              </span>
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                </div>
              </div>
            )}
          </div>

          {!isFocusConnected && deduplicatedInfoOnlyUrgentNames.length > 0 && (
            <details className="px-2 text-[11px] text-[#A896A3]">
              <summary className="cursor-pointer select-none hover:text-[#CFC1CB] transition-colors list-inside">
                {deduplicatedInfoOnlyUrgentNames.length} offene Reste / Garnituren ohne direktes Hauptrezept
              </summary>
              <p className="mt-1 pl-4 text-[#CFC1CB]">
                {deduplicatedInfoOnlyUrgentNames.join(', ')}
                <span className="text-[#A896A3]"> — ideal als Topping, Dip oder Beilage; keine manuelle Einplanung nötig.</span>
              </p>
            </details>
          )}
        </section>
      )}

      {activeSubTab === 'preview' && (
        <section className="space-y-4">
          {(() => {
            const plannedItems = displayMealPlan.plannedShoppingList ?? [];
            const shoppingTrips = displayMealPlan.shoppingTrips ?? [];
            const activeSchedule: ShoppingScheduleConfig = displayMealPlan.shoppingSchedule ??
              preferences?.shoppingSchedule ?? {
                mode: 'auto_fresh',
                preferredWeekdays: ['1', '4'],
              };
            const activeTripFilter =
              selectedTripFilter !== 'all' && shoppingTrips.some((t) => t.id === selectedTripFilter)
                ? selectedTripFilter
                : 'all';
            const activeTripMeta =
              activeTripFilter === 'all'
                ? undefined
                : shoppingTrips.find((t) => t.id === activeTripFilter);
            const filteredPlannedItems =
              activeTripFilter === 'all'
                ? plannedItems
                : plannedItems.filter(
                    (p) =>
                      p.plannedTripId === activeTripFilter ||
                      (activeTripMeta && p.plannedBuyDate === activeTripMeta.dateIso)
                  );

            const skippedKeys = displayMealPlan.skippedBuyKeys ?? [];
            const isItemFavorite = (name: string) =>
              (preferences?.preferredFoods ?? []).some((f) => matchesWithSynonyms(f, name)) ||
              stapleRules.some((r) => r.liked && matchesWithSynonyms(r.name, name));

            const fallbackStore = storeOptions[0] ?? 'Beliebig';
            const stagedActionEntries = Object.entries(stagedPlanActions);
            const stagedAddCount = stagedActionEntries.filter(([, a]) => a === 'add').length;
            const stagedSkipCount = stagedActionEntries.filter(([, a]) => a === 'skip_once').length;
            const stagedExcludeCount = stagedActionEntries.filter(([, a]) => a === 'exclude_always').length;
            const stagedSnoozeCount = stagedActionEntries.filter(([, a]) => a === 'snooze').length;
            const stagedHaveCount = stagedActionEntries.filter(([, a]) => a === 'have').length;
            const stagedFavNames = Object.values(stagedFavorites);
            const stagedWatchList = Object.values(stagedWatchItems);
            const stagedOfferCount = Object.keys(stagedOfferOverrides).length;
            const hasStagedUpdates =
              stagedActionEntries.length > 0 ||
              stagedFavNames.length > 0 ||
              stagedWatchList.length > 0 ||
              stagedOfferCount > 0;
            const needsPlanRework = stagedExcludeCount > 0 || stagedSnoozeCount > 0 || stagedHaveCount > 0;

            const effectiveOverrides = {
              ...(displayMealPlan.offerOverrides ?? {}),
              ...stagedOfferOverrides,
            };
            const pendingCounts = countPlannedItemsPendingForShopping(
              filteredPlannedItems,
              shoppingList,
              effectiveOverrides
            );

            const toggleRowAction = (key: string, action: PlannedShoppingRowAction) => {
              setStagedPlanActions((prev) => {
                if (prev[key] === action) {
                  const next = { ...prev };
                  delete next[key];
                  return next;
                }
                return { ...prev, [key]: action };
              });
              setOpenOtherMenuKey(null);
            };

            const buildPlannedShoppingNote = (entry: PlannedShoppingItem) => {
              const qtyVal = entry.quantity ?? 1;
              const qtyPrefix = qtyVal > 1 ? `${qtyVal}× · ` : '';
              const needPrefix = entry.totalNeededLabel ? `Bedarf ${entry.totalNeededLabel} · ` : '';
              const mealsNote = entry.usedInMeals.slice(0, 3).join(', ');
              const cleanBuy = entry.plannedBuyLabel ? entry.plannedBuyLabel.replace(/^Einkauf\s+/i, '').trim() : '';
              const buyTag = cleanBuy ? `Einkauf ${cleanBuy}` : '';
              const body = `${qtyPrefix}${needPrefix}${mealsNote}`.trim();
              if (buyTag && body) return `Wochenplan · ${buyTag} (${body})`;
              if (buyTag) return `Wochenplan · ${buyTag}`;
              return body ? `Wochenplan (${body})` : 'Wochenplan';
            };

            const addItemsBatchToList = (itemsBatch: PlannedShoppingItem[], feedbackKey: string) => {
              for (const entry of itemsBatch) {
                const staged = stagedPlanActions[entry.key];
                if (
                  staged === 'skip_once' ||
                  staged === 'exclude_always' ||
                  staged === 'snooze' ||
                  staged === 'have'
                ) {
                  continue;
                }
                const ov = effectiveOverrides[entry.key] ?? (entry.baseKey ? effectiveOverrides[entry.baseKey] : undefined);
                const targetProd = cleanOfferDisplayName(ov?.productLabel || entry.productLabel || entry.name);
                if (matchPlannedItemToShoppingList(entry, shoppingList, targetProd).status === 'exact') {
                  continue;
                }
                onAddShoppingItem(targetProd, ov?.store || entry.store || fallbackStore, {
                  offerStore: (ov ? ov.isOffer : entry.isOffer) ? (ov?.store || entry.store) : undefined,
                  offerProduct: ov?.productLabel || entry.productLabel ? targetProd : undefined,
                  offerPrice: ov?.priceEur ?? entry.priceEur,
                  note: buildPlannedShoppingNote(entry),
                  plannedBuyDate: entry.plannedBuyDate,
                  plannedBuyLabel: entry.plannedBuyLabel,
                });
              }
              markDayAdded(feedbackKey);
            };

            const applyStagedUpdates = () => {
              if (!hasStagedUpdates) return;
              if (onApplyPlannedShoppingUpdates) {
                onApplyPlannedShoppingUpdates({
                  actions: stagedPlanActions,
                  favoritesToToggle: stagedFavNames,
                  offerOverridesPatch: stagedOfferCount > 0 ? stagedOfferOverrides : undefined,
                  stapleWatchItems: stagedWatchList,
                  reworkPlan: needsPlanRework,
                });
              } else {
                for (const [key, act] of stagedActionEntries) {
                  const item = plannedItems.find((i) => i.key === key);
                  if (!item) continue;
                  if (act === 'add') {
                    const cleanProd = cleanOfferDisplayName(item.productLabel || item.name);
                    onAddShoppingItem(cleanProd, item.store || fallbackStore, {
                      offerStore: item.isOffer ? item.store : undefined,
                      offerProduct: item.productLabel ? cleanOfferDisplayName(item.productLabel) : undefined,
                      offerPrice: item.priceEur,
                      note: buildPlannedShoppingNote(item),
                      plannedBuyDate: item.plannedBuyDate,
                      plannedBuyLabel: item.plannedBuyLabel,
                    });
                  } else if (act === 'exclude_always' && onAddExclusion) {
                    onAddExclusion({ itemName: item.name, mode: 'never' });
                  }
                }
              }
              setStagedPlanActions({});
              setStagedFavorites({});
              setStagedWatchItems({});
              setStagedOfferOverrides({});
              setOpenOtherMenuKey(null);
              setOfferPickerKey(null);
            };

            const clearStagedUpdates = () => {
              setStagedPlanActions({});
              setStagedFavorites({});
              setStagedWatchItems({});
              setStagedOfferOverrides({});
              setOpenOtherMenuKey(null);
              setOfferPickerKey(null);
            };

            const handleCadenceChange = (mode: ShoppingCadenceMode) => {
              if (!onUpdateShoppingSchedule) return;
              onUpdateShoppingSchedule({
                ...activeSchedule,
                mode,
                customTripDates: undefined,
              });
            };

            const handleWeekdayToggle = (wdKey: string) => {
              if (!onUpdateShoppingSchedule) return;
              const cur = activeSchedule.preferredWeekdays ?? [];
              const next = cur.includes(wdKey)
                ? cur.filter((d) => d !== wdKey)
                : [...cur, wdKey].sort();
              onUpdateShoppingSchedule({
                ...activeSchedule,
                preferredWeekdays: next,
                customTripDates: undefined,
              });
            };

            const handleTripDateMove = (oldDateIso: string, newDateIso: string) => {
              if (!onUpdateShoppingSchedule || !/^\d{4}-\d{2}-\d{2}$/.test(newDateIso)) return;
              const existingDates = shoppingTrips.map((t) =>
                t.dateIso === oldDateIso ? newDateIso : t.dateIso
              );
              const uniqueSorted = Array.from(new Set(existingDates)).sort();
              onUpdateShoppingSchedule({
                ...activeSchedule,
                mode: 'custom_days',
                customTripDates: uniqueSorted,
              });
            };

            const handleAddCustomTripDate = (newDateIso: string) => {
              if (!onUpdateShoppingSchedule || !/^\d{4}-\d{2}-\d{2}$/.test(newDateIso)) return;
              const baseDates =
                (activeSchedule.customTripDates?.length ?? 0) > 0
                  ? activeSchedule.customTripDates!
                  : shoppingTrips.map((t) => t.dateIso);
              const uniqueSorted = Array.from(new Set([...baseDates, newDateIso])).sort();
              onUpdateShoppingSchedule({
                ...activeSchedule,
                mode: 'custom_days',
                customTripDates: uniqueSorted,
              });
            };

            const handleRemoveCustomTripDate = (dateIso: string) => {
              if (!onUpdateShoppingSchedule) return;
              const baseDates =
                (activeSchedule.customTripDates?.length ?? 0) > 0
                  ? activeSchedule.customTripDates!
                  : shoppingTrips.map((t) => t.dateIso);
              const nextDates = baseDates.filter((d) => d !== dateIso);
              if (nextDates.length === 0) return;
              onUpdateShoppingSchedule({
                ...activeSchedule,
                mode: 'custom_days',
                customTripDates: nextDates,
              });
            };

            const planFirstIso = displayMealPlan.days[0]?.dateIso;
            const planLastIso = displayMealPlan.days[displayMealPlan.days.length - 1]?.dateIso;
            const minTripDate = planFirstIso ? addDaysIso(-2, new Date(`${planFirstIso}T12:00:00Z`)) : undefined;
            const maxTripDate = planLastIso;

            return (
              <>
              {(shoppingTrips.length > 0 || plannedItems.length > 0) && (
                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-sm font-semibold text-[#F5EFF3] flex items-center gap-1.5">
                          <CalendarDays className="w-4 h-4 text-[#DE6B9C]" />
                          Einkaufstage-Plan ({shoppingTrips.length}{' '}
                          {shoppingTrips.length === 1 ? 'Einkauf' : 'Einkäufe'} · Frische-Schutz)
                        </h2>
                        {displayMealPlan.days.length > 7 && (
                          <span className="text-xs text-[#6EC494] font-medium">
                            · {displayMealPlan.days.length}-Tage-Frischeplanung
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#A896A3] mt-0.5">
                        Frische Zutaten werden automatisch erst kurz vor ihrem Kochtag eingeplant; Vorrat &amp; TK gebündelt am ersten Einkauf.
                      </p>
                    </div>
                    {onUpdateShoppingSchedule && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(
                          [
                            ['auto_fresh', 'Auto (Frische)'],
                            ['twice_weekly', '2×/Woche'],
                            ['weekly_once', '1×/Woche'],
                            ['custom_days', 'Eigene Tage'],
                          ] as Array<[ShoppingCadenceMode, string]>
                        ).map(([mode, lbl]) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => handleCadenceChange(mode)}
                            aria-pressed={activeSchedule.mode === mode}
                            className={`h-7 px-2.5 rounded-md text-[11px] font-medium border cursor-pointer transition-colors ${
                              activeSchedule.mode === mode
                                ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                        {(activeSchedule.customTripDates?.length ?? 0) > 0 && (
                          <button
                            type="button"
                            onClick={() => handleCadenceChange('auto_fresh')}
                            className="h-7 px-2 rounded-md text-[11px] border border-[#F5EFF3]/15 text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
                          >
                            Termine zurücksetzen
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {onUpdateShoppingSchedule && activeSchedule.mode === 'custom_days' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[#A896A3] mr-1">Wunsch-Einkaufstage:</span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateShoppingSchedule({
                              ...activeSchedule,
                              preferredWeekdays: [],
                              customTripDates: undefined,
                            })
                          }
                          aria-pressed={(activeSchedule.preferredWeekdays ?? []).length === 0}
                          className={`h-6 px-2 rounded border font-medium cursor-pointer ${
                            (activeSchedule.preferredWeekdays ?? []).length === 0
                              ? 'bg-[#6D214F]/80 border-[#C94B82] text-[#F5EFF3]'
                              : 'bg-[#18121B] border-[#F5EFF3]/10 text-[#A896A3] hover:text-[#F5EFF3]'
                          }`}
                        >
                          Egal
                        </button>
                        {(
                          [
                            ['1', 'Mo'],
                            ['2', 'Di'],
                            ['3', 'Mi'],
                            ['4', 'Do'],
                            ['5', 'Fr'],
                            ['6', 'Sa'],
                            ['7', 'So'],
                          ] as const
                        ).map(([wd, lbl]) => {
                          const active = (activeSchedule.preferredWeekdays ?? []).includes(wd);
                          const isSunday = wd === '7';
                          return (
                            <button
                              key={wd}
                              type="button"
                              onClick={() => handleWeekdayToggle(wd)}
                              aria-pressed={active}
                              title={isSunday ? 'Sonntag: reguläre Supermärkte sind in DE geschlossen' : undefined}
                              className={`h-6 w-7 rounded border font-medium cursor-pointer ${
                                active
                                  ? isSunday
                                    ? 'bg-[#3B2620] border-[#E4B45C]/60 text-[#F5E0B5]'
                                    : 'bg-[#6D214F]/80 border-[#C94B82] text-[#F5EFF3]'
                                  : isSunday
                                    ? 'bg-[#140F17] border-[#F5EFF3]/[0.06] text-[#7D6C78] line-through hover:text-[#E4B45C]'
                                    : 'bg-[#18121B] border-[#F5EFF3]/10 text-[#A896A3] hover:text-[#F5EFF3]'
                              }`}
                            >
                              {lbl}
                            </button>
                          );
                        })}
                        {(activeSchedule.preferredWeekdays ?? []).includes('7') && (
                          <span className="text-[10px] text-[#E4B45C]">
                            So nur für verkaufsoffenen Sonntag / Spätkauf
                          </span>
                        )}
                      </div>
                      {planFirstIso && (
                        <label className="inline-flex items-center gap-1.5 text-[#A896A3]">
                          <span>+ Einkaufstag:</span>
                          <input
                            type="date"
                            aria-label="Zusätzlichen Einkaufstag hinzufügen"
                            defaultValue=""
                            min={minTripDate}
                            max={maxTripDate}
                            onChange={(e) => {
                              if (e.target.value) {
                                handleAddCustomTripDate(e.target.value);
                                e.target.value = '';
                              }
                            }}
                            className="h-6 rounded bg-[#241B28] border border-[#F5EFF3]/15 px-1.5 text-[11px] text-[#F5EFF3]"
                          />
                        </label>
                      )}
                    </div>
                  )}

                  {shoppingTrips.length > 0 && (
                    <div className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] overflow-hidden grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#F5EFF3]/[0.08]">
                      {shoppingTrips.map((trip, tripIdx) => {
                        const tripItems = plannedItems.filter(
                          (p) => p.plannedTripId === trip.id || p.plannedBuyDate === trip.dateIso
                        );
                        const tripPending = countPlannedItemsPendingForShopping(
                          tripItems,
                          shoppingList,
                          effectiveOverrides
                        );
                        const isFiltered = activeTripFilter === trip.id;
                        const cookStartShort = `${trip.coversFromIso.slice(8, 10)}.${trip.coversFromIso.slice(5, 7)}.`;
                        const cookEndShort = `${trip.coversToIso.slice(8, 10)}.${trip.coversToIso.slice(5, 7)}.`;
                        return (
                          <div
                            key={trip.id}
                            className={`p-3.5 flex flex-col justify-between gap-2.5 transition-colors ${
                              isFiltered ? 'bg-[#2B1D2C]/55' : ''
                            }`}
                          >
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-[#F5EFF3]">
                                  Einkauf {tripIdx + 1} · {trip.dayLabel}
                                </span>
                                <span className="text-xs font-semibold text-[#6EC494] tabular-nums">
                                  {formatEur(trip.estimatedEur)}
                                </span>
                              </div>
                              <p className="text-[11px] text-[#CFC1CB]">{trip.reason}</p>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#A896A3] tabular-nums">
                                <span>
                                  {trip.freshCount} frisch · {trip.pantryCount} Vorrat/TK
                                </span>
                                <span>
                                  · für {cookStartShort === cookEndShort ? cookStartShort : `${cookStartShort}–${cookEndShort}`}
                                </span>
                              </div>
                              {trip.stores.length > 0 && (
                                <p className="text-[11px] text-[#A896A3] truncate">
                                  Märkte: <span className="text-[#CFC1CB]">{trip.stores.join(', ')}</span>
                                </p>
                              )}
                              {onUpdateShoppingSchedule && activeSchedule.mode === 'custom_days' && (
                                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                                  <label className="flex items-center gap-1.5 text-[11px] text-[#A896A3]">
                                    <span>Verschieben:</span>
                                    <input
                                      type="date"
                                      aria-label={`Einkaufsdatum für Einkauf ${tripIdx + 1} ändern`}
                                      value={trip.dateIso}
                                      min={minTripDate}
                                      max={maxTripDate}
                                      onChange={(e) => handleTripDateMove(trip.dateIso, e.target.value)}
                                      className="h-6 rounded bg-[#241B28] border border-[#F5EFF3]/15 px-1.5 text-[11px] text-[#F5EFF3]"
                                    />
                                  </label>
                                  {shoppingTrips.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveCustomTripDate(trip.dateIso)}
                                      title="Diesen Einkaufstag entfernen und Artikel auf verbleibende Tage legen"
                                      className="text-[11px] text-[#A896A3] hover:text-[#E66A6A] cursor-pointer whitespace-nowrap"
                                    >
                                      Entfernen
                                    </button>
                                  )}
                                </div>
                              )}
                              {trip.closedDayWarning && (
                                <p className="text-[11px] text-[#F5B5B5] flex items-start gap-1 pt-0.5">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                  <span>{trip.closedDayWarning}</span>
                                </p>
                              )}
                              {trip.specialHoursNote && (
                                <p className="text-[11px] text-[#E4B45C] flex items-start gap-1 pt-0.5">
                                  <Clock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                  <span>{trip.specialHoursNote}</span>
                                </p>
                              )}
                              {trip.freshnessWarning && (
                                <p className="text-[11px] text-[#E4B45C] flex items-start gap-1 pt-0.5">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                  <span>{trip.freshnessWarning}</span>
                                </p>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-[#F5EFF3]/[0.06]">
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedTripFilter((cur) => (cur === trip.id ? 'all' : trip.id))
                                }
                                className={`h-7 px-2 rounded-md border text-[11px] font-medium cursor-pointer ${
                                  isFiltered
                                    ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                    : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                                }`}
                              >
                                {isFiltered ? `Gefiltert (${trip.itemKeys.length})` : `Artikel ansehen (${trip.itemKeys.length})`}
                              </button>
                              <button
                                type="button"
                                onClick={() => addItemsBatchToList(tripItems, `trip-${trip.id}`)}
                                className="h-7 px-2 rounded-md border border-[#6EC494]/40 bg-[#241B28] hover:bg-[#6EC494]/15 text-[11px] font-semibold text-[#6EC494] inline-flex items-center gap-1 cursor-pointer ml-auto"
                              >
                                <ShoppingCart className="w-3 h-3" />
                                {tripPending.pendingNewCount === 0
                                  ? 'Auf Liste ✓'
                                  : addedDayKeys[`trip-${trip.id}`]
                                    ? 'Übernommen ✓'
                                    : `+ Einkauf (${tripPending.pendingNewCount})`}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3">
                {(() => {
                  const previewTotal = activeTripMeta ? activeTripMeta.estimatedEur : displayMealPlan.estimatedTotalEur;
                  const previewBudget = !activeTripMeta && displayMealPlan.planBudgetEur ? displayMealPlan.planBudgetEur : 0;
                  const isPreviewOver = previewBudget > 0 && previewTotal > previewBudget + 0.01;
                  const previewDelta = previewBudget > 0 ? previewTotal - previewBudget : 0;
                  // Group identical freshness / closure warnings so we show them once cleanly instead of repeating on every single row!
                  const groupedWarnings = new Map<string, string[]>();
                  for (const entry of filteredPlannedItems) {
                    const warn = entry.freshnessWarning?.trim();
                    if (!warn) continue;
                    const list = groupedWarnings.get(warn) ?? [];
                    list.push(cleanOfferDisplayName(entry.productLabel || entry.name));
                    groupedWarnings.set(warn, list);
                  }
                  const dedupedWarningEntries = Array.from(groupedWarnings.entries());
                  return (
                    <>
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-baseline gap-2">
                              <h2 className="text-sm font-semibold text-[#F5EFF3]">
                                Einkaufsvorschau{' '}
                                {activeTripMeta
                                  ? `· ${activeTripMeta.dayLabel}`
                                  : `· ${plannedItems.length} Artikel`}
                              </h2>
                              <span
                                className={`text-xs font-semibold tabular-nums ${
                                  isPreviewOver ? 'text-[#E66A6A]' : 'text-[#6EC494]'
                                }`}
                              >
                                {formatEur(previewTotal)}
                                {previewBudget > 0 ? ` / ${formatEur(previewBudget)}` : ''}
                              </span>
                              {previewBudget > 0 && (
                                <span
                                  className={`text-[11px] tabular-nums ${
                                    isPreviewOver ? 'text-[#F5C2C2]' : 'text-[#A896A3]'
                                  }`}
                                >
                                  {isPreviewOver
                                    ? `(+${formatEur(previewDelta)} über Budget)`
                                    : `(${formatEur(Math.abs(previewDelta))} übrig)`}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#A896A3] mt-0.5">
                              {activeTripMeta
                                ? `${filteredPlannedItems.length} Artikel für diesen Einkaufstag`
                                : 'Packungsbedarf aus deinen Rezepten inkl. Frische-Zeitfenster'}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {hasStagedUpdates && (
                              <button
                                type="button"
                                onClick={applyStagedUpdates}
                                className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#6D214F] hover:bg-[#822B60] border border-[#C94B82]/60 text-xs font-semibold text-[#F5EFF3] cursor-pointer"
                              >
                                <RefreshCw className="w-3.5 h-3.5 text-[#DE6B9C]" />
                                {needsPlanRework
                                  ? 'Änderungen übernehmen & Plan neu berechnen'
                                  : 'Vorgemerkte Änderungen übernehmen'}
                              </button>
                            )}
                            {filteredPlannedItems.length > 0 && (
                              <button
                                type="button"
                                onClick={() => addItemsBatchToList(filteredPlannedItems, activeTripFilter === 'all' ? 'all-week' : `trip-${activeTripFilter}`)}
                                className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#6EC494]/40 hover:bg-[#6EC494]/15 text-xs font-semibold text-[#6EC494] cursor-pointer"
                              >
                                <ShoppingCart className="w-3.5 h-3.5" />
                                {pendingCounts.pendingNewCount === 0
                                  ? pendingCounts.planListedCount > 0
                                    ? 'Alle auf Liste ✓'
                                    : 'Alle abgedeckt ✓'
                                  : activeTripMeta
                                    ? `${activeTripMeta.dayLabel} übernehmen (${pendingCounts.pendingNewCount})`
                                    : `Fehlende übernehmen (${pendingCounts.pendingNewCount})`}
                              </button>
                            )}
                          </div>
                        </div>

                        {previewBudget > 0 && (
                          <div className="h-1.5 rounded-full bg-[#140F17] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                isPreviewOver ? 'bg-[#E66A6A]' : 'bg-[#6EC494]'
                              }`}
                              style={{
                                width: `${Math.min(100, Math.max(4, Math.round((previewTotal / previewBudget) * 100)))}%`,
                              }}
                            />
                          </div>
                        )}
                      </div>

                      {dedupedWarningEntries.length > 0 && (
                        <div className="space-y-1.5">
                          {dedupedWarningEntries.map(([warnText, names]) => (
                            <div
                              key={warnText}
                              className="rounded-lg bg-[#E4B45C]/10 border border-[#E4B45C]/30 px-3 py-2 text-[11px] text-[#F5E0B5] flex items-start gap-2"
                            >
                              <AlertTriangle className="w-3.5 h-3.5 text-[#E4B45C] shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <span className="font-medium text-[#E4B45C]">
                                  {names.length} {names.length === 1 ? 'Artikel' : 'Artikel'} betroffen
                                </span>
                                {' · '}
                                <span>{warnText}</span>
                                {names.length > 1 && (
                                  <p className="text-[#CFC1CB] mt-0.5 truncate">
                                    Betrifft: {names.slice(0, 5).join(', ')}
                                    {names.length > 5 ? ` (+${names.length - 5})` : ''}
                                  </p>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()}

                {activeTripMeta && (
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#CFC1CB]">
                    <span>
                      Gefiltert nach <span className="font-semibold text-[#F5EFF3]">Einkauf {activeTripMeta.dayLabel}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedTripFilter('all')}
                      className="h-6 px-2 rounded-md bg-[#18121B] border border-[#F5EFF3]/12 text-[#DE6B9C] hover:text-[#F5EFF3] cursor-pointer"
                    >
                      Alle zeigen ({plannedItems.length})
                    </button>
                  </div>
                )}

                {hasStagedUpdates && (
                  <div className="rounded-lg bg-[#241B28] border border-[#C94B82]/45 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="text-[#F5EFF3] space-x-2">
                      <span className="font-semibold">Vorgemerkt:</span>
                      {stagedAddCount > 0 && <span className="text-[#6EC494]">{stagedAddCount}× Liste</span>}
                      {stagedSkipCount > 0 && <span className="text-[#E4B45C]">{stagedSkipCount}× diesmal überspringen</span>}
                      {stagedExcludeCount > 0 && <span className="text-[#E66A6A]">{stagedExcludeCount}× dauerhaft ausschließen (Plan-Neuberechnung)</span>}
                      {stagedSnoozeCount > 0 && <span className="text-[#E4B45C]">{stagedSnoozeCount}× pausieren (Plan-Neuberechnung)</span>}
                      {stagedHaveCount > 0 && <span className="text-[#6EC494]">{stagedHaveCount}× in Vorrat</span>}
                      {stagedFavNames.length > 0 && <span className="text-[#DE6B9C]">{stagedFavNames.length}× Favorit</span>}
                      {stagedWatchList.length > 0 && <span className="text-[#CFC1CB]">{stagedWatchList.length}× Wache</span>}
                      {stagedOfferCount > 0 && <span className="text-[#6EC494]">{stagedOfferCount}× Angebot gewechselt</span>}
                    </div>
                    <button
                      type="button"
                      onClick={clearStagedUpdates}
                      className="h-7 px-2 rounded-md border border-[#F5EFF3]/15 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                    >
                      Zurücksetzen
                    </button>
                  </div>
                )}

                {filteredPlannedItems.length === 0 ? (
                  <p className="text-xs text-[#6EC494] bg-[#6EC494]/10 border border-[#6EC494]/25 rounded-lg px-3 py-2">
                    ✓ Alle eingeplanten Gerichte sind komplett durch deinen aktuellen Vorrat oder übersprungene Artikel abgedeckt (0,00 € Einkauf).
                  </p>
                ) : (
                  <ul className="divide-y divide-[#F5EFF3]/[0.07] border-t border-[#F5EFF3]/[0.08]">
                    {filteredPlannedItems.map((entry) => {
                      const stagedAct = stagedPlanActions[entry.key];
                      const activeOverride = effectiveOverrides[entry.key] ?? (entry.baseKey ? effectiveOverrides[entry.baseKey] : undefined);
                      const rawProduct = activeOverride?.productLabel || entry.productLabel || entry.name;
                      const effectiveProduct = cleanOfferDisplayName(rawProduct);
                      const effectiveStore = activeOverride?.store || entry.store;
                      const effectivePrice = activeOverride?.priceEur ?? entry.priceEur;
                      const effectiveIsOffer = activeOverride ? activeOverride.isOffer : entry.isOffer;
                      const listMatch = matchPlannedItemToShoppingList(entry, shoppingList, effectiveProduct);
                      const isPlanListed = listMatch.status === 'exact' && listMatch.matchSource === 'plan';
                      const isManualListed = listMatch.status === 'exact' && listMatch.matchSource === 'other';
                      const similarMatchItem = listMatch.status === 'similar' ? listMatch.matchedItem : undefined;
                      const baseFav = isItemFavorite(entry.name);
                      const effectiveFav = stagedFavorites[entry.key] ? !baseFav : baseFav;
                      const isOtherOpen = openOtherMenuKey === entry.key;
                      const isOfferPickerOpen = offerPickerKey === entry.key;
                      const qty = entry.quantity ?? 1;
                      const usages = entry.usages ?? [];
                      const isUsagesExpanded = Boolean(expandedUsageKeys[entry.key]);
                      const rankedCandidates = isOfferPickerOpen
                        ? rankAllOfferCandidatesForIngredient(
                            entry.name,
                            offers,
                            preferences?.storePlaces,
                            selectedStores,
                            todayIso,
                            preferences?.offersStaleAfterDays ?? 7
                          ).slice(0, 6)
                        : [];

                      return (
                        <li key={entry.key} className="py-2.5 space-y-1.5 text-xs tabular-nums">
                          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                            <div className="min-w-0 flex-1 space-y-1">
                              {/* Line 1: Clean Product Name + Store + Status */}
                              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                <span
                                  className={`font-semibold text-[13px] ${
                                    stagedAct === 'exclude_always' || stagedAct === 'snooze'
                                      ? 'line-through text-[#E66A6A]'
                                      : stagedAct === 'skip_once'
                                        ? 'line-through text-[#A896A3]'
                                        : 'text-[#F5EFF3]'
                                  }`}
                                >
                                  {qty > 1 ? `${qty}× ` : ''}
                                  {effectiveProduct}
                                </span>
                                {effectiveStore && (
                                  <span className="text-[11px] text-[#CFC1CB]">{effectiveStore}</span>
                                )}
                                {effectiveIsOffer && (
                                  <span className="text-[11px] text-[#6EC494] font-medium">Angebot</span>
                                )}
                                {effectiveFav && (
                                  <span className="text-[11px] text-[#DE6B9C] inline-flex items-center gap-0.5">
                                    <Heart className="w-2.5 h-2.5 fill-current" /> Favorit
                                  </span>
                                )}
                                {stagedAct === 'skip_once' && (
                                  <span className="text-[11px] text-[#E4B45C]">· Übersprungen</span>
                                )}
                                {stagedAct === 'exclude_always' && (
                                  <span className="text-[11px] text-[#E66A6A]">· Ausgeschlossen</span>
                                )}
                                {stagedAct === 'have' && (
                                  <span className="text-[11px] text-[#6EC494]">· Im Vorrat</span>
                                )}
                                {stagedAct === 'snooze' && (
                                  <span className="text-[11px] text-[#E4B45C]">· Pausiert</span>
                                )}
                              </div>

                              {/* Line 2: Quiet compact metadata */}
                              {(() => {
                                const hasSubstitutePrefix =
                                  effectiveProduct.toLowerCase() !== entry.name.toLowerCase() &&
                                  !effectiveProduct.toLowerCase().includes(entry.name.toLowerCase());
                                return (
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#A896A3]">
                                {hasSubstitutePrefix && (
                                  <span>für {entry.name}</span>
                                )}
                                {entry.totalNeededLabel && (
                                  <span>
                                    {hasSubstitutePrefix ? '· ' : ''}Bedarf <strong className="font-medium text-[#CFC1CB]">{entry.totalNeededLabel}</strong>
                                  </span>
                                )}
                                {entry.packCoverageNote && (
                                  <span className={entry.packCoverageNote.includes('knapp') ? 'text-[#E4B45C]' : 'text-[#7DD3FC]'}>
                                    · {entry.packCoverageNote}
                                  </span>
                                )}
                                {entry.plannedBuyLabel && (
                                  <span className="text-[#90C2F0]">
                                    · {entry.plannedBuyLabel.replace(/^Einkauf\s+/i, '')}
                                  </span>
                                )}
                                {entry.freshnessLabel && (
                                  <span
                                    className={
                                      entry.freshnessTier === 'ultra_fresh'
                                        ? 'text-[#E4B45C]'
                                        : entry.freshnessTier === 'fresh_chilled'
                                          ? 'text-[#7DD3FC]'
                                          : 'text-[#A896A3]'
                                    }
                                  >
                                    · {entry.freshnessLabel}
                                  </span>
                                )}
                                {entry.freshnessWarning && (
                                  <span className="text-[#E4B45C]" title={entry.freshnessWarning}>
                                    · Verschiebung beachten
                                  </span>
                                )}
                                {isManualListed && listMatch.matchedItem && (
                                  <span className="text-[#7DD3FC]">
                                    · Manuell: „{listMatch.matchedItem.item}“
                                  </span>
                                )}
                                {similarMatchItem && stagedAct !== 'add' && !isPlanListed && !isManualListed && (
                                  <span className="text-[#E4B45C]">
                                    · Ähnlich: „{similarMatchItem.item}“
                                  </span>
                                )}
                                {usages.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedUsageKeys((prev) => ({
                                        ...prev,
                                        [entry.key]: !prev[entry.key],
                                      }))
                                    }
                                    className="inline-flex items-center gap-0.5 text-[#DE6B9C] hover:underline cursor-pointer"
                                  >
                                    · {usages.length} {usages.length === 1 ? 'Mahlzeit' : 'Mahlzeiten'}
                                    {isUsagesExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                  </button>
                                )}
                              </div>
                                );
                              })()}

                              {/* Collapsible meal usages */}
                              {usages.length > 0 && isUsagesExpanded && (
                                <ul className="space-y-0.5 pl-2.5 pt-1 border-l border-[#F5EFF3]/12">
                                  {usages.map((u, uIdx) => (
                                    <li
                                      key={`${entry.key}-u-${u.dateIso}-${uIdx}`}
                                      className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#CFC1CB]"
                                    >
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const dIdx = displayMealPlan.days.findIndex((d) => d.dateIso === u.dateIso);
                                          if (dIdx >= 0) jumpToPlanDay(u.dateIso, dIdx);
                                        }}
                                        className="font-medium text-[#DE6B9C] hover:underline whitespace-nowrap cursor-pointer"
                                      >
                                        {u.dayLabel}
                                      </button>
                                      <span className="text-[#A896A3] whitespace-nowrap">
                                        {u.slotLabel ? `${u.slotLabel} ·` : ''} {u.servings} P.
                                      </span>
                                      <span className="text-[#F5EFF3] truncate max-w-[320px]">
                                        {u.recipeTitle}
                                      </span>
                                      {u.amount && (
                                        <span className="font-semibold text-[#6EC494] whitespace-nowrap">
                                          ({u.amount})
                                        </span>
                                      )}
                                      {u.reusedPack && (
                                        <span className="text-[10px] text-[#7DD3FC] whitespace-nowrap">
                                          · gleiche Packung
                                        </span>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center lg:justify-end gap-1.5 shrink-0">
                              <div className="text-right mr-1">
                                <span className="font-semibold text-[#F5EFF3] block">
                                  {stagedAct === 'skip_once' || stagedAct === 'have'
                                    ? '0,00 €'
                                    : formatEur(effectivePrice)}
                                </span>
                                {qty > 1 && stagedAct !== 'skip_once' && stagedAct !== 'have' && (
                                  <span className="text-[10px] text-[#A896A3] block">
                                    je {formatEur(effectivePrice / qty)}
                                  </span>
                                )}
                              </div>

                              {isPlanListed && listMatch.matchedItem ? (
                                <button
                                  type="button"
                                  disabled={!onRemoveShoppingItem}
                                  onClick={() => {
                                    if (onRemoveShoppingItem && listMatch.matchedItem) {
                                      onRemoveShoppingItem(listMatch.matchedItem.id);
                                    }
                                  }}
                                  title={
                                    onRemoveShoppingItem
                                      ? `Vom Plan zur Einkaufsliste hinzugefügt („${listMatch.matchedItem.item}“). Klicken zum Entfernen.`
                                      : `Vom Plan auf der Einkaufsliste: „${listMatch.matchedItem.item}“`
                                  }
                                  className={`h-7 px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap bg-[#6EC494]/15 border-[#6EC494]/50 text-[#6EC494] ${
                                    onRemoveShoppingItem ? 'hover:bg-[#E66A6A]/15 hover:border-[#E66A6A]/55 hover:text-[#F7B2B2] cursor-pointer' : ''
                                  }`}
                                >
                                  <span>Vom Plan auf Liste ✓</span>
                                  {onRemoveShoppingItem && <X className="w-3 h-3" />}
                                </button>
                              ) : isManualListed && listMatch.matchedItem ? (
                                <button
                                  type="button"
                                  disabled={!onRemoveShoppingItem}
                                  onClick={() => {
                                    if (onRemoveShoppingItem && listMatch.matchedItem) {
                                      onRemoveShoppingItem(listMatch.matchedItem.id);
                                    }
                                  }}
                                  title={
                                    onRemoveShoppingItem
                                      ? `Bereits vorher/manuell auf deiner Einkaufsliste: „${listMatch.matchedItem.item}“. Klicken zum Entfernen, falls du neu vom Plan hinzufügen möchtest.`
                                      : `Bereits auf deiner Einkaufsliste: „${listMatch.matchedItem.item}“`
                                  }
                                  className={`h-7 px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap bg-[#7DD3FC]/10 border-[#7DD3FC]/40 text-[#7DD3FC] ${
                                    onRemoveShoppingItem ? 'hover:bg-[#E66A6A]/15 hover:border-[#E66A6A]/55 hover:text-[#F7B2B2] cursor-pointer' : ''
                                  }`}
                                >
                                  <span>Manuell auf Liste</span>
                                  {onRemoveShoppingItem && <X className="w-3 h-3" />}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onAddShoppingItem(effectiveProduct, effectiveStore || fallbackStore, {
                                      offerStore: effectiveIsOffer ? effectiveStore : undefined,
                                      offerProduct:
                                        activeOverride?.productLabel || entry.productLabel
                                          ? effectiveProduct
                                          : undefined,
                                      offerPrice: effectivePrice,
                                      note: buildPlannedShoppingNote(entry),
                                      plannedBuyDate: entry.plannedBuyDate,
                                      plannedBuyLabel: entry.plannedBuyLabel,
                                    });
                                    markDayAdded(`plan-item-${entry.key}`);
                                  }}
                                  title={
                                    similarMatchItem
                                      ? `Ähnlicher Artikel auf der Liste („${similarMatchItem.item}“) — „${effectiveProduct}“ trotzdem direkt hinzufügen`
                                      : `„${effectiveProduct}“ sofort auf deine Einkaufsliste setzen`
                                  }
                                  className={`h-7 px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors duration-150 ${
                                    addedDayKeys[`plan-item-${entry.key}`]
                                      ? 'bg-[#6EC494]/15 border-[#6EC494]/50 text-[#6EC494]'
                                      : 'bg-[#241B28] border-[#F5EFF3]/12 hover:border-[#6EC494]/60 text-[#CFC1CB] hover:text-[#6EC494]'
                                  }`}
                                >
                                  {addedDayKeys[`plan-item-${entry.key}`] ? 'Hinzugefügt ✓' : '+ Liste'}
                                </button>
                              )}

                              <div className="relative">
                                <button
                                  type="button"
                                  aria-label={`Weitere Aktionen für ${effectiveProduct}`}
                                  aria-expanded={isOtherOpen}
                                  onClick={() => {
                                    setOpenOtherMenuKey(isOtherOpen ? null : entry.key);
                                    if (offerPickerKey && offerPickerKey !== entry.key) setOfferPickerKey(null);
                                  }}
                                  className={`h-7 w-7 rounded-md border inline-flex items-center justify-center cursor-pointer ${
                                    stagedAct ||
                                    effectiveFav ||
                                    stagedWatchItems[entry.key] ||
                                    activeOverride
                                      ? 'bg-[#6D214F]/35 border-[#C94B82]/60 text-[#F5EFF3]'
                                      : 'bg-[#241B28] border-[#F5EFF3]/12 hover:border-[#F5EFF3]/30 text-[#CFC1CB] hover:text-[#F5EFF3]'
                                  }`}
                                >
                                  <MoreHorizontal className="w-3.5 h-3.5" />
                                </button>

                                {isOtherOpen && (
                                  <div className="absolute right-0 mt-1 w-60 rounded-lg bg-[#18121B] border border-[#F5EFF3]/15 shadow-xl z-30 py-1 text-left">
                                    <button
                                      type="button"
                                      onClick={() => toggleRowAction(entry.key, 'skip_once')}
                                      className="w-full px-3 py-1.5 text-[11px] text-[#CFC1CB] hover:bg-[#241B28] hover:text-[#E4B45C] flex items-center justify-between cursor-pointer"
                                    >
                                      <span>Diesmal überspringen</span>
                                      {stagedAct === 'skip_once' && <Check className="w-3 h-3 text-[#E4B45C]" />}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => toggleRowAction(entry.key, 'exclude_always')}
                                      className="w-full px-3 py-1.5 text-[11px] text-[#CFC1CB] hover:bg-[#241B28] hover:text-[#E66A6A] flex items-center justify-between cursor-pointer"
                                    >
                                      <span className="inline-flex items-center gap-1.5">
                                        <Ban className="w-3 h-3 text-[#E66A6A]" />
                                        Immer ausschließen
                                      </span>
                                      {stagedAct === 'exclude_always' && <Check className="w-3 h-3 text-[#E66A6A]" />}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setStagedFavorites((prev) => {
                                          if (prev[entry.key]) {
                                            const next = { ...prev };
                                            delete next[entry.key];
                                            return next;
                                          }
                                          return { ...prev, [entry.key]: entry.name };
                                        });
                                        setOpenOtherMenuKey(null);
                                      }}
                                      className="w-full px-3 py-1.5 text-[11px] text-[#CFC1CB] hover:bg-[#241B28] hover:text-[#DE6B9C] flex items-center justify-between cursor-pointer"
                                    >
                                      <span className="inline-flex items-center gap-1.5">
                                        <Heart className={`w-3 h-3 text-[#DE6B9C] ${effectiveFav ? 'fill-current' : ''}`} />
                                        {effectiveFav ? 'Favorit entfernen' : 'Als Favorit merken'}
                                      </span>
                                      {effectiveFav && <Check className="w-3 h-3 text-[#DE6B9C]" />}
                                    </button>
                                    <div className="my-1 border-t border-[#F5EFF3]/[0.08]" />
                                    <button
                                      type="button"
                                      onClick={() => toggleRowAction(entry.key, 'have')}
                                      className="w-full px-3 py-1.5 text-[11px] text-[#CFC1CB] hover:bg-[#241B28] hover:text-[#6EC494] flex items-center justify-between cursor-pointer"
                                    >
                                      <span>Habe ich schon → Vorrat</span>
                                      {stagedAct === 'have' && <Check className="w-3 h-3 text-[#6EC494]" />}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => toggleRowAction(entry.key, 'snooze')}
                                      className="w-full px-3 py-1.5 text-[11px] text-[#CFC1CB] hover:bg-[#241B28] hover:text-[#E4B45C] flex items-center justify-between cursor-pointer"
                                    >
                                      <span>Für diesen Plan pausieren</span>
                                      {stagedAct === 'snooze' && <Check className="w-3 h-3 text-[#E4B45C]" />}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setStagedWatchItems((prev) => {
                                          if (prev[entry.key]) {
                                            const next = { ...prev };
                                            delete next[entry.key];
                                            return next;
                                          }
                                          return { ...prev, [entry.key]: entry };
                                        });
                                        setOpenOtherMenuKey(null);
                                      }}
                                      className="w-full px-3 py-1.5 text-[11px] text-[#CFC1CB] hover:bg-[#241B28] hover:text-[#DE6B9C] flex items-center justify-between cursor-pointer"
                                    >
                                      <span>Als Vorrats-Wache merken</span>
                                      {stagedWatchItems[entry.key] && <Check className="w-3 h-3 text-[#DE6B9C]" />}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOfferPickerKey(isOfferPickerOpen ? null : entry.key);
                                        setOpenOtherMenuKey(null);
                                      }}
                                      className="w-full px-3 py-1.5 text-[11px] text-[#CFC1CB] hover:bg-[#241B28] hover:text-[#F5EFF3] flex items-center justify-between cursor-pointer"
                                    >
                                      <span>Anderes Angebot wählen</span>
                                      <ArrowRightLeft className="w-3 h-3 text-[#6EC494]" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>

                          {isOfferPickerOpen && (
                            <div className="rounded-lg bg-[#140F17] border border-[#F5EFF3]/12 p-2.5 space-y-1.5">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-semibold text-[#F5EFF3]">
                                  Passende Angebote für „{entry.name}“
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setOfferPickerKey(null)}
                                  className="text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
                                >
                                  Schließen
                                </button>
                              </div>
                              {rankedCandidates.length === 0 ? (
                                <p className="text-[11px] text-[#A896A3]">
                                  Aktuell keine weiteren passenden Prospekt-Angebote gefunden.
                                </p>
                              ) : (
                                <div className="flex flex-wrap gap-1.5">
                                  {rankedCandidates.map((cand) => {
                                    const cleanedCandProd = cleanOfferDisplayName(cand.offer.product);
                                    const chosen =
                                      effectiveStore === cand.offer.store &&
                                      effectiveProduct === cleanedCandProd;
                                    return (
                                      <button
                                        key={cand.offer.id}
                                        type="button"
                                        onClick={() => {
                                          setStagedOfferOverrides((prev) => ({
                                            ...prev,
                                            [entry.key]: {
                                              store: cand.offer.store,
                                              productLabel: cleanedCandProd,
                                              priceEur: cand.offer.price,
                                              isOffer: true,
                                            },
                                          }));
                                          setOfferPickerKey(null);
                                        }}
                                        className={`px-2.5 py-1 rounded-md border text-[11px] cursor-pointer ${
                                          chosen
                                            ? 'bg-[#6EC494]/20 border-[#6EC494]/60 text-[#6EC494]'
                                            : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB] hover:border-[#6EC494]/50'
                                        }`}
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
                  <div className="pt-2 border-t border-[#F5EFF3]/[0.08] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#A896A3]">
                    <span>
                      {skippedKeys.length} Artikel für diesen Plan übersprungen (mit 0,00 € berücksichtigt).
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onApplyPlannedShoppingUpdates({
                          actions: {},
                          unskipKeys: skippedKeys,
                          reworkPlan: false,
                        })
                      }
                      className="text-[#DE6B9C] hover:underline cursor-pointer"
                    >
                      Übersprungene wieder einblenden
                    </button>
                  </div>
                )}
              </div>
              </>
            );
          })()}

          {(liveStapleAdvisories.length > 0 || onAddStapleRule) && (() => {
            const matchesWatchFilter = (adv: (typeof liveStapleAdvisories)[number]) => {
              const g = adv.group ?? inferStapleGroup(adv.name, adv.category);
              if (stapleWatchFilter === 'kueche') return g === 'kueche';
              if (stapleWatchFilter === 'household') return g !== 'kueche';
              if (stapleWatchFilter === 'liked') return Boolean(adv.liked);
              return true;
            };
            const filteredAdvisories = liveStapleAdvisories.filter(matchesWatchFilter);
            const waitingItems = filteredAdvisories.filter((a) => a.status === 'waiting_for_offer');
            const offerItems = filteredAdvisories.filter((a) => a.status === 'buy_offer_now');
            const stockedItems = filteredAdvisories.filter((a) => a.status === 'stocked');
            const isOnShoppingList = (name: string, variant?: string) =>
              shoppingList.some((s) => {
                if (s.checked) return false;
                return (
                  matchesWithSynonyms(name, s.item) ||
                  matchesWithSynonyms(name, s.baseItem) ||
                  (variant ? matchesWithSynonyms(variant, s.item) : false)
                );
              });
            const categoryForGroup = (g: StapleGroup): InventoryCategory => {
              if (g === 'haarpflege_bad') return 'Haushalt & Drogerie';
              if (g === 'reinigung_papier') return 'Küche & Non-Food';
              return 'Trocken & Konserven';
            };
            const quickTemplates = MODULAR_NECESSITY_MODULES.flatMap((m) => [...m.items]).filter((tpl) =>
              ['toilettenpapier', 'shampoo', 'duschgel', 'waschmittel', 'spueltaps', 'olivenoel', 'kaffee'].includes(
                tpl.key
              )
            );
            return (
              <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-[#F5EFF3]">
                      Vorrats- &amp; Haushalts-Wache
                    </h2>
                    <p className="text-xs text-[#A896A3] mt-0.5">
                      Küche, Bad, Haarpflege &amp; Haushalt: Angebotsartikel warten auf echte Rabatte, Pflichtartikel werden direkt nachgekauft.
                    </p>
                  </div>
                  {onAddStapleRule && (
                    <button
                      type="button"
                      onClick={() => setShowAddStaple((v) => !v)}
                      className="h-8 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#DE6B9C]" />
                      Produkt / Favorit merken
                    </button>
                  )}
                </div>

                {liveStapleAdvisories.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {(
                      [
                        ['all', `Alle (${liveStapleAdvisories.length})`],
                        [
                          'kueche',
                          `Küche (${liveStapleAdvisories.filter((a) => (a.group ?? inferStapleGroup(a.name, a.category)) === 'kueche').length})`,
                        ],
                        [
                          'household',
                          `Haushalt & Haare (${liveStapleAdvisories.filter((a) => (a.group ?? inferStapleGroup(a.name, a.category)) !== 'kueche').length})`,
                        ],
                        [
                          'liked',
                          `Favoriten (${liveStapleAdvisories.filter((a) => a.liked).length})`,
                        ],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setStapleWatchFilter(key)}
                        className={`h-7 px-2.5 rounded-md border transition-colors cursor-pointer tabular-nums ${
                          stapleWatchFilter === key
                            ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                            : 'bg-[#18121B] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                {showAddStaple && onAddStapleRule && (
                  <div className="pt-2.5 border-t border-[#F5EFF3]/[0.08] space-y-2.5">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const clean = stapleNameInput.trim();
                        if (!clean) return;
                        onAddStapleRule({
                          name: clean,
                          minQuantity: 1,
                          defaultAmount: stapleAmountInput.trim() || '1 Packung',
                          category: categoryForGroup(stapleGroupInput),
                          preferredStore: storeOptions[0] ?? 'Aldi Süd',
                          enabled: true,
                          group: stapleGroupInput,
                          liked: stapleLikedInput,
                          preferredVariant: stapleVariantInput.trim() || undefined,
                          buyStrategy: stapleStrategyInput,
                        });
                        setStapleNameInput('');
                        setStapleVariantInput('');
                        setShowAddStaple(false);
                      }}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-1.5"
                    >
                      <input
                        type="text"
                        value={stapleNameInput}
                        onChange={(e) => setStapleNameInput(e.target.value)}
                        placeholder="z. B. Toilettenpapier, Shampoo, Haargel, Olivenöl …"
                        className="sm:col-span-4 h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] placeholder:text-[#A896A3]"
                      />
                      <select
                        aria-label="Bereich"
                        value={stapleGroupInput}
                        onChange={(e) => setStapleGroupInput(e.target.value as StapleGroup)}
                        className="sm:col-span-2 h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                      >
                        {STAPLE_GROUP_META.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.shortLabel}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={stapleVariantInput}
                        onChange={(e) => setStapleVariantInput(e.target.value)}
                        placeholder="Lieblingssorte (opt.)"
                        className="sm:col-span-2 h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] placeholder:text-[#A896A3]"
                      />
                      <input
                        type="text"
                        value={stapleAmountInput}
                        onChange={(e) => setStapleAmountInput(e.target.value)}
                        placeholder="Menge"
                        className="sm:col-span-1 h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                      />
                      <select
                        aria-label="Einkaufsstrategie"
                        value={stapleStrategyInput}
                        onChange={(e) => setStapleStrategyInput(e.target.value as StapleBuyStrategy)}
                        className="sm:col-span-2 h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                      >
                        <option value="only_offer">Auf Angebot warten</option>
                        <option value="always_when_low">Sofort wenn leer</option>
                      </select>
                      <div className="sm:col-span-1 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setStapleLikedInput((v) => !v)}
                          aria-pressed={stapleLikedInput}
                          title="Als gemochten Favoriten markieren"
                          className={`h-8 w-8 rounded-md border inline-flex items-center justify-center shrink-0 cursor-pointer ${
                            stapleLikedInput
                              ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                              : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#A896A3]'
                          }`}
                        >
                          <Heart className={`w-3.5 h-3.5 ${stapleLikedInput ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          type="submit"
                          className="flex-1 h-8 px-2.5 rounded-md bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] cursor-pointer"
                        >
                          OK
                        </button>
                      </div>
                    </form>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-[#A896A3] mr-1">Schnellbausteine:</span>
                      {quickTemplates.map((tpl) => {
                        const exists = stapleRules.some((r) => matchesWithSynonyms(r.name, tpl.name));
                        return (
                          <button
                            key={tpl.key}
                            type="button"
                            disabled={exists}
                            onClick={() => {
                              onAddStapleRule({
                                name: tpl.name,
                                minQuantity: tpl.minQuantity,
                                defaultAmount: tpl.defaultAmount,
                                category: tpl.category,
                                preferredStore: tpl.preferredStore,
                                enabled: true,
                                group: tpl.group,
                                buyStrategy: tpl.buyStrategy,
                                liked: true,
                              });
                            }}
                            className={`h-6 px-2 rounded border transition-colors ${
                              exists
                                ? 'bg-[#18121B] border-[#6EC494]/35 text-[#6EC494]'
                                : 'bg-[#241B28] border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer'
                            }`}
                          >
                            {exists ? `✓ ${tpl.name}` : `+ ${tpl.name}`}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {(offerItems.length > 0 || waitingItems.length > 0) && (
                  <ul className="divide-y divide-[#F5EFF3]/[0.08] border-t border-[#F5EFF3]/[0.08]">
                    {offerItems.map((adv) => {
                      const listed = isOnShoppingList(adv.name, adv.preferredVariant);
                      const targetStore =
                        adv.offerMatch?.store || adv.preferredStore || storeOptions[0] || 'Beliebig';
                      const itemTitle =
                        adv.preferredVariant &&
                        !adv.preferredVariant.toLowerCase().includes(adv.name.toLowerCase())
                          ? `${adv.name} (${adv.preferredVariant})`
                          : adv.preferredVariant || adv.name;
                      const groupLabel =
                        STAPLE_GROUP_META.find(
                          (m) => m.id === (adv.group ?? inferStapleGroup(adv.name, adv.category))
                        )?.shortLabel ?? 'Vorrat';
                      return (
                        <li
                          key={adv.ruleId}
                          className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2 tabular-nums">
                              {adv.liked && <Heart className="w-3.5 h-3.5 text-[#F092BA] fill-current shrink-0" />}
                              <span className="font-semibold text-[#F5EFF3]">{adv.name}</span>
                              {adv.preferredVariant && adv.preferredVariant !== adv.name && (
                                <span className="text-[#CFC1CB]">({adv.preferredVariant})</span>
                              )}
                              <span className="text-[#6EC494] font-medium">
                                {adv.buyStrategy === 'always_when_low' && !adv.offerMatch
                                  ? 'Sofort nachkaufen'
                                  : 'Jetzt günstig im Angebot'}
                              </span>
                              <span className="text-[#A896A3]">
                                {groupLabel} · Vorrat {adv.currentQuantity}/{adv.minQuantity} · {adv.defaultAmount}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#CFC1CB]">{adv.reason}</p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {onUpdateStapleRules && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateStapleRules(
                                    stapleRules.map((r) =>
                                      r.id === adv.ruleId ? { ...r, liked: !r.liked } : r
                                    )
                                  )
                                }
                                title="Favorit umschalten"
                                aria-label={`Favorit für ${adv.name} umschalten`}
                                className={`h-8 w-8 rounded-md border inline-flex items-center justify-center cursor-pointer ${
                                  adv.liked
                                    ? 'bg-[#241B28] border-[#C94B82]/50 text-[#F092BA]'
                                    : 'bg-[#18121B] border-[#F5EFF3]/10 text-[#A896A3] hover:text-[#F092BA]'
                                }`}
                              >
                                <Heart className={`w-3.5 h-3.5 ${adv.liked ? 'fill-current' : ''}`} />
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={listed}
                              onClick={() => {
                                onAddShoppingItem(
                                  `${itemTitle}${adv.offerMatch?.unit ? ` (${adv.offerMatch.unit})` : ''}`,
                                  targetStore,
                                  {
                                    category: adv.category,
                                    offerPrice: adv.offerMatch?.price,
                                    priority: adv.buyStrategy === 'always_when_low' ? 'hoch' : 'normal',
                                    note: adv.offerMatch
                                      ? `Grundvorrat-Angebot (${adv.offerMatch.discountPct ? `−${adv.offerMatch.discountPct}%` : 'Aktion'})`
                                      : 'Notwendiger Hausbedarf (sofort nachkaufen)',
                                  }
                                );
                                markDayAdded(`staple-${adv.ruleId}`);
                              }}
                              className={`h-8 px-2.5 rounded-md border text-xs font-medium inline-flex items-center gap-1 shrink-0 ${
                                listed || addedDayKeys[`staple-${adv.ruleId}`]
                                  ? 'bg-[#18121B] border-[#6EC494]/35 text-[#6EC494]'
                                  : 'bg-[#241B28] border-[#6EC494]/45 hover:bg-[#6EC494]/15 text-[#6EC494] cursor-pointer'
                              }`}
                            >
                              <ShoppingCart className="w-3 h-3" />
                              {listed || addedDayKeys[`staple-${adv.ruleId}`]
                                ? 'Auf Liste ✓'
                                : adv.offerMatch
                                  ? '+ Angebot auf Liste'
                                  : '+ Sofort auf Liste'}
                            </button>
                          </div>
                        </li>
                      );
                    })}

                    {waitingItems.map((adv) => {
                      const listed = isOnShoppingList(adv.name, adv.preferredVariant);
                      const fallbackStore =
                        adv.offerMatch?.store || adv.preferredStore || storeOptions[0] || 'Beliebig';
                      const itemTitle =
                        adv.preferredVariant &&
                        !adv.preferredVariant.toLowerCase().includes(adv.name.toLowerCase())
                          ? `${adv.name} (${adv.preferredVariant})`
                          : adv.preferredVariant || adv.name;
                      const groupLabel =
                        STAPLE_GROUP_META.find(
                          (m) => m.id === (adv.group ?? inferStapleGroup(adv.name, adv.category))
                        )?.shortLabel ?? 'Vorrat';
                      return (
                        <li
                          key={adv.ruleId}
                          className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2 tabular-nums">
                              {adv.liked && <Heart className="w-3.5 h-3.5 text-[#F092BA] fill-current shrink-0" />}
                              <span className="font-semibold text-[#F5EFF3]">{adv.name}</span>
                              {adv.preferredVariant && adv.preferredVariant !== adv.name && (
                                <span className="text-[#CFC1CB]">({adv.preferredVariant})</span>
                              )}
                              <span className="text-[#E4B45C] font-medium">
                                Wartet auf Angebot
                              </span>
                              <span className="text-[#A896A3]">
                                {groupLabel} · Vorrat {adv.currentQuantity}/{adv.minQuantity} · {adv.defaultAmount}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#CFC1CB]">{adv.reason}</p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {onUpdateStapleRules && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateStapleRules(
                                    stapleRules.map((r) =>
                                      r.id === adv.ruleId ? { ...r, liked: !r.liked } : r
                                    )
                                  )
                                }
                                title="Favorit umschalten"
                                aria-label={`Favorit für ${adv.name} umschalten`}
                                className={`h-8 w-8 rounded-md border inline-flex items-center justify-center cursor-pointer ${
                                  adv.liked
                                    ? 'bg-[#241B28] border-[#C94B82]/50 text-[#F092BA]'
                                    : 'bg-[#18121B] border-[#F5EFF3]/10 text-[#A896A3] hover:text-[#F092BA]'
                                }`}
                              >
                                <Heart className={`w-3.5 h-3.5 ${adv.liked ? 'fill-current' : ''}`} />
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={listed}
                              onClick={() => {
                                onAddShoppingItem(itemTitle, fallbackStore, {
                                  category: adv.category,
                                  priority: 'normal',
                                  note: 'Stammartikel (manuell statt auf Angebot zu warten)',
                                });
                                markDayAdded(`staple-${adv.ruleId}`);
                              }}
                              className={`h-8 px-2.5 rounded-md border text-xs font-medium inline-flex items-center gap-1 shrink-0 ${
                                listed || addedDayKeys[`staple-${adv.ruleId}`]
                                  ? 'bg-[#18121B] border-[#6EC494]/35 text-[#6EC494]'
                                  : 'bg-[#241B28] border-[#F5EFF3]/15 hover:border-[#E4B45C]/60 text-[#F5EFF3] cursor-pointer'
                              }`}
                            >
                              <Plus className="w-3 h-3 text-[#E4B45C]" />
                              {listed || addedDayKeys[`staple-${adv.ruleId}`]
                                ? 'Auf Liste ✓'
                                : 'Trotzdem auf Liste'}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {stockedItems.length > 0 && (
                  <p className="text-[11px] text-[#A896A3] pt-1 border-t border-[#F5EFF3]/[0.06] tabular-nums">
                    <span className="text-[#6EC494] font-medium">Vorrätig: </span>
                    {stockedItems
                      .map((a) => `${a.liked ? '♥ ' : ''}${a.name} (${a.currentQuantity}/${a.minQuantity})`)
                      .join(' · ')}
                  </p>
                )}
              </div>
            );
          })()}
        </section>
      )}

      {activeSubTab === 'week' && (
        <section id="plan-days-section" className={isFocusConnected ? 'mt-0! space-y-3 scroll-mt-4' : 'space-y-4 scroll-mt-4'}>
          {swapSource && (
            <div className="sticky top-2 z-20 rounded-xl bg-[#6D214F] border border-[#F092BA]/60 px-4 py-2.5 flex items-center justify-between gap-3 text-xs shadow-lg">
              <div className="min-w-0">
                <p className="font-semibold text-white truncate">
                  ⇄ Tauschen: „{swapSource.title}“ ({swapSource.dayLabel})
                </p>
                <p className="text-[11px] text-[#F5EFF3]/85">
                  Klicke bei einem anderen Gericht auf „Hier tauschen“, um beide Tage zu tauschen.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSwapSource(null)}
                className="h-8 px-3 rounded-lg bg-black/25 text-xs font-semibold text-white shrink-0 cursor-pointer"
              >
                Abbrechen
              </button>
            </div>
          )}

          {(hasAnyPlannedMeals || showEmptyDays) && (
            <>

          <div className="space-y-4">
            {displayedDays.map(({ day, origIdx }) => {
              const cal = calendarByDate.get(day.dateIso);
              const calMeta = cal ? getDayModeMeta(cal.dayMode) : null;
              const dayTrip = shoppingTripByDate.get(day.dateIso);
              const conflicts = mealMatchesExclusion(day, activeExclusions);
              const activeMenuForDay = openTokenMenu?.dateIso === day.dateIso ? openTokenMenu.label : null;
              const resolvedSchedule =
                day.scheduleType ?? resolveDayScheduleType(day.dateIso, preferences?.workSchedule, cal?.dayScheduleType);
              const awayMode =
                preferences?.workSchedule?.dateAwayModes?.[day.dateIso] ??
                (cal?.dayMode === 'eating_out'
                  ? 'eating_out'
                  : cal?.skipStorageConsumption || cal?.dayMode === 'away'
                    ? 'away'
                    : null);
              const isNoCookDay = Boolean(awayMode || cal?.skipStorageConsumption);
              const effectiveModeSelect: DayScheduleType | 'away' | 'eating_out' = awayMode ?? resolvedSchedule;
              const explicitDateServings = preferences?.workSchedule?.dateServings?.[day.dateIso];
              const explicitCalServings =
                cal && (cal.dayMode === 'guests' || cal.dayMode === 'batch') && cal.servings > 1
                  ? cal.servings
                  : undefined;
              const effectiveServings = Math.max(
                1,
                explicitDateServings ||
                  explicitCalServings ||
                  day.servings ||
                  defaultHouseholdServings
              );
              const hasCustomServings = effectiveServings !== defaultHouseholdServings;
              const savedQuickSlot = quickSlotByDay[day.dateIso];
              const targetQuickSlotId =
                savedQuickSlot && activeMealSlots.some((s) => s.id === savedQuickSlot)
                  ? savedQuickSlot
                  : (activeMealSlots[0]?.id ?? 'breakfast');

              const renderIngredientTokens = (items: string[], tone: string, prefix: string) => (
                <p className={`text-xs ${tone} mt-0.5 leading-relaxed`}>
                  <span>{prefix}: </span>
                  {items.map((ing, idx) => (
                    <React.Fragment key={`${prefix}-${ing}-${idx}`}>
                      {idx > 0 && <span className="opacity-60">, </span>}
                      {onAddExclusion ? (
                        <button
                          type="button"
                          onClick={() =>
                            setOpenTokenMenu(
                              activeMenuForDay === ing ? null : { dateIso: day.dateIso, label: ing }
                            )
                          }
                          title={`„${ing}“ aus dem Plan nehmen`}
                          className="inline hover:underline decoration-dotted underline-offset-2 cursor-pointer"
                        >
                          {ing}
                        </button>
                      ) : (
                        <span>{ing}</span>
                      )}
                    </React.Fragment>
                  ))}
                </p>
              );

              const hasSlots = Array.isArray(day.slots) && day.slots.length > 0;
              const resolvedDisabledSlotIds = resolveDayDisabledSlotIds(
                day.dateIso,
                preferences?.workSchedule,
                cal,
                day.disabledSlotIds
              );
              const disabledSlotSet = new Set(resolvedDisabledSlotIds);
              const slotConfigPool = (
                displayMealPlan.slotConfigs && displayMealPlan.slotConfigs.length > 0
                  ? displayMealPlan.slotConfigs
                  : activeMealSlots
              ).filter((s) => s.enabled);

              const isTodayDay = day.dateIso === todayIso;
              const dayLock = getDayLockState(day, displayMealPlan, todayIso, {
                unlockActivePlan,
                unlockedPastDates,
              });
              const isPastLocked = dayLock.locked && dayLock.reason === 'past';
              const isActiveLocked = dayLock.locked && dayLock.reason === 'active_confirmed';
              const dayPlanStatus = resolveDayPlanStatus(day, displayMealPlan);
              const isDraftDay = dayPlanStatus === 'draft';
              return (
                <div
                  key={`${day.dateIso}-${origIdx}`}
                  id={`plan-day-${day.dateIso}`}
                  className={`bg-[#1D1620] border overflow-hidden transition-colors ${
                    isFocusConnected
                      ? 'rounded-b-xl rounded-t-none border-t-2 border-t-[#DE6B9C]/75 border-[#C94B82]/35'
                      : highlightedDayIso === day.dateIso
                        ? 'rounded-xl border-[#C94B82]'
                        : conflicts.length > 0
                          ? 'rounded-xl border-amber-500/45 bg-amber-500/[0.04]'
                          : 'rounded-xl border-[#F5EFF3]/10'
                  } ${isPastLocked ? 'opacity-85' : ''}`}
                >
                  {/* Day Header Band */}
                  <div
                    className={`border-b border-[#F5EFF3]/[0.08] px-4 sm:px-5 py-3.5 flex flex-wrap items-start justify-between gap-3 ${
                      isFocusConnected
                        ? 'bg-gradient-to-r from-[#2B1928] to-[#1D1520] border-l-4 border-l-[#DE6B9C]'
                        : 'bg-[#18121B]'
                    }`}
                  >
                    <div className="min-w-0 space-y-2">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 tabular-nums">
                        <h3 className="text-xl font-serif font-semibold text-white tracking-tight">
                          {day.day}, {day.dateIso.slice(8, 10)}.{day.dateIso.slice(5, 7)}.
                        </h3>
                        {isTodayDay && (
                          <span className="text-xs font-semibold text-[#F092BA]">Heute</span>
                        )}
                        {isPastLocked && (
                          <span className="inline-flex items-center gap-1 text-xs text-[#A896A3]">
                            <Lock className="w-3 h-3" />
                            Vergangen
                          </span>
                        )}
                        {isActiveLocked && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#6EC494]">
                            <Lock className="w-3 h-3" />
                            Aktiv · Gesperrt
                          </span>
                        )}
                        {isDraftDay && (
                          <span className="text-xs font-medium text-[#E4B45C]">
                            Entwurf
                          </span>
                        )}
                        {isMultiWeek && (
                          <span className="text-xs text-[#A896A3]">
                            · Woche {Math.floor(origIdx / 7) + 1}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#A896A3] tabular-nums">
                        {!dayLock.locked && onUpdateDaySchedule ? (
                          <select
                            aria-label={`Tagesrhythmus für ${day.day} ${day.dateIso}`}
                            value={effectiveModeSelect}
                            onChange={(e) =>
                              onUpdateDaySchedule(
                                origIdx,
                                e.target.value as DayScheduleType | 'away' | 'eating_out',
                                true
                              )
                            }
                            className={`h-7 rounded-md border px-2 text-[11px] font-medium cursor-pointer ${
                              isNoCookDay
                                ? 'bg-[#2A1922] border-amber-400/40 text-amber-200'
                                : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                            }`}
                          >
                            <option value="workday">Arbeitstag</option>
                            <option value="homeoffice">Homeoffice</option>
                            <option value="flexible_focus">Viel Zeit / Fokus</option>
                            <option value="shift_busy">Schicht / Wenig Zeit</option>
                            <option value="free">Frei / Wochenende</option>
                            <option value="eating_out">Auswärts essen</option>
                            <option value="away">Abwesend / Kein Kochen</option>
                          </select>
                        ) : (
                          <span className="text-[11px] text-[#CFC1CB]">
                            {DAY_SCHEDULE_LABELS[resolvedSchedule]?.label ?? 'Arbeitstag'}
                          </span>
                        )}

                        {!isNoCookDay && (
                          !dayLock.locked && onUpdateDayServings ? (
                            <div className="inline-flex items-center gap-1.5">
                              <div
                                title={
                                  hasCustomServings
                                    ? `Abweichend vom Standard (${defaultHouseholdServings} P.)`
                                    : `Standard (${defaultHouseholdServings} P.)`
                                }
                                className={`inline-flex items-center rounded-md border h-7 ${
                                  hasCustomServings
                                    ? 'bg-[#2A1922] border-[#C94B82]/45'
                                    : 'bg-[#241B28] border-[#F5EFF3]/12'
                                }`}
                              >
                                <button
                                  type="button"
                                  aria-label={`Portionen für ${day.day} verringern`}
                                  onClick={() => onUpdateDayServings(origIdx, Math.max(1, effectiveServings - 1))}
                                  className="h-full px-1.5 text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <span className="px-1.5 text-[11px] font-medium text-[#F5EFF3] tabular-nums whitespace-nowrap">
                                  {effectiveServings} P.
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Portionen für ${day.day} erhöhen`}
                                  onClick={() => onUpdateDayServings(origIdx, Math.min(12, effectiveServings + 1))}
                                  className="h-full px-1.5 text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>
                              {hasCustomServings && (
                                <button
                                  type="button"
                                  onClick={() => onUpdateDayServings(origIdx, defaultHouseholdServings)}
                                  title={`Auf Standard (${defaultHouseholdServings} P.) zurücksetzen`}
                                  className="text-[11px] font-medium text-[#DE6B9C] hover:underline whitespace-nowrap cursor-pointer tabular-nums"
                                >
                                  ↺ {defaultHouseholdServings} P.
                                </button>
                              )}
                            </div>
                          ) : (
                            <span>· {effectiveServings} P.</span>
                          )
                        )}

                        {dayTrip && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTripFilter(dayTrip.id);
                              setActiveSubTab('preview');
                            }}
                            title={`Einkaufstour für ${dayTrip.dayLabel} öffnen (${dayTrip.itemKeys.length} Artikel für die nächsten Tage)`}
                            className="inline-flex items-center gap-1 rounded-md border border-[#C94B82]/45 bg-[#2A1922] hover:bg-[#3A202F] px-2 py-0.5 text-[11px] font-medium text-[#F092BA] whitespace-nowrap cursor-pointer"
                          >
                            <ShoppingCart className="w-3 h-3" />
                            Tour {dayTrip.dayLabel} ({dayTrip.itemKeys.length} Art.
                            {dayTrip.stores.length > 0 ? ` · ${dayTrip.stores.slice(0, 2).join(', ')}` : ''})
                          </button>
                        )}
                        {cal && cal.dayMode !== 'normal' && calMeta && !isNoCookDay && (
                          <span className={`font-medium ${calMeta.toneClass}`}>· {calMeta.shortLabel}</span>
                        )}
                        {vis.showCost && day.estimatedCostEur > 0 && (
                          <span className="text-[#6EC494] font-semibold">· {formatEur(day.estimatedCostEur)}</span>
                        )}
                      </div>

                      {day.dailyNutrientSummary && hasSlots && (
                        <p className="text-xs text-[#6EC494] flex flex-wrap items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 shrink-0" />
                          <span>{day.dailyNutrientSummary.summaryText}</span>
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {isPastLocked && (
                        <button
                          type="button"
                          onClick={() =>
                            setUnlockedPastDates((prev) => {
                              const next = new Set(prev);
                              next.add(day.dateIso);
                              return next;
                            })
                          }
                          className="h-8 px-2.5 rounded-lg border border-[#F5EFF3]/15 bg-[#241B28] hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Unlock className="w-3.5 h-3.5 text-[#DE6B9C]" />
                          Bearbeiten
                        </button>
                      )}
                      {!dayLock.locked && onCopyDayOrSlot && hasSlots && displayMealPlan.days.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setCopyTarget((cur) =>
                              cur?.dayIndex === origIdx && !cur.slotId
                                ? null
                                : { dayIndex: origIdx, label: day.day }
                            )
                          }
                          title="Mahlzeiten dieses Tages auf einen anderen Tag übernehmen (optional als 0-€-Batch-Rest)"
                          className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                            copyTarget?.dayIndex === origIdx && !copyTarget.slotId
                              ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                              : 'bg-[#241B28] border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3]'
                          }`}
                        >
                          <Copy className="w-3.5 h-3.5" />
                          Auf Tag kopieren
                        </button>
                      )}
                      {!dayLock.locked && onAddQuickMealToDay && !isNoCookDay && (
                        <button
                          type="button"
                          onClick={() =>
                            setOpenQuickAddDay((cur) => (cur === day.dateIso ? null : day.dateIso))
                          }
                          title="Manuell eine eigene Mahlzeit für diesen Tag hinzufügen"
                          className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                            openQuickAddDay === day.dateIso
                              ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                              : 'bg-[#241B28] border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3]'
                          }`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Mahlzeit
                        </button>
                      )}
                      {!isPastLocked && day.buyItems.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const targetStore =
                              day.storeHint && day.storeHint !== 'Vorrat'
                                ? day.storeHint.split(' / ')[0]
                                : (storeOptions[0] ?? 'Beliebig');
                            const allPlanBuys = displayMealPlan.plannedShoppingList ?? [];
                            for (const buyItem of day.buyItems) {
                              const buyCanon = canonicalBuyKey(buyItem);
                              const matchedPlanBuy =
                                allPlanBuys.find(
                                  (p) =>
                                    (p.key === buyCanon ||
                                      matchesWithSynonyms(buyItem, p.name) ||
                                      (p.productLabel ? matchesWithSynonyms(buyItem, p.productLabel) : false)) &&
                                    p.usages?.some((u) => u.dateIso === day.dateIso)
                                ) ??
                                plannedBuyByKey.get(buyCanon) ??
                                allPlanBuys.find(
                                  (p) =>
                                    matchesWithSynonyms(buyItem, p.name) ||
                                    (p.productLabel ? matchesWithSynonyms(buyItem, p.productLabel) : false)
                                );
                              onAddShoppingItem(buyItem, matchedPlanBuy?.store || targetStore, {
                                note: `${day.day}: ${day.mealTitle}`,
                                plannedBuyDate: matchedPlanBuy?.plannedBuyDate ?? dayTrip?.dateIso,
                                plannedBuyLabel:
                                  matchedPlanBuy?.plannedBuyLabel ??
                                  (dayTrip ? `Einkauf ${dayTrip.dayLabel}` : undefined),
                              });
                            }
                            markDayAdded(`day-${day.dateIso}`);
                          }}
                          title={`Fehlende Zutaten für ${day.day} auf die Einkaufsliste setzen`}
                          className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#7DD3FC]/35 hover:border-[#7DD3FC]/70 text-xs font-medium text-[#7DD3FC] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors tabular-nums"
                        >
                          <ShoppingCart className="w-3.5 h-3.5" />
                          {addedDayKeys[`day-${day.dateIso}`]
                            ? 'Liste ✓'
                            : `+ Einkauf (${day.buyItems.length})`}
                        </button>
                      )}
                      {!dayLock.locked && (
                        <button
                          type="button"
                          onClick={() => onReplanDay(origIdx, day.mealTitle)}
                          title="Ersetzt die Gerichte dieses Tages durch neue Alternativen innerhalb deines Wochenbudgets"
                          className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                            conflicts.length > 0
                              ? 'bg-[#C94B82] border-[#C94B82] text-[#F5EFF3] font-semibold hover:bg-[#d65a90]'
                              : 'bg-[#241B28] border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3]'
                          }`}
                        >
                          <RefreshCw className="w-3.5 h-3.5 text-[#DE6B9C]" />
                          {conflicts.length > 0 ? 'Ersetzen' : day.mealTitle ? 'Tag neu planen' : 'Vorschlag'}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="px-4 sm:px-5 pb-4 pt-3 space-y-3">
                  {/* Copy day / slot target bar directly below the toolbar for immediate feedback */}
                  {copyTarget && copyTarget.dayIndex === origIdx && onCopyDayOrSlot && (
                    <div className="rounded-lg bg-[#151018] border border-[#C94B82]/45 px-3 py-2.5 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-[#F5EFF3]">
                          {copyTarget.label} auf anderen Tag kopieren:
                        </span>
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-[#CFC1CB] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={copyAsBatch}
                            onChange={(e) => setCopyAsBatch(e.target.checked)}
                            className="accent-[#6EC494]"
                          />
                          <span>Als 0-€-Batch-Rest / Aufwärmen (keine doppelten Einkäufe)</span>
                        </label>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {displayMealPlan.days.map((dst, dstIdx) => {
                          if (dstIdx === origIdx) return null;
                          const shortDst = `${dst.day.slice(0, 2)} ${dst.dateIso.slice(8, 10)}.${dst.dateIso.slice(5, 7)}.`;
                          return (
                            <button
                              key={`copy-to-${dst.dateIso}-${dstIdx}`}
                              type="button"
                              onClick={() => {
                                onCopyDayOrSlot(origIdx, dstIdx, {
                                  sourceSlotId: copyTarget.slotId,
                                  asBatchLeftover: copyAsBatch,
                                });
                                setCopyTarget(null);
                              }}
                              className="h-7 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#6EC494]/60 text-[11px] font-medium text-[#F5EFF3] tabular-nums whitespace-nowrap cursor-pointer"
                            >
                              → {shortDst}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => setCopyTarget(null)}
                          className="ml-auto text-[11px] text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
                        >
                          Abbrechen
                        </button>
                      </div>
                    </div>
                  )}
                  {onAddQuickMealToDay && !cal?.skipStorageConsumption && openQuickAddDay === day.dateIso && (
                    <div className="rounded-lg bg-[#151018] border border-[#C94B82]/45 p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[#F5EFF3]">
                          Mahlzeit hinzufügen
                        </span>
                        <button
                          type="button"
                          onClick={() => setOpenQuickAddDay(null)}
                          className="text-[11px] text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
                        >
                          Abbrechen
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="text-[#A896A3] mr-0.5">1-Klick:</span>
                        {QUICK_SNACK_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => {
                              onAddQuickMealToDay(origIdx, {
                                preset,
                                slotId:
                                  activeMealSlots.find((s) => s.slotType === preset.slotType)?.id ||
                                  targetQuickSlotId,
                              });
                              setOpenQuickAddDay(null);
                            }}
                            className="h-7 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                          >
                            + {preset.title}
                          </button>
                        ))}
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const txt = (quickDraftByDay[day.dateIso] || '').trim();
                          if (!txt) return;
                          const curIngs = quickIngsByDay[day.dateIso] ?? [];
                          const finalIngs = quickIngNameDraft.trim()
                            ? [
                                ...curIngs,
                                {
                                  name: quickIngNameDraft.trim(),
                                  ...(quickIngAmtDraft.trim() ? { amount: quickIngAmtDraft.trim() } : {}),
                                },
                              ]
                            : curIngs;
                          onAddQuickMealToDay(origIdx, {
                            customTitle: txt,
                            slotId: targetQuickSlotId,
                            customIngredients: finalIngs.length > 0 ? finalIngs : undefined,
                          });
                          setQuickDraftByDay((prev) => ({ ...prev, [day.dateIso]: '' }));
                          setQuickIngsByDay((prev) => ({ ...prev, [day.dateIso]: [] }));
                          setQuickIngNameDraft('');
                          setQuickIngAmtDraft('');
                          setOpenQuickAddDay(null);
                        }}
                        className="rounded-lg bg-[#161119] border border-[#F5EFF3]/10 p-2.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            aria-label="Essenszeit für Schnelleintrag"
                            value={targetQuickSlotId}
                            onChange={(e) =>
                              setQuickSlotByDay((prev) => ({ ...prev, [day.dateIso]: e.target.value }))
                            }
                            className="h-8 rounded-md bg-[#18121B] border border-[#F5EFF3]/12 px-2 text-xs text-[#CFC1CB]"
                          >
                            {activeMealSlots.map((sl) => (
                              <option key={sl.id} value={sl.id}>
                                {sl.label} ({sl.time})
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={quickDraftByDay[day.dateIso] || ''}
                            onChange={(e) =>
                              setQuickDraftByDay((prev) => ({ ...prev, [day.dateIso]: e.target.value }))
                            }
                            placeholder="Eigenes Gericht, z. B. Spinatlasagne oder Toast mit Nutella …"
                            className="flex-1 min-w-[200px] h-8 rounded-md bg-[#18121B] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] placeholder:text-[#A896A3]"
                          />
                          <button
                            type="submit"
                            className="h-8 px-3 rounded-md bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] cursor-pointer"
                          >
                            + Eintragen
                          </button>
                        </div>
                        <div className="space-y-1.5 border-t border-[#F5EFF3]/[0.08] pt-2">
                          <p className="text-[11px] text-[#A896A3]">
                            Zutaten-Unterslot (optional — landet automatisch im Einkaufsbedarf):
                          </p>
                          {(quickIngsByDay[day.dateIso] ?? []).length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {(quickIngsByDay[day.dateIso] ?? []).map((qi, qIdx) => (
                                <span
                                  key={`dqi-${qIdx}`}
                                  className="inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 py-0.5 text-[11px] text-[#F5EFF3]"
                                >
                                  {qi.name}
                                  {qi.amount ? ` (${qi.amount})` : ''}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setQuickIngsByDay((prev) => ({
                                        ...prev,
                                        [day.dateIso]: (prev[day.dateIso] ?? []).filter((_, idx) => idx !== qIdx),
                                      }))
                                    }
                                    className="text-[#A896A3] hover:text-[#E66A6A] cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              type="text"
                              value={quickIngNameDraft}
                              onChange={(e) => setQuickIngNameDraft(e.target.value)}
                              placeholder="Zutat, z. B. Spinat"
                              className="flex-1 min-w-[140px] h-8 rounded-md bg-[#18121B] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                            />
                            <input
                              type="text"
                              value={quickIngAmtDraft}
                              onChange={(e) => setQuickIngAmtDraft(e.target.value)}
                              placeholder="Menge (z. B. 400 g)"
                              className="w-32 h-8 rounded-md bg-[#18121B] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const cleanName = quickIngNameDraft.trim();
                                if (!cleanName) return;
                                setQuickIngsByDay((prev) => ({
                                  ...prev,
                                  [day.dateIso]: [
                                    ...(prev[day.dateIso] ?? []),
                                    {
                                      name: cleanName,
                                      ...(quickIngAmtDraft.trim() ? { amount: quickIngAmtDraft.trim() } : {}),
                                    },
                                  ],
                                }));
                                setQuickIngNameDraft('');
                                setQuickIngAmtDraft('');
                              }}
                              className="h-8 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/15 text-xs text-[#DE6B9C] font-medium cursor-pointer"
                            >
                              + Zutat
                            </button>
                          </div>
                        </div>
                      </form>
                    </div>
                  )}
                  <SelectedDayImpactBar
                    daySummary={planImpactReport.byDay[day.dateIso]}
                    onOpenFullReport={() => {
                      setPlanReportExpanded(true);
                      if (typeof document !== 'undefined') {
                        document.getElementById('desktop-plan-report')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                      }
                    }}
                  />

                  {(() => {
                    const closedReason = getShopClosedReason(day.dateIso, preferences?.federalState);
                    const firstTripDate = displayMealPlan.shoppingTrips?.[0]?.dateIso;
                    const isBeforeFirstTrip = Boolean(firstTripDate && day.dateIso < firstTripDate);
                    if (!closedReason && !isBeforeFirstTrip) return null;
                    const unbuyableToday = (day.slots ?? [])
                      .filter((sl) => sl.consumptionStatus !== 'skipped' && sl.consumptionStatus !== 'ate_other' && sl.consumptionStatus !== 'eaten')
                      .flatMap((sl) =>
                        (sl.ingredientDetails ?? [])
                          .filter((d) => d.necessary && (d.status === 'fehlt' || d.alreadyInWeekShopping))
                          .map((d) => d.name)
                      );
                    const uniqueUnbuyable = Array.from(new Set(unbuyableToday));
                    if (uniqueUnbuyable.length === 0) return null;
                    const firstBuyShort = firstTripDate
                      ? `${firstTripDate.slice(8, 10)}.${firstTripDate.slice(5, 7)}.`
                      : null;
                    return (
                      <div className="rounded-lg bg-[#E4B45C]/10 border border-[#E4B45C]/35 px-3 py-2 flex items-start gap-2 text-xs text-[#F3D8A4]">
                        <AlertTriangle className="w-3.5 h-3.5 text-[#E4B45C] shrink-0 mt-0.5" />
                        <span>
                          <strong className="font-semibold text-[#F5EFF3]">
                            {closedReason ? `Geschäfte geschlossen (${closedReason})` : 'Vor erstem Einkaufstag'}:
                          </strong>{' '}
                          {uniqueUnbuyable.slice(0, 3).join(', ')}
                          {uniqueUnbuyable.length > 3 ? ` (+${uniqueUnbuyable.length - 3})` : ''}
                          {firstBuyShort ? ` erst ab ${firstBuyShort} kaufbar` : ' noch nicht im Vorrat'} — bitte auf ein Vorratsgericht tauschen oder vorab besorgen.
                        </span>
                      </div>
                    );
                  })()}

                  {conflicts.length > 0 && (
                    <p className="inline-flex items-center gap-1.5 text-xs text-[#E4B45C]">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      Enthält ausgeschlossene Zutat: {conflicts.map((c) => c.itemName).join(', ')}
                    </p>
                  )}

                  {!dayLock.locked && onToggleSlotForDay && !isNoCookDay && slotConfigPool.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-[#A896A3] mr-0.5">Mahlzeiten:</span>
                      {slotConfigPool.map((slotCfg) => {
                        const isPresentInDay = (day.slots ?? []).some((s) => s.slotId === slotCfg.id);
                        const isSkipped = disabledSlotSet.has(slotCfg.id);
                        const toggleActive = isPresentInDay || !isSkipped;
                        return (
                          <button
                            key={`${day.dateIso}-toggle-${slotCfg.id}`}
                            type="button"
                            aria-pressed={toggleActive}
                            aria-label={`${day.day} ${day.dateIso}: ${slotCfg.label} ${toggleActive ? 'aussetzen' : 'wieder einplanen'}`}
                            onClick={() => onToggleSlotForDay(origIdx, slotCfg, !toggleActive)}
                            title={
                              toggleActive
                                ? `${slotCfg.label} für ${day.day} aussetzen`
                                : `${slotCfg.label} für ${day.day} einplanen`
                            }
                            className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                              toggleActive
                                ? 'bg-[#241B28] border-[#6EC494]/35 text-[#F5EFF3] hover:border-[#E66A6A]/60'
                                : 'bg-[#140F17] border-[#F5EFF3]/10 text-[#A896A3] hover:border-[#6EC494]/50 hover:text-[#6EC494]'
                            }`}
                          >
                            {toggleActive ? (
                              <Check className="w-3 h-3 text-[#6EC494]" />
                            ) : (
                              <Plus className="w-3 h-3" />
                            )}
                            <span className={!toggleActive ? 'line-through' : ''}>{slotCfg.label}</span>
                            {!toggleActive && (
                              <span className="text-[10px] text-[#A896A3] no-underline">(aus)</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Multi-slot rendering with clean hairline dividers */}
                  {hasSlots ? (
                    <div className="space-y-2.5 pt-1 border-t border-[#F5EFF3]/[0.06]">
                      {(day.slots ?? []).map((slot) => {
                        const isFocusModeDay = planViewMode === 'focus' && daySort === 'date';
                        const isSlotExpanded = isFocusModeDay
                          ? !collapsedSlots[slot.id]
                          : Boolean(expandedSteps[slot.id]);
                        const toggleSlotExpanded = () => {
                          if (isFocusModeDay) {
                            setCollapsedSlots((prev) => ({ ...prev, [slot.id]: !prev[slot.id] }));
                          } else {
                            setExpandedSteps((prev) => ({ ...prev, [slot.id]: !prev[slot.id] }));
                          }
                        };
                        const stepsOpen = isSlotExpanded;
                        const pickerOpen =
                          slotPickerTarget?.dayIndex === origIdx && slotPickerTarget?.slotId === slot.id;
                        const place =
                          slot.storeHint && !slot.storeHint.startsWith('Vorrat')
                            ? getStorePlaceMeta(slot.storeHint, preferences?.storePlaces)
                            : null;
                        const targetServings =
                          effectiveServings || slot.servings || defaultHouseholdServings;
                        const slotDetails = slot.ingredientDetails ?? [];
                        const necessaryDetails = slotDetails.filter((d) => d.necessary);
                        const readyFromPantryCount = necessaryDetails.filter(
                          (d) => !d.alreadyInWeekShopping && (d.status === 'vorrat' || d.status === 'ersetzt')
                        ).length;
                        const activeListedBuyCount = necessaryDetails.filter((d) => {
                          if (!d.alreadyInWeekShopping && d.status !== 'fehlt') return false;
                          return (
                            matchPlannedItemToShoppingList(
                              { name: d.name, productLabel: d.offerMatch?.product },
                              shoppingList
                            ).status === 'exact'
                          );
                        }).length;
                        const stillNeedToAddCount = necessaryDetails.filter((d) => {
                          if (!d.alreadyInWeekShopping && d.status !== 'fehlt') return false;
                          return (
                            matchPlannedItemToShoppingList(
                              { name: d.name, productLabel: d.offerMatch?.product },
                              shoppingList
                            ).status !== 'exact'
                          );
                        }).length;
                        const allReadyInPantry =
                          necessaryDetails.length > 0 && readyFromPantryCount === necessaryDetails.length;
                        const allCoveredWithActiveList =
                          !allReadyInPantry && necessaryDetails.length > 0 && stillNeedToAddCount === 0;
                        const matchedCustomRecipe =
                          customRecipes.find(
                            (r) =>
                              r.title.trim().toLowerCase() === slot.title.trim().toLowerCase()
                          ) ?? null;
                        const matchedRecipe = matchedCustomRecipe ?? findCatalogRecipeByTitle(slot.title);
                        const missingEquip =
                          matchedRecipe && equipment && Object.keys(equipment).length > 0
                            ? matchedRecipe.requiredEquipment.filter((eq) => equipment[eq] === false)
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
                        const actionsOpen = Boolean(expandedSlotActions[slot.id]);
                        const safeSlotUrl = extractSafeHttpUrl(slot.sourceUrl);
                        const hasDirectRecipeLink = Boolean(safeSlotUrl && isDirectRecipeUrl(safeSlotUrl));
                        const hasSecondaryActions = Boolean(
                          (onSwapMealSlots && displayMealPlan.days.length > 1) ||
                            (onCopyDayOrSlot && displayMealPlan.days.length > 1) ||
                            onSetSlotConsumptionStatus ||
                            onUpdateSlotIngredients ||
                            onToggleSlotForDay ||
                            onRemoveSlotFromDay
                        );
                        return (
                          <div
                            key={slot.id}
                            className={`p-3.5 space-y-2.5 rounded-xl bg-[#161019]/85 border border-[#F5EFF3]/[0.07] border-l-2 ${SEMANTIC_CATEGORIES.recipe.leftAccentClass} transition-colors ${
                              isSwapSelected
                                ? 'bg-[#6D214F]/25 ring-1 ring-[#F092BA]/60'
                                : canAcceptSwap
                                  ? 'bg-[#241B28]/70 ring-1 ring-[#6EC494]/45'
                                  : ''
                            }`}
                          >
                            <div className="flex flex-col gap-2.5">
                              <div className="flex items-start gap-2.5 min-w-0">
                                <MealSlotIconBadge iconKey={slot.iconKey} size="md" title={slot.label} />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--sk-cat-meta)] tabular-nums">
                                    <span className={`font-semibold ${SEMANTIC_CATEGORIES.recipe.textClass}`}>{slot.label}</span>
                                    <span>{slot.time} Uhr</span>
                                    <span className="text-[#CFC1CB]">· für {targetServings} P.</span>
                                    {vis.showPrepTime && <span>· {slot.prepTime}</span>}
                                    {matchedRecipe?.difficulty && <span>· {matchedRecipe.difficulty}</span>}
                                    {matchedRecipe && matchedRecipe.requiredEquipment.length > 0 && (
                                      <span
                                        title={`Benötigte Geräte: ${matchedRecipe.requiredEquipment.join(', ')}`}
                                        className={missingEquip.length > 0 ? 'text-[#E4B45C] font-medium' : 'text-[#6EC494]'}
                                      >
                                        {missingEquip.length > 0
                                          ? `· Gerät fehlt ggf.: ${missingEquip.join(', ')}`
                                          : '· Geräte ✓'}
                                      </span>
                                    )}
                                    {vis.showStoreHint && slot.storeHint && (
                                      <span>
                                        · {slot.storeHint}
                                        {place?.isFavorite ? ' ★' : ''}
                                        {place && typeof place.distanceKm === 'number'
                                          ? ` (${place.distanceKm.toFixed(1).replace('.', ',')} km${place.distanceIsStale ? ' ~' : ''})`
                                          : ''}
                                      </span>
                                    )}
                                    {vis.showCost && slot.estimatedCostEur > 0 && (
                                      <span className="text-[#CFC1CB]">· {formatEur(slot.estimatedCostEur)}</span>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5">
                                    <h3
                                      className={`text-sm font-semibold ${
                                        isSkipped || isAteOther ? 'line-through text-[#A896A3]' : 'text-[#F5EFF3]'
                                      }`}
                                    >
                                      {slot.title}
                                    </h3>
                                    {isEaten && (
                                      <span className="text-[11px] font-semibold text-[#6EC494]">
                                        ✓ Gegessen
                                      </span>
                                    )}
                                    {isSkipped && (
                                      <span className="text-[11px] font-semibold text-[#E4B45C]">
                                        Entfallen — Zutaten bleiben frei
                                      </span>
                                    )}
                                    {isAteOther && (
                                      <span className="text-[11px] font-semibold text-[#7DD3FC]">
                                        Anderes gegessen: {slot.actualEatenTitle || 'Abweichendes Gericht'}
                                      </span>
                                    )}
                                    {necessaryDetails.length > 0 && !isSkipped && !isAteOther && !isEaten && (
                                      <span
                                        className={`text-[11px] font-medium tabular-nums ${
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
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 sm:pl-10">
                                {onSetSlotConsumptionStatus ? (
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
                                    title={`Als gegessen abhaken & Zutaten (${targetServings} P.) aus Vorrat abbuchen`}
                                    className={`h-7 px-2.5 inline-flex items-center gap-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                                      isEaten
                                        ? 'bg-[#6EC494]/20 border-[#6EC494] text-[#6EC494]'
                                        : 'bg-[#241B28] border-[#6EC494]/35 hover:border-[#6EC494]/70 text-[#6EC494]'
                                    }`}
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    {isEaten ? 'Gegessen ✓' : `Gekocht (${targetServings} P.)`}
                                  </button>
                                ) : (
                                  onMarkSlotCooked &&
                                  (slot.usedFromPantry.length > 0 || (slot.ingredientDetails?.length ?? 0) > 0) && (() => {
                                    const doneCook = Boolean(cookedSlotFeedback[slot.id]);
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          onMarkSlotCooked(slot, targetServings);
                                          setCookedSlotFeedback((prev) => ({ ...prev, [slot.id]: true }));
                                          window.setTimeout(() => {
                                            setCookedSlotFeedback((prev) => ({ ...prev, [slot.id]: false }));
                                          }, 2400);
                                        }}
                                        title={`Zutaten für ${targetServings} ${targetServings === 1 ? 'Person' : 'Personen'} gesammelt aus Vorrat abziehen`}
                                        className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#6EC494]/35 hover:border-[#6EC494]/70 text-[11px] font-medium text-[#6EC494] whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
                                      >
                                        <CheckCircle2 className="w-3 h-3" />
                                        {doneCook ? 'Abgebucht ✓' : `Gekocht (${targetServings} P.)`}
                                      </button>
                                    );
                                  })()
                                )}
                                <button
                                  type="button"
                                  onClick={toggleSlotExpanded}
                                  aria-expanded={isSlotExpanded}
                                  className={`h-7 px-2.5 inline-flex items-center gap-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                                    isSlotExpanded
                                      ? `${SEMANTIC_CATEGORIES.recipe.badgeClass}`
                                      : 'bg-[#241B28] border-[#F5EFF3]/12 hover:border-[var(--sk-cat-recipe-border)] text-[#CFC1CB] hover:text-[#F5EFF3]'
                                  }`}
                                >
                                  <BookOpen className={`w-3 h-3 ${SEMANTIC_CATEGORIES.recipe.textClass}`} />
                                  {isSlotExpanded ? 'Einklappen' : 'Zubereitung'}
                                </button>
                                {hasDirectRecipeLink && safeSlotUrl ? (
                                  <a
                                    href={safeSlotUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={slot.sourceTitle || 'Original-Rezept öffnen'}
                                    className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[11px] font-medium text-[#CFC1CB] hover:text-[#F5EFF3] whitespace-nowrap shrink-0"
                                  >
                                    <ExternalLink className="w-3 h-3 text-[#DE6B9C]" />
                                    Original-Rezept
                                  </a>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDetailModalTarget({
                                        slot,
                                        recipe: matchedRecipe ?? null,
                                        servings: targetServings,
                                        isCustom: Boolean(matchedCustomRecipe),
                                      })
                                    }
                                    title={
                                      matchedCustomRecipe
                                        ? 'Eigenes Original-Rezept öffnen'
                                        : matchedRecipe
                                          ? 'Rezept aus lokalem Katalog öffnen'
                                          : 'Vollständiges Rezept öffnen'
                                    }
                                    className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[11px] font-medium text-[#CFC1CB] hover:text-[#F5EFF3] whitespace-nowrap shrink-0 cursor-pointer"
                                  >
                                    <ExternalLink className="w-3 h-3 text-[#DE6B9C]" />
                                    Original-Rezept
                                  </button>
                                )}
                                {!dayLock.locked && onRegenerateSlotRecipe && (
                                  <button
                                    type="button"
                                    onClick={() => triggerRegenerateSlot(origIdx, slot, 'all')}
                                    title="Nur diese Mahlzeit durch einen neuen Vorschlag ersetzen"
                                    className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#6EC494]/60 text-[11px] font-medium text-[#CFC1CB] hover:text-[#F5EFF3] whitespace-nowrap shrink-0 cursor-pointer"
                                  >
                                    <Sparkles className="w-3 h-3 text-[#6EC494]" />
                                    Anderes Gericht
                                  </button>
                                )}
                                {!dayLock.locked && onReplaceSlotRecipe && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (pickerOpen) {
                                        setSlotPickerTarget(null);
                                      } else {
                                        setSlotPickerTarget({ dayIndex: origIdx, slotId: slot.id });
                                        setSlotPickerQuery('');
                                      }
                                    }}
                                    title="Gezielt ein bestimmtes Rezept aus der Sammlung auswählen"
                                    className={`h-7 px-2.5 inline-flex items-center gap-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                                      pickerOpen
                                        ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                        : 'bg-[#241B28] border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3]'
                                    }`}
                                  >
                                    <ArrowRightLeft className="w-3 h-3 text-[#DE6B9C]" />
                                    Gericht wählen
                                  </button>
                                )}
                                {!dayLock.locked && onSwapMealSlots && displayMealPlan.days.length > 1 && swapSource && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isSwapSelected) {
                                        setSwapSource(null);
                                      } else {
                                        onSwapMealSlots(swapSource.dayIndex, swapSource.slotId, origIdx, slot.id);
                                        setSwapSource(null);
                                      }
                                    }}
                                    className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] whitespace-nowrap shrink-0 cursor-pointer ${
                                      isSwapSelected
                                        ? 'bg-[#6D214F] border-[#F092BA] text-white'
                                        : 'bg-[#241B28] border-[#6EC494] text-[#6EC494] font-semibold'
                                    }`}
                                  >
                                    <ArrowUpDown className="w-3 h-3" />
                                    {isSwapSelected ? 'Tausch aktiv' : 'Hier tauschen'}
                                  </button>
                                )}
                                {hasSecondaryActions && (
                                  <button
                                    type="button"
                                    aria-label={`Weitere Aktionen für ${slot.label} (${slot.title})`}
                                    aria-expanded={actionsOpen}
                                    onClick={() =>
                                      setExpandedSlotActions((prev) => ({
                                        ...prev,
                                        [slot.id]: !prev[slot.id],
                                      }))
                                    }
                                    className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] whitespace-nowrap shrink-0 cursor-pointer ${
                                      actionsOpen
                                        ? 'bg-[#6D214F]/50 border-[#C94B82] text-[#F5EFF3]'
                                        : 'bg-[#18121B] border-[#F5EFF3]/12 hover:border-[#C94B82]/45 text-[#CFC1CB] hover:text-[#F5EFF3]'
                                    }`}
                                  >
                                    <MoreHorizontal className="w-3.5 h-3.5" />
                                    <span className="hidden sm:inline">Mehr</span>
                                  </button>
                                )}
                              </div>
                            </div>

                            {actionsOpen && (
                              <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-[#140F17]/90 border border-[#F5EFF3]/10 p-2">
                                {!dayLock.locked && onSwapMealSlots && displayMealPlan.days.length > 1 && (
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
                                            dayLabel: `${day.day} (${day.dateIso.slice(8, 10)}.${day.dateIso.slice(5, 7)}.)`,
                                          });
                                        }
                                      }}
                                      className="h-7 px-2 inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                                    >
                                      <ArrowUpDown className="w-3 h-3 text-[#DE6B9C]" />
                                      {isSwapSelected ? 'Tausch beenden' : canAcceptSwap ? 'Hier tauschen' : 'Mit anderem Tag tauschen'}
                                    </button>
                                    {origIdx + 1 < displayMealPlan.days.length && (
                                      <button
                                        type="button"
                                        onClick={() => onSwapMealSlots(origIdx, slot.id, origIdx + 1)}
                                        className="h-7 px-2 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                                      >
                                        ▼ +1 Tag schieben
                                      </button>
                                    )}
                                  </>
                                )}
                                {!dayLock.locked && onCopyDayOrSlot && displayMealPlan.days.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCopyTarget((cur) =>
                                        cur?.dayIndex === origIdx && cur.slotId === slot.id
                                          ? null
                                          : { dayIndex: origIdx, slotId: slot.id, label: `${slot.label} („${slot.title}“)` }
                                      )
                                    }
                                    className="h-7 px-2 inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                                  >
                                    <Copy className="w-3 h-3" />
                                    Als Rest einplanen
                                  </button>
                                )}
                                {onSetSlotConsumptionStatus && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onSetSlotConsumptionStatus(
                                          origIdx,
                                          slot.id,
                                          isSkipped ? 'planned' : 'skipped'
                                        )
                                      }
                                      className={`h-7 px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                                        isSkipped
                                          ? 'bg-[#E4B45C]/20 border-[#E4B45C] text-[#E4B45C]'
                                          : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                                      }`}
                                    >
                                      <SkipForward className="w-3 h-3" />
                                      {isSkipped ? 'Wieder einplanen' : 'Entfallen'}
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
                                      className={`h-7 px-2 rounded-md border text-[11px] font-medium cursor-pointer ${
                                        isAteOther
                                          ? 'bg-[#7DD3FC]/20 border-[#7DD3FC] text-[#7DD3FC]'
                                          : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                                      }`}
                                    >
                                      Anderes gegessen
                                    </button>
                                  </>
                                )}
                                {!dayLock.locked && onUpdateSlotIngredients && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (slotIngEditing) {
                                        setEditingSlotIngTarget(null);
                                      } else {
                                        setEditingSlotIngTarget({ dayIndex: origIdx, slotId: slot.id });
                                        setSlotIngDraftName('');
                                        setSlotIngDraftAmt('');
                                      }
                                    }}
                                    className="h-7 px-2 rounded-md border border-[#F5EFF3]/12 bg-[#241B28] text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                                  >
                                    {slotIngEditing ? 'Zutaten-Bearbeitung fertig' : '+ Zutat ergänzen'}
                                  </button>
                                )}
                                {!dayLock.locked && (onToggleSlotForDay || onRemoveSlotFromDay) && (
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
                                    className="ml-auto h-7 px-2 inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#E66A6A]/25 hover:border-[#E66A6A]/60 text-[11px] text-[#E66A6A] cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                    Mahlzeit aussetzen
                                  </button>
                                )}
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
                                className="flex flex-wrap gap-1.5"
                              >
                                <input
                                  type="text"
                                  value={ateOtherDraft}
                                  onChange={(e) => setAteOtherDraft(e.target.value)}
                                  placeholder="Was gab es stattdessen? (z. B. Auswärts / Döner)"
                                  className="flex-1 min-w-[200px] h-8 rounded-md bg-[#161119] border border-[#7DD3FC]/40 px-2.5 text-xs text-[#F5EFF3]"
                                />
                                <button
                                  type="submit"
                                  className="h-8 px-3 rounded-md bg-[#6D214F] text-xs font-semibold text-white cursor-pointer"
                                >
                                  Speichern
                                </button>
                              </form>
                            )}

                            {!dayLock.locked && slotIngEditing && onUpdateSlotIngredients && (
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
                                className="flex flex-wrap gap-1.5"
                              >
                                <input
                                  type="text"
                                  value={slotIngDraftName}
                                  onChange={(e) => setSlotIngDraftName(e.target.value)}
                                  placeholder="Zutat für Unterslot, z. B. Spinat"
                                  className="flex-1 min-w-[160px] h-8 rounded-md bg-[#161119] border border-[#F5EFF3]/15 px-2.5 text-xs text-[#F5EFF3]"
                                />
                                <input
                                  type="text"
                                  value={slotIngDraftAmt}
                                  onChange={(e) => setSlotIngDraftAmt(e.target.value)}
                                  placeholder="Menge (z. B. 400 g)"
                                  className="w-32 h-8 rounded-md bg-[#161119] border border-[#F5EFF3]/15 px-2.5 text-xs text-[#F5EFF3]"
                                />
                                <button
                                  type="submit"
                                  className="h-8 px-3 rounded-md bg-[#C94B82] text-xs font-semibold text-white cursor-pointer"
                                >
                                  + Zutat
                                </button>
                              </form>
                            )}

                            {/* Single-slot recipe alternative picker */}
                            {pickerOpen && onReplaceSlotRecipe && (
                              <div className="rounded-lg bg-[#151018] border border-[#C94B82]/40 p-3 space-y-2.5 text-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-semibold text-[#F5EFF3]">
                                    Alternative für {slot.label} an {day.day} wählen
                                  </span>
                                  <div className="flex items-center gap-2">
                                    {onRegenerateSlotRecipe && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          triggerRegenerateSlot(origIdx, slot, slotPickerFilterMode);
                                          setSlotPickerTarget(null);
                                        }}
                                        className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#6EC494]/15 border border-[#6EC494]/40 hover:bg-[#6EC494]/25 text-[11px] font-semibold text-[#6EC494] whitespace-nowrap cursor-pointer"
                                      >
                                        <Sparkles className="w-3 h-3" />
                                        Neu generieren (inkl. Einkauf)
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => setSlotPickerTarget(null)}
                                      className="text-[11px] text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
                                    >
                                      Schließen
                                    </button>
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <div className="relative flex-1 min-w-[200px]">
                                    <Search className="w-3.5 h-3.5 text-[#A896A3] absolute left-2.5 top-1/2 -translate-y-1/2" />
                                    <input
                                      type="text"
                                      value={slotPickerQuery}
                                      onChange={(e) => setSlotPickerQuery(e.target.value)}
                                      placeholder="Rezepte durchsuchen (z. B. Pizza, Pasta, Reis, schnell) …"
                                      className="w-full h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 pl-8 pr-3 text-xs text-[#F5EFF3] placeholder:text-[#A896A3]"
                                    />
                                  </div>
                                  <div className="inline-flex rounded-md bg-[#241B28] border border-[#F5EFF3]/12 p-0.5 text-[11px] shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => setSlotPickerFilterMode('all')}
                                      className={`h-7 px-2 rounded cursor-pointer font-medium ${
                                        slotPickerFilterMode === 'all'
                                          ? 'bg-[#6D214F] text-[#F5EFF3]'
                                          : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                                      }`}
                                    >
                                      Alle
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setSlotPickerFilterMode('quick_frozen')}
                                      className={`h-7 px-2 rounded cursor-pointer font-medium whitespace-nowrap ${
                                        slotPickerFilterMode === 'quick_frozen'
                                          ? 'bg-[#6D214F] text-[#F5EFF3]'
                                          : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                                      }`}
                                    >
                                      TK &amp; Aufwärmen
                                    </button>
                                  </div>
                                </div>
                                {slotAlternatives.length === 0 ? (
                                  <p className="text-[11px] text-[#A896A3]">
                                    Keine passenden Rezepte für diese Suche gefunden.
                                  </p>
                                ) : (
                                  <ul className="divide-y divide-[#F5EFF3]/[0.08] max-h-60 overflow-y-auto">
                                    {slotAlternatives.map((alt) => (
                                      <li
                                        key={alt.recipe.id}
                                        className="py-2 flex flex-wrap items-center justify-between gap-2"
                                      >
                                        <div className="min-w-0">
                                          <p className="font-medium text-[#F5EFF3] truncate">{alt.recipe.title}</p>
                                          <p className="text-[11px] text-[#A896A3] tabular-nums">
                                            {alt.recipe.prepTime}
                                            {alt.pantryMatchCount > 0 ? ` · ✓ ${alt.pantryMatchCount} im Vorrat` : ''}
                                            {alt.matchedOfferCount > 0 ? ` · ${alt.matchedOfferCount} Angebot` : ''}
                                            {alt.storeHint ? ` · ${alt.storeHint}` : ''}
                                          </p>
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0">
                                          <span className="text-xs font-semibold text-[#6EC494] tabular-nums whitespace-nowrap">
                                            {formatEur(alt.estimatedExtraCostEur)}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              onReplaceSlotRecipe(origIdx, slot.id, alt.recipe);
                                              setSlotPickerTarget(null);
                                            }}
                                            className="h-7 px-2.5 rounded-md bg-[#6D214F] hover:bg-[#82285f] text-[11px] font-semibold text-[#F5EFF3] whitespace-nowrap cursor-pointer"
                                          >
                                            Übernehmen
                                          </button>
                                        </div>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            )}

                            {isSlotExpanded && (
                              <>
                            {slot.whyGoodForSlot && !isSkipped && !isAteOther && (
                              <p className="text-xs text-[#CFC1CB] leading-relaxed">
                                {slot.whyGoodForSlot}
                              </p>
                            )}

                            {slot.ingredientDetails && slot.ingredientDetails.length > 0 ? (
                              <div className="border-t border-[#F5EFF3]/[0.07] divide-y divide-[#F5EFF3]/[0.06] text-xs tabular-nums pt-1">
                                {slot.ingredientDetails.map((d, idx) => {
                                  const isBuyIng = d.alreadyInWeekShopping || d.status === 'fehlt';
                                  const allPlanBuys = displayMealPlan.plannedShoppingList ?? [];
                                  const ingCanon = canonicalBuyKey(d.name);
                                  const matchedPlanBuy = isBuyIng
                                    ? allPlanBuys.find(
                                        (p) =>
                                          (p.key === ingCanon ||
                                            matchesWithSynonyms(d.name, p.name) ||
                                            (p.productLabel ? matchesWithSynonyms(d.name, p.productLabel) : false)) &&
                                          p.usages?.some((u) => u.dateIso === day.dateIso)
                                      ) ??
                                      plannedBuyByKey.get(ingCanon) ??
                                      allPlanBuys.find(
                                        (p) =>
                                          matchesWithSynonyms(d.name, p.name) ||
                                          (p.productLabel ? matchesWithSynonyms(d.name, p.productLabel) : false)
                                      )
                                    : undefined;
                                  const buyDayLabel = matchedPlanBuy
                                    ? (matchedPlanBuy.plannedTripId
                                        ? shoppingTripById.get(matchedPlanBuy.plannedTripId)?.dayLabel
                                        : undefined) ??
                                      (matchedPlanBuy.plannedBuyDate
                                        ? shoppingTripByDate.get(matchedPlanBuy.plannedBuyDate)?.dayLabel ??
                                          `${matchedPlanBuy.plannedBuyDate.slice(8, 10)}.${matchedPlanBuy.plannedBuyDate.slice(5, 7)}.`
                                        : undefined)
                                    : undefined;
                                  const activeListMatch = isBuyIng
                                    ? matchPlannedItemToShoppingList(
                                        { name: d.name, productLabel: d.offerMatch?.product },
                                        shoppingList
                                      )
                                    : null;
                                  const onActiveList = activeListMatch?.status === 'exact';
                                  const statusTone = onActiveList
                                    ? SEMANTIC_CATEGORIES.shopping.textClass
                                    : d.alreadyInWeekShopping
                                      ? SEMANTIC_CATEGORIES.shopping.textClass
                                      : d.status === 'vorrat'
                                        ? SEMANTIC_CATEGORIES.pantry.textClass
                                        : d.status === 'ersetzt'
                                          ? SEMANTIC_CATEGORIES.warning.textClass
                                          : d.status === 'optional'
                                            ? 'text-[var(--sk-cat-meta)]'
                                            : SEMANTIC_CATEGORIES.warning.textClass;
                                  const hasDistinctPantryMatch = Boolean(
                                    d.pantryMatchName &&
                                      d.pantryMatchName.trim().toLowerCase() !== d.name.trim().toLowerCase()
                                  );
                                  const statusText = onActiveList && activeListMatch?.matchedItem
                                    ? activeListMatch.matchSource === 'plan'
                                      ? `Auf Liste · kaufen (${activeListMatch.matchedItem.item})`
                                      : `Auf Liste · kaufen (${activeListMatch.matchedItem.item})`
                                    : d.alreadyInWeekShopping
                                      ? buyDayLabel
                                        ? `Gleiche Packung (Kauf ${buyDayLabel} offen)`
                                        : 'Gleiche Packung (noch nicht auf Liste)'
                                      : d.status === 'vorrat'
                                        ? hasDistinctPantryMatch
                                          ? `✓ Vorrat: ${d.pantryMatchName}${d.pantryAvailableAmount ? ` (${d.pantryAvailableAmount})` : ''}`
                                          : d.pantryAvailableAmount
                                            ? `✓ Vorrat (da: ${d.pantryAvailableAmount})`
                                            : d.substituteNote || '✓ Vorrat'
                                        : d.status === 'ersetzt'
                                          ? `⇄ Vorrat: ${d.substituteWith}${d.pantryAvailableAmount ? ` (${d.pantryAvailableAmount})` : ''}`
                                          : d.status === 'optional'
                                            ? '○ Optional'
                                            : d.offerMatch
                                              ? `Fehlt${buyDayLabel ? ` · Kauf ${buyDayLabel}` : ''} · ${d.offerMatch.store} ${formatEur(d.offerMatch.price)}${d.offerMatch.isFavoriteStore ? ' ★' : ''}`
                                              : buyDayLabel
                                                ? `Fehlt · Kauf ${buyDayLabel}`
                                                : 'Fehlt · noch nicht auf Liste';
                                  return (
                                    <div
                                      key={`ing-${slot.id}-${d.name}-${idx}`}
                                      className="px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5"
                                    >
                                      <div className="min-w-0 flex items-center gap-2">
                                        {onAddExclusion ? (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setOpenTokenMenu(
                                                activeMenuForDay === d.name ? null : { dateIso: day.dateIso, label: d.name }
                                              )
                                            }
                                            title={`„${d.name}“ ausschließen oder tauschen`}
                                            className="font-medium text-[#F5EFF3] hover:underline decoration-dotted underline-offset-2 cursor-pointer text-left"
                                          >
                                            {d.name}
                                          </button>
                                        ) : (
                                          <span className="font-medium text-[#F5EFF3]">{d.name}</span>
                                        )}
                                        {d.amount && (
                                          <span className="text-[#CFC1CB] font-medium whitespace-nowrap">
                                            {d.amount}
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-2">
                                        <span className={`text-[11px] font-medium ${statusTone}`}>
                                          {statusText}
                                        </span>
                                        {!dayLock.locked && onUpdateSlotIngredients && (
                                          <button
                                            type="button"
                                            aria-label={`${d.name} aus Unterslot entfernen`}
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
                                                baseIngs.filter((_, i) => i !== idx)
                                              );
                                            }}
                                            className="p-0.5 text-[#A896A3] hover:text-[#E66A6A] cursor-pointer"
                                          >
                                            <X className="w-3 h-3" />
                                          </button>
                                        )}
                                        {isBuyIng && !onActiveList && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              const cleanProd = d.offerMatch?.product
                                                ? cleanOfferDisplayName(d.offerMatch.product)
                                                : d.name;
                                              const store =
                                                d.offerMatch?.store ||
                                                (slot.storeHint && slot.storeHint !== 'Vorrat'
                                                  ? slot.storeHint.split(' / ')[0]
                                                  : storeOptions[0] ?? 'Beliebig');
                                              onAddShoppingItem(cleanProd, store, {
                                                offerStore: d.offerMatch?.store,
                                                offerProduct: d.offerMatch?.product
                                                  ? cleanOfferDisplayName(d.offerMatch.product)
                                                  : undefined,
                                                offerPrice: d.offerMatch?.price,
                                                note: `Wochenplan (${day.day} · ${slot.label}: ${slot.title})`,
                                                plannedBuyDate: matchedPlanBuy?.plannedBuyDate,
                                                plannedBuyLabel: matchedPlanBuy?.plannedBuyLabel,
                                              });
                                            }}
                                            className="h-5 px-1.5 rounded border border-[#F5EFF3]/15 bg-[#241B28] hover:border-[#6EC494]/60 text-[10px] text-[#CFC1CB] hover:text-[#6EC494] whitespace-nowrap cursor-pointer"
                                          >
                                            + Liste
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <>
                                {vis.showPantryItems &&
                                  slot.usedFromPantry.length > 0 &&
                                  renderIngredientTokens(slot.usedFromPantry, 'text-[#6EC494]', 'Vorrat')}
                                {vis.showBuyItems &&
                                  slot.buyItems.length > 0 &&
                                  renderIngredientTokens(slot.buyItems, 'text-[#CFC1CB]', 'Einkauf')}
                              </>
                            )}

                            {stepsOpen && slot.steps && slot.steps.length > 0 && (
                              <div className={`rounded-md p-2.5 border ${SEMANTIC_CATEGORIES.recipe.borderClass} bg-[#18121B] space-y-1.5`}>
                                <p className={`text-[11px] font-semibold ${SEMANTIC_CATEGORIES.recipe.textClass}`}>
                                  Zubereitung ({slot.steps.length} {slot.steps.length === 1 ? 'Schritt' : 'Schritte'})
                                </p>
                                <ol className="list-decimal list-inside space-y-1 text-xs text-[#CFC1CB] leading-relaxed">
                                  {slot.steps.map((st, sIdx) => (
                                    <li key={sIdx}>{st}</li>
                                  ))}
                                </ol>
                              </div>
                            )}
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="pt-2 border-t border-[#F5EFF3]/[0.07] space-y-2">
                      <h3
                        className={`text-sm font-semibold mt-1 ${
                          day.mealTitle ? 'text-[#F5EFF3]' : 'text-[#A896A3] font-normal'
                        }`}
                      >
                        {day.mealTitle ||
                          day.note ||
                          (disabledSlotSet.size > 0
                            ? 'Alle Essenszeiten für diesen Tag ausgesetzt — klicke oben auf eine Mahlzeit zum Wieder-Einplanen.'
                            : 'Noch kein Gericht geplant — klicke oben auf „Vorschlag“ oder „Smart-Plan erzeugen“.')}
                      </h3>
                      {vis.showPantryItems &&
                        day.usedFromPantry.length > 0 &&
                        renderIngredientTokens(day.usedFromPantry, 'text-[#6EC494]', 'Vorrat')}
                      {vis.showBuyItems &&
                        day.buyItems.length > 0 &&
                        renderIngredientTokens(day.buyItems, 'text-[#CFC1CB]', 'Einkauf')}
                    </div>
                  )}

                  {activeMenuForDay && (
                    <div className="rounded-lg bg-[#151018] border border-[#F5EFF3]/12 px-3 py-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-[#CFC1CB] font-medium mr-1">
                        „{stripQuantityPrefix(activeMenuForDay) || activeMenuForDay}“:
                      </span>
                      <button
                        type="button"
                        onClick={() => applyTokenExclusion(activeMenuForDay, 'snooze', origIdx, true)}
                        className="rounded-md bg-[#6D214F] hover:bg-[#82285f] px-2 py-1 text-[#F5EFF3] font-medium cursor-pointer"
                      >
                        Für diesen Plan meiden &amp; Tag tauschen
                      </button>
                      <button
                        type="button"
                        onClick={() => applyTokenExclusion(activeMenuForDay, 'never', origIdx, true)}
                        className="rounded-md border border-rose-400/35 bg-rose-500/10 hover:bg-rose-500/20 px-2 py-1 text-rose-200 cursor-pointer"
                      >
                        Dauerhaft &amp; tauschen
                      </button>
                      <button
                        type="button"
                        onClick={() => applyTokenExclusion(activeMenuForDay, 'snooze', origIdx, false)}
                        className="rounded-md border border-[#F5EFF3]/15 bg-[#241B28] hover:border-[#DE6B9C]/50 px-2 py-1 text-[#CFC1CB] cursor-pointer"
                      >
                        Nur pausieren
                      </button>
                      <button
                        type="button"
                        onClick={() => setOpenTokenMenu(null)}
                        aria-label="Auswahl schließen"
                        className="ml-auto text-[#A896A3] hover:text-[#F5EFF3] p-0.5 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                  </div>
                </div>
              );
            })}
          </div>
          {onAddExclusion && (
            <p className="text-[11px] text-[#A896A3]">
              Tipp: Tippe auf eine beliebige Zutat im Wochenplan, um sie für diese Woche oder dauerhaft auszuschließen.
            </p>
          )}
            </>
          )}
        </section>
      )}

      {/* Shopping List + Merged Price & Market Comparison */}
      {activeSubTab === 'shopping' && (
        <div className="space-y-4">
          <section className={`rounded-xl bg-[#1D1620] border ${SEMANTIC_CATEGORIES.shopping.borderClass} p-4 space-y-3`}>
            <div className="space-y-1.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Tag className={`w-4 h-4 ${SEMANTIC_CATEGORIES.shopping.textClass} shrink-0`} />
                    <h2 className="text-sm font-semibold text-[#F5EFF3]">
                      Markt- &amp; Sparvergleich (ohne Fahrtkosten)
                    </h2>
                  </div>
                  <p className="text-[11px] text-[#A896A3] leading-relaxed tabular-nums">
                    Vergleicht die{' '}
                    <strong className="text-[#CFC1CB]">
                      {shoppingList.filter((i) => !i.checked).length} offenen Artikel deiner aktuellen Einkaufsliste
                    </strong>{' '}
                    nach Markt und zeigt günstigere Wochenangebote
                    {(displayMealPlan.plannedShoppingList?.length ?? 0) > 0
                      ? ` (unabhängig von den ${displayMealPlan.plannedShoppingList?.length} geplanten Zutaten im Wochenplan).`
                      : '.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPriceComparison((v) => !v)}
                  aria-expanded={showPriceComparison}
                  className="h-7 px-2.5 rounded-md border border-[#F5EFF3]/12 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  {showPriceComparison ? 'Einklappen' : 'Anzeigen'}
                  {showPriceComparison ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums pt-0.5">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-[#CFC1CB]">
                    Bekannte Summe:{' '}
                    <span className="text-[#F5EFF3] font-semibold">{formatEur(costSummary.totalKnownEur)}</span>{' '}
                    <span className="text-[#A896A3]">
                      ({costSummary.pricedCount} mit Preis{costSummary.unpricedCount > 0 ? `, ${costSummary.unpricedCount} offen` : ''})
                    </span>
                  </span>
                  {costSummary.potentialSavingsEur > 0 && (
                    <span className={`font-semibold ${SEMANTIC_CATEGORIES.pantry.textClass}`}>
                      Sparpotenzial: −{formatEur(costSummary.potentialSavingsEur)}
                    </span>
                  )}
                </div>
                {showPriceComparison && sortedBaskets.length > 1 && (
                  <SortControl
                    id="basket-sort"
                    label="Marktkörbe sortieren"
                    options={BASKET_SORT_OPTIONS}
                    value={basketSort}
                    direction={basketSortDir}
                    onChangeValue={(next) => {
                      setBasketSort(next);
                      setBasketSortDir(next === 'store' ? 'asc' : 'desc');
                    }}
                    onToggleDirection={() => setBasketSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                  />
                )}
              </div>
            </div>

            {showPriceComparison && (
              <div className="space-y-3 pt-1">

                {sortedBaskets.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
                    {sortedBaskets.map((bucket) => {
                      const place = getStorePlaceMeta(bucket.store, preferences?.storePlaces);
                      return (
                        <div
                          key={bucket.store}
                          className={`rounded-lg bg-[#241B28] border px-3 py-2 tabular-nums ${
                            place.isFavorite
                              ? SEMANTIC_CATEGORIES.warning.borderClass
                              : SEMANTIC_CATEGORIES.shopping.borderClass
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <p className={`text-xs font-medium truncate ${SEMANTIC_CATEGORIES.shopping.textClass}`}>
                              {bucket.store}
                            </p>
                            {place.isFavorite && (
                              <Star className={`w-3 h-3 fill-current shrink-0 ${SEMANTIC_CATEGORIES.warning.textClass}`} />
                            )}
                          </div>
                          <p className="text-sm font-semibold text-[#F5EFF3] mt-0.5">
                            {bucket.pricedItems > 0 ? formatEur(bucket.subtotalEur) : '—'}
                          </p>
                          <p className="text-[11px] text-[#A896A3]">
                            {bucket.totalItems} Artikel
                            {bucket.unpricedItems > 0 ? ` · ${bucket.unpricedItems} ohne Preis` : ''}
                          </p>
                          {typeof place.distanceKm === 'number' && (
                            <p className="mt-1 text-[10px] text-[var(--sk-cat-meta)] flex items-center gap-1">
                              <MapPin className="w-2.5 h-2.5 shrink-0" />
                              {place.distanceKm.toFixed(1).replace('.', ',')} km
                              {place.distanceIsStale ? ' (Schätzung)' : ' ✓'}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-[#A896A3]">
                    Sobald Artikel auf deiner Einkaufsliste stehen, siehst du hier die Aufteilung nach Markt.
                  </p>
                )}

                {sortedMatches.length > 0 ? (
                  <div className="border-t border-[#F5EFF3]/[0.08] pt-2.5 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={`text-[11px] font-medium ${SEMANTIC_CATEGORIES.pantry.textClass}`}>
                        Günstigere Treffer ({sortedMatches.length})
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {sortedMatches.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              sortedMatches.forEach((m) => onSwapShoppingOffer(m.shoppingItemId, m.offer));
                            }}
                            className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#6D214F] hover:bg-[#82285f] text-[11px] font-semibold text-[#F5EFF3] cursor-pointer tabular-nums"
                          >
                            <Sparkles className="w-3 h-3" />
                            Alle Spar-Wechsel übernehmen (−{formatEur(costSummary.potentialSavingsEur)})
                          </button>
                        )}
                        {sortedMatches.length > 1 && (
                          <SortControl
                            id="match-sort"
                            label="Angebotstreffer sortieren"
                            options={MATCH_SORT_OPTIONS}
                            value={matchSort}
                            direction={matchSortDir}
                            onChangeValue={(next) => {
                              setMatchSort(next);
                              setMatchSortDir(next === 'savings' ? 'desc' : 'asc');
                            }}
                            onToggleDirection={() => setMatchSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                          />
                        )}
                      </div>
                    </div>
                    <ul className="divide-y divide-[#F5EFF3]/[0.07]">
                      {sortedMatches.map((match) => {
                        const place = getStorePlaceMeta(match.offer.store, preferences?.storePlaces);
                        const staleOffer = isOfferStale(match.offer, todayIso, preferences?.offersStaleAfterDays ?? 7);
                        const unitPriceLabel =
                          computeNormalizedUnitPrice(
                            match.offer.price,
                            match.offer.unit,
                            match.offer.product,
                            match.offer.basePrice
                          )?.label ||
                          match.offer.basePrice ||
                          '';
                        return (
                          <li
                            key={match.shoppingItemId}
                            className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="text-[#F5EFF3] font-medium">{match.itemName}</span>
                              <span className="text-[#A896A3] tabular-nums">
                                {' · '}
                                {match.currentPrice !== null
                                  ? `aktuell ${match.currentStore} ${formatEur(match.currentPrice)} → `
                                  : 'Treffer: '}
                                <span className={SEMANTIC_CATEGORIES.shopping.textClass}>
                                  {match.offer.store} {formatEur(match.offer.price)}
                                </span>
                                {place.isFavorite ? ' ★' : ''}
                                {typeof place.distanceKm === 'number'
                                  ? ` (${place.distanceKm.toFixed(1).replace('.', ',')} km${place.distanceIsStale ? ' ~' : ''})`
                                  : ''}
                                {match.offer.unit ? ` · ${match.offer.unit}` : ''}
                                {unitPriceLabel ? ` · ${unitPriceLabel}` : ''}
                              </span>
                              {staleOffer && (
                                <span className={`ml-1.5 text-[10px] px-1.5 py-0.5 rounded ${SEMANTIC_CATEGORIES.warning.badgeClass}`}>
                                  älteres Angebot
                                </span>
                              )}
                              {match.savingsEur > 0 && (
                                <span className={`ml-2 font-semibold tabular-nums ${SEMANTIC_CATEGORIES.pantry.textClass}`}>
                                  −{formatEur(match.savingsEur)}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => onSwapShoppingOffer(match.shoppingItemId, match.offer)}
                              className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#C94B82]/45 hover:bg-[#6D214F] text-[#F5EFF3] font-medium shrink-0 cursor-pointer"
                            >
                              <ArrowRightLeft className="w-3 h-3" />
                              Übernehmen
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : (
                  <p className={`text-xs rounded-lg px-3 py-2 ${SEMANTIC_CATEGORIES.pantry.softBgClass} ${SEMANTIC_CATEGORIES.pantry.textClass}`}>
                    ✓ Keine günstigeren Wochenangebote für deine aktuellen Listen-Artikel gefunden — du bist bereits beim besten bekannten Marktpreis.
                  </p>
                )}

                {mealPlan.detourRecommendation && (
                  <p className="text-xs text-[#A896A3]">{mealPlan.detourRecommendation}</p>
                )}
              </div>
            )}
          </section>

          <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#F5EFF3]">
                  Einkaufsliste ({shoppingList.filter((i) => !i.checked).length} offen)
                </h2>
                <p className="text-[11px] text-[#A896A3] mt-0.5 tabular-nums">
                  Herkunft (offen): {shoppingOriginCounts.planOpen} aus Wochenplan · {shoppingOriginCounts.offerStapleOpen} Angebot/Vorrat · {shoppingOriginCounts.manualOpen} manuell
                </p>
              </div>
            <div className="flex flex-wrap items-center gap-3">
              {shoppingOriginCounts.planTotal > 0 && onRemovePlanShoppingItems && (
                <button
                  type="button"
                  onClick={onRemovePlanShoppingItems}
                  className="text-xs text-[#DE6B9C] hover:underline cursor-pointer"
                >
                  Wochenplan-Posten entfernen ({shoppingOriginCounts.planTotal})
                </button>
              )}
              {checkedCount > 0 && (
                <button
                  type="button"
                  onClick={onClearChecked}
                  className="text-xs text-[#A896A3] hover:text-[#F5EFF3]"
                >
                  Abgehakte entfernen ({checkedCount})
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg bg-[#140F17] p-0.5 border border-[#F5EFF3]/10 text-[11px]">
                {(
                  [
                    ['store', 'Markt'],
                    ['aisle', 'Abteilung'],
                    ['buy_date', 'Einkaufstag'],
                    ['category', 'Kategorie'],
                    ['flat', 'Liste'],
                  ] as const
                ).map(([key, lbl]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setShopGroup(key)}
                    aria-pressed={shopGroup === key}
                    className={`h-7 px-2 rounded-md font-medium transition-colors ${
                      shopGroup === key ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="inline-flex rounded-lg bg-[#140F17] p-0.5 border border-[#F5EFF3]/10 text-[11px]">
                {(
                  [
                    ['all', 'Alle'],
                    ['household', 'Haushalt'],
                    ['private', 'Privat'],
                  ] as const
                ).map(([key, lbl]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setScopeFilter(key)}
                    aria-pressed={scopeFilter === key}
                    className={`h-7 px-2 rounded-md font-medium transition-colors ${
                      scopeFilter === key ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="inline-flex rounded-lg bg-[#140F17] p-0.5 border border-[#F5EFF3]/10 text-[11px]">
                {(
                  [
                    ['all', 'Alle Quellen'],
                    ['plan', `Plan (${shoppingOriginCounts.planOpen})`],
                    ['offer_staple', `Deal/Vorrat (${shoppingOriginCounts.offerStapleOpen})`],
                    ['manual', `Manuell (${shoppingOriginCounts.manualOpen})`],
                  ] as const
                ).map(([key, lbl]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setOriginFilter(key)}
                    aria-pressed={originFilter === key}
                    className={`h-7 px-2 rounded-md font-medium transition-colors ${
                      originFilter === key ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
            <SortControl
              id="shop-sort"
              label="Einkaufsliste sortieren"
              options={SHOP_SORT_OPTIONS}
              value={shopSort}
              direction={shopSortDir}
              onChangeValue={setShopSort}
              onToggleDirection={() => setShopSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
            />
          </div>

          <form onSubmit={handleAdd} className="space-y-2">
            <div className="flex gap-1.5">
              <label htmlFor="shop-add-input" className="sr-only">
                Artikel zur Einkaufsliste hinzufügen
              </label>
              <input
                id="shop-add-input"
                type="text"
                value={newItem}
                onChange={(e) => {
                  setNewItem(e.target.value);
                  if (inputHint) setInputHint('');
                }}
                placeholder="z. B. Jasminreis 5 kg oder Hafermilch"
                className="flex-1 min-w-0 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
              <label htmlFor="shop-add-store" className="sr-only">
                Markt wählen
              </label>
              <select
                id="shop-add-store"
                value={effectiveNewStore}
                onChange={(e) => setNewStore(e.target.value)}
                className="h-9 max-w-[122px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              >
                {[...storeOptions, 'Beliebig'].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setShowAddOptions((v) => !v)}
                aria-expanded={showAddOptions}
                title="Weitere Optionen (Kategorie, Priorität, Preis, Notiz)"
                className={`w-9 h-9 shrink-0 rounded-lg border inline-flex items-center justify-center ${
                  showAddOptions
                    ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                    : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                }`}
              >
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showAddOptions ? 'rotate-180' : ''}`} />
              </button>
              <button
                type="submit"
                aria-label="Zur Einkaufsliste hinzufügen"
                className={`w-9 h-9 shrink-0 rounded-lg inline-flex items-center justify-center text-[#F5EFF3] transition-colors duration-150 cursor-pointer ${
                  justAddedManual
                    ? 'bg-[#2E6F4E] hover:bg-[#347c58]'
                    : 'bg-[#6D214F] hover:bg-[#82285f]'
                }`}
              >
                {justAddedManual ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              </button>
            </div>
            {showAddOptions && (
              <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] p-2.5 text-xs">
                <select
                  aria-label="Kategorie"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as InventoryCategory)}
                  className="h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                >
                  {INVENTORY_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Priorität"
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as ShoppingPriority)}
                  className="h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                >
                  <option value="hoch">Priorität: hoch</option>
                  <option value="normal">Priorität: normal</option>
                  <option value="niedrig">Priorität: niedrig</option>
                </select>
                <input
                  type="text"
                  aria-label="Preis in Euro"
                  value={newPrice}
                  onChange={(e) => setNewPrice(e.target.value)}
                  placeholder="Preis (€), optional"
                  className="h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
                />
                <input
                  type="text"
                  aria-label="Notiz"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder="Notiz, optional"
                  className="h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                />
              </div>
            )}
          </form>
          {inputHint && <p role="status" className="text-xs text-[#E4B45C]">{inputHint}</p>}

          {grouped.length === 0 ? (
            shoppingList.length > 0 && (scopeFilter !== 'all' || originFilter !== 'all') ? (
              <div className="py-5 text-center space-y-2">
                <p className="text-xs text-[#CFC1CB]">
                  Keine Treffer im aktuellen Filter ({shoppingList.length} Artikel insgesamt auf der Liste).
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setScopeFilter('all');
                    setOriginFilter('all');
                  }}
                  className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#C94B82]/45 hover:bg-[#6D214F]/35 text-xs font-medium text-[#F5EFF3] cursor-pointer"
                >
                  Alle Filter zurücksetzen
                </button>
              </div>
            ) : (
              <p className="text-sm text-[#CFC1CB] py-4 text-center">Keine Artikel auf der Liste.</p>
            )
          ) : (
            <div className="space-y-4">
              {grouped.map(([groupTitle, rows], grpIdx) => {
                const aisleOrderStore = storeOptions[0] ?? 'default';
                const currentOrder =
                  shopGroup === 'aisle'
                    ? getStoreAisleOrder(aisleOrderStore, storeAisleOrders ?? preferences?.storeAisleOrders)
                    : null;
                const currentAisleKey: AisleKey | undefined =
                  shopGroup === 'aisle'
                    ? (Object.entries(AISLE_LABELS).find(([, lbl]) => lbl === groupTitle)?.[0] as AisleKey | undefined)
                    : undefined;
                return (
                <div key={groupTitle} className="space-y-1.5">
                  {shopGroup !== 'flat' && (
                    <div className="flex items-center justify-between gap-2">
                      <h3 className={`text-xs font-semibold ${SEMANTIC_CATEGORIES.shopping.textClass}`}>
                        {groupTitle}
                        <span className="ml-1.5 text-[11px] font-normal text-[#A896A3] tabular-nums">
                          ({rows.length})
                        </span>
                      </h3>
                      {shopGroup === 'aisle' && onUpdateStoreAisleOrder && currentOrder && currentAisleKey && (
                        <div className="inline-flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={grpIdx === 0}
                            onClick={() => {
                              const prevTitle = grouped[grpIdx - 1]?.[0];
                              const prevKey = Object.entries(AISLE_LABELS).find(([, lbl]) => lbl === prevTitle)?.[0] as AisleKey | undefined;
                              if (!prevKey) return;
                              const fromIdx = currentOrder.indexOf(currentAisleKey);
                              const toIdx = currentOrder.indexOf(prevKey);
                              if (fromIdx === -1 || toIdx === -1) return;
                              const nextOrder = [...currentOrder];
                              const [moved] = nextOrder.splice(fromIdx, 1);
                              nextOrder.splice(toIdx, 0, moved);
                              onUpdateStoreAisleOrder(aisleOrderStore, nextOrder);
                            }}
                            aria-label={`${groupTitle} nach oben verschieben`}
                            className="w-6 h-6 rounded border border-[#F5EFF3]/10 text-[#A896A3] hover:text-[#F5EFF3] disabled:opacity-30 inline-flex items-center justify-center cursor-pointer"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={grpIdx === grouped.length - 1}
                            onClick={() => {
                              const nextTitle = grouped[grpIdx + 1]?.[0];
                              const nextKey = Object.entries(AISLE_LABELS).find(([, lbl]) => lbl === nextTitle)?.[0] as AisleKey | undefined;
                              if (!nextKey) return;
                              const fromIdx = currentOrder.indexOf(currentAisleKey);
                              const toIdx = currentOrder.indexOf(nextKey);
                              if (fromIdx === -1 || toIdx === -1) return;
                              const nextOrder = [...currentOrder];
                              const [moved] = nextOrder.splice(fromIdx, 1);
                              nextOrder.splice(toIdx, 0, moved);
                              onUpdateStoreAisleOrder(aisleOrderStore, nextOrder);
                            }}
                            aria-label={`${groupTitle} nach unten verschieben`}
                            className="w-6 h-6 rounded border border-[#F5EFF3]/10 text-[#A896A3] hover:text-[#F5EFF3] disabled:opacity-30 inline-flex items-center justify-center cursor-pointer"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  <ul className="divide-y divide-[#F5EFF3]/[0.06]">
                    {rows.map((row) => {
                      const queued = pendingActions[row.id] ?? 'keep';
                      return (
                        <li key={row.id} className="py-2 flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2.5 text-sm min-w-0 cursor-pointer flex-1">
                            <input
                              type="checkbox"
                              checked={row.checked}
                              onChange={() => onToggleChecked(row.id)}
                              className="accent-[#C94B82] shrink-0"
                            />
                            {vis.showShoppingPhotos && (
                              <ProductGlyph
                                iconKey={row.iconKey || resolveIngredientIconKey(row.item)}
                                customImageDataUrl={row.imageUrl}
                                label={row.item}
                                size="sm"
                                zoomable
                              />
                            )}
                            <span className="min-w-0 flex-1">
                              <span className={`block truncate ${row.checked ? 'line-through text-[#A896A3]' : 'text-[#F5EFF3]'}`}>
                                {row.priority === 'hoch' && !row.checked && (
                                  <span className="text-[#E66A6A] mr-1 font-semibold">!</span>
                                )}
                                {row.item}
                                {vis.showShoppingPrice && row.offerPrice !== undefined && row.offerPrice > 0 && (
                                  <span className="text-xs text-[#A896A3] tabular-nums">
                                    {' · '}
                                    {formatEur(row.offerPrice)}
                                  </span>
                                )}
                              </span>
                              <span className="block text-[11px] text-[#A896A3] truncate">
                                {(() => {
                                  const origin = classifyShoppingOrigin(row);
                                  const originText =
                                    row.note ||
                                    (origin === 'plan'
                                      ? 'Wochenplan'
                                      : origin === 'offer_staple'
                                        ? 'Angebot / Vorrat'
                                        : 'Manuell hinzugefügt');
                                  const buyMeta = resolveShoppingRowBuyMeta(row);
                                  return [
                                    shopGroup !== 'store' ? row.store : undefined,
                                    shopGroup !== 'buy_date' && buyMeta ? `Kaufen ${buyMeta.label}` : undefined,
                                    vis.showShoppingCategory && shopGroup !== 'category' ? row.category : undefined,
                                    row.priority === 'niedrig' ? 'niedrig' : undefined,
                                    originText,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ');
                                })()}
                              </span>
                            </span>
                          </label>
                          <select
                            aria-label={`Aktion für ${row.item}`}
                            value={queued}
                            onChange={(e) => onQueueAction(row.id, e.target.value as ShoppingAction)}
                            className={`h-7 rounded-md border px-1.5 text-[11px] shrink-0 ${
                              queued !== 'keep'
                                ? 'bg-[#6D214F]/35 border-[#C94B82]/60 text-[#F5EFF3]'
                                : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB]'
                            }`}
                          >
                            {(Object.entries(ACTION_LABELS) as Array<[ShoppingAction, string]>).map(
                              ([val, lbl]) => (
                                <option key={val} value={val}>
                                  {lbl}
                                </option>
                              )
                            )}
                          </select>
                        </li>
                      );
                    })}
                  </ul>
                </div>
                );
              })}
            </div>
          )}

          {pendingCount > 0 && (
            <div className="pt-3 border-t border-[#F5EFF3]/10 space-y-2">
              <p className="text-[11px] text-[#CFC1CB]">
                {pendingCount} Änderung(en) vorgemerkt — werden beim Speichern oder Tab-Wechsel gesammelt angewendet.
              </p>
              <button
                type="button"
                onClick={onApplyPending}
                className="w-full h-9 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3]"
              >
                Änderungen jetzt anwenden
              </button>
            </div>
          )}
          </section>
        </div>
      )}

      {detailModalTarget && (
        <RecipeDetailModal
          open
          onClose={() => setDetailModalTarget(null)}
          slot={detailModalTarget.slot}
          recipe={detailModalTarget.recipe}
          inventory={inventory}
          initialServings={detailModalTarget.servings}
          isAlreadyCustom={detailModalTarget.isCustom}
          onSaveToCustomRecipes={onSaveCustomRecipe}
          preferredFoods={preferences?.preferredFoods}
          dislikes={preferences?.dislikes}
          onToggleIngredientPreference={onToggleIngredientPreference}
        />
      )}

      {reviewModalOpen && displayMealPlan.days.length > 0 && (
        <PlanReviewModal
          open={reviewModalOpen}
          onClose={() => {
            setReviewModalOpen(false);
            if (displayMealPlan.reviewStatus === 'confirmed') {
              setUnlockActivePlan(false);
            }
          }}
          mealPlan={displayMealPlan}
          inventory={inventory}
          shoppingList={shoppingList}
          todayIso={todayIso}
          unitSystem={preferences?.unitSystem ?? 'metric'}
          isEditingActivePlan={displayMealPlan.reviewStatus === 'confirmed'}
          offersMatchedWindowCount={countOffersCoveringDateRange(
            offers,
            displayMealPlan.days[0]?.dateIso ?? todayIso,
            displayMealPlan.days.length
          )}
          offers={offers}
          preferences={livePlanningPrefs}
          excludedRules={excludedRules}
          equipment={equipment}
          canUndo={(mealPlanHistory?.past.length ?? 0) > 0}
          canRedo={(mealPlanHistory?.future.length ?? 0) > 0}
          onUndo={onUndoMealPlan}
          onRedo={onRedoMealPlan}
          onConfirm={(opts) => {
            if (onConfirmWeekPlan) {
              onConfirmWeekPlan(opts);
            }
            setUnlockActivePlan(false);
            setReviewModalOpen(false);
          }}
          onRegenerateSlot={onRegenerateSlotRecipe}
          onReplaceSlotRecipe={onReplaceSlotRecipe}
          onUpdateDaySchedule={onUpdateDaySchedule}
          onUpdateDayServings={onUpdateDayServings}
          onSwapMealSlots={onSwapMealSlots}
          onAutoResolveExpiryConflicts={onAutoResolveExpiryConflicts}
          onDeleteSlot={onRemoveSlotFromDay}
          onDeleteMealPlan={(opts) => {
            onDeleteMealPlan?.(opts);
            setUnlockActivePlan(false);
            setShowHeaderDeleteConfirm(false);
            setReviewModalOpen(false);
          }}
          onReserveRecipe={onReserveRecipe}
          onUnreserveRecipe={onRemoveReservedRecipe}
          reservedRecipes={reservedRecipes}
          preferredFoods={preferences?.preferredFoods}
          dislikes={preferences?.dislikes}
          onToggleIngredientPreference={onToggleIngredientPreference}
        />
      )}
    </div>
  );
});
