import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { HIT_KM, LANGUAGE_PLACES, nearestPlace } from '../src/game/languageMap.js';
import { loadVoices, voiceDeck } from '../src/game/voices.js';
import { boot } from './helpers.js';

const DIR = fileURLToPath(new URL('../data/voices', import.meta.url));
const voices = loadVoices(DIR);
const langs = [...new Set(voices.map((v) => v.lang))];

test('recordings: complete, small, and without metadata that names the language', () => {
  assert.equal(langs.length, 20);
  for (const l of langs) assert.ok(voices.filter((v) => v.lang === l).length >= 1, l);
  const onDisk = fs.readdirSync(DIR).filter((f) => f.endsWith('.mp3'));
  assert.equal(onDisk.length, voices.length);
  let bytes = 0;
  for (const f of onDisk) {
    const b = fs.readFileSync(path.join(DIR, f));
    bytes += b.length;
    assert.ok(b.length > 15_000 && b.length < 90_000, `${f} ${b.length}`);
    assert.notEqual(b.subarray(0, 3).toString('latin1'), 'ID3', f);
  }
  assert.ok(bytes < 12e6);
});

const CITIES: Record<string, [number, number][]> = {
  ar: [[30.04, 31.24], [24.7, 46.7], [33.57, -7.59], [33.3, 44.4], [36.75, 3.06]],
  az: [[40.4, 49.87], [38.08, 46.29]],
  de: [[52.52, 13.4], [48.14, 11.58], [53.55, 10], [48.2, 16.37], [47.38, 8.54]],
  el: [[37.98, 23.73], [40.64, 22.94], [35.34, 25.13]],
  es: [[40.42, -3.7], [41.39, 2.17], [19.43, -99.13], [-34.6, -58.38], [-33.45, -70.67], [-12.05, -77.04], [4.71, -74.07]],
  fr: [[48.86, 2.35], [43.3, 5.37], [48.39, -4.49], [45.5, -73.57], [14.7, -17.44], [-4.32, 15.31]],
  hi: [[28.61, 77.21], [26.85, 80.95], [25.6, 85.14], [26.9, 75.8]],
  id: [[-6.2, 106.85], [-7.25, 112.75], [3.59, 98.67], [-5.15, 119.43]],
  it: [[41.9, 12.5], [45.46, 9.19], [38.12, 13.36], [40.85, 14.27], [45.07, 7.69]],
  ja: [[35.68, 139.69], [34.69, 135.5], [43.06, 141.35], [33.59, 130.4]],
  ko: [[37.57, 126.98], [35.18, 129.08], [39.04, 125.76]],
  nl: [[52.37, 4.9], [51.92, 4.48], [51.22, 4.4]],
  pl: [[52.23, 21.01], [50.06, 19.94], [54.35, 18.65], [51.11, 17.03], [53.43, 14.55]],
  pt: [[38.72, -9.14], [-23.55, -46.63], [-22.91, -43.17], [-3.12, -60.02], [-8.84, 13.23], [-25.97, 32.57], [-30.03, -51.23]],
  ro: [[44.43, 26.1], [46.77, 23.6], [47.01, 28.86]],
  ru: [[55.76, 37.62], [59.93, 30.34], [55.03, 82.92], [43.12, 131.89], [56.84, 60.6]],
  sv: [[59.33, 18.07], [57.71, 11.97], [55.6, 13], [67.86, 20.23]],
  sw: [[-6.79, 39.21], [-1.29, 36.82], [-4.04, 39.67]],
  tr: [[41.01, 28.98], [39.93, 32.86], [38.42, 27.14], [37, 35.32], [38.5, 43.4], [41, 39.72]],
  zh: [[39.9, 116.4], [31.23, 121.47], [23.13, 113.26], [30.57, 104.07], [43.83, 87.62], [45.8, 126.53], [25.03, 121.57]],
};

test('language map: big cities count, other places do not', () => {
  assert.deepEqual(Object.keys(LANGUAGE_PLACES).sort(), [...langs].sort());
  for (const l of langs) for (const [lat, lng] of CITIES[l]) {
    const d = nearestPlace(l, lat, lng).distanceKm;
    assert.ok(d <= HIT_KM, `${l} ${lat},${lng}: ${d} km`);
  }
  const wrong: [string, number, number][] = [
    ['ko', 35.68, 139.69], ['ja', 37.57, 126.98], ['zh', 37.57, 126.98], ['tr', 37.98, 23.73], ['el', 39.93, 32.86],
    ['es', 38.72, -9.14], ['pt', 40.42, -3.7], ['sv', 59.91, 10.75], ['it', 48.86, 2.35], ['ro', 47.5, 19.04],
    ['pl', 50.45, 30.52], ['hi', 13.08, 80.27], ['id', 14.6, 120.98], ['az', 41.01, 28.98], ['de', 48.86, 2.35], ['ru', 52.23, 21.01],
  ];
  for (const [l, lat, lng] of wrong) assert.ok(nearestPlace(l, lat, lng).distanceKm > HIT_KM, `${l} ${lat},${lng}`);
});

