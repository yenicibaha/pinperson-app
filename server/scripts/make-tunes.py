#!/usr/bin/env python3
"""Renders the recordings of the "Viral Melody" game. Every tune is out of copyright (folk, or the
composer died more than 70 years ago) and is played here by a small synthesizer, so no recording
belongs to anyone else. Usage: make-tunes.py [out dir] (needs numpy and ffmpeg)."""
import os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
SR = 44100
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '../data/tunes')
STEP = dict(C=0, D=2, E=4, F=5, G=7, A=9, B=11)
def midi(n):
    m = re.fullmatch(r'([A-G])(#|b)?(\d)', n); return 12 * (int(m[3]) + 1) + STEP[m[1]] + {'#': 1, 'b': -1, None: 0}[m[2]]
# note/beats, "r" is a rest; bpm; timbre; bass notes as root:beats
T = {
 'mountain': (150, 'pizz', 'B3/.5 C#4/.5 D4/.5 E4/.5 F#4/.5 D4/.5 F#4/1 F4/.5 C#4/.5 F4/1 E4/.5 C4/.5 E4/1 B3/.5 C#4/.5 D4/.5 E4/.5 F#4/.5 D4/.5 F#4/.5 B4/.5 A4/.5 F#4/.5 D4/.5 F#4/.5 A4/2 B4/.5 C#5/.5 D5/.5 E5/.5 F#5/.5 D5/.5 F#5/1 F5/.5 C#5/.5 F5/1 E5/.5 C5/.5 E5/1 B4/.5 C#5/.5 D5/.5 E5/.5 F#5/.5 D5/.5 F#5/.5 B5/.5 A5/.5 F#5/.5 D5/.5 F#5/.5 A5/2', 'B2:1 F#2:1 B2:1 F#2:1'),
 'korobeiniki': (144, 'pluck', 'E5/1 B4/.5 C5/.5 D5/1 C5/.5 B4/.5 A4/1 A4/.5 C5/.5 E5/1 D5/.5 C5/.5 B4/1.5 C5/.5 D5/1 E5/1 C5/1 A4/1 A4/2 r/.5 D5/1 F5/.5 A5/1 G5/.5 F5/.5 E5/1.5 C5/.5 E5/1 D5/.5 C5/.5 B4/1 B4/.5 C5/.5 D5/1 E5/1 C5/1 A4/1 A4/2', 'E2:1 E3:1 E2:1 E3:1 A2:1 A3:1 A2:1 A3:1 E2:1 E3:1 E2:1 E3:1 A2:1 A3:1 A2:1 A3:1 D2:1 D3:1 D2:1 D3:1 C3:1 G3:1 C3:1 G3:1 E2:1 E3:1 E2:1 E3:1 A2:1 A3:1 A2:1 A3:1'),
 'cancan': (150, 'brass', 'C5/2 D5/.5 F5/.5 E5/.5 D5/.5 G5/1 G5/1 G5/.5 A5/.5 E5/.5 F5/.5 D5/1 D5/1 D5/.5 F5/.5 E5/.5 D5/.5 C5/.5 C6/.5 B5/.5 A5/.5 G5/.5 F5/.5 E5/.5 D5/.5 C5/2 D5/.5 F5/.5 E5/.5 D5/.5 G5/1 G5/1 G5/.5 A5/.5 E5/.5 F5/.5 D5/1 D5/1 D5/.5 F5/.5 E5/.5 D5/.5 C5/.5 G5/.5 D5/.5 E5/.5 C5/2', 'C3:1 G3:1 G2:1 G3:1 C3:1 G3:1 C3:1 G3:1 G2:1 G3:1 G2:1 G3:1 C3:1 G3:1 G2:1 G3:1'),
 'toccata': (66, 'organ', 'A4/.125 G4/.125 A4/1.75 r/.25 G4/.125 F4/.125 E4/.125 D4/.125 C#4/.5 D4/1.25 r/.5 A3/.125 G3/.125 A3/1.5 r/.25 E3/.25 F3/.25 C#3/.25 D3/1.5 r/.5 A2/.125 G2/.125 A2/1.5', ''),
 'turkish': (132, 'piano', 'B4/.25 A4/.25 G#4/.25 A4/.25 C5/1 D5/.25 C5/.25 B4/.25 C5/.25 E5/1 F5/.25 E5/.25 D#5/.25 E5/.25 B5/.25 A5/.25 G#5/.25 A5/.25 B5/.25 A5/.25 G#5/.25 A5/.25 C6/1 A5/.5 C6/.5 B5/.5 A5/.5 G5/.5 A5/.5 B5/.5 A5/.5 G5/.5 A5/.5 B5/.5 A5/.5 G5/.5 F#5/.5 E5/1', 'A2:.5 C4:.5 E4:.5 C4:.5'),
 'danube': (168, 'strings', 'D4/1 D4/1 F#4/1 A4/1 A4/2 A5/1 A5/1 r/1 F#5/1 F#5/1 r/1 D4/1 D4/1 F#4/1 A4/1 A4/2 A5/1 A5/1 r/1 G5/1 G5/1 r/1 C#4/1 C#4/1 E4/1 B4/1 B4/2 B5/1 B5/1 r/1 G5/1 G5/1 r/1 C#4/1 C#4/1 E4/1 B4/1 B4/2 B5/1 B5/1 r/1 F#5/1 F#5/1', ''),
 'donna': (76, 'accordion', 'F#5/.5 F#5/.5 F#5/.5 A5/.75 G5/.25 E5/.5 E5/.5 E5/.5 E5/.5 G5/.75 F#5/.25 D5/.5 F#5/.5 F#5/.5 F#5/.5 A5/.75 G5/.25 E5/.5 E5/.5 E5/.5 E5/.5 G5/.75 F#5/.25 D5/1', 'D3:.5 A3:.5 A3:.5 A2:.5 A3:.5 A3:.5 A2:.5 G3:.5 G3:.5 D3:.5 A3:.5 A3:.5'),
 'sakura': (84, 'koto', 'A4/1 A4/1 B4/2 A4/1 A4/1 B4/2 A4/1 B4/1 C5/1 B4/1 A4/1 B4/.5 A4/.5 F4/2 E4/1 C4/1 E4/1 F4/1 E4/1 E4/.5 C4/.5 B3/2', 'A2:4 A2:4 A2:4 F2:4 A2:4 E2:4'),
 'arirang': (92, 'flute', 'G4/1.5 A4/.5 G4/.5 A4/.5 C5/1.5 D5/.5 C5/.5 D5/.5 E5/1 D5/.5 E5/.5 C5/.5 A4/.5 G4/1.5 A4/.5 G4/.5 A4/.5 C5/1.5 D5/.5 C5/.5 D5/.5 C5/.5 A4/.5 G4/1 A4/1 C5/1.5 D5/.5 C5/1 C5/2', 'C3:3 C3:3 A2:3 G2:3 C3:3 F2:3 C3:3'),
 'molihua': (96, 'koto', 'E5/1 E5/.5 G5/.5 A5/.5 C6/.5 C6/.5 A5/.5 G5/1 G5/.5 A5/.5 G5/2 E5/1 E5/.5 G5/.5 A5/.5 C6/.5 C6/.5 A5/.5 G5/1 G5/.5 A5/.5 G5/2 G5/1 G5/1 G5/1 E5/.5 G5/.5 A5/1 A5/1 G5/2', 'C3:2 G3:2'),
 'cucaracha': (184, 'brass', 'C5/.5 C5/.5 C5/.5 F5/1 A5/1.5 C5/.5 C5/.5 C5/.5 F5/1 A5/1.5 r/.5 F5/1 F5/.5 E5/.5 E5/.5 D5/.5 D5/.5 C5/2 r/.5 C5/.5 C5/.5 C5/.5 E5/1 G5/1.5 C5/.5 C5/.5 C5/.5 E5/1 G5/1.5 r/.5 C6/1 D6/.5 C6/.5 Bb5/.5 A5/.5 G5/.5 F5/2', 'F2:1 C3:1 F2:1 C3:1'),
 'jingle': (190, 'bell', 'E5/1 E5/1 E5/2 E5/1 E5/1 E5/2 E5/1 G5/1 C5/1.5 D5/.5 E5/4 F5/1 F5/1 F5/1.5 F5/.5 F5/1 E5/1 E5/1 E5/.5 E5/.5 E5/1 D5/1 D5/1 E5/1 D5/2 G5/2', 'C3:2 G3:2 C3:2 G3:2 C3:2 G3:2 C3:2 G3:2 F2:2 C3:2 C3:2 G3:2 D3:2 A3:2 G2:2 G3:2'),
 'auld': (100, 'pipe', 'D4/1 G4/1.5 F#4/.5 G4/1 B4/1 A4/1.5 G4/.5 A4/1 B4/.5 A4/.5 G4/1.5 G4/.5 B4/1 D5/1 E5/3 E5/1 D5/1.5 B4/.5 B4/1 G4/1', ''),
 'greensleeves': (104, 'lute', 'E4/.5 G4/1 A4/.5 B4/.75 C5/.25 B4/.5 A4/1 F#4/.5 D4/.75 E4/.25 F#4/.5 G4/1 E4/.5 E4/.75 D#4/.25 E4/.5 F#4/1 D#4/.5 B3/1 E4/.5 G4/1 A4/.5 B4/.75 C5/.25 B4/.5 A4/1 F#4/.5 D4/.75 E4/.25 F#4/.5', 'r:.5 E2:1.5 E3:1.5 D2:1.5 D3:1.5 C3:1.5 C3:1.5 B2:1.5 B2:1.5 E2:1.5 E3:1.5 D2:1.5 D3:1.5'),
 'washerwoman': (180, 'fiddle', 'B4/.5 G4/.5 G4/.5 D4/.5 G4/.5 G4/.5 B4/.5 G4/.5 B4/.5 D5/.5 C5/.5 B4/.5 C5/.5 A4/.5 A4/.5 E4/.5 A4/.5 A4/.5 C5/.5 A4/.5 C5/.5 E5/.5 D5/.5 C5/.5 B4/.5 G4/.5 G4/.5 D4/.5 G4/.5 G4/.5 B4/.5 G4/.5 B4/.5 D5/.5 C5/.5 B4/.5 C5/.5 B4/.5 C5/.5 A4/.5 D5/.5 C5/.5 B4/.5 G4/.5 G4/.5 G4/1.5', 'G2:1.5 D3:1.5 G2:1.5 D3:1.5 A2:1.5 E3:1.5 A2:1.5 E3:1.5 G2:1.5 D3:1.5 G2:1.5 D3:1.5 D3:1.5 D3:1.5 G2:3'),
 'bells': (176, 'bell', ' '.join(['Bb5/1 A5/.5 Bb5/.5 G5/1'] * 8), 'r:3 r:3 G3:3 F3:3 Eb3:3 D3:3 G3:3 F3:3'),
 'wellerman': (104, 'accordion', 'E4/1 E4/.5 E4/.5 G4/.5 B4/.5 B4/1 B4/.75 B4/.25 C5/1 A4/.5 A4/.5 C5/.5 E5/.5 E5/.5 B4/1.5 E4/.5 E4/.5 E4/1 E4/.5 G4/.5 B4/1 B4/.75 B4/.25 B4/.5 A4/.5 G4/.5 F#4/.5 E4/2', 'E2:1 B2:1 E2:1 B2:1 A2:1 E3:1 E2:1 B2:1'),
 'ievan': (150, 'accordion', 'B4/.75 B4/.25 B4/.5 C#5/.5 D5/.5 B4/.5 B4/.5 D5/.5 C#5/.5 A4/.5 A4/.5 C#5/.5 D5/.25 C#5/.25 B4/.25 A4/.25 B4/.5 F#4/.5 B4/.75 B4/.25 B4/.5 C#5/.5 D5/.5 B4/.5 B4/1 E5/.5 F#5/.25 E5/.25 D5/.5 C#5/.5 B4/1 B4/1 F#5/.75 D5/.25 D5/.5 F#5/.5 E5/.5 C#5/.5 C#5/.5 D5/.5 E5/.5 F#5/.25 E5/.25 D5/.5 C#5/.5 B4/.5 C#5/.5 D5/.5 E5/.5', 'B2:.5 F#3:.5 B2:.5 F#3:.5 A2:.5 E3:.5 B2:.5 F#3:.5 B2:.5 F#3:.5 B2:.5 F#3:.5 F#2:.5 C#3:.5 B2:.5 F#3:.5 D3:.5 A3:.5 A2:.5 E3:.5 F#2:.5 C#3:.5 B2:.5 F#3:.5'),
}
rng = np.random.default_rng(7)
def string(f, n, damp):  # Karplus-Strong plucked string, tuned with a fractional delay
    N = SR / f - .5; L = int(N); fr = N - L; buf = rng.uniform(-1, 1, L + 1); buf -= buf.mean(); y = np.zeros(n + L + 2); y[:L + 1] = np.convolve(buf, [.3, .4, .3], 'same')
    i = L + 1
    while i < len(y):  # one period at a time
        j = min(i + L - 1, len(y)); k = np.arange(i, j); a = y[k - L] * (1 - fr) + y[k - L - 1] * fr; b = y[k - L + 0 - 1] * (1 - fr) + y[np.maximum(k - L - 2, 0)] * fr
        y[k] = damp * (.5 * a + .5 * b); i = j
    return y[:n]
