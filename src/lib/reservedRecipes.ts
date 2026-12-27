import { addDaysIso } from './tasteLearning';
import type { MealSlotConfig, MealSlotType, RecipeCard, ReservedRecipe } from './types';

export interface ReservedSlotAssignment {
  reservedId: string;
  recipe: RecipeCard;
  dateIso: string;
  slotId: string;
  slotType: MealSlotType;
  servings?: number;
  usedPreferredDate: boolean;
}

export const RESERVED_RECIPES_STORAGE_KEY = 'sparkueche_reserved_recipes_v1';

export function loadStoredReservedRecipes(): ReservedRecipe[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(RESERVED_RECIPES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is ReservedRecipe =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        typeof entry.id === 'string' &&
        Boolean(entry.recipe) &&
        typeof entry.recipe.title === 'string'
    );
  } catch {
    return [];
  }
}

export function saveStoredReservedRecipes(list: ReservedRecipe[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (!list || list.length === 0) {
      window.localStorage.removeItem(RESERVED_RECIPES_STORAGE_KEY);
    } else {
      window.localStorage.setItem(RESERVED_RECIPES_STORAGE_KEY, JSON.stringify(list));
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export interface DayOption {
  dateIso: string;
  label: string;
  shortLabel: string;
}

const WEEKDAY_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WEEKDAY_LONG = [
  'Sonntag',
  'Montag',
  'Dienstag',
  'Mittwoch',
  'Donnerstag',
  'Freitag',
  'Samstag',
];

export function formatReservedDayLabel(dateIso?: string, todayIso?: string): string {
  if (!dateIso) return 'Flexibel (Planer wählt)';
  if (todayIso && dateIso === todayIso) return 'Heute';
  if (todayIso && dateIso === addDaysIso(1, new Date(`${todayIso}T12:00:00Z`))) {
    return 'Morgen';
  }
  const dt = new Date(`${dateIso}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return dateIso;
  const wd = WEEKDAY_SHORT[dt.getUTCDay()] ?? '';
  return `${wd} ${dateIso.slice(8, 10)}.${dateIso.slice(5, 7)}.`;
}

export function buildPreferredDayOptions(todayIso: string, count = 7): DayOption[] {
  const safeBase = new Date(`${todayIso}T12:00:00Z`);
  if (Number.isNaN(safeBase.getTime())) return [];
  const options: DayOption[] = [];
  for (let i = 0; i < count; i += 1) {
    const dateIso = addDaysIso(i, safeBase);
    const dt = new Date(`${dateIso}T12:00:00Z`);
    const wdShort = WEEKDAY_SHORT[dt.getUTCDay()] ?? '';
    const wdLong = WEEKDAY_LONG[dt.getUTCDay()] ?? '';
    const datePart = `${dateIso.slice(8, 10)}.${dateIso.slice(5, 7)}.`;
    const label = i === 0 ? `Heute (${wdShort})` : i === 1 ? `Morgen (${wdShort})` : `${wdLong}, ${datePart}`;
    const shortLabel = i === 0 ? 'Heute' : i === 1 ? 'Morgen' : `${wdShort} ${datePart}`;
    options.push({ dateIso, label, shortLabel });
  }
  return options;
}

export function upsertReservedRecipe(
  list: ReservedRecipe[],
  recipe: RecipeCard,
  opts?: {
    preferredDateIso?: string;
    preferredSlotType?: MealSlotType;
    servings?: number;
    nowIso?: string;
  }
): ReservedRecipe[] {
  const existingIdx = list.findIndex(
    (r) =>
      r.recipe.id === recipe.id ||
      r.recipe.title.trim().toLowerCase() === recipe.title.trim().toLowerCase()
  );
  const nextEntry: ReservedRecipe = {
    id: existingIdx >= 0 ? list[existingIdx].id : `res-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    recipe: opts?.servings ? { ...recipe, servings: opts.servings } : recipe,
    ...(opts?.preferredDateIso ? { preferredDateIso: opts.preferredDateIso } : {}),
    ...(opts?.preferredSlotType ? { preferredSlotType: opts.preferredSlotType } : {}),
    ...(opts?.servings ? { servings: opts.servings } : {}),
    addedAt: opts?.nowIso ?? new Date().toISOString(),
  };
  if (existingIdx >= 0) {
    const copy = [...list];
    copy[existingIdx] = nextEntry;
    return copy;
  }
  return [nextEntry, ...list];
}

export function removeReservedRecipe(list: ReservedRecipe[], idOrRecipeId: string): ReservedRecipe[] {
  return list.filter((r) => r.id !== idOrRecipeId && r.recipe.id !== idOrRecipeId);
}

export function isRecipeReserved(
  list: ReservedRecipe[] | undefined,
  recipe: Pick<RecipeCard, 'id' | 'title'>
): ReservedRecipe | undefined {
  if (!list || list.length === 0) return undefined;
  const lowTitle = recipe.title.trim().toLowerCase();
  return list.find(
    (r) => r.recipe.id === recipe.id || r.recipe.title.trim().toLowerCase() === lowTitle
  );
}

export function updateReservedRecipeDay(
  list: ReservedRecipe[],
  id: string,
  preferredDateIso?: string
): ReservedRecipe[] {
  return list.map((r) =>
    r.id === id
      ? {
          ...r,
          ...(preferredDateIso ? { preferredDateIso } : { preferredDateIso: undefined }),
        }
      : r
  );
}

/**
 * Maps reserved recipes to concrete `(dateIso, slotId)` pairs inside the planned window.
 * First places recipes with an explicit `preferredDateIso`, then assigns flexible ones
 * to the earliest available main slot (preferring dinner -> lunch -> first enabled slot),
 * avoiding days marked away/closed when possible.
 */
export function buildReservedSlotAssignments(params: {
  reservedRecipes: ReservedRecipe[];
  dateIsos: string[];
  slotConfigs: MealSlotConfig[];
  unavailableDates?: Set<string>;
  closedShopDates?: Set<string>;
}): {
  assignments: ReservedSlotAssignment[];
  unassignedIds: string[];
  warnings: string[];
} {
  const {
    reservedRecipes,
    dateIsos,
    slotConfigs,
    unavailableDates = new Set<string>(),
    closedShopDates = new Set<string>(),
  } = params;

  if (reservedRecipes.length === 0 || dateIsos.length === 0 || slotConfigs.length === 0) {
    return { assignments: [], unassignedIds: reservedRecipes.map((r) => r.id), warnings: [] };
  }

  const pickBestSlot = (preferred?: MealSlotType): MealSlotConfig | undefined => {
    if (preferred) {
      const exact = slotConfigs.find((s) => s.slotType === preferred);
      if (exact) return exact;
    }
    return (
      slotConfigs.find((s) => s.slotType === 'dinner') ??
      slotConfigs.find((s) => s.slotType === 'lunch') ??
      slotConfigs[0]
    );
  };

  const occupied = new Set<string>();
  const assignments: ReservedSlotAssignment[] = [];
  const unassignedIds: string[] = [];
  const warnings: string[] = [];
  const dateSet = new Set(dateIsos);

  // Pass 1: Pinned preferred dates first
  const flexible: ReservedRecipe[] = [];
  for (const res of reservedRecipes) {
    if (res.preferredDateIso && dateSet.has(res.preferredDateIso)) {
      if (unavailableDates.has(res.preferredDateIso)) {
        warnings.push(
          `„${res.recipe.title}“ war für ${res.preferredDateIso} vorgemerkt, der Tag ist aber als abwesend/geschlossen markiert — Planer wählt Ersatztag.`
        );
        flexible.push(res);
        continue;
      }
      const preferredSlot = pickBestSlot(res.preferredSlotType);
      if (!preferredSlot) {
        unassignedIds.push(res.id);
        continue;
      }
      const key = `${res.preferredDateIso}::${preferredSlot.id}`;
      if (!occupied.has(key)) {
        occupied.add(key);
        assignments.push({
          reservedId: res.id,
          recipe: res.recipe,
          dateIso: res.preferredDateIso,
          slotId: preferredSlot.id,
          slotType: preferredSlot.slotType,
          servings: res.servings,
          usedPreferredDate: true,
        });
        continue;
      }
      // Try another main slot on the same day before overflowing to flexible
      const altSlot = slotConfigs.find(
        (s) =>
          (s.slotType === 'lunch' || s.slotType === 'dinner') &&
          !occupied.has(`${res.preferredDateIso}::${s.id}`)
      );
      if (altSlot) {
        occupied.add(`${res.preferredDateIso}::${altSlot.id}`);
        assignments.push({
          reservedId: res.id,
          recipe: res.recipe,
          dateIso: res.preferredDateIso,
          slotId: altSlot.id,
          slotType: altSlot.slotType,
          servings: res.servings,
          usedPreferredDate: true,
        });
        continue;
      }
    }
    flexible.push(res);
  }

  // Pass 2: Flexible recipes — prefer open non-closed-shop days first
  const candidateDates = [
    ...dateIsos.filter((d) => !unavailableDates.has(d) && !closedShopDates.has(d)),
    ...dateIsos.filter((d) => !unavailableDates.has(d) && closedShopDates.has(d)),
  ];

  for (const res of flexible) {
    let placed = false;
    const preferredOrder = [
      pickBestSlot(res.preferredSlotType),
      ...slotConfigs.filter((s) => s.slotType === 'dinner' || s.slotType === 'lunch'),
      ...slotConfigs,
    ].filter((s, idx, arr): s is MealSlotConfig => Boolean(s) && arr.indexOf(s) === idx);

    for (const dateIso of candidateDates) {
      for (const slot of preferredOrder) {
        const key = `${dateIso}::${slot.id}`;
        if (!occupied.has(key)) {
          occupied.add(key);
          assignments.push({
            reservedId: res.id,
            recipe: res.recipe,
            dateIso,
            slotId: slot.id,
            slotType: slot.slotType,
            servings: res.servings,
            usedPreferredDate: false,
          });
          placed = true;
          break;
        }
      }
      if (placed) break;
    }

    if (!placed) {
      unassignedIds.push(res.id);
    }
  }

  return { assignments, unassignedIds, warnings };
}
