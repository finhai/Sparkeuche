import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChefHat,
  Copy,
  Eye,
  EyeOff,
  Inbox,
  Minus,
  PiggyBank,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Snowflake,
  Tag,
} from 'lucide-react';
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
import { computeStockMetrics } from '../lib/stock';
import type {
  CalendarDayEntry,
  CookedComponent,
  ExcludedRule,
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

export const HomeTab: React.FC<HomeTabProps> = ({
  inventory,
  inbox,
  shoppingList,
  offers,
  mealPlan,
  plannedRecipes,
  activePlanned,
  calendarDays = [],
  cookedComponents = [],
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
      budgetLimits: {
        'Kochen & Grundnahrungsmittel': cookingBudgetLimit,
        'Snacks, Süßes & Getränke': 0,
        'Auswärts / Bäcker / Sonstiges': 0,
        'Haushalt, Drogerie & Non-Food': 0,
      },
      expenses: [],
      receipts: [],
      cookedRecipes: [],
      savingsLog,
      preferences,
    }),
    [cookingBudgetLimit, savingsLog, preferences]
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

  const inventorySummary = useMemo(() => {
    let critical = 0;
    let soon = 0;
    let opened = 0;
    const enriched = inventory.map((item) => {
      const metrics = computeStockMetrics(item);
      if (item.status === 'Kritisch (1-2 Tage)') critical += 1;
      else if (item.status === 'Bald (diese Woche)') soon += 1;
      if (metrics.hasOpened) opened += 1;
      return { item, metrics };
    });

    enriched.sort((a, b) => {
      const urg = URGENCY_RANK[a.item.status] - URGENCY_RANK[b.item.status];
      if (urg !== 0) return urg;
      if (a.metrics.hasOpened !== b.metrics.hasOpened) return a.metrics.hasOpened ? -1 : 1;
      return (a.metrics.effectiveExpiry || '9999-12-31').localeCompare(
        b.metrics.effectiveExpiry || '9999-12-31'
      );
    });

    return {
      critical,
      soon,
      opened,
      total: inventory.length,
      priorityRows: enriched.slice(0, 6),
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

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#A896A3]">
            {formatHeadingDate(todayIso)} · {preferences.city || preferences.locationHint}
          </p>
          <h1 className="mt-1 font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
            Übersicht
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {inbox.length > 0 ? (
            <button
              type="button"
              onClick={() => onNavigate('inbox')}
              className="h-10 px-4 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-2"
            >
              <Inbox className="w-4 h-4" />
              Inbox prüfen ({inbox.length})
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('kochen')}
              className="h-10 px-4 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-2"
            >
              <ChefHat className="w-4 h-4" />
              Reste-Retter öffnen
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('vorrat')}
            className="h-10 px-3.5 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
          >
            Vorrat ({inventorySummary.total})
            <ArrowRight className="w-3.5 h-3.5 text-[#A896A3]" />
          </button>
          {onTogglePrivacyMask && (
            <button
              type="button"
              onClick={onTogglePrivacyMask}
              title={maskAmounts ? 'Euro-Beträge einblenden' : 'Euro-Beträge auf Übersicht diskret verbergen'}
              aria-label={maskAmounts ? 'Beträge einblenden' : 'Beträge diskret verbergen'}
              className={`h-10 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                maskAmounts
                  ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                  : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
              }`}
            >
              {maskAmounts ? <Eye className="w-3.5 h-3.5 text-[#DE6B9C]" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{maskAmounts ? 'Diskret an' : 'Diskret'}</span>
            </button>
          )}
        </div>
      </div>

      {onRespondSuggestion && preferenceSuggestions.length > 0 && (
        <PreferenceSuggestionCard
          suggestion={preferenceSuggestions[0]}
          onRespond={onRespondSuggestion}
          compact
        />
      )}

      {/* Today's calendar status & upcoming freezer thaw reminder */}
      {(nextThaw || (todayCalendar && (todayCalendar.dayMode !== 'normal' || todayCalendar.hasShopping || todayCalendar.skipStorageConsumption || todayComponent))) && (
        <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.08]">
          {todayCalendar &&
            (todayCalendar.dayMode !== 'normal' || todayCalendar.hasShopping || todayCalendar.skipStorageConsumption || todayComponent) && (
              <button
                type="button"
                onClick={() => onNavigate('kalender')}
                className="w-full px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left text-xs hover:bg-[#241B28]/60 transition-colors"
              >
                <span className="inline-flex flex-wrap items-center gap-2 text-[#CFC1CB]">
                  <CalendarDays className="w-3.5 h-3.5 text-[#DE6B9C] shrink-0" />
                  <strong className="font-medium text-[#F5EFF3]">
                    Heute: {getDayModeMeta(todayCalendar.dayMode).label}
                  </strong>
                  {todayCalendar.skipStorageConsumption ? (
                    <span>· Kein Verbrauch aus dem Vorrat</span>
                  ) : (
                    <span className="tabular-nums">
                      · {todayCalendar.servings} {todayCalendar.servings === 1 ? 'Person' : 'Personen'}
                      {todayComponent
                        ? ` · ${todayComponent.name}${todayCalendar.freshBase ? ` + ${todayCalendar.freshBase}` : ''}`
                        : ''}
                    </span>
                  )}
                  {todayCalendar.hasShopping && (
                    <span className="text-[#90C2F0]">
                      · Einkauf{todayCalendar.shoppingStore ? ` (${todayCalendar.shoppingStore})` : ''}
                      {todayCalendar.shoppingTime ? ` ${todayCalendar.shoppingTime}` : ''}
                    </span>
                  )}
                </span>
                <span className="text-[#DE6B9C] inline-flex items-center gap-1 shrink-0">
                  Kalender
                  <ArrowRight className="w-3 h-3" />
                </span>
              </button>
            )}
          {nextThaw && (
            <button
              type="button"
              onClick={() => onNavigate('kalender')}
              className="w-full px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left text-xs hover:bg-[#241B28]/60 transition-colors"
            >
              <span className="inline-flex flex-wrap items-center gap-2">
                <Snowflake className="w-3.5 h-3.5 text-[#E4B45C] shrink-0" />
                <span className="font-medium text-[#F0CE86]">
                  {nextThaw.thawOnIso <= todayIso
                    ? 'Heute Abend auftauen (19:00):'
                    : `Am ${formatShortDate(nextThaw.thawOnIso)} auftauen:`}
                </span>
                <span className="text-[#F5EFF3]">{nextThaw.component.name}</span>
                <span className="text-[#A896A3] tabular-nums">
                  ({nextThaw.component.containerVolumeMl} ml Dose für {formatShortDate(nextThaw.eatOnIso)})
                </span>
              </span>
              <span className="text-[#E4B45C] inline-flex items-center gap-1 shrink-0">
                Ansehen
                <ArrowRight className="w-3 h-3" />
              </span>
            </button>
          )}
        </section>
      )}

      {/* Primary KPI Strip — single hairline-divided container */}
      <section
        aria-label="Wichtige Kennzahlen"
        className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#F5EFF3]/[0.08] overflow-hidden"
      >
        <button
          type="button"
          onClick={() => onNavigate('vorrat')}
          className="p-5 text-left hover:bg-[#241B28]/70 transition-colors"
        >
          <p className="text-xs text-[#A896A3]">Jetzt verbrauchen</p>
          <p
            className={`mt-1.5 text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums ${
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
            kritisch · {inventorySummary.soon} diese Woche · {inventorySummary.opened} offen
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inbox')}
          className="p-5 text-left hover:bg-[#241B28]/70 transition-colors"
        >
          <p className="text-xs text-[#A896A3]">Offene Inbox</p>
          <p
            className={`mt-1.5 text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums ${
              inbox.length > 0 ? 'text-[#DE6B9C]' : 'text-[#F5EFF3]'
            }`}
          >
            {inbox.length}
          </p>
          <p className="mt-1 text-xs text-[#CFC1CB]">
            {inbox.length === 0
              ? 'Alle Handy-Scans geprüft'
              : inbox.length === 1
                ? 'Aufnahme wartet auf Freigabe'
                : 'Aufnahmen warten auf Freigabe'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('wochenplan')}
          className="p-5 text-left hover:bg-[#241B28]/70 transition-colors"
        >
          <p className="text-xs text-[#A896A3]">Einkaufsliste</p>
          <p className="mt-1.5 text-2xl sm:text-3xl font-semibold tracking-tight text-[#F5EFF3] tabular-nums">
            {shoppingSummary.openCount}
          </p>
          <p className="mt-1 text-xs text-[#CFC1CB] tabular-nums">
            {shoppingSummary.openCount === 0
              ? 'Nichts offen'
              : `${shoppingSummary.storeCount || 1} ${shoppingSummary.storeCount === 1 ? 'Markt' : 'Märkte'}${
                  shoppingSummary.knownTotal > 0 ? ` · ca. ${formatMaybeMasked(shoppingSummary.knownTotal)}` : ''
                }`}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('budget')}
          className="p-5 text-left hover:bg-[#241B28]/70 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-[#A896A3]">Restbudget Kochen</p>
            <span className="text-[11px] text-[#A896A3] tabular-nums">{maskAmounts ? '••%' : `${budgetRatio}% genutzt`}</span>
          </div>
          <p
            className={`mt-1.5 text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums ${
              budgetOver ? 'text-[#E66A6A]' : 'text-[#F5EFF3]'
            }`}
          >
            {formatMaybeMasked(cookingPacing.monthRemaining)}
          </p>
          <p className="mt-1 text-xs text-[#CFC1CB] tabular-nums">
            Ziel {formatMaybeMasked(cookingPacing.weeklyTarget)} / Woche · noch {cookingPacing.daysRemaining} Tage
          </p>
        </button>
      </section>

      {/* Monthly & Quarterly Savings Overview Strip */}
      <section
        aria-label="Ersparnis-Überblick"
        className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 px-5 py-3.5 flex flex-wrap items-center justify-between gap-4"
      >
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
          <div className="inline-flex items-center gap-2">
            <PiggyBank className="w-4 h-4 text-[#6EC494] shrink-0" />
            <span className="text-[#A896A3]">Monat {activeMonth}:</span>
            <span className="font-semibold text-[#6EC494] tabular-nums">
              {formatMaybeMasked(monthlySavingsSummary.totalCombinedSavedEur)} gespart
            </span>
            {monthlySavingsSummary.savingsGoalEur > 0 && (
              <span className="text-[#A896A3] tabular-nums">
                ({monthlySavingsSummary.goalProgressPct} % von {formatMaybeMasked(monthlySavingsSummary.savingsGoalEur)})
              </span>
            )}
          </div>
          <div className="inline-flex items-center gap-2">
            <span className="text-[#A896A3]">Quartal {activeQuarter.label}:</span>
            <span className="font-semibold text-[#F5EFF3] tabular-nums">
              {formatMaybeMasked(quarterlySavingsSummary.totalCombinedSavedEur)}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('budget')}
          className="text-xs font-medium text-[#DE6B9C] hover:text-[#f08ab5] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
        >
          Monats- &amp; Quartalsbilanz
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </section>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Priority Pantry & Next Cooking */}
        <div className="lg:col-span-7 space-y-6">
          <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 overflow-hidden">
            <div className="px-5 py-4 border-b border-[#F5EFF3]/[0.08] flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#F5EFF3]">Dringender Vorrat</h2>
                <p className="text-xs text-[#A896A3] mt-0.5">
                  Kritische, bald fällige und angebrochene Artikel zuerst.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('vorrat')}
                className="text-xs font-medium text-[#DE6B9C] hover:text-[#f08ab5] inline-flex items-center gap-1 whitespace-nowrap"
              >
                Alle ansehen
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {inventorySummary.priorityRows.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#CFC1CB]">
                Dein Vorrat ist aktuell leer. Fotografiere einen Kassenbon oder den Kühlschrank mit dem Handy.
              </div>
            ) : (
              <ul className="divide-y divide-[#F5EFF3]/[0.07]">
                {inventorySummary.priorityRows.map(({ item, metrics }) => {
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
                  const statusTone =
                    item.status === 'Kritisch (1-2 Tage)'
                      ? 'text-[#E66A6A]'
                      : item.status === 'Bald (diese Woche)'
                        ? 'text-[#E4B45C]'
                        : 'text-[#A896A3]';
                  const statusWord =
                    item.status === 'Kritisch (1-2 Tage)'
                      ? 'Kritisch'
                      : item.status === 'Bald (diese Woche)'
                        ? 'Bald'
                        : 'Haltbar';
                  const stockInfo =
                    metrics.openSummaryLabel ||
                    metrics.compactLabel ||
                    `${item.quantity} × ${item.amount || 'Stk.'}`;
                  const metaParts = [stockInfo, item.storageLocation].filter(Boolean);

                  return (
                    <li key={item.id} className="px-5 py-3 flex items-center gap-3.5">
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
                          {metrics.hasOpened ? `${statusWord} · geöffnet` : statusWord}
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
          </section>

          {/* Next Meal / Rescue Suggestion */}
          <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#F5EFF3]">
                  {activePlanned ? 'Als Nächstes geplant' : 'Reste-Tipp für heute'}
                </h2>
                <p className="text-xs text-[#A896A3] mt-0.5">
                  {activePlanned
                    ? `${plannedRecipes.length} ${plannedRecipes.length === 1 ? 'Gericht' : 'Gerichte'} in deiner Kochliste`
                    : todayPlanDay
                      ? `Wochenplan (${todayPlanDay.day}): ${todayPlanDay.mealTitle}`
                      : 'Abgestimmt auf dringende und offene Zutaten'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('kochen')}
                className="text-xs font-medium text-[#DE6B9C] hover:text-[#f08ab5] inline-flex items-center gap-1 whitespace-nowrap"
              >
                Zum Kochen
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {activePlanned ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1 border-t border-[#F5EFF3]/[0.07]">
                <div className="space-y-1 min-w-0">
                  <p className="font-serif text-lg font-medium text-[#F5EFF3] truncate">
                    {activePlanned.recipe.title}
                  </p>
                  <p className="text-xs text-[#CFC1CB] tabular-nums">
                    {activePlanned.recipe.prepTime} · {activePlanned.recipe.servings} Portionen ·{' '}
                    {activePlanned.recipe.cuisine}
                  </p>
                  {activePlanned.recipe.usedIngredients.length > 0 && (
                    <p className="text-xs text-[#A896A3] truncate">
                      Nutzt: {activePlanned.recipe.usedIngredients.slice(0, 5).join(', ')}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('kochen')}
                  className="h-9 px-3.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 shrink-0"
                >
                  <ChefHat className="w-3.5 h-3.5" />
                  Zubereitung öffnen
                </button>
              </div>
            ) : topRescue ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1 border-t border-[#F5EFF3]/[0.07]">
                <div className="space-y-1 min-w-0">
                  <p className="font-serif text-lg font-medium text-[#F5EFF3] truncate">
                    {topRescue.recipe.title}
                  </p>
                  <p className="text-xs text-[#CFC1CB] tabular-nums">
                    {topRescue.recipe.prepTime} · {topRescue.recipe.servings} Portionen
                    {topRescue.recipe.estimatedExtraCostEur > 0
                      ? ` · ca. ${formatEur(topRescue.recipe.estimatedExtraCostEur)} Zukauf`
                      : ' · alles im Vorrat'}
                  </p>
                  {(topRescue.urgentHits.length > 0 || topRescue.openHits.length > 0) && (
                    <p className="text-xs text-[#6EC494] truncate">
                      Rettet: {Array.from(new Set([...topRescue.urgentHits, ...topRescue.openHits])).slice(0, 5).join(', ')}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onPlanRecipe(topRescue.recipe);
                    onNavigate('kochen');
                  }}
                  className="h-9 px-3.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 shrink-0"
                >
                  Für heute planen
                </button>
              </div>
            ) : (
              <p className="text-xs text-[#A896A3] pt-2 border-t border-[#F5EFF3]/[0.07]">
                Sobald Vorräte vorhanden sind, schlägt SparKüche hier passende Reste-Rezepte vor.
              </p>
            )}
          </section>
        </div>

        {/* Right: Phone Inbox, Best Offers, Phone Companion Advice */}
        <div className="lg:col-span-5 space-y-6">
          {/* Staged Inbox Snapshot */}
          <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 overflow-hidden">
            <div className="px-5 py-4 border-b border-[#F5EFF3]/[0.08] flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-[#F5EFF3]">Eingang vom Handy</h2>
              <button
                type="button"
                onClick={() => onNavigate('inbox')}
                className="text-xs font-medium text-[#DE6B9C] hover:text-[#f08ab5] inline-flex items-center gap-1 whitespace-nowrap"
              >
                Zur Inbox
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {inbox.length === 0 ? (
              <p className="px-5 py-5 text-xs text-[#A896A3]">
                Keine offenen Scans. Neue Handy-Fotos erscheinen nach der automatischen Erkennung direkt hier.
              </p>
            ) : (
              <ul className="divide-y divide-[#F5EFF3]/[0.07]">
                {inbox.slice(0, 4).map((entry) => {
                  const count = entry.scanType === 'flyer' ? entry.offers.length : entry.items.length;
                  const unit = entry.scanType === 'flyer' ? 'Angebote' : 'Artikel';
                  const total =
                    entry.scanType === 'receipt'
                      ? entry.cookingTotalEur + entry.snacksTotalEur + entry.otherFoodTotalEur
                      : 0;
                  return (
                    <li key={entry.id} className="px-5 py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#F5EFF3] truncate">{entry.sourceLabel}</p>
                        <p className="text-xs text-[#A896A3] tabular-nums">
                          {formatDetectedScanLabel(entry.scanType)} · {count} {unit}
                          {total > 0 ? ` · ${formatEur(total)}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate('inbox')}
                        className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] shrink-0"
                      >
                        Prüfen
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Best Active Offers */}
          <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 overflow-hidden">
            <div className="px-5 py-4 border-b border-[#F5EFF3]/[0.08] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Tag className="w-3.5 h-3.5 text-[#DE6B9C]" />
                <h2 className="text-sm font-semibold text-[#F5EFF3]">Gute Angebote aktiv</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('angebote')}
                className="text-xs font-medium text-[#DE6B9C] hover:text-[#f08ab5] inline-flex items-center gap-1 whitespace-nowrap"
              >
                Alle Angebote
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {topOffers.length === 0 ? (
              <p className="px-5 py-5 text-xs text-[#A896A3]">
                Aktuell keine Angebote für deine gewählten Märkte geladen.
              </p>
            ) : (
              <ul className="divide-y divide-[#F5EFF3]/[0.07]">
                {topOffers.map((offer) => {
                  const pct = discountPercent(offer);
                  return (
                    <li key={offer.id} className="px-5 py-3 flex items-center gap-3">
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
          </section>

          {/* Phone-Only Capture Recommendation */}
          <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#6D214F]/35 border border-[#C94B82]/30 flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4 text-[#DE6B9C]" />
              </div>
              <div className="space-y-1 min-w-0">
                <h2 className="text-sm font-semibold text-[#F5EFF3]">Scannen läuft über das Handy</h2>
                <p className="text-xs text-[#CFC1CB] leading-relaxed">
                  Nutze dein Smartphone für Fotos von Kassenbons, Vorrat, Kühlschrank, Prospekten oder Barcodes —
                  hochkant mit einer Hand und ohne vorherige Auswahl. SparKüche ordnet alles automatisch ein.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onSwitchToMobile}
                className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 hover:border-[#C94B82]/55 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
              >
                <Smartphone className="w-3.5 h-3.5 text-[#DE6B9C]" />
                Handy-Modus
              </button>
              <button
                type="button"
                onClick={() => void handleCopyMobileLink()}
                className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 hover:border-[#C94B82]/45 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-[#6EC494]" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedLink ? 'Kopiert' : 'Link kopieren'}
              </button>
              {shoppingSummary.openCount > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('wochenplan')}
                  className="ml-auto text-xs text-[#A896A3] hover:text-[#F5EFF3] inline-flex items-center gap-1"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  Liste ({shoppingSummary.openCount})
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
