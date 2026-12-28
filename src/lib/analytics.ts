import {
  BUDGET_CATEGORIES,
  calculateBudgetPacing,
  computeDiscountPercent,
  formatEur,
  isNonFoodOfferCategory,
  isReceiptNoiseLabel,
  sanitizeReceiptStoreLabel,
} from './domain';
import { computeStockMetrics, isShelfStableNonCriticalItem } from './stock';
import { matchesWithSynonyms } from './smartPlanner';
import type {
  AppState,
  BudgetCategory,
  ExpenseEntry,
  InventoryCategory,
  InventoryItem,
  PrivacyPreferences,
  SavingsEntry,
  SavingsKind,
  ScopeMode,
  StapleRule,
  StorageLocation,
} from './types';

export const DEFAULT_PRIVACY_PREFERENCES: PrivacyPreferences = {
  maskAmountsOnHome: false,
  hideSensitiveNotes: false,
  excludeExternalImageEnrichment: false,
  localOnlyStrict: true,
  defaultScope: 'household',
  autoPurgeReceiptsDays: 0,
  lowDeviceStorage: true,
};

export const SAVINGS_KIND_LABELS: Record<SavingsKind, string> = {
  offer_discount: 'Angebots-Rabatte',
  basket_swap: 'Markt- & Korbwechsel',
  rescued_food: 'Vorrat gerettet (MHD)',
  home_cooked: 'Selbst gekocht statt Auswärts',
  manual_goal: 'Eigene Sparbuchung',
};

export const SAVINGS_KIND_SHORT: Record<SavingsKind, string> = {
  offer_discount: 'Rabatt',
  basket_swap: 'Wechsel',
  rescued_food: 'Gerettet',
  home_cooked: 'Gekocht',
  manual_goal: 'Manuell',
};

const MONTH_NAMES = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
];

export function formatMonthNameDe(yearMonth: string): string {
  const [y, m] = yearMonth.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return yearMonth;
  return `${MONTH_NAMES[(m - 1 + 12) % 12]} ${y}`;
}

export function formatShortMonthNameDe(yearMonth: string): string {
  const [, m] = yearMonth.split('-').map(Number);
  if (!Number.isFinite(m)) return yearMonth;
  return MONTH_NAMES[(m - 1 + 12) % 12].slice(0, 3);
}

