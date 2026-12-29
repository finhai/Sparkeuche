import type { ThawReminder } from './plannerLogic';
import type {
  CalendarDayEntry,
  CookedComponent,
  MealPlan,
  MealSlotIconKey,
  PlannedMealSlot,
  PlannedRecipe,
  StagedScanEntry,
} from './types';

export interface TodayMealEntry {
  key: string;
  kind: 'slot' | 'planned' | 'batch' | 'fallback_day';
  title: string;
  label: string;
  time: string;
  prepTime?: string;
  servings?: number;
  iconKey?: MealSlotIconKey;
  urgent?: boolean;
  isDraft?: boolean;
  isEaten?: boolean;
  isSkipped?: boolean;
  ingredientStatus: 'all_ready' | 'missing' | 'unknown';
  readyCount: number;
  necessaryCount: number;
  missingItems: Array<{ name: string; amount: string; storeHint?: string }>;
  slot?: PlannedMealSlot;
  plannedRecipe?: PlannedRecipe;
}

export interface TodayAlertItem {
  id: 'inbox' | 'thaw' | 'shopping_today' | 'draft_plan';
  tone: 'rose' | 'amber' | 'sky';
  title: string;
  detail: string;
  actionLabel: string;
  targetTab: 'inbox' | 'kalender' | 'wochenplan';
}

export interface TomorrowPreview {
  dateIso: string;
  meals: Array<{ time: string; label: string; title: string }>;
  thawNote: string | null;
  shoppingTripNote: string | null;
}

