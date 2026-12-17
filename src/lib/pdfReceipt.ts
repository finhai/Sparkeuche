import { normalizeQuarterTurn } from './imageOrientation';

export interface PdfPositionedTextItem {
  str: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  hasEOL?: boolean;
}

const PDF_MAGIC = '%PDF-';

export function hasPdfHeader(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length < 5) return false;
  // Some generators prepend a UTF-8 BOM or leading whitespace before %PDF-
  const probeLen = Math.min(bytes.length, 64);
  let ascii = '';
  for (let i = 0; i < probeLen; i += 1) {
    ascii += String.fromCharCode(bytes[i]);
  }
  return ascii.includes(PDF_MAGIC);
}

export function isPdfFile(file: Pick<File, 'name' | 'type'>): boolean {
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  return mime === 'application/pdf' || mime === 'application/x-pdf' || /\.pdf$/i.test(name);
}

/**
 * Reconstructs visual reading rows from positioned PDF text items.
 * Supermarket eBons (REWE, EDEKA, Lidl Plus, Kaufland, Penny) typically emit
 * item name and right-aligned price/tax-class in separate text operators sharing ~the same baseline Y.
 */
export function reconstructLinesFromPdfTextItems(
  items: PdfPositionedTextItem[],
  yTolerance = 3.5
): string[] {
  const clean = items
    .map((it) => ({
      str: (it.str || '').replace(/\u00a0/g, ' '),
      x: Number.isFinite(it.x) ? it.x : 0,
      y: Number.isFinite(it.y) ? it.y : 0,
      width: Number.isFinite(it.width) && (it.width ?? 0) > 0 ? Number(it.width) : 0,
      hasEOL: Boolean(it.hasEOL),
    }))
    .filter((it) => it.str.trim().length > 0 || it.hasEOL);

  if (clean.length === 0) return [];

  // PDF coordinate Y increases upward on the page; sort top-to-bottom descending Y, left-to-right X.
  clean.sort((a, b) => b.y - a.y || a.x - b.x);

  const rows: Array<{ anchorY: number; tokens: typeof clean }> = [];
  for (const tok of clean) {
    const lastRow = rows[rows.length - 1];
    if (!lastRow || Math.abs(lastRow.anchorY - tok.y) > yTolerance) {
      rows.push({ anchorY: tok.y, tokens: [tok] });
    } else {
      lastRow.tokens.push(tok);
    }
  }

  const lines: string[] = [];
  for (const row of rows) {
    row.tokens.sort((a, b) => a.x - b.x);
    let line = '';
    let prevRightX: number | null = null;
    for (const tok of row.tokens) {
      const piece = tok.str.trim();
      if (!piece) continue;
      if (prevRightX !== null) {
        const gap = tok.x - prevRightX;
        if (gap > 1.8 && !line.endsWith(' ')) {
          line += ' ';
        }
      }
      line += piece;
      const estimatedWidth = tok.width > 0 ? tok.width : piece.length * 4.2;
      prevRightX = tok.x + estimatedWidth;
    }
    const trimmed = line.replace(/\s{2,}/g, ' ').trim();
    if (trimmed) {
      lines.push(trimmed);
    }
  }

  return lines;
}

async function loadPdfJsModule(): Promise<typeof import('pdfjs-dist/legacy/build/pdf.mjs')> {
  if (typeof window !== 'undefined') {
    const mod = await import('pdfjs-dist');
    if (mod.GlobalWorkerOptions) {
      mod.GlobalWorkerOptions.workerSrc = '/ocr/pdf.worker.min.mjs';
    }
    return mod as unknown as typeof import('pdfjs-dist/legacy/build/pdf.mjs');
  }
  return import('pdfjs-dist/legacy/build/pdf.mjs');
}

