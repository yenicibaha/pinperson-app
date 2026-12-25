import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { faceOptions, mixAbroad, bornAbroad } from '../src/game/faces.js';
import { drawRounds } from '../src/game/scoring.js';
import { SeenPeople } from '../src/game/seen.js';
import { type Boot, CELEBS, boot, next, pgStore, sleep } from './helpers.js';

process.env.PLAYER_ID_SECRET ??= 'test-only-secret-value-0123456789';
let b: Boot;
before(async () => { b = await boot(); });
after(() => b.close());

test('nobody comes twice before the whole pool was asked, then the oldest comes first', () => {
  const pool = CELEBS.slice(0, 23);
  const list: string[] = [];
  for (let i = 0; i < 6; i++) {
    const seen = new Map(list.map((id, k) => [id, list.length - 1 - k]));
    for (const cat of ['all', 'tr_il']) assert.equal(new Set(drawRounds(pool, cat, 5, seen).map((c) => c.id)).size, 5);
    const got = drawRounds(pool, 'all', 5, seen).map((c) => c.id);
    if (i < 4) assert.ok(got.every((id) => !list.includes(id)));
    if (i === 4) assert.deepEqual(got.slice(3), list.slice(0, 2)); // three new ones left, then the two oldest
    for (const id of got) if (list.includes(id)) list.splice(list.indexOf(id), 1);
    list.push(...got);
  }
});

test('the list is shared by solo, survival and "who", for this player only', async () => {
  const me = await b.player('Gezgin');
  const seen = new Set<string>();
  const add = (name: string) => { assert.ok(!seen.has(name), `${name} came twice`); seen.add(name); };
  for (let i = 0; i < 8; i++) {
    const solo = (await b.post('/api/solo/start', { category: 'all', ...me })).body;
    for (const r of solo.rounds) add(r.name);
  }
  const sv = (await b.post('/api/quiz/start', { mode: 'survival', pins: true, ...me })).body;
  add(sv.round.prompt.name);
  const who = (await b.post('/api/quiz/start', { mode: 'who', ...me })).body;
  for (let i = 0; i < 10; i++) {
    add((await b.post('/api/quiz/answer', { sessionId: who.sessionId, roundIndex: i, choice: 0 })).body.answer.name);
    if (i < 9) await b.post('/api/quiz/next', { sessionId: who.sessionId });
  }
  await sleep(1800); // saved in small batches
  const row = async () => (await b.db.query<any>('SELECT ids FROM seen_people WHERE player_id = $1', [me.playerId])).rows[0];
  assert.equal((await row()).ids.length, seen.size);
  // A forged token must neither read nor change somebody's list.
  await b.post('/api/solo/start', { category: 'all', playerId: me.playerId, playerToken: 'x'.repeat(64) });
  await sleep(1800);
  assert.equal((await row()).ids.length, seen.size);
  assert.equal((await b.post('/api/me/delete', me)).status, 200);
  await sleep(1800);
  assert.equal(await row(), undefined, 'erasing the player erases the list, and nothing writes it back');
});

test('duels and parties use the list too', async () => {
  const me = await b.player('Biri');
  const friend = await b.player('Digeri');
  const names = async (p: any) => new Set<string>(
    (await b.post('/api/solo/start', { category: 'superlig', count: 5, ...p })).body.rounds.map((r: any) => r.name));
  const mine = await names(me);
  const theirs = await names(friend);
  const [s1, s2] = [await b.connect(), await b.connect()];
  const created = next<any>(s1, 'duel:room_created');
  s1.emit('duel:create_room', { ...me, category: 'superlig' });
  const first = next<any>(s1, 'duel:round_start');
  s2.emit('duel:join_room', { ...friend, roomCode: (await created).roomCode });
  const name = (await first).prompt.name;
  assert.ok(!mine.has(name) && !theirs.has(name), name);
  const again = (await b.post('/api/solo/start', { category: 'superlig', count: 5, ...friend })).body.rounds.map((r: any) => r.name);
  assert.ok(!again.includes(name), 'what the duel asked is not asked again elsewhere');
});

test('the list survives a restart', async () => {
  const { store, db } = await pgStore();
  const a = new SeenPeople(store);
  await a.load(['p']);
  a.mark(['p'], ['x', 'y']);
  a.mark(['p'], ['x']);
  await a.flush();
  const again = new SeenPeople(store);
  await again.load(['p']);
  assert.deepEqual([...again.of(['p'])], [['y', 1], ['x', 0]]);
  await db.close();
});

test('the four faces represent one country and only one fits the pin', () => {
  let together = 0;
  for (const c of CELEBS) {
    const { ids, nation } = faceOptions(c, CELEBS);
    const four = ids.map((id) => CELEBS.find((x) => x.id === id)!);
    assert.equal(new Set(ids).size, 4);
    assert.equal(four.filter((x) => x.birthplace.city === c.birthplace.city).length, 1, c.id);
    if (nation) {
      together++;
      assert.ok(four.every((x) => x.nations!.includes(nation)), c.id);
    }
  }
  assert.ok(together > CELEBS.length * 0.8, `${together}/${CELEBS.length}`);
  const ten = mixAbroad(CELEBS, 10);
  assert.equal(new Set(ten).size, 10);
  assert.equal(ten.filter(bornAbroad).length, 5);
});
