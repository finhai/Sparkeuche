import { isServerMode } from './api';
import { normalizeAndRotateImageFile, RECEIPT_MAX_SIDE } from './imageOrientation';
import {
  extractReceiptTextFromPdfBytes,
  hasPdfHeader,
  renderPdfPagesToReceiptImages,
} from './pdfReceipt';
import { parseGermanReceiptText, type ParsedReceiptResult } from './receiptParser';
import type { QuarterTurn } from './types';

export interface ReceiptOcrProgress {
  stage: 'preparing' | 'ocr' | 'parsing';
  progressPct: number;
  message: string;
}

const MAX_OCR_API_IMAGES = 5;
const MAX_OCR_API_PAYLOAD_CHARS = 8_500_000;
const MAX_PDF_EBON_BYTES = 15 * 1024 * 1024;
const OCR_WORKER_INIT_TIMEOUT_MS = 30_000;
const OCR_RECOGNIZE_TIMEOUT_MS = 35_000;

let serverOcrUnavailableCached = false;

export function resetServerOcrCacheForTests(): void {
  serverOcrUnavailableCached = false;
}

export function shouldTryServerReceiptOcr(serverModeActive = isServerMode()): boolean {
  if (serverOcrUnavailableCached) return false;
  // Self-hosted FastAPI mode uses local Edge OCR (/ocr/) + /api/scans/receipt-staged directly
  // and does not expose /api/receipts/ocr.
  if (serverModeActive) return false;
  return true;
}

export function formatWorkerErrorMessage(rawErr: unknown): string {
  if (rawErr instanceof Error && rawErr.message.trim()) {
    return rawErr.message.trim();
  }
  if (typeof rawErr === 'string' && rawErr.trim()) {
    return rawErr.trim();
  }
  if (rawErr && typeof rawErr === 'object' && 'message' in rawErr) {
    const msg = String((rawErr as { message?: unknown }).message || '').trim();
    if (msg) return msg;
  }
  return 'Worker-Start fehlgeschlagen (WASM oder Skript blockiert).';
}

export function isOcrPayloadWithinLimit(dataUrls: string[], maxChars = MAX_OCR_API_PAYLOAD_CHARS): boolean {
  if (dataUrls.length === 0 || dataUrls.length > MAX_OCR_API_IMAGES) return false;
  let total = 0;
  for (const url of dataUrls) {
    total += url.length;
    if (total > maxChars) return false;
  }
  return true;
}

export async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), Math.max(1, timeoutMs));
      }),
    ]);
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}

/**
 * Merges raw OCR lines from overlapping multi-photo receipt strips
 * while avoiding duplicate adjacent lines from top/bottom overlap zones.
 */
export function mergeMultiPhotoOcrTexts(pages: string[]): string {
  if (pages.length <= 1) return pages[0] || '';
  const merged: string[] = [];
  for (const page of pages) {
    const lines = page
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (merged.length === 0) {
      merged.push(...lines);
      continue;
    }
    const tail = new Set(merged.slice(-6).map((l) => l.toLowerCase()));
    for (const line of lines) {
      if (tail.has(line.toLowerCase())) {
        tail.delete(line.toLowerCase());
        continue;
      }
      merged.push(line);
    }
  }
  return merged.join('\n');
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Datei konnte nicht gelesen werden.'));
    reader.readAsDataURL(file);
  });
}

export async function terminateWorkerSafely(
  worker: Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>> | null
): Promise<void> {
  if (!worker) return;
  try {
    await withTimeout(worker.terminate(), 2500, 'OCR terminate timeout');
  } catch {
    // Ignore worker cleanup timeout
  }
}

