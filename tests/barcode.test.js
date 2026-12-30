import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';
import { ARGS, SCHEMA, cleanEnv, readRun, toRow } from '../worker/lookup.js';
const good = { match: 'barcode', page_product: 'Skyr', name: 'Skyr  (Arla)', unit: 'g', kcal: 62, protein: 11, carb: 4, fat: 0.2, fiber: null, sugar: 4, salt: 0.1, portion: null, source_url: 'https://www.shop.dk/skyr/' };
const use = (id, url, name = 'WebFetch') => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input: { url } }] } });
const got = (id, is_error = false, code = 200) => ({ type: 'user', tool_use_result: { code }, message: { content: [{ type: 'tool_result', tool_use_id: id, is_error, content: 'see https://made-up.dk/a' }] } });
const run = readRun(['not json', ...[use('1', 'https://shop.dk/skyr?x=1'), got('1'), use('2', 'https://down.dk/a'), got('2', true), use('3', 'https://never.dk/a'), use('5', 'https://gone.dk/a'), got('5', false, 404), use('4', 'https://search.dk/a', 'WebSearch'), got('4'), { type: 'user', message: { content: 'text' } }, { type: 'result', is_error: false, structured_output: good }].map((e) => JSON.stringify(e)), ''].join('\n'));
const seen = run.opened;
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
  assert.deepEqual([...seen], ['shop.dk/skyr']); assert.equal(run.end.structured_output.kcal, 62); assert.equal(readRun('').end, null);
  const r = toRow(good, seen);
  assert.equal(r.name, 'Skyr (Arla)'); assert.equal(r.fiber, null);
  const bad = { 'not sure': { match: 'none' }, 'no match given': { match: undefined }, 'page that failed': { source_url: 'https://down.dk/a' }, 'page not there': { source_url: 'https://gone.dk/a' }, 'page never seen': { source_url: 'https://made-up.dk/a' }, 'no page': { source_url: null }, 'script address': { source_url: 'javascript:1' }, 'no calories': { kcal: null }, 'kJ as kcal': { kcal: 1200 }, 'over 100 g': { protein: 60, carb: 60 }, 'too few calories': { kcal: 62, fat: 50 }, negative: { salt: -1 }, 'no name': { name: ' ' }, 'text as number': { kcal: '62' }, 'odd unit': { unit: 'stk' } };
  for (const [why, change] of Object.entries(bad)) assert.equal(toRow({ ...good, ...change }, seen), null, why);
  assert.equal(toRow(null, seen), null);
  assert.ok(toRow({ ...good, name: 'Light', kcal: 1, protein: 0, carb: 0.2, fat: 0 }, seen)); // cola zero
  assert.ok(toRow({ ...good, name: 'Vodka', unit: 'ml', kcal: 220, protein: 0, carb: 0, fat: 0 }, seen));
  assert.deepEqual([...SCHEMA.required].sort(), Object.keys(SCHEMA.properties).sort());
});
test('Claude can only search and read, on the plan and never on a key', () => {
  assert.equal(ARGS[ARGS.indexOf('--tools') + 1], 'WebSearch,WebFetch'); assert.ok(ARGS.includes('--strict-mcp-config')); assert.equal(ARGS[ARGS.indexOf('--setting-sources') + 1], '');
  assert.deepEqual(cleanEnv({ PATH: 'x', ANTHROPIC_API_KEY: 'k', CLAUDECODE: '1', Claude_Code_X: '1' }), { PATH: 'x' });
});
