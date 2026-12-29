import test from 'node:test';
import assert from 'node:assert/strict';
import { addresses, pages, stamp } from '../tools/stamp.js';
test('every own file address carries the stamp of the current content', () => {
  const v = stamp(); let n = 0;
  for (const f of pages()) for (const a of addresses(f)) { n += 1; assert.ok(a.endsWith(`?v=${v}`), `${f}: ${a} should end in ?v=${v}. Run: npm run stamp`); }
  assert.equal(n, 9); // css and app.js in index.html, five in app.js, one in each backend
});
