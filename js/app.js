import { config } from './config.js?v=5d1dc080bd';
import { watchForUpdates } from './update.js?v=5d1dc080bd';
import { NUTRIENTS, MEALS, dateKey, timeKey, addDays, dayRange, parseNum, mealForTime, amountOf, totals, makeCatalog, emptyCatalog, searchFoods, sortShop, toUnit, offToFood, frequentFoods, isBarcode, barcode, barcodeToFood, fmt, toCsv, weightScale, weightChange, pieceAmount, pieceCount } from './logic.js?v=5d1dc080bd';

const demo = new URLSearchParams(location.search).has('demo');
const db = await import(demo ? './backend-demo.js?v=5d1dc080bd' : './backend-supabase.js?v=5d1dc080bd');
const app = document.getElementById('app');
const sheet = document.getElementById('sheet');
const S = { me: null, people: [], who: null, day: dateKey(), view: 'dag', span: 7, today: dateKey() };
let catalog = emptyCatalog(); let own = []; let bars = []; let history = []; let drawNo = 0; let stopScan = null;

// Text always goes in as text, never as HTML: product names come from outside.
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className = v;
    else if (k === 'style') n.style.cssText = v;
    else if (k in n && typeof v !== 'string') n[k] = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat().filter((x) => x != null && x !== false));
  return n;
}
function svg(tag, props = {}, ...kids) {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(props)) k.startsWith('on') ? n.addEventListener(k.slice(2), v) : n.setAttribute(k, v);
  n.append(...kids);
  return n;
}
let toastTimer;
function toast(text, action = null, ms = 4000) {
  const t = document.getElementById('toast');
  (sheet.open ? sheet : document.body).append(t); // an open dialog covers everything outside it
  t.replaceChildren(text, ...(action ? [action] : []));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.textContent = ''; }, ms);
}
// Says what was saved, with a button that takes exactly those lines out again.
function savedToast(text, ids) {
  const undo = el('button', { type: 'button', onclick: () => busy(undo, async () => {
    await db.deleteEntries(ids);
    history = []; toast('Fortrudt'); await draw();
  }, 'Ikke fortrudt. Slet linjen med krydset i stedet.') }, 'Fortryd');
  toast(text, undo, 8000);
}
// Runs a save with the button locked, so a double tap cannot save twice. Failure keeps the form as it is.
async function busy(button, work, failed = 'Ikke gemt. Tjek forbindelsen og prøv igen.') {
  if (button.disabled) return;
  button.disabled = true;
  try { await work(); } catch (e) { console.error(e); toast(failed); } finally { button.disabled = false; }
}
const amounts = (t) => [t.g || !t.ml ? `${fmt(t.g)}\u00a0g` : '', t.ml ? `${fmt(t.ml)}\u00a0ml` : ''].filter(Boolean).join(' og ');
// What one piece of an own thing weighs, if it has been filled in.
const pieceOf = (ref) => (ref ? own.find((f) => `own:${f.id}` === ref)?.portion ?? null : null);
const mine = () => S.who === S.me.id;
const nameOf = (id) => S.people.find((p) => p.id === id)?.name ?? '';
const longDay = (k) => new Date(`${k}T12:00`).toLocaleDateString('da-DK', { weekday: 'long', day: 'numeric', month: 'long' });
const dayLabel = (k) => (k === dateKey() ? 'I dag' : k === addDays(dateKey(), -1) ? 'I går' : longDay(k));
const clean = (e) => ({ day: e.day, time: e.time.slice(0, 5), meal: e.meal, name: e.name, amount: e.amount, unit: e.unit, ref: e.ref ?? null, ...Object.fromEntries(NUTRIENTS.map((n) => [n, e[n] ?? null])) });

// ---------- login ----------
function showLogin() {
  sheet.close();
  const err = el('p', { class: 'error', role: 'alert' });
  const name = el('input', { autocomplete: 'username', autocapitalize: 'words', required: true });
  const pass = el('input', { type: 'password', autocomplete: 'current-password', required: true });
  const go = el('button', { class: 'primary', type: 'submit' }, 'Log ind');
  app.replaceChildren(el('form', { class: 'login', onsubmit: async (ev) => {
    ev.preventDefault();
    if (go.disabled) return;
    go.disabled = true; err.textContent = '';
    try { await enter(await db.signIn(name.value, pass.value)); } catch (e) { err.textContent = e.message; } finally { go.disabled = false; }
  } },
  el('img', { src: 'icons/icon-192.png', alt: '' }), el('h1', {}, 'Madlog'),
  el('p', { class: 'muted' }, demo ? 'Demo: Christian eller Nicolai, kode demo123.' : 'Log ind med samme navn og kode som på The Rimmens.'),
  el('label', {}, 'Navn', name), el('label', {}, 'Adgangskode', pass), err, go));
}
async function enter(session) {
  S.me = session.me; S.people = session.people;
  S.who = S.me.id;
  await db.items().then((r) => { own = r; }).catch(console.error); // the diary needs them to show pieces
  db.barcodes().then((r) => { bars = r; }).catch(console.error);
  await draw();
}

// ---------- shell ----------
async function draw() {
  const no = ++drawNo;
  try {
    const view = await { dag: dayView, overblik: rangeView, maal: goalsView }[S.view]();
    if (no !== drawNo) return; // a newer draw has started
    app.replaceChildren(header(), view, tabs());
  } catch (e) {
    if (no !== drawNo) return;
    console.error(e);
    app.replaceChildren(header(), el('div', { class: 'card' }, el('p', {}, 'Kunne ikke hente dagbogen. Tjek forbindelsen.'), el('button', { onclick: draw }, 'Prøv igen')), tabs());
  }
}
const go = (view) => { S.view = view; draw(); scrollTo(0, 0); };
function header() {
  return el('header', { class: 'row between' }, el('h1', {}, 'Madlog'),
    el('div', { class: 'seg', role: 'group', 'aria-label': 'Hvis dagbog' }, S.people.map((p) => el('button', { 'aria-pressed': String(p.id === S.who), onclick: () => { S.who = p.id; draw(); } }, p.name))));
}
function tabs() {
  const tab = (id, label) => el('button', { 'aria-current': S.view === id ? 'page' : null, onclick: () => go(id) }, label);
  return el('nav', { class: 'tabs', 'aria-label': 'Sider' }, tab('dag', 'Dag'), tab('overblik', 'Overblik'),
    el('button', { class: 'primary', onclick: () => { S.who = S.me.id; if (S.view !== 'dag') { S.view = 'dag'; S.day = dateKey(); } draw(); openAdd(); } }, 'Tilføj mad'), tab('maal', 'Mål'));
}
const bar = (value, goal, color) => el('div', { class: 'bar' }, el('i', { style: `width:${goal ? Math.min(100, (value / goal) * 100) : 0}%;--c:${color}` }));

