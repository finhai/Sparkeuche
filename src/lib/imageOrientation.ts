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

export interface ReceiptEnhancementResult extends NormalizedCapture {
  detectedBluePaper: boolean;
}

function detectBluePaperCast(data: Uint8ClampedArray, width: number, height: number): boolean {
  const step = Math.max(2, Math.floor(Math.min(width, height) / 140));
  let samples = 0;
  let sumBMinusR = 0;
  let sumB = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      // Focus on brighter paper pixels rather than ink or dark table edges
      if (b >= 70 && b >= g - 8) {
        sumBMinusR += b - r;
        sumB += b;
        samples += 1;
      }
    }
  }
  if (samples < 25) return false;
  return sumBMinusR / samples >= 6 && sumB / samples >= 95;
}

/**
 * Enhances low-contrast thermal receipts — especially EDEKA/Netto Blue4est®
 * writable blue-grey eco-thermal paper — using pure Canvas 2D:
 * 1) Red/Green-weighted grayscale (suppresses blue paper tint)
 * 2) Integral-image local flat-field illumination correction (removes shadows/creases)
 * 3) Ink-darkening gamma + light background clamp + subtle 3x3 unsharp mask
 */
export function enhanceReceiptCanvas(canvas: HTMLCanvasElement): { detectedBluePaper: boolean } {
  const ctx = canvas.getContext('2d');
  if (!ctx || canvas.width < 8 || canvas.height < 8) {
    return { detectedBluePaper: false };
  }

  const w = canvas.width;
  const h = canvas.height;
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const n = w * h;
  const detectedBluePaper = detectBluePaperCast(data, w, h);

  const rw = detectedBluePaper ? 0.56 : 0.42;
  const gw = detectedBluePaper ? 0.34 : 0.43;
  const bw = detectedBluePaper ? 0.1 : 0.15;

  const lum = new Uint8Array(n);
  const stride = w + 1;
  // Float64 avoids overflow at any dimension while keeping fast cumulative sums
  const sat = new Float64Array(stride * (h + 1));

  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const rowOff = y * w;
    const satRow = (y + 1) * stride;
    const satPrev = y * stride;
    for (let x = 0; x < w; x++) {
      const p = (rowOff + x) * 4;
      const v = Math.min(255, Math.max(0, Math.round(rw * data[p] + gw * data[p + 1] + bw * data[p + 2])));
      lum[rowOff + x] = v;
      rowSum += v;
      sat[satRow + x + 1] = satPrev > 0 || y > 0 ? sat[satPrev + x + 1] + rowSum : rowSum;
    }
  }

  const radius = Math.max(12, Math.min(34, Math.round(Math.min(w, h) * 0.028)));
  const flat = new Uint8Array(n);

  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    const satTop = y0 * stride;
    const satBot = (y1 + 1) * stride;
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const localSum = sat[satBot + x1 + 1] - sat[satTop + x1 + 1] - sat[satBot + x0] + sat[satTop + x0];
      const localBg = Math.max(46, (localSum / area) * 1.07);
      const norm = Math.min(1, (lum[rowOff + x] * 0.99) / localBg);
      let out: number;
      if (norm >= 0.91) {
        out = 255;
      } else {
        out = Math.round(Math.pow(norm / 0.91, 1.38) * 242);
      }
      flat[rowOff + x] = out < 0 ? 0 : out > 255 ? 255 : out;
    }
  }

  // Subtle 3x3 unsharp mask to sharpen broken thermal dot-matrix characters
  for (let y = 0; y < h; y++) {
    const yUp = y > 0 ? y - 1 : 0;
    const yDn = y < h - 1 ? y + 1 : h - 1;
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const xL = x > 0 ? x - 1 : 0;
      const xR = x < w - 1 ? x + 1 : w - 1;
      const center = flat[rowOff + x];
      const blur =
        (flat[yUp * w + xL] +
          flat[yUp * w + x] +
          flat[yUp * w + xR] +
          flat[rowOff + xL] +
          center +
          flat[rowOff + xR] +
          flat[yDn * w + xL] +
          flat[yDn * w + x] +
          flat[yDn * w + xR]) /
        9;
      let sharp = Math.round(center + 0.42 * (center - blur));
      if (sharp > 236) sharp = 255;
      if (sharp < 0) sharp = 0;
      const p = (rowOff + x) * 4;
      data[p] = sharp;
      data[p + 1] = sharp;
      data[p + 2] = sharp;
      data[p + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return { detectedBluePaper };
}

/**
 * Captures the current live `<video>` frame with any quarter-turn rotation baked
 * upright into pixel data so both preview thumbnails and server OCR are upright.
 */
export async function captureUprightVideoFrame(
  video: HTMLVideoElement,
  rotation: QuarterTurn = 0,
  maxSide = 1800,
  quality = 0.89,
  enhanceReceipt = false
): Promise<ReceiptEnhancementResult> {
  const srcW = video.videoWidth;
  const srcH = video.videoHeight;
  if (!srcW || !srcH) {
    throw new Error('Kamerabild ist noch nicht bereit. Bitte kurz warten.');
  }
  const effectiveMax = enhanceReceipt ? Math.max(maxSide, 2400) : maxSide;
  const effectiveQuality = enhanceReceipt ? Math.max(quality, 0.91) : quality;
  const canvas = drawRotatedToCanvas(video, srcW, srcH, rotation, effectiveMax);
  const { detectedBluePaper } = enhanceReceipt ? enhanceReceiptCanvas(canvas) : { detectedBluePaper: false };
  const blob = await canvasToJpegBlob(canvas, effectiveQuality);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = new File([blob], `${enhanceReceipt ? 'bon' : 'aufnahme'}-${stamp}.jpg`, {
    type: 'image/jpeg',
  });
  const previewUrl = URL.createObjectURL(blob);
  return {
    file,
    previewUrl,
    width: canvas.width,
    height: canvas.height,
    bakedRotation: true,
    detectedBluePaper,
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
  quality = 0.88,
  enhanceReceipt = false
): Promise<ReceiptEnhancementResult> {
  const deg = normalizeQuarterTurn(rotation);
  const effectiveMax = enhanceReceipt ? Math.max(maxSide, 2400) : maxSide;
  const effectiveQuality = enhanceReceipt ? Math.max(quality, 0.91) : quality;

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      try {
        const canvas = drawRotatedToCanvas(bitmap, bitmap.width, bitmap.height, deg, effectiveMax);
        const { detectedBluePaper } = enhanceReceipt
          ? enhanceReceiptCanvas(canvas)
          : { detectedBluePaper: false };
        const blob = await canvasToJpegBlob(canvas, effectiveQuality);
        const normalizedFile = new File([blob], toJpegFileName(file.name), { type: 'image/jpeg' });
        return {
          file: normalizedFile,
          previewUrl: URL.createObjectURL(blob),
          width: canvas.width,
          height: canvas.height,
          bakedRotation: true,
          detectedBluePaper,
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
      effectiveMax
    );
    const { detectedBluePaper } = enhanceReceipt ? enhanceReceiptCanvas(canvas) : { detectedBluePaper: false };
    const blob = await canvasToJpegBlob(canvas, effectiveQuality);
    URL.revokeObjectURL(rawUrl);
    const normalizedFile = new File([blob], toJpegFileName(file.name), { type: 'image/jpeg' });
    return {
      file: normalizedFile,
      previewUrl: URL.createObjectURL(blob),
      width: canvas.width,
      height: canvas.height,
      bakedRotation: true,
      detectedBluePaper,
    };
  } catch {
    return {
      file,
      previewUrl: rawUrl,
      width: 0,
      height: 0,
      bakedRotation: false,
      detectedBluePaper: false,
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
