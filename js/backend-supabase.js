import { nameToEmail } from './logic.js?v=5d1dc080bd';
let sb; let me = null; let config;
const COLS = 'id, owner, day, time, meal, name, amount, unit, kcal, protein, carb, fat, fiber, sugar, salt, ref, created_at, edited_at';

export async function init(c) {
  config = c;
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm');
  // Own storage key: the sister sites live on the same address and project.
  sb = createClient(c.supabaseUrl, c.supabaseAnonKey, { auth: { storageKey: 'madlog-auth' } });
}
function check({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}
async function load(user) {
  const people = check(await sb.rpc('food_people'));
  const mine = people.find((p) => p.id === user.id);
  if (!mine) { await sb.auth.signOut({ scope: 'local' }); return null; }
  me = mine;
  return { me, people };
}
export async function getSession() {
  const { data } = await sb.auth.getSession();
  return data.session ? load(data.session.user) : null;
}
export async function signIn(name, password) {
  const { data, error } = await sb.auth.signInWithPassword({ email: nameToEmail(name, config.loginDomain), password });
  if (error) throw new Error(error.status === 400 ? 'Forkert navn eller adgangskode' : 'Kunne ikke logge ind. Tjek forbindelsen og prøv igen.');
  const session = await load(data.user);
  if (!session) throw new Error('Den konto har ikke adgang til Madlog');
  return session;
}
export async function signOut() { me = null; await sb.auth.signOut({ scope: 'local' }); }

export async function entries(owner, from, to) {
  const out = [];
  for (let at = 0; ; at += 1000) { // the server answers at most 1,000 rows at a time
    const rows = check(await sb.from('food_entries').select(COLS).eq('owner', owner).gte('day', from).lte('day', to).order('day').order('time').order('id').range(at, at + 999));
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}
// Both give back the ids, so a save can be undone.
export async function saveEntry({ id, owner, created_at, edited_at, ...fields }) {
  return check(id ? await sb.from('food_entries').update(fields).eq('id', id).select('id').single()
    : await sb.from('food_entries').insert(fields).select('id').single()).id;
}
export async function addEntries(list) { return check(await sb.from('food_entries').insert(list).select('id')).map((e) => e.id); }
export async function deleteEntries(ids) { check(await sb.from('food_entries').delete().in('id', ids)); }
export async function days(owner, from, to) {
  return check(await sb.from('food_days').select('day, water_ml, weight_kg, note').eq('owner', owner).gte('day', from).lte('day', to).order('day'));
}
export async function saveDay(day, fields) { check(await sb.from('food_days').upsert({ owner: me.id, day, ...fields })); }
export async function goals(owner) {
  return check(await sb.from('food_goals').select('kcal, protein, carb, fat, water_ml').eq('owner', owner).maybeSingle()) ?? {};
}
export async function saveGoals(fields) { check(await sb.from('food_goals').upsert({ owner: me.id, ...fields })); }
export async function items() {
  return check(await sb.from('food_items').select('id, owner, name, kcal, protein, carb, fat, fiber, sugar, salt, unit, portion').order('name'));
}
export async function saveItem(fields) { check(await sb.from('food_items').insert(fields)); }
const BAR = 'code, name, kcal, protein, carb, fat, fiber, sugar, salt, unit, portion, source, source_url';
export async function barcodes() { return check(await sb.from('food_barcodes').select(BAR).order('created_at', { ascending: false }).limit(1000)); }
export async function barcodeRow(code) { return check(await sb.from('food_barcodes').select(BAR).eq('code', code).maybeSingle()); }
export async function saveBarcode(row) { check(await sb.from('food_barcodes').insert(row)); }
export async function deleteBarcode(code) { check(await sb.from('food_barcodes').delete().eq('code', code)); }
// Puts the barcode in line for Claude on Christian's PC (worker/). Both give { status, pc_on }.
export async function askClaude(code) { return check(await sb.rpc('food_ask', { p_code: code })); }
export async function askStatus(code) { return check(await sb.rpc('food_ask_status', { p_code: code })); }
export async function deleteItem(id) { check(await sb.from('food_items').delete().eq('id', id)); }
