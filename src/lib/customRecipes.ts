import { extractSafeHttpUrl } from './tasteLearning';
import type { InventoryItem, RecipeCard, RecipeIngredient, SpiceLevel } from './types';

export interface CustomRecipeDraft {
  id?: string;
  title: string;
  prepMinutes: number;
  servings: number;
  cuisine: string;
  difficulty: 'einfach' | 'mittel' | 'anspruchsvoll';
  spiceLevel: SpiceLevel;
  summary: string;
  ingredientsText: string;
  stepsText: string;
  equipmentNotes: string;
  tagsText: string;
  sourceTitle: string;
  sourceUrl: string;
  imageUrl: string;
  isDirectSource: boolean;
}

const UNIT_PATTERN =
  'kg|g|mg|l|ml|dl|cl|el|tl|esslöffel|teelöffel|prise|prisen|bund|bünde|' +
  'zehe|zehen|stück|stk\\.?|st\\.?|packung|pck\\.?|pkg\\.?|päckchen|becher|dose|dosen|' +
  'glas|gläser|tasse|tassen|scheibe|scheiben|zweig|zweige|stiel|stiele|knolle|knollen|' +
  'messerspitze|msp\\.?|handvoll|tropfen|spritzer|flasche|fl\\.?|würfel|tbsp\\.?|tsp\\.?|cup|cups|oz|lb';

const INGREDIENT_LINE_RE = new RegExp(
  `^((?:\\d+(?:[.,/]\\d+)?(?:\\s*[-–]\\s*\\d+(?:[.,/]\\d+)?)?|[¼½¾⅓⅔⅛])\\s*(?:(?:${UNIT_PATTERN})\\b\\.?)?)\\s+(.+)$`,
  'i'
);

export function parseIngredientTextLines(text: string): RecipeIngredient[] {
  const out: RecipeIngredient[] = [];
  for (const rawLine of (text || '').split(/\r?\n/)) {
    const cleaned = rawLine.replace(/^\s*[-•*]\s*/, '').trim();
    if (!cleaned) continue;
    const match = cleaned.match(INGREDIENT_LINE_RE);
    if (match) {
      const amount = match[1].trim();
      const name = match[2].trim().replace(/^[,;:]+|[,;:]+$/g, '');
      if (name) {
        out.push({ name, amount, amountNoScale: amount, status: 'vorrat' });
        continue;
      }
    }
    out.push({ name: cleaned, amount: '', amountNoScale: '', status: 'vorrat' });
  }
  return out;
}

export function formatIngredientsToText(ingredients: RecipeIngredient[] = []): string {
  return ingredients
    .map((ing) => [ing.amount?.trim(), ing.name?.trim()].filter(Boolean).join(' '))
    .filter(Boolean)
    .join('\n');
}

export function parseStepsTextLines(text: string): string[] {
  return (text || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\d{1,2}[.)]\s+/, '').trim())
    .filter((line) => line.length >= 2);
}

export function formatStepsToText(steps: string[] = []): string {
  return steps.map((s) => s.trim()).filter(Boolean).join('\n');
}

