import React, { memo, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChefHat,
  Copy,
  Eye,
  EyeOff,
  HelpCircle,
  Inbox,
  Minus,
  PiggyBank,
  ShoppingCart,
  Smartphone,
  Snowflake,
  Tag,
  X,
} from 'lucide-react';
import { MealSlotIconBadge } from '../components/MealSlotIcon';
import { PreferenceSuggestionCard } from '../components/PreferenceSuggestionCard';
import { ProductGlyph } from '../components/ProductGlyph';
import { computeMonthlyAnalytics, computeQuarterlyAnalytics, getQuarterFromMonth } from '../lib/analytics';
import {
  formatEur,
  rankRescueRecipes,
  resolveIngredientIconKey,
  storeMatches,
} from '../lib/domain';
import { formatDetectedScanLabel } from '../lib/imageOrientation';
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
  onSwitchToMobile: () => void;
  onConsumeOne: (item: InventoryItem) => void;
  onAddInventoryToShopping?: (item: InventoryItem) => void;
  onAddOfferToShopping?: (offer: WeeklyOffer) => void;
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
  onSwitchToMobile,
  onConsumeOne,
  onAddInventoryToShopping,
  onAddOfferToShopping,
  onPlanRecipe,
  onTogglePrivacyMask,
  preferenceSuggestions = [],
  onRespondSuggestion,
}) => {
  const [copiedLink, setCopiedLink] = useState(false);
  const [addedKeys, setAddedKeys] = useState<Record<string, boolean>>({});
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
    }, 1600);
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
  const nextThaw = useMemo(
    () => collectThawReminders(calendarDays, cookedComponents, todayIso, 2)[0] ?? null,
    [calendarDays, cookedComponents, todayIso]
  );
  const todayComponent = useMemo(
    () =>
      todayCalendar?.componentId
        ? cookedComponents.find((c) => c.id === todayCalendar.componentId) ?? null
        : null,
    [todayCalendar, cookedComponents]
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
      doneCount: shoppingList.length - open.length,
      knownTotal,
      storeCount: stores.size,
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
    return ranked[0] ?? null;
  }, [
    recipeCatalog,
    inventory,
    preferences.diet,
    preferences.cuisines,
    preferences.cookingStyles,
    preferences.preferredFoods,
    excludedRules,
    todayIso,
  ]);

  const todayPlanDay = useMemo(() => {
    if (!mealPlan?.days?.length) return null;
    return mealPlan.days.find((d) => d.dateIso === todayIso) ?? mealPlan.days[0];
  }, [mealPlan, todayIso]);

  const dueTodayRecipes = useMemo(() => {
    type DueRecipeItem = {
      key: string;
      title: string;
      meta: string;
      prepTime?: string;
      targetTab: TabKey;
      urgent?: boolean;
      iconKey?: import('../lib/types').MealSlotIconKey;
    };
    const out: DueRecipeItem[] = [];
    const seen = new Set<string>();
    const pushUnique = (item: DueRecipeItem) => {
      const norm = item.title.trim().toLowerCase();
      if (!norm || seen.has(norm)) return;
      seen.add(norm);
      out.push(item);
    };

    if (activePlanned && (!activePlanned.cookDate || activePlanned.cookDate <= todayIso)) {
      pushUnique({
        key: `active-${activePlanned.id}`,
        title: activePlanned.recipe.title,
        meta: activePlanned.priority === 'hoch' ? 'Aktiv geplant · Dringend' : 'Aktiv zum Kochen',
        prepTime: activePlanned.recipe.prepTime,
        targetTab: 'kochen',
        urgent: activePlanned.priority === 'hoch',
      });
    }

    for (const pr of plannedRecipes) {
      if (pr.cookDate && pr.cookDate.slice(0, 10) === todayIso) {
        pushUnique({
          key: `planned-${pr.id}`,
          title: pr.recipe.title,
          meta: pr.priority === 'hoch' ? 'Heute eingeplant · Dringend' : 'Heute eingeplant',
          prepTime: pr.recipe.prepTime,
          targetTab: 'kochen',
          urgent: pr.priority === 'hoch',
        });
      }
    }

    const strictTodayPlan = mealPlan?.days?.find((d) => d.dateIso === todayIso) ?? null;
    if (strictTodayPlan) {
      for (const slot of strictTodayPlan.slots ?? []) {
        if (slot.title?.trim()) {
          pushUnique({
            key: `slot-${slot.id}`,
            title: slot.title.trim(),
            meta: [slot.label, slot.time].filter(Boolean).join(' · '),
            prepTime: slot.prepTime,
            targetTab: 'wochenplan',
            iconKey: slot.iconKey,
          });
        }
      }
      if ((strictTodayPlan.slots?.length ?? 0) === 0 && strictTodayPlan.mealTitle?.trim()) {
        pushUnique({
          key: `day-${strictTodayPlan.dateIso}`,
          title: strictTodayPlan.mealTitle.trim(),
          meta: 'Heute im Wochenplan',
          prepTime: strictTodayPlan.prepTime,
          targetTab: 'wochenplan',
        });
      }
    }

    return out;
  }, [activePlanned, plannedRecipes, mealPlan, todayIso]);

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

    return [...pool]
      .sort((a, b) => {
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
      })
      .slice(0, 4);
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

  async function handleCopyMobileLink() {
    if (typeof window === 'undefined' || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/?view=mobile`);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // Clipboard unavailable
    }
  }

  const hasTodayCalendarBar = Boolean(
    nextThaw ||
      nextShoppingTrip ||
      (todayCalendar &&
        (todayCalendar.dayMode !== 'normal' ||
          todayCalendar.hasShopping ||
          todayCalendar.skipStorageConsumption ||
          todayComponent))
  );

  const todaySlots = todayPlanDay?.slots ?? [];

  return (
    <div className="space-y-6">
      {/* Page Heading */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#A896A3]">
            {formatHeadingDate(todayIso)} · {preferences.city || preferences.locationHint}
          </p>
          <h1 className="mt-0.5 font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
            Übersicht
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => toggleQuickGuide(!showQuickGuide)}
            title="Kurzanleitung zu den 4 Schritten in SparKüche ein-/ausblenden"
            aria-expanded={showQuickGuide}
            className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
              showQuickGuide
                ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5 text-[#DE6B9C]" />
            <span>{showQuickGuide ? 'Kurzhilfe aus' : 'Kurzhilfe'}</span>
          </button>
          {onTogglePrivacyMask && (
            <button
              type="button"
              onClick={onTogglePrivacyMask}
              title={maskAmounts ? 'Euro-Beträge einblenden' : 'Euro-Beträge auf Übersicht diskret verbergen'}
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
          {inbox.length > 0 ? (
            <button
              type="button"
              onClick={() => onNavigate('inbox')}
              className="h-9 px-4 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Inbox className="w-4 h-4" />
              Inbox prüfen ({inbox.length})
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('wochenplan')}
              className="h-9 px-4 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-2 whitespace-nowrap"
            >
              <ChefHat className="w-4 h-4" />
              Wochenplan öffnen
            </button>
          )}
        </div>
      </div>

      {showQuickGuide && (() => {
        const plannedDaysCount = (mealPlan?.days ?? []).filter(
          (d) => Boolean(d.mealTitle) || (d.slots?.length ?? 0) > 0
        ).length;
        const planConfirmed = mealPlan?.reviewStatus === 'confirmed';
        const step2Active = plannedDaysCount === 0;
        const step3Active = plannedDaysCount > 0 && (!planConfirmed || shoppingSummary.openCount > 0);
        return (
          <section
            aria-label="Dein SparKüche-Ablauf in 3 Schritten"
            className="rounded-xl bg-[#1D1620] border border-[#C94B82]/35 p-4 sm:p-5 space-y-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#F5EFF3]">
                  Dein SparKüche-Ablauf in 3 Schritten
                </h2>
                <p className="text-xs text-[#A896A3] mt-0.5">
                  Alles startet bei deinem Vorrat — der Wochenplan kauft nur das nach, was wirklich fehlt.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onNavigate('kalender')}
                  className="h-7 px-2.5 rounded-md bg-[#18121B] border border-[#F5EFF3]/10 hover:border-[#C94B82]/45 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1 cursor-pointer"
                >
                  Auswärts-Tage im Kalender →
                </button>
                <button
                  type="button"
                  onClick={() => toggleQuickGuide(false)}
                  aria-label="Kurzhilfe schließen"
                  className="h-7 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[11px] font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  Verstanden
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
              <button
                type="button"
                onClick={() => onNavigate(inbox.length > 0 ? 'inbox' : 'vorrat')}
                className="text-left rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 hover:border-[#C94B82]/45 p-3 flex flex-col justify-between gap-2 transition-colors cursor-pointer"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-[#F5EFF3]">1. Vorrat &amp; Scans prüfen</p>
                    <span className="text-[10px] font-medium text-[#6EC494] tabular-nums">
                      {inventorySummary.total} erfasst
                    </span>
                  </div>
                  <p className="text-[#CFC1CB] leading-relaxed">
                    So weiß der Planer, welche Reste zuerst weg müssen und was bereits zu Hause ist.
                  </p>
                </div>
                <span className="text-[11px] font-medium text-[#DE6B9C] inline-flex items-center gap-1">
                  {inbox.length > 0
                    ? `${inbox.length} in Inbox prüfen`
                    : inventorySummary.critical > 0
                      ? `${inventorySummary.critical} kritische Artikel ansehen`
                      : 'Vorrat ansehen'}
                  <ArrowRight className="w-3 h-3" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('wochenplan')}
                className={`text-left rounded-lg bg-[#18121B] border p-3 flex flex-col justify-between gap-2 transition-colors cursor-pointer ${
                  step2Active
                    ? 'border-[#C94B82]/65 ring-1 ring-[#C94B82]/30'
                    : 'border-[#F5EFF3]/10 hover:border-[#C94B82]/45'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-[#F5EFF3]">
                      2. Wochenplan ({Math.max(1, preferences.servings || 1)} P.)
                    </p>
                    <span
                      className={`text-[10px] font-medium tabular-nums ${
                        plannedDaysCount > 0 ? 'text-[#6EC494]' : 'text-[#DE6B9C]'
                      }`}
                    >
                      {plannedDaysCount > 0
                        ? `${plannedDaysCount} Tage · ${planConfirmed ? 'Bestätigt' : 'Entwurf'}`
                        : 'Nächster Schritt'}
                    </span>
                  </div>
                  <p className="text-[#CFC1CB] leading-relaxed">
                    Verplant zuerst Kritisches &amp; Angebote — mit exakten Mengen pro Gericht.
                  </p>
                </div>
                <span className="text-[11px] font-medium text-[#DE6B9C] inline-flex items-center gap-1">
                  {plannedDaysCount > 0 ? 'Plan & Zutaten prüfen' : 'Jetzt Woche planen'}
                  <ArrowRight className="w-3 h-3" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate(shoppingSummary.openCount > 0 ? 'wochenplan' : 'kochen')}
                className={`text-left rounded-lg bg-[#18121B] border p-3 flex flex-col justify-between gap-2 transition-colors cursor-pointer ${
                  step3Active
                    ? 'border-[#6EC494]/55'
                    : 'border-[#F5EFF3]/10 hover:border-[#C94B82]/45'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-[#F5EFF3]">3. Einkaufen &amp; Kochen</p>
                    <span className="text-[10px] font-medium text-[#CFC1CB] tabular-nums">
                      {shoppingSummary.openCount > 0 ? `${shoppingSummary.openCount} offen` : 'Liste sauber'}
                    </span>
                  </div>
                  <p className="text-[#CFC1CB] leading-relaxed">
                    Einkaufsliste füllt sich erst nach Plan-Bestätigung; beim Abhaken bucht Kochen den Vorrat ab.
                  </p>
                </div>
                <span className="text-[11px] font-medium text-[#6EC494] inline-flex items-center gap-1">
                  {shoppingSummary.openCount > 0
                    ? `Einkaufsliste (${shoppingSummary.openCount}) öffnen`
                    : 'Spontan Kochen / Reste'}
                  <ArrowRight className="w-3 h-3" />
                </span>
              </button>
            </div>
          </section>
        );
      })()}

      {onRespondSuggestion && preferenceSuggestions.length > 0 && (
        <PreferenceSuggestionCard
          suggestion={preferenceSuggestions[0]}
          onRespond={onRespondSuggestion}
          compact
        />
      )}

      {/* Unified Primary KPI + Savings Ledger Strip */}
      <section
        aria-label="Haushalt auf einen Blick"
        className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 overflow-hidden"
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#F5EFF3]/[0.08]">
          <button
            type="button"
            onClick={() => onNavigate('vorrat')}
            className="p-4 sm:p-5 text-left hover:bg-[#241B28]/70 transition-colors"
          >
            <p className="text-xs text-[#A896A3]">Vorrat kritisch</p>
            <p
              className={`mt-1 text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums ${
                inventorySummary.critical > 0
                  ? 'text-[#E66A6A]'
                  : inventorySummary.soon > 0
                    ? 'text-[#E4B45C]'
                    : 'text-[#6EC494]'
              }`}
            >
              {inventorySummary.critical}
            </p>
            <p className="mt-1 text-xs text-[#CFC1CB] tabular-nums">
              {inventorySummary.soon} bald fällig · {inventorySummary.opened} offen · {inventorySummary.total} gesamt
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('wochenplan')}
            className="p-4 sm:p-5 text-left hover:bg-[#241B28]/70 transition-colors"
          >
            <p className="text-xs text-[#A896A3]">Einkaufsliste</p>
            <p className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-[#F5EFF3] tabular-nums">
              {shoppingSummary.openCount}
            </p>
            <p className="mt-1 text-xs text-[#CFC1CB] tabular-nums">
              {shoppingSummary.openCount === 0
                ? 'Alles erledigt'
                : `${shoppingSummary.storeCount || 1} ${shoppingSummary.storeCount === 1 ? 'Markt' : 'Märkte'}${
                    shoppingSummary.knownTotal > 0 ? ` · ca. ${formatMaybeMasked(shoppingSummary.knownTotal)}` : ''
                  }`}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('budget')}
            className="p-4 sm:p-5 text-left hover:bg-[#241B28]/70 transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-[#A896A3]">Restbudget Kochen</p>
              <span className="text-[11px] text-[#A896A3] tabular-nums">
                {maskAmounts ? '••%' : `${budgetRatio}%`}
              </span>
            </div>
            <p
              className={`mt-1 text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums ${
                budgetOver ? 'text-[#E66A6A]' : 'text-[#F5EFF3]'
              }`}
            >
              {formatMaybeMasked(cookingPacing.monthRemaining)}
            </p>
            <p className="mt-1 text-xs text-[#CFC1CB] tabular-nums">
              {formatMaybeMasked(cookingPacing.weeklyTarget)} / Woche · {cookingPacing.daysRemaining} T. übrig
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('budget')}
            className="p-4 sm:p-5 text-left hover:bg-[#241B28]/70 transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-[#A896A3]">Monat gespart</p>
              <PiggyBank className="w-3.5 h-3.5 text-[#6EC494]" />
            </div>
            <p className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-[#6EC494] tabular-nums">
              {!monthlySavingsSummary.hasData
                ? formatMaybeMasked(0)
                : `${monthlySavingsSummary.isEstimated && !maskAmounts ? 'ca. ' : ''}${formatMaybeMasked(monthlySavingsSummary.totalCombinedSavedEur)}`}
            </p>
            <p className="mt-1 text-xs text-[#CFC1CB] tabular-nums">
              {!quarterlySavingsSummary.hasData
                ? `Quartal ${activeQuarter.label}: noch keine Daten`
                : quarterlySavingsSummary.isEstimate
                  ? `Quartal ${activeQuarter.label}: ${maskAmounts ? '' : 'ca. '}${formatMaybeMasked(quarterlySavingsSummary.estimatedQuarterSavedEur)}`
                  : `Quartal ${activeQuarter.label}: ${formatMaybeMasked(quarterlySavingsSummary.realizedSavedEur)}`}
            </p>
          </button>
        </div>

        {/* Today's Meals & Calendar Context integrated neatly below the KPI strip */}
        {(hasTodayCalendarBar || todaySlots.length > 0 || todayPlanDay?.mealTitle || activePlanned) && (
          <div className="border-t border-[#F5EFF3]/[0.08] bg-[#18121B] px-4 sm:px-5 py-3.5 space-y-3">
            {hasTodayCalendarBar && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
                {todayCalendar &&
                  (todayCalendar.dayMode !== 'normal' ||
                    todayCalendar.hasShopping ||
                    todayCalendar.skipStorageConsumption ||
                    todayComponent) && (
                    <button
                      type="button"
                      onClick={() => onNavigate('kalender')}
                      className="inline-flex flex-wrap items-center gap-1.5 text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                    >
                      <CalendarDays className="w-3.5 h-3.5 text-[#DE6B9C] shrink-0" />
                      <strong className="font-medium text-[#F5EFF3]">
                        Heute: {getDayModeMeta(todayCalendar.dayMode).label}
                      </strong>
                      {todayComponent && (
                        <span>
                          · {todayComponent.name}
                          {todayCalendar.freshBase ? ` + ${todayCalendar.freshBase}` : ''}
                        </span>
                      )}
                      {todayCalendar.hasShopping && (
                        <span className="text-[#90C2F0]">
                          · Einkauf {todayCalendar.shoppingStore || ''}
                          {todayCalendar.shoppingTime ? ` ${todayCalendar.shoppingTime}` : ''}
                        </span>
                      )}
                    </button>
                  )}
                {nextThaw && (
                  <button
                    type="button"
                    onClick={() => onNavigate('kalender')}
                    className="inline-flex flex-wrap items-center gap-1.5 text-xs hover:underline cursor-pointer"
                  >
                    <Snowflake className="w-3.5 h-3.5 text-[#E4B45C] shrink-0" />
                    <span className="font-medium text-[#F0CE86]">
                      {nextThaw.thawOnIso <= todayIso
                        ? 'Heute auftauen (19:00):'
                        : `Am ${formatShortDate(nextThaw.thawOnIso)} auftauen:`}
                    </span>
                    <span className="text-[#F5EFF3]">{nextThaw.component.name}</span>
                  </button>
                )}
                {nextShoppingTrip && (
                  <button
                    type="button"
                    onClick={() => onNavigate('wochenplan')}
                    className="inline-flex flex-wrap items-center gap-1.5 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                  >
                    <ShoppingCart className="w-3.5 h-3.5 text-[#90C2F0] shrink-0" />
                    <span className="font-medium text-[#90C2F0]">
                      {nextShoppingTrip.dateIso === todayIso
                        ? 'Heute einkaufen:'
                        : `Einkauf ${nextShoppingTrip.dayLabel}:`}
                    </span>
                    <span className="tabular-nums text-[#F5EFF3]">
                      {nextShoppingTrip.itemKeys.length} Art. ({nextShoppingTrip.freshCount} frisch
                      {nextShoppingTrip.estimatedEur > 0 ? ` · ${formatMaybeMasked(nextShoppingTrip.estimatedEur)}` : ''})
                    </span>
                  </button>
                )}
              </div>
            )}

            {todaySlots.length > 0 ? (
              <div className="space-y-2">
                {mealPlan?.reviewStatus === 'draft' && (
                  <p className="text-[11px] text-[#E4B45C]">
                    Wochenplan-Entwurf aktiv — prüfe Rezepte &amp; Mengen im Wochenplan, bevor deine Einkaufsliste gefüllt wird.
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3 min-w-0 flex-1">
                    {todaySlots.map((slot) => {
                      const details = (slot.ingredientDetails ?? []).filter((d) => d.necessary);
                      const readyCount = details.filter(
                        (d) => !d.alreadyInWeekShopping && (d.status === 'vorrat' || d.status === 'ersetzt')
                      ).length;
                      const allInPantry = details.length > 0 && readyCount === details.length;
                      return (
                        <button
                          key={slot.id}
                          type="button"
                          onClick={() => onNavigate('wochenplan')}
                          className="inline-flex items-center gap-2 rounded-lg bg-[#120F14]/45 hover:bg-[#241B28]/80 px-2.5 py-1.5 text-left transition-colors cursor-pointer"
                        >
                          <MealSlotIconBadge iconKey={slot.iconKey} size="sm" title={slot.label} />
                          <span className="min-w-0">
                            <span className="block text-[10px] text-[#A896A3] tabular-nums">
                              {slot.label} · {slot.time}
                              {details.length > 0 && (
                                <span className={allInPantry ? ' text-[#6EC494] font-medium' : ' text-[#CFC1CB]'}>
                                  {allInPantry ? ' · ✓ Vorrat bereit' : ` · ${readyCount}/${details.length} da`}
                                </span>
                              )}
                            </span>
                            <span className="block text-xs font-medium text-[#F5EFF3] truncate max-w-[200px]">
                              {slot.title}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('wochenplan')}
                    className="text-xs font-medium text-[#DE6B9C] hover:text-[#f08ab5] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Tagesplan &amp; Zutaten prüfen
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (todayPlanDay?.mealTitle || activePlanned) ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#CFC1CB]">
                  <span className="text-[#A896A3]">Heute geplant: </span>
                  <strong className="font-medium text-[#F5EFF3]">
                    {activePlanned ? activePlanned.recipe.title : todayPlanDay?.mealTitle}
                  </strong>
                  {todayPlanDay?.prepTime ? ` · ${todayPlanDay.prepTime}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate(activePlanned ? 'kochen' : 'wochenplan')}
                  className="font-medium text-[#DE6B9C] hover:text-[#f08ab5] inline-flex items-center gap-1 cursor-pointer"
                >
                  {activePlanned ? 'Zubereitung öffnen' : 'Zum Wochenplan'}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {dueTodayRecipes.length > 0 && (
        <section
          aria-label="Heute fällige Rezepte"
          className="rounded-xl bg-[#1D1620] border border-[#C94B82]/35 overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-[#F5EFF3]/[0.08] flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#F5EFF3]">
                Heute fällige Rezepte ({dueTodayRecipes.length})
              </h2>
              <p className="text-xs text-[#A896A3] mt-0.5">
                Gerichte, die für heute eingeplant oder zum Kochen bereit sind.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(dueTodayRecipes[0].targetTab)}
              className="text-xs font-medium text-[#DE6B9C] hover:text-[#f08ab5] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              {dueTodayRecipes[0].targetTab === 'kochen' ? 'Kochen öffnen' : 'Wochenplan'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <ul className="divide-y divide-[#F5EFF3]/[0.07]">
            {dueTodayRecipes.map((entry) => (
              <li key={entry.key}>
                <button
                  type="button"
                  onClick={() => onNavigate(entry.targetTab)}
                  className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#241B28]/70 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {entry.iconKey ? (
                      <MealSlotIconBadge iconKey={entry.iconKey} size="sm" title={entry.meta} />
                    ) : (
                      <span
                        className={`w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 ${
                          entry.urgent
                            ? 'bg-[#6D214F]/45 text-[#DE6B9C]'
                            : 'bg-[#241B28] text-[#DE6B9C]'
                        }`}
                      >
                        <ChefHat className="w-4 h-4" />
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#F5EFF3] truncate">{entry.title}</p>
                      <p className="text-xs text-[#A896A3] truncate tabular-nums">
                        {entry.meta}
                        {entry.prepTime ? ` · ${entry.prepTime}` : ''}
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#A896A3] shrink-0" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Main 2-Column Balanced Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Priority Pantry & Integrated Rescue Recipe */}
        <section className="lg:col-span-7 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 flex flex-col overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#F5EFF3]/[0.08] flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#F5EFF3]">Dringender Vorrat</h2>
              <p className="text-xs text-[#A896A3] mt-0.5">
                Kritische, bald fällige und angebrochene Vorräte zuerst.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('vorrat')}
              className="text-xs font-medium text-[#DE6B9C] hover:text-[#f08ab5] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              Alle ({inventorySummary.total})
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {inventorySummary.priorityRows.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#CFC1CB] flex-1">
              Dein Vorrat ist aktuell leer. Scanne einen Kassenbon oder den Kühlschrank mit dem Handy.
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
                  <li key={item.id} className="px-5 py-2.5 flex items-center gap-3">
                    <ProductGlyph
                      iconKey={item.iconKey || resolveIngredientIconKey(item.name)}
                      label={item.name}
                      amount={item.amount}
                      customImageDataUrl={item.customImageDataUrl}
                      size="sm"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-[#F5EFF3] truncate">{item.name}</p>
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
                          className="w-8 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 hover:border-[#6EC494]/55 inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#6EC494]"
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
                        className="w-8 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 hover:border-[#C94B82]/55 inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3]"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Integrated Rescue Recipe Footer */}
          <div className="px-5 py-3.5 border-t border-[#F5EFF3]/[0.08] bg-[#18121B] flex flex-wrap items-center justify-between gap-3">
            {activePlanned ? (
              <>
                <div className="min-w-0">
                  <p className="text-[11px] text-[#A896A3]">
                    Als Nächstes in der Kochliste ({plannedRecipes.length})
                  </p>
                  <p className="text-sm font-medium text-[#F5EFF3] truncate">
                    {activePlanned.recipe.title} · {activePlanned.recipe.prepTime}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('kochen')}
                  className="h-8 px-3 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <ChefHat className="w-3.5 h-3.5" />
                  Kochen starten
                </button>
              </>
            ) : topRescue ? (
              <>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] text-[#6EC494]">
                    Reste-Tipp · rettet{' '}
                    {Array.from(new Set([...topRescue.urgentHits, ...topRescue.openHits]))
                      .slice(0, 3)
                      .join(', ') || 'Vorräte'}
                  </p>
                  <p className="text-sm font-medium text-[#F5EFF3] truncate">
                    {topRescue.recipe.title} · {topRescue.recipe.prepTime}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onPlanRecipe(topRescue.recipe);
                    onNavigate('kochen');
                  }}
                  className="h-8 px-3 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  Für heute planen
                </button>
              </>
            ) : (
              <p className="text-xs text-[#A896A3]">
                Sobald Vorräte eingetragen sind, empfiehlt SparKüche passende Reste-Rezepte.
              </p>
            )}
          </div>
        </section>

        {/* Right: Active Top Offers + Compact Inbox / Phone Capture */}
        <section className="lg:col-span-5 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 flex flex-col overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#F5EFF3]/[0.08] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Tag className="w-3.5 h-3.5 text-[#DE6B9C]" />
              <h2 className="text-sm font-semibold text-[#F5EFF3]">Gute Angebote aktiv</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('angebote')}
              className="text-xs font-medium text-[#DE6B9C] hover:text-[#f08ab5] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              Alle Angebote
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {topOffers.length === 0 ? (
            <p className="px-5 py-6 text-xs text-[#A896A3] flex-1">
              Aktuell keine Angebote für deine gewählten Märkte geladen.
            </p>
          ) : (
            <ul className="divide-y divide-[#F5EFF3]/[0.07] flex-1">
              {topOffers.map((offer) => {
                const pct = discountPercent(offer);
                return (
                  <li key={offer.id} className="px-5 py-2.5 flex items-center gap-3">
                    <ProductGlyph
                      iconKey={offer.iconKey || resolveIngredientIconKey(offer.product)}
                      label={offer.product}
                      amount={offer.unit}
                      customImageDataUrl={offer.imageUrl}
                      size="sm"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-[#F5EFF3] truncate">{offer.product}</p>
                      <p className="text-xs text-[#A896A3] truncate">
                        {offer.store}
                        {offer.unit ? ` · ${offer.unit}` : ''}
                        {pct > 0 ? ` · −${pct}%` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <p className="text-sm font-semibold text-[#F5EFF3]">{formatEur(offer.price)}</p>
                      {offer.originalPrice && offer.originalPrice > offer.price && (
                        <p className="text-[11px] text-[#A896A3] line-through">
                          {formatEur(offer.originalPrice)}
                        </p>
                      )}
                    </div>
                    {onAddOfferToShopping && (
                      <button
                        type="button"
                        onClick={() => {
                          onAddOfferToShopping(offer);
                          markAdded(`off-${offer.id}`);
                        }}
                        aria-label={`${offer.product} auf Einkaufsliste setzen`}
                        title="Auf Einkaufsliste setzen"
                        className="w-8 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 hover:border-[#6EC494]/55 inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#6EC494] shrink-0"
                      >
                        {addedKeys[`off-${offer.id}`] ? (
                          <Check className="w-3.5 h-3.5 text-[#6EC494]" />
                        ) : (
                          <ShoppingCart className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {/* Compact Inbox + Quick Mobile Capture Footer */}
          <div className="border-t border-[#F5EFF3]/[0.08] bg-[#18121B] px-5 py-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#F5EFF3] flex items-center gap-1.5">
                <Inbox className="w-3.5 h-3.5 text-[#DE6B9C]" />
                Handy-Inbox ({inbox.length})
              </span>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={onSwitchToMobile}
                  className="text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Smartphone className="w-3 h-3 text-[#DE6B9C]" />
                  Handy koppeln
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyMobileLink()}
                  className="text-[#A896A3] hover:text-[#F5EFF3] inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedLink ? <Check className="w-3 h-3 text-[#6EC494]" /> : <Copy className="w-3 h-3" />}
                  {copiedLink ? 'Kopiert' : 'Link'}
                </button>
                {inbox.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onNavigate('inbox')}
                    className="font-medium text-[#DE6B9C] hover:text-[#f08ab5] inline-flex items-center gap-1 cursor-pointer"
                  >
                    Prüfen
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
            {inbox.length > 0 ? (
              <div className="divide-y divide-[#F5EFF3]/[0.06] -mx-2">
                {inbox.slice(0, 2).map((entry) => {
                  const count = entry.scanType === 'flyer' ? entry.offers.length : entry.items.length;
                  const unit = entry.scanType === 'flyer' ? 'Angebote' : 'Artikel';
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => onNavigate('inbox')}
                      className="w-full text-left flex items-center justify-between gap-2 rounded-md hover:bg-[#241B28]/70 px-2 py-1.5 text-xs transition-colors cursor-pointer"
                    >
                      <span className="font-medium text-[#F5EFF3] truncate">{entry.sourceLabel}</span>
                      <span className="text-[#A896A3] shrink-0 tabular-nums">
                        {formatDetectedScanLabel(entry.scanType)} · {count} {unit}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-[11px] text-[#A896A3]">
                Keine offenen Scans — Bons &amp; Vorratsfotos direkt am Handy erfassen.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
});
