import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { WorldMap } from '../components/WorldMap';
import type { LL } from '../components/WorldMap';
import { Icon, PromptCard, SourceCredit } from '../components/ui';
import { ClipAnswer, ClipCard } from '../components/ClipCard';
import { FaceGrid, WhoCard } from '../components/Faces';
import type { Who, WhoAnswer } from '../components/Faces';
import { TuneAnswer, VoiceAnswer, VoiceCard, VoiceCredit } from '../components/VoiceCard';
import { unlockVoice } from '../lib/voice';
import { answerSpot, answerText, categoryName, factOf, isSpecial, playName, themeOf } from '../lib/category';
import { Topbar } from '../components/Topbar';
import { API_BASE } from '../lib/api';
import type { Answer, Category, Prompt, QuizResult, QuizRound } from '../lib/api';
import { appUrl, copy, km, pts } from '../lib/format';
import { useT } from '../lib/i18n';
import { go } from '../lib/router';
import { discover, ensureIdentity, getHardMap, getNickname, isMuted, playerId, playerToken, resetIdentity, setMuted } from '../lib/prefs';
import { playFinish, playGuess, playOpponentLocked, playResult, playTick, playTimeUp, unlockAudio } from '../lib/sound';
import { portalGameplayStart, portalGameplayStop, portalHappytime } from '../lib/portal';

interface PState { id: string; nickname: string; isGhost: boolean; hp: number; elo: number; lockedIn: boolean; totalScore: number; roundsWon?: number; totalDistanceKm?: number }
interface RRes { playerId: string; nickname: string; guessLat: number | null; guessLng: number | null; distanceKm: number; score: number; bullseye: boolean; damageTaken: number; timedOut: boolean; choice?: number | null; correct?: boolean; spot?: LL }
interface SoundAnswer { countries: string[]; spot: LL }
interface RoundResult { roundIndex: number; multiplier: number; damageDealt: number; answer?: Answer; voice?: SoundAnswer & { language: string }; tune?: SoundAnswer & NonNullable<QuizResult['tune']>; clip?: SoundAnswer & NonNullable<QuizResult['clip']>; who?: WhoAnswer; results: RRes[]; players: PState[]; matchEnded: boolean }
/** Exactly one of prompt, voiceUrl, clip and who is set. */
interface Round { prompt?: Prompt; voiceUrl?: string; clip?: Clip; who?: Who; number: number; multiplier: number; duration: number }
interface Over { winnerId: string | null; players: PState[]; elo: Record<string, { delta: number; newElo: number }>; canRematch: boolean }

type Clip = NonNullable<QuizRound['clip']>;
type Phase = 'lobby' | 'connecting' | 'searching' | 'playing' | 'result' | 'over';

const MAX_HP = 6000;

