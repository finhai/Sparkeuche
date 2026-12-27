import { generateGuidedMealPlan, type GuidedPlanInput } from './smartPlanner';
import type { CalendarDayEntry, MealPlan, ReservedRecipe } from './types';

export interface ReservedRecipeCostBreakdown {
  reservedId: string;
  recipeId: string;
  title: string;
  preferredDateIso?: string;
  servings: number;
  /** Geschätzter direkter Zusatzpreis für Einkäufe dieses Wunschrezepts (EUR). */
  estimatedExtraCostEur: number;
  /** Ersparnis im Wochenplan, wenn genau dieses Wunschrezept ausgelassen wird (EUR). */
  marginalSavingsEur: number;
  missingIngredientsCount: number;
}

export type ReservedConflictKind =
  | 'none'
  | 'budget_overrun'
  | 'unassigned_reserved'
  | 'unfilled_slots';

export interface ReservedBudgetAnalysis {
  hasConflict: boolean;
  conflictKind: ReservedConflictKind;
  /** Ist-Budget, das der Nutzer eingestellt hat. */
  currentBudgetEur: number;
  /** Günstigster realistischer Gesamtpreis, der alle aktiven Wunschrezepte + die volle Woche abdeckt. */
  minRequiredBudgetEur: number;
  /** Differenz über dem Budget (0, wenn alles passt). */
  overrunEur: number;
  /** Wie viele aktive Mahlzeit-Slots im erzeugten Plan noch leer blieben. */
  unfilledSlotsCount: number;
  /** Wie viele vorgemerkte Wunschrezepte aktuell nicht mehr platziert werden konnten. */
  unassignedReservedCount: number;
  /** Wie viele vorgemerkte Wunschrezepte aktuell im Konflikt berücksichtigt sind. */
  activeReservedCount: number;
  /** Plan-Entwurf, der mit den aktuellen Einstellungen erzeugt wurde. */
  generatedPlan: MealPlan;
  /** Plan-Entwurf mit günstigstem realistischen Budget (ohne Kürzung der Wunschrezepte). */
  cheapestPlan: MealPlan;
  /** Zusatzkosten-Aufschlüsselung je vorgemerktem Rezept (teuerste zuerst). */
  perRecipeCosts: ReservedRecipeCostBreakdown[];
  /** Kurze, ehrliche Erklärung für die UI. */
  reasonText: string;
}

