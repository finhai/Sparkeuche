import type {
  AppState,
  ExcludedRule,
  MealPlanDay,
  PreferenceSuggestion,
  PreferenceSuggestionKind,
  TasteMemoryState,
  TasteSignalType,
} from './types';

const SNOOZE_DAYS = 14;
const MAX_PENDING_VISIBLE = 2;

const BLOCKED_RECIPE_HOSTS = [
  'pinterest.',
  'youtube.com',
  'youtu.be',
  'tiktok.com',
  'instagram.com',
  'facebook.com',
  'amazon.',
  'idealo.',
  'ebay.',
  'wikipedia.org',
];

const LISTING_PATH_MARKERS = [
  '/rs/s',
  '/search',
  '/suche',
  '/suchergebnis',
  '/kategorie',
  '/categories',
  '/category/',
  '/rezeptsammlung',
  '/sammlung/',
  '/thema/',
  '/themen/',
  '/tag/',
  '/tags/',
  '/zutat/',
  '/zutaten/',
  '/collection/',
  '/collections/',
  '/magazin/',
  '/ratgeber/',
];

const SEARCH_QUERY_KEYS = new Set(['s', 'q', 'query', 'search', 'keyword', 'term', 'suchbegriff']);

const DIRECT_RECIPE_PATTERNS = [
  /(?:^|\.)chefkoch\.de\/rezepte\/\d+\//i,
  /(?:^|\.)eatsmarter\.de\/rezepte\/[a-z0-9äöüß-]+/i,
  /(?:^|\.)essen-und-trinken\.de\/rezepte\/\d+/i,
  /(?:^|\.)lecker\.de\/[a-z0-9äöüß-]+-\d+\.html/i,
  /(?:^|\.)rewe\.de\/rezepte\/[a-z0-9äöüß-]+\/?$/i,
  /(?:^|\.)kochbar\.de\/rezept\/\d+\//i,
  /(?:^|\.)zuckerjagdwurst\.com\/(?:de|en)\/rezepte\/[a-z0-9-]+/i,
  /(?:^|\.)biancazapatka\.com\/(?:de|en)\/[a-z0-9-]+\/?$/i,
  /(?:^|\.)gaumenfreundin\.de\/[a-z0-9-]+\/?$/i,
  /(?:^|\.)emmikochteinfach\.de\/[a-z0-9-]+\/?$/i,
  /(?:^|\.)eat-this\.org\/[a-z0-9-]+\/?$/i,
  /(?:^|\.)justonecookbook\.com\/[a-z0-9-]+\/?$/i,
  /(?:^|\.)gutekueche\.(?:de|at)\/[a-z0-9-]+-rezept-\d+/i,
  /(?:^|\.)kuechengoetter\.de\/rezepte\/[a-z0-9-]+-\d+/i,
];

export const EMPTY_TASTE_MEMORY: TasteMemoryState = {
  counts: {},
  recentPrepMinutes: [],
  snoozedUntil: {},
  dismissedKeys: [],
};

export function extractSafeHttpUrl(raw?: string | null): string | null {
  const cleaned = (raw || '').trim();
  if (!cleaned) return null;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function formatRecipeDomain(raw?: string | null): string {
  const safe = extractSafeHttpUrl(raw);
  if (!safe) return '';
  try {
    const host = new URL(safe).hostname.toLowerCase();
    return host.startsWith('www.') ? host.slice(4) : host;
  } catch {
    return '';
  }
}

export function isDirectRecipeUrl(raw?: string | null): boolean {
  const safe = extractSafeHttpUrl(raw);
  if (!safe) return false;
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase();
    if (!host || BLOCKED_RECIPE_HOSTS.some((bad) => host.includes(bad))) return false;
    const path = (parsed.pathname || '/').toLowerCase().replace(/\/+$/, '');
    if (!path || ['/rezepte', '/rezept', '/recipes', '/recipe', '/de/rezepte', '/en/recipes'].includes(path)) {
      return false;
    }
    if (LISTING_PATH_MARKERS.some((marker) => `${path}/`.includes(marker))) return false;
    for (const key of parsed.searchParams.keys()) {
      if (SEARCH_QUERY_KEYS.has(key.toLowerCase())) return false;
    }
    const target = `${host}${parsed.pathname}`;
    if (DIRECT_RECIPE_PATTERNS.some((pat) => pat.test(target))) return true;
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length >= 2 && (path.includes('rezept') || path.includes('recipe'))) {
      const last = segments[segments.length - 1].toLowerCase();
      return last.length >= 6 && !['rezepte', 'rezept', 'recipes', 'recipe', 'index.html'].includes(last);
    }
    return false;
  } catch {
    return false;
  }
}

