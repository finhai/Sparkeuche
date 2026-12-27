import { addDaysIso, normalizeIsoDate } from './plannerLogic';
import type {
  MealPlan,
  MealPlanDay,
  PlannedShoppingItem,
  PlannedShoppingTrip,
  ShoppingItem,
} from './types';

export type DayPlanStatus = 'active' | 'draft';
export type DayLockReason = 'past' | 'active_confirmed' | 'none';

export interface DayLockState {
  locked: boolean;
  reason: DayLockReason;
}

export interface UnlockState {
  unlockActivePlan: boolean;
  unlockedPastDates: ReadonlySet<string>;
}

export interface PlanCyclePartition {
  activeDays: Array<{ day: MealPlanDay; origIdx: number }>;
  draftDays: Array<{ day: MealPlanDay; origIdx: number }>;
  hasMixedCycles: boolean;
  firstDraftDateIso: string | null;
  lastActiveDateIso: string | null;
}

export interface ShoppingDiffSummary {
  addedCount: number;
  removedCount: number;
  checkedPreservedCount: number;
  addedItems: PlannedShoppingItem[];
  removedItems: ShoppingItem[];
  hasChanges: boolean;
}

const PLAN_NOTE_RE =
  /^(?:wochenplan\b|(?:mo|di|mi|do|fr|sa|so|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)\s*[:·])/i;

