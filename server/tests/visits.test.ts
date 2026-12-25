import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { type Boot, boot } from './helpers.js';

process.env.PLAYER_ID_SECRET ??= 'test-only-secret-value-0123456789';
let b: Boot;
before(async () => { b = await boot(); });
after(() => b.close());
const rows = async () => (await b.db.query<any>('SELECT link, visits FROM link_visits ORDER BY link')).rows;
const visit = async (body: unknown) =>
  (await fetch(`${b.base}/api/visit`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.9.${n >> 8}.${n++ & 255}` },
    body: JSON.stringify(body),
  })).status;
let n = 1;

test('a campaign link adds up per day and keeps only its name', async () => {
  assert.equal(await visit({ k: 'tt-dil' }), 204);
  assert.equal(await visit({ k: 'tt-dil' }), 204);
  assert.equal(await visit({ k: 'ig-dil' }), 204);
  assert.deepEqual(await rows(), [{ link: 'ig-dil', visits: 1 }, { link: 'tt-dil', visits: 2 }]);
  const cols = (await b.db.query<any>(`SELECT column_name FROM information_schema.columns WHERE table_name = 'link_visits'`)).rows;
  assert.deepEqual(cols.map((c) => c.column_name).sort(), ['day', 'link', 'visits']);
});

test('anything that is not one of our links is refused', async () => {
  for (const k of ['', 'dil', 'TT-dil', 'tt-', `tt-${'a'.repeat(21)}`, "tt-'; DROP", '__proto__', 5, null, { a: 1 }]) assert.equal(await visit({ k }), 400);
  assert.equal(await visit(null), 400);
  assert.equal((await rows()).length, 2);
});

test('invented names cannot fill the table, known links keep counting', async () => {
  await Promise.all(Array.from({ length: 110 }, (_, i) => visit({ k: `yt-x${i}` })));
  const r = await rows();
  assert.equal(r.length, 100);
  await visit({ k: 'tt-dil' });
  assert.equal((await rows()).find((x) => x.link === 'tt-dil').visits, 3);
});
