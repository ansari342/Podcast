"""Ahmad had no headphones: his raw mic carries Ahsan's voice ~425 ms late at near full level.
Where that echo is present, use the echo-cancelled ("cleaned") take, level-matched; elsewhere the keyed raw.
Writes edit/work/src/ahmad_keyed.wav (input: the keyed-raw version saved as ahmad_keyed_raw.wav)."""
import subprocess, numpy as np, os
F = "tools/bin/ffmpeg"; R = "ep 3 (2026-12-06)/"; SR = 48000
ECHO = 0.425; OFF_AHSAN, OFF_AHMAD = 0.125, 0.14; CLEAN_LEAD = 0.025
def rd(f, ss=0.0):
    return np.frombuffer(subprocess.run([F, "-v", "error", "-ss", f"{ss:.4f}", "-i", f, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                                        capture_output=True).stdout, np.float32).copy()
src = "edit/work/src/ahmad_keyed_raw.wav"
if not os.path.exists(src):
    os.replace("edit/work/src/ahmad_keyed.wav", src)
keyed = rd(src)
clean = rd(R + "Ahmad - Mic (cleaned).wav", CLEAN_LEAD)
# Ahsan raw, moved onto Ahmad's mic clock and delayed by the echo path
shift = OFF_AHMAD - ECHO - OFF_AHSAN        # ahsan_raw_time = ahmad_mic_time + shift
ahs = rd(R + "Ahsan - Mic (raw).wav")
n = len(keyed); clean = np.pad(clean, (0, max(0, n - len(clean))))[:n]
k = int(round(shift * SR))
ahs = np.pad(ahs, (max(0, -k), 0))[max(0, k):][:n]; ahs = np.pad(ahs, (0, n - len(ahs)))
H = 480                                       # 10 ms frames
def db(x):
    m = len(x) // H * H
    return 20 * np.log10(np.sqrt((x[:m].reshape(-1, H) ** 2).mean(1)) + 1e-9)
da, dk, dc = db(ahs), db(keyed), db(clean)
echo = da > -42
# widen by 120 ms before / 250 ms after (room tail)
e = echo.copy()
for s in range(1, 13): e[:-s] |= echo[s:]
for s in range(1, 26): e[s:] |= echo[:-s]
# level match the cleaned take to the raw on Ahmad-only speech
solo = (~e) & (dk > -40) & (dc > -45)
g_db = float(np.median(dk[solo] - dc[solo])); g = 10 ** (g_db / 20)
print(f"echo frames {e.mean()*100:.1f}%  cleaned gain {g_db:+.1f} dB")
# the cleaned take is EQ'd differently (boomier, duller): match its tone to the raw on the same solo frames,
# so the voice doesn't change colour when the track switches sources
N = 4096
fs_ = np.fft.rfftfreq(N, 1 / SR); win = np.hanning(N)
idx = np.where(solo)[0] * H
idx = idx[(idx + N < n)][:: max(1, len(idx) // 3000)]
Pk = np.mean([np.abs(np.fft.rfft(keyed[i:i + N] * win)) ** 2 for i in idx], 0)
Pc = np.mean([np.abs(np.fft.rfft(clean[i:i + N] * win)) ** 2 for i in idx], 0)
pts = [60, 90, 125, 180, 250, 355, 500, 710, 1000, 1400, 2000, 2800, 4000, 5600, 8000, 11000, 16000]
ent = []
for f0 in pts:
    m = (fs_ >= f0 / 2 ** 0.25) & (fs_ < f0 * 2 ** 0.25)
    ent.append((f0, float(np.clip(10 * np.log10(Pk[m].mean() / Pc[m].mean()), -12, 12 if f0 < 10000 else 2))))   # never lift hiss above the cleaned take's cut-off
print("cleaned->raw match (dB):", " ".join(f"{f}:{g:+.1f}" for f, g in ent))
ge = ";".join(f"entry({f},{g:.2f})" for f, g in ent)
clean = np.frombuffer(subprocess.run([F, "-v", "error", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-",
                                      "-af", f"firequalizer=gain_entry='{ge}':gain='cubic_interpolate(f)'",
                                      "-f", "f32le", "-"], input=clean.astype(np.float32).tobytes(),
                                     capture_output=True, check=True).stdout, np.float32)
clean = np.pad(clean, (0, max(0, n - len(clean))))[:n]
g = 1.0                                       # tone match carries the level too
w = e.astype(np.float32)                      # 1 = use cleaned
kern = np.ones(2) / 2                         # 20 ms crossfade
w = np.convolve(w, kern, mode="same")
w = np.repeat(w, H); w = np.pad(w, (0, n - len(w)), mode="edge")
out = (1 - w) * keyed + w * clean * g
subprocess.run([F, "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-c:a", "pcm_s24le",
                "edit/work/src/ahmad_keyed.wav"], input=out.astype(np.float32).tobytes(), check=True)
with open("edit/work/src/ahmad_keyed.wav", "r+b") as f:   # WAVE_FORMAT_EXTENSIBLE -> PCM so python's wave can read it
    f.seek(20); tag = f.read(2)
    if tag == b"\xfe\xff": f.seek(20); f.write(b"\x01\x00")
print("wrote", n / SR, "s")
