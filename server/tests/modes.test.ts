import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { type Boot, CELEBS, boot, next, sleep, truth } from './helpers.js';

let b: Boot;
before(async () => { b = await boot(150); });
after(() => b.close());

test('province hunt: Turkey only, distinct cities, tighter scale', async () => {
  const s = (await b.post('/api/solo/start', { category: 'tr_il', count: 10 })).body;
  const cities = s.rounds.map((r: any) => truth(r.name).city.normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(' ')[0]);
  assert.ok(s.rounds.every((r: any) => truth(r.name).countryCode === 'TR'));
  assert.equal(new Set(cities).size, 10);
  const c = truth(s.rounds[0].name);
  const g = (await b.post('/api/solo/guess', { sessionId: s.sessionId, roundIndex: 0, lat: c.lat + 2.25, lng: c.lng })).body;
  assert.ok(g.score > 1700 && g.score < 2000, `250 km off should be ~1839, got ${g.score}`);
});

test('survival: lives, score, record, replay protection', async () => {
  const p = await b.player('Surv');
  const s = (await b.post('/api/quiz/start', { mode: 'survival', ...p })).body;
  let r = s.round;
  assert.equal(r.countries.length, 4);
  assert.equal(new Set(r.countries).size, 4);
  const ans = (choice: number | null, roundIndex = r.roundIndex) =>
    b.post('/api/quiz/answer', { sessionId: s.sessionId, roundIndex, choice });
  let last: any;
  for (let i = 0; i < 6; i++) {
    const right = r.countries.indexOf(truth(r.prompt.name).countryCode);
    assert.ok(right >= 0);
    assert.equal((await b.post('/api/quiz/next', { sessionId: s.sessionId })).status, 409, 'cannot skip an open round');
    last = (await ans(i < 3 ? right : i === 3 ? null : (right + 1) % 4)).body;
    assert.equal(last.correct, i < 3);
    assert.equal((await ans(right)).status, 409, 'cannot answer twice');
    if (!last.over) r = (await b.post('/api/quiz/next', { sessionId: s.sessionId })).body;
  }
  assert.equal(last.over, true);
  assert.equal(last.score, 3);
  assert.equal(last.lives, 0);
  assert.equal(last.best, 3);
  const board = (await (await b.get('/api/leaderboard')).json()) as any;
  assert.equal(board.survival[0].score, 3);
});

test('survival on the map: near keeps the life, far or no pin costs one', async () => {
  const s = (await b.post('/api/quiz/start', { mode: 'survival', pins: true })).body;
  let r = s.round;
  assert.equal(r.countries, undefined);
  assert.ok(!('birthplace' in r) && !JSON.stringify(r).includes('"lat"'));
  assert.equal((await b.post('/api/quiz/answer', { sessionId: s.sessionId, roundIndex: 0, choice: 1 })).status, 400);
  for (const [i, want] of [true, false, false, false].entries()) {
    const c = truth(r.prompt.name);
    assert.equal(r.prompt.view === 'turkey', c.countryCode === 'TR');
    assert.equal(r.hitKm, c.countryCode === 'TR' ? 150 : 500);
    const guess = i === 0 ? { lat: c.lat + (r.hitKm - 20) / 111.2, lng: c.lng } : i === 1 ? { lat: c.lat - (r.hitKm + 20) / 111.2, lng: c.lng } : i === 2 ? null : { lat: -c.lat, lng: c.lng > 0 ? c.lng - 180 : c.lng + 180 };
    const a = (await b.post('/api/quiz/answer', { sessionId: s.sessionId, roundIndex: i, guess })).body;
    assert.equal(a.correct, want, `${i}: ${a.distanceKm} km`);
    assert.equal(a.answer.birthplace.city, c.city);
    assert.equal(a.over, i === 3);
    if (!a.over) r = (await b.post('/api/quiz/next', { sessionId: s.sessionId })).body;
  }
});

test('survival on the map works with Turkish stars only and with roots', async () => {
  const tr = (await b.post('/api/quiz/start', { mode: 'survival', pins: true, category: 'tr_celeb' })).body;
  assert.ok(tr.round.prompt.name);
  const il = (await b.post('/api/quiz/start', { mode: 'survival', pins: true, category: 'tr_il' })).body;
  assert.equal(il.round.prompt.view, 'turkey');
  assert.equal(il.round.durationSec, 20);
  const roots = (await b.post('/api/quiz/start', { mode: 'survival', pins: true, category: 'origin:all' })).body;
  assert.equal(roots.round.ask, 'origin');
  assert.equal(roots.round.prompt.view, 'world');
});

