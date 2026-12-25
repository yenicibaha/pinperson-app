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

export interface DataStore {
  readonly kind: 'postgres' | 'local';
  init(): Promise<void>;
  close(): Promise<void>;

  /** Saves one daily set. Only the first attempt per player, day and set counts. */
  recordDailyScore(
    entry: Omit<DailyLeaderboardEntry, 'createdAt'> & { set: number }
  ): Promise<{ counted: boolean }>;
  /** Totals per player: the day's sets are added together. */
  getDailyLeaderboard(dateKey: string, limit?: number): Promise<DailyLeaderboardEntry[]>;

  getOrCreateElo(playerId: string, nickname: string): Promise<EloLeaderboardEntry>;
  updateElo(
    playerId: string,
    nickname: string,
    delta: number,
    won: boolean
  ): Promise<EloLeaderboardEntry>;
  getEloLeaderboard(limit?: number): Promise<EloLeaderboardEntry[]>;

  saveGhostRun(
    category: CategoryFilter,
    faceOnly: boolean,
    nickname: string,
    guesses: GhostGuessRecord[]
  ): Promise<void>;
  getRandomGhostRun(category: CategoryFilter, faceOnly: boolean): Promise<GhostRun | null>;

  /** Keeps the player's best score for a mode and returns it. */
  recordModeScore(mode: RecordMode, playerId: string, nickname: string, score: number): Promise<number>;
  getModeLeaderboard(mode: RecordMode, limit?: number): Promise<ModeRecordEntry[]>;

  saveChallenge(challenge: StoredChallenge): Promise<void>;
  getChallenge(code: string): Promise<StoredChallenge | null>;

  /** Ids of the people this player was asked about, oldest first; shared by all modes. */
  getSeen(playerId: string): Promise<string[]>;
  saveSeen(playerId: string, ids: string[]): Promise<void>;

  /** Erases everything stored under this player id. */
  deletePlayer(playerId: string): Promise<void>;

  /** Adds one to today's total for a campaign link (?k=...). Nothing about the visitor is kept. */
  recordVisit(link: string): Promise<void>;

  recordTakedownRequest(req: Omit<TakedownRequest, 'id' | 'createdAt'>): Promise<TakedownRequest>;
}
