import { isServerMode } from './api';
import {
  detectLikelySidewaysReceipt,
  normalizeAndRotateImageFile,
  RECEIPT_MAX_SIDE,
  rotateImageFileClockwise,
  splitTallReceiptFileForBrowserOcr,
} from './imageOrientation';
import {
  extractReceiptTextFromPdfBytes,
  hasPdfHeader,
  renderPdfPagesToReceiptImages,
} from './pdfReceipt';
import {
  isLikelyGarbledOcrName,
  isReceiptParseComplete,
  parseGermanReceiptText,
  reconstructLinesFromWordBoxes,
  type OcrWordBox,
  type ParsedReceiptResult,
} from './receiptParser';
import type { QuarterTurn } from './types';

export interface ReceiptOcrProgress {
  stage: 'preparing' | 'ocr' | 'parsing';
  progressPct: number;
  message: string;
}

const MAX_OCR_API_IMAGES = 8;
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

function normalizeOverlapLine(line: string): string {
  return line
    .toLowerCase()
    .replace(/€/g, '')
    .replace(/(\d)[.,](\d{2})\b/g, '$1.$2')
    .replace(/\s+[ab84]\s*$/i, '')
    .replace(/[^a-z0-9äöüß.]/g, '')
    .trim();
}

function overlapLinesMatch(a: string, b: string): boolean {
  const na = normalizeOverlapLine(a);
  const nb = normalizeOverlapLine(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length < 5 || nb.length < 5) return false;
  const shorter = na.length <= nb.length ? na : nb;
  const longer = na.length <= nb.length ? nb : na;
  if (longer.includes(shorter) && shorter.length / longer.length >= 0.78) {
    return true;
  }
  // Lightweight positional character similarity for minor OCR noise (e.g. 1/l, 0/O, tax digit)
  const maxLen = Math.max(na.length, nb.length);
  if (Math.abs(na.length - nb.length) > Math.max(2, Math.floor(maxLen * 0.18))) return false;
  let matches = 0;
  const minLen = Math.min(na.length, nb.length);
  for (let i = 0; i < minLen; i += 1) {
    if (na[i] === nb[i]) matches += 1;
  }
  return matches / maxLen >= 0.8;
}

/**
 * Merges raw OCR lines from overlapping multi-photo receipt strips into one receipt,
 * aligning the bottom overlap of section N with the top overlap of section N+1
 * even when Tesseract introduces minor noise differences.
 */
