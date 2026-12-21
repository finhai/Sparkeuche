import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EMPTY_INVENTORY_HISTORY,
  describeInventoryChange,
  jumpInventoryHistoryToFuture,
  jumpInventoryHistoryToPast,
  parseInventoryHistoryFromStorage,
  pushInventoryHistory,
  redoInventoryHistory,
  serializeInventoryHistoryForStorage,
  undoInventoryHistory,
} from './inventoryHistory';
import { consumeOnePieceOrUnit } from './stock';
import type { InventoryItem } from './types';

const TODAY = '2026-12-20';

function makeEggs(id = 'eggs-1'): InventoryItem {
  return {
    id,
    name: 'Freilandeier (M)',
    quantity: 1,
    amount: '10 Stk.',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    status: 'Vorrat (haltbar)',
    shelfLifeDays: 18,
    expiresAt: '2027-01-07',
    iconKey: 'egg',
    photoVerified: true,
    addedAt: TODAY,
  };
}

function makeMilk(id = 'milk-1'): InventoryItem {
  return {
    id,
    name: 'Vollmilch',
    quantity: 2,
    amount: '1 l',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    status: 'Bald (diese Woche)',
    shelfLifeDays: 6,
    expiresAt: '2026-12-26',
    iconKey: 'milk',
    photoVerified: true,
    addedAt: TODAY,
  };
}

function makePasta(id = 'pasta-1'): InventoryItem {
  return {
    id,
    name: 'Spaghetti',
    quantity: 1,
    amount: '500 g',
    category: 'Trocken & Konserven',
    status: 'Vorrat (haltbar)',
    shelfLifeDays: 365,
    expiresAt: '2027-12-20',
    iconKey: 'pasta',
    photoVerified: true,
    addedAt: TODAY,
  };
}

test('consumeOnePieceOrUnit removes a single egg at a time instead of deleting the 10-pack', () => {
  let current: InventoryItem | null = makeEggs();
  const after1 = consumeOnePieceOrUnit(current, TODAY);
  assert.ok(after1);
  assert.equal(after1.stock?.sealedCount, 0);
  assert.equal(after1.stock?.openUnits.length, 1);
  assert.equal(after1.stock?.openUnits[0].remainingAmount, 9);

  current = after1;
  for (let expected = 8; expected >= 1; expected -= 1) {
    const next = consumeOnePieceOrUnit(current, TODAY);
    assert.ok(next, `expected ${expected} eggs left`);
    assert.equal(next.stock?.openUnits[0].remainingAmount, expected);
    current = next;
  }

  // Last egg consumed -> item removed cleanly
  const afterLast = consumeOnePieceOrUnit(current, TODAY);
  assert.equal(afterLast, null);
});

test('multi-step undo and redo restores multiple deleted pantry items in order', () => {
  const initial = [makeEggs(), makeMilk(), makePasta()];
  let history = EMPTY_INVENTORY_HISTORY;

  // Step 1: delete eggs
  const s1 = initial.filter((i) => i.id !== 'eggs-1');
  let pushed = pushInventoryHistory(history, initial, s1);
  history = pushed.history;
  assert.equal(pushed.entry?.kind, 'delete');
  assert.equal(pushed.entry?.label, '„Freilandeier (M)“ gelöscht');

  // Step 2: delete milk
  const s2 = s1.filter((i) => i.id !== 'milk-1');
  pushed = pushInventoryHistory(history, s1, s2);
  history = pushed.history;
  assert.equal(pushed.entry?.label, '„Vollmilch“ gelöscht');

  // Step 3: delete pasta
  const s3: InventoryItem[] = [];
  pushed = pushInventoryHistory(history, s2, s3);
  history = pushed.history;
  assert.equal(history.past.length, 3);
  assert.equal(history.future.length, 0);

  // Undo step 3 -> pasta back
  const u1 = undoInventoryHistory(history);
  assert.ok(u1);
  history = u1.history;
  assert.deepEqual(u1.nextItems.map((i) => i.id), ['pasta-1']);

  // Undo step 2 -> milk & pasta back
  const u2 = undoInventoryHistory(history);
  assert.ok(u2);
  history = u2.history;
  assert.deepEqual(u2.nextItems.map((i) => i.id), ['milk-1', 'pasta-1']);

  // Undo step 1 -> all 3 back
  const u3 = undoInventoryHistory(history);
  assert.ok(u3);
  history = u3.history;
  assert.deepEqual(u3.nextItems.map((i) => i.id), ['eggs-1', 'milk-1', 'pasta-1']);
  assert.equal(history.past.length, 0);
  assert.equal(history.future.length, 3);

  // Redo step 1 -> eggs deleted again
  const r1 = redoInventoryHistory(history);
  assert.ok(r1);
  history = r1.history;
  assert.deepEqual(r1.nextItems.map((i) => i.id), ['milk-1', 'pasta-1']);
  assert.equal(history.past.length, 1);
  assert.equal(history.future.length, 2);

  // New mutation after undo clears redo branch
  const afterNewAdd = [...r1.nextItems, makeEggs('eggs-2')];
  const branched = pushInventoryHistory(history, r1.nextItems, afterNewAdd);
  assert.equal(branched.history.future.length, 0);
  assert.equal(branched.history.past.length, 2);
});

