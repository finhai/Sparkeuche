import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PRIMARY_PILLARS,
  getPillarSubTabs,
  normalizeTabKey,
  resolveActivePillar,
  resolveTabFromQuery,
} from './navigation';

test('PRIMARY_PILLARS defines exactly 5 streamlined top-level pillars', () => {
  assert.deepEqual(
    PRIMARY_PILLARS.map((p) => p.label),
    ['Heute', 'Vorrat', 'Einkauf', 'Kochen', 'Budget']
  );
});

test('resolveActivePillar maps every consolidated tab and excludes utility header destinations', () => {
  assert.equal(resolveActivePillar('home'), 'heute');
  assert.equal(resolveActivePillar('kalender'), 'heute');
  assert.equal(resolveActivePillar('vorrat'), 'vorrat');
  assert.equal(resolveActivePillar('kochen'), 'kochen');
  assert.equal(resolveActivePillar('wochenplan'), 'einkauf');
  assert.equal(resolveActivePillar('angebote'), 'einkauf');
  assert.equal(resolveActivePillar('budget'), 'budget');
  assert.equal(resolveActivePillar('inbox'), null);
  assert.equal(resolveActivePillar('einstellungen'), null);
  assert.equal(resolveActivePillar('admin'), null);
});

test('getPillarSubTabs exposes sub-navigation only for multi-view pillars', () => {
  assert.deepEqual(
    getPillarSubTabs('heute').map((t) => t.key),
    ['home', 'kalender']
  );
  assert.deepEqual(
    getPillarSubTabs('einkauf').map((t) => t.key),
    ['wochenplan', 'angebote']
  );
  assert.deepEqual(getPillarSubTabs('vorrat'), []);
  assert.deepEqual(getPillarSubTabs('kochen'), []);
  assert.deepEqual(getPillarSubTabs('budget'), []);
  assert.deepEqual(getPillarSubTabs(null), []);
});

test('normalizeTabKey and resolveTabFromQuery preserve legacy deep links and new pillar aliases', () => {
  assert.equal(normalizeTabKey('angebote'), 'angebote');
  assert.equal(normalizeTabKey('kalender'), 'kalender');
  assert.equal(normalizeTabKey('heute'), 'home');
  assert.equal(normalizeTabKey('einkauf'), 'wochenplan');
  assert.equal(normalizeTabKey('scannen'), 'inbox');
  assert.equal(normalizeTabKey('settings'), 'einstellungen');
  assert.equal(normalizeTabKey('unknown-tab'), null);

  assert.deepEqual(resolveTabFromQuery('einkauf', true, 'vorrat'), {
    tab: 'wochenplan',
    adminRequested: false,
  });
  assert.deepEqual(resolveTabFromQuery('angebote', true, 'home'), {
    tab: 'angebote',
    adminRequested: false,
  });
  assert.deepEqual(resolveTabFromQuery('admin', true, 'home'), {
    tab: 'admin',
    adminRequested: true,
  });
  assert.deepEqual(resolveTabFromQuery('bogus', true, 'vorrat'), {
    tab: 'home',
    adminRequested: false,
  });
  assert.deepEqual(resolveTabFromQuery(null, false, 'kochen'), {
    tab: 'kochen',
    adminRequested: false,
  });
});
