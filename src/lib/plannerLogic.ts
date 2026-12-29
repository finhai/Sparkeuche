import { storeMatches } from './domain';
import type {
  ApplianceIdentifyResult,
  CalendarDayEntry,
  CalendarDayMode,
  ComponentKind,
  ComponentStorage,
  CookedComponent,
  CookingRhythm,
  DayScheduleType,
  GermanFederalState,
  InventoryItem,
  LlmPowerProfile,
  MealPlan,
  MealSlotConfig,
  MealSlotIconKey,
  OccasionPreferenceRule,
  ShiftPreset,
  StockUpStrategy,
  StorageContainer,
  StorageProfile,
  StorageTier,
  StorePlaceMeta,
  WeeklyOffer,
  WorkScheduleConfig,
} from './types';

export const DEFAULT_OCCASION_RULES: OccasionPreferenceRule[] = [];

export function computeInventorySignature(inventory: InventoryItem[]): string {
  return [...inventory]
    .filter((i) => i.quantity > 0)
    .map((i) => `${i.id}:${i.name.trim().toLowerCase()}:${i.quantity}:${i.status}:${i.expiresAt || ''}:${i.stock?.openUnits?.length ?? 0}`)
    .sort()
    .join('|');
}

export const DEFAULT_CONTAINERS: StorageContainer[] = [
  {
    id: 'tupper-500',
    label: 'Tupperware 500 ml',
    volumeMl: 500,
    count: 8,
    freezerSafe: true,
    microwaveSafe: true,
    leakProof: true,
    ovenSafe: false,
  },
];

export const DEFAULT_STORAGE_PROFILE: StorageProfile = {
  dry: 'large',
  fridge: 'medium',
  freezer: 'tiny',
  fridgeMaxBoxes: 8,
  freezerMaxBoxes: 3,
};

export const DEFAULT_STOCK_UP_STRATEGY: StockUpStrategy = {
  mode: 'aggressive_dry',
  monthlyReservePercent: 30,
  minDryDiscountPercent: 20,
  minFreshDiscountPercent: 35,
};

export const DEFAULT_LLM_POWER_PROFILE: LlmPowerProfile = {
  mode: 'full',
  maxThreads: 0,
  cooldownSeconds: 1.5,
  maxPromptTokens: 4800,
  batchSameModel: true,
  dualLlmEnabled: false,
  ramModel: 'ollama/qwen3:4b',
  ramMinFreeMb: 4096,
};


export const MEAL_SLOT_ICON_OPTIONS: Array<{ key: MealSlotIconKey; label: string }> = [
  { key: 'sunrise', label: 'Morgen / Aufstehen' },
  { key: 'coffee', label: 'Kaffee / Frühstück' },
  { key: 'sun', label: 'Mittag / Sonne' },
  { key: 'utensils', label: 'Abendessen / Besteck' },
  { key: 'moon', label: 'Spät / Nachtschicht' },
  { key: 'apple', label: 'Snack / Obst' },
  { key: 'flame', label: 'Warm / Schnell' },
  { key: 'clock', label: 'Feste Essenszeit' },
];

export const DEFAULT_MEAL_SLOTS: MealSlotConfig[] = [
  {
    id: 'breakfast',
    slotType: 'breakfast',
    label: 'Frühstück',
    time: '07:30',
    iconKey: 'coffee',
    enabled: true,
    workdayRule: 'simple',
    freeDayRule: 'normal',
    maxWorkdayMinutes: 8,
    maxFreeDayMinutes: 20,
  },
  {
    id: 'lunch',
    slotType: 'lunch',
    label: 'Mittagessen',
    time: '12:30',
    iconKey: 'sun',
    enabled: true,
    workdayRule: 'quick',
    freeDayRule: 'elaborate',
    maxWorkdayMinutes: 15,
    maxFreeDayMinutes: 40,
  },
  {
    id: 'dinner',
    slotType: 'dinner',
    label: 'Abendessen',
    time: '18:30',
    iconKey: 'utensils',
    enabled: true,
    workdayRule: 'normal',
    freeDayRule: 'elaborate',
    maxWorkdayMinutes: 35,
    maxFreeDayMinutes: 55,
  },
];

export type EatingRhythmPreset =
  | 'classic_3'
  | 'late_breakfast'
  | 'two_meals_flex'
  | 'one_meal_day';

export const EATING_RHYTHM_META: Array<{
  id: EatingRhythmPreset;
  label: string;
  hint: string;
}> = [
  {
    id: 'classic_3',
    label: '3 Mahlzeiten',
    hint: 'Frühstück, Mittagessen und Abendessen ab morgens.',
  },
  {
    id: 'late_breakfast',
    label: 'Frühstück mittags (Brunch / 16:8)',
    hint: 'Morgens nur Kaffee/frei; um 12:00 Uhr gibt es Frühstücks- oder Brunch-Gerichte, abends regulär.',
  },
  {
    id: 'two_meals_flex',
    label: 'Kein Frühstück (2 Mahlzeiten)',
    hint: 'Kein separates Frühstück. Mittags flexibel (warm oder Frühstücksgericht) + Abendessen.',
  },
  {
    id: 'one_meal_day',
    label: '1 Hauptmahlzeit (OMAD)',
    hint: 'Ideal bei Intervallfasten (20:4), wenig Hunger oder minimalem Aufwand: nur 1 ausgewogene Mahlzeit am Tag.',
  },
];

export function buildMealSlotsForRhythm(
  rhythm: EatingRhythmPreset,
  existingSlots?: MealSlotConfig[]
): MealSlotConfig[] {
  const base = (existingSlots && existingSlots.length > 0 ? existingSlots : DEFAULT_MEAL_SLOTS).map((slot) => ({
    ...slot,
    allowedMealTypes: slot.allowedMealTypes ? [...slot.allowedMealTypes] : undefined,
  }));

  if (rhythm === 'classic_3') {
    return base.map((slot) => {
      if (slot.id === 'breakfast' || slot.slotType === 'breakfast') {
        return { ...slot, enabled: true, time: slot.time === '12:00' ? '07:30' : slot.time };
      }
      if (slot.id === 'lunch' || slot.slotType === 'lunch') {
        const cleaned = slot.allowedMealTypes?.filter((t) => t !== 'breakfast');
        return {
          ...slot,
          enabled: true,
          label: slot.label === 'Mittag / Brunch' || slot.label === 'Brunch / spätes Frühstück' ? 'Mittagessen' : slot.label,
          allowedMealTypes: cleaned && cleaned.length > 0 ? cleaned : undefined,
        };
      }
      return { ...slot, enabled: true };
    });
  }

  if (rhythm === 'late_breakfast') {
    const mapped = base.map((slot) => {
      if (slot.id === 'breakfast' || slot.slotType === 'breakfast') {
        return { ...slot, enabled: false };
      }
      if (slot.id === 'lunch' || slot.slotType === 'lunch') {
        return {
          ...slot,
          enabled: true,
          label: 'Brunch / spätes Frühstück',
          time: '12:00',
          iconKey: 'coffee' as const,
          workdayRule: 'simple' as const,
          freeDayRule: 'normal' as const,
          allowedMealTypes: ['breakfast' as const],
        };
      }
      if (slot.id === 'dinner' || slot.slotType === 'dinner') {
        return {
          ...slot,
          enabled: true,
          label: slot.label === 'Hauptmahlzeit' ? 'Abendessen' : slot.label,
        };
      }
      return { ...slot, enabled: true };
    });
    if (!mapped.some((s) => s.slotType === 'dinner' && s.enabled)) {
      const fallbackDinner = DEFAULT_MEAL_SLOTS.find((s) => s.slotType === 'dinner');
      if (fallbackDinner) {
        mapped.push({
          ...fallbackDinner,
          allowedMealTypes: fallbackDinner.allowedMealTypes ? [...fallbackDinner.allowedMealTypes] : undefined,
          enabled: true,
        });
      }
    }
    return mapped;
  }

  if (rhythm === 'one_meal_day') {
    return base.map((slot) => {
      if (slot.id === 'breakfast' || slot.slotType === 'breakfast') {
        return { ...slot, enabled: false };
      }
      if (slot.id === 'lunch' || slot.slotType === 'lunch') {
        return { ...slot, enabled: false };
      }
      if (slot.id === 'dinner' || slot.slotType === 'dinner') {
        return {
          ...slot,
          enabled: true,
          label: slot.label === 'Abendessen' ? 'Hauptmahlzeit' : slot.label,
          allowedMealTypes: ['dinner', 'lunch', 'breakfast'],
        };
      }
      return { ...slot, enabled: false };
    });
  }

  // two_meals_flex
  return base.map((slot) => {
    if (slot.id === 'breakfast' || slot.slotType === 'breakfast') {
      return { ...slot, enabled: false };
    }
    if (slot.id === 'lunch' || slot.slotType === 'lunch') {
      return {
        ...slot,
        enabled: true,
        label: slot.label === 'Mittag / Brunch' || slot.label === 'Brunch / spätes Frühstück' ? 'Mittagessen' : slot.label,
        allowedMealTypes: ['lunch', 'breakfast'],
      };
    }
    if (slot.id === 'dinner' || slot.slotType === 'dinner') {
      return {
        ...slot,
        enabled: true,
        label: slot.label === 'Hauptmahlzeit' ? 'Abendessen' : slot.label,
      };
    }
    return { ...slot, enabled: true };
  });
}

