import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildReconciliationPlan,
  formatReconcileFeedback,
  formatShoppingAddFeedback,
  getHiddenShoppingFilterLabel,
  inferNoticeTone,
} from './actionFeedback';
import { mergeShoppingItemsDetailed } from './domain';
import type { MealPlan, ShoppingItem } from './types';

function makePlan(plannedShoppingList: MealPlan['plannedShoppingList']): MealPlan {
  return {
    weekKey: '2026-12-26',
    weekSummary: 'Test',
    detourRecommendation: '',
    estimatedTotalEur: 5,
    days: [],
    plannedShoppingList,
    shoppingTrips: [],
  };
}

test('mergeShoppingItemsDetailed distinguishes added, duplicate, non-buyable, and pantry items', () => {
  const existing: ShoppingItem[] = [
    {
      id: 's1',
      item: 'Hafermilch',
      baseItem: 'hafermilch',
      store: 'Lidl',
      category: 'Getränke',
      checked: false,
    },
  ];
  const result = mergeShoppingItemsDetailed(
    existing,
    [
      { item: 'Hafermilch', store: 'Lidl' },
      { item: 'Äpfel 1 kg', store: 'Aldi Süd' },
      { item: 'Leitungswasser', store: 'Beliebig' },
      { item: 'Salz', store: 'Aldi Süd' },
    ],
    ['Salz']
  );

  assert.equal(result.added.length, 1);
  assert.equal(result.added[0]?.item, 'Äpfel 1 kg');
  assert.deepEqual(result.duplicates, ['Hafermilch']);
  assert.deepEqual(result.skippedNonBuyable, ['Leitungswasser']);
  assert.deepEqual(result.skippedPantry, ['Salz']);
  assert.equal(result.nextList.length, 2);
});

test('mergeShoppingItemsDetailed treats same base item on different plannedBuyDate separately', () => {
  const existing: ShoppingItem[] = [
    {
      id: 's1',
      item: 'Spinat',
      baseItem: 'spinat',
      store: 'Lidl',
      category: 'Frisch & Gemüse',
      plannedBuyDate: '2026-12-28',
      checked: false,
    },
  ];
  const sameDate = mergeShoppingItemsDetailed(
    existing,
    [{ item: 'Spinat', store: 'Lidl', plannedBuyDate: '2026-12-28' }],
    []
  );
  assert.equal(sameDate.added.length, 0);
  assert.deepEqual(sameDate.duplicates, ['Spinat']);

  const otherDate = mergeShoppingItemsDetailed(
    existing,
    [{ item: 'Spinat', store: 'Lidl', plannedBuyDate: '2026-12-30' }],
    []
  );
  assert.equal(otherDate.added.length, 1);
});

test('formatShoppingAddFeedback covers single add, batch, duplicate, hidden-by-filter, and non-buyable', () => {
  assert.deepEqual(
    formatShoppingAddFeedback({
      addedItems: [{ name: 'Hafermilch', store: 'Lidl' }],
      duplicates: [],
      skippedNonBuyable: [],
      skippedPantry: [],
    }),
    {
      message: '„Hafermilch“ (Lidl) zur Einkaufsliste hinzugefügt.',
      tone: 'success',
      suggestFilterReset: false,
    }
  );

  const dup = formatShoppingAddFeedback({
    addedItems: [],
    duplicates: ['Hafermilch'],
    skippedNonBuyable: [],
    skippedPantry: [],
  });
  assert.equal(dup.tone, 'info');
  assert.match(dup.message, /bereits auf der Einkaufsliste/i);

  const hidden = formatShoppingAddFeedback({
    addedItems: [{ name: 'Kaffeebohnen', store: 'Edeka' }],
    duplicates: [],
    skippedNonBuyable: [],
    skippedPantry: [],
    hiddenByFilterLabel: 'Plan',
  });
  assert.equal(hidden.tone, 'warning');
  assert.equal(hidden.suggestFilterReset, true);
  assert.match(hidden.message, /Filter „Plan“ ausgeblendet/);

  const batch = formatShoppingAddFeedback({
    addedItems: [
      { name: 'Tomaten', store: 'Lidl' },
      { name: 'Gurke', store: 'Lidl' },
    ],
    duplicates: ['Reis'],
    skippedNonBuyable: [],
    skippedPantry: [],
  });
  assert.equal(batch.tone, 'success');
  assert.equal(batch.message, '2 Artikel (Lidl) zur Einkaufsliste hinzugefügt. · 1 bereits auf Liste');
});

test('getHiddenShoppingFilterLabel detects items hidden by origin or scope filter', () => {
  assert.equal(
    getHiddenShoppingFilterLabel(
      { note: undefined, scope: 'household' },
      { scopeFilter: 'all', originFilter: 'all' }
    ),
    null
  );
  assert.equal(
    getHiddenShoppingFilterLabel(
      { note: undefined, scope: 'household' },
      { scopeFilter: 'all', originFilter: 'plan' }
    ),
    'Plan'
  );
  assert.equal(
    getHiddenShoppingFilterLabel(
      { note: 'Wochenplan · Mo 28.12.', scope: 'household' },
      { scopeFilter: 'private', originFilter: 'all' }
    ),
    'Privat'
  );
});

