import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  CalendarCheck2,
  Check,
  ChevronRight,
  Clock,
  Compass,
  Copy,
  MapPin,
  Minus,
  Plus,
  RotateCcw,
  Sparkles,
  Star,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { countOffersCoveringDateRange, formatReservedDayLabel } from '../lib/reservedRecipes';
import { MealSlotIconBadge } from './MealSlotIcon';
import { PLAN_SCENARIO_META } from '../lib/catalogs';
import { formatEur } from '../lib/domain';
import {
  buildMealSlotsForRhythm,
  buildPlanDateDescriptors,
  buildWorkScheduleForPreset,
  copyWeek1OverridesToWeek2,
  DAY_SCHEDULE_LABELS,
  DEFAULT_MEAL_SLOTS,
  DEFAULT_WORK_SCHEDULE,
  EATING_RHYTHM_META,
  hasAnyDateOverrideForIso,
  isOfferStale,
  MEAL_SLOT_ICON_OPTIONS,
  normalizeIsoDate,
  resolveDayDisabledSlotIds,
  resolveDayScheduleType,
  setDateAwayOverride,
  setDateScheduleOverride,
  setDateServingsOverride,
  setDateSlotAwayOverride,
  setDateSlotPaceOverride,
  setDateSlotServingsOverride,
  SHIFT_PRESET_META,
  toggleDateDisabledSlot,
  toggleWeekdayDisabledSlot,
  type EatingRhythmPreset,
} from '../lib/plannerLogic';
import {
  analyzeReservedBudgetConflict,
  type ReservedBudgetAnalysis,
} from '../lib/reservedBudgetResolver';
import {
  evaluatePlanStapleAdvisories,
  generateGuidedMealPlan,
  getStorePlaceMeta,
  isLongLifeCondimentItem,
  partitionUnscheduledUrgentPantryItems,
  type GuidedPlanGoals,
  type GuidedPlanInput,
} from '../lib/smartPlanner';
import { computeNextUnplannedDateIso, hasActiveConfirmedPlan } from '../lib/planLifecycle';
import { isItemUrgentOrCriticalFood, isShelfStableNonCriticalItem } from '../lib/stock';
import type {
  CalendarDayEntry,
  CookedComponent,
  DayScheduleType,
  DiversityFocus,
  ExcludedRule,
  InventoryItem,
  MealPlan,
  MealSlotConfig,
  MealSlotIconKey,
  MealSlotType,
  PlanScenarioKey,
  ReservedRecipe,
  ShiftPreset,
  ShoppingCadenceMode,
  ShoppingScheduleConfig,
  StapleRule,
  StorePlaceMeta,
  UserPreferences,
  WeeklyOffer,
  WorkScheduleConfig,
} from '../lib/types';

interface GuidedWeekPlanWizardProps {
  todayIso: string;
  currentPlan: MealPlan;
  weeklyTargetEur: number;
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  excludedRules: ExcludedRule[];
  calendarDays: CalendarDayEntry[];
  cookedComponents: CookedComponent[];
  stapleRules?: StapleRule[];
  equipment?: Record<string, boolean>;
  onGenerateAndApply: (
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
      clearedAwayDates?: string[];
    }
  ) => void;
  onUpdateStorePlace?: (store: string, patch: Partial<StorePlaceMeta>) => void;
  openEditorSignal?: { nonce: number; mode: 'replace' | 'append' } | null;
  reservedRecipes?: ReservedRecipe[];
  onRemoveReservedRecipe?: (id: string) => void;
  onClearReservedRecipes?: () => void;
  onRestoreReservedRecipes?: (recipes: ReservedRecipe[]) => void;
}

const WEEKDAY_BUTTONS: Array<{ key: string; label: string }> = [
  { key: '1', label: 'Mo' },
  { key: '2', label: 'Di' },
  { key: '3', label: 'Mi' },
  { key: '4', label: 'Do' },
  { key: '5', label: 'Fr' },
  { key: '6', label: 'Sa' },
  { key: '7', label: 'So' },
];

const SCHEDULE_CYCLE: DayScheduleType[] = [
  'workday',
  'homeoffice',
  'flexible_focus',
  'shift_busy',
  'free',
];