export const SHIFT_PRESET_META: Array<{
  preset: ShiftPreset;
  label: string;
  hint: string;
}> = [
  {
    preset: 'standard',
    label: 'Vollzeit (Mo–Fr)',
    hint: 'Mo–Fr Arbeitstag (mittags schnell), Sa–So frei (mehr Zeit zum Kochen).',
  },
  {
    preset: 'flexible_focus',
    label: 'Ohne Job / Flexibel',
    hint: 'Ideal bei Jobsuche, Projektarbeit oder Auszeit: flexible Essenszeiten, entspannt frisch kochen & Abwechslung (Sparsam-Modus nur bei knappem Budget).',
  },
  {
    preset: 'homeoffice_hybrid',
    label: 'Homeoffice / Studium',
    hint: 'Flexibel von zu Hause oder in der Klausurphase: mittags frische Küche möglich, abends ausgewogen.',
  },
  {
    preset: 'part_time',
    label: 'Teilzeit (Mo–Mi)',
    hint: 'Halbe Woche getaktet (Mo–Mi schnell), Do–So viel Zeit zum Kochen & Vorkochen.',
  },
  {
    preset: 'early_shift',
    label: 'Frühschicht',
    hint: 'Frühstück sehr kurz (≤ 5 Min.), Nachmittag/Abend normal kochen.',
  },
  {
    preset: 'late_shift',
    label: 'Spätschicht',
    hint: 'Entspannter Vormittag/Mittag, abends schnell oder Meal-Prep aufwärmen.',
  },
  {
    preset: 'night_shift',
    label: 'Nachtschicht',
    hint: 'Kompakte warme Mahlzeiten zu verschobenen Zeiten.',
  },
  {
    preset: 'custom',
    label: 'Individuell',
    hint: 'Wochentage einzeln zwischen Arbeit, Homeoffice, Viel Zeit/Fokus, Schicht & Frei festlegen.',
  },
];

export function buildWorkScheduleForPreset(preset: ShiftPreset): WorkScheduleConfig {
  switch (preset) {
    case 'flexible_focus':
      return {
        preset,
        weekdayTypes: {
          '1': 'flexible_focus',
          '2': 'flexible_focus',
          '3': 'flexible_focus',
          '4': 'flexible_focus',
          '5': 'flexible_focus',
          '6': 'free',
          '7': 'free',
        },
      };
    case 'homeoffice_hybrid':
      return {
        preset,
        weekdayTypes: {
          '1': 'homeoffice',
          '2': 'homeoffice',
          '3': 'homeoffice',
          '4': 'homeoffice',
          '5': 'homeoffice',
          '6': 'free',
          '7': 'free',
        },
      };
    case 'part_time':
      return {
        preset,
        weekdayTypes: {
          '1': 'workday',
          '2': 'workday',
          '3': 'workday',
          '4': 'free',
          '5': 'free',
          '6': 'free',
          '7': 'free',
        },
      };
    case 'early_shift':
      return {
        preset,
        weekdayTypes: {
          '1': 'shift_busy',
          '2': 'shift_busy',
          '3': 'shift_busy',
          '4': 'shift_busy',
          '5': 'shift_busy',
          '6': 'free',
          '7': 'free',
        },
      };
    case 'late_shift':
      return {
        preset,
        weekdayTypes: {
          '1': 'shift_busy',
          '2': 'shift_busy',
          '3': 'shift_busy',
          '4': 'shift_busy',
          '5': 'workday',
          '6': 'free',
          '7': 'free',
        },
      };
    case 'night_shift':
      return {
        preset,
        weekdayTypes: {
          '1': 'shift_busy',
          '2': 'shift_busy',
          '3': 'shift_busy',
          '4': 'shift_busy',
          '5': 'free',
          '6': 'free',
          '7': 'shift_busy',
        },
      };
    case 'custom':
    case 'standard':
    default:
      return {
        preset,
        weekdayTypes: {
          '1': 'workday',
          '2': 'workday',
          '3': 'workday',
          '4': 'workday',
          '5': 'workday',
          '6': 'free',
          '7': 'free',
        },
      };
  }
}

export const DEFAULT_WORK_SCHEDULE: WorkScheduleConfig = buildWorkScheduleForPreset('standard');

export const DAY_SCHEDULE_LABELS: Record<DayScheduleType, { label: string; short: string }> = {
  workday: { label: 'Arbeitstag', short: 'Arbeit' },
  free: { label: 'Frei / Wochenende', short: 'Frei' },
  homeoffice: { label: 'Homeoffice', short: 'Homeoffice' },
  flexible_focus: { label: 'Viel Zeit / Fokus-Tag', short: 'Viel Zeit' },
  shift_busy: { label: 'Schicht / Wenig Zeit', short: 'Schicht' },
};

