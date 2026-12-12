import React, { useMemo, useState } from 'react';
import { ImageDown, Plus, Search, ShoppingBasket, Trash2 } from 'lucide-react';
import { ProductGlyph } from '../components/ProductGlyph';
import {
  DEFAULT_STORES,
  OFFER_CATEGORIES,
  computeNormalizedUnitPrice,
  deriveOfferCategory,
  detectContainerKind,
  formatEur,
  getPackagingLabel,
  isNonFoodOfferCategory,
  parseGermanFloat,
  resolveIngredientIconKey,
  storeMatches,
} from '../lib/domain';
import { REFERENCE_WEEK_KEY } from '../lib/seedData';
import type { OfferCategory, WeeklyOffer } from '../lib/types';

type OfferSortKey = 'price_asc' | 'unit_price' | 'category' | 'store' | 'name';

interface OffersTabProps {
  offers: WeeklyOffer[];
  locationHint: string;
  selectedStores: string[];
  includeSnacks: boolean;
  includeNonFood: boolean;
  onToggleIncludeSnacks: (val: boolean) => void;
  onToggleIncludeNonFood: (val: boolean) => void;
  onAddToShopping: (offer: WeeklyOffer) => void;
  onAddManualOffer: (offer: Omit<WeeklyOffer, 'id'>) => void;
  onDeleteOffer: (id: string) => void;
  onClearOffers: (store: string) => void;
  onFetchWeeklyOffers?: (store: string) => Promise<void>;
  onEnrichImages?: () => Promise<string>;
}

const SORT_OPTIONS: Array<{ value: OfferSortKey; label: string }> = [
  { value: 'price_asc', label: 'Preis aufsteigend' },
  { value: 'unit_price', label: 'Grundpreis (€/kg, €/l …)' },
  { value: 'category', label: 'Kategorie' },
  { value: 'store', label: 'Markt' },
  { value: 'name', label: 'Name A → Z' },
];

