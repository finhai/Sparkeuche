import React from 'react';
import {
  extractErrorMessage,
  isChunkLoadError,
  recordCrashEvent,
  repairCorruptedLocalStorage,
  resetAllLocalRecoveryCaches,
  tryRecoverFromChunkError,
} from '../lib/crashRecovery';

interface AppErrorBoundaryState {
  hasError: boolean;
  message: string;
  isChunkError: boolean;
  repairMessage: string;
}

interface AppErrorBoundaryProps {
  children: React.ReactNode;
  sectionTitle?: string;
  onReset?: () => void;
  onFallbackNavigate?: () => void;
}

export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
      isChunkError: false,
      repairMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): Partial<AppErrorBoundaryState> {
    const chunk = isChunkLoadError(error);
    return {
      hasError: true,
      isChunkError: chunk,
      message: chunk
        ? 'Ein Bereich der App wurde aktualisiert und muss kurz neu geladen werden.'
        : extractErrorMessage(error, 'Unbekannter Anwendungsfehler.'),
      repairMessage: '',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    const scope = this.props.sectionTitle ? `boundary:${this.props.sectionTitle}` : 'boundary:root';
    recordCrashEvent(scope, error);
    console.error(`[SparKüche ${scope}]`, error, info.componentStack);
    tryRecoverFromChunkError(error);
  }

  render() {
    if (this.state.hasError) {
      if (this.props.sectionTitle) {
        return (
          <div className="rounded-xl border border-[#E66A6A]/35 bg-[#1D1620] p-5 space-y-3 text-[#F5EFF3]">
            <h2 className="text-sm font-semibold text-[#F5EFF3]">
              {this.props.sectionTitle}: Ansicht konnte nicht geladen werden
            </h2>
            <p className="text-xs text-[#CFC1CB] break-words">
              {this.state.message}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, message: '', isChunkError: false, repairMessage: '' });
                  this.props.onReset?.();
                }}
                className="h-8 px-3.5 rounded-lg bg-[#C94B82] text-xs font-semibold text-white hover:bg-[#B63E73] cursor-pointer"
              >
                Erneut versuchen
              </button>
              {this.props.onFallbackNavigate && (
                <button
                  type="button"
                  onClick={() => {
                    this.setState({ hasError: false, message: '', isChunkError: false, repairMessage: '' });
                    this.props.onFallbackNavigate?.();
                  }}
                  className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                >
                  Zur Übersicht
                </button>
              )}
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 text-xs text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
              >
                Seite neu laden
              </button>
            </div>
          </div>
        );
      }

      return (
        <div className="min-h-screen bg-[#120F14] text-[#F5EFF3] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl border border-[#E66A6A]/35 bg-[#1D1620] p-6 space-y-4">
            <h1 className="text-lg font-semibold text-[#F5EFF3]">
              Etwas ist schiefgelaufen
            </h1>
            <p className="text-xs text-[#CFC1CB] break-words">
              {this.state.message}
            </p>
            {this.state.repairMessage && (
              <p className="text-xs text-[#6EC494]">{this.state.repairMessage}</p>
            )}
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full rounded-lg bg-[#C94B82] py-2.5 text-xs font-semibold text-white hover:bg-[#B63E73] cursor-pointer"
              >
                Neu laden
              </button>
              {!this.state.isChunkError && (
                <button
                  type="button"
                  onClick={() => {
                    const { removed } = repairCorruptedLocalStorage();
                    if (removed.length === 0) {
                      resetAllLocalRecoveryCaches();
                    }
                    this.setState({
                      repairMessage: 'Lokaler Zwischenspeicher repariert. Lade neu …',
                    });
                    window.setTimeout(() => window.location.reload(), 200);
                  }}
                  className="w-full rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 py-2 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                >
                  Lokalen Cache reparieren &amp; neu starten
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
