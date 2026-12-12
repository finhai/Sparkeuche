import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  CalendarDays,
  Camera,
  Check,
  ChefHat,
  Clock,
  EyeOff,
  Filter,
  ImagePlus,
  Inbox,
  Link2,
  Loader2,
  Menu,
  MessageSquare,
  Minus,
  Monitor,
  Package,
  PackageOpen,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ScanBarcode,
  Send,
  Settings,
  ShieldCheck,
  ShoppingBasket,
  ShoppingCart,
  Sparkles,
  Sun,
  Tag,
  Wallet,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import { ApplianceIdentifyModal } from '../components/ApplianceIdentifyModal';
import { BarcodeScannerModal, type BarcodeConfirmPayload } from '../components/BarcodeScannerModal';
import { InventoryStockEditor } from '../components/InventoryStockEditor';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { ProductGlyph } from '../components/ProductGlyph';
import {
  DEFAULT_OFFER_EXCLUSIONS,
  DEFAULT_STORES,
  INVENTORY_CATEGORIES,
  OFFER_EXCLUSION_PRESETS,
  calculateShoppingCostSummary,
  computeDiscountPercent,
  computeExpiresAt,
  computeNormalizedUnitPrice,
  detectContainerKind,
  detectKnownBrands,
  evaluateOfferExclusion,
  formatEur,
  formatExpiryLabel,
  getStoreEmptyBadgeMeta,
  isNonFoodOfferCategory,
  normalizeAmountWithFillTag,
  resolveIngredientIconKey,
  scaleIngredientAmount,
  statusFromExpiry,
  storeMatches,
} from '../lib/domain';
import { getOfflineQueueCount, subscribeOfflineQueue } from '../lib/offlineQueue';
import {
  buildPortraitCameraConstraints,
  captureUprightVideoFrame,
  classifyPreviewScan,
  formatDetectedScanLabel,
  getRotatedVideoClass,
  normalizeAndRotateImageFile,
  rotateClockwise,
} from '../lib/imageOrientation';
import { lookupLocalBarcode } from '../lib/localCatalog';
import {
  DEFAULT_EXPIRY_NOTIFICATIONS,
  buildExpiryAlertSummary,
  getNotificationPermission,
  isNotificationSupported,
  requestNotificationPermission,
  sendBrowserNotification,
} from '../lib/notifications';
import { previewIdentifyAppliance } from '../lib/plannerLogic';
import { REFERENCE_TODAY_ISO, SAMPLE_SCANS } from '../lib/seedData';
import { computeStockMetrics, consumeOneUnit, openSealedPack, suggestShelfLifeAfterOpen } from '../lib/stock';
import type {
  ApplianceIdentifyResult,
  ApplianceProfile,
  BarcodeLookupResult,
  CalendarDayEntry,
  CookedComponent,
  CustomStoreSource,
  DetectedScanType,
  ExpiryNotificationPreferences,
  InventoryCategory,
  InventoryItem,
  OfferExclusionGroupKey,
  OfferExclusionPreferences,
  OfferFetchReport,
  PackagingKind,
  PhotoCandidate,
  PlannedRecipe,
  QuarterTurn,
  ScanUploadResult,
  ScanUploadType,
  ShoppingItem,
  StagedScanEntry,
  TabKey,
  WeeklyOffer,
} from '../lib/types';

export type MobileTab = 'camera' | 'inventory' | 'shopping' | 'cook' | 'more';

export type MobileParitySection =
  | 'planner'
  | 'inbox'
  | 'offers'
  | 'calendar'
  | 'budget'
  | 'cooking_full'
  | 'inventory_full'
  | 'settings';

interface QueuedShot {
  id: string;
  file: File;
  previewUrl: string;
  width: number;
  height: number;
  rotation: QuarterTurn;
  bakedRotation: boolean;
}

interface MobileViewProps {
  initialTab?: MobileTab;
  explicitInitialTab?: boolean;
  inboxCount: number;
  inventory?: InventoryItem[];
  shoppingList: ShoppingItem[];
  offers?: WeeklyOffer[];
  customStores?: CustomStoreSource[];
  lastOfferFetchReport?: OfferFetchReport | null;
  offerExclusions?: OfferExclusionPreferences;
  onUpdateOfferExclusions?: (next: OfferExclusionPreferences) => void;
  plannedRecipes?: PlannedRecipe[];
  activePlanned: PlannedRecipe | null;
  onSelectActiveCook?: (id: string) => void;
  checkedSteps: Record<string, boolean>;
  selectedStores?: string[];
  todayIso?: string;
  calendarDays?: CalendarDayEntry[];
  cookedComponents?: CookedComponent[];
  expiryNotifications?: ExpiryNotificationPreferences;
  serverMode?: boolean;
  syncingNow?: boolean;
  offlineFallbackMode?: boolean;
  lastSnapshotAt?: string;
  onReconnectServer?: () => Promise<void>;
  onRefresh?: () => Promise<void>;
  onFetchWeeklyOffers?: (store: string) => Promise<OfferFetchReport | void>;
  onUploadScanFiles?: (
    scanType: ScanUploadType,
    files: File[],
    store?: string,
    rotation?: QuarterTurn
  ) => Promise<ScanUploadResult>;
  onStageScan: (entry: StagedScanEntry, taskLabel: string) => void;
  onUpdateInventoryItems?: (updater: (prev: InventoryItem[]) => InventoryItem[]) => void;
  onToggleShopping: (id: string) => void;
  onAddShoppingItem?: (itemName: string, store?: string) => void;
  onAddOfferToShopping?: (offer: WeeklyOffer) => void;
  onClearCheckedShopping?: () => void;
  onToggleStep: (key: string) => void;
  onMarkCooked: (
    planned: PlannedRecipe,
    opts?: {
      servingsScale?: number;
      leftoverPortions?: number;
      leftoverStorage?: 'fridge' | 'freezer';
    }
  ) => void;
  onSwitchToDesktop: (targetTab?: TabKey) => void;
  onUpdateExpiryNotifications?: (patch: Partial<ExpiryNotificationPreferences>) => void;
  onLookupBarcode?: (ean: string) => Promise<BarcodeLookupResult>;
  onAddFromBarcode?: (payload: BarcodeConfirmPayload) => Promise<void>;
  equipmentKeys?: string[];
  onIdentifyAppliance?: (file: File, rotateDeg: QuarterTurn) => Promise<ApplianceIdentifyResult>;
  onSaveAppliance?: (payload: Omit<ApplianceProfile, 'id' | 'addedAt'>) => Promise<void> | void;
  linkedDeviceCount?: number;
  syncConnected?: boolean;
  onOpenLinkedDevices?: () => void;
  onFetchPhotoCandidates?: (
    itemId: string,
    query: string,
    packaging: PackagingKind,
    ean?: string
  ) => Promise<PhotoCandidate[]>;
  onPickPhotoCandidate?: (itemId: string, imageUrl: string) => Promise<string>;
  onClearPhoto?: (itemId: string) => Promise<void>;
  renderParitySection?: (section: MobileParitySection) => React.ReactNode;
}

const MOBILE_SESSION_STORAGE_KEY = 'sparkueche_mobile_session_v1';

interface MobileSessionSnapshot {
  tab: MobileTab;
  shoppingSubTab: 'list' | 'offers' | 'planner';
  cookSubTab: 'guide' | 'recipes';
  invViewMode: 'quick' | 'full';
  activeMoreSection: MobileParitySection | null;
  shopGroupedByStore: boolean;
  offerStoreFilter: string;
  cookServingsById: Record<string, number>;
  checkedCookIngredients: Record<string, boolean>;
  timerDurationSec: number;
  timerEndAtMs: number | null;
  savedAt: string;
}

