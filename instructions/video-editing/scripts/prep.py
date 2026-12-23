"""One-shot preparation of the working files build.py / shorts.py need (into $EP_SCRATCH, default edit/work):
  src/*.mp4            constant-frame-rate copies of each camera + the combined episode video (fast seeking)
  src/episode_audio.wav  combined call audio (48 kHz, 16-bit)
  a16/*.wav            16 kHz mono copies of every mic / camera / call track (sync + activity)
  sync_curves.json     local offsets (track vs episode clock) measured by envelope cross-correlation
  omar_tile.json       Omar's tile rectangle in the app's 3-up layout

Usage: tools/venv/bin/python edit/prep.py
"""
import concurrent.futures as cf, json, os, subprocess, wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(HERE)
SCR = os.environ.get("EP_SCRATCH", os.path.join(HERE, "work"))
FF = os.path.join(PROJ, "tools/bin/ffmpeg")
SRC, A16 = os.path.join(SCR, "src"), os.path.join(SCR, "a16")
os.makedirs(SRC, exist_ok=True)
os.makedirs(A16, exist_ok=True)

E = "Episode 1 - "
VIDEOS = {"episode": (E + "Everyone - Episode video.webm", "14M"), "cam_ahsan": (E + "Ahsan - Camera.webm", "12M"),
          "cam_ahmad": (E + "Ahmad - Camera.webm", "8M"), "cam_omar2": (E + "OMAR - Camera (part 2).webm", "12M")}
AUDIO16 = {"ahsan": E + "Ahsan - Mic (cleaned).wav", "ahmad": E + "Ahmad - Mic (cleaned).wav",
           "omar2": E + "OMAR - Mic (cleaned) (part 2).wav", "episode": E + "Everyone - Episode video.webm",
           "cam_ahsan": E + "Ahsan - Camera.webm", "cam_ahmad": E + "Ahmad - Camera.webm",
           "cam_omar2": E + "OMAR - Camera (part 2).webm"}


def run(cmd):
    subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y"] + cmd, check=True)


def video(name):
    f, br = VIDEOS[name]
    out = os.path.join(SRC, name + ".mp4")
    if not os.path.exists(out):
        run(["-i", os.path.join(PROJ, f), "-an", "-fps_mode", "cfr", "-r", "30", "-c:v", "h264_videotoolbox",
             "-b:v", br, "-g", "15", "-pix_fmt", "yuv420p", out + ".tmp.mp4"])
        os.replace(out + ".tmp.mp4", out)
    return name


def audio16(name):
    out = os.path.join(A16, name + ".wav")
    if not os.path.exists(out):
        run(["-i", os.path.join(PROJ, AUDIO16[name]), "-vn", "-ar", "16000", "-ac", "1", out])
    return name


def env(name, h=80):
    w = wave.open(os.path.join(A16, name + ".wav"))
    x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32)
    n = len(x) // h
    return np.log1p(np.sqrt((x[: n * h].reshape(n, h) ** 2).mean(1)))


def curve(e, r0, off, step=15, win=25, srch=1.5, FR=200):
    out = []
    for T in np.arange(0, len(e) / FR - win, step):
        w = e[int(T * FR):int((T + win) * FR)]
        if w.std() < 0.3:
            continue
        w = w - w.mean()
        c0 = int((T + off - srch) * FR)
        if c0 < 0:
            continue
        r = r0[c0:c0 + len(w) + int(2 * srch * FR)]
        if len(r) < len(w) + int(2 * srch * FR):
            continue
        r = r - r.mean()
        c = np.correlate(r, w, "valid")
        k = int(np.argmax(c))
        conf = c[k] / (np.sqrt((w ** 2).sum() * (r[k:k + len(w)] ** 2).sum()) + 1e-9)
        out.append([float(T), round(off - srch + k / FR, 3), round(float(conf), 2)])
    return out


def main():
    with cf.ThreadPoolExecutor(4) as ex:
        list(ex.map(audio16, AUDIO16))
        print("16 kHz audio ready", flush=True)
        if not os.path.exists(os.path.join(SRC, "episode_audio.wav")):
            run(["-i", os.path.join(PROJ, VIDEOS["episode"][0]), "-vn", "-ac", "1", "-ar", "48000", "-c:a", "pcm_s16le",
                 os.path.join(SRC, "episode_audio.wav")])
        cj = os.path.join(SCR, "sync_curves.json")
        if not os.path.exists(cj):
            e = {k: env(k) for k in ["episode", "ahsan", "ahmad", "omar2", "cam_ahsan", "cam_ahmad", "cam_omar2"]}
            C = {"ahmad>episode": curve(e["ahmad"], e["episode"], 0.42),
                 "omar2>episode": curve(e["omar2"], e["episode"], 868.32),
                 "ahsan>episode": curve(e["ahsan"], e["episode"], 0.12),
                 "cam_ahsan>ahsan": curve(e["cam_ahsan"], e["ahsan"], -0.07),
                 "cam_ahmad>ahmad": curve(e["cam_ahmad"], e["ahmad"], -0.24),
                 "cam_omar2>omar2": curve(e["cam_omar2"], e["omar2"], 0.0)}
            json.dump(C, open(cj, "w"))
            print("sync curves ready", flush=True)
        json.dump([1286, 193, 616, 694], open(os.path.join(SCR, "omar_tile.json"), "w"))
        for n in ex.map(video, VIDEOS):
            print("video ready:", n, flush=True)
    print("DONE", flush=True)


if __name__ == "__main__":
    main()
