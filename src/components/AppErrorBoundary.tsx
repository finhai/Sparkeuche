import React from 'react';

interface AppErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  AppErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Unbekannter Anwendungsfehler.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#120F14] text-[#F5EFF3] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl border border-[#E66A6A]/35 bg-[#1D1620] p-6 space-y-4">
            <h1 className="text-lg font-semibold text-[#F5EFF3]">
              Etwas ist schiefgelaufen
            </h1>
            <p className="text-xs text-[#CFC1CB] break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full rounded-lg bg-[#C94B82] py-2.5 text-xs font-semibold text-white hover:bg-[#B63E73]"
            >
              Neu laden
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