test('survival deck: Turkey is not the free answer', async () => {
  let tr = 0;
  for (let i = 0; i < 100; i++) {
    const s = (await b.post('/api/quiz/start', { mode: 'survival' })).body;
    if (truth(s.round.prompt.name).countryCode === 'TR') tr++;
  }
  assert.ok(tr < 40, `TR came first ${tr}/100`);
});

test('who: faces are anonymous, options are fair, a perfect game scores', async () => {
  const s = (await b.post('/api/quiz/start', { mode: 'who' })).body;
  let r = s.round;
  for (let i = 0; i < 10; i++) {
    assert.equal(r.faces.length, 4);
    for (const f of r.faces) assert.match(f, /^\/portraits\/h\/[\w-]+$/);
    assert.ok(!CELEBS.some((c) => JSON.stringify(r).includes(`"${c.name}"`)));
    const a = (await b.post('/api/quiz/answer', { sessionId: s.sessionId, roundIndex: i, choice: 0 })).body;
    assert.equal(a.names[a.correctChoice], a.answer.name);
    assert.equal(a.answer.birthplace.city, r.birthplace.city);
    const twins = a.names.filter((n: string) => truth(n).city === r.birthplace.city);
    assert.equal(twins.length, 1, 'only one option may fit the pin');
    if (a.over) assert.equal(i, 9);
    else r = (await b.post('/api/quiz/next', { sessionId: s.sessionId })).body;
  }
});

test('challenge links live in the database and reject unknown faces', async () => {
  const ids = CELEBS.slice(0, 5).map((c) => c.id);
  const c = (await b.post('/api/challenge/create', { celebrityIds: ids, faceOnly: true, creatorNickname: 'x', creatorScore: 5 })).body;
  assert.ok(!JSON.stringify(c.rounds).includes(ids[0]));
  assert.equal((await b.db.query('SELECT 1 FROM challenges WHERE code = $1', [c.code])).rows.length, 1);
  const g = await b.post(`/api/challenge/${c.code}/guess`, { roundIndex: 2, timedOut: true });
  assert.equal(g.body.answer.id, ids[2]);
  assert.equal((await b.post('/api/challenge/create', { celebrityIds: ['a', 'b', 'c', 'd', 'e'] })).status, 400);
});

test('ghost duel: bot first, then a replay of a real run on the same faces', async () => {
  const run = async () => {
    const p = await b.player('Ghosty');
    const s = await b.connect();
    const st = next(s, 'duel:match_started');
    const r = next(s, 'duel:round_start');
    s.emit('duel:queue', { ...p, category: 'football' });
    return { s, start: await st, round: await r };
  };
  const a = await run();
  assert.equal(a.start.ghostKind, 'bot');
  a.s.emit('duel:leave');
  const five = CELEBS.filter((c) => c.category === 'football').slice(0, 5);
  await b.store.saveGhostRun('football', false, 'RealOne', five.map((c) => ({ celebrityId: c.id, guessLat: 1, guessLng: 2, distanceKm: 1, score: 1, elapsedMs: 900 })));
  const c = await run();
  assert.equal(c.start.ghostKind, 'replay');
  assert.ok(c.start.players.some((p: any) => p.nickname === 'RealOne'));
  assert.equal(c.round.prompt.id, five[0].id);
  const res = next(c.s, 'duel:round_result');
  c.s.emit('duel:submit_guess', { lat: 10, lng: 10 });
  const ghost = (await res).results.find((x: any) => x.isGhost);
  assert.deepEqual([ghost.guessLat, ghost.guessLng], [1, 2]);
});

test('friend room: rematch keeps the room', async () => {
  const [p1, p2] = [await b.player('A'), await b.player('B')];
  const [s1, s2] = [await b.connect(), await b.connect()];
  const c = next(s1, 'duel:room_created');
  s1.emit('duel:create_room', p1);
  const { roomCode } = await c;
  for (const [s, win] of [[s1, true], [s2, false]] as const) {
    s.on('duel:round_start', (r: any) => s.emit('duel:submit_guess', win ? truth(r.prompt.name) : { lat: -80, lng: -170 }));
    s.on('duel:round_result', (r: any) => !r.matchEnded && s.emit('duel:next_round'));
  }
  const over = next(s2, 'duel:match_over', 15000);
  s2.emit('duel:join_room', { ...p2, roomCode });
  assert.equal((await over).canRematch, true);
  const wanted = next(s2, 'duel:rematch_wanted');
  s1.emit('duel:rematch');
  await wanted;
  const again = next(s1, 'duel:match_started');
  s2.emit('duel:rematch');
  const m = await again;
  assert.equal(m.roomCode, roomCode);
  assert.ok(m.players.every((p: any) => p.hp === 6000 && p.totalScore === 0));
});

