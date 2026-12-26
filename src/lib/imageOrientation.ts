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
      width: { ideal: portrait ? 1440 : 2160 },
      height: { ideal: portrait ? 2160 : 1440 },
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

/**
 * Selects the closest static Tailwind aspect-ratio frame matching the live
 * camera stream or captured photo so the viewfinder shows the full sensor
 * without black letterbox bars or cropped edges on iOS and Android.
 */
export function getCameraFrameClass(width: number, height: number): string {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return 'w-full aspect-[4/3] max-h-[46svh]';
  }
  const ratio = width / height;
  if (ratio >= 1.62) return 'w-full aspect-video max-h-[46svh]';
  if (ratio >= 1.41) return 'w-full aspect-[3/2] max-h-[46svh]';
  if (ratio >= 1.15) return 'w-full aspect-[4/3] max-h-[46svh]';
  if (ratio >= 0.88) return 'h-[38svh] aspect-square max-w-full';
  if (ratio >= 0.7) return 'h-[44svh] aspect-[3/4] max-w-full';
  return 'h-[46svh] aspect-[9/16] max-w-full';
}

export const RECEIPT_MAX_SIDE = 1600;
export const RECEIPT_MAX_PIXELS = 2_000_000;
export const RECEIPT_MAX_WIDTH = 1280;
export const RECEIPT_MAX_HEIGHT = 4800;
export const RECEIPT_TALL_MAX_PIXELS = 5_500_000;
export const MAX_SCAN_INPUT_BYTES = 25 * 1024 * 1024;
export const MIN_RECEIPT_FILL_WIDTH_RATIO = 0.44;
export const MIN_RECEIPT_CAPTURE_WIDTH_PX = 360;
export const MIN_RECEIPT_SHARPNESS_SCORE = 5.6;

export interface DocumentBoundsBox {
  /** Normalized coordinates (0..1000) matching SVG viewBox="0 0 1000 1000" */
  x: number;
  y: number;
  w: number;
  h: number;
}

export type FramingQuality =
  | 'good'
  | 'too_far'
  | 'blurry'
  | 'low_contrast'
  | 'clipped'
  | 'none';

export interface DocumentDetectionResult {
  found: boolean;
  box: DocumentBoundsBox | null;
  areaFraction: number;
  fillWidthRatio: number;
  fillHeightRatio: number;
  clippedEdges: { left: boolean; right: boolean; top: boolean; bottom: boolean };
  sharpnessScore: number;
  brightnessScore: number;
  quality: FramingQuality;
  hint: string;
}

