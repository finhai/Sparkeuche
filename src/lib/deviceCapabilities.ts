export interface DeviceCapabilityEnv {
  userAgent?: string;
  maxTouchPoints?: number;
  coarsePointer?: boolean;
  hoverNone?: boolean;
  anyFinePointer?: boolean;
  isSecureContext?: boolean;
}

const MOBILE_UA_RE =
  /\b(?:iphone|ipod|ipad|android|windows phone|blackberry|bb10|mobile|webos|opera mini|iemobile)\b/i;

const DESKTOP_ONLY_UA_RE =
  /\b(?:windows nt|macintosh|mac os x|cros|linux x86_64|x11)\b/i;

function readBrowserEnv(): DeviceCapabilityEnv {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {};
  }
  const mm = typeof window.matchMedia === 'function' ? window.matchMedia.bind(window) : null;
  return {
    userAgent: navigator.userAgent || '',
    maxTouchPoints: typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0,
    coarsePointer: mm ? mm('(pointer: coarse)').matches : false,
    hoverNone: mm ? mm('(hover: none)').matches : false,
    anyFinePointer: mm ? mm('(any-pointer: fine)').matches : false,
    isSecureContext: Boolean(window.isSecureContext),
  };
}

/**
 * Erkennt ausschließlich echte Smartphones/Tablets mit mobiler Touch-Bedienung.
 * Viewport-Breite oder der manuelle „Handy"-Umschalter im Header werden bewusst ignoriert,
 * damit ein PC-Browser (auch in der Handy-Vorschau) niemals eine Live-Kamera öffnet.
 */
export function detectRealPhoneCameraDevice(env?: DeviceCapabilityEnv): boolean {
  const e = env ?? readBrowserEnv();
  const ua = (e.userAgent || '').trim();
  const touchPoints = e.maxTouchPoints ?? 0;
  const coarse = Boolean(e.coarsePointer);
  const hoverNone = Boolean(e.hoverNone);
  const hasAnyFine = Boolean(e.anyFinePointer);

  if (!ua && !coarse && touchPoints <= 0) {
    return false;
  }

  // iPadOS 13+ meldet sich im UA teils als Macintosh, besitzt aber Multitouch + coarse/no-hover
  const isIpadDesktopMask =
    /\bmacintosh\b/i.test(ua) && touchPoints > 1 && coarse && hoverNone;
  if (isIpadDesktopMask) {
    return true;
  }

  const isMobileUa = MOBILE_UA_RE.test(ua);
  const isDesktopOnlyUa = DESKTOP_ONLY_UA_RE.test(ua) && !isMobileUa;

  // Klassischer PC / Laptop (inkl. Touch-Notebooks mit Maus oder DevTools-Resize)
  if (isDesktopOnlyUa) {
    return false;
  }

  // Echtes Mobilgerät: mobiler UA + Touch/Coarse-Pointer (oder zumindest nicht nur Desktop-Maus)
  if (isMobileUa) {
    if (touchPoints > 0 || coarse || hoverNone) return true;
    // Fallback für mobile WebViews ohne maxTouchPoints, solange kein reines Fine-Pointer-Setup aktiv ist
    return !hasAnyFine;
  }

  // Unbekannter UA (z. B. stark reduzierter Privacy-UA): nur erlauben, wenn eindeutig reines Touch-Gerät
  return coarse && hoverNone && touchPoints > 0 && !hasAnyFine;
}

export function isRealMobilePhoneDevice(): boolean {
  return detectRealPhoneCameraDevice();
}
