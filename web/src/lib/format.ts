import { getLang, t } from './i18n';
import type { Lang } from './i18n';

function locale(lang: Lang): string {
  return lang === 'tr' ? 'tr-TR' : 'en-US';
}

export function km(v: number, lang: Lang = getLang()): string {
  if (v < 1) return '<1 km';
  return `${Math.round(v).toLocaleString(locale(lang))} km`;
}

export function pts(v: number, lang: Lang = getLang()): string {
  return Math.round(v).toLocaleString(locale(lang));
}

/** Shareable address of an in-app route; keeps sub-folders and works inside portal iframes. */
export function appUrl(route = ''): string {
  const base = (import.meta.env.VITE_PUBLIC_URL as string | undefined) || window.location.href.split(/[?#]/)[0];
  return route ? `${base}#${route}` : base;
}

export function flag(code: string): string {
  return code.toUpperCase().replace(/[A-Z]/g, (c) => String.fromCodePoint(0x1f1a5 + c.charCodeAt(0)));
}

// The browser says "Azerbaycan dili", which reads oddly next to "Türkçe".
const LANGUAGE_NAMES_TR: Record<string, string> = { az: 'Azerbaycanca', sw: 'Svahilice' };

/** `tr` -> "Türkçe" / "Turkish". */
export function languageName(code: string, lang: Lang = getLang()): string {
  if (lang === 'tr' && LANGUAGE_NAMES_TR[code]) return LANGUAGE_NAMES_TR[code];
  try {
    const n = new Intl.DisplayNames([lang], { type: 'language' }).of(code) ?? code;
    return n.charAt(0).toLocaleUpperCase(lang) + n.slice(1);
  } catch {
    return code;
  }
}

// The browser's official names are too long or not what people say.
const COUNTRY_NAMES_TR: Record<string, string> = { US: 'ABD', HK: 'Hong Kong', CI: 'Fildişi Sahili' };

/** The data spells some Istanbul entries without the Turkish dotted capital. */
export const cityName = (city: string, lang: Lang = getLang()): string =>
  lang === 'tr' ? city.replace(/^Istanbul/, 'İstanbul') : city;

export function countryName(code: string, lang: Lang = getLang()): string {
  if (code === 'TR') return 'Türkiye'; // in English too
  if (lang === 'tr' && COUNTRY_NAMES_TR[code]) return COUNTRY_NAMES_TR[code];
  try {
    return new Intl.DisplayNames([lang], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/**
 * Distance on the world scale that would earn the same score. Colours and emoji
 * use it, so 200 km off is "far" on the Turkey map but "close" on the world map.
 */
export function worldKm(r: { baseScore: number; timedOut?: boolean }): number {
  return r.timedOut ? 20000 : -2000 * Math.log(Math.max(1, r.baseScore) / 5000);
}

export function distanceEmoji(d: number): string {
  if (d <= 50) return '🎯';
  if (d <= 350) return '🟩';
  if (d <= 1200) return '🟨';
  if (d <= 3000) return '🟧';
  return '🟥';
}

export function categoryLabel(c: string, lang: Lang = getLang()): string {
  const s = t(lang);
  return c === 'football' ? s.badgeFootball : s.badgeHollywood;
}

export async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}
