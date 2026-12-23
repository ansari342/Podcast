"""Snap range edges to real speech on a person's mic (Whisper word times smear).
Usage (episode folder): tools/venv/bin/python edit/edges.py who:start:end [...]
start -> first voiced 10 ms frame in [start-0.35, start+0.35] minus 0.04 s
end   -> last voiced frame in [end-0.4, end+0.5] plus 0.15 s (stops before the next voiced run if there's a >0.25 s gap)
Also reports the loudest other-mic level inside the snapped range (crosstalk check)."""
import wave, json, sys, os
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
EP = json.load(open(os.path.join(HERE, "episode.json")))
_C = {}
def db_track(who):
    if who in _C:
        return _C[who]
    w = wave.open(os.path.join(HERE, "work", "a16", f"{who}.wav")); sr = w.getframerate()
    x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    x *= 10 ** (EP.get("mic_level_db", {}).get(who, 0) / 20)
    N = sr // 100; n = len(x) // N
    d = 20 * np.log10(np.sqrt((x[:n * N].reshape(n, N) ** 2).mean(1)) + 1e-9)
    _C[who] = (d, EP["mic_off"][who])
    return _C[who]
def at(who, t):
    d, off = db_track(who)
    i = int(round((t - off) * 100))
    return d[max(i, 0):]
THR = -45
def snap(who, s, e):
    d, off = db_track(who)
    i0 = int(round((s - 0.35 - off) * 100)); i1 = int(round((s + 0.35 - off) * 100))
    v = np.where(d[i0:i1] > THR)[0]
    ns = (i0 + v[0]) / 100 + off - 0.04 if len(v) else s
    j0 = int(round((e - 0.4 - off) * 100)); j1 = int(round((e + 0.5 - off) * 100))
    seg = d[j0:j1] > THR
    last = None
    k = 0
    while k < len(seg):
        if seg[k]:
            last = k
            k += 1
        else:
            g = k
            while g < len(seg) and not seg[g]:
                g += 1
            if last is not None and (g - k) > 25 and (j0 + k) / 100 + off > e:
                break
            k = g
    ne = (j0 + last) / 100 + off + 0.15 if last is not None else e
    return round(ns, 2), round(ne, 2)
for spec in sys.argv[1:]:
    who, s, e = spec.split(":"); s, e = float(s), float(e)
    ns, ne = snap(who, s, e)
    others = [p for p in EP["people"] if p != who]
    xt = []
    for o in others:
        d, off = db_track(o)
        a, b = int(round((ns - off) * 100)), int(round((ne - off) * 100))
        xt.append(f"{o} max {d[a:b].max():.0f} dB")
    print(f"{who:6s} {s:8.2f}-{e:8.2f} -> [{ns}, {ne}]   ({', '.join(xt)})")
