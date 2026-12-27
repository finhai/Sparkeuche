import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenterVertical,
  AlignStartVertical,
  Bookmark,
  Check,
  ChefHat,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  Flame,
  Lightbulb,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  ShoppingCart,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import {
  MultiKitchenTimerBar,
  StepDurationChips,
  useMultiKitchenTimers,
} from './KitchenTimer';
import { RecipeDetailModal } from './RecipeDetailModal';
import { ReserveRecipeButton } from './ReserveRecipeButton';
import {
  extractBakingMeta,
  extractMiseEnPlaceHints,
  findIngredientSubstitute,
  getRecipeLinkAction,
  isRecipeSavedInCustom,
  matchIngredientsForStep,
} from '../lib/cookingHelpers';
import {
  convertRecipeStepUnits,
  formatIngredientForUnitSystem,
  type UnitSystem,
} from '../lib/cookingUnits';
import { formatCookingStatusLine } from '../lib/kitchenTimer';
import { formatEur, scaleIngredientAmount } from '../lib/domain';
import type {
  CookedRecipeLog,
  InventoryItem,
  PlannedRecipe,
  RecipeCard,
  ReservedRecipe,
} from '../lib/types';

export type MobileCookTab = 'discover' | 'custom' | 'cook' | 'history';

const PIP_LAYOUT_STORAGE_KEY = 'sparkueche_mobile_pip_layout_v1';
const MOBILE_STEP_INDEX_KEY = 'sparkueche_mobile_active_step_v1';
const WAKE_LOCK_HINT_KEY = 'sparkueche_wakelock_hint_seen_v1';

interface RankedEntry {
  recipe: RecipeCard;
  urgentHits: string[];
  openHits: string[];
}

interface MobileCookingSectionProps {
  initialTab?: 'guide' | 'recipes';
  inventory: InventoryItem[];
  rescueRanking: RankedEntry[];
  customRecipes?: RecipeCard[];
  plannedRecipes: PlannedRecipe[];
  reservedRecipes?: ReservedRecipe[];
  cookedRecipes: CookedRecipeLog[];
  activePlanned: PlannedRecipe | null;
  checkedSteps: Record<string, boolean>;
  checkedCookIngredients: Record<string, boolean>;
  todayIso: string;
  unitSystem: UnitSystem;
  lastCookUndoLabel?: string | null;
  onUndoLastCook?: () => void;
  onDismissCookUndo?: () => void;
  onSetUnitSystem: (next: UnitSystem) => void;
  onSelectActiveCook?: (id: string) => void;
  onToggleStep: (key: string) => void;
  onToggleIngredient: (key: string) => void;
  onPlanRecipe?: (recipe: RecipeCard) => void;
  onReserveRecipe?: (
    recipe: RecipeCard,
    opts?: { preferredDateIso?: string; servings?: number }
  ) => void;
  onUnreserveRecipe?: (idOrRecipeId: string) => void;
  onSaveCustomRecipe?: (recipe: RecipeCard) => void;
  onAddShoppingItem?: (itemName: string) => void;
  onMarkCooked: (
    planned: PlannedRecipe,
    opts?: {
      servingsScale?: number;
      leftoverPortions?: number;
      leftoverStorage?: 'fridge' | 'freezer';
    }
  ) => void;
  onGenerateRescueLive?: (wish: string) => Promise<RecipeCard[]>;
  onOpenNewCustom?: (focusUrl: boolean) => void;
}

