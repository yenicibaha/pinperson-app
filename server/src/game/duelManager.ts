import crypto from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import type { DataStore } from '../db/store.js';
import type { CategoryFilter, GhostGuessRecord } from '../types.js';
import type { Identity } from './identity.js';
import { cleanText, finiteNumber, onSafe, runSafe } from './safe.js';
import {
  INITIAL_DUEL_HP,
  MAX_DUEL_ROUNDS,
  computeEloDelta,
  damageMultiplierForRound,
} from './scoring.js';
import { isOrigin } from './categories.js';
import type { SeenPeople } from './seen.js';
import { type DuelAnswer, type DuelTurn, type DuelTurns, canReplay, clampLat, duelKind, isNewerMode, isSoundMode, isSpecialMode, wrapLng } from './duelTurns.js';

interface DuelPlayer {
  socketId: string | null; // null for Ghost opponent
  playerId: string;
  nickname: string;
  isGhost: boolean;
  hp: number;
  elo: number;
  totalScore: number;
  totalDistanceKm: number;
  roundsWon: number;
  currentGuess: { answer: DuelAnswer; elapsedMs: number } | null;
  lockedIn: boolean;
  readyForNext: boolean;
  recordedGuesses: GhostGuessRecord[];
  graceTimer: NodeJS.Timeout | null; // running while a dropped connection may still return
  wantsRematch: boolean;
  swaps: number; // videos replaced because they did not open for this player
}

interface DuelRoom {
  code: string;
  category: CategoryFilter;
  faceOnly: boolean;
  isPrivate: boolean;
  status: 'waiting' | 'playing' | 'between_rounds' | 'finished';
  players: [DuelPlayer] | [DuelPlayer, DuelPlayer];
  deck: DuelTurn[];
  roundIndex: number;
  roundStartedAt: number;
  roundTimer: NodeJS.Timeout | null;
  nextRoundTimer: NodeJS.Timeout | null;
  ghostTimer: NodeJS.Timeout | null;
  /** A recorded run of a real player, replayed for the ghost; null = plain bot. */
  broken?: DuelTurn[]; // videos that did not open; they must not come back
  ghostRun: GhostGuessRecord[] | null;
  settled: boolean;
}

interface QueueEntry {
  socketId: string;
  playerId: string;
  nickname: string;
  category: CategoryFilter;
  faceOnly: boolean;
  joinedAt: number;
  ghostTimer: NodeJS.Timeout;
}

/** How long a dropped connection may take to come back before it counts as leaving. */
const RECONNECT_GRACE_MS = 12_000;
/** Friends often switch to a chat app and back; nobody's rating is at stake. */
const FRIEND_GRACE_MS = 45_000;
/** A room waiting for the friend outlives its creator's connection, or the link they are sending would be dead. */
const WAITING_GRACE_MS = 30 * 60 * 1000;
/** A video that does not open can be replaced this often per player, early in the round. */
const MAX_SWAPS = 2;
const SWAP_WINDOW_MS = 15_000;
const REMATCH_WINDOW_MS = 120_000;
const ROUND_SLACK_MS = 1_200; // lets a pin sent exactly at zero still arrive
const MAX_ROOMS = 5_000;

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PLAYER_HANDLES = [
  'kerem_34',
  'mert.k',
  'alex_ldn',
  'sofia.m',
  'diego_9',
  'luca.v',
  'emirhan',
  'chloe_p',
  'tomas.b',
  'yusuf_06',
  'noah.de',
  'elena_es',
];

function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_ALPHABET[crypto.randomInt(0, ROOM_ALPHABET.length)];
  }
  return code;
}

function newPlayer(
  init: Pick<DuelPlayer, 'socketId' | 'playerId' | 'nickname' | 'isGhost' | 'elo'>
): DuelPlayer {
  return {
    ...init,
    hp: INITIAL_DUEL_HP,
    totalScore: 0,
    totalDistanceKm: 0,
    roundsWon: 0,
    currentGuess: null,
    lockedIn: false,
    readyForNext: false,
    recordedGuesses: [],
    graceTimer: null,
    wantsRematch: false,
    swaps: 0,
  };
}

export class DuelManager {
  private io: Server;
  private store: DataStore;
  private identity: Identity;
  private ghostWaitMs: number;

  private rooms = new Map<string, DuelRoom>();
  private socketToRoom = new Map<string, string>();
  private queue: QueueEntry[] = [];
  /** Sockets with a queue/create/join in flight; a second one is ignored. */
  private pending = new Set<string>();

  constructor(
    io: Server,
    store: DataStore,
    identity: Identity,
    private turns: DuelTurns,
    private seen: SeenPeople,
    ghostWaitMs = 5000
  ) {
    this.io = io;
    this.store = store;
    this.identity = identity;
    this.ghostWaitMs = ghostWaitMs;
  }

