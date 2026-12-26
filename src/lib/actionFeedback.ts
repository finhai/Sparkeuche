import {
  cleanOfferDisplayName,
  mergeShoppingItemsDetailed,
  type ShoppingItemCandidate,
} from './domain';
import { isPlanShoppingNote, matchPlannedItemToShoppingList } from './smartPlanner';
import type { InventoryCategory, MealPlan, ScopeMode, ShoppingItem } from './types';

export type ActionToastTone = 'success' | 'info' | 'warning' | 'error';

export type ActionToastActionKind = 'open_shopping_list' | 'reset_shopping_filters';

export interface ActionToastAction {
  label: string;
  kind: ActionToastActionKind;
}

export interface ActionToastPayload {
  id: number;
  message: string;
  tone: ActionToastTone;
  action?: ActionToastAction;
}

export interface ShoppingFilterState {
  scopeFilter: 'all' | ScopeMode;
  originFilter: 'all' | 'plan' | 'offer_staple' | 'manual';
}

export function classifyShoppingOriginLite(
  item: Pick<ShoppingItem, 'note' | 'offerStore' | 'offerPrice'>
): 'plan' | 'offer_staple' | 'manual' {
  const note = (item.note || '').trim();
  if (isPlanShoppingNote(note)) return 'plan';
  if (
    item.offerStore ||
    (typeof item.offerPrice === 'number' && item.offerPrice > 0) ||
    /grundvorrat|stammartikel|angebot|aktion/i.test(note)
  ) {
    return 'offer_staple';
  }
  return 'manual';
}

export function getHiddenShoppingFilterLabel(
  item: Pick<ShoppingItem, 'note' | 'offerStore' | 'offerPrice' | 'scope'>,
  filters: ShoppingFilterState
): string | null {
  const itemScope: ScopeMode = item.scope ?? 'household';
  const itemOrigin = classifyShoppingOriginLite(item);
  const reasons: string[] = [];
  if (filters.scopeFilter !== 'all' && filters.scopeFilter !== itemScope) {
    reasons.push(filters.scopeFilter === 'private' ? 'Privat' : 'Haushalt');
  }
  if (filters.originFilter !== 'all' && filters.originFilter !== itemOrigin) {
    const labelMap: Record<Exclude<ShoppingFilterState['originFilter'], 'all'>, string> = {
      plan: 'Plan',
      offer_staple: 'Deal/Vorrat',
      manual: 'Manuell',
    };
    reasons.push(labelMap[filters.originFilter]);
  }
  return reasons.length > 0 ? reasons.join(' · ') : null;
}

export function inferNoticeTone(message: string): ActionToastTone {
  const m = message.toLowerCase();
  if (/(fehler|fehlgeschlagen|nicht möglich|ungültig|blockiert)/.test(m)) return 'error';
  if (/^liste abgeglichen:/.test(m)) return 'success';
  if (
    /(keine passende|nicht ohne verdrängung|passt aktuell kein|konflikt|unterschritten|überschritten|warnung|ausgeblendet|menge prüfen|datum prüfen|preis prüfen|zutat prüfen|bitte prüfen|manuell prüfen)/.test(
      m
    )
  ) {
    return 'warning';
  }
  if (/(bereits|entfernt|zurückgesetzt|wieder als geplant|gelöscht)/.test(m)) {
    return 'info';
  }
  return 'success';
}

export interface ShoppingAddFeedbackInput {
  addedItems: Array<{ name: string; store?: string }>;
  duplicates: string[];
  skippedNonBuyable: string[];
  skippedPantry: string[];
  hiddenByFilterLabel?: string | null;
}

export interface ShoppingAddFeedbackResult {
  message: string;
  tone: ActionToastTone;
  suggestFilterReset: boolean;
}

