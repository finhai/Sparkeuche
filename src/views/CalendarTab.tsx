import React, { memo, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  Box,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Flame,
  Laptop,
  LayoutGrid,
  Link2,
  List,
  Lock,
  Minus,
  Moon,
  Plus,
  RefreshCw,
  Share2,
  ShoppingCart,
  SlidersHorizontal,
  Smartphone,
  Snowflake,
  Tag,
  Thermometer,
  Trash2,
  X,
} from 'lucide-react';
import { GoogleCalendarDirectSync } from '../components/GoogleCalendarDirectSync';
import { MealSlotIconBadge } from '../components/MealSlotIcon';
import { QrCodeBox } from '../components/QrCodeBox';
import { RecipeDetailModal } from '../components/RecipeDetailModal';
import { SubTabBar } from '../components/SubTabBar';
import {
  collectCalendarActionTimeline,
  resolveCalendarDaySlots,
  type CalendarPrepAction,
} from '../lib/calendarPrepHelpers';
import {
  buildCalendarFeedUrl,
  buildCalendarHandoffUrl,
  buildGoogleCalendarEventUrl,
  buildScopedIcsContent,
  buildUpcomingCalendarEvents,
  detectCalendarDeviceTarget,
  isLocalLanOrigin,
  type CalendarDeviceTarget,
  type CalendarSyncScope,
} from '../lib/calendarSync';
import type { UnitSystem } from '../lib/cookingUnits';
import { formatEur } from '../lib/domain';
import {
  addDaysIso,
  CALENDAR_DAY_MODES,
  calculateRequiredContainers,
  COMPONENT_KIND_DEFAULTS,
  DAY_SCHEDULE_LABELS,
  DEFAULT_CONTAINERS,
  DEFAULT_MEAL_SLOTS,
  DEFAULT_STOCK_UP_STRATEGY,
  DEFAULT_STORAGE_PROFILE,
  DEFAULT_WORK_SCHEDULE,
  getDayModeMeta,
  resolveDayDisabledSlotIds,
  resolveDayScheduleType,
  startOfWeekIso,
  STORAGE_TIER_LABELS,
  summarizeContainerUsage,
  triageStockUpOffers,
} from '../lib/plannerLogic';
import { resolveDayPlanStatus } from '../lib/planLifecycle';
import { SEMANTIC_CATEGORIES } from '../lib/semanticColors';
import { extractSafeHttpUrl, isDirectRecipeUrl } from '../lib/tasteLearning';
import type {
  CalendarDayEntry,
  CalendarDayMode,
  ComponentKind,
  ComponentStorage,
  CookedComponent,
  DayScheduleType,
  InventoryItem,
  MealPlan,
  PlannedMealSlot,
  ServingsMode,
  UserPreferences,
  WeeklyOffer,
} from '../lib/types';

interface CalendarTabProps {
  todayIso: string;
  selectedDateIso?: string;
  onSelectDateIso?: (iso: string) => void;
  serverMode: boolean;
  calendarDays: CalendarDayEntry[];
  cookedComponents: CookedComponent[];
  mealPlan: MealPlan | null;
  inventory?: InventoryItem[];
  unitSystem?: UnitSystem;
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  monthlyCookingRemaining: number;
  onSaveDay: (entry: CalendarDayEntry) => Promise<void> | void;
  onDeleteDay: (dateIso: string) => Promise<void> | void;
  onCreateComponent: (payload: Omit<CookedComponent, 'id'>) => Promise<void> | void;
  onUpdateComponent: (
    id: string,
    patch: Partial<Pick<CookedComponent, 'portionsRemaining' | 'containerCount' | 'storage' | 'expiresAt' | 'notes'>>
  ) => Promise<void> | void;
  onDeleteComponent: (id: string) => Promise<void> | void;
  onAddOfferToShopping: (offer: WeeklyOffer, note: string) => void;
  onLoadFeedToken?: () => Promise<{ token: string; path: string }>;
  onRotateFeedToken?: () => Promise<{ token: string; path: string }>;
  initialOpenSync?: boolean;
  initialSyncScope?: CalendarSyncScope;
  onOpenLinkedDevices?: () => void;
}

type CalendarSubTab = 'calendar' | 'components' | 'stockup';
type CalendarFilterKey = 'all' | 'shopping' | 'prep' | 'batch' | 'off';

const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