export function shiftYearMonth(yearMonth: string, delta: number): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const d = new Date(Date.UTC(y || 2026, (m || 1) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export interface QuarterMeta {
  year: number;
  quarter: 1 | 2 | 3 | 4;
  key: string;
  label: string;
  months: [string, string, string];
}

export function parseQuarterKey(quarterKey: string): QuarterMeta {
  const match = quarterKey.match(/^(\d{4})-Q([1-4])$/);
  const year = match ? Number(match[1]) : 2026;
  const quarter = (match ? Number(match[2]) : 4) as 1 | 2 | 3 | 4;
  const startMonth = (quarter - 1) * 3 + 1;
  const months: [string, string, string] = [
    `${year}-${String(startMonth).padStart(2, '0')}`,
    `${year}-${String(startMonth + 1).padStart(2, '0')}`,
    `${year}-${String(startMonth + 2).padStart(2, '0')}`,
  ];
  return {
    year,
    quarter,
    key: `${year}-Q${quarter}`,
    label: `Q${quarter} ${year}`,
    months,
  };
}

export function getQuarterFromMonth(yearMonth: string): QuarterMeta {
  const [y, m] = yearMonth.split('-').map(Number);
  const year = Number.isFinite(y) ? y : 2026;
  const month = Number.isFinite(m) ? Math.min(12, Math.max(1, m)) : 12;
  const quarter = (Math.floor((month - 1) / 3) + 1) as 1 | 2 | 3 | 4;
  return parseQuarterKey(`${year}-Q${quarter}`);
}

export function shiftQuarterKey(quarterKey: string, delta: number): string {
  const meta = parseQuarterKey(quarterKey);
  const abs = meta.year * 4 + (meta.quarter - 1) + delta;
  const nextYear = Math.floor(abs / 4);
  const nextQ = (((abs % 4) + 4) % 4) + 1;
  return `${nextYear}-Q${nextQ}`;
}

function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

function matchesScope(itemScope: ScopeMode | undefined, filter: 'all' | ScopeMode): boolean {
  if (filter === 'all') return true;
  const effective: ScopeMode = itemScope ?? 'household';
  return effective === filter;
}

function normalizeStoreLabel(raw: string): string {
  const cleaned = raw
    .replace(/\s*·\s*(?:Kassenbon|Bon vom.*|Manuell|Vorratseinkauf|Frische.*|Vormonat.*).*$/i, '')
    .replace(/\s+(?:Filiale|Markt|Nr\.?)\s*#?\d+.*$/i, '')
    .trim();
  if (!cleaned) return 'Sonstige';
  if (isReceiptNoiseLabel(cleaned)) {
    const sanitized = sanitizeReceiptStoreLabel(cleaned);
    return sanitized === 'Unbekannter Markt' ? 'Sonstige' : sanitized;
  }
  return cleaned;
}

function storeGroupingKey(label: string): string {
  return label
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '');
}

export interface CategoryBreakdownItem {
  category: BudgetCategory;
  limit: number;
  spent: number;
  remaining: number;
  sharePct: number;
  usedPct: number;
  daysRemaining: number;
  weeklyTarget: number;
  dailyTarget: number;
  isOver: boolean;
}

export interface StoreSpendItem {
  store: string;
  spent: number;
  txCount: number;
  avgBasketEur: number;
  sharePct: number;
}

export interface DailySpendPoint {
  day: number;
  dateIso: string;
  daySpent: number;
  cumulativeSpent: number;
  idealPaceEur: number;
}

export interface MonthlyAnalyticsResult {
  yearMonth: string;
  label: string;
  isCurrentMonth: boolean;
  isFutureMonth: boolean;
  hasData: boolean;
  hasExpenseData: boolean;
  isEstimated: boolean;
  elapsedDays: number;
  daysInMonth: number;
  daysRemaining: number;
  elapsedPct: number;
  totalLimit: number;
  totalSpent: number;
  monthRemaining: number;
  budgetUsedPct: number;
  budgetSavedEur: number;
  realizedBudgetSavedEur: number;
  projectedBudgetSavedEur: number;
  projectedMonthEndSpentEur: number;
  trackedSavingsEur: number;
  realizedCombinedSavedEur: number;
  totalCombinedSavedEur: number;
  dealSavingsRatePct: number;
  savingsGoalEur: number;
  goalProgressPct: number;
  savingsByKind: Record<SavingsKind, number>;
  savingsEntries: SavingsEntry[];
  categoryBreakdown: CategoryBreakdownItem[];
  storeLeaderboard: StoreSpendItem[];
  dailySpendCurve: DailySpendPoint[];
  txCount: number;
  receiptCount: number;
  receiptsTotalEur: number;
  receiptDeltaEur: number;
  mealsCookedCount: number;
  avgExpenseEur: number;
  dailyAvgSpentEur: number;
  dailyTargetRemainingEur: number;
  weeklyTargetRemainingEur: number;
  momDeltaEur: number | null;
  momDeltaPct: number | null;
  momIsPartialComparison: boolean;
}

export function computeMonthlyAnalytics(
  state: Pick<
    AppState,
    'budgetLimits' | 'expenses' | 'receipts' | 'cookedRecipes' | 'savingsLog' | 'preferences'
  >,
  yearMonth: string,
  todayIso: string,
  scopeFilter: 'all' | ScopeMode = 'all'
): MonthlyAnalyticsResult {
  const currentMonth = todayIso.slice(0, 7);
  const isCurrentMonth = yearMonth === currentMonth;
  const isFutureMonth = yearMonth > currentMonth;

  const monthExpenses = state.expenses.filter(
    (e) => e.spentAt.startsWith(yearMonth) && matchesScope(e.scope, scopeFilter)
  );
  const prevMonth = shiftYearMonth(yearMonth, -1);
  const prevExpenses = state.expenses.filter(
    (e) => e.spentAt.startsWith(prevMonth) && matchesScope(e.scope, scopeFilter)
  );
  const prevSpent = round2(prevExpenses.reduce((sum, e) => sum + e.amountEur, 0));

  const totalLimit = round2(
    BUDGET_CATEGORIES.reduce((sum, cat) => sum + (state.budgetLimits[cat] ?? 0), 0)
  );
  const totalSpent = round2(monthExpenses.reduce((sum, e) => sum + e.amountEur, 0));
  const monthRemaining = round2(totalLimit - totalSpent);

  // Elapsed days for projection (stabilize early-month pacing with min 5-day divisor so Day 1 doesn't explode)
  const [y, m] = yearMonth.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y || 2026, m || 12, 0)).getUTCDate();
  const elapsedDays = isCurrentMonth
    ? Math.max(1, Math.min(daysInMonth, Number(todayIso.slice(8, 10)) || 1))
    : isFutureMonth
      ? 0
      : daysInMonth;
  const daysRemaining = isFutureMonth
    ? daysInMonth
    : isCurrentMonth
      ? Math.max(1, daysInMonth - elapsedDays + 1)
      : 0;
  const elapsedPct = daysInMonth > 0 ? Math.round((elapsedDays / daysInMonth) * 100) : 0;

  const dailyAvgSpentEur = elapsedDays > 0 ? round2(totalSpent / elapsedDays) : 0;
  const projectionDivisor = isCurrentMonth ? Math.max(5, elapsedDays) : Math.max(1, elapsedDays);
  const projectedMonthEndSpentEur = isCurrentMonth
    ? round2((totalSpent / projectionDivisor) * daysInMonth)
    : totalSpent;
  const budgetUsedPct = totalLimit > 0 ? Math.round((totalSpent / totalLimit) * 100) : 0;
  const dailyTargetRemainingEur =
    daysRemaining > 0 ? round2(Math.max(0, monthRemaining) / daysRemaining) : 0;
  const weeklyTargetRemainingEur =
    daysRemaining > 0
      ? round2(Math.max(0, monthRemaining) / Math.max(1, daysRemaining / 7))
      : 0;

  const savingsEntries = (state.savingsLog ?? []).filter(
    (s) => s.dateIso.startsWith(yearMonth) && matchesScope(s.scope, scopeFilter)
  );
  const monthReceipts = state.receipts.filter((r) => r.scannedAt.startsWith(yearMonth));
  const receiptCount = monthReceipts.length;
  const receiptsTotalEur = round2(
    monthReceipts.reduce(
      (sum, r) => sum + (r.cookingTotalEur || 0) + (r.snacksTotalEur || 0) + (r.otherFoodTotalEur || 0),
      0
    )
  );
  const receiptDeltaEur = round2(totalSpent - receiptsTotalEur);
  const mealsCookedCount = state.cookedRecipes.filter((c) => c.cookedAt.startsWith(yearMonth)).length;

  const hasExpenseData = monthExpenses.length > 0;
  const hasData =
    hasExpenseData || savingsEntries.length > 0 || receiptCount > 0 || mealsCookedCount > 0;

  // Budget underspend:
  // - Future months: 0
  // - Closed past months: actual remaining ONLY if expenses were recorded in that month (no ghost budget savings on empty months)
  // - Current unfinished month: realized budget underspend is 0 until month-end; projected underspend uses stabilized divisor
  const realizedBudgetSavedEur =
    !isCurrentMonth && !isFutureMonth && hasExpenseData
      ? round2(Math.max(0, monthRemaining))
      : 0;
  const projectedBudgetSavedEur = isFutureMonth
    ? 0
    : isCurrentMonth
      ? totalSpent > 0
        ? round2(Math.max(0, totalLimit - projectedMonthEndSpentEur))
        : 0
      : realizedBudgetSavedEur;
  const budgetSavedEur = projectedBudgetSavedEur;
  const isEstimated = isCurrentMonth && projectedBudgetSavedEur > 0;

  const savingsByKind: Record<SavingsKind, number> = {
    offer_discount: 0,
    basket_swap: 0,
    rescued_food: 0,
    home_cooked: 0,
    manual_goal: 0,
  };
  for (const s of savingsEntries) {
    savingsByKind[s.kind] = round2(savingsByKind[s.kind] + s.amountEur);
  }
  const trackedSavingsEur = round2(savingsEntries.reduce((sum, s) => sum + s.amountEur, 0));
  const realizedCombinedSavedEur = round2(trackedSavingsEur + realizedBudgetSavedEur);
  const totalCombinedSavedEur = round2(trackedSavingsEur + budgetSavedEur);
  const dealBaseline = totalSpent + trackedSavingsEur;
  const dealSavingsRatePct =
    dealBaseline > 0 ? Math.min(100, Math.round((trackedSavingsEur / dealBaseline) * 100)) : 0;

  const savingsGoalEur = Math.max(1, state.preferences.monthlySavingsGoalEur ?? 65);
  const goalProgressPct = Math.min(100, Math.round((totalCombinedSavedEur / savingsGoalEur) * 100));

  const categoryBreakdown: CategoryBreakdownItem[] = BUDGET_CATEGORIES.map((cat) => {
    const spent = round2(
      monthExpenses
        .filter((e) => e.budgetCategory === cat)
        .reduce((sum, e) => sum + e.amountEur, 0)
    );
    const limit = state.budgetLimits[cat] ?? 0;
    const pacing = calculateBudgetPacing(limit, spent, yearMonth, todayIso);
    const dailyTarget =
      pacing.daysRemaining > 0 ? round2(Math.max(0, pacing.monthRemaining) / pacing.daysRemaining) : 0;
    return {
      category: cat,
      limit,
      spent,
      remaining: pacing.monthRemaining,
      sharePct: totalSpent > 0 ? Math.round((spent / totalSpent) * 100) : 0,
      usedPct: limit > 0 ? Math.round((spent / limit) * 100) : spent > 0 ? 100 : 0,
      daysRemaining: pacing.daysRemaining,
      weeklyTarget: pacing.weeklyTarget,
      dailyTarget,
      isOver: pacing.monthRemaining < 0,
    };
  });

  // Case-insensitive canonical store grouping so 'lidl' and 'Lidl · Bon' never split into duplicates
  const storeMap = new Map<string, { display: string; spent: number; txCount: number }>();
  for (const exp of monthExpenses) {
    const store = normalizeStoreLabel(exp.source);
    const key = storeGroupingKey(store) || 'sonstige';
    const cur = storeMap.get(key) ?? { display: store, spent: 0, txCount: 0 };
    const preferNew =
      cur.display === 'Sonstige' ||
      store.length < cur.display.length ||
      (store.length === cur.display.length &&
        /^[a-zäöü]/.test(cur.display) &&
        /^[A-ZÄÖÜ]/.test(store));
    storeMap.set(key, {
      display: preferNew ? store : cur.display,
      spent: round2(cur.spent + exp.amountEur),
      txCount: cur.txCount + 1,
    });
  }
  const storeLeaderboard: StoreSpendItem[] = Array.from(storeMap.values())
    .map((info) => ({
      store: info.display,
      spent: info.spent,
      txCount: info.txCount,
      avgBasketEur: info.txCount > 0 ? round2(info.spent / info.txCount) : 0,
      sharePct: totalSpent > 0 ? Math.round((info.spent / totalSpent) * 100) : 0,
    }))
    .sort((a, b) => b.spent - a.spent);

  // Build cumulative daily spending curve vs. linear ideal pace
  const spendByDay = new Map<number, number>();
  for (const exp of monthExpenses) {
    const dayNum = Number(exp.spentAt.slice(8, 10));
    if (Number.isFinite(dayNum) && dayNum >= 1 && dayNum <= daysInMonth) {
      spendByDay.set(dayNum, round2((spendByDay.get(dayNum) ?? 0) + exp.amountEur));
    }
  }
  const dailySpendCurve: DailySpendPoint[] = [];
  let running = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const daySpent = spendByDay.get(d) ?? 0;
    running = round2(running + daySpent);
    dailySpendCurve.push({
      day: d,
      dateIso: `${yearMonth}-${String(d).padStart(2, '0')}`,
      daySpent,
      cumulativeSpent: running,
      idealPaceEur: daysInMonth > 0 ? round2((totalLimit * d) / daysInMonth) : 0,
    });
  }

  const momDeltaEur = prevExpenses.length > 0 ? round2(totalSpent - prevSpent) : null;
  const momDeltaPct =
    prevExpenses.length > 0 && prevSpent > 0
      ? Math.round(((totalSpent - prevSpent) / prevSpent) * 100)
      : null;
  const momIsPartialComparison = isCurrentMonth && elapsedDays < daysInMonth;

  return {
    yearMonth,
    label: formatMonthNameDe(yearMonth),
    isCurrentMonth,
    isFutureMonth,
    hasData,
    hasExpenseData,
    isEstimated,
    elapsedDays,
    daysInMonth,
    daysRemaining,
    elapsedPct,
    totalLimit,
    totalSpent,
    monthRemaining,
    budgetUsedPct,
    budgetSavedEur,
    realizedBudgetSavedEur,
    projectedBudgetSavedEur,
    projectedMonthEndSpentEur,
    trackedSavingsEur,
    realizedCombinedSavedEur,
    totalCombinedSavedEur,
    dealSavingsRatePct,
    savingsGoalEur,
    goalProgressPct,
    savingsByKind,
    savingsEntries,
    categoryBreakdown,
    storeLeaderboard,
    dailySpendCurve,
    txCount: monthExpenses.length,
    receiptCount,
    receiptsTotalEur,
    receiptDeltaEur,
    mealsCookedCount,
    avgExpenseEur: monthExpenses.length > 0 ? round2(totalSpent / monthExpenses.length) : 0,
    dailyAvgSpentEur,
    dailyTargetRemainingEur,
    weeklyTargetRemainingEur,
    momDeltaEur,
    momDeltaPct,
    momIsPartialComparison,
  };
}

