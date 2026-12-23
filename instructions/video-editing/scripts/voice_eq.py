"""Tune each voice toward a clear podcast-voice tone, by measurement.

Target = long-term average speech spectrum (per-Hz density, relative to 1 kHz) with broadcast polish:
sub-100 Hz boom cut, low-mids kept warm but not muddy, presence/air lifted a little.
Iterates: render an excerpt through the chain -> measure bands -> correct the EQ curve. Prints voice_fx chains.
usage: voice_eq.py [--hf-cap DB] [--no-denoise] <who>=<mic.wav>[@offset_s] ...   (paths relative to ep folder)
Bands from 4 kHz up may be lifted by up to --hf-cap dB (default 6); use 12 for a dull mic whose highs sit well
above its noise (Ep 4 Ahsan: -26 dB at 6 kHz, 36 dB over the floor). --no-denoise when the file is already
cleaned by voice_clean.py."""
import subprocess, sys, json, numpy as np
F = "tools/bin/ffmpeg"; SR = 48000
T_CENT = [60, 90, 125, 180, 250, 355, 500, 710, 1000, 1400, 2000, 2800, 4000, 5600, 8000, 11000]
#        LTASS-density-ish target (dB re 1 kHz), boom trimmed below 120 Hz, mud trimmed 300-600, presence +2
T_DB = [ -2,  6, 11, 13, 12, 10,  7,  3,  0, -3, -5, -6, -8, -11, -14, -19]
# third-octave bands (Ep 4: half-octave bands couldn't follow a dynamic mic's 3 kHz dip next to its 3.5-4 kHz peak)
CENT = [63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500]
TARGET = list(np.interp(np.log(CENT), np.log(T_CENT), T_DB))
HALF = 2 ** (1 / 6)
REF = [i for i, c in enumerate(CENT) if 355 <= c <= 2800]
DENOISE = "afftdn=nr=6:nf=-70"
HF_CAP = 6.0
TAIL = ("deesser=i=0.35:m=0.5:f=0.5,"
        "acompressor=threshold=-28dB:ratio=2.5:attack=8:release=180:makeup=4,alimiter=limit=0.9:level=false")
def chain(g):
    ge = ";".join(f"entry({f},{v:.2f})" for f, v in zip(CENT, g))
    return f"highpass=f=50,{DENOISE + ',' if DENOISE else ''}firequalizer=gain_entry='entry(20,-30);entry(35,-18);{ge};entry(16000,{g[-1]:.2f})':gain='cubic_interpolate(f)',{TAIL}"
def measure(f, ss, dur, ch=None):
    cmd = [F, "-v", "error", "-ss", str(ss), "-t", str(dur), "-i", f] + (["-af", ch] if ch else []) + ["-ac", "1", "-ar", str(SR), "-f", "f32le", "-"]
    x = np.frombuffer(subprocess.run(cmd, capture_output=True, check=True).stdout, np.float32)
    N = 4096; n = len(x) // N; fr = x[: n * N].reshape(n, N)
    lv = 20 * np.log10(np.sqrt((fr ** 2).mean(1)) + 1e-9)
    sel = (lv > np.percentile(lv, 55)) & (lv > -45)       # the person's own speech frames
    S = (np.abs(np.fft.rfft(fr[sel] * np.hanning(N), axis=1)) ** 2).mean(0); fq = np.fft.rfftfreq(N, 1 / SR)
    b = np.array([10 * np.log10(S[(fq >= c / HALF) & (fq < c * HALF)].mean() + 1e-20) for c in CENT])
    return b - b[REF].mean()           # broadband reference (355-2800 Hz): one dip can't skew it
if __name__ == "__main__":
    out = {}
    args = sys.argv[1:]
    if "--hf-cap" in args:
        i = args.index("--hf-cap"); HF_CAP = float(args[i + 1]); del args[i:i + 2]
    if "--no-denoise" in args:
        args.remove("--no-denoise"); DENOISE = ""
    for spec in args:
        who, f = spec.split("=", 1); ss = 300.0
        if "@" in f: f, ss = f.split("@"); ss = float(ss)
        g = np.zeros(len(CENT)); dur = 240
        before = measure(f, ss, dur)
        for it in range(4):
            m = measure(f, ss, dur, chain(g))
            tg = np.array(TARGET, float); tg -= tg[REF].mean()
            err = tg - m
            err = np.convolve(np.pad(err, 1, mode="edge"), [0.25, 0.5, 0.25], "valid")   # smooth: broad tone moves, no narrow swings
            g = g + 0.8 * err
            g = np.clip(g, -15, np.where(np.array(CENT) >= 4000, HF_CAP, 6.0))
            g[np.array(CENT) < 100] = np.minimum(g[np.array(CENT) < 100], 0)   # never lift rumble back up
        m = measure(f, ss, dur, chain(g))
        print(f"\n{who}: band      " + " ".join(f"{c:>6}" for c in CENT))
        print(f"{who}: before    " + " ".join(f"{v:6.1f}" for v in before))
        print(f"{who}: after     " + " ".join(f"{v:6.1f}" for v in m))
        tg = np.array(TARGET, float); tg -= tg[REF].mean(); print(f"{who}: target    " + " ".join(f"{v:6.1f}" for v in tg))
        print(f"{who}: eq gains  " + " ".join(f"{v:6.1f}" for v in g))
        out[who] = chain(g)
    json.dump(out, open("edit/work/voice_eq_chains.json", "w"), indent=1)
    print("\nwrote edit/work/voice_eq_chains.json")
