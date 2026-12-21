import React, { useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  Check,
  Copy,
  Download,
  Edit3,
  Laptop,
  Link2,
  LogOut,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Tablet,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  LinkedDeviceRecord,
  LocalDeviceMeta,
  PairingCodeResult,
} from '../lib/deviceSync';
import type { AuthUser } from '../lib/api';
import type { TabKey, ViewMode } from '../lib/types';
import { QrCodeBox } from './QrCodeBox';

interface LinkedDevicesModalProps {
  open: boolean;
  onClose: () => void;
  serverMode?: boolean;
  serverUser?: AuthUser | null;
  onRefreshServerSync?: () => Promise<void>;
  firebaseUser: User | null;
  authBusy: boolean;
  syncError: string;
  groupId: string;
  groupName: string;
  groupOwnerUid: string;
  memberCount: number;
  localDevice: LocalDeviceMeta;
  devices: LinkedDeviceRecord[];
  activeTab: TabKey;
  activeView: ViewMode;
  lastSyncedFrom: string;
  syncingNow: boolean;
  pairingCode: PairingCodeResult | null;
  initialJoinCode?: string;
  onSignInGoogle: () => Promise<void>;
  onSignOutGoogle: () => Promise<void>;
  onRenameLocalDevice: (nextName: string) => Promise<void> | void;
  onCreatePairingCode: () => Promise<void>;
  onJoinByCode: (code: string) => Promise<void>;
  onPushNow: () => Promise<void>;
  onHandoffToDevice: (
    targetDeviceId: string,
    tab: TabKey,
    view: ViewMode
  ) => Promise<void>;
  onPullDeviceTabHere: (device: LinkedDeviceRecord) => void;
  onRemoveDevice: (deviceId: string) => Promise<void>;
  onLeaveHousehold: () => Promise<void>;
}

const TAB_LABELS: Record<TabKey, string> = {
  home: 'Übersicht',
  vorrat: 'Vorrat',
  inbox: 'Scan-Inbox',
  kochen: 'Koch-Modus',
  angebote: 'Angebote',
  wochenplan: 'Wochenplan & Einkauf',
  kalender: 'Kalender',
  budget: 'Budget & Bilanz',
  einstellungen: 'Einstellungen',
  admin: 'Verwaltung',
};

function formatLastSeen(ms: number): { text: string; online: boolean } {
  if (!ms) return { text: 'Gerade aktiv', online: true };
  const diffSec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (diffSec <= 95) return { text: 'Jetzt online', online: true };
  if (diffSec < 3600) return { text: `vor ${Math.max(1, Math.round(diffSec / 60))} Min.`, online: false };
  if (diffSec < 86400) return { text: `vor ${Math.round(diffSec / 3600)} Std.`, online: false };
  return { text: `vor ${Math.round(diffSec / 86400)} Tg.`, online: false };
}

function PlatformIcon({ platform }: { platform: LinkedDeviceRecord['platform'] }) {
  if (platform === 'mobile') return <Smartphone className="w-4 h-4 text-[#DE6B9C]" />;
  if (platform === 'tablet') return <Tablet className="w-4 h-4 text-[#90C2F0]" />;
  return <Laptop className="w-4 h-4 text-[#6EC494]" />;
}

