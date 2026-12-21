import React, { useState } from 'react';
import { Check, KeyRound, Lock, LogOut, ShieldCheck, User } from 'lucide-react';

interface ForcePasswordChangeModalProps {
  open: boolean;
  userEmail: string;
  userDisplayName?: string;
  /** When true (fresh email invite), the user picks their own private username and optional display name. */
  requireUsernameSetup?: boolean;
  busy?: boolean;
  error?: string;
  onSubmit: (
    currentPassword: string,
    newPassword: string,
    profile?: { newUsername?: string; displayName?: string }
  ) => Promise<void>;
  onLogout: () => void;
}

const USERNAME_RE = /^[a-z0-9._-]{2,32}$/;

export const ForcePasswordChangeModal: React.FC<ForcePasswordChangeModalProps> = ({
  open,
  userEmail,
  userDisplayName,
  requireUsernameSetup = false,
  busy = false,
  error = '',
  onSubmit,
  onLogout,
}) => {
  const [newUsername, setNewUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localError, setLocalError] = useState('');

  if (!open) return null;

  const cleanUsername = newUsername.trim().toLowerCase();
  const hasValidUsername = !requireUsernameSetup || USERNAME_RE.test(cleanUsername);
  const hasMinLen = newPassword.length >= 10;
  const differsFromStart = newPassword.length > 0 && newPassword !== currentPassword;
  const matchesConfirm = newPassword.length > 0 && newPassword === confirmPassword;
  const hasMix = /[A-ZÄÖÜ]/.test(newPassword) && /[a-zäöüß]/.test(newPassword) && /\d/.test(newPassword);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLocalError('');
    if (requireUsernameSetup && !USERNAME_RE.test(cleanUsername)) {
      setLocalError(
        'Bitte wähle einen gültigen Benutzernamen (2–32 Zeichen: Kleinbuchstaben, Zahlen, Punkt, Unterstrich oder Bindestrich).'
      );
      return;
    }
    if (!currentPassword) {
      setLocalError('Bitte gib das Einmal-Startpasswort aus deiner Einladungs-E-Mail ein.');
      return;
    }
    if (!hasMinLen) {
      setLocalError('Dein neues Passwort muss mindestens 10 Zeichen lang sein.');
      return;
    }
    if (!differsFromStart) {
      setLocalError('Bitte wähle ein anderes Passwort als dein Startpasswort.');
      return;
    }
    if (!matchesConfirm) {
      setLocalError('Die beiden neuen Passwörter stimmen nicht überein.');
      return;
    }
    await onSubmit(
      currentPassword,
      newPassword,
      requireUsernameSetup
        ? { newUsername: cleanUsername, displayName: displayName.trim() }
        : undefined
    );
  }

  const displayedError = localError || error;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="force-pw-title"
      className="fixed inset-0 z-[70] bg-[#120F14]/95 flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#1D1620] border border-[#C94B82]/45 shadow-2xl overflow-hidden my-auto">
        <div className="px-6 py-5 bg-[#6D214F]/35 border-b border-[#F5EFF3]/10 space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E488B2]">
            <ShieldCheck className="w-4 h-4" />
            Erstanmeldung · Schritt 1 von 2
          </div>
          <h2 id="force-pw-title" className="font-serif text-2xl font-medium text-[#F5EFF3]">
            {requireUsernameSetup ? 'Dein privates Konto einrichten' : 'Eigenes Passwort festlegen'}
          </h2>
          <p className="text-xs text-[#CFC1CB] leading-relaxed">
            {requireUsernameSetup
              ? 'Willkommen bei SparKüche! Wähle deinen eigenen Benutzernamen (optional deinen Anzeigenamen) und ersetze dein Startpasswort. Diese Angaben bleiben privat — auch die Verwaltung sieht sie nicht.'
              : `Willkommen${userDisplayName ? ` ${userDisplayName}` : ''}! Du hast dich mit deinem einmaligen Startpasswort angemeldet${userEmail ? ` (${userEmail})` : ''}. Bitte ersetze es jetzt durch dein eigenes Passwort.`}
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-4">
          {requireUsernameSetup && (
            <div className="space-y-3 rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-3.5">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#E488B2]">
                <Lock className="w-3.5 h-3.5" />
                Nur für dich sichtbar (privat)
              </div>
              <label className="block space-y-1 text-xs">
                <span className="text-[#CFC1CB]">Wunsch-Benutzername *</span>
                <div className="relative">
                  <User className="w-4 h-4 text-[#A896A3] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={32}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoComplete="username"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="z. B. kochtiger"
                    className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 pl-9 pr-3 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
                  />
                </div>
                <span className="block text-[11px] text-[#A896A3]">
                  2–32 Zeichen: Kleinbuchstaben, Zahlen, Punkt, _ oder -
                </span>
              </label>

              <label className="block space-y-1 text-xs">
                <span className="text-[#CFC1CB]">Anzeigename (optional, frei wählbar)</span>
                <input
                  type="text"
                  maxLength={60}
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Nur für deine eigene Begrüßung"
                  className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
                />
              </label>
            </div>
          )}

          <label className="block space-y-1 text-xs">
            <span className="text-[#CFC1CB]">Startpasswort aus der E-Mail</span>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="z. B. SK-..."
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="text-[#CFC1CB]">Neues persönliches Passwort</span>
            <input
              type="password"
              required
              minLength={10}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Mindestens 10 Zeichen"
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="text-[#CFC1CB]">Neues Passwort wiederholen</span>
            <input
              type="password"
              required
              minLength={10}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Zur Sicherheit erneut eingeben"
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
            />
          </label>

          <ul className="rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-3 space-y-1.5 text-[11px]">
            {requireUsernameSetup && (
              <li className={`flex items-center gap-2 ${hasValidUsername ? 'text-[#6EC494]' : 'text-[#A896A3]'}`}>
                <Check className={`w-3.5 h-3.5 shrink-0 ${hasValidUsername ? 'opacity-100' : 'opacity-30'}`} />
                Eigener Benutzername gewählt
              </li>
            )}
            <li className={`flex items-center gap-2 ${hasMinLen ? 'text-[#6EC494]' : 'text-[#A896A3]'}`}>
              <Check className={`w-3.5 h-3.5 shrink-0 ${hasMinLen ? 'opacity-100' : 'opacity-30'}`} />
              Mindestens 10 Zeichen
            </li>
            <li className={`flex items-center gap-2 ${differsFromStart ? 'text-[#6EC494]' : 'text-[#A896A3]'}`}>
              <Check className={`w-3.5 h-3.5 shrink-0 ${differsFromStart ? 'opacity-100' : 'opacity-30'}`} />
              Anders als das Startpasswort
            </li>
            <li className={`flex items-center gap-2 ${matchesConfirm ? 'text-[#6EC494]' : 'text-[#A896A3]'}`}>
              <Check className={`w-3.5 h-3.5 shrink-0 ${matchesConfirm ? 'opacity-100' : 'opacity-30'}`} />
              Wiederholung stimmt überein
            </li>
            <li className={`flex items-center gap-2 ${hasMix ? 'text-[#6EC494]' : 'text-[#A896A3]'}`}>
              <Check className={`w-3.5 h-3.5 shrink-0 ${hasMix ? 'opacity-100' : 'opacity-30'}`} />
              Empfohlen: Groß-/Kleinbuchstaben &amp; Zahl
            </li>
          </ul>

          {displayedError && (
            <p
              role="alert"
              className="rounded-lg bg-[#E66A6A]/15 border border-[#E66A6A]/40 px-3 py-2 text-xs text-[#F5B5B5]"
            >
              {displayedError}
            </p>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="submit"
              disabled={busy}
              className="flex-1 h-11 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-sm font-semibold text-[#F5EFF3] inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              {busy ? 'Speichere …' : 'Speichern & starten'}
            </button>
            <button
              type="button"
              onClick={onLogout}
              disabled={busy}
              className="h-11 px-3.5 rounded-lg border border-[#F5EFF3]/14 bg-[#18121B] hover:border-[#E66A6A]/50 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Abmelden
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
