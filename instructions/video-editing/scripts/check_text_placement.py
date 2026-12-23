"""Check where the full-screen Shorts put their text. Run from the episode folder after a render with
`SHORTS_MODE=full TEXT_LOG=edit/work/text_log.jsonl shorts.py` (clear the log before each render).

Per Short it prints: caption parts that sit over a face box for longer than 0.05 s (should be 0), labels that had
no room in a shot and sat it out, and labels that went over a forehead (the last resort, never down to the eyes:
look at each of those frames).
usage: python check_text_placement.py [edit/work/text_log.jsonl] [edit/work/build]"""
import json
import re
import sys

log = sys.argv[1] if len(sys.argv) > 1 else "edit/work/text_log.jsonl"
bld = sys.argv[2] if len(sys.argv) > 2 else "edit/work/build"
CAP_H, LABEL_H = 92, 60
lines = [json.loads(l) for l in open(log) if l.strip()]
rows = [r for r in lines if "out" in r]
shorts = {r["short"]: r for r in lines if "win" in r}


def sec(t):
    h, m, x = t.split(":")
    return int(h) * 3600 + int(m) * 60 + float(x)


def on_face(y, h, zones):
    return any(y < fb and y + h > ft for ft, fb in zones)


for sid, w in shorts.items():
    rs = sorted([r for r in rows if r["short"] == sid], key=lambda r: r["out"])
    ends = w["ends"]
    parts, over = 0, []
    for l in open(f"{bld}/short_{sid}_full.ass").read().split("\n"):
        if not (l.startswith("Dialogue: 0,") and ",Cap," in l):
            continue
        f = l.split(",", 9)
        m = re.search(r"\\pos\(\d+,(\d+)\)", f[9])
        if not m:
            continue
        a, b, y = sec(f[1]), sec(f[2]), int(m.group(1))
        for i, r in enumerate(rs):
            ov = min(b, ends[i]) - max(a, r["out"])
            if ov > 0.001:
                parts += 1
                if ov > 0.05 and on_face(y, CAP_H, r["zones"][0]):
                    over.append((round(max(a, r["out"]), 2), round(ov, 2), re.sub(r"\{[^}]*\}", "", f[9])))
    missing = [(gi, round(r["out"], 2)) for gi, (a, b) in w["win"].items() for i, r in enumerate(rs)
               if r["out"] < b - 0.05 and ends[i] > a + 0.05 and gi not in r["gfx"]]
    forehead = [(gi, round(r["out"], 2)) for r in rs for gi, (y, fit) in r["gfx"].items()
                if on_face(y, LABEL_H, r["zones"][0])]
    print(f"{sid:16s} caption parts {parts:3d}, over a face: {len(over)} {over[:3]}; "
          f"labels that sat a shot out: {len(missing)} {missing[:4]}; labels over a forehead: {len(forehead)} {forehead[:8]}")
