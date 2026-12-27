import { addDaysIso, resolveDayDisabledSlotIds } from './plannerLogic';
import type {
  CalendarDayEntry,
  CookedComponent,
  InventoryItem,
  MealPlan,
  MealPlanDay,
  PlannedMealSlot,
  WorkScheduleConfig,
} from './types';

export type CalendarPrepActionKind = 'thaw_component' | 'thaw_ingredient' | 'overnight_prep' | 'batch_cook';

export interface CalendarPrepAction {
  id: string;
  kind: CalendarPrepActionKind;
  /** Date when the user should perform the preparation/thawing (e.g., evening before eating). */
  actionDateIso: string;
  /** Suggested reminder time (e.g., '19:00', '20:00'). */
  actionTime: string;
  /** Date when the dish will actually be eaten. */
  eatOnIso: string;
  /** Short German badge label (e.g., 'Auftauen', 'Vorabend-Prep', 'Vorkochen'). */
  badgeLabel: string;
  /** Main item/recipe name. */
  title: string;
  /** Crisp plain-language instruction shown in banner/day card/inspector. */
  detail: string;
  /** Related cooked component (for one-click "In Kühlschrank gelegt" action). */
  component?: CookedComponent;
  /** Related meal slot id on eatOnIso. */
  slotId?: string;
}

export interface ResolvedCalendarDaySlots {
  /** All active meals to render for this day, sorted chronologically. */
  activeSlots: PlannedMealSlot[];
  /** Slots explicitly hidden by disabledSlotIds (surfaced in inspector so nothing disappears silently). */
  hiddenSlots: PlannedMealSlot[];
  /** True when the calendar entry lacked full slot data and fell back to the active mealPlan day. */
  usedPlanFallback: boolean;
  /** True when legacy disabledSlotIds hid slots that actually exist in the meal plan. */
  hasPlanSlotConflict: boolean;
}

function slotTimeMinutes(slot: PlannedMealSlot): number {
  const raw = (slot.time || '').trim();
  const m = /^(\d{1,2}):(\d{2})/.exec(raw);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  if (slot.slotType === 'breakfast') return 8 * 60;
  if (slot.slotType === 'lunch') return 12 * 60 + 30;
  if (slot.slotType === 'snack') return 15 * 60 + 30;
  return 18 * 60 + 30;
}

function sortSlotsChronologically(slots: PlannedMealSlot[]): PlannedMealSlot[] {
  return [...slots].sort((a, b) => slotTimeMinutes(a) - slotTimeMinutes(b));
}

/**
 * Resolves all planned meal slots for a calendar day without silently dropping recipes
 * due to stale/partial calendar snapshots or legacy disabledSlotIds.
 */
export function resolveCalendarDaySlots(params: {
  dateIso: string;
  entry?: CalendarDayEntry | null;
  planDay?: MealPlanDay | null;
  workSchedule?: WorkScheduleConfig;
}): ResolvedCalendarDaySlots {
  const { dateIso, entry, planDay, workSchedule } = params;
  const isOff = Boolean(entry?.skipStorageConsumption);
  if (isOff) {
    return {
      activeSlots: [],
      hiddenSlots: [],
      usedPlanFallback: false,
      hasPlanSlotConflict: false,
    };
  }

  const entrySlots = entry?.mealSlots ?? [];
  const planSlots = planDay?.slots ?? [];
  // Prefer whichever slot list is richer so stale 1-slot calendar copies never hide the rest of the day
  const usedPlanFallback = planSlots.length > entrySlots.length;
  const baseSlots = sortSlotsChronologically(
    usedPlanFallback ? planSlots : entrySlots.length > 0 ? entrySlots : planSlots
  );

  if (baseSlots.length === 0) {
    return {
      activeSlots: [],
      hiddenSlots: [],
      usedPlanFallback: false,
      hasPlanSlotConflict: false,
    };
  }

  const disabledIds = new Set(resolveDayDisabledSlotIds(dateIso, workSchedule, entry));
  if (disabledIds.size === 0) {
    return {
      activeSlots: baseSlots,
      hiddenSlots: [],
      usedPlanFallback,
      hasPlanSlotConflict: false,
    };
  }

  const activeSlots = baseSlots.filter((s) => !disabledIds.has(s.slotId));
  const hiddenSlots = baseSlots.filter((s) => disabledIds.has(s.slotId));

  // If stale disabledSlotIds would hide ALL real plan slots on a normal cooking day,
  // still display the real planned meals and flag the conflict so the user never sees an empty day!
  if (activeSlots.length === 0 && planSlots.length > 0) {
    return {
      activeSlots: sortSlotsChronologically(planSlots),
      hiddenSlots: [],
      usedPlanFallback: true,
      hasPlanSlotConflict: true,
    };
  }

  return {
    activeSlots,
    hiddenSlots,
    usedPlanFallback,
    hasPlanSlotConflict: hiddenSlots.length > 0 && planSlots.length > 0,
  };
}

