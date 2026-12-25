import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { type Boot, boot, next } from './helpers.js';

// People send the invite from another app; the phone cuts the connection meanwhile.
let b: Boot;
before(async () => { b = await boot(150); });
after(() => b.close());
const state = (s: any, ok: (d: any) => boolean = () => true) => next<any>(s, 'party:state', 5000, ok);

test('party: the room stays when its only member drops, a friend can come in, the host gets it back', async () => {
  const [p0, p1] = [await b.player('A'), await b.player('B')];
  const a = await b.connect();
  const made = state(a);
  a.emit('party:create', { ...p0 });
  const { code } = await made;
  a.disconnect();
  await new Promise((r) => setTimeout(r, 100));

  const c = await b.connect();
  const joined = state(c);
  c.emit('party:join', { ...p1, code });
  const alone = await joined;
  assert.equal(alone.players.length, 2);
  assert.equal(alone.hostId, p1.playerId); // somebody present can always act
  const need = next<any>(c, 'party:error');
  c.emit('party:start');
  assert.equal((await need).code, 'NEED_PLAYERS');

  const a2 = await b.connect();
  const both = state(c, (d) => d.players.every((p: any) => p.connected));
  a2.emit('party:join', { ...p0, code });
  assert.equal((await both).hostId, p0.playerId);
  const playing = state(c, (d) => d.phase === 'playing');
  a2.emit('party:start');
  await playing;
});

test('party: when the host is away the others can start', async () => {
  const ps = await Promise.all(['A', 'B', 'C'].map((n) => b.player(n)));
  const [x, y, z] = await Promise.all(ps.map(() => b.connect()));
  const made = state(x);
  x.emit('party:create', { ...ps[0] });
  const { code } = await made;
  const three = state(x, (d) => d.players.length === 3);
  y.emit('party:join', { ...ps[1], code });
  z.emit('party:join', { ...ps[2], code });
  await three;
  const moved = state(y, (d) => d.hostId !== ps[0].playerId);
  x.disconnect();
  const hostId = (await moved).hostId;
  const playing = state(y, (d) => d.phase === 'playing');
  (hostId === ps[1].playerId ? y : z).emit('party:start');
  await playing;
});

test('duel: a friend room waits for its creator, then the match starts', async () => {
  const [p0, p1, p2] = [await b.player('A'), await b.player('B'), await b.player('C')];
  const a = await b.connect();
  const made = next<any>(a, 'duel:room_created');
  a.emit('duel:create_room', { ...p0, category: 'who' });
  const { roomCode } = await made;
  a.disconnect();
  await new Promise((r) => setTimeout(r, 100));
  const c = await b.connect();
  const away = next<any>(c, 'duel:error');
  const join = { ...p1, roomCode, allModes: true, clips: true };
  c.emit('duel:join_room', join);
  assert.equal((await away).code, 'HOST_AWAY');

  const x = await b.connect();
  const no = next<any>(x, 'duel:error');
  x.emit('duel:resume', { ...p2, roomCode });
  assert.equal((await no).code, 'RESUME_FAILED'); // nobody else can take the room over

  const a2 = await b.connect();
  const again = next<any>(a2, 'duel:room_created');
  a2.emit('duel:resume', { ...p0, roomCode });
  assert.equal((await again).roomCode, roomCode);
  const go = [next<any>(a2, 'duel:round_start'), next<any>(c, 'duel:round_start')];
  c.emit('duel:join_room', join);
  await Promise.all(go);

  // Back on another network before the old connection was noticed as dead.
  const a3 = await b.connect();
  const round = next<any>(a3, 'duel:round_start');
  a3.emit('duel:resume', { ...p0, roomCode });
  assert.equal((await round).roundNumber, 1);
});

test('duel: leaving on purpose still closes the waiting room', async () => {
  const [p0, p1] = [await b.player('A'), await b.player('B')];
  const [a, c] = [await b.connect(), await b.connect()];
  const made = next<any>(a, 'duel:room_created');
  a.emit('duel:create_room', { ...p0 });
  const { roomCode } = await made;
  a.emit('duel:leave');
  await new Promise((r) => setTimeout(r, 50));
  const e = next<any>(c, 'duel:error');
  c.emit('duel:join_room', { ...p1, roomCode });
  assert.equal((await e).code, 'ROOM_NOT_FOUND');
});
