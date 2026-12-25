import type { CategoryFilter, Celebrity } from '../types.js';
import { type Clip, CLIPS, clipCountries, clipDeck, nearestClipPlace } from './clips.js';
import { filterByCategory, isOrigin, parseCategory } from './categories.js';
import { faceOptions } from './faces.js';
import { type History, NO_HISTORY } from './seen.js';
import { type Tune, nearestTunePlace, tuneCountries } from './tunes.js';
import { HIT_KM, type LanguagePlace, LANGUAGE_PLACES, LANGUAGE_SCALE_KM, languageCountries, nearestPlace } from './languageMap.js';
import type { PortraitCodec } from './portraitCodec.js';
import {
  DUEL_ROUND_DURATION_SEC,
  MAX_DUEL_ROUNDS,
  type Prompter,
  SURVIVAL_HIT_KM,
  calculateScore,
  drawRounds,
  guessDistanceKm,
  hiddenPortraitUrl,
  mapScaleFor,
  pickRandomSample,
  targetPoint,
  toRevealedAnswer,
} from './scoring.js';
import { type VoiceClip, voiceDeck } from './voices.js';

/** A pin, or one of four faces. */
export type DuelAnswer = { lat: number; lng: number } | { choice: number };

export interface TurnScore {
  distanceKm: number | null; // null when the answer is not a place
  score: number;
  bullseye: boolean;
  correct?: boolean;
  spot?: { lat: number; lng: number };
}

/** One multiplayer round, whatever the mode asks. Shared by duels and party rooms. */
export interface DuelTurn {
  id: string;
  answerBy: 'pin' | 'choice';
  durationSec: number;
  /** Survival rooms: the furthest pin that keeps a life. Unset when `score` says right or wrong itself. */
  hitKm?: number;
  /** Sent when the round opens. Must not give the answer away. */
  show: (faceOnly: boolean) => Record<string, unknown>;
  score: (a: DuelAnswer, elapsedMs: number) => TurnScore;
  reveal: () => Record<string, unknown>;
  botAnswer: (faceOnly: boolean) => DuelAnswer;
}

/** Rounds about a recording or a video instead of a person. */
export const isSoundMode = (c: CategoryFilter): boolean => c === 'lang' || c === 'tune' || c === 'viral';
/** Multiplayer-only values next to the shared categories. Clients must say they know them. */
export const isSpecialMode = (c: CategoryFilter): boolean => isSoundMode(c) || c === 'who';
/** Added later than the others, so a client that knows `lang` and `who` may not know these. */
export const isNewerMode = (c: CategoryFilter): boolean => c === 'tune' || c === 'viral';
/** What a round asks for. Any two players of the same kind can share a match, whatever groups they picked. */
export const duelKind = (c: CategoryFilter): string => (isSpecialMode(c) ? c : isOrigin(c) ? 'origin' : 'birthplace');
/** Replaying a recorded run needs a position per round, which "who" does not have. */
export const canReplay = (c: CategoryFilter): boolean => c !== 'who';

export function clampLat(lat: number): number {
  return Math.max(-85, Math.min(85, lat));
}

export function wrapLng(lng: number): number {
  let x = ((lng + 180) % 360 + 360) % 360 - 180;
  if (x === -180 && lng > 0) x = 180;
  return x;
}

/** Realistic scatter: sometimes very close, sometimes moderately off, occasionally the wrong region. */
function scatter(target: { lat: number; lng: number }, scaleKm: number, faceOnly: boolean): { lat: number; lng: number } {
  const roll = Math.random();
  let errorKm = roll < 0.25 ? 80 + Math.random() * 420 : roll < 0.7 ? 500 + Math.random() * 1900 : 2400 + Math.random() * 4500;
  if (faceOnly) errorKm *= 1.35;
  errorKm *= scaleKm / 2000; // a 2000 km miss makes no sense on the Turkey map
  const bearing = Math.random() * 2 * Math.PI;
  const angle = errorKm / 6371;
  const lat1 = (target.lat * Math.PI) / 180;
  const lng1 = (target.lng * Math.PI) / 180;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(angle) + Math.cos(lat1) * Math.sin(angle) * Math.cos(bearing));
  const lng2 =
    lng1 + Math.atan2(Math.sin(bearing) * Math.sin(angle) * Math.cos(lat1), Math.cos(angle) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: clampLat((lat2 * 180) / Math.PI), lng: wrapLng((lng2 * 180) / Math.PI) };
}

