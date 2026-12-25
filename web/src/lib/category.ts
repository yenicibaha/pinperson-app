import type { Answer, Category } from './api';
import { cityName, countryName } from './format';
import { t } from './i18n';
import type { Lang } from './i18n';

/** Mirrors server/src/game/categories.ts: one string holds the theme and any mix of groups. */
export type Theme = 'birth' | 'origin';
const ORIGIN = 'origin:';
export const GROUPS: Record<Theme, string[]> = {
  birth: ['world_football', 'world_celeb', 'superlig', 'turk_football', 'tr_celeb'],
  origin: ['football', 'hollywood'],
};

export const themeOf = (c: Category): Theme => (c.startsWith(ORIGIN) ? 'origin' : 'birth');
export const groupsOf = (c: Category): string[] => (c.startsWith(ORIGIN) ? c.slice(ORIGIN.length) : c)
  .split(',')
  // The server's name for these two together.
  .flatMap((g) => (g === 'tr_football' ? ['superlig', 'turk_football'] : [g]));
export const everything = (theme: Theme): Category => (theme === 'origin' ? `${ORIGIN}all` : 'all');

/** Adds or removes one group. Nothing selected, or everything selected, both mean "mixed". */
export function toggleGroup(c: Category, group: string): Category {
  const theme = themeOf(c);
  const known = groupsOf(c).filter((g) => GROUPS[theme].includes(g));
  const next = known.includes(group) ? known.filter((g) => g !== group) : [...known, group];
  if (next.length === 0 || next.length === GROUPS[theme].length) return everything(theme);
  return `${theme === 'origin' ? ORIGIN : ''}${next.sort().join(',')}`;
}

export function groupName(g: string, lang: Lang): string {
  const s = t(lang);
  const names: Record<string, string> = {
    all: s.catAll, football: s.catFootball, hollywood: s.catHollywood, tr: s.catTrAll, superlig: s.catSuperlig, turk_football: s.catTurkFootball,
    tr_celeb: s.catTrCeleb, tr_il: s.catTrIl, world_football: s.catWorldFootball, world_celeb: s.catWorldCeleb,
  };
  return names[g] ?? s.catAll;
}

export function categoryName(c: Category, lang: Lang): string {
  const names = groupsOf(c).map((g) => groupName(g, lang)).join(' + ');
  return themeOf(c) === 'origin' ? `${t(lang).themeOrigin} · ${names}` : names;
}

/** What a multiplayer game is called: the special modes have their own names. */
export function playName(c: Category, lang: Lang): string {
  const s = t(lang);
  return ({ lang: s.langTitle, who: s.whoTitle, viral: s.viralTitle, tune: s.tuneTitle, tr_il: s.catTrIl } as Record<string, string>)[c]
    ?? (themeOf(c) === 'origin' ? categoryName(c, lang) : `${s.playBirth} · ${categoryName(c, lang)}`);
}
/** Modes about a recording, a video or four faces: nothing to hide the name of. */
export const isSpecial = (c: Category): boolean => ['lang', 'who', 'viral', 'tune'].includes(c);
export const isSound = (c: Category): boolean => ['lang', 'viral', 'tune'].includes(c);

export interface Spot { lat: number; lng: number }

/** The answer's pin; with several family countries, the one closest to the player's guess. */
export function answerSpot(a: Answer, guess?: Spot | null): Spot {
  if (!a.origins?.length) return { lat: a.birthplace.lat, lng: a.birthplace.lng };
  const rad = Math.PI / 180;
  const far = (o: Spot) =>
    guess
      ? -(Math.sin(o.lat * rad) * Math.sin(guess.lat * rad) +
          Math.cos(o.lat * rad) * Math.cos(guess.lat * rad) * Math.cos((o.lng - guess.lng) * rad))
      : 0;
  const best = a.origins.reduce((x, o) => (far(o) < far(x) ? o : x));
  return { lat: best.lat, lng: best.lng };
}

/** "Leeds, United Kingdom", or the family countries in the roots theme. */
export const answerText = (a: Answer, lang: Lang): string =>
  a.origins?.length
    ? a.origins.map((o) => countryName(o.countryCode, lang)).join(', ')
    : `${cityName(a.birthplace.city, lang)}, ${birthCountry(a, lang)}`;

/** The birth country in the player's language (the data only has English names); always "Türkiye". */
export const birthCountry = (a: Answer, lang: Lang): string =>
  lang === 'tr' || a.birthplace.countryCode === 'TR' ? countryName(a.birthplace.countryCode, lang) : a.birthplace.country;

/** The answer's fun fact. Many Turkish ones carry the English place: "Istanbul (Turkey) doğumlu". */
export function factOf(a: Answer, lang: Lang): string {
  if (lang !== 'tr') return (a.funFact[lang] || a.funFact.tr).replace(/\bTurkey\b/g, 'Türkiye');
  const { city, country } = a.birthplace;
  return a.funFact.tr
    .replace(`${city} (${country})`, `${cityName(city, lang)} (${birthCountry(a, lang)})`)
    .replace(`(${country})`, `(${birthCountry(a, lang)})`);
}