def tone(kind, m, dur):
    f = 440 * 2 ** ((m - 69) / 12); hold = dict(pizz=.35, bell=1.2, piano=.9, pluck=.7, koto=1.6, lute=1.2).get(kind, 0)
    n = int((max(dur, hold) if hold else dur + .06) * SR); t = np.arange(n) / SR
    if kind in ('pluck', 'koto', 'lute', 'pizz'): x = string(f, n, .5 ** (1 / f / dict(pluck=.22, koto=.5, lute=.4, pizz=.11)[kind])) * 1.1
    elif kind == 'bell': x = sum(a * np.sin(2 * np.pi * f * h * t) * np.exp(-t * d) for h, a, d in [(1, 1, 3), (2, .5, 5), (3.01, .3, 8), (5.4, .15, 14)])
    elif kind == 'piano': x = sum(np.sin(2 * np.pi * f * h * (1 + .0004 * h * h) * t) / h ** 1.4 * np.exp(-t * (2.2 + h * .9)) for h in range(1, 9))
    else:
        vib = .004 * np.sin(2 * np.pi * 5.4 * t) * np.clip((t - .15) * 5, 0, 1) if kind in ('strings', 'fiddle', 'flute') else 0
        H = dict(organ=[1, .8, .5, .6, 0, .35, 0, .3], brass=[1, .9, .8, .6, .45, .3, .2, .12], strings=[1, .6, .45, .3, .22, .16, .1, .08], fiddle=[1, .8, .7, .5, .45, .3, .25, .15], flute=[1, .25, .08], accordion=[1, .7, .6, .45, .4, .25, .2, .15], pipe=[.7, 1, .9, .7, .6, .5, .35, .25])[kind]
        ph = 2 * np.pi * np.cumsum(f * (1 + vib) * np.ones(n)) / SR
        x = sum(a * np.sin(h * ph) for h, a in enumerate(H, 1) if f * h < 16000)
        if kind in ('accordion', 'strings'): x = x + sum(a * np.sin(h * ph * 1.006) for h, a in enumerate(H, 1) if f * h < 16000)
        x = x / sum(H) * 1.6; att = dict(strings=.05, flute=.05).get(kind, .012); x = x * np.minimum(1, t / att) * np.minimum(1, (n - np.arange(n)) / (.05 * SR))
    return x * np.minimum(1, (n - np.arange(n)) / (.02 * SR))
