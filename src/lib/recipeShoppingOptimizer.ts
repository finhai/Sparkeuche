import { SUBSTITUTION_RULES, matchesWithSynonyms, rankAllOfferCandidatesForIngredient } from './smartPlanner';
import { computeStockMetrics, getEffectiveUrgencyStatus, parsePackSpec } from './stock';
import type {
  InventoryItem,
  RecipeCard,
  StockUnit,
  StorePlaceMeta,
  WeeklyOffer,
} from './types';

export type PerishableGroupKey =
  | 'kräuter'
  | 'blattgemüse'
  | 'salat'
  | 'frischkäse'
  | 'sauerrahm'
  | 'sahne'
  | 'joghurt_quark'
  | 'pilze'
  | 'lauch_zwiebel'
  | 'zitrus'
  | 'pasta_frisch'
  | 'milch'
  | 'weichkäse'
  | 'weisses_gemuese'
  | 'fleisch_fisch'
  | 'brot_wraps'
  | 'frisch_sonst';

export interface SelectedPlanRecipe {
  recipe: RecipeCard;
  servings: number;
}

export interface SwapMap {
  /** Key: `${recipeId}::${normalizeIngredientKey(originalName)}` -> replacement ingredient display name */
  [key: string]: string;
}

export interface PerishablePantryStatus {
  item: InventoryItem;
  urgency: 'critical' | 'soon' | 'open' | 'normal';
  categoryLabel: string;
  coveredByRecipes: string[];
  covered: boolean;
}

export interface IngredientSwapSuggestion {
  id: string;
  kind: 'use_pantry_swap' | 'consolidate_swap';
  recipeId: string;
  recipeTitle: string;
  originalIngredient: string;
  swapKey: string;
  replacementIngredient: string;
  reason: string;
  impactLabel: string;
  priority: number;
  pantryItemId?: string;
}

export interface RecipeExchangeSuggestion {
  id: string;
  kind: 'exchange_recipe' | 'add_recipe';
  replaceRecipeId?: string;
  replaceRecipeTitle?: string;
  suggestedRecipe: RecipeCard;
  rescuedPantryItems: string[];
  sharedPerishablesWithPlan: string[];
  missingCount: number;
  reason: string;
  priority: number;
}

export interface ConsolidatedShoppingLine {
  key: string;
  name: string;
  displayAmounts: string[];
  /** Numerically summed compatible amount label, e.g. "350 g" or "400 ml". */
  aggregatedAmountLabel?: string;
  /** Remaining quantity to buy after deducting partial pantry stock. */
  remainingToBuyLabel?: string;
  /** Explains partial pantry coverage, e.g. "100 g im Vorrat · ca. 250 g nachkaufen". */
  partialStockNote?: string;
  /** Practical German supermarket pack-size hint, e.g. "ca. 2× 250 g Schale". */
  packSizeHint?: string;
  usedInRecipes: Array<{ recipeId: string; recipeTitle: string; amount: string; swappedFrom?: string }>;
  isPerishable: boolean;
  perishableLabel: string;
  singleUseRisk: boolean;
  inStock: boolean;
  matchedInventoryName?: string;
  matchedInventoryUrgency?: 'critical' | 'soon' | 'open' | 'normal';
  bestOffer?: {
    store: string;
    product: string;
    price: number;
    unit?: string;
  };
}

export interface RecipeOptimizationResult {
  pantryPerishables: PerishablePantryStatus[];
  uncoveredUrgentCount: number;
  coveredUrgentCount: number;
  totalUrgentCount: number;
  swapSuggestions: IngredientSwapSuggestion[];
  recipeSuggestions: RecipeExchangeSuggestion[];
  shoppingLines: ConsolidatedShoppingLine[];
  toBuyLines: ConsolidatedShoppingLine[];
  reusedFromStockLines: ConsolidatedShoppingLine[];
  sharedPerishableCount: number;
  singleUsePerishableCount: number;
  reuseRatePct: number;
  totalIngredientsCount: number;
  coveredByStockCount: number;
}

interface EquivalenceGroup {
  key: PerishableGroupKey;
  label: string;
  perishable: boolean;
  terms: string[];
  note: string;
}

