import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LogOut, Monitor, RefreshCw, Smartphone, X } from 'lucide-react';
import { ApiError, api, getLocalTodayIso, isServerMode, type AuthUser } from './lib/api';
import {
  calculateBudgetPacing,
  computeExpiresAt,
  detectKnownBrands,
  formatLocationHint,
  getPackagingLabel,
  mergeShoppingItems,
  normalizeAmountWithFillTag,
  resolveIngredientIconKey,
  statusFromExpiry,
  storeMatches,
} from './lib/domain';
import {
  RECIPE_CATALOG,
  REFERENCE_MONTH,
  REFERENCE_TODAY_ISO,
  createInitialState,
} from './lib/seedData';
import type {
  AppState,
  InventoryItem,
  PackagingKind,
  PhotoCandidate,
  PlannedRecipe,
  QueueJobNotice,
  RecipeCard,
  ShoppingAction,
  StagedScanEntry,
  TabKey,
  ViewMode,
  WeeklyOffer,
} from './lib/types';
import { AuthScreen } from './views/AuthScreen';
import { BudgetTab } from './views/BudgetTab';
import { CookingTab } from './views/CookingTab';
import { InboxTab } from './views/InboxTab';
import { InventoryTab } from './views/InventoryTab';
import { MobileView } from './views/MobileView';
import { OffersTab } from './views/OffersTab';
import { PlannerTab } from './views/PlannerTab';
import { SettingsTab } from './views/SettingsTab';

const STORAGE_KEY = 'sparkueche_state_v1';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'vorrat', label: '1. Vorrat' },
  { key: 'inbox', label: '2. Inbox & Scan' },
  { key: 'kochen', label: '3. Kochen & Historie' },
  { key: 'angebote', label: '4. Angebote' },
  { key: 'wochenplan', label: '5. Wochenplan' },
  { key: 'budget', label: '6. Budget & Bons' },
  { key: 'einstellungen', label: '7. Einstellungen' },
];

function readInitialQuery(): { tab: TabKey; view: ViewMode } {
  const params = new URLSearchParams(window.location.search);
  const rawTab = (params.get('tab') || 'vorrat').toLowerCase() as TabKey;
  const tab = TABS.some((t) => t.key === rawTab) ? rawTab : 'vorrat';
  const view: ViewMode = params.get('view') === 'mobile' ? 'mobile' : 'desktop';
  return { tab, view };
}

function loadState(): AppState {
  const base = createInitialState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppState>;
      if (Array.isArray(parsed.inventory) && parsed.preferences && parsed.budgetLimits) {
        const mergedStores =
          Array.isArray(parsed.preferences.selectedStores) && parsed.preferences.selectedStores.length > 0
            ? parsed.preferences.selectedStores
            : base.preferences.selectedStores;
        return {
          ...base,
          ...parsed,
          preferences: {
            ...base.preferences,
            ...parsed.preferences,
            selectedStores: mergedStores,
          },
          budgetLimits: {
            ...base.budgetLimits,
            ...parsed.budgetLimits,
          },
        };
      }
    }
  } catch {
    // Fallback to clean deterministic seed data
  }
  return base;
}