export function getIsoWeekdayKey(dateIso: string): string {
  const dt = new Date(`${dateIso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return '1';
  const jsDay = dt.getUTCDay(); // 0=Sun..6=Sat
  return String(jsDay === 0 ? 7 : jsDay);
}

export function normalizeDayScheduleType(raw?: string | null): DayScheduleType | undefined {
  if (!raw) return undefined;
  if (
    raw === 'workday' ||
    raw === 'free' ||
    raw === 'homeoffice' ||
    raw === 'flexible_focus' ||
    raw === 'shift_busy'
  ) {
    return raw;
  }
  if (raw === 'work') return 'workday';
  if (raw === 'home_office') return 'homeoffice';
  if (raw === 'late_shift' || raw === 'night_shift') return 'shift_busy';
  return undefined;
}

export function resolveDayScheduleType(
  dateIso: string,
  schedule?: WorkScheduleConfig,
  calendarOverride?: DayScheduleType | string
): DayScheduleType {
  const normalizedCal = normalizeDayScheduleType(calendarOverride);
  if (normalizedCal) return normalizedCal;
  const fromDate = normalizeDayScheduleType(schedule?.dateScheduleTypes?.[dateIso]);
  if (fromDate) return fromDate;
  const key = getIsoWeekdayKey(dateIso);
  const fromSchedule = normalizeDayScheduleType(schedule?.weekdayTypes?.[key]);
  if (fromSchedule) return fromSchedule;
  return key === '6' || key === '7' ? 'free' : 'workday';
}

export function resolveDayDisabledSlotIds(
  dateIso: string,
  schedule?: WorkScheduleConfig,
  calendarEntry?: Pick<CalendarDayEntry, 'disabledSlotIds'> | null,
  explicitDisabledSlotIds?: string[]
): string[] {
  if (explicitDisabledSlotIds !== undefined) {
    return Array.from(new Set(explicitDisabledSlotIds.map((s) => s.trim()).filter(Boolean)));
  }
  if (calendarEntry && calendarEntry.disabledSlotIds !== undefined) {
    return Array.from(new Set(calendarEntry.disabledSlotIds.map((s) => s.trim()).filter(Boolean)));
  }
  const fromDate = schedule?.dateDisabledSlots?.[dateIso];
  if (Array.isArray(fromDate)) {
    return Array.from(new Set(fromDate.map((s) => s.trim()).filter(Boolean)));
  }
  const key = getIsoWeekdayKey(dateIso);
  const fromSchedule = schedule?.weekdayDisabledSlots?.[key];
  return Array.isArray(fromSchedule)
    ? Array.from(new Set(fromSchedule.map((s) => s.trim()).filter(Boolean)))
    : [];
}

export function resolveDayActiveSlotConfigs(
  slotConfigs: MealSlotConfig[],
  dateIso: string,
  schedule?: WorkScheduleConfig,
  calendarEntry?: Pick<CalendarDayEntry, 'disabledSlotIds'> | null,
  explicitDisabledSlotIds?: string[]
): MealSlotConfig[] {
  const disabledSet = new Set(
    resolveDayDisabledSlotIds(dateIso, schedule, calendarEntry, explicitDisabledSlotIds)
  );
  return slotConfigs.filter((s) => s.enabled && !disabledSet.has(s.id));
}

export function toggleWeekdayDisabledSlot(
  schedule: WorkScheduleConfig,
  weekdayKey: string,
  slotId: string
): WorkScheduleConfig {
  const prevMap = schedule.weekdayDisabledSlots ?? {};
  const cur = new Set(prevMap[weekdayKey] ?? []);
  if (cur.has(slotId)) {
    cur.delete(slotId);
  } else {
    cur.add(slotId);
  }
  const nextList = Array.from(cur);
  const nextMap: Record<string, string[]> = { ...prevMap };
  if (nextList.length > 0) {
    nextMap[weekdayKey] = nextList;
  } else {
    delete nextMap[weekdayKey];
  }
  return {
    ...schedule,
    weekdayDisabledSlots: Object.keys(nextMap).length > 0 ? nextMap : undefined,
  };
}

export function setDateScheduleOverride(
  schedule: WorkScheduleConfig,
  dateIso: string,
  nextType: DayScheduleType | null
): WorkScheduleConfig {
  const prev = schedule.dateScheduleTypes ?? {};
  const nextMap = { ...prev };
  if (nextType === null) {
    delete nextMap[dateIso];
  } else {
    nextMap[dateIso] = nextType;
  }
  return {
    ...schedule,
    dateScheduleTypes: Object.keys(nextMap).length > 0 ? nextMap : undefined,
  };
}

export function toggleDateDisabledSlot(
  schedule: WorkScheduleConfig,
  dateIso: string,
  slotId: string
): WorkScheduleConfig {
  const current = resolveDayDisabledSlotIds(dateIso, schedule);
  const curSet = new Set(current);
  if (curSet.has(slotId)) {
    curSet.delete(slotId);
  } else {
    curSet.add(slotId);
  }
  const nextList = Array.from(curSet);
  const weekdayKey = getIsoWeekdayKey(dateIso);
  const weekdayDefaults = schedule.weekdayDisabledSlots?.[weekdayKey] ?? [];
  const matchesWeekdayDefault =
    nextList.length === weekdayDefaults.length &&
    nextList.every((id) => weekdayDefaults.includes(id));

  const nextMap: Record<string, string[]> = { ...(schedule.dateDisabledSlots ?? {}) };
  if (matchesWeekdayDefault) {
    delete nextMap[dateIso];
  } else {
    nextMap[dateIso] = nextList;
  }
  return {
    ...schedule,
    dateDisabledSlots: Object.keys(nextMap).length > 0 ? nextMap : undefined,
  };
}

export function setDateAwayOverride(
  schedule: WorkScheduleConfig,
  dateIso: string,
  awayMode: 'away' | 'eating_out' | null
): WorkScheduleConfig {
  const nextMap = { ...(schedule.dateAwayModes ?? {}) };
  if (awayMode === null) {
    delete nextMap[dateIso];
  } else {
    nextMap[dateIso] = awayMode;
  }
  return {
    ...schedule,
    dateAwayModes: Object.keys(nextMap).length > 0 ? nextMap : undefined,
  };
}

export function setDateServingsOverride(
  schedule: WorkScheduleConfig,
  dateIso: string,
  servings: number | null
): WorkScheduleConfig {
  const nextMap = { ...(schedule.dateServings ?? {}) };
  if (servings === null || servings <= 0) {
    delete nextMap[dateIso];
  } else {
    nextMap[dateIso] = Math.max(1, Math.min(12, Math.round(servings)));
  }
  return {
    ...schedule,
    dateServings: Object.keys(nextMap).length > 0 ? nextMap : undefined,
  };
}

export function setDateSlotServingsOverride(
  schedule: WorkScheduleConfig,
  dateIso: string,
  slotId: string,
  servings: number | null
): WorkScheduleConfig {
  const nextOuter: Record<string, Record<string, number>> = { ...(schedule.dateSlotServings ?? {}) };
  const nextInner: Record<string, number> = { ...(nextOuter[dateIso] ?? {}) };
  if (servings === null || servings <= 0) {
    delete nextInner[slotId];
  } else {
    nextInner[slotId] = Math.max(1, Math.min(12, Math.round(servings)));
  }
  if (Object.keys(nextInner).length > 0) {
    nextOuter[dateIso] = nextInner;
  } else {
    delete nextOuter[dateIso];
  }
  return {
    ...schedule,
    dateSlotServings: Object.keys(nextOuter).length > 0 ? nextOuter : undefined,
  };
}

export function setDateSlotAwayOverride(
  schedule: WorkScheduleConfig,
  dateIso: string,
  slotId: string,
  awayMode: 'away' | 'eating_out' | null
): WorkScheduleConfig {
  const nextOuter: Record<string, Record<string, 'away' | 'eating_out'>> = {
    ...(schedule.dateSlotAwayModes ?? {}),
  };
  const nextInner: Record<string, 'away' | 'eating_out'> = { ...(nextOuter[dateIso] ?? {}) };
  if (awayMode === null) {
    delete nextInner[slotId];
  } else {
    nextInner[slotId] = awayMode;
  }
  if (Object.keys(nextInner).length > 0) {
    nextOuter[dateIso] = nextInner;
  } else {
    delete nextOuter[dateIso];
  }
  return {
    ...schedule,
    dateSlotAwayModes: Object.keys(nextOuter).length > 0 ? nextOuter : undefined,
  };
}

export function setDateSlotPaceOverride(
  schedule: WorkScheduleConfig,
  dateIso: string,
  slotId: string,
  paceMode: 'busy' | 'relaxed' | null
): WorkScheduleConfig {
  const nextOuter: Record<string, Record<string, 'busy' | 'relaxed'>> = {
    ...(schedule.dateSlotPaceModes ?? {}),
  };
  const nextInner: Record<string, 'busy' | 'relaxed'> = { ...(nextOuter[dateIso] ?? {}) };
  if (paceMode === null) {
    delete nextInner[slotId];
  } else {
    nextInner[slotId] = paceMode;
  }
  if (Object.keys(nextInner).length > 0) {
    nextOuter[dateIso] = nextInner;
  } else {
    delete nextOuter[dateIso];
  }
  return {
    ...schedule,
    dateSlotPaceModes: Object.keys(nextOuter).length > 0 ? nextOuter : undefined,
  };
}

export function resolveSlotEffectiveServings(
  dateIso: string,
  slotId: string,
  baseServings: number,
  schedule?: WorkScheduleConfig
): number {
  const slotOverride = schedule?.dateSlotServings?.[dateIso]?.[slotId];
  if (typeof slotOverride === 'number' && slotOverride > 0) {
    return Math.max(1, Math.min(12, Math.round(slotOverride)));
  }
  return Math.max(1, Math.min(12, Math.round(baseServings || 1)));
}

export function resolveSlotAwayMode(
  dateIso: string,
  slotId: string,
  schedule?: WorkScheduleConfig
): 'away' | 'eating_out' | null {
  return schedule?.dateSlotAwayModes?.[dateIso]?.[slotId] ?? null;
}

export function resolveSlotPaceMode(
  dateIso: string,
  slotId: string,
  schedule?: WorkScheduleConfig
): 'busy' | 'relaxed' | null {
  return schedule?.dateSlotPaceModes?.[dateIso]?.[slotId] ?? null;
}

export function hasAnyDateOverrideForIso(
  dateIso: string,
  schedule?: WorkScheduleConfig
): boolean {
  if (!schedule) return false;
  return Boolean(
    schedule.dateScheduleTypes?.[dateIso] ||
      schedule.dateDisabledSlots?.[dateIso] ||
      schedule.dateAwayModes?.[dateIso] ||
      schedule.dateServings?.[dateIso] ||
      (schedule.dateSlotServings?.[dateIso] && Object.keys(schedule.dateSlotServings[dateIso]!).length > 0) ||
      (schedule.dateSlotAwayModes?.[dateIso] && Object.keys(schedule.dateSlotAwayModes[dateIso]!).length > 0) ||
      (schedule.dateSlotPaceModes?.[dateIso] && Object.keys(schedule.dateSlotPaceModes[dateIso]!).length > 0)
  );
}

/**
 * Pure Gregorian Easter Sunday calculator (Meeus/Jones/Butcher algorithm).
 */
function computeEasterSundayIso(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export const GERMAN_FEDERAL_STATES: ReadonlyArray<{ code: Exclude<GermanFederalState, ''>; label: string }> = [
  { code: 'BW', label: 'Baden-Württemberg' },
  { code: 'BY', label: 'Bayern' },
  { code: 'BE', label: 'Berlin' },
  { code: 'BB', label: 'Brandenburg' },
  { code: 'HB', label: 'Bremen' },
  { code: 'HH', label: 'Hamburg' },
  { code: 'HE', label: 'Hessen' },
  { code: 'MV', label: 'Mecklenburg-Vorpommern' },
  { code: 'NI', label: 'Niedersachsen' },
  { code: 'NW', label: 'Nordrhein-Westfalen' },
  { code: 'RP', label: 'Rheinland-Pfalz' },
  { code: 'SL', label: 'Saarland' },
  { code: 'SN', label: 'Sachsen' },
  { code: 'ST', label: 'Sachsen-Anhalt' },
  { code: 'SH', label: 'Schleswig-Holstein' },
  { code: 'TH', label: 'Thüringen' },
];

export function resolveGermanFederalState(raw?: string | null): GermanFederalState {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const upper = trimmed.toUpperCase();
  const byCode = GERMAN_FEDERAL_STATES.find((s) => s.code === upper);
  if (byCode) return byCode.code;
  const norm = trimmed
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z]+/g, ' ')
    .trim();
  if (norm === 'bavaria' || norm === 'bayern') return 'BY';
  if (norm === 'baden wurttemberg' || norm === 'baden wuerttemberg') return 'BW';
  if (norm === 'berlin') return 'BE';
  if (norm === 'brandenburg') return 'BB';
  if (norm === 'bremen') return 'HB';
  if (norm === 'hamburg') return 'HH';
  if (norm === 'hessen' || norm === 'hesse') return 'HE';
  if (norm === 'mecklenburg vorpommern') return 'MV';
  if (norm === 'niedersachsen' || norm === 'lower saxony') return 'NI';
  if (norm === 'nordrhein westfalen' || norm === 'nrw' || norm === 'north rhine westphalia') return 'NW';
  if (norm === 'rheinland pfalz' || norm === 'rhineland palatinate') return 'RP';
  if (norm === 'saarland') return 'SL';
  if (norm === 'sachsen' || norm === 'saxony') return 'SN';
  if (norm === 'sachsen anhalt' || norm === 'saxony anhalt') return 'ST';
  if (norm === 'schleswig holstein') return 'SH';
  if (norm === 'thuringen' || norm === 'thueringen' || norm === 'thuringia') return 'TH';
  return '';
}

function computeBussUndBettagIso(year: number): string {
  const nov23Dow = new Date(Date.UTC(year, 10, 23)).getUTCDay();
  const daysBefore = ((nov23Dow + 4) % 7) || 7;
  const day = 23 - daysBefore;
  return `${year}-11-${String(day).padStart(2, '0')}`;
}

/**
 * Returns the name of a nationwide or (when federalState is given) Bundesland-specific
 * German public holiday where supermarkets are closed, or null on regular shopping days.
 */
export function getGermanPublicHolidayName(
  dateIso: string,
  federalState?: GermanFederalState | string | null
): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return null;
  const year = Number(dateIso.slice(0, 4));
  const mmdd = dateIso.slice(5, 10);
  const state = resolveGermanFederalState(federalState);

  switch (mmdd) {
    case '01-01':
      return 'Neujahr';
    case '01-06':
      return state === 'BW' || state === 'BY' || state === 'ST' ? 'Heilige Drei Könige' : null;
    case '03-08':
      return state === 'BE' || state === 'MV' ? 'Internationaler Frauentag' : null;
    case '05-01':
      return 'Tag der Arbeit';
    case '08-15':
      return state === 'SL' || state === 'BY' ? 'Mariä Himmelfahrt' : null;
    case '09-20':
      return state === 'TH' ? 'Weltkindertag' : null;
    case '10-03':
      return 'Tag der Deutschen Einheit';
    case '10-31':
      return state === 'BB' ||
        state === 'HB' ||
        state === 'HH' ||
        state === 'MV' ||
        state === 'NI' ||
        state === 'SN' ||
        state === 'ST' ||
        state === 'SH' ||
        state === 'TH'
        ? 'Reformationstag'
        : null;
    case '11-01':
      return state === 'BW' || state === 'BY' || state === 'NW' || state === 'RP' || state === 'SL'
        ? 'Allerheiligen'
        : null;
    case '12-25':
      return '1. Weihnachtstag';
    case '12-26':
      return '2. Weihnachtstag';
    default:
      break;
  }

  const easterIso = computeEasterSundayIso(year);
  if (dateIso === addDaysIso(easterIso, -2)) return 'Karfreitag';
  if (dateIso === easterIso) return 'Ostersonntag';
  if (dateIso === addDaysIso(easterIso, 1)) return 'Ostermontag';
  if (dateIso === addDaysIso(easterIso, 39)) return 'Christi Himmelfahrt';
  if (dateIso === addDaysIso(easterIso, 49)) return 'Pfingstsonntag';
  if (dateIso === addDaysIso(easterIso, 50)) return 'Pfingstmontag';
  if (
    dateIso === addDaysIso(easterIso, 60) &&
    (state === 'BW' || state === 'BY' || state === 'HE' || state === 'NW' || state === 'RP' || state === 'SL')
  ) {
    return 'Fronleichnam';
  }
  if (state === 'SN' && dateIso === computeBussUndBettagIso(year)) {
    return 'Buß- und Bettag';
  }
  return null;
}

/**
 * Returns 'Sonntag' or the German public holiday name (including optional Bundesland-specific
 * holidays) when supermarkets are normally closed, or null when regular supermarkets are open.
 */
export function getShopClosedReason(
  dateIso: string,
  federalState?: GermanFederalState | string | null
): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return null;
  const holiday = getGermanPublicHolidayName(dateIso, federalState);
  if (holiday) return holiday;
  if (getIsoWeekdayKey(dateIso) === '7') return 'Sonntag';
  return null;
}

export function isShopClosedDay(
  dateIso: string,
  federalState?: GermanFederalState | string | null
): boolean {
  return getShopClosedReason(dateIso, federalState) !== null;
}

export function getShopSpecialHoursNote(dateIso: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return null;
  const mmdd = dateIso.slice(5, 10);
  if (mmdd === '12-24') return 'Heiligabend — Läden schließen oft schon um 14 Uhr';
  if (mmdd === '12-31') return 'Silvester — Läden schließen oft schon um 14 Uhr';
  return null;
}

export function copyWeek1OverridesToWeek2(
  schedule: WorkScheduleConfig,
  startDateIso: string,
  totalDays: number
): WorkScheduleConfig {
  if (totalDays <= 7) return schedule;
  let next = { ...schedule };
  const clampedDays = Math.min(28, totalDays);
  for (let dstIdx = 7; dstIdx < clampedDays; dstIdx += 1) {
    const srcIdx = dstIdx % 7;
    const srcDate = addDaysIso(startDateIso, srcIdx);
    const dstDate = addDaysIso(startDateIso, dstIdx);
    const srcScheduleType = resolveDayScheduleType(srcDate, schedule);
    next = setDateScheduleOverride(next, dstDate, srcScheduleType);

    const srcDisabled = resolveDayDisabledSlotIds(srcDate, schedule);
    const nextDisabledMap = { ...(next.dateDisabledSlots ?? {}) };
    nextDisabledMap[dstDate] = [...srcDisabled];
    next = {
      ...next,
      dateDisabledSlots: nextDisabledMap,
    };

    const srcAway = schedule.dateAwayModes?.[srcDate] ?? null;
    next = setDateAwayOverride(next, dstDate, srcAway);

    const srcServings = schedule.dateServings?.[srcDate] ?? null;
    next = setDateServingsOverride(next, dstDate, srcServings);

    const srcSlotServings = schedule.dateSlotServings?.[srcDate];
    if (srcSlotServings && Object.keys(srcSlotServings).length > 0) {
      next = {
        ...next,
        dateSlotServings: { ...(next.dateSlotServings ?? {}), [dstDate]: { ...srcSlotServings } },
      };
    } else if (next.dateSlotServings?.[dstDate]) {
      const copy = { ...next.dateSlotServings };
      delete copy[dstDate];
      next = { ...next, dateSlotServings: Object.keys(copy).length > 0 ? copy : undefined };
    }

    const srcSlotAway = schedule.dateSlotAwayModes?.[srcDate];
    if (srcSlotAway && Object.keys(srcSlotAway).length > 0) {
      next = {
        ...next,
        dateSlotAwayModes: { ...(next.dateSlotAwayModes ?? {}), [dstDate]: { ...srcSlotAway } },
      };
    } else if (next.dateSlotAwayModes?.[dstDate]) {
      const copy = { ...next.dateSlotAwayModes };
      delete copy[dstDate];
      next = { ...next, dateSlotAwayModes: Object.keys(copy).length > 0 ? copy : undefined };
    }

    const srcSlotPace = schedule.dateSlotPaceModes?.[srcDate];
    if (srcSlotPace && Object.keys(srcSlotPace).length > 0) {
      next = {
        ...next,
        dateSlotPaceModes: { ...(next.dateSlotPaceModes ?? {}), [dstDate]: { ...srcSlotPace } },
      };
    } else if (next.dateSlotPaceModes?.[dstDate]) {
      const copy = { ...next.dateSlotPaceModes };
      delete copy[dstDate];
      next = { ...next, dateSlotPaceModes: Object.keys(copy).length > 0 ? copy : undefined };
    }
  }
  return next;
}

export interface PlanDateDescriptor {
  dateIso: string;
  dayIndex: number;
  weekIndex: 1 | 2 | 3 | 4;
  weekdayKey: string;
  weekdayShort: string;
  weekdayLong: string;
  dateShort: string;
}

const WEEKDAY_SHORT_BY_KEY: Record<string, string> = {
  '1': 'Mo',
  '2': 'Di',
  '3': 'Mi',
  '4': 'Do',
  '5': 'Fr',
  '6': 'Sa',
  '7': 'So',
};

const WEEKDAY_LONG_BY_KEY: Record<string, string> = {
  '1': 'Montag',
  '2': 'Dienstag',
  '3': 'Mittwoch',
  '4': 'Donnerstag',
  '5': 'Freitag',
  '6': 'Samstag',
  '7': 'Sonntag',
};

export function buildPlanDateDescriptors(startDateIso: string, totalDays: number): PlanDateDescriptor[] {
  const safeStart = normalizeIsoDate(startDateIso);
  const parsedCount = Number(totalDays);
  const safeCount = Math.max(1, Math.min(28, Number.isFinite(parsedCount) ? Math.round(parsedCount) : 7));
  const out: PlanDateDescriptor[] = [];
  for (let i = 0; i < safeCount; i += 1) {
    const dateIso = addDaysIso(safeStart, i);
    const weekdayKey = getIsoWeekdayKey(dateIso);
    const parts = dateIso.split('-');
    const dateShort = parts.length === 3 ? `${parts[2]}.${parts[1]}.` : dateIso;
    const weekNum = Math.min(4, Math.floor(i / 7) + 1) as 1 | 2 | 3 | 4;
    out.push({
      dateIso,
      dayIndex: i,
      weekIndex: weekNum,
      weekdayKey,
      weekdayShort: WEEKDAY_SHORT_BY_KEY[weekdayKey] ?? 'Mo',
      weekdayLong: WEEKDAY_LONG_BY_KEY[weekdayKey] ?? 'Tag',
      dateShort,
    });
  }
  return out;
}

export function formatPlanDateRangeLabel(
  days: Array<{ dateIso: string; day?: string }>,
  todayIso: string,
  opts?: { compact?: boolean }
): string {
  if (!days || days.length === 0) return 'Ab Heute';
  const firstIso = normalizeIsoDate(days[0]?.dateIso, todayIso);
  const lastIso = normalizeIsoDate(days[days.length - 1]?.dateIso, firstIso);
  const fmtDay = (iso: string) => {
    const wdKey = getIsoWeekdayKey(iso);
    const wdShort = WEEKDAY_SHORT_BY_KEY[wdKey] ?? '';
    const dateShort = `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
    return opts?.compact ? dateShort : `${wdShort} ${dateShort}`;
  };
  const tomorrowIso = addDaysIso(normalizeIsoDate(todayIso), 1);
  const prefix =
    firstIso === normalizeIsoDate(todayIso)
      ? 'Ab Heute · '
      : firstIso === tomorrowIso
        ? 'Ab Morgen · '
        : '';
  if (firstIso === lastIso) {
    return firstIso === normalizeIsoDate(todayIso)
      ? `Heute · ${fmtDay(firstIso)}`
      : fmtDay(firstIso);
  }
  return opts?.compact
    ? `${prefix}${fmtDay(firstIso)}–${fmtDay(lastIso)}`
    : `${prefix}${fmtDay(firstIso)} – ${fmtDay(lastIso)}`;
}

