"""Which words the mix mutes/ducks (run before rendering; Ep 2 landed at ~60 of 3,600 words).
Run from the episode folder: tools/venv/bin/python edit/muted_words_report.py [min_words]"""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__))))
import build as B, numpy as np
act = B.build_activity(); B.overlap_winners(act)
for p in B.PEOPLE:
    B.EDB[p] = B.wav_energy_db(os.path.join(B.SCR, "a16", B.TRACK[p] + ".wav"), B.MIC_OFF[p]) + B.CFG.get("mic_level_db", {}).get(p, 0)
B.compute_duck(act)
rngs = [(r[0], r[1]) for s in B.EDL["sections"] for r in s["ranges"]]
inr = lambda t: any(a <= t < b for a, b in rngs)
W = [w for w in B.WORDS if inr(w["start"])]
sp = lambda w: w["speaker"].rstrip("*").lower()
explicit = lambda w: any(m["who"] == sp(w) and m["from"] <= w["start"] < m["to"] for m in B.EDL.get("mute", []))
muted = [w for w in W if B.DUCK[sp(w)][int((w["start"] + w["end"]) / 2 / B.STEP)] < 0.5 or explicit(w)]
print("words in edit:", len(W), "muted:", len(muted), "(explicit mutes:", sum(explicit(w) for w in muted), ")")
um = [w for w in W if w not in muted]
utt = []
for w in muted:
    t = (w.get("word") or w.get("text")).strip()
    if utt and utt[-1][0] == sp(w) and w["start"] - utt[-1][2] < 0.7:
        utt[-1][2] = w["end"]; utt[-1][3].append(t)
    else:
        utt.append([sp(w), w["start"], w["end"], [t]])
solo, mn = 0, int(sys.argv[1]) if len(sys.argv) > 1 else 3
for u in utt:
    over = any(x["start"] < u[2] + 0.3 and x["end"] > u[1] - 0.3 for x in um)
    if not over:
        solo += len(u[3])
    if len(u[3]) >= mn:
        print(f"{u[1]:7.1f} {u[0]:5} {'(alone)' if not over else '       '} {' '.join(u[3])}")
print("muted words with nobody else talking:", solo)
