import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Package,
  ShoppingCart,
} from 'lucide-react';
import type {
  DayImpactSummary,
  PlanImpactReportData,
} from '../lib/planReport';

function formatEur(val: number): string {
  return `${val.toFixed(2).replace('.', ',')} €`;
}

export interface PlanImpactReportProps {
  report: PlanImpactReportData;
  selectedDayIso?: string;
  expanded: boolean;
  onToggleExpanded: () => void;
  onSelectDay?: (dateIso: string) => void;
  compact?: boolean;
  id?: string;
}

export function PlanImpactReport({
  report,
  selectedDayIso,
  expanded,
  onToggleExpanded,
  onSelectDay,
  compact = false,
  id,
}: PlanImpactReportProps) {
  const [activeTab, setActiveTab] = useState<'buy' | 'pantry'>('pantry');

  const { totals, pantryItems, buyLines } = report;
  if (totals.buyCount === 0 && totals.pantryItemCount === 0) {
    return null;
  }

  return (
    <section
      id={id}
      aria-label="Plan-Bericht: Einkauf & Vorratsverbrauch"
      className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 overflow-hidden"
    >
      <button
        type="button"
        onClick={onToggleExpanded}
        aria-expanded={expanded}
        className={`w-full flex items-center justify-between gap-2 text-left hover:bg-[#241B28]/70 transition-colors cursor-pointer ${
          compact ? 'px-3 py-2.5' : 'px-3.5 py-2.5'
        }`}
      >
        <div className="flex items-start sm:items-center gap-2 min-w-0">
          <ClipboardList className="w-3.5 h-3.5 text-[#DE6B9C] shrink-0 mt-0.5 sm:mt-0" />
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#F5EFF3] leading-snug">
              Plan-Bericht
              <span className="font-normal text-[#CFC1CB]">
                {' · '}
                <span className="whitespace-nowrap tabular-nums">
                  {totals.buyCount} kaufen ({formatEur(totals.buyTotalEur)})
                </span>
                {' · '}
                {totals.pantryItemCount} Vorräte
                {(totals.fullyUsedCount > 0 || totals.partialUsedCount > 0) && (
                  <span className="text-[#A896A3]">
                    {' ('}
                    {[
                      totals.fullyUsedCount > 0 ? `${totals.fullyUsedCount} leer` : '',
                      totals.partialUsedCount > 0 ? `${totals.partialUsedCount} teilweise` : '',
                    ]
                      .filter(Boolean)
                      .join(', ')}
                    {')'}
                  </span>
                )}
              </span>
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#DE6B9C] shrink-0">
          <span>{expanded ? 'Zuklappen' : 'Details'}</span>
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </span>
      </button>

      {expanded && (
        <div className="border-t border-[#F5EFF3]/[0.08] px-3 py-3 space-y-3">
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Berichtsansicht">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'pantry'}
              onClick={() => setActiveTab('pantry')}
              className={`h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                activeTab === 'pantry'
                  ? 'bg-[#6D214F]/45 border-[#C94B82]/60 text-[#FAF5F8]'
                  : 'bg-[#151018] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              Vorrat ({totals.pantryItemCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'buy'}
              onClick={() => setActiveTab('buy')}
              className={`h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                activeTab === 'buy'
                  ? 'bg-[#6D214F]/45 border-[#C94B82]/60 text-[#FAF5F8]'
                  : 'bg-[#151018] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
              }`}
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              Einkaufen ({totals.buyCount})
            </button>
          </div>

          {activeTab === 'pantry' && (
            <div className="space-y-2 max-h-[340px] overflow-y-auto pr-0.5">
              {pantryItems.length === 0 ? (
                <p className="text-xs text-[#A896A3]">
                  Dieser Plan verbraucht aktuell keine vorhandenen Vorräte.
                </p>
              ) : (
                pantryItems.map((row) => {
                  const uniqueDays = Array.from(
                    new Map(row.usages.map((u) => [u.dateIso, u.dayLabel])).entries()
                  );
                  const isFull = row.consumptionState === 'full';
                  const isPartial = row.consumptionState === 'partial';
                  const barPct =
                    typeof row.usageRatio === 'number'
                      ? Math.max(8, Math.round(row.usageRatio * 100))
                      : 0;
                  const touchesSelectedDay = Boolean(
                    selectedDayIso && row.usages.some((u) => u.dateIso === selectedDayIso)
                  );
                  return (
                    <div
                      key={row.itemId}
                      className={`rounded-lg border px-2.5 py-2 space-y-1.5 ${
                        touchesSelectedDay
                          ? 'bg-[#261B29] border-[#C94B82]/45'
                          : 'bg-[#151018] border-[#F5EFF3]/[0.08]'
                      }`}
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-medium text-[#F5EFF3] truncate">
                            {row.itemName}
                          </span>
                          {row.statusBadge !== 'ok' && (
                            <span
                              className={`text-[10px] font-medium ${
                                row.statusBadge === 'kritisch'
                                  ? 'text-[#E86D7C]'
                                  : row.statusBadge === 'offen'
                                    ? 'text-[#DE6B9C]'
                                    : 'text-[#E4B45C]'
                              }`}
                            >
                              {row.statusBadge}
                            </span>
                          )}
                        </div>
                        <span
                          className={`text-[11px] font-medium tabular-nums shrink-0 ${
                            isFull ? 'text-[#6EC494]' : isPartial ? 'text-[#E4B45C]' : 'text-[#A896A3]'
                          }`}
                        >
                          {row.remainingLabel}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] text-[#A896A3]">
                        <span className="tabular-nums">
                          {row.totalUsedAmountLabel} von {row.stockAmountLabel}
                        </span>
                        {uniqueDays.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            {uniqueDays.map(([dateIso, label]) => {
                              const isActiveDay = dateIso === selectedDayIso;
                              return onSelectDay ? (
                                <button
                                  key={`${row.itemId}-${dateIso}`}
                                  type="button"
                                  onClick={() => onSelectDay(dateIso)}
                                  className={`px-1.5 py-0.5 rounded border text-[10px] tabular-nums cursor-pointer transition-colors ${
                                    isActiveDay
                                      ? 'bg-[#6D214F]/55 border-[#C94B82]/70 text-[#FAF5F8]'
                                      : 'bg-[#1D1620] border-[#F5EFF3]/10 text-[#CFC1CB] hover:border-[#C94B82]/50 hover:text-[#F5EFF3]'
                                  }`}
                                >
                                  {label}
                                </button>
                              ) : (
                                <span
                                  key={`${row.itemId}-${dateIso}`}
                                  className="px-1.5 py-0.5 rounded bg-[#1D1620] border border-[#F5EFF3]/10 text-[10px] text-[#CFC1CB] tabular-nums"
                                >
                                  {label}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {barPct > 0 && (
                        <div className="h-1 rounded-full bg-[#241B28] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              isFull ? 'bg-[#6EC494]' : 'bg-[#E4B45C]'
                            }`}
                            style={{ width: `${barPct}%` }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {activeTab === 'buy' && (
            <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-0.5">
              {buyLines.length === 0 ? (
                <p className="text-xs text-[#6EC494]">
                  Alles aus dem Vorrat abgedeckt — kein Einkauf nötig.
                </p>
              ) : (
                buyLines.map((line) => {
                  const uniqueDays = Array.from(
                    new Map(line.usages.map((u) => [u.dateIso, u.dayLabel])).entries()
                  );
                  const touchesSelectedDay = Boolean(
                    selectedDayIso && line.usages.some((u) => u.dateIso === selectedDayIso)
                  );
                  return (
                    <div
                      key={line.key}
                      className={`rounded-lg border px-2.5 py-2 space-y-1 ${
                        touchesSelectedDay
                          ? 'bg-[#261B29] border-[#C94B82]/45'
                          : 'bg-[#151018] border-[#F5EFF3]/[0.08]'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-medium text-[#F5EFF3] min-w-0 truncate">
                          {line.packsToBuy > 1 ? `${line.packsToBuy}× ` : ''}
                          {line.name}
                          {line.productLabel && (
                            <span className="font-normal text-[#A896A3]"> ({line.productLabel})</span>
                          )}
                        </span>
                        <span className="text-xs font-medium text-[#F5EFF3] tabular-nums shrink-0">
                          {formatEur(line.estimatedCostEur)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] text-[#A896A3]">
                        <span>
                          {line.store}
                          {line.isOffer && <span className="text-[#6EC494]"> · Angebot</span>}
                          {line.plannedBuyLabel && <span> · {line.plannedBuyLabel}</span>}
                          {line.totalNeededLabel && <span> · Bedarf {line.totalNeededLabel}</span>}
                        </span>
                        {uniqueDays.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            {uniqueDays.map(([dateIso, label]) => {
                              const isActiveDay = dateIso === selectedDayIso;
                              return onSelectDay ? (
                                <button
                                  key={`${line.key}-${dateIso}`}
                                  type="button"
                                  onClick={() => onSelectDay(dateIso)}
                                  className={`px-1.5 py-0.5 rounded border text-[10px] tabular-nums cursor-pointer transition-colors ${
                                    isActiveDay
                                      ? 'bg-[#6D214F]/55 border-[#C94B82]/70 text-[#FAF5F8]'
                                      : 'bg-[#1D1620] border-[#F5EFF3]/10 text-[#CFC1CB] hover:border-[#C94B82]/50 hover:text-[#F5EFF3]'
                                  }`}
                                >
                                  {label}
                                </button>
                              ) : (
                                <span
                                  key={`${line.key}-${dateIso}`}
                                  className="px-1.5 py-0.5 rounded bg-[#1D1620] border border-[#F5EFF3]/10 text-[10px] text-[#CFC1CB] tabular-nums"
                                >
                                  {label}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export interface SelectedDayImpactBarProps {
  daySummary?: DayImpactSummary;
  onOpenFullReport?: () => void;
}

export function SelectedDayImpactBar({
  daySummary,
  onOpenFullReport,
}: SelectedDayImpactBarProps) {
  if (!daySummary || daySummary.mealsCount === 0) return null;
  if (daySummary.buyItems.length === 0 && daySummary.pantryImpacts.length === 0) return null;

  return (
    <div className="rounded-lg bg-[#151018]/90 border border-[#F5EFF3]/[0.08] px-3 py-2 space-y-1.5 text-[11px]">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="font-medium text-[#CFC1CB]">
          Auswirkung {daySummary.dayLabel}:
          <span className="font-normal text-[#A896A3]">
            {' '}
            {daySummary.buyItems.length > 0
              ? `${daySummary.buyItems.length} Zutat${daySummary.buyItems.length === 1 ? '' : 'en'} kaufen`
              : '0 € · nur Vorrat'}
            {daySummary.pantryImpacts.length > 0
              ? ` · ${daySummary.pantryImpacts.length} Vorrat${daySummary.pantryImpacts.length === 1 ? '' : 'sartikel'} genutzt`
              : ''}
          </span>
        </span>
        {onOpenFullReport && (
          <button
            type="button"
            onClick={onOpenFullReport}
            className="text-[11px] font-medium text-[#DE6B9C] hover:text-[#F5EFF3] cursor-pointer whitespace-nowrap"
          >
            Gesamtbericht →
          </button>
        )}
      </div>

      {daySummary.pantryImpacts.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[#A896A3]">
          {daySummary.pantryImpacts.slice(0, 5).map((chip) => (
            <span key={chip.itemId} className="inline-flex items-baseline gap-1 min-w-0">
              <span className="text-[#F5EFF3] font-medium">{chip.itemName}:</span>
              <span className="tabular-nums">{chip.dayUsedLabel}</span>
              <span
                className={
                  chip.consumptionState === 'full'
                    ? 'text-[#6EC494]'
                    : chip.consumptionState === 'partial'
                      ? 'text-[#E4B45C]'
                      : 'text-[#A896A3]'
                }
              >
                (
                {chip.consumptionState === 'full'
                  ? 'komplett'
                  : chip.consumptionState === 'partial'
                    ? chip.weekRemainingLabel
                    : 'Teilmenge'}
                )
              </span>
            </span>
          ))}
          {daySummary.pantryImpacts.length > 5 && (
            <span className="text-[#A896A3]">+{daySummary.pantryImpacts.length - 5} weitere</span>
          )}
        </div>
      )}

      {daySummary.buyItems.length > 0 && (
        <p className="text-[#A896A3] leading-snug">
          <span className="text-[#CFC1CB] font-medium">Einkauf: </span>
          {daySummary.buyItems.slice(0, 4).map((b, idx) => (
            <span key={b.key}>
              {idx > 0 ? ', ' : ''}
              <span className="text-[#F5EFF3]">{b.name}</span>
              {b.amountLabel ? ` (${b.amountLabel})` : ''}
              {b.plannedBuyLabel ? ` [${b.plannedBuyLabel}]` : ''}
            </span>
          ))}
          {daySummary.buyItems.length > 4 && ` (+${daySummary.buyItems.length - 4} weitere)`}
        </p>
      )}
    </div>
  );
}
