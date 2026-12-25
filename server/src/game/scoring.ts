import { type History, NO_HISTORY, splitSeen } from './seen.js';
import { isOrigin } from './categories.js';
import { ORIGINS, ORIGIN_COUNTRIES } from './origins.js';
import type { PortraitCodec } from './portraitCodec.js';
import type { CategoryFilter, Celebrity, PublicRoundPrompt, RevealedAnswer } from '../types.js';

const EARTH_RADIUS_KM = 6371.0;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return Math.round(EARTH_RADIUS_KM * c * 10) / 10;
}

export interface ScoreOptions {
  mapScaleKm?: number;
  faceOnly?: boolean;
}

export interface ScoreBreakdown {
  distanceKm: number;
  baseScore: number;
  bonusMultiplier: number;
  score: number;
  bullseye: boolean;
}

export const BULLSEYE_KM = 25;
export const FACE_ONLY_MULTIPLIER = 1.25;
export const INITIAL_DUEL_HP = 6000;
export const MAX_DUEL_ROUNDS = 10;
/** Survival: a pin further away than this costs a life. */
export const SURVIVAL_HIT_KM = { world: 500, turkey: 150, roots: 100 };
export const DUEL_ROUND_DURATION_SEC = 20;

export function calculateScore(
  distanceKm: number,
  options: ScoreOptions = {}
): ScoreBreakdown {
  const mapScaleKm = options.mapScaleKm ?? 2000;
  const faceOnly = options.faceOnly ?? false;
  const clampedDist = Math.max(0, distanceKm);

  const bullseye = clampedDist <= BULLSEYE_KM;
  const baseScore = bullseye
    ? 5000
    : Math.max(0, Math.min(5000, Math.round(5000 * Math.exp(-clampedDist / mapScaleKm))));

  const bonusMultiplier = faceOnly ? FACE_ONLY_MULTIPLIER : 1.0;
  const score = Math.round(baseScore * bonusMultiplier);

  return {
    distanceKm: Math.round(clampedDist * 10) / 10,
    baseScore,
    bonusMultiplier,
    score,
    bullseye,
  };
}

export function damageMultiplierForRound(roundIndexZeroBased: number): number {
  const roundNumber = roundIndexZeroBased + 1;
  if (roundNumber >= 6) return 2.0;
  if (roundNumber >= 4) return 1.5;
  return 1.0;
}

/** On the Turkey map a world-sized scale would be far too generous. */
export const TURKEY_SCALE_KM = 250;

const WORLD_SCALE_KM = 2000;

/** Turkish-born stars open on the Turkey map in every pin mode, so they are scored on its scale. */
const onTurkeyMap = (c: Celebrity, category: CategoryFilter) =>
  !isOrigin(category) && c.birthplace.countryCode === 'TR';

export function mapScaleFor(c: Celebrity, category: CategoryFilter): number {
  return onTurkeyMap(c, category) ? TURKEY_SCALE_KM : WORLD_SCALE_KM;
}

/** Km between a guess and the right answer for this category's question. */
export function guessDistanceKm(lat: number, lng: number, c: Celebrity, category: CategoryFilter): number {
  const roots = isOrigin(category) ? ORIGINS[c.id] : undefined;
  if (!roots) return haversineKm(lat, lng, c.birthplace.lat, c.birthplace.lng);
  // The answer is a country, not a city: anywhere inside its rough radius counts as a hit.
  return Math.min(
    ...roots.countries.map((code) => {
      const k = ORIGIN_COUNTRIES[code];
      return Math.max(0, Math.round((haversineKm(lat, lng, k.lat, k.lng) - k.radiusKm) * 10) / 10);
    })
  );
}

/** Where a made-up opponent should aim. */
export function targetPoint(c: Celebrity, category: CategoryFilter): { lat: number; lng: number } {
  const roots = isOrigin(category) ? ORIGINS[c.id] : undefined;
  return roots ? ORIGIN_COUNTRIES[roots.countries[0]] : c.birthplace;
}