test('buildReconciliationPlan adds missing items, removes stale open plan items, and preserves checked and manual items', () => {
  const plan = makePlan([
    {
      key: 'paprika',
      name: 'Paprika rot',
      store: 'Lidl',
      priceEur: 1.49,
      isOffer: true,
      usedInMeals: ['Pfanne'],
    },
    {
      key: 'brokkoli',
      name: 'Brokkoli',
      store: 'Aldi Süd',
      priceEur: 0.99,
      isOffer: false,
      usedInMeals: ['Bowl'],
    },
  ]);

  const shoppingList: ShoppingItem[] = [
    {
      id: 'checked-plan',
      item: 'Zucchini',
      baseItem: 'zucchini',
      store: 'Lidl',
      category: 'Frisch & Gemüse',
      note: 'Wochenplan · Sa 26.12.',
      checked: true,
    },
    {
      id: 'stale-plan',
      item: 'Champignons',
      baseItem: 'champignons',
      store: 'Lidl',
      category: 'Frisch & Gemüse',
      note: 'Wochenplan · So 27.12.',
      checked: false,
    },
    {
      id: 'keep-manual',
      item: 'Kaffeebohnen',
      baseItem: 'kaffeebohnen',
      store: 'Edeka',
      category: 'Getränke',
      note: 'Manuell',
      checked: false,
    },
    {
      id: 'keep-plan',
      item: 'Brokkoli',
      baseItem: 'brokkoli',
      store: 'Aldi Süd',
      category: 'Frisch & Gemüse',
      note: 'Wochenplan · Mo 28.12.',
      checked: false,
    },
  ];

  const rec = buildReconciliationPlan(plan, shoppingList, 'Aldi Süd');
  assert.equal(rec.toAdd.length, 1);
  assert.equal(rec.toAdd[0]?.item, 'Paprika rot');
  assert.equal(rec.toRemoveItems.length, 1);
  assert.equal(rec.toRemoveItems[0]?.id, 'stale-plan');
  assert.equal(rec.checkedPreservedCount, 1);
  assert.equal(rec.tone, 'success');
  assert.equal(rec.message, 'Liste abgeglichen: +1 neu · −1 offen entfernt · 1 abgehakter geschützt');

  const alreadySynced = formatReconcileFeedback({
    addedCount: 0,
    removedCount: 0,
    checkedPreservedCount: 2,
  });
  assert.equal(alreadySynced.tone, 'info');
  assert.match(alreadySynced.message, /bereits aktuell/);
});

test('buildReconciliationPlan is idempotent after applying toAdd and toRemoveItems', () => {
  const plan = makePlan([
    {
      key: 'paprika',
      name: 'Paprika rot',
      productLabel: 'Bio Paprika rot 500 g',
      store: 'Lidl',
      priceEur: 1.49,
      isOffer: true,
      plannedBuyDate: '2026-12-28',
      usedInMeals: ['Pfanne'],
    },
    {
      key: 'paprika-dup',
      name: 'Paprika',
      productLabel: 'Bio Paprika rot 500 g',
      store: 'Lidl',
      priceEur: 1.49,
      isOffer: true,
      plannedBuyDate: '2026-12-28',
      usedInMeals: ['Salat'],
    },
    {
      key: 'water',
      name: 'Leitungswasser',
      store: 'Beliebig',
      priceEur: 0,
      isOffer: false,
      usedInMeals: ['Suppe'],
    },
  ]);

  const initialList: ShoppingItem[] = [
    {
      id: 'stale-open',
      item: 'Champignons',
      baseItem: 'champignons',
      store: 'Lidl',
      category: 'Frisch & Gemüse',
      note: 'Wochenplan (Risotto)',
      checked: false,
    },
  ];

  const first = buildReconciliationPlan(plan, initialList, 'Aldi Süd');
  assert.equal(first.toAdd.length, 1);
  assert.equal(first.toRemoveItems.length, 1);

  const removeIds = new Set(first.toRemoveItems.map((i) => i.id));
  const pruned = initialList.filter((i) => !removeIds.has(i.id));
  const updatedList = mergeShoppingItemsDetailed(pruned, first.toAdd, []).nextList;

  const second = buildReconciliationPlan(plan, updatedList, 'Aldi Süd');
  assert.equal(second.toAdd.length, 0);
  assert.equal(second.toRemoveItems.length, 0);
  assert.equal(second.tone, 'info');
});

test('inferNoticeTone classifies warnings, errors, info, and success accurately', () => {
  assert.equal(inferNoticeTone('Speichern fehlgeschlagen.'), 'error');
  assert.equal(inferNoticeTone('Keine passende Alternative gefunden.'), 'warning');
  assert.equal(inferNoticeTone('2 Artikel entfernt.'), 'info');
  assert.equal(inferNoticeTone('„Bowl“ abgehakt ✓.'), 'success');
  assert.equal(
    inferNoticeTone(
      '7-Tage-Entwurf (54,36 € · 1 Einkäufe · Standard 1 P.) erstellt & im Kalender vorgemerkt — Gerichte prüfen und bestätigen.'
    ),
    'success'
  );
  assert.equal(inferNoticeTone('Liste abgeglichen: +1 neu · −1 offen entfernt'), 'success');
  assert.equal(inferNoticeTone('Einkaufsliste ist bereits aktuell ✓'), 'info');
});