export function formatShoppingAddFeedback(
  input: ShoppingAddFeedbackInput
): ShoppingAddFeedbackResult {
  const { addedItems, duplicates, skippedNonBuyable, skippedPantry, hiddenByFilterLabel } = input;
  const addedCount = addedItems.length;
  const dupCount = duplicates.length;
  const nonBuyCount = skippedNonBuyable.length;
  const pantryCount = skippedPantry.length;

  const extraParts: string[] = [];
  if (dupCount > 0) {
    extraParts.push(`${dupCount} bereits auf Liste`);
  }
  if (pantryCount > 0) {
    extraParts.push(`${pantryCount} schon im Vorrat`);
  }
  if (nonBuyCount > 0) {
    extraParts.push(`${nonBuyCount} übersprungen`);
  }

  if (addedCount === 1) {
    const entry = addedItems[0];
    const storeSuffix = entry.store ? ` (${entry.store})` : '';
    const suffix = extraParts.length > 0 ? ` · ${extraParts.join(' · ')}` : '';
    if (hiddenByFilterLabel) {
      return {
        message: `„${entry.name}“${storeSuffix} hinzugefügt — durch Filter „${hiddenByFilterLabel}“ ausgeblendet.${suffix}`,
        tone: 'warning',
        suggestFilterReset: true,
      };
    }
    return {
      message: `„${entry.name}“${storeSuffix} zur Einkaufsliste hinzugefügt.${suffix}`,
      tone: 'success',
      suggestFilterReset: false,
    };
  }

  if (addedCount > 1) {
    const uniqueStores = Array.from(
      new Set(addedItems.map((i) => i.store?.trim()).filter(Boolean))
    );
    const storeSuffix = uniqueStores.length === 1 ? ` (${uniqueStores[0]})` : '';
    const suffix = extraParts.length > 0 ? ` · ${extraParts.join(' · ')}` : '';
    if (hiddenByFilterLabel) {
      return {
        message: `${addedCount} Artikel${storeSuffix} hinzugefügt — durch Filter „${hiddenByFilterLabel}“ ausgeblendet.${suffix}`,
        tone: 'warning',
        suggestFilterReset: true,
      };
    }
    return {
      message: `${addedCount} Artikel${storeSuffix} zur Einkaufsliste hinzugefügt.${suffix}`,
      tone: 'success',
      suggestFilterReset: false,
    };
  }

  if (dupCount === 1 && nonBuyCount === 0 && pantryCount === 0) {
    return {
      message: `„${duplicates[0]}“ ist bereits auf der Einkaufsliste.`,
      tone: 'info',
      suggestFilterReset: false,
    };
  }

  if (dupCount > 1 && nonBuyCount === 0 && pantryCount === 0) {
    return {
      message: `Alle ${dupCount} Artikel sind bereits auf der Einkaufsliste.`,
      tone: 'info',
      suggestFilterReset: false,
    };
  }

  if (nonBuyCount > 0 && dupCount === 0 && pantryCount === 0) {
    const target = nonBuyCount === 1 ? `„${skippedNonBuyable[0]}“` : `${nonBuyCount} Einträge`;
    return {
      message: `${target} wird nicht auf die Einkaufsliste gesetzt.`,
      tone: 'warning',
      suggestFilterReset: false,
    };
  }

  if (pantryCount > 0 && dupCount === 0 && nonBuyCount === 0) {
    const target = pantryCount === 1 ? `„${skippedPantry[0]}“` : `${pantryCount} Artikel`;
    return {
      message: `${target} ist bereits im Vorrat vorhanden.`,
      tone: 'info',
      suggestFilterReset: false,
    };
  }

  return {
    message: extraParts.length > 0 ? extraParts.join(' · ') + '.' : 'Keine Änderung an der Einkaufsliste.',
    tone: 'info',
    suggestFilterReset: false,
  };
}

export function formatReconcileFeedback(counts: {
  addedCount: number;
  removedCount: number;
  checkedPreservedCount: number;
}): { message: string; tone: ActionToastTone } {
  const { addedCount, removedCount, checkedPreservedCount } = counts;
  if (addedCount === 0 && removedCount === 0) {
    return {
      message:
        checkedPreservedCount > 0
          ? `Einkaufsliste ist bereits aktuell ✓ (${checkedPreservedCount} abgehakte geschützt)`
          : 'Einkaufsliste ist bereits aktuell ✓',
      tone: 'info',
    };
  }

  const parts: string[] = [];
  if (addedCount > 0) parts.push(`+${addedCount} neu`);
  if (removedCount > 0) parts.push(`−${removedCount} offen entfernt`);
  if (checkedPreservedCount > 0) {
    parts.push(
      checkedPreservedCount === 1
        ? '1 abgehakter geschützt'
        : `${checkedPreservedCount} abgehakte geschützt`
    );
  }
  return {
    message: `Liste abgeglichen: ${parts.join(' · ')}`,
    tone: 'success',
  };
}

