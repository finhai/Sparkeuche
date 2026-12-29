import { cleanOfferDisplayName, formatEur } from './domain';
import { addDaysIso, buildIcsCalendar, type CalendarIcsOptions } from './plannerLogic';
import type { CalendarDayEntry, CookedComponent, InventoryItem, MealPlan, MealSlotIconKey } from './types';

export type CalendarSyncScope = 'all' | 'shopping_thaw' | 'cooking_only';
export type CalendarDeviceTarget = 'ios' | 'android' | 'google' | 'desktop';

export interface DetectedCalendarDevice {
  target: CalendarDeviceTarget;
  label: string;
}

export interface CalendarFeedQueryOptions {
  includeAlarms: boolean;
  includeExpiry: boolean;
  includeCookAlarms: boolean;
}

export interface UpcomingCalendarEvent {
  id: string;
  kind: 'cook' | 'shop' | 'thaw' | 'expiry' | 'off';
  dateIso: string;
  startTime: string;
  durationMinutes: number;
  allDay?: boolean;
  title: string;
  description: string;
  slotIconKey?: MealSlotIconKey;
  slotLabel?: string;
}

const PREVIEW_EXPIRY_SKIP_CATEGORIES = new Set([
  'Gewürze & Öl',
  'Konserven & Trockenvorrat',
  'Backzutaten',
  'Haushalt',
  'Pflege & Drogerie',
  'Non-Food',
]);

export function detectCalendarDeviceTarget(userAgent?: string): DetectedCalendarDevice {
  const ua = (
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')
  ).toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) {
    return {
      target: 'ios',
      label: /ipad/.test(ua) ? 'iPad (Apple Kalender)' : 'iPhone (Apple Kalender)',
    };
  }
  if (/android/.test(ua)) {
    return { target: 'android', label: 'Android-Gerät' };
  }
  if (/macintosh|mac os x/.test(ua)) {
    return { target: 'desktop', label: 'Mac (Apple Kalender / Outlook)' };
  }
  if (/windows/.test(ua)) {
    return { target: 'desktop', label: 'Windows-PC (Outlook / Thunderbird)' };
  }
  if (/linux/.test(ua)) {
    return { target: 'desktop', label: 'Linux-Desktop (Thunderbird / Kalender)' };
  }
  return { target: 'desktop', label: 'Desktop-Gerät' };
}

