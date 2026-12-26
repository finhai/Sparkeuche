import assert from 'node:assert/strict';
import test from 'node:test';

import { buildBudgetTestState } from './budgetTestAccount';
import {
  generateGuidedMealPlan,
  matchesWithSynonyms,
  rankAllOfferCandidatesForIngredient,
} from './smartPlanner';
import type { WeeklyOffer } from './types';

function makeOffer(overrides: Partial<WeeklyOffer> & { product: string; price: number }): WeeklyOffer {
  return {
    id: `offer-${overrides.product}`,
    store: 'Penny',
    unit: '1 Stk.',
    basePrice: '—',
    validUntil: '2026-12-31',
    weekKey: '2026-W52',
    offerCategory: 'Snacks & Getränke',
    ...overrides,
  };
}

test('confectionery and surprise eggs never match real egg ingredients', () => {
  assert.equal(matchesWithSynonyms('Freilandeier', 'FERRERO Riesen-Ü-Ei'), false);
  assert.equal(matchesWithSynonyms('Freilandeier', 'Kinder Überraschung Maxi Ei'), false);
  assert.equal(matchesWithSynonyms('Eier', 'Schokoladen Osterei 200 g'), false);
  assert.equal(matchesWithSynonyms('Eier', 'Eierlikör 0,5 l'), false);
  assert.equal(matchesWithSynonyms('Eier', 'Frische Eiernudeln 500 g'), false);

  assert.equal(matchesWithSynonyms('Freilandeier', 'Bio-Eier 6 Stück'), true);
  assert.equal(matchesWithSynonyms('Freilandeier', 'Freiland-Eier Größe M 10er'), true);
  assert.equal(matchesWithSynonyms('Eier', 'Bodenhaltung Eier 10 Stk.'), true);
});

test('rankAllOfferCandidatesForIngredient rejects Ferrero Riesen-Ü-Ei even when priced as offer and picks real eggs', () => {
  const offers: WeeklyOffer[] = [
    makeOffer({
      id: 'bad-candy',
      product: 'FERRERO Riesen-Ü-Ei',
      price: 9.99,
      unit: '220 g',
      store: 'Penny',
      offerCategory: 'Snacks & Getränke',
    }),
    makeOffer({
      id: 'bad-candy-miscat',
      product: 'FERRERO Riesen-Ü-Ei',
      price: 4.99,
      unit: '220 g',
      store: 'Penny',
      offerCategory: 'Kochen',
    }),
    makeOffer({
      id: 'real-eggs',
      product: 'Freilandeier Größe M',
      price: 1.99,
      unit: '10 Stk.',
      store: 'Aldi Süd',
      offerCategory: 'Kochen',
    }),
  ];

  const ranked = rankAllOfferCandidatesForIngredient(
    'Freilandeier',
    offers,
    undefined,
    ['Penny', 'Aldi Süd'],
    '2026-12-26',
    7
  );

  assert.equal(ranked.length, 1);
  assert.equal(ranked[0]?.offer.id, 'real-eggs');
});

test('closed days before the first open shopping day prefer 0-buy pantry-only cookable meals', () => {
  const testState = buildBudgetTestState('2026-12-26');
  const plan = generateGuidedMealPlan({
    startDateIso: '2026-12-26', // 2. Weihnachtstag (closed), followed by 2026-12-27 Sonntag (closed)
    planDaysCount: 7,
    planBudgetEur: 40,
    calendarDays: [],
    inventory: testState.inventory,
    offers: testState.offers,
    preferences: testState.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: '2026-12-26',
    diversityFocus: 'dinner',
  });

  assert.equal(plan.diversityFocus, 'dinner');
  const closedDays = plan.days.filter((d) => d.dateIso === '2026-12-26' || d.dateIso === '2026-12-27');
  assert.equal(closedDays.length, 2);
  for (const day of closedDays) {
    const missingItems = (day.slots ?? []).flatMap((s) => s.buyItems ?? []);
    assert.deepEqual(
      missingItems,
      [],
      `Closed day ${day.dateIso} must not require un-buyable items before Monday shopping: ${missingItems.join(', ')}`
    );
  }
  const dinners = plan.days.flatMap((d) => (d.slots ?? []).filter((s) => s.slotType === 'dinner').map((s) => s.title));
  assert.ok(new Set(dinners).size >= 5, `Expected diverse dinners with diversityFocus='dinner', got: ${dinners.join(', ')}`);
});

