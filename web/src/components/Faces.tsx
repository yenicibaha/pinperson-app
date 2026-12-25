import { portrait } from '../lib/api';
import type { Birthplace } from '../lib/api';
import { cityName, countryName, flag } from '../lib/format';
import { useT } from '../lib/i18n';

export interface Who { birthplace: Birthplace; birthYear: number; faces: (string | null)[]; nation: string | null }
export interface WhoAnswer { correctChoice: number; names: string[]; births: string[] }

/** "Reverse Play" in multiplayer: the place that is asked about. */
export function WhoCard({ who }: { who: Who }) {
  const { lang, s } = useT();
  return (
    <div className="prompt who-card">
      <div className="pb">
        <small>{s.whichFace}</small>
        <h2 className="display">{cityName(who.birthplace.city, lang)}, {countryName(who.birthplace.countryCode, lang)}</h2>
        <p>{s.bornIn(who.birthYear)}{who.nation && <> · <b className="nation">{flag(who.nation)} {s.sameNation(countryName(who.nation, lang))}</b></>}</p>
      </div>
    </div>
  );
}

/** The four people to choose from; with an answer, who they are and where they were born. */
export function FaceGrid({ who, answer, choice, disabled, onPick }: { who: Who; answer?: WhoAnswer | null; choice: number | null; disabled: boolean; onPick: (i: number) => void }) {
  const { lang } = useT();
  const cls = (i: number) => {
    if (!answer) return choice === i ? ' picked' : '';
    return i === answer.correctChoice ? ' right' : i === choice ? ' wrong' : ' dim';
  };
  return (
    <div className={`faces duel-faces${answer ? ' done' : ''}`}>
      {who.faces.map((f, i) => (
        <button key={f ?? i} className={`face${cls(i)}`} disabled={disabled} onClick={() => onPick(i)} aria-label={answer?.names[i] ?? `${i + 1}`}>
          <img src={portrait(f)} alt="" draggable={false} />
          <span>{answer?.names[i] ?? i + 1}{answer && <small>{flag(answer.births[i])} {countryName(answer.births[i], lang)}</small>}</span>
        </button>
      ))}
    </div>
  );
}
