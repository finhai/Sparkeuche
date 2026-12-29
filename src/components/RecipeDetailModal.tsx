import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Ban,
  BookmarkPlus,
  Check,
  Clock,
  ExternalLink,
  Flame,
  Heart,
  Lightbulb,
  Minus,
  Plus,
  ShoppingCart,
  Utensils,
  X,
} from 'lucide-react';
import { StepDurationChips } from './KitchenTimer';
import { ReserveRecipeButton } from './ReserveRecipeButton';
import { isIngredientInList, parseDislikesList } from '../lib/reservedRecipes';
import {
  extractBakingMeta,
  extractMiseEnPlaceHints,
  findIngredientSubstitute,
  getRecipeLinkAction,
} from '../lib/cookingHelpers';
import {
  convertRecipeStepUnits,
  formatIngredientForUnitSystem,
  type UnitSystem,
} from '../lib/cookingUnits';
import { scaleIngredientAmount } from '../lib/domain';
import type { InventoryItem, PlannedMealSlot, RecipeCard, ReservedRecipe } from '../lib/types';

const RECIPE_CHECK_STORAGE_PREFIX = 'sparkueche_recipe_checks_v1::';

interface RecipeCheckState {
  ingredients: Record<number, boolean>;
  steps: Record<number, boolean>;
}

function loadRecipeChecks(key: string): RecipeCheckState {
  try {
    const raw = window.localStorage.getItem(`${RECIPE_CHECK_STORAGE_PREFIX}${key}`);
    if (!raw) return { ingredients: {}, steps: {} };
    const parsed = JSON.parse(raw) as Partial<RecipeCheckState>;
    return {
      ingredients: parsed.ingredients ?? {},
      steps: parsed.steps ?? {},
    };
  } catch {
    return { ingredients: {}, steps: {} };
  }
}