const NO_SCORE: TurnScore = { distanceKm: null, score: 0, bullseye: false, correct: false };

export class DuelTurns {
  private byId: Map<string, Celebrity>;
  private clips: Map<string, VoiceClip>;

  constructor(
    private celebrities: Celebrity[],
    private voices: VoiceClip[],
    private tunes: Tune[],
    private codec: PortraitCodec,
    private prompt: Prompter
  ) {
    this.byId = new Map(celebrities.map((c) => [c.id, c]));
    this.clips = new Map(voices.map((v) => [v.id, v]));
  }

  parse(raw: unknown): CategoryFilter {
    return this.parseOrNull(raw) ?? 'all';
  }

  parseOrNull(raw: unknown): CategoryFilter | null {
    if (raw === 'who' || raw === 'viral' || (raw === 'lang' && this.voices.length > 0) || (raw === 'tune' && this.tunes.length > 0)) return raw;
    return parseCategory(raw);
  }

  deck(category: CategoryFilter, seen: History = NO_HISTORY, rounds = MAX_DUEL_ROUNDS): DuelTurn[] {
    if (category === 'lang') return voiceDeck(this.voices).slice(0, rounds).map((v) => this.voiceTurn(v));
    if (category === 'tune') return pickRandomSample(this.tunes, rounds).map((t) => this.tuneTurn(t));
    if (category === 'viral') return clipDeck(rounds).deck.map((c) => this.clipTurn(c));
    const list = drawRounds(this.pool(category), category, rounds, seen);
    return list.map((c) => (category === 'who' ? this.faceTurn(c) : this.starTurn(c, category)));
  }

  /** Another video for a round whose video does not open for somebody. */
  spare(category: CategoryFilter, deck: DuelTurn[]): DuelTurn | null {
    if (category !== 'viral') return null;
    const free = CLIPS.filter((c) => !deck.some((t) => t.id === c.id));
    return free.length > 0 ? this.clipTurn(pickRandomSample(free, 1)[0]) : null;
  }

  /** The round a recorded run was played on, or null if it no longer exists. */
  byRecordedId(id: string, category: CategoryFilter): DuelTurn | null {
    if (category === 'lang') {
      const v = this.clips.get(id);
      return v ? this.voiceTurn(v) : null;
    }
    if (category === 'tune') {
      const t = this.tunes.find((x) => x.id === id);
      return t ? this.tuneTurn(t) : null;
    }
    if (category === 'viral') {
      const clip = CLIPS.find((x) => x.id === id);
      return clip ? this.clipTurn(clip) : null;
    }
    const c = this.byId.get(id);
    return c ? this.starTurn(c, category) : null;
  }

  private pool(category: CategoryFilter): Celebrity[] {
    if (category === 'who') return this.celebrities;
    const filtered = filterByCategory(this.celebrities, category);
    return filtered.length >= 5 ? filtered : this.celebrities;
  }

  private starTurn(c: Celebrity, category: CategoryFilter): DuelTurn {
    return {
      id: c.id,
      answerBy: 'pin',
      durationSec: DUEL_ROUND_DURATION_SEC,
      hitKm: SURVIVAL_HIT_KM[isOrigin(category) ? 'roots' : this.prompt(c, false, category).view === 'turkey' ? 'turkey' : 'world'],
      show: (faceOnly) => ({ prompt: this.prompt(c, faceOnly, category) }),
      score: (a) => {
        if (!('lat' in a)) return NO_SCORE;
        const distanceKm = guessDistanceKm(a.lat, a.lng, c, category);
        // No face-only bonus: both sides play the same round.
        const { score, bullseye } = calculateScore(distanceKm, { mapScaleKm: mapScaleFor(c, category) });
        return { distanceKm, score, bullseye };
      },
      reveal: () => ({ answer: toRevealedAnswer(c, category) }),
      botAnswer: (faceOnly) => scatter(targetPoint(c, category), mapScaleFor(c, category), faceOnly),
    };
  }

