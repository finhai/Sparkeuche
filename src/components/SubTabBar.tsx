import React from 'react';

export interface SubTabItem<T extends string> {
  key: T;
  label: string;
  badge?: string | number;
  icon?: React.ReactNode;
}

interface SubTabBarProps<T extends string> {
  ariaLabel: string;
  items: Array<SubTabItem<T>>;
  active: T;
  onChange: (key: T) => void;
  rightSlot?: React.ReactNode;
}

export function SubTabBar<T extends string>({
  ariaLabel,
  items,
  active,
  onChange,
  rightSlot,
}: SubTabBarProps<T>) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F5EFF3]/10 pb-2.5">
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="flex flex-wrap items-center gap-1"
      >
        {items.map((item) => {
          const isSelected = active === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => onChange(item.key)}
              className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap tabular-nums ${
                isSelected
                  ? 'bg-[#6D214F] text-[#F5EFF3] border border-[#C94B82]/50'
                  : 'bg-[#1D1620] text-[#CFC1CB] border border-[#F5EFF3]/10 hover:text-[#F5EFF3] hover:border-[#F5EFF3]/20'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
              {item.badge !== undefined && item.badge !== '' && item.badge !== 0 && (
                <span
                  className={`text-[11px] px-1.5 py-0.2 rounded ${
                    isSelected ? 'bg-[#120F14]/45 text-[#F5EFF3]' : 'bg-[#241B28] text-[#A896A3]'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {rightSlot && <div className="flex flex-wrap items-center gap-2">{rightSlot}</div>}
    </div>
  );
}
