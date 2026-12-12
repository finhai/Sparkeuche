import React from 'react';
import { BookmarkPlus, Clock, X } from 'lucide-react';
import type { PreferenceSuggestion } from '../lib/types';

interface PreferenceSuggestionCardProps {
  suggestion: PreferenceSuggestion;
  onRespond: (id: string, action: 'accept' | 'snooze' | 'dismiss') => void;
  compact?: boolean;
}

export const PreferenceSuggestionCard: React.FC<PreferenceSuggestionCardProps> = ({
  suggestion,
  onRespond,
  compact = false,
}) => {
  return (
    <div
      className={`rounded-2xl border border-[#8e6d57]/30 bg-[#231921]/85 ${
        compact ? 'px-3.5 py-2.5' : 'px-4 py-3'
      } flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between`}
    >
      <div className="min-w-0">
        <p className="text-[11px] font-medium uppercase tracking-wider text-[#d4a373]">
          Vorliebe merken?
        </p>
        <p className="text-sm font-medium text-[#f5efe6] leading-snug">{suggestion.title}</p>
        {suggestion.reason && (
          <p className="text-xs text-[#b8a99a] mt-0.5">{suggestion.reason}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => onRespond(suggestion.id, 'accept')}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#d4a373] px-3 py-1.5 text-xs font-semibold text-[#1a1218] hover:bg-[#e0b589] transition-colors cursor-pointer"
        >
          <BookmarkPlus className="h-3.5 w-3.5" />
          Speichern
        </button>
        <button
          type="button"
          onClick={() => onRespond(suggestion.id, 'snooze')}
          className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-[#dfd3c3] hover:bg-white/10 transition-colors cursor-pointer"
        >
          <Clock className="h-3 w-3" />
          Später
        </button>
        <button
          type="button"
          onClick={() => onRespond(suggestion.id, 'dismiss')}
          title="Nicht mehr fragen"
          aria-label="Nicht mehr fragen"
          className="inline-flex items-center justify-center rounded-xl border border-white/10 p-1.5 text-[#a8998c] hover:text-[#f5efe6] hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
