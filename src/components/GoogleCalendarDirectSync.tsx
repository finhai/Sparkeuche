import React, { useEffect, useState } from 'react';
import { Check, Loader2, LogOut, RefreshCw, Trash2, AlertCircle } from 'lucide-react';
import { addDaysIso } from '../lib/plannerLogic';
import type { UpcomingCalendarEvent } from '../lib/calendarSync';
import {
  applyCalendarSyncDiff,
  computeCalendarSyncDiff,
  connectGoogleCalendar,
  disconnectGoogleCalendar,
  getGoogleCalendarAccessToken,
  getGoogleCalendarEmail,
  GoogleCalendarAuthError,
  initGoogleCalendarAuthListener,
  listManagedGoogleEvents,
  type CalendarSyncDiff,
} from '../lib/googleCalendarSync';

interface GoogleCalendarDirectSyncProps {
  events: UpcomingCalendarEvent[];
  todayIso: string;
  includeAlarms: boolean;
  includeCookAlarms: boolean;
}

function formatShortDe(iso: string): string {
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}.`;
}

export const GoogleCalendarDirectSync: React.FC<GoogleCalendarDirectSyncProps> = ({
  events,
  todayIso,
  includeAlarms,
  includeCookAlarms,
}) => {
  const [token, setToken] = useState<string | null>(() => getGoogleCalendarAccessToken());
  const [email, setEmail] = useState<string | null>(() => getGoogleCalendarEmail());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [pendingDiff, setPendingDiff] = useState<CalendarSyncDiff | null>(null);
  const [pendingMode, setPendingMode] = useState<'sync' | 'cleanup'>('sync');

  useEffect(() => {
    return initGoogleCalendarAuthListener(() => {
      setToken(null);
      setEmail(null);
      setPendingDiff(null);
    });
  }, []);

  const handleConnect = async () => {
    setBusy(true);
    setError(null);
    setResultMsg(null);
    try {
      const session = await connectGoogleCalendar();
      setToken(session.accessToken);
      setEmail(session.email);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Anmeldung bei Google wurde abgebrochen oder blockiert.';
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = () => {
    disconnectGoogleCalendar();
    setToken(null);
    setEmail(null);
    setPendingDiff(null);
    setError(null);
    setResultMsg(null);
  };

  const syncWindow = () => {
    const startIso = todayIso;
    const maxEventDate = events.reduce(
      (max, ev) => (ev.dateIso > max ? ev.dateIso : max),
      addDaysIso(todayIso, 30)
    );
    return { startIso, endIso: addDaysIso(maxEventDate, 1) };
  };

  const handlePreviewSync = async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    setResultMsg(null);
    try {
      const { startIso, endIso } = syncWindow();
      const existing = await listManagedGoogleEvents(token, startIso, endIso);
      const diff = computeCalendarSyncDiff(events, existing, {
        includeAlarms,
        includeCookAlarms,
      });
      setPendingMode('sync');
      setPendingDiff(diff);
      if (diff.totalChanges === 0) {
        setResultMsg(
          diff.unchangedCount > 0
            ? `Alles aktuell — ${diff.unchangedCount} SparKüche-Termin(e) stimmen exakt mit deinem Google Kalender überein.`
            : 'Keine anstehenden Termine für diese Auswahl vorhanden.'
        );
      }
    } catch (err) {
      if (err instanceof GoogleCalendarAuthError) {
        setToken(null);
        setPendingDiff(null);
      }
      setError(err instanceof Error ? err.message : 'Vorschau konnte nicht geladen werden.');
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewCleanup = async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    setResultMsg(null);
    try {
      const { startIso, endIso } = syncWindow();
      const existing = await listManagedGoogleEvents(token, startIso, endIso);
      const diff: CalendarSyncDiff = {
        toCreate: [],
        toUpdate: [],
        toDelete: existing,
        unchangedCount: 0,
        totalChanges: existing.length,
      };
      setPendingMode('cleanup');
      setPendingDiff(diff);
      if (existing.length === 0) {
        setResultMsg('Aktuell liegen keine von SparKüche verwalteten Termine in deinem Kalender.');
      }
    } catch (err) {
      if (err instanceof GoogleCalendarAuthError) {
        setToken(null);
        setPendingDiff(null);
      }
      setError(err instanceof Error ? err.message : 'Termine konnten nicht geladen werden.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmApply = async () => {
    if (!token || !pendingDiff) return;
    setBusy(true);
    setError(null);
    setResultMsg(null);
    try {
      const res = await applyCalendarSyncDiff(token, pendingDiff);
      setPendingDiff(null);
      if (res.errors.length > 0) {
        setError(res.errors.slice(0, 2).join(' · '));
      }
      setResultMsg(
        `Fertig: ${res.created} angelegt, ${res.updated} aktualisiert, ${res.deleted} entfernt. Google Kalender erinnert dich jetzt automatisch.`
      );
    } catch (err) {
      if (err instanceof GoogleCalendarAuthError) {
        setToken(null);
        setPendingDiff(null);
      }
      setError(err instanceof Error ? err.message : 'Abgleich fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-[#C94B82]/35 bg-[#1D1620] p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5 min-w-0">
          <h3 className="text-sm font-semibold text-[#F5EFF3]">
            Direkt in Google Kalender schreiben (kein Datei-Upload)
          </h3>
          <p className="text-xs text-[#CFC1CB] leading-relaxed">
            Legt echte Termine (Einkauf, Auftauen, MHD &amp; optional Kochen) direkt in deinem Hauptkalender an, hält sie aktuell und entfernt Veraltetes — deine eigenen Termine bleiben unangetastet.
          </p>
        </div>
        {token && (
          <button
            type="button"
            onClick={handleDisconnect}
            className="inline-flex items-center gap-1 rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2.5 py-1.5 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] sk-press"
          >
            <LogOut className="h-3 w-3" />
            Trennen
          </button>
        )}
      </div>

      {!token ? (
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleConnect()}
            className="inline-flex items-center gap-2.5 rounded-lg border border-[#dadce0] bg-white px-3.5 py-2 text-xs font-medium text-[#1f1f1f] shadow-sm hover:bg-[#f7f8f8] disabled:opacity-60 sk-press"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#4285F4]" />
            ) : (
              <svg
                version="1.1"
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 48 48"
                className="h-4 w-4 shrink-0"
                aria-hidden="true"
              >
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
            )}
            <span>Sign in with Google</span>
          </button>
          <span className="text-[11px] text-[#A896A3]">
            Nur eigene Kalender-Termine · keine App-Push-Nachrichten
          </span>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-[#A3E3BE]">
              <Check className="h-3.5 w-3.5" />
              Verbunden mit {email || 'Google-Konto'}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePreviewSync()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#C94B82] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#B63E73] disabled:opacity-50 sk-press"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                Änderungen prüfen &amp; abgleichen
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePreviewCleanup()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2.5 py-1.5 text-[11px] text-[#CFC1CB] hover:text-[#F5B5B5] disabled:opacity-50 sk-press"
              >
                <Trash2 className="h-3 w-3" />
                SparKüche-Einträge entfernen
              </button>
            </div>
          </div>

          {pendingDiff && pendingDiff.totalChanges > 0 && (
            <div className="rounded-lg border border-[#E4B45C]/40 bg-[#231B18] p-3 space-y-2.5">
              <p className="text-xs font-semibold text-[#FAF5F8]">
                {pendingMode === 'cleanup'
                  ? `Wirklich ${pendingDiff.toDelete.length} SparKüche-Termin(e) aus deinem Google Kalender entfernen?`
                  : `Änderungen in deinen Google Kalender übernehmen (${pendingDiff.toCreate.length} neu · ${pendingDiff.toUpdate.length} geändert · ${pendingDiff.toDelete.length} entfernt)?`}
              </p>
              <ul className="max-h-36 overflow-y-auto space-y-1 text-[11px] text-[#E6DCE3] pr-1">
                {pendingDiff.toCreate.map((it) => (
                  <li key={`c-${it.sparkuecheId}`}>
                    <span className="text-[#6EC494] font-semibold mr-1.5">+ Neu</span>
                    {formatShortDe(it.dateIso)} {!it.allDay && `${it.startTime} · `}
                    {it.title}
                  </li>
                ))}
                {pendingDiff.toUpdate.map((it) => (
                  <li key={`u-${it.sparkuecheId}`}>
                    <span className="text-[#E4B45C] font-semibold mr-1.5">~ Update</span>
                    {formatShortDe(it.dateIso)} {!it.allDay && `${it.startTime} · `}
                    {it.title}
                  </li>
                ))}
                {pendingDiff.toDelete.map((ex) => (
                  <li key={`d-${ex.id}`}>
                    <span className="text-[#E66A6A] font-semibold mr-1.5">− Entfernen</span>
                    {ex.startKey ? `${formatShortDe(ex.startKey)} · ` : ''}
                    {ex.summary}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmApply()}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50 sk-press ${
                    pendingMode === 'cleanup'
                      ? 'bg-[#B93838] hover:bg-[#9E2D2D] text-white'
                      : 'bg-[#6EC494] hover:bg-[#5BB381] text-[#0E1812]'
                  }`}
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {pendingMode === 'cleanup'
                    ? `Bestätigen (${pendingDiff.toDelete.length} löschen)`
                    : `Übernehmen (${pendingDiff.totalChanges} Änderungen)`}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPendingDiff(null)}
                  className="rounded-lg border border-[#F5EFF3]/15 bg-[#161119] px-3 py-1.5 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] sk-press"
                >
                  Abbrechen
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {error && (
        <p className="inline-flex items-center gap-1.5 text-xs text-[#F5B5B5]">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
      {resultMsg && <p className="text-xs text-[#6EC494]">{resultMsg}</p>}
    </div>
  );
};
