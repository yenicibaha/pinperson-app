import { useCallback, useEffect, useState } from 'react';
import { API_BASE } from '../lib/api';
import type { QuizResult } from '../lib/api';
import { countryName, languageName } from '../lib/format';
import { useT } from '../lib/i18n';
import { playVoice, stopVoice } from '../lib/voice';
import type { VoiceState } from '../lib/voice';

type Tune = NonNullable<QuizResult['tune']>;

/** Plays a recording as soon as it appears; tapping it plays it again. */
export function VoiceCard({ url, language, tune, question }: { url: string; language?: string; tune?: Tune; question?: string }) {
  const { lang, s } = useT();
  const [sound, setSound] = useState<VoiceState>('idle');
  const listen = useCallback(() => playVoice(API_BASE + url, setSound), [url]);
  useEffect(() => {
    listen();
    return stopVoice;
  }, [listen]);
  return (
    <div className="prompt voice-card">
      <button className={`voice-btn${sound === 'playing' ? ' on' : ''}`} onClick={listen}>
        <span className="bars" aria-hidden><i /><i /><i /><i /><i /></span>
        <b>{{ loading: s.langLoading, playing: s.langPlaying, idle: s.langAgain, blocked: s.langListen, error: s.langError }[sound]}</b>
      </button>
      <div className="pb"><h2 className="display">{tune ? tune.title[lang] : language ? languageName(language, lang) : question ?? s.langQuestion}</h2></div>
    </div>
  );
}

export function VoiceAnswer({ language, countries }: { language: string; countries: string[] }) {
  const { lang, s } = useT();
  const names = countries.slice(0, 4).map((c) => countryName(c, lang)).join(', ');
  return (
    <>
      <div className="where" style={{ marginTop: 14 }}>{s.langAnswer}: <span>{languageName(language, lang)}</span></div>
      <p className="fact">{s.langSpoken}: {names}{countries.length > 4 ? ` ${s.langMore(countries.length - 4)}` : ''}</p>
    </>
  );
}

export function TuneAnswer({ tune, countries }: { tune: Tune; countries: string[] }) {
  const { lang, s } = useT();
  return (
    <>
      <div className="where" style={{ marginTop: 14 }}>{tune.title[lang]}: <span>{countries.map((c) => countryName(c, lang)).join(', ')}</span></div>
      <p className="fact">{tune.by[lang]}</p>
      <p className="credit">{s.tuneCredit}</p>
    </>
  );
}

export function VoiceCredit() {
  const { s } = useT();
  return <p className="credit">{s.langCredit} · <a href="https://huggingface.co/datasets/google/fleurs" target="_blank" rel="noopener noreferrer">CC BY 4.0</a></p>;
}
