import type { SeenPeople } from './seen.js';
import crypto from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import type { CategoryFilter } from '../types.js';
import type { Identity } from './identity.js';
import { cleanText, finiteNumber, onSafe, runSafe } from './safe.js';
import { type DuelAnswer, type DuelTurn, type DuelTurns, type TurnScore, isSoundMode, isSpecialMode } from './duelTurns.js';
import { isOrigin } from './categories.js';

/**
 * Party room: 2-10 people, one link, everybody guesses at the same time, in any game mode.
 * With `survival` on, everybody has three lives and the last one standing wins.
 * After every change each member gets the whole public state, so a reconnecting
 * or late client needs no special handling. Nothing here touches the ELO ladder.
 */
export const PARTY_MAX_PLAYERS = 10;
const MAX_PARTIES = 1000;
const ROUND_OPTIONS = [5, 10, 15];
const SECONDS_OPTIONS = [15, 30, 45];
const RESULT_MS = 9_000;
const SLACK_MS = 1_200;
/** How long a seat is kept after the connection drops during a game. */
const GRACE_MS = 3 * 60 * 1000;
/** Before a game people leave the browser to send the link, and phones cut the connection then. */
const LOBBY_GRACE_MS = 30 * 60 * 1000;
const IDLE_MS = 30 * 60 * 1000;
const LIVES = 3;
/** Recordings and videos need time to load and be heard. */
const MIN_SOUND_SECONDS = 30;
/** Videos that do not open for a member: swaps per game, and how long into a round. */
const MAX_SWAPS = 3;
const SWAP_WINDOW_MS = 15_000;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface Member {
  playerId: string;
  nickname: string;
  socketId: string | null;
  score: number;
  guess: DuelAnswer | null;
  guessedMs: number;
  last: TurnScore | null;
  /** Survival rooms only; 0 = watching. */
  lives: number;
  /** The round that took the last life, so later is better. -1 = came in after the start. */
  outRound: number;
  graceTimer: NodeJS.Timeout | null;
}

interface Party {
  code: string;
  hostId: string;
  category: CategoryFilter;
  faceOnly: boolean;
  survival: boolean;
  totalRounds: number;
  seconds: number;
  phase: 'lobby' | 'playing' | 'result' | 'over';
  members: Member[];
  kicked: Set<string>;
  deck: DuelTurn[];
  round: number;
  deadline: number;
  /** What the open round shows. Kept, because building it again would change its links. */
  shown: Record<string, unknown>;
  openedAt: number;
  swaps: number;
  /** Videos that did not open; they must not come back. */
  broken?: DuelTurn[];
  timer: NodeJS.Timeout | null;
  touchedAt: number;
}

const oneOf = <T>(list: readonly T[], raw: unknown, fallback: T): T =>
  list.includes(raw as T) ? (raw as T) : fallback;

export class PartyManager {
  private parties = new Map<string, Party>();
  private socketParty = new Map<string, string>();

  constructor(
    private io: Server,
    private turns: DuelTurns,
    private identity: Identity,
    private seen: SeenPeople
  ) {
    setInterval(() => {
      for (const p of this.parties.values()) if (Date.now() - p.touchedAt > IDLE_MS) this.close(p, 'IDLE');
    }, 60_000).unref();
  }

  register(socket: Socket): void {
    onSafe(socket, 'party:create', (p) => this.create(socket, p));
    onSafe(socket, 'party:join', (p) => this.join(socket, p));
    onSafe(socket, 'party:settings', (p) => this.settings(socket, p));
    onSafe(socket, 'party:start', () => this.start(socket));
    onSafe(socket, 'party:guess', (p) => this.guess(socket, p));
    onSafe(socket, 'party:swap', (p) => this.swap(socket, p));
    onSafe(socket, 'party:next', () => this.next(socket));
    onSafe(socket, 'party:kick', (p) => this.kick(socket, p));
    socket.on('party:leave', () => runSafe('party:leave', () => this.leave(socket)));
    socket.on('disconnect', () => runSafe('party:disconnect', () => this.dropped(socket)));
  }

  private fail(socket: Socket, code: string): void {
    socket.emit('party:error', { code });
  }

  private auth(socket: Socket, p: Record<string, unknown>): { playerId: string; nickname: string } | null {
    if (!this.identity.verify(p.playerId, p.playerToken)) {
      this.fail(socket, 'INVALID_IDENTITY');
      return null;
    }
    return { playerId: p.playerId as string, nickname: cleanText(p.nickname, 20) || 'Player' };
  }

  private find(socket: Socket): { party: Party; me: Member } | null {
    const party = this.parties.get(this.socketParty.get(socket.id) ?? '');
    const me = party?.members.find((m) => m.socketId === socket.id);
    if (!party || !me) return null;
    party.touchedAt = Date.now();
    return { party, me };
  }