export interface ReconciliationPlan {
  toAdd: Array<ShoppingItemCandidate & { category: InventoryCategory; note: string }>;
  toRemoveItems: ShoppingItem[];
  checkedPreservedCount: number;
  message: string;
  tone: ActionToastTone;
}

/**
 * Computes both missing planned items to add AND stale open plan-generated
 * items to remove while guaranteeing checked-off and manual items are never deleted.
 */
export function buildReconciliationPlan(
  livePlan: MealPlan,
  shoppingList: ShoppingItem[],
  fallbackStore: string
): ReconciliationPlan {
  const checkedPreservedCount = shoppingList.filter((s) => s.checked).length;
  const activeOverrides = livePlan.offerOverrides ?? {};
  const plannedEntries = livePlan.plannedShoppingList ?? [];

  // Only remove stale OPEN plan-origin items that no current planned entry matches
  // (exact or similar). Checked-off and manual items are never deleted.
  const toRemoveItems = shoppingList.filter((item) => {
    if (item.checked) return false;
    if (!isPlanShoppingNote(item.note)) return false;
    const stillMatched = plannedEntries.some((entry) => {
      const ov = activeOverrides[entry.key] ?? (entry.baseKey ? activeOverrides[entry.baseKey] : undefined);
      const rawProd = ov?.productLabel || entry.productLabel;
      const cleanProd = rawProd ? cleanOfferDisplayName(rawProd) : undefined;
      const match = matchPlannedItemToShoppingList(entry, [item], cleanProd);
      return match.status === 'exact' || match.status === 'similar';
    });
    return !stillMatched;
  });

  const removeIds = new Set(toRemoveItems.map((i) => i.id));
  const prunedList = removeIds.size > 0
    ? shoppingList.filter((item) => !removeIds.has(item.id))
    : shoppingList;

  const rawToAdd: Array<ShoppingItemCandidate & { category: InventoryCategory; note: string }> = [];
  const addedKeys = new Set<string>();

  for (const entry of plannedEntries) {
    const cleanName = entry.name.trim();
    if (!cleanName || addedKeys.has(entry.key)) continue;
    const ov = activeOverrides[entry.key] ?? (entry.baseKey ? activeOverrides[entry.baseKey] : undefined);
    const rawProd = ov?.productLabel || entry.productLabel;
    const cleanProd = rawProd ? cleanOfferDisplayName(rawProd) : undefined;
    if (matchPlannedItemToShoppingList(entry, prunedList, cleanProd).status === 'exact') {
      continue;
    }
    addedKeys.add(entry.key);
    const effStore = ov?.store || entry.store || fallbackStore || 'Beliebig';
    const effPrice = ov?.priceEur ?? entry.priceEur;
    const effIsOffer = ov ? ov.isOffer : entry.isOffer;
    rawToAdd.push({
      item: cleanProd || cleanName,
      store: effStore,
      category: 'Trocken & Konserven',
      offerStore: effIsOffer ? effStore : undefined,
      offerProduct: cleanProd,
      offerPrice: effPrice > 0 ? effPrice : undefined,
      note: `Wochenplan (${entry.usedInMeals.slice(0, 2).join(', ')})`,
      plannedBuyDate: entry.plannedBuyDate,
      plannedBuyLabel: entry.plannedBuyLabel,
    });
  }

  // Filter through mergeShoppingItemsDetailed against the pruned list so banner counts
  // exactly match what handleReconcilePlannedShoppingList will actually insert (idempotent).
  const toAdd: typeof rawToAdd = [];
  if (rawToAdd.length > 0) {
    const testResult = mergeShoppingItemsDetailed(prunedList, rawToAdd, []);
    const consumed = new Set<string>();
    for (const cand of rawToAdd) {
      const normalizedItem = cand.item.trim().replace(/\s+/g, ' ');
      const matched = testResult.added.find(
        (a) =>
          !consumed.has(a.id) &&
          a.item === normalizedItem &&
          (a.plannedBuyDate ?? '') === (cand.plannedBuyDate ?? '')
      );
      if (matched) {
        consumed.add(matched.id);
        toAdd.push(cand);
      }
    }
  }

  const feedback = formatReconcileFeedback({
    addedCount: toAdd.length,
    removedCount: toRemoveItems.length,
    checkedPreservedCount,
  });

  return {
    toAdd,
    toRemoveItems,
    checkedPreservedCount,
    message: feedback.message,
    tone: feedback.tone,
  };
}
