import type { TabKey } from './types';

export type PrimaryPillarKey = 'heute' | 'vorrat' | 'kochen' | 'einkauf' | 'budget';

export interface PrimaryPillarDef {
  key: PrimaryPillarKey;
  label: string;
  defaultTab: TabKey;
  tabs: ReadonlyArray<{ key: TabKey; label: string }>;
}

export const PRIMARY_PILLARS: ReadonlyArray<PrimaryPillarDef> = [
  {
    key: 'heute',
    label: 'Heute',
    defaultTab: 'home',
    tabs: [
      { key: 'home', label: 'Übersicht' },
      { key: 'kalender', label: 'Kalender & Reste' },
    ],
  },
  {
    key: 'vorrat',
    label: 'Vorrat',
    defaultTab: 'vorrat',
    tabs: [{ key: 'vorrat', label: 'Vorrat' }],
  },
  {
    key: 'kochen',
    label: 'Kochen',
    defaultTab: 'kochen',
    tabs: [{ key: 'kochen', label: 'Kochen' }],
  },
  {
    key: 'einkauf',
    label: 'Einkauf',
    defaultTab: 'wochenplan',
    tabs: [
      { key: 'wochenplan', label: 'Wochenplan & Liste' },
      { key: 'angebote', label: 'Angebote & Märkte' },
    ],
  },
  {
    key: 'budget',
    label: 'Budget',
    defaultTab: 'budget',
    tabs: [{ key: 'budget', label: 'Budget' }],
  },
];

export const TAB_LABELS: Record<TabKey, string> = {
  home: 'Übersicht',
  vorrat: 'Vorrat',
  inbox: 'Scannen & Inbox',
  kochen: 'Kochen',
  angebote: 'Angebote & Märkte',
  wochenplan: 'Wochenplan & Liste',
  kalender: 'Kalender & Reste',
  budget: 'Budget',
  einstellungen: 'Einstellungen',
  admin: 'Verwaltung',
};

export const ALL_TAB_KEYS: ReadonlySet<TabKey> = new Set<TabKey>([
  'home',
  'vorrat',
  'inbox',
  'kochen',
  'angebote',
  'wochenplan',
  'kalender',
  'budget',
  'einstellungen',
  'admin',
]);

const TAB_ALIASES: Record<string, TabKey> = {
  heute: 'home',
  uebersicht: 'home',
  'übersicht': 'home',
  overview: 'home',
  calendar: 'kalender',
  pantry: 'vorrat',
  inventory: 'vorrat',
  cook: 'kochen',
  cooking: 'kochen',
  rezepte: 'kochen',
  recipes: 'kochen',
  scan: 'inbox',
  scannen: 'inbox',
  einkauf: 'wochenplan',
  shopping: 'wochenplan',
  planner: 'wochenplan',
  offers: 'angebote',
  settings: 'einstellungen',
};

export function isValidTabKey(value: string | null | undefined): value is TabKey {
  if (!value) return false;
  return ALL_TAB_KEYS.has(value as TabKey);
}

export function normalizeTabKey(raw: string | null | undefined): TabKey | null {
  const clean = (raw || '').trim().toLowerCase();
  if (!clean) return null;
  if (isValidTabKey(clean)) return clean;
  return TAB_ALIASES[clean] ?? null;
}

export function resolveActivePillar(tab: TabKey): PrimaryPillarKey | null {
  for (const pillar of PRIMARY_PILLARS) {
    if (pillar.tabs.some((entry) => entry.key === tab)) {
      return pillar.key;
    }
  }
  return null;
}

export function getPillarSubTabs(pillarKey: PrimaryPillarKey | null): ReadonlyArray<{ key: TabKey; label: string }> {
  if (!pillarKey) return [];
  const pillar = PRIMARY_PILLARS.find((p) => p.key === pillarKey);
  if (!pillar || pillar.tabs.length <= 1) return [];
  return pillar.tabs;
}

export function resolveTabFromQuery(
  rawTabParam: string | null | undefined,
  explicitTab: boolean,
  savedTab: TabKey | null | undefined
): { tab: TabKey; adminRequested: boolean } {
  const resolved = explicitTab ? normalizeTabKey(rawTabParam) : null;
  if (resolved) {
    return {
      tab: resolved,
      adminRequested: resolved === 'admin',
    };
  }
  if (explicitTab) {
    return { tab: 'home', adminRequested: false };
  }
  const fallback = savedTab && isValidTabKey(savedTab) ? savedTab : 'home';
  return {
    tab: fallback,
    adminRequested: fallback === 'admin',
  };
}
