import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HIT_KM } from '../src/game/languageMap.js';
import { TUNES, loadTunes, nearestTunePlace } from '../src/game/tunes.js';
import { boot } from './helpers.js';

process.env.PLAYER_ID_SECRET ??= 'test-only-secret-value-0123456789';
const DIR = new URL('../data/tunes', import.meta.url).pathname;

test('every melody has a recording and its country, but not a neighbour, is a hit', () => {
  assert.equal(loadTunes(DIR).length, TUNES.length);
  const d = (id: string, lat: number, lng: number) => nearestTunePlace(TUNES.find((t) => t.id === id)!, lat, lng).distanceKm;
  const right: [string, number, number][] = [['mountain', 59.91, 10.75], ['korobeiniki', 55.75, 37.6], ['cancan', 48.86, 2.35], ['toccata', 52.52, 13.4],
    ['donna', 41.9, 12.5], ['sakura', 35.68, 139.69], ['jingle', 42.36, -71.06], ['auld', 55.95, -3.19], ['wellerman', -45.87, 170.5], ['ievan', 60.17, 24.94]];
  assert.equal(new Set(right.map((r) => r[0])).size, TUNES.length);
  for (const [id, lat, lng] of right) assert.ok(d(id, lat, lng) <= HIT_KM, `${id}: ${d(id, lat, lng)}`);
  for (const [id, lat, lng] of [['mountain', 59.33, 18.07], ['ievan', 59.33, 18.07], ['wellerman', -33.87, 151.2], ['sakura', 37.57, 126.98]] as const) {
    assert.ok(d(id, lat, lng) > HIT_KM, id);
  }
});

test('melody game over HTTP: no spoilers, ten different tunes, the server keeps the score', async (t) => {
  const s = await boot();
  t.after(s.close);
  const me = await s.player('Kulak');
  const start = await s.post('/api/quiz/start', { mode: 'tune', ...me });
  assert.equal(start.status, 200);
  assert.equal(start.body.totalRounds, 10);
  let round = start.body.round;
  let last: any;
  const seen = new Set<string>();
  for (let i = 0; i < 10; i++) {
    assert.deepEqual(Object.keys(round).sort(), ['durationSec', 'roundIndex', 'voiceUrl']);
    const a = await s.get(round.voiceUrl);
    assert.equal(a.status, 200);
    assert.match(a.headers.get('content-type')!, /audio\/mpeg/);
    for (const h of ['last-modified', 'content-disposition']) assert.equal(a.headers.get(h), null, h);
    await a.arrayBuffer();
    last = (await s.post('/api/quiz/answer', { sessionId: start.body.sessionId, roundIndex: i, guess: { lat: 48.2, lng: 16.37 } })).body;
    assert.ok(last.tune.title.tr && last.tune.title.en && last.tune.by.tr && last.countries.length > 0);
    assert.equal(last.language, undefined);
    assert.equal(last.gained === 5000, last.distanceKm <= HIT_KM);
    seen.add(last.tune.title.en);
    if (i < 9) round = (await s.post('/api/quiz/next', { sessionId: start.body.sessionId })).body;
  }
  assert.equal(seen.size, 10);
  assert.equal(last.over, true);
  const board: any = await (await s.get('/api/leaderboard')).json();
  assert.equal(board.tune[0].score, last.score);
  assert.equal(board.lang.length, 0);
  assert.equal((await s.post('/api/quiz/start', { mode: 'tune', category: 'football' })).status, 400);
  assert.equal((await s.get('/api/voice/tune:cancan')).status, 404);
});
