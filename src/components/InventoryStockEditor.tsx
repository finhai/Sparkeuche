import React, { useMemo, useState } from 'react';
import { Camera, Check, Minus, PackageOpen, Plus, Trash2, X } from 'lucide-react';
import {
  EXPANDED_STORE_CATALOG,
  INVENTORY_TAG_SUGGESTIONS,
  STOCK_UNIT_OPTIONS,
  STORAGE_LOCATIONS,
} from '../lib/catalogs';
import {
  INVENTORY_CATEGORIES,
  PACKAGING_OPTIONS,
  applyPackagingTagToName,
  detectContainerKind,
  parseGermanFloat,
  resolveIngredientIconKey,
} from '../lib/domain';
import {
  addSealedPacks,
  computeStockMetrics,
  consumeOpenUnit,
  deductFromStock,
  formatUnitValue,
  getFillChipsForItem,
  getQuickDeductPresets,
  isDiscreteCountPack,
  isSmallDoseCondiment,
  openSealedPack,
  suggestShelfLifeAfterOpen,
  syncItemWithStock,
  updateOpenUnit,
} from '../lib/stock';
import {
  classifyUnitStandard,
  filterAllowedDeductUnitsForItem,
  filterAllowedUnitsForItem,
  formatGarlicHint,
  validateItemUnit,
} from '../lib/unitStandards';
import { resolveItemStorageGuidance } from '../lib/storageGuidance';
import type {
  InventoryCategory,
  InventoryItem,
  PackagingKind,
  StockUnit,
  StorageLocation,
} from '../lib/types';

interface InventoryStockEditorProps {
  item: InventoryItem;
  todayIso: string;
  selectedStores: string[];
  customTags?: string[];
  onReplaceItem: (next: InventoryItem | null) => void;
  onOpenPhotoPicker: (item: InventoryItem) => void;
  onClose: () => void;
}

