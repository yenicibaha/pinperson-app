import { isMuted } from './prefs';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let adMuted = false;

/** Portal reklamı oynarken kullanıcının ayarını bozmadan sesi geçici susturur. */
export function setAdMuted(muted: boolean): void {
  adMuted = muted;
  if (master && ctx) {
    master.gain.setValueAtTime(muted ? 0 : 0.36, ctx.currentTime);
  }
}

function initGraph(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 18;
    comp.ratio.value = 6;
    comp.attack.value = 0.005;
    comp.release.value = 0.12;
    master = ctx.createGain();
    master.gain.value = 0.36;
    master.connect(comp);
    comp.connect(ctx.destination);
  }
  return ctx;
}

/**
 * Yalnızca doğrudan kullanıcı etkileşimlerinde çağrılmalı.
 * Arka plan tick sesleri askıdaki (suspended) context'e yığılmaz, bozulma/patlama yapmaz.
 */
export function unlockAudio(): void {
  if (isMuted()) return;
  const c = initGraph();
  if (c && c.state === 'suspended') {
    void c.resume().catch(() => {});
  }
}

function getReadyCtx(): { c: AudioContext; out: AudioNode } | null {
  if (typeof window === 'undefined' || isMuted() || adMuted) return null;
  const c = initGraph();
  if (!c || !master || c.state !== 'running') return null;
  return { c, out: master };
}

function playNote(
  c: AudioContext,
  out: AudioNode,
  startFreq: number,
  endFreq: number,
  startTime: number,
  duration: number,
  volume: number,
  wave: 'sine' | 'triangle' = 'sine',
) {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(startFreq, startTime);
  if (endFreq !== startFreq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), startTime + duration);
  }
  // Yumuşak attack/release -> çıtırtı ve bozulma yok
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(volume, startTime + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
  osc.connect(gain);
  gain.connect(out);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.025);
}

/** Haritaya pin bırakıldığında yumuşak, tok "pop" sesi. */
export function playPin(): void {
  const g = getReadyCtx();
  if (!g) return;
  const t = g.c.currentTime;
  playNote(g.c, g.out, 500, 290, t, 0.085, 0.55, 'sine');
  playNote(g.c, g.out, 980, 620, t, 0.045, 0.18, 'sine');
}

/** "Tahmin et" basıldığında temiz kilitlenme sesi. */
export function playGuess(): void {
  const g = getReadyCtx();
  if (!g) return;
  const t = g.c.currentTime;
  playNote(g.c, g.out, 523.25, 523.25, t, 0.09, 0.4, 'sine');
  playNote(g.c, g.out, 783.99, 783.99, t + 0.055, 0.14, 0.36, 'sine');
}

/** Sonuç açıldığında puana göre temiz melodi. */
export function playResult(baseScore: number): void {
  const g = getReadyCtx();
  if (!g) return;
  const t = g.c.currentTime;
  if (baseScore >= 4000) {
    playNote(g.c, g.out, 523.25, 523.25, t, 0.16, 0.36, 'sine');
    playNote(g.c, g.out, 659.25, 659.25, t + 0.085, 0.18, 0.36, 'sine');
    playNote(g.c, g.out, 783.99, 783.99, t + 0.17, 0.24, 0.4, 'sine');
    playNote(g.c, g.out, 1046.5, 1046.5, t + 0.26, 0.34, 0.34, 'sine');
  } else if (baseScore >= 1800) {
    playNote(g.c, g.out, 440, 440, t, 0.14, 0.34, 'sine');
    playNote(g.c, g.out, 554.37, 554.37, t + 0.085, 0.22, 0.34, 'sine');
  } else {
    playNote(g.c, g.out, 349.23, 329.63, t, 0.18, 0.3, 'sine');
    playNote(g.c, g.out, 261.63, 246.94, t + 0.12, 0.24, 0.26, 'sine');
  }
}

/** Temiz, rahatsız etmeyen ahşap saat tiki (square/sawtooth yok). */
export function playTick(urgent: boolean): void {
  const g = getReadyCtx();
  if (!g) return;
  const t = g.c.currentTime;
  if (urgent) {
    playNote(g.c, g.out, 980, 740, t, 0.045, 0.28, 'sine');
    playNote(g.c, g.out, 1180, 920, t + 0.075, 0.04, 0.22, 'sine');
  } else {
    playNote(g.c, g.out, 760, 580, t, 0.036, 0.18, 'sine');
  }
}

/** Süre dolduğunda yumuşak çift çan uyarısı. */
export function playTimeUp(): void {
  const g = getReadyCtx();
  if (!g) return;
  const t = g.c.currentTime;
  playNote(g.c, g.out, 440, 392, t, 0.2, 0.34, 'triangle');
  playNote(g.c, g.out, 329.63, 293.66, t + 0.14, 0.3, 0.3, 'sine');
}

/** Rakip düelloda tahmin kilitlediğinde hafif çan. */
export function playOpponentLocked(): void {
  const g = getReadyCtx();
  if (!g) return;
  const t = g.c.currentTime;
  playNote(g.c, g.out, 659.25, 659.25, t, 0.075, 0.26, 'sine');
  playNote(g.c, g.out, 880, 880, t + 0.065, 0.12, 0.24, 'sine');
}

/** Maç / günlük bitiş melodisi. */
export function playFinish(won: boolean): void {
  const g = getReadyCtx();
  if (!g) return;
  const t = g.c.currentTime;
  if (won) {
    playNote(g.c, g.out, 523.25, 523.25, t, 0.14, 0.34, 'sine');
    playNote(g.c, g.out, 659.25, 659.25, t + 0.1, 0.14, 0.34, 'sine');
    playNote(g.c, g.out, 783.99, 783.99, t + 0.2, 0.14, 0.34, 'sine');
    playNote(g.c, g.out, 1046.5, 1046.5, t + 0.31, 0.4, 0.36, 'sine');
  } else {
    playNote(g.c, g.out, 392, 349.23, t, 0.2, 0.28, 'sine');
    playNote(g.c, g.out, 293.66, 261.63, t + 0.16, 0.34, 0.24, 'sine');
  }
}
