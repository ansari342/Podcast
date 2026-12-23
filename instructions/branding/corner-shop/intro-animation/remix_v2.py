"""Re-score the filled v2 intro with other tracks from the old-episode library.
Takes corner-shop-intro-v2-silent.mp4 + the v2 sound effects and lays each track so
its drop lands at 3.0 s (when the big name starts tracing).

Usage: python3 remix_v2.py <sfx_wav> <ffmpeg>
"""
import os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SFX, FFMPEG = sys.argv[1], sys.argv[2]
OLD = os.path.normpath(os.path.join(HERE, "..", "..", "..", "..", "podcast old"))
# drop times from ../../broken-clocks/animation/analyze_tracks.py
TRACKS = [("turtle-time", "Turtle Time - Verified Picasso.mp3", 12.353),
          ("getaway-powder", "Getaway Powder - DJ Freedem.mp3", 55.705)]
video = os.path.join(HERE, "corner-shop-intro-v2-silent.mp4")
for name, f, drop in TRACKS:
    out = os.path.join(HERE, f"corner-shop-intro-v2-{name}.mp4")
    subprocess.run([FFMPEG, "-loglevel", "error", "-y", "-i", video,
                    "-ss", str(drop - 3.0), "-t", "5", "-i", os.path.join(OLD, f), "-i", SFX,
                    "-filter_complex",
                    "[1:a]afade=t=in:st=0:d=0.4,afade=t=out:st=4.3:d=0.7,volume=0.8[m];"
                    "[2:a]aformat=channel_layouts=stereo,volume=1.4[s];"
                    "[m][s]amix=inputs=2:normalize=0,alimiter=limit=0.95,loudnorm=I=-14:TP=-1.5[a]",
                    "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
                    "-t", "5", "-movflags", "+faststart", out], check=True)
    print("wrote", out)