const FROZEN_NAME_RE = /(?:^|[\s,(])(?:tk[-\s]?|tiefkühl|tiefgekühlt|gefroren|frosta|iglo)/i;
const NO_THAW_RE = /(?:nicht\s+auftauen|tiefgefroren\s+(?:direkt|in\s+die\s+pfanne|verwenden|zugeben))/i;
const THAW_STEP_RE = /\b(?:auftauen|angetaut)\b/i;
const OVERNIGHT_RE = /\b(?:overnight|über\s+nacht|am\s+vorabend|vorabend|chia-?pudding|einweichen|quellen\s+lassen)\b/i;
const MARINATE_LONG_RE = /\b(?:(?:[4-9]|1\d|2\d)\s*(?:std\.?|stunden?)|über\s+nacht).{0,25}(?:marinieren|ziehen|ruhen|kühlen)|(?:marinieren|ziehen|ruhen).{0,25}(?:(?:[4-9]|1\d|2\d)\s*(?:std\.?|stunden?)|über\s+nacht)/i;

function isFrozenInventoryItem(item: InventoryItem): boolean {
  if (item.category === 'Tiefkühl') return true;
  if (item.storageLocation === 'Gefrierfach') return true;
  if (item.iconKey === 'frozen') return true;
  return FROZEN_NAME_RE.test(item.name || '');
}

function findMatchingFrozenIngredientNames(
  slot: PlannedMealSlot,
  inventory: InventoryItem[]
): string[] {
  const frozenInv = inventory.filter((i) => i.quantity > 0 && isFrozenInventoryItem(i));
  const matched = new Set<string>();
  const stepsText = (slot.steps ?? []).join(' ');
  const noThawExplicit = NO_THAW_RE.test(stepsText);

  if (slot.ingredientDetails && slot.ingredientDetails.length > 0) {
    for (const ing of slot.ingredientDetails) {
      if (ing.status !== 'vorrat' && ing.status !== 'ersetzt') continue;
      const targetName = (ing.pantryMatchName || ing.substituteWith || ing.name || '').trim();
      const targetLow = targetName.toLowerCase();
      if (!targetLow) continue;

      const invMatch = frozenInv.find((fi) => {
        const fiLow = fi.name.toLowerCase();
        return fiLow === targetLow || fiLow.includes(targetLow) || targetLow.includes(fiLow);
      });
      if (invMatch && !noThawExplicit) {
        matched.add(invMatch.name);
      } else if (FROZEN_NAME_RE.test(targetName) && !noThawExplicit) {
        matched.add(targetName);
      }
    }
  } else {
    for (const raw of slot.usedFromPantry ?? []) {
      const targetLow = raw.trim().toLowerCase();
      if (!targetLow) continue;
      const invMatch = frozenInv.find((fi) => {
        const fiLow = fi.name.toLowerCase();
        return fiLow === targetLow || fiLow.includes(targetLow) || targetLow.includes(fiLow);
      });
      if (invMatch && !noThawExplicit) {
        matched.add(invMatch.name);
      } else if (FROZEN_NAME_RE.test(raw) && !noThawExplicit) {
        matched.add(raw.trim());
      }
    }
  }

  // Fallback: explicit thaw instruction in recipe steps
  if (matched.size === 0 && !noThawExplicit && THAW_STEP_RE.test(stepsText)) {
    matched.add(slot.title);
  }

  return Array.from(matched);
}

/**
 * Detects defrosting and evening-before preparation tasks required for a single meal slot.
 */
export function detectSlotPrepTasks(
  slot: PlannedMealSlot,
  eatOnIso: string,
  inventory: InventoryItem[]
): CalendarPrepAction[] {
  const actions: CalendarPrepAction[] = [];
  const eveningBeforeIso = addDaysIso(eatOnIso, -1);

  const frozenNames = findMatchingFrozenIngredientNames(slot, inventory);
  if (frozenNames.length > 0) {
    const label = frozenNames.slice(0, 2).join(', ');
    const extra = frozenNames.length > 2 ? ` (+${frozenNames.length - 2})` : '';
    actions.push({
      id: `thaw-ing-${eatOnIso}-${slot.id}`,
      kind: 'thaw_ingredient',
      actionDateIso: eveningBeforeIso,
      actionTime: '19:00',
      eatOnIso,
      badgeLabel: 'Auftauen',
      title: `${label}${extra}`,
      detail: `Aus dem Gefrierfach in den Kühlschrank legen (für ${slot.label}: ${slot.title})`,
      slotId: slot.id,
    });
  }

  const combinedText = `${slot.title} ${(slot.steps ?? []).join(' ')}`;
  if (OVERNIGHT_RE.test(combinedText) || MARINATE_LONG_RE.test(combinedText)) {
    const isMarinade = /marinieren/i.test(combinedText) && !/overnight|chia/i.test(combinedText);
    actions.push({
      id: `prep-overnight-${eatOnIso}-${slot.id}`,
      kind: 'overnight_prep',
      actionDateIso: eveningBeforeIso,
      actionTime: '20:00',
      eatOnIso,
      badgeLabel: isMarinade ? 'Marinieren' : 'Vorabend-Prep',
      title: slot.title,
      detail: isMarinade
        ? `Am Vorabend marinieren & kaltstellen (für ${slot.label})`
        : `Am Vorabend ansetzen / einweichen & in den Kühlschrank stellen (für ${slot.label})`,
      slotId: slot.id,
    });
  }

  return actions;
}

export interface CalendarActionTimeline {
  /** Deduplicated actions relevant to the visible calendar window + today's lookahead. */
  upcomingActions: CalendarPrepAction[];
  /** Actions the user should DO on a given date (evening-before thaw/prep or batch cooking). */
  actionsByActionDate: Map<string, CalendarPrepAction[]>;
  /** Actions tied to the date a recipe will be EATEN (badges on that meal day). */
  actionsByEatDate: Map<string, CalendarPrepAction[]>;
}

/**
 * Aggregates defrost reminders (freezer batch boxes AND frozen ingredients),
 * overnight/prep-ahead recipes, and batch-leftover cooking days into one timeline.
 */
export function collectCalendarActionTimeline(params: {
  dates: string[];
  calendarDays: CalendarDayEntry[];
  mealPlan: MealPlan | null;
  cookedComponents: CookedComponent[];
  inventory: InventoryItem[];
  workSchedule?: WorkScheduleConfig;
  todayIso: string;
}): CalendarActionTimeline {
  const { dates, calendarDays, mealPlan, cookedComponents, inventory, workSchedule, todayIso } = params;
  const dayMap = new Map(calendarDays.map((d) => [d.dateIso, d]));
  const planMap = new Map((mealPlan?.days ?? []).map((d) => [d.dateIso, d]));
  const compMap = new Map(cookedComponents.filter((c) => c.portionsRemaining > 0).map((c) => [c.id, c]));

  const visibleSet = new Set(dates);
  // Also scan one day past the visible window so evening-before prep for tomorrow shows on the last visible day
  const scanDates = new Set<string>(dates);
  if (dates.length > 0) {
    scanDates.add(addDaysIso(dates[dates.length - 1]!, 1));
  }
  scanDates.add(todayIso);
  scanDates.add(addDaysIso(todayIso, 1));

  const seenIds = new Set<string>();
  const allActions: CalendarPrepAction[] = [];

  const pushAction = (action: CalendarPrepAction) => {
    if (seenIds.has(action.id)) return;
    seenIds.add(action.id);
    allActions.push(action);
  };

  for (const iso of Array.from(scanDates).sort()) {
    const entry = dayMap.get(iso);
    const planDay = planMap.get(iso);

    // 1. Frozen cooked component boxes linked to a day
    if (entry?.componentId && !entry.skipStorageConsumption && (entry.needsThawReminder ?? true)) {
      const comp = compMap.get(entry.componentId);
      if (comp && comp.storage === 'freezer') {
        pushAction({
          id: `thaw-comp-${iso}-${comp.id}`,
          kind: 'thaw_component',
          actionDateIso: addDaysIso(iso, -1),
          actionTime: '19:00',
          eatOnIso: iso,
          badgeLabel: 'Auftauen',
          title: comp.name,
          detail: `${comp.containerVolumeMl} ml Dose aus dem Gefrierfach in den Kühlschrank stellen`,
          component: comp,
        });
      }
    }

    // 2. Meal slots requiring defrosting or evening-before prep
    const resolved = resolveCalendarDaySlots({ dateIso: iso, entry, planDay, workSchedule });
    for (const slot of resolved.activeSlots) {
      for (const act of detectSlotPrepTasks(slot, iso, inventory)) {
        pushAction(act);
      }
    }

    // 3. Batch leftover link: highlight yesterday's cooking day when today eats a batch leftover
    const leftoverSlots = resolved.activeSlots.filter((s) => s.isBatchLeftover);
    if (leftoverSlots.length > 0) {
      const cookDateIso = addDaysIso(iso, -1);
      for (const ls of leftoverSlots) {
        const cleanTitle = ls.title.replace(/\s*\(batch-rest[^)]*\)/i, '').trim();
        pushAction({
          id: `batch-link-${iso}-${ls.id}`,
          kind: 'batch_cook',
          actionDateIso: cookDateIso,
          actionTime: '18:30',
          eatOnIso: iso,
          badgeLabel: 'Vorkochen',
          title: cleanTitle,
          detail: `Doppelte Portion kochen — Rest wird am Folgetag (${ls.label}) aufgewärmt`,
          slotId: ls.id,
        });
      }
    }
  }

  const actionsByActionDate = new Map<string, CalendarPrepAction[]>();
  const actionsByEatDate = new Map<string, CalendarPrepAction[]>();

  for (const act of allActions) {
    const listA = actionsByActionDate.get(act.actionDateIso) ?? [];
    listA.push(act);
    actionsByActionDate.set(act.actionDateIso, listA);

    const listE = actionsByEatDate.get(act.eatOnIso) ?? [];
    listE.push(act);
    actionsByEatDate.set(act.eatOnIso, listE);
  }

  const upcomingMaxIso = addDaysIso(todayIso, 4);
  const upcomingActions = allActions
    .filter(
      (a) =>
        a.kind !== 'batch_cook' &&
        a.eatOnIso >= todayIso &&
        (a.actionDateIso <= upcomingMaxIso || (visibleSet.has(a.actionDateIso) && a.actionDateIso <= upcomingMaxIso))
    )
    .sort((a, b) => a.actionDateIso.localeCompare(b.actionDateIso) || a.actionTime.localeCompare(b.actionTime));

  return {
    upcomingActions,
    actionsByActionDate,
    actionsByEatDate,
  };
}
