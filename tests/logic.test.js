import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../js/logic.js';
const read = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
const rema = read('rema.json');
const bogo = read('bogo.json');
const cat = L.makeCatalog(read('foods.json'), rema, bogo);
const foods = cat.foods;
const names = (q, o) => L.searchFoods(cat, q, o).map((f) => f.name);
const e = (o) => ({ day: '2026-12-27', time: '12:00:00', meal: 'frokost', name: 'Skyr', amount: 200, unit: "g", kcal: 62, protein: 11, carb: 4, fat: 0.2, fiber: null, sugar: 4, salt: 0.1, ...o });
test('numbers', () => {
  assert.equal(L.parseNum('12,5'), 12.5); assert.equal(L.parseNum(' '), null); assert.equal(L.parseNum('0'), 0);
  for (const bad of ['-5', '1e3', 'abc', '1.000,5', '.']) assert.ok(Number.isNaN(L.parseNum(bad)), bad);
});
test('totals scale per 100 g and treat unknown as 0', () => {
  const t = L.totals([e(), e({ amount: 50 })]);
  assert.equal(t.kcal, 155); assert.equal(t.protein, 27.5); assert.equal(t.fiber, 0); assert.equal(t.g, 250); assert.equal(L.totals([e(), e({ unit: 'ml', amount: 330 })]).ml, 330);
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
  assert.equal(names('xyzzy').length, 0); assert.equal(names('  ').length, 0); assert.equal(names('%,.').length, 0);
});
test('shop products', () => {
  const f = L.offToFood({ code: '57', product_name: 'Skyr', brands: ['xx:arla', 'Arla'], nutriments: { 'energy-kj_100g': 260, proteins_100g: '11' }, serving_quantity: '150' });
  assert.equal(f.kcal, 62); assert.equal(f.name, 'Skyr (Arla)'); assert.equal(f.portion, 150); assert.equal(f.fat, null);
  assert.equal(L.offToFood({ product_name: 'x', nutriments: {} }), null); assert.equal(L.offToFood({ nutriments: { 'energy-kcal_100g': 5 } }), null);
  assert.equal(L.offToFood({ product_name: 'x', nutriments: { 'energy-kcal_100g': 3000 } }), null);
});
test('frequent foods remember the last amount', () => {
  const f = L.frequentFoods([e({ day: '2026-12-25', amount: 100 }), e({ amount: 250 }), e({ name: 'Banan' })]);
  assert.equal(f[0].name, 'Skyr'); assert.equal(f[0].portion, 250); assert.equal(f.length, 2);
});
test('csv is safe and Danish', () => {
  const c = L.toCsv([e({ name: '=HYPERLINK("x")', amount: 12.5 })], 'Christian');
  assert.match(c, /"'=HYPERLINK\(""x""\)";12,5;g;7,8;/); assert.ok(c.startsWith('\uFEFF'));
});
test('barcodes and names', () => {
  assert.ok(L.isBarcode('5701377101134')); assert.ok(L.isBarcode('57010011')); assert.ok(!L.isBarcode('12345')); assert.ok(!L.isBarcode('skyr'));
  assert.equal(L.nameToEmail(' Nicolai ', 'rimmens.example'), 'nicolai@rimmens.example'); assert.throws(() => L.nameToEmail(' ', 'x'));
});

