import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, BookmarkCheck, Calendar, Trash2, X } from 'lucide-react';
import {
  buildPreferredDayOptions,
  formatReservedDayLabel,
  isRecipeReserved,
} from '../lib/reservedRecipes';
import type { RecipeCard, ReservedRecipe } from '../lib/types';

interface ReserveRecipeButtonProps {
  recipe: RecipeCard;
  reservedRecipes: ReservedRecipe[];
  todayIso: string;
  servings?: number;
  onReserve: (recipe: RecipeCard, opts?: { preferredDateIso?: string; servings?: number }) => void;
  onUnreserve: (idOrRecipeId: string) => void;
  compact?: boolean;
  className?: string;
}

export const ReserveRecipeButton: React.FC<ReserveRecipeButtonProps> = ({
  recipe,
  reservedRecipes,
  todayIso,
  servings,
  onReserve,
  onUnreserve,
  compact = false,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const existing = isRecipeReserved(reservedRecipes, recipe);
  const dayOptions = buildPreferredDayOptions(todayIso, 7);

  useEffect(() => {
    if (!open) return;
    const onOutside = (ev: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  const heightCls = compact ? 'min-h-[44px] px-3 text-xs' : 'h-8 px-2.5 text-xs';

  return (
    <div ref={wrapRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`${heightCls} inline-flex items-center gap-1.5 rounded-lg border font-medium transition-colors cursor-pointer whitespace-nowrap ${
          existing
            ? 'bg-[#6D214F]/45 border-[#DE6B9C]/65 text-[#F5EFF3]'
            : 'bg-[#241B28] border-[#F5EFF3]/15 hover:border-[#DE6B9C]/60 text-[#CFC1CB] hover:text-[#F5EFF3]'
        }`}
      >
        {existing ? (
          <>
            <BookmarkCheck className="w-3.5 h-3.5 text-[#DE6B9C] shrink-0" />
            <span>
              Vorgemerkt
              {existing.preferredDateIso
                ? ` · ${formatReservedDayLabel(existing.preferredDateIso, todayIso)}`
                : ''}
            </span>
          </>
        ) : (
          <>
            <Bookmark className="w-3.5 h-3.5 text-[#DE6B9C] shrink-0" />
            <span>Für Plan merken</span>
          </>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Wunschtag für den Wochenplan wählen"
          className="absolute right-0 sm:left-0 sm:right-auto mt-1.5 z-40 w-64 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/20 shadow-2xl p-3 space-y-2 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#DE6B9C]" />
              Für Wochenplan merken
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Schließen"
              className="p-1 text-[#A896A3] hover:text-[#F5EFF3] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[11px] text-[#A896A3] leading-snug">
            Wird beim nächsten Plan-Erstellen zuerst eingeplant; Reste nutzt der Planer automatisch.
          </p>
          <div className="space-y-1 max-h-56 overflow-y-auto pr-0.5">
            <button
              type="button"
              onClick={() => {
                onReserve(recipe, { preferredDateIso: undefined, servings });
                setOpen(false);
              }}
              className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors cursor-pointer ${
                existing && !existing.preferredDateIso
                  ? 'bg-[#6D214F]/50 border-[#DE6B9C] text-[#F5EFF3]'
                  : 'bg-[#241B28] border-[#F5EFF3]/10 hover:border-[#DE6B9C]/50 text-[#F5EFF3]'
              }`}
            >
              Flexibel (Planer soll Tag wählen)
            </button>
            {dayOptions.map((opt) => {
              const selected = existing?.preferredDateIso === opt.dateIso;
              return (
                <button
                  key={opt.dateIso}
                  type="button"
                  onClick={() => {
                    onReserve(recipe, { preferredDateIso: opt.dateIso, servings });
                    setOpen(false);
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#6D214F]/50 border-[#DE6B9C] text-[#F5EFF3]'
                      : 'bg-[#241B28] border-[#F5EFF3]/10 hover:border-[#DE6B9C]/50 text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          {existing && (
            <button
              type="button"
              onClick={() => {
                onUnreserve(existing.id);
                setOpen(false);
              }}
              className="w-full pt-2 border-t border-[#F5EFF3]/10 flex items-center justify-center gap-1.5 text-[11px] text-[#E66A6A] hover:underline cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              Aus Vormerkliste entfernen
            </button>
          )}
        </div>
      )}
    </div>
  );
};
