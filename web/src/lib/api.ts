import { t } from './i18n';

/** See lib/category.ts for the format. */
export type Category = string;

export interface Prompt {
  id: string;
  category: 'football' | 'hollywood';
  name: string | null;
  birthYear: number | null;
  difficultyTier: number;
  portraitUrl: string | null;
  faceOnly: boolean;
  view?: 'world' | 'turkey';
  ask?: 'birth' | 'origin';
}

export interface Birthplace {
  city: string;
  country: string;
  countryCode: string;
  lat: number;
  lng: number;
}

export interface Answer {
  id: string;
  wikidataId?: string;
  name: string;
  category: 'football' | 'hollywood';
  birthplace: Birthplace;
  birthYear: number;
  surprise: boolean;
  funFact: { tr: string; en: string };
  origins?: { countryCode: string; lat: number; lng: number }[];
  originSource?: string;
  attribution: { author: string; license: string; sourceUrl: string };
}

export interface GuessResult {
  roundIndex: number;
  guessLat: number | null;
  guessLng: number | null;
  distanceKm: number;
  baseScore: number;
  bonusMultiplier: number;
  score: number;
  bullseye: boolean;
  timedOut?: boolean;
  answer: Answer;
}

export interface Session {
  kind: 'solo' | 'daily' | 'challenge';
  rounds: Prompt[];
  faceOnly: boolean;
  category: Category;
  sessionId?: string;
  dateKey?: string;
  puzzleNumber?: number;
  dailySet?: number;
  setsPerDay?: number;
  code?: string;
  creatorNickname?: string | null;
  creatorScore?: number | null;
  playToken?: string;
}

export interface Health {
  ok: boolean;
  celebritiesCount: number;
  footballCount: number;
  hollywoodCount: number;
}

export interface DailyEntry { playerId: string; nickname: string; totalScore: number; avgDistanceKm: number }
export interface EloEntry { playerId: string; nickname: string; elo: number; wins: number; losses: number }

export interface RecordEntry { playerId: string; nickname: string; score: number }

export type QuizMode = 'survival' | 'who' | 'lang' | 'lang_survival' | 'tune' | 'viral';
export interface QuizRound {
  roundIndex: number;
  durationSec: number;
  prompt?: Prompt; // survival
  hitKm?: number; // survival: how far off still counts
  ask?: 'birth' | 'origin'; // survival
  birthplace?: Birthplace; // who
  birthYear?: number; // who
  faces?: (string | null)[]; // who
  nation?: string | null; // who: the country all four represent
  voiceUrl?: string; // lang, tune
  clip?: { yt: string; from: number }; // viral
}
/** A face for `who`, a pin for the others; null when the time ran out. */
export type QuizAnswer = { choice: number | null } | { guess: { lat: number; lng: number } | null };
export interface QuizStart { sessionId: string; mode: QuizMode; lives: number | null; totalRounds: number | null; round: QuizRound }
export interface QuizResult {
  correct: boolean;
  timedOut: boolean;
  correctChoice?: number; // who
  gained: number;
  score: number;
  correctCount: number;
  lives: number | null;
  over: boolean;
  best: number | null;
  answer?: Answer; // survival, who
  names?: string[]; // who
  births?: string[]; // who: birth country code of each face
  language?: string; // lang: ISO 639 code
  tune?: { title: { tr: string; en: string }; by: { tr: string; en: string } }; // tune
  clip?: { title: { tr: string; en: string }; by: string; yt: string }; // viral
  countries?: string[]; // lang: where it is spoken; tune: where it comes from; best known first
  spot?: { lat: number; lng: number }; // lang: the closest right place
  distanceKm?: number | null; // survival, lang
}

