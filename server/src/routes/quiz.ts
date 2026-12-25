import crypto from 'node:crypto';
import type { Request, RequestHandler, Response, Router } from 'express';
import { z } from 'zod';
import { filterByCategory, isOrigin, parseCategory } from '../game/categories.js';
import { ORIGINS } from '../game/origins.js';
import type { DataStore } from '../db/store.js';
import type { Identity } from '../game/identity.js';
import type { PortraitCodec } from '../game/portraitCodec.js';
import { cleanText } from '../game/safe.js';
import {
  SURVIVAL_HIT_KM, type Prompter, guessDistanceKm, hiddenPortraitUrl, calculateScore, pickRandomSample, toRevealedAnswer } from '../game/scoring.js';
import { faceOptions, mixAbroad } from '../game/faces.js';
import { type History, NO_HISTORY, type SeenPeople, freshFirst, splitSeen } from '../game/seen.js';
import { HIT_KM, LANGUAGE_PLACES, LANGUAGE_SCALE_KM, languageCountries, nearestPlace } from '../game/languageMap.js';
import { type Clip, clipCountries, clipDeck, nearestClipPlace } from '../game/clips.js';
import { type Tune, nearestTunePlace, tuneCountries } from '../game/tunes.js';
import { type VoiceClip, voiceDeck } from '../game/voices.js';
import { type CategoryFilter, type Celebrity, RECORD_MODES, type RecordMode } from '../types.js';
import { putBounded } from './api.js';

/**
 * Short modes, answered on the map except for `who`.
 *  - survival: pin where this person was born. 3 lives, one point each. Clients that do not send
 *    `pins` (the mobile app) get four countries to choose from instead.
 *  - who:      a birthplace is pinned on the map; pick the right face out of 4.
 *  - lang:     a stranger reads one sentence; pin where that language is spoken. 10 rounds.
 *  - lang_survival: the same with 3 lives.
 *  - tune: ten old melodies; pin the country each one comes from.
 *  - viral: ten viral scenes and songs in YouTube's player; pin the country each one comes from.
 * The deck, the timer, the lives and the score all live on the server.
 */
const LIVES = 3;
const FIXED_ROUNDS = 10;
const hasLives = (m: RecordMode) => m === 'survival' || m === 'lang_survival';
const isVoice = (m: RecordMode) => m === 'lang' || m === 'lang_survival';
/** Sound games have one pool, so categories do not apply. */
const isSound = (m: RecordMode) => isVoice(m) || m === 'tune' || m === 'viral';
const ROUND_MS: Record<RecordMode, number> = {
  survival: 15_000,
  who: 20_000,
  lang: 30_000,
  lang_survival: 30_000,
  tune: 30_000,
  viral: 45_000, // the video has to load first
};
/** A video can be blocked in a country or taken down; this many may be swapped per game. */
const MAX_SWAPS = 3;
/** Finding a city on the map takes longer than picking a country. */
const PIN_SURVIVAL_MS = 20_000;
const roundMs = (s: QuizSession) => (s.mode === 'survival' && s.round.pin ? PIN_SURVIVAL_MS : ROUND_MS[s.mode]);
const LATENCY_MS = 2_500;
const TTL_MS = 2 * 60 * 60 * 1000;

/** Below this a category cannot carry a quiz (every answer would be the same country). */
const MIN_POOL = 10;

const REGIONS: string[][] = [
  ['GB', 'IE', 'FR', 'BE', 'NL', 'JE', 'DE', 'AT', 'CH', 'DK', 'SE', 'NO'],
  ['ES', 'PT', 'IT', 'HR', 'BA', 'RS', 'SK', 'RO', 'PL', 'UA', 'GR', 'BG', 'AL'],
  ['TR', 'LB', 'IL', 'EG', 'MA', 'GR', 'AZ', 'BG'],
  ['NG', 'CI', 'GH', 'AO', 'SN', 'ZA', 'ST', 'MA', 'EG', 'CM', 'DZ', 'CD', 'LR', 'SL', 'GQ'],
  ['BR', 'AR', 'UY', 'CL', 'CO', 'MX', 'CU', 'PR', 'US', 'CA', 'SR', 'GP', 'GF'],
  ['US', 'CA', 'AU', 'GB', 'IE', 'NZ'],
  ['KR', 'HK', 'JP', 'AU'],
];
const ALL_CODES = [...new Set(REGIONS.flat())];