export interface QuarterlyMonthPoint {
  yearMonth: string;
  shortLabel: string;
  label: string;
  hasData: boolean;
  isCurrentMonth: boolean;
  isFutureMonth: boolean;
  isEstimated: boolean;
  totalSpent: number;
  totalLimit: number;
  budgetSavedEur: number;
  trackedSavingsEur: number;
  realizedCombinedSavedEur: number;
  totalCombinedSavedEur: number;
  txCount: number;
  mealsCookedCount: number;
}

export interface QuarterlyAnalyticsResult {
  quarterKey: string;
  label: string;
  prevQuarterKey: string;
  months: QuarterlyMonthPoint[];
  hasData: boolean;
  monthsWithDataCount: number;
  isEstimate: boolean;
  totalLimit: number;
  activeMonthsLimit: number;
  totalSpent: number;
  budgetUsedPct: number;
  budgetSavedEur: number;
  trackedSavingsEur: number;
  realizedSavedEur: number;
  estimatedQuarterSavedEur: number;
  totalCombinedSavedEur: number;
  savingsRatePct: number;
  dealSavingsRatePct: number;
  avgMonthlySpentEur: number;
  totalTxCount: number;
  totalReceiptsCount: number;
  totalMealsCooked: number;
  rescuedEventsCount: number;
  dealEventsCount: number;
  savingsByKind: Record<SavingsKind, number>;
  categoryBreakdown: CategoryBreakdownItem[];
  storeLeaderboard: StoreSpendItem[];
  spentDeltaVsPrevEur: number | null;
  spentDeltaVsPrevPct: number | null;
  savedDeltaVsPrevEur: number | null;
}

