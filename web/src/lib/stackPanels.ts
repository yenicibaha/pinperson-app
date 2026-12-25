/**
 * On phones the panels over the map sit under each other. Their heights change
 * with the name, the language and the mode, so they are measured, not guessed.
 */
const ROWS = ['.hud, .duelbar', '.prompt', '.party-rank', '.maptools'];
const GAP = 8;
export const isPhone = () => window.innerWidth <= 720;

const panels = (stage: Element, selector: string) =>
  [...stage.children].filter((el): el is HTMLElement => el instanceof HTMLElement && el.matches(selector) && el.offsetHeight > 0);

function layout(stage: Element): void {
  let top = 10;
  for (const row of ROWS) {
    const els = panels(stage, row);
    for (const el of els) el.style.top = isPhone() ? `${top}px` : '';
    if (els.length > 0) top += Math.max(...els.map((el) => el.offsetHeight)) + GAP;
  }
}

/** Keeps the panels stacked until the returned function is called. */
export function stackPanels(stage: Element): () => void {
  const run = () => layout(stage);
  const sizes = new ResizeObserver(run);
  const watch = () => {
    sizes.disconnect();
    for (const el of stage.children) if (el.matches(ROWS.join(','))) sizes.observe(el);
    run();
  };
  const children = new MutationObserver(watch);
  children.observe(stage, { childList: true });
  window.addEventListener('resize', run);
  watch();
  return () => {
    sizes.disconnect();
    children.disconnect();
    window.removeEventListener('resize', run);
  };
}

/** Free space over and under the panels on a phone, so no pin ends up behind them. */
export function freeSpace(stage: Element): { top: number; bottom: number } {
  layout(stage);
  const box = stage.getBoundingClientRect();
  const above = ROWS.flatMap((r) => panels(stage, r)).map((el) => el.getBoundingClientRect().bottom - box.top);
  const below = panels(stage, '.dock').map((el) => box.bottom - el.getBoundingClientRect().top);
  return { top: Math.max(0, ...above), bottom: Math.max(0, ...below) };
}
