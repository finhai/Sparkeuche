import { matchesWithSynonyms } from './smartPlanner';
import { computeStockMetrics, parsePackSpec } from './stock';
import type {
  InventoryItem,
  MealPlan,
  PlannedShoppingTrip,
  StockUnit,
} from './types';

export type PantryConsumptionState = 'full' | 'partial' | 'unknown';

export interface PlanItemDayUsage {
  dateIso: string;
  dayLabel: string;
  slotLabel: string;
  recipeTitle: string;
  amountLabel: string;
}

export interface PlanPantryImpactRow {
  itemId: string;
  itemName: string;
  stockAmountLabel: string;
  totalUsedAmountLabel: string;
  remainingLabel: string;
  usageRatio?: number;
  consumptionState: PantryConsumptionState;
  statusBadge: 'kritisch' | 'offen' | 'bald' | 'ok';
  usages: PlanItemDayUsage[];
}

export interface PlanBuyImpactRow {
  key: string;
  name: string;
  productLabel?: string;
  store: string;
  packsToBuy: number;
  estimatedCostEur: number;
  plannedBuyDate?: string;
  plannedBuyLabel?: string;
  totalNeededLabel?: string;
  isOffer: boolean;
  usages: PlanItemDayUsage[];
}

export interface DayPantryImpactChip {
  itemId: string;
  itemName: string;
  dayUsedLabel: string;
  weekRemainingLabel: string;
  consumptionState: PantryConsumptionState;
  statusBadge: 'kritisch' | 'offen' | 'bald' | 'ok';
}

export interface DayImpactSummary {
  dateIso: string;
  dayLabel: string;
  mealsCount: number;
  estimatedCostEur: number;
  shoppingTripHere: PlannedShoppingTrip | null;
  buyItems: Array<{
    key: string;
    name: string;
    store: string;
    estimatedCostEur: number;
    plannedBuyDate?: string;
    plannedBuyLabel?: string;
    amountLabel?: string;
  }>;
  pantryImpacts: DayPantryImpactChip[];
}

export interface PlanImpactReportData {
  pantryItems: PlanPantryImpactRow[];
  buyLines: PlanBuyImpactRow[];
  byDay: Record<string, DayImpactSummary>;
  totals: {
    buyCount: number;
    buyTotalEur: number;
    pantryItemCount: number;
    fullyUsedCount: number;
    partialUsedCount: number;
    shoppingTripCount: number;
  };
}

interface BaseUnitQty {
  value: number;
  family: 'mass' | 'volume' | 'count';
  unit: StockUnit;
}

function toBaseQty(rawAmount: string): BaseUnitQty | null {
  const parsed = parsePackSpec(rawAmount);
  if (!parsed.packSize || !parsed.packUnit) return null;
  const u = parsed.packUnit;
  if (u === 'kg') {
    return { value: parsed.packSize * 1000, family: 'mass', unit: 'g' };
  }
  if (u === 'g') {
    return { value: parsed.packSize, family: 'mass', unit: 'g' };
  }
  if (u === 'l') {
    return { value: parsed.packSize * 1000, family: 'volume', unit: 'ml' };
  }
  if (u === 'ml') {
    return { value: parsed.packSize, family: 'volume', unit: 'ml' };
  }
  return { value: parsed.packSize, family: 'count', unit: u };
}

