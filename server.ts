import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  fetchWeeklyOffersDeterministic,
  MAX_CUSTOM_STORES,
  MAX_STORES_PER_REQUEST,
  probeOfferSource,
  type CustomStoreInput,
} from './src/server/offerFetcher';
import { parseGermanReceiptText } from './src/lib/receiptParser';
import { extractReceiptTextFromPdfBytes, hasPdfHeader } from './src/lib/pdfReceipt';
import {
  applyPackagingTagToName,
  resolveIngredientIconKey,
  sanitizeProductName,
} from './src/lib/domain';
import { normalizeEan } from './src/lib/localCatalog';
import {
  fetchOpenFactsCandidates,
  fetchWikipediaFoodPhotoCandidates,
} from './src/lib/productPhotoFinder';
import {
  fetchProxiedPhoto,
  probeImageReachable,
} from './src/server/photoProxy';
import {
  lookupBarcodePreview,
  lookupPostalCodePreview,
} from './src/server/previewHelpers';
import { extractSafeHttpUrl } from './src/lib/tasteLearning';
import {
  authenticateBearer,
  changeUserPassword,
  checkRateLimit,
  claimInitialAdmin,
  clearRateLimit,
  createOrReplaceEmailInvite,
  getInviteAdminSettings,
  getInviteAuditLog,
  hasConfiguredEnvAdminPasscode,
  isAdminSetupAvailable,
  isSmtpConfigured,
  listEmailInvites,
  listManagedUsers,
  loginWithEmailPassword,
  normalizeEmail,
  resendEmailInvite,
  resetManagedUserPassword,
  revokeEmailInvite,
  revokeManagedUserSessions,
  revokeSessionToken,
  toPublicUser,
  updateInviteAdminSettings,
  updateManagedUser,
  type InviteRole,
} from './src/server/emailInvites';
import type { PackagingKind, PhotoCandidate } from './src/lib/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

type AsyncRouteHandler = (
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) => Promise<unknown>;

function asyncHandler(fn: AsyncRouteHandler): express.RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

interface PlanChatRequestBody {
  message?: string;
  history?: ChatHistoryTurn[];
  context?: {
    todayIso?: string;
    mealPlan?: {
      weekKey?: string;
      weekSummary?: string;
      days?: Array<{
        day?: string;
        dateIso?: string;
        mealTitle?: string;
        prepTime?: string;
        servings?: number;
        estimatedCostEur?: number;
        storeHint?: string;
        usedFromPantry?: string[];
        buyItems?: string[];
        note?: string;
      }>;
    };
    inventory?: Array<{
      name?: string;
      quantity?: number;
      amount?: string;
      status?: string;
      expiresAt?: string;
      category?: string;
      openCount?: number;
    }>;
    offers?: Array<{
      store?: string;
      product?: string;
      price?: number;
      unit?: string;
    }>;
    preferences?: {
      diet?: string;
      servings?: number;
      maxPrepMinutes?: number;
      weekendMaxPrepMinutes?: number;
      cuisines?: string[];
      cookingStyles?: string[];
      preferredFoods?: string[];
      dislikes?: string;
      cookingRhythm?: string;
      planLeftovers?: boolean;
      selectedStores?: string[];
    };
    excludedItems?: string[];
    calendarDays?: Array<{
      dateIso?: string;
      dayMode?: string;
      servings?: number;
      skipStorageConsumption?: boolean;
      plannedTitle?: string;
      note?: string;
    }>;
    cookedComponents?: Array<{
      name?: string;
      portionsRemaining?: number;
      storage?: string;
      expiresAt?: string;
    }>;
    preScoredIdeas?: Array<{
      title?: string;
      prepMinutes?: number;
      urgentHits?: string[];
      openHits?: string[];
      missingIngredients?: string[];
    }>;
    lockedCalendarDays?: Array<{
      dateIso?: string;
      dayMode?: string;
      reason?: string;
    }>;
    enabledSlots?: Array<{ label?: string; time?: string; slotType?: string }>;
    favoritePlaces?: Array<{ store?: string; distanceKm?: number; distanceIsStale?: boolean }>;
  };
}

const ALLOWED_OCR_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'image/bmp',
]);

function decodeImageDataUrl(dataUrl: string): { mime: string; buffer: Buffer } | null {
  const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) return null;
  const mime = m[1].toLowerCase();
  if (!ALLOWED_OCR_IMAGE_MIMES.has(mime)) return null;
  try {
    return { mime: mime === 'image/jpg' ? 'image/jpeg' : mime, buffer: Buffer.from(m[2], 'base64') };
  } catch {
    return null;
  }
}