function normalizeKey(raw: string | undefined | null): string {
  return (raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function isPlanDayPopulated(day: MealPlanDay | null | undefined): boolean {
  if (!day) return false;
  return Boolean((day.mealTitle || '').trim() || (day.slots?.length ?? 0) > 0);
}

/**
 * Resolves whether an individual day belongs to the confirmed/active plan cycle
 * or to an unconfirmed future draft block.
 */
export function resolveDayPlanStatus(
  day: MealPlanDay,
  plan: Pick<MealPlan, 'reviewStatus'> | null | undefined
): DayPlanStatus {
  if (day.planStatus === 'active' || day.planStatus === 'draft') {
    return day.planStatus;
  }
  return plan?.reviewStatus === 'confirmed' ? 'active' : 'draft';
}

/**
 * Computes the first unplanned date immediately after the latest planned day.
 * Never returns a date earlier than `todayIso`.
 */
export function computeNextUnplannedDateIso(
  plan: MealPlan | null | undefined,
  todayIso: string,
  opts?: { activeOnly?: boolean }
): string {
  const safeToday = normalizeIsoDate(todayIso);
  if (!plan?.days?.length) return safeToday;

  let latestDateIso = '';
  for (const day of plan.days) {
    if (!isPlanDayPopulated(day)) continue;
    if (opts?.activeOnly && resolveDayPlanStatus(day, plan) !== 'active') continue;
    const iso = normalizeIsoDate(day.dateIso, safeToday);
    if (!latestDateIso || iso > latestDateIso) {
      latestDateIso = iso;
    }
  }

  if (!latestDateIso) return safeToday;
  const dayAfter = addDaysIso(latestDateIso, 1);
  return dayAfter >= safeToday ? dayAfter : safeToday;
}

/**
 * Returns true when an existing confirmed/active cycle is already running
 * (has at least one populated active day).
 */
export function hasActiveConfirmedPlan(
  plan: MealPlan | null | undefined
): boolean {
  if (!plan?.days?.length) return false;
  return plan.days.some(
    (d) => isPlanDayPopulated(d) && resolveDayPlanStatus(d, plan) === 'active'
  );
}

/**
 * Returns true when the active confirmed plan has started (contains a day <= todayIso).
 */
export function hasActivePlanStarted(
  plan: MealPlan | null | undefined,
  todayIso: string
): boolean {
  const safeToday = normalizeIsoDate(todayIso);
  if (!plan?.days?.length) return false;
  return plan.days.some(
    (d) =>
      isPlanDayPopulated(d) &&
      resolveDayPlanStatus(d, plan) === 'active' &&
      normalizeIsoDate(d.dateIso, safeToday) <= safeToday
  );
}

/**
 * Graduated soft-lock rule for a single day:
 * - Past days (`dateIso < todayIso`) are read-only by default.
 * - Confirmed/active days (`>= todayIso`) are soft-locked until unlocked.
 * - Future unconfirmed draft days are always freely editable.
 */
export function getDayLockState(
  day: MealPlanDay,
  plan: Pick<MealPlan, 'reviewStatus'>,
  todayIso: string,
  unlockState: UnlockState
): DayLockState {
  const safeToday = normalizeIsoDate(todayIso);
  const dayIso = normalizeIsoDate(day.dateIso, safeToday);
  if (dayIso < safeToday) {
    return unlockState.unlockedPastDates.has(dayIso)
      ? { locked: false, reason: 'none' }
      : { locked: true, reason: 'past' };
  }
  const status = resolveDayPlanStatus(day, plan);
  if (status === 'active') {
    return unlockState.unlockActivePlan
      ? { locked: false, reason: 'none' }
      : { locked: true, reason: 'active_confirmed' };
  }
  return { locked: false, reason: 'none' };
}

/**
 * Splits a continuous timeline into its confirmed/active cycle and any appended draft cycle
 * so UI surfaces can render a clear divider between them.
 */
export function partitionPlanCycles(plan: MealPlan | null | undefined): PlanCyclePartition {
  const activeDays: Array<{ day: MealPlanDay; origIdx: number }> = [];
  const draftDays: Array<{ day: MealPlanDay; origIdx: number }> = [];
  if (!plan?.days?.length) {
    return {
      activeDays,
      draftDays,
      hasMixedCycles: false,
      firstDraftDateIso: null,
      lastActiveDateIso: null,
    };
  }
  plan.days.forEach((day, origIdx) => {
    const status = resolveDayPlanStatus(day, plan);
    if (status === 'active') {
      activeDays.push({ day, origIdx });
    } else {
      draftDays.push({ day, origIdx });
    }
  });
  const sortedActive = [...activeDays].sort((a, b) => a.day.dateIso.localeCompare(b.day.dateIso));
  const sortedDraft = [...draftDays].sort((a, b) => a.day.dateIso.localeCompare(b.day.dateIso));
  return {
    activeDays,
    draftDays,
    hasMixedCycles: activeDays.length > 0 && draftDays.length > 0,
    firstDraftDateIso: sortedDraft[0]?.day.dateIso ?? null,
    lastActiveDateIso: sortedActive[sortedActive.length - 1]?.day.dateIso ?? null,
  };
}

/**
 * Appends a newly generated draft block onto an existing plan without touching any
 * confirmed/active days. Existing draft days overlapping the incoming block are replaced.
 */
export function appendDraftMealPlan(
  existingPlan: MealPlan,
  incomingDraft: MealPlan,
  todayIso: string
): MealPlan {
  const safeToday = normalizeIsoDate(todayIso);
  const existingCycleId =
    existingPlan.days.find((d) => d.planCycleId)?.planCycleId ??
    `active-${existingPlan.days[0]?.dateIso ?? safeToday}`;
  const incomingCycleId = `draft-${incomingDraft.days[0]?.dateIso ?? safeToday}`;

  const preservedActiveDays: MealPlanDay[] = existingPlan.days
    .filter((d) => resolveDayPlanStatus(d, existingPlan) === 'active' || (existingPlan.reviewStatus !== 'draft' && isPlanDayPopulated(d)))
    .map((d) => ({
      ...d,
      planStatus: 'active' as const,
      planCycleId: d.planCycleId ?? existingCycleId,
    }));

  const activeDateSet = new Set(preservedActiveDays.map((d) => d.dateIso));
  const incomingDraftDays: MealPlanDay[] = incomingDraft.days
    .filter((d) => !activeDateSet.has(d.dateIso))
    .map((d) => ({
      ...d,
      planStatus: 'draft' as const,
      planCycleId: incomingCycleId,
    }));

  const incomingDateSet = new Set(incomingDraftDays.map((d) => d.dateIso));
  const survivingDraftDays: MealPlanDay[] = existingPlan.days
    .filter(
      (d) =>
        resolveDayPlanStatus(d, existingPlan) === 'draft' &&
        !activeDateSet.has(d.dateIso) &&
        !incomingDateSet.has(d.dateIso)
    )
    .map((d) => ({
      ...d,
      planStatus: 'draft' as const,
    }));

  const mergedDays = [...preservedActiveDays, ...survivingDraftDays, ...incomingDraftDays].sort(
    (a, b) => a.dateIso.localeCompare(b.dateIso)
  );

  // Merge shopping trips while keeping trip indices unique & ordered chronologically
  const preservedTrips: PlannedShoppingTrip[] = (existingPlan.shoppingTrips ?? []).filter((t) =>
    activeDateSet.has(t.coversFromIso) || preservedActiveDays.some((d) => d.dateIso === t.dateIso)
  );
  const preservedTripDates = new Set(preservedTrips.map((t) => t.dateIso));
  const draftTrips: PlannedShoppingTrip[] = (incomingDraft.shoppingTrips ?? [])
    .filter((t) => !preservedTripDates.has(t.dateIso))
    .map((t) => ({
      ...t,
      id: `draft-${t.id}`,
    }));
  const mergedTrips = [...preservedTrips, ...draftTrips]
    .sort((a, b) => a.dateIso.localeCompare(b.dateIso))
    .map((t, idx) => ({ ...t, tripIndex: idx }));

  // Merge planned shopping list keeping active entries and appending draft entries with distinct trip ids
  const draftTripIdMap = new Map<string, string>();
  for (const t of incomingDraft.shoppingTrips ?? []) {
    if (!preservedTripDates.has(t.dateIso)) {
      draftTripIdMap.set(t.id, `draft-${t.id}`);
    }
  }
  const existingBuyKeys = new Set(
    (existingPlan.plannedShoppingList ?? []).map(
      (i) => `${i.key}::${i.plannedBuyDate ?? ''}`
    )
  );
  const mergedPlannedList: PlannedShoppingItem[] = [
    ...(existingPlan.plannedShoppingList ?? []).filter(
      (i) => !i.plannedBuyDate || !incomingDateSet.has(i.plannedBuyDate)
    ),
    ...(incomingDraft.plannedShoppingList ?? [])
      .filter((i) => !existingBuyKeys.has(`${i.key}::${i.plannedBuyDate ?? ''}`))
      .map((i) => ({
        ...i,
        ...(i.plannedTripId && draftTripIdMap.has(i.plannedTripId)
          ? { plannedTripId: draftTripIdMap.get(i.plannedTripId) }
          : {}),
      })),
  ];

  const totalEur = Math.round(mergedDays.reduce((s, d) => s + (Number(d.estimatedCostEur) || 0), 0) * 100) / 100;
  const activeCount = preservedActiveDays.length;
  const draftCount = survivingDraftDays.length + incomingDraftDays.length;

  return {
    ...incomingDraft,
    weekKey: mergedDays[0]?.dateIso ?? incomingDraft.weekKey,
    weekSummary:
      activeCount > 0 && draftCount > 0
        ? `${activeCount} aktive Tage + ${draftCount} neue Entwurfstage ab ${incomingDraftDays[0]?.dateIso?.slice(8, 10) ?? ''}.${incomingDraftDays[0]?.dateIso?.slice(5, 7) ?? ''}.`
        : incomingDraft.weekSummary,
    estimatedTotalEur: totalEur,
    planDaysCount: mergedDays.length,
    planBudgetEur:
      activeCount > 0
        ? Math.round(((existingPlan.planBudgetEur ?? 0) + (incomingDraft.planBudgetEur ?? 0)) * 100) / 100
        : incomingDraft.planBudgetEur,
    days: mergedDays,
    shoppingTrips: mergedTrips,
    plannedShoppingList: mergedPlannedList,
    reviewStatus: draftCount > 0 ? 'draft' : 'confirmed',
    confirmedAt: existingPlan.confirmedAt,
  };
}

/**
 * Promotes all days (including appended draft days) to active/confirmed status.
 */
export function confirmAllPlanDays(plan: MealPlan, todayIso: string): MealPlan {
  const safeToday = normalizeIsoDate(todayIso);
  return {
    ...plan,
    reviewStatus: 'confirmed',
    confirmedAt: plan.confirmedAt ?? safeToday,
    hasUnappliedShoppingDiff: false,
    days: plan.days.map((d) => ({
      ...d,
      planStatus: 'active' as const,
      planCycleId: d.planCycleId ?? `active-${plan.days[0]?.dateIso ?? safeToday}`,
    })),
  };
}

/**
 * Calculates the shopping-list diff for a plan while guaranteeing checked-off
 * (already bought) items are NEVER flagged for removal.
 */
export function computeShoppingListDiff(
  plan: MealPlan,
  shoppingList: ShoppingItem[]
): ShoppingDiffSummary {
  const planned = plan.plannedShoppingList ?? [];
  const checkedPreservedCount = shoppingList.filter((s) => s.checked).length;

  const listKeys = new Set(
    shoppingList.flatMap((s) => [
      normalizeKey(s.baseItem),
      normalizeKey(s.item),
    ]).filter(Boolean)
  );
  const addedItems = planned.filter((p) => {
    const k1 = normalizeKey(p.name);
    const k2 = normalizeKey(p.productLabel);
    const k3 = normalizeKey(p.key);
    return !listKeys.has(k1) && !(k2 && listKeys.has(k2)) && !(k3 && listKeys.has(k3));
  });

  const plannedKeys = new Set(
    planned.flatMap((p) => [
      normalizeKey(p.name),
      normalizeKey(p.productLabel),
      normalizeKey(p.key),
    ]).filter(Boolean)
  );
  const removedItems = shoppingList.filter((s) => {
    if (s.checked) return false;
    if (!PLAN_NOTE_RE.test((s.note || '').trim())) return false;
    const sk1 = normalizeKey(s.baseItem);
    const sk2 = normalizeKey(s.item);
    return !plannedKeys.has(sk1) && !plannedKeys.has(sk2);
  });

  return {
    addedCount: addedItems.length,
    removedCount: removedItems.length,
    checkedPreservedCount,
    addedItems,
    removedItems,
    hasChanges: addedItems.length > 0 || removedItems.length > 0,
  };
}

/**
 * Builds a clean empty MealPlan state for deleting the current plan while
 * preserving the valid schema required by persistence and undo history.
 */
export function createEmptyMealPlan(todayIso: string): MealPlan {
  const safeToday = normalizeIsoDate(todayIso);
  return {
    weekKey: safeToday,
    weekSummary: '',
    detourRecommendation: '',
    estimatedTotalEur: 0,
    days: [],
    plannedShoppingList: [],
    shoppingTrips: [],
    skippedBuyKeys: [],
    mustIncludePantryIds: [],
    unschedulablePantryIds: [],
    offerOverrides: {},
    planDaysCount: 0,
    planBudgetEur: undefined,
    usedOfferCount: 0,
    appliedOccasionRules: [],
    constraintReport: undefined,
    reviewStatus: undefined,
    confirmedAt: undefined,
    hasUnappliedShoppingDiff: false,
    reservedRecipesSnapshot: [],
    reservedWarnings: [],
    unassignedReservedIds: [],
    offersMatchedWindowCount: undefined,
  };
}

/**
 * Returns only unchecked shopping list items that were auto-generated by a meal plan.
 * Checked-off (already bought) and manually added items are never included.
 */
export function findUncheckedPlanShoppingItems(
  shoppingList: ShoppingItem[]
): ShoppingItem[] {
  return shoppingList.filter(
    (s) => !s.checked && PLAN_NOTE_RE.test((s.note || '').trim())
  );
}

