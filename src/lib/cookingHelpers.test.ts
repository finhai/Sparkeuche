import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractBakingMeta,
  extractMiseEnPlaceHints,
  findIngredientSubstitute,
  getRecipeLinkAction,
  matchIngredientsForStep,
} from './cookingHelpers';
import type { InventoryItem } from './types';

function makeInvItem(name: string, quantity = 1): InventoryItem {
  return {
    id: `inv-${name}`,
    name,
    quantity,
    amount: '1 Stk.',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    status: 'Vorrat (haltbar)',
    shelfLifeDays: 10,
    expiresAt: '2027-01-10',
    iconKey: 'dairy',
    photoVerified: false,
    addedAt: '2026-12-20',
  };
}

test('extractBakingMeta detects oven temp, heat mode, pan size, and leavening scaling note', () => {
  const meta = extractBakingMeta({
    title: 'Zitronen-Rührkuchen',
    summary: 'Saftiger Kuchen aus der Springform',
    equipmentNotes: 'Springform 26 cm',
    tags: ['Backen'],
    ingredients: [
      { name: 'Weizenmehl', amount: '250 g', amountNoScale: '2 Tassen', status: 'vorrat' },
      { name: 'Backpulver', amount: '1 Pck.', amountNoScale: '1 Pck.', status: 'vorrat' },
    ],
    steps: ['Backofen auf 180 °C Ober-/Unterhitze vorheizen.', 'Ca. 45 Min. backen.'],
  });
  assert.equal(meta.isBaking, true);
  assert.equal(meta.ovenTempC, 180);
  assert.equal(meta.heatMode, 'Ober-/Unterhitze');
  assert.ok(meta.panSize?.includes('Springform'));
  assert.ok(meta.leaveningNote?.includes('Backpulver'));
});

test('extractBakingMeta ignores negated oven phrases like "ohne Backofen" and standalone bread', () => {
  const pasta = extractBakingMeta({
    title: 'Cremige Tomatenmark-Frischkäse-Spaghetti',
    summary: 'Rettet Frischkäse und Spinat.',
    equipmentNotes: 'Komplett ohne Backofen und ohne Waage in Topf + Pfanne machbar.',
    tags: ['Pasta'],
    ingredients: [{ name: 'Spaghetti', amount: '220 g', amountNoScale: '2 Hände', status: 'vorrat' }],
    steps: ['Spaghetti kochen und in der Pfanne schwenken.'],
  });
  assert.equal(pasta.isBaking, false);

  const sandwich = extractBakingMeta({
    title: 'Brotzeit mit Käse',
    summary: 'Kalte Brotzeit',
    equipmentNotes: '',
    tags: ['Schnell'],
    ingredients: [{ name: 'Bauernbrot', amount: '2 Scheiben', amountNoScale: '2 Scheiben', status: 'vorrat' }],
    steps: ['Brot mit Käse belegen.'],
  });
  assert.equal(sandwich.isBaking, false);
});

test('extractMiseEnPlaceHints bundles preheating, pan prep, thawing, and rest hints before step 1', () => {
  const hints = extractMiseEnPlaceHints([
    'Den Backofen auf 200 °C Umluft vorheizen und das Backblech mit Backpapier auslegen.',
    'Die TK-Erbsen auftauen lassen.',
    'Den Teig 30 Min. ruhen lassen.',
  ]);
  assert.ok(hints.some((h) => h.kind === 'preheat' && h.detail.includes('200')));
  assert.ok(hints.some((h) => h.kind === 'pan'));
  assert.ok(hints.some((h) => h.kind === 'thaw'));
  assert.ok(hints.some((h) => h.kind === 'rest'));
});

test('matchIngredientsForStep returns only step-referenced ingredients and avoids false substrings', () => {
  const ingredients = [
    { name: 'Reis', amount: '200 g' },
    { name: 'Eis', amount: '1 Kugel' },
    { name: 'Ei', amount: '2 Stk.' },
    { name: 'Zwiebel', amount: '1 Stk.' },
    { name: 'Knoblauch', amount: '2 Zehen' },
    { name: 'Tomate', amount: '2 Stk.' },
    { name: 'Tomatenmark', amount: '1 EL' },
    { name: 'Sojasauce', amount: '2 EL' },
  ];
  const step1 = 'Zwiebeln und Knoblauchzehen fein würfeln, dann Tomatenmark kurz anrösten.';
  const hits1 = matchIngredientsForStep(step1, ingredients).map((i) => i.name);
  assert.deepEqual(hits1.sort(), ['Knoblauch', 'Tomatenmark', 'Zwiebel']);

  const step2 = 'Reis dazugeben und mit Sojasauce ablöschen.';
  const hits2 = matchIngredientsForStep(step2, ingredients).map((i) => i.name);
  assert.deepEqual(hits2.sort(), ['Reis', 'Sojasauce']);
});

test('findIngredientSubstitute prioritizes items actually in pantry', () => {
  const inv = [makeInvItem('Frischkäse Natur'), makeInvItem('Reisessig')];
  const sub1 = findIngredientSubstitute('Crème fraîche', inv);
  assert.equal(sub1?.inStock, true);
  assert.ok(sub1?.substitute.includes('Frischkäse'));

  const sub2 = findIngredientSubstitute('Limette', inv);
  assert.equal(sub2?.inStock, true);
  assert.ok(sub2?.substitute.includes('Reisessig'));

  const subNone = findIngredientSubstitute('Drachenfrucht', inv);
  assert.equal(subNone, null);
});

test('getRecipeLinkAction strictly enforces Original-Rezept only on verified direct recipe URLs', () => {
  assert.equal(getRecipeLinkAction('', false), null);
  assert.equal(getRecipeLinkAction('https://www.chefkoch.de/rs/s0/pasta/Rezepte.html', false), null);
  assert.equal(getRecipeLinkAction('https://www.chefkoch.de/rs/s0/pasta/Rezepte.html', true), null);

  const valid = getRecipeLinkAction('https://www.chefkoch.de/rezepte/123456/spaghetti-aglio-e-olio.html', true);
  assert.equal(valid?.label, 'Original-Rezept');
  assert.equal(valid?.domain, 'chefkoch.de');
});
