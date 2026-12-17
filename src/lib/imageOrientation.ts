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

export const RECEIPT_MAX_SIDE = 1600;
export const RECEIPT_MAX_PIXELS = 2_000_000;
export const RECEIPT_MAX_WIDTH = 1280;
export const RECEIPT_MAX_HEIGHT = 4800;
export const RECEIPT_TALL_MAX_PIXELS = 5_500_000;
export const MAX_SCAN_INPUT_BYTES = 25 * 1024 * 1024;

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
  if (norm <= 0.56) return 0;
  const t = (norm - 0.56) / 0.36;
  const out = Math.round(Math.pow(t, 1.75) * 232);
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
  }
): Promise<CapturePairResult> {
  const width = canvas.width;
  const height = canvas.height;
  try {
    const rawBlob = await canvasToJpegBlob(canvas, opts.rawQuality);
    const rawFile = new File([rawBlob], fileName, { type: 'image/jpeg' });
    const rawPreviewUrl = URL.createObjectURL(rawBlob);
    const rawCapture: NormalizedCapture = {
      file: rawFile,
      previewUrl: rawPreviewUrl,
      width,
      height,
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
  return { blurry: score < 4.8, score };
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
            const canvas = drawRotatedToCanvas(
              bitmap,
              bitmap.width,
              bitmap.height,
              rotation,
              maxSide,
              RECEIPT_MAX_PIXELS,
              receiptMode
            );
            const sharpness = measureCanvasSharpness(canvas);
            const pair = await buildCapturePairFromCanvas(canvas, fileName, {
              enhanceReceipt,
              rawQuality: 0.89,
              enhancedQuality: 0.9,
            });
            return { ...pair, blurry: sharpness.blurry, sharpnessScore: sharpness.score };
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
  const canvas = drawRotatedToCanvas(video, srcW, srcH, rotation, maxSide, RECEIPT_MAX_PIXELS, receiptMode);
  const sharpness = measureCanvasSharpness(canvas);
  const pair = await buildCapturePairFromCanvas(canvas, fileName, {
    enhanceReceipt,
    rawQuality: 0.88,
    enhancedQuality: 0.89,
  });
  return { ...pair, blurry: sharpness.blurry, sharpnessScore: sharpness.score };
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
        const canvas = drawRotatedToCanvas(
          bitmap,
          bitmap.width,
          bitmap.height,
          deg,
          shouldEnhance ? Math.max(targetMaxSide, RECEIPT_MAX_SIDE) : targetMaxSide,
          RECEIPT_MAX_PIXELS,
          receiptMode
        );
        return await buildCapturePairFromCanvas(canvas, fileName, {
          enhanceReceipt: shouldEnhance,
          rawQuality: 0.88,
          enhancedQuality: 0.89,
        });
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
    const canvas = drawRotatedToCanvas(
      img,
      srcW,
      srcH,
      deg,
      shouldEnhance ? Math.max(targetMaxSide, RECEIPT_MAX_SIDE) : targetMaxSide,
      RECEIPT_MAX_PIXELS,
      receiptMode
    );
    URL.revokeObjectURL(rawUrl);
    return await buildCapturePairFromCanvas(canvas, fileName, {
      enhanceReceipt: shouldEnhance,
      rawQuality: 0.88,
      enhancedQuality: 0.89,
    });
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
  receiptMode = enhanceReceipt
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
      const canvas = drawRotatedToCanvas(
        bitmap,
        bitmap.width,
        bitmap.height,
        deg,
        effectiveMax,
        RECEIPT_MAX_PIXELS,
        receiptMode
      );
      bitmap.close();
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
    const canvas = drawRotatedToCanvas(
      img,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      deg,
      effectiveMax,
      RECEIPT_MAX_PIXELS,
      receiptMode
    );
    URL.revokeObjectURL(rawUrl);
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
