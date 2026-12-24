import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveItemStorageGuidance } from './storageGuidance';

test('garlic storage guidance recommends cool dark dry storage and never fridge', () => {
  const g = resolveItemStorageGuidance({ name: 'Knoblauch', category: 'Frisch & Gemüse' });
  assert.match(g.locationLabel, /kühl, dunkel & trocken/i);
  assert.match(g.tip, /nicht in den kühlschrank/i);
  assert.match(g.shelfSummary, /wochen/i);
  assert.match(g.packagingReminder, /packung|mhd/i);
});

test('condiments explain long shelf life when stored properly', () => {
  const mustard = resolveItemStorageGuidance({
    name: "Bautz'ner Senf mittelscharf",
    category: 'Trocken & Konserven',
  });
  const soy = resolveItemStorageGuidance({
    name: 'Kikkoman Sojasauce',
    category: 'Asia / Spezial',
  });
  assert.match(mustard.shelfSummary, /monate/i);
  assert.match(soy.shelfSummary, /monate/i);
  assert.match(mustard.packagingReminder, /packung|mhd/i);
});

test('fresh meat emphasizes strict use-by date while dairy distinguishes UHT vs fresh milk', () => {
  const chicken = resolveItemStorageGuidance({
    name: 'Hähnchenbrustfilet',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
  });
  const oatMilk = resolveItemStorageGuidance({
    name: 'Hafermilch Barista',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
  });
  assert.match(chicken.packagingReminder, /verbrauchsdatum/i);
  assert.match(oatMilk.locationLabel, /raumtemperatur/i);
});

test('every category and non-food item gets a concrete non-empty storage toast', () => {
  const tabs = resolveItemStorageGuidance({
    name: 'Spülmaschinentabs',
    category: 'Haushalt & Drogerie',
  });
  const unknown = resolveItemStorageGuidance({
    name: 'Unbekanntes Spezialprodukt',
  });
  assert.ok(tabs.locationLabel.length > 4);
  assert.ok(tabs.tip.length > 10);
  assert.ok(unknown.tip.length > 10);
  assert.match(unknown.packagingReminder, /packung|mhd/i);
});
