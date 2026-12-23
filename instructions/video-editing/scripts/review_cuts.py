"""Read the cut as a viewer: kept text per range, and what each cut gap removes.
Run: tools/venv/bin/python edit/review_cuts.py [section_id]"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
E = json.load(open(os.path.join(HERE, "edl.json")))
W = json.load(open(os.path.join(HERE, "..", "transcripts", "words.json")))["words"]
mutes = E.get("mute", [])
def muted(w):
    who = w["speaker"].rstrip("*").lower()
    return any(m["who"] == who and m["from"] <= w["start"] < m["to"] for m in mutes)
def text(a, b, mark_mute=True):
    out, cur = [], None
    for w in W:
        if a <= w["start"] < b:
            sp = w["speaker"][:2]
            t = w["text"]
            if mark_mute and muted(w):
                t = "~" + t
            if sp != cur:
                out.append(f"\n      {sp}: ")
                cur = sp
            out.append(t + " ")
    return "".join(out)
only = sys.argv[1] if len(sys.argv) > 1 else None
for s in E["sections"]:
    if only and s["id"] != only:
        continue
    print(f"\n===== {s['id']} ({s['chapter']})")
    prev = None
    for r in s["ranges"]:
        a, b = r[0], r[1]
        if prev is not None and a - prev > 1.0:
            print(f"   --- CUT {prev:.1f}-{a:.1f} ({a - prev:.1f}s):{text(prev, a, False)}")
        print(f"   KEEP {a:.2f}-{b:.2f}{' exact' if len(r) > 2 else ''}:{text(a, b)}")
        prev = b