const PERISHABLE_GROUPS: EquivalenceGroup[] = [
  {
    key: 'kräuter',
    label: 'Frische Kräuter',
    perishable: true,
    terms: ['koriander', 'petersilie', 'schnittlauch', 'dill', 'basilikum', 'minze', 'kerbel'],
    note: 'Ein einzelnes Kräuterbund lässt sich meist problemlos in beiden Gerichten verwenden.',
  },
  {
    key: 'blattgemüse',
    label: 'Blattgemüse',
    perishable: true,
    terms: ['babyspinat', 'spinat', 'rucola', 'feldsalat', 'mangold', 'pak choi'],
    note: 'Zartes Blattgemüse verdirbt schnell — eine Sorte für mehrere Gerichte vermeidet Reste.',
  },
  {
    key: 'salat',
    label: 'Blattsalat',
    perishable: true,
    terms: ['romana', 'salatherz', 'römersalat', 'eisberg', 'eisbergsalat', 'kopfsalat'],
    note: 'Ein ganzer Salatkopf hält offen nur wenige Tage.',
  },
  {
    key: 'sauerrahm',
    label: 'Schmand / Crème fraîche',
    perishable: true,
    terms: ['crème fraîche', 'creme fraiche', 'schmand', 'saure sahne', 'sauerrahm'],
    note: 'Schmand, Crème fraîche und saure Sahne sind fast 1:1 austauschbar — ein Becher reicht oft.',
  },
  {
    key: 'frischkäse',
    label: 'Frischkäse / Ricotta',
    perishable: true,
    terms: ['frischkäse', 'ricotta', 'mascarpone'],
    note: 'Cremige Milchbasis lässt sich direkt ersetzen, damit kein halber Becher übrig bleibt.',
  },
  {
    key: 'sahne',
    label: 'Sahne',
    perishable: true,
    terms: ['kochsahne', 'schlagsahne', 'sahne', 'hafersahne', 'sojasahne'],
    note: 'Vorhandene oder bereits geplante Sahne für alle Saucen nutzen.',
  },
  {
    key: 'joghurt_quark',
    label: 'Joghurt / Quark / Skyr',
    perishable: true,
    terms: ['naturjoghurt', 'griechischer joghurt', 'joghurt', 'speisequark', 'quark', 'skyr'],
    note: 'Joghurt, Skyr oder Quark erfüllen in Dips und Bowls dieselbe Funktion.',
  },
  {
    key: 'weichkäse',
    label: 'Weich- / Bröckelkäse',
    perishable: true,
    terms: ['feta', 'hirtenkäse', 'schafskäse', 'mozzarella', 'burrata'],
    note: 'Hirtenkäse/Feta oder Mozzarella/Burrata halten angebrochen nur wenige Tage.',
  },
  {
    key: 'pilze',
    label: 'Pilze',
    perishable: true,
    terms: ['braune champignons', 'champignon', 'champignons', 'shiitake', 'kräuterseitling', 'austernpilz', 'pilze'],
    note: 'Frische Pilzsorten lassen sich direkt zusammenlegen.',
  },
  {
    key: 'zitrus',
    label: 'Zitrusfrucht',
    perishable: true,
    terms: ['limette', 'limetten', 'zitrone', 'zitronen'],
    note: 'Zitronen- und Limettensaft sind als Säurekomponente oft austauschbar.',
  },
  {
    key: 'lauch_zwiebel',
    label: 'Frühlingszwiebel / Lauch',
    perishable: true,
    terms: ['frühlingszwiebel', 'frühlingszwiebeln', 'lauchzwiebel', 'lauchzwiebeln', 'lauch', 'porree'],
    note: 'Lauchzwiebel und Porree verderben schneller als trockene Speisezwiebeln.',
  },
  {
    key: 'weisses_gemuese',
    label: 'Frischgemüse',
    perishable: true,
    terms: ['zucchini', 'aubergine', 'brokkoli', 'blumenkohl', 'paprika', 'spargel'],
    note: 'Festes Frischgemüse kann in Pfannen- und Ofengerichten getauscht werden.',
  },
  {
    key: 'milch',
    label: 'Milch / Drink',
    perishable: true,
    terms: ['vollmilch', 'fettarme milch', 'frischmilch', 'milch', 'hafermilch', 'haferdrink', 'sojamilch', 'mandelmilch'],
    note: 'Eine geöffnete Packung Milch/Haferdrink direkt für alle Rezepte verbrauchen.',
  },
  {
    key: 'fleisch_fisch',
    label: 'Fleisch / Fisch / Tofu',
    perishable: true,
    terms: ['hähnchen', 'hühnchen', 'pute', 'hackfleisch', 'rinderhack', 'lachs', 'fisch', 'garnelen', 'tofu', 'bacon', 'speck', 'schinken'],
    note: 'Besonders leicht verderblich — möglichst zeitnah komplett verbrauchen.',
  },
  {
    key: 'brot_wraps',
    label: 'Brot / Wraps / Frische Pasta',
    perishable: true,
    terms: ['wraps', 'tortilla', 'tortillas', 'fladenbrot', 'baguette', 'ciabatta', 'gnocchi', 'spätzle', 'tortellini'],
    note: 'Offene Packungen Wraps, Brot oder Kühlregal-Pasta schnell aufbrauchen.',
  },
];