export function computeQuarterlyAnalytics(
  state: Pick<
    AppState,
    'budgetLimits' | 'expenses' | 'receipts' | 'cookedRecipes' | 'savingsLog' | 'preferences'
  >,
  quarterKey: string,
  todayIso: string,
  scopeFilter: 'all' | ScopeMode = 'all'
): QuarterlyAnalyticsResult {
  const meta = parseQuarterKey(quarterKey);
  const prevQuarterKey = shiftQuarterKey(meta.key, -1);

  const monthlyResults = meta.months.map((ym) =>
    computeMonthlyAnalytics(state, ym, todayIso, scopeFilter)
  );

  const activeMonths = monthlyResults.filter((m) => !m.isFutureMonth);
  const monthsWithData = monthlyResults.filter((m) => m.hasData);
  const monthsWithDataCount = monthsWithData.length;
  const hasData = monthsWithDataCount > 0;
  const hasInProgressOrFutureMonth = monthlyResults.some((m) => m.isCurrentMonth || m.isFutureMonth);
  const isEstimate = hasInProgressOrFutureMonth;

  const totalLimit = round2(monthlyResults.reduce((sum, m) => sum + m.totalLimit, 0));
  const totalSpent = round2(monthlyResults.reduce((sum, m) => sum + m.totalSpent, 0));
  const budgetSavedEur = round2(monthlyResults.reduce((sum, m) => sum + m.budgetSavedEur, 0));
  const trackedSavingsEur = round2(monthlyResults.reduce((sum, m) => sum + m.trackedSavingsEur, 0));
  const realizedSavedEur = round2(
    monthlyResults.reduce((sum, m) => sum + m.realizedCombinedSavedEur, 0)
  );
  const totalCombinedSavedEur = round2(budgetSavedEur + trackedSavingsEur);

  // Approximate quarterly savings when the quarter / current month is not yet done:
  // - Past empty months (before tracking started) contribute 0 € instead of full budget limits.
  // - Closed past months with data contribute their actual realized savings.
  // - The current unfinished month contributes its projected month-end savings (using >= 5 elapsed days to stabilize early-month pacing).
  // - Remaining future months in the quarter are approximated from the average observed monthly pace.
  let estimatedQuarterSavedEur = realizedSavedEur;
  if (!hasData) {
    estimatedQuarterSavedEur = 0;
  } else if (hasInProgressOrFutureMonth) {
    let closedWithDataTotal = 0;
    let currentMonthApprox = 0;
    let observedCount = 0;
    for (const m of monthlyResults) {
      if (m.isFutureMonth) continue;
      if (m.isCurrentMonth) {
        if (m.hasData) {
          // Match the current month's displayed totalCombinedSavedEur exactly so month rows always sum to the KPI card
          currentMonthApprox = m.totalCombinedSavedEur;
          observedCount += 1;
        }
      } else if (m.hasData) {
        closedWithDataTotal = round2(closedWithDataTotal + m.realizedCombinedSavedEur);
        observedCount += 1;
      }
    }
    const futureMonthCount = monthlyResults.filter((m) => m.isFutureMonth).length;
    const avgObservedMonthlyApprox =
      observedCount > 0 ? round2((closedWithDataTotal + currentMonthApprox) / observedCount) : 0;
    const futureApprox = round2(avgObservedMonthlyApprox * futureMonthCount);
    estimatedQuarterSavedEur = round2(closedWithDataTotal + currentMonthApprox + futureApprox);
  }

  const savingsByKind: Record<SavingsKind, number> = {
    offer_discount: 0,
    basket_swap: 0,
    rescued_food: 0,
    home_cooked: 0,
    manual_goal: 0,
  };
  let rescuedEventsCount = 0;
  let dealEventsCount = 0;
  for (const m of monthlyResults) {
    (Object.keys(savingsByKind) as SavingsKind[]).forEach((k) => {
      savingsByKind[k] = round2(savingsByKind[k] + m.savingsByKind[k]);
    });
    for (const s of m.savingsEntries) {
      if (s.kind === 'rescued_food') rescuedEventsCount += 1;
      if (s.kind === 'offer_discount' || s.kind === 'basket_swap') dealEventsCount += 1;
    }
  }

  const categoryBreakdown: CategoryBreakdownItem[] = BUDGET_CATEGORIES.map((cat) => {
    const spent = round2(
      monthlyResults.reduce(
        (sum, m) => sum + (m.categoryBreakdown.find((c) => c.category === cat)?.spent ?? 0),
        0
      )
    );
    const limit = round2((state.budgetLimits[cat] ?? 0) * 3);
    const activeCatLimit = round2((state.budgetLimits[cat] ?? 0) * Math.max(1, monthsWithDataCount));
    return {
      category: cat,
      limit,
      spent,
      remaining: round2(limit - spent),
      sharePct: totalSpent > 0 ? Math.round((spent / totalSpent) * 100) : 0,
      usedPct: activeCatLimit > 0 ? Math.round((spent / activeCatLimit) * 100) : 0,
      daysRemaining: 0,
      weeklyTarget: 0,
      dailyTarget: 0,
      isOver: spent > limit,
    };
  });

  const storeMap = new Map<string, { display: string; spent: number; txCount: number }>();
  for (const m of monthlyResults) {
    for (const st of m.storeLeaderboard) {
      const key = storeGroupingKey(st.store) || 'sonstige';
      const cur = storeMap.get(key) ?? { display: st.store, spent: 0, txCount: 0 };
      const preferNew =
        cur.display === 'Sonstige' ||
        st.store.length < cur.display.length ||
        (st.store.length === cur.display.length &&
          /^[a-zäöü]/.test(cur.display) &&
          /^[A-ZÄÖÜ]/.test(st.store));
      storeMap.set(key, {
        display: preferNew ? st.store : cur.display,
        spent: round2(cur.spent + st.spent),
        txCount: cur.txCount + st.txCount,
      });
    }
  }
  const storeLeaderboard: StoreSpendItem[] = Array.from(storeMap.values())
    .map((info) => ({
      store: info.display,
      spent: info.spent,
      txCount: info.txCount,
      avgBasketEur: info.txCount > 0 ? round2(info.spent / info.txCount) : 0,
      sharePct: totalSpent > 0 ? Math.round((info.spent / totalSpent) * 100) : 0,
    }))
    .sort((a, b) => b.spent - a.spent);

  const totalTxCount = monthlyResults.reduce((sum, m) => sum + m.txCount, 0);
  const totalReceiptsCount = monthlyResults.reduce((sum, m) => sum + m.receiptCount, 0);
  const totalMealsCooked = monthlyResults.reduce((sum, m) => sum + m.mealsCookedCount, 0);

  const activeMonthsLimit = round2(monthsWithData.reduce((sum, m) => sum + m.totalLimit, 0));
  const budgetUsedPct = activeMonthsLimit > 0 ? Math.round((totalSpent / activeMonthsLimit) * 100) : 0;

  const avgDivisor = Math.max(
    1,
    activeMonths.filter((m) => m.hasData).length || activeMonths.length
  );
  const avgMonthlySpentEur = round2(totalSpent / avgDivisor);

  // Deal efficiency on real spending (always 0–100%)
  const dealBaseline = totalSpent + trackedSavingsEur;
  const dealSavingsRatePct =
    dealBaseline > 0 && hasData ? Math.min(100, Math.round((trackedSavingsEur / dealBaseline) * 100)) : 0;

  // Combined savings rate against active-months budget + tracked deals (never explodes past 100%)
  const savingsBaseline = Math.max(activeMonthsLimit + trackedSavingsEur, dealBaseline);
  const savingsRatePct =
    savingsBaseline > 0 && hasData
      ? Math.max(0, Math.min(100, Math.round((totalCombinedSavedEur / savingsBaseline) * 100)))
      : 0;

  // Previous quarter delta
  const prevMeta = parseQuarterKey(prevQuarterKey);
  const prevMonthly = prevMeta.months.map((ym) =>
    computeMonthlyAnalytics(state, ym, todayIso, scopeFilter)
  );
  const prevHasData = prevMonthly.some((m) => m.hasData);
  const prevSpent = round2(prevMonthly.reduce((sum, m) => sum + m.totalSpent, 0));
  const prevSaved = round2(prevMonthly.reduce((sum, m) => sum + m.totalCombinedSavedEur, 0));

  return {
    quarterKey: meta.key,
    label: meta.label,
    prevQuarterKey,
    months: monthlyResults.map((m) => ({
      yearMonth: m.yearMonth,
      shortLabel: formatShortMonthNameDe(m.yearMonth),
      label: m.label,
      hasData: m.hasData,
      isCurrentMonth: m.isCurrentMonth,
      isFutureMonth: m.isFutureMonth,
      isEstimated: m.isEstimated,
      totalSpent: m.totalSpent,
      totalLimit: m.totalLimit,
      budgetSavedEur: m.budgetSavedEur,
      trackedSavingsEur: m.trackedSavingsEur,
      realizedCombinedSavedEur: m.realizedCombinedSavedEur,
      totalCombinedSavedEur: m.totalCombinedSavedEur,
      txCount: m.txCount,
      mealsCookedCount: m.mealsCookedCount,
    })),
    hasData,
    monthsWithDataCount,
    isEstimate,
    totalLimit,
    activeMonthsLimit,
    totalSpent,
    budgetUsedPct,
    budgetSavedEur,
    trackedSavingsEur,
    realizedSavedEur,
    estimatedQuarterSavedEur,
    totalCombinedSavedEur,
    savingsRatePct,
    dealSavingsRatePct,
    avgMonthlySpentEur,
    totalTxCount,
    totalReceiptsCount,
    totalMealsCooked,
    rescuedEventsCount,
    dealEventsCount,
    savingsByKind,
    categoryBreakdown,
    storeLeaderboard,
    spentDeltaVsPrevEur: prevHasData ? round2(totalSpent - prevSpent) : null,
    spentDeltaVsPrevPct:
      prevHasData && prevSpent > 0 ? Math.round(((totalSpent - prevSpent) / prevSpent) * 100) : null,
    savedDeltaVsPrevEur: prevHasData ? round2(totalCombinedSavedEur - prevSaved) : null,
  };
}

