/**
 * Plays the recordings of the language game. One element is reused, because iOS
 * only lets an element play by itself after a tap has started it once.
 */
let el: HTMLAudioElement | null = null;
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

/** Call inside a click handler. */
export function unlockVoice(): void {
  el ??= new Audio();
  el.src = SILENCE;
  void el.play().catch(() => {});
}

export type VoiceState = 'loading' | 'playing' | 'idle' | 'blocked' | 'error';

export function playVoice(url: string, on: (s: VoiceState) => void): void {
  el ??= new Audio();
  const a = el;
  a.pause();
  on('loading');
  a.onplaying = () => on('playing');
  a.onended = () => on('idle');
  a.onerror = () => on('error');
  a.src = url;
  a.play().catch((e: DOMException) => {
    if (e.name === 'NotAllowedError') on('blocked');
    // AbortError only means another recording replaced this one.
  });
}

export function stopVoice(): void {
  if (!el) return;
  el.onplaying = el.onended = el.onerror = null;
  el.pause();
}
