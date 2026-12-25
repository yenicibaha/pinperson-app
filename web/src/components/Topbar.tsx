import { useState } from 'react';
import { FestiveToggle } from './Festive';
import { Logo } from './ui';
import { getNickname, setNickname } from '../lib/prefs';
import { setLang, useT } from '../lib/i18n';

export function Topbar({ active }: { active?: 'home' | 'leaderboard' | 'duel' | 'passport' }) {
  const { lang, s } = useT();
  const [nick, setNick] = useState(getNickname());
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(nick);

  const displayNick = nick === 'Oyuncu' || nick === 'Player' ? s.defaultNick : nick;

  const save = () => {
    setNickname(draft);
    setNick(getNickname());
    setEditing(false);
  };

  const langToggle = (cls: string) => (
    <div className={`lang-toggle ${cls}`} role="group" aria-label="Language">
      <button type="button" className={lang === 'tr' ? 'on' : ''} onClick={() => setLang('tr')}>TR</button>
      <button type="button" className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>EN</button>
    </div>
  );

  return (
    <>
      <header className="topbar">
        <div className="topbar-row">
          <Logo />
          <div className="topbar-tools"><FestiveToggle cls="lang-mobile" />{langToggle('lang-mobile')}</div>
        </div>
        <nav className="nav">
          <a href="#/" className={active === 'home' ? 'active' : ''}>{s.navDaily}</a>
          <a href="#/duel" className={active === 'duel' ? 'active' : ''}>{s.navDuel}</a>
          <a href="#/leaderboard" className={active === 'leaderboard' ? 'active' : ''}>{s.navLeaderboard}</a>
          <a href="#/passport" className={active === 'passport' ? 'active' : ''}>{s.navPassport}</a>
          <button className="who" onClick={() => { setDraft(displayNick); setEditing(true); }} title={s.renameTitle}>
            <span className="av">{displayNick.slice(0, 1).toUpperCase()}</span>
            {displayNick}
          </button>
          <FestiveToggle cls="lang-desktop" />
          {langToggle('lang-desktop')}
        </nav>
      </header>
      {editing && (
        <div className="modal-bg" onClick={() => setEditing(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 className="display" style={{ margin: 0, fontSize: 24 }}>{s.nickModalTitle}</h3>
            <input
              autoFocus
              maxLength={20}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && save()}
              placeholder={s.nickPlaceholder}
            />
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button className="btn ghost small" onClick={() => setEditing(false)}>{s.cancel}</button>
              <button className="btn small" onClick={save}>{s.save}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