test('jumpInventoryHistoryToPast and jumpInventoryHistoryToFuture handle multi-step jumps consistently', () => {
  const s0 = [makeEggs(), makeMilk(), makePasta()];
  const s1 = s0.slice(1); // deleted eggs
  const s2 = s1.slice(1); // deleted milk
  const s3: InventoryItem[] = []; // deleted pasta

  let history = EMPTY_INVENTORY_HISTORY;
  history = pushInventoryHistory(history, s0, s1).history;
  history = pushInventoryHistory(history, s1, s2).history;
  history = pushInventoryHistory(history, s2, s3).history;

  // Jump all the way back to before index 0 (all 3 items restored)
  const backAll = jumpInventoryHistoryToPast(history, 0);
  assert.ok(backAll);
  assert.deepEqual(backAll.nextItems.map((i) => i.id), ['eggs-1', 'milk-1', 'pasta-1']);
  assert.equal(backAll.history.past.length, 0);
  assert.equal(backAll.history.future.length, 3);

  // Jump forward through index 1 (milk & eggs deleted, pasta remains)
  const fwdMid = jumpInventoryHistoryToFuture(backAll.history, 1);
  assert.ok(fwdMid);
  assert.deepEqual(fwdMid.nextItems.map((i) => i.id), ['pasta-1']);
  assert.equal(fwdMid.history.past.length, 2);
  assert.equal(fwdMid.history.future.length, 1);
});

test('pushInventoryHistory ignores no-op updates and summarizes bulk changes clearly', () => {
  const s0 = [makeEggs(), makeMilk(), makePasta()];
  const noop = pushInventoryHistory(EMPTY_INVENTORY_HISTORY, s0, s0.map((i) => ({ ...i })));
  assert.equal(noop.entry, null);
  assert.equal(noop.history.past.length, 0);

  const bulkDesc = describeInventoryChange(s0, [s0[2]]);
  assert.equal(bulkDesc.kind, 'bulk');
  assert.equal(bulkDesc.label, '2 Artikel gelöscht');
  assert.equal(bulkDesc.affectedCount, 2);

  const moved = s0.map((it) => ({ ...it, storageLocation: 'Gefrierfach' as const }));
  const moveDesc = describeInventoryChange(s0, moved);
  assert.equal(moveDesc.label, '3 Artikel nach Gefrierfach verschoben');
});

test('serialize/parse round-trip preserves history while compacting oversized inline photos', () => {
  const bigPhotoItem: InventoryItem = {
    ...makeEggs(),
    customImageDataUrl: `data:image/jpeg;base64,${'A'.repeat(3000)}`,
  };
  const after = [makeMilk()];
  const { history } = pushInventoryHistory(EMPTY_INVENTORY_HISTORY, [bigPhotoItem, makeMilk()], after);
  const raw = serializeInventoryHistoryForStorage(history);
  assert.ok(raw.length < 2500, 'expected oversized base64 photo to be omitted in persisted history');
  const restored = parseInventoryHistoryFromStorage(raw);
  assert.equal(restored.past.length, 1);
  assert.equal(restored.past[0].label, '„Freilandeier (M)“ gelöscht');
  assert.equal(restored.past[0].before.length, 2);
  assert.equal(restored.past[0].before[0].customImageDataUrl, undefined);
});