export function computeBoundedCanvasSize(
  srcWidth: number,
  srcHeight: number,
  maxSide: number,
  maxPixels = RECEIPT_MAX_PIXELS
): { width: number; height: number } {
  const safeW = Math.max(1, srcWidth);
  const safeH = Math.max(1, srcHeight);
  const longest = Math.max(safeW, safeH);
  let scale = longest > maxSide ? maxSide / longest : 1;
  const scaledPixels = safeW * scale * (safeH * scale);
  if (maxPixels > 0 && scaledPixels > maxPixels) {
    scale *= Math.sqrt(maxPixels / scaledPixels);
  }
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

/**
 * Keeps tall receipt photos crisp across their width (up to 1280 px) while allowing
 * vertical length up to 4800 px before server-side overlap tiling, instead of crushing
 * a 50-item receipt's width down by clamping its height to 1600 px.
 */
export function computeBoundedReceiptSize(
  srcWidth: number,
  srcHeight: number,
  maxWidth = RECEIPT_MAX_WIDTH,
  maxHeight = RECEIPT_MAX_HEIGHT,
  maxPixels = RECEIPT_TALL_MAX_PIXELS
): { width: number; height: number } {
  const safeW = Math.max(1, srcWidth);
  const safeH = Math.max(1, srcHeight);
  if (safeH <= safeW * 1.15) {
    return computeBoundedCanvasSize(safeW, safeH, RECEIPT_MAX_SIDE, RECEIPT_MAX_PIXELS);
  }
  let scale = 1;
  if (safeW > maxWidth) scale = Math.min(scale, maxWidth / safeW);
  if (safeH > maxHeight) scale = Math.min(scale, maxHeight / safeH);
  const scaledPixels = safeW * scale * (safeH * scale);
  if (maxPixels > 0 && scaledPixels > maxPixels) {
    scale *= Math.sqrt(maxPixels / scaledPixels);
  }
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

function drawRotatedToCanvas(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  rotation: QuarterTurn,
  maxSide: number,
  maxPixels = RECEIPT_MAX_PIXELS,
  receiptMode = false
): HTMLCanvasElement {
  const deg = normalizeQuarterTurn(rotation);
  const swap = deg === 90 || deg === 270;
  const uprightW = swap ? srcHeight : srcWidth;
  const uprightH = swap ? srcWidth : srcHeight;
  const boundedUpright = receiptMode
    ? computeBoundedReceiptSize(uprightW, uprightH, Math.min(RECEIPT_MAX_WIDTH, maxSide))
    : computeBoundedCanvasSize(uprightW, uprightH, maxSide, maxPixels);
  const drawW = swap ? boundedUpright.height : boundedUpright.width;
  const drawH = swap ? boundedUpright.width : boundedUpright.height;

  const canvas = document.createElement('canvas');
  canvas.width = boundedUpright.width;
  canvas.height = boundedUpright.height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(source, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
  return canvas;
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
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

export interface CapturePairResult {
  raw: NormalizedCapture;
  active: ReceiptEnhancementResult;
  enhanced: boolean;
  blurry?: boolean;
  sharpnessScore?: number;
  bounds?: DocumentDetectionResult;
  cropped?: boolean;
  tooFar?: boolean;
  tooSmall?: boolean;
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

function isAlreadyMonochromeReceipt(data: Uint8ClampedArray, width: number, height: number): boolean {
  const step = Math.max(2, Math.floor(Math.min(width, height) / 120));
  let total = 0;
  let nearGray = 0;
  let extremeBw = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      total += 1;
      if (Math.max(Math.abs(r - g), Math.abs(g - b), Math.abs(r - b)) <= 8) {
        nearGray += 1;
      }
      const lum = (r + g + b) / 3;
      if (lum >= 232 || lum <= 55) {
        extremeBw += 1;
      }
    }
  }
  if (total < 25) return false;
  return nearGray / total >= 0.94 && extremeBw / total >= 0.72;
}

export function computeEnhancedThermalLum(norm: number): number {
  if (!Number.isFinite(norm) || norm >= 0.92) return 255;
  if (norm <= 0.52) return 0;
  const t = (norm - 0.52) / 0.4;
  const out = Math.round(Math.pow(t, 1.85) * 232);
  return out < 0 ? 0 : out > 255 ? 255 : out;
}

/**
 * Enhances low-contrast thermal receipts — especially EDEKA/Netto Blue4est®
 * writable blue-grey eco-thermal paper — using pure Canvas 2D:
 * 1) Red/Green-weighted grayscale (suppresses blue paper tint)
 * 2) Integral-image local flat-field illumination correction (removes shadows/creases)
 * 3) Ink-darkening contrast stretch + light background clamp + subtle 3x3 unsharp mask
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

  if (isAlreadyMonochromeReceipt(data, w, h)) {
    return { detectedBluePaper: false };
  }

  const detectedBluePaper = detectBluePaperCast(data, w, h);

  const rw = detectedBluePaper ? 0.56 : 0.42;
  const gw = detectedBluePaper ? 0.34 : 0.43;
  const bw = detectedBluePaper ? 0.1 : 0.15;

  const lum = new Uint8Array(n);
  const stride = w + 1;
  // Uint32 supports up to ~16.8M pixels at value 255 without overflow (half the RAM of Float64Array)
  const sat = new Uint32Array(stride * (h + 1));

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
      sat[satRow + x + 1] = sat[satPrev + x + 1] + rowSum;
    }
  }

  const radius = Math.max(20, Math.min(68, Math.round(Math.min(w, h) * 0.052)));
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
      const localBg = Math.max(72, (localSum / area) * 1.05);
      const norm = Math.min(1, lum[rowOff + x] / localBg);
      flat[rowOff + x] = computeEnhancedThermalLum(norm);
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
      let sharp = Math.round(center + 0.38 * (center - blur));
      if (sharp > 240) sharp = 255;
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

async function buildCapturePairFromCanvas(
  canvas: HTMLCanvasElement,
  fileName: string,
  opts: {
    enhanceReceipt: boolean;
    rawQuality: number;
    enhancedQuality: number;
    /** Optional uncropped upright canvas saved as `raw` so auto-crop never discards receipt edges. */
    uncroppedRawCanvas?: HTMLCanvasElement | null;
  }
): Promise<CapturePairResult> {
  const width = canvas.width;
  const height = canvas.height;
  const rawSource = opts.uncroppedRawCanvas && opts.uncroppedRawCanvas !== canvas ? opts.uncroppedRawCanvas : canvas;
  try {
    const rawBlob = await canvasToJpegBlob(rawSource, opts.rawQuality);
    const rawFile = new File([rawBlob], fileName, { type: 'image/jpeg' });
    const rawPreviewUrl = URL.createObjectURL(rawBlob);
    const rawCapture: NormalizedCapture = {
      file: rawFile,
      previewUrl: rawPreviewUrl,
      width: rawSource.width,
      height: rawSource.height,
      bakedRotation: true,
    };

    if (!opts.enhanceReceipt) {
      return {
        raw: rawCapture,
        active: { ...rawCapture, detectedBluePaper: false },
        enhanced: false,
      };
    }

    let detectedBluePaper = false;
    try {
      detectedBluePaper = enhanceReceiptCanvas(canvas).detectedBluePaper;
    } catch {
      return {
        raw: rawCapture,
        active: { ...rawCapture, detectedBluePaper: false },
        enhanced: false,
      };
    }
    const enhBlob = await canvasToJpegBlob(canvas, opts.enhancedQuality);
    const enhFile = new File([enhBlob], fileName, { type: 'image/jpeg' });
    const enhPreviewUrl = URL.createObjectURL(enhBlob);
    return {
      raw: rawCapture,
      active: {
        file: enhFile,
        previewUrl: enhPreviewUrl,
        width,
        height,
        bakedRotation: true,
        detectedBluePaper,
      },
      enhanced: true,
    };
  } finally {
    if (opts.uncroppedRawCanvas && opts.uncroppedRawCanvas !== canvas) {
      releaseCanvas(opts.uncroppedRawCanvas);
    }
    releaseCanvas(canvas);
  }
}

export function measureCanvasSharpness(canvas: HTMLCanvasElement): { blurry: boolean; score: number } {
  const ctx = canvas.getContext('2d');
  if (!ctx || canvas.width < 32 || canvas.height < 32) {
    return { blurry: false, score: 100 };
  }
  const sampleW = Math.min(360, canvas.width);
  const sampleH = Math.min(360, canvas.height);
  const sx = Math.max(0, Math.floor((canvas.width - sampleW) / 2));
  const sy = Math.max(0, Math.floor((canvas.height - sampleH) / 2));
  const img = ctx.getImageData(sx, sy, sampleW, sampleH).data;
  let edgeEnergy = 0;
  let count = 0;
  for (let y = 1; y < sampleH - 1; y += 2) {
    for (let x = 1; x < sampleW - 1; x += 2) {
      const idx = (y * sampleW + x) * 4;
      const c = img[idx + 1];
      const r = img[idx + 5];
      const d = img[((y + 1) * sampleW + x) * 4 + 1];
      const lap = Math.abs(c - r) + Math.abs(c - d);
      edgeEnergy += lap;
      count += 1;
    }
  }
  const score = count > 0 ? Math.round((edgeEnergy / count) * 10) / 10 : 100;
  return { blurry: score < MIN_RECEIPT_SHARPNESS_SCORE, score };
}

function findLongestContiguousSpan(flags: Uint8Array, len: number, maxGap = 2): [number, number] | null {
  let bestStart = -1;
  let bestEnd = -1;
  let bestLen = 0;
  let curStart = -1;
  let gap = 0;

  for (let i = 0; i < len; i += 1) {
    if (flags[i]) {
      if (curStart === -1) curStart = i;
      gap = 0;
      const effectiveLen = i - curStart + 1;
      if (effectiveLen > bestLen) {
        bestLen = effectiveLen;
        bestStart = curStart;
        bestEnd = i;
      }
    } else if (curStart !== -1) {
      gap += 1;
      if (gap > maxGap) {
        curStart = -1;
        gap = 0;
      }
    }
  }
  if (bestStart < 0 || bestEnd <= bestStart) return null;
  // Trim trailing gap pixels
  while (bestEnd > bestStart && !flags[bestEnd]) bestEnd -= 1;
  return bestEnd > bestStart ? [bestStart, bestEnd] : null;
}

/**
 * Pure pixel-buffer detector for receipt paper / foreground object outlines & framing quality.
 * Works on a downsampled buffer (~140-180 px longest side) in < 5 ms and is safe for Node tests.
 */
export function detectDocumentBoundsFromPixels(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  opts?: {
    mode?: 'receipt' | 'product' | 'flyer' | 'auto';
    externalSharpnessScore?: number;
  }
): DocumentDetectionResult {
  const mode = opts?.mode ?? 'receipt';
  const empty: DocumentDetectionResult = {
    found: false,
    box: null,
    areaFraction: 0,
    fillWidthRatio: 0,
    fillHeightRatio: 0,
    clippedEdges: { left: false, right: false, top: false, bottom: false },
    sharpnessScore: opts?.externalSharpnessScore ?? 0,
    brightnessScore: 0,
    quality: 'none',
    hint:
      mode === 'receipt'
        ? 'Kassenbon mittig & flach ins Feld halten'
        : 'Produkt ruhig in den Rahmen halten',
  };
  if (w < 16 || h < 16 || data.length < w * h * 4) {
    return empty;
  }

  const n = w * h;
  const lum = new Uint8Array(n);
  const hist = new Uint32Array(256);
  let lumSum = 0;

  for (let i = 0; i < n; i += 1) {
    const p = i * 4;
    // Slight red/green weighting boosts Blue4est paper luminance above table wood/dark cloth
    const v = Math.min(255, Math.max(0, Math.round(0.36 * data[p] + 0.52 * data[p + 1] + 0.12 * data[p + 2])));
    lum[i] = v;
    hist[v] += 1;
    lumSum += v;
  }

  const brightnessScore = Math.round(lumSum / n);
  const percentile = (frac: number): number => {
    const target = Math.floor(n * frac);
    let acc = 0;
    for (let v = 0; v < 256; v += 1) {
      acc += hist[v];
      if (acc >= target) return v;
    }
    return 255;
  };
  const p20 = percentile(0.2);
  const p50 = percentile(0.5);
  const p85 = percentile(0.85);
  const p90 = percentile(0.9);
  const dynamicRange = p90 - p20;

  // Compute border ring median luminance & color average
  const borderHist = new Uint32Array(256);
  let borderCount = 0;
  let borderR = 0;
  let borderG = 0;
  let borderB = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (x < 2 || x >= w - 2 || y < 2 || y >= h - 2) {
        const idx = y * w + x;
        borderHist[lum[idx]] += 1;
        const p = idx * 4;
        borderR += data[p];
        borderG += data[p + 1];
        borderB += data[p + 2];
        borderCount += 1;
      }
    }
  }
  let borderMed = p20;
  if (borderCount > 0) {
    const half = Math.floor(borderCount * 0.5);
    let acc = 0;
    for (let v = 0; v < 256; v += 1) {
      acc += borderHist[v];
      if (acc >= half) {
        borderMed = v;
        break;
      }
    }
    borderR /= borderCount;
    borderG /= borderCount;
    borderB /= borderCount;
  }

  // Edge / print texture activity on inner region
  let localEdgeSum = 0;
  let localEdgeCount = 0;
  const cx0 = Math.floor(w * 0.12);
  const cx1 = Math.ceil(w * 0.88);
  const cy0 = Math.floor(h * 0.12);
  const cy1 = Math.ceil(h * 0.88);
  for (let y = Math.max(1, cy0); y < Math.min(h - 1, cy1); y += 1) {
    for (let x = Math.max(1, cx0); x < Math.min(w - 1, cx1); x += 1) {
      const idx = y * w + x;
      const g = Math.abs(lum[idx] - lum[idx + 1]) + Math.abs(lum[idx] - lum[idx + w]);
      localEdgeSum += g;
      localEdgeCount += 1;
    }
  }
  const avgEdge = localEdgeCount > 0 ? localEdgeSum / localEdgeCount : 0;
  const sharpnessScore =
    typeof opts?.externalSharpnessScore === 'number'
      ? Math.round(opts.externalSharpnessScore * 10) / 10
      : Math.round(avgEdge * 10) / 10;

  if (brightnessScore < 46) {
    return {
      ...empty,
      brightnessScore,
      sharpnessScore,
      quality: 'low_contrast',
      hint: 'Zu dunkel — mehr Licht oder Tischlampe einschalten',
    };
  }

  if (dynamicRange < 20 && avgEdge < 1.8) {
    return {
      ...empty,
      brightnessScore,
      sharpnessScore,
      quality: 'none',
    };
  }

  let boxPx: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
  const isDocLike = mode === 'receipt' || mode === 'flyer' || mode === 'auto';

  if (isDocLike && p85 >= 100) {
    const hasDarkerBorder = p85 - borderMed >= 24;
    const paperThresh = hasDarkerBorder
      ? p90 >= 175
        ? Math.max(115, Math.round(borderMed + (p90 - borderMed) * 0.52))
        : Math.max(92, Math.round(borderMed + (p85 - borderMed) * 0.45))
      : Math.max(108, Math.round(p50 * 0.88));

    const colActive = new Uint8Array(w);
    const minColHits = Math.max(3, Math.round(h * 0.22));
    for (let x = 0; x < w; x += 1) {
      let brightCount = 0;
      let inkTransitions = 0;
      for (let y = 1; y < h - 1; y += 1) {
        const idx = y * w + x;
        const lv = lum[idx];
        if (lv >= paperThresh) {
          brightCount += 1;
        }
        if (x > 0 && x < w - 1) {
          const left = lum[idx - 1];
          const right = lum[idx + 1];
          if (Math.max(left, right) >= paperThresh - 10 && Math.abs(left - right) >= 14) {
            inkTransitions += 1;
          }
        }
      }
      if (brightCount >= minColHits && (hasDarkerBorder || inkTransitions >= 3 || brightCount >= h * 0.48)) {
        colActive[x] = 1;
      }
    }

    const maxGapX = Math.max(3, Math.round(w * 0.04));
    const xSpan = findLongestContiguousSpan(colActive, w, maxGapX);
    if (xSpan && xSpan[1] - xSpan[0] + 1 >= Math.max(6, Math.round(w * 0.16))) {
      const [sx0, sx1] = xSpan;
      const spanW = sx1 - sx0 + 1;
      const rowActive = new Uint8Array(h);
      const minRowHits = Math.max(3, Math.round(spanW * 0.24));
      for (let y = 0; y < h; y += 1) {
        let hits = 0;
        let rowInk = 0;
        const rowOff = y * w;
        for (let x = sx0; x <= sx1; x += 1) {
          if (lum[rowOff + x] >= paperThresh) hits += 1;
          if (x > sx0 && Math.abs(lum[rowOff + x] - lum[rowOff + x - 1]) >= 14) rowInk += 1;
        }
        if (hits >= minRowHits || (hits >= spanW * 0.16 && rowInk >= 2)) {
          rowActive[y] = 1;
        }
      }
      const maxGapY = Math.max(4, Math.round(h * 0.08));
      const ySpan = findLongestContiguousSpan(rowActive, h, maxGapY);
      if (ySpan && ySpan[1] - ySpan[0] + 1 >= Math.max(6, Math.round(h * 0.16))) {
        boxPx = { minX: sx0, minY: ySpan[0], maxX: sx1, maxY: ySpan[1] };
      }
    }
  }

  // Product / contrast-based foreground box fallback
  if (!boxPx && (mode === 'product' || mode === 'auto')) {
    const colSalient = new Uint8Array(w);
    const rowHits = new Uint16Array(h);
    const thresholdDiff = 28;
    const colNeed = Math.max(3, Math.round(h * 0.12));
    for (let x = 1; x < w - 1; x += 1) {
      let cCount = 0;
      for (let y = 1; y < h - 1; y += 1) {
        const idx = y * w + x;
        const p = idx * 4;
        const bgDist =
          Math.abs(data[p] - borderR) + Math.abs(data[p + 1] - borderG) + Math.abs(data[p + 2] - borderB);
        const edge = Math.abs(lum[idx] - lum[idx + 1]) + Math.abs(lum[idx] - lum[idx + w]);
        if (bgDist >= thresholdDiff * 2.2 || edge >= 22) {
          cCount += 1;
          rowHits[y] += 1;
        }
      }
      if (cCount >= colNeed) colSalient[x] = 1;
    }
    const xSpan = findLongestContiguousSpan(colSalient, w, 3);
    if (xSpan && xSpan[1] - xSpan[0] + 1 >= w * 0.18) {
      const spanW = xSpan[1] - xSpan[0] + 1;
      const rowFlags = new Uint8Array(h);
      const rNeed = Math.max(3, Math.round(spanW * 0.12));
      for (let y = 1; y < h - 1; y += 1) {
        if (rowHits[y] >= rNeed) rowFlags[y] = 1;
      }
      const ySpan = findLongestContiguousSpan(rowFlags, h, 3);
      if (ySpan && ySpan[1] - ySpan[0] + 1 >= h * 0.18) {
        boxPx = { minX: xSpan[0], minY: ySpan[0], maxX: xSpan[1], maxY: ySpan[1] };
      }
    }
  }

  if (!boxPx) {
    return {
      ...empty,
      brightnessScore,
      sharpnessScore,
      quality: sharpnessScore < MIN_RECEIPT_SHARPNESS_SCORE ? 'blurry' : 'none',
      hint:
        sharpnessScore < MIN_RECEIPT_SHARPNESS_SCORE
          ? 'Ruhiger halten — Bild noch unscharf'
          : empty.hint,
    };
  }

  const normX = Math.max(0, Math.min(990, Math.round((boxPx.minX / w) * 1000)));
  const normY = Math.max(0, Math.min(990, Math.round((boxPx.minY / h) * 1000)));
  const normW = Math.max(10, Math.min(1000 - normX, Math.round(((boxPx.maxX - boxPx.minX + 1) / w) * 1000)));
  const normH = Math.max(10, Math.min(1000 - normY, Math.round(((boxPx.maxY - boxPx.minY + 1) / h) * 1000)));

  const fillWidthRatio = normW / 1000;
  const fillHeightRatio = normH / 1000;
  const areaFraction = (normW * normH) / 1_000_000;

  const clippedEdges = {
    left: normX <= 14 && fillWidthRatio < 0.96,
    right: normX + normW >= 986 && fillWidthRatio < 0.96,
    top: normY <= 14 && (fillHeightRatio < 0.96 || fillWidthRatio < 0.9),
    bottom: normY + normH >= 986 && (fillHeightRatio < 0.96 || fillWidthRatio < 0.9),
  };

  let quality: FramingQuality = 'good';
  let hint =
    mode === 'receipt'
      ? 'Bon erkannt · scharf — jetzt auslösen'
      : 'Motiv erkannt · scharf — jetzt auslösen';

  const boxPxW = boxPx.maxX - boxPx.minX + 1;
  const boxPxH = boxPx.maxY - boxPx.minY + 1;
  const isSidewaysReceipt = mode === 'receipt' && boxPxW > boxPxH * 1.35;

  if (sharpnessScore < MIN_RECEIPT_SHARPNESS_SCORE) {
    quality = 'blurry';
    hint = 'Ruhiger halten — Text noch unscharf';
  } else if (isSidewaysReceipt) {
    quality = 'clipped';
    hint = 'Bon liegt quer — bitte drehen (hochkant) oder rechts tippen';
  } else if (clippedEdges.left || clippedEdges.right) {
    quality = 'clipped';
    hint = 'Seitlicher Rand knapp — minimal ausrichten';
  } else if (mode === 'receipt' && (clippedEdges.top || clippedEdges.bottom)) {
    quality = 'clipped';
    hint = 'Langer Bon ragt oben/unten hinaus — etwas zurückgehen oder in 2 Fotos teilen';
  } else if (mode === 'receipt' && fillWidthRatio < MIN_RECEIPT_FILL_WIDTH_RATIO) {
    quality = 'too_far';
    hint = `Näher heran — Bon füllt erst ${Math.round(fillWidthRatio * 100)}% Breite`;
  } else if (mode !== 'receipt' && areaFraction < 0.16) {
    quality = 'too_far';
    hint = 'Etwas näher an das Motiv herangehen';
  }

  return {
    found: true,
    box: { x: normX, y: normY, w: normW, h: normH },
    areaFraction,
    fillWidthRatio,
    fillHeightRatio,
    clippedEdges,
    sharpnessScore,
    brightnessScore,
    quality,
    hint,
  };
}

