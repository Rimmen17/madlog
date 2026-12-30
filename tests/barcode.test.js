import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';
import { SCHEMA, seenPages, toRow } from '../supabase/functions/food-barcode/index.ts';
const good = { found: true, name: 'Skyr  (Arla)', unit: 'g', kcal: 62, protein: 11, carb: 4, fat: 0.2, fiber: null, sugar: 4, salt: 0.1, portion: null, source_url: 'https://www.shop.dk/skyr/' };
const seen = seenPages([
  { type: 'web_search_tool_result', content: [{ type: 'web_search_result', url: 'https://shop.dk/skyr?x=1' }] },
  { type: 'web_search_tool_result', content: { type: 'web_search_tool_result_error', error_code: 'unavailable' } },
  { type: 'web_fetch_tool_result', content: { type: 'web_fetch_result', url: 'https://maker.dk/a' } }, { type: 'text', text: 'https://made-up.dk/a' }]);
test('a barcode is checked before anyone is asked', () => {
  assert.equal(L.barcode(' 5449000000996 '), '5449000000996'); assert.equal(L.barcode('5449000000997'), null); // one digit wrong
  assert.equal(L.barcode('036000291452'), '0036000291452'); // American 12 digits
  assert.equal(L.barcode('96385074'), '96385074'); assert.equal(L.barcode('skyr'), null); assert.equal(L.barcode('123'), null);
});
test('a saved barcode becomes a food', () => {
  const f = L.barcodeToFood({ code: '5449000000996', name: 'Cola', unit: 'ml', kcal: 42, source: 'claude', source_url: 'https://a.dk/b' });
  assert.equal(f.ref, 'bar:5449000000996'); assert.equal(f.url, 'https://a.dk/b'); assert.match(f.source, /Claude/); assert.equal(f.protein, null);
  assert.equal(L.barcodeToFood({ code: '1', name: 'x', kcal: 1, source: 'claude', source_url: 'javascript:alert(1)' }).url, null);
});
test('answers from Claude are only used when they hold up', () => {
  assert.deepEqual([...seen], ['shop.dk/skyr', 'maker.dk/a']);
  const r = toRow(good, '5449000000996', seen);
  assert.equal(r.name, 'Skyr (Arla)'); assert.equal(r.source, 'claude'); assert.equal(r.fiber, null);
  const bad = { 'not found': { found: false }, 'page never seen': { source_url: 'https://made-up.dk/a' }, 'no page': { source_url: null }, 'script address': { source_url: 'javascript:1' }, 'no calories': { kcal: null }, 'kJ as kcal': { kcal: 1200 }, 'over 100 g': { protein: 60, carb: 60 }, 'too few calories': { kcal: 62, fat: 50 }, negative: { salt: -1 }, 'no name': { name: ' ' }, 'text as number': { kcal: '62' }, 'odd unit': { unit: 'stk' } };
  for (const [why, change] of Object.entries(bad)) assert.equal(toRow({ ...good, ...change }, '5449000000996', seen), null, why);
  assert.equal(toRow(null, '5449000000996', seen), null);
  assert.ok(toRow({ ...good, name: 'Light', kcal: 1, protein: 0, carb: 0.2, fat: 0 }, '5449000000996', seen)); // cola zero
  assert.ok(toRow({ ...good, name: 'Vodka', unit: 'ml', kcal: 220, protein: 0, carb: 0, fat: 0 }, '5449000000996', seen));
  assert.deepEqual([...SCHEMA.required].sort(), Object.keys(SCHEMA.properties).sort());
});
