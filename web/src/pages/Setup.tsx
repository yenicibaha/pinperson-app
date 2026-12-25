import { useState } from 'react';
import { ModeIcon } from '../components/ModeIcon';
import { Topbar } from '../components/Topbar';
import { GROUPS, everything, groupName, groupsOf, toggleGroup } from '../lib/category';
import { useT } from '../lib/i18n';
import { go } from '../lib/router';
import { unlockVoice } from '../lib/voice';

type With = 'solo' | 'live' | 'friend' | 'party';
type Step = 'with' | 'code' | 'mode' | 'theme' | 'group' | 'face' | 'win' | 'rounds';
interface Answers { with?: With; mode?: string; theme?: 'birth' | 'origin'; cat?: string; face?: boolean; survival?: boolean; rounds?: number }
export interface PartyChoice { category: string; faceOnly: boolean; survival: boolean; totalRounds: number }

const WITHS = ['solo', 'live', 'friend', 'party'];
const MULTI_MODES = ['birth', 'who', 'viral', 'lang', 'tr_il', 'origin', 'tune'];
const SOLO_MODES = ['solo', 'survival', 'who'];

const themeFor = (a: Answers) => (a.mode === 'origin' ? 'origin' : a.mode === 'birth' || a.mode === 'who' ? 'birth' : a.theme);

/** The next thing we still need to know, or null when the game can start. */
function nextStep(a: Answers): Step | null {
  if (!a.with) return 'with';
  if (!a.mode) return 'mode';
  const solo = a.with === 'solo';
  if ((a.mode === 'solo' || a.mode === 'survival') && !a.theme) return 'theme';
  if ((a.mode === 'birth' || a.mode === 'origin' || solo) && !a.cat) return 'group';
  if ((a.mode === 'birth' || a.mode === 'solo') && themeFor(a) === 'birth' && a.face === undefined) return 'face';
  if (a.with === 'party' && a.survival === undefined) return 'win';
  if (a.with === 'party' && !a.rounds) return 'rounds';
  return null;
}

function start(a: Answers): string {
  const cat = a.cat ?? a.mode!;
  const q = `cat=${encodeURIComponent(cat)}&face=${a.face ? 1 : 0}`;
  if (a.with === 'live') return `/duel?auto=1&${q}`;
  if (a.with === 'friend') return `/duel?make=1&${q}`;
  if (a.with === 'party') return `/party?new=1&${q}&survival=${a.survival ? 1 : 0}&rounds=${a.rounds}`;
  return a.mode === 'solo' ? `/play/solo?${q}` : `/quiz/${a.mode}?${q}`;
}

