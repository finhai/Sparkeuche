import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Receipt,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { SortControl, type SortOption } from './SortControl';
import {
  formatEur,
  isReceiptNoiseLabel,
  sanitizeReceiptExcludedNote,
  sanitizeReceiptStoreLabel,
} from '../lib/domain';
import type { ArchivedReceipt, ExpenseEntry, SortDirection } from '../lib/types';

type ReceiptItemSortKey = 'name' | 'priceEur' | 'quantity';

const RECEIPT_ITEM_SORT_OPTIONS: Array<SortOption<ReceiptItemSortKey>> = [
  { value: 'name', label: 'Name' },
  { value: 'priceEur', label: 'Preis' },
  { value: 'quantity', label: 'Menge' },
];

export interface ArchivedReceiptModalProps {
  receipt: ArchivedReceipt;
  matchingExpense?: ExpenseEntry | null;
  maskAmounts?: boolean;
  onClose: () => void;
  onDelete?: (id: string) => void;
}

export function getArchivedReceiptTotal(rcpt: ArchivedReceipt): number {
  return (rcpt.cookingTotalEur || 0) + (rcpt.snacksTotalEur || 0) + (rcpt.otherFoodTotalEur || 0);
}

function formatDateDe(iso: string): string {
  const m = (iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return iso || 'Unbekanntes Datum';
  return `${m[3]}.${m[2]}.${m[1]}`;
}

export const ArchivedReceiptModal: React.FC<ArchivedReceiptModalProps> = ({
  receipt,
  matchingExpense,
  maskAmounts = false,
  onClose,
  onDelete,
}) => {
  const [sortKey, setSortKey] = useState<ReceiptItemSortKey>('name');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const fmt = (val: number) => (maskAmounts ? '••• €' : formatEur(val));

  const cleanLabel = isReceiptNoiseLabel(receipt.sourceLabel)
    ? sanitizeReceiptStoreLabel(receipt.sourceLabel, '', receipt.items)
    : receipt.sourceLabel;
  const cleanNote = sanitizeReceiptExcludedNote(receipt.excludedNote);
  const total = getArchivedReceiptTotal(receipt);
  const itemsSum = useMemo(
    () => receipt.items.reduce((sum, it) => sum + (it.priceEur || 0), 0),
    [receipt.items]
  );
  const itemsDelta = Math.round((total - itemsSum) * 100) / 100;
  const isEmptyReceipt = receipt.items.length === 0 && total <= 0;

  const sortedItems = useMemo(() => {
    const factor = sortDir === 'asc' ? 1 : -1;
    return [...receipt.items].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'priceEur') cmp = a.priceEur - b.priceEur;
      else if (sortKey === 'quantity') cmp = a.quantity - b.quantity;
      else cmp = a.name.localeCompare(b.name, 'de');
      return cmp * factor || a.name.localeCompare(b.name, 'de');
    });
  }, [receipt.items, sortKey, sortDir]);

  const cookingPct = total > 0 ? Math.round(((receipt.cookingTotalEur || 0) / total) * 100) : 0;
  const snacksPct = total > 0 ? Math.round(((receipt.snacksTotalEur || 0) / total) * 100) : 0;
  const otherPct = total > 0 ? Math.max(0, 100 - cookingPct - snacksPct) : 0;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  function handleCopy() {
    const lines = [
      `SparKüche Kassenbon — ${cleanLabel} (${formatDateDe(receipt.scannedAt)})`,
      `Gesamt: ${formatEur(total)}`,
      receipt.cookingTotalEur > 0 ? `  Kochen: ${formatEur(receipt.cookingTotalEur)}` : '',
      receipt.snacksTotalEur > 0 ? `  Snacks & Getränke: ${formatEur(receipt.snacksTotalEur)}` : '',
      receipt.otherFoodTotalEur > 0 ? `  Sonstiges: ${formatEur(receipt.otherFoodTotalEur)}` : '',
      '',
      ...sortedItems.map(
        (it) =>
          `- ${it.quantity} × ${it.name}${it.amount ? ` (${it.amount})` : ''}: ${formatEur(it.priceEur)}`
      ),
      cleanNote ? `\nHinweis: ${cleanNote}` : '',
    ].filter((line) => line !== undefined);
    const text = lines.join('\n').trim();
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      });
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="archived-receipt-title"
    >
      <div
        className="w-full max-w-xl max-h-[88vh] flex flex-col rounded-2xl bg-[#18121B] border border-[#F5EFF3]/15 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#F5EFF3]/10 flex items-start justify-between gap-3 bg-[#1D1620]">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#90C2F0]/15 border border-[#90C2F0]/30 flex items-center justify-center shrink-0">
              <Receipt className="w-5 h-5 text-[#90C2F0]" />
            </div>
            <div className="min-w-0">
              <h2
                id="archived-receipt-title"
                className="text-base sm:text-lg font-semibold text-[#F5EFF3] truncate"
              >
                {cleanLabel}
              </h2>
              <p className="text-xs text-[#A896A3] tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
                <Store className="w-3 h-3 shrink-0" />
                <span className="whitespace-nowrap">Einkauf am {formatDateDe(receipt.scannedAt)}</span>
                <span className="hidden sm:inline" aria-hidden="true">·</span>
                <span className="whitespace-nowrap">{receipt.items.length} Positionen</span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-wider text-[#A896A3] whitespace-nowrap">Bon-Summe</p>
              <p className="text-lg sm:text-xl font-semibold text-[#F5EFF3] tabular-nums leading-tight whitespace-nowrap">
                {fmt(total)}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Beleg-Ansicht schließen"
              className="w-8 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Category Breakdown */}
          {total > 0 && (
            <div className="space-y-2">
              <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-[#2B2130]">
                {cookingPct > 0 && (
                  <div
                    className="h-full bg-[#DE6B9C]"
                    style={{ width: `${cookingPct}%` }}
                    title={`Kochen: ${cookingPct}%`}
                  />
                )}
                {snacksPct > 0 && (
                  <div
                    className="h-full bg-[#E4B45C]"
                    style={{ width: `${snacksPct}%` }}
                    title={`Snacks & Getränke: ${snacksPct}%`}
                  />
                )}
                {otherPct > 0 && (
                  <div
                    className="h-full bg-[#90C2F0]"
                    style={{ width: `${otherPct}%` }}
                    title={`Sonstiges: ${otherPct}%`}
                  />
                )}
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-lg bg-[#1D1620] border border-[#F5EFF3]/[0.07] px-3 py-2">
                  <p className="text-[11px] text-[#A896A3] inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#DE6B9C]" />
                    Kochen
                  </p>
                  <p className="mt-0.5 font-semibold text-[#F5EFF3] tabular-nums">
                    {fmt(receipt.cookingTotalEur || 0)}{' '}
                    <span className="font-normal text-[#A896A3]">({cookingPct}%)</span>
                  </p>
                </div>
                <div className="rounded-lg bg-[#1D1620] border border-[#F5EFF3]/[0.07] px-3 py-2">
                  <p className="text-[11px] text-[#A896A3] inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#E4B45C]" />
                    Snacks
                  </p>
                  <p className="mt-0.5 font-semibold text-[#F5EFF3] tabular-nums">
                    {fmt(receipt.snacksTotalEur || 0)}{' '}
                    <span className="font-normal text-[#A896A3]">({snacksPct}%)</span>
                  </p>
                </div>
                <div className="rounded-lg bg-[#1D1620] border border-[#F5EFF3]/[0.07] px-3 py-2">
                  <p className="text-[11px] text-[#A896A3] inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#90C2F0]" />
                    Sonstiges
                  </p>
                  <p className="mt-0.5 font-semibold text-[#F5EFF3] tabular-nums">
                    {fmt(receipt.otherFoodTotalEur || 0)}{' '}
                    <span className="font-normal text-[#A896A3]">({otherPct}%)</span>
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Reconciliation status */}
          <div className="rounded-lg bg-[#1D1620] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5 text-xs flex items-start gap-2.5">
            {matchingExpense ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-[#6EC494] shrink-0 mt-0.5" />
                <div className="text-[#CFC1CB]">
                  Passende Buchung gefunden:{' '}
                  <strong className="text-[#F5EFF3]">{matchingExpense.source}</strong> ·{' '}
                  <span className="tabular-nums">{fmt(matchingExpense.amountEur)}</span> am{' '}
                  {formatDateDe(matchingExpense.spentAt)} ({matchingExpense.budgetCategory}).
                </div>
              </>
            ) : (
              <>
                <AlertCircle className="w-4 h-4 text-[#E4B45C] shrink-0 mt-0.5" />
                <span className="text-[#CFC1CB]">
                  Keine einzelne Buchung mit exakt gleichem Datum &amp; Betrag verknüpft (evtl. aufgeteilt oder manuell erfasst).
                </span>
              </>
            )}
          </div>

          {cleanNote && (
            <div className="rounded-lg bg-[#E4B45C]/10 border border-[#E4B45C]/30 px-3.5 py-2 text-xs text-[#F5E1B8]">
              {cleanNote}
            </div>
          )}

          {isEmptyReceipt ? (
            <div className="rounded-xl bg-[#26161B] border border-[#E66A6A]/35 p-4 text-xs text-[#F5B5B5]">
              Dieser archivierte Beleg enthält keine Positionen und keinen Betrag (z. B. ein EC-Kundenbeleg oder verblasstes Thermopapier). Er kann bedenkenlos gelöscht werden.
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#A896A3]">
                  Erfasste Positionen ({receipt.items.length})
                </h3>
                {receipt.items.length > 1 && (
                  <SortControl
                    id={`modal-rcpt-sort-${receipt.id}`}
                    label="Positionen sortieren"
                    options={RECEIPT_ITEM_SORT_OPTIONS}
                    value={sortKey}
                    direction={sortDir}
                    onChangeValue={(next) => {
                      setSortKey(next);
                      setSortDir(next === 'name' ? 'asc' : 'desc');
                    }}
                    onToggleDirection={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                  />
                )}
              </div>

              {receipt.items.length === 0 ? (
                <p className="text-xs text-[#A896A3]">
                  Für diesen Beleg wurden nur Gesamtsummen gespeichert.
                </p>
              ) : (
                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07]">
                  {sortedItems.map((it, idx) => (
                    <div
                      key={`${it.name}-${idx}`}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#F5EFF3] truncate">{it.name}</p>
                        <p className="text-[#A896A3] tabular-nums">
                          {it.quantity}× {it.amount || '1 Stk.'}
                        </p>
                      </div>
                      <span className="text-sm font-semibold text-[#F5EFF3] tabular-nums shrink-0">
                        {fmt(it.priceEur)}
                      </span>
                    </div>
                  ))}
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs bg-[#161119] rounded-b-xl">
                    <span className="text-[#A896A3]">
                      Summe der Positionen
                      {Math.abs(itemsDelta) >= 0.02 && (
                        <span className="text-[#E4B45C]">
                          {' · '}Differenz zur Bon-Summe: {itemsDelta > 0 ? '+' : ''}
                          {fmt(itemsDelta)}
                        </span>
                      )}
                    </span>
                    <span className="font-semibold text-[#CFC1CB] tabular-nums whitespace-nowrap shrink-0">
                      {fmt(itemsSum)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#F5EFF3]/10 bg-[#1D1620] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {!maskAmounts && (
              <button
                type="button"
                onClick={handleCopy}
                className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#6EC494]" /> : <Copy className="w-3.5 h-3.5 text-[#DE6B9C]" />}
                {copied ? 'Kopiert' : 'Text kopieren'}
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => {
                  if (!confirmDelete) {
                    setConfirmDelete(true);
                    return;
                  }
                  onDelete(receipt.id);
                  onClose();
                }}
                className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  confirmDelete
                    ? 'bg-[#E66A6A]/20 border-[#E66A6A] text-[#F5B5B5]'
                    : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#E66A6A] hover:border-[#E66A6A]/45'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                {confirmDelete ? 'Wirklich löschen?' : 'Löschen'}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-lg bg-[#6D214F] hover:bg-[#822B60] text-xs font-semibold text-[#FAF5F8] cursor-pointer"
          >
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
};
