import type { MealPlan, MealPlanDay, PlannedMealSlot } from './types';

export type MealPlanHistoryKind =
  | 'generate'
  | 'replan_day'
  | 'swap'
  | 'add'
  | 'remove'
  | 'confirm'
  | 'edit'
  | 'bulk';

export interface MealPlanHistoryEntry {
  id: string;
  label: string;
  timestamp: number;
  kind: MealPlanHistoryKind;
  affectedCount: number;
  before: MealPlan;
  after: MealPlan;
}

export interface MealPlanHistoryState {
  past: MealPlanHistoryEntry[];
  future: MealPlanHistoryEntry[];
}

export interface MealPlanHistoryActionResult {
  history: MealPlanHistoryState;
  nextPlan: MealPlan;
  entry: MealPlanHistoryEntry;
}

export const MAX_MEAL_PLAN_HISTORY = 30;
export const MAX_PERSISTED_MEAL_PLAN_HISTORY = 12;
export const MEAL_PLAN_HISTORY_STORAGE_KEY = 'sparkueche_meal_plan_history_v1';

export const EMPTY_MEAL_PLAN_HISTORY: MealPlanHistoryState = {
  past: [],
  future: [],
};

let mpSeqCounter = 0;

function nextMealPlanHistoryId(): string {
  mpSeqCounter += 1;
  return `mph-${Date.now().toString(36)}-${mpSeqCounter.toString(36)}`;
}

export function cloneMealPlanSnapshot(plan: MealPlan): MealPlan {
  try {
    return JSON.parse(JSON.stringify(plan)) as MealPlan;
  } catch {
    return {
      ...plan,
      days: plan.days.map((d) => ({
        ...d,
        slots: d.slots ? d.slots.map((s) => ({ ...s })) : undefined,
      })),
    };
  }
}

function stableSlotSignature(slot: PlannedMealSlot): string {
  return JSON.stringify({
    id: slot.id,
    slotId: slot.slotId,
    slotType: slot.slotType,
    title: slot.title,
    servings: slot.servings,
    isQuickAdd: Boolean(slot.isQuickAdd),
    isBatchLeftover: Boolean(slot.isBatchLeftover),
    consumptionStatus: slot.consumptionStatus ?? 'planned',
    actualEatenTitle: slot.actualEatenTitle ?? '',
    pantryDeducted: Boolean(slot.pantryDeducted),
    customIngredients: slot.customIngredients ?? [],
    ingredientNames: (slot.ingredientDetails ?? []).map((d) => ({
      n: d.name,
      a: d.amount,
      nec: d.necessary,
    })),
  });
}

function stableDaySignature(day: MealPlanDay): string {
  return JSON.stringify({
    dateIso: day.dateIso,
    day: day.day,
    mealTitle: day.mealTitle,
    servings: day.servings,
    scheduleType: day.scheduleType ?? '',
    planStatus: day.planStatus ?? '',
    disabledSlotIds: day.disabledSlotIds ?? [],
    slots: (day.slots ?? []).map(stableSlotSignature),
  });
}

/**
 * Structural signature ignoring live pantry/offer display metadata updates
 * so Inventory edits never pollute the Planner undo/redo history.
 */
export function stableMealPlanSignature(plan: MealPlan): string {
  return JSON.stringify({
    reviewStatus: plan.reviewStatus ?? 'draft',
    scenario: plan.scenario ?? '',
    planBudgetEur: plan.planBudgetEur ?? null,
    defaultServings: plan.defaultServings ?? null,
    shoppingSchedule: plan.shoppingSchedule ?? null,
    skippedBuyKeys: plan.skippedBuyKeys ?? [],
    tripDates: (plan.shoppingTrips ?? []).map((t) => `${t.dateIso}:${t.itemKeys.join(',')}`),
    days: (plan.days ?? []).map(stableDaySignature),
  });
}

export function areMealPlanSnapshotsEqual(a: MealPlan, b: MealPlan): boolean {
  if (a === b) return true;
  return stableMealPlanSignature(a) === stableMealPlanSignature(b);
}

