import React, { useEffect, useMemo, useState } from 'react';
import {
  Box,
  Cpu,
  Download,
  Eye,
  KeyRound,
  MapPin,
  Plus,
  Search,
  Server,
  Shield,
  Smartphone,
  Store,
  Trash2,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import { SortControl, type SortOption } from '../components/SortControl';
import { api, type AuthUser, type ReweMarketOption, type SystemStatusResponse } from '../lib/api';
import {
  COOKING_STYLE_OPTIONS,
  DIETARY_TAG_OPTIONS,
  DISPLAY_FIELD_LABELS,
  DISPLAY_PRESETS,
  EQUIPMENT_GROUPS,
  PREFERRED_FOOD_GROUPS,
  QUICK_CUISINES,
  QUICK_STORES,
  REGIONAL_CUISINE_OPTIONS,
  SKILL_LEVEL_OPTIONS,
  SPICE_LEVEL_OPTIONS,
  STORE_GROUPS,
  mergeDisplayPreferences,
} from '../lib/catalogs';
import {
  AVAILABLE_MODELS,
  DIET_OPTIONS,
  STORE_CATALOG,
  detectAldiRegion,
  formatLocationHint,
} from '../lib/domain';
import {
  CONTAINER_PRESETS,
  COOKING_RHYTHM_LABELS,
  DEFAULT_CONTAINERS,
  DEFAULT_LLM_POWER_PROFILE,
  DEFAULT_STOCK_UP_STRATEGY,
  DEFAULT_STORAGE_PROFILE,
  STORAGE_TIER_LABELS,
} from '../lib/plannerLogic';
import type {
  AldiRegion,
  ApplianceProfile,
  CookingRhythm,
  DisplayDensity,
  DisplayPreferences,
  ExcludedRule,
  LlmPowerMode,
  SkillLevel,
  SortDirection,
  SpiceLevel,
  StockUpMode,
  StorageContainer,
  StorageProfile,
  UserPreferences,
} from '../lib/types';

type DisplaySectionKey = Exclude<keyof DisplayPreferences, 'density'>;
type RuleSortKey = 'name' | 'mode' | 'param';
type UserSortKey = 'displayName' | 'username' | 'role' | 'isActive';

const DISPLAY_SECTION_TITLES: Record<DisplaySectionKey, string> = {
  inventory: 'Vorrat',
  offers: 'Angebote',
  cooking: 'Kochen',
  planner: 'Wochenplan & Einkauf',
  budget: 'Budget',
  inbox: 'Inbox & Scan',
};

const DENSITY_OPTIONS: Array<{ key: DisplayDensity; label: string; hint: string }> = [
  { key: 'minimal', label: 'Minimal', hint: 'Nur das Wichtigste' },
  { key: 'standard', label: 'Standard', hint: 'Ausgewogen & ruhig' },
  { key: 'detailed', label: 'Alle Details', hint: 'Sämtliche Metadaten' },
];

const RULE_SORT_OPTIONS: Array<SortOption<RuleSortKey>> = [
  { value: 'name', label: 'Begriff' },
  { value: 'mode', label: 'Modus' },
  { value: 'param', label: 'Wert / Datum' },
];

const USER_SORT_OPTIONS: Array<SortOption<UserSortKey>> = [
  { value: 'displayName', label: 'Name' },
  { value: 'username', label: 'Benutzername' },
  { value: 'role', label: 'Rolle' },
  { value: 'isActive', label: 'Status' },
];

interface SettingsTabProps {
  preferences: UserPreferences;
  equipment: Record<string, boolean>;
  appliances?: ApplianceProfile[];
  excludedRules: ExcludedRule[];
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onToggleEquipment: (name: string) => void;
  onDeleteAppliance?: (id: string) => void;
  onSwitchToMobile?: () => void;
  onAddExcluded: (rule: Omit<ExcludedRule, 'id'>) => void;
  onDeleteExcluded: (id: string) => void;
  onResetTasteMemory?: () => void;
  onResetDemoData: () => void;
  serverMode?: boolean;
  currentUser?: AuthUser | null;
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  preferences,
  equipment,
  appliances = [],
  excludedRules,
  onUpdatePreferences,
  onToggleEquipment,
  onDeleteAppliance,
  onSwitchToMobile,
  onAddExcluded,
  onDeleteExcluded,
  onResetTasteMemory,
  onResetDemoData,
  serverMode = false,
  currentUser = null,
}) => {
  const [term, setTerm] = useState('');
  const [mode, setMode] = useState<ExcludedRule['mode']>('never');
  const [param, setParam] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [newBoxLabel, setNewBoxLabel] = useState('');
  const [newBoxVol, setNewBoxVol] = useState(500);
  const [newBoxCount, setNewBoxCount] = useState(2);

  const containers = preferences.containers?.length ? preferences.containers : DEFAULT_CONTAINERS;
  const storageProfile = preferences.storageProfile ?? DEFAULT_STORAGE_PROFILE;
  const stockUpStrategy = preferences.stockUpStrategy ?? DEFAULT_STOCK_UP_STRATEGY;
  const powerProfile = preferences.llmPowerProfile ?? DEFAULT_LLM_POWER_PROFILE;
  const cookingRhythm = preferences.cookingRhythm ?? 'batch';

  function updateContainer(id: string, patch: Partial<StorageContainer>) {
    onUpdatePreferences({
      containers: containers.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  }

  function removeContainer(id: string) {
    const next = containers.filter((c) => c.id !== id);
    if (next.length > 0) onUpdatePreferences({ containers: next });
  }

  function handleAddContainer(e: React.FormEvent) {
    e.preventDefault();
    const vol = Math.max(50, Math.min(10000, Math.round(newBoxVol || 500)));
    const count = Math.max(1, Math.min(100, Math.round(newBoxCount || 1)));
    const label = newBoxLabel.trim() || `Dose ${vol} ml`;
    onUpdatePreferences({
      containers: [
        ...containers,
        {
          id: `box-${vol}-${Date.now().toString(36)}`,
          label,
          volumeMl: vol,
          count,
          freezerSafe: true,
          microwaveSafe: true,
          leakProof: true,
          ovenSafe: false,
        },
      ],
    });
    setNewBoxLabel('');
  }

  function applyPowerPreset(preset: LlmPowerMode) {
    if (preset === 'eco') {
      onUpdatePreferences({
        llmPowerProfile: { ...powerProfile, mode: 'eco', maxThreads: 2, cooldownSeconds: 4, batchSameModel: true },
      });
    } else if (preset === 'full') {
      onUpdatePreferences({
        llmPowerProfile: { ...powerProfile, mode: 'full', maxThreads: 0, cooldownSeconds: 0.5, batchSameModel: true },
      });
    } else {
      onUpdatePreferences({
        llmPowerProfile: { ...powerProfile, mode: 'balanced', maxThreads: 4, cooldownSeconds: 2, batchSameModel: true },
      });
    }
  }

  // Sorting for rules and admin user list
  const [ruleSort, setRuleSort] = useState<RuleSortKey>('name');
  const [ruleSortDir, setRuleSortDir] = useState<SortDirection>('asc');
  const [userSort, setUserSort] = useState<UserSortKey>('displayName');
  const [userSortDir, setUserSortDir] = useState<SortDirection>('asc');

  // Password change (server mode)
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  // Admin account management (server mode + admin role only)
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplay, setNewDisplay] = useState('');
  const [newUserPw, setNewUserPw] = useState('');
  const [newUserRole, setNewUserRole] = useState<'member' | 'admin'>('member');
  const [resetDrafts, setResetDrafts] = useState<Record<number, string>>({});
  const [adminMsg, setAdminMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Local server status
  const [sysStatus, setSysStatus] = useState<SystemStatusResponse | null>(null);

  // Location & store selection
  const [plzBusy, setPlzBusy] = useState(false);
  const [plzMsg, setPlzMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [reweMarkets, setReweMarkets] = useState<ReweMarketOption[]>([]);
  const [customStoreDraft, setCustomStoreDraft] = useState('');
  const [storeSearch, setStoreSearch] = useState('');

  // Custom drafts for expanded preferences & cookware
  const [customFoodDraft, setCustomFoodDraft] = useState('');
  const [customTagDraft, setCustomTagDraft] = useState('');
  const [equipSearch, setEquipSearch] = useState('');
  const [customEquipDraft, setCustomEquipDraft] = useState('');

  const display = useMemo(() => mergeDisplayPreferences(preferences.display), [preferences.display]);
  const cookingStyles = preferences.cookingStyles ?? [];
  const dietaryTags = preferences.dietaryTags ?? [];
  const preferredFoods = preferences.preferredFoods ?? [];
  const customTags = preferences.customTags ?? [];

  const catalogSet = useMemo(() => new Set<string>(STORE_CATALOG), []);
  const quickStoreSet = useMemo(() => new Set<string>(QUICK_STORES), []);
  const primaryStores = useMemo(
    () => [
      ...QUICK_STORES,
      ...preferences.selectedStores.filter((s) => catalogSet.has(s) && !quickStoreSet.has(s)),
    ],
    [preferences.selectedStores, catalogSet, quickStoreSet]
  );
  const customStores = useMemo(
    () => preferences.selectedStores.filter((s) => !catalogSet.has(s)),
    [preferences.selectedStores, catalogSet]
  );
  const extraStoreCount = STORE_CATALOG.length - QUICK_STORES.length;

  const visibleQuickCuisines = useMemo(
    () => Array.from(new Set([...QUICK_CUISINES, ...preferences.cuisines])),
    [preferences.cuisines]
  );

  const groupedEquipmentSet = useMemo(
    () => new Set<string>(EQUIPMENT_GROUPS.flatMap((g) => g.items)),
    []
  );
  const customEquipmentKeys = useMemo(
    () => Object.keys(equipment).filter((k) => !groupedEquipmentSet.has(k)),
    [equipment, groupedEquipmentSet]
  );
  const equipmentTotal = Object.keys(equipment).length;
  const equipmentActive = Object.values(equipment).filter(Boolean).length;

  const sortedRules = useMemo(() => {
    const factor = ruleSortDir === 'asc' ? 1 : -1;
    return [...excludedRules].sort((a, b) => {
      let cmp = 0;
      if (ruleSort === 'mode') {
        cmp = a.mode.localeCompare(b.mode, 'de');
      } else if (ruleSort === 'param') {
        const pa = a.mode === 'snooze' ? (a.snoozeUntil ?? '') : a.mode === 'max_per_week' ? String(a.maxPerWeek ?? 0).padStart(4, '0') : '';
        const pb = b.mode === 'snooze' ? (b.snoozeUntil ?? '') : b.mode === 'max_per_week' ? String(b.maxPerWeek ?? 0).padStart(4, '0') : '';
        cmp = pa.localeCompare(pb, 'de');
      } else {
        cmp = a.itemName.localeCompare(b.itemName, 'de');
      }
      return cmp * factor || a.itemName.localeCompare(b.itemName, 'de');
    });
  }, [excludedRules, ruleSort, ruleSortDir]);

  const sortedUsers = useMemo(() => {
    const factor = userSortDir === 'asc' ? 1 : -1;
    return [...users].sort((a, b) => {
      let cmp = 0;
      if (userSort === 'username') cmp = a.username.localeCompare(b.username, 'de');
      else if (userSort === 'role') cmp = a.role.localeCompare(b.role, 'de');
      else if (userSort === 'isActive') cmp = Number(b.isActive) - Number(a.isActive);
      else cmp = (a.displayName || a.username).localeCompare(b.displayName || b.username, 'de');
      return cmp * factor || a.username.localeCompare(b.username, 'de');
    });
  }, [users, userSort, userSortDir]);

  const isAdmin = serverMode && currentUser?.role === 'admin';

  useEffect(() => {
    if (!serverMode || !currentUser) return;
    let cancelled = false;
    api
      .getSystemStatus()
      .then((s) => {
        if (!cancelled) setSysStatus(s);
      })
      .catch(() => {
        // Silent fallback if temporarily unavailable
      });
    if (currentUser.role === 'admin') {
      api
        .listUsers()
        .then((res) => {
          if (!cancelled) setUsers(res.users);
        })
        .catch(() => {
          // Ignore
        });
    }
    return () => {
      cancelled = true;
    };
  }, [serverMode, currentUser]);

  async function refreshUsers() {
    const res = await api.listUsers();
    setUsers(res.users);
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwMsg(null);
    if (newPw.length < 10) {
      setPwMsg({ ok: false, text: 'Neues Passwort muss mindestens 10 Zeichen lang sein.' });
      return;
    }
    setPwBusy(true);
    try {
      await api.changePassword(curPw, newPw);
      setCurPw('');
      setNewPw('');
      setPwMsg({ ok: true, text: 'Passwort aktualisiert. Andere Sitzungen wurden abgemeldet.' });
    } catch (err) {
      setPwMsg({ ok: false, text: err instanceof Error ? err.message : 'Passwortänderung fehlgeschlagen.' });
    } finally {
      setPwBusy(false);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setAdminMsg(null);
    try {
      const res = await api.createUser(newUsername.trim().toLowerCase(), newUserPw, newDisplay.trim(), newUserRole);
      setNewUsername('');
      setNewDisplay('');
      setNewUserPw('');
      setNewUserRole('member');
      await refreshUsers();
      setAdminMsg({ ok: true, text: `Konto @${res.user.username} wurde angelegt.` });
    } catch (err) {
      setAdminMsg({ ok: false, text: err instanceof Error ? err.message : 'Konto konnte nicht angelegt werden.' });
    }
  }

  async function handleToggleUser(u: AuthUser) {
    setAdminMsg(null);
    try {
      await api.setUserActive(u.id, !u.isActive);
      await refreshUsers();
      setAdminMsg({ ok: true, text: `@${u.username} wurde ${u.isActive ? 'deaktiviert' : 'aktiviert'}.` });
    } catch (err) {
      setAdminMsg({ ok: false, text: err instanceof Error ? err.message : 'Statusänderung fehlgeschlagen.' });
    }
  }

  async function handleResetUserPw(u: AuthUser) {
    const pw = resetDrafts[u.id] || '';
    if (pw.length < 10) {
      setAdminMsg({ ok: false, text: 'Neues Passwort muss mindestens 10 Zeichen lang sein.' });
      return;
    }
    setAdminMsg(null);
    try {
      await api.resetUserPassword(u.id, pw);
      setResetDrafts((prev) => ({ ...prev, [u.id]: '' }));
      setAdminMsg({ ok: true, text: `Passwort für @${u.username} zurückgesetzt (Sitzungen abgemeldet).` });
    } catch (err) {
      setAdminMsg({ ok: false, text: err instanceof Error ? err.message : 'Zurücksetzen fehlgeschlagen.' });
    }
  }

  async function handleDownloadBundle() {
    setDownloadError('');
    setDownloading(true);
    try {
      const res = await fetch('/sparkueche-server.bin', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      if (bytes.length < 50_000 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
        throw new Error('Unerwartetes Dateiformat — bitte direkt in der App-Vorschau laden.');
      }
      const blob = new Blob([bytes], { type: 'application/gzip' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'sparkueche-server.tar.gz';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Download fehlgeschlagen.');
    } finally {
      setDownloading(false);
    }
  }

  function toggleStringInList(list: string[], value: string, minLength = 0): string[] {
    const exists = list.includes(value);
    const next = exists ? list.filter((item) => item !== value) : [...list, value];
    return next.length >= minLength ? next : list;
  }

  function swapAldiInStores(stores: string[], region: AldiRegion): string[] {
    const other: AldiRegion = region === 'Aldi Süd' ? 'Aldi Nord' : 'Aldi Süd';
    const hasOther = stores.includes(other);
    const hasTarget = stores.includes(region);
    if (!hasOther) return stores;
    return stores.flatMap((s) => (s === other ? (hasTarget ? [] : [region]) : [s]));
  }

  async function handleLookupPlz() {
    const plz = (preferences.postalCode || '').trim();
    if (!/^\d{5}$/.test(plz)) {
      setPlzMsg({ ok: false, text: 'Bitte eine gültige 5-stellige deutsche PLZ eingeben.' });
      return;
    }
    setPlzMsg(null);
    if (!serverMode) {
      const region = detectAldiRegion(plz);
      const nextStores = swapAldiInStores(preferences.selectedStores, region);
      onUpdatePreferences({
        postalCode: plz,
        aldiRegion: region,
        selectedStores: nextStores,
        locationHint: formatLocationHint(plz, preferences.city, preferences.nearbyAreas, region),
      });
      setPlzMsg({
        ok: true,
        text: `Region lokal erkannt: ${region}. Ort & REWE-Märkte werden auf dem Heimserver automatisch nachgeschlagen.`,
      });
      return;
    }
    setPlzBusy(true);
    try {
      const res = await api.lookupLocation(plz);
      const nextCity = res.city || preferences.city;
      const nextStores = swapAldiInStores(preferences.selectedStores, res.aldiRegion);
      setReweMarkets(res.reweMarkets || []);
      onUpdatePreferences({
        postalCode: res.postalCode,
        city: nextCity,
        aldiRegion: res.aldiRegion,
        selectedStores: nextStores,
        locationHint: formatLocationHint(res.postalCode, nextCity, preferences.nearbyAreas, res.aldiRegion),
      });
      const marketHint =
        res.reweMarkets && res.reweMarkets.length > 0
          ? ` · ${res.reweMarkets.length} REWE-Markt/Märkte gefunden`
          : '';
      setPlzMsg({
        ok: true,
        text: `${res.postalCode} ${nextCity}${res.state ? ` (${res.state})` : ''} · ${res.aldiRegion}${marketHint}.`,
      });
    } catch (err) {
      setPlzMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'PLZ-Abfrage fehlgeschlagen.',
      });
    } finally {
      setPlzBusy(false);
    }
  }

  function toggleStore(storeName: string) {
    const next = toggleStringInList(preferences.selectedStores, storeName, 1);
    if (next !== preferences.selectedStores) {
      onUpdatePreferences({ selectedStores: next });
    }
  }

  function handleAddCustomStore(e: React.FormEvent) {
    e.preventDefault();
    const clean = customStoreDraft.trim().replace(/\s+/g, ' ');
    if (!clean) return;
    if (!preferences.selectedStores.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      onUpdatePreferences({ selectedStores: [...preferences.selectedStores, clean] });
    }
    setCustomStoreDraft('');
  }

  function handleAddCustomFood(e: React.FormEvent) {
    e.preventDefault();
    const clean = customFoodDraft.trim().replace(/\s+/g, ' ');
    if (!clean) return;
    if (!preferredFoods.some((f) => f.toLowerCase() === clean.toLowerCase())) {
      onUpdatePreferences({ preferredFoods: [...preferredFoods, clean] });
    }
    setCustomFoodDraft('');
  }

  function handleAddCustomTag(e: React.FormEvent) {
    e.preventDefault();
    const clean = customTagDraft.trim().replace(/\s+/g, ' ');
    if (!clean) return;
    if (!customTags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      onUpdatePreferences({ customTags: [...customTags, clean] });
    }
    setCustomTagDraft('');
  }

  function handleAddCustomEquipment(e: React.FormEvent) {
    e.preventDefault();
    const clean = customEquipDraft.trim().replace(/\s+/g, ' ');
    if (!clean) return;
    if (!equipment[clean]) {
      onToggleEquipment(clean);
    }
    setCustomEquipDraft('');
  }

  function handleToggleDisplayField<S extends DisplaySectionKey>(
    section: S,
    key: keyof DisplayPreferences[S]
  ) {
    onUpdatePreferences({
      display: {
        ...display,
        [section]: {
          ...display[section],
          [key]: !display[section][key],
        },
      },
    });
  }

  function handleAddRule(e: React.FormEvent) {
    e.preventDefault();
    const clean = term.trim();
    if (!clean) return;
    onAddExcluded({
      itemName: clean,
      mode,
      snoozeUntil: mode === 'snooze' ? param.trim() || '2026-12-31' : undefined,
      maxPerWeek: mode === 'max_per_week' ? Math.max(1, Number.parseInt(param, 10) || 1) : undefined,
    });
    setTerm('');
    setParam('');
  }

  const storeQuery = storeSearch.trim().toLowerCase();
  const equipQuery = equipSearch.trim().toLowerCase();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
          Einstellungen
        </h1>
        <p className="mt-1 text-sm text-[#CFC1CB]">
          Wichtige Optionen liegen direkt griffbereit — alles Weitere lässt sich bei Bedarf aufklappen.
        </p>
      </div>

      {/* Display Density & Visibility Controls */}
      <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
              <Eye className="w-4 h-4 text-[#DE6B9C]" />
              Anzeige &amp; Informationsdichte
            </h2>
            <p className="text-xs text-[#A896A3] mt-0.5">
              Lege fest, wie viele Details du in Listen siehst. Du kannst jedes Feld auch direkt im jeweiligen Tab über „Anzeige“ umschalten.
            </p>
          </div>
          <div className="inline-flex rounded-lg bg-[#120F14] p-1 border border-[#F5EFF3]/10">
            {DENSITY_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                title={opt.hint}
                onClick={() => onUpdatePreferences({ display: structuredClone(DISPLAY_PRESETS[opt.key]) })}
                aria-pressed={display.density === opt.key}
                className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                  display.density === opt.key
                    ? 'bg-[#6D214F] text-[#F5EFF3]'
                    : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          <div className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] p-3.5 space-y-2">
            <div>
              <p className="text-xs font-semibold text-[#F5EFF3]">Produktbilder-Modus</p>
              <p className="text-[11px] text-[#A896A3] mt-0.5">
                Standardmäßig werden nur echte hochgeladene, Barcode- oder Prospektfotos angezeigt — statt unpassender allgemeiner Symbolfotos.
              </p>
            </div>
            <div className="inline-flex flex-wrap rounded-lg bg-[#120F14] p-1 border border-[#F5EFF3]/10 gap-0.5">
              {(
                [
                  { key: 'real_only', label: 'Nur echte Fotos & Symbole' },
                  { key: 'all', label: 'Inkl. Studio-Symbole' },
                  { key: 'icons_only', label: 'Nur Symbole' },
                ] as const
              ).map((opt) => {
                const active = (preferences.photoMode ?? 'real_only') === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdatePreferences({ photoMode: opt.key })}
                    className={`h-7 px-2.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                      active ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] p-3.5 flex flex-col justify-between gap-2.5">
            <label className="flex items-start justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-[#F5EFF3]">Mitlernende Vorlieben</p>
                <p className="text-[11px] text-[#A896A3] mt-0.5">
                  Merkt sich lokal, was du oft kochst, pausierst oder tauschst, und fragt gelegentlich ruhig nach, ob eine Vorliebe gespeichert werden soll.
                </p>
              </div>
              <input
                type="checkbox"
                checked={preferences.adaptivePromptsEnabled !== false}
                onChange={(e) => onUpdatePreferences({ adaptivePromptsEnabled: e.target.checked })}
                className="mt-0.5 accent-[#C94B82] shrink-0"
              />
            </label>
            {onResetTasteMemory && (
              <div>
                <button
                  type="button"
                  onClick={onResetTasteMemory}
                  className="text-[11px] text-[#A896A3] hover:text-[#E66A6A] underline underline-offset-2 cursor-pointer"
                >
                  Lernverlauf zurücksetzen
                </button>
              </div>
            )}
          </div>
        </div>

        <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
          <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
            Einzelne Felder pro Bereich anpassen
          </summary>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {(Object.keys(DISPLAY_SECTION_TITLES) as DisplaySectionKey[]).map((sectionKey) => {
              const sectionRecord = display[sectionKey] as Record<string, boolean>;
              const fields = DISPLAY_FIELD_LABELS[sectionKey] as Array<{ key: string; label: string }>;
              return (
                <div key={sectionKey} className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#DE6B9C]">
                    {DISPLAY_SECTION_TITLES[sectionKey]}
                  </p>
                  {fields.map((field) => (
                    <label
                      key={field.key}
                      className="flex items-center gap-2 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(sectionRecord[field.key])}
                        onChange={() =>
                          handleToggleDisplayField(
                            sectionKey,
                            field.key as keyof DisplayPreferences[typeof sectionKey]
                          )
                        }
                        className="accent-[#C94B82]"
                      />
                      <span>{field.label}</span>
                    </label>
                  ))}
                </div>
              );
            })}
          </div>
        </details>
      </section>

      {/* Preview Mode: Self-Hosted Server Bundle Download */}
      {!serverMode && (
        <section className="rounded-xl bg-[#1D1620] border border-[#C94B82]/35 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[#F5EFF3]">
              Self-Hosted Paket v2.7 — FastAPI + React PWA (192.168.2.38)
            </h2>
            <p className="text-xs text-[#CFC1CB] max-w-2xl">
              Enthält den FastAPI-Server (<code className="text-[#F5EFF3]">server_app.py</code>) mit automatischer SQLite-Migration, das gebaute Frontend (<code className="text-[#F5EFF3]">frontend_dist/</code>), <strong className="text-[#F5EFF3]">echte-Fotos-Standard &amp; Bild-Entfernen</strong>, <strong className="text-[#F5EFF3]">geprüfte Einzelrezept-Links</strong>, <strong className="text-[#F5EFF3]">Zutaten-Ausschluss direkt im Wochenplan</strong>, <strong className="text-[#F5EFF3]">lokal mitlernende Vorlieben mit Rückfrage</strong>, <strong className="text-[#F5EFF3]">paginierten Komplett-Angebotsabruf + eigene/zukünftige Markt-URLs</strong> sowie alle Funktionen aus v2.6 und <code className="text-[#F5EFF3]">scripts/deploy_server.sh</code>.
            </p>
          </div>
          <div className="flex flex-col items-stretch sm:items-end gap-1.5 shrink-0">
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownloadBundle}
              className="h-10 px-4 inline-flex items-center justify-center gap-2 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3] cursor-pointer"
            >
              <Download className="w-4 h-4" />
              {downloading ? 'Lade Paket …' : 'Server-Paket v2.7 laden (.tar.gz)'}
            </button>
            {downloadError && <span className="text-[11px] text-[#E66A6A]">{downloadError}</span>}
          </div>
        </section>
      )}

      {/* Server Mode: Account & Change Password */}
      {serverMode && currentUser && (
        <section className="rounded-xl bg-[#1D1620] border border-[#C94B82]/30 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#DE6B9C]" />
              Konto &amp; Sicherheit
            </h2>
            <span className="text-xs text-[#CFC1CB]">
              Angemeldet als <span className="text-[#F5EFF3] font-medium">{currentUser.displayName}</span> (@{currentUser.username} · {currentUser.role === 'admin' ? 'Admin' : 'Mitglied'})
            </span>
          </div>
          <form onSubmit={handleChangePassword} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <input type="text" name="username" value={currentUser.username} readOnly autoComplete="username" className="sr-only" tabIndex={-1} aria-hidden="true" />
            <div className="sm:col-span-4">
              <label htmlFor="pw-current" className="block text-xs text-[#CFC1CB] mb-1">
                Aktuelles Passwort
              </label>
              <input
                id="pw-current"
                name="current_password"
                type="password"
                required
                autoComplete="current-password"
                value={curPw}
                onChange={(e) => setCurPw(e.target.value)}
                className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
              />
            </div>
            <div className="sm:col-span-5">
              <label htmlFor="pw-new" className="block text-xs text-[#CFC1CB] mb-1">
                Neues Passwort (mind. 10 Zeichen)
              </label>
              <input
                id="pw-new"
                name="new_password"
                type="password"
                required
                minLength={10}
                autoComplete="new-password"
                value={newPw}
                onChange={(e) => setNewPw(e.target.value)}
                className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
              />
            </div>
            <button
              type="submit"
              disabled={pwBusy}
              className="sm:col-span-3 h-10 rounded-lg bg-[#6D214F] hover:bg-[#82285f] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3]"
            >
              {pwBusy ? 'Speichere …' : 'Passwort ändern'}
            </button>
          </form>
          {pwMsg && (
            <p role="status" className={`text-xs ${pwMsg.ok ? 'text-[#6EC494]' : 'text-[#E66A6A]'}`}>
              {pwMsg.text}
            </p>
          )}
        </section>
      )}

      {/* Server Mode: Admin User Management */}
      {isAdmin && (
        <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#DE6B9C]" />
              Haushaltskonten verwalten ({users.length})
            </h2>
            {users.length > 1 && (
              <SortControl
                id="users-sort"
                label="Konten sortieren"
                options={USER_SORT_OPTIONS}
                value={userSort}
                direction={userSortDir}
                onChangeValue={setUserSort}
                onToggleDirection={() => setUserSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
              />
            )}
          </div>

          <form onSubmit={handleCreateUser} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
            <div className="sm:col-span-3">
              <label htmlFor="new-u-name" className="block text-xs text-[#CFC1CB] mb-1">
                Benutzername
              </label>
              <input
                id="new-u-name"
                type="text"
                required
                autoComplete="off"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="z. B. anna"
                className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="new-u-display" className="block text-xs text-[#CFC1CB] mb-1">
                Name
              </label>
              <input
                id="new-u-display"
                type="text"
                autoComplete="off"
                value={newDisplay}
                onChange={(e) => setNewDisplay(e.target.value)}
                placeholder="Anna"
                className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="new-u-pw" className="block text-xs text-[#CFC1CB] mb-1">
                Startpasswort (≥ 10)
              </label>
              <input
                id="new-u-pw"
                type="password"
                required
                minLength={10}
                autoComplete="new-password"
                value={newUserPw}
                onChange={(e) => setNewUserPw(e.target.value)}
                className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="new-u-role" className="block text-xs text-[#CFC1CB] mb-1">
                Rolle
              </label>
              <select
                id="new-u-role"
                value={newUserRole}
                onChange={(e) => setNewUserRole(e.target.value === 'admin' ? 'admin' : 'member')}
                className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              >
                <option value="member">Mitglied</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <button
              type="submit"
              className="sm:col-span-2 h-9 inline-flex items-center justify-center gap-1 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3]"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Anlegen
            </button>
          </form>

          {adminMsg && (
            <p role="status" className={`text-xs ${adminMsg.ok ? 'text-[#6EC494]' : 'text-[#E66A6A]'}`}>
              {adminMsg.text}
            </p>
          )}

          <ul className="divide-y divide-[#F5EFF3]/[0.07] text-xs">
            {sortedUsers.map((u) => (
              <li key={u.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[#F5EFF3] font-medium">{u.displayName}</span>{' '}
                  <span className="text-[#A896A3]">
                    @{u.username} · {u.role === 'admin' ? 'Admin' : 'Mitglied'} · {u.isActive ? 'aktiv' : 'deaktiviert'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="password"
                    autoComplete="new-password"
                    aria-label={`Neues Passwort für ${u.username}`}
                    placeholder="Neues Passwort (≥ 10)"
                    value={resetDrafts[u.id] || ''}
                    onChange={(e) => setResetDrafts((prev) => ({ ...prev, [u.id]: e.target.value }))}
                    className="h-8 w-40 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleResetUserPw(u)}
                    className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#F5EFF3]"
                  >
                    Passwort setzen
                  </button>
                  {u.id !== currentUser?.id && (
                    <button
                      type="button"
                      onClick={() => void handleToggleUser(u)}
                      className="h-8 px-2.5 rounded-lg border border-[#F5EFF3]/12 hover:border-[#E66A6A]/50 text-[#CFC1CB] hover:text-[#F5EFF3]"
                    >
                      {u.isActive ? 'Deaktivieren' : 'Aktivieren'}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Server Mode: Local Ollama & Hardware Snapshot */}
      {serverMode && sysStatus && (
        <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-2">
          <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
            <Server className="w-4 h-4 text-[#DE6B9C]" />
            Lokaler Heimserver
          </h2>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-[#CFC1CB] tabular-nums">
            <span>
              Ollama:{' '}
              <span className={sysStatus.ollamaReachable ? 'text-[#6EC494]' : 'text-[#E66A6A]'}>
                {sysStatus.ollamaReachable ? 'erreichbar' : 'nicht erreichbar'}
              </span>
            </span>
            {sysStatus.ramAvailableMb !== null && (
              <span>Freier RAM: {(sysStatus.ramAvailableMb / 1024).toFixed(1)} GB</span>
            )}
            <span>Freier Speicher: {sysStatus.diskFreeGb.toFixed(1)} GB</span>
            <span>
              Geladene Modelle: {sysStatus.runningModels.length > 0 ? sysStatus.runningModels.join(', ') : 'im Ruhezustand'}
            </span>
          </div>
        </section>
      )}

      {/* Location & Active Stores */}
      <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#DE6B9C]" />
              Standort &amp; Märkte
            </h2>
            <p className="text-xs text-[#A896A3] mt-0.5">
              Steuert regionale Prospekte, Aldi-Region und deine Schnellauswahl — inklusive Asia- &amp; Bio-Märkten.
            </p>
          </div>
          <span className="text-xs text-[#CFC1CB] tabular-nums">
            {preferences.selectedStores.length} aktiv
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-2">
            <label htmlFor="loc-plz" className="block text-xs text-[#CFC1CB] mb-1">
              PLZ
            </label>
            <input
              id="loc-plz"
              type="text"
              inputMode="numeric"
              maxLength={5}
              value={preferences.postalCode}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '').slice(0, 5);
                const region = digits.length === 5 ? detectAldiRegion(digits) : preferences.aldiRegion;
                onUpdatePreferences({ postalCode: digits, aldiRegion: region });
              }}
              placeholder="85635"
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3] tabular-nums"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="button"
              disabled={plzBusy}
              onClick={() => void handleLookupPlz()}
              className="w-full h-10 px-3 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3]"
            >
              <Search className="w-3.5 h-3.5" />
              {plzBusy ? 'Prüfe …' : 'PLZ prüfen'}
            </button>
          </div>
          <div className="sm:col-span-4">
            <label htmlFor="loc-city" className="block text-xs text-[#CFC1CB] mb-1">
              Ort
            </label>
            <input
              id="loc-city"
              type="text"
              value={preferences.city}
              onChange={(e) => onUpdatePreferences({ city: e.target.value })}
              placeholder="z. B. Höhenkirchen-Siegertsbrunn"
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
            />
          </div>
          <div className="sm:col-span-4">
            <label htmlFor="loc-nearby" className="block text-xs text-[#CFC1CB] mb-1">
              Nachbarorte (optional)
            </label>
            <input
              id="loc-nearby"
              type="text"
              value={preferences.nearbyAreas}
              onChange={(e) => onUpdatePreferences({ nearbyAreas: e.target.value })}
              placeholder="z. B. Brunnthal, Ottobrunn"
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
            />
          </div>
        </div>

        <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
          <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
            Suchradius, Aldi-Region &amp; REWE-Markt-ID ({preferences.radiusKm} km · {preferences.aldiRegion})
          </summary>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
            <div className="sm:col-span-5">
              <div className="flex items-center justify-between text-xs text-[#CFC1CB] mb-1.5">
                <label htmlFor="loc-radius">Suchradius</label>
                <span className="font-medium text-[#F5EFF3] tabular-nums">{preferences.radiusKm} km</span>
              </div>
              <input
                id="loc-radius"
                type="range"
                min={1}
                max={25}
                value={preferences.radiusKm}
                onChange={(e) =>
                  onUpdatePreferences({ radiusKm: Math.max(1, Math.min(25, Number(e.target.value) || 10)) })
                }
                className="w-full accent-[#C94B82]"
              />
              <p className="text-[11px] text-[#A896A3] mt-1">
                Nur für relevante Märkte — keine Fahrt- oder Distanzkostenberechnung.
              </p>
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="loc-aldi" className="block text-xs text-[#CFC1CB] mb-1">
                Aldi-Region
              </label>
              <select
                id="loc-aldi"
                value={preferences.aldiRegion}
                onChange={(e) => {
                  const region: AldiRegion = e.target.value === 'Aldi Nord' ? 'Aldi Nord' : 'Aldi Süd';
                  onUpdatePreferences({
                    aldiRegion: region,
                    selectedStores: swapAldiInStores(preferences.selectedStores, region),
                  });
                }}
                className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              >
                <option value="Aldi Süd">Aldi Süd</option>
                <option value="Aldi Nord">Aldi Nord</option>
              </select>
            </div>
            <div className="sm:col-span-4">
              <label htmlFor="loc-rewe" className="block text-xs text-[#CFC1CB] mb-1">
                REWE-Markt-ID (nur Ziffern)
              </label>
              <input
                id="loc-rewe"
                type="text"
                inputMode="numeric"
                value={preferences.reweMarketId}
                onChange={(e) =>
                  onUpdatePreferences({ reweMarketId: e.target.value.replace(/\D/g, '').slice(0, 12) })
                }
                placeholder="840153"
                className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3] tabular-nums"
              />
            </div>
          </div>
        </details>

        {plzMsg && (
          <p role="status" className={`text-xs ${plzMsg.ok ? 'text-[#6EC494]' : 'text-[#E66A6A]'}`}>
            {plzMsg.text}
          </p>
        )}

        {reweMarkets.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs text-[#CFC1CB]">Gefundene REWE-Märkte (klicken zum Übernehmen):</p>
            <div className="flex flex-wrap gap-2">
              {reweMarkets.map((m) => (
                <button
                  key={m.marketId}
                  type="button"
                  onClick={() => onUpdatePreferences({ reweMarketId: m.marketId })}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs text-left transition-colors ${
                    preferences.reweMarketId === m.marketId
                      ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                      : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  <span className="font-medium text-[#F5EFF3]">{m.name || 'REWE'}</span>{' '}
                  <span className="text-[#A896A3] tabular-nums">
                    ({m.marketId}){m.street ? ` · ${m.street}` : ''}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-3 pt-2 border-t border-[#F5EFF3]/[0.08]">
          <p className="text-xs text-[#CFC1CB] inline-flex items-center gap-1.5">
            <Store className="w-3.5 h-3.5 text-[#DE6B9C]" />
            Schnellauswahl &amp; aktive Märkte
          </p>
          <div className="flex flex-wrap gap-2">
            {primaryStores.map((storeName) => {
              const active = preferences.selectedStores.includes(storeName);
              return (
                <button
                  key={storeName}
                  type="button"
                  onClick={() => toggleStore(storeName)}
                  aria-pressed={active}
                  className={`h-8 px-3 rounded-lg border text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                      : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  {storeName}
                </button>
              );
            })}
            {customStores.map((storeName) => (
              <span
                key={storeName}
                className="h-8 pl-3 pr-1.5 inline-flex items-center gap-1.5 rounded-lg border bg-[#6D214F] border-[#C94B82] text-xs font-medium text-[#F5EFF3]"
              >
                {storeName}
                <button
                  type="button"
                  onClick={() => toggleStore(storeName)}
                  aria-label={`Markt ${storeName} entfernen`}
                  className="p-0.5 rounded hover:bg-[#F5EFF3]/15"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>

          <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
            <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
              Weitere Märkte anzeigen (+{extraStoreCount}: Asia, Bio, International, Großhandel …)
            </summary>
            <div className="mt-3 space-y-3">
              <div className="relative max-w-xs">
                <Search className="w-3.5 h-3.5 text-[#A896A3] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  aria-label="Märkte durchsuchen"
                  value={storeSearch}
                  onChange={(e) => setStoreSearch(e.target.value)}
                  placeholder="Markt suchen (z. B. Go Asia, Denn's) …"
                  className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#F5EFF3]"
                />
              </div>
              {STORE_GROUPS.map((group) => {
                const items = storeQuery
                  ? group.items.filter((s) => s.toLowerCase().includes(storeQuery))
                  : group.items;
                if (items.length === 0) return null;
                return (
                  <div key={group.id} className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-[#DE6B9C]">{group.label}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {items.map((storeName) => {
                        const active = preferences.selectedStores.includes(storeName);
                        return (
                          <button
                            key={storeName}
                            type="button"
                            onClick={() => toggleStore(storeName)}
                            aria-pressed={active}
                            className={`h-7 px-2.5 rounded-md border text-xs transition-colors ${
                              active
                                ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                                : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                            }`}
                          >
                            {storeName}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </details>

          <form onSubmit={handleAddCustomStore} className="flex flex-wrap gap-2 pt-1">
            <label htmlFor="custom-store-input" className="sr-only">
              Eigenen lokalen Markt hinzufügen
            </label>
            <input
              id="custom-store-input"
              type="text"
              value={customStoreDraft}
              onChange={(e) => setCustomStoreDraft(e.target.value)}
              placeholder="Eigenen Markt ergänzen (z. B. lokaler Asia-Shop, Hofladen)"
              className="flex-1 min-w-[220px] h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3]"
            />
            <button
              type="submit"
              className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3]"
            >
              <Plus className="w-3.5 h-3.5" />
              Markt hinzufügen
            </button>
          </form>
        </div>
      </section>

      {/* Cooking & Offer Preferences */}
      <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
        <h2 className="text-sm font-semibold text-[#F5EFF3]">Koch- &amp; Angebotspräferenzen</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="pref-diet" className="block text-xs text-[#CFC1CB] mb-1">
              Ernährungsform
            </label>
            <select
              id="pref-diet"
              value={preferences.diet}
              onChange={(e) => onUpdatePreferences({ diet: e.target.value })}
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
            >
              {DIET_OPTIONS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="pref-servings" className="block text-xs text-[#CFC1CB] mb-1">
              Standard-Portionen
            </label>
            <input
              id="pref-servings"
              type="number"
              min="1"
              max="12"
              value={preferences.servings}
              onChange={(e) =>
                onUpdatePreferences({ servings: Math.max(1, Number.parseInt(e.target.value, 10) || 2) })
              }
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3] tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="pref-time" className="block text-xs text-[#CFC1CB] mb-1">
              Max. Kochzeit Alltag (Min.)
            </label>
            <input
              id="pref-time"
              type="number"
              min="10"
              max="180"
              step="5"
              value={preferences.maxPrepMinutes}
              onChange={(e) =>
                onUpdatePreferences({
                  maxPrepMinutes: Math.max(10, Number.parseInt(e.target.value, 10) || 30),
                })
              }
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3] tabular-nums"
            />
          </div>
        </div>

        <div>
          <p className="text-xs text-[#CFC1CB] mb-2">Bevorzugte Küchen (Schnellauswahl)</p>
          <div className="flex flex-wrap gap-2">
            {visibleQuickCuisines.map((c) => {
              const active = preferences.cuisines.includes(c);
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => onUpdatePreferences({ cuisines: toggleStringInList(preferences.cuisines, c, 1) })}
                  aria-pressed={active}
                  className={`h-8 px-3 rounded-lg border text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                      : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  {c}
                </button>
              );
            })}
          </div>
        </div>

        <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
          <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
            Weitere Länderküchen &amp; Kochstile ({preferences.cuisines.length} Küchen · {cookingStyles.length} Stile)
          </summary>
          <div className="mt-3 space-y-3">
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-[#DE6B9C]">Länder- &amp; Regionalküchen</p>
              <div className="flex flex-wrap gap-1.5">
                {REGIONAL_CUISINE_OPTIONS.map((c) => {
                  const active = preferences.cuisines.includes(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onUpdatePreferences({ cuisines: toggleStringInList(preferences.cuisines, c, 1) })}
                      aria-pressed={active}
                      className={`h-7 px-2.5 rounded-md border text-xs transition-colors ${
                        active
                          ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                          : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                      }`}
                    >
                      {c}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-[#DE6B9C]">Kochstile &amp; Zubereitungsarten</p>
              <div className="flex flex-wrap gap-1.5">
                {COOKING_STYLE_OPTIONS.map((style) => {
                  const active = cookingStyles.includes(style);
                  return (
                    <button
                      key={style}
                      type="button"
                      onClick={() => onUpdatePreferences({ cookingStyles: toggleStringInList(cookingStyles, style) })}
                      aria-pressed={active}
                      className={`h-7 px-2.5 rounded-md border text-xs transition-colors ${
                        active
                          ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                          : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                      }`}
                    >
                      {style}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </details>

        <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
          <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
            Unverträglichkeiten &amp; Ernährungs-Tags{dietaryTags.length > 0 ? ` (${dietaryTags.length} aktiv)` : ''}
          </summary>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {DIETARY_TAG_OPTIONS.map((tag) => {
              const active = dietaryTags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onUpdatePreferences({ dietaryTags: toggleStringInList(dietaryTags, tag) })}
                  aria-pressed={active}
                  className={`h-7 px-2.5 rounded-md border text-xs transition-colors ${
                    active
                      ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                      : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </details>

        <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
          <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
            Bevorzugte Lebensmittel &amp; Aromen{preferredFoods.length > 0 ? ` (${preferredFoods.length} aktiv)` : ''}
          </summary>
          <div className="mt-3 space-y-3">
            {preferredFoods.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pb-2 border-b border-[#F5EFF3]/[0.08]">
                {preferredFoods.map((food) => (
                  <span
                    key={food}
                    className="h-7 pl-2.5 pr-1 inline-flex items-center gap-1 rounded-md bg-[#6D214F] border border-[#C94B82] text-xs text-[#F5EFF3]"
                  >
                    {food}
                    <button
                      type="button"
                      onClick={() => onUpdatePreferences({ preferredFoods: preferredFoods.filter((f) => f !== food) })}
                      aria-label={`${food} entfernen`}
                      className="p-0.5 rounded hover:bg-[#F5EFF3]/15"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            {PREFERRED_FOOD_GROUPS.map((group) => (
              <div key={group.id} className="space-y-1.5">
                <p className="text-[11px] font-semibold text-[#DE6B9C]">{group.label}</p>
                <div className="flex flex-wrap gap-1.5">
                  {group.items.map((food) => {
                    const active = preferredFoods.includes(food);
                    return (
                      <button
                        key={food}
                        type="button"
                        onClick={() => onUpdatePreferences({ preferredFoods: toggleStringInList(preferredFoods, food) })}
                        aria-pressed={active}
                        className={`h-7 px-2.5 rounded-md border text-xs transition-colors ${
                          active
                            ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                            : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3]'
                        }`}
                      >
                        {food}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <form onSubmit={handleAddCustomFood} className="flex flex-wrap gap-2 pt-1">
              <input
                type="text"
                aria-label="Eigene Lieblingszutat hinzufügen"
                value={customFoodDraft}
                onChange={(e) => setCustomFoodDraft(e.target.value)}
                placeholder="Eigene Zutat ergänzen (z. B. Koriander, Thai-Basilikum, Schwarzer Essig)"
                className="flex-1 min-w-[220px] h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
              <button
                type="submit"
                className="h-8 px-3 inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs text-[#F5EFF3]"
              >
                <Plus className="w-3.5 h-3.5" />
                Hinzufügen
              </button>
            </form>
          </div>
        </details>

        <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
          <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
            Weitere Koch- &amp; Vorratsregeln (Schärfe, Erfahrung, Standard-Haltbarkeit, eigene Tags)
          </summary>
          <div className="mt-3 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label htmlFor="pref-spice" className="block text-xs text-[#CFC1CB] mb-1">
                  Schärfegrad
                </label>
                <select
                  id="pref-spice"
                  value={preferences.spiceLevel ?? 'mittel'}
                  onChange={(e) => onUpdatePreferences({ spiceLevel: e.target.value as SpiceLevel })}
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                >
                  {SPICE_LEVEL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="pref-skill" className="block text-xs text-[#CFC1CB] mb-1">
                  Koch-Erfahrung
                </label>
                <select
                  id="pref-skill"
                  value={preferences.skillLevel ?? 'alltag'}
                  onChange={(e) => onUpdatePreferences({ skillLevel: e.target.value as SkillLevel })}
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                >
                  {SKILL_LEVEL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="pref-weekend-time" className="block text-xs text-[#CFC1CB] mb-1">
                  Max. Kochzeit Wochenende (Min.)
                </label>
                <input
                  id="pref-weekend-time"
                  type="number"
                  min="15"
                  max="240"
                  step="5"
                  value={preferences.weekendMaxPrepMinutes ?? 60}
                  onChange={(e) =>
                    onUpdatePreferences({
                      weekendMaxPrepMinutes: Math.max(15, Number.parseInt(e.target.value, 10) || 60),
                    })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="pref-open-days" className="block text-xs text-[#CFC1CB] mb-1">
                  Haltbarkeit nach Öffnen (Standard-Tage)
                </label>
                <input
                  id="pref-open-days"
                  type="number"
                  min="1"
                  max="180"
                  value={preferences.defaultOpenShelfLifeDays ?? 5}
                  onChange={(e) =>
                    onUpdatePreferences({
                      defaultOpenShelfLifeDays: Math.max(1, Number.parseInt(e.target.value, 10) || 5),
                    })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
              <div>
                <label htmlFor="pref-warn-days" className="block text-xs text-[#CFC1CB] mb-1">
                  Frühwarnung vor Ablauf (Tage)
                </label>
                <input
                  id="pref-warn-days"
                  type="number"
                  min="1"
                  max="30"
                  value={preferences.expiryWarningDays ?? 5}
                  onChange={(e) =>
                    onUpdatePreferences({
                      expiryWarningDays: Math.max(1, Number.parseInt(e.target.value, 10) || 5),
                    })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-[#CFC1CB] cursor-pointer sm:pt-5">
                <input
                  type="checkbox"
                  checked={preferences.planLeftovers ?? true}
                  onChange={(e) => onUpdatePreferences({ planLeftovers: e.target.checked })}
                  className="accent-[#C94B82]"
                />
                Reste / Vorkochen einplanen
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-[#CFC1CB] cursor-pointer sm:pt-5">
                <input
                  type="checkbox"
                  checked={preferences.assumeBasicPantry ?? true}
                  onChange={(e) => onUpdatePreferences({ assumeBasicPantry: e.target.checked })}
                  className="accent-[#C94B82]"
                />
                Salz, Pfeffer &amp; Öl voraussetzen
              </label>
            </div>

            <div className="space-y-2 pt-2 border-t border-[#F5EFF3]/[0.07]">
              <p className="text-xs text-[#CFC1CB]">Eigene Vorrats-Tags</p>
              {customTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {customTags.map((tag) => (
                    <span
                      key={tag}
                      className="h-7 pl-2.5 pr-1 inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/15 text-xs text-[#F5EFF3]"
                    >
                      {tag}
                      <button
                        type="button"
                        onClick={() => onUpdatePreferences({ customTags: customTags.filter((t) => t !== tag) })}
                        aria-label={`Tag ${tag} entfernen`}
                        className="p-0.5 rounded hover:bg-[#F5EFF3]/15 text-[#A896A3] hover:text-[#F5EFF3]"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <form onSubmit={handleAddCustomTag} className="flex flex-wrap gap-2">
                <input
                  type="text"
                  aria-label="Eigenen Vorrats-Tag anlegen"
                  value={customTagDraft}
                  onChange={(e) => setCustomTagDraft(e.target.value)}
                  placeholder="z. B. Go Asia, Gäste, Schnell"
                  className="flex-1 min-w-[200px] h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                />
                <button
                  type="submit"
                  className="h-8 px-3 inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs text-[#F5EFF3]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tag anlegen
                </button>
              </form>
            </div>
          </div>
        </details>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="pref-region" className="block text-xs text-[#CFC1CB] mb-1">
              Region / Supermarkt-Hinweis
            </label>
            <input
              id="pref-region"
              type="text"
              value={preferences.locationHint}
              onChange={(e) => onUpdatePreferences({ locationHint: e.target.value })}
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
            />
          </div>
          <div>
            <label htmlFor="pref-dislikes" className="block text-xs text-[#CFC1CB] mb-1">
              Abneigungen / Allergien (Freitext)
            </label>
            <input
              id="pref-dislikes"
              type="text"
              value={preferences.dislikes}
              onChange={(e) => onUpdatePreferences({ dislikes: e.target.value })}
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3]"
            />
          </div>
        </div>
      </section>

      {/* Kitchen Equipment */}
      <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#F5EFF3] tabular-nums">
              Küchenausstattung ({equipmentActive} von {equipmentTotal} aktiv)
            </h2>
            <p className="text-xs text-[#A896A3] mt-0.5">
              Ohne „Küchenwaage“ zeigen Rezepte automatisch Haushaltsmaße (EL, Tassen, Stück).
            </p>
          </div>
          <div className="relative w-full sm:w-56">
            <Search className="w-3.5 h-3.5 text-[#A896A3] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Küchengeräte durchsuchen"
              value={equipSearch}
              onChange={(e) => setEquipSearch(e.target.value)}
              placeholder="Gerät suchen (z. B. Wok, Airfryer) …"
              className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#F5EFF3]"
            />
          </div>
        </div>

        <div className="space-y-2.5">
          {EQUIPMENT_GROUPS.map((group, idx) => {
            const visibleItems = equipQuery
              ? group.items.filter((name) => name.toLowerCase().includes(equipQuery))
              : group.items;
            if (visibleItems.length === 0) return null;
            const activeInGroup = group.items.filter((name) => Boolean(equipment[name])).length;
            const isDefaultOpen = idx === 0;
            if (isDefaultOpen && !equipQuery) {
              return (
                <div key={group.id} className="space-y-2">
                  <p className="text-xs font-medium text-[#CFC1CB] tabular-nums">
                    {group.label} ({activeInGroup}/{group.items.length})
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {visibleItems.map((name) => (
                      <label
                        key={name}
                        className="flex items-center gap-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 px-3 py-2 text-xs text-[#F5EFF3] cursor-pointer hover:border-[#C94B82]/40"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(equipment[name])}
                          onChange={() => onToggleEquipment(name)}
                          className="accent-[#C94B82]"
                        />
                        <span>{name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            }
            return (
              <details
                key={group.id}
                open={Boolean(equipQuery) || undefined}
                className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5"
              >
                <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer tabular-nums">
                  {group.label} ({activeInGroup}/{group.items.length})
                </summary>
                <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {visibleItems.map((name) => (
                    <label
                      key={name}
                      className="flex items-center gap-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 px-3 py-2 text-xs text-[#F5EFF3] cursor-pointer hover:border-[#C94B82]/40"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(equipment[name])}
                        onChange={() => onToggleEquipment(name)}
                        className="accent-[#C94B82]"
                      />
                      <span>{name}</span>
                    </label>
                  ))}
                </div>
              </details>
            );
          })}

          {customEquipmentKeys.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <p className="text-xs font-medium text-[#DE6B9C]">Eigene Geräte</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {customEquipmentKeys
                  .filter((k) => !equipQuery || k.toLowerCase().includes(equipQuery))
                  .map((name) => (
                    <label
                      key={name}
                      className="flex items-center gap-2.5 rounded-lg bg-[#241B28] border border-[#C94B82]/30 px-3 py-2 text-xs text-[#F5EFF3] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(equipment[name])}
                        onChange={() => onToggleEquipment(name)}
                        className="accent-[#C94B82]"
                      />
                      <span>{name}</span>
                    </label>
                  ))}
              </div>
            </div>
          )}
        </div>

        <form onSubmit={handleAddCustomEquipment} className="flex flex-wrap gap-2 pt-1">
          <input
            type="text"
            aria-label="Eigenes Küchengerät hinzufügen"
            value={customEquipDraft}
            onChange={(e) => setCustomEquipDraft(e.target.value)}
            placeholder="Eigenes Gerät ergänzen (z. B. Nudelmaschine, Thermomix, Hotpot-Topf)"
            className="flex-1 min-w-[220px] h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3]"
          />
          <button
            type="submit"
            className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3]"
          >
            <Plus className="w-3.5 h-3.5" />
            Gerät hinzufügen
          </button>
        </form>
      </section>

      {/* Exclusion Rules */}
      <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#F5EFF3]">
            Ausschlussregeln ({excludedRules.length})
          </h2>
          {excludedRules.length > 1 && (
            <SortControl
              id="rules-sort"
              label="Ausschlussregeln sortieren"
              options={RULE_SORT_OPTIONS}
              value={ruleSort}
              direction={ruleSortDir}
              onChangeValue={setRuleSort}
              onToggleDirection={() => setRuleSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
            />
          )}
        </div>
        <form onSubmit={handleAddRule} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <input
            type="text"
            aria-label="Zutat oder Gericht ausschließen"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="z. B. Pilze, Rosenkohl"
            className="sm:col-span-5 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3]"
          />
          <select
            aria-label="Ausschluss-Modus"
            value={mode}
            onChange={(e) => setMode(e.target.value as ExcludedRule['mode'])}
            className="sm:col-span-3 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
          >
            <option value="never">Dauerhaft ausschließen</option>
            <option value="snooze">Pausieren bis Datum</option>
            <option value="max_per_week">Max. pro Woche</option>
          </select>
          <input
            type={mode === 'snooze' ? 'date' : 'text'}
            aria-label="Wert für Ausschlussregel"
            disabled={mode === 'never'}
            value={param}
            onChange={(e) => setParam(e.target.value)}
            placeholder={mode === 'max_per_week' ? 'z. B. 1' : '—'}
            className="sm:col-span-2 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] disabled:opacity-40"
          />
          <button
            type="submit"
            className="sm:col-span-2 h-9 inline-flex items-center justify-center gap-1 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3]"
          >
            <Plus className="w-3.5 h-3.5" />
            Regel anlegen
          </button>
        </form>
        <ul className="divide-y divide-[#F5EFF3]/[0.07] text-sm">
          {sortedRules.map((rule) => (
            <li key={rule.id} className="py-2 flex items-center justify-between gap-2">
              <span className="text-[#F5EFF3]">
                {rule.itemName}{' '}
                <span className="text-xs text-[#A896A3]">
                  ·{' '}
                  {rule.mode === 'never'
                    ? 'dauerhaft'
                    : rule.mode === 'snooze'
                      ? `pausiert bis ${rule.snoozeUntil}`
                      : `max. ${rule.maxPerWeek}× pro Woche`}
                </span>
              </span>
              <button
                type="button"
                onClick={() => onDeleteExcluded(rule.id)}
                aria-label={`Regel ${rule.itemName} löschen`}
                className="p-1 text-[#A896A3] hover:text-[#E66A6A]"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* Vorratsdosen (500 ml Tupperware), Stauraum & Kochrhythmus */}
      <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
              <Box className="w-4 h-4 text-[#DE6B9C]" />
              Vorratsdosen, Stauraum &amp; Kochrhythmus
            </h2>
            <p className="text-xs text-[#A896A3] mt-0.5">
              Standardmäßig auf 1 Person, Batch-Cooking und 500-ml-Tupperware (80 % Füllmenge im Gefrierfach) eingestellt.
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-medium text-[#CFC1CB]">Bevorzugter Kochrhythmus</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {(Object.keys(COOKING_RHYTHM_LABELS) as CookingRhythm[]).map((r) => {
              const active = cookingRhythm === r;
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => onUpdatePreferences({ cookingRhythm: r })}
                  className={`rounded-lg border p-2.5 text-left transition-colors ${
                    active
                      ? 'border-[#C94B82] bg-[#6D214F]/45 text-[#F5EFF3]'
                      : 'border-[#F5EFF3]/10 bg-[#18121B] text-[#CFC1CB] hover:border-[#F5EFF3]/25'
                  }`}
                >
                  <div className="text-xs font-semibold">{COOKING_RHYTHM_LABELS[r].label}</div>
                  <div className="mt-0.5 text-[11px] text-[#A896A3] leading-snug">
                    {COOKING_RHYTHM_LABELS[r].hint}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-[#F5EFF3]/[0.08] pt-4">
          <div className="space-y-1.5">
            <label htmlFor="store-dry" className="block text-xs text-[#CFC1CB]">
              Trockenvorrat (Langzeit)
            </label>
            <select
              id="store-dry"
              value={storageProfile.dry}
              onChange={(e) =>
                onUpdatePreferences({
                  storageProfile: { ...storageProfile, dry: e.target.value as StorageProfile['dry'] },
                })
              }
              className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
            >
              {(['small', 'medium', 'large'] as const).map((t) => (
                <option key={t} value={t}>
                  {STORAGE_TIER_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="store-fridge" className="block text-xs text-[#CFC1CB]">
              Kühlschrank · max. Dosen
            </label>
            <div className="grid grid-cols-[1fr_72px] gap-1.5">
              <select
                id="store-fridge"
                value={storageProfile.fridge}
                onChange={(e) =>
                  onUpdatePreferences({
                    storageProfile: { ...storageProfile, fridge: e.target.value as StorageProfile['fridge'] },
                  })
                }
                className="h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              >
                {(['small', 'medium', 'large'] as const).map((t) => (
                  <option key={t} value={t}>
                    {STORAGE_TIER_LABELS[t]}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                max={60}
                aria-label="Maximale Dosen im Kühlschrank"
                value={storageProfile.fridgeMaxBoxes}
                onChange={(e) =>
                  onUpdatePreferences({
                    storageProfile: { ...storageProfile, fridgeMaxBoxes: Math.max(0, Number(e.target.value) || 0) },
                  })
                }
                className="h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="store-freezer" className="block text-xs text-[#CFC1CB]">
              Gefrierfach · max. Dosen
            </label>
            <div className="grid grid-cols-[1fr_72px] gap-1.5">
              <select
                id="store-freezer"
                value={storageProfile.freezer}
                onChange={(e) =>
                  onUpdatePreferences({
                    storageProfile: { ...storageProfile, freezer: e.target.value as StorageProfile['freezer'] },
                  })
                }
                className="h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              >
                {(['tiny', 'small', 'medium', 'large'] as const).map((t) => (
                  <option key={t} value={t}>
                    {STORAGE_TIER_LABELS[t]}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                max={60}
                aria-label="Maximale Dosen im Gefrierfach"
                value={storageProfile.freezerMaxBoxes}
                onChange={(e) =>
                  onUpdatePreferences({
                    storageProfile: { ...storageProfile, freezerMaxBoxes: Math.max(0, Number(e.target.value) || 0) },
                  })
                }
                className="h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
              />
            </div>
          </div>
        </div>

        <div className="space-y-2.5 border-t border-[#F5EFF3]/[0.08] pt-4">
          <span className="block text-xs font-medium text-[#CFC1CB]">Deine Tupperware / Vorratsdosen</span>
          <div className="divide-y divide-[#F5EFF3]/[0.07]">
            {containers.map((box) => (
              <div key={box.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <span className="font-medium text-[#F5EFF3]">{box.label}</span>{' '}
                  <span className="text-[#A896A3] tabular-nums">({box.volumeMl} ml)</span>
                  <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-[#A896A3]">
                    {(
                      [
                        ['freezerSafe', 'Gefrierfach'],
                        ['microwaveSafe', 'Mikrowelle'],
                        ['leakProof', 'Auslaufsicher'],
                      ] as const
                    ).map(([flag, lbl]) => (
                      <label key={flag} className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={box[flag]}
                          onChange={(e) => updateContainer(box.id, { [flag]: e.target.checked })}
                          className="accent-[#C94B82]"
                        />
                        {lbl}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    aria-label={`Anzahl ${box.label}`}
                    value={box.count}
                    onChange={(e) => updateContainer(box.id, { count: Math.max(0, Number(e.target.value) || 0) })}
                    className="h-8 w-16 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] tabular-nums"
                  />
                  <span className="text-[#A896A3]">Stk.</span>
                  {containers.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeContainer(box.id)}
                      aria-label={`${box.label} entfernen`}
                      className="p-1 text-[#A896A3] hover:text-[#E66A6A]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
            <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer">
              Weitere Dosengröße hinzufügen
            </summary>
            <form onSubmit={handleAddContainer} className="mt-3 grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                value={newBoxLabel}
                onChange={(e) => setNewBoxLabel(e.target.value)}
                placeholder="Bezeichnung (z. B. Glasbox 900 ml)"
                className="sm:col-span-5 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
              <input
                type="number"
                min={50}
                max={10000}
                step={50}
                value={newBoxVol}
                onChange={(e) => setNewBoxVol(Number(e.target.value) || 500)}
                aria-label="Volumen in ml"
                className="sm:col-span-3 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
              />
              <input
                type="number"
                min={1}
                max={100}
                value={newBoxCount}
                onChange={(e) => setNewBoxCount(Number(e.target.value) || 1)}
                aria-label="Stückzahl"
                className="sm:col-span-2 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
              />
              <button
                type="submit"
                className="sm:col-span-2 h-9 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3]"
              >
                + Dose
              </button>
              <div className="sm:col-span-12 flex flex-wrap gap-2 pt-1 text-[11px]">
                {CONTAINER_PRESETS.map((p) => (
                  <button
                    key={p.volumeMl}
                    type="button"
                    onClick={() => {
                      setNewBoxLabel(p.label);
                      setNewBoxVol(p.volumeMl);
                    }}
                    className="text-[#DE6B9C] hover:underline"
                  >
                    {p.volumeMl} ml
                  </button>
                ))}
              </div>
            </form>
          </details>

          <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
            <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer tabular-nums">
              Angebots-Vorrat &amp; Rabatt-Schwellen (Trocken ab −{stockUpStrategy.minDryDiscountPercent} % · Frisch ab −
              {stockUpStrategy.minFreshDiscountPercent} %)
            </summary>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[#A896A3]">Strategie</span>
                <select
                  value={stockUpStrategy.mode}
                  onChange={(e) =>
                    onUpdatePreferences({
                      stockUpStrategy: { ...stockUpStrategy, mode: e.target.value as StockUpMode },
                    })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-[#F5EFF3]"
                >
                  <option value="aggressive_dry">Stark auf Trockenvorrat</option>
                  <option value="balanced">Ausgewogen</option>
                  <option value="minimal">Zurückhaltend</option>
                  <option value="off">Aus</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[#A896A3]">Monats-Reserve (%)</span>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={stockUpStrategy.monthlyReservePercent}
                  onChange={(e) =>
                    onUpdatePreferences({
                      stockUpStrategy: {
                        ...stockUpStrategy,
                        monthlyReservePercent: Math.max(0, Math.min(60, Number(e.target.value) || 0)),
                      },
                    })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-[#F5EFF3] tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#A896A3]">Trocken ab (% Rabatt)</span>
                <input
                  type="number"
                  min={5}
                  max={70}
                  value={stockUpStrategy.minDryDiscountPercent}
                  onChange={(e) =>
                    onUpdatePreferences({
                      stockUpStrategy: {
                        ...stockUpStrategy,
                        minDryDiscountPercent: Math.max(5, Math.min(70, Number(e.target.value) || 20)),
                      },
                    })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-[#F5EFF3] tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#A896A3]">Frisch ab (% Rabatt)</span>
                <input
                  type="number"
                  min={15}
                  max={80}
                  value={stockUpStrategy.minFreshDiscountPercent}
                  onChange={(e) =>
                    onUpdatePreferences({
                      stockUpStrategy: {
                        ...stockUpStrategy,
                        minFreshDiscountPercent: Math.max(15, Math.min(80, Number(e.target.value) || 35)),
                      },
                    })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-[#F5EFF3] tabular-nums"
                />
              </label>
            </div>
          </details>
        </div>
      </section>

      {/* Saved Detailed Kitchen Appliances (captured on phone) */}
      <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
              <Wrench className="w-4 h-4 text-[#DE6B9C]" />
              Erfasste Geräte mit Details ({appliances.length})
            </h2>
            <p className="text-xs text-[#A896A3] mt-0.5">
              Neue Geräte fotografierst du direkt im Handy-Modus unter „Gerät“ — eindeutige Geräte werden per 1-Tipp bestätigt, Größen bei Bedarf erfragt oder geschätzt.
            </p>
          </div>
          {onSwitchToMobile && (
            <button
              type="button"
              onClick={onSwitchToMobile}
              className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border border-[#F5EFF3]/12 bg-[#18121B] hover:border-[#C94B82]/50 text-xs text-[#F5EFF3]"
            >
              <Smartphone className="w-3.5 h-3.5 text-[#DE6B9C]" />
              Zum Handy-Modus
            </button>
          )}
        </div>
        {appliances.length === 0 ? (
          <p className="text-xs text-[#A896A3]">Noch keine Gerätedetails hinterlegt.</p>
        ) : (
          <ul className="divide-y divide-[#F5EFF3]/[0.07] text-xs">
            {appliances.map((ap) => (
              <li key={ap.id} className="py-2.5 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#F5EFF3]">
                    {ap.name}{' '}
                    <span className="text-xs font-normal text-[#A896A3]">· {ap.category}</span>
                  </p>
                  {ap.specs.length > 0 && (
                    <p className="mt-0.5 text-[#CFC1CB]">
                      {ap.specs.map((s, idx) => (
                        <React.Fragment key={s.key}>
                          {idx > 0 ? ' · ' : ''}
                          {s.label}: {s.value}
                          {s.estimated ? <span className="text-[#E4B45C]"> (geschätzt)</span> : null}
                        </React.Fragment>
                      ))}
                    </p>
                  )}
                  {ap.notes && <p className="mt-0.5 text-[#A896A3]">{ap.notes}</p>}
                </div>
                {onDeleteAppliance && (
                  <button
                    type="button"
                    onClick={() => onDeleteAppliance(ap.id)}
                    aria-label={`${ap.name} löschen`}
                    className="p-1 text-[#A896A3] hover:text-[#E66A6A]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Local Ollama Model Picker & PSU Power Profile */}
      <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#F5EFF3]">Lokale Ollama-Modelle</h2>
          <span className="text-xs text-[#A896A3]">Ausschließlich Loopback (127.0.0.1:11434)</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="mod-recipe" className="block text-xs text-[#CFC1CB] mb-1">
              Rezept- &amp; Planungsmodell
            </label>
            <select
              id="mod-recipe"
              value={preferences.recipeModel}
              onChange={(e) => onUpdatePreferences({ recipeModel: e.target.value })}
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
            >
              {AVAILABLE_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="mod-vision" className="block text-xs text-[#CFC1CB] mb-1">
              Vision- &amp; Scanner-Modell
            </label>
            <select
              id="mod-vision"
              value={preferences.visionModel}
              onChange={(e) => onUpdatePreferences({ visionModel: e.target.value })}
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
            >
              {AVAILABLE_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <details className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] px-3.5 py-2.5">
          <summary className="text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer inline-flex items-center gap-2 tabular-nums">
            <Cpu className="w-3.5 h-3.5 text-[#DE6B9C]" />
            Netzteil-Limit (PSU) &amp; Kontext-Budget ·{' '}
            {powerProfile.maxThreads === 0 ? 'Auto-Threads' : `${powerProfile.maxThreads} Threads`} ·{' '}
            {powerProfile.cooldownSeconds} s Pause · max. {powerProfile.maxPromptTokens} Tokens
          </summary>
          <div className="mt-3 space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['eco', 'Sparsam', '2 Threads · 4 s Pause'],
                  ['balanced', 'Ausgewogen', '4 Threads · 2 s Pause'],
                  ['full', 'Volle Leistung', 'Auto · 0,5 s Pause'],
                ] as const
              ).map(([preset, title, sub]) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyPowerPreset(preset)}
                  className={`rounded-lg border p-2 text-left text-xs ${
                    powerProfile.mode === preset
                      ? 'border-[#C94B82] bg-[#6D214F]/45 text-[#F5EFF3]'
                      : 'border-[#F5EFF3]/10 bg-[#241B28] text-[#CFC1CB]'
                  }`}
                >
                  <div className="font-semibold">{title}</div>
                  <div className="text-[11px] text-[#A896A3] tabular-nums">{sub}</div>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[#A896A3]">Max. CPU-Threads (0 = Auto)</span>
                <input
                  type="number"
                  min={0}
                  max={32}
                  value={powerProfile.maxThreads}
                  onChange={(e) =>
                    onUpdatePreferences({
                      llmPowerProfile: { ...powerProfile, maxThreads: Math.max(0, Math.min(32, Number(e.target.value) || 0)) },
                    })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-[#F5EFF3] tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#A896A3]">Pause zwischen Jobs (Sek.)</span>
                <input
                  type="number"
                  min={0}
                  max={30}
                  step={0.5}
                  value={powerProfile.cooldownSeconds}
                  onChange={(e) =>
                    onUpdatePreferences({
                      llmPowerProfile: {
                        ...powerProfile,
                        cooldownSeconds: Math.max(0, Math.min(30, Number(e.target.value) || 0)),
                      },
                    })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-[#F5EFF3] tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#A896A3]">Max. Prompt-Tokens</span>
                <input
                  type="number"
                  min={1500}
                  max={6500}
                  step={100}
                  value={powerProfile.maxPromptTokens}
                  onChange={(e) =>
                    onUpdatePreferences({
                      llmPowerProfile: {
                        ...powerProfile,
                        maxPromptTokens: Math.max(1500, Math.min(6500, Number(e.target.value) || 2800)),
                      },
                    })
                  }
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-[#F5EFF3] tabular-nums"
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-xs text-[#CFC1CB] cursor-pointer">
              <input
                type="checkbox"
                checked={powerProfile.batchSameModel}
                onChange={(e) =>
                  onUpdatePreferences({
                    llmPowerProfile: { ...powerProfile, batchSameModel: e.target.checked },
                  })
                }
                className="accent-[#C94B82]"
              />
              Aufgaben für dasselbe Modell bündeln (vermeidet Lastspitzen durch ständiges Nachladen)
            </label>
          </div>
        </details>
        {!serverMode && (
          <div className="pt-2 border-t border-[#F5EFF3]/10 flex justify-end">
            <button
              type="button"
              onClick={onResetDemoData}
              className="h-9 px-3 rounded-lg border border-[#F5EFF3]/12 hover:border-[#E66A6A]/50 text-xs text-[#A896A3] hover:text-[#F5EFF3]"
            >
              Lokale Beispieldaten zurücksetzen
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
