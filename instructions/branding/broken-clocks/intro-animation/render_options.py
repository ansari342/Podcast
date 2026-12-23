"""Render intro2.html once per music option, each retimed to its track.

Each option: (name, music file, clip start in seconds, step length in seconds).
The step comes from analyze_tracks.py; the start puts the boing on the track's drop.

Usage: python3 render_options.py <scratch_dir> <ffmpeg>
Writes options/intro-<name>.mp4 next to this script.
"""
import math, os, struct, subprocess, sys, wave
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
SCRATCH, FFMPEG = sys.argv[1], sys.argv[2]
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", "..", ".."))   # "Podcast Full"
OLD = os.path.join(ROOT, "podcast old")
OPTIONS = [
    ("zayed-al-wafa-nasheed", os.path.join(ROOT, "ep 1", "audio", "zayed-al-wafa-nasheed-remix.mp3"), 7.732, 0.1741),
    ("getaway-powder",        os.path.join(OLD, "Getaway Powder - DJ Freedem.mp3"),          53.675, 0.2206),
    ("turtle-time",           os.path.join(OLD, "Turtle Time - Verified Picasso.mp3"),       10.564, 0.1945),
    ("welcome",               os.path.join(OLD, "Welcome - Anno Domini Beats.mp3"),          52.698, 0.2283),
    ("like-that",             os.path.join(OLD, "Like That - Anno Domini Beats.mp3"),        32.108, 0.2012),
]
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
FPS, SECONDS, SR = 30, 5, 44100
OUT = os.path.join(HERE, "options")
os.makedirs(OUT, exist_ok=True)

def timeline(step):
    walk_end = 8 * step
    boing = walk_end + 1.2 * step
    bells = boing + 0.38
    scoot = bells + 0.35
    idle = scoot + 3 * step + 0.5 * step
    return boing, bells, idle + 0.45

def sfx(path, step):
    boing, bells, tock = timeline(step)
    buf = [0.0] * (SR * SECONDS)
    def add(start, dur, fn, gain):
        s = int(start * SR)
        for k in range(int(dur * SR)):
            if s + k < len(buf):
                buf[s + k] += gain * fn(k / SR)
    add(boing, 0.55, lambda x: math.sin(2 * math.pi * (160 * x + 9 * math.sin(2 * math.pi * 11 * x) * math.exp(-x * 3)))
        * math.exp(-x * 5), 0.6)
    add(bells, 0.35, lambda x: (math.sin(2 * math.pi * 1250 * x) + math.sin(2 * math.pi * 1660 * x))
        * (0.5 + 0.5 * math.sin(2 * math.pi * 28 * x)) * math.exp(-x * 4), 0.15)
    add(tock, 0.08, lambda x: math.sin(2 * math.pi * 900 * x) * math.exp(-x * 90), 0.35)
    with wave.open(path, "w") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, v)) * 32000)) for v in buf))

for name, music, start, step in OPTIONS:
    frames = os.path.join(SCRATCH, "frames-" + name)
    os.makedirs(frames, exist_ok=True)
    def render(i):
        out = os.path.join(frames, f"{i:04d}.png")
        subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                        f"--user-data-dir={SCRATCH}/profile-{i % 6}", "--virtual-time-budget=2500",
                        "--force-device-scale-factor=2", "--window-size=960,540", f"--screenshot={out}",
                        f"file://{HERE}/intro2.html#t={i / FPS:.4f}&step={step}"],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return os.path.exists(out)
    with ThreadPoolExecutor(6) as ex:
        n = sum(ex.map(render, range(FPS * SECONDS)))
    wav = os.path.join(SCRATCH, name + "-sfx.wav")
    sfx(wav, step)
    out = os.path.join(OUT, f"intro-{name}.mp4")
    subprocess.run([FFMPEG, "-loglevel", "error", "-y", "-framerate", str(FPS),
                    "-i", os.path.join(frames, "%04d.png"),
                    "-ss", str(start), "-t", str(SECONDS), "-i", music, "-i", wav,
                    "-filter_complex",
                    "[1:a]afade=t=in:st=0:d=0.05,afade=t=out:st=4.35:d=0.65,volume=0.85[m];"
                    "[2:a]aformat=channel_layouts=stereo[s];"
                    "[m][s]amix=inputs=2:normalize=0,alimiter=limit=0.95[a]",
                    "-map", "0:v", "-map", "[a]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16",
                    "-preset", "slow", "-c:a", "aac", "-b:a", "192k", "-t", str(SECONDS),
                    "-movflags", "+faststart", out], check=True)
    print(f"{name}: {n}/150 frames -> {out}", flush=True)
