import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { CLIPS } from '../src/game/clips.js';
import { type Boot, CELEBS, boot, never, next, truth } from './helpers.js';

let b: Boot;
before(async () => { b = await boot(150); });
after(() => b.close());

const state = (s: any, ok: (d: any) => boolean) => next<any>(s, 'party:state', 5000, ok);

/** A room with `n` people in it, first one is the host. */
async function room(n: number, settings: Record<string, unknown>) {
  const ps = await Promise.all(Array.from({ length: n }, (_, i) => b.player(`P${i}`)));
  const ss = await Promise.all(ps.map(() => b.connect()));
  const made = state(ss[0], () => true);
  ss[0].emit('party:create', { ...ps[0], totalRounds: 5, ...settings });
  const lobby = await made;
  const full = state(ss[0], (d) => d.players.length === n);
  ss.slice(1).forEach((s, i) => s.emit('party:join', { ...ps[i + 1], code: lobby.code }));
  if (n > 1) await full;
  return { ps, ss, lobby, code: lobby.code as string };
}
const begin = async (r: { ss: any[] }) => {
  const p = state(r.ss[0], (d) => d.phase === 'playing');
  r.ss[0].emit('party:start');
  return p;
};
const at = (d: any, id: string) => d.players.find((p: any) => p.id === id);