  private voiceTurn(v: VoiceClip): DuelTurn {
    return this.soundTurn(v.id, 30, LANGUAGE_PLACES[v.lang], (lat, lng) => nearestPlace(v.lang, lat, lng), { voiceUrl: `/api/voice/${this.codec.encode(v.id)}` }, (spot) => ({
      voice: { language: v.lang, countries: languageCountries(v.lang), spot },
    }));
  }

  private tuneTurn(t: Tune): DuelTurn {
    return this.soundTurn(t.id, 30, t.places, (lat, lng) => nearestTunePlace(t, lat, lng), { voiceUrl: `/api/voice/${this.codec.encode(`tune:${t.id}`)}` }, (spot) => ({
      tune: { title: t.title, by: t.by, countries: tuneCountries(t), spot },
    }));
  }

  private clipTurn(c: Clip): DuelTurn {
    // The video has to load first, so these rounds are longer.
    return this.soundTurn(c.id, 40, c.places, (lat, lng) => nearestClipPlace(c, lat, lng), { clip: { yt: c.yt, from: c.from } }, (spot) => ({
      clip: { title: c.title, by: c.by, yt: c.yt, countries: clipCountries(c), spot },
    }));
  }

  /** Pin where a sound comes from: anywhere in the right area is full marks. */
  private soundTurn(
    id: string,
    durationSec: number,
    places: LanguagePlace[],
    nearest: (lat: number, lng: number) => { distanceKm: number; place: { lat: number; lng: number } },
    show: Record<string, unknown>,
    reveal: (spot: { lat: number; lng: number }) => Record<string, unknown>
  ): DuelTurn {
    const home = { lat: places[0].lat, lng: places[0].lng };
    return {
      id,
      answerBy: 'pin',
      durationSec,
      show: () => show,
      score: (a) => {
        if (!('lat' in a)) return NO_SCORE;
        const { distanceKm, place } = nearest(a.lat, a.lng);
        const correct = distanceKm <= HIT_KM;
        return {
          distanceKm,
          score: correct ? 5000 : calculateScore(distanceKm, { mapScaleKm: LANGUAGE_SCALE_KM }).score,
          bullseye: correct,
          correct,
          spot: { lat: place.lat, lng: place.lng },
        };
      },
      reveal: () => reveal(home),
      botAnswer: () => scatter(home, LANGUAGE_SCALE_KM, false),
    };
  }

  private faceTurn(c: Celebrity): DuelTurn {
    const { ids: options, nation } = faceOptions(c, this.celebrities);
    const right = options.indexOf(c.id);
    const durationSec = DUEL_ROUND_DURATION_SEC;
    return {
      id: c.id,
      answerBy: 'choice',
      durationSec,
      show: () => ({
        who: {
          birthplace: c.birthplace,
          birthYear: c.birthYear,
          faces: options.map((id) => hiddenPortraitUrl(this.byId.get(id)!, this.codec)),
          nation,
        },
      }),
      // When both are right, the faster one deals a little damage.
      score: (a, elapsedMs) =>
        'choice' in a && a.choice === right
          ? {
              distanceKm: null,
              score: 1500 + Math.round(1000 * Math.max(0, 1 - elapsedMs / (durationSec * 1000))),
              bullseye: false,
              correct: true,
            }
          : NO_SCORE,
      reveal: () => ({
        answer: toRevealedAnswer(c),
        who: { correctChoice: right, names: options.map((id) => this.byId.get(id)!.name), births: options.map((id) => this.byId.get(id)!.birthplace.countryCode) },
      }),
      botAnswer: () => ({ choice: Math.random() < 0.5 ? right : pickRandomSample([0, 1, 2, 3], 1)[0] }),
    };
  }
}