export async function createLocalTesseractWorker(opts?: {
  psm?: import('tesseract.js').PSM;
  onRecognizeProgress?: (progress: number) => void;
  timeoutMs?: number;
}): Promise<Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>>> {
  const { createWorker, PSM } = await import('tesseract.js');
  const isBrowser = typeof window !== 'undefined';

  let rejectInitError: ((err: Error) => void) | null = null;
  const workerInitErrorPromise = new Promise<never>((_, reject) => {
    rejectInitError = reject;
  });

  let createdWorker: Awaited<ReturnType<typeof createWorker>> | null = null;
  try {
    createdWorker = await withTimeout(
      Promise.race([
        createWorker(
          'deu',
          1,
          {
            ...(isBrowser
              ? {
                  workerPath: '/ocr/worker.min.js',
                  corePath: '/ocr',
                  langPath: '/ocr',
                  workerBlobURL: false,
                  cacheMethod: 'none',
                }
              : {}),
            logger: (m: { status?: string; progress?: number }) => {
              if (m.status === 'recognizing text' && typeof m.progress === 'number') {
                opts?.onRecognizeProgress?.(m.progress);
              }
            },
            errorHandler: (rawErr: unknown) => {
              if (rejectInitError) {
                const fn = rejectInitError;
                rejectInitError = null;
                fn(new Error(formatWorkerErrorMessage(rawErr)));
              }
            },
          } as Parameters<typeof createWorker>[2]
        ),
        workerInitErrorPromise,
      ]),
      opts?.timeoutMs ?? OCR_WORKER_INIT_TIMEOUT_MS,
      'Lokale Texterkennung hat beim Start nicht rechtzeitig geantwortet.'
    );
  } finally {
    rejectInitError = null;
  }

  try {
    await createdWorker.setParameters({
      tessedit_pageseg_mode: opts?.psm ?? PSM.SINGLE_BLOCK,
      preserve_interword_spaces: '1',
    });
    return createdWorker;
  } catch (err) {
    await terminateWorkerSafely(createdWorker);
    throw err;
  }
}

/**
 * Compresses and downsizes image files strictly in the browser before any optional
 * server upload so oversized 12-48 MP camera originals never overload server RAM.
 */
export async function prepareClientUploadImages(
  files: File[],
  opts?: {
    maxFiles?: number;
    maxSide?: number;
    quality?: number;
    enhanceReceipt?: boolean;
    receiptMode?: boolean;
    rotation?: QuarterTurn;
  }
): Promise<File[]> {
  const maxFiles = Math.max(1, opts?.maxFiles ?? 2);
  const maxSide = Math.max(640, opts?.maxSide ?? 1200);
  const quality = opts?.quality ?? 0.82;
  const receiptMode = Boolean(opts?.receiptMode || opts?.enhanceReceipt);
  const out: File[] = [];
  for (const rawFile of files.slice(0, maxFiles)) {
    try {
      const normalized = await normalizeAndRotateImageFile(
        rawFile,
        opts?.rotation ?? 0,
        maxSide,
        quality,
        Boolean(opts?.enhanceReceipt),
        receiptMode
      );
      out.push(normalized.file);
      URL.revokeObjectURL(normalized.previewUrl);
    } catch {
      out.push(rawFile);
    }
  }
  return out;
}

export function scoreParsedReceiptQuality(parsed: ParsedReceiptResult, rawText = ''): number {
  let score = parsed.items.length * 100;
  if (parsed.isPaymentSlipOnly) score += 60;
  if (parsed.printedTotalEur !== null && parsed.printedTotalEur > 0) score += 35;
  if (parsed.confidence === 'high') score += 45;
  else if (parsed.confidence === 'medium') score += 20;
  score += Math.min(20, Math.floor((rawText || '').trim().length / 20));
  return score;
}

export function pickBetterReceiptOcrCandidate(
  candidates: Array<{ parsed: ParsedReceiptResult; rawText: string }>
): { parsed: ParsedReceiptResult; rawText: string } {
  let best = candidates[0];
  let bestScore = scoreParsedReceiptQuality(best.parsed, best.rawText);
  for (let i = 1; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const s = scoreParsedReceiptQuality(candidate.parsed, candidate.rawText);
    if (s > bestScore) {
      best = candidate;
      bestScore = s;
    }
  }
  return best;
}

