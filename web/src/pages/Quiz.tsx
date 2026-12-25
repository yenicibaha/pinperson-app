import { useCallback, useEffect, useRef, useState } from 'react';
import { WorldMap } from '../components/WorldMap';
import type { LL } from '../components/WorldMap';
import { ClipAnswer, ClipCard } from '../components/ClipCard';
import { TuneAnswer, VoiceAnswer, VoiceCard, VoiceCredit } from '../components/VoiceCard';
import { Topbar } from '../components/Topbar';
import { Icon, PromptCard, SourceCredit } from '../components/ui';
import { api, portrait } from '../lib/api';
import type { Category, QuizMode, QuizResult, QuizRound, QuizStart } from '../lib/api';
import { answerSpot, answerText, categoryName, factOf } from '../lib/category';
import { appUrl, cityName, copy, countryName, flag, km, pts } from '../lib/format';
import { unlockVoice } from '../lib/voice';
import { useT } from '../lib/i18n';
import { hasRewardedAds, portalGameplayStart, portalGameplayStop, portalHappytime, showMidgameAd } from '../lib/portal';
import { AD_GATE_EVERY, bestOf, bumpGamesSinceAd, ensureIdentity, gamesSinceAd, getHardMap, getNickname, isMuted, resetGamesSinceAd, saveBest, setHardMap, setMuted } from '../lib/prefs';
import { go } from '../lib/router';
import { playFinish, playResult, playTick, playTimeUp, unlockAudio } from '../lib/sound';

const noop = () => {};

