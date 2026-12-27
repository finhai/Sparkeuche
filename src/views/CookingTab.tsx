import React, { memo, useMemo, useState } from 'react';
import {
  Ban,
  BookOpen,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Filter,
  Flame,
  History,
  Link2,
  Loader2,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShoppingCart,
  Sun,
  ThumbsUp,
  Trash2,
  Utensils,
  X,
} from 'lucide-react';
import { CustomRecipeModal } from '../components/CustomRecipeModal';
import { DisplayOptionsMenu } from '../components/DisplayOptionsMenu';
import {
  KitchenTimer,
  StepDurationChips,
  useKitchenTimerState,
} from '../components/KitchenTimer';
import { RecipeShoppingOptimizer } from '../components/RecipeShoppingOptimizer';
import {
  convertRecipeStepUnits,
  formatIngredientForUnitSystem,
  type UnitSystem,
} from '../lib/cookingUnits';
import { SortControl, type SortOption } from '../components/SortControl';
import { SubTabBar } from '../components/SubTabBar';
import { DEFAULT_DISPLAY_PREFERENCES, SPICE_LEVEL_OPTIONS } from '../lib/catalogs';
import { matchCustomRecipeAgainstInventory } from '../lib/customRecipes';
import { answerCookingQuestion, formatEur, rankRescueRecipes, scaleIngredientAmount } from '../lib/domain';
import { RECIPE_CATALOG, REFERENCE_TODAY_ISO } from '../lib/seedData';
import {
  addDaysIso,
  extractSafeHttpUrl,
  findMatchingExclusions,
  formatRecipeDomain,
  isDirectRecipeUrl,
  isExclusionActiveOn,
  stripQuantityPrefix,
} from '../lib/tasteLearning';
import type {
  CookedRecipeLog,
  DisplayPreferences,
  ExcludedRule,
  InventoryItem,
  PlannedRecipe,
  PreferenceSuggestion,
  RecipeCard,
  RecipeImportResponse,
  RecipeVerifyHit,
  SortDirection,
  SpiceLevel,
  StorePlaceMeta,
  WeeklyOffer,
} from '../lib/types';

export type CookingSubTab = 'rescue' | 'shop_plan' | 'custom' | 'active' | 'history';
export interface CookingFocusRequest {
  tab: CookingSubTab;
  openCustomModal?: boolean;
  focusUrl?: boolean;
  nonce: number;
}
type RecipeSortKey = 'score' | 'missing' | 'prep_time' | 'cost' | 'servings' | 'title' | 'spice';
type PlannedSortKey = 'cookDate' | 'priority' | 'title' | 'prep_time' | 'cost';
type HistorySortKey = 'cookedAt' | 'title' | 'prep_time' | 'deducted';

const SPICE_RANK: Record<SpiceLevel, number> = {
  mild: 1,
  mittel: 2,
  scharf: 3,
  'sehr scharf': 4,
};

const RECIPE_SORT_OPTIONS: Array<SortOption<RecipeSortKey>> = [
  { value: 'score', label: 'Passendste zuerst' },
  { value: 'missing', label: 'Fehlende Zutaten' },
  { value: 'prep_time', label: 'Kochzeit' },
  { value: 'cost', label: 'Zusatzkosten' },
  { value: 'servings', label: 'Portionen' },
  { value: 'title', label: 'Titel' },
  { value: 'spice', label: 'Schärfegrad' },
];

const DEFAULT_RECIPE_DIR: Record<RecipeSortKey, SortDirection> = {
  score: 'desc',
  missing: 'asc',
  prep_time: 'asc',
  cost: 'asc',
  servings: 'desc',
  title: 'asc',
  spice: 'asc',
};

const PLANNED_SORT_OPTIONS: Array<SortOption<PlannedSortKey>> = [
  { value: 'cookDate', label: 'Datum' },
  { value: 'priority', label: 'Priorität' },
  { value: 'title', label: 'Titel' },
  { value: 'prep_time', label: 'Kochzeit' },
  { value: 'cost', label: 'Kosten' },
];

const HISTORY_SORT_OPTIONS: Array<SortOption<HistorySortKey>> = [
  { value: 'cookedAt', label: 'Datum' },
  { value: 'title', label: 'Titel' },
  { value: 'prep_time', label: 'Kochzeit' },
  { value: 'deducted', label: 'Verbrauchte Zutaten' },
];

interface CookingTabProps {
  inventory: InventoryItem[];
  diet: string;
  hasScale: boolean;
  cuisines?: string[];
  cookingStyles?: string[];
  preferredFoods?: string[];
  spiceLevel?: SpiceLevel;
  equipment?: Record<string, boolean>;
  todayIso?: string;
  display?: DisplayPreferences;
  onChangeDisplay?: (next: DisplayPreferences) => void;
  excludedRules: ExcludedRule[];
  plannedRecipes: PlannedRecipe[];
  cookedRecipes: CookedRecipeLog[];
  customRecipes?: RecipeCard[];
  offers?: WeeklyOffer[];
  storePlaces?: Record<string, StorePlaceMeta>;
  selectedStores?: string[];
  activeCookRecipeId: string | null;
  checkedSteps: Record<string, boolean>;
  onPlanRecipe: (recipe: RecipeCard) => void;
  onSaveCustomRecipe?: (recipe: RecipeCard, isEdit: boolean) => Promise<void> | void;
  onDeleteCustomRecipe?: (id: string) => Promise<void> | void;
  onImportRecipeUrl?: (url: string) => Promise<RecipeImportResponse>;
  onAddToShopping?: (itemName: string, note?: string) => void;
  onRemovePlanned: (id: string) => void;
  onSelectActiveCook: (id: string | null) => void;
  onToggleStep: (key: string) => void;
  onMarkCooked: (
    planned: PlannedRecipe,
    opts?: {
      servingsScale?: number;
      leftoverPortions?: number;
      leftoverStorage?: 'fridge' | 'freezer';
    }
  ) => void;
  onRunRescueNotice: () => void;
  onGenerateRescueLive?: (wish: string) => Promise<{ recipes: RecipeCard[]; twoMealCombo: string[]; comboExplanation: string }>;
  onAskFollowupLive?: (recipe: RecipeCard, question: string) => Promise<string>;
  onVerifyRecipe?: (title: string) => Promise<RecipeVerifyHit[]>;
  onAddExclusion?: (rule: Omit<ExcludedRule, 'id'>) => void;
  onRemoveExclusion?: (id: string) => void;
  onLikeDish?: (title: string, cuisine?: string) => void;
  preferenceSuggestions?: PreferenceSuggestion[];
  onRespondSuggestion?: (id: string, action: 'accept' | 'snooze' | 'dismiss') => void;
  initialSubTab?: CookingFocusRequest | null;
  unitSystem?: UnitSystem;
  onChangeUnitSystem?: (next: UnitSystem) => void;
  lastCookUndoLabel?: string | null;
  onUndoLastCook?: () => void;
  onDismissCookUndo?: () => void;
}

