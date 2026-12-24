import React, { Suspense, lazy, memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookMarked,
  BookmarkPlus,
  Check,
  ChevronDown,
  Filter,
  Heart,
  ImageDown,
  ImagePlus,
  Minus,
  PackageOpen,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShoppingCart,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { DisplayOptionsMenu } from '../components/DisplayOptionsMenu';
import { InventoryHistoryControls } from '../components/InventoryHistoryControls';
import { InventoryStockEditor } from '../components/InventoryStockEditor';

const ProductCatalogModal = lazy(() =>
  import('../components/ProductCatalogModal').then((m) => ({ default: m.ProductCatalogModal }))
);
const INVENTORY_PAGE_SIZE = 80;
import { ProductGlyph } from '../components/ProductGlyph';
import { QuickOpenDeductBar } from '../components/QuickOpenDeductBar';
import { SortControl, type SortOption } from '../components/SortControl';
import { SubTabBar } from '../components/SubTabBar';
import { evaluateStapleRules } from '../lib/analytics';
import {
  DEFAULT_DISPLAY_PREFERENCES,
  EXPANDED_STORE_CATALOG,
  INVENTORY_TAG_SUGGESTIONS,
  MODULAR_NECESSITY_MODULES,
  STAPLE_GROUP_META,
  STORAGE_LOCATIONS,
  inferStapleGroup,
} from '../lib/catalogs';
import { matchesWithSynonyms } from '../lib/smartPlanner';
import {
  classifyUnitStandard,
  detectUncertainAmount,
  formatGarlicHint,
  validateItemUnit,
} from '../lib/unitStandards';
import {
  DEFAULT_STORES,
  INVENTORY_CATEGORIES,
  PACKAGING_OPTIONS,
  STUDIO_PRODUCT_PHOTOS,
  URGENCY_STATUSES,
  applyInventoryCleanup,
  applyPackagingTagToName,
  buildPhotoCandidatesForQuery,
  computeExpiresAt,
  detectContainerKind,
  detectKnownBrands,
  formatEur,
  formatExpiryLabel,
  getPackagingLabel,
  normalizeAmountWithFillTag,
  parseGermanFloat,
  previewInventoryCleanup,
  resolveIngredientIconKey,
  resolveProductPhotoUrl,
  statusFromExpiry,
  storeMatches,
} from '../lib/domain';
import {
  addSealedPacks,
  computeStockMetrics,
  consumeOnePieceOrUnit,
  getEffectiveUrgencyStatus,
  isDiscreteCountPack,
  isShelfStableNonCriticalItem,
  parsePackSpec,
  suggestShelfLifeAfterOpen,
  suggestShelfLifeProfile,
  syncItemWithStock,
} from '../lib/stock';
import type { InventoryHistoryState } from '../lib/inventoryHistory';
import {
  deleteLocalCatalogEntry,
  findLocalCatalogMatch,
  formatPhotoSourceLabel,
  normalizeEan,
  readFileAsDataUrl,
  searchLocalCatalog,
  upsertLocalCatalogEntry,
} from '../lib/localCatalog';
import { REFERENCE_TODAY_ISO } from '../lib/seedData';
import type {
  ArchivedReceipt,
  CatalogEntry,
  DisplayPreferences,
  InventoryCategory,
  InventoryItem,
  InventorySortKey,
  InventoryViewStyle,
  ItemStock,
  PackagingKind,
  PhotoCandidate,
  ScopeMode,
  SortDirection,
  StapleBuyStrategy,
  StapleGroup,
  StapleRule,
  StorageLocation,
  UrgencyStatus,
} from '../lib/types';

type InventorySubTab = 'stock' | 'audit' | 'staples';
type ExtendedStatusFilter = 'Alle' | UrgencyStatus | 'only_open' | 'only_leftovers' | 'multi_pack';
type AddMode = 'sealed' | 'one_open' | 'leftover';

interface InventoryTabProps {
  items: InventoryItem[];
  viewStyle: InventoryViewStyle;
  receipts: ArchivedReceipt[];
  stapleRules?: StapleRule[];
  defaultScope?: ScopeMode;
  todayIso?: string;
  selectedStores?: string[];
  defaultOpenShelfLifeDays?: number;
  customTags?: string[];
  display?: DisplayPreferences;
  serverMode?: boolean;
  onChangeDisplay?: (next: DisplayPreferences) => void;
  onChangeView: (view: InventoryViewStyle) => void;
  onUpdateItems: (updater: (prev: InventoryItem[]) => InventoryItem[], historyLabel?: string) => void;
  inventoryHistory?: InventoryHistoryState;
  onUndoInventory?: () => void;
  onRedoInventory?: () => void;
  onJumpInventoryPast?: (pastIndex: number) => void;
  onJumpInventoryFuture?: (futureIndex: number) => void;
  onClearInventoryHistory?: () => void;
  onAddToShopping?: (item: InventoryItem) => void;
  onAddStapleToShopping?: (item: string, store: string, category: InventoryCategory) => void;
  onUpdateStapleRules?: (next: StapleRule[]) => void;
  onUpsertStapleRule?: (rule: Omit<StapleRule, 'id'> & { id?: string }) => void;
  onEnrichImages?: () => Promise<string>;
  onFetchPhotoCandidates?: (
    itemId: string,
    query: string,
    packaging: PackagingKind,
    ean?: string
  ) => Promise<PhotoCandidate[]>;
  onPickPhotoCandidate?: (itemId: string, imageUrl: string) => Promise<string>;
  onUploadPhoto?: (itemId: string, file: File) => Promise<string>;
  onClearPhoto?: (itemId: string) => Promise<void>;
  onListCatalog?: (query: string) => Promise<CatalogEntry[]>;
  onUploadCatalogPhoto?: (entryId: string, file: File) => Promise<CatalogEntry>;
  onDeleteCatalogEntry?: (entryId: string) => Promise<void>;
  onAutoFindItemPhoto?: (item: InventoryItem) => void;
}

const SORT_OPTIONS: Array<SortOption<InventorySortKey>> = [
  { value: 'urgency', label: 'Dringlichkeit' },
  { value: 'expiry', label: 'MHD / Ablaufdatum' },
  { value: 'name', label: 'Name' },
  { value: 'quantity', label: 'Anzahl / Einheiten' },
  { value: 'total_amount', label: 'Gesamtmenge' },
  { value: 'open_count', label: 'Offene Packungen' },
  { value: 'category', label: 'Kategorie' },
  { value: 'location', label: 'Lagerort' },
  { value: 'store', label: 'Markt / Quelle' },
  { value: 'price', label: 'Preis (€)' },
  { value: 'shelf_life', label: 'Haltbarkeit (Tage)' },
  { value: 'added_at', label: 'Hinzugefügt am' },
];

const DEFAULT_SORT_DIR: Record<InventorySortKey, SortDirection> = {
  urgency: 'asc',
  expiry: 'asc',
  name: 'asc',
  quantity: 'desc',
  total_amount: 'desc',
  open_count: 'desc',
  category: 'asc',
  location: 'asc',
  store: 'asc',
  price: 'asc',
  shelf_life: 'asc',
  added_at: 'desc',
};

const URGENCY_DOT: Record<UrgencyStatus, string> = {
  'Kritisch (1-2 Tage)': 'bg-[#E66A6A]',
  'Bald (diese Woche)': 'bg-[#E4B45C]',
  'Vorrat (haltbar)': 'bg-[#6EC494]',
};

const URGENCY_ORDER: Record<UrgencyStatus, number> = {
  'Kritisch (1-2 Tage)': 0,
  'Bald (diese Woche)': 1,
  'Vorrat (haltbar)': 2,
};

export const InventoryTab: React.FC<InventoryTabProps> = memo(({
  items,
  viewStyle,
  receipts,
  stapleRules = [],
  defaultScope = 'household',
  todayIso = REFERENCE_TODAY_ISO,
  selectedStores = DEFAULT_STORES,
  defaultOpenShelfLifeDays = 4,
  customTags = [],
  display = DEFAULT_DISPLAY_PREFERENCES,
  serverMode = false,
  onChangeDisplay,
  onChangeView,
  onUpdateItems,
  inventoryHistory,
  onUndoInventory,
  onRedoInventory,
  onJumpInventoryPast,
  onJumpInventoryFuture,
  onClearInventoryHistory,
  onAddToShopping,
  onAddStapleToShopping,
  onUpdateStapleRules,
  onUpsertStapleRule,
  onEnrichImages,
  onFetchPhotoCandidates,
  onPickPhotoCandidate,
  onUploadPhoto,
  onClearPhoto,
  onListCatalog,
  onUploadCatalogPhoto,
  onDeleteCatalogEntry,
  onAutoFindItemPhoto,
}) => {
  const vis = display.inventory;
  const [activeSubTab, setActiveSubTab] = useState<InventorySubTab>('stock');
  const [scopeFilter, setScopeFilter] = useState<'all' | ScopeMode>('all');
  const [bulkMode, setBulkMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkTargetLoc, setBulkTargetLoc] = useState<StorageLocation>('Kühlschrank');
  const [addedShopIds, setAddedShopIds] = useState<Record<string, boolean>>({});
  const triggerAddToShopping = (item: InventoryItem) => {
    if (!onAddToShopping) return;
    onAddToShopping(item);
    setAddedShopIds((prev) => ({ ...prev, [item.id]: true }));
    window.setTimeout(() => {
      setAddedShopIds((prev) => ({ ...prev, [item.id]: false }));
    }, 1600);
  };

  // Quick manual add
  const [newName, setNewName] = useState('');
  const [newQty, setNewQty] = useState('1');
  const [newAmount, setNewAmount] = useState('');
  const [newCategory, setNewCategory] = useState<InventoryCategory>('Trocken & Konserven');
  const [newDays, setNewDays] = useState('240');
  const [daysManuallyEdited, setDaysManuallyEdited] = useState(false);
  const [showAddOptions, setShowAddOptions] = useState(false);
  const [newPackaging, setNewPackaging] = useState<PackagingKind>('auto');
  const [newAddMode, setNewAddMode] = useState<AddMode>('sealed');
  const [newOpenFill, setNewOpenFill] = useState('75');
  const [newPortions, setNewPortions] = useState('2');
  const [newLocation, setNewLocation] = useState<string>('');
  const [newStore, setNewStore] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newOpenDays, setNewOpenDays] = useState('');
  const [openDaysManuallyEdited, setOpenDaysManuallyEdited] = useState(false);
  const [newTags, setNewTags] = useState<string[]>([]);
  const [newNotes, setNewNotes] = useState('');
  const [formError, setFormError] = useState('');

  const shelfSuggestion = useMemo(
    () =>
      suggestShelfLifeProfile(
        newName,
        newCategory,
        newPackaging,
        (newLocation || undefined) as StorageLocation | undefined
      ),
    [newName, newCategory, newPackaging, newLocation]
  );

  useEffect(() => {
    if (!daysManuallyEdited) {
      setNewDays(String(shelfSuggestion.shelfLifeDays));
    }
    if (!openDaysManuallyEdited && (newName.trim() || newPackaging !== 'auto')) {
      setNewOpenDays(String(shelfSuggestion.afterOpenDays));
    }
  }, [
    shelfSuggestion.shelfLifeDays,
    shelfSuggestion.afterOpenDays,
    daysManuallyEdited,
    openDaysManuallyEdited,
    newName,
    newPackaging,
  ]);

  // Filters & sorting
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [statusFilter, setStatusFilter] = useState<ExtendedStatusFilter>('Alle');
  const [catFilter, setCatFilter] = useState<'Alle' | InventoryCategory>('Alle');
  const [showExtraFilters, setShowExtraFilters] = useState(false);
  const [locationFilter, setLocationFilter] = useState<string>('Alle');
  const [storeFilter, setStoreFilter] = useState<string>('Alle');
  const [tagFilter, setTagFilter] = useState<string>('Alle');
  const [sortBy, setSortBy] = useState<InventorySortKey>('urgency');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [visibleLimit, setVisibleLimit] = useState(INVENTORY_PAGE_SIZE);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [quickOpenId, setQuickOpenId] = useState<string | null>(null);
  const [tableDraft, setTableDraft] = useState<Record<string, Partial<InventoryItem>>>({});
  const [cleanupFeedback, setCleanupFeedback] = useState('');
  const [enriching, setEnriching] = useState(false);
  const [enrichMsg, setEnrichMsg] = useState('');
  const [quickFeedback, setQuickFeedback] = useState('');

  // Modular household & staple rules state
  const [stapleGroupFilter, setStapleGroupFilter] = useState<'all' | 'favorites' | StapleGroup>('all');
  const [showModuleCatalog, setShowModuleCatalog] = useState<boolean>(stapleRules.length <= 8);
  const [modName, setModName] = useState('');
  const [modGroup, setModGroup] = useState<StapleGroup>('haarpflege_bad');
  const [modVariant, setModVariant] = useState('');
  const [modMinQty, setModMinQty] = useState('1');
  const [modAmount, setModAmount] = useState('1 Packung');
  const [modStore, setModStore] = useState(selectedStores[0] ?? 'dm');
  const [modBuyStrategy, setModBuyStrategy] = useState<StapleBuyStrategy>('only_offer');
  const [modLiked, setModLiked] = useState(true);

  const auditSectionRef = useRef<HTMLElement | null>(null);

  const findMatchingStapleRule = (itemName: string): StapleRule | undefined =>
    stapleRules.find(
      (r) =>
        matchesWithSynonyms(r.name, itemName) ||
        (r.preferredVariant ? matchesWithSynonyms(r.preferredVariant, itemName) : false)
    );

  const stapleRuleByItemId = useMemo(() => {
    const map = new Map<string, StapleRule>();
    if (stapleRules.length === 0 || items.length === 0) return map;
    for (const item of items) {
      const hit = stapleRules.find(
        (r) =>
          matchesWithSynonyms(r.name, item.name) ||
          (r.preferredVariant ? matchesWithSynonyms(r.preferredVariant, item.name) : false)
      );
      if (hit) map.set(item.id, hit);
    }
    return map;
  }, [items, stapleRules]);

  const handleSaveItemAsFavoriteStaple = (item: InventoryItem) => {
    const existing = findMatchingStapleRule(item.name);
    if (existing && onUpdateStapleRules) {
      onUpdateStapleRules(
        stapleRules.map((r) => (r.id === existing.id ? { ...r, liked: !r.liked, enabled: true } : r))
      );
      setQuickFeedback(
        existing.liked
          ? `„${existing.name}“ bleibt im Grundvorrat (Favorit entfernt).`
          : `„${existing.name}“ als Favorit im Grundvorrat markiert.`
      );
      return;
    }
    const inferredGroup = inferStapleGroup(item.name, item.category);
    const rulePayload: Omit<StapleRule, 'id'> = {
      name: item.name,
      minQuantity: 1,
      defaultAmount: item.amount || '1 Packung',
      category: item.category,
      preferredStore: item.store || (inferredGroup === 'kueche' ? selectedStores[0] : 'dm'),
      enabled: true,
      group: inferredGroup,
      liked: true,
      buyStrategy: 'only_offer',
      note: item.notes || 'Aus Vorrat als Favorit gemerkt',
    };
    if (onUpsertStapleRule) {
      onUpsertStapleRule(rulePayload);
    } else if (onUpdateStapleRules) {
      onUpdateStapleRules([{ ...rulePayload, id: `staple-${Date.now().toString(36)}` }, ...stapleRules]);
    }
    setQuickFeedback(`„${item.name}“ als modulares Stammprodukt (Favorit ♥) gemerkt.`);
  };

  const metricsById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeStockMetrics>>();
    for (const it of items) {
      map.set(it.id, computeStockMetrics(it));
    }
    return map;
  }, [items]);

  const urgencyById = useMemo(() => {
    const map = new Map<string, { status: UrgencyStatus; rank: number }>();
    for (const it of items) {
      const status = getEffectiveUrgencyStatus(it);
      map.set(it.id, { status, rank: URGENCY_ORDER[status] });
    }
    return map;
  }, [items]);

  const unverifiedItems = useMemo(
    () =>
      items.filter(
        (it) => !it.photoVerified && (detectKnownBrands(it.name).length > 0 || !it.iconKey)
      ),
    [items]
  );
  const [auditTargetId, setAuditTargetId] = useState<string | null>(null);
  const [manualAuditItemId, setManualAuditItemId] = useState<string | null>(null);
  const manualAuditItem = manualAuditItemId
    ? items.find((i) => i.id === manualAuditItemId) ?? null
    : null;
  const activeAuditItem =
    manualAuditItem ??
    unverifiedItems.find((i) => i.id === auditTargetId) ??
    unverifiedItems[0] ??
    null;
  const [auditQuery, setAuditQuery] = useState('');
  const [auditEan, setAuditEan] = useState('');
  const [auditPackaging, setAuditPackaging] = useState<PackagingKind>('auto');
  const [showCandidatesFor, setShowCandidatesFor] = useState<string | null>(null);
  const [remoteCandidates, setRemoteCandidates] = useState<PhotoCandidate[] | null>(null);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [candidateError, setCandidateError] = useState('');
  const [pickingId, setPickingId] = useState<string | null>(null);
  const [failedCandidateIds, setFailedCandidateIds] = useState<Record<string, boolean>>({});
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [clearingPhoto, setClearingPhoto] = useState(false);

  // Permanent local product catalog modal
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [studioFilter, setStudioFilter] = useState('');

  const effectiveAuditQuery =
    activeAuditItem && showCandidatesFor === activeAuditItem.id && auditQuery.trim()
      ? auditQuery
      : activeAuditItem?.name ?? '';

  const loadCandidatesFor = useCallback(
    async (item: InventoryItem, queryText: string, pkg: PackagingKind, eanText?: string) => {
      if (!onFetchPhotoCandidates) {
        setRemoteCandidates(null);
        setCandidateError('');
        return;
      }
      setCandidatesLoading(true);
      setCandidateError('');
      setFailedCandidateIds({});
      try {
        const cleanEan = normalizeEan(eanText ?? item.barcode ?? '');
        const list = await onFetchPhotoCandidates(item.id, queryText.trim() || item.name, pkg, cleanEan);
        setRemoteCandidates(list);
      } catch (err) {
        setRemoteCandidates([]);
        setCandidateError(err instanceof Error ? err.message : 'Kandidaten konnten nicht geladen werden.');
      } finally {
        setCandidatesLoading(false);
      }
    },
    [onFetchPhotoCandidates]
  );

  const effectiveListCatalog = useCallback(
    async (q: string): Promise<CatalogEntry[]> => {
      if (onListCatalog) return onListCatalog(q);
      return searchLocalCatalog(q);
    },
    [onListCatalog]
  );

  const effectiveUploadCatalogPhoto = useCallback(
    async (entryId: string, file: File): Promise<CatalogEntry> => {
      if (onUploadCatalogPhoto) return onUploadCatalogPhoto(entryId, file);
      const dataUrl = await readFileAsDataUrl(file);
      const existing = searchLocalCatalog('').find((e) => e.id === entryId);
      if (!existing) {
        throw new Error('Katalogeintrag nicht gefunden.');
      }
      return upsertLocalCatalogEntry({
        ean: existing.ean,
        name: existing.name,
        brand: existing.brand,
        quantityLabel: existing.quantityLabel,
        category: existing.category,
        packaging: existing.packaging,
        store: existing.store,
        defaultShelfLifeDays: existing.defaultShelfLifeDays,
        imageUrl: dataUrl,
        imageSource: 'manual',
        verified: true,
      });
    },
    [onUploadCatalogPhoto]
  );

  const effectiveDeleteCatalogEntry = useCallback(
    async (entryId: string): Promise<void> => {
      if (onDeleteCatalogEntry) {
        await onDeleteCatalogEntry(entryId);
        return;
      }
      deleteLocalCatalogEntry(entryId);
    },
    [onDeleteCatalogEntry]
  );

  useEffect(() => {
    if (!onFetchPhotoCandidates || !activeAuditItem || showCandidatesFor !== activeAuditItem.id) {
      setRemoteCandidates(null);
      setCandidateError('');
    }
  }, [onFetchPhotoCandidates, activeAuditItem, showCandidatesFor]);

  const localAuditCandidates = useMemo(
    () =>
      !onFetchPhotoCandidates && activeAuditItem && showCandidatesFor === activeAuditItem.id
        ? buildPhotoCandidatesForQuery(effectiveAuditQuery, auditPackaging)
        : [],
    [onFetchPhotoCandidates, activeAuditItem, showCandidatesFor, effectiveAuditQuery, auditPackaging]
  );

  const auditCandidates = onFetchPhotoCandidates ? (remoteCandidates ?? []) : localAuditCandidates;
  const visibleAuditCandidates = useMemo(
    () => auditCandidates.filter((cand) => cand.source === 'studio' || !failedCandidateIds[cand.id]),
    [auditCandidates, failedCandidateIds]
  );
  const hiddenBrokenCandidateCount = auditCandidates.length - visibleAuditCandidates.length;
  const cleanup = useMemo(() => previewInventoryCleanup(items), [items]);

  const presentStores = useMemo(
    () =>
      Array.from(new Set(items.map((i) => i.store).filter((s): s is string => Boolean(s)))).sort((a, b) =>
        a.localeCompare(b, 'de')
      ),
    [items]
  );
  const presentTags = useMemo(
    () => Array.from(new Set(items.flatMap((i) => i.tags ?? []))).sort((a, b) => a.localeCompare(b, 'de')),
    [items]
  );
  const allStoreSuggestions = useMemo(
    () => Array.from(new Set([...selectedStores, ...EXPANDED_STORE_CATALOG])),
    [selectedStores]
  );
  const allTagSuggestions = useMemo(
    () => Array.from(new Set([...INVENTORY_TAG_SUGGESTIONS, ...customTags])),
    [customTags]
  );
  const activeExtraFilterCount =
    (locationFilter !== 'Alle' ? 1 : 0) +
    (storeFilter !== 'Alle' ? 1 : 0) +
    (tagFilter !== 'Alle' ? 1 : 0);

  function handleSelectSort(nextKey: InventorySortKey) {
    if (nextKey === sortBy) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(nextKey);
      setSortDir(DEFAULT_SORT_DIR[nextKey]);
    }
  }

  const stapleChecks = useMemo(
    () => evaluateStapleRules(stapleRules, items),
    [stapleRules, items]
  );
  const lowStaplesCount = stapleChecks.filter((s) => s.isLow).length;

  const filteredItems = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const list = items.filter((it) => {
      const m = metricsById.get(it.id) ?? computeStockMetrics(it);
      if (scopeFilter !== 'all' && (it.scope ?? 'household') !== scopeFilter) return false;
      if (q) {
        const hay = `${it.name} ${it.category} ${it.storageLocation ?? ''} ${it.store ?? ''} ${(it.tags ?? []).join(' ')} ${it.notes ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (statusFilter === 'only_open') {
        if (!m.hasOpened) return false;
      } else if (statusFilter === 'only_leftovers') {
        if (!m.isLeftover) return false;
      } else if (statusFilter === 'multi_pack') {
        if (m.totalUnits < 2) return false;
      } else if (statusFilter !== 'Alle' && (urgencyById.get(it.id)?.status ?? getEffectiveUrgencyStatus(it)) !== statusFilter) {
        return false;
      }
      if (catFilter !== 'Alle' && it.category !== catFilter) return false;
      if (locationFilter !== 'Alle' && (it.storageLocation ?? '—') !== locationFilter) return false;
      if (storeFilter !== 'Alle' && (!it.store || !storeMatches(it.store, storeFilter))) return false;
      if (tagFilter !== 'Alle' && !(it.tags ?? []).includes(tagFilter)) return false;
      return true;
    });

    const factor = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      const ma = metricsById.get(a.id) ?? computeStockMetrics(a);
      const mb = metricsById.get(b.id) ?? computeStockMetrics(b);
      let cmp = 0;
      switch (sortBy) {
        case 'urgency':
          cmp =
            (urgencyById.get(a.id)?.rank ?? 2) - (urgencyById.get(b.id)?.rank ?? 2) ||
            (ma.effectiveExpiry || '9999-12-31').localeCompare(mb.effectiveExpiry || '9999-12-31');
          break;
        case 'expiry':
          cmp = (ma.effectiveExpiry || '9999-12-31').localeCompare(mb.effectiveExpiry || '9999-12-31');
          break;
        case 'name':
          cmp = a.name.localeCompare(b.name, 'de');
          break;
        case 'quantity':
          cmp = (ma.totalUnits || a.quantity) - (mb.totalUnits || b.quantity);
          break;
        case 'total_amount':
          cmp = ma.sortableTotalAmount - mb.sortableTotalAmount;
          break;
        case 'open_count':
          cmp = ma.openCount - mb.openCount;
          break;
        case 'category':
          cmp = a.category.localeCompare(b.category, 'de');
          break;
        case 'location':
          cmp = (a.storageLocation || 'zzz').localeCompare(b.storageLocation || 'zzz', 'de');
          break;
        case 'store':
          cmp = (a.store || 'zzz').localeCompare(b.store || 'zzz', 'de');
          break;
        case 'price':
          cmp =
            (a.priceEur ?? Number.POSITIVE_INFINITY) - (b.priceEur ?? Number.POSITIVE_INFINITY);
          break;
        case 'shelf_life':
          cmp = a.shelfLifeDays - b.shelfLifeDays;
          break;
        case 'added_at':
          cmp = a.addedAt.localeCompare(b.addedAt) || a.id.localeCompare(b.id);
          break;
      }
      return cmp * factor || a.name.localeCompare(b.name, 'de');
    });
  }, [items, metricsById, urgencyById, scopeFilter, deferredSearch, statusFilter, catFilter, locationFilter, storeFilter, tagFilter, sortBy, sortDir]);

  useEffect(() => {
    setVisibleLimit(INVENTORY_PAGE_SIZE);
  }, [scopeFilter, deferredSearch, statusFilter, catFilter, locationFilter, storeFilter, tagFilter, sortBy, sortDir, viewStyle]);

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleLimit),
    [filteredItems, visibleLimit]
  );
  const remainingCount = Math.max(0, filteredItems.length - visibleItems.length);

  const counts = useMemo(() => {
    let urgent = 0;
    let soon = 0;
    let openItems = 0;
    for (const it of items) {
      const eff = getEffectiveUrgencyStatus(it);
      if (eff === 'Kritisch (1-2 Tage)') urgent += 1;
      else if (eff === 'Bald (diese Woche)') soon += 1;
      if ((metricsById.get(it.id) ?? computeStockMetrics(it)).hasOpened) openItems += 1;
    }
    return { total: items.length, urgent, soon, openItems };
  }, [items, metricsById]);

  function replaceItem(id: string, next: InventoryItem | null) {
    onUpdateItems((prev) => prev.flatMap((it) => (it.id === id ? (next ? [next] : []) : [it])));
  }

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const rawClean = newName.trim().replace(/\s+/g, ' ');
    if (!rawClean) {
      setFormError('Bitte gib einen Produktnamen ein.');
      return;
    }
    const cleanName = newPackaging !== 'auto' ? applyPackagingTagToName(rawClean, newPackaging) : rawClean;
    const qty = Math.max(0.1, parseGermanFloat(newQty, 1));
    const days = Math.max(1, Math.min(730, Number.parseInt(newDays, 10) || 14));
    const expiresAt = computeExpiresAt(days, new Date(`${todayIso}T12:00:00Z`));
    const hasBrand = detectKnownBrands(cleanName).length > 0;
    const parsedPrice = parseGermanFloat(newPrice, 0);
    const afterOpenDays =
      Number.parseInt(newOpenDays, 10) > 0
        ? Number.parseInt(newOpenDays, 10)
        : suggestShelfLifeAfterOpen(cleanName, newCategory) || defaultOpenShelfLifeDays;
    const rawAmount = newAmount.trim();
    const unitCheck = validateItemUnit(cleanName, rawAmount, newCategory);
    if (unitCheck.severity === 'error') {
      setFormError(unitCheck.message ?? 'Bitte eine gültige Einheit für dieses Produkt eingeben.');
      return;
    }
    const normAmount = normalizeAmountWithFillTag(rawAmount);

    let entry: InventoryItem = {
      id: `inv-${Date.now()}`,
      name: cleanName,
      quantity: Math.round(qty * 100) / 100,
      amount: normAmount,
      category: newCategory,
      status: statusFromExpiry(expiresAt, todayIso),
      shelfLifeDays: days,
      expiresAt,
      iconKey: resolveIngredientIconKey(cleanName),
      photoVerified: !hasBrand,
      addedAt: todayIso,
      ...(newLocation ? { storageLocation: newLocation as StorageLocation } : {}),
      ...(newStore.trim() ? { store: newStore.trim() } : {}),
      ...(parsedPrice > 0 ? { priceEur: Math.round(parsedPrice * 100) / 100 } : {}),
      ...(newTags.length > 0 ? { tags: [...newTags] } : {}),
      ...(newNotes.trim() ? { notes: newNotes.trim() } : {}),
      scope: defaultScope,
    };

    const spec = parsePackSpec(normAmount);
    if (newAddMode === 'one_open') {
      const totalPacks = Math.max(1, Math.round(qty));
      const fillPct = Math.max(5, Math.min(100, Number.parseInt(newOpenFill, 10) || 75));
      const openExp = computeExpiresAt(Math.min(days, afterOpenDays), new Date(`${todayIso}T12:00:00Z`));
      const stock: ItemStock = {
        packSize: spec.packSize,
        packUnit: spec.packUnit,
        sealedCount: Math.max(0, totalPacks - 1),
        openUnits: [
          {
            id: `open-${Date.now()}`,
            fillPercent: fillPct,
            unit: spec.packUnit,
            openedAt: todayIso,
            expiresAt: openExp,
          },
        ],
        shelfLifeAfterOpenDays: afterOpenDays,
      };
      entry = syncItemWithStock(entry, stock, todayIso);
    } else if (newAddMode === 'leftover') {
      const portions = Math.max(0.5, parseGermanFloat(newPortions, 2));
      const stock: ItemStock = {
        sealedCount: 0,
        openUnits: [],
        isLeftover: true,
        portions,
        looseAmount: spec.packSize,
        looseUnit: spec.packUnit,
        shelfLifeAfterOpenDays: Math.min(days, 3),
      };
      entry = syncItemWithStock(entry, stock, todayIso);
    } else if (!Number.isInteger(qty)) {
      const whole = Math.floor(qty);
      const fracPct = Math.max(5, Math.round((qty - whole) * 100));
      const openExp = computeExpiresAt(Math.min(days, afterOpenDays), new Date(`${todayIso}T12:00:00Z`));
      entry = syncItemWithStock(
        entry,
        {
          packSize: spec.packSize,
          packUnit: spec.packUnit,
          sealedCount: whole,
          openUnits: [
            {
              id: `open-${Date.now()}`,
              fillPercent: fracPct,
              unit: spec.packUnit,
              openedAt: todayIso,
              expiresAt: openExp,
            },
          ],
          shelfLifeAfterOpenDays: afterOpenDays,
        },
        todayIso
      );
    }

    const catMatch = findLocalCatalogMatch(cleanName);
    const immediatePhoto =
      catMatch?.imageUrl ||
      resolveProductPhotoUrl(cleanName, entry.iconKey, normAmount, newPackaging);
    if (immediatePhoto) {
      entry = {
        ...entry,
        customImageDataUrl: immediatePhoto,
        barcode: catMatch?.ean || entry.barcode,
        photoVerified: Boolean(catMatch?.imageUrl) || !hasBrand,
      };
    }

    onUpdateItems((prev) => [entry, ...prev]);
    if (!catMatch?.imageUrl && onAutoFindItemPhoto) {
      onAutoFindItemPhoto(entry);
    }
    setNewName('');
    setNewQty('1');
    setNewAmount('');
    setNewPackaging('auto');
    setNewAddMode('sealed');
    setNewOpenFill('75');
    setNewDays('240');
    setDaysManuallyEdited(false);
    setNewLocation('');
    setNewStore('');
    setNewPrice('');
    setNewOpenDays('');
    setOpenDaysManuallyEdited(false);
    setNewTags([]);
    setNewNotes('');
    setFormError('');
  }

  function handleQuickOpen(item: InventoryItem) {
    setQuickOpenId((prev) => (prev === item.id ? null : item.id));
  }

  function openPhotoPickerForItem(item: InventoryItem) {
    const explicit = (detectContainerKind(item.name, false) as PackagingKind | '') || 'auto';
    setActiveSubTab('audit');
    setManualAuditItemId(item.id);
    setAuditTargetId(item.id);
    setAuditQuery(item.name);
    setAuditEan(item.barcode ?? '');
    setAuditPackaging(explicit);
    setShowCandidatesFor(item.id);
    void loadCandidatesFor(item, item.name, explicit, item.barcode ?? '');
    setTimeout(() => {
      auditSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 30);
  }

  function addCatalogEntryToInventory(entry: CatalogEntry) {
    const days = Math.max(1, entry.defaultShelfLifeDays || 14);
    const expiresAt = computeExpiresAt(days, new Date(`${todayIso}T12:00:00Z`));
    const newItem: InventoryItem = {
      id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: entry.name,
      quantity: 1,
      amount: normalizeAmountWithFillTag(entry.quantityLabel || ''),
      category: entry.category,
      status: statusFromExpiry(expiresAt, todayIso),
      shelfLifeDays: days,
      expiresAt,
      iconKey: entry.iconKey || resolveIngredientIconKey(entry.name),
      customImageDataUrl: entry.imageUrl || undefined,
      photoVerified: true,
      addedAt: todayIso,
      store: entry.store || undefined,
      barcode: entry.ean || undefined,
    };
    onUpdateItems((prev) => [newItem, ...prev]);
    setQuickFeedback(`${entry.name} aus dem Produktkatalog hinzugefügt.`);
  }

  async function handleResetToStudioPhoto(item: InventoryItem) {
    if (onClearPhoto) {
      setClearingPhoto(true);
      setCandidateError('');
      try {
        await onClearPhoto(item.id);
        onUpdateItems((prev) =>
          prev.map((it) => (it.id === item.id ? { ...it, customImageDataUrl: undefined, photoVerified: true } : it))
        );
        setQuickFeedback(`${item.name} nutzt wieder das Studio-Foto.`);
      } catch (err) {
        setCandidateError(err instanceof Error ? err.message : 'Foto konnte nicht zurückgesetzt werden.');
      } finally {
        setClearingPhoto(false);
      }
      return;
    }
    patchItem(item.id, { customImageDataUrl: undefined, photoVerified: true });
    setQuickFeedback(`${item.name} nutzt wieder das Studio-Foto.`);
  }

  function patchItem(id: string, patch: Partial<InventoryItem>) {
    onUpdateItems((prev) =>
      prev.map((it) => {
        if (it.id !== id) return it;
        const merged = { ...it, ...patch };
        if (patch.name !== undefined && patch.iconKey === undefined) {
          merged.iconKey = resolveIngredientIconKey(patch.name);
        }
        if (patch.amount !== undefined) {
          merged.amount = normalizeAmountWithFillTag(patch.amount);
        }
        if (patch.expiresAt !== undefined && patch.expiresAt.length >= 10) {
          merged.status = statusFromExpiry(patch.expiresAt, todayIso);
        }
        return merged;
      })
    );
  }

  async function handleAuditUpload(item: InventoryItem, file: File | undefined) {
    if (!file) return;
    if (onUploadPhoto) {
      setUploadingPhoto(true);
      setCandidateError('');
      try {
        const nextUrl = await onUploadPhoto(item.id, file);
        onUpdateItems((prev) =>
          prev.map((it) => (it.id === item.id ? { ...it, customImageDataUrl: nextUrl, photoVerified: true } : it))
        );
        setShowCandidatesFor(null);
        setManualAuditItemId(null);
        setQuickFeedback(`Foto für ${item.name} dauerhaft im Produktkatalog gespeichert.`);
      } catch (err) {
        setCandidateError(err instanceof Error ? err.message : 'Upload fehlgeschlagen.');
      } finally {
        setUploadingPhoto(false);
      }
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        upsertLocalCatalogEntry({
          ean: item.barcode,
          name: item.name,
          quantityLabel: item.amount,
          category: item.category,
          store: item.store,
          defaultShelfLifeDays: item.shelfLifeDays,
          imageUrl: reader.result,
          imageSource: 'manual',
          verified: true,
        });
        patchItem(item.id, { customImageDataUrl: reader.result, photoVerified: true });
        setShowCandidatesFor(null);
        setManualAuditItemId(null);
        setQuickFeedback(`Foto für ${item.name} im Produktkatalog gespeichert.`);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handlePickCandidate(item: InventoryItem, cand: PhotoCandidate) {
    if (onPickPhotoCandidate && cand.imageUrl) {
      setPickingId(cand.id);
      setCandidateError('');
      try {
        const nextUrl = await onPickPhotoCandidate(item.id, cand.imageUrl);
        onUpdateItems((prev) =>
          prev.map((it) =>
            it.id === item.id
              ? { ...it, customImageDataUrl: nextUrl, photoVerified: true, barcode: cand.ean || it.barcode }
              : it
          )
        );
        setShowCandidatesFor(null);
        setManualAuditItemId(null);
        setQuickFeedback(`Foto für ${item.name} übernommen und im Katalog gemerkt.`);
      } catch (err) {
        setCandidateError(err instanceof Error ? err.message : 'Bild konnte nicht übernommen werden.');
      } finally {
        setPickingId(null);
      }
      return;
    }
    if (!serverMode && cand.imageUrl) {
      upsertLocalCatalogEntry({
        ean: cand.ean || item.barcode,
        name: item.name,
        brand: cand.brand,
        quantityLabel: cand.quantity || item.amount,
        category: item.category,
        store: item.store,
        defaultShelfLifeDays: item.shelfLifeDays,
        imageUrl: cand.imageUrl,
        imageSource: cand.source,
        verified: true,
      });
    }
    patchItem(item.id, {
      iconKey: cand.iconKey,
      customImageDataUrl: cand.imageUrl,
      barcode: cand.ean || item.barcode,
      photoVerified: true,
    });
    setShowCandidatesFor(null);
    setManualAuditItemId(null);
  }

  function handleSaveTableEdits() {
    const ids = Object.keys(tableDraft);
    if (ids.length === 0) return;
    onUpdateItems((prev) =>
      prev.map((it) => {
        const draft = tableDraft[it.id];
        if (!draft) return it;
        const nextAmt = draft.amount !== undefined ? normalizeAmountWithFillTag(draft.amount) : it.amount;
        const nextExp = draft.expiresAt ?? it.expiresAt;
        return {
          ...it,
          ...draft,
          amount: nextAmt,
          status: statusFromExpiry(nextExp, todayIso),
        };
      })
    );
    setTableDraft({});
  }

  function renderSortHeader(key: InventorySortKey, label: string, extraClass = '') {
    const active = sortBy === key;
    return (
      <th className={`py-2.5 px-3 font-medium ${extraClass}`}>
        <button
          type="button"
          onClick={() => handleSelectSort(key)}
          className={`inline-flex items-center gap-1 hover:text-[#F5EFF3] transition-colors ${
            active ? 'text-[#DE6B9C]' : 'text-[#A896A3]'
          }`}
        >
          <span>{label}</span>
          {active && (sortDir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
        </button>
      </th>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
            Vorrat
          </h1>
          <p className="mt-1 text-sm text-[#CFC1CB] tabular-nums">
            {counts.total} Artikel ·{' '}
            <span className="text-[#E66A6A] font-medium">{counts.urgent} kritisch</span> ·{' '}
            <span className="text-[#E4B45C] font-medium">{counts.soon} diese Woche</span>
            {counts.openItems > 0 && (
              <span className="text-[#A896A3]"> · {counts.openItems} geöffnet</span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {inventoryHistory && onUndoInventory && onRedoInventory && (
            <InventoryHistoryControls
              history={inventoryHistory}
              onUndo={onUndoInventory}
              onRedo={onRedoInventory}
              onJumpToPast={onJumpInventoryPast}
              onJumpToFuture={onJumpInventoryFuture}
              onClearHistory={onClearInventoryHistory}
              align="right"
            />
          )}
          <button
            type="button"
            onClick={() => setCatalogModalOpen(true)}
            className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 hover:border-[#C94B82]/55 text-xs font-medium text-[#F5EFF3]"
          >
            <BookMarked className="w-3.5 h-3.5 text-[#DE6B9C]" />
            Katalog
          </button>
          {onEnrichImages && (
            <button
              type="button"
              disabled={enriching}
              onClick={async () => {
                setEnriching(true);
                setEnrichMsg('Prüfe eindeutige Produktfotos …');
                try {
                  const summary = await onEnrichImages();
                  setEnrichMsg(summary);
                } catch (err) {
                  setEnrichMsg(err instanceof Error ? err.message : 'Bildersuche fehlgeschlagen.');
                } finally {
                  setEnriching(false);
                }
              }}
              className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 hover:border-[#C94B82]/50 disabled:opacity-60 text-xs font-medium text-[#F5EFF3]"
            >
              <ImageDown className="w-3.5 h-3.5 text-[#DE6B9C]" />
              {enriching ? 'Prüfe …' : 'Bilder nachladen'}
            </button>
          )}
          {onChangeDisplay && (
            <DisplayOptionsMenu
              section="inventory"
              display={display}
              onChangeDisplay={onChangeDisplay}
            />
          )}
          <div
            className="inline-flex items-center rounded-lg bg-[#1D1620] p-1 border border-[#F5EFF3]/10"
            role="group"
            aria-label="Vorratsansicht"
          >
            {(
              [
                ['photos', 'Mini-Fotos'],
                ['compact', 'Ohne Fotos'],
                ['table', 'Tabelle'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => onChangeView(key)}
                aria-pressed={viewStyle === key}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  viewStyle === key
                    ? 'bg-[#6D214F] text-[#F5EFF3]'
                    : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {enrichMsg && (
        <p role="status" className="text-xs text-[#6EC494]">
          {enrichMsg}
        </p>
      )}
      {quickFeedback && (
        <div role="status" className="flex items-center justify-between gap-2 text-xs text-[#6EC494]">
          <span>{quickFeedback}</span>
          <div className="flex items-center gap-2 shrink-0">
            {inventoryHistory && onUndoInventory && inventoryHistory.past.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onUndoInventory();
                  setQuickFeedback('');
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#6D214F]/45 hover:bg-[#6D214F] border border-[#C94B82]/45 text-[#F5EFF3] font-medium"
              >
                <Undo2 className="w-3 h-3" />
                <span>Rückgängig</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setQuickFeedback('')}
              className="text-[#A896A3] hover:text-[#F5EFF3]"
              aria-label="Hinweis schließen"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <SubTabBar
        ariaLabel="Vorrats-Bereiche"
        items={[
          { key: 'stock', label: 'Aktiver Vorrat', badge: counts.total },
          {
            key: 'audit',
            label: 'Foto-Prüfung & Katalog',
            badge: unverifiedItems.length > 0 ? unverifiedItems.length : undefined,
          },
          {
            key: 'staples',
            label: 'Grundvorrat & Haushalt',
            badge:
              lowStaplesCount + cleanup.normalizedCount + cleanup.mergeRemoveCount > 0
                ? lowStaplesCount + cleanup.normalizedCount + cleanup.mergeRemoveCount
                : undefined,
          },
        ]}
        active={activeSubTab}
        onChange={setActiveSubTab}
        rightSlot={
          activeSubTab === 'stock' && (
            <div className="flex items-center gap-2">
              <select
                aria-label="Bereich filtern"
                value={scopeFilter}
                onChange={(e) => setScopeFilter(e.target.value as 'all' | ScopeMode)}
                className="h-8 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 px-2 text-xs text-[#F5EFF3]"
              >
                <option value="all">Alle Bereiche</option>
                <option value="household">Nur Haushalt</option>
                <option value="private">Nur Privat</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  setBulkMode((v) => !v);
                  setSelectedIds({});
                  setConfirmBulkDelete(false);
                }}
                aria-pressed={bulkMode}
                className={`h-8 px-2.5 rounded-lg border text-xs font-medium ${
                  bulkMode
                    ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                    : 'bg-[#1D1620] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                }`}
              >
                Mehrfachauswahl
              </button>
            </div>
          )
        }
      />

      {/* Quick Manual Add (clean single row, optional advanced panel) */}
      {activeSubTab === 'stock' && (
        <form
          onSubmit={handleAdd}
          noValidate
          className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3"
          aria-label="Neuen Artikel zum Vorrat hinzufügen"
        >
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-6 lg:col-span-4">
            <label htmlFor="add-name" className="block text-xs font-medium text-[#CFC1CB] mb-1">
              Produkt
            </label>
            <input
              id="add-name"
              type="text"
              value={newName}
              onChange={(e) => {
                setNewName(e.target.value);
                if (formError) setFormError('');
              }}
              placeholder="z. B. Jasminreis, Tomatenmark oder Curry-Rest"
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
            />
          </div>
          <div className="grid grid-cols-2 sm:col-span-6 lg:col-span-2 gap-2">
            <div>
              <label htmlFor="add-qty" className="block text-xs font-medium text-[#CFC1CB] mb-1">
                Anzahl
              </label>
              <input
                id="add-qty"
                type="number"
                step="0.5"
                min="0.1"
                value={newQty}
                onChange={(e) => setNewQty(e.target.value)}
                className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3] tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="add-amount" className="block text-xs font-medium text-[#CFC1CB] mb-1">
                Größe
              </label>
              <input
                id="add-amount"
                type="text"
                value={newAmount}
                onChange={(e) => {
                  setNewAmount(e.target.value);
                  if (formError) setFormError('');
                }}
                placeholder={classifyUnitStandard(newName, newCategory).suggestedAmount || '500 g'}
                className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
              />
            </div>
          </div>
          <div className="sm:col-span-5 lg:col-span-2">
            <label htmlFor="add-cat" className="block text-xs font-medium text-[#CFC1CB] mb-1">
              Kategorie
            </label>
            <select
              id="add-cat"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as InventoryCategory)}
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
            >
              {INVENTORY_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2 lg:col-span-1">
            <label htmlFor="add-days" className="block text-xs font-medium text-[#CFC1CB] mb-1">
              Tage
            </label>
            <input
              id="add-days"
              type="number"
              min="1"
              max="730"
              value={newDays}
              onChange={(e) => {
                setNewDays(e.target.value);
                setDaysManuallyEdited(true);
              }}
              title={shelfSuggestion.reason}
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-sm text-[#F5EFF3] tabular-nums"
            />
          </div>
          <div className="sm:col-span-5 lg:col-span-3 flex gap-2">
            <button
              type="button"
              onClick={() => setShowAddOptions((v) => !v)}
              aria-expanded={showAddOptions}
              className={`h-10 px-2.5 inline-flex items-center gap-1 rounded-lg border text-xs font-medium shrink-0 transition-colors ${
                showAddOptions
                  ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                  : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
              }`}
            >
              <span>Optionen</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showAddOptions ? 'rotate-180' : ''}`} />
            </button>
            <button
              type="submit"
              className="flex-1 h-10 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-[#F5EFF3] text-sm font-semibold px-3 transition-colors"
            >
              <Plus className="w-4 h-4" />
              Hinzufügen
            </button>
          </div>
        </div>

        {showAddOptions && (
          <div className="pt-3 border-t border-[#F5EFF3]/[0.08] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
              <div className="sm:col-span-3">
                <label htmlFor="add-mode" className="block text-[11px] text-[#A896A3] mb-1">
                  Zustand
                </label>
                <select
                  id="add-mode"
                  value={newAddMode}
                  onChange={(e) => setNewAddMode(e.target.value as AddMode)}
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                >
                  <option value="sealed">Alle ungeöffnet</option>
                  <option value="one_open">1 davon bereits geöffnet</option>
                  <option value="leftover">Gekochter Rest (Portionen)</option>
                </select>
              </div>
              {newAddMode === 'one_open' && (
                <div className="sm:col-span-2">
                  <label htmlFor="add-open-fill" className="block text-[11px] text-[#A896A3] mb-1">
                    Füllstand Anbruch (%)
                  </label>
                  <input
                    id="add-open-fill"
                    type="number"
                    min={5}
                    max={100}
                    step={5}
                    value={newOpenFill}
                    onChange={(e) => setNewOpenFill(e.target.value)}
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                  />
                </div>
              )}
              {newAddMode === 'leftover' && (
                <div className="sm:col-span-2">
                  <label htmlFor="add-portions" className="block text-[11px] text-[#A896A3] mb-1">
                    Portionen
                  </label>
                  <input
                    id="add-portions"
                    type="text"
                    inputMode="decimal"
                    value={newPortions}
                    onChange={(e) => setNewPortions(e.target.value)}
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                  />
                </div>
              )}
              <div className="sm:col-span-2">
                <label htmlFor="add-packaging" className="block text-[11px] text-[#A896A3] mb-1">
                  Verpackung
                </label>
                <select
                  id="add-packaging"
                  value={newPackaging}
                  onChange={(e) => setNewPackaging(e.target.value as PackagingKind)}
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                >
                  {PACKAGING_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="add-location" className="block text-[11px] text-[#A896A3] mb-1">
                  Lagerort
                </label>
                <select
                  id="add-location"
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                >
                  <option value="">Optional</option>
                  {STORAGE_LOCATIONS.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </div>
              <div className={newAddMode === 'sealed' ? 'sm:col-span-3' : 'sm:col-span-3'}>
                <label htmlFor="add-store" className="block text-[11px] text-[#A896A3] mb-1">
                  Markt / Quelle
                </label>
                <input
                  id="add-store"
                  type="text"
                  list="add-store-suggestions"
                  value={newStore}
                  onChange={(e) => setNewStore(e.target.value)}
                  placeholder="z. B. Go Asia"
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                />
                <datalist id="add-store-suggestions">
                  {allStoreSuggestions.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="add-price" className="block text-[11px] text-[#A896A3] mb-1">
                  Preis (€)
                </label>
                <input
                  id="add-price"
                  type="text"
                  inputMode="decimal"
                  value={newPrice}
                  onChange={(e) => setNewPrice(e.target.value)}
                  placeholder="2,49"
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="add-open-days" className="block text-[11px] text-[#A896A3] mb-1">
                  Offen haltbar (T.)
                </label>
                <input
                  id="add-open-days"
                  type="number"
                  min={1}
                  max={730}
                  value={newOpenDays}
                  onChange={(e) => {
                    setNewOpenDays(e.target.value);
                    setOpenDaysManuallyEdited(e.target.value.trim().length > 0);
                  }}
                  placeholder={String(shelfSuggestion.afterOpenDays)}
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                />
              </div>
              <div className="sm:col-span-8">
                <label htmlFor="add-notes" className="block text-[11px] text-[#A896A3] mb-1">
                  Notiz
                </label>
                <input
                  id="add-notes"
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="z. B. Go Asia Sale-Vorrat, scharf …"
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#A896A3] pt-1">
              <span>
                MHD-Vorschlag: <span className="text-[#E6D9E2]">{shelfSuggestion.reason}</span> (nach Öffnung ca. {shelfSuggestion.afterOpenDays} T.)
              </span>
              {(daysManuallyEdited || openDaysManuallyEdited) && (
                <button
                  type="button"
                  onClick={() => {
                    setDaysManuallyEdited(false);
                    setOpenDaysManuallyEdited(false);
                    setNewDays(String(shelfSuggestion.shelfLifeDays));
                    setNewOpenDays(String(shelfSuggestion.afterOpenDays));
                  }}
                  className="text-[#E682AA] hover:text-[#F5EFF3] font-medium underline underline-offset-2"
                >
                  Vorschlag übernehmen
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-[#A896A3] mr-1">Tags:</span>
              {allTagSuggestions.map((tag) => {
                const active = newTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() =>
                      setNewTags((prev) =>
                        prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
                      )
                    }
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
            </div>
          </div>
        )}

        {(() => {
          const liveUnitCheck = newName.trim()
            ? validateItemUnit(newName.trim(), newAmount.trim(), newCategory)
            : null;
          const liveProfile = newName.trim() ? classifyUnitStandard(newName.trim(), newCategory) : null;
          const showSuggestionRow =
            formError ||
            (liveUnitCheck && (liveUnitCheck.severity === 'error' || (newName.trim() && !newAmount.trim() && liveProfile?.quickAmountPresets.length)));
          if (!showSuggestionRow) return null;
          return (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {(formError || liveUnitCheck?.message) && (
                <span
                  role={formError || liveUnitCheck?.severity === 'error' ? 'alert' : 'status'}
                  className={
                    formError || liveUnitCheck?.severity === 'error'
                      ? 'text-[#E66A6A]'
                      : 'text-[#A896A3]'
                  }
                >
                  {formError || liveUnitCheck?.message}
                </span>
              )}
              {liveProfile && liveProfile.family !== 'generic' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {liveUnitCheck?.suggestedAmount && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewAmount(liveUnitCheck.suggestedAmount ?? '');
                        setFormError('');
                      }}
                      className="rounded-md border border-[#C94B82]/50 bg-[#6D214F]/35 px-2 py-0.5 text-[11px] font-medium text-[#F5EFF3] hover:bg-[#6D214F]/60"
                    >
                      Korrigieren: {liveUnitCheck.suggestedAmount}
                    </button>
                  )}
                  {liveProfile.quickAmountPresets
                    .filter((p) => p !== liveUnitCheck?.suggestedAmount)
                    .slice(0, 3)
                    .map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setNewAmount(preset);
                          setFormError('');
                        }}
                        className="rounded-md border border-[#F5EFF3]/15 bg-[#241B28] px-2 py-0.5 text-[11px] text-[#CFC1CB] hover:border-[#C94B82]/50 hover:text-[#F5EFF3]"
                      >
                        {preset}
                      </button>
                    ))}
                </div>
              )}
            </div>
          );
        })()}
        </form>
      )}

      {/* Surfaced Photo Audit Queue */}
      {activeSubTab === 'audit' && activeAuditItem && (
        <section
          ref={auditSectionRef}
          aria-label="Foto-Prüfung für Markenartikel"
          className="rounded-xl bg-[#1D1620] border border-[#C94B82]/35 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <ProductGlyph
                iconKey={activeAuditItem.iconKey}
                customImageDataUrl={activeAuditItem.customImageDataUrl}
                label={activeAuditItem.name}
                amount={activeAuditItem.amount}
                category={activeAuditItem.category}
                storageLocation={activeAuditItem.storageLocation}
                size="sm"
                zoomable
              />
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-[#F5EFF3]">
                  {manualAuditItem
                    ? `Foto ändern — ${activeAuditItem.name}`
                    : `Foto-Prüfung (${unverifiedItems.length} offen) — ${activeAuditItem.name}`}
                </h2>
                <p className="text-xs text-[#CFC1CB]">
                  {(() => {
                    const lbl = getPackagingLabel(
                      detectContainerKind(`${activeAuditItem.name} ${activeAuditItem.amount}`, true)
                    );
                    return lbl
                      ? `Erkannte Verpackung: ${lbl} · Marken- & Verpackungsabgleich verhindert Fehlzuordnungen.`
                      : 'Verpackungs- und Markenabgleich schützt vor Fehlzuordnungen (z. B. Tube statt Dose).';
                  })()}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const isOpen = showCandidatesFor === activeAuditItem.id;
                  if (isOpen) {
                    setShowCandidatesFor(null);
                    return;
                  }
                  const explicit = (detectContainerKind(activeAuditItem.name, false) as PackagingKind | '') || 'auto';
                  setAuditQuery(activeAuditItem.name);
                  setAuditEan(activeAuditItem.barcode ?? '');
                  setAuditPackaging(explicit);
                  setShowCandidatesFor(activeAuditItem.id);
                  void loadCandidatesFor(activeAuditItem, activeAuditItem.name, explicit, activeAuditItem.barcode ?? '');
                }}
                className="h-9 px-3 rounded-lg border border-[#F5EFF3]/15 bg-[#241B28] hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3]"
              >
                {showCandidatesFor === activeAuditItem.id ? 'Kandidaten ausblenden' : 'Kandidaten prüfen'}
              </button>
              {activeAuditItem.customImageDataUrl && (
                <button
                  type="button"
                  disabled={clearingPhoto}
                  onClick={() => void handleResetToStudioPhoto(activeAuditItem)}
                  className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border border-[#F5EFF3]/12 bg-[#241B28] hover:border-[#E4B45C]/50 disabled:opacity-60 text-xs text-[#CFC1CB] hover:text-[#F5EFF3]"
                  title="Auf einheitliches Studio-Foto zurücksetzen"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {clearingPhoto ? 'Setze zurück …' : 'Studio-Foto'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  patchItem(activeAuditItem.id, { photoVerified: true });
                  setShowCandidatesFor(null);
                  setAuditTargetId(null);
                  setManualAuditItemId(null);
                }}
                className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3]"
              >
                <Check className="w-3.5 h-3.5" />
                Aktuelles Foto passt
              </button>
              {manualAuditItem ? (
                <button
                  type="button"
                  onClick={() => {
                    setManualAuditItemId(null);
                    setShowCandidatesFor(null);
                  }}
                  aria-label="Foto-Auswahl schließen"
                  className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : (
                unverifiedItems.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const idx = unverifiedItems.findIndex((i) => i.id === activeAuditItem.id);
                      const next = unverifiedItems[(idx + 1) % unverifiedItems.length];
                      setAuditTargetId(next.id);
                      setAuditQuery(next.name);
                      setAuditEan(next.barcode ?? '');
                      setAuditPackaging((detectContainerKind(next.name, false) as PackagingKind | '') || 'auto');
                      setShowCandidatesFor(null);
                    }}
                    className="h-9 px-2.5 text-xs text-[#CFC1CB] hover:text-[#F5EFF3]"
                  >
                    Nächster
                  </button>
                )
              )}
            </div>
          </div>

          {showCandidatesFor === activeAuditItem.id && (
            <div className="pt-3 border-t border-[#F5EFF3]/10 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="audit-search" className="sr-only">
                  Suchbegriff verfeinern
                </label>
                <input
                  id="audit-search"
                  type="text"
                  value={auditQuery}
                  onChange={(e) => setAuditQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && onFetchPhotoCandidates) {
                      e.preventDefault();
                      void loadCandidatesFor(activeAuditItem, auditQuery, auditPackaging, auditEan);
                    }
                  }}
                  className="flex-1 min-w-[160px] h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3]"
                  placeholder="Suchbegriff verfeinern …"
                />
                <label htmlFor="audit-ean" className="sr-only">
                  EAN-Barcode (optional)
                </label>
                <input
                  id="audit-ean"
                  type="text"
                  inputMode="numeric"
                  value={auditEan}
                  onChange={(e) => setAuditEan(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && onFetchPhotoCandidates) {
                      e.preventDefault();
                      void loadCandidatesFor(activeAuditItem, auditQuery, auditPackaging, auditEan);
                    }
                  }}
                  className="w-36 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                  placeholder="EAN (optional)"
                />
                <label htmlFor="audit-packaging" className="sr-only">
                  Verpackungsart für Fotosuche
                </label>
                <select
                  id="audit-packaging"
                  value={auditPackaging}
                  onChange={(e) => {
                    const nextPkg = e.target.value as PackagingKind;
                    setAuditPackaging(nextPkg);
                    if (onFetchPhotoCandidates) {
                      void loadCandidatesFor(activeAuditItem, auditQuery, nextPkg, auditEan);
                    }
                  }}
                  className="h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                >
                  {PACKAGING_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.value === 'auto' ? 'Verpackung: Auto' : opt.label}
                    </option>
                  ))}
                </select>
                {onFetchPhotoCandidates && (
                  <>
                    <button
                      type="button"
                      disabled={candidatesLoading}
                      onClick={() => void loadCandidatesFor(activeAuditItem, auditQuery, auditPackaging, auditEan)}
                      className="h-9 px-3 rounded-lg bg-[#6D214F] hover:bg-[#82285f] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3]"
                    >
                      {candidatesLoading ? 'Suche …' : 'Suchen'}
                    </button>
                    {detectKnownBrands(auditQuery).length > 0 && (
                      <button
                        type="button"
                        disabled={candidatesLoading}
                        onClick={() => {
                          let stripped = auditQuery;
                          for (const brand of detectKnownBrands(auditQuery)) {
                            stripped = stripped.replace(new RegExp(`\\b${brand.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}\\b`, 'gi'), ' ');
                          }
                          const nextQ = stripped.replace(/\s+/g, ' ').trim() || auditQuery;
                          setAuditQuery(nextQ);
                          void loadCandidatesFor(activeAuditItem, nextQ, auditPackaging, auditEan);
                        }}
                        className="h-9 px-2.5 rounded-lg border border-[#F5EFF3]/15 bg-[#241B28] hover:border-[#C94B82]/50 disabled:opacity-60 text-xs text-[#CFC1CB] hover:text-[#F5EFF3]"
                        title="Ohne Markenname breiter suchen"
                      >
                        Ohne Marke
                      </button>
                    )}
                  </>
                )}
                <label
                  title="Vorhandene Bilddatei vom Computer wählen"
                  className={`h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] cursor-pointer ${uploadingPhoto ? 'opacity-60 pointer-events-none' : ''}`}
                >
                  <ImagePlus className="w-3.5 h-3.5 text-[#DE6B9C]" />
                  {uploadingPhoto ? 'Lädt …' : 'Bilddatei'}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingPhoto}
                    className="sr-only"
                    onChange={(e) => {
                      void handleAuditUpload(activeAuditItem, e.target.files?.[0]);
                      e.currentTarget.value = '';
                    }}
                  />
                </label>
              </div>
              <p className="text-[11px] text-[#A896A3]">
                Bestätigte Fotos landen dauerhaft im lokalen Produktkatalog. Neue Produktfotos und Barcode-Scans nimmst du direkt im Handy-Modus auf.
              </p>
              {candidateError && (
                <p role="alert" className="text-xs text-[#E66A6A]">
                  {candidateError}
                </p>
              )}
              {candidatesLoading ? (
                <p className="text-xs text-[#CFC1CB] py-2">
                  Durchsuche deinen Katalog, Angebote, Open*Facts DE und SearXNG …
                </p>
              ) : visibleAuditCandidates.length === 0 ? (
                <p className="text-xs text-[#A896A3] py-2">
                  Keine funktionierenden Bildtreffer geladen — nutze die 78 Studio-Fotos unten, „Ohne Marke“ oder lade ein eigenes Bild hoch.
                </p>
              ) : (
                <>
                  {hiddenBrokenCandidateCount > 0 && (
                    <p className="text-[11px] text-[#A896A3]">
                      {hiddenBrokenCandidateCount} nicht ladbare externe Bildvorschau{hiddenBrokenCandidateCount > 1 ? 'en wurden' : ' wurde'} ausgeblendet.
                    </p>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {visibleAuditCandidates.map((cand) => {
                      const sourceBadgeTone =
                        cand.source === 'catalog'
                          ? 'text-[#6EC494]'
                          : cand.source === 'offer_db'
                            ? 'text-[#DE6B9C]'
                            : cand.source === 'searxng'
                              ? 'text-[#E4B45C]'
                              : cand.source === 'studio'
                                ? 'text-[#8EC5FF]'
                                : 'text-[#CFC1CB]';
                      return (
                        <div
                          key={cand.id}
                          className={`rounded-lg p-3 border flex flex-col justify-between gap-2.5 ${
                            cand.source === 'catalog' || cand.autoVerify
                              ? 'bg-[#241B28] border-[#6EC494]/40'
                              : 'bg-[#17121A] border-[#F5EFF3]/10'
                          }`}
                        >
                          <div className="flex items-start gap-2.5">
                            <ProductGlyph
                              iconKey={cand.iconKey}
                              customImageDataUrl={cand.previewUrl || cand.imageUrl}
                              photoMode={cand.source === 'studio' ? 'all' : undefined}
                              size="md"
                              label={cand.title}
                              amount={cand.quantity}
                              zoomable
                              onImageError={() =>
                                setFailedCandidateIds((prev) =>
                                  prev[cand.id] ? prev : { ...prev, [cand.id]: true }
                                )
                              }
                            />
                            <div className="min-w-0">
                              <p className={`text-[10px] font-medium uppercase tracking-wide ${sourceBadgeTone}`}>
                                {formatPhotoSourceLabel(cand.source)}
                              </p>
                              <p className="mt-0.5 text-xs font-semibold text-[#F5EFF3] leading-snug">
                                {cand.brand ? `${cand.brand} · ` : ''}
                                {cand.title}
                              </p>
                              <p className="mt-1 text-[11px] text-[#A896A3] tabular-nums">
                                {cand.packagingLabel || cand.packaging || 'offen'}{' '}
                                {cand.quantity ? `· ${cand.quantity}` : ''} · Score{' '}
                                <span
                                  className={
                                    cand.autoVerify
                                      ? 'text-[#6EC494] font-semibold'
                                      : cand.brandConflict || cand.containerConflict
                                        ? 'text-[#E66A6A] font-semibold'
                                        : 'text-[#CFC1CB]'
                                  }
                                >
                                  {cand.score.toFixed(2)}
                                </span>
                              </p>
                              {cand.reasons.length > 0 && (
                                <p className="mt-1 text-[11px] text-[#E66A6A]">{cand.reasons.join(' · ')}</p>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={pickingId !== null}
                            onClick={() => void handlePickCandidate(activeAuditItem, cand)}
                            className="h-8 w-full rounded-md border border-[#F5EFF3]/15 hover:border-[#C94B82]/60 disabled:opacity-60 text-xs font-medium text-[#F5EFF3]"
                          >
                            {pickingId === cand.id ? 'Speichere …' : 'Übernehmen'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          <details className="pt-2 border-t border-[#F5EFF3]/10">
            <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
              Passendes Bild aus 78 Studio-Produktfotos direkt wählen
            </summary>
            <div className="mt-3 space-y-2.5">
              <input
                type="text"
                value={studioFilter}
                onChange={(e) => setStudioFilter(e.target.value)}
                placeholder="Studio-Fotos filtern (z. B. Reis, Sauce, Gemüse, Obst …)"
                className="w-full sm:w-80 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3] placeholder:text-[#A896A3]"
              />
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2 max-h-64 overflow-y-auto pr-1">
                {STUDIO_PRODUCT_PHOTOS.filter((st) => {
                  const f = studioFilter.trim().toLowerCase();
                  if (!f) return true;
                  return (
                    st.label.toLowerCase().includes(f) ||
                    st.keywords.some((kw) => kw.includes(f)) ||
                    st.stem.includes(f)
                  );
                }).map((st) => (
                  <button
                    key={st.stem}
                    type="button"
                    onClick={() => {
                      if (!serverMode) {
                        upsertLocalCatalogEntry({
                          ean: activeAuditItem.barcode,
                          name: activeAuditItem.name,
                          quantityLabel: activeAuditItem.amount,
                          category: activeAuditItem.category,
                          store: activeAuditItem.store,
                          defaultShelfLifeDays: activeAuditItem.shelfLifeDays,
                          imageUrl: st.imageUrl,
                          imageSource: 'studio',
                          verified: true,
                        });
                      }
                      patchItem(activeAuditItem.id, {
                        iconKey: st.iconKey,
                        customImageDataUrl: st.imageUrl,
                        photoVerified: true,
                      });
                      setShowCandidatesFor(null);
                      setManualAuditItemId(null);
                      setQuickFeedback(`Studio-Foto „${st.label}“ für ${activeAuditItem.name} übernommen.`);
                    }}
                    className="rounded-lg bg-[#17121A] border border-[#F5EFF3]/10 hover:border-[#C94B82]/60 p-1.5 text-left flex flex-col gap-1 transition-colors"
                  >
                    <img
                      src={st.imageUrl}
                      alt={st.label}
                      loading="lazy"
                      className="w-full h-16 object-cover rounded"
                    />
                    <span className="text-[11px] text-[#CFC1CB] leading-tight line-clamp-2">
                      {st.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </details>
        </section>
      )}

      {activeSubTab === 'audit' && !activeAuditItem && (
        <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[#F5EFF3]">Alle Marken- &amp; Produktfotos sind geprüft</p>
            <p className="text-xs text-[#A896A3] mt-0.5">
              Fehlende Fotos werden automatisch aus Open*Facts &amp; unseren 78 Studio-Produktfotos ergänzt. Du kannst jederzeit bei jedem Artikel im Vorrat auf „Foto“ klicken.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onEnrichImages && (
              <button
                type="button"
                disabled={enriching}
                onClick={async () => {
                  setEnriching(true);
                  setEnrichMsg('Suche passende Produktfotos …');
                  try {
                    const summary = await onEnrichImages();
                    setEnrichMsg(summary);
                  } catch (err) {
                    setEnrichMsg(err instanceof Error ? err.message : 'Bildersuche fehlgeschlagen.');
                  } finally {
                    setEnriching(false);
                  }
                }}
                className="h-9 px-3.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/55 text-xs font-medium text-[#F5EFF3]"
              >
                {enriching ? 'Suche …' : 'Fehlende Fotos automatisch finden'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setCatalogModalOpen(true)}
              className="h-9 px-3.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3]"
            >
              Produktkatalog öffnen
            </button>
          </div>
        </section>
      )}

      {/* SUB-TAB: Grundvorrat & Haushalt (Modular) */}
      {activeSubTab === 'staples' && (() => {
        const checkByRuleId = new Map(stapleChecks.map((c) => [c.rule.id, c]));
        const categoryForGroup = (grp: StapleGroup): InventoryCategory => {
          if (grp === 'haarpflege_bad' || grp === 'reinigung_papier') return 'Haushalt & Drogerie';
          if (grp === 'sonstiges') return 'Küche & Non-Food';
          return 'Trocken & Konserven';
        };
        const visibleRules = stapleRules.filter((rule) => {
          const grp = inferStapleGroup(rule.name, rule.category, rule.group);
          if (stapleGroupFilter === 'favorites') return Boolean(rule.liked);
          if (stapleGroupFilter !== 'all') return grp === stapleGroupFilter;
          return true;
        });

        const addRuleOrActivate = (payload: Omit<StapleRule, 'id'>) => {
          const existing = findMatchingStapleRule(payload.name);
          if (existing) {
            if (onUpdateStapleRules) {
              onUpdateStapleRules(
                stapleRules.map((r) =>
                  r.id === existing.id
                    ? {
                        ...r,
                        enabled: true,
                        group: payload.group ?? r.group,
                        liked: payload.liked ?? r.liked,
                        preferredVariant: payload.preferredVariant || r.preferredVariant,
                      }
                    : r
                )
              );
            }
            setQuickFeedback(`„${existing.name}“ ist bereits aktiv und wurde aktualisiert.`);
            return;
          }
          if (onUpsertStapleRule) {
            onUpsertStapleRule(payload);
          } else if (onUpdateStapleRules) {
            onUpdateStapleRules([{ ...payload, id: `staple-${Date.now().toString(36)}` }, ...stapleRules]);
          }
          setQuickFeedback(`„${payload.name}“ zu deinen Stammartikeln hinzugefügt.`);
        };

        return (
        <div className="space-y-4">
          <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#F5EFF3]">
                  Modulare Haushalts- &amp; Vorratsregeln ({stapleRules.length})
                </h2>
                <p className="text-xs text-[#A896A3] mt-0.5">
                  Verwalte Küche, Haarpflege, Toilettenpapier, Reinigung &amp; persönliche Favoriten — pro Artikel wählbar zwischen „Nur als Angebot“ und „Sofort nachkaufen wenn leer“.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowModuleCatalog((v) => !v)}
                  className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] cursor-pointer"
                >
                  {showModuleCatalog ? 'Baukasten ausblenden' : 'Module & Vorlagen öffnen'}
                </button>
                {onAddStapleToShopping && lowStaplesCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      for (const chk of stapleChecks) {
                        if (chk.isLow) {
                          onAddStapleToShopping(
                            `${chk.rule.name} ${chk.rule.defaultAmount}`.trim(),
                            chk.rule.preferredStore || selectedStores[0] || 'Aldi Süd',
                            chk.rule.category
                          );
                        }
                      }
                      setQuickFeedback(`${lowStaplesCount} fehlende Stammartikel auf die Einkaufsliste gesetzt.`);
                    }}
                    className="h-9 px-3.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] cursor-pointer"
                  >
                    Alle Fehlenden ({lowStaplesCount}) auf Einkaufsliste
                  </button>
                )}
              </div>
            </div>

            {(onUpdateStapleRules || onUpsertStapleRule) && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = modName.trim();
                  if (!clean) return;
                  addRuleOrActivate({
                    name: clean,
                    minQuantity: Math.max(1, Number(modMinQty) || 1),
                    defaultAmount: modAmount.trim() || '1 Packung',
                    category: categoryForGroup(modGroup),
                    preferredStore: modStore.trim() || undefined,
                    enabled: true,
                    group: modGroup,
                    liked: modLiked,
                    preferredVariant: modVariant.trim() || undefined,
                    buyStrategy: modBuyStrategy,
                  });
                  setModName('');
                  setModVariant('');
                }}
                className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 p-3 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F5EFF3]">
                    Eigenes Produkt / neuen Favoriten hinzufügen
                  </span>
                  <button
                    type="button"
                    onClick={() => setModLiked((v) => !v)}
                    className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                      modLiked
                        ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F092BA]'
                        : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#A896A3]'
                    }`}
                  >
                    <Heart className="w-3 h-3" />
                    {modLiked ? 'Favorit („Hat mir gefallen“)' : 'Als Favorit markieren'}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={modName}
                    onChange={(e) => setModName(e.target.value)}
                    placeholder="Produkt (z. B. Koffein-Shampoo, Toilettenpapier, Haarspray …)"
                    className="sm:col-span-4 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3] placeholder:text-[#A896A3]"
                  />
                  <select
                    aria-label="Bereich"
                    value={modGroup}
                    onChange={(e) => {
                      const nextGrp = e.target.value as StapleGroup;
                      setModGroup(nextGrp);
                      if (nextGrp === 'haarpflege_bad' || nextGrp === 'reinigung_papier') {
                        setModStore('dm');
                      }
                    }}
                    className="sm:col-span-3 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                  >
                    {STAPLE_GROUP_META.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={modVariant}
                    onChange={(e) => setModVariant(e.target.value)}
                    placeholder="Lieblingsmarke / Sorte (optional)"
                    className="sm:col-span-3 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] placeholder:text-[#A896A3]"
                  />
                  <input
                    type="number"
                    min={1}
                    max={20}
                    aria-label="Mindestbestand"
                    value={modMinQty}
                    onChange={(e) => setModMinQty(e.target.value)}
                    className="sm:col-span-2 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={modAmount}
                    onChange={(e) => setModAmount(e.target.value)}
                    placeholder="Menge / Größe (z. B. 300 ml, 10 Rollen)"
                    className="sm:col-span-3 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                  />
                  <select
                    aria-label="Wunschmarkt"
                    value={modStore}
                    onChange={(e) => setModStore(e.target.value)}
                    className="sm:col-span-3 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                  >
                    {allStoreSuggestions.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Nachkauf-Regel"
                    value={modBuyStrategy}
                    onChange={(e) => setModBuyStrategy(e.target.value as StapleBuyStrategy)}
                    className="sm:col-span-4 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                  >
                    <option value="only_offer">Nur als günstiges Angebot kaufen</option>
                    <option value="always_when_low">Sofort nachkaufen wenn leer (Notwendig)</option>
                  </select>
                  <button
                    type="submit"
                    className="sm:col-span-2 h-9 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Merken
                  </button>
                </div>
              </form>
            )}

            {/* Modular Template Picker */}
            {showModuleCatalog && (onUpdateStapleRules || onUpsertStapleRule) && (
              <div className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F5EFF3]">
                    Modularer Haushalts-Baukasten (1-Klick zum Aktivieren)
                  </span>
                  <span className="text-[11px] text-[#A896A3]">
                    Wähle einzelne Produkte oder ganze Module — alles nachträglich anpassbar
                  </span>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {MODULAR_NECESSITY_MODULES.map((mod) => {
                    const missingInMod = mod.items.filter((tpl) => !findMatchingStapleRule(tpl.name));
                    return (
                      <div
                        key={mod.id}
                        className="rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-[#F5EFF3]">{mod.title}</p>
                            <p className="text-[11px] text-[#A896A3]">{mod.subtitle}</p>
                          </div>
                          {missingInMod.length > 0 && onUpdateStapleRules && (
                            <button
                              type="button"
                              onClick={() => {
                                const additions: StapleRule[] = missingInMod.map((tpl, idx) => ({
                                  id: `staple-${tpl.key}-${Date.now().toString(36)}-${idx}`,
                                  name: tpl.name,
                                  minQuantity: tpl.minQuantity,
                                  defaultAmount: tpl.defaultAmount,
                                  category: tpl.category,
                                  preferredStore: tpl.preferredStore,
                                  enabled: true,
                                  group: tpl.group,
                                  buyStrategy: tpl.buyStrategy,
                                  preferredVariant: tpl.preferredVariant,
                                }));
                                onUpdateStapleRules([...additions, ...stapleRules]);
                                setQuickFeedback(`Modul „${mod.title}“ (${additions.length} Artikel) hinzugefügt.`);
                              }}
                              className="h-7 px-2 rounded-md bg-[#241B28] border border-[#C94B82]/45 hover:bg-[#6D214F] text-[11px] font-medium text-[#F5EFF3] shrink-0 cursor-pointer"
                            >
                              + Alle ({missingInMod.length})
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {mod.items.map((tpl) => {
                            const active = Boolean(findMatchingStapleRule(tpl.name));
                            return (
                              <button
                                key={tpl.key}
                                type="button"
                                disabled={active}
                                onClick={() =>
                                  addRuleOrActivate({
                                    name: tpl.name,
                                    minQuantity: tpl.minQuantity,
                                    defaultAmount: tpl.defaultAmount,
                                    category: tpl.category,
                                    preferredStore: tpl.preferredStore,
                                    enabled: true,
                                    group: tpl.group,
                                    buyStrategy: tpl.buyStrategy,
                                    preferredVariant: tpl.preferredVariant,
                                  })
                                }
                                className={`h-7 px-2.5 rounded-md border text-[11px] inline-flex items-center gap-1 ${
                                  active
                                    ? 'bg-[#18121B] border-[#6EC494]/35 text-[#6EC494]'
                                    : 'bg-[#241B28] border-[#F5EFF3]/12 hover:border-[#C94B82]/55 text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer'
                                }`}
                              >
                                {active ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3 text-[#DE6B9C]" />}
                                {tpl.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Group filter tabs */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {(
                [
                  ['all', `Alle (${stapleRules.length})`],
                  ['kueche', 'Küche'],
                  ['haarpflege_bad', 'Haare & Bad'],
                  ['reinigung_papier', 'Haushalt & Papier'],
                  ['sonstiges', 'Sonstiges'],
                  ['favorites', `Favoriten (${stapleRules.filter((r) => r.liked).length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStapleGroupFilter(key)}
                  className={`h-7 px-2.5 rounded-md text-xs font-medium border cursor-pointer ${
                    stapleGroupFilter === key
                      ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                      : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {visibleRules.length === 0 ? (
              <p className="text-xs text-[#A896A3]">
                Keine Regeln in dieser Ansicht — füge oben ein eigenes Produkt hinzu oder wähle aus dem Baukasten.
              </p>
            ) : (
              <ul className="divide-y divide-[#F5EFF3]/[0.07] text-xs">
                {visibleRules.map((rule) => {
                  const grp = inferStapleGroup(rule.name, rule.category, rule.group);
                  const grpMeta = STAPLE_GROUP_META.find((g) => g.id === grp);
                  const chk = checkByRuleId.get(rule.id);
                  const currentQuantity = chk?.currentQuantity ?? 0;
                  const isLow = rule.enabled ? (chk ? chk.isLow : currentQuantity < rule.minQuantity) : false;
                  const strategy = rule.buyStrategy ?? 'only_offer';
                  return (
                    <li key={rule.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 flex items-start gap-2.5">
                        {onUpdateStapleRules && (
                          <input
                            type="checkbox"
                            checked={rule.enabled}
                            aria-label={`${rule.name} aktivieren`}
                            onChange={() =>
                              onUpdateStapleRules(
                                stapleRules.map((r) => (r.id === rule.id ? { ...r, enabled: !r.enabled } : r))
                              )
                            }
                            className="mt-1 accent-[#C94B82]"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`font-medium text-sm ${rule.enabled ? 'text-[#F5EFF3]' : 'text-[#A896A3] line-through'}`}>
                              {rule.name}
                            </span>
                            {rule.preferredVariant && (
                              <span className="text-[11px] text-[#DE6B9C]">
                                · {rule.preferredVariant}
                              </span>
                            )}
                            {grpMeta && (
                              <span className="text-[11px] text-[#A896A3]">
                                · {grpMeta.shortLabel}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#A896A3] tabular-nums mt-0.5">
                            Soll: min. {rule.minQuantity} × {rule.defaultAmount} · Ist: {currentQuantity}
                            {rule.preferredStore ? ` · ${rule.preferredStore}` : ''}
                            {' · '}
                            {strategy === 'always_when_low' ? 'Sofort wenn leer' : 'Nur im Angebot'}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {onUpdateStapleRules && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateStapleRules(
                                  stapleRules.map((r) => (r.id === rule.id ? { ...r, liked: !r.liked } : r))
                                )
                              }
                              aria-label={`${rule.name} als Favorit markieren`}
                              title={rule.liked ? 'Favorit entfernen' : 'Als Favorit markieren („Hat mir gefallen“)'}
                              className={`h-7 px-2 rounded-md border inline-flex items-center gap-1 cursor-pointer ${
                                rule.liked
                                  ? 'bg-[#6D214F]/35 border-[#C94B82]/60 text-[#F092BA]'
                                  : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#A896A3] hover:text-[#F5EFF3]'
                              }`}
                            >
                              <Heart className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateStapleRules(
                                  stapleRules.map((r) =>
                                    r.id === rule.id
                                      ? { ...r, minQuantity: Math.max(1, r.minQuantity - 1) }
                                      : r
                                  )
                                )
                              }
                              aria-label={`Mindestbestand für ${rule.name} verringern`}
                              className="w-7 h-7 rounded-md bg-[#241B28] border border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                            >
                              −
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateStapleRules(
                                  stapleRules.map((r) =>
                                    r.id === rule.id
                                      ? { ...r, minQuantity: Math.min(20, r.minQuantity + 1) }
                                      : r
                                  )
                                )
                              }
                              aria-label={`Mindestbestand für ${rule.name} erhöhen`}
                              className="w-7 h-7 rounded-md bg-[#241B28] border border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                            >
                              +
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateStapleRules(
                                  stapleRules.map((r) =>
                                    r.id === rule.id
                                      ? {
                                          ...r,
                                          buyStrategy:
                                            (r.buyStrategy ?? 'only_offer') === 'only_offer'
                                              ? 'always_when_low'
                                              : 'only_offer',
                                        }
                                      : r
                                  )
                                )
                              }
                              title="Umschalten zwischen Angebots-Abwarten und Sofort-Nachkauf"
                              className="h-7 px-2 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[11px] text-[#CFC1CB] cursor-pointer"
                            >
                              {strategy === 'always_when_low' ? 'Sofort' : 'Angebot'}
                            </button>
                          </>
                        )}
                        <span className={isLow ? 'text-[#E4B45C] font-semibold px-1' : 'text-[#6EC494] px-1'}>
                          {!rule.enabled ? 'Pausiert' : isLow ? 'Knapp / Fehlt' : 'Ausreichend'}
                        </span>
                        {isLow && onAddStapleToShopping && (
                          <button
                            type="button"
                            onClick={() => {
                              onAddStapleToShopping(
                                `${rule.name}${rule.preferredVariant ? ` (${rule.preferredVariant})` : ''} ${rule.defaultAmount}`.trim(),
                                rule.preferredStore || selectedStores[0] || 'Aldi Süd',
                                rule.category
                              );
                              setQuickFeedback(`${rule.name} auf Einkaufsliste gesetzt.`);
                            }}
                            className="h-7 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-[#F5EFF3] cursor-pointer"
                          >
                            + Liste
                          </button>
                        )}
                        {onUpdateStapleRules && (
                          <button
                            type="button"
                            onClick={() => onUpdateStapleRules(stapleRules.filter((r) => r.id !== rule.id))}
                            aria-label={`Regel ${rule.name} löschen`}
                            className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[#A896A3] hover:text-[#E66A6A] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
        );
      })()}

      {/* Duplicate & Normalization Cleanup Banner */}
      {activeSubTab === 'staples' && (cleanup.normalizedCount > 0 || cleanup.mergeRemoveCount > 0) && (
        <div className="rounded-xl bg-[#1D1620] border border-[#E4B45C]/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-[#F5EFF3]">
            Aufräumvorschlag:{' '}
            <span className="tabular-nums font-medium">{cleanup.normalizedCount}</span>{' '}
            {cleanup.normalizedCount === 1 ? 'Mengenangabe' : 'Mengenangaben'} normalisieren ·{' '}
            <span className="tabular-nums font-medium">{cleanup.mergeRemoveCount}</span>{' '}
            {cleanup.mergeRemoveCount === 1 ? 'exaktes Duplikat' : 'exakte Duplikate'} zusammenführen
          </div>
          <button
            type="button"
            onClick={() => {
              onUpdateItems((prev) => applyInventoryCleanup(prev));
              setCleanupFeedback(
                `${cleanup.normalizedCount} normalisiert, ${cleanup.mergeRemoveCount} ${
                  cleanup.mergeRemoveCount === 1 ? 'Duplikat' : 'Duplikate'
                } zusammengeführt.`
              );
            }}
            className="h-9 px-3.5 rounded-lg bg-[#241B28] border border-[#E4B45C]/45 hover:bg-[#2E2233] text-xs font-semibold text-[#F5EFF3]"
          >
            Jetzt bereinigen
          </button>
        </div>
      )}
      {cleanupFeedback && (
        <p className="text-xs text-[#6EC494]" role="status">
          {cleanupFeedback}
        </p>
      )}

      {/* Filters & Sort */}
      {activeSubTab === 'stock' && (
        <div className="space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
          <div className="sm:col-span-4 relative">
            <Search className="w-4 h-4 text-[#A896A3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <label htmlFor="inv-search" className="sr-only">
              Vorrat durchsuchen
            </label>
            <input
              id="inv-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Suchen (Name, Markt, Lagerort, Tag) …"
              className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="inv-status-filter" className="sr-only">
              Nach Status filtern
            </label>
            <select
              id="inv-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as ExtendedStatusFilter)}
              className="w-full h-10 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 px-2.5 text-sm text-[#F5EFF3]"
            >
              <option value="Alle">Alle Zustände</option>
              {URGENCY_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
              <option value="only_open">Nur geöffnet</option>
              <option value="only_leftovers">Nur Reste</option>
              <option value="multi_pack">Mehrfachpack (2+)</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="inv-cat-filter" className="sr-only">
              Nach Kategorie filtern
            </label>
            <select
              id="inv-cat-filter"
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value as 'Alle' | InventoryCategory)}
              className="w-full h-10 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 px-2.5 text-sm text-[#F5EFF3]"
            >
              <option value="Alle">Alle Kategorien</option>
              {INVENTORY_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <SortControl
              id="inv-sort"
              label="Vorrat sortieren"
              options={SORT_OPTIONS}
              value={sortBy}
              direction={sortDir}
              onChangeValue={handleSelectSort}
              onToggleDirection={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
              size="md"
              className="w-full"
            />
          </div>
          <div className="sm:col-span-1">
            <button
              type="button"
              onClick={() => setShowExtraFilters((v) => !v)}
              aria-expanded={showExtraFilters}
              title="Weitere Filter (Lagerort, Markt, Tag)"
              className={`w-full h-10 px-2 inline-flex items-center justify-center gap-1 rounded-lg border text-xs font-medium ${
                showExtraFilters || activeExtraFilterCount > 0
                  ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                  : 'bg-[#1D1620] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              {activeExtraFilterCount > 0 && <span className="tabular-nums">{activeExtraFilterCount}</span>}
            </button>
          </div>
        </div>

        {showExtraFilters && (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center rounded-xl bg-[#18121B] border border-[#F5EFF3]/[0.08] p-2.5">
            <div className="sm:col-span-4">
              <label htmlFor="inv-loc-filter" className="sr-only">
                Lagerort filtern
              </label>
              <select
                id="inv-loc-filter"
                value={locationFilter}
                onChange={(e) => setLocationFilter(e.target.value)}
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 px-2.5 text-xs text-[#F5EFF3]"
              >
                <option value="Alle">Alle Lagerorte</option>
                {STORAGE_LOCATIONS.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="inv-store-filter" className="sr-only">
                Markt filtern
              </label>
              <select
                id="inv-store-filter"
                value={storeFilter}
                onChange={(e) => setStoreFilter(e.target.value)}
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 px-2.5 text-xs text-[#F5EFF3]"
              >
                <option value="Alle">Alle Märkte</option>
                {presentStores.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="inv-tag-filter" className="sr-only">
                Tag filtern
              </label>
              <select
                id="inv-tag-filter"
                value={tagFilter}
                onChange={(e) => setTagFilter(e.target.value)}
                className="w-full h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 px-2.5 text-xs text-[#F5EFF3]"
              >
                <option value="Alle">Alle Tags</option>
                {presentTags.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2 flex justify-end">
              {activeExtraFilterCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setLocationFilter('Alle');
                    setStoreFilter('Alle');
                    setTagFilter('Alle');
                  }}
                  className="text-xs text-[#DE6B9C] hover:underline"
                >
                  Zurücksetzen
                </button>
              )}
            </div>
          </div>
        )}
        </div>
      )}

      {/* Bulk Action Bar */}
      {activeSubTab === 'stock' && bulkMode && (
        <div className="rounded-xl bg-[#241B28] border border-[#C94B82]/45 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[#F5EFF3] tabular-nums">
              {Object.values(selectedIds).filter(Boolean).length} ausgewählt
            </span>
            <button
              type="button"
              onClick={() => {
                const next: Record<string, boolean> = {};
                filteredItems.forEach((it) => {
                  next[it.id] = true;
                });
                setSelectedIds(next);
              }}
              className="text-[#DE6B9C] hover:underline"
            >
              Alle ({filteredItems.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds({})}
              className="text-[#A896A3] hover:text-[#F5EFF3]"
            >
              Auswahl aufheben
            </button>
          </div>
          {Object.values(selectedIds).some(Boolean) && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Ziel-Lagerort für Auswahl"
                value={bulkTargetLoc}
                onChange={(e) => setBulkTargetLoc(e.target.value as StorageLocation)}
                className="h-8 rounded-lg bg-[#120F14] border border-[#F5EFF3]/15 px-2 text-xs text-[#F5EFF3]"
              >
                {STORAGE_LOCATIONS.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  const chosen = new Set(Object.entries(selectedIds).filter(([, v]) => v).map(([k]) => k));
                  onUpdateItems((prev) =>
                    prev.map((it) => (chosen.has(it.id) ? { ...it, storageLocation: bulkTargetLoc } : it))
                  );
                  setQuickFeedback(`${chosen.size} Artikel nach „${bulkTargetLoc}“ verschoben.`);
                }}
                className="h-8 px-2.5 rounded-lg bg-[#6D214F] text-[#F5EFF3] font-medium"
              >
                Verschieben
              </button>
              <button
                type="button"
                onClick={() => {
                  const chosen = new Set(Object.entries(selectedIds).filter(([, v]) => v).map(([k]) => k));
                  onUpdateItems((prev) =>
                    prev.map((it) =>
                      chosen.has(it.id)
                        ? { ...it, scope: it.scope === 'private' ? 'household' : 'private' }
                        : it
                    )
                  );
                  setQuickFeedback(`Bereich Haushalt/Privat für ${chosen.size} Artikel umgeschaltet.`);
                }}
                className="h-8 px-2.5 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/15 text-[#F5EFF3]"
              >
                Haushalt/Privat wechseln
              </button>
              {confirmBulkDelete ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const chosen = new Set(Object.entries(selectedIds).filter(([, v]) => v).map(([k]) => k));
                      onUpdateItems((prev) => prev.filter((it) => !chosen.has(it.id)));
                      setSelectedIds({});
                      setConfirmBulkDelete(false);
                      setQuickFeedback(`${chosen.size} Artikel gelöscht.`);
                    }}
                    className="h-8 px-2.5 rounded-lg bg-[#E66A6A]/30 border border-[#E66A6A]/65 text-[#F5EFF3] font-semibold"
                  >
                    Wirklich löschen ({Object.values(selectedIds).filter(Boolean).length})?
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDelete(false)}
                    className="h-8 px-2.5 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/15 text-[#CFC1CB] hover:text-[#F5EFF3]"
                  >
                    Abbruch
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmBulkDelete(true)}
                  className="h-8 px-2.5 rounded-lg bg-[#E66A6A]/20 border border-[#E66A6A]/45 text-[#F5B5B5]"
                >
                  Löschen
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Main List / Table */}
      {activeSubTab === 'stock' && (filteredItems.length === 0 ? (
        <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-8 text-center text-sm text-[#CFC1CB]">
          Keine Artikel für die aktuelle Filterauswahl gefunden.
        </div>
      ) : viewStyle === 'table' ? (
        <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#F5EFF3]/10 text-xs bg-[#18121B]">
                <tr>
                  {renderSortHeader('name', 'Produkt')}
                  {renderSortHeader('quantity', 'Anzahl', 'w-20')}
                  {renderSortHeader('total_amount', 'Bestand / Stand', 'min-w-[160px]')}
                  {vis.showCategory && renderSortHeader('category', 'Kategorie', 'w-44')}
                  {vis.showLocation && renderSortHeader('location', 'Lagerort', 'w-32')}
                  {vis.showStore && renderSortHeader('store', 'Markt', 'w-28')}
                  {vis.showPrice && renderSortHeader('price', 'Preis', 'w-24')}
                  {vis.showExpiry && renderSortHeader('expiry', 'MHD', 'w-32')}
                  {vis.showAddedAt && renderSortHeader('added_at', 'Seit', 'w-28')}
                  <th className="py-2.5 px-3 font-medium w-20 text-right text-[#A896A3]">Aktion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F5EFF3]/[0.07]">
                {visibleItems.map((it) => {
                  const d = tableDraft[it.id] ?? {};
                  const m = metricsById.get(it.id) ?? computeStockMetrics(it);
                  return (
                    <tr key={it.id} className="hover:bg-[#F5EFF3]/[0.02]">
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          aria-label={`Name von ${it.name}`}
                          value={d.name ?? it.name}
                          onChange={(e) =>
                            setTableDraft((prev) => ({ ...prev, [it.id]: { ...prev[it.id], name: e.target.value } }))
                          }
                          className="w-full bg-transparent text-[#F5EFF3] border-b border-transparent focus:border-[#C94B82] focus:outline-none py-0.5"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="number"
                          step="0.5"
                          min="0.1"
                          aria-label={`Anzahl von ${it.name}`}
                          value={d.quantity ?? it.quantity}
                          onChange={(e) =>
                            setTableDraft((prev) => ({
                              ...prev,
                              [it.id]: { ...prev[it.id], quantity: Math.max(0.1, Number(e.target.value) || 1) },
                            }))
                          }
                          className="w-16 bg-transparent text-[#F5EFF3] tabular-nums border-b border-transparent focus:border-[#C94B82] focus:outline-none py-0.5"
                        />
                      </td>
                      <td className="py-2 px-3 text-xs tabular-nums">
                        {m.hasOpened && m.sealedCount > 0 ? (
                          <span className={isShelfStableNonCriticalItem(it) ? 'text-[#CFC1CB]' : 'text-[#E4B45C]'}>
                            {m.compactLabel}
                          </span>
                        ) : (
                          <input
                            type="text"
                            aria-label={`Menge von ${it.name}`}
                            value={d.amount ?? it.amount}
                            onChange={(e) =>
                              setTableDraft((prev) => ({ ...prev, [it.id]: { ...prev[it.id], amount: e.target.value } }))
                            }
                            className="w-full bg-transparent text-[#CFC1CB] border-b border-transparent focus:border-[#C94B82] focus:outline-none py-0.5"
                          />
                        )}
                      </td>
                      {vis.showCategory && <td className="py-2 px-3 text-xs text-[#CFC1CB]">{it.category}</td>}
                      {vis.showLocation && (
                        <td className="py-2 px-3 text-xs text-[#A896A3]">{it.storageLocation || '—'}</td>
                      )}
                      {vis.showStore && (
                        <td className="py-2 px-3 text-xs text-[#A896A3]">{it.store || '—'}</td>
                      )}
                      {vis.showPrice && (
                        <td className="py-2 px-3 text-xs text-[#CFC1CB] tabular-nums">
                          {it.priceEur ? formatEur(it.priceEur) : '—'}
                        </td>
                      )}
                      {vis.showExpiry && (
                        <td className="py-2 px-3">
                          <input
                            type="date"
                            aria-label={`Mindesthaltbarkeitsdatum von ${it.name}`}
                            value={(d.expiresAt ?? it.expiresAt).slice(0, 10)}
                            onChange={(e) =>
                              setTableDraft((prev) => ({ ...prev, [it.id]: { ...prev[it.id], expiresAt: e.target.value } }))
                            }
                            className="bg-transparent text-xs text-[#CFC1CB] tabular-nums"
                          />
                        </td>
                      )}
                      {vis.showAddedAt && (
                        <td className="py-2 px-3 text-xs text-[#A896A3] tabular-nums">{it.addedAt}</td>
                      )}
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        {(onUpsertStapleRule || onUpdateStapleRules) && (
                          <button
                            type="button"
                            aria-label={`${it.name} als regelmäßigen Vorrat merken`}
                            title="Als Stammartikel / Favorit regelmäßig vorrätig halten"
                            onClick={() => handleSaveItemAsFavoriteStaple(it)}
                            className={`p-1.5 ${
                              stapleRuleByItemId.get(it.id)?.liked
                                ? 'text-[#F092BA]'
                                : 'text-[#A896A3] hover:text-[#DE6B9C]'
                            }`}
                          >
                            <BookmarkPlus className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {onAddToShopping && (
                          <button
                            type="button"
                            aria-label={`${it.name} auf Einkaufsliste setzen`}
                            title="Auf Einkaufsliste setzen"
                            onClick={() => triggerAddToShopping(it)}
                            className="p-1.5 text-[#A896A3] hover:text-[#6EC494]"
                          >
                            {addedShopIds[it.id] ? (
                              <Check className="w-3.5 h-3.5 text-[#6EC494]" />
                            ) : (
                              <ShoppingCart className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`Bestand von ${it.name} im Detail bearbeiten`}
                          title="Mengen & Reste bearbeiten"
                          onClick={() => {
                            onChangeView('compact');
                            setEditingId(it.id);
                          }}
                          className="p-1.5 text-[#A896A3] hover:text-[#F5EFF3]"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`${it.name} löschen`}
                          onClick={() => replaceItem(it.id, null)}
                          className="p-1.5 text-[#A896A3] hover:text-[#E66A6A]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {Object.keys(tableDraft).length > 0 && (
            <div className="px-4 py-3 border-t border-[#F5EFF3]/10 bg-[#18121B] flex items-center justify-between">
              <span className="text-xs text-[#CFC1CB]">
                {Object.keys(tableDraft).length} Zeile(n) geändert
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTableDraft({})}
                  className="h-9 px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/15 hover:border-[#F5EFF3]/30 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3]"
                >
                  Verwerfen
                </button>
                <button
                  type="button"
                  onClick={handleSaveTableEdits}
                  className="h-9 px-4 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3]"
                >
                  Änderungen speichern
                </button>
              </div>
            </div>
          )}
          {remainingCount > 0 && (
            <div className="px-4 py-3 border-t border-[#F5EFF3]/10 bg-[#18121B] flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[#A896A3] tabular-nums">
                Zeige {visibleItems.length} von {filteredItems.length} Artikeln
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((n) => n + INVENTORY_PAGE_SIZE)}
                  className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#F5EFF3] font-medium"
                >
                  Weitere {Math.min(INVENTORY_PAGE_SIZE, remainingCount)} anzeigen
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleLimit(filteredItems.length)}
                  className="h-8 px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]"
                >
                  Alle ({filteredItems.length})
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
        <ul className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07]">
          {visibleItems.map((item) => {
            const m = metricsById.get(item.id) ?? computeStockMetrics(item);
            const effStatus = getEffectiveUrgencyStatus(item);
            const shelfStable = isShelfStableNonCriticalItem(item);
            const exp = formatExpiryLabel(m.effectiveExpiry, todayIso);
            const isOpenEarlier = Boolean(!shelfStable && m.earliestOpenExpiry && m.earliestOpenExpiry < item.expiresAt);
            const isEditing = editingId === item.id;
            const expColor = shelfStable
              ? 'text-[#A896A3]'
              : exp.tone === 'urgent'
                ? 'text-[#E66A6A]'
                : exp.tone === 'soon'
                  ? 'text-[#E4B45C]'
                  : 'text-[#A896A3]';

            const pkgLabel = getPackagingLabel(detectContainerKind(`${item.name} ${item.amount}`, true));
            const firstOpenPct = m.stock.openUnits[0]?.fillPercent ?? null;
            const showTotal =
              vis.showTotalWeight &&
              m.totalLabel &&
              (m.totalUnits > 1 || (m.hasOpened && Boolean(m.stock.looseAmount)));

            return (
              <li key={item.id} className="px-4 py-2.5">
                <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {viewStyle === 'photos' && (
                      <ProductGlyph
                        iconKey={item.iconKey}
                        customImageDataUrl={item.customImageDataUrl}
                        label={item.name}
                        amount={item.amount}
                        category={item.category}
                        storageLocation={item.storageLocation}
                        size="sm"
                        zoomable
                        onEditPhoto={() => openPhotoPickerForItem(item)}
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${URGENCY_DOT[effStatus]}`}
                          title={effStatus}
                        />
                        <span className="text-sm font-medium text-[#F5EFF3] truncate">
                          {item.name}
                        </span>
                        {m.isLeftover && (
                          <span className="text-[11px] font-medium text-[#DE6B9C]">Rest</span>
                        )}
                        {vis.showTags && item.tags && item.tags.length > 0 && (
                          <span className="text-[11px] text-[#A896A3] truncate">
                            {item.tags.join(' · ')}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-[#CFC1CB] tabular-nums truncate">
                        <span
                          className={
                            m.hasOpened && vis.showStockBreakdown
                              ? shelfStable
                                ? 'text-[#CFC1CB]'
                                : 'text-[#E4B45C]'
                              : undefined
                          }
                        >
                          {vis.showStockBreakdown
                            ? m.compactLabel
                            : item.amount
                              ? `${item.quantity} × ${item.amount}`
                              : `${item.quantity} Stk.`}
                        </span>
                        {showTotal && (
                          <span className="text-[#A896A3]"> (ges. {m.totalLabel})</span>
                        )}
                        {(() => {
                          const gHint = formatGarlicHint(showTotal && m.totalLabel ? m.totalLabel : item.amount, item.name);
                          return gHint ? <span className="text-[#A896A3]"> ({gHint})</span> : null;
                        })()}
                        {(() => {
                          const unc = detectUncertainAmount(item.amount, item.name, item.category);
                          if (!unc.uncertain) return null;
                          return (
                            <>
                              <span aria-hidden="true"> · </span>
                              <button
                                type="button"
                                onClick={() => setEditingId(item.id)}
                                title={unc.reason}
                                className="text-[#E4B45C] hover:underline font-medium cursor-pointer"
                              >
                                Menge prüfen
                              </button>
                            </>
                          );
                        })()}
                        {vis.showCategory && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="text-[#A896A3]">{item.category}</span>
                          </>
                        )}
                        {vis.showPackaging && pkgLabel && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="text-[#DE6B9C]/90">{pkgLabel}</span>
                          </>
                        )}
                        {vis.showLocation && item.storageLocation && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="text-[#A896A3]">{item.storageLocation}</span>
                          </>
                        )}
                        {vis.showStore && item.store && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="text-[#CFC1CB]">{item.store}</span>
                          </>
                        )}
                        {vis.showPrice && typeof item.priceEur === 'number' && item.priceEur > 0 && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="text-[#A896A3]">{formatEur(item.priceEur)}</span>
                          </>
                        )}
                        {vis.showExpiry && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span
                              className={expColor}
                              title="Schätzwert — bitte immer Packung, MHD bzw. Verbrauchsdatum sowie Geruch prüfen."
                            >
                              {isOpenEarlier ? `offen: ${exp.text}` : exp.text}
                            </span>
                          </>
                        )}
                        {vis.showAddedAt && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="text-[#A896A3]">seit {item.addedAt}</span>
                          </>
                        )}
                      </p>
                      {vis.showNotes && item.notes && (
                        <p className="mt-0.5 text-[11px] text-[#A896A3] truncate">{item.notes}</p>
                      )}
                      {vis.showStockBreakdown && firstOpenPct !== null && (
                        <div className="mt-1.5 flex items-center gap-1.5 max-w-[160px]" title={`Offener Füllstand: ${m.openSummaryLabel}`}>
                          {m.stock.openUnits.slice(0, 3).map((ou) => (
                            <div
                              key={ou.id}
                              className="h-1 flex-1 rounded-full bg-[#2E2334] overflow-hidden"
                            >
                              <div
                                className="h-full rounded-full bg-[#E4B45C]"
                                style={{ width: `${ou.fillPercent}%` }}
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {bulkMode && (
                      <input
                        type="checkbox"
                        aria-label={`${item.name} auswählen`}
                        checked={Boolean(selectedIds[item.id])}
                        onChange={(e) =>
                          setSelectedIds((prev) => ({ ...prev, [item.id]: e.target.checked }))
                        }
                        className="mr-1.5 accent-[#C94B82] w-4 h-4 cursor-pointer"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const discrete = isDiscreteCountPack(m.stock);
                        const next = consumeOnePieceOrUnit(item, todayIso);
                        replaceItem(item.id, next);
                        if (discrete) {
                          setQuickFeedback(
                            next
                              ? `${item.name}: −1 entnommen (${computeStockMetrics(next).compactLabel}).`
                              : `${item.name} vollständig aufgebraucht.`
                          );
                        }
                      }}
                      aria-label={
                        isDiscreteCountPack(m.stock)
                          ? `1 Stück von ${item.name} entnehmen`
                          : `Eine Einheit von ${item.name} verbrauchen`
                      }
                      title={
                        isDiscreteCountPack(m.stock)
                          ? '1 Stück entnehmen (Packung bleibt erhalten)'
                          : m.hasOpened
                            ? 'Geöffnete Einheit aufbrauchen (FIFO)'
                            : '1 Packung verbrauchen'
                      }
                      className="w-8 h-8 rounded-lg hover:bg-[#241B28] inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3] transition-colors cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => replaceItem(item.id, addSealedPacks(item, 1, todayIso))}
                      aria-label={`Eine Packung ${item.name} hinzufügen`}
                      title="1 ungeöffnete Packung hinzufügen"
                      className="w-8 h-8 rounded-lg hover:bg-[#241B28] inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#6EC494] transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickOpen(item)}
                      aria-expanded={quickOpenId === item.id}
                      aria-label={`Packung ${item.name} öffnen oder Menge abziehen`}
                      title="Packung öffnen oder Menge abziehen"
                      className={`w-8 h-8 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer ${
                        quickOpenId === item.id || m.hasOpened
                          ? 'bg-[#E4B45C]/12 text-[#E4B45C]'
                          : 'hover:bg-[#241B28] text-[#CFC1CB] hover:text-[#E4B45C]'
                      }`}
                    >
                      <PackageOpen className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-px h-4 bg-[#F5EFF3]/10 mx-1" aria-hidden="true" />
                    {onAddToShopping && (
                      <button
                        type="button"
                        onClick={() => triggerAddToShopping(item)}
                        aria-label={`${item.name} auf Einkaufsliste setzen`}
                        title="Auf Einkaufsliste setzen"
                        className="w-8 h-8 rounded-lg hover:bg-[#241B28] inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#6EC494] transition-colors cursor-pointer"
                      >
                        {addedShopIds[item.id] ? (
                          <Check className="w-3.5 h-3.5 text-[#6EC494]" />
                        ) : (
                          <ShoppingCart className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                    {(onUpsertStapleRule || onUpdateStapleRules) && (
                      <button
                        type="button"
                        onClick={() => handleSaveItemAsFavoriteStaple(item)}
                        aria-label={`${item.name} als regelmäßigen Vorrat merken`}
                        title="Als Stammartikel / Favorit regelmäßig vorrätig halten"
                        className={`w-8 h-8 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer ${
                          stapleRuleByItemId.get(item.id)?.liked
                            ? 'bg-[#6D214F]/35 text-[#F092BA]'
                            : 'hover:bg-[#241B28] text-[#A896A3] hover:text-[#DE6B9C]'
                        }`}
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setEditingId(isEditing ? null : item.id)}
                      aria-expanded={isEditing}
                      aria-label={`${item.name} bearbeiten`}
                      title="Mengen, Reste & Details bearbeiten"
                      className={`w-8 h-8 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer ${
                        isEditing
                          ? 'bg-[#6D214F]/40 text-[#F5EFF3]'
                          : 'hover:bg-[#241B28] text-[#CFC1CB] hover:text-[#F5EFF3]'
                      }`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => replaceItem(item.id, null)}
                      aria-label={`${item.name} löschen`}
                      title="Löschen"
                      className="w-8 h-8 rounded-lg hover:bg-[#E66A6A]/12 inline-flex items-center justify-center text-[#A896A3] hover:text-[#E66A6A] transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {quickOpenId === item.id && (
                  <QuickOpenDeductBar
                    item={item}
                    todayIso={todayIso}
                    onReplaceItem={(next) => replaceItem(item.id, next)}
                    onClose={() => setQuickOpenId(null)}
                    onFeedback={(msg) => setQuickFeedback(msg)}
                  />
                )}

                {isEditing && (
                  <InventoryStockEditor
                    item={item}
                    todayIso={todayIso}
                    selectedStores={selectedStores}
                    customTags={customTags}
                    onReplaceItem={(next) => replaceItem(item.id, next)}
                    onOpenPhotoPicker={openPhotoPickerForItem}
                    onClose={() => setEditingId(null)}
                  />
                )}
              </li>
            );
          })}
        </ul>
        {remainingCount > 0 && (
          <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#A896A3] tabular-nums">
              Zeige {visibleItems.length} von {filteredItems.length} Artikeln
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setVisibleLimit((n) => n + INVENTORY_PAGE_SIZE)}
                className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#F5EFF3] font-medium"
              >
                Weitere {Math.min(INVENTORY_PAGE_SIZE, remainingCount)} anzeigen
              </button>
              <button
                type="button"
                onClick={() => setVisibleLimit(filteredItems.length)}
                className="h-8 px-3 rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]"
              >
                Alle ({filteredItems.length})
              </button>
            </div>
          </div>
        )}
        </div>
      ))}

      {activeSubTab === 'staples' && cleanup.duplicateGroups.length > 0 && (
        <details className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 px-4 py-3 text-sm text-[#CFC1CB]">
          <summary className="font-medium text-[#F5EFF3]">
            Doppelte Produktnamen mit archivierten Kassenbons abgleichen ({cleanup.duplicateGroups.length})
          </summary>
          <ul className="mt-2.5 space-y-1.5 text-xs">
            {cleanup.duplicateGroups.map((grp) => {
              const name = grp[0].name;
              const hits = receipts
                .filter((r) => r.items.some((ri) => ri.name.toLowerCase().includes(name.toLowerCase())))
                .map((r) => `${r.sourceLabel} (${r.scannedAt})`);
              return (
                <li key={name}>
                  <span className="text-[#F5EFF3] font-medium">{name}</span> ({grp.length} Einträge) — Bons:{' '}
                  {hits.length > 0 ? hits.join(', ') : 'kein Treffer'}
                </li>
              );
            })}
          </ul>
        </details>
      )}

      {catalogModalOpen && (
        <Suspense fallback={null}>
          <ProductCatalogModal
            open={catalogModalOpen}
            onClose={() => setCatalogModalOpen(false)}
            onListCatalog={effectiveListCatalog}
            onUploadCatalogPhoto={effectiveUploadCatalogPhoto}
            onDeleteCatalogEntry={effectiveDeleteCatalogEntry}
            onAddEntryToInventory={addCatalogEntryToInventory}
          />
        </Suspense>
      )}
    </div>
  );
});
