import type { Socket } from 'socket.io';

// Control characters (NUL makes PostgreSQL reject the whole query), zero-width
// and bidi-override characters (used to impersonate other nicknames).
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;

/** Trim, strip unsafe characters and cut to `max` code points. */
export function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  // Cap before the regex so a huge string cannot cost CPU.
  const s = raw.slice(0, max * 8).replace(UNSAFE_CHARS, '').trim();
  return Array.from(s).slice(0, max).join('');
}

/** Real finite numbers only: `Number(obj)` can throw on hostile objects. */
export function finiteNumber(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

export function logError(scope: string, err: unknown): void {
  console.error(`[${scope}]`, err instanceof Error ? err.stack ?? err.message : err);
}

/** Run async work from a timer or event without ever crashing the process. */
export function runSafe(scope: string, fn: () => unknown): void {
  try {
    void Promise.resolve(fn()).catch((err) => logError(scope, err));
  } catch (err) {
    logError(scope, err);
  }
}

const WINDOW_MS = 2000;
const MAX_EVENTS = 60;

/**
 * Register a socket handler that (1) shares one flood budget per connection,
 * (2) always receives a plain object and (3) can never take the server down.
 */
export function onSafe(
  socket: Socket,
  event: string,
  handler: (payload: Record<string, unknown>) => unknown
): void {
  socket.on(event, (raw: unknown) => {
    const now = Date.now();
    const d = socket.data as { winStart?: number; winCount?: number };
    if (!d.winStart || now - d.winStart > WINDOW_MS) {
      d.winStart = now;
      d.winCount = 0;
    }
    d.winCount = (d.winCount ?? 0) + 1;
    if (d.winCount > MAX_EVENTS) return;
    const payload =
      raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    runSafe(event, () => handler(payload));
  });
}