export const CookingTab: React.FC<CookingTabProps> = memo(({
  inventory,
  diet,
  hasScale,
  cuisines,
  cookingStyles,
  preferredFoods,
  spiceLevel,
  equipment,
  todayIso = REFERENCE_TODAY_ISO,
  display = DEFAULT_DISPLAY_PREFERENCES,
  onChangeDisplay,
  excludedRules,
  plannedRecipes,
  cookedRecipes,
  customRecipes = [],
  offers = [],
  storePlaces,
  selectedStores = [],
  activeCookRecipeId,
  checkedSteps,
  onPlanRecipe,
  onSaveCustomRecipe,
  onDeleteCustomRecipe,
  onImportRecipeUrl,
  onAddToShopping,
  onRemovePlanned,
  onSelectActiveCook,
  onToggleStep,
  onMarkCooked,
  onRunRescueNotice,
  onGenerateRescueLive,
  onAskFollowupLive,
  onVerifyRecipe,
  onAddExclusion,
  onRemoveExclusion,
  onLikeDish,
  preferenceSuggestions: _preferenceSuggestions = [],
  onRespondSuggestion: _onRespondSuggestion,
  initialSubTab = null,
  unitSystem: unitSystemProp,
  onChangeUnitSystem,
  lastCookUndoLabel = null,
  onUndoLastCook,
  onDismissCookUndo,
}) => {
  const vis = display.cooking;
  const kitchenTimer = useKitchenTimerState();
  const [localUnitSystem, setLocalUnitSystem] = useState<UnitSystem>('metric');
  const unitSystem: UnitSystem = unitSystemProp ?? localUnitSystem;
  const setUnitSystem = (next: UnitSystem) => {
    setLocalUnitSystem(next);
    onChangeUnitSystem?.(next);
  };

  const [wish, setWish] = useState('');
  const [appliedWish, setAppliedWish] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [maxMinutes, setMaxMinutes] = useState<string>('');
  const [cuisineFilter, setCuisineFilter] = useState<string>('Alle');
  const [spiceFilter, setSpiceFilter] = useState<'Alle' | SpiceLevel>('Alle');
  const [difficultyFilter, setDifficultyFilter] = useState<'Alle' | 'einfach' | 'mittel' | 'anspruchsvoll'>('Alle');
  const [onlyAvailableEquipment, setOnlyAvailableEquipment] = useState(false);
  const [prioritizeOpened, setPrioritizeOpened] = useState(true);

  const [recipeSort, setRecipeSort] = useState<RecipeSortKey>('score');
  const [recipeSortDir, setRecipeSortDir] = useState<SortDirection>('desc');
  const [plannedSort, setPlannedSort] = useState<PlannedSortKey>('cookDate');
  const [plannedSortDir, setPlannedSortDir] = useState<SortDirection>('asc');
  const [historySort, setHistorySort] = useState<HistorySortKey>('cookedAt');
  const [historySortDir, setHistorySortDir] = useState<SortDirection>('desc');

  const [questionByRecipe, setQuestionByRecipe] = useState<Record<string, string>>({});
  const [answerByRecipe, setAnswerByRecipe] = useState<Record<string, string>>({});
  const [openOptOutKey, setOpenOptOutKey] = useState<string | null>(null);
  const [verifyByRecipe, setVerifyByRecipe] = useState<
    Record<string, { loading: boolean; hits?: RecipeVerifyHit[]; error?: string }>
  >({});
  const [expandedCardTools, setExpandedCardTools] = useState<Record<string, boolean>>({});
  const [likedIds, setLikedIds] = useState<Record<string, boolean>>({});
  const [addedShopKeys, setAddedShopKeys] = useState<Record<string, boolean>>({});
  const [statusMsg, setStatusMsg] = useState('');
  React.useEffect(() => {
    if (!statusMsg) return;
    const t = window.setTimeout(() => setStatusMsg(''), 4000);
    return () => window.clearTimeout(t);
  }, [statusMsg]);
  const markShopKey = (key: string) => {
    setAddedShopKeys((prev) => ({ ...prev, [key]: true }));
    window.setTimeout(() => {
      setAddedShopKeys((prev) => ({ ...prev, [key]: false }));
    }, 1600);
  };
  const [rescueLoading, setRescueLoading] = useState(false);
  const [liveRecipes, setLiveRecipes] = useState<RecipeCard[] | null>(null);
  const [liveCombo, setLiveCombo] = useState<{ titles: string[]; note: string } | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<CookingSubTab>(() => initialSubTab?.tab ?? 'rescue');
  const [customModalOpen, setCustomModalOpen] = useState(() => Boolean(initialSubTab?.openCustomModal));
  const [customModalFocusUrl, setCustomModalFocusUrl] = useState(() => Boolean(initialSubTab?.focusUrl));
  const [editingCustomRecipe, setEditingCustomRecipe] = useState<RecipeCard | null>(null);
  const lastAppliedFocusNonceRef = React.useRef<number | null>(initialSubTab?.nonce ?? null);

  React.useEffect(() => {
    if (!initialSubTab || initialSubTab.nonce === lastAppliedFocusNonceRef.current) return;
    lastAppliedFocusNonceRef.current = initialSubTab.nonce;
    setActiveSubTab(initialSubTab.tab);
    if (initialSubTab.openCustomModal) {
      setEditingCustomRecipe(null);
      setCustomModalFocusUrl(Boolean(initialSubTab.focusUrl));
      setCustomModalOpen(true);
    }
  }, [initialSubTab]);
  const [servingsByKey, setServingsByKey] = useState<Record<string, number>>({});
  const [leftoverPortions, setLeftoverPortions] = useState(0);
  const [leftoverStorage, setLeftoverStorage] = useState<'fridge' | 'freezer'>('fridge');
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const wakeLockRef = React.useRef<{ release: () => Promise<void> } | null>(null);

  React.useEffect(() => {
    return () => {
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, []);

  async function toggleWakeLock() {
    if (wakeLockActive && wakeLockRef.current) {
      await wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
      setWakeLockActive(false);
      return;
    }
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void>; addEventListener?: (ev: string, cb: () => void) => void }> };
      };
      if (!nav.wakeLock?.request) {
        setStatusMsg('Display-Wachhalten wird von diesem Browser nicht unterstützt.');
        return;
      }
      const sentinel = await nav.wakeLock.request('screen');
      sentinel.addEventListener?.('release', () => {
        wakeLockRef.current = null;
        setWakeLockActive(false);
      });
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
    } catch {
      setStatusMsg('Display konnte nicht wachgehalten werden.');
    }
  }

  const activeExclusions = useMemo(
    () => excludedRules.filter((r) => isExclusionActiveOn(r, todayIso)),
    [excludedRules, todayIso]
  );

  const { baseRanked, hiddenByExclusions } = useMemo(() => {
    if (liveRecipes && liveRecipes.length > 0) {
      const kept = liveRecipes.filter((recipe) => {
        const texts = [
          recipe.title,
          ...recipe.ingredients.map((i) => i.name),
          ...recipe.usedIngredients,
          ...recipe.missingIngredients,
        ];
        return findMatchingExclusions(texts, activeExclusions, todayIso).length === 0;
      });
      return {
        hiddenByExclusions: liveRecipes.length - kept.length,
        baseRanked: kept.map((recipe, idx) => ({
          recipe,
          urgentHits: recipe.usedIngredients.slice(0, 3),
          openHits: [] as string[],
          score: kept.length - idx,
        })),
      };
    }
    const withoutExclusions = rankRescueRecipes(RECIPE_CATALOG, inventory, diet, [], appliedWish, todayIso, {
      preferredFoods,
      cuisines,
      cookingStyles,
      preferredSpice: spiceLevel,
      prioritizeOpened,
    });
    const withExclusions = rankRescueRecipes(RECIPE_CATALOG, inventory, diet, excludedRules, appliedWish, todayIso, {
      preferredFoods,
      cuisines,
      cookingStyles,
      preferredSpice: spiceLevel,
      prioritizeOpened,
    });
    return {
      hiddenByExclusions: Math.max(0, withoutExclusions.length - withExclusions.length),
      baseRanked: withExclusions,
    };
  }, [
    liveRecipes,
    inventory,
    diet,
    excludedRules,
    activeExclusions,
    appliedWish,
    todayIso,
    preferredFoods,
    cuisines,
    cookingStyles,
    spiceLevel,
    prioritizeOpened,
  ]);

  function handleOptOutIngredient(rawName: string, mode: 'snooze' | 'never') {
    if (!onAddExclusion) return;
    const clean = stripQuantityPrefix(rawName) || rawName.trim();
    if (!clean) return;
    if (mode === 'snooze') {
      const until = addDaysIso(7, new Date(`${todayIso}T12:00:00Z`));
      onAddExclusion({ itemName: clean, mode: 'snooze', snoozeUntil: until });
      setStatusMsg(`„${clean}“ für 7 Tage aus Rezepten & Plan ausgeblendet.`);
    } else {
      onAddExclusion({ itemName: clean, mode: 'never' });
      setStatusMsg(`„${clean}“ dauerhaft ausgeschlossen.`);
    }
    setOpenOptOutKey(null);
  }

  async function handleLookupDirectRecipe(recipe: RecipeCard) {
    if (!onVerifyRecipe) return;
    setVerifyByRecipe((prev) => ({ ...prev, [recipe.id]: { loading: true } }));
    try {
      const hits = await onVerifyRecipe(recipe.title);
      setVerifyByRecipe((prev) => ({ ...prev, [recipe.id]: { loading: false, hits } }));
    } catch {
      setVerifyByRecipe((prev) => ({
        ...prev,
        [recipe.id]: { loading: false, error: 'Lokale Rezeptsuche (SearXNG) derzeit nicht erreichbar.' },
      }));
    }
  }

  const cuisineChoices = useMemo(
    () => Array.from(new Set(baseRanked.map((r) => r.recipe.cuisine).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'de')),
    [baseRanked]
  );

  const activeFilterCount =
    Number(Boolean(maxMinutes)) +
    Number(cuisineFilter !== 'Alle') +
    Number(spiceFilter !== 'Alle') +
    Number(difficultyFilter !== 'Alle') +
    Number(onlyAvailableEquipment);

  const ranked = useMemo(() => {
    const maxMin = Number.parseInt(maxMinutes, 10);
    const filtered = baseRanked.filter(({ recipe }) => {
      if (recipe.requiresMultiDayPrep) return false;
      if (Number.isFinite(maxMin) && maxMin > 0 && recipe.prepMinutes > maxMin) return false;
      if (cuisineFilter !== 'Alle' && recipe.cuisine !== cuisineFilter) return false;
      if (spiceFilter !== 'Alle' && (recipe.spiceLevel ?? 'mild') !== spiceFilter) return false;
      if (difficultyFilter !== 'Alle' && (recipe.difficulty ?? 'einfach') !== difficultyFilter) return false;
      if (onlyAvailableEquipment && equipment) {
        const missingEq = recipe.requiredEquipment.some((eq) => !equipment[eq]);
        if (missingEq) return false;
      }
      return true;
    });

    const factor = recipeSortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (recipeSort) {
        case 'missing':
          cmp = a.recipe.missingIngredients.length - b.recipe.missingIngredients.length;
          break;
        case 'prep_time':
          cmp = a.recipe.prepMinutes - b.recipe.prepMinutes;
          break;
        case 'cost':
          cmp = a.recipe.estimatedExtraCostEur - b.recipe.estimatedExtraCostEur;
          break;
        case 'servings':
          cmp = a.recipe.servings - b.recipe.servings;
          break;
        case 'title':
          cmp = a.recipe.title.localeCompare(b.recipe.title, 'de');
          break;
        case 'spice':
          cmp = SPICE_RANK[a.recipe.spiceLevel ?? 'mild'] - SPICE_RANK[b.recipe.spiceLevel ?? 'mild'];
          break;
        case 'score':
        default:
          cmp = a.score - b.score;
          break;
      }
      return cmp * factor || a.recipe.title.localeCompare(b.recipe.title, 'de');
    });
  }, [
    baseRanked,
    maxMinutes,
    cuisineFilter,
    spiceFilter,
    difficultyFilter,
    onlyAvailableEquipment,
    equipment,
    recipeSort,
    recipeSortDir,
  ]);

  const sortedPlanned = useMemo(() => {
    const factor = plannedSortDir === 'asc' ? 1 : -1;
    return [...plannedRecipes].sort((a, b) => {
      let cmp = 0;
      switch (plannedSort) {
        case 'priority':
          cmp = (a.priority === 'hoch' ? 0 : 1) - (b.priority === 'hoch' ? 0 : 1);
          break;
        case 'title':
          cmp = a.recipe.title.localeCompare(b.recipe.title, 'de');
          break;
        case 'prep_time':
          cmp = a.recipe.prepMinutes - b.recipe.prepMinutes;
          break;
        case 'cost':
          cmp = a.recipe.estimatedExtraCostEur - b.recipe.estimatedExtraCostEur;
          break;
        case 'cookDate':
        default:
          cmp = a.cookDate.localeCompare(b.cookDate);
          break;
      }
      return cmp * factor || a.recipe.title.localeCompare(b.recipe.title, 'de');
    });
  }, [plannedRecipes, plannedSort, plannedSortDir]);

  const sortedHistory = useMemo(() => {
    const factor = historySortDir === 'asc' ? 1 : -1;
    return [...cookedRecipes].sort((a, b) => {
      let cmp = 0;
      switch (historySort) {
        case 'title':
          cmp = a.recipe.title.localeCompare(b.recipe.title, 'de');
          break;
        case 'prep_time':
          cmp = a.recipe.prepMinutes - b.recipe.prepMinutes;
          break;
        case 'deducted':
          cmp = a.deductedItems.length - b.deductedItems.length;
          break;
        case 'cookedAt':
        default:
          cmp = a.cookedAt.localeCompare(b.cookedAt);
          break;
      }
      return cmp * factor || a.recipe.title.localeCompare(b.recipe.title, 'de');
    });
  }, [cookedRecipes, historySort, historySortDir]);

  const activePlanned =
    sortedPlanned.find((p) => p.id === activeCookRecipeId) ?? sortedPlanned[0] ?? null;

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
            Kochen &amp; Historie
          </h1>
          <p className="mt-1 text-sm text-[#CFC1CB]">
            Spontan kochen mit kritischen &amp; angebrochenen Vorräten · Einheiten in{' '}
            <span className="text-[#F5EFF3] font-medium">
              {hasScale ? 'Gramm (Waage)' : 'EL, Tassen & Stück'}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onSaveCustomRecipe && (
            <>
              <button
                type="button"
                onClick={() => {
                  setEditingCustomRecipe(null);
                  setCustomModalFocusUrl(false);
                  setCustomModalOpen(true);
                }}
                className="h-9 px-3 rounded-lg bg-[#DE6B9C] hover:bg-[#E77FAA] text-xs font-medium text-[#1A131D] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Eigenes Rezept
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingCustomRecipe(null);
                  setCustomModalFocusUrl(true);
                  setCustomModalOpen(true);
                }}
                className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#DE6B9C]/35 hover:border-[#DE6B9C]/70 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5 text-[#DE6B9C]" />
                Aus Link importieren
              </button>
            </>
          )}
          {onChangeDisplay && (
            <DisplayOptionsMenu section="cooking" display={display} onChangeDisplay={onChangeDisplay} />
          )}
        </div>
      </div>

      {lastCookUndoLabel && onUndoLastCook && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#2A1B29] border border-[#C94B82]/45 px-4 py-2.5 text-xs text-[#F5EFF3]"
        >
          <span>
            „<strong className="font-semibold">{lastCookUndoLabel}</strong>“ als gekocht gespeichert &amp; aus dem Vorrat abgezogen.
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onUndoLastCook();
                setStatusMsg(`„${lastCookUndoLabel}“ wiederhergestellt.`);
              }}
              className="h-8 px-3 rounded-lg bg-[#DE6B9C] hover:bg-[#E77FAA] text-xs font-semibold text-[#1A131D] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Rückgängig
            </button>
            {onDismissCookUndo && (
              <button
                type="button"
                onClick={onDismissCookUndo}
                aria-label="Hinweis schließen"
                className="p-1.5 rounded-md text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {statusMsg && !lastCookUndoLabel && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-lg bg-[#172821] border border-[#6EC494]/35 px-3 py-2 text-xs text-[#B6E8CA]"
        >
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg('')}
            aria-label="Statusmeldung schließen"
            className="text-[#6EC494] hover:text-[#F5EFF3] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {(activeExclusions.length > 0 || hiddenByExclusions > 0) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#CFC1CB] border-b border-[#F5EFF3]/[0.08] pb-3">
          <span className="inline-flex items-center gap-1.5 text-[#A896A3]">
            <Ban className="w-3.5 h-3.5 text-[#DE6B9C]" />
            Ausgeblendet:
          </span>
          {activeExclusions.map((rule) => (
            <span
              key={rule.id}
              className="inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/10 px-2 py-0.5 text-[11px] text-[#F5EFF3]"
            >
              {rule.itemName}
              {rule.mode === 'snooze' && <span className="text-[#A896A3]">(7 T.)</span>}
              {onRemoveExclusion && (
                <button
                  type="button"
                  onClick={() => onRemoveExclusion(rule.id)}
                  aria-label={`${rule.itemName} wieder zulassen`}
                  className="text-[#A896A3] hover:text-[#F5EFF3] ml-0.5 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </span>
          ))}
          {hiddenByExclusions > 0 && (
            <span className="text-[11px] text-[#A896A3]">
              ({hiddenByExclusions} {hiddenByExclusions === 1 ? 'Rezept' : 'Rezepte'} gefiltert)
            </span>
          )}
        </div>
      )}

      <SubTabBar<CookingSubTab>
        ariaLabel="Kochen Unterbereiche"
        active={activeSubTab}
        onChange={setActiveSubTab}
        items={[
          { key: 'rescue', label: 'Reste-Retter', icon: <Flame className="w-3.5 h-3.5" />, badge: ranked.length },
          {
            key: 'shop_plan',
            label: 'Einkauf planen',
            icon: <ShoppingCart className="w-3.5 h-3.5" />,
          },
          {
            key: 'custom',
            label: 'Eigene Rezepte',
            icon: <BookOpen className="w-3.5 h-3.5" />,
            badge: customRecipes.length,
          },
          {
            key: 'active',
            label: 'Aktiver Koch-Modus',
            icon: <Utensils className="w-3.5 h-3.5" />,
            badge: sortedPlanned.length,
          },
          {
            key: 'history',
            label: 'Kochhistorie',
            icon: <History className="w-3.5 h-3.5" />,
            badge: cookedRecipes.length,
          },
        ]}
      />

      {/* Reste-Retter */}
      {activeSubTab === 'rescue' && (
      <section className="space-y-4" aria-label="Reste-Retter Vorschläge">
        <div className="flex flex-wrap items-center gap-2.5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setAppliedWish(wish);
              if (onGenerateRescueLive) {
                setRescueLoading(true);
                setStatusMsg('Generiere lokale Reste-Retter-Rezepte über Ollama …');
                try {
                  const res = await onGenerateRescueLive(wish);
                  setLiveRecipes(res.recipes);
                  setLiveCombo(
                    res.twoMealCombo.length >= 2
                      ? { titles: res.twoMealCombo, note: res.comboExplanation }
                      : null
                  );
                  setStatusMsg(`${res.recipes.length} frische Rezeptvorschläge geladen.`);
                } catch (err) {
                  setStatusMsg(err instanceof Error ? err.message : 'Rezeptgenerierung fehlgeschlagen.');
                } finally {
                  setRescueLoading(false);
                }
                return;
              }
              onRunRescueNotice();
            }}
            className="flex flex-wrap flex-1 min-w-[260px] gap-2"
          >
            <label htmlFor="rescue-wish" className="sr-only">
              Optionaler Wunsch für den Reste-Retter
            </label>
            <input
              id="rescue-wish"
              type="text"
              value={wish}
              onChange={(e) => setWish(e.target.value)}
              placeholder="Wunsch, z. B. asiatisch, Wok, unter 20 Min., Tofu …"
              className="flex-1 min-w-[200px] h-10 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
            />
            <button
              type="submit"
              disabled={rescueLoading}
              className="h-10 px-4 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-sm font-semibold text-[#F5EFF3]"
            >
              {rescueLoading ? 'Generiere …' : onGenerateRescueLive ? 'Lokal mit KI' : 'Aktualisieren'}
            </button>
          </form>

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            className={`h-10 px-3 inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium transition-colors ${
              showFilters || activeFilterCount > 0
                ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                : 'bg-[#1D1620] border-[#F5EFF3]/10 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3]'
            }`}
          >
            <Filter className="w-3.5 h-3.5 text-[#DE6B9C]" />
            Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </button>

          <SortControl
            id="recipe-sort"
            label="Rezepte sortieren"
            options={RECIPE_SORT_OPTIONS}
            value={recipeSort}
            direction={recipeSortDir}
            onChangeValue={(next) => {
              setRecipeSort(next);
              setRecipeSortDir(DEFAULT_RECIPE_DIR[next]);
            }}
            onToggleDirection={() => setRecipeSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
            size="md"
          />
        </div>

        {showFilters && (
          <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end text-xs">
            <div className="sm:col-span-2">
              <label htmlFor="cook-max-min" className="block text-[11px] text-[#A896A3] mb-1">
                Max. Zeit (Min.)
              </label>
              <input
                id="cook-max-min"
                type="number"
                min="5"
                max="180"
                step="5"
                value={maxMinutes}
                onChange={(e) => setMaxMinutes(e.target.value)}
                placeholder="z. B. 25"
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="cook-cuisine" className="block text-[11px] text-[#A896A3] mb-1">
                Küche
              </label>
              <select
                id="cook-cuisine"
                value={cuisineFilter}
                onChange={(e) => setCuisineFilter(e.target.value)}
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              >
                <option value="Alle">Alle Küchen</option>
                {cuisineChoices.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="cook-spice" className="block text-[11px] text-[#A896A3] mb-1">
                Schärfegrad
              </label>
              <select
                id="cook-spice"
                value={spiceFilter}
                onChange={(e) => setSpiceFilter(e.target.value as 'Alle' | SpiceLevel)}
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              >
                <option value="Alle">Alle</option>
                {SPICE_LEVEL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="cook-diff" className="block text-[11px] text-[#A896A3] mb-1">
                Schwierigkeit
              </label>
              <select
                id="cook-diff"
                value={difficultyFilter}
                onChange={(e) =>
                  setDifficultyFilter(e.target.value as 'Alle' | 'einfach' | 'mittel' | 'anspruchsvoll')
                }
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              >
                <option value="Alle">Alle</option>
                <option value="einfach">Einfach</option>
                <option value="mittel">Mittel</option>
                <option value="anspruchsvoll">Anspruchsvoll</option>
              </select>
            </div>
            <div className="sm:col-span-3 flex flex-col gap-1.5 text-[#CFC1CB]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyAvailableEquipment}
                  onChange={(e) => setOnlyAvailableEquipment(e.target.checked)}
                  className="accent-[#C94B82]"
                />
                Nur vorhandene Ausstattung
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prioritizeOpened}
                  onChange={(e) => setPrioritizeOpened(e.target.checked)}
                  className="accent-[#C94B82]"
                />
                Offene Reste bevorzugen
              </label>
            </div>
          </div>
        )}

        {(liveCombo || (!liveRecipes && ranked.length >= 2)) && (
          <p className="text-xs text-[#CFC1CB] border-l-2 border-[#C94B82] pl-3">
            <span className="text-[#F5EFF3] font-medium">2-Gerichte-Kombi:</span>{' '}
            {liveCombo
              ? `${liveCombo.titles.join(' + ')}${liveCombo.note ? ` — ${liveCombo.note}` : ''}`
              : `${ranked[0].recipe.title} + ${ranked[1].recipe.title} — nutzt sowohl Frischkäse/Spinat als auch asiatische Würzsoßen ohne Geschmackskompromiss.`}
          </p>
        )}

        {ranked.length === 0 ? (
          <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-8 text-center text-sm text-[#CFC1CB]">
            Keine passenden Rezepte für diese Filter gefunden.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {ranked.map(({ recipe, urgentHits, openHits }) => {
              const baseServings = Math.max(1, recipe.servings || 2);
              const targetServings = servingsByKey[recipe.id] ?? baseServings;
              const scaleRatio = targetServings / baseServings;
              return (
              <article
                key={recipe.id}
                className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <h2 className="font-serif text-xl font-medium text-[#F5EFF3] leading-snug">
                        {recipe.title}
                      </h2>
                      <p className="mt-1 text-xs text-[#A896A3] tabular-nums">
                        {recipe.prepTime} · {targetServings} Portionen · {recipe.cuisine}
                        {vis.showCost && ` · Zusatzkosten ${formatEur(recipe.estimatedExtraCostEur)}`}
                      </p>
                    </div>
                    <div
                      className="inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 p-0.5 shrink-0 tabular-nums"
                      aria-label={`Portionen für ${recipe.title} anpassen`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setServingsByKey((prev) => ({
                            ...prev,
                            [recipe.id]: Math.max(1, targetServings - 1),
                          }))
                        }
                        aria-label="Eine Portion weniger"
                        className="w-8 h-8 rounded-md text-[#CFC1CB] hover:bg-[#1D1620] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-1.5 text-[11px] font-medium text-[#F5EFF3] min-w-[42px] text-center">
                        {targetServings} Port.
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setServingsByKey((prev) => ({
                            ...prev,
                            [recipe.id]: Math.min(8, targetServings + 1),
                          }))
                        }
                        aria-label="Eine Portion mehr"
                        className="w-8 h-8 rounded-md text-[#CFC1CB] hover:bg-[#1D1620] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  {vis.showTags && (recipe.spiceLevel || recipe.difficulty || (recipe.cookingStyles && recipe.cookingStyles.length > 0)) && (
                    <p className="mt-1 text-[11px] text-[#CFC1CB]">
                      {[
                        recipe.difficulty,
                        recipe.spiceLevel ? `Schärfe: ${recipe.spiceLevel}` : undefined,
                        ...(recipe.cookingStyles ?? []).slice(0, 2),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {vis.showSummary && <p className="text-sm text-[#CFC1CB]">{recipe.summary}</p>}
                  {vis.showEquipmentNote && recipe.equipmentNotes && (
                    <p className="text-xs text-[#A896A3]">Geräte: {recipe.equipmentNotes}</p>
                  )}
                  {urgentHits.length > 0 && (
                    <p className="text-xs text-[#E66A6A]">
                      Rettet dringend: {urgentHits.join(', ')}
                    </p>
                  )}
                  {openHits.length > 0 && (
                    <p className="text-xs text-[#E4B45C]">
                      Nutzt angebrochene Vorräte: {openHits.join(', ')}
                    </p>
                  )}
                  {vis.showIngredients && (
                    <ul className="text-xs text-[#CFC1CB] space-y-1 pt-1">
                      {recipe.ingredients.map((ing) => {
                        const rowKey = `${recipe.id}::${ing.name}`;
                        const menuOpen = openOptOutKey === rowKey;
                        const scaledAmt = formatIngredientForUnitSystem(
                          scaleIngredientAmount(
                            hasScale ? ing.amount : ing.amountNoScale,
                            scaleRatio
                          ),
                          unitSystem
                        );
                        return (
                          <li key={ing.name} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 group">
                              <span className="inline-flex items-center gap-1.5 min-w-0">
                                <span className="truncate">{ing.name}</span>
                                {onAddExclusion && (
                                  <button
                                    type="button"
                                    onClick={() => setOpenOptOutKey(menuOpen ? null : rowKey)}
                                    title={`„${ing.name}“ künftig ausblenden / pausieren`}
                                    aria-label={`„${ing.name}“ künftig ausschließen`}
                                    className="opacity-35 group-hover:opacity-100 focus:opacity-100 rounded p-0.5 text-[#A896A3] hover:text-[#E66A6A] hover:bg-[#241B28] transition-opacity cursor-pointer"
                                  >
                                    <Ban className="w-3 h-3" />
                                  </button>
                                )}
                              </span>
                              <span className="inline-flex items-center gap-1.5 text-[#A896A3] tabular-nums shrink-0">
                                <span>
                                  {scaledAmt} ·{' '}
                                  <span
                                    className={
                                      ing.status === 'vorrat'
                                        ? 'text-[#6EC494]'
                                        : ing.status === 'fehlt'
                                          ? 'text-[#E4B45C]'
                                          : 'text-[#A896A3]'
                                    }
                                  >
                                    {ing.status.replace('_', ' ')}
                                  </span>
                                </span>
                                {onAddToShopping && ing.status === 'fehlt' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onAddToShopping(ing.name, recipe.title);
                                      markShopKey(rowKey);
                                      setStatusMsg(`„${ing.name}“ auf die Einkaufsliste gesetzt.`);
                                    }}
                                    title={`„${ing.name}“ auf Einkaufsliste setzen`}
                                    aria-label={`„${ing.name}“ auf Einkaufsliste setzen`}
                                    className="rounded px-1.5 py-0.5 bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#6EC494]/60 text-[10px] font-medium text-[#6EC494] inline-flex items-center gap-0.5 cursor-pointer"
                                  >
                                    <Plus className="w-2.5 h-2.5" />
                                    {addedShopKeys[rowKey] ? 'Liste ✓' : 'Einkauf'}
                                  </button>
                                )}
                              </span>
                            </div>
                            {menuOpen && onAddExclusion && (
                              <div className="flex flex-wrap items-center gap-1.5 pl-1 pb-1 text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => handleOptOutIngredient(ing.name, 'snooze')}
                                  className="rounded-md border border-[#F5EFF3]/15 bg-[#241B28] px-2 py-0.5 text-[#F5EFF3] hover:border-[#DE6B9C]/60 cursor-pointer"
                                >
                                  7 Tage pausieren
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOptOutIngredient(ing.name, 'never')}
                                  className="rounded-md border border-rose-400/30 bg-rose-500/10 px-2 py-0.5 text-rose-200 hover:bg-rose-500/20 cursor-pointer"
                                >
                                  Dauerhaft ausschließen
                                </button>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div className="space-y-3 pt-3 border-t border-[#F5EFF3]/10">
                  {(() => {
                    const safeUrl = extractSafeHttpUrl(recipe.sourceUrl);
                    const verifiedDirect = Boolean(
                      safeUrl && (recipe.isDirectSource || isDirectRecipeUrl(safeUrl))
                    );
                    const domain = formatRecipeDomain(safeUrl);
                    const lookup = verifyByRecipe[recipe.id];
                    const toolsOpen = Boolean(
                      expandedCardTools[recipe.id] ||
                        lookup?.loading ||
                        lookup?.hits ||
                        lookup?.error ||
                        answerByRecipe[recipe.id]
                    );
                    return (
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                const scaledRecipe =
                                  Math.abs(scaleRatio - 1) < 0.01
                                    ? recipe
                                    : {
                                        ...recipe,
                                        servings: targetServings,
                                        ingredients: recipe.ingredients.map((ing) => ({
                                          ...ing,
                                          amount: scaleIngredientAmount(ing.amount, scaleRatio),
                                          amountNoScale: scaleIngredientAmount(ing.amountNoScale, scaleRatio),
                                        })),
                                      };
                                onPlanRecipe(scaledRecipe);
                                setStatusMsg(`„${recipe.title}“ (${targetServings} Port.) eingeplant.`);
                              }}
                              className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] cursor-pointer"
                            >
                              <CalendarPlus className="w-3.5 h-3.5" />
                              Einplanen
                            </button>
                            {onAddToShopping &&
                              (() => {
                                const missing = recipe.ingredients.filter((i) => i.status === 'fehlt');
                                if (missing.length === 0) return null;
                                const bulkKey = `bulk-${recipe.id}`;
                                return (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      for (const ing of missing) {
                                        onAddToShopping(ing.name, recipe.title);
                                      }
                                      markShopKey(bulkKey);
                                      setStatusMsg(
                                        `${missing.length} fehlende Zutat(en) für „${recipe.title}“ auf die Einkaufsliste gesetzt.`
                                      );
                                    }}
                                    className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#6EC494]/60 text-xs font-medium text-[#CFC1CB] hover:text-[#6EC494] cursor-pointer"
                                  >
                                    <ShoppingCart className="w-3.5 h-3.5 text-[#6EC494]" />
                                    {addedShopKeys[bulkKey]
                                      ? 'Auf Liste ✓'
                                      : `Fehlende (${missing.length})`}
                                  </button>
                                );
                              })()}
                          </div>
                          <button
                            type="button"
                            aria-expanded={toolsOpen}
                            onClick={() =>
                              setExpandedCardTools((prev) => ({
                                ...prev,
                                [recipe.id]: !toolsOpen,
                              }))
                            }
                            className={`h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                              toolsOpen
                                ? 'bg-[#241B28] text-[#F5EFF3] border border-[#C94B82]/45'
                                : 'text-[#A896A3] hover:text-[#F5EFF3] hover:bg-[#241B28]'
                            }`}
                          >
                            <Send className="w-3 h-3 text-[#DE6B9C]" />
                            Frage &amp; Quelle
                          </button>
                        </div>

                        {toolsOpen && (
                          <div className="space-y-2.5 pt-2 border-t border-[#F5EFF3]/[0.07]">
                            {vis.showSource && (onVerifyRecipe || safeUrl) && (
                              <div className="flex flex-wrap items-center gap-3 text-xs">
                                {onVerifyRecipe && !verifiedDirect && (
                                  <button
                                    type="button"
                                    disabled={lookup?.loading}
                                    onClick={() => handleLookupDirectRecipe(recipe)}
                                    className="inline-flex items-center gap-1 text-[#DE6B9C] hover:underline disabled:opacity-60 cursor-pointer"
                                  >
                                    {lookup?.loading ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Search className="w-3 h-3" />
                                    )}
                                    Einzelrezept suchen
                                  </button>
                                )}
                                {safeUrl && (
                                  <a
                                    href={safeUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={
                                      verifiedDirect
                                        ? `Direkter Link zum Einzelrezept auf ${domain}`
                                        : 'Öffnet eine Rezeptsuche, da dieses Gericht aus deinem Vorrat zusammengestellt bzw. offline hinterlegt ist.'
                                    }
                                    className={`inline-flex items-center gap-1 ${
                                      verifiedDirect
                                        ? 'text-[#6EC494] hover:underline'
                                        : 'text-[#A896A3] hover:text-[#DE6B9C]'
                                    }`}
                                  >
                                    {verifiedDirect
                                      ? `Originalrezept${domain ? ` · ${domain}` : ''}`
                                      : 'Ähnliche Rezepte suchen'}
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                            )}
                            {lookup?.error && <p className="text-[11px] text-[#E4B45C]">{lookup.error}</p>}
                            {lookup?.hits && (
                              <div className="border-t border-[#F5EFF3]/[0.07] pt-2 space-y-1 text-xs">
                                {lookup.hits.length === 0 ? (
                                  <p className="text-[11px] text-[#A896A3]">
                                    Kein einzelnes Rezept direkt gefunden — nutze ggf. die Suche oben.
                                  </p>
                                ) : (
                                  lookup.hits.map((hit) => {
                                    const hitUrl = extractSafeHttpUrl(hit.url);
                                    if (!hitUrl) return null;
                                    return (
                                      <a
                                        key={hitUrl}
                                        href={hitUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="flex items-center justify-between gap-2 text-[#F5EFF3] hover:text-[#DE6B9C]"
                                      >
                                        <span className="truncate">{hit.title}</span>
                                        <span className="shrink-0 text-[11px] text-[#6EC494] inline-flex items-center gap-1">
                                          {hit.domain || formatRecipeDomain(hitUrl)}
                                          <ExternalLink className="w-3 h-3" />
                                        </span>
                                      </a>
                                    );
                                  })
                                )}
                              </div>
                            )}
                            <form
                              onSubmit={async (e) => {
                                e.preventDefault();
                                const q = (questionByRecipe[recipe.id] ?? '').trim();
                                if (!q) return;
                                if (onAskFollowupLive) {
                                  setAnswerByRecipe((prev) => ({ ...prev, [recipe.id]: 'Frage lokales Kochmodell …' }));
                                  try {
                                    const ans = await onAskFollowupLive(recipe, q);
                                    setAnswerByRecipe((prev) => ({ ...prev, [recipe.id]: ans }));
                                  } catch (err) {
                                    setAnswerByRecipe((prev) => ({
                                      ...prev,
                                      [recipe.id]: err instanceof Error ? err.message : 'Rückfrage fehlgeschlagen.',
                                    }));
                                  }
                                  return;
                                }
                                setAnswerByRecipe((prev) => ({
                                  ...prev,
                                  [recipe.id]: answerCookingQuestion(recipe, q, hasScale),
                                }));
                              }}
                              className="flex gap-2"
                            >
                              <label htmlFor={`q-${recipe.id}`} className="sr-only">
                                Rückfrage zu {recipe.title}
                              </label>
                              <input
                                id={`q-${recipe.id}`}
                                type="text"
                                value={questionByRecipe[recipe.id] ?? ''}
                                onChange={(e) =>
                                  setQuestionByRecipe((prev) => ({ ...prev, [recipe.id]: e.target.value }))
                                }
                                placeholder="Rückfrage (z. B. Ersatz, Haltbarkeit) …"
                                className="flex-1 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 px-2.5 text-xs text-[#F5EFF3] placeholder:text-[#A896A3]"
                              />
                              <button
                                type="submit"
                                aria-label={`Rückfrage zu ${recipe.title} senden`}
                                className="w-8 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                              >
                                <Send className="w-3.5 h-3.5" />
                              </button>
                            </form>
                            {answerByRecipe[recipe.id] && (
                              <p className="text-xs text-[#CFC1CB] border-l-2 border-[#C94B82]/60 pl-2.5 py-0.5">
                                {answerByRecipe[recipe.id]}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </article>
              );
            })}
          </div>
        )}
      </section>
      )}

      {/* Active Cooker Mode */}
      {activeSubTab === 'active' && (
        <section className="rounded-xl bg-[#1D1620] border border-[#C94B82]/30 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
              <Utensils className="w-4 h-4 text-[#DE6B9C]" />
              Aktiver Koch-Modus{sortedPlanned.length > 0 ? ` (${sortedPlanned.length} geplant)` : ''}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void toggleWakeLock()}
                aria-pressed={wakeLockActive}
                className={`h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                  wakeLockActive
                    ? 'bg-[#6D214F]/45 border-[#C94B82] text-[#F5EFF3]'
                    : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                }`}
              >
                <Sun className={`w-3.5 h-3.5 ${wakeLockActive ? 'text-[#E4B45C]' : 'text-[#A896A3]'}`} />
                {wakeLockActive ? 'Display bleibt an' : 'Display wach halten'}
              </button>
              {sortedPlanned.length > 1 && (
                <>
                  <SortControl
                    id="planned-sort"
                    label="Geplante Rezepte sortieren"
                    options={PLANNED_SORT_OPTIONS}
                    value={plannedSort}
                    direction={plannedSortDir}
                    onChangeValue={setPlannedSort}
                    onToggleDirection={() => setPlannedSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                  />
                  <select
                    aria-label="Aktives Rezept wählen"
                    value={activePlanned?.id ?? ''}
                    onChange={(e) => onSelectActiveCook(e.target.value)}
                    className="h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] max-w-[200px]"
                  >
                    {sortedPlanned.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.cookDate} · {p.recipe.title}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>
          </div>

          {!activePlanned ? (
            <p className="text-sm text-[#CFC1CB]">
              Noch kein Rezept eingeplant. Klicke oben bei einem Reste-Retter auf „Einplanen“.
            </p>
          ) : (() => {
            const baseServings = Math.max(1, activePlanned.recipe.servings || 2);
            const activeKey = `active:${activePlanned.id}`;
            const activeServings = servingsByKey[activeKey] ?? baseServings;
            const activeScale = activeServings / baseServings;
            const totalSteps = activePlanned.recipe.steps.length;
            const completedSteps = activePlanned.recipe.steps.reduce(
              (count, _s, idx) => count + (checkedSteps[`${activePlanned.id}-${idx}`] ? 1 : 0),
              0
            );
            const progressPct = totalSteps > 0 ? Math.round((completedSteps / totalSteps) * 100) : 0;
            const safeActiveUrl = extractSafeHttpUrl(activePlanned.recipe.sourceUrl);
            const verifiedActiveLink = Boolean(
              safeActiveUrl && (activePlanned.recipe.isDirectSource || isDirectRecipeUrl(safeActiveUrl))
            );
            return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-serif text-xl text-[#F5EFF3]">{activePlanned.recipe.title}</h3>
                  <p className="text-xs text-[#A896A3] mt-0.5 tabular-nums">
                    Geplant für {activePlanned.cookDate} · {activePlanned.recipe.prepTime} · {activeServings} Portionen
                    {activePlanned.priority === 'hoch' ? ' · Priorität hoch' : ''}
                    {activePlanned.recipe.equipmentNotes ? ` · ${activePlanned.recipe.equipmentNotes}` : ''}
                  </p>
                  {verifiedActiveLink && safeActiveUrl && (
                    <a
                      href={safeActiveUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-[#DE6B9C] hover:text-[#F5EFF3]"
                    >
                      Originalrezept ({formatRecipeDomain(safeActiveUrl)})
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
                <div
                  className="inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 p-0.5 shrink-0 tabular-nums"
                  aria-label="Portionen im Koch-Modus anpassen"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setServingsByKey((prev) => ({
                        ...prev,
                        [activeKey]: Math.max(1, activeServings - 1),
                      }))
                    }
                    aria-label="Eine Portion weniger"
                    className="w-8 h-8 rounded-md text-[#CFC1CB] hover:bg-[#1D1620] hover:text-[#F5EFF3] inline-flex items-center justify-center"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 text-xs font-medium text-[#F5EFF3] min-w-[54px] text-center">
                    {activeServings} Port.
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setServingsByKey((prev) => ({
                        ...prev,
                        [activeKey]: Math.min(8, activeServings + 1),
                      }))
                    }
                    aria-label="Eine Portion mehr"
                    className="w-8 h-8 rounded-md text-[#CFC1CB] hover:bg-[#1D1620] hover:text-[#F5EFF3] inline-flex items-center justify-center"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div
                  className="inline-flex items-center gap-0.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 p-0.5 shrink-0 text-[11px]"
                  role="group"
                  aria-label="Einheitensystem beim Kochen"
                >
                  <button
                    type="button"
                    aria-pressed={unitSystem === 'metric'}
                    onClick={() => setUnitSystem('metric')}
                    className={`h-7 px-2 rounded-md font-medium transition-colors cursor-pointer ${
                      unitSystem === 'metric' ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                    }`}
                  >
                    g / ml / °C
                  </button>
                  <button
                    type="button"
                    aria-pressed={unitSystem === 'imperial'}
                    onClick={() => setUnitSystem('imperial')}
                    className={`h-7 px-2 rounded-md font-medium transition-colors cursor-pointer ${
                      unitSystem === 'imperial' ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                    }`}
                  >
                    oz / cup / °F
                  </button>
                </div>
              </div>

              <KitchenTimer
                durationSec={kitchenTimer.durationSec}
                endAtMs={kitchenTimer.endAtMs}
                activeLabel={kitchenTimer.activeLabel}
                onSyncState={kitchenTimer.syncTimer}
              />

              {activePlanned.recipe.ingredients.length > 0 && (
                <details className="group border-t border-[#F5EFF3]/10 pt-3 text-xs">
                  <summary className="sk-custom-summary cursor-pointer font-semibold text-[#CFC1CB] hover:text-[#F5EFF3] transition-colors flex items-center justify-between gap-2 list-none [&::-webkit-details-marker]:hidden select-none">
                    <span className="inline-flex items-center gap-1.5">
                      <ChevronDown className="w-3.5 h-3.5 text-[#A896A3] transition-transform duration-150 group-open:rotate-180" />
                      Zutaten-Check ({activePlanned.recipe.ingredients.length})
                    </span>
                    {onAddToShopping &&
                      activePlanned.recipe.ingredients.some((i) => i.status === 'fehlt') && (
                        <span className="text-[#E4B45C] font-normal">
                          {activePlanned.recipe.ingredients.filter((i) => i.status === 'fehlt').length} fehlt
                        </span>
                      )}
                  </summary>
                  <ul className="mt-2.5 space-y-1.5">
                    {activePlanned.recipe.ingredients.map((ing) => {
                      const activeShopKey = `active-${activePlanned.id}-${ing.name}`;
                      const scaledAmt = formatIngredientForUnitSystem(
                        scaleIngredientAmount(
                          hasScale ? ing.amount : ing.amountNoScale,
                          activeScale
                        ),
                        unitSystem
                      );
                      return (
                        <li key={ing.name} className="flex items-center justify-between gap-2">
                          <span className="text-[#F5EFF3] truncate">{ing.name}</span>
                          <span className="inline-flex items-center gap-2 shrink-0 text-[#A896A3] tabular-nums">
                            <span>{scaledAmt}</span>
                            {onAddToShopping && (
                              <button
                                type="button"
                                onClick={() => {
                                  onAddToShopping(ing.name, activePlanned.recipe.title);
                                  markShopKey(activeShopKey);
                                  setStatusMsg(`„${ing.name}“ zum Nachkaufen vorgemerkt.`);
                                }}
                                title="Auf Einkaufsliste setzen"
                                className="rounded px-1.5 py-0.5 bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#6EC494]/60 text-[11px] text-[#6EC494] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <ShoppingCart className="w-3 h-3" />
                                {addedShopKeys[activeShopKey] ? 'Liste ✓' : 'Nachkaufen'}
                              </button>
                            )}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              )}
              <div className="border-t border-[#F5EFF3]/10 pt-3 space-y-3">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="font-semibold text-[#CFC1CB]">
                    Zubereitung ({completedSteps} / {totalSteps} Schritte erledigt)
                  </span>
                  <span className="tabular-nums text-[#A896A3]">{progressPct} %</span>
                </div>
                <div
                  className="h-1.5 w-full rounded-full bg-[#241B28] overflow-hidden"
                  role="progressbar"
                  aria-valuenow={progressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Kochfortschritt"
                >
                  <div
                    className="h-full bg-[#6EC494] transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <ol className="space-y-2">
                  {activePlanned.recipe.steps.map((step, idx) => {
                    const key = `${activePlanned.id}-${idx}`;
                    const done = Boolean(checkedSteps[key]);
                    const convertedStep = convertRecipeStepUnits(step, unitSystem);
                    return (
                      <li key={key}>
                        <div
                          className={`rounded-xl border transition-colors ${
                            done
                              ? 'bg-[#172821]/45 border-[#6EC494]/30'
                              : 'bg-[#241B28]/80 border-[#F5EFF3]/10 hover:border-[#C94B82]/45'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onToggleStep(key)}
                            aria-pressed={done}
                            className="w-full px-4 py-3 flex items-start gap-3 text-left cursor-pointer"
                          >
                            <span
                              className={`mt-0.5 w-6 h-6 rounded-md border inline-flex items-center justify-center shrink-0 text-xs font-semibold tabular-nums ${
                                done
                                  ? 'bg-[#6EC494]/25 border-[#6EC494]/70 text-[#6EC494]'
                                  : 'bg-[#1D1620] border-[#F5EFF3]/20 text-[#CFC1CB]'
                              }`}
                            >
                              {done ? <Check className="w-3.5 h-3.5" /> : idx + 1}
                            </span>
                            <span
                              className={`text-sm leading-relaxed flex-1 ${
                                done ? 'line-through text-[#A896A3]' : 'text-[#F5EFF3]'
                              }`}
                            >
                              {convertedStep}
                            </span>
                          </button>
                          <StepDurationChips
                            stepText={step}
                            stepNumber={idx + 1}
                            onStartTimer={kitchenTimer.startPreset}
                            className="px-4 pb-3 pl-[52px]"
                          />
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
              <div className="border-t border-[#F5EFF3]/10 pt-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-[#CFC1CB] font-medium">Übrige Portionen als Batch-Rest speichern:</span>
                  <div className="inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 p-0.5 tabular-nums">
                    <button
                      type="button"
                      onClick={() => setLeftoverPortions((p) => Math.max(0, p - 1))}
                      aria-label="Rest-Portionen verringern"
                      className="w-7 h-7 rounded-md text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="px-2 font-semibold text-[#F5EFF3] min-w-[28px] text-center">
                      {leftoverPortions}
                    </span>
                    <button
                      type="button"
                      onClick={() => setLeftoverPortions((p) => Math.min(6, p + 1))}
                      aria-label="Rest-Portionen erhöhen"
                      className="w-7 h-7 rounded-md text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {leftoverPortions > 0 && (
                  <div className="inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 p-0.5">
                    <button
                      type="button"
                      onClick={() => setLeftoverStorage('fridge')}
                      aria-pressed={leftoverStorage === 'fridge'}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                        leftoverStorage === 'fridge' ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB]'
                      }`}
                    >
                      Kühlschrank (3 T.)
                    </button>
                    <button
                      type="button"
                      onClick={() => setLeftoverStorage('freezer')}
                      aria-pressed={leftoverStorage === 'freezer'}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                        leftoverStorage === 'freezer' ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB]'
                      }`}
                    >
                      Gefrierfach (60 T.)
                    </button>
                  </div>
                )}
              </div>
              {activePlanned.recipe.usedIngredients.length > 0 && (
                <p className="text-xs text-[#CFC1CB] border-t border-[#F5EFF3]/[0.08] pt-2.5 tabular-nums">
                  <span className="font-semibold text-[#6EC494]">
                    Sammel-Verbrauch ({activeServings} {activeServings === 1 ? 'Person' : 'Personen'}):
                  </span>{' '}
                  {activePlanned.recipe.usedIngredients.join(', ')}
                </p>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onMarkCooked(activePlanned, {
                      servingsScale: activeScale,
                      leftoverPortions,
                      leftoverStorage,
                    });
                    const restMsg =
                      leftoverPortions > 0
                        ? ` und ${leftoverPortions} Rest-Portion(en) in Vorrat/Kalender gesichert.`
                        : ` — Vorrat für ${activeServings} ${activeServings === 1 ? 'Person' : 'Personen'} gesammelt abgebucht.`;
                    setLeftoverPortions(0);
                    if (!onUndoLastCook) {
                      setStatusMsg(`„${activePlanned.recipe.title}“ als gekocht gespeichert${restMsg}`);
                    }
                  }}
                  className="h-10 px-4 inline-flex items-center gap-1.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-sm font-semibold text-[#F5EFF3]"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Gekocht &amp; aus Vorrat abziehen
                </button>
                <button
                  type="button"
                  onClick={() => onRemovePlanned(activePlanned.id)}
                  className="h-10 px-3.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#CFC1CB] hover:text-[#E66A6A]"
                >
                  Aus Plan entfernen
                </button>
              </div>
            </div>
            );
          })()}
        </section>
      )}

      {activeSubTab === 'history' && (
        <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F5EFF3]">
              Gekochte Historie ({cookedRecipes.length})
            </h2>
            {cookedRecipes.length > 1 && (
              <SortControl
                id="history-sort"
                label="Kochhistorie sortieren"
                options={HISTORY_SORT_OPTIONS}
                value={historySort}
                direction={historySortDir}
                onChangeValue={(next) => {
                  setHistorySort(next);
                  setHistorySortDir(next === 'cookedAt' || next === 'deducted' ? 'desc' : 'asc');
                }}
                onToggleDirection={() => setHistorySortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
              />
            )}
          </div>
          {sortedHistory.length === 0 ? (
            <p className="text-sm text-[#CFC1CB]">Noch keine gekochten Gerichte protokolliert.</p>
          ) : (
            <ul className="divide-y divide-[#F5EFF3]/[0.07]">
              {sortedHistory.map((log) => (
                <li key={log.id} className="py-3 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-[#F5EFF3]">{log.recipe.title}</p>
                    <p className="text-xs text-[#A896A3] mt-0.5 tabular-nums">
                      {log.cookedAt} · {log.recipe.prepTime}
                      {log.deductedItems.length > 0 && ` · abgezogen: ${log.deductedItems.join(', ')}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {onLikeDish && (
                      <button
                        type="button"
                        onClick={() => {
                          setLikedIds((prev) => ({ ...prev, [log.id]: true }));
                          onLikeDish(log.recipe.title, log.recipe.cuisine);
                        }}
                        title="Gericht gefällt mir"
                        aria-label={`„${log.recipe.title}“ als Favorit merken`}
                        className={`h-8 w-8 inline-flex items-center justify-center rounded-md border transition-colors cursor-pointer ${
                          likedIds[log.id]
                            ? 'bg-[#6D214F]/40 border-[#C94B82] text-[#DE6B9C]'
                            : 'bg-[#241B28] border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#A896A3] hover:text-[#F5EFF3]'
                        }`}
                      >
                        <ThumbsUp className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onPlanRecipe(log.recipe);
                        setStatusMsg(`„${log.recipe.title}“ erneut eingeplant.`);
                      }}
                      className="h-8 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3]"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Nochmal
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Eigene Rezepte & Importierte Rezepte */}
      {activeSubTab === 'custom' && (
        <section className="space-y-4" aria-label="Eigene Rezepte">
          <p className="text-sm text-[#CFC1CB]">
            Deine gespeicherten &amp; aus Links importierten Rezepte — direkt abgleichbar mit deinem Vorrat.
          </p>

          {customRecipes.length === 0 ? (
            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-center space-y-2">
              <p className="text-sm font-medium text-[#F5EFF3]">Noch keine eigenen Rezepte angelegt</p>
              <p className="text-xs text-[#A896A3]">
                Erstelle dein erstes eigenes Rezept oder füge einen Link (z. B. Chefkoch, REWE, Edeka) ein.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {customRecipes.map((rawRecipe) => {
                const { recipe, inStockCount, missingCount } = matchCustomRecipeAgainstInventory(
                  rawRecipe,
                  inventory
                );
                const safeUrl = extractSafeHttpUrl(recipe.sourceUrl || '');
                const domain = safeUrl ? formatRecipeDomain(safeUrl) : '';
                return (
                  <article
                    key={recipe.id}
                    className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 flex flex-col gap-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-serif text-lg font-medium text-[#F5EFF3] truncate">
                          {recipe.title}
                        </h3>
                        <p className="text-xs text-[#A896A3] mt-0.5">
                          {recipe.prepTime} · {recipe.servings} Port. · {recipe.cuisine}
                          {recipe.difficulty ? ` · ${recipe.difficulty}` : ''}
                        </p>
                      </div>
                      <span className="shrink-0 text-[11px] px-2 py-0.5 rounded bg-[#241B28] border border-[#F5EFF3]/12 text-[#CFC1CB] tabular-nums">
                        {inStockCount} da · {missingCount} fehlt
                      </span>
                    </div>

                    {recipe.summary && (
                      <p className="text-xs text-[#CFC1CB] line-clamp-2">{recipe.summary}</p>
                    )}

                    {recipe.ingredients.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-[11px] uppercase tracking-wider text-[#A896A3]">Zutaten</p>
                        <ul className="flex flex-wrap gap-1.5">
                          {recipe.ingredients.slice(0, 10).map((ing, idx) => (
                            <li
                              key={`${recipe.id}-ing-${idx}`}
                              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] border ${
                                ing.status === 'vorrat'
                                  ? 'bg-[#172821] border-[#6EC494]/30 text-[#B6E8CA]'
                                  : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB]'
                              }`}
                            >
                              <span>
                                {ing.amount ? `${ing.amount} ` : ''}
                                {ing.name}
                              </span>
                              {ing.status === 'fehlt' && onAddToShopping && (
                                <button
                                  type="button"
                                  title="Auf die Einkaufsliste"
                                  aria-label={`${ing.name} zur Einkaufsliste hinzufügen`}
                                  onClick={() => {
                                    onAddToShopping(ing.name, recipe.title);
                                    setStatusMsg(`„${ing.name}“ zur Einkaufsliste hinzugefügt.`);
                                  }}
                                  className="text-[#DE6B9C] hover:text-[#F5EFF3] cursor-pointer"
                                >
                                  <ShoppingCart className="w-2.5 h-2.5" />
                                </button>
                              )}
                            </li>
                          ))}
                          {recipe.ingredients.length > 10 && (
                            <li className="text-[11px] text-[#A896A3] self-center">
                              +{recipe.ingredients.length - 10} weitere
                            </li>
                          )}
                        </ul>
                      </div>
                    )}

                    <div className="mt-auto pt-2 border-t border-[#F5EFF3]/[0.08] flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onPlanRecipe(recipe);
                          setActiveSubTab('active');
                          setStatusMsg(`„${recipe.title}“ eingeplant und im Koch-Modus geöffnet.`);
                        }}
                        className="h-8 px-3 rounded-md bg-[#6D214F] hover:bg-[#82285E] text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <CalendarPlus className="w-3.5 h-3.5" />
                        Einplanen
                      </button>
                      {safeUrl && (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-8 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#DE6B9C]/40 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1"
                        >
                          {domain || 'Quelle'}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      <div className="ml-auto flex items-center gap-1.5">
                        {onSaveCustomRecipe && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCustomRecipe(rawRecipe);
                              setCustomModalFocusUrl(false);
                              setCustomModalOpen(true);
                            }}
                            aria-label={`„${recipe.title}“ bearbeiten`}
                            className="h-8 w-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#DE6B9C]/50 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {onDeleteCustomRecipe && (
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteCustomRecipe(recipe.id);
                              setStatusMsg(`„${recipe.title}“ gelöscht.`);
                            }}
                            aria-label={`„${recipe.title}“ löschen`}
                            className="h-8 w-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#F27D8A]/60 text-[#A896A3] hover:text-[#F27D8A] inline-flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Rezept-basierte Einkaufsplanung */}
      {activeSubTab === 'shop_plan' && (
        <RecipeShoppingOptimizer
          customRecipes={customRecipes}
          catalogRecipes={RECIPE_CATALOG}
          inventory={inventory}
          todayIso={todayIso}
          offers={offers}
          storePlaces={storePlaces}
          selectedStores={selectedStores}
          onAddToShopping={onAddToShopping}
          onOpenNewCustomRecipe={
            onSaveCustomRecipe
              ? () => {
                  setEditingCustomRecipe(null);
                  setCustomModalFocusUrl(false);
                  setCustomModalOpen(true);
                }
              : undefined
          }
          onOpenUrlImport={
            onSaveCustomRecipe
              ? () => {
                  setEditingCustomRecipe(null);
                  setCustomModalFocusUrl(true);
                  setCustomModalOpen(true);
                }
              : undefined
          }
          onStatusMessage={(msg) => setStatusMsg(msg)}
        />
      )}

      {onSaveCustomRecipe && (
        <CustomRecipeModal
          open={customModalOpen}
          initialRecipe={editingCustomRecipe}
          focusUrlImport={customModalFocusUrl}
          onClose={() => {
            setCustomModalOpen(false);
            setEditingCustomRecipe(null);
          }}
          onSave={async (recipe, isEdit) => {
            await onSaveCustomRecipe(recipe, isEdit);
            setActiveSubTab('custom');
            setStatusMsg(isEdit ? `„${recipe.title}“ aktualisiert.` : `„${recipe.title}“ gespeichert.`);
          }}
          onImportUrl={onImportRecipeUrl}
        />
      )}
    </div>
  );
});