function getAvailableBaseQty(item: InventoryItem): { base: BaseUnitQty | null; label: string } {
  const metrics = computeStockMetrics(item);
  const rawPack = parsePackSpec(item.amount || '');
  const baseUnitQty = toBaseQty(item.amount || '');
  if (!baseUnitQty) {
    return {
      base: null,
      label: item.amount?.trim() || `${item.quantity}×`,
    };
  }
  const perPackValue =
    rawPack.multiPackCount && rawPack.multiPackCount > 1
      ? baseUnitQty.value / rawPack.multiPackCount
      : baseUnitQty.value;

  const hasStructuredStock =
    Boolean(item.stock) &&
    ((item.stock?.sealedCount ?? 0) > 0 || (item.stock?.openUnits?.length ?? 0) > 0);
  if (hasStructuredStock) {
    const sealed = item.stock?.sealedCount ?? 0;
    const openFrac = (item.stock?.openUnits ?? []).reduce(
      (sum, o) => sum + Math.max(0, Math.min(100, o.fillPercent)) / 100,
      0
    );
    const totalPacks = sealed + openFrac;
    const availableValue = Math.round(totalPacks * perPackValue * 10) / 10;
    return {
      base: { value: availableValue, family: baseUnitQty.family, unit: baseUnitQty.unit },
      label: formatBaseQty(availableValue, baseUnitQty.unit),
    };
  }

  // Fallback for plain quantity + fillPercent in amount string
  const fillFrac =
    rawPack.isExplicitlyOpen && rawPack.fillPercent < 100 ? rawPack.fillPercent / 100 : 1;
  const qty = Math.max(1, item.quantity || 1);
  const availableValue = Math.round(
    (qty === 1 ? baseUnitQty.value * fillFrac : perPackValue * (qty - 1 + fillFrac)) * 10
  ) / 10;
  return {
    base: { value: availableValue, family: baseUnitQty.family, unit: baseUnitQty.unit },
    label: metrics.hasOpened
      ? `${formatBaseQty(availableValue, baseUnitQty.unit)} (offen)`
      : formatBaseQty(availableValue, baseUnitQty.unit),
  };
}

const UNIT_DISPLAY: Record<StockUnit, string> = {
  g: 'g',
  kg: 'kg',
  ml: 'ml',
  l: 'l',
  stk: 'Stk.',
  scheibe: 'Scheiben',
  pack: 'Pack.',
  dose: 'Dosen',
  glas: 'Gläser',
  flasche: 'Fl.',
  tube: 'Tuben',
  becher: 'Becher',
  bund: 'Bund',
  portion: 'Port.',
  knolle: 'Knollen',
  zehe: 'Zehen',
  kopf: 'Kopf',
  el: 'EL',
  tl: 'TL',
  wl: 'WL',
  tab: 'Tabs',
  rolle: 'Rollen',
};

function formatDeNum(val: number): string {
  const rounded = Math.abs(val - Math.round(val)) < 0.05 ? Math.round(val) : Math.round(val * 10) / 10;
  return String(rounded).replace('.', ',');
}

function formatBaseQty(value: number, unit: StockUnit): string {
  if (unit === 'g' && value >= 1000) {
    return `${formatDeNum(value / 1000)} kg`;
  }
  if (unit === 'ml' && value >= 1000) {
    return `${formatDeNum(value / 1000)} l`;
  }
  if (unit === 'stk') {
    return `${formatDeNum(value)} Stk.`;
  }
  if (unit === 'scheibe' && Math.abs(value - 1) < 0.05) {
    return '1 Scheibe';
  }
  if (unit === 'zehe' && Math.abs(value - 1) < 0.05) {
    return '1 Zehe';
  }
  if (unit === 'dose' && Math.abs(value - 1) < 0.05) {
    return '1 Dose';
  }
  if (unit === 'glas' && Math.abs(value - 1) < 0.05) {
    return '1 Glas';
  }
  if (unit === 'tube' && Math.abs(value - 1) < 0.05) {
    return '1 Tube';
  }
  if (unit === 'knolle' && Math.abs(value - 1) < 0.05) {
    return '1 Knolle';
  }
  if (unit === 'rolle' && Math.abs(value - 1) < 0.05) {
    return '1 Rolle';
  }
  if (unit === 'tab' && Math.abs(value - 1) < 0.05) {
    return '1 Tab';
  }
  return `${formatDeNum(value)} ${UNIT_DISPLAY[unit] ?? unit}`;
}

function normalizeDeSingularLabel(label: string): string {
  return label
    .trim()
    .replace(/^1\s+Zehen\b/i, '1 Zehe')
    .replace(/^1\s+Knollen\b/i, '1 Knolle')
    .replace(/^1\s+Scheiben\b/i, '1 Scheibe')
    .replace(/^1\s+Dosen\b/i, '1 Dose')
    .replace(/^1\s+Gläser\b/i, '1 Glas')
    .replace(/^1\s+Tuben\b/i, '1 Tube')
    .replace(/^1\s+Rollen\b/i, '1 Rolle')
    .replace(/^1\s+Tabs\b/i, '1 Tab');
}