/**
 * Fast Canvas 2D document/object outline detection for both live `<video>` viewfinders
 * and static captured canvases.
 */
export function detectDocumentBounds(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  opts?: {
    mode?: 'receipt' | 'product' | 'flyer' | 'auto';
    rotation?: QuarterTurn;
    scratchCanvas?: HTMLCanvasElement;
    sharpnessCanvas?: HTMLCanvasElement;
  }
): DocumentDetectionResult {
  const mode = opts?.mode ?? 'receipt';
  if (typeof document === 'undefined' || srcWidth < 16 || srcHeight < 16) {
    return detectDocumentBoundsFromPixels(new Uint8ClampedArray(0), 0, 0, { mode });
  }
  const deg = normalizeQuarterTurn(opts?.rotation ?? 0);
  const swap = deg === 90 || deg === 270;
  const uprightW = swap ? srcHeight : srcWidth;
  const uprightH = swap ? srcWidth : srcHeight;

  const analysisDim = 160;
  const scale = analysisDim / Math.max(uprightW, uprightH);
  const aw = Math.max(16, Math.round(uprightW * scale));
  const ah = Math.max(16, Math.round(uprightH * scale));
  const canvas = opts?.scratchCanvas ?? document.createElement('canvas');
  canvas.width = aw;
  canvas.height = ah;
  const ownScratch = !opts?.scratchCanvas;
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return detectDocumentBoundsFromPixels(new Uint8ClampedArray(0), 0, 0, { mode });
    }
    const drawW = swap ? ah : aw;
    const drawH = swap ? aw : ah;
    ctx.save();
    ctx.translate(aw / 2, ah / 2);
    ctx.rotate((deg * Math.PI) / 180);
    ctx.drawImage(source, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    // Sample native center 220x220 sharpness so score matches measureCanvasSharpness scale
    let externalSharpness: number | undefined;
    if (srcWidth >= 180 && srcHeight >= 180) {
      const shCanvas = opts?.sharpnessCanvas ?? document.createElement('canvas');
      const cropW = Math.min(220, Math.round(srcWidth * 0.55));
      const cropH = Math.min(220, Math.round(srcHeight * 0.55));
      shCanvas.width = cropW;
      shCanvas.height = cropH;
      const shCtx = shCanvas.getContext('2d', { willReadFrequently: true });
      if (shCtx) {
        const sx = Math.max(0, Math.floor((srcWidth - cropW) / 2));
        const sy = Math.max(0, Math.floor((srcHeight - cropH) / 2));
        shCtx.drawImage(source, sx, sy, cropW, cropH, 0, 0, cropW, cropH);
        externalSharpness = measureCanvasSharpness(shCanvas).score;
      }
      if (!opts?.sharpnessCanvas) {
        releaseCanvas(shCanvas);
      }
    }

    const pixels = ctx.getImageData(0, 0, aw, ah).data;
    return detectDocumentBoundsFromPixels(pixels, aw, ah, {
      mode,
      externalSharpnessScore: externalSharpness,
    });
  } finally {
    if (ownScratch) {
      releaseCanvas(canvas);
    }
  }
}

