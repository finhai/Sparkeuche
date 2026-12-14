import { diffDaysIso } from './domain';
import { collectThawReminders } from './plannerLogic';
import { isShelfStableNonCriticalItem } from './stock';
import type {
  CalendarDayEntry,
  CookedComponent,
  ExpiryNotificationPreferences,
  InventoryItem,
} from './types';

export const DEFAULT_EXPIRY_NOTIFICATIONS: ExpiryNotificationPreferences = {
  enabled: false,
  notifyCritical: true,
  notifySoon: true,
  notifyThaw: true,
};

export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && typeof Notification !== 'undefined';
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!isNotificationSupported()) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export interface ExpiryAlertSummary {
  count: number;
  title: string;
  body: string;
  criticalNames: string[];
  soonNames: string[];
  thawNames: string[];
}

export function buildExpiryAlertSummary(
  inventory: InventoryItem[],
  calendarDays: CalendarDayEntry[],
  cookedComponents: CookedComponent[],
  todayIso: string,
  prefs: ExpiryNotificationPreferences = DEFAULT_EXPIRY_NOTIFICATIONS
): ExpiryAlertSummary {
  const criticalNames: string[] = [];
  const soonNames: string[] = [];

  for (const item of inventory) {
    if (isShelfStableNonCriticalItem(item)) continue;
    const diff = diffDaysIso(item.expiresAt, todayIso);
    if (item.status === 'Kritisch (1-2 Tage)' || (diff !== null && diff <= 2)) {
      if (prefs.notifyCritical) criticalNames.push(item.name);
    } else if (item.status === 'Bald (diese Woche)' || (diff !== null && diff <= 5)) {
      if (prefs.notifySoon) soonNames.push(item.name);
    }
  }

  const thawReminders = prefs.notifyThaw
    ? collectThawReminders(calendarDays, cookedComponents, todayIso, 1)
    : [];
  const thawNames = thawReminders.map((t) => t.component.name);

  const count = criticalNames.length + soonNames.length + thawNames.length;
  const parts: string[] = [];
  if (criticalNames.length > 0) {
    parts.push(
      `Dringend (${criticalNames.length}): ${criticalNames.slice(0, 3).join(', ')}${
        criticalNames.length > 3 ? ' …' : ''
      }`
    );
  }
  if (soonNames.length > 0) {
    parts.push(`Diese Woche (${soonNames.length}): ${soonNames.slice(0, 2).join(', ')}`);
  }
  if (thawNames.length > 0) {
    parts.push(`Auftauen: ${thawNames.slice(0, 2).join(', ')}`);
  }

  const title =
    criticalNames.length > 0
      ? `SparKüche: ${criticalNames.length} Artikel bald fällig`
      : thawNames.length > 0
        ? 'SparKüche: Auftau-Hinweis für morgen'
        : 'SparKüche: Vorrats-Check';

  const body =
    parts.length > 0
      ? parts.join(' · ')
      : 'Alle Vorräte sind frisch — aktuell keine kritischen Abläufe.';

  return { count, title, body, criticalNames, soonNames, thawNames };
}

export function sendBrowserNotification(
  title: string,
  body: string,
  tag = 'sparkueche-expiry-alert'
): boolean {
  if (!isNotificationSupported() || Notification.permission !== 'granted') return false;
  try {
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag,
    });
    return true;
  } catch {
    return false;
  }
}
