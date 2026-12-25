import fs from 'node:fs';
import path from 'node:path';
import { type LanguagePlace, at, nearestOf } from './languageMap.js';

/**
 * The melodies of the "Viral Melody" game: old tunes people know from short videos,
 * films and ringtones. All are out of copyright and rendered by scripts/make-tunes.py,
 * so nobody else owns the tune or the recording. The answer is where the tune comes from.
 */
export interface Tune {
  id: string;
  title: { tr: string; en: string };
  by: { tr: string; en: string };
  places: LanguagePlace[];
}

const folk = { tr: 'Halk ezgisi', en: 'Folk tune' };
const same = (s: string) => ({ tr: s, en: s });
const AT = at('AT', 47.6, 14.2, 230);
const DE = at('DE', 51.1, 10.3, 360);
const FR = at('FR', 46.6, 2.4, 480);
const IT = [at('IT', 44.8, 10, 320), at('IT', 42.3, 13, 260), at('IT', 40, 16.3, 220), at('IT', 37.6, 14.2, 170), at('IT', 40.1, 9, 150)];
const GB = [at('GB', 52.6, -1.5, 270), at('GB', 56.8, -4.3, 220), at('GB', 54.6, -6.7, 80)];
const RU = [at('RU', 56, 40, 1000), at('RU', 60, 65, 1100), at('RU', 62, 100, 1500), at('RU', 62, 140, 1300)];

export const TUNES: Tune[] = [
  { id: 'mountain', title: { tr: 'Dağ Kralının Sarayında', en: 'In the Hall of the Mountain King' }, by: same('Edvard Grieg, 1875'), places: [at('NO', 61, 9, 330), at('NO', 65.5, 13, 260), at('NO', 69.3, 21, 320)] },
  { id: 'korobeiniki', title: same('Korobeiniki'), by: folk, places: RU },
  { id: 'cancan', title: { tr: 'Kankan', en: 'Can-Can' }, by: same('Jacques Offenbach, 1858'), places: [FR] },
  { id: 'toccata', title: { tr: 'Tokkata ve Füg, Re minör', en: 'Toccata and Fugue in D minor' }, by: same('Johann Sebastian Bach'), places: [DE] },
  { id: 'donna', title: same('La donna è mobile'), by: same('Giuseppe Verdi, 1851'), places: IT },
  { id: 'sakura', title: same('Sakura Sakura'), by: folk, places: [at('JP', 36, 138, 400), at('JP', 34.3, 133, 260), at('JP', 32.5, 131, 200), at('JP', 39.5, 140.7, 260), at('JP', 43.4, 142.8, 260)] },
  { id: 'jingle', title: same('Jingle Bells'), by: same('James Lord Pierpont, 1857'), places: [at('US', 39.5, -85, 1150), at('US', 40, -110, 1150), at('US', 64, -152, 900), at('US', 20.8, -157, 300)] },
  { id: 'auld', title: same('Auld Lang Syne'), by: { tr: 'İskoç halk ezgisi', en: 'Scottish folk tune' }, places: GB },
  { id: 'wellerman', title: same('Wellerman'), by: folk, places: [at('NZ', -39, 175.8, 380), at('NZ', -43.8, 170.7, 420)] },
  { id: 'ievan', title: same('Ievan Polkka'), by: folk, places: [at('FI', 62.5, 26, 380), at('FI', 67.5, 26.5, 280)] },
];

/** Only the melodies whose recording is really there. */
export function loadTunes(dir: string): Tune[] {
  const found = TUNES.filter((t) => fs.existsSync(path.join(dir, `${t.id}.mp3`)));
  if (found.length === 0) console.warn('[server] no melodies found; the melody game is off.');
  return found;
}

export const nearestTunePlace = (t: Tune, lat: number, lng: number) => nearestOf(t.places, lat, lng);
export const tuneCountries = (t: Tune): string[] => [...new Set(t.places.map((p) => p.country))];
