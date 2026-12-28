import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  EyeOff,
  FileText,
  Filter,
  Info,
  PiggyBank,
  Plus,
  Receipt,
  Search,
  Sparkles,
  Store,
  Trash2,
  TrendingUp,
  Utensils,
  Wallet,
} from 'lucide-react';
import {
  CumulativeSpendChart,
  QuarterComparisonChart,
  SavingsDonutChart,
  type DonutSlice,
} from '../components/BudgetCharts';
import { DisplayOptionsMenu } from '../components/DisplayOptionsMenu';
import { SortControl, type SortOption } from '../components/SortControl';
import { SubTabBar, type SubTabItem } from '../components/SubTabBar';
import {
  SAVINGS_KIND_LABELS,
  SAVINGS_KIND_SHORT,
  buildExpensesCsv,
  buildQuarterlyReviewCsv,
  computeMonthlyAnalytics,
  computePantryAndKitchenStats,
  computeQuarterlyAnalytics,
  downloadTextFile,
  formatMonthNameDe,
  formatQuarterlyReviewMarkdown,
  getQuarterFromMonth,
  shiftQuarterKey,
  shiftYearMonth,
} from '../lib/analytics';
import { DEFAULT_DISPLAY_PREFERENCES, EXPANDED_STORE_CATALOG } from '../lib/catalogs';
import {
  BUDGET_CATEGORIES,
  DEFAULT_STORES,
  formatEur,
  isReceiptNoiseLabel,
  parseGermanFloat,
  sanitizeReceiptExcludedNote,
  sanitizeReceiptStoreLabel,
} from '../lib/domain';
import { REFERENCE_MONTH, REFERENCE_TODAY_ISO } from '../lib/seedData';
import { SEMANTIC_CATEGORIES } from '../lib/semanticColors';
import type {
  ArchivedReceipt,
  BudgetCategory,
  CookedRecipeLog,
  DisplayPreferences,
  ExpenseEntry,
  InventoryItem,
  SavingsEntry,
  SavingsKind,
  ScopeMode,
  SortDirection,
  UserPreferences,
  WeeklyOffer,
} from '../lib/types';

type BudgetSubTab = 'pacing' | 'reviews' | 'stats' | 'ledger';
type ExpenseSortKey = 'spentAt' | 'amountEur' | 'source' | 'category' | 'note';
type ReceiptSortKey = 'scannedAt' | 'sourceLabel' | 'total' | 'cookingTotalEur' | 'items_count';
type ReceiptItemSortKey = 'name' | 'priceEur' | 'quantity';

const EXPENSE_SORT_OPTIONS: Array<SortOption<ExpenseSortKey>> = [
  { value: 'spentAt', label: 'Datum' },
  { value: 'amountEur', label: 'Betrag' },
  { value: 'source', label: 'Markt / Quelle' },
  { value: 'category', label: 'Kategorie' },
  { value: 'note', label: 'Notiz' },
];

const RECEIPT_SORT_OPTIONS: Array<SortOption<ReceiptSortKey>> = [
  { value: 'scannedAt', label: 'Datum' },
  { value: 'sourceLabel', label: 'Markt' },
  { value: 'total', label: 'Gesamtbetrag' },
  { value: 'cookingTotalEur', label: 'Anteil Kochen' },
  { value: 'items_count', label: 'Positionen' },
];

const RECEIPT_ITEM_SORT_OPTIONS: Array<SortOption<ReceiptItemSortKey>> = [
  { value: 'name', label: 'Name' },
  { value: 'priceEur', label: 'Preis' },
  { value: 'quantity', label: 'Menge' },
];

const BUDGET_CAT_DOT_COLOR: Record<BudgetCategory, string> = {
  'Kochen & Grundnahrungsmittel': '#DE6B9C',
  'Snacks, Süßes & Getränke': '#E4B45C',
  'Auswärts / Bäcker / Sonstiges': '#90C2F0',
  'Haushalt, Drogerie & Non-Food': '#6EC494',
};

const SAVINGS_KIND_COLORS: Record<SavingsKind, string> = {
  offer_discount: '#90C2F0',
  basket_swap: '#6EA8E5',
  rescued_food: '#6EC494',
  home_cooked: '#DE6B9C',
  manual_goal: '#E4B45C',
};

const INVENTORY_DONUT_PALETTE = [
  '#DE6B9C',
  '#6EC494',
  '#90C2F0',
  '#E4B45C',
  '#B68CD4',
  '#69C6C2',
  '#F08A6C',
  '#8FC96E',
  '#7D9CF0',
  '#D9B88F',
];

interface BudgetTabProps {
  limits: Record<BudgetCategory, number>;
  expenses: ExpenseEntry[];
  receipts: ArchivedReceipt[];
  savingsLog?: SavingsEntry[];
  inventory?: InventoryItem[];
  cookedRecipes?: CookedRecipeLog[];
  offers?: WeeklyOffer[];
  preferences?: UserPreferences;
  todayIso?: string;
  selectedStores?: string[];
  display?: DisplayPreferences;
  onChangeDisplay?: (next: DisplayPreferences) => void;
  onUpdateLimit: (category: BudgetCategory, value: number) => void;
  onAddExpense: (entry: Omit<ExpenseEntry, 'id'>) => void;
  onDeleteExpense: (id: string) => void;
  onDeleteReceipt?: (id: string) => void;
  onAddSavings?: (entry: Omit<SavingsEntry, 'id'>) => void;
  onDeleteSavings?: (id: string) => void;
  onUpdateMonthlySavingsGoal?: (goalEur: number) => void;
  defaultMonth?: string;
}

function receiptTotal(rcpt: ArchivedReceipt): number {
  return rcpt.cookingTotalEur + rcpt.snacksTotalEur + rcpt.otherFoodTotalEur;
}