def parse(s, sep): return [(None if a == 'r' else midi(a), float(b)) for a, b in (x.split(sep) for x in s.split())]
def render(name):
    bpm, kind, mel, bass = T[name]; b = 60 / bpm; notes = parse(mel, '/'); beats = sum(d for _, d in notes); LEN = min(11., beats * b + .8)
    y = np.zeros(int((beats * b + 4) * SR)); t = 0.
    for m, d in notes:
        if m: x = tone(kind, m, d * b * .96); i = int(t * SR); y[i:i + len(x)] += x[:len(y) - i] * .6
        t += d * b
    if kind == 'pipe':  # bagpipe drones
        n = int(t * SR); y[:n] += (tone('pipe', midi('G2'), n / SR)[:n] + tone('pipe', midi('G3'), n / SR)[:n] * .5) * .16
    if bass:
        t = 0.; B = parse(bass, ':'); k = 0
        while t < beats * b - 1e-6:
            m, d = B[k % len(B)]; k += 1
            if m: x = tone('pluck', m, max(.4, d * b)); i = int(t * SR); y[i:i + len(x)] += x[:len(y) - i] * .33
            t += d * b
    for dl, g in ((.031, .16), (.047, .13), (.071, .1), (.113, .07), (.167, .05)):  # small room
        s = int(dl * SR); y[s:] += y[:-s] * g
    y = y[:int(LEN * SR)]; f = int(.5 * SR); y[-f:] *= np.linspace(1, 0, f); y = np.tanh(y / np.abs(y).max() * 1.1)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-af', 'loudnorm=I=-17:TP=-2', '-ar', '44100', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '80k', os.path.join(OUT, name + '.mp3')], input=y.astype(np.float32).tobytes(), check=True)
    return name, round(LEN, 1)
if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    with ThreadPoolExecutor(6) as ex:
        for r in ex.map(render, T): print(*r)
