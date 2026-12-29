import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { addDaysIso } from './plannerLogic';
import { auth } from './firebase';
import type { UpcomingCalendarEvent } from './calendarSync';

/**
 * Least-privilege scope: only see, create, change, and delete events on
 * calendars the signed-in user owns (specifically their primary calendar).
 */
export const GOOGLE_CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events.owned',
] as const;

const GOOGLE_CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3';
const MANAGED_PROP_KEY = 'sparkuecheManaged';
const EVENT_ID_PROP_KEY = 'sparkuecheId';

const calendarProvider = new GoogleAuthProvider();
for (const scope of GOOGLE_CALENDAR_SCOPES) {
  calendarProvider.addScope(scope);
}
calendarProvider.setCustomParameters({ prompt: 'select_account' });

// Strict in-memory token cache (never stored in localStorage / sessionStorage)
let cachedCalendarAccessToken: string | null = null;
let cachedCalendarUserEmail: string | null = null;
let listenerInitialized = false;

export interface GoogleCalendarSession {
  user: User;
  accessToken: string;
  email: string;
}

export interface GoogleCalendarEventPayload {
  summary: string;
  description: string;
  start: { date: string } | { dateTime: string; timeZone: string };
  end: { date: string } | { dateTime: string; timeZone: string };
  reminders: {
    useDefault: boolean;
    overrides: Array<{ method: 'popup'; minutes: number }>;
  };
  extendedProperties: {
    private: {
      sparkuecheManaged: 'true';
      sparkuecheId: string;
    };
  };
}

export interface ExistingGoogleEvent {
  id: string;
  sparkuecheId: string;
  summary: string;
  description: string;
  startKey: string;
  endKey: string;
  reminderKey: string;
  status?: string;
}

export interface CalendarSyncPlanItem {
  sparkuecheId: string;
  title: string;
  dateIso: string;
  startTime: string;
  allDay?: boolean;
  payload: GoogleCalendarEventPayload;
  existingGoogleId?: string;
}

export interface CalendarSyncDiff {
  toCreate: CalendarSyncPlanItem[];
  toUpdate: CalendarSyncPlanItem[];
  toDelete: ExistingGoogleEvent[];
  unchangedCount: number;
  totalChanges: number;
}

export interface CalendarSyncExecutionResult {
  created: number;
  updated: number;
  deleted: number;
  errors: string[];
}

export interface GoogleCalendarReminderOptions {
  includeAlarms: boolean;
  includeCookAlarms: boolean;
}

export function initGoogleCalendarAuthListener(onCleared?: () => void): () => void {
  if (!listenerInitialized) {
    listenerInitialized = true;
    onAuthStateChanged(auth, (user) => {
      if (!user) {
        cachedCalendarAccessToken = null;
        cachedCalendarUserEmail = null;
        onCleared?.();
      }
    });
  }
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedCalendarAccessToken = null;
      cachedCalendarUserEmail = null;
      onCleared?.();
    }
  });
}

export function getGoogleCalendarAccessToken(): string | null {
  return cachedCalendarAccessToken;
}

export function getGoogleCalendarEmail(): string | null {
  return cachedCalendarUserEmail;
}

export function disconnectGoogleCalendar(): void {
  cachedCalendarAccessToken = null;
  cachedCalendarUserEmail = null;
}

export async function connectGoogleCalendar(): Promise<GoogleCalendarSession> {
  const result = await signInWithPopup(auth, calendarProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error(
      'Google Kalender hat keinen Zugriff zurückgegeben. Bitte erneut versuchen und die Kalender-Freigabe bestätigen.'
    );
  }
  cachedCalendarAccessToken = credential.accessToken;
  cachedCalendarUserEmail = result.user.email || result.user.displayName || 'Google-Konto';
  return {
    user: result.user,
    accessToken: cachedCalendarAccessToken,
    email: cachedCalendarUserEmail,
  };
}

export function resolveLocalTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin';
  } catch {
    return 'Europe/Berlin';
  }
}

function formatIsoLocalDateTime(dateIso: string, hhmm: string, addMinutes = 0): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const [hh, mm] = (hhmm || '09:00').split(':').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1, hh || 0, (mm || 0) + addMinutes));
  const yy = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const da = String(dt.getUTCDate()).padStart(2, '0');
  const hStr = String(dt.getUTCHours()).padStart(2, '0');
  const mStr = String(dt.getUTCMinutes()).padStart(2, '0');
  return `${yy}-${mo}-${da}T${hStr}:${mStr}:00`;
}