/** Sets a game up with one question per screen. Anything the link already says is not asked. */
export function Setup({ params, onParty, onCancel }: { params: URLSearchParams; onParty?: (c: PartyChoice) => void; onCancel?: () => void }) {
  const { lang, s } = useT();
  const [first] = useState<Answers>(() => {
    const w = params.get('with') ?? '';
    const m = params.get('mode') ?? '';
    return {
      with: WITHS.includes(w) ? (w as With) : undefined,
      mode: [...MULTI_MODES, ...SOLO_MODES].includes(m) ? m : undefined,
      survival: params.get('survival') === '1' ? true : undefined,
    };
  });
  const [past, setPast] = useState<Answers[]>([]);
  const [a, setA] = useState<Answers>(first);
  const [askCode, setAskCode] = useState(false);
  const [code, setCode] = useState('');
  const [pick, setPick] = useState<string | null>(null);

  const step: Step = askCode ? 'code' : nextStep(a) ?? 'rounds';
  const theme = themeFor(a) ?? 'birth';
  const groups = pick ?? everything(theme);

  const answer = (patch: Answers) => {
    const next = { ...a, ...patch };
    if (nextStep(next)) {
      setPast([...past, a]);
      setA(next);
      setPick(null);
      return;
    }
    unlockVoice(); // this tap is what lets the first recording play
    if (onParty) onParty({ category: next.cat ?? next.mode!, faceOnly: Boolean(next.face), survival: Boolean(next.survival), totalRounds: next.rounds! });
    else go(start(next));
  };
  const back = () => {
    if (askCode) return setAskCode(false);
    if (past.length === 0) return onCancel ? onCancel() : go('/');
    setA(past[past.length - 1]);
    setPast(past.slice(0, -1));
    setPick(null);
  };
  const joinCode = () => {
    const c = code.trim().toUpperCase();
    if (c.length < 4) return;
    unlockVoice();
    go(`/party?room=${encodeURIComponent(c)}&any=1`);
  };

  const names: Record<string, [string, string]> = {
    birth: [s.playBirth, s.playBirthDesc], origin: [s.playOrigin, s.playOriginDesc], who: [s.whoTitle, s.playWhoDesc],
    viral: [s.viralTitle, s.playViralDesc], lang: [s.langTitle, s.playLangDesc], tr_il: [s.catTrIl, s.playIlDesc], tune: [s.tuneTitle, s.playTuneDesc],
    solo: [s.soloTitle, s.soloDesc], survival: [s.survivalTitle, s.survivalDesc],
  };
  const option = (id: string, title: string, desc: string, onClick: () => void, icon?: string) => (
    <button key={id} type="button" className="ask" onClick={onClick}>
      {icon && <ModeIcon id={icon} />}
      <span><b>{title}</b>{desc && <small>{desc}</small>}</span>
    </button>
  );

  const question: Record<Step, string> = {
    with: s.askWith, code: s.askCode, mode: s.askMode, theme: s.pickTheme, group: s.askGroup, face: s.askFace, win: s.askWin, rounds: s.partyRoundsAsk,
  };

  return (
    <div className="shell">
      <Topbar active={a.with === 'solo' ? undefined : 'duel'} />
      <main className="page lobby fade-in" key={`${step}-${past.length}`}>
        <button type="button" className="ask-back" onClick={back}>← {s.back}</button>
        <h1 className="display ask-title">{question[step]}</h1>
        {step === 'with' && (
          <div className="asks">
            {option('live', s.withLive, s.withLiveDesc, () => answer({ with: 'live' }), 'live')}
            {option('friend', s.withFriend, s.withFriendDesc, () => answer({ with: 'friend' }), 'friend')}
            {option('party', s.withParty, s.withPartyDesc, () => answer({ with: 'party' }), 'party')}
            {!a.mode && option('code', s.withCode, s.withCodeDesc, () => setAskCode(true), 'code')}
          </div>
        )}
        {step === 'code' && (
          <div className="asks">
            <input className="ask-code" autoFocus value={code} maxLength={6} aria-label={s.askCode} placeholder={s.roomCodePlaceholder} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && joinCode()} />
            <button className="btn big block" disabled={code.trim().length < 4} onClick={joinCode}>{s.join}</button>
          </div>
        )}
        {step === 'mode' && (
          <div className="asks">
            {(a.with === 'solo' ? SOLO_MODES : MULTI_MODES).map((m) => option(m, names[m][0], names[m][1], () => answer({ mode: m }), m))}
          </div>
        )}
        {step === 'theme' && (
          <div className="asks">
            {option('birth', s.themeBirth, s.themeBirthDesc, () => answer({ theme: 'birth' }), 'birth')}
            {option('origin', s.themeOrigin, s.themeOriginDesc, () => answer({ theme: 'origin' }), 'origin')}
          </div>
        )}
        {step === 'group' && (
          <div className="asks">
            <button type="button" className={`ask tick${groups === everything(theme) ? ' on' : ''}`} aria-pressed={groups === everything(theme)} onClick={() => setPick(everything(theme))}><span><b>{s.askEverybody}</b></span></button>
            {GROUPS[theme].map((g) => {
              const on = groupsOf(groups).includes(g);
              return <button key={g} type="button" className={`ask tick${on ? ' on' : ''}`} aria-pressed={on} onClick={() => setPick(toggleGroup(groups, g))}><span><b>{groupName(g, lang)}</b></span></button>;
            })}
            <p className="picker-hint">{s.pickHint}</p>
            <button className="btn big block" onClick={() => answer({ cat: groups })}>{s.next}</button>
          </div>
        )}
        {step === 'face' && (
          <div className="asks">
            {option('name', s.faceNo, s.faceNoDesc, () => answer({ face: false }))}
            {option('face', s.faceYes, s.faceYesDesc, () => answer({ face: true }))}
          </div>
        )}
        {step === 'win' && (
          <div className="asks">
            {option('points', s.winPoints, s.winPointsDesc, () => answer({ survival: false }), 'birth')}
            {option('lives', s.winLives, s.winLivesDesc, () => answer({ survival: true }), 'survival')}
          </div>
        )}
        {step === 'rounds' && (
          <div className="asks">
            {[5, 10, 15].map((n) => option(String(n), s.roundsN(n), s.roundsMin(Math.round((n * 35) / 60)), () => answer({ rounds: n })))}
          </div>
        )}
        {(a.mode === 'viral' || (step === 'mode' && a.with !== 'solo')) && <p className="picker-hint ask-note">{s.viralNoticeMulti}</p>}
      </main>
    </div>
  );
}