export const OffersTab: React.FC<OffersTabProps> = ({
  offers,
  locationHint,
  selectedStores,
  includeSnacks,
  includeNonFood,
  onToggleIncludeSnacks,
  onToggleIncludeNonFood,
  onAddToShopping,
  onAddManualOffer,
  onDeleteOffer,
  onClearOffers,
  onFetchWeeklyOffers,
  onEnrichImages,
}) => {
  const storeOptions = useMemo(() => {
    const base = selectedStores.length > 0 ? [...selectedStores] : [...DEFAULT_STORES];
    for (const offer of offers) {
      if (offer.store && !base.some((s) => storeMatches(offer.store, s))) {
        base.push(offer.store);
      }
    }
    return base;
  }, [selectedStores, offers]);

  const [storeFilter, setStoreFilter] = useState<string>('Alle');
  const [catFilter, setCatFilter] = useState<'Alle' | OfferCategory>('Alle');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<OfferSortKey>('price_asc');

  const [product, setProduct] = useState('');
  const [store, setStore] = useState<string>(storeOptions[0] ?? DEFAULT_STORES[0]);
  const [manualCategory, setManualCategory] = useState<'auto' | OfferCategory>('auto');
  const [price, setPrice] = useState('');
  const [unit, setUnit] = useState('');
  const [addedHint, setAddedHint] = useState('');
  const [fetching, setFetching] = useState(false);
  const [enriching, setEnriching] = useState(false);

  const effectiveManualStore = storeOptions.includes(store) ? store : (storeOptions[0] ?? DEFAULT_STORES[0]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = offers.filter((o) => {
      if (!includeSnacks && o.offerCategory === 'Snacks & Getränke' && catFilter !== 'Snacks & Getränke') {
        return false;
      }
      if (!includeNonFood && isNonFoodOfferCategory(o.offerCategory) && catFilter !== o.offerCategory) {
        return false;
      }
      if (storeFilter !== 'Alle' && !storeMatches(o.store, storeFilter)) return false;
      if (catFilter !== 'Alle' && o.offerCategory !== catFilter) return false;
      if (
        q &&
        !o.product.toLowerCase().includes(q) &&
        !o.store.toLowerCase().includes(q) &&
        !o.offerCategory.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'unit_price': {
          const ua = computeNormalizedUnitPrice(a.price, a.unit, a.product)?.value ?? Number.POSITIVE_INFINITY;
          const ub = computeNormalizedUnitPrice(b.price, b.unit, b.product)?.value ?? Number.POSITIVE_INFINITY;
          return ua - ub || a.price - b.price || a.product.localeCompare(b.product, 'de');
        }
        case 'category':
          return (
            OFFER_CATEGORIES.indexOf(a.offerCategory) - OFFER_CATEGORIES.indexOf(b.offerCategory) ||
            a.price - b.price
          );
        case 'store':
          return a.store.localeCompare(b.store, 'de') || a.price - b.price;
        case 'name':
          return a.product.localeCompare(b.product, 'de');
        case 'price_asc':
        default:
          return a.price - b.price || a.product.localeCompare(b.product, 'de');
      }
    });
  }, [offers, storeFilter, catFilter, includeSnacks, includeNonFood, search, sortBy]);

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const clean = product.trim();
    const parsedPrice = parseGermanFloat(price, 0);
    if (!clean || parsedPrice <= 0) return;
    const rounded = Math.round(parsedPrice * 100) / 100;
    const cleanUnit = unit.trim();
    const computedBase = computeNormalizedUnitPrice(rounded, cleanUnit, clean)?.label ?? '';
    onAddManualOffer({
      store: effectiveManualStore,
      product: clean,
      price: rounded,
      unit: cleanUnit,
      basePrice: computedBase,
      validUntil: '2026-12-19',
      offerCategory: manualCategory === 'auto' ? deriveOfferCategory(clean, '', cleanUnit) : manualCategory,
      weekKey: REFERENCE_WEEK_KEY,
      iconKey: resolveIngredientIconKey(clean),
    });
    setProduct('');
    setPrice('');
    setUnit('');
    setManualCategory('auto');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
            Angebote · {offers[0]?.weekKey || REFERENCE_WEEK_KEY}
          </h1>
          <p className="mt-1 text-sm text-[#CFC1CB]">
            {locationHint} · {filtered.length} von {offers.length} Angeboten
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-[#CFC1CB] cursor-pointer">
            <input
              type="checkbox"
              checked={includeSnacks}
              onChange={(e) => onToggleIncludeSnacks(e.target.checked)}
              className="accent-[#C94B82]"
            />
            Snacks &amp; Getränke anzeigen
          </label>
          <label className="inline-flex items-center gap-2 text-xs text-[#CFC1CB] cursor-pointer">
            <input
              type="checkbox"
              checked={includeNonFood}
              onChange={(e) => onToggleIncludeNonFood(e.target.checked)}
              className="accent-[#C94B82]"
            />
            Non-Food &amp; Haushalt anzeigen
          </label>
          {onEnrichImages && (
            <button
              type="button"
              disabled={enriching}
              onClick={async () => {
                setEnriching(true);
                setAddedHint('Suche fehlende Produktbilder …');
                try {
                  const summary = await onEnrichImages();
                  setAddedHint(summary);
                } catch (err) {
                  setAddedHint(err instanceof Error ? err.message : 'Bildersuche fehlgeschlagen.');
                } finally {
                  setEnriching(false);
                }
              }}
              className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 disabled:opacity-60 text-xs font-medium text-[#F5EFF3]"
            >
              <ImageDown className="w-3.5 h-3.5 text-[#DE6B9C]" />
              {enriching ? 'Lade Bilder …' : 'Fehlende Bilder laden'}
            </button>
          )}
          {onFetchWeeklyOffers && (
            <button
              type="button"
              disabled={fetching}
              onClick={async () => {
                setFetching(true);
                setAddedHint('Lade aktuelle Wochenangebote …');
                try {
                  await onFetchWeeklyOffers(storeFilter);
                  setAddedHint('Wochenangebote wurden aktualisiert.');
                } catch (err) {
                  setAddedHint(err instanceof Error ? err.message : 'Abruf fehlgeschlagen.');
                } finally {
                  setFetching(false);
                }
              }}
              className="h-9 px-3.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3]"
            >
              {fetching ? 'Lade Angebote …' : storeFilter === 'Alle' ? 'Alle Angebote abrufen' : `${storeFilter} abrufen`}
            </button>
          )}
        </div>
      </div>

      {/* Store Filter Bar */}
      <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-[#1D1620] p-1 border border-[#F5EFF3]/10">
        {['Alle', ...storeOptions].map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStoreFilter(s)}
            aria-pressed={storeFilter === s}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
              storeFilter === s ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      {/* Search, Category & Sort */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
        <div className="sm:col-span-5 relative">
          <Search className="w-4 h-4 text-[#A896A3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="offer-search" className="sr-only">
            Angebote durchsuchen
          </label>
          <input
            id="offer-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Nach Produkt, Markt oder Kategorie suchen …"
            className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 text-xs text-[#F5EFF3] placeholder:text-[#A896A3]"
          />
        </div>
        <div className="sm:col-span-3">
          <label htmlFor="offer-cat" className="sr-only">
            Kategorie filtern
          </label>
          <select
            id="offer-cat"
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value as 'Alle' | OfferCategory)}
            className="w-full h-9 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 px-2.5 text-xs text-[#F5EFF3]"
          >
            <option value="Alle">Alle Kategorien (Food &amp; Non-Food)</option>
            {OFFER_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="offer-sort" className="sr-only">
            Angebote sortieren
          </label>
          <select
            id="offer-sort"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as OfferSortKey)}
            className="w-full h-9 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 px-2.5 text-xs text-[#F5EFF3]"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2 flex justify-end">
          {filtered.length > 0 && (
            <button
              type="button"
              onClick={() => onClearOffers(storeFilter)}
              className="w-full h-9 px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 hover:border-[#E66A6A]/50 text-xs text-[#A896A3] hover:text-[#E66A6A] truncate"
            >
              {storeFilter === 'Alle' ? 'Alle leeren' : `${storeFilter} leeren`}
            </button>
          )}
        </div>
      </div>

      {/* Manual Offer Quick Add */}
      <form
        onSubmit={handleAdd}
        className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
      >
        <div className="sm:col-span-3">
          <label htmlFor="off-prod" className="block text-[11px] text-[#A896A3] mb-1">
            Eigenes Angebot ergänzen
          </label>
          <input
            id="off-prod"
            type="text"
            value={product}
            onChange={(e) => setProduct(e.target.value)}
            placeholder="z. B. Bratpfanne oder Reis"
            className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
          />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="off-store" className="block text-[11px] text-[#A896A3] mb-1">
            Markt
          </label>
          <select
            id="off-store"
            value={effectiveManualStore}
            onChange={(e) => setStore(e.target.value)}
            className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
          >
            {storeOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="off-manual-cat" className="block text-[11px] text-[#A896A3] mb-1">
            Kategorie
          </label>
          <select
            id="off-manual-cat"
            value={manualCategory}
            onChange={(e) => setManualCategory(e.target.value as 'auto' | OfferCategory)}
            className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
          >
            <option value="auto">Automatisch</option>
            {OFFER_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="off-price" className="block text-[11px] text-[#A896A3] mb-1">
            Preis (€)
          </label>
          <input
            id="off-price"
            type="text"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="0,89"
            className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3] tabular-nums"
          />
        </div>
        <div className="sm:col-span-1">
          <label htmlFor="off-unit" className="block text-[11px] text-[#A896A3] mb-1">
            Einheit
          </label>
          <input
            id="off-unit"
            type="text"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            placeholder="400 g"
            className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-sm text-[#F5EFF3]"
          />
        </div>
        <div className="sm:col-span-2">
          <button
            type="submit"
            className="w-full h-9 inline-flex items-center justify-center gap-1 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3]"
          >
            <Plus className="w-3.5 h-3.5" />
            Merken
          </button>
        </div>
      </form>

      {addedHint && (
        <p role="status" className="text-xs text-[#6EC494]">
          {addedHint}
        </p>
      )}

      {filtered.length === 0 ? (
        <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-8 text-center text-sm text-[#CFC1CB]">
          Keine Angebote für diese Auswahl vorhanden.
        </div>
      ) : (
        <ul className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07]">
          {filtered.map((offer) => {
            const unitPriceLabel =
              offer.basePrice || computeNormalizedUnitPrice(offer.price, offer.unit, offer.product)?.label || '';
            const iconKey = offer.iconKey || resolveIngredientIconKey(offer.product);
            const nonFood = isNonFoodOfferCategory(offer.offerCategory);
            const pkgLabel = getPackagingLabel(detectContainerKind(`${offer.product} ${offer.unit}`, true));
            return (
              <li key={offer.id} className="px-4 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <ProductGlyph
                    iconKey={iconKey}
                    customImageDataUrl={offer.imageUrl}
                    label={offer.product}
                    amount={offer.unit}
                    size="sm"
                    zoomable
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#F5EFF3] truncate">{offer.product}</p>
                    <p className="text-xs text-[#A896A3] mt-0.5 tabular-nums truncate">
                      <span className="text-[#CFC1CB]">{offer.store}</span>
                      {offer.unit ? ` · ${offer.unit}` : ''}
                      {pkgLabel ? ` · ${pkgLabel}` : ''}
                      {' · '}
                      <span className={nonFood ? 'text-[#DE6B9C]' : undefined}>{offer.offerCategory}</span>
                      {offer.validUntil ? ` · bis ${offer.validUntil}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right tabular-nums">
                    <span className="block text-sm font-semibold text-[#F5EFF3]">
                      {formatEur(offer.price)}
                    </span>
                    {unitPriceLabel && (
                      <span className="block text-[11px] text-[#A896A3]">{unitPriceLabel}</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onAddToShopping(offer);
                      setAddedHint(`„${offer.product}“ (${offer.store}) auf die Einkaufsliste gesetzt.`);
                    }}
                    className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3]"
                  >
                    <ShoppingBasket className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    Auf Liste
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteOffer(offer.id)}
                    aria-label={`Angebot ${offer.product} löschen`}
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
    </div>
  );
};