// ---------- day ----------
async function dayView() {
  const [list, days, goal] = await Promise.all([db.entries(S.who, S.day, S.day), db.days(S.who, S.day, S.day), db.goals(S.who)]);
  const sum = totals(list);
  const day = days[0] ?? { water_ml: 0, weight_kg: null, note: '' };
  const left = goal.kcal ? goal.kcal - sum.kcal : null;
  const picker = el('input', { type: 'date', value: S.day, 'aria-label': 'Vælg dag', onchange: () => { if (picker.value) { S.day = picker.value; draw(); } } });
  const move = (n) => () => { S.day = addDays(S.day, n); draw(); };
  const macro = (label, key, color) => el('div', {}, el('span', {}, label), el('b', {}, `${fmt(sum[key])}${goal[key] ? ` / ${fmt(goal[key])}` : ''} g`), goal[key] ? bar(sum[key], goal[key], `var(--${color})`) : null);
  return el('div', { style: 'display:grid;gap:16px' },
    el('div', { class: 'daynav' }, el('button', { 'aria-label': 'Dagen før', onclick: move(-1) }, '‹'),
      el('div', { class: 'date' }, el('h2', {}, dayLabel(S.day)), S.day >= addDays(dateKey(), -1) && S.day <= dateKey() ? el('span', { class: 'muted' }, longDay(S.day)) : null, picker),
      el('button', { 'aria-label': 'Dagen efter', onclick: move(1) }, '›')),
    el('section', { class: 'readout', 'aria-label': 'Dagens tal' },
      el('div', { class: 'row between' }, el('div', { class: 'big' }, fmt(sum.kcal), el('small', {}, 'kcal')),
        left == null ? el('div', { class: 'side' }, mine() ? 'Intet mål sat' : '') : el('div', { class: `side ${left < 0 ? 'over' : ''}` }, el('b', {}, fmt(Math.abs(left))), left < 0 ? 'over målet' : `tilbage af ${fmt(goal.kcal)}`)),
      goal.kcal ? bar(sum.kcal, goal.kcal, left < 0 ? '#FF9C8F' : 'currentColor') : null,
      el('div', { class: 'macros' }, macro('Protein', 'protein', 'protein'), macro('Kulhydrat', 'carb', 'carb'), macro('Fedt', 'fat', 'fat')),
      el('p', { style: 'color:var(--readout-dim);font-size:.88rem' }, `${amounts(sum)} i alt, ${fmt(sum.fiber)} g kostfibre, ${fmt(sum.sugar)} g sukker, ${fmt(sum.salt, 1)} g salt`)),
    MEALS.map(([id, label]) => mealCard(id, label, list.filter((e) => e.meal === id))),
    extras(day, goal));
}
function mealCard(id, label, list) {
  if (!mine() && !list.length) return null;
  const copy = el('button', { class: 'plain', onclick: () => busy(copy, async () => {
    const from = addDays(S.day, -1);
    const old = (await db.entries(S.me.id, from, from)).filter((e) => e.meal === id);
    if (!old.length) return toast(`Ingen ${label.toLowerCase()} dagen før`);
    const ids = await db.addEntries(old.map((e) => ({ ...clean(e), day: S.day })));
    savedToast(`${old.length} kopieret. Ret mængden, hvis den er anderledes.`, ids);
    history = []; await draw();
  }) }, 'Kopiér dagen før');
  return el('section', { class: 'card meal' },
    el('div', { class: 'row between' }, el('h2', {}, label), el('span', { class: 'muted num' }, list.length ? `${fmt(totals(list).kcal)} kcal` : '')),
    list.length ? el('ul', { class: 'lines' }, list.map((e) => {
      const count = pieceCount(e.amount, pieceOf(e.ref));
      const inside = [el('span', { class: 'g' }, count ? `${fmt(count, 1)} stk` : `${fmt(e.amount, 1)} ${e.unit}`), el('span', { class: 'what' }, e.name, el('small', {}, `kl. ${e.time.slice(0, 5)}${e.edited_at ? ', rettet' : ''}`)), el('span', { class: 'k' }, `${fmt(amountOf(e, 'kcal'))} kcal`)];
      return el('li', {}, mine() ? [el('button', { class: 'line', onclick: () => openWeigh(e, e) }, inside), crossButton(e)] : el('div', { class: 'line' }, inside));
    })) : null,
    mine() ? el('div', { class: 'row between' }, el('button', { class: 'plain', onclick: () => openAdd(id) }, 'Tilføj'), list.length ? null : copy) : null);
}
function extras(day, goal) {
  if (!mine()) {
    if (!day.water_ml && !day.weight_kg && !day.note) return null;
    return el('section', { class: 'card' }, day.water_ml ? el('p', {}, `Vand: ${fmt(day.water_ml / 1000, 2)} liter`) : null, day.weight_kg ? el('p', {}, `Vægt: ${fmt(day.weight_kg, 1)} kg`) : null, day.note ? el('p', {}, day.note) : null);
  }
  const at = S.day; // the day these fields belong to, also if the view moves on while saving
  const water = (ml) => (ev) => busy(ev.currentTarget, async () => { await db.saveDay(at, { water_ml: Math.min(20000, Math.max(0, day.water_ml + ml)) }); await draw(); });
  const weight = el('input', { inputmode: 'decimal', value: day.weight_kg == null ? '' : String(day.weight_kg).replace('.', ','), 'aria-label': 'Vægt i kg' });
  const note = el('textarea', { rows: 2, maxLength: 500, 'aria-label': 'Note til dagen' });
  note.value = day.note;
  const save = el('button', { onclick: () => {
    const kg = parseNum(weight.value);
    if (kg != null && !(kg >= 20 && kg <= 400)) return toast('Skriv vægten i kg, for eksempel 82,5');
    return busy(save, async () => { await db.saveDay(at, { weight_kg: kg, note: note.value.trim() }); toast('Gemt'); });
  } }, 'Gem vægt og note');
  return el('section', { class: 'card' },
    el('div', { class: 'row between' }, el('h2', {}, 'Vand'), el('span', { class: 'num' }, `${fmt(day.water_ml / 1000, 2)}${goal.water_ml ? ` af ${fmt(goal.water_ml / 1000, 2)}` : ''} liter`)),
    goal.water_ml ? bar(day.water_ml, goal.water_ml, 'var(--water)') : null,
    el('div', { class: 'row' }, el('button', { class: 'grow', onclick: water(250) }, '+ 2,5 dl'), el('button', { class: 'grow', onclick: water(500) }, '+ 5 dl'), el('button', { 'aria-label': 'Fjern 2,5 dl vand', disabled: !day.water_ml, onclick: water(-250) }, '− 2,5 dl')),
    el('label', {}, 'Vægt (kg)', weight), el('label', {}, 'Note til dagen', note), save);
}