  /**
   * Any duel action that touches the ELO ladder must prove it owns its
   * `playerId`. Without a valid server-issued `playerToken`, a client could
   * queue/create/join as another player's id and manipulate their rating.
   */
  private authPlayer(socket: Socket, payload: any): string | null {
    const playerId = this.sanitizePlayerId(payload?.playerId, '');
    const token = typeof payload?.playerToken === 'string' ? payload.playerToken : '';
    if (!playerId || !this.identity.verify(playerId, token)) {
      socket.emit('duel:error', {
        code: 'INVALID_IDENTITY',
        message: 'Kimlik doğrulanamadı. Lütfen sayfayı yenileyin.',
      });
      return null;
    }
    return playerId;
  }

  register(socket: Socket): void {
    const exclusive = (fn: (p: Record<string, unknown>) => Promise<void>) =>
      async (p: Record<string, unknown>) => {
        if (this.pending.has(socket.id)) return;
        this.pending.add(socket.id);
        try {
          await fn(p);
        } finally {
          this.pending.delete(socket.id);
        }
      };
    onSafe(socket, 'duel:queue', exclusive((p) => this.handleQueue(socket, p)));
    onSafe(socket, 'duel:create_room', exclusive((p) => this.handleCreateRoom(socket, p)));
    onSafe(socket, 'duel:join_room', exclusive((p) => this.handleJoinRoom(socket, p)));
    onSafe(socket, 'duel:cancel_queue', () => this.handleCancelQueue(socket));
    onSafe(socket, 'duel:submit_guess', (p) => this.handleSubmitGuess(socket, p));
    onSafe(socket, 'duel:swap_video', (p) => this.handleSwapVideo(socket, p));
    onSafe(socket, 'duel:next_round', () => this.handleReadyNext(socket));
    onSafe(socket, 'duel:rematch', () => this.handleRematch(socket));
    onSafe(socket, 'duel:resume', (p) => this.handleResume(socket, p));
    socket.on('duel:leave', () => runSafe('duel:leave', () => this.handleLeave(socket)));
    socket.on('disconnect', () => runSafe('duel:disconnect', () => this.handleDisconnect(socket)));
  }

  private sanitizeNickname(raw: unknown): string {
    return cleanText(raw, 24) || 'Player';
  }

  private sanitizePlayerId(raw: unknown, fallback: string): string {
    const s = typeof raw === 'string' ? raw.trim().slice(0, 64) : '';
    return s || fallback;
  }

  private playerSummary(p: DuelPlayer) {
    return {
      id: p.playerId,
      nickname: p.nickname,
      isGhost: p.isGhost,
      connected: p.isGhost || p.socketId !== null,
      hp: p.hp,
      elo: p.elo,
      lockedIn: p.lockedIn,
      totalScore: p.totalScore,
    };
  }

  private clearTimers(room: DuelRoom): void {
    if (room.roundTimer) {
      clearTimeout(room.roundTimer);
      room.roundTimer = null;
    }
    if (room.nextRoundTimer) {
      clearTimeout(room.nextRoundTimer);
      room.nextRoundTimer = null;
    }
    if (room.ghostTimer) {
      clearTimeout(room.ghostTimer);
      room.ghostTimer = null;
    }
  }

  private removeFromQueue(socketId: string): void {
    const idx = this.queue.findIndex((q) => q.socketId === socketId);
    if (idx >= 0) {
      clearTimeout(this.queue[idx].ghostTimer);
      this.queue.splice(idx, 1);
    }
  }

  private handleCancelQueue(socket: Socket): void {
    this.removeFromQueue(socket.id);
    socket.emit('duel:queue_cancelled');
  }

  private async handleQueue(socket: Socket, payload: any): Promise<void> {
    const playerId = this.authPlayer(socket, payload);
    if (!playerId) return;

    this.handleLeave(socket);
    this.removeFromQueue(socket.id);

    const category = this.turns.parse(payload?.category);
    const faceOnly = Boolean(payload?.faceOnly) && !isOrigin(category) && !isSpecialMode(category);
    const nickname = this.sanitizeNickname(payload?.nickname);

    // Look for a waiting opponent with matching category & faceOnly
    const matchIdx = this.queue.findIndex(
      (q) =>
        q.category === category &&
        q.faceOnly === faceOnly &&
        q.socketId !== socket.id &&
        q.playerId !== playerId // two tabs of one player must not farm ELO
    );

    if (matchIdx >= 0) {
      const opponentEntry = this.queue.splice(matchIdx, 1)[0];
      clearTimeout(opponentEntry.ghostTimer);
      const opponentSocket = this.io.sockets.sockets.get(opponentEntry.socketId);
      if (opponentSocket) {
        await this.startRoomWithTwoHumans(
          opponentSocket,
          { playerId: opponentEntry.playerId, nickname: opponentEntry.nickname },
          socket,
          { playerId, nickname },
          category,
          faceOnly
        );
        return;
      }
    }

    socket.emit('duel:searching', {
      category,
      faceOnly,
      ghostWaitMs: this.ghostWaitMs,
    });

    const ghostTimer = setTimeout(() => {
      runSafe('duel:ghost', () => this.matchAnyoneOrGhost(socket.id));
    }, this.ghostWaitMs);

    this.queue.push({
      socketId: socket.id,
      playerId,
      nickname,
      category,
      faceOnly,
      joinedAt: Date.now(),
      ghostTimer,
    });
  }

