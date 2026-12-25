import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { HIT_KM, LANGUAGE_PLACES } from '../src/game/languageMap.js';
import { type Boot, CELEBS, boot, never, next, truth } from './helpers.js';

let b: Boot;
before(async () => { b = await boot(150); });
after(() => b.close());

async function friends(category: string, allModes = true) {
  const [p1, p2] = [await b.player('A'), await b.player('B')];
  const [s1, s2] = [await b.connect(), await b.connect()];
  const c = next(s1, 'duel:room_created');
  s1.emit('duel:create_room', { ...p1, category });
  const { roomCode } = await c;
  const open = [next(s1, 'duel:round_start'), next(s2, 'duel:round_start')];
  open.forEach((o) => o.catch(() => {}));
  const join = () => s2.emit('duel:join_room', { ...p2, roomCode, ...(allModes && { allModes }) });
  return { p1, p2, s1, s2, open, join };
}

test('duel, Which Language?: one recording for both, no spoilers, pins scored by the language map', async () => {
  const d = await friends('lang');
  d.join();
  const [r1, r2] = await Promise.all(d.open);
  assert.equal(r1.voiceUrl, r2.voiceUrl);
  assert.equal(r1.durationSec, 30);
  assert.equal(r1.prompt, undefined);
  assert.ok(!/language|countries|spot/.test(JSON.stringify(r1)));
  assert.equal((await b.get(r1.voiceUrl)).status, 200);
  const res = next(d.s1, 'duel:round_result');
  d.s1.emit('duel:submit_guess', { choice: 1 }); // wrong kind of answer: ignored
  d.s1.emit('duel:submit_guess', { lat: 39, lng: 35 });
  d.s2.emit('duel:submit_guess', { lat: -80, lng: -170 });
  const r = await res;
  assert.ok(LANGUAGE_PLACES[r.voice.language] && r.voice.countries.length > 0);
  const mine = r.results.find((x: any) => x.playerId === d.p1.playerId);
  assert.equal(mine.correct, mine.distanceKm <= HIT_KM);
  assert.ok(Number.isFinite(mine.spot.lat));
  assert.equal(r.damageDealt, Math.abs(r.results[0].score - r.results[1].score));
});

test('duel, Who Is It?: anonymous faces, right beats wrong, bad choices are ignored', async () => {
  const d = await friends('who');
  d.join();
  const [r1] = await Promise.all(d.open);
  assert.equal(r1.who.faces.length, 4);
  assert.ok(!CELEBS.some((c) => JSON.stringify(r1.who).includes(`"${c.name}"`) || JSON.stringify(r1.who.faces).includes(c.id)));
  for (const choice of [4, -1, 1.5, '0', null, {}]) d.s1.emit('duel:submit_guess', { choice });
  d.s1.emit('duel:submit_guess', { lat: 1, lng: 1 });
  assert.ok(await never(d.s2, 'duel:opponent_locked', 250));
  const res = next(d.s1, 'duel:round_result');
  d.s1.emit('duel:submit_guess', { choice: 0 });
  d.s2.emit('duel:submit_guess', { choice: 1 });
  const r = await res;
  assert.equal(r.who.names[r.who.correctChoice], r.answer.name);
  assert.equal(truth(r.answer.name).city, r1.who.birthplace.city);
  for (const x of r.results) {
    assert.equal(x.correct, x.choice === r.who.correctChoice);
    assert.ok(x.correct ? x.score >= 1500 && x.score <= 2500 : x.score === 0);
  }
});

test('duel: a client that does not know the new modes is told to update', async () => {
  const d = await friends('who', false);
  const err = next(d.s2, 'duel:error');
  d.join();
  assert.equal((await err).code, 'UPDATE_APP');
  const plain = await friends('superlig', false);
  plain.join();
  assert.ok((await plain.open[1]).prompt.name);
});

test('duel ghosts: bots play the new modes, a recorded language run is replayed on the same clips', async () => {
  const run = async (category: string) => {
    const s = await b.connect();
    const start = next(s, 'duel:match_started');
    const round = next(s, 'duel:round_start');
    s.emit('duel:queue', { ...(await b.player('Q')), category });
    return { s, start: await start, round: await round };
  };
  for (const c of ['who', 'lang', 'tr_il', 'viral', 'tune']) {
    const g = await run(c);
    assert.equal(g.start.ghostKind, 'bot', c);
    assert.equal(g.start.category, c);
    const res = next(g.s, 'duel:round_result', 12000);
    g.s.emit('duel:submit_guess', c === 'who' ? { choice: 0 } : { lat: 40, lng: 30 });
    assert.equal((await res).results.find((x: any) => x.isGhost).timedOut, false);
    g.s.emit('duel:leave');
  }
  await b.store.saveGhostRun('lang', false, 'Ear', ['tr-01', 'ja-01'].map((id) => ({ celebrityId: id, guessLat: 39, guessLng: 35, distanceKm: 0, score: 5000, elapsedMs: 900 })));
  const g = await run('lang');
  assert.equal(g.start.ghostKind, 'replay');
  const res = next(g.s, 'duel:round_result');
  g.s.emit('duel:submit_guess', { lat: 0, lng: 0 });
  const r = await res;
  assert.equal(r.voice.language, 'tr');
  assert.equal(r.results.find((x: any) => x.isGhost).score, 5000);
});
