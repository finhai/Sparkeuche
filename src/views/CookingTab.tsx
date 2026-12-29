import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Bookmark,
  BookOpen,
  Check,
  ChefHat,
  ExternalLink,
  Eye,
  Filter,
  Flame,
  History,
  Link2,
  Loader2,
  Minus,
  Pencil,
  Plus,
  Redo2,
  RotateCcw,
  Search,
  Send,
  ShoppingCart,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  CATALOG_BROWSE_CATEGORIES,
  categoryToBackendParam,
  extractRecipeQualityScore,
  hasActiveSweetExclusion,
  isSweetRecipe,
  mapBackendCatalogRowToRecipeCard,
  matchesCatalogCategory,
  matchesCatalogDiet,
  matchesCatalogIngredient,
  type CatalogBrowseCategory,
  type CatalogDietFilter,
  type CatalogSortKey,
} from '../lib/recipeCatalogAdapter';
import { CustomRecipeModal } from '../components/CustomRecipeModal';
import { DisplayOptionsMenu } from '../components/DisplayOptionsMenu';
import {
  MultiKitchenTimerBar,
  useMultiKitchenTimers,
} from '../components/KitchenTimer';
import { RecipeDetailModal } from '../components/RecipeDetailModal';
import { ReserveRecipeButton } from '../components/ReserveRecipeButton';
import { SortControl, type SortOption } from '../components/SortControl';
import { SubTabBar } from '../components/SubTabBar';
import { DEFAULT_DISPLAY_PREFERENCES, SPICE_LEVEL_OPTIONS } from '../lib/catalogs';
import {
  extractBakingMeta,
  findIngredientSubstitute,
  getRecipeLinkAction,
  isRecipeSavedInCustom,
  slotToRecipeCard,
} from '../lib/cookingHelpers';
import {
  formatIngredientForUnitSystem,
  type UnitSystem,
} from '../lib/cookingUnits';
import { matchCustomRecipeAgainstInventory } from '../lib/customRecipes';
import {
  answerCookingQuestion,
  formatEur,
  rankRescueRecipes,
  scaleIngredientAmount,
} from '../lib/domain';
import { RECIPE_CATALOG, REFERENCE_TODAY_ISO } from '../lib/seedData';
import {
  addDaysIso,
  findMatchingExclusions,
  isExclusionActiveOn,
  stripQuantityPrefix,
} from '../lib/tasteLearning';
import type {
  CookedRecipeLog,
  DisplayPreferences,
  ExcludedRule,
  InventoryItem,
  PlannedMealSlot,
  PlannedRecipe,
  PreferenceSuggestion,
  RecipeCard,
  RecipeImportResponse,
  RecipeVerifyHit,
  ReservedRecipe,
  SortDirection,
  SpiceLevel,
  StorePlaceMeta,
  WeeklyOffer,
} from '../lib/types';

export type CookingSubTab = 'catalog' | 'custom' | 'history' | 'rescue' | 'shop_plan' | 'active';
type VisibleCookingTab = 'catalog' | 'custom' | 'history';

export interface CookingFocusRequest {
  tab: CookingSubTab;
  openCustomModal?: boolean;
  focusUrl?: boolean;
  nonce: number;
}

type RecipeSortKey =
  | 'score'
  | 'title'
  | 'prep_time'
  | 'ingredients'
  | 'quality'
  | 'missing'
  | 'cost'
  | 'servings'
  | 'spice';
type HistorySortKey = 'cookedAt' | 'title' | 'prep_time' | 'deducted';

const CATALOG_PAGE_SIZE = 24;

const SPICE_RANK: Record<SpiceLevel, number> = {
  mild: 1,
  mittel: 2,
  scharf: 3,
  'sehr scharf': 4,
};

const RECIPE_SORT_OPTIONS: Array<SortOption<RecipeSortKey>> = [
  { value: 'score', label: 'Relevanz / Vorrat' },
  { value: 'title', label: 'Name (A–Z)' },
  { value: 'prep_time', label: 'Zubereitungszeit' },
  { value: 'ingredients', label: 'Zutaten-Anzahl' },
  { value: 'quality', label: 'Qualität / Bewertung' },
  { value: 'missing', label: 'Fehlende Zutaten' },
  { value: 'cost', label: 'Zusatzkosten' },
  { value: 'servings', label: 'Portionen' },
  { value: 'spice', label: 'Schärfegrad' },
];

const DEFAULT_RECIPE_DIR: Record<RecipeSortKey, SortDirection> = {
  score: 'desc',
  title: 'asc',
  prep_time: 'asc',
  ingredients: 'asc',
  quality: 'desc',
  missing: 'asc',
  cost: 'asc',
  servings: 'desc',
  spice: 'asc',
};

function toBackendSortKey(sort: RecipeSortKey): CatalogSortKey {
  if (sort === 'title' || sort === 'ingredients' || sort === 'quality') return sort;
  if (sort === 'prep_time') return 'time';
  return 'relevance';
}

const HISTORY_SORT_OPTIONS: Array<SortOption<HistorySortKey>> = [
  { value: 'cookedAt', label: 'Datum' },
  { value: 'title', label: 'Titel' },
  { value: 'prep_time', label: 'Kochzeit' },
  { value: 'deducted', label: 'Verbrauchte Zutaten' },
];

function normalizeTab(tab?: CookingSubTab): VisibleCookingTab {
  if (tab === 'custom' || tab === 'history') return tab;
  return 'catalog';
}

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
  reservedRecipes?: ReservedRecipe[];
  cookedRecipes: CookedRecipeLog[];
  customRecipes?: RecipeCard[];
  offers?: WeeklyOffer[];
  storePlaces?: Record<string, StorePlaceMeta>;
  selectedStores?: string[];
  activeCookRecipeId: string | null;
  checkedSteps: Record<string, boolean>;
  onPlanRecipe: (recipe: RecipeCard) => void;
  onReserveRecipe?: (
    recipe: RecipeCard,
    opts?: { preferredDateIso?: string; servings?: number }
  ) => void;
  onUnreserveRecipe?: (idOrRecipeId: string) => void;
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
  onGenerateRescueLive?: (
    wish: string
  ) => Promise<{ recipes: RecipeCard[]; twoMealCombo: string[]; comboExplanation: string }>;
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
  onOpenPlannerTab?: () => void;
  serverMode?: boolean;
  dislikes?: string;
  onToggleIngredientPreference?: (ingredientName: string, target: 'favorite' | 'dislike') => void;
  canUndoPref?: boolean;
  canRedoPref?: boolean;
  onUndoPref?: () => void;
  onRedoPref?: () => void;
  prefHistoryLabels?: string[];
  todayPlanSlots?: PlannedMealSlot[];
  onMarkSlotCooked?: (slot: PlannedMealSlot, targetServings: number) => void;
}

