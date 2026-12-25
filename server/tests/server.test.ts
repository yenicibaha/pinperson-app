import assert from 'node:assert/strict';
import { io as createClient, type Socket } from 'socket.io-client';
import {
  calculateScore,
  damageMultiplierForRound,
  haversineKm,
} from '../src/game/scoring.js';
import os from 'node:os';
import path from 'node:path';
import { LocalJsonStore } from '../src/db/localStore.js';
import { startServer } from '../src/index.js';

function waitForEvent<T = any>(socket: Socket, event: string, timeoutMs = 6000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${event}`)), timeoutMs);
    socket.once(event, (data: T) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

async function runTests() {
  console.log('1) Unit tests: Haversine, scoring, damage multipliers');
  const distZero = haversineKm(53.7975, -1.5491, 53.7975, -1.5491);
  assert.equal(distZero, 0);

  const londonToParis = haversineKm(51.5074, -0.1278, 48.8566, 2.3522);
  assert.ok(londonToParis > 330 && londonToParis < 360, `Expected ~344km, got ${londonToParis}`);

  const bullseye = calculateScore(10);
  assert.equal(bullseye.bullseye, true);
  assert.equal(bullseye.baseScore, 5000);
  assert.equal(bullseye.score, 5000);

  const faceOnlyBullseye = calculateScore(10, { faceOnly: true });
  assert.equal(faceOnlyBullseye.bonusMultiplier, 1.25);
  assert.equal(faceOnlyBullseye.score, 6250);

  const far = calculateScore(2000);
  assert.ok(far.baseScore > 1700 && far.baseScore < 1950, `Expected ~1839, got ${far.baseScore}`);

  assert.equal(damageMultiplierForRound(0), 1.0);
  assert.equal(damageMultiplierForRound(2), 1.0);
  assert.equal(damageMultiplierForRound(3), 1.5);
  assert.equal(damageMultiplierForRound(5), 2.0);
  console.log('   PASS');

  console.log('2) Starting test server (ephemeral port, fast ghost fallback=300ms)');
  // A throwaway file, so tests never write into data/runtime.json.
  const store = new LocalJsonStore(path.join(os.tmpdir(), `fg-test-${process.pid}.json`));
  await store.init();
  const srv = await startServer({ store, port: 0, host: '127.0.0.1', ghostWaitMs: 300 });
  const addr = srv.httpServer.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    console.log('3) REST API integration tests');
    const health = await fetch(`${baseUrl}/health`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.ok(health.celebritiesCount >= 50);

    // Daily 5 must NEVER leak coordinates
    const daily = await fetch(`${baseUrl}/api/daily`).then((r) => r.json());
    assert.equal(daily.rounds.length, 5);
    assert.equal((daily.rounds[0] as any).birthplace, undefined);

    // Solo Face-Only must hide name and birthYear
    const solo = await fetch(`${baseUrl}/api/solo/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'football', faceOnly: true, count: 5 }),
    }).then((r) => r.json());
    assert.equal(solo.rounds.length, 5);
    assert.equal(solo.rounds[0].name, null);
    assert.equal(solo.rounds[0].birthYear, null);

    const soloGuess = await fetch(`${baseUrl}/api/solo/guess`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: solo.sessionId, roundIndex: 0, lat: 40.0, lng: 20.0 }),
    }).then((r) => r.json());
    assert.equal(soloGuess.bonusMultiplier, 1.25);
    assert.ok(soloGuess.answer?.birthplace?.city);

    // Async challenge create & fetch
    const challenge = await fetch(`${baseUrl}/api/challenge/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'hollywood', faceOnly: false, creatorNickname: 'Tester', creatorScore: 18500 }),
    }).then((r) => r.json());
    assert.equal(challenge.code.length, 6);
    const fetchedChallenge = await fetch(`${baseUrl}/api/challenge/${challenge.code}`).then((r) => r.json());
    assert.equal(fetchedChallenge.rounds.length, 5);
    assert.equal(fetchedChallenge.creatorScore, 18500);

    // Credits endpoint
    const credits = await fetch(`${baseUrl}/api/credits`).then((r) => r.json());
    assert.ok(Array.isArray(credits.credits) && credits.credits.length >= 50);
    console.log('   PASS');

    console.log('3b) Daily leaderboard is server-authoritative (no client score forgery)');
    // Mint a server-signed anonymous identity for the honest player.
    const honestIdent = await fetch(`${baseUrl}/api/identity`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }).then((r) => r.json());
    assert.ok(typeof honestIdent.playerId === 'string' && honestIdent.playerId.length > 0);
    assert.ok(typeof honestIdent.playerToken === 'string' && honestIdent.playerToken.includes('.'));

    const dailyPlay = await fetch(`${baseUrl}/api/daily`).then((r) => r.json());
    assert.ok(typeof dailyPlay.playToken === 'string' && dailyPlay.playToken.length > 0);
    // Submitting WITHOUT playing any round must be rejected (no forged entry).
    const noPlay = await fetch(`${baseUrl}/api/daily/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: honestIdent.playerId, playerToken: honestIdent.playerToken, nickname: 'HACKER', dateKey: dailyPlay.dateKey, playToken: dailyPlay.playToken }),
    });
    assert.equal(noPlay.status, 400);
    // Submitting with a bogus (never-issued) play token must be rejected.
    const bogus = await fetch(`${baseUrl}/api/daily/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: honestIdent.playerId, playerToken: honestIdent.playerToken, nickname: 'HACKER', dateKey: dailyPlay.dateKey, playToken: '00000000-0000-4000-8000-000000000000' }),
    });
    assert.equal(bogus.status, 400);
    // Play one real round at distance 0 (= a 5000 bullseye), then submit.
    const r0 = await fetch(`${baseUrl}/api/daily/guess`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dateKey: dailyPlay.dateKey, set: 1, roundIndex: 0, lat: 0, lng: 0, playToken: dailyPlay.playToken }),
    }).then((r) => r.json());
    const exactGuess = await fetch(`${baseUrl}/api/daily/guess`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dateKey: dailyPlay.dateKey, set: 1, roundIndex: 0, lat: r0.answer.birthplace.lat, lng: r0.answer.birthplace.lng, playToken: dailyPlay.playToken }),
    }).then((r) => r.json());
    // Submitting with a FORGED / mismatched identity token must be rejected (401),
    // so a client cannot post a score under an id it was not issued.
    const forgedId = await fetch(`${baseUrl}/api/daily/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: 'victim-id', playerToken: 'victim-id.not-a-real-signature', nickname: 'Spoofer', dateKey: dailyPlay.dateKey, playToken: dailyPlay.playToken }),
    });
    assert.equal(forgedId.status, 401, 'Forged player identity must be rejected on daily submit');
    // Honest, signed identity is accepted. Second guess on the same round is
    // ignored (first write wins): total stays r0's score.
    const submitted = await fetch(`${baseUrl}/api/daily/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: honestIdent.playerId, playerToken: honestIdent.playerToken, nickname: 'Fair', dateKey: dailyPlay.dateKey, playToken: dailyPlay.playToken }),
    }).then((r) => r.json());
    assert.equal(submitted.error, 'Finish every round first');
    assert.equal(exactGuess.score, r0.score, 'The first guess of a round is final');
    for (let i = 1; i < 5; i++) {
      await fetch(`${baseUrl}/api/daily/guess`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roundIndex: i, timedOut: true, playToken: dailyPlay.playToken }),
      });
    }
    const done = await fetch(`${baseUrl}/api/daily/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: honestIdent.playerId, playerToken: honestIdent.playerToken, nickname: 'Fair', playToken: dailyPlay.playToken, totalScore: 99999 }),
    }).then((r) => r.json());
    assert.equal(done.totalScore, r0.score, 'The total comes from the server, not the client');
    assert.ok(exactGuess.answer?.birthplace?.city);
    console.log('   PASS');

    console.log('4) Socket.io 1v1 private room duel test (requires signed identity)');
    // Mint signed identities for both duelists.
    const [identA, identB] = await Promise.all([
      fetch(`${baseUrl}/api/identity`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.json()),
      fetch(`${baseUrl}/api/identity`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.json()),
    ]);

    const c1 = createClient(baseUrl, { transports: ['websocket'] });
    const c2 = createClient(baseUrl, { transports: ['websocket'] });
    await Promise.all([waitForEvent(c1, 'connect'), waitForEvent(c2, 'connect')]);

    // A duel action with a forged/missing identity token is rejected outright.
    const forgedErrP = waitForEvent<any>(c1, 'duel:error', 3000);
    c1.emit('duel:create_room', { playerId: 'victim', playerToken: 'victim.bogus', nickname: 'Spoofer', category: 'all', faceOnly: false });
    const forgedErr = await forgedErrP;
    assert.equal(forgedErr.code, 'INVALID_IDENTITY', 'Forged duel identity must be rejected');

    const roomCreatedP = waitForEvent<any>(c1, 'duel:room_created');
    c1.emit('duel:create_room', { playerId: identA.playerId, playerToken: identA.playerToken, nickname: 'Alice', category: 'all', faceOnly: false });
    const roomCreated = await roomCreatedP;
    assert.equal(roomCreated.roomCode.length, 6);

    const start1P = waitForEvent<any>(c1, 'duel:match_started');
    const round1P = waitForEvent<any>(c1, 'duel:round_start');
    const start2P = waitForEvent<any>(c2, 'duel:match_started');
    const round2P = waitForEvent<any>(c2, 'duel:round_start');

    c2.emit('duel:join_room', { roomCode: roomCreated.roomCode, playerId: identB.playerId, playerToken: identB.playerToken, nickname: 'Bob' });
    const [m1, m2, r1, r2] = await Promise.all([start1P, start2P, round1P, round2P]);
    assert.equal(m1.players.length, 2);
    assert.equal(m2.roomCode, roomCreated.roomCode);
    assert.equal(r1.roundNumber, 1);
    assert.equal(r2.prompt.id, r1.prompt.id);

    const roundResult1P = waitForEvent<any>(c1, 'duel:round_result');
    const roundResult2P = waitForEvent<any>(c2, 'duel:round_result');
    c1.emit('duel:submit_guess', { lat: 48.85, lng: 2.35 });
    c2.emit('duel:submit_guess', { lat: -33.86, lng: 151.2 });
    const [rr1, rr2] = await Promise.all([roundResult1P, roundResult2P]);
    assert.ok(rr1.answer?.birthplace?.city);
    assert.equal(rr1.results.length, 2);
    assert.equal(rr2.damageDealt, rr1.damageDealt);

    c1.disconnect();
    c2.disconnect();
    console.log('   PASS');

    console.log('5) Socket.io Quick Matchmaking Ghost fallback test');
    const c3 = createClient(baseUrl, { transports: ['websocket'] });
    await waitForEvent(c3, 'connect');
    const identC = await fetch(`${baseUrl}/api/identity`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.json());
    const ghostStartP = waitForEvent<any>(c3, 'duel:match_started', 3000);
    c3.emit('duel:queue', { playerId: identC.playerId, playerToken: identC.playerToken, nickname: 'SoloQ', category: 'football', faceOnly: true });
    const ghostMatch = await ghostStartP;
    assert.equal(ghostMatch.players.length, 2);
    assert.ok(ghostMatch.players.some((p: any) => p.isGhost === true));
    c3.disconnect();
    console.log('   PASS');

    console.log('\nALL SERVER TESTS PASSED!');
  } finally {
    await srv.shutdown();
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
