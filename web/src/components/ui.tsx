import { useEffect, useState } from 'react';
import { portrait } from '../lib/api';
import type { Answer, Prompt } from '../lib/api';
import { answerText } from '../lib/category';
import { categoryLabel } from '../lib/format';
import { useT } from '../lib/i18n';

export function Logo() {
  const { s } = useT();
  return (
    <a className="logo" href="#/" aria-label={s.homeAria}>
      <svg width="34" height="34" viewBox="0 0 32 32" aria-hidden>
        <rect width="32" height="32" rx="9" fill="#a81c3a" />
        <path d="M16 5c-4.7 0-8.3 3.6-8.3 8.2C7.7 19.6 16 27 16 27s8.3-7.4 8.3-13.8C24.3 8.6 20.7 5 16 5z" fill="#ffffff" />
        <circle cx="16" cy="13" r="3.4" fill="#a81c3a" />
      </svg>
      <b>Pin <i>Person</i></b>
    </a>
  );
}

export function Icon({ name, size = 20 }: { name: 'close' | 'zoom' | 'check' | 'pin' | 'download' | 'share' | 'copy'; size?: number }) {
  const p = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  if (name === 'close') return <svg {...p}><path d="M6 6l12 12M18 6L6 18" /></svg>;
  if (name === 'zoom') return <svg {...p}><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2M11 8v6M8 11h6" /></svg>;
  if (name === 'check') return <svg {...p}><path d="M4 12.5l5 5L20 6.5" /></svg>;
  if (name === 'download') return <svg {...p}><path d="M12 4v11m0 0l-4-4m4 4l4-4M4 19h16" /></svg>;
  if (name === 'share') return <svg {...p}><circle cx="18" cy="5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="19" r="2.5" /><path d="M8.2 13.3l7.6 4.4M15.8 6.3l-7.6 4.4" /></svg>;
  if (name === 'copy') return <svg {...p}><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H16" /></svg>;
  return <svg {...p}><path d="M12 21s-7-6.2-7-11.2A7 7 0 0 1 19 9.8C19 14.8 12 21 12 21z" /><circle cx="12" cy="10" r="2.5" /></svg>;
}

export function PromptCard({ prompt, answer }: { prompt: Prompt; answer?: Answer | null }) {
  const { lang, s } = useT();
  const [zoom, setZoom] = useState(false);
  const [broken, setBroken] = useState(false);
  const src = portrait(prompt.portraitUrl);
  const name = answer?.name ?? prompt.name;
  const hidden = !name;

  useEffect(() => { setBroken(false); }, [prompt.id]);
  useEffect(() => {
    if (!zoom) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && setZoom(false);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [zoom]);

  return (
    <>
      <div className={`prompt${answer ? ' reveal' : ''}`}>
        <div className="ph" onClick={() => src && !broken && setZoom(true)}>
          {src && !broken ? (
            <img src={src} alt={name ?? s.hiddenPersonAlt} onError={() => setBroken(true)} draggable={false} />
          ) : (
            <div className="mono display">{name ? name[0] : '?'}</div>
          )}
          <span className="badge">{categoryLabel(prompt.category, lang)}</span>
          {src && !broken && <span className="zoom"><Icon name="zoom" size={17} /></span>}
        </div>
        <div className="pb">
          <small>{hidden ? s.faceModeHud : s.thisPerson}</small>
          <h2 className="display">{hidden ? s.hiddenName : name}</h2>
          {answer ? (
            <p>{answerText(answer, lang)}{answer.origins ? '' : ` · ${answer.birthYear}`}</p>
          ) : (
            <p className="q">{prompt.ask === 'origin' ? s.whereRoots : s.whereBorn}</p>
          )}
        </div>
      </div>
      {zoom && (
        <div className="lightbox" onClick={() => setZoom(false)}>
          <img src={src} alt="" />
        </div>
      )}
    </>
  );
}

export function SourceCredit({ answer, compact = false }: { answer: Answer; compact?: boolean }) {
  const { s } = useT();
  const wikiUrl = answer.wikidataId ? `https://www.wikidata.org/wiki/${encodeURIComponent(answer.wikidataId)}` : 'https://www.wikidata.org';
  const imgUrl = answer.attribution.sourceUrl || '';
  return (
    <div className={compact ? 'rr-credit' : 'credit'}>
      <span>{s.photoCredit}: </span>
      {imgUrl ? (
        <a href={imgUrl} target="_blank" rel="noopener noreferrer">
          {answer.attribution.author} · {answer.attribution.license}
        </a>
      ) : (
        <span>{answer.attribution.author} · {answer.attribution.license}</span>
      )}
      <span> · {s.dataCredit}: </span>
      <a href={wikiUrl} target="_blank" rel="noopener noreferrer">Wikidata (CC0)</a>
      {answer.originSource && <> · {s.rootsSource}: <a href={answer.originSource} target="_blank" rel="noopener noreferrer">Wikipedia</a></>}
    </div>
  );
}