async function recognizeSinglePass(
  worker: Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>>,
  bounded: File[],
  psm: import('tesseract.js').PSM,
  hintStore?: string,
  extraPsmsOnLowItems: Array<import('tesseract.js').PSM> = []
): Promise<{ parsed: ParsedReceiptResult; rawText: string }> {
  await worker.setParameters({
    tessedit_pageseg_mode: psm,
    preserve_interword_spaces: '1',
  });
  const pageTexts: string[] = [];
  for (let i = 0; i < bounded.length; i += 1) {
    const result = await withTimeout(
      worker.recognize(bounded[i]),
      OCR_RECOGNIZE_TIMEOUT_MS,
      `Texterkennung für Bon-Abschnitt ${i + 1} dauerte zu lange.`
    );
    const txt = (result?.data?.text || '').trim();
    if (txt) pageTexts.push(txt);
  }
  const primaryText = mergeMultiPhotoOcrTexts(pageTexts);
  const primaryParsed = parseGermanReceiptText(primaryText, {
    hintStore,
    engine: 'ocr_deterministic',
  });
  const candidates: Array<{ parsed: ParsedReceiptResult; rawText: string }> = [
    { parsed: primaryParsed, rawText: primaryText },
  ];

  if (
    primaryParsed.items.length < 2 &&
    !primaryParsed.isPaymentSlipOnly &&
    extraPsmsOnLowItems.length > 0 &&
    bounded.length > 0
  ) {
    for (const altPsm of extraPsmsOnLowItems) {
      await worker.setParameters({
        tessedit_pageseg_mode: altPsm,
        preserve_interword_spaces: '1',
      });
      const altPages: string[] = [];
      for (let i = 0; i < bounded.length; i += 1) {
        const retryRes = await withTimeout(
          worker.recognize(bounded[i]),
          OCR_RECOGNIZE_TIMEOUT_MS,
          `Zweitprüfung für Kassenbon (Abschnitt ${i + 1}) dauerte zu lange.`
        );
        const retryTxt = (retryRes?.data?.text || '').trim();
        if (retryTxt) altPages.push(retryTxt);
      }
      const altText = mergeMultiPhotoOcrTexts(altPages);
      const altParsed = parseGermanReceiptText(altText, {
        hintStore,
        engine: 'ocr_deterministic',
      });
      candidates.push({ parsed: altParsed, rawText: altText });
      if (altParsed.items.length >= 2 && altParsed.confidence === 'high') {
        break;
      }
    }
  }

  return pickBetterReceiptOcrCandidate(candidates);
}

async function runTesseractOnPreparedFiles(
  preparedFiles: File[],
  opts?: {
    hintStore?: string;
    rawFallbackFiles?: File[];
    onProgress?: (p: ReceiptOcrProgress) => void;
  }
): Promise<{ parsed: ParsedReceiptResult; rawText: string }> {
  opts?.onProgress?.({
    stage: 'ocr',
    progressPct: 30,
    message: 'Lade lokale Texterkennung …',
  });

  let worker: Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>> | null = null;
  const bounded = preparedFiles.slice(0, MAX_OCR_API_IMAGES);

  try {
    const { PSM } = await import('tesseract.js');
    worker = await createLocalTesseractWorker({
      psm: PSM.SINGLE_BLOCK,
      onRecognizeProgress: (progress) => {
        opts?.onProgress?.({
          stage: 'ocr',
          progressPct: Math.min(88, Math.round(35 + progress * 53)),
          message: `Lese Kassenbon-Zeilen (${Math.round(progress * 100)} %) …`,
        });
      },
    });

    const enhancedResult = await recognizeSinglePass(
      worker,
      bounded,
      PSM.SINGLE_BLOCK,
      opts?.hintStore,
      [PSM.SINGLE_COLUMN, PSM.AUTO]
    );

    const rawCandidates = (opts?.rawFallbackFiles ?? []).slice(0, MAX_OCR_API_IMAGES);
    if (
      enhancedResult.parsed.items.length < 2 &&
      !enhancedResult.parsed.isPaymentSlipOnly &&
      rawCandidates.length > 0
    ) {
      opts?.onProgress?.({
        stage: 'ocr',
        progressPct: 84,
        message: 'Prüfe Originalaufnahme ohne Kontrastfilter …',
      });
      const rawPass = await recognizeSinglePass(
        worker,
        rawCandidates,
        PSM.AUTO,
        opts?.hintStore,
        [PSM.SINGLE_BLOCK]
      );
      const best = pickBetterReceiptOcrCandidate([enhancedResult, rawPass]);
      opts?.onProgress?.({
        stage: 'parsing',
        progressPct: 95,
        message: 'Werte Positionen, Mengen & Summe aus …',
      });
      return best;
    }

    opts?.onProgress?.({
      stage: 'parsing',
      progressPct: 95,
      message: 'Werte Positionen, Mengen & Summe aus …',
    });
    return enhancedResult;
  } catch (err) {
    const detail = err instanceof Error ? err.message : '';
    throw new Error(
      detail && /rechtzeitig|zu lange|network|fetch|worker|script|load|wasm/i.test(detail)
        ? `${detail} Alternativ kannst du den digitalen eBon als PDF oder Text direkt einfügen.`
        : 'Kassenbon-Texterkennung fehlgeschlagen. Bitte prüfen oder den eBon als PDF bzw. Text einfügen.'
    );
  } finally {
    await terminateWorkerSafely(worker);
  }
}

