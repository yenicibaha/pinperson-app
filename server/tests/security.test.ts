import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { originMatcher } from '../src/index.js';
import { createPortraitCodec } from '../src/game/portraitCodec.js';
import { type Boot, CELEBS, boot, never, next, sleep, truth } from './helpers.js';

process.env.PLAYER_ID_SECRET ??= 'test-only-secret-value-0123456789';
const codec = createPortraitCodec(process.env.PLAYER_ID_SECRET);
let b: Boot;
before(async () => { b = await boot(60_000); });
after(() => b.close());
const alive = async () => assert.equal((await b.get('/health')).status, 200);

async function duel(kind: 'friend' | 'ranked', n1 = 'A', n2 = 'B') {
  const [p1, p2] = [await b.player(n1), await b.player(n2)];
  const [s1, s2] = [await b.connect(), await b.connect()];
  const started = [next(s1, 'duel:round_start'), next(s2, 'duel:round_start')];
  let roomCode = '';
  if (kind === 'friend') {
    const created = next(s1, 'duel:room_created');
    s1.emit('duel:create_room', p1);
    roomCode = (await created).roomCode;
    s2.emit('duel:join_room', { ...p2, roomCode });
  } else {
    const searching = next(s1, 'duel:searching');
    s1.emit('duel:queue', p1);
    await searching;
    s2.emit('duel:queue', p2);
  }
  const [r1] = await Promise.all(started);
  return { p1, p2, s1, s2, r1, roomCode: r1.roomCode as string };
}
const elo = async (id: string) =>
  (await b.db.query<any>('SELECT elo, wins, losses, nickname FROM elo_players WHERE player_id = $1', [id])).rows[0];

test('hostile socket payloads never crash the server', async () => {
  const d = await duel('friend');
  const evil = [null, 1, 'x', [], { lat: { valueOf: 1, toString: 1 }, lng: 0 }, { lat: 'NaN', lng: [] }, { lat: 1e999, lng: 0 },
    { roomCode: { toString: 1 }, playerId: {}, playerToken: [] }, JSON.parse('{"__proto__":{"x":1},"playerId":"__proto__"}')];
  const events = ['duel:queue', 'duel:create_room', 'duel:join_room', 'duel:submit_guess', 'duel:next_round', 'duel:rematch', 'duel:resume',
    'duel:cancel_queue', 'duel:leave', 'party:create', 'party:join', 'party:settings', 'party:start', 'party:guess', 'party:next', 'party:kick', 'party:leave'];
  for (const payload of evil) {
    const s = await b.connect();
    for (const e of events) s.emit(e, payload);
  }
  for (const payload of evil) d.s1.emit('duel:submit_guess', payload);
  await sleep(300);
  await alive();
  assert.equal(({} as any).x, undefined);
  assert.equal(({} as any).nickname, undefined);
});

test('NUL and bidi characters in nicknames are stripped, not sent to Postgres', async () => {
  await assert.rejects(b.db.query('SELECT $1::text', ['a\0b']), 'Postgres itself must reject NUL (this is what used to crash us)');
  const p = await b.player('a\0b\u202Ec');
  const s = await b.connect();
  const created = next(s, 'duel:room_created');
  s.emit('duel:create_room', p);
  assert.equal((await created).players[0].nickname, 'abc');
  await alive();
});

test('nobody can obtain a token for a public player id', async () => {
  const victim = await b.player('Victim');
  for (const body of [{ desiredId: victim.playerId }, { playerId: victim.playerId }]) {
    const r = await b.post('/api/identity', body);
    assert.notEqual(r.body.playerId, victim.playerId);
  }
  const s = await b.connect();
  for (const playerToken of [undefined, '', `${victim.playerId}.x`, (await b.player()).playerToken]) {
    const err = next(s, 'duel:error');
    s.emit('duel:create_room', { playerId: victim.playerId, playerToken, nickname: 'PWNED' });
    assert.equal((await err).code, 'INVALID_IDENTITY');
  }
  assert.equal((await b.post('/api/me/delete', { playerId: victim.playerId, playerToken: 'x' })).status, 401);
});