interface Round {
  right: string;
  options: string[]; // country codes or celebrity ids; empty when the answer is a pin
  show: Record<string, unknown>;
  reveal: () => Record<string, unknown>;
  /** Set when the answer is a pin. `spot` is the closest right place. */
  pin?: { hitKm: number; measure: (p: LatLng) => { distanceKm: number; spot: LatLng | null }; fallback: LatLng | null };
}
interface LatLng { lat: number; lng: number }

/** How far a survival pin may be off: a wide net on the world map, a tight one on the Turkey map. */
export { SURVIVAL_HIT_KM };

/** `person` is set when the round is about somebody, so it is not asked again. */
type Deck = { person?: string; open: () => Round }[];

interface QuizSession {
  mode: RecordMode;
  category: CategoryFilter;
  /** Opens round n: the options, the right one, what to show now and what to show after. */
  deck: Deck;
  /** `viral` only: rounds to use instead of a video that does not open. */
  spares: Deck;
  round: Round;
  index: number;
  lives: number;
  score: number;
  correctCount: number;
  startedAt: number;
  over: boolean;
  playerId: string | null;
  nickname: string;
  createdAt: number;
}

/** Turkish-born stars are 42% of the pool; one in five keeps "TR" from being a free answer. */
function survivalDeck(all: Celebrity[], pins: boolean): Celebrity[] {
  const byTier = (list: Celebrity[]) => {
    const s = pickRandomSample(list, list.length);
    const easy = s.filter((c) => c.difficultyTier === 1).slice(0, 8);
    return [...easy, ...s.filter((c) => !easy.includes(c))];
  };
  const tr = byTier(all.filter((c) => c.birthplace.countryCode === 'TR'));
  const world = byTier(all.filter((c) => c.birthplace.countryCode !== 'TR'));
  const deck: Celebrity[] = [];
  while (world.length > 0) {
    const block = world.splice(0, 4);
    const t = tr.shift();
    if (t) block.splice(crypto.randomInt(0, block.length + 1), 0, t);
    deck.push(...block);
  }
  // With pins the question is the city, so the remaining Turkish-born stars are fair too.
  return pins ? [...deck, ...tr] : deck;
}

/** `alsoTrue` are other correct countries; offering one as a wrong option would be unfair. */
function countryOptions(code: string, alsoTrue: string[] = []): string[] {
  const wrong = (c: string) => c !== code && !alsoTrue.includes(c);
  const near = [...new Set(REGIONS.filter((r) => r.includes(code)).flat())].filter(wrong);
  const picks = pickRandomSample(near, 2);
  const far = ALL_CODES.filter((c) => wrong(c) && !picks.includes(c));
  return pickRandomSample([code, ...picks, ...pickRandomSample(far, 3 - picks.length)], 4);
}

