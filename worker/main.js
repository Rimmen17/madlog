// Runs on Christian's PC from logon. Takes barcodes from Madlog's queue and answers them with Claude (lookup.js).
// The key and the log are in %LOCALAPPDATA%\Madlog, never in this folder. Install: worker/install.ps1.
import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { config } from '../js/config.js';
import { lookup } from './lookup.js';
const home = join(process.env.LOCALAPPDATA, 'Madlog');
const cwd = join(home, 'work'); // an empty folder, so no project notes are read
mkdirSync(cwd, { recursive: true });
const key = readFileSync(join(home, 'worker-key'), 'utf8').trim();
const claude = join(homedir(), '.local', 'bin', 'claude.exe');
const EVERY = 8000;

const logFile = join(home, 'worker.log');
function log(text) {
  try { if (statSync(logFile).size > 500_000) renameSync(logFile, `${logFile}.old`); } catch { /* no log yet */ }
  appendFileSync(logFile, `${new Date().toISOString()} ${text}\n`);
}
async function call(name, body) {
  const res = await fetch(`${config.supabaseUrl}/rest/v1/rpc/${name}`, {
    method: 'POST', headers: { apikey: config.supabaseAnonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_key: key, ...body }), signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`${name} ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}
async function work(code) {
  const t = Date.now();
  const { row = null, retry, answer } = await lookup(code, { claude, cwd });
  const say = { p_code: code, p_row: row, p_retry: Boolean(retry) };
  let status;
  for (let i = 0; status === undefined; i += 1) { // the network may be away for a moment
    try { status = await call('food_worker_done', say); } catch (e) { if (i === 4) throw e; await new Promise((r) => setTimeout(r, 5000)); }
  }
  log(`${code} ${status} ${Math.round((Date.now() - t) / 1000)} s ${retry ? `(${retry})` : row ? row.name : `(match ${answer.match}, ${answer.page_product ?? 'no page'})`}`);
}

log('started');
let busy = false; let down = false;
for (;;) {
  try {
    const code = await call('food_worker_next', { p_take: !busy }); // also says that the PC is on
    if (down) { down = false; log('connection is back'); }
    if (code) { busy = true; work(code).catch((e) => log(`${code} ${e.message}`)).finally(() => { busy = false; }); }
  } catch (e) { if (!down) { down = true; log(e.message); } }
  await new Promise((r) => setTimeout(r, EVERY));
}
