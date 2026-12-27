import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { subscribeOfflineQueue } from '../lib/offlineQueue';
import { useOnlineStatus, usePWAInstall } from '../lib/pwa';

interface PWAInstallButtonProps {
  compact?: boolean;
  showGuideFallback?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  showGuideFallback = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        title="SparKüche als App installieren"
        className={
          compact
            ? 'h-9 px-2.5 rounded-lg bg-[#6D214F] hover:bg-[#822960] text-xs font-medium text-[#FAF5F8] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors'
            : 'h-10 px-3.5 rounded-lg bg-[#C94B82] hover:bg-[#B63E73] text-xs font-semibold text-white inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors'
        }
      >
        <Download className="w-3.5 h-3.5" />
        <span>{compact ? 'App' : 'Als App installieren'}</span>
      </button>
    );
  }

  if (isIOS || showGuideFallback) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          title="App auf Startbildschirm installieren"
          aria-label={isIOS ? 'Zum Home-Bildschirm hinzufügen' : 'App installieren'}
          className={
            compact
              ? 'min-w-[40px] min-h-[40px] sm:min-w-0 sm:h-9 sm:px-2.5 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0'
              : 'h-10 px-3.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-2 whitespace-nowrap shrink-0'
          }
        >
          <Smartphone className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#DE6B9C]" />
          <span className={compact ? 'hidden sm:inline' : undefined}>
            {isIOS ? 'Zum Home-Bildschirm' : 'PWA installieren'}
          </span>
        </button>

        {showGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="SparKüche als App installieren"
          >
            <div className="w-full max-w-sm rounded-2xl border border-[#F5EFF3]/12 bg-[#161119] p-5 text-[#F5EFF3]">
              <div className="flex items-start justify-between gap-2 border-b border-[#F5EFF3]/10 pb-3">
                <div>
                  <h3 className="text-base font-semibold">SparKüche als App nutzen</h3>
                  <p className="mt-0.5 text-xs text-[#A896A3]">
                    Offline-fähig mit Schnellzugriff auf Einkauf, Scanner und Koch-Modus.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label="Schließen"
                  className="rounded-lg border border-[#F5EFF3]/10 p-1 text-[#CFC1CB] hover:bg-[#1D1620]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {isIOS ? (
                <ol className="mt-4 space-y-2.5 text-xs text-[#CFC1CB]">
                  <li className="flex items-start gap-2">
                    <span className="font-semibold text-[#DE6B9C]">1.</span>
                    <span>
                      Unten in Safari auf{' '}
                      <span className="inline-flex items-center gap-1 font-semibold text-[#F5EFF3]">
                        <Share className="w-3.5 h-3.5" /> Teilen
                      </span>{' '}
                      tippen.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-semibold text-[#DE6B9C]">2.</span>
                    <span>
                      Nach unten scrollen und{' '}
                      <strong className="text-[#F5EFF3]">„Zum Home-Bildschirm“</strong> wählen.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-semibold text-[#DE6B9C]">3.</span>
                    <span>Mit „Hinzufügen“ bestätigen — App startet danach im Vollbild.</span>
                  </li>
                </ol>
              ) : (
                <ul className="mt-4 space-y-2 text-xs text-[#CFC1CB]">
                  <li>
                    <strong className="text-[#F5EFF3]">Chrome / Edge (Desktop &amp; Android):</strong> Im
                    Browser-Menü auf <strong className="text-[#F5EFF3]">„App installieren“</strong> bzw. das
                    Installations-Symbol in der Adressleiste klicken.
                  </li>
                  <li>
                    <strong className="text-[#F5EFF3]">Tipp:</strong> Nach der Installation unterstützt die App
                    Offline-Zugriff und Schnellaktionen per langem Druck aufs App-Symbol.
                  </li>
                </ul>
              )}

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-5 w-full rounded-lg bg-[#6D214F] py-2.5 text-xs font-semibold text-[#FAF5F8] hover:bg-[#822960]"
              >
                Verstanden
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const [queueSnap, setQueueSnap] = useState<{ count: number; syncing: boolean }>({
    count: 0,
    syncing: false,
  });

  useEffect(() => subscribeOfflineQueue(setQueueSnap), []);

  if (isOnline && queueSnap.count === 0 && !queueSnap.syncing) {
    return null;
  }

  return (
    <div
      role="status"
      className={`fixed bottom-16 sm:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl border bg-[#1D1620] px-3.5 py-2 text-xs font-medium shadow-lg tabular-nums ${
        !isOnline
          ? 'border-[#E4B45C]/40 text-[#F0CE86]'
          : 'border-[#6EC494]/40 text-[#6EC494]'
      }`}
    >
      {!isOnline ? (
        <>
          <WifiOff className="w-3.5 h-3.5 text-[#E4B45C]" />
          <span>
            {queueSnap.count > 0
              ? `Offline — ${queueSnap.count} Änderung(en) vorgemerkt`
              : 'Offline-Modus — lokale Änderungen werden gemerkt'}
          </span>
        </>
      ) : (
        <>
          <RefreshCw className={`w-3.5 h-3.5 text-[#6EC494] ${queueSnap.syncing ? 'animate-spin' : ''}`} />
          <span>
            {queueSnap.syncing
              ? `Synchronisiere ${queueSnap.count} Änderung(en) …`
              : `${queueSnap.count} Änderung(en) werden übertragen`}
          </span>
        </>
      )}
    </div>
  );
};
