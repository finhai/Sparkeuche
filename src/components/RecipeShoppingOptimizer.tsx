import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  Link2,
  Minus,
  Plus,
  RotateCcw,
  Search,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { formatEur } from '../lib/domain';
import {
  analyzeRecipeShoppingPlan,
  type ConsolidatedShoppingLine,
  type SelectedPlanRecipe,
  type SwapMap,
} from '../lib/recipeShoppingOptimizer';
import type { InventoryItem, RecipeCard, StorePlaceMeta, WeeklyOffer } from '../lib/types';

const DRAFT_STORAGE_KEY = 'sparkueche_recipe_shop_plan_v1';

interface SavedDraft {
  selections: Array<{ id: string; servings: number }>;
  swaps: SwapMap;
}

function loadDraft(): SavedDraft {
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return { selections: [], swaps: {} };
    const parsed = JSON.parse(raw) as Partial<SavedDraft>;
    return {
      selections: Array.isArray(parsed.selections) ? parsed.selections : [],
      swaps: parsed.swaps && typeof parsed.swaps === 'object' ? parsed.swaps : {},
    };
  } catch {
    return { selections: [], swaps: {} };
  }
}

interface RecipeShoppingOptimizerProps {
  customRecipes: RecipeCard[];
  catalogRecipes: RecipeCard[];
  inventory: InventoryItem[];
  todayIso: string;
  offers?: WeeklyOffer[];
  storePlaces?: Record<string, StorePlaceMeta>;
  selectedStores?: string[];
  onAddToShopping?: (itemName: string, note?: string) => void;
  onOpenNewCustomRecipe?: () => void;
  onOpenUrlImport?: () => void;
  onStatusMessage?: (msg: string) => void;
}

