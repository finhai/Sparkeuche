import React, { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { ApiError, api, type AuthUser } from '../lib/api';

interface AuthScreenProps {
  needsSetup: boolean;
  onAuthenticated: (user: AuthUser) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ needsSetup, onAuthenticated }) => {
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    const cleanUser = username.trim().toLowerCase();
    if (!cleanUser || !password) {
      setError('Bitte Benutzername und Passwort eingeben.');
      return;
    }
    if (needsSetup) {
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
        : await api.login(cleanUser, password);
      const params = new URLSearchParams(window.location.search);
      params.delete('auth');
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
            {needsSetup ? <ShieldCheck className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            <span>{needsSetup ? 'Ersteinrichtung' : 'Lokale Anmeldung'}</span>
          </div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-[#F5EFF3]">
            SparKüche
          </h1>
          <p className="text-xs text-[#CFC1CB] leading-relaxed">
            {needsSetup
              ? 'Lege das erste Administrator-Konto für diesen Server an. Vorhandene lokale Daten werden sicher diesem Konto zugeordnet.'
              : 'Melde dich mit deinem Haushaltskonto an. Deine Sitzung bleibt auf diesem Gerät gespeichert.'}
          </p>
        </div>

        <form
          method="post"
          action={needsSetup ? '/api/auth/setup' : '/api/auth/login'}
          onSubmit={handleSubmit}
          className="space-y-4"
        >
          {needsSetup && (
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
              Passwort{needsSetup ? ' (mind. 10 Zeichen)' : ''}
            </label>
            <input
              id="auth-password"
              name="password"
              type="password"
              required
              minLength={needsSetup ? 10 : 1}
              autoComplete={needsSetup ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full h-11 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
            />
          </div>

          {needsSetup && (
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
                : 'Anmeldung läuft …'
              : needsSetup
                ? 'Admin-Konto anlegen'
                : 'Anmelden'}
          </button>
        </form>

        <p className="text-[11px] text-[#A896A3] text-center">
          100 % lokal im Heimnetz · HTTPS-Cookie-Sitzung
        </p>
      </div>
    </div>
  );
};
