"""Render intro2.html (walk-cycle version) to a 5-second 1920x1080 MP4 with music.

Music: ../../../audio/mawlaya-trap-remix.mp3 from 1:51.98, so the steps land on
half-beats (~143.7 BPM) and the boing hits the drop. A few sound effects (boing,
alarm bell, last tock) are synthesized and mixed in under the music.

Usage: python3 render2.py <frames_dir> <ffmpeg_path>
"""
import math, os, struct, subprocess, sys, wave
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
FRAMES, FFMPEG = sys.argv[1], sys.argv[2]
MUSIC = os.path.normpath(os.path.join(HERE, "..", "..", "..", "audio", "mawlaya-trap-remix.mp3"))
MUSIC_START = 111.98
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
FPS, SECONDS = 30, 5
os.makedirs(FRAMES, exist_ok=True)

def render(i):
    out = os.path.join(FRAMES, f"{i:04d}.png")
    subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                    f"--user-data-dir={FRAMES}-profile-{i % 6}", "--virtual-time-budget=2500",
                    "--force-device-scale-factor=2", "--window-size=960,540",
                    f"--screenshot={out}", f"file://{HERE}/intro2.html#t={i / FPS:.4f}"],
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return os.path.exists(out)

with ThreadPoolExecutor(6) as ex:
    ok = list(ex.map(render, range(FPS * SECONDS)))
print("frames rendered:", sum(ok), "/", len(ok))

SR = 44100
buf = [0.0] * (SR * SECONDS)
def add(start, dur, fn, gain):
    s = int(start * SR)
    for k in range(int(dur * SR)):
        if s + k < len(buf):
            buf[s + k] += gain * fn(k / SR)
add(1.92, 0.55, lambda x: math.sin(2 * math.pi * (160 * x + 9 * math.sin(2 * math.pi * 11 * x) * math.exp(-x * 3)))
    * math.exp(-x * 5), 0.6)                                                   # boing on the drop
add(2.30, 0.35, lambda x: (math.sin(2 * math.pi * 1250 * x) + math.sin(2 * math.pi * 1660 * x))
    * (0.5 + 0.5 * math.sin(2 * math.pi * 28 * x)) * math.exp(-x * 4), 0.15)  # alarm bell
add(4.40, 0.08, lambda x: math.sin(2 * math.pi * 900 * x) * math.exp(-x * 90), 0.35)  # last tock
sfx = os.path.join(FRAMES, "..", "intro2-sfx.wav")
with wave.open(sfx, "w") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, v)) * 32000)) for v in buf))

out = os.path.join(HERE, "broken-clocks-intro-v2.mp4")
subprocess.run([FFMPEG, "-loglevel", "error", "-y", "-framerate", str(FPS),
                "-i", os.path.join(FRAMES, "%04d.png"),
                "-ss", str(MUSIC_START), "-t", str(SECONDS), "-i", MUSIC, "-i", sfx,
                "-filter_complex",
                "[1:a]afade=t=in:st=0:d=0.05,afade=t=out:st=4.35:d=0.65,volume=0.85[m];"
                "[2:a]aformat=channel_layouts=stereo[s];"
                "[m][s]amix=inputs=2:normalize=0,alimiter=limit=0.95[a]",
                "-map", "0:v", "-map", "[a]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16",
                "-preset", "slow", "-c:a", "aac", "-b:a", "192k", "-t", str(SECONDS),
                "-movflags", "+faststart", out], check=True)
print("wrote", out)
