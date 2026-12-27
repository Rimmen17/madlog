import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../js/logic.js';
const foods = JSON.parse(readFileSync(new URL('../data/foods.json', import.meta.url))).map(L.rowToFood);
const e = (o) => ({ day: '2026-12-27', time: '12:00:00', meal: 'frokost', name: 'Skyr', grams: 200, kcal: 62, protein: 11, carb: 4, fat: 0.2, fiber: null, sugar: 4, salt: 0.1, ...o });
test('numbers', () => {
  assert.equal(L.parseNum('12,5'), 12.5); assert.equal(L.parseNum(' '), null); assert.equal(L.parseNum('0'), 0);
  for (const bad of ['-5', '1e3', 'abc', '1.000,5', '.']) assert.ok(Number.isNaN(L.parseNum(bad)), bad);
});
test('totals scale per 100 g and treat unknown as 0', () => {
  const t = L.totals([e(), e({ grams: 50 })]);
  assert.equal(t.kcal, 155); assert.equal(t.protein, 27.5); assert.equal(t.fiber, 0); assert.equal(t.grams, 250);
});
test('dates cross month, year and summer time', () => {
  assert.equal(L.addDays('2026-12-31', 1), '2027-01-01'); assert.equal(L.addDays('2028-03-01', -1), '2028-02-29');
  assert.equal(L.dayRange('2026-03-27', '2026-03-31').length, 5); assert.equal(L.dayRange('2026-10-23', '2026-10-27').length, 5);
});
test('meals by time', () => assert.deepEqual(['07:00', '12:30', '18:00', '22:00', '02:00'].map(L.mealForTime), ['morgenmad', 'frokost', 'aftensmad', 'snack', 'snack']));
test('food list is sane and searchable', () => {
  assert.ok(foods.length > 1300);
  for (const f of foods) assert.ok(f.name && f.kcal >= 0 && f.kcal <= 950, JSON.stringify(f));
  for (const f of foods) for (const n of L.NUTRIENTS.slice(1)) assert.ok(f[n] == null || (f[n] >= 0 && f[n] <= 100), `${f.name} ${n} ${f[n]}`);
  for (const q of ['banan', 'havregryn', 'rugbrød', 'kylling', 'æg', 'smør', 'mælk', 'ris']) assert.ok(L.searchFoods(foods, q)[0].name.toLowerCase().startsWith(q), `${q}: ${L.searchFoods(foods, q)[0].name}`);
  assert.equal(L.searchFoods(foods, 'xyzzy').length, 0); assert.equal(L.searchFoods(foods, '  ').length, 0);
});
test('shop products', () => {
  const f = L.offToFood({ code: '57', product_name: 'Skyr', brands: ['xx:arla', 'Arla'], nutriments: { 'energy-kj_100g': 260, proteins_100g: '11' }, serving_quantity: '150' });
  assert.equal(f.kcal, 62); assert.equal(f.name, 'Skyr (Arla)'); assert.equal(f.portion, 150); assert.equal(f.fat, null);
  assert.equal(L.offToFood({ product_name: 'x', nutriments: {} }), null); assert.equal(L.offToFood({ nutriments: { 'energy-kcal_100g': 5 } }), null);
  assert.equal(L.offToFood({ product_name: 'x', nutriments: { 'energy-kcal_100g': 3000 } }), null);
});
test('frequent foods remember the last grams', () => {
  const f = L.frequentFoods([e({ day: '2026-12-25', grams: 100 }), e({ grams: 250 }), e({ name: 'Banan' })]);
  assert.equal(f[0].name, 'Skyr'); assert.equal(f[0].portion, 250); assert.equal(f.length, 2);
});
test('csv is safe and Danish', () => {
  const c = L.toCsv([e({ name: '=HYPERLINK("x")', grams: 12.5 })], 'Christian');
  assert.match(c, /"'=HYPERLINK\(""x""\)";12,5;7,8;/); assert.ok(c.startsWith('\uFEFF'));
});
test('barcodes and names', () => {
  assert.ok(L.isBarcode('5701377101134')); assert.ok(L.isBarcode('57010011')); assert.ok(!L.isBarcode('12345')); assert.ok(!L.isBarcode('skyr'));
  assert.equal(L.nameToEmail(' Nicolai ', 'rimmens.example'), 'nicolai@rimmens.example'); assert.throws(() => L.nameToEmail(' ', 'x'));
});
