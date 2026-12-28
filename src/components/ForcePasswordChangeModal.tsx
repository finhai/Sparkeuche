import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  ShieldCheck,
  User,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  AVATAR_COLOR_OPTIONS,
  isValidUsername,
  normalizeAvatarColor,
  type ProfileAvatarColor,
} from '../lib/profileAvatar';
import { ProfileAvatar } from './ProfileAvatar';

interface ForcePasswordChangeModalProps {
  open: boolean;
  userEmail: string;
  /** When true (fresh email invite), the user picks their own private username and avatar color. */
  requireUsernameSetup?: boolean;
  /** When true, skips re-typing the one-time start password because the user just authenticated with it. */
  skipCurrentPassword?: boolean;
  initialAvatarColor?: string;
  busy?: boolean;
  error?: string;
  onSubmit: (
    currentPassword: string,
    newPassword: string,
    profile?: { newUsername?: string; avatarColor?: string }
  ) => Promise<void>;
  onLogout: () => void;
}

export const ForcePasswordChangeModal: React.FC<ForcePasswordChangeModalProps> = ({
  open,
  userEmail,
  requireUsernameSetup = false,
  skipCurrentPassword = false,
  initialAvatarColor = 'rose',
  busy = false,
  error = '',
  onSubmit,
  onLogout,
}) => {
  const [newUsername, setNewUsername] = useState('');
  const [avatarColor, setAvatarColor] = useState<ProfileAvatarColor>(() =>
    normalizeAvatarColor(initialAvatarColor)
  );
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState('');

  const [availability, setAvailability] = useState<{
    state: 'idle' | 'checking' | 'available' | 'taken';
    reason: string;
  }>({ state: 'idle', reason: '' });

  const cleanUsername = newUsername.trim().toLowerCase();
  const hasValidFormat = !requireUsernameSetup || isValidUsername(cleanUsername);

  useEffect(() => {
    if (!open || !requireUsernameSetup) return;
    if (!cleanUsername || !isValidUsername(cleanUsername)) {
      setAvailability({ state: 'idle', reason: '' });
      return;
    }
    let cancelled = false;
    setAvailability({ state: 'checking', reason: '' });
    const timer = window.setTimeout(() => {
      api
        .checkUsernameAvailable(cleanUsername)
        .then((res) => {
          if (cancelled) return;
          setAvailability(
            res.available
              ? { state: 'available', reason: '' }
              : { state: 'taken', reason: res.reason || 'Dieser Benutzername ist bereits vergeben.' }
          );
        })
        .catch(() => {
          if (!cancelled) setAvailability({ state: 'idle', reason: '' });
        });
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, requireUsernameSetup, cleanUsername]);

  if (!open) return null;

  const hasAvailableUsername =
    !requireUsernameSetup || (hasValidFormat && availability.state !== 'taken');
  const hasMinLen = newPassword.length >= 10;
  const differsFromStart =
    skipCurrentPassword || (newPassword.length > 0 && newPassword !== currentPassword);
  const matchesConfirm = newPassword.length > 0 && newPassword === confirmPassword;
  const hasMix =
    /[A-ZÄÖÜ]/.test(newPassword) && /[a-zäöüß]/.test(newPassword) && /\d/.test(newPassword);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLocalError('');
    if (requireUsernameSetup && !isValidUsername(cleanUsername)) {
      setLocalError(
        'Bitte wähle einen gültigen Benutzernamen (2–32 Zeichen: Kleinbuchstaben, Zahlen, Punkt, Unterstrich oder Bindestrich).'
      );
      return;
    }
    if (requireUsernameSetup && availability.state === 'taken') {
      setLocalError(availability.reason || 'Dieser Benutzername ist bereits vergeben.');
      return;
    }
    if (!skipCurrentPassword && !currentPassword) {
      setLocalError('Bitte gib das Einmal-Startpasswort aus deiner Einladungs-E-Mail ein.');
      return;
    }
    if (!hasMinLen) {
      setLocalError('Dein neues Passwort muss mindestens 10 Zeichen lang sein.');
      return;
    }
    if (!skipCurrentPassword && newPassword === currentPassword) {
      setLocalError('Bitte wähle ein anderes Passwort als dein Startpasswort.');
      return;
    }
    if (!matchesConfirm) {
      setLocalError('Die beiden neuen Passwörter stimmen nicht überein.');
      return;
    }
    await onSubmit(
      skipCurrentPassword ? '' : currentPassword,
      newPassword,
      requireUsernameSetup ? { newUsername: cleanUsername, avatarColor } : undefined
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
            {requireUsernameSetup ? 'Dein Konto einrichten' : 'Eigenes Passwort festlegen'}
          </h2>
          <p className="text-xs text-[#CFC1CB] leading-relaxed">
            {requireUsernameSetup
              ? 'Wähle deinen persönlichen Benutzernamen und lege dein eigenes Passwort fest. Diese Angaben bleiben privat — auch die Verwaltung sieht sie nicht.'
              : `Du bist mit deinem einmaligen Startpasswort angemeldet${userEmail ? ` (${userEmail})` : ''}. Lege jetzt dein eigenes Passwort fest.`}
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-4">
          {requireUsernameSetup && (
            <div className="space-y-3.5 rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <ProfileAvatar username={cleanUsername || 'SK'} color={avatarColor} size="md" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#F5EFF3] truncate">
                      {cleanUsername ? `@${cleanUsername}` : 'Dein Profil'}
                    </p>
                    <p className="text-[11px] text-[#A896A3] inline-flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      Nur für dich sichtbar
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0" role="radiogroup" aria-label="Profilfarbe wählen">
                  {AVATAR_COLOR_OPTIONS.map((opt) => {
                    const active = avatarColor === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        aria-label={opt.label}
                        title={opt.label}
                        onClick={() => setAvatarColor(opt.key)}
                        className={`w-5 h-5 rounded-full transition-transform cursor-pointer ${
                          active ? 'scale-110 ring-2 ring-[#F5EFF3] ring-offset-1 ring-offset-[#18121B]' : 'opacity-75 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: opt.swatchHex }}
                      />
                    );
                  })}
                </div>
              </div>

              <label className="block space-y-1 text-xs">
                <span className="text-[#CFC1CB]">Wunsch-Benutzername</span>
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
                    className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 pl-9 pr-24 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
                  />
                  {availability.state === 'checking' && (
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-[#A896A3]">
                      Prüfe …
                    </span>
                  )}
                  {availability.state === 'available' && (
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-medium text-[#6EC494] inline-flex items-center gap-1">
                      <Check className="w-3 h-3" /> Frei
                    </span>
                  )}
                  {availability.state === 'taken' && (
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-medium text-[#E66A6A] inline-flex items-center gap-1">
                      <AlertCircle className="w-3 h-3" /> Vergeben
                    </span>
                  )}
                </div>
                <span className="block text-[11px] text-[#A896A3]">
                  2–32 Zeichen (Kleinbuchstaben, Zahlen, Punkt, _ oder -). <strong className="text-[#CFC1CB] font-medium">Dauerhaft festgelegt</strong> — später nicht änderbar.
                </span>
              </label>
            </div>
          )}

          {!skipCurrentPassword && (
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
          )}

          <label className="block space-y-1 text-xs">
            <span className="text-[#CFC1CB]">Neues persönliches Passwort</span>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={10}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Mindestens 10 Zeichen"
                className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 pl-3 pr-10 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Passwort verbergen' : 'Passwort anzeigen'}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-md text-[#A896A3] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </label>

          <label className="block space-y-1 text-xs">
            <span className="text-[#CFC1CB]">Neues Passwort wiederholen</span>
            <input
              type={showPassword ? 'text' : 'password'}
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
              <li
                className={`flex items-center gap-2 ${
                  hasValidFormat && hasAvailableUsername ? 'text-[#6EC494]' : 'text-[#A896A3]'
                }`}
              >
                <Check
                  className={`w-3.5 h-3.5 shrink-0 ${
                    hasValidFormat && hasAvailableUsername ? 'opacity-100' : 'opacity-30'
                  }`}
                />
                Eigener freier Benutzername gewählt
              </li>
            )}
            <li className={`flex items-center gap-2 ${hasMinLen ? 'text-[#6EC494]' : 'text-[#A896A3]'}`}>
              <Check className={`w-3.5 h-3.5 shrink-0 ${hasMinLen ? 'opacity-100' : 'opacity-30'}`} />
              Mindestens 10 Zeichen
            </li>
            {!skipCurrentPassword && (
              <li
                className={`flex items-center gap-2 ${differsFromStart ? 'text-[#6EC494]' : 'text-[#A896A3]'}`}
              >
                <Check
                  className={`w-3.5 h-3.5 shrink-0 ${differsFromStart ? 'opacity-100' : 'opacity-30'}`}
                />
                Anders als das Startpasswort
              </li>
            )}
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
              disabled={busy || (requireUsernameSetup && availability.state === 'taken')}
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
