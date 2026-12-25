import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { WorldMap } from '../components/WorldMap';
import type { LL } from '../components/WorldMap';
import { ClipAnswer, ClipCard } from '../components/ClipCard';
import { FaceGrid, WhoCard } from '../components/Faces';
import type { Who, WhoAnswer } from '../components/Faces';
import { TuneAnswer, VoiceAnswer, VoiceCard, VoiceCredit } from '../components/VoiceCard';
import { Setup } from './Setup';
import { answerSpot, answerText, factOf, playName } from '../lib/category';
import { unlockVoice } from '../lib/voice';
import { Topbar } from '../components/Topbar';
import { Icon, PromptCard, SourceCredit } from '../components/ui';
import { API_BASE } from '../lib/api';
import type { Answer, Category, Prompt, QuizResult, QuizRound } from '../lib/api';
import { appUrl, copy, km, pts } from '../lib/format';
import { useT } from '../lib/i18n';
import { discover, ensureIdentity, getHardMap, getNickname, isMuted, playerId, resetIdentity, setMuted } from '../lib/prefs';
import { go } from '../lib/router';
import { playFinish, playGuess, playResult, playTick, playTimeUp, unlockAudio } from '../lib/sound';

interface Member {
  id: string;
  nickname: string;
  score: number;
  connected: boolean;
  locked: boolean;
  lastScore: number;
  lastDistanceKm: number | null;
  guess: LL | null;
  choice: number | null;
  correct: boolean | null;
  spot: LL | null;
  /** Survival rooms only; 0 = watching. */
  lives: number | null;
  outRound: number;
}
interface SoundAnswer { countries: string[]; spot: LL }
interface Reveal { voice?: SoundAnswer & { language: string }; tune?: SoundAnswer & NonNullable<QuizResult['tune']>; clip?: SoundAnswer & NonNullable<QuizResult['clip']>; who?: WhoAnswer }
interface State {
  code: string;
  phase: 'lobby' | 'playing' | 'result' | 'over';
  hostId: string;
  category: Category;
  faceOnly: boolean;
  survival: boolean;
  totalRounds: number;
  roundsSetting: number;
  seconds: number;
  maxPlayers: number;
  round: number;
  msLeft: number;
  /** Exactly one of prompt, voiceUrl, clip and who is set during a round. */
  prompt: Prompt | null;
  voiceUrl?: string;
  clip?: NonNullable<QuizRound['clip']>;
  who?: Who;
  reveal: Reveal | null;
  answer: Answer | null;
  players: Member[];
}

const MINE = '#2563eb'; // same blue as your own pin on the map
const COLORS = ['#a81c3a', '#b45309', '#6cb928', '#7c3aed', '#e67e22', '#0e9488', '#d4a017', '#db2777', '#64748b', '#8b5e34'];
/** Lives first, then who lasted longer, then points. Without survival only points differ. */
const byRank = (a: Member, b: Member) => (b.lives ?? 0) - (a.lives ?? 0) || b.outRound - a.outRound || b.score - a.score;
const setUrl = (code: string) =>
  window.history.replaceState(null, '', code ? `#/party?room=${code}` : '#/party');

