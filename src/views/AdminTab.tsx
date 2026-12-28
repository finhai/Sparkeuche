import React from 'react';
import { Server, ShieldCheck } from 'lucide-react';
import { ServerAdminDashboard } from '../components/ServerAdminDashboard';
import type { AuthUser } from '../lib/api';

interface AdminTabProps {
  serverMode?: boolean;
  serverUser?: AuthUser | null;
  onOpenSettingsSystem?: () => void;
}

export const AdminTab: React.FC<AdminTabProps> = ({
  serverMode = false,
  serverUser = null,
  onOpenSettingsSystem,
}) => {
  if (serverMode) {
    return (
      <ServerAdminDashboard
        currentUser={serverUser}
        onOpenSettingsSystem={onOpenSettingsSystem}
      />
    );
  }

  return (
    <section className="rounded-2xl bg-[#1D1620] border border-[#F5EFF3]/10 p-6 max-w-xl space-y-4">
      <div className="space-y-1.5">
        <h1 className="font-serif text-2xl font-medium text-[#F5EFF3] inline-flex items-center gap-2.5">
          <ShieldCheck className="w-6 h-6 text-[#DE6B9C]" />
          Verwaltung
        </h1>
        <p className="text-sm text-[#CFC1CB] leading-relaxed">
          Die zentrale Verwaltung für Benutzerkonten, E-Mail-Einladungen, Rollen, Sicherheitsprotokolle und Heimserver-Diagnose ist nur auf deinem selbst gehosteten SparKüche-Server aktiv.
        </p>
      </div>
      <div className="rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-3.5 text-xs text-[#A896A3] inline-flex items-center gap-2">
        <Server className="w-4 h-4 text-[#DE6B9C] shrink-0" />
        <span>Im lokalen Browser-Modus sind keine Mehrbenutzer-Konten verbunden.</span>
      </div>
    </section>
  );
};