async function runExternalReceiptOcrApi(
  images: Array<{ name: string; buffer: Buffer; mime: string }>,
  hintStore: string
): Promise<{ rawText: string; engineLabel: string } | null> {
  const localOcrUrl = (process.env.RECEIPT_OCR_URL || process.env.SPARKUECHE_LOCAL_OCR_URL || '').trim();
  if (localOcrUrl) {
    const pageTexts: string[] = [];
    for (const img of images.slice(0, 4)) {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(img.buffer)], { type: img.mime }), img.name || 'bon.jpg');
      if (hintStore) form.append('store', hintStore);
      const headers: Record<string, string> = {};
      const ocrKey = (process.env.RECEIPT_OCR_API_KEY || '').trim();
      if (ocrKey) headers.Authorization = `Bearer ${ocrKey}`;
      const res = await fetch(localOcrUrl, {
        method: 'POST',
        headers,
        body: form,
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) throw new Error(`OCR-Dienst HTTP ${res.status}`);
      const data = (await res.json()) as { text?: string; rawText?: string; lines?: string[] };
      const txt = data.rawText || data.text || (Array.isArray(data.lines) ? data.lines.join('\n') : '');
      if (txt.trim()) pageTexts.push(txt.trim());
    }
    if (pageTexts.length > 0) {
      return { rawText: pageTexts.join('\n'), engineLabel: 'local-ocr-http' };
    }
  }

  const mindeeKey = (process.env.MINDEE_API_KEY || '').trim();
  if (mindeeKey) {
    const pageTexts: string[] = [];
    for (const img of images.slice(0, 3)) {
      const form = new FormData();
      form.append('document', new Blob([new Uint8Array(img.buffer)], { type: img.mime }), img.name || 'bon.jpg');
      const res = await fetch('https://api.mindee.net/v1/products/mindee/expense_receipts/v5/predict', {
        method: 'POST',
        headers: { Authorization: `Token ${mindeeKey}` },
        body: form,
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) throw new Error(`Mindee Receipt API HTTP ${res.status}`);
      const data = (await res.json()) as {
        document?: {
          inference?: {
            prediction?: {
              supplier_name?: { value?: string };
              total_amount?: { value?: number };
              line_items?: Array<{ description?: string; quantity?: number; total_amount?: number }>;
            };
          };
        };
      };
      const pred = data.document?.inference?.prediction;
      if (pred) {
        const lines: string[] = [];
        if (pred.supplier_name?.value) lines.push(pred.supplier_name.value);
        for (const li of pred.line_items || []) {
          const desc = (li.description || '').trim();
          const amt = typeof li.total_amount === 'number' ? li.total_amount.toFixed(2).replace('.', ',') : '';
          if (desc && amt) lines.push(`${desc} ${amt}`);
        }
        if (typeof pred.total_amount?.value === 'number') {
          lines.push(`SUMME ${pred.total_amount.value.toFixed(2).replace('.', ',')}`);
        }
        if (lines.length > 0) pageTexts.push(lines.join('\n'));
      }
    }
    if (pageTexts.length > 0) {
      return { rawText: pageTexts.join('\n'), engineLabel: 'mindee-receipt-v5' };
    }
  }

  const azureEndpoint = (process.env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT || '').trim().replace(/\/+$/, '');
  const azureKey = (process.env.AZURE_DOCUMENT_INTELLIGENCE_KEY || '').trim();
  if (azureEndpoint && azureKey) {
    const pageTexts: string[] = [];
    for (const img of images.slice(0, 3)) {
      const submitUrl = `${azureEndpoint}/documentintelligence/documentModels/prebuilt-receipt:analyze?api-version=2024-11-30`;
      const submitRes = await fetch(submitUrl, {
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': azureKey,
          'Content-Type': img.mime || 'image/jpeg',
        },
        body: new Uint8Array(img.buffer),
        signal: AbortSignal.timeout(20000),
      });
      if (!submitRes.ok) throw new Error(`Azure Document Intelligence HTTP ${submitRes.status}`);
      const opLoc = submitRes.headers.get('operation-location');
      if (!opLoc) continue;
      let validatedOpUrl: URL;
      try {
        const expectedEndpoint = new URL(azureEndpoint);
        validatedOpUrl = new URL(opLoc);
        if (validatedOpUrl.protocol !== 'https:' || validatedOpUrl.origin !== expectedEndpoint.origin) {
          throw new Error('Ungültige Azure-Antwortadresse.');
        }
      } catch {
        continue;
      }
      for (let poll = 0; poll < 15; poll += 1) {
        await new Promise((r) => setTimeout(r, 900));
        const pollRes = await fetch(validatedOpUrl.toString(), {
          headers: { 'Ocp-Apim-Subscription-Key': azureKey },
          signal: AbortSignal.timeout(10000),
        });
        if (!pollRes.ok) break;
        const pollData = (await pollRes.json()) as {
          status?: string;
          analyzeResult?: { content?: string };
        };
        if (pollData.status === 'succeeded') {
          const content = (pollData.analyzeResult?.content || '').trim();
          if (content) pageTexts.push(content);
          break;
        }
        if (pollData.status === 'failed') break;
      }
    }
    if (pageTexts.length > 0) {
      return { rawText: pageTexts.join('\n'), engineLabel: 'azure-prebuilt-receipt' };
    }
  }

  return null;
}

function resolveLocalOllamaEndpoint(): { baseUrl: string; model: string } | null {
  const rawBase = (process.env.OLLAMA_BASE_URL || '').trim();
  if (!rawBase) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawBase);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const isLocalHost =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);
  if (!isLocalHost) {
    // Never forward sensitive household context to a remote/cloud LLM endpoint.
    return null;
  }
  const rawModel =
    (process.env.OLLAMA_RECIPE_MODEL || process.env.SPARKUECHE_RECIPE_MODEL || 'qwen3:8b').trim() ||
    'qwen3:8b';
  const model = rawModel.replace(/^ollama\//i, '');
  return {
    baseUrl: parsed.toString().replace(/\/+$/, ''),
    model,
  };
}