/**
 * Runs receipt OCR locally inside the browser via Tesseract.js (deu)
 * on Blue4est-enhanced receipt images, then parses lines deterministically.
 */
export async function recognizeReceiptImagesInBrowser(
  files: File[],
  opts?: {
    hintStore?: string;
    rotation?: QuarterTurn;
    skipEnhance?: boolean;
    onProgress?: (p: ReceiptOcrProgress) => void;
  }
): Promise<{ parsed: ParsedReceiptResult; rawText: string; detectedBluePaper: boolean }> {
  if (files.length === 0) {
    throw new Error('Keine Bon-Bilder übergeben.');
  }

  const enhancedFiles: File[] = [];
  let detectedBluePaper = false;
  if (opts?.skipEnhance) {
    enhancedFiles.push(...files.slice(0, MAX_OCR_API_IMAGES));
  } else {
    opts?.onProgress?.({
      stage: 'preparing',
      progressPct: 12,
      message: 'Bereite Kassenbon-Kontrast vor …',
    });
    for (const rawFile of files.slice(0, MAX_OCR_API_IMAGES)) {
      const enhanced = await normalizeAndRotateImageFile(
        rawFile,
        opts?.rotation ?? 0,
        RECEIPT_MAX_SIDE,
        0.89,
        true,
        true
      );
      enhancedFiles.push(enhanced.file);
      if (enhanced.detectedBluePaper) {
        detectedBluePaper = true;
      }
      URL.revokeObjectURL(enhanced.previewUrl);
    }
  }

  const { parsed, rawText } = await runTesseractOnPreparedFiles(enhancedFiles, opts);
  return { parsed, rawText, detectedBluePaper };
}

/**
 * Tries optional server-side OCR endpoint (/api/receipts/ocr) first,
 * falling back automatically to in-browser Tesseract.js OCR + deterministic German parser.
 */
export async function recognizeReceiptSmart(
  files: File[],
  opts?: {
    hintStore?: string;
    rotation?: QuarterTurn;
    alreadyEnhancedFlags?: boolean[];
    rawFiles?: File[];
    onProgress?: (p: ReceiptOcrProgress) => void;
  }
): Promise<{ parsed: ParsedReceiptResult; rawText: string; detectedBluePaper: boolean; previewDataUrl?: string }> {
  if (files.length === 0) {
    throw new Error('Keine Bon-Bilder übergeben.');
  }

  const boundedFiles = files.slice(0, MAX_OCR_API_IMAGES);
  const allAlreadyPrepared = boundedFiles.every((_, idx) => Boolean(opts?.alreadyEnhancedFlags?.[idx]));

  if (!allAlreadyPrepared) {
    opts?.onProgress?.({
      stage: 'preparing',
      progressPct: 12,
      message: 'Optimiere Kontrast (inkl. Blue4est-Erkennung) …',
    });
  }

  const enhancedFiles: File[] = [];
  const rawFallbackFiles: File[] = [];
  let detectedBluePaper = false;
  for (let idx = 0; idx < boundedFiles.length; idx += 1) {
    const rawFile = boundedFiles[idx];
    if (opts?.alreadyEnhancedFlags?.[idx]) {
      enhancedFiles.push(rawFile);
      if (opts?.rawFiles?.[idx]) {
        rawFallbackFiles.push(opts.rawFiles[idx]);
      }
      continue;
    }
    const rawNormalized = await normalizeAndRotateImageFile(
      rawFile,
      opts?.rotation ?? 0,
      RECEIPT_MAX_SIDE,
      0.88,
      false,
      true
    );
    rawFallbackFiles.push(rawNormalized.file);
    URL.revokeObjectURL(rawNormalized.previewUrl);

    const enhanced = await normalizeAndRotateImageFile(
      rawFile,
      opts?.rotation ?? 0,
      RECEIPT_MAX_SIDE,
      0.89,
      true,
      true
    );
    enhancedFiles.push(enhanced.file);
    if (enhanced.detectedBluePaper) {
      detectedBluePaper = true;
    }
    URL.revokeObjectURL(enhanced.previewUrl);
  }

  let previewDataUrl: string | undefined;
  try {
    previewDataUrl = await fileToDataUrl(enhancedFiles[0]);
  } catch {
    previewDataUrl = undefined;
  }

  if (shouldTryServerReceiptOcr()) {
    try {
      const dataUrls: string[] = [];
      for (let i = 0; i < enhancedFiles.length; i += 1) {
        dataUrls.push(i === 0 && previewDataUrl ? previewDataUrl : await fileToDataUrl(enhancedFiles[i]));
      }
      if (isOcrPayloadWithinLimit(dataUrls)) {
        const res = await fetch('/api/receipts/ocr', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'SparKueche',
          },
          body: JSON.stringify({
            images: enhancedFiles.map((f, idx) => ({
              name: f.name,
              dataUrl: dataUrls[idx],
            })),
            store: opts?.hintStore || '',
          }),
          signal: AbortSignal.timeout(28_000),
        });
        dataUrls.length = 0;
        if (res.status === 404 || res.status === 405) {
          serverOcrUnavailableCached = true;
        } else if (res.ok) {
          const payload = (await res.json()) as {
            handled?: boolean;
            reason?: string;
            parsed?: ParsedReceiptResult;
            rawText?: string;
          };
          if (payload.handled && payload.parsed) {
            return {
              parsed: payload.parsed,
              rawText: payload.rawText || '',
              detectedBluePaper,
              previewDataUrl,
            };
          }
          if (payload.reason === 'no_server_ocr_configured') {
            serverOcrUnavailableCached = true;
          }
        }
      }
    } catch {
      // Fall back to in-browser deterministic Tesseract OCR
    }
  }

  const { parsed, rawText } = await runTesseractOnPreparedFiles(enhancedFiles, {
    hintStore: opts?.hintStore,
    rawFallbackFiles,
    onProgress: opts?.onProgress,
  });
  return {
    parsed,
    rawText,
    detectedBluePaper,
    previewDataUrl,
  };
}