test('party sound modes: same sound for all, nothing given away, scored by area, at least 30 seconds', async () => {
  for (const [category, key] of [['lang', 'voice'], ['tune', 'tune'], ['viral', 'clip']] as const) {
    const r = await room(2, { category, seconds: 15 });
    assert.equal(r.lobby.category, category);
    assert.equal(r.lobby.seconds, 30);
    const [a, c] = [state(r.ss[0], (d) => d.phase === 'playing'), state(r.ss[1], (d) => d.phase === 'playing')];
    r.ss[0].emit('party:start');
    const [s0, s1] = await Promise.all([a, c]);
    assert.equal(s0.prompt, null);
    assert.equal(s0.reveal, null);
    if (category === 'viral') {
      assert.deepEqual(Object.keys(s0.clip).sort(), ['from', 'yt']);
      assert.equal(s0.clip.yt, s1.clip.yt);
    } else {
      assert.equal(s0.voiceUrl, s1.voiceUrl);
      assert.equal((await b.get(s0.voiceUrl)).status, 200);
    }
    assert.ok(!/language|countries|spot":\{|title/.test(JSON.stringify(s0)), category);
    // The link must stay the same when somebody answers, or the sound would start again.
    const locked = state(r.ss[1], (d) => d.players.some((p: any) => p.locked));
    r.ss[0].emit('party:guess', { round: 0, choice: 1 }); // wrong kind of answer: ignored
    r.ss[0].emit('party:guess', { round: 0, lat: 39, lng: 35 });
    assert.equal((await locked).voiceUrl, s0.voiceUrl);
    const done = state(r.ss[0], (d) => d.phase === 'result');
    r.ss[1].emit('party:guess', { round: 0, lat: -80, lng: -170 });
    const res = await done;
    assert.ok(res.reveal[key].countries.length > 0 && Number.isFinite(res.reveal[key].spot.lat));
    const mine = at(res, r.ps[0].playerId);
    assert.equal(mine.correct, mine.lastScore === 5000);
    assert.equal(at(res, r.ps[1].playerId).correct, false);
  }
});

test('party, Reverse Play: four anonymous faces, choices only, right beats wrong', async () => {
  const r = await room(2, { category: 'who', faceOnly: true });
  assert.equal(r.lobby.faceOnly, false);
  const s0 = await begin(r);
  assert.equal(s0.who.faces.length, 4);
  assert.ok(!CELEBS.some((c) => JSON.stringify(s0.who).includes(`"${c.name}"`)));
  for (const choice of [4, -1, 1.5, '0', null]) r.ss[1].emit('party:guess', { round: 0, choice });
  r.ss[1].emit('party:guess', { round: 0, lat: 1, lng: 1 });
  assert.ok(await never(r.ss[0], 'party:state', 250));
  const done = state(r.ss[0], (d) => d.phase === 'result');
  r.ss[0].emit('party:guess', { round: 0, choice: 0 });
  r.ss[1].emit('party:guess', { round: 0, choice: 1 });
  const res = await done;
  const { correctChoice, names } = res.reveal.who;
  assert.equal(names[correctChoice], res.answer.name);
  assert.equal(truth(res.answer.name).city, s0.who.birthplace.city);
  for (const [i, p] of r.ps.entries()) {
    const m = at(res, p.playerId);
    assert.equal(m.choice, i);
    assert.equal(m.correct, i === correctChoice);
    assert.ok(m.correct ? m.lastScore >= 1500 && m.lastScore <= 2500 : m.lastScore === 0);
  }
});

test('party survival: a miss costs a life, out players only watch, the last one standing wins early', async () => {
  const r = await room(3, { category: 'all', survival: true, totalRounds: 10 });
  let st = await begin(r);
  assert.deepEqual(st.players.map((p: any) => p.lives), [3, 3, 3]);
  for (let i = 0; i < 3; i++) {
    const done = state(r.ss[0], (d) => d.phase === 'result' && d.round === i);
    const right = truth(st.prompt.name);
    r.ss[0].emit('party:guess', { round: i, lat: right.lat, lng: right.lng });
    // P1 always misses. P2 misses twice, once by not answering in time being the same as a miss.
    r.ss[1].emit('party:guess', { round: i, lat: -80, lng: -170 });
    r.ss[2].emit('party:guess', { round: i, ...(i < 2 ? { lat: -80, lng: -170 } : { lat: right.lat, lng: right.lng }) });
    const res = await done;
    assert.equal(at(res, r.ps[0].playerId).lives, 3);
    assert.equal(at(res, r.ps[1].playerId).lives, 2 - i);
    const open = state(r.ss[0], (d) => d.phase === 'playing' && d.round === i + 1);
    r.ss[0].emit('party:next');
    st = await open;
  }
  // Somebody new only watches, and the round closes without waiting for the two watchers.
  const late = await b.connect();
  const lp = await b.player('Late');
  const joined = state(late, () => true);
  late.emit('party:join', { ...lp, code: r.code });
  assert.equal(at(await joined, lp.playerId).lives, 0);
  r.ss[1].emit('party:guess', { round: 3, lat: 1, lng: 1 });
  assert.ok(await never(r.ss[0], 'party:state', 200));
  const done = state(r.ss[0], (d) => d.phase === 'result');
  const right = truth(st.prompt.name);
  r.ss[0].emit('party:guess', { round: 3, lat: right.lat, lng: right.lng });
  r.ss[2].emit('party:guess', { round: 3, lat: -80, lng: -170 });
  assert.equal(at(await done, r.ps[2].playerId).lives, 0);
  const over = state(r.ss[0], (d) => d.phase === 'over');
  r.ss[0].emit('party:next');
  const end = await over;
  assert.ok(at(end, r.ps[2].playerId).outRound > at(end, r.ps[1].playerId).outRound);
  assert.equal(at(end, lp.playerId).outRound, -1);
  // The next game starts with everybody back in.
  assert.deepEqual((await begin(r)).players.map((p: any) => p.lives), [3, 3, 3, 3]);
});

test('party and duel: a video that does not open is replaced for everybody, a few times, never after an answer', async () => {
  const r = await room(2, { category: 'viral' });
  let st = await begin(r);
  const seen = new Set([st.clip.yt]);
  for (let i = 0; i < 3; i++) {
    const other = state(r.ss[0], (d) => d.clip && !seen.has(d.clip.yt));
    r.ss[1].emit('party:swap', { round: 0 });
    st = await other;
    assert.equal(st.round, 0);
    assert.ok(CLIPS.some((c) => c.yt === st.clip.yt));
    seen.add(st.clip.yt);
  }
  r.ss[1].emit('party:swap', { round: 0 });
  assert.ok(await never(r.ss[0], 'party:state', 250));

  const [p1, p2] = [await b.player('A'), await b.player('B')];
  const [s1, s2] = [await b.connect(), await b.connect()];
  const made = next(s1, 'duel:room_created');
  s1.emit('duel:create_room', { ...p1, category: 'viral' });
  const { roomCode } = await made;
  const refused = next(s2, 'duel:error');
  s2.emit('duel:join_room', { ...p2, roomCode, allModes: true }); // the phone app cannot show videos yet
  assert.equal((await refused).code, 'UPDATE_APP');
  const open = next(s1, 'duel:round_start');
  s2.emit('duel:join_room', { ...p2, roomCode, allModes: true, clips: true });
  const first = await open;
  assert.equal(first.durationSec, 40);
  const again = next(s1, 'duel:round_start');
  s2.emit('duel:swap_video', { roundIndex: 0 });
  const second = await again;
  assert.equal(second.roundIndex, 0);
  assert.notEqual(second.clip.yt, first.clip.yt);
  s1.emit('duel:submit_guess', { lat: 39, lng: 35 });
  await next(s2, 'duel:opponent_locked');
  s2.emit('duel:swap_video', { roundIndex: 0 });
  assert.ok(await never(s1, 'duel:round_start', 250));
  const res = next(s1, 'duel:round_result');
  s2.emit('duel:submit_guess', { lat: -80, lng: -170 });
  const clip = (await res).clip;
  assert.equal(clip.yt, second.clip.yt);
  assert.ok(clip.title.tr && clip.countries.length > 0);
});
