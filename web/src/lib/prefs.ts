import { API_BASE } from './api';

const KEY = 'fg:';

function read<T>(k: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(KEY + k);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}
function write(k: string, v: unknown) {
  try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch { /* private mode */ }
}

/**
 * Cached anonymous id, returned synchronously so the UI can mark "this is me".
 * The real one comes signed from the server, see `ensureIdentity()`.
 */
export function playerId(): string {
  let id = read<string>('pid', '');
  if (!id) {
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    id = 'w-' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    write('pid', id);
  }
  return id;
}

/** The server-issued signature for `playerId()`. Empty until bootstrapped. */
export function playerToken(): string {
  return read<string>('ptok', '');
}

let identityPromise: Promise<{ playerId: string; playerToken: string }> | null = null;

/**
 * Fetch (once) an id signed by the server. The server never signs an id chosen by
 * the client, so an old unsigned id is replaced. Offline, solo play still works;
 * only leaderboards, duels and parties need the token.
 */
export function ensureIdentity(): Promise<{ playerId: string; playerToken: string }> {
  const cachedId = read<string>('pid', '');
  const cachedTok = read<string>('ptok', '');
  if (cachedId && cachedTok) {
    return Promise.resolve({ playerId: cachedId, playerToken: cachedTok });
  }
  if (identityPromise) return identityPromise;

  identityPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/api/identity`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (!res.ok) throw new Error('identity bootstrap failed');
      const data = (await res.json()) as { playerId: string; playerToken: string };
      if (!data?.playerId || !data?.playerToken) throw new Error('malformed identity');
      write('pid', data.playerId);
      write('ptok', data.playerToken);
      return data;
    } catch {
      // Offline / server down: keep the local id so solo play is unaffected.
      identityPromise = null; // allow a later retry
      return { playerId: playerId(), playerToken: '' };
    }
  })();
  return identityPromise;
}

/** Drop a rejected identity (the server's signing key changed) so a new one is fetched. */
export function resetIdentity(): void {
  write('pid', '');
  write('ptok', '');
  identityPromise = null;
}

export function clearAll(): void {
  identityPromise = null;
  try {
    Object.keys(localStorage).filter((k) => k.startsWith(KEY)).forEach((k) => localStorage.removeItem(k));
  } catch { /* private mode */ }
}

/** Best local result of a mode. Returns true when `score` is a new record. */
export function bestOf(mode: string): number { return read<number>(`best:${mode}`, 0); }
export function saveBest(mode: string, score: number): boolean {
  if (score <= bestOf(mode)) return false;
  write(`best:${mode}`, score);
  return true;
}

export const getNickname = () => read<string>('nick', 'Oyuncu');
export const setNickname = (n: string) => write('nick', Array.from(n.trim() || 'Oyuncu').slice(0, 20).join(''));

export const getHardMap = () => read<boolean>('hard', false);
export const setHardMap = (v: boolean) => write('hard', v);

export const isMuted = () => read<boolean>('muted', false);
export const setMuted = (v: boolean) => write('muted', v);

export const getTimerOn = () => read<boolean>('timer', true);
export const setTimerOn = (v: boolean) => write('timer', v);

export function discovered(): string[] { return read<string[]>('countries', []); }
export function discover(code: string): boolean {
  const c = code.toUpperCase();
  const list = discovered();
  if (!c || list.includes(c)) return false;
  write('countries', [...list, c]);
  return true;
}

export const DAILY_SETS_PER_DAY = 2;

// Non-intrusive interstitial gate: after this many completed free single-player
// games, a fullscreen video ad is shown once at the next game's start (never
// mid-round; Duel/Friend modes are exempt).
export const AD_GATE_EVERY = 3;
export function gamesSinceAd(): number { return read<number>('adgate', 0); }
export function bumpGamesSinceAd(): number {
  const n = gamesSinceAd() + 1;
  write('adgate', n);
  return n;
}
export function resetGamesSinceAd(): void { write('adgate', 0); }

export function streak(): number { return read<number>('streak', 0); }

export function dailySetsCompleted(dateKey: string): number[] {
  const data = read<{ dateKey: string; sets: number[] }>('dailySets', { dateKey: '', sets: [] });
  if (data.dateKey !== dateKey) return [];
  return Array.isArray(data.sets) ? data.sets : [];
}

export function nextDailySet(dateKey: string): number | null {
  const done = dailySetsCompleted(dateKey);
  for (let s = 1; s <= DAILY_SETS_PER_DAY; s++) {
    if (!done.includes(s)) return s;
  }
  return null;
}

export function markDaily(dateKey: string, setNum = 1) {
  const prevSets = dailySetsCompleted(dateKey);
  if (!prevSets.includes(setNum)) {
    write('dailySets', { dateKey, sets: [...prevSets, setNum].sort() });
  }
  const last = read<string | null>('lastDaily', null);
  if (last === dateKey) return;
  let s = 1;
  if (last) {
    const diff = Math.round((Date.parse(dateKey) - Date.parse(last)) / 86400000);
    s = diff === 1 ? streak() + 1 : 1;
  }
  write('streak', s);
  write('lastDaily', dateKey);
}

export const dailyDone = (dateKey: string) =>
  dailySetsCompleted(dateKey).length >= DAILY_SETS_PER_DAY;