function formatShortDayLabel(dayName: string, dateIso: string): string {
  const parts = dateIso.split('-');
  const dm = parts.length === 3 ? `${parts[2]}.${parts[1]}.` : dateIso;
  return `${dayName.slice(0, 2)} ${dm}`;
}

function resolveStatusBadge(item: InventoryItem): 'kritisch' | 'offen' | 'bald' | 'ok' {
  if (item.status === 'Kritisch (1-2 Tage)') return 'kritisch';
  const metrics = computeStockMetrics(item);
  if (metrics.hasOpened) return 'offen';
  if (item.status === 'Bald (diese Woche)') return 'bald';
  return 'ok';
}

function findBestInventoryItem(
  rawName: string,
  inventory: InventoryItem[]
): InventoryItem | null {
  const cleaned = rawName.replace(/\s*\(statt\b[^)]*\)/gi, '').trim();
  if (!cleaned) return null;
  const low = cleaned.toLowerCase();
  const exact = inventory.find((it) => it.quantity > 0 && it.name.trim().toLowerCase() === low);
  if (exact) return exact;
  return (
    inventory.find((it) => it.quantity > 0 && matchesWithSynonyms(it.name, cleaned)) ?? null
  );
}

function isCompatibleQty(a: BaseUnitQty, b: BaseUnitQty): boolean {
  if (a.family !== b.family) return false;
  if (a.family === 'count') return a.unit === b.unit;
  return true;
}

