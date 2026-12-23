"""Face track of each camera file (Apple Vision, 5 frames/s), for the Shorts' full-screen crop to follow the face.

usage (from the episode folder):  tools/venv/bin/python edit/facetrack.py [cam_ahsan cam_omar ...]
Needs tools/bin/facetrack, built once with:  xcrun swiftc -O edit/facetrack.swift -o tools/bin/facetrack
Writes edit/work/facetrack_<cam>.json: {"fps", "w", "h", "cx", "cy", "fw", "fh"} per frame of the FILE's own clock
(frame i = i / fps s into the file), unflipped, normalised 0..1 (y from the top), null where no face was found."""
import glob, json, os, subprocess, sys
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FF, FT = os.path.join(P, "tools/bin/ffmpeg"), os.path.join(P, "tools/bin/facetrack")
SRC, WORK = os.path.join(P, "edit/work/src"), os.path.join(P, "edit/work")
FPS, TW = 5, 640


def size(f):
    import re
    r = subprocess.run([FF, "-hide_banner", "-i", f], capture_output=True, text=True)
    w, h = map(int, re.search(r"Video:.*?, (\d{2,5})x(\d{2,5})", r.stderr).groups())
    return TW, int(round(TW * h / w / 2)) * 2


def track(name):
    f = os.path.join(SRC, f"{name}.mp4")
    out = os.path.join(WORK, f"facetrack_{name}.json")
    if os.path.exists(out) and os.path.getmtime(out) > os.path.getmtime(f):
        print(name, "up to date"); return
    w, h = size(f)
    ff = subprocess.Popen([FF, "-v", "error", "-i", f, "-an", "-vf", f"fps={FPS},scale={w}:{h}", "-f", "rawvideo", "-pix_fmt", "gray", "-"],
                          stdout=subprocess.PIPE)
    r = subprocess.run([FT, str(w), str(h), str(FPS)], stdin=ff.stdout, capture_output=True, text=True, check=True)
    ff.wait()
    cols = {"cx": [], "cy": [], "fw": [], "fh": []}
    for line in r.stdout.split("\n"):
        p = line.split()
        if len(p) == 6:
            for k, v in zip(cols, p[1:5]): cols[k].append(round(float(v), 4))
        elif len(p) == 2:
            for k in cols: cols[k].append(None)
    json.dump({"fps": FPS, "w": w, "h": h, **cols}, open(out, "w"))
    n = len(cols["cx"]); hit = sum(c is not None for c in cols["cx"])
    print(f"{name}: {n} frames ({n / FPS / 60:.1f} min), face found in {hit / max(n, 1):.0%} -> {out}")


if __name__ == "__main__":
    names = sys.argv[1:] or sorted(os.path.basename(x)[:-4] for x in glob.glob(os.path.join(SRC, "cam_*.mp4")))
    for nm in names:
        track(nm)
