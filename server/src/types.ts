export type CelebrityCategory = 'football' | 'hollywood';
/** Built and checked by parseCategory() in game/categories.ts. */
export type CategoryFilter = string;

export interface Birthplace {
  city: string;
  country: string;
  countryCode: string;
  lat: number;
  lng: number;
}

export interface LocalizedText {
  tr: string;
  en: string;
}

export interface CelebrityImage {
  portraitPath: string | null;
  remoteFallbackUrl: string | null;
  sourceUrl: string;
  author: string;
  license: string;
  croppedHeadshot: boolean;
}

export interface Celebrity {
  id: string;
  wikidataId: string;
  name: string;
  category: CelebrityCategory;
  birthplace: Birthplace;
  birthYear: number;
  difficultyTier: 1 | 2 | 3;
  surprise: boolean;
  funFact: LocalizedText;
  image: CelebrityImage;
  verified: boolean;
  tags?: string[];
  /** Countries they play for or are citizens of (ISO codes), national team first. */
  nations?: string[];
}

/**
 * Sent to the client BEFORE guessing.
 * NEVER includes birthplace coordinates, city, country, or funFact!
 * When faceOnly=true, name is omitted and birthYear is hidden.
 */
export interface PublicRoundPrompt {
  id: string;
  category: CelebrityCategory;
  name: string | null;
  birthYear: number | null;
  difficultyTier: 1 | 2 | 3;
  portraitUrl: string | null;
  faceOnly: boolean;
  /** Where the map should open. Turkish-born stars are guessed on the Turkey map. */
  view: 'world' | 'turkey';
  ask: 'birth' | 'origin';
}

export interface OriginPoint {
  countryCode: string;
  lat: number;
  lng: number;
}

export interface RevealedAnswer {
  id: string;
  wikidataId?: string;
  name: string;
  category: CelebrityCategory;
  birthplace: Birthplace;
  birthYear: number;
  surprise: boolean;
  funFact: LocalizedText;
  /** Only in the family-roots theme. */
  origins?: OriginPoint[];
  originSource?: string;
  attribution: {
    author: string;
    license: string;
    sourceUrl: string;
  };
}

export interface GuessResult {
  roundIndex: number;
  guessLat: number;
  guessLng: number;
  distanceKm: number;
  baseScore: number;
  bonusMultiplier: number;
  score: number;
  bullseye: boolean;
  answer: RevealedAnswer;
}

export interface DailyLeaderboardEntry {
  playerId: string;
  nickname: string;
  dateKey: string;
  totalScore: number;
  avgDistanceKm: number;
  createdAt: string;
}

export interface EloLeaderboardEntry {
  playerId: string;
  nickname: string;
  elo: number;
  wins: number;
  losses: number;
  updatedAt: string;
}

export const RECORD_MODES = ['survival', 'who', 'lang', 'lang_survival', 'tune', 'viral'] as const;
export type RecordMode = (typeof RECORD_MODES)[number];

export interface ModeRecordEntry {
  playerId: string;
  nickname: string;
  score: number;
  updatedAt: string;
}

export interface StoredChallenge {
  code: string;
  category: CategoryFilter;
  faceOnly: boolean;
  celebrityIds: string[];
  creatorNickname: string | null;
  creatorScore: number | null;
}

export interface GhostGuessRecord {
  celebrityId: string;
  guessLat: number;
  guessLng: number;
  distanceKm: number;
  score: number;
  elapsedMs: number;
}

export interface GhostRun {
  id: string;
  category: CategoryFilter;
  faceOnly: boolean;
  nickname: string;
  guesses: GhostGuessRecord[];
  createdAt: string;
}

export interface TakedownRequest {
  id: string;
  celebrityId?: string;
  name: string;
  email: string;
  reason: string;
  createdAt: string;
}
