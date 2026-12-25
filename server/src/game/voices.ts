import fs from 'node:fs';
import path from 'node:path';
import { pickRandomSample } from './scoring.js';

/** One short recording. `lang` is an ISO 639 code; nothing about the speaker is kept. */
export interface VoiceClip {
  id: string;
  lang: string;
}

export function loadVoices(dir: string): VoiceClip[] {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).clips as VoiceClip[];
    return list.filter((v) => /^[a-z]{2}-\d{2}$/.test(v.id) && fs.existsSync(path.join(dir, `${v.id}.mp3`)));
  } catch {
    console.warn('[server] no voice clips found; the language game is off.');
    return [];
  }
}

/** Every language comes up once before any repeats, and never twice in a row. */
export function voiceDeck(clips: VoiceClip[]): VoiceClip[] {
  const byLang = new Map<string, VoiceClip[]>();
  for (const c of pickRandomSample(clips, clips.length)) byLang.set(c.lang, [...(byLang.get(c.lang) ?? []), c]);
  const deck: VoiceClip[] = [];
  while (byLang.size > 0) {
    let langs = pickRandomSample([...byLang.keys()], byLang.size);
    if (langs.length > 1 && langs[0] === deck.at(-1)?.lang) langs = [...langs.slice(1), langs[0]];
    for (const l of langs) {
      const list = byLang.get(l)!;
      deck.push(list.pop()!);
      if (list.length === 0) byLang.delete(l);
    }
  }
  return deck;
}