export interface PantryStatsResult {
  totalItems: number;
  activeItemsCount: number;
  emptyItemsCount: number;
  totalUnits: number;
  pricedItemsCount: number;
  missingPriceCount: number;
  pricedValueSharePct: number;
  knownValueEur: number;
  estimatedPlaceholderValueEur: number;
  estimatedTotalValueEur: number;
  atRiskValueEur: number;
  criticalCount: number;
  soonCount: number;
  openedItemsCount: number;
  sealedPacksCount: number;
  openPacksCount: number;
  byLocation: Array<{ location: StorageLocation | 'Ohne Ort'; count: number; valueEur: number; sharePct: number }>;
  byCategory: Array<{ category: InventoryCategory; count: number; valueEur: number; criticalCount: number; sharePct: number }>;
  totalMealsCooked: number;
  avgPrepMinutes: number;
  topCuisines: Array<{ cuisine: string; count: number }>;
  activeOffersCount: number;
  discountedOffersCount: number;
  avgOfferDiscountPct: number;
  wasteRescueScore: number;
  rescuedEventsCount: number;
}

export function computePantryAndKitchenStats(
  state: Pick<AppState, 'inventory' | 'cookedRecipes' | 'offers' | 'savingsLog'>,
  todayIso: string
): PantryStatsResult {
  let activeItemsCount = 0;
  let emptyItemsCount = 0;
  let totalUnits = 0;
  let knownValueEur = 0;
  let pricedItemsCount = 0;
  let missingPriceCount = 0;
  let estimatedPlaceholderValueEur = 0;
  let atRiskValueEur = 0;
  let criticalCount = 0;
  let soonCount = 0;
  let openedItemsCount = 0;
  let sealedPacksCount = 0;
  let openPacksCount = 0;

  const locMap = new Map<StorageLocation | 'Ohne Ort', { count: number; valueEur: number }>();
  const catMap = new Map<InventoryCategory, { count: number; valueEur: number; criticalCount: number }>();

  for (const item of state.inventory) {
    const metrics = computeStockMetrics(item);
    const totalPacks = metrics.sealedCount + metrics.openCount;
    if (item.quantity <= 0 && totalPacks === 0) {
      emptyItemsCount += 1;
      continue;
    }
    activeItemsCount += 1;
    const effectiveUnits = Math.max(totalPacks, item.quantity > 0 ? 1 : 0);
    totalUnits += effectiveUnits;
    sealedPacksCount += metrics.sealedCount;
    openPacksCount += metrics.openCount;
    if (metrics.hasOpened) openedItemsCount += 1;

    // Exact pack-fraction multiplier using recorded openUnits fillPercent when available (no Math.max(1, ...) inflation)
    const openUnitsArr = item.stock?.openUnits ?? [];
    const openWeighted =
      openUnitsArr.length > 0
        ? openUnitsArr.reduce(
            (sum, u) =>
              sum + (Number.isFinite(u.fillPercent) ? Math.max(0.05, Math.min(1, u.fillPercent / 100)) : 0.65),
            0
          )
        : metrics.openCount * 0.65;
    // Household & subunit countable items (e.g. 40 × 1 Tab @ 4,45 €, 4 × 1 Rolle @ 2,45 €) store the pack price in priceEur
    const isSubunitPackPriced =
      openUnitsArr.length === 0 &&
      (totalPacks > 1 || item.quantity > 1) &&
      (item.category === 'Haushalt & Drogerie' ||
        item.category === 'Küche & Non-Food' ||
        item.stock?.packUnit === 'tab' ||
        item.stock?.packUnit === 'rolle' ||
        item.stock?.packUnit === 'zehe' ||
        item.stock?.packUnit === 'wl' ||
        /^1\s*(?:tab|rolle|zehe|kapsel|pad|teebeutel|kaffeefilter|müllbeutel|beutel|blatt|tuch)\b/i.test(
          (item.amount || '').trim()
        ));
    const weightedPackCount = isSubunitPackPriced
      ? 1
      : totalPacks > 0
        ? metrics.sealedCount + openWeighted
        : Math.max(0, item.quantity);

    const unitPrice = typeof item.priceEur === 'number' && item.priceEur > 0 ? item.priceEur : null;
    const itemValue = unitPrice !== null ? round2(unitPrice * weightedPackCount) : 0;
    const effectiveValue =
      unitPrice !== null
        ? itemValue
        : round2(1.5 * weightedPackCount);

    if (unitPrice !== null) {
      knownValueEur = round2(knownValueEur + itemValue);
      pricedItemsCount += 1;
    } else {
      missingPriceCount += 1;
      estimatedPlaceholderValueEur = round2(estimatedPlaceholderValueEur + effectiveValue);
    }

    const shelfStable = isShelfStableNonCriticalItem(item);
    const isCritical = !shelfStable && item.status === 'Kritisch (1-2 Tage)';
    const isSoon = !shelfStable && item.status === 'Bald (diese Woche)';
    if (isCritical) {
      criticalCount += 1;
      atRiskValueEur = round2(atRiskValueEur + effectiveValue);
    } else if (isSoon) {
      soonCount += 1;
      atRiskValueEur = round2(atRiskValueEur + effectiveValue * 0.5);
    }

    const locKey: StorageLocation | 'Ohne Ort' = item.storageLocation ?? 'Ohne Ort';
    const curLoc = locMap.get(locKey) ?? { count: 0, valueEur: 0 };
    locMap.set(locKey, { count: curLoc.count + 1, valueEur: round2(curLoc.valueEur + effectiveValue) });

    const curCat = catMap.get(item.category) ?? { count: 0, valueEur: 0, criticalCount: 0 };
    catMap.set(item.category, {
      count: curCat.count + 1,
      valueEur: round2(curCat.valueEur + effectiveValue),
      criticalCount: curCat.criticalCount + (isCritical ? 1 : 0),
    });
  }

  const estimatedTotalValueEur = round2(knownValueEur + estimatedPlaceholderValueEur);
  const pricedValueSharePct =
    estimatedTotalValueEur > 0 ? Math.round((knownValueEur / estimatedTotalValueEur) * 100) : 0;

  const byLocation = Array.from(locMap.entries())
    .map(([location, info]) => ({
      location,
      ...info,
      sharePct: estimatedTotalValueEur > 0 ? Math.round((info.valueEur / estimatedTotalValueEur) * 100) : 0,
    }))
    .sort((a, b) => b.valueEur - a.valueEur || b.count - a.count);

  const byCategory = Array.from(catMap.entries())
    .map(([category, info]) => ({
      category,
      ...info,
      sharePct: estimatedTotalValueEur > 0 ? Math.round((info.valueEur / estimatedTotalValueEur) * 100) : 0,
    }))
    .sort((a, b) => b.valueEur - a.valueEur);

  const totalMealsCooked = state.cookedRecipes.length;
  const avgPrepMinutes =
    totalMealsCooked > 0
      ? Math.round(
          state.cookedRecipes.reduce((sum, c) => sum + (c.recipe.prepMinutes || 20), 0) / totalMealsCooked
        )
      : 0;

  const cuisineMap = new Map<string, number>();
  for (const log of state.cookedRecipes) {
    const cuisine = log.recipe.cuisine || 'Alltag';
    cuisineMap.set(cuisine, (cuisineMap.get(cuisine) ?? 0) + 1);
  }
  const topCuisines = Array.from(cuisineMap.entries())
    .map(([cuisine, count]) => ({ cuisine, count }))
    .sort((a, b) => b.count - a.count);

  const activeOffers = state.offers.filter(
    (o) => (!o.validUntil || o.validUntil >= todayIso) && !isNonFoodOfferCategory(o.offerCategory)
  );
  const discounts = activeOffers
    .map((o) => computeDiscountPercent(o.price, o.originalPrice))
    .filter((d) => d > 0);
  const avgOfferDiscountPct =
    discounts.length > 0 ? Math.round(discounts.reduce((s, d) => s + d, 0) / discounts.length) : 0;

  const rescuedEventsCount = (state.savingsLog ?? []).filter((s) => s.kind === 'rescued_food').length;
  const criticalRatio = activeItemsCount > 0 ? criticalCount / activeItemsCount : 0;
  const wasteRescueScore =
    activeItemsCount === 0 && totalMealsCooked === 0 && rescuedEventsCount === 0
      ? 0
      : Math.max(
          25,
          Math.min(
            99,
            Math.round(72 + rescuedEventsCount * 4 + totalMealsCooked * 2 - criticalRatio * 35)
          )
        );

  return {
    totalItems: state.inventory.length,
    activeItemsCount,
    emptyItemsCount,
    totalUnits,
    pricedItemsCount,
    missingPriceCount,
    pricedValueSharePct,
    knownValueEur,
    estimatedPlaceholderValueEur,
    estimatedTotalValueEur,
    atRiskValueEur,
    criticalCount,
    soonCount,
    openedItemsCount,
    sealedPacksCount,
    openPacksCount,
    byLocation,
    byCategory,
    totalMealsCooked,
    avgPrepMinutes,
    topCuisines,
    activeOffersCount: activeOffers.length,
    discountedOffersCount: discounts.length,
    avgOfferDiscountPct,
    wasteRescueScore,
    rescuedEventsCount,
  };
}