  private async startRoomWithTwoHumans(
    s1: Socket,
    info1: { playerId: string; nickname: string },
    s2: Socket,
    info2: { playerId: string; nickname: string },
    category: CategoryFilter,
    faceOnly: boolean
  ): Promise<void> {
    const elo1 = await this.store.getOrCreateElo(info1.playerId, info1.nickname);
    const elo2 = await this.store.getOrCreateElo(info2.playerId, info2.nickname);
    await this.seen.load([info1.playerId, info2.playerId]);

    // Either side may have dropped while the ratings were loading.
    if (!s1.connected || !s2.connected) {
      for (const s of [s1, s2]) {
        if (s.connected) s.emit('duel:error', { code: 'OPPONENT_GONE', message: 'Rakip ayrıldı, tekrar ara.' });
      }
      return;
    }
    const code = this.uniqueCode();
    const deck = this.turns.deck(category, this.seen.of([info1.playerId, info2.playerId]));
    const p1 = newPlayer({ socketId: s1.id, playerId: info1.playerId, nickname: info1.nickname, isGhost: false, elo: elo1.elo });
    const p2 = newPlayer({ socketId: s2.id, playerId: info2.playerId, nickname: info2.nickname, isGhost: false, elo: elo2.elo });

    const room: DuelRoom = {
      code,
      category,
      faceOnly,
      isPrivate: false,
      status: 'playing',
      players: [p1, p2],
      deck,
      roundIndex: 0,
      roundStartedAt: Date.now(),
      roundTimer: null,
      nextRoundTimer: null,
      ghostTimer: null,
      ghostRun: null,
      settled: false,
    };

    this.rooms.set(code, room);
    this.socketToRoom.set(s1.id, code);
    this.socketToRoom.set(s2.id, code);
    void s1.join(code);
    void s2.join(code);

    this.emitMatchStarted(room);
    this.startRound(room);
  }

  /** Nobody picked exactly the same: a real player with another choice still comes before the ghost. */
  private async matchAnyoneOrGhost(socketId: string): Promise<void> {
    const me = this.queue.find((q) => q.socketId === socketId);
    const mySocket = this.io.sockets.sockets.get(socketId);
    if (me && mySocket) {
      const other = this.queue.find(
        (q) =>
          q.playerId !== me.playerId &&
          duelKind(q.category) === duelKind(me.category) &&
          this.io.sockets.sockets.has(q.socketId)
      );
      if (other) {
        const otherSocket = this.io.sockets.sockets.get(other.socketId)!;
        this.removeFromQueue(socketId);
        this.removeFromQueue(other.socketId);
        // `me` has waited longest (its timer fired first), so its choice is played.
        await this.startRoomWithTwoHumans(mySocket, me, otherSocket, other, me.category, me.faceOnly);
        return;
      }
    }
    await this.startGhostMatch(socketId);
  }