async function createServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '12mb' }));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, mode: 'preview', port: PORT, uptimeSec: Math.round(process.uptime()) });
  });

  app.get(
    '/api/photo-proxy',
    asyncHandler(async (req, res) => {
      const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
      const result = await fetchProxiedPhoto(rawUrl);
      if (!result.ok || !result.body || !result.contentType) {
        res.status(result.status).json({ error: result.error || 'photo_proxy_failed' });
        return;
      }
      res.setHeader('Content-Type', result.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(Buffer.from(result.body));
    })
  );

  const photoSearchCache = new Map<string, { ts: number; candidates: PhotoCandidate[] }>();
  const photoSearchInflight = new Map<string, Promise<PhotoCandidate[]>>();
  const PHOTO_SEARCH_CACHE_TTL_MS = 30 * 60_000;

  app.get(
    '/api/photos/search',
    asyncHandler(async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const rawEan = typeof req.query.ean === 'string' ? req.query.ean.trim() : '';
    const packagingRaw = typeof req.query.packaging === 'string' ? req.query.packaging.trim() : 'auto';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const cleanEan = normalizeEan(rawEan);
    const query = sanitizeProductName(rawQuery) || rawQuery;
    if (!query && !cleanEan) {
      res.status(400).json({ ok: false, error: 'missing_query', candidates: [] });
      return;
    }
    const packaging = (packagingRaw || 'auto') as PackagingKind;
    const cacheKey = `${query.toLowerCase()}|${cleanEan}|${packaging}|${category}`;
    const cached = photoSearchCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < PHOTO_SEARCH_CACHE_TTL_MS) {
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json({ ok: true, candidates: cached.candidates });
      return;
    }

    try {
      let task = photoSearchInflight.get(cacheKey);
      if (!task) {
        const effectiveQuery =
          packaging !== 'auto' ? applyPackagingTagToName(query || cleanEan, packaging) : (query || cleanEan);
        const iconKey = resolveIngredientIconKey(effectiveQuery);
        task = (async () => {
          const offCands = await fetchOpenFactsCandidates(
            query || cleanEan,
            cleanEan,
            effectiveQuery,
            iconKey,
            category,
            globalThis.fetch,
            true
          );
          const hasStrong = offCands.some((r) => !r.brandConflict && !r.containerConflict && r.score >= 0.7);
          const wikiCands = hasStrong
            ? []
            : await fetchWikipediaFoodPhotoCandidates(query || cleanEan, iconKey, globalThis.fetch);

          const dedupByUrl = new Map<string, PhotoCandidate>();
          for (const c of [...offCands, ...wikiCands]) {
            if (!c.imageUrl || c.nonFoodMismatch || c.score < 0.28) continue;
            const prev = dedupByUrl.get(c.imageUrl);
            if (!prev || c.score > prev.score) dedupByUrl.set(c.imageUrl, c);
          }
          const sorted = Array.from(dedupByUrl.values())
            .sort((a, b) => b.score - a.score)
            .slice(0, 8);

          const checks = await Promise.all(
            sorted.map(async (cand) => ({
              cand,
              reachable: await probeImageReachable(cand.imageUrl || ''),
            }))
          );
          const reachable = checks.filter((x) => x.reachable).map((x) => x.cand);
          if (photoSearchCache.size >= 500) {
            const firstKey = photoSearchCache.keys().next().value;
            if (firstKey !== undefined) photoSearchCache.delete(firstKey);
          }
          photoSearchCache.set(cacheKey, { ts: Date.now(), candidates: reachable });
          return reachable;
        })().finally(() => {
          photoSearchInflight.delete(cacheKey);
        });
        photoSearchInflight.set(cacheKey, task);
      }
      const reachable = await Promise.race([
        task,
        new Promise<PhotoCandidate[]>((resolve) => setTimeout(() => resolve([]), 5500)),
      ]);
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json({ ok: true, candidates: reachable });
    } catch {
      res.json({ ok: false, candidates: [] });
    }
    })
  );

  const LOCAL_OCR_ASSET_FILES: Record<string, { relPath: string; contentType: string }> = {
    'worker.min.js': {
      relPath: 'node_modules/tesseract.js/dist/worker.min.js',
      contentType: 'application/javascript; charset=utf-8',
    },
    'tesseract-core.wasm.js': {
      relPath: 'node_modules/tesseract.js-core/tesseract-core.wasm.js',
      contentType: 'application/javascript; charset=utf-8',
    },
    'tesseract-core-lstm.wasm.js': {
      relPath: 'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js',
      contentType: 'application/javascript; charset=utf-8',
    },
    'tesseract-core-simd.wasm.js': {
      relPath: 'node_modules/tesseract.js-core/tesseract-core-simd.wasm.js',
      contentType: 'application/javascript; charset=utf-8',
    },
    'tesseract-core-simd-lstm.wasm.js': {
      relPath: 'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
      contentType: 'application/javascript; charset=utf-8',
    },
    'tesseract-core-relaxedsimd.wasm.js': {
      relPath: 'node_modules/tesseract.js-core/tesseract-core-relaxedsimd.wasm.js',
      contentType: 'application/javascript; charset=utf-8',
    },
    'tesseract-core-relaxedsimd-lstm.wasm.js': {
      relPath: 'node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js',
      contentType: 'application/javascript; charset=utf-8',
    },
    'deu.traineddata.gz': {
      relPath: 'node_modules/@tesseract.js-data/deu/4.0.0_best_int/deu.traineddata.gz',
      contentType: 'application/octet-stream',
    },
    'pdf.worker.min.mjs': {
      relPath: 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
      contentType: 'application/javascript; charset=utf-8',
    },
  };

  app.get('/ocr/:asset', (req, res) => {
    const assetName = typeof req.params.asset === 'string' ? req.params.asset.trim() : '';
    const spec = Object.prototype.hasOwnProperty.call(LOCAL_OCR_ASSET_FILES, assetName)
      ? LOCAL_OCR_ASSET_FILES[assetName]
      : null;
    if (!spec) {
      res.status(404).end();
      return;
    }
    const distAsset = path.resolve(__dirname, 'dist', 'ocr', assetName);
    const devAsset = path.resolve(__dirname, spec.relPath);
    const chosen = fs.existsSync(distAsset) ? distAsset : devAsset;
    if (!fs.existsSync(chosen)) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', spec.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(chosen);
  });

  app.post('/api/receipts/parse-text', (req, res) => {
    const body = (req.body || {}) as { text?: unknown; store?: unknown };
    const rawText = typeof body.text === 'string' ? body.text.trim() : '';
    if (rawText.length < 4) {
      res.status(400).json({ error: 'empty_text', detail: 'Bitte den Kassenbon- oder eBon-Text einfügen.' });
      return;
    }
    if (rawText.length > 120_000) {
      res.status(400).json({ error: 'text_too_large', detail: 'Der eingefügte Kassenbon-Text ist zu lang.' });
      return;
    }
    const text = rawText;
    const hintStore = typeof body.store === 'string' ? body.store.trim().slice(0, 40) : '';
    const parsed = parseGermanReceiptText(text, {
      hintStore,
      engine: 'deterministic_text',
    });
    res.json({ parsed, rawText: text });
  });

  app.post(
    '/api/receipts/parse-pdf',
    asyncHandler(async (req, res) => {
    const body = (req.body || {}) as { dataBase64?: unknown; store?: unknown };
    const rawB64 = typeof body.dataBase64 === 'string' ? body.dataBase64.trim() : '';
    if (!rawB64) {
      res.status(400).json({ error: 'empty_pdf', detail: 'Keine PDF-Daten übermittelt.' });
      return;
    }
    const cleanedB64 = rawB64.replace(/^data:application\/pdf;base64,/i, '');
    let pdfBytes: Buffer;
    try {
      pdfBytes = Buffer.from(cleanedB64, 'base64');
    } catch {
      res.status(400).json({ error: 'invalid_pdf', detail: 'PDF-Daten sind ungültig.' });
      return;
    }
    if (pdfBytes.length < 32 || pdfBytes.length > 10 * 1024 * 1024) {
      res.status(400).json({ error: 'invalid_pdf_size', detail: 'PDF muss zwischen 32 Bytes und 10 MB groß sein.' });
      return;
    }
    const bytesView = new Uint8Array(pdfBytes);
    if (!hasPdfHeader(bytesView)) {
      res.status(400).json({ error: 'not_a_pdf', detail: 'Die Datei ist keine gültige PDF-Datei (%PDF-).' });
      return;
    }
    const hintStore = typeof body.store === 'string' ? body.store.trim().slice(0, 40) : '';
    try {
      const extracted = await extractReceiptTextFromPdfBytes(bytesView);
      const parsed = parseGermanReceiptText(extracted.text, {
        hintStore,
        engine: 'deterministic_text',
      });
      res.json({
        parsed,
        rawText: extracted.text,
        pageCount: extracted.pageCount,
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'PDF konnte nicht gelesen werden.';
      res.status(422).json({ error: 'pdf_parse_failed', detail });
    }
    })
  );

  app.post(
    '/api/receipts/ocr',
    asyncHandler(async (req, res) => {
    const body = (req.body || {}) as {
      images?: Array<{ name?: unknown; dataUrl?: unknown }>;
      store?: unknown;
    };
    const rawList = Array.isArray(body.images) ? body.images.slice(0, 4) : [];
    const hintStore = typeof body.store === 'string' ? body.store.trim().slice(0, 40) : '';
    const decoded: Array<{ name: string; buffer: Buffer; mime: string }> = [];
    for (const item of rawList) {
      if (!item || typeof item.dataUrl !== 'string') continue;
      const parsedImg = decodeImageDataUrl(item.dataUrl);
      if (parsedImg && parsedImg.buffer.length <= 8 * 1024 * 1024) {
        decoded.push({
          name: typeof item.name === 'string' && item.name ? item.name : 'bon.jpg',
          buffer: parsedImg.buffer,
          mime: parsedImg.mime,
        });
      }
    }
    if (decoded.length === 0) {
      res.json({ handled: false, reason: 'no_images' });
      return;
    }
    try {
      const apiOut = await runExternalReceiptOcrApi(decoded, hintStore);
      if (!apiOut) {
        res.json({ handled: false, reason: 'no_server_ocr_configured' });
        return;
      }
      const parsed = parseGermanReceiptText(apiOut.rawText, {
        hintStore,
        engine: 'external_ocr_api',
      });
      res.json({
        handled: true,
        provider: apiOut.engineLabel,
        rawText: apiOut.rawText,
        parsed,
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'OCR-API nicht erreichbar';
      console.warn('External OCR API fallback to browser tesseract:', detail);
      res.json({ handled: false, reason: detail });
    }
    })
  );

  app.get(
    '/api/llm/status',
    asyncHandler(async (_req, res) => {
    const localOllama = resolveLocalOllamaEndpoint();
    if (!localOllama) {
      res.json({
        localLlmAvailable: false,
        provider: 'browser-local',
        model: '',
      });
      return;
    }
    try {
      const ping = await fetch(`${localOllama.baseUrl}/api/tags`, {
        signal: AbortSignal.timeout(800),
      });
      res.json({
        localLlmAvailable: ping.ok,
        provider: ping.ok ? 'ollama-local' : 'browser-local',
        model: ping.ok ? localOllama.model : '',
      });
    } catch {
      res.json({
        localLlmAvailable: false,
        provider: 'browser-local',
        model: '',
      });
    }
    })
  );

  app.post(
    '/api/meal-plan/chat',
    asyncHandler(async (req, res) => {
    const localOllama = resolveLocalOllamaEndpoint();
    if (!localOllama) {
      res.status(503).json({
        error: 'online_llm_disabled',
        detail:
          'Online-LLMs sind deaktiviert. Es werden ausschließlich lokale Ollama-Modelle oder der integrierte lokale Planer genutzt.',
      });
      return;
    }

    const body = (req.body || {}) as PlanChatRequestBody;
    const message = String(body.message || '').trim();
    if (!message) {
      res.status(400).json({ error: 'empty_message', detail: 'Nachricht darf nicht leer sein.' });
      return;
    }

    const ctx = body.context || {};
    const history = Array.isArray(body.history) ? body.history.slice(-12) : [];

    const systemInstruction = [
      'Du bist der persönliche Küchen- & Wochenplan-Berater in SparKüche (immer per "Du", herzlich, konkret, alltagstauglich).',
      'Führe ein echtes Planungsgespräch mit dem Nutzer statt blind einen Plan aufzuzwingen:',
      '- Wenn der Nutzer erst Ideen sucht, Einschränkungen nennt oder unsicher ist, stelle 1–2 gezielte Rückfragen (z. B. volle Tage, Gäste, Reste-Wunsch, Lust auf bestimmte Küche) und biete erste Optionen an.',
      '- Wenn du konkrete Gerichte oder Tagesänderungen vorschlägst, liefere sie sauber strukturiert in `proposedDays` (mit exakt denselben `day`- und `dateIso`-Werten aus dem Kontext). Du kannst nur 1–3 geänderte Tage ODER alle 7 Tage liefern.',
      '- Priorisiere zuerst bald ablaufende (`Kritisch (1-2 Tage)`, `Bald (diese Woche)`) und bereits angebrochene Vorräte, sowie vorhandene `cookedComponents` (Vorgekochtes).',
      '- Beachte streng: Ernährungsform, Abneigungen (`dislikes`), ausgeschlossene Zutaten (`excludedItems`), gesperrte Kalendertage (`gesperrteKalendertage` -> immer `mealTitle: ""`, `note: "Auswärts / Abwesend"`) und verfügbare Zeit (`maxPrepMinutes`).',
      'Nutze bevorzugt die bereits vorgefilterten `relevanteAngebote` (inkl. ★ Favoriten & Entfernung) und `vorgescorerRezepte` als kompakte Ideen-Anker. Beachte `essenszeiten` für kurze Arbeitstags-Mittagessen & nahrhaftes Abendessen.',
      '- Halte `reply` angenehm lesbar (2–5 Sätze oder kurze Aufzählung) und gib 2–4 passende `followUpChips` als schnelle Antworten.',
      '- Antworte ausschließlich als gültiges JSON-Objekt mit den Feldern: reply (string), followUpChips (string[]), optional weekSummary (string), optional proposedDays (Array), optional shoppingSuggestions (Array).',
    ].join('\n');

    const contextPayload = {
      heute: ctx.todayIso || new Date().toISOString().slice(0, 10),
      aktuelleWoche: ctx.mealPlan || {},
      vorratPriorisiert: (ctx.inventory || []).slice(0, 22),
      vorgekochteKomponenten: (ctx.cookedComponents || []).slice(0, 8),
      relevanteAngebote: (ctx.offers || []).slice(0, 12),
      vorgescorerRezepte: (ctx.preScoredIdeas || []).slice(0, 5),
      essenszeiten: ctx.enabledSlots || [],
      lieblingsmaerkte: ctx.favoritePlaces || [],
      gesperrteKalendertage: ctx.lockedCalendarDays || [],
      einstellungen: ctx.preferences || {},
      ausgeschlosseneZutaten: ctx.excludedItems || [],
      kalenderTage: ctx.calendarDays || [],
    };

    const messages = [
      { role: 'system', content: systemInstruction },
      {
        role: 'user',
        content: `Aktueller Haushalts-Kontext (JSON):\n${JSON.stringify(contextPayload)}`,
      },
      {
        role: 'assistant',
        content: JSON.stringify({
          reply: 'Alles klar, ich habe deinen Vorrat, die Termine und Angebote im Blick. Was steht diese Woche an?',
          followUpChips: ['Dringende Vorräte verbrauchen', 'Schnelle Woche (< 25 Min)'],
        }),
      },
      ...history.map((turn) => ({
        role: turn.role === 'assistant' ? 'assistant' : 'user',
        content: turn.text,
      })),
      { role: 'user', content: message },
    ];

    try {
      const ollamaRes = await fetch(`${localOllama.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(25000),
        body: JSON.stringify({
          model: localOllama.model,
          stream: false,
          format: 'json',
          messages,
        }),
      });
      if (!ollamaRes.ok) {
        throw new Error(`Ollama HTTP ${ollamaRes.status}`);
      }
      const data = (await ollamaRes.json()) as { message?: { content?: string } };
      const rawText = (data.message?.content || '')
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const parsed = JSON.parse(rawText) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Ungültige Antwortstruktur des lokalen Modells.');
      }
      const safeOut = { ...(parsed as Record<string, unknown>) };
      if (Array.isArray(safeOut.proposedDays)) {
        safeOut.proposedDays = safeOut.proposedDays.map((dayItem) => {
          if (!dayItem || typeof dayItem !== 'object' || Array.isArray(dayItem)) return dayItem;
          const dayCopy = { ...(dayItem as Record<string, unknown>) };
          if (Array.isArray(dayCopy.slots)) {
            dayCopy.slots = dayCopy.slots.map((slotItem) => {
              if (!slotItem || typeof slotItem !== 'object' || Array.isArray(slotItem)) return slotItem;
              const slotCopy = { ...(slotItem as Record<string, unknown>) };
              if (typeof slotCopy.sourceUrl === 'string') {
                slotCopy.sourceUrl = extractSafeHttpUrl(slotCopy.sourceUrl) ?? '';
              }
              return slotCopy;
            });
          }
          return dayCopy;
        });
      }
      res.json(safeOut);
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Unbekannter Fehler';
      console.error('Local Ollama meal-plan chat error:', detail);
      res.status(502).json({ error: 'local_ollama_failed', detail });
    }
    })
  );

  app.post(
    '/api/offers/fetch-direct',
    asyncHandler(async (req, res) => {
    const body = (req.body || {}) as {
      stores?: unknown;
      postalCode?: unknown;
      reweMarketId?: unknown;
      customStores?: unknown;
      bulk?: unknown;
      forceRefresh?: unknown;
    };

    const stores = Array.isArray(body.stores)
      ? body.stores
          .map((s) => String(s || '').trim())
          .filter(Boolean)
          .slice(0, MAX_STORES_PER_REQUEST + 5)
      : undefined;

    const postalCode = typeof body.postalCode === 'string' ? body.postalCode.trim() : '85635';
    const reweMarketId = typeof body.reweMarketId === 'string' ? body.reweMarketId.trim() : '';
    const customStores: CustomStoreInput[] = Array.isArray(body.customStores)
      ? body.customStores
          .filter((cs): cs is Record<string, unknown> => Boolean(cs && typeof cs === 'object'))
          .slice(0, MAX_CUSTOM_STORES)
          .map((cs) => ({
            name: String(cs.name || '').trim(),
            flyerUrl: typeof cs.flyerUrl === 'string' ? cs.flyerUrl.trim() : '',
            searchQuery: typeof cs.searchQuery === 'string' ? cs.searchQuery.trim() : '',
          }))
          .filter((cs) => cs.name.length >= 2)
      : [];

    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on('close', onClose);

    try {
      const result = await fetchWeeklyOffersDeterministic({
        stores,
        postalCode,
        reweMarketId,
        customStores,
        bulk: Boolean(body.bulk),
        forceRefresh: Boolean(body.forceRefresh),
        signal: abortController.signal,
      });
      if (!res.writableEnded) {
        res.json(result);
      }
    } catch (err) {
      if (!res.writableEnded) {
        const detail = err instanceof Error ? err.message : 'Angebotsabruf fehlgeschlagen.';
        res.status(502).json({ error: 'offer_fetch_failed', detail });
      }
    } finally {
      res.off('close', onClose);
    }
    })
  );

  app.post(
    '/api/offers/probe',
    asyncHandler(async (req, res) => {
    const body = (req.body || {}) as {
      store?: unknown;
      flyerUrl?: unknown;
      searchQuery?: unknown;
      postalCode?: unknown;
    };

    const store = typeof body.store === 'string' ? body.store.trim() : '';
    if (store.length < 2) {
      res.status(400).json({
        error: 'invalid_store',
        detail: 'Bitte einen Marktnamen mit mindestens 2 Zeichen angeben.',
      });
      return;
    }

    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on('close', onClose);

    try {
      const result = await probeOfferSource({
        store,
        flyerUrl: typeof body.flyerUrl === 'string' ? body.flyerUrl.trim() : '',
        searchQuery: typeof body.searchQuery === 'string' ? body.searchQuery.trim() : '',
        postalCode: typeof body.postalCode === 'string' ? body.postalCode.trim() : '85635',
        signal: abortController.signal,
      });
      if (!res.writableEnded) {
        res.json(result);
      }
    } catch (err) {
      if (!res.writableEnded) {
        const detail = err instanceof Error ? err.message : 'Quellenprüfung fehlgeschlagen.';
        res.status(502).json({ error: 'offer_probe_failed', detail });
      }
    } finally {
      res.off('close', onClose);
    }
    })
  );

  app.get(
    '/api/location/lookup',
    asyncHandler(async (req, res) => {
      const plz = typeof req.query.plz === 'string' ? req.query.plz.trim() : '';
      try {
        const result = await lookupPostalCodePreview(plz);
        res.json(result);
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'PLZ-Abfrage fehlgeschlagen.';
        const status = /postleitzahl|plz/i.test(detail) ? 400 : 502;
        res.status(status).json({ error: status === 400 ? 'invalid_postal_code' : 'location_lookup_failed', detail });
      }
    })
  );

  app.get(
    '/api/catalog/barcode/:ean',
    asyncHandler(async (req, res) => {
      const ean = typeof req.params.ean === 'string' ? req.params.ean.trim() : '';
      try {
        const result = await lookupBarcodePreview(ean);
        res.json(result);
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'Barcode-Abfrage fehlgeschlagen.';
        const status = /barcode|ziffern/i.test(detail) ? 400 : 502;
        res.status(status).json({ error: status === 400 ? 'invalid_barcode' : 'barcode_lookup_failed', detail });
      }
    })
  );

  function resolveRequestAppUrl(req: express.Request): string {
    const envPublic = extractSafeHttpUrl((process.env.APP_PUBLIC_URL || '').trim());
    if (envPublic) return envPublic.replace(/\/+$/, '');
    const protoHeader = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
    const proto = protoHeader === 'https' ? 'https' : 'http';
    const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const safeHost = /^[a-zA-Z0-9.\-:\[\]]+$/.test(hostHeader) ? hostHeader : `localhost:${PORT}`;
    return extractSafeHttpUrl(`${proto}://${safeHost}`)?.replace(/\/+$/, '') ?? `http://localhost:${PORT}`;
  }

  function resolveClientIp(req: express.Request): string {
    return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown')
      .split(',')[0]
      .trim()
      .slice(0, 64);
  }

  function requireInviteSession(req: express.Request, res: express.Response) {
    const auth = authenticateBearer(req.headers.authorization);
    if (!auth) {
      res.status(401).json({ error: 'unauthorized', detail: 'Bitte zuerst anmelden.' });
      return null;
    }
    return auth;
  }

  function requireInviteAdmin(req: express.Request, res: express.Response) {
    const auth = requireInviteSession(req, res);
    if (!auth) return null;
    if (auth.user.mustChangePassword) {
      res.status(403).json({
        error: 'password_change_required',
        detail: 'Bitte ändere zuerst dein Startpasswort, bevor du diese Aktion ausführst.',
      });
      return null;
    }
    if (auth.user.role !== 'admin') {
      res.status(403).json({ error: 'forbidden', detail: 'Nur Administratoren dürfen Einladungen verwalten.' });
      return null;
    }
    return auth;
  }

  app.get('/api/invite-auth/me', (req, res) => {
    const auth = authenticateBearer(req.headers.authorization);
    res.json({
      adminSetupAvailable: isAdminSetupAvailable(),
      envPasscodeConfigured: hasConfiguredEnvAdminPasscode(),
      smtpConfigured: isSmtpConfigured(),
      inviteOnly: true,
      user: auth ? toPublicUser(auth.user) : null,
    });
  });

  app.post('/api/invite-auth/admin-setup', (req, res) => {
    const ip = resolveClientIp(req);
    if (!checkRateLimit(`admin-setup:${ip}`, 8)) {
      res.status(429).json({ error: 'rate_limited', detail: 'Zu viele Versuche. Bitte später erneut versuchen.' });
      return;
    }
    const body = (req.body || {}) as { email?: unknown; password?: unknown; displayName?: unknown };
    const result = claimInitialAdmin({
      email: typeof body.email === 'string' ? body.email : '',
      password: typeof body.password === 'string' ? body.password : '',
      displayName: typeof body.displayName === 'string' ? body.displayName : '',
    });
    if (!result.ok) {
      res.status(result.status).json({ error: 'admin_setup_failed', detail: result.error });
      return;
    }
    res.status(201).json({
      token: result.token,
      user: toPublicUser(result.user),
      smtpConfigured: isSmtpConfigured(),
    });
  });

  app.post('/api/invite-auth/login', (req, res) => {
    const body = (req.body || {}) as { email?: unknown; password?: unknown };
    const ip = resolveClientIp(req);
    const email = normalizeEmail(body.email);
    const rateKey = `login:${ip}:${email || 'anon'}`;
    if (!checkRateLimit(rateKey)) {
      res.status(429).json({
        error: 'rate_limited',
        detail: 'Zu viele Anmeldeversuche. Bitte 15 Minuten warten.',
      });
      return;
    }
    const result = loginWithEmailPassword({
      email,
      password: typeof body.password === 'string' ? body.password : '',
    });
    if (!result.ok) {
      res.status(result.status).json({ error: 'login_failed', detail: result.error });
      return;
    }
    clearRateLimit(rateKey);
    res.json({
      token: result.token,
      user: toPublicUser(result.user),
      smtpConfigured: isSmtpConfigured(),
    });
  });

  app.post('/api/invite-auth/change-password', (req, res) => {
    const auth = requireInviteSession(req, res);
    if (!auth) return;
    const body = (req.body || {}) as { currentPassword?: unknown; newPassword?: unknown };
    const result = changeUserPassword({
      user: auth.user,
      currentPassword: typeof body.currentPassword === 'string' ? body.currentPassword : '',
      newPassword: typeof body.newPassword === 'string' ? body.newPassword : '',
    });
    if (!result.ok) {
      res.status(result.status).json({ error: 'change_password_failed', detail: result.error });
      return;
    }
    res.json({
      token: result.token,
      user: toPublicUser(result.user),
      smtpConfigured: isSmtpConfigured(),
    });
  });

  app.post('/api/invite-auth/logout', (req, res) => {
    const auth = authenticateBearer(req.headers.authorization);
    if (auth) {
      revokeSessionToken(auth.token);
    }
    res.json({ ok: true });
  });

  app.get('/api/invites/settings', (req, res) => {
    const auth = requireInviteAdmin(req, res);
    if (!auth) return;
    res.json({
      settings: getInviteAdminSettings(),
      smtpConfigured: isSmtpConfigured(),
      appUrl: resolveRequestAppUrl(req),
    });
  });

  app.patch('/api/invites/settings', (req, res) => {
    const auth = requireInviteAdmin(req, res);
    if (!auth) return;
    const body = (req.body || {}) as {
      invitesEnabled?: unknown;
      defaultRole?: unknown;
      defaultExpiryHours?: unknown;
      maxPendingInvites?: unknown;
      defaultPersonalNote?: unknown;
    };
    const settings = updateInviteAdminSettings(body, auth.user.email);
    res.json({
      settings,
      smtpConfigured: isSmtpConfigured(),
    });
  });

  app.get('/api/invites/audit', (req, res) => {
    const auth = requireInviteAdmin(req, res);
    if (!auth) return;
    const rawLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 80;
    res.json({
      logs: getInviteAuditLog(Number.isFinite(rawLimit) ? rawLimit : 80),
    });
  });

  app.get('/api/invites', (req, res) => {
    const auth = requireInviteAdmin(req, res);
    if (!auth) return;
    res.json({
      invites: listEmailInvites(),
      users: listManagedUsers(),
      settings: getInviteAdminSettings(),
      smtpConfigured: isSmtpConfigured(),
      appUrl: resolveRequestAppUrl(req),
    });
  });

  app.post(
    '/api/invites',
    asyncHandler(async (req, res) => {
      const auth = requireInviteAdmin(req, res);
      if (!auth) return;
      const body = (req.body || {}) as {
        email?: unknown;
        displayName?: unknown;
        role?: unknown;
        expiresHours?: unknown;
        personalNote?: unknown;
      };
      const role: InviteRole | undefined =
        body.role === 'admin' ? 'admin' : body.role === 'member' ? 'member' : undefined;
      const result = await createOrReplaceEmailInvite({
        email: typeof body.email === 'string' ? body.email : '',
        displayName: typeof body.displayName === 'string' ? body.displayName : '',
        role,
        expiresHours:
          typeof body.expiresHours === 'number'
            ? body.expiresHours
            : body.expiresHours !== undefined
              ? Number(body.expiresHours)
              : undefined,
        personalNote: typeof body.personalNote === 'string' ? body.personalNote : undefined,
        invitedBy: auth.user.displayName || auth.user.email,
        actorEmail: auth.user.email,
        appUrl: resolveRequestAppUrl(req),
      });
      if (!result.ok) {
        res.status(result.status).json({ error: 'invite_create_failed', detail: result.error });
        return;
      }
      res.status(201).json({
        invitation: result.invitation,
        temporaryPassword: result.temporaryPassword,
        emailPreview: result.emailPreview,
        deliveryNote: result.deliveryNote,
        smtpConfigured: isSmtpConfigured(),
      });
    })
  );

  app.patch('/api/invites/:id', (req, res) => {
    const auth = requireInviteAdmin(req, res);
    if (!auth) return;
    const inviteId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    const body = (req.body || {}) as {
      role?: unknown;
      displayName?: unknown;
      revoked?: unknown;
    };
    const role: InviteRole | undefined =
      body.role === 'admin' ? 'admin' : body.role === 'member' ? 'member' : undefined;
    const result = updateManagedUser({
      id: inviteId,
      actorUser: auth.user,
      role,
      displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
      revoked: typeof body.revoked === 'boolean' ? body.revoked : undefined,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: 'invite_update_failed', detail: result.error });
      return;
    }
    res.json({ ok: true, user: result.user });
  });

  app.post(
    '/api/invites/:id/reset-password',
    asyncHandler(async (req, res) => {
      const auth = requireInviteAdmin(req, res);
      if (!auth) return;
      const inviteId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      const body = (req.body || {}) as { expiresHours?: unknown };
      const result = await resetManagedUserPassword({
        id: inviteId,
        actorUser: auth.user,
        appUrl: resolveRequestAppUrl(req),
        expiresHours: typeof body.expiresHours === 'number' ? body.expiresHours : undefined,
      });
      if (!result.ok) {
        res.status(result.status).json({ error: 'password_reset_failed', detail: result.error });
        return;
      }
      res.json({
        invitation: result.invitation,
        temporaryPassword: result.temporaryPassword,
        emailPreview: result.emailPreview,
        deliveryNote: result.deliveryNote,
        smtpConfigured: isSmtpConfigured(),
      });
    })
  );

  app.post('/api/invites/:id/revoke-sessions', (req, res) => {
    const auth = requireInviteAdmin(req, res);
    if (!auth) return;
    const inviteId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    const result = revokeManagedUserSessions({
      id: inviteId,
      actorUser: auth.user,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: 'revoke_sessions_failed', detail: result.error });
      return;
    }
    res.json({ ok: true, user: result.user, revokedCount: result.revokedCount });
  });

  app.post(
    '/api/invites/:id/resend',
    asyncHandler(async (req, res) => {
      const auth = requireInviteAdmin(req, res);
      if (!auth) return;
      const inviteId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      const body = (req.body || {}) as { expiresHours?: unknown };
      const result = await resendEmailInvite({
        id: inviteId,
        invitedBy: auth.user.displayName || auth.user.email,
        actorEmail: auth.user.email,
        appUrl: resolveRequestAppUrl(req),
        expiresHours: typeof body.expiresHours === 'number' ? body.expiresHours : undefined,
      });
      if (!result.ok) {
        res.status(result.status).json({ error: 'invite_resend_failed', detail: result.error });
        return;
      }
      res.json({
        invitation: result.invitation,
        temporaryPassword: result.temporaryPassword,
        emailPreview: result.emailPreview,
        deliveryNote: result.deliveryNote,
        smtpConfigured: isSmtpConfigured(),
      });
    })
  );

  app.delete('/api/invites/:id', (req, res) => {
    const auth = requireInviteAdmin(req, res);
    if (!auth) return;
    const inviteId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    const result = revokeEmailInvite(inviteId, auth.user.email);
    if (!result.ok) {
      res.status(result.status).json({ error: 'invite_revoke_failed', detail: result.error });
      return;
    }
    res.json({ ok: true, invitation: result.invitation });
  });

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'api_not_found', detail: 'API-Route nicht gefunden.' });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: {
          server: httpServer,
        },
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  // Express global error middleware: handles malformed JSON bodies & unexpected async exceptions cleanly
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      const errObj = err as { type?: string; status?: number; statusCode?: number; message?: string };
      if (errObj?.type === 'entity.parse.failed' || (err instanceof SyntaxError && errObj?.status === 400)) {
        res.status(400).json({ error: 'invalid_json', detail: 'Ungültiges JSON in der Anfrage.' });
        return;
      }
      if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
        res.status(413).json({ error: 'payload_too_large', detail: 'Anfrage überschreitet das Größenlimit.' });
        return;
      }
      console.error(`[server] Unhandled error on ${req.method} ${req.originalUrl}:`, err);
      const status = typeof errObj?.statusCode === 'number' && errObj.statusCode >= 400 ? errObj.statusCode : 500;
      res.status(status).json({
        error: 'internal_server_error',
        detail: 'Unerwarteter Serverfehler. Bitte kurz erneut versuchen.',
      });
    }
  );

  httpServer.requestTimeout = 180_000;
  httpServer.headersTimeout = 60_000;

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[server] ${signal} received, closing HTTP server gracefully...`);
    const forceTimer = setTimeout(() => {
      process.exit(0);
    }, 5000);
    forceTimer.unref();
    httpServer.close(() => {
      clearTimeout(forceTimer);
      process.exit(0);
    });
  };

  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SparKüche server listening on http://0.0.0.0:${PORT}`);
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('[server] Unhandled promise rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[server] Uncaught exception:', err);
  setTimeout(() => process.exit(1), 250).unref();
});

createServer().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
