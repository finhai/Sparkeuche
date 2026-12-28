import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Lock,
  Save,
  Shield,
  ShieldCheck,
  User,
} from 'lucide-react';
import { api, type AuthUser } from '../lib/api';
import {
  AVATAR_COLOR_OPTIONS,
  isValidUsername,
  normalizeAvatarColor,
  type ProfileAvatarColor,
} from '../lib/profileAvatar';
import { ProfileAvatar } from './ProfileAvatar';

interface ProfileEditorCardProps {
  currentUser: AuthUser;
  onUserUpdated?: (user: AuthUser) => void;
  onOpenAdminTab?: () => void;
  compact?: boolean;
}

function formatDateDeShort(iso?: string): string {
  if (!iso) return '—';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return iso.slice(0, 10);
  return `${m[3]}.${m[2]}.${m[1]}`;
}

export const ProfileEditorCard: React.FC<ProfileEditorCardProps> = ({
  currentUser,
  onUserUpdated,
  onOpenAdminTab,
  compact = false,
}) => {
  const [username, setUsername] = useState(currentUser.username);
  const [avatarColor, setAvatarColor] = useState<ProfileAvatarColor>(() =>
    normalizeAvatarColor(currentUser.avatarColor)
  );
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [availability, setAvailability] = useState<{
    state: 'idle' | 'checking' | 'available' | 'taken';
    reason: string;
  }>({ state: 'idle', reason: '' });

  useEffect(() => {
    setUsername(currentUser.username);
    setAvatarColor(normalizeAvatarColor(currentUser.avatarColor));
  }, [currentUser.username, currentUser.avatarColor]);

  const cleanUsername = username.trim().toLowerCase();
  const isUsernameChanged = cleanUsername !== currentUser.username.toLowerCase();
  const isColorChanged = avatarColor !== normalizeAvatarColor(currentUser.avatarColor);
  const hasChanges = isUsernameChanged || isColorChanged;
  const formatOk = isValidUsername(cleanUsername);

  useEffect(() => {
    if (!editing || !isUsernameChanged || !formatOk) {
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
              : { state: 'taken', reason: res.reason || 'Bereits vergeben.' }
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
  }, [editing, isUsernameChanged, cleanUsername, formatOk]);

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMsg(null);
    if (!formatOk) {
      setMsg({
        ok: false,
        text: 'Benutzername: 2–32 Zeichen (Kleinbuchstaben, Zahlen, Punkt, _ oder -).',
      });
      return;
    }
    if (isUsernameChanged && availability.state === 'taken') {
      setMsg({ ok: false, text: availability.reason || 'Dieser Benutzername ist bereits vergeben.' });
      return;
    }
    setBusy(true);
    try {
      const res = await api.updateOwnProfile({
        username: cleanUsername,
        avatarColor,
      });
      onUserUpdated?.(res.user);
      setEditing(false);
      setMsg({ ok: true, text: 'Profil gespeichert.' });
      window.setTimeout(() => setMsg((prev) => (prev?.ok ? null : prev)), 3000);
    } catch (err) {
      setMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Profil konnte nicht gespeichert werden.',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className={`rounded-2xl bg-[#1D1620] border border-[#C94B82]/30 ${
        compact ? 'p-4 space-y-3.5' : 'p-5 space-y-4'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          <ProfileAvatar
            username={editing ? cleanUsername || currentUser.username : currentUser.username}
            color={editing ? avatarColor : currentUser.avatarColor}
            size={compact ? 'md' : 'lg'}
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[#F5EFF3] truncate">
                @{currentUser.username}
              </h2>
              <span
                className={`text-[11px] font-medium px-2 py-0.5 rounded-md border ${
                  currentUser.role === 'admin'
                    ? 'bg-[#C94B82]/18 border-[#C94B82]/40 text-[#F5D6E4]'
                    : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                }`}
              >
                {currentUser.role === 'admin' ? 'Admin' : 'Mitglied'}
              </span>
              {currentUser.totpEnabled && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#6EC494]/15 border border-[#6EC494]/35 text-[#8CE0B0] inline-flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" />
                  2FA
                </span>
              )}
            </div>
            <p className="text-xs text-[#A896A3] mt-0.5 tabular-nums">
              Dabei seit {formatDateDeShort(currentUser.createdAt)}
              {currentUser.lastLoginAt ? ` · Zuletzt ${formatDateDeShort(currentUser.lastLoginAt)}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!editing && (
            <button
              type="button"
              onClick={() => {
                setMsg(null);
                setEditing(true);
              }}
              className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] cursor-pointer"
            >
              Profil bearbeiten
            </button>
          )}
          {currentUser.role === 'admin' && onOpenAdminTab && (
            <button
              type="button"
              onClick={onOpenAdminTab}
              className="h-9 px-3 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Shield className="w-3.5 h-3.5" />
              Admin-Bereich
            </button>
          )}
        </div>
      </div>

      {!editing && (
        <p className="text-[11px] text-[#A896A3] inline-flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 shrink-0 text-[#DE6B9C]" />
          Deine E-Mail wird nur verschlüsselt als Hash gespeichert — Anmeldung klappt mit{' '}
          <span className="text-[#CFC1CB]">@{currentUser.username}</span> oder deiner eingeladenen E-Mail.
        </p>
      )}

      {editing && (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-4 space-y-3.5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-end">
            <label className="sm:col-span-7 block space-y-1 text-xs">
              <span className="text-[#CFC1CB]">Benutzername</span>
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
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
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
            </label>

            <div className="sm:col-span-5 space-y-1.5">
              <span className="block text-xs text-[#CFC1CB]">Profilfarbe</span>
              <div className="h-10 flex items-center gap-2" role="radiogroup" aria-label="Profilfarbe">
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
                      className={`w-6 h-6 rounded-full transition-transform cursor-pointer ${
                        active
                          ? 'scale-110 ring-2 ring-[#F5EFF3] ring-offset-2 ring-offset-[#18121B]'
                          : 'opacity-75 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: opt.swatchHex }}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-[#A896A3]">
              2–32 Zeichen: Kleinbuchstaben, Zahlen, Punkt, _ oder -
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setUsername(currentUser.username);
                  setAvatarColor(normalizeAvatarColor(currentUser.avatarColor));
                  setEditing(false);
                  setMsg(null);
                }}
                className="h-9 px-3 rounded-lg border border-[#F5EFF3]/14 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={busy || !hasChanges || !formatOk || availability.state === 'taken'}
                className="h-9 px-3.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-50 text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {busy ? 'Speichere …' : 'Speichern'}
              </button>
            </div>
          </div>
        </form>
      )}

      {msg && (
        <p role="status" className={`text-xs ${msg.ok ? 'text-[#6EC494]' : 'text-[#E66A6A]'}`}>
          {msg.text}
        </p>
      )}
    </section>
  );
};