const EXTRA_PERISHABLE_RE =
  /\b(avocado|tomaten?|cocktailtomaten?|kirschtomaten?|gurke|beeren|himbeeren|heidelbeeren|erdbeeren|trauben|frisch|sahne|joghurt|butter|eier|ei|käse|gouda|parmesan|cheddar|emmentaler|edamer|kresse|sprossen|radieschen|sellerie|fenchel)\b/i;

const SHELF_STABLE_EXACT_RE =
  /\b(dosentomaten|passierte tomaten|passata|stückige tomaten|geschälte tomaten|tomatenmark|kokosmilch|h-milch|haferflocken|nudeln|spaghetti|penne|fusilli|rigatoni|tagliatelle|linguine|reis|basmati|jasminreis|linsen|kichererbsen|bohnen|mehl|zucker|salz|pfeffer|olivenöl|rapsöl|sesamöl|öl|essig|sojasauce|brühe|gemüsebrühe|currypaste|senf|honig|knoblauch|zwiebeln?|schalotte|kartoffeln?|süßkartoffel|möhre|karotte|äpfel|apfel|nüsse|mandeln|walnüsse|sesam|backpulver|hefe\s+trocken|trockenhefe|paprikapulver|kreuzkümmel|oregano\s+getrocknet|kurkuma|zimt)\b/i;

export function makeSwapKey(recipeId: string, ingredientName: string): string {
  return `${recipeId}::${normalizeIngredientKey(ingredientName)}`;
}

