import { useEffect, useState } from 'react';
import { Topbar } from '../components/Topbar';
import { api } from '../lib/api';
import type { DailyEntry, EloEntry, QuizMode, RecordEntry } from '../lib/api';
import { km, pts } from '../lib/format';
import { playerId } from '../lib/prefs';
import { go } from '../lib/router';
import { useT } from '../lib/i18n';

const QUIZ_TABS: QuizMode[] = ['survival', 'who', 'lang', 'lang_survival', 'viral', 'tune'];
type Tab = 'daily' | 'elo' | QuizMode;
const TABS: Tab[] = ['daily', 'elo', ...QUIZ_TABS];

export function Leaderboard({ params }: { params: URLSearchParams }) {
  const { lang, s } = useT();
  const [tab, setTab] = useState<Tab>(TABS.find((x) => x === params.get('tab')) ?? 'daily');
  const [records, setRecords] = useState<Partial<Record<QuizMode, RecordEntry[]>>>({});
  const quizNames = { survival: s.survivalTitle, who: s.whoTitle, lang: s.langTitle, lang_survival: s.langLivesTitle, tune: s.tuneTitle, viral: s.viralTitle };
  const quizTab = QUIZ_TABS.find((x) => x === tab);
  const list = (quizTab && records[quizTab]) || [];
  const [daily, setDaily] = useState<DailyEntry[]>([]);
  const [elo, setElo] = useState<EloEntry[]>([]);
  const [date, setDate] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.leaderboard()
      .then((d) => { setDaily(d.daily); setElo(d.elo); setRecords(d); setDate(d.dateKey); })
      .catch((e: Error) => setErr(e.message))
      .finally(() => setLoading(false));
  }, []);

  const myId = playerId();

  return (
    <div className="shell">
      <Topbar active="leaderboard" />
      <main className="page fade-in">
        <h1 className="display">{s.leaderboardTitle}</h1>
        <div className="tabs">
          <button className={`chip${tab === 'daily' ? ' on' : ''}`} onClick={() => setTab('daily')}>
            {s.dailyTab}{date ? ` · ${date}` : ''}
          </button>
          <button className={`chip${tab === 'elo' ? ' on' : ''}`} onClick={() => setTab('elo')}>{s.eloTab}</button>
          {QUIZ_TABS.map((q) => (
            <button key={q} className={`chip${tab === q ? ' on' : ''}`} onClick={() => setTab(q)}>{quizNames[q]}</button>
          ))}
        </div>
        <div className="table">
          {loading && <div className="empty">{s.loading}</div>}
          {err && <div className="empty danger">{err}</div>}
          {!loading && !err && tab === 'daily' && (daily.length === 0
            ? <div className="empty">{s.emptyDaily}</div>
            : daily.map((d, i) => (
              <div className={`tr${d.playerId === myId ? ' me' : ''}`} key={d.playerId}>
                <span className="no">#{i + 1}</span>
                <div>
                  <b>{d.nickname}{d.playerId === myId && <span className="me-tag">{s.youTag}</span>}</b>
                  <em>{s.avgError} {km(d.avgDistanceKm, lang)}</em>
                </div>
                <span className="v">{pts(d.totalScore, lang)}</span>
              </div>
            )))}
          {!loading && !err && tab === 'elo' && (elo.length === 0
            ? <div className="empty">{s.emptyElo}</div>
            : elo.map((d, i) => (
              <div className={`tr${d.playerId === myId ? ' me' : ''}`} key={d.playerId}>
                <span className="no">#{i + 1}</span>
                <div>
                  <b>{d.nickname}{d.playerId === myId && <span className="me-tag">{s.youTag}</span>}</b>
                  <em>{s.winsLosses(d.wins, d.losses)}</em>
                </div>
                <span className="v">{d.elo}</span>
              </div>
            )))}
          {!loading && !err && quizTab && (list.length === 0
            ? <div className="empty">{s.emptyRecords}</div>
            : list.map((d, i) => (
              <div className={`tr${d.playerId === myId ? ' me' : ''}`} key={d.playerId}>
                <span className="no">#{i + 1}</span>
                <b>{d.nickname}{d.playerId === myId && <span className="me-tag">{s.youTag}</span>}</b>
                <span className="v">{pts(d.score, lang)}</span>
              </div>
            )))}
        </div>
        <div className="sum-actions">
          <button className="btn" onClick={() => go(quizTab ? `/quiz/${quizTab}` : '/play/daily')}>{quizTab ? quizNames[quizTab] : s.playDaily}</button>
          <button className="btn ghost" onClick={() => go('/duel?auto=1')}>{s.playDuelBtn}</button>
        </div>
      </main>
    </div>
  );
}