export function buildCalendarFeedUrl(
  origin: string,
  feedPath: string,
  scope: CalendarSyncScope,
  opts: CalendarFeedQueryOptions
): string {
  const safePath = feedPath && feedPath.startsWith('/') ? feedPath : '';
  if (!safePath) return '';
  const base = `${origin.replace(/\/+$/, '')}${safePath}`;
  const params = new URLSearchParams();
  if (scope !== 'all') params.set('scope', scope);
  params.set('alerts', opts.includeAlarms ? '1' : '0');
  params.set('expiry', opts.includeExpiry && scope !== 'cooking_only' ? '1' : '0');
  if (opts.includeCookAlarms && scope !== 'shopping_thaw') {
    params.set('cook_alerts', '1');
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export function isLocalLanOrigin(origin: string): boolean {
  if (!origin) return false;
  try {
    const { hostname } = new URL(origin);
    const low = hostname.toLowerCase();
    return (
      low === 'localhost' ||
      low === '127.0.0.1' ||
      low.endsWith('.local') ||
      low.endsWith('.lan') ||
      low.endsWith('.home.arpa') ||
      /^10\./.test(low) ||
      /^192\.168\./.test(low) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(low)
    );
  } catch {
    return false;
  }
}

export function filterCalendarPayloadByScope(
  calendarDays: CalendarDayEntry[],
  mealPlan: MealPlan | null,
  scope: CalendarSyncScope
): { days: CalendarDayEntry[]; mealPlan: MealPlan | null } {
  if (scope === 'all') {
    return { days: calendarDays, mealPlan };
  }
  if (scope === 'shopping_thaw') {
    const days = calendarDays
      .filter((d) => d.hasShopping || d.dayMode === 'shopping' || Boolean(d.componentId && d.needsThawReminder !== false))
      .map((d) => ({
        ...d,
        plannedTitle: '',
        skipStorageConsumption: false,
        dayMode: d.hasShopping || d.dayMode === 'shopping' ? 'shopping' : d.dayMode,
      })) as CalendarDayEntry[];
    return { days, mealPlan: null };
  }
  // cooking_only
  const days = calendarDays.map((d) => ({
    ...d,
    hasShopping: false,
    dayMode: d.dayMode === 'shopping' ? 'normal' : d.dayMode,
  })) as CalendarDayEntry[];
  return { days, mealPlan };
}

export function buildScopedIcsContent(
  calendarDays: CalendarDayEntry[],
  cookedComponents: CookedComponent[],
  mealPlan: MealPlan | null,
  scope: CalendarSyncScope,
  options: CalendarIcsOptions = {}
): string {
  const filtered = filterCalendarPayloadByScope(calendarDays, mealPlan, scope);
  const calendarName =
    options.calendarName ??
    (scope === 'shopping_thaw'
      ? 'SparKüche · Wichtiges'
      : scope === 'cooking_only'
        ? 'SparKüche · Kochen'
        : 'SparKüche');
  return buildIcsCalendar(filtered.days, cookedComponents, filtered.mealPlan, {
    ...options,
    calendarName,
    includeShoppingThaw: scope !== 'cooking_only',
    includeExpiry: Boolean(options.includeExpiry) && scope !== 'cooking_only',
  });
}

function normalizeTime(raw: string | undefined, fallback: string): string {
  if (raw && /^\d{1,2}:\d{2}$/.test(raw.trim())) {
    const [h, m] = raw.trim().split(':');
    return `${h.padStart(2, '0')}:${m}`;
  }
  return fallback;
}

export function buildUpcomingCalendarEvents(
  calendarDays: CalendarDayEntry[],
  cookedComponents: CookedComponent[],
  mealPlan: MealPlan | null,
  todayIso: string,
  scope: CalendarSyncScope = 'all',
  maxEvents = 12,
  inventoryItems?: InventoryItem[],
  includeExpiry = false
): UpcomingCalendarEvent[] {
  const filtered = filterCalendarPayloadByScope(calendarDays, mealPlan, scope);
  const compById = new Map(cookedComponents.map((c) => [c.id, c]));
  const dayByDate = new Map(filtered.days.map((d) => [d.dateIso, d]));
  const planByDate = new Map((filtered.mealPlan?.days ?? []).map((d) => [d.dateIso, d]));
  const tripByDate = new Map((mealPlan?.shoppingTrips ?? []).map((t) => [t.dateIso, t]));
  const expiryByDate = new Map<string, string[]>();
  if (includeExpiry && scope !== 'cooking_only' && inventoryItems?.length && /^\d{4}-\d{2}-\d{2}$/.test(todayIso)) {
    const cutoffIso = addDaysIso(todayIso, 7);
    for (const item of inventoryItems) {
      const exp = (item.expiresAt || '').trim().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(exp)) continue;
      if (PREVIEW_EXPIRY_SKIP_CATEGORIES.has((item.category || '').trim())) continue;
      if (exp < todayIso || exp > cutoffIso) continue;
      const name = (item.name || '').trim();
      if (!name) continue;
      const list = expiryByDate.get(exp) ?? [];
      if (!list.includes(name)) {
        list.push(name);
        expiryByDate.set(exp, list);
      }
    }
  }
  const allDates = Array.from(
    new Set([...dayByDate.keys(), ...planByDate.keys(), ...expiryByDate.keys()])
  )
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= todayIso)
    .sort();

  const events: UpcomingCalendarEvent[] = [];

  for (const dateIso of allDates) {
    const entry = dayByDate.get(dateIso);
    const planDay = planByDate.get(dateIso);

    if (entry?.hasShopping || entry?.dayMode === 'shopping') {
      const trip = tripByDate.get(dateIso);
      const store = trip?.stores.length
        ? trip.stores.join(', ')
        : entry.shoppingStore || planDay?.storeHint || 'Supermarkt';
      const tripItems = trip
        ? (mealPlan?.plannedShoppingList ?? []).filter(
            (it) => it.plannedTripId === trip.id || it.plannedBuyDate === dateIso
          )
        : [];
      const descParts: string[] = [];
      if (trip) {
        descParts.push(
          `${trip.itemKeys.length} Artikel (${trip.freshCount} frisch${
            trip.pantryCount > 0 ? `, ${trip.pantryCount} Vorrat/TK` : ''
          })`
        );
        if (trip.estimatedEur > 0) descParts.push(`ca. ${formatEur(trip.estimatedEur)}`);
        if (trip.reason) descParts.push(trip.reason);
        if (tripItems.length > 0) {
          const preview = tripItems
            .slice(0, 6)
            .map((it) => cleanOfferDisplayName(it.productLabel || it.name))
            .join(', ');
          descParts.push(`Kaufen: ${preview}${tripItems.length > 6 ? ' …' : ''}`);
        }
      }
      if (entry.note && (!trip || !entry.note.includes('Wochenplan'))) {
        descParts.push(entry.note);
      }
      events.push({
        id: `shop-${dateIso}`,
        kind: 'shop',
        dateIso,
        startTime: normalizeTime(entry.shoppingTime, '17:00'),
        durationMinutes: 45,
        title: trip
          ? `Einkauf: ${store} (${trip.itemKeys.length} Art.${trip.estimatedEur > 0 ? ` · ca. ${formatEur(trip.estimatedEur)}` : ''})`
          : `Einkaufen: ${store}`,
        description: descParts.length > 0 ? descParts.join(' · ') : entry.note || 'Einkaufsliste in SparKüche öffnen.',
      });
    }

    const expNames = expiryByDate.get(dateIso);
    if (expNames && expNames.length > 0) {
      const preview =
        expNames.slice(0, 4).join(', ') +
        (expNames.length > 4 ? ` (+${expNames.length - 4})` : '');
      events.push({
        id: `expiry-${dateIso}`,
        kind: 'expiry',
        dateIso,
        startTime: '09:00',
        durationMinutes: 15,
        title: `Bald verbrauchen (${expNames.length}): ${preview}`,
        description: `Bitte zeitnah einplanen oder einfrieren: ${expNames.join(', ')}`,
      });
    }

    if (scope !== 'shopping_thaw') {
      if (entry?.skipStorageConsumption || entry?.dayMode === 'away' || entry?.dayMode === 'eating_out') {
        events.push({
          id: `off-${dateIso}`,
          kind: 'off',
          dateIso,
          startTime: '00:00',
          durationMinutes: 1440,
          allDay: true,
          title: entry.dayMode === 'eating_out' ? 'Auswärts essen (kein Kochen)' : 'Kein Kochen / Vorrat frei',
          description: entry.note || 'Kein Verbrauch aus dem Vorrat eingeplant.',
        });
        continue;
      }

      const comp = entry?.componentId ? compById.get(entry.componentId) : undefined;
      const rawSlots = entry?.mealSlots?.length ? entry.mealSlots : (planDay?.slots ?? []);
      const disabledSet = new Set(
        entry?.disabledSlotIds ?? planDay?.disabledSlotIds ?? []
      );
      const daySlots = disabledSet.size > 0
        ? rawSlots.filter((s) => !disabledSet.has(s.slotId))
        : rawSlots;
      const hasEntrySlots = Boolean(entry?.mealSlots && entry.mealSlots.length > 0);
      if (daySlots.length > 0 && !comp && (hasEntrySlots || !entry?.plannedTitle)) {
        for (const slot of daySlots) {
          const fallbackTime = slot.slotId === 'morning' ? '07:30' : slot.slotId === 'midday' ? '12:30' : '18:30';
          const parts: string[] = [];
          if (slot.whyGoodForSlot) parts.push(slot.whyGoodForSlot);
          const subs = (slot.ingredientDetails ?? [])
            .filter((d) => d.status === 'ersetzt' && d.substituteWith)
            .map((d) => `${d.substituteWith} statt ${d.name}`);
          if (subs.length > 0) parts.push(`Ersatz: ${subs.join('; ')}`);
          if (slot.buyItems?.length) parts.push(`Einkauf: ${slot.buyItems.join(', ')}`);
          if (slot.sourceUrl) parts.push(`Rezept: ${slot.sourceUrl}`);
          if (entry?.note) parts.push(entry.note);
          events.push({
            id: `cook-${dateIso}-${slot.slotId || slot.id}`,
            kind: 'cook',
            dateIso,
            startTime: normalizeTime(slot.time, fallbackTime),
            durationMinutes: Math.max(10, slot.prepMinutes || 20),
            title: `${slot.label}: ${slot.title}`,
            description: parts.join(' · ') || 'Geplant mit SparKüche.',
            slotIconKey: slot.iconKey,
            slotLabel: slot.label,
          });
        }
      } else {
        const title =
          entry?.plannedTitle ||
          (comp ? `${comp.name}${entry?.freshBase ? ` + ${entry.freshBase}` : ''}` : planDay?.mealTitle || '');
        if (title) {
          const mode = entry?.dayMode ?? 'normal';
          const prefix =
            mode === 'batch'
              ? 'Batch kochen: '
              : mode === 'quick_reheat'
                ? 'Aufwärmen: '
                : mode === 'guests'
                  ? `Kochen (${entry?.servings ?? 2} P.): `
                  : 'Kochen: ';
          const duration = mode === 'batch' ? 60 : mode === 'quick_reheat' ? 15 : 30;
          const parts: string[] = [];
          if (entry) parts.push(`${entry.servings} ${entry.servings === 1 ? 'Person' : 'Personen'}`);
          if (comp) {
            parts.push(`Aus ${comp.storage === 'freezer' ? 'Gefrierfach' : 'Kühlschrank'} (${comp.containerVolumeMl} ml)`);
          }
          if (entry?.freshBase) parts.push(`Frisch dazu: ${entry.freshBase}`);
          if (entry?.note) parts.push(entry.note);
          events.push({
            id: `cook-${dateIso}`,
            kind: 'cook',
            dateIso,
            startTime: normalizeTime(entry?.cookTime, '18:00'),
            durationMinutes: duration,
            title: `${prefix}${title}`,
            description: parts.join(' · ') || 'Geplant mit SparKüche.',
          });
        }
      }
    }

    const thawComp = entry?.componentId ? compById.get(entry.componentId) : undefined;
    if (thawComp && thawComp.storage === 'freezer' && (entry?.needsThawReminder ?? true)) {
      const thawIso = addDaysIso(dateIso, -1);
      if (thawIso >= todayIso) {
        events.push({
          id: `thaw-${dateIso}`,
          kind: 'thaw',
          dateIso: thawIso,
          startTime: '19:00',
          durationMinutes: 15,
          title: `Auftauen für morgen: ${thawComp.name}`,
          description: `${entry?.servings ?? 1} Portion(en) (${thawComp.containerVolumeMl} ml Dose) über Nacht in den Kühlschrank stellen.`,
        });
      }
    }
  }

  events.sort((a, b) => `${a.dateIso} ${a.startTime}`.localeCompare(`${b.dateIso} ${b.startTime}`));
  return events.slice(0, maxEvents);
}

