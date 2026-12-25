import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WorldMap } from '../components/WorldMap';
import type { LL } from '../components/WorldMap';
import { Icon, PromptCard, SourceCredit } from '../components/ui';
import { Topbar } from '../components/Topbar';
import { api, portrait } from '../lib/api';
import type { Category, GuessResult, Session } from '../lib/api';
import { answerSpot, answerText, birthCountry, categoryName, factOf } from '../lib/category';
import { copy, distanceEmoji, km, pts, worldKm } from '../lib/format';
import { useT } from '../lib/i18n';
import { go } from '../lib/router';
import { AD_GATE_EVERY, bumpGamesSinceAd, DAILY_SETS_PER_DAY, discover, ensureIdentity, gamesSinceAd, getHardMap, getNickname, getTimerOn, isMuted, markDaily, nextDailySet, resetGamesSinceAd, resetIdentity, setHardMap, setMuted, setTimerOn, streak } from '../lib/prefs';
import { buildTextScoreCard, rankLabel, renderScoreCardBlob, tierColor } from '../lib/scoreCard';
import { playFinish, playGuess, playResult, playTick, playTimeUp, unlockAudio } from '../lib/sound';
import { hasRewardedAds, portalGameplayStart, portalGameplayStop, portalHappytime, showMidgameAd, showRewardedAd } from '../lib/portal';

const ROUND_SEC = 30;

interface Props { mode: string; code?: string; params: URLSearchParams }

export function Play({ mode, code, params }: Props) {
  const { s } = useT();
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let dead = false;
    const face = params.get('face') === '1';
    const rawSet = Number(params.get('set') ?? 0);
    const today = new Date().toISOString().slice(0, 10);
    const setNum = rawSet === 1 || rawSet === 2 ? rawSet : (nextDailySet(today) ?? 1);
    // Solo & Daily are the free, repeatable modes that count toward the ad gate.
    // Friend challenges (and Duel, a separate page) are always unlimited.
    const gated = mode !== 'challenge';

    void (async () => {
      // Interstitial gate at the START of a new free game only — never during a
      // round. Resolves instantly (false) off-portal, so standalone play is
      // never blocked and no ad is forced where none can serve.
      if (gated && hasRewardedAds() && gamesSinceAd() >= AD_GATE_EVERY) {
        await showMidgameAd();
        if (dead) return;
        resetGamesSinceAd();
      }
      try {
        const sess = await (
          mode === 'daily' ? api.daily(false, setNum)
          : mode === 'challenge' && code ? api.challenge(code)
          : api.startSolo((params.get('cat') as Category) || 'all', face, await ensureIdentity())
        );
        if (!dead) setSession(sess);
      } catch (e) {
        if (!dead) setError((e as Error).message);
      }
    })();
    return () => { dead = true; };
  }, [mode, code, params]);

  const noRoom = mode === 'challenge' && error !== s.netError;
  if (error) {
    return (
      <div className="shell">
        <Topbar />
        <div className="page center">
          <h1 className="display">{noRoom ? s.codeNotFound : s.gameOpenError}</h1>
          <p className="muted">{noRoom ? s.codeNotFoundHint : error}</p>
          <button className="btn" onClick={() => go('/')}>{s.homeBtn}</button>
        </div>
      </div>
    );
  }
  if (!session) {
    return (
      <div className="shell"><div className="setup"><div className="spinner" /></div></div>
    );
  }
  return <Game session={session} />;
}