  private async startGhostMatch(socketId: string): Promise<void> {
    const idx = this.queue.findIndex((q) => q.socketId === socketId);
    if (idx < 0) return;
    const entry = this.queue.splice(idx, 1)[0];
    clearTimeout(entry.ghostTimer);

    const socket = this.io.sockets.sockets.get(socketId);
    if (!socket) return;

    const elo1 = await this.store.getOrCreateElo(entry.playerId, entry.nickname);
    await this.seen.load([entry.playerId]);
    const known = this.seen.of([entry.playerId]);
    const savedGhost = canReplay(entry.category)
      ? await this.store.getRandomGhostRun(entry.category, entry.faceOnly)
      : null;
    const ghostName = savedGhost?.faceOnly === entry.faceOnly
      ? savedGhost.nickname
      : PLAYER_HANDLES[Math.floor(Math.random() * PLAYER_HANDLES.length)];

    if (!socket.connected) return;

    const code = this.uniqueCode();
    // A real recorded run is replayed on the same faces it was played on.
    const recorded = savedGhost?.faceOnly === entry.faceOnly
      ? savedGhost.guesses.flatMap((g) => {
          const turn = this.turns.byRecordedId(g.celebrityId, entry.category);
          // Rounds about somebody this player already had are replaced below.
          return turn && !known.has(turn.id) ? [{ g, turn }] : [];
        }).slice(0, MAX_DUEL_ROUNDS)
      : [];
    const ghostRun = recorded.map((x) => x.g);
    const runDeck = recorded.map((x) => x.turn);
    const filler = this.turns.deck(entry.category, known).filter((t) => !runDeck.some((r) => r.id === t.id));
    const deck = [...runDeck, ...filler].slice(0, MAX_DUEL_ROUNDS);

    const human = newPlayer({
      socketId: socket.id,
      playerId: entry.playerId,
      nickname: entry.nickname,
      isGhost: false,
      elo: elo1.elo,
    });
    const ghost = newPlayer({
      socketId: null,
      playerId: `ghost-${code}`,
      nickname: ghostName,
      isGhost: true,
      elo: Math.max(850, Math.min(1200, elo1.elo + Math.floor(Math.random() * 80 - 40))),
    });

    const room: DuelRoom = {
      code,
      category: entry.category,
      faceOnly: entry.faceOnly,
      isPrivate: false,
      status: 'playing',
      players: [human, ghost],
      deck,
      roundIndex: 0,
      roundStartedAt: Date.now(),
      roundTimer: null,
      nextRoundTimer: null,
      ghostTimer: null,
      ghostRun: ghostRun.length > 0 ? ghostRun : null,
      settled: false,
    };

    this.rooms.set(code, room);
    this.socketToRoom.set(socket.id, code);
    void socket.join(code);

    this.emitMatchStarted(room);
    this.startRound(room);
  }

  private async handleCreateRoom(socket: Socket, payload: any): Promise<void> {
    const playerId = this.authPlayer(socket, payload);
    if (!playerId) return;

    this.handleLeave(socket);
    this.removeFromQueue(socket.id);

    const category = this.turns.parse(payload?.category);
    const faceOnly = Boolean(payload?.faceOnly) && !isOrigin(category) && !isSpecialMode(category);
    const nickname = this.sanitizeNickname(payload?.nickname);
    // Forgotten rooms: this player's earlier one, and the oldest abandoned one when there is no space left.
    const abandoned = [...this.rooms.values()].filter((x) => x.status === 'waiting' && x.players[0].socketId === null);
    for (const x of abandoned) if (x.players[0].playerId === playerId) this.cleanupRoom(x);
    if (this.rooms.size >= MAX_ROOMS && abandoned[0]) this.cleanupRoom(abandoned[0]);
    if (this.rooms.size >= MAX_ROOMS) {
      socket.emit('duel:error', { code: 'BUSY', message: 'Sunucu dolu, birazdan tekrar dene.' });
      return;
    }
    const elo = await this.store.getOrCreateElo(playerId, nickname);
    if (!socket.connected) return;

    const code = this.uniqueCode();
    const host = newPlayer({ socketId: socket.id, playerId, nickname, isGhost: false, elo: elo.elo });

    const room: DuelRoom = {
      code,
      category,
      faceOnly,
      isPrivate: true,
      status: 'waiting',
      players: [host],
      deck: this.turns.deck(category),
      roundIndex: 0,
      roundStartedAt: Date.now(),
      roundTimer: null,
      nextRoundTimer: null,
      ghostTimer: null,
      ghostRun: null,
      settled: false,
    };

    this.rooms.set(code, room);
    this.socketToRoom.set(socket.id, code);
    void socket.join(code);

    this.emitRoomCreated(socket, room);
  }

  private emitRoomCreated(socket: Socket, room: DuelRoom): void {
    socket.emit('duel:room_created', {
      roomCode: room.code,
      category: room.category,
      faceOnly: room.faceOnly,
      players: room.players.map((p) => this.playerSummary(p)),
    });
  }

