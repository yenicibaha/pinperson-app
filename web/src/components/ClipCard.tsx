import { useEffect, useRef } from 'react';
import type { QuizResult, QuizRound } from '../lib/api';
import { countryName } from '../lib/format';
import { useT } from '../lib/i18n';

const HOST = 'https://www.youtube-nocookie.com';

/** One viral clip in YouTube's own player. `onFail` runs when the owner blocks it here or took it down. */
export function ClipCard({ clip, title, onFail, onSwap }: { clip: NonNullable<QuizRound['clip']>; title?: string; onFail: () => void; onSwap?: () => void }) {
  const { s } = useT();
  const frame = useRef<HTMLIFrameElement>(null);
  const fail = useRef(onFail);
  fail.current = onFail;
  useEffect(() => {
    const h = (e: MessageEvent) => {
      if (e.origin !== HOST || e.source !== frame.current?.contentWindow) return;
      try {
        if (JSON.parse(String(e.data)).event === 'onError') fail.current();
      } catch { /* not a player event */ }
    };
    window.addEventListener('message', h);
    return () => window.removeEventListener('message', h);
  }, []);
  const src = `${HOST}/embed/${clip.yt}?autoplay=1&playsinline=1&rel=0&enablejsapi=1&start=${clip.from}&origin=${encodeURIComponent(location.origin)}`;
  return (
    <div className="prompt clip-card">
      <iframe
        ref={frame}
        src={src}
        title={s.viralQuestion}
        allow="autoplay; encrypted-media; picture-in-picture"
        referrerPolicy="strict-origin-when-cross-origin"
        onLoad={() => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1 }), HOST)}
      />
      <div className="pb">
        <h2 className="display">{title ?? s.viralQuestion}</h2>
        {onSwap && <button className="link-sub" onClick={onSwap}>{s.viralSwap}</button>}
      </div>
    </div>
  );
}

export function ClipAnswer({ clip, countries }: { clip: NonNullable<QuizResult['clip']>; countries: string[] }) {
  const { lang, s } = useT();
  return (
    <>
      <div className="where" style={{ marginTop: 14 }}>{clip.title[lang]}: <span>{countries.map((c) => countryName(c, lang)).join(', ')}</span></div>
      <p className="fact">{clip.by} · <a href={`https://www.youtube.com/watch?v=${clip.yt}`} target="_blank" rel="noopener noreferrer">{s.viralWatch}</a></p>
    </>
  );
}