export const CookingTab: React.FC<CookingTabProps> = memo(
  ({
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
    reservedRecipes = [],
    cookedRecipes,
    customRecipes = [],
    onReserveRecipe,
    onUnreserveRecipe,
    onSaveCustomRecipe,
    onDeleteCustomRecipe,
    onImportRecipeUrl,
    onAddToShopping,
    onRunRescueNotice,
    onGenerateRescueLive,
    onAskFollowupLive,
    onVerifyRecipe,
    onAddExclusion,
    onRemoveExclusion,
    onLikeDish,
    initialSubTab = null,
    unitSystem: unitSystemProp,
    onChangeUnitSystem,
    lastCookUndoLabel = null,
    onUndoLastCook,
    onDismissCookUndo,
    onOpenPlannerTab,
    serverMode = false,
    dislikes = '',
    onToggleIngredientPreference,
    canUndoPref = false,
    canRedoPref = false,
    onUndoPref,
    onRedoPref,
    prefHistoryLabels = [],
    todayPlanSlots = [],
    onMarkSlotCooked,
  }) => {
    const vis = display.cooking;
    const multiTimer = useMultiKitchenTimers(false);
    const [localUnitSystem, setLocalUnitSystem] = useState<UnitSystem>('metric');
    const unitSystem: UnitSystem = unitSystemProp ?? localUnitSystem;
    const setUnitSystem = (next: UnitSystem) => {
      setLocalUnitSystem(next);
      onChangeUnitSystem?.(next);
    };

    const [activeSubTab, setActiveSubTab] = useState<VisibleCookingTab>(() =>
      normalizeTab(initialSubTab?.tab)
    );
    const [customModalOpen, setCustomModalOpen] = useState(() =>
      Boolean(initialSubTab?.openCustomModal)
    );
    const [customModalFocusUrl, setCustomModalFocusUrl] = useState(() =>
      Boolean(initialSubTab?.focusUrl)
    );
    const [editingCustomRecipe, setEditingCustomRecipe] = useState<RecipeCard | null>(null);
    const [detailRecipe, setDetailRecipe] = useState<RecipeCard | null>(null);
    const [detailSlot, setDetailSlot] = useState<PlannedMealSlot | null>(null);
    const [detailServings, setDetailServings] = useState<number>(2);
    const lastAppliedFocusNonceRef = useRef<number | null>(initialSubTab?.nonce ?? null);

    useEffect(() => {
      if (!initialSubTab || initialSubTab.nonce === lastAppliedFocusNonceRef.current) return;
      lastAppliedFocusNonceRef.current = initialSubTab.nonce;
      setActiveSubTab(normalizeTab(initialSubTab.tab));
      if (initialSubTab.openCustomModal) {
        setEditingCustomRecipe(null);
        setCustomModalFocusUrl(Boolean(initialSubTab.focusUrl));
        setCustomModalOpen(true);
      }
    }, [initialSubTab]);

    const [wish, setWish] = useState('');
    const [appliedWish, setAppliedWish] = useState('');
    const [showFilters, setShowFilters] = useState(false);
    const [maxMinutes, setMaxMinutes] = useState('');
    const [cuisineFilter, setCuisineFilter] = useState('Alle');
    const [spiceFilter, setSpiceFilter] = useState<'Alle' | SpiceLevel>('Alle');
    const [difficultyFilter, setDifficultyFilter] = useState<
      'Alle' | 'einfach' | 'mittel' | 'anspruchsvoll'
    >('Alle');
    const [onlyAvailableEquipment, setOnlyAvailableEquipment] = useState(false);
    const [prioritizeOpened, setPrioritizeOpened] = useState(true);
    const [browseMode, setBrowseMode] = useState<'all' | 'pantry'>('all');
    const [browseCategory, setBrowseCategory] = useState<CatalogBrowseCategory>('');
    const [dietFilter, setDietFilter] = useState<CatalogDietFilter>('all');
    const [quickFastOnly, setQuickFastOnly] = useState(false);
    const [ingredientInput, setIngredientInput] = useState('');
    const [appliedIngredient, setAppliedIngredient] = useState('');
    const [ingredientFocused, setIngredientFocused] = useState(false);
    const [showPrefHistory, setShowPrefHistory] = useState(false);
    const [recipeSort, setRecipeSort] = useState<RecipeSortKey>('score');
    const [recipeSortDir, setRecipeSortDir] = useState<SortDirection>('desc');
    const [historySort, setHistorySort] = useState<HistorySortKey>('cookedAt');
    const [historySortDir, setHistorySortDir] = useState<SortDirection>('desc');
    const [localVisibleCount, setLocalVisibleCount] = useState(CATALOG_PAGE_SIZE);
    const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
    const [remoteCatalog, setRemoteCatalog] = useState<{
      items: RecipeCard[];
      total: number;
      dbExists: boolean;
      loading: boolean;
      failed: boolean;
    }>({ items: [], total: 0, dbExists: false, loading: false, failed: false });
    const [remoteOffset, setRemoteOffset] = useState(0);

    // Zutat-Eingabe nach kurzer Tipp-Pause anwenden (funktioniert auch für Zutaten außerhalb des Vorrats).
    useEffect(() => {
      const next = ingredientInput.trim();
      if (next === appliedIngredient) return;
      const t = window.setTimeout(() => {
        setAppliedIngredient(next);
        setRemoteOffset(0);
      }, next ? 220 : 0);
      return () => window.clearTimeout(t);
    }, [ingredientInput, appliedIngredient]);

    useEffect(() => {
      if (!serverMode || browseMode !== 'all') return;
      let cancelled = false;
      setRemoteCatalog((prev) => ({
        ...prev,
        items: remoteOffset === 0 ? [] : prev.items,
        loading: true,
        failed: false,
      }));
      const maxMinNum = quickFastOnly
        ? 25
        : Number.parseInt(maxMinutes, 10) > 0
          ? Number.parseInt(maxMinutes, 10)
          : undefined;
      const backendDiet =
        dietFilter === 'vegan'
          ? 'vegan'
          : dietFilter === 'vegetarian'
            ? 'vegetar'
            : undefined;
      api
        .searchRecipeCatalog({
          q: appliedWish.trim() || undefined,
          ingredient: appliedIngredient.trim() || undefined,
          category: categoryToBackendParam(browseCategory),
          diet: backendDiet,
          maxMinutes: maxMinNum,
          onlyCanonical: true,
          sort: toBackendSortKey(recipeSort),
          sortDir: recipeSortDir,
          limit: CATALOG_PAGE_SIZE,
          offset: remoteOffset,
        })
        .then((res) => {
          if (cancelled) return;
          const mapped = (res.items ?? []).map(mapBackendCatalogRowToRecipeCard);
          setRemoteCatalog((prev) => {
            if (remoteOffset === 0) {
              return {
                items: mapped,
                total: res.total ?? mapped.length,
                dbExists: Boolean(res.dbExists),
                loading: false,
                failed: false,
              };
            }
            const seen = new Set(prev.items.map((r) => r.id));
            const merged = [...prev.items, ...mapped.filter((r) => !seen.has(r.id))];
            return {
              items: merged,
              total: res.total ?? merged.length,
              dbExists: Boolean(res.dbExists),
              loading: false,
              failed: false,
            };
          });
        })
        .catch(() => {
          if (cancelled) return;
          setRemoteCatalog((prev) => ({ ...prev, loading: false, failed: true }));
        });
      return () => {
        cancelled = true;
      };
    }, [
      serverMode,
      browseMode,
      appliedWish,
      appliedIngredient,
      browseCategory,
      dietFilter,
      quickFastOnly,
      maxMinutes,
      recipeSort,
      recipeSortDir,
      remoteOffset,
    ]);

    useEffect(() => {
      setLocalVisibleCount(CATALOG_PAGE_SIZE);
    }, [
      browseMode,
      browseCategory,
      dietFilter,
      quickFastOnly,
      appliedWish,
      appliedIngredient,
      maxMinutes,
      cuisineFilter,
      spiceFilter,
      difficultyFilter,
      onlyAvailableEquipment,
      recipeSort,
      recipeSortDir,
    ]);

    const [questionByRecipe, setQuestionByRecipe] = useState<Record<string, string>>({});
    const [answerByRecipe, setAnswerByRecipe] = useState<Record<string, string>>({});
    const [openOptOutKey, setOpenOptOutKey] = useState<string | null>(null);
    const [verifyByRecipe, setVerifyByRecipe] = useState<
      Record<string, { loading: boolean; hits?: RecipeVerifyHit[]; error?: string }>
    >({});
    const [expandedCardTools, setExpandedCardTools] = useState<Record<string, boolean>>({});
    const [addedShopKeys, setAddedShopKeys] = useState<Record<string, boolean>>({});
    const [servingsByKey, setServingsByKey] = useState<Record<string, number>>({});
    const [statusMsg, setStatusMsg] = useState('');
    const [rescueLoading, setRescueLoading] = useState(false);
    const [liveRecipes, setLiveRecipes] = useState<RecipeCard[] | null>(null);
    const [liveCombo, setLiveCombo] = useState<{ titles: string[]; note: string } | null>(null);

    useEffect(() => {
      if (!statusMsg) return;
      const t = window.setTimeout(() => setStatusMsg(''), 3800);
      return () => window.clearTimeout(t);
    }, [statusMsg]);

    const markShopKey = (key: string) => {
      setAddedShopKeys((prev) => ({ ...prev, [key]: true }));
      window.setTimeout(() => {
        setAddedShopKeys((prev) => ({ ...prev, [key]: false }));
      }, 1600);
    };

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
      const withoutExclusions = rankRescueRecipes(
        RECIPE_CATALOG,
        inventory,
        diet,
        [],
        appliedWish,
        todayIso,
        {
          preferredFoods,
          cuisines,
          cookingStyles,
          preferredSpice: spiceLevel,
          prioritizeOpened,
        }
      );
      const withExclusions = rankRescueRecipes(
        RECIPE_CATALOG,
        inventory,
        diet,
        excludedRules,
        appliedWish,
        todayIso,
        {
          preferredFoods,
          cuisines,
          cookingStyles,
          preferredSpice: spiceLevel,
          prioritizeOpened,
        }
      );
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
        setStatusMsg(`„${clean}“ für 7 Tage ausgeblendet.`);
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
          [recipe.id]: {
            loading: false,
            error: 'Lokale Rezeptsuche derzeit nicht erreichbar.',
          },
        }));
      }
    }

    const cuisineChoices = useMemo(
      () =>
        Array.from(new Set(baseRanked.map((r) => r.recipe.cuisine).filter(Boolean))).sort((a, b) =>
          a.localeCompare(b, 'de')
        ),
      [baseRanked]
    );

    // Vorrats-Zutaten für Autofill-Vorschläge (offene/bald ablaufende Artikel zuerst).
    const pantrySuggestions = useMemo(() => {
      const seen = new Set<string>();
      const urgentCutoff = addDaysIso(4, new Date(`${todayIso}T12:00:00Z`));
      const sorted = [...inventory].sort((a, b) => {
        const aOpen = (a.stock?.openUnits?.length ?? 0) > 0;
        const bOpen = (b.stock?.openUnits?.length ?? 0) > 0;
        const aScore = (aOpen ? 2 : 0) + (a.expiresAt && a.expiresAt <= urgentCutoff ? 1 : 0);
        const bScore = (bOpen ? 2 : 0) + (b.expiresAt && b.expiresAt <= urgentCutoff ? 1 : 0);
        return bScore - aScore || a.name.localeCompare(b.name, 'de');
      });
      const out: Array<{ label: string; isUrgent: boolean }> = [];
      for (const item of sorted) {
        const clean = (stripQuantityPrefix(item.name) || item.name).trim();
        const key = clean.toLowerCase();
        if (!clean || clean.length < 2 || seen.has(key)) continue;
        seen.add(key);
        const isOpen = (item.stock?.openUnits?.length ?? 0) > 0;
        out.push({
          label: clean,
          isUrgent: Boolean(isOpen || (item.expiresAt && item.expiresAt <= urgentCutoff)),
        });
      }
      return out;
    }, [inventory, todayIso]);

    const filteredPantryChips = useMemo(() => {
      const q = ingredientInput.trim().toLowerCase();
      if (!q) return pantrySuggestions.slice(0, 8);
      return pantrySuggestions
        .filter((s) => s.label.toLowerCase().includes(q) && s.label.toLowerCase() !== q)
        .slice(0, 6);
    }, [pantrySuggestions, ingredientInput]);

    const appliedIngredientInPantry = useMemo(() => {
      const q = appliedIngredient.trim().toLowerCase();
      if (!q) return false;
      return inventory.some((item) => item.name.toLowerCase().includes(q));
    }, [inventory, appliedIngredient]);

    const activeFilterCount =
      Number(Boolean(maxMinutes)) +
      Number(cuisineFilter !== 'Alle') +
      Number(spiceFilter !== 'Alle') +
      Number(difficultyFilter !== 'Alle') +
      Number(onlyAvailableEquipment);

    const hasRemoteCatalogDb =
      browseMode === 'all' && serverMode && remoteCatalog.dbExists && !remoteCatalog.failed;

    const { ranked, usingRemoteItems, usingCuratedFallback, totalAvailableCount } = useMemo(() => {
      const maxMin = quickFastOnly ? 25 : Number.parseInt(maxMinutes, 10);

      const excludeSweets =
        hasActiveSweetExclusion(activeExclusions) && browseCategory !== 'dessert';

      const isAllowedByExclusions = (recipe: RecipeCard) => {
        if (activeExclusions.length === 0) return true;
        if (excludeSweets && isSweetRecipe(recipe)) return false;
        const texts = [
          recipe.title,
          ...recipe.ingredients.map((i) => i.name),
          ...recipe.usedIngredients,
          ...recipe.missingIngredients,
          ...(recipe.tags ?? []),
        ];
        return findMatchingExclusions(texts, activeExclusions, todayIso).length === 0;
      };

      const matchesClientOnlyFilters = (recipe: RecipeCard) => {
        if (recipe.requiresMultiDayPrep) return false;
        if (!isAllowedByExclusions(recipe)) return false;
        if (Number.isFinite(maxMin) && maxMin > 0 && recipe.prepMinutes > maxMin) return false;
        if (cuisineFilter !== 'Alle' && recipe.cuisine !== cuisineFilter) return false;
        if (spiceFilter !== 'Alle' && (recipe.spiceLevel ?? 'mild') !== spiceFilter) return false;
        if (difficultyFilter !== 'Alle' && (recipe.difficulty ?? 'einfach') !== difficultyFilter) {
          return false;
        }
        if (onlyAvailableEquipment && equipment) {
          const missingEq = recipe.requiredEquipment.some((eq) => !equipment[eq]);
          if (missingEq) return false;
        }
        return true;
      };

      const hasClientOnlyFilter =
        activeExclusions.length > 0 ||
        Boolean(browseCategory) ||
        cuisineFilter !== 'Alle' ||
        spiceFilter !== 'Alle' ||
        difficultyFilter !== 'Alle' ||
        onlyAvailableEquipment;

      // Backend SQL filters category, diet (incl. variant_tags), ingredient, search query, and maxMinutes.
      // Guard category on the client too (handles stale DB rows before re-indexing) and apply active exclusions.
      const hasMoreServerRows = remoteCatalog.items.length < remoteCatalog.total;
      if (hasRemoteCatalogDb && remoteCatalog.items.length > 0) {
        const remoteFiltered = remoteCatalog.items
          .filter(
            (recipe) =>
              (!browseCategory || matchesCatalogCategory(recipe, browseCategory)) &&
              matchesClientOnlyFilters(recipe)
          )
          .map((recipe, idx) => ({
            recipe,
            urgentHits: recipe.usedIngredients.slice(0, 3),
            openHits: [] as string[],
            score: Math.max(0, remoteCatalog.items.length - idx),
          }));

        if (remoteFiltered.length > 0 || hasMoreServerRows) {
          const sortedRemote =
            recipeSort === 'title' ||
            recipeSort === 'prep_time' ||
            recipeSort === 'ingredients' ||
            recipeSort === 'quality' ||
            recipeSort === 'score'
              ? remoteFiltered
              : [...remoteFiltered].sort((a, b) => {
                  const factor = recipeSortDir === 'asc' ? 1 : -1;
                  let cmp = 0;
                  switch (recipeSort) {
                    case 'missing':
                      cmp = a.recipe.missingIngredients.length - b.recipe.missingIngredients.length;
                      break;
                    case 'cost':
                      cmp = a.recipe.estimatedExtraCostEur - b.recipe.estimatedExtraCostEur;
                      break;
                    case 'servings':
                      cmp = a.recipe.servings - b.recipe.servings;
                      break;
                    case 'spice':
                      cmp =
                        SPICE_RANK[a.recipe.spiceLevel ?? 'mild'] -
                        SPICE_RANK[b.recipe.spiceLevel ?? 'mild'];
                      break;
                    default:
                      cmp = a.score - b.score;
                      break;
                  }
                  return cmp * factor || a.recipe.title.localeCompare(b.recipe.title, 'de');
                });
          const prunedSome = remoteFiltered.length < remoteCatalog.items.length;
          return {
            ranked: sortedRemote,
            usingRemoteItems: true,
            usingCuratedFallback: false,
            totalAvailableCount:
              hasMoreServerRows
                ? remoteCatalog.total
                : hasClientOnlyFilter && prunedSome
                  ? sortedRemote.length
                  : remoteCatalog.total,
          };
        }
      }

      const fallbackFromEmptyRemote =
        hasRemoteCatalogDb && !remoteCatalog.loading && browseMode === 'all';

      const sourceEntries =
        browseMode === 'all'
          ? RECIPE_CATALOG.filter((recipe) => {
              if (appliedWish.trim()) {
                const q = appliedWish.trim().toLowerCase();
                const hay = [
                  recipe.title,
                  recipe.cuisine,
                  recipe.summary,
                  ...(recipe.tags ?? []),
                  ...recipe.ingredients.map((i) => i.name),
                ]
                  .join(' ')
                  .toLowerCase();
                if (!hay.includes(q)) return false;
              }
              return matchesCatalogCategory(recipe, browseCategory);
            }).map((recipe, idx) => {
              const pantryHit = baseRanked.find((b) => b.recipe.id === recipe.id);
              return (
                pantryHit ?? {
                  recipe,
                  urgentHits: [],
                  openHits: [],
                  score: Math.max(0, RECIPE_CATALOG.length - idx),
                }
              );
            })
          : baseRanked;

      const filtered = sourceEntries.filter(({ recipe }) => {
        if (!matchesCatalogCategory(recipe, browseCategory)) return false;
        if (!matchesCatalogDiet(recipe, dietFilter)) return false;
        if (appliedIngredient.trim() && !matchesCatalogIngredient(recipe, appliedIngredient)) {
          return false;
        }
        return matchesClientOnlyFilters(recipe);
      });

      const factor = recipeSortDir === 'asc' ? 1 : -1;
      const sorted = [...filtered].sort((a, b) => {
        let cmp = 0;
        switch (recipeSort) {
          case 'ingredients':
            cmp = a.recipe.ingredients.length - b.recipe.ingredients.length;
            break;
          case 'quality':
            cmp = extractRecipeQualityScore(a.recipe) - extractRecipeQualityScore(b.recipe);
            break;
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
            cmp =
              SPICE_RANK[a.recipe.spiceLevel ?? 'mild'] -
              SPICE_RANK[b.recipe.spiceLevel ?? 'mild'];
            break;
          case 'score':
          default:
            cmp = a.score - b.score;
            break;
        }
        return cmp * factor || a.recipe.title.localeCompare(b.recipe.title, 'de');
      });

      return {
        ranked: sorted,
        usingRemoteItems: false,
        usingCuratedFallback: fallbackFromEmptyRemote,
        totalAvailableCount: sorted.length,
      };
    }, [
      baseRanked,
      activeExclusions,
      todayIso,
      browseMode,
      browseCategory,
      dietFilter,
      quickFastOnly,
      appliedWish,
      appliedIngredient,
      hasRemoteCatalogDb,
      remoteCatalog.items,
      remoteCatalog.total,
      remoteCatalog.loading,
      maxMinutes,
      cuisineFilter,
      spiceFilter,
      difficultyFilter,
      onlyAvailableEquipment,
      equipment,
      recipeSort,
      recipeSortDir,
    ]);

    const visibleRanked = useMemo(
      () => (usingRemoteItems ? ranked : ranked.slice(0, localVisibleCount)),
      [usingRemoteItems, ranked, localVisibleCount]
    );

    const hasMoreToLoad = usingRemoteItems
      ? remoteCatalog.items.length < remoteCatalog.total
      : visibleRanked.length < ranked.length;

    const autoFillPagesRef = useRef<{ sig: string; count: number }>({ sig: '', count: 0 });
    const remoteFilterSig = [
      browseMode,
      browseCategory,
      dietFilter,
      quickFastOnly ? '1' : '0',
      appliedWish,
      appliedIngredient,
      maxMinutes,
      cuisineFilter,
      spiceFilter,
      difficultyFilter,
      onlyAvailableEquipment ? '1' : '0',
      activeExclusions.map((e) => e.id).join(','),
      recipeSort,
      recipeSortDir,
    ].join('|');

    // Wenn Client-Filter (z. B. Süßigkeiten/Koriander) eine Server-Seite stark ausdünnen,
    // automatisch bis zu 5 Folgeseiten nachladen, damit Tag-Ansichten voll befüllt werden.
    useEffect(() => {
      if (autoFillPagesRef.current.sig !== remoteFilterSig) {
        autoFillPagesRef.current = { sig: remoteFilterSig, count: 0 };
      }
      if (activeSubTab !== 'catalog' || !usingRemoteItems || !hasMoreToLoad) return;
      if (remoteCatalog.loading || remoteCatalog.failed || remoteCatalog.items.length === 0) return;
      if (remoteCatalog.items.length < remoteOffset + CATALOG_PAGE_SIZE) return;
      if (visibleRanked.length >= CATALOG_PAGE_SIZE) return;
      if (autoFillPagesRef.current.count >= 5) return;
      autoFillPagesRef.current.count += 1;
      setRemoteOffset((o) => o + CATALOG_PAGE_SIZE);
    }, [
      activeSubTab,
      usingRemoteItems,
      hasMoreToLoad,
      remoteCatalog.loading,
      remoteCatalog.failed,
      remoteCatalog.items.length,
      remoteOffset,
      visibleRanked.length,
      remoteFilterSig,
    ]);

    // Lazy Loading beim Scrollen über IntersectionObserver (Button bleibt als Fallback).
    useEffect(() => {
      if (activeSubTab !== 'catalog' || !hasMoreToLoad) return;
      const node = loadMoreSentinelRef.current;
      if (!node || typeof IntersectionObserver === 'undefined') return;
      const observer = new IntersectionObserver(
        (entries) => {
          if (!entries.some((e) => e.isIntersecting)) return;
          if (usingRemoteItems) {
            if (!remoteCatalog.loading) {
              setRemoteOffset((o) => o + CATALOG_PAGE_SIZE);
            }
          } else {
            setLocalVisibleCount((c) => c + CATALOG_PAGE_SIZE);
          }
        },
        { rootMargin: '240px' }
      );
      observer.observe(node);
      return () => observer.disconnect();
    }, [activeSubTab, hasMoreToLoad, usingRemoteItems, remoteCatalog.loading, visibleRanked.length, remoteCatalog.items.length]);

    const resetAllCatalogFilters = () => {
      setWish('');
      setAppliedWish('');
      setLiveRecipes(null);
      setIngredientInput('');
      setAppliedIngredient('');
      setBrowseCategory('');
      setDietFilter('all');
      setQuickFastOnly(false);
      setMaxMinutes('');
      setCuisineFilter('Alle');
      setSpiceFilter('Alle');
      setDifficultyFilter('Alle');
      setOnlyAvailableEquipment(false);
      setRemoteOffset(0);
    };

    const emptyFilterReasons = useMemo(() => {
      const reasons: string[] = [];
      if (appliedWish.trim()) reasons.push(`Suchbegriff „${appliedWish.trim()}“`);
      if (appliedIngredient.trim()) {
        reasons.push(
          `Zutat „${appliedIngredient.trim()}“${appliedIngredientInPantry ? ' (im Vorrat)' : ' (nicht im Vorrat)'}`
        );
      }
      if (browseCategory) {
        const label =
          CATALOG_BROWSE_CATEGORIES.find((c) => c.key === browseCategory)?.label ?? browseCategory;
        reasons.push(`Kategorie „${label}“`);
      }
      if (dietFilter === 'vegetarian') reasons.push('Ernährung „Vegetarisch (inkl. Vegan)“');
      if (dietFilter === 'vegan') reasons.push('Ernährung „Vegan“');
      if (quickFastOnly) reasons.push('Schnell (≤ 25 Min.)');
      else if (maxMinutes) reasons.push(`Max. ${maxMinutes} Min.`);
      if (cuisineFilter !== 'Alle') reasons.push(`Küche „${cuisineFilter}“`);
      if (spiceFilter !== 'Alle') reasons.push(`Schärfe „${spiceFilter}“`);
      if (difficultyFilter !== 'Alle') reasons.push(`Schwierigkeit „${difficultyFilter}“`);
      if (onlyAvailableEquipment) reasons.push('Nur vorhandene Ausstattung');
      if (hiddenByExclusions > 0) {
        reasons.push(`${hiddenByExclusions} Rezepte durch deine Ausschlüsse ausgeblendet`);
      }
      return reasons;
    }, [
      appliedWish,
      appliedIngredient,
      appliedIngredientInPantry,
      browseCategory,
      dietFilter,
      quickFastOnly,
      maxMinutes,
      cuisineFilter,
      spiceFilter,
      difficultyFilter,
      onlyAvailableEquipment,
      hiddenByExclusions,
    ]);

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

    const handleSaveFavoriteToCustom = async (recipe: RecipeCard) => {
      if (!onSaveCustomRecipe) return;
      if (isRecipeSavedInCustom(recipe, customRecipes)) {
        setStatusMsg(`„${recipe.title}“ ist bereits in „Eigene Rezepte“.`);
        return;
      }
      await onSaveCustomRecipe(
        {
          ...recipe,
          id: `custom-fav-${Date.now()}`,
          isCustom: true,
        },
        false
      );
      onLikeDish?.(recipe.title, recipe.cuisine);
      setStatusMsg(`„${recipe.title}“ in „Eigene Rezepte“ gemerkt.`);
    };

    return (
      <div className="space-y-5 sk-enter">
        {/* Clean single header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
              Kochen &amp; Rezepte
            </h1>
            <p className="mt-1 text-sm text-[#CFC1CB]">
              Rezepte entdecken, für den Wochenplan merken oder in Ruhe nachschlagen ·{' '}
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
                  Neues Rezept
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
                  Link importieren
                </button>
              </>
            )}
            <div
              className="inline-flex items-center gap-0.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 p-0.5 text-[11px]"
              role="group"
              aria-label="Einheitensystem"
            >
              <button
                type="button"
                aria-pressed={unitSystem === 'metric'}
                onClick={() => setUnitSystem('metric')}
                className={`h-8 px-2 rounded-md font-medium cursor-pointer ${
                  unitSystem === 'metric'
                    ? 'bg-[#6D214F] text-[#F5EFF3]'
                    : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                }`}
              >
                g / ml
              </button>
              <button
                type="button"
                aria-pressed={unitSystem === 'imperial'}
                onClick={() => setUnitSystem('imperial')}
                className={`h-8 px-2 rounded-md font-medium cursor-pointer ${
                  unitSystem === 'imperial'
                    ? 'bg-[#6D214F] text-[#F5EFF3]'
                    : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                }`}
              >
                oz / cup
              </button>
            </div>
            {(onUndoPref || onRedoPref) && (
              <div className="relative inline-flex items-center rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 p-0.5">
                <button
                  type="button"
                  onClick={onUndoPref}
                  disabled={!canUndoPref}
                  aria-label="Letzte Rezept-/Vorlieben-Änderung rückgängig machen"
                  title="Rückgängig"
                  className="h-8 w-8 rounded-md inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3] hover:bg-[#1D1620] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onRedoPref}
                  disabled={!canRedoPref}
                  aria-label="Änderung wiederholen"
                  title="Wiederholen"
                  className="h-8 w-8 rounded-md inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3] hover:bg-[#1D1620] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
                {prefHistoryLabels.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowPrefHistory((v) => !v)}
                    aria-expanded={showPrefHistory}
                    aria-label="Änderungsverlauf anzeigen"
                    title="Änderungsverlauf"
                    className="h-8 px-2 rounded-md inline-flex items-center gap-1 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] hover:bg-[#1D1620] cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    <span className="tabular-nums">{prefHistoryLabels.length}</span>
                  </button>
                )}
                {showPrefHistory && prefHistoryLabels.length > 0 && (
                  <div className="absolute right-0 top-10 z-30 w-64 rounded-xl bg-[#1A131E] border border-[#F5EFF3]/15 shadow-2xl p-2.5 space-y-1.5">
                    <p className="text-[11px] font-semibold text-[#A896A3] px-1">
                      Letzte Änderungen
                    </p>
                    <ul className="max-h-48 overflow-y-auto space-y-1 text-xs text-[#CFC1CB]">
                      {prefHistoryLabels.slice(0, 12).map((lbl, i) => (
                        <li key={i} className="px-1.5 py-1 rounded bg-[#241B28]/70 truncate">
                          {lbl}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
            {onChangeDisplay && (
              <DisplayOptionsMenu
                section="cooking"
                display={display}
                onChangeDisplay={onChangeDisplay}
              />
            )}
          </div>
        </div>

        {/* Single Undo OR Status message (never both) */}
        {lastCookUndoLabel && onUndoLastCook ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#2A1B29] border border-[#C94B82]/45 px-4 py-2.5 text-xs text-[#F5EFF3]"
          >
            <span>
              „<strong className="font-semibold">{lastCookUndoLabel}</strong>“ als gekocht
              gespeichert &amp; aus dem Vorrat abgezogen.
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
        ) : statusMsg ? (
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
        ) : null}

        {/* Calm multi-timer bar (with + Eigener Timer) */}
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
        />

        {/* Today's planned meals — definitive Desktop Kochen entrypoint */}
        {todayPlanSlots.length > 0 && (
          <section
            aria-label="Heute geplant zum Kochen"
            className="rounded-xl bg-[#211622] border border-[#DE6B9C]/35 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ChefHat className="w-4 h-4 text-[#DE6B9C] shrink-0" />
                <h2 className="text-sm font-semibold text-[#F5EFF3]">
                  Heute geplant ({todayPlanSlots.length})
                </h2>
              </div>
              {onOpenPlannerTab && (
                <button
                  type="button"
                  onClick={onOpenPlannerTab}
                  className="text-xs font-medium text-[#DE6B9C] hover:text-[#f08ab5] cursor-pointer"
                >
                  Tagesplan →
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {todayPlanSlots.map((slot) => {
                const isEaten = slot.consumptionStatus === 'eaten';
                const isSkipped = slot.consumptionStatus === 'skipped';
                const necessary = (slot.ingredientDetails ?? []).filter((d) => d.necessary);
                const missingCount = necessary.filter(
                  (d) => d.status === 'fehlt' || d.alreadyInWeekShopping
                ).length;
                const readyCount = Math.max(0, necessary.length - missingCount);
                return (
                  <article
                    key={slot.id}
                    className={`rounded-xl bg-[#16101A] border p-3 flex flex-col justify-between gap-2.5 sk-card-lift ${
                      isEaten
                        ? 'border-[#6EC494]/35 opacity-80'
                        : 'border-[#F5EFF3]/10 hover:border-[#DE6B9C]/50'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-[11px] text-[#DE6B9C] font-medium tabular-nums truncate">
                        {slot.time ? `${slot.time} · ${slot.label}` : slot.label}
                        {slot.prepTime ? ` · ${slot.prepTime}` : ''}
                        {slot.servings ? ` · ${slot.servings} P.` : ''}
                      </p>
                      <h3
                        className={`text-sm font-semibold leading-snug line-clamp-2 ${
                          isEaten || isSkipped ? 'text-[#A896A3] line-through' : 'text-[#F5EFF3]'
                        }`}
                      >
                        {slot.title}
                      </h3>
                      {!isEaten && !isSkipped && necessary.length > 0 && (
                        <p
                          className={`text-[11px] ${
                            missingCount === 0 ? 'text-[#6EC494]' : 'text-[#E4B45C]'
                          }`}
                        >
                          {missingCount === 0
                            ? `Alle Zutaten da (${readyCount}/${necessary.length})`
                            : `${readyCount}/${necessary.length} da · ${missingCount} fehlt`}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isEaten ? (
                        <span className="h-8 px-2.5 rounded-lg bg-[#6EC494]/12 border border-[#6EC494]/35 text-xs font-medium text-[#8CE0B0] inline-flex items-center gap-1 sk-pop">
                          <Check className="w-3.5 h-3.5" />
                          Gekocht
                        </span>
                      ) : isSkipped ? (
                        <span className="text-[11px] text-[#A896A3]">Übersprungen</span>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setDetailSlot(slot);
                              setDetailRecipe(slotToRecipeCard(slot));
                              setDetailServings(Math.max(1, slot.servings || 1));
                            }}
                            className="h-8 px-3 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer sk-press"
                          >
                            <ChefHat className="w-3.5 h-3.5" />
                            Kochen starten
                          </button>
                          {onMarkSlotCooked && (
                            <button
                              type="button"
                              onClick={() => onMarkSlotCooked(slot, Math.max(1, slot.servings || 1))}
                              className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#6EC494]/55 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1 cursor-pointer sk-press"
                            >
                              <Check className="w-3.5 h-3.5 text-[#6EC494]" />
                              Gekocht
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* Quiet bridge hint when user has reserved recipes for Wochenplan */}
        {reservedRecipes.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#241B28]/80 border border-[#DE6B9C]/30 px-3.5 py-2 text-xs text-[#CFC1CB]">
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <Bookmark className="w-3.5 h-3.5 text-[#DE6B9C] shrink-0" />
              <span>
                <strong className="text-[#F5EFF3] tabular-nums">
                  {reservedRecipes.length}{' '}
                  {reservedRecipes.length === 1 ? 'Rezept' : 'Rezepte'} vorgemerkt
                </strong>{' '}
                für den nächsten Wochenplan (Einkauf &amp; Resteverwertung passieren automatisch dort).
              </span>
            </span>
            {onOpenPlannerTab && (
              <button
                type="button"
                onClick={onOpenPlannerTab}
                className="text-xs font-medium text-[#DE6B9C] hover:underline cursor-pointer shrink-0"
              >
                Zum Wochenplan →
              </button>
            )}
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

        {/* 3 lean desktop tabs (NO fullscreen cook mode, NO duplicate Einkauf planen tab) */}
        <SubTabBar<VisibleCookingTab>
          ariaLabel="Kochen Unterbereiche"
          active={activeSubTab}
          onChange={setActiveSubTab}
          items={[
            {
              key: 'catalog',
              label: 'Katalog',
              icon: <Flame className="w-3.5 h-3.5" />,
              badge: totalAvailableCount,
            },
            {
              key: 'custom',
              label: 'Eigene Rezepte',
              icon: <BookOpen className="w-3.5 h-3.5" />,
              badge: customRecipes.length,
            },
            {
              key: 'history',
              label: 'Kochhistorie',
              icon: <History className="w-3.5 h-3.5" />,
              badge: cookedRecipes.length,
            },
          ]}
        />

        {/* TAB 1: Katalog */}
        {activeSubTab === 'catalog' && (
          <section className="space-y-4" aria-label="Rezept-Katalog">
            <div className="flex flex-wrap items-center gap-2">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setAppliedWish(wish);
                  if (onGenerateRescueLive) {
                    setRescueLoading(true);
                    setStatusMsg('Suche passende Rezepte …');
                    try {
                      const res = await onGenerateRescueLive(wish);
                      setLiveRecipes(res.recipes);
                      setLiveCombo(
                        res.twoMealCombo.length >= 2
                          ? { titles: res.twoMealCombo, note: res.comboExplanation }
                          : null
                      );
                      setStatusMsg(`${res.recipes.length} Rezeptideen geladen.`);
                    } catch (err) {
                      setStatusMsg(
                        err instanceof Error ? err.message : 'Rezeptvorschläge fehlgeschlagen.'
                      );
                    } finally {
                      setRescueLoading(false);
                    }
                    return;
                  }
                  onRunRescueNotice();
                }}
                className="flex flex-wrap flex-1 min-w-[260px] gap-2"
              >
                <label htmlFor="catalog-wish" className="sr-only">
                  Suche oder Wunsch im Rezept-Katalog
                </label>
                <input
                  id="catalog-wish"
                  type="text"
                  value={wish}
                  onChange={(e) => {
                    setWish(e.target.value);
                    if (!e.target.value.trim()) {
                      setAppliedWish('');
                      setLiveRecipes(null);
                    }
                  }}
                  placeholder="Suche oder Wunsch (z. B. Pasta, Wok, Backen, unter 20 Min.) …"
                  className="flex-1 min-w-[200px] h-10 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
                />
                <button
                  type="submit"
                  disabled={rescueLoading}
                  className="h-10 px-4 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-sm font-semibold text-[#F5EFF3] cursor-pointer"
                >
                  {rescueLoading ? 'Suche …' : onGenerateRescueLive ? 'Lokal suchen' : 'Suchen'}
                </button>
              </form>

              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                aria-expanded={showFilters}
                className={`h-10 px-3 inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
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
                  setRemoteOffset(0);
                }}
                onToggleDirection={() => {
                  setRecipeSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                  setRemoteOffset(0);
                }}
                size="md"
              />
            </div>

            {/* Proper Recipe Browser Mode + Category Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <div className="inline-flex items-center rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 p-0.5 text-xs">
                <button
                  type="button"
                  aria-pressed={browseMode === 'all'}
                  onClick={() => {
                    setBrowseMode('all');
                    setRemoteOffset(0);
                  }}
                  className={`h-8 px-3 rounded-md font-medium cursor-pointer transition-colors ${
                    browseMode === 'all'
                      ? 'bg-[#6D214F] text-[#F5EFF3]'
                      : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  Alle Rezepte
                </button>
                <button
                  type="button"
                  aria-pressed={browseMode === 'pantry'}
                  onClick={() => setBrowseMode('pantry')}
                  className={`h-8 px-3 rounded-md font-medium cursor-pointer transition-colors ${
                    browseMode === 'pantry'
                      ? 'bg-[#6D214F] text-[#F5EFF3]'
                      : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  Passt zum Vorrat
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {browseMode === 'all' &&
                  CATALOG_BROWSE_CATEGORIES.map((cat) => (
                    <button
                      key={cat.key || 'all'}
                      type="button"
                      aria-pressed={browseCategory === cat.key}
                      onClick={() => {
                        setBrowseCategory(cat.key);
                        setRemoteOffset(0);
                      }}
                      className={`h-8 px-2.5 rounded-lg border cursor-pointer transition-colors ${
                        browseCategory === cat.key
                          ? 'bg-[#2A1B29] border-[#DE6B9C] text-[#F5EFF3] font-medium'
                          : 'bg-[#1D1620] border-[#F5EFF3]/10 text-[#CFC1CB] hover:border-[#F5EFF3]/25'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                <button
                  type="button"
                  aria-pressed={dietFilter === 'vegetarian'}
                  onClick={() => {
                    setDietFilter((d) => (d === 'vegetarian' ? 'all' : 'vegetarian'));
                    setRemoteOffset(0);
                  }}
                  className={`h-8 px-2.5 rounded-lg border cursor-pointer transition-colors ${
                    dietFilter === 'vegetarian'
                      ? 'bg-[#6EC494]/20 border-[#6EC494]/60 text-[#8DD8AE] font-medium'
                      : 'bg-[#1D1620] border-[#F5EFF3]/10 text-[#CFC1CB] hover:border-[#6EC494]/40'
                  }`}
                  title="Zeigt vegetarische und vegane Rezepte"
                >
                  Vegetarisch
                </button>
                <button
                  type="button"
                  aria-pressed={dietFilter === 'vegan'}
                  onClick={() => {
                    setDietFilter((d) => (d === 'vegan' ? 'all' : 'vegan'));
                    setRemoteOffset(0);
                  }}
                  className={`h-8 px-2.5 rounded-lg border cursor-pointer transition-colors ${
                    dietFilter === 'vegan'
                      ? 'bg-[#4ADE80]/20 border-[#4ADE80]/60 text-[#A7F3D0] font-medium'
                      : 'bg-[#1D1620] border-[#F5EFF3]/10 text-[#CFC1CB] hover:border-[#4ADE80]/40'
                  }`}
                  title="Zeigt ausschließlich rein pflanzliche Rezepte"
                >
                  Vegan
                </button>
                <button
                  type="button"
                  aria-pressed={quickFastOnly}
                  onClick={() => {
                    setQuickFastOnly((v) => !v);
                    setRemoteOffset(0);
                  }}
                  className={`h-8 px-2.5 rounded-lg border cursor-pointer transition-colors ${
                    quickFastOnly
                      ? 'bg-[#7DD3FC]/15 border-[#7DD3FC]/55 text-[#7DD3FC] font-medium'
                      : 'bg-[#1D1620] border-[#F5EFF3]/10 text-[#CFC1CB] hover:border-[#7DD3FC]/40'
                  }`}
                >
                  ≤ 25 Min.
                </button>
              </div>
            </div>

            {/* Zutat-Suche mit Vorrats-Autofill (funktioniert auch für nicht vorrätige Zutaten) */}
            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-3.5 h-3.5 text-[#A896A3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <label htmlFor="catalog-ingredient-input" className="sr-only">
                    Nach bestimmter Zutat filtern
                  </label>
                  <input
                    id="catalog-ingredient-input"
                    type="text"
                    list="catalog-pantry-datalist"
                    value={ingredientInput}
                    onFocus={() => setIngredientFocused(true)}
                    onBlur={() => {
                      window.setTimeout(() => setIngredientFocused(false), 160);
                    }}
                    onChange={(e) => setIngredientInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        setAppliedIngredient(ingredientInput.trim());
                        setRemoteOffset(0);
                      }
                    }}
                    placeholder="Zutat finden (z. B. Kichererbsen, Schmand, Dinkelmehl — auch ohne Vorrat) …"
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 pl-8 pr-8 text-xs text-[#F5EFF3] placeholder:text-[#A896A3]"
                  />
                  {ingredientInput && (
                    <button
                      type="button"
                      aria-label="Zutat löschen"
                      onClick={() => {
                        setIngredientInput('');
                        setAppliedIngredient('');
                        setRemoteOffset(0);
                      }}
                      className="w-6 h-6 rounded-md text-[#A896A3] hover:text-[#F5EFF3] inline-flex items-center justify-center absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <datalist id="catalog-pantry-datalist">
                    {pantrySuggestions.map((s) => (
                      <option key={s.label} value={s.label} />
                    ))}
                  </datalist>
                </div>

                {appliedIngredient.trim() && (
                  <span
                    className={`h-8 px-2.5 inline-flex items-center rounded-lg border text-[11px] font-medium ${
                      appliedIngredientInPantry
                        ? 'bg-[#6EC494]/15 border-[#6EC494]/40 text-[#8DD8AE]'
                        : 'bg-[#7DD3FC]/10 border-[#7DD3FC]/35 text-[#BAE6FD]'
                    }`}
                  >
                    {appliedIngredientInPantry
                      ? `Aus deinem Vorrat: ${appliedIngredient}`
                      : `Nicht im Vorrat — zeige Rezepte mit „${appliedIngredient}“`}
                  </span>
                )}
              </div>

              {(ingredientFocused || !appliedIngredient) && filteredPantryChips.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-[#A896A3] mr-0.5">Aus Vorrat übernehmen:</span>
                  {filteredPantryChips.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setIngredientInput(chip.label);
                        setAppliedIngredient(chip.label);
                        setRemoteOffset(0);
                        setIngredientFocused(false);
                      }}
                      className={`px-2 py-0.5 rounded-md border cursor-pointer transition-colors ${
                        chip.isUrgent
                          ? 'bg-[#F59E0B]/15 border-[#F59E0B]/40 text-[#FCD34D] hover:bg-[#F59E0B]/25'
                          : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:border-[#DE6B9C]/50 hover:text-[#F5EFF3]'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {usingCuratedFallback && ranked.length > 0 && (
              <p className="rounded-lg bg-[#241B28] border border-[#7DD3FC]/30 px-3 py-2 text-xs text-[#CFC1CB]">
                <span className="text-[#BAE6FD] font-medium">Hinweis:</span> Im lokalen
                Server-Katalog gab es 0 Treffer für diese Filter — zeige{' '}
                <strong className="text-[#F5EFF3] tabular-nums">{ranked.length}</strong> passende
                Rezepte aus dem kuratierten Basis-Katalog.
              </p>
            )}

            {browseMode === 'all' && serverMode && remoteCatalog.loading && remoteOffset === 0 && (
              <p className="text-xs text-[#A896A3] inline-flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#DE6B9C]" />
                Lade Rezepte aus deinem lokalen Katalog …
              </p>
            )}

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
                      setDifficultyFilter(
                        e.target.value as 'Alle' | 'einfach' | 'mittel' | 'anspruchsvoll'
                      )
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
                <span className="text-[#F5EFF3] font-medium">Kombi-Tipp:</span>{' '}
                {liveCombo
                  ? `${liveCombo.titles.join(' + ')}${liveCombo.note ? ` — ${liveCombo.note}` : ''}`
                  : `${ranked[0].recipe.title} + ${ranked[1].recipe.title} — passt optimal zu deinen aktuellen Vorräten.`}
              </p>
            )}

            {ranked.length === 0 ? (
              <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 sm:p-8 text-center space-y-3">
                <p className="text-sm font-medium text-[#F5EFF3]">
                  Keine passenden Rezepte für diese Filter gefunden.
                </p>
                {emptyFilterReasons.length > 0 ? (
                  <p className="text-xs text-[#A896A3] max-w-xl mx-auto">
                    Aktive Einschränkungen: {emptyFilterReasons.join(' · ')}
                  </p>
                ) : (
                  <p className="text-xs text-[#A896A3] max-w-xl mx-auto">
                    Probiere einen allgemeineren Suchbegriff oder wähle „Alle Rezepte“.
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={resetAllCatalogFilters}
                    className="h-9 px-3.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] cursor-pointer"
                  >
                    Alle Filter zurücksetzen
                  </button>
                  {appliedIngredient.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        setIngredientInput('');
                        setAppliedIngredient('');
                        setRemoteOffset(0);
                      }}
                      className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#DE6B9C]/60 text-xs text-[#F5EFF3] cursor-pointer"
                    >
                      Zutat „{appliedIngredient}“ löschen
                    </button>
                  )}
                  {browseCategory && (
                    <button
                      type="button"
                      onClick={() => {
                        setBrowseCategory('');
                        setRemoteOffset(0);
                      }}
                      className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#DE6B9C]/60 text-xs text-[#F5EFF3] cursor-pointer"
                    >
                      Ohne Kategorie suchen
                    </button>
                  )}
                  {dietFilter !== 'all' && (
                    <button
                      type="button"
                      onClick={() => {
                        setDietFilter('all');
                        setRemoteOffset(0);
                      }}
                      className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#DE6B9C]/60 text-xs text-[#F5EFF3] cursor-pointer"
                    >
                      Ernährung auf „Alle“
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {visibleRanked.map(({ recipe, urgentHits, openHits }) => {
                  const baseServings = Math.max(1, recipe.servings || 2);
                  const targetServings = servingsByKey[recipe.id] ?? baseServings;
                  const scaleRatio = targetServings / baseServings;
                  const linkAction = getRecipeLinkAction(recipe.sourceUrl, recipe.isDirectSource);
                  const bakingMeta = extractBakingMeta(recipe);
                  const isSaved = isRecipeSavedInCustom(recipe, customRecipes);
                  const lookup = verifyByRecipe[recipe.id];
                  const toolsOpen = Boolean(
                    expandedCardTools[recipe.id] ||
                      lookup?.loading ||
                      lookup?.hits ||
                      lookup?.error ||
                      answerByRecipe[recipe.id]
                  );

                  const scaledRecipe: RecipeCard =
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
                              {recipe.prepTime} · {targetServings} Port. · {recipe.cuisine}
                              {vis.showCost &&
                                ` · Extra ca. ${formatEur(recipe.estimatedExtraCostEur)}`}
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
                              className="w-7 h-7 rounded-md text-[#CFC1CB] hover:bg-[#1D1620] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="px-1 text-[11px] font-medium text-[#F5EFF3] min-w-[34px] text-center">
                              {targetServings} P.
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setServingsByKey((prev) => ({
                                  ...prev,
                                  [recipe.id]: Math.min(12, targetServings + 1),
                                }))
                              }
                              aria-label="Eine Portion mehr"
                              className="w-7 h-7 rounded-md text-[#CFC1CB] hover:bg-[#1D1620] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {(bakingMeta.isBaking ||
                          (vis.showTags &&
                            (recipe.spiceLevel ||
                              recipe.difficulty ||
                              (recipe.cookingStyles?.length ?? 0) > 0))) && (
                          <p className="text-[11px] text-[#CFC1CB]">
                            {[
                              bakingMeta.isBaking
                                ? [
                                    'Backen',
                                    bakingMeta.ovenTempC ? `${bakingMeta.ovenTempC} °C` : '',
                                    bakingMeta.heatMode ?? '',
                                    bakingMeta.panSize ?? '',
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')
                                : undefined,
                              recipe.difficulty,
                              recipe.spiceLevel ? `Schärfe: ${recipe.spiceLevel}` : undefined,
                              ...(recipe.cookingStyles ?? []).slice(0, 2),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}

                        {vis.showSummary && (
                          <p className="text-sm text-[#CFC1CB]">{recipe.summary}</p>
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
                            {recipe.ingredients.slice(0, 6).map((ing) => {
                              const rowKey = `${recipe.id}::${ing.name}`;
                              const menuOpen = openOptOutKey === rowKey;
                              const scaledAmt = formatIngredientForUnitSystem(
                                scaleIngredientAmount(
                                  hasScale ? ing.amount : ing.amountNoScale,
                                  scaleRatio
                                ),
                                unitSystem
                              );
                              const substitute =
                                ing.status === 'fehlt'
                                  ? findIngredientSubstitute(ing.name, inventory)
                                  : null;
                              return (
                                <li key={ing.name} className="space-y-0.5">
                                  <div className="flex items-center justify-between gap-2 group">
                                    <span className="inline-flex items-center gap-1.5 min-w-0">
                                      <span className="truncate">{ing.name}</span>
                                      {onAddExclusion && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setOpenOptOutKey(menuOpen ? null : rowKey)
                                          }
                                          title={`„${ing.name}“ ausschließen`}
                                          aria-label={`„${ing.name}“ ausschließen`}
                                          className="opacity-30 group-hover:opacity-100 focus:opacity-100 rounded p-0.5 text-[#A896A3] hover:text-[#E66A6A] cursor-pointer"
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
                                    </span>
                                  </div>
                                  {substitute && (
                                    <p className="text-[11px] text-[#A896A3]">
                                      <span
                                        className={
                                          substitute.inStock ? 'text-[#6EC494]' : 'text-[#E4B45C]'
                                        }
                                      >
                                        Ersatz:
                                      </span>{' '}
                                      {substitute.substitute}
                                      {substitute.inStock ? ' (im Vorrat)' : ''}
                                    </p>
                                  )}
                                  {menuOpen && onAddExclusion && (
                                    <div className="flex flex-wrap items-center gap-1.5 pb-1 text-[11px]">
                                      <button
                                        type="button"
                                        onClick={() => handleOptOutIngredient(ing.name, 'snooze')}
                                        className="rounded-md border border-[#F5EFF3]/15 bg-[#241B28] px-2 py-0.5 text-[#F5EFF3] cursor-pointer"
                                      >
                                        7 Tage pausieren
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleOptOutIngredient(ing.name, 'never')}
                                        className="rounded-md border border-rose-400/30 bg-rose-500/10 px-2 py-0.5 text-rose-200 cursor-pointer"
                                      >
                                        Dauerhaft ausschließen
                                      </button>
                                    </div>
                                  )}
                                </li>
                              );
                            })}
                            {recipe.ingredients.length > 6 && (
                              <li className="text-[11px] text-[#A896A3]">
                                +{recipe.ingredients.length - 6} weitere Zutaten in „Rezept ansehen“
                              </li>
                            )}
                          </ul>
                        )}
                      </div>

                      <div className="space-y-2.5 pt-3 border-t border-[#F5EFF3]/10">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setDetailRecipe(scaledRecipe);
                              setDetailServings(targetServings);
                            }}
                            className="h-8 px-3 rounded-lg bg-[#6D214F] hover:bg-[#82285F] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Rezept ansehen
                          </button>
                          {onReserveRecipe && onUnreserveRecipe && (
                            <ReserveRecipeButton
                              recipe={scaledRecipe}
                              reservedRecipes={reservedRecipes}
                              todayIso={todayIso}
                              servings={targetServings}
                              onReserve={(rec, opts) => {
                                onReserveRecipe(rec, opts);
                                setStatusMsg(
                                  `„${rec.title}“ für den Wochenplan vorgemerkt.`
                                );
                              }}
                              onUnreserve={(id) => {
                                onUnreserveRecipe(id);
                                setStatusMsg(`„${recipe.title}“ aus Vormerkliste entfernt.`);
                              }}
                            />
                          )}
                          {onAddToShopping &&
                            recipe.ingredients.some((i) => i.status === 'fehlt') && (
                              <button
                                type="button"
                                onClick={() => {
                                  const missing = recipe.ingredients.filter(
                                    (i) => i.status === 'fehlt'
                                  );
                                  missing.forEach((ing) => onAddToShopping(ing.name, recipe.title));
                                  markShopKey(`bulk-${recipe.id}`);
                                  setStatusMsg(
                                    `${missing.length} fehlende Zutat(en) auf die Liste gesetzt.`
                                  );
                                }}
                                className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#6EC494]/60 text-xs font-medium text-[#6EC494] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <ShoppingCart className="w-3 h-3" />
                                {addedShopKeys[`bulk-${recipe.id}`]
                                  ? 'Auf Liste ✓'
                                  : 'Zutaten auf Liste'}
                              </button>
                            )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-3">
                            {linkAction && (
                              <a
                                href={linkAction.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#6EC494] hover:underline"
                              >
                                {linkAction.label}
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                            {onSaveCustomRecipe && (
                              <button
                                type="button"
                                onClick={() => void handleSaveFavoriteToCustom(recipe)}
                                disabled={isSaved}
                                className="inline-flex items-center gap-1 text-[#A896A3] hover:text-[#DE6B9C] disabled:text-[#6EC494] cursor-pointer disabled:cursor-default"
                              >
                                {isSaved ? (
                                  <>
                                    <Check className="w-3 h-3" />
                                    Gespeichert
                                  </>
                                ) : (
                                  <>
                                    <Bookmark className="w-3 h-3" />
                                    Speichern
                                  </>
                                )}
                              </button>
                            )}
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
                            className="text-[#A896A3] hover:text-[#F5EFF3] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Send className="w-3 h-3 text-[#DE6B9C]" />
                            Rückfrage
                          </button>
                        </div>

                        {toolsOpen && (
                          <div className="space-y-2 pt-2 border-t border-[#F5EFF3]/[0.07]">
                            {onVerifyRecipe && !linkAction && (
                              <button
                                type="button"
                                disabled={lookup?.loading}
                                onClick={() => handleLookupDirectRecipe(recipe)}
                                className="inline-flex items-center gap-1 text-[11px] text-[#DE6B9C] hover:underline cursor-pointer"
                              >
                                {lookup?.loading ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Search className="w-3 h-3" />
                                )}
                                Online-Einzelrezept suchen
                              </button>
                            )}
                            {lookup?.error && (
                              <p className="text-[11px] text-[#E4B45C]">{lookup.error}</p>
                            )}
                            {lookup?.hits && lookup.hits.length > 0 && (
                              <div className="space-y-1 text-[11px]">
                                {lookup.hits.slice(0, 3).map((hit) => (
                                  <a
                                    key={hit.url}
                                    href={hit.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="flex items-center justify-between gap-2 text-[#F5EFF3] hover:text-[#DE6B9C]"
                                  >
                                    <span className="truncate">{hit.title}</span>
                                    <ExternalLink className="w-3 h-3 shrink-0" />
                                  </a>
                                ))}
                              </div>
                            )}
                            <form
                              onSubmit={async (e) => {
                                e.preventDefault();
                                const q = (questionByRecipe[recipe.id] ?? '').trim();
                                if (!q) return;
                                if (onAskFollowupLive) {
                                  setAnswerByRecipe((prev) => ({
                                    ...prev,
                                    [recipe.id]: 'Frage lokales Kochmodell …',
                                  }));
                                  try {
                                    const ans = await onAskFollowupLive(recipe, q);
                                    setAnswerByRecipe((prev) => ({
                                      ...prev,
                                      [recipe.id]: ans,
                                    }));
                                  } catch (err) {
                                    setAnswerByRecipe((prev) => ({
                                      ...prev,
                                      [recipe.id]:
                                        err instanceof Error
                                          ? err.message
                                          : 'Rückfrage fehlgeschlagen.',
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
                              <input
                                type="text"
                                value={questionByRecipe[recipe.id] ?? ''}
                                onChange={(e) =>
                                  setQuestionByRecipe((prev) => ({
                                    ...prev,
                                    [recipe.id]: e.target.value,
                                  }))
                                }
                                placeholder="Rückfrage (z. B. Ersatz, Haltbarkeit) …"
                                className="flex-1 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 px-2.5 text-xs text-[#F5EFF3] placeholder:text-[#A896A3]"
                              />
                              <button
                                type="submit"
                                aria-label="Rückfrage senden"
                                className="w-8 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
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
                    </article>
                  );
                })}
              </div>
            )}
            {(ranked.length > 0 || (usingRemoteItems && hasMoreToLoad)) && (
              <div className="flex flex-col items-center gap-2 pt-2">
                <p className="text-[11px] text-[#A896A3] tabular-nums">
                  {usingRemoteItems && hasMoreToLoad && visibleRanked.length < remoteCatalog.items.length
                    ? `${visibleRanked.length} angezeigt · ${remoteCatalog.items.length} von ${remoteCatalog.total} geprüft`
                    : `${visibleRanked.length} von ${totalAvailableCount} Rezepten geladen`}
                </p>
                {hasMoreToLoad && (
                  <>
                    <div ref={loadMoreSentinelRef} className="h-1 w-full" aria-hidden="true" />
                    <button
                      type="button"
                      disabled={usingRemoteItems && remoteCatalog.loading}
                      onClick={() => {
                        if (usingRemoteItems) {
                          setRemoteOffset((o) => o + CATALOG_PAGE_SIZE);
                        } else {
                          setLocalVisibleCount((c) => c + CATALOG_PAGE_SIZE);
                        }
                      }}
                      className="h-9 px-4 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#DE6B9C]/60 text-xs font-medium text-[#F5EFF3] cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                    >
                      {usingRemoteItems && remoteCatalog.loading ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#DE6B9C]" />
                          Lade weitere Rezepte …
                        </>
                      ) : (
                        `Mehr laden (${usingRemoteItems ? `${remoteCatalog.items.length} von ${remoteCatalog.total}` : `${visibleRanked.length} von ${totalAvailableCount}`})`
                      )}
                    </button>
                  </>
                )}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: Eigene Rezepte */}
        {activeSubTab === 'custom' && (
          <section className="space-y-4" aria-label="Eigene Rezepte">
            <p className="text-sm text-[#CFC1CB]">
              Nur deine selbst angelegten, aus Links importierten oder gemerkten Lieblingsrezepte.
            </p>
            {customRecipes.length === 0 ? (
              <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-center space-y-2">
                <p className="text-sm font-medium text-[#F5EFF3]">
                  Noch keine eigenen Rezepte gespeichert
                </p>
                <p className="text-xs text-[#A896A3]">
                  Nutze oben „Neues Rezept“, „Link importieren“ oder merke dir Favoriten aus dem
                  Katalog.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {customRecipes.map((rawRecipe) => {
                  const { recipe, inStockCount, missingCount } = matchCustomRecipeAgainstInventory(
                    rawRecipe,
                    inventory
                  );
                  const linkAction = getRecipeLinkAction(recipe.sourceUrl, recipe.isDirectSource);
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
                          <p className="text-xs text-[#A896A3] mt-0.5 tabular-nums">
                            {recipe.prepTime} · {recipe.servings} Port. · {recipe.cuisine}
                          </p>
                        </div>
                        <span className="shrink-0 text-[11px] px-2 py-0.5 rounded bg-[#241B28] border border-[#F5EFF3]/12 text-[#CFC1CB] tabular-nums">
                          {inStockCount} da · {missingCount} fehlt
                        </span>
                      </div>
                      {recipe.summary && (
                        <p className="text-xs text-[#CFC1CB] line-clamp-2">{recipe.summary}</p>
                      )}
                      <div className="mt-auto pt-2 border-t border-[#F5EFF3]/[0.08] flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setDetailRecipe(recipe);
                            setDetailServings(recipe.servings || 2);
                          }}
                          className="h-8 px-3 rounded-lg bg-[#6D214F] hover:bg-[#82285E] text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Rezept ansehen
                        </button>
                        {onReserveRecipe && onUnreserveRecipe && (
                          <ReserveRecipeButton
                            recipe={recipe}
                            reservedRecipes={reservedRecipes}
                            todayIso={todayIso}
                            servings={recipe.servings}
                            onReserve={(rec, opts) => {
                              onReserveRecipe(rec, opts);
                              setStatusMsg(`„${rec.title}“ für den Wochenplan vorgemerkt.`);
                            }}
                            onUnreserve={onUnreserveRecipe}
                          />
                        )}
                        {linkAction && (
                          <a
                            href={linkAction.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#6EC494] inline-flex items-center gap-1"
                          >
                            {linkAction.label}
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
                              className="h-8 w-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#DE6B9C]/50 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer"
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
                              className="h-8 w-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#F27D8A]/60 text-[#A896A3] hover:text-[#F27D8A] inline-flex items-center justify-center cursor-pointer"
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

        {/* TAB 3: Kochhistorie */}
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
                  onToggleDirection={() =>
                    setHistorySortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
                  }
                />
              )}
            </div>
            {sortedHistory.length === 0 ? (
              <p className="text-sm text-[#CFC1CB]">Noch keine gekochten Gerichte protokolliert.</p>
            ) : (
              <ul className="divide-y divide-[#F5EFF3]/[0.07]">
                {sortedHistory.map((log) => {
                  const isSaved = isRecipeSavedInCustom(log.recipe, customRecipes);
                  return (
                    <li
                      key={log.id}
                      className="py-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#F5EFF3]">{log.recipe.title}</p>
                        <p className="text-xs text-[#A896A3] mt-0.5 tabular-nums">
                          {log.cookedAt} · {log.recipe.prepTime}
                          {log.deductedItems.length > 0 &&
                            ` · abgezogen: ${log.deductedItems.join(', ')}`}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setDetailRecipe(log.recipe);
                            setDetailServings(log.recipe.servings || 2);
                          }}
                          className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#DE6B9C]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          Rezept ansehen
                        </button>
                        {onSaveCustomRecipe && (
                          <button
                            type="button"
                            disabled={isSaved}
                            onClick={() => void handleSaveFavoriteToCustom(log.recipe)}
                            className={`h-8 px-2.5 inline-flex items-center gap-1 rounded-lg border text-xs cursor-pointer disabled:cursor-default ${
                              isSaved
                                ? 'bg-[#172821] border-[#6EC494]/40 text-[#6EC494]'
                                : 'bg-[#241B28] border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3]'
                            }`}
                          >
                            {isSaved ? (
                              <>
                                <Check className="w-3 h-3" />
                                Favorit
                              </>
                            ) : (
                              <>
                                <Bookmark className="w-3 h-3" />
                                Als Favorit
                              </>
                            )}
                          </button>
                        )}
                        {onReserveRecipe && onUnreserveRecipe && (
                          <ReserveRecipeButton
                            recipe={log.recipe}
                            reservedRecipes={reservedRecipes}
                            todayIso={todayIso}
                            servings={log.recipe.servings}
                            onReserve={(rec, opts) => {
                              onReserveRecipe(rec, opts);
                              setStatusMsg(`„${rec.title}“ für den Wochenplan vorgemerkt.`);
                            }}
                            onUnreserve={onUnreserveRecipe}
                          />
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {/* Recipe Detail Modal (clean desktop reference view — no fullscreen takeover) */}
        <RecipeDetailModal
          open={Boolean(detailRecipe || detailSlot)}
          onClose={() => {
            setDetailRecipe(null);
            setDetailSlot(null);
          }}
          slot={detailSlot}
          recipe={detailRecipe}
          inventory={inventory}
          initialServings={detailServings}
          unitSystem={unitSystem}
          isAlreadyCustom={
            detailRecipe ? isRecipeSavedInCustom(detailRecipe, customRecipes) : false
          }
          todayIso={todayIso}
          reservedRecipes={reservedRecipes}
          onReserveRecipe={onReserveRecipe}
          onUnreserveRecipe={onUnreserveRecipe}
          onAddIngredientsToShopping={
            onAddToShopping
              ? (names, title) => {
                  names.forEach((n) => onAddToShopping(n, title));
                  setStatusMsg(`${names.length} Zutat(en) auf die Einkaufsliste gesetzt.`);
                }
              : undefined
          }
          onSaveToCustomRecipes={
            onSaveCustomRecipe
              ? (rec) => {
                  void onSaveCustomRecipe(rec, false);
                  setStatusMsg(`„${rec.title}“ in „Eigene Rezepte“ gespeichert.`);
                }
              : undefined
          }
          onStartStepTimer={(sec, label, opts) => multiTimer.startTimer(sec, label, opts)}
          onMarkCooked={
            detailSlot && onMarkSlotCooked
              ? (srv) => onMarkSlotCooked(detailSlot, srv)
              : undefined
          }
          preferredFoods={preferredFoods}
          dislikes={dislikes}
          onToggleIngredientPreference={onToggleIngredientPreference}
        />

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
              setStatusMsg(
                isEdit ? `„${recipe.title}“ aktualisiert.` : `„${recipe.title}“ gespeichert.`
              );
            }}
            onImportUrl={onImportRecipeUrl}
          />
        )}
      </div>
    );
  }
);
