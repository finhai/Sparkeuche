import { useEffect, useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { DISPLAY_FIELD_LABELS, DISPLAY_PRESETS } from '../lib/catalogs';
import type { DisplayDensity, DisplayPreferences } from '../lib/types';

export type DisplaySectionKey = Exclude<keyof DisplayPreferences, 'density'>;

interface DisplayOptionsMenuProps<S extends DisplaySectionKey> {
  section: S;
  display: DisplayPreferences;
  onChangeDisplay: (next: DisplayPreferences) => void;
  label?: string;
}

const PRESET_LABELS: Array<{ key: DisplayDensity; label: string }> = [
  { key: 'minimal', label: 'Minimal' },
  { key: 'standard', label: 'Standard' },
  { key: 'detailed', label: 'Alle' },
];

/**
 * Aufklappbares Anzeige-Menü pro Bereich: Nutzer entscheidet selbst,
 * welche Metadaten eingeblendet oder ausgeblendet bleiben.
 */
export function DisplayOptionsMenu<S extends DisplaySectionKey>({
  section,
  display,
  onChangeDisplay,
  label = 'Anzeige',
}: DisplayOptionsMenuProps<S>) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const fields = DISPLAY_FIELD_LABELS[section];
  const sectionValues = display[section];

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function applySectionPreset(density: DisplayDensity) {
    onChangeDisplay({
      ...display,
      density,
      [section]: { ...DISPLAY_PRESETS[density][section] },
    });
  }

  function toggleField(key: keyof DisplayPreferences[S]) {
    onChangeDisplay({
      ...display,
      [section]: {
        ...sectionValues,
        [key]: !sectionValues[key],
      },
    });
  }

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium transition-colors ${
          open
            ? 'bg-[#6D214F]/40 border-[#C94B82] text-[#F5EFF3]'
            : 'bg-[#1D1620] border-[#F5EFF3]/10 hover:border-[#C94B82]/50 text-[#CFC1CB] hover:text-[#F5EFF3]'
        }`}
      >
        <SlidersHorizontal className="w-3.5 h-3.5 text-[#DE6B9C]" />
        <span>{label}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Sichtbare Informationen wählen"
          className="absolute right-0 mt-2 w-64 rounded-xl bg-[#1A131E] border border-[#F5EFF3]/15 shadow-2xl shadow-black/60 p-3.5 z-40 space-y-3"
        >
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-[#A896A3]">Informationsdichte</p>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#120F14] p-0.5 border border-[#F5EFF3]/10">
              {PRESET_LABELS.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => applySectionPreset(preset.key)}
                  className={`h-7 rounded-md text-[11px] font-medium transition-colors ${
                    display.density === preset.key
                      ? 'bg-[#6D214F] text-[#F5EFF3]'
                      : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 pt-2 border-t border-[#F5EFF3]/10">
            <p className="text-[11px] font-medium text-[#A896A3]">Sichtbare Felder</p>
            <div className="space-y-1 max-h-60 overflow-y-auto pr-1">
              {fields.map((field) => (
                <label
                  key={String(field.key)}
                  className="flex items-center gap-2 py-1 text-xs text-[#F5EFF3] cursor-pointer hover:text-[#DE6B9C]"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(sectionValues[field.key])}
                    onChange={() => toggleField(field.key)}
                    className="accent-[#C94B82]"
                  />
                  <span>{field.label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
