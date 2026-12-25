import { useEffect, useState } from 'react';
import { Topbar } from '../components/Topbar';
import { api, portrait } from '../lib/api';
import type { Health, QuizMode } from '../lib/api';
import { WinterRoom } from '../components/WinterRoom';
import { ModeIcon } from '../components/ModeIcon';
import { daysToNewYear, useFestive } from '../lib/theme';
import { go } from '../lib/router';
import { unlockVoice } from '../lib/voice';
import { pts } from '../lib/format';
import { DAILY_SETS_PER_DAY, bestOf, dailySetsCompleted, discovered, nextDailySet, streak } from '../lib/prefs';
import { useT } from '../lib/i18n';

const CARDS = [
  { id: 'lionel-messi', label: 'Messi', rot: -7, top: '0%', left: '2%', z: 3 },
  { id: 'keanu-reeves', label: 'Keanu', rot: 5, top: '0%', left: '43%', z: 2 },
  { id: 'erling-haaland', label: 'Haaland', rot: 8, top: '34%', left: '68%', z: 3 },
  { id: 'zendaya', label: 'Zendaya', rot: -4, top: '44%', left: '31%', z: 2 },
  { id: 'cristiano-ronaldo', label: 'Ronaldo', rot: 5, top: '52%', left: '0%', z: 4 },
];

const PINS = [
  { top: '26%', left: '36%', color: '#6cb928' },
  { top: '58%', left: '63%', color: '#ec4f55' },
  { top: '12%', left: '80%', color: '#a81c3a' },
];

function PinSvg({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 44 56" width="42" height="54">
      <path d="M22 2C11.5 2 3.5 10 3.5 20.2 3.5 33.5 22 52 22 52s18.5-18.5 18.5-31.8C40.5 10 32.5 2 22 2z" fill={color} stroke="#14142b" strokeWidth="3" />
      <circle cx="22" cy="20" r="7.2" fill="#14142b" />
    </svg>
  );
}

interface Game { id: string; to: string; title: string; desc: string; note?: string }

