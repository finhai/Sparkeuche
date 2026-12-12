import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { BUDGET_CATEGORIES, calculateBudgetPacing, formatEur, parseGermanFloat } from '../lib/domain';
import { REFERENCE_MONTH, REFERENCE_TODAY_ISO } from '../lib/seedData';
import type { ArchivedReceipt, BudgetCategory, ExpenseEntry } from '../lib/types';

interface BudgetTabProps {
  limits: Record<BudgetCategory, number>;
  expenses: ExpenseEntry[];
  receipts: ArchivedReceipt[];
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

export const BudgetTab: React.FC<BudgetTabProps> = ({
  limits,
  expenses,
  receipts,
  onUpdateLimit,
  onAddExpense,
  onDeleteExpense,
  defaultMonth = REFERENCE_MONTH,
}) => {
  const [selectedMonth, setSelectedMonth] = useState(defaultMonth);
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<BudgetCategory>('Kochen & Grundnahrungsmittel');
  const [source, setSource] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState('');

  const monthExpenses = useMemo(
    () =>
      expenses
        .filter((e) => e.spentAt.startsWith(selectedMonth))
        .sort((a, b) => b.spentAt.localeCompare(a.spentAt)),
    [expenses, selectedMonth]
  );

  const monthReceipts = useMemo(
    () =>
      receipts
        .filter((r) => r.scannedAt.startsWith(selectedMonth))
        .sort((a, b) => b.scannedAt.localeCompare(a.scannedAt)),
    [receipts, selectedMonth]
  );

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const val = parseGermanFloat(amount, 0);
    if (val <= 0) {
      setFormError('Bitte einen gültigen Betrag größer 0 € eingeben.');
      return;
    }
    const daySuffix = selectedMonth === REFERENCE_MONTH ? REFERENCE_TODAY_ISO.slice(8, 10) : '01';
    onAddExpense({
      amountEur: Math.round(val * 100) / 100,
      budgetCategory: category,
      source: source.trim() || 'Manuell',
      note: note.trim(),
      spentAt: `${selectedMonth}-${daySuffix}`,
    });
    setAmount('');
    setSource('');
    setNote('');
    setFormError('');
  }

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

        <div className="inline-flex items-center gap-1 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 p-1">
          <button
            type="button"
            onClick={() => setSelectedMonth((m) => shiftMonth(m, -1))}
            aria-label="Vorheriger Monat"
            className="w-8 h-8 rounded-md hover:bg-[#241B28] inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3]"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-3 text-sm font-medium text-[#F5EFF3] tabular-nums min-w-[132px] text-center">
            {formatMonthTitle(selectedMonth)}
          </span>
          <button
            type="button"
            onClick={() => setSelectedMonth((m) => shiftMonth(m, 1))}
            aria-label="Nächster Monat"
            className="w-8 h-8 rounded-md hover:bg-[#241B28] inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3]"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Category Pacing */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {BUDGET_CATEGORIES.map((cat) => {
          const spent = monthExpenses
            .filter((e) => e.budgetCategory === cat)
            .reduce((sum, e) => sum + e.amountEur, 0);
          const pacing = calculateBudgetPacing(limits[cat] ?? 0, spent, selectedMonth, REFERENCE_TODAY_ISO);
          const ratio = pacing.monthLimit > 0 ? Math.min(100, (pacing.monthSpent / pacing.monthLimit) * 100) : 0;
          const over = pacing.monthRemaining < 0;

          return (
            <div key={cat} className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3">
              <p className="text-xs font-medium text-[#CFC1CB]">{cat}</p>
              <div className="flex items-baseline justify-between gap-2 tabular-nums">
                <span className="text-xl font-semibold text-[#F5EFF3]">
                  {formatEur(pacing.monthSpent)}
                </span>
                <span className="text-xs text-[#A896A3]">von {formatEur(pacing.monthLimit)}</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#2B2130] overflow-hidden">
                <div
                  className={`h-full rounded-full ${over ? 'bg-[#E66A6A]' : 'bg-[#C94B82]'}`}
                  style={{ width: `${ratio}%` }}
                />
              </div>
              <p className="text-xs tabular-nums text-[#CFC1CB]">
                <span className={over ? 'text-[#E66A6A] font-medium' : 'text-[#6EC494] font-medium'}>
                  {formatEur(pacing.monthRemaining)} {over ? 'über Limit' : 'frei'}
                </span>
                {' · '}
                {pacing.daysRemaining > 0
                  ? `${pacing.daysRemaining} T. · Ziel ${formatEur(pacing.weeklyTarget)}/Wo.`
                  : 'Monat abgeschlossen'}
              </p>
            </div>
          );
        })}
      </div>

      {/* Edit Monthly Limits */}
      <details className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 px-4 py-3">
        <summary className="text-sm font-medium text-[#F5EFF3]">Monatslimits anpassen</summary>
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
        className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-2"
      >
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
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
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="Penny"
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
            />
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
          <div className="sm:col-span-2">
            <button
              type="submit"
              className="w-full h-10 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-sm font-semibold text-[#F5EFF3]"
            >
              <Plus className="w-4 h-4" />
              Buchen
            </button>
          </div>
        </div>
        {formError && (
          <p role="alert" className="text-xs text-[#E66A6A]">
            {formError}
          </p>
        )}
      </form>

      {/* Expenses & Archived Receipts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 space-y-2.5">
          <h2 className="text-sm font-semibold text-[#F5EFF3]">
            Ausgaben in {formatMonthTitle(selectedMonth)} ({monthExpenses.length})
          </h2>
          {monthExpenses.length === 0 ? (
            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-sm text-[#CFC1CB]">
              Keine Ausgaben in diesem Monat gebucht.
            </div>
          ) : (
            <ul className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07]">
              {monthExpenses.map((exp) => (
                <li key={exp.id} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#F5EFF3] truncate">
                      {exp.source}
                      {exp.note && <span className="font-normal text-[#CFC1CB]"> · {exp.note}</span>}
                    </p>
                    <p className="text-xs text-[#A896A3] tabular-nums mt-0.5">
                      {exp.spentAt} · {exp.budgetCategory}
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
          <h2 className="text-sm font-semibold text-[#F5EFF3]">
            Kassenbon-Archiv ({monthReceipts.length})
          </h2>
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
                  <summary className="text-sm font-medium text-[#F5EFF3] tabular-nums">
                    {rcpt.scannedAt} · {rcpt.sourceLabel} — {formatEur(rcpt.cookingTotalEur)} Kochen
                  </summary>
                  <ul className="mt-2.5 space-y-1 text-xs text-[#CFC1CB]">
                    {rcpt.items.map((it, idx) => (
                      <li key={idx} className="flex justify-between gap-2 tabular-nums">
                        <span>
                          {it.quantity} × {it.name} ({it.amount})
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