export function buildPlanImpactReport(
  mealPlan: MealPlan,
  inventory: InventoryItem[],
  _todayIso?: string
): PlanImpactReportData {
  const pantryAcc = new Map<
    string,
    {
      item: InventoryItem;
      available: { base: BaseUnitQty | null; label: string };
      usedTotalBase: number;
      usedComparableCount: number;
      usedIncomparableCount: number;
      usages: PlanItemDayUsage[];
      dayTotals: Map<string, { value: number; unit: StockUnit | null; labels: string[] }>;
    }
  >();

  const days = mealPlan.days ?? [];
  const trips = mealPlan.shoppingTrips ?? [];
  const tripByDate = new Map<string, PlannedShoppingTrip>();
  for (const trip of trips) {
    if (trip.dateIso) tripByDate.set(trip.dateIso, trip);
  }

  for (const day of days) {
    const shortLabel = formatShortDayLabel(day.day, day.dateIso);
    for (const slot of day.slots ?? []) {
      if (
        slot.consumptionStatus === 'skipped' ||
        slot.consumptionStatus === 'ate_other' ||
        slot.storeHint === 'Vorrat (Batch-Rest)'
      ) {
        continue;
      }
      const details = slot.ingredientDetails ?? [];
      if (details.length > 0) {
        for (const det of details) {
          if (det.alreadyInWeekShopping) continue;
          if (det.status !== 'vorrat' && det.status !== 'ersetzt') continue;
          const lookupName = det.pantryMatchName || det.substituteWith || det.name;
          const invItem = findBestInventoryItem(lookupName, inventory);
          if (!invItem) continue;

          let acc = pantryAcc.get(invItem.id);
          if (!acc) {
            acc = {
              item: invItem,
              available: getAvailableBaseQty(invItem),
              usedTotalBase: 0,
              usedComparableCount: 0,
              usedIncomparableCount: 0,
              usages: [],
              dayTotals: new Map(),
            };
            pantryAcc.set(invItem.id, acc);
          }

          const rawAmount = (det.amount || '').trim();
          const usedQty = rawAmount ? toBaseQty(rawAmount) : null;
          let dayEntry = acc.dayTotals.get(day.dateIso);
          if (!dayEntry) {
            dayEntry = { value: 0, unit: acc.available.base?.unit ?? null, labels: [] };
            acc.dayTotals.set(day.dateIso, dayEntry);
          }

          if (usedQty && acc.available.base && isCompatibleQty(usedQty, acc.available.base)) {
            acc.usedTotalBase = Math.round((acc.usedTotalBase + usedQty.value) * 10) / 10;
            acc.usedComparableCount += 1;
            dayEntry.value = Math.round((dayEntry.value + usedQty.value) * 10) / 10;
            dayEntry.unit = acc.available.base.unit;
          } else {
            acc.usedIncomparableCount += 1;
            if (rawAmount) dayEntry.labels.push(rawAmount);
          }

          acc.usages.push({
            dateIso: day.dateIso,
            dayLabel: shortLabel,
            slotLabel: slot.label,
            recipeTitle: slot.title,
            amountLabel: rawAmount || 'Teilmenge',
          });
        }
      } else {
        for (const pName of slot.usedFromPantry ?? []) {
          const invItem = findBestInventoryItem(pName, inventory);
          if (!invItem) continue;
          let acc = pantryAcc.get(invItem.id);
          if (!acc) {
            acc = {
              item: invItem,
              available: getAvailableBaseQty(invItem),
              usedTotalBase: 0,
              usedComparableCount: 0,
              usedIncomparableCount: 0,
              usages: [],
              dayTotals: new Map(),
            };
            pantryAcc.set(invItem.id, acc);
          }
          acc.usedIncomparableCount += 1;
          acc.usages.push({
            dateIso: day.dateIso,
            dayLabel: shortLabel,
            slotLabel: slot.label,
            recipeTitle: slot.title,
            amountLabel: 'genutzt',
          });
        }
      }
    }
  }

  const urgencyRank = (b: 'kritisch' | 'offen' | 'bald' | 'ok') =>
    b === 'kritisch' ? 0 : b === 'offen' ? 1 : b === 'bald' ? 2 : 3;

  const pantryItems: PlanPantryImpactRow[] = Array.from(pantryAcc.values())
    .map((acc) => {
      const statusBadge = resolveStatusBadge(acc.item);
      const availBase = acc.available.base;
      let usageRatio: number | undefined;
      let consumptionState: PantryConsumptionState = 'unknown';
      let totalUsedAmountLabel = `${acc.usages.length}× genutzt`;
      let remainingLabel = 'Teilmenge genutzt';

      if (availBase && availBase.value > 0 && acc.usedComparableCount > 0) {
        usageRatio = Math.min(1, acc.usedTotalBase / availBase.value);
        totalUsedAmountLabel =
          acc.usedIncomparableCount > 0
            ? `ca. ${formatBaseQty(acc.usedTotalBase, availBase.unit)}+`
            : formatBaseQty(acc.usedTotalBase, availBase.unit);
        const rem = Math.max(0, Math.round((availBase.value - acc.usedTotalBase) * 10) / 10);
        if (acc.usedTotalBase >= availBase.value * 0.9 || rem <= 0.05) {
          consumptionState = 'full';
          remainingLabel = 'vollständig verbraucht';
        } else {
          consumptionState = 'partial';
          remainingLabel = `ca. ${formatBaseQty(rem, availBase.unit)} Rest`;
        }
      } else if (acc.usages.length > 0) {
        const distinctAmounts = Array.from(
          new Set(
            acc.usages
              .map((u) => normalizeDeSingularLabel(u.amountLabel))
              .filter((lbl) => lbl && lbl !== 'genutzt' && lbl !== 'Teilmenge')
          )
        );
        if (distinctAmounts.length > 0) {
          totalUsedAmountLabel = distinctAmounts.slice(0, 2).join(' + ');
          if (distinctAmounts.length > 2) totalUsedAmountLabel += ` (+${distinctAmounts.length - 2})`;
        }
      }

      return {
        itemId: acc.item.id,
        itemName: acc.item.name,
        stockAmountLabel: acc.available.label,
        totalUsedAmountLabel,
        remainingLabel,
        usageRatio,
        consumptionState,
        statusBadge,
        usages: acc.usages,
      };
    })
    .sort((a, b) => {
      const urg = urgencyRank(a.statusBadge) - urgencyRank(b.statusBadge);
      if (urg !== 0) return urg;
      const stateRank = (s: PantryConsumptionState) => (s === 'full' ? 0 : s === 'partial' ? 1 : 2);
      const st = stateRank(a.consumptionState) - stateRank(b.consumptionState);
      if (st !== 0) return st;
      return a.itemName.localeCompare(b.itemName, 'de');
    });

  const buyLines: PlanBuyImpactRow[] = (mealPlan.plannedShoppingList ?? []).map((item) => ({
    key: item.key,
    name: item.name,
    productLabel: item.productLabel,
    store: item.store || 'Beliebig',
    packsToBuy: Math.max(1, item.quantity ?? 1),
    estimatedCostEur: Math.round((item.priceEur || 0) * 100) / 100,
    plannedBuyDate: item.plannedBuyDate,
    plannedBuyLabel: item.plannedBuyLabel,
    totalNeededLabel: item.totalNeededLabel,
    isOffer: Boolean(item.isOffer),
    usages: (item.usages ?? []).map((u) => ({
      dateIso: u.dateIso,
      dayLabel: u.dayLabel,
      slotLabel: u.slotLabel,
      recipeTitle: u.recipeTitle,
      amountLabel: u.amount || '',
    })),
  }));

  const rowByItemId = new Map(pantryItems.map((r) => [r.itemId, r]));
  const byDay: Record<string, DayImpactSummary> = {};

  for (const day of days) {
    const dayBuyItems: DayImpactSummary['buyItems'] = [];
    const seenBuyKeys = new Set<string>();
    for (const line of buyLines) {
      const matchingUsage = line.usages.find((u) => u.dateIso === day.dateIso);
      if (!matchingUsage || seenBuyKeys.has(line.key)) continue;
      seenBuyKeys.add(line.key);
      dayBuyItems.push({
        key: line.key,
        name: line.name,
        store: line.store,
        estimatedCostEur: line.estimatedCostEur,
        plannedBuyDate: line.plannedBuyDate,
        plannedBuyLabel: line.plannedBuyLabel,
        amountLabel: matchingUsage.amountLabel || undefined,
      });
    }

    const dayPantryImpacts: DayPantryImpactChip[] = [];
    for (const acc of pantryAcc.values()) {
      const dayEntry = acc.dayTotals.get(day.dateIso);
      if (!dayEntry) continue;
      const row = rowByItemId.get(acc.item.id);
      if (!row) continue;
      let dayUsedLabel = 'genutzt';
      if (dayEntry.value > 0 && dayEntry.unit) {
        dayUsedLabel = formatBaseQty(dayEntry.value, dayEntry.unit);
      } else if (dayEntry.labels.length > 0) {
        dayUsedLabel = dayEntry.labels.map(normalizeDeSingularLabel).slice(0, 2).join(' + ');
      }
      dayPantryImpacts.push({
        itemId: row.itemId,
        itemName: row.itemName,
        dayUsedLabel,
        weekRemainingLabel: row.remainingLabel,
        consumptionState: row.consumptionState,
        statusBadge: row.statusBadge,
      });
    }
    dayPantryImpacts.sort(
      (a, b) => urgencyRank(a.statusBadge) - urgencyRank(b.statusBadge) || a.itemName.localeCompare(b.itemName, 'de')
    );

    byDay[day.dateIso] = {
      dateIso: day.dateIso,
      dayLabel: formatShortDayLabel(day.day, day.dateIso),
      mealsCount: (day.slots ?? []).filter(
        (s) => s.consumptionStatus !== 'skipped' && s.consumptionStatus !== 'ate_other'
      ).length,
      estimatedCostEur: Math.round((day.estimatedCostEur || 0) * 100) / 100,
      shoppingTripHere: tripByDate.get(day.dateIso) ?? null,
      buyItems: dayBuyItems,
      pantryImpacts: dayPantryImpacts,
    };
  }

  return {
    pantryItems,
    buyLines,
    byDay,
    totals: {
      buyCount: buyLines.length,
      buyTotalEur:
        Math.round(buyLines.reduce((sum, l) => sum + l.estimatedCostEur, 0) * 100) / 100,
      pantryItemCount: pantryItems.length,
      fullyUsedCount: pantryItems.filter((p) => p.consumptionState === 'full').length,
      partialUsedCount: pantryItems.filter((p) => p.consumptionState === 'partial').length,
      shoppingTripCount: trips.length,
    },
  };
}