export function mergeMultiPhotoOcrTexts(pages: string[]): string {
  if (pages.length <= 1) return pages[0] || '';
  const merged: string[] = [];
  for (const page of pages) {
    const lines = page
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;
    if (merged.length === 0) {
      merged.push(...lines);
      continue;
    }

    const tailWindowSize = Math.min(12, merged.length);
    const headWindowSize = Math.min(12, lines.length);
    const maxOverlap = Math.min(tailWindowSize, headWindowSize);

    let bestOverlap = 0;
    for (let len = maxOverlap; len >= 2; len -= 1) {
      let matchedCount = 0;
      for (let k = 0; k < len; k += 1) {
        if (overlapLinesMatch(merged[merged.length - len + k], lines[k])) {
          matchedCount += 1;
        }
      }
      if (matchedCount >= Math.max(2, Math.ceil(len * 0.75))) {
        bestOverlap = len;
        break;
      }
    }

    if (bestOverlap > 0) {
      merged.push(...lines.slice(bestOverlap));
      continue;
    }

    // Fallback: skip individual overlapping header lines matching recent tail lines
    const tail = merged.slice(-8);
    const consumedTailIdx = new Set<number>();
    let startIdx = 0;
    for (let i = 0; i < Math.min(6, lines.length); i += 1) {
      const matchPos = tail.findIndex(
        (tLine, tIdx) => !consumedTailIdx.has(tIdx) && overlapLinesMatch(tLine, lines[i])
      );
      if (matchPos >= 0) {
        consumedTailIdx.add(matchPos);
        startIdx = i + 1;
      } else if (startIdx > 0) {
        break;
      }
    }
    merged.push(...lines.slice(startIdx));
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
      user_defined_dpi: '300',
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
  const garbledCount = parsed.items.filter((it) => isLikelyGarbledOcrName(it.name)).length;
  score -= garbledCount * 95;
  if (parsed.isPaymentSlipOnly) score += 60;
  if (parsed.printedTotalEur !== null && parsed.printedTotalEur > 0) {
    score += 35;
    const diff = Math.abs(parsed.parsedItemsTotalEur - parsed.printedTotalEur);
    if (diff <= 0.05 && parsed.items.length >= 1) {
      score += 180;
    } else if (diff <= 0.5 && parsed.items.length >= 1) {
      score += 90;
    } else if (diff > Math.max(1.0, parsed.printedTotalEur * 0.15)) {
      score -= 80;
    }
  }
  if (parsed.receiptDateIso) score += 20;
  if (parsed.confidence === 'high') score += 45;
  else if (parsed.confidence === 'medium') score += 20;
  score += Math.min(20, Math.floor((rawText || '').trim().length / 20));
  return score;
}

export function needsReceiptOcrRetry(parsed: ParsedReceiptResult, rawText = ''): boolean {
  if (parsed.isPaymentSlipOnly) return false;
  if (!isReceiptParseComplete(parsed, rawText)) return true;
  if (parsed.items.length < 3 && parsed.printedTotalEur === null) return true;
  if (
    parsed.printedTotalEur !== null &&
    parsed.printedTotalEur > 0 &&
    Math.abs(parsed.parsedItemsTotalEur - parsed.printedTotalEur) > 0.05
  ) {
    return true;
  }
  if (parsed.items.some((it) => isLikelyGarbledOcrName(it.name))) return true;
  return false;
}

function isStrongReconciledReceipt(parsed: ParsedReceiptResult): boolean {
  if (parsed.isPaymentSlipOnly) return true;
  if (parsed.items.length < 2 || parsed.printedTotalEur === null || parsed.printedTotalEur <= 0) {
    return false;
  }
  const diff = Math.abs(parsed.parsedItemsTotalEur - parsed.printedTotalEur);
  const garbled = parsed.items.filter((it) => isLikelyGarbledOcrName(it.name)).length;
  return diff <= 0.05 && garbled === 0;
}

export function pickBetterReceiptOcrCandidate<
  T extends { parsed: ParsedReceiptResult; rawText: string }
>(candidates: T[]): T {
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

export function parseTesseractTsvWordBoxes(tsv: string): OcrWordBox[] {
  const words: OcrWordBox[] = [];
  if (!tsv) return words;
  const lines = tsv.split(/\r?\n/);
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    const cols = line.split('\t');
    if (cols.length < 12) continue;
    const level = Number(cols[0]);
    if (level !== 5) continue;
    const left = Number(cols[6]);
    const top = Number(cols[7]);
    const width = Number(cols[8]);
    const height = Number(cols[9]);
    const conf = Number(cols[10]);
    const text = cols.slice(11).join('\t').trim();
    if (!text || conf < 15) continue;
    words.push({
      text,
      x0: left,
      y0: top,
      x1: left + Math.max(1, width),
      y1: top + Math.max(1, height),
      conf,
    });
  }
  return words;
}

function extractLayoutAwareTextFromTesseractData(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const d = data as {
    text?: string;
    tsv?: string | null;
    blocks?: Array<{
      paragraphs?: Array<{
        lines?: Array<{
          words?: Array<{ text?: string; bbox?: { x0: number; y0: number; x1: number; y1: number }; confidence?: number }>;
        }>;
      }>;
    }> | null;
  };
  const plainText = (d.text || '').trim();
  let wordBoxes: OcrWordBox[] = [];
  if (typeof d.tsv === 'string' && d.tsv.trim()) {
    wordBoxes = parseTesseractTsvWordBoxes(d.tsv);
  }
  if (wordBoxes.length === 0 && Array.isArray(d.blocks)) {
    for (const block of d.blocks) {
      for (const para of block.paragraphs ?? []) {
        for (const line of para.lines ?? []) {
          for (const w of line.words ?? []) {
            const txt = (w.text || '').trim();
            if (!txt || !w.bbox) continue;
            if (typeof w.confidence === 'number' && w.confidence < 15) continue;
            wordBoxes.push({
              text: txt,
              x0: w.bbox.x0,
              y0: w.bbox.y0,
              x1: w.bbox.x1,
              y1: w.bbox.y1,
              conf: w.confidence,
            });
          }
        }
      }
    }
  }
  if (wordBoxes.length === 0) return plainText;
  const stitched = reconstructLinesFromWordBoxes(wordBoxes).join('\n').trim();
  if (!stitched) return plainText;
  if (!plainText) return stitched;
  const stitchedScore = scoreParsedReceiptQuality(parseGermanReceiptText(stitched), stitched);
  const plainScore = scoreParsedReceiptQuality(parseGermanReceiptText(plainText), plainText);
  return stitchedScore >= plainScore ? stitched : plainText;
}

async function expandTallReceiptFilesForBrowser(files: File[], maxTotal = MAX_OCR_API_IMAGES): Promise<File[]> {
  const expanded: File[] = [];
  for (const file of files) {
    if (expanded.length >= maxTotal) break;
    const strips = await splitTallReceiptFileForBrowserOcr(file, {
      maxStrips: Math.max(2, maxTotal - expanded.length),
    });
    for (const strip of strips) {
      if (expanded.length >= maxTotal) break;
      expanded.push(strip);
    }
  }
  return expanded.length > 0 ? expanded : files.slice(0, maxTotal);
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
    user_defined_dpi: '300',
  });
  const pageTexts: string[] = [];
  for (let i = 0; i < bounded.length; i += 1) {
    const result = await withTimeout(
      worker.recognize(bounded[i], {}, { text: true, tsv: true, blocks: true }),
      OCR_RECOGNIZE_TIMEOUT_MS,
      `Texterkennung für Bon-Abschnitt ${i + 1} dauerte zu lange.`
    );
    const txt = extractLayoutAwareTextFromTesseractData(result?.data);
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
    needsReceiptOcrRetry(primaryParsed, primaryText) &&
    extraPsmsOnLowItems.length > 0 &&
    bounded.length > 0
  ) {
    for (const altPsm of extraPsmsOnLowItems) {
      await worker.setParameters({
        tessedit_pageseg_mode: altPsm,
        preserve_interword_spaces: '1',
        user_defined_dpi: '300',
      });
      const altPages: string[] = [];
      for (let i = 0; i < bounded.length; i += 1) {
        const retryRes = await withTimeout(
          worker.recognize(bounded[i], {}, { text: true, tsv: true, blocks: true }),
          OCR_RECOGNIZE_TIMEOUT_MS,
          `Zweitprüfung für Kassenbon (Abschnitt ${i + 1}) dauerte zu lange.`
        );
        const retryTxt = extractLayoutAwareTextFromTesseractData(retryRes?.data);
        if (retryTxt) altPages.push(retryTxt);
      }
      const altText = mergeMultiPhotoOcrTexts(altPages);
      const altParsed = parseGermanReceiptText(altText, {
        hintStore,
        engine: 'ocr_deterministic',
      });
      candidates.push({ parsed: altParsed, rawText: altText });
      if (isStrongReconciledReceipt(altParsed)) {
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
    autoRotate?: boolean;
    rawFallbackFiles?: File[];
    onProgress?: (p: ReceiptOcrProgress) => void;
  }
): Promise<{ parsed: ParsedReceiptResult; rawText: string; winningFile?: File }> {
  const autoRotate = opts?.autoRotate !== false;
  opts?.onProgress?.({
    stage: 'ocr',
    progressPct: 30,
    message: 'Lade Texterkennung …',
  });

  let worker: Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>> | null = null;
  const sourceUnsplit = preparedFiles.slice(0, MAX_OCR_API_IMAGES);
  const bounded = await expandTallReceiptFilesForBrowser(sourceUnsplit);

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

    const candidates: Array<{ parsed: ParsedReceiptResult; rawText: string; winningFile?: File }> = [];
    const rawCandidatesRaw = (opts?.rawFallbackFiles ?? []).slice(0, MAX_OCR_API_IMAGES);
    // Prefer rotating clean unenhanced images so faint thermal characters inside shadow creases
    // are NOT irreversibly crushed before orientation recovery.
    const rotationBaseUnsplit = rawCandidatesRaw.length > 0 ? rawCandidatesRaw : sourceUnsplit;
    const likelySideways =
      autoRotate && typeof document !== 'undefined' && rotationBaseUnsplit.length > 0
        ? await detectLikelySidewaysReceipt(rotationBaseUnsplit[0])
        : false;

    const runOrientationSweep = async (
      angles: QuarterTurn[],
      baseBatch: File[] = rotationBaseUnsplit
    ): Promise<void> => {
      for (let rIdx = 0; rIdx < angles.length; rIdx += 1) {
        const angle = angles[rIdx];
        opts?.onProgress?.({
          stage: 'ocr',
          progressPct: Math.min(92, 62 + rIdx * 10),
          message: `Drehe Bon automatisch (${angle}°) …`,
        });
        const rotatedBatch: File[] = [];
        const createdPreviewUrls: string[] = [];
        for (const baseFile of baseBatch) {
          const rot = await rotateImageFileClockwise(baseFile, angle, RECEIPT_MAX_SIDE, 0.9);
          rotatedBatch.push(rot.file);
          createdPreviewUrls.push(rot.previewUrl);
        }
        try {
          // Split tall receipts AFTER rotating upright so prices stay sharp
          const rotatedExpanded = await expandTallReceiptFilesForBrowser(rotatedBatch);
          const rotResult = await recognizeSinglePass(
            worker!,
            rotatedExpanded,
            PSM.SINGLE_BLOCK,
            opts?.hintStore,
            [PSM.AUTO]
          );
          candidates.push({ ...rotResult, winningFile: rotatedBatch[0] });
          bestSoFar = pickBetterReceiptOcrCandidate(candidates);
          if (isStrongReconciledReceipt(bestSoFar.parsed)) {
            break;
          }
        } finally {
          for (const url of createdPreviewUrls) {
            URL.revokeObjectURL(url);
          }
        }
      }
    };

    let bestSoFar: { parsed: ParsedReceiptResult; rawText: string; winningFile?: File };

    if (likelySideways) {
      // Sideways receipt detected via projection profile: test 90° / 270° FIRST on clean images
      // before burning time on guaranteed-garbled 0° passes.
      bestSoFar = {
        parsed: parseGermanReceiptText('', { hintStore: opts?.hintStore, engine: 'ocr_deterministic' }),
        rawText: '',
        winningFile: rotationBaseUnsplit[0],
      };
      await runOrientationSweep([90, 270], rotationBaseUnsplit);
      if (
        !isStrongReconciledReceipt(bestSoFar.parsed) &&
        !bestSoFar.parsed.isPaymentSlipOnly &&
        needsReceiptOcrRetry(bestSoFar.parsed, bestSoFar.rawText) &&
        sourceUnsplit.length > 0 &&
        sourceUnsplit[0] !== rotationBaseUnsplit[0]
      ) {
        // Sideways AND pale/blue receipt: also test 90° / 270° on enhanced contrast copy
        await runOrientationSweep([90, 270], sourceUnsplit);
      }
    } else {
      const enhancedResult = await recognizeSinglePass(
        worker,
        bounded,
        PSM.SINGLE_BLOCK,
        opts?.hintStore,
        [PSM.SINGLE_COLUMN, PSM.AUTO]
      );
      candidates.push({ ...enhancedResult, winningFile: sourceUnsplit[0] });
      bestSoFar = pickBetterReceiptOcrCandidate(candidates);
    }

    if (
      needsReceiptOcrRetry(bestSoFar.parsed, bestSoFar.rawText) &&
      !bestSoFar.parsed.isPaymentSlipOnly &&
      !isStrongReconciledReceipt(bestSoFar.parsed) &&
      rawCandidatesRaw.length > 0 &&
      !likelySideways
    ) {
      const rawCandidates = await expandTallReceiptFilesForBrowser(rawCandidatesRaw);
      opts?.onProgress?.({
        stage: 'ocr',
        progressPct: 68,
        message: 'Prüfe Originalaufnahme ohne Kontrastfilter …',
      });
      const rawPass = await recognizeSinglePass(
        worker,
        rawCandidates,
        PSM.AUTO,
        opts?.hintStore,
        [PSM.SINGLE_BLOCK]
      );
      candidates.push({ ...rawPass, winningFile: rawCandidatesRaw[0] });
      bestSoFar = pickBetterReceiptOcrCandidate(candidates);
    }

    if (
      autoRotate &&
      typeof document !== 'undefined' &&
      needsReceiptOcrRetry(bestSoFar.parsed, bestSoFar.rawText) &&
      !bestSoFar.parsed.isPaymentSlipOnly &&
      !isStrongReconciledReceipt(bestSoFar.parsed) &&
      rotationBaseUnsplit.length > 0
    ) {
      if (likelySideways) {
        const uprightFallback = await recognizeSinglePass(
          worker,
          bounded,
          PSM.SINGLE_BLOCK,
          opts?.hintStore,
          [PSM.AUTO]
        );
        candidates.push({ ...uprightFallback, winningFile: sourceUnsplit[0] });
        bestSoFar = pickBetterReceiptOcrCandidate(candidates);
      }
      if (!isStrongReconciledReceipt(bestSoFar.parsed)) {
        const remainingAngles: QuarterTurn[] = likelySideways ? [180] : [90, 270, 180];
        await runOrientationSweep(remainingAngles, rotationBaseUnsplit);
      }
    }

    opts?.onProgress?.({
      stage: 'parsing',
      progressPct: 95,
      message: 'Werte Positionen, Mengen & Summe aus …',
    });
    return bestSoFar;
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
    autoRotate?: boolean;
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
    autoRotate?: boolean;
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
      message: 'Bereite Kassenbon-Foto vor …',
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
      true,
      false
    );
    rawFallbackFiles.push(rawNormalized.file);
    URL.revokeObjectURL(rawNormalized.previewUrl);

    const enhanced = await normalizeAndRotateImageFile(
      rawFile,
      opts?.rotation ?? 0,
      RECEIPT_MAX_SIDE,
      0.89,
      true,
      true,
      true
    );
    enhancedFiles.push(enhanced.file);
    if (enhanced.detectedBluePaper) {
      detectedBluePaper = true;
    }
    URL.revokeObjectURL(enhanced.previewUrl);
  }

  let ocrUploadDataUrl: string | undefined;
  let previewDataUrl: string | undefined;
  try {
    const naturalPreviewFile = rawFallbackFiles[0] || enhancedFiles[0];
    previewDataUrl = await fileToDataUrl(naturalPreviewFile);
    ocrUploadDataUrl =
      naturalPreviewFile === enhancedFiles[0] ? previewDataUrl : await fileToDataUrl(enhancedFiles[0]);
  } catch {
    previewDataUrl = undefined;
    ocrUploadDataUrl = undefined;
  }

  if (shouldTryServerReceiptOcr()) {
    try {
      const dataUrls: string[] = [];
      for (let i = 0; i < enhancedFiles.length; i += 1) {
        dataUrls.push(i === 0 && ocrUploadDataUrl ? ocrUploadDataUrl : await fileToDataUrl(enhancedFiles[i]));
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

  const { parsed, rawText, winningFile } = await runTesseractOnPreparedFiles(enhancedFiles, {
    hintStore: opts?.hintStore,
    autoRotate: opts?.autoRotate,
    rawFallbackFiles,
    onProgress: opts?.onProgress,
  });
  let finalPreviewDataUrl = previewDataUrl;
  if (winningFile && winningFile !== enhancedFiles[0] && winningFile !== rawFallbackFiles[0]) {
    try {
      finalPreviewDataUrl = await fileToDataUrl(winningFile);
    } catch {
      // Keep original previewDataUrl
    }
  }
  return {
    parsed,
    rawText,
    detectedBluePaper,
    previewDataUrl: finalPreviewDataUrl,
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
    autoRotate?: boolean;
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
    message: 'PDF enthält ein Bild statt kopierbarem Text — lese Seiten aus …',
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
    autoRotate: opts?.autoRotate,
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
