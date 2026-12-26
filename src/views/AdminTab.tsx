import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  History,
  KeyRound,
  Laptop,
  LogOut,
  Mail,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { SubTabBar, type SubTabItem } from '../components/SubTabBar';
import { ServerAdminDashboard } from '../components/ServerAdminDashboard';
import type { AuthUser } from '../lib/api';
import {
  inviteClient,
  type EmailInviteRecord,
  type InviteAdminSettings,
  type InviteAuditEntry,
  type InviteAuthUser,
  type InviteCreateResponse,
  type InviteRole,
  type InviteStatus,
} from '../lib/inviteClient';
import { extractSafeHttpUrl } from '../lib/tasteLearning';

type AdminSubTab = 'invite' | 'users' | 'settings' | 'audit';
type UserFilter = 'all' | InviteStatus;
type UserSortKey = 'displayName' | 'email' | 'role' | 'status' | 'lastLoginAt';

interface AdminTabProps {
  serverMode?: boolean;
  serverUser?: AuthUser | null;
  authToken: string | null;
  currentUser: InviteAuthUser | null;
  initialEmail?: string;
  onAuthChange: (token: string | null, user: InviteAuthUser | null) => void;
  onOpenIntroSetup?: () => void;
  onOpenSettingsSystem?: () => void;
  budgetTestMode?: boolean;
  onEnterBudgetTestMode?: () => void;
  onResetBudgetTestMode?: () => void;
  onExitBudgetTestMode?: () => void;
}

const DEFAULT_SETTINGS: InviteAdminSettings = {
  invitesEnabled: true,
  defaultRole: 'member',
  defaultExpiryHours: 168,
  maxPendingInvites: 50,
  defaultPersonalNote: '',
  updatedAt: null,
  updatedBy: null,
};

const EXPIRY_OPTIONS = [
  { value: 24, label: '24 Stunden' },
  { value: 72, label: '3 Tage' },
  { value: 168, label: '7 Tage (Standard)' },
  { value: 336, label: '14 Tage' },
  { value: 720, label: '30 Tage' },
];

const STATUS_META: Record<InviteStatus, { label: string; className: string }> = {
  pending: { label: 'Startpasswort offen', className: 'text-[#E4B45C]' },
  active: { label: 'Aktiv', className: 'text-[#6EC494]' },
  expired: { label: 'Abgelaufen', className: 'text-[#E66A6A]' },
  revoked: { label: 'Deaktiviert', className: 'text-[#A896A3]' },
};

const AUDIT_ACTION_LABELS: Record<InviteAuditEntry['action'], string> = {
  admin_setup: 'Admin eingerichtet',
  invite_created: 'Einladung erstellt',
  invite_resent: 'Einladung neu gesendet',
  invite_revoked: 'Zugang deaktiviert',
  user_reactivated: 'Zugang reaktiviert',
  user_role_changed: 'Rolle geändert',
  user_updated: 'Benutzer aktualisiert',
  password_changed: 'Passwort geändert',
  password_reset: 'Startpasswort zurückgesetzt',
  sessions_revoked: 'Sitzungen getrennt',
  settings_updated: 'Einstellungen gespeichert',
};

function formatGermanDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 10);
  try {
    return new Intl.DateTimeFormat('de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(dt);
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

export const AdminTab: React.FC<AdminTabProps> = ({
  serverMode = false,
  serverUser = null,
  authToken,
  currentUser,
  initialEmail = '',
  onAuthChange,
  onOpenIntroSetup,
  onOpenSettingsSystem,
  budgetTestMode = false,
  onEnterBudgetTestMode,
  onResetBudgetTestMode,
  onExitBudgetTestMode,
}) => {
  const [subTab, setSubTab] = useState<AdminSubTab>('users');
  const [loadingMe, setLoadingMe] = useState(!serverMode);
  const [adminSetupAvailable, setAdminSetupAvailable] = useState(false);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [envPasscodeConfigured, setEnvPasscodeConfigured] = useState(false);
  const [authMode, setAuthMode] = useState<'setup' | 'login'>(initialEmail ? 'login' : 'setup');

  // Auth form
  const [authEmail, setAuthEmail] = useState(initialEmail);
  const [authPassword, setAuthPassword] = useState('');
  const [authDisplayName, setAuthDisplayName] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authMsg, setAuthMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Admin data
  const [users, setUsers] = useState<EmailInviteRecord[]>([]);
  const [settings, setSettings] = useState<InviteAdminSettings>(DEFAULT_SETTINGS);
  const [settingsDraft, setSettingsDraft] = useState<InviteAdminSettings>(DEFAULT_SETTINGS);
  const [auditLogs, setAuditLogs] = useState<InviteAuditEntry[]>([]);
  const [dataBusy, setDataBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Invite form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<InviteRole>('member');
  const [inviteHours, setInviteHours] = useState(168);
  const [inviteNote, setInviteNote] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [createdResult, setCreatedResult] = useState<InviteCreateResponse | null>(null);
  const [previewTab, setPreviewTab] = useState<'visual' | 'text' | 'guide'>('visual');
  const [copiedKey, setCopiedKey] = useState('');

  // Directory filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<UserFilter>('all');
  const [sortBy, setSortBy] = useState<UserSortKey>('role');
  const [userBusyId, setUserBusyId] = useState<string | null>(null);

  // Settings form
  const [settingsBusy, setSettingsBusy] = useState(false);

  const isExpressAdmin = Boolean(!serverMode && authToken && currentUser && currentUser.role === 'admin' && !currentUser.mustChangePassword);

  const loadAdminData = useCallback(
    async (token: string, applyDefaultsToForm = false) => {
      setDataBusy(true);
      try {
        const [invRes, auditRes] = await Promise.all([
          inviteClient.listInvites(token),
          inviteClient.getAuditLog(token, 100),
        ]);
        setUsers(invRes.users ?? invRes.invites);
        setSmtpConfigured(invRes.smtpConfigured);
        if (invRes.settings) {
          setSettings(invRes.settings);
          setSettingsDraft(invRes.settings);
          if (applyDefaultsToForm) {
            setInviteRole(invRes.settings.defaultRole);
            setInviteHours(invRes.settings.defaultExpiryHours);
            setInviteNote(invRes.settings.defaultPersonalNote);
          }
        }
        setAuditLogs(auditRes.logs ?? []);
      } catch (err) {
        setFeedback({
          ok: false,
          text: err instanceof Error ? err.message : 'Verwaltungsdaten konnten nicht geladen werden.',
        });
      } finally {
        setDataBusy(false);
      }
    },
    []
  );

  useEffect(() => {
    if (serverMode) return;
    let cancelled = false;
    setLoadingMe(true);
    inviteClient
      .getMe(authToken)
      .then((res) => {
        if (cancelled) return;
        setAdminSetupAvailable(res.adminSetupAvailable);
        setSmtpConfigured(res.smtpConfigured);
        setEnvPasscodeConfigured(res.envPasscodeConfigured);
        if (!res.adminSetupAvailable || initialEmail) {
          setAuthMode('login');
        }
        if (authToken && !res.user) {
          onAuthChange(null, null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAuthMsg({ ok: false, text: 'Verwaltungsdienst derzeit nicht erreichbar.' });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMe(false);
      });
    return () => {
      cancelled = true;
    };
  }, [serverMode, authToken, initialEmail, onAuthChange]);

  useEffect(() => {
    if (!isExpressAdmin || !authToken) return;
    void loadAdminData(authToken, true);
  }, [isExpressAdmin, authToken, loadAdminData]);

  const kpis = useMemo(() => {
    let active = 0;
    let pending = 0;
    let revoked = 0;
    let activeSessions = 0;
    for (const u of users) {
      if (u.status === 'active') active += 1;
      else if (u.status === 'pending') pending += 1;
      else if (u.status === 'revoked') revoked += 1;
      activeSessions += u.activeSessionCount ?? 0;
    }
    return {
      total: users.length,
      active,
      pending,
      revoked,
      activeSessions,
    };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = users.filter((u) => {
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (!q) return true;
      return (
        u.email.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'email') return a.email.localeCompare(b.email, 'de');
      if (sortBy === 'displayName') return (a.displayName || a.email).localeCompare(b.displayName || b.email, 'de');
      if (sortBy === 'status') return a.status.localeCompare(b.status, 'de') || a.email.localeCompare(b.email, 'de');
      if (sortBy === 'lastLoginAt') return (b.lastLoginAt || '').localeCompare(a.lastLoginAt || '');
      // role
      if (Boolean(a.isPrimaryAdmin) !== Boolean(b.isPrimaryAdmin)) return a.isPrimaryAdmin ? -1 : 1;
      if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
      return (a.displayName || a.email).localeCompare(b.displayName || b.email, 'de');
    });
  }, [users, searchQuery, statusFilter, sortBy]);

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 2200);
    } catch {
      setFeedback({ ok: false, text: 'Kopieren war im Browser nicht möglich.' });
    }
  }

  async function handleAdminSetup(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setAuthMsg(null);
    setAuthBusy(true);
    try {
      const res = await inviteClient.setupAdmin({
        email: authEmail.trim(),
        password: authPassword,
        displayName: authDisplayName.trim(),
      });
      setSmtpConfigured(res.smtpConfigured);
      setAdminSetupAvailable(false);
      setAuthPassword('');
      onAuthChange(res.token, res.user);
    } catch (err) {
      setAuthMsg({ ok: false, text: err instanceof Error ? err.message : 'Einrichtung fehlgeschlagen.' });
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setAuthMsg(null);
    setAuthBusy(true);
    try {
      const res = await inviteClient.login({
        email: authEmail.trim(),
        password: authPassword,
      });
      setSmtpConfigured(res.smtpConfigured);
      setAuthPassword('');
      onAuthChange(res.token, res.user);
    } catch (err) {
      setAuthMsg({ ok: false, text: err instanceof Error ? err.message : 'Anmeldung fehlgeschlagen.' });
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogout(prefillEmail?: string) {
    await inviteClient.logout(authToken).catch(() => {});
    onAuthChange(null, null);
    setCreatedResult(null);
    setUsers([]);
    setAuditLogs([]);
    setFeedback(null);
    if (prefillEmail) {
      setAuthEmail(prefillEmail);
      setAuthMode('login');
    }
  }

  async function handleCreateInvite(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!authToken) return;
    setFeedback(null);
    setInviteBusy(true);
    try {
      const res = await inviteClient.createInvite(authToken, {
        email: inviteEmail.trim(),
        displayName: inviteName.trim(),
        role: inviteRole,
        expiresHours: inviteHours,
        personalNote: inviteNote.trim(),
      });
      setCreatedResult(res);
      setPreviewTab('visual');
      setSmtpConfigured(res.smtpConfigured);
      setInviteEmail('');
      setInviteName('');
      setInviteNote(settings.defaultPersonalNote);
      await loadAdminData(authToken);
      setFeedback({ ok: true, text: res.deliveryNote });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Einladung konnte nicht erstellt werden.',
      });
    } finally {
      setInviteBusy(false);
    }
  }

  async function handleRoleChange(user: EmailInviteRecord, nextRole: InviteRole) {
    if (!authToken || user.role === nextRole) return;
    setFeedback(null);
    setUserBusyId(user.id);
    try {
      await inviteClient.updateUser(authToken, user.id, { role: nextRole });
      await loadAdminData(authToken);
      setFeedback({
        ok: true,
        text: `Rolle von ${user.email} auf ${nextRole === 'admin' ? 'Admin' : 'Mitglied'} geändert.`,
      });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'Rollenänderung fehlgeschlagen.' });
    } finally {
      setUserBusyId(null);
    }
  }

  async function handleToggleRevoked(user: EmailInviteRecord) {
    if (!authToken) return;
    setFeedback(null);
    setUserBusyId(user.id);
    const nextRevoked = user.status !== 'revoked';
    try {
      if (nextRevoked) {
        await inviteClient.revokeInvite(authToken, user.id);
        if (createdResult?.invitation.id === user.id) setCreatedResult(null);
      } else {
        await inviteClient.updateUser(authToken, user.id, { revoked: false });
      }
      await loadAdminData(authToken);
      setFeedback({
        ok: true,
        text: nextRevoked
          ? `${user.email} wurde deaktiviert und alle aktiven Sitzungen wurden beendet.`
          : `${user.email} wurde wieder aktiviert.`,
      });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'Statusänderung fehlgeschlagen.' });
    } finally {
      setUserBusyId(null);
    }
  }

  async function handleResetPassword(user: EmailInviteRecord) {
    if (!authToken) return;
    setFeedback(null);
    setUserBusyId(user.id);
    try {
      const res = await inviteClient.resetUserPassword(authToken, user.id, settings.defaultExpiryHours);
      setCreatedResult(res);
      setPreviewTab('visual');
      setSubTab('invite');
      await loadAdminData(authToken);
      setFeedback({
        ok: true,
        text: `Neues Startpasswort für ${user.email} erzeugt. Alte Sitzungen wurden beendet. ${res.deliveryNote}`,
      });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'Zurücksetzen fehlgeschlagen.' });
    } finally {
      setUserBusyId(null);
    }
  }

  async function handleResend(user: EmailInviteRecord) {
    if (!authToken) return;
    setFeedback(null);
    setUserBusyId(user.id);
    try {
      const res = await inviteClient.resendInvite(authToken, user.id, settings.defaultExpiryHours);
      setCreatedResult(res);
      setPreviewTab('visual');
      setSubTab('invite');
      await loadAdminData(authToken);
      setFeedback({
        ok: true,
        text: `Einladung mit neuem Startpasswort für ${user.email} erstellt. ${res.deliveryNote}`,
      });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'Erneutes Senden fehlgeschlagen.' });
    } finally {
      setUserBusyId(null);
    }
  }

  async function handleRevokeSessions(user: EmailInviteRecord) {
    if (!authToken) return;
    setFeedback(null);
    setUserBusyId(user.id);
    try {
      const res = await inviteClient.revokeUserSessions(authToken, user.id);
      await loadAdminData(authToken);
      setFeedback({
        ok: true,
        text: `${res.revokedCount} aktive Sitzung(en) für ${user.email} beendet.`,
      });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'Sitzungen konnten nicht getrennt werden.' });
    } finally {
      setUserBusyId(null);
    }
  }

  async function handleSaveSettings(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!authToken) return;
    setFeedback(null);
    setSettingsBusy(true);
    try {
      const res = await inviteClient.updateSettings(authToken, {
        invitesEnabled: settingsDraft.invitesEnabled,
        defaultRole: settingsDraft.defaultRole,
        defaultExpiryHours: settingsDraft.defaultExpiryHours,
        maxPendingInvites: settingsDraft.maxPendingInvites,
        defaultPersonalNote: settingsDraft.defaultPersonalNote,
      });
      setSettings(res.settings);
      setSettingsDraft(res.settings);
      setInviteRole(res.settings.defaultRole);
      setInviteHours(res.settings.defaultExpiryHours);
      setInviteNote(res.settings.defaultPersonalNote);
      const auditRes = await inviteClient.getAuditLog(authToken, 100);
      setAuditLogs(auditRes.logs ?? []);
      setFeedback({ ok: true, text: 'Einladungs-Einstellungen gespeichert.' });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'Speichern fehlgeschlagen.' });
    } finally {
      setSettingsBusy(false);
    }
  }

  const safeMailtoHref =
    createdResult && createdResult.emailPreview.mailtoUrl.startsWith('mailto:')
      ? createdResult.emailPreview.mailtoUrl
      : '';
  const safeLoginHref = createdResult
    ? extractSafeHttpUrl(createdResult.emailPreview.loginUrl) ?? ''
    : '';

  if (serverMode) {
    return (
      <ServerAdminDashboard
        currentUser={serverUser}
        onOpenSettingsSystem={onOpenSettingsSystem}
      />
    );
  }

  const subTabs: Array<SubTabItem<AdminSubTab>> = [
    { key: 'users', label: 'Benutzer & Rollen', badge: kpis.total || undefined, icon: <Users className="w-3.5 h-3.5" /> },
    { key: 'invite', label: 'Einladen & E-Mail', badge: kpis.pending || undefined, icon: <UserPlus className="w-3.5 h-3.5" /> },
    { key: 'settings', label: 'Einladungs-Regeln', icon: <SlidersHorizontal className="w-3.5 h-3.5" /> },
    { key: 'audit', label: 'Aktivitätsprotokoll', badge: auditLogs.length || undefined, icon: <History className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3] inline-flex items-center gap-2.5">
            <ShieldCheck className="w-6 h-6 text-[#DE6B9C]" />
            Verwaltung
          </h1>
          <p className="mt-1 text-sm text-[#CFC1CB]">
            Einladungen per E-Mail versenden, Rollen &amp; Sitzungen steuern und Zugangsregeln festlegen.
          </p>
        </div>

        {isExpressAdmin && currentUser && (
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`text-[11px] font-medium px-2.5 py-1 rounded-md border ${
                smtpConfigured
                  ? 'border-[#6EC494]/40 bg-[#6EC494]/12 text-[#8CE0B0]'
                  : 'border-[#E4B45C]/40 bg-[#E4B45C]/12 text-[#F6DBA1]'
              }`}
            >
              {smtpConfigured ? 'SMTP aktiv' : 'Vorschau-Modus (kein SMTP)'}
            </span>
            <button
              type="button"
              disabled={dataBusy}
              onClick={() => authToken && void loadAdminData(authToken)}
              className="h-9 px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${dataBusy ? 'animate-spin' : ''}`} />
              Aktualisieren
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="h-9 px-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 hover:border-[#E66A6A]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Abmelden
            </button>
          </div>
        )}
      </div>

      {!serverMode && (onEnterBudgetTestMode || onExitBudgetTestMode) && (
        <section className="rounded-xl bg-[#1D1620] border border-[#E4B45C]/25 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 max-w-2xl">
            <p className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#E4B45C]" />
              Budget-Testkonto (€0 Spar-Simulation)
            </p>
            <p className="text-xs text-[#A896A3]">
              {budgetTestMode
                ? 'Aktiv: Du testest gerade mit isolierten Spardaten. Deine echten lokalen Daten bleiben gesichert.'
                : 'Starte eine isolierte Spar-Testumgebung mit vollem Vorrat, Test-Bons, 160-€-Budget & Wochenplan — ohne echte Einkäufe.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {budgetTestMode ? (
              <>
                {onResetBudgetTestMode && (
                  <button
                    type="button"
                    onClick={onResetBudgetTestMode}
                    className="h-9 px-3 rounded-lg border border-[#F5EFF3]/15 hover:border-[#E4B45C]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Testkonto zurücksetzen
                  </button>
                )}
                {onExitBudgetTestMode && (
                  <button
                    type="button"
                    onClick={onExitBudgetTestMode}
                    className="h-9 px-3.5 rounded-lg bg-[#6D214F] hover:bg-[#822960] text-xs font-semibold text-[#FAF5F8] cursor-pointer"
                  >
                    Zurück zum echten Konto
                  </button>
                )}
              </>
            ) : (
              onEnterBudgetTestMode && (
                <button
                  type="button"
                  onClick={onEnterBudgetTestMode}
                  className="h-9 px-3.5 rounded-lg bg-[#6D214F] hover:bg-[#822960] text-xs font-semibold text-[#FAF5F8] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Testkonto starten
                </button>
              )
            )}
          </div>
        </section>
      )}

      {loadingMe ? (
        <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-xs text-[#A896A3]">
          Lade Verwaltungsbereich …
        </section>
      ) : !currentUser ? (
        <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4 max-w-2xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#DE6B9C]" />
                {adminSetupAvailable && authMode === 'setup'
                  ? 'Admin-Konto einmalig einrichten'
                  : 'Administrator-Anmeldung'}
              </h2>
              <p className="text-xs text-[#A896A3]">
                {adminSetupAvailable && authMode === 'setup'
                  ? 'Lege dein Admin-Konto fest, um Benutzer einzuladen und diesen Bereich freizuschalten.'
                  : envPasscodeConfigured
                    ? 'Melde dich mit deiner Admin-E-Mail und dem konfigurierten Passcode an.'
                    : 'Melde dich mit einem Admin-Konto an, um Einladungen und Benutzer zu verwalten.'}
              </p>
            </div>
            {adminSetupAvailable && (
              <div className="flex items-center gap-1 bg-[#120F14] rounded-lg p-1 border border-[#F5EFF3]/10">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('setup');
                    setAuthMsg(null);
                  }}
                  className={`h-7 px-2.5 rounded-md text-[11px] font-medium cursor-pointer ${
                    authMode === 'setup' ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#A896A3]'
                  }`}
                >
                  Einrichten
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setAuthMsg(null);
                  }}
                  className={`h-7 px-2.5 rounded-md text-[11px] font-medium cursor-pointer ${
                    authMode === 'login' ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#A896A3]'
                  }`}
                >
                  Anmelden
                </button>
              </div>
            )}
          </div>
          <form
            onSubmit={(e) => void (adminSetupAvailable && authMode === 'setup' ? handleAdminSetup(e) : handleLogin(e))}
            className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
          >
            {adminSetupAvailable && authMode === 'setup' && (
              <label className="sm:col-span-3 space-y-1 text-xs">
                <span className="text-[#CFC1CB]">Dein Name</span>
                <input
                  type="text"
                  maxLength={80}
                  value={authDisplayName}
                  onChange={(e) => setAuthDisplayName(e.target.value)}
                  placeholder="z. B. Alex"
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                />
              </label>
            )}
            <label className={`${adminSetupAvailable && authMode === 'setup' ? 'sm:col-span-4' : 'sm:col-span-5'} space-y-1 text-xs`}>
              <span className="text-[#CFC1CB]">E-Mail-Adresse</span>
              <input
                type="email"
                required
                autoComplete="email"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="admin@beispiel.de"
                className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
            </label>
            <label className={`${adminSetupAvailable && authMode === 'setup' ? 'sm:col-span-3' : 'sm:col-span-4'} space-y-1 text-xs`}>
              <span className="text-[#CFC1CB]">
                {adminSetupAvailable && authMode === 'setup' ? 'Passwort (mind. 10)' : 'Passwort'}
              </span>
              <input
                type="password"
                required
                minLength={adminSetupAvailable && authMode === 'setup' ? 10 : 1}
                autoComplete={adminSetupAvailable && authMode === 'setup' ? 'new-password' : 'current-password'}
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
            </label>
            <button
              type="submit"
              disabled={authBusy}
              className={`${adminSetupAvailable && authMode === 'setup' ? 'sm:col-span-2' : 'sm:col-span-3'} h-9 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3] cursor-pointer`}
            >
              {authBusy ? '…' : adminSetupAvailable && authMode === 'setup' ? 'Einrichten' : 'Anmelden'}
            </button>
          </form>
          {authMsg && (
            <p role="status" className={`text-xs ${authMsg.ok ? 'text-[#6EC494]' : 'text-[#F5B5B5]'}`}>
              {authMsg.text}
            </p>
          )}
        </section>
      ) : currentUser.role !== 'admin' ? (
        <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-2">
          <p className="text-sm font-semibold text-[#F5EFF3]">Kein Admin-Zugriff</p>
          <p className="text-xs text-[#A896A3]">
            Du bist als {currentUser.email} (Mitglied) angemeldet. Nur Administratoren dürfen Einladungen und Benutzer verwalten.
          </p>
        </section>
      ) : (
        <>
          {/* Calm KPI row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4">
              <p className="text-[11px] text-[#A896A3]">Benutzer gesamt</p>
              <p className="mt-1 text-2xl font-semibold text-[#F5EFF3] tabular-nums">{kpis.total}</p>
            </div>
            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4">
              <p className="text-[11px] text-[#A896A3]">Aktive Konten</p>
              <p className="mt-1 text-2xl font-semibold text-[#6EC494] tabular-nums">{kpis.active}</p>
            </div>
            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4">
              <p className="text-[11px] text-[#A896A3]">Einladung offen</p>
              <p className="mt-1 text-2xl font-semibold text-[#E4B45C] tabular-nums">
                {kpis.pending}
                <span className="text-xs font-normal text-[#A896A3]"> / {settings.maxPendingInvites}</span>
              </p>
            </div>
            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4">
              <p className="text-[11px] text-[#A896A3]">Aktive Sitzungen</p>
              <p className="mt-1 text-2xl font-semibold text-[#90C2F0] tabular-nums">{kpis.activeSessions}</p>
            </div>
          </div>

          {!settings.invitesEnabled && (
            <div className="rounded-xl bg-[#322618] border border-[#E4B45C]/45 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#F6DBA1]">
              <span className="inline-flex items-center gap-2">
                <PauseCircle className="w-4 h-4 shrink-0" />
                Neue E-Mail-Einladungen sind aktuell pausiert. Bestehende aktive Konten können sich weiter anmelden.
              </span>
              <button
                type="button"
                onClick={() => setSubTab('settings')}
                className="h-7 px-2.5 rounded-md border border-[#E4B45C]/50 hover:bg-[#E4B45C]/15 font-medium cursor-pointer"
              >
                Zu den Regeln
              </button>
            </div>
          )}

          {feedback && (
            <div
              role="status"
              className={`rounded-xl px-4 py-2.5 text-xs border flex items-center justify-between gap-3 ${
                feedback.ok
                  ? 'bg-[#6EC494]/10 border-[#6EC494]/35 text-[#8CE0B0]'
                  : 'bg-[#E66A6A]/12 border-[#E66A6A]/40 text-[#F5B5B5]'
              }`}
            >
              <span>{feedback.text}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="text-[11px] underline underline-offset-2 opacity-80 hover:opacity-100 cursor-pointer shrink-0"
              >
                Schließen
              </button>
            </div>
          )}

          <SubTabBar
            ariaLabel="Verwaltungsbereiche"
            items={subTabs}
            active={subTab}
            onChange={setSubTab}
          />

          {/* SUB-TAB 1: Users & Roles Directory */}
          {subTab === 'users' && (
            <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px] max-w-sm">
                  <Search className="w-3.5 h-3.5 text-[#A896A3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Name oder E-Mail suchen …"
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 pl-8 pr-3 text-xs text-[#F5EFF3]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-lg bg-[#120F14] p-1 border border-[#F5EFF3]/10 gap-0.5">
                    {(
                      [
                        { id: 'all', label: 'Alle' },
                        { id: 'active', label: 'Aktiv' },
                        { id: 'pending', label: 'Offen' },
                        { id: 'expired', label: 'Abgelaufen' },
                        { id: 'revoked', label: 'Deaktiviert' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setStatusFilter(f.id)}
                        className={`h-7 px-2.5 rounded-md text-[11px] font-medium cursor-pointer ${
                          statusFilter === f.id
                            ? 'bg-[#6D214F] text-[#F5EFF3]'
                            : 'text-[#A896A3] hover:text-[#F5EFF3]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <select
                    aria-label="Benutzer sortieren"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as UserSortKey)}
                    className="h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                  >
                    <option value="role">Sortierung: Rolle</option>
                    <option value="displayName">Sortierung: Name</option>
                    <option value="email">Sortierung: E-Mail</option>
                    <option value="status">Sortierung: Status</option>
                    <option value="lastLoginAt">Sortierung: Letzter Login</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setSubTab('invite')}
                    className="h-9 px-3 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Einladen
                  </button>
                </div>
              </div>

              {filteredUsers.length === 0 ? (
                <div className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/[0.08] p-6 text-center text-xs text-[#A896A3]">
                  Keine Benutzer passend zum aktuellen Filter gefunden.
                </div>
              ) : (
                <ul className="divide-y divide-[#F5EFF3]/[0.07]">
                  {filteredUsers.map((u) => {
                    const st = STATUS_META[u.status];
                    const isSelf = u.id === currentUser.id;
                    const isPrimary = Boolean(u.isPrimaryAdmin);
                    const busy = userBusyId === u.id;
                    const sessionCount = u.activeSessionCount ?? 0;

                    return (
                      <li key={u.id} className="py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                            <span className="font-semibold text-[#F5EFF3]">{u.displayName || u.email}</span>
                            <span className="text-[#CFC1CB]">{u.email}</span>
                            <span className={`font-medium ${st.className}`}>· {st.label}</span>
                            {isPrimary && <span className="text-[11px] text-[#DE6B9C]">· Hauptkonto</span>}
                            {isSelf && <span className="text-[11px] text-[#90C2F0]">· Du</span>}
                          </div>
                          <p className="text-[11px] text-[#A896A3] tabular-nums">
                            {u.mustChangePassword ? `Einladung gültig bis ${formatGermanDateTime(u.expiresAt)}` : `Eingerichtet: ${formatGermanDateTime(u.acceptedAt)}`}
                            {' · '}Letzter Login: {formatGermanDateTime(u.lastLoginAt)}
                            {' · '}Sitzungen: <span className={sessionCount > 0 ? 'text-[#90C2F0]' : ''}>{sessionCount}</span>
                            {!isPrimary && ` · ${u.emailSent ? 'SMTP' : 'Vorschau'}`}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <select
                            aria-label={`Rolle für ${u.email}`}
                            disabled={busy || isPrimary || isSelf}
                            value={u.role}
                            onChange={(e) => void handleRoleChange(u, e.target.value === 'admin' ? 'admin' : 'member')}
                            className="h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] disabled:opacity-50"
                          >
                            <option value="member">Mitglied</option>
                            <option value="admin">Admin</option>
                          </select>

                          {!isPrimary && !isSelf && (u.status === 'pending' || u.status === 'expired') && (
                            <button
                              type="button"
                              disabled={busy || !settings.invitesEnabled}
                              onClick={() => void handleResend(u)}
                              className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <RefreshCw className="w-3 h-3" />
                              Neu senden
                            </button>
                          )}

                          {!isPrimary && !isSelf && u.status === 'active' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleResetPassword(u)}
                              className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#E4B45C]/50 text-xs text-[#CFC1CB] hover:text-[#F6DBA1] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Startpasswort neu
                            </button>
                          )}

                          {sessionCount > 0 && !isSelf && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRevokeSessions(u)}
                              className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#90C2F0]/50 text-xs text-[#CFC1CB] hover:text-[#90C2F0] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <LogOut className="w-3 h-3" />
                              Abmelden
                            </button>
                          )}

                          {!isPrimary && !isSelf && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleToggleRevoked(u)}
                              className={`h-8 px-2.5 rounded-lg border text-xs inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                                u.status === 'revoked'
                                  ? 'border-[#6EC494]/40 bg-[#6EC494]/10 text-[#8CE0B0] hover:bg-[#6EC494]/20'
                                  : 'border-[#F5EFF3]/12 text-[#CFC1CB] hover:border-[#E66A6A]/50 hover:text-[#F5B5B5]'
                              }`}
                            >
                              {u.status === 'revoked' ? (
                                <>
                                  <UserCheck className="w-3 h-3" />
                                  Reaktivieren
                                </>
                              ) : (
                                <>
                                  <Trash2 className="w-3 h-3" />
                                  Deaktivieren
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {/* SUB-TAB 2: Invite & Email Preview */}
          {subTab === 'invite' && (
            <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-5">
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[#DE6B9C]" />
                  Neue E-Mail-Einladung erstellen
                </h2>
                <p className="text-xs text-[#A896A3]">
                  Jede eingeladene Person erhält ein einmaliges Startpasswort (Pflichtwechsel beim ersten Login), eine kurze deutsche Einführung sowie Anleitungen für Handy-App &amp; Desktop.
                </p>
              </div>

              <form onSubmit={(e) => void handleCreateInvite(e)} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <label className="sm:col-span-4 space-y-1 text-xs">
                  <span className="text-[#CFC1CB]">E-Mail-Adresse *</span>
                  <input
                    type="email"
                    required
                    maxLength={160}
                    disabled={!settings.invitesEnabled}
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="lisa@beispiel.de"
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] disabled:opacity-50"
                  />
                </label>
                <label className="sm:col-span-3 space-y-1 text-xs">
                  <span className="text-[#CFC1CB]">Vorname (für Begrüßung)</span>
                  <input
                    type="text"
                    maxLength={80}
                    disabled={!settings.invitesEnabled}
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="z. B. Lisa"
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] disabled:opacity-50"
                  />
                </label>
                <label className="sm:col-span-2 space-y-1 text-xs">
                  <span className="text-[#CFC1CB]">Rolle</span>
                  <select
                    disabled={!settings.invitesEnabled}
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value === 'admin' ? 'admin' : 'member')}
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] disabled:opacity-50"
                  >
                    <option value="member">Mitglied</option>
                    <option value="admin">Admin</option>
                  </select>
                </label>
                <label className="sm:col-span-3 space-y-1 text-xs">
                  <span className="text-[#CFC1CB]">Gültigkeit Startpasswort</span>
                  <select
                    disabled={!settings.invitesEnabled}
                    value={String(inviteHours)}
                    onChange={(e) => setInviteHours(Number(e.target.value) || 168)}
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3] disabled:opacity-50"
                  >
                    {EXPIRY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={String(opt.value)}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="sm:col-span-9 space-y-1 text-xs">
                  <span className="text-[#CFC1CB]">Persönliche Nachricht (optional)</span>
                  <input
                    type="text"
                    maxLength={400}
                    disabled={!settings.invitesEnabled}
                    value={inviteNote}
                    onChange={(e) => setInviteNote(e.target.value)}
                    placeholder="z. B. Willkommen in unserem Haushalt!"
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] disabled:opacity-50"
                  />
                </label>
                <button
                  type="submit"
                  disabled={inviteBusy || !settings.invitesEnabled}
                  className="sm:col-span-3 h-9 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  {inviteBusy ? 'Erstelle …' : smtpConfigured ? 'Einladung senden' : 'Einladung erstellen'}
                </button>
              </form>

              {createdResult && (
                <div className="rounded-xl bg-[#161119] border border-[#6EC494]/40 p-4 space-y-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-[#8CE0B0]">
                        Zugangs-E-Mail bereit für {createdResult.invitation.email}
                      </p>
                      <p className="text-[11px] text-[#A896A3]">
                        Das Startpasswort wird nur jetzt einmalig angezeigt und auf dem Server nur als Hash gespeichert.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleLogout(createdResult.invitation.email)}
                      className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#C94B82]/45 text-[11px] font-medium text-[#F5EFF3] hover:border-[#C94B82] cursor-pointer"
                    >
                      Als Gast-Login testen
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <div className="rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 p-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="block text-[10px] text-[#A896A3]">Einmaliges Startpasswort</span>
                        <code className="font-mono text-[#6EC494] text-sm select-all">
                          {createdResult.temporaryPassword}
                        </code>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyText('pw', createdResult.temporaryPassword)}
                        className="h-8 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 text-[11px] text-[#F5EFF3] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {copiedKey === 'pw' ? <Check className="w-3.5 h-3.5 text-[#6EC494]" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedKey === 'pw' ? 'Kopiert' : 'Kopieren'}
                      </button>
                    </div>
                    <div className="rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 p-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <span className="block text-[10px] text-[#A896A3]">Anmelde-Link</span>
                        <span className="block truncate font-mono text-[11px] text-[#CFC1CB]">
                          {createdResult.emailPreview.loginUrl}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyText('link', createdResult.emailPreview.loginUrl)}
                        className="h-8 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 text-[11px] text-[#F5EFF3] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {copiedKey === 'link' ? <Check className="w-3.5 h-3.5 text-[#6EC494]" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedKey === 'link' ? 'Kopiert' : 'Link'}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex rounded-lg bg-[#120F14] p-1 border border-[#F5EFF3]/10 gap-1">
                      {(
                        [
                          { id: 'visual', label: 'E-Mail-Vorschau' },
                          { id: 'text', label: 'Klartext' },
                          { id: 'guide', label: 'Handy & Desktop' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setPreviewTab(tab.id)}
                          className={`h-7 px-2.5 rounded-md text-[11px] font-medium cursor-pointer ${
                            previewTab === tab.id ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#A896A3] hover:text-[#F5EFF3]'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void copyText('text', createdResult.emailPreview.text)}
                        className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-[11px] text-[#F5EFF3] inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedKey === 'text' ? <Check className="w-3.5 h-3.5 text-[#6EC494]" /> : <Copy className="w-3.5 h-3.5" />}
                        Text
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyText('html', createdResult.emailPreview.html)}
                        className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-[11px] text-[#F5EFF3] inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedKey === 'html' ? <Check className="w-3.5 h-3.5 text-[#6EC494]" /> : <Copy className="w-3.5 h-3.5" />}
                        HTML
                      </button>
                      {safeMailtoHref && (
                        <a
                          href={safeMailtoHref}
                          className="h-8 px-2.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-[11px] font-medium text-[#F5EFF3] inline-flex items-center gap-1"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Mail-App
                        </a>
                      )}
                    </div>
                  </div>

                  {previewTab === 'visual' && (
                    <iframe
                      title="Vorschau der Einladungs-E-Mail"
                      srcDoc={createdResult.emailPreview.html}
                      sandbox=""
                      className="w-full h-[520px] rounded-xl border border-[#F5EFF3]/12 bg-[#120F14]"
                    />
                  )}
                  {previewTab === 'text' && (
                    <pre className="max-h-96 overflow-auto rounded-xl bg-[#120F14] border border-[#F5EFF3]/12 p-3.5 text-[11px] leading-relaxed text-[#CFC1CB] whitespace-pre-wrap font-mono">
                      {createdResult.emailPreview.text}
                    </pre>
                  )}
                  {previewTab === 'guide' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3.5 space-y-2">
                        <p className="font-semibold text-[#6EC494] inline-flex items-center gap-1.5">
                          <Smartphone className="w-4 h-4" />
                          Handy-Installation
                        </p>
                        <p className="text-[#CFC1CB]">
                          <strong>iPhone (Safari):</strong> Link öffnen → Teilen → „Zum Home-Bildschirm“.
                        </p>
                        <p className="text-[#CFC1CB]">
                          <strong>Android (Chrome):</strong> Link öffnen → Menü (⋮) → „App installieren“.
                        </p>
                      </div>
                      <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3.5 space-y-2">
                        <p className="font-semibold text-[#90C2F0] inline-flex items-center gap-1.5">
                          <Laptop className="w-4 h-4" />
                          Desktop-Zugriff
                        </p>
                        <p className="text-[#CFC1CB]">
                          Link im Browser öffnen, anmelden und optional als Lesezeichen oder App speichern.
                        </p>
                        {safeLoginHref && (
                          <p className="text-[11px] font-mono text-[#A896A3] break-all">{safeLoginHref}</p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* SUB-TAB 3: Invite Policies & Defaults */}
          {subTab === 'settings' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <form
                onSubmit={(e) => void handleSaveSettings(e)}
                className="lg:col-span-7 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                      <SlidersHorizontal className="w-4 h-4 text-[#DE6B9C]" />
                      Standardwerte &amp; Einladungs-Regeln
                    </h2>
                    <p className="text-xs text-[#A896A3] mt-0.5">
                      Diese Vorgaben gelten für jede neue E-Mail-Einladung.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setSettingsDraft((prev) => ({ ...prev, invitesEnabled: !prev.invitesEnabled }))
                    }
                    className={`h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${
                      settingsDraft.invitesEnabled
                        ? 'border-[#6EC494]/45 bg-[#6EC494]/12 text-[#8CE0B0]'
                        : 'border-[#E4B45C]/45 bg-[#E4B45C]/12 text-[#F6DBA1]'
                    }`}
                  >
                    {settingsDraft.invitesEnabled ? (
                      <>
                        <PlayCircle className="w-3.5 h-3.5" />
                        Einladungen aktiv
                      </>
                    ) : (
                      <>
                        <PauseCircle className="w-3.5 h-3.5" />
                        Pausiert
                      </>
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-[#CFC1CB]">Standard-Rolle</span>
                    <select
                      value={settingsDraft.defaultRole}
                      onChange={(e) =>
                        setSettingsDraft((prev) => ({
                          ...prev,
                          defaultRole: e.target.value === 'admin' ? 'admin' : 'member',
                        }))
                      }
                      className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                    >
                      <option value="member">Mitglied</option>
                      <option value="admin">Admin</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[#CFC1CB]">Standard-Gültigkeit</span>
                    <select
                      value={String(settingsDraft.defaultExpiryHours)}
                      onChange={(e) =>
                        setSettingsDraft((prev) => ({
                          ...prev,
                          defaultExpiryHours: Number(e.target.value) || 168,
                        }))
                      }
                      className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                    >
                      {EXPIRY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={String(opt.value)}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[#CFC1CB]">Max. offene Einladungen</span>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={settingsDraft.maxPendingInvites}
                      onChange={(e) =>
                        setSettingsDraft((prev) => ({
                          ...prev,
                          maxPendingInvites: Math.max(1, Math.min(500, Number(e.target.value) || 1)),
                        }))
                      }
                      className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                    />
                  </label>
                </div>

                <label className="block space-y-1 text-xs">
                  <span className="text-[#CFC1CB]">Standard-Begrüßungsnachricht in jeder Einladung</span>
                  <textarea
                    rows={3}
                    maxLength={400}
                    value={settingsDraft.defaultPersonalNote}
                    onChange={(e) =>
                      setSettingsDraft((prev) => ({ ...prev, defaultPersonalNote: e.target.value }))
                    }
                    placeholder="z. B. Schön, dass du dabei bist! Nach dem Passwortwechsel startet die kurze Einführung."
                    className="w-full rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 py-2 text-xs text-[#F5EFF3]"
                  />
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F5EFF3]/[0.08]">
                  <span className="text-[11px] text-[#A896A3]">
                    {settings.updatedAt
                      ? `Zuletzt geändert am ${formatGermanDateTime(settings.updatedAt)}${settings.updatedBy ? ` von ${settings.updatedBy}` : ''}`
                      : 'Es gelten noch die Standard-Einstellungen.'}
                  </span>
                  <button
                    type="submit"
                    disabled={settingsBusy}
                    className="h-9 px-4 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {settingsBusy ? 'Speichere …' : 'Einstellungen speichern'}
                  </button>
                </div>
              </form>

              <section className="lg:col-span-5 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
                <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#6EC494]" />
                  Feste Sicherheitsregeln
                </h2>
                <ul className="space-y-2.5 text-xs text-[#CFC1CB]">
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-[#6EC494] shrink-0 mt-0.5" />
                    <span><strong className="text-[#F5EFF3]">Invite-Only:</strong> Keine öffentliche Registrierung möglich.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-[#6EC494] shrink-0 mt-0.5" />
                    <span><strong className="text-[#F5EFF3]">Passwortwechsel-Pflicht:</strong> Einmaliges Startpasswort muss beim ersten Login ersetzt werden (mind. 10 Zeichen).</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-[#6EC494] shrink-0 mt-0.5" />
                    <span><strong className="text-[#F5EFF3]">Sichere Speicherung:</strong> Passwörter werden nur als gesalzener Hash abgelegt; Sitzungen laufen nach 12 Stunden ab.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-[#6EC494] shrink-0 mt-0.5" />
                    <span><strong className="text-[#F5EFF3]">Schutz vor Missbrauch:</strong> Begrenzte Anmeldeversuche und geschützte Rollen-/Admin-Sperre.</span>
                  </li>
                </ul>
                {onOpenIntroSetup && (
                  <div className="pt-3 border-t border-[#F5EFF3]/[0.08]">
                    <button
                      type="button"
                      onClick={onOpenIntroSetup}
                      className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[#DE6B9C]" />
                      Kurze Einführung testen
                    </button>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* SUB-TAB 4: Audit Log */}
          {subTab === 'audit' && (
            <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                    <History className="w-4 h-4 text-[#DE6B9C]" />
                    Aktivitätsprotokoll ({auditLogs.length})
                  </h2>
                  <p className="text-xs text-[#A896A3]">
                    Alle Einladungen, Rollenwechsel, Passwort-Resets und Einstellungsänderungen (ohne Passwörter oder Token).
                  </p>
                </div>
              </div>

              {auditLogs.length === 0 ? (
                <p className="text-xs text-[#A896A3] py-4">Noch keine protokollierten Ereignisse.</p>
              ) : (
                <ul className="divide-y divide-[#F5EFF3]/[0.07] text-xs">
                  {auditLogs.map((entry) => (
                    <li key={entry.id} className="py-2.5 flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-[#F5EFF3]">
                          <span className="font-semibold">{AUDIT_ACTION_LABELS[entry.action]}</span>
                          {entry.targetEmail && <span className="text-[#DE6B9C]"> · {entry.targetEmail}</span>}
                        </p>
                        <p className="text-[11px] text-[#A896A3]">
                          {entry.detail} · von {entry.actorEmail || 'System'}
                        </p>
                      </div>
                      <span className="text-[11px] text-[#A896A3] tabular-nums shrink-0">
                        {formatGermanDateTime(entry.at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
};