test('party: full game with host rules, secrecy, reconnect, late join, kick and host change', async () => {
  const ps = await Promise.all(['Host', 'Two', 'Three'].map((n) => b.player(n)));
  const ss = await Promise.all(ps.map(() => b.connect()));
  const state = (s: any, ok: (d: any) => boolean) => next<any>(s, 'party:state', 5000, ok);
  let st = state(ss[0], () => true);
  ss[0].emit('party:create', { ...ps[0], totalRounds: 5, seconds: 15, category: 'nope' });
  const { code, category } = await st;
  assert.equal(category, 'all');

  const alone = next(ss[0], 'party:error');
  ss[0].emit('party:start');
  assert.equal((await alone).code, 'NEED_PLAYERS');

  st = state(ss[0], (d) => d.players.length === 3);
  ss[1].emit('party:join', { ...ps[1], code: code.toLowerCase() });
  ss[2].emit('party:join', { ...ps[2], code });
  await st;
  ss[1].emit('party:start'); // not the host: ignored
  await sleep(100);
  st = state(ss[1], (d) => d.phase === 'playing');
  ss[0].emit('party:start');
  let s0 = await st;
  assert.equal(s0.round, 0);
  assert.equal(s0.answer, null);

  // One guess: others see "locked", never the position.
  st = state(ss[1], (d) => d.players[0].locked);
  ss[0].emit('party:guess', { round: 0, ...truth(s0.prompt.name) });
  s0 = await st;
  assert.equal(s0.players[0].guess, null);
  ss[1].emit('party:guess', { round: 7, lat: 1, lng: 1 }); // wrong round: ignored
  ss[1].emit('party:guess', { round: 0, lat: -60, lng: 0 });

  // Player 3 drops: the round closes without them and they come back with their seat.
  st = state(ss[0], (d) => d.phase === 'result');
  ss[2].disconnect();
  s0 = await st;
  assert.equal(s0.players[0].score, 5000);
  assert.ok(s0.players[1].guess && s0.answer.birthplace);
  assert.equal(s0.players[2].connected, false);
  const s3 = await b.connect();
  st = state(s3, () => true);
  s3.emit('party:join', { ...ps[2], code });
  assert.equal((await st).players.length, 3);

  // Kick is host-only and permanent.
  ss[1].emit('party:kick', { playerId: ps[2].playerId });
  await sleep(80);
  const kicked = next(s3, 'party:error');
  ss[0].emit('party:kick', { playerId: ps[2].playerId });
  assert.equal((await kicked).code, 'KICKED');
  const refused = next(s3, 'party:error');
  s3.emit('party:join', { ...ps[2], code });
  assert.equal((await refused).code, 'KICKED');

  // Play to the end.
  for (let r = 1; r < 5; r++) {
    st = state(ss[0], (d) => d.phase === 'playing' && d.round === r);
    ss[0].emit('party:next');
    await st;
    st = state(ss[0], (d) => d.phase === 'result');
    for (const s of ss.slice(0, 2)) s.emit('party:guess', { round: r, lat: 0, lng: 0 });
    await st;
  }
  st = state(ss[1], (d) => d.phase === 'over');
  ss[0].emit('party:next');
  await st;

  // The host leaves: the room goes on under the next player.
  st = state(ss[1], (d) => d.players.length === 1);
  ss[0].emit('party:leave');
  assert.equal((await st).hostId, ps[1].playerId);
});

test('party: at most 10 players', async () => {
  const host = await b.player('H');
  const s = await b.connect();
  const st = next(s, 'party:state');
  s.emit('party:create', host);
  const { code } = await st;
  const full = next(s, 'party:state', 5000, (d: any) => d.players.length === 10);
  for (let i = 0; i < 9; i++) (await b.connect()).emit('party:join', { ...(await b.player(`g${i}`)), code });
  await full;
  const extra = await b.connect();
  const err = next(extra, 'party:error');
  extra.emit('party:join', { ...(await b.player('late')), code });
  assert.equal((await err).code, 'FULL');
});
