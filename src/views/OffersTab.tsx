import React, { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Camera,
  ChevronDown,
  ClipboardList,
  Coffee,
  Eye,
  EyeOff,
  Filter,
  Globe,
  Heart,
  ImageDown,
  Package,
  Plus,
  Search,
  ShoppingBasket,
  Smartphone,
  Sparkles,
  Star,
  Store,
  Tag,
  Trash2,
  Utensils,
  X,
} from 'lucide-react';
import { DisplayOptionsMenu } from '../components/DisplayOptionsMenu';
import { ProductGlyph } from '../components/ProductGlyph';
import { SortControl, type SortOption } from '../components/SortControl';
import { SubTabBar } from '../components/SubTabBar';
import {
  DEFAULT_DISPLAY_PREFERENCES,
  EXPANDED_STORE_CATALOG,
  inferDefaultBuyStrategy,
  inferStapleGroup,
  mapOfferCategoryToInventoryCategory,
} from '../lib/catalogs';
import {
  DEFAULT_OFFER_EXCLUSIONS,
  DEFAULT_STORES,
  OFFER_CATEGORIES,
  OFFER_EXCLUSION_PRESETS,
  computeDiscountPercent,
  computeNormalizedUnitPrice,
  deriveOfferCategory,
  detectContainerKind,
  evaluateOfferExclusion,
  formatEur,
  getIsoWeekKeyForDate,
  getPackagingLabel,
  getStoreEmptyBadgeMeta,
  isNonFoodOfferCategory,
  parseComparableOfferKey,
  parseGermanFloat,
  resolveIngredientIconKey,
  storeMatches,
} from '../lib/domain';
import {
  formatOfferAppTagLabel,
  resolveOfferAppRequirement,
} from '../lib/offerAppRequirement';
import { getOfferSourceStatusBadge } from '../lib/offerDedup';
import { formatGroupedStoreSummary, groupOffersAcrossMarkets } from '../lib/offerGrouping';
import { isOfferStale } from '../lib/plannerLogic';
import { REFERENCE_TODAY_ISO } from '../lib/seedData';
import { getStorePlaceMeta, matchesWithSynonyms } from '../lib/smartPlanner';
import { isShelfStableNonCriticalItem, parseUnitComparableSize } from '../lib/stock';
import type {
  CustomStoreSource,
  DisplayPreferences,
  InventoryItem,
  OfferCategory,
  OfferExclusionGroupKey,
  OfferExclusionPreferences,
  OfferFetchReport,
  OfferProbeResult,
  OfferSourceStatus,
  PhotoMode,
  ShoppingItem,
  SortDirection,
  StapleRule,
  StorePlaceMeta,
  WeeklyOffer,
} from '../lib/types';

type OffersSubTab = 'all' | 'cooking' | 'snacks' | 'nonfood' | 'sources';
type OfferSortKey = 'price' | 'unit_price' | 'discount' | 'store' | 'name' | 'category' | 'size' | 'valid_until';

const MAX_CUSTOM_STORES_UI = 15;

interface OffersTabProps {
  offers: WeeklyOffer[];
  customStores?: CustomStoreSource[];
  lastFetchReport?: OfferFetchReport | null;
  photoMode?: PhotoMode;
  onChangePhotoMode?: (mode: PhotoMode) => void;
  locationHint: string;
  selectedStores: string[];
  storePlaces?: Record<string, StorePlaceMeta>;
  offersStaleAfterDays?: number;
  onUpdateStorePlace?: (store: string, patch: Partial<StorePlaceMeta>) => void;
  includeSnacks: boolean;
  includeNonFood: boolean;
  offerExclusions?: OfferExclusionPreferences;
  onUpdateOfferExclusions?: (next: OfferExclusionPreferences) => void;
  inventoryItems?: InventoryItem[];
  shoppingList?: ShoppingItem[];
  stapleRules?: StapleRule[];
  onUpsertStapleRule?: (rule: Omit<StapleRule, 'id'> & { id?: string }) => void;
  onOpenInbox?: () => void;
  todayIso?: string;
  display?: DisplayPreferences;
  onChangeDisplay?: (next: DisplayPreferences) => void;
  onToggleIncludeSnacks: (val: boolean) => void;
  onToggleIncludeNonFood: (val: boolean) => void;
  onAddToShopping: (offer: WeeklyOffer) => void;
  onAddManualOffer: (offer: Omit<WeeklyOffer, 'id'>) => void;
  onDeleteOffer: (id: string) => void;
  onClearOfferPhoto?: (id: string) => void;
  onClearOffers: (store: string) => void;
  onAddCustomStore?: (payload: {
    name: string;
    flyerUrl: string;
    searchQuery: string;
    lastProbeStatus?: OfferSourceStatus;
    lastProbeNote?: string;
  }) => Promise<void>;
  onProbeCustomStore?: (payload: {
    store: string;
    flyerUrl: string;
    searchQuery: string;
  }) => Promise<OfferProbeResult>;
  onDeleteCustomStore?: (storeId: number, name: string) => Promise<void>;
  onFetchWeeklyOffers?: (
    store: string,
    options?: {
      fetchAllCatalog?: boolean;
      allStoreNames?: string[];
      onProgress?: (message: string) => void;
      signal?: AbortSignal;
    }
  ) => Promise<OfferFetchReport | void>;
  onEnrichImages?: () => Promise<string>;
}

const OFFERS_PAGE_SIZE = 60;

const SORT_OPTIONS: Array<SortOption<OfferSortKey>> = [
  { value: 'price', label: 'Preis' },
  { value: 'unit_price', label: 'Grundpreis (€/kg, €/l)' },
  { value: 'discount', label: 'Rabatt (%)' },
  { value: 'store', label: 'Markt' },
  { value: 'name', label: 'Name' },
  { value: 'category', label: 'Kategorie' },
  { value: 'size', label: 'Packungsgröße' },
  { value: 'valid_until', label: 'Gültig bis' },
];

const DEFAULT_SORT_DIR: Record<OfferSortKey, SortDirection> = {
  price: 'asc',
  unit_price: 'asc',
  discount: 'desc',
  store: 'asc',
  name: 'asc',
  category: 'asc',
  size: 'desc',
  valid_until: 'asc',
};

