import assert from 'node:assert/strict';
import test from 'node:test';
import { getOfferSourceStatusBadge } from './offerDedup';
import { RECIPE_CATALOG, findCatalogRecipeByTitle } from './seedData';

test('getOfferSourceStatusBadge returns consistent desktop and compact mobile labels', () => {
  assert.equal(getOfferSourceStatusBadge('ok').label, 'Online-Feed');
  assert.equal(getOfferSourceStatusBadge('blocked').label, 'Bot-Schutz');
  assert.equal(getOfferSourceStatusBadge('no_offers').label, 'Kein Online-Feed');
  assert.equal(getOfferSourceStatusBadge('no_offers', { compact: true }).label, 'Kein Feed');
  assert.equal(getOfferSourceStatusBadge('unsupported').label, 'Nur manuell / Scan');
  assert.equal(getOfferSourceStatusBadge(undefined, { compact: true }).label, 'Nur manuell');
});

test('findCatalogRecipeByTitle matches case-insensitively and strips leftover suffixes', () => {
  const sample = RECIPE_CATALOG[0];
  assert.ok(sample, 'Expected at least one recipe in catalog');
  assert.equal(findCatalogRecipeByTitle(sample.title)?.id, sample.id);
  assert.equal(findCatalogRecipeByTitle(`  ${sample.title.toUpperCase()}  `)?.id, sample.id);
  assert.equal(findCatalogRecipeByTitle(`${sample.title} (Rest)`)?.id, sample.id);
  assert.equal(findCatalogRecipeByTitle(`${sample.title} (Vortag)`)?.id, sample.id);
  assert.equal(findCatalogRecipeByTitle(''), undefined);
  assert.equal(findCatalogRecipeByTitle('Nicht existierendes Testrezept XYZ'), undefined);
});
