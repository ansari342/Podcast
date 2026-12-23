"""For each track: estimate tempo, pick a walking step length, and find the
strongest drop (biggest jump in loudness), snapped to the nearest kick.
Prints JSON lines: {"file", "bpm", "step", "drop", "start", "contrast"}.
start = drop - boing_time(step), so the boing in intro2.html lands on the drop.

Usage: <python-with-numpy> analyze_tracks.py <ffmpeg> <track> [<track> ...]
"""
import json, subprocess, sys
import numpy as np

FF = sys.argv[1]
SR, FR, H = 22050, 1024, 256

def load(path):
    raw = subprocess.run([FF, "-loglevel", "error", "-i", path, "-ac", "1", "-ar", str(SR),
                          "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32)

for path in sys.argv[2:]:
    x = load(path)
    m = (len(x) - FR) // H
    win = np.hanning(FR)
    spec = np.abs(np.fft.rfft(np.stack([x[i * H:i * H + FR] * win for i in range(m)]), axis=1))
    low = spec[:, 1:12].sum(1)
    flux = np.maximum(0, np.diff(np.log1p(low * 10)))
    fps = SR / H
    f0 = flux - flux.mean()
    ac = np.correlate(f0, f0, "full")[len(f0) - 1:]
    lag = np.arange(len(ac)) / fps
    with np.errstate(divide="ignore"):
        bpm_axis = 60 / lag
    ok = (bpm_axis > 70) & (bpm_axis < 180)
    bpm = float(bpm_axis[np.argmax(np.where(ok, ac, -np.inf))])
    beat = 60 / bpm
    step = min((beat * k for k in (0.25, 1 / 3, 0.5, 1.0)), key=lambda s: abs(s - 0.215))
    boing = 8 * step + 1.2 * step

    hop = int(SR * 0.05)
    n = len(x) // hop
    rms = np.sqrt((x[:n * hop].reshape(n, hop) ** 2).mean(1))
    k = 40
    best, drop = -1, None
    for i in range(k + int(boing / 0.05) + 1, n - k - int(4 / 0.05)):   # room for the clip
        c = rms[i:i + k].mean() - rms[i - k:i].mean()
        if c > best:
            best, drop = c, i * 0.05
    # snap to the strongest low-end onset within 0.25 s
    i0 = int(drop * fps)
    lo, hi = max(1, i0 - int(0.25 * fps)), min(len(flux) - 1, i0 + int(0.25 * fps))
    drop = (lo + int(np.argmax(flux[lo:hi]))) / fps
    print(json.dumps({"file": path, "bpm": round(bpm, 1), "step": round(step, 4),
                      "drop": round(drop, 3), "start": round(drop - boing, 3),
                      "contrast": round(float(best), 3), "length": round(len(x) / SR, 1)}))
