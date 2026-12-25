import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  CategoryFilter,
  DailyLeaderboardEntry,
  EloLeaderboardEntry,
  GhostGuessRecord,
  GhostRun,
  ModeRecordEntry,
  RecordMode,
  StoredChallenge,
  TakedownRequest,
} from '../types.js';
import type { DataStore } from './store.js';

type DailySetRow = DailyLeaderboardEntry & { set?: number };

/** No prototype, so a key such as "__proto__" is just a key. */
function bareMap<T>(src?: unknown): Record<string, T> {
  const out = Object.create(null) as Record<string, T>;
  return src && typeof src === 'object' ? Object.assign(out, src) : out;
}

const CHALLENGE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_LOCAL_ROWS = 5000;

interface RuntimeShape {
  modeScores: (ModeRecordEntry & { mode: RecordMode })[];
  challenges: (StoredChallenge & { createdAt: number })[];
  dailyScores: DailySetRow[];
  eloPlayers: Record<string, EloLeaderboardEntry>;
  ghostRuns: GhostRun[];
  takedownRequests: TakedownRequest[];
}

export class LocalJsonStore implements DataStore {
  readonly kind = 'local' as const;
  private filePath: string;
  private state: RuntimeShape = {
    modeScores: [],
    challenges: [],
    dailyScores: [],
    eloPlayers: bareMap(),
    ghostRuns: [],
    takedownRequests: [],
  };
  private writeChain: Promise<void> = Promise.resolve();

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  async init(): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      const raw = await fs.readFile(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      this.state = {
        modeScores: Array.isArray(parsed.modeScores) ? parsed.modeScores : [],
        challenges: Array.isArray(parsed.challenges) ? parsed.challenges : [],
        dailyScores: Array.isArray(parsed.dailyScores) ? parsed.dailyScores : [],
        eloPlayers: bareMap(parsed.eloPlayers),
        ghostRuns: Array.isArray(parsed.ghostRuns) ? parsed.ghostRuns : [],
        takedownRequests: Array.isArray(parsed.takedownRequests) ? parsed.takedownRequests : [],
      };
    } catch {
      await this.persist();
    }
  }

  async close(): Promise<void> {
    await this.writeChain;
  }

  private persist(): Promise<void> {
    this.writeChain = this.writeChain
      .then(async () => {
        const tmp = `${this.filePath}.tmp`;
        await fs.writeFile(tmp, JSON.stringify(this.state, null, 2), 'utf-8');
        await fs.rename(tmp, this.filePath);
      })
      .catch((err) => {
        console.error('[LocalJsonStore] persist error:', err);
      });
    return this.writeChain;
  }

  async recordDailyScore(
    entry: Omit<DailyLeaderboardEntry, 'createdAt'> & { set: number }
  ): Promise<{ counted: boolean }> {
    const exists = this.state.dailyScores.some(
      (s) => s.playerId === entry.playerId && s.dateKey === entry.dateKey && (s.set ?? 0) === entry.set
    );
    if (exists) return { counted: false };
    this.state.dailyScores.push({ ...entry, createdAt: new Date().toISOString() });
    this.state.dailyScores = this.state.dailyScores.slice(-MAX_LOCAL_ROWS);
    await this.persist();
    return { counted: true };
  }

  async getDailyLeaderboard(dateKey: string, limit = 25): Promise<DailyLeaderboardEntry[]> {
    const byPlayer = new Map<string, DailyLeaderboardEntry & { n: number }>();
    for (const { set: _set, ...row } of this.state.dailyScores) {
      if (row.dateKey !== dateKey) continue;
      const cur = byPlayer.get(row.playerId);
      if (!cur) {
        byPlayer.set(row.playerId, { ...row, n: 1 });
      } else {
        cur.totalScore += row.totalScore;
        cur.avgDistanceKm = Math.round(((cur.avgDistanceKm * cur.n + row.avgDistanceKm) / (cur.n + 1)) * 10) / 10;
        cur.n += 1;
        cur.nickname = row.nickname;
        cur.createdAt = row.createdAt;
      }
    }
    return [...byPlayer.values()]
      .sort((a, b) => b.totalScore - a.totalScore || a.avgDistanceKm - b.avgDistanceKm)
      .slice(0, limit)
      .map(({ n: _n, ...row }) => row);
  }

  async recordModeScore(mode: RecordMode, playerId: string, nickname: string, score: number): Promise<number> {
    const cur = this.state.modeScores.find((r) => r.mode === mode && r.playerId === playerId);
    const updatedAt = new Date().toISOString();
    if (!cur) this.state.modeScores.push({ mode, playerId, nickname, score, updatedAt });
    else {
      cur.nickname = nickname;
      if (score > cur.score) {
        cur.score = score;
        cur.updatedAt = updatedAt;
      }
    }
    await this.persist();
    return Math.max(score, cur?.score ?? 0);
  }

  async getModeLeaderboard(mode: RecordMode, limit = 25): Promise<ModeRecordEntry[]> {
    return this.state.modeScores
      .filter((r) => r.mode === mode && r.score > 0)
      .sort((a, b) => b.score - a.score || a.updatedAt.localeCompare(b.updatedAt))
      .slice(0, limit)
      .map(({ mode: _m, ...row }) => row);
  }

  async saveChallenge(challenge: StoredChallenge): Promise<void> {
    const cutoff = Date.now() - CHALLENGE_TTL_MS;
    this.state.challenges = this.state.challenges.filter((c) => c.createdAt > cutoff).slice(-MAX_LOCAL_ROWS);
    this.state.challenges.push({ ...challenge, createdAt: Date.now() });
    await this.persist();
  }

  async getChallenge(code: string): Promise<StoredChallenge | null> {
    return this.state.challenges.find((c) => c.code === code) ?? null;
  }

  /** Kept in memory only: this store is for development. */
  private seen = new Map<string, string[]>();
  async getSeen(playerId: string): Promise<string[]> {
    return this.seen.get(playerId) ?? [];
  }
  async saveSeen(playerId: string, ids: string[]): Promise<void> {
    this.seen.set(playerId, ids);
  }

  async deletePlayer(playerId: string): Promise<void> {
    this.seen.delete(playerId);
    this.state.dailyScores = this.state.dailyScores.filter((s) => s.playerId !== playerId);
    this.state.modeScores = this.state.modeScores.filter((s) => s.playerId !== playerId);
    const nick = this.state.eloPlayers[playerId]?.nickname;
    if (nick && nick !== 'Player' && nick !== 'Oyuncu') {
      this.state.ghostRuns = this.state.ghostRuns.filter((r) => r.nickname !== nick);
    }
    delete this.state.eloPlayers[playerId];
    await this.persist();
  }

  async getOrCreateElo(playerId: string, nickname: string): Promise<EloLeaderboardEntry> {
    const existing = this.state.eloPlayers[playerId];
    if (existing) {
      if (nickname && existing.nickname !== nickname) {
        existing.nickname = nickname;
        existing.updatedAt = new Date().toISOString();
        await this.persist();
      }
      return { ...existing };
    }
    const created: EloLeaderboardEntry = {
      playerId,
      nickname: nickname || 'Player',
      elo: 1000,
      wins: 0,
      losses: 0,
      updatedAt: new Date().toISOString(),
    };
    this.state.eloPlayers[playerId] = created;
    await this.persist();
    return { ...created };
  }

  async updateElo(
    playerId: string,
    nickname: string,
    delta: number,
    won: boolean
  ): Promise<EloLeaderboardEntry> {
    const current = await this.getOrCreateElo(playerId, nickname);
    current.nickname = nickname || current.nickname;
    current.elo = Math.max(400, current.elo + delta);
    if (won) current.wins += 1;
    else current.losses += 1;
    current.updatedAt = new Date().toISOString();
    this.state.eloPlayers[playerId] = current;
    await this.persist();
    return { ...current };
  }

  async getEloLeaderboard(limit = 25): Promise<EloLeaderboardEntry[]> {
    return Object.values(this.state.eloPlayers)
      .sort((a, b) => b.elo - a.elo || b.wins - a.wins)
      .slice(0, limit);
  }

  async saveGhostRun(
    category: CategoryFilter,
    faceOnly: boolean,
    nickname: string,
    guesses: GhostGuessRecord[]
  ): Promise<void> {
    if (guesses.length === 0) return;
    this.state.ghostRuns.push({
      id: crypto.randomUUID(),
      category,
      faceOnly,
      nickname,
      guesses,
      createdAt: new Date().toISOString(),
    });
    if (this.state.ghostRuns.length > 100) {
      this.state.ghostRuns = this.state.ghostRuns.slice(-100);
    }
    await this.persist();
  }

  async getRandomGhostRun(category: CategoryFilter, faceOnly: boolean): Promise<GhostRun | null> {
    const matching = this.state.ghostRuns.filter(
      (r) => (r.category === category || (category === 'all' && !r.category.startsWith('origin:'))) && r.faceOnly === faceOnly
    );
    if (matching.length === 0) return null;
    return matching[Math.floor(Math.random() * matching.length)];
  }

  /** Campaign links are only counted in the real database. */
  async recordVisit(): Promise<void> {}

  async recordTakedownRequest(
    req: Omit<TakedownRequest, 'id' | 'createdAt'>
  ): Promise<TakedownRequest> {
    const saved: TakedownRequest = {
      id: crypto.randomUUID(),
      ...req,
      createdAt: new Date().toISOString(),
    };
    this.state.takedownRequests.push(saved);
    await this.persist();
    return saved;
  }
}