/** Survival (pin the birthplace), Reverse Play (which face?) and Which Language?. The server keeps the score. */
export function Quiz({ mode, category }: { mode: QuizMode; category: Category }) {
  const { lang, s } = useT();
  const ranked = category === 'all';
  /** The games you play by ear: a voice or, in `tune`, a melody. */
  const voice = mode === 'lang' || mode === 'lang_survival' || mode === 'tune' || mode === 'viral';
  const onMap = mode !== 'who';
  const [game, setGame] = useState<QuizStart | null>(null);
  const [round, setRound] = useState<QuizRound | null>(null);
  const [res, setRes] = useState<QuizResult | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [pin, setPin] = useState<LL | null>(null);
  const [hard, setHard] = useState(getHardMap());
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(3);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [record, setRecord] = useState(false);
  const [err, setErr] = useState('');
  const [msLeft, setMsLeft] = useState(0);
  const [muted, setMutedState] = useState(isMuted());
  const [toast, setToast] = useState('');
  const deadline = useRef(0);
  const gen = useRef(0);

  const open = useCallback((r: QuizRound) => {
    deadline.current = Date.now() + r.durationSec * 1000;
    setMsLeft(r.durationSec * 1000);
    setRound(r);
    setRes(null);
    setPicked(null);
    setPin(null);
    setErr('');
    portalGameplayStart();
  }, []);

  const start = useCallback(async () => {
    const mine = ++gen.current;
    setErr('');
    setOver(false);
    setRound(null);
    if (hasRewardedAds() && gamesSinceAd() >= AD_GATE_EVERY) {
      await showMidgameAd();
      resetGamesSinceAd();
    }
    try {
      const id = await ensureIdentity();
      const raw = getNickname();
      const g = await api.quizStart(mode, category, id, raw === 'Oyuncu' || raw === 'Player' ? s.defaultNick : raw);
      if (mine !== gen.current) return;
      setGame(g);
      setNoSwap(false);
      setScore(0);
      setLives(g.lives ?? 0);
      setRecord(false);
      open(g.round);
    } catch (e) {
      if (mine === gen.current) setErr((e as Error).message);
    }
    // The nickname default follows the language, which must not restart a game.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, category, open]);

  useEffect(() => {
    void start();
    return () => { gen.current += 1; portalGameplayStop(); };
  }, [start]);

  const answer = useCallback(async (choice: number | LL | null) => {
    if (!game || !round || busy || res) return;
    unlockAudio();
    setBusy(true);
    if (typeof choice === 'number') setPicked(choice);
    setErr('');
    if (choice === null) playTimeUp();
    try {
      const r = await api.quizAnswer(game.sessionId, round.roundIndex, onMap ? { guess: choice as LL | null } : { choice: choice as number | null });
      setRes(r);
      setScore(r.score);
      if (r.lives != null) setLives(r.lives);
      if (!r.timedOut) playResult(r.correct ? 5000 : voice && r.lives == null ? r.gained : 0);
      if (r.over) {
        if (ranked) setRecord(saveBest(mode, r.score));
        bumpGamesSinceAd();
      }
      portalGameplayStop();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [game, round, busy, res, mode, ranked, onMap]);

  const next = useCallback(async () => {
    if (!game || !res || busy) return;
    if (res.over) {
      setOver(true);
      playFinish(res.score > 0);
      if (record) portalHappytime();
      return;
    }
    setBusy(true);
    try {
      open(await api.quizNext(game.sessionId));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [game, res, busy, record, open]);

  /** The video does not open: the server gives another one for the same round, a few times per game. */
  const [noSwap, setNoSwap] = useState(false);
  const swap = useCallback(async () => {
    if (!game || res || busy || noSwap) return;
    setBusy(true);
    try {
      open(await api.quizSwap(game.sessionId));
    } catch {
      setNoSwap(true);
    } finally {
      setBusy(false);
    }
  }, [game, res, busy, noSwap, open]);

  const answerRef = useRef(answer);
  answerRef.current = answer;
  const pinRef = useRef(pin);
  pinRef.current = pin;
  useEffect(() => {
    if (!round || res) return;
    let lastSec = 6;
    const id = window.setInterval(() => {
      const rem = Math.max(0, deadline.current - Date.now());
      setMsLeft(rem);
      const sec = Math.ceil(rem / 1000);
      if (sec > 0 && sec < lastSec) { lastSec = sec; playTick(true); }
      if (rem === 0) {
        window.clearInterval(id);
        // A pin that was not confirmed in time still counts.
        void answerRef.current(pinRef.current);
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [round, res]);

  useEffect(() => {
    if (over) return;
    const h = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (!onMap && /^[1-4]$/.test(e.key)) void answer(Number(e.key) - 1);
      else if ((e.key === ' ' || e.key === 'Enter') && (res || onMap)) {
        e.preventDefault();
        if (res) void next();
        else if (pin) void answer(pin);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [over, answer, next, res, onMap, pin]);

  const title = { survival: s.survivalTitle, who: s.whoTitle, lang: s.langTitle, lang_survival: s.langLivesTitle, tune: s.tuneTitle, viral: s.viralTitle }[mode];
  const lifeGame = game?.lives != null;
  const restart = () => { if (voice) unlockVoice(); void start(); };
  const link = `/quiz/${mode}${ranked ? '' : `?cat=${encodeURIComponent(category)}`}`;
  const share = async () => {
    const text = `${{ survival: s.shareSurvival(score), who: s.shareWho(pts(score, lang)), lang: s.shareLang(pts(score, lang)), lang_survival: s.shareLangLives(score), tune: s.shareTune(pts(score, lang)), viral: s.shareViral(pts(score, lang)) }[mode]}\n${appUrl(link)}`;
    if (navigator.share) {
      try { await navigator.share({ text }); return; } catch { /* cancelled: fall back to copying */ }
    }
    await copy(text);
    setToast(s.copiedScoreText);
    setTimeout(() => setToast(''), 2200);
  };

  if (over && res && game) {
    return (
      <div className="shell">
        <Topbar />
        <main className="page fade-in">
          <div className="sum-card">
            <small>{title}{ranked ? '' : ` · ${categoryName(category, lang)}`} · {res.lives !== 0 && lifeGame ? (voice ? s.langDeckDone : s.deckDone) : s.gameOver}</small>
            <div className="big-score display">{pts(score, lang)}</div>
            <div className="of">
              {lifeGame ? (voice ? s.langKnown : s.peopleCount) : s.correctCount(res.correctCount, game.totalRounds ?? 10)}
            </div>
            <div className="of">{!ranked ? s.unranked : record ? `🏆 ${s.newRecord}` : `${s.record}: ${pts(bestOf(mode), lang)}`}</div>
            <div className="sum-actions">
              <button className="btn" onClick={restart}>{s.playAgain}</button>
              <button className="btn green" onClick={() => void share()}><Icon name="share" size={17} /> {s.shareResult}</button>
              <button className="btn ghost" onClick={() => go(`/leaderboard?tab=${mode}`)}>{s.navLeaderboard}</button>
              <button className="btn ghost" onClick={() => go('/')}>{s.homeBtn}</button>
            </div>
          </div>
        </main>
        {toast && <div className="toast">{toast}</div>}
      </div>
    );
  }

  if (!round || !game) {
    return (
      <div className="shell">
        <Topbar />
        <main className="page center">
          {err ? <><p className="danger">{err}</p><button className="btn" onClick={restart}>{s.retry}</button></> : <div className="spinner" />}
        </main>
      </div>
    );
  }

  const left = Math.ceil(msLeft / 1000);
  const cls = (i: number) =>
    !res ? (picked === i ? ' picked' : '') : i === res.correctChoice ? ' right' : picked === i ? ' wrong' : ' dim';
  const fact = res?.answer ? factOf(res.answer, lang) : '';

  const pills = (
    <>
      <div className="pill"><small>{title}</small><b>{round.roundIndex + 1}{game.totalRounds ? <span style={{ opacity: 0.5 }}>/{game.totalRounds}</span> : null}</b></div>
      {game.lives != null && (
        <div className="pill" aria-label={s.livesLeft(lives)}>
          <small>{s.livesLeft(lives)}</small>
          <b className="hearts" aria-hidden>{'♥'.repeat(lives)}<span>{'♥'.repeat(Math.max(0, 3 - lives))}</span></b>
        </div>
      )}
      <div className={`pill timer-pill${!res && left <= 5 ? ' urgent' : ''}`}>
        <small>{s.timeLabel}</small>
        <b>{res ? '—' : left}</b>
        <div className="timer-bar"><i style={{ width: `${res ? 0 : (msLeft / (round.durationSec * 1000)) * 100}%` }} /></div>
      </div>
      <div className="pill"><small>{s.scoreLabel}</small><b className="y">{pts(score, lang)}</b></div>
      {!voice && <button className="tool" onClick={() => { setMuted(!muted); setMutedState(!muted); }}>{muted ? s.soundOff : s.soundOn}</button>}
      <button className="exitbtn" onClick={() => go('/')} aria-label={s.exitAria}><Icon name="close" /></button>
    </>
  );
  const head = <div className="quiz-head">{pills}</div>;

  const after = (
    <div className="quiz-after" aria-live="polite">
      {err && <span className="danger">{err} {!res && <button className="btn ghost small" onClick={() => void answer(picked)}>{s.retry}</button>}</span>}
      {res && (
        <>
          <b className={res.correct ? 'ok' : 'danger'}>
            {res.correct ? s.correct : res.timedOut ? s.timeExpired : s.wrong}{res.gained > 1 ? ` +${pts(res.gained, lang)}` : ''}
          </b>
          {res.answer && <span>{res.answer.name} · {cityName(res.answer.birthplace.city, lang)}, {countryName(res.answer.birthplace.countryCode, lang)} · {res.answer.birthYear}</span>}
          {fact && <p className="muted">{fact}</p>}
          <button className="btn" disabled={busy} onClick={() => void next()}>
            {res.over ? s.seeResults : s.nextRound} <span className="kbd">SPACE</span>
          </button>
          {res.answer && <SourceCredit answer={res.answer} />}
        </>
      )}
    </div>
  );

  if (onMap) {
    const spot = !res ? null : voice ? (res.correct ? null : res.spot ?? null) : answerSpot(res.answer!, pin);
    return (
      <div className={`stage voice-stage${voice ? '' : ' face-stage'}`} onPointerDown={unlockAudio}>
        <WorldMap
          guess={pin}
          answer={spot}
          view={round.prompt?.view ?? 'world'}
          hard={hard}
          interactive={!res && !busy}
          onPick={setPin}
          roundKey={round.roundIndex}
        />
        {round.clip
          ? <ClipCard key={round.clip.yt} clip={round.clip} title={res?.clip?.title[lang]} onFail={() => void swap()} onSwap={res || noSwap ? undefined : () => void swap()} />
          : voice
          ? <VoiceCard key={round.roundIndex} url={round.voiceUrl!} language={res?.language} tune={res?.tune} question={mode === 'tune' ? s.tuneQuestion : undefined} />
          : <PromptCard prompt={round.prompt!} answer={res?.answer ?? null} />}
        <div className="hud">{pills}</div>
        <div className="maptools">
          <button className={`tool${hard ? ' on' : ''}`} onClick={() => { setHard(!hard); setHardMap(!hard); }}>{hard ? s.hardMapOn : s.hardMapOff}</button>
        </div>
        <div className="dock">
          {!res && (
            <>
              {err ? <div className="hintline danger">{err}</div> : !pin && <div className="hintline">{mode === 'viral' ? (noSwap ? s.viralNoSwap : s.viralPin) : mode === 'tune' ? s.tunePin : voice ? s.langPin : round.ask === 'origin' ? s.pinHintRoots : s.survivalPin(round.hitKm ?? 500)}</div>}
              <button className="btn big" disabled={busy || (!pin && msLeft > 0)} onClick={() => void answer(pin)}>
                {busy ? s.checking : err ? s.retry : <>{s.guessBtn} <span className="kbd">SPACE</span></>}
              </button>
            </>
          )}
          {res && (
            <div className="result" aria-live="polite">
              <div className="rt">
                <div className="dist display"><small>{s.distanceLabel}</small>{res.timedOut ? s.timeExpired : voice && res.correct ? s.langHit : km(res.distanceKm ?? 0, lang)}</div>
                {voice || res.correct
                  ? <div className="pts display"><small>{s.scoreLabel}</small>+{pts(res.gained, lang)}</div>
                  : <div className="pts display danger"><small>{s.livesLeft(lives)}</small>{s.lifeLost}</div>}
              </div>
              {res.clip ? <ClipAnswer clip={res.clip} countries={res.countries ?? []} /> : res.tune ? <TuneAnswer tune={res.tune} countries={res.countries ?? []} /> : voice && <VoiceAnswer language={res.language!} countries={res.countries ?? []} />}
              {res.answer && <div className="where" style={{ marginTop: 14 }}>{res.answer.name}: <span>{answerText(res.answer, lang)}</span></div>}
              {fact && <p className="fact">{fact}</p>}
              {err && <p className="danger">{err}</p>}
              <button className="btn block" disabled={busy} onClick={() => void next()}>
                {res.over ? s.seeResults : s.nextRound} <span className="kbd">SPACE</span>
              </button>
              {res.tune || res.clip ? null : voice ? <VoiceCredit /> : <SourceCredit answer={res.answer!} />}
            </div>
          )}
        </div>
      </div>
    );
  }

  const bp = round.birthplace!;
  return (
    <div className="quiz" onPointerDown={unlockAudio}>
      {head}
      <main className="quiz-body faces-mode">
        <div className="who-map">
          <WorldMap guess={null} answer={bp} hard={getHardMap()} interactive={false} onPick={noop} roundKey={round.roundIndex} fit="tight" />
        </div>
        <div className="quiz-side">
          <h1 className="display">{cityName(bp.city, lang)}, {countryName(bp.countryCode, lang)}</h1>
          <p className="muted">{s.whichFace} {s.bornIn(round.birthYear!)}{round.nation && <><br /><b className="nation">{flag(round.nation)} {s.sameNation(countryName(round.nation, lang))}</b></>}</p>
          <div className="faces">
            {round.faces!.map((f, i) => (
              <button key={f ?? i} className={`face${cls(i)}`} disabled={busy || !!res} onClick={() => void answer(i)} aria-label={res?.names?.[i] ?? `${i + 1}`}>
                <img src={portrait(f)} alt="" draggable={false} />
                <span>{res?.names?.[i] ?? i + 1}{res?.births && <small>{flag(res.births[i])} {countryName(res.births[i], lang)}</small>}</span>
              </button>
            ))}
          </div>
          {after}
        </div>
      </main>
    </div>
  );
}
