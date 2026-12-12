import React, { useMemo, useState } from 'react';
import { CalendarPlus, CheckCircle2, ExternalLink, RotateCcw, Send, Utensils } from 'lucide-react';
import { answerCookingQuestion, formatEur, rankRescueRecipes } from '../lib/domain';
import { RECIPE_CATALOG, REFERENCE_TODAY_ISO } from '../lib/seedData';
import type { CookedRecipeLog, ExcludedRule, InventoryItem, PlannedRecipe, RecipeCard } from '../lib/types';

interface CookingTabProps {
  inventory: InventoryItem[];
  diet: string;
  hasScale: boolean;
  excludedRules: ExcludedRule[];
  plannedRecipes: PlannedRecipe[];
  cookedRecipes: CookedRecipeLog[];
  activeCookRecipeId: string | null;
  checkedSteps: Record<string, boolean>;
  onPlanRecipe: (recipe: RecipeCard) => void;
  onRemovePlanned: (id: string) => void;
  onSelectActiveCook: (id: string | null) => void;
  onToggleStep: (key: string) => void;
  onMarkCooked: (planned: PlannedRecipe) => void;
  onRunRescueNotice: () => void;
  onGenerateRescueLive?: (wish: string) => Promise<{ recipes: RecipeCard[]; twoMealCombo: string[]; comboExplanation: string }>;
  onAskFollowupLive?: (recipe: RecipeCard, question: string) => Promise<string>;
}

