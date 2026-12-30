// Pure helpers, no browser needed (tests/logic.test.js).
export const NUTRIENTS = ['kcal', 'protein', 'carb', 'fat', 'fiber', 'sugar', 'salt'];
export const MEALS = [['morgenmad', 'Morgenmad'], ['frokost', 'Frokost'], ['aftensmad', 'Aftensmad'], ['snack', 'Snacks og drikke']];

const pad = (n) => String(n).padStart(2, '0');
export const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const timeKey = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  return dateKey(new Date(y, m - 1, d + n));
}
export function dayRange(from, to) {
  const out = [];
  for (let k = from; k <= to; k = addDays(k, 1)) out.push(k);
  return out;
}

// "12,5" -> 12.5. Empty -> null. Anything else that is not a number >= 0 -> NaN.
export function parseNum(text) {
  const t = String(text ?? '').trim().replace(',', '.');
  if (!t) return null;
  return /^\d*\.?\d+$|^\d+\.$/.test(t) ? Number(t) : NaN;
}

export function mealForTime(time) {
  const h = Number(time.slice(0, 2));
  if (h >= 4 && h < 10) return 'morgenmad';
  if (h >= 11 && h < 14) return 'frokost';
  if (h >= 17 && h < 21) return 'aftensmad';
  return 'snack';
}

// Nutrients of an entry: values are stored per 100 of its unit (g or ml) together with the amount.
export function amountOf(entry, nutrient) {
  return ((entry[nutrient] ?? 0) * entry.amount) / 100;
}
export function totals(entries) {
  const sum = Object.fromEntries(NUTRIENTS.map((n) => [n, 0]));
  sum.g = 0; sum.ml = 0;
  for (const e of entries) {
    sum[e.unit] += e.amount;
    for (const n of NUTRIENTS) sum[n] += amountOf(e, n);
  }
  return sum;
}

const fold = (s) => s.toLowerCase().normalize('NFC').replace(/[éèêë]/g, 'e').replace(/[îï]/g, 'i').replace(/[ûü]/g, 'u');
const wordsOf = (s) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// Same food in the other unit. With a known density (g per ml) the values are converted;
// without one the pack's numbers are kept, because they are already per 100 of the pack's own unit.
export function toUnit(food, unit) {
  if (food.unit === unit) return food;
  const factor = food.density ? (unit === 'ml' ? food.density : 1 / food.density) : 1;
  const out = { ...food, unit };
  for (const n of NUTRIENTS) if (food[n] != null) out[n] = Math.round(food[n] * factor * 100) / 100;
  return out;
}

// data/foods.json -> foods, plus what people usually mean by a word (common).
// rema: data/rema.json, goods from Rema 1000, listed below everyday food.
// bogo: data/bogo.json, dishes from Bogø Sandwich, estimated from their ingredients.
export function makeCatalog({ foods: rows, common }, rema = [], bogo = []) {
  const foods = rows.map(([ref, name, kcal, protein, carb, fat, fiber, sugar, salt, density, drink]) => ({
    ref, name, kcal, protein, carb, fat, fiber, sugar, salt, density: density || null, unit: drink ? 'ml' : 'g',
    source: ref[0] === 'd' ? 'DTU' : 'Matvaretabellen', known: 0, also: [],
  }));
  const byRef = new Map(foods.map((f) => [f.ref, f]));
  const byWord = new Map();
  for (const [words, refs] of common) {
    refs.forEach((ref, i) => {
      const f = byRef.get(ref);
      f.known = Math.max(f.known, 3 - i * 0.3, 1);
      if (i < 3) f.also.push(...words);
    });
    for (const w of words) byWord.set(fold(w), refs);
  }
  for (const [ref, name, kcal, protein, carb, fat, fiber, sugar, salt, drink] of rema) {
    const f = { ref, name, kcal, protein, carb, fat, fiber, sugar, salt, density: null, unit: drink ? 'ml' : 'g', source: 'Rema 1000', known: 0, also: ['rema'] };
    foods.push(f); byRef.set(ref, f);
  }
  for (const [ref, name, kcal, protein, carb, fat, fiber, sugar, salt, portion] of bogo) {
    const f = { ref, name, kcal, protein, carb, fat, fiber, sugar, salt, portion, density: null, unit: 'g', source: 'Bogø Sandwich, regnet ud fra ingredienserne', known: 0, also: ['bogø', 'bogo'] };
    foods.push(f); byRef.set(ref, f);
  }
  return { foods, byRef, byWord };
}
export const emptyCatalog = () => ({ foods: [], byRef: new Map(), byWord: new Map() });

