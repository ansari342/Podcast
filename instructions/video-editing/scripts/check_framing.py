"""Face framing in rendered Shorts (Apple Vision via tools/bin/facetrack, 4 frames/s): lists where the face box
crosses a side edge ("cut") or no face is found ("missing"), in runs of 0.5 s or more. Then look at those frames.
usage (from the episode folder):  tools/venv/bin/python edit/check_framing.py output/shorts 810 output/shorts/full-screen 0
(pairs of <folder> <top of the video in px>: 810 for the band layout, 0 for full-screen)"""
import glob, os, subprocess, sys
FF, FT = os.path.abspath("tools/bin/ffmpeg"), os.path.abspath("tools/bin/facetrack")
args = sys.argv[1:]
for d, top in zip(args[::2], map(int, args[1::2])):
    print("==", d)
    for f in sorted(glob.glob(os.path.join(d, "Short *.mp4"))):
        h = int(round((1920 - top) / 1920 * 960 / 2)) * 2
        ff = subprocess.Popen([FF, "-v", "error", "-i", f, "-vf", f"fps=4,crop=1080:{1920 - top}:0:{top},scale=540:{h}",
                               "-f", "rawvideo", "-pix_fmt", "gray", "-"], stdout=subprocess.PIPE)
        r = subprocess.run([FT, "540", str(h), "4"], stdin=ff.stdout, capture_output=True, text=True)
        ff.wait()
        rows = [l.split() for l in r.stdout.strip().split("\n") if l]
        bad, cut, miss = [], 0, 0
        for p in rows:
            t = float(p[0])
            if len(p) < 6:
                bad.append((t, "missing")); miss += 1
            elif float(p[1]) - float(p[3]) / 2 < 0 or float(p[1]) + float(p[3]) / 2 > 1:
                bad.append((t, "cut")); cut += 1
        runs, cur = [], None
        for t, why in bad:
            if cur and t - cur[1] <= 0.5:
                cur[1] = t; cur[2].add(why)
            else:
                cur = [t, t, {why}]; runs.append(cur)
        runs = [x for x in runs if x[1] - x[0] >= 0.5]
        n = max(len(rows), 1)
        print(f"  {os.path.basename(f)[:44]:44s} face cut {cut / n:4.0%}  missing {miss / n:4.0%} | " +
              (", ".join(f"{a:.1f}-{b:.1f}s {'/'.join(sorted(w))}" for a, b, w in runs) or "ok"))
