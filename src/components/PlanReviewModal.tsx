import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Bookmark,
  CalendarOff,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Lock,
  Minus,
  PackageCheck,
  Plus,
  RefreshCw,
  Redo2,
  Search,
  ShoppingCart,
  Sparkles,
  Trash2,
  Undo2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { RecipeDetailModal } from './RecipeDetailModal';
import {
  auditMealPlanVariety,
  countPlannedItemsPendingForShopping,
  dedupeExpiryScheduleConflicts,
  findExpiryScheduleConflicts,
  getSlotRecipeAlternatives,
} from '../lib/smartPlanner';
import { findUncheckedPlanShoppingItems } from '../lib/planLifecycle';
import {
  DAY_SCHEDULE_LABELS,
  normalizeDayScheduleType,
  resolveDayScheduleType,
} from '../lib/plannerLogic';
import { formatEur } from '../lib/domain';
import { formatIngredientForUnitSystem, type UnitSystem } from '../lib/cookingUnits';
import { SEMANTIC_CATEGORIES } from '../lib/semanticColors';
import type {
  DayScheduleType,
  ExcludedRule,
  InventoryItem,
  MealPlan,
  PlannedMealSlot,
  RecipeCard,
  ReservedRecipe,
  ShoppingItem,
  UserPreferences,
  WeeklyOffer,
} from '../lib/types';

interface PlanReviewModalProps {
  open: boolean;
  onClose: () => void;
  mealPlan: MealPlan;
  inventory: InventoryItem[];
  shoppingList: ShoppingItem[];
  todayIso: string;
  unitSystem?: UnitSystem;
  isEditingActivePlan?: boolean;
  offersMatchedWindowCount: number;
  offers?: WeeklyOffer[];
  preferences?: UserPreferences;
  excludedRules?: ExcludedRule[];
  equipment?: Record<string, boolean>;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onConfirm: (opts: { addMissingToShopping: boolean; syncToCalendar: boolean }) => void;
  onRegenerateSlot?: (dayIndex: number, slotEntryId: string, opts?: { avoidTitles?: string[] }) => void;
  onReplaceSlotRecipe?: (dayIndex: number, slotEntryId: string, recipe: RecipeCard) => void;
  onUpdateDaySchedule?: (
    dayIndex: number,
    mode: DayScheduleType | 'away' | 'eating_out',
    replanSlots?: boolean
  ) => void;
  onUpdateDayServings?: (dayIndex: number, servings: number) => void;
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
  onDeleteSlot?: (dayIndex: number, slotEntryId: string) => void;
  onDeleteMealPlan?: (opts?: { removeUncheckedShoppingItems?: boolean }) => void;
  onReserveRecipe?: (recipe: RecipeCard, opts?: { preferredDateIso?: string; servings?: number }) => void;
  onUnreserveRecipe?: (idOrRecipeId: string) => void;
  reservedRecipes?: ReservedRecipe[];
  preferredFoods?: string[];
  dislikes?: string;
  onToggleIngredientPreference?: (ingredientName: string, target: 'favorite' | 'dislike') => void;
}

function formatDayShort(dateIso: string, dayName: string): string {
  if (!dateIso || dateIso.length < 10) return dayName;
  return `${dayName.slice(0, 2)}, ${dateIso.slice(8, 10)}.${dateIso.slice(5, 7)}.`;
}

function resolveCurrentDaySelectValue(
  day: MealPlan['days'][number],
  preferences?: UserPreferences
): DayScheduleType | 'away' | 'eating_out' {
  const titleLow = (day.mealTitle || '').toLowerCase();
  const noteLow = (day.note || '').toLowerCase();
  if ((day.slots?.length ?? 0) === 0) {
    if (titleLow.includes('auswärts') || noteLow.includes('auswärts')) {
      return 'eating_out';
    }
    if (titleLow.includes('abwesend') || titleLow.includes('kein kochen') || noteLow.includes('kein kochen')) {
      return 'away';
    }
  }
  const normalizedDaySchedule = normalizeDayScheduleType(day.scheduleType);
  if (normalizedDaySchedule) return normalizedDaySchedule;
  if (preferences?.workSchedule) {
    return resolveDayScheduleType(day.dateIso, preferences.workSchedule);
  }
  return 'free';
}

const SCHEDULE_SELECT_ORDER: DayScheduleType[] = [
  'workday',
  'homeoffice',
  'flexible_focus',
  'shift_busy',
  'free',
];

function describeBuyItemShort(slot: PlannedMealSlot, rawItem: string): string {
  const low = rawItem.toLowerCase();
  const detail = slot.ingredientDetails?.find(
    (d) =>
      (d.status === 'fehlt' || d.alreadyInWeekShopping) &&
      (low.includes(d.name.toLowerCase()) || d.name.toLowerCase().includes(low))
  );
  if (!detail?.offerMatch) return rawItem;
  const star = detail.offerMatch.isFavoriteStore ? ' ★' : '';
  return `${detail.name} (${detail.offerMatch.store}${star} ${formatEur(detail.offerMatch.price)})`;
}

function summarizePantryItemsForSlot(slot: PlannedMealSlot): string[] {
  if (slot.ingredientDetails && slot.ingredientDetails.length > 0) {
    const matched = slot.ingredientDetails
      .filter((d) => d.status === 'vorrat' || d.status === 'ersetzt')
      .map((d) => {
        if (d.status === 'ersetzt' && d.substituteWith) {
          return `${d.substituteWith} (statt ${d.name})`;
        }
        return d.pantryMatchName || d.name;
      });
    if (matched.length > 0) return Array.from(new Set(matched));
  }
  return slot.usedFromPantry ?? [];
}

function summarizeBuyItemsForSlot(slot: PlannedMealSlot): string[] {
  if (slot.ingredientDetails && slot.ingredientDetails.length > 0) {
    const missing = slot.ingredientDetails
      .filter((d) => d.status === 'fehlt' || d.alreadyInWeekShopping)
      .map((d) => {
        if (d.offerMatch) {
          const star = d.offerMatch.isFavoriteStore ? ' ★' : '';
          return `${d.name} (${d.offerMatch.store}${star} ${formatEur(d.offerMatch.price)})`;
        }
        return d.name;
      });
    if (missing.length > 0) return missing;
  }
  return (slot.buyItems ?? []).map((raw) => describeBuyItemShort(slot, raw));
}