function wordScore(tokens, w) {
  let best = 0;
  for (const t of tokens) {
    if (t === w) return 4;
    if (t.startsWith(w)) best = Math.max(best, 3);
    else if (t.endsWith(w)) best = Math.max(best, 2.5); // letmælk for "mælk"
    else if (w.length >= 4 && t.includes(w)) best = Math.max(best, 1);
  }
  return best;
}
function textScore(name, also, words) {
  const tokens = wordsOf(name); const other = also.flatMap(wordsOf);
  let sum = 0;
  for (const w of words) {
    const s = Math.max(wordScore(tokens, w), wordScore(other, w) - 1);
    if (s <= 0) return 0;
    sum += s;
  }
  return sum / words.length + (wordScore(tokens.slice(0, 1), words[0]) > 1 ? 1.5 : 0) - name.length / 100;
}

// Most likely first: what this person has eaten before, then what people usually mean by the
// word, then the best text match with everyday food ahead of rare food.
export function searchFoods(catalog, query, { own = [], used = [], limit = 40 } = {}) {
  const words = wordsOf(query);
  if (!words.length) return [];
  const q = fold(query).trim().replace(/\s+/g, ' ');
  const meant = new Map(); // ref -> points
  const mean = (refs, top) => refs.forEach((ref, i) => meant.set(ref, Math.max(meant.get(ref) ?? 0, top - i * 0.5)));
  if (catalog.byWord.has(q)) mean(catalog.byWord.get(q), 40);
  else if (q.length > 1) for (const [w, refs] of catalog.byWord) if (w.startsWith(q)) mean(refs, 20 - Math.min(9, w.length - q.length) * 0.6);
  const usedByRef = new Map(used.filter((u) => u.ref).map((u) => [u.ref, u]));
  const hits = [];
  const add = (f, points) => {
    if (!points) return;
    const u = usedByRef.get(f.ref);
    const was = u && u.unit === f.unit && u.name === f.name;
    const as = !catalog.byWord.has(q) || wordsOf(f.name).some((t) => words.some((w) => t.includes(w))) ? null : q;
    hits.push([points + (was ? 60 + Math.min(u.count, 20) : 0), { ...f, as, ...(was ? { portion: u.portion, source: 'Brugt før' } : {}) }]);
  };
  for (const f of catalog.foods) {
    const t = meant.has(f.ref) ? 0 : textScore(f.name, f.also, words);
    add(f, meant.get(f.ref) ?? (t && t + f.known * 1.5));
  }
  for (const f of own) { const t = textScore(f.name, [], words); add(f, t && t + 45); }
  const listed = new Set(hits.map((h) => `${h[1].name}|${h[1].unit}`));
  for (const u of used) { const t = textScore(u.name, [], words); if (t && !listed.has(`${u.name}|${u.unit}`)) hits.push([60 + Math.min(u.count, 20) + t, u]); }
  return hits.sort((a, b) => b[0] - a[0]).slice(0, limit).map((h) => h[1]);
}

