import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLIPS, MAX_SAME_COUNTRY, clipDeck, nearestClipPlace } from '../src/game/clips.js';
import { HIT_KM } from '../src/game/languageMap.js';
import { boot } from './helpers.js';

process.env.PLAYER_ID_SECRET ??= 'test-only-secret-value-0123456789';

test('every clip is unique, and its own country but not a neighbour is a hit', () => {
  assert.equal(new Set(CLIPS.map((c) => c.id)).size, CLIPS.length);
  assert.equal(new Set(CLIPS.map((c) => c.yt)).size, CLIPS.length);
  for (const c of CLIPS) assert.match(c.yt, /^[\w-]{11}$/);
  const d = (id: string, lat: number, lng: number) => nearestClipPlace(CLIPS.find((c) => c.id === id)!, lat, lng).distanceKm;
  const right: [string, number, number][] = [['kolpacino', 41, 29], ['kolpacino', 38.4, 27.1], ['kolpacino', 38.5, 43.4], ['wellerman', 55.86, -4.25], ['wellerman', -36.85, 174.8],
    ['rhabarber', 52.52, 13.4], ['chachacha', 60.17, 24.94], ['ppap', 35.68, 139.69], ['gangnam', 37.57, 126.98],
    ['fox', 59.91, 10.75], ['skibidi', 59.94, 30.31], ['papaoutai', 50.85, 4.35], ['caramell', 59.33, 18.07], ['dzanum', 44.8, 20.46], ];
  for (const [id, lat, lng] of right) assert.ok(d(id, lat, lng) <= HIT_KM, `${id}: ${d(id, lat, lng)}`);
  for (const [id, lat, lng] of [['kolpacino', 37.98, 23.73], ['chachacha', 59.33, 18.07], ['caramell', 60.17, 24.94], ['gangnam', 35.68, 139.69], ['dzanum', 45.8, 15.98], ['papaoutai', 48.86, 2.35]] as const) {
    assert.ok(d(id, lat, lng) > HIT_KM, id);
  }
});

test('a deck has ten different clips, two or three of them Turkish, and other videos to swap in', () => {
  for (let i = 0; i < 300; i++) {
    const { deck, spares } = clipDeck(10);
    assert.equal(new Set([...deck, ...spares].map((c) => c.id)).size, deck.length + spares.length);
    assert.equal(deck.length, 10);
    const tr = deck.filter((c) => c.places[0].country === 'TR').length;
    assert.ok(tr >= 2 && tr <= MAX_SAME_COUNTRY, `${tr}`);
    assert.ok(spares.length >= 3);
  }
});

test('viral game over HTTP: the answer stays hidden, broken videos can be swapped three times, the score is ranked', async (t) => {
  const s = await boot();
  t.after(s.close);
  const me = await s.player('Viral');
  const start = await s.post('/api/quiz/start', { mode: 'viral', ...me });
  assert.equal(start.status, 200);
  const { sessionId, totalRounds } = start.body;
  assert.equal(totalRounds, 10);
  let round = start.body.round;
  const seen = new Set([round.clip.yt]);
  for (let i = 0; i < 3; i++) {
    const r = await s.post('/api/quiz/swap', { sessionId });
    assert.equal(r.status, 200);
    assert.equal(r.body.roundIndex, 0);
    assert.ok(!seen.has(r.body.clip.yt));
    seen.add(r.body.clip.yt);
    round = r.body;
  }
  assert.equal((await s.post('/api/quiz/swap', { sessionId })).status, 409);
  let last: any;
  for (let i = 0; i < 10; i++) {
    assert.deepEqual(Object.keys(round).sort(), ['clip', 'durationSec', 'roundIndex']);
    assert.deepEqual(Object.keys(round.clip).sort(), ['from', 'yt']);
    last = (await s.post('/api/quiz/answer', { sessionId, roundIndex: i, guess: { lat: 39, lng: 33 } })).body;
    const c = CLIPS.find((x) => x.yt === round.clip.yt)!;
    assert.equal(last.clip.title.tr, c.title.tr);
    assert.equal(last.correct, c.places[0].country === 'TR');
    assert.equal(last.gained === 5000, last.correct);
    assert.equal((await s.post('/api/quiz/swap', { sessionId })).status, 409);
    if (i < 9) round = (await s.post('/api/quiz/next', { sessionId })).body;
  }
  assert.equal(last.over, true);
  const board: any = await (await s.get('/api/leaderboard')).json();
  assert.equal(board.viral[0].score, last.score);
  assert.equal((await s.post('/api/quiz/start', { mode: 'viral', category: 'football' })).status, 400);
  const other = (await s.post('/api/quiz/start', { mode: 'tune', ...me })).body;
  assert.equal((await s.post('/api/quiz/swap', { sessionId: other.sessionId })).status, 409);
});
