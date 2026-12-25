import { useEffect, useState } from 'react';
import { Topbar } from '../components/Topbar';
import { api } from '../lib/api';
import { countryName, flag } from '../lib/format';
import { useT } from '../lib/i18n';
import { discovered } from '../lib/prefs';

export function Passport() {
  const { lang, s } = useT();
  const mine = discovered();
  const [all, setAll] = useState<string[]>(mine);
  useEffect(() => { api.countries().then(setAll).catch(() => {}); }, []);
  const sorted = [...all].sort((a, b) =>
    Number(mine.includes(b)) - Number(mine.includes(a)) || countryName(a, lang).localeCompare(countryName(b, lang), lang));
  const have = all.filter((c) => mine.includes(c)).length;

  return (
    <div className="shell">
      <Topbar active="passport" />
      <main className="page fade-in">
        <h1 className="display">{s.passportTitle}</h1>
        <p className="muted">{s.passportDesc}</p>
        <p><b>{s.passportCount(have, all.length)}</b></p>
        <div className="sc-track"><i style={{ width: `${all.length ? (have / all.length) * 100 : 0}%` }} /></div>
        <ul className="stamps">
          {sorted.map((c) => (
            <li key={c} className={mine.includes(c) ? 'got' : ''}>
              <span aria-hidden>{flag(c)}</span>{countryName(c, lang)}
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