// Whether a shop product is measured in ml. The pack's own unit decides; else its category or name.
function isDrink(p, name) {
  const pack = [p.quantity, p.serving_size].filter(Boolean).join(' ');
  if (p.product_quantity_unit === 'ml' || p.serving_quantity_unit === 'ml' || /\d\s*(ml|cl|dl|l|liter|litre)\b/i.test(pack)) return true;
  if (p.product_quantity_unit === 'g' || /\d\s*(g|gr|kg)\b/i.test(pack)) return false;
  if ((p.categories_tags ?? []).includes('en:beverages')) return true;
  return /(juice|mælk|sodavand|cola|energidrik|saftevand|smoothie|iskaffe|\bøl|drik|\bvand)\b/i.test(name) && !/pulver|chokolade\b/i.test(name);
}
// Open Food Facts product -> food, or null when it has no name or no energy.
export function offToFood(p) {
  const n = p?.nutriments ?? {};
  const val = (k) => {
    const v = n[`${k}_100g`];
    return v === '' || v == null || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Math.round(Number(v) * 100) / 100;
  };
  const kj = val('energy-kj') ?? val('energy');
  const kcal = val('energy-kcal') ?? (kj == null ? null : Math.round(kj / 4.184));
  const title = String(p?.product_name_da || p?.product_name || '').trim();
  if (!title || kcal == null || kcal > 950) return null;
  const brands = (Array.isArray(p.brands) ? p.brands : String(p.brands ?? '').split(',')).map((b) => String(b).trim()).filter((b) => b && !b.includes(':'));
  const brand = brands[0] && !fold(title).includes(fold(brands[0])) ? ` (${brands[0]})` : '';
  const portion = Number(p.serving_quantity);
  return {
    ref: `off:${p.code}`, name: (title + brand).slice(0, 120), kcal, protein: val('proteins'), carb: val('carbohydrates'), fat: val('fat'),
    unit: isDrink(p, title) ? 'ml' : 'g', density: null,
    fiber: val('fiber'), sugar: val('sugars'), salt: val('salt'), source: 'Open Food Facts',
    portion: portion > 0 && portion <= 2000 ? portion : null,
  };
}

