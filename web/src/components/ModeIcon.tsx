/** One simple line drawing per game, coloured by the text around it. */
const PATHS: Record<string, string> = {
  birth: 'M12 21s-7-6.2-7-11.2a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  survival: 'M12 20S4 15 4 9.3A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.3C20 15 12 20 12 20z',
  who: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM14 17l2.2 2.2L20.5 15',
  viral: 'M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5zM10 8.5v7l5.5-3.5z',
  lang: 'M4 5h16v11h-8l-5 4v-4H4zM8 9h8M8 12h5',
  daily: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4',
  tr_il: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14',
  origin: 'M12 21v-8M12 13c0-4-3-6-7-6 0 4 3 6 7 6zM12 11c0-4 3-7 7-7 0 4-3 7-7 7z',
  tune: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
  live: 'M13 3L5 13.5h6L10 21l8-10.5h-6z',
  friend: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M18 8v6M15 11h6',
  party: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16.5 11a2.5 2.5 0 1 0 0-5M2.5 19a5.5 5.5 0 0 1 11 0M15.5 14.2A5 5 0 0 1 21.500 19',
  code: 'M5 9h14M5 15h14M10 4L8 20M16 4l-2 16',
};
PATHS.solo = PATHS.birth;

export function ModeIcon({ id }: { id: string }) {
  return (
    <span className="mode-icon" aria-hidden>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={PATHS[id] ?? PATHS.birth} /></svg>
    </span>
  );
}
