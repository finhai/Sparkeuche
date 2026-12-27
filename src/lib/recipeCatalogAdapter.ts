import type { RecipeCard } from './types';

export type CatalogBrowseCategory = '' | 'cooking' | 'breakfast' | 'baking' | 'dessert';
export type CatalogDietFilter = 'all' | 'vegetarian' | 'vegan';
export type CatalogSortKey = 'relevance' | 'title' | 'time' | 'ingredients' | 'quality';

export const CATALOG_BROWSE_CATEGORIES: Array<{ key: CatalogBrowseCategory; label: string }> = [
  { key: '', label: 'Alle' },
  { key: 'cooking', label: 'Hauptgerichte' },
  { key: 'breakfast', label: 'Frühstück' },
  { key: 'baking', label: 'Backen & Brot' },
  { key: 'dessert', label: 'Snacks & Desserts' },
];

export function categoryToBackendParam(category: CatalogBrowseCategory): string | undefined {
  if (!category) return undefined;
  if (category === 'baking') return 'baking,bread';
  return category;
}

export function mapBackendCatalogRowToRecipeCard(raw: Record<string, unknown>): RecipeCard {
  const idNum = Number(raw.id ?? 0);
  const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'Rezept';
  const totalMin = Math.max(0, Number(raw.totalMinutes ?? raw.total_minutes ?? raw.prepMinutes ?? 0) || 0);
  const prepTime =
    totalMin > 0 ? `${Math.round(totalMin)} Min.` : typeof raw.prepTime === 'string' ? raw.prepTime : '25 Min.';
  const servings = Math.max(1, Number(raw.servings ?? 2) || 2);
  const toStringList = (val: unknown): string[] => {
    if (Array.isArray(val)) return val.map((x) => String(x).trim()).filter(Boolean);
    if (typeof val === 'string' && val.trim()) {
      return val.split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
    }
    return [];
  };
  const rawDietTags = toStringList(raw.dietTags ?? raw.diet_tags);
  const rawVariantTags = toStringList(raw.variantTags ?? raw.variant_tags);
  const rawIngredients = Array.isArray(raw.ingredients) ? raw.ingredients : [];
  const rawSteps = Array.isArray(raw.steps) ? raw.steps : [];
  const matchedPantry = Array.isArray(raw.matchedPantry)
    ? raw.matchedPantry.map((x) => String(x)).filter(Boolean)
    : [];
  const missingCore = Array.isArray(raw.missingCore)
    ? raw.missingCore.map((x) => String(x)).filter(Boolean)
    : [];
  const matchedSet = new Set(matchedPantry.map((s) => s.toLowerCase()));

  const ingredients = rawIngredients.map((item) => {
    if (typeof item === 'string') {
      return {
        name: item,
        amount: '',
        amountNoScale: '',
        status: matchedSet.has(item.toLowerCase()) ? ('vorrat' as const) : ('fehlt' as const),
      };
    }
    const obj = item as Record<string, unknown>;
    const name = String(obj.name ?? obj.raw ?? '').trim();
    const amount = [obj.amount, obj.unit].filter(Boolean).join(' ').trim() || String(obj.quantity ?? '');
    return {
      name: name || 'Zutat',
      amount,
      amountNoScale: amount,
      status: matchedSet.has(name.toLowerCase()) ? ('vorrat' as const) : ('fehlt' as const),
    };
  });

  const sourceUrl = String(raw.sourceUrl ?? raw.source_url ?? '').trim();
  const isDirectSource = Boolean(
    raw.isDirectSource ?? raw.is_direct_source ?? (sourceUrl && /^https?:\/\//i.test(sourceUrl))
  );
  const category = String(raw.category ?? 'cooking').trim().toLowerCase();
  const dietTags = rawDietTags;
  const qualityRaw = Number(raw.qualityScore ?? raw.quality_score ?? 0);
  const extraTags = Array.from(
    new Set([
      ...(category ? [category] : []),
      ...rawVariantTags.map((t) => t.toLowerCase()),
      ...(Number.isFinite(qualityRaw) && qualityRaw > 0 ? [`quality:${Math.round(qualityRaw)}`] : []),
    ])
  );

  return {
    id: `catdb-${idNum || Math.random().toString(36).slice(2, 8)}`,
    title,
    prepTime,
    prepMinutes: totalMin || 25,
    servings,
    dietTags,
    cuisine: String(raw.cuisine ?? (category === 'baking' || category === 'bread' ? 'Backen' : 'International')),
    requiredEquipment: [],
    estimatedExtraCostEur: 0,
    summary: String(raw.description ?? raw.summary ?? '').trim(),
    ingredients,
    steps: rawSteps.map((s) => String(s)).filter(Boolean),
    usedIngredients: matchedPantry,
    missingIngredients: missingCore,
    equipmentNotes: '',
    sourceTitle: String(raw.sourceName ?? raw.source_name ?? 'Lokaler Katalog'),
    sourceUrl,
    isDirectSource,
    tags: extraTags.length > 0 ? extraTags : undefined,
  };
}

export function extractRecipeQualityScore(recipe: RecipeCard): number {
  const qTag = (recipe.tags ?? []).find((t) => t.startsWith('quality:'));
  if (qTag) {
    const parsed = Number(qTag.slice('quality:'.length));
    if (Number.isFinite(parsed)) return parsed;
  }
  // Kuratierte Basis-Rezepte bekommen eine faire Vergleichs-Punktzahl aus Vollständigkeit & Zutateninfos.
  let score = 65;
  if (recipe.steps.length >= 3) score += 10;
  if (recipe.ingredients.length >= 4) score += 5;
  if (recipe.nutrients) score += 8;
  if (recipe.whyGoodHint) score += 5;
  return score;
}

export function matchesCatalogDiet(recipe: RecipeCard, dietFilter: CatalogDietFilter): boolean {
  if (dietFilter === 'all') return true;
  const hay = [...(recipe.dietTags ?? []), ...(recipe.tags ?? [])].join(' ').toLowerCase();
  const isVegan = /\b(vegan|pflanzlich|plant[- ]?based)\b/.test(hay);
  if (dietFilter === 'vegan') return isVegan;
  // Vegetarisch schließt vegane Rezepte automatisch ein.
  return isVegan || /vegetar|\bveggie\b/.test(hay);
}

export function matchesCatalogIngredient(recipe: RecipeCard, ingredientQuery: string): boolean {
  const needle = ingredientQuery.trim().toLowerCase();
  if (!needle) return true;
  const ingHay = [
    ...recipe.ingredients.map((i) => i.name),
    ...(recipe.usedIngredients ?? []),
    ...(recipe.missingIngredients ?? []),
  ]
    .join(' ')
    .toLowerCase();
  return ingHay.includes(needle);
}

export function matchesCatalogCategory(recipe: RecipeCard, category: CatalogBrowseCategory): boolean {
  if (!category) return true;
  const tagsLow = (recipe.tags ?? []).map((t) => t.toLowerCase());
  const hay = [
    recipe.title,
    recipe.cuisine,
    recipe.summary,
    ...(recipe.tags ?? []),
    ...(recipe.dietTags ?? []),
  ]
    .join(' ')
    .toLowerCase();
  if (category === 'breakfast') {
    return (
      tagsLow.includes('breakfast') ||
      Boolean(recipe.mealTypes?.includes('breakfast')) ||
      /frühstück|porridge|müsli|overnight|rührei|spiegelei|pancake|pfannkuchen|stulle|omelette|joghurt|quark|bowl|smoothie|bananenbrot/.test(
        hay
      )
    );
  }
  if (category === 'baking') {
    return (
      tagsLow.includes('baking') ||
      tagsLow.includes('bread') ||
      /\b(backen|baking|bread|brot|vollkornbrot|dinkelbrot|bananenbrot|brötchen|kuchen|torte|muffin|muffins|keks|kekse|biscuit|sauerteig|hefeteig|hefebrötchen|gebäck|focaccia|pizza|quiche|strudel|crumble|zopf|zimtschnecken|brezel)\b/.test(
        hay
      )
    );
  }
  if (category === 'dessert') {
    return (
      tagsLow.includes('dessert') ||
      /\b(dessert|nachtisch|sweet|süß|pudding|kuchen|torte|muffin|muffins|keks|kekse|eis|creme|mousse|snack|riegel|crumble|bananenbrot|auflauf.*beeren)\b/.test(
        hay
      )
    );
  }
  // cooking = main dishes
  return (
    tagsLow.includes('cooking') ||
    !(
      (tagsLow.includes('baking') || tagsLow.includes('bread') || tagsLow.includes('dessert')) &&
      !(recipe.mealTypes?.includes('lunch') || recipe.mealTypes?.includes('dinner'))
    ) &&
      !(
        recipe.mealTypes?.length === 1 &&
        recipe.mealTypes[0] === 'breakfast' &&
        !/mittag|abend/.test(hay)
      )
  );
}
