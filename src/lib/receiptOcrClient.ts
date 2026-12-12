import { normalizeAndRotateImageFile } from './imageOrientation';
import { parseGermanReceiptText, type ParsedReceiptResult } from './receiptParser';
import type { QuarterTurn } from './types';

export interface ReceiptOcrProgress {
  stage: 'preparing' | 'ocr' | 'parsing';
  progressPct: number;
  message: string;
}

/**
 * Merges raw OCR lines from overlapping multi-photo receipt strips
 * while avoiding duplicate adjacent lines from top/bottom overlap zones.
 */
function mergeMultiPhotoOcrTexts(pages: string[]): string {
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

async function runTesseractOnPreparedFiles(
  preparedFiles: File[],
  opts?: {
    hintStore?: string;
    onProgress?: (p: ReceiptOcrProgress) => void;
  }
): Promise<{ parsed: ParsedReceiptResult; rawText: string }> {
  opts?.onProgress?.({
    stage: 'ocr',
    progressPct: 30,
    message: 'Starte lokale Texterkennung (kein LLM) …',
  });

  const { createWorker, PSM } = await import('tesseract.js');
  const worker = await createWorker('deu', 1, {
    logger: (m: { status?: string; progress?: number }) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') {
        opts?.onProgress?.({
          stage: 'ocr',
          progressPct: Math.min(88, Math.round(35 + m.progress * 53)),
          message: `Lese Kassenbon-Zeilen (${Math.round(m.progress * 100)} %) …`,
        });
      }
    },
  });

  const pageTexts: string[] = [];
  try {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_COLUMN,
      preserve_interword_spaces: '1',
    });
    for (let i = 0; i < preparedFiles.length; i += 1) {
      const result = await worker.recognize(preparedFiles[i]);
      const txt = (result?.data?.text || '').trim();
      if (txt) pageTexts.push(txt);
    }
  } finally {
    await worker.terminate().catch(() => {});
  }

  opts?.onProgress?.({
    stage: 'parsing',
    progressPct: 95,
    message: 'Werte Positionen, Mengen & Summe aus …',
  });

  const rawText = mergeMultiPhotoOcrTexts(pageTexts);
  const parsed = parseGermanReceiptText(rawText, {
    hintStore: opts?.hintStore,
    engine: 'ocr_deterministic',
  });

  return { parsed, rawText };
}

/**
 * Runs real non-LLM OCR locally inside the browser via Tesseract.js (deu)
 * on Blue4est-enhanced receipt images, then parses lines deterministically.
 */
export async function recognizeReceiptImagesInBrowser(
  files: File[],
  opts?: {
    hintStore?: string;
    rotation?: QuarterTurn;
    onProgress?: (p: ReceiptOcrProgress) => void;
  }
): Promise<{ parsed: ParsedReceiptResult; rawText: string; detectedBluePaper: boolean }> {
  if (files.length === 0) {
    throw new Error('Keine Bon-Bilder übergeben.');
  }

  opts?.onProgress?.({
    stage: 'preparing',
    progressPct: 12,
    message: 'Bereite Blue4est-/Kontrast-Vorverarbeitung vor …',
  });

  const enhancedFiles: File[] = [];
  let detectedBluePaper = false;
  for (const rawFile of files) {
    const enhanced = await normalizeAndRotateImageFile(
      rawFile,
      opts?.rotation ?? 0,
      2400,
      0.92,
      true
    );
    enhancedFiles.push(enhanced.file);
    if (enhanced.detectedBluePaper) {
      detectedBluePaper = true;
    }
    URL.revokeObjectURL(enhanced.previewUrl);
  }

  const { parsed, rawText } = await runTesseractOnPreparedFiles(enhancedFiles, opts);
  return { parsed, rawText, detectedBluePaper };
}

/**
 * Tries optional server-side non-LLM OCR endpoint (/api/receipts/ocr) first
 * (for configured PaddleOCR / RapidOCR / Mindee / Azure Receipt API), falling back
 * automatically to in-browser Tesseract.js OCR + deterministic German parser.
 */
export async function recognizeReceiptSmart(
  files: File[],
  opts?: {
    hintStore?: string;
    rotation?: QuarterTurn;
    onProgress?: (p: ReceiptOcrProgress) => void;
  }
): Promise<{ parsed: ParsedReceiptResult; rawText: string; detectedBluePaper: boolean; previewDataUrl?: string }> {
  if (files.length === 0) {
    throw new Error('Keine Bon-Bilder übergeben.');
  }

  opts?.onProgress?.({
    stage: 'preparing',
    progressPct: 12,
    message: 'Optimiere Kontrast (inkl. Blue4est-Erkennung) …',
  });

  const enhancedFiles: File[] = [];
  let detectedBluePaper = false;
  for (const rawFile of files) {
    const enhanced = await normalizeAndRotateImageFile(
      rawFile,
      opts?.rotation ?? 0,
      2400,
      0.92,
      true
    );
    enhancedFiles.push(enhanced.file);
    if (enhanced.detectedBluePaper) {
      detectedBluePaper = true;
    }
    URL.revokeObjectURL(enhanced.previewUrl);
  }

  const dataUrls = await Promise.all(enhancedFiles.map((f) => fileToDataUrl(f)));

  try {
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
    });
    if (res.ok) {
      const payload = (await res.json()) as {
        handled?: boolean;
        parsed?: ParsedReceiptResult;
        rawText?: string;
      };
      if (payload.handled && payload.parsed) {
        return {
          parsed: payload.parsed,
          rawText: payload.rawText || '',
          detectedBluePaper,
          previewDataUrl: dataUrls[0],
        };
      }
    }
  } catch {
    // Fall back to in-browser deterministic Tesseract OCR
  }

  const { parsed, rawText } = await runTesseractOnPreparedFiles(enhancedFiles, opts);
  return {
    parsed,
    rawText,
    detectedBluePaper,
    previewDataUrl: dataUrls[0],
  };
}