  private async handleJoinRoom(socket: Socket, payload: any): Promise<void> {
    const playerId = this.authPlayer(socket, payload);
    if (!playerId) return;

    const code = typeof payload?.roomCode === 'string' ? payload.roomCode.trim().toUpperCase() : '';
    const nickname = this.sanitizeNickname(payload?.nickname);

    /** Checked again after the await: someone else may have taken the seat meanwhile. */
    const openRoom = (): DuelRoom | null => {
      const room = this.rooms.get(code);
      const fail = !room
        ? { code: 'ROOM_NOT_FOUND', message: 'Oda bulunamadı.' }
        : room.status !== 'waiting' || room.players.length >= 2
          ? { code: 'ROOM_FULL', message: 'Bu oda dolu veya oyun başlamış.' }
          : room.players[0].playerId === playerId
            ? { code: 'OWN_ROOM', message: 'Kendi odana rakip olarak giremezsin. Linki arkadaşına gönder.' }
            : (isSpecialMode(room.category) && !payload?.allModes) || (isNewerMode(room.category) && !payload?.clips)
              ? { code: 'UPDATE_APP', message: 'Bu oda yeni bir oyun modu kullanıyor. Uygulamayı güncelle.' }
              : room.players[0].socketId === null
                ? { code: 'HOST_AWAY', message: 'Arkadaşın şu an oyunda değil. Dönünce tekrar dene.' }
                : null;
      if (fail) socket.emit('duel:error', fail);
      return fail ? null : room!;
    };
    if (!openRoom()) return;
    const elo = await this.store.getOrCreateElo(playerId, nickname);
    const host = this.rooms.get(code)?.players[0].playerId;
    await this.seen.load(host ? [host, playerId] : [playerId]);
    if (!socket.connected) return;
    const room = openRoom();
    if (!room) return;

    this.handleLeave(socket);
    const guest = newPlayer({ socketId: socket.id, playerId, nickname, isGhost: false, elo: elo.elo });
    room.players = [room.players[0], guest];
    room.deck = this.turns.deck(room.category, this.seen.of(room.players.map((p) => p.playerId)));
    room.status = 'playing';
    this.socketToRoom.set(socket.id, code);
    void socket.join(code);

    this.emitMatchStarted(room);
    this.startRound(room);
  }

  private emitMatchStarted(room: DuelRoom): void {
    this.io.to(room.code).emit('duel:match_started', {
      roomCode: room.code,
      category: room.category,
      faceOnly: room.faceOnly,
      initialHp: INITIAL_DUEL_HP,
      maxRounds: room.deck.length,
      ghostKind: room.players.some((p) => p.isGhost) ? (room.ghostRun ? 'replay' : 'bot') : null,
      ranked: !room.isPrivate,
      players: room.players.map((p) => this.playerSummary(p)),
    });
  }

  private startRound(room: DuelRoom): void {
    this.clearTimers(room);
    if (room.players.length < 2) return;

    const turn = room.deck[room.roundIndex];
    if (!turn) {
      runSafe('duel:finish', () => this.finishMatch(room));
      return;
    }

    if (!isSoundMode(room.category)) this.seen.mark(room.players.filter((p) => !p.isGhost).map((p) => p.playerId), [turn.id]);
    room.status = 'playing';
    room.roundStartedAt = Date.now();
    for (const p of room.players) {
      p.currentGuess = null;
      p.lockedIn = false;
      p.readyForNext = false;
    }

    this.io.to(room.code).emit('duel:round_start', this.roundPayload(room));

    // Schedule ghost move if one player is a ghost
    const ghostPlayer = room.players.find((p) => p.isGhost);
    if (ghostPlayer) {
      const replay = room.ghostRun?.[room.roundIndex];
      const thinkMs = replay
        ? Math.max(800, Math.min(turn.durationSec * 1000 - 500, replay.elapsedMs))
        : 2500 + Math.floor(Math.random() * 5500);
      room.ghostTimer = setTimeout(() => {
        if (room.status !== 'playing' || ghostPlayer.lockedIn) return;
        ghostPlayer.currentGuess = {
          answer: replay ? { lat: replay.guessLat, lng: replay.guessLng } : turn.botAnswer(room.faceOnly),
          elapsedMs: thinkMs,
        };
        ghostPlayer.lockedIn = true;
        this.io.to(room.code).emit('duel:opponent_locked', {
          playerId: ghostPlayer.playerId,
        });
        if (room.players.every((p) => p.lockedIn)) {
          this.resolveRound(room);
        }
      }, thinkMs);
    }

    room.roundTimer = setTimeout(() => {
      if (room.status === 'playing') {
        this.resolveRound(room);
      }
    }, turn.durationSec * 1000 + ROUND_SLACK_MS);
  }

  private roundPayload(room: DuelRoom, resumedBy?: DuelPlayer) {
    const turn = room.deck[room.roundIndex];
    const leftSec = Math.max(
      1,
      Math.round(turn.durationSec - (Date.now() - room.roundStartedAt) / 1000)
    );
    return {
      roomCode: room.code,
      roundIndex: room.roundIndex,
      roundNumber: room.roundIndex + 1,
      multiplier: damageMultiplierForRound(room.roundIndex),
      durationSec: resumedBy ? leftSec : turn.durationSec,
      ...turn.show(room.faceOnly),
      players: room.players.map((p) => this.playerSummary(p)),
      resumed: Boolean(resumedBy),
      selfLocked: resumedBy?.lockedIn ?? false,
    };
  }