export function buildDefaultStorePlaces(stores: string[]): Record<string, StorePlaceMeta> {
  const presets: Record<string, { km: number; fav: boolean }> = {
    Penny: { km: 0.9, fav: true },
    'Aldi Süd': { km: 1.4, fav: true },
    Rewe: { km: 1.1, fav: true },
    Lidl: { km: 2.3, fav: false },
    Edeka: { km: 1.8, fav: false },
    Kaufland: { km: 4.5, fav: false },
    dm: { km: 1.2, fav: false },
    'Go Asia': { km: 8.2, fav: false },
  };
  const out: Record<string, StorePlaceMeta> = {};
  for (const store of stores) {
    const p = presets[store];
    out[store] = {
      store,
      isFavorite: p?.fav ?? false,
      distanceKm: p?.km ?? 2.5,
      // Stale by default until user verifies or GPS/route tracking updates it
      distanceIsStale: true,
    };
  }
  return out;
}

export function isOfferStale(offer: WeeklyOffer, todayIso: string, staleAfterDays = 7): boolean {
  if (offer.validUntil && /^\d{4}-\d{2}-\d{2}$/.test(offer.validUntil)) {
    if (offer.validUntil < todayIso) return true;
    // Also mark far-older offers as stale if validFrom is much older than staleAfterDays
    if (offer.validFrom && /^\d{4}-\d{2}-\d{2}$/.test(offer.validFrom)) {
      const ageMs = Date.parse(`${todayIso}T00:00:00Z`) - Date.parse(`${offer.validFrom}T00:00:00Z`);
      if (Number.isFinite(ageMs) && ageMs > staleAfterDays * 86_400_000) return true;
    }
  }
  return false;
}