test('daily: no future answers, no client score, no bonus after the fact, one counted attempt', async () => {
  const t0 = Date.now();
  for (const dateKey of ['9999-12-31', '2999-01-01']) {
    assert.equal((await b.post('/api/daily/guess', { dateKey, roundIndex: 0, timedOut: true })).status, 400);
    assert.equal((await b.get(`/api/leaderboard?date=${dateKey}`)).status, 200);
  }
  assert.ok(Date.now() - t0 < 1000, 'a far date must not block the CPU');

  const p = await b.player('Daily');
  const play = async (set: number, lat: number) => {
    const d = (await (await b.get(`/api/daily?set=${set}`)).json()) as any;
    let sum = 0;
    for (let i = 0; i < 5; i++) {
      const g = await b.post('/api/daily/guess', { playToken: d.playToken, roundIndex: i, lat, lng: 20, faceOnly: true });
      assert.equal(g.body.bonusMultiplier, 1);
      const again = await b.post('/api/daily/guess', { playToken: d.playToken, roundIndex: i, ...g.body.answer.birthplace });
      assert.equal(again.body.score, g.body.score);
      sum += g.body.score;
    }
    const r = await b.post('/api/daily/submit', { ...p, playToken: d.playToken, totalScore: 35000 });
    assert.equal(r.body.totalScore, sum);
    assert.equal((await b.post('/api/daily/submit', { ...p, playToken: d.playToken })).status, 409);
    return { sum, counted: r.body.counted, board: r.body.leaderboard };
  };
  const one = await play(1, 45);
  assert.equal(one.counted, true);
  assert.equal((await play(1, 40)).counted, false, 'a second attempt at the same set does not count');
  const two = await play(2, 45);
  assert.equal(two.board.find((r: any) => r.playerId === p.playerId).totalScore, one.sum + two.sum, 'both sets add up');
});

test('face mode does not leak who it is', async () => {
  const s = (await b.post('/api/solo/start', { faceOnly: true })).body;
  const text = JSON.stringify(s.rounds);
  for (let i = 0; i < 5; i++) {
    const a = (await b.post('/api/solo/guess', { sessionId: s.sessionId, roundIndex: i, timedOut: true })).body.answer;
    assert.ok(!text.includes(a.id) && !text.includes(a.name));
  }
  const img = await b.get(s.rounds[0].portraitUrl);
  assert.equal(img.status, 200);
  assert.match(img.headers.get('content-type')!, /image/);
  assert.ok(!JSON.stringify([...img.headers]).includes('.jpg'));
  for (const c of CELEBS) assert.equal((await b.get(`/portraits/h/${codec.encode(c.id)}`)).status, 200, c.id);
  for (const bad of ['/portraits/h/AAAA', '/portraits/h/..%2f..%2fcelebrities.json', '/portraits/..%2fcelebrities.json', '/portraits/x.svg'])
    assert.ok([400, 404].includes((await b.get(bad)).status), bad);
});

test('friend rooms never change ELO', async () => {
  const d = await duel('friend');
  const over = next(d.s1, 'duel:match_over');
  d.s2.emit('duel:leave');
  assert.deepEqual((await over).eloChanges, {});
  assert.equal((await elo(d.p1.playerId)).elo, 1000);
});

test('leaving or re-queueing mid-match is a loss and the rival is told', async () => {
  for (const act of ['duel:leave', 'duel:queue']) {
    const d = await duel('ranked');
    const over = next(d.s1, 'duel:match_over');
    d.s2.emit(act, d.p2);
    assert.equal((await over).winnerId, d.p1.playerId, act);
    assert.equal((await elo(d.p1.playerId)).wins, 1);
    assert.equal((await elo(d.p2.playerId)).losses, 1);
    d.s2.emit('duel:cancel_queue');
    await sleep(50);
  }
});

test('leaving during the last result screen does not dodge the loss', async () => {
  const d = await duel('ranked');
  const play = (s: any, win: boolean) => {
    const go = (r: any) => s.emit('duel:submit_guess', win ? truth(r.prompt.name) : { lat: -80, lng: -170 });
    s.on('duel:round_start', go);
    s.on('duel:round_result', (r: any) => {
      if (!r.matchEnded) s.emit('duel:next_round');
      else if (!win) s.emit('duel:leave');
    });
    go(d.r1);
  };
  const over = next(d.s1, 'duel:match_over', 15000);
  play(d.s1, true);
  play(d.s2, false);
  assert.equal((await over).winnerId, d.p1.playerId);
  assert.equal((await elo(d.p1.playerId)).wins, 1);
  assert.equal((await elo(d.p2.playerId)).losses, 1);
});

test('a dropped connection can resume, but not with a stolen id', async () => {
  const d = await duel('ranked');
  const gone = next(d.s1, 'duel:opponent_connection');
  d.s2.disconnect();
  assert.equal((await gone).connected, false);
  const thief = await b.connect();
  const err = next(thief, 'duel:error');
  thief.emit('duel:resume', { playerId: d.p2.playerId, playerToken: 'x', roomCode: d.roomCode });
  assert.equal((await err).code, 'INVALID_IDENTITY');
  const s = await b.connect();
  const back = next(s, 'duel:round_start');
  s.emit('duel:resume', { ...d.p2, roomCode: d.roomCode });
  assert.equal((await back).resumed, true);
  const res = next(s, 'duel:round_result');
  s.emit('duel:submit_guess', { lat: 1, lng: 1 });
  d.s1.emit('duel:submit_guess', { lat: 1, lng: 1 });
  await res;
});