test('voice deck: uses every clip once and never repeats a language back to back', () => {
  for (let i = 0; i < 20; i++) {
    const d = voiceDeck(voices);
    assert.equal(new Set(d.map((v) => v.id)).size, voices.length);
    assert.equal(new Set(d.slice(0, 20).map((v) => v.lang)).size, 20);
    for (let k = 1; k < d.length; k++) assert.notEqual(d[k].lang, d[k - 1].lang);
  }
});

test('language game over HTTP: no spoilers, playable audio, server keeps the score', async (t) => {
  const s = await boot();
  t.after(s.close);
  const me = await s.player('Kulak');
  const start = await s.post('/api/quiz/start', { mode: 'lang', ...me });
  assert.equal(start.status, 200);
  assert.equal(start.body.totalRounds, 10);
  assert.equal(start.body.lives, null);
  let round = start.body.round;
  let last: any;
  for (let i = 0; i < 10; i++) {
    assert.deepEqual(Object.keys(round).sort(), ['durationSec', 'roundIndex', 'voiceUrl']);
    const a = await s.get(round.voiceUrl);
    assert.equal(a.status, 200);
    assert.match(a.headers.get('content-type')!, /audio\/mpeg/);
    for (const h of ['last-modified', 'content-disposition']) assert.equal(a.headers.get(h), null, h);
    assert.ok(round.voiceUrl.includes(a.headers.get('etag')!.slice(1, -1))); // per link, not per file
    await a.arrayBuffer();
    last = await s.post('/api/quiz/answer', { sessionId: start.body.sessionId, roundIndex: i, guess: { lat: 39.9, lng: 32.8 } });
    assert.equal(last.status, 200);
    const d = nearestPlace(last.body.language, 39.9, 32.8).distanceKm;
    assert.equal(last.body.distanceKm, d);
    assert.equal(last.body.correct, d <= HIT_KM);
    assert.equal(last.body.gained, d <= HIT_KM ? 5000 : Math.round(5000 * Math.exp(-d / 1500)));
    assert.ok(last.body.countries.length > 0 && Number.isFinite(last.body.spot.lat));
    if (i < 9) round = (await s.post('/api/quiz/next', { sessionId: start.body.sessionId })).body;
  }
  assert.equal(last.body.over, true);
  assert.equal(last.body.best, last.body.score);
  const board: any = await (await s.get('/api/leaderboard')).json();
  assert.equal(board.lang[0]?.score, last.body.score);
  assert.equal(board.lang_survival.length, 0);
});

test('language survival: three wrong answers end it; bad tokens and categories are refused', async (t) => {
  const s = await boot();
  t.after(s.close);
  const g = await s.post('/api/quiz/start', { mode: 'lang_survival' });
  assert.equal(g.body.lives, 3);
  // Malformed answers are refused without using up the round.
  for (const bad of [{ choice: 0 }, {}, { guess: { lat: 91, lng: 0 } }, { guess: { lat: 'x', lng: 0 } }, { guess: null, choice: 1 }]) {
    assert.equal((await s.post('/api/quiz/answer', { sessionId: g.body.sessionId, roundIndex: 0, ...bad })).status, 400);
  }
  for (let i = 0; i < 3; i++) {
    const r = await s.post('/api/quiz/answer', { sessionId: g.body.sessionId, roundIndex: i, guess: null });
    assert.equal(r.body.lives, 2 - i);
    assert.equal(r.body.over, i === 2);
    if (i < 2) await s.post('/api/quiz/next', { sessionId: g.body.sessionId });
  }
  for (const bad of ['tr-01', 'tr-01.mp3', '..%2Findex.json', 'x'.repeat(80)]) {
    assert.equal((await s.get(`/api/voice/${bad}`)).status, 404, bad);
  }
  const part = await fetch(s.base + g.body.round.voiceUrl, { headers: { range: 'bytes=0-1' } });
  assert.equal(part.status, 206); // Safari only plays files that answer this
  assert.equal((await s.post('/api/quiz/start', { mode: 'lang', category: 'football' })).status, 400);
  assert.equal((await s.post('/api/quiz/start', { mode: 'nope' })).status, 400);
});
