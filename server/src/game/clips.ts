import crypto from 'node:crypto';
import { type LanguagePlace, LANGUAGE_PLACES, at, nearestOf } from './languageMap.js';
import { pickRandomSample } from './scoring.js';
import { TUNES } from './tunes.js';

/**
 * "TikTok Viralleri": scenes and songs that keep coming back in short videos. Nothing is copied:
 * YouTube's own player shows the upload of whoever owns it (artist, label, film or series), so
 * `yt` must always be such an upload. `from` is the second the clip starts at.
 * The answer is the country the scene or the performer comes from.
 */
export interface Clip {
  id: string;
  yt: string;
  from: number;
  title: { tr: string; en: string };
  by: string;
  places: LanguagePlace[];
}

const same = (s: string) => ({ tr: s, en: s });
const tune = (id: string) => TUNES.find((t) => t.id === id)!.places;
const only = (lang: string, country: string) => LANGUAGE_PLACES[lang].filter((p) => p.country === country);
const TR = [at('TR', 39, 30, 330), at('TR', 39, 36, 350), at('TR', 38.8, 41, 300)];

export const CLIPS: Clip[] = [
  { id: 'kolpacino', yt: 'ybPk4FR1-p0', from: 8, title: same('Kolpaçino 3. Devre'), by: 'Kolpaçino 3', places: TR },
  { id: 'recep-aerobik', yt: 'MHcKvwDYmuo', from: 10, title: { tr: 'Recep aerobik yaparsa', en: 'Recep does aerobics' }, by: 'Recep İvedik', places: TR },
  { id: 'burhan-kafe', yt: 'XvjWU5K6z4A', from: 15, title: { tr: 'Burhan ve Gaffur kafede', en: 'Burhan and Gaffur at the café' }, by: 'Avrupa Yakası', places: TR },
  { id: 'simarik', yt: 'cpp69ghR1IM', from: 25, title: same('Şımarık'), by: 'Tarkan', places: TR },
  // A New Zealand song made famous by a Scottish postman: both count.
  { id: 'wellerman', yt: 'qP-7GNoDJ5c', from: 20, title: same('Wellerman'), by: 'Nathan Evans', places: [...tune('auld'), ...tune('wellerman')] },
  { id: 'rhabarber', yt: 'SLTyoIsCTGw', from: 10, title: same('Barbaras Rhabarberbar'), by: 'Bodo Wartke & Marti Fischer', places: only('de', 'DE') },
  { id: 'chachacha', yt: 'U-b5gDWVnps', from: 40, title: same('Cha Cha Cha'), by: 'Käärijä', places: tune('ievan') },
  { id: 'ppap', yt: 'NfuiB52K7X8', from: 4, title: same('PPAP'), by: 'Pikotaro', places: LANGUAGE_PLACES.ja },
  { id: 'gangnam', yt: '9bZkp7q19f0', from: 65, title: same('Gangnam Style'), by: 'PSY', places: only('ko', 'KR') },
  { id: 'fox', yt: 'jofNR_WkoCE', from: 42, title: same('The Fox'), by: 'Ylvis', places: tune('mountain') },
  { id: 'skibidi', yt: 'mDFBTdToRmw', from: 40, title: same('Skibidi'), by: 'Little Big', places: tune('korobeiniki') },
  { id: 'calmdown', yt: 'CQLsdm1ZYAw', from: 30, title: same('Calm Down'), by: 'Rema', places: [at('NG', 9.2, 8, 560)] },
  { id: 'despacito', yt: 'kJQP7kiw5Fk', from: 80, title: same('Despacito'), by: 'Luis Fonsi & Daddy Yankee', places: [at('PR', 18.2, -66.4, 90)] },
  { id: 'papaoutai', yt: 'oiKj0Z_Xnjc', from: 60, title: same('Papaoutai'), by: 'Stromae', places: [at('BE', 50.6, 4.7, 130)] },
  { id: 'caramell', yt: 'A67ZkAd1wmI', from: 15, title: same('Caramelldansen'), by: 'Caramella Girls', places: [at('SE', 58.5, 15, 330), at('SE', 63.5, 16.5, 330), at('SE', 67, 20, 220)] },
  { id: 'dzanum', yt: 'uY9bqeLU5sk', from: 40, title: same('Džanum'), by: 'Teya Dora', places: [at('RS', 44.2, 20.8, 210)] },
];

/** At most this many clips from one country in a game, or "Türkiye" would be a free answer. */
export const MAX_SAME_COUNTRY = 3;

/** `rounds` clips to play and the rest in random order, to swap in when a video does not open. */
export function clipDeck(rounds: number): { deck: Clip[]; spares: Clip[] } {
  const perCountry = new Map<string, number>();
  const deck: Clip[] = [];
  const spares: Clip[] = [];
  for (const c of pickRandomSample(CLIPS, CLIPS.length)) {
    const country = c.places[0].country;
    const n = perCountry.get(country) ?? 0;
    if (deck.length < rounds && n < MAX_SAME_COUNTRY) {
      deck.push(c);
      perCountry.set(country, n + 1);
    } else if (country !== 'TR') spares.push(c);
  }
  // Two of our own in every game, so the scenes people ask for do come up.
  const own = CLIPS.filter((c) => c.places[0].country === 'TR' && !deck.includes(c));
  while (deck.filter((c) => c.places[0].country === 'TR').length < 2) {
    const i = deck.findIndex((c) => c.places[0].country !== 'TR');
    spares.push(...deck.splice(i, 1, own.splice(crypto.randomInt(0, own.length), 1)[0]));
  }
  return { deck: pickRandomSample(deck, deck.length), spares };
}

export const nearestClipPlace = (c: Clip, lat: number, lng: number) => nearestOf(c.places, lat, lng);
export const clipCountries = (c: Clip): string[] => [...new Set(c.places.map((p) => p.country))];