export interface StapleEvaluation {
  rule: StapleRule;
  currentQuantity: number;
  missingQuantity: number;
  isLow: boolean;
}

export function evaluateStapleRules(
  rules: StapleRule[],
  inventory: InventoryItem[]
): StapleEvaluation[] {
  return rules
    .filter((r) => r.enabled)
    .map((rule) => {
      const matching = inventory.filter((it) => {
        if (it.quantity <= 0) return false;
        if (matchesWithSynonyms(rule.name, it.name)) return true;
        if (rule.preferredVariant && matchesWithSynonyms(rule.preferredVariant, it.name)) return true;
        return false;
      });
      const currentQuantity = matching.reduce((sum, it) => sum + it.quantity, 0);
      const missingQuantity = Math.max(0, rule.minQuantity - currentQuantity);
      return {
        rule,
        currentQuantity,
        missingQuantity,
        isLow: currentQuantity < rule.minQuantity,
      };
    });
}

function csvEscape(val: string | number | undefined | null): string {
  const str = val === undefined || val === null ? '' : String(val);
  if (/[;"\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildExpensesCsv(expenses: ExpenseEntry[]): string {
  const header = ['Datum', 'Markt/Quelle', 'Kategorie', 'Betrag (EUR)', 'Bereich', 'Notiz'];
  const rows = expenses.map((e) => [
    csvEscape(e.spentAt),
    csvEscape(e.source),
    csvEscape(e.budgetCategory),
    csvEscape(e.amountEur.toFixed(2).replace('.', ',')),
    csvEscape(e.scope === 'private' ? 'Privat' : 'Haushalt'),
    csvEscape(e.note),
  ]);
  return [header.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
}

export function buildInventoryCsv(inventory: InventoryItem[]): string {
  const header = [
    'Name',
    'Menge',
    'Einheit/Packung',
    'Kategorie',
    'Lagerort',
    'Status',
    'MHD',
    'Markt',
    'Preis (EUR)',
    'Bereich',
    'Tags',
  ];
  const rows = inventory.map((it) => [
    csvEscape(it.name),
    csvEscape(it.quantity),
    csvEscape(it.amount),
    csvEscape(it.category),
    csvEscape(it.storageLocation ?? ''),
    csvEscape(it.status),
    csvEscape(it.expiresAt),
    csvEscape(it.store ?? ''),
    csvEscape(it.priceEur !== undefined ? it.priceEur.toFixed(2).replace('.', ',') : ''),
    csvEscape(it.scope === 'private' ? 'Privat' : 'Haushalt'),
    csvEscape((it.tags ?? []).join(', ')),
  ]);
  return [header.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
}

export function buildQuarterlyReviewCsv(review: QuarterlyAnalyticsResult): string {
  const lines: string[] = [];
  lines.push(['Quartalsbericht', review.label].join(';'));
  lines.push(['Gesamtbudget (EUR)', review.totalLimit.toFixed(2).replace('.', ',')].join(';'));
  lines.push(['Gesamtausgaben (EUR)', review.totalSpent.toFixed(2).replace('.', ',')].join(';'));
  lines.push(['Budget-Unterschreitung (EUR)', review.budgetSavedEur.toFixed(2).replace('.', ',')].join(';'));
  lines.push(['Erfasste Sparvorteile (EUR)', review.trackedSavingsEur.toFixed(2).replace('.', ',')].join(';'));
  lines.push(['Bisher realisiert (EUR)', review.realizedSavedEur.toFixed(2).replace('.', ',')].join(';'));
  lines.push([
    review.isEstimate ? 'Quartals-Schätzung ca. (EUR)' : 'Gesamtersparnis (EUR)',
    (review.isEstimate ? review.estimatedQuarterSavedEur : review.realizedSavedEur).toFixed(2).replace('.', ','),
  ].join(';'));
  lines.push('');
  lines.push(['Monat', 'Ausgaben (EUR)', 'Budget (EUR)', 'Budget gespart (EUR)', 'Deals & Rettung (EUR)', 'Gesamt gespart (EUR)', 'Gekochte Gerichte'].join(';'));
  for (const m of review.months) {
    lines.push(
      [
        csvEscape(m.label),
        csvEscape(m.totalSpent.toFixed(2).replace('.', ',')),
        csvEscape(m.totalLimit.toFixed(2).replace('.', ',')),
        csvEscape(m.budgetSavedEur.toFixed(2).replace('.', ',')),
        csvEscape(m.trackedSavingsEur.toFixed(2).replace('.', ',')),
        csvEscape(m.totalCombinedSavedEur.toFixed(2).replace('.', ',')),
        csvEscape(m.mealsCookedCount),
      ].join(';')
    );
  }
  return lines.join('\n');
}

export function formatQuarterlyReviewMarkdown(review: QuarterlyAnalyticsResult): string {
  const savingsHeadline = !review.hasData
    ? 'Noch keine Daten'
    : review.isEstimate
      ? `ca. ${formatEur(review.estimatedQuarterSavedEur)} (Schätzung; bisher realisiert: ${formatEur(review.realizedSavedEur)})`
      : `${formatEur(review.realizedSavedEur)} (${review.savingsRatePct} % Sparquote)`;
  const lines: string[] = [
    `# SparKüche Quartalsbilanz — ${review.label}`,
    '',
    `- **Ausgaben gesamt:** ${formatEur(review.totalSpent)} (von ${formatEur(review.totalLimit)} Budget)`,
    `- **Gesamtersparnis:** ${savingsHeadline}`,
    `  - Budget-Unterschreitung: ${formatEur(review.budgetSavedEur)}`,
    `  - Angebots- & Korbwechsel: ${formatEur(review.savingsByKind.offer_discount + review.savingsByKind.basket_swap)}`,
    `  - Vorrat gerettet (MHD): ${formatEur(review.savingsByKind.rescued_food)}`,
    `  - Selbst gekocht & manuell: ${formatEur(review.savingsByKind.home_cooked + review.savingsByKind.manual_goal)}`,
    `- **Gekochte Gerichte:** ${review.totalMealsCooked} · **Buchungen:** ${review.totalTxCount}`,
    '',
    '## Monatsverlauf',
    ...review.months.map((m) =>
      m.hasData
        ? `- **${m.label}**: ${formatEur(m.totalSpent)} ausgegeben · ${m.isEstimated ? 'ca. ' : ''}${formatEur(m.totalCombinedSavedEur)} gespart (${m.mealsCookedCount}× gekocht)`
        : `- **${m.label}**: Noch keine Daten`
    ),
    '',
    '## Top-Märkte',
    ...(review.storeLeaderboard.length > 0
      ? review.storeLeaderboard.slice(0, 5).map(
          (s) => `- **${s.store}**: ${formatEur(s.spent)} (${s.sharePct} %, ${s.txCount} Einkäufe)`
        )
      : ['- Keine Marktbuchungen in diesem Quartal']),
  ];
  return lines.join('\n');
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8') {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