export function Home() {
  const { s } = useT();
  const [health, setHealth] = useState<Health | null>(null);
  const [code, setCode] = useState('');
  const [hidden, setHidden] = useState<string[]>([]);

  useEffect(() => { api.health().then(setHealth).catch(() => setHealth(null)); }, []);

  const today = new Date().toISOString().slice(0, 10);
  const doneSets = dailySetsCompleted(today);
  const nextSet = nextDailySet(today);
  const allDone = nextSet == null;
  const dailyBtnLabel = allDone ? s.dailyReplay : nextSet === 2 ? s.dailyPlaySet2 : s.playDaily;
  const best = (mode: QuizMode) => (bestOf(mode) > 0 ? `${s.record}: ${pts(bestOf(mode))}` : '');
  const single: Game[] = [
    { id: 'solo', to: '/new?with=solo&mode=solo', title: s.soloTitle, desc: s.soloDesc },
    { id: 'daily', to: `/play/daily?set=${nextSet ?? 2}`, title: s.dailyTitle, desc: s.dailyShort, note: s.dailyProgress(doneSets.length, DAILY_SETS_PER_DAY) },
    { id: 'viral', to: '/quiz/viral', title: s.viralTitle, desc: s.playViralDesc, note: best('viral') },
    { id: 'survival', to: '/new?with=solo&mode=survival', title: s.survivalTitle, desc: s.survivalShort, note: best('survival') },
    { id: 'who', to: '/new?with=solo&mode=who', title: s.whoTitle, desc: s.playWhoDesc, note: best('who') },
    { id: 'lang', to: '/quiz/lang', title: s.langTitle, desc: s.playLangDesc, note: best('lang') },
    { id: 'tr_il', to: '/play/solo?cat=tr_il', title: s.catTrIl, desc: s.playIlDesc },
  ];
  // The next screen asks who you are playing with.
  const multi: Game[] = [
    { id: 'birth', to: '/new?mode=birth', title: s.playBirth, desc: s.playBirthDesc },
    { id: 'survival', to: '/new?with=party&survival=1', title: s.survivalTitle, desc: s.playLivesDesc },
    { id: 'viral', to: '/new?mode=viral', title: s.viralTitle, desc: s.playViralDesc },
    { id: 'who', to: '/new?mode=who', title: s.whoTitle, desc: s.playWhoDesc },
    { id: 'lang', to: '/new?mode=lang', title: s.langTitle, desc: s.playLangDesc },
    { id: 'tr_il', to: '/new?mode=tr_il', title: s.catTrIl, desc: s.playIlDesc },
    { id: 'origin', to: '/new?mode=origin', title: s.playOrigin, desc: s.playOriginDesc },
  ];
  const tile = (g: Game) => (
    <button key={g.id} type="button" className={`tile t-${g.id}`} onClick={() => go(g.to)}>
      <ModeIcon id={g.id} />
      <span><b>{g.title}</b><small>{g.desc}</small>{g.note && <em>{g.note}</em>}</span>
    </button>
  );
  // One box for every kind of code: party room, 1v1 room or challenge.
  const startCode = () => {
    if (code.trim().length < 4) return;
    unlockVoice();
    go(`/party?room=${encodeURIComponent(code.trim().toUpperCase())}&any=1`);
  };
  const festive = useFestive();
  const toNewYear = daysToNewYear();
  const goDaily = () => go(`/play/daily?set=${nextSet ?? 2}`);

  return (
    <div className="shell home-bg">
      <Topbar active="home" />

      <section className={`hero${festive ? ' winter' : ''}`}>
        {festive && <WinterRoom />}
        <div className="fade-in">
          <div className="eyebrow">{!festive ? s.eyebrow : toNewYear === null ? s.happyNewYear(new Date().getFullYear()) : s.newYearIn(toNewYear)}</div>
          <h1 className="display">{festive ? s.winterTop : s.heroTitleTop}<br />{festive ? s.winterMid : s.heroTitleMid} <em>{festive ? s.winterEm : s.heroTitleEm}</em></h1>
          <p className="lead">{festive ? s.winterLead : s.heroLead}</p>
          <div className="cta">
            <button className="btn big" onClick={goDaily}>
              {dailyBtnLabel}
            </button>
            {festive
              ? <button className="btn ghost big" onClick={() => go('/play/solo')}>{s.winterSolo}</button>
              : <button className="btn ghost big" onClick={() => go('/new')}>{s.findMatch}</button>}
          </div>
          <div className="meta">
            <span><b>{health ? health.celebritiesCount : '1350'}</b>{s.statCelebs}</span>
            <span><b>{doneSets.length}/{DAILY_SETS_PER_DAY}</b>{s.dailyTitle}</span>
            <span><b>{streak()}</b>{s.statStreak}</span>
            <span><b>{discovered().length}</b>{s.statCountries}</span>
          </div>
        </div>

        {!festive && <div className="collage" aria-hidden>
          {CARDS.filter((c) => !hidden.includes(c.id)).map((c) => (
            <div key={c.id} className="cd" style={{ top: c.top, left: c.left, zIndex: c.z, transform: `rotate(${c.rot}deg)` }}>
              <img
                src={portrait(`/portraits/${c.id}.jpg`)}
                alt=""
                onError={() => setHidden((h) => [...h, c.id])}
                draggable={false}
              />
              <span>{c.label}</span>
            </div>
          ))}
          {PINS.map((p, i) => (
            <div key={i} className="pin" style={{ top: p.top, left: p.left }}><PinSvg color={p.color} /></div>
          ))}
        </div>}
      </section>

      <h2 className="modes-title display">{s.singleTitle}</h2>
      <section className="tiles" aria-label={s.singleTitle}>{single.map(tile)}</section>
      <a className="tiles-more" href="#/quiz/tune">{s.tuneTitle} →</a>

      <h2 className="modes-title display">{s.multiTitle}</h2>
      <section className="multi-bar" aria-label={s.multiStart}>
        <button className="btn big" onClick={() => go('/new')}>{s.multiStart}</button>
        <div className="codebox">
          <input
            value={code}
            maxLength={6}
            aria-label={s.haveCode}
            placeholder={s.haveCode}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && startCode()}
          />
          <button className="btn ghost small" disabled={code.trim().length < 4} onClick={startCode}>{s.join}</button>
        </div>
      </section>
      <section className="tiles" aria-label={s.multiTitle}>{multi.map(tile)}</section>

      <section className="howto" aria-label={s.howLabel}>
        <div className="step">
          <span className="num">1</span>
          <div><b>{s.step1Title}</b><span>{s.step1Desc}</span></div>
        </div>
        <div className="step">
          <span className="num">2</span>
          <div><b>{s.step2Title}</b><span>{s.step2Desc}</span></div>
        </div>
        <div className="step">
          <span className="num">3</span>
          <div><b>{s.step3Title}</b><span>{s.step3Desc}</span></div>
        </div>
      </section>

      <p className="foot">{s.footer}<br /><a href="#/privacy">{s.navPrivacy}</a></p>
    </div>
  );
}