export function drawRounds(pool: Celebrity[], category: CategoryFilter, count: number, seen: History = NO_HISTORY): Celebrity[] {
  const { fresh, old } = splitSeen(pool, seen);
  const picks = category === 'tr_il' ? pickDistinctCities(fresh, count) : pickRandomSample(fresh, count);
  // Everybody has been asked once: go on with those from the longest time ago.
  return [...picks, ...old.slice(0, count - picks.length)];
}

export function hiddenPortraitUrl(celebrity: Celebrity, codec: PortraitCodec): string | null {
  return celebrity.image.portraitPath || celebrity.image.remoteFallbackUrl
    ? `/portraits/h/${codec.encode(celebrity.id)}`
    : null;
}

/** Pass the category only when the round is answered on the map: `view` gives the country away. */
export type Prompter = (celebrity: Celebrity, faceOnly: boolean, mapCategory?: CategoryFilter) => PublicRoundPrompt;

export function createPrompter(codec: PortraitCodec): Prompter {
  return (celebrity, faceOnly, mapCategory) => {
    const prompt = toPublicPrompt(celebrity, faceOnly, mapCategory);
    if (!faceOnly) return prompt;
    // The readable id and file name would reveal who it is.
    return { ...prompt, id: codec.encode(celebrity.id), portraitUrl: hiddenPortraitUrl(celebrity, codec) };
  };
}

function toPublicPrompt(celebrity: Celebrity, faceOnly: boolean, mapCategory?: CategoryFilter): PublicRoundPrompt {
  const portraitUrl = celebrity.image.portraitPath
    ? celebrity.image.portraitPath
    : celebrity.image.remoteFallbackUrl
      ? `/portraits/${celebrity.id}.jpg`
      : null;

  return {
    id: celebrity.id,
    category: celebrity.category,
    name: faceOnly ? null : celebrity.name,
    birthYear: faceOnly ? null : celebrity.birthYear,
    difficultyTier: celebrity.difficultyTier,
    portraitUrl,
    faceOnly,
    view: mapCategory !== undefined && onTurkeyMap(celebrity, mapCategory) ? 'turkey' : 'world',
    ask: mapCategory !== undefined && isOrigin(mapCategory) ? 'origin' : 'birth',
  };
}

export function toRevealedAnswer(celebrity: Celebrity, category: CategoryFilter = 'all'): RevealedAnswer {
  const roots = isOrigin(category) ? ORIGINS[celebrity.id] : undefined;
  return {
    id: celebrity.id,
    wikidataId: celebrity.wikidataId,
    name: celebrity.name,
    category: celebrity.category,
    birthplace: celebrity.birthplace,
    birthYear: celebrity.birthYear,
    surprise: celebrity.surprise,
    funFact: celebrity.funFact,
    ...(roots && {
      origins: roots.countries.map((code) => ({
        countryCode: code,
        lat: ORIGIN_COUNTRIES[code].lat,
        lng: ORIGIN_COUNTRIES[code].lng,
      })),
      originSource: roots.source,
    }),
    attribution: {
      author: celebrity.image.author,
      license: celebrity.image.license,
      sourceUrl: celebrity.image.sourceUrl,
    },
  };
}

export function pickRandomSample<T>(items: T[], count: number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.min(count, copy.length));
}

/** Random picks that avoid repeating a city (a third of Turkish-born stars are from Istanbul). */
export function pickDistinctCities(items: Celebrity[], count: number): Celebrity[] {
  const shuffled = pickRandomSample(items, items.length);
  const seen = new Set<string>();
  const first: Celebrity[] = [];
  const rest: Celebrity[] = [];
  for (const c of shuffled) {
    const key = c.birthplace.city.split(/[ (,]/)[0].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (seen.has(key)) rest.push(c);
    else {
      seen.add(key);
      first.push(c);
    }
  }
  return [...first, ...rest].slice(0, Math.min(count, items.length));
}

export function computeEloDelta(
  winnerElo: number,
  loserElo: number,
  kFactor = 32
): { winnerDelta: number; loserDelta: number } {
  const expectedWinner = 1 / (1 + Math.pow(10, (loserElo - winnerElo) / 400));
  const raw = Math.round(kFactor * (1 - expectedWinner));
  const delta = Math.max(10, Math.min(36, raw));
  return { winnerDelta: delta, loserDelta: -Math.max(8, Math.round(delta * 0.75)) };
}
