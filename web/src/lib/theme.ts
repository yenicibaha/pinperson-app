import { useEffect, useState } from 'react';

/** The New Year look: on by default in season, and one button turns it off. */
const KEY = 'fg:newyear';
const listeners = new Set<() => void>();

export function inSeason(d = new Date()): boolean {
  return d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 10);
}

function read(): boolean {
  if (!inSeason()) return false;
  try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}

let on = read();
const apply = () => { document.documentElement.classList.toggle('newyear', on); };
apply();

export const isFestive = () => on;

export function setFestive(v: boolean): void {
  on = v;
  try { localStorage.setItem(KEY, v ? 'on' : 'off'); } catch { /* private mode */ }
  apply();
  listeners.forEach((fn) => fn());
}

export function useFestive(): boolean {
  const [v, set] = useState(on);
  useEffect(() => {
    const f = () => set(on);
    listeners.add(f);
    return () => { listeners.delete(f); };
  }, []);
  return v;
}

/** Whole days until 1 January, or null once the new year has begun. */
export function daysToNewYear(d = new Date()): number | null {
  return d.getMonth() === 11 ? 31 - d.getDate() : null;
}
