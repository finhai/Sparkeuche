import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { AppErrorBoundary } from './components/AppErrorBoundary.tsx';
import { installGlobalErrorHandlers, recordCrashEvent } from './lib/crashRecovery.ts';
import { registerPwaUpdateHandler } from './lib/pwaUpdates.ts';
import './index.css';

if (typeof window !== 'undefined') {
  installGlobalErrorHandlers();
  if (import.meta.env.PROD) {
    try {
      const updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          registerPwaUpdateHandler(() => updateSW(true));
        },
        onRegisterError(err) {
          recordCrashEvent('sw.register', err);
        },
      });
    } catch (err) {
      recordCrashEvent('sw.init', err);
    }
  } else if ('serviceWorker' in navigator) {
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
  }
}

const rootEl =
  document.getElementById('root') ??
  (() => {
    const fallback = document.createElement('div');
    fallback.id = 'root';
    document.body.appendChild(fallback);
    return fallback;
  })();

createRoot(rootEl).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