/**
 * Crops away table/desk background around a detected receipt paper strip so OCR & Vision
 * receive the full 1280px budget purely for receipt text rather than table margins.
 */
export function cropCanvasToDocumentBounds(
  canvas: HTMLCanvasElement,
  bounds: DocumentDetectionResult,
  opts?: { receiptMode?: boolean }
): { canvas: HTMLCanvasElement; cropped: boolean } {
  if (!opts?.receiptMode || !bounds.found || !bounds.box) {
    return { canvas, cropped: false };
  }
  const { box, fillWidthRatio, fillHeightRatio } = bounds;
  if (fillWidthRatio < 0.24 || (fillWidthRatio >= 0.89 && fillHeightRatio >= 0.89)) {
    return { canvas, cropped: false };
  }

  const cw = canvas.width;
  const ch = canvas.height;
  // Never crop horizontally if left/right edges touch the frame (protects first letters & right prices)
  const keepFullWidth = bounds.clippedEdges.left || bounds.clippedEdges.right;
  const padXNorm = Math.max(55, Math.round(box.w * 0.08));
  const padYNorm = Math.max(60, Math.round(box.h * 0.075));
  const x0Norm = keepFullWidth ? 0 : Math.max(0, box.x - padXNorm);
  // Protect long receipts from vertical truncation when top/bottom is uncertain
  const keepFullHeight = bounds.clippedEdges.top || bounds.clippedEdges.bottom || box.h >= 660;
  const y0Norm = keepFullHeight ? 0 : Math.max(0, box.y - padYNorm);
  const x1Norm = keepFullWidth ? 1000 : Math.min(1000, box.x + box.w + padXNorm);
  const y1Norm = keepFullHeight ? 1000 : Math.min(1000, box.y + box.h + padYNorm);

  const px0 = Math.max(0, Math.floor((x0Norm / 1000) * cw));
  const py0 = Math.max(0, Math.floor((y0Norm / 1000) * ch));
  const pxW = Math.min(cw - px0, Math.max(1, Math.round(((x1Norm - x0Norm) / 1000) * cw)));
  const pxH = Math.min(ch - py0, Math.max(1, Math.round(((y1Norm - y0Norm) / 1000) * ch)));

  if (pxW < 240 || pxH < 240 || (pxW >= cw * 0.92 && pxH >= ch * 0.92)) {
    return { canvas, cropped: false };
  }

  const target = computeBoundedReceiptSize(pxW, pxH);
  // Allow modest 1.4x upscale if cropped receipt paper was slightly narrow on low-res stream
  const upscaleW = pxW < 880 ? Math.min(RECEIPT_MAX_WIDTH, Math.round(pxW * 1.4)) : target.width;
  const upscaleH = pxW < 880 ? Math.round((pxH * upscaleW) / pxW) : target.height;
  const outW = Math.min(RECEIPT_MAX_WIDTH, Math.max(target.width, upscaleW));
  const outH = Math.min(RECEIPT_MAX_HEIGHT, Math.max(target.height, upscaleH));

  const croppedCanvas = document.createElement('canvas');
  croppedCanvas.width = outW;
  croppedCanvas.height = outH;
  const ctx = croppedCanvas.getContext('2d');
  if (!ctx) {
    releaseCanvas(croppedCanvas);
    return { canvas, cropped: false };
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, px0, py0, pxW, pxH, 0, 0, outW, outH);
  return { canvas: croppedCanvas, cropped: true };
}