export function normalizeIngredientKey(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/,.*$/, '')
    .replace(/[éèêë]/g, 'e')
    .replace(/[àâ]/g, 'a')
    .replace(/[îï]/g, 'i')
    .replace(/[ô]/g, 'o')
    .replace(/[ûù]/g, 'u')
    .replace(/ç/g, 'c')
    .replace(/\b(?:frisch(?:e|er|es|en)?|bio|klein(?:e|er|es)?|groß(?:e|er|es)?|mittelgroß(?:e|er)?|reife[rs]?|fein|grob|gehackt(?:e|er)?|gewürfelt(?:e|er)?|geschnitten(?:e|er)?|gerieben(?:e|er)?|optional|nach\s+bedarf|zum\s+garnieren|ca\.?)\b/gi, ' ')
    .replace(/[^a-zäöüß0-9\s-]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function classifyPerishableIngredient(name: string): {
  isPerishable: boolean;
  label: string;
  groupKey?: PerishableGroupKey;
  groupNote?: string;
} {
  const norm = normalizeIngredientKey(name);
  if (!norm) return { isPerishable: false, label: 'Basis' };
  if (SHELF_STABLE_EXACT_RE.test(norm) && !/\bfrische?\s+(pasta|nudeln|tomaten|hefe)\b/i.test(norm)) {
    return { isPerishable: false, label: 'Haltbar / Basis' };
  }
  for (const grp of PERISHABLE_GROUPS) {
    if (grp.terms.some((term) => norm === term || norm.includes(term))) {
      return {
        isPerishable: grp.perishable,
        label: grp.label,
        groupKey: grp.key,
        groupNote: grp.note,
      };
    }
  }
  if (EXTRA_PERISHABLE_RE.test(norm)) {
    return {
      isPerishable: true,
      label: 'Frischprodukt',
      groupKey: 'frisch_sonst',
    };
  }
  return { isPerishable: false, label: 'Haltbar / Basis' };
}

function getInventoryUrgencyRank(item: InventoryItem): 'critical' | 'soon' | 'open' | 'normal' {
  const eff = getEffectiveUrgencyStatus(item);
  if (eff === 'Kritisch (1-2 Tage)') return 'critical';
  if ((item.stock?.openUnits?.length ?? 0) > 0) return 'open';
  if (eff === 'Bald (diese Woche)') return 'soon';
  return 'normal';
}

function findMatchingInventoryItem(name: string, inventory: InventoryItem[]): InventoryItem | undefined {
  const clean = normalizeIngredientKey(name);
  if (!clean) return undefined;
  const inStock = inventory.filter((it) => (Number(it.quantity) || 0) > 0);
  const candidates = inStock.filter((it) => {
    const invNorm = normalizeIngredientKey(it.name);
    if (!invNorm) return false;
    return (
      invNorm === clean ||
      invNorm.includes(clean) ||
      clean.includes(invNorm) ||
      matchesWithSynonyms(name, it.name)
    );
  });
  if (candidates.length === 0) return undefined;
  const rankWeight = { critical: 4, open: 3, soon: 2, normal: 1 };
  candidates.sort((a, b) => rankWeight[getInventoryUrgencyRank(b)] - rankWeight[getInventoryUrgencyRank(a)]);
  return candidates[0];
}

function findGroupTermsForIngredient(name: string): {
  groupKey: string;
  label: string;
  terms: string[];
  note: string;
} | null {
  const norm = normalizeIngredientKey(name);
  if (!norm) return null;
  for (const grp of PERISHABLE_GROUPS) {
    if (grp.terms.some((term) => norm === term || norm.includes(term))) {
      return {
        groupKey: grp.key,
        label: grp.label,
        terms: grp.terms,
        note: grp.note,
      };
    }
  }
  for (const rule of SUBSTITUTION_RULES) {
    if (rule.target.test(norm)) {
      return {
        groupKey: rule.substitutes[0],
        label: 'Ähnliche Zutat',
        terms: rule.substitutes,
        note: rule.note,
      };
    }
  }
  return null;
}

function areSameIngredient(a: string, b: string): boolean {
  const na = normalizeIngredientKey(a);
  const nb = normalizeIngredientKey(b);
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

function titleCaseGerman(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return trimmed;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function getEffectiveIngredientName(recipeId: string, originalName: string, appliedSwaps: SwapMap): {
  name: string;
  swappedFrom?: string;
} {
  const key = makeSwapKey(recipeId, originalName);
  const replacement = appliedSwaps[key];
  if (replacement && replacement.trim()) {
    return { name: replacement.trim(), swappedFrom: originalName };
  }
  return { name: originalName };
}

function toBaseMeasure(rawAmount: string, scale: number): { family: 'mass' | 'vol' | 'count'; baseAmount: number; unit: StockUnit } | null {
  const clean = (rawAmount || '').trim();
  if (!clean) return null;
  const spec = parsePackSpec(clean);
  if (!spec.packSize || !spec.packUnit) return null;
  const scaled = spec.packSize * scale;
  if (spec.packUnit === 'g') return { family: 'mass', baseAmount: scaled, unit: 'g' };
  if (spec.packUnit === 'kg') return { family: 'mass', baseAmount: scaled * 1000, unit: 'g' };
  if (spec.packUnit === 'ml') return { family: 'vol', baseAmount: scaled, unit: 'ml' };
  if (spec.packUnit === 'l') return { family: 'vol', baseAmount: scaled * 1000, unit: 'ml' };
  return { family: 'count', baseAmount: scaled, unit: spec.packUnit };
}

function formatBaseMeasure(family: 'mass' | 'vol' | 'count', amount: number, unit: StockUnit): string {
  const rounded = amount >= 10 ? Math.round(amount) : Math.round(amount * 10) / 10;
  if (family === 'mass' && rounded >= 1000) {
    return `${(Math.round((rounded / 1000) * 100) / 100).toString().replace('.', ',')} kg`;
  }
  if (family === 'vol' && rounded >= 1000) {
    return `${(Math.round((rounded / 1000) * 100) / 100).toString().replace('.', ',')} l`;
  }
  const unitLabel =
    unit === 'stk' ? 'Stk.' : unit === 'knolle' ? (rounded === 1 ? 'Knolle' : 'Knollen') : unit === 'zehe' ? (rounded === 1 ? 'Zehe' : 'Zehen') : unit;
  return `${String(rounded).replace('.', ',')} ${unitLabel}`;
}

function inferGermanPackSizeHint(name: string, family: 'mass' | 'vol' | 'count', neededBase: number): string | undefined {
  const low = (name || '').toLowerCase();
  if (family === 'mass') {
    if (/\b(?:champignon|pilz|shiitake)/i.test(low) && neededBase > 0) {
      const trays = Math.max(1, Math.ceil(neededBase / 250));
      return `ca. ${trays}× 250 g Schale`;
    }
    if (/\b(?:schmand|crème\s*fraîche|sauerrahm|sahne)/i.test(low) && neededBase > 0) {
      const cups = Math.max(1, Math.ceil(neededBase / 200));
      return `ca. ${cups}× 200 g Becher`;
    }
    if (/\b(?:tofu|räuchertofu)/i.test(low) && neededBase > 0) {
      const blocks = Math.max(1, Math.ceil(neededBase / 200));
      return `ca. ${blocks}× 200 g Block`;
    }
    if (/\b(?:mozzarella)/i.test(low) && neededBase > 0) {
      const balls = Math.max(1, Math.ceil(neededBase / 125));
      return `ca. ${balls}× 125 g Kugel`;
    }
  }
  if (family === 'vol') {
    if (/\b(?:schlagsahne|kochsahne)/i.test(low) && neededBase > 0) {
      const cups = Math.max(1, Math.ceil(neededBase / 200));
      return `ca. ${cups}× 200 ml Becher`;
    }
    if (/\b(?:kokosmilch)/i.test(low) && neededBase > 0) {
      const cans = Math.max(1, Math.ceil(neededBase / 400));
      return `ca. ${cans}× 400 ml Dose`;
    }
  }
  return undefined;
}

export function analyzeRecipeShoppingPlan(params: {
  selectedRecipes: SelectedPlanRecipe[];
  allAvailableRecipes: RecipeCard[];
  inventory: InventoryItem[];
  todayIso: string;
  appliedSwaps?: SwapMap;
  offers?: WeeklyOffer[];
  storePlaces?: Record<string, StorePlaceMeta>;
  selectedStores?: string[];
}): RecipeOptimizationResult {
  const {
    selectedRecipes,
    allAvailableRecipes,
    inventory,
    todayIso,
    appliedSwaps = {},
    offers = [],
    storePlaces,
    selectedStores = [],
  } = params;

  // 1. Consolidate ingredients across all selected recipes (after applying user swaps)
  const consolidatedMap = new Map<string, ConsolidatedShoppingLine>();
  const measureAccum = new Map<string, { family: 'mass' | 'vol' | 'count'; unit: StockUnit; total: number; matchedInv?: InventoryItem }>();

  for (const { recipe, servings } of selectedRecipes) {
    const baseServings = Math.max(1, recipe.servings || 2);
    const scale = Math.max(0.25, servings / baseServings);

    for (const ing of recipe.ingredients || []) {
      const { name: effectiveName, swappedFrom } = getEffectiveIngredientName(recipe.id, ing.name, appliedSwaps);
      const normKey = normalizeIngredientKey(effectiveName);
      if (!normKey) continue;

      const rawAmount = (ing.amount || '').trim();
      const parsedMeasure = toBaseMeasure(rawAmount, scale);
      const amountLabel =
        parsedMeasure
          ? formatBaseMeasure(parsedMeasure.family, parsedMeasure.baseAmount, parsedMeasure.unit)
          : rawAmount && Math.abs(scale - 1) > 0.05
            ? `${rawAmount} (×${scale.toFixed(1).replace('.0', '')})`
            : rawAmount;
      const perishableInfo = classifyPerishableIngredient(effectiveName);
      const matchedInv = findMatchingInventoryItem(effectiveName, inventory);
      const matchedUrgency = matchedInv ? getInventoryUrgencyRank(matchedInv) : undefined;

      let existing = consolidatedMap.get(normKey);
      if (!existing) {
        existing = {
          key: normKey,
          name: effectiveName.trim(),
          displayAmounts: [],
          usedInRecipes: [],
          isPerishable: perishableInfo.isPerishable,
          perishableLabel: perishableInfo.label,
          singleUseRisk: false,
          inStock: Boolean(matchedInv),
          matchedInventoryName: matchedInv?.name,
          matchedInventoryUrgency: matchedUrgency,
        };
        consolidatedMap.set(normKey, existing);
      }

      if (parsedMeasure) {
        const cur = measureAccum.get(normKey);
        if (!cur) {
          measureAccum.set(normKey, {
            family: parsedMeasure.family,
            unit: parsedMeasure.unit,
            total: parsedMeasure.baseAmount,
            matchedInv,
          });
        } else if (cur.family === parsedMeasure.family && (cur.family !== 'count' || cur.unit === parsedMeasure.unit)) {
          cur.total += parsedMeasure.baseAmount;
          if (!cur.matchedInv && matchedInv) cur.matchedInv = matchedInv;
        }
      }

      if (amountLabel) existing.displayAmounts.push(amountLabel);
      if (!existing.usedInRecipes.some((u) => u.recipeId === recipe.id)) {
        existing.usedInRecipes.push({
          recipeId: recipe.id,
          recipeTitle: recipe.title,
          amount: amountLabel,
          swappedFrom,
        });
      }
    }
  }

  // Finalize numeric aggregation, partial pantry deduction, offers, & single-use perishables
  const shoppingLines: ConsolidatedShoppingLine[] = [];
  for (const line of consolidatedMap.values()) {
    const accum = measureAccum.get(line.key);
    if (accum && accum.total > 0) {
      line.aggregatedAmountLabel = formatBaseMeasure(accum.family, accum.total, accum.unit);
      if (accum.matchedInv) {
        const metrics = computeStockMetrics(accum.matchedInv);
        const stockTotal =
          accum.family === 'mass'
            ? metrics.totalMassG
            : accum.family === 'vol'
              ? metrics.totalVolumeMl
              : null;
        if (stockTotal !== null && stockTotal > 0) {
          if (stockTotal >= accum.total * 0.9) {
            line.inStock = true;
          } else {
            const shortfall = Math.max(0, accum.total - stockTotal);
            line.inStock = false;
            line.remainingToBuyLabel = formatBaseMeasure(accum.family, shortfall, accum.unit);
            line.partialStockNote = `${formatBaseMeasure(accum.family, stockTotal, accum.unit)} im Vorrat · ca. ${line.remainingToBuyLabel} nachkaufen`;
            line.packSizeHint = inferGermanPackSizeHint(line.name, accum.family, shortfall);
          }
        }
      } else {
        line.packSizeHint = inferGermanPackSizeHint(line.name, accum.family, accum.total);
      }
    }

    line.singleUseRisk = line.isPerishable && !line.inStock && line.usedInRecipes.length === 1;
    if (!line.inStock && offers.length > 0 && selectedStores.length > 0) {
      const ranked = rankAllOfferCandidatesForIngredient(
        line.name,
        offers,
        storePlaces,
        selectedStores,
        todayIso
      );
      const top = ranked[0]?.offer;
      if (top) {
        line.bestOffer = {
          store: top.store,
          product: top.product,
          price: top.price,
          unit: top.unit,
        };
      }
    }
    shoppingLines.push(line);
  }

  shoppingLines.sort((a, b) => {
    if (a.inStock !== b.inStock) return a.inStock ? 1 : -1;
    if (a.singleUseRisk !== b.singleUseRisk) return a.singleUseRisk ? -1 : 1;
    if (a.isPerishable !== b.isPerishable) return a.isPerishable ? -1 : 1;
    return a.name.localeCompare(b.name, 'de');
  });

  const toBuyLines = shoppingLines.filter((l) => !l.inStock);
  const reusedFromStockLines = shoppingLines.filter((l) => l.inStock);

  // 2. Evaluate all perishable pantry items (critical / open / soon first)
  const pantryPerishables: PerishablePantryStatus[] = [];
  for (const item of inventory) {
    if ((Number(item.quantity) || 0) <= 0) continue;
    const urgency = getInventoryUrgencyRank(item);
    const pInfo = classifyPerishableIngredient(item.name);
    if (!pInfo.isPerishable && urgency === 'normal') continue;

    const coveredByRecipes: string[] = [];
    for (const { recipe } of selectedRecipes) {
      const usesIt = (recipe.ingredients || []).some((ing) => {
        const eff = getEffectiveIngredientName(recipe.id, ing.name, appliedSwaps).name;
        return areSameIngredient(eff, item.name) || matchesWithSynonyms(eff, item.name);
      });
      if (usesIt) coveredByRecipes.push(recipe.title);
    }

    pantryPerishables.push({
      item,
      urgency,
      categoryLabel: pInfo.label,
      coveredByRecipes,
      covered: coveredByRecipes.length > 0,
    });
  }

  const urgencyWeight = { critical: 4, open: 3, soon: 2, normal: 1 };
  pantryPerishables.sort((a, b) => {
    if (a.covered !== b.covered) return a.covered ? 1 : -1;
    return urgencyWeight[b.urgency] - urgencyWeight[a.urgency];
  });

  const urgentItems = pantryPerishables.filter((p) => p.urgency === 'critical' || p.urgency === 'open' || p.urgency === 'soon');
  const coveredUrgentCount = urgentItems.filter((p) => p.covered).length;
  const uncoveredUrgent = urgentItems.filter((p) => !p.covered);

  // 3. Build deterministic ingredient swap suggestions
  const swapSuggestions: IngredientSwapSuggestion[] = [];
  const seenSwapIds = new Set<string>();

  // 3a. Type A: Replace missing recipe ingredients with urgent/open perishables from pantry!
  for (const { recipe } of selectedRecipes) {
    for (const ing of recipe.ingredients || []) {
      const swapKey = makeSwapKey(recipe.id, ing.name);
      if (appliedSwaps[swapKey]) continue;
      const alreadyInStock = findMatchingInventoryItem(ing.name, inventory);
      if (alreadyInStock) continue;

      const grp = findGroupTermsForIngredient(ing.name);
      if (!grp) continue;

      const matchingPantry = pantryPerishables.find((p) => {
        const pNorm = normalizeIngredientKey(p.item.name);
        return (
          !areSameIngredient(p.item.name, ing.name) &&
          grp.terms.some((term) => pNorm === term || pNorm.includes(term))
        );
      });

      if (matchingPantry) {
        const id = `pantry-swap::${swapKey}::${matchingPantry.item.id}`;
        if (seenSwapIds.has(id)) continue;
        seenSwapIds.add(id);
        const urgencyText =
          matchingPantry.urgency === 'critical'
            ? 'kritisch (läuft bald ab)'
            : matchingPantry.urgency === 'open'
              ? 'bereits angebrochen'
              : matchingPantry.urgency === 'soon'
                ? 'bald fällig'
                : 'im Vorrat';
        swapSuggestions.push({
          id,
          kind: 'use_pantry_swap',
          recipeId: recipe.id,
          recipeTitle: recipe.title,
          originalIngredient: ing.name,
          swapKey,
          replacementIngredient: matchingPantry.item.name,
          reason: `In deinem Vorrat liegt ${matchingPantry.item.name} (${urgencyText}). ${grp.note}`,
          impactLabel: 'Spart 1 Einkauf & verwertet Vorrat',
          priority: 100 + urgencyWeight[matchingPantry.urgency] * 10,
          pantryItemId: matchingPantry.item.id,
        });
      }
    }
  }

  // 3b. Type B: Consolidate two similar missing perishables across different selected recipes!
  const missingByGroup = new Map<
    string,
    { label: string; note: string; entries: Array<{ key: string; name: string; recipeId: string; recipeTitle: string; recipeCount: number }> }
  >();

  for (const line of toBuyLines) {
    if (!line.isPerishable) continue;
    const grp = findGroupTermsForIngredient(line.name);
    if (!grp) continue;
    const bucket = missingByGroup.get(grp.groupKey) ?? {
      label: grp.label,
      note: grp.note,
      entries: [],
    };
    for (const ref of line.usedInRecipes) {
      // Only suggest consolidating original names not yet swapped
      const originalName = ref.swappedFrom ? null : line.name;
      if (!originalName) continue;
      bucket.entries.push({
        key: line.key,
        name: line.name,
        recipeId: ref.recipeId,
        recipeTitle: ref.recipeTitle,
        recipeCount: line.usedInRecipes.length,
      });
    }
    missingByGroup.set(grp.groupKey, bucket);
  }

  for (const [groupKey, bucket] of missingByGroup.entries()) {
    const distinctKeys = new Set(bucket.entries.map((e) => e.key));
    if (distinctKeys.size < 2) continue;

    // Pick the canonical target that appears in the most recipes (tie-break first)
    const countByKey = new Map<string, { name: string; count: number }>();
    for (const e of bucket.entries) {
      const cur = countByKey.get(e.key) ?? { name: e.name, count: 0 };
      cur.count += 1;
      countByKey.set(e.key, cur);
    }
    const sortedTargets = Array.from(countByKey.entries()).sort((a, b) => b[1].count - a[1].count);
    const [targetKey, targetMeta] = sortedTargets[0];

    for (const entry of bucket.entries) {
      if (entry.key === targetKey) continue;
      const swapKey = makeSwapKey(entry.recipeId, entry.name);
      if (appliedSwaps[swapKey]) continue;
      const id = `consolidate::${groupKey}::${swapKey}`;
      if (seenSwapIds.has(id)) continue;
      seenSwapIds.add(id);

      const cleanTarget = titleCaseGerman(targetMeta.name);
      swapSuggestions.push({
        id,
        kind: 'consolidate_swap',
        recipeId: entry.recipeId,
        recipeTitle: entry.recipeTitle,
        originalIngredient: entry.name,
        swapKey,
        replacementIngredient: cleanTarget,
        reason: `Sonst kaufst du 2 ähnliche Produkte aus „${bucket.label}“ (${cleanTarget} & ${entry.name}). ${bucket.note}`,
        impactLabel: '1 Produkt statt 2 kaufen',
        priority: 75 + targetMeta.count * 5,
      });
    }
  }

  swapSuggestions.sort((a, b) => b.priority - a.priority);

  // 4. Build recipe exchange / add suggestions to rescue uncovered perishables
  const selectedIds = new Set(selectedRecipes.map((s) => s.recipe.id));
  const selectedPerishableKeys = new Set(
    shoppingLines.filter((l) => l.isPerishable).map((l) => l.key)
  );
  const recipeSuggestions: RecipeExchangeSuggestion[] = [];

  if (uncoveredUrgent.length > 0) {
    const candidates = allAvailableRecipes
      .filter((r) => !selectedIds.has(r.id) && (r.ingredients?.length ?? 0) > 0)
      .map((candidate) => {
        const rescued = uncoveredUrgent
          .filter((p) =>
            (candidate.ingredients || []).some(
              (ing) => areSameIngredient(ing.name, p.item.name) || matchesWithSynonyms(ing.name, p.item.name)
            )
          )
          .map((p) => p.item.name);

        if (rescued.length === 0) return null;

        const sharedPerishables = (candidate.ingredients || [])
          .filter((ing) => {
            const p = classifyPerishableIngredient(ing.name);
            return p.isPerishable && selectedPerishableKeys.has(normalizeIngredientKey(ing.name));
          })
          .map((ing) => ing.name);

        const missingCount = (candidate.ingredients || []).filter(
          (ing) => !findMatchingInventoryItem(ing.name, inventory)
        ).length;

        return {
          recipe: candidate,
          rescued,
          sharedPerishables: Array.from(new Set(sharedPerishables)),
          missingCount,
          score: rescued.length * 40 + sharedPerishables.length * 12 - missingCount * 3 + (candidate.isCustom ? 8 : 0),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);

    // Find a replaceable recipe with the fewest rescued urgent pantry items
    let weakSelected: { recipeId: string; recipeTitle: string; rescuedCount: number } | undefined;
    if (selectedRecipes.length > 0) {
      const scoredSelected = selectedRecipes.map(({ recipe }) => {
        const rescuedCount = pantryPerishables.filter(
          (p) =>
            (p.urgency === 'critical' || p.urgency === 'open' || p.urgency === 'soon') &&
            (recipe.ingredients || []).some((ing) => {
              const eff = getEffectiveIngredientName(recipe.id, ing.name, appliedSwaps).name;
              return areSameIngredient(eff, p.item.name) || matchesWithSynonyms(eff, p.item.name);
            })
        ).length;
        return { recipeId: recipe.id, recipeTitle: recipe.title, rescuedCount };
      });
      scoredSelected.sort((a, b) => a.rescuedCount - b.rescuedCount);
      if (scoredSelected[0] && scoredSelected[0].rescuedCount === 0) {
        weakSelected = scoredSelected[0];
      }
    }

    for (const cand of candidates) {
      const rescuedLabel = cand.rescued.slice(0, 2).join(' & ');
      const sharedNote =
        cand.sharedPerishables.length > 0
          ? ` Teilt außerdem ${cand.sharedPerishables.slice(0, 2).join(', ')} mit deinem Plan.`
          : '';
      if (weakSelected) {
        recipeSuggestions.push({
          id: `exchange::${weakSelected.recipeId}::${cand.recipe.id}`,
          kind: 'exchange_recipe',
          replaceRecipeId: weakSelected.recipeId,
          replaceRecipeTitle: weakSelected.recipeTitle,
          suggestedRecipe: cand.recipe,
          rescuedPantryItems: cand.rescued,
          sharedPerishablesWithPlan: cand.sharedPerishables,
          missingCount: cand.missingCount,
          reason: `Rettet offene/dringende Vorräte (${rescuedLabel}), die bisher ungenutzt bleiben.${sharedNote}`,
          priority: cand.score,
        });
      } else {
        recipeSuggestions.push({
          id: `add::${cand.recipe.id}`,
          kind: 'add_recipe',
          suggestedRecipe: cand.recipe,
          rescuedPantryItems: cand.rescued,
          sharedPerishablesWithPlan: cand.sharedPerishables,
          missingCount: cand.missingCount,
          reason: `Nutzt ${rescuedLabel} aus deinem Vorrat direkt mit auf.${sharedNote}`,
          priority: cand.score,
        });
      }
    }
  }

  const sharedPerishableCount = shoppingLines.filter((l) => l.isPerishable && l.usedInRecipes.length >= 2).length;
  const singleUsePerishableCount = toBuyLines.filter((l) => l.singleUseRisk).length;
  const totalIngredientsCount = shoppingLines.length;
  const coveredByStockCount = reusedFromStockLines.length;
  const reuseRatePct =
    totalIngredientsCount > 0 ? Math.round((coveredByStockCount / totalIngredientsCount) * 100) : 0;

  return {
    pantryPerishables,
    uncoveredUrgentCount: uncoveredUrgent.length,
    coveredUrgentCount,
    totalUrgentCount: urgentItems.length,
    swapSuggestions,
    recipeSuggestions,
    shoppingLines,
    toBuyLines,
    reusedFromStockLines,
    sharedPerishableCount,
    singleUsePerishableCount,
    reuseRatePct,
    totalIngredientsCount,
    coveredByStockCount,
  };
}
