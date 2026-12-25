import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { filterByCategory, parseCategory } from '../src/game/categories.js';
import { ORIGINS, ORIGIN_COUNTRIES } from '../src/game/origins.js';
import { guessDistanceKm, mapScaleFor } from '../src/game/scoring.js';
import { boot } from './helpers.js';

const all = JSON.parse(fs.readFileSync(new URL('../data/celebrities.json', import.meta.url), 'utf8'));
const by = (id: string) => all.find((c: any) => c.id === id);

test('categories: mixes are canonical and unknown ones are refused', () => {
  assert.equal(parseCategory('tr_celeb,world_football'), parseCategory('world_football,tr_celeb,tr_celeb'));
  assert.equal(parseCategory('world_football,world_celeb,tr_football,tr_celeb'), 'all');
  assert.equal(parseCategory('world_football,world_celeb,superlig,turk_football,tr_celeb'), 'all');
  assert.equal(parseCategory('turk_football,superlig'), 'tr_football');
  assert.equal(parseCategory('origin:football,hollywood'), 'origin:all');
  for (const bad of ['', 'origin:', 'origin:tr', 'x', 'all,x', '__proto__', 'constructor', 'origin:constructor', null, {}, 'a'.repeat(999)]) {
    assert.equal(parseCategory(bad), null, String(bad).slice(0, 20));
  }
});

test('categories: the four groups split the pool without overlap', () => {
  const groups = ['world_football', 'world_celeb', 'tr_football', 'tr_celeb'].map((g) => filterByCategory(all, g));
  assert.equal(groups.reduce((n, g) => n + g.length, 0), all.length);
  assert.equal(new Set(groups.flat()).size, all.length);
  assert.equal(filterByCategory(all, 'tr_celeb,world_football').length, groups[3].length + groups[0].length);
});

test('Süper Lig and Turkish footballers are separate; together they are the old group', () => {
  const ids = (g: string) => filterByCategory(all, g).map((c: any) => c.id);
  const [league, turks, both] = ['superlig', 'turk_football', 'tr_football'].map(ids);
  assert.ok(league.includes('mauro-icardi') && !turks.includes('mauro-icardi'));
  assert.ok(turks.includes('hakan-calhanoglu') && !league.includes('hakan-calhanoglu'));
  assert.ok(league.includes('arda-guler') && turks.includes('arda-guler'));
  assert.deepEqual(new Set([...league, ...turks]), new Set(both));
  const mix = ids('superlig,turk_football');
  assert.equal(new Set(mix).size, mix.length);
  assert.ok(turks.length < both.length && league.length < both.length);
});

test('roots data: everyone exists, every country has a point, none is the birth country', () => {
  const entries = Object.entries(ORIGINS);
  assert.ok(filterByCategory(all, 'origin:hollywood').length >= 10);
  assert.equal(filterByCategory(all, 'origin:all').length, entries.length);
  for (const [id, o] of entries) {
    assert.ok(by(id), id);
    for (const c of o!.countries) {
      assert.ok(ORIGIN_COUNTRIES[c], `${id} ${c}`);
      assert.notEqual(by(id).birthplace.countryCode, c, id);
    }
  }
});

test('Turkey scale and view follow the star, not the category; roots use any listed country', () => {
  assert.equal(mapScaleFor(by('arda-guler'), 'all'), 250);
  assert.equal(mapScaleFor(by('hakan-calhanoglu'), 'all'), 2000);
  assert.equal(guessDistanceKm(39, 35, by('hakan-calhanoglu'), 'origin:all'), 0);
  assert.equal(guessDistanceKm(28, 3, by('kylian-mbappe'), 'origin:all'), 0);
  assert.equal(guessDistanceKm(5.7, 12.7, by('kylian-mbappe'), 'origin:all'), 0);
  assert.ok(guessDistanceKm(48.8, 2.3, by('kylian-mbappe'), 'origin:all') > 500);
});

test('roots over HTTP: no spoilers before the guess, no face mode, sourced answer after', async (t) => {
  const s = await boot();
  t.after(s.close);
  const post = (_: string, p: string, b: unknown) => s.post(p, b);
  const r = await post('', '/api/solo/start', { category: 'origin:hollywood', faceOnly: true });
  assert.equal(r.status, 200);
  assert.equal(r.body.faceOnly, false);
  for (const p of r.body.rounds) {
    assert.equal(p.ask, 'origin');
    assert.equal(p.view, 'world');
    assert.ok(p.name && !('origins' in p));
  }
  const g = await post('', '/api/solo/guess', { sessionId: r.body.sessionId, roundIndex: 0, lat: 1, lng: 1 });
  assert.ok(g.body.answer.origins.length > 0);
  assert.match(g.body.answer.originSource, /^https:\/\/en\.wikipedia\.org\//);
  assert.equal((await post('', '/api/solo/start', { category: 'origin:tr' })).status, 400);
});

test('mixed solo opens Turkish-born stars on the Turkey map; quizzes never leak the view', async (t) => {
  const s = await boot();
  t.after(s.close);
  const post = (_: string, p: string, b: unknown) => s.post(p, b);
  const r = await post('', '/api/solo/start', { category: 'all', count: 15 });
  for (const p of r.body.rounds) {
    assert.equal(p.view, by(p.id).birthplace.countryCode === 'TR' ? 'turkey' : 'world');
  }
  for (let i = 0; i < 6; i++) {
    const q = await post('', '/api/quiz/start', { mode: 'survival' });
    assert.equal(q.body.round.prompt.view, 'world');
  }
  const o = await post('', '/api/quiz/start', { mode: 'survival', category: 'origin:all' });
  assert.equal(o.body.round.ask, 'origin');
  const roots = ORIGINS[o.body.round.prompt.id]!.countries;
  assert.equal(o.body.round.countries.filter((c: string) => roots.includes(c)).length, 1);
  assert.equal((await post('', '/api/quiz/start', { mode: 'who', category: 'origin:all' })).status, 400);
  assert.equal((await post('', '/api/quiz/start', { mode: 'survival', category: 'tr_il' })).status, 400);
});
