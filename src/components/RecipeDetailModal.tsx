import React, { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Clock,
  ExternalLink,
  Minus,
  Plus,
  Utensils,
  X,
} from 'lucide-react';
import { StepDurationChips } from './KitchenTimer';
import { scaleIngredientAmount } from '../lib/domain';
import { extractSafeHttpUrl, formatRecipeDomain, isDirectRecipeUrl } from '../lib/tasteLearning';
import type { PlannedMealSlot, RecipeCard } from '../lib/types';

interface RecipeDetailModalProps {
  open: boolean;
  onClose: () => void;
  slot?: PlannedMealSlot | null;
  recipe?: RecipeCard | null;
  initialServings?: number;
  isAlreadyCustom?: boolean;
  onSaveToCustomRecipes?: (recipe: RecipeCard) => void;
  onStartStepTimer?: (seconds: number, label: string) => void;
}

export const RecipeDetailModal: React.FC<RecipeDetailModalProps> = ({
  open,
  onClose,
  slot,
  recipe,
  initialServings,
  isAlreadyCustom = false,
  onSaveToCustomRecipes,
  onStartStepTimer,
}) => {
  const baseServings = Math.max(1, recipe?.servings || slot?.servings || 1);
  const [servings, setServings] = useState<number>(() =>
    Math.max(1, initialServings || slot?.servings || recipe?.servings || 1)
  );
  const [savedNotice, setSavedNotice] = useState(false);

  const title = recipe?.title || slot?.title || 'Rezept';
  const prepTime = recipe?.prepTime || slot?.prepTime || '';
  const rawSourceUrl = recipe?.sourceUrl || slot?.sourceUrl || '';
  const safeExternalUrl = useMemo(() => extractSafeHttpUrl(rawSourceUrl), [rawSourceUrl]);
  const hasDirectExternalLink = Boolean(safeExternalUrl && isDirectRecipeUrl(safeExternalUrl));

  const originLabel = useMemo(() => {
    if (recipe?.isCustom || isAlreadyCustom) return 'Eigenes Rezept';
    if (hasDirectExternalLink && safeExternalUrl) {
      return `Quelle: ${formatRecipeDomain(safeExternalUrl) || 'Web'}`;
    }
    const st = (recipe?.sourceTitle || slot?.sourceTitle || '').trim();
    if (st && st !== 'SparKüche Rezept' && st !== 'SparKüche') return st;
    if (slot?.isBatchLeftover) return 'Meal-Prep / Batch-Rest';
    return 'Lokaler Rezept-Katalog';
  }, [hasDirectExternalLink, isAlreadyCustom, recipe?.isCustom, recipe?.sourceTitle, safeExternalUrl, slot?.isBatchLeftover, slot?.sourceTitle]);

  const ingredients = useMemo(() => {
    if (slot?.ingredientDetails && slot.ingredientDetails.length > 0) {
      const slotBase = Math.max(1, slot.servings || baseServings);
      const ratio = servings / slotBase;
      return slot.ingredientDetails.map((d) => ({
        name: d.name,
        amount:
          Math.abs(ratio - 1) > 0.01 && d.amount
            ? scaleIngredientAmount(d.amount, ratio)
            : d.amount,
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
        amount:
          servings !== baseServings && ing.amount
            ? scaleIngredientAmount(ing.amount, ratio)
            : ing.amount,
        status: ing.status,
        note: undefined,
        necessary: ing.status !== 'optional_weggelassen',
      }));
    }
    return [];
  }, [baseServings, recipe?.ingredients, servings, slot?.ingredientDetails, slot?.servings]);

  const steps = useMemo(() => {
    if (recipe?.steps && recipe.steps.length > 0) return recipe.steps;
    if (slot?.steps && slot.steps.length > 0) return slot.steps;
    return [];
  }, [recipe?.steps, slot?.steps]);

  const canSaveAsCustom = Boolean(onSaveToCustomRecipes && !isAlreadyCustom && !recipe?.isCustom && !slot?.isBatchLeftover);

  const handleSaveCustom = () => {
    if (!onSaveToCustomRecipes) return;
    const card: RecipeCard = recipe
      ? {
          ...recipe,
          id: `custom-copy-${Date.now()}`,
          isCustom: true,
          sourceTitle: recipe.sourceTitle || originLabel,
        }
      : {
          id: `custom-plan-${Date.now()}`,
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
            status: 'vorrat' as const,
          })),
          steps,
          usedIngredients: slot?.usedFromPantry ?? [],
          missingIngredients: slot?.buyItems ?? [],
          equipmentNotes: '',
          sourceTitle: slot?.sourceTitle || 'Aus Wochenplan',
          sourceUrl: hasDirectExternalLink && safeExternalUrl ? safeExternalUrl : '',
          isDirectSource: hasDirectExternalLink,
          isCustom: true,
        };
    onSaveToCustomRecipes(card);
    setSavedNotice(true);
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recipe-detail-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-[#1A131E] border border-[#F5EFF3]/15 shadow-2xl overflow-hidden">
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
              {recipe?.difficulty && (
                <span className="text-[#A896A3]">· {recipe.difficulty}</span>
              )}
              {recipe?.cuisine && (
                <span className="text-[#A896A3]">· {recipe.cuisine}</span>
              )}
            </div>
            <h2
              id="recipe-detail-modal-title"
              className="text-lg font-semibold text-[#F5EFF3] leading-snug"
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Rezeptansicht schließen"
            className="w-8 h-8 rounded-lg text-[#A896A3] hover:text-[#F5EFF3] hover:bg-[#2A2030] inline-flex items-center justify-center shrink-0 cursor-pointer"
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

          {/* Meta badges: equipment / diet / allergens */}
          {recipe && (recipe.requiredEquipment.length > 0 || recipe.dietTags.length > 0 || (recipe.allergens?.length ?? 0) > 0) && (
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

          {/* Ingredients + servings scaler */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#A896A3]">
                Zutaten ({ingredients.length})
              </h3>
              <div className="inline-flex items-center rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 p-0.5">
                <button
                  type="button"
                  onClick={() => setServings((s) => Math.max(1, s - 1))}
                  aria-label="Portionen verringern"
                  className="w-7 h-7 rounded-md text-[#CFC1CB] hover:bg-[#1D1620] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="px-2.5 text-xs font-medium text-[#F5EFF3] tabular-nums min-w-[56px] text-center">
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

            {ingredients.length === 0 ? (
              <p className="text-xs text-[#A896A3]">Keine Zutatenliste hinterlegt.</p>
            ) : (
              <ul className="divide-y divide-[#F5EFF3]/[0.06] rounded-xl bg-[#151018] border border-[#F5EFF3]/[0.08] overflow-hidden">
                {ingredients.map((ing, idx) => {
                  const isMissing = ing.status === 'fehlt' || ing.status === 'kaufen';
                  const isReplaced = ing.status === 'ersetzt';
                  return (
                    <li
                      key={`${ing.name}-${idx}`}
                      className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="text-[#F5EFF3] font-medium">{ing.name}</span>
                        {ing.note && (
                          <span className="text-[11px] text-[#A896A3] ml-1.5">· {ing.note}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0 tabular-nums">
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
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Steps */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[#A896A3]">
              Zubereitung ({steps.length} {steps.length === 1 ? 'Schritt' : 'Schritte'})
            </h3>
            {steps.length === 0 ? (
              <p className="text-xs text-[#A896A3]">Keine Zubereitungsschritte hinterlegt.</p>
            ) : (
              <ol className="space-y-2">
                {steps.map((step, idx) => (
                  <li
                    key={idx}
                    className="rounded-xl bg-[#151018] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5 space-y-1.5"
                  >
                    <div className="flex items-start gap-2.5">
                      <span className="mt-0.5 w-5 h-5 rounded-md bg-[#241B28] border border-[#F5EFF3]/10 text-[11px] font-semibold text-[#DE6B9C] inline-flex items-center justify-center shrink-0 tabular-nums">
                        {idx + 1}
                      </span>
                      <p className="text-xs text-[#E8DCE4] leading-relaxed">{step}</p>
                    </div>
                    {onStartStepTimer && (
                      <StepDurationChips
                        stepText={step}
                        stepNumber={idx + 1}
                        onStartTimer={onStartStepTimer}
                        className="pl-7"
                      />
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-t border-[#F5EFF3]/10 bg-[#151018]">
          <div className="flex flex-wrap items-center gap-2">
            {hasDirectExternalLink && safeExternalUrl && (
              <a
                href={safeExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#C94B82]/40 hover:border-[#C94B82]/70 text-xs font-medium text-[#F5A8CA] inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Originalquelle öffnen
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
                    In „Eigene Rezepte“ gespeichert
                  </>
                ) : (
                  <>
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    In „Eigene Rezepte“ speichern
                  </>
                )}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-4 rounded-lg bg-[#6D214F] hover:bg-[#82285F] text-xs font-semibold text-[#F5EFF3] cursor-pointer ml-auto"
          >
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
};
