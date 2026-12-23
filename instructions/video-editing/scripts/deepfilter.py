"""DeepFilterNet 3 on a person's cleaned mic -> edit/work/src/<who>_clean_df.wav (sample-aligned, 48 kHz 24-bit).

derustle.py mixes it in: DeepFilterNet everywhere, except laughs / blips / tails away from the person's words and voiced
frames it would cut by more than 9 dB (it erases many laughs: a third of Omar's lost 12+ dB, some vanished), where the
cleaned mic plays. Under speech it takes out jacket rustle and clicks our own filters couldn't separate (Ep 4: Whisper
went from "Arrested Develement, oh wait" to the right words), keeps voiced speech within 0.2 dB and "s" sounds within
~0.7 dB.

The binary is the project's aarch64 macOS release (tools/deepfilter-0.5.6/deep-filter). It reads 16-bit or float WAV
only (24-bit panics with "TooWide"), runs ~30x real time on an M-series CPU (43 min in 80 s), and -D compensates its
delay (checked: 0-sample lag; it drops the last ~30 ms, padded back here).
usage, from the episode folder with the whisper-env python:  python edit/deepfilter.py omar [ahsan ...]"""
import json
import os
import subprocess
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from derustle import load, write24  # noqa: E402

FF = "tools/bin/ffmpeg"
DF = "tools/deepfilter-0.5.6/deep-filter"


def main():
    edl = json.load(open("edit/edl.json"))
    os.makedirs("edit/work/df_in", exist_ok=True)
    os.makedirs("edit/work/df_out", exist_ok=True)
    for who in sys.argv[1:]:
        src = edl["voice_src"][who].replace("_clean_dr.wav", "_clean.wav")
        name = os.path.basename(src)
        f32 = os.path.join("edit/work/df_in", name)
        subprocess.run([FF, "-v", "error", "-y", "-i", src, "-c:a", "pcm_f32le", f32], check=True)
        subprocess.run([os.path.abspath(DF), "-D", "-o", os.path.abspath("edit/work/df_out"), os.path.abspath(f32)],
                       check=True, capture_output=True)
        x = load(src)
        y = load(os.path.join("edit/work/df_out", name))[:len(x)]
        y = np.concatenate([y, x[len(y):]])
        dst = os.path.join("edit/work/src", name.replace("_clean.wav", "_clean_df.wav"))
        write24(dst, y)
        os.remove(f32)
        print(f"{who}: DeepFilterNet -> {dst}")


if __name__ == "__main__":
    main()
