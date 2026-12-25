import { haversineKm } from './scoring.js';

/**
 * Where each recorded language is spoken as an official or majority language.
 * Every place is a circle (centre + radius in km), so borders are approximate;
 * HIT_KM forgives the corners a circle misses.
 */
export interface LanguagePlace {
  country: string;
  lat: number;
  lng: number;
  radiusKm: number;
}

/** This close to a place still counts as finding the language. */
export const HIT_KM = 100;
/** Tighter than the birthplace scale: the target is a whole country, not a city. */
export const LANGUAGE_SCALE_KM = 1500;

export const at = (country: string, lat: number, lng: number, radiusKm: number): LanguagePlace => ({ country, lat, lng, radiusKm });

/** The first place is the best known one; it is shown when there is no guess. */
export const LANGUAGE_PLACES: Record<string, LanguagePlace[]> = {
  ar: [
    at('EG', 27, 30, 520), at('SA', 24, 45, 750), at('IQ', 33, 43.5, 400), at('SY', 35, 38.3, 260),
    at('JO', 31.3, 36.5, 180), at('LB', 33.9, 35.8, 80), at('PS', 31.9, 35.2, 60), at('YE', 15.6, 47.5, 420),
    at('OM', 21, 56.5, 380), at('AE', 24, 54.3, 200), at('QA', 25.3, 51.2, 80), at('KW', 29.3, 47.6, 90),
    at('BH', 26, 50.5, 30), at('LY', 27, 17.5, 700), at('TN', 34.5, 9.6, 280), at('DZ', 28.5, 2.6, 850),
    at('MA', 32, -6.5, 450), at('MR', 20, -10.5, 550), at('SD', 16, 30, 650),
  ],
  az: [at('AZ', 40.3, 47.8, 230), at('IR', 38, 47, 200)],
  de: [at('DE', 51.1, 10.3, 360), at('AT', 47.6, 14.2, 230), at('CH', 47.2, 8.3, 110), at('LI', 47.15, 9.55, 15)],
  el: [at('GR', 39, 22.5, 300), at('GR', 35.3, 25, 150), at('GR', 36.8, 27.5, 130), at('CY', 35, 33.1, 90)],
  es: [
    at('ES', 40.5, -3.2, 380), at('ES', 42.7, -7.8, 120), at('ES', 37.2, -4.5, 200), at('ES', 28.3, -15.7, 220), at('MX', 23.5, -102, 900), at('GT', 15.6, -90.3, 200),
    at('SV', 13.7, -88.9, 110), at('HN', 14.8, -86.6, 230), at('NI', 12.9, -85, 210), at('CR', 9.9, -84.1, 170),
    at('PA', 8.5, -80.1, 260), at('CU', 21.7, -79, 420), at('DO', 18.8, -70.3, 150), at('PR', 18.2, -66.4, 90),
    at('CO', 4.2, -73.3, 600), at('VE', 7.6, -66.2, 550), at('EC', -1.4, -78.4, 300), at('PE', -9.5, -75.2, 700),
    at('BO', -16.7, -64.7, 550), at('PY', -23.3, -58.4, 380), at('UY', -32.8, -56, 260),
    at('CL', -23, -69.5, 350), at('CL', -34, -71, 500), at('CL', -45, -72.5, 600), at('CL', -53, -71, 250),
    at('AR', -28, -63.5, 600), at('AR', -37.5, -65, 650), at('AR', -48, -69, 600), at('GQ', 1.6, 10.4, 110),
  ],
  fr: [
    at('FR', 46.6, 2.4, 480), at('FR', 42.1, 9.1, 90), at('BE', 50.3, 4.8, 110), at('CH', 46.6, 6.8, 80),
    at('LU', 49.8, 6.1, 40), at('CA', 48.5, -71.5, 500), at('HT', 19, -72.6, 130), at('GF', 4, -53, 200),
    at('SN', 14.5, -14.5, 280), at('CI', 7.6, -5.5, 330), at('BF', 12.3, -1.7, 350), at('ML', 14, -5, 600),
    at('NE', 16, 8, 600), at('GN', 10.4, -10.9, 330), at('TG', 8.6, 1, 250), at('BJ', 9.6, 2.3, 300),
    at('CM', 5.7, 12.7, 450), at('GA', -0.6, 11.7, 280), at('CG', -0.8, 15.2, 400), at('CD', -2.9, 23.6, 900),
    at('CF', 6.6, 20.5, 480), at('TD', 13, 18.5, 550), at('MG', -19.4, 46.7, 550),
  ],
  hi: [at('IN', 26, 80, 650), at('IN', 24, 76, 550), at('IN', 28.6, 76.5, 300)],
  id: [
    at('ID', -7.2, 110, 520), at('ID', -0.5, 102, 650), at('ID', 3.5, 98, 320), at('ID', -1, 114, 500),
    at('ID', -2.5, 121, 420), at('ID', -8.8, 119.5, 450), at('ID', -3.5, 129, 400), at('ID', -4, 137, 480),
  ],
  it: [at('IT', 44.8, 10, 320), at('IT', 42.3, 13, 260), at('IT', 40, 16.3, 220), at('IT', 37.6, 14.2, 170), at('IT', 40.1, 9, 150), at('CH', 46.3, 8.8, 40)],
  ja: [at('JP', 36, 138, 400), at('JP', 34.3, 133, 260), at('JP', 32.3, 131, 200), at('JP', 40, 140.8, 220), at('JP', 43.4, 142.7, 270), at('JP', 26.5, 127.9, 120)],
  ko: [at('KR', 36.4, 127.9, 250), at('KR', 33.4, 126.5, 50), at('KP', 40, 127, 260)],
  nl: [at('NL', 52.2, 5.4, 160), at('BE', 51, 4.4, 120), at('SR', 4.2, -55.9, 260)],
  pl: [at('PL', 52.1, 19.3, 330)],
  pt: [
    at('PT', 38.7, -8.2, 170), at('PT', 41, -8, 130), at('PT', 32.7, -17, 50), at('PT', 38, -27, 250), at('BR', -8, -40, 750),
    at('BR', -20, -46, 800), at('BR', -28, -52, 450), at('BR', -5, -58, 1100), at('BR', -14, -55, 750),
    at('AO', -12.3, 17.5, 600), at('MZ', -14.5, 37.5, 500), at('MZ', -21.5, 34, 480), at('GW', 12, -15, 130),
    at('CV', 15.6, -23.8, 160), at('ST', 0.7, 6.8, 100), at('TL', -8.8, 125.8, 130),
  ],
  ro: [at('RO', 45.9, 25, 340), at('MD', 47.2, 28.5, 170)],
  ru: [
    at('RU', 56, 40, 800), at('RU', 63, 45, 800), at('RU', 46.5, 42, 480), at('RU', 58, 60, 800),
    at('RU', 62, 75, 900), at('RU', 62, 95, 1000), at('RU', 63, 120, 1000), at('RU', 64, 145, 1000),
    at('RU', 65, 168, 650), at('RU', 52, 135, 350), at('RU', 45.5, 135, 280), at('RU', 54, 159, 350), at('BY', 53.6, 28, 280),
    at('KZ', 50.5, 67, 700), at('KG', 41.5, 74.6, 280),
  ],
  sv: [at('SE', 59.4, 16.5, 190), at('SE', 57, 14.5, 230), at('SE', 63, 16, 300), at('SE', 66.8, 20, 230), at('FI', 60.2, 20.2, 60), at('FI', 60.2, 23.5, 120)],
  sw: [at('TZ', -6.3, 34.9, 520), at('KE', 0.4, 37.9, 430), at('UG', 1.3, 32.4, 260), at('CD', -4, 27.5, 420)],
  tr: [at('TR', 39.2, 30.5, 370), at('TR', 39, 38, 430), at('TR', 41, 27.5, 150), at('CY', 35.3, 33.5, 60)],
  zh: [
    at('CN', 33, 113, 900), at('CN', 25.5, 110, 600), at('CN', 45, 126, 600), at('CN', 41, 113, 600),
    at('CN', 36, 100, 800), at('CN', 41, 86, 750), at('CN', 31, 89, 700), at('CN', 29, 118, 400), at('TW', 23.8, 121, 180), at('SG', 1.35, 103.8, 25),
  ],
};

export interface LanguageGuess {
  distanceKm: number;
  /** Closest place to the guess: that is where the answer pin goes. */
  place: LanguagePlace;
}

export const nearestPlace = (language: string, lat: number, lng: number): LanguageGuess => nearestOf(LANGUAGE_PLACES[language], lat, lng);

export function nearestOf(places: LanguagePlace[], lat: number, lng: number): LanguageGuess {
  let best: LanguageGuess | null = null;
  let bestEdge = Infinity;
  for (const place of places) {
    const edge = haversineKm(lat, lng, place.lat, place.lng) - place.radiusKm;
    if (edge < bestEdge) {
      bestEdge = edge;
      best = { distanceKm: Math.max(0, Math.round(edge * 10) / 10), place };
    }
  }
  return best!;
}

/** Every country on the list, best known first. */
export const languageCountries = (language: string): string[] => [...new Set(LANGUAGE_PLACES[language].map((p) => p.country))];