function normalizeTitle(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

function parseTimeSortKey(timeStr: string): number {
  const m = (timeStr || '').match(/(\d{1,2}):(\d{2})/);
  if (!m) return 99 * 60;
  let hours = Number.parseInt(m[1], 10);
  const mins = Number.parseInt(m[2], 10);
  if (/pm/i.test(timeStr) && hours < 12) hours += 12;
  if (/am/i.test(timeStr) && hours === 12) hours = 0;
  return hours * 60 + mins;
}

export function addDaysIsoUtc(iso: string, offsetDays: number): string {
  const ms = Date.parse(`${iso.slice(0, 10)}T12:00:00Z`);
  if (!Number.isFinite(ms)) return iso;
  const next = new Date(ms + offsetDays * 86_400_000);
  return next.toISOString().slice(0, 10);
}

/**
 * Single authoritative chronological timeline of everything scheduled to eat/cook today.
 * Deduplicates by normalized title so the same dish never appears twice.
 */
export function computeTodayMealsTimeline(params: {
  todayIso: string;
  mealPlan: MealPlan | null;
  plannedRecipes: PlannedRecipe[];
  activePlanned: PlannedRecipe | null;
  todayCalendar: CalendarDayEntry | null;
  todayComponent: CookedComponent | null;
}): TodayMealEntry[] {
  const { todayIso, mealPlan, plannedRecipes, activePlanned, todayCalendar, todayComponent } = params;
  const entries: TodayMealEntry[] = [];
  const seen = new Set<string>();
  const isDraft = mealPlan?.reviewStatus === 'draft';

  const pushUnique = (entry: TodayMealEntry) => {
    const key = normalizeTitle(entry.title);
    if (!key || seen.has(key)) return;
    seen.add(key);
    entries.push(entry);
  };

  // 1. Strict today's meal plan slots (authoritative daily schedule)
  const strictToday = mealPlan?.days?.find((d) => d.dateIso === todayIso) ?? null;
  if (strictToday && (strictToday.slots?.length ?? 0) > 0) {
    const sortedSlots = [...(strictToday.slots ?? [])].sort(
      (a, b) => parseTimeSortKey(a.time) - parseTimeSortKey(b.time)
    );
    for (const slot of sortedSlots) {
      if (!slot.title?.trim()) continue;
      const details = (slot.ingredientDetails ?? []).filter((d) => d.necessary);
      let readyCount = 0;
      const missingItems: Array<{ name: string; amount: string; storeHint?: string }> = [];
      for (const d of details) {
        if (!d.alreadyInWeekShopping && (d.status === 'vorrat' || d.status === 'ersetzt')) {
          readyCount += 1;
        } else if (d.status === 'fehlt' || d.alreadyInWeekShopping) {
          missingItems.push({
            name: d.name,
            amount: d.amount,
            storeHint: d.offerMatch?.store || slot.storeHint || undefined,
          });
        }
      }
      const ingredientStatus: TodayMealEntry['ingredientStatus'] =
        details.length === 0
          ? 'unknown'
          : missingItems.length === 0
            ? 'all_ready'
            : 'missing';

      pushUnique({
        key: `slot-${slot.id}`,
        kind: 'slot',
        title: slot.title.trim(),
        label: slot.label || 'Mahlzeit',
        time: slot.time || '',
        prepTime: slot.prepTime || undefined,
        servings: slot.servings || undefined,
        iconKey: slot.iconKey,
        isDraft,
        isEaten: slot.consumptionStatus === 'eaten',
        isSkipped: slot.consumptionStatus === 'skipped',
        ingredientStatus,
        readyCount,
        necessaryCount: details.length,
        missingItems,
        slot,
      });
    }
  } else if (strictToday?.mealTitle?.trim()) {
    pushUnique({
      key: `day-${strictToday.dateIso}`,
      kind: 'fallback_day',
      title: strictToday.mealTitle.trim(),
      label: 'Tagesgericht',
      time: '',
      prepTime: strictToday.prepTime || undefined,
      isDraft,
      ingredientStatus: 'unknown',
      readyCount: 0,
      necessaryCount: 0,
      missingItems: [],
    });
  }

  // 2. Active / pinned planned recipes due today (or overdue)
  const candidatePlanned: PlannedRecipe[] = [];
  if (activePlanned && (!activePlanned.cookDate || activePlanned.cookDate.slice(0, 10) <= todayIso)) {
    candidatePlanned.push(activePlanned);
  }
  for (const pr of plannedRecipes) {
    if (pr.cookDate && pr.cookDate.slice(0, 10) === todayIso) {
      candidatePlanned.push(pr);
    }
  }
  for (const pr of candidatePlanned) {
    const ings = (pr.recipe.ingredients ?? []).filter((i) => i.status !== 'optional_weggelassen');
    let readyCount = 0;
    const missingItems: Array<{ name: string; amount: string; storeHint?: string }> = [];
    for (const ing of ings) {
      if (ing.status === 'fehlt') {
        missingItems.push({ name: ing.name, amount: ing.amount || '' });
      } else {
        readyCount += 1;
      }
    }
    const ingredientStatus: TodayMealEntry['ingredientStatus'] =
      ings.length === 0
        ? 'unknown'
        : missingItems.length === 0
          ? 'all_ready'
          : 'missing';

    pushUnique({
      key: `planned-${pr.id}`,
      kind: 'planned',
      title: pr.recipe.title,
      label: pr.priority === 'hoch' ? 'Dringend kochen' : 'Spontan vorgemerkt',
      time: '',
      prepTime: pr.recipe.prepTime || undefined,
      servings: pr.recipe.servings || undefined,
      urgent: pr.priority === 'hoch',
      ingredientStatus,
      readyCount,
      necessaryCount: ings.length,
      missingItems,
      plannedRecipe: pr,
    });
  }

  // 3. Batch leftover linked on today's calendar entry
  if (todayComponent) {
    const title = todayCalendar?.freshBase
      ? `${todayComponent.name} + ${todayCalendar.freshBase}`
      : todayComponent.name;
    pushUnique({
      key: `batch-${todayComponent.id}`,
      kind: 'batch',
      title,
      label: 'Vorhandene Charge',
      time: '',
      servings: todayComponent.portionsRemaining || undefined,
      ingredientStatus: 'all_ready',
      readyCount: 1,
      necessaryCount: 1,
      missingItems: [],
    });
  }

  return entries;
}

/**
 * Returns only actionable alerts that genuinely require attention today.
 * Empty array means a calm day — render nothing.
 */
export function buildTodayAlerts(params: {
  todayIso: string;
  inbox: StagedScanEntry[];
  nextThaw: ThawReminder | null;
  mealPlan: MealPlan | null;
  todayCalendar: CalendarDayEntry | null;
  hasMealsToday: boolean;
  formatAmount?: (eur: number) => string;
}): TodayAlertItem[] {
  const { todayIso, inbox, nextThaw, mealPlan, todayCalendar, hasMealsToday, formatAmount } = params;
  const alerts: TodayAlertItem[] = [];

  if (inbox.length > 0) {
    alerts.push({
      id: 'inbox',
      tone: 'rose',
      title: inbox.length === 1 ? '1 Scan wartet auf Prüfung' : `${inbox.length} Scans warten auf Prüfung`,
      detail: 'Kassenbons oder Vorratsfotos prüfen, damit Bestand & Budget stimmen.',
      actionLabel: 'Inbox prüfen',
      targetTab: 'inbox',
    });
  }

  if (nextThaw && nextThaw.thawOnIso <= todayIso) {
    alerts.push({
      id: 'thaw',
      tone: 'amber',
      title: `Heute auftauen (abends): ${nextThaw.component.name}`,
      detail: 'Rechtzeitig in den Kühlschrank legen, damit morgen alles bereit ist.',
      actionLabel: 'Kalender',
      targetTab: 'kalender',
    });
  }

  const tripToday = (mealPlan?.shoppingTrips ?? []).find((t) => t.dateIso === todayIso) ?? null;
  if (tripToday) {
    const storesText = tripToday.stores?.length ? tripToday.stores.join(', ') : '';
    const eurText =
      tripToday.estimatedEur > 0 && formatAmount ? ` · ca. ${formatAmount(tripToday.estimatedEur)}` : '';
    alerts.push({
      id: 'shopping_today',
      tone: 'sky',
      title: `Heute einkaufen${storesText ? `: ${storesText}` : ''}`,
      detail: `${tripToday.itemKeys.length} Artikel geplant (${tripToday.freshCount} frisch${eurText}).`,
      actionLabel: 'Liste öffnen',
      targetTab: 'wochenplan',
    });
  } else if (todayCalendar?.hasShopping) {
    alerts.push({
      id: 'shopping_today',
      tone: 'sky',
      title: `Heute einkaufen${todayCalendar.shoppingStore ? `: ${todayCalendar.shoppingStore}` : ''}`,
      detail: todayCalendar.shoppingTime
        ? `Geplant um ${todayCalendar.shoppingTime} Uhr.`
        : 'Einkaufstermin im Küchenkalender vorgemerkt.',
      actionLabel: 'Liste öffnen',
      targetTab: 'wochenplan',
    });
  }

  if (mealPlan?.reviewStatus === 'draft' && hasMealsToday) {
    alerts.push({
      id: 'draft_plan',
      tone: 'amber',
      title: 'Wochenplan ist noch ein Entwurf',
      detail: 'Erst nach Bestätigung werden die fehlenden Zutaten auf deine Einkaufsliste gelegt.',
      actionLabel: 'Plan prüfen',
      targetTab: 'wochenplan',
    });
  }

  return alerts;
}

export function computeTomorrowPreview(params: {
  todayIso: string;
  mealPlan: MealPlan | null;
  thawReminders: ThawReminder[];
}): TomorrowPreview {
  const { todayIso, mealPlan, thawReminders } = params;
  const tomorrowIso = addDaysIsoUtc(todayIso, 1);
  const tomorrowDay = mealPlan?.days?.find((d) => d.dateIso === tomorrowIso) ?? null;

  const meals: TomorrowPreview['meals'] = [];
  if (tomorrowDay?.slots?.length) {
    const sorted = [...tomorrowDay.slots].sort(
      (a, b) => parseTimeSortKey(a.time) - parseTimeSortKey(b.time)
    );
    for (const s of sorted) {
      if (s.title?.trim()) {
        meals.push({ time: s.time || '', label: s.label || 'Mahlzeit', title: s.title.trim() });
      }
    }
  } else if (tomorrowDay?.mealTitle?.trim()) {
    meals.push({ time: '', label: 'Tagesgericht', title: tomorrowDay.mealTitle.trim() });
  }

  const thawTomorrow = thawReminders.find((t) => t.thawOnIso === tomorrowIso) ?? null;
  const tripTomorrow = (mealPlan?.shoppingTrips ?? []).find((t) => t.dateIso === tomorrowIso) ?? null;

  return {
    dateIso: tomorrowIso,
    meals,
    thawNote: thawTomorrow ? `Morgen auftauen: ${thawTomorrow.component.name}` : null,
    shoppingTripNote: tripTomorrow
      ? `Morgen einkaufen: ${tripTomorrow.itemKeys.length} Art.${tripTomorrow.stores?.length ? ` (${tripTomorrow.stores.join(', ')})` : ''}`
      : null,
  };
}
