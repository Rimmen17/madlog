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

// Nutrients of an entry: values are stored per 100 g together with the grams eaten.
export function amountOf(entry, nutrient) {
  return ((entry[nutrient] ?? 0) * entry.grams) / 100;
}
export function totals(entries) {
  const sum = Object.fromEntries(NUTRIENTS.map((n) => [n, 0]));
  sum.grams = 0;
  for (const e of entries) {
    sum.grams += e.grams;
    for (const n of NUTRIENTS) sum[n] += amountOf(e, n);
  }
  return sum;
}

const fold = (s) => s.toLowerCase().normalize('NFC');
// Every word must be found. Names that begin with the query come first, then word starts, then short names.
export function searchFoods(foods, query, limit = 40) {
  const words = fold(query).split(/[\s,]+/).filter(Boolean);
  if (!words.length) return [];
  const hits = [];
  for (const f of foods) {
    const name = fold(f.name);
    if (!words.every((w) => name.includes(w))) continue;
    const parts = name.split(/[\s,()/-]+/);
    let score = name.length / 100;
    if (parts[0] === words[0]) score -= 4;
    else if (name.startsWith(words[0])) score -= 2;
    for (const w of words) if (parts.some((p) => p.startsWith(w))) score -= 1;
    hits.push([score, f]);
  }
  return hits.sort((a, b) => a[0] - b[0]).slice(0, limit).map((h) => h[1]);
}

export function rowToFood([id, name, kcal, protein, carb, fat, fiber, sugar, salt]) {
  return { ref: `frida:${id}`, name, kcal, protein, carb, fat, fiber, sugar, salt, source: 'DTU' };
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
    fiber: val('fiber'), sugar: val('sugars'), salt: val('salt'), source: 'Open Food Facts',
    portion: portion > 0 && portion <= 2000 ? portion : null,
  };
}

// Foods used before, most used first, each with the grams from last time.
export function frequentFoods(entries, limit = 30) {
  const seen = new Map();
  const newestFirst = [...entries].sort((a, b) => (b.day + b.time).localeCompare(a.day + a.time));
  for (const e of newestFirst) {
    const key = `${fold(e.name)}|${e.kcal}`;
    const old = seen.get(key);
    if (old) old.count += 1;
    else seen.set(key, { ref: e.ref, name: e.name, ...Object.fromEntries(NUTRIENTS.map((n) => [n, e[n]])), portion: e.grams, source: 'Brugt før', count: 1 });
  }
  return [...seen.values()].sort((a, b) => b.count - a.count).slice(0, limit);
}

export const isBarcode = (q) => /^\d{8}$|^\d{12,14}$/.test(q.replace(/\s/g, ''));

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
  const head = ['Person', 'Dato', 'Tidspunkt', 'Måltid', 'Mad', 'Gram', 'Kalorier (kcal)', 'Protein (g)', 'Kulhydrat (g)', 'Fedt (g)', 'Kostfibre (g)', 'Sukker (g)', 'Salt (g)', 'Tastet ind', 'Sidst rettet'];
  const stamp = (iso) => (iso ? `${dateKey(new Date(iso))} ${timeKey(new Date(iso))}` : '');
  const rows = [...entries].sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time)).map((e) => [
    text(person), e.day, e.time.slice(0, 5), text(meal[e.meal] ?? e.meal), text(e.name), num(e.grams),
    ...NUTRIENTS.map((n) => (e[n] == null ? '' : num(amountOf(e, n)))), stamp(e.created_at), stamp(e.edited_at),
  ].join(';'));
  return `\uFEFF${[head.join(';'), ...rows].join('\r\n')}\r\n`;
}

export function nameToEmail(name, domain) {
  const local = String(name).normalize('NFC').trim().toLowerCase()
    .replaceAll('æ', 'ae').replaceAll('ø', 'oe').replaceAll('å', 'aa').replace(/[^a-z0-9]/g, '');
  if (!local) throw new Error('Skriv dit navn');
  return `${local}@${domain}`;
}
