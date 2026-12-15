import React, { memo, useEffect, useMemo, useState } from 'react';
import {
  Box,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  Link2,
  Minus,
  Plus,
  RefreshCw,
  Share2,
  ShoppingCart,
  Smartphone,
  Snowflake,
  Tag,
  Thermometer,
  Trash2,
  X,
} from 'lucide-react';
import { MealSlotIconBadge } from '../components/MealSlotIcon';
import { QrCodeBox } from '../components/QrCodeBox';
import { SubTabBar } from '../components/SubTabBar';
import {
  buildCalendarHandoffUrl,
  buildGoogleCalendarEventUrl,
  buildScopedIcsContent,
  buildUpcomingCalendarEvents,
  type CalendarDeviceTarget,
  type CalendarSyncScope,
} from '../lib/calendarSync';
import { formatEur } from '../lib/domain';
import {
  addDaysIso,
  buildIcsCalendar,
  CALENDAR_DAY_MODES,
  calculateRequiredContainers,
  collectThawReminders,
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
import { extractSafeHttpUrl } from '../lib/tasteLearning';
import type {
  CalendarDayEntry,
  CalendarDayMode,
  ComponentKind,
  ComponentStorage,
  CookedComponent,
  DayScheduleType,
  MealPlan,
  PlannedMealSlot,
  ServingsMode,
  UserPreferences,
  WeeklyOffer,
} from '../lib/types';

interface CalendarTabProps {
  todayIso: string;
  serverMode: boolean;
  calendarDays: CalendarDayEntry[];
  cookedComponents: CookedComponent[];
  mealPlan: MealPlan | null;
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

const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

function formatShortGermanDate(iso: string): string {
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}.`;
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

export const CalendarTab: React.FC<CalendarTabProps> = memo(({
  todayIso,
  serverMode,
  calendarDays,
  cookedComponents,
  mealPlan,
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
  const [calendarViewMode, setCalendarViewMode] = useState<'grid' | 'recipes'>('grid');
  const [weeksToShow, setWeeksToShow] = useState<2 | 4>(2);
  const [anchorMonday, setAnchorMonday] = useState(() => startOfWeekIso(todayIso));
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [savingDay, setSavingDay] = useState(false);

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
  const [deviceTarget, setDeviceTarget] = useState<CalendarDeviceTarget>(() => {
    if (typeof navigator === 'undefined') return 'ios';
    const ua = navigator.userAgent.toLowerCase();
    if (/iphone|ipad|ipod/.test(ua)) return 'ios';
    if (/android/.test(ua)) return 'android';
    return 'google';
  });
  const [syncScope, setSyncScope] = useState<CalendarSyncScope>(initialSyncScope);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [feedPath, setFeedPath] = useState<string | null>(null);
  const [feedBusy, setFeedBusy] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [addedOfferId, setAddedOfferId] = useState<string | null>(null);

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

  const [draft, setDraft] = useState<CalendarDayEntry>(
    () => dayMap.get(todayIso) ?? makeDefaultEntry(todayIso, defaultServings)
  );

  useEffect(() => {
    const existing = dayMap.get(selectedDate);
    setDraft(existing ? { ...makeDefaultEntry(selectedDate, defaultServings), ...existing } : makeDefaultEntry(selectedDate, defaultServings));
  }, [selectedDate, dayMap, defaultServings]);

  const usage = useMemo(
    () => summarizeContainerUsage(containers, activeComponents, storageProfile),
    [containers, activeComponents, storageProfile]
  );

  const thawReminders = useMemo(
    () => collectThawReminders(calendarDays, activeComponents, todayIso, 3),
    [calendarDays, activeComponents, todayIso]
  );

  const { dryDeals, freshSteals } = useMemo(
    () => triageStockUpOffers(offers, preferences.selectedStores, storageProfile, stockUpStrategy),
    [offers, preferences.selectedStores, storageProfile, stockUpStrategy]
  );

  const gridDates = useMemo(() => {
    const total = weeksToShow * 7;
    return Array.from({ length: total }, (_, idx) => addDaysIso(anchorMonday, idx));
  }, [anchorMonday, weeksToShow]);

  const thawDates = useMemo(() => new Set(thawReminders.map((r) => r.thawOnIso)), [thawReminders]);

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
    } finally {
      setSavingDay(false);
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
    () => buildUpcomingCalendarEvents(calendarDays, activeComponents, mealPlan, todayIso, syncScope, 12),
    [calendarDays, activeComponents, mealPlan, todayIso, syncScope]
  );

  const handleDownloadIcs = () => {
    const content = buildScopedIcsContent(calendarDays, activeComponents, mealPlan, syncScope);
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
    const content = buildScopedIcsContent(calendarDays, activeComponents, mealPlan, syncScope);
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

  const safeFeedPath = feedPath && feedPath.startsWith('/') ? feedPath : '';
  const fullFeedUrl =
    safeFeedPath && typeof window !== 'undefined' ? `${window.location.origin}${safeFeedPath}` : '';
  const webcalUrl = fullFeedUrl ? fullFeedUrl.replace(/^https?:\/\//i, 'webcal://') : '';
  const qrTargetUrl =
    serverMode && (webcalUrl || fullFeedUrl)
      ? deviceTarget === 'ios' && webcalUrl
        ? webcalUrl
        : fullFeedUrl
      : typeof window !== 'undefined'
        ? buildCalendarHandoffUrl(window.location.origin, syncScope)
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#F5EFF3]/10 pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#F5EFF3]">Küchenkalender &amp; Chargen</h1>
          <p className="mt-1 text-xs text-[#A896A3] tabular-nums">
            {usage.totalUsed}/{usage.totalOwned} Dosen belegt ({usage.primaryVolumeMl} ml) · Gefrierfach{' '}
            <span className={freezerNearFull ? 'text-[#E66A6A]' : 'text-[#CFC1CB]'}>
              {usage.freezerUsed}/{usage.freezerMax} ({STORAGE_TIER_LABELS[storageProfile.freezer]})
            </span>{' '}
            · Standard {defaultServings} {defaultServings === 1 ? 'Person' : 'Personen'} · „Auswärts/Abwesend“ blockt im Wochenplan automatisch Einkäufe
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-[#F5EFF3]/10 bg-[#161119] p-0.5">
            {(
              [
                ['grid', 'Kalender-Raster'],
                ['recipes', 'Tages-Rezepte'],
              ] as const
            ).map(([modeKey, modeLabel]) => (
              <button
                key={modeKey}
                type="button"
                onClick={() => setCalendarViewMode(modeKey)}
                aria-pressed={calendarViewMode === modeKey}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  calendarViewMode === modeKey
                    ? 'bg-[#6D214F] text-[#FAF5F8]'
                    : 'text-[#A896A3] hover:text-[#F5EFF3]'
                }`}
              >
                {modeLabel}
              </button>
            ))}
          </div>
          <div className="inline-flex rounded-lg border border-[#F5EFF3]/10 bg-[#161119] p-0.5">
            {([2, 4] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setWeeksToShow(w)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors tabular-nums ${
                  weeksToShow === w ? 'bg-[#6D214F] text-[#FAF5F8]' : 'text-[#A896A3] hover:text-[#F5EFF3]'
                }`}
              >
                {w} Wochen
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={openSyncModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#C94B82] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#B63E73]"
          >
            <CalendarDays className="h-3.5 w-3.5" />
            Auf Gerät übernehmen
          </button>
        </div>
      </div>

      {thawReminders.length > 0 && (
        <div className="divide-y divide-[#E4B45C]/15 rounded-xl border border-[#E4B45C]/30 bg-[#1D1620]">
          {thawReminders.map((rem) => {
            const isToday = rem.thawOnIso <= todayIso;
            return (
              <div
                key={`${rem.eatOnIso}-${rem.component.id}`}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <Snowflake className="h-4 w-4 shrink-0 text-[#E4B45C]" />
                  <span>
                    <strong className="font-semibold text-[#F0CE86]">
                      {isToday ? 'Heute Abend (19:00) auftauen:' : `Am ${formatShortGermanDate(rem.thawOnIso)} auftauen:`}
                    </strong>{' '}
                    <span className="text-[#F5EFF3]">{rem.component.name}</span>{' '}
                    <span className="text-[#A896A3]">
                      ({rem.component.containerVolumeMl} ml Dose · eingeplant für {formatLongGermanDate(rem.eatOnIso)})
                    </span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleStorage(rem.component)}
                  className="rounded-lg border border-[#E4B45C]/35 px-2.5 py-1 text-xs font-medium text-[#F0CE86] hover:bg-[#E4B45C]/10"
                >
                  In Kühlschrank gelegt
                </button>
              </div>
            );
          })}
        </div>
      )}

      <SubTabBar<CalendarSubTab>
        ariaLabel="Kalender Unterbereiche"
        active={activeSubTab}
        onChange={setActiveSubTab}
        items={[
          {
            key: 'calendar',
            label: 'Kalender & Tage',
            icon: <CalendarDays className="w-3.5 h-3.5" />,
            badge: calendarDays.length || undefined,
          },
          {
            key: 'components',
            label: 'Vorkochen & Dosen',
            icon: <Box className="w-3.5 h-3.5" />,
            badge: activeComponents.length,
          },
          {
            key: 'stockup',
            label: 'Vorrats-Deals & iCal',
            icon: <Tag className="w-3.5 h-3.5" />,
            badge: dryDeals.length + freshSteals.length,
          },
        ]}
      />

      {activeSubTab === 'calendar' && (
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.55fr)_minmax(340px,1fr)]">
        {/* Rolling Calendar Grid */}
        <section className="rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="text-sm font-semibold text-[#F5EFF3] tabular-nums">
              {formatShortGermanDate(gridDates[0])} – {formatShortGermanDate(gridDates[gridDates.length - 1])}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setAnchorMonday((m) => addDaysIso(m, -7))}
                aria-label="Eine Woche zurück"
                className="rounded-lg border border-[#F5EFF3]/10 p-1.5 text-[#CFC1CB] hover:bg-[#161119]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setAnchorMonday(startOfWeekIso(todayIso));
                  setSelectedDate(todayIso);
                }}
                className="rounded-lg border border-[#F5EFF3]/10 px-2.5 py-1 text-xs text-[#CFC1CB] hover:bg-[#161119]"
              >
                Heute
              </button>
              <button
                type="button"
                onClick={() => setAnchorMonday((m) => addDaysIso(m, 7))}
                aria-label="Eine Woche vor"
                className="rounded-lg border border-[#F5EFF3]/10 p-1.5 text-[#CFC1CB] hover:bg-[#161119]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          {calendarViewMode === 'grid' ? (
            <div className="overflow-x-auto">
              <div className="min-w-[540px]">
                <div className="mb-1.5 grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium text-[#A896A3]">
                  {WEEKDAYS.map((wd) => (
                    <div key={wd} className="py-1">
                      {wd}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {gridDates.map((iso) => {
                    const entry = dayMap.get(iso);
                    const plan = planMap.get(iso);
                    const comp = entry?.componentId ? compMap.get(entry.componentId) : undefined;
                    const meta = entry ? getDayModeMeta(entry.dayMode) : null;
                    const isToday = iso === todayIso;
                    const isSelected = iso === selectedDate;
                    const isOff = Boolean(entry?.skipStorageConsumption);
                    const hasShop = Boolean(entry?.hasShopping || entry?.dayMode === 'shopping');
                    const hasThaw = thawDates.has(iso);
                    const disabledForIso = resolveDayDisabledSlotIds(iso, preferences.workSchedule, entry);
                    const disabledIsoSet = new Set(disabledForIso);
                    const daySlots: PlannedMealSlot[] = !isOff
                      ? (entry?.mealSlots?.length ? entry.mealSlots : (plan?.slots ?? [])).filter(
                          (s) => !disabledIsoSet.has(s.slotId)
                        )
                      : [];
                    const mainSlot =
                      daySlots.find((s) => s.slotId === 'dinner') ?? daySlots[daySlots.length - 1];
                    const scheduleType =
                      entry?.dayScheduleType ??
                      plan?.scheduleType ??
                      resolveDayScheduleType(iso, preferences.workSchedule ?? DEFAULT_WORK_SCHEDULE);
                    const headline = isOff
                      ? meta?.shortLabel ?? 'Kein Kochen'
                      : entry?.plannedTitle ||
                        (comp
                          ? `${comp.name}${entry?.freshBase ? ` + ${entry.freshBase}` : ''}`
                          : mainSlot?.title || plan?.mealTitle || '');
                    const showServings = Boolean(!isOff && entry && entry.servings !== defaultServings);
                    const tooltipText =
                      daySlots.length > 0
                        ? `${formatLongGermanDate(iso)}: ${daySlots.map((s) => `${s.label}: ${s.title}`).join(' · ')}`
                        : headline
                          ? `${formatLongGermanDate(iso)}: ${headline}`
                          : formatLongGermanDate(iso);

                    return (
                      <button
                        key={iso}
                        type="button"
                        title={tooltipText}
                        onClick={() => setSelectedDate(iso)}
                        className={`flex min-h-[108px] flex-col justify-between rounded-lg border p-2 text-left transition-colors ${
                          isSelected
                            ? 'border-[#C94B82] bg-[#6D214F]/30'
                            : isToday
                              ? 'border-[#DE6B9C]/55 bg-[#161119]'
                              : isOff
                                ? 'border-[#F5EFF3]/6 bg-[#141017] text-[#A896A3]'
                                : 'border-[#F5EFF3]/8 bg-[#161119] hover:border-[#F5EFF3]/20'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-[11px] tabular-nums">
                          <span className={isToday ? 'font-semibold text-[#DE6B9C]' : 'text-[#CFC1CB]'}>
                            {iso.slice(8, 10)}.{iso.slice(5, 7)}.
                          </span>
                          {daySlots.length > 0 ? (
                            <span className="inline-flex items-center gap-0.5">
                              {daySlots.slice(0, 4).map((slot) => (
                                <MealSlotIconBadge
                                  key={slot.id}
                                  iconKey={slot.iconKey}
                                  size="xs"
                                  title={`${slot.label} (${slot.time}): ${slot.title}`}
                                />
                              ))}
                            </span>
                          ) : (
                            showServings && (
                              <span className="font-medium text-[#E4B45C]">{entry?.servings} P.</span>
                            )
                          )}
                        </div>

                        {daySlots.length > 0 && !isOff ? (
                          <div className="my-1 space-y-0.5">
                            {daySlots.slice(0, 3).map((slot) => {
                              const slotShort =
                                slot.slotType === 'breakfast' || slot.slotId === 'breakfast'
                                  ? 'F'
                                  : slot.slotType === 'lunch' || slot.slotId === 'lunch'
                                    ? 'M'
                                    : slot.slotType === 'dinner' || slot.slotId === 'dinner'
                                      ? 'A'
                                      : slot.label.slice(0, 1).toUpperCase();
                              return (
                                <p
                                  key={slot.id}
                                  className="text-[10.5px] leading-tight text-[#F5EFF3]/90 truncate"
                                >
                                  <span className="text-[#DE6B9C] font-semibold mr-1">{slotShort}:</span>
                                  {slot.title}
                                </p>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="my-1 line-clamp-2 text-[11px] leading-snug text-[#F5EFF3]/90">
                            {headline || <span className="text-[#6F5F6B]">—</span>}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px]">
                          {scheduleType !== 'workday' && !isOff && (
                            <span className="text-[#6EC494]">{DAY_SCHEDULE_LABELS[scheduleType].short}</span>
                          )}
                          {meta && entry && entry.dayMode !== 'normal' && (
                            <span className={`font-medium ${meta.toneClass}`}>{meta.shortLabel}</span>
                          )}
                          {hasShop && entry?.dayMode !== 'shopping' && (
                            <span className="text-[#90C2F0]">
                              {(() => {
                                const tm = tripByDate.get(iso);
                                return tm
                                  ? `Einkauf ${tm.index + 1} (${tm.trip.itemKeys.length})`
                                  : 'Einkauf';
                              })()}
                            </span>
                          )}
                          {hasThaw && <span className="text-[#E4B45C]">Auftauen</span>}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-2 max-h-[620px] overflow-y-auto pr-1">
              {gridDates.map((iso) => {
                const entry = dayMap.get(iso);
                const plan = planMap.get(iso);
                const comp = entry?.componentId ? compMap.get(entry.componentId) : undefined;
                const meta = entry ? getDayModeMeta(entry.dayMode) : null;
                const isToday = iso === todayIso;
                const isSelected = iso === selectedDate;
                const isOff = Boolean(entry?.skipStorageConsumption);
                const hasShop = Boolean(entry?.hasShopping || entry?.dayMode === 'shopping');
                const hasThaw = thawDates.has(iso);
                const disabledForIso = resolveDayDisabledSlotIds(iso, preferences.workSchedule, entry);
                const disabledIsoSet = new Set(disabledForIso);
                const daySlots: PlannedMealSlot[] = !isOff
                  ? (entry?.mealSlots?.length ? entry.mealSlots : (plan?.slots ?? [])).filter(
                      (s) => !disabledIsoSet.has(s.slotId)
                    )
                  : [];
                const scheduleType =
                  entry?.dayScheduleType ??
                  plan?.scheduleType ??
                  resolveDayScheduleType(iso, preferences.workSchedule ?? DEFAULT_WORK_SCHEDULE);
                const fallbackTitle = isOff
                  ? meta?.shortLabel ?? 'Kein Kochen / Weg'
                  : entry?.plannedTitle ||
                    (comp
                      ? `${comp.name}${entry?.freshBase ? ` + ${entry.freshBase}` : ''}`
                      : plan?.mealTitle || '');

                const tripMeta = tripByDate.get(iso);

                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => setSelectedDate(iso)}
                    className={`w-full rounded-lg border p-3 text-left transition-colors space-y-2 ${
                      isSelected
                        ? 'border-[#C94B82] bg-[#6D214F]/25'
                        : isToday
                          ? 'border-[#DE6B9C]/50 bg-[#161119]'
                          : 'border-[#F5EFF3]/10 bg-[#161119] hover:border-[#F5EFF3]/22'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className={`font-semibold ${isToday ? 'text-[#DE6B9C]' : 'text-[#F5EFF3]'}`}>
                        {formatLongGermanDate(iso)}
                        {isToday ? ' · Heute' : ''}
                      </span>
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        {scheduleType !== 'workday' && !isOff && (
                          <span className="text-[#6EC494]">{DAY_SCHEDULE_LABELS[scheduleType].short}</span>
                        )}
                        {meta && entry && entry.dayMode !== 'normal' && (
                          <span className={`font-medium ${meta.toneClass}`}>{meta.shortLabel}</span>
                        )}
                        {hasShop && (
                          <span className="text-[#90C2F0]">
                            {tripMeta
                              ? `Einkauf ${tripMeta.index + 1} (${tripMeta.trip.freshCount} frisch · ${formatEur(tripMeta.trip.estimatedEur)})`
                              : 'Einkaufstag'}
                          </span>
                        )}
                        {hasThaw && <span className="text-[#E4B45C]">Auftauen</span>}
                      </div>
                    </div>

                    {tripMeta && (
                      <p className="text-[11px] text-[#90C2F0] leading-snug">
                        <ShoppingCart className="w-3 h-3 inline mr-1 -mt-0.5" />
                        Einkauf {tripMeta.index + 1} ({tripMeta.trip.stores.join(', ') || 'Markt'}):{' '}
                        {tripMeta.trip.itemKeys.length} Artikel ({tripMeta.trip.freshCount} frisch)
                        {tripMeta.trip.reason ? ` · ${tripMeta.trip.reason}` : ''}
                      </p>
                    )}

                    {daySlots.length > 0 && !isOff ? (
                      <div className="space-y-1.5">
                        {daySlots.map((slot) => (
                          <div key={slot.id} className="flex items-start gap-2 text-xs">
                            <MealSlotIconBadge iconKey={slot.iconKey} size="xs" />
                            <div className="min-w-0 flex-1">
                              <p className="text-[#F5EFF3] font-medium leading-snug">
                                <span className="text-[#CFC1CB]">{slot.label} ({slot.time}):</span> {slot.title}
                              </p>
                              {(slot.prepTime || slot.usedFromPantry.length > 0 || slot.buyItems.length > 0) && (
                                <p className="text-[11px] text-[#A896A3] mt-0.5">
                                  {[
                                    slot.prepTime,
                                    slot.usedFromPantry.length > 0 ? `Vorrat: ${slot.usedFromPantry.join(', ')}` : '',
                                    slot.buyItems.length > 0 ? `Einkauf: ${slot.buyItems.join(', ')}` : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </p>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-[#CFC1CB]">
                        {fallbackTitle || 'Noch kein Rezept eingeplant'}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Selected Day Editor */}
        <section className="rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-4">
          <form onSubmit={handleSaveCurrentDay} className="space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-[#F5EFF3]/10 pb-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-[#F5EFF3]">{formatLongGermanDate(selectedDate)}</h2>
                <p className="mt-0.5 text-xs text-[#A896A3]">
                  {(() => {
                    if (draft.skipStorageConsumption) {
                      return 'Kein Kochen / Vorräte bleiben unangetastet';
                    }
                    const disabledHdr = new Set(
                      resolveDayDisabledSlotIds(selectedDate, preferences.workSchedule, draft)
                    );
                    const hdrSlots = (
                      draft.mealSlots?.length ? draft.mealSlots : selectedPlanDay?.slots ?? []
                    ).filter((s) => !disabledHdr.has(s.slotId));
                    if (hdrSlots.length > 0) {
                      return hdrSlots.map((s) => `${s.label}: ${s.title}`).join(' · ');
                    }
                    return selectedPlanDay?.mealTitle
                      ? `Wochenplan: ${selectedPlanDay.mealTitle}`
                      : 'Tages-Regeln für Planung & Kalender-Sync';
                  })()}
                </p>
              </div>
              {hasExistingOverride && (
                <button
                  type="button"
                  onClick={() => void onDeleteDay(selectedDate)}
                  className="text-xs text-[#A896A3] hover:text-[#E66A6A] shrink-0"
                >
                  Zurücksetzen
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-[#CFC1CB]">Tages-Typ</span>
              <div className="grid grid-cols-2 gap-1.5">
                {CALENDAR_DAY_MODES.map((m) => {
                  const active = draft.dayMode === m.mode;
                  return (
                    <button
                      key={m.mode}
                      type="button"
                      onClick={() => handleModePick(m.mode)}
                      className={`rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                        active
                          ? 'border-[#C94B82] bg-[#6D214F]/55 font-medium text-[#FAF5F8]'
                          : 'border-[#F5EFF3]/10 bg-[#161119] text-[#CFC1CB] hover:border-[#F5EFF3]/22'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-[#A896A3]">{getDayModeMeta(draft.dayMode).hint}</p>
            </div>

            {!draft.skipStorageConsumption && (
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-[#CFC1CB]">Arbeits-/Zeit-Rhythmus</span>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1">
                  {(['workday', 'homeoffice', 'flexible_focus', 'free', 'shift_busy'] as DayScheduleType[]).map((st) => {
                    const effectiveSt =
                      draft.dayScheduleType ??
                      selectedPlanDay?.scheduleType ??
                      resolveDayScheduleType(selectedDate, preferences.workSchedule ?? DEFAULT_WORK_SCHEDULE);
                    const active = effectiveSt === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setDraft((p) => ({ ...p, dayScheduleType: st }))}
                        className={`rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                          active
                            ? 'border-[#6EC494]/60 bg-[#6EC494]/15 text-[#6EC494]'
                            : 'border-[#F5EFF3]/10 bg-[#161119] text-[#A896A3] hover:text-[#F5EFF3]'
                        }`}
                      >
                        {DAY_SCHEDULE_LABELS[st].short}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {!draft.skipStorageConsumption && (() => {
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
              const visiblePlannedSlots = (
                draft.mealSlots?.length ? draft.mealSlots : selectedPlanDay?.slots ?? []
              ).filter((s) => !disabledSet.has(s.slotId));

              return (
                <div className="space-y-2 rounded-lg border border-[#F5EFF3]/10 bg-[#161119] p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#F5EFF3]">
                      Essenszeiten für diesen Tag
                    </span>
                    <span className="text-[10px] text-[#A896A3]">
                      {configuredSlots.length - disabledSet.size}/{configuredSlots.length} aktiv
                    </span>
                  </div>

                  {configuredSlots.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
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
                            className={`h-7 px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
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
                  )}

                  {visiblePlannedSlots.length > 0 && (
                    <div className="space-y-1.5 pt-1 border-t border-[#F5EFF3]/8">
                      {visiblePlannedSlots.map((slot) => (
                        <div
                          key={slot.id}
                          className="flex items-start justify-between gap-2 rounded-md border border-[#F5EFF3]/8 bg-[#120F14] px-2.5 py-2"
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            <MealSlotIconBadge iconKey={slot.iconKey} size="sm" />
                            <div className="min-w-0">
                              <p className="text-[11px] font-medium text-[#F5EFF3] truncate">
                                {slot.label} · {slot.time} — {slot.title}
                              </p>
                              {slot.whyGoodForSlot && (
                                <p className="text-[10px] text-[#A896A3] line-clamp-2">{slot.whyGoodForSlot}</p>
                              )}
                              {(() => {
                                const safeSlotUrl = extractSafeHttpUrl(slot.sourceUrl);
                                if (!safeSlotUrl) return null;
                                return (
                                  <a
                                    href={safeSlotUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[10px] text-[#DE6B9C] hover:underline mt-0.5"
                                  >
                                    <ExternalLink className="h-2.5 w-2.5" />
                                    {slot.sourceTitle || 'Originalrezept'}
                                  </a>
                                );
                              })()}
                            </div>
                          </div>
                          {draft.mealSlots?.length ? (
                            <button
                              type="button"
                              onClick={() =>
                                setDraft((p) => ({
                                  ...p,
                                  mealSlots: (p.mealSlots ?? []).filter((s) => s.id !== slot.id),
                                }))
                              }
                              aria-label={`${slot.title} entfernen`}
                              className="p-1 text-[#A896A3] hover:text-[#E66A6A] shrink-0"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#F5EFF3]">
              <input
                type="checkbox"
                checked={draft.skipStorageConsumption}
                onChange={(e) => setDraft((p) => ({ ...p, skipStorageConsumption: e.target.checked }))}
                className="h-4 w-4 accent-[#C94B82]"
              />
              Keinen Vorrat verbrauchen / nicht kochen
            </label>

            {!draft.skipStorageConsumption && (
              <div className="space-y-3 border-t border-[#F5EFF3]/10 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#CFC1CB]">Portionen</span>
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 4].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setDraft((p) => ({ ...p, servings: n }))}
                        className={`rounded-md border px-2 py-1 text-xs tabular-nums ${
                          draft.servings === n
                            ? 'border-[#C94B82] bg-[#6D214F]/55 text-[#FAF5F8]'
                            : 'border-[#F5EFF3]/10 bg-[#161119] text-[#A896A3]'
                        }`}
                      >
                        {n} P.
                      </button>
                    ))}
                    <div className="inline-flex items-center rounded-md border border-[#F5EFF3]/12 bg-[#161119]">
                      <button
                        type="button"
                        aria-label="Eine Portion weniger"
                        onClick={() => setDraft((p) => ({ ...p, servings: Math.max(1, p.servings - 1) }))}
                        className="px-2 py-1 text-[#CFC1CB] hover:text-white"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="min-w-[24px] text-center text-xs font-semibold tabular-nums">{draft.servings}</span>
                      <button
                        type="button"
                        aria-label="Eine Portion mehr"
                        onClick={() => setDraft((p) => ({ ...p, servings: Math.min(12, p.servings + 1) }))}
                        className="px-2 py-1 text-[#CFC1CB] hover:text-white"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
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
                        className={`rounded-md px-2 py-1.5 text-[11px] font-medium ${
                          draft.servingsMode === val ? 'bg-[#6D214F] text-[#FAF5F8]' : 'text-[#A896A3]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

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
                    className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2.5 py-2 text-xs text-[#F5EFF3]"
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
                      className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2.5 py-2 text-xs text-[#F5EFF3] placeholder:text-[#7F6E7B]"
                    />
                  </label>
                  {linkedComp && linkedComp.suggestedBases.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5 text-[11px]">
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

                <div className="grid grid-cols-[1fr_96px] gap-2">
                  <label className="block space-y-1 text-xs">
                    <span className="text-[#A896A3]">Eigener Titel (optional)</span>
                    <input
                      type="text"
                      value={draft.plannedTitle ?? ''}
                      onChange={(e) => setDraft((p) => ({ ...p, plannedTitle: e.target.value }))}
                      placeholder="z. B. Chili-Soße kochen"
                      className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2.5 py-2 text-xs text-[#F5EFF3] placeholder:text-[#7F6E7B]"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span className="text-[#A896A3]">Uhrzeit</span>
                    <input
                      type="time"
                      value={draft.cookTime ?? ''}
                      onChange={(e) => setDraft((p) => ({ ...p, cookTime: e.target.value }))}
                      className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2 py-2 text-xs text-[#F5EFF3] tabular-nums"
                    />
                  </label>
                </div>
              </div>
            )}

            <div className="space-y-2.5 border-t border-[#F5EFF3]/10 pt-3">
              {(() => {
                const selectedTripMeta = tripByDate.get(selectedDate);
                if (!selectedTripMeta) return null;
                const { trip, index } = selectedTripMeta;
                const tripItems = (mealPlan?.plannedShoppingList ?? []).filter(
                  (it) => it.plannedTripId === trip.id || it.plannedBuyDate === selectedDate
                );
                return (
                  <div className="rounded-lg border border-[#90C2F0]/35 bg-[#90C2F0]/[0.06] p-2.5 space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between gap-2 text-[#90C2F0] font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
                        Einkauf {index + 1} · {trip.itemKeys.length} Artikel ({trip.freshCount} frisch)
                      </span>
                      <span className="text-[#6EC494] tabular-nums">{formatEur(trip.estimatedEur)}</span>
                    </div>
                    <p className="text-[#CFC1CB] leading-snug">
                      {trip.stores.length > 0 ? `${trip.stores.join(', ')} · ` : ''}
                      {trip.reason}
                    </p>
                    {tripItems.length > 0 && (
                      <p className="text-[#A896A3] leading-snug">
                        Artikel: {tripItems.slice(0, 6).map((it) => it.productLabel || it.name).join(', ')}
                        {tripItems.length > 6 ? ` (+${tripItems.length - 6} weitere)` : ''}
                      </p>
                    )}
                    {trip.freshnessWarning && (
                      <p className="text-[#E4B45C] leading-snug">{trip.freshnessWarning}</p>
                    )}
                  </div>
                );
              })()}
              <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#F5EFF3]">
                <input
                  type="checkbox"
                  checked={Boolean(draft.hasShopping)}
                  onChange={(e) => setDraft((p) => ({ ...p, hasShopping: e.target.checked }))}
                  className="h-4 w-4 accent-[#C94B82]"
                />
                Einkauf an diesem Tag eintragen
              </label>
              {draft.hasShopping && (
                <div className="grid grid-cols-[1fr_96px] gap-2">
                  <select
                    value={draft.shoppingStore ?? ''}
                    onChange={(e) => setDraft((p) => ({ ...p, shoppingStore: e.target.value }))}
                    className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2.5 py-2 text-xs text-[#F5EFF3]"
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
                    className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2 py-2 text-xs text-[#F5EFF3] tabular-nums"
                  />
                </div>
              )}

              <label className="block space-y-1 text-xs">
                <span className="text-[#A896A3]">Notiz (optional)</span>
                <input
                  type="text"
                  value={draft.note ?? ''}
                  onChange={(e) => setDraft((p) => ({ ...p, note: e.target.value }))}
                  placeholder="z. B. spät zuhause, nur 10 Min. Zeit"
                  className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2.5 py-2 text-xs text-[#F5EFF3] placeholder:text-[#7F6E7B]"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={savingDay}
              className="w-full rounded-lg bg-[#C94B82] py-2.5 text-xs font-semibold text-white hover:bg-[#B63E73] disabled:opacity-50"
            >
              {savingDay ? 'Speichere …' : 'Tag speichern'}
            </button>
          </form>
        </section>
      </div>
      )}

      {/* Batch-Prep Components */}
      {activeSubTab === 'components' && (
        <section className="rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-4">
          <div className="flex items-center justify-between gap-2 border-b border-[#F5EFF3]/10 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-[#F5EFF3]">Vorgekochte Chargen & Dosen</h2>
              <p className="mt-0.5 text-xs text-[#A896A3] tabular-nums">
                Kühlschrank {usage.fridgeUsed}/{usage.fridgeMax} · Gefrierfach{' '}
                <span className={freezerNearFull ? 'text-[#E66A6A]' : undefined}>
                  {usage.freezerUsed}/{usage.freezerMax}
                </span>{' '}
                · Frei: {usage.totalFree} von {usage.totalOwned}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowNewBatch((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-3 py-1.5 text-xs font-medium text-[#F5EFF3] hover:border-[#DE6B9C]/50"
            >
              <Plus className="h-3.5 w-3.5" />
              Neue Charge
            </button>
          </div>

          {showNewBatch && (
            <form onSubmit={handleCreateBatch} className="mt-3 space-y-2.5 rounded-lg border border-[#F5EFF3]/10 bg-[#161119] p-3">
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={batchName}
                  onChange={(e) => setBatchName(e.target.value)}
                  placeholder="z. B. Bolognese, Thai-Curry"
                  className="col-span-2 rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2.5 py-2 text-xs text-[#F5EFF3] placeholder:text-[#7F6E7B]"
                />
                <select
                  value={batchKind}
                  onChange={(e) => handleKindChange(e.target.value as ComponentKind)}
                  className="rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2 py-2 text-xs text-[#F5EFF3]"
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
                  className="rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2 py-2 text-xs text-[#F5EFF3]"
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
                  className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2 py-1.5 text-xs text-[#F5EFF3]"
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
                className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2.5 py-1.5 text-xs text-[#F5EFF3] placeholder:text-[#7F6E7B]"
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
            <p className="py-6 text-center text-xs text-[#A896A3]">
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

      {/* Deterministic Stock-Up Offer Triage & iCal */}
      {activeSubTab === 'stockup' && (
        <div className="space-y-6">
        <section className="rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-4">
          <div className="border-b border-[#F5EFF3]/10 pb-3">
            <h2 className="text-sm font-semibold text-[#F5EFF3]">Vorrats-Angebote (vorgefiltert)</h2>
            <p className="mt-0.5 text-xs text-[#A896A3]">
              Trockenvorrat: {STORAGE_TIER_LABELS[storageProfile.dry]} (ab −{stockUpStrategy.minDryDiscountPercent} %) ·
              Frische-Ausnahmen ab −{stockUpStrategy.minFreshDiscountPercent} %
            </p>
          </div>

          <div className="mt-3 space-y-4">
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
                <span>Planungs-Budget & Monatsreserve</span>
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showBudgetHint ? 'rotate-180' : ''}`} />
              </button>
              {showBudgetHint && (
                <p className="mt-1 text-[11px] leading-relaxed text-[#A896A3] tabular-nums">
                  Die Wochenplanung prüft immer die nächsten 7 Tage im Detail plus Hinweise aus Woche 2 automatisch im
                  optimalen Kontextbereich deines lokalen Modells. Monatliche Reserve für günstige Vorratskäufe (
                  {stockUpStrategy.monthlyReservePercent} %): <span className="text-[#F5EFF3]">{formatEur(reserveEur)}</span>.
                  Werte kannst du unter Einstellungen anpassen.
                </p>
              )}
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#F5EFF3]">Kalender auf Geräte übernehmen</h2>
            <p className="mt-0.5 text-xs text-[#A896A3]">
              1-Klick für Google Kalender, Direkt-Teilen in Apple/Android Kalender oder QR-Code fürs Smartphone.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleShareOrOpenIcs()}
              className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
            >
              <Share2 className="w-3.5 h-3.5 text-[#DE6B9C]" />
              Direkt in Kalender (.ics)
            </button>
            <button
              type="button"
              onClick={openSyncModal}
              className="h-9 px-3.5 rounded-lg bg-[#C94B82] hover:bg-[#B63E73] text-xs font-semibold text-white inline-flex items-center gap-1.5"
            >
              <CalendarDays className="w-3.5 h-3.5" />
              Geräte-Assistent öffnen
            </button>
          </div>
        </section>
        </div>
      )}

      {/* Device-First Calendar Setup Modal */}
      {syncOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Kalender auf Gerät einrichten"
        >
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[#F5EFF3]/12 bg-[#161119] p-5 text-[#F5EFF3] space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-[#F5EFF3]/10 pb-3">
              <div>
                <h2 className="text-base font-semibold">Kalender auf Handy &amp; PC übernehmen</h2>
                <p className="mt-0.5 text-xs text-[#A896A3]">
                  Wähle dein Zielgerät und übertrage Kochen, Einkaufen &amp; Auftauen (19:00 Uhr) mit einem Tipp.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSyncOpen(false)}
                aria-label="Schließen"
                className="rounded-lg border border-[#F5EFF3]/10 p-1.5 text-[#CFC1CB] hover:bg-[#1D1620]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Step 1: Device Target */}
            <div className="space-y-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A896A3]">
                1. Gerät / Kalender-App wählen
              </span>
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
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setDeviceTarget(key)}
                      className={`rounded-xl border px-3 py-2.5 text-left text-xs font-medium flex items-center gap-2 transition-colors ${
                        active
                          ? 'border-[#C94B82] bg-[#6D214F]/45 text-[#FAF5F8]'
                          : 'border-[#F5EFF3]/10 bg-[#1D1620] text-[#CFC1CB] hover:border-[#F5EFF3]/25'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0 text-[#DE6B9C]" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Scope Filter */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A896A3]">
                  2. Welche Termine?
                </span>
                <span className="text-[11px] text-[#CFC1CB] tabular-nums">
                  {upcomingEvents.length} anstehende Termine
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['all', 'Alle Termine'],
                    ['cooking_only', 'Nur Kochen & Batch'],
                    ['shopping_thaw', 'Nur Einkauf & Auftauen'],
                  ] as Array<[CalendarSyncScope, string]>
                ).map(([scopeKey, label]) => (
                  <button
                    key={scopeKey}
                    type="button"
                    onClick={() => setSyncScope(scopeKey)}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                      syncScope === scopeKey
                        ? 'border-[#C94B82] bg-[#6D214F]/45 text-[#FAF5F8]'
                        : 'border-[#F5EFF3]/10 bg-[#1D1620] text-[#A896A3] hover:text-[#F5EFF3]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Step 3: Action + QR */}
            <div className="grid gap-4 sm:grid-cols-[1fr_auto] items-start rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-4">
              <div className="space-y-3 min-w-0">
                <h3 className="text-sm font-semibold text-[#F5EFF3]">
                  {deviceTarget === 'ios' && 'In Apple Kalender (iPhone / iPad) übernehmen'}
                  {deviceTarget === 'android' && 'Auf Android in Google Kalender / ICSx5 übernehmen'}
                  {deviceTarget === 'google' && 'Direkt in Google Kalender eintragen'}
                  {deviceTarget === 'desktop' && 'In Mac Kalender, Outlook oder Thunderbird öffnen'}
                </h3>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleShareOrOpenIcs()}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#C94B82] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#B63E73]"
                  >
                    <Share2 className="h-4 w-4" />
                    Direkt an Kalender-App senden
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadIcs}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5EFF3]/12 bg-[#161119] px-3.5 py-2.5 text-xs font-medium text-[#F5EFF3] hover:border-[#C94B82]/50"
                  >
                    <Download className="h-3.5 w-3.5 text-[#DE6B9C]" />
                    .ics laden
                  </button>
                  {serverMode && webcalUrl && (
                    <a
                      href={webcalUrl}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#6EC494]/40 bg-[#6EC494]/10 px-3.5 py-2.5 text-xs font-semibold text-[#A3E3BE] hover:bg-[#6EC494]/20"
                    >
                      <CalendarDays className="h-3.5 w-3.5" />
                      1-Klick Live-Abo
                    </a>
                  )}
                </div>

                {shareFeedback && (
                  <p className="text-xs text-[#6EC494]">{shareFeedback}</p>
                )}

                {deviceTarget === 'ios' && (
                  <p className="text-[11px] text-[#CFC1CB] leading-relaxed">
                    Tipp: Öffne auf dem iPhone den QR-Code rechts oder tippe auf „Direkt an Kalender-App senden“ und wähle <strong className="text-[#F5EFF3]">Kalender</strong> — alle ausgewählten Termine werden sofort vorgeschlagen.
                  </p>
                )}
                {deviceTarget === 'android' && (
                  <p className="text-[11px] text-[#CFC1CB] leading-relaxed">
                    Öffne die .ics-Datei auf deinem Android-Gerät (mit Google Kalender) oder nutze unten die 1-Klick-Termine für Google Kalender ohne Datei-Import.
                  </p>
                )}
                {deviceTarget === 'google' && (
                  <p className="text-[11px] text-[#CFC1CB] leading-relaxed">
                    Einzelne Termine kannst du unten mit einem Klick direkt öffnen — oder lade die .ics-Datei in Google Kalender unter <strong className="text-[#F5EFF3]">Einstellungen → Importieren &amp; Exportieren</strong> hoch.
                  </p>
                )}
                {deviceTarget === 'desktop' && (
                  <p className="text-[11px] text-[#CFC1CB] leading-relaxed">
                    Doppelklicke auf die heruntergeladene .ics-Datei — Apple Kalender, Outlook und Thunderbird importieren die Termine automatisch.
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

            {/* Google Calendar 1-Click Event List */}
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

            {/* Live Server Feed Section */}
            <div className="space-y-2.5 rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold">Dauerhafter Heimserver-Abo-Link (automatische Updates)</p>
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
        </div>
      )}
    </div>
  );
});
