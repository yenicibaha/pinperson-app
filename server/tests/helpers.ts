import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { io as createClient, type Socket } from 'socket.io-client';
import { PostgresStore } from '../src/db/postgres.js';
import { startServer } from '../src/index.js';
import type { Celebrity } from '../src/types.js';

export const CELEBS: Celebrity[] = JSON.parse(
  fs.readFileSync(new URL('../data/celebrities.json', import.meta.url), 'utf8')
);

/** The production SQL on a real (embedded) PostgreSQL. */
export async function pgStore() {
  const db = new PGlite();
  const store = new PostgresStore({
    query: (sql, params) => db.query(sql, params as any[]) as any,
    end: () => db.close(),
  });
  await store.init();
  return { store, db };
}

let ipSeq = 1;
export const freshIp = () => `10.0.${ipSeq >> 8}.${ipSeq++ & 255}`;

export async function boot(ghostWaitMs = 200) {
  const { store, db } = await pgStore();
  const srv = await startServer({ port: 0, host: '127.0.0.1', ghostWaitMs, store });
  const base = `http://127.0.0.1:${(srv.httpServer.address() as { port: number }).port}`;
  const get = (p: string, ip = freshIp()) => fetch(base + p, { headers: { 'x-forwarded-for': ip } });
  const post = async (p: string, body: unknown, ip = freshIp()) => {
    const r = await fetch(base + p, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { status: r.status, body: (await r.json()) as any };
  };
  const player = async (nickname = 'P') => ({ ...(await post('/api/identity', {})).body, nickname });
  const sockets: Socket[] = [];
  const connect = (ip = freshIp()) =>
    new Promise<Socket>((resolve, reject) => {
      const c = createClient(base, {
        transports: ['websocket'],
        forceNew: true,
        reconnection: false,
        extraHeaders: { 'x-forwarded-for': ip },
      });
      sockets.push(c);
      c.once('connect', () => resolve(c));
      c.once('connect_error', reject);
    });
  const close = async () => {
    sockets.forEach((s) => s.disconnect());
    await srv.shutdown();
  };
  return { srv, store, db, base, get, post, player, connect, close };
}
export type Boot = Awaited<ReturnType<typeof boot>>;

export function next<T = any>(s: Socket, event: string, ms = 5000, ok: (d: T) => boolean = () => true): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      s.off(event, h);
      reject(new Error(`timeout: ${event}`));
    }, ms);
    const h = (d: T) => {
      if (!ok(d)) return;
      clearTimeout(t);
      s.off(event, h);
      resolve(d);
    };
    s.on(event, h);
  });
}
export const never = (s: Socket, event: string, ms: number) =>
  next(s, event, ms).then(
    () => false,
    () => true
  );
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const truth = (name: string | null) => CELEBS.find((c) => c.name === name)!.birthplace;