/**
 * Splits a tall receipt image into overlapping horizontal strips inside the browser
 * so WASM Tesseract keeps crisp font scale and never hits a single-image timeout.
 */
export async function splitTallReceiptFileForBrowserOcr(
  file: File,
  opts?: { aspectThreshold?: number; minHeight?: number; maxStrips?: number }
): Promise<File[]> {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    return [file];
  }
  const aspectThreshold = opts?.aspectThreshold ?? 1.48;
  const minHeight = opts?.minHeight ?? 1450;
  const maxStrips = Math.max(2, Math.min(5, opts?.maxStrips ?? 5));

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const w = bitmap.width;
    const h = bitmap.height;
    if (w <= 0 || h < minHeight || (h / w < aspectThreshold && h < 1950)) {
      return [file];
    }
    const targetStripH = Math.max(760, Math.round(w * 0.85));
    const numStrips = Math.min(maxStrips, Math.max(2, Math.ceil(h / targetStripH)));
    const overlap = Math.round((h / numStrips) * 0.22);
    const step = (h - overlap) / numStrips;
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'bon';
    const strips: File[] = [];

    for (let idx = 0; idx < numStrips; idx += 1) {
      const top = Math.max(0, Math.round(idx * step));
      const bottom = idx === numStrips - 1 ? h : Math.min(h, Math.round(top + h / numStrips + overlap));
      const sliceH = bottom - top;
      if (sliceH < 180) continue;

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = sliceH;
      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        ctx.drawImage(bitmap, 0, top, w, sliceH, 0, 0, w, sliceH);
        const blob = await canvasToJpegBlob(canvas, 0.9);
        strips.push(new File([blob], `${baseName}-teil-${idx + 1}.jpg`, { type: 'image/jpeg' }));
      } finally {
        releaseCanvas(canvas);
      }
    }
    return strips.length > 0 ? strips : [file];
  } catch {
    return [file];
  } finally {
    bitmap?.close();
  }
}