function roundMoney(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

function roundUpHalfEuro(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  // Exact 0,50-€ multiples should stay exact (never jump 14.00 -> 14.50).
  return Math.ceil((value - 1e-6) * 2) / 2;
}

function isDayMarkedAwayOrNoCook(
  day: MealPlan['days'][number],
  dateAwayModes?: Record<string, string | undefined>,
  calByDate?: Map<string, CalendarDayEntry>,
  opts?: { clearedAwayDates?: Set<string>; ignoreCalendarAwayModes?: boolean }
): boolean {
  const away = dateAwayModes?.[day.dateIso];
  if (away === 'away' || away === 'eating_out') return true;
  if (!opts?.ignoreCalendarAwayModes && !opts?.clearedAwayDates?.has(day.dateIso)) {
    const cal = calByDate?.get(day.dateIso);
    if (cal && (cal.skipStorageConsumption || cal.dayMode === 'away' || cal.dayMode === 'eating_out')) {
      return true;
    }
  }
  const noteLow = (day.note ?? '').toLowerCase();
  const titleLow = (day.mealTitle ?? '').toLowerCase();
  if (
    noteLow.includes('auswärts') ||
    noteLow.includes('kein kochen') ||
    noteLow.includes('alle essenszeiten für diesen tag ausgesetzt') ||
    titleLow.includes('auswärts') ||
    titleLow.includes('kein kochen') ||
    titleLow.includes('abwesend')
  ) {
    return true;
  }
  return false;
}

export function countUnfilledPlanSlots(
  plan: MealPlan,
  dateAwayModes?: Record<string, string | undefined>,
  calendarDays?: CalendarDayEntry[],
  opts?: { clearedAwayDates?: string[]; ignoreCalendarAwayModes?: boolean }
): number {
  const calByDate = calendarDays ? new Map(calendarDays.map((c) => [c.dateIso, c])) : undefined;
  const normalizedOpts = opts
    ? {
        clearedAwayDates: opts.clearedAwayDates ? new Set(opts.clearedAwayDates) : undefined,
        ignoreCalendarAwayModes: opts.ignoreCalendarAwayModes,
      }
    : undefined;
  let count = 0;
  for (const day of plan.days ?? []) {
    if (isDayMarkedAwayOrNoCook(day, dateAwayModes, calByDate, normalizedOpts)) continue;
    const disabled = new Set(day.disabledSlotIds ?? []);
    if (plan.slotConfigs && plan.slotConfigs.length > 0) {
      const enabledSlots = plan.slotConfigs.filter((s) => s.enabled && !disabled.has(s.id));
      if (enabledSlots.length === 0) continue;
    }
    if (!day.slots || day.slots.length === 0) {
      if (!day.mealTitle || !day.mealTitle.trim()) count += 1;
      continue;
    }
    for (const slot of day.slots) {
      if (disabled.has(slot.slotId)) continue;
      if (!slot.title || !slot.title.trim()) count += 1;
    }
  }
  return count;
}

function estimateDirectRecipeExtraCost(reserved: ReservedRecipe): number {
  const baseServings = Math.max(1, reserved.recipe.servings || 1);
  const desiredServings = Math.max(1, reserved.servings || baseServings);
  const baseCost = Math.max(0, Number(reserved.recipe.estimatedExtraCostEur) || 0);
  if (baseCost > 0) {
    return roundMoney(baseCost * (desiredServings / baseServings));
  }
  // Fallback für Katalog-Rezepte ohne vorkalkulierten Preis: grobe Schätzung pro fehlender Zutat.
  const missingCount = Math.max(
    reserved.recipe.missingIngredients?.length ?? 0,
    reserved.recipe.ingredients?.filter((i) => i.status === 'fehlt').length ?? 0
  );
  return roundMoney(missingCount * 1.35 * Math.min(2.5, desiredServings / baseServings));
}

function computeCheapestPlanWithReserved(
  input: GuidedPlanInput,
  activeReserved: ReservedRecipe[]
): MealPlan {
  return generateGuidedMealPlan({
    ...input,
    reservedRecipes: activeReserved,
    goals: {
      ...input.goals,
      prioritizePantry: true,
      includeBatchLeftovers: true,
      tightBudgetMode: true,
      strictCheapOffersOnly: false,
    },
  });
}

function buildPerRecipeCosts(activeReserved: ReservedRecipe[]): ReservedRecipeCostBreakdown[] {
  return activeReserved
    .map((reserved) => {
      const directEstimate = estimateDirectRecipeExtraCost(reserved);
      return {
        reservedId: reserved.id,
        recipeId: reserved.recipe.id,
        title: reserved.recipe.title,
        preferredDateIso: reserved.preferredDateIso,
        servings: reserved.servings ?? reserved.recipe.servings ?? 2,
        estimatedExtraCostEur: directEstimate,
        marginalSavingsEur: directEstimate,
        missingIngredientsCount:
          reserved.recipe.missingIngredients?.length ??
          reserved.recipe.ingredients?.filter((i) => i.status === 'fehlt').length ??
          0,
      };
    })
    .sort((a, b) => b.estimatedExtraCostEur - a.estimatedExtraCostEur || a.title.localeCompare(b.title, 'de'));
}

/**
 * Prüft vor dem Anwenden eines Plans ehrlich, ob:
 * 1) ein echter Budget-Überzug vorliegt (cheapestTotal > currentBudgetEur + 0.05),
 * 2) vorgemerkte Wunschrezepte wegen zu wenig freier Tage nicht platziert werden konnten, oder
 * 3) aktive Essenszeiten unerwartet leer blieben.
 * Erhöht das vorgeschlagene Budget NIEMALS künstlich, wenn der Plan bereits im Budget liegt.
 */
export function analyzeReservedBudgetConflict(params: {
  input: GuidedPlanInput;
  generatedPlan: MealPlan;
  reservedRecipes: ReservedRecipe[];
  excludedReservedIds?: string[];
}): ReservedBudgetAnalysis {
  const excludedSet = new Set(params.excludedReservedIds ?? []);
  const activeReserved = params.reservedRecipes.filter((r) => !excludedSet.has(r.id));
  const currentBudgetEur = roundMoney(Math.max(0, params.input.planBudgetEur || 0));
  const unfilledSlotsCount = countUnfilledPlanSlots(
    params.generatedPlan,
    params.input.workSchedule?.dateAwayModes,
    params.input.calendarDays,
    {
      clearedAwayDates: params.input.clearedAwayDates,
      ignoreCalendarAwayModes: params.input.ignoreCalendarAwayModes,
    }
  );
  const unassignedReservedCount = activeReserved.filter((r) =>
    (params.generatedPlan.unassignedReservedIds ?? []).includes(r.id)
  ).length;
  const generatedTotal = roundMoney(Math.max(0, params.generatedPlan.estimatedTotalEur || 0));
  const overBudget = activeReserved.length > 0 && generatedTotal > currentBudgetEur + 0.05;
  const hasConflict =
    activeReserved.length > 0 &&
    (overBudget || unfilledSlotsCount > 0 || unassignedReservedCount > 0);

  if (!hasConflict) {
    return {
      hasConflict: false,
      conflictKind: 'none',
      currentBudgetEur,
      minRequiredBudgetEur: currentBudgetEur,
      overrunEur: 0,
      unfilledSlotsCount,
      unassignedReservedCount,
      activeReservedCount: activeReserved.length,
      generatedPlan: params.generatedPlan,
      cheapestPlan: params.generatedPlan,
      perRecipeCosts: buildPerRecipeCosts(activeReserved),
      reasonText: '',
    };
  }

  // Nur bei echtem Budget-Überzug einen zusätzlichen Spar-Pass rechnen; sonst sofort antworten.
  const cheapestPlan = overBudget
    ? computeCheapestPlanWithReserved(params.input, activeReserved)
    : params.generatedPlan;
  const cheapestTotal = roundMoney(
    overBudget
      ? Math.min(generatedTotal, Math.max(0, cheapestPlan.estimatedTotalEur || 0))
      : generatedTotal
  );
  const bestPlan = cheapestTotal <= generatedTotal ? cheapestPlan : params.generatedPlan;
  const overrunEur = roundMoney(Math.max(0, cheapestTotal - currentBudgetEur));
  const reallyOverBudget = overrunEur > 0.05;
  const minRequiredBudgetEur = reallyOverBudget
    ? roundUpHalfEuro(cheapestTotal)
    : currentBudgetEur;

  const perRecipeCosts = buildPerRecipeCosts(activeReserved);
  const conflictKind: ReservedConflictKind = reallyOverBudget
    ? 'budget_overrun'
    : unassignedReservedCount > 0
      ? 'unassigned_reserved'
      : 'unfilled_slots';

  const unfilledNote =
    unfilledSlotsCount > 0
      ? ` Zudem blieben ${unfilledSlotsCount} aktive ${unfilledSlotsCount === 1 ? 'Mahlzeit' : 'Mahlzeiten'} im Zeitraum ohne Rezept.`
      : '';
  const unassignedNote =
    unassignedReservedCount > 0
      ? ` ${unassignedReservedCount} vorgemerkte${unassignedReservedCount === 1 ? 's Rezept passt' : ' Rezepte passen'} wegen abwesender oder deaktivierter Tage nicht mehr in den Zeitraum.`
      : '';

  const reasonText = reallyOverBudget
    ? `Mit deinen ${activeReserved.length} vorgemerkten ${activeReserved.length === 1 ? 'Rezept' : 'Rezepten'} kostet die günstigste vollständige Woche ca. ${cheapestTotal.toFixed(2).replace('.', ',')} € — das liegt ${overrunEur.toFixed(2).replace('.', ',')} € über deinem Budget von ${currentBudgetEur.toFixed(2).replace('.', ',')} €.${unassignedNote}${unfilledNote}`
    : unassignedReservedCount > 0
      ? `Dein Budget von ${currentBudgetEur.toFixed(2).replace('.', ',')} € reicht aus (ca. ${cheapestTotal.toFixed(2).replace('.', ',')} €).${unassignedNote}${unfilledNote} Wähle oben ein Rezept ab oder gib einen Tag frei.`
      : `Dein Budget von ${currentBudgetEur.toFixed(2).replace('.', ',')} € reicht aus (ca. ${cheapestTotal.toFixed(2).replace('.', ',')} €), aber nicht alle aktiven Essenszeiten konnten befüllt werden.${unfilledNote}`;

  return {
    hasConflict: true,
    conflictKind,
    currentBudgetEur,
    minRequiredBudgetEur,
    overrunEur,
    unfilledSlotsCount,
    unassignedReservedCount,
    activeReservedCount: activeReserved.length,
    generatedPlan: params.generatedPlan,
    cheapestPlan: bestPlan,
    perRecipeCosts,
    reasonText,
  };
}