function loadMobileSession(): Partial<MobileSessionSnapshot> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(MOBILE_SESSION_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<MobileSessionSnapshot>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function formatTimerClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const PREVIEW_CYCLE: DetectedScanType[] = ['receipt', 'product', 'flyer'];

const SwipeRow: React.FC<{
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  leftHint?: string;
  rightHint?: string;
  children: React.ReactNode;
}> = ({ onSwipeLeft, onSwipeRight, leftHint, rightHint, children }) => {
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const [offsetX, setOffsetX] = useState(0);
  const [lockedAxis, setLockedAxis] = useState<'h' | 'v' | null>(null);

  return (
    <div className="relative overflow-hidden bg-[#161119]">
      {offsetX > 12 && rightHint && (
        <div className="absolute inset-y-0 left-0 flex items-center pl-4 text-xs font-semibold text-[#6EC494] pointer-events-none">
          {rightHint}
        </div>
      )}
      {offsetX < -12 && leftHint && (
        <div className="absolute inset-y-0 right-0 flex items-center pr-4 text-xs font-semibold text-[#DE6B9C] pointer-events-none">
          {leftHint}
        </div>
      )}
      <div
        onTouchStart={(e) => {
          const t = e.touches[0];
          startRef.current = { x: t.clientX, y: t.clientY };
          setLockedAxis(null);
        }}
        onTouchMove={(e) => {
          if (!startRef.current) return;
          const t = e.touches[0];
          const dx = t.clientX - startRef.current.x;
          const dy = t.clientY - startRef.current.y;
          let axis = lockedAxis;
          if (!axis && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
            axis = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
            setLockedAxis(axis);
          }
          if (axis === 'h') {
            const clamped = Math.max(onSwipeLeft ? -96 : 0, Math.min(onSwipeRight ? 96 : 0, dx));
            setOffsetX(clamped);
          }
        }}
        onTouchEnd={() => {
          if (offsetX <= -56 && onSwipeLeft) {
            onSwipeLeft();
          } else if (offsetX >= 56 && onSwipeRight) {
            onSwipeRight();
          }
          startRef.current = null;
          setLockedAxis(null);
          setOffsetX(0);
        }}
        onTouchCancel={() => {
          startRef.current = null;
          setLockedAxis(null);
          setOffsetX(0);
        }}
        style={offsetX !== 0 ? { transform: `translateX(${offsetX}px)` } : undefined}
        className="relative bg-[#1D1620] transition-transform duration-150 ease-out"
      >
        {children}
      </div>
    </div>
  );
};

export const MobileView: React.FC<MobileViewProps> = ({
  initialTab = 'shopping',
  explicitInitialTab = false,
  inboxCount,
  inventory = [],
  shoppingList,
  offers = [],
  customStores = [],
  lastOfferFetchReport = null,
  offerExclusions,
  onUpdateOfferExclusions,
  plannedRecipes = [],
  activePlanned,
  onSelectActiveCook,
  checkedSteps,
  selectedStores,
  todayIso = REFERENCE_TODAY_ISO,
  calendarDays = [],
  cookedComponents = [],
  expiryNotifications = DEFAULT_EXPIRY_NOTIFICATIONS,
  serverMode = false,
  syncingNow = false,
  offlineFallbackMode = false,
  lastSnapshotAt = '',
  onReconnectServer,
  onRefresh,
  onFetchWeeklyOffers,
  onUploadScanFiles,
  onStageScan,
  onUpdateInventoryItems,
  onToggleShopping,
  onAddShoppingItem,
  onAddOfferToShopping,
  onClearCheckedShopping,
  onToggleStep,
  onMarkCooked,
  onSwitchToDesktop,
  onUpdateExpiryNotifications,
  onLookupBarcode,
  onAddFromBarcode,
  equipmentKeys = [],
  onIdentifyAppliance,
  onSaveAppliance,
  linkedDeviceCount = 0,
  syncConnected = false,
  onOpenLinkedDevices,
  onFetchPhotoCandidates,
  onPickPhotoCandidate,
  onClearPhoto,
  renderParitySection,
}) => {
  const storeOptions = useMemo(() => {
    const base = selectedStores && selectedStores.length > 0 ? [...selectedStores] : [...DEFAULT_STORES];
    for (const cs of customStores) {
      if (cs.name && !base.some((s) => storeMatches(cs.name, s))) {
        base.push(cs.name);
      }
    }
    return base;
  }, [selectedStores, customStores]);

  const initialSession = useMemo(() => loadMobileSession(), []);
  const [tab, setTab] = useState<MobileTab>(() =>
    explicitInitialTab
      ? initialTab ?? 'shopping'
      : initialSession.tab ?? initialTab ?? 'shopping'
  );
  const [shoppingSubTab, setShoppingSubTab] = useState<'list' | 'offers' | 'planner'>(() =>
    initialSession.shoppingSubTab === 'offers' ||
    initialSession.shoppingSubTab === 'planner' ||
    initialSession.shoppingSubTab === 'list'
      ? initialSession.shoppingSubTab
      : 'list'
  );
  const [cookSubTab, setCookSubTab] = useState<'guide' | 'recipes'>(() =>
    initialSession.cookSubTab === 'recipes' ? 'recipes' : 'guide'
  );
  const [invViewMode, setInvViewMode] = useState<'quick' | 'full'>(() =>
    initialSession.invViewMode === 'full' ? 'full' : 'quick'
  );
  const [activeMoreSection, setActiveMoreSection] = useState<MobileParitySection | null>(() =>
    initialSession.activeMoreSection ?? null
  );
  const [shopGroupedByStore, setShopGroupedByStore] = useState<boolean>(() =>
    Boolean(initialSession.shopGroupedByStore)
  );
  const [offerStoreFilter, setOfferStoreFilter] = useState<string>(() =>
    initialSession.offerStoreFilter || 'Alle'
  );
  const [offerSearch, setOfferSearch] = useState('');
  const [showMobileOfferFilters, setShowMobileOfferFilters] = useState(false);
  const [mobileOffersFetching, setMobileOffersFetching] = useState(false);
  const [mobileOfferHint, setMobileOfferHint] = useState('');
  const [localOfferExclusions, setLocalOfferExclusions] = useState<OfferExclusionPreferences>(
    DEFAULT_OFFER_EXCLUSIONS
  );
  const activeOfferExclusions = offerExclusions ?? localOfferExclusions;
  const setMobileOfferExclusions = (next: OfferExclusionPreferences) => {
    if (onUpdateOfferExclusions) {
      onUpdateOfferExclusions(next);
    } else {
      setLocalOfferExclusions(next);
    }
  };

  const [storeHint, setStoreHint] = useState('');
  const [rotation, setRotation] = useState<QuarterTurn>(0);
  const [cameraState, setCameraState] = useState<'idle' | 'starting' | 'active' | 'unavailable'>('idle');
  const [cameraHint, setCameraHint] = useState('');
  const [flashActive, setFlashActive] = useState(false);

  const [queue, setQueue] = useState<QueuedShot[]>([]);
  const [selectedShotId, setSelectedShotId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'info' | 'err'; text: string } | null>(null);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [barcodeOpen, setBarcodeOpen] = useState(false);
  const [applianceOpen, setApplianceOpen] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  // Offline & connection monitoring for most recent cached state
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [offlineQueueCount, setOfflineQueueCount] = useState(() => getOfflineQueueCount());
  const [reconnecting, setReconnecting] = useState(false);

  // Pull-to-refresh state
  const pullStartYRef = useRef<number | null>(null);
  const [pullDistance, setPullDistance] = useState(0);
  const [pullRefreshing, setPullRefreshing] = useState(false);

  // Mobile Vorrat & Einkauf controls
  const [invSearch, setInvSearch] = useState('');
  const [invFilter, setInvFilter] = useState<'all' | 'urgent' | 'open'>('all');
  const [invFeedback, setInvFeedback] = useState('');
  const [showMobileAddInv, setShowMobileAddInv] = useState(false);
  const [addInvName, setAddInvName] = useState('');
  const [addInvQty, setAddInvQty] = useState('1');
  const [addInvAmount, setAddInvAmount] = useState('');
  const [addInvCat, setAddInvCat] = useState<InventoryCategory>('Trocken & Konserven');
  const [addInvDays, setAddInvDays] = useState('14');
  const [addInvStore, setAddInvStore] = useState(storeOptions[0] ?? 'Rewe');
  const [editingInvId, setEditingInvId] = useState<string | null>(null);
  const [photoModalItemId, setPhotoModalItemId] = useState<string | null>(null);
  const [photoSearchQ, setPhotoSearchQ] = useState('');
  const [photoCandidates, setPhotoCandidates] = useState<PhotoCandidate[]>([]);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [cookFeedback, setCookFeedback] = useState('');
  const [cookServingsById, setCookServingsById] = useState<Record<string, number>>(
    () => initialSession.cookServingsById ?? {}
  );
  const [checkedCookIngredients, setCheckedCookIngredients] = useState<Record<string, boolean>>(
    () => initialSession.checkedCookIngredients ?? {}
  );
  const [timerDurationSec, setTimerDurationSec] = useState<number>(() =>
    typeof initialSession.timerDurationSec === 'number' && initialSession.timerDurationSec >= 0
      ? initialSession.timerDurationSec
      : 600
  );
  const [timerEndAtMs, setTimerEndAtMs] = useState<number | null>(() => {
    const end = initialSession.timerEndAtMs;
    return typeof end === 'number' && end > Date.now() ? end : null;
  });
  const [timerNowMs, setTimerNowMs] = useState(() => Date.now());
  const [timerDoneAlert, setTimerDoneAlert] = useState(false);

  const [leftoverPortions, setLeftoverPortions] = useState(0);
  const [leftoverStorage, setLeftoverStorage] = useState<'fridge' | 'freezer'>('fridge');
  const [quickShopName, setQuickShopName] = useState('');
  const [quickShopStore, setQuickShopStore] = useState(storeOptions[0] ?? 'Beliebig');
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermission()
  );

  useEffect(() => {
    const unsub = subscribeOfflineQueue((snap) => {
      setOfflineQueueCount(snap.count);
    });
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      unsub();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (timerEndAtMs === null) return;
    setTimerNowMs(Date.now());
    const id = window.setInterval(() => {
      const now = Date.now();
      setTimerNowMs(now);
      if (now >= timerEndAtMs) {
        setTimerEndAtMs(null);
        setTimerDurationSec(0);
        setTimerDoneAlert(true);
        if (isNotificationSupported() && getNotificationPermission() === 'granted') {
          sendBrowserNotification('SparKüche Timer abgelaufen', 'Dein Küchen-Timer ist fertig.', `timer-${now}`);
        }
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [timerEndAtMs]);

  useEffect(() => {
    try {
      const snapshot: MobileSessionSnapshot = {
        tab,
        shoppingSubTab,
        cookSubTab,
        invViewMode,
        activeMoreSection,
        shopGroupedByStore,
        offerStoreFilter,
        cookServingsById,
        checkedCookIngredients,
        timerDurationSec,
        timerEndAtMs,
        savedAt: new Date().toISOString(),
      };
      window.localStorage.setItem(MOBILE_SESSION_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore storage quota restrictions
    }
  }, [
    tab,
    shoppingSubTab,
    cookSubTab,
    invViewMode,
    activeMoreSection,
    shopGroupedByStore,
    offerStoreFilter,
    cookServingsById,
    checkedCookIngredients,
    timerDurationSec,
    timerEndAtMs,
  ]);

  useEffect(() => {
    if (tab !== 'cook' && wakeLockRef.current) {
      void wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
      setWakeLockActive(false);
    }
  }, [tab]);

  useEffect(() => {
    return () => {
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, []);

  async function toggleMobileWakeLock() {
    if (wakeLockActive && wakeLockRef.current) {
      await wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
      setWakeLockActive(false);
      return;
    }
    try {
      const nav = navigator as Navigator & {
        wakeLock?: {
          request: (
            type: 'screen'
          ) => Promise<{ release: () => Promise<void>; addEventListener?: (ev: string, cb: () => void) => void }>;
        };
      };
      if (!nav.wakeLock?.request) {
        setFeedback({ tone: 'info', text: 'Display-Wachhalten wird von diesem Browser nicht unterstützt.' });
        return;
      }
      const sentinel = await nav.wakeLock.request('screen');
      sentinel.addEventListener?.('release', () => {
        wakeLockRef.current = null;
        setWakeLockActive(false);
      });
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
    } catch {
      setFeedback({ tone: 'err', text: 'Display konnte nicht wachgehalten werden.' });
    }
  }

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraTokenRef = useRef(0);
  const nativeInputRef = useRef<HTMLInputElement | null>(null);
  const queueRef = useRef<QueuedShot[]>([]);
  queueRef.current = queue;

  const isSecure = typeof window === 'undefined' ? true : window.isSecureContext;
  const openShopping = useMemo(() => shoppingList.filter((s) => !s.checked), [shoppingList]);
  const doneShopping = useMemo(() => shoppingList.filter((s) => s.checked), [shoppingList]);
  const selectedShot = useMemo(
    () => (selectedShotId ? queue.find((q) => q.id === selectedShotId) ?? null : null),
    [queue, selectedShotId]
  );

  const sortedInventory = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    const filtered = inventory.filter((it) => {
      if (q && !`${it.name} ${it.category} ${it.store ?? ''}`.toLowerCase().includes(q)) {
        return false;
      }
      if (invFilter === 'urgent') {
        return it.status === 'Kritisch (1-2 Tage)' || it.status === 'Bald (diese Woche)';
      }
      if (invFilter === 'open') {
        return computeStockMetrics(it).hasOpened;
      }
      return true;
    });
    const rank = (s: InventoryItem['status']) =>
      s === 'Kritisch (1-2 Tage)' ? 0 : s === 'Bald (diese Woche)' ? 1 : 2;
    return [...filtered].sort(
      (a, b) => rank(a.status) - rank(b.status) || (a.expiresAt || '9999').localeCompare(b.expiresAt || '9999')
    );
  }, [inventory, invSearch, invFilter]);

  const urgentCount = useMemo(
    () => inventory.filter((it) => it.status === 'Kritisch (1-2 Tage)').length,
    [inventory]
  );

  const expiryAlertSummary = useMemo(
    () => buildExpiryAlertSummary(inventory, calendarDays, cookedComponents, todayIso, expiryNotifications),
    [inventory, calendarDays, cookedComponents, todayIso, expiryNotifications]
  );

  const shoppingCostSummary = useMemo(
    () => calculateShoppingCostSummary(shoppingList, offers, storeOptions),
    [shoppingList, offers, storeOptions]
  );

  const groupedOpenShopping = useMemo(() => {
    const groups = new Map<string, { store: string; items: ShoppingItem[]; subtotal: number }>();
    for (const item of openShopping) {
      const storeName = (item.offerStore || item.store || 'Beliebig').trim() || 'Beliebig';
      const bucket = groups.get(storeName) ?? { store: storeName, items: [], subtotal: 0 };
      bucket.items.push(item);
      if (typeof item.offerPrice === 'number' && item.offerPrice > 0) {
        bucket.subtotal = Math.round((bucket.subtotal + item.offerPrice) * 100) / 100;
      }
      groups.set(storeName, bucket);
    }
    return Array.from(groups.values()).sort(
      (a, b) => b.items.length - a.items.length || a.store.localeCompare(b.store, 'de')
    );
  }, [openShopping]);

  const totalOfferCountsByStore = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of offers) {
      for (const s of storeOptions) {
        if (storeMatches(o.store, s)) {
          map.set(s, (map.get(s) ?? 0) + 1);
        }
      }
    }
    return map;
  }, [offers, storeOptions]);

  const visibleOfferCountsByStore = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of offers) {
      if (evaluateOfferExclusion(o, activeOfferExclusions).excluded) continue;
      for (const s of storeOptions) {
        if (storeMatches(o.store, s)) {
          map.set(s, (map.get(s) ?? 0) + 1);
        }
      }
    }
    return map;
  }, [offers, storeOptions, activeOfferExclusions]);

  const filteredMobileOffers = useMemo(() => {
    const q = offerSearch.trim().toLowerCase();
    return offers
      .filter((o) => {
        if (evaluateOfferExclusion(o, activeOfferExclusions).excluded) return false;
        if (offerStoreFilter !== 'Alle' && !storeMatches(o.store, offerStoreFilter)) return false;
        if (
          q &&
          !o.product.toLowerCase().includes(q) &&
          !o.store.toLowerCase().includes(q) &&
          !(o.saleLabel || '').toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.price - b.price || a.product.localeCompare(b.product, 'de'));
  }, [offers, offerStoreFilter, offerSearch, activeOfferExclusions]);

  const remainingTimerSec =
    timerEndAtMs !== null ? Math.max(0, Math.ceil((timerEndAtMs - timerNowMs) / 1000)) : timerDurationSec;

  const stopCamera = useCallback(() => {
    cameraTokenRef.current += 1;
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraState((prev) => (prev === 'active' || prev === 'starting' ? 'idle' : prev));
  }, []);

  const startCamera = useCallback(async () => {
    stopCamera();
    setCameraHint('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || !isSecure) {
      setCameraState('unavailable');
      setCameraHint(
        !isSecure
          ? 'Über lokales HTTP nutzt der Auslöser direkt deine Handy-Kamera.'
          : 'Live-Vorschau nicht verfügbar — der Auslöser öffnet deine Handy-Kamera.'
      );
      return;
    }

    const token = cameraTokenRef.current;
    setCameraState('starting');

    await new Promise((r) => window.requestAnimationFrame(r));
    if (token !== cameraTokenRef.current) return;

    try {
      const stream = await navigator.mediaDevices.getUserMedia(buildPortraitCameraConstraints());
      if (token !== cameraTokenRef.current || !videoRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      setCameraState('active');
    } catch (err) {
      stopCamera();
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      setCameraState('unavailable');
      if (msg.includes('permission') || msg.includes('denied') || msg.includes('notallowed')) {
        setCameraHint('Kamerafreigabe fehlt — tippe auf den Auslöser für ein Foto über die Systemkamera.');
      } else {
        setCameraHint('Live-Vorschau pausiert — tippe unten auf den Auslöser, um direkt zu fotografieren.');
      }
    }
  }, [isSecure, stopCamera]);

  useEffect(() => {
    // Camera stays off until explicitly started by the user; stop immediately when leaving tab or opening modals
    if (tab !== 'camera' || barcodeOpen || applianceOpen) {
      stopCamera();
      return;
    }
    return () => stopCamera();
  }, [tab, barcodeOpen, applianceOpen, stopCamera]);

  useEffect(() => {
    if (tab !== 'camera' || cameraState !== 'active') return;
    const onOrientChange = () => {
      void startCamera();
    };
    window.screen?.orientation?.addEventListener?.('change', onOrientChange);
    return () => {
      window.screen?.orientation?.removeEventListener?.('change', onOrientChange);
    };
  }, [tab, cameraState, startCamera]);

  useEffect(() => {
    return () => {
      for (const shot of queueRef.current) {
        URL.revokeObjectURL(shot.previewUrl);
      }
    };
  }, []);

  async function triggerRefresh() {
    if (!onRefresh || pullRefreshing) return;
    setPullRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setPullRefreshing(false);
    }
  }

  async function handleCaptureLiveFrame() {
    if (cameraState !== 'active' || !videoRef.current) {
      nativeInputRef.current?.click();
      return;
    }
    setFeedback(null);
    try {
      setFlashActive(true);
      window.setTimeout(() => setFlashActive(false), 140);
      const captured = await captureUprightVideoFrame(videoRef.current, rotation, 1600, 0.88);
      const shot: QueuedShot = {
        id: `shot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        file: captured.file,
        previewUrl: captured.previewUrl,
        width: captured.width,
        height: captured.height,
        rotation: 0,
        bakedRotation: captured.bakedRotation,
      };
      setQueue((prev) => [...prev, shot]);
      setSelectedShotId(null);
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Aufnahme fehlgeschlagen.',
      });
    }
  }

  async function handlePickedFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setFeedback(null);
    const added: QueuedShot[] = [];
    for (const raw of Array.from(files)) {
      const normalized = await normalizeAndRotateImageFile(raw, rotation, 1800, 0.88);
      added.push({
        id: `shot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        file: normalized.file,
        previewUrl: normalized.previewUrl,
        width: normalized.width,
        height: normalized.height,
        rotation: normalized.bakedRotation ? 0 : rotation,
        bakedRotation: normalized.bakedRotation,
      });
    }
    setQueue((prev) => [...prev, ...added]);
    if (cameraState !== 'active' && added.length > 0) {
      setSelectedShotId(added[added.length - 1].id);
    }
  }

  async function handleRotateAction() {
    if (selectedShot) {
      const target = selectedShot;
      if (target.bakedRotation) {
        const rotated = await normalizeAndRotateImageFile(target.file, 90, 1800, 0.88);
        setQueue((prev) =>
          prev.map((q) => {
            if (q.id !== target.id) return q;
            URL.revokeObjectURL(q.previewUrl);
            return {
              ...q,
              file: rotated.file,
              previewUrl: rotated.previewUrl,
              width: rotated.width,
              height: rotated.height,
              rotation: rotated.bakedRotation ? 0 : rotateClockwise(q.rotation),
              bakedRotation: rotated.bakedRotation,
            };
          })
        );
      } else {
        setQueue((prev) =>
          prev.map((q) => (q.id === target.id ? { ...q, rotation: rotateClockwise(q.rotation) } : q))
        );
      }
      return;
    }
    setRotation((prev) => rotateClockwise(prev));
  }

  function removeShot(id: string) {
    setQueue((prev) => {
      const target = prev.find((q) => q.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      const next = prev.filter((q) => q.id !== id);
      if (selectedShotId === id) {
        setSelectedShotId(next.length > 0 && cameraState !== 'active' ? next[next.length - 1].id : null);
      }
      return next;
    });
  }

  function clearQueue() {
    for (const shot of queue) {
      URL.revokeObjectURL(shot.previewUrl);
    }
    setQueue([]);
    setSelectedShotId(null);
  }

  async function handleSendQueue() {
    if (queue.length === 0 || uploading) return;
    setUploading(true);
    setFeedback({ tone: 'info', text: 'Erkenne Motiv und werte Aufnahme aus …' });

    const files = queue.map((q) => q.file);
    const first = queue[0];
    const unbakedRotation: QuarterTurn = queue.every((q) => q.bakedRotation) ? 0 : first.rotation;

    try {
      if (onUploadScanFiles) {
        const res = await onUploadScanFiles('auto', files, storeHint.trim(), unbakedRotation);
        const typeText = formatDetectedScanLabel(res.detectedType);
        const storeSuffix = res.detectedStore ? ` (${res.detectedStore})` : '';
        clearQueue();
        setFeedback({
          tone: 'ok',
          text: `Automatisch erkannt: ${typeText}${storeSuffix} — liegt in deiner Inbox.`,
        });
        return;
      }

      const guessed = classifyPreviewScan(first.file.name, first.width, first.height, storeHint);
      const sample = SAMPLE_SCANS[guessed.scanType]();
      const suffix = files.length > 1 ? ` (+${files.length - 1} weitere)` : '';
      const resolvedStore = guessed.detectedStore || storeOptions[0];
      const entry: StagedScanEntry = {
        ...sample,
        sourceLabel:
          guessed.scanType === 'flyer'
            ? `Prospekt ${resolvedStore} · ${first.file.name}${suffix}`
            : guessed.scanType === 'receipt'
              ? `${resolvedStore} · ${first.file.name}${suffix}`
              : `Vorrat · ${first.file.name}${suffix}`,
        offers:
          guessed.scanType === 'flyer'
            ? sample.offers.map((o) => ({ ...o, store: resolvedStore }))
            : sample.offers,
      };
      onStageScan(entry, `Auto-Scan (${formatDetectedScanLabel(guessed.scanType)})`);
      clearQueue();
      setFeedback({
        tone: 'ok',
        text: `Automatisch erkannt: ${formatDetectedScanLabel(guessed.scanType)}${
          guessed.detectedStore ? ` (${guessed.detectedStore})` : ''
        } — liegt in deiner Inbox.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Upload fehlgeschlagen.',
      });
    } finally {
      setUploading(false);
    }
  }

  function handlePreviewDemoShot() {
    const nextType = PREVIEW_CYCLE[previewIdx % PREVIEW_CYCLE.length];
    setPreviewIdx((i) => i + 1);
    const chosenStore = storeHint.trim() || storeOptions[0];
    const sample = SAMPLE_SCANS[nextType]();
    if (nextType === 'flyer') {
      sample.sourceLabel = `Prospekt ${chosenStore} (Handy-Foto)`;
      sample.offers = sample.offers.map((o) => ({ ...o, store: chosenStore }));
    } else if (nextType === 'receipt') {
      sample.sourceLabel = `${chosenStore} Kassenbon (Handy-Foto)`;
    } else {
      sample.sourceLabel = 'Kühlschrank & Vorrat (Handy-Foto)';
    }
    onStageScan(sample, `Auto-Scan (${formatDetectedScanLabel(nextType)})`);
    setFeedback({
      tone: 'ok',
      text: `Automatisch erkannt: ${formatDetectedScanLabel(nextType)} — liegt in deiner Inbox.`,
    });
  }

  function handleConsumeOneMobile(item: InventoryItem) {
    if (!onUpdateInventoryItems) return;
    onUpdateInventoryItems((prev) =>
      prev.flatMap((it) => {
        if (it.id !== item.id) return [it];
        const next = consumeOneUnit(it, todayIso);
        return next ? [next] : [];
      })
    );
    setInvFeedback(`${item.name}: 1 Einheit verbraucht.`);
  }

  function handleOpenPackMobile(item: InventoryItem) {
    if (!onUpdateInventoryItems) return;
    onUpdateInventoryItems((prev) =>
      prev.map((it) => {
        if (it.id !== item.id) return it;
        const m = computeStockMetrics(it);
        return openSealedPack(it, todayIso, {
          initialFillPercent: m.sealedCount > 0 ? 100 : undefined,
          shelfLifeAfterOpenDays:
            m.stock.shelfLifeAfterOpenDays ?? (suggestShelfLifeAfterOpen(it.name, it.category) || 4),
        });
      })
    );
    setInvFeedback(`${item.name}: als angebrochen markiert.`);
  }

  const effectiveBarcodeLookup = useCallback(
    async (ean: string) => {
      if (onLookupBarcode) return onLookupBarcode(ean);
      return lookupLocalBarcode(ean);
    },
    [onLookupBarcode]
  );

  const handleBarcodeConfirm = async (payload: BarcodeConfirmPayload) => {
    if (onAddFromBarcode) {
      await onAddFromBarcode(payload);
    }
    const msg =
      payload.quickAction === 'consume_one'
        ? `${payload.name}: 1 Einheit verbraucht.`
        : payload.quickAction === 'open_pack'
          ? `${payload.name}: als angebrochen markiert.`
          : `${payload.name} (EAN ${payload.ean}) im Vorrat & Katalog gespeichert.`;
    setFeedback({
      tone: 'ok',
      text: msg,
    });
  };

  async function handleToggleExpiryPush(enable: boolean) {
    if (!onUpdateExpiryNotifications) return;
    if (enable && isNotificationSupported() && getNotificationPermission() === 'default') {
      const res = await requestNotificationPermission();
      setNotifPerm(res);
      if (res !== 'granted') {
        setFeedback({ tone: 'info', text: 'Bitte erlaube Benachrichtigungen im Browser für Ablauf-Hinweise.' });
        return;
      }
    }
    onUpdateExpiryNotifications({ enabled: enable });
  }

  return (
    <div
      className="min-h-[100svh] bg-[#120F14] text-[#F5EFF3] pb-24"
      onTouchStart={(e) => {
        if (typeof window !== 'undefined' && window.scrollY <= 4) {
          pullStartYRef.current = e.touches[0].clientY;
        }
      }}
      onTouchMove={(e) => {
        if (pullStartYRef.current === null) return;
        const dy = e.touches[0].clientY - pullStartYRef.current;
        if (dy > 0 && (typeof window === 'undefined' || window.scrollY <= 4)) {
          setPullDistance(Math.min(84, Math.round(dy * 0.55)));
        } else {
          setPullDistance(0);
        }
      }}
      onTouchEnd={() => {
        if (pullDistance >= 54) {
          void triggerRefresh();
        }
        pullStartYRef.current = null;
        setPullDistance(0);
      }}
    >
      {(pullDistance > 14 || pullRefreshing) && (
        <div
          role="status"
          className="max-w-md mx-auto px-4 pt-2 text-center text-xs text-[#DE6B9C] flex items-center justify-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${pullRefreshing ? 'animate-spin' : ''}`} />
          <span>
            {pullRefreshing
              ? 'Aktualisiere Vorrat & Einkauf …'
              : pullDistance >= 54
                ? 'Zum Aktualisieren loslassen'
                : 'Herunterziehen zum Aktualisieren'}
          </span>
        </div>
      )}

      <div
        className={`${
          (tab === 'more' && activeMoreSection) ||
          (tab === 'shopping' && shoppingSubTab === 'planner') ||
          (tab === 'cook' && cookSubTab === 'recipes') ||
          (tab === 'inventory' && invViewMode === 'full')
            ? 'max-w-2xl'
            : 'max-w-md'
        } mx-auto px-4 pt-3 space-y-3`}
      >
        {/* Compact non-sticky top strip with >= 44px touch targets */}
        <header className="flex items-center justify-between gap-2 min-h-[44px]">
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="font-serif text-xl font-semibold tracking-tight text-[#F5EFF3]">
              SparKüche
            </span>
            {inboxCount > 0 && (
              <span className="text-xs text-[#DE6B9C] tabular-nums">{inboxCount} Inbox</span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <PWAInstallButton compact />
            {onRefresh && (
              <button
                type="button"
                onClick={() => void triggerRefresh()}
                aria-label="Daten synchronisieren"
                className="min-w-[44px] min-h-[44px] px-2.5 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center"
              >
                <RefreshCw className={`w-4 h-4 ${pullRefreshing || syncingNow ? 'animate-spin text-[#DE6B9C]' : ''}`} />
              </button>
            )}
            {onOpenLinkedDevices && (
              <button
                type="button"
                onClick={onOpenLinkedDevices}
                aria-label="Verknüpfte Geräte öffnen"
                className="min-h-[44px] px-2.5 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5"
              >
                <span
                  className={`h-2 w-2 rounded-full ${syncConnected ? 'bg-[#6EC494]' : 'bg-[#7F6E7B]'}`}
                />
                <Link2 className="w-3.5 h-3.5 text-[#DE6B9C]" />
                {linkedDeviceCount > 0 && (
                  <span className="tabular-nums text-[11px]">{linkedDeviceCount}</span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => onSwitchToDesktop()}
              aria-label="Zur PC-Ansicht wechseln"
              className="min-h-[44px] px-2.5 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5 shrink-0"
            >
              <Monitor className="w-3.5 h-3.5" />
              PC
            </button>
          </div>
        </header>

        {(offlineFallbackMode || !isOnline || offlineQueueCount > 0) && (
          <div
            role="status"
            className="rounded-xl bg-[#1D1620] border border-[#E4B45C]/40 px-3 py-2 text-xs flex items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <p className="font-semibold text-[#E4B45C] inline-flex items-center gap-1.5">
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {!isOnline
                    ? 'Offline · Letzter Stand aktiv'
                    : offlineFallbackMode
                      ? 'Zwischengespeicherter Stand'
                      : `${offlineQueueCount} Änderung(en) warten auf Sync`}
                </span>
              </p>
              <p className="text-[11px] text-[#CFC1CB] truncate">
                Vorrat, Einkauf &amp; Kochmodus bleiben nutzbar
                {lastSnapshotAt
                  ? ` · Stand ${new Date(lastSnapshotAt).toLocaleTimeString('de-DE', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`
                  : ''}
                {offlineQueueCount > 0 ? ` · ${offlineQueueCount} offen` : ''}
              </p>
            </div>
            {(onReconnectServer || onRefresh) && (
              <button
                type="button"
                disabled={reconnecting}
                onClick={async () => {
                  setReconnecting(true);
                  try {
                    if (onReconnectServer) await onReconnectServer();
                    else if (onRefresh) await onRefresh();
                  } finally {
                    setReconnecting(false);
                  }
                }}
                className="min-h-[36px] px-2.5 rounded-lg bg-[#241B28] border border-[#E4B45C]/45 text-[11px] font-semibold text-[#F5EFF3] shrink-0"
              >
                {reconnecting ? 'Prüfe …' : 'Verbinden'}
              </button>
            )}
          </div>
        )}

        {tab === 'camera' && (
          <section className="space-y-3" aria-label="Einhand-Kamera mit automatischer Erkennung">
            <p className="text-xs text-[#CFC1CB] text-center">
              Einfach hochkant fotografieren — Kassenbon, Vorrat oder Prospekt wird automatisch erkannt.
            </p>

            {/* Portrait 3:4 viewfinder optimized for vertical one-handed grip */}
            <div className="relative rounded-2xl overflow-hidden bg-[#161119] border border-[#F5EFF3]/12 aspect-[3/4] max-h-[54svh] w-full">
              {selectedShot ? (
                <img
                  src={selectedShot.previewUrl}
                  alt="Ausgewählte Aufnahme zur Vorschau"
                  referrerPolicy="no-referrer"
                  className={`w-full h-full object-contain bg-black transition-transform duration-150 ${getRotatedVideoClass(selectedShot.rotation)}`}
                />
              ) : (
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  autoPlay
                  className={`w-full h-full object-cover transition-transform duration-150 ${
                    cameraState === 'active' ? 'opacity-100' : 'opacity-0'
                  } ${getRotatedVideoClass(rotation)}`}
                />
              )}

              {!selectedShot && cameraState === 'active' && (
                <div className="pointer-events-none absolute inset-6">
                  <span className="absolute top-0 left-0 w-5 h-5 border-t-2 border-l-2 border-[#F5EFF3]/55 rounded-tl-sm" />
                  <span className="absolute top-0 right-0 w-5 h-5 border-t-2 border-r-2 border-[#F5EFF3]/55 rounded-tr-sm" />
                  <span className="absolute bottom-0 left-0 w-5 h-5 border-b-2 border-l-2 border-[#F5EFF3]/55 rounded-bl-sm" />
                  <span className="absolute bottom-0 right-0 w-5 h-5 border-b-2 border-r-2 border-[#F5EFF3]/55 rounded-br-sm" />
                </div>
              )}

              {!selectedShot && cameraState !== 'active' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center gap-3">
                  <div className="w-14 h-14 rounded-full bg-[#241B28] border border-[#F5EFF3]/12 flex items-center justify-center">
                    {cameraState === 'starting' ? (
                      <Loader2 className="w-6 h-6 text-[#DE6B9C] animate-spin" />
                    ) : (
                      <Camera className="w-6 h-6 text-[#DE6B9C]" />
                    )}
                  </div>
                  <div className="space-y-1 max-w-[260px]">
                    <p className="text-sm font-medium text-[#F5EFF3]">
                      {cameraState === 'starting'
                        ? 'Live-Vorschau wird gestartet …'
                        : 'Kamera startet erst auf Tippen'}
                    </p>
                    <p className="text-xs text-[#A896A3] leading-relaxed">
                      {cameraHint ||
                        'Starte unten die Live-Vorschau oder fotografiere bzw. wähle direkt über Auslöser & Galerie.'}
                    </p>
                  </div>
                  {isSecure && cameraState !== 'starting' && (
                    <button
                      type="button"
                      onClick={() => void startCamera()}
                      className="min-h-[44px] px-4 rounded-xl bg-[#6D214F] hover:bg-[#82285f] border border-[#C94B82]/50 text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5"
                    >
                      <Camera className="w-4 h-4" />
                      {cameraState === 'unavailable' ? 'Live-Vorschau erneut starten' : 'Live-Vorschau starten'}
                    </button>
                  )}
                </div>
              )}

              {flashActive && <div className="pointer-events-none absolute inset-0 bg-white/60" />}

              <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2">
                {selectedShot ? (
                  <button
                    type="button"
                    onClick={() => setSelectedShotId(null)}
                    className="min-h-[44px] px-3 rounded-lg bg-black/70 border border-[#F5EFF3]/20 text-xs font-medium text-[#F5EFF3]"
                  >
                    Zurück
                  </button>
                ) : cameraState === 'active' ? (
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="min-h-[44px] px-3 rounded-lg bg-black/70 border border-[#F5EFF3]/20 hover:border-[#C94B82]/60 text-xs font-medium text-[#F5EFF3]"
                  >
                    Vorschau aus
                  </button>
                ) : rotation !== 0 ? (
                  <span className="px-2.5 py-1.5 rounded-md bg-black/70 text-[11px] font-medium text-[#F5EFF3] tabular-nums">
                    Ausrichtung {rotation}°
                  </span>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setApplianceOpen(true)}
                    className="min-h-[44px] px-2.5 rounded-lg bg-black/70 border border-[#F5EFF3]/20 hover:border-[#C94B82]/70 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
                  >
                    <Wrench className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    Gerät
                  </button>
                  <button
                    type="button"
                    onClick={() => setBarcodeOpen(true)}
                    className="min-h-[44px] px-2.5 rounded-lg bg-black/70 border border-[#F5EFF3]/20 hover:border-[#C94B82]/70 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
                  >
                    <ScanBarcode className="w-4 h-4 text-[#DE6B9C]" />
                    Barcode
                  </button>
                </div>
              </div>
            </div>

            {queue.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 overflow-x-auto py-1">
                  {queue.map((shot, idx) => {
                    const active = selectedShotId === shot.id;
                    return (
                      <div key={shot.id} className="relative shrink-0">
                        <button
                          type="button"
                          onClick={() => setSelectedShotId(active ? null : shot.id)}
                          aria-label={`Aufnahme ${idx + 1} ansehen`}
                          className={`w-14 h-[74px] rounded-lg overflow-hidden bg-black border-2 transition-colors ${
                            active ? 'border-[#C94B82]' : 'border-[#F5EFF3]/15'
                          }`}
                        >
                          <img
                            src={shot.previewUrl}
                            alt={`Aufnahme ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            className={`w-full h-full object-cover ${getRotatedVideoClass(shot.rotation)}`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeShot(shot.id)}
                          aria-label={`Aufnahme ${idx + 1} entfernen`}
                          className="absolute -top-1.5 -right-1.5 w-7 h-7 rounded-full bg-[#161119] border border-[#F5EFF3]/25 inline-flex items-center justify-center text-[#F5EFF3]"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => void handleSendQueue()}
                  className="w-full min-h-[48px] rounded-xl bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-sm font-semibold text-[#F5EFF3] inline-flex items-center justify-center gap-2"
                >
                  {uploading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Erkenne &amp; sende …
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4" />
                      Erkennen &amp; senden ({queue.length})
                    </>
                  )}
                </button>
              </div>
            )}

            {feedback && (
              <p
                role={feedback.tone === 'err' ? 'alert' : 'status'}
                className={`text-xs text-center px-3 py-2 rounded-lg bg-[#1D1620] border ${
                  feedback.tone === 'ok'
                    ? 'border-[#6EC494]/35 text-[#6EC494]'
                    : feedback.tone === 'err'
                      ? 'border-[#E66A6A]/40 text-[#F5B5B5]'
                      : 'border-[#F5EFF3]/12 text-[#CFC1CB]'
                }`}
              >
                {feedback.text}
              </p>
            )}

            <input
              ref={nativeInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              className="sr-only"
              onChange={(e) => {
                void handlePickedFiles(e.target.files);
                e.currentTarget.value = '';
              }}
            />

            <div className="pt-1 pb-1 flex items-center justify-center gap-8">
              <button
                type="button"
                onClick={() => nativeInputRef.current?.click()}
                aria-label="Foto aus Kamera oder Galerie wählen"
                className="w-12 h-12 rounded-full bg-[#1D1620] border border-[#F5EFF3]/15 hover:border-[#C94B82]/55 inline-flex items-center justify-center text-[#F5EFF3] active:scale-95 transition-transform"
              >
                <ImagePlus className="w-5 h-5 text-[#CFC1CB]" />
              </button>

              <button
                type="button"
                disabled={uploading}
                onClick={() => void handleCaptureLiveFrame()}
                aria-label={cameraState === 'active' ? 'Foto aufnehmen' : 'Handy-Kamera öffnen'}
                className="w-[68px] h-[68px] rounded-full bg-[#F5EFF3] ring-4 ring-[#C94B82]/80 ring-offset-4 ring-offset-[#120F14] disabled:opacity-50 active:scale-95 transition-transform flex items-center justify-center"
              >
                <span className="w-14 h-14 rounded-full border-2 border-[#120F14]/15" />
              </button>

              <button
                type="button"
                onClick={() => void handleRotateAction()}
                aria-label="Bildausrichtung um 90 Grad drehen"
                className="relative w-12 h-12 rounded-full bg-[#1D1620] border border-[#F5EFF3]/15 hover:border-[#C94B82]/55 inline-flex items-center justify-center text-[#F5EFF3] active:scale-95 transition-transform"
              >
                <RotateCw className="w-5 h-5 text-[#CFC1CB]" />
                {(selectedShot ? selectedShot.rotation : rotation) !== 0 && (
                  <span className="absolute -bottom-5 text-[10px] text-[#DE6B9C] font-medium tabular-nums">
                    {selectedShot ? selectedShot.rotation : rotation}°
                  </span>
                )}
              </button>
            </div>

            <div className="pt-2 flex flex-col items-center gap-2">
              <details className="w-full rounded-xl bg-[#1D1620] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
                <summary className="text-xs text-[#A896A3] cursor-pointer select-none flex items-center justify-between min-h-[32px]">
                  <span>Markt optional vorgeben</span>
                  <span className="text-[#CFC1CB]">{storeHint || 'Automatisch'}</span>
                </summary>
                <div className="pt-2.5">
                  <label htmlFor="mobile-store-hint" className="sr-only">
                    Optionaler Markt
                  </label>
                  <select
                    id="mobile-store-hint"
                    value={storeHint}
                    onChange={(e) => setStoreHint(e.target.value)}
                    className="w-full h-11 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
                  >
                    <option value="">Automatisch erkennen</option>
                    {storeOptions.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </details>

              {!serverMode && (
                <button
                  type="button"
                  onClick={handlePreviewDemoShot}
                  className="min-h-[44px] px-3 text-xs text-[#A896A3] hover:text-[#F5EFF3] inline-flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#DE6B9C]" />
                  Beispiel-Aufnahme automatisch testen
                </button>
              )}
            </div>
          </section>
        )}

        {tab === 'inventory' && (
          <section className="space-y-3" aria-label="Mobiler Vorrat">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2 min-w-0">
                <h1 className="font-serif text-2xl font-medium text-[#F5EFF3]">Vorrat</h1>
                <span className="text-xs text-[#A896A3] tabular-nums">
                  {inventory.length} Artikel{urgentCount > 0 ? ` · ${urgentCount} kritisch` : ''}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {renderParitySection && (
                  <button
                    type="button"
                    onClick={() => setInvViewMode((m) => (m === 'quick' ? 'full' : 'quick'))}
                    className={`min-h-[36px] px-2.5 rounded-lg border text-xs font-medium transition-colors ${
                      invViewMode === 'full'
                        ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                        : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                    }`}
                  >
                    {invViewMode === 'full' ? 'Kompakt' : 'Vollansicht'}
                  </button>
                )}
                {onUpdateInventoryItems && invViewMode === 'quick' && (
                  <button
                    type="button"
                    onClick={() => setShowMobileAddInv((v) => !v)}
                    className="min-h-[36px] px-2.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Artikel
                  </button>
                )}
              </div>
            </div>

            {invViewMode === 'full' && renderParitySection ? (
              <div className="pt-1">{renderParitySection('inventory_full')}</div>
            ) : (
              <>
                {showMobileAddInv && onUpdateInventoryItems && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = addInvName.trim();
                      if (!clean) return;
                      const qty = Math.max(1, Number.parseInt(addInvQty, 10) || 1);
                      const days = Math.max(1, Number.parseInt(addInvDays, 10) || 14);
                      const expiresAt = computeExpiresAt(days, new Date(`${todayIso}T12:00:00Z`));
                      const created: InventoryItem = {
                        id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                        name: clean,
                        quantity: qty,
                        amount: normalizeAmountWithFillTag(addInvAmount.trim()),
                        category: addInvCat,
                        status: statusFromExpiry(expiresAt, todayIso),
                        shelfLifeDays: days,
                        expiresAt,
                        store: addInvStore || undefined,
                        iconKey: resolveIngredientIconKey(clean),
                        photoVerified: detectKnownBrands(clean).length === 0,
                        addedAt: todayIso,
                      };
                      onUpdateInventoryItems((prev) => [created, ...prev]);
                      setAddInvName('');
                      setAddInvAmount('');
                      setAddInvQty('1');
                      setShowMobileAddInv(false);
                      setInvFeedback(`${created.name} zum Vorrat hinzugefügt.`);
                    }}
                    className="rounded-xl bg-[#1D1620] border border-[#C94B82]/40 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#F5EFF3]">Artikel schnell erfassen</span>
                      <button
                        type="button"
                        onClick={() => setShowMobileAddInv(false)}
                        aria-label="Formular schließen"
                        className="text-[#A896A3] hover:text-[#F5EFF3]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <input
                      type="text"
                      required
                      value={addInvName}
                      onChange={(e) => setAddInvName(e.target.value)}
                      placeholder="Produktname (z. B. Hafermilch)"
                      className="w-full min-h-[42px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="number"
                        min={1}
                        value={addInvQty}
                        onChange={(e) => setAddInvQty(e.target.value)}
                        placeholder="Anzahl"
                        aria-label="Anzahl"
                        className="min-h-[40px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
                      />
                      <input
                        type="text"
                        value={addInvAmount}
                        onChange={(e) => setAddInvAmount(e.target.value)}
                        placeholder="z. B. 500 g"
                        aria-label="Menge pro Packung"
                        className="col-span-2 min-h-[40px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={addInvCat}
                        onChange={(e) => setAddInvCat(e.target.value as InventoryCategory)}
                        aria-label="Kategorie"
                        className="min-h-[40px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                      >
                        {INVENTORY_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <select
                        value={addInvStore}
                        onChange={(e) => setAddInvStore(e.target.value)}
                        aria-label="Markt"
                        className="min-h-[40px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                      >
                        {storeOptions.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="text-xs text-[#A896A3] shrink-0">Haltbar (Tage):</label>
                      <input
                        type="number"
                        min={1}
                        max={1095}
                        value={addInvDays}
                        onChange={(e) => setAddInvDays(e.target.value)}
                        className="w-20 min-h-[38px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                      />
                      <button
                        type="submit"
                        className="ml-auto min-h-[40px] px-4 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3]"
                      >
                        Speichern
                      </button>
                    </div>
                  </form>
                )}

                <input
                  type="search"
                  value={invSearch}
                  onChange={(e) => setInvSearch(e.target.value)}
                  placeholder="Vorrat durchsuchen …"
                  aria-label="Vorrat durchsuchen"
                  className="w-full min-h-[44px] rounded-xl bg-[#1D1620] border border-[#F5EFF3]/12 px-3.5 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
                />

                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'Alle' },
                      { id: 'urgent', label: 'Bald fällig' },
                      { id: 'open', label: 'Angebrochen' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setInvFilter(opt.id)}
                      className={`min-h-[36px] px-3 rounded-lg border text-xs font-medium transition-colors ${
                        invFilter === opt.id
                          ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                          : 'bg-[#1D1620] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <p className="text-[11px] text-[#A896A3]">
                  Antippen = bearbeiten · Links = −1 · Rechts = Anbruch
                </p>

                {invFeedback && (
                  <div
                    role="status"
                    className="rounded-lg bg-[#6EC494]/12 border border-[#6EC494]/35 px-3 py-2 text-xs text-[#6EC494] flex items-center justify-between gap-2"
                  >
                    <span>{invFeedback}</span>
                    <button
                      type="button"
                      onClick={() => setInvFeedback('')}
                      aria-label="Hinweis schließen"
                      className="min-w-[32px] min-h-[32px] inline-flex items-center justify-center"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {sortedInventory.length === 0 ? (
                  <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-center text-sm text-[#CFC1CB]">
                    Keine passenden Artikel gefunden.
                  </div>
                ) : (
                  <ul className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07] overflow-hidden">
                    {sortedInventory.map((item) => {
                      const expiry = formatExpiryLabel(item.expiresAt, todayIso);
                      const m = computeStockMetrics(item);
                      return (
                        <li key={item.id}>
                          <SwipeRow
                            leftHint="−1 Verbraucht"
                            rightHint="Anbruch"
                            onSwipeLeft={onUpdateInventoryItems ? () => handleConsumeOneMobile(item) : undefined}
                            onSwipeRight={onUpdateInventoryItems ? () => handleOpenPackMobile(item) : undefined}
                          >
                            <div className="px-3.5 py-2.5 flex items-center gap-2.5 min-h-[60px]">
                              <ProductGlyph
                                iconKey={item.iconKey}
                                customImageDataUrl={item.customImageDataUrl}
                                size="sm"
                                label={item.name}
                                amount={item.amount}
                                zoomable
                              />
                              <button
                                type="button"
                                onClick={() => setEditingInvId(item.id)}
                                className="flex-1 min-w-0 text-left"
                              >
                                <p className="text-sm font-medium text-[#F5EFF3] truncate">{item.name}</p>
                                <p className="text-xs text-[#A896A3] truncate tabular-nums">
                                  {item.quantity} × {item.amount || 'Stk.'} ·{' '}
                                  <span
                                    className={
                                      expiry.tone === 'urgent'
                                        ? 'text-[#E66A6A] font-medium'
                                        : expiry.tone === 'soon'
                                          ? 'text-[#E4B45C]'
                                          : 'text-[#CFC1CB]'
                                    }
                                  >
                                    {expiry.text}
                                  </span>
                                </p>
                                {m.hasOpened && (
                                  <p className="text-[11px] text-[#DE6B9C] tabular-nums">
                                    {m.openCount} angebrochen · {m.sealedCount} ungeöffnet
                                  </p>
                                )}
                              </button>
                              <div className="flex items-center gap-1 shrink-0">
                                {onUpdateInventoryItems && (
                                  <button
                                    type="button"
                                    onClick={() => setEditingInvId(item.id)}
                                    aria-label={`${item.name} bearbeiten`}
                                    className="min-w-[40px] min-h-[40px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {onAddShoppingItem && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onAddShoppingItem(item.name, item.store);
                                      setInvFeedback(`${item.name} auf die Einkaufsliste gesetzt.`);
                                    }}
                                    aria-label={`${item.name} auf Einkaufsliste setzen`}
                                    title="Auf Einkaufsliste"
                                    className="min-w-[40px] min-h-[40px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 text-[#6EC494] hover:border-[#6EC494]/50 inline-flex items-center justify-center"
                                  >
                                    <ShoppingCart className="w-4 h-4" />
                                  </button>
                                )}
                                {onUpdateInventoryItems && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenPackMobile(item)}
                                      aria-label={`${item.name} als angebrochen markieren`}
                                      className="min-w-[40px] min-h-[40px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center"
                                    >
                                      <PackageOpen className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleConsumeOneMobile(item)}
                                      aria-label={`${item.name} 1 Einheit verbrauchen`}
                                      className="min-w-[40px] min-h-[40px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 text-[#DE6B9C] hover:border-[#C94B82]/50 inline-flex items-center justify-center"
                                    >
                                      <Minus className="w-4 h-4" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          </SwipeRow>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </section>
        )}

        {tab === 'shopping' && (
          <section className="space-y-4" aria-label="Einkauf & Wochenplan">
            <div className="flex items-center justify-between gap-2 overflow-x-auto">
              <div className="inline-flex items-center gap-1 rounded-xl bg-[#1D1620] p-1 border border-[#F5EFF3]/10">
                <button
                  type="button"
                  onClick={() => setShoppingSubTab('list')}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    shoppingSubTab === 'list'
                      ? 'bg-[#6D214F] text-[#F5EFF3]'
                      : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  Liste ({openShopping.length})
                </button>
                <button
                  type="button"
                  onClick={() => setShoppingSubTab('offers')}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    shoppingSubTab === 'offers'
                      ? 'bg-[#6D214F] text-[#F5EFF3]'
                      : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  <Tag className="w-3.5 h-3.5" />
                  Angebote ({filteredMobileOffers.length})
                </button>
                {renderParitySection && (
                  <button
                    type="button"
                    onClick={() => setShoppingSubTab('planner')}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                      shoppingSubTab === 'planner'
                        ? 'bg-[#6D214F] text-[#F5EFF3]'
                        : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Planer
                  </button>
                )}
              </div>
            </div>

            {shoppingSubTab === 'planner' && renderParitySection ? (
              <div>{renderParitySection('planner')}</div>
            ) : shoppingSubTab === 'offers' ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h1 className="font-serif text-2xl font-medium text-[#F5EFF3]">Angebote</h1>
                    <p className="text-xs text-[#A896A3] tabular-nums">
                      {filteredMobileOffers.length} von {offers.length} aktiv
                      {activeOfferExclusions.excludedGroups.length + activeOfferExclusions.excludedKeywords.length > 0
                        ? ` · ${activeOfferExclusions.excludedGroups.length + activeOfferExclusions.excludedKeywords.length} Ausschlüsse`
                        : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowMobileOfferFilters((v) => !v)}
                      aria-expanded={showMobileOfferFilters}
                      className={`min-h-[36px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 ${
                        showMobileOfferFilters ||
                        activeOfferExclusions.excludedGroups.length + activeOfferExclusions.excludedKeywords.length > 0
                          ? 'bg-[#6D214F]/35 border-[#C94B82] text-[#F5EFF3]'
                          : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                      }`}
                    >
                      <Filter className="w-3.5 h-3.5 text-[#DE6B9C]" />
                      Filter
                    </button>
                    {onFetchWeeklyOffers && (
                      <button
                        type="button"
                        disabled={mobileOffersFetching}
                        onClick={async () => {
                          setMobileOffersFetching(true);
                          setMobileOfferHint('');
                          try {
                            const rep = await onFetchWeeklyOffers(offerStoreFilter);
                            if (rep) {
                              setMobileOfferHint(`${rep.total} Angebote geladen.`);
                            } else {
                              setMobileOfferHint('Angebote aktualisiert.');
                            }
                          } catch (err) {
                            setMobileOfferHint(err instanceof Error ? err.message : 'Abruf fehlgeschlagen.');
                          } finally {
                            setMobileOffersFetching(false);
                          }
                        }}
                        className="min-h-[36px] px-3 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3]"
                      >
                        {mobileOffersFetching ? 'Lade …' : 'Abrufen'}
                      </button>
                    )}
                  </div>
                </div>

                {mobileOfferHint && (
                  <p role="status" className="text-xs text-[#6EC494] bg-[#1D1620] border border-[#6EC494]/35 rounded-lg px-3 py-2">
                    {mobileOfferHint}
                  </p>
                )}

                {showMobileOfferFilters && (
                  <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#F5EFF3]">Produkte ausblenden</span>
                      {renderParitySection && (
                        <button
                          type="button"
                          onClick={() => {
                            setTab('more');
                            setActiveMoreSection('offers');
                          }}
                          className="text-[11px] text-[#DE6B9C] hover:underline"
                        >
                          Alle Optionen
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {OFFER_EXCLUSION_PRESETS.map((preset) => {
                        const active = activeOfferExclusions.excludedGroups.includes(preset.key);
                        return (
                          <button
                            key={preset.key}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              const nextGroups: OfferExclusionGroupKey[] = active
                                ? activeOfferExclusions.excludedGroups.filter((k) => k !== preset.key)
                                : [...activeOfferExclusions.excludedGroups, preset.key];
                              setMobileOfferExclusions({
                                ...activeOfferExclusions,
                                excludedGroups: nextGroups,
                              });
                            }}
                            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium ${
                              active
                                ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                            }`}
                          >
                            {active ? '✓ ' : '− '}
                            {preset.shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => setOfferStoreFilter('Alle')}
                    aria-pressed={offerStoreFilter === 'Alle'}
                    className={`min-h-[36px] px-3 rounded-lg border text-xs font-medium shrink-0 ${
                      offerStoreFilter === 'Alle'
                        ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                        : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                    }`}
                  >
                    Alle Märkte
                  </button>
                  {storeOptions.map((s) => {
                    const count = visibleOfferCountsByStore.get(s) ?? 0;
                    const total = totalOfferCountsByStore.get(s) ?? 0;
                    const customCfg = customStores.find((cs) => storeMatches(cs.name, s));
                    const emptyMeta = getStoreEmptyBadgeMeta(s, total, count, lastOfferFetchReport, customCfg);
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setOfferStoreFilter(s)}
                        aria-pressed={offerStoreFilter === s}
                        className={`min-h-[36px] px-2.5 rounded-lg border text-xs font-medium shrink-0 inline-flex items-center gap-1.5 tabular-nums ${
                          offerStoreFilter === s
                            ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                            : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                        }`}
                      >
                        <span>{s}</span>
                        {count > 0 ? (
                          <span className="text-[10px] opacity-80">({count})</span>
                        ) : (
                          emptyMeta && (
                            <span
                              className={`rounded border px-1 py-0.5 text-[9px] font-semibold ${
                                emptyMeta.tone === 'error'
                                  ? 'bg-[#E66A6A]/18 text-[#F5B5B5] border-[#E66A6A]/40'
                                  : emptyMeta.tone === 'warn'
                                    ? 'bg-[#E4B45C]/18 text-[#E4B45C] border-[#E4B45C]/40'
                                    : 'bg-[#F5EFF3]/10 text-[#A896A3] border-[#F5EFF3]/15'
                              }`}
                            >
                              {emptyMeta.tag}
                            </span>
                          )
                        )}
                      </button>
                    );
                  })}
                </div>

                <input
                  type="search"
                  value={offerSearch}
                  onChange={(e) => setOfferSearch(e.target.value)}
                  placeholder="Angebote durchsuchen …"
                  aria-label="Angebote durchsuchen"
                  className="w-full min-h-[42px] rounded-xl bg-[#1D1620] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
                />

                {filteredMobileOffers.length === 0 ? (
                  (() => {
                    const single = offerStoreFilter !== 'Alle' ? offerStoreFilter : null;
                    const totalForStore = single ? totalOfferCountsByStore.get(single) ?? 0 : offers.length;
                    const customCfg = single
                      ? customStores.find((cs) => storeMatches(cs.name, single))
                      : undefined;
                    const meta = single
                      ? getStoreEmptyBadgeMeta(single, totalForStore, 0, lastOfferFetchReport, customCfg)
                      : null;
                    return (
                      <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 text-center space-y-2.5">
                        <p className="text-sm font-medium text-[#F5EFF3]">
                          {single ? `Keine sichtbaren Angebote für ${single}` : 'Keine passenden Angebote gefunden.'}
                        </p>
                        {meta && <p className="text-xs text-[#A896A3] leading-relaxed">{meta.explanation}</p>}
                        <div className="flex flex-wrap justify-center gap-2 pt-1">
                          {single && onFetchWeeklyOffers && (
                            <button
                              type="button"
                              disabled={mobileOffersFetching}
                              onClick={() => void onFetchWeeklyOffers(single)}
                              className="min-h-[38px] px-3 rounded-lg bg-[#6D214F] text-xs font-semibold text-[#F5EFF3]"
                            >
                              {single} abrufen
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setTab('camera')}
                            className="min-h-[38px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#CFC1CB]"
                          >
                            Prospekt scannen
                          </button>
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <ul className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07] overflow-hidden">
                    {filteredMobileOffers.slice(0, 60).map((offer) => {
                      const discPct = computeDiscountPercent(offer.price, offer.originalPrice);
                      const unitPrice = computeNormalizedUnitPrice(
                        offer.price,
                        offer.unit,
                        offer.product,
                        offer.basePrice
                      );
                      return (
                        <li key={offer.id} className="px-3.5 py-2.5 flex items-center gap-2.5">
                          <ProductGlyph
                            iconKey={offer.iconKey || resolveIngredientIconKey(offer.product)}
                            customImageDataUrl={offer.imageUrl}
                            size="sm"
                            label={offer.product}
                            amount={offer.unit}
                            zoomable
                          />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-[#F5EFF3] truncate">{offer.product}</p>
                            <p className="text-[11px] text-[#A896A3] truncate tabular-nums">
                              <span className="text-[#CFC1CB]">{offer.store}</span>
                              {offer.unit ? ` · ${offer.unit}` : ''}
                              {unitPrice ? ` · ${unitPrice.label}` : ''}
                            </p>
                          </div>
                          <div className="text-right shrink-0 tabular-nums">
                            {discPct > 0 && (
                              <span className="block text-[10px] font-semibold text-[#6EC494]">−{discPct} %</span>
                            )}
                            <span className="text-sm font-semibold text-[#F5EFF3]">{formatEur(offer.price)}</span>
                          </div>
                          {(onAddOfferToShopping || onAddShoppingItem) && (
                            <button
                              type="button"
                              onClick={() => {
                                if (onAddOfferToShopping) {
                                  onAddOfferToShopping(offer);
                                } else if (onAddShoppingItem) {
                                  onAddShoppingItem(
                                    offer.unit ? `${offer.product} ${offer.unit}` : offer.product,
                                    offer.store
                                  );
                                }
                                setMobileOfferHint(`„${offer.product}“ auf die Einkaufsliste gesetzt.`);
                              }}
                              aria-label={`${offer.product} auf Einkaufsliste`}
                              className="min-w-[40px] min-h-[40px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#DE6B9C] inline-flex items-center justify-center shrink-0"
                            >
                              <ShoppingBasket className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const clean = offer.product.trim();
                              if (!clean) return;
                              if (
                                !activeOfferExclusions.excludedKeywords.some(
                                  (k) => k.toLowerCase() === clean.toLowerCase()
                                )
                              ) {
                                setMobileOfferExclusions({
                                  ...activeOfferExclusions,
                                  excludedKeywords: [...activeOfferExclusions.excludedKeywords, clean],
                                });
                              }
                            }}
                            aria-label={`${offer.product} ausblenden`}
                            className="min-w-[36px] min-h-[40px] rounded-lg text-[#A896A3] hover:text-[#DE6B9C] inline-flex items-center justify-center shrink-0"
                          >
                            <EyeOff className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h1 className="font-serif text-2xl font-medium text-[#F5EFF3]">Einkaufsliste</h1>
                    <p className="text-xs text-[#A896A3] tabular-nums">
                      {openShopping.length} offen
                      {shoppingCostSummary.totalKnownEur > 0
                        ? ` · ca. ${formatEur(shoppingCostSummary.totalKnownEur)}`
                        : ''}
                    </p>
                  </div>
                  {openShopping.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShopGroupedByStore((v) => !v)}
                      aria-pressed={shopGroupedByStore}
                      className={`min-h-[36px] px-3 rounded-lg border text-xs font-medium ${
                        shopGroupedByStore
                          ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                          : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                      }`}
                    >
                      {shopGroupedByStore ? 'Nach Markt ✓' : 'Nach Markt'}
                    </button>
                  )}
                </div>

            {onAddShoppingItem && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!quickShopName.trim()) return;
                  onAddShoppingItem(quickShopName.trim(), quickShopStore);
                  setQuickShopName('');
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={quickShopName}
                  onChange={(e) => setQuickShopName(e.target.value)}
                  placeholder="Schnell ergänzen (z. B. Hafermilch)"
                  aria-label="Artikel zur Einkaufsliste hinzufügen"
                  className="flex-1 min-h-[44px] rounded-xl bg-[#1D1620] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
                />
                <select
                  aria-label="Markt auswählen"
                  value={quickShopStore}
                  onChange={(e) => setQuickShopStore(e.target.value)}
                  className="min-h-[44px] rounded-xl bg-[#1D1620] border border-[#F5EFF3]/12 px-2 text-xs text-[#CFC1CB] max-w-[100px]"
                >
                  {storeOptions.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                  <option value="Beliebig">Beliebig</option>
                </select>
                <button
                  type="submit"
                  aria-label="Hinzufügen"
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-[#C94B82] hover:bg-[#d65a90] text-[#F5EFF3] inline-flex items-center justify-center"
                >
                  <Plus className="w-5 h-5" />
                </button>
              </form>
            )}

            {openShopping.length === 0 ? (
              <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-center text-sm text-[#CFC1CB]">
                Alles erledigt — keine offenen Artikel.
              </div>
            ) : shopGroupedByStore ? (
              <div className="space-y-3">
                <p className="text-[11px] text-[#A896A3]">Nach Markt sortiert · Tippen oder rechts wischen zum Abhaken</p>
                {groupedOpenShopping.map((grp) => (
                  <div key={grp.store} className="space-y-1">
                    <div className="flex items-center justify-between px-1 text-xs">
                      <span className="font-semibold text-[#F5EFF3]">
                        {grp.store} ({grp.items.length})
                      </span>
                      {grp.subtotal > 0 && (
                        <span className="text-[#6EC494] font-semibold tabular-nums">{formatEur(grp.subtotal)}</span>
                      )}
                    </div>
                    <ul className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07] overflow-hidden">
                      {grp.items.map((item) => (
                        <li key={item.id}>
                          <SwipeRow
                            rightHint="Erledigt ✓"
                            onSwipeRight={() => onToggleShopping(item.id)}
                          >
                            <button
                              type="button"
                              onClick={() => onToggleShopping(item.id)}
                              className="w-full min-h-[52px] px-4 py-2.5 flex items-center gap-3 text-left active:bg-[#241B28]"
                            >
                              <span className="w-5 h-5 rounded-md border border-[#F5EFF3]/30 shrink-0" />
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium text-[#F5EFF3] truncate">{item.item}</p>
                                {item.note && <p className="text-xs text-[#A896A3] truncate">{item.note}</p>}
                              </div>
                              {typeof item.offerPrice === 'number' && (
                                <span className="text-xs font-semibold text-[#6EC494] tabular-nums shrink-0">
                                  {item.offerPrice.toFixed(2).replace('.', ',')} €
                                </span>
                              )}
                            </button>
                          </SwipeRow>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-1.5">
                <p className="text-[11px] text-[#A896A3]">Tippen oder rechts wischen zum Abhaken</p>
                <ul className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07] overflow-hidden">
                  {openShopping.map((item) => (
                    <li key={item.id}>
                      <SwipeRow
                        rightHint="Erledigt ✓"
                        onSwipeRight={() => onToggleShopping(item.id)}
                      >
                        <button
                          type="button"
                          onClick={() => onToggleShopping(item.id)}
                          className="w-full min-h-[54px] px-4 py-3 flex items-center gap-3 text-left active:bg-[#241B28]"
                        >
                          <span className="w-5 h-5 rounded-md border border-[#F5EFF3]/30 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-[#F5EFF3] truncate">{item.item}</p>
                            <p className="text-xs text-[#A896A3] truncate">
                              {item.offerStore || item.store}
                              {item.note ? ` · ${item.note}` : ''}
                            </p>
                          </div>
                          {typeof item.offerPrice === 'number' && (
                            <span className="text-xs font-semibold text-[#6EC494] tabular-nums shrink-0">
                              {item.offerPrice.toFixed(2).replace('.', ',')} €
                            </span>
                          )}
                        </button>
                      </SwipeRow>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {doneShopping.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-[#A896A3] tabular-nums">Erledigt ({doneShopping.length})</p>
                  {onClearCheckedShopping && (
                    <button
                      type="button"
                      onClick={onClearCheckedShopping}
                      className="min-h-[36px] px-2.5 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 hover:border-[#C94B82]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3]"
                    >
                      Erledigte entfernen
                    </button>
                  )}
                </div>
                <ul className="rounded-xl bg-[#1D1620]/65 border border-[#F5EFF3]/[0.07] divide-y divide-[#F5EFF3]/[0.06] overflow-hidden">
                  {doneShopping.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => onToggleShopping(item.id)}
                        className="w-full min-h-[48px] px-4 py-2.5 flex items-center gap-3 text-left text-[#A896A3]"
                      >
                        <span className="w-5 h-5 rounded-md bg-[#6EC494]/20 border border-[#6EC494]/50 inline-flex items-center justify-center shrink-0">
                          <Check className="w-3.5 h-3.5 text-[#6EC494]" />
                        </span>
                        <span className="text-sm line-through truncate">{item.item}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
              </>
            )}
          </section>
        )}

        {tab === 'cook' && (
          <section className="space-y-4" aria-label="Kochmodus">
            {renderParitySection && (
              <div className="inline-flex items-center gap-1 rounded-xl bg-[#1D1620] p-1 border border-[#F5EFF3]/10">
                <button
                  type="button"
                  onClick={() => setCookSubTab('guide')}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors ${
                    cookSubTab === 'guide'
                      ? 'bg-[#6D214F] text-[#F5EFF3]'
                      : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  Kochmodus
                </button>
                <button
                  type="button"
                  onClick={() => setCookSubTab('recipes')}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors ${
                    cookSubTab === 'recipes'
                      ? 'bg-[#6D214F] text-[#F5EFF3]'
                      : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  Rezepte &amp; Verlauf
                </button>
              </div>
            )}

            {cookSubTab === 'recipes' && renderParitySection ? (
              <div>{renderParitySection('cooking_full')}</div>
            ) : !activePlanned ? (
              <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-center space-y-3">
                <p className="font-serif text-lg text-[#F5EFF3]">Kein Gericht geplant</p>
                <p className="text-xs text-[#A896A3]">
                  Wähle ein Rezept unter „Rezepte &amp; Verlauf“ oder plane im Wochenplan — es erscheint hier sofort Schritt für Schritt.
                </p>
                {renderParitySection && (
                  <button
                    type="button"
                    onClick={() => setCookSubTab('recipes')}
                    className="min-h-[42px] px-4 rounded-xl bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5"
                  >
                    <ChefHat className="w-4 h-4" />
                    Rezepte &amp; Reste-Retter öffnen
                  </button>
                )}
              </div>
            ) : (() => {
              const baseServings = Math.max(1, activePlanned.recipe.servings || 2);
              const cookServings = cookServingsById[activePlanned.id] ?? baseServings;
              const scaleRatio = cookServings / baseServings;
              return (
              <>
                {plannedRecipes.length > 1 && onSelectActiveCook && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    {plannedRecipes.map((plan) => {
                      const active = plan.id === activePlanned.id;
                      return (
                        <button
                          key={plan.id}
                          type="button"
                          onClick={() => onSelectActiveCook(plan.id)}
                          className={`min-h-[34px] px-3 rounded-lg border text-xs font-medium shrink-0 max-w-[200px] truncate ${
                            active
                              ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                              : 'bg-[#1D1620] border-[#F5EFF3]/12 text-[#CFC1CB]'
                          }`}
                        >
                          {plan.recipe.title}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h1 className="font-serif text-2xl font-medium text-[#F5EFF3]">
                      {activePlanned.recipe.title}
                    </h1>
                    <p className="mt-1 text-xs text-[#A896A3] tabular-nums">
                      {activePlanned.recipe.prepTime} · {cookServings} Portionen
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void toggleMobileWakeLock()}
                    aria-pressed={wakeLockActive}
                    className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 shrink-0 ${
                      wakeLockActive
                        ? 'bg-[#6D214F]/45 border-[#C94B82] text-[#F5EFF3]'
                        : 'bg-[#1D1620] border-[#F5EFF3]/15 text-[#CFC1CB]'
                    }`}
                  >
                    <Sun className={`w-3.5 h-3.5 ${wakeLockActive ? 'text-[#E4B45C]' : 'text-[#A896A3]'}`} />
                    {wakeLockActive ? 'Wach' : 'Display an'}
                  </button>
                </div>

                {/* Compact Kitchen Timer */}
                <div
                  className={`rounded-xl border px-3.5 py-2.5 space-y-2 text-xs ${
                    timerDoneAlert
                      ? 'bg-[#6EC494]/18 border-[#6EC494]/50'
                      : 'bg-[#1D1620] border-[#F5EFF3]/10'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#CFC1CB]">
                      <Clock className={`w-3.5 h-3.5 ${timerDoneAlert ? 'text-[#6EC494]' : 'text-[#DE6B9C]'}`} />
                      {timerDoneAlert ? 'Timer abgelaufen!' : 'Küchen-Timer'}
                    </span>
                    <div className="flex items-center gap-1.5 tabular-nums">
                      <button
                        type="button"
                        onClick={() => {
                          setTimerDoneAlert(false);
                          const next = Math.max(60, remainingTimerSec - 60);
                          setTimerDurationSec(next);
                          if (timerEndAtMs !== null) setTimerEndAtMs(Date.now() + next * 1000);
                        }}
                        aria-label="1 Minute weniger"
                        className="min-w-[32px] min-h-[32px] rounded-md bg-[#241B28] border border-[#F5EFF3]/10 text-[#CFC1CB] inline-flex items-center justify-center"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="font-semibold text-base text-[#F5EFF3] min-w-[54px] text-center">
                        {formatTimerClock(remainingTimerSec)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setTimerDoneAlert(false);
                          const next = Math.min(7200, remainingTimerSec + 60);
                          setTimerDurationSec(next);
                          if (timerEndAtMs !== null) setTimerEndAtMs(Date.now() + next * 1000);
                        }}
                        aria-label="1 Minute mehr"
                        className="min-w-[32px] min-h-[32px] rounded-md bg-[#241B28] border border-[#F5EFF3]/10 text-[#CFC1CB] inline-flex items-center justify-center"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTimerDoneAlert(false);
                          if (timerEndAtMs !== null) {
                            setTimerDurationSec(remainingTimerSec);
                            setTimerEndAtMs(null);
                          } else {
                            const startSec = remainingTimerSec > 0 ? remainingTimerSec : 600;
                            setTimerDurationSec(startSec);
                            setTimerNowMs(Date.now());
                            setTimerEndAtMs(Date.now() + startSec * 1000);
                          }
                        }}
                        aria-label={timerEndAtMs !== null ? 'Timer pausieren' : 'Timer starten'}
                        className="min-w-[34px] min-h-[32px] rounded-md bg-[#6D214F] text-[#F5EFF3] inline-flex items-center justify-center"
                      >
                        {timerEndAtMs !== null ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTimerEndAtMs(null);
                          setTimerDurationSec(600);
                          setTimerDoneAlert(false);
                        }}
                        aria-label="Timer zurücksetzen"
                        className="min-w-[32px] min-h-[32px] rounded-md bg-[#241B28] border border-[#F5EFF3]/10 text-[#A896A3] inline-flex items-center justify-center"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {[5, 10, 15, 25].map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => {
                          const sec = mins * 60;
                          setTimerDoneAlert(false);
                          setTimerDurationSec(sec);
                          setTimerNowMs(Date.now());
                          setTimerEndAtMs(Date.now() + sec * 1000);
                        }}
                        className="flex-1 py-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/10 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] tabular-nums"
                      >
                        {mins} Min
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#CFC1CB] font-medium">Portionen anpassen</span>
                  <div className="inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 p-0.5 tabular-nums">
                    <button
                      type="button"
                      onClick={() =>
                        setCookServingsById((prev) => ({
                          ...prev,
                          [activePlanned.id]: Math.max(1, cookServings - 1),
                        }))
                      }
                      aria-label="Eine Portion weniger"
                      className="min-w-[38px] min-h-[38px] rounded-md text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-2 font-semibold text-[#F5EFF3] min-w-[54px] text-center">
                      {cookServings} Port.
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCookServingsById((prev) => ({
                          ...prev,
                          [activePlanned.id]: Math.min(8, cookServings + 1),
                        }))
                      }
                      aria-label="Eine Portion mehr"
                      className="min-w-[38px] min-h-[38px] rounded-md text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-semibold text-[#CFC1CB]">Zutaten (antippen zum Abhaken)</h2>
                    {onAddShoppingItem &&
                      activePlanned.recipe.ingredients.some((i) => i.status === 'fehlt') && (
                        <button
                          type="button"
                          onClick={() => {
                            const missing = activePlanned.recipe.ingredients.filter(
                              (i) => i.status === 'fehlt'
                            );
                            for (const ing of missing) {
                              onAddShoppingItem(ing.name);
                            }
                            setCookFeedback(`${missing.length} fehlende Zutat(en) auf die Einkaufsliste gesetzt.`);
                          }}
                          className="min-h-[34px] px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#6EC494]/60 text-[11px] font-medium text-[#6EC494] inline-flex items-center gap-1"
                        >
                          <ShoppingCart className="w-3.5 h-3.5" />
                          Fehlende einkaufen (
                          {activePlanned.recipe.ingredients.filter((i) => i.status === 'fehlt').length})
                        </button>
                      )}
                  </div>
                  {cookFeedback && (
                    <p role="status" className="text-xs text-[#6EC494]">
                      {cookFeedback}
                    </p>
                  )}
                  <ul className="space-y-1.5 text-sm">
                    {activePlanned.recipe.ingredients.map((ing, idx) => {
                      const ingKey = `${activePlanned.id}-${idx}`;
                      const checkedIng = Boolean(checkedCookIngredients[ingKey]);
                      return (
                      <li key={`${ing.name}-${idx}`} className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setCheckedCookIngredients((prev) => ({
                              ...prev,
                              [ingKey]: !prev[ingKey],
                            }))
                          }
                          className="inline-flex items-center gap-2 min-w-0 flex-1 text-left py-0.5"
                        >
                          <span
                            className={`w-4 h-4 rounded border inline-flex items-center justify-center shrink-0 ${
                              checkedIng
                                ? 'bg-[#6EC494]/20 border-[#6EC494]/60 text-[#6EC494]'
                                : ing.status === 'vorrat'
                                  ? 'border-[#6EC494]/60'
                                  : ing.status === 'fehlt'
                                    ? 'border-[#E4B45C]/70'
                                    : 'border-[#F5EFF3]/25'
                            }`}
                          >
                            {checkedIng && <Check className="w-3 h-3" />}
                          </span>
                          <span
                            className={`truncate ${
                              checkedIng ? 'line-through text-[#A896A3]' : 'text-[#F5EFF3]'
                            }`}
                          >
                            {ing.name}
                          </span>
                        </button>
                        <span className="inline-flex items-center gap-2 shrink-0">
                          <span className="text-xs text-[#A896A3] tabular-nums">
                            {scaleIngredientAmount(ing.amount, scaleRatio)}
                          </span>
                          {onAddShoppingItem && ing.status === 'fehlt' && (
                            <button
                              type="button"
                              onClick={() => {
                                onAddShoppingItem(ing.name);
                                setCookFeedback(`${ing.name} auf die Einkaufsliste gesetzt.`);
                              }}
                              aria-label={`${ing.name} auf Einkaufsliste setzen`}
                              className="min-w-[34px] min-h-[34px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-[#6EC494] inline-flex items-center justify-center"
                            >
                              <ShoppingCart className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </span>
                      </li>
                      );
                    })}
                  </ul>
                </div>

                <ol className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07] overflow-hidden">
                  {activePlanned.recipe.steps.map((step, idx) => {
                    const key = `${activePlanned.id}-${idx}`;
                    const done = Boolean(checkedSteps[key]);
                    return (
                      <li key={key}>
                        <button
                          type="button"
                          onClick={() => onToggleStep(key)}
                          className="w-full min-h-[54px] px-4 py-3 flex items-start gap-3 text-left"
                        >
                          <span
                            className={`mt-0.5 w-5 h-5 rounded-md border inline-flex items-center justify-center shrink-0 text-[11px] font-semibold tabular-nums ${
                              done
                                ? 'bg-[#6EC494]/20 border-[#6EC494]/60 text-[#6EC494]'
                                : 'border-[#F5EFF3]/25 text-[#CFC1CB]'
                            }`}
                          >
                            {done ? <Check className="w-3.5 h-3.5" /> : idx + 1}
                          </span>
                          <span className={`text-sm leading-relaxed ${done ? 'line-through text-[#A896A3]' : 'text-[#F5EFF3]'}`}>
                            {step}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>

                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#CFC1CB] font-medium">Übrige Portionen als Rest</span>
                    <div className="inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 p-0.5 tabular-nums">
                      <button
                        type="button"
                        onClick={() => setLeftoverPortions((p) => Math.max(0, p - 1))}
                        aria-label="Rest-Portionen verringern"
                        className="min-w-[38px] min-h-[38px] rounded-md text-[#CFC1CB] inline-flex items-center justify-center"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-2 font-semibold text-[#F5EFF3] min-w-[28px] text-center">
                        {leftoverPortions}
                      </span>
                      <button
                        type="button"
                        onClick={() => setLeftoverPortions((p) => Math.min(6, p + 1))}
                        aria-label="Rest-Portionen erhöhen"
                        className="min-w-[38px] min-h-[38px] rounded-md text-[#CFC1CB] inline-flex items-center justify-center"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  {leftoverPortions > 0 && (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setLeftoverStorage('fridge')}
                        aria-pressed={leftoverStorage === 'fridge'}
                        className={`min-h-[38px] rounded-lg border text-xs font-medium ${
                          leftoverStorage === 'fridge'
                            ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                            : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                        }`}
                      >
                        Kühlschrank (3 T.)
                      </button>
                      <button
                        type="button"
                        onClick={() => setLeftoverStorage('freezer')}
                        aria-pressed={leftoverStorage === 'freezer'}
                        className={`min-h-[38px] rounded-lg border text-xs font-medium ${
                          leftoverStorage === 'freezer'
                            ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                            : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                        }`}
                      >
                        Gefrierfach (60 T.)
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onMarkCooked(activePlanned, {
                      servingsScale: scaleRatio,
                      leftoverPortions,
                      leftoverStorage,
                    });
                    setLeftoverPortions(0);
                  }}
                  className="w-full min-h-[48px] rounded-xl bg-[#C94B82] hover:bg-[#d65a90] text-sm font-semibold text-[#F5EFF3]"
                >
                  Als gekocht abhaken
                </button>
              </>
              );
            })()}
          </section>
        )}

        {tab === 'more' && (
          <section className="space-y-4" aria-label="Alle Bereiche & Geräte">
            {activeMoreSection && renderParitySection ? (
              <div className="space-y-3">
                <div className="sticky top-0 z-20 -mx-4 px-4 py-2 bg-[#120F14]/95 backdrop-blur border-b border-[#F5EFF3]/10 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveMoreSection(null)}
                    className="min-h-[40px] px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
                  >
                    <ArrowLeft className="w-4 h-4 text-[#DE6B9C]" />
                    Zurück zu Mehr
                  </button>
                  <span className="text-xs font-medium text-[#A896A3]">
                    {activeMoreSection === 'planner'
                      ? 'Wochenplan & KI-Chat'
                      : activeMoreSection === 'inbox'
                        ? 'Scan-Inbox'
                        : activeMoreSection === 'offers'
                          ? 'Angebote & Prospekte'
                          : activeMoreSection === 'calendar'
                            ? 'Kalender & Reste'
                            : activeMoreSection === 'budget'
                              ? 'Budget & Bons'
                              : activeMoreSection === 'cooking_full'
                                ? 'Rezepte & Verlauf'
                                : activeMoreSection === 'inventory_full'
                                  ? 'Vorrat (Vollansicht)'
                                  : 'Einstellungen'}
                  </span>
                </div>
                {renderParitySection(activeMoreSection)}
              </div>
            ) : (
              <>
                <h1 className="font-serif text-2xl font-medium text-[#F5EFF3]">Alle Bereiche &amp; Sync</h1>

                {renderParitySection && (
                  <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-2.5">
                    <p className="text-xs font-semibold text-[#CFC1CB]">
                      Alle PC-Funktionen direkt hier nutzen
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveMoreSection('planner')}
                        className="min-h-[46px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-2 text-left"
                      >
                        <MessageSquare className="w-4 h-4 text-[#DE6B9C] shrink-0" />
                        <span>Wochenplan &amp; KI</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveMoreSection('inbox')}
                        className="min-h-[46px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-2 text-left"
                      >
                        <Inbox className="w-4 h-4 text-[#DE6B9C] shrink-0" />
                        <span>
                          Scan-Inbox{inboxCount > 0 ? ` (${inboxCount})` : ''}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveMoreSection('offers')}
                        className="min-h-[46px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-2 text-left"
                      >
                        <Sparkles className="w-4 h-4 text-[#DE6B9C] shrink-0" />
                        <span>Angebote</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveMoreSection('calendar')}
                        className="min-h-[46px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-2 text-left"
                      >
                        <CalendarDays className="w-4 h-4 text-[#DE6B9C] shrink-0" />
                        <span>Kalender &amp; Reste</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveMoreSection('budget')}
                        className="min-h-[46px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-2 text-left"
                      >
                        <Wallet className="w-4 h-4 text-[#6EC494] shrink-0" />
                        <span>Budget &amp; Bons</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveMoreSection('inventory_full')}
                        className="min-h-[46px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-2 text-left"
                      >
                        <Package className="w-4 h-4 text-[#6EC494] shrink-0" />
                        <span>Vorrat komplett</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveMoreSection('cooking_full')}
                        className="min-h-[46px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-2 text-left"
                      >
                        <ChefHat className="w-4 h-4 text-[#DE6B9C] shrink-0" />
                        <span>Rezepte &amp; Verlauf</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveMoreSection('settings')}
                        className="min-h-[46px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-2 text-left"
                      >
                        <Settings className="w-4 h-4 text-[#CFC1CB] shrink-0" />
                        <span>Einstellungen</span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[#F5EFF3]">Verknüpfte Geräte &amp; Live-Sync</p>
                      <p className="text-xs text-[#A896A3] mt-0.5">
                        {syncConnected
                          ? `${linkedDeviceCount} Gerät(e) im Haushalt verbunden`
                          : 'Mit Kopplungscode blitzschnell zwischen Handy und PC synchronisieren'}
                      </p>
                    </div>
                    <span
                      className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                        syncConnected ? 'bg-[#6EC494]' : 'bg-[#7F6E7B]'
                      }`}
                    />
                  </div>
                  {onOpenLinkedDevices && (
                    <button
                      type="button"
                      onClick={onOpenLinkedDevices}
                      className="w-full min-h-[44px] rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center justify-center gap-2"
                    >
                      <Link2 className="w-4 h-4" />
                      Geräte &amp; Sync öffnen
                    </button>
                  )}
                </div>

                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5">
                        <Bell className="w-4 h-4 text-[#DE6B9C]" />
                        Ablauf-Erinnerungen
                      </p>
                      <p className="text-xs text-[#A896A3] mt-0.5">
                        {expiryAlertSummary.count > 0
                          ? `${expiryAlertSummary.count} aktuelle Hinweise (MHD & Auftauen)`
                          : 'Aktuell alles frisch — keine dringenden Abläufe'}
                      </p>
                    </div>
                    {onUpdateExpiryNotifications && (
                      <button
                        type="button"
                        aria-pressed={Boolean(expiryNotifications?.enabled)}
                        onClick={() => void handleToggleExpiryPush(!expiryNotifications?.enabled)}
                        className={`min-h-[44px] px-3 rounded-lg border text-xs font-semibold shrink-0 ${
                          expiryNotifications?.enabled
                            ? 'bg-[#6EC494]/18 border-[#6EC494]/50 text-[#6EC494]'
                            : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                        }`}
                      >
                        {expiryNotifications?.enabled ? 'Aktiv' : 'Aktivieren'}
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const perm = await requestNotificationPermission();
                      setNotifPerm(perm);
                      if (perm === 'granted') {
                        sendBrowserNotification(
                          expiryAlertSummary.title,
                          expiryAlertSummary.body,
                          `test-${Date.now()}`
                        );
                        setFeedback({ tone: 'ok', text: 'Test-Benachrichtigung gesendet.' });
                      } else {
                        setFeedback({
                          tone: 'info',
                          text: `Mitteilungsstatus: ${perm === 'unsupported' ? 'Nicht unterstützt' : 'Bitte im Browser erlauben'}.`,
                        });
                      }
                    }}
                    className="w-full min-h-[44px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3]"
                  >
                    Test-Benachrichtigung senden ({notifPerm === 'granted' ? 'erlaubt' : 'prüfen'})
                  </button>
                </div>

                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3 flex items-center justify-between gap-2">
                  <span className="text-xs text-[#A896A3]">Große Mehrspalten-Ansicht</span>
                  <button
                    type="button"
                    onClick={() => onSwitchToDesktop()}
                    className="min-h-[40px] px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
                  >
                    <Monitor className="w-3.5 h-3.5 text-[#CFC1CB]" />
                    PC-Layout öffnen
                  </button>
                </div>
              </>
            )}
          </section>
        )}
      </div>

      {/* Fixed one-handed 5-tab bottom navigation bar (>= 44px touch targets) */}
      <nav
        aria-label="Handy-Navigation"
        className="fixed inset-x-0 bottom-0 z-30 h-16 bg-[#161119]/95 backdrop-blur-md border-t border-[#F5EFF3]/12"
      >
        <div className="max-w-md mx-auto h-full grid grid-cols-5">
          {(
            [
              { key: 'camera', label: 'Kamera', icon: Camera, count: 0 },
              { key: 'inventory', label: 'Vorrat', icon: Package, count: urgentCount },
              { key: 'shopping', label: 'Einkauf', icon: ShoppingCart, count: openShopping.length },
              { key: 'cook', label: 'Kochen', icon: ChefHat, count: activePlanned ? 1 : 0 },
              { key: 'more', label: 'Mehr', icon: Menu, count: 0 },
            ] as const
          ).map(({ key, label, icon: Icon, count }) => {
            const active = tab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                  active ? 'text-[#DE6B9C]' : 'text-[#A896A3] hover:text-[#F5EFF3]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="tabular-nums truncate max-w-full px-0.5">
                  {label}
                  {count > 0 ? ` (${count})` : ''}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <BarcodeScannerModal
        open={barcodeOpen}
        mode="add"
        serverMode={serverMode}
        allowCamera={true}
        selectedStores={storeOptions}
        inventoryItems={inventory}
        onClose={() => setBarcodeOpen(false)}
        onLookupBarcode={effectiveBarcodeLookup}
        onConfirm={handleBarcodeConfirm}
      />

      <ApplianceIdentifyModal
        open={applianceOpen}
        serverMode={serverMode}
        equipmentKeys={equipmentKeys}
        onClose={() => setApplianceOpen(false)}
        onIdentify={
          onIdentifyAppliance
            ? onIdentifyAppliance
            : async (file) => previewIdentifyAppliance(file.name)
        }
        onSave={async (payload) => {
          if (onSaveAppliance) await onSaveAppliance(payload);
          setFeedback({
            tone: 'ok',
            text: `Gerät „${payload.name}“ gespeichert und Ausstattung aktualisiert.`,
          });
        }}
      />

      {editingInvId && onUpdateInventoryItems && (() => {
        const target = inventory.find((it) => it.id === editingInvId);
        if (!target) return null;
        return (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm overflow-y-auto p-3 flex items-start justify-center">
            <div className="w-full max-w-lg my-4">
              <InventoryStockEditor
                item={target}
                todayIso={todayIso}
                selectedStores={storeOptions}
                onReplaceItem={(nextItem) => {
                  onUpdateInventoryItems((prev) =>
                    nextItem === null
                      ? prev.filter((it) => it.id !== target.id)
                      : prev.map((it) => (it.id === target.id ? nextItem : it))
                  );
                  if (nextItem === null) {
                    setEditingInvId(null);
                    setInvFeedback(`${target.name} aus Vorrat entfernt.`);
                  } else {
                    setInvFeedback(`${nextItem.name} aktualisiert.`);
                  }
                }}
                onOpenPhotoPicker={(itemForPhoto) => {
                  setPhotoModalItemId(itemForPhoto.id);
                  setPhotoSearchQ(itemForPhoto.name);
                  setPhotoCandidates([]);
                  if (onFetchPhotoCandidates) {
                    setPhotoLoading(true);
                    const pkg = (detectContainerKind(itemForPhoto.name, false) as PackagingKind | '') || 'auto';
                    void onFetchPhotoCandidates(itemForPhoto.id, itemForPhoto.name, pkg, itemForPhoto.barcode)
                      .then((cands) => setPhotoCandidates(cands))
                      .finally(() => setPhotoLoading(false));
                  }
                }}
                onClose={() => setEditingInvId(null)}
              />
            </div>
          </div>
        );
      })()}

      {photoModalItemId && (() => {
        const target = inventory.find((it) => it.id === photoModalItemId);
        if (!target) return null;
        return (
          <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm overflow-y-auto p-3 flex items-start justify-center">
            <div className="w-full max-w-md my-6 rounded-2xl bg-[#1D1620] border border-[#F5EFF3]/15 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-serif text-lg text-[#F5EFF3] truncate">Foto für {target.name}</h2>
                <button
                  type="button"
                  onClick={() => setPhotoModalItemId(null)}
                  aria-label="Fotoauswahl schließen"
                  className="min-w-[36px] min-h-[36px] rounded-lg bg-[#241B28] inline-flex items-center justify-center text-[#CFC1CB]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!onFetchPhotoCandidates || !photoSearchQ.trim()) return;
                  setPhotoLoading(true);
                  const pkg = (detectContainerKind(photoSearchQ, false) as PackagingKind | '') || 'auto';
                  void onFetchPhotoCandidates(target.id, photoSearchQ.trim(), pkg, target.barcode)
                    .then((cands) => setPhotoCandidates(cands))
                    .finally(() => setPhotoLoading(false));
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={photoSearchQ}
                  onChange={(e) => setPhotoSearchQ(e.target.value)}
                  className="flex-1 min-h-[42px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
                  placeholder="Produktname suchen …"
                />
                <button
                  type="submit"
                  disabled={photoLoading}
                  className="min-h-[42px] px-3.5 rounded-lg bg-[#6D214F] text-xs font-semibold text-[#F5EFF3]"
                >
                  {photoLoading ? 'Suche …' : 'Suchen'}
                </button>
              </form>
              {photoLoading ? (
                <div className="py-8 text-center text-xs text-[#A896A3] flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[#DE6B9C]" />
                  Suche Produktfotos …
                </div>
              ) : photoCandidates.length === 0 ? (
                <p className="text-xs text-[#A896A3] py-4 text-center">
                  Keine passenden Kandidaten gefunden — probiere einen kürzeren Suchbegriff.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2 max-h-[55svh] overflow-y-auto">
                  {photoCandidates.slice(0, 8).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={async () => {
                        if (!c.imageUrl) return;
                        if (onPickPhotoCandidate && serverMode) {
                          await onPickPhotoCandidate(target.id, c.imageUrl);
                        } else if (onUpdateInventoryItems) {
                          onUpdateInventoryItems((prev) =>
                            prev.map((it) =>
                              it.id === target.id
                                ? {
                                    ...it,
                                    customImageDataUrl: c.imageUrl,
                                    photoVerified: true,
                                    barcode: c.ean || it.barcode,
                                  }
                                : it
                            )
                          );
                        }
                        setPhotoModalItemId(null);
                        setInvFeedback(`Produktfoto für ${target.name} übernommen.`);
                      }}
                      className="rounded-xl bg-[#241B28] border border-[#F5EFF3]/10 hover:border-[#C94B82] p-2 text-left space-y-1.5"
                    >
                      {c.imageUrl && (
                        <img
                          src={c.imageUrl}
                          alt={c.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-24 object-contain rounded-lg bg-[#161119]"
                        />
                      )}
                      <p className="text-xs font-medium text-[#F5EFF3] line-clamp-2">{c.title}</p>
                      <p className="text-[10px] text-[#A896A3] truncate">{c.brand || c.source}</p>
                    </button>
                  ))}
                </div>
              )}
              {(onClearPhoto || onUpdateInventoryItems) && target.customImageDataUrl && (
                <button
                  type="button"
                  onClick={async () => {
                    if (onClearPhoto && serverMode) {
                      await onClearPhoto(target.id);
                    } else if (onUpdateInventoryItems) {
                      onUpdateInventoryItems((prev) =>
                        prev.map((it) =>
                          it.id === target.id ? { ...it, customImageDataUrl: undefined, photoVerified: false } : it
                        )
                      );
                    }
                    setPhotoModalItemId(null);
                  }}
                  className="w-full min-h-[40px] rounded-lg bg-[#241B28] border border-[#E66A6A]/35 text-xs text-[#F5B5B5]"
                >
                  Aktuelles Foto entfernen
                </button>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
};
