"""Clean each raw mic for the MIX (detection keeps using the episode.json mics): STFT noise reduction against a
measured noise floor (MMSE log-spectral amplitude gain, decision-directed SNR, capped attenuation) and then a
gentle downward expander. No hard gate: pauses keep a low, steady room tone instead of chopping on and off
(Ep 4: the keyed gate on Omar's raw mic shut 673 times in 3 minutes and swallowed Ahsan's soft word endings).
Output is sample-aligned with the input, 48 kHz 24-bit PCM.

usage (episode folder, whisper-env python for scipy):
  tools/whisper-env/bin/python edit/voice_clean.py <who>=<raw.wav>[,floor_db][,expand_db] ...
  e.g.  ahsan="ep 4 (2026-12-20)/Ahsan - Mic (raw).wav",-9,-8  omar="ep 4 (2026-12-20)/omar - Mic (raw).wav",-18,-10
writes edit/work/src/<who>_clean.wav and prints before/after noise floor and speech-band change."""
import os, subprocess, sys, wave
import numpy as np
from scipy.special import exp1

FF = "tools/bin/ffmpeg"
SR, N, HOP = 48000, 2048, 512
ALPHA, XI_MIN = 0.98, 10 ** (-25 / 10)


def load(path):
    r = subprocess.run([FF, "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True)
    return np.frombuffer(r.stdout, np.float32).copy()


def write24(path, x):
    q = np.clip(np.round(x * (2 ** 23 - 1)), -(2 ** 23), 2 ** 23 - 1).astype(np.int32)
    b = np.empty((len(q), 3), np.uint8)
    b[:, 0], b[:, 1], b[:, 2] = q & 255, (q >> 8) & 255, (q >> 16) & 255
    with wave.open(path, "wb") as w:          # plain PCM fmt tag (build.py's reader rejects WAVE_FORMAT_EXTENSIBLE)
        w.setnchannels(1)
        w.setsampwidth(3)
        w.setframerate(SR)
        w.writeframes(b.tobytes())


def frame_db(x, h=480):
    n = len(x) // h
    return 20 * np.log10(np.sqrt((x[: n * h].reshape(n, h) ** 2).mean(1)) + 1e-12)


def denoise(x, floor_db):
    win = np.sqrt(np.hanning(N + 1)[:N]).astype(np.float32)          # sqrt-Hann analysis + synthesis (sum = 2 at 75 %)
    xp = np.pad(x, (N, N + HOP))
    T = (len(xp) - N) // HOP + 1
    frames = np.lib.stride_tricks.sliding_window_view(xp, N)[::HOP][:T]
    fq = np.fft.rfftfreq(N, 1 / SR)
    band = (fq > 300) & (fq < 4000)
    # pass 1: per-frame speech-band energy + noise spectrum from the quietest frames of each 60 s block
    E = np.empty(T, np.float32)
    CH = 20000
    for a in range(0, T, CH):
        P = np.abs(np.fft.rfft(frames[a:a + CH] * win, axis=1)) ** 2
        E[a:a + CH] = 10 * np.log10(P[:, band].sum(1) + 1e-20)
    blk = int(60 * SR / HOP)
    nb = -(-T // blk)
    lam_b = np.zeros((nb, len(fq)), np.float64)
    for i in range(nb):
        a, b = i * blk, min((i + 1) * blk, T)
        q = np.where(E[a:b] <= np.percentile(E[a:b], 10))[0] + a
        lam_b[i] = (np.abs(np.fft.rfft(frames[q] * win, axis=1)) ** 2).mean(0)
    glob = np.median(lam_b, 0)
    lam_b = np.minimum(np.array([np.median(lam_b[max(i - 2, 0): i + 3], 0) for i in range(nb)]), 1.5 * glob)  # robust, never far above the usual floor
    # pass 2: MMSE-LSA gain with decision-directed a-priori SNR, frame by frame
    gmin = 10 ** (floor_db / 20)
    out = np.zeros(len(xp), np.float32)
    prev = np.zeros(len(fq))
    for a in range(0, T, CH):
        X = np.fft.rfft(frames[a:a + CH] * win, axis=1)
        P = np.abs(X) ** 2
        G = np.empty(P.shape, np.float32)
        for j in range(len(P)):
            t = a + j
            lam = lam_b[min(t // blk, nb - 1)] + 1e-20
            g_ = np.clip(P[j] / lam, 1e-3, 1e4)
            xi = np.maximum(ALPHA * prev / lam + (1 - ALPHA) * np.maximum(g_ - 1, 0), XI_MIN)
            v = xi * g_ / (1 + xi)
            gain = np.clip(xi / (1 + xi) * np.exp(0.5 * exp1(np.maximum(v, 1e-8))), gmin, 1.0)
            prev = gain ** 2 * P[j]
            G[j] = gain
        G[:, 1:-1] = 0.25 * G[:, :-2] + 0.5 * G[:, 1:-1] + 0.25 * G[:, 2:]     # soften across frequency: no musical noise
        Y = np.fft.irfft(X * G, N, axis=1).astype(np.float32) * win
        for j in range(len(Y)):
            s = (a + j) * HOP
            out[s:s + N] += Y[j]
    return out[N: N + len(x)] / 2.0


def expand(x, range_db):
    """Gentle downward expander (1:2 below a threshold 30 dB under the speech level, at most range_db),
    fast to open, slow to close with a hold, so word tails and soft syllables are never chopped."""
    h = 480
    lv = frame_db(x, h)
    speech = np.median(lv[lv > np.percentile(lv, 20) + 20])
    thr = speech - 30
    gr = np.clip(lv - thr, range_db, 0.0)                 # dB, <= 0 below the threshold
    hold, look = int(0.15 * SR / h), 2                    # stay open 150 ms after speech, open 20 ms before it
    gr = np.lib.stride_tricks.sliding_window_view(np.pad(gr, (hold, look), mode="edge"), hold + look + 1).max(1)
    sm = np.empty_like(gr)
    acc = gr[0]
    a_open, a_close = np.exp(-1 / (0.005 * SR / h)), np.exp(-1 / (0.15 * SR / h))
    for i, g in enumerate(gr):
        c = a_open if g > acc else a_close
        acc = c * acc + (1 - c) * g
        sm[i] = acc
    t = (np.arange(len(sm)) + 0.5) * h
    gain = 10 ** (np.interp(np.arange(len(x)), t, sm) / 20)
    return (x * gain).astype(np.float32), speech, thr


def report(name, x, y):
    lx, ly = frame_db(x), frame_db(y)
    q = lx <= np.percentile(lx, 10)
    s = lx > np.percentile(lx, 60)
    print(f"  {name}: pauses {np.median(lx[q]):6.1f} -> {np.median(ly[q]):6.1f} dB   speech {np.median(lx[s]):6.1f} -> {np.median(ly[s]):6.1f} dB")


if __name__ == "__main__":
    os.makedirs("edit/work/src", exist_ok=True)
    for spec in sys.argv[1:]:
        who, rest = spec.split("=", 1)
        parts = rest.split(",")
        path = parts[0]
        floor_db = float(parts[1]) if len(parts) > 1 else -12.0
        exp_db = float(parts[2]) if len(parts) > 2 else -8.0
        print(f"{who}: {path}  noise reduction up to {floor_db} dB, expander up to {exp_db} dB", flush=True)
        x = load(path)
        y = denoise(x, floor_db)
        report("after noise reduction", x, y)
        z, speech, thr = expand(y, exp_db)
        report("after expander      ", x, z)
        peak = np.abs(z).max()
        if peak > 0.99:
            z *= 0.99 / peak
        dst = f"edit/work/src/{who}_clean.wav"
        write24(dst, z)
        print(f"  wrote {dst} ({len(z) / SR:.2f} s, same length as the raw file)", flush=True)