export async function extractReceiptTextFromPdfBytes(
  pdfBytes: Uint8Array,
  opts?: { maxPages?: number }
): Promise<{ text: string; pageCount: number }> {
  if (!hasPdfHeader(pdfBytes)) {
    throw new Error('Die ausgewählte Datei ist keine gültige PDF-Datei.');
  }
  const pdfjs = await loadPdfJsModule();
  const maxPages = Math.max(1, Math.min(20, opts?.maxPages ?? 8));

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(pdfBytes),
    verbosity: 0,
    isEvalSupported: false,
    useSystemFonts: true,
    ...(typeof window === 'undefined' ? { disableWorker: true } : {}),
  } as Parameters<typeof pdfjs.getDocument>[0]);

  const doc = await loadingTask.promise;
  try {
    const pageCount = doc.numPages;
    const pagesToRead = Math.min(pageCount, maxPages);
    const pageTexts: string[] = [];

    for (let pageNo = 1; pageNo <= pagesToRead; pageNo += 1) {
      const page = await doc.getPage(pageNo);
      try {
        const content = await page.getTextContent();
        const positioned: PdfPositionedTextItem[] = [];
        for (const rawItem of content.items) {
          if (!rawItem || typeof rawItem !== 'object' || !('str' in rawItem)) continue;
          const item = rawItem as {
            str: string;
            transform?: number[];
            width?: number;
            height?: number;
            hasEOL?: boolean;
          };
          const tr = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
          positioned.push({
            str: item.str,
            x: Number(tr[4]) || 0,
            y: Number(tr[5]) || 0,
            width: item.width,
            height: item.height,
            hasEOL: item.hasEOL,
          });
        }
        const lines = reconstructLinesFromPdfTextItems(positioned);
        if (lines.length > 0) {
          pageTexts.push(lines.join('\n'));
        }
      } finally {
        page.cleanup();
      }
    }

    return {
      text: pageTexts.join('\n').trim(),
      pageCount,
    };
  } finally {
    const anyDoc = doc as unknown as { destroy?: () => Promise<void> };
    const anyTask = loadingTask as unknown as { destroy?: () => Promise<void> };
    if (typeof anyDoc.destroy === 'function') {
      await anyDoc.destroy().catch(() => {});
    } else if (typeof anyTask.destroy === 'function') {
      await anyTask.destroy().catch(() => {});
    }
  }
}

/**
 * Fallback for rasterized / scanned image-only PDFs inside the browser:
 * renders up to 3 pages at a crisp bounded scale to JPEG files for OCR.
 */
export async function renderPdfPagesToReceiptImages(
  pdfBytes: Uint8Array,
  opts?: { maxPages?: number; maxSide?: number }
): Promise<File[]> {
  if (typeof document === 'undefined' || !hasPdfHeader(pdfBytes)) {
    return [];
  }
  const pdfjs = await loadPdfJsModule();
  const maxPages = Math.max(1, Math.min(4, opts?.maxPages ?? 3));
  const maxSide = Math.max(800, Math.min(1800, opts?.maxSide ?? 1600));

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(pdfBytes),
    verbosity: 0,
    useSystemFonts: true,
  } as Parameters<typeof pdfjs.getDocument>[0]);
  const doc = await loadingTask.promise;
  const files: File[] = [];

  try {
    const pagesToRender = Math.min(doc.numPages, maxPages);
    for (let pageNo = 1; pageNo <= pagesToRender; pageNo += 1) {
      const page = await doc.getPage(pageNo);
      const baseViewport = page.getViewport({ scale: 1 });
      const longestBase = Math.max(baseViewport.width, baseViewport.height, 1);
      const scale = Math.min(2.4, Math.max(1.2, maxSide / longestBase));
      const viewport = page.getViewport({ scale, rotation: normalizeQuarterTurn(0) });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport, canvas } as Parameters<typeof page.render>[0]).promise;
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9)
        );
        if (blob) {
          files.push(new File([blob], `ebon-seite-${pageNo}.jpg`, { type: 'image/jpeg' }));
        }
      } finally {
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup();
      }
    }
  } finally {
    const anyDoc = doc as unknown as { destroy?: () => Promise<void> };
    const anyTask = loadingTask as unknown as { destroy?: () => Promise<void> };
    if (typeof anyDoc.destroy === 'function') {
      await anyDoc.destroy().catch(() => {});
    } else if (typeof anyTask.destroy === 'function') {
      await anyTask.destroy().catch(() => {});
    }
  }

  return files;
}