export function Duel({ params }: { params?: URLSearchParams }) {
  const { lang, s } = useT();
  const sock = useRef<Socket | null>(null);
  const me = useRef(playerId());
  const tok = useRef(playerToken());
  /** Room of the running match; while set, a new connection resumes it. */
  const live = useRef<string | null>(null);
  /** Bumped on every disconnect, so late async work can tell it is stale. */
  const gen = useRef(0);
  const autoFired = useRef(false);
  const joinedFromLink = useRef<string | null>(null);
  const sRef = useRef(s);
  const langRef = useRef(lang);
  langRef.current = lang;
  sRef.current = s;

  const urlRoom = (params?.get('room') ?? '').trim().toUpperCase();
  const make = params?.get('make') === '1';
  const [phase, setPhase] = useState<Phase>('lobby');
  const cat: Category = params?.get('cat') || 'all';
  const face = params?.get('face') === '1';
  const [joiningLinkCode, setJoiningLinkCode] = useState('');
  const [room, setRoom] = useState('');
  const [players, setPlayers] = useState<PState[]>([]);
  const [round, setRound] = useState<Round | null>(null);
  const [msLeft, setMsLeft] = useState(20000);
  const deadlineRef = useRef<number>(Date.now() + 20000);
  const lastTickSecRef = useRef<number>(21);
  const timeUpFiredRef = useRef<boolean>(false);
  const left = Math.max(0, Math.ceil(msLeft / 1000));
  const [searchSec, setSearchSec] = useState(0);
  const [guess, setGuess] = useState<LL | null>(null);
  const [choice, setChoice] = useState<number | null>(null);
  const [locked, setLocked] = useState(false);
  const [foeLocked, setFoeLocked] = useState(false);
  const [rr, setRr] = useState<RoundResult | null>(null);
  const [over, setOver] = useState<Over | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  /** Set when the quick match was started with the other player's choice. */
  const [swapped, setSwapped] = useState('');
  const queued = useRef('');
  const [hard] = useState(getHardMap());
  const [muted, setMutedState] = useState(isMuted());
  const [toast, setToast] = useState('');
  const [hostAway, setHostAway] = useState(false);
  const [ghost, setGhost] = useState<'replay' | 'bot' | null>(null);
  const [rematch, setRematch] = useState<'idle' | 'sent' | 'wanted' | 'gone'>('idle');
  const guessRef = useRef<LL | null>(null);
  guessRef.current = guess;
  const lockedRef = useRef(false);
  lockedRef.current = locked;

  const disconnect = useCallback(() => {
    gen.current += 1;
    live.current = null;
    sock.current?.emit('duel:leave');
    sock.current?.removeAllListeners();
    sock.current?.disconnect();
    sock.current = null;
  }, []);
  useEffect(() => () => {
    disconnect();
    // React runs effects twice in development; let the second run start again.
    autoFired.current = false;
    joinedFromLink.current = null;
  }, [disconnect]);

  // Phones freeze the page in the background; go back in as soon as it is on screen again.
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible' && live.current && sock.current && !sock.current.connected) sock.current.connect(); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);

  const ident = useCallback(() => {
    const raw = getNickname();
    return {
      playerId: me.current,
      playerToken: tok.current,
      nickname: raw === 'Oyuncu' || raw === 'Player' ? sRef.current.defaultNick : raw,
    };
  }, []);

  const renewed = useRef(false);
  /** `quiet` keeps the lobby on screen, used when a friend room is prepared in the background. */
  const connect = useCallback(async (onReady: (sk: Socket) => void, quiet = false) => {
    disconnect();
    const mine = gen.current;
    setRoom('');
    setNotice('');
    if (!quiet) {
      setError('');
      setPhase('connecting');
    }
    const id = await ensureIdentity();
    if (mine !== gen.current) return;
    me.current = id.playerId;
    tok.current = id.playerToken;
    const sk = io(API_BASE || undefined, { transports: ['websocket'], timeout: 8000 });
    sock.current = sk;

    sk.on('connect', () => {
      if (!live.current) return onReady(sk);
      setNotice('');
      sk.emit('duel:resume', { ...ident(), roomCode: live.current });
    });
    sk.on('disconnect', () => { if (live.current) setNotice(sRef.current.reconnecting); });
    sk.on('connect_error', () => {
      if (live.current) return; // keeps retrying by itself
      disconnect();
      setError(sRef.current.connectErr);
      setPhase('lobby');
    });
    sk.on('duel:searching', () => setPhase('searching'));
    sk.on('duel:queue_cancelled', () => setPhase('lobby'));
    sk.on('duel:room_created', (d: { roomCode: string; players: PState[] }) => {
      live.current = d.roomCode; // after a dropped connection go back to this room: its link is already sent
      setNotice('');
      setRoom(d.roomCode);
      setPlayers(d.players);
    });
    sk.on('duel:match_started', (d: { roomCode: string; players: PState[]; category?: Category; faceOnly?: boolean; ghostKind: 'replay' | 'bot' | null }) => {
      const other = queued.current && !d.ghostKind && d.category && queued.current !== `${d.category}|${Boolean(d.faceOnly)}`;
      setSwapped(other ? categoryName(d.category!, langRef.current) + (d.faceOnly ? ` · ${sRef.current.faceMode}` : '') : '');
      queued.current = '';
      live.current = d.roomCode;
      setRoom(d.roomCode);
      setPlayers(d.players);
      setGhost(d.ghostKind);
      setRematch('idle');
      setNotice('');
      setOver(null);
      setRr(null);
    });
    sk.on('duel:round_start', (d: { roundNumber: number; multiplier: number; durationSec: number; prompt?: Prompt; voiceUrl?: string; clip?: Clip; who?: Who; players: PState[]; selfLocked?: boolean }) => {
      setRound({ prompt: d.prompt, voiceUrl: d.voiceUrl, clip: d.clip, who: d.who, number: d.roundNumber, multiplier: d.multiplier, duration: d.durationSec });
      setPlayers(d.players);
      deadlineRef.current = Date.now() + d.durationSec * 1000;
      lastTickSecRef.current = d.durationSec + 1;
      timeUpFiredRef.current = false;
      setMsLeft(d.durationSec * 1000);
      setGuess(null);
      setChoice(null);
      setLocked(Boolean(d.selfLocked));
      setFoeLocked(false);
      setRr(null);
      setPhase('playing');
      portalGameplayStart();
    });
    sk.on('duel:opponent_locked', (d: { playerId: string }) => {
      if (d.playerId !== me.current) {
        setFoeLocked(true);
        playOpponentLocked();
      }
    });
    sk.on('duel:round_result', (d: RoundResult) => {
      setRr(d);
      setPlayers(d.players);
      setPhase('result');
      portalGameplayStop();
      const mine = d.results.find((r) => r.playerId === me.current);
      if (mine) {
        playResult(mine.score);
        if (d.answer && !d.who && !mine.timedOut && mine.distanceKm <= 600 && !d.answer.origins) discover(d.answer.birthplace.countryCode);
      }
    });
    sk.on('duel:match_over', (d: { winnerId: string | null; players: PState[]; canRematch?: boolean; eloChanges: Record<string, { delta: number; newElo: number }> }) => {
      live.current = null;
      setOver({ winnerId: d.winnerId, players: d.players, elo: d.eloChanges ?? {}, canRematch: Boolean(d.canRematch) });
      setPhase('over');
      portalGameplayStop();
      playFinish(d.winnerId === me.current);
      if (d.winnerId === me.current) portalHappytime();
    });
    sk.on('duel:opponent_left', () => setNotice(sRef.current.opponentLeft));
    sk.on('duel:opponent_connection', (d: { playerId: string; connected: boolean }) => {
      if (d.playerId === me.current) return;
      setNotice(d.connected ? '' : sRef.current.foeReconnecting);
      if (d.connected) {
        setToast(sRef.current.foeBack);
        setTimeout(() => setToast(''), 2000);
      }
    });
    sk.on('duel:rematch_wanted', () => setRematch('wanted'));
    sk.on('duel:rematch_unavailable', () => setRematch('gone'));
    sk.on('duel:error', (d: { code?: string; message?: string }) => {
      if (d.code === 'HOST_AWAY') {
        // Probably still in the chat app they sent the link from: keep knocking.
        setHostAway(true);
        window.setTimeout(() => { if (sock.current === sk && sk.connected) onReady(sk); }, 2500);
        return;
      }
      if (d.code === 'INVALID_IDENTITY') {
        resetIdentity();
        // An outdated identity is ours to renew: go in once more without bothering the player.
        if (!renewed.current && !live.current) {
          renewed.current = true;
          void connect(onReady, quiet);
          return;
        }
      }
      disconnect();
      // A typed code can be a room or a challenge; the party page already said it is not one of its rooms.
      if (d.code === 'ROOM_NOT_FOUND' && params?.get('any')) return go(`/play/challenge/${encodeURIComponent(urlRoom)}`);
      setError((d.code && sRef.current.errors[d.code]) || d.message || sRef.current.genericErr);
      setJoiningLinkCode('');
      setRoom('');
      setPhase('lobby');
    });
  }, [disconnect, ident, params, urlRoom]);

  const quick = useCallback(() => {
    unlockVoice();
    setSearchSec(0);
    queued.current = `${cat}|${face}`;
    void connect((sk) => sk.emit('duel:queue', { ...ident(), category: cat, faceOnly: face }));
  }, [connect, ident, cat, face]);

  const createSilentRoom = useCallback(() => {
    void connect((sk) => sk.emit('duel:create_room', { ...ident(), category: cat, faceOnly: face }), true);
  }, [connect, ident, cat, face]);

  const joinRoomByCode = useCallback((code: string) => {
    const clean = code.trim().toUpperCase();
    if (clean.length < 4) return;
    setJoiningLinkCode(clean);
    unlockVoice();
    void connect((sk) => sk.emit('duel:join_room', { ...ident(), roomCode: clean, allModes: true, clips: true }));
  }, [connect, ident]);
  const leave = () => {
    disconnect();
    setPhase('lobby');
    setRoom('');
    setRound(null);
    setRr(null);
    setSearchSec(0);
    setJoiningLinkCode('');
  };

  useEffect(() => {
    if (urlRoom.length >= 4 && joinedFromLink.current !== urlRoom) {
      joinedFromLink.current = urlRoom;
      joinRoomByCode(urlRoom);
      return;
    }
    if (params?.get('auto') === '1' && !autoFired.current) {
      autoFired.current = true;
      quick();
      return;
    }
    // The code should be on screen as soon as the friend room is chosen.
    if (make && !autoFired.current) {
      autoFired.current = true;
      createSilentRoom();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, urlRoom]);

  useEffect(() => {
    if (phase !== 'searching' && phase !== 'connecting') return;
    const t = setInterval(() => setSearchSec((v) => v + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  const lock = useCallback(() => {
    if (!guess || locked || phase !== 'playing') return;
    unlockAudio();
    playGuess();
    sock.current?.emit('duel:submit_guess', { lat: guess.lat, lng: guess.lng });
    setLocked(true);
  }, [guess, locked, phase]);

  const pickFace = useCallback((i: number) => {
    if (locked || phase !== 'playing') return;
    unlockAudio();
    playGuess();
    sock.current?.emit('duel:submit_guess', { choice: i });
    setChoice(i);
    setLocked(true);
  }, [locked, phase]);

  useEffect(() => {
    if (phase !== 'playing' || !round) return;
    const t = window.setInterval(() => {
      const rem = Math.max(0, deadlineRef.current - Date.now());
      setMsLeft(rem);
      const sec = Math.ceil(rem / 1000);
      if (sec > 0 && sec <= 10 && sec < round.duration && sec < lastTickSecRef.current) {
        lastTickSecRef.current = sec;
        playTick(sec <= 5);
      }
      if (rem === 0 && !timeUpFiredRef.current) {
        timeUpFiredRef.current = true;
        playTimeUp();
        // A pin that is already on the map counts, even if the button was not pressed.
        const g = guessRef.current;
        if (g && !lockedRef.current) sock.current?.emit('duel:submit_guess', { lat: g.lat, lng: g.lng });
        setLocked(true);
        window.clearInterval(t);
      }
    }, 100);
    return () => window.clearInterval(t);
  }, [phase, round]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (round?.who && /^[1-4]$/.test(e.key)) pickFace(Number(e.key) - 1);
      if (e.key === 'Enter' && phase === 'playing') lock();
      if (e.key === 'Enter' && phase === 'result' && !rr?.matchEnded) sock.current?.emit('duel:next_round');
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [phase, lock, rr, round, pickFace]);

  const self = players.find((p) => p.id === me.current);
  const foe = players.find((p) => p.id !== me.current);

  const answerPin = useMemo(() => {
    if (round?.who) return { lat: round.who.birthplace.lat, lng: round.who.birthplace.lng };
    if (!rr) return null;
    const g = rr.results.find((r) => r.playerId === me.current);
    const sound = rr.voice ?? rr.tune ?? rr.clip;
    if (sound) return g?.correct ? null : g?.spot ?? sound.spot;
    return answerSpot(rr.answer!, g && g.guessLat != null && g.guessLng != null ? { lat: g.guessLat, lng: g.guessLng } : null);
  }, [rr, round]);

  const noFaceMode = themeOf(cat) === 'origin' || isSpecial(cat);

  if (phase === 'lobby' || phase === 'connecting' || phase === 'searching') {
    const mm = String(Math.floor(searchSec / 60)).padStart(2, '0');
    const ss = String(searchSec % 60).padStart(2, '0');
    const waiting = phase !== 'lobby';
    const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2000); };
    const quit = () => { sock.current?.emit('duel:cancel_queue'); leave(); go('/'); };
    return (
      <div className="shell">
        <Topbar active="duel" />
        <main className="page lobby fade-in">
          <h1 className="display">{make && !waiting ? s.inviteTitle : s.duelPageTitle}</h1>
          <div className="panel">
            {error ? (
              <>
                <div className="danger" role="alert">{error}</div>
                {!urlRoom && <button className="btn big block" onClick={() => { setError(''); if (make) createSilentRoom(); else quick(); }}>{s.retry}</button>}
                <button className="btn ghost block" onClick={() => go('/new')}>{s.changeGame}</button>
              </>
            ) : waiting ? (
              <div className="center" style={{ display: 'grid', gap: 14, padding: '14px 0' }}>
                <div className="radar">
                  <div className="core"><Icon name="pin" size={22} /></div>
                </div>
                {joiningLinkCode ? (
                  <><b style={{ fontSize: 21 }}>{s.joiningRoom(joiningLinkCode)}</b>{hostAway && <span className="muted">{s.hostAway}</span>}</>
                ) : (
                  <>
                    <div className="search-time">{mm}:{ss}</div>
                    <b style={{ fontSize: 21 }}>{phase === 'connecting' ? s.connecting : s.searching}</b>
                    <div className="search-tags">
                      <span className="search-tag">{playName(cat, lang)}</span>
                      {face && !noFaceMode && <span className="search-tag">{s.faceMode}</span>}
                    </div>
                    <span className="muted" style={{ fontSize: 14 }}>{s.searchWaitHint}</span>
                  </>
                )}
                <button className="btn ghost small" style={{ justifySelf: 'center' }} onClick={quit}>{s.cancelSearch}</button>
              </div>
            ) : make ? (
              <>
                {notice && <div className="danger" role="status">{notice}</div>}
                <div className="invite-code" aria-label={s.roomCodeLabel}>{room || '······'}</div>
                <button className="btn big block" disabled={!room} onClick={async () => { await copy(appUrl(`/duel?room=${room}`)); flash(s.copiedInviteLink); }}>
                  <Icon name="copy" size={18} /> {room ? s.partyCopyLink : s.creatingRoom}
                </button>
                <p className="muted center" style={{ margin: 0 }}>{s.inviteHint}</p>
                <div className="game-line"><span>{playName(cat, lang)}{face && !noFaceMode && ` · ${s.faceMode}`}</span><button className="link-sub" onClick={() => { leave(); go('/new?with=friend'); }}>{s.changeGame}</button></div>
              </>
            ) : <div className="spinner" />}
          </div>
        </main>
        {toast && <div className="toast">{toast}</div>}
      </div>
    );
  }

  if (phase === 'over' && over) {
    const won = over.winnerId === me.current;
    const draw = over.winnerId == null;
    const e = over.elo[me.current];
    return (
      <div className="shell">
        <Topbar active="duel" />
        <main className="page fade-in">
          <div className="sum-card">
            <small>{notice || s.matchOver}</small>
            <div className="big-score display" style={{ color: draw ? 'var(--white)' : won ? 'var(--green)' : 'var(--red)' }}>
              {draw ? s.draw : won ? s.victory : s.defeat}
            </div>
            {e && <div className="of">ELO {e.newElo} ({e.delta >= 0 ? '+' : ''}{e.delta})</div>}
            <div className="rounds" style={{ textAlign: 'left' }}>
              {over.players.map((p) => (
                <div className="rr" key={p.id} style={{ gridTemplateColumns: '1fr auto' }}>
                  <div><b>{p.nickname}{p.id === over.winnerId ? ` · ${s.winnerTag}` : ''}</b><span>{round?.who ? s.duelWins(p.roundsWon ?? 0) : s.duelStats(p.roundsWon ?? 0, km(p.totalDistanceKm ?? 0, lang))}</span></div>
                  <div className="sc">{pts(p.hp, lang)}<small>HP</small></div>
                </div>
              ))}
            </div>
            {rematch === 'wanted' && <p className="save-note" role="status">{s.rematchWanted}</p>}
            <div className="sum-actions">
              {over.canRematch && rematch !== 'gone' ? (
                <button
                  className="btn"
                  disabled={rematch === 'sent'}
                  onClick={() => { sock.current?.emit('duel:rematch'); setRematch('sent'); }}
                >
                  {rematch === 'sent' ? s.rematchWaiting : s.rematch}
                </button>
              ) : (
                <button className="btn" onClick={() => { leave(); quick(); }}>{s.searchMatchBtn}</button>
              )}
              <button className="btn ghost" onClick={() => { leave(); go('/'); }}>{s.homeBtn}</button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (!round) return null;
  const resolved = phase === 'result' && rr;
  const mine = rr?.results.find((r) => r.playerId === me.current);
  const theirs = rr?.results.find((r) => r.playerId !== me.current);
  const iWon = (mine?.score ?? 0) > (theirs?.score ?? 0);
  const tie = (mine?.score ?? 0) === (theirs?.score ?? 0);
  const pin = (r?: RRes): LL | null => (r && r.guessLat != null && r.guessLng != null ? { lat: r.guessLat, lng: r.guessLng } : null);
  const factText = rr?.answer ? factOf(rr.answer, lang) : '';

  const outcome = (r?: RRes) => (!r || r.timedOut ? s.timeExpired : round.who ? (r.correct ? s.correct : s.wrong) : r.correct ? s.langHit : km(r.distanceKm, lang));
  return (
    <div className="stage duel-stage" onPointerDown={unlockAudio}>
      <WorldMap
        guess={resolved ? pin(mine) : guess}
        opponent={resolved ? pin(theirs) : null}
        answer={answerPin}
        hard={hard}
        view={round.prompt?.view ?? 'world'}
        interactive={phase === 'playing' && !locked && !round.who}
        onPick={setGuess}
        roundKey={`duel-${round.number}`}
      />

      <div className="duelbar">
        <div className="side l">
          <b><span>{self?.nickname ?? s.youShort}</span><span>{pts(self?.hp ?? MAX_HP, lang)}</span></b>
          <div className="hp"><i style={{ width: `${((self?.hp ?? MAX_HP) / MAX_HP) * 100}%` }} /></div>
        </div>
        <div className="mid">
          <div className={`t${left <= 5 && phase === 'playing' ? ' urgent pulse-num' : left <= 10 && phase === 'playing' ? ' warn' : ''}`}>{phase === 'playing' ? left : '—'}</div>
          <small>{s.roundWord} {round.number} · ×{round.multiplier}</small>
          {phase === 'playing' && (
            <div className={`duel-timer-bar${left <= 5 ? ' urgent' : left <= 10 ? ' warn' : ''}`}>
              <i style={{ width: `${Math.max(0, Math.min(100, (msLeft / Math.max(1, round.duration * 1000)) * 100))}%` }} />
            </div>
          )}
        </div>
        <div className="side r">
          <b><span className="foe-name">{foe?.nickname ?? s.foeShort}{ghost && <em className="ghost-tag">{ghost === 'replay' ? s.ghostReplay : s.ghostBot}</em>}</span><span>{pts(foe?.hp ?? MAX_HP, lang)}</span></b>
          <div className="hp"><i style={{ width: `${((foe?.hp ?? MAX_HP) / MAX_HP) * 100}%` }} /></div>
        </div>
      </div>

      {round.prompt && <PromptCard prompt={round.prompt} answer={resolved && rr ? rr.answer : null} />}
      {round.voiceUrl && <VoiceCard key={round.number} url={round.voiceUrl} language={rr?.voice?.language} tune={rr?.tune} question={cat === 'tune' ? s.tuneQuestion : undefined} />}
      {round.clip && <ClipCard key={round.clip.yt} clip={round.clip} title={rr?.clip?.title[lang]} onFail={() => sock.current?.emit('duel:swap_video', { roundIndex: round.number - 1 })} />}
      {round.who && <WhoCard who={round.who} />}

      <div className="hud">
        <button className="exitbtn" onClick={() => { leave(); go('/'); }} aria-label={s.exitAria}><Icon name="close" /></button>
      </div>

      <div className="maptools">
        <button
          className={`tool${muted ? '' : ' on'}`}
          onClick={() => {
            const nextVal = !muted;
            setMutedState(nextVal);
            setMuted(nextVal);
            if (!nextVal) unlockAudio();
          }}
        >
          {muted ? s.soundOff : s.soundOn}
        </button>
      </div>

      <div className="dock">
        {notice ? <div className="hintline danger" role="status">{notice}</div>
          : swapped && round?.number === 1 && !rr && <div className="hintline" role="status">{s.duelSwapped(swapped)}</div>}
        {phase === 'playing' && (
          <>
            {foeLocked && <div className="hintline">{s.foeLocked}</div>}
            {!guess && !foeLocked && !round.who && <div className="hintline">{round.clip ? s.viralPin : round.voiceUrl ? (cat === 'tune' ? s.tunePin : s.langPin) : round.prompt?.ask === 'origin' ? s.pinHintRoots : s.duelPinHint}</div>}
            {round.who && locked && <div className="hintline">{s.waitingFoe}</div>}
            {!round.who && <button className="btn big" disabled={!guess || locked} onClick={lock}>{locked ? s.waitingFoe : s.guessBtn}</button>}
          </>
        )}
        {round.who && <FaceGrid who={round.who} answer={rr?.who} choice={rr ? mine?.choice ?? null : choice} disabled={locked || phase !== 'playing'} onPick={pickFace} />}
        {resolved && rr && (
          <div className="result">
            <div className="rt">
              <div className="dist display" style={{ color: tie ? undefined : iWon ? 'var(--green)' : 'var(--red)' }}>
                <small>{tie ? s.draw : iWon ? s.dealtDmg : s.tookDmg}</small>
                {tie ? '0' : `-${pts(rr.damageDealt, lang)} HP`}
              </div>
              <div className="pts display"><small>{s.multiplierLabel}</small>×{rr.multiplier}</div>
            </div>
            <div className="where" style={{ marginTop: 14 }}>
              {s.youShort} <span>{outcome(mine)}</span> · {theirs?.nickname ?? s.foeShort} <span>{outcome(theirs)}</span>
            </div>
            {rr.voice && <VoiceAnswer language={rr.voice.language} countries={rr.voice.countries} />}
            {rr.tune && <TuneAnswer tune={rr.tune} countries={rr.tune.countries} />}
            {rr.clip && <ClipAnswer clip={rr.clip} countries={rr.clip.countries} />}
            {rr.answer?.origins && <div className="where">{s.rootsLabel}: <span>{answerText(rr.answer, lang)}</span></div>}
            {factText && !round.who && <p className="fact">{factText}</p>}
            {!rr.matchEnded
              ? <button className="btn block" onClick={() => sock.current?.emit('duel:next_round')}>{s.readyNextRound}</button>
              : <div className="muted center">{s.preparingResult}</div>}
            {rr.answer && <SourceCredit answer={rr.answer} />}
            {rr.voice && <VoiceCredit />}
          </div>
        )}
      </div>
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
