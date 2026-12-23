"""Post-render checks on the episode: long silences (mapped back to the episode clock through plan.json),
black frames and frozen video. Run from the episode folder: tools/venv/bin/python edit/check_render.py [video]"""
import json, os, re, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(HERE)
FF = os.path.join(PROJ, "tools", "bin", "ffmpeg")
CFG = json.load(open(os.path.join(HERE, "episode.json")))
video = sys.argv[1] if len(sys.argv) > 1 else os.path.join(PROJ, "output", CFG.get("name", "Episode") + ".mp4")
P = json.load(open(os.path.join(HERE, "work", "build", "plan.json")))["pieces"]
FPS = 30

def where(t):
    for p in P:
        if p["out"] <= t < p["out"] + p["frames"] / FPS:
            ep = f'{p["ep"] + (t - p["out"]):.2f}' if p.get("ep") is not None else "-"
            return f'{p["section"]}/{p["layout"]} ep {ep}'
    return "?"

def run(af=None, vf=None):
    cmd = [FF, "-hide_banner", "-nostats", "-i", video]
    cmd += (["-af", af, "-vn"] if af else ["-vf", vf, "-an"]) + ["-f", "null", "-"]
    return subprocess.run(cmd, capture_output=True, text=True).stderr

s = run(af="silencedetect=n=-38dB:d=0.5")
sil = [(float(a), float(b)) for a, b in re.findall(r"silence_start: ([\d.]+).*?silence_end: ([\d.]+)", s, re.S)]
print(f"silences >0.5 s at -38 dB: {len(sil)}")
for a, b in sil:
    print(f"   {a:8.2f}-{b:8.2f} ({b - a:.2f}s)  {where(a)}")
s = run(vf="blackdetect=d=0.3:pix_th=0.08")
blk = re.findall(r"black_start:([\d.]+) black_end:([\d.]+)", s)
print(f"black stretches >0.3 s: {len(blk)}")
for a, b in blk:
    print(f"   {float(a):8.2f}-{float(b):8.2f}  {where(float(a))}")
s = run(vf="scale=480:-2,freezedetect=n=0.002:d=1.0")
fr = re.findall(r"freeze_start: ([\d.]+).*?freeze_end: ([\d.]+)", s, re.S)
print(f"frozen video >1 s: {len(fr)}")
for a, b in fr:
    print(f"   {float(a):8.2f}-{float(b):8.2f} ({float(b) - float(a):.2f}s)  {where(float(a))}")
