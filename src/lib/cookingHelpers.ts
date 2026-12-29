import { isDirectRecipeUrl, extractSafeHttpUrl, formatRecipeDomain } from './tasteLearning';
import type { InventoryItem, RecipeCard, RecipeIngredient } from './types';

export interface BakingMeta {
  isBaking: boolean;
  ovenTempC?: number;
  heatMode?: 'Umluft' | 'Ober-/Unterhitze' | 'Heißluft' | 'Grill';
  panSize?: string;
  leaveningNote?: string;
}

export interface MiseEnPlaceHint {
  kind: 'preheat' | 'pan' | 'thaw' | 'boil' | 'rest';
  label: string;
  detail: string;
}

export interface RecipeLinkAction {
  url: string;
  label: 'Original-Rezept';
  domain: string;
}

export interface SubstituteSuggestion {
  substitute: string;
  note: string;
  inStock: boolean;
}

const BAKING_KEYWORDS_RE =
  /\b(backen|gebacken|kuchen|torte|muffin|brownie|plätzchen|kekse?|brötchen|hefeteig|rührteig|biskuit|springform|kastenform|backblech|backpulver|natron|trockenhefe|frischhefe|pizza|flammkuchen|auflauf|quiche|tarte?|überbacken)\b/i;

const NEGATED_OVEN_RE = /\b(?:ohne|kein(?:e[nmr]?)?|nicht\s+im)\s+(?:einen?\s+)?(?:backofen|ofen|umluf?t)\b/gi;

const OVEN_TEMP_RE = /\b(1[0-9]{2}|2[0-5][0-9])\s*(?:°\s*C|Grad\b)/i;
const HEAT_MODE_RE = /\b(Umluft|Ober-\s*\/?\s*Unterhitze|Ober-\s*und\s*Unterhitze|Heißluft|Grillfunktion)\b/i;
const PAN_SIZE_RE =
  /\b((?:Springform|Kastenform|Auflaufform|Tarteform|Form)\s*(?:\(|ca\.?\s*)?(?:Ø\s*)?\d{1,2}(?:\s*[x×]\s*\d{1,2})?\s*cm\)?|Ø\s*\d{1,2}\s*cm|\d{2}\s*[x×]\s*\d{2}\s*cm|Muffinblech|Backblech)\b/i;
const LEAVENING_RE = /\b(Backpulver|Natron|Trockenhefe|Frischhefe|Hefe|Gelatine|Agar-Agar|Sauerteig)\b/i;

/**
 * Extracts oven temperature, heat mode, pan size, and baking leavening scaling notes.
 */
export function extractBakingMeta(recipe: Pick<RecipeCard, 'title' | 'summary' | 'steps' | 'ingredients' | 'tags' | 'equipmentNotes'>): BakingMeta {
  const safeNotes = (recipe.equipmentNotes ?? '').replace(NEGATED_OVEN_RE, ' ');
  const fullText = [
    recipe.title,
    recipe.summary,
    safeNotes,
    ...(recipe.tags ?? []),
    ...recipe.steps,
  ]
    .filter(Boolean)
    .join(' ')
    .replace(NEGATED_OVEN_RE, ' ');

  const ingredientText = recipe.ingredients.map((i) => i.name).join(' ');
  const leaveningMatch = LEAVENING_RE.exec(ingredientText);
  const tempMatch = OVEN_TEMP_RE.exec(fullText);
  const ovenTempC = tempMatch ? Number.parseInt(tempMatch[1], 10) : undefined;

  const heatMatch = HEAT_MODE_RE.exec(fullText);
  let heatMode: BakingMeta['heatMode'];
  if (heatMatch) {
    const raw = heatMatch[1].toLowerCase();
    if (raw.includes('umluft')) heatMode = 'Umluft';
    else if (raw.includes('heißluft')) heatMode = 'Heißluft';
    else if (raw.includes('grill')) heatMode = 'Grill';
    else heatMode = 'Ober-/Unterhitze';
  }

  const panMatch = PAN_SIZE_RE.exec(fullText);
  const panSize = panMatch ? panMatch[1].trim() : undefined;

  const hasOvenKeyword = /\b(backofen|ofen|vorheizen|umluft|ober-?\s*\/?\s*unterhitze|backblech|springform|kastenform|auflaufform)\b/i.test(fullText);
  const hasBakingKeyword = BAKING_KEYWORDS_RE.test(fullText);
  const isBaking = Boolean(
    hasBakingKeyword ||
      leaveningMatch ||
      (hasOvenKeyword && (ovenTempC || heatMode || panSize))
  );

  if (!isBaking) {
    return { isBaking: false };
  }

  const leaveningNote = leaveningMatch
    ? `${leaveningMatch[1]} möglichst nicht krumm skalieren — lieber auf halbe/ganze Päckchen oder Portionen runden.`
    : undefined;

  return {
    isBaking: true,
    ...(ovenTempC ? { ovenTempC } : {}),
    ...(heatMode ? { heatMode } : {}),
    ...(panSize ? { panSize } : {}),
    ...(leaveningNote ? { leaveningNote } : {}),
  };
}

