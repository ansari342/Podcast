"""How much of each graphic's window is actually on screen (person-bound badges vanish when the shot
cuts away from that person). Run after build.py --plan-only: tools/venv/bin/python edit/gfx_coverage.py"""
import json, os
HERE = os.path.dirname(os.path.abspath(__file__))
E = json.load(open(os.path.join(HERE, "edl.json")))
P = [p for p in json.load(open(os.path.join(HERE, "work", "build", "plan.json")))["pieces"] if p.get("ep") is not None]
FPS = 30
for n, g in enumerate(E["graphics"]):
    png = f"g{n}.png"
    tot = vis = 0.0
    shots = []
    for p in P:
        a, b = p["ep"], p["ep"] + p["frames"] / FPS
        lo, hi = max(a, g["from"]), min(b, g["to"])
        if hi <= lo or p["layout"] in ("swipe", "clip", "scorecard"):
            continue
        tot += hi - lo
        if any(o["png"].endswith("/" + png) for o in p["overlays"]):
            vis += hi - lo
        else:
            shots.append(f'{p["layout"]}:{"+".join(x[:2] for x in p["people"])}@{a:.1f}')
    if tot and vis / tot < 0.9:
        print(f'{n:3d} {g["type"]:9s} {g.get("who", ""):6s} {g["from"]:7.1f}-{g["to"]:7.1f} on screen {vis:4.1f}/{tot:4.1f}s  '
              f'{str(g.get("text", g.get("rows", "")))[:40]!r}  missing in: {" ".join(shots[:6])}')
print("checked", len(E["graphics"]), "graphics")