// ---------- add: find food ----------
function openSheet(title, ...kids) {
  stopScan?.();
  document.body.append(document.getElementById('toast'));
  sheet.replaceChildren(el('div', { class: 'sheet' }, el('div', { class: 'row between' }, el('h2', { id: 'sheet-title' }, title), el('button', { onclick: () => sheet.close() }, 'Luk')), ...kids));
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
sheet.addEventListener('close', () => { stopScan?.(); document.body.append(document.getElementById('toast')); });

const OFF_FIELDS = 'code,product_name,product_name_da,brands,nutriments,quantity,product_quantity_unit,serving_quantity,serving_quantity_unit,serving_size,categories_tags,unique_scans_n';
async function offSearch(q) {
  const url = new URL('https://search.openfoodfacts.org/search');
  url.search = new URLSearchParams({ q, langs: 'da,en', page_size: '40', fields: OFF_FIELDS });
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`OFF ${res.status}`);
  const hits = (await res.json()).hits ?? [];
  return sortShop(hits, q).map(offToFood).filter(Boolean).slice(0, 25);
}
async function offBarcode(code) {
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}?fields=${OFF_FIELDS}`, { signal: AbortSignal.timeout(10000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`OFF ${res.status}`);
  const data = await res.json();
  return data.status === 1 ? offToFood({ ...data.product, code }) : null;
}
// Our own database first, then Open Food Facts, then Claude. What is found is saved for next time.
async function findBarcode(code, asking, waiting) {
  const known = bars.find((b) => b.code === code) ?? await db.barcodeRow(code).catch((e) => { console.error(e); return null; });
  if (known) return { food: barcodeToFood(known) };
  const keep = (row) => { bars = [row, ...bars.filter((b) => b.code !== code)]; return { food: barcodeToFood(row) }; };
  const off = await offBarcode(code).catch((e) => { console.error(e); return null; });
  if (off) {
    const row = { code, name: off.name, unit: off.unit, portion: off.portion, source: 'off', ...Object.fromEntries(NUTRIENTS.map((n) => [n, off[n]])) };
    db.saveBarcode(row).catch(console.error); // not being able to save it must not stop the diary
    return keep(row);
  }
  asking();
  try {
    let answer = await db.askClaude(code);
    const end = Date.now() + 200000;
    while (answer.status === 'waiting' || answer.status === 'working') {
      if (!answer.pc_on) return { why: 'Varen er ikke i databasen. PC\'en er slukket, så stregkoden er sat i kø til Claude. Prøv igen, når PC\'en har været tændt, eller opret varen selv.' };
      if (!waiting() || Date.now() > end) return { why: 'Claude leder stadig. Prøv igen om lidt, eller opret varen selv.' };
      await new Promise((r) => setTimeout(r, 3000));
      answer = await db.askStatus(code).catch((e) => { console.error(e); return answer; });
    }
    const row = answer.status === 'found' ? await db.barcodeRow(code) : null;
    if (row) return keep(row);
    return { why: {
      limit: 'Dagens 30 opslag hos Claude er brugt. Opret varen selv fra pakken.',
      not_allowed: 'Varen er ikke i databasen. Tryk på Opret vare, så huskes stregkoden for jer begge.',
      not_found: 'Claude fandt heller ingen sikker næringstabel. Tryk på Opret vare, så huskes stregkoden.',
    }[answer.status] ?? 'Claude svarer ikke lige nu. Tryk på Opret vare, så huskes stregkoden.' };
  } catch (e) { console.error(e); return { why: 'Claude svarer ikke lige nu. Prøv igen, eller opret varen selv fra pakken.' }; }
}
async function openAdd(meal) {
  db.barcodes().then((r) => { bars = r; }).catch(console.error); // Claude may have found something since
  const list = el('ul', { class: 'hits' });
  const status = el('p', { class: 'muted', role: 'status' });
  const input = el('input', { type: 'search', enterkeyhint: 'search', placeholder: 'Søg mad eller skriv stregkode', 'aria-label': 'Søg mad eller skriv stregkode', autocomplete: 'off' });
  const more = el('button', {}, 'Søg i butiksvarer');
  let searchNo = 0;
  const show = (items) => list.replaceChildren(...items.map((f) => el('li', {}, el('button', { class: 'hit', onclick: () => openWeigh(f, null, meal) },
    el('span', {}, f.name, el('small', {}, f.as ? `${f.source}, vist for "${f.as}"` : f.source)), el('span', { class: 'muted num' }, pieceOf(f.ref) ? `${fmt((f.kcal * pieceOf(f.ref)) / 100)} kcal/stk` : `${fmt(f.kcal)} kcal/100 ${f.unit}`)))));
  const ownFoods = () => own.map((f) => ({ ...f, ref: `own:${f.id}`, source: `Egen vare, ${nameOf(f.owner)}` }));
  const local = (q) => searchFoods(catalog, q, { own: [...ownFoods(), ...bars.filter((b) => b.source !== 'own').map(barcodeToFood)], used: frequentFoods(history, 500) });
  let auto;
  const type = () => {
    searchNo += 1;
    clearTimeout(auto);
    custom.setAttribute('aria-pressed', 'false');
    const q = input.value.trim();
    more.hidden = !q;
    more.textContent = isBarcode(q) ? 'Slå stregkoden op' : 'Søg i butiksvarer';
    if (!q) { const often = frequentFoods(history); show(often); status.textContent = often.length ? 'Det, du oftest spiser' : 'Søg efter det, du har spist.'; return; }
    const hits = local(q);
    show(hits);
    status.textContent = '';
    // Nothing on the lists: look among shop products without being asked, once the typing stops.
    if (!hits.length && !isBarcode(q)) { status.textContent = 'Ikke på listen.'; if (q.length > 2) auto = setTimeout(() => { if (sheet.open && input.isConnected) online(); }, 700); }
  };
  // Custom: only the things this person made. Fetched again each time, so new ones show without a restart.
  const showCustom = async () => {
    if (custom.getAttribute('aria-pressed') === 'true') return type();
    input.value = ''; type();
    const no = searchNo;
    custom.setAttribute('aria-pressed', 'true');
    const fill = () => {
      const made = ownFoods().filter((f) => f.owner === S.me.id).sort((a, b) => a.name.localeCompare(b.name, 'da'));
      show(made);
      status.textContent = made.length ? 'Dine selvoprettede' : 'Du har ikke lavet noget endnu. Tryk på Opret vare.';
    };
    fill();
    try { own = await db.items(); if (no === searchNo) fill(); } catch (e) { console.error(e); if (no === searchNo) status.textContent = 'Kunne ikke hente de nyeste. Tjek forbindelsen.'; }
  };
  const custom = el('button', { class: 'grow', 'aria-pressed': 'false', onclick: showCustom }, 'Custom');
  const online = async (code) => {
    const q = input.value.trim().replace(/\s+/g, ' ');
    const no = ++searchNo;
    clearTimeout(auto);
    status.textContent = 'Søger…';
    try {
      if (code || isBarcode(q)) {
        const c = barcode(code ?? q);
        if (!c) { status.textContent = 'Et af tallene i stregkoden er forkert. Tjek dem, eller scan igen.'; return; }
        const { food, why } = await findBarcode(c, () => { if (no === searchNo) status.textContent = 'Ikke i databasen. Claude leder på nettet, det tager typisk et minut…'; }, () => no === searchNo && sheet.open);
        if (no !== searchNo || !sheet.open || !input.isConnected) return;
        if (food) return openWeigh(food, null, meal);
        status.textContent = why;
      } else {
        const hits = await offSearch(q);
        if (no !== searchNo) return;
        show(hits);
        status.textContent = hits.length ? 'Fra Open Food Facts. Tallene er tastet af brugere, så sammenlign med pakken.' : 'Ingen butiksvarer fundet. Opret varen selv.';
      }
    } catch (e) { console.error(e); if (no === searchNo) status.textContent = 'Butiksvarer svarer ikke lige nu. Prøv igen, eller opret varen selv.'; }
  };
  input.addEventListener('input', type);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && input.value.trim()) { e.preventDefault(); online(); } });
  more.addEventListener('click', () => online());
  const camera = el('div', {});
  const scan = el('button', { class: 'grow', onclick: () => busy(scan, () => startScan(camera, (code) => { input.value = code; type(); online(code); })) }, 'Scan stregkode');
  openSheet('Tilføj mad', input, el('div', { class: 'row find' }, scan, el('button', { class: 'grow', onclick: () => openCreate(input.value.trim(), meal) }, 'Opret vare'), custom), camera, more, status, list,
    el('p', { class: 'muted' }, '© Fødevaredata (frida.fooddata.dk), version 5.5, november 2025, DTU Fødevareinstituttet. Matvaretabellen 2026, Mattilsynet (oversat). Drikke er omregnet til ml. Rema 1000: varelisten på shop.rema1000.dk, december 2026; pakken gælder. Bogø Sandwich: anslået ud fra ingredienserne på bogoesandwich.dk, ikke butikkens egne tal. Andre butiksvarer: Open Food Facts (ODbL).'));
  type();
  input.focus();
  if (!history.length) {
    try { history = await db.entries(S.me.id, addDays(dateKey(), -60), dateKey()); if (!input.value && custom.getAttribute('aria-pressed') !== 'true') type(); } catch (e) { console.error(e); }
  }
}
async function startScan(box, found) {
  stopScan?.();
  const video = el('video', { playsInline: true, muted: true, autoplay: true });
  const tip = el('p', { class: 'muted' }, 'Hold stregkoden foran kameraet, cirka 15 til 20 cm væk.');
  box.replaceChildren(video, tip);
  let done = false; let stream;
  const off = () => stream?.getTracks().forEach((t) => t.stop());
  const stop = () => { done = true; off(); box.replaceChildren(); stopScan = null; };
  stopScan = stop;
  try {
    const library = import('https://cdn.jsdelivr.net/npm/barcode-detector@3.2.6/pure/+esm');
    library.catch(() => {}); // reported below, once the camera has answered
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } });
    if (done) { off(); return; } // closed while the camera was starting
    video.srcObject = stream;
    await video.play();
    const { BarcodeDetector } = await library;
    const reader = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a'] });
    const hint = setTimeout(() => { tip.textContent = 'Ikke læst endnu. Prøv mere lys og lidt længere afstand, eller skriv tallene under stregkoden.'; }, 8000);
    // Runs on after the button is free again, until something is read or the camera is closed.
    (async () => {
      let failed = 0;
      while (!done && failed < 20) {
        try {
          const code = (await reader.detect(video)).map((r) => barcode(r.rawValue)).find(Boolean);
          if (code && !done) { stop(); found(code); }
          failed = 0;
        } catch (e) { failed += 1; if (failed === 20) { console.error(e); stop(); toast('Scanneren kunne ikke læse billedet. Skriv tallene under stregkoden i stedet.'); } }
        await new Promise((r) => setTimeout(r, 100));
      }
      clearTimeout(hint);
    })();
  } catch (e) {
    console.error(e); if (done) return;
    stop();
    toast(e?.name === 'NotAllowedError' ? 'Kameraet er ikke tilladt. Skriv tallene under stregkoden i stedet.' : 'Kameraet kunne ikke startes. Skriv tallene under stregkoden i stedet.');
  }
}

// ---------- add or edit: weigh ----------
function openWeigh(picked, entry, meal) {
  let food = { ...picked, density: picked.density ?? catalog.byRef.get(picked.ref)?.density ?? null };
  // Drinks and oils can be entered either way; shop products too, if the unit was guessed wrong.
  const canSwitch = food.density || /^(off|rema|bar):/.test(food.ref ?? '');
  const now = timeKey();
  const time = el('input', { type: 'time', required: true, value: entry ? entry.time.slice(0, 5) : now });
  const day = el('input', { type: 'date', required: true, value: entry ? entry.day : S.day });
  const mealSel = el('select', {}, MEALS.map(([id, label]) => el('option', { value: id }, label)));
  mealSel.value = entry?.meal ?? meal ?? mealForTime(now);
  const grams = el('input', { inputmode: 'decimal', autocomplete: 'off', placeholder: '0', 'aria-label': 'Mængde', value: '' });
  const comma = (n) => String(n).replace('.', ',');
  const piece = pieceOf(food.ref);
  let inPieces = Boolean(piece && (!entry || pieceCount(entry.amount, piece)));
  grams.value = inPieces ? comma(entry ? pieceCount(entry.amount, piece) : 1) : entry ? comma(entry.amount) : '';
  const typed = () => { const n = parseNum(grams.value); return inPieces && n ? pieceAmount(n, piece) : n; }; // in g or ml
  const facts = el('dl', { class: 'facts' });
  const show = () => {
    const g = typed();
    const fact = (label, n, unit) => el('div', {}, el('dt', {}, label), el('dd', {}, food[n] == null ? 'ukendt' : `${fmt(((food[n] ?? 0) * (g || 0)) / 100, n === 'kcal' ? 0 : 1)}${unit}`));
    facts.replaceChildren(fact('kcal', 'kcal', ''), fact('Protein', 'protein', ' g'), fact('Kulhydrat', 'carb', ' g'), fact('Fedt', 'fat', ' g'));
  };
  grams.addEventListener('input', show);
  const chips = el('div', { class: 'chips' }); const unitName = el('span', {}); const per = el('span', { class: 'muted', style: 'display:block' });
  const units = el('div', { class: 'chips', role: 'group', 'aria-label': 'Enhed' });
  const showUnit = () => {
    unitName.textContent = inPieces ? 'stk' : food.unit;
    per.textContent = `${piece ? `${fmt((food.kcal * piece) / 100)} kcal pr. styk (${fmt(piece, 1)} ${food.unit}), ` : ''}${fmt(food.kcal)} kcal pr. 100 ${food.unit}`;
    if (piece) {
      const pick = (label, on) => el('button', { type: 'button', 'aria-pressed': String(on === inPieces), onclick: () => {
        if (on === inPieces) return;
        const g = typed();
        inPieces = on;
        grams.value = !g ? '' : comma(on ? Math.round((g / piece) * 100) / 100 : g);
        showUnit(); show();
      } }, label);
      units.replaceChildren(pick('Styk', true), pick(food.unit === 'ml' ? 'Milliliter' : 'Gram', false));
    }
    if (inPieces) { chips.replaceChildren(...[0.5, 1, 2, 3].map((q) => el('button', { type: 'button', onclick: () => { grams.value = comma(q); show(); } }, `${comma(q)} stk`))); return; }
    const portion = food.unit === picked.unit ? food.portion : null;
    const quick = [...new Set([portion, ...(food.unit === 'ml' ? [200, 250, 330, 500] : [50, 100, 150, 200])].filter(Boolean))];
    chips.replaceChildren(...quick.map((q) => el('button', { type: 'button', onclick: () => { grams.value = String(q).replace('.', ','); show(); } }, q === portion ? `${fmt(q, 1)} ${food.unit} ${food.source === 'Brugt før' ? 'sidst' : 'portion'}` : `${q} ${food.unit}`)));
    if (piece) return;
    units.replaceChildren(...(canSwitch ? ['g', 'ml'].map((u) => el('button', { type: 'button', 'aria-pressed': String(u === food.unit), onclick: () => { food = toUnit(food, u); showUnit(); show(); } }, u === 'g' ? 'Vejet i gram' : 'Målt i ml')) : []));
    units.hidden = !canSwitch;
  };
  const save = el('button', { class: 'primary', type: 'submit' }, entry ? 'Gem ændring' : 'Gem i dagbogen');
  const form = el('form', { class: 'sheet', style: 'padding:0', novalidate: true, onsubmit: (ev) => {
    ev.preventDefault();
    const g = typed();
    if (!(g > 0 && g <= 10000)) { toast(inPieces ? 'Skriv, hvor mange styk det var' : food.unit === 'ml' ? 'Skriv, hvor mange ml det var' : 'Skriv, hvor mange gram det vejede'); grams.focus(); return; }
    if (!day.value || !time.value) { toast('Vælg dag og tidspunkt'); return; }
    busy(save, async () => {
      const row = clean({ ...food, amount: g, day: day.value, time: time.value, meal: mealSel.value });
      const id = await db.saveEntry(entry ? { id: entry.id, ...row } : row);
      history = []; S.day = day.value; sheet.close();
      const text = `${inPieces ? `${grams.value.trim().replace('.', ',')} stk` : `${fmt(g, 1)} ${food.unit}`} gemt`;
      if (entry) toast(text); else savedToast(text, [id]);
      await draw();
    });
  } },
  el('p', {}, el('b', { style: 'overflow-wrap:anywhere' }, food.name), per,
    food.from === 'claude' ? el('span', { class: 'muted', style: 'display:block' }, 'Fundet af Claude, tjek pakken. ', food.url ? el('a', { href: food.url, target: '_blank', rel: 'noopener noreferrer' }, 'Se kilden') : null) : null),
  el('div', { class: 'weigh' }, el('div', { class: 'in' }, grams, unitName), chips, units, facts),
  el('label', {}, 'Måltid', mealSel), el('div', { class: 'grid2' }, el('label', {}, 'Dag', day), el('label', {}, 'Tidspunkt', time)), save, entry ? removeButton(entry) : null,
  !entry && food.from ? twoTap('Forkert vare eller tal? Opret den selv', async () => {
    const code = food.ref.slice(4);
    await db.deleteBarcode(code); bars = bars.filter((b) => b.code !== code);
    openCreate(code, meal);
  }, { ask: 'Tryk igen for at glemme stregkoden', cls: 'plain' }) : null);
  showUnit(); show();
  openSheet(entry ? 'Ret' : piece ? 'Hvor meget var det?' : food.unit === 'ml' ? 'Hvor meget drak du?' : 'Hvor meget vejede det?', form);
  grams.focus();
  if (grams.value) grams.select();
}
// Two taps to delete.
function twoTap(label, work, { ask = 'Tryk igen for at slette', cls = 'danger', name = null } = {}) {
  let armed = false;
  const set = (on) => { armed = on; b.textContent = on ? ask : label; if (name) b.setAttribute('aria-label', on ? `${name}: tryk igen for at slette` : name); };
  const b = el('button', { type: 'button', class: cls, 'aria-label': name, onclick: () => {
    if (!armed) { set(true); setTimeout(() => set(false), 4000); return; }
    busy(b, work, 'Ikke slettet. Tjek forbindelsen og prøv igen.');
  } }, label);
  return b;
}
const removeEntry = (e) => async () => { await db.deleteEntries([e.id]); history = []; sheet.close(); toast('Slettet'); await draw(); };
const removeButton = (e) => twoTap('Slet', removeEntry(e));
const crossButton = (e) => twoTap('×', removeEntry(e), { ask: 'Slet?', cls: 'cross', name: `Slet ${e.name}` });

function openCreate(name, meal) {
  const code = barcode(name);
  const field = (label, required) => { const i = el('input', { inputmode: 'decimal', autocomplete: 'off' }); return { i, label: el('label', {}, label, i), required }; };
  const title = el('input', { value: isBarcode(name) ? '' : name, maxLength: 120 });
  const F = { kcal: field('Kalorier (kcal)', true), protein: field('Protein (g)'), carb: field('Kulhydrat (g)'), fat: field('Fedt (g)'), fiber: field('Kostfibre (g)'), sugar: field('Heraf sukker (g)'), salt: field('Salt (g)'), portion: field('1 styk vejer (g eller ml)') };
  const unit = el('select', {}, el('option', { value: 'g' }, 'Mad, pr. 100 g'), el('option', { value: 'ml' }, 'Drikke, pr. 100 ml'));
  const save = el('button', { class: 'primary', type: 'submit' }, 'Gem vare');
  openSheet('Opret vare', el('form', { class: 'sheet', style: 'padding:0', novalidate: true, onsubmit: (ev) => {
    ev.preventDefault();
    const out = { name: title.value.trim(), unit: unit.value };
    if (!out.name) return toast('Giv varen et navn');
    for (const [k, f] of Object.entries(F)) {
      out[k] = parseNum(f.i.value);
      const max = { kcal: 950, portion: 10000 }[k] ?? 100;
      if ((f.required && out[k] == null) || Number.isNaN(out[k]) || out[k] > max || (k === 'portion' && out[k] === 0)) { toast(`Tjek feltet ${f.label.firstChild.textContent}`); f.i.focus(); return undefined; }
    }
    return busy(save, async () => { await db.saveItem(out); own = await db.items();
      if (code) { // the barcode is remembered with it
        const row = { code, ...out, source: 'own' };
        await db.saveBarcode(row).then(() => { bars = [row, ...bars.filter((b) => b.code !== code)]; }).catch((e) => { console.error(e); toast('Varen er gemt, men stregkoden kunne ikke huskes.'); });
      }
      const made = own.find((f) => f.owner === S.me.id && f.name === out.name && f.kcal === out.kcal && (f.portion ?? null) === out.portion); openWeigh({ ...out, ref: made ? `own:${made.id}` : null, source: 'Egen vare' }, null, meal); });
  } }, el('p', { class: 'muted' }, 'Skriv tallene pr. 100 g eller 100 ml fra pakken. Kun navn og kalorier skal udfyldes. Skriv, hvad 1 styk vejer, hvis du vil kunne angive den i styk. Varen kan bruges af jer begge.'), code ? el('p', { class: 'muted' }, `Stregkoden ${code} gemmes sammen med varen.`) : null,
  el('label', {}, 'Navn', title), el('label', {}, 'Type', unit), el('div', { class: 'grid2' }, Object.values(F).map((f) => f.label)), save));
  title.focus();
}

// ---------- overview ----------
async function rangeView() {
  const to = dateKey(); const from = addDays(to, 1 - S.span);
  const [list, days, goal] = await Promise.all([db.entries(S.who, from, to), db.days(S.who, from, to), db.goals(S.who)]);
  const byDay = Map.groupBy ? Map.groupBy(list, (e) => e.day) : list.reduce((m, e) => m.set(e.day, [...(m.get(e.day) ?? []), e]), new Map());
  const rows = dayRange(from, to).map((k) => ({ day: k, n: byDay.get(k)?.length ?? 0, ...totals(byDay.get(k) ?? []) }));
  const used = rows.filter((r) => r.n);
  const avg = (k) => (used.length ? used.reduce((a, r) => a + r[k], 0) / used.length : 0);
  const weights = days.filter((d) => d.weight_kg);
  const name = nameOf(S.who);
  const file = () => {
    const a = el('a', { href: URL.createObjectURL(new Blob([toCsv(list, name)], { type: 'text/csv;charset=utf-8' })), download: `madlog-${name.toLowerCase()}-${from}-til-${to}.csv` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
  const paper = () => { document.getElementById('print').replaceChildren(report(name, from, to, byDay, days)); print(); };
  return el('div', { style: 'display:grid;gap:16px' },
    el('div', { class: 'seg', role: 'group', 'aria-label': 'Periode' }, [7, 30, 90, 365].map((n) => el('button', { 'aria-pressed': String(S.span === n), onclick: () => { S.span = n; draw(); } }, n === 365 ? '1 år' : `${n} dage`))),
    el('section', { class: 'card' }, el('h2', {}, 'Kalorier pr. dag'), used.length ? chart(rows, goal.kcal) : el('p', { class: 'muted' }, 'Intet tastet ind i perioden.'),
      el('div', { class: 'stats' }, el('div', {}, el('b', {}, fmt(avg('kcal'))), 'kcal i snit'), el('div', {}, el('b', {}, `${fmt(avg('protein'))} g`), 'protein i snit'), el('div', {}, el('b', {}, `${used.length} af ${S.span}`), 'dage tastet ind')),
      el('p', { class: 'muted' }, 'Snittet tæller kun dage, hvor der er tastet mad ind.')),
    weights.length ? el('section', { class: 'card' }, el('h2', {}, 'Vægt'), weightChart(weights, from, S.span), el('table', {}, el('tbody', {}, [...weights].reverse().slice(0, 12).map((d) => el('tr', {}, el('td', {}, longDay(d.day)), el('td', {}, `${fmt(d.weight_kg, 1)} kg`)))))) : el('section', { class: 'card' }, el('h2', {}, 'Vægt'), el('p', { class: 'muted' }, mine() ? 'Ingen vejning i perioden. Skriv din vægt under Dag, så kommer grafen her.' : 'Ingen vejning i perioden.')),
    used.length ? el('section', { class: 'card' }, el('h2', {}, 'Dag for dag'), el('table', {}, el('thead', {}, el('tr', {}, ['Dag', 'Mængde', 'kcal', 'Protein'].map((h) => el('th', {}, h)))),
      el('tbody', {}, [...used].reverse().map((r) => el('tr', {}, el('td', {}, el('button', { class: 'plain', style: 'padding-left:0;min-height:36px;white-space:nowrap', onclick: () => { S.day = r.day; go('dag'); } }, new Date(`${r.day}T12:00`).toLocaleDateString('da-DK', { weekday: 'short', day: 'numeric', month: 'short' }))), el('td', {}, amounts(r).replace(' og ', ' + ')), el('td', {}, fmt(r.kcal)), el('td', {}, `${fmt(r.protein)} g`)))))) : null,
    used.length ? el('section', { class: 'card' }, el('h2', {}, 'Dokumentation'), el('p', { class: 'muted' }, 'Alt i perioden med mængde i gram eller ml, tidspunkt, og hvornår det blev tastet ind eller rettet.'),
      el('div', { class: 'row' }, el('button', { class: 'grow', onclick: file }, 'Hent til Excel'), el('button', { class: 'grow', onclick: paper }, 'Print eller PDF'))) : null);
}
function chart(rows, goal) {
  const W = 340; const H = 180; const L = 36; const B = 22;
  const max = Math.max(goal ?? 0, ...rows.map((r) => r.kcal)) * 1.1 || 1;
  const step = (W - L) / rows.length;
  const y = (v) => (H - B) * (1 - v / max) + 4;
  const tick = max > 6000 ? 2000 : max > 1500 ? 1000 : 500;
  const g = svg('svg', { viewBox: `0 0 ${W} ${H + 4}`, class: 'chart', role: 'img', 'aria-label': `Kalorier pr. dag de sidste ${rows.length} dage. Tallene står i tabellen nedenfor.` });
  for (let v = 0; v < max; v += tick) g.append(svg('line', { x1: L, x2: W, y1: y(v), y2: y(v), stroke: 'var(--line)' }), svg('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, fmt(v)));
  const every = rows.length <= 7 ? 1 : Math.ceil(rows.length / 5);
  rows.forEach((r, i) => {
    const x = L + i * step; const w = Math.max(Math.min(2, step), step * 0.7);
    if (r.kcal) g.append(svg('rect', { x: x + (step - w) / 2, y: y(r.kcal), width: w, height: y(0) - y(r.kcal), rx: Math.min(4, w / 3), fill: goal && r.kcal > goal ? 'var(--over)' : 'var(--main)' }));
    if (i % every === 0) g.append(svg('text', { x: x + step / 2, y: H, 'text-anchor': 'middle' }, new Date(`${r.day}T12:00`).toLocaleDateString('da-DK', rows.length <= 7 ? { weekday: 'short' } : { day: 'numeric', month: 'numeric' })));
    g.append(svg('rect', { class: 'hit-area', x, y: 0, width: step, height: H, onclick: () => { S.day = r.day; go('dag'); } }, svg('title', {}, `${longDay(r.day)}: ${fmt(r.kcal)} kcal`)));
  });
  if (goal) g.append(svg('line', { x1: L, x2: W, y1: y(goal), y2: y(goal), stroke: 'var(--fg)', 'stroke-dasharray': '5 4', 'pointer-events': 'none' }), svg('text', { x: W, y: y(goal) - 5, 'text-anchor': 'end' }, `mål ${fmt(goal)}`));
  return g;
}
// One point per weighing, placed by date; the line runs straight between weighings, so no values are invented.
function weightChart(weights, from, span) {
  const W = 340; const H = 180; const L = 40; const R = 8; const B = 22; const T = 8;
  const { lo, hi, ticks } = weightScale(weights.map((d) => d.weight_kg));
  const step = (W - L - R) / span;
  const range = dayRange(from, addDays(from, span - 1)); const at = new Map(range.map((k, i) => [k, i]));
  const x = (i) => L + (i + 0.5) * step;
  const y = (v) => T + (H - B - T) * (1 - (v - lo) / (hi - lo));
  const pts = weights.map((d) => ({ d, x: x(at.get(d.day)), y: y(d.weight_kg) }));
  const date = (k) => new Date(`${k}T12:00`).toLocaleDateString('da-DK', { day: 'numeric', month: 'long', ...(k.slice(0, 4) === dateKey().slice(0, 4) ? {} : { year: 'numeric' }) });
  const change = weightChange(weights);
  const last = weights.at(-1);
  const text = !change ? `${fmt(last.weight_kg, 1)} kg den ${date(last.day)}. Vej dig igen for at se en udvikling.`
    : change.kg === 0 ? `Samme vægt som ${date(change.since)}` : `${fmt(Math.abs(change.kg), 1)} kg ${change.kg < 0 ? 'mindre' : 'mere'} end ${date(change.since)}`;
  const picked = el('p', { class: 'muted', role: 'status' }, 'Tryk på et punkt for at se dato og vægt.');
  const ring = svg('circle', { r: 7, fill: 'none', stroke: 'var(--fg)', 'stroke-width': 2, visibility: 'hidden' });
  const g = svg('svg', { viewBox: `0 0 ${W} ${H + 4}`, class: 'chart', role: 'img', 'aria-label': `Vægt. ${text}. De seneste vejninger står i listen nedenfor.`, style: 'cursor:pointer', onclick: (ev) => {
    const box = g.getBoundingClientRect(); const px = ((ev.clientX - box.left) / box.width) * W;
    const p = pts.reduce((a, b) => (Math.abs(b.x - px) < Math.abs(a.x - px) ? b : a));
    ring.setAttribute('cx', p.x); ring.setAttribute('cy', p.y); ring.setAttribute('visibility', 'visible');
    picked.textContent = `${longDay(p.d.day)}: ${fmt(p.d.weight_kg, 1)} kg`;
  } });
  for (const v of ticks) g.append(svg('line', { x1: L, x2: W, y1: y(v), y2: y(v), stroke: 'var(--line)' }), svg('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, fmt(v, 1)));
  const every = span <= 7 ? 1 : Math.ceil(span / 5);
  range.forEach((k, i) => { if (i % every === 0) g.append(svg('text', { x: Math.max(x(i), L + 8), y: H, 'text-anchor': 'middle' }, new Date(`${k}T12:00`).toLocaleDateString('da-DK', span <= 7 ? { weekday: 'short' } : { day: 'numeric', month: 'numeric' }))); });
  if (pts.length > 1) g.append(svg('polyline', { points: pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '), fill: 'none', stroke: 'var(--main)', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  for (const p of pts) g.append(svg('circle', { class: 'weigh-point', cx: p.x, cy: p.y, r: pts.length > 60 ? 2 : 4, fill: 'var(--main)' }));
  g.append(ring);
  return el('div', { style: 'display:grid;gap:8px' }, g, el('p', { style: 'font-weight:600' }, text), picked);
}
function report(name, from, to, byDay, days) {
  const meal = Object.fromEntries(MEALS);
  return el('div', {}, el('h1', {}, `Maddagbog, ${name}`), el('p', {}, `${longDay(from)} til ${longDay(to)} ${to.slice(0, 4)}. Udskrevet ${longDay(dateKey())} kl. ${timeKey()}.`),
    [...byDay].map(([k, list]) => {
      const t = totals(list); const d = days.find((x) => x.day === k);
      const cells = (much, a) => [much, fmt(a('kcal')), fmt(a('protein'), 1), fmt(a('carb'), 1), fmt(a('fat'), 1)].map((v) => el('td', {}, v));
      return el('section', {}, el('h2', {}, longDay(k)), el('table', {}, el('thead', {}, el('tr', {}, ['Kl.', 'Mad', 'Mængde', 'kcal', 'Protein', 'Kulh.', 'Fedt'].map((h) => el('th', {}, h)))),
        el('tbody', {}, list.map((e) => el('tr', {}, el('td', {}, e.time.slice(0, 5)), el('td', {}, `${e.name} (${meal[e.meal].toLowerCase()})`), cells(`${fmt(e.amount, 1)} ${e.unit}`, (n) => amountOf(e, n)))),
          el('tr', { style: 'font-weight:700' }, el('td', {}, ''), el('td', {}, 'I alt'), cells(amounts(t).replace(' og ', ' + '), (n) => t[n])))),
      d?.water_ml || d?.weight_kg || d?.note ? el('p', {}, [d.water_ml ? `Vand ${fmt(d.water_ml / 1000, 2)} liter` : '', d.weight_kg ? `Vægt ${fmt(d.weight_kg, 1)} kg` : '', d.note].filter(Boolean).join('. ')) : null);
    }), el('p', {}, 'Næringstal: © Fødevaredata (frida.fooddata.dk), version 5.5, november 2025, DTU Fødevareinstituttet, Matvaretabellen 2026 (Mattilsynet), Open Food Facts og egne varer.'));
}

// ---------- goals ----------
async function goalsView() {
  const goal = await db.goals(S.who);
  const logout = el('button', { onclick: () => busy(logout, async () => { await db.signOut(); location.reload(); }) }, `Log ud (${S.me.name})`);
  const fields = [['kcal', 'Kalorier pr. dag (kcal)', 500, 10000], ['protein', 'Protein (g)', 0, 1000], ['carb', 'Kulhydrat (g)', 0, 2000], ['fat', 'Fedt (g)', 0, 1000], ['water_ml', 'Vand (ml)', 0, 20000]];
  if (!mine()) return el('div', { style: 'display:grid;gap:16px' }, el('section', { class: 'card' }, el('h2', {}, `Mål for ${nameOf(S.who)}`), fields.some(([k]) => goal[k]) ? fields.filter(([k]) => goal[k]).map(([k, label]) => el('p', {}, `${label}: ${fmt(goal[k])}`)) : el('p', { class: 'muted' }, 'Ingen mål sat.')), logout);
  const inputs = fields.map(([k, label]) => { const i = el('input', { inputmode: 'numeric', value: goal[k] == null ? '' : String(goal[k]) }); return [k, i, el('label', {}, label, i)]; });
  const save = el('button', { class: 'primary', type: 'submit' }, 'Gem mål');
  const items = own.filter((f) => f.owner === S.me.id);
  return el('div', { style: 'display:grid;gap:16px' },
    el('form', { class: 'card', novalidate: true, onsubmit: (ev) => {
      ev.preventDefault();
      const out = {};
      for (const [n, [k, label, min, max]] of fields.entries()) {
        const v = parseNum(inputs[n][1].value);
        if (v != null && !(v >= min && v <= max)) { toast(`${label}: skriv et tal mellem ${fmt(min)} og ${fmt(max)}`); return; }
        out[k] = v == null ? null : Math.round(v);
      }
      busy(save, async () => { await db.saveGoals(out); toast('Mål gemt'); });
    } }, el('h2', {}, 'Dine daglige mål'), el('p', { class: 'muted' }, 'Lad et felt stå tomt, hvis du ikke vil have et mål for det.'), inputs.map((x) => x[2]), save),
    items.length ? el('section', { class: 'card' }, el('h2', {}, 'Dine egne varer'), items.map((f) => el('div', { class: 'row between' }, el('span', { class: 'grow', style: 'overflow-wrap:anywhere' }, f.name, el('small', { class: 'muted', style: 'display:block' }, `${fmt(f.kcal)} kcal/100 ${f.unit}`)), twoTap('Slet', async () => { await db.deleteItem(f.id); own = await db.items(); await draw(); })))) : null,
    logout);
}

// ---------- start ----------
// Fresh data when the app comes back, and once a minute so the other's diary follows along.
// Never while a sheet is open or a field is in use.
const idle = () => S.me && !sheet.open && !app.querySelector('input:focus, textarea:focus, select:focus') && !dirty;
let dirty = false;
app.addEventListener('input', () => { dirty = true; });
app.addEventListener('click', (e) => { if (e.target.closest('button')) dirty = false; });
function refresh() {
  const now = dateKey();
  if (document.visibilityState !== 'visible' || !idle()) return;
  if (S.today !== now) { if (S.day === S.today) S.day = now; S.today = now; } // midnight passed
  draw();
}
document.addEventListener('visibilitychange', refresh);
setInterval(refresh, 60000);
watchForUpdates();
const load = (file) => fetch(file + new URL(import.meta.url).search).then((r) => { if (!r.ok) throw new Error(`${file} ${r.status}`); return r.json(); });
Promise.all([load('data/foods.json'), ...['data/rema.json', 'data/bogo.json'].map((f) => load(f).catch((e) => { console.error(e); return []; }))])
  .then(([data, rema, bogo]) => { catalog = makeCatalog(data, rema, bogo); }).catch(console.error);
try {
  await db.init(config);
  const session = await db.getSession();
  if (session) await enter(session); else showLogin();
} catch (e) {
  console.error(e);
  app.replaceChildren(el('div', { class: 'login' }, el('h1', {}, 'Madlog'), el('p', {}, 'Ingen forbindelse lige nu.'), el('button', { class: 'primary', onclick: () => location.reload() }, 'Prøv igen')));
}