export function buildRecipeSearchFallbackUrl(title: string): string {
  const q = encodeURIComponent(title.trim() || 'Rezept');
  return `https://www.chefkoch.de/rs/s0/${q}/Rezepte.html`;
}

export function todayIsoString(ref = new Date()): string {
  const y = ref.getFullYear();
  const m = String(ref.getMonth() + 1).padStart(2, '0');
  const d = String(ref.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(days: number, ref = new Date()): string {
  const copy = new Date(ref);
  copy.setDate(copy.getDate() + days);
  return todayIsoString(copy);
}

export function isExclusionActiveOn(rule: ExcludedRule, todayIso = todayIsoString()): boolean {
  const needle = (rule.itemName || '').trim();
  if (!needle) return false;
  if (rule.mode === 'snooze' && rule.snoozeUntil && rule.snoozeUntil < todayIso) {
    return false;
  }
  return true;
}

function exclusionMatchesHaystack(needleRaw: string, haystack: string): boolean {
  const parts = needleRaw
    .split(/[,;/]+/)
    .map((p) => p.trim().toLowerCase())
    .filter((p) => p.length >= 2);
  if (parts.length === 0) return false;
  return parts.some((needle) => {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (needle.length <= 4) {
      if (needle === 'ei') {
        return /(?:^|[^a-z0-9äöüß])ei(?:er)?(?=$|[^a-z0-9äöüß])/.test(haystack);
      }
      if (needle === 'tofu') {
        return /(?:^|[^a-z0-9äöüß])(?:[a-zäöüß]*tofu)(?=$|[^a-z0-9äöüß])/.test(haystack);
      }
      return new RegExp(`(?:^|[^a-z0-9äöüß])${escaped}(?=$|[^a-z0-9äöüß])`).test(haystack);
    }
    if (needle === 'oliven' || needle === 'olive') {
      return /(?:^|[^a-z0-9äöüß])(?:schwarze\s+|grüne\s+)?oliven?(?=$|[^a-z0-9äöüß])/.test(
        haystack.replace(/olivenöl|olive\s*oil/gi, ' ')
      );
    }
    return new RegExp(`(?:^|[^a-z0-9äöüß]|blatt|spitz|gemüse|räucher|speise|vollkorn|natur)${escaped}`).test(
      haystack,
    );
  });
}

export function findMatchingExclusions(
  texts: string[],
  rules: ExcludedRule[],
  todayIso = todayIsoString(),
): ExcludedRule[] {
  const active = rules.filter((r) => isExclusionActiveOn(r, todayIso));
  if (active.length === 0) return [];
  const haystack = texts.join(' ').toLowerCase();
  return active.filter((rule) => exclusionMatchesHaystack(rule.itemName, haystack));
}

export function mealMatchesExclusion(
  meal: MealPlanDay,
  rules: ExcludedRule[],
  todayIso = todayIsoString(),
): ExcludedRule[] {
  return findMatchingExclusions(
    [meal.mealTitle, meal.note || '', ...meal.usedFromPantry, ...meal.buyItems],
    rules,
    todayIso,
  );
}

export function stripQuantityPrefix(raw: string): string {
  return raw
    .replace(/\([^)]*\)/g, ' ')
    .replace(
      /^\s*~?\d+(?:[.,/]\d+)?\s*(?:×|x)?\s*(?:kg|g|mg|ml|l|stk\.?|stück|el|tl|pack(?:ung(?:en)?)?|dose[n]?|glas|gläser|tube[n]?|bund|zehe[n]?|scheibe[n]?|becher|prise[n]?|tasse[n]?|pck\.?)?\b/i,
      '',
    )
    .replace(/[,:;].*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parsePrepMinutesClient(raw?: string | number | null): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const rounded = Math.round(raw);
    return rounded >= 5 && rounded <= 300 ? rounded : null;
  }
  const match = String(raw || '').match(/(\d{1,3})/);
  if (!match) return null;
  const val = Number.parseInt(match[1], 10);
  return val >= 5 && val <= 300 ? val : null;
}

function normKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function maybeEnqueueSuggestion(
  existing: PreferenceSuggestion[],
  memory: TasteMemoryState,
  candidate: {
    key: string;
    kind: PreferenceSuggestionKind;
    targetValue: string;
    title: string;
    reason: string;
  },
  todayIso: string,
): PreferenceSuggestion[] {
  if (memory.dismissedKeys.includes(candidate.key)) return existing;
  const snoozed = memory.snoozedUntil[candidate.key];
  if (snoozed && snoozed >= todayIso) return existing;
  const next: PreferenceSuggestion = {
    id: `local-${candidate.key}`,
    key: candidate.key,
    kind: candidate.kind,
    targetValue: candidate.targetValue.slice(0, 80),
    title: candidate.title.slice(0, 160),
    reason: candidate.reason.slice(0, 200),
    createdAt: new Date().toISOString(),
  };
  const filtered = existing.filter((s) => s.key !== candidate.key);
  return [next, ...filtered].slice(0, MAX_PENDING_VISIBLE);
}

export function recordLocalTasteSignal(
  state: AppState,
  signal: {
    signalType: TasteSignalType;
    targetLabel: string;
    cuisine?: string;
    prepMinutes?: number | null;
  },
  todayIso = todayIsoString(),
): Pick<AppState, 'tasteMemory' | 'preferenceSuggestions'> {
  const prevMem = state.tasteMemory ?? EMPTY_TASTE_MEMORY;
  const memory: TasteMemoryState = {
    counts: { ...prevMem.counts },
    recentPrepMinutes: [...prevMem.recentPrepMinutes],
    snoozedUntil: { ...prevMem.snoozedUntil },
    dismissedKeys: [...prevMem.dismissedKeys],
  };
  let suggestions = [...(state.preferenceSuggestions ?? [])];

  const label = signal.targetLabel.trim().replace(/\s+/g, ' ').slice(0, 80);
  const tkey = normKey(label);
  if (tkey.length < 2) {
    return { tasteMemory: memory, preferenceSuggestions: suggestions };
  }

  const counterKey = `${signal.signalType}:${tkey}`;
  const count = (memory.counts[counterKey] ?? 0) + 1;
  memory.counts[counterKey] = count;

  const cleanCuisine = (signal.cuisine || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  if (cleanCuisine.length >= 2 && (signal.signalType === 'dish_cooked' || signal.signalType === 'dish_planned')) {
    const cKey = `cuisine_used:${normKey(cleanCuisine)}`;
    memory.counts[cKey] = (memory.counts[cKey] ?? 0) + 1;
  }

  if (state.preferences.adaptivePromptsEnabled === false) {
    return { tasteMemory: memory, preferenceSuggestions: [] };
  }

  const preferredLow = new Set((state.preferences.preferredFoods ?? []).map(normKey));
  const cuisinesLow = new Set((state.preferences.cuisines ?? []).map(normKey));
  const storesLow = new Set((state.preferences.selectedStores ?? []).map(normKey));
  const dislikesLow = (state.preferences.dislikes ?? '').toLowerCase();
  const neverExclusions = new Set(
    state.excludedRules.filter((r) => r.mode === 'never').map((r) => normKey(r.itemName)),
  );

  if ((signal.signalType === 'dish_cooked' || signal.signalType === 'dish_liked') && !preferredLow.has(tkey)) {
    const cookedCount = memory.counts[`dish_cooked:${tkey}`] ?? 0;
    if (signal.signalType === 'dish_liked' || cookedCount >= 2) {
      suggestions = maybeEnqueueSuggestion(
        suggestions,
        memory,
        {
          key: `add_preferred_food:${tkey}`,
          kind: 'add_preferred_food',
          targetValue: label,
          title: `Soll ich „${label}“ als bevorzugtes Gericht merken?`,
          reason:
            signal.signalType === 'dish_liked'
              ? 'Du hast dieses Gericht als Favorit markiert.'
              : `Bereits ${cookedCount}× gekocht.`,
        },
        todayIso,
      );
    }
  }

  if (
    signal.signalType === 'cuisine_used' ||
    (cleanCuisine.length >= 2 && (signal.signalType === 'dish_cooked' || signal.signalType === 'dish_planned'))
  ) {
    const cLabel = signal.signalType === 'cuisine_used' ? label : cleanCuisine;
    const cNorm = normKey(cLabel);
    const cCount = memory.counts[`cuisine_used:${cNorm}`] ?? 0;
    if (cCount >= 3 && !cuisinesLow.has(cNorm)) {
      suggestions = maybeEnqueueSuggestion(
        suggestions,
        memory,
        {
          key: `add_cuisine:${cNorm}`,
          kind: 'add_cuisine',
          targetValue: cLabel,
          title: `Du kochst oft ${cLabel} — als bevorzugte Küche speichern?`,
          reason: `${cCount}× geplant oder gekocht.`,
        },
        todayIso,
      );
    }
  }

  if (signal.signalType === 'ingredient_snoozed' && count >= 2 && !neverExclusions.has(tkey)) {
    suggestions = maybeEnqueueSuggestion(
      suggestions,
      memory,
      {
        key: `promote_exclusion:${tkey}`,
        kind: 'promote_exclusion',
        targetValue: label,
        title: `Du hast „${label}“ mehrfach pausiert — dauerhaft ausschließen?`,
        reason: `${count}× vorübergehend aus dem Plan genommen.`,
      },
      todayIso,
    );
  }

  if (signal.signalType === 'dish_swapped' && count >= 2 && !dislikesLow.includes(tkey)) {
    suggestions = maybeEnqueueSuggestion(
      suggestions,
      memory,
      {
        key: `add_dislike:${tkey}`,
        kind: 'add_dislike',
        targetValue: label,
        title: `„${label}“ wurde mehrfach getauscht — bei ‚Mag ich nicht‘ vormerken?`,
        reason: `${count}× im Wochenplan übersprungen.`,
      },
      todayIso,
    );
  }

  if (
    signal.signalType === 'store_shopped' &&
    count >= 2 &&
    storesLow.size > 0 &&
    !storesLow.has(tkey) &&
    tkey !== 'beliebig' &&
    tkey !== 'alle'
  ) {
    suggestions = maybeEnqueueSuggestion(
      suggestions,
      memory,
      {
        key: `add_store:${tkey}`,
        kind: 'add_store',
        targetValue: label,
        title: `Du nutzt oft ${label} — als festen Markt aktivieren?`,
        reason: `${count}× beim Einkaufen oder bei Angeboten gewählt.`,
      },
      todayIso,
    );
  }

  if (signal.signalType === 'dish_cooked' && typeof signal.prepMinutes === 'number' && signal.prepMinutes >= 5) {
    memory.recentPrepMinutes = [signal.prepMinutes, ...memory.recentPrepMinutes].slice(0, 4);
    if (memory.recentPrepMinutes.length >= 3) {
      const avg = Math.round(
        memory.recentPrepMinutes.reduce((acc, v) => acc + v, 0) / memory.recentPrepMinutes.length,
      );
      const suggested = Math.max(15, Math.min(60, Math.ceil(avg / 5) * 5));
      if (state.preferences.maxPrepMinutes - suggested >= 10) {
        suggestions = maybeEnqueueSuggestion(
          suggestions,
          memory,
          {
            key: `adjust_prep_time:${suggested}`,
            kind: 'adjust_prep_time',
            targetValue: String(suggested),
            title: `Alltags-Zeitlimit auf ${suggested} Min. anpassen?`,
            reason: `Deine letzten ${memory.recentPrepMinutes.length} Gerichte lagen im Schnitt bei ca. ${avg} Min.`,
          },
          todayIso,
        );
      }
    }
  }

  return { tasteMemory: memory, preferenceSuggestions: suggestions };
}

export function respondLocalPreferenceSuggestion(
  state: AppState,
  suggestionId: string,
  action: 'accept' | 'snooze' | 'dismiss',
  refDate = new Date(),
): { nextState: AppState; message: string } {
  const list = state.preferenceSuggestions ?? [];
  const target = list.find((s) => s.id === suggestionId);
  if (!target) return { nextState: state, message: '' };

  const prevMem = state.tasteMemory ?? EMPTY_TASTE_MEMORY;
  const nextMem: TasteMemoryState = {
    counts: { ...prevMem.counts },
    recentPrepMinutes: [...prevMem.recentPrepMinutes],
    snoozedUntil: { ...prevMem.snoozedUntil },
    dismissedKeys: [...prevMem.dismissedKeys],
  };
  const remaining = list.filter((s) => s.id !== suggestionId);
  let nextPrefs = { ...state.preferences };
  let nextRules = [...state.excludedRules];
  let message = '';

  if (action === 'dismiss') {
    if (!nextMem.dismissedKeys.includes(target.key)) nextMem.dismissedKeys.push(target.key);
  } else if (action === 'snooze') {
    nextMem.snoozedUntil[target.key] = addDaysIso(SNOOZE_DAYS, refDate);
  } else {
    if (!nextMem.dismissedKeys.includes(target.key)) nextMem.dismissedKeys.push(target.key);
    const val = target.targetValue.trim();
    const low = normKey(val);
    if (target.kind === 'add_preferred_food') {
      const cur = nextPrefs.preferredFoods ?? [];
      if (!cur.some((x) => normKey(x) === low)) nextPrefs.preferredFoods = [...cur, val.slice(0, 48)];
      message = `„${val}“ als bevorzugtes Gericht gespeichert.`;
    } else if (target.kind === 'add_cuisine') {
      if (!nextPrefs.cuisines.some((x) => normKey(x) === low)) {
        nextPrefs.cuisines = [...nextPrefs.cuisines, val.slice(0, 48)];
      }
      message = `„${val}“ zu deinen Küchen ergänzt.`;
    } else if (target.kind === 'promote_exclusion') {
      nextRules = nextRules.filter((r) => normKey(r.itemName) !== low);
      nextRules.unshift({ id: `ex-${Date.now()}`, itemName: val, mode: 'never' });
      message = `„${val}“ dauerhaft ausgeschlossen.`;
    } else if (target.kind === 'add_dislike') {
      const parts = (nextPrefs.dislikes || '')
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      if (!parts.some((p) => normKey(p) === low)) parts.push(val.slice(0, 48));
      nextPrefs.dislikes = parts.join(', ').slice(0, 300);
      message = `„${val}“ bei ‚Mag ich nicht‘ ergänzt.`;
    } else if (target.kind === 'add_store') {
      const cur = nextPrefs.selectedStores ?? [];
      if (!cur.some((s) => normKey(s) === low)) nextPrefs.selectedStores = [...cur, val.slice(0, 48)];
      message = `${val} als festen Markt aktiviert.`;
    } else if (target.kind === 'adjust_prep_time') {
      const parsed = parsePrepMinutesClient(val);
      if (parsed !== null) {
        nextPrefs.maxPrepMinutes = Math.max(10, Math.min(240, parsed));
        message = `Alltags-Zeitlimit auf ${nextPrefs.maxPrepMinutes} Min. aktualisiert.`;
      }
    }
  }

  return {
    nextState: {
      ...state,
      preferences: nextPrefs,
      excludedRules: nextRules,
      tasteMemory: nextMem,
      preferenceSuggestions: remaining,
    },
    message,
  };
}