/**
 * Bundles setup hints (preheating, pan prep, thawing, boiling water, resting)
 * so the cook sees them BEFORE Step 1 instead of being surprised mid-recipe.
 */
export function extractMiseEnPlaceHints(
  steps: string[],
  recipe?: Pick<RecipeCard, 'title' | 'summary' | 'steps' | 'ingredients' | 'tags' | 'equipmentNotes'>
): MiseEnPlaceHint[] {
  const hints: MiseEnPlaceHint[] = [];
  const seen = new Set<string>();
  const text = steps.join(' ');

  const push = (hint: MiseEnPlaceHint) => {
    const key = `${hint.kind}:${hint.detail.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    hints.push(hint);
  };

  const preheatSentence = steps.find((s) => /\b(vorheizen|backofen|ofen)\b/i.test(s));
  if (preheatSentence) {
    const temp = OVEN_TEMP_RE.exec(preheatSentence)?.[0] || (recipe ? (extractBakingMeta(recipe).ovenTempC ? `${extractBakingMeta(recipe).ovenTempC} °C` : '') : '');
    const heat = HEAT_MODE_RE.exec(preheatSentence)?.[0] || '';
    const detail = [temp, heat].filter(Boolean).join(' ').trim() || 'Backofen rechtzeitig einschalten';
    push({ kind: 'preheat', label: 'Vorheizen', detail });
  }

  const panMatch = PAN_SIZE_RE.exec(text) || (recipe?.equipmentNotes ? PAN_SIZE_RE.exec(recipe.equipmentNotes) : null);
  if (panMatch) {
    const lined = /\b(backpapier|einfetten|fetten|auslegen)\b/i.test(text);
    push({
      kind: 'pan',
      label: 'Form / Blech',
      detail: lined ? `${panMatch[1].trim()} einfetten / mit Backpapier auslegen` : panMatch[1].trim(),
    });
  }

  if (/\b(auftauen|angetaut|tiefgekühlt|zimmerwarm|zimmertemperatur)\b/i.test(text)) {
    const isRoomTemp = /\b(zimmerwarm|zimmertemperatur)\b/i.test(text);
    push({
      kind: 'thaw',
      label: isRoomTemp ? 'Temperieren' : 'Auftauen',
      detail: isRoomTemp
        ? 'Kühlzutaten rechtzeitig auf Zimmertemperatur bringen'
        : 'TK-Zutaten vorab auftauen lassen',
    });
  }

  if (/\b(salzwasser|wasser\s+(?:aufkochen|zum kochen)|nudeln\s+.*kochen|nudelwasser)\b/i.test(text)) {
    push({
      kind: 'boil',
      label: 'Wasser aufsetzen',
      detail: 'Topf mit gesalzenem Wasser schon zu Beginn aufstellen',
    });
  }

  const restMatch = /\b(\d+(?:[.,]\d+)?\s*(?:Std\.?|Stunden?|Min\.?|Minuten?)\s*(?:gehen|ruhen|ziehen|quellen|kühlen))\b/i.exec(text);
  if (restMatch) {
    push({
      kind: 'rest',
      label: 'Ruhe-/Gehzeit einplanen',
      detail: restMatch[1].trim(),
    });
  }

  return hints;
}

const GERMAN_STOP_WORDS = new Set([
  'mit',
  'und',
  'oder',
  'von',
  'aus',
  'für',
  'zum',
  'zur',
  'des',
  'der',
  'die',
  'das',
  'ein',
  'eine',
  'einen',
  'frisch',
  'frische',
  'frischer',
  'klein',
  'kleine',
  'groß',
  'große',
  'etwas',
  'optional',
  'nach',
  'geschmack',
  'ca',
  'bio',
  'gehackt',
  'fein',
  'grob',
  'dose',
  'glas',
  'packung',
]);

function normalizeToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-zäöüß0-9]+/g, ' ')
    .trim();
}

function buildIngredientSearchTerms(name: string): string[] {
  const cleaned = normalizeToken(name.replace(/\([^)]*\)/g, ' '));
  if (!cleaned) return [];
  const words = cleaned
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !GERMAN_STOP_WORDS.has(w));
  const terms = new Set<string>();
  if (cleaned.length >= 3) terms.add(cleaned);
  for (const w of words) {
    terms.add(w);
    // Gentle German singular stem (e.g. "Zwiebeln" -> "zwiebel", "Tomaten" -> "tomate")
    if (w.length >= 5 && (w.endsWith('en') || w.endsWith('er'))) {
      terms.add(w.slice(0, -1));
      if (w.length >= 6 && w.endsWith('en')) {
        terms.add(w.slice(0, -2));
      }
    } else if (w.length >= 5 && w.endsWith('n')) {
      terms.add(w.slice(0, -1));
    } else if (w.length >= 5 && w.endsWith('e')) {
      terms.add(w.slice(0, -1));
    }
  }
  return Array.from(terms).filter((t) => t.length >= 3);
}

/**
 * Matches only the ingredients actually mentioned in the given recipe step text.
 * Avoids substring false positives (e.g. "Eis" inside "Reis", "Ei" inside "Fleisch",
 * or "Tomate" inside "Tomatenmark" when the step only mentions "Tomatenmark").
 */
export function matchIngredientsForStep<T extends Pick<RecipeIngredient, 'name'>>(
  stepText: string,
  ingredients: T[]
): T[] {
  if (!stepText || ingredients.length === 0) return [];
  const stepNorm = ` ${normalizeToken(stepText)} `;
  const stepWords = stepNorm.trim().split(/\s+/).filter(Boolean);

  // Also detect very short staple names like "Ei" / "Öl" strictly as whole words
  const matched: T[] = [];
  for (const ing of ingredients) {
    const rawNorm = normalizeToken(ing.name.replace(/\([^)]*\)/g, ' '));
    if (!rawNorm) continue;

    if (rawNorm === 'ei' || rawNorm === 'eier') {
      if (stepWords.some((w) => w === 'ei' || w === 'eier' || w === 'eigelb' || w === 'eiweiß')) {
        matched.push(ing);
      }
      continue;
    }
    if (rawNorm === 'öl' || rawNorm === 'oel' || rawNorm.includes('olivenöl') || rawNorm.includes('sesamöl')) {
      if (stepWords.some((w) => w === 'öl' || w === 'olivenöl' || w === 'sesamöl' || w === 'bratöl' || w === 'rapsöl')) {
        if (rawNorm === 'öl' || stepWords.some((w) => w === rawNorm)) {
          matched.push(ing);
        } else if (stepNorm.includes('öl') && !ingredients.some((other) => other !== ing && normalizeToken(other.name).includes('öl') && stepNorm.includes(normalizeToken(other.name)))) {
          matched.push(ing);
        }
      }
      continue;
    }

    const terms = buildIngredientSearchTerms(ing.name);
    let hit = false;
    for (const term of terms) {
      if (term.includes(' ')) {
        if (stepNorm.includes(` ${term} `)) {
          hit = true;
          break;
        }
        continue;
      }
      for (const word of stepWords) {
        if (word === term) {
          hit = true;
          break;
        }
        // Prefix match only for longer roots to catch compounds like "Knoblauchzehen" or "Zwiebelwürfel",
        // while avoiding "tomate" -> "tomatenmark" false positive when Tomatenmark is a separate ingredient.
        if (
          term.length >= 5 &&
          word.startsWith(term) &&
          !ingredients.some(
            (other) =>
              other !== ing &&
              normalizeToken(other.name) === word &&
              word !== rawNorm
          )
        ) {
          hit = true;
          break;
        }
      }
      if (hit) break;
    }
    if (hit) matched.push(ing);
  }
  return matched;
}

const SUBSTITUTE_RULES: Array<{
  match: RegExp;
  alternatives: Array<{ name: string; note: string }>;
}> = [
  {
    match: /crème fraîche|creme fraiche|schmand|saure sahne/i,
    alternatives: [
      { name: 'Frischkäse', note: 'mit 1–2 EL Wasser oder Milch glatt rühren' },
      { name: 'Joghurt', note: 'griechischer Joghurt oder Skyr, erst am Ende einrühren' },
      { name: 'Sahne', note: 'etwas einkochen lassen + 1 Spritzer Zitrone' },
    ],
  },
  {
    match: /sahne|schlagrahm|kochcreme/i,
    alternatives: [
      { name: 'Frischkäse', note: 'mit Nudelwasser/Brühe cremig rühren' },
      { name: 'Kokosmilch', note: 'für Currys & Pfannen super cremig' },
      { name: 'Milch', note: 'mit 1 TL Butter oder etwas Stärke andicken' },
    ],
  },
  {
    match: /limette|zitrone/i,
    alternatives: [
      { name: 'Reisessig', note: 'ca. 1 TL für milde Säure' },
      { name: 'Essig', note: 'sparsam dosieren (Apfel- oder Weißweinessig)' },
    ],
  },
  {
    match: /sojasauce|sojasoße|soja/i,
    alternatives: [
      { name: 'Miso', note: '1 TL in warmem Wasser lösen' },
      { name: 'Teriyaki', note: 'etwas süßer, weniger zusätzlichen Zucker nutzen' },
      { name: 'Gemüsebrühe', note: 'kräftig salzen als milde Basis' },
    ],
  },
  {
    match: /frühlingszwiebel|lauchzwiebel/i,
    alternatives: [
      { name: 'Zwiebel', note: 'fein gewürfelt kurz mitbraten' },
      { name: 'Schalotte', note: 'mild & aromatisch' },
      { name: 'Lauch', note: 'grüner Teil fein geschnitten' },
    ],
  },
  {
    match: /parmesan|pecorino|grana/i,
    alternatives: [
      { name: 'Bergkäse', note: 'würzig fein gerieben' },
      { name: 'Gouda', note: 'gerieben, etwas milder' },
      { name: 'Hefeflocken', note: 'pflanzliche Umami-Alternative' },
    ],
  },
  {
    match: /reiswein|mirin|sake/i,
    alternatives: [
      { name: 'Reisessig', note: 'mit ½ TL Zucker abschmecken' },
      { name: 'Apfelsaft', note: 'kleiner Schuss für leichte Süße' },
    ],
  },
  {
    match: /spinat/i,
    alternatives: [
      { name: 'Pak Choi', note: 'Stiele zuerst, Blätter kurz vor Schluss' },
      { name: 'Zucchini', note: 'in dünnen Halbmonden mitbraten' },
      { name: 'Rucola', note: 'erst zum Schluss unterheben' },
    ],
  },
  {
    match: /tofu/i,
    alternatives: [
      { name: 'Kichererbsen', note: 'abgetropft knusprig anbraten' },
      { name: 'Edamame', note: 'proteinreiche schnelle Alternative' },
      { name: 'Halloumi', note: 'herzhaft in Scheiben anbraten' },
    ],
  },
  {
    match: /nudeln|pasta|spaghetti|penne/i,
    alternatives: [
      { name: 'Reis', note: 'passt zu fast jeder Soße & Pfanne' },
      { name: 'Udon', note: 'besonders gut für Wok & asiatische Pfannen' },
      { name: 'Gnocchi', note: 'schnell in der Pfanne mitbraten' },
    ],
  },
  {
    match: /butter/i,
    alternatives: [
      { name: 'Margarine', note: '1:1 austauschbar' },
      { name: 'Olivenöl', note: 'ca. 80 % der Menge für herzhafte Gerichte' },
      { name: 'Rapsöl', note: 'neutral zum Anbraten & Backen' },
    ],
  },
  {
    match: /schmand/i,
    alternatives: [
      { name: 'Frischkäse', note: 'mit etwas Milch glatt rühren' },
      { name: 'Joghurt', note: 'griechischer Joghurt als leichte Alternative' },
    ],
  },
];

/**
 * Finds an inline substitute tip for a missing ingredient, preferring
 * alternatives that are actually available in the user's pantry!
 */
export function findIngredientSubstitute(
  ingredientName: string,
  inventory: InventoryItem[]
): SubstituteSuggestion | null {
  if (!ingredientName) return null;
  const rule = SUBSTITUTE_RULES.find((r) => r.match.test(ingredientName));
  if (!rule) return null;

  const activeNames = inventory
    .filter((i) => i.quantity > 0)
    .map((i) => i.name.toLowerCase());

  for (const alt of rule.alternatives) {
    const needle = alt.name.toLowerCase();
    const hit = inventory.find(
      (i) => i.quantity > 0 && i.name.toLowerCase().includes(needle)
    );
    if (hit) {
      return {
        substitute: hit.name,
        note: `${alt.note} (im Vorrat!)`,
        inStock: true,
      };
    }
    if (activeNames.some((n) => n.includes(needle))) {
      return { substitute: alt.name, note: `${alt.note} (im Vorrat!)`, inStock: true };
    }
  }

  const fallback = rule.alternatives[0];
  return fallback ? { substitute: fallback.name, note: fallback.note, inStock: false } : null;
}

/**
 * Strict link rule: show "Original-Rezept" ONLY for verified external single-recipe URLs.
 * Local/built-in/search-page recipes must return null so UI renders "Rezept ansehen" instead.
 */
export function getRecipeLinkAction(
  sourceUrl?: string | null,
  isDirectSource?: boolean
): RecipeLinkAction | null {
  const safe = extractSafeHttpUrl(sourceUrl);
  if (!safe) return null;
  if (!isDirectSource && !isDirectRecipeUrl(safe)) return null;
  if (isDirectSource && !isDirectRecipeUrl(safe)) return null;
  return {
    url: safe,
    label: 'Original-Rezept',
    domain: formatRecipeDomain(safe),
  };
}

export function isRecipeSavedInCustom(
  recipe: Pick<RecipeCard, 'id' | 'title'>,
  customRecipes: RecipeCard[]
): boolean {
  const normTitle = recipe.title.trim().toLowerCase();
  return customRecipes.some(
    (c) => c.id === recipe.id || c.title.trim().toLowerCase() === normTitle
  );
}

/**
 * Converts a meal-plan slot into a RecipeCard so Heute, Desktop Kochen,
 * and Mobile Kochen can open the exact same cooking view with zero drift.
 */
export function slotToRecipeCard(slot: import('./types').PlannedMealSlot): RecipeCard {
  const safeServings = Math.max(1, slot.servings || 1);
  return {
    id: `today-slot-${slot.id}`,
    title: slot.title,
    prepTime: slot.prepTime || '25 Min.',
    prepMinutes: slot.prepMinutes || 25,
    servings: safeServings,
    dietTags: [],
    cuisine: 'Wochenplan',
    requiredEquipment: [],
    estimatedExtraCostEur: slot.estimatedCostEur || 0,
    summary: slot.whyGoodForSlot || '',
    ingredients: (slot.ingredientDetails ?? []).map((d) => ({
      name: d.name,
      amount: d.amount,
      amountNoScale: d.amount,
      status:
        d.status === 'fehlt' || d.alreadyInWeekShopping
          ? ('fehlt' as const)
          : d.status === 'ersetzt'
            ? ('ersetzt' as const)
            : ('vorrat' as const),
    })),
    steps: slot.steps ?? [],
    usedIngredients: slot.usedFromPantry ?? [],
    missingIngredients: slot.buyItems ?? [],
    equipmentNotes: '',
    sourceTitle: slot.sourceTitle || 'Aus Wochenplan',
    sourceUrl: slot.sourceUrl || '',
    isDirectSource: Boolean(slot.sourceUrl && isDirectRecipeUrl(slot.sourceUrl)),
  };
}
