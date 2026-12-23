"""Turn each cleaned mic down while its owner isn't vocalising, so clothing rustle, mic bumps and breath noise on
the listener's mic don't play over the person who's talking (Ep 4: Omar's jacket on his mic under Ahsan's lines).

Not a level gate: the "keep" mask comes from the person's own Whisper words (padded) plus any voiced sound
(laughs, "mm", words Whisper missed), with short gaps filled, so it never closes inside a phrase. Outside the
mask the mic goes down DEPTH dB with ~60 ms raised-cosine ramps placed outside the kept speech.

usage (episode folder, whisper-env python):
  tools/whisper-env/bin/python edit/derustle.py ahsan omar
reads  edit/edl.json voice_src (the cleaned mics) + transcripts/words.json (episode clock, per speaker)
writes edit/work/src/<who>_clean_dr.wav (sample-aligned, 48 kHz 24-bit) and prints how much was turned down."""
import json, os, subprocess, sys, wave
import numpy as np

FF = "tools/bin/ffmpeg"
SR, HOP = 48000, 480                      # 10 ms frames
DEPTH_DB = -30.0
PAD_PRE, PAD_POST = 0.20, 0.25            # around each Whisper word (its edges run early/late by ~0.1-0.2 s)
VOICED_MIN, VOICED_DB = 0.55, 12.0        # autocorrelation peak; level above the local floor
VOICED_HOLD = 0.15
VOCAL_MID_OVER_HF = 3.0                   # breathy laughs / "hah": energy sits in the voice band (300-2500 Hz), not hiss
FILL_GAP = 0.40                           # keep gaps shorter than this open (no pumping inside a phrase)
# v2 (Ep 4, "so much noise from Omar's jacket throughout"): a short voiced blip away from the person's words (a
# "hm", a click) used to open the mic +-0.15 s and bridge to the next blip, so a few of them kept the rustle open
# for whole stretches of the other person talking. Now only words, sound next to words and laughs bridge gaps;
# an isolated blip opens the mic just around itself.
NEAR_WORDS = 0.5                          # voiced sound this close to the person's words is part of the phrase
# A laugh shows up as a string of short voiced / voice-shaped pieces ("ha - ha - ha", breathy in between, gaps up to
# ~0.27 s): pieces of at least 40 ms closer than LAUGH_GAP form one sound, and a sound with 2+ pieces or one piece
# of LAUGH_MIN is a laugh (or a long "mmm") and counts like words. A lone short piece is a blip. (Joining every
# 10 ms fragment instead kept Omar's rustle open as 237 "laughs"; dropping the pieces chopped Ahsan's laughs.)
LAUGH_GAP, LAUGH_MIN = 0.30, 0.25
# ...but only if it sounds like a voice: on its louder half, the voice band (300 Hz-2.5 kHz) must beat the hiss band
# (2.5 kHz+) by LAUGH_SHAPE_DB. Laughs measure +13 dB (median), jacket rustle -3 dB; without this test 85 of Omar's
# rustle bursts passed as "laughs".
LAUGH_SHAPE_DB = 6.0
BLIP_HOLD = 0.06                          # an isolated blip (>= 40 ms of fragments) opens the mic just this much around
# The end of a laugh is often a low, breathy "huh-huh": loud, almost no hiss, but more 80-300 Hz than voice band and
# only half-periodic, so neither test above sees it. A kept phrase / laugh carries on through such sound (contiguous,
# at most TAIL_MAX); rustle rarely has that little hiss (under 10 % of Omar's rustle frames).
TAIL_MAX, TAIL_HISS_DB, TAIL_VOICING, TAIL_DB = 1.0, 6.0, 0.25, 25.0
# Word guard for the DeepFilterNet blend (Ep 4 check after the first DeepFilterNet render: it thinned some of Omar's
# own words by 6-40 dB in the voice band: "types of meat" read back as "halbs of meat", a laugh Whisper had written
# as a word vanished, "hmm"s went). For each of the person's words: if DeepFilterNet cut its voice band (300-3400 Hz)
# by more than GUARD_LOSS_DB and what it removed was voice-shaped (voice band over hiss band by GUARD_SHAPE_DB;
# rustle measures about -3 dB), the cleaned mic plays for that word (+-GUARD_PAD). Not when the other person's mic
# is louder there (by GUARD_BLEED_DB): then the "word" is their voice bleeding in, and removing it is a bonus.
GUARD_PAD, GUARD_LOSS_DB, GUARD_SHAPE_DB, GUARD_MIN_DB, GUARD_BLEED_DB = 0.06, -4.0, 2.0, -50.0, 3.0


