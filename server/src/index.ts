import 'dotenv/config';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import compression from 'compression';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { Server } from 'socket.io';
import { LocalJsonStore } from './db/localStore.js';
import { PostgresStore } from './db/postgres.js';
import type { DataStore } from './db/store.js';
import { DuelManager } from './game/duelManager.js';
import { DuelTurns } from './game/duelTurns.js';
import { SeenPeople } from './game/seen.js';
import { loadTunes } from './game/tunes.js';
import { loadVoices } from './game/voices.js';
import { PartyManager } from './game/partyManager.js';
import { createPortraitCodec } from './game/portraitCodec.js';
import { createPrompter } from './game/scoring.js';
import { clientKey, createBurstGuard } from './game/clientIp.js';
import { logError } from './game/safe.js';
import { createIdentity, resolvePlayerIdSecret } from './game/identity.js';
import { createApiRouter } from './routes/api.js';
import type { Celebrity } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const PORTRAITS_DIR = path.join(DATA_DIR, 'portraits');
const VOICES_DIR = path.join(DATA_DIR, 'voices');
const TUNES_DIR = path.join(DATA_DIR, 'tunes');
const CELEBRITIES_PATH = path.join(DATA_DIR, 'celebrities.json');

async function loadCelebrities(): Promise<Celebrity[]> {
  try {
    const raw = await fs.readFile(CELEBRITIES_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed as Celebrity[];
    }
  } catch {
    // Fallback below if celebrities.json hasn't been generated yet
  }
  const curatedRaw = await fs.readFile(path.join(DATA_DIR, 'curated-qids.json'), 'utf-8');
  const curated = JSON.parse(curatedRaw) as any[];
  console.warn(
    '[server] celebrities.json not found — falling back to curated-qids.json without local portraits. Run `npm run seed:wikidata`!'
  );
  return curated.map((entry) => ({
    id: entry.id,
    wikidataId: entry.qid,
    name: entry.name,
    category: entry.category,
    birthplace: entry.birthplace,
    birthYear: entry.birthYear,
    difficultyTier: entry.difficultyTier,
    surprise: entry.surprise,
    funFact: entry.funFact,
    image: {
      portraitPath: null,
      remoteFallbackUrl: null,
      sourceUrl: `https://www.wikidata.org/wiki/${entry.qid}`,
      author: 'Wikimedia Commons',
      license: 'Unseeded',
      croppedHeadshot: true,
    },
    verified: true,
  }));
}

async function createStore(): Promise<DataStore> {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (databaseUrl) {
    console.log('[server] Initializing PostgreSQL store...');
    const pgStore = new PostgresStore(databaseUrl);
    await pgStore.init();
    return pgStore;
  }
  console.log('[server] DATABASE_URL not set — using LocalJsonStore (data/runtime.json)');
  const localStore = new LocalJsonStore(path.join(DATA_DIR, 'runtime.json'));
  await localStore.init();
  return localStore;
}

const MAX_SOCKETS_PER_IP = 40; // shared addresses (schools, mobile carriers) stay well below this
const MAX_NEW_SOCKETS_PER_MINUTE = 120;

/** Exact origins plus `https://*.example.com`, which game portals need. */
export function originMatcher(list: string): true | (string | RegExp)[] {
  if (list.trim() === '*') return true;
  return list
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean)
    .map((o) =>
      o.includes('*')
        ? new RegExp(`^${o.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[a-z0-9-]+(?:\\.[a-z0-9-]+)*')}$`, 'i')
        : o
    );
}

export async function startServer(options?: {
  port?: number;
  host?: string;
  ghostWaitMs?: number;
  store?: DataStore;
}) {
  const port = options?.port ?? Number(process.env.PORT ?? 3001);
  const host = options?.host ?? process.env.HOST ?? '0.0.0.0';
  const corsOrigin = process.env.CORS_ORIGIN ?? '*';
  const ghostWaitMs = options?.ghostWaitMs ?? Number(process.env.GHOST_WAIT_MS ?? 5000);

  const [celebrities, store] = await Promise.all([
    loadCelebrities(),
    options?.store ?? createStore(),
  ]);
  const secret = resolvePlayerIdSecret();
  const identity = createIdentity(secret);
  const codec = createPortraitCodec(secret);
  const prompt = createPrompter(codec);
  const seen = new SeenPeople(store);
  const voices = loadVoices(VOICES_DIR);
  const allowOrigin = originMatcher(corsOrigin);

  const app = express();
  // Behind Caddy (single reverse proxy): trust exactly one hop so req.ip is the
  // real client IP for rate limiting, not the proxy's loopback address.
  app.set('trust proxy', 1);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  app.use(compression());
  app.use(cors({ origin: allowOrigin }));
  app.use(express.json({ limit: '16kb' }));

  const tunes = loadTunes(TUNES_DIR);
  app.use(createApiRouter({ celebrities, store, portraitsDir: PORTRAITS_DIR, voicesDir: VOICES_DIR, voices, tunesDir: TUNES_DIR, tunes, seen, identity, codec, prompt }));

  // Bad JSON is the client's fault; anything else is logged, never sent back.
  app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) return next(err);
    const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) logError('http', err);
    res.status(status).json({ error: status === 500 ? 'Internal error' : 'Bad request' });
  });

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: allowOrigin,
      methods: ['GET', 'POST'],
    },
    transports: ['websocket', 'polling'],
    maxHttpBufferSize: 16 * 1024, // duel and party messages are tiny
  });

  // Caddy appends the real address last; earlier entries can be forged by the client.
  const perIp = new Map<string, number>();
  const mayConnect = createBurstGuard(MAX_NEW_SOCKETS_PER_MINUTE);
  io.use((socket, next) => {
    const fwd = String(socket.handshake.headers['x-forwarded-for'] ?? '');
    const ip = clientKey(fwd.split(',').pop()?.trim() || socket.handshake.address);
    if (!mayConnect(ip)) return next(new Error('Too many connections'));
    const open = perIp.get(ip) ?? 0;
    if (open >= MAX_SOCKETS_PER_IP) return next(new Error('Too many connections'));
    perIp.set(ip, open + 1);
    socket.conn.once('close', () => {
      const left = (perIp.get(ip) ?? 1) - 1;
      if (left > 0) perIp.set(ip, left);
      else perIp.delete(ip);
    });
    next();
  });

  const turns = new DuelTurns(celebrities, voices, tunes, codec, prompt);
  const duelManager = new DuelManager(io, store, identity, turns, seen, ghostWaitMs);
  const partyManager = new PartyManager(io, turns, identity, seen);
  io.on('connection', (socket) => {
    duelManager.register(socket);
    partyManager.register(socket);
  });

  await new Promise<void>((resolve) => {
    httpServer.listen(port, host, resolve);
  });

  console.log(
    `[server] Pin Person API + Socket.io listening on http://${host}:${port} (${celebrities.length} celebrities, store=${store.kind})`
  );

  const shutdown = async () => {
    await new Promise<void>((resolve) => io.close(() => resolve()));
    await seen.flush();
    await store.close();
  };

  return { app, httpServer, io, store, shutdown };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.on('unhandledRejection', (err) => logError('unhandledRejection', err));
  startServer().catch((err) => {
    console.error('[server] Fatal startup error:', err);
    process.exit(1);
  });
}
