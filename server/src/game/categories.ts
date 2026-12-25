import type { CategoryFilter, Celebrity } from '../types.js';
import { ORIGINS } from './origins.js';

/**
 * A category is one string so it can travel through sockets, links and the
 * database unchanged: "all", "tr_il", a mix like "tr_celeb,world_football",
 * or the family-roots theme: "origin:all", "origin:world_celeb".
 */
const isTr = (c: Celebrity) => Boolean(c.tags?.includes('tr')) || c.birthplace.countryCode === 'TR';
const isTrFootball = (c: Celebrity) => c.category === 'football' && (isTr(c) || Boolean(c.tags?.includes('superlig')));
const isTrCeleb = (c: Celebrity) => c.category === 'hollywood' && isTr(c);

/**
 * The first 88 players carry both tags, so their exceptions are listed by hand. Players added
 * later are tagged exactly: "tr" for Turks, "superlig" only if they played there.
 */
const FOREIGN_IN_SUPERLIG = new Set([
  'victor-osimhen', 'mauro-icardi', 'dirk-kuyt', 'bright-osayi-samuel', 'fernando-muslera',
  'wesley-sneijder', 'edin-dzeko', 'dusan-tadic', 'sebastian-szymanski', 'dominik-livakovic',
  'youssef-en-nesyri', 'allan-saint-maximin', 'ciro-immobile', 'rafa-silva', 'gedson-fernandes',
  'dries-mertens', 'lucas-torreira', 'davinson-sanchez', 'hakim-ziyech', 'michy-batshuayi',
  'wilfried-zaha', 'marek-hamsik', 'anthony-nwakaeme', 'edin-visca', 'alex-de-souza',
  'gheorghe-hagi', 'mario-gomez', 'ricardo-quaresma', 'pepe', 'talisca',
  'ryan-babel', 'bafetimbi-gomis',
]);
const NEVER_IN_SUPERLIG = new Set(['hakan-calhanoglu', 'kenan-yildiz', 'zeki-celik', 'salih-ozcan']);
const isSuperlig = (c: Celebrity) => c.category === 'football' && Boolean(c.tags?.includes('superlig')) && !NEVER_IN_SUPERLIG.has(c.id);
const isTurkFootballer = (c: Celebrity) => c.category === 'football' && isTr(c) && !FOREIGN_IN_SUPERLIG.has(c.id);

const ATOMS: Record<string, (c: Celebrity) => boolean> = {
  all: () => true,
  football: (c) => c.category === 'football',
  hollywood: (c) => c.category === 'hollywood',
  tr: isTr,
  tr_football: isTrFootball, // superlig and turk_football together; kept for old links and the mobile app
  // These two overlap (a Turk who played in the league is in both); a mix still lists everyone once.
  superlig: isSuperlig,
  turk_football: isTurkFootballer,
  tr_celeb: isTrCeleb,
  tr_il: (c) => c.birthplace.countryCode === 'TR',
  world_football: (c) => c.category === 'football' && !isTrFootball(c),
  world_celeb: (c) => c.category === 'hollywood' && !isTrCeleb(c),
};
const ORIGIN_ATOMS = ['all', 'football', 'hollywood'];
const ORIGIN = 'origin:';

export const isOrigin = (category: CategoryFilter): boolean => category.startsWith(ORIGIN);

/** Returns the canonical spelling (so equal mixes match in the duel queue), or null if unknown. */
export function parseCategory(raw: unknown): CategoryFilter | null {
  if (typeof raw !== 'string' || raw.length > 120) return null;
  const origin = raw.startsWith(ORIGIN);
  let atoms = [...new Set((origin ? raw.slice(ORIGIN.length) : raw).split(','))].sort();
  if (atoms.includes('superlig') && atoms.includes('turk_football')) {
    // Same people as tr_football: one spelling, so equal choices meet in the duel queue.
    atoms = [...new Set(atoms.map((a) => (a === 'superlig' || a === 'turk_football' ? 'tr_football' : a)))].sort();
  }
  const known = origin ? ORIGIN_ATOMS : Object.keys(ATOMS);
  if (atoms.length === 0 || !atoms.every((a) => known.includes(a))) return null;
  const full = origin ? ['football', 'hollywood'] : ['tr_celeb', 'tr_football', 'world_celeb', 'world_football'];
  const every = atoms.includes('all') || full.every((a) => atoms.includes(a));
  return `${origin ? ORIGIN : ''}${every ? 'all' : atoms.join(',')}`;
}

export function filterByCategory(all: Celebrity[], category: CategoryFilter): Celebrity[] {
  const origin = isOrigin(category);
  const atoms = (origin ? category.slice(ORIGIN.length) : category).split(',');
  return all.filter((c) => (!origin || ORIGINS[c.id]) && atoms.some((a) => ATOMS[a]?.(c)));
}