export const API_BASE: string = (import.meta.env.VITE_API_URL as string | undefined) ?? '';

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_BASE + path, init);
  } catch {
    throw new Error(t().netError);
  }
  if (!res.ok) {
    let msg = t().serverError(res.status);
    try {
      const j = await res.json();
      if (j?.error) msg = String(j.error);
    } catch { /* ignore */ }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

const post = <T,>(path: string, body: unknown) =>
  req<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const api = {
  countries: () => req<{ countries: string[] }>('/api/categories').then((d) => d.countries),
  health: () => req<Health>('/health'),

  /** The identity lets the server skip people this player already had, in any mode. */
  async startSolo(category: Category, faceOnly: boolean, id: { playerId: string; playerToken: string }): Promise<Session> {
    const d = await post<{ sessionId: string; rounds: Prompt[] }>('/api/solo/start', { category, faceOnly, count: 5, ...id });
    return { kind: 'solo', rounds: d.rounds, faceOnly, category, sessionId: d.sessionId };
  },
  async daily(faceOnly: boolean, set = 1): Promise<Session> {
    const safeSet = set === 2 ? 2 : 1;
    const d = await req<{
      dateKey: string;
      puzzleNumber: number;
      set?: number;
      setsPerDay?: number;
      faceOnly: boolean;
      playToken?: string;
      rounds: Prompt[];
    }>(`/api/daily?faceOnly=${faceOnly}&set=${safeSet}`);
    return {
      kind: 'daily',
      rounds: d.rounds,
      faceOnly: d.faceOnly,
      category: 'all',
      dateKey: d.dateKey,
      puzzleNumber: d.puzzleNumber,
      dailySet: d.set ?? safeSet,
      setsPerDay: d.setsPerDay ?? 2,
      playToken: d.playToken,
    };
  },
  async challenge(code: string): Promise<Session> {
    const d = await req<{
      code: string; category: Category; faceOnly: boolean; creatorNickname: string | null; creatorScore: number | null; rounds: Prompt[];
    }>(`/api/challenge/${encodeURIComponent(code.toUpperCase())}`);
    return {
      kind: 'challenge', rounds: d.rounds, faceOnly: d.faceOnly, category: d.category, code: d.code,
      creatorNickname: d.creatorNickname, creatorScore: d.creatorScore,
    };
  },

  guess(s: Session, roundIndex: number, lat: number | null, lng: number | null, timedOut = false): Promise<GuessResult> {
    const coords = timedOut || lat == null || lng == null ? { timedOut: true } : { lat, lng, timedOut: false };
    if (s.kind === 'solo') return post('/api/solo/guess', { sessionId: s.sessionId, roundIndex, ...coords });
    if (s.kind === 'daily') {
      return post('/api/daily/guess', {
        roundIndex,
        ...coords,
        playToken: s.playToken,
      });
    }
    return post(`/api/challenge/${s.code}/guess`, { roundIndex, ...coords });
  },

  // Score is derived server-side from the play token; the client no longer
  // sends its own total (it was trivially forgeable). `playerToken` is the
  // server-signed proof that the caller owns `playerId`.
  submitDaily: (playerId: string, playerToken: string, nickname: string, playToken: string) =>
    post<{ counted: boolean; totalScore: number }>('/api/daily/submit', { playerId, playerToken, nickname, playToken }),

  async createChallenge(s: Session, celebrityIds: string[], nickname: string, score: number): Promise<string> {
    const d = await post<{ code: string }>('/api/challenge/create', {
      category: s.category, faceOnly: s.faceOnly, creatorNickname: nickname, creatorScore: score,
      celebrityIds,
    });
    return d.code;
  },

  leaderboard: () => req<{ dateKey: string; daily: DailyEntry[]; elo: EloEntry[] } & Partial<Record<QuizMode, RecordEntry[]>>>('/api/leaderboard'),

  quizStart: (mode: QuizMode, category: Category, id: { playerId: string; playerToken: string }, nickname: string) =>
    post<QuizStart>('/api/quiz/start', { mode, category, pins: true, ...id, nickname }),
  quizAnswer: (sessionId: string, roundIndex: number, answer: QuizAnswer) =>
    post<QuizResult>('/api/quiz/answer', { sessionId, roundIndex, ...answer }),
  quizSwap: (sessionId: string) => post<QuizRound>('/api/quiz/swap', { sessionId }),
  quizNext: (sessionId: string) => post<QuizRound>('/api/quiz/next', { sessionId }),

  deleteMe: (id: { playerId: string; playerToken: string }) => post<{ ok: boolean }>('/api/me/delete', id),
  takedown: (name: string, email: string, reason: string) =>
    post<{ ok: boolean }>('/api/takedown', { name, email, reason }),
};

export const PORTRAIT_VER = '2';
export const portrait = (p: string | null) =>
  p ? `${API_BASE}${p}${p.includes('?') ? '&' : '?'}v=${PORTRAIT_VER}` : '';