const DRY_STAPLE_RE =
  /(reis|pasta|spaghetti|nudel|ramen|udon|soba|linse|bohne|kichererbse|dose|passata|tomatenmark|kokosmilch|haferdrink|hafermilch|pflanzendrink|sojadrink|mandeldrink|h-milch|mehl|haferflocken|öl|olivenöl|sesamöl|chiliöl|sojasauce|sojasoße|sriracha|teriyaki|essig|gewürz|currypaste|miso|gochujang|erdnussbutter|kaffee|tee|brühe|zucker|salz|thunfisch|pesto|glas|konserve|wrap|knäckebrot|toilettenpapier|klopapier|küchenrolle|küchentücher|taschentücher|wattepads|shampoo|spülung|conditioner|haargel|haarwachs|haarspray|haarkur|haaröl|duschgel|duschbad|seife|handseife|zahnpasta|zahncreme|deo|deodorant|waschmittel|weichspüler|spülmaschinentabs|spültabs|spülmittel|reiniger|allzweckreiniger|badreiniger|müllbeutel|backpapier|alufolie|frischhaltefolie|lotion|creme|batterie)/i;

const FROZEN_OFFER_RE = /(tiefkühl|\btk\b|gyoza|dumpling|edamame|pizza|spinat.*tk|tk.*|beeren.*tk|gefroren)/i;

export function evaluateCheapOffer(
  offer: WeeklyOffer,
  todayIso: string,
  strategy?: StockUpStrategy,
  staleAfterDays = 7
): { isCheap: boolean; discountPct: number; isStale: boolean; reason: string } {
  const isStale = isOfferStale(offer, todayIso, staleAfterDays);
  const discountPct =
    offer.originalPrice && offer.originalPrice > offer.price
      ? Math.round(((offer.originalPrice - offer.price) / offer.originalPrice) * 100)
      : 0;
  if (isStale) {
    return {
      isCheap: false,
      discountPct,
      isStale: true,
      reason: 'Angebot abgelaufen/veraltet',
    };
  }

  const text = `${offer.product} ${offer.unit} ${offer.note ?? ''} ${(offer.tags ?? []).join(' ')}`;
  const isDry = DRY_STAPLE_RE.test(text) && !FROZEN_OFFER_RE.test(text);
  const minRequired = isDry
    ? Math.max(15, strategy?.minDryDiscountPercent ?? 20)
    : Math.max(20, strategy?.minFreshDiscountPercent ?? 30);
  const hasPromoTag = /sale|aktion|knüller|super|spar|deal/i.test(offer.saleLabel ?? '');

  if (discountPct >= minRequired) {
    return {
      isCheap: true,
      discountPct,
      isStale: false,
      reason: `−${discountPct}% Rabatt (günstiges Angebot)`,
    };
  }
  if (hasPromoTag && offer.price <= 2.49) {
    return {
      isCheap: true,
      discountPct,
      isStale: false,
      reason: `${offer.saleLabel} · günstiger Aktionspreis`,
    };
  }
  if (isDry && offer.price > 0 && offer.price <= 1.19) {
    return {
      isCheap: true,
      discountPct,
      isStale: false,
      reason: `Niedrigpreis (${offer.price.toFixed(2).replace('.', ',')} €)`,
    };
  }

  return {
    isCheap: false,
    discountPct,
    isStale: false,
    reason:
      discountPct > 0
        ? `Nur −${discountPct}% (unter Spar-Schwelle von ${minRequired}%)`
        : 'Regulärer Preis / kein starker Rabatt',
  };
}

export const CONTAINER_PRESETS: Array<{ label: string; volumeMl: number }> = [
  { label: 'Kleine Soßenbox (250 ml)', volumeMl: 250 },
  { label: 'Tupperware Standard (500 ml)', volumeMl: 500 },
  { label: 'Mittel / Beilage (600 ml)', volumeMl: 600 },
  { label: 'Einzelportion Mahlzeit (900 ml)', volumeMl: 900 },
  { label: 'Volle Mahlzeitbox (1.000 ml)', volumeMl: 1000 },
  { label: 'Große Vorratsbox (1.800 ml)', volumeMl: 1800 },
];

export const STORAGE_TIER_LABELS: Record<StorageTier, string> = {
  tiny: 'Sehr klein',
  small: 'Klein',
  medium: 'Mittel',
  large: 'Groß',
};

export const COOKING_RHYTHM_LABELS: Record<CookingRhythm, { label: string; hint: string }> = {
  batch: {
    label: 'Batch-Cooking (Vorkochen)',
    hint: 'Soßen & Basen in größerer Menge kochen und frisch mit Nudeln/Reis kombinieren.',
  },
  mixed: {
    label: 'Gemischt',
    hint: '1–2 Vorkoch-Tage plus frische schnelle Gerichte unter der Woche.',
  },
  fresh: {
    label: 'Meist frisch kochen',
    hint: 'Täglich passende Einzelportionen ohne viele Dosen im Kühlschrank.',
  },
  quick: {
    label: 'Möglichst schnell',
    hint: 'Kurze Küche unter 20 Minuten und einfache Kombinationen.',
  },
};

export const CALENDAR_DAY_MODES: Array<{
  mode: CalendarDayMode;
  label: string;
  shortLabel: string;
  hint: string;
  defaultSkipStorage: boolean;
  toneClass: string;
}> = [
  {
    mode: 'normal',
    label: 'Normal kochen',
    shortLabel: 'Kochen',
    hint: 'Alltagsgerecht frisch kochen.',
    defaultSkipStorage: false,
    toneClass: 'text-[#CFC1CB]',
  },
  {
    mode: 'batch',
    label: 'Batch-Tag (Vorkochen)',
    shortLabel: 'Batch',
    hint: 'Größere Menge Soße, Curry oder Eintopf für 500-ml-Dosen vorkochen.',
    defaultSkipStorage: false,
    toneClass: 'text-[#DE6B9C]',
  },
  {
    mode: 'quick_reheat',
    label: 'Schnell / Aufwärmen',
    shortLabel: 'Schnell',
    hint: 'Wenig Zeit — vorgekochte Soße erwärmen und Nudeln/Reis frisch kochen.',
    defaultSkipStorage: false,
    toneClass: 'text-[#6EC494]',
  },
  {
    mode: 'guests',
    label: 'Für mehrere Personen',
    shortLabel: 'Gäste',
    hint: 'Portionszahl für diesen Tag hochsetzen (frisch oder aus Vorrat).',
    defaultSkipStorage: false,
    toneClass: 'text-[#E4B45C]',
  },
  {
    mode: 'shopping',
    label: 'Einkaufstag',
    shortLabel: 'Einkauf',
    hint: 'Gezielter Einkauf nach Wochenangeboten und Liste.',
    defaultSkipStorage: false,
    toneClass: 'text-[#90C2F0]',
  },
  {
    mode: 'empty_fridge',
    label: 'Reste aufbrauchen',
    shortLabel: 'Reste',
    hint: 'Kritische und geöffnete Artikel gezielt leeren.',
    defaultSkipStorage: false,
    toneClass: 'text-[#E4B45C]',
  },
  {
    mode: 'away',
    label: 'Kein Kochen / Weg',
    shortLabel: 'Frei / Weg',
    hint: 'Nichts aus dem Vorrat einplanen und nicht kochen.',
    defaultSkipStorage: true,
    toneClass: 'text-[#A896A3]',
  },
  {
    mode: 'eating_out',
    label: 'Auswärts / Bestellen',
    shortLabel: 'Auswärts',
    hint: 'Kein Verbrauch aus dem Vorrat an diesem Tag.',
    defaultSkipStorage: true,
    toneClass: 'text-[#A896A3]',
  },
];

export const COMPONENT_KIND_DEFAULTS: Record<
  ComponentKind,
  { label: string; volumePerPortionMl: number; fridgeDays: number; freezerDays: number; bases: string[] }
> = {
  sauce: {
    label: 'Soße',
    volumePerPortionMl: 200,
    fridgeDays: 4,
    freezerDays: 90,
    bases: ['Frische Spaghetti', 'Penne / Fusilli', 'Jasminreis', 'Gnocchi'],
  },
  curry: {
    label: 'Curry / Pfannenbasis',
    volumePerPortionMl: 240,
    fridgeDays: 4,
    freezerDays: 75,
    bases: ['Jasminreis', 'Udon-Nudeln', 'Fladenbrot / Naan'],
  },
  soup: {
    label: 'Suppe / Eintopf',
    volumePerPortionMl: 380,
    fridgeDays: 4,
    freezerDays: 90,
    bases: ['Aufbackbrot / Toast', 'Reis als Einlage'],
  },
  protein: {
    label: 'Mariniertes / Protein',
    volumePerPortionMl: 180,
    fridgeDays: 3,
    freezerDays: 60,
    bases: ['Reis & Gemüse', 'Wrap', 'Ramen-Topping'],
  },
  base: {
    label: 'Beilage (vorgegart)',
    volumePerPortionMl: 220,
    fridgeDays: 3,
    freezerDays: 45,
    bases: ['Bratreis / Pfanne', 'Soße aus Vorrat'],
  },
  meal: {
    label: 'Fertiges Gericht',
    volumePerPortionMl: 450,
    fridgeDays: 3,
    freezerDays: 60,
    bases: ['Frischer Salat / Topping'],
  },
  other: {
    label: 'Sonstiges',
    volumePerPortionMl: 250,
    fridgeDays: 3,
    freezerDays: 60,
    bases: ['Nach Wahl'],
  },
};

