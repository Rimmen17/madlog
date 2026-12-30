// Demo (?demo in the address): made-up data on this device only. Logins Christian or Nicolai, password demo123.
import { addDays, dateKey } from './logic.js?v=5d1dc080bd';
const KEY = 'madlog-demo3';
const people = [{ id: 'c', name: 'Christian' }, { id: 'n', name: 'Nicolai' }];
let me = null; let db;
const uid = () => crypto.randomUUID();
const save = () => localStorage.setItem(KEY, JSON.stringify(db));
const between = (rows, owner, from, to) => rows.filter((r) => r.owner === owner && r.day >= from && r.day <= to);

function seed() {
  const E = [];
  const add = (owner, back, time, meal, name, amount, kcal, protein, carb, fat, fiber, unit = 'g') => E.push({ id: uid(), owner, day: addDays(dateKey(), -back), time, meal, name, amount, unit, kcal, protein, carb, fat, fiber, sugar: null, salt: null, ref: 'demo', created_at: new Date().toISOString(), edited_at: null });
  for (let b = 0; b < 9; b += 1) {
    if (b === 4) continue;
    add('c', b, '07:40', 'morgenmad', 'Havregryn (demo)', 60 + b * 5, 370, 13, 58, 7, 10);
    add('c', b, '12:10', 'frokost', 'Rugbrød (demo)', 110, 210, 6, 39, 2, 8);
    add('c', b, '12:15', 'frokost', 'Æblejuice (demo)', 250, 48, 0.1, 11, 0.1, 0.2, 'ml');
    if (b) add('c', b, '18:30', 'aftensmad', 'Kylling (demo)', 200 + b * 20, 150, 28, 0, 4, 0);
  }
  add('n', 0, '08:15', 'morgenmad', 'Skyr (demo)', 250, 62, 11, 4, 0.2, 0);
  return { entries: E, days: [[200, 104.5], [120, 103], [60, 102.2], [25, 101.4], [18, 101.8], [11, 100.6], [5, 100.9], [3, 100]].map(([back, kg]) => ({ owner: 'c', day: addDays(dateKey(), -back), water_ml: back === 3 ? 1500 : 0, weight_kg: kg, note: '' })), goals: { c: { kcal: 2400, protein: 160, carb: 250, fat: 80, water_ml: 2500 } }, items: [] };
}
export async function init() {
  db = JSON.parse(localStorage.getItem(KEY) || 'null') ?? seed();
  save();
}
const session = () => { me = people.find((p) => p.id === localStorage.getItem(`${KEY}-me`)) ?? null; return me && { me, people }; };
export const getSession = async () => session();
export async function signIn(name, password) {
  const p = people.find((x) => x.name.toLowerCase() === name.trim().toLowerCase());
  if (!p || password !== 'demo123') throw new Error('Forkert navn eller adgangskode');
  localStorage.setItem(`${KEY}-me`, p.id);
  return session();
}
export async function signOut() { localStorage.removeItem(`${KEY}-me`); }
export const entries = async (o, f, t) => between(db.entries, o, f, t).sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time));
export async function saveEntry(e) {
  const old = db.entries.find((x) => x.id === e.id);
  if (old) { if (old.owner !== me.id) throw new Error('Ikke din'); Object.assign(old, e, { edited_at: new Date().toISOString() }); }
  else return (await addEntries([e]))[0];
  save();
  return e.id;
}
export async function addEntries(list) {
  const added = list.map((e) => ({ ...e, id: uid(), owner: me.id, created_at: new Date().toISOString(), edited_at: null }));
  db.entries.push(...added);
  save();
  return added.map((e) => e.id);
}
export async function deleteEntries(ids) { db.entries = db.entries.filter((e) => !ids.includes(e.id) || e.owner !== me.id); save(); }
export const days = async (o, f, t) => between(db.days, o, f, t).sort((a, b) => a.day.localeCompare(b.day));
export async function saveDay(day, fields) {
  let d = db.days.find((x) => x.owner === me.id && x.day === day);
  if (!d) db.days.push(d = { owner: me.id, day, water_ml: 0, weight_kg: null, note: '' });
  Object.assign(d, fields); save();
}
export const goals = async (o) => db.goals[o] ?? {};
export async function saveGoals(f) { db.goals[me.id] = f; save(); }
export const items = async () => db.items;
export async function saveItem(f) { db.items.push({ ...f, id: uid(), owner: me.id }); save(); }
export async function deleteItem(id) { db.items = db.items.filter((i) => i.id !== id || i.owner !== me.id); save(); }
// Barcodes. Claude is played by a fixed answer: 5700000000011 is found, with 5700000000035 the PC is off, everything else is not found.
export const barcodes = async () => db.bars ?? [];
export const barcodeRow = async (code) => (db.bars ?? []).find((b) => b.code === code) ?? null;
export async function saveBarcode(row) { db.bars = [...(db.bars ?? []), row]; save(); }
export async function deleteBarcode(code) { db.bars = (db.bars ?? []).filter((b) => b.code !== code); save(); }
export async function askClaude(code) {
  if (code === '5700000000035') return { status: 'waiting', pc_on: false };
  return { status: 'waiting', pc_on: true };
}
export async function askStatus(code) {
  if (code !== '5700000000011') return { status: 'not_found', pc_on: true };
  const row = { code, name: 'Müslibar (demo)', kcal: 410, protein: 8, carb: 60, fat: 14, fiber: 6, sugar: 20, salt: 0.3, unit: 'g', portion: 40, source: 'claude', source_url: 'https://example.com/muslibar' };
  await saveBarcode(row);
  return { status: 'found', pc_on: true };
}
