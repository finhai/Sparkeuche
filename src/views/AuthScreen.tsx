import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck, Ticket } from 'lucide-react';
import { ApiError, api, type AuthUser, type InvitationInfo } from '../lib/api';

interface AuthScreenProps {
  needsSetup: boolean;
  initialInviteToken?: string;
  onAuthenticated: (user: AuthUser) => void;
}

function extractInviteToken(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.includes('invite=')) {
    try {
      const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://local.test/?${trimmed.replace(/^\?/, '')}`);
      const tok = parsed.searchParams.get('invite');
      if (tok) return tok.trim();
    } catch {
      const match = trimmed.match(/[?&]invite=([^&#]+)/);
      if (match?.[1]) {
        try {
          return decodeURIComponent(match[1]).trim();
        } catch {
          return match[1].trim();
        }
      }
    }
  }
  return trimmed;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  needsSetup,
  initialInviteToken = '',
  onAuthenticated,
}) => {
  const cleanInitialToken = extractInviteToken(initialInviteToken);
  const [inviteMode, setInviteMode] = useState<boolean>(() => !needsSetup && Boolean(cleanInitialToken));
  const [inviteInput, setInviteInput] = useState<string>(cleanInitialToken);
  const [inviteInfo, setInviteInfo] = useState<InvitationInfo | null>(null);
  const [inviteChecking, setInviteChecking] = useState(false);
  const [inviteCheckError, setInviteCheckError] = useState('');

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const activeInviteToken = extractInviteToken(inviteInput);
  const isRegisteringAccount = needsSetup || inviteMode;

  useEffect(() => {
    if (needsSetup || !inviteMode) return;
    if (activeInviteToken.length < 16) {
      setInviteInfo(null);
      setInviteCheckError('');
      return;
    }
    let cancelled = false;
    setInviteChecking(true);
    setInviteCheckError('');
    const timer = window.setTimeout(() => {
      api
        .checkInvite(activeInviteToken)
        .then((info) => {
          if (!cancelled) {
            setInviteInfo(info);
            setInviteCheckError('');
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setInviteInfo(null);
            setInviteCheckError(
              err instanceof ApiError ? err.message : 'Einladung ungültig oder abgelaufen.'
            );
          }
        })
        .finally(() => {
          if (!cancelled) setInviteChecking(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [needsSetup, inviteMode, activeInviteToken]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    const cleanUser = username.trim().toLowerCase();
    if (!cleanUser || !password) {
      setError('Bitte Benutzername und Passwort eingeben.');
      return;
    }
    if (inviteMode && !needsSetup) {
      if (activeInviteToken.length < 16) {
        setError('Bitte einen gültigen Einladungscode oder Einladungslink eingeben.');
        return;
      }
    }
    if (isRegisteringAccount) {
      if (password.length < 10) {
        setError('Das Passwort muss mindestens 10 Zeichen lang sein.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Die beiden Passwörter stimmen nicht überein.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = needsSetup
        ? await api.setup(cleanUser, password, displayName.trim())
        : inviteMode
          ? await api.acceptInvite({
              inviteToken: activeInviteToken,
              username: cleanUser,
              password,
              displayName: displayName.trim(),
            })
          : await api.login(cleanUser, password);
      const params = new URLSearchParams(window.location.search);
      params.delete('auth');
      params.delete('invite');
      if (!params.get('tab')) params.set('tab', 'vorrat');
      window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
      onAuthenticated(res.user);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Verbindung zum SparKüche-Server fehlgeschlagen.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#120F14] text-[#F5EFF3] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm rounded-2xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 sm:p-7 space-y-6">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-xs text-[#E488B2] font-medium">
            {needsSetup ? (
              <ShieldCheck className="w-4 h-4" />
            ) : inviteMode ? (
              <Ticket className="w-4 h-4" />
            ) : (
              <Lock className="w-4 h-4" />
            )}
            <span>
              {needsSetup
                ? 'Ersteinrichtung'
                : inviteMode
                  ? 'Einladung einlösen'
                  : 'Anmeldung (Nur auf Einladung)'}
            </span>
          </div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-[#F5EFF3]">
            SparKüche
          </h1>
          <p className="text-xs text-[#CFC1CB] leading-relaxed">
            {needsSetup
              ? 'Lege das erste Administrator-Konto für diesen Server an. Vorhandene lokale Daten werden sicher diesem Konto zugeordnet.'
              : inviteMode
                ? 'Erstelle dein persönliches Konto mit dem erhaltenen Einladungslink oder Einladungscode.'
                : 'Melde dich mit deinem Konto an. Neue Zugänge sind ausschließlich per persönlicher Einladung möglich.'}
          </p>
        </div>

        <form
          method="post"
          action={needsSetup ? '/api/auth/setup' : inviteMode ? '/api/auth/accept-invite' : '/api/auth/login'}
          onSubmit={handleSubmit}
          className="space-y-4"
        >
          {inviteMode && !needsSetup && (
            <div className="space-y-1.5">
              <label htmlFor="auth-invite-token" className="block text-xs text-[#CFC1CB]">
                Einladungslink oder -code
              </label>
              <input
                id="auth-invite-token"
                name="inviteToken"
                type="text"
                required
                autoComplete="off"
                spellCheck={false}
                value={inviteInput}
                onChange={(e) => setInviteInput(e.target.value)}
                placeholder="Einladungslink oder Code einfügen"
                className="w-full h-11 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-xs font-mono text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
              />
              {inviteChecking && (
                <p className="text-[11px] text-[#A896A3]">Prüfe Einladung …</p>
              )}
              {!inviteChecking && inviteInfo && (
                <p className="rounded-lg bg-[#6EC494]/12 border border-[#6EC494]/35 px-2.5 py-1.5 text-[11px] text-[#8CE0B0]">
                  Gültige Einladung
                  {inviteInfo.invitedLabel ? ` für „${inviteInfo.invitedLabel}“` : ''} · Rolle:{' '}
                  {inviteInfo.role === 'admin' ? 'Admin' : 'Mitglied'}
                </p>
              )}
              {!inviteChecking && inviteCheckError && (
                <p className="text-[11px] text-[#F5B5B5]">{inviteCheckError}</p>
              )}
            </div>
          )}

          {isRegisteringAccount && (
            <div>
              <label htmlFor="auth-display-name" className="block text-xs text-[#CFC1CB] mb-1">
                Anzeigename (optional)
              </label>
              <input
                id="auth-display-name"
                name="name"
                type="text"
                autoComplete="name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="z. B. Max"
                className="w-full h-11 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-username" className="block text-xs text-[#CFC1CB] mb-1">
              Benutzername
            </label>
            <input
              id="auth-username"
              name="username"
              type="text"
              required
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="z. B. faule"
              className="w-full h-11 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs text-[#CFC1CB] mb-1">
              Passwort{isRegisteringAccount ? ' (mind. 10 Zeichen)' : ''}
            </label>
            <input
              id="auth-password"
              name="password"
              type="password"
              required
              minLength={isRegisteringAccount ? 10 : 1}
              autoComplete={isRegisteringAccount ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full h-11 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
            />
          </div>

          {isRegisteringAccount && (
            <div>
              <label htmlFor="auth-password-confirm" className="block text-xs text-[#CFC1CB] mb-1">
                Passwort wiederholen
              </label>
              <input
                id="auth-password-confirm"
                name="confirm_password"
                type="password"
                required
                minLength={10}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full h-11 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
              />
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-lg bg-[#E66A6A]/15 border border-[#E66A6A]/40 px-3 py-2 text-xs text-[#F5B5B5]"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-sm font-semibold text-[#F5EFF3] transition-colors cursor-pointer"
          >
            {submitting
              ? needsSetup
                ? 'Konto wird angelegt …'
                : inviteMode
                  ? 'Einladung wird eingelöst …'
                  : 'Anmeldung läuft …'
              : needsSetup
                ? 'Admin-Konto anlegen'
                : inviteMode
                  ? 'Konto per Einladung erstellen'
                  : 'Anmelden'}
          </button>
        </form>

        {!needsSetup && (
          <div className="text-center">
            <button
              type="button"
              onClick={() => {
                setError('');
                setInviteMode((v) => !v);
              }}
              className="text-xs text-[#E488B2] hover:text-[#F5EFF3] underline underline-offset-4 cursor-pointer"
            >
              {inviteMode ? 'Zurück zur Anmeldung' : 'Mit Einladungscode beitreten'}
            </button>
          </div>
        )}

        <p className="text-[11px] text-[#A896A3] text-center">
          Nur auf Einladung · Keine öffentliche Registrierung
        </p>
      </div>
    </div>
  );
};
