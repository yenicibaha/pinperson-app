import { useState } from 'react';
import { Topbar } from '../components/Topbar';
import { useT } from '../lib/i18n';
import { go } from '../lib/router';
import { unlockVoice } from '../lib/voice';
import { Quiz } from './Quiz';

type Mode = 'lang' | 'lang_survival' | 'tune' | 'viral';

/** The tap that starts the game also gives the browser permission to play sound. */
export function Voice({ auto }: { auto: Mode }) {
  const { s } = useT();
  const [mode, setMode] = useState<Mode | null>(null);
  if (mode) return <Quiz mode={mode} category="all" />;
  const start = (m: Mode) => { unlockVoice(); setMode(m); };
  const isLang = auto === 'lang' || auto === 'lang_survival';
  const [title, intro] = auto === 'viral' ? [s.viralTitle, s.viralIntro] : auto === 'tune' ? [s.tuneTitle, s.tuneIntro] : [s.langTitle, s.langIntro];
  return (
    <div className="shell">
      <Topbar />
      <main className="page lobby fade-in">
        <h1 className="display">{title}</h1>
        <div className="panel">
          <p className="muted" style={{ margin: 0, lineHeight: 1.55 }}>{intro}</p>
          {isLang ? <>
            <button className={`btn big block${auto === 'lang_survival' ? ' ghost' : ''}`} onClick={() => start('lang')}>{s.langTen}</button>
            <button className={`btn big block${auto === 'lang_survival' ? '' : ' ghost'}`} onClick={() => start('lang_survival')}>{s.langLives}</button>
          </> : <button className="btn big block" onClick={() => start(auto)}>{s.langTen}</button>}
          <p className="picker-hint">{s.langSoundHint}{auto === 'viral' && <><br />{s.viralNotice}</>}</p>
          {!isLang && <button className="link-sub" onClick={() => go('/quiz/lang')}>{s.langTitle}</button>}
        </div>
      </main>
    </div>
  );
}