export const OffersTab: React.FC<OffersTabProps> = memo(({
  offers,
  customStores = [],
  lastFetchReport = null,
  photoMode = 'all',
  onChangePhotoMode,
  locationHint,
  selectedStores,
  storePlaces = {},
  offersStaleAfterDays = 7,
  onUpdateStorePlace,
  includeSnacks,
  includeNonFood,
  offerExclusions,
  onUpdateOfferExclusions,
  inventoryItems = [],
  shoppingList = [],
  stapleRules = [],
  onUpsertStapleRule,
  onOpenInbox,
  todayIso = REFERENCE_TODAY_ISO,
  display = DEFAULT_DISPLAY_PREFERENCES,
  onChangeDisplay,
  onToggleIncludeSnacks,
  onToggleIncludeNonFood,
  onAddToShopping,
  onAddManualOffer,
  onDeleteOffer,
  onClearOfferPhoto,
  onClearOffers,
  onAddCustomStore,
  onProbeCustomStore,
  onDeleteCustomStore,
  onFetchWeeklyOffers,
  onEnrichImages,
}) => {
  const vis = display.offers;

  const storeOptions = useMemo(() => {
    const base = selectedStores.length > 0 ? [...selectedStores] : [...DEFAULT_STORES];
    for (const cs of customStores) {
      if (cs.name && !base.some((s) => storeMatches(cs.name, s))) {
        base.push(cs.name);
      }
    }
    for (const offer of offers) {
      if (offer.store && !base.some((s) => storeMatches(offer.store, s))) {
        base.push(offer.store);
      }
    }
    return base;
  }, [selectedStores, customStores, offers]);

  const extraCatalogStores = useMemo(
    () => EXPANDED_STORE_CATALOG.filter((s) => !storeOptions.some((a) => storeMatches(a, s))),
    [storeOptions]
  );

  const [activeSubTab, setActiveSubTab] = useState<OffersSubTab>('all');
  const [storeFilter, setStoreFilter] = useState<string>('Alle');
  const [showAllStores, setShowAllStores] = useState(false);
  const [showCustomStoreForm, setShowCustomStoreForm] = useState(false);
  const [showFetchReport, setShowFetchReport] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [customQuery, setCustomQuery] = useState('');
  const [savingCustomStore, setSavingCustomStore] = useState(false);
  const [probingCustomStore, setProbingCustomStore] = useState(false);
  const [customProbeResult, setCustomProbeResult] = useState<OfferProbeResult | null>(null);
  const [customStoreError, setCustomStoreError] = useState('');
  const [catFilter, setCatFilter] = useState<'Alle' | OfferCategory>('Alle');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [showFilters, setShowFilters] = useState(false);
  const [onlyDiscount, setOnlyDiscount] = useState(false);
  const [onlyWithBasePrice, setOnlyWithBasePrice] = useState(false);
  const [onlyActive, setOnlyActive] = useState(false);
  const [maxPriceEur, setMaxPriceEur] = useState<number>(0);
  const [minDiscountPct, setMinDiscountPct] = useState<number>(0);
  const [onlyRelevantToKitchen, setOnlyRelevantToKitchen] = useState(false);
  const [showExcludedTemporarily, setShowExcludedTemporarily] = useState(false);
  const [excludeKeywordDraft, setExcludeKeywordDraft] = useState('');
  const [localExclusions, setLocalExclusions] = useState<OfferExclusionPreferences>(DEFAULT_OFFER_EXCLUSIONS);
  const [sortBy, setSortBy] = useState<OfferSortKey>('price');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [groupByProduct, setGroupByProduct] = useState(true);
  const [hideAppOffers, setHideAppOffers] = useState(false);
  const [expandedGroupKeys, setExpandedGroupKeys] = useState<Record<string, boolean>>({});

  const activeExclusions = offerExclusions ?? localExclusions;
  const setOfferExclusions = (next: OfferExclusionPreferences) => {
    if (onUpdateOfferExclusions) {
      onUpdateOfferExclusions(next);
    } else {
      setLocalExclusions(next);
    }
  };

  const [product, setProduct] = useState('');
  const [store, setStore] = useState<string>(storeOptions[0] ?? DEFAULT_STORES[0]);
  const [manualCategory, setManualCategory] = useState<'auto' | OfferCategory>('auto');
  const [price, setPrice] = useState('');
  const [unit, setUnit] = useState('');
  const [showManualAddForm, setShowManualAddForm] = useState(false);
  const [showAddOptions, setShowAddOptions] = useState(false);
  const [originalPrice, setOriginalPrice] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [saleLabel, setSaleLabel] = useState('');
  const [note, setNote] = useState('');

  const [addedHint, setAddedHint] = useState('');
  const [addedHintTone, setAddedHintTone] = useState<'ok' | 'warn'>('ok');
  const [fetching, setFetching] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(OFFERS_PAGE_SIZE);
  const fetchAbortRef = useRef<AbortController | null>(null);

  const handleRunOfferFetch = async (targetStore: string) => {
    if (!onFetchWeeklyOffers) return;
    const ctrl = new AbortController();
    fetchAbortRef.current = ctrl;
    setFetching(true);
    setAddedHintTone('ok');
    setAddedHint('Lade aktuelle Wochenangebote …');
    try {
      const report = await onFetchWeeklyOffers(targetStore, {
        onProgress: (msg) => setAddedHint(msg),
        signal: ctrl.signal,
      });
      if (report) {
        const errCount = report.errors?.length ?? 0;
        const noteCount =
          report.storeReports?.filter((r) => r.savedCount === 0 && !r.error).length ?? 0;
        if (report.total > 0 && errCount === 0 && noteCount === 0) {
          setAddedHintTone('ok');
          setAddedHint(`Wochenangebote aktualisiert: ${report.total} Angebote für ${report.week_key} geladen.`);
        } else if (report.total > 0 && errCount === 0) {
          setAddedHintTone('ok');
          setAddedHint(
            `Wochenangebote aktualisiert: ${report.total} Angebote geladen (${noteCount} Markt${noteCount === 1 ? '' : 'e'} ohne Online-Feed — Details im Bericht).`
          );
        } else if (report.total > 0) {
          setAddedHintTone('warn');
          setAddedHint(
            `Wochenangebote aktualisiert: ${report.total} Angebote geladen (${errCount} Hinweise im Abrufbericht).`
          );
          setShowFetchReport(true);
        } else {
          setAddedHintTone('warn');
          const firstErr = report.errors?.[0] ? ` (${report.errors[0]})` : '';
          setAddedHint(`Abruf abgeschlossen, aber 0 Angebote gefunden${firstErr}.`);
          setShowFetchReport(true);
        }
      } else {
        setAddedHintTone('ok');
        setAddedHint('Wochenangebote wurden aktualisiert.');
      }
    } catch (err) {
      setAddedHintTone('warn');
      setAddedHint(err instanceof Error ? err.message : 'Abruf fehlgeschlagen.');
    } finally {
      if (fetchAbortRef.current === ctrl) {
        fetchAbortRef.current = null;
      }
      setFetching(false);
    }
  };

  useEffect(() => {
    setVisibleLimit(OFFERS_PAGE_SIZE);
  }, [
    activeSubTab,
    storeFilter,
    catFilter,
    includeSnacks,
    includeNonFood,
    onlyDiscount,
    onlyWithBasePrice,
    onlyActive,
    maxPriceEur,
    minDiscountPct,
    onlyRelevantToKitchen,
    showExcludedTemporarily,
    activeExclusions,
    deferredSearch,
    sortBy,
    sortDir,
  ]);

  const allSelectableStores = useMemo(
    () => [...storeOptions, ...extraCatalogStores],
    [storeOptions, extraCatalogStores]
  );
  const effectiveManualStore = allSelectableStores.includes(store)
    ? store
    : (storeOptions[0] ?? DEFAULT_STORES[0]);

  const goAsiaSaleCount = useMemo(
    () => offers.filter((o) => storeMatches(o.store, 'Go Asia') && (!o.validUntil || o.validUntil >= todayIso)).length,
    [offers, todayIso]
  );

  const kitchenNeedTokens = useMemo(() => {
    const tokens = new Set<string>();
    for (const s of shoppingList) {
      if (s.checked) continue;
      for (const tok of `${s.baseItem || ''} ${s.item || ''}`.toLowerCase().split(/[^a-zäöüß0-9]+/)) {
        if (tok.length >= 4) tokens.add(tok);
      }
    }
    for (const it of inventoryItems) {
      const isUrgentFood =
        !isShelfStableNonCriticalItem(it) &&
        (it.status === 'Kritisch (1-2 Tage)' || it.status === 'Bald (diese Woche)');
      if (isUrgentFood || it.quantity <= 1) {
        for (const tok of (it.name || '').toLowerCase().split(/[^a-zäöüß0-9]+/)) {
          if (tok.length >= 4) tokens.add(tok);
        }
      }
    }
    return Array.from(tokens);
  }, [shoppingList, inventoryItems]);

  const matchedStoresByRawStore = useMemo(() => {
    const cache = new Map<string, string[]>();
    for (const o of offers) {
      if (cache.has(o.store)) continue;
      const hits: string[] = [];
      for (const s of allSelectableStores) {
        if (storeMatches(o.store, s)) hits.push(s);
      }
      cache.set(o.store, hits);
    }
    return cache;
  }, [offers, allSelectableStores]);

  const totalStoreCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of offers) {
      const hits = matchedStoresByRawStore.get(o.store);
      if (!hits) continue;
      for (const s of hits) {
        map.set(s, (map.get(s) ?? 0) + 1);
      }
    }
    return map;
  }, [offers, matchedStoresByRawStore]);

  const excludedOfferSet = useMemo(() => {
    const set = new Set<string>();
    for (const o of offers) {
      if (evaluateOfferExclusion(o, activeExclusions).excluded) set.add(o.id);
    }
    return set;
  }, [offers, activeExclusions]);

  const excludedByRulesCount = excludedOfferSet.size;

  const offerMetricsById = useMemo(() => {
    const map = new Map<
      string,
      {
        discountPct: number;
        unitPrice: ReturnType<typeof computeNormalizedUnitPrice>;
        comparableSize: number;
        comparableKey: string;
        searchHay: string;
      }
    >();
    for (const o of offers) {
      const appReq = resolveOfferAppRequirement(o);
      map.set(o.id, {
        discountPct: computeDiscountPercent(o.price, o.originalPrice),
        unitPrice: computeNormalizedUnitPrice(o.price, o.unit, o.product, o.basePrice),
        comparableSize: parseUnitComparableSize(o.unit, o.product),
        comparableKey: parseComparableOfferKey(o.product),
        searchHay: `${o.product} ${o.store} ${o.offerCategory} ${o.saleLabel || ''} ${o.note || ''} ${appReq?.appProgram || ''}`.toLowerCase(),
      });
    }
    return map;
  }, [offers]);

  const appOfferCount = useMemo(
    () => offers.filter((o) => Boolean(resolveOfferAppRequirement(o)?.requiresApp)).length,
    [offers]
  );

  const visibleStoreCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of offers) {
      if (!showExcludedTemporarily && excludedOfferSet.has(o.id)) continue;
      if (activeSubTab === 'cooking' && o.offerCategory !== 'Kochen') continue;
      if (activeSubTab === 'snacks' && o.offerCategory !== 'Snacks & Getränke') continue;
      if (activeSubTab === 'nonfood' && !isNonFoodOfferCategory(o.offerCategory)) continue;
      if (activeSubTab === 'all') {
        if (!includeSnacks && o.offerCategory === 'Snacks & Getränke' && catFilter !== 'Snacks & Getränke') continue;
        if (!includeNonFood && isNonFoodOfferCategory(o.offerCategory) && catFilter !== o.offerCategory) continue;
      }
      if (maxPriceEur > 0 && o.price > maxPriceEur) continue;
      if (minDiscountPct > 0 && (offerMetricsById.get(o.id)?.discountPct ?? 0) < minDiscountPct) continue;
      const hits = matchedStoresByRawStore.get(o.store);
      if (!hits) continue;
      for (const s of hits) {
        map.set(s, (map.get(s) ?? 0) + 1);
      }
    }
    return map;
  }, [
    offers,
    offerMetricsById,
    matchedStoresByRawStore,
    activeSubTab,
    includeSnacks,
    includeNonFood,
    catFilter,
    showExcludedTemporarily,
    excludedOfferSet,
    maxPriceEur,
    minDiscountPct,
  ]);

  const activeExtraFilterCount =
    Number(includeSnacks) +
    Number(includeNonFood) +
    Number(onlyDiscount) +
    Number(onlyWithBasePrice) +
    Number(onlyActive) +
    Number(maxPriceEur > 0) +
    Number(minDiscountPct > 0) +
    Number(onlyRelevantToKitchen) +
    activeExclusions.excludedGroups.length +
    activeExclusions.excludedKeywords.length;

  const subTabCounts = useMemo(() => {
    let cooking = 0;
    let snacks = 0;
    let nonfood = 0;
    for (const o of offers) {
      if (!showExcludedTemporarily && excludedOfferSet.has(o.id)) continue;
      if (o.offerCategory === 'Kochen') cooking += 1;
      else if (o.offerCategory === 'Snacks & Getränke') snacks += 1;
      else nonfood += 1;
    }
    return { cooking, snacks, nonfood };
  }, [offers, showExcludedTemporarily, excludedOfferSet]);

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const list = offers.filter((o) => {
      if (!showExcludedTemporarily && excludedOfferSet.has(o.id)) return false;
      if (activeSubTab === 'cooking' && o.offerCategory !== 'Kochen') return false;
      if (activeSubTab === 'snacks' && o.offerCategory !== 'Snacks & Getränke') return false;
      if (activeSubTab === 'nonfood' && !isNonFoodOfferCategory(o.offerCategory)) return false;
      if (activeSubTab === 'all') {
        if (!includeSnacks && o.offerCategory === 'Snacks & Getränke' && catFilter !== 'Snacks & Getränke') {
          return false;
        }
        if (!includeNonFood && isNonFoodOfferCategory(o.offerCategory) && catFilter !== o.offerCategory) {
          return false;
        }
      }
      if (storeFilter !== 'Alle' && !storeMatches(o.store, storeFilter)) return false;
      if (catFilter !== 'Alle' && o.offerCategory !== catFilter) return false;
      if (maxPriceEur > 0 && o.price > maxPriceEur) return false;
      const metrics = offerMetricsById.get(o.id);
      const disc = metrics?.discountPct ?? 0;
      if (onlyDiscount && disc <= 0) return false;
      if (minDiscountPct > 0 && disc < minDiscountPct) return false;
      if (onlyWithBasePrice && !o.basePrice && !metrics?.unitPrice) {
        return false;
      }
      if (onlyActive && o.validUntil && o.validUntil < todayIso) return false;
      if (hideAppOffers && resolveOfferAppRequirement(o)?.requiresApp) return false;
      if (onlyRelevantToKitchen && kitchenNeedTokens.length > 0) {
        const prodLow = o.product.toLowerCase();
        if (!kitchenNeedTokens.some((tok) => prodLow.includes(tok))) return false;
      }
      if (q && !(metrics?.searchHay.includes(q))) {
        return false;
      }
      return true;
    });

    const factor = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case 'unit_price': {
          const ua = offerMetricsById.get(a.id)?.unitPrice?.value;
          const ub = offerMetricsById.get(b.id)?.unitPrice?.value;
          if (ua === undefined && ub === undefined) cmp = 0;
          else if (ua === undefined) return 1;
          else if (ub === undefined) return -1;
          else cmp = ua - ub;
          break;
        }
        case 'discount': {
          const da = offerMetricsById.get(a.id)?.discountPct ?? 0;
          const db = offerMetricsById.get(b.id)?.discountPct ?? 0;
          cmp = da - db;
          break;
        }
        case 'category':
          cmp = OFFER_CATEGORIES.indexOf(a.offerCategory) - OFFER_CATEGORIES.indexOf(b.offerCategory);
          break;
        case 'store':
          cmp = a.store.localeCompare(b.store, 'de');
          break;
        case 'name':
          cmp = a.product.localeCompare(b.product, 'de');
          break;
        case 'size': {
          const sa = offerMetricsById.get(a.id)?.comparableSize ?? 0;
          const sb = offerMetricsById.get(b.id)?.comparableSize ?? 0;
          if (sa <= 0 && sb <= 0) cmp = 0;
          else if (sa <= 0) return 1;
          else if (sb <= 0) return -1;
          else cmp = sa - sb;
          break;
        }
        case 'valid_until': {
          const va = a.validUntil || '9999-12-31';
          const vb = b.validUntil || '9999-12-31';
          cmp = va.localeCompare(vb);
          break;
        }
        case 'price':
        default:
          cmp = a.price - b.price;
          break;
      }
      return cmp * factor || a.price - b.price || a.product.localeCompare(b.product, 'de');
    });
  }, [
    offers,
    offerMetricsById,
    excludedOfferSet,
    activeSubTab,
    storeFilter,
    catFilter,
    includeSnacks,
    includeNonFood,
    onlyDiscount,
    onlyWithBasePrice,
    onlyActive,
    hideAppOffers,
    maxPriceEur,
    minDiscountPct,
    onlyRelevantToKitchen,
    kitchenNeedTokens,
    showExcludedTemporarily,
    todayIso,
    deferredSearch,
    sortBy,
    sortDir,
  ]);

  const groupedOffers = useMemo(() => {
    const favoriteStores = Object.values(storePlaces)
      .filter((p) => p.isFavorite)
      .map((p) => p.store);
    return groupOffersAcrossMarkets(filtered, { favoriteStores });
  }, [filtered, storePlaces]);

  const bestUnitPriceIds = useMemo(() => {
    const groups = new Map<string, Array<{ id: string; value: number }>>();
    for (const o of filtered) {
      const metrics = offerMetricsById.get(o.id);
      const norm = metrics?.unitPrice;
      const baseKey = metrics?.comparableKey;
      if (!norm || !baseKey) continue;
      const key = `${baseKey}::${norm.kind}`;
      const bucket = groups.get(key) ?? [];
      bucket.push({ id: o.id, value: norm.value });
      groups.set(key, bucket);
    }
    const winners = new Set<string>();
    for (const bucket of groups.values()) {
      if (bucket.length < 2) continue;
      const minVal = Math.min(...bucket.map((b) => b.value));
      const maxVal = Math.max(...bucket.map((b) => b.value));
      if (maxVal - minVal < 0.01) continue;
      for (const b of bucket) {
        if (b.value <= minVal + 0.005) winners.add(b.id);
      }
    }
    return winners;
  }, [filtered, offerMetricsById]);

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const clean = product.trim();
    const parsedPrice = parseGermanFloat(price, 0);
    if (!clean || parsedPrice <= 0) return;
    const rounded = Math.round(parsedPrice * 100) / 100;
    const parsedOrig = parseGermanFloat(originalPrice, 0);
    const cleanOrig = parsedOrig > rounded ? Math.round(parsedOrig * 100) / 100 : undefined;
    const cleanUnit = unit.trim();
    const computedBase = computeNormalizedUnitPrice(rounded, cleanUnit, clean)?.label ?? '';
    const cleanSaleLabel = saleLabel.trim() || undefined;
    const cleanNote = note.trim() || undefined;
    const appReq = resolveOfferAppRequirement({
      store: effectiveManualStore,
      product: clean,
      saleLabel: cleanSaleLabel,
      note: cleanNote,
    });
    onAddManualOffer({
      store: effectiveManualStore,
      product: clean,
      price: rounded,
      originalPrice: cleanOrig,
      unit: cleanUnit,
      basePrice: computedBase,
      validUntil: validUntil.trim() || todayIso,
      saleLabel: cleanSaleLabel,
      note: cleanNote,
      ...(appReq
        ? {
            requiresApp: true,
            appProgram: appReq.appProgram,
            ...(appReq.nonAppPrice !== undefined && appReq.nonAppPrice > rounded
              ? { nonAppPrice: appReq.nonAppPrice }
              : {}),
          }
        : {}),
      offerCategory: manualCategory === 'auto' ? deriveOfferCategory(clean, '', cleanUnit) : manualCategory,
      weekKey: offers[0]?.weekKey || getIsoWeekKeyForDate(todayIso),
      iconKey: resolveIngredientIconKey(clean),
    });
    setProduct('');
    setPrice('');
    setUnit('');
    setOriginalPrice('');
    setSaleLabel('');
    setNote('');
    setManualCategory('auto');
    setAddedHint(`Angebot „${clean}“ (${effectiveManualStore}) gemerkt.`);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
            Angebote · {offers[0]?.weekKey || getIsoWeekKeyForDate(todayIso)}
          </h1>
          <p className="mt-1 text-sm text-[#CFC1CB] tabular-nums">
            {locationHint} · {filtered.length} von {offers.length} Angeboten
            {excludedByRulesCount > 0 && !showExcludedTemporarily && (
              <span className="ml-1.5 text-xs text-[#A896A3]">
                · {excludedByRulesCount} durch Ausschlüsse verborgen
              </span>
            )}
            {lastFetchReport?.fetchedAt && (
              <span className="ml-1.5 text-xs text-[#A896A3]">
                · Stand{' '}
                {new Date(lastFetchReport.fetchedAt).toLocaleTimeString('de-DE', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            )}
            {filtered.length < offers.length && (
              <button
                type="button"
                onClick={() => {
                  setActiveSubTab('all');
                  setStoreFilter('Alle');
                  setCatFilter('Alle');
                  setSearch('');
                  setOnlyDiscount(false);
                  setOnlyWithBasePrice(false);
                  setOnlyActive(false);
                  setMaxPriceEur(0);
                  setMinDiscountPct(0);
                  setOnlyRelevantToKitchen(false);
                  if (excludedByRulesCount > 0) setShowExcludedTemporarily(true);
                  if (!includeSnacks) onToggleIncludeSnacks(true);
                  if (!includeNonFood) onToggleIncludeNonFood(true);
                }}
                className="ml-2 text-xs text-[#DE6B9C] hover:underline cursor-pointer"
              >
                Alle {offers.length} anzeigen
              </button>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {goAsiaSaleCount > 0 && !storeMatches(storeFilter, 'Go Asia') && (
            <button
              type="button"
              onClick={() => {
                setStoreFilter('Go Asia');
                setStore('Go Asia');
                setSortBy('discount');
                setSortDir('desc');
              }}
              className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#6D214F]/35 border border-[#C94B82]/55 hover:bg-[#6D214F]/55 text-xs font-medium text-[#F5EFF3] tabular-nums"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#DE6B9C]" />
              Go Asia Sale ({goAsiaSaleCount})
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            className={`h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium transition-colors ${
              showFilters || activeExtraFilterCount > 0
                ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                : 'bg-[#1D1620] border-[#F5EFF3]/10 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3]'
            }`}
          >
            <Filter className="w-3.5 h-3.5 text-[#DE6B9C]" />
            Filter{activeExtraFilterCount > 0 ? ` (${activeExtraFilterCount})` : ''}
          </button>
          {onChangeDisplay && (
            <DisplayOptionsMenu section="offers" display={display} onChangeDisplay={onChangeDisplay} />
          )}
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
              {enriching ? 'Lade Bilder …' : 'Bilder laden'}
            </button>
          )}
          {onFetchWeeklyOffers && (
            <button
              type="button"
              disabled={fetching}
              onClick={() => void handleRunOfferFetch(storeFilter)}
              className="h-9 px-3.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3]"
            >
              {fetching ? 'Lade Angebote …' : storeFilter === 'Alle' ? 'Alle abrufen' : `${storeFilter} abrufen`}
            </button>
          )}
          {fetching && (
            <button
              type="button"
              onClick={() => fetchAbortRef.current?.abort()}
              className="h-9 px-3 rounded-lg bg-[#2A1E2E] hover:bg-[#3A283F] border border-[#F5EFF3]/15 text-xs font-medium text-[#F5EFF3] cursor-pointer"
            >
              Abbrechen
            </button>
          )}
        </div>
      </div>

      {(fetching || addedHintTone === 'warn') && addedHint && (
        <div
          role="status"
          className={`rounded-lg bg-[#1D1620] px-3 py-2 flex items-center justify-between gap-2 text-xs ${
            addedHintTone === 'warn' && !fetching
              ? 'border border-[#E4B45C]/45 text-[#E4B45C]'
              : 'border border-[#C94B82]/35 text-[#F5EFF3]'
          }`}
        >
          <span className="truncate">{addedHint}</span>
          {!fetching && (
            <button
              type="button"
              onClick={() => {
                setAddedHint('');
                setAddedHintTone('ok');
              }}
              aria-label="Hinweis schließen"
              className="text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      <SubTabBar<OffersSubTab>
        ariaLabel="Angebote Unterbereiche"
        active={activeSubTab}
        onChange={(next) => {
          setActiveSubTab(next);
          if (next === 'cooking') setCatFilter('Kochen');
          else if (next === 'snacks') setCatFilter('Snacks & Getränke');
          else if (next === 'all') setCatFilter('Alle');
          else if (next === 'nonfood' && (catFilter === 'Kochen' || catFilter === 'Snacks & Getränke')) {
            setCatFilter('Alle');
          }
        }}
        items={[
          {
            key: 'all',
            label: 'Alle Angebote',
            icon: <Tag className="w-3.5 h-3.5" />,
            badge: subTabCounts.cooking + subTabCounts.snacks + subTabCounts.nonfood,
          },
          {
            key: 'cooking',
            label: 'Kochen & Frische',
            icon: <Utensils className="w-3.5 h-3.5" />,
            badge: subTabCounts.cooking,
          },
          {
            key: 'snacks',
            label: 'Snacks & Getränke',
            icon: <Coffee className="w-3.5 h-3.5" />,
            badge: subTabCounts.snacks,
          },
          {
            key: 'nonfood',
            label: 'Non-Food & Haushalt',
            icon: <Package className="w-3.5 h-3.5" />,
            badge: subTabCounts.nonfood,
          },
          {
            key: 'sources',
            label: 'Märkte & Abruf',
            icon: <Store className="w-3.5 h-3.5" />,
            badge: storeOptions.length,
          },
        ]}
      />

      {/* Collapsible Filter & Exclusions Panel */}
      {showFilters && activeSubTab !== 'sources' && (
        <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3.5 text-xs text-[#CFC1CB]">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSnacks}
                onChange={(e) => onToggleIncludeSnacks(e.target.checked)}
                className="accent-[#C94B82]"
              />
              Snacks &amp; Getränke
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeNonFood}
                onChange={(e) => onToggleIncludeNonFood(e.target.checked)}
                className="accent-[#C94B82]"
              />
              Non-Food &amp; Haushalt
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyDiscount}
                onChange={(e) => setOnlyDiscount(e.target.checked)}
                className="accent-[#C94B82]"
              />
              Nur mit Rabatt
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyWithBasePrice}
                onChange={(e) => setOnlyWithBasePrice(e.target.checked)}
                className="accent-[#C94B82]"
              />
              Nur mit Grundpreis
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyActive}
                onChange={(e) => setOnlyActive(e.target.checked)}
                className="accent-[#C94B82]"
              />
              Nur noch aktiv (ab {todayIso})
            </label>
            {kitchenNeedTokens.length > 0 && (
              <label className="inline-flex items-center gap-2 cursor-pointer text-[#6EC494]">
                <input
                  type="checkbox"
                  checked={onlyRelevantToKitchen}
                  onChange={(e) => setOnlyRelevantToKitchen(e.target.checked)}
                  className="accent-[#6EC494]"
                />
                Passend zu Liste / knappem Vorrat
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#F5EFF3]/[0.07]">
            <label className="inline-flex items-center gap-1.5">
              <span className="text-[11px] text-[#A896A3]">Max. Preis:</span>
              <select
                value={maxPriceEur}
                onChange={(e) => setMaxPriceEur(Number(e.target.value))}
                className="h-7 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              >
                <option value={0}>Alle Preise</option>
                <option value={1.5}>bis 1,50 €</option>
                <option value={2.5}>bis 2,50 €</option>
                <option value={5}>bis 5,00 €</option>
                <option value={10}>bis 10,00 €</option>
              </select>
            </label>
            <label className="inline-flex items-center gap-1.5">
              <span className="text-[11px] text-[#A896A3]">Mindest-Rabatt:</span>
              <select
                value={minDiscountPct}
                onChange={(e) => setMinDiscountPct(Number(e.target.value))}
                className="h-7 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              >
                <option value={0}>Alle</option>
                <option value={15}>ab −15 %</option>
                <option value={25}>ab −25 %</option>
                <option value={35}>ab −35 %</option>
              </select>
            </label>
            {onChangePhotoMode && (
              <div className="flex items-center gap-1.5 ml-auto">
                <span className="text-[11px] text-[#A896A3]">Bilder:</span>
                <select
                  aria-label="Produktbilder-Modus"
                  value={photoMode}
                  onChange={(e) => onChangePhotoMode(e.target.value as PhotoMode)}
                  className="h-7 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                >
                  <option value="all">Echte + passende Studiofotos</option>
                  <option value="real_only">Nur echte Produktfotos</option>
                  <option value="icons_only">Nur Symbole</option>
                </select>
              </div>
            )}
          </div>

          <div className="pt-2.5 border-t border-[#F5EFF3]/[0.07] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-[#F5EFF3]">
                  Unerwünschte Produktgruppen dauerhaft ausblenden
                </p>
                <p className="text-[11px] text-[#A896A3]">
                  Gilt automatisch nach jedem Abruf — z. B. Tiernahrung, Babybedarf, Alkohol oder Non-Food-Gruppen.
                </p>
              </div>
              {excludedByRulesCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowExcludedTemporarily((v) => !v)}
                  className="h-7 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-[11px] text-[#CFC1CB] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {showExcludedTemporarily ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  {showExcludedTemporarily
                    ? 'Ausgeblendete wieder verbergen'
                    : `${excludedByRulesCount} ausgeblendete kurz zeigen`}
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {OFFER_EXCLUSION_PRESETS.map((preset) => {
                const active = activeExclusions.excludedGroups.includes(preset.key);
                return (
                  <button
                    key={preset.key}
                    type="button"
                    title={preset.examples}
                    aria-pressed={active}
                    onClick={() => {
                      const nextGroups: OfferExclusionGroupKey[] = active
                        ? activeExclusions.excludedGroups.filter((k) => k !== preset.key)
                        : [...activeExclusions.excludedGroups, preset.key];
                      setOfferExclusions({ ...activeExclusions, excludedGroups: nextGroups });
                    }}
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                        : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                    }`}
                  >
                    {active ? '✓ ' : '− '}
                    {preset.shortLabel}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = excludeKeywordDraft.trim();
                  if (clean.length < 2) return;
                  if (
                    !activeExclusions.excludedKeywords.some(
                      (k) => k.toLowerCase() === clean.toLowerCase()
                    )
                  ) {
                    setOfferExclusions({
                      ...activeExclusions,
                      excludedKeywords: [...activeExclusions.excludedKeywords, clean],
                    });
                  }
                  setExcludeKeywordDraft('');
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={excludeKeywordDraft}
                  onChange={(e) => setExcludeKeywordDraft(e.target.value)}
                  placeholder="Eigenes Ausschluss-Wort (z. B. Katzenfutter, Energy) …"
                  className="h-7 w-64 sm:w-72 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] placeholder:text-[#A896A3]"
                />
                <button
                  type="submit"
                  className="h-7 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-[11px] font-medium text-[#F5EFF3] cursor-pointer"
                >
                  + Ausschließen
                </button>
              </form>
              {activeExclusions.excludedKeywords.map((kw) => (
                <button
                  key={kw}
                  type="button"
                  onClick={() =>
                    setOfferExclusions({
                      ...activeExclusions,
                      excludedKeywords: activeExclusions.excludedKeywords.filter((k) => k !== kw),
                    })
                  }
                  className="h-6 px-2 rounded bg-[#6D214F]/40 border border-[#C94B82]/50 text-[11px] text-[#F5EFF3] inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>− {kw}</span>
                  <X className="w-3 h-3" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {(activeSubTab === 'sources' || showFetchReport) &&
        lastFetchReport?.storeReports &&
        lastFetchReport.storeReports.length > 0 && (
          <div className="rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[#CFC1CB] tabular-nums">
                <ClipboardList className="w-3.5 h-3.5 text-[#DE6B9C]" />
                Letzter Abruf ({lastFetchReport.week_key}):{' '}
                <strong className="text-[#F5EFF3]">{lastFetchReport.total}</strong> Angebote über{' '}
                {lastFetchReport.storeReports.length} Märkte
                {typeof lastFetchReport.cached_images === 'number'
                  ? ` · ${lastFetchReport.cached_images} echte Bilder geladen`
                  : ''}
              </span>
              <button
                type="button"
                onClick={() => setShowFetchReport((v) => !v)}
                className="text-[#DE6B9C] hover:underline cursor-pointer"
              >
                {showFetchReport ? 'Details ausblenden' : 'Pro-Markt-Bericht'}
              </button>
            </div>
            {showFetchReport && (
              <div className="mt-2.5 overflow-x-auto">
                <table className="w-full text-left border-collapse tabular-nums">
                  <thead>
                    <tr className="border-b border-[#F5EFF3]/10 text-[11px] text-[#A896A3]">
                      <th className="py-1 pr-3 font-medium">Markt</th>
                      <th className="py-1 pr-3 font-medium">Status</th>
                      <th className="py-1 pr-3 font-medium">Gespeichert</th>
                      <th className="py-1 pr-3 font-medium">Quellen</th>
                      <th className="py-1 pr-3 font-medium">Seiten</th>
                      <th className="py-1 pr-3 font-medium">Bilder</th>
                      <th className="py-1 font-medium">Hinweis</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F5EFF3]/[0.06] text-[11px]">
                    {lastFetchReport.storeReports.map((rep) => {
                      const effStatus: OfferSourceStatus =
                        rep.status ?? (rep.savedCount > 0 ? 'ok' : rep.error ? 'unreachable' : 'no_offers');
                      const badge = getOfferSourceStatusBadge(effStatus);
                      return (
                        <tr key={rep.store}>
                          <td className="py-1.5 pr-3 font-medium text-[#F5EFF3]">{rep.store}</td>
                          <td className="py-1.5 pr-3 whitespace-nowrap">
                            <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-medium ${badge.className}`}>
                              {badge.label}
                            </span>
                          </td>
                          <td className="py-1.5 pr-3 text-[#CFC1CB]">
                            {rep.savedCount}
                            {rep.rawCount > rep.savedCount ? ` / ${rep.rawCount}` : ''}
                          </td>
                          <td className="py-1.5 pr-3 text-[#A896A3]">
                            {rep.sourcesUsed.length > 0 ? rep.sourcesUsed.join(', ') : '—'}
                          </td>
                          <td className="py-1.5 pr-3 text-[#A896A3]">{rep.pagesFetched || '—'}</td>
                          <td className="py-1.5 pr-3 text-[#A896A3]">{rep.imagesCached}</td>
                          <td className={`py-1.5 ${effStatus === 'ok' ? 'text-[#CFC1CB]' : 'text-[#E4B45C]'}`}>
                            {rep.error || rep.note || 'Vollständig'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

      {activeSubTab === 'sources' && (
      <div className="space-y-4">

      {/* Store Filter Bar */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-[#1D1620] p-1 border border-[#F5EFF3]/10">
            <button
              type="button"
              onClick={() => setStoreFilter('Alle')}
              aria-pressed={storeFilter === 'Alle'}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                storeFilter === 'Alle' ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
              }`}
            >
              Alle
            </button>
            {storeOptions.map((s) => {
              const count = visibleStoreCounts.get(s) ?? 0;
              const totalCount = totalStoreCounts.get(s) ?? 0;
              const customCfg = customStores.find((cs) => storeMatches(cs.name, s));
              const emptyMeta = getStoreEmptyBadgeMeta(s, totalCount, count, lastFetchReport, customCfg);
              const tagClass =
                emptyMeta?.tone === 'error'
                  ? 'bg-[#E66A6A]/18 text-[#F5B5B5] border-[#E66A6A]/40'
                  : emptyMeta?.tone === 'warn'
                    ? 'bg-[#E4B45C]/18 text-[#E4B45C] border-[#E4B45C]/40'
                    : 'bg-[#F5EFF3]/10 text-[#A896A3] border-[#F5EFF3]/15';
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStoreFilter(s)}
                  aria-pressed={storeFilter === s}
                  title={emptyMeta?.explanation}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors tabular-nums inline-flex items-center gap-1.5 ${
                    storeFilter === s ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  <span>{s}</span>
                  {count > 0 ? (
                    <span className="text-[10px] opacity-75">({count})</span>
                  ) : (
                    emptyMeta && (
                      <span className={`rounded border px-1 py-0.5 text-[9px] font-semibold leading-tight ${tagClass}`}>
                        {emptyMeta.tag}
                      </span>
                    )
                  )}
                </button>
              );
            })}
          </div>
          {extraCatalogStores.length > 0 && (
            <button
              type="button"
              onClick={() => setShowAllStores((v) => !v)}
              aria-expanded={showAllStores}
              className="h-8 px-2.5 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 hover:border-[#C94B82]/50 text-xs text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
            >
              {showAllStores ? 'Weniger Märkte' : `+ Alle Märkte (${extraCatalogStores.length})`}
            </button>
          )}
          {onAddCustomStore && (
            <button
              type="button"
              onClick={() => setShowCustomStoreForm((v) => !v)}
              aria-expanded={showCustomStoreForm}
              className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 hover:border-[#C94B82]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-[#DE6B9C]" />
              Markt / URL anlegen
            </button>
          )}
        </div>
        {showCustomStoreForm && onAddCustomStore && (
          <div className="rounded-xl bg-[#18121B] border border-[#C94B82]/30 p-3.5 space-y-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-[#F5EFF3]">Eigenen oder lokalen Markt hinzufügen</p>
                  <span className="rounded border border-[#F5EFF3]/15 bg-[#241B28] px-1.5 py-0.5 text-[10px] text-[#CFC1CB] tabular-nums">
                    {customStores.length} / {MAX_CUSTOM_STORES_UI} eigene Märkte
                  </span>
                </div>
                <p className="text-[11px] text-[#A896A3] mt-0.5">
                  Optional eine öffentliche Angebots-/Feed-URL (JSON-Feed, JSON-LD, Microdata) oder Suchbegriff angeben. Lädt ein lokaler Shop nur per JS/PDF oder blockiert Bots, kannst du ihn trotzdem speichern und Angebote manuell oder per Scan ergänzen.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCustomStoreForm(false)}
                aria-label="Formular schließen"
                className="text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const name = customName.trim();
                if (name.length < 2) {
                  setCustomStoreError('Bitte einen Marktnamen (mind. 2 Zeichen) eingeben.');
                  return;
                }
                const exists = customStores.some((c) => c.name.trim().toLowerCase() === name.toLowerCase());
                if (!exists && customStores.length >= MAX_CUSTOM_STORES_UI) {
                  setCustomStoreError(`Maximal ${MAX_CUSTOM_STORES_UI} eigene Märkte erlaubt — bitte zuerst einen entfernen.`);
                  return;
                }
                setSavingCustomStore(true);
                setCustomStoreError('');
                try {
                  const matchingProbe =
                    customProbeResult && customProbeResult.store.toLowerCase() === name.toLowerCase()
                      ? customProbeResult
                      : null;
                  await onAddCustomStore({
                    name,
                    flyerUrl: customUrl.trim(),
                    searchQuery: customQuery.trim(),
                    lastProbeStatus: matchingProbe?.status,
                    lastProbeNote: matchingProbe?.message,
                  });
                  setStoreFilter(name);
                  setStore(name);
                  setCustomName('');
                  setCustomUrl('');
                  setCustomQuery('');
                  setCustomProbeResult(null);
                  setAddedHint(`Markt „${name}“ gespeichert und aktiviert.`);
                } catch (err) {
                  setCustomStoreError(err instanceof Error ? err.message : 'Markt konnte nicht gespeichert werden.');
                } finally {
                  setSavingCustomStore(false);
                }
              }}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2"
            >
              <input
                type="text"
                value={customName}
                onChange={(e) => {
                  setCustomName(e.target.value);
                  setCustomProbeResult(null);
                }}
                placeholder="Name, z. B. Bioladen Müller"
                className="sm:col-span-3 h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
              <input
                type="url"
                value={customUrl}
                onChange={(e) => {
                  setCustomUrl(e.target.value);
                  setCustomProbeResult(null);
                }}
                placeholder="Optionale Angebots-URL (https://…)"
                className="sm:col-span-4 h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
              <input
                type="text"
                value={customQuery}
                onChange={(e) => {
                  setCustomQuery(e.target.value);
                  setCustomProbeResult(null);
                }}
                placeholder="Suchbegriff (optional)"
                className="sm:col-span-2 h-8 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
              {onProbeCustomStore && (
                <button
                  type="button"
                  disabled={probingCustomStore || customName.trim().length < 2}
                  onClick={async () => {
                    const name = customName.trim();
                    if (name.length < 2) {
                      setCustomStoreError('Bitte zuerst einen Marktnamen eingeben.');
                      return;
                    }
                    setProbingCustomStore(true);
                    setCustomStoreError('');
                    try {
                      const res = await onProbeCustomStore({
                        store: name,
                        flyerUrl: customUrl.trim(),
                        searchQuery: customQuery.trim(),
                      });
                      setCustomProbeResult(res);
                    } catch (err) {
                      setCustomStoreError(err instanceof Error ? err.message : 'Quellenprüfung fehlgeschlagen.');
                    } finally {
                      setProbingCustomStore(false);
                    }
                  }}
                  className="sm:col-span-2 h-8 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/55 disabled:opacity-50 text-xs font-medium text-[#F5EFF3] cursor-pointer"
                >
                  {probingCustomStore ? 'Prüfe …' : 'Quelle prüfen'}
                </button>
              )}
              <button
                type="submit"
                disabled={savingCustomStore}
                className={`${onProbeCustomStore ? 'sm:col-span-1' : 'sm:col-span-3'} h-8 px-3 rounded-md bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3] cursor-pointer`}
              >
                {savingCustomStore ? '…' : 'Speichern'}
              </button>
            </form>
            {customProbeResult && (
              <div className="border-t border-[#F5EFF3]/10 pt-2.5 space-y-1.5 text-[11px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${getOfferSourceStatusBadge(customProbeResult.status).className}`}
                  >
                    {getOfferSourceStatusBadge(customProbeResult.status).label}
                  </span>
                  <span className="text-[#F5EFF3]">{customProbeResult.message}</span>
                </div>
                {customProbeResult.sampleOffers.length > 0 && (
                  <p className="text-[#A896A3]">
                    Beispiele:{' '}
                    {customProbeResult.sampleOffers
                      .slice(0, 3)
                      .map((o) => `${o.product} (${formatEur(o.price)})`)
                      .join(' · ')}
                  </p>
                )}
              </div>
            )}
            {customStoreError && <p className="text-[11px] text-[#E66A6A]">{customStoreError}</p>}
            {customStores.length > 0 && (
              <ul className="divide-y divide-[#F5EFF3]/[0.07] border-t border-[#F5EFF3]/10 pt-2">
                {customStores.map((cs) => {
                  const statusBadge = cs.lastProbeStatus ? getOfferSourceStatusBadge(cs.lastProbeStatus) : null;
                  return (
                    <li key={cs.id} className="py-1.5 flex items-center justify-between gap-2 text-[11px]">
                      <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-medium text-[#F5EFF3]">{cs.name}</span>
                        {statusBadge && (
                          <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] ${statusBadge.className}`}>
                            {statusBadge.label}
                          </span>
                        )}
                        {cs.flyerUrl && <span className="text-[#A896A3] truncate max-w-[260px]">{cs.flyerUrl}</span>}
                        {cs.searchQuery && <span className="text-[#CFC1CB]">· Suche: {cs.searchQuery}</span>}
                        {cs.lastProbeNote && !cs.flyerUrl && (
                          <span className="text-[#A896A3] truncate max-w-[320px]">{cs.lastProbeNote}</span>
                        )}
                      </div>
                      {onDeleteCustomStore && (
                        <button
                          type="button"
                          onClick={() => void onDeleteCustomStore(cs.id, cs.name)}
                          aria-label={`${cs.name} entfernen`}
                          className="text-[#A896A3] hover:text-[#E66A6A] p-1 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
        {showAllStores && extraCatalogStores.length > 0 && (
          <div className="space-y-2 rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-2.5">
            <div className="flex flex-wrap gap-1.5">
              {extraCatalogStores.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setStoreFilter(s);
                    setStore(s);
                  }}
                  aria-pressed={storeFilter === s}
                  className={`px-2.5 py-1 text-xs rounded-md border transition-colors cursor-pointer ${
                    storeFilter === s
                      ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                      : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
            {onFetchWeeklyOffers && (
              <div className="flex items-center justify-between gap-2 border-t border-[#F5EFF3]/[0.07] pt-2 text-[11px] text-[#A896A3]">
                <span>Alle {allSelectableStores.length} Katalog- &amp; eigenen Märkte komplett aktualisieren (kann einige Minuten dauern).</span>
                <button
                  type="button"
                  disabled={fetching}
                  onClick={async () => {
                    const ctrl = new AbortController();
                    fetchAbortRef.current = ctrl;
                    setFetching(true);
                    setAddedHintTone('ok');
                    setAddedHint(`Lade Angebote für alle ${allSelectableStores.length} Märkte in Paketen …`);
                    try {
                      const report = await onFetchWeeklyOffers('Alle', {
                        fetchAllCatalog: true,
                        allStoreNames: allSelectableStores,
                        onProgress: (msg) => setAddedHint(msg),
                        signal: ctrl.signal,
                      });
                      setShowFetchReport(true);
                      if (report) {
                        const errCount = report.errors?.length ?? 0;
                        setAddedHintTone(report.total > 0 && errCount === 0 ? 'ok' : 'warn');
                        setAddedHint(
                          `Komplett-Abruf abgeschlossen: ${report.total} Angebote geladen${
                            errCount > 0 ? ` (${errCount} Hinweise im Abrufbericht)` : ''
                          }.`
                        );
                      } else {
                        setAddedHintTone('ok');
                        setAddedHint('Komplett-Abruf abgeschlossen.');
                      }
                    } catch (err) {
                      setAddedHintTone('warn');
                      setAddedHint(err instanceof Error ? err.message : 'Komplett-Abruf fehlgeschlagen.');
                    } finally {
                      if (fetchAbortRef.current === ctrl) {
                        fetchAbortRef.current = null;
                      }
                      setFetching(false);
                    }
                  }}
                  className="h-7 px-2.5 shrink-0 rounded-md bg-[#241B28] border border-[#C94B82]/45 hover:bg-[#6D214F] text-[#F5EFF3] font-medium disabled:opacity-60 cursor-pointer"
                >
                  Alle Katalog-Märkte abrufen
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      </div>
      )}

      {activeSubTab !== 'sources' && (
      <div className="space-y-4">
      {/* Compact Store Strip for fast deal filtering */}
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-[#1D1620] p-1 border border-[#F5EFF3]/10">
          <button
            type="button"
            onClick={() => setStoreFilter('Alle')}
            aria-pressed={storeFilter === 'Alle'}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
              storeFilter === 'Alle' ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
            }`}
          >
            Alle Märkte
          </button>
          {storeOptions.map((s) => {
            const count = visibleStoreCounts.get(s) ?? 0;
            const totalCount = totalStoreCounts.get(s) ?? 0;
            const customCfg = customStores.find((cs) => storeMatches(cs.name, s));
            const place = getStorePlaceMeta(s, storePlaces);
            const emptyMeta = getStoreEmptyBadgeMeta(s, totalCount, count, lastFetchReport, customCfg);
            const tagClass =
              emptyMeta?.tone === 'error'
                ? 'bg-[#E66A6A]/18 text-[#F5B5B5] border-[#E66A6A]/40'
                : emptyMeta?.tone === 'warn'
                  ? 'bg-[#E4B45C]/18 text-[#E4B45C] border-[#E4B45C]/40'
                  : 'bg-[#F5EFF3]/10 text-[#A896A3] border-[#F5EFF3]/15';
            return (
              <button
                key={s}
                type="button"
                onClick={() => setStoreFilter(s)}
                aria-pressed={storeFilter === s}
                title={
                  emptyMeta?.explanation ??
                  `${s}: ${place.distanceKm !== undefined ? `${place.distanceIsStale ? '~' : ''}${place.distanceKm} km` : 'Distanz offen'}`
                }
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors tabular-nums inline-flex items-center gap-1.5 ${
                  storeFilter === s ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                }`}
              >
                {place.isFavorite && <Star className="w-3 h-3 text-[#E4B45C] fill-[#E4B45C]" />}
                <span>{s}</span>
                {place.distanceKm !== undefined && (
                  <span className={`text-[10px] ${place.distanceIsStale ? 'text-[#E4B45C]' : 'opacity-75'}`}>
                    {place.distanceIsStale ? `~${place.distanceKm}km` : `${place.distanceKm}km`}
                  </span>
                )}
                {count > 0 ? (
                  <span className="text-[10px] opacity-75">({count})</span>
                ) : (
                  emptyMeta && (
                    <span className={`rounded border px-1 py-0.5 text-[9px] font-semibold leading-tight ${tagClass}`}>
                      {emptyMeta.tag}
                    </span>
                  )
                )}
              </button>
            );
          })}
        </div>
        {storeFilter !== 'Alle' && onUpdateStorePlace && (
          (() => {
            const activePlace = getStorePlaceMeta(storeFilter, storePlaces);
            return (
              <button
                type="button"
                onClick={() => onUpdateStorePlace(storeFilter, { isFavorite: !activePlace.isFavorite })}
                className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                  activePlace.isFavorite
                    ? 'bg-[#E4B45C]/15 border-[#E4B45C]/45 text-[#E4B45C]'
                    : 'bg-[#1D1620] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                }`}
              >
                <Star className={`w-3 h-3 ${activePlace.isFavorite ? 'fill-[#E4B45C]' : ''}`} />
                {activePlace.isFavorite ? 'Lieblingsmarkt' : 'Als Favorit markieren'}
              </button>
            );
          })()
        )}
      </div>

      {/* Search, Category & Sort */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
        <div className="sm:col-span-4 relative">
          <Search className="w-4 h-4 text-[#A896A3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="offer-search" className="sr-only">
            Angebote durchsuchen
          </label>
          <input
            id="offer-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Produkt, Markt oder Aktion suchen …"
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
            onChange={(e) => {
              const next = e.target.value as 'Alle' | OfferCategory;
              setCatFilter(next);
              if (next === 'Kochen') setActiveSubTab('cooking');
              else if (next === 'Snacks & Getränke') setActiveSubTab('snacks');
              else if (next !== 'Alle' && isNonFoodOfferCategory(next)) setActiveSubTab('nonfood');
              else if (next === 'Alle' && activeSubTab !== 'nonfood') setActiveSubTab('all');
            }}
            className="w-full h-9 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 px-2.5 text-xs text-[#F5EFF3]"
          >
            <option value="Alle">Alle Kategorien</option>
            {OFFER_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-3">
          <SortControl
            id="offer-sort"
            label="Angebote sortieren"
            options={SORT_OPTIONS}
            value={sortBy}
            direction={sortDir}
            onChangeValue={(next) => {
              setSortBy(next);
              setSortDir(DEFAULT_SORT_DIR[next]);
            }}
            onToggleDirection={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
            className="w-full"
          />
        </div>
        <div className="sm:col-span-2 flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => setShowManualAddForm((v) => !v)}
            aria-expanded={showManualAddForm}
            className={`h-9 px-2.5 inline-flex items-center justify-center gap-1 rounded-lg border text-xs font-medium shrink-0 cursor-pointer ${
              showManualAddForm
                ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                : 'bg-[#1D1620] border-[#F5EFF3]/10 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3]'
            }`}
          >
            <Plus className="w-3.5 h-3.5 text-[#DE6B9C]" />
            Eigenes
          </button>
          {filtered.length > 0 && (
            <button
              type="button"
              onClick={() => onClearOffers(storeFilter)}
              className="flex-1 h-9 px-2.5 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 hover:border-[#E66A6A]/50 text-xs text-[#A896A3] hover:text-[#E66A6A] truncate"
            >
              {storeFilter === 'Alle' ? 'Leeren' : `${storeFilter} leeren`}
            </button>
          )}
        </div>
      </div>

      {/* Manual Offer Quick Add (collapsible so deals appear first) */}
      {showManualAddForm && (
      <form
        onSubmit={handleAdd}
        className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3.5 space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
          <div className="sm:col-span-3">
            <label htmlFor="off-prod" className="block text-[11px] text-[#A896A3] mb-1">
              Eigenes Angebot ergänzen
            </label>
            <input
              id="off-prod"
              type="text"
              value={product}
              onChange={(e) => setProduct(e.target.value)}
              placeholder="z. B. Jasminreis oder Pak Choi"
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
              <optgroup label="Aktive Märkte">
                {storeOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </optgroup>
              {extraCatalogStores.length > 0 && (
                <optgroup label="Weitere Märkte">
                  {extraCatalogStores.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </optgroup>
              )}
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
          <div className="sm:col-span-1">
            <label htmlFor="off-price" className="block text-[11px] text-[#A896A3] mb-1">
              Preis (€)
            </label>
            <input
              id="off-price"
              type="text"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="1,99"
              className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-sm text-[#F5EFF3] tabular-nums"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="off-unit" className="block text-[11px] text-[#A896A3] mb-1">
              Einheit
            </label>
            <input
              id="off-unit"
              type="text"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="500 g / 1 l"
              className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
            />
          </div>
          <div className="sm:col-span-2 flex gap-1.5">
            <button
              type="button"
              onClick={() => setShowAddOptions((v) => !v)}
              aria-expanded={showAddOptions}
              title="Weitere Angebots-Optionen (Streichpreis, Gültigkeit, Hinweis)"
              className={`h-9 px-2.5 inline-flex items-center justify-center rounded-lg border text-xs transition-colors ${
                showAddOptions
                  ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                  : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
              }`}
            >
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showAddOptions ? 'rotate-180' : ''}`} />
            </button>
            <button
              type="submit"
              className="flex-1 h-9 inline-flex items-center justify-center gap-1 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3]"
            >
              <Plus className="w-3.5 h-3.5" />
              Merken
            </button>
          </div>
        </div>

        {showAddOptions && (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-2.5 border-t border-[#F5EFF3]/[0.08]">
            <div className="sm:col-span-2">
              <label htmlFor="off-orig-price" className="block text-[11px] text-[#A896A3] mb-1">
                Streichpreis (€)
              </label>
              <input
                id="off-orig-price"
                type="text"
                value={originalPrice}
                onChange={(e) => setOriginalPrice(e.target.value)}
                placeholder="z. B. 2,99"
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="off-valid" className="block text-[11px] text-[#A896A3] mb-1">
                Gültig bis
              </label>
              <input
                id="off-valid"
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="off-sale-label" className="block text-[11px] text-[#A896A3] mb-1">
                Aktions-Hinweis
              </label>
              <input
                id="off-sale-label"
                type="text"
                value={saleLabel}
                onChange={(e) => setSaleLabel(e.target.value)}
                placeholder="z. B. Go Asia Sale heute"
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
            </div>
            <div className="sm:col-span-4">
              <label htmlFor="off-note" className="block text-[11px] text-[#A896A3] mb-1">
                Notiz
              </label>
              <input
                id="off-note"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="z. B. nur solange Vorrat reicht"
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
            </div>
          </div>
        )}
      </form>
      )}

      {addedHint && !fetching && addedHintTone === 'ok' && (
        <p role="status" className="text-xs text-[#6EC494]">
          {addedHint}
        </p>
      )}

      {!includeNonFood &&
        stapleRules.some(
          (r) => r.enabled && inferStapleGroup(r.name, r.category, r.group) !== 'kueche'
        ) && (
          <div className="rounded-lg bg-[#18121B] border border-[#E4B45C]/30 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#CFC1CB]">
              Du hast Haushalts- oder Haarpflege-Stammartikel gespeichert, aber{' '}
              <strong className="text-[#F5EFF3]">Non-Food &amp; Haushalt</strong> ist aktuell ausgeblendet.
            </span>
            <button
              type="button"
              onClick={() => onToggleIncludeNonFood(true)}
              className="h-7 px-2.5 rounded-md bg-[#241B28] border border-[#E4B45C]/45 hover:border-[#E4B45C] text-[#E4B45C] font-medium cursor-pointer shrink-0"
            >
              Haushalt &amp; Drogerie einblenden
            </button>
          </div>
        )}

      {filtered.length === 0 ? (
        (() => {
          const singleStore = storeFilter !== 'Alle' ? storeFilter : null;
          const totalForSelected = singleStore ? totalStoreCounts.get(singleStore) ?? 0 : offers.length;
          const customCfg = singleStore
            ? customStores.find((cs) => storeMatches(cs.name, singleStore))
            : undefined;
          const meta = singleStore
            ? getStoreEmptyBadgeMeta(singleStore, totalForSelected, 0, lastFetchReport, customCfg)
            : null;
          return (
            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 sm:p-8 text-center space-y-3">
              <div className="inline-flex items-center gap-2">
                <p className="text-sm font-medium text-[#F5EFF3]">
                  {singleStore
                    ? `Keine sichtbaren Angebote für ${singleStore}`
                    : 'Keine Angebote für diese Auswahl vorhanden.'}
                </p>
                {meta && (
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                      meta.tone === 'error'
                        ? 'bg-[#E66A6A]/18 text-[#F5B5B5] border-[#E66A6A]/40'
                        : meta.tone === 'warn'
                          ? 'bg-[#E4B45C]/18 text-[#E4B45C] border-[#E4B45C]/40'
                          : 'bg-[#F5EFF3]/10 text-[#CFC1CB] border-[#F5EFF3]/15'
                    }`}
                  >
                    {meta.tag}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#A896A3] max-w-xl mx-auto leading-relaxed">
                {meta
                  ? meta.explanation
                  : 'Passe Suchbegriff, Kategorie oder aktive Ausschluss-Filter an — oder lade frische Wochenangebote herunter.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {singleStore && onFetchWeeklyOffers && (
                  <button
                    type="button"
                    disabled={fetching}
                    onClick={() => void handleRunOfferFetch(singleStore)}
                    className="h-8 px-3 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-medium text-[#F5EFF3] cursor-pointer"
                  >
                    {singleStore} jetzt abrufen
                  </button>
                )}
                {onOpenInbox && (
                  <button
                    type="button"
                    onClick={onOpenInbox}
                    className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    Prospekt / Bon scannen
                  </button>
                )}
                {(totalForSelected > 0 || activeExtraFilterCount > 0 || search) && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSubTab('all');
                      setCatFilter('Alle');
                      setSearch('');
                      setOnlyDiscount(false);
                      setOnlyWithBasePrice(false);
                      setOnlyActive(false);
                      setMaxPriceEur(0);
                      setMinDiscountPct(0);
                      setOnlyRelevantToKitchen(false);
                      if (excludedByRulesCount > 0) setShowExcludedTemporarily(true);
                      if (!includeSnacks) onToggleIncludeSnacks(true);
                      if (!includeNonFood) onToggleIncludeNonFood(true);
                    }}
                    className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                  >
                    Filter zurücksetzen
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('sources');
                    setShowCustomStoreForm(true);
                    if (singleStore) setCustomName(singleStore);
                  }}
                  className="h-8 px-3 rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 text-xs text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
                >
                  Quelle prüfen / URL hinterlegen
                </button>
              </div>
            </div>
          );
        })()
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg bg-[#1D1620] p-0.5 border border-[#F5EFF3]/10">
                <button
                  type="button"
                  aria-pressed={groupByProduct}
                  onClick={() => setGroupByProduct(true)}
                  className={`h-7 px-2.5 rounded-md font-medium transition-colors cursor-pointer ${
                    groupByProduct ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  Nach Produkt ({groupedOffers.length})
                </button>
                <button
                  type="button"
                  aria-pressed={!groupByProduct}
                  onClick={() => setGroupByProduct(false)}
                  className={`h-7 px-2.5 rounded-md font-medium transition-colors cursor-pointer ${
                    !groupByProduct ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  Alle einzeln ({filtered.length})
                </button>
              </div>
              {appOfferCount > 0 && (
                <button
                  type="button"
                  aria-pressed={hideAppOffers}
                  onClick={() => setHideAppOffers((v) => !v)}
                  title="Angebote ausblenden, die eine Markt-App oder Kundenkarte voraussetzen"
                  className={`h-[34px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    hideAppOffers
                      ? 'bg-[#7C8CE0]/20 border-[#7C8CE0]/45 text-[#DCE3FA]'
                      : 'bg-[#1D1620] border-[#F5EFF3]/10 text-[#CFC1CB] hover:border-[#7C8CE0]/40 hover:text-[#F5EFF3]'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5 shrink-0 text-[#B8C4F0]" />
                  <span>Ohne App</span>
                  <span className="text-[10px] opacity-80 tabular-nums">
                    ({hideAppOffers ? 'aktiv' : appOfferCount})
                  </span>
                </button>
              )}
            </div>
            {groupByProduct && groupedOffers.length < filtered.length && (
              <span className="text-[11px] text-[#6EC494] tabular-nums">
                {filtered.length - groupedOffers.length} Doppelangebote über Märkte zusammengefasst
              </span>
            )}
          </div>
          <ul className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07]">
            {(groupByProduct
              ? groupedOffers.slice(0, visibleLimit).map((g) => ({ offer: g.primary, group: g }))
              : filtered.slice(0, visibleLimit).map((offer) => ({ offer, group: null }))
            ).map(({ offer, group }) => {
            const normUnit = computeNormalizedUnitPrice(
              offer.price,
              offer.unit,
              offer.product,
              offer.basePrice
            );
            const unitPriceLabel = normUnit?.label || offer.basePrice || '';
            const isBestUnitDeal = bestUnitPriceIds.has(offer.id);
            const discountPct = computeDiscountPercent(offer.price, offer.originalPrice);
            const freshIconKey = resolveIngredientIconKey(offer.product);
            const iconKey =
              freshIconKey !== 'pantry_generic' || !offer.iconKey || offer.iconKey === 'kitchenware'
                ? freshIconKey
                : offer.iconKey;
            const nonFood = isNonFoodOfferCategory(offer.offerCategory);
            const offerStale = isOfferStale(offer, todayIso, offersStaleAfterDays);
            const offerPlace = getStorePlaceMeta(offer.store, storePlaces);
            const matchedRule = stapleRules.find(
              (r) =>
                r.enabled &&
                (matchesWithSynonyms(r.name, offer.product) ||
                  (r.preferredVariant && matchesWithSynonyms(r.preferredVariant, offer.product)))
            );
            const pkgLabel = vis.showPackaging
              ? getPackagingLabel(detectContainerKind(`${offer.product} ${offer.unit}`, true))
              : '';
            const isGroupExpanded = Boolean(group && expandedGroupKeys[group.groupKey]);
            const storeDisplayLabel = group ? formatGroupedStoreSummary(group) : offer.store;
            const appReq = resolveOfferAppRequirement(offer);
            return (
              <li key={group ? group.groupKey : offer.id} className="px-4 py-3 space-y-2 min-w-0">
                <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 sm:gap-3 min-w-0">
                <div className="flex items-center gap-3 min-w-0 w-full sm:w-auto sm:flex-1">
                  {vis.showPhoto && (
                    <ProductGlyph
                      iconKey={iconKey}
                      customImageDataUrl={offer.imageUrl}
                      label={offer.product}
                      amount={offer.unit}
                      size="sm"
                      zoomable
                      onClearPhoto={
                        onClearOfferPhoto && offer.imageUrl
                          ? () => {
                              onClearOfferPhoto(offer.id);
                              setAddedHint(`Foto von „${offer.product}“ entfernt.`);
                            }
                          : undefined
                      }
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <p className="text-sm font-medium text-[#F5EFF3] truncate">{offer.product}</p>
                      {group && group.otherMarkets.length > 0 && (
                        <button
                          type="button"
                          aria-expanded={isGroupExpanded}
                          onClick={() =>
                            setExpandedGroupKeys((prev) => ({
                              ...prev,
                              [group.groupKey]: !prev[group.groupKey],
                            }))
                          }
                          className="h-5 px-1.5 rounded bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#DE6B9C]/55 text-[10px] font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-0.5 shrink-0 cursor-pointer"
                        >
                          <span>
                            {group.savingsSpreadEur > 0
                              ? `+${group.otherMarkets.length} Markt${group.otherMarkets.length > 1 ? 'e' : ''} (bis +${formatEur(group.savingsSpreadEur)})`
                              : `+${group.otherMarkets.length} weitere`}
                          </span>
                          <ChevronDown className={`w-3 h-3 transition-transform ${isGroupExpanded ? 'rotate-180' : ''}`} />
                        </button>
                      )}
                      {matchedRule && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#F092BA] shrink-0">
                          {matchedRule.liked && <Heart className="w-3 h-3 fill-current" />}
                          Stammartikel
                        </span>
                      )}
                      {vis.showSaleLabel && offer.saleLabel && (
                        <span className="text-[11px] font-medium text-[#DE6B9C] bg-[#6D214F]/30 border border-[#C94B82]/35 rounded px-1.5 py-0.5 shrink-0">
                          {offer.saleLabel}
                        </span>
                      )}
                      {appReq && (
                        <span
                          title={
                            appReq.nonAppPrice !== undefined && appReq.nonAppPrice > offer.price
                              ? `Preis nur mit ${formatOfferAppTagLabel(appReq)} · ohne App ${formatEur(appReq.nonAppPrice)}`
                              : `Preis nur mit ${formatOfferAppTagLabel(appReq)}`
                          }
                          className="inline-flex items-center gap-1 text-[10px] font-medium text-[#B8C4F0] bg-[#7C8CE0]/12 border border-[#7C8CE0]/30 rounded px-1.5 py-0.5 shrink-0"
                        >
                          <Smartphone className="w-2.5 h-2.5 shrink-0" />
                          {formatOfferAppTagLabel(appReq)}
                        </span>
                      )}
                      {offerStale && (
                        <span className="text-[10px] font-medium text-[#E4B45C] bg-[#E4B45C]/12 border border-[#E4B45C]/30 rounded px-1.5 py-0.5 shrink-0">
                          Älteres Angebot
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#A896A3] mt-0.5 tabular-nums truncate">
                      <span className={group && group.otherMarkets.length > 0 ? 'text-[#6EC494] font-medium' : 'text-[#CFC1CB]'}>
                        {offerPlace.isFavorite ? '★ ' : ''}
                        {storeDisplayLabel}
                        {group && group.otherMarkets.length > 0 ? ' (günstigster)' : ''}
                      </span>
                      <span className="text-[#CFC1CB]">
                        {offerPlace.distanceKm !== undefined
                          ? ` (${offerPlace.distanceIsStale ? '~' : ''}${offerPlace.distanceKm} km)`
                          : ''}
                      </span>
                      {offer.unit ? ` · ${offer.unit}` : ''}
                      {pkgLabel ? ` · ${pkgLabel}` : ''}
                      {vis.showCategory && (
                        <>
                          {' · '}
                          <span className={nonFood ? 'text-[#DE6B9C]' : undefined}>{offer.offerCategory}</span>
                        </>
                      )}
                      {vis.showValidity && offer.validUntil ? ` · bis ${offer.validUntil}` : ''}
                      {offer.note &&
                      !(
                        appReq &&
                        offer.note
                          .trim()
                          .toLowerCase()
                          .replace(/^(?:nur\s+mit|mit|nur\s+in\s+der|exklusiv\s+mit)\s+/i, '')
                          .trim() === appReq.appProgram.toLowerCase()
                      )
                        ? ` · ${offer.note}`
                        : ''}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap sm:flex-nowrap items-center justify-between sm:justify-end gap-2 sm:gap-3 w-full sm:w-auto sm:shrink-0">
                  <div className="text-left sm:text-right tabular-nums">
                    <div className="flex items-baseline justify-end gap-1.5">
                      {vis.showDiscount && discountPct > 0 && (
                        <span className="text-[11px] font-semibold text-[#6EC494]">−{discountPct} %</span>
                      )}
                      {vis.showDiscount && offer.originalPrice !== undefined && offer.originalPrice > offer.price && (
                        <span className="text-[11px] text-[#A896A3] line-through">
                          {formatEur(offer.originalPrice)}
                        </span>
                      )}
                      <span className="text-sm font-semibold text-[#F5EFF3]">{formatEur(offer.price)}</span>
                    </div>
                    {appReq?.nonAppPrice !== undefined && appReq.nonAppPrice > offer.price && (
                      <span className="block text-[10px] text-[#B8C4F0]/90">
                        ohne App {formatEur(appReq.nonAppPrice)}
                      </span>
                    )}
                    {vis.showUnitPrice && unitPriceLabel && (
                      <span className={`block text-[11px] ${isBestUnitDeal ? 'text-[#6EC494] font-medium' : 'text-[#A896A3]'}`}>
                        {unitPriceLabel}
                        {isBestUnitDeal ? ' · Bester Grundpreis' : ''}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onAddToShopping(offer);
                      setAddedHint(`„${offer.product}“ (${offer.store}) auf die Einkaufsliste gesetzt.`);
                    }}
                    className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] cursor-pointer"
                  >
                    <ShoppingBasket className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    Auf Liste
                  </button>
                  <div className="inline-flex items-center gap-0.5 pl-1.5 border-l border-[#F5EFF3]/10">
                    {onUpsertStapleRule && (
                      <button
                        type="button"
                        onClick={() => {
                          const invCat = mapOfferCategoryToInventoryCategory(offer.offerCategory, offer.product);
                          const groupKey = inferStapleGroup(offer.product, invCat);
                          onUpsertStapleRule({
                            id: matchedRule?.id,
                            name: matchedRule?.name || offer.product,
                            minQuantity: matchedRule?.minQuantity ?? 1,
                            defaultAmount: matchedRule?.defaultAmount || offer.unit || '1 Packung',
                            category: matchedRule?.category || invCat,
                            preferredStore: offer.store,
                            enabled: true,
                            group: matchedRule?.group || groupKey,
                            liked: matchedRule ? !matchedRule.liked : true,
                            preferredVariant: offer.product,
                            buyStrategy: matchedRule?.buyStrategy ?? inferDefaultBuyStrategy(groupKey),
                          });
                          setAddedHintTone('ok');
                          setAddedHint(
                            matchedRule?.liked
                              ? `„${offer.product}“ von Favoriten entfernt (bleibt als Stammartikel).`
                              : `„${offer.product}“ als Favorit & regelmäßiger Bedarf gespeichert.`
                          );
                        }}
                        title="Dieses Produkt als Favorit & regelmäßigen Bedarf merken"
                        aria-label={`${offer.product} als Stammartikel merken`}
                        className={`h-8 px-2 inline-flex items-center gap-1 rounded-lg hover:bg-[#241B28] text-xs font-medium cursor-pointer ${
                          matchedRule?.liked
                            ? 'text-[#F092BA]'
                            : 'text-[#A896A3] hover:text-[#F5EFF3]'
                        }`}
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" />
                        <span className="hidden lg:inline">{matchedRule?.liked ? 'Gemerkt' : 'Merken'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const clean = offer.product.trim();
                        if (!clean) return;
                        if (
                          !activeExclusions.excludedKeywords.some(
                            (k) => k.toLowerCase() === clean.toLowerCase()
                          )
                        ) {
                          setOfferExclusions({
                            ...activeExclusions,
                            excludedKeywords: [...activeExclusions.excludedKeywords, clean],
                          });
                        }
                        setAddedHint(`„${clean}“ dauerhaft aus Angeboten ausgeblendet (unter Filter änderbar).`);
                      }}
                      title="Dieses Produkt dauerhaft aus Angeboten ausblenden"
                      aria-label={`${offer.product} dauerhaft ausblenden`}
                      className="w-8 h-8 rounded-lg text-[#A896A3] hover:text-[#DE6B9C] hover:bg-[#241B28] inline-flex items-center justify-center cursor-pointer"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteOffer(offer.id)}
                      aria-label={`Angebot ${offer.product} löschen`}
                      className="w-8 h-8 rounded-lg text-[#A896A3] hover:text-[#E66A6A] hover:bg-[#241B28] inline-flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                </div>
                {group && isGroupExpanded && group.otherMarkets.length > 0 && (
                  <div className="ml-0 sm:ml-11 rounded-lg bg-[#140F17] border border-[#F5EFF3]/[0.08] divide-y divide-[#F5EFF3]/[0.06]">
                    {group.otherMarkets.map((alt) => {
                      const altUnit = computeNormalizedUnitPrice(
                        alt.offer.price,
                        alt.offer.unit,
                        alt.offer.product,
                        alt.offer.basePrice
                      );
                      const altAppReq = resolveOfferAppRequirement(alt.offer);
                      return (
                        <div
                          key={alt.offer.id}
                          className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-[#F5EFF3]">{alt.offer.store}</span>
                              {altAppReq && (
                                <span
                                  title={`Preis nur mit ${formatOfferAppTagLabel(altAppReq)}`}
                                  className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[#B8C4F0] bg-[#7C8CE0]/12 border border-[#7C8CE0]/30 rounded px-1 py-0.5"
                                >
                                  <Smartphone className="w-2.5 h-2.5 shrink-0" />
                                  {formatOfferAppTagLabel(altAppReq)}
                                </span>
                              )}
                            </span>
                            <span className="text-[#A896A3] tabular-nums">
                              {alt.offer.unit ? ` · ${alt.offer.unit}` : ''}
                              {altUnit?.label ? ` · ${altUnit.label}` : ''}
                            </span>
                            {alt.offer.product !== offer.product && (
                              <p className="text-[11px] text-[#A896A3] truncate">{alt.offer.product}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                            <span className={alt.isTiedCheapest ? 'text-[#6EC494] font-medium' : 'text-[#E4B45C]'}>
                              {alt.isTiedCheapest ? 'Gleichpreisig' : `+${formatEur(alt.priceDiffEur)}`}
                            </span>
                            <span className="font-semibold text-[#F5EFF3]">{formatEur(alt.offer.price)}</span>
                            <button
                              type="button"
                              onClick={() => {
                                onAddToShopping(alt.offer);
                                setAddedHint(`„${alt.offer.product}“ (${alt.offer.store}) auf die Einkaufsliste gesetzt.`);
                              }}
                              className="h-7 px-2 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[11px] font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                            >
                              + Liste
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </li>
            );
            })}
          </ul>
          {(() => {
            const totalListCount = groupByProduct ? groupedOffers.length : filtered.length;
            return totalListCount > visibleLimit ? (
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((n) => n + OFFERS_PAGE_SIZE)}
                  className="h-8 px-3.5 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#F5EFF3] font-medium cursor-pointer tabular-nums"
                >
                  Weitere {Math.min(OFFERS_PAGE_SIZE, totalListCount - visibleLimit)} anzeigen (noch {totalListCount - visibleLimit})
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleLimit(totalListCount)}
                  className="h-8 px-3 rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 hover:border-[#C94B82]/40 text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer tabular-nums"
                >
                  Alle {totalListCount} laden
                </button>
              </div>
            ) : null;
          })()}
        </div>
      )}
      </div>
      )}
    </div>
  );
});
