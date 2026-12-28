import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { AppErrorBoundary } from './components/AppErrorBoundary.tsx';
import { installGlobalErrorHandlers, recordCrashEvent } from './lib/crashRecovery.ts';
import './index.css';

if (typeof window !== 'undefined') {
  installGlobalErrorHandlers();
  if (import.meta.env.PROD) {
    try {
      // autoUpdate + skipWaiting + clientsClaim eliminates the sticky "App aktualisieren" loop.
      // Also flush any legacy waiting SW left over from earlier `prompt`-mode builds on load.
      const hadController = Boolean(navigator.serviceWorker?.controller);
      registerSW({
        immediate: true,
        onRegisteredSW(_swUrl, registration) {
          if (!registration) return;
          if (registration.waiting && hadController) {
            registration.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
          // Check quietly once on load so the next navigation already picks up fresh assets.
          void registration.update().catch(() => {});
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