function computeReminderOverrides(
  event: UpcomingCalendarEvent,
  opts: GoogleCalendarReminderOptions
): Array<{ method: 'popup'; minutes: number }> {
  if (!opts.includeAlarms || event.kind === 'off') return [];
  if (event.kind === 'shop') return [{ method: 'popup', minutes: 60 }];
  if (event.kind === 'thaw' || event.kind === 'expiry') return [{ method: 'popup', minutes: 0 }];
  if (event.kind === 'cook' && opts.includeCookAlarms) {
    return [{ method: 'popup', minutes: 15 }];
  }
  return [];
}

function reminderKeyFromOverrides(overrides: Array<{ method: string; minutes: number }>): string {
  return overrides
    .map((o) => `${o.method}:${o.minutes}`)
    .sort()
    .join(',');
}

export function buildGoogleCalendarEventPayload(
  event: UpcomingCalendarEvent,
  opts: GoogleCalendarReminderOptions,
  timeZone = resolveLocalTimeZone()
): GoogleCalendarEventPayload {
  const overrides = computeReminderOverrides(event, opts);
  const start = event.allDay
    ? { date: event.dateIso }
    : { dateTime: formatIsoLocalDateTime(event.dateIso, event.startTime, 0), timeZone };
  const end = event.allDay
    ? { date: addDaysIso(event.dateIso, 1) }
    : {
        dateTime: formatIsoLocalDateTime(
          event.dateIso,
          event.startTime,
          Math.max(10, event.durationMinutes || 30)
        ),
        timeZone,
      };

  return {
    summary: event.title,
    description: event.description || 'Automatisch synchronisiert mit SparKüche.',
    start,
    end,
    reminders: {
      useDefault: false,
      overrides,
    },
    extendedProperties: {
      private: {
        sparkuecheManaged: 'true',
        sparkuecheId: event.id,
      },
    },
  };
}

function normalizeDateTimeKey(raw: { date?: string; dateTime?: string } | undefined): string {
  if (!raw) return '';
  if (raw.date) return raw.date;
  if (raw.dateTime) return raw.dateTime.slice(0, 16);
  return '';
}

export function computeCalendarSyncDiff(
  desiredEvents: UpcomingCalendarEvent[],
  existingEvents: ExistingGoogleEvent[],
  opts: GoogleCalendarReminderOptions,
  timeZone = resolveLocalTimeZone()
): CalendarSyncDiff {
  const existingByKey = new Map<string, ExistingGoogleEvent>();
  for (const ex of existingEvents) {
    if (ex.status === 'cancelled' || !ex.sparkuecheId) continue;
    existingByKey.set(ex.sparkuecheId, ex);
  }

  const desiredKeys = new Set<string>();
  const toCreate: CalendarSyncPlanItem[] = [];
  const toUpdate: CalendarSyncPlanItem[] = [];
  let unchangedCount = 0;

  for (const ev of desiredEvents) {
    desiredKeys.add(ev.id);
    const payload = buildGoogleCalendarEventPayload(ev, opts, timeZone);
    const ex = existingByKey.get(ev.id);
    if (!ex) {
      toCreate.push({
        sparkuecheId: ev.id,
        title: ev.title,
        dateIso: ev.dateIso,
        startTime: ev.startTime,
        allDay: ev.allDay,
        payload,
      });
      continue;
    }

    const desiredStartKey = normalizeDateTimeKey(payload.start);
    const desiredEndKey = normalizeDateTimeKey(payload.end);
    const desiredReminderKey = reminderKeyFromOverrides(payload.reminders.overrides);
    const isSame =
      ex.summary === payload.summary &&
      ex.description === payload.description &&
      ex.startKey === desiredStartKey &&
      ex.endKey === desiredEndKey &&
      ex.reminderKey === desiredReminderKey;

    if (isSame) {
      unchangedCount += 1;
    } else {
      toUpdate.push({
        sparkuecheId: ev.id,
        title: ev.title,
        dateIso: ev.dateIso,
        startTime: ev.startTime,
        allDay: ev.allDay,
        payload,
        existingGoogleId: ex.id,
      });
    }
  }

  const toDelete = Array.from(existingByKey.values()).filter((ex) => !desiredKeys.has(ex.sparkuecheId));

  return {
    toCreate,
    toUpdate,
    toDelete,
    unchangedCount,
    totalChanges: toCreate.length + toUpdate.length + toDelete.length,
  };
}

