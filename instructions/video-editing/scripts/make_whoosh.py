"""Synthesise a clean 'swipe' whoosh (edit/assets/whoosh.wav): pink noise through a band-pass that sweeps up
and back down (a pass-by), smooth swell-and-release envelope, a little air on top. Replace the file with any
recorded whoosh you prefer - build.py just plays edit/assets/whoosh.wav at each swipe."""
import os, wave
import numpy as np

SR, DUR = 48000, 0.75
rng = np.random.default_rng(3)
n = int(SR * DUR)
w = rng.standard_normal(n + 4096)
# pink-ish noise (1/f) via spectral shaping
W = np.fft.rfft(w)
f = np.fft.rfftfreq(len(w), 1 / SR)
W /= np.sqrt(np.maximum(f, 20))
x = np.fft.irfft(W)[:n]
# time-varying band-pass by STFT overlap-add
hop, win = 256, 1024
han = np.hanning(win)
out = np.zeros(n + win)
fr = np.fft.rfftfreq(win, 1 / SR)
for i in range(0, n - win, hop):
    t = (i + win / 2) / SR / DUR                      # 0..1
    c = 350 * (9 ** np.sin(np.pi * min(t / 0.85, 1)))  # 350 Hz -> ~3.1 kHz -> back down
    bw = 0.55 + 0.35 * np.sin(np.pi * t)               # octaves
    g = np.exp(-0.5 * (np.log2(np.maximum(fr, 1) / c) / bw) ** 2) + 0.06 * (fr > 5000)
    seg = np.fft.irfft(np.fft.rfft(x[i:i + win] * han) * g)
    out[i:i + win] += seg * han
y = out[:n]
t = np.arange(n) / SR / DUR
env = np.where(t < 0.42, (t / 0.42) ** 2.2, np.exp(-((t - 0.42) / 0.16) ** 2))
y *= env
y /= np.abs(y).max() + 1e-9
y *= 10 ** (-3 / 20)
os.makedirs(os.path.join(os.path.dirname(__file__), "assets"), exist_ok=True)
with wave.open(os.path.join(os.path.dirname(__file__), "assets", "whoosh.wav"), "w") as wf:
    wf.setnchannels(1); wf.setsampwidth(2); wf.setframerate(SR)
    wf.writeframes((y * 32767).astype(np.int16).tobytes())
print("ok")