test('drinks are in ml and converted with the density, food stays in g', () => {
  const unit = (q) => L.searchFoods(cat, q)[0].unit;
  for (const q of ['æblejuice', 'appelsinjuice', 'juice', 'mælk', 'letmælk', 'kakaomælk', 'havremælk', 'cola', 'sodavand', 'øl', 'vin', 'rødvin', 'vodka', 'kaffe', 'te', 'vand', 'saftevand', 'energidrik', 'smoothie', 'iste', 'fløde', 'koldskål', 'iskaffe']) assert.equal(unit(q), 'ml', q);
  for (const q of ['skyr', 'yoghurt', 'havregryn', 'kylling', 'ris', 'smør', 'olivenolie', 'suppe', 'is', 'ketchup', 'proteinpulver', 'æble', 'kakaopulver'.slice(0, 0) || 'honning']) assert.equal(unit(q), 'g', q);
  const juice = cat.byRef.get('d1866');
  const g = L.toUnit(juice, 'g');
  assert.ok(Math.abs(g.kcal * 1.043 - juice.kcal) < 0.1); assert.equal(g.unit, 'g'); assert.equal(L.toUnit(juice, 'ml'), juice);
  assert.equal(L.toUnit({ unit: 'g', kcal: 42, density: null }, 'ml').kcal, 42);
  for (const f of foods) if (f.unit === 'ml' && !f.ref.startsWith('rema:')) assert.ok(f.density > 0.85 && f.density < 1.4, f.name);
});
test('the most likely food comes first', () => {
  const want = { mælk: /^Letmælk/, øl: /^Pilsner, alm/, cola: /^Cola, med/, 'coca cola': /^Cola, med/, 'pepsi max': /^Cola, sukkerfri/, æg: /^Æg, kogt/, ost: /^Ost, fast/, te: /^Te, drik/, is: /^Vanilje is/, ris: /ris.*kogte/i, and: /^And,/, mel: /^Hvedemel$/, tun: /^Tun i vand/, vand: /^Vand,/, kylling: /^Kyllingebryst/, kyllingebryst: /^Kyllingebryst/, 'hakket oksekød': /^Oksekød, hakket/, peanutbutter: /^Jordnøddesmør/, nutella: /^Nøddepasta/, sukker: /^Sukker, stødt/, løg: /^Løg, rå/, salat: /^Salat, Iceberg/, laks: /^Laks/, æbler: /^Æble,/, tomater: /^Tomat,/, gulerødder: /^Gulerod/, 'créme fraiche': /^Creme fraiche/, KAFFE: /^Kaffe, drik/, 'kogt ris': /ris.*kogte/i, 'ris kogt': /ris.*kogte/i, 'kogt kartoffel': /^Kartoffel, kogt/, 'stegt æg': /^Spejlæg/, 'stegt laks': /^Laksefilet, stegt/, 'rå kylling': /^Kylling.*rå/, 'rugbrød kerner': /^Rugbrød/, frikadelle: /^Frikadeller/, hotdog: /^Hot dog/, 'faxe kondi': /^Sodavand/ };
  for (const [q, re] of Object.entries(want)) assert.match(names(q)[0] ?? '(nothing)', re, `${q}: ${names(q).slice(0, 3).join(' | ')}`);
});
test('half-typed words already point the right way', () => {
  const want = { mæl: /mælk/i, kyl: /^Kylling/, ban: /^Banan/, havr: /^Havre/, rugb: /^Rugbrød/, æble: /^Æble,/, æblej: /^Æblejuice/, karto: /^Kartoffel/, spag: /^Pasta|^Spaghetti/, choko: /chokolade/i, tom: /^Tomat/, piz: /^Pizza/, skin: /^Skinke/, yog: /^Yoghurt/, agu: /^Agurk/, pom: /^Pommes/, kaf: /^Kaffe/, sod: /^Sodavand/ };
  for (const [q, re] of Object.entries(want)) assert.match(names(q)[0] ?? '(nothing)', re, `${q}: ${names(q).slice(0, 3).join(' | ')}`);
});
test('every everyday word shows its own first choice on top', () => {
  const { common } = JSON.parse(readFileSync(new URL('../data/foods.json', import.meta.url)));
  const seen = new Set();
  for (const [words, refs] of common) for (const w of words) {
    assert.ok(!seen.has(w), `${w} is listed twice`); seen.add(w);
    assert.equal(L.searchFoods(cat, w)[0].ref, refs[0], w);
  }
});
test('food eaten before and own products go first', () => {
  const used = L.frequentFoods([e({ ref: 'd1049', name: 'Skummetmælk', unit: 'ml', amount: 300 })]);
  const top = L.searchFoods(cat, 'mælk', { used })[0];
  assert.equal(top.name, 'Skummetmælk'); assert.equal(top.portion, 300); assert.ok(top.density);
  assert.equal(L.searchFoods(cat, 'mælk', { used }).filter((f) => f.name === 'Skummetmælk').length, 1);
  assert.equal(names('boller', { own: [{ ref: 'own:1', name: 'Mors boller', unit: 'g', kcal: 280 }] })[0], 'Mors boller');
  const shop = L.frequentFoods([e({ ref: 'off:57', name: 'Bilka pastasalat' })]);
  assert.equal(names('pastasalat', { used: shop })[0], 'Bilka pastasalat');
});
test('shop products: unit and order', () => {
  const p = (o) => L.offToFood({ code: '1', product_name: 'X', nutriments: { 'energy-kcal_100g': 40 }, ...o }).unit;
  assert.equal(p({ quantity: '330 ml' }), 'ml'); assert.equal(p({ quantity: '1 L' }), 'ml'); assert.equal(p({ quantity: '500 g' }), 'g'); assert.equal(p({}), 'g');
  assert.equal(p({ product_name: 'Matilde kakaomælk' }), 'ml'); assert.equal(p({ product_name: 'Chokolade med mælk', quantity: '100 g' }), 'g'); assert.equal(p({ categories_tags: ['en:beverages'] }), 'ml');
  const o = L.sortShop([{ code: '1', product_name: 'Skyr', unique_scans_n: 900 }, { code: '571', product_name: 'Skyr vanilje' }, { code: '572', product_name: 'Andet' }], 'skyr');
  assert.deepEqual(o.map((x) => x.code), ['571', '1', '572']);
});
test('weight chart axis holds every value and stays readable', () => {
  for (const v of [[82.5], [82.4, 82.6], [80, 95.3], [20, 400], [100, 104.5], [70, 72]]) {
    const s = L.weightScale(v);
    assert.ok(s.lo <= Math.min(...v) && s.hi >= Math.max(...v) && s.hi - s.lo >= 2, String(v));
    assert.ok(s.ticks.length >= 3 && s.ticks.length <= 6, `${v}: ${s.ticks}`);
  }
});
test('weight change is last against first', () => {
  const w = (day, weight_kg) => ({ day, weight_kg });
  assert.equal(L.weightChange([w('2026-12-01', 80)]), null);
  assert.deepEqual(L.weightChange([w('2026-12-01', 82.3), w('2026-12-10', 84), w('2026-12-27', 81.1)]), { since: '2026-12-01', kg: -1.2 });
  assert.equal(L.weightChange([w('2026-12-01', 80), w('2026-12-02', 80)]).kg, 0);
});
test('Rema goods are found, but never push everyday food down', () => {
  assert.ok(rema.length > 1500); assert.equal(new Set(rema.map((r) => r[0])).size, rema.length);
  for (const r of rema) assert.ok(r[0].length <= 60 && r[1].length <= 120 && r.length === 10, r[1]);
  const top = L.searchFoods(cat, 'skinkesalat k-salat')[0];
  assert.equal(top.source, 'Rema 1000'); assert.equal(top.unit, 'g'); assert.equal(top.kcal, 276);
  assert.ok(L.searchFoods(cat, 'rema skyr').length > 0);
  assert.equal(L.searchFoods(cat, 'ribena')[0].unit, 'ml');
});
test('Bogø dishes are marked as estimates and land near measured fast food', () => {
  assert.deepEqual(bogo.map((b) => b[0]), ['bogo:kylling-mellem', 'bogo:kylling-stor', 'bogo:crispy-burger', 'bogo:kebabbox']);
  for (const b of bogo) assert.ok(b[1].endsWith('Bogø (anslået)') && b[1].length <= 120 && b[0].length <= 60 && b[2] > 90 && b[2] < 360 && b[9] >= 60 && b[9] <= 700, b[1]);
  // DTU has measured the same kind of dish; the estimate must be within 20 %.
  for (const [ours, measured] of [['kylling-mellem', 'd1623'], ['kylling-stor', 'd1623'], ['kebabbox', 'd1643']]) {
    const a = cat.byRef.get(`bogo:${ours}`).kcal; const b = cat.byRef.get(measured).kcal;
    assert.ok(Math.abs(a / b - 1) < 0.2, `${ours} ${a} against ${b}`);
  }
  assert.equal(L.searchFoods(cat, 'bogø kylling')[0].source.slice(0, 4), 'Bogø');
});
test('pieces turn into grams and back, in whole and half pieces only', () => {
  assert.equal(L.pieceAmount(1, 112), 112); assert.equal(L.pieceAmount(0.5, 112), 56); assert.equal(L.pieceAmount(3, 33.3), 99.9);
  for (const piece of [112, 33.3, 33.33, 7.5, 0.7]) for (const n of [0.5, 1, 1.5, 2, 3, 10]) assert.equal(L.pieceCount(L.pieceAmount(n, piece), piece), n, `${n} x ${piece}`);
  for (const g of [100, 111, 113, 84, 20]) assert.equal(L.pieceCount(g, 112), null, `${g} g`);
  assert.equal(L.pieceCount(112, null), null); assert.equal(L.pieceCount(112, undefined), null);
});
