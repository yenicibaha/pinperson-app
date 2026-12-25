import { useT } from '../lib/i18n';
import { inSeason, setFestive, useFestive } from '../lib/theme';

export function FestiveToggle({ cls }: { cls: string }) {
  const { s } = useT();
  const on = useFestive();
  if (!inSeason()) return null;
  const label = on ? s.themeOn : s.themeOff;
  return (
    <button type="button" className={`festive-toggle ${cls}${on ? ' on' : ''}`} aria-pressed={on} aria-label={label} title={label} onClick={() => setFestive(!on)}>
      <span aria-hidden>🎄</span>
    </button>
  );
}
