// Puts one version stamp (?v=...) on the address of every css, js and data file, so a browser can never
// mix cached old files with new ones. The stamp is worked out from the content. Run `npm run stamp`
// after every change; `npm test` fails if it was forgotten.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const root = new URL('../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root), 'utf8');
// Own files only: './x.js' in the scripts, css/ and js/ in index.html. Addresses on other sites are left alone.
const ADDRESS = /(['"])(\.\/[\w-]+\.js|js\/[\w-]+\.js|css\/[\w-]+\.css)(?:\?v=\w+)?\1/g;
export const list = (dir) => readdirSync(new URL(dir, root)).sort().map((f) => `${dir}${f}`);
export const pages = () => ['index.html', ...list('js/')];
export const addresses = (f) => [...read(f).matchAll(ADDRESS)].map((m) => m[0].slice(1, -1));
const plain = (f) => read(f).replaceAll('\r\n', '\n').replace(ADDRESS, '$1$2$1');
export function stamp() {
  const h = createHash('sha256');
  for (const f of [...pages(), ...list('css/'), ...list('data/')]) h.update(`${f}\n${plain(f)}\n`);
  return h.digest('hex').slice(0, 10);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const v = stamp();
  for (const f of pages()) {
    const old = read(f); const now = old.replace(ADDRESS, `$1$2?v=${v}$1`);
    if (now !== old) writeFileSync(new URL(f, root), now);
  }
  console.log(`Version ${v}`);
}
