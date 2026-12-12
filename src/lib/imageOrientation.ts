import type { DetectedScanType, QuarterTurn } from './types';

export interface NormalizedCapture {
  file: File;
  previewUrl: string;
  width: number;
  height: number;
  /** True when the browser decoded and already baked rotation into `file`. */
  bakedRotation: boolean;
}

export function normalizeQuarterTurn(deg: number): QuarterTurn {
  if (!Number.isFinite(deg)) return 0;
  const snapped = (((Math.round(deg / 90) * 90) % 360) + 360) % 360;
  if (snapped === 90 || snapped === 180 || snapped === 270) return snapped;
  return 0;
}

export function rotateClockwise(current: QuarterTurn): QuarterTurn {
  return normalizeQuarterTurn(current + 90);
}

export function readIsPortraitViewport(): boolean {
  if (typeof window === 'undefined') return true;
  if (typeof window.screen?.orientation?.type === 'string') {
    return window.screen.orientation.type.startsWith('portrait');
  }
  return window.innerHeight >= window.innerWidth;
}

/**
 * Computes rear-camera stream constraints oriented for comfortable one-handed
 * vertical (portrait) holding so mobile browsers do not force a rotated 16:9 crop.
 */
export function buildPortraitCameraConstraints(): MediaStreamConstraints {
  const portrait = readIsPortraitViewport();
  return {
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: portrait ? 1080 : 1920 },
      height: { ideal: portrait ? 1920 : 1080 },
      aspectRatio: { ideal: portrait ? 3 / 4 : 4 / 3 },
    },
    audio: false,
  };
}

/**
 * Returns a safe Tailwind-free scale factor helper (bucketed to static classes)
 * when displaying a rotated live video inside a portrait 3:4 viewfinder box so
 * sideways frames fill cleanly without cramped black bars.
 */
export function getRotatedVideoClass(rotation: QuarterTurn): string {
  if (rotation === 90) return 'rotate-90 scale-[1.34]';
  if (rotation === 180) return 'rotate-180';
  if (rotation === 270) return '-rotate-90 scale-[1.34]';
  return '';
}

function drawRotatedToCanvas(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  rotation: QuarterTurn,
  maxSide: number
): HTMLCanvasElement {
  const deg = normalizeQuarterTurn(rotation);
  const longest = Math.max(srcWidth, srcHeight, 1);
  const scale = longest > maxSide ? maxSide / longest : 1;
  const drawW = Math.max(1, Math.round(srcWidth * scale));
  const drawH = Math.max(1, Math.round(srcHeight * scale));
  const swap = deg === 90 || deg === 270;

  const canvas = document.createElement('canvas');
  canvas.width = swap ? drawH : drawW;
  canvas.height = swap ? drawW : drawH;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(source, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
  return canvas;
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Bild konnte nicht als JPEG gespeichert werden.'));
      },
      'image/jpeg',
      quality
    );
  });
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Bildformat im Browser nicht dekodierbar.'));
    img.src = url;
  });
}

function toJpegFileName(rawName: string): string {
  const base = (rawName || 'scan').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]+/g, '_');
  return `${base || 'scan'}.jpg`;
}

/**
 * Captures the current live `<video>` frame with any quarter-turn rotation baked
 * upright into pixel data so both preview thumbnails and server OCR are upright.
 */
export async function captureUprightVideoFrame(
  video: HTMLVideoElement,
  rotation: QuarterTurn = 0,
  maxSide = 1600,
  quality = 0.88
): Promise<NormalizedCapture> {
  const srcW = video.videoWidth;
  const srcH = video.videoHeight;
  if (!srcW || !srcH) {
    throw new Error('Kamerabild ist noch nicht bereit. Bitte kurz warten.');
  }
  const canvas = drawRotatedToCanvas(video, srcW, srcH, rotation, maxSide);
  const blob = await canvasToJpegBlob(canvas, quality);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = new File([blob], `aufnahme-${stamp}.jpg`, { type: 'image/jpeg' });
  const previewUrl = URL.createObjectURL(blob);
  return {
    file,
    previewUrl,
    width: canvas.width,
    height: canvas.height,
    bakedRotation: true,
  };
}

/**
 * Draws an upright rotated snapshot of a `<video>` frame onto a canvas for
 * barcode decoding when the user has tapped manual 90°/270° rotation.
 */
