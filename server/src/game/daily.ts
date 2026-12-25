import type { CategoryFilter, Celebrity } from '../types.js';
import { filterByCategory } from './categories.js';

const DAILY_EPOCH_UTC = Date.UTC(2026, 11, 1); // #1 begins Dec 2026
const MAX_DAY_INDEX = 36_500; // 100 years
export const DAILY_SETS_PER_DAY = 2;
export const DAILY_ROUNDS_PER_SET = 5;

export function getUtcDateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function getDayIndex(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  const currentUtc = Date.UTC(y, (m ?? 1) - 1, d ?? 1);
  const idx = Math.floor((currentUtc - DAILY_EPOCH_UTC) / (1000 * 60 * 60 * 24));
  // pickDayPool walks every cycle up to this day, so an absurd date would block the CPU.
  return Number.isFinite(idx) ? Math.max(0, Math.min(MAX_DAY_INDEX, idx)) : 0;
}

export function getPuzzleNumber(dateKey: string): number {
  return getDayIndex(dateKey) + 1;
}

function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededShuffle<T>(arr: T[], rand: () => number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Deterministic non-overlapping 10-per-day pool (2 sets × 5 celebrities).
 * With 120 celebrities (60 football + 60 hollywood), a cycle lasts 12 full days
 * with ZERO repeats between Set 1, Set 2, yesterday, or the previous 10 days.
 */
function pickDayPool(all: Celebrity[], dayIndex: number): Celebrity[] {
  const footballSorted = [...all.filter((c) => c.category === 'football')].sort((a, b) =>
    a.id.localeCompare(b.id)
  );
  const hollywoodSorted = [...all.filter((c) => c.category === 'hollywood')].sort((a, b) =>
    a.id.localeCompare(b.id)
  );

  const perCatPerDay = DAILY_ROUNDS_PER_SET; // 5 football + 5 hollywood = 10 unique/day
  const daysPerCycle = Math.max(
    1,
    Math.floor(Math.min(footballSorted.length, hollywoodSorted.length) / perCatPerDay)
  );

  const cycleIdx = Math.floor(dayIndex / daysPerCycle);
  const pos = dayIndex % daysPerCycle;

  let prevTailIds = new Set<string>();
  let fb: Celebrity[] = [];
  let hw: Celebrity[] = [];

  for (let c = 0; c <= cycleIdx; c++) {
    const r = createMulberry32(hashSeed(`faceguessr-cycle-v2-${c}`));
    let fbArr = seededShuffle(footballSorted, r);
    let hwArr = seededShuffle(hollywoodSorted, r);
    if (prevTailIds.size > 0) {
      fbArr = [...fbArr.filter((x) => !prevTailIds.has(x.id)), ...fbArr.filter((x) => prevTailIds.has(x.id))];
      hwArr = [...hwArr.filter((x) => !prevTailIds.has(x.id)), ...hwArr.filter((x) => prevTailIds.has(x.id))];
    }
    const tailStart = (daysPerCycle - 1) * perCatPerDay;
    prevTailIds = new Set([
      ...fbArr.slice(tailStart, tailStart + perCatPerDay).map((x) => x.id),
      ...hwArr.slice(tailStart, tailStart + perCatPerDay).map((x) => x.id),
    ]);
    fb = fbArr;
    hw = hwArr;
  }

  const fbSlice = fb.slice(pos * perCatPerDay, (pos + 1) * perCatPerDay);
  const hwSlice = hw.slice(pos * perCatPerDay, (pos + 1) * perCatPerDay);

  // Set 1: 2F + 2H + 1 (shuffled mix); Set 2: remaining 3F + 3H -> 5 balanced unique picks
  const set1 = [fbSlice[0], hwSlice[0], fbSlice[1], hwSlice[1], fbSlice[2]].filter(Boolean);
  const set2 = [hwSlice[2], fbSlice[3], hwSlice[3], fbSlice[4], hwSlice[4]].filter(Boolean);

  const r1 = createMulberry32(hashSeed(`faceguessr-order-v2-${dayIndex}-1`));
  const r2 = createMulberry32(hashSeed(`faceguessr-order-v2-${dayIndex}-2`));
  const combined = [...seededShuffle(set1, r1), ...seededShuffle(set2, r2)];

  // Safety fallback if a tiny test pool has < 10 entries
  if (combined.length >= DAILY_ROUNDS_PER_SET * DAILY_SETS_PER_DAY) {
    return combined;
  }
  const used = new Set(combined.map((c) => c.id));
  const extra = all.filter((c) => !used.has(c.id));
  return [...combined, ...extra].slice(0, Math.min(all.length, DAILY_ROUNDS_PER_SET * DAILY_SETS_PER_DAY));
}

/**
 * Deterministic Daily 5 selection (supports set 1 or set 2 — 10 unique celebs/day,
 * zero overlap with yesterday).
 */
export function selectDailyCelebrities(
  all: Celebrity[],
  dateKey: string,
  setNumber = 1
): Celebrity[] {
  const safeSet = setNumber === 2 ? 2 : 1;
  // Everybody gets the same people, so the least known ones stay out of the daily game.
  const known = all.filter((c) => c.difficultyTier < 3);
  const pool = pickDayPool(known, getDayIndex(dateKey));
  const start = (safeSet - 1) * DAILY_ROUNDS_PER_SET;
  const slice = pool.slice(start, start + DAILY_ROUNDS_PER_SET);
  return slice.length > 0 ? slice : pool.slice(0, DAILY_ROUNDS_PER_SET);
}

export function selectSeededCelebrities(
  all: Celebrity[],
  seed: string,
  count = 5,
  category: CategoryFilter = 'all'
): Celebrity[] {
  const pool = filterByCategory(all, category);
  const rand = createMulberry32(hashSeed(`challenge-${seed}`));
  return seededShuffle(pool, rand).slice(0, Math.min(count, pool.length));
}
