import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { clientKey } from '../game/clientIp.js';
import { z } from 'zod';
import type { DataStore } from '../db/store.js';
import type { Identity } from '../game/identity.js';
import { filterByCategory, isOrigin, parseCategory } from '../game/categories.js';
import {
  DAILY_SETS_PER_DAY,
  getPuzzleNumber,
  getUtcDateKey,
  selectDailyCelebrities,
  selectSeededCelebrities,
} from '../game/daily.js';
import type { PortraitCodec } from '../game/portraitCodec.js';
import { cleanText } from '../game/safe.js';
import {
  type Prompter,
  calculateScore,
  drawRounds,
  guessDistanceKm,
  mapScaleFor,
  toRevealedAnswer,
} from '../game/scoring.js';
import type { CategoryFilter, Celebrity, StoredChallenge } from '../types.js';
import { NO_HISTORY, type SeenPeople } from '../game/seen.js';
import type { Tune } from '../game/tunes.js';
import type { VoiceClip } from '../game/voices.js';
import { registerQuizRoutes } from './quiz.js';

const CATEGORY = z.string().max(120).transform((v, ctx) => {
  const c = parseCategory(v);
  if (c) return c;
  ctx.addIssue({ code: 'custom', message: 'Unknown category' });
  return z.NEVER;
});
const LAT = z.number().min(-90).max(90).optional();
const LNG = z.number().min(-180).max(180).optional();
const nicknameSchema = z.string().max(200).transform((v) => cleanText(v, 24) || 'Player');

interface SoloSession {
  category: CategoryFilter;
  faceOnly: boolean;
  rounds: Celebrity[];
  results: Map<number, RoundResult>;
  createdAt: number;
}

/**
 * Server-side record of a single Daily play. The ONLY scores that count toward
 * the leaderboard are the ones the server computed from this play's guesses.
 */
interface DailyPlay {
  dateKey: string;
  set: number;
  faceOnly: boolean;
  rounds: Celebrity[];
  results: Map<number, RoundResult>;
  submitted: boolean;
  createdAt: number;
}

function scoreRound(
  celeb: Celebrity,
  guess: { roundIndex: number; lat?: number; lng?: number; timedOut: boolean },
  options: { faceOnly: boolean; category: CategoryFilter }
) {
  const answer = toRevealedAnswer(celeb, options.category);
  if (guess.timedOut || guess.lat == null || guess.lng == null) {
    return {
      roundIndex: guess.roundIndex,
      guessLat: null,
      guessLng: null,
      distanceKm: 20000,
      baseScore: 0,
      bonusMultiplier: options.faceOnly ? 1.25 : 1,
      score: 0,
      bullseye: false,
      timedOut: true,
      answer,
    };
  }
  const dist = guessDistanceKm(guess.lat, guess.lng, celeb, options.category);
  return {
    roundIndex: guess.roundIndex,
    guessLat: guess.lat,
    guessLng: guess.lng,
    ...calculateScore(dist, { faceOnly: options.faceOnly, mapScaleKm: mapScaleFor(celeb, options.category) }),
    timedOut: false,
    answer,
  };
}
type RoundResult = ReturnType<typeof scoreRound>;

/** Oldest-first eviction, so in-memory sessions can never grow without bound. */
const MAX_SESSIONS = 20_000;
export function putBounded<V>(map: Map<string, V>, key: string, value: V): void {
  if (map.size >= MAX_SESSIONS) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

const CHALLENGE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeChallengeCode(): string {
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += CHALLENGE_ALPHABET[crypto.randomInt(0, CHALLENGE_ALPHABET.length)];
  }
  return out;
}

