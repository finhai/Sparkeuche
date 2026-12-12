import React, { useMemo, useState } from 'react';
import { ArrowRightLeft, Plus, RefreshCw, Tag } from 'lucide-react';
import { ProductGlyph } from '../components/ProductGlyph';
import {
  DEFAULT_STORES,
  calculateShoppingCostSummary,
  formatEur,
  isNonBuyable,
  resolveIngredientIconKey,
  storeMatches,
} from '../lib/domain';
import type { MealPlan, ShoppingAction, ShoppingItem, WeeklyOffer } from '../lib/types';

interface PlannerTabProps {
  mealPlan: MealPlan;
  weeklyTargetEur: number;
  shoppingList: ShoppingItem[];
  offers: WeeklyOffer[];
  selectedStores: string[];
  pendingActions: Record<string, ShoppingAction>;
  replanNotice: string | null;
  onDismissReplanNotice: () => void;
  onReplanWeek: () => void;
  onReplanDay: (dayIndex: number) => void;
  onAddShoppingItem: (item: string, store: string) => void;
  onSwapShoppingOffer: (itemId: string, offer: WeeklyOffer) => void;
  onToggleChecked: (id: string) => void;
  onQueueAction: (id: string, action: ShoppingAction) => void;
  onApplyPending: () => void;
  onClearChecked: () => void;
}

const ACTION_LABELS: Record<ShoppingAction, string> = {
  keep: 'Behalten',
  have: 'Habe ich schon',
  remove: 'Entfernen',
  exclude: 'Ausschließen',
};

