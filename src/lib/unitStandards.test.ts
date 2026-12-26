import assert from 'node:assert/strict';
import test from 'node:test';
import { computeStockMetrics, deductFromStock, parsePackSpec } from './stock';
import type { InventoryItem } from './types';
import {
  classifyUnitStandard,
  detectUncertainAmount,
  filterAllowedDeductUnitsForItem,
  formatGarlicHint,
  validateItemUnit,
} from './unitStandards';

test('garlic preserves Knolle and Zehe instead of collapsing to Stk.', () => {
  const spec = parsePackSpec('1 Knolle');
  assert.equal(spec.packSize, 1);
  assert.equal(spec.packUnit, 'knolle');

  const cloveSpec = parsePackSpec('2 Zehen');
  assert.equal(cloveSpec.packSize, 2);
  assert.equal(cloveSpec.packUnit, 'zehe');

  const garlicItem: InventoryItem = {
    id: 'inv-garlic',
    name: 'Knoblauch',
    quantity: 1,
    amount: '1 Knolle',
    category: 'Frisch & Gemüse',
    status: 'Vorrat (haltbar)',
    shelfLifeDays: 21,
    expiresAt: '2026-12-28',
    iconKey: 'garlic',
    photoVerified: true,
    addedAt: '2026-12-05',
  };
  const metrics = computeStockMetrics(garlicItem);
  assert.match(metrics.compactLabel, /Knolle/);
  assert.doesNotMatch(metrics.compactLabel, /Stk\./);
  assert.equal(formatGarlicHint('1 Knolle', 'Knoblauch'), '≈ 10 Zehen');

  // Deduct 2 Zehen from 1 Knolle -> keeps 80% (0.8 Knolle)
  const deducted = deductFromStock(garlicItem, 2, 'zehe', '2026-12-11');
  assert.equal(deducted.applied, true);
  assert.ok(deducted.item);
  assert.equal(deducted.item?.stock?.openUnits[0]?.fillPercent, 80);
});

test('strict unit rules reject invalid units for garlic, liquids, solids, and eggs', () => {
  // Garlic rejects Stk.
  const badGarlic = validateItemUnit('Knoblauch', '1 Stk.', 'Frisch & Gemüse');
  assert.equal(badGarlic.ok, false);
  assert.equal(badGarlic.severity, 'error');
  assert.equal(badGarlic.suggestedAmount, '1 Knolle');

  const goodGarlic = validateItemUnit('Knoblauch', '1 Knolle', 'Frisch & Gemüse');
  assert.equal(goodGarlic.ok, true);
  assert.equal(goodGarlic.severity, 'ok');

  // Liquids require ml/l and reject g/Stk.
  assert.equal(validateItemUnit('Hafermilch Bio', '500 g', 'Kühlung (Milch/Fleisch/Tofu)').ok, false);
  assert.equal(validateItemUnit('Olivenöl', '1 Stk.', 'Trocken & Konserven').ok, false);
  assert.equal(validateItemUnit('Kikkoman Sojasauce', '250 ml', 'Asia / Spezial').ok, true);
  assert.equal(validateItemUnit('Hafermilch Bio', '1 l', 'Getränke').ok, true);

  // Crispy Chiliöl in a jar is allowed in grams
  assert.equal(validateItemUnit('Lao Gan Ma Crispy Chiliöl', '275 g', 'Asia / Spezial').ok, true);
  // Liquid Chiliöl enforces ml/l
  assert.equal(validateItemUnit('Chiliöl', '190 g', 'Asia / Spezial').ok, false);
  assert.equal(validateItemUnit('Chiliöl', '190 ml', 'Asia / Spezial').ok, true);

  // Solids reject ml/l
  assert.equal(validateItemUnit('Spaghetti', '500 ml', 'Trocken & Konserven').ok, false);
  assert.equal(validateItemUnit('Spaghetti', '500 g', 'Trocken & Konserven').ok, true);

  // Eggs reject g/kg
  assert.equal(validateItemUnit('Freilandeier', '500 g', 'Kühlung (Milch/Fleisch/Tofu)').ok, false);
  assert.equal(validateItemUnit('Freilandeier', '10 Stk.', 'Kühlung (Milch/Fleisch/Tofu)').ok, true);
});