function finalizeReceiptCropOnCanvas(
  sourceCanvas: HTMLCanvasElement,
  receiptMode: boolean,
  maxSide: number,
  allowAutoCrop = true,
  keepSourceCanvas = false
): { canvas: HTMLCanvasElement; bounds: DocumentDetectionResult; cropped: boolean } {
  const bounds = detectDocumentBounds(sourceCanvas, sourceCanvas.width, sourceCanvas.height, {
    mode: receiptMode ? 'receipt' : 'product',
  });
  let working = sourceCanvas;
  let cropped = false;
  // Never auto-crop sideways receipts — wait until upright rotation so columns aren't clipped
  const looksSideways = Boolean(bounds.box && bounds.box.w > bounds.box.h * 1.3);
  if (receiptMode && allowAutoCrop && !looksSideways && !bounds.clippedEdges.left && !bounds.clippedEdges.right) {
    const croppedRes = cropCanvasToDocumentBounds(sourceCanvas, bounds, { receiptMode: true });
    if (croppedRes.cropped) {
      working = croppedRes.canvas;
      if (!keepSourceCanvas) {
        releaseCanvas(sourceCanvas);
      }
      cropped = true;
    }
  }
  const boundedTarget = receiptMode
    ? computeBoundedReceiptSize(working.width, working.height, Math.min(RECEIPT_MAX_WIDTH, maxSide))
    : computeBoundedCanvasSize(working.width, working.height, maxSide, RECEIPT_MAX_PIXELS);
  if (working.width > boundedTarget.width || working.height > boundedTarget.height) {
    const resized = document.createElement('canvas');
    resized.width = boundedTarget.width;
    resized.height = boundedTarget.height;
    const ctx = resized.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(working, 0, 0, working.width, working.height, 0, 0, resized.width, resized.height);
      if (working !== sourceCanvas || !keepSourceCanvas) {
        releaseCanvas(working);
      }
      working = resized;
    } else {
      releaseCanvas(resized);
    }
  }
  return { canvas: working, bounds, cropped };
}

/**
 * Captures an autofocus still photo via `ImageCapture.takePhoto()` when supported by
 * the active camera track, falling back seamlessly to a crisp `<video>` frame snapshot.
 */
export async function captureShotPairFromVideo(
  video: HTMLVideoElement,
  rotation: QuarterTurn = 0,
  opts?: {
    maxSide?: number;
    enhanceReceipt?: boolean;
    receiptMode?: boolean;
  }
): Promise<CapturePairResult> {
  const enhanceReceipt = Boolean(opts?.enhanceReceipt);
  const receiptMode = Boolean(opts?.receiptMode || enhanceReceipt);
  const maxSide = opts?.maxSide ?? RECEIPT_MAX_SIDE;
  const preCropMaxSide = receiptMode ? Math.max(2400, maxSide) : maxSide;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const fileName = `${receiptMode ? 'bon' : 'aufnahme'}-${stamp}.jpg`;

  // Prefer native ImageCapture.takePhoto() for crisp mobile autofocus on small receipt print
  try {
    const stream = video.srcObject as MediaStream | null;
    const track = stream?.getVideoTracks?.()[0];
    const ImageCaptureCtor = (
      globalThis as unknown as {
        ImageCapture?: new (t: MediaStreamTrack) => { takePhoto?: () => Promise<Blob> };
      }
    ).ImageCapture;
    if (track && track.readyState === 'live' && typeof ImageCaptureCtor === 'function') {
      const capturer = new ImageCaptureCtor(track);
      if (typeof capturer.takePhoto === 'function') {
        const photoBlob = await Promise.race([
          capturer.takePhoto(),
          new Promise<Blob>((_, reject) => setTimeout(() => reject(new Error('takePhoto timeout')), 2800)),
        ]);
        if (photoBlob && photoBlob.size > 1024 && typeof createImageBitmap === 'function') {
          const bitmap = await createImageBitmap(photoBlob, { imageOrientation: 'from-image' });
          try {
            const rawCanvas = drawRotatedToCanvas(
              bitmap,
              bitmap.width,
              bitmap.height,
              rotation,
              preCropMaxSide,
              receiptMode ? RECEIPT_TALL_MAX_PIXELS : RECEIPT_MAX_PIXELS,
              receiptMode
            );
            const { canvas, bounds, cropped } = finalizeReceiptCropOnCanvas(rawCanvas, receiptMode, maxSide, true, true);
            const sharpness = measureCanvasSharpness(canvas);
            const tooFar = receiptMode && bounds.found && bounds.fillWidthRatio < MIN_RECEIPT_FILL_WIDTH_RATIO && !cropped;
            const tooSmall = receiptMode && canvas.width < MIN_RECEIPT_CAPTURE_WIDTH_PX;
            const pair = await buildCapturePairFromCanvas(canvas, fileName, {
              enhanceReceipt,
              rawQuality: 0.89,
              enhancedQuality: 0.9,
              uncroppedRawCanvas: cropped ? rawCanvas : null,
            });
            return {
              ...pair,
              blurry: sharpness.blurry,
              sharpnessScore: sharpness.score,
              bounds,
              cropped,
              tooFar,
              tooSmall,
            };
          } finally {
            bitmap.close();
          }
        }
      }
    }
  } catch {
    // Fall back to direct <video> frame snapshot below
  }

  const srcW = video.videoWidth;
  const srcH = video.videoHeight;
  if (!srcW || !srcH) {
    throw new Error('Kamerabild ist noch nicht bereit. Bitte kurz warten.');
  }
  const rawCanvas = drawRotatedToCanvas(
    video,
    srcW,
    srcH,
    rotation,
    preCropMaxSide,
    receiptMode ? RECEIPT_TALL_MAX_PIXELS : RECEIPT_MAX_PIXELS,
    receiptMode
  );
  const { canvas, bounds, cropped } = finalizeReceiptCropOnCanvas(rawCanvas, receiptMode, maxSide, true, true);
  const sharpness = measureCanvasSharpness(canvas);
  const tooFar = receiptMode && bounds.found && bounds.fillWidthRatio < MIN_RECEIPT_FILL_WIDTH_RATIO && !cropped;
  const tooSmall = receiptMode && canvas.width < MIN_RECEIPT_CAPTURE_WIDTH_PX;
  const pair = await buildCapturePairFromCanvas(canvas, fileName, {
    enhanceReceipt,
    rawQuality: 0.88,
    enhancedQuality: 0.89,
    uncroppedRawCanvas: cropped ? rawCanvas : null,
  });
  return {
    ...pair,
    blurry: sharpness.blurry,
    sharpnessScore: sharpness.score,
    bounds,
    cropped,
    tooFar,
    tooSmall,
  };
}

/**
 * Normalizes and optionally enhances an uploaded image file in ONE decode + ONE canvas
 * allocation, returning both `raw` (upright color/grayscale) and `active` (enhanced if desired).
 */