export function Party({ params }: { params: URLSearchParams }) {
  const { lang, s } = useT();
  const sRef = useRef(s);
  sRef.current = s;
  const [linkCode] = useState(() => (params.get('room') ?? '').trim().toUpperCase());
  const [st, setSt] = useState<State | null>(null);
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const [offline, setOffline] = useState(false);
  const [guess, setGuess] = useState<LL | null>(null);
  const lockedRef = useRef(false);
  const [sent, setSent] = useState(false);
  const [msLeft, setMsLeft] = useState(0);
  const [muted, setMutedState] = useState(isMuted());
  const [toast, setToast] = useState('');
  const sock = useRef<Socket | null>(null);
  const code = useRef('');
  const gen = useRef(0);
  const renewed = useRef(false);
  const unwatch = useRef(() => {});
  const me = useRef(playerId());
  const deadline = useRef(0);
  const guessRef = useRef<LL | null>(null);
  guessRef.current = guess;

  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2000); };

  const close = useCallback(() => {
    gen.current += 1;
    code.current = '';
    unwatch.current();
    sock.current?.removeAllListeners();
    sock.current?.disconnect();
    sock.current = null;
  }, []);

  const enter = useCallback(async (target: string | null) => {
    close();
    const mine = gen.current;
    setErr('');
    const id = await ensureIdentity();
    if (mine !== gen.current) return;
    me.current = id.playerId;
    const raw = getNickname();
    const who = { ...id, nickname: raw === 'Oyuncu' || raw === 'Player' ? sRef.current.defaultNick : raw };
    code.current = target ?? '';
    const sk = io(API_BASE || undefined, { transports: ['websocket'], timeout: 8000 });
    sock.current = sk;
    sk.on('connect', () => {
      setOffline(false);
      // After a dropped connection this is what gives the seat and score back.
      if (code.current) sk.emit('party:join', { ...who, code: code.current });
      else sk.emit('party:create', { ...who, category: params.get('cat') ?? 'all', faceOnly: params.get('face') === '1', survival: params.get('survival') === '1', totalRounds: Number(params.get('rounds')) || 5, seconds: 30 });
    });
    // Also right after coming back from the chat app the link was sent with; asking for the seat again is harmless.
    const back = () => {
      if (document.visibilityState !== 'visible' || !code.current) return;
      if (sk.connected) sk.emit('party:join', { ...who, code: code.current });
      else sk.connect();
    };
    document.addEventListener('visibilitychange', back);
    unwatch.current = () => document.removeEventListener('visibilitychange', back);
    sk.on('disconnect', () => setOffline(true));
    sk.on('connect_error', () => {
      setOffline(true);
      setErr(sRef.current.connectErr);
    });
    sk.on('party:state', (d: State) => {
      if (code.current !== d.code) { code.current = d.code; setUrl(d.code); }
      deadline.current = Date.now() + d.msLeft;
      setMsLeft(d.msLeft);
      setErr('');
      setSt(d);
    });
    sk.on('party:error', (d: { code: string }) => {
      if (d.code === 'INVALID_IDENTITY') {
        resetIdentity();
        // An outdated identity is ours to renew: go in once more without bothering the player.
        if (!renewed.current) {
          renewed.current = true;
          void enter(target);
          return;
        }
      }
      setErr(sRef.current.errors[d.code] ?? sRef.current.genericErr);
      if (d.code === 'NEED_PLAYERS') return; // still in the room
      const typed = code.current;
      close();
      setSt(null);
      setUrl('');
      // A typed code can also be a friend's 1v1 room.
      if (d.code === 'NOT_FOUND' && params.get('any')) go(`/duel?room=${encodeURIComponent(typed)}&any=1`);
    });
  }, [close, params]);

  useEffect(() => {
    if (linkCode.length >= 4) void enter(linkCode);
    else if (params.get('new')) void enter(null);
    return close;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enter, close, linkCode]);

  // A new round, or another video for the same one, clears the pin.
  const roundId = st ? `${st.code}-${st.round}-${st.phase === 'lobby'}-${st.clip?.yt ?? ''}` : '';
  useEffect(() => { setGuess(null); setChoice(null); setSent(false); }, [roundId]);

  const phase = st?.phase;
  useEffect(() => {
    if (!st) return;
    const mine = st.players.find((p) => p.id === me.current);
    if (phase === 'result' && mine) {
      if (mine.guess || mine.choice !== null) playResult(mine.lastScore);
      if (st.answer && !st.who && mine.lastDistanceKm != null && mine.lastDistanceKm <= 600) discover(st.answer.birthplace.countryCode);
    }
    if (phase === 'over') playFinish([...st.players].sort(byRank)[0]?.id === me.current);
    // Sounds belong to phase changes, not to every state update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, st?.round]);

  const send = useCallback(() => {
    const g = guessRef.current;
    if (!g || !st) return;
    sock.current?.emit('party:guess', { round: st.round, lat: g.lat, lng: g.lng });
    setSent(true);
  }, [st]);
  const pickFace = useCallback((i: number) => {
    if (!st?.who || st.phase !== 'playing' || lockedRef.current) return;
    playGuess();
    sock.current?.emit('party:guess', { round: st.round, choice: i });
    setChoice(i);
    setSent(true);
  }, [st]);
  const pickRef = useRef(pickFace);
  pickRef.current = pickFace;
  const sendRef = useRef(send);
  sendRef.current = send;

  /** Out of lives in a survival room. */
  const watching = Boolean(st?.survival) && st?.players.find((p) => p.id === me.current)?.lives === 0;
  const locked = sent || watching || Boolean(st?.players.find((p) => p.id === me.current)?.locked);
  lockedRef.current = locked;

  useEffect(() => {
    if (phase !== 'playing' && phase !== 'result') return;
    let last = 11;
    const id = window.setInterval(() => {
      const rem = Math.max(0, deadline.current - Date.now());
      setMsLeft(rem);
      if (phase !== 'playing') return;
      const sec = Math.ceil(rem / 1000);
      if (sec > 0 && sec < last) { last = sec; if (sec <= 10) playTick(sec <= 5); }
      if (rem === 0) {
        window.clearInterval(id);
        playTimeUp();
        if (!lockedRef.current) sendRef.current(); // a placed pin counts
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [phase, st?.round]);

  useEffect(() => {
    if (phase !== 'playing') return;
    const h = (e: KeyboardEvent) => {
      if (!e.repeat && /^[1-4]$/.test(e.key)) pickRef.current(Number(e.key) - 1);
      if (e.repeat || (e.key !== 'Enter' && e.key !== ' ') || lockedRef.current || !guessRef.current) return;
      e.preventDefault();
      playGuess();
      sendRef.current();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [phase]);

  const color = useMemo(() => {
    const ids = st?.players.map((p) => p.id) ?? [];
    return (id: string) => id === me.current ? MINE : COLORS[Math.max(0, ids.indexOf(id)) % COLORS.length];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st?.players.map((p) => p.id).join()]);

  const others = useMemo(
    () => phase === 'result'
      ? st!.players.filter((p) => p.guess && p.id !== me.current).map((p) => ({ ...p.guess!, id: p.id, label: p.nickname, color: color(p.id) }))
      : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [phase, st?.round, color]
  );

  const answerPin = useMemo(() => {
    if (st?.who && (phase === 'playing' || phase === 'result')) return { lat: st.who.birthplace.lat, lng: st.who.birthplace.lng };
    if (phase !== 'result' || !st) return null;
    const mine = st.players.find((p) => p.id === me.current);
    const sound = st.reveal?.voice ?? st.reveal?.tune ?? st.reveal?.clip;
    if (sound) return mine?.correct ? null : mine?.spot ?? sound.spot;
    return st.answer && answerSpot(st.answer, mine?.guess);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, st?.round]);

  const leave = () => {
    sock.current?.emit('party:leave');
    close();
    setSt(null);
    setUrl('');
  };

  // ---------- entrance ----------
  if (!st) {
    return (
      <div className="shell">
        <Topbar />
        <main className="page lobby fade-in">
          <h1 className="display">{s.partyTitle}</h1>
          <div className="panel">
            {err ? (
              <>
                <div className="danger" role="alert">{err}</div>
                <button className="btn big block" onClick={() => go('/new')}>{s.multiStart}</button>
              </>
            ) : <div className="spinner" />}
          </div>
        </main>
      </div>
    );
  }

  const host = st.hostId === me.current;
  const ranking = [...st.players].sort(byRank);
  const online = st.players.filter((p) => p.connected).length;
  if (editing && (st.phase === 'lobby' || st.phase === 'over')) {
    return (
      <Setup
        params={new URLSearchParams('with=party')}
        onCancel={() => setEditing(false)}
        onParty={(c) => { sock.current?.emit('party:settings', { ...c, seconds: 30 }); setEditing(false); }}
      />
    );
  }

  // ---------- lobby and final table ----------
  if (st.phase === 'lobby' || st.phase === 'over') {
    return (
      <div className="shell">
        <Topbar />
        <main className="page lobby fade-in">
          <h1 className="display">{st.phase === 'over' ? s.partyWinner(ranking[0]?.nickname ?? '') : s.partyInvite}</h1>
          <div className="panel">
            {offline && <div className="danger" role="status">{s.reconnecting}</div>}
            {st.phase === 'lobby' && <div className="invite-code" aria-label={s.roomCodeLabel}>{st.code}</div>}
            <button className={`btn block${online < 2 ? ' big' : ' ghost'}`} onClick={async () => { await copy(appUrl(`/party?room=${st.code}`)); flash(s.copiedInviteLink); }}>
              <Icon name="copy" size={18} /> {s.partyCopyLink}
            </button>
            <div>
              <label className="t">{s.partyPlayers} · {st.players.length}/{st.maxPlayers}</label>
              <ul className="party-list">
                {ranking.map((p, i) => (
                  <li key={p.id}>
                    <span className="dot" style={{ background: color(p.id) }}>{st.phase === 'over' ? i + 1 : Array.from(p.nickname)[0]?.toUpperCase()}</span>
                    <b>{p.nickname}{p.id === me.current && <span className="me-tag">{s.youTag}</span>}</b>
                    <em>{!p.connected ? s.partyAway : p.id === st.hostId ? s.partyHost : ''}</em>
                    {st.phase === 'over' && <span className="v">{pts(p.score, lang)}</span>}
                    {host && p.id !== me.current && (
                      <button className="link-sub" aria-label={s.partyKickAria(p.nickname)} onClick={() => sock.current?.emit('party:kick', { playerId: p.id })}>{s.partyKick}</button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <div className="game-line">
              <span>{playName(st.category, lang)}{st.faceOnly && ` · ${s.faceMode}`} · {s.roundsN(st.roundsSetting)}{st.survival && ` · ${s.livesShort}`}</span>
              {host && <button className="link-sub" onClick={() => setEditing(true)}>{s.changeGame}</button>}
            </div>
            {err && <div className="danger" role="alert">{err}</div>}
            {host ? (
              <>
                <button className="btn green big block" disabled={online < 2 || offline} onClick={() => { unlockAudio(); unlockVoice(); sock.current?.emit('party:start'); }}>
                  {st.phase === 'over' ? s.partyRestart : s.partyStart}
                </button>
                {online < 2 && <p className="muted center" style={{ margin: 0 }}>{st.players.length > 1 ? s.partyAllAway : s.partyNeedTwo}</p>}
              </>
            ) : <p className="muted center" style={{ margin: 0 }}>{s.partyWaitHost}</p>}
            <button className="link-sub" onClick={leave}>{s.partyLeave}</button>
          </div>
        </main>
        {toast && <div className="toast">{toast}</div>}
      </div>
    );
  }

  // ---------- round ----------
  const left = Math.ceil(msLeft / 1000);
  const showing = st.phase === 'result';
  const mine = st.players.find((p) => p.id === me.current);
  const { reveal } = st;
  const outcome = (p: Member) => {
    if (p.choice !== null) return p.correct ? `✓ +${pts(p.lastScore, lang)}` : s.wrong;
    if (!p.guess) return s.noGuess;
    return `+${pts(p.lastScore, lang)} · ${p.correct ? s.langHit : km(p.lastDistanceKm ?? 0, lang)}`;
  };
  const players = st.players.filter((p) => p.connected && p.lives !== 0);
  const pinHint = st.clip ? s.viralPin : st.category === 'tune' ? s.tunePin : st.voiceUrl ? s.langPin : st.prompt?.ask === 'origin' ? s.pinHintRoots : s.duelPinHint;
  return (
    <div className="stage party-stage" onPointerDown={unlockAudio}>
      <WorldMap
        guess={showing ? mine?.guess ?? null : guess}
        answer={answerPin}
        others={others}
        view={st.prompt?.view ?? 'world'}
        hard={getHardMap()}
        interactive={!showing && !locked && !st.who}
        onPick={setGuess}
        roundKey={`${st.code}-${st.round}`}
      />
      {st.prompt && <PromptCard prompt={st.prompt} answer={st.answer} />}
      {st.voiceUrl && <VoiceCard key={st.round} url={st.voiceUrl} language={st.reveal?.voice?.language} tune={st.reveal?.tune} question={st.category === 'tune' ? s.tuneQuestion : undefined} />}
      {st.clip && <ClipCard key={st.clip.yt} clip={st.clip} title={st.reveal?.clip?.title[lang]} onFail={() => sock.current?.emit('party:swap', { round: st.round })} />}
      {st.who && <WhoCard who={st.who} />}
      <div className="hud">
        <div className={`pill timer-pill${!showing && left <= 5 ? ' urgent' : ''}`}><small>{s.timeLabel}</small><b>{left}</b></div>
        <div className="pill"><small>{s.partyTitle}</small><b>{st.round + 1}<span style={{ opacity: 0.5 }}>/{st.totalRounds}</span></b></div>
        <button className="exitbtn" onClick={() => { leave(); go('/'); }} aria-label={s.partyLeave}><Icon name="close" /></button>
      </div>
      <ol className="party-rank" aria-label={s.partyPlayers}>
        {ranking.map((p) => (
          <li key={p.id} className={`${p.id === me.current ? 'me' : ''}${p.connected ? '' : ' away'}`}>
            <span className="dot" style={{ background: color(p.id) }}>{!showing && p.locked ? '✓' : Array.from(p.nickname)[0]?.toUpperCase()}</span>
            <b>{p.nickname}</b>
            <span className="v">{p.lives !== null ? <i className="hearts" aria-label={`${p.lives}`}>{'♥'.repeat(p.lives) || '—'}</i> : pts(p.score, lang)}</span>
            {showing && p.lives !== 0 && <small>{outcome(p)}</small>}
          </li>
        ))}
      </ol>
      <div className="maptools">
        <button className={`tool${muted ? '' : ' on'}`} onClick={() => { setMuted(!muted); setMutedState(!muted); }}>{muted ? s.soundOff : s.soundOn}</button>
      </div>
      <div className="dock">
        {offline && <div className="hintline danger" role="status">{s.reconnecting}</div>}
        {!showing && (
          <>
            <div className="hintline">{watching ? s.livesOut : guess || locked ? s.partyLocked(st.players.filter((p) => p.locked).length, players.length) : st.who ? s.whichFace : pinHint}</div>
            {!st.who && !watching && <button className="btn big" disabled={!guess || locked || offline} onClick={() => { playGuess(); send(); }}>{locked ? s.partyWaiting : s.guessBtn}</button>}
          </>
        )}
        {st.who && <FaceGrid who={st.who} answer={reveal?.who} choice={showing ? mine?.choice ?? null : choice} disabled={locked || showing} onPick={pickFace} />}
        {showing && (
          <div className="result compact">
            {st.answer && !st.who && <><div className="where">{answerText(st.answer, lang)}</div><p className="fact">{factOf(st.answer, lang)}</p></>}
            {reveal?.voice && <VoiceAnswer language={reveal.voice.language} countries={reveal.voice.countries} />}
            {reveal?.tune && <TuneAnswer tune={reveal.tune} countries={reveal.tune.countries} />}
            {reveal?.clip && <ClipAnswer clip={reveal.clip} countries={reveal.clip.countries} />}
            {host
              ? <button className="btn block" onClick={() => sock.current?.emit('party:next')}>{s.partyNext} · {left}</button>
              : <div className="muted center">{s.partyNextIn(left)}</div>}
            {st.answer && <SourceCredit answer={st.answer} />}
            {reveal?.voice && <VoiceCredit />}
          </div>
        )}
      </div>
    </div>
  );
}