export const InventoryStockEditor: React.FC<InventoryStockEditorProps> = ({
  item,
  todayIso,
  selectedStores,
  customTags = [],
  onReplaceItem,
  onOpenPhotoPicker,
  onClose,
}) => {
  const metrics = useMemo(() => computeStockMetrics(item), [item]);
  const { stock } = metrics;

  const condiment = useMemo(() => isSmallDoseCondiment(item), [item]);
  const discrete = useMemo(() => isDiscreteCountPack(stock), [stock]);
  const fillChips = useMemo(() => getFillChipsForItem(item), [item]);

  const [packSizeDraft, setPackSizeDraft] = useState(
    stock.packSize !== undefined ? String(stock.packSize).replace('.', ',') : ''
  );
  const [packUnitDraft, setPackUnitDraft] = useState<StockUnit>(stock.packUnit ?? 'g');

  const [deductVal, setDeductVal] = useState('');
  const [deductUnit, setDeductUnit] = useState<StockUnit | 'percent_of_pack'>(
    stock.packUnit === 'kg'
      ? 'g'
      : stock.packUnit === 'l'
        ? 'ml'
        : stock.packUnit ?? (stock.isLeftover ? 'portion' : condiment ? 'percent_of_pack' : 'g')
  );
  const [actionHint, setActionHint] = useState('');

  // Metadata drafts
  const [nameDraft, setNameDraft] = useState(item.name);
  const [categoryDraft, setCategoryDraft] = useState<InventoryCategory>(item.category);
  const [packagingDraft, setPackagingDraft] = useState<PackagingKind>(
    (detectContainerKind(item.name, false) as PackagingKind | '') || 'auto'
  );
  const defaultAfterOpenDays = useMemo(
    () =>
      suggestShelfLifeAfterOpen(
        item.name,
        item.category,
        (detectContainerKind(item.name, false) as PackagingKind | '') || 'auto',
        item.storageLocation
      ),
    [item.name, item.category, item.storageLocation]
  );
  const [expiryDraft, setExpiryDraft] = useState(item.expiresAt.slice(0, 10));
  const [afterOpenDaysDraft, setAfterOpenDaysDraft] = useState(
    String(stock.shelfLifeAfterOpenDays ?? defaultAfterOpenDays)
  );
  const [locationDraft, setLocationDraft] = useState<string>(item.storageLocation ?? '');
  const [storeDraft, setStoreDraft] = useState(item.store ?? '');
  const [priceDraft, setPriceDraft] = useState(
    typeof item.priceEur === 'number' && item.priceEur > 0 ? item.priceEur.toFixed(2).replace('.', ',') : ''
  );
  const [notesDraft, setNotesDraft] = useState(item.notes ?? '');
  const [tagsDraft, setTagsDraft] = useState<string[]>(item.tags ?? []);
  const [newTagDraft, setNewTagDraft] = useState('');

  // Leftover / loose drafts
  const [looseDraft, setLooseDraft] = useState(
    stock.looseAmount !== undefined ? String(stock.looseAmount).replace('.', ',') : ''
  );
  const [looseUnitDraft, setLooseUnitDraft] = useState<StockUnit>(stock.looseUnit ?? stock.packUnit ?? 'g');
  const [portionsDraft, setPortionsDraft] = useState(
    stock.portions !== undefined ? String(stock.portions).replace('.', ',') : ''
  );

  const allStoreSuggestions = useMemo(
    () => Array.from(new Set([...selectedStores, ...EXPANDED_STORE_CATALOG])),
    [selectedStores]
  );

  const allTagOptions = useMemo(
    () => Array.from(new Set([...INVENTORY_TAG_SUGGESTIONS, ...customTags, ...tagsDraft])),
    [customTags, tagsDraft]
  );

  const quickPresets = useMemo(
    () =>
      getQuickDeductPresets({
        unit: stock.packUnit ?? (stock.isLeftover ? 'portion' : stock.looseUnit),
        name: item.name,
        category: item.category,
        storageLocation: item.storageLocation,
        packSize: stock.packSize,
        isLeftover: stock.isLeftover,
      }),
    [stock.packUnit, stock.isLeftover, stock.looseUnit, stock.packSize, item.name, item.category, item.storageLocation]
  );

  const unitProfile = useMemo(
    () => classifyUnitStandard(nameDraft || item.name, categoryDraft),
    [nameDraft, item.name, categoryDraft]
  );

  const allowedPackUnits = useMemo(() => {
    const filtered = filterAllowedUnitsForItem(nameDraft || item.name, STOCK_UNIT_OPTIONS, categoryDraft);
    if (filtered.some((u) => u.value === packUnitDraft)) return filtered;
    const current = STOCK_UNIT_OPTIONS.find((u) => u.value === packUnitDraft);
    return current ? [current, ...filtered] : filtered;
  }, [nameDraft, item.name, categoryDraft, packUnitDraft]);

  const allowedDeductUnits = useMemo(
    () => filterAllowedDeductUnitsForItem(nameDraft || item.name, categoryDraft),
    [nameDraft, item.name, categoryDraft]
  );

  const garlicEquivalent = useMemo(
    () => formatGarlicHint(packSizeDraft ? `${packSizeDraft} ${packUnitDraft}` : item.amount, nameDraft || item.name),
    [packSizeDraft, packUnitDraft, item.amount, nameDraft, item.name]
  );

  const unitCheck = useMemo(
    () =>
      validateItemUnit(
        nameDraft || item.name,
        packSizeDraft.trim() ? `${packSizeDraft.trim()} ${packUnitDraft}` : '',
        categoryDraft
      ),
    [nameDraft, item.name, packSizeDraft, packUnitDraft, categoryDraft]
  );

  const storageGuidance = useMemo(
    () =>
      resolveItemStorageGuidance({
        name: nameDraft || item.name,
        category: categoryDraft,
        packaging: packagingDraft === 'auto' ? undefined : packagingDraft,
        storageLocation: (locationDraft || undefined) as StorageLocation | undefined,
      }),
    [nameDraft, item.name, categoryDraft, packagingDraft, locationDraft]
  );

  function applyPackSpec(nextSizeStr: string, nextUnit: StockUnit) {
    const parsed = parseGermanFloat(nextSizeStr, 0);
    if (parsed > 0) {
      const check = validateItemUnit(nameDraft || item.name, `${nextSizeStr} ${nextUnit}`, categoryDraft);
      if (check.severity === 'error') {
        setActionHint(check.message ?? 'Bitte eine passende Einheit für diesen Artikel wählen.');
        return;
      }
    }
    const updated = syncItemWithStock(
      item,
      {
        ...stock,
        packSize: parsed > 0 ? parsed : undefined,
        packUnit: parsed > 0 ? nextUnit : undefined,
      },
      todayIso
    );
    onReplaceItem(updated);
  }

  function runDeduction(amount: number, unit: StockUnit | 'percent_of_pack') {
    const res = deductFromStock(item, amount, unit, todayIso);
    if (!res.applied) {
      setActionHint('Einheit passt nicht zur Packungsgröße — bitte passende Einheit oder „%“ wählen.');
      return;
    }
    if (!res.item) {
      onReplaceItem(null);
      onClose();
      return;
    }
    onReplaceItem(res.item);
    setActionHint(
      res.openedNewPacks > 0
        ? `Abgezogen — ${res.openedNewPacks} ungeöffnete Packung automatisch angebrochen.`
        : 'Restmenge aktualisiert.'
    );
  }

  function handleAddExtraOpenUnit() {
    const afterDays = Math.max(
      1,
      Number.parseInt(afterOpenDaysDraft, 10) || stock.shelfLifeAfterOpenDays || defaultAfterOpenDays
    );
    const exp = new Date(`${todayIso.slice(0, 10)}T12:00:00Z`);
    exp.setUTCDate(exp.getUTCDate() + afterDays);
    const expIso = exp.toISOString().slice(0, 10);
    const nextOpen = {
      id: `open-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      fillPercent: 50,
      unit: stock.packUnit,
      openedAt: todayIso.slice(0, 10),
      expiresAt: item.expiresAt && item.expiresAt < expIso ? item.expiresAt : expIso,
    };
    onReplaceItem(syncItemWithStock(item, { ...stock, openUnits: [...stock.openUnits, nextOpen] }, todayIso));
    setActionHint('Zusätzliche offene Einheit angelegt.');
  }

  function toggleTag(tag: string) {
    setTagsDraft((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  }

  function handleAddCustomTag() {
    const clean = newTagDraft.trim();
    if (!clean) return;
    if (!tagsDraft.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      setTagsDraft((prev) => [...prev, clean]);
    }
    setNewTagDraft('');
  }

  function handleSaveDetails() {
    const trimmed = nameDraft.trim().replace(/\s+/g, ' ') || item.name;
    const finalName = applyPackagingTagToName(trimmed, packagingDraft);
    const parsedPack = parseGermanFloat(packSizeDraft, 0);
    const parsedLoose = parseGermanFloat(looseDraft, 0);
    const parsedPortions = parseGermanFloat(portionsDraft, 0);
    const parsedAfterOpen = Math.max(
      1,
      Math.min(730, Number.parseInt(afterOpenDaysDraft, 10) || defaultAfterOpenDays)
    );
    const parsedPrice = parseGermanFloat(priceDraft, 0);

    const baseUpdated: InventoryItem = {
      ...item,
      name: finalName,
      iconKey: finalName !== item.name ? resolveIngredientIconKey(finalName) : item.iconKey,
      category: categoryDraft,
      expiresAt: expiryDraft || item.expiresAt,
      storageLocation: (locationDraft || undefined) as StorageLocation | undefined,
      store: storeDraft.trim() || undefined,
      priceEur: parsedPrice > 0 ? Math.round(parsedPrice * 100) / 100 : undefined,
      tags: tagsDraft.length > 0 ? tagsDraft : undefined,
      notes: notesDraft.trim() || undefined,
    };

    if (parsedPack > 0) {
      const check = validateItemUnit(finalName, `${packSizeDraft} ${packUnitDraft}`, categoryDraft);
      if (check.severity === 'error') {
        setActionHint(check.message ?? 'Bitte eine gültige Einheit für diesen Artikel wählen.');
        return;
      }
    }

    const synced = syncItemWithStock(
      baseUpdated,
      {
        ...stock,
        packSize: parsedPack > 0 ? parsedPack : undefined,
        packUnit: parsedPack > 0 ? packUnitDraft : undefined,
        looseAmount: parsedLoose > 0 ? parsedLoose : undefined,
        looseUnit: parsedLoose > 0 ? looseUnitDraft : undefined,
        portions: parsedPortions > 0 ? parsedPortions : undefined,
        shelfLifeAfterOpenDays: parsedAfterOpen,
      },
      todayIso
    );
    onReplaceItem(synced);
    onClose();
  }

  return (
    <div className="mt-3 p-3.5 rounded-xl bg-[#161119] border border-[#C94B82]/25 space-y-4">
      {/* Header summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="text-[#CFC1CB] tabular-nums">
          <span className="text-[#F5EFF3] font-medium">{metrics.compactLabel}</span>
          {metrics.totalLabel && (
            <span className="text-[#A896A3]"> · Gesamt: {metrics.totalLabel}</span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Editor schließen"
          className="text-[#A896A3] hover:text-[#F5EFF3] p-0.5"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Compact storage guidance (essential on touch devices without hover) */}
      <div className="rounded-lg border border-[#F5EFF3]/10 bg-[#1D1620] px-3 py-2 space-y-0.5 text-[11px]">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-[#F5EFF3]">{storageGuidance.locationLabel}</span>
          <span className="text-[10px] text-[#DE6B9C]">Lagerung</span>
        </div>
        <p className="text-[#CFC1CB] leading-snug">{storageGuidance.tip}</p>
        <p className="text-[10px] text-[#A896A3]">
          {storageGuidance.shelfSummary} · {storageGuidance.packagingReminder}
        </p>
      </div>

      {/* Sealed packs + pack size */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
        <div className="sm:col-span-4">
          <span className="block text-[11px] text-[#A896A3] mb-1">Ungeöffnete Packungen</span>
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              disabled={stock.sealedCount <= 0}
              onClick={() => {
                const next = addSealedPacks(item, -1, todayIso);
                onReplaceItem(next);
                if (!next) onClose();
              }}
              aria-label="Ungeöffnete Packung verringern"
              className="w-8 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 disabled:opacity-35 inline-flex items-center justify-center text-[#F5EFF3]"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="w-9 text-center text-sm font-semibold text-[#F5EFF3] tabular-nums">
              {stock.sealedCount}
            </span>
            <button
              type="button"
              onClick={() => onReplaceItem(addSealedPacks(item, 1, todayIso))}
              aria-label="Ungeöffnete Packung hinzufügen"
              className="w-8 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 inline-flex items-center justify-center text-[#F5EFF3]"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            {stock.sealedCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  const afterDays = Math.max(
                    1,
                    Number.parseInt(afterOpenDaysDraft, 10) || stock.shelfLifeAfterOpenDays || defaultAfterOpenDays
                  );
                  onReplaceItem(
                    openSealedPack(item, todayIso, {
                      initialFillPercent: 100,
                      shelfLifeAfterOpenDays: afterDays,
                    })
                  );
                  setActionHint(`1 Packung geöffnet (Haltbarkeit nach Öffnen: ${afterDays} Tage).`);
                }}
                className="ml-1 h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#E4B45C]/40 hover:border-[#E4B45C] text-xs font-medium text-[#E4B45C]"
              >
                <PackageOpen className="w-3.5 h-3.5" />
                1 öffnen
              </button>
            )}
          </div>
        </div>

        <div className="sm:col-span-4">
          <label htmlFor={`pack-size-${item.id}`} className="block text-[11px] text-[#A896A3] mb-1">
            Packungsgröße (pro Einheit)
          </label>
          <div className="flex gap-1.5">
            <input
              id={`pack-size-${item.id}`}
              type="text"
              inputMode="decimal"
              value={packSizeDraft}
              onChange={(e) => setPackSizeDraft(e.target.value)}
              onBlur={() => applyPackSpec(packSizeDraft, packUnitDraft)}
              placeholder="z. B. 500"
              className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
            />
            <select
              aria-label="Packungseinheit"
              value={packUnitDraft}
              onChange={(e) => {
                const nextU = e.target.value as StockUnit;
                setPackUnitDraft(nextU);
                applyPackSpec(packSizeDraft, nextU);
              }}
              className="h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
            >
              {allowedPackUnits.map((u) => (
                <option key={u.value} value={u.value}>
                  {u.label}
                </option>
              ))}
            </select>
          </div>
          {(garlicEquivalent || unitCheck.severity === 'error') && (
            <p className={`mt-1 text-[11px] ${unitCheck.severity === 'error' ? 'text-[#E66A6A]' : 'text-[#A896A3]'}`}>
              {unitCheck.severity === 'error'
                ? unitCheck.message
                : `${garlicEquivalent} · ${unitProfile.label}`}
            </p>
          )}
        </div>

        <div className="sm:col-span-4 flex sm:justify-end">
          <button
            type="button"
            onClick={handleAddExtraOpenUnit}
            className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3]"
          >
            <Plus className="w-3.5 h-3.5" />
            Offenen Rest ergänzen
          </button>
        </div>
      </div>

      {/* Individual opened packs */}
      {stock.openUnits.length > 0 && (
        <div className="space-y-2">
          <p className="text-[11px] font-medium text-[#E4B45C]">
            Geöffnete Einheiten ({stock.openUnits.length})
          </p>
          <div className="space-y-2">
            {stock.openUnits.map((ou, idx) => {
              const displayUnit = ou.unit ?? stock.packUnit ?? 'g';
              return (
                <div
                  key={ou.id}
                  className="rounded-lg bg-[#1E1722] border border-[#E4B45C]/25 p-2.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#F5EFF3] tabular-nums">
                      Anbruch #{idx + 1} · {ou.fillPercent} %
                      {ou.remainingAmount !== undefined && (
                        <span className="text-[#CFC1CB] font-normal">
                          {' '}
                          ({formatUnitValue(ou.remainingAmount, displayUnit)})
                        </span>
                      )}
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      {discrete && ou.remainingAmount !== undefined && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              const nextAmt = Math.max(0, Math.round((ou.remainingAmount ?? 1) - 1));
                              const next = updateOpenUnit(
                                item,
                                ou.id,
                                { remainingAmount: nextAmt, unit: displayUnit },
                                todayIso
                              );
                              onReplaceItem(next);
                              if (!next) onClose();
                            }}
                            className="h-6 px-2 rounded text-[11px] bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/60 text-[#F5EFF3] tabular-nums"
                          >
                            −1
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const nextAmt = Math.round((ou.remainingAmount ?? 0) + 1);
                              onReplaceItem(
                                updateOpenUnit(
                                  item,
                                  ou.id,
                                  { remainingAmount: nextAmt, unit: displayUnit },
                                  todayIso
                                )
                              );
                            }}
                            className="h-6 px-2 rounded text-[11px] bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#6EC494]/60 text-[#F5EFF3] tabular-nums"
                          >
                            +1
                          </button>
                        </>
                      )}
                      {condiment && (
                        <button
                          type="button"
                          onClick={() =>
                            runDeduction(
                              stock.packUnit ? 1 : 5,
                              stock.packUnit ? 'tl' : 'percent_of_pack'
                            )
                          }
                          className="h-6 px-2 rounded text-[11px] bg-[#241B28] border border-[#6EC494]/35 hover:border-[#6EC494] text-[#6EC494] tabular-nums"
                        >
                          {stock.packUnit ? '−1 TL' : '−5 %'}
                        </button>
                      )}
                      {fillChips.map((chip) => (
                        <button
                          key={chip.pct}
                          type="button"
                          onClick={() =>
                            onReplaceItem(updateOpenUnit(item, ou.id, { fillPercent: chip.pct }, todayIso))
                          }
                          className={`h-6 px-2 rounded text-[11px] border transition-colors ${
                            Math.abs(ou.fillPercent - chip.pct) <= (condiment ? 4 : 8)
                              ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                              : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                          }`}
                        >
                          {chip.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          const next = consumeOpenUnit(item, ou.id, todayIso);
                          onReplaceItem(next);
                          if (!next) onClose();
                        }}
                        title="Nur diese geöffnete Packung als leer entfernen"
                        className="h-6 px-2 rounded text-[11px] border border-[#E66A6A]/35 text-[#E66A6A] hover:bg-[#E66A6A]/15 inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        Leer
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <div className="sm:col-span-4 flex items-center gap-2">
                      <input
                        type="range"
                        min={condiment ? 1 : 5}
                        max={100}
                        step={condiment ? 1 : 5}
                        aria-label={`Füllstand Anbruch ${idx + 1} in Prozent`}
                        value={ou.fillPercent}
                        onChange={(e) =>
                          onReplaceItem(
                            updateOpenUnit(item, ou.id, { fillPercent: Number(e.target.value) }, todayIso)
                          )
                        }
                        className="w-full accent-[#E4B45C]"
                      />
                    </div>
                    <div className="sm:col-span-3 flex items-center gap-1">
                      <input
                        type="number"
                        min={0}
                        step={discrete ? 1 : condiment ? (displayUnit === 'g' || displayUnit === 'ml' ? 5 : 0.5) : displayUnit === 'g' || displayUnit === 'ml' ? 10 : 0.5}
                        aria-label={`Exakter Rest Anbruch ${idx + 1} in ${displayUnit}`}
                        value={ou.remainingAmount ?? ''}
                        placeholder="Rest"
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '') return;
                          const val = Math.max(0, Number.parseFloat(raw) || 0);
                          const next = updateOpenUnit(
                            item,
                            ou.id,
                            { remainingAmount: val, unit: displayUnit },
                            todayIso
                          );
                          onReplaceItem(next);
                          if (!next) onClose();
                        }}
                        className="w-full h-7 rounded bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
                      />
                      <span className="text-[11px] text-[#A896A3] shrink-0">{displayUnit}</span>
                    </div>
                    <div className="sm:col-span-2">
                      <input
                        type="date"
                        aria-label={`Haltbar bis für Anbruch ${idx + 1}`}
                        title="Haltbar bis (nur dieser Anbruch)"
                        value={(ou.expiresAt ?? '').slice(0, 10)}
                        onChange={(e) =>
                          onReplaceItem(
                            updateOpenUnit(
                              item,
                              ou.id,
                              { expiresAt: e.target.value || undefined },
                              todayIso
                            )
                          )
                        }
                        className="w-full h-7 rounded bg-[#241B28] border border-[#F5EFF3]/12 px-1.5 text-[11px] text-[#CFC1CB] tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <input
                        type="text"
                        aria-label={`Notiz für Anbruch ${idx + 1}`}
                        value={ou.note ?? ''}
                        placeholder="Notiz (z. B. oben)"
                        onChange={(e) =>
                          onReplaceItem(
                            updateOpenUnit(item, ou.id, { note: e.target.value || undefined }, todayIso)
                          )
                        }
                        className="w-full h-7 rounded bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-[11px] text-[#CFC1CB]"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* FIFO deduction bar */}
      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#F5EFF3]/[0.08]">
        <span className="text-[11px] text-[#A896A3] mr-1">Verbrauchen:</span>
        {quickPresets.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => runDeduction(preset.amount, preset.unit)}
            className="h-7 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/60 text-xs text-[#F5EFF3] tabular-nums"
          >
            {preset.label}
          </button>
        ))}
        <div className="inline-flex items-center gap-1 ml-auto">
          <input
            type="text"
            inputMode="decimal"
            aria-label="Eigene Verbrauchsmenge"
            value={deductVal}
            onChange={(e) => setDeductVal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                const val = parseGermanFloat(deductVal, 0);
                if (val > 0) {
                  runDeduction(val, deductUnit);
                  setDeductVal('');
                }
              }
            }}
            placeholder="Menge"
            className="w-18 h-7 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
          />
          <select
            aria-label="Einheit zum Abziehen"
            value={deductUnit}
            onChange={(e) => setDeductUnit(e.target.value as StockUnit | 'percent_of_pack')}
            className="h-7 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-1.5 text-xs text-[#F5EFF3]"
          >
            {allowedDeductUnits.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              const val = parseGermanFloat(deductVal, 0);
              if (val > 0) {
                runDeduction(val, deductUnit);
                setDeductVal('');
              }
            }}
            className="h-7 px-2.5 rounded-md bg-[#6D214F] hover:bg-[#82285f] text-xs font-medium text-[#F5EFF3]"
          >
            Abziehen
          </button>
        </div>
      </div>

      {actionHint && (
        <p role="status" className="text-[11px] text-[#6EC494]">
          {actionHint}
        </p>
      )}

      {/* Loose amount / Leftovers */}
      <details className="rounded-lg bg-[#1B141F] border border-[#F5EFF3]/[0.07] px-3 py-2">
        <summary className="text-xs font-medium text-[#CFC1CB]">
          Lose Menge &amp; gekochte Reste
          {(stock.isLeftover || stock.looseAmount) && (
            <span className="text-[#DE6B9C] font-normal"> · aktiv</span>
          )}
        </summary>
        <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
          <label className="sm:col-span-4 inline-flex items-center gap-2 text-xs text-[#F5EFF3] h-8 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(stock.isLeftover)}
              onChange={(e) =>
                onReplaceItem(
                  syncItemWithStock(item, { ...stock, isLeftover: e.target.checked }, todayIso)
                )
              }
              className="accent-[#C94B82]"
            />
            Als gekochten Rest markieren
          </label>
          <div className="sm:col-span-3">
            <label htmlFor={`portions-${item.id}`} className="block text-[11px] text-[#A896A3] mb-1">
              Portionen
            </label>
            <input
              id={`portions-${item.id}`}
              type="text"
              inputMode="decimal"
              value={portionsDraft}
              onChange={(e) => setPortionsDraft(e.target.value)}
              placeholder="z. B. 2"
              className="w-full h-8 rounded bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
            />
          </div>
          <div className="sm:col-span-5">
            <label htmlFor={`loose-${item.id}`} className="block text-[11px] text-[#A896A3] mb-1">
              Zusätzliche lose Menge
            </label>
            <div className="flex gap-1.5">
              <input
                id={`loose-${item.id}`}
                type="text"
                inputMode="decimal"
                value={looseDraft}
                onChange={(e) => setLooseDraft(e.target.value)}
                placeholder="z. B. 180"
                className="w-full h-8 rounded bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
              />
              <select
                aria-label="Einheit der losen Menge"
                value={looseUnitDraft}
                onChange={(e) => setLooseUnitDraft(e.target.value as StockUnit)}
                className="h-8 rounded bg-[#241B28] border border-[#F5EFF3]/12 px-1.5 text-xs text-[#F5EFF3]"
              >
                {STOCK_UNIT_OPTIONS.map((u) => (
                  <option key={u.value} value={u.value}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </details>

      {/* Item metadata */}
      <details className="rounded-lg bg-[#1B141F] border border-[#F5EFF3]/[0.07] px-3 py-2" open>
        <summary className="text-xs font-medium text-[#CFC1CB]">
          Produktdaten, Lagerort &amp; Tags
        </summary>
        <div className="mt-2.5 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <div className="sm:col-span-4">
              <label htmlFor={`edit-name-${item.id}`} className="block text-[11px] text-[#A896A3] mb-1">
                Name
              </label>
              <input
                id={`edit-name-${item.id}`}
                type="text"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor={`edit-cat-${item.id}`} className="block text-[11px] text-[#A896A3] mb-1">
                Kategorie
              </label>
              <select
                id={`edit-cat-${item.id}`}
                value={categoryDraft}
                onChange={(e) => setCategoryDraft(e.target.value as InventoryCategory)}
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              >
                {INVENTORY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor={`edit-pkg-${item.id}`} className="block text-[11px] text-[#A896A3] mb-1">
                Verpackung
              </label>
              <select
                id={`edit-pkg-${item.id}`}
                value={packagingDraft}
                onChange={(e) => setPackagingDraft(e.target.value as PackagingKind)}
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              >
                {PACKAGING_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-3">
              <label htmlFor={`edit-exp-${item.id}`} className="block text-[11px] text-[#A896A3] mb-1">
                MHD (ungeöffnet)
              </label>
              <input
                id={`edit-exp-${item.id}`}
                type="date"
                value={expiryDraft}
                onChange={(e) => setExpiryDraft(e.target.value)}
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
              />
              <p className="mt-1 text-[10px] text-[#A896A3] leading-snug">
                Richtwert — bitte immer Packung &amp; Geruch prüfen.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <div className="sm:col-span-3">
              <label htmlFor={`edit-loc-${item.id}`} className="block text-[11px] text-[#A896A3] mb-1">
                Lagerort
              </label>
              <select
                id={`edit-loc-${item.id}`}
                value={locationDraft}
                onChange={(e) => setLocationDraft(e.target.value)}
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              >
                <option value="">—</option>
                {STORAGE_LOCATIONS.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-3">
              <label htmlFor={`edit-store-${item.id}`} className="block text-[11px] text-[#A896A3] mb-1">
                Markt / Quelle
              </label>
              <input
                id={`edit-store-${item.id}`}
                type="text"
                list={`stores-list-${item.id}`}
                value={storeDraft}
                onChange={(e) => setStoreDraft(e.target.value)}
                placeholder="z. B. Go Asia"
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
              <datalist id={`stores-list-${item.id}`}>
                {allStoreSuggestions.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor={`edit-price-${item.id}`} className="block text-[11px] text-[#A896A3] mb-1">
                Preis (€)
              </label>
              <input
                id={`edit-price-${item.id}`}
                type="text"
                inputMode="decimal"
                value={priceDraft}
                onChange={(e) => setPriceDraft(e.target.value)}
                placeholder="1,99"
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor={`edit-open-days-${item.id}`} className="block text-[11px] text-[#A896A3] mb-1">
                Offen haltbar (T.)
              </label>
              <input
                id={`edit-open-days-${item.id}`}
                type="number"
                min={1}
                max={730}
                value={afterOpenDaysDraft}
                onChange={(e) => setAfterOpenDaysDraft(e.target.value)}
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor={`edit-note-${item.id}`} className="block text-[11px] text-[#A896A3] mb-1">
                Notiz
              </label>
              <input
                id={`edit-note-${item.id}`}
                type="text"
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                placeholder="optional"
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] text-[#A896A3]">Tags</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {allTagOptions.map((tag) => {
                const active = tagsDraft.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    aria-pressed={active}
                    className={`h-6 px-2 rounded-md border text-[11px] transition-colors ${
                      active
                        ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                        : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#A896A3] hover:text-[#F5EFF3]'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
              <input
                type="text"
                aria-label="Eigenen Tag hinzufügen"
                value={newTagDraft}
                onChange={(e) => setNewTagDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomTag();
                  }
                }}
                placeholder="+ Tag"
                className="h-6 w-24 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-[11px] text-[#F5EFF3]"
              />
            </div>
          </div>
        </div>
      </details>

      {/* Footer actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={() => onOpenPhotoPicker(item)}
          className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/55 text-xs font-medium text-[#F5EFF3]"
        >
          <Camera className="w-3.5 h-3.5 text-[#DE6B9C]" />
          Foto ändern
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3 rounded-lg border border-[#F5EFF3]/12 text-xs text-[#CFC1CB] hover:text-[#F5EFF3]"
          >
            Abbrechen
          </button>
          <button
            type="button"
            onClick={handleSaveDetails}
            className="h-8 px-3.5 inline-flex items-center gap-1 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3]"
          >
            <Check className="w-3.5 h-3.5" />
            Speichern
          </button>
        </div>
      </div>
    </div>
  );
};