export const GuidedWeekPlanWizard: React.FC<GuidedWeekPlanWizardProps> = ({
  todayIso,
  currentPlan,
  weeklyTargetEur,
  inventory,
  offers,
  preferences,
  excludedRules,
  calendarDays,
  cookedComponents,
  stapleRules = [],
  equipment,
  onGenerateAndApply,
  onUpdateStorePlace,
  openEditorSignal,
  reservedRecipes = [],
  onRemoveReservedRecipe,
  onClearReservedRecipes,
  onRestoreReservedRecipes,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [genError, setGenError] = useState<string | null>(null);
  const [clearedAwayDates, setClearedAwayDates] = useState<string[]>([]);
  const explicitlyClearedReservedRef = useRef(false);
  const [budgetConflict, setBudgetConflict] = useState<{
    analysis: ReservedBudgetAnalysis;
    input: GuidedPlanInput;
    originalReserved: ReservedRecipe[];
    committedPlaces: Record<string, StorePlaceMeta>;
    excludedIds: string[];
  } | null>(null);
  const lastEditorSignalRef = useRef<number | null>(null);

  const hasExistingPlan = currentPlan.days.some((d) => Boolean(d.mealTitle) || (d.slots?.length ?? 0) > 0);
  const hasActivePlan = hasActiveConfirmedPlan(currentPlan);
  const nextUnplannedIso = useMemo(
    () => computeNextUnplannedDateIso(currentPlan, normalizeIsoDate(todayIso)),
    [currentPlan, todayIso]
  );
  const [applyMode, setApplyMode] = useState<'append' | 'replace'>(() =>
    hasActivePlan ? 'append' : 'replace'
  );
  const dirtyApplyModeRef = useRef(false);
  const [startDateIso, setStartDateIso] = useState<string>(() => {
    const safeToday = normalizeIsoDate(todayIso);
    if (hasActivePlan) return computeNextUnplannedDateIso(currentPlan, safeToday);
    const planStart = normalizeIsoDate(currentPlan?.days?.[0]?.dateIso, safeToday);
    return hasExistingPlan && planStart >= safeToday ? planStart : safeToday;
  });
  const dirtyStartDateRef = useRef(false);
  const [planDaysCount, setPlanDaysCount] = useState<number>(
    currentPlan.planDaysCount ?? preferences.defaultPlanDays ?? 7
  );
  const [defaultServings, setDefaultServings] = useState<number>(() =>
    Math.max(1, Math.min(12, Math.round(preferences.servings || 1)))
  );
  const [planBudgetEur, setPlanBudgetEur] = useState<number>(
    currentPlan.planBudgetEur ?? Math.max(25, Math.round(weeklyTargetEur || 45))
  );
  const [scenario, setScenario] = useState<PlanScenarioKey>(
    currentPlan.scenario ??
      (preferences.workSchedule?.preset === 'flexible_focus'
        ? 'batch_focus'
        : preferences.strictBudgetEnforcement
          ? 'strict_budget'
          : 'balanced_pantry')
  );
  const [strictBudgetEnforcement, setStrictBudgetEnforcement] = useState<boolean>(
    Boolean(preferences.strictBudgetEnforcement ?? currentPlan.constraintReport?.strictBudgetEnforced)
  );
  const [convenienceMode, setConvenienceMode] = useState<'busy_only' | 'always' | 'off'>(
    preferences.convenienceMode ?? 'busy_only'
  );
  const [diversityFocus, setDiversityFocus] = useState<DiversityFocus>(
    currentPlan.diversityFocus ?? preferences.diversityFocus ?? 'main'
  );
  const [goals, setGoals] = useState<GuidedPlanGoals>({
    prioritizePantry: true,
    prioritizeOffersAndFavorites: true,
    balanceDailyNutrients: true,
    includeBatchLeftovers: Boolean(preferences.planLeftovers ?? true),
    strictCheapOffersOnly: currentPlan.strictCheapOffersOnly ?? true,
    tightBudgetMode:
      currentPlan.tightBudgetMode ??
      (preferences.workSchedule?.preset === 'flexible_focus' ||
        (currentPlan.planBudgetEur ?? weeklyTargetEur) <= 35),
    focusBatchMode: currentPlan.focusBatchMode ?? false,
  });

  const [mealSlots, setMealSlots] = useState<MealSlotConfig[]>(() =>
    (preferences.mealSlots && preferences.mealSlots.length > 0
      ? preferences.mealSlots
      : DEFAULT_MEAL_SLOTS
    ).map((s) => ({ ...s }))
  );

  const [workSchedule, setWorkSchedule] = useState<WorkScheduleConfig>(() => ({
    preset: preferences.workSchedule?.preset ?? DEFAULT_WORK_SCHEDULE.preset,
    weekdayTypes: {
      ...DEFAULT_WORK_SCHEDULE.weekdayTypes,
      ...(preferences.workSchedule?.weekdayTypes ?? {}),
    },
    ...(preferences.workSchedule?.weekdayDisabledSlots
      ? { weekdayDisabledSlots: { ...preferences.workSchedule.weekdayDisabledSlots } }
      : {}),
    ...(preferences.workSchedule?.dateScheduleTypes
      ? { dateScheduleTypes: { ...preferences.workSchedule.dateScheduleTypes } }
      : {}),
    ...(preferences.workSchedule?.dateDisabledSlots
      ? { dateDisabledSlots: { ...preferences.workSchedule.dateDisabledSlots } }
      : {}),
    ...(preferences.workSchedule?.dateAwayModes
      ? { dateAwayModes: { ...preferences.workSchedule.dateAwayModes } }
      : {}),
    ...(preferences.workSchedule?.dateServings
      ? { dateServings: { ...preferences.workSchedule.dateServings } }
      : {}),
    ...(preferences.workSchedule?.dateSlotServings
      ? { dateSlotServings: { ...preferences.workSchedule.dateSlotServings } }
      : {}),
    ...(preferences.workSchedule?.dateSlotAwayModes
      ? { dateSlotAwayModes: { ...preferences.workSchedule.dateSlotAwayModes } }
      : {}),
    ...(preferences.workSchedule?.dateSlotPaceModes
      ? { dateSlotPaceModes: { ...preferences.workSchedule.dateSlotPaceModes } }
      : {}),
  }));

  const [wizardWeekTab, setWizardWeekTab] = useState<'all' | 'w1' | 'w2' | 'w3' | 'w4'>('all');
  const [showWeekdaySlotMatrix, setShowWeekdaySlotMatrix] = useState<boolean>(() =>
    Boolean(
      preferences.workSchedule?.weekdayDisabledSlots &&
        Object.keys(preferences.workSchedule.weekdayDisabledSlots).length > 0
    )
  );
  const [showAllDatesEditor, setShowAllDatesEditor] = useState(false);
  const [showAddExceptionForm, setShowAddExceptionForm] = useState(false);
  const [exceptionDateDraft, setExceptionDateDraft] = useState<string>('');
  const [exceptionScopeSlotIds, setExceptionScopeSlotIds] = useState<string[]>([]);
  const [exceptionGuestDelta, setExceptionGuestDelta] = useState<number>(2);

  const [localStorePlaces, setLocalStorePlaces] = useState<Record<string, StorePlaceMeta>>(() => {
    const out: Record<string, StorePlaceMeta> = {};
    for (const s of preferences.selectedStores) {
      out[s] = { ...getStorePlaceMeta(s, preferences.storePlaces) };
    }
    return out;
  });

  const [shoppingSchedule, setShoppingSchedule] = useState<ShoppingScheduleConfig>(() => ({
    mode:
      currentPlan.shoppingSchedule?.mode ??
      preferences.shoppingSchedule?.mode ??
      'auto_fresh',
    preferredWeekdays:
      currentPlan.shoppingSchedule?.preferredWeekdays ??
      preferences.shoppingSchedule?.preferredWeekdays ??
      [],
    customTripDates:
      currentPlan.shoppingSchedule?.customTripDates ??
      preferences.shoppingSchedule?.customTripDates,
  }));

  const [distanceDrafts, setDistanceDrafts] = useState<Record<string, string>>({});
  const [slotMinDrafts, setSlotMinDrafts] = useState<Record<string, string>>({});

  const dirtyMealSlotsRef = useRef(false);
  const dirtyWorkScheduleRef = useRef(false);
  const dirtyStrictBudgetRef = useRef(false);
  const dirtyBudgetRef = useRef(false);
  const dirtyDaysRef = useRef(false);
  const dirtyScenarioRef = useRef(false);
  const dirtyServingsRef = useRef(false);
  const dirtyShoppingScheduleRef = useRef(false);
  const dirtyConvenienceModeRef = useRef(false);
  const dirtyDiversityFocusRef = useRef(false);
  const lastPropPlanBudgetRef = useRef<number | undefined>(currentPlan.planBudgetEur);
  const lastPropPlanDaysRef = useRef<number | undefined>(currentPlan.planDaysCount ?? (currentPlan.days.length > 0 ? currentPlan.days.length : undefined));
  const lastPropScenarioRef = useRef<PlanScenarioKey | undefined>(currentPlan.scenario);
  const lastPropMealSlotsRef = useRef(JSON.stringify(preferences.mealSlots ?? []));
  const lastPropWorkScheduleRef = useRef(JSON.stringify(preferences.workSchedule ?? null));
  const lastPropStrictBudgetRef = useRef(Boolean(preferences.strictBudgetEnforcement));
  const lastPropServingsRef = useRef(Math.max(1, Math.round(preferences.servings || 1)));
  const lastPropShoppingScheduleRef = useRef(JSON.stringify(preferences.shoppingSchedule ?? null));
  const lastPropConvenienceModeRef = useRef(preferences.convenienceMode ?? 'busy_only');
  const lastPropDiversityFocusRef = useRef<DiversityFocus>(preferences.diversityFocus ?? 'main');
  const lastPropStoresRef = useRef(
    JSON.stringify({ selectedStores: preferences.selectedStores, storePlaces: preferences.storePlaces ?? {} })
  );

  useEffect(() => {
    const nextBudget = currentPlan.planBudgetEur;
    if (nextBudget && nextBudget > 0 && nextBudget !== lastPropPlanBudgetRef.current) {
      lastPropPlanBudgetRef.current = nextBudget;
      if (!dirtyBudgetRef.current) {
        // Keep exact cents/half-euros — never round 14.50 up to 15.00!
        setPlanBudgetEur(Math.round(nextBudget * 100) / 100);
      }
    }
  }, [currentPlan.planBudgetEur]);

  useEffect(() => {
    const nextDays = currentPlan.planDaysCount ?? (currentPlan.days.length > 0 ? currentPlan.days.length : undefined);
    if (nextDays && nextDays > 0 && nextDays !== lastPropPlanDaysRef.current) {
      lastPropPlanDaysRef.current = nextDays;
      if (!dirtyDaysRef.current) {
        setPlanDaysCount(Math.max(1, Math.min(28, Math.round(nextDays))));
      }
    }
  }, [currentPlan.planDaysCount, currentPlan.days.length]);

  useEffect(() => {
    const nextScenario = currentPlan.scenario;
    if (nextScenario && nextScenario !== lastPropScenarioRef.current) {
      lastPropScenarioRef.current = nextScenario;
      if (!dirtyScenarioRef.current) {
        setScenario(nextScenario);
      }
    }
  }, [currentPlan.scenario]);

  useEffect(() => {
    if (!dirtyApplyModeRef.current) {
      setApplyMode(hasActivePlan ? 'append' : 'replace');
    }
  }, [hasActivePlan]);

  useEffect(() => {
    const safeToday = normalizeIsoDate(todayIso);
    if (!dirtyStartDateRef.current) {
      const nextStart =
        hasActivePlan && applyMode === 'append'
          ? nextUnplannedIso
          : (() => {
              if (hasActivePlan && applyMode === 'replace') return safeToday;
              const planStart = normalizeIsoDate(currentPlan?.days?.[0]?.dateIso, safeToday);
              return hasExistingPlan && planStart >= safeToday ? planStart : safeToday;
            })();
      setStartDateIso((prev) => (prev === nextStart ? prev : nextStart));
    }
  }, [todayIso, hasExistingPlan, hasActivePlan, applyMode, nextUnplannedIso, currentPlan?.days]);

  useEffect(() => {
    if (!openEditorSignal || openEditorSignal.nonce === lastEditorSignalRef.current) return;
    lastEditorSignalRef.current = openEditorSignal.nonce;
    // Hydrate wizard strictly from the active plan's saved requirements so the user sees and edits exact settings.
    const safeToday = normalizeIsoDate(todayIso);
    const planStart = normalizeIsoDate(currentPlan?.days?.[0]?.dateIso, safeToday);
    setApplyMode(openEditorSignal.mode);
    setStartDateIso(
      openEditorSignal.mode === 'append' && hasActivePlan
        ? nextUnplannedIso
        : planStart >= safeToday
          ? planStart
          : safeToday
    );
    if (currentPlan.planDaysCount) setPlanDaysCount(currentPlan.planDaysCount);
    if (currentPlan.planBudgetEur) setPlanBudgetEur(currentPlan.planBudgetEur);
    if (currentPlan.defaultServings) {
      setDefaultServings(Math.max(1, Math.min(12, Math.round(currentPlan.defaultServings))));
    }
    if (currentPlan.scenario) setScenario(currentPlan.scenario);
    if (currentPlan.diversityFocus) {
      setDiversityFocus(currentPlan.diversityFocus);
    } else if (preferences.diversityFocus) {
      setDiversityFocus(preferences.diversityFocus);
    }
    setStrictBudgetEnforcement(
      Boolean(currentPlan.constraintReport?.strictBudgetEnforced ?? preferences.strictBudgetEnforcement)
    );
    setGoals((prev) => ({
      ...prev,
      tightBudgetMode: Boolean(currentPlan.tightBudgetMode ?? currentPlan.constraintReport?.strictBudgetEnforced),
      focusBatchMode: Boolean(currentPlan.focusBatchMode),
      strictCheapOffersOnly: currentPlan.strictCheapOffersOnly ?? prev.strictCheapOffersOnly,
    }));
    if (currentPlan.shoppingSchedule) {
      setShoppingSchedule({
        mode: currentPlan.shoppingSchedule.mode ?? 'auto_fresh',
        preferredWeekdays: currentPlan.shoppingSchedule.preferredWeekdays ?? [],
        customTripDates: currentPlan.shoppingSchedule.customTripDates,
      });
    }
    if (currentPlan.slotConfigs && currentPlan.slotConfigs.length > 0) {
      setMealSlots(currentPlan.slotConfigs.map((s) => ({ ...s })));
    }
    dirtyApplyModeRef.current = true;
    dirtyStartDateRef.current = true;
    dirtyBudgetRef.current = false;
    dirtyDaysRef.current = false;
    dirtyScenarioRef.current = false;
    dirtyStrictBudgetRef.current = false;
    dirtyServingsRef.current = false;
    dirtyShoppingScheduleRef.current = false;
    if (
      openEditorSignal.mode === 'replace' &&
      reservedRecipes.length === 0 &&
      !explicitlyClearedReservedRef.current &&
      (currentPlan.reservedRecipesSnapshot?.length ?? 0) > 0 &&
      onRestoreReservedRecipes
    ) {
      onRestoreReservedRecipes(currentPlan.reservedRecipesSnapshot!);
    }
    setStep(1);
    setExpanded(true);
  }, [openEditorSignal, currentPlan, hasActivePlan, nextUnplannedIso, preferences.strictBudgetEnforcement, todayIso, reservedRecipes.length, onRestoreReservedRecipes]);

  useEffect(() => {
    const nextJson = JSON.stringify(preferences.mealSlots ?? []);
    if (nextJson === lastPropMealSlotsRef.current) return;
    lastPropMealSlotsRef.current = nextJson;
    if (!dirtyMealSlotsRef.current && preferences.mealSlots && preferences.mealSlots.length > 0) {
      setMealSlots(preferences.mealSlots.map((s) => ({ ...s })));
    }
  }, [preferences.mealSlots]);

  useEffect(() => {
    const nextJson = JSON.stringify(preferences.workSchedule ?? null);
    if (nextJson === lastPropWorkScheduleRef.current) return;
    lastPropWorkScheduleRef.current = nextJson;
    if (!dirtyWorkScheduleRef.current && preferences.workSchedule) {
      setWorkSchedule({
        preset: preferences.workSchedule.preset ?? DEFAULT_WORK_SCHEDULE.preset,
        weekdayTypes: {
          ...DEFAULT_WORK_SCHEDULE.weekdayTypes,
          ...(preferences.workSchedule.weekdayTypes ?? {}),
        },
        ...(preferences.workSchedule.weekdayDisabledSlots
          ? {
              weekdayDisabledSlots: Object.fromEntries(
                Object.entries(preferences.workSchedule.weekdayDisabledSlots).map(([k, v]) => [k, [...v]])
              ),
            }
          : {}),
        ...(preferences.workSchedule.dateScheduleTypes
          ? { dateScheduleTypes: { ...preferences.workSchedule.dateScheduleTypes } }
          : {}),
        ...(preferences.workSchedule.dateDisabledSlots
          ? {
              dateDisabledSlots: Object.fromEntries(
                Object.entries(preferences.workSchedule.dateDisabledSlots).map(([k, v]) => [k, [...v]])
              ),
            }
          : {}),
        ...(preferences.workSchedule.dateAwayModes
          ? { dateAwayModes: { ...preferences.workSchedule.dateAwayModes } }
          : {}),
        ...(preferences.workSchedule.dateServings
          ? { dateServings: { ...preferences.workSchedule.dateServings } }
          : {}),
      });
    }
  }, [preferences.workSchedule]);

  useEffect(() => {
    const nextJson = JSON.stringify({
      selectedStores: preferences.selectedStores,
      storePlaces: preferences.storePlaces ?? {},
    });
    if (nextJson === lastPropStoresRef.current) return;
    lastPropStoresRef.current = nextJson;
    setLocalStorePlaces(() => {
      const out: Record<string, StorePlaceMeta> = {};
      for (const s of preferences.selectedStores) {
        out[s] = { ...getStorePlaceMeta(s, preferences.storePlaces) };
      }
      return out;
    });
  }, [preferences.selectedStores, preferences.storePlaces]);

  useEffect(() => {
    const nextStrict = Boolean(preferences.strictBudgetEnforcement);
    if (nextStrict === lastPropStrictBudgetRef.current) return;
    lastPropStrictBudgetRef.current = nextStrict;
    if (!dirtyStrictBudgetRef.current) {
      setStrictBudgetEnforcement(nextStrict);
    }
  }, [preferences.strictBudgetEnforcement]);

  useEffect(() => {
    const nextServings = Math.max(1, Math.min(12, Math.round(preferences.servings || 1)));
    if (nextServings === lastPropServingsRef.current) return;
    lastPropServingsRef.current = nextServings;
    if (!dirtyServingsRef.current) {
      setDefaultServings(nextServings);
    }
  }, [preferences.servings]);

  useEffect(() => {
    const nextJson = JSON.stringify(preferences.shoppingSchedule ?? null);
    if (nextJson === lastPropShoppingScheduleRef.current) return;
    lastPropShoppingScheduleRef.current = nextJson;
    if (!dirtyShoppingScheduleRef.current && preferences.shoppingSchedule) {
      setShoppingSchedule({
        mode: preferences.shoppingSchedule.mode ?? 'auto_fresh',
        preferredWeekdays: preferences.shoppingSchedule.preferredWeekdays ?? [],
        customTripDates: preferences.shoppingSchedule.customTripDates,
      });
    }
  }, [preferences.shoppingSchedule]);

  useEffect(() => {
    const nextConv = preferences.convenienceMode ?? 'busy_only';
    if (nextConv === lastPropConvenienceModeRef.current) return;
    lastPropConvenienceModeRef.current = nextConv;
    if (!dirtyConvenienceModeRef.current) {
      setConvenienceMode(nextConv);
    }
  }, [preferences.convenienceMode]);

  useEffect(() => {
    const nextDiv: DiversityFocus = preferences.diversityFocus ?? 'main';
    if (nextDiv === lastPropDiversityFocusRef.current) return;
    lastPropDiversityFocusRef.current = nextDiv;
    if (!dirtyDiversityFocusRef.current) {
      setDiversityFocus(nextDiv);
    }
  }, [preferences.diversityFocus]);

  const urgentInventoryCount = useMemo(
    () => inventory.filter((i) => isItemUrgentOrCriticalFood(i)).length,
    [inventory]
  );
  const activeOccasionCount = (preferences.occasionRules ?? []).filter((r) => r.enabled).length;

  const { activeFoodOffers, staleOffersCount } = useMemo(() => {
    const staleAfterDays = preferences.offersStaleAfterDays ?? 7;
    const active: WeeklyOffer[] = [];
    let staleCount = 0;
    for (const o of offers) {
      if (o.offerCategory !== 'Kochen' && o.offerCategory !== 'Snacks & Getränke') continue;
      if (isOfferStale(o, todayIso, staleAfterDays)) {
        staleCount += 1;
      } else {
        active.push(o);
      }
    }
    return { activeFoodOffers: active, staleOffersCount: staleCount };
  }, [offers, todayIso, preferences.offersStaleAfterDays]);

  function updateDaysCount(nextDays: number) {
    dirtyDaysRef.current = true;
    const clampedDays = Math.max(1, Math.min(28, Math.round(nextDays)));
    setPlanDaysCount(clampedDays);
    if (!dirtyBudgetRef.current) {
      const recommended = Math.max(15, Math.min(360, Math.round((clampedDays * 6.5) / 5) * 5));
      setPlanBudgetEur(recommended);
    }
  }

  function applyScenarioSelection(nextScenario: PlanScenarioKey) {
    dirtyScenarioRef.current = true;
    setScenario(nextScenario);
    if (nextScenario === 'simple_basic') {
      if (!dirtyStrictBudgetRef.current && !preferences.strictBudgetEnforcement) {
        setStrictBudgetEnforcement(false);
      }
      setGoals((prev) => ({
        ...prev,
        prioritizePantry: true,
        balanceDailyNutrients: true,
        tightBudgetMode: false,
        focusBatchMode: false,
      }));
    } else if (nextScenario === 'empty_fridge') {
      if (!dirtyStrictBudgetRef.current && !preferences.strictBudgetEnforcement) {
        setStrictBudgetEnforcement(false);
      }
      setGoals((prev) => ({ ...prev, prioritizePantry: true }));
    } else if (nextScenario === 'strict_budget') {
      dirtyStrictBudgetRef.current = true;
      setStrictBudgetEnforcement(true);
      setGoals((prev) => ({
        ...prev,
        tightBudgetMode: true,
        strictCheapOffersOnly: true,
        prioritizePantry: true,
      }));
    } else if (nextScenario === 'batch_focus') {
      if (!dirtyStrictBudgetRef.current && !preferences.strictBudgetEnforcement) {
        setStrictBudgetEnforcement(false);
      }
      setGoals((prev) => ({
        ...prev,
        focusBatchMode: true,
        includeBatchLeftovers: true,
      }));
    } else if (nextScenario === 'high_protein') {
      if (!dirtyStrictBudgetRef.current && !preferences.strictBudgetEnforcement) {
        setStrictBudgetEnforcement(false);
      }
      setGoals((prev) => ({
        ...prev,
        balanceDailyNutrients: true,
      }));
    } else {
      if (!dirtyStrictBudgetRef.current && !preferences.strictBudgetEnforcement) {
        setStrictBudgetEnforcement(false);
      }
      setGoals((prev) => ({
        ...prev,
        tightBudgetMode: false,
        focusBatchMode: false,
      }));
    }
  }

  function updateSlot(id: string, patch: Partial<MealSlotConfig>) {
    dirtyMealSlotsRef.current = true;
    setMealSlots((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  function addCustomSlot() {
    dirtyMealSlotsRef.current = true;
    const id = `slot-${Date.now().toString(36)}`;
    const next: MealSlotConfig = {
      id,
      slotType: 'snack' as MealSlotType,
      label: 'Nachmittags-Snack',
      time: '15:30',
      iconKey: 'apple',
      enabled: true,
      workdayRule: 'simple',
      freeDayRule: 'quick',
      maxWorkdayMinutes: 8,
      maxFreeDayMinutes: 15,
    };
    setMealSlots((prev) => [...prev, next]);
  }

  function handlePresetChange(preset: ShiftPreset) {
    dirtyWorkScheduleRef.current = true;
    const built = buildWorkScheduleForPreset(preset);
    setWorkSchedule((prev) => ({
      ...built,
      ...(prev.weekdayDisabledSlots ? { weekdayDisabledSlots: prev.weekdayDisabledSlots } : {}),
      ...(prev.dateScheduleTypes ? { dateScheduleTypes: prev.dateScheduleTypes } : {}),
      ...(prev.dateDisabledSlots ? { dateDisabledSlots: prev.dateDisabledSlots } : {}),
      ...(prev.dateAwayModes ? { dateAwayModes: prev.dateAwayModes } : {}),
      ...(prev.dateServings ? { dateServings: prev.dateServings } : {}),
      ...(prev.dateSlotServings ? { dateSlotServings: prev.dateSlotServings } : {}),
      ...(prev.dateSlotAwayModes ? { dateSlotAwayModes: prev.dateSlotAwayModes } : {}),
      ...(prev.dateSlotPaceModes ? { dateSlotPaceModes: prev.dateSlotPaceModes } : {}),
    }));
  }

  function cycleWeekdayType(dayKey: string) {
    dirtyWorkScheduleRef.current = true;
    const cur = workSchedule.weekdayTypes[dayKey] ?? 'workday';
    const next = SCHEDULE_CYCLE[(SCHEDULE_CYCLE.indexOf(cur) + 1) % SCHEDULE_CYCLE.length];
    setWorkSchedule((prev) => ({
      ...prev,
      preset: 'custom',
      weekdayTypes: { ...prev.weekdayTypes, [dayKey]: next },
    }));
  }

  function handleDateModeChange(dateIso: string, value: DayScheduleType | 'away' | 'eating_out') {
    dirtyWorkScheduleRef.current = true;
    if (value === 'away' || value === 'eating_out') {
      setClearedAwayDates((prev) => prev.filter((d) => d !== dateIso));
    } else {
      setClearedAwayDates((prev) => (prev.includes(dateIso) ? prev : [...prev, dateIso]));
    }
    setWorkSchedule((prev) => {
      if (value === 'away' || value === 'eating_out') {
        return setDateAwayOverride(prev, dateIso, value);
      }
      const clearedAway = setDateAwayOverride(prev, dateIso, null);
      return setDateScheduleOverride(clearedAway, dateIso, value);
    });
  }

  function handleClearAllAwayInWindow() {
    dirtyWorkScheduleRef.current = true;
    const windowDates = planDateDescriptors.map((d) => d.dateIso);
    const windowSet = new Set(windowDates);
    setClearedAwayDates((prev) => Array.from(new Set([...prev, ...windowDates])));
    setWorkSchedule((prev) => {
      const nextAway: Record<string, 'away' | 'eating_out'> = {};
      for (const [k, v] of Object.entries(prev.dateAwayModes ?? {})) {
        if (!windowSet.has(k)) nextAway[k] = v;
      }
      const nextSlotAway: NonNullable<WorkScheduleConfig['dateSlotAwayModes']> = {};
      for (const [k, v] of Object.entries(prev.dateSlotAwayModes ?? {})) {
        if (!windowSet.has(k)) nextSlotAway[k] = v;
      }
      const nextDisabled: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(prev.dateDisabledSlots ?? {})) {
        if (!windowSet.has(k)) nextDisabled[k] = v;
      }
      return {
        ...prev,
        dateAwayModes: Object.keys(nextAway).length > 0 ? nextAway : undefined,
        dateSlotAwayModes: Object.keys(nextSlotAway).length > 0 ? nextSlotAway : undefined,
        dateDisabledSlots: Object.keys(nextDisabled).length > 0 ? nextDisabled : undefined,
      };
    });
  }

  function handleDateSlotToggle(dateIso: string, slotId: string) {
    dirtyWorkScheduleRef.current = true;
    setWorkSchedule((prev) => toggleDateDisabledSlot(prev, dateIso, slotId));
  }

  function handleDateServingsChange(dateIso: string, servings: number | null) {
    dirtyWorkScheduleRef.current = true;
    setWorkSchedule((prev) => setDateServingsOverride(prev, dateIso, servings));
  }

  function handleCopyWeek1ToWeek2() {
    dirtyWorkScheduleRef.current = true;
    setWorkSchedule((prev) => copyWeek1OverridesToWeek2(prev, startDateIso, planDaysCount));
    setWizardWeekTab('w2');
  }

  function handleClearDateOverrides() {
    dirtyWorkScheduleRef.current = true;
    setWorkSchedule((prev) => {
      const next: WorkScheduleConfig = {
        preset: prev.preset,
        weekdayTypes: { ...prev.weekdayTypes },
        ...(prev.weekdayDisabledSlots ? { weekdayDisabledSlots: prev.weekdayDisabledSlots } : {}),
      };
      return next;
    });
  }

  function toggleFavoritePlace(store: string) {
    const cur = localStorePlaces[store] ?? getStorePlaceMeta(store, preferences.storePlaces);
    const next = { ...cur, isFavorite: !cur.isFavorite };
    setLocalStorePlaces((prev) => ({ ...prev, [store]: next }));
    onUpdateStorePlace?.(store, { isFavorite: next.isFavorite });
  }

  function confirmPlaceDistance(store: string, distanceKm: number) {
    const cur = localStorePlaces[store] ?? getStorePlaceMeta(store, preferences.storePlaces);
    const next: StorePlaceMeta = {
      ...cur,
      distanceKm: Math.max(0.1, Math.round(distanceKm * 10) / 10),
      distanceIsStale: false,
      distanceUpdatedAt: todayIso,
    };
    setLocalStorePlaces((prev) => ({ ...prev, [store]: next }));
    onUpdateStorePlace?.(store, next);
  }

  function applyGeneratedPlanNow(
    nextPlan: MealPlan,
    committedPlaces: Record<string, StorePlaceMeta>
  ) {
    if (!nextPlan || !Array.isArray(nextPlan.days) || nextPlan.days.length === 0) {
      setGenError('Der erzeugte Plan enthielt keine Tage. Bitte erneut versuchen.');
      return;
    }
    try {
      onGenerateAndApply(nextPlan, {
        syncToCalendar: true,
        applyMode: hasActivePlan ? applyMode : 'replace',
        mealSlots,
        workSchedule,
        defaultPlanDays: planDaysCount,
        storePlaces: committedPlaces,
        servings: defaultServings,
        shoppingSchedule,
        convenienceMode,
        diversityFocus,
        ...(clearedAwayDates.length > 0 ? { clearedAwayDates } : {}),
      });
      dirtyMealSlotsRef.current = false;
      dirtyWorkScheduleRef.current = false;
      dirtyStrictBudgetRef.current = false;
      dirtyBudgetRef.current = false;
      dirtyDaysRef.current = false;
      dirtyScenarioRef.current = false;
      dirtyServingsRef.current = false;
      dirtyShoppingScheduleRef.current = false;
      dirtyConvenienceModeRef.current = false;
      dirtyDiversityFocusRef.current = false;
      dirtyApplyModeRef.current = false;
      setBudgetConflict(null);
      setClearedAwayDates([]);
      setExpanded(false);
    } catch (err) {
      setGenError(
        err instanceof Error && err.message
          ? `Plan konnte nicht übernommen werden: ${err.message}`
          : 'Plan konnte nicht übernommen werden. Bitte erneut versuchen.'
      );
    }
  }

  function runGuidedGeneration(opts?: {
    scenarioOverride?: PlanScenarioKey;
    bypassBudgetConflict?: boolean;
  }) {
    setGenError(null);
    const activeScenario = opts?.scenarioOverride ?? scenario;
    const isOneClickBasic = opts?.scenarioOverride === 'simple_basic';
    const effectiveStrict = isOneClickBasic ? Boolean(preferences.strictBudgetEnforcement) : strictBudgetEnforcement;
    const safeTodayIso = normalizeIsoDate(todayIso);
    const rawSafeStartIso = normalizeIsoDate(startDateIso, safeTodayIso);
    const safeStartIso =
      !dirtyStartDateRef.current && hasActivePlan && applyMode === 'append'
        ? nextUnplannedIso
        : !dirtyStartDateRef.current && (!hasExistingPlan || rawSafeStartIso < safeTodayIso)
          ? safeTodayIso
          : rawSafeStartIso;
    if (safeStartIso !== startDateIso) {
      setStartDateIso(safeStartIso);
    }
    const committedPlaces: Record<string, StorePlaceMeta> = {
      ...(preferences.storePlaces ?? {}),
      ...localStorePlaces,
    };
    for (const [store, raw] of Object.entries(distanceDrafts)) {
      const parsed = Number.parseFloat(raw.replace(',', '.'));
      if (Number.isFinite(parsed) && parsed > 0) {
        const cur = committedPlaces[store] ?? getStorePlaceMeta(store, preferences.storePlaces);
        committedPlaces[store] = {
          ...cur,
          distanceKm: Math.max(0.1, Math.min(50, Math.round(parsed * 10) / 10)),
          distanceIsStale: false,
          distanceUpdatedAt: todayIso,
        };
      }
    }
    const mergedPrefs: UserPreferences = {
      ...preferences,
      servings: defaultServings,
      mealSlots,
      workSchedule,
      shoppingSchedule,
      storePlaces: committedPlaces,
      defaultPlanDays: planDaysCount,
      strictBudgetEnforcement: effectiveStrict,
      convenienceMode,
      diversityFocus,
    };
    const effectiveGoals: GuidedPlanGoals = isOneClickBasic
      ? {
          ...goals,
          prioritizePantry: true,
          balanceDailyNutrients: true,
          tightBudgetMode: false,
          focusBatchMode: false,
          includeBatchLeftovers: goals.includeBatchLeftovers,
        }
      : {
          ...goals,
          includeBatchLeftovers: goals.includeBatchLeftovers || goals.focusBatchMode,
        };
    const effectiveTodayIso = normalizeIsoDate(todayIso);
    const activeUrgentItems = inventory.filter(
      (item) =>
        item.quantity > 0 &&
        !isLongLifeCondimentItem(item) &&
        !isShelfStableNonCriticalItem(item) &&
        isItemUrgentOrCriticalFood(item, { includeOpen: true, refIso: effectiveTodayIso })
    );
    const { schedulable: schedulableUrgent } = partitionUnscheduledUrgentPantryItems(
      activeUrgentItems,
      {
        preferences: mergedPrefs,
        excludedRules,
        equipment,
        todayIso: effectiveTodayIso,
      }
    );
    const mustIncludePantryIds = schedulableUrgent.slice(0, 20).map((i) => i.id);
    const snapshotReserved = currentPlan?.reservedRecipesSnapshot ?? [];
    const samePlanStart = Boolean(currentPlan?.days?.[0]?.dateIso && currentPlan.days[0].dateIso === safeStartIso);
    const shouldMergeSnapshot =
      !explicitlyClearedReservedRef.current &&
      applyMode === 'replace' &&
      samePlanStart &&
      snapshotReserved.length > 0;
    const effectiveReservedRecipes: ReservedRecipe[] = (() => {
      if (!shouldMergeSnapshot) return reservedRecipes;
      const merged: ReservedRecipe[] = [...reservedRecipes];
      const seenKeys = new Set(
        merged.map((r) => `${r.id}::${r.recipe.title.trim().toLowerCase()}`)
      );
      const seenIds = new Set(merged.map((r) => r.id));
      const seenTitles = new Set(merged.map((r) => r.recipe.title.trim().toLowerCase()));
      for (const snap of snapshotReserved) {
        const titleKey = snap.recipe.title.trim().toLowerCase();
        if (seenIds.has(snap.id) || seenTitles.has(titleKey) || seenKeys.has(`${snap.id}::${titleKey}`)) {
          continue;
        }
        seenIds.add(snap.id);
        seenTitles.add(titleKey);
        seenKeys.add(`${snap.id}::${titleKey}`);
        merged.push(snap);
      }
      return merged;
    })();
    try {
      const planInput: GuidedPlanInput = {
        startDateIso: safeStartIso,
        planDaysCount,
        planBudgetEur,
        slotConfigs: mealSlots,
        workSchedule,
        shoppingSchedule,
        calendarDays,
        inventory,
        offers,
        preferences: mergedPrefs,
        excludedRules,
        cookedComponents,
        stapleRules,
        equipment,
        scenario: activeScenario,
        todayIso: effectiveTodayIso,
        goals: effectiveGoals,
        mustIncludePantryIds,
        skippedBuyKeys: currentPlan?.skippedBuyKeys,
        offerOverrides: currentPlan?.offerOverrides,
        diversityFocus,
        reservedRecipes: effectiveReservedRecipes,
        ignoreCalendarAwayModes: true,
        ignoreCalendarDisabledSlots: true,
        ...(clearedAwayDates.length > 0 ? { clearedAwayDates } : {}),
      };
      const generated = generateGuidedMealPlan(planInput);
      if (effectiveReservedRecipes.length > 0 && !opts?.bypassBudgetConflict) {
        const analysis = analyzeReservedBudgetConflict({
          input: planInput,
          generatedPlan: generated,
          reservedRecipes: effectiveReservedRecipes,
        });
        if (analysis.hasConflict) {
          setBudgetConflict({
            analysis,
            input: planInput,
            originalReserved: effectiveReservedRecipes,
            committedPlaces,
            excludedIds: [],
          });
          return;
        }
      }
      applyGeneratedPlanNow(generated, committedPlaces);
    } catch (err) {
      setGenError(
        err instanceof Error && err.message
          ? `Planung fehlgeschlagen: ${err.message}`
          : 'Plan konnte nicht erzeugt werden. Bitte Datum und Eingaben prüfen.'
      );
    }
  }

  function toggleExcludedReservedInConflict(reservedId: string) {
    if (!budgetConflict) return;
    const baseReserved =
      budgetConflict.originalReserved.length > 0
        ? budgetConflict.originalReserved
        : reservedRecipes;
    const nextExcluded = budgetConflict.excludedIds.includes(reservedId)
      ? budgetConflict.excludedIds.filter((id) => id !== reservedId)
      : [...budgetConflict.excludedIds, reservedId];
    const remainingReserved = baseReserved.filter((r) => !nextExcluded.includes(r.id));
    const nextInput: GuidedPlanInput = {
      ...budgetConflict.input,
      reservedRecipes: remainingReserved,
    };
    const nextPlan = generateGuidedMealPlan(nextInput);
    const nextAnalysis = analyzeReservedBudgetConflict({
      input: nextInput,
      generatedPlan: nextPlan,
      reservedRecipes: baseReserved,
      excludedReservedIds: nextExcluded,
    });
    setBudgetConflict({
      ...budgetConflict,
      excludedIds: nextExcluded,
      analysis: nextAnalysis,
    });
  }

  const enabledSlotCount = mealSlots.filter((s) => s.enabled).length;
  const favCount = Object.values(localStorePlaces).filter((p) => p.isFavorite).length;
  const staleDistanceCount = Object.values(localStorePlaces).filter((p) => p.distanceIsStale).length;
  const activePresetMeta = SHIFT_PRESET_META.find((p) => p.preset === workSchedule.preset);
  const safeStartDateIso = normalizeIsoDate(startDateIso, todayIso);
  const planDateDescriptors = useMemo(
    () => buildPlanDateDescriptors(safeStartDateIso, planDaysCount),
    [safeStartDateIso, planDaysCount]
  );
  const awayDatesInWindow = useMemo(() => {
    return planDateDescriptors.filter((desc) => Boolean(workSchedule.dateAwayModes?.[desc.dateIso]));
  }, [planDateDescriptors, workSchedule.dateAwayModes]);
  const hasAnyDateOverride = useMemo(() => {
    const planDates = new Set(planDateDescriptors.map((d) => d.dateIso));
    return (
      Object.keys(workSchedule.dateScheduleTypes ?? {}).some((k) => planDates.has(k)) ||
      Object.keys(workSchedule.dateDisabledSlots ?? {}).some((k) => planDates.has(k)) ||
      Object.keys(workSchedule.dateAwayModes ?? {}).some((k) => planDates.has(k)) ||
      Object.keys(workSchedule.dateServings ?? {}).some((k) => planDates.has(k))
    );
  }, [planDateDescriptors, workSchedule]);
  const week2CustomCount = useMemo(() => {
    return planDateDescriptors.filter((d) => {
      if (d.weekIndex !== 2) return false;
      return Boolean(
        workSchedule.dateScheduleTypes?.[d.dateIso] ||
          workSchedule.dateDisabledSlots?.[d.dateIso] ||
          workSchedule.dateAwayModes?.[d.dateIso] ||
          workSchedule.dateServings?.[d.dateIso]
      );
    }).length;
  }, [planDateDescriptors, workSchedule]);
  const staplePreview = useMemo(
    () =>
      expanded && step === 3 && stapleRules.length > 0
        ? evaluatePlanStapleAdvisories({
            stapleRules,
            inventory,
            offers,
            preferences,
            todayIso,
            strictCheapOffersOnly: goals.strictCheapOffersOnly,
          })
        : [],
    [expanded, step, stapleRules, inventory, offers, preferences, todayIso, goals.strictCheapOffersOnly]
  );
  const stockedStapleCount = staplePreview.filter((a) => a.status === 'stocked').length;
  const cheapStapleCount = staplePreview.filter((a) => a.status === 'buy_offer_now').length;
  const waitingStapleCount = staplePreview.filter((a) => a.status === 'waiting_for_offer').length;
  const compactMode = hasExistingPlan && !expanded;

  const windowOffersCount = useMemo(
    () => countOffersCoveringDateRange(offers, startDateIso || todayIso, planDaysCount),
    [offers, planDaysCount, startDateIso, todayIso]
  );

  const nextUnplannedShort = `${nextUnplannedIso.slice(8, 10)}.${nextUnplannedIso.slice(5, 7)}.`;
  const primaryActionLabel = hasActivePlan
    ? applyMode === 'append'
      ? `Ab ${nextUnplannedShort} anhängen`
      : 'Neu ersetzen'
    : compactMode
      ? 'Neu erzeugen'
      : 'Smart-Plan erzeugen';

  return (
    <section id="guided-plan-wizard" className="scroll-mt-36 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/12 overflow-hidden">
      <div className={compactMode ? 'px-3.5 py-2 flex flex-wrap items-center justify-between gap-2' : 'px-4 py-2.5 flex flex-wrap items-center justify-between gap-3'}>
        <div className="flex items-center gap-2.5 min-w-0">
          <span className={`${compactMode ? 'h-7 w-7' : 'h-8 w-8'} rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 flex items-center justify-center shrink-0`}>
            <Wand2 className="w-3.5 h-3.5 text-[#DE6B9C]" />
          </span>
          <div className="min-w-0">
            {compactMode ? (
              <p className="text-xs text-[#CFC1CB] truncate tabular-nums">
                <strong className="font-semibold text-[#F5EFF3]">Plan-Assistent</strong>
                {' · '}
                {PLAN_SCENARIO_META.find((m) => m.key === scenario)?.shortLabel ?? 'Ausgewogen'} ·{' '}
                {planDaysCount} Tage · {defaultServings} P. · {formatEur(planBudgetEur)} Budget
                {strictBudgetEnforcement ? (
                  <span className="text-[#E4B45C] font-medium"> (strikt)</span>
                ) : null}
                {hasActivePlan && applyMode === 'append' ? (
                  <span className="text-[#6EC494] font-medium"> · ab {nextUnplannedShort} anhängen</span>
                ) : null}
              </p>
            ) : (
              <>
                <h2 className="text-sm font-semibold text-[#F5EFF3]">
                  Plan-Assistent
                </h2>
                <p className="text-xs text-[#A896A3] truncate tabular-nums">
                  {PLAN_SCENARIO_META.find((m) => m.key === scenario)?.shortLabel ?? 'Ausgewogen'} ·{' '}
                  {planDaysCount} Tage · {defaultServings} P. · {formatEur(planBudgetEur)} Budget
                  {strictBudgetEnforcement ? ' (strikt)' : ''} · {enabledSlotCount} Essenszeiten
                  {urgentInventoryCount > 0 ? ` · ${urgentInventoryCount} dringende Vorräte` : ''}
                </p>
              </>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className={`${compactMode ? 'h-7 px-2.5' : 'h-8 px-3'} rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#F5EFF3]/30 text-xs font-medium text-[#F5EFF3] cursor-pointer`}
          >
            {expanded ? 'Zuklappen' : compactMode ? 'Plan anpassen' : 'Anpassen (3 Schritte)'}
          </button>
          <button
            type="button"
            onClick={() => {
              applyScenarioSelection('simple_basic');
              runGuidedGeneration({ scenarioOverride: 'simple_basic' });
            }}
            title="Erstellt direkt einen unkomplizierten Basic-Plan aus Vorrat & schnellen Alltagsgerichten"
            className={`${compactMode ? 'h-7 px-2.5' : 'h-8 px-3'} inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#6EC494]/55 text-xs font-medium text-[#CFC1CB] hover:text-[#6EC494] cursor-pointer`}
          >
            <Wand2 className="w-3.5 h-3.5 text-[#6EC494]" />
            Basic-Plan
          </button>
          <button
            type="button"
            onClick={() => runGuidedGeneration()}
            className={`${compactMode ? 'h-7 px-3' : 'h-8 px-3.5'} inline-flex items-center gap-1.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] cursor-pointer whitespace-nowrap`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            {primaryActionLabel}
          </button>
        </div>
      </div>

      {genError && (
        <div role="alert" className="px-4 py-2 bg-[#E66A6A]/15 border-t border-[#E66A6A]/35 text-xs text-[#F5C2C2] flex items-center justify-between gap-2">
          <span>{genError}</span>
          <button
            type="button"
            onClick={() => setGenError(null)}
            className="text-[11px] underline cursor-pointer shrink-0"
          >
            Schließen
          </button>
        </div>
      )}

      {budgetConflict && (
        <div
          role="region"
          aria-label="Budget-Konflikt mit vorgemerkten Rezepten lösen"
          className="px-4 py-3.5 border-t border-[#E4B45C]/45 bg-[#2A1C16]/85 space-y-3 text-xs"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1">
              <p className="font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-[#E4B45C] shrink-0" />
                {!budgetConflict.analysis.hasConflict
                  ? 'Passt jetzt in dein Budget!'
                  : budgetConflict.analysis.conflictKind === 'budget_overrun'
                    ? 'Vorgemerkte Rezepte überschreiten dein Budget'
                    : budgetConflict.analysis.conflictKind === 'unassigned_reserved'
                      ? 'Nicht alle vorgemerkten Rezepte passen in die freien Tage'
                      : 'Einige aktive Essenszeiten blieben ohne Rezept'}
              </p>
              <p className="text-[#E6D6CE] leading-relaxed">
                {budgetConflict.analysis.hasConflict
                  ? budgetConflict.analysis.reasonText
                  : `Mit deiner Auswahl liegt die geschätzte Woche bei ca. ${formatEur(budgetConflict.analysis.cheapestPlan.estimatedTotalEur)} (Budget: ${formatEur(budgetConflict.analysis.currentBudgetEur)}).`}
              </p>
            </div>
            <button
              type="button"
              aria-label="Konflikt-Dialog schließen"
              onClick={() => setBudgetConflict(null)}
              className="w-7 h-7 rounded-md text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] text-[#CFC1CB]">
              Wähle ab, welche vorgemerkten Gerichte diesmal pausieren sollen (Kosten aktualisieren
              sich sofort):
            </p>
            <div className="space-y-1.5">
              {budgetConflict.originalReserved.map((r) => {
                const isExcluded = budgetConflict.excludedIds.includes(r.id);
                const costInfo = budgetConflict.analysis.perRecipeCosts.find(
                  (c) => c.reservedId === r.id
                );
                const extraDisplay = costInfo
                  ? `ca. ${formatEur(costInfo.estimatedExtraCostEur)} extra`
                  : '';
                return (
                  <label
                    key={r.id}
                    className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 cursor-pointer transition-colors ${
                      isExcluded
                        ? 'bg-[#18121B]/70 border-[#F5EFF3]/10 text-[#A896A3] line-through'
                        : 'bg-[#1D1620] border-[#F5EFF3]/15 text-[#F5EFF3]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={!isExcluded}
                        onChange={() => toggleExcludedReservedInConflict(r.id)}
                        className="accent-[#C94B82] shrink-0"
                      />
                      <span className="truncate font-medium">{r.recipe.title}</span>
                    </span>
                    <span className="text-[11px] tabular-nums shrink-0 text-[#E4B45C]">
                      {isExcluded ? 'pausiert' : extraDisplay}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {budgetConflict.analysis.hasConflict &&
            budgetConflict.analysis.bestFitWithinBudget &&
            budgetConflict.analysis.bestFitWithinBudget.droppedIds.length > 0 && (
              <p className="text-[11px] text-[#8DD8AE] bg-[#6EC494]/10 border border-[#6EC494]/30 rounded-lg px-3 py-2">
                {budgetConflict.analysis.bestFitWithinBudget.keptIds.length > 0 ? (
                  <>
                    <strong>Vorschlag im Budget:</strong>{' '}
                    {budgetConflict.analysis.bestFitWithinBudget.keptIds.length} von{' '}
                    {budgetConflict.analysis.activeReservedCount} vorgemerkten behalten (ca.{' '}
                    {formatEur(budgetConflict.analysis.bestFitWithinBudget.totalEur)}). Verworfen:{' '}
                    {budgetConflict.analysis.bestFitWithinBudget.droppedTitles.join(', ')}.
                  </>
                ) : (
                  <>
                    <strong>Budget-Vorschlag:</strong> Ohne die zu teuren Vormerkungen (
                    {budgetConflict.analysis.bestFitWithinBudget.droppedTitles.join(', ')}) kostet
                    die günstigste Woche ca.{' '}
                    {formatEur(budgetConflict.analysis.bestFitWithinBudget.totalEur)}.
                  </>
                )}
              </p>
            )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {budgetConflict.analysis.hasConflict &&
              budgetConflict.analysis.bestFitWithinBudget &&
              budgetConflict.analysis.bestFitWithinBudget.droppedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const bf = budgetConflict.analysis.bestFitWithinBudget!;
                    applyGeneratedPlanNow(
                      {
                        ...bf.plan,
                        planBudgetEur: budgetConflict.analysis.currentBudgetEur,
                      },
                      budgetConflict.committedPlaces
                    );
                  }}
                  className="h-9 px-3.5 rounded-lg bg-[#6EC494] hover:bg-[#8DD8AE] text-xs font-semibold text-[#141016] cursor-pointer tabular-nums"
                >
                  {budgetConflict.analysis.bestFitWithinBudget.keptIds.length > 0
                    ? `${budgetConflict.analysis.bestFitWithinBudget.fitsBudget ? 'Im Budget bleiben' : 'Günstigste Auswahl'} (${budgetConflict.analysis.bestFitWithinBudget.keptIds.length}/${budgetConflict.analysis.activeReservedCount} behalten · ca. ${formatEur(budgetConflict.analysis.bestFitWithinBudget.totalEur)})`
                    : `Ohne Vormerkungen erstellen (ca. ${formatEur(budgetConflict.analysis.bestFitWithinBudget.totalEur)})`}
                </button>
              )}
            {budgetConflict.analysis.hasConflict &&
              budgetConflict.analysis.conflictKind === 'budget_overrun' &&
              budgetConflict.analysis.minRequiredBudgetEur >
                budgetConflict.analysis.currentBudgetEur + 0.01 && (
                <button
                  type="button"
                  onClick={() => {
                    const targetBudget = budgetConflict.analysis.minRequiredBudgetEur;
                    dirtyBudgetRef.current = true;
                    lastPropPlanBudgetRef.current = targetBudget;
                    setPlanBudgetEur(targetBudget);
                    applyGeneratedPlanNow(
                      { ...budgetConflict.analysis.cheapestPlan, planBudgetEur: targetBudget },
                      budgetConflict.committedPlaces
                    );
                  }}
                  className="h-9 px-3.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] cursor-pointer tabular-nums"
                >
                  Budget auf {formatEur(budgetConflict.analysis.minRequiredBudgetEur)} erhöhen &amp;
                  alle behalten
                </button>
              )}
            {(budgetConflict.excludedIds.length > 0 || !budgetConflict.analysis.hasConflict) && (
              <button
                type="button"
                onClick={() =>
                  applyGeneratedPlanNow(
                    budgetConflict.analysis.cheapestPlan,
                    budgetConflict.committedPlaces
                  )
                }
                className={`h-9 px-3.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  budgetConflict.analysis.hasConflict
                    ? 'bg-[#241B28] border border-[#6EC494]/50 text-[#8DD8AE] hover:bg-[#6EC494]/15'
                    : 'bg-[#6EC494] text-[#141016] hover:bg-[#8DD8AE]'
                }`}
              >
                {budgetConflict.excludedIds.length > 0
                  ? `Ohne ${budgetConflict.excludedIds.length} abgewählte erstellen`
                  : 'Plan erstellen'}
              </button>
            )}
            {budgetConflict.analysis.hasConflict && (
              <button
                type="button"
                onClick={() => {
                  const basePlan =
                    budgetConflict.analysis.cheapestPlan?.days?.length > 0
                      ? budgetConflict.analysis.cheapestPlan
                      : budgetConflict.analysis.generatedPlan;
                  const keptPlan: MealPlan = {
                    ...basePlan,
                    planBudgetEur: budgetConflict.analysis.currentBudgetEur,
                    constraintReport: basePlan.constraintReport
                      ? { ...basePlan.constraintReport, strictBudgetEnforced: false }
                      : undefined,
                  };
                  setStrictBudgetEnforcement(false);
                  dirtyStrictBudgetRef.current = true;
                  lastPropStrictBudgetRef.current = false;
                  applyGeneratedPlanNow(keptPlan, budgetConflict.committedPlaces);
                }}
                className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#E4B45C]/60 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer tabular-nums"
              >
                Trotzdem alle behalten (ca.{' '}
                {formatEur(
                  (budgetConflict.analysis.cheapestPlan?.estimatedTotalEur ??
                    budgetConflict.analysis.generatedPlan?.estimatedTotalEur) ||
                    0
                )}
                )
              </button>
            )}
          </div>
        </div>
      )}

      {windowOffersCount === 0 && (
        <div
          role="status"
          className="px-4 py-2 border-t border-[#E4B45C]/30 bg-[#E4B45C]/10 text-xs text-[#F3D393] flex items-start gap-2"
        >
          <AlertTriangle className="w-3.5 h-3.5 text-[#E4B45C] shrink-0 mt-0.5" />
          <span>
            Für diesen Zeitraum liegen noch keine Angebote vor — beim Erzeugen werden keine
            Angebotsrabatte berücksichtigt (reguläre Richtpreise &amp; Vorrat).
          </span>
        </div>
      )}

      {awayDatesInWindow.length > 0 && (
        <div className="px-4 py-2 border-t border-[#E4B45C]/25 bg-[#2A1C16]/60 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[#E9CE9A]">
            {awayDatesInWindow.length}{' '}
            {awayDatesInWindow.length === 1 ? 'Tag ist' : 'Tage sind'} als{' '}
            <strong className="text-[#F5EFF3]">Auswärts / Kein Kochen</strong> gesperrt (
            {awayDatesInWindow
              .slice(0, 4)
              .map((d) => `${d.weekdayShort} ${d.dateShort}`)
              .join(', ')}
            {awayDatesInWindow.length > 4 ? ` +${awayDatesInWindow.length - 4}` : ''}).
          </span>
          <button
            type="button"
            onClick={handleClearAllAwayInWindow}
            className="h-7 px-2.5 rounded-md bg-[#241B28] border border-[#E4B45C]/45 hover:border-[#E4B45C] text-[11px] font-semibold text-[#F5EFF3] cursor-pointer whitespace-nowrap"
          >
            Alle Tage einplanen (Auswärts aufheben)
          </button>
        </div>
      )}

      {reservedRecipes.length === 0 &&
        (currentPlan?.reservedRecipesSnapshot?.length ?? 0) > 0 &&
        onRestoreReservedRecipes && (
          <div className="px-4 py-2 border-t border-[#F5EFF3]/10 bg-[#18121B] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 text-[#CFC1CB]">
              <Bookmark className="w-3.5 h-3.5 text-[#DE6B9C]" />
              Dieser Plan enthält {currentPlan.reservedRecipesSnapshot!.length}{' '}
              {currentPlan.reservedRecipesSnapshot!.length === 1
                ? 'vorgemerktes Rezept'
                : 'vorgemerkte Rezepte'}
              .
            </span>
            <button
              type="button"
              onClick={() => {
                explicitlyClearedReservedRef.current = false;
                onRestoreReservedRecipes(currentPlan.reservedRecipesSnapshot!);
              }}
              className="h-7 px-2.5 rounded-md bg-[#241B28] border border-[#DE6B9C]/45 hover:border-[#DE6B9C] text-[11px] font-semibold text-[#F5EFF3] cursor-pointer whitespace-nowrap"
            >
              Für Neuplanung übernehmen ({currentPlan.reservedRecipesSnapshot!.length})
            </button>
          </div>
        )}

      {reservedRecipes.length > 0 && (
        <div className="px-4 py-2.5 border-t border-[#F5EFF3]/10 bg-[#18121B] space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#F5EFF3] tabular-nums">
              <Bookmark className="w-3.5 h-3.5 text-[#DE6B9C]" />
              Vorgemerkt ({reservedRecipes.length})
              <span className="font-normal text-[11px] text-[#A896A3] hidden sm:inline">
                · Werden zuerst eingeplant; offene Tage nutzen Reste &amp; Vorrat automatisch.
              </span>
            </span>
            {onClearReservedRecipes && reservedRecipes.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  explicitlyClearedReservedRef.current = true;
                  onClearReservedRecipes();
                }}
                className="text-[11px] text-[#A896A3] hover:text-[#E66A6A] cursor-pointer"
              >
                Alle leeren
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {reservedRecipes.map((entry) => (
              <span
                key={entry.id}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#DE6B9C]/35 px-2.5 py-1 text-[11px] text-[#F5EFF3]"
              >
                <span className="font-medium truncate max-w-[260px] sm:max-w-[420px]">{entry.recipe.title}</span>
                <span className="text-[#DE6B9C] shrink-0">
                  {formatReservedDayLabel(entry.preferredDateIso, todayIso)}
                </span>
                {onRemoveReservedRecipe && (
                  <button
                    type="button"
                    onClick={() => onRemoveReservedRecipe(entry.id)}
                    aria-label={`${entry.recipe.title} aus Vormerkliste entfernen`}
                    className="text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
        </div>
      )}

      {expanded && (
        <div className="p-4 border-t border-[#F5EFF3]/10 space-y-4">
          {/* Step switcher */}
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                [1, '1. Zeitraum & Budget'],
                [2, '2. Essenszeiten & Schicht'],
                [3, '3. Märkte & Kalender'],
              ] as const
            ).map(([idx, label]) => (
              <button
                key={idx}
                type="button"
                onClick={() => setStep(idx)}
                className={`min-h-[2.75rem] h-auto px-2 py-1.5 rounded-lg border text-[11px] sm:text-xs font-medium leading-tight text-center flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                  step === idx
                    ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                    : 'bg-[#18121B] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {hasActivePlan && (
            <div className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/12 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="inline-flex flex-wrap rounded-md bg-[#120D15] p-0.5 border border-[#F5EFF3]/10">
                <button
                  type="button"
                  onClick={() => {
                    dirtyApplyModeRef.current = true;
                    dirtyStartDateRef.current = false;
                    setApplyMode('append');
                    setStartDateIso(nextUnplannedIso);
                  }}
                  aria-pressed={applyMode === 'append'}
                  className={`h-7 px-2.5 rounded font-medium cursor-pointer transition-colors whitespace-nowrap ${
                    applyMode === 'append'
                      ? 'bg-[#6D214F] text-[#F5EFF3]'
                      : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  Ab {nextUnplannedShort} anhängen
                </button>
                <button
                  type="button"
                  onClick={() => {
                    dirtyApplyModeRef.current = true;
                    dirtyStartDateRef.current = false;
                    setApplyMode('replace');
                    setStartDateIso(normalizeIsoDate(todayIso));
                  }}
                  aria-pressed={applyMode === 'replace'}
                  className={`h-7 px-2.5 rounded font-medium cursor-pointer transition-colors whitespace-nowrap ${
                    applyMode === 'replace'
                      ? 'bg-[#9E2A2B] text-[#F5EFF3]'
                      : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  Bestehenden Plan ersetzen
                </button>
              </div>
              <span className={`text-[11px] ${applyMode === 'replace' ? 'text-[#F5C2C2]' : 'text-[#A896A3]'}`}>
                {applyMode === 'append'
                  ? `Aktiver Plan bleibt unberührt · neue Tage erscheinen als Entwurf ab ${nextUnplannedShort}`
                  : 'Achtung: Überschreibt den bestehenden Plan ab Startdatum'}
              </span>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              {/* Scenario switcher */}
              <div className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F5EFF3]">
                    Planungs-Szenario wählen
                  </span>
                  <span className="text-[11px] text-[#A896A3] tabular-nums">
                    Live-Basis: {inventory.filter((i) => i.quantity > 0).length} Vorratsartikel ({urgentInventoryCount} dringend/offen)
                    {activeOccasionCount > 0 ? ` · ${activeOccasionCount} Anlass-Regeln` : ''}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-1.5">
                  {PLAN_SCENARIO_META.map((sc) => {
                    const active = scenario === sc.key;
                    return (
                      <button
                        key={sc.key}
                        type="button"
                        onClick={() => applyScenarioSelection(sc.key)}
                        title={sc.description}
                        className={`rounded-lg border px-2.5 py-2 text-left cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                            : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                        }`}
                      >
                        <span className="block text-[11px] font-semibold truncate">{sc.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[#CFC1CB]">
                  {PLAN_SCENARIO_META.find((sc) => sc.key === scenario)?.description}
                </p>
                <div className="pt-2 border-t border-[#F5EFF3]/[0.07] flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#CFC1CB]">
                    Fertiggerichte &amp; TK zum Aufwärmen (z. B. Pizza, Flammkuchen, Maultaschen):
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['busy_only', 'Bei Stress / wenig Zeit'],
                        ['always', 'Gerne öfter einplanen'],
                        ['off', 'Nur frisch kochen'],
                      ] as const
                    ).map(([modeKey, lbl]) => (
                      <button
                        key={modeKey}
                        type="button"
                        onClick={() => {
                          dirtyConvenienceModeRef.current = true;
                          setConvenienceMode(modeKey);
                        }}
                        className={`h-7 px-2.5 rounded-md text-[11px] font-medium border cursor-pointer transition-colors ${
                          convenienceMode === modeKey
                            ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                            : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="pt-2 border-t border-[#F5EFF3]/[0.07] space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#CFC1CB]">
                      Abwechslung gilt für:
                    </span>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Abwechslung gilt für">
                      {(
                        [
                          [
                            'dinner',
                            'Abends',
                            'Nur Abendessen wechselt täglich — Frühstück & Mittag dürfen sich wiederholen.',
                          ],
                          [
                            'main',
                            'Hauptgerichte',
                            'Mittag- & Abendessen wechseln täglich — leichte Mahlzeiten (z. B. Toast/Frühstück) dürfen sich wiederholen.',
                          ],
                          [
                            'all',
                            'Alle Mahlzeiten',
                            'Frühstück, Mittag- und Abendessen wechseln täglich für maximale Vielfalt.',
                          ],
                          [
                            'relaxed',
                            'Entspannt',
                            'Wiederholungen sind überall erlaubt — ideal für Reste, Favoriten oder wenig Aufwand.',
                          ],
                        ] as const
                      ).map(([divKey, lbl, hint]) => (
                        <button
                          key={divKey}
                          type="button"
                          aria-pressed={diversityFocus === divKey}
                          title={hint}
                          onClick={() => {
                            dirtyDiversityFocusRef.current = true;
                            setDiversityFocus(divKey);
                          }}
                          className={`h-7 px-2.5 rounded-md text-[11px] font-medium border cursor-pointer transition-colors ${
                            diversityFocus === divKey
                              ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                              : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="text-[11px] text-[#A896A3] leading-snug">
                    {diversityFocus === 'dinner'
                      ? 'Nur das Abendessen wechselt täglich — Frühstück und Mittagessen dürfen sich wiederholen.'
                      : diversityFocus === 'all'
                        ? 'Frühstück, Mittag- und Abendessen wechseln täglich — maximale Vielfalt im ganzen Plan.'
                        : diversityFocus === 'relaxed'
                          ? 'Wiederholungen sind in allen Mahlzeiten erlaubt — praktisch für Reste, Lieblingsgerichte oder wenig Aufwand.'
                          : 'Mittag- und Abendessen wechseln täglich — nur leichte Mahlzeiten (z. B. Toast oder Frühstück) dürfen sich wiederholen.'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 p-3 space-y-2">
                  <label className="text-xs font-medium text-[#CFC1CB] block">
                    Planungs-Länge ({planDaysCount} Tage)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {[3, 7, 14, 21, 28].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => updateDaysCount(d)}
                        className={`h-7 px-2.5 rounded-md text-xs font-medium cursor-pointer border ${
                          planDaysCount === d
                            ? 'bg-[#C94B82] border-[#C94B82] text-[#F5EFF3]'
                            : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB]'
                        }`}
                      >
                        {d % 7 === 0 ? `${d / 7} W. (${d} T.)` : `${d} T.`}
                      </button>
                    ))}
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={28}
                    value={planDaysCount}
                    onChange={(e) => updateDaysCount(Number(e.target.value))}
                    aria-label="Planungstage"
                    className="w-full accent-[#C94B82]"
                  />
                </div>

                <div className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 p-3 space-y-2">
                  <label className="text-xs font-medium text-[#CFC1CB] block tabular-nums">
                    Einkaufs-Budget ohne Vorrat ({formatEur(planBudgetEur)} · ≈ {formatEur(planBudgetEur / Math.max(1, planDaysCount))}/Tag)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {[25, 40, 60, 85, 110].map((b) => (
                      <button
                        key={b}
                        type="button"
                        onClick={() => {
                          dirtyBudgetRef.current = true;
                          setPlanBudgetEur(b);
                        }}
                        className={`h-7 px-2.5 rounded-md text-xs font-medium cursor-pointer border ${
                          Math.round(planBudgetEur) === b
                            ? 'bg-[#C94B82] border-[#C94B82] text-[#F5EFF3]'
                            : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB]'
                        }`}
                      >
                        {b} €
                      </button>
                    ))}
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={Math.max(180, Math.ceil(planBudgetEur / 10) * 10)}
                    step={5}
                    value={planBudgetEur}
                    onChange={(e) => {
                      dirtyBudgetRef.current = true;
                      setPlanBudgetEur(Number(e.target.value));
                    }}
                    aria-label="Plan-Budget"
                    className="w-full accent-[#C94B82]"
                  />
                  {planBudgetEur / Math.max(1, planDaysCount) < 3.0 && (
                    <button
                      type="button"
                      onClick={() => {
                        dirtyBudgetRef.current = false;
                        setPlanBudgetEur(Math.max(15, Math.min(180, Math.round((planDaysCount * 6.5) / 5) * 5)));
                      }}
                      className="text-[11px] text-[#E4B45C] hover:underline cursor-pointer text-left"
                    >
                      Tipp: Sehr knapp für {planDaysCount} Tage — auf {Math.max(15, Math.min(180, Math.round((planDaysCount * 6.5) / 5) * 5))} € anpassen
                    </button>
                  )}
                  <label className="inline-flex items-center gap-2 text-[11px] text-[#CFC1CB] cursor-pointer pt-0.5">
                    <input
                      type="checkbox"
                      checked={strictBudgetEnforcement}
                      onChange={(e) => {
                        dirtyStrictBudgetRef.current = true;
                        setStrictBudgetEnforcement(e.target.checked);
                        if (e.target.checked) {
                          setGoals((prev) => ({
                            ...prev,
                            prioritizePantry: true,
                            tightBudgetMode: true,
                          }));
                        }
                      }}
                      className="accent-[#C94B82]"
                    />
                    <span className={strictBudgetEnforcement ? 'text-[#F5EFF3] font-medium' : ''}>
                      Budget strikt einhalten (max. {formatEur(planBudgetEur)})
                    </span>
                  </label>
                  {strictBudgetEnforcement && (
                    <p className="text-[11px] text-[#6EC494]/90 leading-snug">
                      Aktiv: Bevorzugt Vorrat &amp; günstige Angebote und tauscht teure Gerichte automatisch gegen Spar-Alternativen, bis das Limit erreicht ist.
                    </p>
                  )}
                </div>

                <div className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 p-3 space-y-2.5">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label htmlFor="wizard-start-date" className="text-xs font-medium text-[#CFC1CB]">
                        Startdatum
                      </label>
                      {hasActivePlan && applyMode === 'append' ? (
                        startDateIso !== nextUnplannedIso ? (
                          <button
                            type="button"
                            onClick={() => {
                              dirtyStartDateRef.current = false;
                              setStartDateIso(nextUnplannedIso);
                            }}
                            className="text-[11px] font-medium text-[#DE6B9C] hover:underline cursor-pointer"
                          >
                            Erstes freies Datum ({nextUnplannedShort})
                          </button>
                        ) : (
                          <span className="text-[11px] font-medium text-[#6EC494]">
                            Frei ab {nextUnplannedShort}
                          </span>
                        )
                      ) : startDateIso !== normalizeIsoDate(todayIso) ? (
                        <button
                          type="button"
                          onClick={() => {
                            dirtyStartDateRef.current = false;
                            setStartDateIso(normalizeIsoDate(todayIso));
                          }}
                          className="text-[11px] font-medium text-[#DE6B9C] hover:underline cursor-pointer"
                        >
                          Ab Heute setzen
                        </button>
                      ) : (
                        <span className="text-[11px] font-medium text-[#6EC494]">Ab Heute</span>
                      )}
                    </div>
                    <input
                      id="wizard-start-date"
                      type="date"
                      value={startDateIso}
                      onChange={(e) => {
                        dirtyStartDateRef.current = true;
                        setStartDateIso(e.target.value);
                      }}
                      onBlur={(e) => {
                        const normalized = normalizeIsoDate(e.target.value, todayIso);
                        dirtyStartDateRef.current = normalized !== normalizeIsoDate(todayIso);
                        setStartDateIso(normalized);
                      }}
                      className="w-full h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/15 px-2.5 text-xs text-[#F5EFF3]"
                    />
                  </div>
                  <div className="pt-1 border-t border-[#F5EFF3]/[0.07]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#CFC1CB]">Standard-Portionen</span>
                      <div className="inline-flex items-center rounded-md bg-[#241B28] border border-[#F5EFF3]/15 h-7">
                        <button
                          type="button"
                          aria-label="Standard-Portionen verringern"
                          onClick={() => {
                            dirtyServingsRef.current = true;
                            setDefaultServings((v) => Math.max(1, v - 1));
                          }}
                          className="h-full px-2 text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="px-2 text-xs font-semibold text-[#F5EFF3] tabular-nums whitespace-nowrap">
                          {defaultServings} P.
                        </span>
                        <button
                          type="button"
                          aria-label="Standard-Portionen erhöhen"
                          onClick={() => {
                            dirtyServingsRef.current = true;
                            setDefaultServings((v) => Math.min(12, v + 1));
                          }}
                          className="h-full px-2 text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <p className="mt-1 text-[11px] text-[#A896A3]">
                      Standard für normale Tage (in Schritt 2 pro Tag anpassbar). Abwesende Tage bleiben frei.
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F5EFF3]">
                    Einkaufs-Rhythmus &amp; Frische-Schutz
                  </span>
                  <span className="text-[11px] text-[#A896A3]">
                    {planDaysCount > 7
                      ? `Bei ${planDaysCount} Tagen werden frische Zutaten automatisch auf passende Einkaufstage aufgeteilt`
                      : 'Bestimmt, wann frische vs. haltbare Zutaten eingekauft werden'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['auto_fresh', 'Auto (Frische)'],
                      ['twice_weekly', '2× pro Woche'],
                      ['weekly_once', '1× pro Woche'],
                      ['custom_days', 'Feste Wochentage'],
                    ] as Array<[ShoppingCadenceMode, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        dirtyShoppingScheduleRef.current = true;
                        setShoppingSchedule((prev) => ({
                          ...prev,
                          mode,
                          customTripDates: undefined,
                        }));
                      }}
                      className={`h-7 px-2.5 rounded-md text-xs font-medium cursor-pointer border ${
                        shoppingSchedule.mode === mode
                          ? 'bg-[#C94B82] border-[#C94B82] text-[#F5EFF3]'
                          : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="text-[11px] text-[#A896A3] mr-1">
                    {shoppingSchedule.mode === 'custom_days'
                      ? 'Einkaufstage:'
                      : 'Wunsch-Wochentage:'}
                  </span>
                  <button
                    type="button"
                    aria-pressed={(shoppingSchedule.preferredWeekdays ?? []).length === 0}
                    onClick={() => {
                      dirtyShoppingScheduleRef.current = true;
                      setShoppingSchedule((prev) => ({
                        ...prev,
                        preferredWeekdays: [],
                        customTripDates: undefined,
                      }));
                    }}
                    className={`h-6 px-2 rounded text-[11px] font-medium cursor-pointer border ${
                      (shoppingSchedule.preferredWeekdays ?? []).length === 0
                        ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                        : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#A896A3] hover:text-[#F5EFF3]'
                    }`}
                  >
                    Egal
                  </button>
                  {WEEKDAY_BUTTONS.map((wb) => {
                    const active = (shoppingSchedule.preferredWeekdays ?? []).includes(wb.key);
                    const isSunday = wb.key === '7';
                    return (
                      <button
                        key={wb.key}
                        type="button"
                        aria-pressed={active}
                        title={
                          isSunday
                            ? 'Sonntag: reguläre Supermärkte sind in Deutschland geschlossen'
                            : undefined
                        }
                        onClick={() => {
                          dirtyShoppingScheduleRef.current = true;
                          setShoppingSchedule((prev) => {
                            const cur = prev.preferredWeekdays ?? [];
                            const next = cur.includes(wb.key)
                              ? cur.filter((d) => d !== wb.key)
                              : [...cur, wb.key].sort();
                            return {
                              ...prev,
                              preferredWeekdays: next,
                              customTripDates: undefined,
                            };
                          });
                        }}
                        className={`h-6 w-8 rounded text-[11px] font-medium cursor-pointer border ${
                          active
                            ? isSunday
                              ? 'bg-[#3B2620] border-[#E4B45C]/60 text-[#F5E0B5]'
                              : 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                            : isSunday
                              ? 'bg-[#140F17] border-[#F5EFF3]/[0.06] text-[#7D6C78] line-through hover:text-[#E4B45C]'
                              : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#A896A3] hover:text-[#F5EFF3]'
                        }`}
                      >
                        {wb.label}
                      </button>
                    );
                  })}
                  <span className="text-[10px] text-[#A896A3] ml-1">
                    {(shoppingSchedule.preferredWeekdays ?? []).includes('7')
                      ? 'So nur für verkaufsoffenen Sonntag / Spätkauf'
                      : (shoppingSchedule.preferredWeekdays ?? []).length === 0
                        ? 'Keine Präferenz · So & Feiertage automatisch frei'
                        : 'So & Feiertage werden automatisch übersprungen'}
                  </span>
                </div>
                {planDaysCount > 7 && shoppingSchedule.mode === 'weekly_once' && (
                  <p className="text-[11px] text-[#E4B45C]">
                    Hinweis: Bei {planDaysCount} Tagen und nur 1 Einkauf pro Woche erhalten leicht verderbliche Zutaten (Fisch, Fleisch, Blattspinat) eine Haltbarkeits-Warnung.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {(
                  [
                    ['prioritizePantry', 'Vorräte & Rettung zuerst', 'Dringendes & Angebrochenes verbrauchen'],
                    ['prioritizeOffersAndFavorites', 'Angebote & Lieblingsmärkte', `${activeFoodOffers.length} frische Deals einbeziehen`],
                    ['strictCheapOffersOnly', 'Grundzutaten nur als Angebot', 'Fehlende Basis-Vorräte nur bei Rabatt kaufen, sonst abwarten'],
                    ['balanceDailyNutrients', 'Abendessen-Ausgleich', 'Fehlendes Eiweiß & Gemüse abends auffüllen'],
                    ['tightBudgetMode', 'Maximal sparsam', 'Sehr günstige Basiskost & 0-€-Vorratstage bevorzugen'],
                    ['focusBatchMode', 'Fokus & Vorkochen', 'Ideal beim Entwickeln/Lernen: wenige Koch-Unterbrechungen'],
                  ] as const
                ).map(([key, title, desc]) => {
                  const active = goals[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setGoals((prev) => ({ ...prev, [key]: !prev[key] }))}
                      className={`text-left rounded-lg border p-2.5 cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#241B28] border-[#6EC494]/50'
                          : 'bg-[#18121B] border-[#F5EFF3]/10 opacity-75'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#F5EFF3]">{title}</span>
                        <span
                          className={`h-4 w-4 rounded flex items-center justify-center shrink-0 ${
                            active ? 'bg-[#6EC494] text-[#120F14]' : 'bg-[#241B28] border border-[#F5EFF3]/20'
                          }`}
                        >
                          {active && <Check className="w-3 h-3" />}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#A896A3]">{desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 2 && (() => {
            const earlyBreakfastEnabled = mealSlots.some((s) => s.slotType === 'breakfast' && s.enabled);
            const lunchSlotCfg = mealSlots.find((s) => s.slotType === 'lunch' && s.enabled);
            const lunchAllowed = lunchSlotCfg?.allowedMealTypes ?? [];
            const lunchAllowsBreakfast = lunchAllowed.includes('breakfast');
            const lunchOnlyBreakfast = lunchAllowsBreakfast && !lunchAllowed.includes('lunch');
            const activeRhythm: EatingRhythmPreset =
              !earlyBreakfastEnabled && !lunchSlotCfg
                ? 'one_meal_day'
                : !earlyBreakfastEnabled && lunchOnlyBreakfast
                  ? 'late_breakfast'
                  : !earlyBreakfastEnabled
                    ? 'two_meals_flex'
                    : 'classic_3';

            const overriddenDescriptors = planDateDescriptors.filter((desc) =>
              hasAnyDateOverrideForIso(desc.dateIso, workSchedule)
            );
            const activeExceptionDate =
              exceptionDateDraft && planDateDescriptors.some((d) => d.dateIso === exceptionDateDraft)
                ? exceptionDateDraft
                : planDateDescriptors[0]?.dateIso ?? safeStartDateIso;

            const clearSingleDateOverride = (dateIso: string) => {
              dirtyWorkScheduleRef.current = true;
              setWorkSchedule((prev) => {
                let next = setDateAwayOverride(prev, dateIso, null);
                next = setDateServingsOverride(next, dateIso, null);
                if (next.dateScheduleTypes?.[dateIso]) {
                  const copy = { ...next.dateScheduleTypes };
                  delete copy[dateIso];
                  next = { ...next, dateScheduleTypes: Object.keys(copy).length > 0 ? copy : undefined };
                }
                if (next.dateDisabledSlots?.[dateIso]) {
                  const copy = { ...next.dateDisabledSlots };
                  delete copy[dateIso];
                  next = { ...next, dateDisabledSlots: Object.keys(copy).length > 0 ? copy : undefined };
                }
                if (next.dateSlotServings?.[dateIso]) {
                  const copy = { ...next.dateSlotServings };
                  delete copy[dateIso];
                  next = { ...next, dateSlotServings: Object.keys(copy).length > 0 ? copy : undefined };
                }
                if (next.dateSlotAwayModes?.[dateIso]) {
                  const copy = { ...next.dateSlotAwayModes };
                  delete copy[dateIso];
                  next = { ...next, dateSlotAwayModes: Object.keys(copy).length > 0 ? copy : undefined };
                }
                if (next.dateSlotPaceModes?.[dateIso]) {
                  const copy = { ...next.dateSlotPaceModes };
                  delete copy[dateIso];
                  next = { ...next, dateSlotPaceModes: Object.keys(copy).length > 0 ? copy : undefined };
                }
                return next;
              });
            };

            const applyQuickException = (
              dateIso: string,
              kind: 'eating_out' | 'away' | 'guests' | 'busy' | 'focus'
            ) => {
              dirtyWorkScheduleRef.current = true;
              const enabledSlotIds = mealSlots.filter((s) => s.enabled).map((s) => s.id);
              const validScopedIds = exceptionScopeSlotIds.filter((id) => enabledSlotIds.includes(id));
              const targetServings = Math.min(12, defaultServings + Math.max(1, exceptionGuestDelta));

              if (validScopedIds.length > 0) {
                setWorkSchedule((prev) => {
                  let next = prev;
                  for (const slotId of validScopedIds) {
                    if (kind === 'eating_out' || kind === 'away') {
                      next = setDateSlotAwayOverride(next, dateIso, slotId, kind);
                    } else if (kind === 'guests') {
                      next = setDateSlotAwayOverride(next, dateIso, slotId, null);
                      next = setDateSlotServingsOverride(next, dateIso, slotId, targetServings);
                    } else if (kind === 'busy') {
                      next = setDateSlotAwayOverride(next, dateIso, slotId, null);
                      next = setDateSlotPaceOverride(next, dateIso, slotId, 'busy');
                    } else {
                      next = setDateSlotAwayOverride(next, dateIso, slotId, null);
                      next = setDateSlotPaceOverride(next, dateIso, slotId, 'relaxed');
                    }
                  }
                  return next;
                });
              } else {
                if (kind === 'eating_out' || kind === 'away') {
                  handleDateModeChange(dateIso, kind);
                } else if (kind === 'guests') {
                  handleDateServingsChange(dateIso, targetServings);
                } else if (kind === 'busy') {
                  handleDateModeChange(dateIso, 'shift_busy');
                } else {
                  handleDateModeChange(dateIso, 'flexible_focus');
                }
              }
              setShowAddExceptionForm(false);
            };

            const weekdayOverrideCount = Object.keys(workSchedule.weekdayDisabledSlots ?? {}).length;

            return (
            <div className="space-y-4">
              {/* Tier 1A: Eating rhythm selector (handles no breakfast / brunch / OMAD in 1 tap) */}
              <div className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 p-3 space-y-2.5">
                <div>
                  <span className="text-xs font-semibold text-[#F5EFF3] block">
                    Essens-Rhythmus (Standard für alle Tage)
                  </span>
                  <p className="text-[11px] text-[#A896A3] mt-0.5">
                    {EATING_RHYTHM_META.find((r) => r.id === activeRhythm)?.hint}
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {EATING_RHYTHM_META.map((rm) => (
                    <button
                      key={rm.id}
                      type="button"
                      aria-pressed={activeRhythm === rm.id}
                      onClick={() => {
                        dirtyMealSlotsRef.current = true;
                        const nextSlots = buildMealSlotsForRhythm(rm.id, mealSlots);
                        setMealSlots(nextSlots);
                        // Clear stale weekday/date slot disables so newly selected rhythm fills every selected meal cleanly
                        if (workSchedule.weekdayDisabledSlots || workSchedule.dateDisabledSlots || workSchedule.dateSlotAwayModes) {
                          dirtyWorkScheduleRef.current = true;
                          setWorkSchedule((prev) => ({
                            ...prev,
                            weekdayDisabledSlots: undefined,
                            dateDisabledSlots: undefined,
                            dateSlotAwayModes: undefined,
                          }));
                        }
                      }}
                      className={`min-h-[44px] h-auto px-2.5 py-2 rounded-lg text-[11px] font-medium leading-snug border text-left flex items-center cursor-pointer transition-colors ${
                        activeRhythm === rm.id
                          ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                          : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                      }`}
                    >
                      {rm.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tier 1B: Work / Life rhythm schedule (compact single template) */}
              <div className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F5EFF3] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    Lebenssituation &amp; Wochenmuster
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {SHIFT_PRESET_META.map((p) => (
                      <button
                        key={p.preset}
                        type="button"
                        aria-pressed={workSchedule.preset === p.preset}
                        onClick={() => handlePresetChange(p.preset)}
                        className={`h-7 px-2.5 rounded-md text-[11px] font-medium border cursor-pointer ${
                          workSchedule.preset === p.preset
                            ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                            : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB]'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
                {activePresetMeta && (
                  <p className="text-[11px] text-[#CFC1CB]">{activePresetMeta.hint}</p>
                )}
                <div className="grid grid-cols-7 gap-1.5">
                  {WEEKDAY_BUTTONS.map((wb) => {
                    const dtype = workSchedule.weekdayTypes[wb.key] ?? 'workday';
                    const isFree = dtype === 'free' || dtype === 'homeoffice';
                    const isFocus = dtype === 'flexible_focus';
                    return (
                      <button
                        key={wb.key}
                        type="button"
                        onClick={() => cycleWeekdayType(wb.key)}
                        title="Antippen zum Wechseln: Arbeitstag → Homeoffice → Viel Zeit/Fokus → Schicht → Frei"
                        className={`rounded-lg border py-1.5 px-1 text-center cursor-pointer transition-colors ${
                          isFree
                            ? 'bg-[#6EC494]/15 border-[#6EC494]/40 text-[#6EC494]'
                            : isFocus
                              ? 'bg-[#C94B82]/15 border-[#C94B82]/45 text-[#F092BA]'
                              : dtype === 'shift_busy'
                                ? 'bg-[#818CF8]/15 border-[#818CF8]/40 text-[#A5B4FC]'
                                : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#F5EFF3]'
                        }`}
                      >
                        <span className="block text-[11px] font-semibold">{wb.label}</span>
                        <span className="block text-[10px] opacity-85 truncate">
                          {DAY_SCHEDULE_LABELS[dtype]?.short}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Optional collapsible weekday meal-slot matrix (no duplicate clutter by default!) */}
                {mealSlots.some((s) => s.enabled) && (
                  <div className="pt-2 border-t border-[#F5EFF3]/[0.08] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        aria-expanded={showWeekdaySlotMatrix}
                        onClick={() => setShowWeekdaySlotMatrix((v) => !v)}
                        className="text-[11px] font-medium text-[#DE6B9C] hover:text-[#F5EFF3] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ChevronRight
                          className={`w-3.5 h-3.5 transition-transform ${showWeekdaySlotMatrix ? 'rotate-90' : ''}`}
                        />
                        Mahlzeiten nach Wochentag variieren
                        {weekdayOverrideCount > 0 ? ` (${weekdayOverrideCount} angepasst)` : ' (optional)'}
                      </button>
                      {weekdayOverrideCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            dirtyWorkScheduleRef.current = true;
                            setWorkSchedule((prev) => ({
                              ...prev,
                              weekdayDisabledSlots: undefined,
                            }));
                          }}
                          className="text-[11px] text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
                        >
                          Zurücksetzen
                        </button>
                      )}
                    </div>
                    {showWeekdaySlotMatrix && (
                      <div className="grid grid-cols-1 sm:grid-cols-7 gap-1.5">
                        {WEEKDAY_BUTTONS.map((wb) => {
                          const disabledIds = new Set(workSchedule.weekdayDisabledSlots?.[wb.key] ?? []);
                          const enabledSlots = mealSlots.filter((s) => s.enabled);
                          return (
                            <div
                              key={`slots-${wb.key}`}
                              className="rounded-lg bg-[#140F17] border border-[#F5EFF3]/10 p-1.5 space-y-1"
                            >
                              <span className="block text-[10px] font-semibold text-[#CFC1CB] text-center">
                                {wb.label}
                              </span>
                              <div className="flex sm:flex-col flex-wrap gap-1">
                                {enabledSlots.map((sl) => {
                                  const active = !disabledIds.has(sl.id);
                                  return (
                                    <button
                                      key={`${wb.key}-${sl.id}`}
                                      type="button"
                                      aria-pressed={active}
                                      aria-label={`${wb.label}: ${sl.label} ${active ? 'aktiv' : 'ausgesetzt'}`}
                                      onClick={() => {
                                        dirtyWorkScheduleRef.current = true;
                                        setWorkSchedule((prev) =>
                                          toggleWeekdayDisabledSlot(prev, wb.key, sl.id)
                                        );
                                      }}
                                      className={`flex-1 sm:flex-none px-1.5 py-1 rounded border text-[10px] font-medium flex items-center justify-between gap-1 cursor-pointer transition-colors ${
                                        active
                                          ? 'bg-[#241B28] border-[#6EC494]/35 text-[#F5EFF3]'
                                          : 'bg-[#18121B] border-[#F5EFF3]/8 text-[#A896A3] line-through opacity-65'
                                      }`}
                                    >
                                      <span className="truncate">{sl.label}</span>
                                      {active && <Check className="w-2.5 h-2.5 text-[#6EC494] shrink-0" />}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Tier 2: Exception-based date overrides (never duplicates the 7-day template!) */}
              <div className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 p-3 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span className="text-xs font-semibold text-[#F5EFF3] block">
                      Ausnahmen für bestimmte Tage
                      {overriddenDescriptors.length > 0 && (
                        <span className="ml-1.5 text-[11px] font-normal text-[#DE6B9C]">
                          ({overriddenDescriptors.length} aktiv)
                        </span>
                      )}
                    </span>
                    <span className="text-[11px] text-[#A896A3]">
                      Dein Wochenmuster gilt automatisch für alle {planDaysCount} Tage. Füge nur echte Abweichungen hinzu (z.&nbsp;B. Besuch, Auswärts essen, Urlaub oder wenig Zeit).
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowAddExceptionForm((v) => !v)}
                      className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#6D214F] hover:bg-[#822B60] text-[11px] font-medium text-[#F5EFF3] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      Ausnahme
                    </button>
                    <button
                      type="button"
                      aria-expanded={showAllDatesEditor}
                      onClick={() => setShowAllDatesEditor((v) => !v)}
                      className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                    >
                      {showAllDatesEditor ? 'Kompakt' : `Alle ${planDaysCount} Tage`}
                    </button>
                    {planDaysCount > 7 && (
                      <button
                        type="button"
                        onClick={handleCopyWeek1ToWeek2}
                        className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#C94B82]/40 text-[11px] font-medium text-[#F5EFF3] whitespace-nowrap cursor-pointer"
                      >
                        <Copy className="w-3 h-3 text-[#DE6B9C]" />
                        W1 → W2
                      </button>
                    )}
                    {hasAnyDateOverride && (
                      <button
                        type="button"
                        onClick={handleClearDateOverrides}
                        className="h-7 px-2 inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 text-[11px] text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Alle löschen
                      </button>
                    )}
                  </div>
                </div>

                {/* Quick "+ Ausnahme" drawer */}
                {showAddExceptionForm && (
                  <div className="rounded-lg bg-[#140F17] border border-[#C94B82]/35 p-2.5 space-y-2">
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-medium text-[#CFC1CB] block">
                        Datum wählen:
                      </span>
                      {planDateDescriptors.length <= 14 ? (
                        <div className="flex flex-wrap gap-1" role="group" aria-label="Ausnahmedatum wählen">
                          {planDateDescriptors.map((d) => {
                            const isSelected = d.dateIso === activeExceptionDate;
                            const hasOverride = hasAnyDateOverrideForIso(d.dateIso, workSchedule);
                            return (
                              <button
                                key={d.dateIso}
                                type="button"
                                aria-pressed={isSelected}
                                onClick={() => setExceptionDateDraft(d.dateIso)}
                                className={`min-h-[30px] px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                  isSelected
                                    ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                    : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                                }`}
                              >
                                <span>
                                  {d.weekdayShort} {d.dateShort}
                                </span>
                                {hasOverride && (
                                  <span
                                    className="w-1.5 h-1.5 rounded-full bg-amber-300"
                                    aria-label="Hat bereits eine Ausnahme"
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <select
                          id="wizard-exception-date"
                          value={activeExceptionDate}
                          onChange={(e) => setExceptionDateDraft(e.target.value)}
                          className="h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/15 px-2 text-[11px] text-[#F5EFF3] [color-scheme:dark]"
                        >
                          {planDateDescriptors.map((d) => (
                            <option
                              key={d.dateIso}
                              value={d.dateIso}
                              className="bg-[#241B28] text-[#F5EFF3]"
                            >
                              {d.weekdayShort} {d.dateShort}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium text-[#CFC1CB] block">
                        Gilt für:
                      </span>
                      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Betroffene Mahlzeiten wählen">
                        <button
                          type="button"
                          aria-pressed={exceptionScopeSlotIds.length === 0}
                          onClick={() => setExceptionScopeSlotIds([])}
                          className={`min-h-[28px] px-2 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                            exceptionScopeSlotIds.length === 0
                              ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                              : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                          }`}
                        >
                          Ganzer Tag
                        </button>
                        {mealSlots
                          .filter((s) => s.enabled)
                          .map((slot) => {
                            const selected = exceptionScopeSlotIds.includes(slot.id);
                            return (
                              <button
                                key={slot.id}
                                type="button"
                                aria-pressed={selected}
                                onClick={() =>
                                  setExceptionScopeSlotIds((prev) =>
                                    prev.includes(slot.id)
                                      ? prev.filter((id) => id !== slot.id)
                                      : [...prev, slot.id]
                                  )
                                }
                                className={`min-h-[28px] px-2 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                                  selected
                                    ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                    : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                                }`}
                              >
                                {slot.label}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => applyQuickException(activeExceptionDate, 'eating_out')}
                        className="h-7 px-2.5 rounded-md bg-[#241B28] border border-amber-400/35 text-[11px] text-amber-200 cursor-pointer"
                      >
                        Auswärts essen
                      </button>
                      <button
                        type="button"
                        onClick={() => applyQuickException(activeExceptionDate, 'away')}
                        className="h-7 px-2.5 rounded-md bg-[#241B28] border border-amber-400/35 text-[11px] text-amber-200 cursor-pointer"
                      >
                        Abwesend / Urlaub
                      </button>
                      <div className="inline-flex items-center rounded-md bg-[#241B28] border border-[#C94B82]/45 overflow-hidden">
                        <button
                          type="button"
                          onClick={() => applyQuickException(activeExceptionDate, 'guests')}
                          className="h-7 px-2.5 text-[11px] text-[#F092BA] hover:bg-[#6D214F]/30 cursor-pointer"
                        >
                          Besuch (+{exceptionGuestDelta} P.)
                        </button>
                        <select
                          aria-label="Zusätzliche Portionen für Besuch wählen"
                          value={exceptionGuestDelta}
                          onChange={(e) => setExceptionGuestDelta(Number(e.target.value) || 2)}
                          className="h-7 bg-[#1D1620] border-l border-[#C94B82]/30 px-1 text-[10px] text-[#F092BA] cursor-pointer [color-scheme:dark]"
                        >
                          {[1, 2, 3, 4].map((n) => (
                            <option key={n} value={n} className="bg-[#1D1620] text-[#F5EFF3]">
                              +{n}
                            </option>
                          ))}
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={() => applyQuickException(activeExceptionDate, 'busy')}
                        className="h-7 px-2.5 rounded-md bg-[#241B28] border border-[#818CF8]/40 text-[11px] text-[#A5B4FC] cursor-pointer"
                      >
                        Wenig Zeit / Schnell
                      </button>
                      <button
                        type="button"
                        onClick={() => applyQuickException(activeExceptionDate, 'focus')}
                        className="h-7 px-2.5 rounded-md bg-[#241B28] border border-[#6EC494]/40 text-[11px] text-[#6EC494] cursor-pointer"
                      >
                        Viel Zeit / Entspannt
                      </button>
                    </div>
                  </div>
                )}

                {/* Exception list summary (compact, zero duplication) */}
                {!showAllDatesEditor && overriddenDescriptors.length > 0 && (
                  <ul className="divide-y divide-[#F5EFF3]/[0.07] border-t border-[#F5EFF3]/[0.07]">
                    {overriddenDescriptors.map((desc) => {
                      const awayMode = workSchedule.dateAwayModes?.[desc.dateIso];
                      const schedOverride = workSchedule.dateScheduleTypes?.[desc.dateIso];
                      const servingsOverride = workSchedule.dateServings?.[desc.dateIso];
                      const disabledOverride = workSchedule.dateDisabledSlots?.[desc.dateIso];
                      const slotServings = workSchedule.dateSlotServings?.[desc.dateIso];
                      const slotAway = workSchedule.dateSlotAwayModes?.[desc.dateIso];
                      const slotPace = workSchedule.dateSlotPaceModes?.[desc.dateIso];
                      const slotLabelOf = (id: string) => mealSlots.find((s) => s.id === id)?.label ?? id;
                      const summaryParts: string[] = [];
                      if (awayMode === 'eating_out') summaryParts.push('Ganzer Tag: Auswärts essen');
                      else if (awayMode === 'away') summaryParts.push('Ganzer Tag: Abwesend / Kein Kochen');
                      else if (schedOverride) summaryParts.push(`Ganzer Tag: ${DAY_SCHEDULE_LABELS[schedOverride]?.label ?? schedOverride}`);
                      if (typeof servingsOverride === 'number') summaryParts.push(`Ganzer Tag: ${servingsOverride} Portionen`);
                      if (disabledOverride && disabledOverride.length > 0) {
                        const names = disabledOverride.map(slotLabelOf).join(', ');
                        summaryParts.push(`ohne ${names}`);
                      }
                      if (slotAway) {
                        for (const [sid, mode] of Object.entries(slotAway)) {
                          summaryParts.push(`${slotLabelOf(sid)}: ${mode === 'eating_out' ? 'Auswärts' : 'Kein Kochen'}`);
                        }
                      }
                      if (slotServings) {
                        for (const [sid, count] of Object.entries(slotServings)) {
                          summaryParts.push(`${slotLabelOf(sid)}: ${count} Portionen`);
                        }
                      }
                      if (slotPace) {
                        for (const [sid, pace] of Object.entries(slotPace)) {
                          summaryParts.push(`${slotLabelOf(sid)}: ${pace === 'busy' ? 'Schnell' : 'Entspannt'}`);
                        }
                      }
                      return (
                        <li key={desc.dateIso} className="py-2 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <span className="font-semibold text-[#F5EFF3] tabular-nums">
                              {desc.weekdayShort} {desc.dateShort}
                            </span>
                            <span className="ml-2 text-[11px] text-[#DE6B9C]">
                              {summaryParts.join(' · ') || 'Angepasst'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => clearSingleDateOverride(desc.dateIso)}
                            aria-label={`Ausnahme für ${desc.weekdayShort} ${desc.dateShort} entfernen`}
                            className="h-7 px-2 rounded-md border border-[#F5EFF3]/10 text-[11px] text-[#A896A3] hover:text-[#F5B5B5] inline-flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3 h-3" />
                            Entfernen
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {/* Full N-day power-user matrix (collapsed by default!) */}
                {showAllDatesEditor && (
                  <div className="space-y-2.5 pt-1 border-t border-[#F5EFF3]/[0.08]">
                    {planDaysCount > 7 && (
                      <div className="flex flex-wrap items-center gap-1">
                        {(
                          [
                            ['all', `Alle (${planDaysCount} T.)`] as const,
                            ['w1', 'Woche 1 (1–7)'] as const,
                            ...(planDaysCount > 7
                              ? [[
                                  'w2',
                                  `Woche 2 (8–${Math.min(14, planDaysCount)})${week2CustomCount > 0 ? ` · ${week2CustomCount} angepasst` : ''}`,
                                ] as const]
                              : []),
                            ...(planDaysCount > 14
                              ? [['w3', `Woche 3 (15–${Math.min(21, planDaysCount)})`] as const]
                              : []),
                            ...(planDaysCount > 21
                              ? [['w4', `Woche 4 (22–${planDaysCount})`] as const]
                              : []),
                          ]
                        ).map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setWizardWeekTab(key)}
                            className={`h-7 px-2.5 rounded-md text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                              wizardWeekTab === key
                                ? 'bg-[#6D214F] text-[#F5EFF3]'
                                : 'bg-[#241B28] text-[#CFC1CB] hover:text-[#F5EFF3]'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="divide-y divide-[#F5EFF3]/[0.08] max-h-[340px] overflow-y-auto pr-1">
                      {planDateDescriptors
                        .filter((desc) => {
                          if (planDaysCount <= 7 || wizardWeekTab === 'all') return true;
                          if (wizardWeekTab === 'w1') return desc.weekIndex === 1;
                          if (wizardWeekTab === 'w2') return desc.weekIndex === 2;
                          if (wizardWeekTab === 'w3') return desc.weekIndex === 3;
                          return desc.weekIndex === 4;
                        })
                        .map((desc) => {
                          const calEntry = calendarDays.find((c) => c.dateIso === desc.dateIso);
                          const awayMode = workSchedule.dateAwayModes?.[desc.dateIso] ?? null;
                          const resolvedSched = resolveDayScheduleType(
                            desc.dateIso,
                            workSchedule,
                            calEntry?.dayScheduleType
                          );
                          const effectiveMode: DayScheduleType | 'away' | 'eating_out' =
                            awayMode ?? resolvedSched;
                          const isNoCook = awayMode === 'away' || awayMode === 'eating_out';
                          const explicitDayServings =
                            calEntry &&
                            (calEntry.dayMode === 'guests' || calEntry.dayMode === 'batch') &&
                            calEntry.servings > 1
                              ? calEntry.servings
                              : undefined;
                          const effectiveServings =
                            workSchedule.dateServings?.[desc.dateIso] ??
                            explicitDayServings ??
                            defaultServings;
                          const isCustomDayServings = effectiveServings !== defaultServings;
                          const disabledIds = new Set(
                            resolveDayDisabledSlotIds(desc.dateIso, workSchedule, calEntry)
                          );
                          const enabledSlots = mealSlots.filter((s) => s.enabled);
                          const hasDateOverride = Boolean(
                            workSchedule.dateScheduleTypes?.[desc.dateIso] ||
                              workSchedule.dateDisabledSlots?.[desc.dateIso] ||
                              workSchedule.dateAwayModes?.[desc.dateIso] ||
                              workSchedule.dateServings?.[desc.dateIso]
                          );

                          return (
                            <div
                              key={desc.dateIso}
                              className="py-2 flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-[165px]">
                                <span className="font-semibold text-[#F5EFF3] tabular-nums whitespace-nowrap">
                                  {desc.weekdayShort} {desc.dateShort}
                                </span>
                                {planDaysCount > 7 && (
                                  <span className="text-[10px] text-[#A896A3] whitespace-nowrap">
                                    W{desc.weekIndex}
                                  </span>
                                )}
                                {hasDateOverride && (
                                  <span className="text-[10px] font-medium text-[#DE6B9C] whitespace-nowrap">
                                    · Angepasst
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-2 flex-1">
                                <select
                                  aria-label={`Tagesstatus für ${desc.weekdayShort} ${desc.dateShort}`}
                                  value={effectiveMode}
                                  onChange={(e) =>
                                    handleDateModeChange(
                                      desc.dateIso,
                                      e.target.value as DayScheduleType | 'away' | 'eating_out'
                                    )
                                  }
                                  className={`h-7 rounded-md border px-2 text-[11px] font-medium cursor-pointer ${
                                    isNoCook
                                      ? 'bg-[#2A1922] border-amber-400/40 text-amber-200'
                                      : 'bg-[#241B28] border-[#F5EFF3]/15 text-[#F5EFF3]'
                                  }`}
                                >
                                  <option value="workday">Arbeitstag</option>
                                  <option value="homeoffice">Homeoffice</option>
                                  <option value="flexible_focus">Ohne Job / Flexibel</option>
                                  <option value="shift_busy">Schicht / Wenig Zeit</option>
                                  <option value="free">Frei / Wochenende</option>
                                  <option value="eating_out">Auswärts essen (kein Kochen)</option>
                                  <option value="away">Abwesend / Kein Kochen</option>
                                </select>

                                {!isNoCook && (
                                  <div
                                    className={`inline-flex items-center rounded-md border h-7 ${
                                      isCustomDayServings
                                        ? 'bg-[#2A1922] border-[#C94B82]/45'
                                        : 'bg-[#241B28] border-[#F5EFF3]/12'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      aria-label={`Portionen an ${desc.weekdayShort} ${desc.dateShort} verringern`}
                                      onClick={() => {
                                        const nextVal = Math.max(1, effectiveServings - 1);
                                        handleDateServingsChange(
                                          desc.dateIso,
                                          nextVal === defaultServings && !explicitDayServings ? null : nextVal
                                        );
                                      }}
                                      className="h-full px-1.5 text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                                    >
                                      <Minus className="w-3 h-3" />
                                    </button>
                                    <span className="px-1.5 text-[11px] font-medium text-[#F5EFF3] tabular-nums whitespace-nowrap">
                                      {effectiveServings} P.
                                    </span>
                                    <button
                                      type="button"
                                      aria-label={`Portionen an ${desc.weekdayShort} ${desc.dateShort} erhöhen`}
                                      onClick={() => {
                                        const nextVal = Math.min(12, effectiveServings + 1);
                                        handleDateServingsChange(
                                          desc.dateIso,
                                          nextVal === defaultServings && !explicitDayServings ? null : nextVal
                                        );
                                      }}
                                      className="h-full px-1.5 text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                                    >
                                      <Plus className="w-3 h-3" />
                                    </button>
                                  </div>
                                )}

                                {!isNoCook ? (
                                  <div className="flex flex-wrap items-center gap-1">
                                    {enabledSlots.map((sl) => {
                                      const active = !disabledIds.has(sl.id);
                                      return (
                                        <button
                                          key={`${desc.dateIso}-${sl.id}`}
                                          type="button"
                                          aria-pressed={active}
                                          onClick={() => handleDateSlotToggle(desc.dateIso, sl.id)}
                                          className={`h-7 px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                                            active
                                              ? 'bg-[#241B28] border-[#6EC494]/40 text-[#F5EFF3]'
                                              : 'bg-[#140F17] border-[#F5EFF3]/10 text-[#A896A3] line-through opacity-65 hover:opacity-100'
                                          }`}
                                        >
                                          {active && <Check className="w-3 h-3 text-[#6EC494]" />}
                                          {sl.label}
                                        </button>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-amber-200/90">
                                    {awayMode === 'eating_out'
                                      ? 'Keine Einkäufe · Auswärts eingeplant'
                                      : 'Kein Kochen · Vorrat wird geschont'}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>

              {/* Meal slots with distinct icons */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F5EFF3]">
                    Essenszeiten &amp; individuelle Icons
                  </span>
                  <button
                    type="button"
                    onClick={addCustomSlot}
                    className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs text-[#F5EFF3] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    Essenszeit hinzufügen
                  </button>
                </div>

                <div className="space-y-2">
                  {mealSlots.map((slot) => (
                    <div
                      key={slot.id}
                      className={`rounded-lg border p-2.5 flex flex-wrap items-center gap-2.5 ${
                        slot.enabled
                          ? 'bg-[#18121B] border-[#F5EFF3]/12'
                          : 'bg-[#140F17] border-[#F5EFF3]/[0.06] opacity-60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => updateSlot(slot.id, { enabled: !slot.enabled })}
                        aria-label={`${slot.label} aktivieren`}
                        className={`h-5 w-5 rounded flex items-center justify-center border cursor-pointer ${
                          slot.enabled
                            ? 'bg-[#6EC494] border-[#6EC494] text-[#120F14]'
                            : 'bg-[#241B28] border-[#F5EFF3]/20'
                        }`}
                      >
                        {slot.enabled && <Check className="w-3.5 h-3.5" />}
                      </button>

                      <MealSlotIconBadge iconKey={slot.iconKey} size="md" title={slot.label} />

                      <input
                        type="text"
                        value={slot.label}
                        onChange={(e) => updateSlot(slot.id, { label: e.target.value })}
                        aria-label="Name der Essenszeit"
                        className="h-8 w-32 sm:w-40 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                      />

                      <input
                        type="time"
                        value={slot.time}
                        onChange={(e) => updateSlot(slot.id, { time: e.target.value })}
                        aria-label="Uhrzeit"
                        className="h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                      />

                      <select
                        aria-label="Icon wählen"
                        value={slot.iconKey}
                        onChange={(e) => updateSlot(slot.id, { iconKey: e.target.value as MealSlotIconKey })}
                        className="h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                      >
                        {MEAL_SLOT_ICON_OPTIONS.map((opt) => (
                          <option key={opt.key} value={opt.key}>
                            {opt.label}
                          </option>
                        ))}
                      </select>

                      <div className="flex items-center gap-1.5 text-[11px] text-[#CFC1CB]">
                        <span>Arbeit max.</span>
                        <input
                          type="number"
                          min={2}
                          max={90}
                          value={slotMinDrafts[`${slot.id}:work`] ?? String(slot.maxWorkdayMinutes)}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSlotMinDrafts((prev) => ({ ...prev, [`${slot.id}:work`]: val }));
                            const parsed = Number.parseInt(val, 10);
                            if (Number.isFinite(parsed) && parsed >= 2) {
                              updateSlot(slot.id, { maxWorkdayMinutes: Math.min(90, parsed) });
                            }
                          }}
                          onBlur={() => {
                            const raw = slotMinDrafts[`${slot.id}:work`];
                            if (raw !== undefined) {
                              const parsed = Number.parseInt(raw, 10);
                              updateSlot(slot.id, {
                                maxWorkdayMinutes: Math.max(2, Math.min(90, Number.isFinite(parsed) ? parsed : 10)),
                              });
                              setSlotMinDrafts((prev) => {
                                const next = { ...prev };
                                delete next[`${slot.id}:work`];
                                return next;
                              });
                            }
                          }}
                          className="h-7 w-12 rounded bg-[#241B28] border border-[#F5EFF3]/12 px-1.5 text-center text-xs text-[#F5EFF3]"
                        />
                        <span>Min. · Frei</span>
                        <input
                          type="number"
                          min={2}
                          max={120}
                          value={slotMinDrafts[`${slot.id}:free`] ?? String(slot.maxFreeDayMinutes)}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSlotMinDrafts((prev) => ({ ...prev, [`${slot.id}:free`]: val }));
                            const parsed = Number.parseInt(val, 10);
                            if (Number.isFinite(parsed) && parsed >= 2) {
                              updateSlot(slot.id, { maxFreeDayMinutes: Math.min(120, parsed) });
                            }
                          }}
                          onBlur={() => {
                            const raw = slotMinDrafts[`${slot.id}:free`];
                            if (raw !== undefined) {
                              const parsed = Number.parseInt(raw, 10);
                              updateSlot(slot.id, {
                                maxFreeDayMinutes: Math.max(2, Math.min(120, Number.isFinite(parsed) ? parsed : 25)),
                              });
                              setSlotMinDrafts((prev) => {
                                const next = { ...prev };
                                delete next[`${slot.id}:free`];
                                return next;
                              });
                            }
                          }}
                          className="h-7 w-12 rounded bg-[#241B28] border border-[#F5EFF3]/12 px-1.5 text-center text-xs text-[#F5EFF3]"
                        />
                        <span>Min.</span>
                      </div>

                      {slot.slotType === 'lunch' && (
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-[#CFC1CB] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={(slot.allowedMealTypes ?? [slot.slotType]).includes('breakfast')}
                            onChange={(e) => {
                              const currentAllowed = slot.allowedMealTypes && slot.allowedMealTypes.length > 0
                                ? slot.allowedMealTypes
                                : [slot.slotType];
                              const nextAllowed: MealSlotType[] = e.target.checked
                                ? Array.from(new Set([...currentAllowed, 'breakfast']))
                                : currentAllowed.filter((t) => t !== 'breakfast');
                              updateSlot(slot.id, {
                                allowedMealTypes: nextAllowed.length > 0 ? nextAllowed : [slot.slotType],
                              });
                            }}
                            className="accent-[#C94B82]"
                          />
                          <span>Frühstücksgerichte erlauben</span>
                        </label>
                      )}

                      {mealSlots.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            dirtyMealSlotsRef.current = true;
                            setMealSlots((prev) => prev.filter((s) => s.id !== slot.id));
                          }}
                          title="Essenszeit entfernen"
                          className="ml-auto p-1 text-[#A896A3] hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
            );
          })()}

          {step === 3 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#F5EFF3] flex items-center gap-1.5">
                  <Compass className="w-3.5 h-3.5 text-[#DE6B9C]" />
                  Lieblingsmärkte, Distanz &amp; Stale-Status ({favCount} ★ Favoriten)
                </span>
                <span className="text-[#A896A3]">
                  {activeFoodOffers.length} aktuelle Angebote · {staleOffersCount} ältere/abgelaufene
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {preferences.selectedStores.map((store) => {
                  const meta = localStorePlaces[store] ?? getStorePlaceMeta(store, preferences.storePlaces);
                  return (
                    <div
                      key={store}
                      className={`rounded-lg border p-2.5 space-y-2 ${
                        meta.isFavorite
                          ? 'bg-[#241B28] border-[#E4B45C]/45'
                          : 'bg-[#18121B] border-[#F5EFF3]/10'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-xs font-semibold text-[#F5EFF3] truncate">{store}</span>
                        <button
                          type="button"
                          onClick={() => toggleFavoritePlace(store)}
                          title={meta.isFavorite ? 'Aus Lieblingsmärkten entfernen' : 'Als Lieblingsmarkt markieren'}
                          className={`p-1 rounded cursor-pointer ${
                            meta.isFavorite ? 'text-[#E4B45C]' : 'text-[#A896A3] hover:text-[#F5EFF3]'
                          }`}
                        >
                          <Star className={`w-3.5 h-3.5 ${meta.isFavorite ? 'fill-current' : ''}`} />
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <MapPin className="w-3 h-3 text-[#A896A3] shrink-0" />
                        <input
                          type="number"
                          step={0.1}
                          min={0.1}
                          max={50}
                          value={distanceDrafts[store] ?? String(meta.distanceKm ?? 2.5)}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDistanceDrafts((prev) => ({ ...prev, [store]: val }));
                          }}
                          onBlur={() => {
                            const raw = distanceDrafts[store];
                            if (raw === undefined) return;
                            const parsed = Number.parseFloat(raw.replace(',', '.'));
                            setDistanceDrafts((prev) => {
                              const next = { ...prev };
                              delete next[store];
                              return next;
                            });
                            if (Number.isFinite(parsed) && parsed > 0) {
                              confirmPlaceDistance(store, Math.min(50, parsed));
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              (e.currentTarget as HTMLInputElement).blur();
                            }
                          }}
                          aria-label={`Entfernung zu ${store} in km`}
                          className="h-6 w-14 rounded bg-[#140F17] border border-[#F5EFF3]/15 px-1.5 text-[#F5EFF3] tabular-nums"
                        />
                        <span className="text-[#CFC1CB]">km</span>
                        <span
                          className={`ml-auto text-[10px] px-1.5 py-0.5 rounded ${
                            meta.distanceIsStale
                              ? 'bg-amber-500/15 text-[#E4B45C]'
                              : 'bg-[#6EC494]/15 text-[#6EC494]'
                          }`}
                        >
                          {meta.distanceIsStale ? 'Schätzung' : 'Bestätigt'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {staleDistanceCount > 0 && (
                <p className="text-[11px] text-[#A896A3]">
                  Hinweis: „Schätzung“ markiert vorläufige Entfernungsdaten (bereit für spätere GPS-/Routen-Aktualisierung). Sobald du einen km-Wert anpasst, gilt er als bestätigt.
                </p>
              )}

              {staplePreview.length > 0 && (
                <div className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 px-3 py-2 text-xs text-[#CFC1CB] flex flex-wrap items-center justify-between gap-2 tabular-nums">
                  <span>
                    <span className="font-semibold text-[#F5EFF3]">Grundzutaten-Check ({staplePreview.length}):</span>{' '}
                    {stockedStapleCount} vorrätig ·{' '}
                    <span className="text-[#6EC494]">{cheapStapleCount} im Angebot</span> ·{' '}
                    <span className="text-[#E4B45C]">{waitingStapleCount} warten auf Angebot</span>
                  </span>
                </div>
              )}

              <p className="flex items-center gap-2 rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 px-3 py-2 text-xs text-[#CFC1CB]">
                <CalendarCheck2 className="w-4 h-4 text-[#6EC494] shrink-0" />
                <span>Essenszeiten &amp; Einkaufstage werden beim Erstellen automatisch im Kalender synchronisiert.</span>
              </p>
            </div>
          )}

          {/* Wizard footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F5EFF3]/10">
            <div className="flex items-center gap-2">
              {step > 1 && (
                <button
                  type="button"
                  onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                  className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                >
                  Zurück
                </button>
              )}
              {step < 3 && (
                <button
                  type="button"
                  onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                  className="h-8 px-3 inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] cursor-pointer"
                >
                  Weiter
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => runGuidedGeneration()}
              className="h-9 px-4 inline-flex items-center gap-2 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {hasActivePlan && applyMode === 'append'
                ? `${planDaysCount} Tage ab ${startDateIso.slice(8, 10)}.${startDateIso.slice(5, 7)}. anhängen`
                : `${planDaysCount}-Tage-Plan ${hasActivePlan ? 'ersetzen' : 'jetzt generieren'}`}
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