export function createApiRouter(options: {
  celebrities: Celebrity[];
  store: DataStore;
  portraitsDir: string;
  voicesDir: string;
  voices: VoiceClip[];
  tunesDir: string;
  tunes: Tune[];
  seen: SeenPeople;
  identity: Identity;
  codec: PortraitCodec;
  prompt: Prompter;
}): express.Router {
  const { celebrities, store, portraitsDir, voicesDir, voices, tunesDir, tunes, seen, identity, codec, prompt } = options;
  const router = express.Router();
  const soloSessions = new Map<string, SoloSession>();
  const dailyPlays = new Map<string, DailyPlay>();
  /** What a sound token may point to, and the file it plays. */
  const sounds = new Map([
    ...voices.map((v) => [v.id, { root: voicesDir, file: `${v.id}.mp3` }] as const),
    ...tunes.map((t) => [`tune:${t.id}`, { root: tunesDir, file: `${t.id}.mp3` }] as const),
  ]);
  const celebById = new Map(celebrities.map((c) => [c.id, c]));

  const startedAt = Date.now();

  // Periodic memory cleanup for stale in-memory sessions (older than 6 hours).
  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - 6 * 60 * 60 * 1000;
    for (const [id, s] of soloSessions) {
      if (s.createdAt < cutoff) soloSessions.delete(id);
    }
    for (const [token, p] of dailyPlays) {
      if (p.createdAt < cutoff) dailyPlays.delete(token);
    }
  }, 30 * 60 * 1000);
  cleanupTimer.unref();

  // Rate limiters (keyed by client IP; requires `trust proxy` behind Caddy).
  // `writeLimiter` guards state-changing / leaderboard-affecting endpoints
  // against spam, score flooding, and takedown abuse.
  const writeLimiter = rateLimit({
    windowMs: 60_000,
    keyGenerator: (req) => clientKey(req.ip),
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests, slow down.' },
  });
  // `playLimiter` is generous enough for normal play (~5 guesses/round set)
  // but still caps automated hammering of the guess/session endpoints.
  const playLimiter = rateLimit({
    windowMs: 60_000,
    keyGenerator: (req) => clientKey(req.ip),
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests, slow down.' },
  });

  // Photos, recordings and everything else together: far above real play, but it
  // stops a script from copying the whole archive or flooding the server.
  router.use(rateLimit({
    windowMs: 60_000,
    max: 600,
    skip: (req) => req.path === '/health',
    keyGenerator: (req) => clientKey(req.ip),
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests, slow down.' },
  }));

  router.get('/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      celebritiesCount: celebrities.length,
      footballCount: celebrities.filter((c) => c.category === 'football').length,
      hollywoodCount: celebrities.filter((c) => c.category === 'hollywood').length,
      storage: store.kind,
      uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
    });
  });

  // Portraits for modes where the name is hidden: the URL carries a one-off token.
  router.get('/portraits/h/:token', async (req: Request, res: Response) => {
    const id = codec.decode(String(req.params.token || ''));
    if (!id || !celebById.has(id)) {
      res.status(404).json({ error: 'Portrait not found' });
      return;
    }
    await servePortrait(path.basename(celebById.get(id)!.image.portraitPath || `${id}.jpg`), res);
  });

  // Recordings for the language game, behind the same kind of one-off token.
  router.get('/api/voice/:token', (req: Request, res: Response) => {
    const id = codec.decode(String(req.params.token || ''));
    const sound = id ? sounds.get(id) : undefined;
    if (!sound) {
      res.status(404).json({ error: 'Recording not found' });
      return;
    }
    // Express would derive the ETag from the file, so every token of one recording
    // would share it and the answer could be looked up without listening.
    res.sendFile(sound.file, {
      root: sound.root,
      lastModified: false,
      cacheControl: false,
      headers: { 'Cache-Control': 'private, max-age=600', ETag: `"${String(req.params.token).slice(0, 16)}"` },
    });
  });

  // Portrait serving with safe on-demand cached proxy fallback
  router.get('/portraits/:filename', async (req: Request, res: Response) => {
    const rawName = path.basename(String(req.params.filename || ''));
    if (!/^[a-z0-9-]+\.(jpg|jpeg|png|webp)$/i.test(rawName)) {
      res.status(400).json({ error: 'Invalid filename' });
      return;
    }
    // The stored file may have another extension than the one asked for.
    const known = celebById.get(rawName.replace(/\.\w+$/, ''))?.image.portraitPath;
    await servePortrait(known ? path.basename(known) : rawName, res);
  });

  async function servePortrait(rawName: string, res: Response): Promise<void> {
    const localPath = path.join(portraitsDir, rawName);
    try {
      await fs.access(localPath);
      res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');
      // `root` keeps the lookup inside the folder and works when a parent folder starts with a dot.
      res.sendFile(rawName, { root: portraitsDir });
      return;
    } catch {
      // Try on-demand fallback from Wikimedia Commons remoteFallbackUrl
    }

    const id = rawName.replace(/\.(jpg|jpeg|png|webp)$/i, '');
    const celeb = celebById.get(id);
    if (!celeb?.image.remoteFallbackUrl) {
      res.status(404).json({ error: 'Portrait not found' });
      return;
    }

    try {
      const upstream = await fetch(celeb.image.remoteFallbackUrl, {
        signal: AbortSignal.timeout(8000),
        headers: {
          'User-Agent': 'PinPersonApp/1.0',
          Accept: 'image/*',
        },
      });
      if (!upstream.ok) {
        res.status(502).json({ error: 'Upstream portrait unavailable' });
        return;
      }
      const ct = upstream.headers.get('content-type') ?? 'image/jpeg';
      const buf = Buffer.from(await upstream.arrayBuffer());
      await fs.mkdir(portraitsDir, { recursive: true });
      await fs.writeFile(localPath, buf).catch(() => {});
      res.setHeader('Content-Type', ct);
      res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');
      res.send(buf);
    } catch {
      res.status(502).json({ error: 'Portrait proxy failed' });
    }
  }

  router.get('/api/categories', (_req: Request, res: Response) => {
    const football = celebrities.filter((c) => c.category === 'football').length;
    const hollywood = celebrities.filter((c) => c.category === 'hollywood').length;
    const trAll = filterByCategory(celebrities, 'tr').length;
    const trFootball = filterByCategory(celebrities, 'tr_football').length;
    const trCeleb = filterByCategory(celebrities, 'tr_celeb').length;
    res.json({
      countries: [...new Set(celebrities.map((c) => c.birthplace.countryCode))].sort(),
      // Pool sizes for the mixable groups, so clients can show and disable them.
      groups: Object.fromEntries(
        ['world_football', 'world_celeb', 'superlig', 'turk_football', 'tr_celeb', 'tr_il', 'origin:football', 'origin:hollywood'].map(
          (id) => [id, filterByCategory(celebrities, id).length]
        )
      ),
      categories: [
        { id: 'all', count: celebrities.length, labelTr: 'Karışık', labelEn: 'All Stars' },
        { id: 'football', count: football, labelTr: 'Futbolcular', labelEn: 'Footballers' },
        { id: 'hollywood', count: hollywood, labelTr: 'Film / Dizi / Ünlüler', labelEn: 'Film / TV / Stars' },
        { id: 'tr', count: trAll, labelTr: 'Türkler & Süper Lig', labelEn: 'Turkey & Süper Lig' },
        { id: 'tr_football', count: trFootball, labelTr: 'Süper Lig', labelEn: 'Süper Lig' },
        { id: 'tr_celeb', count: trCeleb, labelTr: 'Türk Ünlüler', labelEn: 'Turkish Stars' },
        { id: 'tr_il', count: filterByCategory(celebrities, 'tr_il').length, labelTr: 'Türkiye İl Avı', labelEn: 'Turkey City Hunt' },
      ],
    });
  });

  // ---- ANONYMOUS IDENTITY ----
  // No login: the server mints a random `playerId` plus the `playerToken` that
  // proves it. It never signs an id the caller asks for, because ids are public
  // on the leaderboard and that would let anyone take over any player.
  router.post('/api/identity', writeLimiter, (_req: Request, res: Response) => {
    res.json(identity.mint());
  });

  // Right to erasure: the token proves whose data this is.
  router.post('/api/me/delete', writeLimiter, async (req: Request, res: Response) => {
    const { playerId, playerToken } = (req.body ?? {}) as Record<string, unknown>;
    if (!identity.verify(playerId, playerToken)) {
      res.status(401).json({ error: 'Invalid player identity' });
      return;
    }
    seen.forget(playerId as string);
    await store.deletePlayer(playerId as string);
    res.json({ ok: true });
  });

  registerQuizRoutes(router, { celebrities, store, identity, codec, prompt, limiter: playLimiter, voices, tunes, seen });

  // ---- SOLO ----
  const soloStartSchema = z.object({
    category: CATEGORY.default('all'),
    faceOnly: z.boolean().default(false),
    count: z.number().int().min(1).max(15).default(5),
    playerId: z.string().max(64).optional(),
    playerToken: z.string().max(200).optional(),
  });

  router.post('/api/solo/start', playLimiter, async (req: Request, res: Response) => {
    const parsed = soloStartSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid parameters', details: parsed.error.flatten() });
      return;
    }
    const { category, count, playerId, playerToken } = parsed.data;
    const player = identity.verify(playerId, playerToken) ? playerId! : null;
    if (player) await seen.load([player]);
    // Guessing roots from a bare face is not a game we offer.
    const faceOnly = parsed.data.faceOnly && !isOrigin(category);
    const pool = filterByCategory(celebrities, category);
    const rounds = drawRounds(pool.length > 0 ? pool : celebrities, category, count, player ? seen.of([player]) : NO_HISTORY);
    // All five are sent at once, so they all count as asked.
    if (player) seen.mark([player], rounds.map((c) => c.id));
    const sessionId = crypto.randomUUID();
    putBounded(soloSessions, sessionId, {
      category,
      faceOnly,
      rounds,
      results: new Map(),
      createdAt: Date.now(),
    });

    res.json({
      sessionId,
      category,
      faceOnly,
      totalRounds: rounds.length,
      rounds: rounds.map((c) => prompt(c, faceOnly, category)),
    });
  });

  const soloGuessSchema = z.object({
    sessionId: z.string().min(1),
    roundIndex: z.number().int().min(0),
    lat: LAT,
    lng: LNG,
    timedOut: z.boolean().default(false),
  });

  router.post('/api/solo/guess', playLimiter, (req: Request, res: Response) => {
    const parsed = soloGuessSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid guess payload' });
      return;
    }
    const { sessionId, roundIndex } = parsed.data;
    const session = soloSessions.get(sessionId);
    if (!session || roundIndex >= session.rounds.length) {
      res.status(404).json({ error: 'Session or round not found' });
      return;
    }
    // First guess wins: asking again returns the same result.
    let result = session.results.get(roundIndex);
    if (!result) {
      result = scoreRound(session.rounds[roundIndex], parsed.data, session);
      session.results.set(roundIndex, result);
    }
    res.json(result);
  });

  // ---- DAILY 5 (2 sets/day = 10 unique rounds/day) ----
  router.get('/api/daily', playLimiter, (req: Request, res: Response) => {
    const faceOnly = req.query.faceOnly === 'true';
    const rawSet = Number(req.query.set ?? 1);
    const set = rawSet === 2 ? 2 : 1;
    const dateKey = getUtcDateKey();
    const puzzleNumber = getPuzzleNumber(dateKey);
    const rounds = selectDailyCelebrities(celebrities, dateKey, set);

    // Issue an opaque server-side play token. The leaderboard total for this
    // play is derived ONLY from guesses recorded against this token below.
    const playToken = crypto.randomUUID();
    putBounded(dailyPlays, playToken, {
      dateKey,
      set,
      faceOnly,
      rounds,
      results: new Map(),
      submitted: false,
      createdAt: Date.now(),
    });

    res.json({
      dateKey,
      puzzleNumber,
      set,
      setsPerDay: DAILY_SETS_PER_DAY,
      faceOnly,
      playToken,
      totalRounds: rounds.length,
      rounds: rounds.map((c) => prompt(c, faceOnly, 'all')),
    });
  });

  // The play token fixes the date, set and face mode, so a client cannot ask for
  // another day's answers or claim the face-mode bonus afterwards.
  const dailyGuessSchema = z.object({
    playToken: z.string().uuid(),
    roundIndex: z.number().int().min(0).max(4),
    lat: LAT,
    lng: LNG,
    timedOut: z.boolean().default(false),
  });

  router.post('/api/daily/guess', playLimiter, (req: Request, res: Response) => {
    const parsed = dailyGuessSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid daily guess payload' });
      return;
    }
    const play = dailyPlays.get(parsed.data.playToken);
    const celeb = play?.rounds[parsed.data.roundIndex];
    if (!play || !celeb) {
      res.status(404).json({ error: 'Unknown or expired play session' });
      return;
    }
    let result = play.results.get(parsed.data.roundIndex);
    if (!result) {
      result = scoreRound(celeb, parsed.data, { faceOnly: play.faceOnly, category: 'all' });
      play.results.set(parsed.data.roundIndex, result);
    }
    res.json(result);
  });

  const dailySubmitSchema = z.object({
    playerId: z.string().min(1).max(64),
    playerToken: z.string().min(1).max(200),
    nickname: nicknameSchema,
    playToken: z.string().uuid(),
  });

  router.post('/api/daily/submit', writeLimiter, async (req: Request, res: Response) => {
    const parsed = dailySubmitSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid daily submission' });
      return;
    }
    const { playerId, playerToken, nickname, playToken } = parsed.data;
    if (!identity.verify(playerId, playerToken)) {
      res.status(401).json({ error: 'Invalid player identity' });
      return;
    }
    const play = dailyPlays.get(playToken);
    if (!play) {
      res.status(400).json({ error: 'Unknown or expired play session' });
      return;
    }
    if (play.results.size < play.rounds.length) {
      res.status(400).json({ error: 'Finish every round first' });
      return;
    }
    if (play.submitted) {
      res.status(409).json({ error: 'Already submitted' });
      return;
    }
    play.submitted = true;
    // Everybody gets the same people here, but the other modes should not repeat them.
    await seen.load([playerId]);
    seen.mark([playerId], play.rounds.map((c) => c.id));
    const results = [...play.results.values()];
    const totalScore = results.reduce((a, r) => a + r.score, 0);
    const avgDistanceKm =
      Math.round((results.reduce((a, r) => a + r.distanceKm, 0) / results.length) * 10) / 10;
    try {
      const { counted } = await store.recordDailyScore({
        playerId,
        nickname,
        dateKey: play.dateKey,
        set: play.set,
        totalScore,
        avgDistanceKm,
      });
      const leaderboard = await store.getDailyLeaderboard(play.dateKey, 25);
      res.json({ counted, totalScore, leaderboard });
    } catch (err) {
      play.submitted = false; // let the client retry
      throw err;
    }
  });

  // ---- ASYNC CHALLENGE LINK (kept 30 days) ----
  const createChallengeSchema = z.object({
    category: CATEGORY.default('all'),
    faceOnly: z.boolean().default(false),
    creatorNickname: nicknameSchema.optional(),
    creatorScore: z.number().int().min(0).max(40000).optional(),
    celebrityIds: z.array(z.string().max(100)).length(5).optional(),
  });

  const challengeView = (c: StoredChallenge, rounds: Celebrity[]) => ({
    code: c.code,
    category: c.category,
    faceOnly: c.faceOnly,
    creatorNickname: c.creatorNickname,
    creatorScore: c.creatorScore,
    totalRounds: rounds.length,
    rounds: rounds.map((r) => prompt(r, c.faceOnly, c.category)),
  });

  const loadChallenge = async (rawCode: unknown) => {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{4,8}$/.test(code)) return null;
    const challenge = await store.getChallenge(code);
    if (!challenge) return null;
    const rounds = challenge.celebrityIds
      .map((id) => celebById.get(id))
      .filter((c): c is Celebrity => Boolean(c));
    return rounds.length > 0 ? { challenge, rounds } : null;
  };

  router.post('/api/challenge/create', writeLimiter, async (req: Request, res: Response) => {
    const parsed = createChallengeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid challenge payload' });
      return;
    }
    const { category, creatorNickname, creatorScore, celebrityIds } = parsed.data;
    const faceOnly = parsed.data.faceOnly && !isOrigin(category);
    const code = makeChallengeCode();
    const rounds = celebrityIds
      ? celebrityIds.map((id) => celebById.get(id))
      : selectSeededCelebrities(celebrities, code, 5, category);
    const allowed = new Set(filterByCategory(celebrities, category));
    if (rounds.length < 5 || rounds.some((c) => !c || !allowed.has(c))) {
      res.status(400).json({ error: 'Unknown celebrity in challenge' });
      return;
    }
    const challenge: StoredChallenge = {
      code,
      category,
      faceOnly,
      celebrityIds: (rounds as Celebrity[]).map((c) => c.id),
      creatorNickname: creatorNickname ?? null,
      creatorScore: creatorScore ?? null,
    };
    await store.saveChallenge(challenge);
    res.json(challengeView(challenge, rounds as Celebrity[]));
  });

  router.get('/api/challenge/:code', playLimiter, async (req: Request, res: Response) => {
    const found = await loadChallenge(req.params.code);
    if (!found) {
      res.status(404).json({ error: 'Challenge code not found' });
      return;
    }
    res.json(challengeView(found.challenge, found.rounds));
  });

  const challengeGuessSchema = z.object({
    roundIndex: z.number().int().min(0).max(4),
    lat: LAT,
    lng: LNG,
    timedOut: z.boolean().default(false),
  });

  router.post('/api/challenge/:code/guess', playLimiter, async (req: Request, res: Response) => {
    const parsed = challengeGuessSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid guess payload' });
      return;
    }
    const found = await loadChallenge(req.params.code);
    const celeb = found?.rounds[parsed.data.roundIndex];
    if (!found || !celeb) {
      res.status(404).json({ error: 'Round not found' });
      return;
    }
    res.json(scoreRound(celeb, parsed.data, found.challenge));
  });

  // ---- LEADERBOARD ----
  router.get('/api/leaderboard', playLimiter, async (req: Request, res: Response) => {
    const dateKey =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : getUtcDateKey();
    const [daily, elo, survival, who, voice, voiceSurvival, tune, viral] = await Promise.all([
      store.getDailyLeaderboard(dateKey, 25),
      store.getEloLeaderboard(25),
      store.getModeLeaderboard('survival', 25),
      store.getModeLeaderboard('who', 25),
      store.getModeLeaderboard('lang', 25),
      store.getModeLeaderboard('lang_survival', 25),
      store.getModeLeaderboard('tune', 25),
      store.getModeLeaderboard('viral', 25),
    ]);
    res.json({ dateKey, daily, elo, survival, who, lang: voice, lang_survival: voiceSurvival, tune, viral });
  });

  // ---- CAMPAIGN LINKS (?k=tt-dil): a daily total per link, nothing about the visitor ----
  const visitSchema = z.object({ k: z.string().regex(/^(tt|ig|yt)-[a-z0-9-]{1,20}$/) });
  router.post('/api/visit', writeLimiter, async (req: Request, res: Response) => {
    const parsed = visitSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Unknown link' });
      return;
    }
    await store.recordVisit(parsed.data.k);
    res.status(204).end();
  });

  // ---- LEGAL CREDITS & NOTICE/TAKEDOWN ----
  router.get('/api/credits', (_req: Request, res: Response) => {
    res.json({
      disclaimer:
        'Independent geography and general knowledge game. Not affiliated with or endorsed by any athlete, actor, club, league, or agency.',
      takedownContact: '/api/takedown',
      credits: celebrities.map((c) => ({
        id: c.id,
        name: c.name,
        category: c.category,
        wikidataId: c.wikidataId,
        author: c.image.author,
        license: c.image.license,
        sourceUrl: c.image.sourceUrl,
      })),
    });
  });

  const takedownSchema = z.object({
    celebrityId: z.string().max(100).transform((v) => cleanText(v, 100)).optional(),
    name: z.string().max(200).transform((v) => cleanText(v, 100)).pipe(z.string().min(2)),
    email: z.string().email().max(150),
    reason: z.string().max(2000).transform((v) => cleanText(v, 1000)).pipe(z.string().min(5)),
  });

  router.post('/api/takedown', writeLimiter, async (req: Request, res: Response) => {
    const parsed = takedownSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid takedown request' });
      return;
    }
    const saved = await store.recordTakedownRequest(parsed.data);
    res.status(201).json({
      ok: true,
      ticketId: saved.id,
      message: 'Talebiniz alındı; 24 saat içinde incelenecektir.',
    });
  });

  return router;
}