export function registerQuizRoutes(
  router: Router,
  deps: {
    celebrities: Celebrity[];
    store: DataStore;
    identity: Identity;
    codec: PortraitCodec;
    prompt: Prompter;
    limiter: RequestHandler;
    voices: VoiceClip[];
    tunes: Tune[];
    seen: SeenPeople;
  }
): void {
  const { celebrities, store, identity, codec, prompt, limiter, voices, tunes, seen } = deps;
  const byId = new Map(celebrities.map((c) => [c.id, c]));
  const sessions = new Map<string, QuizSession>();
  setInterval(() => {
    for (const [id, s] of sessions) if (Date.now() - s.createdAt > TTL_MS) sessions.delete(id);
  }, 10 * 60 * 1000).unref();

  function countryRound(c: Celebrity, category: CategoryFilter): Round {
    const roots = isOrigin(category) ? (ORIGINS[c.id]?.countries ?? null) : null;
    const right = roots ? roots[crypto.randomInt(0, roots.length)] : c.birthplace.countryCode;
    const options = countryOptions(right, roots ?? []);
    return {
      right,
      options,
      // No category here: the prompt's map view would give a Turkish birthplace away.
      show: { prompt: prompt(c, false), countries: options, ask: roots ? 'origin' : 'birth' },
      reveal: () => ({ answer: toRevealedAnswer(c, category) }),
    };
  }

  function birthPinRound(c: Celebrity, category: CategoryFilter): Round {
    const roots = isOrigin(category);
    const show = prompt(c, false, category);
    const hitKm = SURVIVAL_HIT_KM[roots ? 'roots' : show.view === 'turkey' ? 'turkey' : 'world'];
    return {
      right: c.id,
      options: [],
      show: { prompt: show, ask: show.ask, hitKm },
      reveal: () => ({ answer: toRevealedAnswer(c, category) }),
      // The revealed answer already has the place, so no separate spot.
      pin: { hitKm, measure: (p) => ({ distanceKm: guessDistanceKm(p.lat, p.lng, c, category), spot: null }), fallback: null },
    };
  }

  function faceRound(c: Celebrity, category: CategoryFilter): Round {
    const { ids: options, nation } = faceOptions(c, celebrities);
    return {
      right: c.id,
      options,
      show: {
        birthplace: c.birthplace,
        birthYear: c.birthYear,
        faces: options.map((id) => hiddenPortraitUrl(byId.get(id)!, codec)),
        nation,
      },
      reveal: () => ({ answer: toRevealedAnswer(c, category), names: options.map((id) => byId.get(id)!.name), births: options.map((id) => byId.get(id)!.birthplace.countryCode) }),
    };
  }

  function voiceRound(v: VoiceClip): Round {
    return {
      right: v.lang,
      options: [],
      // The token hides the file name, which starts with the language code.
      show: { voiceUrl: `/api/voice/${codec.encode(v.id)}` },
      reveal: () => ({ language: v.lang, countries: languageCountries(v.lang) }),
      pin: {
        hitKm: HIT_KM,
        measure: (p) => {
          const n = nearestPlace(v.lang, p.lat, p.lng);
          return { distanceKm: n.distanceKm, spot: { lat: n.place.lat, lng: n.place.lng } };
        },
        fallback: { lat: LANGUAGE_PLACES[v.lang][0].lat, lng: LANGUAGE_PLACES[v.lang][0].lng },
      },
    };
  }

  function tuneRound(t: Tune): Round {
    return {
      right: t.id,
      options: [],
      show: { voiceUrl: `/api/voice/${codec.encode(`tune:${t.id}`)}` },
      reveal: () => ({ tune: { title: t.title, by: t.by }, countries: tuneCountries(t) }),
      pin: {
        hitKm: HIT_KM,
        measure: (p) => {
          const n = nearestTunePlace(t, p.lat, p.lng);
          return { distanceKm: n.distanceKm, spot: { lat: n.place.lat, lng: n.place.lng } };
        },
        fallback: { lat: t.places[0].lat, lng: t.places[0].lng },
      },
    };
  }

  function clipRound(c: Clip): Round {
    return {
      right: c.id,
      options: [],
      show: { clip: { yt: c.yt, from: c.from } },
      reveal: () => ({ clip: { title: c.title, by: c.by, yt: c.yt }, countries: clipCountries(c) }),
      pin: {
        hitKm: HIT_KM,
        measure: (p) => {
          const n = nearestClipPlace(c, p.lat, p.lng);
          return { distanceKm: n.distanceKm, spot: { lat: n.place.lat, lng: n.place.lng } };
        },
        fallback: { lat: c.places[0].lat, lng: c.places[0].lng },
      },
    };
  }

  function openRound(s: QuizSession): Record<string, unknown> {
    const next = s.deck[s.index];
    s.round = next.open();
    if (next.person && s.playerId) seen.mark([s.playerId], [next.person]);
    s.startedAt = Date.now();
    return { roundIndex: s.index, durationSec: roundMs(s) / 1000, ...s.round.show };
  }

  function buildDeck(mode: RecordMode, category: CategoryFilter, pins: boolean, history: History): Deck {
    if (mode === 'tune') return pickRandomSample(tunes, FIXED_ROUNDS).map((t) => ({ open: () => tuneRound(t) }));
    if (isVoice(mode)) {
      const deck = voiceDeck(voices);
      return (mode === 'lang' ? deck.slice(0, FIXED_ROUNDS) : deck).map((v) => ({ open: () => voiceRound(v) }));
    }
    const pool = filterByCategory(celebrities, category);
    if (mode === 'who') {
      const { fresh, old } = splitSeen(pool, history);
      const ordered = pickRandomSample(fresh, fresh.length);
      const people = fresh.length >= FIXED_ROUNDS ? mixAbroad(ordered, FIXED_ROUNDS) : [...ordered, ...old].slice(0, FIXED_ROUNDS);
      return people.map((c) => ({ person: c.id, open: () => faceRound(c, category) }));
    }
    const { fresh, old } = splitSeen(pool, history);
    const deck = isOrigin(category) ? freshFirst(pool, history) : [...survivalDeck(fresh, pins), ...old];
    return deck.map((c) => ({ person: c.id, open: () => (pins ? birthPinRound(c, category) : countryRound(c, category)) }));
  }

  const startSchema = z.object({
    mode: z.enum(RECORD_MODES),
    category: z.string().max(120).default('all'),
    pins: z.boolean().default(false),
    playerId: z.string().max(64).optional(),
    playerToken: z.string().max(200).optional(),
    nickname: z.string().max(200).optional(),
  });

  router.post('/api/quiz/start', limiter, async (req: Request, res: Response) => {
    const parsed = startSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid parameters' });
      return;
    }
    const { mode, playerId, playerToken, nickname } = parsed.data;
    const category = parseCategory(parsed.data.category);
    // "Which of these faces has roots in X?" would be judging looks, so that mode is birthplace only.
    if (!category || (mode === 'who' && isOrigin(category)) || (isSound(mode) && category !== 'all')) {
      res.status(400).json({ error: 'Invalid category' });
      return;
    }
    const player = identity.verify(playerId, playerToken) ? playerId! : null;
    if (player) await seen.load([player]);
    const asRounds = (clips: Clip[]): Deck => clips.map((c) => ({ open: () => clipRound(c) }));
    const viral = mode === 'viral' ? clipDeck(FIXED_ROUNDS) : null;
    const deck = viral ? asRounds(viral.deck) : buildDeck(mode, category, parsed.data.pins, player ? seen.of([player]) : NO_HISTORY);
    if (deck.length < MIN_POOL) {
      res.status(400).json({ error: 'Category too small for this mode' });
      return;
    }
    const s: QuizSession = {
      mode,
      category,
      deck,
      spares: viral ? asRounds(viral.spares).slice(0, MAX_SWAPS) : [],
      round: { right: '', options: [], show: {}, reveal: () => ({}) },
      index: 0,
      lives: LIVES,
      score: 0,
      correctCount: 0,
      startedAt: 0,
      over: false,
      playerId: player,
      nickname: cleanText(nickname, 24) || 'Player',
      createdAt: Date.now(),
    };
    const sessionId = crypto.randomUUID();
    const round = openRound(s);
    putBounded(sessions, sessionId, s);
    res.json({
      sessionId,
      mode,
      lives: hasLives(mode) ? LIVES : null,
      totalRounds: hasLives(mode) ? null : s.deck.length,
      round,
    });
  });

  const answerSchema = z.object({
    sessionId: z.string().uuid(),
    roundIndex: z.number().int().min(0),
    // Exactly one of these fits the mode; null means the time ran out.
    choice: z.number().int().min(0).max(3).nullable().optional(),
    guess: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).nullable().optional(),
  });

  router.post('/api/quiz/answer', limiter, async (req: Request, res: Response) => {
    const parsed = answerSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid answer' });
      return;
    }
    const { sessionId, roundIndex, choice, guess } = parsed.data;
    const s = sessions.get(sessionId);
    // startedAt === 0 means the round was already answered and "next" was not called yet.
    if (!s || s.over || roundIndex !== s.index || s.startedAt === 0) {
      res.status(409).json({ error: 'Round is not open' });
      return;
    }
    const target = s.round.pin;
    const pinned = target !== undefined;
    if ((pinned ? guess : choice) === undefined || (pinned ? choice : guess) !== undefined) {
      res.status(400).json({ error: 'Invalid answer' });
      return;
    }
    const elapsed = Date.now() - s.startedAt;
    s.startedAt = 0;
    const right = s.round.options.indexOf(s.round.right);
    const timedOut = (pinned ? guess : choice) === null || elapsed > roundMs(s) + LATENCY_MS;
    const near = target && guess && !timedOut ? target.measure(guess) : null;
    const correct = target ? near !== null && near.distanceKm <= target.hitKm : !timedOut && choice === right;
    let gained = 0;
    if (correct) {
      s.correctCount += 1;
    } else if (hasLives(s.mode)) {
      s.lives -= 1;
    }
    if (hasLives(s.mode)) gained = correct ? 1 : 0;
    else if (near) gained = correct ? 5000 : calculateScore(near.distanceKm, { mapScaleKm: LANGUAGE_SCALE_KM }).score;
    else if (correct) gained = 500 + Math.round(500 * Math.max(0, 1 - elapsed / ROUND_MS[s.mode]));
    s.score += gained;
    s.over = s.index + 1 >= s.deck.length || s.lives <= 0;

    let best: number | null = null;
    // Only the full pool is ranked; smaller mixes are easier or harder.
    if (s.over && s.playerId && s.category === 'all') {
      best = await store.recordModeScore(s.mode, s.playerId, s.nickname, s.score);
    }
    res.json({
      correct,
      timedOut,
      // A language hit needs no second pin; a miss shows the closest place that was right.
      ...(target ? { distanceKm: near?.distanceKm ?? null, spot: near?.spot ?? target.fallback } : { correctChoice: right }),
      gained,
      score: s.score,
      correctCount: s.correctCount,
      lives: hasLives(s.mode) ? s.lives : null,
      over: s.over,
      best,
      ...s.round.reveal(),
    });
    if (s.over) sessions.delete(sessionId);
  });

  /** The video of the open round does not play: same round, another video, a fresh clock. */
  router.post('/api/quiz/swap', limiter, (req: Request, res: Response) => {
    const s = sessions.get(String((req.body ?? {}).sessionId ?? ''));
    const spare = s && !s.over && s.startedAt !== 0 ? s.spares.pop() : undefined;
    if (!s || !spare) {
      res.status(409).json({ error: 'No other video' });
      return;
    }
    s.deck[s.index] = spare;
    res.json(openRound(s));
  });

  router.post('/api/quiz/next', limiter, (req: Request, res: Response) => {
    const s = sessions.get(String((req.body ?? {}).sessionId ?? ''));
    if (!s || s.over || s.startedAt !== 0) {
      res.status(409).json({ error: 'No next round' });
      return;
    }
    s.index += 1;
    res.json(openRound(s));
  });
}