export async function prepareShotPairFromFile(
  file: File,
  rotation: QuarterTurn = 0,
  opts?: {
    maxSide?: number;
    enhanceReceipt?: boolean;
    receiptMode?: boolean;
    autoDetectReceipt?: (w: number, h: number) => boolean;
  }
): Promise<CapturePairResult> {
  if (file.size > MAX_SCAN_INPUT_BYTES) {
    throw new Error('Die ausgewählte Datei ist größer als 25 MB. Bitte eine kleinere Aufnahme wählen.');
  }
  const deg = normalizeQuarterTurn(rotation);
  const targetMaxSide = opts?.maxSide ?? RECEIPT_MAX_SIDE;
  const fileName = toJpegFileName(file.name);

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      try {
        const swap = deg === 90 || deg === 270;
        const uprightW = swap ? bitmap.height : bitmap.width;
        const uprightH = swap ? bitmap.width : bitmap.height;
        const detectedReceipt = Boolean(opts?.autoDetectReceipt?.(uprightW, uprightH));
        const shouldEnhance = Boolean(opts?.enhanceReceipt || detectedReceipt);
        const receiptMode = Boolean(opts?.receiptMode || shouldEnhance || detectedReceipt);
        const effectiveMax = shouldEnhance ? Math.max(targetMaxSide, RECEIPT_MAX_SIDE) : targetMaxSide;
        const rawCanvas = drawRotatedToCanvas(
          bitmap,
          bitmap.width,
          bitmap.height,
          deg,
          receiptMode ? Math.max(2400, effectiveMax) : effectiveMax,
          receiptMode ? RECEIPT_TALL_MAX_PIXELS : RECEIPT_MAX_PIXELS,
          receiptMode
        );
        const { canvas, bounds, cropped } = finalizeReceiptCropOnCanvas(rawCanvas, receiptMode, effectiveMax, false, true);
        const sharpness = measureCanvasSharpness(canvas);
        const tooFar = receiptMode && bounds.found && bounds.fillWidthRatio < MIN_RECEIPT_FILL_WIDTH_RATIO && !cropped;
        const tooSmall = receiptMode && canvas.width < MIN_RECEIPT_CAPTURE_WIDTH_PX;
        const pair = await buildCapturePairFromCanvas(canvas, fileName, {
          enhanceReceipt: shouldEnhance,
          rawQuality: 0.88,
          enhancedQuality: 0.89,
          uncroppedRawCanvas: cropped ? rawCanvas : null,
        });
        return {
          ...pair,
          blurry: sharpness.blurry,
          sharpnessScore: sharpness.score,
          bounds,
          cropped,
          tooFar,
          tooSmall,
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
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const swap = deg === 90 || deg === 270;
    const uprightW = swap ? srcH : srcW;
    const uprightH = swap ? srcW : srcH;
    const detectedReceipt = Boolean(opts?.autoDetectReceipt?.(uprightW, uprightH));
    const shouldEnhance = Boolean(opts?.enhanceReceipt || detectedReceipt);
    const receiptMode = Boolean(opts?.receiptMode || shouldEnhance || detectedReceipt);
    const effectiveMax = shouldEnhance ? Math.max(targetMaxSide, RECEIPT_MAX_SIDE) : targetMaxSide;
    const rawCanvas = drawRotatedToCanvas(
      img,
      srcW,
      srcH,
      deg,
      receiptMode ? Math.max(2400, effectiveMax) : effectiveMax,
      receiptMode ? RECEIPT_TALL_MAX_PIXELS : RECEIPT_MAX_PIXELS,
      receiptMode
    );
    URL.revokeObjectURL(rawUrl);
    const { canvas, bounds, cropped } = finalizeReceiptCropOnCanvas(rawCanvas, receiptMode, effectiveMax, false, true);
    const sharpness = measureCanvasSharpness(canvas);
    const tooFar = receiptMode && bounds.found && bounds.fillWidthRatio < MIN_RECEIPT_FILL_WIDTH_RATIO && !cropped;
    const tooSmall = receiptMode && canvas.width < MIN_RECEIPT_CAPTURE_WIDTH_PX;
    const pair = await buildCapturePairFromCanvas(canvas, fileName, {
      enhanceReceipt: shouldEnhance,
      rawQuality: 0.88,
      enhancedQuality: 0.89,
      uncroppedRawCanvas: cropped ? rawCanvas : null,
    });
    return {
      ...pair,
      blurry: sharpness.blurry,
      sharpnessScore: sharpness.score,
      bounds,
      cropped,
      tooFar,
      tooSmall,
    };
  } catch {
    const fallback: ReceiptEnhancementResult = {
      file,
      previewUrl: rawUrl,
      width: 0,
      height: 0,
      bakedRotation: false,
      detectedBluePaper: false,
    };
    return {
      raw: fallback,
      active: fallback,
      enhanced: false,
    };
  }
}

/**
 * Captures the current live `<video>` frame with any quarter-turn rotation baked
 * upright into pixel data so both preview thumbnails and server OCR are upright.
 */
export async function captureUprightVideoFrame(
  video: HTMLVideoElement,
  rotation: QuarterTurn = 0,
  maxSide = RECEIPT_MAX_SIDE,
  quality = 0.89,
  enhanceReceipt = false
): Promise<ReceiptEnhancementResult> {
  const srcW = video.videoWidth;
  const srcH = video.videoHeight;
  if (!srcW || !srcH) {
    throw new Error('Kamerabild ist noch nicht bereit. Bitte kurz warten.');
  }
  const canvas = drawRotatedToCanvas(video, srcW, srcH, rotation, maxSide, RECEIPT_MAX_PIXELS);
  try {
    const { detectedBluePaper } = enhanceReceipt ? enhanceReceiptCanvas(canvas) : { detectedBluePaper: false };
    const blob = await canvasToJpegBlob(canvas, quality);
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
  } finally {
    releaseCanvas(canvas);
  }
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
  maxSide = RECEIPT_MAX_SIDE,
  quality = 0.88,
  enhanceReceipt = false,
  receiptMode = enhanceReceipt,
  allowAutoCrop = enhanceReceipt
): Promise<ReceiptEnhancementResult> {
  if (file.size > MAX_SCAN_INPUT_BYTES) {
    throw new Error('Die ausgewählte Datei ist größer als 25 MB. Bitte ein kleineres Bild wählen.');
  }
  const deg = normalizeQuarterTurn(rotation);
  const effectiveMax = maxSide;
  const effectiveQuality = quality;

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const rawCanvas = drawRotatedToCanvas(
        bitmap,
        bitmap.width,
        bitmap.height,
        deg,
        receiptMode ? Math.max(2400, effectiveMax) : effectiveMax,
        receiptMode ? RECEIPT_TALL_MAX_PIXELS : RECEIPT_MAX_PIXELS,
        receiptMode
      );
      bitmap.close();
      const { canvas } = finalizeReceiptCropOnCanvas(rawCanvas, receiptMode, effectiveMax, allowAutoCrop);
      try {
        const w = canvas.width;
        const h = canvas.height;
        let detectedBluePaper = false;
        if (enhanceReceipt) {
          try {
            detectedBluePaper = enhanceReceiptCanvas(canvas).detectedBluePaper;
          } catch {
            detectedBluePaper = false;
          }
        }
        const blob = await canvasToJpegBlob(canvas, effectiveQuality);
        const normalizedFile = new File([blob], toJpegFileName(file.name), { type: 'image/jpeg' });
        return {
          file: normalizedFile,
          previewUrl: URL.createObjectURL(blob),
          width: w,
          height: h,
          bakedRotation: true,
          detectedBluePaper,
        };
      } finally {
        releaseCanvas(canvas);
      }
    } catch {
      // Fall through to HTMLImageElement decoder below
    }
  }

  const rawUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(rawUrl);
    const rawCanvas = drawRotatedToCanvas(
      img,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      deg,
      receiptMode ? Math.max(2400, effectiveMax) : effectiveMax,
      receiptMode ? RECEIPT_TALL_MAX_PIXELS : RECEIPT_MAX_PIXELS,
      receiptMode
    );
    URL.revokeObjectURL(rawUrl);
    const { canvas } = finalizeReceiptCropOnCanvas(rawCanvas, receiptMode, effectiveMax, allowAutoCrop);
    try {
      const w = canvas.width;
      const h = canvas.height;
      const { detectedBluePaper } = enhanceReceipt ? enhanceReceiptCanvas(canvas) : { detectedBluePaper: false };
      const blob = await canvasToJpegBlob(canvas, effectiveQuality);
      const normalizedFile = new File([blob], toJpegFileName(file.name), { type: 'image/jpeg' });
      return {
        file: normalizedFile,
        previewUrl: URL.createObjectURL(blob),
        width: w,
        height: h,
        bakedRotation: true,
        detectedBluePaper,
      };
    } finally {
      releaseCanvas(canvas);
    }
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

