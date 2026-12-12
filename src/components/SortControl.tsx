import { ArrowDown, ArrowUp } from 'lucide-react';
import type { SortDirection } from '../lib/types';

export interface SortOption<K extends string> {
  value: K;
  label: string;
}

interface SortControlProps<K extends string> {
  id: string;
  label: string;
  options: Array<SortOption<K>>;
  value: K;
  direction: SortDirection;
  onChangeValue: (next: K) => void;
  onToggleDirection: () => void;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Einheitliche, kompakte Sortierleiste (Metadaten-Feld + Richtung ↑/↓) für alle Listen.
 */
export function SortControl<K extends string>({
  id,
  label,
  options,
  value,
  direction,
  onChangeValue,
  onToggleDirection,
  size = 'sm',
  className = '',
}: SortControlProps<K>) {
  const height = size === 'md' ? 'h-10 text-sm' : 'h-8 text-xs';
  const btnWidth = size === 'md' ? 'w-10 h-10' : 'w-8 h-8';

  return (
    <div className={`inline-flex items-center gap-1 ${className}`}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChangeValue(e.target.value as K)}
        className={`flex-1 min-w-0 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 hover:border-[#C94B82]/40 px-2.5 text-[#F5EFF3] ${height}`}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={onToggleDirection}
        aria-label={`${label}: ${direction === 'asc' ? 'aufsteigend, umkehren' : 'absteigend, umkehren'}`}
        title={direction === 'asc' ? 'Aufsteigend (klicken für absteigend)' : 'Absteigend (klicken für aufsteigend)'}
        className={`${btnWidth} shrink-0 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 hover:border-[#C94B82]/50 inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3]`}
      >
        {direction === 'asc' ? <ArrowUp className="w-3.5 h-3.5" /> : <ArrowDown className="w-3.5 h-3.5" />}
      </button>
    </div>
  );
}
