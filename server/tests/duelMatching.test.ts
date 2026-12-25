import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { type Boot, boot, next, sleep } from './helpers.js';

let b: Boot;
before(async () => { b = await boot(400); });
after(() => b.close());

async function search(category: string, extra = {}) {
  const p = await b.player();
  const s = await b.connect();
  const started = next(s, 'duel:match_started');
  started.catch(() => {});
  s.emit('duel:queue', { ...p, category, ...extra });
  return { p, s, started };
}

test('quick match: a real player with another choice comes before the bot', async () => {
  const first = await search('all');
  await sleep(100);
  const second = await search('world_football', { faceOnly: true });
  const [m1, m2] = await Promise.all([first.started, second.started]);
  assert.equal(m1.roomCode, m2.roomCode);
  assert.equal(m1.ghostKind, null);
  assert.equal(m1.category, 'all'); // the one who waited longest decides
  assert.equal(m1.faceOnly, false);
  assert.deepEqual(m1.players.map((p: any) => p.id ?? p.playerId).sort(), [first.p.playerId, second.p.playerId].sort());
  assert.ok(!JSON.stringify(m1).includes('joinedAt') && !JSON.stringify(m1).includes('ghostTimer'));
});

test('quick match: the same choice still wins over one who waited longer', async () => {
  const other = await search('tr_celeb');
  await sleep(100);
  const a = await search('world_celeb');
  const c = await search('world_celeb');
  const [ma, mc, mo] = await Promise.all([a.started, c.started, other.started]);
  assert.equal(ma.roomCode, mc.roomCode);
  assert.notEqual(mo.roomCode, ma.roomCode);
  assert.ok(mo.ghostKind);
});

test('quick match: different kinds of game are never mixed, alone means a bot', async () => {
  const all = await Promise.all(['all', 'origin:all', 'lang', 'who'].map((c) => search(c, { allModes: true })));
  const ms = await Promise.all(all.map((x) => x.started));
  assert.equal(new Set(ms.map((m) => m.roomCode)).size, 4);
  assert.ok(ms.every((m) => m.ghostKind));
});

test('quick match: two tabs of one player, a cancelled and a gone player are not opponents', async () => {
  const p = await b.player();
  const tabs = [await b.connect(), await b.connect()];
  const mine = tabs.map((s) => next(s, 'duel:match_started'));
  const quit = await search('tr_celeb');
  const gone = await search('football');
  tabs[0].emit('duel:queue', { ...p, category: 'all' });
  tabs[1].emit('duel:queue', { ...p, category: 'hollywood' });
  quit.s.emit('duel:cancel_queue');
  gone.s.disconnect();
  const ms = await Promise.all(mine);
  assert.ok(ms.every((m) => m.ghostKind));
});
