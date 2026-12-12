import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Filter, Plus, Search, Trash2 } from 'lucide-react';
import { DisplayOptionsMenu } from '../components/DisplayOptionsMenu';
import { SortControl, type SortOption } from '../components/SortControl';
import { DEFAULT_DISPLAY_PREFERENCES, EXPANDED_STORE_CATALOG } from '../lib/catalogs';
import {
  BUDGET_CATEGORIES,
  DEFAULT_STORES,
  calculateBudgetPacing,
  formatEur,
  parseGermanFloat,
} from '../lib/domain';
import { REFERENCE_MONTH, REFERENCE_TODAY_ISO } from '../lib/seedData';
import type {
  ArchivedReceipt,
  BudgetCategory,
  DisplayPreferences,
  ExpenseEntry,
  SortDirection,
} from '../lib/types';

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

interface BudgetTabProps {
  limits: Record<BudgetCategory, number>;
  expenses: ExpenseEntry[];
  receipts: ArchivedReceipt[];
  todayIso?: string;
  selectedStores?: string[];
  display?: DisplayPreferences;
  onChangeDisplay?: (next: DisplayPreferences) => void;
  onUpdateLimit: (category: BudgetCategory, value: number) => void;
  onAddExpense: (entry: Omit<ExpenseEntry, 'id'>) => void;
  onDeleteExpense: (id: string) => void;
  defaultMonth?: string;
}

function shiftMonth(yearMonth: string, delta: number): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatMonthTitle(yearMonth: string): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const names = [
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
  return `${names[(m - 1 + 12) % 12]} ${y}`;
}

function receiptTotal(rcpt: ArchivedReceipt): number {
  return rcpt.cookingTotalEur + rcpt.snacksTotalEur + rcpt.otherFoodTotalEur;
}

