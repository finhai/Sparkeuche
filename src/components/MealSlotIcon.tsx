import {
  Apple,
  Clock,
  Coffee,
  Flame,
  Moon,
  Sun,
  Sunrise,
  Utensils,
} from 'lucide-react';
import type { MealSlotIconKey } from '../lib/types';

export const MEAL_SLOT_ICON_META: Record<
  MealSlotIconKey,
  {
    label: string;
    bgClass: string;
    textClass: string;
    borderClass: string;
  }
> = {
  sunrise: {
    label: 'Morgen',
    bgClass: 'bg-[#F59E0B]/15',
    textClass: 'text-[#FBBF24]',
    borderClass: 'border-[#F59E0B]/35',
  },
  coffee: {
    label: 'Frühstück',
    bgClass: 'bg-[#C94B82]/15',
    textClass: 'text-[#F092BA]',
    borderClass: 'border-[#C94B82]/35',
  },
  sun: {
    label: 'Mittag',
    bgClass: 'bg-[#E4B45C]/15',
    textClass: 'text-[#E4B45C]',
    borderClass: 'border-[#E4B45C]/35',
  },
  utensils: {
    label: 'Abend',
    bgClass: 'bg-[#6EC494]/15',
    textClass: 'text-[#6EC494]',
    borderClass: 'border-[#6EC494]/35',
  },
  moon: {
    label: 'Spät / Schicht',
    bgClass: 'bg-[#818CF8]/15',
    textClass: 'text-[#A5B4FC]',
    borderClass: 'border-[#818CF8]/35',
  },
  apple: {
    label: 'Snack',
    bgClass: 'bg-[#34D399]/15',
    textClass: 'text-[#6EE7B7]',
    borderClass: 'border-[#34D399]/35',
  },
  flame: {
    label: 'Warm / Schnell',
    bgClass: 'bg-[#FB7185]/15',
    textClass: 'text-[#FDA4AF]',
    borderClass: 'border-[#FB7185]/35',
  },
  clock: {
    label: 'Feste Zeit',
    bgClass: 'bg-[#94A3B8]/15',
    textClass: 'text-[#CBD5E1]',
    borderClass: 'border-[#94A3B8]/35',
  },
};

export function renderSlotLucideIcon(iconKey: MealSlotIconKey, className = 'h-3.5 w-3.5') {
  switch (iconKey) {
    case 'sunrise':
      return <Sunrise className={className} />;
    case 'coffee':
      return <Coffee className={className} />;
    case 'sun':
      return <Sun className={className} />;
    case 'utensils':
      return <Utensils className={className} />;
    case 'moon':
      return <Moon className={className} />;
    case 'apple':
      return <Apple className={className} />;
    case 'flame':
      return <Flame className={className} />;
    case 'clock':
    default:
      return <Clock className={className} />;
  }
}

export function MealSlotIconBadge({
  iconKey,
  size = 'sm',
  title,
}: {
  iconKey: MealSlotIconKey;
  size?: 'xs' | 'sm' | 'md';
  title?: string;
}) {
  const meta = MEAL_SLOT_ICON_META[iconKey] ?? MEAL_SLOT_ICON_META.utensils;
  const boxClass =
    size === 'xs'
      ? 'h-5 w-5 rounded-md'
      : size === 'md'
        ? 'h-8 w-8 rounded-xl'
        : 'h-6 w-6 rounded-lg';
  const iconClass =
    size === 'xs' ? 'h-3 w-3' : size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5';
  return (
    <span
      title={title ?? meta.label}
      className={`inline-flex shrink-0 items-center justify-center border ${boxClass} ${meta.bgClass} ${meta.textClass} ${meta.borderClass}`}
    >
      {renderSlotLucideIcon(iconKey, iconClass)}
    </span>
  );
}