  private findAsHost(socket: Socket): Party | null {
    const f = this.find(socket);
    return f && this.hostOf(f.party) === f.me.playerId ? f.party : null;
  }

  /** While the host is away the first person still here can start, so nobody is stuck. */
  private hostOf(party: Party): string {
    const here = (m: Member) => m.socketId !== null;
    const host = party.members.find((m) => m.playerId === party.hostId);
    return (host && here(host) ? host : party.members.find(here) ?? host)?.playerId ?? party.hostId;
  }

  private inGame(party: Party): boolean {
    return party.phase === 'playing' || party.phase === 'result';
  }

  private create(socket: Socket, p: Record<string, unknown>): void {
    const who = this.auth(socket, p);
    if (!who) return;
    this.leave(socket);
    if (this.parties.size >= MAX_PARTIES) {
      const empty = [...this.parties.values()].filter((x) => !x.members.some((m) => m.socketId)).sort((a, b) => a.touchedAt - b.touchedAt)[0];
      if (!empty) return this.fail(socket, 'BUSY');
      this.close(empty);
    }
    let code = '';
    do {
      code = Array.from({ length: 6 }, () => ALPHABET[crypto.randomInt(0, ALPHABET.length)]).join('');
    } while (this.parties.has(code));
    const party: Party = {
      code,
      hostId: who.playerId,
      category: 'all',
      faceOnly: false,
      survival: false,
      totalRounds: 5,
      seconds: 30,
      phase: 'lobby',
      members: [],
      kicked: new Set(),
      deck: [],
      round: 0,
      deadline: 0,
      shown: {},
      openedAt: 0,
      swaps: 0,
      timer: null,
      touchedAt: Date.now(),
    };
    this.applySettings(party, p);
    this.parties.set(code, party);
    this.seat(socket, party, who);
  }

  private join(socket: Socket, p: Record<string, unknown>): void {
    const who = this.auth(socket, p);
    if (!who) return;
    const code = typeof p.code === 'string' ? p.code.slice(0, 12).trim().toUpperCase() : '';
    const party = this.parties.get(code);
    if (!party) return this.fail(socket, 'NOT_FOUND');
    if (party.kicked.has(who.playerId)) return this.fail(socket, 'KICKED');
    const known = party.members.find((m) => m.playerId === who.playerId);
    if (!known && party.members.length >= PARTY_MAX_PLAYERS) {
      const away = this.inGame(party) ? undefined : party.members.find((m) => !m.socketId && m.playerId !== party.hostId);
      if (!away) return this.fail(socket, 'FULL');
      this.remove(party, away);
    }
    if (this.socketParty.get(socket.id) !== code) this.leave(socket);
    this.seat(socket, party, who);
  }

  /** Add a new member, or give a returning one their seat and score back. */
  private seat(socket: Socket, party: Party, who: { playerId: string; nickname: string }): void {
    let m = party.members.find((x) => x.playerId === who.playerId);
    if (m) {
      if (m.graceTimer) clearTimeout(m.graceTimer);
      m.graceTimer = null;
      if (m.socketId && m.socketId !== socket.id) {
        const old = this.io.sockets.sockets.get(m.socketId);
        this.socketParty.delete(m.socketId);
        void old?.leave(this.channel(party));
        old?.emit('party:error', { code: 'OPENED_ELSEWHERE' });
      }
      m.socketId = socket.id;
      m.nickname = who.nickname;
    } else {
      m = {
        ...who,
        socketId: socket.id,
        score: 0,
        guess: null,
        guessedMs: 0,
        last: null,
        // Joining a survival game halfway means watching until the next one.
        lives: 0,
        outRound: party.phase === 'playing' || party.phase === 'result' ? -1 : 0,
        graceTimer: null,
      };
      party.members.push(m);
    }
    party.touchedAt = Date.now();
    this.socketParty.set(socket.id, party.code);
    void socket.join(this.channel(party));
    this.broadcast(party);
  }

  private applySettings(party: Party, p: Record<string, unknown>): void {
    party.category = this.turns.parseOrNull(p.category) ?? party.category;
    party.totalRounds = oneOf(ROUND_OPTIONS, p.totalRounds, party.totalRounds);
    party.seconds = oneOf(SECONDS_OPTIONS, p.seconds, party.seconds);
    if (typeof p.faceOnly === 'boolean') party.faceOnly = p.faceOnly;
    if (typeof p.survival === 'boolean') party.survival = p.survival;
    if (isOrigin(party.category) || isSpecialMode(party.category)) party.faceOnly = false;
    if (isSoundMode(party.category)) party.seconds = Math.max(MIN_SOUND_SECONDS, party.seconds);
  }

