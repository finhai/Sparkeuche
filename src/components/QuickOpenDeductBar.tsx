import React, { useMemo, useState } from 'react';
import { PackageOpen, X } from 'lucide-react';
import { parseGermanFloat } from '../lib/domain';
import {
  computeStockMetrics,
  getQuickDeductPresets,
  isDiscreteCountPack,
  isSmallDoseCondiment,
  openPackAndDeduct,
} from '../lib/stock';
import type { InventoryItem, StockUnit } from '../lib/types';

interface QuickOpenDeductBarProps {
  item: InventoryItem;
  todayIso: string;
  onReplaceItem: (next: InventoryItem | null) => void;
  onClose: () => void;
  onFeedback?: (msg: string) => void;
}

export const QuickOpenDeductBar: React.FC<QuickOpenDeductBarProps> = ({
  item,
  todayIso,
  onReplaceItem,
  onClose,
  onFeedback,
}) => {
  const metrics = useMemo(() => computeStockMetrics(item), [item]);
  const { stock } = metrics;
  const condiment = useMemo(() => isSmallDoseCondiment(item), [item]);
  const discrete = useMemo(() => isDiscreteCountPack(stock), [stock]);

  const defaultUnit: StockUnit | 'percent_of_pack' = useMemo(() => {
    if (stock.packUnit === 'kg') return 'g';
    if (stock.packUnit === 'l') return 'ml';
    if (stock.packUnit) return stock.packUnit;
    if (stock.looseUnit) return stock.looseUnit;
    if (stock.isLeftover) return 'portion';
    return 'percent_of_pack';
  }, [stock.packUnit, stock.looseUnit, stock.isLeftover]);

  const [customVal, setCustomVal] = useState('');
  const [customUnit, setCustomUnit] = useState<StockUnit | 'percent_of_pack'>(defaultUnit);
  const [hint, setHint] = useState('');

  const quickPresets = useMemo(
    () =>
      getQuickDeductPresets({
        unit: stock.packUnit ?? stock.looseUnit,
        name: item.name,
        category: item.category,
        storageLocation: item.storageLocation,
        packSize: stock.packSize,
        isLeftover: stock.isLeftover,
      }),
    [stock.packUnit, stock.looseUnit, stock.packSize, stock.isLeftover, item.name, item.category, item.storageLocation]
  );

  function handleMarkOpenOnly() {
    const next = openPackAndDeduct(item, todayIso, {
      initialFillPercent: metrics.sealedCount > 0 ? 100 : undefined,
      shelfLifeAfterOpenDays: stock.shelfLifeAfterOpenDays,
    });
    onReplaceItem(next);
    const msg =
      metrics.sealedCount > 1
        ? `1 × ${item.name} geöffnet (${metrics.sealedCount - 1} noch ungeöffnet).`
        : `${item.name} als geöffnet markiert.`;
    onFeedback?.(msg);
    onClose();
  }

  function handleOpenAndDeduct(amount: number, unit: StockUnit | 'percent_of_pack', label?: string) {
    const next = openPackAndDeduct(item, todayIso, {
      consumeAmount: amount,
      consumeUnit: unit,
      shelfLifeAfterOpenDays: stock.shelfLifeAfterOpenDays,
    });
    if (next && next === item) {
      setHint('Einheit passt nicht zur Packung — bitte passende Einheit oder „%“ wählen.');
      return;
    }
    onReplaceItem(next);
    const msg = next
      ? `${item.name}: ${label ?? `${amount} ${unit === 'percent_of_pack' ? '%' : unit}`} abgebucht (${computeStockMetrics(next).compactLabel}).`
      : `${item.name} vollständig aufgebraucht.`;
    onFeedback?.(msg);
    onClose();
  }

  const showOpenPrefix = metrics.sealedCount > 0 && metrics.openCount === 0;

  return (
    <div className="mt-2.5 rounded-xl bg-[#161119] border border-[#E4B45C]/35 p-3 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5">
            <PackageOpen className="w-3.5 h-3.5 text-[#E4B45C] shrink-0" />
            <span>
              {metrics.sealedCount > 0
                ? 'Packung öffnen oder direkt Menge abziehen'
                : 'Verbrauchte Menge abziehen'}
            </span>
          </p>
          <p className="text-[11px] text-[#A896A3] mt-0.5 tabular-nums">
            {metrics.compactLabel}
            {condiment && ' · Feindosierung aktiv'}
            {discrete && !condiment && ' · Stück-Abzug aktiv'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Schnell-Öffnen schließen"
          className="text-[#A896A3] hover:text-[#F5EFF3] p-0.5 shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {metrics.sealedCount > 0 && (
          <button
            type="button"
            onClick={handleMarkOpenOnly}
            className="min-h-[34px] px-2.5 rounded-lg bg-[#241B28] border border-[#E4B45C]/45 hover:border-[#E4B45C] text-xs font-medium text-[#E4B45C]"
          >
            Nur öffnen
          </button>
        )}
        {quickPresets.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => handleOpenAndDeduct(preset.amount, preset.unit, preset.label)}
            className="min-h-[34px] px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/60 text-xs font-medium text-[#F5EFF3] tabular-nums"
          >
            {showOpenPrefix ? `Öffnen & ${preset.label}` : preset.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#F5EFF3]/[0.06]">
        <input
          type="text"
          inputMode="decimal"
          aria-label="Entnommene Menge"
          value={customVal}
          onChange={(e) => setCustomVal(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              const val = parseGermanFloat(customVal, 0);
              if (val > 0) handleOpenAndDeduct(val, customUnit);
            }
          }}
          placeholder={discrete ? 'z. B. 2' : condiment ? 'z. B. 1' : 'Menge'}
          className="w-20 min-h-[34px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
        />
        <select
          aria-label="Einheit der Entnahme"
          value={customUnit}
          onChange={(e) => setCustomUnit(e.target.value as StockUnit | 'percent_of_pack')}
          className="min-h-[34px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
        >
          <option value="stk">Stk.</option>
          <option value="scheibe">Scheiben</option>
          <option value="tab">Tabs</option>
          <option value="g">g</option>
          <option value="kg">kg</option>
          <option value="ml">ml</option>
          <option value="l">l</option>
          <option value="tl">TL</option>
          <option value="el">EL</option>
          <option value="portion">Port.</option>
          <option value="pack">Pack.</option>
          <option value="percent_of_pack">% Pack.</option>
        </select>
        <button
          type="button"
          onClick={() => {
            const val = parseGermanFloat(customVal, 0);
            if (val > 0) handleOpenAndDeduct(val, customUnit);
          }}
          className="min-h-[34px] px-3 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3]"
        >
          {showOpenPrefix ? 'Öffnen & abziehen' : 'Abziehen'}
        </button>
      </div>

      {hint && (
        <p role="status" className="text-[11px] text-[#E4B45C]">
          {hint}
        </p>
      )}
    </div>
  );
};
