import React, { useEffect, useState } from 'react';
import {
  Lock,
  Save,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import { api, type AuthUser } from '../lib/api';
import {
  AVATAR_COLOR_OPTIONS,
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
  const [avatarColor, setAvatarColor] = useState<ProfileAvatarColor>(() =>
    normalizeAvatarColor(currentUser.avatarColor)
  );
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setAvatarColor(normalizeAvatarColor(currentUser.avatarColor));
  }, [currentUser.avatarColor]);

  const isColorChanged = avatarColor !== normalizeAvatarColor(currentUser.avatarColor);

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMsg(null);
    if (!isColorChanged) {
      setEditing(false);
      return;
    }
    setBusy(true);
    try {
      const res = await api.updateOwnProfile({ avatarColor });
      onUserUpdated?.(res.user);
      setEditing(false);
      setMsg({ ok: true, text: 'Profilfarbe gespeichert.' });
      window.setTimeout(() => setMsg((prev) => (prev?.ok ? null : prev)), 3000);
    } catch (err) {
      setMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Profilfarbe konnte nicht gespeichert werden.',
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
            username={currentUser.username}
            color={editing ? avatarColor : currentUser.avatarColor}
            size={compact ? 'md' : 'lg'}
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[#F5EFF3] truncate inline-flex items-center gap-1.5">
                @{currentUser.username}
                <Lock className="w-3.5 h-3.5 text-[#A896A3]" aria-label="Benutzername dauerhaft festgelegt" />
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
              Farbe ändern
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
          Benutzername ist dauerhaft festgelegt. Deine E-Mail wird nur verschlüsselt als Hash gespeichert.
        </p>
      )}

      {editing && (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-4 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="block text-xs text-[#CFC1CB]">Profilfarbe wählen</span>
              <div className="h-9 flex items-center gap-2.5" role="radiogroup" aria-label="Profilfarbe">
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

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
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
                disabled={busy || !isColorChanged}
                className="h-9 px-3.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-50 text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {busy ? 'Speichere …' : 'Speichern'}
              </button>
            </div>
          </div>
          <p className="text-[11px] text-[#A896A3] inline-flex items-center gap-1.5">
            <Lock className="w-3 h-3 shrink-0" />
            <span>
              <strong className="text-[#CFC1CB] font-medium">@{currentUser.username}</strong> kann nach der Einrichtung nicht mehr geändert werden.
            </span>
          </p>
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