  private handleSubmitGuess(socket: Socket, payload: any): void {
    const code = this.socketToRoom.get(socket.id);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room || room.status !== 'playing' || room.players.length < 2) return;

    const player = room.players.find((p) => p.socketId === socket.id);
    if (!player || player.lockedIn) return;

    let answer: DuelAnswer;
    if (room.deck[room.roundIndex].answerBy === 'choice') {
      const choice = payload?.choice;
      if (!Number.isInteger(choice) || choice < 0 || choice > 3) return;
      answer = { choice };
    } else {
      const lat = finiteNumber(payload?.lat);
      const lng = finiteNumber(payload?.lng);
      if (lat === null || lng === null) return;
      answer = { lat: clampLat(lat), lng: wrapLng(lng) };
    }

    player.currentGuess = {
      answer,
      elapsedMs: Date.now() - room.roundStartedAt,
    };
    player.lockedIn = true;

    socket.to(code).emit('duel:opponent_locked', { playerId: player.playerId });

    if (room.players.every((p) => p.lockedIn)) {
      this.resolveRound(room);
    }
  }

  /** A video is blocked in one player's country or gone: both get another one, with a fresh clock. */
  private handleSwapVideo(socket: Socket, payload: any): void {
    const room = this.rooms.get(this.socketToRoom.get(socket.id) ?? '');
    const me = room?.players.find((p) => p.socketId === socket.id);
    if (!room || !me || room.status !== 'playing' || payload?.roundIndex !== room.roundIndex) return;
    if (me.swaps >= MAX_SWAPS || Date.now() - room.roundStartedAt > SWAP_WINDOW_MS) return;
    if (room.players.some((p) => !p.isGhost && p.lockedIn)) return;
    const broken = room.broken ?? [];
    const spare = this.turns.spare(room.category, [...room.deck, ...broken]);
    if (!spare) return;
    me.swaps += 1;
    room.broken = [...broken, room.deck[room.roundIndex]];
    room.deck[room.roundIndex] = spare;
    if (room.ghostRun) delete room.ghostRun[room.roundIndex]; // recorded on the old video
    this.startRound(room);
  }

  private resolveRound(room: DuelRoom): void {
    if (room.status !== 'playing' || room.players.length < 2) return;
    this.clearTimers(room);

    const turn = room.deck[room.roundIndex];
    const multiplier = damageMultiplierForRound(room.roundIndex);
    const [p1, p2] = room.players;
    if (!p2) return;

    const scorePlayer = (p: DuelPlayer) => {
      const who = { playerId: p.playerId, nickname: p.nickname, isGhost: p.isGhost };
      if (!p.currentGuess) {
        return {
          ...who,
          guessLat: null,
          guessLng: null,
          choice: null,
          distanceKm: 20000,
          score: 0,
          bullseye: false,
          damageTaken: 0,
          timedOut: true,
        };
      }
      const { answer, elapsedMs } = p.currentGuess;
      const pin = 'lat' in answer ? answer : null;
      const { distanceKm, ...result } = turn.score(answer, elapsedMs);
      const km = distanceKm ?? 0;
      p.totalDistanceKm += km;
      p.totalScore += result.score;
      if (!p.isGhost && pin) {
        p.recordedGuesses.push({
          celebrityId: turn.id,
          guessLat: pin.lat,
          guessLng: pin.lng,
          distanceKm: km,
          score: result.score,
          elapsedMs,
        });
      }
      return {
        ...who,
        guessLat: pin?.lat ?? null,
        guessLng: pin?.lng ?? null,
        choice: 'choice' in answer ? answer.choice : null,
        distanceKm: km,
        ...result,
        damageTaken: 0,
        timedOut: false,
      };
    };

    const r1 = scorePlayer(p1);
    const r2 = scorePlayer(p2);

    const diff = Math.round(Math.abs(r1.score - r2.score) * multiplier);
    if (r1.score > r2.score) {
      r2.damageTaken = diff;
      p2.hp = Math.max(0, p2.hp - diff);
      p1.roundsWon += 1;
    } else if (r2.score > r1.score) {
      r1.damageTaken = diff;
      p1.hp = Math.max(0, p1.hp - diff);
      p2.roundsWon += 1;
    }

    const matchEnded = p1.hp <= 0 || p2.hp <= 0 || room.roundIndex + 1 >= room.deck.length;
    room.status = matchEnded ? 'finished' : 'between_rounds';

    this.io.to(room.code).emit('duel:round_result', {
      roomCode: room.code,
      roundIndex: room.roundIndex,
      multiplier,
      damageDealt: diff,
      ...turn.reveal(),
      results: [r1, r2],
      players: room.players.map((p) => this.playerSummary(p)),
      matchEnded,
      nextRoundDelayMs: matchEnded ? 3500 : 6000,
    });

    if (matchEnded) {
      // The rating is settled now; only the summary waits for the animation, so
      // leaving during those seconds changes nothing.
      const summary = this.settle(room);
      room.nextRoundTimer = setTimeout(() => {
        runSafe('duel:finish', async () => this.announce(room, await summary));
      }, 3500);
      summary.catch(() => {}); // reported by announce
    } else {
      room.nextRoundTimer = setTimeout(() => {
        room.roundIndex += 1;
        this.startRound(room);
      }, 6000);
    }
  }

  private handleReadyNext(socket: Socket): void {
    const code = this.socketToRoom.get(socket.id);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room || room.status !== 'between_rounds') return;

    const player = room.players.find((p) => p.socketId === socket.id);
    if (!player) return;
    player.readyForNext = true;

    const humanPlayers = room.players.filter((p) => !p.isGhost);
    if (humanPlayers.every((p) => p.readyForNext)) {
      this.clearTimers(room);
      room.roundIndex += 1;
      this.startRound(room);
    }
  }

  private async finishMatch(room: DuelRoom, forcedWinnerId?: string): Promise<void> {
    if (room.settled) return;
    this.clearTimers(room);
    this.announce(room, await this.settle(room, forcedWinnerId));
  }

  /** Decide the winner and write the ratings. Runs at most once per match. */
  private async settle(room: DuelRoom, forcedWinnerId?: string) {
    room.settled = true;
    room.status = 'finished';
    const [p1, p2] = room.players as [DuelPlayer, DuelPlayer];
    let winner: DuelPlayer | null = null;
    if (forcedWinnerId) {
      winner = p1.playerId === forcedWinnerId ? p1 : p2;
    } else if (p1.hp !== p2.hp) {
      winner = p1.hp > p2.hp ? p1 : p2;
    } else if (p1.totalScore !== p2.totalScore) {
      winner = p1.totalScore > p2.totalScore ? p1 : p2;
    }

    const eloChanges: Record<string, { oldElo: number; newElo: number; delta: number }> = {};
    // Friend rooms never touch the ladder: they would be a free ELO farm.
    if (winner && !room.isPrivate) {
      const loser = winner === p1 ? p2 : p1;
      const { winnerDelta, loserDelta } = computeEloDelta(winner.elo, loser.elo);
      const isGhostMatch = p1.isGhost || p2.isGhost;
      const appliedWin = isGhostMatch ? Math.max(8, Math.round(winnerDelta * 0.6)) : winnerDelta;
      const appliedLoss = isGhostMatch ? Math.round(loserDelta * 0.5) : loserDelta;
      for (const [p, delta, won] of [[winner, appliedWin, true], [loser, appliedLoss, false]] as const) {
        if (p.isGhost) continue;
        const updated = await this.store.updateElo(p.playerId, p.nickname, delta, won);
        eloChanges[p.playerId] = { oldElo: p.elo, newElo: updated.elo, delta };
      }
    }

    // Finished human runs become the opponents of future ghost duels.
    for (const p of room.players) {
      if (!p.isGhost && p.recordedGuesses.length >= 2) {
        await this.store.saveGhostRun(room.category, room.faceOnly, p.nickname, p.recordedGuesses);
      }
    }
    return { winner, eloChanges };
  }

  private announce(
    room: DuelRoom,
    { winner, eloChanges }: Awaited<ReturnType<DuelManager['settle']>>
  ): void {
    const bothHere = room.players.length === 2 && room.players.every((p) => p.socketId !== null);
    const canRematch = room.isPrivate && bothHere;
    this.io.to(room.code).emit('duel:match_over', {
      roomCode: room.code,
      winnerId: winner?.playerId ?? null,
      winnerNickname: winner?.nickname ?? null,
      eloChanges,
      canRematch,
      players: room.players.map((p) => ({
        ...this.playerSummary(p),
        roundsWon: p.roundsWon,
        totalDistanceKm: Math.round(p.totalDistanceKm * 10) / 10,
      })),
    });
    if (canRematch) {
      room.nextRoundTimer = setTimeout(() => this.cleanupRoom(room), REMATCH_WINDOW_MS);
    } else {
      this.cleanupRoom(room);
    }
  }

  private handleRematch(socket: Socket): void {
    const room = this.rooms.get(this.socketToRoom.get(socket.id) ?? '');
    if (!room || !room.isPrivate || !room.settled || room.players.length < 2) return;
    const me = room.players.find((p) => p.socketId === socket.id);
    if (!me) return;
    me.wantsRematch = true;
    if (!room.players.every((p) => p.wantsRematch && p.socketId)) {
      socket.to(room.code).emit('duel:rematch_wanted', { playerId: me.playerId });
      return;
    }
    this.clearTimers(room);
    room.players = room.players.map((p) => newPlayer(p)) as [DuelPlayer, DuelPlayer];
    room.deck = this.turns.deck(room.category, this.seen.of(room.players.map((p) => p.playerId)));
    room.roundIndex = 0;
    room.settled = false;
    room.status = 'playing';
    this.emitMatchStarted(room);
    this.startRound(room);
  }

  /** A dropped connection gets a short grace period; leaving on purpose does not. */
  private handleDisconnect(socket: Socket): void {
    this.removeFromQueue(socket.id);
    const room = this.rooms.get(this.socketToRoom.get(socket.id) ?? '');
    const me = room?.players.find((p) => p.socketId === socket.id);
    if (!room || !me || room.settled) {
      this.handleLeave(socket);
      return;
    }
    this.socketToRoom.delete(socket.id);
    me.socketId = null;
    if (room.status === 'waiting') {
      me.graceTimer = setTimeout(() => runSafe('duel:waiting', () => this.cleanupRoom(room)), WAITING_GRACE_MS);
      return;
    }
    this.io.to(room.code).emit('duel:opponent_connection', { playerId: me.playerId, connected: false });
    me.graceTimer = setTimeout(() => {
      runSafe('duel:grace', () => this.forfeit(room, me));
    }, room.isPrivate ? FRIEND_GRACE_MS : RECONNECT_GRACE_MS);
  }

  private handleResume(socket: Socket, payload: any): void {
    const playerId = this.authPlayer(socket, payload);
    if (!playerId) return;
    const code = typeof payload?.roomCode === 'string' ? payload.roomCode.trim().toUpperCase() : '';
    const room = this.rooms.get(code);
    const me = room?.players.find((p) => p.playerId === playerId && !p.isGhost);
    if (!room || !me || room.settled) {
      socket.emit('duel:error', { code: 'RESUME_FAILED', message: 'Maça geri dönülemedi.' });
      return;
    }
    if (me.graceTimer) clearTimeout(me.graceTimer);
    me.graceTimer = null;
    // A phone that changed networks is back before the server noticed the old connection was dead.
    if (me.socketId && me.socketId !== socket.id) {
      this.socketToRoom.delete(me.socketId);
      this.io.sockets.sockets.get(me.socketId)?.disconnect(true);
    }
    me.socketId = socket.id;
    this.socketToRoom.set(socket.id, code);
    void socket.join(code);
    if (room.status === 'waiting') return this.emitRoomCreated(socket, room);
    socket.to(code).emit('duel:opponent_connection', { playerId, connected: true });
    if (room.status === 'playing') {
      socket.emit('duel:round_start', this.roundPayload(room, me));
    }
  }

  private async forfeit(room: DuelRoom, loser: DuelPlayer): Promise<void> {
    if (room.settled) return;
    const winner = room.players.find((p) => p !== loser);
    if (!winner) return this.cleanupRoom(room);
    this.io.to(room.code).emit('duel:opponent_left', {
      message: 'Rakip oyundan ayrıldı. Hükmen kazandın!',
    });
    await this.finishMatch(room, winner.playerId);
  }

  private handleLeave(socket: Socket): void {
    this.removeFromQueue(socket.id);
    const code = this.socketToRoom.get(socket.id);
    if (!code) return;
    const room = this.rooms.get(code);
    this.socketToRoom.delete(socket.id);
    void socket.leave(code);
    const me = room?.players.find((p) => p.socketId === socket.id);
    if (!room || !me) return;
    me.socketId = null;

    if (room.status === 'waiting') {
      this.cleanupRoom(room);
    } else if (room.settled) {
      // The result is already recorded; whoever stays still gets the summary.
      this.io.to(room.code).emit('duel:rematch_unavailable');
      if (room.players.every((p) => p.socketId === null)) this.cleanupRoom(room);
    } else {
      runSafe('duel:forfeit', () => this.forfeit(room, me));
    }
  }

  private cleanupRoom(room: DuelRoom): void {
    this.clearTimers(room);
    this.io.in(room.code).socketsLeave(room.code);
    for (const p of room.players) {
      if (p.graceTimer) clearTimeout(p.graceTimer);
      p.graceTimer = null;
      if (p.socketId && this.socketToRoom.get(p.socketId) === room.code) {
        this.socketToRoom.delete(p.socketId);
      }
    }
    this.rooms.delete(room.code);
  }

  private uniqueCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      const code = generateRoomCode();
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('Could not find a free room code');
  }
}