test('two people joining at once: exactly one gets the seat; own room is refused', async () => {
  const [h, x, y] = [await b.player('h'), await b.player('x'), await b.player('y')];
  const [sh, sx, sy, sh2] = [await b.connect(), await b.connect(), await b.connect(), await b.connect()];
  const c = next(sh, 'duel:room_created');
  sh.emit('duel:create_room', h);
  const roomCode = (await c).roomCode;
  const own = next(sh2, 'duel:error');
  sh2.emit('duel:join_room', { ...h, roomCode });
  assert.equal((await own).code, 'OWN_ROOM');
  const outcome = (s: any) => Promise.race([next(s, 'duel:match_started').then(() => 'in'), next(s, 'duel:error').then((e) => e.code)]).catch(() => 'none');
  const both = Promise.all([outcome(sx), outcome(sy)]);
  sx.emit('duel:join_room', { ...x, roomCode });
  sy.emit('duel:join_room', { ...y, roomCode });
  assert.deepEqual((await both).sort(), ['ROOM_FULL', 'in']);
});

test('one player in two tabs is not matched with themselves', async () => {
  const p = await b.player('twin');
  const [s1, s2] = [await b.connect(), await b.connect()];
  const q = next(s1, 'duel:searching');
  s1.emit('duel:queue', p);
  await q;
  const no = never(s2, 'duel:match_started', 400);
  s2.emit('duel:queue', p);
  assert.ok(await no);
  s1.emit('duel:cancel_queue');
  s2.emit('duel:cancel_queue');
});

test('rate limits, body limits, connection limits and clean errors', async () => {
  const codes = [];
  for (let i = 0; i < 25; i++)
    codes.push((await b.post('/api/takedown', { name: 'ab', email: 'a@example.com', reason: 'hello' }, '9.9.9.9')).status);
  assert.equal(codes.filter((c) => c === 201).length, 20);
  assert.equal(codes.at(-1), 429);
  // The left-most X-Forwarded-For entry is attacker-controlled and must not reset the limit.
  assert.equal((await b.post('/api/takedown', { name: 'ab', email: 'a@example.com', reason: 'hello' }, '1.2.3.4, 9.9.9.9')).status, 429);
  // One IPv6 customer cannot start over by moving inside their own network.
  const v6 = [];
  for (let i = 0; i < 21; i++)
    v6.push((await b.post('/api/takedown', { name: 'ab', email: 'a@example.com', reason: 'hello' }, `2001:db8:7:7::${i + 1}`)).status);
  assert.equal(v6.at(-1), 429);
  // Copying the photo archive is cut off, other visitors are not affected.
  const photos = await Promise.all(Array.from({ length: 620 }, () => b.get('/portraits/nope', '9.9.9.8').then((r) => r.status)));
  assert.equal(photos.filter((c) => c === 429).length, 20);
  assert.notEqual((await b.get('/api/leaderboard')).status, 429);
  const bad = await b.post('/api/solo/start', '{oops');
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.body, { error: 'Bad request' });
  assert.equal((await b.post('/api/solo/start', { x: 'a'.repeat(20_000) })).status, 413);
  const res = await Promise.allSettled(Array.from({ length: 45 }, () => b.connect('8.8.8.8')));
  assert.equal(res.filter((r) => r.status === 'fulfilled').length, 40);
});

test('CORS allow-list supports portals without matching look-alikes', () => {
  const m = originMatcher('https://a.com, https://*.poki.com') as (string | RegExp)[];
  const ok = (o: string) => m.some((r) => (typeof r === 'string' ? r === o : r.test(o)));
  assert.ok(ok('https://a.com') && ok('https://x.poki.com') && ok('https://a.b.poki.com'));
  for (const o of ['https://poki.com.evil.io', 'https://evilpoki.com', 'http://x.poki.com', 'https://x.poki.com.evil.io', 'https://xpokiacom'])
    assert.ok(!ok(o), o);
});

test('a player can erase their data', async () => {
  const p = await b.player('Eraser');
  await b.store.getOrCreateElo(p.playerId, 'Eraser');
  await b.store.recordModeScore('survival', p.playerId, 'Eraser', 5);
  assert.equal((await b.post('/api/me/delete', p)).status, 200);
  assert.equal(await elo(p.playerId), undefined);
  assert.ok(!(await b.store.getModeLeaderboard('survival')).some((r) => r.playerId === p.playerId));
});
