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
    <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[#F5EFF3]/10">
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="flex flex-wrap items-center gap-1 overflow-x-auto scrollbar-none"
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
              className={`h-9 px-3 -mb-px border-b-2 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                isSelected
                  ? 'border-[#DE6B9C] text-[#F5EFF3]'
                  : 'border-transparent text-[#CFC1CB] hover:text-[#F5EFF3] hover:border-[#F5EFF3]/20'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
              {item.badge !== undefined && item.badge !== '' && item.badge !== 0 && (
                <span
                  className={`text-[11px] font-normal ${
                    isSelected ? 'text-[#DE6B9C]' : 'text-[#A896A3]'
                  }`}
                >
                  ({item.badge})
                </span>
              )}
            </button>
          );
        })}
      </div>
      {rightSlot && <div className="flex flex-wrap items-center gap-2 pb-2">{rightSlot}</div>}
    </div>
  );
}
