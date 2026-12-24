import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPwaUpdate,
  dismissPwaUpdate,
  isPwaUpdateAvailable,
  registerPwaUpdateHandler,
  subscribePwaUpdate,
} from './pwaUpdates';

test('pwaUpdates notifies subscribers and applies or dismisses without forced auto-reload', async () => {
  const seen: boolean[] = [];
  const unsubscribe = subscribePwaUpdate((ready) => seen.push(ready));
  assert.equal(isPwaUpdateAvailable(), false);

  let applied = 0;
  registerPwaUpdateHandler(() => {
    applied += 1;
  });
  assert.equal(isPwaUpdateAvailable(), true);

  dismissPwaUpdate();
  assert.equal(isPwaUpdateAvailable(), false);
  assert.equal(applied, 0);

  registerPwaUpdateHandler(() => {
    applied += 1;
  });
  await applyPwaUpdate();
  assert.equal(applied, 1);
  assert.equal(isPwaUpdateAvailable(), false);

  unsubscribe();
  assert.deepEqual(seen, [false, true, false, true, false]);
});