export default function App() {
  const serverMode = useMemo(() => isServerMode(), []);
  const todayIso = serverMode ? getLocalTodayIso() : REFERENCE_TODAY_ISO;
  const activeMonth = serverMode ? todayIso.slice(0, 7) : REFERENCE_MONTH;

  const initialQuery = useMemo(() => readInitialQuery(), []);
  const [activeTab, setActiveTab] = useState<TabKey>(initialQuery.tab);
  const [viewMode, setViewMode] = useState<ViewMode>(initialQuery.view);
  const [state, setState] = useState<AppState>(() => (serverMode ? createInitialState() : loadState()));
  const stateRef = useRef(state);
  stateRef.current = state;

  const [pendingShopping, setPendingShopping] = useState<Record<string, ShoppingAction>>({});
  const [queueJobs, setQueueJobs] = useState<QueueJobNotice[]>([]);
  const [queueMax, setQueueMax] = useState(8);

  // Server auth & sync status
  const [authChecking, setAuthChecking] = useState(serverMode);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [serverBusy, setServerBusy] = useState(0);
  const [apiError, setApiError] = useState('');

  const handleApiFailure = useCallback((err: unknown, fallback = 'Aktion fehlgeschlagen.') => {
    if (err instanceof ApiError && err.status === 401) {
      setCurrentUser(null);
      setApiError('');
      return;
    }
    setApiError(err instanceof Error ? err.message : fallback);
  }, []);

  const refreshServerState = useCallback(async () => {
    if (!serverMode) return;
    setSyncing(true);
    try {
      const remote = await api.getState();
      setState((prev) => ({
        ...remote,
        checkedCookSteps: prev.checkedCookSteps,
        replanNotice: prev.replanNotice,
      }));
    } catch (err) {
      handleApiFailure(err, 'Daten konnten nicht geladen werden.');
    } finally {
      setSyncing(false);
    }
  }, [serverMode, handleApiFailure]);

  const runServerMutation = useCallback(
    async (task: () => Promise<unknown>, { trackBusy = false, refresh = true } = {}) => {
      setApiError('');
      if (trackBusy) setServerBusy((c) => c + 1);
      try {
        await task();
        if (refresh) await refreshServerState();
      } catch (err) {
        handleApiFailure(err);
        if (refresh) await refreshServerState();
        throw err;
      } finally {
        if (trackBusy) setServerBusy((c) => Math.max(0, c - 1));
      }
    },
    [handleApiFailure, refreshServerState]
  );

  // Initial session check in server mode
  useEffect(() => {
    if (!serverMode) return;
    let cancelled = false;
    api
      .me()
      .then((res) => {
        if (cancelled) return;
        setNeedsSetup(res.needsSetup);
        setCurrentUser(res.user);
        if (res.user) {
          void refreshServerState();
        }
      })
      .catch((err) => {
        if (!cancelled) handleApiFailure(err, 'Server nicht erreichbar.');
      })
      .finally(() => {
        if (!cancelled) setAuthChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [serverMode, refreshServerState, handleApiFailure]);

  // Poll FIFO Ollama queue while active in server mode
  useEffect(() => {
    if (!serverMode || !currentUser) return;
    let cancelled = false;
    const poll = () => {
      api
        .getQueue()
        .then((q) => {
          if (cancelled) return;
          setQueueJobs(q.jobs);
          setQueueMax(q.maxQueue || 8);
        })
        .catch(() => {
          // Ignore transient poll errors
        });
    };
    poll();
    if (serverBusy === 0 && queueJobs.length === 0) return;
    const timer = window.setInterval(poll, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [serverMode, currentUser, serverBusy, queueJobs.length]);

  // Persist local demo state only in preview mode
  useEffect(() => {
    if (serverMode) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [serverMode, state]);

  useEffect(() => {
    if (serverMode && !currentUser) return;
    const params = new URLSearchParams(window.location.search);
    params.set('tab', activeTab);
    if (viewMode === 'mobile') {
      params.set('view', 'mobile');
    } else {
      params.delete('view');
    }
    const nextUrl = `${window.location.pathname}?${params.toString()}`;
    window.history.replaceState(null, '', nextUrl);
  }, [activeTab, viewMode, serverMode, currentUser]);

  function pushQueueNotice(label: string, model: string, durationMs = 1400) {
    if (serverMode) return;
    const id = `q-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    setQueueJobs((prev) => [
      ...prev,
      { id, label, model, position: prev.length, remainingS: Math.ceil(durationMs / 1000) },
    ]);
    window.setTimeout(() => {
      setQueueJobs((prev) => prev.filter((j) => j.id !== id));
    }, durationMs);
  }

  function handleUpdateInventoryItems(updater: (prev: InventoryItem[]) => InventoryItem[]) {
    const before = stateRef.current.inventory;
    const after = updater(before);
    setState((prev) => ({ ...prev, inventory: after }));
    if (!serverMode) return;

    const beforeMap = new Map(before.map((item) => [item.id, item]));
    const afterMap = new Map(after.map((item) => [item.id, item]));

    void runServerMutation(async () => {
      for (const prevItem of before) {
        if (!afterMap.has(prevItem.id) && /^\d+$/.test(prevItem.id)) {
          await api.deleteInventoryItem(prevItem.id);
        }
      }
      for (const nextItem of after) {
        const prevItem = beforeMap.get(nextItem.id);
        if (!prevItem) {
          await api.createInventoryItem({
            name: nextItem.name,
            quantity: nextItem.quantity,
            amount: nextItem.amount,
            category: nextItem.category,
            status: nextItem.status,
            shelfLifeDays: nextItem.shelfLifeDays,
            expiresAt: nextItem.expiresAt,
          });
          continue;
        }
        if (!/^\d+$/.test(nextItem.id)) continue;
        const patch: Partial<Pick<InventoryItem, 'name' | 'quantity' | 'amount' | 'category' | 'status' | 'shelfLifeDays' | 'expiresAt'>> = {};
        if (prevItem.name !== nextItem.name) patch.name = nextItem.name;
        if (prevItem.quantity !== nextItem.quantity) patch.quantity = nextItem.quantity;
        if (prevItem.amount !== nextItem.amount) patch.amount = nextItem.amount;
        if (prevItem.category !== nextItem.category) patch.category = nextItem.category;
        if (prevItem.status !== nextItem.status) patch.status = nextItem.status;
        if (prevItem.shelfLifeDays !== nextItem.shelfLifeDays) patch.shelfLifeDays = nextItem.shelfLifeDays;
        if (prevItem.expiresAt !== nextItem.expiresAt) patch.expiresAt = nextItem.expiresAt;
        if (Object.keys(patch).length > 0) {
          await api.patchInventoryItem(nextItem.id, patch);
        }
        if (!prevItem.photoVerified && nextItem.photoVerified) {
          await api.verifyInventoryPhoto(nextItem.id);
        }
      }
    }).catch(() => {});
  }

  function applyPendingShoppingActions(fromTabLeave = false) {
    const entries = Object.entries(pendingShopping).filter(([, act]) => act !== 'keep');
    if (entries.length === 0) return;

    if (serverMode) {
      const payload: Record<string, { action: ShoppingAction; item: string; category: string }> = {};
      for (const [id, action] of entries) {
        const target = stateRef.current.shoppingList.find((s) => s.id === id);
        if (!target) continue;
        payload[id] = { action, item: target.item, category: target.category };
      }
      setPendingShopping({});
      setState((prev) => ({
        ...prev,
        replanNotice: fromTabLeave
          ? `${entries.length} vorgemerkte Einkaufslisten-Änderung(en) wurden beim Tab-Wechsel gespeichert.`
          : `${entries.length} Änderung(en) auf die Einkaufsliste angewendet.`,
      }));
      void runServerMutation(() => api.applyShoppingActions(payload)).catch(() => {});
      return;
    }

    setState((prev) => {
      const removedIds = new Set<string>();
      const addedInventory: InventoryItem[] = [];
      const addedExclusions = [...prev.excludedRules];

      for (const [id, action] of entries) {
        const target = prev.shoppingList.find((s) => s.id === id);
        if (!target) continue;
        removedIds.add(id);
        if (action === 'have') {
          const expiresAt = computeExpiresAt(14, new Date(`${todayIso}T12:00:00Z`));
          addedInventory.push({
            id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: target.item,
            quantity: 1,
            amount: '',
            category: target.category,
            status: statusFromExpiry(expiresAt, todayIso),
            shelfLifeDays: 14,
            expiresAt,
            iconKey: resolveIngredientIconKey(target.item),
            photoVerified: detectKnownBrands(target.item).length === 0,
            addedAt: todayIso,
          });
        } else if (action === 'exclude') {
          addedExclusions.push({
            id: `excl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            itemName: target.baseItem || target.item,
            mode: 'never',
          });
        }
      }

      return {
        ...prev,
        inventory: [...addedInventory, ...prev.inventory],
        excludedRules: addedExclusions,
        shoppingList: prev.shoppingList.filter((s) => !removedIds.has(s.id)),
        replanNotice: fromTabLeave
          ? `${entries.length} vorgemerkte Einkaufslisten-Änderung(en) wurden beim Tab-Wechsel gespeichert.`
          : `${entries.length} Änderung(en) auf die Einkaufsliste angewendet.`,
      };
    });
    setPendingShopping({});
  }

  function handleSelectTab(nextTab: TabKey) {
    if (activeTab === 'wochenplan' && nextTab !== 'wochenplan') {
      applyPendingShoppingActions(true);
    }
    setActiveTab(nextTab);
  }

  function handleStageScan(entry: StagedScanEntry, taskLabel: string) {
    pushQueueNotice(taskLabel, state.preferences.visionModel, 1300);
    setState((prev) => ({ ...prev, inbox: [entry, ...prev.inbox] }));
  }

  async function handleUploadScanFiles(scanType: 'receipt' | 'product' | 'flyer', files: File[], store = 'Penny') {
    await runServerMutation(() => api.uploadScan(scanType, files, store), { trackBusy: true });
  }

  function handleCommitScan(entry: StagedScanEntry) {
    if (serverMode) {
      setState((prev) => ({ ...prev, inbox: prev.inbox.filter((e) => e.id !== entry.id) }));
      void runServerMutation(() => api.commitInbox(entry)).catch(() => {});
      return;
    }

    setState((prev) => {
      const nextInbox = prev.inbox.filter((e) => e.id !== entry.id);
      if (entry.scanType === 'flyer') {
        const addedOffers = entry.offers.map((o, idx) => ({
          ...o,
          id: `off-${Date.now()}-${idx}`,
        }));
        return { ...prev, inbox: nextInbox, offers: [...addedOffers, ...prev.offers] };
      }

      const addedInv: InventoryItem[] = entry.items.map((it, idx) => {
        const exp = computeExpiresAt(it.shelfLifeDays || 14, new Date(`${todayIso}T12:00:00Z`));
        return {
          id: `inv-${Date.now()}-${idx}`,
          name: it.name,
          quantity: it.quantity || 1,
          amount: normalizeAmountWithFillTag(it.amount || '', it.isOpened ? '¾ voll' : undefined),
          category: it.category,
          status: statusFromExpiry(exp, todayIso),
          shelfLifeDays: it.shelfLifeDays || 14,
          expiresAt: exp,
          iconKey: resolveIngredientIconKey(it.name),
          photoVerified: detectKnownBrands(it.name).length === 0,
          addedAt: todayIso,
        };
      });

      const nextExpenses = [...prev.expenses];
      const nextReceipts = [...prev.receipts];
      if (entry.scanType === 'receipt') {
        nextReceipts.unshift({
          id: `rcpt-${Date.now()}`,
          sourceLabel: entry.sourceLabel,
          scannedAt: todayIso,
          cookingTotalEur: entry.cookingTotalEur,
          snacksTotalEur: entry.snacksTotalEur,
          otherFoodTotalEur: entry.otherFoodTotalEur,
          excludedNote: entry.excludedNote,
          items: entry.items.map((i) => ({
            name: i.name,
            quantity: i.quantity,
            amount: i.amount,
            priceEur: i.priceEur,
          })),
        });
        if (entry.cookingTotalEur > 0) {
          nextExpenses.unshift({
            id: `exp-c-${Date.now()}`,
            source: entry.sourceLabel,
            amountEur: entry.cookingTotalEur,
            budgetCategory: 'Kochen & Grundnahrungsmittel',
            note: 'Übernommen aus Bon-Scan',
            spentAt: todayIso,
          });
        }
        if (entry.snacksTotalEur > 0) {
          nextExpenses.unshift({
            id: `exp-s-${Date.now()}`,
            source: entry.sourceLabel,
            amountEur: entry.snacksTotalEur,
            budgetCategory: 'Snacks, Süßes & Getränke',
            note: 'Übernommen aus Bon-Scan',
            spentAt: todayIso,
          });
        }
        if (entry.otherFoodTotalEur > 0) {
          nextExpenses.unshift({
            id: `exp-o-${Date.now()}`,
            source: entry.sourceLabel,
            amountEur: entry.otherFoodTotalEur,
            budgetCategory: 'Auswärts / Bäcker / Sonstiges',
            note: 'Übernommen aus Bon-Scan',
            spentAt: todayIso,
          });
        }
      }

      return {
        ...prev,
        inbox: nextInbox,
        inventory: [...addedInv, ...prev.inventory],
        expenses: nextExpenses,
        receipts: nextReceipts,
      };
    });
  }

  function handlePlanRecipe(recipe: RecipeCard) {
    if (serverMode) {
      void runServerMutation(() => api.planRecipe(recipe, todayIso)).catch(() => {});
      return;
    }
    const entry: PlannedRecipe = {
      id: `plan-${Date.now()}`,
      cookDate: todayIso,
      priority: 'normal',
      recipe,
    };
    setState((prev) => ({
      ...prev,
      plannedRecipes: [entry, ...prev.plannedRecipes],
      activeCookRecipeId: entry.id,
    }));
  }

  function handleMarkCooked(planned: PlannedRecipe) {
    if (serverMode) {
      void runServerMutation(() => api.markRecipeCooked(planned.id)).catch(() => {});
      return;
    }
    setState((prev) => {
      const deducted: string[] = [];
      const nextInventory = prev.inventory.flatMap((it) => {
        const iLow = it.name.toLowerCase();
        const usedMatch = planned.recipe.usedIngredients.some((u) => {
          const uLow = u.toLowerCase();
          return iLow.includes(uLow) || uLow.includes(iLow);
        });
        if (!usedMatch) return [it];
        deducted.push(it.name);
        const nextQty = Math.round((it.quantity - 1) * 100) / 100;
        return nextQty <= 0 ? [] : [{ ...it, quantity: nextQty }];
      });

      const remainingPlanned = prev.plannedRecipes.filter((p) => p.id !== planned.id);
      return {
        ...prev,
        inventory: nextInventory,
        plannedRecipes: remainingPlanned,
        activeCookRecipeId: remainingPlanned[0]?.id ?? null,
        cookedRecipes: [
          {
            id: `cook-${Date.now()}`,
            cookedAt: todayIso,
            recipe: planned.recipe,
            deductedItems: deducted,
          },
          ...prev.cookedRecipes,
        ],
      };
    });
  }

  function handleToggleShopping(id: string) {
    const target = stateRef.current.shoppingList.find((s) => s.id === id);
    const nextChecked = target ? !target.checked : true;
    setState((prev) => ({
      ...prev,
      shoppingList: prev.shoppingList.map((s) => (s.id === id ? { ...s, checked: nextChecked } : s)),
    }));
    if (serverMode) {
      void runServerMutation(() => api.patchShoppingItem(id, nextChecked), { refresh: false }).catch(() => {});
    }
  }

  function handleSwapShoppingOffer(itemId: string, offer: WeeklyOffer) {
    setState((prev) => ({
      ...prev,
      shoppingList: prev.shoppingList.map((s) =>
        s.id === itemId
          ? {
              ...s,
              store: offer.store,
              offerStore: offer.store,
              offerPrice: offer.price,
              iconKey: offer.iconKey || s.iconKey || resolveIngredientIconKey(s.item),
              imageUrl: offer.imageUrl || s.imageUrl,
            }
          : s
      ),
      replanNotice: `Auf ${offer.store} (${offer.price.toFixed(2).replace('.', ',')} €) umgestellt.`,
    }));
    if (serverMode) {
      void runServerMutation(() =>
        api.updateShoppingItemOffer(itemId, {
          store: offer.store,
          offerStore: offer.store,
          offerProduct: offer.product,
          offerPrice: offer.price,
        })
      ).catch(() => {});
    }
  }

  async function handleEnrichImages(scope: 'offers' | 'inventory' | 'all'): Promise<string> {
    const res = await api.enrichImages(scope, 24);
    await refreshServerState();
    const totalUpdated = (res.offersUpdated || 0) + (res.inventoryUpdated || 0);
    if (totalUpdated === 0) {
      return `Geprüft (${res.attempted}) — keine weiteren passenden Produktbilder gefunden.`;
    }
    return `${totalUpdated} Produktbild(er) geladen (${res.offersUpdated} Angebote, ${res.inventoryUpdated} Vorrat).`;
  }

  async function handleFetchPhotoCandidates(
    itemId: string,
    query: string,
    packaging: PackagingKind
  ): Promise<PhotoCandidate[]> {
    const res = await api.getInventoryPhotoCandidates(itemId, query, packaging);
    return (res.candidates || []).map((c, idx) => {
      const title = c.title || query;
      const pkgKind = c.packaging_kind || c.actual_container || '';
      const pkgLabel = c.packaging_label || getPackagingLabel(pkgKind);
      return {
        id: `srv-cand-${idx}-${c.source || 'src'}`,
        title,
        brand: c.brand || '',
        packaging: pkgLabel || pkgKind,
        packagingLabel: pkgLabel,
        quantity: c.quantity || '',
        iconKey: resolveIngredientIconKey(title),
        imageUrl: c.image_url || undefined,
        source: c.source || 'openfoodfacts',
        score: typeof c.score === 'number' ? c.score : 0,
        brandConflict: Boolean(c.brand_conflict),
        containerConflict: Boolean(c.container_conflict),
        autoVerify: Boolean(c.auto_verify),
        reasons: Array.isArray(c.reasons) ? c.reasons : [],
      };
    });
  }

  async function handlePickPhotoCandidate(itemId: string, imageUrl: string): Promise<string> {
    const res = await api.pickInventoryPhoto(itemId, imageUrl);
    await refreshServerState();
    return res.customImageDataUrl;
  }

  async function handleUploadInventoryPhoto(itemId: string, file: File): Promise<string> {
    const res = await api.uploadInventoryPhoto(itemId, file);
    await refreshServerState();
    return res.customImageDataUrl;
  }

  async function handleLogout() {
    try {
      await api.logout();
    } catch {
      // Clear local session view regardless
    }
    setCurrentUser(null);
    setPendingShopping({});
    setQueueJobs([]);
  }

  const cookingSpentCurrent = useMemo(
    () =>
      state.expenses
        .filter(
          (e) =>
            e.spentAt.startsWith(activeMonth) &&
            e.budgetCategory === 'Kochen & Grundnahrungsmittel'
        )
        .reduce((sum, e) => sum + e.amountEur, 0),
    [state.expenses, activeMonth]
  );

  const cookingPacing = useMemo(
    () =>
      calculateBudgetPacing(
        state.budgetLimits['Kochen & Grundnahrungsmittel'],
        cookingSpentCurrent,
        activeMonth,
        todayIso
      ),
    [state.budgetLimits, cookingSpentCurrent, activeMonth, todayIso]
  );

  const activePlanned =
    state.plannedRecipes.find((p) => p.id === state.activeCookRecipeId) ??
    state.plannedRecipes[0] ??
    null;

  if (serverMode && authChecking) {
    return (
      <div className="min-h-screen bg-[#120F14] text-[#CFC1CB] flex items-center justify-center text-sm">
        SparKüche wird geladen …
      </div>
    );
  }

  if (serverMode && !currentUser) {
    return (
      <AuthScreen
        needsSetup={needsSetup}
        onAuthenticated={(user) => {
          setNeedsSetup(false);
          setCurrentUser(user);
          void refreshServerState();
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#120F14] text-[#F5EFF3]">
      <header className="border-b border-[#F5EFF3]/10 bg-[#161119]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-3">
            <span className="font-serif text-xl sm:text-2xl font-semibold tracking-tight text-[#F5EFF3]">
              SparKüche
            </span>
            <span className="hidden md:inline text-xs text-[#A896A3]">
              {state.preferences.city || state.preferences.locationHint}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div
              className="inline-flex items-center rounded-lg bg-[#120F14] p-1 border border-[#F5EFF3]/10"
              role="group"
              aria-label="Darstellungsmodus"
            >
              <button
                type="button"
                onClick={() => setViewMode('desktop')}
                aria-pressed={viewMode === 'desktop'}
                className={`h-8 px-2.5 sm:px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  viewMode === 'desktop'
                    ? 'bg-[#6D214F] text-[#F5EFF3]'
                    : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>PC-Ansicht</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('mobile')}
                aria-pressed={viewMode === 'mobile'}
                className={`h-8 px-2.5 sm:px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  viewMode === 'mobile'
                    ? 'bg-[#6D214F] text-[#F5EFF3]'
                    : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Handy-Modus</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => (serverMode ? void refreshServerState() : setState(loadState()))}
              aria-label="Ansicht synchronisieren"
              className="h-10 px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 hover:border-[#C94B82]/50 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Sync</span>
            </button>
            {serverMode && currentUser && (
              <button
                type="button"
                onClick={() => void handleLogout()}
                aria-label={`Abmelden (${currentUser.username})`}
                className="h-10 px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 hover:border-[#E66A6A]/50 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Abmelden</span>
              </button>
            )}
          </div>
        </div>

        {viewMode === 'desktop' && (
          <div className="max-w-[1320px] mx-auto px-4 sm:px-6 overflow-x-auto">
            <nav
              role="tablist"
              aria-label="Hauptnavigation"
              className="flex items-center gap-1 border-t border-[#F5EFF3]/[0.06] py-1.5 min-w-max"
            >
              {TABS.map((tab) => {
                const selected = activeTab === tab.key;
                const badge = tab.key === 'inbox' && state.inbox.length > 0 ? ` (${state.inbox.length})` : '';
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => handleSelectTab(tab.key)}
                    className={`h-9 px-3 rounded-md text-xs sm:text-sm font-medium whitespace-nowrap transition-colors ${
                      selected
                        ? 'bg-[#6D214F] text-[#F5EFF3]'
                        : 'text-[#CFC1CB] hover:text-[#F5EFF3] hover:bg-[#1D1620]'
                    }`}
                  >
                    {tab.label}
                    {badge}
                  </button>
                );
              })}
            </nav>
          </div>
        )}
      </header>

      {apiError && (
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 pt-3">
          <div
            role="alert"
            className="rounded-lg bg-[#E66A6A]/15 border border-[#E66A6A]/45 px-4 py-2 text-xs text-[#F5B5B5] flex items-center justify-between gap-3"
          >
            <span>{apiError}</span>
            <button
              type="button"
              onClick={() => setApiError('')}
              aria-label="Fehlermeldung schließen"
              className="p-0.5 hover:text-[#F5EFF3]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {queueJobs.length > 0 && (
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 pt-3">
          <div
            role="status"
            className="rounded-lg bg-[#6D214F]/25 border border-[#C94B82]/45 px-4 py-2 text-xs text-[#F5EFF3]"
          >
            <span className="font-semibold">Warteschlange:</span> {queueJobs[0].label} (
            {queueJobs[0].model}) · {queueJobs.length}/{queueMax} aktiv
            {queueJobs[0].remainingS > 0 ? ` · ca. ${queueJobs[0].remainingS} s` : ''}
          </div>
        </div>
      )}

      <main className="max-w-[1320px] mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {viewMode === 'mobile' ? (
          <MobileView
            inboxCount={state.inbox.length}
            shoppingList={state.shoppingList}
            activePlanned={activePlanned}
            checkedSteps={state.checkedCookSteps}
            selectedStores={state.preferences.selectedStores}
            serverMode={serverMode}
            onUploadScanFiles={serverMode ? handleUploadScanFiles : undefined}
            onStageScan={handleStageScan}
            onToggleShopping={handleToggleShopping}
            onToggleStep={(key) =>
              setState((prev) => ({
                ...prev,
                checkedCookSteps: { ...prev.checkedCookSteps, [key]: !prev.checkedCookSteps[key] },
              }))
            }
            onMarkCooked={handleMarkCooked}
          />
        ) : activeTab === 'vorrat' ? (
          <InventoryTab
            items={state.inventory}
            viewStyle={state.inventoryView}
            receipts={state.receipts}
            onEnrichImages={serverMode ? () => handleEnrichImages('inventory') : undefined}
            onFetchPhotoCandidates={serverMode ? handleFetchPhotoCandidates : undefined}
            onPickPhotoCandidate={serverMode ? handlePickPhotoCandidate : undefined}
            onUploadPhoto={serverMode ? handleUploadInventoryPhoto : undefined}
            onChangeView={(inventoryView) => {
              setState((prev) => ({ ...prev, inventoryView }));
              if (serverMode) {
                void runServerMutation(() => api.patchPreferences({ inventoryView }), { refresh: false }).catch(() => {});
              }
            }}
            onUpdateItems={handleUpdateInventoryItems}
          />
        ) : activeTab === 'inbox' ? (
          <InboxTab
            entries={state.inbox}
            visionModel={state.preferences.visionModel}
            selectedStores={state.preferences.selectedStores}
            serverMode={serverMode}
            onUploadScanFiles={serverMode ? handleUploadScanFiles : undefined}
            onStageScan={handleStageScan}
            onCommitScan={handleCommitScan}
            onDiscardScan={(id) => {
              setState((prev) => ({ ...prev, inbox: prev.inbox.filter((e) => e.id !== id) }));
              if (serverMode) {
                void runServerMutation(() => api.deleteInbox(id)).catch(() => {});
              }
            }}
          />
        ) : activeTab === 'kochen' ? (
          <CookingTab
            inventory={state.inventory}
            diet={state.preferences.diet}
            hasScale={Boolean(state.equipment['Küchenwaage'])}
            excludedRules={state.excludedRules}
            plannedRecipes={state.plannedRecipes}
            cookedRecipes={state.cookedRecipes}
            activeCookRecipeId={state.activeCookRecipeId}
            checkedSteps={state.checkedCookSteps}
            onPlanRecipe={handlePlanRecipe}
            onRemovePlanned={(id) => {
              setState((prev) => ({
                ...prev,
                plannedRecipes: prev.plannedRecipes.filter((p) => p.id !== id),
              }));
              if (serverMode) {
                void runServerMutation(() => api.deletePlannedRecipe(id)).catch(() => {});
              }
            }}
            onSelectActiveCook={(activeCookRecipeId) =>
              setState((prev) => ({ ...prev, activeCookRecipeId }))
            }
            onToggleStep={(key) =>
              setState((prev) => ({
                ...prev,
                checkedCookSteps: { ...prev.checkedCookSteps, [key]: !prev.checkedCookSteps[key] },
              }))
            }
            onMarkCooked={handleMarkCooked}
            onRunRescueNotice={() =>
              pushQueueNotice('Reste-Retter Rezepte', state.preferences.recipeModel, 900)
            }
            onGenerateRescueLive={
              serverMode
                ? async (wish) => {
                    setServerBusy((c) => c + 1);
                    try {
                      return await api.generateRescueRecipes(wish);
                    } finally {
                      setServerBusy((c) => Math.max(0, c - 1));
                    }
                  }
                : undefined
            }
            onAskFollowupLive={
              serverMode
                ? async (recipe, question) => {
                    setServerBusy((c) => c + 1);
                    try {
                      const ctx = `${recipe.title}\nZutaten: ${recipe.ingredients.map((i) => `${i.amount} ${i.name}`).join(', ')}\nSchritte: ${recipe.steps.join(' ')}`;
                      const res = await api.askRecipeFollowup(ctx, question);
                      return res.answer;
                    } finally {
                      setServerBusy((c) => Math.max(0, c - 1));
                    }
                  }
                : undefined
            }
          />
        ) : activeTab === 'angebote' ? (
          <OffersTab
            offers={state.offers}
            locationHint={state.preferences.locationHint}
            selectedStores={state.preferences.selectedStores}
            includeSnacks={state.preferences.includeSnacksInOffers}
            includeNonFood={state.preferences.includeNonFoodInOffers}
            onEnrichImages={serverMode ? () => handleEnrichImages('offers') : undefined}
            onFetchWeeklyOffers={
              serverMode
                ? async (storeFilter) => {
                    await runServerMutation(
                      () =>
                        api.fetchWeeklyOffers(storeFilter === 'Alle' ? undefined : [storeFilter], {
                          includeSnacks: stateRef.current.preferences.includeSnacksInOffers,
                          includeNonFood: stateRef.current.preferences.includeNonFoodInOffers,
                        }),
                      { trackBusy: true }
                    );
                  }
                : undefined
            }
            onToggleIncludeSnacks={(includeSnacksInOffers) => {
              setState((prev) => ({
                ...prev,
                preferences: { ...prev.preferences, includeSnacksInOffers },
              }));
              if (serverMode) {
                void runServerMutation(() => api.patchPreferences({ includeSnacksInOffers }), { refresh: false }).catch(() => {});
              }
            }}
            onToggleIncludeNonFood={(includeNonFoodInOffers) => {
              setState((prev) => ({
                ...prev,
                preferences: { ...prev.preferences, includeNonFoodInOffers },
              }));
              if (serverMode) {
                void runServerMutation(() => api.patchPreferences({ includeNonFoodInOffers }), { refresh: false }).catch(() => {});
              }
            }}
            onAddToShopping={(offer) => {
              const label = offer.unit ? `${offer.product} ${offer.unit}` : offer.product;
              setState((prev) => ({
                ...prev,
                shoppingList: mergeShoppingItems(
                  prev.shoppingList,
                  [
                    {
                      item: label,
                      store: offer.store,
                      offerStore: offer.store,
                      offerPrice: offer.price,
                    },
                  ],
                  []
                ),
              }));
              if (serverMode) {
                void runServerMutation(() =>
                  api.createShoppingItem({
                    item: label,
                    store: offer.store,
                    offerStore: offer.store,
                    offerPrice: offer.price,
                  })
                ).catch(() => {});
              }
            }}
            onAddManualOffer={(offer) => {
              if (serverMode) {
                void runServerMutation(() => api.createOffer(offer)).catch(() => {});
                return;
              }
              setState((prev) => ({
                ...prev,
                offers: [{ ...offer, id: `off-${Date.now()}` }, ...prev.offers],
              }));
            }}
            onDeleteOffer={(id) => {
              setState((prev) => ({ ...prev, offers: prev.offers.filter((o) => o.id !== id) }));
              if (serverMode) {
                void runServerMutation(() => api.deleteOffer(id)).catch(() => {});
              }
            }}
            onClearOffers={(store) => {
              setState((prev) => ({
                ...prev,
                offers: store === 'Alle' ? [] : prev.offers.filter((o) => !storeMatches(o.store, store)),
              }));
              if (serverMode) {
                void runServerMutation(() => api.clearOffers(store)).catch(() => {});
              }
            }}
          />
        ) : activeTab === 'wochenplan' ? (
          <PlannerTab
            mealPlan={state.mealPlan}
            weeklyTargetEur={cookingPacing.weeklyTarget}
            shoppingList={state.shoppingList}
            offers={state.offers}
            selectedStores={state.preferences.selectedStores}
            pendingActions={pendingShopping}
            replanNotice={state.replanNotice}
            onSwapShoppingOffer={handleSwapShoppingOffer}
            onDismissReplanNotice={() => setState((prev) => ({ ...prev, replanNotice: null }))}
            onReplanWeek={() => {
              if (serverMode) {
                void runServerMutation(() => api.generateMealPlan(''), { trackBusy: true }).catch(() => {});
                return;
              }
              pushQueueNotice('7-Tage-Wochenplan', state.preferences.recipeModel, 1000);
              setState((prev) => {
                const rotated = [...prev.mealPlan.days.slice(1), prev.mealPlan.days[0]].map(
                  (d, idx) => ({ ...d, day: prev.mealPlan.days[idx].day, dateIso: prev.mealPlan.days[idx].dateIso })
                );
                return { ...prev, mealPlan: { ...prev.mealPlan, days: rotated } };
              });
            }}
            onReplanDay={(dayIdx) => {
              const targetDay = state.mealPlan.days[dayIdx]?.day || '';
              if (serverMode) {
                void runServerMutation(() => api.generateMealPlan(targetDay), { trackBusy: true }).catch(() => {});
                return;
              }
              pushQueueNotice('Tag neu planen', state.preferences.recipeModel, 800);
              setState((prev) => {
                const days = [...prev.mealPlan.days];
                const alt = RECIPE_CATALOG[(dayIdx + Math.floor(Date.now() / 1000)) % RECIPE_CATALOG.length];
                days[dayIdx] = {
                  ...days[dayIdx],
                  mealTitle: alt.title,
                  prepTime: alt.prepTime,
                  estimatedCostEur: alt.estimatedExtraCostEur,
                  storeHint: alt.missingIngredients.length === 0 ? 'Vorrat' : 'Penny',
                  usedFromPantry: alt.usedIngredients.slice(0, 3),
                  buyItems: alt.missingIngredients,
                };
                return { ...prev, mealPlan: { ...prev.mealPlan, days } };
              });
            }}
            onAddShoppingItem={(item, store) => {
              setState((prev) => ({
                ...prev,
                shoppingList: mergeShoppingItems(prev.shoppingList, [{ item, store }], []),
              }));
              if (serverMode) {
                void runServerMutation(() => api.createShoppingItem({ item, store })).catch(() => {});
              }
            }}
            onToggleChecked={handleToggleShopping}
            onQueueAction={(id, action) =>
              setPendingShopping((prev) => ({ ...prev, [id]: action }))
            }
            onApplyPending={() => applyPendingShoppingActions(false)}
            onClearChecked={() => {
              setState((prev) => ({
                ...prev,
                shoppingList: prev.shoppingList.filter((s) => !s.checked),
              }));
              if (serverMode) {
                void runServerMutation(() => api.clearCheckedShopping()).catch(() => {});
              }
            }}
          />
        ) : activeTab === 'budget' ? (
          <BudgetTab
            limits={state.budgetLimits}
            expenses={state.expenses}
            receipts={state.receipts}
            defaultMonth={activeMonth}
            onUpdateLimit={(cat, val) => {
              setState((prev) => ({
                ...prev,
                budgetLimits: { ...prev.budgetLimits, [cat]: val },
              }));
              if (serverMode) {
                void runServerMutation(() => api.setBudgetLimit(cat, val), { refresh: false }).catch(() => {});
              }
            }}
            onAddExpense={(entry) => {
              if (serverMode) {
                void runServerMutation(() => api.createExpense(entry)).catch(() => {});
                return;
              }
              setState((prev) => ({
                ...prev,
                expenses: [{ ...entry, id: `exp-${Date.now()}` }, ...prev.expenses],
              }));
            }}
            onDeleteExpense={(id) => {
              setState((prev) => ({
                ...prev,
                expenses: prev.expenses.filter((e) => e.id !== id),
              }));
              if (serverMode) {
                void runServerMutation(() => api.deleteExpense(id)).catch(() => {});
              }
            }}
          />
        ) : (
          <SettingsTab
            preferences={state.preferences}
            equipment={state.equipment}
            excludedRules={state.excludedRules}
            serverMode={serverMode}
            currentUser={currentUser}
            onUpdatePreferences={(patch) => {
              const cur = stateRef.current.preferences;
              const next = { ...cur, ...patch };
              const locationFieldChanged =
                patch.postalCode !== undefined ||
                patch.city !== undefined ||
                patch.nearbyAreas !== undefined ||
                patch.aldiRegion !== undefined;
              const effectivePatch =
                locationFieldChanged && patch.locationHint === undefined
                  ? {
                      ...patch,
                      locationHint: formatLocationHint(
                        next.postalCode,
                        next.city,
                        next.nearbyAreas,
                        next.aldiRegion
                      ),
                    }
                  : patch;
              setState((prev) => ({
                ...prev,
                preferences: { ...prev.preferences, ...effectivePatch },
              }));
              if (serverMode) {
                void runServerMutation(() => api.patchPreferences(effectivePatch), { refresh: false }).catch(() => {});
              }
            }}
            onToggleEquipment={(name) => {
              const nextVal = !stateRef.current.equipment[name];
              setState((prev) => ({
                ...prev,
                equipment: { ...prev.equipment, [name]: nextVal },
              }));
              if (serverMode) {
                void runServerMutation(() => api.setEquipment(name, nextVal), { refresh: false }).catch(() => {});
              }
            }}
            onAddExcluded={(rule) => {
              if (serverMode) {
                void runServerMutation(() => api.createExclusion(rule)).catch(() => {});
                return;
              }
              setState((prev) => ({
                ...prev,
                excludedRules: [...prev.excludedRules, { ...rule, id: `excl-${Date.now()}` }],
              }));
            }}
            onDeleteExcluded={(id) => {
              setState((prev) => ({
                ...prev,
                excludedRules: prev.excludedRules.filter((r) => r.id !== id),
              }));
              if (serverMode) {
                void runServerMutation(() => api.deleteExclusion(id)).catch(() => {});
              }
            }}
            onResetDemoData={() => {
              window.localStorage.removeItem(STORAGE_KEY);
              setState(createInitialState());
              setPendingShopping({});
            }}
          />
        )}
      </main>
    </div>
  );
}
