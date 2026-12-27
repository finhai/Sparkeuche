import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  Clock,
  Lock,
  RefreshCw,
  Redo2,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { RecipeDetailModal } from './RecipeDetailModal';
import {
  auditMealPlanVariety,
  countPlannedItemsPendingForShopping,
} from '../lib/smartPlanner';
import { formatEur } from '../lib/domain';
import type { UnitSystem } from '../lib/cookingUnits';
import type {
  InventoryItem,
  MealPlan,
  PlannedMealSlot,
  RecipeCard,
  ReservedRecipe,
  ShoppingItem,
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
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onConfirm: (opts: { addMissingToShopping: boolean; syncToCalendar: boolean }) => void;
  onRegenerateSlot?: (dayIndex: number, slotEntryId: string, opts?: { avoidTitles?: string[] }) => void;
  onDeleteSlot?: (dayIndex: number, slotEntryId: string) => void;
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
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onConfirm,
  onRegenerateSlot,
  onDeleteSlot,
  onReserveRecipe,
  onUnreserveRecipe,
  reservedRecipes = [],
  preferredFoods,
  dislikes,
  onToggleIngredientPreference,
}) => {
  const [inspectSlot, setInspectSlot] = useState<PlannedMealSlot | null>(null);
  const [swappedTitlesBySlot, setSwappedTitlesBySlot] = useState<Record<string, string[]>>({});

  const pendingCounts = useMemo(
    () =>
      countPlannedItemsPendingForShopping(
        mealPlan.plannedShoppingList ?? [],
        shoppingList,
        mealPlan.offerOverrides ?? {}
      ),
    [mealPlan.plannedShoppingList, mealPlan.offerOverrides, shoppingList]
  );

  const varietyAudit = useMemo(
    () => (mealPlan.days.length > 0 ? auditMealPlanVariety(mealPlan) : null),
    [mealPlan]
  );

  const reservedSnapshot = mealPlan.reservedRecipesSnapshot ?? [];
  const placedReservedCount = useMemo(() => {
    const allSlots = mealPlan.days.flatMap((d) => d.slots ?? []);
    return allSlots.filter((s) => s.isReserved).length;
  }, [mealPlan.days]);

  const unassignedReservedTitles = useMemo(() => {
    const ids = new Set(mealPlan.unassignedReservedIds ?? []);
    if (ids.size === 0) return [];
    return reservedSnapshot.filter((r) => ids.has(r.id)).map((r) => r.recipe.title);
  }, [mealPlan.unassignedReservedIds, reservedSnapshot]);

  if (!open) return null;

  const isDraft = mealPlan.reviewStatus === 'draft';
  const hasBudgetTarget = Boolean(mealPlan.planBudgetEur && mealPlan.planBudgetEur > 0);
  const overBudget =
    hasBudgetTarget && mealPlan.estimatedTotalEur > (mealPlan.planBudgetEur ?? 0) + 0.05;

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
          <div className="min-w-0 space-y-0.5">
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
                    Aktiven Plan bearbeiten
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
            <p className="text-xs text-[#CFC1CB] tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className={overBudget ? 'text-[#E4B45C] font-medium' : 'text-[#6EC494] font-medium'}>
                {formatEur(mealPlan.estimatedTotalEur)}
                {hasBudgetTarget ? ` / ${formatEur(mealPlan.planBudgetEur ?? 0)}` : ''} Einkauf
              </span>
              {varietyAudit && varietyAudit.totalMainSlots >= 2 && (
                <span className="text-[#A896A3]">· {varietyAudit.summary}</span>
              )}
              {reservedSnapshot.length > 0 && (
                <span className="text-[#DE6B9C]">
                  · Vorgemerkt: {placedReservedCount}/{reservedSnapshot.length} eingeplant
                </span>
              )}
            </p>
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
                  className="h-8 w-8 rounded-md inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3] hover:bg-[#241B28] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onRedo}
                  disabled={!canRedo}
                  aria-label="Wiederholen"
                  title="Wiederholen"
                  className="h-8 w-8 rounded-md inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3] hover:bg-[#241B28] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
              </div>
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
      </header>

      {/* Scrollable Isolated Review Body */}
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

          {/* Day Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {mealPlan.days.map((day, dayIdx) => {
              const slots = day.slots ?? [];
              return (
                <article
                  key={`${day.dateIso}-${dayIdx}`}
                  className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3.5 flex flex-col gap-2.5"
                >
                  <div className="flex items-baseline justify-between gap-2 border-b border-[#F5EFF3]/[0.08] pb-2">
                    <h2 className="text-sm font-semibold text-[#F5EFF3]">
                      {formatDayShort(day.dateIso, day.day)}
                      {day.dateIso === todayIso && (
                        <span className="ml-2 text-[11px] font-medium text-[#DE6B9C]">Heute</span>
                      )}
                    </h2>
                    <span className="text-[11px] text-[#A896A3] tabular-nums">
                      {formatEur(day.estimatedCostEur)}
                    </span>
                  </div>

                  {slots.length === 0 ? (
                    <p className="text-xs text-[#A896A3] py-3 text-center">
                      {day.mealTitle || 'Kein Gericht eingeplant'}
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {slots.map((slot) => (
                        <li
                          key={slot.id}
                          className={`rounded-lg border p-2.5 space-y-2 ${
                            slot.isReserved
                              ? 'bg-[#2A1B29]/75 border-[#DE6B9C]/45'
                              : 'bg-[#151018] border-[#F5EFF3]/[0.08]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 space-y-0.5">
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
                                  <span className="text-[#7DD3FC]">
                                    · {slot.buyItems.length} kaufen
                                  </span>
                                ) : (
                                  <span className="text-[#6EC494]">· aus Vorrat</span>
                                )}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setInspectSlot(slot)}
                              className="h-7 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[11px] font-medium text-[#F5EFF3] cursor-pointer"
                            >
                              Rezept ansehen
                            </button>
                            {onRegenerateSlot && (
                              <button
                                type="button"
                                onClick={() => {
                                  const prevAvoid = swappedTitlesBySlot[slot.id] ?? [];
                                  const nextAvoid = Array.from(new Set([...prevAvoid, slot.title]));
                                  setSwappedTitlesBySlot((p) => ({ ...p, [slot.id]: nextAvoid }));
                                  onRegenerateSlot(dayIdx, slot.id, { avoidTitles: nextAvoid });
                                }}
                                className="h-7 px-2 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#6EC494]/50 text-[11px] text-[#CFC1CB] hover:text-[#6EC494] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3" />
                                Tauschen
                              </button>
                            )}
                            {onDeleteSlot && (
                              <button
                                type="button"
                                onClick={() => onDeleteSlot(dayIdx, slot.id)}
                                aria-label={`${slot.title} entfernen`}
                                className="h-7 w-7 ml-auto rounded-md bg-[#241B28] border border-[#F5EFF3]/10 hover:border-[#E66A6A]/50 text-[#A896A3] hover:text-[#E66A6A] inline-flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </li>
                      ))}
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
              ? 'Beim Bestätigen bleiben deine vorgemerkten Gerichte dieses Plans erhalten.'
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
