"""Synthesise an original, subtle intro music bed (edit/assets/intro_bed.wav), 96 BPM, ~14 s:
warm low-passed chord pad (Am - F - C - G), a soft sub kick on beats 1 and 3, light closed hats on the
off-beats and a gentle pluck motif. Royalty-free by construction (no samples). Swap the file for a licensed
track any time - build.py just plays edit/assets/intro_bed.wav under the intro."""
import os, wave
import numpy as np

SR, BPM = 48000, 96
BEAT = 60 / BPM
BAR = 4 * BEAT
DUR = 5.6 * BAR
n = int(SR * DUR)
t = np.arange(n) / SR
rng = np.random.default_rng(11)


def midi(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def lowpass(x, fc):
    a = np.exp(-2 * np.pi * fc / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i in range(len(x)):          # one-pole, fine for a few seconds of audio
        acc = (1 - a) * x[i] + a * acc
        y[i] = acc
    return y


# chords (MIDI): Am, F, C, G - voiced low and close
chords = [[45, 57, 60, 64], [41, 57, 60, 65], [48, 55, 60, 64], [43, 55, 59, 62], [45, 57, 60, 64], [45, 57, 60, 64]]
pad = np.zeros(n)
for k, ch in enumerate(chords):
    s, e = int(k * BAR * SR), min(int((k + 1) * BAR * SR) + int(0.25 * SR), n)
    if s >= n:
        break
    tt = np.arange(e - s) / SR
    seg = np.zeros(e - s)
    for m in ch:
        for det in (-0.06, 0.06):
            ph = 2 * np.pi * midi(m + det) * tt
            seg += (2 * ((ph / (2 * np.pi)) % 1) - 1) * (0.5 if m < 50 else 0.28)   # saw
    env = np.minimum(tt / 0.35, 1) * np.minimum((e - s - np.arange(e - s)) / (0.3 * SR), 1)
    pad[s:e] += seg * env
pad = lowpass(pad, 900)

# soft sub kick on beats 1 and 3
kick = np.zeros(n)
kt = np.arange(int(0.45 * SR)) / SR
kshape = np.sin(2 * np.pi * (48 * kt + 60 * (1 - np.exp(-kt / 0.03)) * 0.03)) * np.exp(-kt / 0.16)
for b in np.arange(0, DUR, 2 * BEAT):
    i = int(b * SR)
    j = min(i + len(kshape), n)
    kick[i:j] += kshape[: j - i]

# closed hats on the off-beat eighths (filtered noise, very short)
hats = np.zeros(n)
ht = np.arange(int(0.05 * SR)) / SR
for b in np.arange(BEAT / 2, DUR, BEAT):
    i = int(b * SR)
    j = min(i + len(ht), n)
    nz = rng.standard_normal(j - i)
    nz = nz - lowpass(nz, 6000)                        # keep the top end
    hats[i:j] += nz * np.exp(-ht[: j - i] / 0.012)

# gentle pluck motif (A minor pentatonic), once per bar from bar 2
pluck = np.zeros(n)
motif = [69, 72, 76, 74]
for k in range(1, 6):
    for q, m in enumerate(motif):
        st = k * BAR + q * BEAT
        i = int(st * SR)
        if i >= n:
            break
        pt = np.arange(int(0.6 * SR)) / SR
        tone = (np.sin(2 * np.pi * midi(m) * pt) + 0.3 * np.sin(4 * np.pi * midi(m) * pt)) * np.exp(-pt / 0.22)
        j = min(i + len(tone), n)
        pluck[i:j] += tone[: j - i]

mix = 0.55 * pad / (np.abs(pad).max() + 1e-9) + 0.55 * kick + 0.06 * hats + 0.16 * pluck
fade_in = np.minimum(t / 0.6, 1)
mix *= fade_in
mix /= np.abs(mix).max() + 1e-9
mix *= 10 ** (-3 / 20)
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets", "intro_bed.wav")
with wave.open(out, "w") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((mix * 32767).astype(np.int16).tobytes())
print("ok", round(DUR, 2), "s")