export const CookingTab: React.FC<CookingTabProps> = ({
  inventory,
  diet,
  hasScale,
  excludedRules,
  plannedRecipes,
  cookedRecipes,
  activeCookRecipeId,
  checkedSteps,
  onPlanRecipe,
  onRemovePlanned,
  onSelectActiveCook,
  onToggleStep,
  onMarkCooked,
  onRunRescueNotice,
  onGenerateRescueLive,
  onAskFollowupLive,
}) => {
  const [wish, setWish] = useState('');
  const [appliedWish, setAppliedWish] = useState('');
  const [questionByRecipe, setQuestionByRecipe] = useState<Record<string, string>>({});
  const [answerByRecipe, setAnswerByRecipe] = useState<Record<string, string>>({});
  const [statusMsg, setStatusMsg] = useState('');
  const [rescueLoading, setRescueLoading] = useState(false);
  const [liveRecipes, setLiveRecipes] = useState<RecipeCard[] | null>(null);
  const [liveCombo, setLiveCombo] = useState<{ titles: string[]; note: string } | null>(null);

  const ranked = useMemo(() => {
    if (liveRecipes && liveRecipes.length > 0) {
      return liveRecipes.map((recipe) => ({ recipe, urgentHits: recipe.usedIngredients.slice(0, 3) }));
    }
    return rankRescueRecipes(RECIPE_CATALOG, inventory, diet, excludedRules, appliedWish, REFERENCE_TODAY_ISO);
  }, [liveRecipes, inventory, diet, excludedRules, appliedWish]);

  const activePlanned =
    plannedRecipes.find((p) => p.id === activeCookRecipeId) ?? plannedRecipes[0] ?? null;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
            Kochen &amp; Historie
          </h1>
          <p className="mt-1 text-sm text-[#CFC1CB]">
            Reste-Retter priorisiert kritische Vorräte · Mengenangaben in{' '}
            <span className="text-[#F5EFF3] font-medium">
              {hasScale ? 'Gramm (Küchenwaage aktiv)' : 'EL, Tassen & Stück (ohne Waage)'}
            </span>
          </p>
        </div>
      </div>

      {statusMsg && (
        <p role="status" className="text-xs text-[#6EC494]">
          {statusMsg}
        </p>
      )}

      {/* Reste-Retter */}
      <section className="space-y-4" aria-label="Reste-Retter Vorschläge">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setAppliedWish(wish);
            if (onGenerateRescueLive) {
              setRescueLoading(true);
              setStatusMsg('Generiere lokale Reste-Retter-Rezepte über Ollama …');
              try {
                const res = await onGenerateRescueLive(wish);
                setLiveRecipes(res.recipes);
                setLiveCombo(
                  res.twoMealCombo.length >= 2
                    ? { titles: res.twoMealCombo, note: res.comboExplanation }
                    : null
                );
                setStatusMsg(`${res.recipes.length} frische Rezeptvorschläge geladen.`);
              } catch (err) {
                setStatusMsg(err instanceof Error ? err.message : 'Rezeptgenerierung fehlgeschlagen.');
              } finally {
                setRescueLoading(false);
              }
              return;
            }
            onRunRescueNotice();
          }}
          className="flex flex-wrap gap-2.5"
        >
          <label htmlFor="rescue-wish" className="sr-only">
            Optionaler Wunsch für den Reste-Retter
          </label>
          <input
            id="rescue-wish"
            type="text"
            value={wish}
            onChange={(e) => setWish(e.target.value)}
            placeholder="Optionaler Wunsch, z. B. asiatisch, unter 20 Min., One-Pot …"
            className="flex-1 min-w-[240px] h-10 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
          />
          <button
            type="submit"
            disabled={rescueLoading}
            className="h-10 px-4 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-sm font-semibold text-[#F5EFF3]"
          >
            {rescueLoading ? 'Generiere …' : onGenerateRescueLive ? 'Lokal mit KI generieren' : 'Reste-Retter aktualisieren'}
          </button>
        </form>

        {(liveCombo || (!liveRecipes && ranked.length >= 2)) && (
          <p className="text-xs text-[#CFC1CB] border-l-2 border-[#C94B82] pl-3">
            <span className="text-[#F5EFF3] font-medium">2-Gerichte-Kombi:</span>{' '}
            {liveCombo
              ? `${liveCombo.titles.join(' + ')}${liveCombo.note ? ` — ${liveCombo.note}` : ''}`
              : `${ranked[0].recipe.title} + ${ranked[1].recipe.title} — nutzt sowohl Frischkäse/Spinat als auch asiatische Würzsoßen ohne Geschmackskompromiss.`}
          </p>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {ranked.slice(0, 4).map(({ recipe, urgentHits }) => (
            <article
              key={recipe.id}
              className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2.5">
                <div>
                  <h2 className="font-serif text-xl font-medium text-[#F5EFF3] leading-snug">
                    {recipe.title}
                  </h2>
                  <p className="mt-1 text-xs text-[#A896A3] tabular-nums">
                    {recipe.prepTime} · {recipe.servings} Portionen · {recipe.cuisine} · Zusatzkosten{' '}
                    {formatEur(recipe.estimatedExtraCostEur)}
                  </p>
                </div>
                <p className="text-sm text-[#CFC1CB]">{recipe.summary}</p>
                {urgentHits.length > 0 && (
                  <p className="text-xs text-[#E66A6A]">
                    Rettet dringend: {urgentHits.join(', ')}
                  </p>
                )}
                <ul className="text-xs text-[#CFC1CB] space-y-1 pt-1">
                  {recipe.ingredients.map((ing) => (
                    <li key={ing.name} className="flex justify-between gap-2">
                      <span>{ing.name}</span>
                      <span className="text-[#A896A3] tabular-nums">
                        {hasScale ? ing.amount : ing.amountNoScale} ·{' '}
                        <span
                          className={
                            ing.status === 'vorrat'
                              ? 'text-[#6EC494]'
                              : ing.status === 'fehlt'
                                ? 'text-[#E4B45C]'
                                : 'text-[#A896A3]'
                          }
                        >
                          {ing.status.replace('_', ' ')}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-3 pt-3 border-t border-[#F5EFF3]/10">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onPlanRecipe(recipe);
                      setStatusMsg(`„${recipe.title}“ eingeplant.`);
                    }}
                    className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3]"
                  >
                    <CalendarPlus className="w-3.5 h-3.5" />
                    Einplanen
                  </button>
                  {recipe.sourceUrl && (
                    <a
                      href={recipe.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-[#CFC1CB] hover:text-[#DE6B9C]"
                    >
                      {recipe.sourceTitle || 'Quelle'}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const q = (questionByRecipe[recipe.id] ?? '').trim();
                    if (!q) return;
                    if (onAskFollowupLive) {
                      setAnswerByRecipe((prev) => ({ ...prev, [recipe.id]: 'Frage lokales Kochmodell …' }));
                      try {
                        const ans = await onAskFollowupLive(recipe, q);
                        setAnswerByRecipe((prev) => ({ ...prev, [recipe.id]: ans }));
                      } catch (err) {
                        setAnswerByRecipe((prev) => ({
                          ...prev,
                          [recipe.id]: err instanceof Error ? err.message : 'Rückfrage fehlgeschlagen.',
                        }));
                      }
                      return;
                    }
                    setAnswerByRecipe((prev) => ({
                      ...prev,
                      [recipe.id]: answerCookingQuestion(recipe, q, hasScale),
                    }));
                  }}
                  className="flex gap-2"
                >
                  <label htmlFor={`q-${recipe.id}`} className="sr-only">
                    Rückfrage zu {recipe.title}
                  </label>
                  <input
                    id={`q-${recipe.id}`}
                    type="text"
                    value={questionByRecipe[recipe.id] ?? ''}
                    onChange={(e) =>
                      setQuestionByRecipe((prev) => ({ ...prev, [recipe.id]: e.target.value }))
                    }
                    placeholder="Rückfrage (z. B. Ersatz, Haltbarkeit) …"
                    className="flex-1 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/10 px-2.5 text-xs text-[#F5EFF3] placeholder:text-[#A896A3]"
                  />
                  <button
                    type="submit"
                    aria-label={`Rückfrage zu ${recipe.title} senden`}
                    className="w-8 h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3]"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>
                {answerByRecipe[recipe.id] && (
                  <p className="text-xs text-[#F5EFF3] bg-[#161119] border border-[#F5EFF3]/10 rounded-lg p-2.5">
                    {answerByRecipe[recipe.id]}
                  </p>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Active Cooker Mode & Planned / History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 rounded-xl bg-[#1D1620] border border-[#C94B82]/30 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F5EFF3] inline-flex items-center gap-2">
              <Utensils className="w-4 h-4 text-[#DE6B9C]" />
              Aktiver Koch-Modus
            </h2>
            {plannedRecipes.length > 1 && (
              <select
                aria-label="Aktives Rezept wählen"
                value={activePlanned?.id ?? ''}
                onChange={(e) => onSelectActiveCook(e.target.value)}
                className="h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
              >
                {plannedRecipes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.recipe.title}
                  </option>
                ))}
              </select>
            )}
          </div>

          {!activePlanned ? (
            <p className="text-sm text-[#CFC1CB]">
              Noch kein Rezept eingeplant. Klicke oben bei einem Reste-Retter auf „Einplanen“.
            </p>
          ) : (
            <div className="space-y-4">
              <div>
                <h3 className="font-serif text-xl text-[#F5EFF3]">{activePlanned.recipe.title}</h3>
                <p className="text-xs text-[#A896A3] mt-0.5">
                  Geplant für {activePlanned.cookDate} · {activePlanned.recipe.prepTime} ·{' '}
                  {activePlanned.recipe.equipmentNotes}
                </p>
              </div>
              <ol className="space-y-2.5">
                {activePlanned.recipe.steps.map((step, idx) => {
                  const key = `${activePlanned.id}-${idx}`;
                  const done = Boolean(checkedSteps[key]);
                  return (
                    <li key={key}>
                      <label className="flex items-start gap-3 text-sm cursor-pointer">
                        <input
                          type="checkbox"
                          checked={done}
                          onChange={() => onToggleStep(key)}
                          className="mt-1 accent-[#C94B82]"
                        />
                        <span className={done ? 'line-through text-[#A896A3]' : 'text-[#F5EFF3]'}>
                          {idx + 1}. {step}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ol>
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onMarkCooked(activePlanned);
                    setStatusMsg(
                      `„${activePlanned.recipe.title}“ als gekocht gespeichert und Zutaten im Vorrat abgezogen.`
                    );
                  }}
                  className="h-10 px-4 inline-flex items-center gap-1.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-sm font-semibold text-[#F5EFF3]"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Gekocht &amp; aus Vorrat abziehen
                </button>
                <button
                  type="button"
                  onClick={() => onRemovePlanned(activePlanned.id)}
                  className="h-10 px-3.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs text-[#CFC1CB] hover:text-[#E66A6A]"
                >
                  Aus Plan entfernen
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#F5EFF3]">
            Gekochte Historie ({cookedRecipes.length})
          </h2>
          {cookedRecipes.length === 0 ? (
            <p className="text-sm text-[#CFC1CB]">Noch keine gekochten Gerichte protokolliert.</p>
          ) : (
            <ul className="divide-y divide-[#F5EFF3]/[0.07]">
              {cookedRecipes.map((log) => (
                <li key={log.id} className="py-3 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-[#F5EFF3]">{log.recipe.title}</p>
                    <p className="text-xs text-[#A896A3] mt-0.5">
                      {log.cookedAt}
                      {log.deductedItems.length > 0 && ` · abgezogen: ${log.deductedItems.join(', ')}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onPlanRecipe(log.recipe);
                      setStatusMsg(`„${log.recipe.title}“ erneut eingeplant.`);
                    }}
                    className="h-8 px-2.5 shrink-0 inline-flex items-center gap-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs text-[#CFC1CB] hover:text-[#F5EFF3]"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Nochmal
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