function shortDay(day: MealPlanDay): string {
  const dow = (day.day || '').slice(0, 2) || 'Tag';
  if (/^\d{4}-\d{2}-\d{2}$/.test(day.dateIso)) {
    return `${dow} ${day.dateIso.slice(8, 10)}.${day.dateIso.slice(5, 7)}.`;
  }
  return day.day || day.dateIso;
}

function truncateTitle(title: string, maxLen = 28): string {
  const clean = (title || '').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

export function describeMealPlanChange(
  before: MealPlan,
  after: MealPlan,
  explicitLabel?: string
): { label: string; kind: MealPlanHistoryKind; affectedCount: number } {
  const beforeDays = before.days ?? [];
  const afterDays = after.days ?? [];
  const beforeByDate = new Map(beforeDays.map((d) => [d.dateIso, d]));
  const afterByDate = new Map(afterDays.map((d) => [d.dateIso, d]));

  const changedDays: Array<{ prev?: MealPlanDay; next?: MealPlanDay }> = [];
  const seenDates = new Set<string>();
  for (const d of afterDays) {
    seenDates.add(d.dateIso);
    const prev = beforeByDate.get(d.dateIso);
    if (!prev || stableDaySignature(prev) !== stableDaySignature(d)) {
      changedDays.push({ prev, next: d });
    }
  }
  for (const d of beforeDays) {
    if (!seenDates.has(d.dateIso)) {
      changedDays.push({ prev: d, next: undefined });
    }
  }

  const trimmedExplicit = explicitLabel?.trim();
  if (trimmedExplicit) {
    const kind: MealPlanHistoryKind =
      changedDays.length > 2 ? 'generate' : changedDays.length === 1 ? 'replan_day' : 'edit';
    return {
      label: trimmedExplicit,
      kind,
      affectedCount: Math.max(1, changedDays.length),
    };
  }

  // Confirmation status transition (draft -> confirmed)
  if (
    (before.reviewStatus ?? 'draft') !== (after.reviewStatus ?? 'draft') &&
    after.reviewStatus === 'confirmed' &&
    changedDays.length === 0
  ) {
    return { label: 'Wochenplan bestätigt', kind: 'confirm', affectedCount: afterDays.length };
  }

  // Whole plan generated / rotated / replaced
  if (beforeDays.length === 0 && afterDays.length > 0) {
    const totalStr = `${(after.estimatedTotalEur || 0).toFixed(2).replace('.', ',')} €`;
    return {
      label: `Neuer ${afterDays.length}-Tage-Plan (${totalStr})`,
      kind: 'generate',
      affectedCount: afterDays.length,
    };
  }
  if (changedDays.length >= 3) {
    const totalStr = `${(after.estimatedTotalEur || 0).toFixed(2).replace('.', ',')} €`;
    return {
      label: `Plan neu erzeugt (${changedDays.length} Tage · ${totalStr})`,
      kind: 'generate',
      affectedCount: changedDays.length,
    };
  }

  // Exactly one day changed
  if (changedDays.length === 1) {
    const { prev, next } = changedDays[0]!;
    if (!prev && next) {
      return { label: `${shortDay(next)} hinzugefügt`, kind: 'add', affectedCount: 1 };
    }
    if (prev && !next) {
      return { label: `${shortDay(prev)} entfernt`, kind: 'remove', affectedCount: 1 };
    }
    if (prev && next) {
      const labelDay = shortDay(next);
      const prevSlots = prev.slots ?? [];
      const nextSlots = next.slots ?? [];
      const prevSlotById = new Map(prevSlots.map((s) => [s.id, s]));
      const nextSlotById = new Map(nextSlots.map((s) => [s.id, s]));

      const addedSlots = nextSlots.filter((s) => !prevSlotById.has(s.id));
      const removedSlots = prevSlots.filter((s) => !nextSlotById.has(s.id));
      const modifiedSlots = nextSlots
        .map((s) => ({ prev: prevSlotById.get(s.id), next: s }))
        .filter((pair): pair is { prev: PlannedMealSlot; next: PlannedMealSlot } =>
          Boolean(pair.prev && stableSlotSignature(pair.prev) !== stableSlotSignature(pair.next))
        );

      if (addedSlots.length === 1 && removedSlots.length === 0 && modifiedSlots.length === 0) {
        return {
          label: `${labelDay}: + „${truncateTitle(addedSlots[0]!.title)}“`,
          kind: 'add',
          affectedCount: 1,
        };
      }
      if (removedSlots.length === 1 && addedSlots.length === 0 && modifiedSlots.length === 0) {
        return {
          label: `${labelDay}: „${truncateTitle(removedSlots[0]!.title)}“ entfernt`,
          kind: 'remove',
          affectedCount: 1,
        };
      }
      if (modifiedSlots.length === 1 && addedSlots.length === 0 && removedSlots.length === 0) {
        const { prev: ps, next: ns } = modifiedSlots[0]!;
        if (ps.title !== ns.title) {
          return {
            label: `${labelDay} (${ns.label}): „${truncateTitle(ps.title, 20)}“ → „${truncateTitle(ns.title, 20)}“`,
            kind: 'swap',
            affectedCount: 1,
          };
        }
        if (ps.servings !== ns.servings) {
          return {
            label: `${labelDay} (${ns.label}): ${ps.servings} P. → ${ns.servings} P.`,
            kind: 'edit',
            affectedCount: 1,
          };
        }
        if ((ps.consumptionStatus ?? 'planned') !== (ns.consumptionStatus ?? 'planned')) {
          return {
            label: `${labelDay} (${ns.label}) Status geändert`,
            kind: 'edit',
            affectedCount: 1,
          };
        }
        return {
          label: `${labelDay} (${ns.label}) angepasst`,
          kind: 'edit',
          affectedCount: 1,
        };
      }
      if (prev.servings !== next.servings && addedSlots.length === 0 && removedSlots.length === 0 && modifiedSlots.every((m) => m.prev.title === m.next.title)) {
        return {
          label: `${labelDay}: ${prev.servings} P. → ${next.servings} P.`,
          kind: 'edit',
          affectedCount: 1,
        };
      }
      if ((prev.disabledSlotIds ?? []).join(',') !== (next.disabledSlotIds ?? []).join(',') && modifiedSlots.every((m) => m.prev.title === m.next.title)) {
        return {
          label: `${labelDay}: Mahlzeiten umgestellt`,
          kind: 'edit',
          affectedCount: 1,
        };
      }
      return {
        label: `${labelDay} neu geplant`,
        kind: 'replan_day',
        affectedCount: 1,
      };
    }
  }

  // Two days changed (e.g. swap or copy day)
  if (changedDays.length === 2) {
    const names = changedDays
      .map((c) => shortDay((c.next ?? c.prev)!))
      .join(' / ');
    return {
      label: `Geändert: ${names}`,
      kind: 'bulk',
      affectedCount: 2,
    };
  }

  // Shopping trip date changes without day recipe changes
  const prevTrips = (before.shoppingTrips ?? []).map((t) => t.dateIso).join(',');
  const nextTrips = (after.shoppingTrips ?? []).map((t) => t.dateIso).join(',');
  if (prevTrips !== nextTrips) {
    return { label: 'Einkaufstermine angepasst', kind: 'edit', affectedCount: 1 };
  }

  return { label: 'Wochenplan aktualisiert', kind: 'edit', affectedCount: Math.max(1, changedDays.length) };
}

export function pushMealPlanHistory(
  history: MealPlanHistoryState,
  before: MealPlan,
  after: MealPlan,
  options?: { label?: string; timestamp?: number; maxEntries?: number }
): { history: MealPlanHistoryState; entry: MealPlanHistoryEntry | null } {
  if (areMealPlanSnapshotsEqual(before, after)) {
    return { history, entry: null };
  }
  const maxEntries = options?.maxEntries ?? MAX_MEAL_PLAN_HISTORY;
  const meta = describeMealPlanChange(before, after, options?.label);
  const entry: MealPlanHistoryEntry = {
    id: nextMealPlanHistoryId(),
    label: meta.label,
    timestamp: options?.timestamp ?? Date.now(),
    kind: meta.kind,
    affectedCount: meta.affectedCount,
    before: cloneMealPlanSnapshot(before),
    after: cloneMealPlanSnapshot(after),
  };
  const nextPast = [...history.past, entry];
  const trimmedPast = nextPast.length > maxEntries ? nextPast.slice(nextPast.length - maxEntries) : nextPast;
  return {
    history: {
      past: trimmedPast,
      future: [],
    },
    entry,
  };
}

export function undoMealPlanHistory(history: MealPlanHistoryState): MealPlanHistoryActionResult | null {
  if (history.past.length === 0) return null;
  const entry = history.past[history.past.length - 1]!;
  const nextPast = history.past.slice(0, -1);
  const nextFuture = [entry, ...history.future].slice(0, MAX_MEAL_PLAN_HISTORY);
  return {
    history: { past: nextPast, future: nextFuture },
    nextPlan: cloneMealPlanSnapshot(entry.before),
    entry,
  };
}

export function redoMealPlanHistory(history: MealPlanHistoryState): MealPlanHistoryActionResult | null {
  if (history.future.length === 0) return null;
  const entry = history.future[0]!;
  const nextFuture = history.future.slice(1);
  const nextPast = [...history.past, entry].slice(-MAX_MEAL_PLAN_HISTORY);
  return {
    history: { past: nextPast, future: nextFuture },
    nextPlan: cloneMealPlanSnapshot(entry.after),
    entry,
  };
}

export function jumpMealPlanHistoryToPast(
  history: MealPlanHistoryState,
  pastIndex: number
): MealPlanHistoryActionResult | null {
  if (pastIndex < 0 || pastIndex >= history.past.length) return null;
  const targetEntry = history.past[pastIndex]!;
  const rolledBack = history.past.slice(pastIndex);
  const nextPast = history.past.slice(0, pastIndex);
  const nextFuture = [...rolledBack, ...history.future].slice(0, MAX_MEAL_PLAN_HISTORY);
  return {
    history: { past: nextPast, future: nextFuture },
    nextPlan: cloneMealPlanSnapshot(targetEntry.before),
    entry: targetEntry,
  };
}

export function jumpMealPlanHistoryToFuture(
  history: MealPlanHistoryState,
  futureIndex: number
): MealPlanHistoryActionResult | null {
  if (futureIndex < 0 || futureIndex >= history.future.length) return null;
  const targetEntry = history.future[futureIndex]!;
  const reapplied = history.future.slice(0, futureIndex + 1);
  const nextFuture = history.future.slice(futureIndex + 1);
  const nextPast = [...history.past, ...reapplied].slice(-MAX_MEAL_PLAN_HISTORY);
  return {
    history: { past: nextPast, future: nextFuture },
    nextPlan: cloneMealPlanSnapshot(targetEntry.after),
    entry: targetEntry,
  };
}

export function serializeMealPlanHistoryForStorage(
  history: MealPlanHistoryState,
  maxEntries = MAX_PERSISTED_MEAL_PLAN_HISTORY
): string {
  const past = history.past.slice(-maxEntries);
  const future = history.future.slice(0, Math.min(6, maxEntries));
  return JSON.stringify({ past, future });
}

function isValidMealPlanHistoryEntry(val: unknown): val is MealPlanHistoryEntry {
  if (!val || typeof val !== 'object') return false;
  const obj = val as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    typeof obj.label === 'string' &&
    typeof obj.timestamp === 'number' &&
    Boolean(obj.before && typeof obj.before === 'object' && Array.isArray((obj.before as MealPlan).days)) &&
    Boolean(obj.after && typeof obj.after === 'object' && Array.isArray((obj.after as MealPlan).days))
  );
}

export function parseMealPlanHistoryFromStorage(raw: string | null): MealPlanHistoryState {
  if (!raw) return EMPTY_MEAL_PLAN_HISTORY;
  try {
    const parsed = JSON.parse(raw) as { past?: unknown; future?: unknown };
    const past = Array.isArray(parsed.past)
      ? parsed.past.filter(isValidMealPlanHistoryEntry).slice(-MAX_MEAL_PLAN_HISTORY)
      : [];
    const future = Array.isArray(parsed.future)
      ? parsed.future.filter(isValidMealPlanHistoryEntry).slice(0, MAX_MEAL_PLAN_HISTORY)
      : [];
    return { past, future };
  } catch {
    return EMPTY_MEAL_PLAN_HISTORY;
  }
}