export const MobileCookingSection: React.FC<MobileCookingSectionProps> = ({
  initialTab = 'recipes',
  inventory,
  rescueRanking,
  customRecipes = [],
  plannedRecipes,
  reservedRecipes = [],
  cookedRecipes,
  activePlanned,
  checkedSteps,
  checkedCookIngredients,
  todayIso,
  unitSystem,
  lastCookUndoLabel = null,
  onUndoLastCook,
  onDismissCookUndo,
  onSetUnitSystem,
  onSelectActiveCook,
  onToggleStep,
  onToggleIngredient,
  onPlanRecipe,
  onReserveRecipe,
  onUnreserveRecipe,
  onSaveCustomRecipe,
  onAddShoppingItem,
  onMarkCooked,
  onGenerateRescueLive,
  onOpenNewCustom,
}) => {
  const [subTab, setSubTab] = useState<MobileCookTab>(
    initialTab === 'guide' && activePlanned ? 'cook' : 'discover'
  );
  // Default muted=true on mobile cooking mode so podcasts / YouTube PiP are never interrupted
  const multiTimer = useMultiKitchenTimers(true);

  const [pipLayout, setPipLayout] = useState<'center' | 'top'>(() => {
    try {
      return window.localStorage.getItem(PIP_LAYOUT_STORAGE_KEY) === 'top' ? 'top' : 'center';
    } catch {
      return 'center';
    }
  });

  const [stepIdx, setStepIdx] = useState<number>(() => {
    try {
      const saved = Number.parseInt(window.localStorage.getItem(MOBILE_STEP_INDEX_KEY) || '0', 10);
      return Number.isFinite(saved) && saved >= 0 ? saved : 0;
    } catch {
      return 0;
    }
  });
  const [showMiseEnPlace, setShowMiseEnPlace] = useState(true);
  const [justFinishedStepIdx, setJustFinishedStepIdx] = useState<number | null>(null);
  const [showAllDrawer, setShowAllDrawer] = useState(false);

  const [recipeWish, setRecipeWish] = useState('');
  const [liveRecipes, setLiveRecipes] = useState<RecipeCard[] | null>(null);
  const [liveBusy, setLiveBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [detailRecipe, setDetailRecipe] = useState<RecipeCard | null>(null);
  const [servingsById, setServingsById] = useState<Record<string, number>>({});
  const [leftoverPortions, setLeftoverPortions] = useState(0);
  const [leftoverStorage, setLeftoverStorage] = useState<'fridge' | 'freezer'>('fridge');

  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [wakeLockUnsupported, setWakeLockUnsupported] = useState(false);
  const [showWakeHintOnce, setShowWakeHintOnce] = useState(false);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const touchStartXRef = useRef<number | null>(null);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(''), 3500);
    return () => window.clearTimeout(t);
  }, [feedback]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PIP_LAYOUT_STORAGE_KEY, pipLayout);
    } catch {
      // ignore
    }
  }, [pipLayout]);

  useEffect(() => {
    try {
      window.localStorage.setItem(MOBILE_STEP_INDEX_KEY, String(stepIdx));
    } catch {
      // ignore
    }
  }, [stepIdx]);

  // Reset step index cleanly when switching recipe
  const activeId = activePlanned?.id ?? '';
  useEffect(() => {
    if (!activePlanned) return;
    const maxIdx = Math.max(0, activePlanned.recipe.steps.length - 1);
    setStepIdx((prev) => (prev > maxIdx ? 0 : prev));
    setJustFinishedStepIdx(null);
  }, [activeId, activePlanned]);

  // Wake Lock support check & safe auto-release on unmount (never forces fullscreen!)
  useEffect(() => {
    const nav = navigator as Navigator & {
      wakeLock?: {
        request: (type: 'screen') => Promise<{
          release: () => Promise<void>;
          addEventListener?: (ev: string, cb: () => void) => void;
        }>;
      };
    };
    if (!nav.wakeLock?.request) {
      setWakeLockUnsupported(true);
      try {
        if (!window.localStorage.getItem(WAKE_LOCK_HINT_KEY)) {
          setShowWakeHintOnce(true);
        }
      } catch {
        // ignore
      }
    }
    return () => {
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, []);

  const toggleWakeLock = async () => {
    if (wakeLockActive && wakeLockRef.current) {
      await wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
      setWakeLockActive(false);
      return;
    }
    const nav = navigator as Navigator & {
      wakeLock?: {
        request: (type: 'screen') => Promise<{
          release: () => Promise<void>;
          addEventListener?: (ev: string, cb: () => void) => void;
        }>;
      };
    };
    if (!nav.wakeLock?.request) {
      setWakeLockUnsupported(true);
      setShowWakeHintOnce(true);
      setFeedback('Bildschirm-Wachhalten wird von diesem Browser nicht unterstützt.');
      return;
    }
    try {
      const sentinel = await nav.wakeLock.request('screen');
      sentinel.addEventListener?.('release', () => {
        wakeLockRef.current = null;
        setWakeLockActive(false);
      });
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
    } catch {
      setFeedback('Bildschirm konnte nicht wachgehalten werden.');
    }
  };

  const discoverList = useMemo(() => {
    const q = recipeWish.trim().toLowerCase();
    const raw: RankedEntry[] =
      liveRecipes && liveRecipes.length > 0
        ? liveRecipes.map((recipe) => ({
            recipe,
            urgentHits: recipe.usedIngredients ?? [],
            openHits: [],
          }))
        : rescueRanking;
    if (!q) return raw.slice(0, 14);
    return raw
      .filter((entry) => {
        const hay = [
          entry.recipe.title,
          entry.recipe.cuisine,
          entry.recipe.summary,
          ...entry.recipe.ingredients.map((i) => i.name),
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 14);
  }, [liveRecipes, recipeWish, rescueRanking]);

  const activeRecipe = activePlanned?.recipe ?? null;
  const totalSteps = activeRecipe?.steps.length ?? 0;
  const safeStepIdx = totalSteps > 0 ? Math.min(Math.max(0, stepIdx), totalSteps - 1) : 0;
  const baseServings = Math.max(1, activeRecipe?.servings || 2);
  const cookServings = activePlanned ? (servingsById[activePlanned.id] ?? baseServings) : 2;
  const cookScale = cookServings / baseServings;

  const miseEnPlace = useMemo(
    () => (activeRecipe ? extractMiseEnPlaceHints(activeRecipe.steps, activeRecipe) : []),
    [activeRecipe]
  );

  const bakingMeta = useMemo(
    () => (activeRecipe ? extractBakingMeta(activeRecipe) : { isBaking: false }),
    [activeRecipe]
  );

  const currentStepRaw = activeRecipe?.steps[safeStepIdx] ?? '';
  const currentStepDisplay = convertRecipeStepUnits(currentStepRaw, unitSystem);
  const currentStepDone = activePlanned
    ? Boolean(checkedSteps[`${activePlanned.id}-${safeStepIdx}`])
    : false;

  const currentStepIngredients = useMemo(() => {
    if (!activeRecipe || !currentStepRaw) return [];
    const matched = matchIngredientsForStep(currentStepRaw, activeRecipe.ingredients);
    return matched.map((ing) => ({
      name: ing.name,
      amount: formatIngredientForUnitSystem(
        scaleIngredientAmount(ing.amount, cookScale),
        unitSystem
      ),
      status: ing.status,
    }));
  }, [activeRecipe, cookScale, currentStepRaw, unitSystem]);

  const statusLine = formatCookingStatusLine({
    currentStep: safeStepIdx + 1,
    totalSteps,
    timers: multiTimer.timers,
    wakeLockActive,
    wakeLockUnsupported,
    nowMs: multiTimer.nowMs,
  });

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || totalSteps <= 1) return;
    const dx = (e.changedTouches[0]?.clientX ?? touchStartXRef.current) - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(dx) < 48) return;
    if (dx < 0 && safeStepIdx < totalSteps - 1) {
      setShowMiseEnPlace(false);
      setStepIdx((p) => Math.min(totalSteps - 1, p + 1));
    } else if (dx > 0 && safeStepIdx > 0) {
      setStepIdx((p) => Math.max(0, p - 1));
    }
  };

  return (
    <section className="space-y-3" aria-label="Kochen">
      {/* 4 clean mobile tabs (Entdecken · Eigene · Kochen · Historie) — NO duplicate Einkauf planen / Vollansicht */}
      <div
        role="tablist"
        aria-label="Kochen Bereiche"
        className="grid grid-cols-4 gap-1 rounded-xl bg-[#1D1620] p-1 border border-[#F5EFF3]/10"
      >
        {(
          [
            ['discover', 'Entdecken'],
            ['custom', 'Eigene'],
            ['cook', 'Kochen'],
            ['history', 'Historie'],
          ] as const
        ).map(([key, label]) => {
          const active = subTab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubTab(key)}
              className={`min-h-[44px] px-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                active ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB]'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Single undo OR feedback banner */}
      {lastCookUndoLabel && onUndoLastCook ? (
        <div
          role="status"
          className="rounded-xl bg-[#2A1B29] border border-[#C94B82]/45 px-3 py-2 flex items-center justify-between gap-2 text-xs text-[#F5EFF3]"
        >
          <span className="truncate">„{lastCookUndoLabel}“ gekocht</span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onUndoLastCook}
              className="min-h-[38px] px-2.5 rounded-lg bg-[#DE6B9C] text-[#1A131D] font-semibold inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Zurück
            </button>
            {onDismissCookUndo && (
              <button
                type="button"
                onClick={onDismissCookUndo}
                aria-label="Schließen"
                className="min-w-[34px] min-h-[38px] inline-flex items-center justify-center text-[#A896A3]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      ) : feedback ? (
        <p
          role="status"
          className="text-xs text-[#B6E8CA] bg-[#172821] border border-[#6EC494]/35 rounded-lg px-3 py-2"
        >
          {feedback}
        </p>
      ) : null}

      {/* TAB 1: Entdecken / Reste */}
      {subTab === 'discover' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <input
              type="search"
              value={recipeWish}
              onChange={(e) => setRecipeWish(e.target.value)}
              placeholder="Suchen (z. B. Pasta, schnell, Backen) …"
              aria-label="Rezepte suchen"
              className="flex-1 min-w-0 min-h-[44px] rounded-xl bg-[#1D1620] border border-[#F5EFF3]/12 px-3.5 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
            />
            {onGenerateRescueLive && (
              <button
                type="button"
                disabled={liveBusy}
                onClick={async () => {
                  setLiveBusy(true);
                  try {
                    const res = await onGenerateRescueLive(recipeWish.trim());
                    setLiveRecipes(res);
                    setFeedback(
                      res.length > 0
                        ? `${res.length} Ideen geladen.`
                        : 'Keine weiteren Ideen gefunden.'
                    );
                  } catch (err) {
                    setFeedback(
                      err instanceof Error ? err.message : 'Suche fehlgeschlagen.'
                    );
                  } finally {
                    setLiveBusy(false);
                  }
                }}
                aria-label="Neue Ideen generieren"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-[#6D214F] text-[#F5EFF3] inline-flex items-center justify-center shrink-0"
              >
                {liveBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4 text-[#DE6B9C]" />
                )}
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            {discoverList.map(({ recipe, urgentHits, openHits }) => {
              const baseSrv = Math.max(1, recipe.servings || 2);
              const curSrv = servingsById[recipe.id] ?? baseSrv;
              const linkAction = getRecipeLinkAction(recipe.sourceUrl, recipe.isDirectSource);
              const bMeta = extractBakingMeta(recipe);
              return (
                <article
                  key={recipe.id}
                  className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-[#F5EFF3]">{recipe.title}</h2>
                      <p className="text-[11px] text-[#A896A3] tabular-nums">
                        {recipe.prepTime} · {recipe.cuisine} · Extra ca.{' '}
                        {formatEur(recipe.estimatedExtraCostEur)}
                        {bMeta.isBaking && bMeta.ovenTempC ? ` · ${bMeta.ovenTempC} °C` : ''}
                      </p>
                    </div>
                    <div className="inline-flex items-center gap-0.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 p-0.5 shrink-0 tabular-nums text-xs">
                      <button
                        type="button"
                        aria-label="Weniger Portionen"
                        onClick={() =>
                          setServingsById((p) => ({
                            ...p,
                            [recipe.id]: Math.max(1, curSrv - 1),
                          }))
                        }
                        className="min-w-[36px] min-h-[36px] rounded text-[#CFC1CB] inline-flex items-center justify-center"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-1 font-semibold text-[#F5EFF3]">{curSrv}P</span>
                      <button
                        type="button"
                        aria-label="Mehr Portionen"
                        onClick={() =>
                          setServingsById((p) => ({
                            ...p,
                            [recipe.id]: Math.min(8, curSrv + 1),
                          }))
                        }
                        className="min-w-[36px] min-h-[36px] rounded text-[#CFC1CB] inline-flex items-center justify-center"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  {(urgentHits.length > 0 || openHits.length > 0) && (
                    <p className="text-[11px] text-[#6EC494]">
                      Rettet: {Array.from(new Set([...urgentHits, ...openHits])).join(', ')}
                    </p>
                  )}
                  {recipe.missingIngredients.length > 0 && (
                    <div className="text-[11px] text-[#E4B45C] space-y-0.5">
                      <p>Fehlt: {recipe.missingIngredients.join(', ')}</p>
                      {(() => {
                        const firstSub = recipe.missingIngredients
                          .map((m) => ({ m, sub: findIngredientSubstitute(m, inventory) }))
                          .find((x) => x.sub?.inStock);
                        return firstSub?.sub ? (
                          <p className="text-[#6EC494]">
                            Ersatz im Vorrat: {firstSub.m} → {firstSub.sub.substitute}
                          </p>
                        ) : null;
                      })()}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {onPlanRecipe && (
                      <button
                        type="button"
                        onClick={() => {
                          onPlanRecipe({ ...recipe, servings: curSrv });
                          setShowMiseEnPlace(true);
                          setStepIdx(0);
                          setSubTab('cook');
                        }}
                        className="min-h-[44px] px-3.5 rounded-lg bg-[#C94B82] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5"
                      >
                        <ChefHat className="w-3.5 h-3.5" />
                        Kochen
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDetailRecipe({ ...recipe, servings: curSrv })}
                      className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#F5EFF3] inline-flex items-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#DE6B9C]" />
                      Rezept ansehen
                    </button>
                    {onReserveRecipe && onUnreserveRecipe && (
                      <ReserveRecipeButton
                        recipe={{ ...recipe, servings: curSrv }}
                        reservedRecipes={reservedRecipes}
                        todayIso={todayIso}
                        servings={curSrv}
                        compact
                        onReserve={(rec, opts) => {
                          onReserveRecipe(rec, opts);
                          setFeedback(`„${rec.title}“ für den Wochenplan gemerkt.`);
                        }}
                        onUnreserve={onUnreserveRecipe}
                      />
                    )}
                    {linkAction && (
                      <a
                        href={linkAction.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[44px] px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#6EC494] inline-flex items-center gap-1"
                      >
                        {linkAction.label}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: Eigene */}
      {subTab === 'custom' && (
        <div className="space-y-3">
          {onOpenNewCustom && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onOpenNewCustom(false)}
                className="min-h-[44px] rounded-xl bg-[#DE6B9C] text-[#1A131D] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                Neues Rezept
              </button>
              <button
                type="button"
                onClick={() => onOpenNewCustom(true)}
                className="min-h-[44px] rounded-xl bg-[#1D1620] border border-[#DE6B9C]/35 text-[#F5EFF3] text-xs font-medium inline-flex items-center justify-center gap-1.5"
              >
                Link importieren
              </button>
            </div>
          )}

          {customRecipes.length === 0 ? (
            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-center text-xs text-[#A896A3]">
              Noch keine eigenen Rezepte gespeichert. Importiere einen Link oder speichere Favoriten
              aus „Entdecken“.
            </div>
          ) : (
            <div className="space-y-2.5">
              {customRecipes.map((rec) => {
                const linkAction = getRecipeLinkAction(rec.sourceUrl, rec.isDirectSource);
                return (
                  <article
                    key={rec.id}
                    className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3.5 space-y-2.5"
                  >
                    <div>
                      <h2 className="text-sm font-semibold text-[#F5EFF3]">{rec.title}</h2>
                      <p className="text-[11px] text-[#A896A3]">
                        {rec.prepTime} · {rec.servings} Port. · {rec.cuisine}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {onPlanRecipe && (
                        <button
                          type="button"
                          onClick={() => {
                            onPlanRecipe(rec);
                            setShowMiseEnPlace(true);
                            setStepIdx(0);
                            setSubTab('cook');
                          }}
                          className="min-h-[44px] px-3.5 rounded-lg bg-[#C94B82] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5"
                        >
                          <ChefHat className="w-3.5 h-3.5" />
                          Kochen
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDetailRecipe(rec)}
                        className="min-h-[44px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#F5EFF3]"
                      >
                        Rezept ansehen
                      </button>
                      {linkAction && (
                        <a
                          href={linkAction.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[44px] px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#6EC494] inline-flex items-center gap-1"
                        >
                          {linkAction.label}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Kochen (PiP-Safe Active Cooking Mode — NEVER forces fullscreen!) */}
      {subTab === 'cook' && (
        <div className="space-y-3">
          {!activePlanned || !activeRecipe ? (
            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-center space-y-3">
              <p className="font-serif text-lg text-[#F5EFF3]">Gerade kein aktives Gericht</p>
              <p className="text-xs text-[#A896A3]">
                Starte ein Rezept unter „Entdecken“ oder „Eigene“ für den PiP-sicheren Kochmodus.
              </p>
              <button
                type="button"
                onClick={() => setSubTab('discover')}
                className="min-h-[44px] px-4 rounded-xl bg-[#6D214F] text-xs font-semibold text-[#F5EFF3]"
              >
                Zu Entdecken
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Calm single-line PiP-safe status header */}
              <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                <span className="text-[#CFC1CB] font-medium truncate tabular-nums">
                  {statusLine || activeRecipe.title}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPipLayout((p) => (p === 'center' ? 'top' : 'center'))}
                    aria-label={
                      pipLayout === 'center'
                        ? 'Schritt nach oben verschieben (für Video-Popup)'
                        : 'Schritt in die Mitte zentrieren'
                    }
                    title={pipLayout === 'center' ? 'Mitte' : 'Oben'}
                    className="min-h-[34px] px-2 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 text-[#F5EFF3] inline-flex items-center gap-1"
                  >
                    {pipLayout === 'center' ? (
                      <>
                        <AlignCenterVertical className="w-3.5 h-3.5 text-[#DE6B9C]" />
                        Mitte
                      </>
                    ) : (
                      <>
                        <AlignStartVertical className="w-3.5 h-3.5 text-[#DE6B9C]" />
                        Oben
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleWakeLock()}
                    aria-pressed={wakeLockActive}
                    aria-label="Bildschirm wach halten"
                    className={`min-w-[34px] min-h-[34px] rounded-md border inline-flex items-center justify-center ${
                      wakeLockActive
                        ? 'bg-[#6D214F]/50 border-[#C94B82] text-[#E4B45C]'
                        : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#A896A3]'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {showWakeHintOnce && wakeLockUnsupported && (
                <div className="rounded-lg bg-[#241B28] border border-[#E4B45C]/30 px-3 py-2 flex items-start justify-between gap-2 text-[11px] text-[#CFC1CB]">
                  <span>
                    Hinweis: Dieser Browser kann den Bildschirm nicht automatisch wach halten — ggf.
                    Bildschirm-Timeout kurz verlängern.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowWakeHintOnce(false);
                      try {
                        window.localStorage.setItem(WAKE_LOCK_HINT_KEY, '1');
                      } catch {
                        // ignore
                      }
                    }}
                    aria-label="Hinweis schließen"
                    className="text-[#A896A3] shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Switch between multiple planned recipes if needed */}
              {plannedRecipes.length > 1 && onSelectActiveCook && (
                <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                  {plannedRecipes.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onSelectActiveCook(p.id);
                        setShowMiseEnPlace(true);
                        setStepIdx(0);
                      }}
                      className={`min-h-[38px] px-3 rounded-lg border text-xs whitespace-nowrap shrink-0 ${
                        p.id === activePlanned.id
                          ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                          : 'bg-[#1D1620] border-[#F5EFF3]/10 text-[#CFC1CB]'
                      }`}
                    >
                      {p.recipe.title}
                    </button>
                  ))}
                </div>
              )}

              {/* Multi-Timer Bar (compact, silent/PiP-safe by default + Eigener Timer!) */}
              <MultiKitchenTimerBar
                timers={multiTimer.timers}
                nowMs={multiTimer.nowMs}
                muted={multiTimer.muted}
                onToggleMute={multiTimer.toggleMute}
                onStartTimer={multiTimer.startTimer}
                onTogglePlayPause={multiTimer.togglePlayPause}
                onAdjust={multiTimer.adjust}
                onRemove={multiTimer.remove}
                onClearFinished={multiTimer.clearFinished}
                compact
              />

              {/* Recipe title + servings/units strip */}
              <div className="space-y-1.5 text-xs">
                <h1 className="font-serif text-lg font-medium text-[#F5EFF3] leading-snug line-clamp-2">
                  {activeRecipe.title}
                </h1>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onSetUnitSystem(unitSystem === 'metric' ? 'imperial' : 'metric')
                    }
                    className="min-h-[34px] px-2 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 text-[11px] text-[#CFC1CB]"
                  >
                    {unitSystem === 'metric' ? 'g/ml' : 'oz/cup'}
                  </button>
                  <div className="inline-flex items-center rounded-md bg-[#241B28] border border-[#F5EFF3]/12 tabular-nums">
                    <button
                      type="button"
                      onClick={() =>
                        setServingsById((p) => ({
                          ...p,
                          [activePlanned.id]: Math.max(1, cookServings - 1),
                        }))
                      }
                      aria-label="Portion weniger"
                      className="min-w-[30px] min-h-[34px] inline-flex items-center justify-center text-[#CFC1CB]"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="px-1 text-[11px] text-[#F5EFF3] font-medium">
                      {cookServings}P
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setServingsById((p) => ({
                          ...p,
                          [activePlanned.id]: Math.min(8, cookServings + 1),
                        }))
                      }
                      aria-label="Portion mehr"
                      className="min-w-[30px] min-h-[34px] inline-flex items-center justify-center text-[#CFC1CB]"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Baking meta badges if applicable */}
              {bakingMeta.isBaking &&
                Boolean(
                  bakingMeta.ovenTempC ||
                    bakingMeta.heatMode ||
                    bakingMeta.panSize ||
                    bakingMeta.leaveningNote
                ) && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#F5EFF3]">
                  <Flame className="w-3.5 h-3.5 text-[#DE6B9C]" />
                  {bakingMeta.ovenTempC && (
                    <span className="px-2 py-0.5 rounded bg-[#2A1B29] border border-[#DE6B9C]/30 tabular-nums">
                      {unitSystem === 'imperial'
                        ? `${Math.round((bakingMeta.ovenTempC * 9) / 5 + 32)} °F`
                        : `${bakingMeta.ovenTempC} °C`}
                    </span>
                  )}
                  {bakingMeta.heatMode && (
                    <span className="px-2 py-0.5 rounded bg-[#2A1B29] border border-[#DE6B9C]/30">
                      {bakingMeta.heatMode}
                    </span>
                  )}
                  {bakingMeta.panSize && (
                    <span className="px-2 py-0.5 rounded bg-[#2A1B29] border border-[#DE6B9C]/30">
                      {bakingMeta.panSize}
                    </span>
                  )}
                </div>
              )}

              {/* Focused Step Stage (center or top layout toggle for PiP video avoidance) */}
              <div
                className={`flex flex-col ${
                  pipLayout === 'center' ? 'min-h-[300px] justify-center' : 'justify-start'
                }`}
              >
                {showMiseEnPlace && miseEnPlace.length > 0 && safeStepIdx === 0 ? (
                  <div className="rounded-2xl bg-[#1D1620] border border-[#E4B45C]/40 p-5 space-y-3">
                    <div className="flex items-center gap-2 text-[#E4B45C] text-sm font-semibold">
                      <Lightbulb className="w-4 h-4 shrink-0" />
                      Bevor du startest (Mise en place)
                    </div>
                    <ul className="space-y-1.5 text-sm text-[#F5EFF3]">
                      {miseEnPlace.map((hint, idx) => (
                        <li key={idx}>
                          <span className="font-semibold">{hint.label}:</span>{' '}
                          <span className="text-[#CFC1CB]">{hint.detail}</span>
                        </li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      onClick={() => setShowMiseEnPlace(false)}
                      className="w-full min-h-[48px] rounded-xl bg-[#C94B82] text-sm font-semibold text-[#F5EFF3]"
                    >
                      Alles bereit → Schritt 1 starten
                    </button>
                  </div>
                ) : (
                  <div
                    onTouchStart={handleTouchStart}
                    onTouchEnd={handleTouchEnd}
                    className={`rounded-2xl border p-5 space-y-4 select-none transition-colors ${
                      currentStepDone
                        ? 'bg-[#172821]/55 border-[#6EC494]/45'
                        : 'bg-[#1D1620] border-[#C94B82]/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#DE6B9C] tabular-nums">
                        Schritt {safeStepIdx + 1} von {totalSteps}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const key = `${activePlanned.id}-${safeStepIdx}`;
                          const willBeDone = !checkedSteps[key];
                          onToggleStep(key);
                          setJustFinishedStepIdx(willBeDone ? safeStepIdx : null);
                        }}
                        aria-pressed={currentStepDone}
                        className={`min-h-[38px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 ${
                          currentStepDone
                            ? 'bg-[#6EC494]/25 border-[#6EC494] text-[#B6E8CA]'
                            : 'bg-[#241B28] border-[#F5EFF3]/15 text-[#F5EFF3]'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                        {currentStepDone ? 'Erledigt' : 'Abhaken'}
                      </button>
                    </div>

                    {/* Large calm step instruction — tap card to advance when no button clicked */}
                    <p
                      onClick={() => {
                        if (safeStepIdx < totalSteps - 1) {
                          setStepIdx((p) => p + 1);
                        }
                      }}
                      className="text-base leading-relaxed text-[#F5EFF3] font-medium cursor-pointer"
                    >
                      {currentStepDisplay || 'Keine Zubereitungsschritte hinterlegt.'}
                    </p>

                    {/* ONLY current step's ingredients & scaled amounts */}
                    {currentStepIngredients.length > 0 && (
                      <div className="pt-2 border-t border-[#F5EFF3]/10 space-y-1.5">
                        <p className="text-[11px] uppercase tracking-wide text-[#A896A3] font-semibold">
                          Für diesen Schritt
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {currentStepIngredients.map((ing) => (
                            <span
                              key={ing.name}
                              className="px-2.5 py-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#F5EFF3] tabular-nums"
                            >
                              {ing.amount ? `${ing.amount} ` : ''}
                              {ing.name}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Clickable timers directly in step (highlighted when task just checked off!) */}
                    {currentStepRaw && (
                      <StepDurationChips
                        stepText={currentStepRaw}
                        stepNumber={safeStepIdx + 1}
                        compact
                        highlightPrompt={justFinishedStepIdx === safeStepIdx}
                        onStartTimer={(sec, label, opts) => {
                          multiTimer.startTimer(sec, label, opts);
                          setFeedback(`Timer gestartet: ${label}`);
                        }}
                      />
                    )}

                    {/* Centered big navigation inside the card (safe from PiP bottom corners!) */}
                    <div className="grid grid-cols-2 gap-2 pt-2">
                      <button
                        type="button"
                        disabled={safeStepIdx === 0}
                        onClick={() => setStepIdx((p) => Math.max(0, p - 1))}
                        className="min-h-[48px] rounded-xl bg-[#241B28] border border-[#F5EFF3]/15 disabled:opacity-35 text-sm font-medium text-[#F5EFF3] inline-flex items-center justify-center gap-1"
                      >
                        <ChevronLeft className="w-4 h-4" />
                        Zurück
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (safeStepIdx < totalSteps - 1) {
                            setStepIdx((p) => p + 1);
                          } else {
                            setShowAllDrawer(true);
                          }
                        }}
                        className="min-h-[48px] rounded-xl bg-[#6D214F] text-sm font-semibold text-[#F5EFF3] inline-flex items-center justify-center gap-1"
                      >
                        {safeStepIdx < totalSteps - 1 ? (
                          <>
                            Weiter
                            <ChevronRight className="w-4 h-4" />
                          </>
                        ) : (
                          'Fertig stellen'
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Collapsible overview of all ingredients + steps + cook completion */}
              <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowAllDrawer((v) => !v)}
                  aria-expanded={showAllDrawer}
                  className="w-full min-h-[44px] px-3.5 py-2 flex items-center justify-between text-xs font-semibold text-[#CFC1CB]"
                >
                  <span>
                    Alle Zutaten ({activeRecipe.ingredients.length}) &amp; Schritte ({totalSteps})
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 transition-transform ${showAllDrawer ? 'rotate-180' : ''}`}
                  />
                </button>
                {showAllDrawer && (
                  <div className="border-t border-[#F5EFF3]/10 p-3.5 space-y-4 text-xs">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#F5EFF3]">Zutaten</span>
                        {onAddShoppingItem &&
                          activeRecipe.ingredients.some((i) => i.status === 'fehlt') && (
                            <button
                              type="button"
                              onClick={() => {
                                const missing = activeRecipe.ingredients.filter(
                                  (i) => i.status === 'fehlt'
                                );
                                missing.forEach((m) => onAddShoppingItem(m.name));
                                setFeedback(`${missing.length} Zutat(en) auf Liste gesetzt.`);
                              }}
                              className="text-[11px] text-[#6EC494] inline-flex items-center gap-1"
                            >
                              <ShoppingCart className="w-3 h-3" />
                              Fehlende auf Liste
                            </button>
                          )}
                      </div>
                      <ul className="space-y-1">
                        {activeRecipe.ingredients.map((ing, idx) => {
                          const key = `${activePlanned.id}-${idx}`;
                          const done = Boolean(checkedCookIngredients[key]);
                          return (
                            <li key={`${ing.name}-${idx}`}>
                              <button
                                type="button"
                                onClick={() => onToggleIngredient(key)}
                                className="w-full min-h-[38px] flex items-center justify-between gap-2 text-left"
                              >
                                <span
                                  className={`truncate ${
                                    done ? 'line-through text-[#A896A3]' : 'text-[#F5EFF3]'
                                  }`}
                                >
                                  {ing.name}
                                </span>
                                <span className="text-[#A896A3] tabular-nums shrink-0">
                                  {formatIngredientForUnitSystem(
                                    scaleIngredientAmount(ing.amount, cookScale),
                                    unitSystem
                                  )}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>

                    <div className="space-y-2 border-t border-[#F5EFF3]/10 pt-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#CFC1CB]">Übrige Portionen als Rest</span>
                        <div className="inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 p-0.5 tabular-nums">
                          <button
                            type="button"
                            onClick={() => setLeftoverPortions((p) => Math.max(0, p - 1))}
                            aria-label="Weniger Rest-Portionen"
                            className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="px-2 font-semibold text-[#F5EFF3]">
                            {leftoverPortions}
                          </span>
                          <button
                            type="button"
                            onClick={() => setLeftoverPortions((p) => Math.min(6, p + 1))}
                            aria-label="Mehr Rest-Portionen"
                            className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      {leftoverPortions > 0 && (
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setLeftoverStorage('fridge')}
                            className={`min-h-[38px] rounded-lg border text-xs ${
                              leftoverStorage === 'fridge'
                                ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                            }`}
                          >
                            Kühlschrank (3 T.)
                          </button>
                          <button
                            type="button"
                            onClick={() => setLeftoverStorage('freezer')}
                            className={`min-h-[38px] rounded-lg border text-xs ${
                              leftoverStorage === 'freezer'
                                ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                            }`}
                          >
                            Gefrierfach (60 T.)
                          </button>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onMarkCooked(activePlanned, {
                            servingsScale: cookScale,
                            leftoverPortions,
                            leftoverStorage,
                          });
                          setLeftoverPortions(0);
                          setShowAllDrawer(false);
                        }}
                        className="w-full min-h-[48px] rounded-xl bg-[#C94B82] text-sm font-semibold text-[#F5EFF3]"
                      >
                        Als gekocht abhaken
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Historie */}
      {subTab === 'history' && (
        <div className="space-y-2.5">
          {cookedRecipes.length === 0 ? (
            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-center text-xs text-[#A896A3]">
              Noch keine gekochten Gerichte protokolliert.
            </div>
          ) : (
            cookedRecipes.map((log) => {
              const saved = isRecipeSavedInCustom(log.recipe, customRecipes);
              return (
                <article
                  key={log.id}
                  className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3.5 space-y-2"
                >
                  <div>
                    <p className="text-sm font-semibold text-[#F5EFF3]">{log.recipe.title}</p>
                    <p className="text-[11px] text-[#A896A3] tabular-nums">
                      {log.cookedAt} · {log.recipe.prepTime}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {onSaveCustomRecipe && (
                      <button
                        type="button"
                        disabled={saved}
                        onClick={() => {
                          onSaveCustomRecipe({
                            ...log.recipe,
                            id: `custom-fav-${Date.now()}`,
                            isCustom: true,
                          });
                          setFeedback(`„${log.recipe.title}“ zu Eigene gespeichert.`);
                        }}
                        className="min-h-[40px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#CFC1CB] inline-flex items-center gap-1"
                      >
                        {saved ? <Check className="w-3.5 h-3.5 text-[#6EC494]" /> : <Bookmark className="w-3.5 h-3.5" />}
                        {saved ? 'Favorit' : 'Merken'}
                      </button>
                    )}
                    {onReserveRecipe && onUnreserveRecipe && (
                      <ReserveRecipeButton
                        recipe={log.recipe}
                        reservedRecipes={reservedRecipes}
                        todayIso={todayIso}
                        compact
                        onReserve={(rec, opts) => {
                          onReserveRecipe(rec, opts);
                          setFeedback(`„${rec.title}“ vorgemerkt.`);
                        }}
                        onUnreserve={onUnreserveRecipe}
                      />
                    )}
                    {onPlanRecipe && (
                      <button
                        type="button"
                        onClick={() => {
                          onPlanRecipe(log.recipe);
                          setStepIdx(0);
                          setSubTab('cook');
                        }}
                        className="min-h-[40px] px-3 rounded-lg bg-[#6D214F] text-xs font-semibold text-[#F5EFF3]"
                      >
                        Nochmal
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      )}

      <RecipeDetailModal
        open={Boolean(detailRecipe)}
        onClose={() => setDetailRecipe(null)}
        recipe={detailRecipe}
        inventory={inventory}
        unitSystem={unitSystem}
        isAlreadyCustom={
          detailRecipe ? isRecipeSavedInCustom(detailRecipe, customRecipes) : false
        }
        todayIso={todayIso}
        reservedRecipes={reservedRecipes}
        onReserveRecipe={onReserveRecipe}
        onUnreserveRecipe={onUnreserveRecipe}
        onAddIngredientsToShopping={
          onAddShoppingItem
            ? (names, _title) => {
                names.forEach((n) => onAddShoppingItem(n));
                setFeedback(`${names.length} Zutat(en) auf die Einkaufsliste gesetzt.`);
              }
            : undefined
        }
        onSaveToCustomRecipes={
          onSaveCustomRecipe
            ? (rec) => {
                onSaveCustomRecipe(rec);
                setFeedback(`„${rec.title}“ gespeichert.`);
              }
            : undefined
        }
        onStartStepTimer={(sec, label, opts) => {
          multiTimer.startTimer(sec, label, opts);
          setFeedback(`Timer gestartet: ${label}`);
        }}
      />
    </section>
  );
};