def load(path, sr=SR, af=None):
    cmd = [FF, "-v", "error", "-i", path] + (["-af", af] if af else []) + ["-ac", "1", "-ar", str(sr), "-f", "f32le", "-"]
    return np.frombuffer(subprocess.run(cmd, capture_output=True, check=True).stdout, np.float32).copy()


def write24(path, x):
    q = np.clip(np.round(x * (2 ** 23 - 1)), -(2 ** 23), 2 ** 23 - 1).astype(np.int32)
    b = np.empty((len(q), 3), np.uint8)
    b[:, 0], b[:, 1], b[:, 2] = q & 255, (q >> 8) & 255, (q >> 16) & 255
    with wave.open(path, "wb") as w:          # plain PCM fmt tag (build.py's reader rejects WAVE_FORMAT_EXTENSIBLE)
        w.setnchannels(1)
        w.setsampwidth(3)
        w.setframerate(SR)
        w.writeframes(b.tobytes())


def frame_db(x):
    n = len(x) // HOP
    return 20 * np.log10(np.sqrt((x[: n * HOP].reshape(n, HOP) ** 2).mean(1)) + 1e-12)


def voicing(path, n):
    """Per 10 ms frame: peak normalised autocorrelation at 70-400 Hz lags on a 16 kHz, <1 kHz copy."""
    y = load(path, 16000, "lowpass=f=1000,highpass=f=70")
    L, H = 640, 160
    T = min(n, (len(y) - L) // H)
    v = np.zeros(n, np.float32)
    win = np.hanning(L).astype(np.float32)
    fr = np.lib.stride_tricks.sliding_window_view(y, L)[::H][:T]
    for a in range(0, T, 20000):
        f = fr[a:a + 20000] * win
        ac = np.fft.irfft(np.abs(np.fft.rfft(f, 2 * L, axis=1)) ** 2, axis=1)[:, :240]
        v[a:a + len(f)] = ac[:, 40:229].max(1) / (ac[:, 0] + 1e-12)
    return v


def bands(x, n):
    """Per 10 ms frame: energy (dB) in 80-300 Hz, 300-2500 Hz and 2500-12000 Hz (20 ms Hann frames)."""
    N = 960
    fq = np.fft.rfftfreq(N, 1 / SR)
    sel = [(fq >= 80) & (fq < 300), (fq >= 300) & (fq < 2500), (fq >= 2500) & (fq < 12000)]
    xp = np.pad(x, (N // 2, N))
    fr = np.lib.stride_tricks.sliding_window_view(xp, N)[::HOP][:n]
    win = np.hanning(N).astype(np.float32)
    out = np.empty((3, n), np.float32)
    for a in range(0, n, 20000):
        P = np.abs(np.fft.rfft(fr[a:a + 20000] * win, axis=1)) ** 2
        for i, m in enumerate(sel):
            out[i, a:a + len(P)] = 10 * np.log10(P[:, m].sum(1) + 1e-20)
    return out


def band_e(x, lo, hi):
    N = max(4096, 1 << int(np.ceil(np.log2(len(x)))))
    S = np.abs(np.fft.rfft(x * np.hanning(len(x)), N)) ** 2
    f = np.fft.rfftfreq(N, 1 / SR)
    return S[(f >= lo) & (f < hi)].sum() + 1e-20


def rms_db(x):
    return 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-12) if len(x) else -200.0


def runs(mask):
    d = np.diff(np.concatenate([[0], mask.astype(np.int8), [0]]))
    return list(zip(np.where(d == 1)[0], np.where(d == -1)[0]))


def main():
    edl = json.load(open("edit/edl.json"))
    ep = json.load(open("edit/episode.json"))
    words = json.load(open("transcripts/words.json"))["words"]
    for who in sys.argv[1:]:
        src = edl["voice_src"][who].replace("_clean_dr.wav", "_clean.wav")   # always detect on the cleaned mic
        aud = src.replace("_clean.wav", "_clean_df.wav")     # ...but gate its DeepFilterNet-under-the-words version
        aud = aud if os.path.exists(aud) else src            # (df_words.py) when there is one
        x = load(src)
        xd = None
        if aud != src:                                       # DeepFilterNet output of the same mic (deepfilter.py)
            xd = load(aud)[:len(x)]
            xd = np.concatenate([xd, x[len(xd):]])
        off = ep["mic_off"][who]
        db = frame_db(x)
        n = len(db)
        t = (np.arange(n) + 0.5) * HOP / SR + off           # frame centre on the episode clock
        keep = np.zeros(n, bool)
        for w in words:
            if w["speaker"].lower() != who:
                continue
            a = int(max((w["start"] - PAD_PRE - off) * SR / HOP, 0))
            b = int(min((w["end"] + PAD_POST - off) * SR / HOP + 1, n))
            keep[a:b] = True
        nwords = keep.sum()
        # voiced sound the transcript doesn't have (laughs, "mm-hmm", a swallowed word): local floor per 60 s block
        floor = np.empty(n, np.float32)
        blk = int(60 * SR / HOP)
        for a in range(0, n, blk):
            floor[a:a + blk] = np.percentile(db[a:a + blk], 10)
        v = voicing(src, n)
        voiced = (v > VOICED_MIN) & (db > floor + VOICED_DB)
        hold, bhold = int(VOICED_HOLD * SR / HOP), int(BLIP_HOLD * SR / HOP)
        # unvoiced but voice-shaped (a breathy laugh, "hah", a sigh): mid band dominates hiss and rumble.
        # Rustle and clicks are the opposite: as much energy above 2.5 kHz as in the voice band.
        lf, mid, hf = bands(x, n)
        vocal = (mid - hf >= VOCAL_MID_OVER_HF) & (mid - lf >= -3) & (db > floor + VOICED_DB)
        frag = np.zeros(n, bool)                  # pieces of at least 40 ms (shorter flickers are noise)
        for m in (voiced, vocal):
            for a, b in runs(m):
                if b - a >= 4:
                    frag[a:b] = True
        joined = frag.copy()                      # pieces closer than LAUGH_GAP are one sound
        lg = int(LAUGH_GAP * SR / HOP)
        for a, b in runs(~frag):
            if b - a < lg and a > 0 and b < n:
                joined[a:b] = True
        near = np.convolve(keep.astype(np.int8), np.ones(2 * int(NEAR_WORDS * SR / HOP) + 1, np.int8), "same") > 0
        base, blip = keep.copy(), np.zeros(n, bool)
        prot = np.zeros(n, bool)                  # where the mix plays the cleaned mic instead of DeepFilterNet
        n_blip = n_laugh = 0
        n_noise = 0
        for a, b in runs(joined):
            pieces = runs(frag[a:b])
            if not pieces:
                continue
            if near[a:b].any():
                base[max(a - hold, 0):b + hold] = True       # part of a phrase: bridges gaps like words
                continue
            seg = db[a:b]
            loud = seg >= np.median(seg)
            if np.median((mid - hf)[a:b][loud]) < LAUGH_SHAPE_DB:
                n_noise += 1                                 # hiss-heavy: rustle, not a laugh or "hm"
                continue
            if len(pieces) >= 2 or max(e - s_ for s_, e in pieces) * HOP / SR >= LAUGH_MIN:
                base[max(a - hold, 0):b + hold] = True       # a laugh / long "mmm": kept whole
                prot[max(a - hold, 0):b + hold] = True       # DeepFilterNet erases many laughs
                n_laugh += 1
            else:
                blip[max(a - bhold, 0):b + bhold] = True     # an isolated "hm" / click: open just around it
                prot[max(a - bhold, 0):b + bhold] = True
                n_blip += 1
        gap = int(FILL_GAP * SR / HOP)
        for a, b in runs(~base):
            if b - a < gap and a > 0 and b < n:
                base[a:b] = True
        tail_ok = (mid - hf >= TAIL_HISS_DB) & (v >= TAIL_VOICING) & (db > floor + TAIL_DB)
        tmax, n_tail = int(TAIL_MAX * SR / HOP), 0
        for a, b in runs(base.copy()):
            for i0, step in ((b, 1), (a - 1, -1)):  # forward from the end, backward from the start
                i, k, miss, last = i0, 0, 0, None
                while 0 <= i < n and k < tmax and not base[i]:
                    if tail_ok[i]:
                        last, miss = i, 0
                    else:
                        miss += 1
                        if miss > 3:                # a 10-30 ms dip inside the tail is fine, more ends it
                            break
                    i += step
                    k += 1
                if last is not None:
                    lo_, hi_ = sorted((i0, last))
                    base[lo_:hi_ + 1] = True
                    n_tail += hi_ - lo_ + 1
                    prot[lo_:hi_ + 1] = True                 # voice-shaped laugh tails
        keep = base | blip
        # gain: full inside keep; ramps of ~60 ms that finish before kept speech starts (dilate, then smooth)
        ramp = 6
        kd = np.convolve(keep.astype(np.int8), np.ones(2 * ramp + 1, np.int8), "same") > 0
        k = np.hanning(2 * ramp + 3)[1:-1]
        g = np.convolve(kd.astype(np.float32), k / k.sum(), "same")
        g = np.maximum(g, keep.astype(np.float32))
        depth = 10 ** (DEPTH_DB / 20)
        g = depth + (1 - depth) * np.clip(g, 0, 1)
        gs = np.interp(np.arange(len(x)) / HOP - 0.5, np.arange(n), g).astype(np.float32)
        if xd is not None:
            # DeepFilterNet everywhere (it takes rustle and clicks out from under speech too), except laughs, blips and
            # tails away from the words (above), and voiced, voice-shaped frames it would cut by more than 9 dB
            # (a laugh while talking, an "mm"): there the cleaned mic plays. 30 ms crossfades.
            dbd = frame_db(xd)[:n]
            prot |= (v > VOICED_MIN) & (db - dbd > 9) & (mid - hf >= LAUGH_SHAPE_DB) & (db > floor + VOICED_DB)
            oth = [k for k in edl["voice_src"] if k != who]
            xo = load(edl["voice_src"][oth[0]].replace("_clean_dr.wav", "_clean.wav")) if oth else np.zeros(1, np.float32)
            offo = ep["mic_off"][oth[0]] if oth else 0.0
            ng = nb = 0
            for w in words:
                if w["speaker"].lower() != who:
                    continue
                i = int(max((w["start"] - GUARD_PAD - off) * SR, 0))
                j = int(min((w["end"] + GUARD_PAD - off) * SR, len(x)))
                if j - i < 960:
                    continue
                a_, d_ = x[i:j], xd[i:j]
                loss = 10 * np.log10(band_e(d_, 300, 3400) / band_e(a_, 300, 3400))
                if loss >= GUARD_LOSS_DB or rms_db(a_) <= GUARD_MIN_DB:
                    continue
                r_ = a_ - d_
                if 10 * np.log10(band_e(r_, 300, 2500) / band_e(r_, 2500, 12000)) < GUARD_SHAPE_DB:
                    continue
                io = int(max((w["start"] - GUARD_PAD - offo) * SR, 0))
                jo = int(max((w["end"] + GUARD_PAD - offo) * SR, 0))
                if rms_db(a_) < rms_db(xo[io:jo]) - GUARD_BLEED_DB:
                    nb += 1
                    continue
                prot[i // HOP: j // HOP + 1] = True
                ng += 1
            print(f"{who}: word guard: cleaned mic back on {ng} words DeepFilterNet had thinned "
                  f"({nb} more left alone: the other mic was louder, so bleed)")
            kx = np.hanning(9)[1:-1]
            pm = np.maximum(np.convolve(prot.astype(np.float32), kx / kx.sum(), "same"), prot)
            ps = np.interp(np.arange(len(x)) / HOP - 0.5, np.arange(n), pm).astype(np.float32)
            y = (ps * x + (1 - ps) * xd) * gs
            print(f"{who}: DeepFilterNet plays in {100 - (prot & keep).sum() / keep.sum() * 100:.1f}% of the kept time; "
                  f"the cleaned mic in {(prot & keep).sum() * HOP / SR:.0f} s of laughs / blips / voiced sounds it would cut")
        else:
            y = x * gs
        out = os.path.join("edit/work/src", f"{who}_clean_dr.wav")
        write24(out, y)
        down = g < 0.5
        # what got turned down: anything well above the floor outside the mask = rustle / bumps / breaths
        loud = down & (db > floor + 15)
        ev = [(a, b) for a, b in runs(loud) if b - a >= 5]
        print(f"{who}: kept {keep.mean() * 100:.1f}% of {n * HOP / SR / 60:.1f} min (words {nwords / n * 100:.1f}%, "
              f"voiced/laughs add {(keep.sum() - nwords) / n * 100:.1f}%: {n_laugh} laughs away from words kept whole, "
              f"{n_blip} isolated blips kept tight, {n_tail * HOP / SR:.0f} s of laugh tails, "
              f"{n_noise} hiss-heavy bursts left down), "
              f"turned down {DEPTH_DB:.0f} dB elsewhere; "
              f"{len(ev)} noise bursts >15 dB over the floor removed -> {out}", flush=True)
        json.dump({"who": who, "bursts": [[round(float(t[a]), 2), round(float((b - a) * HOP / SR), 2),
                                           round(float(db[a:b].max()), 1)] for a, b in ev]},
                  open(os.path.join("edit/work", f"derustle_{who}.json"), "w"))


if __name__ == "__main__":
    main()