export function snapshotVideoToCanvas(
  video: HTMLVideoElement,
  rotation: QuarterTurn,
  maxSide = 1280
): HTMLCanvasElement | null {
  if (!video.videoWidth || !video.videoHeight) return null;
  return drawRotatedToCanvas(video, video.videoWidth, video.videoHeight, rotation, maxSide);
}

/**
 * Applies EXIF upright orientation (via `imageOrientation: 'from-image'`) plus an
 * optional clockwise quarter-turn rotation. If the browser cannot decode the format
 * natively (e.g. HEIC on non-Safari browsers), returns the original file untouched
 * with `bakedRotation: false` so the self-hosted server rotates it via Pillow.
 */
export async function normalizeAndRotateImageFile(
  file: File,
  rotation: QuarterTurn = 0,
  maxSide = 1800,
  quality = 0.88
): Promise<NormalizedCapture> {
  const deg = normalizeQuarterTurn(rotation);

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      try {
        const canvas = drawRotatedToCanvas(bitmap, bitmap.width, bitmap.height, deg, maxSide);
        const blob = await canvasToJpegBlob(canvas, quality);
        const normalizedFile = new File([blob], toJpegFileName(file.name), { type: 'image/jpeg' });
        return {
          file: normalizedFile,
          previewUrl: URL.createObjectURL(blob),
          width: canvas.width,
          height: canvas.height,
          bakedRotation: true,
        };
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall through to HTMLImageElement decoder below
    }
  }

  const rawUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(rawUrl);
    const canvas = drawRotatedToCanvas(
      img,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      deg,
      maxSide
    );
    const blob = await canvasToJpegBlob(canvas, quality);
    URL.revokeObjectURL(rawUrl);
    const normalizedFile = new File([blob], toJpegFileName(file.name), { type: 'image/jpeg' });
    return {
      file: normalizedFile,
      previewUrl: URL.createObjectURL(blob),
      width: canvas.width,
      height: canvas.height,
      bakedRotation: true,
    };
  } catch {
    return {
      file,
      previewUrl: rawUrl,
      width: 0,
      height: 0,
      bakedRotation: false,
    };
  }
}

const RECEIPT_NAME_RE = /(kassenbon|kassenzettel|receipt|quittung|rechnung|beleg|\bbon\b)/i;
const FLYER_NAME_RE = /(prospekt|flyer|angebot|werbung|handzettel|sale|rabatt|deal|goasia|go-asia)/i;
const PRODUCT_NAME_RE = /(kuehlschrank|kühlschrank|vorrat|produkt|packung|regal|obst|gemuese|gemüse|einkauf|pantry)/i;

const KNOWN_STORE_PATTERNS: Array<[RegExp, string]> = [
  [/go[\s_-]?asia/i, 'Go Asia'],
  [/rewe/i, 'Rewe'],
  [/aldi[\s_-]?s(ue|ü)d/i, 'Aldi Süd'],
  [/aldi[\s_-]?nord/i, 'Aldi Nord'],
  [/lidl/i, 'Lidl'],
  [/penny/i, 'Penny'],
  [/edeka/i, 'Edeka'],
  [/kaufland/i, 'Kaufland'],
  [/netto/i, 'Netto'],
  [/rossmann/i, 'Rossmann'],
  [/\bdm\b/i, 'dm'],
];

/**
 * Deterministic preview-mode heuristic used only when no local Ollama server is connected.
 */
export function classifyPreviewScan(
  fileName: string,
  width = 0,
  height = 0,
  hintStore = ''
): { scanType: DetectedScanType; detectedStore: string } {
  let detectedStore = hintStore.trim();
  if (!detectedStore) {
    for (const [pattern, label] of KNOWN_STORE_PATTERNS) {
      if (pattern.test(fileName)) {
        detectedStore = label;
        break;
      }
    }
  }
  if (RECEIPT_NAME_RE.test(fileName)) {
    return { scanType: 'receipt', detectedStore };
  }
  if (FLYER_NAME_RE.test(fileName)) {
    return { scanType: 'flyer', detectedStore };
  }
  if (PRODUCT_NAME_RE.test(fileName)) {
    return { scanType: 'product', detectedStore };
  }
  if (width > 0 && height > 0 && height / width >= 1.65) {
    return { scanType: 'receipt', detectedStore };
  }
  return { scanType: 'product', detectedStore };
}

export function formatDetectedScanLabel(scanType: DetectedScanType): string {
  if (scanType === 'receipt') return 'Kassenbon';
  if (scanType === 'flyer') return 'Prospekt / Angebot';
  return 'Vorrat / Produktfoto';
}