/**
 * Parses a supermarket PDF eBon (e.g. REWE, Edeka, Lidl Plus, Kaufland) deterministically
 * using positioned PDF text extraction, falling back to page rendering + OCR for scanned image PDFs.
 */
export async function importPdfReceiptFile(
  file: File,
  opts?: {
    hintStore?: string;
    onProgress?: (p: ReceiptOcrProgress) => void;
  }
): Promise<{
  parsed: ParsedReceiptResult;
  rawText: string;
  pageCount: number;
  usedImageFallback: boolean;
  previewDataUrl?: string;
}> {
  if (file.size > MAX_PDF_EBON_BYTES) {
    throw new Error('Die PDF-Datei überschreitet das Limit von 15 MB.');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasPdfHeader(bytes)) {
    throw new Error('Die ausgewählte Datei ist keine gültige PDF-Datei.');
  }

  opts?.onProgress?.({
    stage: 'parsing',
    progressPct: 30,
    message: 'Lese PDF-eBon aus …',
  });

  const extracted = await extractReceiptTextFromPdfBytes(bytes);
  const parsedText = parseGermanReceiptText(extracted.text, {
    hintStore: opts?.hintStore,
    engine: 'deterministic_text',
  });

  const hasUsableTextResult =
    parsedText.items.length > 0 ||
    parsedText.isPaymentSlipOnly ||
    (parsedText.printedTotalEur !== null && parsedText.printedTotalEur > 0);

  if (hasUsableTextResult || typeof document === 'undefined') {
    return {
      parsed: parsedText,
      rawText: extracted.text,
      pageCount: extracted.pageCount,
      usedImageFallback: false,
    };
  }

  // Fallback for image-only / scanned PDFs containing zero selectable text rows
  opts?.onProgress?.({
    stage: 'preparing',
    progressPct: 40,
    message: 'PDF enthält kein Text-Layer — wandle Seiten für Texterkennung um …',
  });

  const renderedPages = await renderPdfPagesToReceiptImages(bytes, { maxPages: 3, maxSide: RECEIPT_MAX_SIDE });
  if (renderedPages.length === 0) {
    return {
      parsed: parsedText,
      rawText: extracted.text,
      pageCount: extracted.pageCount,
      usedImageFallback: false,
    };
  }

  const ocrOut = await recognizeReceiptSmart(renderedPages, {
    hintStore: opts?.hintStore,
    onProgress: opts?.onProgress,
  });
  return {
    parsed: ocrOut.parsed,
    rawText: ocrOut.rawText || extracted.text,
    pageCount: extracted.pageCount,
    usedImageFallback: true,
    previewDataUrl: ocrOut.previewDataUrl,
  };
}
