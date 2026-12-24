import React, { useEffect } from 'react';
import {
  Camera,
  CalendarDays,
  Inbox,
  Link2,
  Monitor,
  Plus,
  ScanBarcode,
  Settings,
  ShoppingCart,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import type { TabKey } from '../lib/types';

export type QuickActionContext = 'home' | 'vorrat' | 'wochenplan' | 'angebote' | 'kochen' | 'budget' | 'inbox' | 'kalender' | 'einstellungen' | 'admin';

export interface QuickActionSheetProps {
  open: boolean;
  onClose: () => void;
  activeContext: QuickActionContext;
  inboxCount: number;
  isRealPhoneDevice: boolean;
  mode: 'desktop' | 'mobile';
  onScanBarcode: () => void;
  onOpenReceiptScan: () => void;
  onOpenProductPhoto: () => void;
  onOpenInbox: () => void;
  onQuickManualAdd?: () => void;
  onOpenCalendar?: () => void;
  onOpenLinkedDevices?: () => void;
  onOpenSettings?: () => void;
  onSwitchViewMode?: () => void;
  onOpenAdmin?: () => void;
}

interface ActionRowDef {
  id: string;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  highlight?: boolean;
  badge?: number;
}

function getManualAddMeta(ctx: QuickActionContext): { label: string; hint: string; icon: React.ComponentType<{ className?: string }> } {
  switch (ctx) {
    case 'wochenplan':
    case 'angebote':
      return {
        label: 'Auf die Einkaufsliste',
        hint: 'Artikel direkt eintippen & zuordnen',
        icon: ShoppingCart,
      };
    case 'budget':
      return {
        label: 'Ausgabe erfassen',
        hint: 'Kassenbetrag oder Einkauf buchen',
        icon: Wallet,
      };
    case 'kochen':
      return {
        label: 'Neues Gericht planen',
        hint: 'Rezepte durchsuchen oder anlegen',
        icon: Sparkles,
      };
    default:
      return {
        label: 'Manuell zum Vorrat',
        hint: 'Artikel ohne Barcode anlegen',
        icon: Plus,
      };
  }
}

export const QuickActionSheet: React.FC<QuickActionSheetProps> = ({
  open,
  onClose,
  activeContext,
  inboxCount,
  isRealPhoneDevice,
  mode,
  onScanBarcode,
  onOpenReceiptScan,
  onOpenProductPhoto,
  onOpenInbox,
  onQuickManualAdd,
  onOpenCalendar,
  onOpenLinkedDevices,
  onOpenSettings,
  onSwitchViewMode,
  onOpenAdmin,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const manualMeta = getManualAddMeta(activeContext);
  const preferBarcodeFirst =
    activeContext === 'vorrat' || activeContext === 'wochenplan' || activeContext === 'angebote';

  const scanActions: ActionRowDef[] = [
    {
      id: 'barcode',
      label: 'Barcode scannen',
      hint: isRealPhoneDevice
        ? 'EAN per Kamera · sofort im Vorrat oder prüfen'
        : 'EAN eintippen oder Barcode-Foto hochladen',
      icon: ScanBarcode,
      highlight: preferBarcodeFirst,
      onClick: () => {
        onClose();
        onScanBarcode();
      },
    },
    {
      id: 'receipt',
      label: isRealPhoneDevice ? 'Kassenbon oder Prospekt scannen' : 'Kassenbon / PDF-eBon hochladen',
      hint: isRealPhoneDevice
        ? 'Kamera-Scan · Preise & Vorrat automatisch lesen'
        : 'Foto, Scan oder PDF hochladen (Kamera nur am Handy)',
      icon: Camera,
      highlight: !preferBarcodeFirst,
      onClick: () => {
        onClose();
        onOpenReceiptScan();
      },
    },
    {
      id: 'photo',
      label: isRealPhoneDevice ? 'Produktfoto für Einkaufsliste' : 'Produktfoto aus Datei erkennen',
      hint: 'Artikel direkt anhand der Packung erkennen',
      icon: Sparkles,
      onClick: () => {
        onClose();
        onOpenProductPhoto();
      },
    },
  ];

  // Put Barcode first in Vorrat/Einkauf, or Receipt first on Heute/Budget/Kochen
  const orderedScanActions = preferBarcodeFirst
    ? scanActions
    : [scanActions[1], scanActions[0], scanActions[2]];

  if (onQuickManualAdd) {
    orderedScanActions.push({
      id: 'manual',
      label: manualMeta.label,
      hint: manualMeta.hint,
      icon: manualMeta.icon,
      onClick: () => {
        onClose();
        onQuickManualAdd();
      },
    });
  }

  const utilityLinks: ActionRowDef[] = [
    {
      id: 'inbox',
      label: inboxCount > 0 ? `Scan-Inbox öffnen` : 'Scan-Inbox',
      hint: inboxCount > 0 ? `${inboxCount} erfasste Scans warten auf Prüfung` : 'Alle hochgeladenen Bons & Entwürfe',
      icon: Inbox,
      badge: inboxCount,
      highlight: inboxCount > 0,
      onClick: () => {
        onClose();
        onOpenInbox();
      },
    },
  ];

  if (onOpenCalendar) {
    utilityLinks.push({
      id: 'calendar',
      label: 'Kalender & Reste',
      hint: 'Wochenübersicht & geplante Portionen',
      icon: CalendarDays,
      onClick: () => {
        onClose();
        onOpenCalendar();
      },
    });
  }

  if (onOpenLinkedDevices) {
    utilityLinks.push({
      id: 'devices',
      label: 'Verknüpfte Geräte',
      hint: 'Handy-Scanner koppeln & Sync prüfen',
      icon: Link2,
      onClick: () => {
        onClose();
        onOpenLinkedDevices();
      },
    });
  }

  if (onOpenSettings) {
    utilityLinks.push({
      id: 'settings',
      label: 'Einstellungen',
      hint: 'Küche, Märkte, Budget & Konto',
      icon: Settings,
      onClick: () => {
        onClose();
        onOpenSettings();
      },
    });
  }

  if (onSwitchViewMode) {
    utilityLinks.push({
      id: 'switch-view',
      label: mode === 'mobile' ? 'PC-Ansicht öffnen' : 'Handy-Ansicht öffnen',
      hint: mode === 'mobile' ? 'Große Mehrspalten-Oberfläche' : 'Kompakte Einhand-Bedienung',
      icon: Monitor,
      onClick: () => {
        onClose();
        onSwitchViewMode();
      },
    });
  }

  if (onOpenAdmin) {
    utilityLinks.push({
      id: 'admin',
      label: 'Verwaltung',
      hint: 'Konten, Einladungen & Serverstatus',
      icon: Settings,
      onClick: () => {
        onClose();
        onOpenAdmin();
      },
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Hinzufügen und Scannen"
    >
      <div
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-[#1D1620] border border-[#F5EFF3]/14 shadow-2xl overflow-hidden max-h-[88svh] flex flex-col pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3.5 border-b border-[#F5EFF3]/10 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-lg font-medium text-[#F5EFF3]">
              Hinzufügen &amp; Scannen
            </h2>
            <p className="text-xs text-[#A896A3]">
              {isRealPhoneDevice
                ? 'Kamera, Barcode & schnelle Einträge an einem Ort.'
                : 'Barcode-Eingabe, Beleg-Upload & schnelle Einträge.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="min-w-[44px] min-h-[44px] rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-3 space-y-3">
          <div className="space-y-1.5">
            {orderedScanActions.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.id}
                  type="button"
                  onClick={action.onClick}
                  className={`w-full min-h-[56px] px-3.5 py-2.5 rounded-xl border text-left flex items-center gap-3 transition-colors cursor-pointer ${
                    action.highlight
                      ? 'bg-[#6D214F]/28 border-[#C94B82]/55 hover:bg-[#6D214F]/40'
                      : 'bg-[#161119] border-[#F5EFF3]/10 hover:border-[#C94B82]/40 hover:bg-[#241B28]'
                  }`}
                >
                  <span
                    className={`w-10 h-10 rounded-lg inline-flex items-center justify-center shrink-0 ${
                      action.highlight ? 'bg-[#6D214F] text-[#F5EFF3]' : 'bg-[#241B28] text-[#DE6B9C]'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-[#F5EFF3] truncate">
                      {action.label}
                    </span>
                    <span className="block text-xs text-[#A896A3] truncate">
                      {action.hint}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="border-t border-[#F5EFF3]/10 pt-2.5 space-y-1">
            {utilityLinks.map((link) => {
              const Icon = link.icon;
              return (
                <button
                  key={link.id}
                  type="button"
                  onClick={link.onClick}
                  className={`w-full min-h-[46px] px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                    link.highlight
                      ? 'bg-[#6D214F]/20 text-[#F5EFF3] hover:bg-[#6D214F]/32'
                      : 'text-[#CFC1CB] hover:bg-[#241B28] hover:text-[#F5EFF3]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${link.highlight ? 'text-[#DE6B9C]' : 'text-[#A896A3]'}`} />
                    <span className="text-sm font-medium truncate">{link.label}</span>
                  </span>
                  {typeof link.badge === 'number' && link.badge > 0 ? (
                    <span className="text-xs font-semibold tabular-nums text-[#DE6B9C] shrink-0">
                      {link.badge} offen
                    </span>
                  ) : (
                    <span className="text-xs text-[#A896A3] truncate max-w-[45%] hidden sm:inline">
                      {link.hint}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

export function mapDesktopTabToQuickContext(tab: TabKey): QuickActionContext {
  return tab;
}