export class GoogleCalendarAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GoogleCalendarAuthError';
  }
}

async function googleCalendarFetch(
  path: string,
  accessToken: string,
  init?: RequestInit
): Promise<Response> {
  const res = await fetch(`${GOOGLE_CALENDAR_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (res.status === 401 || res.status === 403) {
    cachedCalendarAccessToken = null;
    throw new GoogleCalendarAuthError(
      'Die Google-Kalender-Anmeldung ist abgelaufen. Bitte verbinde dich kurz neu.'
    );
  }
  return res;
}

export async function listManagedGoogleEvents(
  accessToken: string,
  timeMinIso: string,
  timeMaxIso: string
): Promise<ExistingGoogleEvent[]> {
  const params = new URLSearchParams();
  params.append('privateExtendedProperty', `${MANAGED_PROP_KEY}=true`);
  params.set('singleEvents', 'false');
  params.set('maxResults', '250');
  if (/^\d{4}-\d{2}-\d{2}$/.test(timeMinIso)) {
    params.set('timeMin', `${timeMinIso}T00:00:00Z`);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(timeMaxIso)) {
    params.set('timeMax', `${timeMaxIso}T23:59:59Z`);
  }

  const res = await googleCalendarFetch(`/calendars/primary/events?${params.toString()}`, accessToken);
  if (!res.ok) {
    throw new Error(`Google Kalender konnte nicht gelesen werden (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as {
    items?: Array<{
      id?: string;
      status?: string;
      summary?: string;
      description?: string;
      start?: { date?: string; dateTime?: string };
      end?: { date?: string; dateTime?: string };
      reminders?: { overrides?: Array<{ method?: string; minutes?: number }> };
      extendedProperties?: { private?: Record<string, string> };
    }>;
  };

  return (data.items ?? [])
    .filter((item) => item.id && item.status !== 'cancelled')
    .map((item) => ({
      id: String(item.id),
      status: item.status,
      sparkuecheId: String(item.extendedProperties?.private?.[EVENT_ID_PROP_KEY] ?? ''),
      summary: String(item.summary ?? ''),
      description: String(item.description ?? ''),
      startKey: normalizeDateTimeKey(item.start),
      endKey: normalizeDateTimeKey(item.end),
      reminderKey: reminderKeyFromOverrides(
        (item.reminders?.overrides ?? [])
          .filter((o) => typeof o.minutes === 'number')
          .map((o) => ({ method: o.method || 'popup', minutes: o.minutes as number }))
      ),
    }));
}

export async function applyCalendarSyncDiff(
  accessToken: string,
  diff: CalendarSyncDiff
): Promise<CalendarSyncExecutionResult> {
  let created = 0;
  let updated = 0;
  let deleted = 0;
  const errors: string[] = [];

  for (const item of diff.toCreate) {
    const res = await googleCalendarFetch('/calendars/primary/events', accessToken, {
      method: 'POST',
      body: JSON.stringify(item.payload),
    });
    if (res.ok) created += 1;
    else errors.push(`Neu „${item.title}“ fehlgeschlagen (HTTP ${res.status})`);
  }

  for (const item of diff.toUpdate) {
    if (!item.existingGoogleId) continue;
    const res = await googleCalendarFetch(
      `/calendars/primary/events/${encodeURIComponent(item.existingGoogleId)}`,
      accessToken,
      {
        method: 'PATCH',
        body: JSON.stringify(item.payload),
      }
    );
    if (res.ok) updated += 1;
    else errors.push(`Update „${item.title}“ fehlgeschlagen (HTTP ${res.status})`);
  }

  for (const ex of diff.toDelete) {
    const res = await googleCalendarFetch(
      `/calendars/primary/events/${encodeURIComponent(ex.id)}`,
      accessToken,
      { method: 'DELETE' }
    );
    if (res.ok || res.status === 404 || res.status === 410) deleted += 1;
    else errors.push(`Entfernen „${ex.summary}“ fehlgeschlagen (HTTP ${res.status})`);
  }

  return { created, updated, deleted, errors };
}
