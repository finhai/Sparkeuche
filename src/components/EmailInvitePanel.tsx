import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  LogOut,
  Mail,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  UserCheck,
  Laptop,
} from 'lucide-react';
import {
  inviteClient,
  type EmailInviteRecord,
  type InviteAuthUser,
  type InviteCreateResponse,
  type InviteRole,
} from '../lib/inviteClient';
import { extractSafeHttpUrl } from '../lib/tasteLearning';

interface EmailInvitePanelProps {
  authToken: string | null;
  currentUser: InviteAuthUser | null;
  initialEmail?: string;
  onAuthChange: (token: string | null, user: InviteAuthUser | null) => void;
  onOpenIntroSetup?: () => void;
  onOpenAdminTab?: () => void;
}

function formatShortGermanDate(iso: string): string {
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

export const EmailInvitePanel: React.FC<EmailInvitePanelProps> = ({
  authToken,
  currentUser,
  initialEmail = '',
  onAuthChange,
  onOpenIntroSetup,
  onOpenAdminTab,
}) => {
  const [loadingMe, setLoadingMe] = useState(true);
  const [adminSetupAvailable, setAdminSetupAvailable] = useState(false);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [envPasscodeConfigured, setEnvPasscodeConfigured] = useState(false);
  const [authMode, setAuthMode] = useState<'setup' | 'login'>(initialEmail ? 'login' : 'setup');

  // Auth form state
  const [authEmail, setAuthEmail] = useState(initialEmail);
  const [authPassword, setAuthPassword] = useState('');
  const [authDisplayName, setAuthDisplayName] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authMsg, setAuthMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Admin invite state
  const [invites, setInvites] = useState<EmailInviteRecord[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<InviteRole>('member');
  const [inviteHours, setInviteHours] = useState(168);
  const [inviteNote, setInviteNote] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteMsg, setInviteMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [createdResult, setCreatedResult] = useState<InviteCreateResponse | null>(null);
  const [previewTab, setPreviewTab] = useState<'visual' | 'text' | 'guide'>('visual');
  const [copiedKey, setCopiedKey] = useState<string>('');

  useEffect(() => {
    if (initialEmail) {
      setAuthEmail(initialEmail);
      setAuthMode('login');
    }
  }, [initialEmail]);

  useEffect(() => {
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
        if (!cancelled) setAuthMsg({ ok: false, text: 'Einladungs-Dienst derzeit nicht erreichbar.' });
      })
      .finally(() => {
        if (!cancelled) setLoadingMe(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authToken, initialEmail]);

  useEffect(() => {
    if (!authToken || !currentUser || currentUser.role !== 'admin' || currentUser.mustChangePassword) {
      return;
    }
    let cancelled = false;
    inviteClient
      .listInvites(authToken)
      .then((res) => {
        if (cancelled) return;
        setInvites(res.invites);
        setSmtpConfigured(res.smtpConfigured);
      })
      .catch(() => {
        // Ignore transient fetch issues
      });
    return () => {
      cancelled = true;
    };
  }, [authToken, currentUser]);

  async function refreshInvites(token: string) {
    const res = await inviteClient.listInvites(token);
    setInvites(res.invites);
    setSmtpConfigured(res.smtpConfigured);
  }

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 2200);
    } catch {
      setInviteMsg({ ok: false, text: 'Kopieren war im Browser nicht möglich.' });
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
      setAuthMsg({ ok: true, text: 'Admin-Zugang eingerichtet. Du kannst jetzt Einladungen per E-Mail versenden.' });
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
    setInvites([]);
    setAuthMsg(null);
    if (prefillEmail) {
      setAuthEmail(prefillEmail);
      setAuthMode('login');
    }
  }

  async function handleCreateInvite(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!authToken) return;
    setInviteMsg(null);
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
      setInviteNote('');
      await refreshInvites(authToken);
      setInviteMsg({ ok: true, text: res.deliveryNote });
    } catch (err) {
      setInviteMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Einladung konnte nicht erstellt werden.',
      });
    } finally {
      setInviteBusy(false);
    }
  }

  async function handleResend(inv: EmailInviteRecord) {
    if (!authToken) return;
    setInviteMsg(null);
    setInviteBusy(true);
    try {
      const res = await inviteClient.resendInvite(authToken, inv.id, inviteHours);
      setCreatedResult(res);
      setPreviewTab('visual');
      await refreshInvites(authToken);
      setInviteMsg({ ok: true, text: `Neues Startpasswort für ${inv.email} erstellt. ${res.deliveryNote}` });
    } catch (err) {
      setInviteMsg({ ok: false, text: err instanceof Error ? err.message : 'Erneutes Senden fehlgeschlagen.' });
    } finally {
      setInviteBusy(false);
    }
  }

  async function handleRevoke(inv: EmailInviteRecord) {
    if (!authToken) return;
    setInviteMsg(null);
    try {
      await inviteClient.revokeInvite(authToken, inv.id);
      if (createdResult?.invitation.id === inv.id) {
        setCreatedResult(null);
      }
      await refreshInvites(authToken);
      setInviteMsg({ ok: true, text: `Einladung für ${inv.email} wurde widerrufen.` });
    } catch (err) {
      setInviteMsg({ ok: false, text: err instanceof Error ? err.message : 'Widerruf fehlgeschlagen.' });
    }
  }

  const safeMailtoHref =
    createdResult && createdResult.emailPreview.mailtoUrl.startsWith('mailto:')
      ? createdResult.emailPreview.mailtoUrl
      : '';
  const safeLoginHref = createdResult
    ? extractSafeHttpUrl(createdResult.emailPreview.loginUrl) ?? ''
    : '';

  return (
    <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
            <Mail className="w-4 h-4 text-[#DE6B9C]" />
            Zugang &amp; E-Mail-Einladungen (Invite-Only)
          </h2>
          <p className="text-xs text-[#A896A3] max-w-2xl">
            Neue Nutzer können sich ausschließlich über eine persönliche E-Mail-Einladung anmelden. Die E-Mail enthält ein einmaliges Startpasswort (Pflichtwechsel beim ersten Login), eine kurze deutsche Einführung sowie Anleitungen für Handy-App &amp; Desktop.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`text-[11px] font-medium px-2.5 py-1 rounded-md border ${
              smtpConfigured
                ? 'border-[#6EC494]/40 bg-[#6EC494]/12 text-[#8CE0B0]'
                : 'border-[#E4B45C]/40 bg-[#E4B45C]/12 text-[#F6DBA1]'
            }`}
          >
            {smtpConfigured ? 'SMTP-Versand aktiv' : 'Vorschau-Modus (kein SMTP)'}
          </span>
          {onOpenAdminTab && currentUser?.role === 'admin' && !currentUser.mustChangePassword && (
            <button
              type="button"
              onClick={onOpenAdminTab}
              className="h-8 px-2.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Verwaltung öffnen
            </button>
          )}
          {onOpenIntroSetup && (
            <button
              type="button"
              onClick={onOpenIntroSetup}
              className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#DE6B9C]" />
              Kurze Einführung testen
            </button>
          )}
        </div>
      </div>

      {loadingMe ? (
        <p className="text-xs text-[#A896A3]">Lade Einladungs-Status …</p>
      ) : !currentUser ? (
        <div className="rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#DE6B9C]" />
                {adminSetupAvailable && authMode === 'setup'
                  ? 'Admin-Zugang für Einladungen einmalig einrichten'
                  : 'Mit E-Mail-Einladung oder Admin-Konto anmelden'}
              </p>
              <p className="text-[11px] text-[#A896A3]">
                {adminSetupAvailable && authMode === 'setup'
                  ? 'Lege einmalig dein Admin-Konto fest, um E-Mail-Einladungen zu verwalten.'
                  : envPasscodeConfigured
                    ? 'Melde dich mit deiner Admin-E-Mail und dem konfigurierten Passcode oder mit einer Einladung an.'
                    : 'Keine öffentliche Registrierung — nutze deine E-Mail-Adresse und das erhaltene Startpasswort.'}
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
                  Admin einrichten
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
            <label
              className={`${adminSetupAvailable && authMode === 'setup' ? 'sm:col-span-4' : 'sm:col-span-5'} space-y-1 text-xs`}
            >
              <span className="text-[#CFC1CB]">E-Mail-Adresse</span>
              <input
                type="email"
                required
                autoComplete="email"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="name@beispiel.de"
                className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              />
            </label>
            <label
              className={`${adminSetupAvailable && authMode === 'setup' ? 'sm:col-span-3' : 'sm:col-span-4'} space-y-1 text-xs`}
            >
              <span className="text-[#CFC1CB]">
                {adminSetupAvailable && authMode === 'setup' ? 'Passwort (mind. 10)' : 'Passwort / Startpasswort'}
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
              className={`${adminSetupAvailable && authMode === 'setup' ? 'sm:col-span-2' : 'sm:col-span-3'} h-9 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3] inline-flex items-center justify-center gap-1.5 cursor-pointer`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              {authBusy
                ? 'Bitte warten …'
                : adminSetupAvailable && authMode === 'setup'
                  ? 'Einrichten'
                  : 'Anmelden'}
            </button>
          </form>

          {authMsg && (
            <p role="status" className={`text-xs ${authMsg.ok ? 'text-[#6EC494]' : 'text-[#F5B5B5]'}`}>
              {authMsg.text}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-[#CFC1CB]">
              <UserCheck className="w-4 h-4 text-[#6EC494]" />
              <span>
                Angemeldet als <strong className="text-[#F5EFF3]">{currentUser.displayName || currentUser.email}</strong>{' '}
                ({currentUser.email}) · {currentUser.role === 'admin' ? 'Admin' : 'Mitglied'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="h-8 px-2.5 rounded-lg border border-[#F5EFF3]/12 hover:border-[#E66A6A]/50 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Abmelden
            </button>
          </div>

          {currentUser.role === 'admin' ? (
            <>
              <form onSubmit={(e) => void handleCreateInvite(e)} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <label className="sm:col-span-4 space-y-1 text-xs">
                  <span className="text-[#CFC1CB]">E-Mail der eingeladenen Person *</span>
                  <input
                    type="email"
                    required
                    maxLength={160}
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="lisa@beispiel.de"
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                  />
                </label>
                <label className="sm:col-span-3 space-y-1 text-xs">
                  <span className="text-[#CFC1CB]">Vorname (für Begrüßung)</span>
                  <input
                    type="text"
                    maxLength={80}
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="z. B. Lisa"
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                  />
                </label>
                <label className="sm:col-span-2 space-y-1 text-xs">
                  <span className="text-[#CFC1CB]">Rolle</span>
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value === 'admin' ? 'admin' : 'member')}
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                  >
                    <option value="member">Mitglied</option>
                    <option value="admin">Admin</option>
                  </select>
                </label>
                <label className="sm:col-span-3 space-y-1 text-xs">
                  <span className="text-[#CFC1CB]">Gültigkeit Startpasswort</span>
                  <select
                    value={String(inviteHours)}
                    onChange={(e) => setInviteHours(Number(e.target.value) || 168)}
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                  >
                    <option value="24">24 Stunden</option>
                    <option value="72">3 Tage</option>
                    <option value="168">7 Tage (Standard)</option>
                    <option value="336">14 Tage</option>
                    <option value="720">30 Tage</option>
                  </select>
                </label>
                <label className="sm:col-span-9 space-y-1 text-xs">
                  <span className="text-[#CFC1CB]">Kurze persönliche Nachricht (optional)</span>
                  <input
                    type="text"
                    maxLength={400}
                    value={inviteNote}
                    onChange={(e) => setInviteNote(e.target.value)}
                    placeholder="z. B. Hier ist dein Zugang zu unserer gemeinsamen Einkaufsliste!"
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                  />
                </label>
                <button
                  type="submit"
                  disabled={inviteBusy}
                  className="sm:col-span-3 h-9 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  {inviteBusy ? 'Erstelle …' : smtpConfigured ? 'Einladung senden' : 'Einladung erstellen'}
                </button>
              </form>

              {inviteMsg && (
                <p role="status" className={`text-xs ${inviteMsg.ok ? 'text-[#6EC494]' : 'text-[#F5B5B5]'}`}>
                  {inviteMsg.text}
                </p>
              )}

              {createdResult && (
                <div className="rounded-xl bg-[#161119] border border-[#6EC494]/40 p-4 space-y-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-[#8CE0B0]">
                        Einladungs-E-Mail bereit für {createdResult.invitation.email}
                      </p>
                      <p className="text-[11px] text-[#A896A3]">
                        Das Startpasswort wird nur jetzt einmalig angezeigt und serverseitig nur als Hash gespeichert.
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
                        <span className="block text-[10px] text-[#A896A3]">Persönlicher Anmelde-Link</span>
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
                          { id: 'guide', label: 'Enthaltene Anleitungen' },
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
                        {copiedKey === 'text' ? 'Text kopiert' : 'Text kopieren'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyText('html', createdResult.emailPreview.html)}
                        className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-[11px] text-[#F5EFF3] inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedKey === 'html' ? <Check className="w-3.5 h-3.5 text-[#6EC494]" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedKey === 'html' ? 'HTML kopiert' : 'HTML kopieren'}
                      </button>
                      {safeMailtoHref && (
                        <a
                          href={safeMailtoHref}
                          className="h-8 px-2.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-[11px] font-medium text-[#F5EFF3] inline-flex items-center gap-1"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          In Mail-App öffnen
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
                          Handy-Installation (in der E-Mail enthalten)
                        </p>
                        <p className="text-[#CFC1CB]">
                          <strong>iPhone (Safari):</strong> Link öffnen → Teilen-Symbol → „Zum Home-Bildschirm“ → „Hinzufügen“.
                        </p>
                        <p className="text-[#CFC1CB]">
                          <strong>Android (Chrome):</strong> Link öffnen → Menü (⋮) → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.
                        </p>
                      </div>
                      <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3.5 space-y-2">
                        <p className="font-semibold text-[#90C2F0] inline-flex items-center gap-1.5">
                          <Laptop className="w-4 h-4" />
                          Desktop-Zugriff (in der E-Mail enthalten)
                        </p>
                        <p className="text-[#CFC1CB]">
                          Link im Browser (Chrome, Edge, Firefox oder Safari) öffnen, mit E-Mail &amp; Startpasswort anmelden und optional als Lesezeichen oder Desktop-App speichern.
                        </p>
                        {safeLoginHref && (
                          <p className="text-[11px] font-mono text-[#A896A3] break-all">{safeLoginHref}</p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {invites.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-[#F5EFF3]/[0.08]">
                  <h3 className="text-xs font-semibold text-[#CFC1CB]">
                    Versendete &amp; offene Einladungen ({invites.length})
                  </h3>
                  <ul className="divide-y divide-[#F5EFF3]/[0.07] text-xs">
                    {invites.map((inv) => {
                      const statusMap = {
                        pending: { label: 'Startpasswort offen', color: 'text-[#E4B45C]' },
                        active: { label: 'Aktiv', color: 'text-[#6EC494]' },
                        expired: { label: 'Abgelaufen', color: 'text-[#E66A6A]' },
                        revoked: { label: 'Widerrufen', color: 'text-[#A896A3]' },
                      } as const;
                      const st = statusMap[inv.status];
                      return (
                        <li key={inv.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-[#F5EFF3]">{inv.email}</span>
                              {inv.displayName && <span className="text-[#CFC1CB]">({inv.displayName})</span>}
                              <span className={`font-medium ${st.color}`}>· {st.label}</span>
                              <span className="text-[11px] text-[#A896A3]">
                                · {inv.emailSent ? 'SMTP' : 'Vorschau'}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#A896A3] tabular-nums">
                              Rolle: {inv.role === 'admin' ? 'Admin' : 'Mitglied'} · gültig bis{' '}
                              {formatShortGermanDate(inv.expiresAt)}
                              {inv.acceptedAt ? ` · eingerichtet am ${formatShortGermanDate(inv.acceptedAt)}` : ''}
                            </p>
                          </div>
                          {inv.status !== 'revoked' && (
                            <div className="flex items-center gap-1.5">
                              {inv.status !== 'active' && (
                                <button
                                  type="button"
                                  disabled={inviteBusy}
                                  onClick={() => void handleResend(inv)}
                                  className="h-8 px-2.5 rounded-lg border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <RefreshCw className="w-3 h-3" />
                                  Neu senden
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleRevoke(inv)}
                                className="h-8 px-2.5 rounded-lg border border-[#F5EFF3]/12 hover:border-[#E66A6A]/50 text-[#CFC1CB] hover:text-[#F5B5B5] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                Widerrufen
                              </button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </>
          ) : (
            <p className="text-xs text-[#CFC1CB]">
              Dein Konto ist aktiv. Einladungen können nur von Administratoren erstellt und verwaltet werden.
            </p>
          )}
        </div>
      )}
    </section>
  );
};
