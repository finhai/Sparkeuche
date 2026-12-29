import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  History,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  Mail,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Unlock,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { SubTabBar, type SubTabItem } from './SubTabBar';
import {
  ApiError,
  api,
  type AuditLogEntry,
  type AuthUser,
  type InvitationRecord,
  type PasswordResetLinkResponse,
  type ServerEmailInviteResponse,
  type ServerInviteSettings,
  type SystemStatusResponse,
} from '../lib/api';
import { extractSafeHttpUrl } from '../lib/tasteLearning';

type ServerAdminSubTab = 'users' | 'invite' | 'settings' | 'audit' | 'diagnostics';
type UserStatusKey = 'active' | 'pending' | 'expired' | 'revoked';
type UserFilter = 'all' | UserStatusKey;

interface ServerAdminDashboardProps {
  currentUser: AuthUser | null;
  onOpenSettingsSystem?: () => void;
}

const DEFAULT_SETTINGS: ServerInviteSettings = {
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

const STATUS_META: Record<UserStatusKey, { label: string; className: string }> = {
  pending: { label: 'Einrichtung offen', className: 'text-[#E4B45C]' },
  active: { label: 'Aktiv', className: 'text-[#6EC494]' },
  expired: { label: 'Einladung abgelaufen', className: 'text-[#E66A6A]' },
  revoked: { label: 'Deaktiviert', className: 'text-[#A896A3]' },
};

const AUDIT_LABELS: Record<string, string> = {
  setup_admin: 'Admin eingerichtet',
  login_success: 'Anmeldung',
  login_failed: 'Fehlgeschlagene Anmeldung',
  login_locked: 'Konto vorübergehend gesperrt',
  login_totp_required: '2FA abgefragt',
  login_totp_verified: '2FA bestätigt',
  login_totp_failed: '2FA fehlgeschlagen',
  logout: 'Abmeldung',
  password_changed: 'Passwort geändert',
  profile_updated: 'Eigenes Profil aktualisiert',
  admin_password_reset: 'Admin-Passwort-Reset',
  temp_password_issued: 'Einmal-Startpasswort erstellt',
  reset_link_created: 'Reset-Link erstellt',
  password_reset_used: 'Reset-Link eingelöst',
  email_invite_created: 'E-Mail-Einladung erstellt',
  email_invite_resent: 'E-Mail-Einladung erneuert',
  invite_created: 'Einladungslink erstellt',
  invite_accepted: 'Einladungslink eingelöst',
  invite_revoked: 'Einladungslink widerrufen',
  invite_settings_updated: 'Einladungs-Regeln gespeichert',
  user_created: 'Konto angelegt',
  user_status_changed: 'Kontostatus geändert',
  user_role_changed: 'Rolle geändert',
  user_unlocked: 'Login-Sperre aufgehoben',
  admin_user_deleted: 'Konto durch Admin gelöscht',
  sessions_revoked: 'Sitzungen getrennt',
  totp_enabled: '2FA aktiviert',
  totp_disabled: '2FA deaktiviert',
  account_exported: 'Konto exportiert',
  account_deleted: 'Konto gelöscht',
};

function deriveUserStatus(user: AuthUser): UserStatusKey {
  if (!user.isActive) return 'revoked';
  if (user.mustChangePassword) {
    if (user.inviteExpiresAt) {
      const expMs = Date.parse(user.inviteExpiresAt);
      if (Number.isFinite(expMs) && expMs <= Date.now()) {
        return 'expired';
      }
    }
    return 'pending';
  }
  return 'active';
}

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

export const ServerAdminDashboard: React.FC<ServerAdminDashboardProps> = ({
  currentUser,
  onOpenSettingsSystem,
}) => {
  const [subTab, setSubTab] = useState<ServerAdminSubTab>('users');
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [invitations, setInvitations] = useState<InvitationRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [sysStatus, setSysStatus] = useState<SystemStatusResponse | null>(null);
  const [settings, setSettings] = useState<ServerInviteSettings>(DEFAULT_SETTINGS);
  const [settingsDraft, setSettingsDraft] = useState<ServerInviteSettings>(DEFAULT_SETTINGS);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [publicAppUrl, setPublicAppUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // User list filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<UserFilter>('all');
  const [busyUserId, setBusyUserId] = useState<number | null>(null);
  const [resetLinkResult, setResetLinkResult] = useState<PasswordResetLinkResponse | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AuthUser | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Email-only invite composer
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'member' | 'admin'>('member');
  const [inviteHours, setInviteHours] = useState(168);
  const [inviteNote, setInviteNote] = useState('');
  const [sendViaSmtp, setSendViaSmtp] = useState(true);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [createdResult, setCreatedResult] = useState<ServerEmailInviteResponse | null>(null);
  const [previewTab, setPreviewTab] = useState<'visual' | 'text'>('visual');
  const [copiedKey, setCopiedKey] = useState('');

  // Optional classic link invite
  const [linkRole, setLinkRole] = useState<'member' | 'admin'>('member');
  const [linkHours, setLinkHours] = useState(72);
  const [linkMaxUses, setLinkMaxUses] = useState(1);
  const [linkBusy, setLinkBusy] = useState(false);
  const [createdInviteLink, setCreatedInviteLink] = useState<string>('');

  // Settings save
  const [settingsBusy, setSettingsBusy] = useState(false);

  const copyText = useCallback((text: string, key: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 2000);
    });
  }, []);

  const loadAll = useCallback(async (applyDefaults = false) => {
    setLoading(true);
    try {
      const [usersRes, invRes, settingsRes, auditRes, statusRes] = await Promise.all([
        api.listUsers(),
        api.listInvitations(),
        api.getInviteSettings(),
        api.getAuditLogs(100),
        api.getSystemStatus().catch(() => null),
      ]);
      setUsers(usersRes.users ?? []);
      setInvitations(invRes.invitations ?? []);
      setSettings(settingsRes.settings);
      setSettingsDraft(settingsRes.settings);
      setSmtpConfigured(settingsRes.smtpConfigured);
      setPublicAppUrl(settingsRes.publicAppUrl);
      setAuditLogs(auditRes.logs ?? []);
      setSysStatus(statusRes);
      if (applyDefaults) {
        setInviteRole(settingsRes.settings.defaultRole);
        setInviteHours(settingsRes.settings.defaultExpiryHours);
        setInviteNote(settingsRes.settings.defaultPersonalNote);
      }
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Verwaltungsdaten konnten nicht geladen werden.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(true);
  }, [loadAll]);

  useEffect(() => {
    if (!deleteTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deleteBusy) {
        setDeleteTarget(null);
        setDeleteConfirmText('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteTarget, deleteBusy]);

  const kpis = useMemo(() => {
    let active = 0;
    let pending = 0;
    let revoked = 0;
    let activeSessions = 0;
    for (const u of users) {
      const st = deriveUserStatus(u);
      if (st === 'active') active += 1;
      else if (st === 'pending') pending += 1;
      else if (st === 'revoked') revoked += 1;
      activeSessions += u.activeSessionCount ?? 0;
    }
    const openLinks = invitations.filter((inv) => inv.status === 'active').length;
    return { total: users.length, active, pending, revoked, activeSessions, openLinks };
  }, [users, invitations]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      const st = deriveUserStatus(u);
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (!q) return true;
      const label = (u.displayLabel || `konto #${u.id}`).toLowerCase();
      const hint = (u.emailHint || '').toLowerCase();
      const selfName = u.isSelf ? u.username.toLowerCase() : '';
      return label.includes(q) || hint.includes(q) || selfName.includes(q) || `#${u.id}`.includes(q);
    });
  }, [users, searchQuery, statusFilter]);

  async function handleSendEmailInvite(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFeedback(null);
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!cleanEmail) {
      setFeedback({ ok: false, text: 'Bitte gib eine E-Mail-Adresse ein.' });
      return;
    }
    setInviteBusy(true);
    try {
      const res = await api.createEmailInvite({
        email: cleanEmail,
        role: inviteRole,
        expiresHours: inviteHours,
        personalNote: inviteNote.trim(),
        sendEmail: sendViaSmtp,
      });
      setCreatedResult(res);
      setPreviewTab('visual');
      setInviteEmail('');
      setFeedback({ ok: res.delivery.mode !== 'failed', text: res.delivery.message });
      await loadAll(false);
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Einladung konnte nicht erstellt werden.',
      });
    } finally {
      setInviteBusy(false);
    }
  }

  async function handleCreateLinkInvite(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFeedback(null);
    setLinkBusy(true);
    try {
      const res = await api.createInvitation({
        role: linkRole,
        expiresHours: linkHours,
        maxUses: linkMaxUses,
      });
      const fullUrl = `${window.location.origin}${res.invitePath}`;
      setCreatedInviteLink(fullUrl);
      setFeedback({ ok: true, text: 'Einmal-Einladungslink erstellt.' });
      await loadAll(false);
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Link konnte nicht erstellt werden.',
      });
    } finally {
      setLinkBusy(false);
    }
  }

  async function handleRevokeLinkInvite(invId: number) {
    setFeedback(null);
    try {
      await api.revokeInvitation(invId);
      setFeedback({ ok: true, text: 'Einladungslink widerrufen.' });
      await loadAll(false);
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Widerrufen fehlgeschlagen.',
      });
    }
  }

  async function handleRoleChange(user: AuthUser, nextRole: 'admin' | 'member') {
    if (user.role === nextRole) return;
    setFeedback(null);
    setBusyUserId(user.id);
    try {
      await api.updateUserRole(user.id, nextRole);
      setFeedback({
        ok: true,
        text: `Rolle für Konto #${user.id} auf „${nextRole === 'admin' ? 'Admin' : 'Mitglied'}“ geändert.`,
      });
      await loadAll(false);
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Rolle konnte nicht geändert werden.',
      });
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleToggleActive(user: AuthUser) {
    setFeedback(null);
    setBusyUserId(user.id);
    try {
      await api.setUserActive(user.id, !user.isActive);
      setFeedback({
        ok: true,
        text: `Konto #${user.id} wurde ${!user.isActive ? 'aktiviert' : 'deaktiviert'}.`,
      });
      await loadAll(false);
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Statusänderung fehlgeschlagen.',
      });
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleRevokeSessions(user: AuthUser) {
    setFeedback(null);
    setBusyUserId(user.id);
    try {
      const res = await api.revokeUserSessions(user.id);
      setFeedback({
        ok: true,
        text: `${res.revokedSessions} Sitzung(en) für Konto #${user.id} beendet.`,
      });
      await loadAll(false);
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Sitzungen konnten nicht getrennt werden.',
      });
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleUnlockUser(user: AuthUser) {
    setFeedback(null);
    setBusyUserId(user.id);
    try {
      await api.unlockUser(user.id);
      setFeedback({
        ok: true,
        text: `Login-Sperre für Konto #${user.id} aufgehoben.`,
      });
      await loadAll(false);
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Sperre konnte nicht aufgehoben werden.',
      });
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleConfirmDeleteUser() {
    if (!deleteTarget) return;
    if (deleteConfirmText.trim().toUpperCase() !== 'LÖSCHEN') return;
    setFeedback(null);
    setDeleteBusy(true);
    try {
      const res = await api.deleteUser(deleteTarget.id);
      setFeedback({
        ok: true,
        text: `${res.label} und alle zugehörigen Daten & Medien wurden endgültig gelöscht.`,
      });
      setDeleteTarget(null);
      setDeleteConfirmText('');
      await loadAll(false);
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Konto konnte nicht gelöscht werden.',
      });
    } finally {
      setDeleteBusy(false);
    }
  }

  async function handleIssueTempPassword(user: AuthUser) {
    setFeedback(null);
    setBusyUserId(user.id);
    try {
      const res = await api.resetUserTempPassword(user.id, {
        expiresHours: settings.defaultExpiryHours,
        personalNote: settings.defaultPersonalNote,
        sendEmail: false,
      });
      setCreatedResult(res);
      setPreviewTab('visual');
      setSubTab('invite');
      setFeedback({
        ok: true,
        text: `Neues Einmal-Startpasswort für Konto #${user.id} erstellt (alle aktiven Sitzungen beendet).`,
      });
      await loadAll(false);
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Startpasswort konnte nicht erstellt werden.',
      });
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleCreateResetLink(user: AuthUser) {
    setFeedback(null);
    setBusyUserId(user.id);
    try {
      const res = await api.createUserResetLink(user.id);
      setResetLinkResult(res);
      setFeedback({
        ok: true,
        text: `24h-Reset-Link für Konto #${user.id} erzeugt.`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Reset-Link konnte nicht erstellt werden.',
      });
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleSaveSettings(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFeedback(null);
    setSettingsBusy(true);
    try {
      const res = await api.updateInviteSettings({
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
      setFeedback({ ok: true, text: 'Einladungs-Regeln gespeichert.' });
      await loadAll(false);
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Speichern fehlgeschlagen.',
      });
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

  const subTabs: Array<SubTabItem<ServerAdminSubTab>> = [
    { key: 'users', label: 'Konten & Rollen', badge: kpis.total || undefined, icon: <Users className="w-3.5 h-3.5" /> },
    { key: 'invite', label: 'Einladen & E-Mail', badge: kpis.pending || undefined, icon: <UserPlus className="w-3.5 h-3.5" /> },
    { key: 'settings', label: 'Einladungs-Regeln', icon: <SlidersHorizontal className="w-3.5 h-3.5" /> },
    { key: 'audit', label: 'Protokoll', badge: auditLogs.length || undefined, icon: <History className="w-3.5 h-3.5" /> },
    { key: 'diagnostics', label: 'Diagnose & Backups', icon: <Server className="w-3.5 h-3.5" /> },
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
            Zugänge ausschließlich per E-Mail einladen, Rollen &amp; Sitzungen steuern — private Kontodaten anderer Personen bleiben verborgen.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll(false)}
          disabled={loading}
          className="h-9 px-3.5 rounded-lg border border-[#F5EFF3]/14 bg-[#1D1620] hover:border-[#C94B82]/50 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Aktualisieren
        </button>
      </div>

      {/* Privacy guarantee bar */}
      <div className="rounded-xl bg-[#1D1620] border border-[#C94B82]/30 px-4 py-3 flex items-start gap-3">
        <Lock className="w-4 h-4 text-[#DE6B9C] shrink-0 mt-0.5" />
        <p className="text-xs text-[#CFC1CB] leading-relaxed">
          <strong className="text-[#F5EFF3]">Datenschutz-Prinzip:</strong> Bei einer Einladung gibst du nur die E-Mail-Adresse ein. Sie wird auf dem Server nur als Hash gespeichert (während die Einladung offen ist, siehst du nur einen maskierten Hinweis). Nach dem ersten Login wählt jede Person selbst ihren Benutzernamen, optional einen Anzeigenamen und ihr eigenes Passwort — in dieser Übersicht siehst du fremde Konten nur anonymisiert als <span className="font-mono text-[#E488B2]">Konto #ID</span>.
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Konten gesamt', value: kpis.total, accent: 'text-[#F5EFF3]' },
          { label: 'Aktiv', value: kpis.active, accent: 'text-[#6EC494]' },
          { label: 'Einrichtung offen', value: kpis.pending, accent: 'text-[#E4B45C]' },
          { label: 'Deaktiviert', value: kpis.revoked, accent: 'text-[#A896A3]' },
          { label: 'Aktive Sitzungen', value: kpis.activeSessions, accent: 'text-[#DE6B9C]' },
          { label: 'Offene Links', value: kpis.openLinks, accent: 'text-[#E488B2]' },
        ].map((card) => (
          <div key={card.label} className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 px-3.5 py-3">
            <div className="text-[11px] text-[#A896A3]">{card.label}</div>
            <div className={`mt-1 text-2xl font-semibold tabular-nums ${card.accent}`}>{card.value}</div>
          </div>
        ))}
      </div>

      {feedback && (
        <div
          role={feedback.ok ? 'status' : 'alert'}
          className={`rounded-lg px-4 py-2.5 text-xs border ${
            feedback.ok
              ? 'bg-[#6EC494]/12 border-[#6EC494]/35 text-[#9DE4BC]'
              : 'bg-[#E66A6A]/15 border-[#E66A6A]/40 text-[#F5B5B5]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <SubTabBar
        ariaLabel="Server-Verwaltungsbereiche"
        items={subTabs}
        active={subTab}
        onChange={(k) => setSubTab(k)}
      />

      {/* Sub-Tab 1: Users & Roles */}
      {subTab === 'users' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-[#A896A3] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Suche nach Konto #ID oder maskiertem Hinweis …"
                className="w-full h-9 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 pl-8 pr-3 text-xs text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
              />
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as UserFilter)}
              aria-label="Nach Status filtern"
              className="h-9 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
            >
              <option value="all">Alle Status</option>
              <option value="active">Aktiv</option>
              <option value="pending">Einrichtung offen</option>
              <option value="expired">Einladung abgelaufen</option>
              <option value="revoked">Deaktiviert</option>
            </select>
          </div>

          {resetLinkResult && (
            <div className="rounded-xl bg-[#1D1620] border border-[#C94B82]/45 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#E488B2]">
                  Einmal-Reset-Link für {resetLinkResult.username} (24h gültig)
                </div>
                <button
                  type="button"
                  onClick={() => setResetLinkResult(null)}
                  className="text-[11px] text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
                >
                  Schließen
                </button>
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 px-3 py-2 text-[11px] text-[#F5EFF3]">
                  {`${window.location.origin}${resetLinkResult.resetPath}`}
                </code>
                <button
                  type="button"
                  onClick={() => copyText(`${window.location.origin}${resetLinkResult.resetPath}`, 'reset-link')}
                  className="h-9 px-3 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedKey === 'reset-link' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  Kopieren
                </button>
              </div>
            </div>
          )}

          <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 overflow-hidden">
            {filteredUsers.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#A896A3]">
                {loading ? 'Lade Konten …' : 'Keine Konten für diesen Filter gefunden.'}
              </div>
            ) : (
              <div className="divide-y divide-[#F5EFF3]/8">
                {filteredUsers.map((u) => {
                  const st = deriveUserStatus(u);
                  const meta = STATUS_META[st];
                  const isSelf = Boolean(u.isSelf || (currentUser && u.id === currentUser.id));
                  const busy = busyUserId === u.id;
                  return (
                    <div key={u.id} className="p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#F5EFF3]">
                            {isSelf
                              ? `@${u.username} (Dein Konto)`
                              : u.displayLabel || `Konto #${u.id}`}
                          </span>
                          <span className={`text-[11px] font-medium ${meta.className}`}>{meta.label}</span>
                          {!isSelf && (
                            <span className="text-[11px] text-[#A896A3] inline-flex items-center gap-1">
                              <Lock className="w-3 h-3" />
                              Profil privat
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#A896A3] flex flex-wrap gap-x-3 gap-y-1">
                          {isSelf && <span>@{u.username}</span>}
                          {!isSelf && u.emailHint && (
                            <span className="font-mono">Hinweis: {u.emailHint}</span>
                          )}
                          {!isSelf && u.isLocked && (
                            <span className="text-[#E4B45C] font-medium">
                              Login gesperrt{u.lockedUntil ? ` bis ${formatGermanDateTime(u.lockedUntil)}` : ''}
                            </span>
                          )}
                          <span>Sitzungen: {u.activeSessionCount ?? 0}</span>
                          <span>Letzter Login: {formatGermanDateTime(u.lastLoginAt)}</span>
                          {st === 'pending' && u.inviteExpiresAt && (
                            <span>Gültig bis: {formatGermanDateTime(u.inviteExpiresAt)}</span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`Rolle für Konto #${u.id}`}
                          value={u.role}
                          disabled={busy || isSelf}
                          onChange={(e) => void handleRoleChange(u, e.target.value as 'admin' | 'member')}
                          className="h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-2.5 text-xs text-[#F5EFF3] disabled:opacity-50"
                        >
                          <option value="member">Mitglied</option>
                          <option value="admin">Admin</option>
                        </select>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleIssueTempPassword(u)}
                          className="h-8 px-2.5 rounded-lg border border-[#F5EFF3]/14 bg-[#241B28] hover:border-[#C94B82]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          Startpasswort
                        </button>

                        {u.isActive && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleCreateResetLink(u)}
                            className="h-8 px-2.5 rounded-lg border border-[#F5EFF3]/14 bg-[#241B28] hover:border-[#C94B82]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Reset-Link
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRevokeSessions(u)}
                          className="h-8 px-2.5 rounded-lg border border-[#F5EFF3]/14 bg-[#241B28] hover:border-[#E4B45C]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          Trennen
                        </button>

                        {!isSelf && u.isLocked && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleUnlockUser(u)}
                            className="h-8 px-2.5 rounded-lg border border-[#E4B45C]/45 bg-[#E4B45C]/12 hover:bg-[#E4B45C]/20 text-xs text-[#F2D392] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Unlock className="w-3.5 h-3.5" />
                            Entsperren
                          </button>
                        )}

                        {!isSelf && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleActive(u)}
                            className={`h-8 px-2.5 rounded-lg border text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                              u.isActive
                                ? 'border-[#E4B45C]/40 bg-[#E4B45C]/10 text-[#F2D392] hover:bg-[#E4B45C]/20'
                                : 'border-[#6EC494]/40 bg-[#6EC494]/10 text-[#9DE4BC] hover:bg-[#6EC494]/20'
                            }`}
                          >
                            {u.isActive ? <PauseCircle className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                            {u.isActive ? 'Sperren' : 'Aktivieren'}
                          </button>
                        )}

                        {!isSelf && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setDeleteTarget(u);
                              setDeleteConfirmText('');
                            }}
                            aria-label={`Konto #${u.id} löschen`}
                            className="h-8 px-2.5 rounded-lg border border-[#E66A6A]/45 bg-[#E66A6A]/10 hover:bg-[#E66A6A]/20 text-xs text-[#F5B5B5] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Löschen
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Sub-Tab 2: Email-only Invite + Preview + Optional Classic Link */}
      {subTab === 'invite' && (
        <div className="space-y-6">
          <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[#DE6B9C]" />
                  Per E-Mail einladen (nur E-Mail-Adresse nötig)
                </h2>
                <p className="mt-1 text-xs text-[#A896A3]">
                  Die eingeladene Person erhält ein einmaliges Startpasswort, vergibt beim ersten Login ihren eigenen Benutzernamen und bekommt automatisch die Haushalt- &amp; Kurzanleitung mitgeschickt.
                </p>
              </div>
              <span className={`text-[11px] font-medium ${smtpConfigured ? 'text-[#6EC494]' : 'text-[#E4B45C]'}`}>
                {smtpConfigured ? 'SMTP aktiv' : 'Vorschau-Modus (kein SMTP)'}
              </span>
            </div>

            {!settings.invitesEnabled && (
              <div className="rounded-lg bg-[#E4B45C]/12 border border-[#E4B45C]/35 px-3 py-2 text-xs text-[#F2D392]">
                Neue Einladungen sind aktuell unter „Einladungs-Regeln“ pausiert.
              </div>
            )}

            <form onSubmit={(e) => void handleSendEmailInvite(e)} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="block space-y-1 text-xs sm:col-span-2">
                <span className="text-[#CFC1CB]">E-Mail-Adresse *</span>
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="name@beispiel.de"
                  className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="text-[#CFC1CB]">Rolle</span>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as 'member' | 'admin')}
                  className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
                >
                  <option value="member">Mitglied</option>
                  <option value="admin">Administrator</option>
                </select>
              </label>

              <label className="block space-y-1 text-xs">
                <span className="text-[#CFC1CB]">Gültigkeit</span>
                <select
                  value={inviteHours}
                  onChange={(e) => setInviteHours(Number(e.target.value))}
                  className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
                >
                  {EXPIRY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-xs sm:col-span-2 lg:col-span-4">
                <span className="text-[#CFC1CB]">Persönliche Nachricht (optional)</span>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={inviteNote}
                  onChange={(e) => setInviteNote(e.target.value)}
                  placeholder="Kurze Begrüßung für die E-Mail …"
                  className="w-full rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 py-2 text-xs text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
                />
              </label>

              <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-[#CFC1CB] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sendViaSmtp}
                    onChange={(e) => setSendViaSmtp(e.target.checked)}
                    disabled={!smtpConfigured}
                    className="accent-[#C94B82]"
                  />
                  <span>{smtpConfigured ? 'Direkt per SMTP versenden' : 'Vorschau zum selbst Versenden erstellen'}</span>
                </label>

                <button
                  type="submit"
                  disabled={inviteBusy || !settings.invitesEnabled}
                  className="h-10 px-5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-50 text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-2 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  {inviteBusy ? 'Erstelle Einladung …' : 'Einladung & Startpasswort erstellen'}
                </button>
              </div>
            </form>
          </section>

          {createdResult && (
            <section className="rounded-xl bg-[#1D1620] border border-[#C94B82]/45 p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-[#F5EFF3]">
                    Einmal-Startpasswort für {createdResult.user.displayLabel || `Konto #${createdResult.user.id}`}
                  </h3>
                  <p className="text-xs text-[#A896A3] mt-0.5">
                    Wird nur jetzt angezeigt · Gültig bis {formatGermanDateTime(createdResult.expiresAt)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyText(createdResult.temporaryPassword, 'pw')}
                    className="h-8 px-3 rounded-lg border border-[#F5EFF3]/14 bg-[#241B28] hover:border-[#C94B82]/50 text-xs text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedKey === 'pw' ? <Check className="w-3.5 h-3.5 text-[#6EC494]" /> : <Copy className="w-3.5 h-3.5" />}
                    Passwort kopieren
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText(createdResult.emailPreview.text, 'text')}
                    className="h-8 px-3 rounded-lg border border-[#F5EFF3]/14 bg-[#241B28] hover:border-[#C94B82]/50 text-xs text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedKey === 'text' ? <Check className="w-3.5 h-3.5 text-[#6EC494]" /> : <Copy className="w-3.5 h-3.5" />}
                    E-Mail-Text kopieren
                  </button>
                  {safeMailtoHref && (
                    <a
                      href={safeMailtoHref}
                      className="h-8 px-3 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      In Mail-App öffnen
                    </a>
                  )}
                  {safeLoginHref && (
                    <a
                      href={safeLoginHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-8 px-3 rounded-lg border border-[#F5EFF3]/14 bg-[#241B28] text-xs text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Anmelde-Link
                    </a>
                  )}
                </div>
              </div>

              <div className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[#A896A3]">Einmal-Startpasswort:</span>
                <code className="text-sm font-mono font-semibold tracking-wider text-[#F5EFF3]">
                  {createdResult.temporaryPassword}
                </code>
              </div>

              <div className="flex items-center gap-2 border-b border-[#F5EFF3]/10 pb-2">
                <button
                  type="button"
                  onClick={() => setPreviewTab('visual')}
                  className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer ${
                    previewTab === 'visual' ? 'bg-[#C94B82]/25 text-[#F5EFF3]' : 'text-[#A896A3] hover:text-[#F5EFF3]'
                  }`}
                >
                  E-Mail-Vorschau (HTML)
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('text')}
                  className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer ${
                    previewTab === 'text' ? 'bg-[#C94B82]/25 text-[#F5EFF3]' : 'text-[#A896A3] hover:text-[#F5EFF3]'
                  }`}
                >
                  Klartext
                </button>
              </div>

              {previewTab === 'visual' ? (
                <iframe
                  title="Vorschau der Einladungs-E-Mail"
                  sandbox=""
                  srcDoc={createdResult.emailPreview.html}
                  className="w-full h-[460px] rounded-xl border border-[#F5EFF3]/10 bg-[#120F14]"
                />
              ) : (
                <pre className="w-full max-h-[360px] overflow-auto rounded-xl border border-[#F5EFF3]/10 bg-[#18121B] p-4 text-xs text-[#E7DCE3] whitespace-pre-wrap font-mono">
                  {createdResult.emailPreview.text}
                </pre>
              )}
            </section>
          )}

          {/* Classic token-only invitation links */}
          <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[#DE6B9C]" />
                Alternativ: Einmal-Einladungslink erstellen
              </h2>
              <p className="mt-1 text-xs text-[#A896A3]">
                Für Einladungen ohne E-Mail-Eingabe: Wer den Link öffnet, wählt direkt seinen eigenen Benutzernamen und sein eigenes Passwort.
              </p>
            </div>

            <form onSubmit={(e) => void handleCreateLinkInvite(e)} className="flex flex-wrap items-end gap-3">
              <label className="block space-y-1 text-xs">
                <span className="text-[#CFC1CB]">Rolle</span>
                <select
                  value={linkRole}
                  onChange={(e) => setLinkRole(e.target.value as 'member' | 'admin')}
                  className="h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-xs text-[#F5EFF3]"
                >
                  <option value="member">Mitglied</option>
                  <option value="admin">Admin</option>
                </select>
              </label>
              <label className="block space-y-1 text-xs">
                <span className="text-[#CFC1CB]">Gültigkeit (Std.)</span>
                <input
                  type="number"
                  min={1}
                  max={720}
                  value={linkHours}
                  onChange={(e) => setLinkHours(Math.max(1, Math.min(720, Number(e.target.value) || 72)))}
                  className="w-24 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-xs text-[#F5EFF3]"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="text-[#CFC1CB]">Max. Nutzungen</span>
                <input
                  type="number"
                  min={1}
                  max={25}
                  value={linkMaxUses}
                  onChange={(e) => setLinkMaxUses(Math.max(1, Math.min(25, Number(e.target.value) || 1)))}
                  className="w-24 h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-xs text-[#F5EFF3]"
                />
              </label>
              <button
                type="submit"
                disabled={linkBusy}
                className="h-9 px-4 rounded-lg border border-[#C94B82]/50 bg-[#C94B82]/15 hover:bg-[#C94B82]/25 text-xs font-semibold text-[#F5EFF3] cursor-pointer"
              >
                {linkBusy ? 'Erstelle …' : 'Link erzeugen'}
              </button>
            </form>

            {createdInviteLink && (
              <div className="flex items-center gap-2 rounded-lg bg-[#18121B] border border-[#6EC494]/35 px-3 py-2">
                <code className="flex-1 truncate text-[11px] text-[#9DE4BC]">{createdInviteLink}</code>
                <button
                  type="button"
                  onClick={() => copyText(createdInviteLink, 'invite-link')}
                  className="h-7 px-2.5 rounded-md bg-[#6EC494]/20 text-[11px] text-[#9DE4BC] inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedKey === 'invite-link' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  Kopieren
                </button>
              </div>
            )}

            {invitations.length > 0 && (
              <div className="divide-y divide-[#F5EFF3]/8 rounded-lg border border-[#F5EFF3]/10 overflow-hidden">
                {invitations.slice(0, 12).map((inv) => (
                  <div key={inv.id} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="text-[#CFC1CB]">{inv.codeHint}</code>
                      <span className="text-[#A896A3]">{inv.role === 'admin' ? 'Admin' : 'Mitglied'}</span>
                      <span className="text-[#A896A3]">
                        {inv.usesCount}/{inv.maxUses} genutzt
                      </span>
                      <span className="text-[#A896A3]">· {inv.status}</span>
                      {inv.usedBy && <span className="text-[#6EC494]">({inv.usedBy})</span>}
                    </div>
                    {inv.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => void handleRevokeLinkInvite(inv.id)}
                        className="text-[11px] text-[#F5B5B5] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        Widerrufen
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Sub-Tab 3: Invite Settings */}
      {subTab === 'settings' && (
        <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-5">
          <form onSubmit={(e) => void handleSaveSettings(e)} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 px-4 py-3">
              <div>
                <div className="text-sm font-medium text-[#F5EFF3]">Neue Einladungen erlauben</div>
                <div className="text-xs text-[#A896A3]">
                  Pausiert sofort das Erstellen neuer E-Mail-Einladungen.
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setSettingsDraft((prev) => ({ ...prev, invitesEnabled: !prev.invitesEnabled }))
                }
                className={`h-9 px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  settingsDraft.invitesEnabled
                    ? 'border-[#6EC494]/45 bg-[#6EC494]/15 text-[#9DE4BC]'
                    : 'border-[#E4B45C]/45 bg-[#E4B45C]/15 text-[#F2D392]'
                }`}
              >
                {settingsDraft.invitesEnabled ? <PlayCircle className="w-4 h-4" /> : <PauseCircle className="w-4 h-4" />}
                {settingsDraft.invitesEnabled ? 'Aktiv' : 'Pausiert'}
              </button>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <label className="block space-y-1 text-xs">
                <span className="text-[#CFC1CB]">Standard-Rolle</span>
                <select
                  value={settingsDraft.defaultRole}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({ ...prev, defaultRole: e.target.value as 'member' | 'admin' }))
                  }
                  className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3]"
                >
                  <option value="member">Mitglied</option>
                  <option value="admin">Admin</option>
                </select>
              </label>

              <label className="block space-y-1 text-xs">
                <span className="text-[#CFC1CB]">Standard-Gültigkeit</span>
                <select
                  value={settingsDraft.defaultExpiryHours}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({ ...prev, defaultExpiryHours: Number(e.target.value) }))
                  }
                  className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3]"
                >
                  {EXPIRY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-xs">
                <span className="text-[#CFC1CB]">Max. offene Einladungen</span>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={settingsDraft.maxPendingInvites}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({
                      ...prev,
                      maxPendingInvites: Math.max(1, Math.min(500, Number(e.target.value) || 50)),
                    }))
                  }
                  className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3]"
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="text-[#CFC1CB]">Standard-Nachricht in Einladungs-E-Mails</span>
              <textarea
                rows={3}
                maxLength={400}
                value={settingsDraft.defaultPersonalNote}
                onChange={(e) =>
                  setSettingsDraft((prev) => ({ ...prev, defaultPersonalNote: e.target.value }))
                }
                placeholder="Optionaler Standardtext für neue Einladungen …"
                className="w-full rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 py-2 text-xs text-[#F5EFF3]"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-[11px] text-[#A896A3]">
                {settings.updatedAt
                  ? `Zuletzt geändert: ${formatGermanDateTime(settings.updatedAt)}`
                  : 'Standardwerte aktiv'}
              </span>
              <button
                type="submit"
                disabled={settingsBusy}
                className="h-9 px-4 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-50 text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {settingsBusy ? 'Speichere …' : 'Regeln speichern'}
              </button>
            </div>
          </form>

          <div className="pt-4 border-t border-[#F5EFF3]/10 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-1 text-[#A896A3]">
              <div>
                <strong className="text-[#CFC1CB]">E-Mail-Versand (SMTP):</strong>{' '}
                {smtpConfigured ? 'Konfiguriert' : 'Nicht konfiguriert — Einladungen erscheinen als Vorschau'}
              </div>
              <div>
                <strong className="text-[#CFC1CB]">Öffentliche URL:</strong>{' '}
                <span className="font-mono">{publicAppUrl || 'Automatisch aus Browser-URL'}</span>
              </div>
              <div>
                Für automatischen Versand in <span className="font-mono">/home/faule/Sparkueche/.env</span>:{' '}
                <span className="font-mono">SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM, APP_PUBLIC_URL</span>.
              </div>
            </div>
            {onOpenSettingsSystem && (
              <button
                type="button"
                onClick={onOpenSettingsSystem}
                className="h-9 px-3.5 rounded-lg border border-[#F5EFF3]/14 bg-[#241B28] hover:border-[#C94B82]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
              >
                System &amp; Konto öffnen
              </button>
            )}
          </div>
        </section>
      )}

      {/* Sub-Tab 4: Audit Log */}
      {subTab === 'audit' && (
        <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 overflow-hidden">
          {auditLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#A896A3]">
              Noch keine Sicherheitsereignisse vorhanden.
            </div>
          ) : (
            <div className="divide-y divide-[#F5EFF3]/8">
              {auditLogs.map((entry) => (
                <div key={entry.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs">
                  <div className="space-y-0.5">
                    <div className="font-medium text-[#F5EFF3]">
                      {AUDIT_LABELS[entry.eventType] || entry.eventType}
                    </div>
                    <div className="text-[11px] text-[#A896A3]">
                      {entry.actorLabel || (entry.actorUserId ? `Konto #${entry.actorUserId}` : 'System')}
                      {entry.detail ? ` · ${entry.detail}` : ''}
                    </div>
                  </div>
                  <div className="text-[11px] text-[#A896A3] whitespace-nowrap">
                    {formatGermanDateTime(entry.createdAt)}
                    {entry.clientIp ? ` · ${entry.clientIp}` : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Sub-Tab 5: Heimserver-Diagnose & Backups */}
      {subTab === 'diagnostics' && (
        <section className="space-y-4">
          {!sysStatus ? (
            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 text-xs text-[#A896A3]">
              Server-Diagnose konnte nicht geladen werden. Prüfe, ob der lokale SparKüche-Server erreichbar ist.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4">
                  <p className="text-[11px] uppercase tracking-wider text-[#A896A3]">Ollama KI</p>
                  <p className={`mt-1 text-base font-semibold ${sysStatus.ollamaReachable ? 'text-[#6EC494]' : 'text-[#E66A6A]'}`}>
                    {sysStatus.ollamaReachable ? 'Erreichbar' : 'Offline'}
                  </p>
                </div>
                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4">
                  <p className="text-[11px] uppercase tracking-wider text-[#A896A3]">Freier RAM</p>
                  <p className="mt-1 text-base font-semibold text-[#F5EFF3] tabular-nums">
                    {sysStatus.ramAvailableMb !== null
                      ? `${(sysStatus.ramAvailableMb / 1024).toFixed(1)} GB`
                      : '—'}
                  </p>
                </div>
                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4">
                  <p className="text-[11px] uppercase tracking-wider text-[#A896A3]">Speicher frei</p>
                  <p className="mt-1 text-base font-semibold text-[#F5EFF3] tabular-nums">
                    {sysStatus.diskFreeGb.toFixed(1)} GB
                  </p>
                </div>
                <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4">
                  <p className="text-[11px] uppercase tracking-wider text-[#A896A3]">Queue</p>
                  <p className="mt-1 text-base font-semibold text-[#6EC494]">
                    {sysStatus.fairQueuing !== false ? 'Fair-Queuing' : 'FIFO'}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-3 text-xs text-[#CFC1CB]">
                <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                  <Server className="w-4 h-4 text-[#DE6B9C]" />
                  Modelle, Backups &amp; Speicher
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 tabular-nums">
                  <div className="rounded-lg bg-[#161119] border border-[#F5EFF3]/[0.07] p-3">
                    <p className="text-[11px] text-[#A896A3]">Geladene Modelle</p>
                    <p className="mt-0.5 font-medium text-[#F5EFF3]">
                      {sysStatus.runningModels.length > 0 ? sysStatus.runningModels.join(', ') : 'Im Ruhezustand'}
                    </p>
                  </div>
                  {sysStatus.dualLlm && (
                    <div className="rounded-lg bg-[#161119] border border-[#F5EFF3]/[0.07] p-3">
                      <p className="text-[11px] text-[#A896A3]">Dual-LLM RAM-Offload</p>
                      <p className={`mt-0.5 font-medium ${sysStatus.dualLlm.canOffloadNow ? 'text-[#6EC494]' : 'text-[#A896A3]'}`}>
                        {sysStatus.dualLlm.enabled
                          ? sysStatus.dualLlm.canOffloadNow
                            ? `Bereit (≥ ${(sysStatus.dualLlm.ramMinFreeMb / 1024).toFixed(0)} GB frei)`
                            : 'Pausiert (RAM-Reserve aktiv)'
                          : 'Ausgeschaltet'}
                      </p>
                    </div>
                  )}
                  {sysStatus.storage && (
                    <div className="rounded-lg bg-[#161119] border border-[#F5EFF3]/[0.07] p-3">
                      <p className="text-[11px] text-[#A896A3]">Medien-Budget</p>
                      <p className="mt-0.5 font-medium text-[#F5EFF3]">
                        {sysStatus.storage.usedMb.toFixed(1)} / {sysStatus.storage.limitMb} MB
                      </p>
                    </div>
                  )}
                  {sysStatus.backup && (
                    <div className="rounded-lg bg-[#161119] border border-[#F5EFF3]/[0.07] p-3">
                      <p className="text-[11px] text-[#A896A3]">Letztes WAL-Backup</p>
                      <p className="mt-0.5 font-medium text-[#F5EFF3] break-all">
                        {sysStatus.backup.latestFile
                          ? `${sysStatus.backup.latestFile} (${sysStatus.backup.archiveCount} gesamt${
                              sysStatus.backup.latestMtime
                                ? ` · ${sysStatus.backup.latestMtime.slice(0, 16).replace('T', ' ')} UTC`
                                : ''
                            })`
                          : 'Noch kein Server-Archiv'}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {(sysStatus.scanDiagnostics?.length ?? 0) > 0 && (
                <details className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4">
                  <summary className="text-xs font-semibold text-[#F5EFF3] cursor-pointer">
                    Scan-Diagnose (letzte {sysStatus.scanDiagnostics?.length} Server-Scans)
                  </summary>
                  <ul className="mt-3 space-y-2 text-[11px]">
                    {sysStatus.scanDiagnostics?.map((diag, idx) => (
                      <li
                        key={`${diag.ts}-${idx}`}
                        className="rounded-lg bg-[#161119] border border-[#F5EFF3]/[0.07] px-3 py-2 space-y-0.5 tabular-nums"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-[#F5EFF3]">
                            {diag.status}
                            {diag.store ? ` · ${diag.store}` : ''}
                          </span>
                          <span className="text-[#A896A3]">
                            OCR {diag.ocrItems}→{diag.finalItems} Art. ({diag.ocrChars} Z.) ·{' '}
                            {(diag.durationMs / 1000).toFixed(1)}s · {diag.ts.slice(11, 19)} UTC
                          </span>
                        </div>
                        {diag.error && (
                          <p className="text-[#E66A6A] font-mono break-all">Fehler: {diag.error}</p>
                        )}
                        {diag.sample && <p className="text-[#A896A3] truncate">Auszug: {diag.sample}</p>}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
        </section>
      )}

      {/* Permanent Account Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-delete-user-title"
          className="fixed inset-0 z-50 bg-[#120F14]/88 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-[#1D1620] border border-[#E66A6A]/45 shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]">
            <div className="px-5 py-4 border-b border-[#F5EFF3]/10 bg-[#161119] flex items-start justify-between gap-3">
              <div>
                <h2 id="admin-delete-user-title" className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
                  <Trash2 className="w-4 h-4 text-[#E66A6A]" />
                  {deleteTarget.displayLabel || `Konto #${deleteTarget.id}`} endgültig löschen?
                </h2>
                <p className="text-xs text-[#A896A3] mt-0.5">
                  Status: {STATUS_META[deriveUserStatus(deleteTarget)].label}
                  {deleteTarget.emailHint ? ` · Hinweis: ${deleteTarget.emailHint}` : ''}
                </p>
              </div>
              <button
                type="button"
                disabled={deleteBusy}
                aria-label="Dialog schließen"
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteConfirmText('');
                }}
                className="min-w-[36px] min-h-[36px] rounded-lg border border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-[#CFC1CB]">
              <p className="leading-relaxed">
                Diese Aktion kann <strong className="text-[#F5EFF3]">nicht rückgängig</strong> gemacht werden.
                Alle zugehörigen Daten werden dauerhaft entfernt: Konto, aktive Sitzungen, Vorrat,
                Wochenpläne, Einkaufsliste, Kassenbons, Budget-Einträge sowie hochgeladene Fotos.
              </p>

              <label className="block space-y-1.5">
                <span className="text-[#F5EFF3] font-medium">
                  Zur Bestätigung bitte <code className="px-1.5 py-0.5 rounded bg-[#241B28] text-[#F5B5B5]">LÖSCHEN</code> eintippen:
                </span>
                <input
                  type="text"
                  autoFocus
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="LÖSCHEN"
                  className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#E66A6A]"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {deleteTarget.isActive ? (
                  <button
                    type="button"
                    disabled={deleteBusy}
                    onClick={() => {
                      const target = deleteTarget;
                      setDeleteTarget(null);
                      setDeleteConfirmText('');
                      void handleToggleActive(target);
                    }}
                    className="h-9 px-3 rounded-lg border border-[#E4B45C]/40 bg-[#E4B45C]/10 hover:bg-[#E4B45C]/20 text-xs font-medium text-[#F2D392] cursor-pointer disabled:opacity-50"
                  >
                    Sperren statt löschen
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={deleteBusy}
                    onClick={() => {
                      setDeleteTarget(null);
                      setDeleteConfirmText('');
                    }}
                    className="h-9 px-3 rounded-lg border border-[#F5EFF3]/14 bg-[#241B28] text-xs text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer disabled:opacity-50"
                  >
                    Abbrechen
                  </button>
                )}

                <button
                  type="button"
                  disabled={deleteBusy || deleteConfirmText.trim().toUpperCase() !== 'LÖSCHEN'}
                  onClick={() => void handleConfirmDeleteUser()}
                  className="h-9 px-4 rounded-lg bg-[#B83B4A] hover:bg-[#cc4555] disabled:opacity-45 text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {deleteBusy ? 'Lösche …' : 'Endgültig löschen'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