export const PlanReviewModal: React.FC<PlanReviewModalProps> = ({
  open,
  onClose,
  mealPlan,
  inventory,
  shoppingList,
  todayIso,
  unitSystem = 'metric',
  isEditingActivePlan = false,
  offersMatchedWindowCount,
  offers = [],
  preferences,
  excludedRules = [],
  equipment,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onConfirm,
  onRegenerateSlot,
  onReplaceSlotRecipe,
  onUpdateDaySchedule,
  onUpdateDayServings,
  onSwapMealSlots,
  onAutoResolveExpiryConflicts,
  onDeleteSlot,
  onDeleteMealPlan,
  onReserveRecipe,
  onUnreserveRecipe,
  reservedRecipes = [],
  preferredFoods,
  dislikes,
  onToggleIngredientPreference,
}) => {
  const [inspectSlot, setInspectSlot] = useState<PlannedMealSlot | null>(null);
  const [swappedTitlesBySlot, setSwappedTitlesBySlot] = useState<Record<string, string[]>>({});
  const [pickerTarget, setPickerTarget] = useState<{ dayIndex: number; slotId: string } | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [removeUncheckedShopping, setRemoveUncheckedShopping] = useState(true);
  const [fefoFeedback, setFefoFeedback] = useState<string | null>(null);
  const [expandedSlotIds, setExpandedSlotIds] = useState<Record<string, boolean>>({});
  const [showAllDetails, setShowAllDetails] = useState(false);
  const [showPlanSummary, setShowPlanSummary] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const flashFeedback = (msg: string) => {
    setActionFeedback(msg);
    window.setTimeout(() => {
      setActionFeedback((cur) => (cur === msg ? null : cur));
    }, 3200);
  };

  const toggleSlotExpanded = (slotId: string) => {
    setExpandedSlotIds((prev) => ({
      ...prev,
      [slotId]: !(prev[slotId] ?? showAllDetails),
    }));
  };

  const handleToggleAllDetails = () => {
    const next = !showAllDetails;
    setShowAllDetails(next);
    setExpandedSlotIds({});
  };

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (inspectSlot) return;
      if (pickerTarget) {
        setPickerTarget(null);
        setPickerQuery('');
        return;
      }
      if (showDeleteConfirm) {
        setShowDeleteConfirm(false);
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, inspectSlot, pickerTarget, showDeleteConfirm, onClose]);

  const pendingCounts = useMemo(
    () =>
      countPlannedItemsPendingForShopping(
        mealPlan.plannedShoppingList ?? [],
        shoppingList,
        mealPlan.offerOverrides ?? {}
      ),
    [mealPlan.plannedShoppingList, mealPlan.offerOverrides, shoppingList]
  );

  const openPlanShoppingCount = useMemo(
    () => findUncheckedPlanShoppingItems(shoppingList).length,
    [shoppingList]
  );

  const varietyAudit = useMemo(
    () => (mealPlan.days.length > 0 ? auditMealPlanVariety(mealPlan) : null),
    [mealPlan]
  );

  const expiryConflicts = useMemo(() => {
    if (!open || mealPlan.days.length === 0) return [];
    const raw = findExpiryScheduleConflicts(inventory, mealPlan.days, todayIso);
    return dedupeExpiryScheduleConflicts(raw);
  }, [open, inventory, mealPlan.days, todayIso]);

  const pickerAlternatives = useMemo(() => {
    if (!pickerTarget || !preferences) return [];
    return getSlotRecipeAlternatives({
      mealPlan,
      dayIndex: pickerTarget.dayIndex,
      slotEntryId: pickerTarget.slotId,
      inventory,
      offers,
      preferences,
      excludedRules,
      equipment,
      todayIso,
      searchQuery: pickerQuery,
      filterMode: 'all',
      limit: 8,
    });
  }, [pickerTarget, pickerQuery, mealPlan, inventory, offers, preferences, excludedRules, equipment, todayIso]);

  const reservedSnapshot = mealPlan.reservedRecipesSnapshot ?? [];
  const placedReservedCount = useMemo(() => {
    const allSlots = mealPlan.days.flatMap((d) => d.slots ?? []);
    const uniqueIds = new Set<string>();
    for (const s of allSlots) {
      if (s.isReserved) {
        uniqueIds.add(s.reservedRecipeId || s.title);
      }
    }
    return uniqueIds.size;
  }, [mealPlan.days]);

  const { activeDayCount, awayDayCount, pantryZeroSlotCount } = useMemo(() => {
    let active = 0;
    let away = 0;
    let zeroSlots = 0;
    for (const d of mealPlan.days) {
      const slots = d.slots ?? [];
      if (slots.length === 0) {
        away += 1;
      } else {
        active += 1;
        for (const s of slots) {
          if (s.estimatedCostEur <= 0.01 && s.buyItems.length === 0) zeroSlots += 1;
        }
      }
    }
    return { activeDayCount: active, awayDayCount: away, pantryZeroSlotCount: zeroSlots };
  }, [mealPlan.days]);

  const unassignedReservedTitles = useMemo(() => {
    const ids = new Set(mealPlan.unassignedReservedIds ?? []);
    if (ids.size === 0) return [];
    return reservedSnapshot.filter((r) => ids.has(r.id)).map((r) => r.recipe.title);
  }, [mealPlan.unassignedReservedIds, reservedSnapshot]);

  const planAggregate = useMemo(() => {
    const pantryCounts = new Map<string, number>();
    let slotCount = 0;
    let totalBuyCount = 0;
    for (const d of mealPlan.days) {
      for (const s of d.slots ?? []) {
        slotCount += 1;
        totalBuyCount += s.buyItems?.length ?? 0;
        for (const p of summarizePantryItemsForSlot(s)) {
          const clean = p.trim();
          if (!clean) continue;
          pantryCounts.set(clean, (pantryCounts.get(clean) ?? 0) + 1);
        }
      }
    }
    const pantryList = Array.from(pantryCounts.entries()).sort((a, b) => b[1] - a[1]);
    return {
      slotCount,
      totalBuyCount,
      pantryList,
      plannedShopping: mealPlan.plannedShoppingList ?? [],
    };
  }, [mealPlan.days, mealPlan.plannedShoppingList]);

  if (!open) return null;

  const isDraft = mealPlan.reviewStatus === 'draft';
  const hasBudgetTarget = Boolean(mealPlan.planBudgetEur && mealPlan.planBudgetEur > 0);
  const budgetRatioPct = hasBudgetTarget
    ? Math.min(100, Math.round((mealPlan.estimatedTotalEur / Math.max(0.01, mealPlan.planBudgetEur ?? 1)) * 100))
    : 0;
  const overBudget =
    hasBudgetTarget && mealPlan.estimatedTotalEur > (mealPlan.planBudgetEur ?? 0) + 0.05;
  const canPickAlternative = Boolean(onReplaceSlotRecipe && preferences);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#120D16]/98 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="plan-review-modal-title"
    >
      {/* Isolated Top Header */}
      <header className="shrink-0 border-b border-[#F5EFF3]/12 bg-[#1B1420] px-4 sm:px-6 py-3">
        <div className="max-w-[1280px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium border ${
                  isEditingActivePlan
                    ? 'bg-[#C94B82]/15 border-[#C94B82]/45 text-[#F5A8CA]'
                    : 'bg-[#E4B45C]/15 border-[#E4B45C]/40 text-[#E4B45C]'
                }`}
              >
                {isEditingActivePlan ? (
                  <>
                    <Lock className="w-3 h-3" />
                    Aktiven Plan anpassen
                  </>
                ) : (
                  'Entwurf prüfen'
                )}
              </span>
              <h1
                id="plan-review-modal-title"
                className="font-serif text-lg sm:text-xl font-medium text-[#F5EFF3]"
              >
                {mealPlan.days.length}-Tage-Wochenplan
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#CFC1CB] tabular-nums">
              <span className={overBudget ? 'text-[#E4B45C] font-semibold' : 'text-[#6EC494] font-semibold'}>
                {formatEur(mealPlan.estimatedTotalEur)}
                {hasBudgetTarget ? ` / ${formatEur(mealPlan.planBudgetEur ?? 0)}` : ''} Einkauf
              </span>
              <span className="text-[#A896A3]">
                · {activeDayCount} aktiv{awayDayCount > 0 ? `, ${awayDayCount} frei/auswärts` : ''}
              </span>
              {pantryZeroSlotCount > 0 && (
                <span className="text-[#6EC494]">· {pantryZeroSlotCount}× Vorrat (0 €)</span>
              )}
              {varietyAudit && varietyAudit.totalMainSlots >= 2 && (
                <span className="text-[#A896A3]">· {varietyAudit.summary}</span>
              )}
              {reservedSnapshot.length > 0 && (
                <span
                  className={
                    placedReservedCount < reservedSnapshot.length
                      ? 'text-[#E4B45C] font-medium'
                      : 'text-[#DE6B9C] font-medium'
                  }
                >
                  · Vorgemerkt: {placedReservedCount}/{reservedSnapshot.length}
                </span>
              )}
            </div>
            {hasBudgetTarget && (
              <div className="h-1.5 w-full max-w-sm rounded-full bg-[#120D16] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    overBudget ? 'bg-[#E4B45C]' : 'bg-[#6EC494]'
                  }`}
                  style={{ width: `${Math.max(mealPlan.estimatedTotalEur > 0 ? 4 : 0, budgetRatioPct)}%` }}
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(onUndo || onRedo) && (
              <div className="inline-flex items-center rounded-lg border border-[#F5EFF3]/12 bg-[#140F18] p-0.5">
                <button
                  type="button"
                  onClick={onUndo}
                  disabled={!canUndo}
                  aria-label="Rückgängig"
                  title="Rückgängig"
                  className="h-9 w-9 sm:h-8 sm:w-8 rounded-md inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3] hover:bg-[#241B28] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onRedo}
                  disabled={!canRedo}
                  aria-label="Wiederholen"
                  title="Wiederholen"
                  className="h-9 w-9 sm:h-8 sm:w-8 rounded-md inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3] hover:bg-[#241B28] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {onDeleteMealPlan && (
              <button
                type="button"
                onClick={() => setShowDeleteConfirm((v) => !v)}
                aria-expanded={showDeleteConfirm}
                className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  showDeleteConfirm
                    ? 'bg-[#E66A6A]/20 border-[#E66A6A]/60 text-[#F8B4B4]'
                    : 'bg-[#241B28] border-[#E66A6A]/35 hover:border-[#E66A6A]/65 text-[#F2A1A1] hover:text-[#FAD1D1]'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Plan löschen</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#F5EFF3]/30 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              {isDraft ? 'Später weiterprüfen' : 'Schließen'}
            </button>
          </div>
        </div>

        {/* Inline Delete Confirmation Bar (no window.confirm) */}
        {showDeleteConfirm && onDeleteMealPlan && (
          <div
            role="alert"
            className="max-w-[1280px] mx-auto mt-3 rounded-xl bg-[#3A1620]/70 border border-[#E66A6A]/55 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs"
          >
            <div className="space-y-1 min-w-0">
              <p className="font-semibold text-[#F5EFF3]">
                {isEditingActivePlan
                  ? 'Aktiven, gesperrten Wochenplan wirklich löschen?'
                  : 'Plan-Entwurf wirklich löschen?'}
              </p>
              {openPlanShoppingCount > 0 && (
                <label className="inline-flex items-center gap-2 text-[#F3CFD6] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={removeUncheckedShopping}
                    onChange={(e) => setRemoveUncheckedShopping(e.target.checked)}
                    className="rounded border-[#E66A6A]/50 bg-[#1B1420] accent-[#C94B82]"
                  />
                  <span>
                    {openPlanShoppingCount} offene Plan-Artikel von der Einkaufsliste entfernen (abgehakte bleiben)
                  </span>
                </label>
              )}
            </div>
            <div className="flex items-center gap-2 ml-auto shrink-0">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
              >
                Abbrechen
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteMealPlan({
                    removeUncheckedShoppingItems:
                      openPlanShoppingCount > 0 && removeUncheckedShopping,
                  });
                  setShowDeleteConfirm(false);
                  onClose();
                }}
                className="h-9 px-3.5 rounded-lg bg-[#A82A3B] hover:bg-[#BE3346] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Endgültig löschen
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Scrollable Isolated Review & Editor Body */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
        <div className="max-w-[1280px] mx-auto space-y-4">
          {/* No-Offers Warning Banner */}
          {offersMatchedWindowCount === 0 && (
            <div
              role="status"
              className="rounded-xl bg-[#E4B45C]/12 border border-[#E4B45C]/40 px-4 py-3 flex items-start gap-2.5 text-xs text-[#F3D393]"
            >
              <AlertTriangle className="w-4 h-4 text-[#E4B45C] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-[#F5EFF3]">
                  Keine Angebotsdaten für diesen Zeitraum
                </p>
                <p className="text-[#E9CE9A] mt-0.5">
                  Für diese Woche liegen aktuell keine Supermarkt-Angebote vor. Der Plan wurde
                  ohne Angebotsrabatte mit regulären Richtpreisen und deinem Vorrat erstellt.
                </p>
              </div>
            </div>
          )}

          {/* Compact FEFO Conflict Strip */}
          {expiryConflicts.length > 0 && (
            <div
              role="status"
              className="rounded-xl bg-[#E4B45C]/10 border border-[#E4B45C]/35 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#F3D393]"
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-[#E4B45C] shrink-0" />
                <p className="truncate">
                  {expiryConflicts.length === 1
                    ? `${expiryConflicts[0]!.itemName} läuft vor dem geplanten Kochtag ab.`
                    : `${expiryConflicts.length} Zutaten laufen vor ihrem geplanten Kochtag ab.`}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {fefoFeedback && (
                  <span className="text-[11px] text-[#6EC494]">{fefoFeedback}</span>
                )}
                {onAutoResolveExpiryConflicts && (
                  <button
                    type="button"
                    onClick={() => {
                      const res = onAutoResolveExpiryConflicts();
                      if (res && res.message) {
                        setFefoFeedback(res.movedItems > 0 ? `${res.movedItems}× optimiert` : 'Bereits optimal');
                        window.setTimeout(() => setFefoFeedback(null), 3000);
                      }
                    }}
                    className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#E4B45C]/45 hover:border-[#E4B45C]/75 text-[11px] font-medium text-[#F3D393] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Sparkles className="w-3 h-3 text-[#E4B45C]" />
                    Reihenfolge optimieren
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Reserved Recipes Warnings / Overflow */}
          {((mealPlan.reservedWarnings?.length ?? 0) > 0 || unassignedReservedTitles.length > 0) && (
            <div
              role="alert"
              className="rounded-xl bg-[#C94B82]/12 border border-[#C94B82]/40 px-4 py-3 space-y-1 text-xs text-[#F5DCE7]"
            >
              <p className="font-semibold inline-flex items-center gap-1.5 text-[#F5A8CA]">
                <Bookmark className="w-3.5 h-3.5" />
                Hinweise zu vorgemerkten Wunschgerichten
              </p>
              {(mealPlan.reservedWarnings ?? []).map((w, idx) => (
                <p key={idx} className="text-[#F5DCE7]/90">
                  • {w}
                </p>
              ))}
              {unassignedReservedTitles.length > 0 && (
                <p className="text-[#F5DCE7]/90">
                  • Nicht mehr unterbringbar (zu wenig freie Essenszeiten):{' '}
                  <strong>{unassignedReservedTitles.join(', ')}</strong>
                </p>
              )}
            </div>
          )}

          {/* Preview Controls Toolbar (legend, summary toggle, density toggle, instant feedback) */}
          <div className="rounded-xl bg-[#1B1420] border border-[#F5EFF3]/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px]">
              <span className="inline-flex items-center gap-1.5 text-[var(--sk-cat-pantry)]">
                <span className="w-2 h-2 rounded-full bg-[var(--sk-cat-pantry)]" aria-hidden="true" />
                {SEMANTIC_CATEGORIES.pantry.label}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[var(--sk-cat-shopping)]">
                <span className="w-2 h-2 rounded-full bg-[var(--sk-cat-shopping)]" aria-hidden="true" />
                {SEMANTIC_CATEGORIES.shopping.label}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[var(--sk-cat-recipe)]">
                <span className="w-2 h-2 rounded-full bg-[var(--sk-cat-recipe)]" aria-hidden="true" />
                Vorgemerkt / Rezept
              </span>
              {actionFeedback && (
                <span
                  role="status"
                  aria-live="polite"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 bg-[var(--sk-cat-pantry-soft)] border border-[var(--sk-cat-pantry-border)] text-[var(--sk-cat-pantry)] font-medium"
                >
                  <Check className="w-3 h-3 shrink-0" />
                  {actionFeedback}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-expanded={showPlanSummary}
                onClick={() => setShowPlanSummary((v) => !v)}
                className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  showPlanSummary
                    ? 'bg-[var(--sk-cat-shopping-soft)] border-[var(--sk-cat-shopping-border)] text-[var(--sk-cat-shopping)]'
                    : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                }`}
              >
                <ShoppingCart className="w-3.5 h-3.5 text-[var(--sk-cat-shopping)] shrink-0" />
                Einkauf &amp; Vorrat ({planAggregate.plannedShopping.length || planAggregate.totalBuyCount} / {planAggregate.pantryList.length})
                {showPlanSummary ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
              <button
                type="button"
                aria-pressed={showAllDetails}
                onClick={handleToggleAllDetails}
                className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  showAllDetails
                    ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                    : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                }`}
              >
                {showAllDetails ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    Kompaktansicht
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    Alle Details aufklappen
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Collapsible Plan-Wide Pantry & Shopping Summary */}
          {showPlanSummary && (
            <section
              aria-label="Gesamtübersicht Einkauf und Vorrat"
              className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-xl bg-[#19121E] border border-[#F5EFF3]/12 p-3.5"
            >
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[var(--sk-cat-pantry)] flex items-center gap-1.5">
                  <PackageCheck className="w-3.5 h-3.5 shrink-0" />
                  Geplante Vorratsartikel ({planAggregate.pantryList.length})
                </h3>
                {planAggregate.pantryList.length === 0 ? (
                  <p className="text-[11px] text-[#A896A3]">Keine Vorratsartikel verplant.</p>
                ) : (
                  <ul className="flex flex-wrap gap-1.5">
                    {planAggregate.pantryList.map(([name, count]) => (
                      <li
                        key={name}
                        className="rounded-md px-2 py-0.5 text-[11px] bg-[var(--sk-cat-pantry-soft)] border border-[var(--sk-cat-pantry-border)] text-[var(--sk-cat-pantry)]"
                      >
                        {name}
                        {count > 1 ? ` · ${count}×` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[var(--sk-cat-shopping)] flex items-center gap-1.5">
                  <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
                  Geplanter Einkauf ({planAggregate.plannedShopping.length || planAggregate.totalBuyCount})
                </h3>
                {planAggregate.plannedShopping.length === 0 ? (
                  <p className="text-[11px] text-[var(--sk-cat-pantry)]">
                    Alles aus dem Vorrat abgedeckt — kein Einkauf nötig.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#F5EFF3]/[0.07] max-h-48 overflow-y-auto pr-1 text-[11px]">
                    {planAggregate.plannedShopping.map((item) => (
                      <li key={item.key} className="py-1 flex items-center justify-between gap-2">
                        <span className="text-[#F5EFF3] truncate">{item.name}</span>
                        <span className="text-[var(--sk-cat-shopping)] tabular-nums whitespace-nowrap shrink-0">
                          {item.store || 'Supermarkt'} · {formatEur(item.priceEur)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          )}

          {/* Day Cards Grid */}
          <div
            className={`grid gap-3.5 items-start ${
              showAllDetails
                ? 'grid-cols-1 lg:grid-cols-2'
                : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3'
            }`}
          >
            {mealPlan.days.map((day, dayIdx) => {
              const slots = day.slots ?? [];
              const daySelectValue = resolveCurrentDaySelectValue(day, preferences);
              const isAwayOrEmpty = slots.length === 0;
              const isEatingOut = daySelectValue === 'eating_out';
              const dayServings = Math.max(1, day.servings || preferences?.servings || 1);
              return (
                <article
                  key={`${day.dateIso}-${dayIdx}`}
                  className={`rounded-xl border p-3.5 flex flex-col gap-2.5 transition-colors ${
                    isAwayOrEmpty
                      ? 'bg-[#161119]/75 border-dashed border-[#F5EFF3]/12'
                      : 'bg-[#1D1620] border-[#F5EFF3]/12'
                  }`}
                >
                  <div className="space-y-2 border-b border-[#F5EFF3]/[0.08] pb-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="text-sm font-semibold text-[#F5EFF3]">
                        {formatDayShort(day.dateIso, day.day)}
                        {day.dateIso === todayIso && (
                          <span className="ml-2 text-[11px] font-medium text-[#DE6B9C]">Heute</span>
                        )}
                      </h2>
                      <span
                        className={`text-[11px] tabular-nums font-medium ${
                          isAwayOrEmpty
                            ? 'text-[#A896A3]/75'
                            : day.estimatedCostEur <= 0.01
                              ? 'text-[#6EC494]'
                              : 'text-[#CFC1CB]'
                        }`}
                      >
                        {isAwayOrEmpty
                          ? 'kein Einkauf'
                          : day.estimatedCostEur <= 0.01
                            ? '0,00 € · Vorrat'
                            : formatEur(day.estimatedCostEur)}
                      </span>
                    </div>

                    {(onUpdateDaySchedule || onUpdateDayServings) && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {onUpdateDaySchedule && (
                          <select
                            aria-label={`Tagesprofil für ${formatDayShort(day.dateIso, day.day)}`}
                            value={daySelectValue}
                            onChange={(e) => {
                              const nextMode = e.target.value as DayScheduleType | 'away' | 'eating_out';
                              onUpdateDaySchedule(dayIdx, nextMode, true);
                              const modeLabel =
                                nextMode === 'eating_out'
                                  ? 'Auswärts essen'
                                  : nextMode === 'away'
                                    ? 'Abwesend / kein Kochen'
                                    : DAY_SCHEDULE_LABELS[nextMode]?.label ?? nextMode;
                              flashFeedback(`${formatDayShort(day.dateIso, day.day)}: ${modeLabel}`);
                            }}
                            className="h-8 flex-1 min-w-[130px] rounded-lg bg-[#151018] border border-[#F5EFF3]/12 px-2 text-[11px] text-[#F5EFF3] [color-scheme:dark] focus:outline-none focus:border-[#C94B82]/60"
                          >
                            {SCHEDULE_SELECT_ORDER.map((modeKey) => (
                              <option key={modeKey} value={modeKey}>
                                {DAY_SCHEDULE_LABELS[modeKey].label}
                              </option>
                            ))}
                            <option value="eating_out">Auswärts essen</option>
                            <option value="away">Abwesend / kein Kochen</option>
                          </select>
                        )}
                        {onUpdateDayServings && !isAwayOrEmpty && (
                          <div className="inline-flex items-center rounded-lg bg-[#151018] border border-[#F5EFF3]/12 h-8 px-1 gap-1 shrink-0">
                            <button
                              type="button"
                              aria-label={`Portionen für ${formatDayShort(day.dateIso, day.day)} verringern`}
                              disabled={dayServings <= 1}
                              onClick={() => onUpdateDayServings(dayIdx, Math.max(1, dayServings - 1))}
                              className="w-6 h-6 rounded-md inline-flex items-center justify-center text-[#CFC1CB] hover:bg-[#241B28] hover:text-[#F5EFF3] disabled:opacity-35 cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="text-[11px] font-medium text-[#F5EFF3] tabular-nums min-w-[2.2rem] text-center">
                              {dayServings} P.
                            </span>
                            <button
                              type="button"
                              aria-label={`Portionen für ${formatDayShort(day.dateIso, day.day)} erhöhen`}
                              disabled={dayServings >= 12}
                              onClick={() => onUpdateDayServings(dayIdx, Math.min(12, dayServings + 1))}
                              className="w-6 h-6 rounded-md inline-flex items-center justify-center text-[#CFC1CB] hover:bg-[#241B28] hover:text-[#F5EFF3] disabled:opacity-35 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {isAwayOrEmpty ? (
                    <div className="flex items-center justify-center gap-2 py-2.5 text-xs text-[#A896A3]">
                      {isEatingOut ? (
                        <UtensilsCrossed className="w-3.5 h-3.5 text-[#A896A3]/80 shrink-0" />
                      ) : (
                        <CalendarOff className="w-3.5 h-3.5 text-[#A896A3]/80 shrink-0" />
                      )}
                      <span>
                        {day.mealTitle ||
                          (isEatingOut ? 'Auswärts essen — nichts geplant' : 'Kein Gericht eingeplant')}
                      </span>
                    </div>
                  ) : (
                    <ul className="space-y-2">
                      {slots.map((slot) => {
                        const isPickerOpen =
                          pickerTarget?.dayIndex === dayIdx && pickerTarget?.slotId === slot.id;
                        const isZeroCostPantry = slot.estimatedCostEur <= 0.01 && slot.buyItems.length === 0;
                        const isExpanded = expandedSlotIds[slot.id] ?? showAllDetails;
                        const pantrySummary = summarizePantryItemsForSlot(slot);
                        const buySummary = summarizeBuyItemsForSlot(slot);
                        const hasDetails =
                          Boolean(slot.whyGoodForSlot) ||
                          (slot.ingredientDetails?.length ?? 0) > 0 ||
                          (slot.steps?.length ?? 0) > 0 ||
                          pantrySummary.length > 0 ||
                          buySummary.length > 0;
                        return (
                          <li
                            key={slot.id}
                            className={`rounded-lg border border-l-2 p-2.5 space-y-2 ${
                              slot.isReserved
                                ? 'bg-[#2A1B29]/75 border-[#DE6B9C]/35 border-l-[#DE6B9C]'
                                : isZeroCostPantry
                                  ? 'bg-[#151018] border-[#F5EFF3]/[0.08] border-l-[#6EC494]/70'
                                  : 'bg-[#151018] border-[#F5EFF3]/[0.08] border-l-[#7DD3FC]/60'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 space-y-0.5 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                  <span className="text-[#A896A3] font-medium">
                                    {slot.label}
                                    {slot.time ? ` · ${slot.time}` : ''}
                                  </span>
                                  {slot.isReserved && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#C94B82]/25 border border-[#DE6B9C]/40 text-[#F5A8CA] text-[10px] font-semibold">
                                      <Bookmark className="w-2.5 h-2.5" />
                                      Vorgemerkt
                                    </span>
                                  )}
                                  {slot.isBatchLeftover && (
                                    <span className="text-[10px] text-[#6EC494]">Rest</span>
                                  )}
                                </div>
                                <p className="text-xs font-semibold text-[#F5EFF3] leading-snug">
                                  {slot.title}
                                </p>
                                <p className="text-[11px] text-[#A896A3] tabular-nums inline-flex flex-wrap items-center gap-x-2">
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="w-3 h-3" />
                                    {slot.prepTime}
                                  </span>
                                  <span>· {slot.servings} P.</span>
                                  <span>· {formatEur(slot.estimatedCostEur)}</span>
                                  {slot.buyItems.length > 0 ? (
                                    <span className="text-[var(--sk-cat-shopping)]">
                                      · {slot.buyItems.length} kaufen
                                    </span>
                                  ) : (
                                    <span className="text-[var(--sk-cat-pantry)]">· aus Vorrat</span>
                                  )}
                                </p>
                              </div>
                              {onDeleteSlot && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteSlot(dayIdx, slot.id);
                                    flashFeedback(`„${slot.title}“ entfernt`);
                                  }}
                                  aria-label={`${slot.title} entfernen`}
                                  title="Entfernen"
                                  className="h-7 w-7 rounded-md bg-transparent hover:bg-[#E66A6A]/15 border border-transparent hover:border-[#E66A6A]/45 text-[#A896A3] hover:text-[#E66A6A] inline-flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>

                            {/* Always-visible compact Pantry & Shopping preview */}
                            {!isExpanded && (pantrySummary.length > 0 || buySummary.length > 0) && (
                              <div className="space-y-1 pt-1 border-t border-[#F5EFF3]/[0.06] text-[11px] leading-snug">
                                {pantrySummary.length > 0 && (
                                  <p className="flex items-start gap-1.5 text-[var(--sk-cat-pantry)]">
                                    <PackageCheck className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                    <span className="line-clamp-2">
                                      <span className="font-medium">Vorrat:</span>{' '}
                                      {pantrySummary.join(', ')}
                                    </span>
                                  </p>
                                )}
                                {buySummary.length > 0 && (
                                  <p className="flex items-start gap-1.5 text-[var(--sk-cat-shopping)]">
                                    <ShoppingCart className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                    <span className="line-clamp-2">
                                      <span className="font-medium">Kaufen:</span>{' '}
                                      {buySummary.join(', ')}
                                    </span>
                                  </p>
                                )}
                              </div>
                            )}

                            {/* Expandable Full Inline Details (whyGoodForSlot, full ingredients w/ status & offers, steps) */}
                            {isExpanded && hasDetails && (
                              <div className="space-y-2.5 pt-2 border-t border-[#F5EFF3]/[0.08] text-[11px]">
                                {slot.whyGoodForSlot && (
                                  <p className="text-[#CFC1CB] leading-relaxed">
                                    {slot.whyGoodForSlot}
                                  </p>
                                )}

                                {slot.ingredientDetails && slot.ingredientDetails.length > 0 ? (
                                  <div className="space-y-1">
                                    <p className="text-[10px] font-semibold uppercase tracking-wide text-[#A896A3]">
                                      Zutaten &amp; Herkunft ({slot.ingredientDetails.length})
                                    </p>
                                    <ul className="divide-y divide-[#F5EFF3]/[0.06] rounded-md bg-[#120D16]/75 border border-[#F5EFF3]/[0.07] px-2">
                                      {slot.ingredientDetails.map((ing, iIdx) => {
                                        const formattedAmt = ing.amount
                                          ? formatIngredientForUnitSystem(ing.amount, unitSystem)
                                          : '';
                                        const isPantry = ing.status === 'vorrat';
                                        const isSub = ing.status === 'ersetzt';
                                        const isBuy = ing.status === 'fehlt' || ing.alreadyInWeekShopping;
                                        return (
                                          <li
                                            key={`${slot.id}-ing-${iIdx}`}
                                            className="py-1.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5"
                                          >
                                            <span className="text-[#F5EFF3] min-w-0">
                                              <span className="font-medium">{ing.name}</span>
                                              {formattedAmt && (
                                                <span className="text-[#A896A3] ml-1.5 tabular-nums">
                                                  {formattedAmt}
                                                </span>
                                              )}
                                            </span>
                                            <span
                                              className={`text-[10px] text-right shrink-0 ${
                                                isPantry || isSub
                                                  ? 'text-[var(--sk-cat-pantry)]'
                                                  : isBuy
                                                    ? 'text-[var(--sk-cat-shopping)]'
                                                    : 'text-[#A896A3]'
                                              }`}
                                            >
                                              {isPantry && (
                                                <>
                                                  ✓ Vorrat
                                                  {ing.pantryMatchName ? `: ${ing.pantryMatchName}` : ''}
                                                  {ing.pantryAvailableAmount ? ` (${ing.pantryAvailableAmount})` : ''}
                                                </>
                                              )}
                                              {isSub && (
                                                <>
                                                  ↔ Ersatz: {ing.substituteWith || 'Vorrat'}
                                                </>
                                              )}
                                              {isBuy && (
                                                <>
                                                  {ing.alreadyInWeekShopping ? 'Auf Wochenliste' : 'Kaufen'}
                                                  {ing.offerMatch
                                                    ? ` · ${ing.offerMatch.store}${ing.offerMatch.isFavoriteStore ? ' ★' : ''} ${formatEur(ing.offerMatch.price)}`
                                                    : ''}
                                                </>
                                              )}
                                              {!isPantry && !isSub && !isBuy && 'Optional'}
                                            </span>
                                          </li>
                                        );
                                      })}
                                    </ul>
                                  </div>
                                ) : (
                                  <div className="space-y-1">
                                    {pantrySummary.length > 0 && (
                                      <p className="text-[var(--sk-cat-pantry)]">
                                        <span className="font-semibold">Vorrat:</span> {pantrySummary.join(', ')}
                                      </p>
                                    )}
                                    {buySummary.length > 0 && (
                                      <p className="text-[var(--sk-cat-shopping)]">
                                        <span className="font-semibold">Kaufen:</span> {buySummary.join(', ')}
                                      </p>
                                    )}
                                  </div>
                                )}

                                {slot.steps && slot.steps.length > 0 && (
                                  <div className="space-y-1">
                                    <p className="text-[10px] font-semibold uppercase tracking-wide text-[#A896A3]">
                                      Zubereitung
                                    </p>
                                    <ol className="list-decimal list-inside space-y-1 text-[#E6DAE2] leading-relaxed">
                                      {slot.steps.map((stepText, sIdx) => (
                                        <li key={`${slot.id}-step-${sIdx}`}>{stepText}</li>
                                      ))}
                                    </ol>
                                  </div>
                                )}
                              </div>
                            )}

                            <div className="flex flex-wrap items-center gap-1 pt-0.5">
                              {hasDetails && (
                                <button
                                  type="button"
                                  aria-expanded={isExpanded}
                                  aria-label={`Details für ${slot.title} ${isExpanded ? 'einklappen' : 'aufklappen'}`}
                                  onClick={() => toggleSlotExpanded(slot.id)}
                                  className={`h-7 px-1.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                                    isExpanded
                                      ? 'bg-[var(--sk-cat-recipe-soft)] border-[var(--sk-cat-recipe-border)] text-[var(--sk-cat-recipe)]'
                                      : 'bg-[#241B28] border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3]'
                                  }`}
                                >
                                  {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                  Details
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setInspectSlot(slot)}
                                aria-label={`Rezept für ${slot.title} ansehen`}
                                className="h-7 px-1.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[11px] font-medium text-[#F5EFF3] cursor-pointer whitespace-nowrap"
                              >
                                Rezept
                              </button>
                              {canPickAlternative && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isPickerOpen) {
                                      setPickerTarget(null);
                                      setPickerQuery('');
                                    } else {
                                      setPickerTarget({ dayIndex: dayIdx, slotId: slot.id });
                                      setPickerQuery('');
                                    }
                                  }}
                                  aria-expanded={isPickerOpen}
                                  aria-label={`Alternative für ${slot.title} wählen`}
                                  className={`h-7 px-1.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                                    isPickerOpen
                                      ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                      : 'bg-[#241B28] border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3]'
                                  }`}
                                >
                                  <Search className="w-3 h-3 shrink-0" />
                                  Wählen
                                </button>
                              )}
                              {onRegenerateSlot && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const prevAvoid = swappedTitlesBySlot[slot.id] ?? [];
                                    const nextAvoid = Array.from(new Set([...prevAvoid, slot.title]));
                                    setSwappedTitlesBySlot((p) => ({ ...p, [slot.id]: nextAvoid }));
                                    onRegenerateSlot(dayIdx, slot.id, { avoidTitles: nextAvoid });
                                    flashFeedback(`Neue Alternative für „${slot.label}“ (${formatDayShort(day.dateIso, day.day)})`);
                                  }}
                                  aria-label={`Zufällige Alternative für ${slot.title}`}
                                  className="h-7 px-1.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#6EC494]/50 text-[11px] text-[#CFC1CB] hover:text-[#6EC494] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                >
                                  <RefreshCw className="w-3 h-3 shrink-0" />
                                  Zufall
                                </button>
                              )}
                              {onSwapMealSlots && mealPlan.days.length > 1 && (
                                <label className="inline-flex items-center gap-0.5 h-7 px-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 text-[11px] text-[#CFC1CB]">
                                  <ArrowRightLeft className="w-3 h-3 text-[#7DD3FC] shrink-0" />
                                  <select
                                    aria-label={`${slot.title} auf anderen Tag verschieben`}
                                    value=""
                                    onChange={(e) => {
                                      const targetIdx = Number(e.target.value);
                                      if (!Number.isNaN(targetIdx) && targetIdx !== dayIdx) {
                                        onSwapMealSlots(dayIdx, slot.id, targetIdx);
                                        const targetDay = mealPlan.days[targetIdx];
                                        if (targetDay) {
                                          flashFeedback(`Mit ${formatDayShort(targetDay.dateIso, targetDay.day)} getauscht`);
                                        }
                                      }
                                    }}
                                    className="bg-transparent text-[11px] text-[#CFC1CB] [color-scheme:dark] focus:outline-none cursor-pointer max-w-[54px]"
                                  >
                                    <option value="">Tag...</option>
                                    {mealPlan.days.map((targetDay, tIdx) =>
                                      tIdx === dayIdx ? null : (
                                        <option key={`${targetDay.dateIso}-${tIdx}`} value={String(tIdx)}>
                                          {formatDayShort(targetDay.dateIso, targetDay.day)}
                                        </option>
                                      )
                                    )}
                                  </select>
                                </label>
                              )}
                            </div>

                            {isPickerOpen && canPickAlternative && (
                              <div className="rounded-lg bg-[#1E1622] border border-[#C94B82]/40 p-2.5 space-y-2">
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="search"
                                    value={pickerQuery}
                                    onChange={(e) => setPickerQuery(e.target.value)}
                                    placeholder="Alternative suchen..."
                                    aria-label="Alternative suchen"
                                    className="flex-1 min-w-0 h-8 px-2.5 rounded-md bg-[#120D16] border border-[#F5EFF3]/15 text-[11px] text-[#F5EFF3] placeholder:text-[#A896A3]/70 focus:outline-none focus:border-[#C94B82]/60"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPickerTarget(null);
                                      setPickerQuery('');
                                    }}
                                    aria-label="Rezeptauswahl schließen"
                                    className="h-8 w-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 text-[#CFC1CB] inline-flex items-center justify-center cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                {pickerAlternatives.length === 0 ? (
                                  <p className="text-[11px] text-[#A896A3] py-1">
                                    Keine passenden Alternativen gefunden.
                                  </p>
                                ) : (
                                  <ul className="space-y-1 max-h-48 overflow-y-auto pr-0.5">
                                    {pickerAlternatives.map((alt) => (
                                      <li key={alt.recipe.id}>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            onReplaceSlotRecipe?.(dayIdx, slot.id, alt.recipe);
                                            setPickerTarget(null);
                                            setPickerQuery('');
                                            flashFeedback(`Ersetzt durch „${alt.recipe.title}“`);
                                          }}
                                          className="w-full text-left rounded-md bg-[#151018] hover:bg-[#2A1C2B] border border-[#F5EFF3]/[0.08] hover:border-[#C94B82]/50 px-2.5 py-2 transition-colors cursor-pointer"
                                        >
                                          <p className="text-[11px] font-medium text-[#F5EFF3] leading-snug">
                                            {alt.recipe.title}
                                          </p>
                                          <p className="text-[10px] text-[#A896A3] tabular-nums mt-0.5">
                                            {alt.recipe.prepTime} · {formatEur(alt.estimatedExtraCostEur)}
                                            {alt.pantryMatchCount > 0 && (
                                              <span className="text-[#6EC494]"> · {alt.pantryMatchCount}× Vorrat</span>
                                            )}
                                            {alt.buyItems.length > 0 ? (
                                              <span className="text-[#7DD3FC]"> · {alt.buyItems.length} kaufen</span>
                                            ) : (
                                              <span className="text-[#6EC494]"> · kein Einkauf</span>
                                            )}
                                          </p>
                                        </button>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      </div>

      {/* Sticky Footer Action Bar */}
      <footer className="shrink-0 border-t border-[#F5EFF3]/12 bg-[#1B1420] px-4 sm:px-6 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-[1280px] mx-auto flex flex-wrap items-center justify-between gap-2.5">
          <p className="text-[11px] text-[#A896A3]">
            {isEditingActivePlan
              ? 'Alle Änderungen sind sofort gespeichert. Über „Rückgängig“ oder „Bestätigen“ aktualisierst du Liste & Kalender.'
              : 'Erst mit „Bestätigen“ wird der Plan aktiv und deine Vormerkliste für den nächsten Plan geleert.'}
          </p>
          <div className="flex flex-wrap items-center gap-2 ml-auto">
            {pendingCounts.pendingNewCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  onConfirm({ addMissingToShopping: false, syncToCalendar: true });
                  onClose();
                }}
                className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
              >
                Ohne Liste bestätigen
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onConfirm({ addMissingToShopping: true, syncToCalendar: true });
                onClose();
              }}
              className="h-9 px-4 rounded-lg bg-[#6D214F] hover:bg-[#82285F] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4 text-[#6EC494]" />
              {pendingCounts.pendingNewCount > 0
                ? `Plan bestätigen & Liste füllen (${pendingCounts.pendingNewCount})`
                : 'Plan bestätigen'}
            </button>
          </div>
        </div>
      </footer>

      <RecipeDetailModal
        open={Boolean(inspectSlot)}
        onClose={() => setInspectSlot(null)}
        slot={inspectSlot}
        inventory={inventory}
        unitSystem={unitSystem}
        todayIso={todayIso}
        reservedRecipes={reservedRecipes}
        onReserveRecipe={onReserveRecipe}
        onUnreserveRecipe={onUnreserveRecipe}
        preferredFoods={preferredFoods}
        dislikes={dislikes}
        onToggleIngredientPreference={onToggleIngredientPreference}
      />
    </div>
  );
};
