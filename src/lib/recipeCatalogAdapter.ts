import type { RecipeCard } from './types';

export type CatalogBrowseCategory = '' | 'cooking' | 'breakfast' | 'baking' | 'dessert';

export const CATALOG_BROWSE_CATEGORIES: Array<{ key: CatalogBrowseCategory; label: string }> = [
  { key: '', label: 'Alle' },
  { key: 'cooking', label: 'Hauptgerichte' },
  { key: 'breakfast', label: 'Frühstück' },
  { key: 'baking', label: 'Backen & Brot' },
  { key: 'dessert', label: 'Snacks & Desserts' },
];

export function mapBackendCatalogRowToRecipeCard(raw: Record<string, unknown>): RecipeCard {
  const idNum = Number(raw.id ?? 0);
  const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'Rezept';
  const totalMin = Math.max(0, Number(raw.totalMinutes ?? raw.total_minutes ?? raw.prepMinutes ?? 0) || 0);
  const prepTime =
    totalMin > 0 ? `${Math.round(totalMin)} Min.` : typeof raw.prepTime === 'string' ? raw.prepTime : '25 Min.';
  const servings = Math.max(1, Number(raw.servings ?? 2) || 2);
  const rawDietTags = Array.isArray(raw.dietTags)
    ? raw.dietTags
    : Array.isArray(raw.diet_tags)
      ? raw.diet_tags
      : [];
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
  const dietTags = rawDietTags.map((x) => String(x)).filter(Boolean);

  return {
    id: `catdb-${idNum || Math.random().toString(36).slice(2, 8)}`,
    title,
    prepTime,
    prepMinutes: totalMin || 25,
    servings,
    dietTags,
    cuisine: String(raw.cuisine ?? (category === 'baking' ? 'Backen' : 'International')),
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
    tags: category ? [category] : undefined,
  };
}

export function matchesCatalogCategory(recipe: RecipeCard, category: CatalogBrowseCategory): boolean {
  if (!category) return true;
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
      Boolean(recipe.mealTypes?.includes('breakfast')) ||
      /frühstück|porridge|müsli|overnight|rührei|spiegelei|pancake|pfannkuchen|stulle|omelette|joghurt|quark|bowl|smoothie/.test(
        hay
      )
    );
  }
  if (category === 'baking') {
    return /\b(backen|bread|brot|brötchen|kuchen|torte|muffin|keks|biscuit|sauerteig|hefeteig|gebäck|focaccia|pizza|quiche|strudel)\b/.test(
      hay
    );
  }
  if (category === 'dessert') {
    return /\b(dessert|nachtisch|sweet|süß|pudding|kuchen|torte|muffin|keks|eis|creme|mousse|snack|riegel)\b/.test(
      hay
    );
  }
  // cooking = main dishes
  return !(
    recipe.mealTypes?.length === 1 &&
    recipe.mealTypes[0] === 'breakfast' &&
    !/mittag|abend/.test(hay)
  );
}