export const BudgetTab: React.FC<BudgetTabProps> = memo(({
  limits,
  expenses,
  receipts,
  savingsLog = [],
  inventory = [],
  cookedRecipes = [],
  offers = [],
  preferences,
  todayIso = REFERENCE_TODAY_ISO,
  selectedStores = DEFAULT_STORES,
  display = DEFAULT_DISPLAY_PREFERENCES,
  onChangeDisplay,
  onUpdateLimit,
  onAddExpense,
  onDeleteExpense,
  onDeleteReceipt,
  onAddSavings,
  onDeleteSavings,
  onUpdateMonthlySavingsGoal,
  defaultMonth = REFERENCE_MONTH,
}) => {
  const vis = display.budget;
  const storeSuggestions = useMemo(
    () => Array.from(new Set([...selectedStores, ...EXPANDED_STORE_CATALOG])),
    [selectedStores]
  );

  const [subTab, setSubTab] = useState<BudgetSubTab>('pacing');
  const [selectedMonth, setSelectedMonth] = useState(defaultMonth);
  const [selectedQuarter, setSelectedQuarter] = useState(() => getQuarterFromMonth(defaultMonth).key);
  const [scopeFilter, setScopeFilter] = useState<'all' | ScopeMode>('all');
  const [maskAmounts, setMaskAmounts] = useState(false);

  // Manual expense form
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<BudgetCategory>('Kochen & Grundnahrungsmittel');
  const [source, setSource] = useState('');
  const [note, setNote] = useState('');
  const [customDate, setCustomDate] = useState('');
  const [expScope, setExpScope] = useState<ScopeMode>(preferences?.privacy?.defaultScope ?? 'household');
  const [showAddOptions, setShowAddOptions] = useState(false);
  const [formError, setFormError] = useState('');

  // Manual savings form
  const [savAmount, setSavAmount] = useState('');
  const [savKind, setSavKind] = useState<SavingsKind>('manual_goal');
  const [savLabel, setSavLabel] = useState('');
  const [savStore, setSavStore] = useState('');
  const [savDate, setSavDate] = useState('');
  const [savError, setSavError] = useState('');

  // Filtering & sorting
  const [showExpFilter, setShowExpFilter] = useState(false);
  const [expSearch, setExpSearch] = useState('');
  const [expCatFilter, setExpCatFilter] = useState<'Alle' | BudgetCategory>('Alle');
  const [expSort, setExpSort] = useState<ExpenseSortKey>('spentAt');
  const [expSortDir, setExpSortDir] = useState<SortDirection>('desc');

  const [rcptSort, setRcptSort] = useState<ReceiptSortKey>('scannedAt');
  const [rcptSortDir, setRcptSortDir] = useState<SortDirection>('desc');
  const [rcptItemSort, setRcptItemSort] = useState<ReceiptItemSortKey>('name');
  const [rcptItemSortDir, setRcptItemSortDir] = useState<SortDirection>('asc');

  const [actionNote, setActionNote] = useState('');
  const noteTimerRef = useRef<number | null>(null);

  const flashNote = useCallback((msg: string) => {
    setActionNote(msg);
    if (noteTimerRef.current !== null) window.clearTimeout(noteTimerRef.current);
    noteTimerRef.current = window.setTimeout(() => {
      setActionNote('');
      noteTimerRef.current = null;
    }, 3400);
  }, []);

  useEffect(() => {
    return () => {
      if (noteTimerRef.current !== null) window.clearTimeout(noteTimerRef.current);
    };
  }, []);

  const fmtMoney = useCallback(
    (val: number) => (maskAmounts ? '••• €' : formatEur(val)),
    [maskAmounts]
  );

  const analyticsDeps = useMemo(
    () => ({
      budgetLimits: limits,
      expenses,
      receipts,
      cookedRecipes,
      savingsLog,
      preferences:
        preferences ??
        ({
          monthlySavingsGoalEur: 65,
        } as UserPreferences),
    }),
    [limits, expenses, receipts, cookedRecipes, savingsLog, preferences]
  );

  const monthStats = useMemo(
    () => computeMonthlyAnalytics(analyticsDeps, selectedMonth, todayIso, scopeFilter),
    [analyticsDeps, selectedMonth, todayIso, scopeFilter]
  );

  const quarterStats = useMemo(
    () => computeQuarterlyAnalytics(analyticsDeps, selectedQuarter, todayIso, scopeFilter),
    [analyticsDeps, selectedQuarter, todayIso, scopeFilter]
  );

  const pantryStats = useMemo(
    () =>
      computePantryAndKitchenStats(
        { inventory, cookedRecipes, offers, savingsLog },
        todayIso
      ),
    [inventory, cookedRecipes, offers, savingsLog, todayIso]
  );

  const monthExpensesAll = useMemo(
    () =>
      expenses.filter((e) => {
        if (!e.spentAt.startsWith(selectedMonth)) return false;
        if (scopeFilter !== 'all' && (e.scope ?? 'household') !== scopeFilter) return false;
        return true;
      }),
    [expenses, selectedMonth, scopeFilter]
  );

  const filteredExpenses = useMemo(() => {
    const q = expSearch.trim().toLowerCase();
    const list = monthExpensesAll.filter((e) => {
      if (expCatFilter !== 'Alle' && e.budgetCategory !== expCatFilter) return false;
      if (
        q &&
        !e.source.toLowerCase().includes(q) &&
        !e.note.toLowerCase().includes(q) &&
        !e.budgetCategory.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    const factor = expSortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      let cmp = 0;
      switch (expSort) {
        case 'amountEur':
          cmp = a.amountEur - b.amountEur;
          break;
        case 'source':
          cmp = a.source.localeCompare(b.source, 'de');
          break;
        case 'category':
          cmp = a.budgetCategory.localeCompare(b.budgetCategory, 'de');
          break;
        case 'note':
          cmp = a.note.localeCompare(b.note, 'de');
          break;
        case 'spentAt':
        default:
          cmp = a.spentAt.localeCompare(b.spentAt);
          break;
      }
      return cmp * factor || b.spentAt.localeCompare(a.spentAt);
    });
  }, [monthExpensesAll, expSearch, expCatFilter, expSort, expSortDir]);

  const monthReceipts = useMemo(() => {
    const list = receipts.filter((r) => r.scannedAt.startsWith(selectedMonth));
    const factor = rcptSortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      let cmp = 0;
      switch (rcptSort) {
        case 'sourceLabel':
          cmp = a.sourceLabel.localeCompare(b.sourceLabel, 'de');
          break;
        case 'total':
          cmp = receiptTotal(a) - receiptTotal(b);
          break;
        case 'cookingTotalEur':
          cmp = a.cookingTotalEur - b.cookingTotalEur;
          break;
        case 'items_count':
          cmp = a.items.length - b.items.length;
          break;
        case 'scannedAt':
        default:
          cmp = a.scannedAt.localeCompare(b.scannedAt);
          break;
      }
      return cmp * factor || b.scannedAt.localeCompare(a.scannedAt);
    });
  }, [receipts, selectedMonth, rcptSort, rcptSortDir]);

  const savingsDonutSlices: DonutSlice[] = useMemo(
    () =>
      (Object.keys(SAVINGS_KIND_LABELS) as SavingsKind[]).map((kind) => ({
        label: SAVINGS_KIND_SHORT[kind],
        value: quarterStats.savingsByKind[kind],
        color: SAVINGS_KIND_COLORS[kind],
      })),
    [quarterStats.savingsByKind]
  );

  const inventoryDonutSlices: DonutSlice[] = useMemo(
    () =>
      pantryStats.byCategory.map((row, idx) => ({
        label: row.category,
        value: row.valueEur,
        color: INVENTORY_DONUT_PALETTE[idx % INVENTORY_DONUT_PALETTE.length],
      })),
    [pantryStats.byCategory]
  );

  function sortReceiptItems(items: ArchivedReceipt['items']) {
    const factor = rcptItemSortDir === 'asc' ? 1 : -1;
    return [...items].sort((a, b) => {
      let cmp = 0;
      if (rcptItemSort === 'priceEur') cmp = a.priceEur - b.priceEur;
      else if (rcptItemSort === 'quantity') cmp = a.quantity - b.quantity;
      else cmp = a.name.localeCompare(b.name, 'de');
      return cmp * factor || a.name.localeCompare(b.name, 'de');
    });
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const val = parseGermanFloat(amount, 0);
    if (val <= 0) {
      setFormError('Bitte einen gültigen Betrag größer 0 € eingeben.');
      return;
    }
    const rounded = Math.round(val * 100) / 100;
    const todayMonth = todayIso.slice(0, 7);
    const daySuffix = selectedMonth === todayMonth ? todayIso.slice(8, 10) : '01';
    const spentAt = customDate.trim() || `${selectedMonth}-${daySuffix}`;
    onAddExpense({
      amountEur: rounded,
      budgetCategory: category,
      source: source.trim() || 'Manuell',
      note: note.trim(),
      spentAt,
      scope: expScope,
    });
    if (customDate.trim()) {
      const nextYm = customDate.trim().slice(0, 7);
      setSelectedMonth(nextYm);
      setSelectedQuarter(getQuarterFromMonth(nextYm).key);
    }
    setAmount('');
    setSource('');
    setNote('');
    setCustomDate('');
    setFormError('');
    flashNote(`Ausgabe über ${maskAmounts ? '••• €' : formatEur(rounded)} verbucht.`);
  }

  function handleAddSavingsSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!onAddSavings) return;
    const val = parseGermanFloat(savAmount, 0);
    if (val <= 0) {
      setSavError('Bitte einen gültigen Sparbetrag größer 0 € eingeben.');
      return;
    }
    if (!savLabel.trim()) {
      setSavError('Bitte kurz beschreiben, wodurch gespart wurde.');
      return;
    }
    const rounded = Math.round(val * 100) / 100;
    const todayMonth = todayIso.slice(0, 7);
    const daySuffix = selectedMonth === todayMonth ? todayIso.slice(8, 10) : '15';
    const dateIso = savDate.trim() || `${selectedMonth}-${daySuffix}`;
    onAddSavings({
      dateIso,
      kind: savKind,
      amountEur: rounded,
      label: savLabel.trim(),
      store: savStore.trim() || undefined,
      scope: scopeFilter === 'private' ? 'private' : 'household',
    });
    if (savDate.trim()) {
      const nextYm = savDate.trim().slice(0, 7);
      setSelectedMonth(nextYm);
      setSelectedQuarter(getQuarterFromMonth(nextYm).key);
    }
    setSavAmount('');
    setSavLabel('');
    setSavStore('');
    setSavDate('');
    setSavError('');
    flashNote(`Sparbuchung über ${maskAmounts ? '••• €' : formatEur(rounded)} gespeichert.`);
  }

  function handleMonthStep(delta: number) {
    setSelectedMonth((prev) => {
      const next = shiftYearMonth(prev, delta);
      setSelectedQuarter(getQuarterFromMonth(next).key);
      return next;
    });
  }

  const activeExpFilterCount = Number(Boolean(expSearch.trim())) + Number(expCatFilter !== 'Alle');

  const subTabs: Array<SubTabItem<BudgetSubTab>> = [
    { key: 'pacing', label: 'Monat & Pacing', icon: <Wallet className="w-3.5 h-3.5" /> },
    {
      key: 'reviews',
      label: 'Monats- & Quartalsbilanz',
      badge:
        maskAmounts || !quarterStats.hasData
          ? undefined
          : quarterStats.isEstimate
            ? `ca. ${formatEur(quarterStats.estimatedQuarterSavedEur)}`
            : formatEur(quarterStats.realizedSavedEur),
      icon: <PiggyBank className="w-3.5 h-3.5" />,
    },
    {
      key: 'stats',
      label: 'Statistiken & Vorratswert',
      icon: <BarChart3 className="w-3.5 h-3.5" />,
    },
    {
      key: 'ledger',
      label: 'Ausgaben & Bons',
      badge: monthExpensesAll.length + monthReceipts.length,
      icon: <Receipt className="w-3.5 h-3.5" />,
    },
  ];

  const monthOverBudget = monthStats.monthRemaining < 0;
  const maxLocationVal = Math.max(1, ...pantryStats.byLocation.map((l) => l.valueEur));
  const maxStoreMonthVal = Math.max(1, ...monthStats.storeLeaderboard.map((s) => s.spent));
  const maxCuisineCount = Math.max(1, ...pantryStats.topCuisines.map((c) => c.count));

  const deltaAbs = Math.abs(monthStats.receiptDeltaEur);
  const receiptReconciledExact =
    monthStats.txCount > 0 && monthStats.receiptCount > 0 && deltaAbs < 0.02;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
            Budget, Ersparnis &amp; Statistik
          </h1>
          <p className="mt-1 text-sm text-[#CFC1CB]">
            Jeder Monat zählt für sich (ohne stillen Übertrag) — inklusive Spar-Bilanz, Bon-Abgleich und Vorratswert.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMaskAmounts((v) => !v)}
            aria-pressed={maskAmounts}
            title="Beträge diskret ausblenden"
            className={`h-9 px-2.5 rounded-lg border text-xs inline-flex items-center gap-1.5 ${
              maskAmounts
                ? 'bg-[#6D214F]/40 border-[#C94B82] text-[#F5EFF3]'
                : 'bg-[#1D1620] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
            }`}
          >
            {maskAmounts ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{maskAmounts ? 'Diskret aktiv' : 'Diskret'}</span>
          </button>

          <select
            aria-label="Bereich filtern"
            value={scopeFilter}
            onChange={(e) => setScopeFilter(e.target.value as 'all' | ScopeMode)}
            className="h-9 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 px-2.5 text-xs text-[#F5EFF3]"
          >
            <option value="all">Alle Bereiche</option>
            <option value="household">Nur Haushalt</option>
            <option value="private">Nur Privat</option>
          </select>

          {onChangeDisplay && (
            <DisplayOptionsMenu section="budget" display={display} onChangeDisplay={onChangeDisplay} />
          )}

          <div className="inline-flex items-center gap-1 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 p-1">
            <button
              type="button"
              onClick={() => handleMonthStep(-1)}
              aria-label="Vorheriger Monat"
              className="w-7 h-7 rounded-md hover:bg-[#241B28] inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3]"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2.5 text-xs sm:text-sm font-medium text-[#F5EFF3] tabular-nums min-w-[122px] text-center">
              {formatMonthNameDe(selectedMonth)}
            </span>
            <button
              type="button"
              onClick={() => handleMonthStep(1)}
              aria-label="Nächster Monat"
              className="w-7 h-7 rounded-md hover:bg-[#241B28] inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3]"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Subcategories + Semantic color legend */}
      <div className="space-y-2">
        <SubTabBar
          ariaLabel="Budget-Bereiche"
          items={subTabs}
          active={subTab}
          onChange={setSubTab}
        />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[11px] text-[#A896A3]">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: SEMANTIC_CATEGORIES.pantry.cssColorVar }}
            />
            Vorrat &amp; Ersparnis
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: SEMANTIC_CATEGORIES.recipe.cssColorVar }}
            />
            Ausgaben &amp; Kochen
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: SEMANTIC_CATEGORIES.shopping.cssColorVar }}
            />
            Märkte &amp; Bons
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: SEMANTIC_CATEGORIES.warning.cssColorVar }}
            />
            Limit, Risiko &amp; Prognose
          </span>
        </div>
      </div>

      {actionNote && (
        <div
          role="status"
          className="rounded-lg bg-[#6EC494]/15 border border-[#6EC494]/35 px-3.5 py-2 text-xs text-[#9CE3B8] flex items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            {actionNote}
          </span>
          <button
            type="button"
            onClick={() => setActionNote('')}
            className="text-[#CFC1CB] hover:text-[#F5EFF3]"
          >
            Schließen
          </button>
        </div>
      )}

      {/* SUB-TAB 1: Monat & Pacing */}
      {subTab === 'pacing' && (
        <div className="space-y-6">
          {/* Hero Month Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px bg-[#F5EFF3]/[0.08] rounded-xl overflow-hidden border border-[#F5EFF3]/10">
            <div className="bg-[#1D1620] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#A896A3]">
                Monatsbudget · {monthStats.label}
              </p>
              <p className="mt-1 text-2xl font-semibold text-[#F5EFF3] tabular-nums">
                {fmtMoney(monthStats.totalLimit)}
              </p>
              <p className="mt-0.5 text-xs text-[#CFC1CB] tabular-nums">
                {monthStats.isCurrentMonth
                  ? `Tag ${monthStats.elapsedDays} von ${monthStats.daysInMonth} (${monthStats.elapsedPct} %)`
                  : monthStats.isFutureMonth
                    ? `${monthStats.daysInMonth} Tage geplant`
                    : 'Monat abgeschlossen'}
              </p>
            </div>
            <div className="bg-[#1D1620] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#A896A3]">Ausgegeben</p>
              <p
                className={`mt-1 text-2xl font-semibold tabular-nums ${
                  monthOverBudget ? 'text-[#E66A6A]' : 'text-[#DE6B9C]'
                }`}
              >
                {fmtMoney(monthStats.totalSpent)}
              </p>
              <p className="mt-0.5 text-xs text-[#CFC1CB] tabular-nums">
                {monthStats.budgetUsedPct} % vom Limit · {monthStats.txCount} Buchungen
              </p>
            </div>
            <div className="bg-[#1D1620] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#A896A3]">
                {monthOverBudget ? 'Über Limit' : 'Noch verfügbar'}
              </p>
              <p
                className={`mt-1 text-2xl font-semibold tabular-nums ${
                  monthOverBudget ? 'text-[#E66A6A]' : 'text-[#6EC494]'
                }`}
              >
                {fmtMoney(monthStats.monthRemaining)}
              </p>
              <p className="mt-0.5 text-xs text-[#CFC1CB] tabular-nums">
                {monthStats.daysRemaining > 0
                  ? `${fmtMoney(monthStats.dailyTargetRemainingEur)}/Tag · ${fmtMoney(monthStats.weeklyTargetRemainingEur)}/Wo.`
                  : 'Keine Resttage'}
              </p>
            </div>
            <div className="bg-[#1D1620] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#A896A3]">
                {monthStats.isCurrentMonth ? 'Prognose Monatsende' : 'Ø Tagesausgabe'}
              </p>
              <p
                className={`mt-1 text-2xl font-semibold tabular-nums ${
                  monthStats.isCurrentMonth && monthStats.projectedMonthEndSpentEur > monthStats.totalLimit
                    ? 'text-[#E4B45C]'
                    : 'text-[#F5EFF3]'
                }`}
              >
                {monthStats.isCurrentMonth
                  ? `${monthStats.totalSpent > 0 && !maskAmounts ? 'ca. ' : ''}${fmtMoney(monthStats.projectedMonthEndSpentEur)}`
                  : fmtMoney(monthStats.dailyAvgSpentEur)}
              </p>
              <p className="mt-0.5 text-xs text-[#CFC1CB] tabular-nums">
                {monthStats.isCurrentMonth
                  ? `Ø ${fmtMoney(monthStats.dailyAvgSpentEur)}/Tag${monthStats.elapsedDays < 5 ? ' · geglättet (Min. 5 T.)' : ''}`
                  : `${monthStats.receiptCount} Bons im Archiv`}
              </p>
            </div>
          </div>

          {/* Category Pacing (driven directly by monthStats.categoryBreakdown) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {monthStats.categoryBreakdown.map((item) => {
              const ratio = Math.min(100, item.limit > 0 ? (item.spent / item.limit) * 100 : item.spent > 0 ? 100 : 0);
              const aheadOfPace =
                monthStats.isCurrentMonth &&
                !item.isOver &&
                item.limit > 0 &&
                ratio > monthStats.elapsedPct + 15;
              const barColor = item.isOver
                ? 'bg-[#E66A6A]'
                : aheadOfPace
                  ? 'bg-[#E4B45C]'
                  : 'bg-[#C94B82]';

              return (
                <div
                  key={item.category}
                  className={`rounded-xl bg-[#1D1620] border p-4 space-y-3 ${
                    item.isOver
                      ? 'border-[#E66A6A]/45'
                      : aheadOfPace
                        ? 'border-[#E4B45C]/35'
                        : 'border-[#F5EFF3]/10'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-medium text-[#CFC1CB] inline-flex items-center gap-1.5 leading-snug">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: BUDGET_CAT_DOT_COLOR[item.category] }}
                      />
                      {item.category}
                    </p>
                    <span className="text-[11px] font-medium tabular-nums text-[#A896A3] shrink-0">
                      {item.usedPct} %
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2 tabular-nums">
                    <span className="text-xl font-semibold text-[#F5EFF3]">
                      {fmtMoney(item.spent)}
                    </span>
                    <span className="text-xs text-[#A896A3]">von {fmtMoney(item.limit)}</span>
                  </div>
                  {vis.showProgressBar && (
                    <div
                      className="relative h-2 w-full rounded-full bg-[#2B2130] overflow-visible"
                      title={
                        monthStats.isCurrentMonth
                          ? `Genutzt: ${item.usedPct} % · Ideal heute (${monthStats.elapsedPct} %)`
                          : `Genutzt: ${item.usedPct} %`
                      }
                    >
                      <div className="h-full w-full rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${barColor}`}
                          style={{ width: `${ratio}%` }}
                        />
                      </div>
                      {monthStats.isCurrentMonth && item.limit > 0 && (
                        <div
                          className="absolute -top-0.5 -bottom-0.5 w-0.5 rounded bg-[#E4B45C] pointer-events-none"
                          style={{ left: `${Math.min(100, Math.max(0, monthStats.elapsedPct))}%` }}
                        />
                      )}
                    </div>
                  )}
                  <p className="text-xs tabular-nums text-[#CFC1CB]">
                    <span
                      className={
                        item.isOver
                          ? 'text-[#E66A6A] font-medium'
                          : aheadOfPace
                            ? 'text-[#E4B45C] font-medium'
                            : 'text-[#6EC494] font-medium'
                      }
                    >
                      {fmtMoney(item.remaining)} {item.isOver ? 'über Limit' : 'frei'}
                    </span>
                    {item.daysRemaining > 0 ? (
                      <>
                        {' · '}
                        {item.daysRemaining} T.
                        {vis.showWeeklyPace ? ` · ${fmtMoney(item.weeklyTarget)}/Wo.` : ''}
                        {vis.showDailyPace ? ` · ${fmtMoney(item.dailyTarget)}/Tag` : ''}
                      </>
                    ) : (
                      ' · Monat abgeschlossen'
                    )}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Cumulative Spending Curve */}
          <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-[#DE6B9C]" />
                  Ausgabenverlauf vs. Ideallinie ({monthStats.label})
                </h2>
                <p className="text-xs text-[#A896A3] mt-0.5">
                  Vergleicht deine aufsummierten Ausgaben mit dem gleichmäßigen Tages-Budget.
                  {monthStats.isCurrentMonth && ' Gelber Marker = heutiges Tempo.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#CFC1CB]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 rounded bg-[#6EC494]" />
                  Verlauf
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0 border-t border-dashed border-[#CFC1CB]/60" />
                  Ideallinie
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0 border-t border-dashed border-[#DE6B9C]/65" />
                  Monatslimit
                </span>
              </div>
            </div>
            <CumulativeSpendChart
              points={monthStats.dailySpendCurve}
              totalLimit={monthStats.totalLimit}
              elapsedDays={monthStats.elapsedDays}
              isCurrentMonth={monthStats.isCurrentMonth}
              isFutureMonth={monthStats.isFutureMonth}
              maskAmounts={maskAmounts}
              fmtMoney={fmtMoney}
            />
            {monthStats.momDeltaEur !== null && (
              <p className="text-xs text-[#A896A3] tabular-nums">
                Vergleich Vormonat:{' '}
                <span className={monthStats.momDeltaEur <= 0 ? 'text-[#6EC494] font-medium' : 'text-[#E4B45C] font-medium'}>
                  {monthStats.momDeltaEur > 0 ? '+' : ''}
                  {fmtMoney(monthStats.momDeltaEur)}
                  {monthStats.momDeltaPct !== null ? ` (${monthStats.momDeltaPct > 0 ? '+' : ''}${monthStats.momDeltaPct} %)` : ''}
                </span>
                {monthStats.momIsPartialComparison
                  ? ` · Hinweis: ${monthStats.elapsedDays} Tage vs. voller Vormonat.`
                  : ' · Vollständiger Monatsvergleich.'}
              </p>
            )}
          </section>

          {/* Monthly Savings Overview Card */}
          <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                  <PiggyBank className="w-4 h-4 text-[#6EC494]" />
                  Spar-Bilanz im {monthStats.label}
                </h2>
                <p className="text-xs text-[#A896A3] mt-0.5">
                  Summe aus erfassten Sparvorteilen (Rabatte, Reste-Rettung, Selbst gekocht) und{' '}
                  {monthStats.isCurrentMonth ? 'prognostizierter Budget-Reserve' : 'Budget-Unterschreitung'}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSubTab('reviews')}
                className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/55 text-xs font-medium text-[#DE6B9C]"
              >
                Zur Quartalsbilanz ({quarterStats.label}) →
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px bg-[#F5EFF3]/[0.08] rounded-xl overflow-hidden border border-[#F5EFF3]/[0.08]">
              <div className="bg-[#18121B] p-3.5">
                <p className="text-xs text-[#A896A3]">
                  {monthStats.isEstimated ? 'Gesamtersparnis (ca.)' : 'Gesamtersparnis'}
                </p>
                <p className="mt-1 text-xl font-semibold text-[#6EC494] tabular-nums">
                  {monthStats.isEstimated && !maskAmounts ? 'ca. ' : ''}
                  {fmtMoney(monthStats.totalCombinedSavedEur)}
                </p>
                <p className="mt-0.5 text-[11px] text-[#CFC1CB] tabular-nums">
                  Ziel: {fmtMoney(monthStats.savingsGoalEur)} ({monthStats.goalProgressPct}%)
                </p>
              </div>
              <div className="bg-[#18121B] p-3.5">
                <p className="text-xs text-[#A896A3]">Angebots- &amp; Korbwechsel</p>
                <p className="mt-1 text-xl font-semibold text-[#90C2F0] tabular-nums">
                  {fmtMoney(monthStats.savingsByKind.offer_discount + monthStats.savingsByKind.basket_swap)}
                </p>
                <p className="mt-0.5 text-[11px] text-[#A896A3] tabular-nums">
                  Deal-Effizienz: {monthStats.dealSavingsRatePct} %
                </p>
              </div>
              <div className="bg-[#18121B] p-3.5">
                <p className="text-xs text-[#A896A3]">Gerettet &amp; selbst gekocht</p>
                <p className="mt-1 text-xl font-semibold text-[#F5EFF3] tabular-nums">
                  {fmtMoney(
                    monthStats.savingsByKind.rescued_food +
                      monthStats.savingsByKind.home_cooked +
                      monthStats.savingsByKind.manual_goal
                  )}
                </p>
                <p className="mt-0.5 text-[11px] text-[#A896A3]">
                  MHD gerettet + statt Auswärts
                </p>
              </div>
              <div className="bg-[#18121B] p-3.5">
                <p className="text-xs text-[#A896A3]">
                  {monthStats.isCurrentMonth ? 'Erw. Budget-Reserve' : 'Budget unter Limit'}
                </p>
                <p className="mt-1 text-xl font-semibold text-[#E4B45C] tabular-nums">
                  {monthStats.isEstimated && !maskAmounts ? 'ca. ' : ''}
                  {fmtMoney(monthStats.budgetSavedEur)}
                </p>
                <p className="mt-0.5 text-[11px] text-[#A896A3] tabular-nums">
                  Ø {fmtMoney(monthStats.dailyAvgSpentEur)} / Tag ausgegeben
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#CFC1CB]">Monats-Sparziel</span>
                <div className="flex items-center gap-2 tabular-nums">
                  <span className="text-[#6EC494] font-medium">
                    {fmtMoney(monthStats.totalCombinedSavedEur)} / {fmtMoney(monthStats.savingsGoalEur)}
                  </span>
                  {onUpdateMonthlySavingsGoal && (
                    <input
                      type="number"
                      min={5}
                      step={5}
                      aria-label="Monatliches Sparziel in Euro"
                      value={preferences?.monthlySavingsGoalEur ?? 65}
                      onChange={(e) => {
                        const nextGoal = Math.max(5, Number(e.target.value) || 5);
                        onUpdateMonthlySavingsGoal(nextGoal);
                        flashNote(`Monatliches Sparziel auf ${formatEur(nextGoal)} aktualisiert.`);
                      }}
                      className="w-16 h-7 rounded bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
                    />
                  )}
                </div>
              </div>
              <div className="h-2 w-full rounded-full bg-[#2B2130] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#6EC494] transition-all"
                  style={{ width: `${monthStats.goalProgressPct}%` }}
                />
              </div>
            </div>
          </section>

          {/* Edit Monthly Limits */}
          <details className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 px-4 py-3">
            <summary className="text-sm font-medium text-[#F5EFF3] cursor-pointer">
              Monatslimits anpassen
            </summary>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {BUDGET_CATEGORIES.map((cat) => (
                <div key={cat}>
                  <label htmlFor={`lim-${cat}`} className="flex items-center gap-1.5 text-xs text-[#A896A3] mb-1">
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: BUDGET_CAT_DOT_COLOR[cat] }}
                    />
                    {cat} (€)
                  </label>
                  <input
                    id={`lim-${cat}`}
                    type="number"
                    min="0"
                    step="10"
                    value={limits[cat]}
                    onChange={(e) => onUpdateLimit(cat, Math.max(0, Number(e.target.value) || 0))}
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3] tabular-nums"
                  />
                </div>
              ))}
            </div>
          </details>

          {/* Manual Expense Entry */}
          <form
            onSubmit={handleSubmit}
            noValidate
            className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-2.5"
          >
            <h2 className="text-xs font-semibold text-[#F5EFF3]">Ausgabe schnell buchen</h2>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
              <div className="sm:col-span-2">
                <label htmlFor="exp-amount" className="block text-xs text-[#CFC1CB] mb-1">
                  Betrag (€)
                </label>
                <input
                  id="exp-amount"
                  type="text"
                  value={amount}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    if (formError) setFormError('');
                  }}
                  placeholder="12,50"
                  className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3] tabular-nums"
                />
              </div>
              <div className="sm:col-span-4">
                <label htmlFor="exp-cat" className="block text-xs text-[#CFC1CB] mb-1">
                  Kategorie
                </label>
                <select
                  id="exp-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as BudgetCategory)}
                  className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
                >
                  {BUDGET_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="exp-source" className="block text-xs text-[#CFC1CB] mb-1">
                  Markt / Quelle
                </label>
                <input
                  id="exp-source"
                  type="text"
                  list="budget-store-list"
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  placeholder="Go Asia"
                  className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
                />
                <datalist id="budget-store-list">
                  {storeSuggestions.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="exp-note" className="block text-xs text-[#CFC1CB] mb-1">
                  Notiz
                </label>
                <input
                  id="exp-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Wocheneinkauf"
                  className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
                />
              </div>
              <div className="sm:col-span-2 flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowAddOptions((v) => !v)}
                  aria-expanded={showAddOptions}
                  title="Datum & Bereich wählen"
                  className={`h-10 px-2.5 inline-flex items-center justify-center rounded-lg border ${
                    showAddOptions
                      ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                      : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showAddOptions ? 'rotate-180' : ''}`} />
                </button>
                <button
                  type="submit"
                  className="flex-1 h-10 inline-flex items-center justify-center gap-1 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-sm font-semibold text-[#F5EFF3]"
                >
                  <Plus className="w-4 h-4" />
                  Buchen
                </button>
              </div>
            </div>
            {showAddOptions && (
              <div className="pt-2 border-t border-[#F5EFF3]/[0.08] flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <label htmlFor="exp-date" className="text-xs text-[#A896A3]">
                    Buchungsdatum (optional):
                  </label>
                  <input
                    id="exp-date"
                    type="date"
                    value={customDate}
                    onChange={(e) => setCustomDate(e.target.value)}
                    className="h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor="exp-scope" className="text-xs text-[#A896A3]">
                    Bereich:
                  </label>
                  <select
                    id="exp-scope"
                    value={expScope}
                    onChange={(e) => setExpScope(e.target.value as ScopeMode)}
                    className="h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                  >
                    <option value="household">Haushalt (gemeinsam)</option>
                    <option value="private">Privat (nur für dich)</option>
                  </select>
                </div>
              </div>
            )}
            {formError && (
              <p role="alert" className="text-xs text-[#E66A6A]">
                {formError}
              </p>
            )}
          </form>

          {/* Compact link to Ledger */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#A896A3] px-1">
            <span>
              {monthExpensesAll.length} Ausgaben &amp; {monthReceipts.length} Bons in {monthStats.label}
              {!receiptReconciledExact && monthStats.receiptCount > 0 && scopeFilter === 'all' && (
                <span className="text-[#E4B45C]">
                  {' · Bon-Abgleich prüfen ('}
                  {monthStats.receiptDeltaEur > 0 ? '+' : ''}
                  {fmtMoney(monthStats.receiptDeltaEur)})
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={() => setSubTab('ledger')}
              className="text-[#DE6B9C] hover:underline font-medium"
            >
              Alle Ausgaben &amp; Bons verwalten →
            </button>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: Monats- & Quartalsbilanz */}
      {subTab === 'reviews' && (
        <div className="space-y-6">
          {/* Quarter Switcher & Export */}
          <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <CalendarRange className="w-5 h-5 text-[#DE6B9C]" />
              <div>
                <h2 className="text-sm font-semibold text-[#F5EFF3]">
                  Quartalsrückblick {quarterStats.label}
                </h2>
                <p className="text-xs text-[#A896A3]">
                  {quarterStats.months.map((m) => m.shortLabel).join(' · ')} — Ausgaben, Budget-Reserven &amp; erfasste Sparvorteile
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 rounded-lg bg-[#120F14] border border-[#F5EFF3]/10 p-1">
                <button
                  type="button"
                  onClick={() => setSelectedQuarter((q) => shiftQuarterKey(q, -1))}
                  aria-label="Vorheriges Quartal"
                  className="w-7 h-7 rounded-md hover:bg-[#241B28] inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3]"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-2.5 text-xs sm:text-sm font-semibold text-[#F5EFF3] tabular-nums min-w-[76px] text-center">
                  {quarterStats.label}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedQuarter((q) => shiftQuarterKey(q, 1))}
                  aria-label="Nächstes Quartal"
                  className="w-7 h-7 rounded-md hover:bg-[#241B28] inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3]"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  downloadTextFile(
                    `sparkueche-bilanz-${quarterStats.quarterKey}.csv`,
                    buildQuarterlyReviewCsv(quarterStats),
                    'text/csv;charset=utf-8'
                  );
                  flashNote(`Quartalsbilanz ${quarterStats.label} als CSV heruntergeladen.`);
                }}
                className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs text-[#F5EFF3] inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5 text-[#DE6B9C]" />
                CSV
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadTextFile(
                    `sparkueche-review-${quarterStats.quarterKey}.md`,
                    formatQuarterlyReviewMarkdown(quarterStats),
                    'text/markdown;charset=utf-8'
                  );
                  flashNote(`Quartalsbericht ${quarterStats.label} als Markdown exportiert.`);
                }}
                className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs text-[#F5EFF3] inline-flex items-center gap-1.5"
              >
                <FileText className="w-3.5 h-3.5 text-[#DE6B9C]" />
                Bericht (.md)
              </button>
            </div>
          </div>

          {/* Quarter KPI Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl bg-[#1D1620] border border-[#6EC494]/30 p-4 space-y-1.5">
              <p className="text-xs text-[#A896A3]">
                {quarterStats.isEstimate && quarterStats.hasData
                  ? 'Quartals-Ersparnis (ca.-Schätzung)'
                  : 'Quartals-Ersparnis gesamt'}
              </p>
              <p className="text-2xl font-semibold text-[#6EC494] tabular-nums">
                {!quarterStats.hasData
                  ? fmtMoney(0)
                  : quarterStats.isEstimate
                    ? `${maskAmounts ? '' : 'ca. '}${fmtMoney(quarterStats.estimatedQuarterSavedEur)}`
                    : fmtMoney(quarterStats.realizedSavedEur)}
              </p>
              <p className="text-xs text-[#CFC1CB] tabular-nums">
                {!quarterStats.hasData ? (
                  'Noch keine Daten in diesem Quartal'
                ) : quarterStats.isEstimate ? (
                  <>
                    Realisiert: {fmtMoney(quarterStats.realizedSavedEur)} · Sparquote{' '}
                    {quarterStats.savingsRatePct} %
                  </>
                ) : (
                  <>
                    Sparquote {quarterStats.savingsRatePct} %
                    {quarterStats.savedDeltaVsPrevEur !== null && (
                      <span className="text-[#A896A3]">
                        {' · '}
                        {quarterStats.savedDeltaVsPrevEur >= 0 ? '+' : ''}
                        {fmtMoney(quarterStats.savedDeltaVsPrevEur)} vs. {quarterStats.prevQuarterKey}
                      </span>
                    )}
                  </>
                )}
              </p>
            </div>

            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-1.5">
              <p className="text-xs text-[#A896A3]">Quartals-Ausgaben</p>
              <p className="text-2xl font-semibold text-[#F5EFF3] tabular-nums">
                {fmtMoney(quarterStats.totalSpent)}
              </p>
              <p className="text-xs text-[#CFC1CB] inline-flex flex-wrap items-center gap-1 tabular-nums">
                Ø {fmtMoney(quarterStats.avgMonthlySpentEur)} / Monat
                {quarterStats.spentDeltaVsPrevPct !== null && (
                  <span
                    className={`inline-flex items-center ${
                      quarterStats.spentDeltaVsPrevPct <= 0 ? 'text-[#6EC494]' : 'text-[#E4B45C]'
                    }`}
                  >
                    {quarterStats.spentDeltaVsPrevPct <= 0 ? (
                      <ArrowDownRight className="w-3.5 h-3.5" />
                    ) : (
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    )}
                    {quarterStats.spentDeltaVsPrevPct > 0 ? '+' : ''}
                    {quarterStats.spentDeltaVsPrevPct} %
                  </span>
                )}
              </p>
            </div>

            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-1.5">
              <p className="text-xs text-[#A896A3]">
                {quarterStats.isEstimate ? 'Erw. Budget-Reserve' : 'Budget-Unterschreitung'}
              </p>
              <p className="text-2xl font-semibold text-[#E4B45C] tabular-nums">
                {quarterStats.isEstimate && quarterStats.budgetSavedEur > 0 && !maskAmounts ? 'ca. ' : ''}
                {fmtMoney(quarterStats.budgetSavedEur)}
              </p>
              <p className="text-xs text-[#A896A3] tabular-nums">
                {quarterStats.monthsWithDataCount > 0 && quarterStats.monthsWithDataCount < 3
                  ? `von ${fmtMoney(quarterStats.activeMonthsLimit)} (${quarterStats.monthsWithDataCount} aktive Mon. · ${quarterStats.budgetUsedPct} %)`
                  : `von ${fmtMoney(quarterStats.totalLimit)} Quartalslimit (${quarterStats.budgetUsedPct} %)`}
              </p>
            </div>

            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-1.5">
              <p className="text-xs text-[#A896A3]">Deals, Rettung &amp; Kochen</p>
              <p className="text-2xl font-semibold text-[#DE6B9C] tabular-nums">
                {fmtMoney(quarterStats.trackedSavingsEur)}
              </p>
              <p className="text-xs text-[#CFC1CB] tabular-nums">
                Deal-Effizienz {quarterStats.dealSavingsRatePct} % · {quarterStats.totalMealsCooked}× gekocht ·{' '}
                {quarterStats.dealEventsCount} Deals
              </p>
            </div>
          </div>

          {/* 3-Month Visual Comparison + Savings Donut */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-7 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#F5EFF3]">
                  Monatsvergleich in {quarterStats.label}
                </h3>
                <div className="flex items-center gap-3 text-[11px] text-[#CFC1CB]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#C94B82]" />
                    Ausgaben
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#6EC494]" />
                    Ersparnis
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0 border-t border-dashed border-[#E4B45C]" />
                    Limit
                  </span>
                </div>
              </div>

              <QuarterComparisonChart
                months={quarterStats.months}
                selectedMonth={selectedMonth}
                onSelectMonth={setSelectedMonth}
                fmtMoney={fmtMoney}
              />

              <div className="space-y-2">
                {quarterStats.months.map((m) => {
                  const isActiveMonth = m.yearMonth === selectedMonth;
                  return (
                    <button
                      key={m.yearMonth}
                      type="button"
                      onClick={() => setSelectedMonth(m.yearMonth)}
                      className={`w-full text-left rounded-lg border px-3 py-2.5 transition-colors flex flex-wrap items-center justify-between gap-2 text-xs ${
                        isActiveMonth
                          ? 'bg-[#241B28] border-[#C94B82]/55'
                          : 'bg-[#161119] border-[#F5EFF3]/[0.07] hover:border-[#F5EFF3]/20'
                      }`}
                    >
                      <div>
                        <span className="font-semibold text-[#F5EFF3]">{m.label}</span>
                        <span className="ml-2 text-[11px] text-[#A896A3] tabular-nums">
                          {m.txCount} Buchungen · {m.mealsCookedCount}× gekocht
                        </span>
                      </div>
                      <div className="flex items-center gap-3 tabular-nums">
                        {!m.hasData ? (
                          <span className="text-[#A896A3]">
                            {m.isFutureMonth ? 'Ausstehend' : 'Keine Daten'}
                          </span>
                        ) : (
                          <>
                            <span className="text-[#CFC1CB]">
                              Ausgaben: <strong className={m.totalSpent > m.totalLimit ? 'text-[#E66A6A]' : 'text-[#F5EFF3]'}>{fmtMoney(m.totalSpent)}</strong>
                            </span>
                            <span className="text-[#6EC494] font-semibold">
                              Gespart: {m.isEstimated && !maskAmounts ? 'ca. ' : ''}
                              {fmtMoney(m.totalCombinedSavedEur)}
                            </span>
                          </>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-[#A896A3]">
                Klick auf einen Balken oder Monat wechselt das Ersparnis-Protokoll &amp; die Monatsansicht.
                Gestrichelte grüne Balken zeigen laufende Monats-Hochrechnungen.
              </p>
            </section>

            <section className="lg:col-span-5 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
              <h3 className="text-sm font-semibold text-[#F5EFF3]">Woher kommt die Ersparnis?</h3>
              <div className="flex flex-col items-center gap-4">
                <SavingsDonutChart
                  slices={savingsDonutSlices}
                  centerValue={fmtMoney(quarterStats.trackedSavingsEur)}
                  centerLabel="Erfasst"
                  size={136}
                />
                <div className="w-full space-y-2.5">
                  {(Object.keys(SAVINGS_KIND_LABELS) as SavingsKind[]).map((kind) => {
                    const val = quarterStats.savingsByKind[kind];
                    const share =
                      quarterStats.trackedSavingsEur > 0
                        ? Math.round((val / quarterStats.trackedSavingsEur) * 100)
                        : 0;
                    return (
                      <div key={kind} className="space-y-1 text-xs">
                        <div className="flex justify-between gap-2 tabular-nums">
                          <span className="text-[#CFC1CB] inline-flex items-center gap-1.5 truncate">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: SAVINGS_KIND_COLORS[kind] }}
                            />
                            {SAVINGS_KIND_LABELS[kind]}
                          </span>
                          <span className="font-medium text-[#F5EFF3] shrink-0">
                            {fmtMoney(val)} <span className="text-[#A896A3]">({share}%)</span>
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[#2B2130] overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${share}%`, backgroundColor: SAVINGS_KIND_COLORS[kind] }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 border-t border-[#F5EFF3]/10 space-y-2">
                <h4 className="text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5">
                  <Store className="w-3.5 h-3.5 text-[#90C2F0]" />
                  Top-Märkte im Quartal
                </h4>
                {quarterStats.storeLeaderboard.length === 0 ? (
                  <p className="text-xs text-[#A896A3]">Noch keine Marktbuchungen in diesem Quartal.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {quarterStats.storeLeaderboard.slice(0, 5).map((st) => (
                      <li key={st.store} className="flex items-center justify-between gap-2 tabular-nums">
                        <span className="text-[#CFC1CB] truncate">
                          {st.store}{' '}
                          <span className="text-[#A896A3]">
                            ({st.txCount}× · Ø {fmtMoney(st.avgBasketEur)})
                          </span>
                        </span>
                        <span className="font-medium text-[#F5EFF3] shrink-0">
                          {fmtMoney(st.spent)} <span className="text-[#A896A3]">({st.sharePct}%)</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>

          {/* Manual Savings Entry + Savings Log for Selected Month */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {onAddSavings && (
              <form
                onSubmit={handleAddSavingsSubmit}
                className="lg:col-span-5 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-3"
              >
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#6EC494]" />
                  <h3 className="text-sm font-semibold text-[#F5EFF3]">
                    Eigene Ersparnis erfassen ({formatMonthNameDe(selectedMonth)})
                  </h3>
                </div>
                <p className="text-xs text-[#A896A3]">
                  Halte bewusst fest, wie viel du durch Vorratskochen, Angebotswechsel oder Verzicht auf Auswärtsessen gespart hast.
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="sav-amount" className="block text-xs text-[#CFC1CB] mb-1">
                      Ersparnis (€)
                    </label>
                    <input
                      id="sav-amount"
                      type="text"
                      value={savAmount}
                      onChange={(e) => {
                        setSavAmount(e.target.value);
                        if (savError) setSavError('');
                      }}
                      placeholder="4,50"
                      className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="sav-kind" className="block text-xs text-[#CFC1CB] mb-1">
                      Art
                    </label>
                    <select
                      id="sav-kind"
                      value={savKind}
                      onChange={(e) => setSavKind(e.target.value as SavingsKind)}
                      className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                    >
                      {(Object.keys(SAVINGS_KIND_LABELS) as SavingsKind[]).map((k) => (
                        <option key={k} value={k}>
                          {SAVINGS_KIND_LABELS[k]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="sav-label" className="block text-xs text-[#CFC1CB] mb-1">
                      Beschreibung
                    </label>
                    <input
                      id="sav-label"
                      type="text"
                      value={savLabel}
                      onChange={(e) => {
                        setSavLabel(e.target.value);
                        if (savError) setSavError('');
                      }}
                      placeholder="z. B. Kaffee selbst gebrüht"
                      className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                    />
                  </div>
                  <div>
                    <label htmlFor="sav-store" className="block text-xs text-[#CFC1CB] mb-1">
                      Markt (optional)
                    </label>
                    <input
                      id="sav-store"
                      type="text"
                      list="budget-store-list"
                      value={savStore}
                      onChange={(e) => setSavStore(e.target.value)}
                      placeholder="Penny"
                      className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="sav-date" className="block text-xs text-[#CFC1CB] mb-1">
                    Datum (optional)
                  </label>
                  <input
                    id="sav-date"
                    type="date"
                    value={savDate}
                    onChange={(e) => setSavDate(e.target.value)}
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                  />
                </div>
                {savError && <p className="text-xs text-[#E66A6A]">{savError}</p>}
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Sparbuchung speichern
                </button>
              </form>
            )}

            <section
              className={`${onAddSavings ? 'lg:col-span-7' : 'lg:col-span-12'} rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-3`}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#F5EFF3]">
                  Ersparnis-Protokoll in {monthStats.label} ({monthStats.savingsEntries.length})
                </h3>
                <span className="text-xs font-semibold text-[#6EC494] tabular-nums">
                  {fmtMoney(monthStats.trackedSavingsEur)}
                </span>
              </div>
              {monthStats.savingsEntries.length === 0 ? (
                <p className="text-xs text-[#A896A3]">
                  In diesem Monat noch keine Sparbuchungen — Angebotswechsel im Wochenplan, Reste-Kochen und eigene Buchungen erscheinen automatisch hier.
                </p>
              ) : (
                <ul className="divide-y divide-[#F5EFF3]/[0.07]">
                  {monthStats.savingsEntries.map((s) => (
                    <li key={s.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0 flex items-start gap-2.5">
                        <span
                          className="w-2 h-2 rounded-full mt-1.5 shrink-0"
                          style={{ backgroundColor: SAVINGS_KIND_COLORS[s.kind] }}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#F5EFF3] truncate">{s.label}</p>
                          <p className="text-[#A896A3] tabular-nums">
                            {s.dateIso} · {SAVINGS_KIND_SHORT[s.kind]}
                            {s.store ? ` · ${s.store}` : ''}
                            {s.note ? ` · ${s.note}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-sm font-semibold text-[#6EC494] tabular-nums">
                          +{fmtMoney(s.amountEur)}
                        </span>
                        {onDeleteSavings && (
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteSavings(s.id);
                              flashNote(`Sparbuchung „${s.label}“ entfernt.`);
                            }}
                            aria-label={`Sparbuchung ${s.label} löschen`}
                            className="p-1 text-[#A896A3] hover:text-[#E66A6A]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: Statistiken & Vorratswert */}
      {subTab === 'stats' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-1.5">
              <p className="text-xs text-[#A896A3]">Geschätzter Vorratswert</p>
              <p className="text-2xl font-semibold text-[#F5EFF3] tabular-nums">
                {fmtMoney(pantryStats.estimatedTotalValueEur)}
              </p>
              <p className="text-xs text-[#CFC1CB] tabular-nums">
                {pantryStats.activeItemsCount} aktive Artikel · {pantryStats.totalUnits} Einheiten
                {pantryStats.emptyItemsCount > 0 ? ` (${pantryStats.emptyItemsCount} leer)` : ''}
              </p>
              <p className="text-[11px] text-[#A896A3] tabular-nums">
                {pantryStats.pricedItemsCount} mit Preis ({pantryStats.pricedValueSharePct} % Wert) ·{' '}
                {pantryStats.missingPriceCount} geschätzt (1,50 €/Art.)
              </p>
            </div>

            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-1.5">
              <p className="text-xs text-[#A896A3]">Wert mit baldigem MHD-Risiko</p>
              <p
                className={`text-2xl font-semibold tabular-nums ${
                  pantryStats.atRiskValueEur > 6 ? 'text-[#E4B45C]' : 'text-[#6EC494]'
                }`}
              >
                {fmtMoney(pantryStats.atRiskValueEur)}
              </p>
              <p className="text-xs text-[#CFC1CB] tabular-nums">
                {pantryStats.criticalCount} kritisch · {pantryStats.soonCount} diese Woche
              </p>
              <p className="text-[11px] text-[#A896A3]">
                Gewichtung: 100 % kritisch · 50 % diese Woche
              </p>
            </div>

            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-1.5">
              <p className="text-xs text-[#A896A3]">Reste-Rettungs-Score</p>
              <p className="text-2xl font-semibold text-[#6EC494] tabular-nums">
                {pantryStats.wasteRescueScore === 0
                  ? '—'
                  : `${pantryStats.wasteRescueScore} / 100`}
              </p>
              <p className="text-xs text-[#CFC1CB] tabular-nums">
                {pantryStats.wasteRescueScore === 0
                  ? 'Noch keine Daten'
                  : `${pantryStats.openedItemsCount} offen · ${pantryStats.sealedPacksCount} verschlossen`}
              </p>
              <p className="text-[11px] text-[#A896A3]">
                Basis 72 · +4× Rettung · +2× Kochen · −MHD-Risiko
              </p>
            </div>

            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-1.5">
              <p className="text-xs text-[#A896A3]">Koch- &amp; Angebots-Quote</p>
              <p className="text-2xl font-semibold text-[#DE6B9C] tabular-nums">
                {pantryStats.totalMealsCooked}× gekocht
              </p>
              <p className="text-xs text-[#CFC1CB] tabular-nums inline-flex items-center gap-1">
                <Clock className="w-3 h-3 text-[#A896A3]" />
                {pantryStats.avgPrepMinutes > 0
                  ? `Ø ${pantryStats.avgPrepMinutes} Min. Zubereitung`
                  : 'Noch keine Kochdaten'}
              </p>
              <p className="text-[11px] text-[#A896A3] tabular-nums">
                {pantryStats.discountedOffersCount > 0
                  ? `Ø −${pantryStats.avgOfferDiscountPct}% bei ${pantryStats.discountedOffersCount} Deals`
                  : 'Aktuell keine reduzierten Deals'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-6 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#F5EFF3]">Vorratswert nach Kategorie</h3>
                <span className="text-[11px] text-[#A896A3] tabular-nums">
                  Exakt: {fmtMoney(pantryStats.knownValueEur)} · Geschätzt: {fmtMoney(pantryStats.estimatedPlaceholderValueEur)}
                </span>
              </div>
              <div className="flex flex-col sm:flex-row items-center gap-5">
                <SavingsDonutChart
                  slices={inventoryDonutSlices}
                  centerValue={fmtMoney(pantryStats.estimatedTotalValueEur)}
                  centerLabel="Vorrat"
                  size={142}
                />
                <div className="flex-1 w-full space-y-2.5">
                  {pantryStats.byCategory.map((row, idx) => (
                    <div key={row.category} className="space-y-1 text-xs">
                      <div className="flex justify-between gap-2 tabular-nums">
                        <span className="text-[#CFC1CB] inline-flex items-center gap-1.5 truncate">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{
                              backgroundColor:
                                INVENTORY_DONUT_PALETTE[idx % INVENTORY_DONUT_PALETTE.length],
                            }}
                          />
                          {row.category}{' '}
                          <span className="text-[#A896A3]">({row.count})</span>
                        </span>
                        <span className="text-[#F5EFF3] font-medium shrink-0">
                          {fmtMoney(row.valueEur)} ({row.sharePct}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#2B2130] overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${row.sharePct}%`,
                            backgroundColor:
                              INVENTORY_DONUT_PALETTE[idx % INVENTORY_DONUT_PALETTE.length],
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section className="lg:col-span-6 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-[#F5EFF3]">Bestand nach Lagerort</h3>
                <div className="mt-3 space-y-2.5 text-xs">
                  {pantryStats.byLocation.length === 0 ? (
                    <p className="text-[#A896A3]">Noch kein aktiver Vorrat erfasst.</p>
                  ) : (
                    pantryStats.byLocation.map((loc) => {
                      const barPct = Math.round((loc.valueEur / maxLocationVal) * 100);
                      return (
                        <div key={loc.location} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 tabular-nums">
                            <span className="text-[#CFC1CB]">
                              {loc.location} <span className="text-[#A896A3]">({loc.count} Artikel)</span>
                            </span>
                            <span className="font-medium text-[#F5EFF3]">
                              {fmtMoney(loc.valueEur)}{' '}
                              <span className="text-[#A896A3]">({loc.sharePct}%)</span>
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-[#2B2130] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#6EC494]"
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-[#F5EFF3]/10">
                <h4 className="text-xs font-semibold text-[#F5EFF3]">
                  Kategorie-Anteile im {monthStats.label}
                </h4>
                <div className="mt-2.5 space-y-2 text-xs">
                  {monthStats.categoryBreakdown.map((c) => (
                    <div key={c.category} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 tabular-nums">
                        <span className="text-[#CFC1CB] inline-flex items-center gap-1.5 truncate">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: BUDGET_CAT_DOT_COLOR[c.category] }}
                          />
                          {c.category}
                        </span>
                        <span className="text-[#F5EFF3] font-medium shrink-0">
                          {fmtMoney(c.spent)}{' '}
                          <span className="text-[#A896A3]">
                            ({c.sharePct}% · {c.usedPct}% Limit)
                          </span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#2B2130] overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${c.sharePct}%`,
                            backgroundColor: BUDGET_CAT_DOT_COLOR[c.category],
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-7 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                <Store className="w-4 h-4 text-[#90C2F0]" />
                Top-Märkte im {monthStats.label}
              </h3>
              {monthStats.storeLeaderboard.length === 0 ? (
                <p className="text-xs text-[#A896A3]">
                  In {monthStats.label} wurden noch keine Einkäufe verbucht.
                </p>
              ) : (
                <div className="space-y-2.5 text-xs">
                  {monthStats.storeLeaderboard.map((st) => (
                    <div key={st.store} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 tabular-nums">
                        <span className="text-[#F5EFF3] font-medium truncate">
                          {st.store}{' '}
                          <span className="font-normal text-[#A896A3]">
                            ({st.txCount}× · Ø {fmtMoney(st.avgBasketEur)})
                          </span>
                        </span>
                        <span className="text-[#F5EFF3] font-semibold shrink-0">
                          {fmtMoney(st.spent)} <span className="text-[#A896A3]">({st.sharePct}%)</span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#2B2130] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#90C2F0]"
                          style={{ width: `${Math.round((st.spent / maxStoreMonthVal) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="lg:col-span-5 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                <Utensils className="w-4 h-4 text-[#DE6B9C]" />
                Top-Küchen (Kochhistorie)
              </h3>
              {pantryStats.topCuisines.length === 0 ? (
                <p className="text-xs text-[#A896A3]">
                  Sobald du Rezepte als gekocht abhakst, siehst du hier deine bevorzugten Küchen.
                </p>
              ) : (
                <div className="space-y-2.5 text-xs">
                  {pantryStats.topCuisines.slice(0, 6).map((c) => (
                    <div key={c.cuisine} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 tabular-nums">
                        <span className="text-[#CFC1CB]">{c.cuisine}</span>
                        <span className="font-medium text-[#F5EFF3]">{c.count}×</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#2B2130] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#DE6B9C]"
                          style={{ width: `${Math.round((c.count / maxCuisineCount) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* SUB-TAB 4: Ausgaben & Bons */}
      {subTab === 'ledger' && (
        <div className="space-y-5">
          {/* Reconciliation Strip */}
          <div
            className={`rounded-xl border p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-center ${
              receiptReconciledExact
                ? 'bg-[#6EC494]/10 border-[#6EC494]/30'
                : 'bg-[#1D1620] border-[#F5EFF3]/10'
            }`}
          >
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#A896A3]">
                Verbuchte Ausgaben ({monthExpensesAll.length})
              </p>
              <p className="text-lg font-semibold text-[#F5EFF3] tabular-nums">
                {fmtMoney(monthStats.totalSpent)}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#A896A3]">
                Bon-Archiv ({monthStats.receiptCount})
              </p>
              <p className="text-lg font-semibold text-[#90C2F0] tabular-nums">
                {fmtMoney(monthStats.receiptsTotalEur)}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#A896A3]">Differenz</p>
              <p
                className={`text-lg font-semibold tabular-nums ${
                  receiptReconciledExact
                    ? 'text-[#6EC494]'
                    : deltaAbs < 0.02
                      ? 'text-[#CFC1CB]'
                      : 'text-[#E4B45C]'
                }`}
              >
                {monthStats.receiptDeltaEur > 0 ? '+' : ''}
                {fmtMoney(monthStats.receiptDeltaEur)}
              </p>
            </div>
            <div className="text-xs text-[#CFC1CB] flex items-start gap-2">
              {receiptReconciledExact ? (
                <CheckCircle2 className="w-4 h-4 text-[#6EC494] shrink-0 mt-0.5" />
              ) : scopeFilter !== 'all' ? (
                <Info className="w-4 h-4 text-[#90C2F0] shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-[#E4B45C] shrink-0 mt-0.5" />
              )}
              <span>
                {scopeFilter !== 'all'
                  ? 'Filter aktiv: Das Bon-Archiv enthält immer den gesamten Haushalt.'
                  : receiptReconciledExact
                    ? 'Stimmt exakt mit dem Bon-Archiv überein.'
                    : monthStats.receiptDeltaEur > 0
                      ? 'Enthält manuelle Buchungen oder Einkäufe ohne archivierten Bon.'
                      : monthStats.receiptDeltaEur < 0
                        ? 'Archivierte Bons liegen über den verbuchten Ausgaben.'
                        : 'Noch keine Buchungen oder Bons in diesem Monat.'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-7 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#F5EFF3]">
                  Ausgaben in {formatMonthNameDe(selectedMonth)} ({filteredExpenses.length})
                </h2>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      downloadTextFile(
                        `sparkueche-ausgaben-${selectedMonth}.csv`,
                        buildExpensesCsv(filteredExpenses),
                        'text/csv;charset=utf-8'
                      );
                      flashNote(`${filteredExpenses.length} Ausgaben als CSV exportiert.`);
                    }}
                    className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 hover:border-[#C94B82]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3]"
                  >
                    <Download className="w-3 h-3 text-[#DE6B9C]" />
                    CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowExpFilter((v) => !v)}
                    aria-expanded={showExpFilter}
                    className={`h-8 px-2.5 inline-flex items-center gap-1 rounded-lg border text-xs ${
                      showExpFilter || activeExpFilterCount > 0
                        ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                        : 'bg-[#1D1620] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                    }`}
                  >
                    <Filter className="w-3 h-3 text-[#DE6B9C]" />
                    Filter{activeExpFilterCount > 0 ? ` (${activeExpFilterCount})` : ''}
                  </button>
                  <SortControl
                    id="exp-sort"
                    label="Ausgaben sortieren"
                    options={EXPENSE_SORT_OPTIONS}
                    value={expSort}
                    direction={expSortDir}
                    onChangeValue={(next) => {
                      setExpSort(next);
                      setExpSortDir(next === 'spentAt' || next === 'amountEur' ? 'desc' : 'asc');
                    }}
                    onToggleDirection={() => setExpSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                  />
                </div>
              </div>

              {showExpFilter && (
                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-2.5 flex flex-wrap gap-2">
                  <div className="relative flex-1 min-w-[160px]">
                    <Search className="w-3.5 h-3.5 text-[#A896A3] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      aria-label="Ausgaben durchsuchen"
                      value={expSearch}
                      onChange={(e) => setExpSearch(e.target.value)}
                      placeholder="Markt oder Notiz suchen …"
                      className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#F5EFF3]"
                    />
                  </div>
                  <select
                    aria-label="Kategorie filtern"
                    value={expCatFilter}
                    onChange={(e) => setExpCatFilter(e.target.value as 'Alle' | BudgetCategory)}
                    className="h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                  >
                    <option value="Alle">Alle Kategorien</option>
                    {BUDGET_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {filteredExpenses.length === 0 ? (
                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-sm text-[#CFC1CB]">
                  Keine Ausgaben für diese Auswahl.
                </div>
              ) : (
                <ul className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07]">
                  {filteredExpenses.map((exp) => {
                    const cleanSource = isReceiptNoiseLabel(exp.source)
                      ? sanitizeReceiptStoreLabel(exp.source)
                      : exp.source;
                    return (
                      <li key={exp.id} className="px-4 py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0 flex items-start gap-2.5">
                          <span
                            className="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0"
                            style={{ backgroundColor: BUDGET_CAT_DOT_COLOR[exp.budgetCategory] }}
                            title={exp.budgetCategory}
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[#F5EFF3] truncate">
                              {cleanSource}
                              {vis.showNote && exp.note && !preferences?.privacy?.hideSensitiveNotes && (
                                <span className="font-normal text-[#CFC1CB]"> · {exp.note}</span>
                              )}
                            </p>
                            <p className="text-xs text-[#A896A3] tabular-nums mt-0.5">
                              {exp.spentAt}
                              {vis.showCategory ? ` · ${exp.budgetCategory}` : ''}
                              {exp.scope === 'private' ? ' · Privat' : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-sm font-semibold tabular-nums text-[#F5EFF3]">
                            {fmtMoney(exp.amountEur)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteExpense(exp.id);
                              flashNote(`Ausgabe „${cleanSource}“ gelöscht.`);
                            }}
                            aria-label={`Ausgabe ${cleanSource} über ${formatEur(exp.amountEur)} löschen`}
                            className="w-8 h-8 rounded-lg text-[#A896A3] hover:text-[#E66A6A] inline-flex items-center justify-center"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="lg:col-span-5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#F5EFF3]">
                  Kassenbon-Archiv ({monthReceipts.length})
                  {scopeFilter !== 'all' && (
                    <span className="ml-1.5 text-[11px] font-normal text-[#A896A3]">(gesamt)</span>
                  )}
                </h2>
                {monthReceipts.length > 1 && (
                  <SortControl
                    id="rcpt-sort"
                    label="Kassenbons sortieren"
                    options={RECEIPT_SORT_OPTIONS}
                    value={rcptSort}
                    direction={rcptSortDir}
                    onChangeValue={(next) => {
                      setRcptSort(next);
                      setRcptSortDir(next === 'sourceLabel' ? 'asc' : 'desc');
                    }}
                    onToggleDirection={() => setRcptSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                  />
                )}
              </div>
              {monthReceipts.length === 0 ? (
                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-sm text-[#CFC1CB]">
                  Keine archivierten Bons in diesem Monat.
                </div>
              ) : (
                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07] overflow-hidden">
                  {monthReceipts.map((rcpt) => {
                    const total = receiptTotal(rcpt);
                    const cleanLabel = isReceiptNoiseLabel(rcpt.sourceLabel)
                      ? sanitizeReceiptStoreLabel(rcpt.sourceLabel, '', rcpt.items)
                      : rcpt.sourceLabel;
                    const cleanNote = sanitizeReceiptExcludedNote(rcpt.excludedNote);
                    const isBrokenEmpty = rcpt.items.length === 0 && total <= 0;
                    const breakdownParts = [
                      rcpt.cookingTotalEur > 0 ? `${fmtMoney(rcpt.cookingTotalEur)} Kochen` : '',
                      rcpt.snacksTotalEur > 0 ? `${fmtMoney(rcpt.snacksTotalEur)} Snacks` : '',
                      rcpt.otherFoodTotalEur > 0 ? `${fmtMoney(rcpt.otherFoodTotalEur)} Sonstiges` : '',
                    ].filter(Boolean);

                    return (
                      <div key={rcpt.id} className="px-4 py-3 flex items-start gap-2">
                        <details className="flex-1 min-w-0">
                          <summary className="text-sm font-medium text-[#F5EFF3] tabular-nums cursor-pointer">
                            <span>
                              {rcpt.scannedAt} · {cleanLabel} — {fmtMoney(total)} ({rcpt.items.length})
                            </span>
                            {breakdownParts.length > 0 && (
                              <span className="block text-[11px] font-normal text-[#A896A3] mt-0.5 pl-3">
                                {breakdownParts.join(' · ')}
                              </span>
                            )}
                          </summary>
                          {isBrokenEmpty && (
                            <p className="mt-2 text-[11px] text-[#F5B5B5]">
                              Leerer Beleg (vermutlich EC-Kundenbeleg oder verblasstes Blaupapier) — kann gelöscht werden.
                            </p>
                          )}
                          {rcpt.items.length > 1 && (
                            <div className="mt-2.5 flex justify-end">
                              <SortControl
                                id={`rcpt-items-sort-${rcpt.id}`}
                                label={`Positionen von ${cleanLabel} sortieren`}
                                options={RECEIPT_ITEM_SORT_OPTIONS}
                                value={rcptItemSort}
                                direction={rcptItemSortDir}
                                onChangeValue={(next) => {
                                  setRcptItemSort(next);
                                  setRcptItemSortDir(next === 'name' ? 'asc' : 'desc');
                                }}
                                onToggleDirection={() => setRcptItemSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                              />
                            </div>
                          )}
                          {rcpt.items.length > 0 && (
                            <ul className="mt-2 space-y-1 text-xs text-[#CFC1CB]">
                              {sortReceiptItems(rcpt.items).map((it, idx) => (
                                <li key={idx} className="flex justify-between gap-2 tabular-nums">
                                  <span>
                                    {it.quantity} × {it.name} {it.amount ? `(${it.amount})` : ''}
                                  </span>
                                  <span className="text-[#A896A3]">{fmtMoney(it.priceEur)}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                          {cleanNote && (
                            <p className="mt-2 text-[11px] text-[#E4B45C]">{cleanNote}</p>
                          )}
                        </details>
                        {onDeleteReceipt && (
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteReceipt(rcpt.id);
                              flashNote(`Kassenbon „${cleanLabel}“ aus dem Archiv entfernt.`);
                            }}
                            aria-label={`Kassenbon ${cleanLabel} vom ${rcpt.scannedAt} löschen`}
                            className="w-8 h-8 rounded-lg text-[#A896A3] hover:text-[#E66A6A] hover:bg-[#241B28] inline-flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
});