export function getDayModeMeta(mode: CalendarDayMode) {
  return CALENDAR_DAY_MODES.find((m) => m.mode === mode) ?? CALENDAR_DAY_MODES[0];
}

/**
 * Computes usable fill volume (80% for freezer liquids to leave expansion headroom,
 * 92% for fridge/pantry storage) and required container count.
 */
export function calculateRequiredContainers(
  portions: number,
  volumePerPortionMl: number,
  containerVolumeMl: number,
  storage: ComponentStorage
): { totalMl: number; usablePerBoxMl: number; boxesNeeded: number; portionsPerBox: number } {
  const safePortions = Math.max(0, portions);
  const safePerPortion = Math.max(50, volumePerPortionMl);
  const safeBox = Math.max(100, containerVolumeMl);
  const fillFactor = storage === 'freezer' ? 0.8 : 0.92;
  const usablePerBoxMl = Math.round(safeBox * fillFactor);
  const totalMl = Math.round(safePortions * safePerPortion);
  const boxesNeeded = totalMl === 0 ? 0 : Math.max(1, Math.ceil(totalMl / usablePerBoxMl));
  const portionsPerBox = Math.max(0.5, Math.round((usablePerBoxMl / safePerPortion) * 2) / 2);
  return { totalMl, usablePerBoxMl, boxesNeeded, portionsPerBox };
}

export function summarizeContainerUsage(
  containers: StorageContainer[],
  components: CookedComponent[],
  storageProfile: StorageProfile
) {
  const active = components.filter((c) => c.portionsRemaining > 0);
  const totalOwned = containers.reduce((sum, c) => sum + Math.max(0, c.count), 0);
  const fridgeUsed = active
    .filter((c) => c.storage === 'fridge')
    .reduce((sum, c) => sum + Math.max(0, c.containerCount), 0);
  const freezerUsed = active
    .filter((c) => c.storage === 'freezer')
    .reduce((sum, c) => sum + Math.max(0, c.containerCount), 0);
  const pantryUsed = active
    .filter((c) => c.storage === 'pantry')
    .reduce((sum, c) => sum + Math.max(0, c.containerCount), 0);
  const totalUsed = fridgeUsed + freezerUsed + pantryUsed;
  const totalFree = Math.max(0, totalOwned - totalUsed);
  const primaryVolumeMl = containers[0]?.volumeMl ?? 500;
  return {
    totalOwned,
    totalUsed,
    totalFree,
    fridgeUsed,
    fridgeFree: Math.max(0, storageProfile.fridgeMaxBoxes - fridgeUsed),
    fridgeMax: storageProfile.fridgeMaxBoxes,
    freezerUsed,
    freezerFree: Math.max(0, storageProfile.freezerMaxBoxes - freezerUsed),
    freezerMax: storageProfile.freezerMaxBoxes,
    pantryUsed,
    primaryVolumeMl,
  };
}

export function normalizeIsoDate(raw: string | undefined | null, fallbackIso?: string): string {
  const clean = typeof raw === 'string' ? raw.trim().slice(0, 10) : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const parsed = new Date(`${clean}T12:00:00Z`);
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === clean) {
      return clean;
    }
  }
  if (fallbackIso && fallbackIso !== raw) {
    const safeFallback = fallbackIso.trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(safeFallback)) {
      const fbParsed = new Date(`${safeFallback}T12:00:00Z`);
      if (!Number.isNaN(fbParsed.getTime())) return fbParsed.toISOString().slice(0, 10);
    }
  }
  return new Date().toISOString().slice(0, 10);
}

