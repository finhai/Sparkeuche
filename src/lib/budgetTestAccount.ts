import { resolveIngredientIconKey } from './domain';
import { createInitialState, RECIPE_CATALOG } from './seedData';
import type {
  AppState,
  InventoryItem,
  MealPlanDay,
  PlannedMealSlot,
  StorageLocation,
} from './types';

export const TEST_MODE_FLAG_KEY = 'sparkueche_test_mode_v1';
export const REAL_BACKUP_STORAGE_KEY = 'sparkueche_real_backup_v1';

const GERMAN_WEEKDAYS = [
  'Sonntag',
  'Montag',
  'Dienstag',
  'Mittwoch',
  'Donnerstag',
  'Freitag',
  'Samstag',
] as const;

function parseIsoParts(iso: string): { y: number; m: number; d: number } {
  const clean = (iso || '').slice(0, 10);
  const parts = clean.split('-').map((n) => Number.parseInt(n, 10));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return { y: parts[0], m: parts[1], d: parts[2] };
  }
  const now = new Date();
  return { y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() };
}

function formatUtcIso(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(baseIso: string, offsetDays: number): string {
  const { y, m, d } = parseIsoParts(baseIso);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  return formatUtcIso(dt);
}

function weekdayLabel(iso: string): string {
  const { y, m, d } = parseIsoParts(iso);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return GERMAN_WEEKDAYS[dt.getUTCDay()];
}

function shiftMonthIso(baseIso: string, monthsBack: number, desiredDay: number): string {
  const { y, m, d } = parseIsoParts(baseIso);
  const target = new Date(Date.UTC(y, m - 1 - monthsBack, 1));
  const ty = target.getUTCFullYear();
  const tm = target.getUTCMonth();
  const maxDayInMonth = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  const cappedMax = monthsBack === 0 ? Math.min(d, maxDayInMonth) : maxDayInMonth;
  const finalDay = Math.max(1, Math.min(desiredDay, cappedMax));
  return formatUtcIso(new Date(Date.UTC(ty, tm, finalDay)));
}

function getIsoWeekKey(baseIso: string): string {
  const { y, m, d } = parseIsoParts(baseIso);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((dt.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function isBudgetTestModeActive(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(TEST_MODE_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

export function setBudgetTestModeActive(active: boolean): void {
  try {
    if (typeof window === 'undefined') return;
    if (active) {
      window.localStorage.setItem(TEST_MODE_FLAG_KEY, '1');
    } else {
      window.localStorage.removeItem(TEST_MODE_FLAG_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function hasRealStateBackup(): boolean {
  try {
    return typeof window !== 'undefined' && Boolean(window.localStorage.getItem(REAL_BACKUP_STORAGE_KEY));
  } catch {
    return false;
  }
}

/**
 * Saves the user's real local state before entering test mode.
 * Never overwrites an existing backup while test mode is already active.
 */
export function backupRealStateBeforeTestMode(state: AppState): boolean {
  try {
    if (typeof window === 'undefined') return false;
    if (isBudgetTestModeActive() && window.localStorage.getItem(REAL_BACKUP_STORAGE_KEY)) {
      return true;
    }
    window.localStorage.setItem(REAL_BACKUP_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function loadRealStateBackup(): Partial<AppState> | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(REAL_BACKUP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppState>;
    if (parsed && Array.isArray(parsed.inventory) && parsed.preferences && parsed.budgetLimits) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearRealStateBackup(): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.removeItem(REAL_BACKUP_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function mkTestItem(
  todayIso: string,
  id: string,
  name: string,
  quantity: number,
  amount: string,
  category: InventoryItem['category'],
  expiresInDays: number,
  shelfLifeDays: number,
  extra: {
    storageLocation: StorageLocation;
    store: string;
    priceEur: number;
    addedDaysAgo?: number;
    tags?: string[];
    stock?: InventoryItem['stock'];
    notes?: string;
  }
): InventoryItem {
  const status: InventoryItem['status'] =
    expiresInDays <= 2
      ? 'Kritisch (1-2 Tage)'
      : expiresInDays <= 7
        ? 'Bald (diese Woche)'
        : 'Vorrat (haltbar)';

  return {
    id,
    name,
    quantity,
    amount,
    category,
    status,
    shelfLifeDays,
    expiresAt: addDaysIso(todayIso, expiresInDays),
    iconKey: resolveIngredientIconKey(name),
    photoVerified: true,
    addedAt: addDaysIso(todayIso, -(extra.addedDaysAgo ?? 4)),
    storageLocation: extra.storageLocation,
    store: extra.store,
    priceEur: extra.priceEur,
    ...(extra.tags ? { tags: extra.tags } : {}),
    ...(extra.stock ? { stock: extra.stock } : {}),
    ...(extra.notes ? { notes: extra.notes } : {}),
  };
}

function mkSlot(
  id: string,
  slotType: PlannedMealSlot['slotType'],
  title: string,
  prepMinutes: number,
  estimatedCostEur: number,
  storeHint: string,
  usedFromPantry: string[],
  buyItems: string[],
  whyGoodForSlot: string,
  steps: string[]
): PlannedMealSlot {
  const label =
    slotType === 'breakfast' ? 'Frühstück' : slotType === 'lunch' ? 'Mittagessen' : 'Abendessen';
  const time =
    slotType === 'breakfast' ? '07:45' : slotType === 'lunch' ? '12:30' : '18:30';
  const iconKey: PlannedMealSlot['iconKey'] =
    slotType === 'breakfast' ? 'coffee' : slotType === 'lunch' ? 'utensils' : 'moon';
  return {
    id,
    slotId: slotType,
    slotType,
    label,
    time,
    iconKey,
    title,
    prepTime: `${prepMinutes} Min.`,
    prepMinutes,
    servings: 1,
    estimatedCostEur,
    storeHint,
    whyGoodForSlot,
    usedFromPantry,
    buyItems,
    steps,
  };
}

/**
 * Generates an isolated, realistic tight-budget German test household dataset
 * anchored dynamically to `todayIso` so expiry alerts, weekly offers, budgets,
 * savings, and meal plans are immediately ready to test at €0 cost.
 */
export function buildBudgetTestState(todayIso: string): AppState {
  const safeToday = (todayIso || '').slice(0, 10) || '2026-12-21';
  const base = createInitialState();
  const weekKey = getIsoWeekKey(safeToday);

  const inventory: InventoryItem[] = [
    // Urgent / critical items (1-2 days) — ideal for rescue cooking & Undo/Redo
    mkTestItem(safeToday, 'test-inv-1', 'Babyspinat', 1, '125 g (¾ voll)', 'Frisch & Gemüse', 1, 4, {
      storageLocation: 'Kühlschrank',
      store: 'Aldi Süd',
      priceEur: 1.19,
      addedDaysAgo: 3,
      tags: ['Spar-Rettung'],
      stock: {
        packSize: 125,
        packUnit: 'g',
        sealedCount: 0,
        openUnits: [{ id: 'open-spinat', remainingAmount: 95, unit: 'g', fillPercent: 75, openedAt: addDaysIso(safeToday, -1), expiresAt: addDaysIso(safeToday, 1) }],
        shelfLifeAfterOpenDays: 2,
      },
    }),
    mkTestItem(safeToday, 'test-inv-2', 'Naturjoghurt 3,5 %', 1, '500 g (½ voll)', 'Kühlung (Milch/Fleisch/Tofu)', 1, 14, {
      storageLocation: 'Kühlschrank',
      store: 'Lidl',
      priceEur: 0.89,
      addedDaysAgo: 6,
      stock: {
        packSize: 500,
        packUnit: 'g',
        sealedCount: 0,
        openUnits: [{ id: 'open-joghurt', remainingAmount: 280, unit: 'g', fillPercent: 56, openedAt: addDaysIso(safeToday, -3), expiresAt: addDaysIso(safeToday, 1) }],
        shelfLifeAfterOpenDays: 4,
      },
    }),
    mkTestItem(safeToday, 'test-inv-3', 'Frischkäse Natur', 1, '200 g (½ voll)', 'Kühlung (Milch/Fleisch/Tofu)', 2, 14, {
      storageLocation: 'Kühlschrank',
      store: 'Penny',
      priceEur: 1.09,
      addedDaysAgo: 5,
      stock: {
        packSize: 200,
        packUnit: 'g',
        sealedCount: 0,
        openUnits: [{ id: 'open-frischkaese', remainingAmount: 100, unit: 'g', fillPercent: 50, openedAt: addDaysIso(safeToday, -2), expiresAt: addDaysIso(safeToday, 2) }],
        shelfLifeAfterOpenDays: 4,
      },
    }),
    mkTestItem(safeToday, 'test-inv-4', 'Toastbrot Vollkorn', 1, '500 g (½ voll)', 'Backwaren & Sonstiges', 2, 7, {
      storageLocation: 'Vorratsschrank',
      store: 'Aldi Süd',
      priceEur: 0.99,
      addedDaysAgo: 4,
      stock: {
        packSize: 500,
        packUnit: 'g',
        sealedCount: 0,
        openUnits: [{ id: 'open-toast', remainingAmount: 240, unit: 'g', fillPercent: 48, openedAt: addDaysIso(safeToday, -2), expiresAt: addDaysIso(safeToday, 2) }],
      },
    }),
    // Soon expiring (4-6 days) — great for single-piece consumption & Undo/Redo
    mkTestItem(safeToday, 'test-inv-5', 'Freilandeier (Gr. M)', 6, '6 Stk.', 'Kühlung (Milch/Fleisch/Tofu)', 5, 21, {
      storageLocation: 'Kühlschrank',
      store: 'Lidl',
      priceEur: 1.99,
      addedDaysAgo: 4,
      notes: 'Einzeln entnehmen testen (Undo/Redo aktiv).',
      stock: {
        packSize: 10,
        packUnit: 'stk',
        sealedCount: 0,
        openUnits: [{ id: 'open-eier', remainingAmount: 6, unit: 'stk', fillPercent: 60, openedAt: addDaysIso(safeToday, -3), expiresAt: addDaysIso(safeToday, 5) }],
      },
    }),
    mkTestItem(safeToday, 'test-inv-6', 'Champignons braun', 1, '400 g', 'Frisch & Gemüse', 4, 6, {
      storageLocation: 'Kühlschrank',
      store: 'Lidl',
      priceEur: 1.49,
      addedDaysAgo: 2,
    }),
    mkTestItem(safeToday, 'test-inv-7', 'Möhren', 1, '1 kg', 'Frisch & Gemüse', 6, 14, {
      storageLocation: 'Obst & Gemüse',
      store: 'Penny',
      priceEur: 0.99,
      addedDaysAgo: 3,
    }),
    mkTestItem(safeToday, 'test-inv-8', 'Räuchertofu', 1, '200 g', 'Kühlung (Milch/Fleisch/Tofu)', 6, 18, {
      storageLocation: 'Kühlschrank',
      store: 'Aldi Süd',
      priceEur: 1.49,
      addedDaysAgo: 5,
      tags: ['Vegan', 'Budget-Protein'],
    }),
    mkTestItem(safeToday, 'test-inv-9', 'Zitronen', 2, '2 Stk.', 'Frisch & Gemüse', 16, 21, {
      storageLocation: 'Obst & Gemüse',
      store: 'Penny',
      priceEur: 0.69,
      addedDaysAgo: 3,
    }),
    // Long-lasting budget staples
    mkTestItem(safeToday, 'test-inv-10', 'Haferflocken zart', 1, '500 g (¾ voll)', 'Trocken & Konserven', 180, 240, {
      storageLocation: 'Vorratsschrank',
      store: 'Lidl',
      priceEur: 0.79,
      addedDaysAgo: 12,
      tags: ['Basisvorrat'],
      stock: {
        packSize: 500,
        packUnit: 'g',
        sealedCount: 0,
        openUnits: [{ id: 'open-hafer', remainingAmount: 360, unit: 'g', fillPercent: 72 }],
      },
    }),
    mkTestItem(safeToday, 'test-inv-11', 'Rote Linsen', 1, '500 g', 'Trocken & Konserven', 260, 365, {
      storageLocation: 'Vorratsschrank',
      store: 'Aldi Süd',
      priceEur: 1.49,
      addedDaysAgo: 14,
      tags: ['Vegan', 'Budget-Protein'],
    }),
    mkTestItem(safeToday, 'test-inv-12', 'Kichererbsen (Dose)', 2, '400 g', 'Trocken & Konserven', 420, 720, {
      storageLocation: 'Vorratsschrank',
      store: 'Penny',
      priceEur: 0.69,
      addedDaysAgo: 18,
      tags: ['Vegan', 'Vorratspack'],
    }),
    mkTestItem(safeToday, 'test-inv-13', 'Spaghetti', 2, '500 g', 'Trocken & Konserven', 340, 540, {
      storageLocation: 'Vorratsschrank',
      store: 'Aldi Süd',
      priceEur: 0.79,
      addedDaysAgo: 10,
      tags: ['Basisvorrat'],
    }),
    mkTestItem(safeToday, 'test-inv-14', 'Jasminreis', 1, '1 kg', 'Trocken & Konserven', 300, 365, {
      storageLocation: 'Vorratsschrank',
      store: 'Lidl',
      priceEur: 1.69,
      addedDaysAgo: 16,
      tags: ['Basisvorrat'],
    }),
    mkTestItem(safeToday, 'test-inv-15', 'Speisekartoffeln festkochend', 1, '2,5 kg', 'Frisch & Gemüse', 24, 30, {
      storageLocation: 'Keller / Abstellraum',
      store: 'Penny',
      priceEur: 1.79,
      addedDaysAgo: 5,
      tags: ['Basisvorrat'],
    }),
    mkTestItem(safeToday, 'test-inv-16', 'Passierte Tomaten', 3, '500 g', 'Trocken & Konserven', 380, 540, {
      storageLocation: 'Vorratsschrank',
      store: 'Penny',
      priceEur: 0.65,
      addedDaysAgo: 11,
      tags: ['Basisvorrat'],
    }),
    mkTestItem(safeToday, 'test-inv-17', 'Tomatenmark', 1, '200 g (½ voll)', 'Trocken & Konserven', 45, 240, {
      storageLocation: 'Kühlschrank',
      store: 'Aldi Süd',
      priceEur: 0.89,
      addedDaysAgo: 9,
      stock: {
        packSize: 200,
        packUnit: 'g',
        sealedCount: 0,
        openUnits: [{ id: 'open-tm', remainingAmount: 100, unit: 'g', fillPercent: 50 }],
      },
    }),
    mkTestItem(safeToday, 'test-inv-18', 'Zwiebeln gelb', 1, '1 kg', 'Frisch & Gemüse', 30, 35, {
      storageLocation: 'Keller / Abstellraum',
      store: 'Lidl',
      priceEur: 1.19,
      addedDaysAgo: 4,
      tags: ['Basisvorrat'],
    }),
    mkTestItem(safeToday, 'test-inv-19', 'Knoblauch', 2, '1 Knolle', 'Frisch & Gemüse', 40, 45, {
      storageLocation: 'Keller / Abstellraum',
      store: 'Aldi Süd',
      priceEur: 0.89,
      addedDaysAgo: 7,
      tags: ['Basisvorrat'],
    }),
    mkTestItem(safeToday, 'test-inv-20', 'Weizenmehl Type 405', 1, '1 kg', 'Trocken & Konserven', 240, 365, {
      storageLocation: 'Vorratsschrank',
      store: 'Penny',
      priceEur: 0.69,
      addedDaysAgo: 20,
      tags: ['Basisvorrat'],
    }),
    // Freezer rescue items
    mkTestItem(safeToday, 'test-inv-21', 'TK-Erbsen', 1, '450 g (¾ voll)', 'Tiefkühl', 180, 270, {
      storageLocation: 'Gefrierfach',
      store: 'Lidl',
      priceEur: 0.99,
      addedDaysAgo: 15,
      stock: {
        packSize: 450,
        packUnit: 'g',
        sealedCount: 0,
        openUnits: [{ id: 'open-erbsen', remainingAmount: 340, unit: 'g', fillPercent: 75 }],
      },
    }),
    mkTestItem(safeToday, 'test-inv-22', 'TK-Brokkoli', 1, '750 g', 'Tiefkühl', 200, 300, {
      storageLocation: 'Gefrierfach',
      store: 'Aldi Süd',
      priceEur: 1.49,
      addedDaysAgo: 12,
    }),
    // Everyday German household dairy, fresh produce, liquids, condiments & drugstore items
    mkTestItem(safeToday, 'test-inv-23', 'Vollmilch 3,5 %', 1, '1 l (¾ voll)', 'Kühlung (Milch/Fleisch/Tofu)', 3, 7, {
      storageLocation: 'Kühlschrank',
      store: 'Aldi Süd',
      priceEur: 1.09,
      addedDaysAgo: 2,
      tags: ['Basisvorrat'],
      stock: {
        packSize: 1000,
        packUnit: 'ml',
        sealedCount: 0,
        openUnits: [{ id: 'open-milch', remainingAmount: 750, unit: 'ml', fillPercent: 75 }],
      },
    }),
    mkTestItem(safeToday, 'test-inv-24', 'Hafermilch Barista', 2, '1 l', 'Kühlung (Milch/Fleisch/Tofu)', 90, 120, {
      storageLocation: 'Vorratsschrank',
      store: 'Lidl',
      priceEur: 1.29,
      addedDaysAgo: 8,
      tags: ['Basisvorrat', 'Vegan'],
    }),
    mkTestItem(safeToday, 'test-inv-25', 'Deutsche Markenbutter', 1, '250 g (½ voll)', 'Kühlung (Milch/Fleisch/Tofu)', 12, 28, {
      storageLocation: 'Kühlschrank',
      store: 'Rewe',
      priceEur: 2.19,
      addedDaysAgo: 6,
      tags: ['Basisvorrat'],
    }),
    mkTestItem(safeToday, 'test-inv-26', 'Gouda jung (Scheiben)', 1, '8 Scheiben', 'Kühlung (Milch/Fleisch/Tofu)', 7, 18, {
      storageLocation: 'Kühlschrank',
      store: 'Aldi Süd',
      priceEur: 1.79,
      addedDaysAgo: 4,
      tags: ['Basisvorrat'],
    }),
    mkTestItem(safeToday, 'test-inv-27', 'Eisbergsalat', 1, '1 Kopf', 'Frisch & Gemüse', 4, 7, {
      storageLocation: 'Obst & Gemüse',
      store: 'Lidl',
      priceEur: 1.29,
      addedDaysAgo: 2,
    }),
    mkTestItem(safeToday, 'test-inv-28', 'Frischer Schnittlauch', 1, '1 Bund', 'Frisch & Gemüse', 3, 5, {
      storageLocation: 'Kühlschrank',
      store: 'Rewe',
      priceEur: 0.99,
      addedDaysAgo: 2,
    }),
    mkTestItem(safeToday, 'test-inv-29', 'Strauchtomaten', 1, '500 g', 'Frisch & Gemüse', 4, 7, {
      storageLocation: 'Obst & Gemüse',
      store: 'Penny',
      priceEur: 1.49,
      addedDaysAgo: 2,
    }),
    mkTestItem(safeToday, 'test-inv-30', 'Salatgurke', 1, '1 Stk.', 'Frisch & Gemüse', 5, 7, {
      storageLocation: 'Obst & Gemüse',
      store: 'Aldi Süd',
      priceEur: 0.79,
      addedDaysAgo: 2,
    }),
    mkTestItem(safeToday, 'test-inv-31', 'Äpfel Elstar', 1, '1 kg', 'Frisch & Gemüse', 21, 28, {
      storageLocation: 'Obst & Gemüse',
      store: 'Lidl',
      priceEur: 1.99,
      addedDaysAgo: 4,
      tags: ['Basisvorrat'],
    }),
    mkTestItem(safeToday, 'test-inv-32', 'Bananen', 5, '1 Stk.', 'Frisch & Gemüse', 3, 6, {
      storageLocation: 'Obst & Gemüse',
      store: 'Aldi Süd',
      priceEur: 1.29,
      addedDaysAgo: 3,
    }),
    mkTestItem(safeToday, 'test-inv-33', 'Bauernbrot / Mischbrot', 1, '500 g (½ voll)', 'Backwaren & Sonstiges', 3, 5, {
      storageLocation: 'Vorratsschrank',
      store: 'Edeka',
      priceEur: 2.49,
      addedDaysAgo: 2,
    }),
    mkTestItem(safeToday, 'test-inv-34', 'Rapsöl', 1, '1 l (¾ voll)', 'Trocken & Konserven', 220, 365, {
      storageLocation: 'Vorratsschrank',
      store: 'Lidl',
      priceEur: 1.59,
      addedDaysAgo: 30,
      tags: ['Basisvorrat'],
    }),
    mkTestItem(safeToday, 'test-inv-35', 'Olivenöl nativ extra', 1, '500 ml (½ voll)', 'Trocken & Konserven', 200, 365, {
      storageLocation: 'Vorratsschrank',
      store: 'Edeka',
      priceEur: 5.99,
      addedDaysAgo: 45,
      tags: ['Basisvorrat'],
    }),
    mkTestItem(safeToday, 'test-inv-36', 'Kikkoman Sojasauce', 1, '250 ml (½ voll)', 'Asia / Spezial', 240, 365, {
      storageLocation: 'Kühlschrank',
      store: 'Rewe',
      priceEur: 3.49,
      addedDaysAgo: 22,
      tags: ['Asiatisch'],
    }),
    mkTestItem(safeToday, 'test-inv-37', "Bautz'ner Senf mittelscharf", 1, '200 ml (½ voll)', 'Trocken & Konserven', 150, 270, {
      storageLocation: 'Kühlschrank',
      store: 'Penny',
      priceEur: 0.89,
      addedDaysAgo: 18,
      tags: ['Basisvorrat'],
    }),
    mkTestItem(safeToday, 'test-inv-38', 'Gemüsebrühe gekörnt', 1, '140 g (¾ voll)', 'Trocken & Konserven', 260, 365, {
      storageLocation: 'Gewürzregal',
      store: 'Aldi Süd',
      priceEur: 0.99,
      addedDaysAgo: 20,
      tags: ['Basisvorrat'],
    }),
    mkTestItem(safeToday, 'test-inv-39', 'Filterkaffee', 1, '500 g (¾ voll)', 'Trocken & Konserven', 150, 240, {
      storageLocation: 'Vorratsschrank',
      store: 'Aldi Süd',
      priceEur: 5.49,
      addedDaysAgo: 10,
      tags: ['Basisvorrat'],
    }),
    mkTestItem(safeToday, 'test-inv-40', 'Apfelsaft naturtrüb', 1, '1 l', 'Getränke', 110, 180, {
      storageLocation: 'Vorratsschrank',
      store: 'Aldi Süd',
      priceEur: 1.39,
      addedDaysAgo: 9,
    }),
    mkTestItem(safeToday, 'test-inv-41', 'Küchenrolle', 4, '1 Rolle', 'Haushalt & Drogerie', 900, 1825, {
      storageLocation: 'Keller / Abstellraum',
      store: 'dm',
      priceEur: 2.45,
      addedDaysAgo: 14,
      tags: ['Basisvorrat'],
    }),
    mkTestItem(safeToday, 'test-inv-42', 'Spülmaschinentabs', 40, '1 Tab', 'Haushalt & Drogerie', 700, 1095, {
      storageLocation: 'Vorratsschrank',
      store: 'dm',
      priceEur: 4.45,
      addedDaysAgo: 21,
    }),
    mkTestItem(safeToday, 'test-inv-43', 'Spülmittel Classic', 1, '500 ml (½ voll)', 'Haushalt & Drogerie', 700, 1095, {
      storageLocation: 'Vorratsschrank',
      store: 'dm',
      priceEur: 0.95,
      addedDaysAgo: 19,
    }),
    mkTestItem(safeToday, 'test-inv-44', 'Vollwaschmittel flüssig', 1, '1,1 l (¾ voll)', 'Haushalt & Drogerie', 700, 1095, {
      storageLocation: 'Keller / Abstellraum',
      store: 'dm',
      priceEur: 3.95,
      addedDaysAgo: 25,
    }),
  ];

  // Build 7 varied, delicious low-budget days anchored to todayIso
  const mealDaySpecs: Array<{
    offset: number;
    title: string;
    prepMinutes: number;
    cost: number;
    storeHint: string;
    used: string[];
    buy: string[];
    breakfast: string;
    breakfastCost: number;
    breakfastUsed: string[];
    breakfastBuy: string[];
    breakfastWhy: string;
    breakfastSteps: string[];
    why: string;
    steps: string[];
  }> = [
    {
      offset: -1,
      title: 'Cremige Spinat-Frischkäse-Spaghetti mit Zitrone',
      prepMinutes: 18,
      cost: 0,
      storeHint: 'Vorrat',
      used: ['Babyspinat', 'Frischkäse Natur', 'Spaghetti', 'Knoblauch', 'Zitronen'],
      buy: [],
      breakfast: 'Warmes Zimt-Hafer-Porridge mit Joghurt',
      breakfastCost: 0,
      breakfastUsed: ['Haferflocken', 'Naturjoghurt', 'Vollmilch'],
      breakfastBuy: [],
      breakfastWhy: 'Warmes, günstiges Frühstück aus dem Vorrat — sättigt den ganzen Vormittag.',
      breakfastSteps: [
        'Haferflocken mit Milch und einer Prise Zimt im Topf 5 Min. cremig köcheln.',
        'In eine Schüssel füllen und mit einem Klecks Naturjoghurt servieren.',
      ],
      why: 'Gestern gekocht — rettete offenen Babyspinat, Frischkäse und Joghurt (0 € Zusatzkauf).',
      steps: [
        'Spaghetti in Salzwasser al dente kochen, etwas Kochwasser auffangen.',
        'Knoblauch kurz anschwitzen, Babyspinat zusammenfallen lassen.',
        'Frischkäse mit Kochwasser cremig rühren, Zitronenabrieb & Nudeln unterheben.',
      ],
    },
    {
      offset: 0,
      title: 'Rote-Linsen-Kokos-Curry mit Jasminreis',
      prepMinutes: 25,
      cost: 1.29,
      storeHint: 'Penny',
      used: ['Rote Linsen', 'Möhren', 'Zwiebeln gelb', 'Knoblauch', 'Tomatenmark', 'Jasminreis'],
      buy: ['Kokosmilch (400 ml)'],
      breakfast: 'Vollkorn-Toast mit Rührei & Schnittlauch',
      breakfastCost: 0,
      breakfastUsed: ['Toastbrot Vollkorn', 'Freilandeier (Gr. M)', 'Vollmilch'],
      breakfastBuy: [],
      breakfastWhy: 'Schneller Protein-Start aus dem Vorrat — unter 0,60 € pro Portion und in 10 Min. fertig.',
      breakfastSteps: [
        'Vollkorn-Toast knusprig toasten.',
        '2 Eier mit einem Schuss Milch, Salz und Pfeffer verquirlen.',
        'In wenig Öl bei mittlerer Hitze stocken lassen, auf dem Toast anrichten und garnieren.',
      ],
      why: 'Indisches One-Pot-Curry — ca. 1,10 € pro Portion und perfekt zum Vorkochen.',
      steps: [
        'Zwiebel, Knoblauch und gewürfelte Möhren mit Tomatenmark anrösten.',
        'Rote Linsen waschen, mit Wasser & Kokosmilch ca. 15 Min. köcheln.',
        'Parallel Jasminreis garen und kräftig mit Curry, Salz und Zitrone abschmecken.',
      ],
    },
    {
      offset: 1,
      title: 'Knusprige Räuchertofu-Gemüsepfanne (Asiatisch)',
      prepMinutes: 20,
      cost: 1.19,
      storeHint: 'Lidl',
      used: ['Räuchertofu', 'TK-Brokkoli', 'Möhren', 'Knoblauch'],
      buy: ['Sojasauce (Flasche)'],
      breakfast: 'Joghurt-Bowl mit Haferflocken & Apfel',
      breakfastCost: 0.45,
      breakfastUsed: ['Naturjoghurt', 'Haferflocken'],
      breakfastBuy: ['Äpfel (1 Stk.)'],
      breakfastWhy: 'Frische Bowl, verbraucht offenen Joghurt rechtzeitig und kostet kaum etwas.',
      breakfastSteps: [
        'Apfel waschen, entkernen und in kleine Stücke schneiden.',
        'Naturjoghurt in eine Schüssel geben, mit Haferflocken und Apfelstücken toppen.',
      ],
      why: 'Proteinreich, knackiges Gemüse und bringt fernöstliche Abwechslung in die Woche.',
      steps: [
        'Räuchertofu würfeln und in wenig Öl kross anbraten.',
        'TK-Brokkoli & dünne Möhrenscheiben zugeben, 6–8 Min. bissfest garen.',
        'Mit Knoblauch, Sojasauce und etwas Stärke abbinden.',
      ],
    },
    {
      offset: 2,
      title: 'Deftige Bauerkartoffel-Champignon-Pfanne mit Spiegelei',
      prepMinutes: 26,
      cost: 0,
      storeHint: 'Vorrat',
      used: ['Speisekartoffeln festkochend', 'Champignons braun', 'Zwiebeln gelb', 'Freilandeier (Gr. M)'],
      buy: [],
      breakfast: 'Herzhafte Hafer-Bratlinge mit Kräuterquark',
      breakfastCost: 0.69,
      breakfastUsed: ['Haferflocken', 'Freilandeier (Gr. M)', 'Zwiebeln gelb'],
      breakfastBuy: ['Speisequark (250 g)'],
      breakfastWhy: 'Herzhafte Alternative zum süßen Frühstück — knusprig, sättigend und günstig.',
      breakfastSteps: [
        'Haferflocken mit Ei, fein gewürfelter Zwiebel, Salz und Pfeffer zu einer Masse verrühren.',
        'Kleine Taler formen und in der Pfanne beidseitig goldbraun braten.',
        'Quark glattrühren, würzen und dazu servieren.',
      ],
      why: 'Deutsche Hausmannskost aus dem Vorrat — sättigend, günstig und unter 2 €.',
      steps: [
        'Kartoffeln in dünne Scheiben schneiden und goldbraun braten.',
        'Champignons und Zwiebeln zugeben und rösten.',
        'Am Rand 2 Spiegeleier braten und pfeffern.',
      ],
    },
    {
      offset: 3,
      title: 'Orientalischer Kichererbsen-Tomaten-Eintopf (Harissa-Art)',
      prepMinutes: 22,
      cost: 0.65,
      storeHint: 'Penny',
      used: ['Kichererbsen (Dose)', 'Passierte Tomaten', 'Zwiebeln gelb', 'Knoblauch'],
      buy: ['Fladenbrot / Baguette'],
      breakfast: 'Bananen-Pancakes (3 Zutaten)',
      breakfastCost: 0.35,
      breakfastUsed: ['Haferflocken', 'Freilandeier (Gr. M)'],
      breakfastBuy: ['Banane (1 Stk.)'],
      breakfastWhy: 'Fixe Pfannkuchen ohne Zucker — nur 3 Grundzutaten und perfekt als schnelles Frühstück.',
      breakfastSteps: [
        'Banane mit einer Gabel fein zerdrücken.',
        'Mit Ei und Haferflocken zu einem glatten Teig verrühren.',
        'Portionsweise in der Pfanne bei mittlerer Hitze je 2 Min. pro Seite ausbacken.',
      ],
      why: 'Levante-Wärme aus günstigen Konserven — ideal zum Dippen und für die Mittagspause.',
      steps: [
        'Zwiebeln & Knoblauch in Öl glasig dünsten.',
        'Kichererbsen und passierte Tomaten zugeben, 12 Min. einkochen.',
        'Mit Kreuzkümmel, Paprika & Zitronensaft abrunden.',
      ],
    },
    {
      offset: 4,
      title: 'Mexikanische Bohnen-Reis-Burrito-Bowl',
      prepMinutes: 20,
      cost: 1.58,
      storeHint: 'Aldi Süd',
      used: ['Jasminreis', 'Zwiebeln gelb', 'TK-Erbsen', 'Tomatenmark'],
      buy: ['Kidneybohnen (Dose)', 'Mais (Dose)'],
      breakfast: 'Arme Ritter (Toast mit Ei & Zimt)',
      breakfastCost: 0,
      breakfastUsed: ['Toastbrot Vollkorn', 'Freilandeier (Gr. M)', 'Vollmilch'],
      breakfastBuy: [],
      breakfastWhy: 'Clevere Resteverwertung für angebrochenes Toastbrot und offene Milch (0 €).',
      breakfastSteps: [
        'Ei, Milch und eine Prise Zimt in einem tiefen Teller verquirlen.',
        'Toastscheiben kurz darin wenden.',
        'In wenig Öl goldbraun ausbacken und warm genießen.',
      ],
      why: 'Bunte Bowl mit mexikanischen Gewürzen — verbraucht Reste von Toast & Eiern.',
      steps: [
        'Reis garen und warm halten.',
        'Kidneybohnen, Mais und Erbsen mit Zwiebeln & Tomatenmark würzig schwenken.',
        'Alles in einer Schüssel anrichten und mit Zitrone toppen.',
      ],
    },
    {
      offset: 5,
      title: 'Flammkuchen-Toast & Mediterraner Ofen-Gemüseteller',
      prepMinutes: 24,
      cost: 1.49,
      storeHint: 'Lidl',
      used: ['Speisekartoffeln festkochend', 'Möhren', 'Zwiebeln gelb', 'Knoblauch', 'Weizenmehl Type 405'],
      buy: ['Paprika rot (1 Stk.)'],
      breakfast: 'Gemüse-Rührei mit Kräutern',
      breakfastCost: 0,
      breakfastUsed: ['Freilandeier (Gr. M)', 'Zwiebeln gelb', 'Toastbrot Vollkorn'],
      breakfastBuy: [],
      breakfastWhy: 'Proteinreiches Wochenend-Frühstück aus dem Vorrat ohne Einkauf.',
      breakfastSteps: [
        'Zwiebel fein würfeln und kurz in der Pfanne glasig anschwitzen.',
        'Verquirlte Eier mit Salz & Pfeffer zugeben und locker stocken lassen.',
        'Mit geröstetem Vollkorn-Toast und Kräutern servieren.',
      ],
      why: 'Entspanntes Wochenend-Ofengericht: alles auf ein Blech, kaum Abwasch.',
      steps: [
        'Kartoffeln, Möhren, Paprika & Zwiebeln in Spalten schneiden und würzen.',
        'Mit wenig Öl auf dem Blech 22 Min. bei 200 °C rösten.',
        'Knoblauch-Joghurt-Dip dazu anrühren.',
      ],
    },
  ];

  const activeCycleId = 'test-active-cycle';
  const days: MealPlanDay[] = mealDaySpecs.map((spec, idx) => {
    const dateIso = addDaysIso(safeToday, spec.offset);
    const isPastDay = spec.offset < 0;
    return {
      day: weekdayLabel(dateIso),
      dateIso,
      mealTitle: spec.title,
      prepTime: `${spec.prepMinutes} Min.`,
      servings: 1,
      estimatedCostEur: Number((spec.cost + spec.breakfastCost).toFixed(2)),
      storeHint: spec.storeHint,
      usedFromPantry: spec.used,
      buyItems: [...spec.buy, ...spec.breakfastBuy],
      planStatus: 'active',
      planCycleId: activeCycleId,
      note: isPastDay
        ? 'Bereits gestern gegessen (gesperrt).'
        : spec.offset === 0
          ? 'Heute eingeplant — bestätigter aktiver Wochenplan.'
          : undefined,
      slots: [
        {
          ...mkSlot(
            `test-slot-b-${idx}`,
            'breakfast',
            spec.breakfast,
            10,
            spec.breakfastCost,
            spec.breakfastCost > 0 ? 'Lidl' : 'Vorrat',
            spec.breakfastUsed,
            spec.breakfastBuy,
            spec.breakfastWhy,
            spec.breakfastSteps
          ),
          ...(isPastDay ? { consumptionStatus: 'eaten' as const } : {}),
        },
        {
          ...mkSlot(
            `test-slot-d-${idx}`,
            'dinner',
            spec.title,
            spec.prepMinutes,
            spec.cost,
            spec.storeHint,
            spec.used,
            spec.buy,
            spec.why,
            spec.steps
          ),
          ...(isPastDay ? { consumptionStatus: 'eaten' as const } : {}),
        },
      ],
    };
  });

  const plannedTotal = Number(
    days.reduce((sum, day) => sum + day.estimatedCostEur, 0).toFixed(2)
  );

  return {
    ...base,
    inventory,
    inventoryView: 'photos',
    inbox: [
      {
        id: 'test-inbox-lidl',
        scanType: 'receipt',
        sourceLabel: `Lidl Test-Bon · ${safeToday.slice(8, 10)}.${safeToday.slice(5, 7)}.`,
        createdAt: `${safeToday} 17:42`,
        cookingTotalEur: 8.15,
        snacksTotalEur: 1.29,
        otherFoodTotalEur: 0,
        excludedNote: 'Pfand 0,50 € automatisch ausgeschlossen',
        offers: [],
        items: [
          { name: 'Hafermilch Bio', quantity: 2, amount: '1 l', category: 'Kühlung (Milch/Fleisch/Tofu)', shelfLifeDays: 60, priceEur: 1.98 },
          { name: 'Kidneybohnen (Dose)', quantity: 2, amount: '400 g', category: 'Trocken & Konserven', shelfLifeDays: 540, priceEur: 1.38 },
          { name: 'Mais (Dose)', quantity: 1, amount: '285 g', category: 'Trocken & Konserven', shelfLifeDays: 540, priceEur: 0.79 },
          { name: 'Paprika rot', quantity: 1, amount: '500 g', category: 'Frisch & Gemüse', shelfLifeDays: 7, priceEur: 1.49 },
          { name: 'Äpfel Elstar', quantity: 1, amount: '1 kg', category: 'Frisch & Gemüse', shelfLifeDays: 14, priceEur: 1.99 },
          { name: 'Bananen', quantity: 1, amount: '600 g', category: 'Frisch & Gemüse', shelfLifeDays: 5, priceEur: 0.52 },
          { name: 'Knoblauch', quantity: 1, amount: '1 Stk.', category: 'Frisch & Gemüse', shelfLifeDays: 30, priceEur: 0.89 },
          { name: 'Salatgurke', quantity: 1, amount: '', category: 'Frisch & Gemüse', shelfLifeDays: 7, priceEur: 0.79 },
          { name: 'Salzstangen', quantity: 1, amount: '250 g', category: 'Snacks & Süßes', shelfLifeDays: 180, priceEur: 1.29 },
        ],
      },
      {
        id: 'test-inbox-penny',
        scanType: 'receipt',
        sourceLabel: `Penny Test-Bon · ${addDaysIso(safeToday, -1).slice(8, 10)}.${addDaysIso(safeToday, -1).slice(5, 7)}.`,
        createdAt: `${addDaysIso(safeToday, -1)} 11:20`,
        cookingTotalEur: 5.56,
        snacksTotalEur: 0,
        otherFoodTotalEur: 1.99,
        excludedNote: 'Spülmittel 1,99 € separat verbucht',
        offers: [],
        items: [
          { name: 'Kokosmilch', quantity: 2, amount: '400 ml', category: 'Trocken & Konserven', shelfLifeDays: 540, priceEur: 2.58 },
          { name: 'Speisequark Magerstufe', quantity: 1, amount: '250 g', category: 'Kühlung (Milch/Fleisch/Tofu)', shelfLifeDays: 10, priceEur: 0.69 },
          { name: 'Fladenbrot', quantity: 1, amount: '500 g', category: 'Backwaren & Sonstiges', shelfLifeDays: 4, priceEur: 1.19 },
          { name: 'Spülmittel Classic', quantity: 1, amount: '500 ml', category: 'Haushalt & Drogerie', shelfLifeDays: 720, priceEur: 1.99 },
        ],
      },
    ],
    offers: [
      { id: 'test-off-1', store: 'Penny', product: 'Passierte Tomaten Tetra', price: 0.55, originalPrice: 0.85, unit: '500 g', basePrice: '1,10 €/kg', validUntil: addDaysIso(safeToday, 5), offerCategory: 'Kochen', weekKey, iconKey: 'sauce_pot' },
      { id: 'test-off-2', store: 'Penny', product: 'Speisekartoffeln festkochend', price: 1.49, originalPrice: 2.29, unit: '2,5 kg', basePrice: '0,60 €/kg', validUntil: addDaysIso(safeToday, 5), offerCategory: 'Kochen', weekKey, iconKey: 'potato' },
      { id: 'test-off-3', store: 'Aldi Süd', product: 'Bio Natur-Tofu', price: 1.69, originalPrice: 2.19, unit: '400 g', basePrice: '4,23 €/kg', validUntil: addDaysIso(safeToday, 5), offerCategory: 'Kochen', weekKey, iconKey: 'tofu' },
      { id: 'test-off-4', store: 'Aldi Süd', product: 'Rote Linsen', price: 1.29, originalPrice: 1.69, unit: '500 g', basePrice: '2,58 €/kg', validUntil: addDaysIso(safeToday, 5), offerCategory: 'Kochen', weekKey, iconKey: 'legume' },
      { id: 'test-off-5', store: 'Lidl', product: 'Brokkoli frisch', price: 0.89, originalPrice: 1.49, unit: '500 g', basePrice: '1,78 €/kg', validUntil: addDaysIso(safeToday, 4), note: 'Nur mit Lidl Plus', requiresApp: true, appProgram: 'Lidl Plus', nonAppPrice: 1.19, offerCategory: 'Kochen', weekKey, iconKey: 'greens' },
      { id: 'test-off-6', store: 'Lidl', product: 'Haferflocken zart (Aktion)', price: 0.59, originalPrice: 0.79, unit: '500 g', basePrice: '1,18 €/kg', validUntil: addDaysIso(safeToday, 4), offerCategory: 'Kochen', weekKey, iconKey: 'grain' },
      { id: 'test-off-7', store: 'Lidl', product: 'Freilandeier 10er-Pack', price: 1.99, originalPrice: 2.49, unit: '10 Stück', basePrice: '0,20 €/Stk.', validUntil: addDaysIso(safeToday, 4), offerCategory: 'Kochen', weekKey, iconKey: 'egg' },
      { id: 'test-off-8', store: 'Kaufland', product: 'Jasminreis', price: 1.49, originalPrice: 1.99, unit: '1 kg', basePrice: '1,49 €/kg', validUntil: addDaysIso(safeToday, 5), note: 'Mit Kaufland Card', requiresApp: true, appProgram: 'Kaufland Card', offerCategory: 'Kochen', weekKey, iconKey: 'rice' },
      { id: 'test-off-9', store: 'Netto Marken-Discount', product: 'Spaghetti Eigenmarke', price: 0.65, originalPrice: 0.89, unit: '500 g', basePrice: '1,30 €/kg', validUntil: addDaysIso(safeToday, 5), offerCategory: 'Kochen', weekKey, iconKey: 'pasta' },
      { id: 'test-off-10', store: 'Rewe', product: 'Möhren 1 kg Beutel', price: 0.79, originalPrice: 1.29, unit: '1 kg', basePrice: '0,79 €/kg', validUntil: addDaysIso(safeToday, 4), offerCategory: 'Kochen', weekKey, iconKey: 'carrot' },
      { id: 'test-off-11', store: 'dm', product: 'Denkmit Spülmittel', price: 0.95, unit: '500 ml', basePrice: '1,90 €/l', validUntil: addDaysIso(safeToday, 10), offerCategory: 'Haushalt & Reinigung', weekKey, iconKey: 'household' },
      { id: 'test-off-12', store: 'Aldi Süd', product: 'Apfelsaft naturtrüb', price: 1.19, originalPrice: 1.59, unit: '1 l', basePrice: '1,19 €/l', validUntil: addDaysIso(safeToday, 5), offerCategory: 'Snacks & Getränke', weekKey, iconKey: 'drink' },
    ],
    plannedRecipes: [
      {
        id: 'test-plan-1',
        cookDate: safeToday,
        priority: 'hoch',
        recipe: RECIPE_CATALOG[0],
      },
    ],
    cookedRecipes: [
      {
        id: 'test-cook-1',
        cookedAt: addDaysIso(safeToday, -2),
        recipe: RECIPE_CATALOG[3],
        deductedItems: ['Spaghetti', 'Knoblauch'],
      },
    ],
    activeCookRecipeId: 'test-plan-1',
    checkedCookSteps: {},
    mealPlan: {
      weekKey,
      weekSummary:
        'Testkonto Sparwoche (aktiv gestartet): 7 Tage inkl. gestern (gegessen), heute & 5 kommenden Tagen — unter 1,20 € Zusatzkauf pro Tag.',
      detourRecommendation:
        'Ohne Umweg-Kosten: Durch gezielte Penny- & Lidl-Angebote liegt die gesamte Woche inkl. Frühstück deutlich unter deinem 160-€-Monatsziel.',
      estimatedTotalEur: plannedTotal,
      planDaysCount: 7,
      planBudgetEur: 25,
      reviewStatus: 'confirmed',
      confirmedAt: addDaysIso(safeToday, -1),
      days,
    },
    shoppingList: [
      { id: 'test-sh-1', item: 'Kokosmilch 400 ml', baseItem: 'kokosmilch', store: 'Penny', category: 'Trocken & Konserven', offerStore: 'Penny', offerPrice: 1.29, note: 'Wochenplan · Rote-Linsen-Kokos-Curry', checked: true },
      { id: 'test-sh-2', item: 'Passierte Tomaten 500 g', baseItem: 'passierte tomaten', store: 'Penny', category: 'Trocken & Konserven', offerStore: 'Penny', offerPrice: 0.55, note: 'Wochenplan · Kichererbsen-Tomaten-Eintopf', checked: true },
      { id: 'test-sh-3', item: 'Haferflocken zart 500 g', baseItem: 'haferflocken', store: 'Lidl', category: 'Trocken & Konserven', offerStore: 'Lidl', offerPrice: 0.59, note: 'Wochenplan · Joghurt-Bowl', checked: false },
      { id: 'test-sh-4', item: 'Brokkoli frisch 500 g', baseItem: 'brokkoli', store: 'Lidl', category: 'Frisch & Gemüse', offerStore: 'Lidl', offerPrice: 0.89, note: 'Wochenplan · Räuchertofu-Gemüsepfanne', checked: false },
      { id: 'test-sh-5', item: 'Speisequark 250 g', baseItem: 'speisequark', store: 'Aldi Süd', category: 'Kühlung (Milch/Fleisch/Tofu)', note: 'Wochenplan · Hafer-Bratlinge', checked: false },
      { id: 'test-sh-6', item: 'Kidneybohnen 400 g', baseItem: 'kidneybohnen', store: 'Aldi Süd', category: 'Trocken & Konserven', note: 'Wochenplan · Bohnen-Reis-Burrito-Bowl', checked: false },
    ],
    budgetLimits: {
      'Kochen & Grundnahrungsmittel': 160,
      'Snacks, Süßes & Getränke': 20,
      'Auswärts / Bäcker / Sonstiges': 15,
      'Haushalt, Drogerie & Non-Food': 25,
    },
    expenses: [
      // Current month (anchored <= todayIso) — total cooking ~€74.80 / €160
      { id: 'test-exp-1', source: 'Aldi Süd', amountEur: 24.35, budgetCategory: 'Kochen & Grundnahrungsmittel', note: 'Basisvorräte (Reis, Linsen, Pasta)', spentAt: shiftMonthIso(safeToday, 0, 2) },
      { id: 'test-exp-2', source: 'Penny', amountEur: 19.8, budgetCategory: 'Kochen & Grundnahrungsmittel', note: 'Kartoffeln, Tomaten & Möhren', spentAt: shiftMonthIso(safeToday, 0, 6) },
      { id: 'test-exp-3', source: 'Lidl', amountEur: 18.45, budgetCategory: 'Kochen & Grundnahrungsmittel', note: 'Eier, Joghurt & Angebote', spentAt: shiftMonthIso(safeToday, 0, 12) },
      { id: 'test-exp-4', source: 'Aldi Süd', amountEur: 12.2, budgetCategory: 'Kochen & Grundnahrungsmittel', note: 'Frische-Nachkauf', spentAt: shiftMonthIso(safeToday, 0, 18) },
      { id: 'test-exp-5', source: 'Lidl', amountEur: 6.4, budgetCategory: 'Snacks, Süßes & Getränke', note: 'Apfelsaft & Haferkekse', spentAt: shiftMonthIso(safeToday, 0, 9) },
      { id: 'test-exp-6', source: 'Bäcker', amountEur: 4.5, budgetCategory: 'Auswärts / Bäcker / Sonstiges', note: 'Kaffee & Brezel unterwegs', spentAt: shiftMonthIso(safeToday, 0, 14) },
      { id: 'test-exp-7', source: 'dm', amountEur: 7.85, budgetCategory: 'Haushalt, Drogerie & Non-Food', note: 'Spülmittel & Küchenrolle', spentAt: shiftMonthIso(safeToday, 0, 11) },
      // Previous month comparison
      { id: 'test-exp-prev-1', source: 'Aldi Süd', amountEur: 82.4, budgetCategory: 'Kochen & Grundnahrungsmittel', note: 'Vormonat Wocheneinkäufe', spentAt: shiftMonthIso(safeToday, 1, 8) },
      { id: 'test-exp-prev-2', source: 'Penny', amountEur: 59.9, budgetCategory: 'Kochen & Grundnahrungsmittel', note: 'Vormonat Vorrat & Frische', spentAt: shiftMonthIso(safeToday, 1, 21) },
      { id: 'test-exp-prev-3', source: 'Lidl', amountEur: 16.2, budgetCategory: 'Snacks, Süßes & Getränke', note: 'Vormonat Snacks', spentAt: shiftMonthIso(safeToday, 1, 15) },
      { id: 'test-exp-prev-4', source: 'dm', amountEur: 18.4, budgetCategory: 'Haushalt, Drogerie & Non-Food', note: 'Vormonat Drogerie', spentAt: shiftMonthIso(safeToday, 1, 19) },
      // Two months ago comparison
      { id: 'test-exp-old-1', source: 'Lidl', amountEur: 94.1, budgetCategory: 'Kochen & Grundnahrungsmittel', note: 'Vor-Vormonat Einkäufe', spentAt: shiftMonthIso(safeToday, 2, 10) },
      { id: 'test-exp-old-2', source: 'Penny', amountEur: 60.7, budgetCategory: 'Kochen & Grundnahrungsmittel', note: 'Vor-Vormonat Angebote', spentAt: shiftMonthIso(safeToday, 2, 22) },
    ],
    savingsLog: [
      { id: 'test-sav-1', dateIso: shiftMonthIso(safeToday, 0, 3), kind: 'offer_discount', amountEur: 5.4, label: 'Eigenmarken & Wochenrabatte', store: 'Aldi Süd', note: 'Pasta, Linsen & Tofu im Angebot' },
      { id: 'test-sav-2', dateIso: shiftMonthIso(safeToday, 0, 8), kind: 'rescued_food', amountEur: 4.9, label: 'Offenes Gemüse verwertet', note: 'Spinat & Möhren vor Ablauf gekocht' },
      { id: 'test-sav-3', dateIso: shiftMonthIso(safeToday, 0, 13), kind: 'home_cooked', amountEur: 9.8, label: 'Linsencurry vorgekocht statt Lieferdienst', note: '3 Portionen ≈ 1,30 €/Portion' },
      { id: 'test-sav-4', dateIso: shiftMonthIso(safeToday, 0, 18), kind: 'basket_swap', amountEur: 3.8, label: 'Günstigeren Discounter gewählt', store: 'Penny', note: 'Passierte Tomaten & Kartoffeln' },
      { id: 'test-sav-5', dateIso: shiftMonthIso(safeToday, 1, 12), kind: 'home_cooked', amountEur: 21.5, label: 'Batch-Cooking statt Kantine', note: 'Vormonat 2× vorgekocht' },
      { id: 'test-sav-6', dateIso: shiftMonthIso(safeToday, 1, 22), kind: 'offer_discount', amountEur: 11.2, label: 'Vormonat Prospekt-Deals genutzt', store: 'Lidl' },
    ],
    receipts: [
      {
        id: 'test-rcpt-1',
        sourceLabel: 'Aldi Süd · Vorratseinkauf',
        scannedAt: shiftMonthIso(safeToday, 0, 2),
        cookingTotalEur: 24.35,
        snacksTotalEur: 0,
        otherFoodTotalEur: 0,
        excludedNote: 'Pfand 0,25 € ausgeschlossen',
        items: [
          { name: 'Spaghetti', quantity: 2, amount: '500 g', priceEur: 1.58 },
          { name: 'Rote Linsen', quantity: 1, amount: '500 g', priceEur: 1.49 },
          { name: 'Räuchertofu', quantity: 1, amount: '200 g', priceEur: 1.49 },
          { name: 'Babyspinat', quantity: 1, amount: '125 g', priceEur: 1.19 },
        ],
      },
      {
        id: 'test-rcpt-2',
        sourceLabel: 'Lidl · Frische & Eier',
        scannedAt: shiftMonthIso(safeToday, 0, 12),
        cookingTotalEur: 18.45,
        snacksTotalEur: 2.1,
        otherFoodTotalEur: 0,
        excludedNote: 'Tragetasche 0,25 € ausgeschlossen',
        items: [
          { name: 'Freilandeier (Gr. M)', quantity: 1, amount: '10 Stk.', priceEur: 1.99 },
          { name: 'Naturjoghurt 3,5 %', quantity: 1, amount: '500 g', priceEur: 0.89 },
          { name: 'Champignons braun', quantity: 1, amount: '400 g', priceEur: 1.49 },
          { name: 'Jasminreis', quantity: 1, amount: '1 kg', priceEur: 1.69 },
        ],
      },
      {
        id: 'test-rcpt-3',
        sourceLabel: 'Penny · Vormonat',
        scannedAt: shiftMonthIso(safeToday, 1, 21),
        cookingTotalEur: 59.9,
        snacksTotalEur: 4.5,
        otherFoodTotalEur: 0,
        excludedNote: 'Keine Non-Food-Artikel',
        items: [
          { name: 'Passierte Tomaten', quantity: 4, amount: '500 g', priceEur: 2.6 },
          { name: 'Speisekartoffeln festkochend', quantity: 1, amount: '2,5 kg', priceEur: 1.79 },
        ],
      },
    ],
    stapleRules: [
      { id: 'test-st-1', name: 'Freilandeier', minQuantity: 4, defaultAmount: '10 Stk.', category: 'Kühlung (Milch/Fleisch/Tofu)', preferredStore: 'Lidl', enabled: true },
      { id: 'test-st-2', name: 'Haferflocken', minQuantity: 1, defaultAmount: '500 g', category: 'Trocken & Konserven', preferredStore: 'Lidl', enabled: true },
      { id: 'test-st-3', name: 'Spaghetti', minQuantity: 1, defaultAmount: '500 g', category: 'Trocken & Konserven', preferredStore: 'Aldi Süd', enabled: true },
      { id: 'test-st-4', name: 'Passierte Tomaten', minQuantity: 2, defaultAmount: '500 g', category: 'Trocken & Konserven', preferredStore: 'Penny', enabled: true },
      { id: 'test-st-5', name: 'Zwiebeln', minQuantity: 1, defaultAmount: '1 kg', category: 'Frisch & Gemüse', preferredStore: 'Lidl', enabled: true },
      { id: 'test-st-6', name: 'Knoblauch', minQuantity: 1, defaultAmount: '1 Knolle', category: 'Frisch & Gemüse', preferredStore: 'Aldi Süd', enabled: true },
    ],
    excludedRules: [
      { id: 'test-ex-1', itemName: 'Koriander', mode: 'never' },
      { id: 'test-ex-2', itemName: 'Süßigkeiten', mode: 'max_per_week', maxPerWeek: 1 },
    ],
    calendarDays: days.map((planDay, idx) => ({
      dateIso: planDay.dateIso,
      dayMode: idx === 1 ? 'batch' : idx === 2 ? 'quick_reheat' : 'normal',
      servings: idx === 1 ? 2 : 1,
      servingsMode: idx === 2 ? 'use_prepped_for_n' : 'cook_fresh_for_n',
      skipStorageConsumption: false,
      plannedTitle: planDay.mealTitle,
      componentId: idx === 2 ? 'test-comp-1' : undefined,
      freshBase: idx === 2 ? 'Jasminreis' : '',
      cookTime: idx === 2 ? '12:30' : '18:30',
      hasShopping: idx === 1,
      shoppingStore: idx === 1 ? 'Penny' : '',
      shoppingTime: idx === 1 ? '16:30' : '17:00',
      needsThawReminder: idx === 2,
      note: planDay.note ?? '',
      mealSlots: planDay.slots,
    })),
    cookedComponents: [
      {
        id: 'test-comp-1',
        name: 'Rote-Linsen-Suppe',
        kind: 'soup',
        portionsTotal: 3,
        portionsRemaining: 2,
        volumePerPortionMl: 300,
        containerId: 'tupper-500',
        containerVolumeMl: 500,
        containerCount: 1,
        storage: 'freezer',
        cookedAt: addDaysIso(safeToday, -4),
        expiresAt: addDaysIso(safeToday, 60),
        suggestedBases: ['Vollkorn-Toast', 'Fladenbrot', 'Jasminreis'],
        notes: 'Spart Geld an stressigen Tagen.',
      },
      {
        id: 'test-comp-2',
        name: 'Würzige Tomatensoße',
        kind: 'sauce',
        portionsTotal: 4,
        portionsRemaining: 2,
        volumePerPortionMl: 200,
        containerId: 'tupper-500',
        containerVolumeMl: 500,
        containerCount: 1,
        storage: 'fridge',
        cookedAt: addDaysIso(safeToday, -2),
        expiresAt: addDaysIso(safeToday, 2),
        suggestedBases: ['Spaghetti', 'Kartoffeln', 'Polenta'],
        notes: 'Aus günstigen passierten Tomaten.',
      },
    ],
    preferences: {
      ...base.preferences,
      onboardingCompleted: true,
      diet: 'Alles (ausgewogen & günstig)',
      strictBudgetEnforcement: true,
      monthlySavingsGoalEur: 60,
      eatingOutBaselineEur: 11.5,
      weeklyRepeatLimit: 1,
      selectedStores: ['Aldi Süd', 'Lidl', 'Penny', 'Netto Marken-Discount', 'Kaufland', 'Rewe', 'dm'],
    },
    replanNotice: null,
    historyResetVersion: 1,
  };
}
