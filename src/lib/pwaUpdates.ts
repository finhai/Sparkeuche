type UpdateListener = (available: boolean) => void;

let updateAvailable = false;
let applyUpdateFn: (() => Promise<void> | void) | null = null;
const listeners = new Set<UpdateListener>();

function notify(): void {
  for (const listener of listeners) {
    listener(updateAvailable);
  }
}

export function registerPwaUpdateHandler(fn: () => Promise<void> | void): void {
  applyUpdateFn = fn;
  updateAvailable = true;
  notify();
}

export function isPwaUpdateAvailable(): boolean {
  return updateAvailable;
}

export function subscribePwaUpdate(listener: UpdateListener): () => void {
  listeners.add(listener);
  listener(updateAvailable);
  return () => {
    listeners.delete(listener);
  };
}

export function dismissPwaUpdate(): void {
  updateAvailable = false;
  notify();
}

export async function applyPwaUpdate(): Promise<void> {
  const fn = applyUpdateFn;
  updateAvailable = false;
  notify();
  if (fn) {
    await fn();
  } else if (typeof window !== 'undefined') {
    window.location.reload();
  }
}