/**
 * Rotates an already-prepared receipt image by a quarter-turn clockwise WITHOUT
 * re-running destructive paper cropping or contrast enhancement, so automatic
 * orientation recovery preserves every line of sideways thermal receipts.
 */
export async function rotateImageFileClockwise(
  file: File,
  rotation: QuarterTurn,
  maxSide = RECEIPT_MAX_SIDE,
  quality = 0.89
): Promise<{ file: File; previewUrl: string; width: number; height: number }> {
  const deg = normalizeQuarterTurn(rotation);
  if (deg === 0) {
    return { file, previewUrl: URL.createObjectURL(file), width: 0, height: 0 };
  }
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const canvas = drawRotatedToCanvas(
        bitmap,
        bitmap.width,
        bitmap.height,
        deg,
        maxSide,
        RECEIPT_TALL_MAX_PIXELS,
        false
      );
      bitmap.close();
      try {
        const blob = await canvasToJpegBlob(canvas, quality);
        return {
          file: new File([blob], toJpegFileName(file.name), { type: 'image/jpeg' }),
          previewUrl: URL.createObjectURL(blob),
          width: canvas.width,
          height: canvas.height,
        };
      } finally {
        releaseCanvas(canvas);
      }
    } catch {
      // Fall through to HTMLImageElement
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
      maxSide,
      RECEIPT_TALL_MAX_PIXELS,
      false
    );
    URL.revokeObjectURL(rawUrl);
    try {
      const blob = await canvasToJpegBlob(canvas, quality);
      return {
        file: new File([blob], toJpegFileName(file.name), { type: 'image/jpeg' }),
        previewUrl: URL.createObjectURL(blob),
        width: canvas.width,
        height: canvas.height,
      };
    } finally {
      releaseCanvas(canvas);
    }
  } catch {
    return { file, previewUrl: rawUrl, width: 0, height: 0 };
  }
}

export interface TextOrientationAxisResult {
  axis: 'horizontal' | 'vertical' | 'ambiguous';
  ratio: number;
}

/**
 * Pure pixel-buffer detector estimating whether printed text lines run horizontally (0°/180°)
 * or vertically (90°/270° rotated receipt inside a portrait/landscape frame) via projection
 * profile derivative variance in the inner document region.
 */
export function detectTextOrientationAxisFromPixels(
  data: Uint8ClampedArray,
  w: number,
  h: number
): TextOrientationAxisResult {
  if (w < 24 || h < 24 || data.length < w * h * 4) {
    return { axis: 'ambiguous', ratio: 1 };
  }
  const x0 = Math.floor(w * 0.14);
  const x1 = Math.ceil(w * 0.86);
  const y0 = Math.floor(h * 0.14);
  const y1 = Math.ceil(h * 0.86);
  const innerW = x1 - x0;
  const innerH = y1 - y0;
  if (innerW < 12 || innerH < 12) return { axis: 'ambiguous', ratio: 1 };

  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i += 1) {
    const p = i * 4;
    lum[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  }

  // Average |horizontal gradient| per column vs |vertical gradient| per row across ink rows.
  // Horizontal text lines create strong row-to-row mean shifts (rowEnergy >> colEnergy).
  const rowMeans = new Float32Array(innerH);
  const colMeans = new Float32Array(innerW);
  for (let y = 0; y < innerH; y += 1) {
    const off = (y0 + y) * w;
    let sum = 0;
    for (let x = 0; x < innerW; x += 1) {
      const v = lum[off + x0 + x];
      sum += v;
      colMeans[x] += v;
    }
    rowMeans[y] = sum / innerW;
  }
  for (let x = 0; x < innerW; x += 1) {
    colMeans[x] /= innerH;
  }

  let rowDiffSq = 0;
  for (let y = 1; y < innerH; y += 1) {
    const d = rowMeans[y] - rowMeans[y - 1];
    rowDiffSq += d * d;
  }
  let colDiffSq = 0;
  for (let x = 1; x < innerW; x += 1) {
    const d = colMeans[x] - colMeans[x - 1];
    colDiffSq += d * d;
  }

  const rowEnergy = rowDiffSq / Math.max(1, innerH - 1);
  const colEnergy = colDiffSq / Math.max(1, innerW - 1);
  if (rowEnergy < 0.8 && colEnergy < 0.8) {
    return { axis: 'ambiguous', ratio: 1 };
  }
  const ratio = rowEnergy / Math.max(0.01, colEnergy);
  if (ratio >= 1.28) return { axis: 'horizontal', ratio };
  if (ratio <= 1 / 1.28) return { axis: 'vertical', ratio };
  return { axis: 'ambiguous', ratio };
}

/**
 * Fast browser helper (~5 ms) predicting whether a receipt photo contains sideways (90°/270°) text
 * even when its file dimensions are portrait (e.g. 1200x1600 flat desk shot with no EXIF rotation).
 */
export async function detectLikelySidewaysReceipt(file: File): Promise<boolean> {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    return false;
  }
  let bitmap: ImageBitmap | null = null;
  const canvas = document.createElement('canvas');
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const dim = 220;
    const scale = dim / Math.max(1, bitmap.width, bitmap.height);
    canvas.width = Math.max(24, Math.round(bitmap.width * scale));
    canvas.height = Math.max(24, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    return detectTextOrientationAxisFromPixels(pixels, canvas.width, canvas.height).axis === 'vertical';
  } catch {
    return false;
  } finally {
    bitmap?.close();
    releaseCanvas(canvas);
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
  if (width > 0 && height > 0 && height / width >= 1.28) {
    return { scanType: 'receipt', detectedStore };
  }
  return { scanType: 'product', detectedStore };
}

export function formatDetectedScanLabel(scanType: DetectedScanType): string {
  if (scanType === 'receipt') return 'Kassenbon';
  if (scanType === 'flyer') return 'Prospekt / Angebot';
  return 'Vorrat / Produktfoto';
}
