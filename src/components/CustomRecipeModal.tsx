import React, { useEffect, useState } from 'react';
import { Link2, Loader2, Sparkles, X } from 'lucide-react';
import {
  buildCustomRecipeDraft,
  draftToRecipeCard,
  validateCustomRecipeDraft,
  type CustomRecipeDraft,
} from '../lib/customRecipes';
import { SPICE_LEVEL_OPTIONS } from '../lib/catalogs';
import type { RecipeCard, RecipeImportResponse, SpiceLevel } from '../lib/types';

interface CustomRecipeModalProps {
  open: boolean;
  initialRecipe?: RecipeCard | null;
  focusUrlImport?: boolean;
  onClose: () => void;
  onSave: (recipe: RecipeCard, isEdit: boolean) => Promise<void> | void;
  onImportUrl?: (url: string) => Promise<RecipeImportResponse>;
}

export const CustomRecipeModal: React.FC<CustomRecipeModalProps> = ({
  open,
  initialRecipe,
  focusUrlImport = false,
  onClose,
  onSave,
  onImportUrl,
}) => {
  const isEdit = Boolean(initialRecipe?.id && initialRecipe.isCustom);
  const [draft, setDraft] = useState<CustomRecipeDraft>(() => buildCustomRecipeDraft(initialRecipe));
  const [importUrl, setImportUrl] = useState('');
  const [importing, setImporting] = useState(false);
  const [importNote, setImportNote] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(buildCustomRecipeDraft(initialRecipe));
    setImportUrl(initialRecipe?.sourceUrl ?? '');
    setImportNote(null);
    setFormError(null);
  }, [open, initialRecipe]);

  useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !saving && !importing) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, saving, importing]);

  if (!open) return null;

  const handleImport = async () => {
    const clean = importUrl.trim();
    if (!clean) {
      setImportNote({ kind: 'err', text: 'Bitte zuerst einen Rezept-Link einfügen.' });
      return;
    }
    if (!onImportUrl) {
      setImportNote({
        kind: 'warn',
        text: 'Der automatische Link-Import benötigt den laufenden SparKüche-Server. Du kannst Zutaten und Schritte aber direkt unten eintragen.',
      });
      setDraft((prev) => ({ ...prev, sourceUrl: clean, isDirectSource: true }));
      return;
    }
    setImporting(true);
    setImportNote(null);
    setFormError(null);
    try {
      const res = await onImportUrl(clean);
      const next = buildCustomRecipeDraft({
        ...res.recipe,
        id: isEdit ? initialRecipe?.id : undefined,
      });
      setDraft(next);
      if (res.warning) {
        setImportNote({ kind: 'warn', text: res.warning });
      } else {
        setImportNote({
          kind: 'ok',
          text:
            res.importMethod === 'jsonld'
              ? 'Rezept sauber über Schema.org importiert — kurz prüfen und speichern.'
              : 'Rezept mit lokaler KI formatiert — bitte kurz prüfen und speichern.',
        });
      }
    } catch (err) {
      setImportNote({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Link konnte nicht analysiert werden.',
      });
    } finally {
      setImporting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateCustomRecipeDraft(draft);
    if (err) {
      setFormError(err);
      return;
    }
    setFormError(null);
    setSaving(true);
    try {
      const card = draftToRecipeCard(draft, isEdit ? initialRecipe?.id : undefined);
      await onSave(card, isEdit);
      onClose();
    } catch (saveErr) {
      setFormError(saveErr instanceof Error ? saveErr.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="custom-recipe-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving && !importing) onClose();
      }}
    >
      <div className="w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[#1A131D] border border-[#F5EFF3]/12 shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-4 bg-[#1A131D]/95 backdrop-blur border-b border-[#F5EFF3]/10">
          <div>
            <h2 id="custom-recipe-modal-title" className="font-serif text-xl font-medium text-[#F5EFF3]">
              {isEdit ? 'Rezept bearbeiten' : 'Eigenes Rezept speichern'}
            </h2>
            <p className="text-xs text-[#A896A3] mt-0.5">
              Manuell anlegen oder direkt aus einem Rezept-Link importieren und formatieren.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Dialog schließen"
            className="p-2 rounded-lg text-[#CFC1CB] hover:bg-[#2A2030] hover:text-[#F5EFF3] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* URL Import Bar */}
          <div className="rounded-xl bg-[#241B28] border border-[#DE6B9C]/25 p-3.5 space-y-2.5">
            <label htmlFor="recipe-import-url" className="flex items-center gap-1.5 text-xs font-medium text-[#F5EFF3]">
              <Link2 className="w-3.5 h-3.5 text-[#DE6B9C]" />
              Rezept aus Link importieren (Chefkoch, REWE, Edeka, Eatsmarter, Blogs …)
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="recipe-import-url"
                type="url"
                autoFocus={focusUrlImport}
                value={importUrl}
                onChange={(e) => setImportUrl(e.target.value)}
                placeholder="https://www.chefkoch.de/rezepte/..."
                className="flex-1 h-10 rounded-lg bg-[#1A131D] border border-[#F5EFF3]/15 px-3 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
              />
              <button
                type="button"
                onClick={handleImport}
                disabled={importing}
                className="h-10 px-4 rounded-lg bg-[#7A2E52] hover:bg-[#913661] disabled:opacity-60 text-sm font-medium text-[#F5EFF3] inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
              >
                {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {importing ? 'Analysiere …' : 'Analysieren & füllen'}
              </button>
            </div>
            {importNote && (
              <p
                role="status"
                className={`text-xs ${
                  importNote.kind === 'ok'
                    ? 'text-[#6EC494]'
                    : importNote.kind === 'warn'
                      ? 'text-[#F0B45A]'
                      : 'text-[#F27D8A]'
                }`}
              >
                {importNote.text}
              </p>
            )}
          </div>

          {formError && (
            <p role="alert" className="rounded-lg bg-[#3A1D28] border border-[#F27D8A]/35 px-3 py-2 text-xs text-[#FFD4DA]">
              {formError}
            </p>
          )}

          {/* Core metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="custom-recipe-title" className="block text-xs font-medium text-[#CFC1CB] mb-1">
                Titel *
              </label>
              <input
                id="custom-recipe-title"
                type="text"
                autoFocus={!focusUrlImport}
                value={draft.title}
                onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
                placeholder="z. B. Omas Linseneintopf"
                className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 px-3 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
              />
            </div>

            <div>
              <label htmlFor="custom-recipe-servings" className="block text-xs font-medium text-[#CFC1CB] mb-1">
                Portionen
              </label>
              <input
                id="custom-recipe-servings"
                type="number"
                min={1}
                max={32}
                value={draft.servings}
                onChange={(e) => setDraft((prev) => ({ ...prev, servings: Number(e.target.value) || 1 }))}
                className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 px-3 text-sm text-[#F5EFF3]"
              />
            </div>

            <div>
              <label htmlFor="custom-recipe-minutes" className="block text-xs font-medium text-[#CFC1CB] mb-1">
                Zubereitungszeit (Min.)
              </label>
              <input
                id="custom-recipe-minutes"
                type="number"
                min={1}
                max={1440}
                value={draft.prepMinutes}
                onChange={(e) => setDraft((prev) => ({ ...prev, prepMinutes: Number(e.target.value) || 25 }))}
                className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 px-3 text-sm text-[#F5EFF3]"
              />
            </div>

            <div>
              <label htmlFor="custom-recipe-cuisine" className="block text-xs font-medium text-[#CFC1CB] mb-1">
                Küche / Stil
              </label>
              <input
                id="custom-recipe-cuisine"
                type="text"
                value={draft.cuisine}
                onChange={(e) => setDraft((prev) => ({ ...prev, cuisine: e.target.value }))}
                placeholder="z. B. Hausmannskost, Italienisch"
                className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 px-3 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="custom-recipe-diff" className="block text-xs font-medium text-[#CFC1CB] mb-1">
                  Aufwand
                </label>
                <select
                  id="custom-recipe-diff"
                  value={draft.difficulty}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      difficulty: e.target.value as CustomRecipeDraft['difficulty'],
                    }))
                  }
                  className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 px-2.5 text-sm text-[#F5EFF3]"
                >
                  <option value="einfach">Einfach</option>
                  <option value="mittel">Mittel</option>
                  <option value="anspruchsvoll">Aufwendig</option>
                </select>
              </div>
              <div>
                <label htmlFor="custom-recipe-spice" className="block text-xs font-medium text-[#CFC1CB] mb-1">
                  Schärfe
                </label>
                <select
                  id="custom-recipe-spice"
                  value={draft.spiceLevel}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, spiceLevel: e.target.value as SpiceLevel }))
                  }
                  className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 px-2.5 text-sm text-[#F5EFF3]"
                >
                  {SPICE_LEVEL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="custom-recipe-ingredients" className="block text-xs font-medium text-[#CFC1CB] mb-1">
              Zutaten <span className="text-[#A896A3] font-normal">(eine Zutat pro Zeile, z. B. „200 g Spaghetti“)</span>
            </label>
            <textarea
              id="custom-recipe-ingredients"
              rows={6}
              value={draft.ingredientsText}
              onChange={(e) => setDraft((prev) => ({ ...prev, ingredientsText: e.target.value }))}
              placeholder={'200 g Spaghetti\n2 EL Olivenöl\n2 Zehen Knoblauch\nSalz & Pfeffer'}
              className="w-full rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 px-3 py-2 text-sm text-[#F5EFF3] placeholder:text-[#A896A3] font-mono leading-relaxed"
            />
          </div>

          <div>
            <label htmlFor="custom-recipe-steps" className="block text-xs font-medium text-[#CFC1CB] mb-1">
              Zubereitungsschritte <span className="text-[#A896A3] font-normal">(ein Schritt pro Zeile)</span>
            </label>
            <textarea
              id="custom-recipe-steps"
              rows={6}
              value={draft.stepsText}
              onChange={(e) => setDraft((prev) => ({ ...prev, stepsText: e.target.value }))}
              placeholder={'Nudeln in Salzwasser al dente kochen.\nKnoblauch in Olivenöl anschwitzen.\nAlles vermengen und abschmecken.'}
              className="w-full rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 px-3 py-2 text-sm text-[#F5EFF3] placeholder:text-[#A896A3] leading-relaxed"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="custom-recipe-summary" className="block text-xs font-medium text-[#CFC1CB] mb-1">
                Kurzbeschreibung / Notiz
              </label>
              <input
                id="custom-recipe-summary"
                type="text"
                value={draft.summary}
                onChange={(e) => setDraft((prev) => ({ ...prev, summary: e.target.value }))}
                placeholder="z. B. Perfekt zum Vorkochen"
                className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 px-3 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
              />
            </div>
            <div>
              <label htmlFor="custom-recipe-tags" className="block text-xs font-medium text-[#CFC1CB] mb-1">
                Tags <span className="text-[#A896A3] font-normal">(kommagetrennt)</span>
              </label>
              <input
                id="custom-recipe-tags"
                type="text"
                value={draft.tagsText}
                onChange={(e) => setDraft((prev) => ({ ...prev, tagsText: e.target.value }))}
                placeholder="z. B. schnell, vegetarisch, Mealprep"
                className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 px-3 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="custom-recipe-source-url" className="block text-xs font-medium text-[#CFC1CB] mb-1">
                Quell-Link <span className="text-[#A896A3] font-normal">(optional)</span>
              </label>
              <input
                id="custom-recipe-source-url"
                type="url"
                value={draft.sourceUrl}
                onChange={(e) => setDraft((prev) => ({ ...prev, sourceUrl: e.target.value }))}
                placeholder="https://..."
                className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 px-3 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#F5EFF3]/10">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="h-10 px-4 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 text-sm text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 rounded-lg bg-[#DE6B9C] hover:bg-[#E77FAA] disabled:opacity-60 text-sm font-medium text-[#1A131D] inline-flex items-center gap-2 cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {isEdit ? 'Änderungen speichern' : 'Rezept speichern'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