// Best first among shop products: all words in the name, then Danish barcodes (57), then most scanned.
export function sortShop(products, query) {
  const words = wordsOf(query);
  const rank = (p) => {
    const text = fold(`${p.product_name_da ?? ''} ${p.product_name ?? ''} ${[p.brands ?? []].flat().join(' ')}`);
    return (words.every((w) => text.includes(w)) ? 1e9 : 0) + (String(p.code).startsWith('57') ? 1e8 : 0) + Math.min(1e7, p.unique_scans_n ?? 0);
  };
  return products.map((p, i) => [rank(p), i, p]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((x) => x[2]);
}

// Foods used before, most used first, each with the amount from last time.
// Own things can be entered in pieces. The diary always stores grams or ml: pieces are only a way to type and read them.
export const pieceAmount = (count, piece) => Math.round(count * piece * 100) / 100;
// The number of pieces an amount is, if it comes out in whole or half pieces; otherwise null.
export function pieceCount(amount, piece) {
  if (!piece) return null;
  const halves = Math.round((amount / piece) * 2);
  return halves > 0 && Math.abs(pieceAmount(halves / 2, piece) - amount) < 0.011 ? halves / 2 : null;
}
export function frequentFoods(entries, limit = 30) {
  const seen = new Map();
  const newestFirst = [...entries].sort((a, b) => (b.day + b.time).localeCompare(a.day + a.time));
  for (const e of newestFirst) {
    const key = `${fold(e.name)}|${e.unit}|${e.kcal}`;
    const old = seen.get(key);
    if (old) old.count += 1;
    else seen.set(key, { ref: e.ref, name: e.name, unit: e.unit, ...Object.fromEntries(NUTRIENTS.map((n) => [n, e[n]])), portion: e.amount, source: 'Brugt før', count: 1 });
  }
  return [...seen.values()].sort((a, b) => b.count - a.count).slice(0, limit);
}

export const isBarcode = (q) => /^\d{8}$|^\d{12,14}$/.test(q.replace(/\s/g, ''));
// The barcode in the form it is saved in, or null when the check digit shows a misread or mistyped number.
export function barcode(q) {
  if (!isBarcode(q)) return null;
  const code = q.replace(/\s/g, '').replace(/^\d{12}$/, '0$&'); // American codes have 12 digits: same number with 0 in front
  const sum = [...code].reverse().reduce((n, d, i) => n + d * (i % 2 ? 3 : 1), 0);
  return sum % 10 ? null : code;
}
const FOUND_BY = { off: 'Open Food Facts', own: 'Egen vare', claude: 'Fundet af Claude, tjek pakken' };
// Row in food_barcodes -> food.
export function barcodeToFood(row) {
  return {
    ref: `bar:${row.code}`, name: row.name, unit: row.unit ?? 'g', density: null, portion: row.portion ?? null,
    ...Object.fromEntries(NUTRIENTS.map((n) => [n, row[n] ?? null])),
    source: FOUND_BY[row.source] ?? '', from: row.source, url: /^https?:\/\//.test(row.source_url ?? '') ? row.source_url : null,
  };
}

export function fmt(n, digits = 0) {
  return Number(n).toLocaleString('da-DK', { minimumFractionDigits: 0, maximumFractionDigits: digits });
}

// Semicolons and decimal commas, so Danish Excel opens it directly.
export function toCsv(entries, person) {
  const meal = Object.fromEntries(MEALS);
  const num = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
  const text = (v) => {
    const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; // never let a food name run as a formula
    return `"${s.replaceAll('"', '""')}"`;
  };
  const head = ['Person', 'Dato', 'Tidspunkt', 'Måltid', 'Mad', 'Mængde', 'Enhed', 'Kalorier (kcal)', 'Protein (g)', 'Kulhydrat (g)', 'Fedt (g)', 'Kostfibre (g)', 'Sukker (g)', 'Salt (g)', 'Tastet ind', 'Sidst rettet'];
  const stamp = (iso) => (iso ? `${dateKey(new Date(iso))} ${timeKey(new Date(iso))}` : '');
  const rows = [...entries].sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time)).map((e) => [
    text(person), e.day, e.time.slice(0, 5), text(meal[e.meal] ?? e.meal), text(e.name), num(e.amount), e.unit,
    ...NUTRIENTS.map((n) => (e[n] == null ? '' : num(amountOf(e, n)))), stamp(e.created_at), stamp(e.edited_at),
  ].join(';'));
  return `\uFEFF${[head.join(';'), ...rows].join('\r\n')}\r\n`;
}

// Axis for the weight chart: close around the values, whole steps, never narrower than 2 kg,
// so a normal day-to-day wobble does not look like a cliff.
export function weightScale(values) {
  let lo = Math.min(...values); let hi = Math.max(...values);
  if (hi - lo < 2) { const mid = (lo + hi) / 2; lo = mid - 1; hi = mid + 1; }
  const step = [0.5, 1, 2, 5, 10, 20, 50, 100].find((s) => Math.ceil(hi / s) - Math.floor(lo / s) <= 5) ?? 100;
  const ticks = [];
  for (let i = Math.floor(lo / step); i <= Math.ceil(hi / step); i += 1) ticks.push(i * step);
  return { lo: ticks[0], hi: ticks.at(-1), ticks };
}
// Last weighing against the first one in the period, in whole 0.1 kg. Null with fewer than two.
export function weightChange(weights) {
  if (weights.length < 2) return null;
  return { since: weights[0].day, kg: Math.round((weights.at(-1).weight_kg - weights[0].weight_kg) * 10) / 10 };
}
export function nameToEmail(name, domain) {
  const local = String(name).normalize('NFC').trim().toLowerCase()
    .replaceAll('æ', 'ae').replaceAll('ø', 'oe').replaceAll('å', 'aa').replace(/[^a-z0-9]/g, '');
  if (!local) throw new Error('Skriv dit navn');
  return `${local}@${domain}`;
}