export function parseTagsText(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of (text || '').split(/[,;]/)) {
    const clean = part.trim().slice(0, 36);
    const key = clean.toLowerCase();
    if (clean && !seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out.slice(0, 15);
}

export function buildCustomRecipeDraft(recipe?: Partial<RecipeCard> | null): CustomRecipeDraft {
  return {
    id: recipe?.id,
    title: recipe?.title ?? '',
    prepMinutes: Math.max(1, Math.min(1440, Number(recipe?.prepMinutes) || 25)),
    servings: Math.max(1, Math.min(32, Number(recipe?.servings) || 2)),
    cuisine: recipe?.cuisine || 'Eigene Küche',
    difficulty:
      recipe?.difficulty === 'mittel' || recipe?.difficulty === 'anspruchsvoll'
        ? recipe.difficulty
        : 'einfach',
    spiceLevel:
      recipe?.spiceLevel === 'mittel' ||
      recipe?.spiceLevel === 'scharf' ||
      recipe?.spiceLevel === 'sehr scharf'
        ? recipe.spiceLevel
        : 'mild',
    summary: recipe?.summary ?? '',
    ingredientsText: formatIngredientsToText(recipe?.ingredients),
    stepsText: formatStepsToText(recipe?.steps),
    equipmentNotes: recipe?.equipmentNotes ?? '',
    tagsText: (recipe?.tags ?? []).join(', '),
    sourceTitle: recipe?.sourceTitle ?? '',
    sourceUrl: recipe?.sourceUrl ?? '',
    imageUrl: recipe?.imageUrl ?? '',
    isDirectSource: Boolean(recipe?.isDirectSource),
  };
}

export function validateCustomRecipeDraft(draft: CustomRecipeDraft): string | null {
  if (!draft.title.trim()) {
    return 'Bitte einen Rezepttitel eingeben.';
  }
  const ingredients = parseIngredientTextLines(draft.ingredientsText);
  const steps = parseStepsTextLines(draft.stepsText);
  if (ingredients.length === 0 && steps.length === 0) {
    return 'Bitte mindestens eine Zutat oder einen Zubereitungsschritt angeben.';
  }
  if (draft.sourceUrl.trim() && !extractSafeHttpUrl(draft.sourceUrl.trim())) {
    return 'Bitte eine gültige HTTP- oder HTTPS-Quelle eingeben.';
  }
  return null;
}

export function draftToRecipeCard(draft: CustomRecipeDraft, fallbackId?: string): RecipeCard {
  const prepMinutes = Math.max(1, Math.min(1440, Math.round(Number(draft.prepMinutes) || 25)));
  const servings = Math.max(1, Math.min(32, Math.round(Number(draft.servings) || 2)));
  const safeSourceUrl = extractSafeHttpUrl(draft.sourceUrl.trim()) ?? '';
  const safeImageUrl = extractSafeHttpUrl(draft.imageUrl.trim()) ?? '';
  const ingredients = parseIngredientTextLines(draft.ingredientsText);
  const steps = parseStepsTextLines(draft.stepsText);
  const tags = parseTagsText(draft.tagsText);
  return {
    id: draft.id || fallbackId || `custom-local-${Date.now()}`,
    title: draft.title.trim().slice(0, 120),
    prepTime: `${prepMinutes} Min.`,
    prepMinutes,
    servings,
    dietTags: [],
    cuisine: draft.cuisine.trim().slice(0, 48) || 'Eigene Küche',
    difficulty: draft.difficulty,
    spiceLevel: draft.spiceLevel,
    tags,
    requiredEquipment: [],
    estimatedExtraCostEur: 0,
    summary: draft.summary.trim().slice(0, 500),
    ingredients,
    steps,
    usedIngredients: [],
    missingIngredients: ingredients.map((i) => i.name),
    equipmentNotes: draft.equipmentNotes.trim().slice(0, 300),
    sourceTitle: draft.sourceTitle.trim().slice(0, 100) || (safeSourceUrl ? 'Web-Quelle' : 'Eigenes Rezept'),
    sourceUrl: safeSourceUrl,
    isDirectSource: Boolean(safeSourceUrl) && (draft.isDirectSource || true),
    imageUrl: safeImageUrl || undefined,
    isCustom: true,
    updatedAt: new Date().toISOString(),
  };
}

export function matchCustomRecipeAgainstInventory(
  recipe: RecipeCard,
  inventory: InventoryItem[]
): { recipe: RecipeCard; inStockCount: number; missingCount: number } {
  const invNames = inventory
    .filter((it) => (Number(it.quantity) || 0) > 0)
    .map((it) => it.name.toLowerCase());

  const used: string[] = [];
  const missing: string[] = [];
  const matchedIngredients: RecipeIngredient[] = (recipe.ingredients || []).map((ing) => {
    const clean = ing.name.toLowerCase().trim();
    const firstWords = clean.split(/\s+/).filter((w) => w.length >= 3);
    const hit =
      clean.length >= 2 &&
      invNames.some(
        (inv) =>
          inv.includes(clean) ||
          clean.includes(inv) ||
          (firstWords.length > 0 && firstWords.every((w) => inv.includes(w)))
      );
    if (hit) {
      used.push(ing.name);
      return { ...ing, status: 'vorrat' };
    }
    missing.push(ing.name);
    return { ...ing, status: 'fehlt' };
  });

  return {
    recipe: {
      ...recipe,
      ingredients: matchedIngredients,
      usedIngredients: used,
      missingIngredients: missing,
    },
    inStockCount: used.length,
    missingCount: missing.length,
  };
}
