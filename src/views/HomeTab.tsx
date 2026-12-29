import React, { memo, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Eye,
  EyeOff,
  HelpCircle,
  Inbox,
  Minus,
  PiggyBank,
  Plus,
  ShoppingCart,
  Smartphone,
  Snowflake,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { MealSlotIconBadge } from '../components/MealSlotIcon';
import { ProductGlyph } from '../components/ProductGlyph';
import { RecipeDetailModal } from '../components/RecipeDetailModal';
import { slotToRecipeCard } from '../lib/cookingHelpers';
import { formatOfferAppTagLabel, resolveOfferAppRequirement } from '../lib/offerAppRequirement';
import { computeMonthlyAnalytics, computeQuarterlyAnalytics, getQuarterFromMonth } from '../lib/analytics';
import {
  formatEur,
  rankRescueRecipes,
  resolveIngredientIconKey,
  storeMatches,
} from '../lib/domain';
import {
  buildTodayAlerts,
  computeTodayMealsTimeline,
  computeTomorrowPreview,
} from '../lib/homeOverview';
import { collectThawReminders, getDayModeMeta } from '../lib/plannerLogic';
import {
  computeStockMetrics,
  getEffectiveUrgencyStatus,
  isShelfStableNonCriticalItem,
} from '../lib/stock';
import type {
  ArchivedReceipt,
  BudgetCategory,
  CalendarDayEntry,
  CookedComponent,
  CookedRecipeLog,
  ExcludedRule,
  ExpenseEntry,
  InventoryItem,
  MealPlan,
  PlannedMealSlot,
  PlannedRecipe,
  PreferenceSuggestion,
  RecipeCard,
  SavingsEntry,
  ShoppingItem,
  StagedScanEntry,
  TabKey,
  UserPreferences,
  WeeklyOffer,
} from '../lib/types';

interface BudgetPacingSummary {
  monthRemaining: number;
  weeklyTarget: number;
  daysRemaining: number;
}

interface HomeTabProps {
  inventory: InventoryItem[];
  inbox: StagedScanEntry[];
  shoppingList: ShoppingItem[];
  offers: WeeklyOffer[];
  mealPlan: MealPlan | null;
  plannedRecipes: PlannedRecipe[];
  activePlanned: PlannedRecipe | null;
  calendarDays?: CalendarDayEntry[];
  cookedComponents?: CookedComponent[];
  budgetLimits?: Record<BudgetCategory, number>;
  expenses?: ExpenseEntry[];
  receipts?: ArchivedReceipt[];
  cookedRecipes?: CookedRecipeLog[];
  savingsLog?: SavingsEntry[];
  recipeCatalog: RecipeCard[];
  excludedRules: ExcludedRule[];
  preferences: UserPreferences;
  cookingBudgetLimit: number;
  cookingSpent: number;
  cookingPacing: BudgetPacingSummary;
  todayIso: string;
  onNavigate: (tab: TabKey) => void;
  onSwitchToMobile?: () => void;
  onConsumeOne: (item: InventoryItem) => void;
  onAddInventoryToShopping?: (item: InventoryItem) => void;
  onAddOfferToShopping?: (offer: WeeklyOffer) => void;
  onAddMissingIngredient?: (name: string, amount: string, storeHint?: string) => void;
  onMarkSlotCooked?: (slot: PlannedMealSlot, targetServings: number) => void;
  onStartCookingSlot?: (slot: PlannedMealSlot) => void;
  onStartCookingPlanned?: (planned: PlannedRecipe) => void;
  onRemovePlanned?: (id: string) => void;
  onPlanRecipe: (recipe: RecipeCard) => void;
  onTogglePrivacyMask?: () => void;
  preferenceSuggestions?: PreferenceSuggestion[];
  onRespondSuggestion?: (id: string, action: 'accept' | 'snooze' | 'dismiss') => void;
}

const URGENCY_RANK: Record<InventoryItem['status'], number> = {
  'Kritisch (1-2 Tage)': 0,
  'Bald (diese Woche)': 1,
  'Vorrat (haltbar)': 2,
};

function formatHeadingDate(iso: string): string {
  const parsed = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat('de-DE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(parsed);
}

function formatShortDate(iso: string): string {
  if (!iso || iso.length < 10) return 'offen';
  const [y, m, d] = iso.slice(0, 10).split('-');
  if (!y || !m || !d) return iso;
  return `${d}.${m}.`;
}

function daysBetween(fromIso: string, toIso: string): number | null {
  if (!toIso) return null;
  const a = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

function discountPercent(offer: WeeklyOffer): number {
  if (!offer.originalPrice || offer.originalPrice <= offer.price) return 0;
  return Math.round(((offer.originalPrice - offer.price) / offer.originalPrice) * 100);
}

export const HomeTab: React.FC<HomeTabProps> = memo(({
  inventory,
  inbox,
  shoppingList,
  offers,
  mealPlan,
  plannedRecipes,
  activePlanned,
  calendarDays = [],
  cookedComponents = [],
  budgetLimits,
  expenses = [],
  receipts = [],
  cookedRecipes = [],
  savingsLog = [],
  recipeCatalog,
  excludedRules,
  preferences,
  cookingBudgetLimit,
  cookingSpent,
  cookingPacing,
  todayIso,
  onNavigate,
  onConsumeOne,
  onAddInventoryToShopping,
  onAddOfferToShopping,
  onAddMissingIngredient,
  onMarkSlotCooked,
  onStartCookingSlot,
  onStartCookingPlanned,
  onRemovePlanned,
  onPlanRecipe,
  onTogglePrivacyMask,
}) => {
  const [addedKeys, setAddedKeys] = useState<Record<string, boolean>>({});
  const [openMealModal, setOpenMealModal] = useState<{
    slot?: PlannedMealSlot | null;
    recipe?: RecipeCard | null;
    servings?: number;
  } | null>(null);
  const [showQuickGuide, setShowQuickGuide] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('sparkueche_hide_quickguide_v1') === '0';
    } catch {
      return false;
    }
  });

  const toggleQuickGuide = (nextOpen: boolean) => {
    setShowQuickGuide(nextOpen);
    try {
      window.localStorage.setItem('sparkueche_hide_quickguide_v1', nextOpen ? '0' : '1');
    } catch {
      // Ignore storage failures
    }
  };

  const markAdded = (key: string) => {
    setAddedKeys((prev) => ({ ...prev, [key]: true }));
    window.setTimeout(() => {
      setAddedKeys((prev) => ({ ...prev, [key]: false }));
    }, 1800);
  };

  const maskAmounts = Boolean(preferences.privacy?.maskAmountsOnHome);
  const formatMaybeMasked = (eur: number) => (maskAmounts ? '••• €' : formatEur(eur));

  const activeMonth = todayIso.slice(0, 7);
  const activeQuarter = getQuarterFromMonth(activeMonth);
  const analyticsSeed = useMemo(
    () => ({
      budgetLimits: budgetLimits ?? {
        'Kochen & Grundnahrungsmittel': cookingBudgetLimit,
        'Snacks, Süßes & Getränke': 0,
        'Auswärts / Bäcker / Sonstiges': 0,
        'Haushalt, Drogerie & Non-Food': 0,
      },
      expenses,
      receipts,
      cookedRecipes,
      savingsLog,
      preferences,
    }),
    [budgetLimits, cookingBudgetLimit, expenses, receipts, cookedRecipes, savingsLog, preferences]
  );
  const monthlySavingsSummary = useMemo(
    () => computeMonthlyAnalytics(analyticsSeed, activeMonth, todayIso),
    [analyticsSeed, activeMonth, todayIso]
  );
  const quarterlySavingsSummary = useMemo(
    () => computeQuarterlyAnalytics(analyticsSeed, activeQuarter.key, todayIso),
    [analyticsSeed, activeQuarter.key, todayIso]
  );

  const todayCalendar = useMemo(
    () => calendarDays.find((d) => d.dateIso === todayIso) ?? null,
    [calendarDays, todayIso]
  );
  const thawReminders = useMemo(
    () => collectThawReminders(calendarDays, cookedComponents, todayIso, 2),
    [calendarDays, cookedComponents, todayIso]
  );
  const nextThaw = thawReminders[0] ?? null;
  const todayComponent = useMemo(
    () =>
      todayCalendar?.componentId
        ? cookedComponents.find((c) => c.id === todayCalendar.componentId) ?? null
        : null,
    [todayCalendar, cookedComponents]
  );

  const todayMeals = useMemo(
    () =>
      computeTodayMealsTimeline({
        todayIso,
        mealPlan,
        plannedRecipes,
        activePlanned,
        todayCalendar,
        todayComponent,
      }),
    [todayIso, mealPlan, plannedRecipes, activePlanned, todayCalendar, todayComponent]
  );

  const todayAlerts = useMemo(
    () =>
      buildTodayAlerts({
        todayIso,
        inbox,
        nextThaw,
        mealPlan,
        todayCalendar,
        hasMealsToday: todayMeals.length > 0,
        formatAmount: formatMaybeMasked,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [todayIso, inbox, nextThaw, mealPlan, todayCalendar, todayMeals.length, maskAmounts]
  );

  const tomorrowPreview = useMemo(
    () => computeTomorrowPreview({ todayIso, mealPlan, thawReminders }),
    [todayIso, mealPlan, thawReminders]
  );

  const nextShoppingTrip = useMemo(() => {
    const trips = mealPlan?.shoppingTrips ?? [];
    if (trips.length === 0) return null;
    return trips.find((t) => t.dateIso >= todayIso) ?? trips[0];
  }, [mealPlan, todayIso]);

  const inventorySummary = useMemo(() => {
    let critical = 0;
    let soon = 0;
    let opened = 0;
    const enriched = inventory.map((item) => {
      const metrics = computeStockMetrics(item);
      const effStatus = getEffectiveUrgencyStatus(item);
      const shelfStable = isShelfStableNonCriticalItem(item);
      if (effStatus === 'Kritisch (1-2 Tage)') critical += 1;
      else if (effStatus === 'Bald (diese Woche)') soon += 1;
      if (metrics.hasOpened && !shelfStable) opened += 1;
      return { item, metrics, effStatus, shelfStable };
    });

    enriched.sort((a, b) => {
      const urg = URGENCY_RANK[a.effStatus] - URGENCY_RANK[b.effStatus];
      if (urg !== 0) return urg;
      const aUrgentOpen = !a.shelfStable && a.metrics.hasOpened;
      const bUrgentOpen = !b.shelfStable && b.metrics.hasOpened;
      if (aUrgentOpen !== bUrgentOpen) return aUrgentOpen ? -1 : 1;
      if (a.shelfStable !== b.shelfStable) return a.shelfStable ? 1 : -1;
      return (a.metrics.effectiveExpiry || '9999-12-31').localeCompare(
        b.metrics.effectiveExpiry || '9999-12-31'
      );
    });

    return {
      critical,
      soon,
      opened,
      total: inventory.length,
      priorityRows: enriched.slice(0, 5),
    };
  }, [inventory]);

  const shoppingSummary = useMemo(() => {
    const open = shoppingList.filter((s) => !s.checked);
    const knownTotal = open.reduce((sum, s) => sum + (typeof s.offerPrice === 'number' ? s.offerPrice : 0), 0);
    const stores = new Set(open.map((s) => s.offerStore || s.store).filter(Boolean));
    return {
      openCount: open.length,
      knownTotal,
      storeCount: stores.size,
      previewItems: open.slice(0, 3),
      openNames: open.map((s) => (s.baseItem || s.item).toLowerCase()),
    };
  }, [shoppingList]);

  const topRescue = useMemo(() => {
    const ranked = rankRescueRecipes(
      recipeCatalog,
      inventory,
      preferences.diet,
      excludedRules,
      '',
      todayIso,
      {
        cuisines: preferences.cuisines,
        cookingStyles: preferences.cookingStyles,
        preferredFoods: preferences.preferredFoods,
        prioritizeOpened: true,
      }
    );
    const candidate = ranked[0] ?? null;
    if (!candidate) return null;
    // Avoid duplicating a dish already scheduled for today
    const alreadyToday = todayMeals.some(
      (m) => m.title.trim().toLowerCase() === candidate.recipe.title.trim().toLowerCase()
    );
    if (alreadyToday) return ranked[1] ?? null;
    return candidate;
  }, [
    recipeCatalog,
    inventory,
    preferences.diet,
    preferences.cuisines,
    preferences.cookingStyles,
    preferences.preferredFoods,
    excludedRules,
    todayIso,
    todayMeals,
  ]);

  const topOffers = useMemo(() => {
    const activeStores = preferences.selectedStores;
    const pool = offers.filter((offer) => {
      if (!preferences.includeSnacksInOffers && offer.offerCategory === 'Snacks & Getränke') return false;
      if (
        !preferences.includeNonFoodInOffers &&
        offer.offerCategory !== 'Kochen' &&
        offer.offerCategory !== 'Snacks & Getränke'
      ) {
        return false;
      }
      if (activeStores.length === 0) return true;
      return activeStores.some((s) => storeMatches(offer.store, s));
    });

    const sorted = [...pool].sort((a, b) => {
      const aMatchesList = shoppingSummary.openNames.some(
        (n) => n.length > 2 && a.product.toLowerCase().includes(n)
      )
        ? 1
        : 0;
      const bMatchesList = shoppingSummary.openNames.some(
        (n) => n.length > 2 && b.product.toLowerCase().includes(n)
      )
        ? 1
        : 0;
      if (aMatchesList !== bMatchesList) return bMatchesList - aMatchesList;
      const discDiff = discountPercent(b) - discountPercent(a);
      if (discDiff !== 0) return discDiff;
      return a.price - b.price;
    });
    const seenOfferKeys = new Set<string>();
    const deduped: WeeklyOffer[] = [];
    for (const offer of sorted) {
      const key = `${offer.product.trim().toLowerCase()}|${offer.store.trim().toLowerCase()}|${offer.price.toFixed(2)}`;
      if (seenOfferKeys.has(key)) continue;
      seenOfferKeys.add(key);
      deduped.push(offer);
      if (deduped.length >= 3) break;
    }
    return deduped;
  }, [
    offers,
    preferences.selectedStores,
    preferences.includeSnacksInOffers,
    preferences.includeNonFoodInOffers,
    shoppingSummary.openNames,
  ]);

  const budgetOver = cookingPacing.monthRemaining < 0;
  const budgetRatio =
    cookingBudgetLimit > 0 ? Math.min(100, Math.max(0, Math.round((cookingSpent / cookingBudgetLimit) * 100))) : 0;

  const dayModeMeta = todayCalendar ? getDayModeMeta(todayCalendar.dayMode) : null;
  const hasUrgentStockToRescue = inventorySummary.critical > 0 || inventorySummary.opened > 0;

  return (
    <div className="space-y-5 sk-enter">
      {/* 1. Compact Header & Day Context */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-[#A896A3] truncate">
            {formatHeadingDate(todayIso)}
            {preferences.city || preferences.locationHint
              ? ` · ${preferences.city || preferences.locationHint}`
              : ''}
            {dayModeMeta && todayCalendar?.dayMode !== 'normal' ? ` · ${dayModeMeta.label}` : ''}
          </p>
          <h1 className="mt-0.5 font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
            Heute
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => toggleQuickGuide(!showQuickGuide)}
            title="Kurzanleitung zu SparKüche ein-/ausblenden"
            aria-label="Kurzhilfe"
            aria-expanded={showQuickGuide}
            className={`w-9 h-9 rounded-lg border inline-flex items-center justify-center cursor-pointer ${
              showQuickGuide
                ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
            }`}
          >
            <HelpCircle className="w-4 h-4" />
          </button>
          {onTogglePrivacyMask && (
            <button
              type="button"
              onClick={onTogglePrivacyMask}
              title={maskAmounts ? 'Euro-Beträge einblenden' : 'Euro-Beträge diskret verbergen'}
              aria-label={maskAmounts ? 'Beträge einblenden' : 'Beträge diskret verbergen'}
              className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                maskAmounts
                  ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                  : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
              }`}
            >
              {maskAmounts ? <Eye className="w-3.5 h-3.5 text-[#DE6B9C]" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{maskAmounts ? 'Diskret an' : 'Diskret'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('wochenplan')}
            className="h-9 px-3.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <ChefHat className="w-4 h-4" />
            Wochenplan
          </button>
        </div>
      </div>

      {/* Optional collapsible Quick Guide (closed by default) */}
      {showQuickGuide && (
        <section
          aria-label="Dein SparKüche-Ablauf in 3 Schritten"
          className="rounded-xl bg-[#1D1620] border border-[#C94B82]/35 p-4 space-y-3"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#F5EFF3]">SparKüche in 3 Schritten</h2>
              <p className="text-xs text-[#A896A3] mt-0.5">
                Alles startet bei deinem Vorrat — der Wochenplan kauft nur das nach, was wirklich fehlt.
              </p>
            </div>
            <button
              type="button"
              onClick={() => toggleQuickGuide(false)}
              aria-label="Kurzhilfe schließen"
              className="h-7 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 text-[11px] font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <X className="w-3 h-3" />
              Schließen
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
            <button
              type="button"
              onClick={() => onNavigate(inbox.length > 0 ? 'inbox' : 'vorrat')}
              className="text-left rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 hover:border-[#C94B82]/45 p-3 space-y-1 cursor-pointer"
            >
              <p className="font-semibold text-[#F5EFF3]">1. Vorrat &amp; Scans prüfen</p>
              <p className="text-[#A896A3]">So weiß der Planer, was zuerst weg muss.</p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('wochenplan')}
              className="text-left rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 hover:border-[#C94B82]/45 p-3 space-y-1 cursor-pointer"
            >
              <p className="font-semibold text-[#F5EFF3]">2. Wochenplan bestätigen</p>
              <p className="text-[#A896A3]">Verplant zuerst Kritisches &amp; Angebote.</p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate(shoppingSummary.openCount > 0 ? 'wochenplan' : 'kochen')}
              className="text-left rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 hover:border-[#C94B82]/45 p-3 space-y-1 cursor-pointer"
            >
              <p className="font-semibold text-[#F5EFF3]">3. Einkaufen &amp; Kochen</p>
              <p className="text-[#A896A3]">Kochen bucht verbrauchte Zutaten direkt ab.</p>
            </button>
          </div>
        </section>
      )}

      {/* 2. Urgent Today Alerts (ONLY rendered when something genuinely needs action) */}
      {todayAlerts.length > 0 && (
        <section
          aria-label="Wichtige Hinweise für heute"
          className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07] overflow-hidden"
        >
          {todayAlerts.map((alert) => {
            const Icon =
              alert.id === 'inbox'
                ? Inbox
                : alert.id === 'thaw'
                  ? Snowflake
                  : alert.id === 'shopping_today'
                    ? ShoppingCart
                    : CalendarDays;
            const toneClass =
              alert.tone === 'rose'
                ? 'text-[#DE6B9C]'
                : alert.tone === 'amber'
                  ? 'text-[#E4B45C]'
                  : 'text-[#90C2F0]';
            const barClass =
              alert.tone === 'rose'
                ? 'border-l-2 border-l-[#C94B82]'
                : alert.tone === 'amber'
                  ? 'border-l-2 border-l-[#E4B45C]'
                  : 'border-l-2 border-l-[#90C2F0]';
            return (
              <div
                key={alert.id}
                className={`px-4 py-3 flex items-center justify-between gap-3 ${barClass}`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${toneClass}`} />
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-medium text-[#F5EFF3] leading-snug">{alert.title}</p>
                    <p className="text-[11px] sm:text-xs text-[#A896A3] leading-snug mt-0.5">{alert.detail}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(alert.targetTab)}
                  className="h-8 px-2.5 sm:px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>{alert.actionLabel}</span>
                  <ArrowRight className="w-3 h-3 text-[#DE6B9C]" />
                </button>
              </div>
            );
          })}
        </section>
      )}

      {/* 3. Hero: Heute kochen & essen (Single Authoritative Timeline) */}
      <section
        aria-label="Heute kochen und essen"
        className="rounded-xl bg-[#1D1620] border border-[#C94B82]/30 overflow-hidden"
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#F5EFF3]/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <ChefHat className="w-4 h-4 text-[#DE6B9C] shrink-0" />
            <h2 className="text-sm font-semibold text-[#F5EFF3] truncate">
              Heute kochen &amp; essen
              {todayMeals.length > 0 ? ` (${todayMeals.length})` : ''}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('wochenplan')}
            className="text-xs font-medium text-[#DE6B9C] hover:text-[#f08ab5] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Tagesplan
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {todayMeals.length === 0 ? (
          <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <p className="text-sm font-medium text-[#F5EFF3]">
                Für heute ist noch kein Gericht eingeplant.
              </p>
              <p className="text-xs text-[#A896A3]">
                {topRescue
                  ? `Tipp aus deinem Vorrat: ${topRescue.recipe.title}${topRescue.recipe.prepTime ? ` (${topRescue.recipe.prepTime})` : ''}.`
                  : 'Erstelle einen Wochenplan oder nutze deine Vorräte spontan in Kochen.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {topRescue && (
                <button
                  type="button"
                  onClick={() =>
                    setOpenMealModal({
                      recipe: topRescue.recipe,
                      servings: topRescue.recipe.servings || 2,
                    })
                  }
                  className="h-9 px-3.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer sk-press"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Reste-Rezept ansehen
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('wochenplan')}
                className="h-9 px-3.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
              >
                Wochenplan öffnen
              </button>
            </div>
          </div>
        ) : (
          <ul className="divide-y divide-[#F5EFF3]/[0.07]">
            {todayMeals.map((meal) => {
              const targetTab: TabKey =
                meal.kind === 'planned' ? 'kochen' : meal.kind === 'batch' ? 'kalender' : 'wochenplan';
              return (
                <li key={meal.key} className="px-4 sm:px-5 py-3.5">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      {meal.iconKey ? (
                        <MealSlotIconBadge iconKey={meal.iconKey} size="sm" title={meal.label} />
                      ) : (
                        <span
                          className={`w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 ${
                            meal.isEaten
                              ? 'bg-[#6EC494]/15 text-[#6EC494]'
                              : meal.urgent
                                ? 'bg-[#6D214F]/45 text-[#DE6B9C]'
                                : 'bg-[#241B28] text-[#DE6B9C]'
                          }`}
                        >
                          {meal.isEaten ? (
                            <CheckCircle2 className="w-4 h-4" />
                          ) : (
                            <ChefHat className="w-4 h-4" />
                          )}
                        </span>
                      )}

                      <div className="min-w-0 flex-1 space-y-1">
                        <button
                          type="button"
                          onClick={() => onNavigate(targetTab)}
                          className="w-full text-left group cursor-pointer space-y-0.5"
                        >
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#A896A3] tabular-nums">
                            <span className="font-medium text-[#DE6B9C]">
                              {meal.time ? `${meal.time} · ${meal.label}` : meal.label}
                            </span>
                            {meal.prepTime && (
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {meal.prepTime}
                              </span>
                            )}
                            {meal.servings ? <span>{meal.servings} P.</span> : null}
                            {meal.isDraft && <span className="text-[#E4B45C]">Entwurf</span>}
                          </div>

                          <p
                            className={`text-sm sm:text-base font-medium truncate group-hover:text-[#F5D6E4] transition-colors ${
                              meal.isEaten || meal.isSkipped
                                ? 'text-[#A896A3] line-through'
                                : 'text-[#F5EFF3]'
                            }`}
                            title={meal.title}
                          >
                            {meal.title}
                          </p>

                          {!meal.isEaten && !meal.isSkipped && meal.ingredientStatus !== 'unknown' && (
                            <p
                              className={`text-xs ${
                                meal.ingredientStatus === 'all_ready'
                                  ? 'text-[#6EC494]'
                                  : 'text-[#E4B45C]'
                              }`}
                            >
                              {meal.ingredientStatus === 'all_ready'
                                ? `Alle Zutaten im Vorrat (${meal.readyCount}/${meal.necessaryCount})`
                                : `${meal.readyCount}/${meal.necessaryCount} Zutaten da · ${meal.missingItems.length} fehlt`}
                            </p>
                          )}
                        </button>

                        {/* Quick 1-tap add buttons right under ingredient readiness */}
                        {!meal.isEaten && !meal.isSkipped && meal.missingItems.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <span className="text-[11px] text-[#A896A3]">Fehlt:</span>
                            {meal.missingItems.slice(0, 4).map((miss) => {
                              const addKey = `miss-${meal.key}-${miss.name}`;
                              const added = Boolean(addedKeys[addKey]);
                              if (!onAddMissingIngredient) {
                                return (
                                  <span
                                    key={miss.name}
                                    className="text-[11px] text-[#E4B45C] bg-[#18121B] border border-[#E4B45C]/25 rounded-md px-2 py-0.5 truncate max-w-[180px]"
                                  >
                                    {miss.name}
                                  </span>
                                );
                              }
                              return (
                                <button
                                  key={miss.name}
                                  type="button"
                                  onClick={() => {
                                    onAddMissingIngredient(miss.name, miss.amount, miss.storeHint);
                                    markAdded(addKey);
                                  }}
                                  title={`${miss.name}${miss.amount ? ` (${miss.amount})` : ''} auf die Einkaufsliste setzen`}
                                  className={`h-6 px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 max-w-[200px] cursor-pointer transition-colors ${
                                    added
                                      ? 'bg-[#6EC494]/15 border-[#6EC494]/40 text-[#8CE0B0]'
                                      : 'bg-[#18121B] border-[#E4B45C]/30 text-[#F0CE86] hover:border-[#6EC494]/50 hover:text-[#F5EFF3]'
                                  }`}
                                >
                                  {added ? (
                                    <Check className="w-3 h-3 shrink-0" />
                                  ) : (
                                    <Plus className="w-3 h-3 shrink-0" />
                                  )}
                                  <span className="truncate">{added ? 'Auf Liste' : miss.name}</span>
                                </button>
                              );
                            })}
                            {meal.missingItems.length > 4 && (
                              <button
                                type="button"
                                onClick={() => onNavigate('wochenplan')}
                                className="text-[11px] text-[#DE6B9C] hover:underline cursor-pointer"
                              >
                                +{meal.missingItems.length - 4} weitere
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 pl-11 sm:pl-2">
                      {meal.isEaten ? (
                        <span className="h-8 px-3 rounded-lg bg-[#6EC494]/12 border border-[#6EC494]/35 text-xs font-medium text-[#8CE0B0] inline-flex items-center gap-1.5 sk-pop">
                          <Check className="w-3.5 h-3.5" />
                          Gekocht
                        </span>
                      ) : meal.slot && !meal.isSkipped ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              if (onStartCookingSlot) {
                                onStartCookingSlot(meal.slot!);
                              } else {
                                setOpenMealModal({
                                  slot: meal.slot!,
                                  recipe: slotToRecipeCard(meal.slot!),
                                  servings: meal.servings || meal.slot!.servings || 1,
                                });
                              }
                            }}
                            className="h-8 px-3 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap sk-press"
                          >
                            <ChefHat className="w-3.5 h-3.5" />
                            Kochen starten
                          </button>
                          {onMarkSlotCooked && (
                            <button
                              type="button"
                              onClick={() => onMarkSlotCooked(meal.slot!, meal.servings || 1)}
                              className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#6EC494]/55 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap sk-press"
                            >
                              <Check className="w-3.5 h-3.5 text-[#6EC494]" />
                              Gekocht{meal.servings ? ` (${meal.servings} P.)` : ''}
                            </button>
                          )}
                        </>
                      ) : meal.kind === 'planned' && meal.plannedRecipe ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              if (onStartCookingPlanned) {
                                onStartCookingPlanned(meal.plannedRecipe!);
                              } else {
                                setOpenMealModal({
                                  recipe: meal.plannedRecipe!.recipe,
                                  servings: meal.plannedRecipe!.recipe.servings || 1,
                                });
                              }
                            }}
                            className="h-8 px-3 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap sk-press"
                          >
                            <ChefHat className="w-3.5 h-3.5" />
                            Kochen starten
                          </button>
                          {onRemovePlanned && (
                            <button
                              type="button"
                              onClick={() => onRemovePlanned(meal.plannedRecipe!.id)}
                              aria-label={`${meal.title} aus Vormerkung entfernen`}
                              title="Aus Vormerkung entfernen"
                              className="w-8 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 hover:border-[#E66A6A]/55 text-[#A896A3] hover:text-[#E66A6A] inline-flex items-center justify-center cursor-pointer sk-press"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onNavigate(targetTab)}
                          className="h-8 px-3 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap sk-press"
                        >
                          <ChefHat className="w-3.5 h-3.5" />
                          Öffnen
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 4. Actionable 2-Column Support: Urgent Pantry + Shopping & Tomorrow */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Dringender Vorrat */}
        <section className="lg:col-span-7 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 flex flex-col overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#F5EFF3]/[0.08] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#F5EFF3]">Dringender Vorrat</h2>
              <p className="text-xs text-[#A896A3] mt-0.5 tabular-nums truncate">
                {inventorySummary.critical} kritisch · {inventorySummary.soon} bald · {inventorySummary.opened} offen
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('vorrat')}
              className="text-xs font-medium text-[#DE6B9C] hover:text-[#f08ab5] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Alle ({inventorySummary.total})
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {inventorySummary.priorityRows.length === 0 ? (
            <div className="p-6 text-center text-sm text-[#CFC1CB] flex-1">
              Dein Vorrat ist aktuell leer. Scanne einen Bon oder trage Artikel im Vorrat ein.
            </div>
          ) : (
            <ul className="divide-y divide-[#F5EFF3]/[0.07] flex-1">
              {inventorySummary.priorityRows.map(({ item, metrics, effStatus, shelfStable }) => {
                const effExpiry = metrics.effectiveExpiry;
                const diff = daysBetween(todayIso, effExpiry);
                const expiryText =
                  diff === null
                    ? 'MHD offen'
                    : diff < 0
                      ? `Abgelaufen (${formatShortDate(effExpiry)})`
                      : diff === 0
                        ? 'Heute fällig'
                        : diff === 1
                          ? 'Morgen fällig'
                          : `Bis ${formatShortDate(effExpiry)}`;
                const statusTone = shelfStable
                  ? 'text-[#A896A3]'
                  : effStatus === 'Kritisch (1-2 Tage)'
                    ? 'text-[#E66A6A]'
                    : effStatus === 'Bald (diese Woche)'
                      ? 'text-[#E4B45C]'
                      : 'text-[#A896A3]';
                const statusWord =
                  effStatus === 'Kritisch (1-2 Tage)'
                    ? 'Kritisch'
                    : effStatus === 'Bald (diese Woche)'
                      ? 'Bald'
                      : 'Haltbar';
                const stockInfo =
                  metrics.openSummaryLabel ||
                  metrics.compactLabel ||
                  `${item.quantity} × ${item.amount || 'Stk.'}`;
                const metaParts = [stockInfo, item.storageLocation].filter(Boolean);

                return (
                  <li key={item.id} className="px-4 sm:px-5 py-2.5 flex items-center gap-3">
                    <ProductGlyph
                      iconKey={item.iconKey || resolveIngredientIconKey(item.name)}
                      label={item.name}
                      amount={item.amount}
                      customImageDataUrl={item.customImageDataUrl}
                      size="sm"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-[#F5EFF3] truncate" title={item.name}>
                        {item.name}
                      </p>
                      <p className="text-xs text-[#A896A3] truncate tabular-nums">
                        {metaParts.join(' · ')}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={`text-xs font-medium tabular-nums ${statusTone}`}>{expiryText}</p>
                      <p className="text-[11px] text-[#A896A3]">
                        {metrics.hasOpened && !shelfStable ? `${statusWord} · geöffnet` : statusWord}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {onAddInventoryToShopping && (
                        <button
                          type="button"
                          onClick={() => {
                            onAddInventoryToShopping(item);
                            markAdded(`inv-${item.id}`);
                          }}
                          aria-label={`${item.name} auf Einkaufsliste setzen`}
                          title="Auf Einkaufsliste setzen"
                          className="w-8 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 hover:border-[#6EC494]/55 inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#6EC494] cursor-pointer"
                        >
                          {addedKeys[`inv-${item.id}`] ? (
                            <Check className="w-3.5 h-3.5 text-[#6EC494]" />
                          ) : (
                            <ShoppingCart className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onConsumeOne(item)}
                        aria-label={`Eine Einheit von ${item.name} verbrauchen`}
                        title="1 Einheit verbrauchen"
                        className="w-8 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 hover:border-[#C94B82]/55 inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Single Rescue Tip Footer (only when there are expiring/opened items to rescue) */}
          {topRescue && hasUrgentStockToRescue && (
            <div className="px-4 sm:px-5 py-3 border-t border-[#F5EFF3]/[0.08] bg-[#18121B] flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] text-[#6EC494]">
                  Reste-Tipp · rettet{' '}
                  {Array.from(new Set([...topRescue.urgentHits, ...topRescue.openHits]))
                    .slice(0, 3)
                    .join(', ') || 'Vorräte'}
                </p>
                <p className="text-xs sm:text-sm font-medium text-[#F5EFF3] truncate">
                  {topRescue.recipe.title}
                  {topRescue.recipe.prepTime ? ` · ${topRescue.recipe.prepTime}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setOpenMealModal({
                    recipe: topRescue.recipe,
                    servings: topRescue.recipe.servings || 2,
                  })
                }
                className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#6EC494]/40 hover:bg-[#6EC494]/15 text-xs font-medium text-[#8CE0B0] inline-flex items-center gap-1.5 shrink-0 cursor-pointer sk-press"
              >
                Ansehen
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          )}
        </section>

        {/* Right: Einkaufsliste kompakt + Morgen-Vorschau */}
        <div className="lg:col-span-5 flex flex-col gap-5">
          {/* Einkaufsliste kompakt */}
          <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 flex flex-col overflow-hidden flex-1">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#F5EFF3]/[0.08] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <ShoppingCart className="w-4 h-4 text-[#90C2F0] shrink-0" />
                <h2 className="text-sm font-semibold text-[#F5EFF3] truncate">
                  Einkaufsliste ({shoppingSummary.openCount})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('wochenplan')}
                className="text-xs font-medium text-[#DE6B9C] hover:text-[#f08ab5] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Öffnen
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {shoppingSummary.openCount === 0 ? (
              <div className="px-4 sm:px-5 py-5 flex items-center gap-2.5 text-xs text-[#A896A3] flex-1">
                <CheckCircle2 className="w-4 h-4 text-[#6EC494] shrink-0" />
                <span>Alles erledigt — keine offenen Artikel auf der Liste.</span>
              </div>
            ) : (
              <div className="p-4 sm:px-5 space-y-2.5 flex-1">
                <p className="text-xs text-[#A896A3] tabular-nums">
                  {shoppingSummary.storeCount || 1}{' '}
                  {shoppingSummary.storeCount === 1 ? 'Markt' : 'Märkte'}
                  {shoppingSummary.knownTotal > 0
                    ? ` · ca. ${formatMaybeMasked(shoppingSummary.knownTotal)}`
                    : ''}
                  {nextShoppingTrip
                    ? ` · Nächster Termin: ${
                        nextShoppingTrip.dateIso === todayIso ? 'heute' : nextShoppingTrip.dayLabel
                      }`
                    : ''}
                </p>
                <ul className="divide-y divide-[#F5EFF3]/[0.06] -mx-1">
                  {shoppingSummary.previewItems.map((entry) => (
                    <li key={entry.id} className="px-1 py-1.5 flex items-center justify-between gap-2 text-xs">
                      <span className="text-[#F5EFF3] truncate" title={entry.item}>
                        {entry.item}
                      </span>
                      <span className="text-[#A896A3] shrink-0 tabular-nums">
                        {entry.offerStore || entry.store}
                        {typeof entry.offerPrice === 'number'
                          ? ` · ${formatMaybeMasked(entry.offerPrice)}`
                          : ''}
                      </span>
                    </li>
                  ))}
                </ul>
                {shoppingSummary.openCount > 3 && (
                  <p className="text-[11px] text-[#A896A3] tabular-nums">
                    + {shoppingSummary.openCount - 3} weitere auf der Einkaufsliste
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Morgen (Vorschau) */}
          <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 overflow-hidden">
            <div className="px-4 sm:px-5 py-3 border-b border-[#F5EFF3]/[0.08] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <CalendarDays className="w-4 h-4 text-[#DE6B9C] shrink-0" />
                <h2 className="text-sm font-semibold text-[#F5EFF3] truncate">
                  Morgen ({formatShortDate(tomorrowPreview.dateIso)})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('kalender')}
                className="text-xs font-medium text-[#DE6B9C] hover:text-[#f08ab5] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Kalender
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="px-4 sm:px-5 py-3 space-y-1.5 text-xs">
              {tomorrowPreview.meals.length > 0 ? (
                <ul className="space-y-1">
                  {tomorrowPreview.meals.slice(0, 3).map((m, idx) => (
                    <li key={`${m.title}-${idx}`} className="flex items-baseline gap-2 min-w-0">
                      <span className="text-[#A896A3] shrink-0 tabular-nums">
                        {m.time || m.label}
                      </span>
                      <span className="text-[#F5EFF3] font-medium truncate" title={m.title}>
                        {m.title}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[#A896A3]">Noch kein Gericht für morgen geplant.</p>
              )}
              {(tomorrowPreview.thawNote || tomorrowPreview.shoppingTripNote) && (
                <div className="pt-1 border-t border-[#F5EFF3]/[0.06] space-y-0.5">
                  {tomorrowPreview.thawNote && (
                    <p className="text-[#E4B45C] truncate">{tomorrowPreview.thawNote}</p>
                  )}
                  {tomorrowPreview.shoppingTripNote && (
                    <p className="text-[#90C2F0] truncate">{tomorrowPreview.shoppingTripNote}</p>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* 5. Quiet Bottom Reference Strip: Budget & Angebote */}
      <section
        aria-label="Budget und passende Angebote"
        className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 overflow-hidden"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#F5EFF3]/[0.08]">
          {/* Restbudget Kochen */}
          <button
            type="button"
            onClick={() => onNavigate('budget')}
            className="lg:col-span-3 p-4 text-left hover:bg-[#241B28]/60 transition-colors cursor-pointer space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2 text-xs text-[#A896A3]">
              <span>Restbudget Kochen</span>
              <span className="tabular-nums">{maskAmounts ? '••%' : `${budgetRatio}%`}</span>
            </div>
            <p
              className={`text-xl font-semibold tracking-tight tabular-nums ${
                budgetOver ? 'text-[#E66A6A]' : 'text-[#F5EFF3]'
              }`}
            >
              {formatMaybeMasked(cookingPacing.monthRemaining)}
            </p>
            <div className="h-1.5 rounded-full bg-[#241B28] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  budgetOver ? 'bg-[#E66A6A]' : budgetRatio >= 85 ? 'bg-[#E4B45C]' : 'bg-[#6EC494]'
                }`}
                style={{ width: `${maskAmounts ? 0 : budgetRatio}%` }}
              />
            </div>
            <p className="text-[11px] text-[#A896A3] tabular-nums">
              {formatMaybeMasked(cookingPacing.weeklyTarget)} / Woche · {cookingPacing.daysRemaining} T. übrig
            </p>
          </button>

          {/* Monat gespart */}
          <button
            type="button"
            onClick={() => onNavigate('budget')}
            className="lg:col-span-3 p-4 text-left hover:bg-[#241B28]/60 transition-colors cursor-pointer space-y-1"
          >
            <div className="flex items-center justify-between gap-2 text-xs text-[#A896A3]">
              <span>Monat gespart</span>
              <PiggyBank className="w-3.5 h-3.5 text-[#6EC494]" />
            </div>
            <p className="text-xl font-semibold tracking-tight text-[#6EC494] tabular-nums">
              {!monthlySavingsSummary.hasData
                ? formatMaybeMasked(0)
                : `${monthlySavingsSummary.isEstimated && !maskAmounts ? 'ca. ' : ''}${formatMaybeMasked(monthlySavingsSummary.totalCombinedSavedEur)}`}
            </p>
            <p className="text-[11px] text-[#A896A3] tabular-nums">
              {!quarterlySavingsSummary.hasData
                ? `Quartal ${activeQuarter.label}: noch keine Daten`
                : quarterlySavingsSummary.isEstimate
                  ? `Quartal ${activeQuarter.label}: ${maskAmounts ? '' : 'ca. '}${formatMaybeMasked(quarterlySavingsSummary.estimatedQuarterSavedEur)}`
                  : `Quartal ${activeQuarter.label}: ${formatMaybeMasked(quarterlySavingsSummary.realizedSavedEur)}`}
            </p>
          </button>

          {/* Top Angebote */}
          <div className="lg:col-span-6 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[#A896A3] inline-flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-[#DE6B9C]" />
                Gute Angebote aktiv
              </span>
              <button
                type="button"
                onClick={() => onNavigate('angebote')}
                className="text-xs font-medium text-[#DE6B9C] hover:text-[#f08ab5] inline-flex items-center gap-1 cursor-pointer"
              >
                Alle Angebote
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
            {topOffers.length === 0 ? (
              <p className="text-xs text-[#A896A3]">
                Aktuell keine Angebote für deine Märkte geladen.
              </p>
            ) : (
              <ul className="divide-y divide-[#F5EFF3]/[0.06]">
                {topOffers.map((offer) => {
                  const pct = discountPercent(offer);
                  const appReq = resolveOfferAppRequirement(offer);
                  return (
                    <li key={offer.id} className="py-1.5 flex items-center justify-between gap-2.5 text-xs">
                      <span className="text-[#F5EFF3] truncate min-w-0 flex-1" title={offer.product}>
                        {offer.product}
                        <span className="text-[#A896A3]">
                          {' '}· {offer.store}
                          {pct > 0 ? ` (−${pct}%)` : ''}
                        </span>
                        {appReq && (
                          <span
                            title={`Preis nur mit ${formatOfferAppTagLabel(appReq)}`}
                            className="ml-1.5 inline-flex items-center gap-0.5 text-[10px] text-[#B8C4F0] align-middle"
                          >
                            <Smartphone className="w-2.5 h-2.5 shrink-0" />
                            {formatOfferAppTagLabel(appReq)}
                          </span>
                        )}
                      </span>
                      <div className="flex items-center gap-2 shrink-0 tabular-nums">
                        <span className="font-semibold text-[#F5EFF3]">
                          {formatMaybeMasked(offer.price)}
                        </span>
                        {onAddOfferToShopping && (
                          <button
                            type="button"
                            onClick={() => {
                              onAddOfferToShopping(offer);
                              markAdded(`off-${offer.id}`);
                            }}
                            aria-label={`${offer.product} auf Einkaufsliste setzen`}
                            title="Auf Einkaufsliste setzen"
                            className="w-7 h-7 rounded-md bg-[#241B28] border border-[#F5EFF3]/10 hover:border-[#6EC494]/55 inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#6EC494] cursor-pointer"
                          >
                            {addedKeys[`off-${offer.id}`] ? (
                              <Check className="w-3.5 h-3.5 text-[#6EC494]" />
                            ) : (
                              <ShoppingCart className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </section>

      <RecipeDetailModal
        open={Boolean(openMealModal)}
        onClose={() => setOpenMealModal(null)}
        slot={openMealModal?.slot ?? null}
        recipe={openMealModal?.recipe ?? null}
        inventory={inventory}
        initialServings={openMealModal?.servings}
        unitSystem={preferences.unitSystem ?? 'metric'}
        todayIso={todayIso}
        onAddIngredientsToShopping={
          onAddMissingIngredient
            ? (names) => {
                names.forEach((n) => onAddMissingIngredient(n, ''));
              }
            : undefined
        }
        onMarkCooked={
          openMealModal?.slot && onMarkSlotCooked
            ? (srv) => onMarkSlotCooked(openMealModal.slot!, srv)
            : undefined
        }
      />
    </div>
  );
});