  private settings(socket: Socket, p: Record<string, unknown>): void {
    const party = this.findAsHost(socket);
    if (!party || (party.phase !== 'lobby' && party.phase !== 'over')) return;
    this.applySettings(party, p);
    this.broadcast(party);
  }

  private async start(socket: Socket): Promise<void> {
    const ready = () => {
      const p = this.findAsHost(socket);
      return p && (p.phase === 'lobby' || p.phase === 'over') ? p : null;
    };
    const waiting = ready();
    if (!waiting) return;
    await this.seen.load(waiting.members.map((m) => m.playerId));
    const party = ready(); // a second tap may have started it meanwhile
    if (!party) return;
    if (party.members.filter((m) => m.socketId).length < 2) return this.fail(socket, 'NEED_PLAYERS');
    party.deck = this.turns.deck(party.category, this.seen.of(party.members.map((m) => m.playerId)), party.totalRounds);
    party.swaps = 0;
    party.broken = [];
    party.round = -1;
    for (const m of party.members) {
      m.score = 0;
      m.lives = party.survival ? LIVES : 0;
      m.outRound = 0;
    }
    this.openRound(party);
  }

  private openRound(party: Party): void {
    if (party.timer) clearTimeout(party.timer);
    party.timer = null;
    party.round += 1;
    const decided = party.survival && party.round > 0 && party.members.filter((m) => m.lives > 0).length < 2;
    if (party.round >= party.deck.length || decided) {
      party.phase = 'over';
      this.broadcast(party);
      return;
    }
    this.play(party);
  }

  /** Shows the current round with a full clock. */
  private play(party: Party): void {
    if (party.timer) clearTimeout(party.timer);
    const turn = party.deck[party.round];
    party.phase = 'playing';
    if (!isSoundMode(party.category)) this.seen.mark(party.members.filter((m) => m.socketId).map((m) => m.playerId), [turn.id]);
    party.shown = turn.show(party.faceOnly);
    party.openedAt = Date.now();
    party.deadline = Date.now() + party.seconds * 1000;
    for (const m of party.members) {
      m.guess = null;
      m.last = null;
    }
    party.timer = setTimeout(
      () => runSafe('party:timeout', () => this.closeRound(party)),
      party.seconds * 1000 + SLACK_MS
    );
    this.broadcast(party);
  }

  private guess(socket: Socket, p: Record<string, unknown>): void {
    const f = this.find(socket);
    // The round index stops a late click from landing on the next face.
    if (!f || f.party.phase !== 'playing' || f.me.guess || p.round !== f.party.round) return;
    if (!this.plays(f.party, f.me)) return;
    if (f.party.deck[f.party.round].answerBy === 'choice') {
      const choice = p.choice;
      if (typeof choice !== 'number' || !Number.isInteger(choice) || choice < 0 || choice > 3) return;
      f.me.guess = { choice };
    } else {
      const lat = finiteNumber(p.lat);
      const lng = finiteNumber(p.lng);
      if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return;
      f.me.guess = { lat, lng };
    }
    f.me.guessedMs = Date.now() - f.party.openedAt;
    if (!this.closeIfAllIn(f.party)) this.broadcast(f.party);
  }

  /** In a survival game people without lives only watch. */
  private plays(party: Party, m: Member): boolean {
    return !party.survival || m.lives > 0;
  }

  /** The video is blocked or gone for a member: everybody gets another one. */
  private swap(socket: Socket, p: Record<string, unknown>): void {
    const party = this.find(socket)?.party;
    if (!party || party.phase !== 'playing' || p.round !== party.round || party.swaps >= MAX_SWAPS) return;
    if (Date.now() - party.openedAt > SWAP_WINDOW_MS || party.members.some((m) => m.guess)) return;
    const broken = party.broken ?? [];
    const spare = this.turns.spare(party.category, [...party.deck, ...broken]);
    if (!spare) return;
    party.swaps += 1;
    party.broken = [...broken, party.deck[party.round]];
    party.deck[party.round] = spare;
    this.play(party);
  }

  private closeIfAllIn(party: Party): boolean {
    const here = party.members.filter((m) => m.socketId && this.plays(party, m));
    if (party.phase !== 'playing' || here.length === 0 || !here.every((m) => m.guess)) return false;
    this.closeRound(party);
    return true;
  }

  private closeRound(party: Party): void {
    if (party.phase !== 'playing') return;
    if (party.timer) clearTimeout(party.timer);
    const turn = party.deck[party.round];
    for (const m of party.members) {
      if (m.guess) {
        // Speed bonuses are written for the turn's own length; the room may use another one.
        m.last = turn.score(m.guess, (m.guessedMs / party.seconds) * turn.durationSec);
        m.score += m.last.score;
      }
      if (!party.survival || m.lives === 0) continue;
      const safe = m.last !== null && (m.last.correct ?? (m.last.distanceKm !== null && m.last.distanceKm <= (turn.hitKm ?? 0)));
      if (safe) continue;
      m.lives -= 1;
      if (m.lives === 0) m.outRound = party.round;
    }
    party.phase = 'result';
    party.deadline = Date.now() + RESULT_MS;
    party.timer = setTimeout(() => runSafe('party:advance', () => this.openRound(party)), RESULT_MS);
    this.broadcast(party);
  }

