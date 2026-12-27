import { generateGuidedMealPlan, type GuidedPlanInput } from './smartPlanner';
import type { MealPlan, ReservedRecipe } from './types';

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

export interface ReservedBudgetAnalysis {
  hasConflict: boolean;
  /** Ist-Budget, das der Nutzer eingestellt hat. */
  currentBudgetEur: number;
  /** Günstigster realistischer Gesamtpreis, der alle aktiven Wunschrezepte + die volle Woche abdeckt. */
  minRequiredBudgetEur: number;
  /** Differenz über dem Budget (0, wenn alles passt). */
  overrunEur: number;
  /** Wie viele aktive Mahlzeit-Slots im erzeugten Plan noch leer blieben. */
  unfilledSlotsCount: number;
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
  return Math.ceil((value + 0.01) * 2) / 2;
}

export function countUnfilledPlanSlots(
  plan: MealPlan,
  dateAwayModes?: Record<string, string | undefined>
): number {
  let count = 0;
  for (const day of plan.days ?? []) {
    const away = dateAwayModes?.[day.dateIso];
    if (away === 'away' || away === 'eating_out') continue;
    const disabled = new Set(day.disabledSlotIds ?? []);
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

/**
 * Prüft vor dem Anwenden eines Plans, ob vorgemerkte Wunschrezepte + volle Woche
 * über dem Budget liegen oder Slots leer lassen. Gibt erst bei echtem Konflikt
 * detaillierte Zusatzkosten und Einsparmöglichkeiten je Rezept zurück.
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
    params.input.workSchedule?.dateAwayModes
  );
  const generatedTotal = roundMoney(Math.max(0, params.generatedPlan.estimatedTotalEur || 0));
  const overBudget = activeReserved.length > 0 && generatedTotal > currentBudgetEur + 0.05;
  const hasConflict = activeReserved.length > 0 && (overBudget || unfilledSlotsCount > 0);

  if (!hasConflict) {
    return {
      hasConflict: false,
      currentBudgetEur,
      minRequiredBudgetEur: Math.max(currentBudgetEur, roundUpHalfEuro(generatedTotal)),
      overrunEur: 0,
      unfilledSlotsCount,
      activeReservedCount: activeReserved.length,
      generatedPlan: params.generatedPlan,
      cheapestPlan: params.generatedPlan,
      perRecipeCosts: activeReserved.map((r) => ({
        reservedId: r.id,
        recipeId: r.recipe.id,
        title: r.recipe.title,
        preferredDateIso: r.preferredDateIso,
        servings: r.servings ?? r.recipe.servings ?? 2,
        estimatedExtraCostEur: estimateDirectRecipeExtraCost(r),
        marginalSavingsEur: 0,
        missingIngredientsCount:
          r.recipe.missingIngredients?.length ??
          r.recipe.ingredients?.filter((i) => i.status === 'fehlt').length ??
          0,
      })),
      reasonText: '',
    };
  }

  // Günstigstmöglichen Plan einmal berechnen, der alle aktiven Wunschrezepte behält.
  const cheapestPlan = computeCheapestPlanWithReserved(params.input, activeReserved);
  const cheapestTotal = roundMoney(
    Math.min(generatedTotal, Math.max(0, cheapestPlan.estimatedTotalEur || 0))
  );
  const bestPlan = cheapestTotal <= generatedTotal ? cheapestPlan : params.generatedPlan;
  const minRequiredBudgetEur = roundUpHalfEuro(
    Math.max(cheapestTotal, generatedTotal > 0 && cheapestTotal === 0 ? generatedTotal : cheapestTotal)
  );
  const overrunEur = roundMoney(Math.max(0, cheapestTotal - currentBudgetEur));

  // Direkte Zusatzkosten-Schätzung je Wunschrezept hält die Konflikt-Ansicht sofort reaktionsschnell.
  const perRecipeCosts: ReservedRecipeCostBreakdown[] = activeReserved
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

  const unfilledNote =
    unfilledSlotsCount > 0
      ? ` Zudem blieben ${unfilledSlotsCount} ${unfilledSlotsCount === 1 ? 'Mahlzeit' : 'Mahlzeiten'} im Zeitraum ohne Rezept.`
      : '';
  const reasonText =
    overrunEur > 0.05
      ? `Mit deinen ${activeReserved.length} vorgemerkten ${activeReserved.length === 1 ? 'Rezept' : 'Rezepten'} kostet die günstigste vollständige Woche ca. ${cheapestTotal.toFixed(2).replace('.', ',')} € — das liegt ${overrunEur.toFixed(2).replace('.', ',')} € über deinem Budget von ${currentBudgetEur.toFixed(2).replace('.', ',')} €.${unfilledNote}`
      : `Mit den aktuellen Vorgaben und vorgemerkten Rezepten konnten nicht alle Mahlzeiten innerhalb von ${currentBudgetEur.toFixed(2).replace('.', ',')} € geplant werden.${unfilledNote}`;

  return {
    hasConflict: true,
    currentBudgetEur,
    minRequiredBudgetEur: Math.max(minRequiredBudgetEur, roundUpHalfEuro(currentBudgetEur + overrunEur)),
    overrunEur,
    unfilledSlotsCount,
    activeReservedCount: activeReserved.length,
    generatedPlan: params.generatedPlan,
    cheapestPlan: bestPlan,
    perRecipeCosts,
    reasonText,
  };
}
