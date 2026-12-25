import type { DataStore } from '../db/store.js';
import type { Celebrity } from '../types.js';
import { logError } from './safe.js';
import { pickRandomSample } from './scoring.js';

/** Celebrity id -> how many people ago it was asked (0 = the latest). */
export type History = ReadonlyMap<string, number>;
export const NO_HISTORY: History = new Map();

const MAX_IDS = 3000;
const MAX_PLAYERS = 5000;
const SAVE_DELAY_MS = 1500;

/**
 * Who has already been asked to whom, shared by every mode. Players are kept in
 * memory while they play and written to the database in small batches.
 */
export class SeenPeople {
  private lists = new Map<string, string[]>(); // oldest first
  private dirty = new Set<string>();
  private timer: NodeJS.Timeout | null = null;

  constructor(private store: DataStore) {}

  /** Must be awaited before `of` or `mark` is used for these players. */
  async load(playerIds: string[]): Promise<void> {
    await Promise.all(
      playerIds.map(async (id) => {
        const known = this.lists.get(id);
        const list = known ?? (await this.store.getSeen(id));
        if (!known && this.lists.has(id)) return; // loaded meanwhile, maybe with newer entries
        this.lists.delete(id); // move to the end: recently used
        this.lists.set(id, list);
      })
    );
    for (const id of this.lists.keys()) {
      if (this.lists.size <= MAX_PLAYERS) break;
      if (!this.dirty.has(id) && !playerIds.includes(id)) this.lists.delete(id);
    }
  }

  /** With several players, somebody seen by any of them counts as seen. */
  of(playerIds: string[]): History {
    const out = new Map<string, number>();
    for (const p of playerIds) {
      const list = this.lists.get(p) ?? [];
      list.forEach((id, i) => out.set(id, Math.min(out.get(id) ?? Infinity, list.length - 1 - i)));
    }
    return out;
  }

  mark(playerIds: string[], celebrityIds: string[]): void {
    for (const p of playerIds) {
      const list = this.lists.get(p);
      if (!list) continue;
      const now = new Set(celebrityIds);
      this.lists.set(p, [...list.filter((id) => !now.has(id)), ...now].slice(-MAX_IDS));
      this.dirty.add(p);
    }
    if (this.dirty.size > 0) this.timer ??= setTimeout(() => void this.flush(), SAVE_DELAY_MS).unref();
  }

  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const ids = [...this.dirty];
    this.dirty.clear();
    for (const p of ids) {
      try {
        const list = this.lists.get(p);
        if (list) await this.store.saveSeen(p, list);
      } catch (err) {
        logError('seen', err);
      }
    }
  }

  forget(playerId: string): void {
    this.lists.delete(playerId);
    this.dirty.delete(playerId);
  }
}

/** People nobody here has been asked about, and the others with the longest-ago first. */
export function splitSeen(pool: Celebrity[], seen: History): { fresh: Celebrity[]; old: Celebrity[] } {
  return {
    fresh: pool.filter((c) => !seen.has(c.id)),
    old: pool.filter((c) => seen.has(c.id)).sort((a, b) => seen.get(b.id)! - seen.get(a.id)!),
  };
}

/** Repeats only start once the whole pool has been asked. */
export function freshFirst(pool: Celebrity[], seen: History): Celebrity[] {
  const { fresh, old } = splitSeen(pool, seen);
  return [...pickRandomSample(fresh, fresh.length), ...old];
}