export function addDaysIso(baseIso: string, deltaDays: number): string {
  const safeBase = normalizeIsoDate(baseIso);
  const parsed = new Date(`${safeBase}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return safeBase;
  const safeDelta = Number.isFinite(deltaDays) ? Math.trunc(deltaDays) : 0;
  parsed.setUTCDate(parsed.getUTCDate() + safeDelta);
  return Number.isNaN(parsed.getTime()) ? safeBase : parsed.toISOString().slice(0, 10);
}

export function startOfWeekIso(refIso: string): string {
  const safeRef = normalizeIsoDate(refIso);
  const parsed = new Date(`${safeRef}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return safeRef;
  const day = parsed.getUTCDay(); // 0=Sun, 1=Mon
  const diff = day === 0 ? -6 : 1 - day;
  parsed.setUTCDate(parsed.getUTCDate() + diff);
  return Number.isNaN(parsed.getTime()) ? safeRef : parsed.toISOString().slice(0, 10);
}

export interface ThawReminder {
  thawOnIso: string;
  eatOnIso: string;
  component: CookedComponent;
  dayEntry: CalendarDayEntry;
}

export function collectThawReminders(
  calendarDays: CalendarDayEntry[],
  components: CookedComponent[],
  todayIso: string,
  lookaheadDays = 3
): ThawReminder[] {
  const compById = new Map(components.map((c) => [c.id, c]));
  const maxIso = addDaysIso(todayIso, lookaheadDays);
  const reminders: ThawReminder[] = [];
  for (const day of calendarDays) {
    if (!day.componentId || day.skipStorageConsumption) continue;
    const comp = compById.get(day.componentId);
    if (!comp || comp.storage !== 'freezer' || comp.portionsRemaining <= 0) continue;
    const thawOnIso = addDaysIso(day.dateIso, -1);
    if (day.dateIso >= todayIso && thawOnIso <= maxIso && (day.needsThawReminder ?? true)) {
      reminders.push({ thawOnIso, eatOnIso: day.dateIso, component: comp, dayEntry: day });
    }
  }
  return reminders.sort((a, b) => a.thawOnIso.localeCompare(b.thawOnIso));
}

export interface TriagedStockOffer {
  offer: WeeklyOffer;
  bucket: 'dry_stockup' | 'fresh_steal';
  discountPct: number;
  reason: string;
}

export function triageStockUpOffers(
  offers: WeeklyOffer[],
  selectedStores: string[],
  storage: StorageProfile,
  strategy: StockUpStrategy
): { dryDeals: TriagedStockOffer[]; freshSteals: TriagedStockOffer[] } {
  if (strategy.mode === 'off') return { dryDeals: [], freshSteals: [] };
  const dryCap = storage.dry === 'large' ? 6 : storage.dry === 'medium' ? 4 : 2;
  const freshCap = storage.fridge === 'small' && storage.freezer === 'tiny' ? 2 : 4;
  const minDry =
    strategy.mode === 'aggressive_dry'
      ? Math.max(10, strategy.minDryDiscountPercent - 5)
      : strategy.minDryDiscountPercent;
  const minFresh = strategy.minFreshDiscountPercent;

  const dryDeals: TriagedStockOffer[] = [];
  const freshSteals: TriagedStockOffer[] = [];

  for (const offer of offers) {
    if (offer.offerCategory !== 'Kochen') continue;
    if (selectedStores.length > 0 && !selectedStores.some((s) => storeMatches(offer.store, s))) continue;
    const discountPct =
      offer.originalPrice && offer.originalPrice > offer.price
        ? Math.round(((offer.originalPrice - offer.price) / offer.originalPrice) * 100)
        : 0;
    const text = `${offer.product} ${offer.unit} ${offer.note ?? ''} ${(offer.tags ?? []).join(' ')}`;
    const isFrozen = FROZEN_OFFER_RE.test(text);
    const isDry = !isFrozen && DRY_STAPLE_RE.test(text);

    if (isDry && (discountPct >= minDry || (strategy.mode === 'aggressive_dry' && offer.price <= 1.79 && /sale|aktion|knüller/i.test(offer.saleLabel ?? '')))) {
      dryDeals.push({
        offer,
        bucket: 'dry_stockup',
        discountPct,
        reason: discountPct > 0 ? `−${discountPct}% · lange haltbar im Trockenvorrat` : 'Günstiger Grundvorrat',
      });
    } else if (!isDry) {
      if (isFrozen && storage.freezer === 'tiny' && discountPct < minFresh + 10) continue;
      if (discountPct >= minFresh) {
        freshSteals.push({
          offer,
          bucket: 'fresh_steal',
          discountPct,
          reason: isFrozen
            ? `−${discountPct}% · nur falls Platz im kleinen Gefrierfach`
            : `−${discountPct}% · starker Frische-Deal (zeitnah kochen)`,
        });
      }
    }
  }

  dryDeals.sort((a, b) => b.discountPct - a.discountPct || a.offer.price - b.offer.price);
  freshSteals.sort((a, b) => b.discountPct - a.discountPct || a.offer.price - b.offer.price);
  return {
    dryDeals: dryDeals.slice(0, dryCap),
    freshSteals: freshSteals.slice(0, freshCap),
  };
}

/**
 * Scales a German ingredient amount string (e.g. "220 g", "1,5 EL", "2 Stk.")
 * linearly from recipe base servings to the requested target servings.
 */
export function scaleAmountText(amountText: string, baseServings: number, targetServings: number): string {
  const from = Math.max(1, baseServings || 1);
  const to = Math.max(1, targetServings || 1);
  if (from === to) return amountText;
  const ratio = to / from;
  const unicodeFracs: Record<string, number> = {
    '½': 0.5,
    '¼': 0.25,
    '¾': 0.75,
    '⅓': 1 / 3,
    '⅔': 2 / 3,
  };
  const formatScaled = (val: number): string => {
    const scaled = val * ratio;
    const rounded =
      scaled >= 20
        ? Math.round(scaled / 5) * 5
        : scaled >= 1
          ? Math.round(scaled * 4) / 4
          : Math.round(scaled * 4) / 4;
    const finalNum = rounded <= 0 ? Math.round(scaled * 100) / 100 : rounded;
    if (Math.abs(finalNum - 0.5) < 0.02) return '1/2';
    if (Math.abs(finalNum - 0.25) < 0.02) return '1/4';
    if (Math.abs(finalNum - 0.75) < 0.02) return '3/4';
    const clean = Math.round(finalNum * 100) / 100;
    return Number.isInteger(clean) ? String(clean) : String(clean).replace('.', ',');
  };
  return amountText.replace(
    /(\d+)\s+(\d+\/\d+|[½¼¾⅓⅔])|(\d+(?:[.,]\d+)?\s*\/\s*\d+(?:[.,]\d+)?)|([½¼¾⅓⅔])|(\d+(?:[.,]\d+)?)/g,
    (raw, mixedWhole, mixedFrac, frac, uniFrac, plainNum) => {
      if (mixedWhole && mixedFrac) {
        const w = Number.parseFloat(mixedWhole);
        const f =
          mixedFrac in unicodeFracs
            ? unicodeFracs[mixedFrac]
            : (() => {
                const [n, d] = mixedFrac.split('/').map((s: string) => Number.parseFloat(s.replace(',', '.')));
                return d > 0 ? n / d : 0;
              })();
        return Number.isFinite(w + f) ? formatScaled(w + f) : raw;
      }
      if (frac) {
        const [n, d] = frac.split('/').map((s: string) => Number.parseFloat(s.replace(',', '.')));
        if (Number.isFinite(n) && Number.isFinite(d) && d > 0) {
          return formatScaled(n / d);
        }
        return raw;
      }
      if (uniFrac && uniFrac in unicodeFracs) {
        return formatScaled(unicodeFracs[uniFrac]);
      }
      const val = Number.parseFloat((plainNum || raw).replace(',', '.'));
      if (!Number.isFinite(val)) return raw;
      return formatScaled(val);
    }
  );
}

function escapeIcsText(value: string): string {
  const cleaned = (value || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ');
  return cleaned
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function formatIcsDateCompact(iso: string): string {
  return iso.slice(0, 10).replace(/-/g, '');
}

function parseClockTime(hhmm: string | undefined, fallbackHour: number): [number, number] {
  const match = (hhmm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return [fallbackHour, 0];
  const h = Math.max(0, Math.min(23, Number.parseInt(match[1], 10)));
  const m = Math.max(0, Math.min(59, Number.parseInt(match[2], 10)));
  return [h, m];
}

function formatLocalDateTime(iso: string, hour: number, minute: number, addMinutes = 0): string {
  const totalMin = Math.min(23 * 60 + 55, hour * 60 + minute + addMinutes);
  const hh = String(Math.floor(totalMin / 60)).padStart(2, '0');
  const mm = String(totalMin % 60).padStart(2, '0');
  return `${formatIcsDateCompact(iso)}T${hh}${mm}00`;
}

function foldIcsLine(line: string): string {
  if (line.length <= 72) return line;
  const parts: string[] = [];
  let cursor = line;
  while (cursor.length > 72) {
    parts.push(cursor.slice(0, 72));
    cursor = ` ${cursor.slice(72)}`;
  }
  parts.push(cursor);
  return parts.join('\r\n');
}

export interface CalendarIcsOptions {
  /** Emit RFC-5545 VALARM blocks so the user's OS calendar app notifies natively. */
  includeAlarms?: boolean;
  /** Include shopping trips and previous-evening freezer thaw reminders (default true). */
  includeShoppingThaw?: boolean;
  /** Group urgent expiring pantry items into max 1 calm 09:00 reminder per day. */
  includeExpiry?: boolean;
  /** Optional -15m reminder before cooking slots (default false to stay non-intrusive). */
  includeCookAlarms?: boolean;
  /** Pantry items used when includeExpiry is true. */
  inventoryItems?: InventoryItem[];
  /** Reference YYYY-MM-DD date for expiry window filtering. */
  todayIso?: string;
  /** Optional custom calendar display name (X-WR-CALNAME). */
  calendarName?: string;
}

const ICS_EXPIRY_SKIP_CATEGORIES = new Set([
  'Gewürze & Öl',
  'Konserven & Trockenvorrat',
  'Backzutaten',
  'Haushalt',
  'Pflege & Drogerie',
  'Non-Food',
]);

function buildIcsValarm(trigger: string, description: string): string[] {
  return [
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    foldIcsLine(`DESCRIPTION:${escapeIcsText(description)}`),
    `TRIGGER:${trigger}`,
    'END:VALARM',
  ];
}

function groupUrgentExpiryItemsForIcs(
  inventory: InventoryItem[] | undefined,
  todayIso: string,
  horizonDays = 7
): Map<string, string[]> {
  const map = new Map<string, string[]>();
  if (!inventory?.length || !/^\d{4}-\d{2}-\d{2}$/.test(todayIso)) return map;
  const cutoffIso = addDaysIso(todayIso, Math.max(1, horizonDays));
  for (const item of inventory) {
    const exp = (item.expiresAt || '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(exp)) continue;
    if (ICS_EXPIRY_SKIP_CATEGORIES.has((item.category || '').trim())) continue;
    if (exp < todayIso || exp > cutoffIso) continue;
    const name = (item.name || '').trim();
    if (!name) continue;
    const list = map.get(exp) ?? [];
    if (!list.includes(name)) {
      list.push(name);
      map.set(exp, list);
    }
  }
  return map;
}

/**
 * Generates an RFC 5545 iCalendar (.ics) file covering shopping trips, planned cooking /
 * batch-prep / reheat events, no-cook days, previous-evening freezer thaw reminders,
 * optional grouped MHD expiry alerts, and native VALARM reminders.
 */
export function buildIcsCalendar(
  calendarDays: CalendarDayEntry[],
  components: CookedComponent[],
  mealPlan: MealPlan | null,
  options: CalendarIcsOptions = {}
): string {
  const includeAlarms = options.includeAlarms ?? true;
  const includeShoppingThaw = options.includeShoppingThaw ?? true;
  const includeExpiry = options.includeExpiry ?? false;
  const includeCookAlarms = options.includeCookAlarms ?? false;
  const refTodayIso = options.todayIso ?? new Date().toISOString().slice(0, 10);
  const expiryByDate = includeExpiry && includeShoppingThaw
    ? groupUrgentExpiryItemsForIcs(options.inventoryItems, refTodayIso)
    : new Map<string, string[]>();

  const compById = new Map(components.map((c) => [c.id, c]));
  const planByDate = new Map((mealPlan?.days ?? []).map((d) => [d.dateIso, d]));
  const allDates = new Set<string>([
    ...calendarDays.map((d) => d.dateIso),
    ...(mealPlan?.days ?? []).map((d) => d.dateIso),
    ...Array.from(expiryByDate.keys()),
  ]);
  const dayByDate = new Map(calendarDays.map((d) => [d.dateIso, d]));
  const dtStamp = `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SparKueche//Kuechenkalender 2.7//DE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    foldIcsLine(`X-WR-CALNAME:${escapeIcsText(options.calendarName || 'SparKüche')}`),
    'REFRESH-INTERVAL;VALUE=DURATION:PT2H',
    'X-PUBLISHED-TTL:PT2H',
  ];

  for (const dateIso of Array.from(allDates).sort()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) continue;
    const entry = dayByDate.get(dateIso);
    const planDay = planByDate.get(dateIso);
    const compact = formatIcsDateCompact(dateIso);

    if (includeShoppingThaw && (entry?.hasShopping || entry?.dayMode === 'shopping')) {
      const store = entry.shoppingStore || planDay?.storeHint || 'Supermarkt';
      const [h, m] = parseClockTime(entry.shoppingTime, 17);
      const summary = `Einkaufen: ${store}`;
      lines.push(
        'BEGIN:VEVENT',
        `UID:sparkueche-shop-${compact}@local`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART:${formatLocalDateTime(dateIso, h, m)}`,
        `DTEND:${formatLocalDateTime(dateIso, h, m, 45)}`,
        foldIcsLine(`SUMMARY:${escapeIcsText(summary)}`),
        foldIcsLine(`DESCRIPTION:${escapeIcsText(entry.note || 'Einkaufsliste in SparKüche öffnen.')}`)
      );
      if (includeAlarms) {
        lines.push(...buildIcsValarm('-PT1H', `In 1 Stunde: ${summary}`));
      }
      lines.push('END:VEVENT');
    }

    const expNames = expiryByDate.get(dateIso);
    if (expNames && expNames.length > 0) {
      const preview =
        expNames.slice(0, 4).join(', ') +
        (expNames.length > 4 ? ` (+${expNames.length - 4})` : '');
      const summary = `Bald verbrauchen (${expNames.length}): ${preview}`;
      const desc = `Bitte zeitnah einplanen oder einfrieren: ${expNames.join(', ')}`;
      lines.push(
        'BEGIN:VEVENT',
        `UID:sparkueche-expiry-${compact}@local`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART:${formatLocalDateTime(dateIso, 9, 0)}`,
        `DTEND:${formatLocalDateTime(dateIso, 9, 15)}`,
        foldIcsLine(`SUMMARY:${escapeIcsText(summary)}`),
        foldIcsLine(`DESCRIPTION:${escapeIcsText(desc)}`)
      );
      if (includeAlarms) {
        lines.push(...buildIcsValarm('PT0M', summary));
      }
      lines.push('END:VEVENT');
    }

    if (entry?.skipStorageConsumption || entry?.dayMode === 'away' || entry?.dayMode === 'eating_out') {
      const label = entry.dayMode === 'eating_out' ? 'Auswärts essen (kein Kochen)' : 'Kein Kochen / Vorrat frei';
      lines.push(
        'BEGIN:VEVENT',
        `UID:sparkueche-off-${compact}@local`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART;VALUE=DATE:${compact}`,
        `DTEND;VALUE=DATE:${formatIcsDateCompact(addDaysIso(dateIso, 1))}`,
        foldIcsLine(`SUMMARY:${escapeIcsText(label)}`),
        foldIcsLine(`DESCRIPTION:${escapeIcsText(entry.note || 'Kein Verbrauch aus dem Vorrat eingeplant.')}`),
        'END:VEVENT'
      );
      continue;
    }

    const comp = entry?.componentId ? compById.get(entry.componentId) : undefined;
    const rawSlots = entry?.mealSlots?.length ? entry.mealSlots : (planDay?.slots ?? []);
    const disabledSet = new Set(
      entry?.disabledSlotIds ?? planDay?.disabledSlotIds ?? []
    );
    const daySlots = disabledSet.size > 0
      ? rawSlots.filter((s) => !disabledSet.has(s.slotId))
      : rawSlots;
    const hasEntrySlots = Boolean(entry?.mealSlots && entry.mealSlots.length > 0);
    if (daySlots.length > 0 && !comp && (hasEntrySlots || !entry?.plannedTitle)) {
      for (const slot of daySlots) {
        const slotKey = (slot.slotId || slot.id || 'slot').replace(/[^a-zA-Z0-9_-]/g, '');
        const [sh, sm] = parseClockTime(slot.time, slot.slotId === 'morning' ? 8 : slot.slotId === 'midday' ? 12 : 18);
        const slotDur = Math.max(10, slot.prepMinutes || 20);
        const slotDesc: string[] = [];
        if (slot.whyGoodForSlot) slotDesc.push(slot.whyGoodForSlot);
        const subs = (slot.ingredientDetails ?? [])
          .filter((d) => d.status === 'ersetzt' && d.substituteWith)
          .map((d) => `${d.substituteWith} statt ${d.name}`);
        if (subs.length > 0) slotDesc.push(`Ersatz: ${subs.join('; ')}`);
        if (slot.buyItems?.length) slotDesc.push(`Einkauf: ${slot.buyItems.join(', ')}`);
        if (slot.sourceUrl) slotDesc.push(`Rezept: ${slot.sourceUrl}`);
        if (entry?.note) slotDesc.push(entry.note);
        const summary = `${slot.label}: ${slot.title}`;
        lines.push(
          'BEGIN:VEVENT',
          `UID:sparkueche-meal-${compact}-${slotKey}@local`,
          `DTSTAMP:${dtStamp}`,
          `DTSTART:${formatLocalDateTime(dateIso, sh, sm)}`,
          `DTEND:${formatLocalDateTime(dateIso, sh, sm, slotDur)}`,
          foldIcsLine(`SUMMARY:${escapeIcsText(summary)}`),
          foldIcsLine(`DESCRIPTION:${escapeIcsText(slotDesc.join(' · ') || 'Geplant mit SparKüche.')}`)
        );
        if (includeAlarms && includeCookAlarms) {
          lines.push(...buildIcsValarm('-PT15M', `In 15 Min.: ${summary}`));
        }
        lines.push('END:VEVENT');
      }
    } else {
      const title =
        entry?.plannedTitle ||
        (comp ? `${comp.name}${entry?.freshBase ? ` + ${entry.freshBase}` : ''}` : planDay?.mealTitle || '');
      if (title) {
        const mode = entry?.dayMode ?? 'normal';
        const prefix =
          mode === 'batch'
            ? 'Batch kochen: '
            : mode === 'quick_reheat'
              ? 'Aufwärmen: '
              : mode === 'guests'
                ? `Kochen (${entry?.servings ?? 2} P.): `
                : 'Kochen: ';
        const duration = mode === 'batch' ? 60 : mode === 'quick_reheat' ? 15 : 30;
        const [h, m] = parseClockTime(entry?.cookTime, 18);
        const descParts: string[] = [];
        if (entry) descParts.push(`${entry.servings} ${entry.servings === 1 ? 'Person' : 'Personen'}`);
        if (comp) {
          descParts.push(
            `Aus ${comp.storage === 'freezer' ? 'Gefrierfach' : 'Kühlschrank'} (${comp.containerVolumeMl} ml Dose)`
          );
        }
        if (entry?.freshBase) descParts.push(`Frisch dazu: ${entry.freshBase}`);
        if (entry?.note) descParts.push(entry.note);
        const summary = `${prefix}${title}`;
        lines.push(
          'BEGIN:VEVENT',
          `UID:sparkueche-meal-${compact}@local`,
          `DTSTAMP:${dtStamp}`,
          `DTSTART:${formatLocalDateTime(dateIso, h, m)}`,
          `DTEND:${formatLocalDateTime(dateIso, h, m, duration)}`,
          foldIcsLine(`SUMMARY:${escapeIcsText(summary)}`),
          foldIcsLine(`DESCRIPTION:${escapeIcsText(descParts.join(' · '))}`)
        );
        if (includeAlarms && includeCookAlarms) {
          lines.push(...buildIcsValarm('-PT15M', `In 15 Min.: ${summary}`));
        }
        lines.push('END:VEVENT');
      }
    }

    if (includeShoppingThaw && comp && comp.storage === 'freezer' && (entry?.needsThawReminder ?? true)) {
      const thawIso = addDaysIso(dateIso, -1);
      const thawSummary = `Auftauen für morgen: ${comp.name}`;
      lines.push(
        'BEGIN:VEVENT',
        `UID:sparkueche-thaw-${compact}@local`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART:${formatLocalDateTime(thawIso, 19, 0)}`,
        `DTEND:${formatLocalDateTime(thawIso, 19, 15)}`,
        foldIcsLine(`SUMMARY:${escapeIcsText(thawSummary)}`),
        foldIcsLine(
          `DESCRIPTION:${escapeIcsText(`${entry?.servings ?? 1} Portion(en) (${comp.containerVolumeMl} ml Dose) über Nacht in den Kühlschrank stellen.`)}`
        )
      );
      if (includeAlarms) {
        lines.push(...buildIcsValarm('PT0M', thawSummary));
      }
      lines.push('END:VEVENT');
    }
  }

  lines.push('END:VCALENDAR', '');
  return lines.join('\r\n');
}

export function previewIdentifyAppliance(hint: string): ApplianceIdentifyResult {
  const low = hint.toLowerCase();
  if (low.includes('toast')) {
    return {
      name: 'Toaster',
      category: 'Kleingerät',
      brand: '',
      equipmentKey: 'Toaster',
      confidence: 0.96,
      needsFollowup: false,
      summary: 'Klar als 2-Scheiben-Toaster erkannt — direkt bereit zur Bestätigung.',
      specs: [{ key: 'slots', label: 'Schlitze', value: '2 Scheiben', estimated: true }],
      questions: [],
    };
  }
  if (low.includes('wasser') || low.includes('kettle')) {
    return {
      name: 'Wasserkocher',
      category: 'Kleingerät',
      brand: '',
      equipmentKey: 'Wasserkocher',
      confidence: 0.95,
      needsFollowup: false,
      summary: 'Eindeutig als Wasserkocher erkannt.',
      specs: [{ key: 'capacity_l', label: 'Fassungsvermögen', value: '1,7 L', estimated: true }],
      questions: [],
    };
  }
  if (low.includes('air') || low.includes('frit') || low.includes('heißluft')) {
    return {
      name: 'Heißluftfritteuse',
      category: 'Gargerät',
      brand: '',
      equipmentKey: 'Heißluftfritteuse (Airfryer)',
      confidence: 0.89,
      needsFollowup: true,
      summary: 'Als Heißluftfritteuse erkannt — 2 kurze Angaben helfen beim Batch-Kochen.',
      specs: [],
      questions: [
        {
          key: 'capacity_l',
          label: 'Wie groß ist der Korb ungefähr?',
          unit: 'L',
          options: ['3,5 L (kompakt)', '4,5 L', '5,5 L (Standard)', '8 L+ (Dual-Zone)'],
          estimatedValue: '5,5 L (Standard)',
          helpText: 'Bestimmt, wie viele Portionen gleichzeitig knusprig werden.',
        },
        {
          key: 'drawers',
          label: 'Eine Kammer oder zwei getrennte Zonen?',
          options: ['1 Korb', '2 Zonen'],
          estimatedValue: '1 Korb',
        },
      ],
    };
  }
  if (low.includes('reis') || low.includes('rice')) {
    return {
      name: 'Reiskocher',
      category: 'Gargerät',
      brand: '',
      equipmentKey: 'Reiskocher',
      confidence: 0.9,
      needsFollowup: true,
      summary: 'Als Reiskocher erkannt — Größe und Warmhaltefunktion sind hilfreich für frische Beilagen.',
      specs: [],
      questions: [
        {
          key: 'capacity_l',
          label: 'Fassungsvermögen (ungefähr)?',
          unit: 'L',
          options: ['0,6 L (1–2 P.)', '1,0 L (2–4 P.)', '1,5 L+'],
          estimatedValue: '0,6 L (1–2 P.)',
        },
        {
          key: 'steamer',
          label: 'Ist ein Dampfgar-Einsatz dabei?',
          options: ['Ja', 'Nein'],
          estimatedValue: 'Ja',
        },
      ],
    };
  }
  return {
    name: 'Großer Kochtopf',
    category: 'Kochgeschirr',
    brand: '',
    equipmentKey: 'Großer Kochtopf',
    confidence: 0.86,
    needsFollowup: true,
    summary: 'Als Kochtopf erkannt — Volumen hilft, Batch-Soßen genau in deine 500-ml-Dosen zu planen.',
    specs: [],
    questions: [
      {
        key: 'capacity_l',
        label: 'Wie viel Liter passen ungefähr in den Topf?',
        unit: 'L',
        options: ['1,5 L (klein)', '2,5–3 L (mittel)', '4–5 L (Batch-geeignet)', '6 L+ (groß)'],
        estimatedValue: '4–5 L (Batch-geeignet)',
        helpText: '4–5 L reichen bequem für 4–6 Portionen Pasta-Soße oder Eintopf.',
      },
      {
        key: 'diameter_cm',
        label: 'Ungefährer Durchmesser?',
        unit: 'cm',
        options: ['16 cm', '20 cm', '24 cm', '28 cm'],
        estimatedValue: '24 cm',
      },
      {
        key: 'oven_safe',
        label: 'Ist der Topf inkl. Griffe ofenfest?',
        options: ['Ja', 'Nein'],
        estimatedValue: 'Nein',
      },
    ],
  };
}
