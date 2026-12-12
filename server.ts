import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  fetchWeeklyOffersDeterministic,
  MAX_CUSTOM_STORES,
  MAX_STORES_PER_REQUEST,
  probeOfferSource,
  type CustomStoreInput,
} from './src/server/offerFetcher';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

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
  };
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
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/llm/status', async (_req, res) => {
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
  });

  app.post('/api/meal-plan/chat', async (req, res) => {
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
      '- Beachte streng: Ernährungsform, Abneigungen (`dislikes`), ausgeschlossene Zutaten (`excludedItems`), Kalender-Modi (`away` / `eating_out` -> `mealTitle: ""`, `note: "Auswärts / Abwesend"`) und verfügbare Zeit (`maxPrepMinutes`).',
      '- Nutze aktuelle Prospekt-Angebote (`offers`), wenn sinnvoll, und liste unter `buyItems` nur wirklich fehlende Zutaten.',
      '- Halte `reply` angenehm lesbar (2–5 Sätze oder kurze Aufzählung) und gib 2–4 passende `followUpChips` als schnelle Antworten.',
      '- Antworte ausschließlich als gültiges JSON-Objekt mit den Feldern: reply (string), followUpChips (string[]), optional weekSummary (string), optional proposedDays (Array), optional shoppingSuggestions (Array).',
    ].join('\n');

    const contextPayload = {
      heute: ctx.todayIso || new Date().toISOString().slice(0, 10),
      aktuelleWoche: ctx.mealPlan || {},
      vorratPriorisiert: (ctx.inventory || []).slice(0, 45),
      vorgekochteKomponenten: (ctx.cookedComponents || []).slice(0, 12),
      aktuelleAngebote: (ctx.offers || []).slice(0, 24),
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
      const rawText = (data.message?.content || '').trim();
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      res.json(parsed);
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Unbekannter Fehler';
      console.error('Local Ollama meal-plan chat error:', detail);
      res.status(502).json({ error: 'local_ollama_failed', detail });
    }
  });

  app.post('/api/offers/fetch-direct', async (req, res) => {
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
  });

  app.post('/api/offers/probe', async (req, res) => {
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
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SparKüche server listening on http://0.0.0.0:${PORT}`);
  });
}

void createServer();
