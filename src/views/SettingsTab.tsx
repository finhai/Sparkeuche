import React, { useEffect, useState } from 'react';
import { Download, KeyRound, MapPin, Plus, Search, Server, Shield, Store, Trash2, UserPlus, X } from 'lucide-react';
import { api, type AuthUser, type ReweMarketOption, type SystemStatusResponse } from '../lib/api';
import {
  AVAILABLE_MODELS,
  CUISINE_OPTIONS,
  DIET_OPTIONS,
  STORE_CATALOG,
  detectAldiRegion,
  formatLocationHint,
} from '../lib/domain';
import type { AldiRegion, ExcludedRule, UserPreferences } from '../lib/types';

interface SettingsTabProps {
  preferences: UserPreferences;
  equipment: Record<string, boolean>;
  excludedRules: ExcludedRule[];
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onToggleEquipment: (name: string) => void;
  onAddExcluded: (rule: Omit<ExcludedRule, 'id'>) => void;
  onDeleteExcluded: (id: string) => void;
  onResetDemoData: () => void;
  serverMode?: boolean;
  currentUser?: AuthUser | null;
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  preferences,
  equipment,
  excludedRules,
  onUpdatePreferences,
  onToggleEquipment,
  onAddExcluded,
  onDeleteExcluded,
  onResetDemoData,
  serverMode = false,
  currentUser = null,
}) => {
  const [term, setTerm] = useState('');
  const [mode, setMode] = useState<ExcludedRule['mode']>('never');
  const [param, setParam] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [downloading, setDownloading] = useState(false);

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

  const catalogSet = new Set<string>(STORE_CATALOG);
  const customStores = preferences.selectedStores.filter((s) => !catalogSet.has(s));

  const isAdmin = serverMode && currentUser?.role === 'admin';
  const equipmentCount = Object.keys(equipment).length;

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

  function toggleCuisine(cuisine: string) {
    const exists = preferences.cuisines.includes(cuisine);
    const next = exists
      ? preferences.cuisines.filter((c) => c !== cuisine)
      : [...preferences.cuisines, cuisine];
    if (next.length > 0) onUpdatePreferences({ cuisines: next });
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
    const active = preferences.selectedStores.includes(storeName);
    const next = active
      ? preferences.selectedStores.filter((s) => s !== storeName)
      : [...preferences.selectedStores, storeName];
    if (next.length > 0) {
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
          Einstellungen
        </h1>
        <p className="mt-1 text-sm text-[#CFC1CB]">
          {serverMode
            ? 'Konto & Sicherheit, Kochpräferenzen, Küchenausstattung, Ausschlussregeln und lokale Ollama-Modelle.'
            : 'Präferenzen, Küchenausstattung, Ausschlussregeln, lokale Ollama-Modelle und Exportpaket für deinen Heimserver.'}
        </p>
      </div>

      {/* Preview Mode: Self-Hosted Server Bundle Download */}
      {!serverMode && (
        <section className="rounded-xl bg-[#1D1620] border border-[#C94B82]/35 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[#F5EFF3]">
              Self-Hosted Paket v2.2 — FastAPI + React PWA (192.168.2.38)
            </h2>
            <p className="text-xs text-[#CFC1CB] max-w-2xl">
              Enthält den Einprozess-FastAPI-Server (<code className="text-[#F5EFF3]">server_app.py</code>), das gebaute React/Tailwind-Frontend (<code className="text-[#F5EFF3]">frontend_dist/</code>) inkl. <strong className="text-[#F5EFF3]">54 echter Studio-Produktfotos</strong> für 10 Verpackungsarten (Tube, Dose, Glas, Flasche, Karton, Becher, Beutel …), HD-Bildcache (<code className="text-[#F5EFF3]">384×384</code>), Live-Kandidatenauswahl &amp; Foto-Lightbox, Non-Food-Deals, 14 deutsche Märkte + eigene Läden, PLZ-Standortsuche, Korbvergleich ohne Fahrtkosten und <code className="text-[#F5EFF3]">scripts/deploy_server.sh</code>.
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
              {downloading ? 'Lade Paket …' : 'Server-Paket v2.2 laden (.tar.gz)'}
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
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#DE6B9C]" />
              Haushaltskonten verwalten
            </h2>
            <span className="text-xs text-[#A896A3]">{users.length} Konto/Konten</span>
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
            {users.map((u) => (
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
              Steuert regionale Prospekte, Aldi-Region und den REWE-Marktabruf — ohne Cloud-Karten-APIs und ohne Fahrtkostenberechnung.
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

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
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
              Nur für relevante Märkte — es werden keine Fahrt- oder Distanzkosten berechnet.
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
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
            >
              <option value="Aldi Süd">Aldi Süd</option>
              <option value="Aldi Nord">Aldi Nord</option>
            </select>
          </div>
          <div className="sm:col-span-4">
            <label htmlFor="loc-rewe" className="block text-xs text-[#CFC1CB] mb-1">
              REWE-Markt-ID (nur Ziffern, optional)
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
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3] tabular-nums"
            />
          </div>
        </div>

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

        <div className="space-y-2.5 pt-2 border-t border-[#F5EFF3]/[0.08]">
          <p className="text-xs text-[#CFC1CB] inline-flex items-center gap-1.5">
            <Store className="w-3.5 h-3.5 text-[#DE6B9C]" />
            Aktive Supermärkte, Discounter &amp; Drogerien
          </p>
          <div className="flex flex-wrap gap-2">
            {STORE_CATALOG.map((storeName) => {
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
          <form onSubmit={handleAddCustomStore} className="flex flex-wrap gap-2 pt-1">
            <label htmlFor="custom-store-input" className="sr-only">
              Eigenen lokalen Markt hinzufügen
            </label>
            <input
              id="custom-store-input"
              type="text"
              value={customStoreDraft}
              onChange={(e) => setCustomStoreDraft(e.target.value)}
              placeholder="Eigenen Markt ergänzen (z. B. Asia-Markt, Wochenmarkt)"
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

      {/* Preferences */}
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
              Max. Kochzeit (Min.)
            </label>
            <input
              id="pref-time"
              type="number"
              min="10"
              max="120"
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
          <p className="text-xs text-[#CFC1CB] mb-2">Bevorzugte Küchenstile</p>
          <div className="flex flex-wrap gap-2">
            {CUISINE_OPTIONS.map((c) => {
              const active = preferences.cuisines.includes(c);
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => toggleCuisine(c)}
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
              Abneigungen / Allergien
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
      <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-[#F5EFF3]">Küchenausstattung ({equipmentCount} Geräte)</h2>
          <p className="text-xs text-[#A896A3] mt-0.5">
            Wenn „Küchenwaage“ ausgeschaltet ist, zeigen Rezepte automatisch Haushaltsmaße (EL, Tassen, Stück).
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {Object.entries(equipment).map(([name, available]) => (
            <label
              key={name}
              className="flex items-center gap-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 px-3 py-2 text-xs text-[#F5EFF3] cursor-pointer"
            >
              <input
                type="checkbox"
                checked={available}
                onChange={() => onToggleEquipment(name)}
                className="accent-[#C94B82]"
              />
              <span>{name}</span>
            </label>
          ))}
        </div>
      </section>

      {/* Exclusion Rules */}
      <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-3">
        <h2 className="text-sm font-semibold text-[#F5EFF3]">Ausschlussregeln</h2>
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
          {excludedRules.map((rule) => (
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

      {/* Local Ollama Model Picker */}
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