function Game({ session }: { session: Session }) {
  const { lang, s } = useT();
  const total = session.rounds.length;
  const [i, setI] = useState(0);
  const [guess, setGuess] = useState<LL | null>(null);
  const [res, setRes] = useState<GuessResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<GuessResult[]>([]);
  const [fresh, setFresh] = useState(false);
  const [hard, setHard] = useState(getHardMap());
  const [muted, setMutedState] = useState(isMuted());
  // The daily puzzle is ranked, so everyone plays it with the clock on.
  const ranked = session.kind === 'daily';
  const [timerOn, setTimerOnState] = useState(ranked || getTimerOn());
  const [save, setSave] = useState<SaveState>('saving');
  const [msLeft, setMsLeft] = useState(ROUND_SEC * 1000);
  const [timeUp, setTimeUp] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const deadlineRef = useRef<number>(Date.now() + ROUND_SEC * 1000);
  const lastSoundSecRef = useRef<number>(ROUND_SEC + 1);
  const left = Math.max(0, Math.ceil(msLeft / 1000));
  const timerPct = Math.max(0, Math.min(100, (msLeft / (ROUND_SEC * 1000)) * 100));

  const score = history.reduce((a, r) => a + r.score, 0);
  const max = Math.round(total * 5000 * (session.faceOnly ? 1.25 : 1));
  const prompt = session.rounds[Math.min(i, total - 1)];

  const done = history.length === total && !res;

  const lock = useCallback(async (forceTimeout = false) => {
    if (busy || res || done) return;
    if (!forceTimeout && !guess) return;
    unlockAudio();
    if (!forceTimeout) playGuess();
    setBusy(true);
    setErr(null);
    setTimeUp(forceTimeout);
    try {
      const r = forceTimeout && !guess
        ? await api.guess(session, i, null, null, true)
        : await api.guess(session, i, guess!.lat, guess!.lng, false);
      setRes(r);
      setHistory((h) => [...h, r]);
      setFresh(!r.timedOut && !r.answer.origins && r.distanceKm <= 600 ? discover(r.answer.birthplace.countryCode) : false);
      if (!r.timedOut) {
        playResult(r.baseScore);
        if (r.bullseye) portalHappytime();
      }
      portalGameplayStop();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [guess, busy, res, done, session, i]);

  const next = useCallback(() => {
    if (!res) return;
    unlockAudio();
    if (i + 1 < total) {
      setI(i + 1);
      setGuess(null);
      setRes(null);
      setFresh(false);
      deadlineRef.current = Date.now() + ROUND_SEC * 1000;
      lastSoundSecRef.current = ROUND_SEC + 1;
      setMsLeft(ROUND_SEC * 1000);
      setTimeUp(false);
    } else {
      setRes(null);
    }
  }, [res, i, total]);

  const submit = useCallback(async () => {
    if (!session.playToken) return;
    setSave('saving');
    const raw = getNickname();
    const nick = raw === 'Oyuncu' || raw === 'Player' ? s.defaultNick : raw;
    try {
      const id = await ensureIdentity();
      const r = await api.submitDaily(id.playerId, id.playerToken, nick, session.playToken);
      setSave(r.counted ? 'counted' : 'repeat');
    } catch {
      resetIdentity(); // an outdated token is the only failure a retry could not fix
      setSave('failed');
    }
  }, [session, s]);

  // Her yeni turda gerçek zamanlı (wall-clock) geri sayımı sıfırla
  useEffect(() => {
    deadlineRef.current = Date.now() + ROUND_SEC * 1000;
    lastSoundSecRef.current = ROUND_SEC + 1;
    setMsLeft(ROUND_SEC * 1000);
    setTimeUp(false);
    portalGameplayStart();
    return () => { portalGameplayStop(); };
  }, [i, session.kind]);

  // 100ms çözünürlüklü sapmasız geri sayım sayacı
  useEffect(() => {
    if (!timerOn || res || history.length === total || timeUp) return;
    const id = window.setInterval(() => {
      const rem = Math.max(0, deadlineRef.current - Date.now());
      setMsLeft(rem);
      const sec = Math.ceil(rem / 1000);
      if (sec > 0 && sec <= 10 && sec < lastSoundSecRef.current) {
        lastSoundSecRef.current = sec;
        playTick(sec <= 5);
      }
      if (rem === 0) {
        window.clearInterval(id);
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [timerOn, res, history.length, total, timeUp, i]);

  // Süre dolduğunda: pin olmasa bile otomatik kilitleyip turu sonlandır
  useEffect(() => {
    if (!timerOn || res || history.length === total || msLeft > 0 || timeUp) return;
    setTimeUp(true);
    playTimeUp();
    if (!busy) {
      void lock(!guess);
    }
  }, [msLeft, timerOn, res, history.length, total, timeUp, guess, busy, lock]);

  useEffect(() => {
    if (!done) return;
    playFinish(score >= max * 0.45);
    // Count completed free games toward the interstitial gate (shown at the
    // next game's start). Friend challenges stay unlimited.
    if (session.kind === 'solo' || session.kind === 'daily') bumpGamesSinceAd();
    if (session.kind === 'daily' && session.dateKey) {
      markDaily(session.dateKey, session.dailySet ?? 1);
      void submit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history.length, res]);

  useEffect(() => {
    if (done) return; // on the summary, keys must reach its buttons
    const h = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      if (res) next(); else lock();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [res, next, lock, done]);

  const title = useMemo(() => {
    if (session.kind === 'daily') {
      const setLabel = session.dailySet ? ` · Set ${session.dailySet}/${session.setsPerDay ?? DAILY_SETS_PER_DAY}` : '';
      return `${s.dailyPrefix} #${session.puzzleNumber}${setLabel}`;
    }
    if (session.kind === 'challenge') return `${s.challengePrefix} ${session.code}`;
    return categoryName(session.category, lang);
  }, [session, s, lang]);

  const answerPin = useMemo(
    () => (res ? answerSpot(res.answer, res.guessLat != null && res.guessLng != null ? { lat: res.guessLat, lng: res.guessLng } : null) : null),
    [res],
  );

  if (done) {
    return <Summary save={ranked ? save : null} onRetrySave={() => void submit()} session={session} history={history} score={score} max={max} title={title} />;
  }

  const answer = res?.answer ?? null;
  const pct = res ? Math.round((res.baseScore / 5000) * 100) : 0;
  const factText = res ? factOf(res.answer, lang) : '';

  return (
    <div className="stage" onPointerDown={unlockAudio}>
      <WorldMap
        guess={
          res
            ? res.guessLat != null && res.guessLng != null
              ? { lat: res.guessLat, lng: res.guessLng }
              : null
            : guess
        }
        answer={answerPin}
        hard={hard}
        view={prompt.view ?? 'world'}
        interactive={!res && !busy}
        onPick={setGuess}
        roundKey={`${session.kind}-${i}`}
      />

      <PromptCard prompt={prompt} answer={answer} />

      <div className="hud">
        {timerOn && (
          <div className={`pill timer-pill${left <= 5 && !res ? ' urgent' : left <= 10 && !res ? ' warn' : ''}`}>
            <small>{s.timeLabel}</small>
            <b>{res ? '—' : left}</b>
            <div className="timer-bar"><i style={{ width: `${res ? 0 : timerPct}%` }} /></div>
          </div>
        )}
        <div className="pill">
          <small>{title}</small>
          <b>{Math.min(i + 1, total)}<span style={{ opacity: .5 }}>/{total}</span></b>
          <div className="rdots" aria-hidden>
            {Array.from({ length: total }).map((_, idx) => {
              const r = history[idx];
              const cls = r ? (worldKm(r) <= 150 ? 'great' : worldKm(r) <= 900 ? 'good' : 'far') : idx === i ? 'now' : '';
              return <span key={idx} className={`rdot ${cls}`} />;
            })}
          </div>
        </div>
        <div className="pill"><small>{s.scoreLabel}</small><b className="y">{pts(score, lang)}</b></div>
        <button className="exitbtn" onClick={() => go('/')} aria-label={s.exitAria}><Icon name="close" /></button>
      </div>

      <div className="maptools">
        <button className={`tool${hard ? ' on' : ''}`} onClick={() => { setHard(!hard); setHardMap(!hard); }}>
          {hard ? s.hardMapOn : s.hardMapOff}
        </button>
        {!ranked && <button
          className={`tool${timerOn ? ' on' : ''}`}
          onClick={() => {
            const nextVal = !timerOn;
            setTimerOnState(nextVal);
            setTimerOn(nextVal);
            if (nextVal) {
              deadlineRef.current = Date.now() + ROUND_SEC * 1000;
              lastSoundSecRef.current = ROUND_SEC + 1;
              setMsLeft(ROUND_SEC * 1000);
              setTimeUp(false);
            }
          }}
        >
          {timerOn ? s.timerOn : s.timerOff}
        </button>}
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
        {!res && (
          <>
            {timeUp && !guess && <div className="hintline danger pulse-warn">{s.timeUpHint}</div>}
            {!guess && !timeUp && <div className="hintline">{prompt.ask === 'origin' ? s.pinHintRoots : s.pinHint}</div>}
            {err && <div className="hintline danger">{err}</div>}
            <button className="btn big" disabled={(!guess && !timeUp) || busy} onClick={() => void lock(!guess)}>
              {busy ? s.checking : timeUp ? s.retry : <>{s.guessBtn} <span className="kbd">SPACE</span></>}
            </button>
          </>
        )}
        {res && (
          <div className="result">
            {fresh && <span className="new">{s.newCountry} · {birthCountry(res.answer, lang)}</span>}
            <div className="rt">
              <div className="dist display"><small>{s.distanceLabel}</small>{res.timedOut ? s.timeExpired : res.bullseye ? s.bullseye : km(res.distanceKm, lang)}</div>
              <div className="pts display"><small>{s.scoreLabel}</small>+{pts(res.score, lang)}</div>
            </div>
            <div className="bar"><i style={{ width: `${pct}%` }} /></div>
            <div className="where">{res.answer.origins ? s.rootsLabel : s.birthplaceLabel}: <span>{answerText(res.answer, lang)}</span></div>
            {factText && <p className="fact">{factText}</p>}
            <button className="btn block" onClick={next}>
              {i + 1 < total ? <>{s.nextRound} <span className="kbd">SPACE</span></> : s.seeResults}
            </button>
            <SourceCredit answer={res.answer} />
          </div>
        )}
      </div>
    </div>
  );
}

type SaveState = 'saving' | 'counted' | 'repeat' | 'failed';

function Summary({ save, onRetrySave, session, history, score, max, title }: { save: SaveState | null; onRetrySave: () => void; session: Session; history: GuessResult[]; score: number; max: number; title: string }) {
  const { lang, s } = useT();
  const [toast, setToast] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [savingImg, setSavingImg] = useState(false);
  const [showNames, setShowNames] = useState(true);
  const [adBusy, setAdBusy] = useState(false);

  const avg = history.reduce((a, r) => a + r.distanceKm, 0) / Math.max(1, history.length);
  const best = Math.min(...history.map((r) => r.distanceKm));
  const pct = Math.round((score / Math.max(1, max)) * 100);
  const st = streak();
  const rawNick = getNickname();
  const nickname = rawNick === 'Oyuncu' || rawNick === 'Player' ? s.defaultNick : rawNick;
  const beat = session.creatorScore != null && score > session.creatorScore;

  const flash = (msg: string) => { setToast(msg); setTimeout(() => setToast(''), 2400); };

  const cardPayload = (c?: string | null) => ({
    title,
    dateKey: session.dateKey,
    history,
    score,
    max,
    streakCount: st,
    nickname,
    challengeCode: c ?? code,
    showDetails: showNames,
    lang,
  });

  const handleCopyText = async (c?: string | null) => {
    await copy(buildTextScoreCard(cardPayload(c)));
    flash(s.copiedScoreText);
  };

  const handleDownloadPng = async () => {
    setSavingImg(true);
    try {
      const blob = await renderScoreCardBlob(cardPayload());
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pinperson-${session.dateKey ?? 'score'}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      flash(s.downloadedPng);
    } finally {
      setSavingImg(false);
    }
  };

  const handleNativeShare = async () => {
    const text = buildTextScoreCard(cardPayload());
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        const blob = await renderScoreCardBlob(cardPayload());
        const file = blob ? new File([blob], 'pinperson-score.png', { type: 'image/png' }) : null;
        if (file && navigator.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file], text, title: `Pin Person · ${title}` });
          return;
        }
        await navigator.share({ text, title: `Pin Person · ${title}` });
        return;
      } catch {
        // user cancelled or unsupported fallback below
      }
    }
    await handleCopyText();
  };

  const makeChallenge = async () => {
    try {
      const c = code ?? (await api.createChallenge(session, history.map((r) => r.answer.id), nickname, score));
      setCode(c);
      await copy(buildTextScoreCard(cardPayload(c)));
      flash(s.challengeCopied(c));
    } catch (e) {
      flash((e as Error).message);
    }
  };

  return (
    <div className="shell">
      <Topbar />
      <main className="page fade-in">
        <h1 className="display">{title} · {s.finished}</h1>

        {save && (
          <p className={`save-note${save === 'failed' ? ' danger' : ''}`} role="status">
            {save === 'saving' ? s.dailySaving : save === 'counted' ? s.dailyCounted : save === 'repeat' ? s.dailyNotCounted : s.dailySaveFailed}
            {save === 'failed' && <button className="btn ghost small" onClick={onRetrySave}>{s.retry}</button>}
          </p>
        )}

        {/* Geliştirilmiş Skor Kartı (varsayılan olarak ünlü isimleriyle, tek tıkla spoiler'sız mod) */}
        <section className="score-card" aria-label={showNames ? s.detailsCardHead : s.noSpoilersTag}>
          <div className="sc-head">
            <span className="sc-rank">{rankLabel(pct, lang)}</span>
            <button
              type="button"
              className={`sc-toggle${showNames ? ' on' : ''}`}
              onClick={() => setShowNames((v) => !v)}
            >
              {showNames ? s.detailsOnTag : s.noSpoilersTag}
            </button>
            {st > 0 && <span className="sc-streak">🔥 {s.shareStreak(st)}</span>}
          </div>

          <div className="sc-score-row">
            <div className="big-score display">{pts(score, lang)}</div>
            <div className="sc-max">/ {pts(max, lang)}</div>
          </div>

          <div className="sc-track">
            <i style={{ width: `${Math.max(3, pct)}%` }} />
          </div>

          <div className="sc-stats">
            <div><small>{s.accuracy}</small><b>{lang === 'en' ? `${pct}%` : `%${pct}`}</b></div>
            <div><small>{s.avgError}</small><b>{km(avg, lang)}</b></div>
            <div><small>{s.bestRound}</small><b>{km(best, lang)}</b></div>
          </div>

          <div className="sc-bars">
            {history.map((r, idx) => {
              const ratio = Math.max(4, Math.round((r.baseScore / 5000) * 100));
              const col = tierColor(worldKm(r));
              return (
                <div className="sc-bar-row" key={idx}>
                  <span className="sc-num" style={{ background: col }}>{idx + 1}</span>
                  <div className="sc-bar-meta">
                    {showNames ? (
                      <div className="sc-name-line">
                        <b>{r.answer.name}</b>
                        <span>{answerText(r.answer, lang)} · {r.timedOut ? `⏰ ${s.timeExpired}` : `${distanceEmoji(worldKm(r))} ${km(r.distanceKm, lang)}`}</span>
                      </div>
                    ) : (
                      <span>{r.timedOut ? `⏰ ${s.timeExpired}` : `${distanceEmoji(worldKm(r))} ${km(r.distanceKm, lang)}`}</span>
                    )}
                    <div className="sc-bar-track"><i style={{ width: `${ratio}%`, background: col }} /></div>
                  </div>
                  <span className="sc-pts">+{pts(r.score, lang)}</span>
                </div>
              );
            })}
          </div>

          {session.creatorScore != null && (
            <p className="sc-target" style={{ color: beat ? 'var(--green)' : 'var(--red)' }}>
              {beat
                ? s.beatTarget(session.creatorNickname ?? s.foeShort, pts(session.creatorScore, lang))
                : s.missedTarget(pts(session.creatorScore, lang))}
            </p>
          )}

          <div className="sum-actions">
            <button className="btn" onClick={handleNativeShare}>
              <Icon name="share" size={17} /> {s.shareCard}
            </button>
            <button className="btn green" onClick={handleDownloadPng} disabled={savingImg}>
              <Icon name="download" size={17} /> {s.downloadPng}
            </button>
            <button className="btn ghost" onClick={() => handleCopyText()}>
              <Icon name="copy" size={17} /> {s.copyScoreText}
            </button>
            <button className="btn ghost" onClick={makeChallenge}>
              {code ? `${s.codeLabel}: ${code}` : s.challengeFriend}
            </button>
          </div>
        </section>

        <h2 className="sc-subhead display">{s.roundBreakdown}</h2>
        <div className="rounds">
          {history.map((r, idx) => (
            <div className="rr" key={idx}>
              <img src={portrait(`/portraits/${r.answer.id}.jpg`)} alt="" onError={(e) => ((e.target as HTMLImageElement).style.visibility = 'hidden')} />
              <div>
                <b>{r.answer.name}</b>
                <span>{answerText(r.answer, lang)}</span>
                <SourceCredit answer={r.answer} compact />
              </div>
              <div className="sc">+{pts(r.score, lang)}<small>{r.timedOut ? `⏰ ${s.timeExpired}` : `${distanceEmoji(worldKm(r))} ${km(r.distanceKm, lang)}`}</small></div>
            </div>
          ))}
        </div>
        <div className="sum-actions">
          {session.kind === 'daily' && session.dateKey && nextDailySet(session.dateKey) != null && (
            <button className="btn" onClick={() => go(`/play/daily?set=${nextDailySet(session.dateKey!)}`)}>
              {s.dailyPlaySet2}
            </button>
          )}
          {session.kind === 'daily' && session.dateKey && nextDailySet(session.dateKey) == null && hasRewardedAds() && (
            <button
              className="btn green"
              disabled={adBusy}
              onClick={async () => {
                setAdBusy(true);
                const ok = await showRewardedAd();
                setAdBusy(false);
                if (ok) go('/play/solo?cat=all&face=0');
                else flash(s.adNotFinished);
              }}
            >
              {adBusy ? s.adLoading : s.watchAdExtra}
            </button>
          )}
          <button className="btn ghost" onClick={() => (session.kind === 'daily' ? go('/leaderboard') : window.location.reload())}>
            {session.kind === 'daily' ? s.navLeaderboard : s.playAgain}
          </button>
          <button className="btn ghost" onClick={() => go('/')}>{s.homeBtn}</button>
        </div>
        {session.kind === 'daily' && session.dateKey && nextDailySet(session.dateKey) == null && (
          <p className="muted center" style={{ marginTop: 14, fontSize: 13.5 }}>
            {s.dailyAllDoneHint}
          </p>
        )}
      </main>
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