export const RecipeShoppingOptimizer: React.FC<RecipeShoppingOptimizerProps> = ({
  customRecipes,
  catalogRecipes,
  inventory,
  todayIso,
  offers = [],
  storePlaces,
  selectedStores = [],
  onAddToShopping,
  onOpenNewCustomRecipe,
  onOpenUrlImport,
  onStatusMessage,
}) => {
  const allRecipes = useMemo(() => {
    const seen = new Set<string>();
    const combined: RecipeCard[] = [];
    for (const r of [...customRecipes, ...catalogRecipes]) {
      if (!seen.has(r.id)) {
        seen.add(r.id);
        combined.push(r);
      }
    }
    return combined;
  }, [customRecipes, catalogRecipes]);

  const recipeById = useMemo(() => {
    const map = new Map<string, RecipeCard>();
    for (const r of allRecipes) map.set(r.id, r);
    return map;
  }, [allRecipes]);

  const initialDraft = useMemo(() => loadDraft(), []);
  const [selections, setSelections] = useState<Array<{ id: string; servings: number }>>(
    initialDraft.selections
  );
  const [swaps, setSwaps] = useState<SwapMap>(initialDraft.swaps);
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'custom' | 'catalog'>('all');
  const [showInStock, setShowInStock] = useState(false);
  const [addedKeys, setAddedKeys] = useState<Record<string, boolean>>({});

  useEffect(() => {
    try {
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ selections, swaps }));
    } catch {
      // ignore storage errors
    }
  }, [selections, swaps]);

  const selectedRecipes: SelectedPlanRecipe[] = useMemo(
    () =>
      selections
        .map((sel) => {
          const recipe = recipeById.get(sel.id);
          return recipe ? { recipe, servings: sel.servings } : null;
        })
        .filter((x): x is SelectedPlanRecipe => Boolean(x)),
    [selections, recipeById]
  );

  const selectedIdSet = useMemo(() => new Set(selectedRecipes.map((s) => s.recipe.id)), [selectedRecipes]);

  const filteredPool = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRecipes.filter((r) => {
      if (selectedIdSet.has(r.id)) return false;
      if (sourceFilter === 'custom' && !r.isCustom) return false;
      if (sourceFilter === 'catalog' && r.isCustom) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        (r.ingredients || []).some((i) => i.name.toLowerCase().includes(q)) ||
        (r.cuisine || '').toLowerCase().includes(q)
      );
    });
  }, [allRecipes, selectedIdSet, sourceFilter, search]);

  const analysis = useMemo(
    () =>
      analyzeRecipeShoppingPlan({
        selectedRecipes,
        allAvailableRecipes: allRecipes,
        inventory,
        todayIso,
        appliedSwaps: swaps,
        offers,
        storePlaces,
        selectedStores,
      }),
    [selectedRecipes, allRecipes, inventory, todayIso, swaps, offers, storePlaces, selectedStores]
  );

  const addRecipe = (recipe: RecipeCard) => {
    setSelections((prev) =>
      prev.some((s) => s.id === recipe.id)
        ? prev
        : [...prev, { id: recipe.id, servings: Math.max(1, recipe.servings || 2) }]
    );
  };

  const removeRecipe = (id: string) => {
    setSelections((prev) => prev.filter((s) => s.id !== id));
    setSwaps((prev) => {
      const next: SwapMap = {};
      for (const [k, v] of Object.entries(prev)) {
        if (!k.startsWith(`${id}::`)) next[k] = v;
      }
      return next;
    });
  };

  const updateServings = (id: string, delta: number) => {
    setSelections((prev) =>
      prev.map((s) => (s.id === id ? { ...s, servings: Math.max(1, Math.min(16, s.servings + delta)) } : s))
    );
  };

  const applySwap = (swapKey: string, replacement: string, original: string) => {
    setSwaps((prev) => ({ ...prev, [swapKey]: replacement }));
    onStatusMessage?.(`Ersetzt: „${original}“ → „${replacement}“.`);
  };

  const undoSwap = (swapKey: string) => {
    setSwaps((prev) => {
      const next = { ...prev };
      delete next[swapKey];
      return next;
    });
  };

  const handleExchangeRecipe = (replaceId: string | undefined, nextRecipe: RecipeCard) => {
    setSelections((prev) => {
      const base = replaceId ? prev.filter((s) => s.id !== replaceId) : prev;
      if (base.some((s) => s.id === nextRecipe.id)) return base;
      return [...base, { id: nextRecipe.id, servings: Math.max(1, nextRecipe.servings || 2) }];
    });
    if (replaceId) {
      setSwaps((prev) => {
        const next: SwapMap = {};
        for (const [k, v] of Object.entries(prev)) {
          if (!k.startsWith(`${replaceId}::`)) next[k] = v;
        }
        return next;
      });
    }
    onStatusMessage?.(
      replaceId
        ? `Rezept getauscht: „${nextRecipe.title}“ eingeplant.`
        : `„${nextRecipe.title}“ hinzugefügt.`
    );
  };

  const formatLineNote = (line: ConsolidatedShoppingLine): string => {
    const recipesLabel = line.usedInRecipes.map((u) => u.recipeTitle).join(', ');
    const qtyLabel = line.remainingToBuyLabel ?? line.aggregatedAmountLabel ?? line.displayAmounts.join(' + ');
    const amountLabel = qtyLabel ? ` (${qtyLabel})` : '';
    const packNote = line.packSizeHint ? ` · ${line.packSizeHint}` : '';
    const offerNote = line.bestOffer
      ? ` · Angebot ${line.bestOffer.store}: ${formatEur(line.bestOffer.price)}`
      : '';
    return `Für: ${recipesLabel}${amountLabel}${packNote}${offerNote}`;
  };

  const handlePushLine = (line: ConsolidatedShoppingLine) => {
    if (!onAddToShopping) return;
    onAddToShopping(line.name, formatLineNote(line));
    setAddedKeys((prev) => ({ ...prev, [line.key]: true }));
    onStatusMessage?.(`„${line.name}“ auf die Einkaufsliste gesetzt.`);
  };

  const handlePushAll = () => {
    if (!onAddToShopping || analysis.toBuyLines.length === 0) return;
    let count = 0;
    const nextAdded: Record<string, boolean> = { ...addedKeys };
    for (const line of analysis.toBuyLines) {
      if (nextAdded[line.key]) continue;
      onAddToShopping(line.name, formatLineNote(line));
      nextAdded[line.key] = true;
      count += 1;
    }
    setAddedKeys(nextAdded);
    onStatusMessage?.(
      count > 0
        ? `${count} Artikel auf die Einkaufsliste gesetzt (Vorrat wurde abgezogen).`
        : 'Alle benötigten Artikel stehen bereits auf der Liste.'
    );
  };

  const activeSwapEntries = Object.entries(swaps).map(([key, replacement]) => {
    const [recipeId, origKey] = key.split('::');
    const recipeTitle = recipeById.get(recipeId)?.title ?? 'Rezept';
    return { key, recipeTitle, origKey, replacement };
  });

  const pendingBuyCount = analysis.toBuyLines.filter((l) => !addedKeys[l.key]).length;

  return (
    <section className="space-y-6" aria-label="Rezept-basierte Einkaufsplanung">
      <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <h2 className="font-serif text-lg font-medium text-[#F5EFF3]">
            Aus Rezepten planen &amp; Reste vermeiden
          </h2>
          <p className="text-xs text-[#A896A3]">
            Wähle eigene oder gespeicherte Rezepte — wir berechnen den minimalen Einkauf und schlagen konkrete Tausche vor, damit keine frischen Produkte übrig bleiben (100 % regelbasiert, ohne KI).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenNewCustomRecipe && (
            <button
              type="button"
              onClick={onOpenNewCustomRecipe}
              className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#DE6B9C]/60 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#DE6B9C]" />
              Eigenes Rezept
            </button>
          )}
          {onOpenUrlImport && (
            <button
              type="button"
              onClick={onOpenUrlImport}
              className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#DE6B9C]/60 text-xs font-medium text-[#F5EFF3] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5 text-[#DE6B9C]" />
              Link importieren
            </button>
          )}
        </div>
      </div>

      {/* Selected recipes + recipe picker */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 space-y-3">
          <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#F5EFF3]">
                1. Deine Rezepte ({selectedRecipes.length})
              </h3>
              {selectedRecipes.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelections([]);
                    setSwaps({});
                    setAddedKeys({});
                  }}
                  className="text-[11px] text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
                >
                  Auswahl leeren
                </button>
              )}
            </div>

            {selectedRecipes.length === 0 ? (
              <p className="text-xs text-[#A896A3] py-3 border border-dashed border-[#F5EFF3]/12 rounded-lg text-center px-3">
                Wähle unten mindestens 1–2 Rezepte aus, um Überschneidungen und Tauschvorschläge zu sehen.
              </p>
            ) : (
              <ul className="space-y-2">
                {selectedRecipes.map(({ recipe, servings }) => (
                  <li
                    key={recipe.id}
                    className="rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#F5EFF3] truncate">{recipe.title}</p>
                      <p className="text-[11px] text-[#A896A3] tabular-nums">
                        {recipe.ingredients.length} Zutaten{recipe.isCustom ? ' · Eigenes Rezept' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateServings(recipe.id, -1)}
                        aria-label={`Weniger Portionen für ${recipe.title}`}
                        className="w-7 h-7 rounded bg-[#1D1620] border border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="text-xs font-medium text-[#F5EFF3] w-8 text-center tabular-nums">
                        {servings}P
                      </span>
                      <button
                        type="button"
                        onClick={() => updateServings(recipe.id, 1)}
                        aria-label={`Mehr Portionen für ${recipe.title}`}
                        className="w-7 h-7 rounded bg-[#1D1620] border border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeRecipe(recipe.id)}
                        aria-label={`„${recipe.title}“ entfernen`}
                        className="w-7 h-7 ml-1 rounded text-[#A896A3] hover:text-[#F27D8A] inline-flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div className="pt-2 border-t border-[#F5EFF3]/[0.08] space-y-2">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-[#A896A3] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Rezept oder Zutat suchen …"
                    aria-label="Rezept oder Zutat suchen"
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 pl-8 pr-3 text-xs text-[#F5EFF3] placeholder:text-[#A896A3]"
                  />
                </div>
              </div>
              <div className="flex items-center gap-1.5" role="group" aria-label="Rezeptquelle filtern">
                {(
                  [
                    { id: 'all', label: `Alle (${allRecipes.length})` },
                    { id: 'custom', label: `Eigene (${customRecipes.length})` },
                    { id: 'catalog', label: `Katalog (${catalogRecipes.length})` },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSourceFilter(opt.id)}
                    className={`h-7 px-2.5 rounded-md border text-[11px] font-medium cursor-pointer ${
                      sourceFilter === opt.id
                        ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                        : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <ul className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                {filteredPool.slice(0, 24).map((recipe) => (
                  <li key={recipe.id}>
                    <button
                      type="button"
                      onClick={() => addRecipe(recipe)}
                      className="w-full text-left rounded-lg bg-[#241B28]/70 hover:bg-[#241B28] border border-[#F5EFF3]/[0.08] hover:border-[#DE6B9C]/50 px-3 py-2 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#F5EFF3] truncate">{recipe.title}</p>
                        <p className="text-[11px] text-[#A896A3] truncate">
                          {recipe.prepTime} · {recipe.ingredients.length} Zutaten
                          {recipe.isCustom ? ' · Eigenes' : ''}
                        </p>
                      </div>
                      <Plus className="w-4 h-4 text-[#DE6B9C] shrink-0" />
                    </button>
                  </li>
                ))}
                {filteredPool.length === 0 && (
                  <li className="text-xs text-[#A896A3] py-4 text-center">
                    Keine passenden Rezepte gefunden.
                  </li>
                )}
              </ul>
            </div>
          </div>
        </div>

        {/* Optimization reasoning + consolidated list */}
        <div className="lg:col-span-7 space-y-4">
          {/* Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3">
              <p className="text-[11px] text-[#A896A3]">Dringende Vorräte</p>
              <p className="text-base font-semibold text-[#F5EFF3] tabular-nums mt-0.5">
                {analysis.coveredUrgentCount}/{analysis.totalUrgentCount} verplant
              </p>
            </div>
            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3">
              <p className="text-[11px] text-[#A896A3]">Aus Vorrat genutzt</p>
              <p className="text-base font-semibold text-[#6EC494] tabular-nums mt-0.5">
                {selectedRecipes.length > 0 ? `${analysis.reuseRatePct} %` : '—'}
              </p>
            </div>
            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3">
              <p className="text-[11px] text-[#A896A3]">Geteilte Frischware</p>
              <p className="text-base font-semibold text-[#6EC494] tabular-nums mt-0.5">
                {analysis.sharedPerishableCount}
              </p>
            </div>
            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-3">
              <p className="text-[11px] text-[#A896A3]">Nur 1× genutzt</p>
              <p
                className={`text-base font-semibold tabular-nums mt-0.5 ${
                  analysis.singleUsePerishableCount > 0 ? 'text-[#E4B45C]' : 'text-[#6EC494]'
                }`}
              >
                {analysis.singleUsePerishableCount}
              </p>
            </div>
          </div>

          {/* Pantry perishables tracker */}
          {analysis.pantryPerishables.length > 0 && (
            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-2.5">
              <h3 className="text-sm font-semibold text-[#F5EFF3]">
                Frische &amp; offene Vorräte ({analysis.pantryPerishables.length})
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {analysis.pantryPerishables.map((p) => (
                  <span
                    key={p.item.id}
                    title={
                      p.covered
                        ? `Genutzt in: ${p.coveredByRecipes.join(', ')}`
                        : `Noch nicht verplant (${p.categoryLabel})`
                    }
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
                      p.covered
                        ? 'bg-[#6EC494]/15 border-[#6EC494]/40 text-[#6EC494]'
                        : p.urgency === 'critical' || p.urgency === 'open'
                          ? 'bg-[#E4B45C]/15 border-[#E4B45C]/45 text-[#E4B45C]'
                          : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB]'
                    }`}
                  >
                    {p.covered ? (
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                    )}
                    {p.item.name}
                    {p.urgency === 'open' && !p.covered && <span className="opacity-80">· offen</span>}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Active swaps chips */}
          {activeSwapEntries.length > 0 && (
            <div className="rounded-xl bg-[#6EC494]/10 border border-[#6EC494]/30 p-3 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-medium text-[#6EC494]">Aktive Anpassungen:</span>
              {activeSwapEntries.map((entry) => (
                <button
                  key={entry.key}
                  type="button"
                  onClick={() => undoSwap(entry.key)}
                  className="inline-flex items-center gap-1 rounded-md bg-[#1D1620] border border-[#6EC494]/40 px-2 py-1 text-[11px] text-[#F5EFF3] hover:border-[#E4B45C] cursor-pointer"
                  title="Tausch rückgängig machen"
                >
                  <span>
                    {entry.origKey} → {entry.replacement}
                  </span>
                  <RotateCcw className="w-3 h-3 text-[#CFC1CB]" />
                </button>
              ))}
            </div>
          )}

          {/* Optimization suggestions */}
          {(analysis.swapSuggestions.length > 0 || analysis.recipeSuggestions.length > 0) && (
            <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3">
              <h3 className="text-sm font-semibold text-[#F5EFF3]">
                2. Tausch- &amp; Reste-Vorschläge ({analysis.swapSuggestions.length + analysis.recipeSuggestions.length})
              </h3>
              <ul className="space-y-2.5">
                {analysis.swapSuggestions.map((sug) => (
                  <li
                    key={sug.id}
                    className="rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 p-3 flex flex-wrap sm:flex-nowrap items-start justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[#F5EFF3]">
                        <ArrowRightLeft className="w-3.5 h-3.5 text-[#DE6B9C] shrink-0" />
                        <span>{sug.originalIngredient}</span>
                        <ArrowRight className="w-3 h-3 text-[#A896A3]" />
                        <span className="text-[#6EC494]">{sug.replacementIngredient}</span>
                        <span className="text-[11px] font-normal text-[#A896A3]">in „{sug.recipeTitle}“</span>
                      </div>
                      <p className="text-xs text-[#CFC1CB] leading-relaxed">{sug.reason}</p>
                      <span className="inline-block text-[11px] font-medium text-[#6EC494]">
                        {sug.impactLabel}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => applySwap(sug.swapKey, sug.replacementIngredient, sug.originalIngredient)}
                      className="h-8 px-3 rounded-lg bg-[#6D214F] hover:bg-[#82285E] text-xs font-medium text-[#F5EFF3] shrink-0 cursor-pointer"
                    >
                      {sug.kind === 'use_pantry_swap' ? 'Tauschen' : 'Zusammenlegen'}
                    </button>
                  </li>
                ))}

                {analysis.recipeSuggestions.map((rs) => (
                  <li
                    key={rs.id}
                    className="rounded-lg bg-[#241B28] border border-[#E4B45C]/30 p-3 flex flex-wrap sm:flex-nowrap items-start justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs font-semibold text-[#F5EFF3]">
                        {rs.kind === 'exchange_recipe' && rs.replaceRecipeTitle
                          ? `„${rs.replaceRecipeTitle}“ tauschen gegen „${rs.suggestedRecipe.title}“`
                          : `Dazu nehmen: „${rs.suggestedRecipe.title}“`}
                      </p>
                      <p className="text-xs text-[#CFC1CB] leading-relaxed">{rs.reason}</p>
                      <p className="text-[11px] text-[#A896A3]">
                        {rs.suggestedRecipe.prepTime} · {rs.missingCount} fehlende{' '}
                        {rs.missingCount === 1 ? 'Zutat' : 'Zutaten'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleExchangeRecipe(rs.replaceRecipeId, rs.suggestedRecipe)}
                      className="h-8 px-3 rounded-lg bg-[#E4B45C]/20 border border-[#E4B45C]/50 hover:bg-[#E4B45C]/30 text-xs font-medium text-[#E4B45C] shrink-0 cursor-pointer"
                    >
                      {rs.kind === 'exchange_recipe' ? 'Rezept tauschen' : 'Hinzufügen'}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Consolidated shopping list */}
          <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#F5EFF3]">
                3. Einkaufsliste ({analysis.toBuyLines.length} kaufen · {analysis.reusedFromStockLines.length} im Vorrat)
              </h3>
              {onAddToShopping && analysis.toBuyLines.length > 0 && (
                <button
                  type="button"
                  onClick={handlePushAll}
                  className="h-9 px-3 rounded-lg bg-[#DE6B9C] hover:bg-[#E77FAA] text-xs font-semibold text-[#1A131D] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  {pendingBuyCount > 0
                    ? `Alle ${pendingBuyCount} auf Einkaufsliste`
                    : 'Alle auf Liste'}
                </button>
              )}
            </div>

            {selectedRecipes.length === 0 ? (
              <p className="text-xs text-[#A896A3]">
                Sobald du Rezepte auswählst, erscheint hier die zusammengefasste Einkaufsliste.
              </p>
            ) : analysis.toBuyLines.length === 0 ? (
              <p className="text-xs text-[#6EC494] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Alles Nötige ist bereits im Vorrat vorhanden — 0 € Einkauf!
              </p>
            ) : (
              <ul className="divide-y divide-[#F5EFF3]/[0.06]">
                {analysis.toBuyLines.map((line) => {
                  const isAdded = Boolean(addedKeys[line.key]);
                  return (
                    <li key={line.key} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-medium text-[#F5EFF3]">{line.name}</span>
                          {(line.remainingToBuyLabel || line.aggregatedAmountLabel || line.displayAmounts.length > 0) && (
                            <span className="text-[11px] text-[#CFC1CB] tabular-nums">
                              ({line.remainingToBuyLabel ?? line.aggregatedAmountLabel ?? line.displayAmounts.join(' + ')})
                            </span>
                          )}
                          {line.packSizeHint && (
                            <span className="text-[10px] font-medium text-[#90C2F0] bg-[#90C2F0]/12 border border-[#90C2F0]/30 rounded px-1.5 py-0.5">
                              {line.packSizeHint}
                            </span>
                          )}
                          {line.usedInRecipes.length >= 2 && (
                            <span className="text-[10px] font-medium text-[#6EC494] bg-[#6EC494]/12 border border-[#6EC494]/30 rounded px-1.5 py-0.5">
                              für {line.usedInRecipes.length} Rezepte
                            </span>
                          )}
                          {line.singleUseRisk && (
                            <span className="text-[10px] font-medium text-[#E4B45C] bg-[#E4B45C]/12 border border-[#E4B45C]/30 rounded px-1.5 py-0.5">
                              Nur 1× genutzt · {line.perishableLabel}
                            </span>
                          )}
                        </div>
                        {line.partialStockNote && (
                          <p className="text-[11px] text-[#6EC494] tabular-nums">{line.partialStockNote}</p>
                        )}
                        <p className="text-[11px] text-[#A896A3] truncate">
                          {line.usedInRecipes.map((u) => u.recipeTitle).join(' · ')}
                          {line.bestOffer
                            ? ` · ${line.bestOffer.store}: ${formatEur(line.bestOffer.price)}`
                            : ''}
                        </p>
                      </div>
                      {onAddToShopping && (
                        <button
                          type="button"
                          onClick={() => handlePushLine(line)}
                          aria-label={isAdded ? `${line.name} bereits auf Liste` : `${line.name} auf Einkaufsliste`}
                          className={`h-8 px-2.5 rounded-lg border text-xs font-medium shrink-0 inline-flex items-center gap-1 cursor-pointer ${
                            isAdded
                              ? 'bg-[#6EC494]/15 border-[#6EC494]/40 text-[#6EC494]'
                              : 'bg-[#241B28] border-[#F5EFF3]/12 hover:border-[#DE6B9C]/60 text-[#F5EFF3]'
                          }`}
                        >
                          {isAdded ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                          {isAdded ? 'Drauf' : 'Liste'}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {analysis.reusedFromStockLines.length > 0 && (
              <div className="pt-2 border-t border-[#F5EFF3]/[0.08]">
                <button
                  type="button"
                  onClick={() => setShowInStock((v) => !v)}
                  aria-expanded={showInStock}
                  className="text-xs text-[#6EC494] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showInStock ? 'rotate-180' : ''}`} />
                  {analysis.reusedFromStockLines.length} Zutaten schon im Vorrat (nicht kaufen)
                </button>
                {showInStock && (
                  <ul className="mt-2 space-y-1">
                    {analysis.reusedFromStockLines.map((line) => (
                      <li key={line.key} className="text-xs text-[#A896A3] flex items-center justify-between gap-2">
                        <span className="truncate">
                          <span className="text-[#CFC1CB]">{line.name}</span> ← {line.matchedInventoryName}
                        </span>
                        <span className="text-[11px] shrink-0">
                          {line.usedInRecipes.map((u) => u.recipeTitle).join(', ')}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