function saveRecipeChecks(key: string, next: RecipeCheckState) {
  try {
    window.localStorage.setItem(`${RECIPE_CHECK_STORAGE_PREFIX}${key}`, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

interface RecipeDetailModalProps {
  open: boolean;
  onClose: () => void;
  slot?: PlannedMealSlot | null;
  recipe?: RecipeCard | null;
  inventory?: InventoryItem[];
  initialServings?: number;
  unitSystem?: UnitSystem;
  isAlreadyCustom?: boolean;
  todayIso?: string;
  reservedRecipes?: ReservedRecipe[];
  onReserveRecipe?: (recipe: RecipeCard, opts?: { preferredDateIso?: string; servings?: number }) => void;
  onUnreserveRecipe?: (idOrRecipeId: string) => void;
  onAddIngredientsToShopping?: (ingredientNames: string[], recipeTitle: string) => void;
  onSaveToCustomRecipes?: (recipe: RecipeCard) => void;
  onStartStepTimer?: (seconds: number, label: string, opts?: { sourceStepNumber?: number }) => void;
  onMarkCooked?: (servings: number) => void;
  markCookedLabel?: string;
  preferredFoods?: string[];
  dislikes?: string;
  onToggleIngredientPreference?: (ingredientName: string, target: 'favorite' | 'dislike') => void;
}

export const RecipeDetailModal: React.FC<RecipeDetailModalProps> = ({
  open,
  onClose,
  slot,
  recipe,
  inventory = [],
  initialServings,
  unitSystem = 'metric',
  isAlreadyCustom = false,
  todayIso = new Date().toISOString().slice(0, 10),
  reservedRecipes = [],
  onReserveRecipe,
  onUnreserveRecipe,
  onAddIngredientsToShopping,
  onSaveToCustomRecipes,
  onStartStepTimer,
  onMarkCooked,
  markCookedLabel,
  preferredFoods = [],
  dislikes = '',
  onToggleIngredientPreference,
}) => {
  const baseServings = Math.max(1, recipe?.servings || slot?.servings || 1);
  const [servings, setServings] = useState<number>(() =>
    Math.max(1, initialServings || slot?.servings || recipe?.servings || 1)
  );
  const [savedNotice, setSavedNotice] = useState(false);
  const [addedToListNotice, setAddedToListNotice] = useState(false);
  const [justCompletedStepIdx, setJustCompletedStepIdx] = useState<number | null>(null);

  const storageKey = recipe?.id || slot?.id || recipe?.title || slot?.title || 'default';
  const [checks, setChecks] = useState<RecipeCheckState>(() => loadRecipeChecks(storageKey));

  useEffect(() => {
    setChecks(loadRecipeChecks(storageKey));
    setJustCompletedStepIdx(null);
    setAddedToListNotice(false);
    setSavedNotice(false);
  }, [storageKey, open]);

  const title = recipe?.title || slot?.title || 'Rezept';
  const prepTime = recipe?.prepTime || slot?.prepTime || '';
  const rawSourceUrl = recipe?.sourceUrl || slot?.sourceUrl || '';
  const linkAction = useMemo(
    () => getRecipeLinkAction(rawSourceUrl, recipe?.isDirectSource),
    [rawSourceUrl, recipe?.isDirectSource]
  );

  const originLabel = useMemo(() => {
    if (recipe?.isCustom || isAlreadyCustom) return 'Eigenes Rezept';
    if (linkAction?.domain) return `Quelle: ${linkAction.domain}`;
    const st = (recipe?.sourceTitle || slot?.sourceTitle || '').trim();
    if (st && st !== 'SparKüche Rezept' && st !== 'SparKüche') return st;
    if (slot?.isBatchLeftover) return 'Meal-Prep / Batch-Rest';
    return 'Lokaler Rezept-Katalog';
  }, [isAlreadyCustom, linkAction?.domain, recipe?.isCustom, recipe?.sourceTitle, slot?.isBatchLeftover, slot?.sourceTitle]);

  const ingredients = useMemo(() => {
    if (slot?.ingredientDetails && slot.ingredientDetails.length > 0) {
      const slotBase = Math.max(1, slot.servings || baseServings);
      const ratio = servings / slotBase;
      return slot.ingredientDetails.map((d) => ({
        name: d.name,
        amount: formatIngredientForUnitSystem(
          Math.abs(ratio - 1) > 0.01 && d.amount
            ? scaleIngredientAmount(d.amount, ratio)
            : d.amount,
          unitSystem
        ),
        status: d.alreadyInWeekShopping ? 'kaufen' : d.status,
        note: d.substituteWith
          ? `Ersatz: ${d.substituteWith}`
          : d.pantryMatchName && d.pantryMatchName.toLowerCase() !== d.name.toLowerCase()
            ? `Vorrat: ${d.pantryMatchName}`
            : undefined,
        necessary: d.necessary,
      }));
    }
    if (recipe?.ingredients && recipe.ingredients.length > 0) {
      const ratio = servings / baseServings;
      return recipe.ingredients.map((ing) => ({
        name: ing.name,
        amount: formatIngredientForUnitSystem(
          servings !== baseServings && ing.amount
            ? scaleIngredientAmount(ing.amount, ratio)
            : ing.amount,
          unitSystem
        ),
        status: ing.status,
        note: undefined,
        necessary: ing.status !== 'optional_weggelassen',
      }));
    }
    return [];
  }, [baseServings, recipe?.ingredients, servings, slot?.ingredientDetails, slot?.servings, unitSystem]);

  const steps = useMemo(() => {
    if (recipe?.steps && recipe.steps.length > 0) return recipe.steps;
    if (slot?.steps && slot.steps.length > 0) return slot.steps;
    return [];
  }, [recipe?.steps, slot?.steps]);

  const bakingMeta = useMemo(
    () =>
      extractBakingMeta({
        title,
        summary: recipe?.summary || slot?.whyGoodForSlot || '',
        equipmentNotes: recipe?.equipmentNotes || '',
        tags: recipe?.tags,
        ingredients: recipe?.ingredients ?? [],
        steps,
      }),
    [recipe?.equipmentNotes, recipe?.ingredients, recipe?.summary, recipe?.tags, slot?.whyGoodForSlot, steps, title]
  );

  const miseEnPlace = useMemo(
    () =>
      extractMiseEnPlaceHints(steps, {
        title,
        summary: recipe?.summary || '',
        equipmentNotes: recipe?.equipmentNotes || '',
        tags: recipe?.tags,
        ingredients: recipe?.ingredients ?? [],
        steps,
      }),
    [recipe?.equipmentNotes, recipe?.ingredients, recipe?.summary, recipe?.tags, steps, title]
  );

  const missingIngredientNames = useMemo(
    () =>
      ingredients
        .filter((i) => i.status === 'fehlt' || i.status === 'kaufen')
        .map((i) => i.name),
    [ingredients]
  );

  const synthesizedRecipeCard: RecipeCard = useMemo(
    () =>
      recipe ?? {
        id: `plan-slot-${slot?.id || Date.now()}`,
        title,
        prepTime: prepTime || '25 Min.',
        prepMinutes: slot?.prepMinutes || 25,
        servings,
        dietTags: [],
        cuisine: 'Alltag',
        requiredEquipment: [],
        estimatedExtraCostEur: slot?.estimatedCostEur || 0,
        summary: slot?.whyGoodForSlot || '',
        ingredients: ingredients.map((ing) => ({
          name: ing.name,
          amount: ing.amount,
          amountNoScale: ing.amount,
          status:
            ing.status === 'fehlt' || ing.status === 'kaufen'
              ? ('fehlt' as const)
              : ing.status === 'ersetzt'
                ? ('ersetzt' as const)
                : ('vorrat' as const),
        })),
        steps,
        usedIngredients: slot?.usedFromPantry ?? [],
        missingIngredients: slot?.buyItems ?? [],
        equipmentNotes: '',
        sourceTitle: slot?.sourceTitle || 'Aus Wochenplan',
        sourceUrl: linkAction?.url ?? '',
        isDirectSource: Boolean(linkAction),
      },
    [ingredients, linkAction, prepTime, recipe, servings, slot, steps, title]
  );

  const canSaveAsCustom = Boolean(
    onSaveToCustomRecipes && !isAlreadyCustom && !recipe?.isCustom && !slot?.isBatchLeftover
  );

  const toggleIngredientCheck = (idx: number) => {
    setChecks((prev) => {
      const next: RecipeCheckState = {
        ...prev,
        ingredients: { ...prev.ingredients, [idx]: !prev.ingredients[idx] },
      };
      saveRecipeChecks(storageKey, next);
      return next;
    });
  };

  const toggleStepCheck = (idx: number) => {
    setChecks((prev) => {
      const willBeDone = !prev.steps[idx];
      const next: RecipeCheckState = {
        ...prev,
        steps: { ...prev.steps, [idx]: willBeDone },
      };
      saveRecipeChecks(storageKey, next);
      setJustCompletedStepIdx(willBeDone ? idx : null);
      return next;
    });
  };

  const handleSaveCustom = () => {
    if (!onSaveToCustomRecipes) return;
    onSaveToCustomRecipes({
      ...synthesizedRecipeCard,
      id: recipe ? `custom-copy-${Date.now()}` : `custom-plan-${Date.now()}`,
      isCustom: true,
      sourceTitle: recipe?.sourceTitle || originLabel,
    });
    setSavedNotice(true);
  };

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 sk-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recipe-detail-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[#1A131E] border border-[#F5EFF3]/15 shadow-2xl overflow-hidden sk-modal-panel">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#F5EFF3]/10 bg-[#211826]">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#6D214F]/35 border border-[#C94B82]/40 text-[#F5A8CA] font-medium">
                <Utensils className="w-3 h-3" />
                {originLabel}
              </span>
              {prepTime && (
                <span className="inline-flex items-center gap-1 text-[#CFC1CB] tabular-nums">
                  <Clock className="w-3 h-3 text-[#A896A3]" />
                  {prepTime}
                </span>
              )}
              {recipe?.difficulty && <span className="text-[#A896A3]">· {recipe.difficulty}</span>}
              {recipe?.cuisine && <span className="text-[#A896A3]">· {recipe.cuisine}</span>}
            </div>
            <h2
              id="recipe-detail-modal-title"
              className="font-serif text-xl font-medium text-[#F5EFF3] leading-snug"
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Rezeptansicht schließen"
            className="w-9 h-9 rounded-lg text-[#A896A3] hover:text-[#F5EFF3] hover:bg-[#2A2030] inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 text-sm">
          {(recipe?.summary || slot?.whyGoodForSlot) && (
            <p className="text-xs text-[#CFC1CB] leading-relaxed">
              {recipe?.summary || slot?.whyGoodForSlot}
            </p>
          )}

          {/* Baking Metadata Badges */}
          {bakingMeta.isBaking &&
            Boolean(
              bakingMeta.ovenTempC ||
                bakingMeta.heatMode ||
                bakingMeta.panSize ||
                bakingMeta.leaveningNote
            ) && (
            <div className="rounded-xl bg-[#2A1B29]/75 border border-[#DE6B9C]/30 px-3.5 py-2.5 space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-[#F5EFF3]">
                <Flame className="w-3.5 h-3.5 text-[#DE6B9C] shrink-0" />
                <span className="font-semibold">Back-Parameter</span>
                {bakingMeta.ovenTempC && (
                  <span className="px-2 py-0.5 rounded bg-[#1D1620] border border-[#F5EFF3]/10 tabular-nums">
                    {unitSystem === 'imperial'
                      ? `${Math.round((bakingMeta.ovenTempC * 9) / 5 + 32)} °F`
                      : `${bakingMeta.ovenTempC} °C`}
                  </span>
                )}
                {bakingMeta.heatMode && (
                  <span className="px-2 py-0.5 rounded bg-[#1D1620] border border-[#F5EFF3]/10">
                    {bakingMeta.heatMode}
                  </span>
                )}
                {bakingMeta.panSize && (
                  <span className="px-2 py-0.5 rounded bg-[#1D1620] border border-[#F5EFF3]/10">
                    {bakingMeta.panSize}
                  </span>
                )}
              </div>
              {bakingMeta.leaveningNote && (
                <p className="text-[11px] text-[#E4B45C] leading-snug">
                  Hinweis beim Skalieren: {bakingMeta.leaveningNote}
                </p>
              )}
            </div>
          )}

          {/* Meta badges: equipment / diet / allergens */}
          {recipe &&
            (recipe.requiredEquipment.length > 0 ||
              recipe.dietTags.length > 0 ||
              (recipe.allergens?.length ?? 0) > 0) && (
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {recipe.dietTags.map((tag) => (
                  <span
                    key={`diet-${tag}`}
                    className="px-2 py-0.5 rounded-md bg-[#6EC494]/12 border border-[#6EC494]/25 text-[#8DD8AE]"
                  >
                    {tag}
                  </span>
                ))}
                {recipe.requiredEquipment.map((eq) => (
                  <span
                    key={`eq-${eq}`}
                    className="px-2 py-0.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/10 text-[#CFC1CB]"
                  >
                    Gerät: {eq}
                  </span>
                ))}
                {(recipe.allergens ?? []).map((alg) => (
                  <span
                    key={`alg-${alg}`}
                    className="px-2 py-0.5 rounded-md bg-[#E4B45C]/12 border border-[#E4B45C]/30 text-[#E4B45C]"
                  >
                    Allergen: {alg}
                  </span>
                ))}
              </div>
            )}

          {/* Mise-en-place hint BEFORE Step 1 */}
          {miseEnPlace.length > 0 && (
            <div className="rounded-xl bg-[#161119] border border-[#E4B45C]/30 px-3.5 py-2.5 space-y-1.5 text-xs">
              <p className="font-semibold text-[#E4B45C] inline-flex items-center gap-1.5">
                <Lightbulb className="w-3.5 h-3.5" />
                Vor dem Start bereitlegen
              </p>
              <ul className="space-y-0.5 text-[11px] text-[#CFC1CB]">
                {miseEnPlace.map((hint, idx) => (
                  <li key={`${hint.kind}-${idx}`}>
                    <span className="font-medium text-[#F5EFF3]">{hint.label}:</span> {hint.detail}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Ingredients + servings scaler + persistent check-off + substitute hints */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#A896A3]">
                Zutaten ({ingredients.length})
              </h3>
              <div className="flex items-center gap-2">
                {onAddIngredientsToShopping && ingredients.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const listToAdd =
                        missingIngredientNames.length > 0
                          ? missingIngredientNames
                          : ingredients.map((i) => i.name);
                      onAddIngredientsToShopping(listToAdd, title);
                      setAddedToListNotice(true);
                    }}
                    className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#6EC494]/60 text-[11px] font-medium text-[#6EC494] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ShoppingCart className="w-3 h-3" />
                    {addedToListNotice
                      ? 'Auf Liste ✓'
                      : missingIngredientNames.length > 0
                        ? `Fehlende (${missingIngredientNames.length}) auf Liste`
                        : 'Zutaten auf Liste'}
                  </button>
                )}
                <div className="inline-flex items-center rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 p-0.5">
                  <button
                    type="button"
                    onClick={() => setServings((s) => Math.max(1, s - 1))}
                    aria-label="Portionen verringern"
                    className="w-7 h-7 rounded-md text-[#CFC1CB] hover:bg-[#1D1620] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="px-2 text-xs font-medium text-[#F5EFF3] tabular-nums min-w-[54px] text-center">
                    {servings} Port.
                  </span>
                  <button
                    type="button"
                    onClick={() => setServings((s) => Math.min(12, s + 1))}
                    aria-label="Portionen erhöhen"
                    className="w-7 h-7 rounded-md text-[#CFC1CB] hover:bg-[#1D1620] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>

            {ingredients.length === 0 ? (
              <p className="text-xs text-[#A896A3]">Keine Zutatenliste hinterlegt.</p>
            ) : (
              <ul className="divide-y divide-[#F5EFF3]/[0.06] rounded-xl bg-[#151018] border border-[#F5EFF3]/[0.08] overflow-hidden">
                {ingredients.map((ing, idx) => {
                  const isMissing = ing.status === 'fehlt' || ing.status === 'kaufen';
                  const isReplaced = ing.status === 'ersetzt';
                  const isChecked = Boolean(checks.ingredients[idx]);
                  const substitute = isMissing
                    ? findIngredientSubstitute(ing.name, inventory)
                    : null;
                  return (
                    <li key={`${ing.name}-${idx}`} className="px-3.5 py-2 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => toggleIngredientCheck(idx)}
                          aria-pressed={isChecked}
                          className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer flex-1"
                        >
                          <span
                            className={`w-4 h-4 rounded border inline-flex items-center justify-center shrink-0 ${
                              isChecked
                                ? 'bg-[#6EC494]/25 border-[#6EC494]/70 text-[#6EC494]'
                                : 'border-[#F5EFF3]/25'
                            }`}
                          >
                            {isChecked && <Check className="w-3 h-3" />}
                          </span>
                          <span
                            className={`font-medium truncate ${
                              isChecked ? 'line-through text-[#A896A3]' : 'text-[#F5EFF3]'
                            }`}
                          >
                            {ing.name}
                          </span>
                          {ing.note && (
                            <span className="text-[11px] text-[#A896A3] truncate">· {ing.note}</span>
                          )}
                        </button>
                        <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                          {ing.amount && <span className="text-[#CFC1CB]">{ing.amount}</span>}
                          <span
                            className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${
                              isMissing
                                ? 'bg-[#7DD3FC]/15 text-[#7DD3FC]'
                                : isReplaced
                                  ? 'bg-[#E4B45C]/15 text-[#E4B45C]'
                                  : 'bg-[#6EC494]/15 text-[#6EC494]'
                            }`}
                          >
                            {isMissing ? 'Einkauf' : isReplaced ? 'Ersatz' : 'Vorrat'}
                          </span>
                          {onToggleIngredientPreference && (() => {
                            const isFav = isIngredientInList(preferredFoods, ing.name);
                            const isDisliked = isIngredientInList(parseDislikesList(dislikes), ing.name);
                            return (
                              <div className="inline-flex items-center gap-0.5 pl-0.5">
                                <button
                                  type="button"
                                  onClick={() => onToggleIngredientPreference(ing.name, 'favorite')}
                                  aria-pressed={isFav}
                                  aria-label={
                                    isFav
                                      ? `${ing.name} aus Lieblingszutaten entfernen`
                                      : `${ing.name} als Lieblingszutat merken`
                                  }
                                  title={isFav ? 'Lieblingszutat (klicken zum Entfernen)' : 'Als Lieblingszutat merken'}
                                  className={`w-6 h-6 rounded inline-flex items-center justify-center transition-colors cursor-pointer ${
                                    isFav
                                      ? 'bg-[#C94B82]/25 text-[#F092BA]'
                                      : 'text-[#A896A3] hover:text-[#F092BA] hover:bg-[#241B28]'
                                  }`}
                                >
                                  <Heart className={`w-3 h-3 ${isFav ? 'fill-current' : ''}`} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onToggleIngredientPreference(ing.name, 'dislike')}
                                  aria-pressed={isDisliked}
                                  aria-label={
                                    isDisliked
                                      ? `${ing.name} aus „Mag ich nicht“ entfernen`
                                      : `${ing.name} als „Mag ich nicht“ markieren`
                                  }
                                  title={isDisliked ? 'Auf „Mag ich nicht“ (klicken zum Entfernen)' : 'Mag ich nicht'}
                                  className={`w-6 h-6 rounded inline-flex items-center justify-center transition-colors cursor-pointer ${
                                    isDisliked
                                      ? 'bg-[#E66A6A]/20 text-[#E66A6A]'
                                      : 'text-[#A896A3] hover:text-[#E66A6A] hover:bg-[#241B28]'
                                  }`}
                                >
                                  <Ban className="w-3 h-3" />
                                </button>
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                      {substitute && (
                        <p className="pl-6 text-[11px] text-[#CFC1CB]">
                          <span className={substitute.inStock ? 'text-[#6EC494] font-medium' : 'text-[#E4B45C] font-medium'}>
                            Ersatz-Tipp:
                          </span>{' '}
                          {substitute.substitute} — {substitute.note}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Steps with persistent check-off and timer start */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[#A896A3]">
              Zubereitung ({steps.length} {steps.length === 1 ? 'Schritt' : 'Schritte'})
            </h3>
            {steps.length === 0 ? (
              <p className="text-xs text-[#A896A3]">Keine Zubereitungsschritte hinterlegt.</p>
            ) : (
              <ol className="space-y-2">
                {steps.map((step, idx) => {
                  const done = Boolean(checks.steps[idx]);
                  const displayStep = convertRecipeStepUnits(step, unitSystem);
                  return (
                    <li
                      key={idx}
                      className={`rounded-xl border px-3.5 py-2.5 space-y-1.5 transition-colors ${
                        done
                          ? 'bg-[#172821]/40 border-[#6EC494]/30'
                          : 'bg-[#151018] border-[#F5EFF3]/[0.08]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleStepCheck(idx)}
                        aria-pressed={done}
                        className="w-full flex items-start gap-2.5 text-left cursor-pointer"
                      >
                        <span
                          className={`mt-0.5 w-5 h-5 rounded-md border text-[11px] font-semibold inline-flex items-center justify-center shrink-0 tabular-nums ${
                            done
                              ? 'bg-[#6EC494]/25 border-[#6EC494]/70 text-[#6EC494]'
                              : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#DE6B9C]'
                          }`}
                        >
                          {done ? <Check className="w-3 h-3" /> : idx + 1}
                        </span>
                        <p
                          className={`text-xs leading-relaxed ${
                            done ? 'line-through text-[#A896A3]' : 'text-[#E8DCE4]'
                          }`}
                        >
                          {displayStep}
                        </p>
                      </button>
                      {onStartStepTimer && (
                        <StepDurationChips
                          stepText={step}
                          stepNumber={idx + 1}
                          onStartTimer={onStartStepTimer}
                          highlightPrompt={justCompletedStepIdx === idx}
                          className="pl-7"
                        />
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-t border-[#F5EFF3]/10 bg-[#151018]">
          <div className="flex flex-wrap items-center gap-2">
            {onReserveRecipe && onUnreserveRecipe && (
              <ReserveRecipeButton
                recipe={synthesizedRecipeCard}
                reservedRecipes={reservedRecipes}
                todayIso={todayIso}
                servings={servings}
                onReserve={onReserveRecipe}
                onUnreserve={onUnreserveRecipe}
              />
            )}
            {linkAction && (
              <a
                href={linkAction.url}
                target="_blank"
                rel="noopener noreferrer"
                className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#C94B82]/40 hover:border-[#C94B82]/70 text-xs font-medium text-[#F5A8CA] inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {linkAction.label}
              </a>
            )}
            {canSaveAsCustom && (
              <button
                type="button"
                onClick={handleSaveCustom}
                disabled={savedNotice}
                className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#6EC494]/60 text-xs font-medium text-[#CFC1CB] hover:text-[#6EC494] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-70"
              >
                {savedNotice ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#6EC494]" />
                    Gespeichert
                  </>
                ) : (
                  <>
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    In Eigene speichern
                  </>
                )}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 ml-auto">
            {onMarkCooked && (
              <button
                type="button"
                onClick={() => {
                  onMarkCooked(servings);
                  onClose();
                }}
                className="h-8 px-3.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer sk-press"
              >
                <Check className="w-3.5 h-3.5" />
                {markCookedLabel || `Gekocht (${servings} P.)`}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className={`h-8 px-4 rounded-lg text-xs font-semibold cursor-pointer sk-press ${
                onMarkCooked
                  ? 'bg-[#241B28] border border-[#F5EFF3]/15 text-[#F5EFF3] hover:border-[#C94B82]/50'
                  : 'bg-[#6D214F] hover:bg-[#82285F] text-[#F5EFF3]'
              }`}
            >
              Schließen
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