  private next(socket: Socket): void {
    const party = this.findAsHost(socket);
    if (party?.phase === 'result') this.openRound(party);
  }

  private kick(socket: Socket, p: Record<string, unknown>): void {
    const party = this.findAsHost(socket);
    const target = party?.members.find((m) => m.playerId === p.playerId);
    if (!party || !target || target.playerId === party.hostId) return;
    party.kicked.add(target.playerId);
    if (target.socketId) this.io.sockets.sockets.get(target.socketId)?.emit('party:error', { code: 'KICKED' });
    this.remove(party, target);
  }

  private leave(socket: Socket): void {
    const party = this.parties.get(this.socketParty.get(socket.id) ?? '');
    this.socketParty.delete(socket.id);
    const me = party?.members.find((m) => m.socketId === socket.id);
    if (party && me) this.remove(party, me);
  }

  private dropped(socket: Socket): void {
    const party = this.parties.get(this.socketParty.get(socket.id) ?? '');
    this.socketParty.delete(socket.id);
    const me = party?.members.find((m) => m.socketId === socket.id);
    if (!party || !me) return;
    me.socketId = null;
    me.graceTimer = setTimeout(() => runSafe('party:grace', () => this.remove(party, me)), this.inGame(party) ? GRACE_MS : LOBBY_GRACE_MS);
    if (!this.closeIfAllIn(party)) this.broadcast(party);
  }

  private remove(party: Party, m: Member): void {
    if (m.graceTimer) clearTimeout(m.graceTimer);
    if (m.socketId) {
      this.socketParty.delete(m.socketId);
      void this.io.sockets.sockets.get(m.socketId)?.leave(this.channel(party));
    }
    party.members = party.members.filter((x) => x !== m);
    if (party.members.length === 0) return this.close(party);
    if (party.hostId === m.playerId) {
      party.hostId = (party.members.find((x) => x.socketId) ?? party.members[0]).playerId;
    }
    if (!this.closeIfAllIn(party)) this.broadcast(party);
  }

  private close(party: Party, reason?: string): void {
    if (party.timer) clearTimeout(party.timer);
    for (const m of party.members) {
      if (m.graceTimer) clearTimeout(m.graceTimer);
      if (m.socketId) this.socketParty.delete(m.socketId);
    }
    if (reason) this.io.to(this.channel(party)).emit('party:error', { code: reason });
    this.io.in(this.channel(party)).socketsLeave(this.channel(party));
    this.parties.delete(party.code);
  }

  private channel(party: Party): string {
    return `party:${party.code}`;
  }

  private broadcast(party: Party): void {
    const showing = party.phase === 'result';
    const open = showing || party.phase === 'playing';
    const reveal = showing ? party.deck[party.round].reveal() : null;
    this.io.to(this.channel(party)).emit('party:state', {
      code: party.code,
      phase: party.phase,
      hostId: this.hostOf(party),
      category: party.category,
      faceOnly: party.faceOnly,
      survival: party.survival,
      totalRounds: party.deck.length || party.totalRounds,
      roundsSetting: party.totalRounds,
      seconds: party.seconds,
      maxPlayers: PARTY_MAX_PLAYERS,
      round: party.round,
      // Remaining time, not a timestamp: client clocks are often wrong.
      msLeft: open ? Math.max(0, party.deadline - Date.now()) : 0,
      // Exactly one of prompt, voiceUrl, clip and who is set while a round is on screen.
      prompt: null,
      ...(open ? party.shown : {}),
      answer: reveal?.answer ?? null,
      reveal,
      players: party.members.map((m) => ({
        id: m.playerId,
        nickname: m.nickname,
        score: m.score,
        connected: m.socketId !== null,
        locked: m.guess !== null,
        // Where others clicked stays secret until the round is over.
        lastScore: showing ? m.last?.score ?? 0 : 0,
        lastDistanceKm: showing ? m.last?.distanceKm ?? null : null,
        correct: showing ? m.last?.correct ?? null : null,
        spot: showing ? m.last?.spot ?? null : null,
        guess: showing && m.guess && 'lat' in m.guess ? m.guess : null,
        choice: showing && m.guess && 'choice' in m.guess ? m.guess.choice : null,
        lives: party.survival ? m.lives : null,
        outRound: party.survival ? m.outRound : 0,
      })),
    });
  }
}