export const BudgetTab: React.FC<BudgetTabProps> = ({
  limits,
  expenses,
  receipts,
  todayIso = REFERENCE_TODAY_ISO,
  selectedStores = DEFAULT_STORES,
  display = DEFAULT_DISPLAY_PREFERENCES,
  onChangeDisplay,
  onUpdateLimit,
  onAddExpense,
  onDeleteExpense,
  defaultMonth = REFERENCE_MONTH,
}) => {
  const vis = display.budget;
  const storeSuggestions = useMemo(
    () => Array.from(new Set([...selectedStores, ...EXPANDED_STORE_CATALOG])),
    [selectedStores]
  );

  const [selectedMonth, setSelectedMonth] = useState(defaultMonth);
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<BudgetCategory>('Kochen & Grundnahrungsmittel');
  const [source, setSource] = useState('');
  const [note, setNote] = useState('');
  const [customDate, setCustomDate] = useState('');
  const [showAddOptions, setShowAddOptions] = useState(false);
  const [formError, setFormError] = useState('');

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

  const monthExpensesAll = useMemo(
    () => expenses.filter((e) => e.spentAt.startsWith(selectedMonth)),
    [expenses, selectedMonth]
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
    const todayMonth = todayIso.slice(0, 7);
    const daySuffix = selectedMonth === todayMonth ? todayIso.slice(8, 10) : '01';
    const spentAt = customDate.trim() || `${selectedMonth}-${daySuffix}`;
    onAddExpense({
      amountEur: Math.round(val * 100) / 100,
      budgetCategory: category,
      source: source.trim() || 'Manuell',
      note: note.trim(),
      spentAt,
    });
    if (customDate.trim()) {
      setSelectedMonth(customDate.trim().slice(0, 7));
    }
    setAmount('');
    setSource('');
    setNote('');
    setCustomDate('');
    setFormError('');
  }

  const activeExpFilterCount = Number(Boolean(expSearch.trim())) + Number(expCatFilter !== 'Alle');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
            Budget &amp; Bons
          </h1>
          <p className="mt-1 text-sm text-[#CFC1CB]">
            Strikt monatsisoliert — kein stiller Übertrag über Monatsgrenzen.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onChangeDisplay && (
            <DisplayOptionsMenu section="budget" display={display} onChangeDisplay={onChangeDisplay} />
          )}
          <div className="inline-flex items-center gap-1 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 p-1">
            <button
              type="button"
              onClick={() => setSelectedMonth((m) => shiftMonth(m, -1))}
              aria-label="Vorheriger Monat"
              className="w-7 h-7 rounded-md hover:bg-[#241B28] inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3]"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2.5 text-xs sm:text-sm font-medium text-[#F5EFF3] tabular-nums min-w-[126px] text-center">
              {formatMonthTitle(selectedMonth)}
            </span>
            <button
              type="button"
              onClick={() => setSelectedMonth((m) => shiftMonth(m, 1))}
              aria-label="Nächster Monat"
              className="w-7 h-7 rounded-md hover:bg-[#241B28] inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3]"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Category Pacing */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {BUDGET_CATEGORIES.map((cat) => {
          const spent = monthExpensesAll
            .filter((e) => e.budgetCategory === cat)
            .reduce((sum, e) => sum + e.amountEur, 0);
          const pacing = calculateBudgetPacing(limits[cat] ?? 0, spent, selectedMonth, todayIso);
          const ratio = pacing.monthLimit > 0 ? Math.min(100, (pacing.monthSpent / pacing.monthLimit) * 100) : 0;
          const over = pacing.monthRemaining < 0;
          const dailyTarget =
            pacing.daysRemaining > 0 ? Math.max(0, pacing.monthRemaining) / pacing.daysRemaining : 0;

          return (
            <div key={cat} className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3">
              <p className="text-xs font-medium text-[#CFC1CB]">{cat}</p>
              <div className="flex items-baseline justify-between gap-2 tabular-nums">
                <span className="text-xl font-semibold text-[#F5EFF3]">
                  {formatEur(pacing.monthSpent)}
                </span>
                <span className="text-xs text-[#A896A3]">von {formatEur(pacing.monthLimit)}</span>
              </div>
              {vis.showProgressBar && (
                <div className="h-1.5 w-full rounded-full bg-[#2B2130] overflow-hidden">
                  <div
                    className={`h-full rounded-full ${over ? 'bg-[#E66A6A]' : 'bg-[#C94B82]'}`}
                    style={{ width: `${ratio}%` }}
                  />
                </div>
              )}
              <p className="text-xs tabular-nums text-[#CFC1CB]">
                <span className={over ? 'text-[#E66A6A] font-medium' : 'text-[#6EC494] font-medium'}>
                  {formatEur(pacing.monthRemaining)} {over ? 'über Limit' : 'frei'}
                </span>
                {pacing.daysRemaining > 0 ? (
                  <>
                    {' · '}
                    {pacing.daysRemaining} T.
                    {vis.showWeeklyPace ? ` · ${formatEur(pacing.weeklyTarget)}/Wo.` : ''}
                    {vis.showDailyPace ? ` · ${formatEur(dailyTarget)}/Tag` : ''}
                  </>
                ) : (
                  ' · Monat abgeschlossen'
                )}
              </p>
            </div>
          );
        })}
      </div>

      {/* Edit Monthly Limits */}
      <details className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 px-4 py-3">
        <summary className="text-sm font-medium text-[#F5EFF3] cursor-pointer">Monatslimits anpassen</summary>
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {BUDGET_CATEGORIES.map((cat) => (
            <div key={cat}>
              <label htmlFor={`lim-${cat}`} className="block text-xs text-[#A896A3] mb-1">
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
              title="Datum wählen"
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
          <div className="pt-2 border-t border-[#F5EFF3]/[0.08] flex flex-wrap items-center gap-3">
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
        )}
        {formError && (
          <p role="alert" className="text-xs text-[#E66A6A]">
            {formError}
          </p>
        )}
      </form>

      {/* Expenses & Archived Receipts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F5EFF3]">
              Ausgaben in {formatMonthTitle(selectedMonth)} ({filteredExpenses.length})
            </h2>
            <div className="flex items-center gap-1.5">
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
              {filteredExpenses.map((exp) => (
                <li key={exp.id} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#F5EFF3] truncate">
                      {exp.source}
                      {vis.showNote && exp.note && (
                        <span className="font-normal text-[#CFC1CB]"> · {exp.note}</span>
                      )}
                    </p>
                    <p className="text-xs text-[#A896A3] tabular-nums mt-0.5">
                      {exp.spentAt}
                      {vis.showCategory ? ` · ${exp.budgetCategory}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-semibold tabular-nums text-[#F5EFF3]">
                      {formatEur(exp.amountEur)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteExpense(exp.id)}
                      aria-label={`Ausgabe ${exp.source} über ${formatEur(exp.amountEur)} löschen`}
                      className="w-8 h-8 rounded-lg text-[#A896A3] hover:text-[#E66A6A] inline-flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="lg:col-span-5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F5EFF3]">
              Kassenbon-Archiv ({monthReceipts.length})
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
            <div className="space-y-2.5">
              {monthReceipts.map((rcpt) => (
                <details
                  key={rcpt.id}
                  className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 px-4 py-3"
                >
                  <summary className="text-sm font-medium text-[#F5EFF3] tabular-nums cursor-pointer">
                    {rcpt.scannedAt} · {rcpt.sourceLabel} — {formatEur(rcpt.cookingTotalEur)} Kochen ({rcpt.items.length})
                  </summary>
                  {rcpt.items.length > 1 && (
                    <div className="mt-2.5 flex justify-end">
                      <SortControl
                        id={`rcpt-items-sort-${rcpt.id}`}
                        label={`Positionen von ${rcpt.sourceLabel} sortieren`}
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
                  <ul className="mt-2 space-y-1 text-xs text-[#CFC1CB]">
                    {sortReceiptItems(rcpt.items).map((it, idx) => (
                      <li key={idx} className="flex justify-between gap-2 tabular-nums">
                        <span>
                          {it.quantity} × {it.name} {it.amount ? `(${it.amount})` : ''}
                        </span>
                        <span className="text-[#A896A3]">{formatEur(it.priceEur)}</span>
                      </li>
                    ))}
                  </ul>
                  {rcpt.excludedNote && (
                    <p className="mt-2 text-[11px] text-[#E4B45C]">{rcpt.excludedNote}</p>
                  )}
                </details>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
