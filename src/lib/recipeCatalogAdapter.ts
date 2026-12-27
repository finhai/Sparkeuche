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
    const rawAmt = String(obj.amount ?? '').trim();
    const rawUnit = String(obj.unit ?? '').trim();
    const amount =
      rawAmt && rawUnit
        ? rawAmt.toLowerCase().endsWith(rawUnit.toLowerCase())
          ? rawAmt
          : `${rawAmt} ${rawUnit}`
        : rawAmt || rawUnit || String(obj.quantity ?? '');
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

const SAVORY_BAKED_RE =
  /(?:herzhaft\w*|pikant\w*|käse[- ]?muffin|gemüse[- ]?muffin|zucchini[- ]?käse|spinat[- ]?feta|kräuterbrot|knoblauchbrötchen|zwiebelkuchen|flammkuchen|kartoffelkuchen|gemüsekuchen)/i;

const SWEET_RECIPE_RE =
  /(?:kuchen|torte\w*|törtchen|cupcake\w*|brownie\w*|blondie\w*|keks\w*|plätzchen|cookies?|dessert\w*|nachtisch|pudding|mousse|tiramisu|eiscreme|speiseeis|sorbet|parfait|panna\s+cotta|crumble|grießbrei|milchreis|kaiserschmarrn|süß|sweet|schokolade|schoko|bananenbrot|zimtschneck|stollen|lebkuchen|donut|krapfen|berliner|apfelmus|kompott|baiser|meringue|cheesecake)/i;

const SWEET_EXCLUSION_RE =
  /^(?:süßigkeiten|süßes|süßkram|süßspeisen|sweets?|desserts?|nachtisch|kuchen|gebäck)$/i;

export function isSweetRecipe(recipe: RecipeCard): boolean {
  const tagsLow = (recipe.tags ?? []).map((t) => t.toLowerCase());
  const titleAndMeta = [recipe.title, recipe.cuisine, recipe.summary, ...(recipe.tags ?? [])].join(' ');
  if (SAVORY_BAKED_RE.test(recipe.title)) return false;
  if (tagsLow.includes('dessert')) return true;
  if (SWEET_RECIPE_RE.test(titleAndMeta)) return true;
  return false;
}

export function hasActiveSweetExclusion(
  activeExclusions: Array<{ itemName: string; mode?: string }>
): boolean {
  return activeExclusions.some((r) => SWEET_EXCLUSION_RE.test(r.itemName.trim()));
}

const BAKING_OR_SWEET_TITLE_RE =
  /(?:kuchen|torte\w*|törtchen|muffin\w*|cupcake\w*|brownie\w*|blondie\w*|keks\w*|plätzchen|cookies?|tarte\w*|strudel|hefezopf|zimtschneck\w*|gebäck|biskuit|stollen|lebkuchen|gugelhupf|donut\w*|krapfen|berliner|pudding|mousse|tiramisu|eiscreme|sorbet|parfait|crumble|dessert\w*|nachtisch|milchreis|grießbrei|kaiserschmarrn|bananenbrot|vollkornbrot|dinkelbrot|bauernbrot|sauerteig\w*|brötchen|baguette|ciabatta|focaccia)/i;

const SAVORY_MAIN_OVERRIDE_RE =
  /(?:zwiebelkuchen|flammkuchen|kartoffelkuchen|gemüsekuchen|fleischkäse|leberkäse|brotsalat|brotsuppe|knoblauchbrot|brotzeit)/i;

export function inferEffectiveCategory(recipe: RecipeCard): Exclude<CatalogBrowseCategory, ''> {
  const title = recipe.title || '';
  const tagsLow = (recipe.tags ?? []).map((t) => t.toLowerCase());

  if (SAVORY_MAIN_OVERRIDE_RE.test(title)) return 'cooking';
  if (SAVORY_BAKED_RE.test(title)) {
    if (/(?:brot|brötchen|baguette|ciabatta|focaccia)/i.test(title)) return 'baking';
    if (/(?:muffin|tarte|quiche|gebäck|scone|stange|blätterteig|schnecke)/i.test(title)) return 'baking';
    return 'cooking';
  }
  if (
    /(?:vollkornbrot|dinkelbrot|bauernbrot|sauerteig\w*|brötchen|baguette|ciabatta|focaccia|brot\b)/i.test(title) &&
    !/(?:frischkäse[- ]?brot|avocado[- ]?.*brot|tomate[- ]?mozzarella[- ]?brot|rührei.*brot|stulle)/i.test(title)
  ) {
    return 'baking';
  }
  if (
    /(?:kuchen|torte\w*|törtchen|muffin\w*|cupcake\w*|brownie\w*|blondie\w*|keks\w*|plätzchen|cookies?|tarte\w*|strudel|hefezopf|zimtschneck\w*|gebäck|biskuit|stollen|lebkuchen|gugelhupf|donut\w*|krapfen|berliner)/i.test(
      title
    )
  ) {
    return 'baking';
  }
  if (
    /(?:dessert\w*|nachtisch|pudding|mousse|tiramisu|eiscreme|sorbet|parfait|panna\s+cotta|crumble|grießbrei|milchreis|kaiserschmarrn|apfelmus|kompott|rote\s+grütze|cheesecake)/i.test(
      title
    )
  ) {
    return 'dessert';
  }
  if (
    /(?:frühstück\w*|porridge|müsli|granola|overnight\s+oats|pancake\w*|pfannkuchen|cr[eê]pe\w*|waffel\w*|rührei|spiegelei|omelett\w*|french\s+toast|smoothie\s+bowl|chia[\s-]?pudding|stulle)/i.test(
      title
    )
  ) {
    return 'breakfast';
  }
  if (tagsLow.includes('dessert')) return 'dessert';
  if (tagsLow.includes('baking') || tagsLow.includes('bread')) return 'baking';
  if (tagsLow.includes('breakfast')) return 'breakfast';
  return 'cooking';
}

export function matchesCatalogCategory(recipe: RecipeCard, category: CatalogBrowseCategory): boolean {
  if (!category) return true;
  const effective = inferEffectiveCategory(recipe);
  if (category === 'cooking') {
    if (effective !== 'cooking') return false;
    if (BAKING_OR_SWEET_TITLE_RE.test(recipe.title) && !SAVORY_MAIN_OVERRIDE_RE.test(recipe.title)) {
      return false;
    }
    return true;
  }
  if (category === 'baking') {
    return effective === 'baking';
  }
  if (category === 'breakfast') {
    if (effective === 'breakfast') return true;
    return (
      Boolean(recipe.mealTypes?.includes('breakfast')) &&
      !/(?:kuchen|torte|cookie|keks|pudding|mousse)/i.test(recipe.title)
    );
  }
  // dessert (Snacks & Desserts)
  if (SAVORY_BAKED_RE.test(recipe.title)) return false;
  if (effective === 'dessert') return true;
  const tagsLow = (recipe.tags ?? []).map((t) => t.toLowerCase());
  const hay = [recipe.title, recipe.cuisine, recipe.summary, ...(recipe.tags ?? [])].join(' ');
  return (
    tagsLow.includes('dessert') ||
    /(?:dessert|nachtisch|sweet|süß|pudding|mousse|tiramisu|crumble|riegel|bananenbrot|auflauf.*beeren|apfel.*crumble|quark.*beeren)/i.test(
      hay
    )
  );
}