test('detectUncertainAmount flags missing, bare numeric, price-like, and ambiguous receipt amounts', () => {
  assert.equal(detectUncertainAmount('', 'Milch', 'Kühlung (Milch/Fleisch/Tofu)').uncertain, true);
  assert.equal(detectUncertainAmount('500', 'Spaghetti', 'Trocken & Konserven').uncertain, true);
  assert.equal(detectUncertainAmount('1.99', 'Karotten', 'Frisch & Gemüse').uncertain, true);
  assert.equal(detectUncertainAmount('1 Stk.', 'Knoblauch', 'Frisch & Gemüse').uncertain, true);
  assert.equal(detectUncertainAmount('1 Stk.', 'Spaghetti', 'Trocken & Konserven').uncertain, true);
  assert.equal(detectUncertainAmount('1 Stk.', 'Brokkoli', 'Frisch & Gemüse').uncertain, true);
  assert.equal(detectUncertainAmount('500 g', 'Spaghetti', 'Trocken & Konserven').uncertain, false);
  assert.equal(detectUncertainAmount('1 Knolle', 'Knoblauch', 'Frisch & Gemüse').uncertain, false);
});

test('liquid and garlic unit filters only expose appropriate consumption units', () => {
  const milkUnits = filterAllowedDeductUnitsForItem('Vollmilch', 'Kühlung (Milch/Fleisch/Tofu)').map(
    (u) => u.value
  );
  assert.ok(milkUnits.includes('ml'));
  assert.ok(milkUnits.includes('l'));
  assert.ok(!milkUnits.includes('g'));
  assert.ok(!milkUnits.includes('stk'));

  const garlicUnits = filterAllowedDeductUnitsForItem('Knoblauch', 'Frisch & Gemüse').map(
    (u) => u.value
  );
  assert.ok(garlicUnits.includes('zehe'));
  assert.ok(garlicUnits.includes('knolle'));
  assert.ok(!garlicUnits.includes('ml'));

  const herbProfile = classifyUnitStandard('Frühlingszwiebeln', 'Frisch & Gemüse');
  assert.equal(herbProfile.defaultUnit, 'bund');
});

test('single_pack_meal classifies instant noodles, ramen, and ready-to-eat items as countable packages', () => {
  const cases: Array<[string, 'Trocken & Konserven' | 'Tiefkühl' | 'Asia / Spezial', string]> = [
    ['Instant Nudeln Huhn NISSIN 100', 'Trocken & Konserven', '1 Stk.'],
    ['Instant Nudein Huhn NISSIN 100', 'Trocken & Konserven', '1 Stk.'],
    ['Instant-Nudeln pikant NISSIN 10', 'Trocken & Konserven', '2 Stk.'],
    ['Kyoto Ramen Miso& Tonkotsu', 'Asia / Spezial', '1 Pack.'],
    ['TK Onigiri Reisbällchen New Orl', 'Tiefkühl', '1 Stk.'],
    ['Joghurt Eis mit Fruchtgeschmack', 'Tiefkühl', '1 Stk.'],
    ['Schwammkuchen handgemacht', 'Trocken & Konserven', '1 Stk.'],
  ];

  for (const [name, cat, amt] of cases) {
    const profile = classifyUnitStandard(name, cat);
    assert.equal(profile.family, 'single_pack_meal', `Expected single_pack_meal for ${name}`);
    assert.equal(profile.defaultUnit, 'pack');
    assert.equal(detectUncertainAmount(amt, name, cat).uncertain, false, `Unexpected warning for ${name} (${amt})`);
  }

  // Bulk pasta/rice still warns on ambiguous 1 Stk. and offers 1 Pack. quick override
  const spaghettiCheck = detectUncertainAmount('1 Stk.', 'Spaghetti', 'Trocken & Konserven');
  assert.equal(spaghettiCheck.uncertain, true);
  assert.ok(spaghettiCheck.quickOptions.includes('1 Pack.'));
  assert.ok(spaghettiCheck.quickOptions.includes('1 Port.'));
});