function toCompactDateTime(dateIso: string, startTime: string, addMinutes = 0): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const [hh, mm] = startTime.split(':').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, hh || 0, (mm || 0) + addMinutes));
  const yy = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const da = String(dt.getUTCDate()).padStart(2, '0');
  const hStr = String(dt.getUTCHours()).padStart(2, '0');
  const mStr = String(dt.getUTCMinutes()).padStart(2, '0');
  return `${yy}${mo}${da}T${hStr}${mStr}00`;
}

export function buildGoogleCalendarEventUrl(event: UpcomingCalendarEvent): string {
  const params = new URLSearchParams();
  params.set('action', 'TEMPLATE');
  params.set('text', event.title);
  if (event.allDay) {
    const startCompact = event.dateIso.replace(/-/g, '');
    const endCompact = addDaysIso(event.dateIso, 1).replace(/-/g, '');
    params.set('dates', `${startCompact}/${endCompact}`);
  } else {
    const start = toCompactDateTime(event.dateIso, event.startTime, 0);
    const end = toCompactDateTime(event.dateIso, event.startTime, event.durationMinutes);
    params.set('dates', `${start}/${end}`);
  }
  if (event.description) {
    params.set('details', event.description);
  }
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function buildCalendarHandoffUrl(origin: string, scope: CalendarSyncScope): string {
  const base = origin.replace(/\/+$/, '');
  return `${base}/?tab=kalender&quickcal=${encodeURIComponent(scope)}&view=mobile`;
}
