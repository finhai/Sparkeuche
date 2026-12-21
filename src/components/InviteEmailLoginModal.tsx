import React, { useEffect, useState } from 'react';
import { KeyRound, Mail, X } from 'lucide-react';
import { inviteClient, type InviteAuthUser } from '../lib/inviteClient';

interface InviteEmailLoginModalProps {
  open: boolean;
  initialEmail?: string;
  onClose: () => void;
  onAuthenticated: (token: string, user: InviteAuthUser) => void;
}

export const InviteEmailLoginModal: React.FC<InviteEmailLoginModalProps> = ({
  open,
  initialEmail = '',
  onClose,
  onAuthenticated,
}) => {
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open && initialEmail) {
      setEmail(initialEmail);
    }
  }, [open, initialEmail]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await inviteClient.login({
        email: email.trim(),
        password,
      });
      setPassword('');
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Anmeldung fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="invite-email-login-title"
      className="fixed inset-0 z-[65] bg-[#120F14]/92 flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#1D1620] border border-[#C94B82]/40 shadow-2xl overflow-hidden my-auto">
        <div className="px-6 py-5 bg-[#6D214F]/30 border-b border-[#F5EFF3]/10 flex items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E488B2]">
              <Mail className="w-3.5 h-3.5" />
              Persönliche E-Mail-Einladung
            </p>
            <h2 id="invite-email-login-title" className="font-serif text-2xl font-medium text-[#F5EFF3]">
              Bei SparKüche anmelden
            </h2>
            <p className="text-xs text-[#CFC1CB]">
              Melde dich mit deiner E-Mail-Adresse und dem einmaligen Startpasswort aus der Einladungs-E-Mail an.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="h-8 w-8 rounded-lg border border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-4">
          <label className="block space-y-1 text-xs">
            <span className="text-[#CFC1CB]">E-Mail-Adresse</span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@beispiel.de"
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="text-[#CFC1CB]">Startpasswort (oder eigenes Passwort)</span>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="z. B. SK-..."
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3] focus:outline-none focus:border-[#C94B82]"
            />
          </label>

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
            disabled={busy}
            className="w-full h-11 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-sm font-semibold text-[#F5EFF3] inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            {busy ? 'Anmeldung läuft …' : 'Anmelden'}
          </button>

          <p className="text-[11px] text-[#A896A3] text-center">
            Zugang ausschließlich per E-Mail-Einladung · Beim ersten Login wirst du direkt zum Passwortwechsel weitergeleitet.
          </p>
        </form>
      </div>
    </div>
  );
};
