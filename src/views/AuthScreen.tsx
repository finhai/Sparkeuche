import React, { useEffect, useState } from 'react';
import { KeyRound, Lock, ShieldCheck, Ticket } from 'lucide-react';
import { ApiError, api, type AuthUser, type InvitationInfo, type ResetTokenInfo } from '../lib/api';

interface AuthScreenProps {
  needsSetup: boolean;
  initialInviteToken?: string;
  initialInviteEmail?: string;
  initialResetToken?: string;
  onResetComplete?: () => void;
  onAuthenticated: (user: AuthUser) => void;
}

function extractQueryParamToken(raw: string, key: 'invite' | 'reset'): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.includes(`${key}=`)) {
    try {
      const parsed = new URL(
        trimmed.startsWith('http') ? trimmed : `https://local.test/?${trimmed.replace(/^\?/, '')}`
      );
      const tok = parsed.searchParams.get(key);
      if (tok) return tok.trim();
    } catch {
      const re = new RegExp(`[?&]${key}=([^&#]+)`);
      const match = trimmed.match(re);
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
  initialInviteEmail = '',
  initialResetToken = '',
  onResetComplete,
  onAuthenticated,
}) => {
  const cleanInitialToken = extractQueryParamToken(initialInviteToken, 'invite');
  const cleanInitialReset = extractQueryParamToken(initialResetToken, 'reset');

  const [mode, setMode] = useState<'login' | 'invite' | 'reset'>(() => {
    if (!needsSetup && cleanInitialReset) return 'reset';
    if (!needsSetup && cleanInitialToken) return 'invite';
    return 'login';
  });

  const [inviteInput, setInviteInput] = useState<string>(cleanInitialToken);
  const [inviteInfo, setInviteInfo] = useState<InvitationInfo | null>(null);
  const [inviteChecking, setInviteChecking] = useState(false);
  const [inviteCheckError, setInviteCheckError] = useState('');

  const [resetInput, setResetInput] = useState<string>(cleanInitialReset);
  const [resetInfo, setResetInfo] = useState<ResetTokenInfo | null>(null);
  const [resetChecking, setResetChecking] = useState(false);
  const [resetCheckError, setResetCheckError] = useState('');
  const [notice, setNotice] = useState('');

  const [mfaChallenge, setMfaChallenge] = useState<{ mfaToken: string; username: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState(
    !needsSetup && !cleanInitialToken && !cleanInitialReset ? initialInviteEmail.trim().toLowerCase() : ''
  );
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const inviteMode = !needsSetup && mode === 'invite';
  const resetMode = !needsSetup && mode === 'reset';
  const activeInviteToken = extractQueryParamToken(inviteInput, 'invite');
  const activeResetToken = extractQueryParamToken(resetInput, 'reset');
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

  useEffect(() => {
    if (needsSetup || !resetMode) return;
    if (activeResetToken.length < 16) {
      setResetInfo(null);
      setResetCheckError('');
      return;
    }
    let cancelled = false;
    setResetChecking(true);
    setResetCheckError('');
    const timer = window.setTimeout(() => {
      api
        .checkResetToken(activeResetToken)
        .then((info) => {
          if (!cancelled) {
            setResetInfo(info);
            setResetCheckError('');
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setResetInfo(null);
            setResetCheckError(
              err instanceof ApiError ? err.message : 'Reset-Link ungültig, abgelaufen oder bereits eingelöst.'
            );
          }
        })
        .finally(() => {
          if (!cancelled) setResetChecking(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [needsSetup, resetMode, activeResetToken]);

  function finishUrlAfterAuth() {
    const params = new URLSearchParams(window.location.search);
    params.delete('auth');
    params.delete('invite');
    params.delete('invite_email');
    params.delete('reset');
    if (!params.get('tab')) params.set('tab', 'vorrat');
    window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
  }

  async function handleVerifyMfaSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!mfaChallenge) return;
    setError('');
    const code = totpCode.trim();
    if (!code) {
      setError('Bitte den 6-stelligen Code oder einen Wiederherstellungscode eingeben.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.verifyTotpLogin(mfaChallenge.mfaToken, code);
      finishUrlAfterAuth();
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Bestätigung fehlgeschlagen.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setNotice('');

    if (resetMode) {
      if (activeResetToken.length < 16) {
        setError('Bitte einen gültigen Reset-Link oder Reset-Code eingeben.');
        return;
      }
      if (password.length < 10) {
        setError('Das neue Passwort muss mindestens 10 Zeichen lang sein.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Die beiden Passwörter stimmen nicht überein.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await api.redeemResetToken(activeResetToken, password);
        const params = new URLSearchParams(window.location.search);
        params.delete('reset');
        const nextQuery = params.toString();
        window.history.replaceState(
          null,
          '',
          nextQuery ? `${window.location.pathname}?${nextQuery}` : window.location.pathname
        );
        onResetComplete?.();
        setMode('login');
        setUsername(res.username);
        setPassword('');
        setConfirmPassword('');
        setResetInput('');
        setResetInfo(null);
        setNotice(`Passwort für @${res.username} wurde neu gesetzt. Bitte jetzt anmelden.`);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Zurücksetzen fehlgeschlagen.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const cleanUser = username.trim().toLowerCase();
    if (!cleanUser || !password) {
      setError(
        isRegisteringAccount
          ? 'Bitte Benutzername und Passwort eingeben.'
          : 'Bitte Benutzername oder E-Mail und Passwort eingeben.'
      );
      return;
    }
    if (inviteMode) {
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
      if (needsSetup) {
        const res = await api.setup(cleanUser, password, displayName.trim());
        finishUrlAfterAuth();
        onAuthenticated(res.user);
      } else if (inviteMode) {
        const res = await api.acceptInvite({
          inviteToken: activeInviteToken,
          username: cleanUser,
          password,
          displayName: displayName.trim(),
        });
        finishUrlAfterAuth();
        onAuthenticated(res.user);
      } else {
        const res = await api.login(cleanUser, password);
        if (res.requiresTotp && res.mfaToken) {
          setMfaChallenge({
            mfaToken: res.mfaToken,
            username: res.username || cleanUser,
          });
          setTotpCode('');
          return;
        }
        if (!res.user) {
          throw new Error('Unerwartete Antwort vom Server.');
        }
        finishUrlAfterAuth();
        onAuthenticated(res.user);
      }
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
            ) : mfaChallenge ? (
              <ShieldCheck className="w-4 h-4" />
            ) : resetMode ? (
              <KeyRound className="w-4 h-4" />
            ) : inviteMode ? (
              <Ticket className="w-4 h-4" />
            ) : (
              <Lock className="w-4 h-4" />
            )}
            <span>
              {needsSetup
                ? 'Ersteinrichtung'
                : mfaChallenge
                  ? 'Zwei-Faktor-Bestätigung'
                  : resetMode
                    ? 'Passwort zurücksetzen'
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
              : mfaChallenge
                ? `Gib den 6-stelligen Code aus deiner Authenticator-App oder einen Wiederherstellungscode für @${mfaChallenge.username} ein.`
                : resetMode
                  ? 'Vergib mit dem persönlichen Reset-Link vom Server-Admin ein neues Passwort.'
                  : inviteMode
                    ? 'Erstelle dein persönliches Konto mit dem erhaltenen Einladungslink oder Einladungscode.'
                    : 'Melde dich mit deinem Konto an. Neue Zugänge sind ausschließlich per persönlicher Einladung möglich.'}
          </p>
        </div>

        {notice && (
          <p
            role="status"
            className="rounded-lg bg-[#6EC494]/12 border border-[#6EC494]/35 px-3 py-2 text-xs text-[#8CE0B0]"
          >
            {notice}
          </p>
        )}

        {mfaChallenge ? (
          <form onSubmit={handleVerifyMfaSubmit} className="space-y-4">
            <div>
              <label htmlFor="auth-totp-code" className="block text-xs text-[#CFC1CB] mb-1">
                6-stelliger Authenticator-Code oder Wiederherstellungscode
              </label>
              <input
                id="auth-totp-code"
                name="totp_code"
                type="text"
                required
                autoFocus
                autoComplete="one-time-code"
                spellCheck={false}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="123456 oder ABCD-EFGH"
                className="w-full h-11 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm font-mono tracking-wider text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
              />
            </div>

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
              {submitting ? 'Prüfe Code …' : 'Anmeldung bestätigen'}
            </button>

            <button
              type="button"
              onClick={() => {
                setMfaChallenge(null);
                setTotpCode('');
                setError('');
              }}
              className="w-full text-xs text-[#A896A3] hover:text-[#F5EFF3] underline underline-offset-4 cursor-pointer"
            >
              Anderes Konto verwenden
            </button>
          </form>
        ) : (
          <form
            method="post"
            action={
              needsSetup
                ? '/api/auth/setup'
                : resetMode
                  ? '/api/auth/reset-password'
                  : inviteMode
                    ? '/api/auth/accept-invite'
                    : '/api/auth/login'
            }
            onSubmit={handleSubmit}
            className="space-y-4"
          >
            {inviteMode && (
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
                {inviteChecking && <p className="text-[11px] text-[#A896A3]">Prüfe Einladung …</p>}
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

            {resetMode && (
              <div className="space-y-1.5">
                <label htmlFor="auth-reset-token" className="block text-xs text-[#CFC1CB]">
                  Reset-Link oder -Code
                </label>
                <input
                  id="auth-reset-token"
                  name="resetToken"
                  type="text"
                  required
                  autoComplete="off"
                  spellCheck={false}
                  value={resetInput}
                  onChange={(e) => setResetInput(e.target.value)}
                  placeholder="Reset-Link oder Token einfügen"
                  className="w-full h-11 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-xs font-mono text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
                />
                {resetChecking && <p className="text-[11px] text-[#A896A3]">Prüfe Reset-Link …</p>}
                {!resetChecking && resetInfo && (
                  <p className="rounded-lg bg-[#6EC494]/12 border border-[#6EC494]/35 px-2.5 py-1.5 text-[11px] text-[#8CE0B0]">
                    Gültig für {resetInfo.displayName || resetInfo.username} (@{resetInfo.username})
                  </p>
                )}
                {!resetChecking && resetCheckError && (
                  <p className="text-[11px] text-[#F5B5B5]">{resetCheckError}</p>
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

            {!resetMode && (
              <div>
                <label htmlFor="auth-username" className="block text-xs text-[#CFC1CB] mb-1">
                  {isRegisteringAccount ? 'Benutzername' : 'Benutzername oder E-Mail'}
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
                  placeholder={isRegisteringAccount ? 'z. B. faule' : 'z. B. name@beispiel.de oder faule'}
                  className="w-full h-11 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-password" className="block text-xs text-[#CFC1CB] mb-1">
                {resetMode ? 'Neues Passwort (mind. 10 Zeichen)' : `Passwort${isRegisteringAccount ? ' (mind. 10 Zeichen)' : ''}`}
              </label>
              <input
                id="auth-password"
                name="password"
                type="password"
                required
                minLength={isRegisteringAccount || resetMode ? 10 : 1}
                autoComplete={isRegisteringAccount || resetMode ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-11 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
              />
            </div>

            {(isRegisteringAccount || resetMode) && (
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
                  : resetMode
                    ? 'Speichere Passwort …'
                    : inviteMode
                      ? 'Einladung wird eingelöst …'
                      : 'Anmeldung läuft …'
                : needsSetup
                  ? 'Admin-Konto anlegen'
                  : resetMode
                    ? 'Neues Passwort speichern'
                    : inviteMode
                      ? 'Konto per Einladung erstellen'
                      : 'Anmelden'}
            </button>
          </form>
        )}

        {!needsSetup && !mfaChallenge && (
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-center">
            {mode !== 'login' && (
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setNotice('');
                  setMode('login');
                }}
                className="text-xs text-[#E488B2] hover:text-[#F5EFF3] underline underline-offset-4 cursor-pointer"
              >
                Zurück zur Anmeldung
              </button>
            )}
            {mode !== 'invite' && (
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setNotice('');
                  setMode('invite');
                }}
                className="text-xs text-[#E488B2] hover:text-[#F5EFF3] underline underline-offset-4 cursor-pointer"
              >
                Mit Einladungscode beitreten
              </button>
            )}
            {mode !== 'reset' && (
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setNotice('');
                  setMode('reset');
                }}
                className="text-xs text-[#A896A3] hover:text-[#F5EFF3] underline underline-offset-4 cursor-pointer"
              >
                Passwort-Reset einlösen
              </button>
            )}
          </div>
        )}

        <p className="text-[11px] text-[#A896A3] text-center">
          Nur auf Einladung · Keine öffentliche Registrierung
        </p>
      </div>
    </div>
  );
};
