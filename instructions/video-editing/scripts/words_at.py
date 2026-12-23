"""Print transcript words in a time window: tools/venv/bin/python edit/words_at.py 80 90"""
import json, sys, os
W = json.load(open(os.path.join(os.path.dirname(__file__), "..", "transcripts", "words.json")))["words"]
a, b = float(sys.argv[1]), float(sys.argv[2])
line, cur = [], None
for w in W:
    if a <= w["start"] < b:
        sp = w["speaker"][:2]
        if sp != cur:
            if line: print(" ".join(line))
            line, cur = [f"{sp}:"], sp
        line.append(f'{w["text"]}@{w["start"]:.2f}-{w["end"]:.2f}')
if line: print(" ".join(line))