export const LinkedDevicesModal: React.FC<LinkedDevicesModalProps> = ({
  open,
  onClose,
  serverMode = false,
  serverUser = null,
  onRefreshServerSync,
  firebaseUser,
  authBusy,
  syncError,
  groupId,
  groupName,
  groupOwnerUid,
  memberCount,
  localDevice,
  devices,
  activeTab,
  activeView,
  lastSyncedFrom,
  syncingNow,
  pairingCode,
  initialJoinCode = '',
  onSignInGoogle,
  onSignOutGoogle,
  onRenameLocalDevice,
  onCreatePairingCode,
  onJoinByCode,
  onPushNow,
  onHandoffToDevice,
  onPullDeviceTabHere,
  onRemoveDevice,
  onLeaveHousehold,
}) => {
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(localDevice.name);
  const [joinInput, setJoinInput] = useState(initialJoinCode);
  const [qrTargetTab, setQrTargetTab] = useState<TabKey>(() =>
    activeTab === 'home' ? 'wochenplan' : activeTab
  );
  const [copiedCode, setCopiedCode] = useState(false);
  const [handoffSuccessId, setHandoffSuccessId] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    if (initialJoinCode) {
      setJoinInput(initialJoinCode);
    }
  }, [initialJoinCode]);

  if (!open) return null;

  const mobileLanUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?tab=${encodeURIComponent(qrTargetTab)}&view=mobile`
      : '';
  const isLocalSelfSignedHost =
    typeof window !== 'undefined' &&
    (window.location.hostname.endsWith('.local') ||
      /^(\d{1,3}\.){3}\d{1,3}$/.test(window.location.hostname) ||
      window.location.hostname === 'localhost');

  const pairShareUrl =
    pairingCode && typeof window !== 'undefined'
      ? `${window.location.origin}/?pair=${encodeURIComponent(pairingCode.code)}`
      : '';

  const copyPairText = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinInput.trim()) return;
    setJoining(true);
    try {
      await onJoinByCode(joinInput);
      setJoinInput('');
    } finally {
      setJoining(false);
    }
  };

  const handleSendHereTo = async (dev: LinkedDeviceRecord) => {
    await onHandoffToDevice(
      dev.deviceId,
      activeTab,
      dev.platform === 'mobile' ? 'mobile' : activeView
    );
    setHandoffSuccessId(dev.deviceId);
    window.setTimeout(() => setHandoffSuccessId((c) => (c === dev.deviceId ? null : c)), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Verknüpfte Geräte & Live-Sync"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[#F5EFF3]/12 bg-[#161119] p-5 text-[#F5EFF3] space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-[#F5EFF3]/10 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <Link2 className="w-4 h-4 text-[#DE6B9C]" />
              <h2 className="text-base font-semibold">Verknüpfte Geräte &amp; Live-Sync</h2>
            </div>
            <p className="mt-1 text-xs text-[#A896A3]">
              Wie bei Spotify Connect: Geräte koppeln, Einkaufsliste ans Handy schicken oder Rezepte nahtlos weiterführen.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="rounded-lg border border-[#F5EFF3]/10 p-1.5 text-[#CFC1CB] hover:bg-[#1D1620]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {syncError && (
          <div className="rounded-xl border border-[#E66A6A]/45 bg-[#E66A6A]/15 px-3.5 py-2.5 text-xs text-[#F5B5B5]">
            {syncError}
          </div>
        )}

        {serverMode ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#6EC494]/35 bg-[#1D1620] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-[#6EC494] animate-pulse" />
                    <h3 className="text-sm font-semibold text-[#F5EFF3]">
                      Lokaler Heimserver-Sync aktiv
                    </h3>
                  </div>
                  <p className="text-xs text-[#CFC1CB]">
                    Alle Geräte, die im WLAN oder per WireGuard/Tailscale als{' '}
                    <strong className="text-[#FAF5F8]">
                      {serverUser?.displayName || serverUser?.username || 'dein Konto'}
                    </strong>{' '}
                    angemeldet sind, greifen direkt auf dieselbe SQLite-Datenbank zu — komplett ohne Cloud.
                  </p>
                </div>
                {onRefreshServerSync && (
                  <button
                    type="button"
                    disabled={syncingNow}
                    onClick={() => void onRefreshServerSync()}
                    className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingNow ? 'animate-spin' : ''}`} />
                    Jetzt abgleichen
                  </button>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-4 flex flex-col sm:flex-row items-center gap-4">
              {mobileLanUrl && (
                <div className="shrink-0">
                  <QrCodeBox value={mobileLanUrl} size={136} />
                </div>
              )}
              <div className="flex-1 min-w-0 space-y-2.5">
                <div className="flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-[#DE6B9C]" />
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[#FAF5F8]">
                    Auf Handy oder Tablet öffnen
                  </h4>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { key: 'wochenplan', label: 'Einkaufsliste' },
                      { key: 'vorrat', label: 'Vorrat' },
                      { key: 'kochen', label: 'Koch-Modus' },
                      { key: 'inbox', label: 'Kamera & Scan' },
                    ] as Array<{ key: TabKey; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setQrTargetTab(opt.key)}
                      className={`h-7 px-2.5 rounded-md border text-[11px] font-medium transition-colors ${
                        qrTargetTab === opt.key
                          ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                          : 'bg-[#120F14] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-[#CFC1CB]">
                  QR-Code mit der Handykamera scannen, um direkt die Handy-Ansicht für{' '}
                  <strong className="text-[#FAF5F8]">{TAB_LABELS[qrTargetTab]}</strong> zu öffnen.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="px-2.5 py-1.5 rounded-lg bg-[#120F14] border border-[#F5EFF3]/10 text-[11px] text-[#E6B8CE] break-all">
                    {mobileLanUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => void copyPairText(mobileLanUrl)}
                    className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5 text-[#6EC494]" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedCode ? 'Kopiert' : 'Link kopieren'}
                  </button>
                </div>
              </div>
            </div>

            {isLocalSelfSignedHost && (
              <div className="rounded-xl border border-[#E4B45C]/35 bg-[#1D1620] p-4 space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-[#E4B45C]" />
                      Warum warnt der Handy-Browser einmalig vor „Nicht sicher“?
                    </p>
                    <p className="text-[#CFC1CB] leading-relaxed">
                      Im lokalen Heimnetz (<code>sparkueche.local</code> / LAN-IP) nutzt der Server ein selbstsigniertes
                      Caddy-Zertifikat. Beim späteren öffentlichen Launch mit einer Domain wird automatisch ein
                      offizielles Let&apos;s-Encrypt-Zertifikat ausgestellt — dann erscheint diese Warnung nie mehr.
                    </p>
                    <p className="text-[11px] text-[#A896A3]">
                      Lokal für sofort ohne Warnung: Zertifikat einmalig aufs Handy laden und unter iOS/Android
                      installieren bzw. im System-Zertifikatspeicher vertrauen.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href="/caddy-root.crt"
                    download="sparkueche-root-ca.crt"
                    className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#E4B45C]/45 hover:border-[#E4B45C] text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5 text-[#E4B45C]" />
                    Lokales Zertifikat laden (.crt)
                  </a>
                </div>
              </div>
            )}
          </div>
        ) : !firebaseUser ? (
          <div className="rounded-xl border border-[#C94B82]/35 bg-[#1D1620] p-5 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-[#F5EFF3]">
                Mit Google verbinden für Echtzeit-Geräte-Sync
              </h3>
              <p className="mt-1 text-xs text-[#CFC1CB]">
                Sobald du auf PC und Handy angemeldet bist, synchronisieren sich Vorrat, Einkaufsliste, Kalender und aktive Tabs automatisch in Echtzeit. Per 6-stelligem Code oder QR-Code lassen sich auch Partner-Geräte direkt verknüpfen.
              </p>
            </div>
            {joinInput && (
              <p className="rounded-lg border border-[#6EC494]/35 bg-[#6EC494]/10 px-3 py-2 text-xs text-[#A3E3BE]">
                Kopplungscode <strong className="font-mono">{joinInput}</strong> erkannt — nach der Anmeldung wirst du automatisch mit dem Haushalt verbunden.
              </p>
            )}
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void onSignInGoogle()}
              className="w-full rounded-xl bg-[#C94B82] hover:bg-[#B63E73] py-3 text-xs font-semibold text-white transition-colors disabled:opacity-50"
            >
              {authBusy ? 'Verbinde …' : 'Mit Google anmelden & Geräte koppeln'}
            </button>
          </div>
        ) : (
          <>
            {/* Connected Account & Household Header */}
            <div className="rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-[#6EC494] animate-pulse" />
                  <span className="text-sm font-semibold text-[#F5EFF3]">
                    {groupName || 'Mein Haushalt'}
                  </span>
                  <span className="text-[11px] text-[#A896A3] tabular-nums">
                    · {devices.length || 1} {devices.length === 1 ? 'Gerät' : 'Geräte'} · {memberCount} Konto/en
                  </span>
                </div>
                <p className="text-[11px] text-[#A896A3]">
                  Angemeldet als {firebaseUser.displayName || firebaseUser.email}
                  {lastSyncedFrom ? ` · Zuletzt synchronisiert: ${lastSyncedFrom}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={syncingNow}
                  onClick={() => void onPushNow()}
                  className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingNow ? 'animate-spin' : ''}`} />
                  Jetzt syncen
                </button>
                <button
                  type="button"
                  onClick={() => void onSignOutGoogle()}
                  className="h-8 px-3 rounded-lg border border-[#F5EFF3]/10 text-xs text-[#CFC1CB] hover:text-[#E66A6A] inline-flex items-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Trennen
                </button>
              </div>
            </div>

            {/* Active / Linked Devices List (Spotify Connect style) */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#A896A3]">
                  Aktive &amp; verknüpfte Geräte
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setDraftName(localDevice.name);
                    setEditingName((v) => !v);
                  }}
                  className="text-[11px] text-[#DE6B9C] hover:underline inline-flex items-center gap-1"
                >
                  <Edit3 className="w-3 h-3" />
                  Dieses Gerät umbenennen
                </button>
              </div>

              {editingName && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void onRenameLocalDevice(draftName);
                    setEditingName(false);
                  }}
                  className="flex gap-2 rounded-xl border border-[#C94B82]/35 bg-[#1D1620] p-3"
                >
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    maxLength={60}
                    placeholder="z. B. Küchen-Tablet, Daniels Pixel"
                    className="min-w-0 flex-1 rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-2.5 py-1.5 text-xs text-[#F5EFF3]"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[#C94B82] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#B63E73]"
                  >
                    Speichern
                  </button>
                </form>
              )}

              <div className="divide-y divide-[#F5EFF3]/8 rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620]">
                {(devices.length > 0
                  ? devices
                  : [
                      {
                        deviceId: localDevice.deviceId,
                        ownerUid: firebaseUser.uid,
                        name: localDevice.name,
                        platform: localDevice.platform,
                        isStandalonePwa: localDevice.isStandalonePwa,
                        activeTab,
                        activeView,
                        statusLabel: TAB_LABELS[activeTab] || activeTab,
                        lastSeenMs: Date.now(),
                      } satisfies LinkedDeviceRecord,
                    ]
                ).map((dev) => {
                  const isThisDevice = dev.deviceId === localDevice.deviceId;
                  const seen = formatLastSeen(dev.lastSeenMs);
                  const sent = handoffSuccessId === dev.deviceId;

                  return (
                    <div
                      key={dev.deviceId}
                      className={`p-3.5 flex flex-wrap items-center justify-between gap-3 ${
                        isThisDevice ? 'bg-[#6D214F]/15' : ''
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div className="mt-0.5 rounded-lg bg-[#161119] border border-[#F5EFF3]/10 p-2">
                          <PlatformIcon platform={dev.platform} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium text-[#F5EFF3] truncate">
                              {dev.name}
                            </span>
                            {isThisDevice && (
                              <span className="text-[11px] font-semibold text-[#6EC494]">
                                · Dieses Gerät
                              </span>
                            )}
                            {dev.isStandalonePwa && (
                              <span className="text-[10px] text-[#DE6B9C]">· Installierte App</span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-[#CFC1CB] truncate">
                            {TAB_LABELS[dev.activeTab] || dev.activeTab}
                            {dev.statusLabel ? ` — ${dev.statusLabel}` : ''}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#A896A3] flex items-center gap-1.5">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                seen.online ? 'bg-[#6EC494]' : 'bg-[#7F6E7B]'
                              }`}
                            />
                            {seen.text}
                          </p>
                        </div>
                      </div>

                      {!isThisDevice && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleSendHereTo(dev)}
                            title={`Aktuellen Bereich (${TAB_LABELS[activeTab]}) auf ${dev.name} öffnen`}
                            className="h-8 px-2.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82] text-[11px] font-medium text-[#F5EFF3] inline-flex items-center gap-1.5"
                          >
                            {sent ? (
                              <Check className="w-3 h-3 text-[#6EC494]" />
                            ) : (
                              <ArrowRightLeft className="w-3 h-3 text-[#DE6B9C]" />
                            )}
                            <span>{sent ? 'Gesendet' : 'Tab senden'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onPullDeviceTabHere(dev)}
                            title={`${TAB_LABELS[dev.activeTab]} hier übernehmen`}
                            className="h-8 px-2.5 rounded-lg border border-[#F5EFF3]/10 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3]"
                          >
                            Hier öffnen
                          </button>
                          {(dev.ownerUid === firebaseUser.uid || groupOwnerUid === firebaseUser.uid) && (
                            <button
                              type="button"
                              onClick={() => void onRemoveDevice(dev.deviceId)}
                              aria-label={`${dev.name} entfernen`}
                              className="h-8 w-8 rounded-lg border border-[#F5EFF3]/10 text-[#A896A3] hover:text-[#E66A6A] inline-flex items-center justify-center"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Quick Handoff Shortcuts */}
            {devices.some((d) => d.deviceId !== localDevice.deviceId) && (
              <div className="rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-3.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[#CFC1CB]">
                  Schnell auf alle anderen Geräte senden:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['wochenplan', 'mobile', 'Einkaufsliste ans Handy'],
                      ['kochen', 'mobile', 'Koch-Modus senden'],
                      ['kalender', 'desktop', 'Kalender öffnen'],
                    ] as Array<[TabKey, ViewMode, string]>
                  ).map(([t, v, label]) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => {
                        const target = devices.find((d) => d.deviceId !== localDevice.deviceId);
                        if (target) {
                          void onHandoffToDevice(target.deviceId, t, target.platform === 'mobile' ? 'mobile' : v);
                          setHandoffSuccessId(target.deviceId);
                        }
                      }}
                      className="rounded-lg border border-[#F5EFF3]/12 bg-[#161119] px-2.5 py-1.5 text-[11px] font-medium text-[#DE6B9C] hover:border-[#C94B82]"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Pair New Device / Household Code + QR */}
            <div className="grid gap-4 sm:grid-cols-2">
              <section className="rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5">
                    <QrCode className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    Neues Gerät / Haushalt einladen
                  </h3>
                </div>
                <p className="text-[11px] text-[#A896A3]">
                  Erzeuge einen 15 Min. gültigen Code oder QR-Code, um ein Smartphone, Tablet oder ein weiteres Konto einzubinden.
                </p>
                {pairingCode ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[#C94B82]/40 bg-[#120F14] px-3 py-2">
                      <span className="font-mono text-lg font-bold tracking-widest text-[#FAF5F8]">
                        {pairingCode.code}
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyPairText(pairShareUrl || pairingCode.code)}
                        className="inline-flex items-center gap-1 text-xs text-[#DE6B9C] hover:underline"
                      >
                        {copiedCode ? <Check className="w-3.5 h-3.5 text-[#6EC494]" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedCode ? 'Link kopiert' : 'Link kopieren'}
                      </button>
                    </div>
                    {pairShareUrl && (
                      <div className="flex justify-center">
                        <QrCodeBox
                          value={pairShareUrl}
                          size={140}
                          label="Mit Handy-Kamera scannen"
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => void onCreatePairingCode()}
                      className="w-full rounded-lg border border-[#F5EFF3]/12 py-1.5 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3]"
                    >
                      Neuen Code erzeugen
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void onCreatePairingCode()}
                    className="w-full rounded-lg bg-[#6D214F] hover:bg-[#822960] py-2.5 text-xs font-semibold text-[#FAF5F8]"
                  >
                    Kopplungscode &amp; QR anzeigen
                  </button>
                )}
              </section>

              <section className="rounded-xl border border-[#F5EFF3]/10 bg-[#1D1620] p-4 space-y-3 flex flex-col justify-between">
                <div className="space-y-3">
                  <h3 className="text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5">
                    <UserPlus className="w-3.5 h-3.5 text-[#6EC494]" />
                    Einem Code beitreten
                  </h3>
                  <p className="text-[11px] text-[#A896A3]">
                    Gib den 6-stelligen Code eines anderen Geräts ein, um denselben Vorrat, Plan und Kalender zu teilen.
                  </p>
                  <form onSubmit={handleJoinSubmit} className="space-y-2">
                    <input
                      type="text"
                      value={joinInput}
                      onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                      placeholder="z. B. K8M4P2"
                      maxLength={12}
                      className="w-full rounded-lg border border-[#F5EFF3]/12 bg-[#120F14] px-3 py-2 font-mono text-sm tracking-widest text-[#F5EFF3] uppercase"
                    />
                    <button
                      type="submit"
                      disabled={joining || joinInput.trim().length < 6}
                      className="w-full rounded-lg bg-[#C94B82] hover:bg-[#B63E73] py-2 text-xs font-semibold text-white disabled:opacity-45"
                    >
                      {joining ? 'Verknüpfe …' : 'Mit Haushalt verknüpfen'}
                    </button>
                  </form>
                </div>

                {groupId !== `hh_${firebaseUser.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}` && (
                  <button
                    type="button"
                    onClick={() => void onLeaveHousehold()}
                    className="mt-3 w-full rounded-lg border border-[#E66A6A]/35 py-2 text-[11px] text-[#E66A6A] hover:bg-[#E66A6A]/10"
                  >
                    Geteilten Haushalt verlassen
                  </button>
                )}
              </section>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