function formatShortGermanDate(iso: string): string {
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}.`;
}

function formatAgendaDateParts(iso: string): { weekday: string; dayMonth: string } {
  const dt = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return { weekday: '', dayMonth: iso };
  const weekday = new Intl.DateTimeFormat('de-DE', { weekday: 'short', timeZone: 'UTC' })
    .format(dt)
    .replace(/\.$/, '');
  const dayMonth = new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  }).format(dt);
  return { weekday, dayMonth };
}

function formatLongGermanDate(iso: string): string {
  const dt = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat('de-DE', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

function makeDefaultEntry(dateIso: string, defaultServings: number): CalendarDayEntry {
  return {
    dateIso,
    dayMode: 'normal',
    servings: Math.max(1, defaultServings || 1),
    servingsMode: 'cook_fresh_for_n',
    skipStorageConsumption: false,
    plannedTitle: '',
    componentId: undefined,
    freshBase: '',
    cookTime: '',
    hasShopping: false,
    shoppingStore: '',
    shoppingTime: '17:00',
    needsThawReminder: true,
    note: '',
  };
}

function areDayEntriesEqual(a: CalendarDayEntry, b: CalendarDayEntry): boolean {
  return (
    a.dayMode === b.dayMode &&
    a.servings === b.servings &&
    a.servingsMode === b.servingsMode &&
    a.skipStorageConsumption === b.skipStorageConsumption &&
    (a.plannedTitle ?? '') === (b.plannedTitle ?? '') &&
    (a.componentId ?? '') === (b.componentId ?? '') &&
    (a.freshBase ?? '') === (b.freshBase ?? '') &&
    (a.cookTime ?? '') === (b.cookTime ?? '') &&
    Boolean(a.hasShopping) === Boolean(b.hasShopping) &&
    (a.shoppingStore ?? '') === (b.shoppingStore ?? '') &&
    (a.shoppingTime ?? '17:00') === (b.shoppingTime ?? '17:00') &&
    Boolean(a.needsThawReminder ?? true) === Boolean(b.needsThawReminder ?? true) &&
    (a.note ?? '') === (b.note ?? '') &&
    (a.dayScheduleType ?? '') === (b.dayScheduleType ?? '') &&
    JSON.stringify(a.disabledSlotIds ?? []) === JSON.stringify(b.disabledSlotIds ?? []) &&
    JSON.stringify(a.mealSlots ?? []) === JSON.stringify(b.mealSlots ?? [])
  );
}

export const CalendarTab: React.FC<CalendarTabProps> = memo(({
  todayIso,
  selectedDateIso,
  onSelectDateIso,
  serverMode,
  calendarDays,
  cookedComponents,
  mealPlan,
  inventory = [],
  unitSystem = 'metric',
  offers,
  preferences,
  monthlyCookingRemaining,
  onSaveDay,
  onDeleteDay,
  onCreateComponent,
  onUpdateComponent,
  onDeleteComponent,
  onAddOfferToShopping,
  onLoadFeedToken,
  onRotateFeedToken,
  initialOpenSync = false,
  initialSyncScope = 'all',
  onOpenLinkedDevices,
}) => {
  const containers = preferences.containers?.length ? preferences.containers : DEFAULT_CONTAINERS;
  const storageProfile = preferences.storageProfile ?? DEFAULT_STORAGE_PROFILE;
  const stockUpStrategy = preferences.stockUpStrategy ?? DEFAULT_STOCK_UP_STRATEGY;
  const defaultServings = Math.max(1, preferences.servings || 1);

  const [activeSubTab, setActiveSubTab] = useState<CalendarSubTab>('calendar');
  const [viewMode, setViewMode] = useState<'agenda' | 'grid'>('agenda');
  const [weeksToShow, setWeeksToShow] = useState<2 | 4>(2);
  const [calendarFilter, setCalendarFilter] = useState<CalendarFilterKey>('all');
  const [agendaStartIso, setAgendaStartIso] = useState(() => selectedDateIso ?? todayIso);
  const [anchorMonday, setAnchorMonday] = useState(() => startOfWeekIso(selectedDateIso ?? todayIso));
  const [localSelectedDate, setLocalSelectedDate] = useState(selectedDateIso ?? todayIso);
  const selectedDate = selectedDateIso ?? localSelectedDate;
  const setSelectedDate = (iso: string) => {
    setLocalSelectedDate(iso);
    onSelectDateIso?.(iso);
  };
  useEffect(() => {
    if (!selectedDateIso) return;
    setLocalSelectedDate(selectedDateIso);
    setAgendaStartIso((prev) => {
      const span = weeksToShow === 4 ? 14 : 7;
      const end = addDaysIso(prev, span - 1);
      if (selectedDateIso < prev || selectedDateIso > end) {
        return selectedDateIso;
      }
      return prev;
    });
    setAnchorMonday((prev) => {
      const end = addDaysIso(prev, weeksToShow * 7 - 1);
      if (selectedDateIso < prev || selectedDateIso > end) {
        return startOfWeekIso(selectedDateIso);
      }
      return prev;
    });
  }, [selectedDateIso, weeksToShow]);
  const [savingDay, setSavingDay] = useState(false);
  const [savedToastDate, setSavedToastDate] = useState<string | null>(null);
  const [showAdvancedFields, setShowAdvancedFields] = useState(false);

  const [showNewBatch, setShowNewBatch] = useState(false);
  const [batchName, setBatchName] = useState('');
  const [batchKind, setBatchKind] = useState<ComponentKind>('sauce');
  const [batchPortions, setBatchPortions] = useState(4);
  const [batchMlPerPortion, setBatchMlPerPortion] = useState(COMPONENT_KIND_DEFAULTS.sauce.volumePerPortionMl);
  const [batchContainerId, setBatchContainerId] = useState(containers[0]?.id ?? 'tupper-500');
  const [batchStorage, setBatchStorage] = useState<ComponentStorage>('fridge');
  const [batchNotes, setBatchNotes] = useState('');

  const [showBudgetHint, setShowBudgetHint] = useState(false);
  const [syncOpen, setSyncOpen] = useState(initialOpenSync);
  const detectedDevice = useMemo(() => detectCalendarDeviceTarget(), []);
  const [deviceTarget, setDeviceTarget] = useState<CalendarDeviceTarget>(
    () => detectCalendarDeviceTarget().target
  );
  const [syncScope, setSyncScope] = useState<CalendarSyncScope>(initialSyncScope);
  const [includeAlarms, setIncludeAlarms] = useState(true);
  const [includeExpiryInFeed, setIncludeExpiryInFeed] = useState(true);
  const [includeCookAlarms, setIncludeCookAlarms] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [feedPath, setFeedPath] = useState<string | null>(null);
  const [feedBusy, setFeedBusy] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [addedOfferId, setAddedOfferId] = useState<string | null>(null);
  const [inspectSlot, setInspectSlot] = useState<PlannedMealSlot | null>(null);

  const dayMap = useMemo(() => new Map(calendarDays.map((d) => [d.dateIso, d])), [calendarDays]);
  const planMap = useMemo(() => new Map((mealPlan?.days ?? []).map((d) => [d.dateIso, d])), [mealPlan]);
  const tripByDate = useMemo(
    () => new Map((mealPlan?.shoppingTrips ?? []).map((trip, index) => [trip.dateIso, { trip, index }])),
    [mealPlan]
  );
  const activeComponents = useMemo(
    () => cookedComponents.filter((c) => c.portionsRemaining > 0),
    [cookedComponents]
  );
  const compMap = useMemo(() => new Map(activeComponents.map((c) => [c.id, c])), [activeComponents]);

  const savedEntryForSelected = useMemo(() => {
    const existing = dayMap.get(selectedDate);
    return existing
      ? { ...makeDefaultEntry(selectedDate, defaultServings), ...existing }
      : makeDefaultEntry(selectedDate, defaultServings);
  }, [dayMap, selectedDate, defaultServings]);

  const [draft, setDraft] = useState<CalendarDayEntry>(() => savedEntryForSelected);

  useEffect(() => {
    setDraft(savedEntryForSelected);
    const hasCustomAdvanced = Boolean(
      savedEntryForSelected.componentId ||
        savedEntryForSelected.freshBase ||
        savedEntryForSelected.plannedTitle ||
        savedEntryForSelected.cookTime ||
        savedEntryForSelected.note ||
        savedEntryForSelected.dayMode === 'batch' ||
        savedEntryForSelected.dayMode === 'quick_reheat'
    );
    setShowAdvancedFields(hasCustomAdvanced);
  }, [savedEntryForSelected]);

  const isDraftDirty = useMemo(
    () => !areDayEntriesEqual(draft, savedEntryForSelected),
    [draft, savedEntryForSelected]
  );

  const usage = useMemo(
    () => summarizeContainerUsage(containers, activeComponents, storageProfile),
    [containers, activeComponents, storageProfile]
  );

  const visibleDates = useMemo(() => {
    if (viewMode === 'agenda') {
      const total = weeksToShow === 4 ? 14 : 7;
      return Array.from({ length: total }, (_, idx) => addDaysIso(agendaStartIso, idx));
    }
    const total = weeksToShow * 7;
    return Array.from({ length: total }, (_, idx) => addDaysIso(anchorMonday, idx));
  }, [viewMode, agendaStartIso, anchorMonday, weeksToShow]);
  const gridDates = visibleDates;

  const { dryDeals, freshSteals } = useMemo(
    () => triageStockUpOffers(offers, preferences.selectedStores, storageProfile, stockUpStrategy),
    [offers, preferences.selectedStores, storageProfile, stockUpStrategy]
  );

  const actionTimeline = useMemo(
    () =>
      collectCalendarActionTimeline({
        dates: visibleDates,
        calendarDays,
        mealPlan,
        cookedComponents: activeComponents,
        inventory,
        workSchedule: preferences.workSchedule,
        todayIso,
      }),
    [visibleDates, calendarDays, mealPlan, activeComponents, inventory, preferences.workSchedule, todayIso]
  );

  const jumpToDate = (iso: string) => {
    setSelectedDate(iso);
    if (viewMode === 'agenda') {
      const span = weeksToShow === 4 ? 14 : 7;
      const agendaEnd = addDaysIso(agendaStartIso, span - 1);
      if (iso < agendaStartIso || iso > agendaEnd) {
        setAgendaStartIso(iso);
      }
    } else {
      const gridEnd = addDaysIso(anchorMonday, weeksToShow * 7 - 1);
      if (iso < anchorMonday || iso > gridEnd) {
        setAnchorMonday(startOfWeekIso(iso));
      }
    }
  };

  const gridStats = useMemo(() => {
    let activeCookDays = 0;
    let pausedDays = 0;
    let shoppingDayCount = 0;
    let plannedTripItems = 0;
    let batchDayCount = 0;

    for (const iso of gridDates) {
      const entry = dayMap.get(iso);
      const isOff = Boolean(entry?.skipStorageConsumption);
      if (isOff) pausedDays += 1;
      else activeCookDays += 1;

      const tripMeta = tripByDate.get(iso);
      if (tripMeta || entry?.hasShopping || entry?.dayMode === 'shopping') {
        shoppingDayCount += 1;
        if (tripMeta) plannedTripItems += tripMeta.trip.itemKeys.length;
      }
      const plan = planMap.get(iso);
      const hasBatchSlot = (plan?.slots ?? []).some((s) => s.isBatchLeftover);
      if (entry?.dayMode === 'batch' || entry?.componentId || hasBatchSlot) {
        batchDayCount += 1;
      }
    }
    return { activeCookDays, pausedDays, shoppingDayCount, plannedTripItems, batchDayCount };
  }, [gridDates, dayMap, tripByDate, planMap]);

  const selectedBatchBox = containers.find((c) => c.id === batchContainerId) ?? containers[0];
  const batchCalc = useMemo(
    () => calculateRequiredContainers(batchPortions, batchMlPerPortion, selectedBatchBox?.volumeMl ?? 500, batchStorage),
    [batchPortions, batchMlPerPortion, selectedBatchBox, batchStorage]
  );

  const linkedComp = draft.componentId ? compMap.get(draft.componentId) : undefined;
  const reserveEur =
    stockUpStrategy.mode === 'off'
      ? 0
      : Math.max(0, Math.round(monthlyCookingRemaining * (stockUpStrategy.monthlyReservePercent / 100) * 100) / 100);

  const handleModePick = (mode: CalendarDayMode) => {
    const meta = getDayModeMeta(mode);
    setDraft((prev) => ({
      ...prev,
      dayMode: mode,
      skipStorageConsumption: meta.defaultSkipStorage,
      hasShopping: mode === 'shopping' ? true : prev.hasShopping,
      servings: mode === 'guests' && prev.servings < 2 ? 2 : mode === 'batch' && prev.servings < 4 ? 4 : prev.servings,
    }));
    if (mode === 'batch' || mode === 'quick_reheat') {
      setShowAdvancedFields(true);
    }
  };

  const handleSaveCurrentDay = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDay(true);
    try {
      await onSaveDay({
        ...draft,
        dateIso: selectedDate,
        componentId: draft.skipStorageConsumption ? undefined : draft.componentId || undefined,
      });
      setSavedToastDate(selectedDate);
      window.setTimeout(() => setSavedToastDate((cur) => (cur === selectedDate ? null : cur)), 2200);
    } finally {
      setSavingDay(false);
    }
  };

  const stepSelectedDate = (deltaDays: number) => {
    const nextIso = addDaysIso(selectedDate, deltaDays);
    setSelectedDate(nextIso);
    if (viewMode === 'agenda') {
      const span = weeksToShow === 4 ? 14 : 7;
      const agendaEnd = addDaysIso(agendaStartIso, span - 1);
      if (nextIso < agendaStartIso || nextIso > agendaEnd) {
        setAgendaStartIso(nextIso);
      }
    } else {
      const gridEnd = addDaysIso(anchorMonday, weeksToShow * 7 - 1);
      if (nextIso < anchorMonday || nextIso > gridEnd) {
        setAnchorMonday(startOfWeekIso(nextIso));
      }
    }
  };

  const handleKindChange = (kind: ComponentKind) => {
    setBatchKind(kind);
    setBatchMlPerPortion(COMPONENT_KIND_DEFAULTS[kind].volumePerPortionMl);
  };

  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchName.trim()) return;
    const defaults = COMPONENT_KIND_DEFAULTS[batchKind];
    const lifeDays = batchStorage === 'freezer' ? defaults.freezerDays : defaults.fridgeDays;
    await onCreateComponent({
      name: batchName.trim(),
      kind: batchKind,
      portionsTotal: batchPortions,
      portionsRemaining: batchPortions,
      volumePerPortionMl: batchMlPerPortion,
      containerId: selectedBatchBox?.id,
      containerVolumeMl: selectedBatchBox?.volumeMl ?? 500,
      containerCount: batchCalc.boxesNeeded,
      storage: batchStorage,
      cookedAt: todayIso,
      expiresAt: addDaysIso(todayIso, lifeDays),
      suggestedBases: defaults.bases,
      notes: batchNotes.trim() || undefined,
    });
    setBatchName('');
    setBatchNotes('');
    setShowNewBatch(false);
  };

  const handleConsumePortion = (comp: CookedComponent) => {
    const nextPortions = Math.max(0, comp.portionsRemaining - 1);
    const nextBoxes = calculateRequiredContainers(
      nextPortions,
      comp.volumePerPortionMl,
      comp.containerVolumeMl,
      comp.storage
    ).boxesNeeded;
    void onUpdateComponent(comp.id, { portionsRemaining: nextPortions, containerCount: nextBoxes });
  };

  const handleToggleStorage = (comp: CookedComponent) => {
    const nextStorage: ComponentStorage = comp.storage === 'freezer' ? 'fridge' : 'freezer';
    const defaults = COMPONENT_KIND_DEFAULTS[comp.kind] ?? COMPONENT_KIND_DEFAULTS.other;
    const nextBoxes = calculateRequiredContainers(
      comp.portionsRemaining,
      comp.volumePerPortionMl,
      comp.containerVolumeMl,
      nextStorage
    ).boxesNeeded;
    void onUpdateComponent(comp.id, {
      storage: nextStorage,
      containerCount: nextBoxes,
      expiresAt: addDaysIso(todayIso, nextStorage === 'freezer' ? defaults.freezerDays : Math.min(3, defaults.fridgeDays)),
    });
  };

  const upcomingEvents = useMemo(
    () =>
      buildUpcomingCalendarEvents(
        calendarDays,
        activeComponents,
        mealPlan,
        todayIso,
        syncScope,
        12,
        inventory,
        includeExpiryInFeed
      ),
    [calendarDays, activeComponents, mealPlan, todayIso, syncScope, inventory, includeExpiryInFeed]
  );

  const icsOptions = useMemo(
    () => ({
      includeAlarms,
      includeExpiry: includeExpiryInFeed,
      includeCookAlarms,
      inventoryItems: inventory,
      todayIso,
    }),
    [includeAlarms, includeExpiryInFeed, includeCookAlarms, inventory, todayIso]
  );

  const handleDownloadIcs = () => {
    const content = buildScopedIcsContent(calendarDays, activeComponents, mealPlan, syncScope, icsOptions);
    const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sparkueche-${syncScope}.ics`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setShareFeedback('Kalenderdatei (.ics) heruntergeladen — einfach antippen zum Übernehmen.');
  };

  const handleShareOrOpenIcs = async () => {
    setShareFeedback(null);
    const content = buildScopedIcsContent(calendarDays, activeComponents, mealPlan, syncScope, icsOptions);
    const file = new File([content], `sparkueche-${syncScope}.ics`, { type: 'text/calendar' });
    const nav = navigator as Navigator & {
      canShare?: (data: ShareData) => boolean;
    };
    if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare({ files: [file] }))) {
      try {
        await nav.share({
          title: 'SparKüche Küchenkalender',
          text: 'Koch-, Einkaufs- und Auftautermine in den Geräte-Kalender übernehmen.',
          files: [file],
        });
        setShareFeedback('An Geräte-Kalender übergeben.');
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    handleDownloadIcs();
  };

  const openSyncModal = async () => {
    setSyncOpen(true);
    setFeedError(null);
    setShareFeedback(null);
    if (serverMode && onLoadFeedToken && !feedPath) {
      setFeedBusy(true);
      try {
        const res = await onLoadFeedToken();
        setFeedPath(res.path);
      } catch (err) {
        setFeedError(err instanceof Error ? err.message : 'Kalender-Link konnte nicht geladen werden.');
      } finally {
        setFeedBusy(false);
      }
    }
  };

  const handleRotateToken = async () => {
    if (!onRotateFeedToken || feedBusy) return;
    setFeedBusy(true);
    setFeedError(null);
    try {
      const res = await onRotateFeedToken();
      setFeedPath(res.path);
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : 'Neuer Link konnte nicht erzeugt werden.');
    } finally {
      setFeedBusy(false);
    }
  };

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const isLanServer = isLocalLanOrigin(currentOrigin);
  const fullFeedUrl = currentOrigin
    ? buildCalendarFeedUrl(currentOrigin, feedPath ?? '', syncScope, {
        includeAlarms,
        includeExpiry: includeExpiryInFeed,
        includeCookAlarms,
      })
    : '';
  const webcalUrl = fullFeedUrl ? fullFeedUrl.replace(/^https?:\/\//i, 'webcal://') : '';
  const qrTargetUrl =
    serverMode && (webcalUrl || fullFeedUrl)
      ? deviceTarget === 'ios' && webcalUrl
        ? webcalUrl
        : fullFeedUrl
      : currentOrigin
        ? buildCalendarHandoffUrl(currentOrigin, syncScope)
        : '';

  const copyText = async (key: string, text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
    } catch {
      setFeedError('Kopieren nicht möglich — bitte Link manuell markieren.');
    }
  };

  const freezerNearFull = usage.freezerMax > 0 && usage.freezerUsed >= usage.freezerMax;
  const hasExistingOverride = dayMap.has(selectedDate);
  const selectedPlanDay = planMap.get(selectedDate);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#F5EFF3]">Küchenkalender</h1>
          <p className="mt-0.5 text-xs text-[#A896A3]">
            Kochtage, Einkaufstouren, Vorkochen und Abwesenheiten auf einen Blick steuern.
          </p>
        </div>

        <button
          type="button"
          onClick={openSyncModal}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#C94B82] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#B63E73] transition-colors"
        >
          <CalendarDays className="h-3.5 w-3.5" />
          Kalender synchronisieren
        </button>
      </div>

      {/* Flat 3-column Hairline Operational KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#F5EFF3]/10 border-y border-[#F5EFF3]/10 bg-[#18121B]">
        <div className="px-4 py-2.5 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-[#A896A3]">
              Kochtage ({visibleDates.length} T.)
            </p>
            <p className="mt-0.5 text-sm font-semibold text-[#F5EFF3] tabular-nums">
              {gridStats.activeCookDays} aktiv
              {gridStats.pausedDays > 0 && (
                <span className="ml-1.5 text-xs font-normal text-[#A896A3]">· {gridStats.pausedDays} Pause</span>
              )}
            </p>
          </div>
          <span className="text-xs text-[#CFC1CB] tabular-nums">
            Standard {defaultServings} P.
          </span>
        </div>

        <div className="px-4 py-2.5 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-[#A896A3]">Geplante Einkäufe</p>
            <p className="mt-0.5 text-sm font-semibold text-[#90C2F0] tabular-nums">
              {gridStats.shoppingDayCount} {gridStats.shoppingDayCount === 1 ? 'Tour' : 'Touren'}
              {gridStats.plannedTripItems > 0 && (
                <span className="ml-1.5 text-xs font-normal text-[#CFC1CB]">· {gridStats.plannedTripItems} Artikel</span>
              )}
            </p>
          </div>
          {mealPlan?.shoppingTrips && mealPlan.shoppingTrips.length > 0 && (
            <span className="text-xs text-[#6EC494] tabular-nums">
              {formatEur(mealPlan.shoppingTrips.reduce((s, t) => s + (t.estimatedEur || 0), 0))}
            </span>
          )}
        </div>

        <div className="px-4 py-2.5 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-[#A896A3]">Vorkochen &amp; Dosen</p>
            <p className="mt-0.5 text-sm font-semibold text-[#F5EFF3] tabular-nums">
              {usage.totalUsed}/{usage.totalOwned} belegt
              <span className={`ml-1.5 text-xs font-normal ${freezerNearFull ? 'text-[#E66A6A]' : 'text-[#A896A3]'}`}>
                · TK {usage.freezerUsed}/{usage.freezerMax}
              </span>
            </p>
          </div>
          {actionTimeline.upcomingActions.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setActiveSubTab('calendar');
                setCalendarFilter('prep');
              }}
              className={`rounded-md px-2 py-1 text-[11px] font-semibold tabular-nums transition-colors hover:brightness-110 ${SEMANTIC_CATEGORIES.warning.badgeClass}`}
            >
              {actionTimeline.upcomingActions.length}× TK / Prep
            </button>
          )}
        </div>
      </div>

      {/* Unified Preparation & Defrosting Reminders Banner */}
      {actionTimeline.upcomingActions.length > 0 && (
        <div className="divide-y divide-[#E4B45C]/15 rounded-xl border border-[#E4B45C]/30 bg-[#1D1620]">
          <div className="flex items-center justify-between gap-2 px-4 py-2 bg-[#E4B45C]/[0.06]">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#F0CE86]">
              <Snowflake className="h-3.5 w-3.5 text-[#E4B45C]" />
              Vorbereitung &amp; Auftauen ({actionTimeline.upcomingActions.length})
            </span>
            <span className="text-[11px] text-[#CFC1CB]">
              Rechtzeitig am Vorabend erledigen
            </span>
          </div>
          {actionTimeline.upcomingActions.map((act: CalendarPrepAction) => {
            const isActionToday = act.actionDateIso <= todayIso;
            const isThaw = act.kind === 'thaw_component' || act.kind === 'thaw_ingredient';
            return (
              <div
                key={act.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs"
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  {isThaw ? (
                    <Snowflake className="h-4 w-4 mt-0.5 shrink-0 text-[#E4B45C]" />
                  ) : (
                    <Moon className="h-4 w-4 mt-0.5 shrink-0 text-[#E4B45C]" />
                  )}
                  <div className="min-w-0">
                    <p className="leading-snug">
                      <span className={`inline-flex items-center rounded px-1.5 py-0.5 mr-1.5 text-[10px] font-semibold ${SEMANTIC_CATEGORIES.warning.badgeClass}`}>
                        {act.badgeLabel}
                      </span>
                      <strong className="font-semibold text-[#F0CE86]">
                        {isActionToday
                          ? `Heute (${act.actionTime}):`
                          : `Am ${formatShortGermanDate(act.actionDateIso)} (${act.actionTime}):`}
                      </strong>{' '}
                      <span className="text-[#F5EFF3] font-medium">{act.title}</span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#A896A3]">
                      {act.detail} · für <span className="text-[#CFC1CB]">{formatLongGermanDate(act.eatOnIso)}</span>
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {act.component && (
                    <button
                      type="button"
                      onClick={() => handleToggleStorage(act.component!)}
                      className="rounded-lg border border-[#6EC494]/40 bg-[#6EC494]/10 px-2.5 py-1 text-[11px] font-medium text-[#6EC494] hover:bg-[#6EC494]/20 transition-colors"
                    >
                      In Kühlschrank gelegt
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => jumpToDate(act.actionDateIso)}
                    className="rounded-lg border border-[#E4B45C]/35 px-2.5 py-1 text-[11px] font-medium text-[#F0CE86] hover:bg-[#E4B45C]/10 transition-colors"
                  >
                    Zum Tag
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* SubTab Bar */}
      <SubTabBar<CalendarSubTab>
        ariaLabel="Kalender Unterbereiche"
        active={activeSubTab}
        onChange={setActiveSubTab}
        items={[
          {
            key: 'calendar',
            label: 'Kalender & Tagesplanung',
            icon: <CalendarDays className="w-3.5 h-3.5" />,
            badge: calendarDays.length || undefined,
          },
          {
            key: 'components',
            label: 'Vorkochen & Dosen',
            icon: <Box className="w-3.5 h-3.5" />,
            badge: activeComponents.length || undefined,
          },
          {
            key: 'stockup',
            label: 'Vorrats-Deals',
            icon: <Tag className="w-3.5 h-3.5" />,
            badge: dryDeals.length + freshSteals.length || undefined,
          },
        ]}
      />

      {activeSubTab === 'calendar' && (() => {
        const spanDays = viewMode === 'agenda' ? (weeksToShow === 4 ? 14 : 7) : weeksToShow * 7;
        const selectedSavedEntry = dayMap.get(selectedDate);
        const resolvedSelected = resolveCalendarDaySlots({
          dateIso: selectedDate,
          entry: draft,
          planDay: selectedPlanDay,
          workSchedule: preferences.workSchedule,
        });
        const selectedPlanSlots = resolvedSelected.activeSlots;
        const selectedActionsToday = actionTimeline.actionsByActionDate.get(selectedDate) ?? [];
        const selectedActionsForEat = actionTimeline.actionsByEatDate.get(selectedDate) ?? [];
        const selectedTripMeta = tripByDate.get(selectedDate);
        const primaryDayModes: CalendarDayMode[] = ['normal', 'batch', 'quick_reheat', 'away'];
        const extraDayModes = CALENDAR_DAY_MODES.filter((m) => !primaryDayModes.includes(m.mode));
        const activeModeIsExtra = extraDayModes.some((m) => m.mode === draft.dayMode);
        const slotShortLabel = (slot: PlannedMealSlot) => {
          if (slot.slotType === 'breakfast') return 'Frühstück';
          if (slot.slotType === 'lunch') return 'Mittag';
          if (slot.slotType === 'dinner') return 'Abend';
          if (slot.slotType === 'snack') return 'Snack';
          return slot.label;
        };

        const inspectorPanel = (
          <section className={`rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-4 ${viewMode === 'agenda' ? 'lg:sticky lg:top-4' : ''}`}>
            <form onSubmit={handleSaveCurrentDay} className="space-y-4">
              {/* Inspector Header */}
              <div className="flex items-start justify-between gap-2 border-b border-[#F5EFF3]/10 pb-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => stepSelectedDate(-1)}
                      aria-label="Vorheriger Tag"
                      className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg border border-[#F5EFF3]/10 bg-[#161119] text-[#CFC1CB] hover:text-[#F5EFF3]"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <h2 className="text-sm font-semibold text-[#F5EFF3] truncate">
                      {formatLongGermanDate(selectedDate)}
                    </h2>
                    <button
                      type="button"
                      onClick={() => stepSelectedDate(1)}
                      aria-label="Nächster Tag"
                      className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg border border-[#F5EFF3]/10 bg-[#161119] text-[#CFC1CB] hover:text-[#F5EFF3]"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                    {selectedDate === todayIso && (
                      <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-[#C94B82]/20 text-[#DE6B9C] shrink-0">
                        Heute
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-[#A896A3]">
                    {draft.skipStorageConsumption
                      ? 'Kein Kochen · Vorräte bleiben unangetastet'
                      : `${getDayModeMeta(draft.dayMode).label} · ${draft.servings} ${draft.servings === 1 ? 'Portion' : 'Portionen'}${selectedPlanSlots.length > 0 ? ` · ${selectedPlanSlots.length} ${selectedPlanSlots.length === 1 ? 'Mahlzeit' : 'Mahlzeiten'}` : ''}`}
                  </p>
                </div>

                {hasExistingOverride && (
                  <button
                    type="button"
                    onClick={() => void onDeleteDay(selectedDate)}
                    className="min-h-[34px] rounded-lg border border-[#F5EFF3]/10 px-2.5 text-[11px] text-[#A896A3] hover:border-[#E66A6A]/40 hover:text-[#E66A6A] shrink-0"
                  >
                    Zurücksetzen
                  </button>
                )}
              </div>

              {savedToastDate === selectedDate && !isDraftDirty && (
                <p role="status" className="text-xs text-[#6EC494] flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5" />
                  Tagesplanung gespeichert.
                </p>
              )}

              {/* What to prepare/defrost ON THIS DAY (for tomorrow) */}
              {selectedActionsToday.length > 0 && (
                <div className="rounded-lg border border-[#E4B45C]/30 bg-[#E4B45C]/[0.06] p-3 space-y-2">
                  <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#F0CE86]">
                    <Snowflake className="h-3.5 w-3.5 text-[#E4B45C]" />
                    An diesem Tag vorbereiten / auftauen
                  </p>
                  <div className="space-y-2">
                    {selectedActionsToday.map((act) => {
                      const isBatch = act.kind === 'batch_cook';
                      const isThaw = act.kind === 'thaw_component' || act.kind === 'thaw_ingredient';
                      return (
                        <div
                          key={`insp-act-${act.id}`}
                          className={`rounded-md border px-2.5 py-2 text-[11px] space-y-1 ${
                            isBatch
                              ? 'border-[#6EC494]/30 bg-[#6EC494]/[0.07]'
                              : 'border-[#E4B45C]/25 bg-[#161119]/65'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <span className={`inline-flex items-center gap-1 font-semibold ${isBatch ? 'text-[#6EC494]' : 'text-[#F0CE86]'}`}>
                                {isBatch ? (
                                  <Flame className="h-3 w-3 shrink-0" />
                                ) : isThaw ? (
                                  <Snowflake className="h-3 w-3 shrink-0" />
                                ) : (
                                  <Moon className="h-3 w-3 shrink-0" />
                                )}
                                {act.badgeLabel} · {act.actionTime}
                              </span>
                              <p className="text-xs font-medium text-[#F5EFF3] mt-0.5 leading-snug">
                                {act.title}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => jumpToDate(act.eatOnIso)}
                              className="shrink-0 rounded border border-[#F5EFF3]/15 px-2 py-0.5 text-[10px] font-medium text-[#CFC1CB] hover:text-white hover:border-[#F5EFF3]/30"
                            >
                              → {formatShortGermanDate(act.eatOnIso)}
                            </button>
                          </div>
                          <p className="text-[#A896A3] leading-snug">{act.detail}</p>
                          {act.component && (
                            <button
                              type="button"
                              onClick={() => handleToggleStorage(act.component!)}
                              className="mt-1 rounded border border-[#6EC494]/40 bg-[#6EC494]/10 px-2 py-0.5 text-[10px] font-medium text-[#6EC494] hover:bg-[#6EC494]/20"
                            >
                              In Kühlschrank gelegt
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Legacy conflict / hidden meal slots warning */}
              {!draft.skipStorageConsumption && (resolvedSelected.hasPlanSlotConflict || resolvedSelected.hiddenSlots.length > 0) && (
                <div className="rounded-lg border border-[#E4B45C]/30 bg-[#E4B45C]/[0.06] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#F0CE86] leading-snug">
                    {resolvedSelected.hasPlanSlotConflict && resolvedSelected.hiddenSlots.length === 0
                      ? 'Veraltete Essenszeit-Sperre erkannt — alle Plan-Gerichte werden angezeigt.'
                      : `${resolvedSelected.hiddenSlots.length} Essenszeit(en) ausgeblendet.`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDraft((p) => ({ ...p, disabledSlotIds: [] }))}
                    className="rounded border border-[#E4B45C]/40 px-2 py-0.5 font-semibold text-[#F0CE86] hover:bg-[#E4B45C]/15"
                  >
                    Alle zeigen
                  </button>
                </div>
              )}

              {/* Reading First: ALL meals planned for this day */}
              {!draft.skipStorageConsumption && (selectedPlanSlots.length > 0 || linkedComp || selectedPlanDay?.mealTitle || selectedTripMeta) && (
                <div className="space-y-2.5">
                  {selectedPlanSlots.length > 0 ? (
                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#A896A3]">
                        Mahlzeiten ({selectedPlanSlots.length})
                      </p>
                      <div className="space-y-2">
                        {selectedPlanSlots.map((slot) => {
                          const slotEatActions = selectedActionsForEat.filter(
                            (a) => a.slotId === slot.id && a.kind !== 'batch_cook'
                          );
                          const isBatchEat = Boolean(slot.isBatchLeftover);
                          const hasBuy = (slot.buyItems?.length ?? 0) > 0;
                          const slotCost = Number(slot.estimatedCostEur ?? 0);
                          return (
                            <div
                              key={slot.id}
                              className={`rounded-lg border border-[#F5EFF3]/10 bg-[#161119] p-3 border-l-2 space-y-2 ${
                                isBatchEat
                                  ? 'border-l-[#6EC494]'
                                  : slotEatActions.length > 0
                                    ? 'border-l-[#E4B45C]'
                                    : 'border-l-[#DE6B9C]'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                  <MealSlotIconBadge iconKey={slot.iconKey} size="sm" />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] tabular-nums">
                                      <span className="font-semibold text-[#DE6B9C]">
                                        {slotShortLabel(slot)} · {slot.time}
                                      </span>
                                      {slot.prepTime ? (
                                        <span className="text-[#A896A3]">· {slot.prepTime}</span>
                                      ) : null}
                                      {isBatchEat && (
                                        <span className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0 text-[10px] font-semibold ${SEMANTIC_CATEGORIES.pantry.badgeClass}`}>
                                          <Flame className="h-2.5 w-2.5" />
                                          Batch-Rest
                                        </span>
                                      )}
                                      {slotEatActions.map((ea) => (
                                        <span
                                          key={`tag-${ea.id}`}
                                          className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0 text-[10px] font-semibold ${SEMANTIC_CATEGORIES.warning.badgeClass}`}
                                        >
                                          {ea.kind === 'overnight_prep' ? (
                                            <Moon className="h-2.5 w-2.5" />
                                          ) : (
                                            <Snowflake className="h-2.5 w-2.5" />
                                          )}
                                          {ea.badgeLabel}
                                        </span>
                                      ))}
                                    </div>
                                    <p className="text-xs font-semibold text-[#F5EFF3] leading-snug mt-0.5">
                                      {slot.title}
                                    </p>
                                  </div>
                                </div>

                                <span
                                  className={`text-[11px] font-semibold tabular-nums shrink-0 ${
                                    hasBuy || slotCost > 0 ? 'text-[#90C2F0]' : 'text-[#6EC494]'
                                  }`}
                                >
                                  {slotCost > 0 ? formatEur(slotCost) : 'Vorrat'}
                                </span>
                              </div>

                              {/* Inline Pantry (green) & Shopping (blue) breakdown */}
                              {(slot.usedFromPantry.length > 0 || slot.buyItems.length > 0) && (
                                <div className="space-y-1 text-[11px] leading-snug pl-9">
                                  {slot.usedFromPantry.length > 0 && (
                                    <p className="text-[#6EC494]">
                                      <span className="font-semibold">Vorrat:</span>{' '}
                                      <span className="text-[#CFC1CB]">
                                        {slot.usedFromPantry.slice(0, 4).join(', ')}
                                        {slot.usedFromPantry.length > 4 ? ` (+${slot.usedFromPantry.length - 4})` : ''}
                                      </span>
                                    </p>
                                  )}
                                  {slot.buyItems.length > 0 && (
                                    <p className="text-[#90C2F0]">
                                      <span className="font-semibold">Kaufen:</span>{' '}
                                      <span className="text-[#CFC1CB]">
                                        {slot.buyItems.slice(0, 4).join(', ')}
                                        {slot.buyItems.length > 4 ? ` (+${slot.buyItems.length - 4})` : ''}
                                      </span>
                                    </p>
                                  )}
                                </div>
                              )}

                              {/* Reminder link back to evening before */}
                              {slotEatActions.length > 0 && (
                                <div className="pl-9">
                                  {slotEatActions.map((ea) => (
                                    <button
                                      key={`prev-${ea.id}`}
                                      type="button"
                                      onClick={() => jumpToDate(ea.actionDateIso)}
                                      className="text-[11px] text-[#F0CE86] hover:underline text-left"
                                    >
                                      Vorbereitung am {formatShortGermanDate(ea.actionDateIso)} ({ea.actionTime}): {ea.badgeLabel}
                                    </button>
                                  ))}
                                </div>
                              )}

                              {/* Action row: Open full recipe detail modal + external source + optional remove */}
                              <div className="flex flex-wrap items-center justify-between gap-2 pl-9 pt-0.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setInspectSlot(slot)}
                                    className="inline-flex items-center gap-1 rounded-md border border-[#C94B82]/40 bg-[#C94B82]/12 px-2.5 py-1 text-[11px] font-medium text-[#F5EFF3] hover:bg-[#C94B82]/22 transition-colors"
                                  >
                                    <BookOpen className="h-3 w-3 text-[#DE6B9C]" />
                                    Rezept
                                  </button>
                                  {(() => {
                                    const safeSlotUrl = extractSafeHttpUrl(slot.sourceUrl);
                                    if (!safeSlotUrl || !isDirectRecipeUrl(safeSlotUrl)) return null;
                                    return (
                                      <a
                                        href={safeSlotUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-[11px] text-[#DE6B9C] hover:underline"
                                      >
                                        <ExternalLink className="h-3 w-3" />
                                        {slot.sourceTitle || 'Originalrezept'}
                                      </a>
                                    );
                                  })()}
                                </div>
                                {selectedSavedEntry?.mealSlots?.some((s) => s.id === slot.id) &&
                                  draft.mealSlots?.some((s) => s.id === slot.id) && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setDraft((p) => ({
                                          ...p,
                                          mealSlots: (p.mealSlots ?? []).filter((s) => s.id !== slot.id),
                                        }))
                                      }
                                      aria-label={`${slot.title} entfernen`}
                                      className="inline-flex items-center justify-center rounded p-1 text-[#A896A3] hover:text-[#E66A6A]"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : linkedComp ? (
                    <div className="rounded-lg border border-[#6EC494]/30 bg-[#6EC494]/[0.06] px-3 py-2.5 text-xs">
                      <p className="text-[11px] font-semibold text-[#6EC494]">Vorgekochte Charge</p>
                      <p className="font-medium text-[#F5EFF3] mt-0.5">
                        {linkedComp.name}
                        {draft.freshBase ? ` + ${draft.freshBase}` : ''}
                      </p>
                    </div>
                  ) : selectedPlanDay?.mealTitle ? (
                    <div className="border-y border-[#F5EFF3]/[0.08] py-2.5 text-xs">
                      <p className="font-medium text-[#F5EFF3]">{selectedPlanDay.mealTitle}</p>
                    </div>
                  ) : null}

                  {selectedTripMeta && (() => {
                    const { trip, index } = selectedTripMeta;
                    const tripItems = (mealPlan?.plannedShoppingList ?? []).filter(
                      (it) => it.plannedTripId === trip.id || it.plannedBuyDate === selectedDate
                    );
                    return (
                      <div className="rounded-lg border border-[#90C2F0]/30 bg-[#90C2F0]/[0.06] px-3 py-2.5 space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2 text-[#90C2F0] font-semibold">
                          <span className="inline-flex items-center gap-1.5">
                            <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
                            Einkauf {index + 1} · {trip.itemKeys.length} Art.
                          </span>
                          <span className="text-[#6EC494] tabular-nums">{formatEur(trip.estimatedEur)}</span>
                        </div>
                        <p className="text-[11px] text-[#CFC1CB] leading-snug">
                          {trip.stores.length > 0 ? `${trip.stores.join(', ')} · ` : ''}
                          {trip.reason}
                        </p>
                        {tripItems.length > 0 && (
                          <p className="text-[11px] text-[#A896A3] leading-snug">
                            {tripItems.slice(0, 6).map((it) => it.productLabel || it.name).join(', ')}
                            {tripItems.length > 6 ? ` (+${tripItems.length - 6})` : ''}
                          </p>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Compact Day Controls */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#F5EFF3]">Tag anpassen</span>
                  {isDraftDirty && (
                    <span className="text-[11px] font-medium text-[#E4B45C]">Ungespeichert</span>
                  )}
                </div>

                {/* Primary Day Modes + Select for Secondary */}
                <div className="space-y-2">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {primaryDayModes.map((mode) => {
                      const m = getDayModeMeta(mode);
                      const active = draft.dayMode === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => handleModePick(mode)}
                          className={`min-h-[40px] rounded-lg border px-2 text-center text-[11.5px] transition-colors ${
                            active
                              ? 'border-[#C94B82] bg-[#6D214F]/55 font-semibold text-[#FAF5F8]'
                              : 'border-[#F5EFF3]/10 bg-[#161119] text-[#CFC1CB] hover:border-[#F5EFF3]/22'
                          }`}
                        >
                          {m.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Weitere Tages-Typen"
                      value={activeModeIsExtra ? draft.dayMode : ''}
                      onChange={(e) => {
                        if (e.target.value) handleModePick(e.target.value as CalendarDayMode);
                      }}
                      className="flex-1 min-h-[38px] rounded-lg border border-[#F5EFF3]/10 bg-[#161119] px-2.5 text-xs text-[#CFC1CB]"
                    >
                      <option value="">Weitere Tages-Typen (Gäste, Einkauf, Auswärts …)</option>
                      {extraDayModes.map((m) => (
                        <option key={m.mode} value={m.mode}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="text-[11px] text-[#A896A3]">{getDayModeMeta(draft.dayMode).hint}</p>
                </div>

                {/* Rhythm, Servings & Meal Slot Toggles */}
                {!draft.skipStorageConsumption && (
                  <div className="space-y-3 border-t border-[#F5EFF3]/[0.08] pt-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block space-y-1 text-xs">
                        <span className="text-[#CFC1CB]">Zeit-Rhythmus</span>
                        <select
                          value={
                            draft.dayScheduleType ??
                            selectedPlanDay?.scheduleType ??
                            resolveDayScheduleType(selectedDate, preferences.workSchedule ?? DEFAULT_WORK_SCHEDULE)
                          }
                          onChange={(e) => setDraft((p) => ({ ...p, dayScheduleType: e.target.value as DayScheduleType }))}
                          className="w-full min-h-[38px] rounded-lg border border-[#F5EFF3]/10 bg-[#161119] px-2.5 text-xs text-[#F5EFF3]"
                        >
                          {(['workday', 'homeoffice', 'flexible_focus', 'free', 'shift_busy'] as DayScheduleType[]).map((st) => (
                            <option key={st} value={st}>
                              {DAY_SCHEDULE_LABELS[st].label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <div className="space-y-1 text-xs">
                        <span className="text-[#CFC1CB] block">Portionen</span>
                        <div className="flex items-center gap-1.5">
                          <div className="flex-1 inline-flex items-center justify-between rounded-lg border border-[#F5EFF3]/12 bg-[#161119] min-h-[38px] px-1">
                            <button
                              type="button"
                              aria-label="Eine Portion weniger"
                              onClick={() => setDraft((p) => ({ ...p, servings: Math.max(1, p.servings - 1) }))}
                              className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center text-[#CFC1CB] hover:text-white"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="text-xs font-semibold tabular-nums text-[#F5EFF3]">
                              {draft.servings} P.
                            </span>
                            <button
                              type="button"
                              aria-label="Eine Portion mehr"
                              onClick={() => setDraft((p) => ({ ...p, servings: Math.min(12, p.servings + 1) }))}
                              className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center text-[#CFC1CB] hover:text-white"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    {draft.servings > 1 && (
                      <div className="grid grid-cols-2 rounded-lg border border-[#F5EFF3]/10 bg-[#161119] p-0.5">
                        {(
                          [
                            ['cook_fresh_for_n', `Frisch für ${draft.servings} kochen`],
                            ['use_prepped_for_n', `${draft.servings} vorgekochte Port.`],
                          ] as Array<[ServingsMode, string]>
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setDraft((p) => ({ ...p, servingsMode: val }))}
                            className={`min-h-[36px] rounded-md px-2 text-[11px] font-medium ${
                              draft.servingsMode === val ? 'bg-[#6D214F] text-[#FAF5F8]' : 'text-[#A896A3]'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Meal slot toggles */}
                    {(() => {
                      const configuredSlots = (
                        preferences.mealSlots && preferences.mealSlots.length > 0
                          ? preferences.mealSlots
                          : DEFAULT_MEAL_SLOTS
                      ).filter((s) => s.enabled);
                      const effectiveDisabledIds = resolveDayDisabledSlotIds(
                        selectedDate,
                        preferences.workSchedule,
                        draft
                      );
                      const disabledSet = new Set(effectiveDisabledIds);
                      if (configuredSlots.length === 0) return null;
                      return (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-[#A896A3] mr-1">Essenszeiten:</span>
                          {configuredSlots.map((slotCfg) => {
                            const isActive = !disabledSet.has(slotCfg.id);
                            return (
                              <button
                                key={`cal-slot-toggle-${slotCfg.id}`}
                                type="button"
                                aria-pressed={isActive}
                                aria-label={`${selectedDate}: ${slotCfg.label} ${isActive ? 'aktiv' : 'ausgesetzt'}`}
                                onClick={() => {
                                  const nextDisabled = isActive
                                    ? Array.from(new Set([...effectiveDisabledIds, slotCfg.id]))
                                    : effectiveDisabledIds.filter((id) => id !== slotCfg.id);
                                  setDraft((p) => ({
                                    ...p,
                                    disabledSlotIds: nextDisabled,
                                    ...(isActive && p.mealSlots
                                      ? { mealSlots: p.mealSlots.filter((s) => s.slotId !== slotCfg.id) }
                                      : {}),
                                  }));
                                }}
                                className={`min-h-[34px] px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
                                  isActive
                                    ? 'border-[#6EC494]/50 bg-[#6EC494]/12 text-[#F5EFF3]'
                                    : 'border-[#F5EFF3]/10 bg-[#120F14] text-[#A896A3] line-through'
                                }`}
                              >
                                {isActive ? <Check className="h-3 w-3 text-[#6EC494]" /> : <Plus className="h-3 w-3" />}
                                <span>{slotCfg.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Shopping flag */}
                <div className="space-y-2 border-t border-[#F5EFF3]/[0.08] pt-3">
                  <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#F5EFF3]">
                    <input
                      type="checkbox"
                      checked={Boolean(draft.hasShopping)}
                      onChange={(e) => setDraft((p) => ({ ...p, hasShopping: e.target.checked }))}
                      className="h-4 w-4 accent-[#C94B82]"
                    />
                    Einkauf an diesem Tag vormerken
                  </label>
                  {draft.hasShopping && (
                    <div className="grid grid-cols-[1fr_124px] gap-2">
                      <select
                        value={draft.shoppingStore ?? ''}
                        onChange={(e) => setDraft((p) => ({ ...p, shoppingStore: e.target.value }))}
                        className="w-full min-h-[38px] rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2.5 text-xs text-[#F5EFF3]"
                      >
                        <option value="">Beliebiger Markt</option>
                        {preferences.selectedStores.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                      <input
                        type="time"
                        value={draft.shoppingTime ?? '17:00'}
                        onChange={(e) => setDraft((p) => ({ ...p, shoppingTime: e.target.value }))}
                        className="w-full min-h-[38px] rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                      />
                    </div>
                  )}
                </div>

                {/* Progressive Disclosure: Batch Charge, Custom Title, Time, Note */}
                <div className="border-t border-[#F5EFF3]/[0.08] pt-2.5 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setShowAdvancedFields((v) => !v)}
                    className="flex w-full min-h-[36px] items-center justify-between py-1 text-left text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3]"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <SlidersHorizontal className="h-3.5 w-3.5 text-[#A896A3]" />
                      Vorkochen, eigener Titel &amp; Notiz
                    </span>
                    <ChevronDown className={`h-3.5 w-3.5 text-[#A896A3] transition-transform ${showAdvancedFields ? 'rotate-180' : ''}`} />
                  </button>

                  {showAdvancedFields && (
                    <div className="space-y-3 pt-1">
                      {!draft.skipStorageConsumption && (
                        <>
                          <label className="block space-y-1 text-xs">
                            <span className="text-[#A896A3]">Vorgekochte Charge aufwärmen (optional)</span>
                            <select
                              value={draft.componentId ?? ''}
                              onChange={(e) => {
                                const nextId = e.target.value || undefined;
                                const picked = nextId ? compMap.get(nextId) : undefined;
                                setDraft((p) => ({
                                  ...p,
                                  componentId: nextId,
                                  freshBase: p.freshBase || picked?.suggestedBases[0] || '',
                                  needsThawReminder: picked ? picked.storage === 'freezer' : false,
                                }));
                              }}
                              className="w-full min-h-[38px] rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2.5 text-xs text-[#F5EFF3]"
                            >
                              <option value="">Keine Charge verknüpfen</option>
                              {activeComponents.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name} ({c.portionsRemaining} P. · {c.storage === 'freezer' ? 'Gefrierfach' : 'Kühlschrank'})
                                </option>
                              ))}
                            </select>
                          </label>

                          <div className="space-y-1">
                            <label className="block space-y-1 text-xs">
                              <span className="text-[#A896A3]">Frische Beilage dazu (z. B. Nudeln, Reis)</span>
                              <input
                                type="text"
                                value={draft.freshBase ?? ''}
                                onChange={(e) => setDraft((p) => ({ ...p, freshBase: e.target.value }))}
                                placeholder="z. B. Frische Spaghetti"
                                className="w-full min-h-[38px] rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2.5 text-xs text-[#F5EFF3] placeholder:text-[#7F6E7B]"
                              />
                            </label>
                            {linkedComp && linkedComp.suggestedBases.length > 0 && (
                              <div className="flex flex-wrap gap-2 pt-0.5 text-[11px]">
                                {linkedComp.suggestedBases.map((base) => (
                                  <button
                                    key={base}
                                    type="button"
                                    onClick={() => setDraft((p) => ({ ...p, freshBase: base }))}
                                    className="text-[#DE6B9C] hover:underline"
                                  >
                                    + {base}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          {linkedComp?.storage === 'freezer' && (
                            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#F0CE86]">
                              <input
                                type="checkbox"
                                checked={draft.needsThawReminder ?? true}
                                onChange={(e) => setDraft((p) => ({ ...p, needsThawReminder: e.target.checked }))}
                                className="h-4 w-4 accent-[#C94B82]"
                              />
                              Am Vorabend um 19:00 Uhr ans Auftauen erinnern
                            </label>
                          )}

                          <div className="grid grid-cols-[1fr_124px] gap-2">
                            <label className="block space-y-1 text-xs">
                              <span className="text-[#A896A3]">Eigener Titel (optional)</span>
                              <input
                                type="text"
                                value={draft.plannedTitle ?? ''}
                                onChange={(e) => setDraft((p) => ({ ...p, plannedTitle: e.target.value }))}
                                placeholder="z. B. Chili-Soße kochen"
                                className="w-full min-h-[38px] rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2.5 text-xs text-[#F5EFF3] placeholder:text-[#7F6E7B]"
                              />
                            </label>
                            <label className="block space-y-1 text-xs">
                              <span className="text-[#A896A3]">Uhrzeit</span>
                              <input
                                type="time"
                                value={draft.cookTime ?? ''}
                                onChange={(e) => setDraft((p) => ({ ...p, cookTime: e.target.value }))}
                                className="w-full min-h-[38px] rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2 text-xs text-[#F5EFF3] tabular-nums"
                              />
                            </label>
                          </div>
                        </>
                      )}

                      <label className="block space-y-1 text-xs">
                        <span className="text-[#A896A3]">Notiz (optional)</span>
                        <input
                          type="text"
                          value={draft.note ?? ''}
                          onChange={(e) => setDraft((p) => ({ ...p, note: e.target.value }))}
                          placeholder="z. B. spät zuhause, nur 10 Min. Zeit"
                          className="w-full min-h-[38px] rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2.5 text-xs text-[#F5EFF3] placeholder:text-[#7F6E7B]"
                        />
                      </label>
                    </div>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={savingDay}
                className="w-full min-h-[42px] rounded-lg bg-[#C94B82] text-xs font-semibold text-white hover:bg-[#B63E73] disabled:opacity-50 transition-colors"
              >
                {savingDay ? 'Speichere …' : isDraftDirty ? 'Änderungen speichern' : 'Tag speichern'}
              </button>
            </form>
          </section>
        );

        const toolbarNode = (
          <div className="space-y-2.5 border-b border-[#F5EFF3]/[0.08] pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center rounded-lg border border-[#F5EFF3]/10 bg-[#161119] p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (viewMode === 'agenda') setAgendaStartIso((d) => addDaysIso(d, -7));
                      else setAnchorMonday((m) => addDaysIso(m, -7));
                    }}
                    aria-label="Eine Woche zurück"
                    className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-md text-[#CFC1CB] hover:bg-[#241B28] hover:text-[#F5EFF3]"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAgendaStartIso(todayIso);
                      setAnchorMonday(startOfWeekIso(todayIso));
                      setSelectedDate(todayIso);
                    }}
                    className="min-h-[34px] rounded-md px-2.5 text-xs font-medium text-[#F5EFF3] hover:bg-[#241B28]"
                  >
                    Heute
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (viewMode === 'agenda') setAgendaStartIso((d) => addDaysIso(d, 7));
                      else setAnchorMonday((m) => addDaysIso(m, 7));
                    }}
                    aria-label="Eine Woche vor"
                    className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-md text-[#CFC1CB] hover:bg-[#241B28] hover:text-[#F5EFF3]"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
                <span className="text-sm font-semibold text-[#F5EFF3] tabular-nums">
                  {formatShortGermanDate(visibleDates[0])} – {formatShortGermanDate(visibleDates[visibleDates.length - 1])}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-[#F5EFF3]/10 bg-[#161119] p-0.5" role="group" aria-label="Kalenderansicht">
                  <button
                    type="button"
                    aria-pressed={viewMode === 'agenda'}
                    onClick={() => setViewMode('agenda')}
                    className={`min-h-[32px] inline-flex items-center gap-1 rounded-md px-2.5 text-[11px] font-medium transition-colors ${
                      viewMode === 'agenda' ? 'bg-[#6D214F] text-[#FAF5F8]' : 'text-[#A896A3] hover:text-[#F5EFF3]'
                    }`}
                  >
                    <List className="h-3.5 w-3.5" />
                    Liste
                  </button>
                  <button
                    type="button"
                    aria-pressed={viewMode === 'grid'}
                    onClick={() => setViewMode('grid')}
                    className={`min-h-[32px] inline-flex items-center gap-1 rounded-md px-2.5 text-[11px] font-medium transition-colors ${
                      viewMode === 'grid' ? 'bg-[#6D214F] text-[#FAF5F8]' : 'text-[#A896A3] hover:text-[#F5EFF3]'
                    }`}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    Raster
                  </button>
                </div>

                <div className="inline-flex flex-wrap rounded-lg border border-[#F5EFF3]/10 bg-[#161119] p-0.5">
                  {(
                    [
                      ['all', 'Alle'],
                      ['shopping', 'Einkauf'],
                      ['prep', 'TK & Prep'],
                      ['batch', 'Vorkochen'],
                      ['off', 'Pause'],
                    ] as Array<[CalendarFilterKey, string]>
                  ).map(([fk, label]) => (
                    <button
                      key={fk}
                      type="button"
                      onClick={() => setCalendarFilter(fk)}
                      aria-pressed={calendarFilter === fk}
                      className={`min-h-[32px] rounded-md px-2.5 text-[11px] font-medium transition-colors ${
                        calendarFilter === fk
                          ? 'bg-[#6D214F] text-[#FAF5F8]'
                          : 'text-[#A896A3] hover:text-[#F5EFF3]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="inline-flex rounded-lg border border-[#F5EFF3]/10 bg-[#161119] p-0.5">
                  {([2, 4] as const).map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setWeeksToShow(w)}
                      className={`min-h-[32px] rounded-md px-2.5 text-[11px] font-medium transition-colors tabular-nums ${
                        weeksToShow === w ? 'bg-[#6D214F] text-[#FAF5F8]' : 'text-[#A896A3] hover:text-[#F5EFF3]'
                      }`}
                    >
                      {viewMode === 'agenda' ? (w === 4 ? '14 T.' : '7 T.') : `${w} W.`}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Semantic Color Legend */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#A896A3]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[var(--sk-cat-recipe)]" />
                Rezept / Mahlzeit
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[var(--sk-cat-pantry)]" />
                Vorrat &amp; Vorkochen
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[var(--sk-cat-shopping)]" />
                Einkauf &amp; Markt
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[var(--sk-cat-warning)]" />
                Auftauen &amp; Vorabend-Prep
              </span>
            </div>
          </div>
        );

        if (viewMode === 'agenda') {
          return (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(360px,1fr)] items-start">
              <section className="rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-4 space-y-3">
                {toolbarNode}
                <div className="divide-y divide-[#F5EFF3]/[0.08]">
                  {visibleDates.map((iso) => {
                    const entry = dayMap.get(iso);
                    const plan = planMap.get(iso);
                    const comp = entry?.componentId ? compMap.get(entry.componentId) : undefined;
                    const meta = entry ? getDayModeMeta(entry.dayMode) : null;
                    const isToday = iso === todayIso;
                    const isPast = iso < todayIso;
                    const isSelected = iso === selectedDate;
                    const planDayStatus = plan ? resolveDayPlanStatus(plan, mealPlan) : null;
                    const isDraftDay = planDayStatus === 'draft';
                    const isConfirmedDay = planDayStatus === 'active';
                    const isOff = Boolean(entry?.skipStorageConsumption);
                    const tripMeta = tripByDate.get(iso);
                    const hasShop = Boolean(tripMeta || entry?.hasShopping || entry?.dayMode === 'shopping');
                    const actionsToday = actionTimeline.actionsByActionDate.get(iso) ?? [];
                    const actionsForEat = actionTimeline.actionsByEatDate.get(iso) ?? [];
                    const prepActionsToday = actionsToday.filter((a) => a.kind !== 'batch_cook');
                    const batchActionsToday = actionsToday.filter((a) => a.kind === 'batch_cook');
                    const hasPrepSignal = prepActionsToday.length > 0 || actionsForEat.some((a) => a.kind !== 'batch_cook');
                    const hasBatch = Boolean(
                      entry?.dayMode === 'batch' ||
                        entry?.componentId ||
                        batchActionsToday.length > 0 ||
                        (plan?.slots ?? []).some((s) => s.isBatchLeftover)
                    );
                    const resolved = resolveCalendarDaySlots({
                      dateIso: iso,
                      entry,
                      planDay: plan,
                      workSchedule: preferences.workSchedule,
                    });
                    const daySlots = resolved.activeSlots;
                    const matchesFilter =
                      calendarFilter === 'all' ||
                      (calendarFilter === 'shopping' && hasShop) ||
                      (calendarFilter === 'prep' && hasPrepSignal) ||
                      (calendarFilter === 'batch' && hasBatch) ||
                      (calendarFilter === 'off' && isOff);
                    if (!matchesFilter && !isSelected) return null;
                    const { weekday, dayMonth } = formatAgendaDateParts(iso);
                    const scheduleType =
                      entry?.dayScheduleType ??
                      plan?.scheduleType ??
                      resolveDayScheduleType(iso, preferences.workSchedule ?? DEFAULT_WORK_SCHEDULE);
                    const showServings = Boolean(!isOff && entry && entry.servings !== defaultServings);

                    return (
                      <button
                        key={iso}
                        type="button"
                        onClick={() => setSelectedDate(iso)}
                        className={`w-full flex flex-col sm:flex-row sm:items-start gap-2.5 sm:gap-4 px-3 py-3 text-left transition-colors rounded-lg ${
                          isSelected
                            ? 'bg-[#6D214F]/28 ring-1 ring-inset ring-[#C94B82]/60'
                            : isPast
                              ? 'opacity-75 hover:opacity-100 hover:bg-[#241B28]/50'
                              : isDraftDay
                                ? 'bg-[#E4B45C]/[0.04] hover:bg-[#E4B45C]/[0.08]'
                                : 'hover:bg-[#241B28]/70'
                        }`}
                      >
                        {/* Date column */}
                        <div className="sm:w-28 shrink-0 flex sm:flex-col items-baseline sm:items-start gap-1.5 sm:gap-0.5 tabular-nums">
                          <span className={`inline-flex items-center gap-1 text-xs font-semibold ${isToday ? 'text-[#DE6B9C]' : 'text-[#F5EFF3]'}`}>
                            {(isPast || isConfirmedDay) && (
                              <Lock
                                className="w-3 h-3 text-[#A896A3] shrink-0"
                                aria-label={isPast ? 'Vergangener Tag' : 'Bestätigter Plantag'}
                              />
                            )}
                            {weekday} · {dayMonth}
                          </span>
                          <span className="text-[11px] text-[#A896A3]">
                            {isToday ? 'Heute' : DAY_SCHEDULE_LABELS[scheduleType].short}
                            {isDraftDay && <span className="text-[#E4B45C] font-medium"> · Entwurf</span>}
                          </span>
                          {!isOff && daySlots.length > 0 && (
                            <span className="text-[10px] text-[#A896A3] hidden sm:inline">
                              {daySlots.length} {daySlots.length === 1 ? 'Gericht' : 'Gerichte'}
                            </span>
                          )}
                        </div>

                        {/* Readable FULL Day Meals + Prep/Defrost Action Strips */}
                        <div className="flex-1 min-w-0 space-y-2">
                          {isOff ? (
                            <p className="text-xs font-medium text-[#A896A3]">
                              {meta?.label ?? 'Kein Kochen'}
                            </p>
                          ) : comp ? (
                            <div className="flex items-center gap-2 text-xs font-medium text-[#F5EFF3] leading-snug">
                              <span className="h-2 w-2 rounded-full bg-[#6EC494] shrink-0" />
                              <span>
                                {comp.name}
                                {entry?.freshBase ? <span className="text-[#6EC494]"> + {entry.freshBase}</span> : null}
                              </span>
                            </div>
                          ) : daySlots.length > 0 ? (
                            <ul className="space-y-1.5">
                              {daySlots.map((slot) => {
                                const slotEatBadges = actionsForEat.filter(
                                  (a) => a.slotId === slot.id && a.kind !== 'batch_cook'
                                );
                                const buyCount = slot.buyItems?.length ?? 0;
                                const cost = Number(slot.estimatedCostEur ?? 0);
                                return (
                                  <li
                                    key={slot.id}
                                    className="flex items-start justify-between gap-2 text-xs leading-snug"
                                  >
                                    <div className="flex items-start gap-2 min-w-0">
                                      <MealSlotIconBadge iconKey={slot.iconKey} size="xs" />
                                      <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                          <span className="text-[10.5px] font-semibold text-[#DE6B9C] tabular-nums">
                                            {slotShortLabel(slot)} · {slot.time}
                                          </span>
                                          {slot.prepTime ? (
                                            <span className="text-[10.5px] text-[#A896A3]">· {slot.prepTime}</span>
                                          ) : null}
                                          {slot.isBatchLeftover && (
                                            <span className={`inline-flex items-center gap-0.5 rounded px-1 py-0 text-[10px] font-semibold ${SEMANTIC_CATEGORIES.pantry.badgeClass}`}>
                                              Rest
                                            </span>
                                          )}
                                          {slotEatBadges.map((b) => (
                                            <span
                                              key={`row-badge-${b.id}`}
                                              className={`inline-flex items-center gap-0.5 rounded px-1 py-0 text-[10px] font-semibold ${SEMANTIC_CATEGORIES.warning.badgeClass}`}
                                            >
                                              {b.kind === 'overnight_prep' ? (
                                                <Moon className="h-2.5 w-2.5" />
                                              ) : (
                                                <Snowflake className="h-2.5 w-2.5" />
                                              )}
                                              {b.badgeLabel}
                                            </span>
                                          ))}
                                        </div>
                                        <p className="text-[#F5EFF3] font-medium leading-snug">
                                          {slot.title}
                                        </p>
                                      </div>
                                    </div>
                                    <span
                                      className={`shrink-0 text-[10.5px] tabular-nums font-medium mt-0.5 ${
                                        buyCount > 0 || cost > 0 ? 'text-[#90C2F0]' : 'text-[#6EC494]'
                                      }`}
                                    >
                                      {buyCount > 0
                                        ? `${buyCount} kaufen${cost > 0 ? ` · ${formatEur(cost)}` : ''}`
                                        : 'Vorrat'}
                                    </span>
                                  </li>
                                );
                              })}
                            </ul>
                          ) : entry?.plannedTitle || plan?.mealTitle ? (
                            <p className="text-xs font-medium text-[#F5EFF3] leading-snug">
                              {entry?.plannedTitle || plan?.mealTitle}
                            </p>
                          ) : (
                            <p className="text-xs text-[#7F6E7B]">Noch nichts geplant</p>
                          )}

                          {/* Evening-before / action-day strips */}
                          {actionsToday.length > 0 && (
                            <div className="space-y-1 pt-0.5">
                              {actionsToday.map((act) => {
                                const isBatch = act.kind === 'batch_cook';
                                const isThaw = act.kind === 'thaw_component' || act.kind === 'thaw_ingredient';
                                return (
                                  <div
                                    key={`strip-${act.id}`}
                                    className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] leading-snug ${
                                      isBatch
                                        ? 'border-[#6EC494]/25 bg-[#6EC494]/[0.07] text-[#6EC494]'
                                        : 'border-[#E4B45C]/30 bg-[#E4B45C]/[0.07] text-[#F0CE86]'
                                    }`}
                                  >
                                    {isBatch ? (
                                      <Flame className="h-3 w-3 shrink-0" />
                                    ) : isThaw ? (
                                      <Snowflake className="h-3 w-3 shrink-0" />
                                    ) : (
                                      <Moon className="h-3 w-3 shrink-0" />
                                    )}
                                    <span className="leading-snug">
                                      <strong className="font-semibold">
                                        {act.badgeLabel} ({act.actionTime}) für {formatShortGermanDate(act.eatOnIso)}:
                                      </strong>{' '}
                                      <span className="text-[#F5EFF3]/90">{act.title}</span>
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {resolved.hasPlanSlotConflict && (
                            <p className="text-[10.5px] text-[#E4B45C]/90">
                              Veraltete Essenszeit-Sperre erkannt — vollständiger Plan angezeigt
                            </p>
                          )}
                        </div>

                        {/* Compact Inline Signals — keep fixed desktop width so meal cost/Vorrat aligns vertically */}
                        {(() => {
                          const hasSignals = Boolean(
                            hasShop ||
                              prepActionsToday.length > 0 ||
                              showServings ||
                              (meta && entry && entry.dayMode !== 'normal' && entry.dayMode !== 'shopping' && !isOff)
                          );
                          return (
                            <div
                              className={`sm:w-28 shrink-0 flex-wrap sm:flex-col sm:items-end gap-x-2.5 gap-y-1 text-[11px] tabular-nums ${
                                hasSignals ? 'flex' : 'hidden sm:flex'
                              }`}
                            >
                              {hasShop && (
                                <span className="inline-flex items-center gap-1 text-[#90C2F0] font-semibold">
                                  <ShoppingCart className="h-3 w-3" />
                                  {tripMeta
                                    ? `Einkauf (${tripMeta.trip.itemKeys.length})`
                                    : 'Einkauf'}
                                </span>
                              )}
                              {tripMeta && (
                                <span className="text-[10.5px] text-[#6EC494] font-medium">
                                  {formatEur(tripMeta.trip.estimatedEur)}
                                </span>
                              )}
                              {prepActionsToday.length > 0 && (
                                <span className="inline-flex items-center gap-1 text-[#F0CE86] font-medium">
                                  <Snowflake className="h-3 w-3 text-[#E4B45C]" />
                                  {prepActionsToday.length}× Prep/TK
                                </span>
                              )}
                              {showServings && (
                                <span className="text-[#E4B45C] font-medium">{entry?.servings} P.</span>
                              )}
                              {meta && entry && entry.dayMode !== 'normal' && entry.dayMode !== 'shopping' && !isOff && (
                                <span className={`font-medium ${meta.toneClass}`}>{meta.shortLabel}</span>
                              )}
                            </div>
                          );
                        })()}
                      </button>
                    );
                  })}
                  {visibleDates.every((iso) => {
                    const entry = dayMap.get(iso);
                    const plan = planMap.get(iso);
                    const isOff = Boolean(entry?.skipStorageConsumption);
                    const hasShop = Boolean(tripByDate.get(iso) || entry?.hasShopping || entry?.dayMode === 'shopping');
                    const actionsToday = actionTimeline.actionsByActionDate.get(iso) ?? [];
                    const actionsForEat = actionTimeline.actionsByEatDate.get(iso) ?? [];
                    const hasPrepSignal =
                      actionsToday.some((a) => a.kind !== 'batch_cook') ||
                      actionsForEat.some((a) => a.kind !== 'batch_cook');
                    const hasBatch = Boolean(
                      entry?.dayMode === 'batch' ||
                        entry?.componentId ||
                        actionsToday.some((a) => a.kind === 'batch_cook') ||
                        (plan?.slots ?? []).some((s) => s.isBatchLeftover)
                    );
                    const ok =
                      calendarFilter === 'all' ||
                      (calendarFilter === 'shopping' && hasShop) ||
                      (calendarFilter === 'prep' && hasPrepSignal) ||
                      (calendarFilter === 'batch' && hasBatch) ||
                      (calendarFilter === 'off' && isOff);
                    return !ok && iso !== selectedDate;
                  }) && (
                    <p className="py-6 text-center text-xs text-[#A896A3]">
                      Keine Tage passen in diesen Filter ({spanDays} Tage).
                    </p>
                  )}
                </div>
              </section>
              {inspectorPanel}
            </div>
          );
        }

        /* Full-width Raster (7-column Grid) Mode — shows ALL meals + prep/thaw/shopping indicators */
        return (
          <div className="space-y-5">
            <section className="rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-4 space-y-3">
              {toolbarNode}
              <div className="overflow-x-auto">
                <div className="min-w-[820px]">
                  <div className="mb-1.5 grid grid-cols-7 gap-2 text-left text-[11px] font-medium text-[#A896A3]">
                    {WEEKDAYS.map((wd) => (
                      <div key={wd} className="px-2 py-1">
                        {wd}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-2">
                    {visibleDates.map((iso) => {
                      const entry = dayMap.get(iso);
                      const plan = planMap.get(iso);
                      const comp = entry?.componentId ? compMap.get(entry.componentId) : undefined;
                      const meta = entry ? getDayModeMeta(entry.dayMode) : null;
                      const isToday = iso === todayIso;
                      const isPast = iso < todayIso;
                      const isSelected = iso === selectedDate;
                      const planDayStatus = plan ? resolveDayPlanStatus(plan, mealPlan) : null;
                      const isDraftDay = planDayStatus === 'draft';
                      const isConfirmedDay = planDayStatus === 'active';
                      const isOff = Boolean(entry?.skipStorageConsumption);
                      const tripMeta = tripByDate.get(iso);
                      const hasShop = Boolean(tripMeta || entry?.hasShopping || entry?.dayMode === 'shopping');
                      const actionsToday = actionTimeline.actionsByActionDate.get(iso) ?? [];
                      const actionsForEat = actionTimeline.actionsByEatDate.get(iso) ?? [];
                      const hasThawToday = actionsToday.some(
                        (a) => a.kind === 'thaw_component' || a.kind === 'thaw_ingredient'
                      );
                      const hasOvernightToday = actionsToday.some((a) => a.kind === 'overnight_prep');
                      const hasBatchToday = actionsToday.some((a) => a.kind === 'batch_cook');
                      const hasPrepSignal =
                        hasThawToday ||
                        hasOvernightToday ||
                        actionsForEat.some((a) => a.kind !== 'batch_cook');
                      const hasBatch = Boolean(
                        entry?.dayMode === 'batch' ||
                          entry?.componentId ||
                          hasBatchToday ||
                          (plan?.slots ?? []).some((s) => s.isBatchLeftover)
                      );
                      const resolved = resolveCalendarDaySlots({
                        dateIso: iso,
                        entry,
                        planDay: plan,
                        workSchedule: preferences.workSchedule,
                      });
                      const daySlots = resolved.activeSlots;
                      const headline = isOff
                        ? meta?.shortLabel ?? 'Kein Kochen'
                        : entry?.plannedTitle ||
                          (comp
                            ? `${comp.name}${entry?.freshBase ? ` + ${entry.freshBase}` : ''}`
                            : plan?.mealTitle || '');
                      const matchesFilter =
                        calendarFilter === 'all' ||
                        (calendarFilter === 'shopping' && hasShop) ||
                        (calendarFilter === 'prep' && hasPrepSignal) ||
                        (calendarFilter === 'batch' && hasBatch) ||
                        (calendarFilter === 'off' && isOff);

                      return (
                        <button
                          key={iso}
                          type="button"
                          onClick={() => setSelectedDate(iso)}
                          className={`flex min-h-[144px] flex-col justify-between rounded-xl border p-2.5 text-left transition-colors ${
                            isSelected
                              ? 'border-[#C94B82] bg-[#6D214F]/30 ring-1 ring-[#C94B82]/45'
                              : isToday
                                ? 'border-[#DE6B9C]/55 bg-[#17111B]'
                                : isDraftDay
                                  ? 'border-dashed border-[#E4B45C]/45 bg-[#E4B45C]/[0.04]'
                                  : isOff
                                    ? 'border-[#F5EFF3]/[0.06] bg-[#130E16] text-[#A896A3]'
                                    : isPast
                                      ? 'border-[#F5EFF3]/[0.05] bg-[#130E16]/80 opacity-75 hover:opacity-100'
                                      : 'border-[#F5EFF3]/[0.08] bg-[#161119] hover:border-[#F5EFF3]/25'
                          } ${!matchesFilter && !isSelected ? 'opacity-30' : ''}`}
                        >
                          <div className="flex items-center justify-between gap-1 text-[11px] tabular-nums">
                            <span className={`inline-flex items-center gap-1 ${isToday ? 'font-bold text-[#DE6B9C]' : 'font-semibold text-[#F5EFF3]'}`}>
                              {(isPast || isConfirmedDay) && (
                                <Lock className="w-2.5 h-2.5 text-[#A896A3] shrink-0" />
                              )}
                              {iso.slice(8, 10)}.{iso.slice(5, 7)}.
                            </span>
                            {isToday ? (
                              <span className="text-[10px] font-semibold text-[#DE6B9C]">Heute</span>
                            ) : isDraftDay ? (
                              <span className="text-[10px] font-semibold text-[#E4B45C]">Entwurf</span>
                            ) : null}
                          </div>

                          <div className="my-1.5 flex-1 space-y-1.5">
                            {isOff ? (
                              <p className="text-[11px] text-[#A896A3]">{headline}</p>
                            ) : daySlots.length > 0 ? (
                              <div className="space-y-1.5">
                                {daySlots.map((slot) => {
                                  const needsEatPrep = actionsForEat.some(
                                    (a) => a.slotId === slot.id && a.kind !== 'batch_cook'
                                  );
                                  const dotClass = slot.isBatchLeftover
                                    ? 'bg-[#6EC494]'
                                    : needsEatPrep
                                      ? 'bg-[#E4B45C]'
                                      : 'bg-[#DE6B9C]';
                                  return (
                                    <div key={slot.id} className="space-y-0.5 border-l-2 border-[#F5EFF3]/10 pl-1.5">
                                      <p className="flex items-center gap-1 text-[10px] font-medium text-[#A896A3] tabular-nums leading-none">
                                        <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${dotClass}`} />
                                        {slot.time}
                                      </p>
                                      <p className="text-[11px] leading-snug text-[#F5EFF3]/95 line-clamp-2">
                                        {slot.title}
                                      </p>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : headline ? (
                              <p className="text-[11px] leading-snug text-[#CFC1CB] line-clamp-3">{headline}</p>
                            ) : (
                              <span className="text-[11px] text-[#5C4E59]">Frei</span>
                            )}
                          </div>

                          {(hasShop || hasThawToday || hasOvernightToday || hasBatchToday) && (
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-[#F5EFF3]/[0.08] pt-1.5 text-[10px] tabular-nums font-medium">
                              {hasShop && (
                                <span className="inline-flex items-center gap-0.5 text-[#90C2F0]">
                                  <ShoppingCart className="h-2.5 w-2.5" />
                                  {tripMeta ? tripMeta.trip.itemKeys.length : 'Kauf'}
                                </span>
                              )}
                              {hasThawToday && (
                                <span className="inline-flex items-center gap-0.5 text-[#F0CE86]">
                                  <Snowflake className="h-2.5 w-2.5 text-[#E4B45C]" />
                                  TK
                                </span>
                              )}
                              {hasOvernightToday && (
                                <span className="inline-flex items-center gap-0.5 text-[#F0CE86]">
                                  <Moon className="h-2.5 w-2.5 text-[#E4B45C]" />
                                  Prep
                                </span>
                              )}
                              {hasBatchToday && (
                                <span className="inline-flex items-center gap-0.5 text-[#6EC494]">
                                  <Flame className="h-2.5 w-2.5" />
                                  Batch
                                </span>
                              )}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>
            {inspectorPanel}
          </div>
        );
      })()}

      {/* Batch-Prep Components */}
      {activeSubTab === 'components' && (
        <section className="rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F5EFF3]/10 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-[#F5EFF3]">Vorgekochte Gerichte &amp; Dosen</h2>
              <p className="mt-0.5 text-xs text-[#A896A3] tabular-nums">
                Kühlschrank {usage.fridgeUsed}/{usage.fridgeMax} · Gefrierfach{' '}
                <span className={freezerNearFull ? 'text-[#E66A6A]' : undefined}>
                  {usage.freezerUsed}/{usage.freezerMax}
                </span>{' '}
                · Frei: {usage.totalFree} von {usage.totalOwned} Dosen ({usage.primaryVolumeMl} ml)
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowNewBatch((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#C94B82] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#B63E73]"
            >
              <Plus className="h-3.5 w-3.5" />
              Vorkochen eintragen
            </button>
          </div>

          {showNewBatch && (
            <form onSubmit={handleCreateBatch} className="rounded-xl border border-[#F5EFF3]/10 bg-[#161119] p-4 space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  value={batchName}
                  onChange={(e) => setBatchName(e.target.value)}
                  placeholder="z. B. Bolognese, Thai-Curry"
                  className="col-span-2 rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-3 py-2 text-xs text-[#F5EFF3] placeholder:text-[#7F6E7B]"
                />
                <select
                  value={batchKind}
                  onChange={(e) => handleKindChange(e.target.value as ComponentKind)}
                  className="rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2.5 py-2 text-xs text-[#F5EFF3]"
                >
                  {(Object.keys(COMPONENT_KIND_DEFAULTS) as ComponentKind[]).map((k) => (
                    <option key={k} value={k}>
                      {COMPONENT_KIND_DEFAULTS[k].label}
                    </option>
                  ))}
                </select>
                <select
                  value={batchStorage}
                  onChange={(e) => setBatchStorage(e.target.value as ComponentStorage)}
                  className="rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2.5 py-2 text-xs text-[#F5EFF3]"
                >
                  <option value="fridge">Kühlschrank</option>
                  <option value="freezer">Gefrierfach</option>
                  <option value="pantry">Trockenvorrat</option>
                </select>
                <label className="space-y-1 text-[11px] text-[#A896A3]">
                  Portionen
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={batchPortions}
                    onChange={(e) => setBatchPortions(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2.5 py-1.5 text-xs text-[#F5EFF3] tabular-nums"
                  />
                </label>
                <label className="space-y-1 text-[11px] text-[#A896A3]">
                  ml pro Portion
                  <input
                    type="number"
                    min={50}
                    max={2000}
                    step={25}
                    value={batchMlPerPortion}
                    onChange={(e) => setBatchMlPerPortion(Math.max(50, Number(e.target.value) || 200))}
                    className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2.5 py-1.5 text-xs text-[#F5EFF3] tabular-nums"
                  />
                </label>
              </div>
              {containers.length > 1 && (
                <select
                  value={batchContainerId}
                  onChange={(e) => setBatchContainerId(e.target.value)}
                  className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2.5 py-2 text-xs text-[#F5EFF3]"
                >
                  {containers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} ({c.volumeMl} ml)
                    </option>
                  ))}
                </select>
              )}
              <p className="text-[11px] text-[#CFC1CB] tabular-nums">
                Bedarf: {batchCalc.totalMl} ml →{' '}
                <strong className="text-[#F5EFF3]">
                  {batchCalc.boxesNeeded} × {selectedBatchBox?.volumeMl ?? 500} ml
                </strong>{' '}
                (nutzbar {batchCalc.usablePerBoxMl} ml/Dose, {batchStorage === 'freezer' ? '80 % wegen Ausdehnung' : '92 %'})
                {batchStorage === 'freezer' && usage.freezerUsed + batchCalc.boxesNeeded > usage.freezerMax && (
                  <span className="ml-1.5 text-[#E66A6A]">— überschreitet dein Gefrierfach-Limit ({usage.freezerMax})</span>
                )}
              </p>
              <input
                type="text"
                value={batchNotes}
                onChange={(e) => setBatchNotes(e.target.value)}
                placeholder="Kurze Notiz (optional)"
                className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2.5 py-2 text-xs text-[#F5EFF3] placeholder:text-[#7F6E7B]"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewBatch(false)}
                  className="rounded-lg px-3 py-1.5 text-xs text-[#A896A3] hover:text-[#F5EFF3]"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#C94B82] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#B63E73]"
                >
                  Speichern
                </button>
              </div>
            </form>
          )}

          {activeComponents.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#A896A3]">
              Noch keine vorgekochten Soßen oder Basen in Dosen eingetragen.
            </p>
          ) : (
            <div className="divide-y divide-[#F5EFF3]/8">
              {activeComponents.map((comp) => (
                <div key={comp.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[#F5EFF3]">{comp.name}</p>
                    <p className="mt-0.5 text-xs text-[#A896A3] tabular-nums">
                      {comp.portionsRemaining}/{comp.portionsTotal} Port. · {comp.containerCount} × {comp.containerVolumeMl} ml ·{' '}
                      <span className={comp.storage === 'freezer' ? 'text-[#90C2F0]' : 'text-[#6EC494]'}>
                        {comp.storage === 'freezer' ? 'Gefrierfach' : comp.storage === 'fridge' ? 'Kühlschrank' : 'Vorrat'}
                      </span>
                      {comp.expiresAt ? ` · bis ${formatShortGermanDate(comp.expiresAt)}` : ''}
                    </p>
                    {comp.suggestedBases.length > 0 && (
                      <p className="mt-0.5 truncate text-[11px] text-[#7F6E7B]">
                        Dazu frisch: {comp.suggestedBases.slice(0, 3).join(', ')}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleConsumePortion(comp)}
                      className="rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2.5 py-1.5 text-xs font-medium text-[#F5EFF3] hover:border-[#C94B82]"
                    >
                      −1 Port.
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleStorage(comp)}
                      title={comp.storage === 'freezer' ? 'In den Kühlschrank verschieben' : 'Einfrieren'}
                      className="rounded-lg border border-[#F5EFF3]/12 bg-[#161119] p-1.5 text-[#CFC1CB] hover:text-[#F5EFF3]"
                    >
                      {comp.storage === 'freezer' ? <Thermometer className="h-3.5 w-3.5" /> : <Snowflake className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteComponent(comp.id)}
                      aria-label={`${comp.name} entfernen`}
                      className="rounded-lg border border-[#F5EFF3]/10 p-1.5 text-[#A896A3] hover:text-[#E66A6A]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Stock-Up Offer Triage */}
      {activeSubTab === 'stockup' && (
        <section className="rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-4 space-y-4">
          <div className="border-b border-[#F5EFF3]/10 pb-3">
            <h2 className="text-sm font-semibold text-[#F5EFF3]">Vorrats-Angebote (vorgefiltert)</h2>
            <p className="mt-0.5 text-xs text-[#A896A3]">
              Trockenvorrat: {STORAGE_TIER_LABELS[storageProfile.dry]} (ab −{stockUpStrategy.minDryDiscountPercent} %) ·
              Frische-Ausnahmen ab −{stockUpStrategy.minFreshDiscountPercent} %
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <h3 className="mb-1.5 text-xs font-medium text-[#6EC494]">Langer Trockenvorrat</h3>
              {dryDeals.length === 0 ? (
                <p className="text-xs text-[#A896A3]">Aktuell keine stark reduzierten Trockenartikel gefunden.</p>
              ) : (
                <div className="divide-y divide-[#F5EFF3]/8">
                  {dryDeals.map(({ offer, reason }) => {
                    const added = addedOfferId === offer.id;
                    return (
                      <div key={offer.id} className="flex items-center justify-between gap-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-[#F5EFF3]">
                            {offer.product} <span className="font-normal text-[#A896A3]">({offer.unit})</span>
                          </p>
                          <p className="text-[11px] text-[#A896A3] tabular-nums">
                            {offer.store} · <span className="text-[#F5EFF3]">{formatEur(offer.price)}</span>
                            {offer.originalPrice ? (
                              <span className="ml-1 line-through opacity-70">{formatEur(offer.originalPrice)}</span>
                            ) : null}{' '}
                            · {reason}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onAddOfferToShopping(offer, 'Vorratskauf (Trockenlager)');
                            setAddedOfferId(offer.id);
                            window.setTimeout(() => setAddedOfferId((c) => (c === offer.id ? null : c)), 1500);
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2.5 py-1.5 text-[11px] font-medium text-[#F5EFF3] hover:border-[#C94B82]"
                        >
                          {added ? <Check className="h-3 w-3 text-[#6EC494]" /> : <ShoppingCart className="h-3 w-3" />}
                          {added ? 'Drauf' : 'Liste'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="border-t border-[#F5EFF3]/10 pt-3">
              <h3 className="mb-1.5 text-xs font-medium text-[#E4B45C]">Ausnahme-Frischedeals</h3>
              {freshSteals.length === 0 ? (
                <p className="text-xs text-[#A896A3]">
                  Kein Frisch-Angebot erreicht aktuell −{stockUpStrategy.minFreshDiscountPercent} % Rabatt.
                </p>
              ) : (
                <div className="divide-y divide-[#F5EFF3]/8">
                  {freshSteals.map(({ offer, reason }) => {
                    const added = addedOfferId === offer.id;
                    return (
                      <div key={offer.id} className="flex items-center justify-between gap-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-[#F5EFF3]">
                            {offer.product} <span className="font-normal text-[#A896A3]">({offer.unit})</span>
                          </p>
                          <p className="text-[11px] text-[#A896A3] tabular-nums">
                            {offer.store} · <span className="text-[#F5EFF3]">{formatEur(offer.price)}</span> · {reason}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onAddOfferToShopping(offer, 'Starker Frische-Deal — zeitnah kochen');
                            setAddedOfferId(offer.id);
                            window.setTimeout(() => setAddedOfferId((c) => (c === offer.id ? null : c)), 1500);
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2.5 py-1.5 text-[11px] font-medium text-[#F5EFF3] hover:border-[#C94B82]"
                        >
                          {added ? <Check className="h-3 w-3 text-[#6EC494]" /> : <ShoppingCart className="h-3 w-3" />}
                          {added ? 'Drauf' : 'Liste'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="border-t border-[#F5EFF3]/10 pt-2">
              <button
                type="button"
                onClick={() => setShowBudgetHint((v) => !v)}
                className="flex w-full items-center justify-between py-1 text-left text-[11px] text-[#A896A3] hover:text-[#F5EFF3]"
              >
                <span>Planungs-Budget &amp; Monatsreserve</span>
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showBudgetHint ? 'rotate-180' : ''}`} />
              </button>
              {showBudgetHint && (
                <p className="mt-1 text-[11px] leading-relaxed text-[#A896A3] tabular-nums">
                  Monatliche Reserve für günstige Vorratskäufe ({stockUpStrategy.monthlyReservePercent} %):{' '}
                  <span className="text-[#F5EFF3]">{formatEur(reserveEur)}</span>. Werte kannst du unter Einstellungen anpassen.
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Device-First Calendar Setup Modal */}
      {syncOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 sk-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Kalender auf Gerät einrichten"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSyncOpen(false);
          }}
        >
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[#F5EFF3]/12 bg-[#161119] p-5 text-[#F5EFF3] space-y-5 shadow-2xl sk-modal-panel">
            <div className="flex items-start justify-between gap-3 border-b border-[#F5EFF3]/10 pb-3">
              <div>
                <h2 className="text-base font-semibold">Automatisch mit deinem Hauptkalender abgleichen</h2>
                <p className="mt-0.5 text-xs text-[#A896A3]">
                  Keine App-Push-Nachrichten — wichtige Termine landen direkt in deinem Geräte-Kalender, der dich gewohnt ruhig erinnert.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSyncOpen(false)}
                aria-label="Schließen"
                className="rounded-lg border border-[#F5EFF3]/10 p-1.5 text-[#CFC1CB] hover:bg-[#1D1620] sk-press"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Step 1: Device Target with auto-detection */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A896A3]">
                  1. Gerät / Kalender-App
                </span>
                <span className="text-[11px] text-[#6EC494]">
                  Automatisch erkannt: {detectedDevice.label}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    ['ios', 'iPhone / iPad', Smartphone],
                    ['android', 'Android', Smartphone],
                    ['google', 'Google Kalender', CalendarDays],
                    ['desktop', 'Mac / Outlook', Laptop],
                  ] as Array<[CalendarDeviceTarget, string, React.ComponentType<{ className?: string }>]>
                ).map(([key, label, Icon]) => {
                  const active = deviceTarget === key;
                  const isDetected = detectedDevice.target === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setDeviceTarget(key)}
                      className={`rounded-xl border px-3 py-2.5 text-left text-xs font-medium flex flex-col gap-1 transition-colors sk-press ${
                        active
                          ? 'border-[#C94B82] bg-[#6D214F]/45 text-[#FAF5F8]'
                          : 'border-[#F5EFF3]/10 bg-[#1D1620] text-[#CFC1CB] hover:border-[#F5EFF3]/25'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <Icon className="h-3.5 w-3.5 shrink-0 text-[#DE6B9C]" />
                        <span className="truncate">{label}</span>
                      </span>
                      {isDetected && (
                        <span className="text-[10px] font-normal text-[#A3E3BE]">Erkanntes Gerät</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Scope Filter + Native Calendar Alarms */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A896A3]">
                  2. Was soll in den Hauptkalender?
                </span>
                <span className="text-[11px] text-[#CFC1CB] tabular-nums">
                  {upcomingEvents.length === 1
                    ? '1 anstehender Termin'
                    : `${upcomingEvents.length} anstehende Termine`}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(
                  [
                    ['shopping_thaw', 'Wichtiges & Fristen', 'Empfohlen · ruhig'],
                    ['all', 'Alle Termine', 'Inkl. Mahlzeiten'],
                    ['cooking_only', 'Nur Kochen & Batch', 'Ohne Einkauf/MHD'],
                  ] as Array<[CalendarSyncScope, string, string]>
                ).map(([scopeKey, label, hint]) => (
                  <button
                    key={scopeKey}
                    type="button"
                    onClick={() => setSyncScope(scopeKey)}
                    className={`rounded-lg border px-3 py-2 text-left transition-colors sk-press ${
                      syncScope === scopeKey
                        ? 'border-[#C94B82] bg-[#6D214F]/45 text-[#FAF5F8]'
                        : 'border-[#F5EFF3]/10 bg-[#1D1620] text-[#A896A3] hover:text-[#F5EFF3]'
                    }`}
                  >
                    <div className="text-xs font-medium">{label}</div>
                    <div className="text-[10px] opacity-80 mt-0.5">{hint}</div>
                  </button>
                ))}
              </div>

              <div className="rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-3 space-y-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#F5EFF3]">
                  <Bell className="h-3.5 w-3.5 text-[#DE6B9C]" />
                  Kalender-Erinnerungen (direkt durch deine Kalender-App)
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="flex items-start gap-2 text-xs text-[#CFC1CB] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeAlarms}
                      onChange={(e) => setIncludeAlarms(e.target.checked)}
                      className="mt-0.5 accent-[#C94B82]"
                    />
                    <span>
                      <strong className="text-[#F5EFF3]">Geräte-Hinweise aktiv</strong>
                      <span className="block text-[11px] text-[#A896A3]">
                        Einkauf 1 Std. vorher · Auftauen 19:00 · MHD 09:00
                      </span>
                    </span>
                  </label>
                  {syncScope !== 'cooking_only' && (
                    <label className="flex items-start gap-2 text-xs text-[#CFC1CB] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeExpiryInFeed}
                        onChange={(e) => setIncludeExpiryInFeed(e.target.checked)}
                        className="mt-0.5 accent-[#C94B82]"
                      />
                      <span>
                        <strong className="text-[#F5EFF3]">Dringende MHD bündeln</strong>
                        <span className="block text-[11px] text-[#A896A3]">
                          Max. 1 ruhiger Sammeltermin um 09:00 pro Tag
                        </span>
                      </span>
                    </label>
                  )}
                  {syncScope !== 'shopping_thaw' && includeAlarms && (
                    <label className="flex items-start gap-2 text-xs text-[#CFC1CB] cursor-pointer sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={includeCookAlarms}
                        onChange={(e) => setIncludeCookAlarms(e.target.checked)}
                        className="mt-0.5 accent-[#C94B82]"
                      />
                      <span>
                        <strong className="text-[#F5EFF3]">Auch 15 Min. vor Kochzeiten erinnern</strong>
                        <span className="block text-[11px] text-[#A896A3]">
                          Standardmäßig aus, damit der Alltag ruhig bleibt
                        </span>
                      </span>
                    </label>
                  )}
                </div>
              </div>
            </div>

            {/* Step 3: Action + QR */}
            <div className="grid gap-4 sm:grid-cols-[1fr_auto] items-start rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-4">
              <div className="space-y-3 min-w-0">
                <h3 className="text-sm font-semibold text-[#F5EFF3]">
                  {deviceTarget === 'ios' && 'Live-Abo in Apple Kalender (iPhone / iPad)'}
                  {deviceTarget === 'android' && 'Automatischer Abgleich auf Android'}
                  {deviceTarget === 'google' && 'Google Kalender einrichten'}
                  {deviceTarget === 'desktop' && 'Live-Abo in Mac Kalender, Outlook oder Thunderbird'}
                </h3>

                <div className="flex flex-wrap gap-2">
                  {serverMode && webcalUrl && (
                    <a
                      href={webcalUrl}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#6EC494]/18 border border-[#6EC494]/45 px-4 py-2.5 text-xs font-semibold text-[#B8F0CF] hover:bg-[#6EC494]/25 sk-press"
                    >
                      <CalendarDays className="h-4 w-4" />
                      1-Klick Live-Abo (automatisch)
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleShareOrOpenIcs()}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold sk-press ${
                      serverMode && webcalUrl
                        ? 'border border-[#F5EFF3]/15 bg-[#161119] text-[#F5EFF3] hover:border-[#C94B82]/50'
                        : 'bg-[#C94B82] text-white hover:bg-[#B63E73]'
                    }`}
                  >
                    <Share2 className="h-4 w-4" />
                    Einmalig senden (.ics)
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadIcs}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5EFF3]/12 bg-[#161119] px-3.5 py-2.5 text-xs font-medium text-[#F5EFF3] hover:border-[#C94B82]/50 sk-press"
                  >
                    <Download className="h-3.5 w-3.5 text-[#DE6B9C]" />
                    .ics laden
                  </button>
                </div>

                {shareFeedback && <p className="text-xs text-[#6EC494]">{shareFeedback}</p>}

                {deviceTarget === 'ios' && (
                  <p className="text-[11px] text-[#CFC1CB] leading-relaxed">
                    Apple Kalender abonniert den <strong className="text-[#F5EFF3]">webcal://</strong>-Link direkt im System — aktualisiert automatisch alle ~2 Std. und zeigt native iOS-Erinnerungen (Einkauf, Auftauen, MHD).
                  </p>
                )}
                {deviceTarget === 'android' && (
                  <p className="text-[11px] text-[#CFC1CB] leading-relaxed">
                    Für automatischen Abgleich deines Heimservers empfehlen wir <strong className="text-[#F5EFF3]">ICSx⁵</strong> (Open Source) — es legt das Abo direkt in deinem Android-Hauptkalender inkl. nativer System-Erinnerungen ab. Alternativ unten Einzeltermine öffnen.
                  </p>
                )}
                {deviceTarget === 'google' && (
                  <p className="text-[11px] text-[#CFC1CB] leading-relaxed">
                    {isLanServer
                      ? 'Hinweis: Google-Server können lokale Heimserver-Adressen (z. B. sparkueche.local) nicht direkt abrufen. Nutze Apple/Outlook/Thunderbird oder ICSx⁵ für automatischen Abgleich im Heimnetz — oder die 1-Klick-Termine unten für einzelne Einträge.'
                      : 'Füge den HTTPS-Abo-Link unten in Google Kalender unter „Weitere Kalender → Per URL“ ein oder übernimm einzelne Termine per 1-Klick.'}
                  </p>
                )}
                {deviceTarget === 'desktop' && (
                  <p className="text-[11px] text-[#CFC1CB] leading-relaxed">
                    Mit <strong className="text-[#F5EFF3]">1-Klick Live-Abo</strong> abonnieren Mac Kalender, Outlook oder Thunderbird die Termine dauerhaft — Änderungen im Wochenplan erscheinen automatisch inkl. Erinnerungen.
                  </p>
                )}

                {onOpenLinkedDevices && (
                  <button
                    type="button"
                    onClick={() => {
                      setSyncOpen(false);
                      onOpenLinkedDevices();
                    }}
                    className="inline-flex items-center gap-1.5 text-[11px] text-[#DE6B9C] hover:underline"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    Oder diesen Kalender über „Verknüpfte Geräte“ direkt aufs Handy schieben
                  </button>
                )}
              </div>

              {qrTargetUrl && (
                <div className="flex justify-center">
                  <QrCodeBox
                    value={qrTargetUrl}
                    size={136}
                    label={serverMode && fullFeedUrl ? 'Abo-QR fürs Handy' : 'Mit Handy scannen'}
                  />
                </div>
              )}
            </div>

            {/* Optional Google Calendar tools (only when Google is selected) */}
            {deviceTarget === 'google' && (
              <>
                <GoogleCalendarDirectSync
                  events={upcomingEvents}
                  todayIso={todayIso}
                  includeAlarms={includeAlarms}
                  includeCookAlarms={includeCookAlarms}
                />

                <div className="space-y-2 rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-[#F5EFF3]">
                      Einzelne Termine per 1-Klick in Google Kalender öffnen
                    </h3>
                    <span className="text-[11px] text-[#A896A3] tabular-nums">
                      Nächste {upcomingEvents.length}
                    </span>
                  </div>
                  {upcomingEvents.length === 0 ? (
                    <p className="text-xs text-[#A896A3]">
                      Keine anstehenden Termine für diese Auswahl gefunden.
                    </p>
                  ) : (
                    <div className="max-h-44 overflow-y-auto divide-y divide-[#F5EFF3]/8 pr-1">
                      {upcomingEvents.map((ev) => (
                        <div key={ev.id} className="py-2 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            {ev.slotIconKey && (
                              <MealSlotIconBadge iconKey={ev.slotIconKey} size="xs" title={ev.slotLabel} />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-medium text-[#F5EFF3] truncate">{ev.title}</p>
                              <p className="text-[11px] text-[#A896A3] tabular-nums">
                                {formatShortGermanDate(ev.dateIso)}
                                {ev.allDay ? ' · Ganztägig' : ` · ${ev.startTime} Uhr`}
                              </p>
                            </div>
                          </div>
                          <a
                            href={buildGoogleCalendarEventUrl(ev)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2.5 py-1.5 text-[11px] font-medium text-[#DE6B9C] hover:border-[#C94B82]"
                          >
                            <ExternalLink className="h-3 w-3" />
                            Google
                          </a>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Live Server Feed Section */}
            <div className="space-y-2.5 rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold">
                  {isLanServer
                    ? 'Dauerhafter Heimserver-Abo-Link (automatische Updates)'
                    : 'Dauerhafter Kalender-Abo-Link (automatische Updates)'}
                </p>
                {serverMode && onRotateFeedToken && (
                  <button
                    type="button"
                    disabled={feedBusy}
                    onClick={handleRotateToken}
                    className="inline-flex items-center gap-1 text-[11px] text-[#DE6B9C] hover:underline disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${feedBusy ? 'animate-spin' : ''}`} />
                    Link neu erzeugen
                  </button>
                )}
              </div>

              {feedError && <p className="text-xs text-[#E66A6A]">{feedError}</p>}

              {serverMode ? (
                <>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      readOnly
                      value={feedBusy ? 'Lade Link …' : fullFeedUrl}
                      aria-label="Privater Kalender-Link"
                      className="min-w-0 flex-1 rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2.5 py-2 font-mono text-[11px] text-[#CFC1CB]"
                    />
                    <button
                      type="button"
                      disabled={!fullFeedUrl}
                      onClick={() => void copyText('http', fullFeedUrl)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-3 text-xs text-[#F5EFF3] disabled:opacity-40"
                    >
                      {copiedKey === 'http' ? <Check className="h-3.5 w-3.5 text-[#6EC494]" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedKey === 'http' ? 'Kopiert' : 'Kopieren'}
                    </button>
                  </div>
                  {webcalUrl && (
                    <button
                      type="button"
                      onClick={() => void copyText('webcal', webcalUrl)}
                      className="text-[11px] text-[#DE6B9C] hover:underline"
                    >
                      {copiedKey === 'webcal' ? 'webcal:// Link kopiert' : 'Stattdessen als webcal:// Link kopieren'}
                    </button>
                  )}
                </>
              ) : (
                <p className="text-xs text-[#A896A3]">
                  Ohne eigenen Heimserver funktioniert die Übertragung oben per QR-Code, Direkt-Teilen (.ics) und 1-Klick Google Kalender sofort auf jedem Gerät.
                </p>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Full Recipe Detail Modal from Calendar Inspector */}
      <RecipeDetailModal
        open={Boolean(inspectSlot)}
        onClose={() => setInspectSlot(null)}
        slot={inspectSlot}
        inventory={inventory}
        unitSystem={unitSystem}
        todayIso={todayIso}
      />
    </div>
  );
});
