import type { Celebrity } from '../types.js';
import { haversineKm, pickRandomSample } from './scoring.js';

export interface FaceOptions {
  ids: string[];
  /** The country all four represent, or null if there were too few people for that. */
  nation: string | null;
}

const MIN_APART_KM = 60;

/**
 * Four people, of whom only the target was born in the shown city. They all
 * represent the same country, so looks say nothing and birthplaces have to be known.
 */
export function faceOptions(target: Celebrity, all: Celebrity[]): FaceOptions {
  const at = target.birthplace;
  // Far enough from the pin: a district and its city, or two spellings, must not both be right.
  const fits = all.filter((c) =>
    c.id !== target.id && c.birthplace.city !== at.city &&
    haversineKm(at.lat, at.lng, c.birthplace.lat, c.birthplace.lng) >= MIN_APART_KM);
  // Same category and a similar age first, so the birth year alone does not settle it.
  // Being born in another country than the target counts too: "which of these Turks was born in Germany?"
  const distance = (c: Celebrity) =>
    (c.category === target.category ? 0 : 100) +
    (c.birthplace.countryCode === at.countryCode ? 25 : 0) +
    Math.abs(c.birthYear - target.birthYear);
  const closest = (list: Celebrity[]) => pickRandomSample([...list].sort((a, b) => distance(a) - distance(b)).slice(0, 12), 3);
  for (const nation of target.nations ?? []) {
    const peers = fits.filter((c) => c.nations?.includes(nation));
    if (peers.length >= 3) return { ids: mix(target, closest(peers)), nation };
  }
  return { ids: mix(target, closest(fits)), nation: null };
}

const mix = (target: Celebrity, others: Celebrity[]) => pickRandomSample([target, ...others], 4).map((c) => c.id);

/** Born in a country they do not represent: the interesting answers of the face game. */
export const bornAbroad = (c: Celebrity): boolean => Boolean(c.nations?.length) && !c.nations!.includes(c.birthplace.countryCode);

/** Puts someone born abroad on about every second place, keeping the order otherwise. */
export function mixAbroad(ordered: Celebrity[], count: number): Celebrity[] {
  const abroad = ordered.filter(bornAbroad).slice(0, Math.floor(count / 2));
  const home = ordered.filter((c) => !abroad.includes(c)).slice(0, count - abroad.length);
  return pickRandomSample([...abroad, ...home], count);
}
