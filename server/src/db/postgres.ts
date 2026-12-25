import pg from 'pg';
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

const { Pool } = pg;

/** The part of pg.Pool we use; lets tests run the same SQL on an embedded Postgres. */
export interface Queryable {
  query(sql: string, params?: unknown[]): Promise<{ rows: any[]; rowCount?: number | null }>;
  end(): Promise<void>;
}

const MAX_GHOST_RUNS = 2000;
const MAX_LINKS_PER_DAY = 100;

export class PostgresStore implements DataStore {
  readonly kind = 'postgres' as const;
  private pool: Queryable;

  constructor(database: string | Queryable) {
    if (typeof database !== 'string') {
      this.pool = database;
      return;
    }
    const pool = new Pool({
      connectionString: database,
      max: 15,
      idleTimeoutMillis: 30_000,
    });
    // Without a listener, a dropped idle connection is an uncaught exception.
    pool.on('error', (err) => console.error('[postgres] idle client error:', err.message));
    this.pool = pool as unknown as Queryable;
  }

  async init(): Promise<void> {
    const statements = [
      `CREATE TABLE IF NOT EXISTS daily_scores (
        player_id TEXT NOT NULL,
        date_key TEXT NOT NULL,
        nickname TEXT NOT NULL,
        total_score INTEGER NOT NULL,
        avg_distance_km DOUBLE PRECISION NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (player_id, date_key)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_daily_scores_date_score
        ON daily_scores (date_key, total_score DESC, avg_distance_km ASC)`,
      `CREATE TABLE IF NOT EXISTS elo_players (
        player_id TEXT PRIMARY KEY,
        nickname TEXT NOT NULL,
        elo INTEGER NOT NULL DEFAULT 1000,
        wins INTEGER NOT NULL DEFAULT 0,
        losses INTEGER NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_elo_players_rank
        ON elo_players (elo DESC, wins DESC)`,
      `CREATE TABLE IF NOT EXISTS ghost_runs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        category TEXT NOT NULL,
        face_only BOOLEAN NOT NULL DEFAULT FALSE,
        nickname TEXT NOT NULL,
        guesses_json JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS takedown_requests (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        celebrity_id TEXT,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        reason TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS daily_set_scores (
        player_id TEXT NOT NULL,
        date_key TEXT NOT NULL,
        set_no INTEGER NOT NULL,
        nickname TEXT NOT NULL,
        total_score INTEGER NOT NULL,
        avg_distance_km DOUBLE PRECISION NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (player_id, date_key, set_no)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_daily_set_scores_date ON daily_set_scores (date_key)`,
      `INSERT INTO daily_set_scores (player_id, date_key, set_no, nickname, total_score, avg_distance_km, created_at)
        SELECT player_id, date_key, 0, nickname, total_score, avg_distance_km, created_at FROM daily_scores
        ON CONFLICT DO NOTHING`,
      `CREATE TABLE IF NOT EXISTS mode_scores (
        mode TEXT NOT NULL,
        player_id TEXT NOT NULL,
        nickname TEXT NOT NULL,
        score INTEGER NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (mode, player_id)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_mode_scores_rank ON mode_scores (mode, score DESC)`,
      `CREATE TABLE IF NOT EXISTS challenges (
        code TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS link_visits (
        day DATE NOT NULL,
        link TEXT NOT NULL,
        visits INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (day, link)
      )`,
      `CREATE TABLE IF NOT EXISTS seen_people (
        player_id TEXT PRIMARY KEY,
        ids JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `DELETE FROM seen_people WHERE updated_at < NOW() - INTERVAL '1 year'`,
      `DELETE FROM challenges WHERE created_at < NOW() - INTERVAL '30 days'`,
    ];
    for (const sql of statements) await this.pool.query(sql);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async recordDailyScore(
    entry: Omit<DailyLeaderboardEntry, 'createdAt'> & { set: number }
  ): Promise<{ counted: boolean }> {
    const res = await this.pool.query(
      `INSERT INTO daily_set_scores (player_id, date_key, set_no, nickname, total_score, avg_distance_km)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT DO NOTHING
       RETURNING player_id`,
      [entry.playerId, entry.dateKey, entry.set, entry.nickname, entry.totalScore, entry.avgDistanceKm]
    );
    return { counted: res.rows.length > 0 };
  }

  async getDailyLeaderboard(dateKey: string, limit = 25): Promise<DailyLeaderboardEntry[]> {
    const res = await this.pool.query(
      `SELECT player_id,
              (ARRAY_AGG(nickname ORDER BY created_at DESC))[1] AS nickname,
              SUM(total_score)::int AS total_score,
              AVG(avg_distance_km) AS avg_distance_km,
              MAX(created_at) AS created_at
       FROM daily_set_scores
       WHERE date_key = $1
       GROUP BY player_id
       ORDER BY 3 DESC, 4 ASC
       LIMIT $2`,
      [dateKey, limit]
    );
    return res.rows.map((r) => ({
      playerId: r.player_id,
      dateKey,
      nickname: r.nickname,
      totalScore: r.total_score,
      avgDistanceKm: Math.round(Number(r.avg_distance_km) * 10) / 10,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async recordModeScore(mode: RecordMode, playerId: string, nickname: string, score: number): Promise<number> {
    const res = await this.pool.query(
      `INSERT INTO mode_scores (mode, player_id, nickname, score) VALUES ($1, $2, $3, $4)
       ON CONFLICT (mode, player_id) DO UPDATE SET
         nickname = EXCLUDED.nickname,
         updated_at = CASE WHEN EXCLUDED.score > mode_scores.score THEN NOW() ELSE mode_scores.updated_at END,
         score = GREATEST(mode_scores.score, EXCLUDED.score)
       RETURNING score`,
      [mode, playerId, nickname, score]
    );
    return res.rows[0].score;
  }

  async getModeLeaderboard(mode: RecordMode, limit = 25): Promise<ModeRecordEntry[]> {
    const res = await this.pool.query(
      `SELECT player_id, nickname, score, updated_at FROM mode_scores
       WHERE mode = $1 AND score > 0 ORDER BY score DESC, updated_at ASC LIMIT $2`,
      [mode, limit]
    );
    return res.rows.map((r) => ({
      playerId: r.player_id,
      nickname: r.nickname,
      score: r.score,
      updatedAt: new Date(r.updated_at).toISOString(),
    }));
  }

  async saveChallenge(challenge: StoredChallenge): Promise<void> {
    await this.pool.query('INSERT INTO challenges (code, payload) VALUES ($1, $2::jsonb)', [
      challenge.code,
      JSON.stringify(challenge),
    ]);
  }

  async getChallenge(code: string): Promise<StoredChallenge | null> {
    const res = await this.pool.query('SELECT payload FROM challenges WHERE code = $1', [code]);
    return res.rows[0]?.payload ?? null;
  }

  async getSeen(playerId: string): Promise<string[]> {
    const res = await this.pool.query('SELECT ids FROM seen_people WHERE player_id = $1', [playerId]);
    return res.rows[0]?.ids ?? [];
  }

  async saveSeen(playerId: string, ids: string[]): Promise<void> {
    await this.pool.query(
      `INSERT INTO seen_people (player_id, ids) VALUES ($1, $2::jsonb)
       ON CONFLICT (player_id) DO UPDATE SET ids = EXCLUDED.ids, updated_at = NOW()`,
      [playerId, JSON.stringify(ids)]
    );
  }

  async deletePlayer(playerId: string): Promise<void> {
    await this.pool.query('DELETE FROM seen_people WHERE player_id = $1', [playerId]);
    await this.pool.query('DELETE FROM daily_set_scores WHERE player_id = $1', [playerId]);
    await this.pool.query('DELETE FROM daily_scores WHERE player_id = $1', [playerId]);
    await this.pool.query('DELETE FROM mode_scores WHERE player_id = $1', [playerId]);
    // Replays carry no id, only the nickname. 'Player' / 'Oyuncu' are shared defaults.
    await this.pool.query(
      `DELETE FROM ghost_runs WHERE nickname NOT IN ('Player', 'Oyuncu')
         AND nickname = (SELECT nickname FROM elo_players WHERE player_id = $1)`,
      [playerId]
    );
    await this.pool.query('DELETE FROM elo_players WHERE player_id = $1', [playerId]);
  }

  async getOrCreateElo(playerId: string, nickname: string): Promise<EloLeaderboardEntry> {
    const res = await this.pool.query(
      `
      INSERT INTO elo_players (player_id, nickname, elo, wins, losses)
      VALUES ($1, $2, 1000, 0, 0)
      ON CONFLICT (player_id) DO UPDATE SET
        nickname = COALESCE(NULLIF($2, ''), elo_players.nickname),
        updated_at = NOW()
      RETURNING player_id, nickname, elo, wins, losses, updated_at
      `,
      [playerId, nickname || 'Player']
    );
    const r = res.rows[0];
    return {
      playerId: r.player_id,
      nickname: r.nickname,
      elo: r.elo,
      wins: r.wins,
      losses: r.losses,
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  async updateElo(
    playerId: string,
    nickname: string,
    delta: number,
    won: boolean
  ): Promise<EloLeaderboardEntry> {
    await this.getOrCreateElo(playerId, nickname);
    const res = await this.pool.query(
      `
      UPDATE elo_players
      SET
        nickname = COALESCE(NULLIF($2, ''), nickname),
        elo = GREATEST(400, elo + $3),
        wins = wins + $4,
        losses = losses + $5,
        updated_at = NOW()
      WHERE player_id = $1
      RETURNING player_id, nickname, elo, wins, losses, updated_at
      `,
      [playerId, nickname, delta, won ? 1 : 0, won ? 0 : 1]
    );
    const r = res.rows[0];
    return {
      playerId: r.player_id,
      nickname: r.nickname,
      elo: r.elo,
      wins: r.wins,
      losses: r.losses,
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  async getEloLeaderboard(limit = 25): Promise<EloLeaderboardEntry[]> {
    const res = await this.pool.query(
      `
      SELECT player_id, nickname, elo, wins, losses, updated_at
      FROM elo_players
      ORDER BY elo DESC, wins DESC
      LIMIT $1
      `,
      [limit]
    );
    return res.rows.map((r) => ({
      playerId: r.player_id,
      nickname: r.nickname,
      elo: r.elo,
      wins: r.wins,
      losses: r.losses,
      updatedAt: new Date(r.updated_at).toISOString(),
    }));
  }

  async saveGhostRun(
    category: CategoryFilter,
    faceOnly: boolean,
    nickname: string,
    guesses: GhostGuessRecord[]
  ): Promise<void> {
    if (guesses.length === 0) return;
    await this.pool.query(
      `INSERT INTO ghost_runs (category, face_only, nickname, guesses_json) VALUES ($1, $2, $3, $4::jsonb)`,
      [category, faceOnly, nickname, JSON.stringify(guesses)]
    );
    // Keep the table small: getRandomGhostRun sorts it randomly.
    if (Math.random() < 0.02) {
      await this.pool.query(
        `DELETE FROM ghost_runs WHERE id NOT IN (SELECT id FROM ghost_runs ORDER BY created_at DESC LIMIT ${MAX_GHOST_RUNS})`
      );
    }
  }

  async getRandomGhostRun(category: CategoryFilter, faceOnly: boolean): Promise<GhostRun | null> {
    const res = await this.pool.query(
      `
      SELECT id, category, face_only, nickname, guesses_json, created_at
      FROM ghost_runs
      WHERE (category = $1 OR ($1 = 'all' AND category NOT LIKE 'origin:%')) AND face_only = $2
      ORDER BY RANDOM()
      LIMIT 1
      `,
      [category, faceOnly]
    );
    if (res.rows.length === 0) return null;
    const r = res.rows[0];
    return {
      id: r.id,
      category: r.category,
      faceOnly: r.face_only,
      nickname: r.nickname,
      guesses: r.guesses_json,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async recordVisit(link: string): Promise<void> {
    // Days follow Turkish time, like the posting calendar. Invented names cannot fill the table.
    await this.pool.query(
      `WITH today AS (SELECT (NOW() AT TIME ZONE 'Europe/Istanbul')::date AS day)
       INSERT INTO link_visits (day, link, visits)
       SELECT day, $1, 1 FROM today
       WHERE EXISTS (SELECT 1 FROM link_visits v WHERE v.day = today.day AND v.link = $1)
          OR (SELECT COUNT(*) FROM link_visits v WHERE v.day = today.day) < ${MAX_LINKS_PER_DAY}
       ON CONFLICT (day, link) DO UPDATE SET visits = link_visits.visits + 1`,
      [link]
    );
  }

  async recordTakedownRequest(
    req: Omit<TakedownRequest, 'id' | 'createdAt'>
  ): Promise<TakedownRequest> {
    const res = await this.pool.query(
      `
      INSERT INTO takedown_requests (celebrity_id, name, email, reason)
      VALUES ($1, $2, $3, $4)
      RETURNING id, celebrity_id, name, email, reason, created_at
      `,
      [req.celebrityId ?? null, req.name, req.email, req.reason]
    );
    const r = res.rows[0];
    return {
      id: r.id,
      celebrityId: r.celebrity_id ?? undefined,
      name: r.name,
      email: r.email,
      reason: r.reason,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }
}