export const PlannerTab: React.FC<PlannerTabProps> = ({
  mealPlan,
  weeklyTargetEur,
  shoppingList,
  offers,
  selectedStores,
  pendingActions,
  replanNotice,
  onDismissReplanNotice,
  onReplanWeek,
  onReplanDay,
  onAddShoppingItem,
  onSwapShoppingOffer,
  onToggleChecked,
  onQueueAction,
  onApplyPending,
  onClearChecked,
}) => {
  const storeOptions = useMemo(
    () => (selectedStores.length > 0 ? selectedStores : DEFAULT_STORES),
    [selectedStores]
  );

  const [newItem, setNewItem] = useState('');
  const [newStore, setNewStore] = useState<string>(storeOptions[0] ?? 'Penny');
  const [inputHint, setInputHint] = useState('');

  const effectiveNewStore =
    newStore === 'Beliebig' || storeOptions.includes(newStore) ? newStore : (storeOptions[0] ?? 'Beliebig');

  const grouped = useMemo(() => {
    const map = new Map<string, ShoppingItem[]>();
    for (const item of shoppingList) {
      const key = item.store || 'Beliebig';
      const arr = map.get(key) ?? [];
      arr.push(item);
      map.set(key, arr);
    }
    return Array.from(map.entries()).sort((a, b) => {
      const ia = storeOptions.findIndex((s) => storeMatches(a[0], s));
      const ib = storeOptions.findIndex((s) => storeMatches(b[0], s));
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a[0].localeCompare(b[0], 'de');
    });
  }, [shoppingList, storeOptions]);

  const costSummary = useMemo(
    () => calculateShoppingCostSummary(shoppingList, offers, storeOptions),
    [shoppingList, offers, storeOptions]
  );

  const pendingCount = Object.values(pendingActions).filter((a) => a !== 'keep').length;
  const checkedCount = shoppingList.filter((i) => i.checked).length;

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const clean = newItem.trim();
    if (!clean) return;
    if (isNonBuyable(clean)) {
      setInputHint('Leitungswasser wird nicht auf die Einkaufsliste gesetzt.');
      return;
    }
    onAddShoppingItem(clean, effectiveNewStore);
    setNewItem('');
    setInputHint('');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
            Wochenplan · {mealPlan.weekKey}
          </h1>
          <p className="mt-1 text-sm text-[#CFC1CB] tabular-nums">
            Geschätzter Einkauf {formatEur(mealPlan.estimatedTotalEur)} · Monats-Wochenziel{' '}
            <span className="text-[#F5EFF3] font-medium">{formatEur(weeklyTargetEur)}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onReplanWeek}
          className="h-10 px-4 inline-flex items-center gap-2 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-sm font-semibold text-[#F5EFF3]"
        >
          <RefreshCw className="w-4 h-4" />
          Woche neu rotieren
        </button>
      </div>

      {replanNotice && (
        <div
          role="status"
          className="rounded-xl bg-[#1D1620] border border-[#C94B82]/40 px-4 py-3 flex items-center justify-between gap-3 text-sm text-[#F5EFF3]"
        >
          <span>{replanNotice}</span>
          <button
            type="button"
            onClick={onDismissReplanNotice}
            className="text-xs text-[#DE6B9C] hover:underline shrink-0"
          >
            Schließen
          </button>
        </div>
      )}

      {/* Pure Product-Price Basket Comparison (no distance or fuel costs) */}
      <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <Tag className="w-4 h-4 text-[#DE6B9C] shrink-0" />
            <h2 className="text-sm font-semibold text-[#F5EFF3]">
              Preis- &amp; Korbvergleich (ohne Fahrtkosten)
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
            <span className="text-[#CFC1CB]">
              Bekannte Summe:{' '}
              <span className="text-[#F5EFF3] font-semibold">{formatEur(costSummary.totalKnownEur)}</span>{' '}
              <span className="text-[#A896A3]">
                ({costSummary.pricedCount} mit Preis{costSummary.unpricedCount > 0 ? `, ${costSummary.unpricedCount} offen` : ''})
              </span>
            </span>
            {costSummary.potentialSavingsEur > 0 && (
              <span className="font-semibold text-[#6EC494]">
                Sparpotenzial: −{formatEur(costSummary.potentialSavingsEur)}
              </span>
            )}
          </div>
        </div>

        {costSummary.byStore.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
            {costSummary.byStore.map((bucket) => (
              <div
                key={bucket.store}
                className="rounded-lg bg-[#241B28] border border-[#F5EFF3]/[0.08] px-3 py-2 tabular-nums"
              >
                <p className="text-xs font-medium text-[#DE6B9C] truncate">{bucket.store}</p>
                <p className="text-sm font-semibold text-[#F5EFF3] mt-0.5">
                  {bucket.pricedItems > 0 ? formatEur(bucket.subtotalEur) : '—'}
                </p>
                <p className="text-[11px] text-[#A896A3]">
                  {bucket.totalItems} {bucket.totalItems === 1 ? 'Artikel' : 'Artikel'}
                  {bucket.unpricedItems > 0 ? ` · ${bucket.unpricedItems} ohne Preis` : ''}
                </p>
              </div>
            ))}
          </div>
        )}

        {costSummary.cheaperMatches.length > 0 && (
          <ul className="divide-y divide-[#F5EFF3]/[0.07] border-t border-[#F5EFF3]/[0.08] pt-2">
            {costSummary.cheaperMatches.map((match) => (
              <li
                key={match.shoppingItemId}
                className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <span className="text-[#F5EFF3] font-medium">{match.itemName}</span>
                  <span className="text-[#A896A3] tabular-nums">
                    {' · '}
                    {match.currentPrice !== null
                      ? `aktuell ${match.currentStore} ${formatEur(match.currentPrice)} → `
                      : 'Treffer: '}
                    <span className="text-[#CFC1CB]">
                      {match.offer.store} {formatEur(match.offer.price)}
                    </span>
                    {match.offer.unit ? ` (${match.offer.unit})` : ''}
                  </span>
                  {match.savingsEur > 0 && (
                    <span className="ml-2 font-semibold text-[#6EC494] tabular-nums">
                      −{formatEur(match.savingsEur)}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onSwapShoppingOffer(match.shoppingItemId, match.offer)}
                  className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#C94B82]/45 hover:bg-[#6D214F] text-[#F5EFF3] font-medium shrink-0"
                >
                  <ArrowRightLeft className="w-3 h-3" />
                  Übernehmen
                </button>
              </li>
            ))}
          </ul>
        )}

        {mealPlan.detourRecommendation && (
          <p className="text-xs text-[#A896A3]">{mealPlan.detourRecommendation}</p>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* 7-Day Schedule */}
        <section className="lg:col-span-7 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07]">
          {mealPlan.days.map((day, idx) => (
            <div key={day.day} className="px-4 py-3.5 flex flex-wrap sm:flex-nowrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-[#A896A3] tabular-nums">
                  {day.day} · {day.dateIso} · {day.prepTime} · {day.storeHint} ·{' '}
                  {formatEur(day.estimatedCostEur)}
                </p>
                <h2 className="text-sm font-semibold text-[#F5EFF3] mt-0.5">{day.mealTitle}</h2>
                {day.usedFromPantry.length > 0 && (
                  <p className="text-xs text-[#6EC494] mt-0.5">
                    Vorrat: {day.usedFromPantry.join(', ')}
                  </p>
                )}
                {day.buyItems.length > 0 && (
                  <p className="text-xs text-[#CFC1CB] mt-0.5">
                    Einkauf: {day.buyItems.join(', ')}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onReplanDay(idx)}
                className="h-8 px-2.5 shrink-0 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3]"
              >
                Neu planen
              </button>
            </div>
          ))}
        </section>

        {/* Store-Grouped Shopping List */}
        <section className="lg:col-span-5 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F5EFF3]">
              Einkaufsliste ({shoppingList.filter((i) => !i.checked).length} offen)
            </h2>
            {checkedCount > 0 && (
              <button
                type="button"
                onClick={onClearChecked}
                className="text-xs text-[#A896A3] hover:text-[#F5EFF3]"
              >
                Abgehakte entfernen ({checkedCount})
              </button>
            )}
          </div>

          <form onSubmit={handleAdd} className="flex gap-2">
            <label htmlFor="shop-add-input" className="sr-only">
              Artikel zur Einkaufsliste hinzufügen
            </label>
            <input
              id="shop-add-input"
              type="text"
              value={newItem}
              onChange={(e) => {
                setNewItem(e.target.value);
                if (inputHint) setInputHint('');
              }}
              placeholder="z. B. Hafermilch 1 l oder Spülmittel"
              className="flex-1 min-w-0 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
            />
            <label htmlFor="shop-add-store" className="sr-only">
              Markt wählen
            </label>
            <select
              id="shop-add-store"
              value={effectiveNewStore}
              onChange={(e) => setNewStore(e.target.value)}
              className="h-9 max-w-[130px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
            >
              {[...storeOptions, 'Beliebig'].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <button
              type="submit"
              aria-label="Zur Einkaufsliste hinzufügen"
              className="w-9 h-9 shrink-0 rounded-lg bg-[#6D214F] hover:bg-[#82285f] inline-flex items-center justify-center text-[#F5EFF3]"
            >
              <Plus className="w-4 h-4" />
            </button>
          </form>
          {inputHint && <p className="text-xs text-[#E4B45C]">{inputHint}</p>}

          {grouped.length === 0 ? (
            <p className="text-sm text-[#CFC1CB] py-4 text-center">Keine Artikel auf der Liste.</p>
          ) : (
            <div className="space-y-4">
              {grouped.map(([storeName, rows]) => (
                <div key={storeName} className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-[#DE6B9C]">{storeName}</h3>
                  <ul className="divide-y divide-[#F5EFF3]/[0.06]">
                    {rows.map((row) => {
                      const queued = pendingActions[row.id] ?? 'keep';
                      return (
                        <li key={row.id} className="py-2 flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2.5 text-sm min-w-0 cursor-pointer flex-1">
                            <input
                              type="checkbox"
                              checked={row.checked}
                              onChange={() => onToggleChecked(row.id)}
                              className="accent-[#C94B82] shrink-0"
                            />
                            <ProductGlyph
                              iconKey={row.iconKey || resolveIngredientIconKey(row.item)}
                              customImageDataUrl={row.imageUrl}
                              label={row.item}
                              size="sm"
                              zoomable
                            />
                            <span className={`truncate ${row.checked ? 'line-through text-[#A896A3]' : 'text-[#F5EFF3]'}`}>
                              {row.item}
                              {row.offerPrice !== undefined && row.offerPrice > 0 && (
                                <span className="text-xs text-[#A896A3] tabular-nums">
                                  {' · '}
                                  {formatEur(row.offerPrice)}
                                </span>
                              )}
                            </span>
                          </label>
                          <select
                            aria-label={`Aktion für ${row.item}`}
                            value={queued}
                            onChange={(e) => onQueueAction(row.id, e.target.value as ShoppingAction)}
                            className={`h-7 rounded-md border px-1.5 text-[11px] shrink-0 ${
                              queued !== 'keep'
                                ? 'bg-[#6D214F]/35 border-[#C94B82]/60 text-[#F5EFF3]'
                                : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB]'
                            }`}
                          >
                            {(Object.entries(ACTION_LABELS) as Array<[ShoppingAction, string]>).map(
                              ([val, lbl]) => (
                                <option key={val} value={val}>
                                  {lbl}
                                </option>
                              )
                            )}
                          </select>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {pendingCount > 0 && (
            <div className="pt-3 border-t border-[#F5EFF3]/10 space-y-2">
              <p className="text-[11px] text-[#CFC1CB]">
                {pendingCount} Änderung(en) vorgemerkt — werden beim Speichern oder Tab-Wechsel gesammelt angewendet.
              </p>
              <button
                type="button"
                onClick={onApplyPending}
                className="w-full h-9 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3]"
              >
                Änderungen jetzt anwenden
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
